// scripts/exam-review.ts — 試験のたびの振り返りの1枚（#2079・統括役 12/30・LLM 0・DB 0・読むだけ）
//
// 竹内さん 12/29「試験のたびの振り返りを作ってよいで」（KB 8c118a18）。中身の決まりは scripts/lib/exam-review.ts の頭に書いた（② 拾う・③ 5つの訳）。
// 実行（--env-file は要らない）:
//   npx tsx scripts/exam-review.ts --on=<label> --off=<label> [--results=<dir>] [--problems=<file>] [--switch=A,B] [--targets=q1,q2] [--write] [--json=<file>]
//   --results  既定 scripts/brain-exam/results（今いる場所から）
//   --problems 既定 <results>/../problems.json（問題の id と accept だけ読む・伏せた会話の写しは読まない・出さない）
//   --switch   試すスイッチ（無い時＝off と on の meta.switches で値の違う名前・_STAGE は本体の名前にそろえる）
//   --targets  効くはずの問題（無い時は「届かず」を拾わない）
//   --write    <exam-cache>/exam-review/<on>.json に1枚を残す（数と問題の id だけ）
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { bundleNoteOf, envDiffNamesOf, examReviewOf, reviewLines, type ExamKeys, type ReviewRow } from "./lib/exam-review";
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

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/exam-review.ts")) {
  (async () => {
    const args = process.argv.slice(2);
    const opt = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? "";
    const onL = opt("on"), offL = opt("off");
    if (!onL || !offL) { console.error("使い方: --on=<label> --off=<label>（scripts/exam-review.ts の頭を見る）"); process.exit(2); }
    const results = resolve(opt("results") || "scripts/brain-exam/results");
    const problems = opt("problems") || join(dirname(results), "problems.json");
    // 答案が無い側も1枚は出す（#2079 の線「振り返りが出ない試験 0」・12/29 の晩の全部 on は通信の落ちで答案のファイルが無かった）
    const side = (label: string) => {
      const file = join(results, `${label}.jsonl`);
      const text = readOr(file);
      const metaText = readOr(metaFileOf(file));
      return { label, ...(text === null ? { rows: [] as ReviewRow[], bad: 0 } : rowsOfJsonl(text)), missing: text === null, metaText, env: envSideOfTexts(metaText, readOr(matmissFileOf(file))), head: headOfMetaText(metaText) };
    };
    const off = side(offL), on = side(onL);
    const cacheRoot = (await import("./lib/llm-cassette")).examCacheRoot();
    // 試すスイッチ: --switch → 本物の外れの晩の組の控えの on の一覧 → off と on の env で値の違うスイッチ → meta.switches の違い の順（_STAGE も同じスイッチ）
    const given = switchNamesOf(opt("switch"));
    const noteOn = given.length ? null : realmissOnOf(readOr(realmissNoteFileOf(results, onL)), onL);
    const withStage = (ns: readonly string[]) => [...new Set(ns.flatMap((n) => [n, `${n}_STAGE`]))];
    const diffNames = envDiffNamesOf(off.env, on.env);
    const actualSw = diffNames ? [...diffNames].filter((k) => /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(k)).sort() : null;
    const tested = given.length ? withStage(given) : noteOn ? withStage(noteOn) : actualSw?.length ? actualSw : switchDiffOf(off.metaText, on.metaText);
    const testedFrom = given.length ? "--switch" : noteOn ? "晩の組の控え" : actualSw?.length ? "off と on の env の違い" : "meta.switches の違い";
    const env = off.env && on.env ? envCheckOf(off.env, on.env, tested) : null;
    const testedDiff = diffNames ? tested.filter((n) => diffNames.has(n)).length : null;
    // 頼みのスイッチ（係の結果の switch）と実際の違いが合わない時は「束で比べた」の注（W1 の cat1943e・q003r の形）
    const declaredOf = (label: string): string[] => { try { const t = readOr(join(cacheRoot, "exam-queue", "results", `${label}.json`)); return t ? switchNamesOf(String((JSON.parse(t) as { switch?: unknown }).switch ?? "").split(/[（(]/)[0]) : []; } catch { return []; } };
    const declared = given.length ? given : declaredOf(onL).length ? declaredOf(onL) : declaredOf(offL);
    const stageOf = (t: string | null) => { try { return String((t ? (JSON.parse(t) as { stage?: unknown }) : {}).stage ?? ""); } catch { return ""; } };
    const stage = stageOf(on.metaText) === "brain" && stageOf(off.metaText) === "brain" ? "brain" : "draft";
    // 答案の置き場（<repo>/scripts/brain-exam/results）の3つ上が、流した版の倉庫（git の読みはそこで）
    const examKeys = examKeysOf(resolve(results, "../../.."), off.head, on.head, stage, join(cacheRoot, "exam-review", "stage-keys.json"));
    const sheet = examReviewOf({
      on: { label: onL, rows: on.rows }, off: { label: offL, rows: off.rows },
      accept: acceptMapOf(readOr(problems)), switches: tested,
      targets: opt("targets").split(",").map((s) => s.trim()).filter(Boolean),
      env, heads: { off: off.head, on: on.head }, examKeys, testedDiff,
    });
    sheet.warnings.unshift(`試すスイッチは ${testedFrom} から`);
    for (const s of [on, off]) if (s.missing) sheet.warnings.unshift(`⚠ ${s === on ? "on" : "off"}（${s.label}）の答案が無い（流れていない・失敗）＝その側の問題は全部「比べられない」`);
    const bundle = !noteOn && actualSw ? bundleNoteOf(declared, actualSw) : null;
    if (bundle) sheet.warnings.push(bundle);
    if (on.bad || off.bad) sheet.warnings.push(`読めない行 on ${on.bad}・off ${off.bad}`);
    if (!existsSync(problems)) sheet.warnings.push("問題集を読めない（正解の道が無い＝順番・土台の分けが弱い）");
    for (const l of reviewLines(sheet)) console.log(l);
    const body = JSON.stringify({ at: new Date().toISOString(), ...sheet }, null, 1);
    if (args.includes("--write")) {
      const dir = join(cacheRoot, "exam-review");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${onL}.json`), body);
      console.log(`  残した: exam-review/${onL}.json`);
    }
    const j = opt("json"); if (j) writeFileSync(j, body);
  })();
}
