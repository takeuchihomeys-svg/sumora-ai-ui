// scripts/lib/feeling-by-scene.ts（#753 気持ちを場面で分ける）
// 実行: npx tsx scripts/lib/__tests__/feeling-by-scene.test.ts
import assert from "node:assert/strict";
import { feelingByScene, sceneOfMeta } from "../feeling-by-scene";
import { foundationOnWait } from "../foundation-table";

assert.equal(sceneOfMeta({ apply_route: { node: "estimate", branch: null } }), "estimate");
assert.equal(sceneOfMeta({ apply_route: { node: "viewed", branch: "screening_concern" } }), "分:screening_concern");
assert.equal(sceneOfMeta({}), "場面なし");

const m = (node: string, what: string | null) => ({ apply_route: { node, branch: null }, ...(what ? { latent_read: { feeling: { what } } } : {}) });
const out = feelingByScene([
  { meta: m("estimate", "初期費用が高くならないか不安"), draft: "初期費用は最大限割引させて頂きます！！" },
  { meta: m("estimate", null), draft: "かしこまりました！！" },
  { meta: m("viewed", "審査に通るか不安"), draft: "お部屋ご案内させて頂きます！！" },
]);
const est = out.find((s) => s.scene === "estimate")!;
assert.equal(est.turns, 2);
assert.equal(est.val.latent_feeling, 1, "値のある番だけ数える");
assert.ok(est.counted.latent_feeling <= est.val.latent_feeling, "数えた番は値のある番以下");
assert.equal(out[0].scene, "estimate", "番の多い場面が先");
assert.equal(out.find((s) => s.scene === "viewed")!.turns, 1);
// 親のスイッチがどれも on でない＝on 待ち（#858 と同じ扱い）
assert.deepEqual(foundationOnWait({ waitOn: ["BRAIN_SEVEN_FIELDS", "TURN_READ"] }, () => false), ["BRAIN_SEVEN_FIELDS", "TURN_READ"]);
assert.deepEqual(foundationOnWait({ waitOn: ["BRAIN_SEVEN_FIELDS", "TURN_READ"] }, (s) => s === "TURN_READ"), [], "どれか1つ on なら on 待ちでない");
assert.deepEqual(foundationOnWait({}, () => false), [], "waitOn の無い行は on 待ちにしない");
console.log("feeling-by-scene: PASS");
