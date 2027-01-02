// scripts/audit-db-tidy.ts — 毎朝の整理の点検（DB の散らかりを数えて quality_daily の tidy:* に書き、線を越えた物を赤にする・LLM なし）
//
// 2026-12-26 統括役（竹内さん 12/26 1時「データベースのところのちゃんと整理整頓…ぐちゃぐちゃやったら意味ないというか質悪いし、
//   把握できていないようになるから、そこもちゃんと土台として強化お願いね」・KB 80941503・柱9 #1785 の今やる1つ #1784）。
//   数え方と線は app/lib/db-tidy.ts（物差しの名前の辞書もそこ）。読む: work_items・system_design_thinking（数だけ）・quality_daily（名前と日だけ）・
//   work_log（task・status・時刻だけ）・owner_questions（数だけ）。書く: --write の時だけ quality_daily の tidy:*（scope all・朝の日付 JST）。
//   quality_daily の名前の読みは約3万行なので、昼（JST 9〜22時）は読まない（--force で外す）。朝は Windows の予定の毎朝の自己改善の後に回す。
//   2026-12-26 統括役（柱9 の子 #1787）: ⑤ 試験の整理（tidy:exam_*・数え方は app/lib/exam-tidy.ts）。読む: scripts/brain-exam/spec.json（この作業ツリーの）・
//   退役の見張りの結果（<exam-cache>/problem-decisions-retired.json・W2 #1623 が毎晩の仕事で書く＝正本・ここでは数え直さない）・
//   exam_runs（label と created_at だけ）・work_items（exam_labels と updated_at だけ）。
//   2026-12-27 統括役（柱9 #1886 ③・KB 268aa254）: ⑥ 直近7日に足した行の分野の名前（tidy:ledger_area_*・辞書は app/lib/ledger-area-dict.ts）。読む: work_items（id・area だけ・済みも入れる）。
//   2026-12-30 統括役（#2093・KB e1b48e32）: ⑦ 線の門の数（tidy:ledger_line_*・数え方は scripts/lib/close-line.ts）。読む: work_items（頼みと弱い所で決めの後に作ったか7日に動いた行・next_step 込み）・
//   quality_daily（線に書かれた物差しの名前だけ14日）。
// 実行: npx tsx --env-file=.env.local scripts/audit-db-tidy.ts [--write] [--force] [--examples]
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { CURRENT_OWNERS, TIDY_LINES, isStale, kbP1Share, nearDupPairs, openWorklog, tidyReds, type TidyCounts } from "../app/lib/db-tidy";
import {
  EXAM_TIDY_LINES, examLinkCounts, examTidyCountsOf, examTidyReds, goldLinkedOf, retiredWatchOf, sameTurnTypeGroups,
  type ExamProblemLite, type ExamTidyCounts, type LinkCounts, type RetiredWatch,
} from "../app/lib/exam-tidy";
import { RETIRED_FILE } from "./exam-problem-decisions";
import { isThinDayMetric } from "../app/lib/quality-thin-day"; // 2027-01-02 作業員W2（#2255）: 材料の足りない日の行（<族>:_thin）は物差しの名前に数えない
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { ledgerAreaTally, type LedgerAreaTally } from "../app/lib/ledger-area-dict";
import { LINE_ORIGINS, LINE_RULE_SINCE, closeLineFacts, fetchLineLatest, lineTarget, parseLine, type CloseLineFacts, type CloseLineRowIn } from "./lib/close-line"; // 2026-12-30 統括役（#2093）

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
  // ①b 直近7日に足した行の分野の名前（#1886 ③・済み・落とした行も入れる＝書いた時の名前を見る）。読めなければ分野の数だけ書かない
  const area7Since = new Date(nowMs - 7 * 86_400_000).toISOString();
  const area7Rows = await fetchAllRowsResult<{ id: number; area: string | null }>((a, b) => sb.from("work_items").select("id, area").gte("created_at", area7Since).order("id").range(a, b), { label: "work_items の7日" });
  let area7: LedgerAreaTally | null = null;
  if (area7Rows.error || !area7Rows.data) console.log(`7日の行の分野を読めない: ${area7Rows.error?.message}（分野の数は書かない）`);
  else area7 = ledgerAreaTally(area7Rows.data);
  // ①c 線の門（#2093・KB e1b48e32）: 決めの後に作った頼みと弱い所の行の線なしと、7日に閉じた行で線に届いていない数（数え方は scripts/lib/close-line.ts＝流れの点検 close_line_gate と同じ関数）。
  //   読むのは出どころが頼みか弱い所で、決めの後に作ったか7日に動いた行だけ。読めなければ線の数は書かない（赤はここでは出さない＝流れの点検の行が持つ）
  let line: CloseLineFacts | null = null;
  const lineSince = new Date(LINE_RULE_SINCE).toISOString(), lineFrom = new Date(Math.max(nowMs - 7 * 86_400_000, LINE_RULE_SINCE)).toISOString();
  const lineRows = await fetchAllRowsResult<CloseLineRowIn>((a, b) => sb.from("work_items").select("id,title,origin,owner,stage,created_at,done_at,progress_at,updated_at,next_step").in("origin", [...LINE_ORIGINS])
    .or(`created_at.gte."${lineSince}",done_at.gte."${lineFrom}",progress_at.gte."${lineFrom}",updated_at.gte."${lineFrom}"`).order("id").range(a, b), { label: "work_items の線" });
  if (lineRows.error || !lineRows.data) console.log(`線の行を読めない: ${lineRows.error?.message}（線の数は書かない）`);
  else {
    const lat = await fetchLineLatest(sb, lineRows.data.filter(lineTarget).flatMap((r) => parseLine(r.next_step).terms), nowMs);
    if (lat.error) console.log(`線の物差しを読めない: ${lat.error}（線の数は書かない）`);
    else line = closeLineFacts(lineRows.data, lat.latest, nowMs);
  }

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
      for (const r of qd.data) { if (isThinDayMetric(r.metric)) continue; const c = per.get(r.metric); if (!c) per.set(r.metric, { last: r.day, n: 1 }); else { c.n++; if (r.day > c.last) c.last = r.day; } }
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

  // ⑤ 試験（#1787）: 正解の見直し待ち（見張りの結果を読むだけ）・同じ番の重なり・結果と台帳のつながり。読めなければ試験の数だけ書かない（他は書く）
  let ex: ExamTidyCounts | null = null;
  let exParts: { gold: { problems: number; linked: number }; watch: RetiredWatch; groups: string[][]; link: LinkCounts } | null = null;
  try {
    const spec = JSON.parse(readFileSync(resolve(process.cwd(), "scripts/brain-exam/spec.json"), "utf8"));
    const problems: ExamProblemLite[] = Array.isArray(spec) ? spec : spec.problems ?? Object.values(spec);
    // 見張りの結果が無い・読めない時は null を渡す（古さも null＝赤「見張りの結果が無い」・見直し待ちは書かない）
    let watchJson: unknown = null;
    try { watchJson = JSON.parse(readFileSync(RETIRED_FILE(), "utf8")); } catch { watchJson = null; }
    const watch = retiredWatchOf(watchJson, nowMs, EXAM_TIDY_LINES.retiredWatchAgeDays);
    // 辿れない試験＝14日の試験を台帳の全部の札と比べる／記録の無い札＝14日に動いた行の札を全部の試験の記録と比べる（label と exam_labels だけ読む）
    const recent = (iso: string | null | undefined) => Date.parse(String(iso ?? "")) >= nowMs - 14 * 86_400_000;
    const runs = await fetchAllRowsResult<{ label: string | null; created_at: string }>((a, b) => sb.from("exam_runs").select("label, created_at").order("id").range(a, b), { label: "exam_runs" });
    if (runs.error || !runs.data) throw new Error(`exam_runs: ${runs.error?.message}`);
    const led = await fetchAllRowsResult<{ exam_labels: string[] | null; updated_at: string }>((a, b) => sb.from("work_items").select("exam_labels, updated_at").not("exam_labels", "is", null).order("id").range(a, b), { label: "台帳の試験の札" });
    if (led.error || !led.data) throw new Error(`台帳の試験の札: ${led.error?.message}`);
    const gold = goldLinkedOf(problems);
    const groups = sameTurnTypeGroups(problems);
    const link = examLinkCounts({
      recentRuns: runs.data.filter((r) => recent(r.created_at)).map((r) => r.label ?? ""),
      allRuns: runs.data.map((r) => r.label ?? ""),
      recentLabels: led.data.filter((r) => recent(r.updated_at)).flatMap((r) => r.exam_labels ?? []),
      allLabels: led.data.flatMap((r) => r.exam_labels ?? []),
    });
    ex = examTidyCountsOf(gold, watch, groups, link);
    exParts = { gold, watch, groups, link };
  } catch (e) { console.log(`試験の整理を数えられない: ${e instanceof Error ? e.message : String(e)}（試験の数は書かない）`); }

  const c: TidyCounts = {
    ledgerOpen: open.length,
    ledgerOwnerOpen: open.filter((r) => r.origin === "owner_request" || r.origin === "meeting").length,
    ledgerFoundGapOpen: open.filter((r) => r.origin === "found_gap").length,
    ledgerBuiltOffOpen: open.filter((r) => r.origin === "built_off").length,
    ledgerDupPairs: dup.pairs,
    ledgerOldOwner: open.filter((r) => !r.owner || !owners.has(r.owner)).length,
    ledgerStale14: open.filter((r) => isStale(r, nowMs, 14)).length,
    ledgerAreaUnknown7: area7 ? area7.unknown : null,
    ledgerAreaEmpty7: area7 ? area7.empty + area7.kind : null,
    kbCurrent, kbP0, kbP1, kbNew7,
    metricNames, metricStale7, metricTiny,
    worklogOpen: w.open, worklogOpen14: w.old,
    ownerQuestionsOpen,
  };
  const reds = [...tidyReds(c), ...(ex ? examTidyReds(ex) : [])];

  console.log(`整理の点検（${day}・JST ${hourJst}時）`);
  console.log(`  台帳: 開いている ${c.ledgerOpen}（竹内さんの頼み ${c.ledgerOwnerOpen}・自動の穴 ${c.ledgerFoundGapOpen}・作ったまま off ${c.ledgerBuiltOffOpen}）・似た題の組 ${c.ledgerDupPairs}（${dup.rows}行）・今いない持ち主か空 ${c.ledgerOldOwner}・14日進んでいない ${c.ledgerStale14}`);
  if (area7) console.log(`  分野の名前（7日に足した ${area7.rows}行）: 正式 ${area7.name}・言い換え ${area7.alias}・種類の名前 ${area7.kind}・空 ${area7.empty}・辞書に無い ${area7.unknown}${area7.unknownNames.length ? `（${area7.unknownNames.slice(0, 5).map((x) => `${x.name} ${x.n}`).join("・")}）` : ""}`);
  console.log(`  設計知見: 現行 ${c.kbCurrent}・P0 ${c.kbP0}・P1 ${kbP1Share(c)}%・7日で ${c.kbNew7}`);
  if (line) console.log(`  線（#2093）: 決めの後に作った頼みと弱い所 ${line.made}本・線なし ${line.missing.length}${line.missing.length ? `（${line.missing.slice(0, 5).map((r) => `#${r.id}`).join("・")}）` : ""}・まだ始めていない弱い所の線なし ${line.deferredMissing}・数で読める ${line.readable}・文の線 ${line.textOnly}／7日に閉じた線のある ${line.closed}本のうち届いていない ${line.unmet.length}・数が出ていない ${line.noData.length}`);
  console.log(`  物差し: ${c.metricNames ?? "（読まない）"}種類・7日書かれていない ${c.metricStale7 ?? "-"}・2回以下 ${c.metricTiny ?? "-"}`);
  console.log(`  途中経過: 続きのある作業 ${c.worklogOpen}・14日放っておかれた ${c.worklogOpen14}／竹内さんへの開いている問い ${c.ownerQuestionsOpen}`);
  if (ex && exParts) console.log(`  試験: 問題 ${ex.problems}・試す決めの欄を持つ ${ex.goldLinkedShare ?? "-"}%・正解の見直し待ち ${ex.retiredPending ?? "-"}（見張り #1623 の結果・${ex.retiredWatchAgeDays === null ? "結果が無い" : `${ex.retiredWatchAgeDays}日前`}・${exParts.watch.examples.map((r) => `${r.kb}→${r.by ?? "?"}:${r.problems.join("/")}`).join(" ") || "なし"}）・同じ番で同じ型 ${ex.sameTurnType}（${exParts.groups.map((g) => g.join("+")).join(" ") || "なし"}）／14日の試験 ${exParts.link.runs}本のうち台帳から辿れない ${ex.runsUnlinkedShare ?? "-"}%・台帳の試験の札 ${exParts.link.labels}本のうち試験の記録が無い ${ex.labelsNoRunShare ?? "-"}%`);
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
  if (area7) rows.push(
    { metric: "tidy:ledger_area_unknown7", value: area7.unknown, n: area7.rows, detail: { line: TIDY_LINES.ledgerAreaUnknown7, names: area7.unknownNames.slice(0, 20), dict: "app/lib/ledger-area-dict.ts" } },
    { metric: "tidy:ledger_area_empty7", value: area7.empty + area7.kind, n: area7.rows, detail: { line: TIDY_LINES.ledgerAreaEmpty7, empty: area7.empty, kind: area7.kind, kinds: area7.kindNames } },
    { metric: "tidy:ledger_area_alias7", value: area7.alias, n: area7.rows, detail: { aliases: area7.aliasNames.slice(0, 20) } },
  );
  // 2026-12-30 統括役（#2093）: 線の門の数（#2093 の線「tidy:ledger_line_missing ≦ 0 ／ tidy:ledger_line_closed_unmet ≦ 0」はこの2行を読む）
  if (line) rows.push(
    { metric: "tidy:ledger_line_missing", value: line.missing.length, n: line.made, detail: { gate: "close_line_gate（#2093）", ids: line.missing.slice(0, 20).map((r) => r.id), deferredMissing: line.deferredMissing } },
    { metric: "tidy:ledger_line_closed_unmet", value: line.unmet.length + line.noData.length, n: line.closed, detail: { unmet: line.unmet.slice(0, 20).map((r) => ({ id: r.id, terms: r.terms })), noData: line.noData.slice(0, 20).map((r) => ({ id: r.id, terms: r.terms })) } },
    { metric: "tidy:ledger_line_readable_share", value: line.readable + line.textOnly ? Math.round((line.readable / (line.readable + line.textOnly)) * 1000) / 10 : 0, n: line.readable + line.textOnly },
  );
  if (ex && exParts) {
    rows.push(
      { metric: "tidy:exam_problems", value: ex.problems },
      { metric: "tidy:exam_same_turn_type", value: ex.sameTurnType, detail: { line: EXAM_TIDY_LINES.sameTurnType, groups: exParts.groups.slice(0, 10) } },
    );
    // 見直し待ちは見張りの結果が新しい時だけ（古い・無い時は書かず、赤 exam_retired_watch_* が出る）
    if (ex.retiredPending !== null) rows.push({ metric: "tidy:exam_gold_retired", value: ex.retiredPending, detail: {
      line: EXAM_TIDY_LINES.retiredPending, from: "scripts/exam-problem-decisions.ts --retired-watch（#1623）", ageDays: ex.retiredWatchAgeDays,
      reviewed: exParts.watch.reviewed, examples: exParts.watch.examples,
    } });
    if (ex.goldLinkedShare !== null) rows.push({ metric: "tidy:exam_gold_linked_share", value: ex.goldLinkedShare, n: ex.problems });
    if (ex.runsUnlinkedShare !== null) rows.push({ metric: "tidy:exam_runs_unlinked_share", value: ex.runsUnlinkedShare, n: exParts.link.runs, detail: { line: EXAM_TIDY_LINES.runsUnlinkedShare, examples: exParts.link.unlinkedExamples } });
    if (ex.labelsNoRunShare !== null) rows.push({ metric: "tidy:exam_labels_no_run_share", value: ex.labelsNoRunShare, n: exParts.link.labels, detail: { line: EXAM_TIDY_LINES.labelsNoRunShare, examples: exParts.link.noRunExamples } });
  }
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
