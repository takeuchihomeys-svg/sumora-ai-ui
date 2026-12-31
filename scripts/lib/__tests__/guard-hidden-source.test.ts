// 2026-12-24 作業員W2（統括役・台帳 #1496）: 初回の守りの下に隠れた決め打ちも数える
// 実行: npx tsx scripts/lib/__tests__/guard-hidden-source.test.ts
import assert from "node:assert/strict";
import { countSource, guessHiddenSource, readSource } from "../guard-hidden-source";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
const P = "rule:conditions_incomplete_hearing";
// 実物の形（90日・ds0 の前）: #20054・#20105 は ds そのまま、eb72d9fe（10/17）・d65c387a（12/04 06:49）は守りの下
const ds1 = { ds: `${P}(area)`, la: "property_send", aix: "condition_hearing" };
const hid = { ds: "guard:first_contact+keep_hearing", la: "property_send", aix: "condition_hearing" };
const keepLlm = { ds: "guard:first_contact+keep_hearing", la: "condition_hearing", aix: "condition_hearing" }; // 守り（フォームが正解の番の形）
const fromReply = { ds: "guard:first_contact+keep_hearing", la: null, aix: "condition_hearing" }; // HEARING_FROM_REPLY（671f8710・b99920bc の形）
const after = { ds: "guard:first_contact+keep_hearing", ds0: `${P}(area+rent)`, la: "property_send", aix: "condition_hearing" };
const afterNone = { ds: "guard:first_contact+keep_hearing", ds0: "llm", la: "property_send", aix: "condition_hearing" };

t("守りの下の property_send→条件ヒアリング は決め打ちと推定", guessHiddenSource(hid) === P);
t("ブレインが自分で条件ヒアリング・返信からの条件ヒアリングは推定しない", guessHiddenSource(keepLlm) === null && guessHiddenSource(fromReply) === null);
t("ds0 がある行は推定しない（ds0 が llm でも）", guessHiddenSource(after) === null && guessHiddenSource(afterNone) === null);
t("読み方: ds・ds0・推定", readSource(ds1).how === "ds" && readSource(after).how === "ds0" && readSource(after).source === `${P}(area+rent)` && readSource(hid).how === "guess" && readSource(keepLlm).source === "guard:first_contact+keep_hearing");
{
  const c = countSource([ds1, ds1, hid, hid, keepLlm, fromReply, after, afterNone, null], P);
  t("90日の実物の形: ds 2・推定 2（＝4番）・ds0 1・守りは数えない", c.ds === 2 && c.guess === 2 && c.ds0 === 1 && c.total === 5);
}
console.log(`guard-hidden-source ok ${n}`);
