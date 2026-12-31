// scripts/exam-review.ts — 試験のたびの振り返りの1枚（#2079・統括役 12/30・LLM 0・DB 0・読むだけ）
//
// 竹内さん 12/29「試験のたびの振り返りを作ってよいで」（KB 8c118a18）。中身の決まりは scripts/lib/exam-review.ts の頭に書いた（② 拾う・③ 5つの訳）。
// 実行（--env-file は要らない）:
//   npx tsx scripts/exam-review.ts --on=<label> --off=<label> [--results=<dir>] [--problems=<file>] [--switch=A,B] [--targets=q1,q2] [--write] [--json=<file>]
//   --results  既定 scripts/brain-exam/results（今いる場所から）
//   --problems 既定 <results>/../problems.json（問題の id と accept だけ読む・伏せた会話の写しは読まない・出さない）
//              竹内さんの基準の札は同じ置き場の writer-labels.json（W1 の毎晩の表・段上げの門と同じ ownerStandardIndex で読む・AUTO_STAGE_OWNER_STANDARD=off で止まる）
//   --switch   試すスイッチ（無い時＝off と on の meta.switches で値の違う名前・_STAGE は本体の名前にそろえる）
//   --targets  効くはずの問題（無い時は「届かず」を拾わない）
//   --write    <exam-cache>/exam-review/<on>.json に1枚を残す（数と問題の id だけ）
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  baselineLabelOf, bundleNoteOf, crossTypesOf, envDiffNamesOf, envWithJobOf, examReviewOf, jobEnvDiffOf, maskName, matGapMismatchOf, matMissDoubtOf, measureDoubtOf, mergeDoubts, pairSideOf, REVIEW_REASONS, reviewLines, reviewPairsOf, testedSwitchesOf,
  type ExamKeys, type Gold, type PairPlan, type ReviewRow, type ReviewSheet,
} from "./lib/exam-review";
import { parseNullRows } from "./lib/exam-null-watch";
import { OWNER_STANDARD_KB, ownerStandardIndex, ownerStandardOn } from "./lib/exam-owner-standard";
import { examStageKeys } from "./lib/exam-scope";
import { envCheckOf, PRE_SECRET_NAME_RE } from "./lib/exam-pre-decision-same";
import { envSideOfTexts, headOfMetaText, matmissFileOf, metaFileOf, switchNamesOf } from "./exam-pre-decision-same";

/** off と on の meta.switches で値の違う名前（鍵の形の名前は入れない・純関数） */
export function switchDiffOf(offMetaText: string | null, onMetaText: string | null): string[] {
  const sw = (t: string | null): Record<string, unknown> => { try { const j = t ? (JSON.parse(t) as { switches?: unknown }) : null; return j?.switches && typeof j.switches === "object" && !Array.isArray(j.switches) ? (j.switches as Record<string, unknown>) : {}; } catch { return {}; } };
  const a = sw(offMetaText), b = sw(onMetaText);
  const NOT = "\u0000";
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => String(a[k] ?? NOT) !== String(b[k] ?? NOT)).filter((k) => !PRE_SECRET_NAME_RE.test(k)).sort();
}
/** 本物の外れの晩の組の控えの置き場（全部 on の部分の名札 rt-on-<晩>-m → <答案の置き場>/rt-on-<晩>.realmiss.json・純関数） */
export const realmissNoteFileOf = (results: string, onLabel: string): string => join(results, `${onLabel.replace(/-(?:m|a|g)$/, "")}.realmiss.json`);
/** 控えの本文 → 全部 on の組で on にした名前（控えの名札か部分の名札が on の名札と同じ時だけ・読めない時は null・純関数） */
export function realmissOnOf(noteText: string | null, onLabel: string): string[] | null {
  if (!noteText) return null;
  try {
    const j = JSON.parse(noteText) as { label?: unknown; group?: unknown; on?: unknown; parts?: unknown };
    const parts = Array.isArray(j.parts) ? (j.parts as Array<{ label?: unknown }>).map((p) => String(p?.label ?? "")) : [];
    if (j.group !== "on" || (j.label !== onLabel && !parts.includes(onLabel))) return null;
    return Array.isArray(j.on) ? (j.on as unknown[]).map(String).filter(Boolean) : null;
  } catch { return null; }
}
/** jsonl の行（読めない行は数えるだけ・純関数） */
export function rowsOfJsonl(text: string): { rows: ReviewRow[]; bad: number } {
  const rows: ReviewRow[] = []; let bad = 0;
  for (const l of text.split(/\r?\n/)) { const s = l.trim(); if (!s) continue; try { const j = JSON.parse(s); if (j && typeof j === "object" && !Array.isArray(j)) rows.push(j as ReviewRow); else bad++; } catch { bad++; } }
  return { rows, bad };
}
/** problems.json → 問題の id と accept だけ（純関数） */
export function acceptMapOf(text: string | null): Map<string, string[]> {
  const m = new Map<string, string[]>();
  if (!text) return m;
  try {
    const j = JSON.parse(text) as unknown;
    const a = Array.isArray(j) ? j : Array.isArray((j as { problems?: unknown })?.problems) ? ((j as { problems: unknown[] }).problems) : [];
    for (const p of a as Array<{ id?: unknown; accept?: unknown }>) if (typeof p?.id === "string" && Array.isArray(p.accept)) m.set(p.id, p.accept.map(String));
  } catch { /* 読めない＝空 */ }
  return m;
}
/**
 * problems.json → 問題の id と今の正解（accept・mustNot・出し切りの acceptWhen.searchExhausted＝brain-exam の acceptOf が使う方）（純関数・#2079 (C)(F)・12/30）。
 *   accept の無い問題は入れない（照らさない）・読めない＝空
 */
export function goldMapOf(text: string | null): Map<string, Gold> {
  const m = new Map<string, Gold>();
  if (!text) return m;
  const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(String).filter((s) => s.trim()) : []);
  try {
    const j = JSON.parse(text) as unknown;
    const a = Array.isArray(j) ? j : Array.isArray((j as { problems?: unknown })?.problems) ? ((j as { problems: unknown[] }).problems) : [];
    for (const p of a as Array<{ id?: unknown; accept?: unknown; mustNot?: unknown; acceptWhen?: { searchExhausted?: unknown } }>) {
      if (typeof p?.id !== "string" || !strs(p.accept).length) continue;
      const alt = strs(p.acceptWhen?.searchExhausted);
      m.set(p.id, { accept: strs(p.accept), mustNot: strs(p.mustNot), alt: alt.length ? alt : null });
    }
  } catch { /* 読めない＝空 */ }
  return m;
}
/**
 * 竹内さんの基準で参考に回す問題（純関数・12/30 16時台・#2079）。段上げの門（audit-night-results・#1640）と同じ読み口 ownerStandardIndex を使う＝札の正本は W1 の
 *   writer-labels.json の1つだけ（problems.json の tags「書き手:」は realmiss の表の札で、従業員と分からないが混ざる＝ここでは読まない）。
 *   ref（正解の元が従業員の送信・分からない）＝"参考の問題"。owner（竹内さんの送信・竹内さんの決め）と none（札なし・印が違う・正解の元なし＝今まで通り）は入れない。
 *   AUTO_STAGE_OWNER_STANDARD=off・札が無い／読めない時は空（今まで通り数える）で、その訳を note に出す（静かに0にしない）
 */
export function ownerRefDoubtOf(problemsText: string | null, labelsText: string | null, env: Record<string, string | undefined>): { ref: Map<string, string>; note: string } {
  const ref = new Map<string, string>();
  const head = `竹内さんの基準（${OWNER_STANDARD_KB}・c6366918・札 writer-labels.json）`;
  if (!ownerStandardOn(env)) return { ref, note: `${head}: AUTO_STAGE_OWNER_STANDARD=off＝参考の問題も今まで通り数える` };
  let probs: Array<{ id: string } & Record<string, unknown>> = [];
  try {
    const j = problemsText ? (JSON.parse(problemsText) as unknown) : null;
    const a = Array.isArray(j) ? j : Array.isArray((j as { problems?: unknown })?.problems) ? ((j as { problems: unknown[] }).problems) : [];
    probs = (a as Array<Record<string, unknown>>).filter((p): p is { id: string } & Record<string, unknown> => !!p && typeof p.id === "string" && !!(p.id as string).trim());
  } catch { probs = []; }
  let labels: unknown = null;
  try { labels = labelsText ? (JSON.parse(labelsText) as unknown) : null; } catch { labels = null; }
  const ix = ownerStandardIndex(labels, probs);
  if (!ix.readable) return { ref, note: `${head}: 札の表が無い・読めない＝参考の問題も今まで通り数える` };
  for (const p of probs) if (ix.of(p.id) === "ref") ref.set(p.id, "参考の問題");
  const c = ix.counts;
  return { ref, note: `${head}: 数える ${c.owner}・参考 ${c.ref}・今まで通り ${c.none}（札なし ${c.noLabel}・印が違う ${c.stale}・正解の元なし ${c.noFrom}）${ix.builtAt ? `｜札 ${ix.builtAt.slice(0, 16)}` : ""}` };
}
const readOr = (p: string): string | null => (existsSync(p) ? readFileSync(p, "utf8") : null);
/** 試験の道具のファイル（鍵 examStageKeys が見ない物・試験は除く・純関数） */
export const isExamToolFile = (f: string): boolean => /^scripts\/(?:brain-exam[^/]*\.ts|brain-exam\/(?:spec|stage-by-type)\.json|lib\/.+\.ts)$/.test(f) && !/(?:^|\/)__tests__\/|\.test\.[cm]?[jt]sx?$/.test(f);
/** 版が違う時の、試験が読む中身の鍵と道具の変わり（git を読む・読めない所は null） */
function examKeysOf(repo: string, offHead: string | null, onHead: string | null, stage: string, cacheFile: string): ExamKeys | null {
  if (!offHead || !onHead || offHead === onHead) return null;
  const pick = (h: string) => { const k = examStageKeys(h, cacheFile, repo); return k ? (stage === "brain" ? k.brain : k.draft) : null; };
  let toolChanged: number | null = null;
  try { toolChanged = execFileSync("git", ["diff", "--name-only", offHead, onHead], { cwd: repo, encoding: "utf8" }).split(/\r?\n/).map((s) => s.trim()).filter(isExamToolFile).length; } catch { toolChanged = null; }
  return { off: pick(offHead), on: pick(onHead), toolChanged };
}

type BuildIn = { onL: string; offL: string; results: string; problems: string; given: string[]; targets: string[]; cacheRoot: string };
/** 1つの対の振り返りの1枚（答案・meta・控え・係の結果・git を読むだけ・書かない） */
function buildSheet(i: BuildIn): ReviewSheet {
  const { onL, offL, results, problems, given, targets, cacheRoot } = i;
  // 答案が無い側も1枚は出す（#2079 の線「振り返りが出ない試験 0」・12/29 の晩の全部 on は通信の落ちで答案のファイルが無かった）
  const side = (label: string) => {
    const file = join(results, `${label}.jsonl`);
    const text = readOr(file);
    const metaText = readOr(metaFileOf(file));
    return { label, ...(text === null ? { rows: [] as ReviewRow[], bad: 0 } : rowsOfJsonl(text)), missing: text === null, metaText, env: envSideOfTexts(metaText, readOr(matmissFileOf(file))), head: headOfMetaText(metaText) };
  };
  const off = side(offL), on = side(onL);
  // 係の頼みの env（done/ の控え・rt は部分を外した名札）: 答案の写しに無い試すスイッチ（1本ずつの比べの組）の値はここで見る
  const jobOf = (l: string) => pairSideOf(l)?.job ?? l;
  const jobDiff = jobEnvDiffOf(doneEnvOf(cacheRoot, jobOf(offL)), doneEnvOf(cacheRoot, jobOf(onL)));
  const jobSw = jobDiff?.switches ?? [];
  // 比べに使えない問題（網の止まり・ブレインが null）: 係の out.log（答案の置き場に無ければ係の置き場・W2 #2122 と同じ順）を W2 の parseNullRows で読む
  const nullRowsOf = (l: string) => { const t = readOr(join(results, `${l}.out.log`)) ?? readOr(join(cacheRoot, "exam-queue", "results", `${jobOf(l)}.out.log`)); return t === null ? null : parseNullRows(t, undefined, { aux: 0 }); };
  const onNull = nullRowsOf(onL), offNull = nullRowsOf(offL);
  const pairIds = new Set([...on.rows, ...off.rows].map((r) => String(r?.id ?? "")));
  // 片方の脚だけ鍵が要る読みが欠けた問題（<名札>.matmiss.json・12/30 15時台: 12/29 の nmk1890 は拾った 12問が全部これだった）。網の止まり・null が先
  const matMissOf = (l: string): unknown => { try { const t = readOr(join(results, `${l}.matmiss.json`)); return t ? JSON.parse(t) : null; } catch { return null; } };
  const onMM = matMissOf(onL), offMM = matMissOf(offL);
  // 竹内さんの基準（12/30 16時台・#2079）: 正解の元が従業員の送信・分からない問題は参考（c6366918・段上げの門と同じ ownerStandardIndex・札は同じ置き場の writer-labels.json）
  const probText = readOr(problems);
  const owner = ownerRefDoubtOf(probText, readOr(join(dirname(problems), "writer-labels.json")), process.env);
  // 並べ方: 答案そのものの壊れ（網の止まり・null）→ 正解の元（回によらない問題の性質）→ 片方だけ材料の欠け（その回の形）。先に渡した訳が勝つ
  const doubtAll = mergeDoubts(measureDoubtOf(onNull, offNull), owner.ref, matMissDoubtOf(onMM, offMM));
  const doubt = new Map([...doubtAll].filter(([id]) => pairIds.has(id)));
  // 試すスイッチ: 決める順は lib の testedSwitchesOf（--switch → 晩の組の控え → 係の頼みの env の違い → 写しの env の違い → 片方の写しが無い時の係の頼みの switch → meta.switches の違い）
  const noteOn = given.length ? null : realmissOnOf(readOr(realmissNoteFileOf(results, onL)), onL);
  const diffNames = envDiffNamesOf(off.env, on.env);
  const actualSw = diffNames ? [...diffNames].filter((k) => /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(k)).sort() : null;
  // 頼みのスイッチ（係の結果の switch）: 片方の写しが無い時の試すスイッチと、実際の違いが合わない時の「束で比べた」の注（W1 の cat1943e・q003r の形）に使う
  const declaredOf = (label: string): string[] => { try { const t = readOr(join(cacheRoot, "exam-queue", "results", `${label}.json`)); return t ? switchNamesOf(String((JSON.parse(t) as { switch?: unknown }).switch ?? "").split(/[（(]/)[0]) : []; } catch { return []; } };
  const declared = given.length ? given : declaredOf(onL).length ? declaredOf(onL) : declaredOf(offL);
  const pick = testedSwitchesOf({ given, noteOn, jobSw, actualSw, declared, metaMissing: !off.metaText || !on.metaText, metaDiff: () => switchDiffOf(off.metaText, on.metaText) });
  const tested = pick.tested, testedFrom = pick.from;
  // 写しに試すスイッチの値が無い時だけ、頼みの env で off と on の違いを確かめる（12/30: 見えないのを「同じ」と読んで1枚が全部「物差しの誤り」になっていた）
  const fixed = envWithJobOf(off.env && on.env ? envCheckOf(off.env, on.env, tested) : null, off.env, on.env, tested, jobDiff);
  const env = fixed.env;
  const testedDiff = fixed.testedDiff ?? (diffNames ? tested.filter((n) => diffNames.has(n)).length : null);
  const stageOf = (t: string | null) => { try { return String((t ? (JSON.parse(t) as { stage?: unknown }) : {}).stage ?? ""); } catch { return ""; } };
  const stage = stageOf(on.metaText) === "brain" && stageOf(off.metaText) === "brain" ? "brain" : "draft";
  // 答案の置き場（<repo>/scripts/brain-exam/results）の3つ上が、流した版の倉庫（git の読みはそこで）
  const examKeys = examKeysOf(resolve(results, "../../.."), off.head, on.head, stage, join(cacheRoot, "exam-review", "stage-keys.json"));
  const sheet = examReviewOf({
    on: { label: onL, rows: on.rows }, off: { label: offL, rows: off.rows },
    accept: acceptMapOf(probText), gold: goldMapOf(probText), switches: tested, targets,
    env, heads: { off: off.head, on: on.head }, examKeys, testedDiff, measureDoubt: doubt,
  });
  sheet.warnings.unshift(`試すスイッチは ${testedFrom} から`);
  if (doubt.size) { const k = (v: string) => [...doubt.values()].filter((x) => x === v).length; sheet.warnings.push(`比べに使わない問題 ${doubt.size}（網の止まり ${k("網の止まり")}・ブレインが null ${k("ブレインが null")}・参考の問題 ${k("参考の問題")}・片方だけ材料の欠け ${k("片方だけ材料の欠け")}・比べた問題の中に ${sheet.problems.doubt ?? 0}・out.log と書き手の札と matmiss から）`); }
  sheet.warnings.push(owner.note);
  if (onNull === null || offNull === null) sheet.warnings.push(`out.log を読めない側がある（${[onNull === null ? "on" : "", offNull === null ? "off" : ""].filter(Boolean).join("・")}）＝網の止まりとブレインの null を見ていない`);
  if (onMM === null || offMM === null) sheet.warnings.push(`材料の欠けの控え（matmiss）を読めない側がある（${[onMM === null ? "on" : "", offMM === null ? "off" : ""].filter(Boolean).join("・")}）＝片方だけの材料の欠けを見ていない`);
  // 材料の差の印と控えの食い違い（#1938 の見張り・12/30 19時台）: 印が別の問題の欠けを拾う型が戻ったら、この1枚で必ず見える
  for (const [s, mm] of [[on, onMM], [off, offMM]] as const) {
    const x = matGapMismatchOf(s.rows, mm);
    if (x?.rows) sheet.warnings.unshift(`⚠ ${s === on ? "on" : "off"}（${s.label}）の材料の差の印（matGap>0）が、控えの byProblem に欠けの無い問題に付いた行 ${x.rows}（${x.ids.slice(0, 6).join("・")}${x.ids.length > 6 ? " …" : ""}）＝別の問題の欠けが混ざる型（#1938）の戻り`);
  }
  for (const s of [on, off]) if (s.missing) sheet.warnings.unshift(`⚠ ${s === on ? "on" : "off"}（${s.label}）の答案が無い（流れていない・失敗）＝その側の問題は全部「比べられない」`);
  if (fixed.note) sheet.warnings.push(fixed.note);
  const actualAll = [...new Set([...(actualSw ?? []), ...jobSw])].sort();
  const bundle = !noteOn && actualAll.length ? bundleNoteOf(declared, actualAll) : null;
  if (bundle) sheet.warnings.push(bundle);
  if (jobDiff?.run.length) sheet.warnings.push(`係の頼みの回の設定が off と on で違う（${jobDiff.run.map(maskName).join("・")}）`);
  if (on.bad || off.bad) sheet.warnings.push(`読めない行 on ${on.bad}・off ${off.bad}`);
  if (!existsSync(problems)) sheet.warnings.push("問題集を読めない（正解の道が無い＝順番・土台の分けが弱い）");
  return sheet;
}
/** 係の頼みの控えのファイル名 → 名札（<時刻>-<名札>.json の時刻のあとの全部・形が違えば null・純関数） */
export const doneLabelOf = (f: string): string | null => { const m = /^\d{4}-\d\d-\d\dT[\d-]+Z-(.+)\.json$/.exec(f); return m ? m[1] : null; };
let doneList: string[] | null = null;
/** 係の頼みの控え（exam-queue/done/<時刻>-<名札>.json）の env（同じ名札は新しい方・控えが無い・読めない時は null） */
function doneEnvOf(cacheRoot: string, job: string): Record<string, unknown> | null {
  const d = join(cacheRoot, "exam-queue", "done");
  try {
    doneList ??= readdirSync(d).filter((f) => f.endsWith(".json")).sort();
    const f = [...doneList].reverse().find((x) => doneLabelOf(x) === job);
    if (!f) return null;
    const j = JSON.parse(readFileSync(join(d, f), "utf8")) as { env?: unknown };
    return j?.env && typeof j.env === "object" && !Array.isArray(j.env) ? (j.env as Record<string, unknown>) : {};
  } catch { return null; }
}
const mtimeOf = (p: string): number => { try { return statSync(p).mtimeMs; } catch { return 0; } };
/** 係が終えた頼みの名札（exam-queue/results/<label>.json・.underlay などの付きは外す） */
const finishedJobsOf = (cacheRoot: string): Set<string> => { try { return new Set(readdirSync(join(cacheRoot, "exam-queue", "results")).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).filter((n) => !n.includes("."))); } catch { return new Set(); } };
const shortList = (a: readonly string[], n = 6) => (a.length ? `（${a.slice(0, n).join("・")}${a.length > n ? ` ほか ${a.length - n}` : ""}）` : "");

/**
 * 追いつき（--catch-up）と流れの点検（#2079 の線・improve-flow-bottlenecks の exam_review_every_pair）が同じ組み方で読む対（読むだけ）。
 *   答案＝<results>/<名札>.jsonl で mtime が days 日の内・「.」の入った名札（.base-snap などの控え）は答案の名札ではない（12/30 15時台・8日で2つが相手の無い名札に入っていた）。
 *   名前の相手（-off）の無い on は、係の比べの元と組む（12/30 15時台・srdc-on-1223b・voa-on-1223b）。main-<版>-<設定> は後の回が上書きするので、
 *   係がその時に使った元（<名札>.base-merged → <名札>.base-snap）を先に・無ければ <名札>.baseline.json の main-<版>-<設定>（どれも答案のある物だけ）。
 *   newestOf＝その対の答案2つと頼みの結果2つの一番新しい mtime（1枚がこれより新しければ書き直さない・流れの点検は古い1枚を「無い」に数える）
 */
export function scanReviewPairs(results: string, cacheRoot: string, days: number, nowMs = Date.now()): { answers: string[]; pairs: PairPlan[]; lone: string[]; newestOf: (p: PairPlan) => number; sheetFile: (on: string) => string } {
  const since = nowMs - days * 86_400_000;
  const answers = readdirSync(results).filter((f) => f.endsWith(".jsonl") && mtimeOf(join(results, f)) >= since).map((f) => f.slice(0, -".jsonl".length)).filter((l) => !l.includes("."));
  const baseOf = (l: string): string | null => {
    let main: string | null = null;
    try { const t = readOr(join(results, `${l}.baseline.json`)); main = t ? baselineLabelOf(JSON.parse(t)) : null; } catch { main = null; }
    if (!main) return null; // 係の比べの元が無い名札（名前の相手の無い off/on）は組まない
    return [`${l}.base-merged`, `${l}.base-snap`, main].find((c) => existsSync(join(results, `${c}.jsonl`))) ?? null;
  };
  const { pairs, lone } = reviewPairsOf(answers, finishedJobsOf(cacheRoot), baseOf);
  const jobFile = (j: string) => join(cacheRoot, "exam-queue", "results", `${j}.json`);
  const newestOf = (p: PairPlan) => Math.max(mtimeOf(join(results, `${p.on}.jsonl`)), mtimeOf(join(results, `${p.off}.jsonl`)), mtimeOf(jobFile(p.onJob)), mtimeOf(jobFile(p.offJob)));
  return { answers, pairs, lone, newestOf, sheetFile: (on: string) => join(cacheRoot, "exam-review", `${on}.json`) };
}
/** 流れの点検の事実（#2079 の線「試験が終わるたびに1枚が出る」・読むだけ・書かない）: 係が両方の頼みを終えた対のうち、1枚が無いか答案より古い対（流れ中の対と相手の無い名札は数だけ） */
export type ReviewGaps = { at: string; days: number; pairs: number; running: number; lone: number; gaps: Array<{ on: string; newestAt: string | null; sheetAt: string | null }> };
export function reviewGapsOf(results: string, cacheRoot: string, days: number, nowMs = Date.now()): ReviewGaps {
  const s = scanReviewPairs(results, cacheRoot, days, nowMs);
  const iso = (ms: number) => (ms > 0 ? new Date(ms).toISOString() : null);
  const gaps: ReviewGaps["gaps"] = [];
  let running = 0;
  for (const p of s.pairs) {
    if (p.running) { running++; continue; }
    const newest = s.newestOf(p), sheet = mtimeOf(s.sheetFile(p.on));
    if (sheet > newest) continue;
    gaps.push({ on: p.on, newestAt: iso(newest), sheetAt: iso(sheet) });
  }
  return { at: new Date(nowMs).toISOString(), days, pairs: s.pairs.length, running, lone: s.lone.length, gaps };
}
/** 流れの点検の事実（#2079 の線③「同じ型が2回以上の物は柱の子の行」・読むだけ・書かない）: N 日の対のうち係が両方終えた対の1枚と、
 *  対の答案と頼みの結果の一番新しい時刻（型が最後に出た時刻に使う・閉じた行がその後かを見る）。1枚の無い対は数えない（無い対は exam_review_every_pair が赤にする） */
export function reviewSheetsOf(results: string, cacheRoot: string, days: number, nowMs = Date.now()): { pairs: string[]; sheets: Array<{ on: string; at: number; sheet: ReviewSheet }> } {
  const s = scanReviewPairs(results, cacheRoot, days, nowMs);
  const sheets: Array<{ on: string; at: number; sheet: ReviewSheet }> = [];
  for (const p of s.pairs) {
    if (p.running) continue;
    const t = readOr(s.sheetFile(p.on));
    if (!t) continue;
    try { sheets.push({ on: p.on, at: s.newestOf(p), sheet: JSON.parse(t) as ReviewSheet }); } catch { /* 読めない1枚は数えない */ }
  }
  return { pairs: s.pairs.map((p) => p.on), sheets };
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/exam-review.ts")) {
  (async () => {
    const args = process.argv.slice(2);
    const opt = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? "";
    const results = resolve(opt("results") || "scripts/brain-exam/results");
    const problems = opt("problems") || join(dirname(results), "problems.json");
    const cacheRoot = (await import("./lib/llm-cassette")).examCacheRoot();
    const dir = join(cacheRoot, "exam-review");
    const catchArg = args.find((a) => a === "--catch-up" || a.startsWith("--catch-up="));
    if (catchArg) {
      // 追いつき（#2079 の線「振り返りが出ない試験 0」）: 係が両方終えた対で、1枚が無いか答案より古い物だけ書く（読むだけ・LLM 0・DB 0）
      const days = Math.max(1, Number(catchArg.split("=")[1] ?? 8) || 8);
      // 組み方は流れの点検（1枚の無い対の数え）と同じ1つの関数（上の scanReviewPairs の注）
      const scan = scanReviewPairs(results, cacheRoot, days);
      const { answers, pairs, lone } = scan;
      const again = args.includes("--again");
      mkdirSync(dir, { recursive: true });
      const index: Array<Record<string, unknown>> = [];
      const sheets: ReviewSheet[] = [];
      const missingPairs: string[] = [], stoppedPairs: string[] = [];
      let wrote = 0, kept = 0, running = 0;
      for (const p of pairs) {
        if (p.running) { running++; index.push({ on: p.on, off: p.off, state: "running" }); continue; }
        const out = scan.sheetFile(p.on);
        const newest = scan.newestOf(p);
        let sheet: ReviewSheet | null = null, state = "kept";
        if (!again && mtimeOf(out) > newest) { try { sheet = JSON.parse(readFileSync(out, "utf8")) as ReviewSheet; kept++; } catch { sheet = null; } }
        if (!sheet) {
          sheet = buildSheet({ onL: p.on, offL: p.off, results, problems, given: [], targets: [], cacheRoot });
          writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), ...sheet }, null, 1));
          wrote++; state = "written";
          console.log(reviewLines(sheet)[0]);
        }
        sheets.push(sheet);
        // 答案の無い側はファイルで見る（注の字で数えると「⚠ 物差し」まで入った・12/30）
        const missing = !existsSync(join(results, `${p.on}.jsonl`)) || !existsSync(join(results, `${p.off}.jsonl`));
        const stopped = (sheet.warnings ?? []).some((w) => w.startsWith("⚠ 物差し"));
        if (missing) missingPairs.push(p.on);
        if (stopped) stoppedPairs.push(p.on);
        index.push({ on: p.on, off: p.off, state, compared: sheet.problems?.compared ?? 0, picks: sheet.picks?.length ?? 0, byReason: sheet.byReason, missing, stopped });
      }
      const cross = crossTypesOf(sheets);
      const sum = Object.fromEntries(REVIEW_REASONS.map((r) => [r, sheets.reduce((a, s) => a + (Number(s.byReason?.[r]) || 0), 0)])) as Record<string, number>;
      const rep = cross.filter((c) => c.n >= 2);
      console.log(`- 振り返りの追いつき（${days} 日・答案の名札 ${answers.length}）: 対 ${pairs.length}（今書いた ${wrote}・前から ${kept}・係が流れ中 ${running}）・相手の無い名札（片方だけ流れた） ${lone.length}${shortList(lone)}`);
      console.log(`  答案の無い側のある対 ${missingPairs.length}${shortList(missingPairs)}・物差しで止めた対 ${stoppedPairs.length}${shortList(stoppedPairs)}`);
      console.log(`  訳の合計（拾った ${sheets.reduce((a, s) => a + (s.picks?.length ?? 0), 0)}）: ${REVIEW_REASONS.map((r) => `${r} ${sum[r]}`).join("・")}`);
      console.log(`  ${days} 日の同じ型（2回以上・柱の子の行の候補）: ${rep.length ? rep.slice(0, 8).map((c) => `${c.type} ${c.n}（対 ${c.pairs}）`).join("／") : "なし"}`);
      writeFileSync(join(dir, "_index.json"), JSON.stringify({ at: new Date().toISOString(), days, answers: answers.length, wrote, kept, running, pairs: index, lone, missingPairs, stoppedPairs, sum, cross }, null, 1));
      console.log("  残した: exam-review/_index.json（対ごとの1枚は exam-review/<on>.json）");
      return;
    }
    const onL = opt("on"), offL = opt("off");
    if (!onL || !offL) { console.error("使い方: --on=<label> --off=<label>／--catch-up[=日数]（scripts/exam-review.ts の頭を見る）"); process.exit(2); }
    const sheet = buildSheet({ onL, offL, results, problems, given: switchNamesOf(opt("switch")), targets: opt("targets").split(",").map((s) => s.trim()).filter(Boolean), cacheRoot });
    for (const l of reviewLines(sheet)) console.log(l);
    const body = JSON.stringify({ at: new Date().toISOString(), ...sheet }, null, 1);
    if (args.includes("--write")) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${onL}.json`), body);
      console.log(`  残した: exam-review/${onL}.json`);
    }
    const j = opt("json"); if (j) writeFileSync(j, body);
  })();
}
