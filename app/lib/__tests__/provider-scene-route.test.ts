// 2026-11-30 作業員L（#670 ① 場面ごとの切り替えの表を本番の振り分けに・既定 off）
// 実行: npx tsx app/lib/__tests__/provider-scene-route.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sceneRouteOf, sceneHeaderOk, sceneRouteToOpenAI, PROVIDER_SCENE_TABLE } from "../provider-scene-route";
import { stageOf } from "../rollout";

(async () => {
  assert.equal(sceneRouteOf("brain_full"), "brain");
  assert.equal(sceneRouteOf("brain_fresh"), "brain");
  assert.equal(sceneRouteOf("reply_generate"), "writer");
  assert.equal(sceneRouteOf("reply_generate_claude"), null);
  assert.equal(sceneRouteOf("aix_template"), null);
  assert.ok(sceneHeaderOk("conditions") && !sceneHeaderOk("条件") && !sceneHeaderOk("") && !sceneHeaderOk("A b"));

  // 表と場面の行の両方が on の時だけ
  const onSet = (names: string[]) => async (n: string) => names.includes(n);
  assert.equal(await sceneRouteToOpenAI("brain_fresh", "question", "c1", onSet([])), null, "表が off");
  assert.equal(await sceneRouteToOpenAI("brain_fresh", "question", "c1", onSet([PROVIDER_SCENE_TABLE])), null, "場面の行が off");
  assert.deepEqual(await sceneRouteToOpenAI("brain_fresh", "question", "c1", onSet([PROVIDER_SCENE_TABLE, "PROVIDER_SCENE:brain:question"])), { route: "brain", name: "PROVIDER_SCENE:brain:question" });
  assert.equal(await sceneRouteToOpenAI("reply_generate", "question", "c1", onSet([PROVIDER_SCENE_TABLE, "PROVIDER_SCENE:brain:question"])), null, "書き手は書き手の行");
  assert.equal(await sceneRouteToOpenAI("brain_fresh", "question", null, onSet([PROVIDER_SCENE_TABLE, "PROVIDER_SCENE:brain:question"])), null, "会話の id が無ければ回さない");
  assert.equal(await sceneRouteToOpenAI("aix_template", "question", "c1", onSet([PROVIDER_SCENE_TABLE])), null);

  // 既定 off: env にも表にも無ければ off
  assert.equal(stageOf(PROVIDER_SCENE_TABLE, {}, []).kind, "off");
  assert.equal(stageOf("PROVIDER_SCENE:brain:question", {}, [{ switch_name: "PROVIDER_SCENE:brain:question", stage: "pct:10" }]).kind, "pct");

  // 配線: 予算で回っていない・試験でない番だけ・歯止めより前（歯止めはそのまま通る）
  const alt = readFileSync(join(__dirname, "../llm-alt-provider.ts"), "utf8");
  assert.ok(alt.includes('if (!cfg.testMode && !budgetTarget && headers.get("x-sumora-scene")) {'));
  assert.ok(alt.indexOf('import("./provider-scene-route")') < alt.indexOf("const piiGate = altPiiGateEnabled"), "個人の値の網より前に決める＝網は今まで通り当たる");
  const core = readFileSync(join(__dirname, "../brain-core.ts"), "utf8");
  assert.ok(core.includes('"x-sumora-scene": resolveReplyScene({ customerText: unrepliedTurn.text }).scene'));
  const route = readFileSync(join(__dirname, "../../api/generate-reply/route.ts"), "utf8");
  assert.ok(route.includes('"x-sumora-scene": resolveReplyScene({ customerText: message ?? "" }).scene'));
  console.log("provider-scene-route ok 4");
})().catch((e) => { console.error(e); process.exitCode = 1; });
