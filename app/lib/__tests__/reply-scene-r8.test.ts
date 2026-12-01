// app/lib/__tests__/reply-scene-r8.test.ts — 「その他」を減らす場面の網 REPLY_SCENE_R8（#887・w2-conductor の網を今の main の上に作り直した・2026-12-01 作業員A）
import { resolveReplyScene, replySceneR8Mode, replySceneR8Enabled, sceneR8 } from "../reply-scene";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const withEnv = <T,>(v: string | undefined, f: () => T): T => { const o = process.env.REPLY_SCENE_R8; if (v === undefined) delete process.env.REPLY_SCENE_R8; else process.env.REPLY_SCENE_R8 = v; try { return f(); } finally { if (o === undefined) delete process.env.REPLY_SCENE_R8; else process.env.REPLY_SCENE_R8 = o; } };

t("既定 off", replySceneR8Mode({}) === "off" && !replySceneR8Enabled({}, "count") && !replySceneR8Enabled({}, "material"));
t("count は統括の数えだけ", replySceneR8Enabled({ REPLY_SCENE_R8: "count" }, "count") && !replySceneR8Enabled({ REPLY_SCENE_R8: "count" }, "material"));
t("on は両方", replySceneR8Enabled({ REPLY_SCENE_R8: "on" }, "material") && replySceneR8Enabled({ REPLY_SCENE_R8: "on" }, "count"));

const cases: Array<[string, string]> = [
  ["ここ行きたいです！", "viewing"], ["29日大丈夫です", "viewing"], ["パスでお願いします", "conditions"], ["もう少し送ってもらえたら", "conditions"],
  ["前の方が好きかも", "conditions"], ["家賃滞納があるんですが", "apply"], ["来年まで見送ろうと思っています", "considering"], ["拝見させて頂きます(ぺこり)", "ack"],
  // 12/01 作り直しで足した（作業員C の効く問題 q107・q008・q010・q439 の形・前の R8 では その他 のまま）
  ["どれもいい感じの物件なんですが実際に見て決めたいです。", "viewing"], ["前の所は不便だったので", "conditions"],
  ["職場が本町なのでアクセスしやすいところがいいです", "conditions"], ["できればカウンターキッチンだと\n嬉しいんです。", "conditions"],
];
for (const [txt, want] of cases) {
  const off = withEnv(undefined, () => resolveReplyScene({ customerText: txt }));
  const onM = withEnv("on", () => resolveReplyScene({ customerText: txt }));
  const cntM = withEnv("count", () => resolveReplyScene({ customerText: txt }));
  const cntC = withEnv("count", () => resolveReplyScene({ customerText: txt, purpose: "count" }));
  // 前の決め方で その他 になる物だけが付け替わる（その他でない物はどのモードでも同じ）
  if (off.scene === "other") {
    t(`R8: ${txt} → ${want}`, onM.scene === want && cntC.scene === want, { off, onM, cntC });
    t(`count の返信の材料は今まで通り: ${txt}`, cntM.scene === off.scene && cntM.evidence === off.evidence, cntM);
  } else t(`その他でない番は変えない: ${txt}`, onM.scene === off.scene && onM.evidence === off.evidence, { off, onM });
}
t("電話の番は付け替えない", withEnv("on", () => resolveReplyScene({ customerText: "電話できますか" })).evidence !== "viewing_r8");
t("空の番は付け替えない", withEnv("on", () => resolveReplyScene({ customerText: "" })).evidence === "empty");
t("網が当たらなければ前のまま", sceneR8("うーん") === null && withEnv("on", () => resolveReplyScene({ customerText: "うーん" })).scene === withEnv(undefined, () => resolveReplyScene({ customerText: "うーん" })).scene);
console.log(`reply-scene-r8: ${pass} 通過 / ${fail} 失敗`);
if (fail) process.exit(1);
