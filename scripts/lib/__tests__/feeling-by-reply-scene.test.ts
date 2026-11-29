// 2026-11-30 作業員L（#505 土台×場面の表・気持ちの物差しを場面ごとに）
// 実行: npx tsx scripts/lib/__tests__/feeling-by-reply-scene.test.ts
import assert from "node:assert/strict";
import { feelingByReplySceneOf, sceneOfMeta } from "../feeling-by-reply-scene";

assert.equal(sceneOfMeta({ conductor_meta: { scene: "cost" } }), "cost");
assert.equal(sceneOfMeta({ check_order_scene: "viewing" }), "viewing");
assert.equal(sceneOfMeta({}), null);
const m = (scene: string | null, what: string | null) => ({ ...(scene ? { conductor_meta: { scene } } : {}), ...(what ? { latent_read: { feeling: { what } } } : {}) });
const out = feelingByReplySceneOf([
  { meta: m("cost", "初期費用が高くないか不安"), draft: "初期費用についてご不安な点…" },
  { meta: m("cost", "審査に通るか不安"), draft: "ありがとうございます" },
  { meta: m(null, "入居日に間に合うか"), draft: "" },
  { meta: m("viewing", null), draft: "" },
]);
const lf = out.filter((x) => x.key === "latent_feeling");
assert.deepEqual(lf.map((x) => [x.scene, x.val]), [["cost", 2], ["(場面なし)", 1]], "値のある番だけ・場面ごと");
assert.ok(lf.every((x) => x.inDraftN <= x.val && x.inDraft <= x.inDraftN && x.writerOk <= x.val));
assert.ok(out.some((x) => x.key === "latent_kind"), "下の種類も数える");
console.log("feeling-by-reply-scene ok 3");
