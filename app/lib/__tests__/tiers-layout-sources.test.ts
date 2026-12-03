// 2026-12-03 作業員A: 第二の段の照らしの間取りの出所（検索の記録の intended・送る画像の読み）と、資料の事実の間取りの重複
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { layoutsInText, layoutsFromIntended, layoutsFromImages, pickupTiersReasonFor, tiersIntendedLayoutsOn, tiersImageLayoutsOn } from "../pickup-tiers-reason";
import { propertyFactsLines } from "../property-facts-line";
import type { ConditionTiers } from "../condition-tiers";
import type { CandidateFacts } from "../candidate-facts";

let ok = 0, ng = 0;
async function t(name: string, f: () => unknown | Promise<unknown>) { try { const r = await f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } }
const T = { v: 1, parts: [], unsure: [], unread: [], area: null, retry: { minResults: 5 }, source: "form",
  tiers: [{ rank: 1, floor_plans: ["1DK"], room_jo_min: null, floor_area_min: null, rent_max: null, changed: [], line: "" }, { rank: 2, floor_plans: ["1K"], room_jo_min: 5, floor_area_min: null, rent_max: null, changed: ["floor_plan"], line: "" }] } as unknown as ConditionTiers;
const sb = {} as never;

(async () => {
  await t("字から間取り", () => JSON.stringify(layoutsInText("１ＤＫ・1k / ワンルーム")) === JSON.stringify(["1DK", "1K", "1R"]));
  await t("intended: filled の無い回だけ・floor_plan の字と段の間取り", () => {
    const r = layoutsFromIntended([
      { filled: null, intended: { floor_plan: "1DK・1K" } },
      { filled: { form: { layouts: ["2LDK"] } }, intended: { floor_plan: "3LDK" } },
      { filled: null, intended: { condition_tiers: { tiers: [{ floor_plans: ["1K"] }] } } },
    ]);
    return r.includes("1DK") && r.includes("1K") && !r.includes("3LDK");
  });
  await t("画像: 読めた分の間取り・遅い読みは上限で切る", async () => {
    const read = async (u: string) => u === "slow" ? new Promise<null>((res) => setTimeout(() => res(null), 500)) : { items: [{ floorPlan: u === "a" ? "1K" : "1DK" }] };
    const r = await layoutsFromImages(["a", "b", "slow"], read, 100);
    return r.includes("1K") && r.includes("1DK");
  });
  await t("既定 off", () => !tiersIntendedLayoutsOn({}) && !tiersImageLayoutsOn({}));
  await t("off: 間取りが空なら第二の段は使わない（今まで通り）", async () => {
    delete process.env.AIX_TIERS_INTENDED_LAYOUTS; delete process.env.AIX_TIERS_IMAGE_LAYOUTS;
    const r = await pickupTiersReasonFor(sb, { action: "property_send", customerId: "c", layouts: [], imageUrls: ["a"] }, { load: async () => T, lineOf: () => "x", audits: async () => [{ filled: null, intended: { floor_plan: "1K" } }], readImage: async () => ({ items: [{ floorPlan: "1K" }] }) });
    return !r.used;
  });
  await t("on: intended の 1K で第二の段を使った・記録に出所の間取り", async () => {
    process.env.AIX_TIERS_INTENDED_LAYOUTS = "on";
    const snap: Record<string, unknown> = {};
    const r = await pickupTiersReasonFor(sb, { action: "property_send", customerId: "c", layouts: [], snap }, { load: async () => T, lineOf: () => "x", audits: async () => [{ filled: null, intended: { floor_plan: "1DK・1K" } }] });
    delete process.env.AIX_TIERS_INTENDED_LAYOUTS;
    return r.used && JSON.stringify(snap.condition_tiers_layouts_extra).includes("1K");
  });
  await t("on: 画像の読みの 1K で第二の段を使った", async () => {
    process.env.AIX_TIERS_IMAGE_LAYOUTS = "on";
    const r = await pickupTiersReasonFor(sb, { action: "property_send", customerId: "c", layouts: [], imageUrls: ["u1"] }, { load: async () => T, lineOf: () => "x", readImage: async () => ({ items: [{ floorPlan: "1K" }] }), budgetMs: 200 });
    delete process.env.AIX_TIERS_IMAGE_LAYOUTS;
    return r.used;
  });
  await t("on: 段が1つなら読まない（無駄に読まない）", async () => {
    process.env.AIX_TIERS_IMAGE_LAYOUTS = "on";
    let n = 0;
    await pickupTiersReasonFor(sb, { action: "property_send", customerId: "c", layouts: [], imageUrls: ["u1"] }, { load: async () => ({ ...T, tiers: [T.tiers[0]] }) as ConditionTiers, lineOf: () => "x", readImage: async () => { n++; return null; } });
    delete process.env.AIX_TIERS_IMAGE_LAYOUTS;
    return n === 0;
  });
  await t("資料の事実: 広さの言い方に間取りが入る時は間取りを重ねない", () => { const l = propertyFactsLines({ floor_plan: "2DK", area_sqm: 40 } as CandidateFacts); return (l.match(/2DK/g) ?? []).length === 1 && l.includes("40㎡の2DK"); });
  await t("資料の事実: 広さが無ければ間取りだけ出す", () => propertyFactsLines({ floor_plan: "1K" } as CandidateFacts).includes("1K"));
  const route = readFileSync(join(__dirname, "..", "..", "api", "aix", "action", "route.ts"), "utf8");
  await t("配線: route が送る画像を渡す", () => route.includes("imageUrls: Array.isArray(image_urls)"));
  console.log(`tiers-layout-sources: ${ok} OK / ${ng} NG`);
  if (ng) process.exit(1);
})();
