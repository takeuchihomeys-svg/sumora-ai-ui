// npx tsx app/lib/__tests__/aix-tiers-check-hearing.test.ts
// 2026-12-05 作業員A: 物件確認した の持ち込み物件の段（AIX_CHECK_TIERS）・条件ヒアリングのもう聞いた項目（AIX_HEARING_KNOWN_TIERS）・どちらも既定 off
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkTiersNote, pickSentFacts, checkTiersOn } from "../recommend-rooms-jo";
import { hearingKnownLine, hearingKnownNote, knownItemsOf, hearingKnownTiersOn } from "../hearing-known-tiers";
import type { ConditionTiers } from "../condition-tiers";

let ok = 0, ng = 0;
async function t(name: string, f: () => unknown | Promise<unknown>) { try { if ((await f()) === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } }
const TIERS = { v: 1, parts: [
  { item: "area", strength: "first", text: "梅田", why: "" }, { item: "rent", strength: "must", text: "9万まで", why: "" },
  { item: "floor_plan", strength: "first", text: "1LDK", why: "" }, { item: "building_age", strength: "unsure", text: "築浅", why: "" },
], tiers: [
  { rank: 1, floor_plans: ["1LDK"], room_jo_min: null, floor_area_min: null, rent_max: 90000, changed: [] },
  { rank: 2, floor_plans: ["1DK"], room_jo_min: null, floor_area_min: null, rent_max: 90000, changed: ["floor_plan"] },
], area: null, renovated_first: false, relax: [], reference: [], retry: { minResults: 5 }, unsure: [], unread: [], source: "form" } as unknown as ConditionTiers;
const db = {} as never;
const SENT = [{ property_name: "グランドメゾン梅田 301", facts: { floor_plan: "1DK", area_sqm: 30.1 } }, { property_name: "別の物件", facts: { floor_plan: "2LDK" } }];

(async () => {
  await t("既定 off", () => !checkTiersOn({}) && !hearingKnownTiersOn({}) && checkTiersOn({ AIX_CHECK_TIERS: "on" }) && hearingKnownTiersOn({ AIX_HEARING_KNOWN_TIERS: "on" }));
  await t("物件名の頭で送った画像の読みを選ぶ", () => { const f = pickSentFacts(SENT, "グランドメゾン梅田"); return f?.plan === "1DK" && f.sqm === 30.1 && pickSentFacts(SENT, "無い物件") === null && pickSentFacts(SENT, "x") === null; });
  const cdeps = { loadTiers: async () => TIERS, loadSent: async () => SENT, env: { AIX_CHECK_TIERS: "on" } };
  await t("持ち込み物件: 第二の段に合う・数字なし・物件は2件まで", async () => { const l = await checkTiersNote(db, "conv", "pc", ["グランドメゾン梅田 301", "別の物件", "三つ目"], cdeps); return l.includes("グランドメゾン梅田 301: 第二の段に合う") && l.includes("別の物件:") && !l.includes("三つ目") && !/\d+(?:帖|㎡)/.test(l); });
  await t("持ち込み物件: off・会話やお客様が無い・名前が無いは空", async () =>
    (await checkTiersNote(db, "conv", "pc", ["グランドメゾン梅田"], { ...cdeps, env: {} })) === "" && (await checkTiersNote(db, null, "pc", ["グランドメゾン梅田"], cdeps)) === "" && (await checkTiersNote(db, "conv", "pc", [], cdeps)) === "");
  await t("ヒアリング: 要確認でない項目の名前だけ（値は書かない・決まった順）", () => { const l = hearingKnownLine(TIERS); return knownItemsOf(TIERS).join() === "area,rent,floor_plan" && l.includes("エリア・家賃・間取り") && !l.includes("梅田") && !l.includes("9万") && !l.includes("築年数"); });
  await t("ヒアリング: off・お客様が無い・段が無いは空", async () => (await hearingKnownNote(db, "pc", { loadTiers: async () => TIERS, env: {} })) === "" && (await hearingKnownNote(db, null, { loadTiers: async () => TIERS, env: { AIX_HEARING_KNOWN_TIERS: "on" } })) === "" && hearingKnownLine(null) === "");
  const route = readFileSync(join(__dirname, "..", "..", "api", "aix", "action", "route.ts"), "utf8");
  await t("配線: 物件確認した の適応の材料・ヒアリングの導入文2か所", () => route.includes(".checkTiersNote(supabase, conversationId ? String(conversationId) : null, resolvedPCID ? String(resolvedPCID) : null, property_names, await (await import(\"@/app/lib/recommend-rooms-jo\")).examTiersDeps(body, conversationId))") && (route.match(/hearingKnownNote\(supabase, resolvedPCID \? String\(resolvedPCID\) : null\)/g) ?? []).length === 2);
  console.log(`aix-tiers-check-hearing: ${ok} OK / ${ng} NG`);
  if (ng) process.exit(1);
})();
