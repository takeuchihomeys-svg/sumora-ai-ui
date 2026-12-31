// 2026-11-30 作業員L（台帳 #670 場面ごとの切り替えの表）
// 実行: npx tsx app/lib/__tests__/provider-scene-table.test.ts
import assert from "node:assert/strict";
import { shadowBrainAnswerOf, staffTruthOf, scenePairOf, sceneStatsOf, nextSceneStage, SCENE_LINE, writerScenePairOf, sceneSwitchName, sceneOfSwitchName, sceneStageOfText, sceneStageText, sceneNightPlan, sceneMorningLine, claudeSourceOf, sourceStatsOf, type ScenePair } from "../provider-scene-table";

// ① 影の答えを読む
assert.deepEqual(shadowBrainAnswerOf('```json\n{"reply_mode":"aix","action":"property_check_result"}\n```'), { mode: "aix", action: "property_check_result" });
assert.deepEqual(shadowBrainAnswerOf('前置き {"reply_mode":"auto_reply","action":"x"} 後ろ'), { mode: "reply", action: null });
assert.equal(shadowBrainAnswerOf(""), null);
assert.equal(shadowBrainAnswerOf("{壊れた"), null);
assert.equal(shadowBrainAnswerOf('{"action":"x"}'), null);
// 2026-12-26 作業員W1: 本番の影の答えの形（aix に種類・action は一手の説明の文）。AIX の種類は aix を先に読む（値は作り物）
const realShape = (aix: string | null, action: string, mode = "aix") => JSON.stringify({ reply_mode: mode, aix, action, reason: "作り物の理由" });
assert.deepEqual(shadowBrainAnswerOf(realShape("property_check_result", "空室と初期費用の確認の結果を送る")), { mode: "aix", action: "property_check_result" });
assert.deepEqual(shadowBrainAnswerOf("```json\n" + realShape("viewing_invite", "内覧の日を聞く") + "\n```"), { mode: "aix", action: "viewing_invite" });
// aix が null・空・欄が無い（古い形）は action を読む
assert.deepEqual(shadowBrainAnswerOf(realShape(null, "estimate_sheet")), { mode: "aix", action: "estimate_sheet" });
assert.deepEqual(shadowBrainAnswerOf(realShape("  ", "estimate_sheet")), { mode: "aix", action: "estimate_sheet" });
// 返信の道は aix に種類が書いてあっても返信（本番の影に3件ある形）
assert.deepEqual(shadowBrainAnswerOf(realShape("property_send", "候補を送ると伝える", "auto_reply")), { mode: "reply", action: null });
// 構造: 同じ番で、Claude・スタッフが property_check_result の時、影の AIX が当たりに数えられる（前の読みでは action の文を種類として比べて外れだった）
{
  const A = (a: string) => ({ mode: "aix" as const, action: a });
  const shadow = shadowBrainAnswerOf(realShape("property_check_result", "空室と初期費用の確認の結果を送る"));
  const p = scenePairOf({ scene: "s", at: "t", shadow, claude: A("property_check_result"), truth: A("property_check_result") })!;
  assert.equal(p.openaiOk, true);
  assert.equal(p.agree, true);
  // 悪い入力の自己点検: aix が null で action が説明の文だけ（種類を選んでいない）＝外れのまま
  const vague = shadowBrainAnswerOf(realShape(null, "確認の結果を送る"));
  assert.equal(scenePairOf({ scene: "s", at: "t", shadow: vague, claude: A("property_check_result"), truth: A("property_check_result") })!.openaiOk, false);
}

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

// ⑤ 書き手の組: na は数えない・同じ道＝どちらも合う／どちらも外す
assert.equal(writerScenePairOf({ scene: "s", at: "t", claude: "na", openai: "as_is" }), null);
assert.deepEqual(writerScenePairOf({ scene: "s", at: "t", claude: "same_meaning", openai: "miss" }), { scene: "s", at: "t", claudeOk: true, openaiOk: false, agree: false });
assert.equal(writerScenePairOf({ scene: "s", at: "t", claude: "miss", openai: "miss" })!.agree, true);

// ⑥ 置き場所（rollout_overrides の名前と段の文字）
assert.equal(sceneSwitchName("brain", "estimate"), "PROVIDER_SCENE:brain:estimate");
assert.deepEqual(sceneOfSwitchName("PROVIDER_SCENE:writer:a:b"), { route: "writer", scene: "a:b" });
assert.equal(sceneOfSwitchName("PROVIDER_SHADOW"), null);
assert.deepEqual(["off", "yuma", "pct:10", "pct:30", "pct:50", "all", ""].map(sceneStageOfText), ["claude", "claude", "pct10", "pct10", "pct50", "openai", "claude"]);
assert.deepEqual((["claude", "pct10", "pct50", "openai"] as const).map(sceneStageText), ["off", "pct:10", "pct:50", "all"]);

// ⑦ 晩の決め: 上げるのは案だけ・戻すのだけ書く
const up = { ...nextSceneStage(st(30, 27, 27, 28), "claude"), route: "brain" as const };
const back = { ...nextSceneStage(st(10, 9, 8, 9), "pct50"), route: "writer" as const };
const keep = { ...nextSceneStage(st(5, 5, 5, 5), "claude"), route: "brain" as const };
const plan = sceneNightPlan([up, back, keep]);
assert.deepEqual(plan.ups.map((u) => [u.name, u.to]), [["PROVIDER_SCENE:brain:s", "pct10"]]);
assert.deepEqual(plan.backs.map((b) => [b.name, b.stage]), [["PROVIDER_SCENE:writer:s", "off"]]);
assert.equal(sceneMorningLine({ pairsBrain: 0, pairsWriter: 0, ups: [], backs: [], wrote: false }), "- 場面ごとの切り替えの表（#670・影の比べ ブレイン 0・書き手 0）: 動かす場面なし");
assert.equal(sceneMorningLine({ pairsBrain: 30, pairsWriter: 10, ups: plan.ups, backs: plan.backs, wrote: true }), "- 場面ごとの切り替えの表（#670・影の比べ ブレイン 30・書き手 10）: 上げる案（竹内さんに聞く）: brain:s→pct10／戻した: writer:s");
// ⑧ 2026-12-26 作業員W1: Claude の答えの出どころで分ける（表に出すだけ・段の計算は変えない）。本番の decision_source の形（16日の家族: no_aix:rule 232・llm 136・signal 60・promise 46・guard 28・rule 10・no_aix:llm 5・no_aix:llm+… 10・空 236）
assert.deepEqual(
  ["llm", " llm ", "no_aix:llm", "no_aix:llm+estimate_to_reply", "no_aix:rule:two_stage_promise(brought_both)", "no_aix:brain:gate", "signal:scene_S2", "promise:check_result", "guard:first_contact", "rule:two_stage_promise(check)", "llm+viewing_to_reply", null, "", "no_aix:"].map(claudeSourceOf),
  ["llm", "llm", "決め打ち", "決め打ち", "決め打ち", "決め打ち", "決め打ち", "決め打ち", "決め打ち", "決め打ち", "決め打ち", "なし", "なし", "なし"],
);
{
  const R = { mode: "reply" as const, action: null }, A = (a: string) => ({ mode: "aix" as const, action: a });
  // 組に出どころが付く・付けない時は今までと同じ形（キーが増えない）
  assert.equal(scenePairOf({ scene: "s", at: "t", shadow: R, claude: R, truth: R, source: "llm" })!.source, "llm");
  assert.equal("source" in scenePairOf({ scene: "s", at: "t", shadow: R, claude: R, truth: R })!, false);
  const ps = [
    scenePairOf({ scene: "a", at: "1", shadow: R, claude: A("x"), truth: A("x"), source: "決め打ち" })!, // 決め打ちで Claude だけ当たる
    scenePairOf({ scene: "b", at: "2", shadow: R, claude: A("x"), truth: A("x"), source: "決め打ち" })!,
    scenePairOf({ scene: "a", at: "3", shadow: A("x"), claude: R, truth: A("x"), source: "llm" })!, // 決め打ちなしで OpenAI だけ当たる
    scenePairOf({ scene: "a", at: "4", shadow: R, claude: R, truth: R, source: "なし" })!,
    writerScenePairOf({ scene: "a", at: "5", claude: "as_is", openai: "miss" })!, // 書き手の組（出どころなし）は数えない
  ];
  assert.deepEqual(sourceStatsOf(ps), [
    { scene: "決め打ち", n: 2, claudeRate: 1, openaiRate: 0, agreeRate: 0 },
    { scene: "llm", n: 1, claudeRate: 0, openaiRate: 1, agreeRate: 0 },
    { scene: "なし", n: 1, claudeRate: 1, openaiRate: 1, agreeRate: 1 },
  ]);
  // 場面ごとの数（段の計算に使う方）は出どころで変わらない
  assert.deepEqual(sceneStatsOf(ps.slice(0, 4)).map((x) => [x.scene, x.n]), [["a", 3], ["b", 1]]);
  // 悪い入力: 出どころの無い組だけなら空
  assert.deepEqual(sourceStatsOf([ps[4]]), []);
}
console.log("provider-scene-table ok 8");
