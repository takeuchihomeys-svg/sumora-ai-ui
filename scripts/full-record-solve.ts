// scripts/full-record-solve.ts — 全部の記録の物差し 段2〜4（台帳 #1682 ②③④・KB b8746c44）の入口。--plan と --summarize は LLM 0・DB 0（手元の表だけ・本文は読まない）
//   部品と決まり（形・前提・入れ物・取っておいた組・夜の回の決め）は scripts/lib/full-record-solve.ts の頭の注
// 2026-12-26 作業員W2（統括役の決め 12/26 10時台 ①「昼は純関数と --plan・--summarize まで」②「--plan に晩の番の数と費用の見込み」）
// 実行:
//   今夜の番を選ぶ: npx tsx scripts/full-record-solve.ts --plan [--cap=120] [--night=YYYY-MM-DD] [--ref=<版>] [--cost-dir=<brain-exam の results>] [--write]
//     （上限は --cap → env FULL_RECORD_SOLVE_CAP → 既定 120。--write で <exam-cache>/full-record-solve/plan-<晩>.json に書く・無ければ見るだけ）
//   数える（朝の1行の元）: npx tsx scripts/full-record-solve.ts --summarize [--write]（--write で <exam-cache>/full-record-solve/summary.json）
//   正解の一手（#1826・統括役 12/26 11時台）: <exam-cache>/full-record/now-button.jsonl があれば今のボタンで読んだ一手（ア・イ・ウ）・--orig-act で元の一手のまま
//   解く（夜・今のブレインに）: まだ作っていない（統括役の決め 12/26 ②: 案が通った晩から・DeepSeek だけ・係の順番待ち exam-conductor --add・exam_runs に1行）
import { mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import {
  FULL_RECORD_TURNS_FILE, SOLVE_CAP_ENV, SOLVE_DIR, SOLVE_NIGHT_ENV, SOLVE_SUMMARY_FILE, SOLVE_ITEMS, SOLVE_ITEM_NOTE,
  costPerTurnOf, examCostSamplesOf, planCostOf, readFullRecordSummary, readFullRecordTurns, readNowButtonActs, readSolveRows, routeAgreeMorningLine, withNowButtonActs,
  NOW_BUTTON_TURNS_FILE, type SolveTurnIn,
  solveCapOf, solveCostOf, solveEligible, solveKeyOf, solveMorningLine, solveNightGuardOf, solvePlanFileOf, solvePlanOf, solveSummaryOf, upcomingNightKeyOf,
} from "./lib/full-record-solve";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);
const root = examCacheRoot();
const pct = (a: number, b: number) => (b ? `${Math.round((1000 * a) / b) / 10}%` : "—");
const num = (x: number) => x.toLocaleString("en-US");
const jst = (iso: string | null) => (iso ? new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ") : "—");

function headRef(): string {
  try { return execFileSync("git", ["rev-parse", "--short=9", "HEAD"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return "unknown"; }
}

/** #1826: 正解の一手を今のボタンの一手に（now-button.jsonl があれば・--orig-act で元の一手のまま）。1行の見出しを返す */
function nowButtonTurns(turns: SolveTurnIn[]): { turns: SolveTurnIn[]; line: string } {
  if (flag("orig-act")) return { turns, line: "  正解の一手: 元の一手（--orig-act・今のボタンで読んだ印を使わない）" };
  const nb = readNowButtonActs(root);
  if (!nb.at) return { turns, line: `  正解の一手: 元の一手（今のボタンの印が無い: ${NOW_BUTTON_TURNS_FILE(root)}・夜の scripts/now-button-label.ts の後から今のボタンで）` };
  const w = withNowButtonActs(turns, nb.by);
  return { turns: w.turns, line: `  正解の一手: 今のボタンで読む（#1826・印 ${num(nb.by.size)}番 ${jst(nb.at)}・読めない ${nb.bad}）→ 一手が変わる番 ${num(w.changed)}（${Object.entries(w.byLabel).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}）・元の一手は actOrig（--orig-act で元のまま）` };
}

function plan(): void {
  const { turns: turnsRaw, bad, at } = readFullRecordTurns(root);
  const nbT = nowButtonTurns(turnsRaw);
  const turns = nbT.turns;
  if (!turns.length) { console.error(`全部の記録の表が無い・空（${FULL_RECORD_TURNS_FILE(root)}）。晩の費用0の仕事 full-record-turns を先に`); process.exitCode = 2; return; }
  const night = arg("night") || upcomingNightKeyOf(Date.now());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(night)) { console.error(`--night は YYYY-MM-DD（${night}）`); process.exitCode = 2; return; }
  const { rows, bad: badRows } = readSolveRows(root);
  const capR = solveCapOf(process.env, arg("cap") || null);
  const ref = arg("ref") || headRef();
  const p = solvePlanOf(turns, rows, { cap: capR.cap, ref, night });
  const costDir = arg("cost-dir") || join(process.cwd(), "scripts", "brain-exam", "results");
  const cost = solveCostOf(rows) ?? costPerTurnOf(examCostSamplesOf(costDir, { take: 40 }));
  const est = planCostOf(p.picks.length, cost);
  const guard = solveNightGuardOf({ ...process.env, ...SOLVE_NIGHT_ENV });
  const s = p.stats;
  const w = (k: "new" | "other_ref" | "again") => p.picks.filter((x) => x.why === k).length;
  const hold = p.picks.filter((x) => x.group === "hold").length;
  console.log(`全部の記録の物差し ② 今夜の番（#1682・LLM 0・DB 0）: 晩 ${night}・版 ${ref}`);
  console.log(`  表: ${num(turns.length)}番（turns.jsonl ${jst(at)}・読めない行 ${bad}）→ 作り直せる番 ${num(s.cands)}（${s.convs}会話・取っておいた組 ${num(s.holdCands)}番＝会話の5つに1つ）`);
  console.log(`  解いた行: ${num(rows.length)}（読めない ${badRows}）・今夜すでに ${p.doneTonight}番 → まだ ${num(s.never)}・ほかの版だけ ${num(s.otherRef)}・今の版 ${num(s.sameRef)}`);
  console.log(`  今夜の番: ${p.picks.length}（上限 ${p.cap}・${capR.src === "default" ? `既定（${SOLVE_CAP_ENV} で変える）` : capR.src === "env" ? SOLVE_CAP_ENV : "--cap"}${capR.note ? `・${capR.note}` : ""}）＝まだ ${w("new")}・ほかの版 ${w("other_ref")}・今の版 ${w("again")}｜当てる組 ${p.picks.length - hold}・取っておいた組 ${hold}（効き目の見張りだけ）`);
  console.log(nbT.line);
  console.log(`  一回り: まだの番を全部解くまで ${s.nightsToFirstCover ?? "—"}晩・表の全部で ${s.cycleNights ?? "—"}晩`);
  const scenes = Object.entries(s.byScene).sort((a, b) => b[1].cands - a[1].cands);
  console.log(`  場面（表→今夜）: ${scenes.map(([k, v]) => `${k} ${pct(v.cands, s.cands)}→${pct(v.picks, p.picks.length)}`).join(" ／ ")}`);
  const src = cost.src === "solves" ? `この回の行 ${cost.rows}本` : cost.src === "exam" ? `DeepSeek のブレインの段の直近 ${cost.runs}回（${cost.rows}行・${cost.labels.slice(0, 3).join(",")}${cost.labels.length > 3 ? "…" : ""}）` : `過去の実額が無い（${costDir}）`;
  console.log(`  費用の見込み: 1番 ${cost.perTurn == null ? "—" : `$${cost.perTurn}`}（中央）・高め ${cost.p90 == null ? "—" : `$${cost.p90}`}（p90）＝${src}` +
    `${est.usd == null ? "" : ` → 今夜 約 $${est.usd.toFixed(2)}（高め $${(est.hi ?? 0).toFixed(2)}）${est.capUsd == null ? "" : `→ 係の上限の目安 --cap-usd=${est.capUsd.toFixed(1)}`}`}`);
  console.log(`  夜の回（まだ流さない・案が通った晩から）: DeepSeek だけ（${Object.entries(SOLVE_NIGHT_ENV).map(([k, v]) => `${k}=${v}`).join("・")}・setupLlmTest を通す・Claude は使わない）・係の順番待ち（exam-conductor --add・札つき）・exam_runs に1行｜今の env の守り: ${guard.ok ? "OK" : `断る（${guard.why.join("／")}）`}`);
  if (flag("write")) {
    mkdirSync(SOLVE_DIR(root), { recursive: true });
    const f = solvePlanFileOf(root, night);
    writeFileSync(f, JSON.stringify({ ...p, at: new Date().toISOString(), capSrc: capR.src, capNote: capR.note, table: { file: FULL_RECORD_TURNS_FILE(root), at, turns: turns.length, bad }, solvesBad: badRows, cost: { ...cost, ...est }, nightEnv: SOLVE_NIGHT_ENV, guard }, null, 1));
    console.log(`  書いた: ${f}`);
  } else console.log("  （見るだけ・書く時は --write）");
}

function summarize(): void {
  const now = Date.now();
  const { rows, bad } = readSolveRows(root);
  const nbT = nowButtonTurns(readFullRecordTurns(root).turns);
  const turns = nbT.turns;
  const candKeys = turns.length ? new Set(turns.filter(solveEligible).map(solveKeyOf)) : null;
  const s = solveSummaryOf(rows, { nowIso: new Date(now).toISOString(), candKeys, bad });
  console.log(`全部の記録の物差し ③ 数え（#1682・LLM 0・DB 0）: 行 ${num(rows.length)}（読めない ${bad}）・晩 ${s.nights.count}（${s.nights.first ?? "—"}〜${s.nights.last ?? "—"}）`);
  console.log(routeAgreeMorningLine(readFullRecordSummary(root), now));
  console.log(nbT.line);
  console.log(solveMorningLine(s, now) ?? `- 全部の記録の一致（今のブレイン・#1682）: まだ解いていない（作り直せる ${candKeys ? num(candKeys.size) : "—"}番・② の夜の回から）`);
  if (s.solved) {
    for (const r of ["aix", "reply"] as const) console.log(`  竹内さんが ${r === "aix" ? "AIX" : "返信"} の番: ${SOLVE_ITEMS.map((it) => `${SOLVE_ITEM_NOTE[it]} ${s.byGoldRoute[r][it].n ? `${s.byGoldRoute[r][it].pct}%（${s.byGoldRoute[r][it].n}）` : "—"}`).join("・")}`);
    const sc = Object.entries(s.byScene).sort((a, b) => b[1].n - a[1].n).slice(0, 9);
    console.log(`  場面ごとの 返信か AIX か: ${sc.map(([k, v]) => `${k} ${v.route.pct ?? "—"}%（${v.n}）`).join(" ／ ")}`);
    console.log(`  版: ${s.refs.map((r) => `${r.ref} ${r.keys}番`).join("・")}｜解いた道: ${s.models.map((m) => `${m.model} ${m.keys}番`).join("・")}（DeepSeek で解いた数は本番の Claude の一致ではない）｜2択 ${s.twoChoice}番｜表に無い鍵 ${s.orphan}｜費用 $${s.usd.total}（1番 ${s.usd.perTurn == null ? "—" : `$${s.usd.perTurn}`}）`);
    console.log(`  学びに渡す名簿（当てる組だけ）: 外れの番 ${s.missKeys.length}・前の版より悪くなった番 ${s.worseKeys.length}`);
  }
  if (flag("write")) { mkdirSync(SOLVE_DIR(root), { recursive: true }); writeFileSync(SOLVE_SUMMARY_FILE(root), JSON.stringify(s, null, 1)); console.log(`  書いた: ${SOLVE_SUMMARY_FILE(root)}`); }
}

if (flag("plan")) plan();
else if (flag("summarize")) summarize();
else if (flag("run")) { console.error("解く回（今のブレインに解かせる夜の回）はまだ作っていない（統括役の決め 12/26 ②: 案が通った晩から・DeepSeek だけ・係の順番待ち・exam_runs に1行）"); process.exitCode = 2; }
else { console.log("使い方: --plan [--cap=] [--night=] [--ref=] [--cost-dir=] [--write] ／ --summarize [--write]（どちらも LLM 0・DB 0・--orig-act で正解を元の一手のまま）"); process.exitCode = 2; }
