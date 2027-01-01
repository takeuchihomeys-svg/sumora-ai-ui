// 実行: npx tsx scripts/lib/__tests__/effect-targets.test.ts
// 2027-01-02 作業員W2（#2253 の2歩目）: 効く問題の当て先を出どころ4つから合流させる（scripts/lib/effect-targets.ts）。中身はつくった字だけ
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  effectTargetsOf, ledgerProblemIdsOf, touchedTargetsOf, effectSourceCounts, EFFECT_TARGETS_MAX, EFFECT_TARGET_SOURCES, EFFECT_TARGET_SOURCE_JA,
} from "../effect-targets";

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };
const known = new Set(["q001", "q010", "q100", "q200", "q300", "q400", "q500", "q600", "q700", "q800", "q900", "q1000"]);

t("台帳の字: 試験の表にある番号だけ・出た順・重ねない", () => {
  assert.deepEqual(ledgerProblemIdsOf("本物の番 q100 と q010、もう一度 q100。表に無い q999", known), ["q100", "q010"]);
});
t("台帳の字: 英数字に続く q や桁の足りない物は拾わない", () => {
  assert.deepEqual(ledgerProblemIdsOf("faq100 xq200 q10 q3000x q0100 (q300)", known), ["q300"]);
  assert.deepEqual(ledgerProblemIdsOf("q1000 は4桁", known), ["q1000"]);
});
t("台帳の字: 空・null は空", () => {
  assert.deepEqual(ledgerProblemIdsOf(null, known), []);
  assert.deepEqual(ledgerProblemIdsOf("", known), []);
});

t("晩の組: 悪くなった → 良くなった → 変わらない の順・日を外す・ids の外は入れない", () => {
  const row = { ids: ["q100", "q200", "q300", "q400"], worse: ["q300@12-31", "q300@12-30"], better: ["q200@12-29", "q900@12-29"] };
  assert.deepEqual(touchedTargetsOf(row), ["q300", "q200", "q100", "q400"]);
});
t("晩の組: 行が無い・触れた0 は空", () => {
  assert.deepEqual(touchedTargetsOf(null), []);
  assert.deepEqual(touchedTargetsOf({ ids: [], worse: [], better: [] }), []);
});

t("分かれ道: 手の当て先（地図）があれば手の物だけ（台帳の字・晩の組は足さない）", () => {
  const r = effectTargetsOf("SW_A", { sceneMap: { SW_A: { only: ["q001", "q010"] } }, ledgerText: new Map([["SW_A", ["q100"]]]), nightTouch: new Map([["SW_A", ["q200"]]]) });
  assert.deepEqual(r.ids, ["q001", "q010"]);
  assert.deepEqual(r.bySource, { scene_map: 2, past_only: 0, ledger_text: 0, night_touch: 0 });
});
t("分かれ道: 地図と前の --only は今まで通り合わせる（重ねない）", () => {
  const r = effectTargetsOf("SW_A", { sceneMap: { SW_A: { only: ["q001"] } }, pastOnly: new Map([["SW_A", new Set(["q001", "q010"])]]) });
  assert.deepEqual(r.ids, ["q001", "q010"]);
  assert.equal(r.from.q010, "past_only");
});
t("分かれ道: 手の当て先が無ければ 台帳の字 → 晩の組 の順で埋める", () => {
  const r = effectTargetsOf("SW_B", { sceneMap: {}, pastOnly: new Map(), ledgerText: new Map([["SW_B", ["q100", "q200"]]]), nightTouch: new Map([["SW_B", ["q200", "q300"]]]) });
  assert.deepEqual(r.ids, ["q100", "q200", "q300"]);
  assert.deepEqual(r.from, { q100: "ledger_text", q200: "ledger_text", q300: "night_touch" });
});
t("上限: 8問で止める（晩の組が多くても）", () => {
  const many = Array.from({ length: 20 }, (_, i) => `q${String(i + 100).padStart(3, "0")}`);
  const r = effectTargetsOf("SW_C", { nightTouch: new Map([["SW_C", many]]) });
  assert.equal(r.ids.length, EFFECT_TARGETS_MAX);
  assert.equal(EFFECT_TARGETS_MAX, 8);
  assert.equal(effectTargetsOf("SW_C", { nightTouch: new Map([["SW_C", many]]) }, 3).ids.length, 3);
});
t("どこにも無ければ空（本当に無い＝足りない土台として残す）", () => {
  const r = effectTargetsOf("SW_D", { sceneMap: { SW_X: { only: ["q001"] } }, ledgerText: new Map([["SW_X", ["q100"]]]) });
  assert.deepEqual(r.ids, []);
});
t("出どころの数え: 行ごとの一番目の出どころ・空は none", () => {
  const a = effectTargetsOf("A", { sceneMap: { A: { only: ["q001"] } } });
  const b = effectTargetsOf("B", { ledgerText: new Map([["B", ["q100"]]]) });
  const c = effectTargetsOf("C", { nightTouch: new Map([["C", ["q200"]]]) });
  const d = effectTargetsOf("D", {});
  assert.deepEqual(effectSourceCounts([a, b, c, d]), { scene_map: 1, past_only: 0, ledger_text: 1, night_touch: 1, none: 1 });
});
t("出どころの名前は4つとも日本語の説明がある", () => {
  for (const s of EFFECT_TARGET_SOURCES) assert.ok(EFFECT_TARGET_SOURCE_JA[s].length > 0);
});

// 連携の点検（構造）: off-backlog の当て先がこの合流を通る・晩の組と台帳の字を渡している・手元の地図も読む
t("連携: off-backlog の effOf が effectTargetsOf を通り、台帳の字と晩の組を渡している", () => {
  const src = readFileSync("scripts/off-backlog.ts", "utf8");
  assert.match(src, /effectTargetsOf\(/);
  assert.match(src, /ledgerProblemIdsOf\(/);
  assert.match(src, /touchedTargetsOf\(/);
  assert.match(src, /readNightEffects\(/);
  assert.match(src, /scripts\/brain-exam\/scene-map\.json/);
  assert.doesNotMatch(src, /const effOf = \(sw: string\) => \[\.\.\.new Set\(\[\.\.\.\(sceneMap\[sw\]\?\.only/);
});
t("連携: on-ready が出どころを書き出し、全部 on の組の判定が控えに無い時は寄せた判定で補う", () => {
  const src = readFileSync("scripts/on-ready.ts", "utf8");
  assert.match(src, /effSrc/);
  assert.match(src, /effectVerdictOf\(/);
});

console.log(`effect-targets: ${ok} ok`);
