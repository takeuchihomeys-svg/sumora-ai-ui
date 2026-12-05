// npx tsx app/lib/__tests__/rec-tiers-ledger.test.ts
// 2026-12-05 作業員A（AIX_REC_TIERS_FROM_LEDGER 既定 off）: 売上サポの行が無い物件オススメに、台帳の間取り・㎡を条件の段に照らした1行
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { recTiersFromLedgerNote, ledgerFitFacts, recTiersFromLedgerOn } from "../recommend-rooms-jo";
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
  const route = readFileSync(join(__dirname, "..", "..", "api", "aix", "action", "route.ts"), "utf8");
  await t("配線: 物件オススメの文の材料（台帳の事実の行の後）・読み終わっている台帳だけ", () => route.includes("${recLedgerFactsNote}${recTiersLedgerNote}") && route.includes("recTiersFromLedgerNote(supabase, resolvedPCID ? String(resolvedPCID) : null, (await import(\"@/app/lib/property-facts-line\")).settledNow(recLedgerPromise), pickupRowsForFacts.length > 0)"));
  console.log(`rec-tiers-ledger: ${ok} OK / ${ng} NG`);
  if (ng) process.exit(1);
})();
