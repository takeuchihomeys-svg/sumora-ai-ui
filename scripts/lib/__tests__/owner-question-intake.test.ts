// npx tsx scripts/lib/__tests__/owner-question-intake.test.ts — 竹内さんへの質問の貯め口（2026-11-30 作業員L・純関数）
import assert from "node:assert/strict";
import { questionOfPlan, questionOfUnplaced, questionOfSceneRule, dedupeQuestions, kbDraftOfAnswer, scrubPii } from "../owner-question-intake";

const plan = { needsOwner: true, needsData: false, question: "駅 内覧の後 で、お客様の通が「お礼」の時に返信か AIX か", axis: { axis: "cust", base: 0.5, split: 0.6, groups: [{ value: "お礼", n: 8, top: "返信", share: 0.62 }, { value: "質問", n: 3, top: "AIX:x", share: 0.66 }] } };
const q = questionOfPlan("closing-when｜内覧の後", plan)!;
assert.equal(q.recommended, "「お礼」の時は 返信（62%・8番）", "推奨は番の多い組の一手");
assert.deepEqual(q.options, ["○（推奨でよい）", "×（推奨と違う・ひとこと）"]);
assert.match(q.dedupe_key, /^loop:plan:[0-9a-f]{16}$/);
assert.equal(questionOfPlan("x", { ...plan, needsOwner: false }), null, "決めが要らない物は聞かない");
assert.equal(questionOfPlan("x", { ...plan, needsData: true }), null, "番が少ない物は先に数を集める");
const u = questionOfUnplaced({ name: "新しい土台の案: 場面 ack × お客様の通の種類「お礼」", n: 6, top: "返信", share: 0.5, needsOwner: true, why: "7割に届かない", part: "BASE_ACK_CUST_LINE", convs: ["aaaaaaaa-1111-2222-3333-444444444444"] });
assert.equal(u.recommended, "今は作らず番を集める（一手が7割で決まらない）");
assert.equal(u.source_ref, "BASE_ACK_CUST_LINE・会話 aaaaaaaa", "会話は頭8字だけ");
assert.equal(questionOfSceneRule({ foundation: "n.promise", scene: "ack", field: "rules" }).dedupe_key, "loop:scene:n.promise:ack:rules");
assert.equal(dedupeQuestions([q, q, u], new Set([u.dedupe_key])).length, 1, "今回の中と表にある物は重ねない");
assert.equal(scrubPii("連絡は 090-1234-5678 か a@b.jp https://x.y/z"), "連絡は （電話） か （メール） （URL）");
const d = kbDraftOfAnswer({ id: "12345678-aaaa", topic: "輪の細分化", question: "Q?", recommended: "R", answer: "○", answered_at: "2026-12-01T01:00:00Z", source_kind: "gap_subdivide", source_ref: "s" });
assert.equal(d.insight, "竹内さんの決め（2026-12-01）: Q? → R", "「推奨でよい」は推奨を決めとして書く");
assert.equal(d.priority, 1);
assert.equal(kbDraftOfAnswer({ id: "1", topic: "t", question: "Q?", recommended: "R", answer: "× AIX にする", answered_at: null, source_kind: null, source_ref: null }).insight, "竹内さんの決め（）: Q? → × AIX にする");
console.log("owner-question-intake ok 13");
// 2026-11-30 作業員L: 場面の決まりの空き → 問い（数で決める台本がある土台はまだ聞かない）
import { sceneRuleQuestionsOf } from "../owner-question-intake";
{
  const r = sceneRuleQuestionsOf([{ metric: "found:n.link:ack:scene_rules", value: 0 }, { metric: "found:n.asks:ack:scene_rules", value: 0 }, { metric: "found:n.link:question:scene_rules", value: 1 }, { metric: "found:n.link:all:rules", value: 0 }], new Set(["n.asks"]));
  assert.deepEqual(r.questions.map((q) => q.dedupe_key), ["loop:scene:n.link:ack:場面の決まり"]);
  assert.equal(r.counting, 1);
  console.log("owner-question-intake 場面の決まり ok 2");
}
// 2026-12-25 作業員W1（#1700 の続き）: 終わりの1行と番号（書けなかった・読めなかったを「書いた」と言わない）
import { intakeOutcomeOf } from "../owner-question-intake";
import { readFileSync } from "node:fs";
import { join } from "node:path";
{
  assert.deepEqual(intakeOutcomeOf({ write: true, fresh: 3, writeError: null, readErrors: [] }), { line: "書いた 3", failed: false });
  const w = intakeOutcomeOf({ write: true, fresh: 3, writeError: 'new row violates check constraint "owner_questions_kind_chk"', readErrors: [] });
  assert.equal(w.failed, true, "書けなかった＝終わりの番号 1（#1700 の型）"); assert.match(w.line, /^⚠ 書けなかった 3（new row violates check constraint/);
  assert.ok(!/書いた/.test(w.line), "書けなかった時に「書いた」と言わない");
  const r2 = intakeOutcomeOf({ write: false, fresh: 2, writeError: null, readErrors: ["表の dedupe_key: timeout", "答えの行: 502"] });
  assert.equal(r2.failed, true, "読めなかった＝番号 1（「表にもうある 0」に見えない）"); assert.equal(r2.line, "記録だけ（表に書かない）・⚠ 読めない 2（表の dedupe_key: timeout・答えの行: 502）");
  assert.deepEqual(intakeOutcomeOf({ write: false, fresh: 0, writeError: null, readErrors: [] }), { line: "記録だけ（表に書かない）", failed: false }, "晩の段（--db --kb-drafts・書かない）は 0");
  assert.equal(intakeOutcomeOf({ write: true, fresh: 0, writeError: null, readErrors: ["x"] }).failed, true);
  // 自己点検: 台本が終わりの番号をこの1つから決める（前の「process.exitCode = 0」の決め打ちが残っていない）
  const src = readFileSync(join(__dirname, "..", "..", "owner-question-intake.ts"), "utf8");
  assert.ok(/process\.exitCode = oc\.failed \? 1 : 0;/.test(src) && !/^\s*process\.exitCode = 0;\s*$/m.test(src), "台本の終わりの番号が intakeOutcomeOf から決まっていない");
  assert.ok(/writeError = error\.message/.test(src), "書けなかった訳を拾っていない");
  console.log("owner-question-intake 終わりの1行 ok 9");
}
