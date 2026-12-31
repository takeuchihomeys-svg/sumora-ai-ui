// npx tsx scripts/lib/__tests__/exam-fit.test.ts
// 2026-12-25 作業員W2（台帳 #1721・当てはめの試験・まず表示だけ）: 候補に竹内さんの手が入るか・ボタンとピッカー・測れない物は「測れない」と出すか。
//   答案と問題はどれも作った物（本番の文・会話ではない）。判断書は本物の関数で作る（形がずれたら落ちる）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { examFitCount, examFitLine, fitMoveOf, pickersOf, type FitRow, type FitSpec } from "../exam-fit";
import { conductorDecisionOf } from "../../../app/lib/conductor-decision";
import { PLAN_KEYS, planOf } from "../exam-plan-keys";

let pass = 0, fail = 0;
function t(name: string, fn: () => void) { try { fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`); } }
const AT = Date.parse("2026-12-25T03:00:00Z");
const metaOf = (m: Record<string, unknown>) => ({ ...m, conductor_decision: conductorDecisionOf(m, { turnText: "", atMs: AT }) });
const aixMeta = metaOf({
  action: "estimate_sheet", reply_mode: "aix",
  aix_desk: { pick: "estimate_sheet/single", cands: ["estimate_sheet/single", "cost_explain"] },
  apply_route: { node: "estimate", next_aix: ["viewing_invite"] },
});
const replyMeta = metaOf({ action: null, reply_mode: "auto_reply", apply_route: { node: "hearing", next_aix: ["property_send"] } });
const checkMeta = metaOf({ action: "property_check_result", reply_mode: "aix", check_pattern: "mgmt_parking", apply_route: { node: "check", next_aix: ["property_check_result"] } });

t("竹内さんの一手の形: reply:* は reply・aix:<鍵> はそのまま・aix:unknown と読めない物は数えない", () => {
  assert.equal(fitMoveOf("reply:promise"), "reply");
  assert.equal(fitMoveOf("reply"), "reply");
  assert.equal(fitMoveOf("aix:estimate_sheet"), "aix:estimate_sheet");
  assert.equal(fitMoveOf("aix:unknown"), null);
  assert.equal(fitMoveOf(""), null);
  assert.equal(fitMoveOf(null), null);
});
t("ピッカー: accept の AIX:property_check_result/<形> だけ", () => {
  assert.deepEqual(pickersOf(["AIX:property_check_result/mgmt_parking", "AIX:物件", "返信"]), ["mgmt_parking"]);
  assert.deepEqual(pickersOf(undefined), []);
});
t("(a) 候補の何番目までに入るか・選んだ手が同じか・手ごと", () => {
  const spec = new Map<string, FitSpec>([
    ["q1", { id: "q1", nextMoves: ["aix:estimate_sheet"] }],
    ["q2", { id: "q2", nextMoves: ["aix:viewing_invite"] }],
    ["q3", { id: "q3", nextMoves: ["reply:answer", "aix:property_send"] }],
  ]);
  const rows: FitRow[] = [
    { id: "q1", brain: planOf(aixMeta), path: { ok: true } },
    { id: "q2", brain: planOf(aixMeta), path: { ok: false } },
    { id: "q3", brain: planOf(replyMeta), path: { ok: true } },
  ];
  const c = examFitCount(rows, spec);
  assert.equal(c.withDecision, 3);
  assert.equal(c.gold, 3);
  assert.equal(c.hit[0], 2);
  assert.ok(c.hit[3] >= c.hit[1] && c.hit[1] >= c.hit[0]);
  assert.equal(c.hit[3], 3);
  assert.equal(c.pickHit, 2);
  assert.deepEqual(c.button, { ok: 2, n: 3 });
  assert.deepEqual(c.byGold.reply, { n: 1, hit4: 1 });
});
t("(d) ピッカー: 物件確認した の答案で check_pattern が accept の形と同じか", () => {
  const spec = new Map<string, FitSpec>([["q4", { id: "q4", accept: ["AIX:property_check_result/mgmt_parking"], nextMoves: ["aix:property_check_result"] }], ["q5", { id: "q5", accept: ["AIX:property_check_result/mgmt_occupant"], nextMoves: [] }]]);
  const c = examFitCount([{ id: "q4", brain: planOf(checkMeta), path: { ok: true } }, { id: "q5", brain: planOf(checkMeta), path: { ok: true } }], spec);
  assert.deepEqual(c.picker, { ok: 1, n: 2 });
  assert.equal(c.noGold, 1);
});
t("測れない物を 0 と言わない: 判断書の無い答案・作戦の欄の無い問題・失敗の回", () => {
  const spec = new Map<string, FitSpec>([["q1", { id: "q1", nextMoves: ["aix:estimate_sheet"] }]]);
  const old = { action: "estimate_sheet", reply_mode: "aix" };
  const c0 = examFitCount([{ id: "q1", brain: planOf(old), path: { ok: true } }, { id: "q1", brain: null, error: "x" }], spec);
  assert.equal(c0.rows, 1);
  assert.equal(c0.withDecision, 0);
  assert.ok(examFitLine(c0).includes("判断書のある回 0/1"));
  const c1 = examFitCount([{ id: "qx", brain: planOf(aixMeta), path: { ok: true } }], spec);
  assert.equal(c1.noGold, 1);
  assert.equal(c1.gold, 0);
  const line = examFitLine(c1);
  assert.ok(line.includes("(c) 予測 —") && line.includes("測れない") && line.includes("作戦の欄の無い回 1"), line);
  assert.ok(line.includes("1つ目 —"), line);
});
t("答案に判断書が残る（PLAN_KEYS に conductor_decision）・試験のまとめが1行を出す", () => {
  assert.ok((PLAN_KEYS as readonly string[]).includes("conductor_decision"));
  assert.ok(planOf(aixMeta).conductor_decision);
  const src = readFileSync(join(__dirname, "..", "..", "brain-exam.ts"), "utf8");
  assert.ok(src.includes("examFitLine(examFitCount("), "brain-exam のまとめが呼ぶ");
  // 試験は analyzeConversation で回す＝本番の保存の道（判断書を足す所）を通らない。答案を作る所で planOf の前に足す（無いと当てはめがいつも 0/N）
  const norm = src.replace(/\r\n/g, "\n");
  const rec = norm.indexOf("recordConductorDecision(meta as unknown as Record<string, unknown>, {});\n      row.brain = planOf(meta);");
  assert.ok(rec > 0, "答案を作る所で判断書を足す（planOf の直前）");
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
