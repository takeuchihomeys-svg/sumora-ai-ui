// npx tsx scripts/lib/__tests__/test-usage-foreign.test.ts — 試験の LLM の使い方の ④ の決め（2026-12-25 作業員W2・DB なし・LLM なし）
import assert from "node:assert/strict";
import { convHead, foreignTestRows } from "../test-usage-foreign";
import { NO_LINE_TEST_CONVERSATIONS, STAFF_INTERNAL_CONVERSATION_IDS, YUMA_CONVERSATION_ID } from "../../../app/lib/test-conversations";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log(`ok ${name}`); };
const row = (conversation_id: string | null, env: string | null = "local:deepseek-all") => ({ conversation_id, env });

t("YUMA は試験の会話（数えない）", () => assert.equal(foreignTestRows([row(YUMA_CONVERSATION_ID)]).length, 0));
t("試験のレーン（YUMA2〜）も全部試験の会話（12/24 の晩の 485回の誤った ⛔ の元）", () => {
  assert.ok(NO_LINE_TEST_CONVERSATIONS.length >= 2, "レーンが2つ以上ある前提");
  assert.equal(foreignTestRows(NO_LINE_TEST_CONVERSATIONS.map((c) => row(c.id))).length, 0);
});
t("お客様の会話は数える（本物の漏れ）", () => {
  const r = foreignTestRows([row("00000000-0000-4000-8000-000000000001"), row(YUMA_CONVERSATION_ID)]);
  assert.deepEqual(r.map((x) => x.conversation_id), ["00000000-0000-4000-8000-000000000001"]);
});
t("スタッフの内部の会話は試験の会話ではない＝数える", () => {
  if (!STAFF_INTERNAL_CONVERSATION_IDS.length) return;
  assert.equal(foreignTestRows([row(STAFF_INTERNAL_CONVERSATION_IDS[0])]).length, 1);
});
t("会話の無い行・手元（env=local）の行は今まで通り数えない", () => {
  assert.equal(foreignTestRows([row(null), row("00000000-0000-4000-8000-000000000002", "local")]).length, 0);
  assert.equal(foreignTestRows([row("00000000-0000-4000-8000-000000000003", null)]).length, 1, "env の無い行は数える（今まで通り）");
});
t("画面に出す会話の id は頭8字だけ", () => {
  assert.equal(convHead("dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7"), "dd34f5b0");
  assert.equal(convHead(null), "-");
});
console.log(`test-usage-foreign ok ${n}`);
