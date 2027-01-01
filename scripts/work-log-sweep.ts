// scripts/work-log-sweep.ts — 途中のまま閉じていない work_log の作業の棚卸し（LLM なし・軽い読み＝昼も可・書くのは --apply の時だけ）
//
// 2026-12-23 14時 竹内さんの決め（KB c6a9eb08「作業の完了はマスト・投げ出した作業は後で分かる形で残し拾い直す」・ec8cb2ad）:
//   12/23 の実物: work_log は 762作業のうち約660が閉じていない（途中のまま3〜30日が269・台帳に行が無い作業が459）。
//   台帳 work_items はもう on・done・dropped なのに work_log は途中のままの作業が140あり、開いた時の「続きのある作業」に古い物が埋もれていた。
//   ① 台帳が閉じた作業（work_items.work_log_task で結ぶ）は、閉じる行を1行足す（on・done→done／dropped→stopped・台帳の id と段を evidence に残す）
//   ② 台帳に行が無い作業で、途中（progress・started）のまま3日を超えた物は一覧に出す（--export で exam-cache に書く）＝続ける（台帳の行を作る・つなぐ）か閉じる（stopped＋理由）を1つずつ決める元
//   黙って消さない・消さない（行を足して閉じるだけ）。台帳が開いている作業（todo・building 等）には触れない（投げ出しの見張りは台帳の側で見る）
// 実行: npx tsx --env-file=.env.local scripts/work-log-sweep.ts [--apply] [--export]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { lastLineByTask, silentThreads, droppedWithoutReason, ownerDroppedUnconfirmed, taskLedgerIds, threadHoldOf } from "./lib/stall-detectors";

const D = 86_400_000;
const CLOSED_LEDGER = new Set(["on", "done", "dropped"]);
type LogRow = { task: string; status: string; created_at: string; actor: string | null; summary: string | null; next_step: string | null };
type Ledger = { id: number; stage: string; work_log_task: string | null; title: string; blocker?: string | null; next_step?: string | null; origin?: string | null };

/** 台帳が閉じたのに work_log が途中（progress・started・blocked）のままの作業に足す閉じる行（純関数） */
export function sweepPlan(threads: ReadonlyArray<{ task: string; status: string }>, ledger: ReadonlyArray<Ledger>, nameLinkTasks?: ReadonlySet<string>): Array<{ task: string; ledgerId: number; ledgerStage: string; status: "done" | "stopped" | "review"; link: "work_log_task" | "task_id" }> {
  const byTask = new Map<string, Ledger[]>();
  for (const l of ledger) if (l.work_log_task) byTask.set(l.work_log_task, [...(byTask.get(l.work_log_task) ?? []), l]);
  const byId = new Map<number, Ledger>(ledger.map((l) => [l.id, l]));
  const out: Array<{ task: string; ledgerId: number; ledgerStage: string; status: "done" | "stopped" | "review"; link: "work_log_task" | "task_id" }> = [];
  for (const t of threads) {
    if (!["progress", "started", "blocked"].includes(t.status)) continue;
    let ls = byTask.get(t.task) ?? [];
    let link: "work_log_task" | "task_id" = "work_log_task";
    // 2027-01-02 統括役（流れの点検 work_log_unclosed）: work_log_task で結べない作業は作業名の「#番号」で結ぶ（番号の行が全部台帳にある時だけ・
    //   01/02 の本番で途中のまま3日を超えた 576作業のうち work_log_task で結べたのは 1・作業名の番号1つで結べるのは 368＝閉じた行 50・開いた行 318）
    //   作業名の番号で結ぶのは nameLinkTasks（途中のまま3日を超えた作業）だけ＝今動いている作業が作業名に書いた閉じた行の番号で閉じられない
    if (!ls.length && nameLinkTasks?.has(t.task)) {
      const ids = taskLedgerIds(t.task);
      const rows = ids.map((id) => byId.get(id));
      if (ids.length && rows.every((r): r is Ledger => !!r)) { ls = rows as Ledger[]; link = "task_id"; }
    }
    // 同じ作業名に台帳が2行以上あれば、全部閉じている時だけ閉じる（1つでも開いていれば続いている）
    if (!ls.length || ls.some((l) => !CLOSED_LEDGER.has(l.stage))) continue;
    const last = [...ls].sort((a, b) => b.id - a.id)[0];
    // 理由の無い dropped（12/23 の #1433）は閉じない＝黙って捨てた作業を、線まで閉じて見えなくしない（review で一覧に出す）
    // 竹内さんの頼みを確認なしで閉じた行（12/23 の #1446 の17行・e5927f92）も閉じない＝竹内さんの答えが来るまで線を残す
    const one = [{ blocker: last.blocker ?? null, next_step: last.next_step ?? null, origin: last.origin ?? null, title: last.title }];
    const noReason = last.stage === "dropped" && (droppedWithoutReason(one).length > 0 || ownerDroppedUnconfirmed(one).length > 0);
    out.push({ task: t.task, ledgerId: last.id, ledgerStage: last.stage, status: noReason ? "review" : last.stage === "dropped" ? "stopped" : "done", link });
  }
  return out;
}

async function readAll(sb: SupabaseClient): Promise<{ logs: LogRow[]; ledger: Ledger[] }> {
  const logs: LogRow[] = [];
  for (let from = 0; from < 20_000; from += 1000) {
    const { data, error } = await sb.from("work_log").select("task, status, created_at, actor, summary, next_step").order("created_at", { ascending: false }).range(from, from + 999);
    if (error) throw new Error(`work_log: ${error.message}`);
    logs.push(...((data ?? []) as LogRow[]));
    if ((data ?? []).length < 1000) break;
  }
  const { data: wi, error: we } = await sb.from("work_items").select("id, stage, work_log_task, title, blocker, next_step, origin").not("work_log_task", "is", null).limit(5000);
  if (we) throw new Error(`work_items: ${we.message}`);
  return { logs, ledger: (wi ?? []) as Ledger[] };
}

if (process.argv[1]?.endsWith("work-log-sweep.ts")) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL・SUPABASE_SERVICE_ROLE_KEY が無い（--env-file=.env.local）"); process.exit(1); }
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const apply = process.argv.includes("--apply"), exportList = process.argv.includes("--export");
  (async () => {
    const now = Date.now();
    const { logs, ledger: ledger0 } = await readAll(sb);
    // 2027-01-02 統括役: 作業名の「#番号」の行も読む（work_log_task の無い行・段と理由の欄だけ・200ずつ）
    const ledger = [...ledger0];
    {
      const have = new Set(ledger0.map((l) => l.id));
      const want = [...new Set(lastLineByTask(logs).flatMap((t) => taskLedgerIds(t.task)))].filter((id) => !have.has(id));
      for (let i = 0; i < want.length; i += 200) {
        const { data, error } = await sb.from("work_items").select("id, stage, work_log_task, title, blocker, next_step, origin").in("id", want.slice(i, i + 200));
        if (error) throw new Error(`work_items（作業名の番号）: ${error.message}`);
        ledger.push(...((data ?? []) as Ledger[]));
      }
    }
    const threads = lastLineByTask(logs);
    const silent = silentThreads(threads, now);
    const all = sweepPlan(threads, ledger, new Set(silent.map((t) => t.task)));
    const plan = all.filter((p) => p.status !== "review");
    const review = all.filter((p) => p.status === "review");
    const linked = new Set(ledger.map((l) => l.work_log_task));
    const stageById = new Map<number, string>(ledger.map((l) => [l.id, l.stage]));
    const held = silent.filter((t) => !linked.has(t.task) && threadHoldOf(t.task, stageById) === "held");
    const unledgered = silent.filter((t) => !linked.has(t.task) && threadHoldOf(t.task, stageById) === "loose");
    console.log(`  作業名の「#番号」で台帳の開いた行が持つ作業 ${held.length}（台帳の側で見張る）・どこにも結ばれていない作業 ${unledgered.length}`);
    console.log(`作業 ${threads.length}・途中のまま3日超え ${silent.length}（台帳に行が無い ${unledgered.length}）・台帳が閉じたのに途中のまま ${plan.length}`);
    for (const p of plan.slice(0, 8)) console.log(`  閉じる: 「${p.task.slice(0, 40)}」← 台帳 #${p.ledgerId} ${p.ledgerStage}`);
    if (plan.length > 8) console.log(`  …ほか ${plan.length - 8}`);
    for (const r of review) console.log(`  閉じない（台帳 #${r.ledgerId} が理由なし、か竹内さんの確認なしの dropped＝理由を書く・拾い直す・竹内さんに聞く）: 「${r.task.slice(0, 40)}」`);
    if (apply && plan.length) {
      const rows = plan.map((p) => ({
        task: p.task, status: p.status,
        summary: `台帳 #${p.ledgerId} が ${p.ledgerStage} になっているので、この作業の線を閉じる（work-log-sweep・KB c6a9eb08）`,
        next_step: p.status === "done" ? "なし（台帳の通り終わり）" : "なし（台帳で dropped＝やらないと決めた・理由は台帳の行）",
        actor: "統括役（棚卸し）",
        evidence: { by: "work-log-sweep", ledger_id: p.ledgerId, ledger_stage: p.ledgerStage, link: p.link, kb_ids: ["c6a9eb08"] },
      }));
      for (let i = 0; i < rows.length; i += 100) {
        const { error } = await sb.from("work_log").insert(rows.slice(i, i + 100));
        if (error) { console.error(`書けなかった: ${error.message}`); process.exit(1); }
      }
      console.log(`閉じる行を ${rows.length} 足した`);
    } else if (plan.length) console.log("（書いていない。閉じるには --apply）");
    if (exportList) {
      const lastOf = new Map<string, LogRow>();
      for (const l of logs) if (!lastOf.has(l.task)) lastOf.set(l.task, l); // 新しい順に読んでいる
      const out = unledgered.map((t) => ({ task: t.task, status: t.status, at: t.at, ageDays: Math.round((now - Date.parse(t.at)) / D), actor: t.actor, summary: lastOf.get(t.task)?.summary ?? null, next: lastOf.get(t.task)?.next_step ?? null }));
      const file = join(examCacheRoot(), `work-log-unledgered-${new Date(now + 9 * 3_600_000).toISOString().slice(0, 10)}.json`);
      writeFileSync(file, JSON.stringify({ at: new Date(now).toISOString(), n: out.length, rows: out }, null, 1));
      console.log(`台帳に行の無い途中の作業 ${out.length} を書いた: ${file}`);
    }
  })().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
}
