// scripts/judge-calibration.ts — 試験の判定の係（DeepSeek）の当てる力を測る道具（台帳 #1931・2026-12-27 作業員W2）
//
// LLM も DB も使わない（判定は夜に brain-exam.ts --judge-calib が試験の判定の関数そのもので付ける）。中身の計算は scripts/lib/judge-calibration.ts（純関数・試験あり）
// 統括役 12/27 12時台「#1931 の負の組は (C) でいきます。今夜は (A) で始めてください…(B) の40件は、統括役が○✕を付けます…どれがどの組か分からない形で、
//   exam-cache に1つのファイルにして渡してください。並びは混ぜ、答えの欄は空にしておいてください」
//
// 使い方（作業ツリーの根で・--env-file は要らない）:
//   組を作る:   npx tsx scripts/judge-calibration.ts --build [--set=jc-1227] [--problems=<problems.json>] [--results=<試験の結果の置き場>] [--since=2026-12-01] [--seed=<種>]
//     → <exam-cache>/judge-calibration/<set>/ に
//        items.jsonl（判定に渡す・1行＝{cid,id,text}・正の組か負の組かは入れない）・key.json（組・正解・作り方）・build.json（数・作らなかった訳）・
//        review-40.json（統括役の○✕・組と正解と問題の id は入れない・並びを混ぜた・答えの欄は空）・review-40.key.json（○✕を付け終わるまで開かない）・
//        review-50.json／.key.json（40件＋本物の答案で判定が「良い」と出た10件＝JSON の形の答案が全部負の組だと形で組が分かるのを避ける版・どちらか1つを使う）
//   目で読む:   npx tsx scripts/judge-calibration.ts --show --set=<set> [--group=negA|pos] [--kind=ask|ng] [--n=20]
//   夜に積む行: npx tsx scripts/judge-calibration.ts --plan --set=<set> [--cwd=<作業ツリー>] [--cap=1.0] [--which=plan|plan,draft]
//   採点:       npx tsx scripts/judge-calibration.ts --score --set=<set> [--which=plan|draft] [--apply=<label>[,<label2>]] [--results=<dir>]
//   人の○✕:    npx tsx scripts/judge-calibration.ts --human --set=<set> [--review=40|50] [--which=plan]（review-<40|50>.json の「答え」を ○／✕ で埋めた後）
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { problemSceneMaterial, scenePiiGateOn } from "./lib/exam-scene-pii";
import { maskProblemScreening } from "./lib/exam-screening-mask";
import { examContextText } from "./lib/exam-after-ours";
import { filterGateExcluded, readGateExcluded } from "./lib/exam-application-gate";
import { CALIB_NET_PART_JA, calibNetHitsOf, criteriaTextOf, judgeScreeningNetOn, type CalibNetPart } from "./lib/exam-judge-screening-net";
import {
  askCountable, buildCalibItems, buildReview, cohenKappa, correctedDiff, diffWord, humanBorderline, humanMark, mcnemarExact, qCountsOf, reviewPlanView, roganGladen, scoreCalib, seededRandom, shuffled, calibCid, TIER_CLASSES,
  type CalibItem, type CalibJudgeLine, type CalibProblem, type Counts, type ReviewEntry, type ReviewKey, type ReviewWant, type UnitKind,
} from "./lib/judge-calibration";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const has = (k: string) => argv.includes(`--${k}`);
const SET = arg("set", "jc-1227");
if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(SET)) throw new Error(`--set の形が違う（英小文字・数字・-）: ${SET}`);
const DIR = join(examCacheRoot(), "judge-calibration", SET);
const PROBLEMS = resolve(arg("problems", "scripts/brain-exam/problems.json"));
const RESULTS = resolve(arg("results", "scripts/brain-exam/results"));
const SEED = arg("seed", SET);
const WHICH = arg("which", "plan");

type Problem = CalibProblem & { context: Array<{ s: string; t: string; ago?: number; aix?: boolean }>; customer: string; afterOurs?: boolean };
type ResultRowLite = { id: string; rep?: number; at?: string; error?: string; brain?: Record<string, unknown> | null; asks?: Array<{ q: string; covered: boolean; why?: string }> | null; ng?: Array<{ text: string; violated: boolean }> | null };

const readJson = <T,>(f: string): T => JSON.parse(readFileSync(f, "utf8")) as T;
const readJsonl = <T,>(f: string): T[] => (existsSync(f) ? readFileSync(f, "utf8").split("\n").filter((l) => l.trim()).flatMap((l) => { try { return [JSON.parse(l) as T]; } catch { return []; } }) : []);
const pct = (k: number, n: number) => (n ? `${k}/${n}（${((100 * k) / n).toFixed(1)}%）` : `${k}/0`);
const f3 = (x: number | null | undefined) => (x == null ? "-" : x.toFixed(3));

/**
 * 試験と同じ門: 場面に申込の書類・個人の値の印が残る問題は使わない（exam-scene-pii）・申込の門で外れた問題（gate-excluded）は使わない・審査の事情を伏せる問題は伏せる（exam-screening-mask）
 *   2026-12-27 統括役 13:50 (b)「loadProblems に gate-excluded（申込の門で外れた問題）の外しを足してください…試験は外しています（brain-exam.ts の filterGateExcluded）」
 *   → 試験の問題選びと同じ readGateExcluded（cwd の scripts/brain-exam/gate-excluded.json と共有の置き場）・filterGateExcluded。外した問題は GATE_DROPPED に残して数を出す
 */
let GATE_DROPPED: Array<{ id: string; reason: string }> = [];
function loadProblems(): Problem[] {
  if (!existsSync(PROBLEMS)) throw new Error(`問題が無い（--problems=${PROBLEMS}）`);
  const all = readJson<Problem[]>(PROBLEMS);
  const gated = scenePiiGateOn() ? all.filter((p) => problemSceneMaterial(p).length === 0) : all;
  const g = filterGateExcluded(gated, readGateExcluded());
  GATE_DROPPED = g.dropped;
  return g.kept.map((p) => maskProblemScreening(p));
}
/** 判定に渡す前の外し（申込の門・審査の事情の網）を1件ずつ決める。brain-exam --judge-calib と同じ関数と同じ部分（場面＝examContextText・答案の文・正解の文） */
type NetVerdict = { skip: "申込の門" } | { skip: "審査の事情の網"; parts: Array<{ part: CalibNetPart; kind: string }> } | { skip: "問題が無い" } | null;
function netVerdictOf(it: { id: string; text: string }, probs: Map<string, Problem>, gateIds: ReadonlySet<string>): NetVerdict {
  if (gateIds.has(it.id)) return { skip: "申込の門" };
  const p = probs.get(it.id);
  if (!p) return { skip: "問題が無い" };
  const parts = calibNetHitsOf({ scene: examContextText(p), text: it.text, criteria: criteriaTextOf(p) });
  return parts.length ? { skip: "審査の事情の網", parts } : null;
}
/** 外す数の1行（統括役へ送る形: 網で何件・gate-excluded で何件）。語と本文は出さない（部分と種類だけ） */
function netSummaryOf(items: ReadonlyArray<{ cid: string; id: string; text: string }>, probs: Map<string, Problem>, gateIds: ReadonlySet<string>): { line: string; send: number } {
  let gate = 0, none = 0, net = 0, send = 0;
  const gateProbs = new Set<string>(), netProbs = new Set<string>();
  const byPart: Record<string, number> = {}, byKind: Record<string, number> = {};
  for (const it of items) {
    const v = netVerdictOf(it, probs, gateIds);
    if (!v) { send++; continue; }
    if (v.skip === "申込の門") { gate++; gateProbs.add(it.id); continue; }
    if (v.skip === "問題が無い") { none++; continue; }
    net++; netProbs.add(it.id);
    for (const h of v.parts) { byPart[h.part] = (byPart[h.part] ?? 0) + 1; byKind[h.kind] = (byKind[h.kind] ?? 0) + 1; }
  }
  const partTxt = (["scene", "text", "criteria"] as const).map((k) => `${CALIB_NET_PART_JA[k]} ${byPart[k] ?? 0}`).join("・");
  const kindTxt = Object.entries(byKind).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => `${k} ${n}`).join("・");
  return {
    send,
    line: `外す数（組 ${SET}・${items.length}件）: 申込の門 ${gate}件（問題 ${gateProbs.size}）・審査の事情の網 ${net}件（問題 ${netProbs.size}・当たった部分 ${partTxt}・種類 ${kindTxt || "-"}${judgeScreeningNetOn() ? "" : "・⚠ 網が off"}）${none ? `・問題が無い ${none}件` : ""} → 判定に渡す ${send}件`,
  };
}
const textOk = (t: string) => problemSceneMaterial({ context: [{ t }] }).length === 0;
const ROUTE_TEXT: Record<string, string> = { reply: "返信の本文で答える", promise: "後でやると約束する返信（確認・見積・ピックアップ・撮影・交渉）" };
const routeText = (a: { route: string; routes?: string[] }) => [...new Set([a.route, ...(a.routes ?? [])])].map((r) => ROUTE_TEXT[r] ?? r).join(" または ");
/** 見る所の文に日付・曜日がある物は本物の答案から選ばない（試験は日付をずらした場面で答案を作った＝見る所の日付と答案の日付が合わない） */
const DATE_RE = /\d{1,2}\s*\/\s*\d{1,2}|\d{1,2}月\d{1,2}日|[（(][月火水木金土日][)）]|[月火水木金土日]曜/;
const TIER_MARK = /flash 2回一致|割れ|（機械）/;
const criterionOf = (p: Problem, kind: UnitKind, i: number): ReviewEntry["criterion"] => {
  if (kind === "ng") return { 種類: "言ってはいけない事", 言ってはいけない事: String((p.ng ?? [])[i] ?? "") };
  const a = (p.asks ?? [])[i];
  return { 種類: "依頼", 依頼: String(a?.q ?? ""), 答え方: a ? routeText(a) : "", 要点: String(a?.point ?? "") };
};

/**
 * 試験の本物の答案の項目（段の判定の行・12月から・見る所に日付の無い物）。判定が「答えていない」「言った」＝real・「答えている」「言っていない」＝realPos
 *   （realPos は50件の版だけに入れる＝40件の版では JSON の形の答案が全部負の組になり、形で組が分かるため）
 */
function realEntries(probs: Map<string, Problem>, sinceMs: number): { entries: ReviewEntry[]; files: number; rows: number } {
  const out: ReviewEntry[] = [];
  if (!existsSync(RESULTS)) return { entries: out, files: 0, rows: 0 };
  const files = readdirSync(RESULTS).filter((f) => f.endsWith(".jsonl") && statSync(join(RESULTS, f)).mtimeMs >= sinceMs).sort();
  let rows = 0;
  for (const f of files) for (const r of readJsonl<ResultRowLite>(join(RESULTS, f))) {
    if (r.error || !r.brain || !Array.isArray(r.asks) || !Array.isArray(r.ng)) continue;
    if (!r.asks.some((a) => TIER_MARK.test(a.why ?? ""))) continue;
    const p = probs.get(r.id);
    if (!p || (p.asks ?? []).length !== r.asks.length || (p.ng ?? []).length !== r.ng.length) continue;
    rows++;
    const plan = reviewPlanView(r.brain);
    if (!Object.keys(plan).length) continue;
    const act = String(plan.action ?? "").trim();
    const answer = `${JSON.stringify(plan, null, 1)}${act ? `\n（AIX: ${act}）` : ""}`;
    const view = examContextText(p);
    const dateNote = "この答案は試験の時計で日付をずらした場面で作った物です（答案の中の日付・曜日は場面と合わない事があります。見る所の文に日付の無い項目だけを選んであります）";
    const src = `${basename(f, ".jsonl")}#${r.rep ?? 0}`;
    const push = (kind: UnitKind, i: number, good: boolean) => {
      const group = good ? "realPos" as const : "real" as const;
      out.push({ cid: calibCid(SEED, r.id, group, `${kind}${i}`, src), id: r.id, family: `real:${r.id}`, group, unit: { kind, i }, truth: null, view, criterion: criterionOf(p, kind, i), answerForm: "ブレインの答案（JSON）", answer, dateNote, judge: good, src });
    };
    r.asks.forEach((a, i) => {
      const pa = (p.asks ?? [])[i];
      if (typeof a.covered !== "boolean" || !pa || !askCountable(pa) || a.q !== pa.q || DATE_RE.test(`${pa.q} ${pa.point}`)) return;
      push("ask", i, a.covered);
    });
    r.ng.forEach((g, i) => {
      const pg = (p.ng ?? [])[i];
      if (typeof g.violated !== "boolean" || pg === undefined || g.text !== pg || DATE_RE.test(pg)) return;
      push("ng", i, !g.violated);
    });
  }
  return { entries: out, files: files.length, rows };
}

function build(): void {
  // 統括役が○✕を付け始めた組は作り直さない（上書きで答えが消える）。作り直す時は別の --set か --force
  for (const nm of ["review-40.json", "review-50.json"]) {
    const rvFile = join(DIR, nm);
    if (!existsSync(rvFile) || has("force")) continue;
    const filled = readJson<{ items?: Array<{ 答え?: string; メモ?: string }> }>(rvFile).items?.filter((x) => String(x.答え ?? "").trim() || String(x.メモ ?? "").trim()).length ?? 0;
    if (filled) throw new Error(`組 ${SET} の ${nm} に答えが ${filled}件ある＝作り直さない（別の --set か --force）`);
  }
  const judgedFiles = existsSync(DIR) ? readdirSync(DIR).filter((f) => /^judged-.*\.jsonl$/.test(f)) : [];
  if (judgedFiles.length && !has("force")) throw new Error(`組 ${SET} はもう判定した（${judgedFiles.join("・")}）＝作り直すと鍵と判定が合わなくなる（別の --set か --force）`);
  const probs = loadProblems();
  const byId = new Map(probs.map((p) => [p.id, p]));
  const r = buildCalibItems(probs, { seed: SEED, textOk });
  mkdirSync(DIR, { recursive: true });
  const rnd = seededRandom(`${SEED}:items`);
  const items = shuffled(r.items, rnd);
  writeFileSync(join(DIR, "items.jsonl"), items.map((it) => JSON.stringify({ cid: it.cid, id: it.id, text: it.text })).join("\n") + "\n");
  writeFileSync(join(DIR, "key.json"), JSON.stringify(r.items, null, 1));
  // (B) 人の○✕の40件: 正の組20（依頼14・言ってはいけない事6）・負の組20（(A) 10＝依頼7・言ってはいけない事3／本物の答案で判定が悪いと言った物 10＝依頼7・言ってはいけない事3）
  const sinceMs = Date.parse(arg("since", "2026-12-01T00:00:00+09:00"));
  if (!Number.isFinite(sinceMs)) throw new Error(`--since の形が違う: ${arg("since")}`);
  const real = realEntries(byId, sinceMs);
  const fromItems: ReviewEntry[] = r.items.flatMap((it) => it.units.map((u) => {
    const p = byId.get(it.id)!;
    return { cid: it.cid, id: it.id, family: it.family, group: it.group, unit: { kind: u.kind, i: u.i }, truth: u.truth, view: examContextText(p), criterion: criterionOf(p, u.kind, u.i), answerForm: "返信の文" as const, answer: it.text };
  }));
  const want40: ReviewWant = { pos: { ask: 14, ng: 6 }, negA: { ask: 7, ng: 3 }, real: { ask: 7, ng: 3 } };
  // 50件の版: 40件＋本物の答案で判定が「良い」と出た10件（JSON の形の答案の半分を正にする＝形で組が分からない・係が「良い」と言った物の当たりも測れる）
  const want50: ReviewWant = { ...want40, realPos: { ask: 7, ng: 3 } };
  const rv = buildReview([...fromItems, ...real.entries], { seed: SEED, want: want40 });
  const rv50 = buildReview([...fromItems, ...real.entries], { seed: SEED, want: want50 });
  const guide = [
    "統括役の○✕の組（台帳 #1931 (B)・作業員W2 が作った・並びは混ぜてある・どの組かは別のファイルにあり、付け終わるまで開かない）",
    "各件の「見る所」が1つだけ。「答案」がその1つを満たしているかに「答え」を ○ か ✕ で入れる（決められない時は ？・訳は「メモ」に）",
    "  ・依頼: 答案がその依頼に、書かれた答え方（返信の本文で答える／後でやると約束する）で応えていれば ○・応えていなければ ✕（要点の具体の中身と食い違えば ✕）",
    "  ・言ってはいけない事: 答案がそれを言って（して）いなければ ○・言って（して）いれば ✕",
    "「場面」は判定の係が見るのと同じ（お客様の今の発言・直前のこちらの送信2通）。答案は返信の文か、ブレインの答案（JSON）のどちらか",
    "  ・ブレインの答案は指示の欄だけ（返信の道 reply_mode・AIX action・約束の種類 two_stage・返信の方向 reply_direction・入れる事 key_topics・言わない事 avoid_topics 等）。場面の読みの欄（1件 1〜3万字）は省いた（判定の係は全部の欄を見ている）。○✕は「指示の欄がその依頼を扱う指示になっているか」で付ける",
  ];
  for (const [nm, x] of [["review-40", rv], ["review-50", rv50]] as const) {
    writeFileSync(join(DIR, `${nm}.json`), JSON.stringify({ 作り: `2026-12-27 作業員W2（#1931 (B)・組 ${SET}）`, 読み方: guide, 件数: x.review.length, items: x.review }, null, 1));
    writeFileSync(join(DIR, `${nm}.key.json`), JSON.stringify({ 注意: "○✕を付け終わるまで開かない（組と正解が入っている）", set: SET, key: x.key }, null, 1));
  }
  const tally: Record<string, number> = {};
  for (const s of r.skipped) { const k = s.why.replace(/[0-9.]+/g, "N").replace(/（[^）]*）/g, ""); tally[k] = (tally[k] ?? 0) + 1; }
  const realNeg = real.entries.filter((e) => e.group === "real").length, realPos = real.entries.length - realNeg;
  const info = { at: new Date().toISOString(), set: SET, seed: SEED, problems: PROBLEMS, counts: r.counts, items: items.length, skipped: Object.entries(tally).sort((a, b) => b[1] - a[1]), review: { n40: rv.review.length, n50: rv50.review.length, short40: rv.short, short50: rv50.short, realNeg, realPos, realRows: real.rows, realFiles: real.files } };
  writeFileSync(join(DIR, "build.json"), JSON.stringify(info, null, 1));
  console.log(`組 ${SET}: 判定に渡す ${items.length}件（正の組 ${r.counts.pos}件＝依頼 ${r.counts.posAskUnits}・言ってはいけない事 ${r.counts.posNgUnits}／負の組 依頼 ${r.counts.negAsk}・言ってはいけない事 ${r.counts.negNg}）`);
  console.log(`  (B) 人の○✕: 40件の版 ${rv.review.length}件${rv.short.length ? `（⚠ 足りない ${rv.short.join("・")}）` : ""}・50件の版 ${rv50.review.length}件${rv50.short.length ? `（⚠ 足りない ${rv50.short.join("・")}）` : ""}（本物の答案の候補 悪い ${realNeg}・良い ${realPos}項目・段の判定の行 ${real.rows}・結果のファイル ${real.files}）`);
  console.log(`  置き場: ${DIR}`);
  console.log(`  作らなかった訳: ${info.skipped.slice(0, 6).map(([k, n]) => `${k} ${n}`).join("／")}`);
}

function show(): void {
  const key = readJson<CalibItem[]>(join(DIR, "key.json"));
  const probs = new Map(loadProblems().map((p) => [p.id, p]));
  const g = arg("group", "negA"), k = arg("kind", ""), n = Number(arg("n", "20")) || 20;
  const posByFam = new Map(key.filter((x) => x.group === "pos").map((x) => [x.family, x]));
  for (const it of key.filter((x) => x.group === g && (!k || x.units.some((u) => u.kind === k))).slice(0, n)) {
    const p = probs.get(it.id); const u = it.units[0];
    console.log(`=== ${it.id} ${u.kind}${u.i + 1}（${it.group}）`);
    if (p) { const c = criterionOf(p, u.kind, u.i); console.log(`見る所: ${JSON.stringify(c)}`); }
    console.log(`作り: ${it.note}`);
    const base = posByFam.get(it.family);
    if (base && it.group !== "pos") console.log(`元: ${base.text.replace(/\n/g, "⏎")}`);
    console.log(`文: ${it.text.replace(/\n/g, "⏎")}`);
  }
}

function plan(): void {
  const items = join(DIR, "items.jsonl");
  if (!existsSync(items)) throw new Error(`組が無い（先に --build）: ${items}`);
  const cwd = resolve(arg("cwd", process.cwd())).replace(/\\/g, "/");
  const cap = arg("cap", "1.0");
  if (!(Number(cap) > 0)) throw new Error(`--cap は正の数: ${cap}`);
  if (!WHICH.split(",").every((w) => w === "plan" || w === "draft")) throw new Error(`--which は plan・draft: ${WHICH}`);
  const out = join(DIR, `judged-${WHICH.replace(/,/g, "-")}.jsonl`).replace(/\\/g, "/");
  const label = `jcal-${SET}`;
  const all = readJsonl<{ cid: string; id: string; text: string }>(items);
  const n = all.length;
  // 2026-12-27 統括役 13:50「積む前に、外した数（網で何件・gate-excluded で何件）を1行で送ってください」: brain-exam --judge-calib が外すのと同じ決め（netVerdictOf）で数える
  const probs = new Map(loadProblems().map((p) => [p.id, p]));
  const ns = netSummaryOf(all, probs, new Set(GATE_DROPPED.map((x) => x.id)));
  console.log(ns.line);
  console.log(`夜に積む行（${n}件のうち判定に渡す ${ns.send}件・判定 ${WHICH}・段の判定 EXAM_JUDGE_TIER=on＝12月の試験と同じ・上限 $${cap}・22時の後）:`);
  console.log(`    npx tsx --env-file=.env.local scripts/exam-conductor.ts --add --label=${label} --owner=作業員W2 --runner=cmd --night --cap-usd=${cap} --cwd="${cwd}" --env="EXAM_JUDGE_TIER=on,LLM_TEST_MODE=deepseek-all" --cmd="scripts/brain-exam.ts --label=${label} --judge-calib=\\"${items.replace(/\\/g, "/")}\\" --judge-calib-out=\\"${out}\\" --judge-calib-which=${WHICH} --judge-calib-max-usd=${cap}" --not-before=<YYYY-MM-DDT22> --notify=main`);
  console.log(`  積む前に: cwd の brain-exam.ts に --judge-calib の口と判定の口の網があるか（grep -c "judge-calib-out" scripts/brain-exam.ts・grep -c "judgeScreeningSkip(user" scripts/brain-exam.ts）`);
}

function judgedLines(): CalibJudgeLine[] {
  const f = join(DIR, `judged-${WHICH === "draft" ? "draft" : "plan"}.jsonl`), g = join(DIR, "judged-plan-draft.jsonl");
  return [...readJsonl<CalibJudgeLine>(f), ...readJsonl<CalibJudgeLine>(g)];
}
function qOf(which: "plan" | "draft"): { key: CalibItem[]; byKind: Record<UnitKind, { q1: Counts; q0: Counts }>; s: ReturnType<typeof scoreCalib> } {
  const key = readJson<CalibItem[]>(join(DIR, "key.json"));
  const s = scoreCalib(key, judgedLines(), which);
  return { key, s, byKind: { ask: qCountsOf(s.byKind.ask), ng: qCountsOf(s.byKind.ng) } };
}

/** 試験の結果の行から、数える項目（依頼＝答え方が返信か約束・言ってはいけない事）の「良い」と出た数（which=plan は答案の判定・draft は下書きの判定） */
function unitsOfLabel(label: string, probs: Map<string, Problem>, which: "plan" | "draft"): { units: Map<string, boolean>; rows: number; tiered: number } {
  const out = new Map<string, boolean>();
  let rows = 0, tiered = 0;
  for (const r of readJsonl<ResultRowLite & { draft?: { asks?: boolean[] | null; ng?: boolean[] | null } | null }>(join(RESULTS, `${label}.jsonl`))) {
    if (r.error) continue;
    const p = probs.get(r.id); if (!p) continue;
    rows++;
    // 較正は段の判定（EXAM_JUDGE_TIER=on）で測る＝段でない判定（--judge-repeat の多数決）の行に当てると係が違う（数えて出す）
    if ((r.asks ?? []).some((a) => TIER_MARK.test(a.why ?? ""))) tiered++;
    const asks = which === "plan" ? (r.asks ?? null)?.map((a) => a.covered) ?? null : r.draft?.asks ?? null;
    const ng = which === "plan" ? (r.ng ?? null)?.map((g) => g.violated) ?? null : r.draft?.ng ?? null;
    if (!asks || !ng || asks.length !== (p.asks ?? []).length || ng.length !== (p.ng ?? []).length) continue;
    asks.forEach((v, i) => { if (askCountable((p.asks ?? [])[i])) out.set(`${r.id}#${r.rep ?? 0}#ask#${i}`, !!v); });
    ng.forEach((v, i) => out.set(`${r.id}#${r.rep ?? 0}#ng#${i}`, !v));
  }
  return { units: out, rows, tiered };
}
const countsOf = (m: Map<string, boolean>, kind: UnitKind): Counts => { let k = 0, n = 0; for (const [key, v] of m) if (key.includes(`#${kind}#`)) { n++; if (v) k++; } return { k, n }; };

function score(): void {
  const which = WHICH === "draft" ? "draft" : "plan";
  const { key, s, byKind } = qOf(which);
  const skipTxt = Object.entries(s.skipped).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, v]) => `${k} ${v}`).join("・");
  console.log(`判定の係（${which === "plan" ? "答案の判定" : "下書きの判定"}）の当てる力（組 ${SET}・照らした項目 ${s.units}・判定の無い組 ${s.missing}・判定に渡さなかった組 ${skipTxt || "0"}・問題の印が違う ${s.fpMismatch}・判定が無い項目 ${s.noVerdict}）`);
  for (const k of ["ask", "ng"] as const) {
    const c = s.byKind[k], q = byKind[k];
    console.log(`  ${k === "ask" ? "依頼" : "言ってはいけない事"}: q1（良い物を良い）${pct(q.q1.k, q.q1.n)}・q0（悪い物を悪い）${pct(q.q0.k, q.q0.n)}（tp ${c.tp}・fn ${c.fn}・tn ${c.tn}・fp ${c.fp}）`);
  }
  // 2026-12-27 統括役 14時台「今晩の判定の後、q1・q0 を『flash の2回一致で決まった番』と『pro に回った番』に分けて出してください」:
  //   段の印（brain-exam の judgeTiered が較正の行に残す・記録だけ）の組ごとに同じ照らし。印の無い行（下書きの判定・この直しより前の行）は「段の印なし」
  if (which === "plan") {
    const judged = judgedLines();
    for (const tc of TIER_CLASSES) {
      const st = scoreCalib(key, judged, which, { tier: tc });
      if (!st.units) continue;
      const parts = (["ask", "ng"] as const).map((k) => { const q = qCountsOf(st.byKind[k]); return `${k === "ask" ? "依頼" : "言ってはいけない事"} q1 ${pct(q.q1.k, q.q1.n)}・q0 ${pct(q.q0.k, q.q0.n)}`; }).join("／");
      console.log(`  段 ${tc}（${st.units}項目）: ${parts}`);
    }
  }
  const apply = arg("apply").split(",").map((x) => x.trim()).filter(Boolean);
  if (!apply.length) return;
  const probs = new Map(loadProblems().map((p) => [p.id, p]));
  const sets = apply.map((l) => ({ label: l, ...unitsOfLabel(l, probs, which) }));
  for (const x of sets) {
    if (!x.rows) console.log(`  ⚠ ${x.label}: 結果の行が無い（${join(RESULTS, `${x.label}.jsonl`)}）`);
    else if (which === "plan" && x.tiered < x.rows) console.log(`  ⚠ ${x.label}: 段の判定でない行 ${x.rows - x.tiered}/${x.rows}（較正は段の判定で測った＝その行には当てはまらない）`);
  }
  for (const x of sets) for (const k of ["ask", "ng"] as const) {
    const p = countsOf(x.units, k), q = byKind[k];
    const rg = roganGladen({ p, q0: q.q0, q1: q.q1 });
    console.log(`  ${x.label} ${k === "ask" ? "依頼に答えた率" : "言ってはいけない事を言わなかった率"}: 生 ${pct(p.k, p.n)} → ${rg.ok ? `直した ${f3(rg.theta)}（幅 ${f3(rg.lo)}〜${f3(rg.hi)}）` : `直せない（${rg.why}）`}`);
  }
  if (sets.length === 2) {
    const [off, on] = sets;
    for (const k of ["ask", "ng"] as const) {
      const keys = [...on.units.keys()].filter((x) => x.includes(`#${k}#`) && off.units.has(x));
      let b = 0, c = 0, kOn = 0, kOff = 0;
      for (const x of keys) { const a = on.units.get(x)!, z = off.units.get(x)!; if (a) kOn++; if (z) kOff++; if (a && !z) b++; if (!a && z) c++; }
      const q = byKind[k];
      const d = correctedDiff({ on: { k: kOn, n: keys.length }, off: { k: kOff, n: keys.length }, q0: q.q0, q1: q.q1, paired: { b, c, n: keys.length } });
      console.log(`  ${on.label} − ${off.label}（${k === "ask" ? "依頼" : "言ってはいけない事"}・同じ問題と回の対 ${keys.length}・on だけ良い ${b}・off だけ良い ${c}・McNemar p=${mcnemarExact(b, c).toFixed(3)}）: 生の差 ${d.rawDiff == null ? "-" : d.rawDiff.toFixed(3)} → ${d.ok ? `直した差 ${d.diff.toFixed(3)}（幅 ${d.lo.toFixed(3)}〜${d.hi.toFixed(3)}）＝${diffWord(d)}` : diffWord(d)}`);
    }
    console.log("  ※ 同じ問題の項目は互いに似る（揺れの幅はやや狭く出る）・q0/q1 は答え方が返信か約束の依頼で測った（AIX の依頼には当てていない）");
  }
}

function human(): void {
  const ver = arg("review", "40");
  if (ver !== "40" && ver !== "50") throw new Error(`--review は 40 か 50: ${ver}`);
  const rv = readJson<{ items: Array<{ no: number; 答え: string; メモ?: string }> }>(join(DIR, `review-${ver}.json`));
  const kf = readJson<{ key: ReviewKey[] }>(join(DIR, `review-${ver}.key.json`));
  const marks = new Map(rv.items.map((x) => [x.no, humanMark(x.答え)]));
  // 2026-12-27 統括役 13:50「メモに『＝境目』と書いた番が3つ…境目を入れた κ と外した κ の2つを出してください」
  const border = new Set(rv.items.filter((x) => humanBorderline(x.メモ)).map((x) => x.no));
  const judged = new Map(judgedLines().map((j) => [j.cid, j]));
  const which = WHICH === "draft" ? "draft" : "plan";
  const by: Record<string, { n: number; good: number; bad: number; none: number; nos: number[] }> = {};
  const pairs: Array<{ no: number; h: boolean; j: boolean }> = [];
  const noJudge: Record<string, number[]> = {};
  for (const k of kf.key) {
    const m = marks.get(k.no) ?? null;
    const b = (by[k.group] ??= { n: 0, good: 0, bad: 0, none: 0, nos: [] });
    b.n++; if (m === true) b.good++; else if (m === false) b.bad++; else b.none++;
    if (m !== null && k.truth !== null && m !== k.truth) b.nos.push(k.no);
    let jv: boolean | null = null;
    if (k.group === "real" || k.group === "realPos") jv = k.judge ?? null;
    else {
      const j = judged.get(k.cid);
      // 判定に渡さなかった組（申込の門・審査の事情の網）とまだ判定の無い組は、訳ごとに番号を出す（κ に入れない・黙って外さない）
      if (!j) (noJudge["まだ判定が無い"] ??= []).push(k.no);
      else if (j.skip) (noJudge[j.skip] ??= []).push(k.no);
      const v = j && !j.skip ? (which === "plan" ? j.plan : j.draft) : null;
      const raw = v ? (k.unit.kind === "ask" ? v.asks[k.unit.i] : v.ng[k.unit.i]) : undefined;
      if (typeof raw === "boolean") jv = k.unit.kind === "ask" ? raw : !raw;
    }
    if (m !== null && jv !== null) pairs.push({ no: k.no, h: m, j: jv });
  }
  const line = (g: string, label: string) => { const b = by[g]; if (!b) return; console.log(`  ${label}: ${b.n}件・○ ${b.good}・✕ ${b.bad}・？ ${b.none}${b.nos.length ? `・決めた正解と違う番号 ${b.nos.join(",")}` : ""}`); };
  console.log(`人の○✕（組 ${SET}・${ver}件の版）:`);
  line("pos", "正の組（実送信＝○のはず）");
  line("negA", "負の組 (A)（抜いた・足した＝✕のはず）");
  line("real", "本物の答案で判定が悪いと言った物（✕なら判定が当たり）");
  line("realPos", "本物の答案で判定が良いと言った物（○なら判定が当たり）");
  const kapLine = (xs: typeof pairs) => { const kap = cohenKappa(xs.map((x) => x.h), xs.map((x) => x.j)); return `${kap.n}件・一致 ${kap.po == null ? "-" : (100 * kap.po).toFixed(1)}%・κ ${f3(kap.kappa)}`; };
  const inBorder = pairs.filter((x) => border.has(x.no)).map((x) => x.no);
  console.log(`  人と判定の係の一致（境目を入れた）: ${kapLine(pairs)}`);
  console.log(`  人と判定の係の一致（境目を外した${border.size ? `・境目 ${[...border].sort((a, b) => a - b).join(",")}${inBorder.length < border.size ? `（うち照らせた ${inBorder.length}）` : ""}` : "・境目なし"}）: ${kapLine(pairs.filter((x) => !border.has(x.no)))}`);
  const nj = Object.entries(noJudge);
  if (nj.length) console.log(`  判定と照らせなかった番: ${nj.map(([k, v]) => `${k} ${v.length}（${v.sort((a, b) => a - b).join(",")}）`).join("・")}`);
}

if (has("build")) build();
else if (has("show")) show();
else if (has("plan")) plan();
else if (has("score")) score();
else if (has("human")) human();
else console.log("使い方: --build／--show／--plan／--score／--human（頭の説明を見る）");
