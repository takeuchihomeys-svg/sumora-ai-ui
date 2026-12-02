// scripts/audit-not-on-subdivide.ts — on にならなかったスイッチを理由ごとに分けて次の一手を出す（作業員L 2代目・2026-12-02・LLM なし・DB は読むだけ）
//   竹内さん 12/02 9時台「on にならなかったのも細分化して強化する仕組みはできているのか」（統括役の頼み）。数え方は scripts/lib/not-on-subdivide.ts。
//   読む物: <exam-cache>/exam-queue/results/<組>.json（済みの行の判定）・done/<時刻>-<組>.json（env・守り）。同じスイッチの過去の組も全部束ねる。
//   --db の時だけ台帳 work_items の built_off の行（#746 off のまま7日以上）と work_item_events（built_off になった時）を読み、行ごとに理由を付ける（書かない）。
//   書く物（--write）: <exam-cache>/not-on-subdivide.json（gaps＝gap-intake・morning＝朝の1枚・planDraft＝翌晩の積む案＝積むのは統括役）
// 実行: npx tsx [--env-file=.env.local] scripts/audit-not-on-subdivide.ts [--night=2026-12-01] [--db] [--write]
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { nightKeyOf } from "./lib/exam-night-jobs";
import { groupKindOf, isExamGroup, switchReasonOf, flakySuspectsOf, planDraftOf, notOnGapsOf, ledgerReasonsOf, notOnMorningLines, NOT_ON_REASON_JA, type ExamGroup, type GroupKind } from "./lib/not-on-subdivide";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const Q = join(examCacheRoot(), "exam-queue");
const rj = <T>(f: string): T | null => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return null; } };
// 晩の日: 既定は前の晩（今が晩の途中ならその晩）
const night = arg("night", nightKeyOf(Date.now() - 12 * 3_600_000 + (new Date(Date.now() + 9 * 3_600_000).getUTCHours() < 12 ? 12 * 3_600_000 : 0)));
const winFrom = Date.parse(`${night}T12:00:00+09:00`), winTo = winFrom + 86_400_000;

(async () => {
  // 依頼（env・守り）: done の名前の末尾が組の名前
  const doneByLabel = new Map<string, { env?: Record<string, string>; guards?: string[]; owner?: string; switch?: string; only?: string; repeat?: number }>();
  for (const f of readdirSync(join(Q, "done")).filter((x) => x.endsWith(".json"))) {
    const label = f.replace(/^\d{4}-\d{2}-\d{2}T[\d-]+Z-/, "").replace(/\.json$/, "");
    const j = rj<{ env?: Record<string, string>; guards?: string[]; runner?: string }>(join(Q, "done", f));
    if (j && (j.runner ?? "brain-exam") === "brain-exam") doneByLabel.set(label, j);
  }
  const all: ExamGroup[] = [];
  for (const f of readdirSync(join(Q, "results")).filter((x) => x.endsWith(".json") && !/\.(underlay|reps)\.json$/.test(x))) {
    const j = rj<ExamGroup & { runner?: string }>(join(Q, "results", f));
    if (!j || !j.switch || (j.runner && j.runner !== "brain-exam") || !isExamGroup(j)) continue;
    const d = doneByLabel.get(j.label);
    all.push({ ...j, env: d?.env ?? null, guards: j.guards ?? d?.guards ?? [] });
  }
  const latest = all.filter((g) => { const t = Date.parse(String(g.at ?? "")); return t >= winFrom && t < winTo; }).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const kinds: Record<GroupKind, number> = { worse: 0, unusable: 0, ok0: 0 };
  for (const g of latest) kinds[groupKindOf(g)]++;
  const sws = [...new Set(latest.map((g) => g.switch as string))];
  const vs = sws.map((s) => switchReasonOf(s, latest.filter((g) => g.switch === s), all.filter((g) => g.switch === s)));
  const flaky = flakySuspectsOf(all, 2, { sinceMs: winTo - 14 * 86_400_000 }); // 前の14日の組だけ
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  const usedLabels = new Set<string>();
  const planDraft = vs.map((v) => planDraftOf(v, latest.filter((g) => g.switch === v.switch), day, usedLabels)).filter((x): x is NonNullable<typeof x> => !!x);
  const gaps = notOnGapsOf(vs, flaky, day);

  let ledger: ReturnType<typeof ledgerReasonsOf> | undefined;
  if (process.argv.includes("--db") && !process.env.SUPABASE_SERVICE_ROLE_KEY) console.warn("台帳を読めない（SUPABASE_SERVICE_ROLE_KEY が無い）＝台帳の行の理由は付けない");
  else if (process.argv.includes("--db")) {
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
    const { data: rows } = await sb.from("work_items").select("id, title, switch_name").eq("stage", "built_off").limit(1000);
    const ids = ((rows ?? []) as Array<{ id: number }>).map((r) => r.id);
    const since = new Map<number, string>();
    for (let i = 0; i < ids.length; i += 200) {
      const { data: ev } = await sb.from("work_item_events").select("item_id, at").in("item_id", ids.slice(i, i + 200)).eq("to_stage", "built_off").order("at", { ascending: false }).limit(2000);
      for (const e of (ev ?? []) as Array<{ item_id: number; at: string }>) if (!since.has(e.item_id)) since.set(e.item_id, e.at);
    }
    const withDays = ((rows ?? []) as Array<{ id: number; title: string | null; switch_name: string | null }>).map((r) => ({ ...r, days: since.has(r.id) ? Math.floor((Date.now() - Date.parse(since.get(r.id)!)) / 864e5) : null }));
    // #746: off のまま7日以上（built_off になった時が分からない行も含める）
    const allVs = [...new Set(all.map((g) => g.switch as string))].map((s) => switchReasonOf(s, all.filter((g) => g.switch === s).slice(-3), all.filter((g) => g.switch === s)));
    ledger = ledgerReasonsOf(withDays.filter((r) => r.days == null || r.days >= 7), allVs, all);
  }
  const morning = notOnMorningLines(vs, kinds, flaky, ledger);
  console.log(`晩 ${night}: 組 ${latest.length}（悪化0 ${kinds.ok0}・悪化 ${kinds.worse}・判断に使えない ${kinds.unusable}）・スイッチ ${vs.length}・過去の組も含めた組 ${all.length}`);
  for (const g of latest) console.log(`  ${groupKindOf(g).padEnd(8)} ${g.label}（${g.switch}）`);
  console.log(morning.join("\n"));
  for (const v of vs) console.log(`  [${NOT_ON_REASON_JA[v.reason]}] ${v.switch}（${v.owner ?? "?"}・今夜 ${v.latest.length}組・過去 ${v.history}組）: ${v.why} → ${v.next}`);
  for (const p of planDraft) console.log(`  案: ${p.label} ${p.args.join(" ")}（${p.note}）`);
  if (process.argv.includes("--write")) {
    const f = join(examCacheRoot(), "not-on-subdivide.json");
    writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), day, night, kinds, switches: vs, flaky, planDraft: { day, items: planDraft }, ledger: ledger ?? null, gaps, morning: morning.join("\n") }, null, 1));
    console.log(`書いた: ${f}`);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
