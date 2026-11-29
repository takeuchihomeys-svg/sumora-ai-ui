// 2026-11-30 作業員L（台帳 #670 場面ごとの切り替えの表）
// 実行: npx tsx app/lib/__tests__/provider-scene-table.test.ts
import assert from "node:assert/strict";
import { shadowBrainAnswerOf, staffTruthOf, scenePairOf, sceneStatsOf, nextSceneStage, SCENE_LINE, type ScenePair } from "../provider-scene-table";

// ① 影の答えを読む
assert.deepEqual(shadowBrainAnswerOf('```json\n{"reply_mode":"aix","action":"property_check_result"}\n```'), { mode: "aix", action: "property_check_result" });
assert.deepEqual(shadowBrainAnswerOf('前置き {"reply_mode":"auto_reply","action":"x"} 後ろ'), { mode: "reply", action: null });
assert.equal(shadowBrainAnswerOf(""), null);
assert.equal(shadowBrainAnswerOf("{壊れた"), null);
assert.equal(shadowBrainAnswerOf('{"action":"x"}'), null);

// ② スタッフの実際
assert.equal(staffTruthOf({ matched: null, actual_aix_type: null }), null);
assert.deepEqual(staffTruthOf({ matched: true, actual_aix_type: null }), { mode: "reply", action: null });
assert.deepEqual(staffTruthOf({ matched: false, actual_aix_type: "estimate" }), { mode: "aix", action: "estimate" });

// ③ 組
const R = { mode: "reply" as const, action: null }, A = (a: string) => ({ mode: "aix" as const, action: a });
assert.deepEqual(scenePairOf({ scene: "s1", at: "t", shadow: A("x"), claude: R, truth: A("x") }), { scene: "s1", at: "t", claudeOk: false, openaiOk: true, agree: false });
assert.equal(scenePairOf({ scene: "s1", at: "t", shadow: null, claude: R, truth: R }), null);
assert.equal(scenePairOf({ scene: null, at: "t", shadow: R, claude: R, truth: R })!.scene, "(場面なし)");
// AIX は種類まで同じで合う
assert.equal(scenePairOf({ scene: "s", at: "t", shadow: A("y"), claude: A("x"), truth: A("x") })!.openaiOk, false);

// ④ 数えと段
const mk = (n: number, cOk: number, oOk: number, agree: number): ScenePair[] => Array.from({ length: n }, (_, i) => ({ scene: "s", at: String(i), claudeOk: i < cOk, openaiOk: i < oOk, agree: i < agree }));
const st = (n: number, c: number, o: number, a: number) => sceneStatsOf(mk(n, c, o, a))[0];
assert.deepEqual(sceneStatsOf(mk(10, 8, 7, 9))[0], { scene: "s", n: 10, claudeRate: 0.8, openaiRate: 0.7, agreeRate: 0.9 });
assert.equal(nextSceneStage(st(20, 18, 18, 20), "claude").to, "claude", "数が足りない");
assert.equal(nextSceneStage(st(30, 27, 27, 28), "claude").to, "pct10", "線を満たせば1段");
assert.equal(nextSceneStage(st(30, 27, 27, 28), "pct10").to, "pct50");
assert.equal(nextSceneStage(st(30, 27, 27, 28), "openai").to, "openai", "一番上");
assert.equal(nextSceneStage(st(30, 27, 26, 28), "claude").to, "claude", "3点下がる＝線に届かない");
assert.equal(nextSceneStage(st(30, 27, 27, 24), "claude").to, "claude", "同じ道 80%＝線に届かない");
// 戻す: pct50 で 10件・Claude 90%・OpenAI 80%（10点下）→ claude
assert.equal(nextSceneStage(st(10, 9, 8, 9), "pct50").to, "claude");
assert.ok(nextSceneStage(st(10, 9, 8, 9), "pct50").why.startsWith("戻す"));
// claude の段では戻しは起きない（数が足りない）
assert.equal(nextSceneStage(st(10, 9, 8, 9), "claude").to, "claude");
assert.equal(SCENE_LINE.minN, 30);
console.log("provider-scene-table ok 4");
