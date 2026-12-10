// 2026-12-10 作業員F: ブレインの読み→使い先の数えの分け方（scripts/lib/read-to-use.ts）
// 実行: npx tsx scripts/__tests__/read-to-use.test.ts
import assert from "node:assert/strict";
import { aixKey, winnerRule, parseTc, twoPurposeKinds, planFinalClash, pickerPropertyCheck, questionTopic } from "../lib/read-to-use";
assert.equal(aixKey("property_check_result:available"), "property_check_result");
assert.equal(aixKey(null), "reply");
assert.equal(winnerRule("no_aix:llm+estimate_to_reply"), "estimate_to_reply");
assert.equal(winnerRule("no_aix:brain:aix_follows_contract(reply)"), "aix_follows_contract");
assert.equal(winnerRule("guard:first_contact+keep_hearing"), "keep_hearing");
assert.equal(winnerRule("llm"), "llm");
assert.deepEqual(parseTc("2:r1p1a0n0"), { n: 2, r: 1, p: 1, a: 0, none: 0 });
assert.equal(twoPurposeKinds(parseTc("2:r1p1a0n0")), "返信+約束");
assert.equal(twoPurposeKinds(parseTc("1:r0p0a1n0")), null);
assert.equal(planFinalClash("single:R", "property_check_result"), "plan_reply_final_aix");
assert.equal(planFinalClash("aix_first:A>R", null), "plan_aix_final_reply");
assert.equal(planFinalClash("single:A>T", "estimate_sheet"), null);
// 54f412ce の形: 両側20通に「初期費用」があれば質問が入居の時期でもおすすめは初期費用
const msgs = [{ sender: "staff", text: "初期費用のお見積です" }, { sender: "customer", text: "最短の入居はいつですか" }];
assert.equal(pickerPropertyCheck(msgs), "mgmt_initial_cost");
assert.equal(questionTopic(["最短の入居はいつ"]), "mgmt_move_in");
console.log("read-to-use ok 15");
