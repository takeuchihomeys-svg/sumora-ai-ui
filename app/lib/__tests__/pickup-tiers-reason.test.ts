// 2026-12-02 作業員A: AIX【物件ピックアップした】の2通目に条件の段を理由の材料として渡す（pickup-tiers-reason）の純関数の試験
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tierTwoUsed, tiersReasonGuidance, tiersReasonNote, secondPlanLabel, pickupTiersReasonFor } from "../pickup-tiers-reason";
import { buildConditionTiers, conditionTiersLine, type ConditionTiers } from "../condition-tiers";

let ok = 0, ng = 0;
async function t(name: string, f: () => unknown | Promise<unknown>) {
  try { const r = await f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); }
}
const fake = (first: string[], second: string[], jo: number | null = 5): ConditionTiers => ({
  v: 1, parts: [], unsure: [], unread: [], area: null, retry: { minResults: 5 }, source: "form",
  tiers: [
    { rank: 1, floor_plans: first, room_jo_min: null, floor_area_min: null, rent_max: null, changed: [], line: `第一: ${first.join("・")}` },
    { rank: 2, floor_plans: second, room_jo_min: jo, floor_area_min: null, rent_max: null, changed: ["floor_plan"], line: `第二: ${second.join("・")}` },
  ],
} as unknown as ConditionTiers);
const sb = {} as never;

(async () => {
  const T = fake(["1DK"], ["1DK", "1K"]);
  await t("第二だけの間取り（1K）を送る時は使った", () => { const u = tierTwoUsed(T, ["1DK", "1K"]); return !!u && u.usedPlans.join() === "1K" && u.firstPlans.join() === "1DK"; });
  await t("第一だけで送る時は使っていない（少なかったと書かせない）", () => tierTwoUsed(T, ["1DK", "1DK"]) === null);
  await t("段が1つだけは null", () => tierTwoUsed({ ...T, tiers: [T.tiers[0]] } as ConditionTiers, ["1K"]) === null);
  await t("段なしは null", () => tierTwoUsed(null, ["1K"]) === null);
  await t("全角・小文字の間取りもそろえる", () => !!tierTwoUsed(T, ["１ｋ"]));
  await t("第二の言い方に洋室の帖", () => secondPlanLabel(tierTwoUsed(T, ["1K"])!) === "1K（洋室5帖以上）");
  await t("理由の1行は竹内さんの実送信の形（のみですと…少なく…併せて）と②は検索した条件のまま", () => {
    const g = tiersReasonGuidance(tierTwoUsed(T, ["1K"]));
    return g.includes("1DKのお部屋のみですと、物件数が少なく選択の幅が狭くなりますので、1K（洋室5帖以上）のお部屋も併せてお送りさせて頂きました！！") && g.includes("【今回実際に検索した条件】のまま");
  });
  await t("使っていなければ理由も事実の行も空", () => tiersReasonGuidance(null) === "" && tiersReasonNote(null, "条件の段 第一: 1DK") === "");
  await t("事実の行は段の1行つき", () => tiersReasonNote(tierTwoUsed(T, ["1K"]), "条件の段 第一: 1DK／第二: 1K").includes("条件の段 第一: 1DK／第二: 1K"));
  await t("本物の段（列から 1LDK が理想・1K でも可）でも使ったと分かる", () => {
    const real = buildConditionTiers({ columns: { floor_plan: "1LDKが理想、1Kでも可" } });
    const u = tierTwoUsed(real, ["1K"]);
    return !!u && u.usedPlans.includes("1K");
  });

  await t("物件ピックアップした以外は読まない", async () => { let n = 0; const r = await pickupTiersReasonFor(sb, { action: "property_recommendation", customerId: "c", layouts: ["1K"] }, { load: async () => { n++; return T; } }); return n === 0 && !r.used; });
  await t("お客様の行が無ければ読まない", async () => { let n = 0; const r = await pickupTiersReasonFor(sb, { action: "property_send", customerId: null, layouts: ["1K"] }, { load: async () => { n++; return T; } }); return n === 0 && !r.used; });
  await t("第二を使った時は理由・事実・記録", async () => {
    const snap: Record<string, unknown> = {};
    const r = await pickupTiersReasonFor(sb, { action: "property_send", customerId: "c", layouts: ["1K", "1DK"], snap }, { load: async () => T, lineOf: () => "条件の段 第一: 1DK／第二: 1K" });
    return r.used && r.guidance.includes("併せて") && r.note.includes("条件の段") && (snap.condition_tiers_reason as { used: boolean }).used === true;
  });
  await t("段が null（スイッチ off）は空・記録なし", async () => {
    const snap: Record<string, unknown> = {};
    const r = await pickupTiersReasonFor(sb, { action: "property_send", customerId: "c", layouts: ["1K"], snap }, { load: async () => null });
    return !r.used && r.guidance === "" && r.note === "" && !("condition_tiers_reason" in snap);
  });
  await t("読みの失敗は空で続ける", async () => { const r = await pickupTiersReasonFor(sb, { action: "property_send", customerId: "c", layouts: ["1K"] }, { load: async () => { throw new Error("db"); } }); return !r.used && r.note === ""; });
  await t("スイッチ off（既定）では本物の読みは DB に触らず空", async () => {
    delete process.env.PROPERTY_CONDITION_TIERS;
    const r = await pickupTiersReasonFor({ from: () => { throw new Error("触った"); } } as never, { action: "property_send", customerId: "c", layouts: ["1K"] });
    return !r.used && r.note === "";
  });
  await t("conditionTiersLine は段の1行を作れる（入口の確かめ）", () => conditionTiersLine(buildConditionTiers({ columns: { floor_plan: "1LDKが理想、1Kでも可" } })).startsWith("条件の段"));

  // 配線: route は②の条件（検索した条件）の後に段の事実を足し、広げた条件の③に理由の1行を足す
  const route = readFileSync(join(__dirname, "..", "..", "api", "aix", "action", "route.ts"), "utf8");
  await t("配線: 段の理由は検索した条件の後・③の1行・送った記録", () =>
    route.includes("searchedConditionsNote, tiersReason.note,") && route.includes("tiersReason.guidance].filter(Boolean)") && route.includes("snap: conditionsSnapshot") && route.includes("searchedLayoutsForTiers = searched?.layouts ?? [];"));

  console.log(`pickup-tiers-reason: ${ok} OK / ${ng} NG`);
  if (ng) process.exit(1);
})();
