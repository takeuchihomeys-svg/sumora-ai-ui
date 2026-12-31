// 2026-12-02 作業員A: AIX【物件ピックアップした】の2通目に条件の段を理由の材料として渡す（pickup-tiers-reason）の純関数の試験
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tierTwoUsed, tiersReasonGuidance, tiersReasonNote, secondPlanLabel, stripSizeNumbers, pickupTiersReasonFor, condWordsNote, areaAnchorNote, pickupCondWordsOn, pickupAreaAnchorOn } from "../pickup-tiers-reason";
import { buildConditionTiers, conditionTiersLine, type ConditionTiers } from "../condition-tiers";
import { areaExtraNote, tierFitSummary, pickupAreaExtraReasonOn, aixTierFitLineOn } from "../pickup-tiers-reason";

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
  await t("第二の言い方は間取りの字だけ（広さの数字は材料に出さない・C の測り 37c9da0a）", () => secondPlanLabel(tierTwoUsed(T, ["1K"])!) === "1K");
  await t("事実の行にも広さの数字が出ない", () => { const n = tiersReasonNote(tierTwoUsed(T, ["1K"]), "条件の段 第一: 1DK／第二: 1K・洋室5帖以上"); return n.includes("第二: 1K") && !/\d+\s*(?:帖|畳|㎡)/.test(n); });
  await t("広さの数字を落とす: 洋室N帖以上・N畳・N㎡", () => stripSizeNumbers("条件の段 第一: 1DK／第二: 1K・洋室5帖以上・〜6.3万") === "条件の段 第一: 1DK／第二: 1K・〜6.3万" && stripSizeNumbers("1K（洋室8畳以上）") === "1K" && stripSizeNumbers("25㎡以上") === "");
  await t("理由の1行は事実だけ（第一・第二の間取り）・言い回しの手本はコードに無い（提案タブ）・②は検索した条件のまま", () => {
    const g = tiersReasonGuidance(tierTwoUsed(T, ["1K"]));
    return g.includes("第一の段（1DK）") && g.includes("第二の段（1K）") && g.includes("広さの条件があるが、送る部屋が合うかは確かめていない") && !/\d+\s*(?:帖|畳|㎡)/.test(g) && !g.includes("頂きました") && !g.includes("のみですと") && g.includes("【今回実際に検索した条件】のまま");
  });
  // 2026-12-02 夕: お客様の元の字・エリアの基準（事実の1行）
  const form = buildConditionTiers({ form: { area: "京橋に行きやすい所、東淀川なども", floor_plan: "1DK、1Kでも可", rent: "6万前半" }, env: { PROPERTY_CONDITION_TIERS: "on" } });
  await t("元の字: フォームの段は項目と字（強さつき）", () => { const w = condWordsNote(form); return w.startsWith("【お客様の元の字") && w.includes("家賃「6万前半」") && w.includes("エリア「京橋に行きやすい所、東淀川なども」"); });
  await t("元の字: 同じ字は1回だけ", () => (condWordsNote(form).match(/エリア「/g) ?? []).length === 1);
  await t("元の字: 列から作った段は出さない（今の材料と同じ）", () => condWordsNote(buildConditionTiers({ columns: { floor_plan: "1DK" } })) === "");
  await t("元の字: 段なしは空", () => condWordsNote(null) === "");
  await t("エリアの基準: 基準の駅・分と足した場所（駅の数は落とす）", () => { const a = areaAnchorNote(form); return a.includes("お客様の言い方「京橋に行きやすい所、東淀川なども」") && a.includes("京橋") && !/\d+駅｜|\d+駅$/.test(a) && a.includes("足した場所: ") && a.includes("東淀川区"); });
  await t("エリアの基準: 基準が読めない時は空", () => areaAnchorNote(buildConditionTiers({ columns: { floor_plan: "1DK" } })) === "" && areaAnchorNote(null) === "");
  await t("スイッチ: 2つとも既定 off で、on で渡す", async () => {
    const dep = { load: async () => form, lineOf: () => "" };
    delete process.env.AIX_PICKUP_COND_WORDS; delete process.env.AIX_PICKUP_AREA_ANCHOR;
    const off = await pickupTiersReasonFor(sb, { action: "property_send", customerId: "c", layouts: [] }, dep);
    process.env.AIX_PICKUP_COND_WORDS = "on"; process.env.AIX_PICKUP_AREA_ANCHOR = "on";
    const on = await pickupTiersReasonFor(sb, { action: "property_send", customerId: "c", layouts: [] }, dep);
    delete process.env.AIX_PICKUP_COND_WORDS; delete process.env.AIX_PICKUP_AREA_ANCHOR;
    return !pickupCondWordsOn({}) && !pickupAreaAnchorOn({}) && off.words === "" && off.anchor === "" && on.words.includes("元の字") && on.anchor.includes("エリアの基準");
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
    return r.used && r.guidance.includes("併せて送る") && r.note.includes("条件の段") && (snap.condition_tiers_reason as { used: boolean }).used === true;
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
    route.includes("searchedConditionsNote, tiersReason.note, tiersReason.words, tiersReason.anchor,") && route.includes("tiersReason.guidance].filter(Boolean)") && route.includes("snap: conditionsSnapshot") && route.includes("searchedLayoutsForTiers = searched?.layouts ?? [];"));

  // 2026-12-02 夜: 足した場所の物件（3）・段に合う件数（5）
  const formX = buildConditionTiers({ form: { area: "京橋に行きやすい所、東淀川なども", floor_plan: "1DK、1Kでも可", rent: "6万前半" }, env: { PROPERTY_CONDITION_TIERS: "on" } });
  await t("足した場所: 送る物件の区が足した場所に入れば件数", () => { const n = areaExtraNote(formX, ["大阪市東淀川区", "東淀川区", "大阪市城東区", null]); return n.includes("東淀川区 2件") && n.includes("お客様の言い方「京橋に行きやすい所、東淀川なども」"); });
  await t("足した場所: 入っていなければ空・足した場所が無ければ空", () => areaExtraNote(formX, ["大阪市城東区"]) === "" && areaExtraNote(buildConditionTiers({ form: { area: "難波周辺" } }), ["大阪市浪速区"]) === "");
  await t("段の件数: 第一・第二に合う件数（2段の時だけ）", () => { const f = tierFitSummary(T, ["1DK", "1K", "1K", null]); return f.includes("第一の段に合う 1件") && f.includes("第二の段に合う 2件") && f.includes("帖数は確認 2件"); });
  await t("段の件数: 段が1つなら空", () => tierFitSummary({ ...T, tiers: [T.tiers[0]] } as ConditionTiers, ["1DK"]) === "");
  await t("段の件数: どの段にも合わない物も数える", () => tierFitSummary(T, ["2LDK"]).includes("どの段の間取り・広さにも合わない 1件"));
  await t("スイッチ: 2つとも既定 off で、on で渡す", async () => {
    const dep = { load: async () => formX, lineOf: () => "" };
    const o = { action: "property_send", customerId: "c", layouts: ["1K"], wards: ["大阪市東淀川区"], sentLayouts: ["1K"] };
    const off = await pickupTiersReasonFor(sb, o, dep);
    process.env.AIX_PICKUP_AREA_EXTRA_REASON = "on"; process.env.AIX_TIER_FIT_LINE = "on";
    const on = await pickupTiersReasonFor(sb, o, dep);
    delete process.env.AIX_PICKUP_AREA_EXTRA_REASON; delete process.env.AIX_TIER_FIT_LINE;
    return !pickupAreaExtraReasonOn({}) && !aixTierFitLineOn({}) && off.extra === "" && off.fit === "" && on.extra.includes("東淀川区") && on.fit.includes("条件の段");
  });
  await t("配線: route は区と送る間取りを渡し、2行を検索した条件の後に足す", () => route.includes("wards: pickupWards, sentLayouts: pickupFacts.map((f) => f.layout)") && route.includes("tiersReason.anchor, tiersReason.extra, tiersReason.fit,"));

  console.log(`pickup-tiers-reason: ${ok} OK / ${ng} NG`);
  if (ng) process.exit(1);
})();
