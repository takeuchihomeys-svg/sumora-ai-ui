// ブレインの材料の NG・階の下限（brain-search-cond-extra.ts・2026-12-11 作業員F）。実物の列の値（4e457b81 の NG「4階未満」・floor_min 4）
// 実行: npx tsx app/lib/__tests__/brain-search-cond-extra.test.ts
import { condNgFloorParts, searchCondExtraLines, searchCondExtraMark } from "../brain-search-cond-extra";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, d?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG  " + n + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };
const PC = { ng_points: "4階未満", floor_min: 4 };
t("off: 顧客条件は NG だけ（今と同じ）", JSON.stringify(condNgFloorParts(PC, false)) === JSON.stringify(["NG条件: 4階未満"]));
t("off: 検索条件は足さない", searchCondExtraLines(PC, false) === "");
t("on: 顧客条件に階", JSON.stringify(condNgFloorParts(PC, true)) === JSON.stringify(["NG条件: 4階未満", "階: 4階以上"]), condNgFloorParts(PC, true));
t("on: 検索条件に NG と階", searchCondExtraLines(PC, true) === "\n  NG: 4階未満\n  階: 4階以上", searchCondExtraLines(PC, true));
t("on: 空は未設定", searchCondExtraLines({ ng_points: null, floor_min: null }, true) === "\n  NG: 未設定\n  階: 未設定");
t("on: 1階以上は書かない（条件でない）", JSON.stringify(condNgFloorParts({ floor_min: 1 }, true)) === "[]");
t("NG も階も無ければ空", condNgFloorParts(null, true).length === 0 && searchCondExtraLines(null, true) === "");
t("既定（env なし）は off", searchCondExtraLines(PC) === "" && condNgFloorParts(PC).length === 1);
// 2027-01-02 作業員W2（#2253 の5歩目）: 試験の印は on を除いた条件（値のある番だけ）
t("印: NG と階の値がある番に立つ", JSON.stringify(searchCondExtraMark(PC)) === JSON.stringify({ search_cond_extra: 1 }));
t("印: 階の下限だけでも立つ", searchCondExtraMark({ ng_points: null, floor_min: 3 }).search_cond_extra === 1);
t("印: 値の無い番・1階以上・空白の NG・条件なしには立たない", [{ ng_points: null, floor_min: null }, { floor_min: 1 }, { ng_points: "  " }, null, undefined].every((x) => Object.keys(searchCondExtraMark(x)).length === 0));
console.log(`brain-search-cond-extra: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
