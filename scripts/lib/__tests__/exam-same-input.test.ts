// 入力同じの問題を揺れに分ける（scripts/lib/exam-same-input.ts）の単体テスト（LLM も DB も使わない）
// 実行: npx tsx scripts/lib/__tests__/exam-same-input.test.ts（全 PASS で exit 0）
import { noEffectHead, effectReachedIds, sameInputWobbleOn, effectMarksOf, marksOfRow, sameInputIds, splitOutSame } from "../exam-same-input";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, detail = "") => { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } };

ok("スイッチは既定 off", !sameInputWobbleOn({}) && sameInputWobbleOn({ EXAM_SAME_INPUT_IS_WOBBLE: "on" }));
ok("印: 依頼のスイッチから", JSON.stringify(effectMarksOf("BRAIN_COND_OBJECT_SOURCE", { BRAIN_COND_OBJECT_SOURCE: "on" })) === JSON.stringify(["cond_object_source"]));
ok("印: env の on を合わせる（prefline は地図と2択の1行）", JSON.stringify(effectMarksOf("SEARCH_RESULT_PREF_LINE", { PREF_MAP_BRAIN: "on", SEARCH_RESULT_PREF_LINE: "on", EXAM_PREF_MAP_SEED: "columns" })?.sort()) === JSON.stringify(["pref_map_material", "search_result_pref_line"]));
ok("印: 印の分からないスイッチだけなら分けない", effectMarksOf("SOME_SWITCH", { SOME_SWITCH: "on" }) === null);
ok("印: 印の分からない on のスイッチが混ざれば分けない", effectMarksOf("BRAIN_COND_OBJECT_SOURCE", { BRAIN_COND_OBJECT_SOURCE: "on", OTHER_SWITCH: "on" }) === null);
ok("行の印: 深い所の material_marks を読む", marksOfRow({ id: "q1", brain: { meta: { material_marks: { cond_object_source_kept: 1, x: 3 } } } }).cond_object_source_kept === 1);
const marks = ["cond_object_source"];
const cur = [
  { id: "q183", brain: { material_marks: { cond_object_source_kept: 1 } }, matGap: 0 }, // kept＝効いていない
  { id: "q565", brain: { material_marks: { cond_object_source: 1 } }, matGap: 0 }, // 効いた
  { id: "q300", brain: { material_marks: {} }, matGap: 2 }, // 材料の差がある
  { id: "q400", error: "ブレインが null" },
];
const base = [{ id: "q183", matGap: 0 }, { id: "q565", matGap: 0 }, { id: "q300", matGap: 0 }, { id: "q400", matGap: 0 }];
const s = sameInputIds(["q183", "q565", "q300", "q400"], cur, base, marks);
ok("入力同じ: 印が立たず材料の差なし → 分ける（q183）", s.has("q183"));
ok("入力同じ: 印が立った問題は分けない（q565）", !s.has("q565"));
ok("入力同じ: 材料の差がある問題は分けない（q300）", !s.has("q300"));
ok("入力同じ: 今の回が失敗だけの問題は分けない（q400）", !s.has("q400"));
ok("入力同じ: 印が分からなければ分けない", sameInputIds(["q183"], cur, base, null).size === 0);
ok("入力同じ: 1回でも印が立てば分けない", !sameInputIds(["q9"], [{ id: "q9", brain: { material_marks: {} } }, { id: "q9", brain: { material_marks: { cond_object_source: 1 } } }], [], marks).has("q9"));
const sp = splitOutSame([{ id: "q183", why: "a" }, { id: "q565", why: "b" }], s);
ok("抜き出し: 入力同じは揺れへ・ほかは残す", sp.wobble.map((x) => x.id).join() === "q183" && sp.keep.map((x) => x.id).join() === "q565");
ok("効いた問題: 印が立った問題だけ・印が分からなければ null", JSON.stringify(effectReachedIds(["q183", "q565", "q400"], cur, marks)) === JSON.stringify(["q565"]) && effectReachedIds(["q1"], cur, null) === null);
{ const h = noEffectHead(7, "確かな悪化0（比べた 7/7問）"); ok("効いた問題 0: 先頭は判断に使わない・元の判定は後ろに残す", h.startsWith("スイッチが効いた問題 0/7") && h.includes("元の判定: 確かな悪化0（比べた 7/7問）")); }
console.log(fail ? `FAIL ${fail}（PASS ${pass}）` : `ALL PASS ${pass}`);
process.exit(fail ? 1 : 0);
