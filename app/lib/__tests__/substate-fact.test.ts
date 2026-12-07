// 実行: npx tsx app/lib/__tests__/substate-fact.test.ts（#687 の連携の穴・SUBSTATE_FACT_LINE・AIMS_AFTER_AIX_TOO）
import assert from "node:assert/strict";
import { substateFactLine, substateFactLineOn, aimsAfterAixTooOn } from "../substate-fact";
import { matchSubstateOf, deriveTurnAimsAfter } from "../turn-aims-after";

// (a) 事実の1行: 状態の名前だけ・目的・狙い・誘導先は書かない
const s = matchSubstateOf("ちょっと検討してまた連絡します");
assert.ok(s); const ln = substateFactLine(s);
assert.ok(ln.includes(`「${s!.label}」`) && ln.includes("あなたが会話を読んで決める"), ln);
assert.ok(!ln.includes(s!.turnAim) && !ln.includes(s!.midAim) && !/誘導|仕込み|次の一手は[^あ]/.test(ln.replace("次の一手はあなた", "")), ln);
assert.equal(substateFactLine(null), "");
// (b) AIX の番: 既定は作らない・aixToo の時だけ作る・返信の番は今まで通り
const txt = "初期費用がちょっと高いので抑えたいです";
assert.equal(deriveTurnAimsAfter({ customerText: txt, route: "aix" }), null);
assert.ok(deriveTurnAimsAfter({ customerText: txt, route: "aix", aixToo: true }));
assert.deepEqual(deriveTurnAimsAfter({ customerText: txt, route: "reply" }), deriveTurnAimsAfter({ customerText: txt, route: "reply", aixToo: true }));
// スイッチは既定 off
assert.equal(substateFactLineOn({}), false); assert.equal(aimsAfterAixTooOn({}), false);
assert.equal(substateFactLineOn({ SUBSTATE_FACT_LINE: "on" }), true); assert.equal(aimsAfterAixTooOn({ AIMS_AFTER_AIX_TOO: "on" }), true);
console.log("substate-fact: PASS");
