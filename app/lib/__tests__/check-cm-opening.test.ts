// 実行: npx tsx app/lib/__tests__/check-cm-opening.test.ts
// 2026-12-16 作業員W1（統括役の頼み・#827 の試験 e0ac64a9）: 会話を合わせる道の「物件なかった」の冒頭を 25714f9b と同じ順に（AIX_CM_UNAVAIL_NAME_FIRST 既定 off）
//   と、札（AIX_READ_CARD_FIRST）が物件確認した の書き手の材料に入る配線・印は入った所でだけ付くこと
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cmUnavailNameFirstOn, cmUnavailOpening, cmUnavailNeedsBrought } from "../check-cm-opening";

let pass = 0, fail = 0;
function t(name: string, fn: () => void) { try { fn(); pass++; console.log(`  ok  ${name}`); } catch (e) { fail++; console.log(`  NG  ${name}\n      ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`); } }

t("既定 off", () => { assert.equal(cmUnavailNameFirstOn({}), false); assert.equal(cmUnavailNameFirstOn({ AIX_CM_UNAVAIL_NAME_FIRST: "on" }), true); });
t("e0ac64a9 の実物: property_names 1件＋件数1 → 名前（物件1件 にしない）", () => {
  const r = cmUnavailOpening({ propertyNames: ["クリエオーレ本庄"], sentCount: 1, brought: null });
  assert.deepEqual(r, { opening: "お送り頂きましたクリエオーレ本庄につきまして", via: "property_names" });
});
t("property_name（単数）が先", () => assert.equal(cmUnavailOpening({ propertyName: "A棟レジデンス", propertyNames: ["B"], sentCount: 1 })?.via, "property_name"));
t("property_names が2件以上・件数が2以上は画面の名前で決めない", () => {
  assert.equal(cmUnavailOpening({ propertyNames: ["甲マンション", "乙ハイツ"], sentCount: 2 }), null);
  assert.equal(cmUnavailOpening({ propertyNames: ["甲マンション"], sentCount: 3 }), null);
});
t("「物件1」「物件②」は名前にしない", () => { assert.equal(cmUnavailOpening({ propertyNames: ["物件1"], sentCount: 1 }), null); assert.equal(cmUnavailOpening({ propertyName: "物件②" }), null); });
t("台帳: 全部読めて件数が合う時だけ", () => {
  assert.equal(cmUnavailOpening({ sentCount: 2, brought: { names: ["甲マンション", "乙ハイツ"], count: 2 } })?.opening, "お送り頂きました甲マンション・乙ハイツにつきまして");
  assert.equal(cmUnavailOpening({ sentCount: 2, brought: { names: ["甲マンション", null], count: 2 } }), null);
  assert.equal(cmUnavailOpening({ sentCount: 3, brought: { names: ["甲マンション", "乙ハイツ"], count: 2 } }), null);
  assert.equal(cmUnavailOpening({ sentCount: null, brought: { names: [], count: 0 } }), null);
});
t("台帳を読むのは画面の名前で決まらない時だけ", () => { assert.equal(cmUnavailNeedsBrought({ propertyNames: ["クリエオーレ本庄"], sentCount: 1 }), false); assert.equal(cmUnavailNeedsBrought({ propertyNames: [], sentCount: 1 }), true); });

const src = readFileSync("app/api/aix/action/route.ts", "utf8").replace(/\r\n/g, "\n");
const pcr = src.slice(src.indexOf('} else if (action === "property_check_result") {'), src.indexOf('} else if (action === "condition_hearing") {'));
t("配線: 会話を合わせる道の書き手（pcrDynamicSuffix）に札", () => assert.match(pcr, /brainMetaBlockPCR,\n\s*aixCardFirstReach\("pcr_conv"\)/));
t("配線: 物件確認した の adapt 4つ全部に札", () => {
  const calls = [...pcr.matchAll(/adaptMessageToConversation\(([^;]+)\);/g)].map((m) => m[1]);
  assert.equal(calls.length, 4);
  for (const c of calls) assert.match(c, /aixCardFirstReach\("pcr_adapt(?:_base)?"\)/);
});
t("印は材料に入れる所でだけ（brainGuidanceNote には入れない・作った所で付けない）", () => {
  assert.doesNotMatch(src, /lines\.push\(aixReadCardFirst\)/);
  assert.doesNotMatch(src, /if \(aixReadCardFirst\) \{ noteWriterMark\(/);
  assert.match(src, /const aixCardFirstReach = \(where: string\): string => \{\n\s*if \(!aixReadCardFirst\) return "";\n\s*if \(!aixCardFirstMarked\) \{/);
});
t("配線: 会話を合わせる道の物件なかった が名前を先に（スイッチ・印）", () => {
  assert.match(pcr, /const cmNameFirst = cmUnavailNameFirstOn\(\)/);
  assert.match(pcr, /if \(cmNameFirst\) \{\n\s*noteWriterMark\("aix_cm_unavail_name_first"\);\n\s*cmBase = cmBuild\(cmNameFirst\.opening\);\n\s*\} else if \(cmSentCount !== null\) \{/);
});
t("brain-core に行を足さない", () => assert.doesNotMatch(readFileSync("app/lib/brain-core.ts", "utf8"), /AIX_CM_UNAVAIL_NAME_FIRST|aixCardFirstReach/));

console.log(`\ncheck-cm-opening: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
