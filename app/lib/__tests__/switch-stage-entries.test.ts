// 台帳 #870 の続き（2026-11-29 作業員A・統括役の頼み）: 段階で読むスイッチを読む本番の道が、会話の入れ物（switch-stage の ALS）の中にあること。
//   pct の段で会話ごとに分かれ、off と all の段では今の答えと1字も変わらないこと。
// 実行: npx tsx app/lib/__tests__/switch-stage-entries.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runWithSwitchStage, stagedOn, STAGE_OFF, STAGE_ALL } from "../switch-stage";
import { composeClosingTableOn } from "../compose-value-slots";
import { silentFollowupOn } from "../staff-todo-list";

const ctx = (conversationId: string | null, stage: string | null, name: string) => ({ conversationId, overrides: stage ? [{ switch_name: name, stage }] : [], loadedAt: 0, fellBack: false });
const convs = Array.from({ length: 200 }, (_, i) => `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`);
let n = 0;
for (const [name, read] of [["COMPOSE_CLOSING_TABLE", composeClosingTableOn], ["STAFF_TODO_SILENT_FOLLOWUP", silentFollowupOn]] as const) {
  // off と all の段: どの会話でも同じ・今の env の読みと同じ
  for (const c of convs.slice(0, 20)) {
    assert.equal(runWithSwitchStage(ctx(c, null, name), () => read({})), false, `${name}: 表なし・env なし＝off`);
    assert.equal(runWithSwitchStage(ctx(c, null, name), () => read({ [name]: "on" })), true, `${name}: 表なし・env=on＝on（今と同じ）`);
    assert.equal(runWithSwitchStage(ctx(c, "off", name), () => read({ [name]: "on" })), false, `${name}: 表 off は env より先（戻した時）`);
    assert.equal(runWithSwitchStage(ctx(c, "all", name), () => read({})), true, `${name}: 表 all`);
    n += 4;
  }
  // pct の段: 会話 id で分かれる（同じ会話はいつも同じ）
  const on = convs.filter((c) => runWithSwitchStage(ctx(c, "pct:10", name), () => read({})));
  assert.ok(on.length > 5 && on.length < 40, `${name}: pct:10 は会話のおよそ1割（${on.length}/200）`);
  assert.deepEqual(convs.filter((c) => runWithSwitchStage(ctx(c, "pct:10", name), () => read({}))), on, `${name}: 同じ会話はいつも同じ答え`);
  // 入れ物の外（会話 id が無い）では pct は効かない＝入口で入れ物に入れる理由
  assert.equal(read({ [`${name}_STAGE`]: "pct:100" }), true, "pct:100 は all");
  assert.equal(runWithSwitchStage(ctx(null, "pct:10", name), () => read({})), false, `${name}: 会話 id が無いと pct の段は off`);
  n += 4;
}
assert.equal(stagedOn("X_NOT_LISTED", {}, STAGE_ALL), true); assert.equal(stagedOn("X_NOT_LISTED", {}, STAGE_OFF), false);

// 本番の入口が入れ物に入れていること（コードの読み）
const src = (p: string) => readFileSync(join(__dirname, "..", "..", "..", p), "utf8");
const ENTRIES: Array<[string, RegExp]> = [
  ["app/lib/brain-core.ts", /enterSwitchStage\(await ss\.loadSwitchStageCtx\(conversationId\)\)/],
  ["app/api/generate-reply/route.ts", /enterSwitchStage\(await ss\.loadSwitchStageCtx\(conversationId\)\)/],
  ["app/api/aix-template-generate/route.ts", /enterSwitchStage\(await ss\.loadSwitchStageCtx\(conversationId\)/],
  ["app/lib/aix-action-items.ts", /enterSwitchStage\(await ss\.loadSwitchStageCtx\(conversationId\)\)/],
  ["app/lib/staff-todo-list.ts", /runWithSwitchStage\(\{ conversationId: cid/],
  ["app/lib/staff-todo-list-server.ts", /stageOverrides: \(await \(await import\("\.\/switch-stage"\)\)\.loadOverridesSafe\(\)\)\.rows/],
  ["app/lib/line-webhook-text.ts", /runWithSwitchStage\(await ss\.loadSwitchStageCtx\(convId\)/],
  ["app/api/ai-template-candidates/route.ts", /runWithSwitchStage\(ctx, \(\) => ec\.aixEditCountOn\(\)\)/],
];
for (const [p, re] of ENTRIES) { assert.ok(re.test(src(p)), `${p} が会話の入れ物に入れていない`); n++; }
console.log(`switch-stage-entries: PASS（${n}）`);
