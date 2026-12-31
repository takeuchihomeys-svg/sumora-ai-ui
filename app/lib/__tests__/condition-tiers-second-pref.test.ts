// app/lib/__tests__/condition-tiers-second-pref.test.ts — 第二希望はお客様が言った人だけ（SECOND_PREF_CUSTOMER_ONLY・2026-12-27 統括役・KB 8438b72d）
//   合成データだけ（駅・間取り・額は形だけ写して替えた）。off は今まで通り（推測の第二＝第一＋1万が残る）を先に止める
import { buildConditionTiers, splitRankedText, secondPrefCustomerOnlyOn, tierFitOf, conditionTiersSummary, shouldReadFloorPlan } from "../condition-tiers";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const ON = { SECOND_PREF_CUSTOMER_ONLY: "on", RENT_SECOND_TIER: "on" };
const OFF = { RENT_SECOND_TIER: "on" };
const t2Of = (r: ReturnType<typeof buildConditionTiers>) => r?.tiers.find((x) => x.rank === 2) ?? null;

t("スイッチ: 既定 off", secondPrefCustomerOnlyOn({}) === false);
t("スイッチ: on", secondPrefCustomerOnlyOn({ SECOND_PREF_CUSTOMER_ONLY: "on" }) === true);
t("分ける: off は字のまま", JSON.stringify(splitRankedText("第一希望 A駅 第二希望 B駅", false)) === JSON.stringify({ first: "第一希望 A駅 第二希望 B駅", second: null, third: null, none: false }));
t("分ける: on は第一と第二", (() => { const s = splitRankedText("第一希望 江坂駅 第二希望 桃山台駅", true); return s.first === "江坂駅" && s.second === "桃山台駅"; })(), splitRankedText("第一希望 江坂駅 第二希望 桃山台駅", true));

// ── off: 今まで通り（1字も変えない）
{
  const r = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "江坂駅" }, env: OFF });
  t("off: 家賃1つ＝第一＋1万の第二が今まで通り残る", t2Of(r)?.rent_max === 90000, r?.tiers);
  t("off: 印を付けない", r?.second_rule === undefined && t2Of(r)?.origin === undefined, r);
  const a = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "第一希望 江坂駅〜緑地公園駅 第二希望 千里中央駅、桃山台駅" }, env: OFF });
  t("off: 第N希望の欄も字のまま（エリアの元の字）", a?.area?.raw === "第一希望 江坂駅〜緑地公園駅 第二希望 千里中央駅、桃山台駅", a?.area?.raw);
  t("off: explicit の部品を作らない", !a?.parts.some((p) => p.explicit), a?.parts);
}
// ── on: 推測の第二を作らない
{
  const r = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "江坂駅" }, env: ON });
  t("on: 家賃1つの人に第二を作らない", r?.tiers.length === 1, r?.tiers);
  t("on: 印 customer_only", r?.second_rule === "customer_only", r?.second_rule);
  t("on: 第二なしと決めない（second_none を付けない）", r?.second_none === undefined, r?.second_none);
  const p = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "12万まで / 駐車場代込で10万円くらい", area: "江坂駅" }, env: ON });
  t("on: 駐車場代込みの人も +1万の第二を作らない", p?.tiers.length === 1 && p?.tiers[0].rent_max === 120000, p?.tiers);
}
// ── on: お客様の言葉の第二は残す
{
  const r = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "6万程希望(7万程も検討可)", area: "江坂駅" }, env: ON });
  t("on: 2つの額＝第一 6万・第二 7万（お客様の言葉）", r?.tiers[0].rent_max === 60000 && t2Of(r)?.rent_max === 70000 && t2Of(r)?.origin === "customer", r?.tiers);
  const k = buildConditionTiers({ columns: { floor_plan: "1LDK", rent_max: 80000, desired_area: "阪急京都線沿線" }, texts: ["大阪市内も検討可能ですが、希望としては阪急京都線沿線で"], env: ON });
  t("on: 「〜も検討可」のエリアの第二は残す", (t2Of(k)?.area_add ?? []).length === 1 && t2Of(k)?.rent_max === 80000, k?.tiers);
  const x = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "江坂駅", other: "それ以外でも良い物件があれば探してください" }, env: ON });
  t("on: 「それ以外でも探して」は第二（家賃は第一のまま）", t2Of(x)?.relax === true && t2Of(x)?.rent_max === 80000, x?.tiers);
}
// ── on: フォームの欄に「第一希望 A 第二希望 B 第三希望 C」
{
  const r = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "第一希望 江坂駅〜緑地公園駅 第二希望 千里中央駅、桃山台駅 第三希望 豊中駅周辺" }, env: ON });
  t("欄: 第一のエリアに第二の駅を混ぜない", r?.area?.raw === "江坂駅〜緑地公園駅" && !(r?.area?.stations ?? []).some((s) => /千里中央|桃山台/.test(s)), r?.area);
  t("欄: 第二はお客様が書いたエリア", JSON.stringify(t2Of(r)?.area_add) === JSON.stringify(["千里中央駅、桃山台駅"]) && t2Of(r)?.origin === "customer", t2Of(r));
  t("欄: 第二の家賃は第一のまま（+1万しない）", t2Of(r)?.rent_max === 80000, t2Of(r));
  t("欄: 第二の言葉を said に", JSON.stringify(t2Of(r)?.said) === JSON.stringify([{ item: "area", text: "千里中央駅、桃山台駅" }]), t2Of(r)?.said);
  // 2026-12-28 作業員W1（#2024 ③・KB b85c5702）: 第三希望は要確認でなく段3（お客様が書いた値だけ・第二に混ぜない）
  const t3 = r?.tiers.find((x) => x.rank === 3);
  t("欄: 第三希望は段3（お客様が書いたエリア・origin customer）", JSON.stringify(t3?.area_add) === JSON.stringify(["豊中駅周辺"]) && t3?.origin === "customer" && JSON.stringify(t3?.said) === JSON.stringify([{ item: "area", text: "豊中駅周辺" }]), t3);
  t("欄: 第三希望を要確認にしない・第二に混ぜない", !(r?.unsure ?? []).some((u) => /第三希望/.test(u.text)) && !(t2Of(r)?.area_add ?? []).some((a) => /豊中/.test(a)), { unsure: r?.unsure, t2: t2Of(r)?.area_add });
  t("欄: 段は第一→第二→第三の順", JSON.stringify(r?.tiers.map((x) => x.rank)) === "[1,2,3]", r?.tiers.map((x) => x.rank));
  t("欄: 段3の替えていない項目は第一と同じ（第二の値は写さない）", t3?.rent_max === 80000 && JSON.stringify(t3?.floor_plans) === JSON.stringify(["1LDK"]) && JSON.stringify(t3?.changed) === '["area"]', t3);
  t("欄: 段3の1行は「第三: … 第三希望のエリア」", (t3?.line ?? "").startsWith("第三:") && (t3?.line ?? "").includes("第三希望のエリア 豊中駅周辺"), t3?.line);
  t("欄: 物件の札（tierFitOf）に段3は入れない（第一の間取りに合えば TIER_1）", tierFitOf(r?.tiers, { plan: "1LDK" }).rank === 1 && tierFitOf([t3!], { plan: "1LDK" }).rank === null, tierFitOf([t3!], { plan: "1LDK" }));
  t("欄: 届いた印の second_changed は段2（段3でない）", JSON.stringify(conditionTiersSummary(r)?.second_changed) === JSON.stringify(t2Of(r)?.changed), conditionTiersSummary(r));
  t("欄: 1行に「第二希望のエリア」", (t2Of(r)?.line ?? "").includes("第二希望のエリア 千里中央駅、桃山台駅"), t2Of(r)?.line);
}
// ── 2026-12-28 #2024 ③: 第三希望の段3（off・間取り・読めない字・第三だけ）
{
  const off = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "第一希望 江坂駅 第二希望 桃山台駅 第三希望 豊中駅" }, env: OFF });
  t("第三 off: 段3を作らない（今まで通り）", !(off?.tiers ?? []).some((x) => x.rank === 3), off?.tiers.map((x) => x.rank));
  const p = buildConditionTiers({ form: { floor_plan: "第一希望 1LDK 第二希望 1DK 第三希望 2K", rent: "8万", area: "江坂駅" }, env: ON });
  const p3 = p?.tiers.find((x) => x.rank === 3);
  t("第三: 間取りの第三希望 2K は段3（第二の 1DK を混ぜない）", JSON.stringify(p3?.floor_plans) === JSON.stringify(["2K"]) && JSON.stringify(t2Of(p)?.floor_plans) === JSON.stringify(["1DK"]) && JSON.stringify(p3?.changed) === '["floor_plan"]', { t2: t2Of(p)?.floor_plans, t3: p3 });
  const only3 = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "第一希望 江坂駅 第三希望 豊中駅" }, env: ON });
  t("第三だけ書いた人: 段は [1,3]（第二を作らない）", JSON.stringify(only3?.tiers.map((x) => x.rank)) === "[1,3]", only3?.tiers.map((x) => x.rank));
  t("第三だけ書いた人: 間取りの読み（shouldReadFloorPlan）は段3を見ない", shouldReadFloorPlan([...(only3?.tiers ?? []).map((x) => (x.rank === 3 ? { ...x, room_jo_min: 6 } : x))], { plan: "1LDK" }, { isCandidate: true, readSoFar: 0 }) === false);
  // 悪い入力: 第三希望の字が読めない（項目が分からない字）＝要確認のまま（段3を作らない・推測で埋めない）
  const bad = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "江坂駅" }, texts: ["第一希望はAで第三希望は特に"], env: ON });
  t("第三（悪い入力）: 読めない第三希望で段3を作らない", !(bad?.tiers ?? []).some((x) => x.rank === 3), bad?.tiers.map((x) => x.rank));
}
{
  const r = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "第一希望 7万 第二希望 8万", area: "江坂駅" }, env: ON });
  t("欄: 家賃の第一 7万・第二 8万", r?.tiers[0].rent_max === 70000 && t2Of(r)?.rent_max === 80000, r?.tiers);
  const w = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "江坂駅", walk: "第一希望 徒歩5分 第二希望 徒歩10分" }, env: ON });
  t("欄: 徒歩の第二は広げて検索に寄せず第二の段に（段の値は無いので said に）", t2Of(w)?.said?.[0]?.item === "walk" && t2Of(w)?.rent_max === 80000, t2Of(w));
  t("欄: 徒歩の第一は5分のまま", (w?.parts ?? []).some((p) => p.item === "walk" && p.strength === "first" && p.text === "徒歩5分"), w?.parts.filter((p) => p.item === "walk"));
  const o = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "第二希望 千里中央駅" }, env: ON });
  t("欄: 第二希望だけで第一が無い＝要確認（第二を第一にしない）", (o?.unsure ?? []).some((u) => u.text === "第二希望 千里中央駅") && !o?.area, o);
}
// ── on: フォームでない後の発言の「1DKが第1希望…1Kが第2希望」
{
  const r = buildConditionTiers({ columns: { floor_plan: "1DK", rent_max: 70000, desired_area: "西区" }, texts: ["収納は広めが希望。1DKが第1希望どこも無ければ1Kが第2希望でお願いします"], env: ON });
  t("発言: 第二の間取り 1K（広げて検索が足す間取りでもお客様の言葉なので第二に）", JSON.stringify(t2Of(r)?.floor_plans) === JSON.stringify(["1K"]), t2Of(r));
  t("発言: 第二の家賃は第一のまま", t2Of(r)?.rent_max === 70000, t2Of(r));
  t("発言: 第一の間取りは 1DK のまま", JSON.stringify(r?.tiers[0].floor_plans) === JSON.stringify(["1DK"]), r?.tiers[0]);
  const off = buildConditionTiers({ columns: { floor_plan: "1DK", rent_max: 70000, desired_area: "西区" }, texts: ["収納は広めが希望。1DKが第1希望どこも無ければ1Kが第2希望でお願いします"], env: OFF });
  t("発言: off は今まで通り（第二は +1万の家賃）", t2Of(off)?.rent_max === 80000 && JSON.stringify(t2Of(off)?.floor_plans) === JSON.stringify(["1DK"]), t2Of(off));
  const n = buildConditionTiers({ columns: { floor_plan: "1DK", rent_max: 70000, desired_area: "西区" }, texts: ["第二希望は特にないです"], env: ON });
  t("発言: 「第二希望は特にない」＝second_none・第二を作らない", n?.second_none === true && n?.tiers.length === 1, n);
  const p = buildConditionTiers({ columns: { floor_plan: "1LDK", rent_max: 80000, desired_area: "西区" }, texts: ["第一希望の物件の内見をお願いします"], env: ON });
  t("発言: 「第一希望の物件」は条件の言葉でない", p?.tiers.length === 1 && p?.second_none === undefined, p?.tiers);
}

console.log(`condition-tiers-second-pref: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
