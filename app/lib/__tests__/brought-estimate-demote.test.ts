// 2026-12-16 作業員W1（竹内さん「ブレインに任せる」）: 持ち込みの見積の2段を下げて材料に（BRAIN_DEMOTE_BROUGHT_ESTIMATE 既定 off）
//   実行: npx tsx app/lib/__tests__/brought-estimate-demote.test.ts
import { resolveTwoStage, broughtEstimateMaterialLine } from "../two-stage";
import { overrideDemoted } from "../override-demote";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };

t("既定 off", overrideDemoted("brought_estimate", {}) === false && overrideDemoted("brought_estimate", { BRAIN_DEMOTE_BROUGHT_ESTIMATE: "on" }) === true);
const base = { finalAix: "property_check_result", decisionSource: "llm", pickupReady: false, postApply: false, customerText: "見積もり出してもらえますか？", ackOnly: false };
process.env.BRAIN_ROUTE_FIX_1020 = "on";
process.env.BRAIN_DEMOTE_BROUGHT_ESTIMATE = "";
const off = resolveTwoStage({ ...base, brought: { ask: "cost", count: 1 } });
t("off: 今まで通り見積の2段", off?.kind === "estimate" && /brought_estimate/.test(off.source));
t("off: 材料の行は空", broughtEstimateMaterialLine({ text: "[画像] 物件\n見積もり出してもらえますか？", hasImage: true }) === "");
process.env.BRAIN_DEMOTE_BROUGHT_ESTIMATE = "on";
const on = resolveTwoStage({ ...base, brought: { ask: "cost", count: 1 } });
t("on: 見積の2段を当てない（ブレインの答えのまま）", on === null);
const both = resolveTwoStage({ ...base, brought: { ask: "both", count: 1 } });
t("on: 空きも聞いた番（brought_both）は今まで通り", both?.kind === "check" && /brought_both/.test(both.source));
const ml = broughtEstimateMaterialLine({ text: "[画像] 物件\n見積もり出してもらえますか？", hasImage: true });
t("on: 持ち込み＋見積の依頼に材料の行・決めるのはブレイン", /持ち込みの物件の見積の依頼/.test(ml) && /あなたが決める/.test(ml));
t("on: 持ち込みでない番は空", broughtEstimateMaterialLine({ text: "見積もり出してもらえますか？", hasImage: false }) === "");
t("on: 空きを聞いた番は空", broughtEstimateMaterialLine({ text: "[画像] 物件\nここ空いてますか？", hasImage: true }) === "");
process.env.BRAIN_DEMOTE_BROUGHT_ESTIMATE = "";
process.env.BRAIN_ROUTE_FIX_1020 = "";
console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
