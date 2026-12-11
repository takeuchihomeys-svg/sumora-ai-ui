// app/lib/__tests__/auto-gate-scene-stops.test.ts — 関所の穴を塞ぐ3つ（#812・どれも既定 off）と影の関所の最終チェックの読み（2026-11-27 作業員A）
//   実行: npx tsx app/lib/__tests__/auto-gate-scene-stops.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gateSceneStops, canAutoReply } from "../auto-reply-policy";
import { proposedGateStops } from "../shadow-auto-reply";
import { YUMA_CONVERSATION_ID } from "../test-conversations";
import { watchFinalCheckState, SHADOW_GATE_VERSION } from "../shadow-auto-gate";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };
t("既定 off: どの場面も止めない（自動送信の今の動きは変わらない）", gateSceneStops({ sceneKey: "対象外:申込以降" }, {}) === null && gateSceneStops({ sceneKey: null }, {}) === null);
t("申込以降の場面: on で止める", gateSceneStops({ sceneKey: "対象外:申込以降", finalCheckState: "ok" }, { AUTO_GATE_POSTAPPLY_SCENE: "on" }) === "post_apply_scene" && gateSceneStops({ sceneKey: "返信:質問", finalCheckState: "ok" }, { AUTO_GATE_POSTAPPLY_SCENE: "on" }) === null);
const allowEnv = { AUTO_GATE_SCENE_ALLOW: "on", AUTO_GATE_SCENE_ALLOW_LIST: "返信:短い了承・お礼、返信:検討中・一時保留" };
t("場面の許し: 一覧の場面だけ通す・場面が分からない番は止める", gateSceneStops({ sceneKey: "返信:短い了承・お礼" }, allowEnv) === null && gateSceneStops({ sceneKey: "返信:質問" }, allowEnv) === "scene_not_allowed" && gateSceneStops({ sceneKey: null }, allowEnv) === "scene_not_allowed");
t("場面の許し: 一覧が空なら全部止める（迷ったら人に残す）", gateSceneStops({ sceneKey: "返信:短い了承・お礼" }, { AUTO_GATE_SCENE_ALLOW: "on" }) === "scene_not_allowed");
t("最終チェックの証拠を渡さない呼び方: on で止める", gateSceneStops({ sceneKey: "x" }, { AUTO_GATE_REQUIRE_FC_STATE: "on" }) === "final_check_unknown" && gateSceneStops({ sceneKey: "x", finalCheckState: "ok" }, { AUTO_GATE_REQUIRE_FC_STATE: "on" }) === null);
t("段階でも読む（_STAGE=all）", gateSceneStops({ sceneKey: "対象外:申込以降" }, { AUTO_GATE_POSTAPPLY_SCENE_STAGE: "all" }) === "post_apply_scene");
// 影の関所: 見張りの写しは passes に改名して持つ（本物は passes_completed）
t("影: 写しの passes（3パス）で完走と読む", watchFinalCheckState({ ok: true, passes: ["rule_check", "anomaly_scan", "context_check"] }) === "ok" && watchFinalCheckState({ ok: true, passes: ["rule_check"] }) === "incomplete" && watchFinalCheckState(null) === "missing");
t("影: 本物の形（passes_completed）もそのまま", watchFinalCheckState({ passes_completed: ["rule_check", "anomaly_scan", "context_check"] }) === "ok");
t("影の版を上げた", SHADOW_GATE_VERSION === "sg-2026-11-27");
const disp = readFileSync(join(__dirname, "..", "..", "api", "cron", "auto-reply-dispatch", "route.ts"), "utf8");
t("配線: 送る経路は 場面の関所が on の時だけ場面のキーを作る（off は null）", disp.includes("sceneKey: stageOn(\"AUTO_GATE_SCENE_ALLOW\", c.id, process.env, gateOverrides)") && disp.includes(": null,"));
// 2026-12-11 作業員D（統括役: 関所3本を段の表で読む・表は all なのに空の表 [] を渡して届いていなかった）
{
  const ALL = [
    { switch_name: "AUTO_GATE_POSTAPPLY_SCENE", stage: "all" }, { switch_name: "AUTO_GATE_SCENE_ALLOW", stage: "all" }, { switch_name: "AUTO_GATE_REQUIRE_FC_STATE", stage: "all" },
  ];
  t("表: all なら env が無くても効く（申込以降の場面）", gateSceneStops({ sceneKey: "対象外:申込以降", finalCheckState: "ok" }, {}, [ALL[0]]) === "post_apply_scene");
  t("表: 場面の許し all・一覧が空 → 全部止める", gateSceneStops({ sceneKey: "返信:短い了承・お礼", finalCheckState: "ok" }, {}, [ALL[1]]) === "scene_not_allowed");
  t("表: 場面の許し all・一覧の場面は通す", gateSceneStops({ sceneKey: "返信:短い了承・お礼", finalCheckState: "ok" }, { AUTO_GATE_SCENE_ALLOW_LIST: "返信:短い了承・お礼" }, [ALL[1]]) === null);
  t("表: 最終チェックの証拠なし all → 止める・証拠ありは通す", gateSceneStops({ sceneKey: "x" }, {}, [ALL[2]]) === "final_check_unknown" && gateSceneStops({ sceneKey: "x", finalCheckState: "ok" }, {}, [ALL[2]]) === null);
  t("表の off は env の =on より強い", gateSceneStops({ sceneKey: "対象外:申込以降" }, { AUTO_GATE_POSTAPPLY_SCENE: "on" }, [{ switch_name: "AUTO_GATE_POSTAPPLY_SCENE", stage: "off" }]) === null);
  t("表を渡さない呼び方は今まで通り env だけ（既定 off）", gateSceneStops({ sceneKey: "対象外:申込以降" }, {}) === null);
  t("表 yuma: YUMA の会話だけ効く", gateSceneStops({ sceneKey: "対象外:申込以降" }, {}, [{ switch_name: "AUTO_GATE_POSTAPPLY_SCENE", stage: "yuma" }], YUMA_CONVERSATION_ID) === "post_apply_scene"
    && gateSceneStops({ sceneKey: "対象外:申込以降" }, {}, [{ switch_name: "AUTO_GATE_POSTAPPLY_SCENE", stage: "yuma" }], "00000000-0000-4000-8000-000000000001") === null);
  const base = { autoSendEnabled: true, lastSender: "customer", replyMode: "auto_reply", suggestedAixAction: null, draft: "かしこまりました！！よろしくお願い致します😊！！", draftHasBlock: false, status: "proposing", hasPendingScheduled: false, finalCheckState: "ok" as const };
  t("canAutoReply: 表を渡すと関所が効く（申込以降の場面）", canAutoReply({ ...base, sceneKey: "対象外:申込以降", gateOverrides: ALL, conversationId: "c1" }).reason === "post_apply_scene");
  t("canAutoReply: 表を渡さなければ今まで通り（関所は止めない）", canAutoReply({ ...base, sceneKey: "対象外:申込以降" }).reason !== "post_apply_scene" && canAutoReply({ ...base, sceneKey: "対象外:申込以降" }).reason !== "scene_not_allowed");
  t("canAutoReply: 切り替えていない会話は表があっても auto_off が先", canAutoReply({ ...base, autoSendEnabled: null, sceneKey: "対象外:申込以降", gateOverrides: ALL }).reason === "auto_off");
  t("影の案（shadow-auto-reply）も表で読む", proposedGateStops({ scene: "対象外:申込以降", finalCheckState: "ok", allowScenes: new Set(["対象外:申込以降"]) }, {}, ALL).join() === "post_apply_scene"
    && proposedGateStops({ scene: "対象外:申込以降", allowScenes: new Set() }, {}).length === 0);
  t("配線: cron は表を1回読んで関所に渡す", disp.includes("const gateOverrides: RolloutOverride[] = await loadRolloutOverrides()") && disp.includes("gateOverrides,") && disp.includes("conversationId: c.id,"));
  const policySrc = readFileSync(join(__dirname, "..", "auto-reply-policy.ts"), "utf8");
  t("配線: 空の表 [] で関所を読む所が残っていない", !/stageOn\("AUTO_GATE_[A-Z_]+", null, [a-z.]+, \[\]\)/.test(disp) && !/stageOn\("AUTO_GATE_[A-Z_]+", null, env, \[\]\)/.test(policySrc));
}
console.log(`auto-gate-scene-stops: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
