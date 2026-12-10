// 2026-12-10 作業員F: AIX を送った時のピッカーのおすすめと実際の選び（app/lib/picker-suggest-log.ts・記録だけ）
// 実行: npx tsx app/lib/__tests__/picker-suggest-log.test.ts
import assert from "node:assert/strict";
import { pickerSuggestLogOf } from "../picker-suggest-log";

// 54f412ce の形: ブレインの読みは「最短の入居はいつ」・こちらの文に初期費用 → おすすめは入居日（こちらの文は材料にしない）
const m54 = { customerTurn: "最短の入居はいつですか", brainTexts: ["最短の入居はいつ"], messages: [{ sender: "staff", text: "初期費用のお見積です" }, { sender: "customer", text: "最短の入居はいつですか" }] };
const a = pickerSuggestLogOf("property_check_result", m54, { checkPattern: "mgmt_move_in" });
assert.equal(a[0].picker, "mgmt_check");
assert.equal(a[0].key, "mgmt_move_in");
assert.equal(a[0].chosen, "mgmt_move_in");
assert.equal(a[0].hit, true);
assert.equal(a[1].picker, "kosho_parent");
assert.equal(a[1].chosen, "mgmt");
// 募集中の報告は「何について」の軸ではない＝実際は null・当たりも null
const b = pickerSuggestLogOf("property_check_result", m54, { checkPattern: "available" });
assert.equal(b[0].chosen, null);
assert.equal(b[0].hit, null);
// 内覧: 実際は picker_choices.viewing_mode
const v = pickerSuggestLogOf("viewing_invite", { customerTurn: "日程を変更したいです" }, { pickerChoices: { viewing_mode: "通常" } });
assert.equal(v[0].key, "日程変更");
assert.equal(v[0].hit, false);
// 挨拶: after:apply → after
const g = pickerSuggestLogOf("greeting_viewing", { customerTurn: "", decisionSource: "rule:viewing_day_ack" }, { appSubMode: "after:apply" });
assert.equal(g[0].chosen, "after");
assert.equal(g[0].hit, true);
// ピッカーの無い AIX は残さない
assert.deepEqual(pickerSuggestLogOf("phone_call", { customerTurn: "" }, {}), []);
console.log("picker-suggest-log ok 13");
