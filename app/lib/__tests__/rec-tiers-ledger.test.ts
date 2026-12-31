// npx tsx app/lib/__tests__/rec-tiers-ledger.test.ts
// 2026-12-05 作業員A（AIX_REC_TIERS_FROM_LEDGER 既定 off）: 売上サポの行が無い物件オススメに、台帳の間取り・㎡を条件の段に照らした1行
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { recTiersFromLedgerNote, ledgerFitFacts, recTiersFromLedgerOn, examTiersDeps, recTiersMultiNote, recTiersMultiLine, ledgerItemsFitFacts, recTiersMultiOn } from "../recommend-rooms-jo";
import type { ConditionTiers } from "../condition-tiers";

let ok = 0, ng = 0;
async function t(name: string, f: () => unknown | Promise<unknown>) { try { if ((await f()) === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } }
const ON = { AIX_REC_TIERS_FROM_LEDGER: "on" };
const TIERS = { v: 1, parts: [], tiers: [
  { rank: 1, floor_plans: ["1LDK"], room_jo_min: null, floor_area_min: null, rent_max: 90000, changed: [] },
  { rank: 2, floor_plans: ["1DK"], room_jo_min: null, floor_area_min: null, rent_max: 90000, changed: ["floor_plan"] },
], area: null, renovated_first: false, relax: [], reference: [], retry: { minResults: 5 }, unsure: [], unread: [], source: "form" } as unknown as ConditionTiers;
const LED = (plan: string, sqm = 30.5) => ({ items: [{ floorPlan: plan, areaSqm: sqm }], facts: { areaSqm: sqm } });
const deps = { loadTiers: async () => TIERS, env: ON };
const db = {} as never;

(async () => {
  await t("既定 off", () => !recTiersFromLedgerOn({}) && recTiersFromLedgerOn(ON));
  await t("台帳の物件が1件の時だけ間取り・㎡を取る", () => { const a = ledgerFitFacts(LED("1DK")); return a?.plan === "1DK" && a.sqm === 30.5 && ledgerFitFacts({ items: [{}, {}] }) === null && ledgerFitFacts(null) === null; });
  await t("第二の段の間取りの部屋は「第二の段に合う」（数字は書かない）", async () => { const l = await recTiersFromLedgerNote(db, "pc", LED("1DK"), false, deps); return l.includes("第二の段に合う") && !/\d/.test(l.replace(/【[^】]*】/, "")); });
  await t("第一の段の間取りは「第一の段に合う」", async () => (await recTiersFromLedgerNote(db, "pc", LED("1LDK"), false, deps)).includes("第一の段に合う"));
  await t("off・売上サポの行がある・お客様が無い・台帳がまだの時は空", async () =>
    (await recTiersFromLedgerNote(db, "pc", LED("1DK"), false, { ...deps, env: {} })) === "" &&
    (await recTiersFromLedgerNote(db, "pc", LED("1DK"), true, deps)) === "" &&
    (await recTiersFromLedgerNote(db, null, LED("1DK"), false, deps)) === "" &&
    (await recTiersFromLedgerNote(db, "pc", null, false, deps)) === "");
  await t("読みが失敗しても空で続ける", async () => (await recTiersFromLedgerNote(db, "pc", LED("1DK"), false, { loadTiers: async () => { throw new Error("x"); }, env: ON })) === "");
  await t("試験の写し: テスト専用の会話＋テストの時だけ写しの段・送った画像の読みを渡す・本番（production）・テスト専用でない会話は渡さない", async () => {
    const body = { testSnapshot: { conditionTiers: TIERS, sentImages: [{ property_name: "X", facts: { floor_plan: "1DK" } }] } };
    const pe = process.env as Record<string, string | undefined>; const prevNode = pe.NODE_ENV; pe.NODE_ENV = "production";
    const off = await examTiersDeps(body, "40f0db25-5fa9-4b96-bc19-3e1e5aba20c2");
    if (prevNode === undefined) delete pe.NODE_ENV; else pe.NODE_ENV = prevNode;
    const on = await examTiersDeps(body, "40f0db25-5fa9-4b96-bc19-3e1e5aba20c2");
    const notTest = await examTiersDeps(body, "00000000-0000-0000-0000-000000000000");
    return !off && !!on?.loadTiers && (await on.loadTiers(db, "x")) === TIERS && !!on.loadSent && (await on.loadSent("c"))[0].property_name === "X" && !notTest;
  });
  // 2026-12-05 案2（AIX_REC_TIERS_MULTI）: 資料が複数の物件（30日の実物: 同じ建物の4部屋 1K・1DK×3）
  const MULTI = { items: [{ propertyName: "ガレリアX", roomNumber: "103", floorPlan: "1K", areaSqm: 28.38 }, { propertyName: "ガレリアX", roomNumber: "102", floorPlan: "1DK", areaSqm: 28.38 }, { propertyName: "", floorPlan: "1LDK" }] };
  await t("複数件: 既定 off・物件ごとに段を並べる（名前の無い物は外す・数字なし）", async () => {
    const l = await recTiersMultiNote(db, "pc", MULTI, false, { loadTiers: async () => TIERS, env: { AIX_REC_TIERS_MULTI: "on" } });
    return !recTiersMultiOn({}) && l.includes("ガレリアX 103: ") && l.includes("ガレリアX 102: 第二の段に合う") && ledgerItemsFitFacts(MULTI).length === 2 && !/\d+(?:帖|㎡)/.test(l);
  });
  await t("複数件: 1件だけ・off・行がある時は出さない（1件は今の照らしの道）", async () =>
    recTiersMultiLine(TIERS, ledgerItemsFitFacts({ items: [MULTI.items[0]] })) === "" &&
    (await recTiersMultiNote(db, "pc", MULTI, false, { loadTiers: async () => TIERS, env: {} })) === "" &&
    (await recTiersMultiNote(db, "pc", MULTI, true, { loadTiers: async () => TIERS, env: { AIX_REC_TIERS_MULTI: "on" } })) === "");
  const route = readFileSync(join(__dirname, "..", "..", "api", "aix", "action", "route.ts"), "utf8");
  await t("配線: 物件オススメの文の材料（台帳の事実の行の後）・読み終わっている台帳だけ", () => route.includes("${recLedgerFactsNote}${recTiersLedgerNote}") && route.includes(".recTiersMultiNote(supabase, resolvedPCID ? String(resolvedPCID) : null,") && route.includes("recTiersFromLedgerNote(supabase, resolvedPCID ? String(resolvedPCID) : null, (await import(\"@/app/lib/property-facts-line\")).settledNow(recLedgerPromise), pickupRowsForFacts.length > 0, await (await import(\"@/app/lib/recommend-rooms-jo\")).examTiersDeps(body, conversationId))"));
  console.log(`rec-tiers-ledger: ${ok} OK / ${ng} NG`);
  if (ng) process.exit(1);
})();
