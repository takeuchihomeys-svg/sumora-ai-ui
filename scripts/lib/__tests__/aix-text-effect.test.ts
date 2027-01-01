// 実行: npx tsx scripts/lib/__tests__/aix-text-effect.test.ts
// 2027-01-02 作業員W2（#2253 の6歩目 Q3）: AIX の文の試験の結果から、AIX の道の書き手の部品ごとの off/on の効き（scripts/lib/aix-text-effect.ts）。中身はつくった字だけ
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { aixTextEffectOf, aixTextRunOf, runHasMarks, AIX_TEXT_ID_PREFIX, type AixTextRunLite, type AixTextRowLite } from "../aix-text-effect";
import { SWITCH_WRITER_MARK } from "../writer-marks-table";

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };
const NOW = Date.parse("2027-01-02T00:00:00.000Z");
const at = (daysAgo: number) => new Date(NOW - daysAgo * 86_400_000).toISOString();
const row = (id: string, pass: boolean, marks: Record<string, number> | null = {}, p: Partial<AixTextRowLite> = {}): AixTextRowLite => ({ id, hash: `h-${id}`, score: { pass }, writerMarks: marks, ...p });
const run = (label: string, sw: Array<[string, string]>, rows: AixTextRowLite[], p: Partial<AixTextRunLite> = {}): AixTextRunLite => ({ label, at: at(1), snap: true, switches: sw, rows, ...p });
const M = "x_mark";

t("off 不合格→on 合格で印の立った問題＝効きあり・当て先は印が立った問題", () => {
  const off = run("off", [["OTHER", "on"]], [row("a", false), row("b", true)]);
  const on = run("on", [["OTHER", "on"], ["X_SW", "on"]], [row("a", true, { [M]: 1 }), row("b", true, {})]);
  const e = aixTextEffectOf([off, on], "X_SW", M, { nowMs: NOW });
  assert.equal(e.verdict, "効きあり", e.why); assert.deepEqual(e.touched, ["a"]); assert.deepEqual(e.better, ["a"]); assert.equal(e.pairs, 1);
});
t("悪くなった方が多い＝効きの外れ・同じ数＝どちらとも・印が立たない＝届いていない", () => {
  const off = run("off", [], [row("a", true), row("b", true), row("c", false)]);
  const onW = run("onW", [["X_SW", "on"]], [row("a", false, { [M]: 1 }), row("b", false, { [M]: 1 }), row("c", true, { [M]: 1 })]);
  assert.equal(aixTextEffectOf([off, onW], "X_SW", M, { nowMs: NOW }).verdict, "効きの外れ");
  const onE = run("onE", [["X_SW", "on"]], [row("a", false, { [M]: 1 }), row("c", true, { [M]: 1 })]);
  assert.equal(aixTextEffectOf([off, onE], "X_SW", M, { nowMs: NOW }).verdict, "どちらとも");
  const onN = run("onN", [["X_SW", "on"]], [row("a", true, {}), row("c", true, {})]);
  assert.equal(aixTextEffectOf([off, onN], "X_SW", M, { nowMs: NOW }).verdict, "届いていない");
});
t("組にしない: ほかのスイッチが違う・写しの有無が違う・中身の hash が違う・答えの無い行", () => {
  const on = run("on", [["X_SW", "on"], ["OTHER", "on"]], [row("a", true, { [M]: 1 })]);
  assert.equal(aixTextEffectOf([run("off1", [], [row("a", false)]), on], "X_SW", M, { nowMs: NOW }).pairs, 0, "ほかのスイッチが違う");
  assert.equal(aixTextEffectOf([run("off2", [["OTHER", "on"]], [row("a", false)], { snap: false }), on], "X_SW", M, { nowMs: NOW }).pairs, 0, "写しの有無が違う");
  assert.equal(aixTextEffectOf([run("off3", [["OTHER", "on"]], [row("a", false, {}, { hash: "other" })]), on], "X_SW", M, { nowMs: NOW }).pairs, 0, "hash が違う");
  assert.equal(aixTextEffectOf([run("off4", [["OTHER", "on"]], [row("a", false, {}, { err: "x" })]), on], "X_SW", M, { nowMs: NOW }).pairs, 0, "答えの無い行");
  assert.equal(aixTextEffectOf([run("off5", [["OTHER", "on"], ["X_SW", "off"]], [row("a", false)]), on], "X_SW", M, { nowMs: NOW }).verdict, "効きあり", "off と書いた回は off");
});
t("印を取っていない古い回は比べない・窓の外の回は数えない・on の回が無ければ判定なし", () => {
  const old = run("old", [["X_SW", "on"]], [{ id: "a", hash: "h-a", score: { pass: true } }]);
  assert.equal(runHasMarks(old), false);
  const e = aixTextEffectOf([run("off", [], [row("a", false)]), old], "X_SW", M, { nowMs: NOW });
  assert.equal(e.verdict, null); assert.equal(e.onRuns, 1); assert.equal(e.onRunsWithMarks, 0);
  const far = run("far", [["X_SW", "on"]], [row("a", true, { [M]: 1 })], { at: at(20) });
  assert.equal(aixTextEffectOf([run("off", [], [row("a", false)]), far], "X_SW", M, { nowMs: NOW }).onRuns, 0, "14日より前");
  assert.equal(aixTextEffectOf([], "X_SW", M, { nowMs: NOW }).verdict, null);
});
t("結果の json の読み（exam-aix-text の書く形）", () => {
  const r = aixTextRunOf("f", { meta: { label: "L", at: at(1), snap: true, switches: [["X_SW", "on"], ["bad"]] }, rows: [row("a", true)] });
  assert.ok(r); assert.equal(r!.label, "L"); assert.deepEqual(r!.switches, [["X_SW", "on"]]);
  assert.equal(aixTextRunOf("f", { rows: [] }), null); assert.equal(aixTextRunOf("f", null), null);
  const src = readFileSync(join(__dirname, "..", "..", "exam-aix-text.ts"), "utf8");
  assert.match(src, /writerMarks/, "書く側が行に書き手の印を残す");
});
t("8本の aix の道の書き手の部品は表にある・on-ready の台本が AIX の文の当て先と効きを ① に足す", () => {
  for (const sw of ["AIX_SECOND_KNOWLEDGE", "AIX_SECOND_LEAN", "AIX_SECOND_REREAD", "AIX_BRAIN_READ_CARD", "AIX_READ_CARD_NARROW", "AIX_RECOMMEND_ROOMS_JO", "AIX_HEARING_KNOWN_TIERS", "AIX_REC_TIERS_MULTI"]) assert.equal(SWITCH_WRITER_MARK[sw]?.path, "aix", sw);
  const orp = readFileSync(join(__dirname, "..", "..", "on-ready.ts"), "utf8");
  assert.match(orp, /effectIds: \[\.\.\.v\.eff, \.\.\.axIds\]/);
  assert.match(orp, /mergePairEffect\(mergePairEffect\(effectVerdictOf\(/, "全部 on → 対 → AIX の文 の順に合わせる");
  assert.match(orp, /aixTextOnReadyOn\(process\.env\) \? aixTextEffects\(readAixTextRuns\(cache, now\), now\)/);
  assert.equal(AIX_TEXT_ID_PREFIX, "aix-text:");
});

console.log(`aix-text-effect ok ${ok}`);
