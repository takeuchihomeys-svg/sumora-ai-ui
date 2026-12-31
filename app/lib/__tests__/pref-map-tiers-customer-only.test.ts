// app/lib/__tests__/pref-map-tiers-customer-only.test.ts — こだわりの地図でも推測の第二を作らない（SECOND_PREF_CUSTOMER_ONLY・2026-12-27 統括役・KB a4fa6861）
//   合成データだけ。段の印 second_rule「customer_only」の時: 家賃を一番先にゆるめてよい人の第一＋1万を作らない・お客様が「第二希望」と書いた項目を地図の必須で第一に戻さない
import { buildConditionTiers, type ConditionTiers } from "../condition-tiers";
import { applyPrefMapToTiers } from "../pref-map-tiers";
import type { PrefMap, PrefItem } from "../pref-map";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const AT = "2026-12-27T00:00:00Z";
const item = (o: Partial<PrefItem> & Pick<PrefItem, "item" | "strength">): PrefItem => ({ emphasis: false, relax_rank: null, quote: "", src: "form", at: AT, ...o });
const map = (items: PrefItem[]): PrefMap => ({ v: 1, at: AT, conv: "c", items, disagree: [] });
const ON = { SECOND_PREF_CUSTOMER_ONLY: "on", RENT_SECOND_TIER: "on" };
const rentFirst = map([item({ item: "rent", strength: "first", relax_rank: 1 }), item({ item: "floor_plan", strength: "first", relax_rank: 2 })]);

{
  const off = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "本町" } } as never) as ConditionTiers;
  const a = applyPrefMapToTiers(off, rentFirst);
  t("off: 家賃を一番先にゆるめてよい人は第二＝第一＋1万（今まで通り）", a.tiers.length === 2 && a.tiers[1].rent_max === 90000, a.tiers);
}
{
  const on = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "本町" }, env: ON }) as ConditionTiers;
  t("前提: on で段は1つ", on.tiers.length === 1 && on.second_rule === "customer_only", on.tiers);
  const a = applyPrefMapToTiers(on, rentFirst);
  t("on: こだわりの地図でも家賃＋1万の第二を作らない", a.tiers.length === 1, a.tiers);
}
{
  const on = buildConditionTiers({ form: { floor_plan: "第一希望 1LDK 第二希望 1DK", rent: "8万", area: "本町" }, env: ON }) as ConditionTiers;
  t("前提: お客様が書いた第二の間取り 1DK", JSON.stringify(on.tiers[1]?.floor_plans) === JSON.stringify(["1DK"]), on.tiers);
  const firm = map([item({ item: "floor_plan", strength: "must", quote: "1LDKがいい" })]);
  const a = applyPrefMapToTiers(on, firm);
  t("on: お客様が「第二希望」と書いた間取りは地図の必須で第一に戻さない", JSON.stringify(a.tiers[1]?.floor_plans) === JSON.stringify(["1DK"]), a.tiers);
  const offT = buildConditionTiers({ form: { floor_plan: "1LDK、2DKも検討可", rent: "8万", area: "本町" }, env: ON }) as ConditionTiers;
  const b = applyPrefMapToTiers(offT, firm);
  t("on: お客様の「〜も検討可」（第二希望と書いていない）は今まで通り地図の必須で替えない", b.tiers.length === 1, b.tiers);
}
console.log(`pref-map-tiers-customer-only: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
