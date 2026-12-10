// 2026-12-10 作業員F: contradicts_brain の枝の記録（turn-contract.contractContradictBranch・final-check-answer-keep.fcKeepsBrainSentenceWhy）
// 判断は前の issueContradictsContract・fcKeepsBrainSentence と同じ（真偽が一致する）事を見る
// 実行: npx tsx app/lib/__tests__/contract-contradict-branch.test.ts
import assert from "node:assert/strict";
import { buildTurnContract, issueContradictsContract, contractContradictBranch } from "../turn-contract";
import { fcKeepsBrainSentence, fcKeepsBrainSentenceWhy } from "../final-check-answer-keep";
const env = { TURN_CONTRACT_FINAL_CHECK: "on" };
const est = buildTurnContract({ brain: { asks: [{ kind: "request", route: "promise", quote: "https://vt.tiktok.com/x", answer: "募集状況を確認し、最大限割引の御見積書をお送りする", aix: null }], close_only: false, proposals: [], must_not: [] } as never, brainFresh: true, ledgerItems: [], alreadySaid: [], settled: [] });
const i1 = { code: "ESTIMATE_NO_TRIGGER", message: "x", evidence: "y" };
assert.equal(contractContradictBranch(i1, est, env), "estimate_in_answer");
assert.equal(issueContradictsContract(i1, est, env), true);
const i2 = { code: "RULE_VIOLATION", message: "TikTokに言及", evidence: "お送り頂きましたTikTokのお部屋" };
assert.equal(contractContradictBranch(i2, est, env), null);
assert.equal(issueContradictsContract(i2, est, env), false);
assert.equal(contractContradictBranch(i1, null, env), null);
const o = { contract: est, draft: "お送り頂きましたお部屋の募集状況確認させて頂きます！！", customerText: "https://vt.tiktok.com/x" };
for (const i of [i1, i2, { code: "PHASE_BAN", message: "審査", evidence: "審査" }]) assert.equal(fcKeepsBrainSentenceWhy(i as never, o) !== null, fcKeepsBrainSentence(i as never, o));
console.log("contract-contradict-branch ok 8");
