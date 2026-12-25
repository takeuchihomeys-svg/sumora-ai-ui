// scripts/audit-db-tidy.ts — 毎朝の整理の点検（DB の散らかりを数えて quality_daily の tidy:* に書き、線を越えた物を赤にする・LLM なし）
//
// 2026-12-26 統括役（竹内さん 12/26 1時「データベースのところのちゃんと整理整頓…ぐちゃぐちゃやったら意味ないというか質悪いし、
//   把握できていないようになるから、そこもちゃんと土台として強化お願いね」・KB 80941503・柱9 #1785 の今やる1つ #1784）。
//   数え方と線は app/lib/db-tidy.ts（物差しの名前の辞書もそこ）。読む: work_items・system_design_thinking（数だけ）・quality_daily（名前と日だけ）・
//   work_log（task・status・時刻だけ）・owner_questions（数だけ）。書く: --write の時だけ quality_daily の tidy:*（scope all・朝の日付 JST）。
//   quality_daily の名前の読みは約3万行なので、昼（JST 9〜22時）は読まない（--force で外す）。朝は Windows の予定の毎朝の自己改善の後に回す。
// 実行: npx tsx --env-file=.env.local scripts/audit-db-tidy.ts [--write] [--force] [--examples]
import { createClient } from "@supabase/supabase-js";
import { CURRENT_OWNERS, TIDY_LINES, isStale, kbP1Share, nearDupPairs, openWorklog, tidyReds, type TidyCounts } from "../app/lib/db-tidy";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";

const flag = (k: string) => process.argv.includes(`--${k}`);
const SOURCE = "scripts/audit-db-tidy.ts（統括役・柱9 #1784）";

type Item = { id: number; title: string | null; origin: string | null; owner: string | null; stage: string; created_at: string; progress_at: string | null };

async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const nowMs = Date.now();
  const day = new Date(nowMs + 9 * 3600_000).toISOString().slice(0, 10); // 朝の日付（JST）
  const hourJst = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
  const daytime = hourJst >= 9 && hourJst < 22;

  // ① 台帳
  const items = await fetchAllRowsResult<Item>((a, b) => sb.from("work_items").select("id, title, origin, owner, stage, created_at, progress_at").not("stage", "in", "(done,dropped)").order("id").range(a, b), { label: "work_items" });
  if (items.error || !items.data) { console.log(`台帳を読めない: ${items.error?.message}＝書かない`); process.exitCode = 1; return; }
  const open = items.data;
  const owners = new Set<string>(CURRENT_OWNERS);
  const dup = nearDupPairs(open.map((r) => ({ id: r.id, title: r.title })));

  // ② 設計知見（数だけ）
  const count = async (q: PromiseLike<{ count: number | null; error: { message: string } | null }>, label: string) => {
    const { count: n, error } = await q;
    if (error) throw new Error(`${label}: ${error.message}`);
    return n ?? 0;
  };
  const since7 = new Date(nowMs - 7 * 86_400_000).toISOString();
  const kb = (f?: (q: any) => any) => { let q: any = sb.from("system_design_thinking").select("id", { count: "exact", head: true }).eq("is_current", true); if (f) q = f(q); return q; };
  let kbCurrent = 0, kbP0 = 0, kbP1 = 0, kbNew7 = 0, ownerQuestionsOpen = 0;
  try {
    kbCurrent = await count(kb(), "設計知見");
    kbP0 = await count(kb((q) => q.eq("priority", 0)), "設計知見 P0");
    kbP1 = await count(kb((q) => q.eq("priority", 1)), "設計知見 P1");
    kbNew7 = await count(kb((q) => q.gte("created_at", since7)), "設計知見 7日");
    ownerQuestionsOpen = await count(sb.from("owner_questions").select("id", { count: "exact", head: true }).eq("status", "open"), "竹内さんへの問い");
  } catch (e) { console.log(`数を読めない: ${e instanceof Error ? e.message : String(e)}＝書かない`); process.exitCode = 1; return; }

  // ③ 物差しの名前（昼は読まない）
  let metricNames: number | null = null, metricStale7: number | null = null, metricTiny: number | null = null;
  if (!daytime || flag("force")) {
    const qd = await fetchAllRowsResult<{ metric: string; day: string }>((a, b) => sb.from("quality_daily").select("metric, day").order("id").range(a, b), { label: "quality_daily の名前" });
    if (qd.error || !qd.data) { console.log(`物差しを読めない: ${qd.error?.message}（物差しの数は書かない）`); }
    else {
      const per = new Map<string, { last: string; n: number }>();
      for (const r of qd.data) { const c = per.get(r.metric); if (!c) per.set(r.metric, { last: r.day, n: 1 }); else { c.n++; if (r.day > c.last) c.last = r.day; } }
      const cut7 = new Date(nowMs + 9 * 3600_000 - 7 * 86_400_000).toISOString().slice(0, 10);
      metricNames = per.size;
      metricStale7 = [...per.values()].filter((v) => v.last < cut7).length;
      metricTiny = [...per.values()].filter((v) => v.n <= 2).length;
    }
  } else console.log(`昼（JST ${hourJst}時）は物差しの名前を読まない（約3万行・--force で外す）`);

  // ④ 途中経過
  const wl = await fetchAllRowsResult<{ task: string; status: string; created_at: string }>((a, b) => sb.from("work_log").select("task, status, created_at").order("id").range(a, b), { label: "work_log" });
  if (wl.error || !wl.data) { console.log(`途中経過を読めない: ${wl.error?.message}＝書かない`); process.exitCode = 1; return; }
  const w = openWorklog(wl.data, nowMs, 14);

  const c: TidyCounts = {
    ledgerOpen: open.length,
    ledgerOwnerOpen: open.filter((r) => r.origin === "owner_request" || r.origin === "meeting").length,
    ledgerFoundGapOpen: open.filter((r) => r.origin === "found_gap").length,
    ledgerBuiltOffOpen: open.filter((r) => r.origin === "built_off").length,
    ledgerDupPairs: dup.pairs,
    ledgerOldOwner: open.filter((r) => !r.owner || !owners.has(r.owner)).length,
    ledgerStale14: open.filter((r) => isStale(r, nowMs, 14)).length,
    kbCurrent, kbP0, kbP1, kbNew7,
    metricNames, metricStale7, metricTiny,
    worklogOpen: w.open, worklogOpen14: w.old,
    ownerQuestionsOpen,
  };
  const reds = tidyReds(c);

  console.log(`整理の点検（${day}・JST ${hourJst}時）`);
  console.log(`  台帳: 開いている ${c.ledgerOpen}（竹内さんの頼み ${c.ledgerOwnerOpen}・自動の穴 ${c.ledgerFoundGapOpen}・作ったまま off ${c.ledgerBuiltOffOpen}）・似た題の組 ${c.ledgerDupPairs}（${dup.rows}行）・今いない持ち主か空 ${c.ledgerOldOwner}・14日進んでいない ${c.ledgerStale14}`);
  console.log(`  設計知見: 現行 ${c.kbCurrent}・P0 ${c.kbP0}・P1 ${kbP1Share(c)}%・7日で ${c.kbNew7}`);
  console.log(`  物差し: ${c.metricNames ?? "（読まない）"}種類・7日書かれていない ${c.metricStale7 ?? "-"}・2回以下 ${c.metricTiny ?? "-"}`);
  console.log(`  途中経過: 続きのある作業 ${c.worklogOpen}・14日放っておかれた ${c.worklogOpen14}／竹内さんへの開いている問い ${c.ownerQuestionsOpen}`);
  console.log(reds.length ? `  赤 ${reds.length}: ${reds.map((r) => `${r.label} ${r.value}（線 ${r.line}）`).join("／")}` : "  赤 0");
  if (flag("examples")) for (const e of dup.examples) console.log(`  似た題の例: #${e.a} と #${e.b}（近さ ${e.sim}）`);

  if (!flag("write")) { console.log("（--write で quality_daily に書く）"); return; }
  const rows: Array<{ metric: string; value: number; n?: number; detail?: Record<string, unknown> }> = [
    { metric: "tidy:ledger_open", value: c.ledgerOpen },
    { metric: "tidy:ledger_owner_open", value: c.ledgerOwnerOpen },
    { metric: "tidy:ledger_found_gap_open", value: c.ledgerFoundGapOpen, detail: { line: TIDY_LINES.ledgerFoundGapOpen } },
    { metric: "tidy:ledger_built_off_open", value: c.ledgerBuiltOffOpen },
    { metric: "tidy:ledger_dup_pairs", value: c.ledgerDupPairs, n: dup.rows, detail: { line: TIDY_LINES.ledgerDupPairs, examples: dup.examples } },
    { metric: "tidy:ledger_old_owner", value: c.ledgerOldOwner, detail: { line: TIDY_LINES.ledgerOldOwner, owners: [...CURRENT_OWNERS] } },
    { metric: "tidy:ledger_stale14", value: c.ledgerStale14, detail: { line: TIDY_LINES.ledgerStale14 } },
    { metric: "tidy:kb_current", value: c.kbCurrent },
    { metric: "tidy:kb_p0", value: c.kbP0, detail: { line: TIDY_LINES.kbP0 } },
    { metric: "tidy:kb_p1_share", value: kbP1Share(c), n: c.kbCurrent, detail: { line: TIDY_LINES.kbP1Share, p1: c.kbP1 } },
    { metric: "tidy:kb_new7", value: c.kbNew7 },
    { metric: "tidy:worklog_open", value: c.worklogOpen },
    { metric: "tidy:worklog_open14", value: c.worklogOpen14, detail: { line: TIDY_LINES.worklogOpen14 } },
    { metric: "tidy:owner_questions_open", value: c.ownerQuestionsOpen },
    { metric: "tidy:red", value: reds.length, detail: { reds } },
  ];
  if (c.metricNames !== null) rows.push(
    { metric: "tidy:metric_names", value: c.metricNames },
    { metric: "tidy:metric_stale7", value: c.metricStale7 ?? 0, detail: { line: TIDY_LINES.metricStale7 } },
    { metric: "tidy:metric_tiny", value: c.metricTiny ?? 0 },
  );
  const { error } = await sb.from("quality_daily").upsert(rows.map((r) => ({ day, scope: "all", source: SOURCE, ...r })), { onConflict: "day,metric,scope" });
  console.log(error ? `quality_daily: ${error.message}` : `quality_daily に ${rows.length}行（${day}）`);
  if (error) process.exitCode = 1;
}
main().catch((e) => { console.error(e); process.exit(1); });
