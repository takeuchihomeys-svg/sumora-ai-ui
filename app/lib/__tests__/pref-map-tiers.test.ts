// app/lib/__tests__/pref-map-tiers.test.ts — こだわりの地図で段を決める②・ゆるめる順③（PREF_MAP_TIERS・PREF_MAP_RELAX_ORDER・作業員D・2026-12-09）
import { buildConditionTiers, type ConditionTiers } from "../condition-tiers";
import { applyPrefMapToTiers, relaxStepsOf, withPrefMapTiers, prefMapTiersOn, prefMapRelaxOrderOn } from "../pref-map-tiers";
import type { PrefMap, PrefItem } from "../pref-map";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };

const AT = "2026-12-09T00:00:00Z";
const item = (o: Partial<PrefItem> & Pick<PrefItem, "item" | "strength">): PrefItem => ({ emphasis: false, relax_rank: null, quote: "", src: "form", at: AT, ...o });
const map = (items: PrefItem[]): PrefMap => ({ v: 1, at: AT, conv: "c", items, disagree: [] });

// 第二の間取りがある人（フォームの言い方・よくある言い方「1LDK、2DKも検討可」）
const base = buildConditionTiers({ form: { floor_plan: "1LDK、2DKも検討可", rent: "8万円以内", area: "本町", building_age: "築20年以内", walk: "徒歩10分以内" } } as never) as ConditionTiers;
t("前提: 第二の段がある（間取り）", !!base && base.tiers.length === 2 && base.tiers[1].changed.includes("floor_plan"), base?.tiers);

t("既定 off", !prefMapTiersOn({}) && !prefMapRelaxOrderOn({}));
// 地図が無い時は今と同じ
t("地図なし → 同じ段（②）", applyPrefMapToTiers(base, null) === base);
t("地図なし → ゆるめる順なし（③）", relaxStepsOf(base, null).length === 0);
t("スイッチ off → 同じ（出口）", withPrefMapTiers(base, { pref_map: map([item({ item: "floor_plan", strength: "must" })]) }, {}) === base);
t("地図が保存に無い → 同じ（出口・on でも）", withPrefMapTiers(base, { search_mode: {} }, { PREF_MAP_TIERS: "on", PREF_MAP_RELAX_ORDER: "on" }) === base);

// ② 間取りが必須 → 第二の間取りを替えない → 替える物が無いので第二を作らない
const m1 = map([item({ item: "floor_plan", strength: "must", quote: "1LDKは絶対" })]);
const a1 = applyPrefMapToTiers(base, m1);
t("② 間取り必須: 第二の段を作らない", a1.tiers.length === 1, a1.tiers);
t("② 間取り必須: 理由を第一に残す", (a1.tiers[0].pref ?? []).some((x) => /間取りは必須/.test(x)), a1.tiers[0].pref);
// 間取りが第二でよい（地図も second）→ 今のまま
const m2 = map([item({ item: "floor_plan", strength: "second", relax_rank: 2 })]);
t("② 間取り第二: 今のまま", applyPrefMapToTiers(base, m2) === base);
// 要確認の必須は決めつけない
const m3 = map([item({ item: "floor_plan", strength: "must", needs_check: true })]);
t("② 要確認の必須は今のまま", applyPrefMapToTiers(base, m3) === base);
// 家賃が一番先にゆるめてよい → 第二の家賃は+1万（間取りの替えも残る）
const m4 = map([item({ item: "rent", strength: "first", relax_rank: 1, quote: "8万くらい" }), item({ item: "floor_plan", strength: "second", relax_rank: 2 })]);
const a4 = applyPrefMapToTiers(base, m4);
t("② 家賃が先: 第二の家賃 9万・間取りの替えも残る", a4.tiers[1]?.rent_max === 90000 && a4.tiers[1].changed.includes("rent") && a4.tiers[1].changed.includes("floor_plan"), a4.tiers[1]);
t("② 家賃が先: 第一は変えない", a4.tiers[0].rent_max === 80000);
// 第二の段が無い人に家賃の第二を作る
const solo = buildConditionTiers({ form: { floor_plan: "1K", rent: "6万円以内", area: "本町" } } as never) as ConditionTiers;
const a5 = applyPrefMapToTiers(solo, map([item({ item: "rent", strength: "first", relax_rank: 1 })]));
t("② 第二が無い人: 家賃+1万の第二を作る", solo.tiers.length === 1 && a5.tiers.length === 2 && a5.tiers[1].rent_max === 70000 && /第二/.test(a5.tiers[1].line), a5.tiers);
// 家賃が必須の人は第二で家賃を替えない
const a6 = applyPrefMapToTiers(solo, map([item({ item: "rent", strength: "must", relax_rank: 1 })]));
t("② 家賃必須: 第二を作らない", a6.tiers.length === 1, a6.tiers);

// ③ ゆるめる順
const m7 = map([
  item({ item: "walk", strength: "first", relax_rank: 1 }),
  item({ item: "building_age", strength: "first", relax_rank: 2 }),
  item({ item: "rent", strength: "first", relax_rank: 3 }),
  item({ item: "floor_plan", strength: "second", relax_rank: 4 }),
  item({ item: "equipment", strength: "first", relax_rank: 5 }),
  item({ item: "area", strength: "must" }),
]);
const s7 = relaxStepsOf(base, m7);
t("③ 順は relax_rank の順・必須は入れない", JSON.stringify(s7.map((x) => x.item)) === '["walk","building_age","rent","floor_plan"]', s7);
t("③ 徒歩 10→15・築 20→30・家賃 8→9万・間取りは第二の間取り", s7[0].to === 15 && s7[1].to === 30 && s7[2].to === 90000 && Array.isArray(s7[3].to), s7);
t("③ 値が決まらない設備は入れない", !s7.some((x) => x.item === "equipment"));
const out = withPrefMapTiers(base, { pref_map: m7 }, { PREF_MAP_RELAX_ORDER: "on" });
t("③ 出口: relax_order を付ける（②は off のまま段は同じ）", !!out && JSON.stringify(out.tiers) === JSON.stringify(base.tiers) && (out.relax_order ?? []).length === 4, out?.relax_order);

console.log(`pref-map-tiers: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
