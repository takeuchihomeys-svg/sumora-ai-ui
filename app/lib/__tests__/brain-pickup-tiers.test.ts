// 2026-12-02 作業員A: 物件出しの番のブレインに条件の段の1行を渡す部品（brain-pickup-tiers）の純関数の試験
import assert from "node:assert";
import { brainPickupTiersMaterial, pickupTiersMaterialText } from "../brain-pickup-tiers";
import { buildConditionTiers, conditionTiersLine } from "../condition-tiers";

let ok = 0, ng = 0;
async function t(name: string, f: () => unknown | Promise<unknown>) {
  try { const r = await f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); }
}
const sb = {} as never;

(async () => {
  await t("空の1行は空", () => pickupTiersMaterialText("") === "" && pickupTiersMaterialText("  ") === "");
  await t("1行は見出しつき", () => { const s = pickupTiersMaterialText("条件の段 第一: 1DK"); return s.startsWith("\n【物件出しの条件の段") && s.endsWith("条件の段 第一: 1DK"); });

  await t("お客様の行が無い時は読まない", async () => {
    let called = 0;
    const r = await brainPickupTiersMaterial(sb, null, { floor_plan: "1DK" }, {}, "c", { load: async () => { called++; return null; } });
    return r === "" && called === 0;
  });
  await t("段が null（スイッチ off）は空で印なし", async () => {
    const m: Record<string, number> = {};
    const r = await brainPickupTiersMaterial(sb, "cust", { floor_plan: "1DK" }, m, "c", { load: async () => null });
    return r === "" && !("condition_tiers" in m);
  });
  await t("段があれば1行と印（字数）・id を合わせて読む", async () => {
    const m: Record<string, number> = {};
    let seenId = "";
    const tiers = buildConditionTiers({ columns: { floor_plan: "1DK、1K（洋室5帖以上）でも可", rent_max: 70000 } });
    const r = await brainPickupTiersMaterial(sb, "cust", { floor_plan: "x" }, m, "c", {
      load: async (_s, row) => { seenId = (row as { id: string }).id; return tiers; }, lineOf: conditionTiersLine,
    });
    return seenId === "cust" && r.includes("条件の段") && m.condition_tiers === r.length;
  });
  await t("印は関数の口でも書ける", async () => {
    const got: Array<[string, number]> = [];
    const r = await brainPickupTiersMaterial(sb, "cust", {}, (k, n) => got.push([k, n]), "c", { load: async () => ({}) as never, lineOf: () => "条件の段 第一: 1K" });
    return r.includes("第一: 1K") && got.length === 1 && got[0][0] === "condition_tiers" && got[0][1] > 0;
  });
  await t("読みの失敗は空で続ける", async () => {
    const m: Record<string, number> = {};
    const r = await brainPickupTiersMaterial(sb, "cust", {}, m, "c", { load: async () => { throw new Error("db"); } });
    return r === "" && !("condition_tiers" in m);
  });
  await t("スイッチ off（既定）では本物の読みも空", async () => {
    delete process.env.PROPERTY_CONDITION_TIERS;
    const r = await brainPickupTiersMaterial(sb, "cust", { floor_plan: "1DK" }, {}, "c");
    return r === "";
  });

  console.log(`brain-pickup-tiers: ${ok} OK / ${ng} NG`);
  if (ng) process.exit(1);
})();
