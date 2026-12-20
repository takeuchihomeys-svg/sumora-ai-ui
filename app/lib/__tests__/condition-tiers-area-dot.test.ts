// 2026-12-10 作業員L2（台帳 #1079）: エリアの節の頭・尻の「・」の切れ端を落とす（CONDITION_TIERS_AREA_DOT_TRIM・既定 off）
// 実行: npx tsx app/lib/__tests__/condition-tiers-area-dot.test.ts（文は実物の形を言い換えた物）
import assert from "node:assert/strict";
import { readArea, areaClausesDotTrim, areaDotTrimOn } from "../condition-tiers";

const on = { CONDITION_TIERS_AREA_DOT_TRIM: "on", CONDITION_TIERS_AREA_EXAMPLES: "on" };
const off = { CONDITION_TIERS_AREA_DOT_TRIM: "off", CONDITION_TIERS_AREA_EXAMPLES: "on" };
const areaTexts = (t: string, env: Record<string, string>) => readArea(t, env).parts.filter((p) => p.item === "area").map((p) => p.text);

assert.equal(areaDotTrimOn({}), false);
assert.equal(areaDotTrimOn({ CONDITION_TIERS_AREA_DOT_TRIM: "on" }), true);
assert.deepEqual(areaClausesDotTrim(["・中央区・浪速区", "西区・", "・", "北区"]), ["中央区・浪速区", "西区", "北区"]);

// 括弧の後の残りが「・」で始まる（0a4086ed の形）
const t1 = "北区・福島区・中央区（本町通りまで）・西区の出来るだけ本町に近い方・梅田・本町";
assert.ok(areaTexts(t1, off).some((x) => x.startsWith("・")));
assert.ok(!areaTexts(t1, on).some((x) => x.startsWith("・")));
// 頭の「・」（587503e4 の形）
assert.deepEqual(areaTexts("・中央区・浪速区・西区", on).filter((x) => x.includes("中央区")).some((x) => x.startsWith("・")), false);
// 並びは1つの節のまま（分けない）
assert.ok(areaTexts("北区・福島区", on).includes("北区・福島区") || JSON.stringify(areaTexts("北区・福島区", on)) === JSON.stringify(areaTexts("北区・福島区", off)));
// 「・」の切れ端の無い列は off と同じ
for (const t of ["大正区・西区・浪速区", "難波周辺", "梅田から電車で20分"]) assert.deepEqual(areaTexts(t, on), areaTexts(t, off));
console.log("condition-tiers-area-dot OK");
