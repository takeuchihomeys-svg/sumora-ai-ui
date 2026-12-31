// app/lib/condition-tiers-view.ts — 条件の段（condition_tiers）をスタッフの画面に「第一希望」「第二希望」で出す形に直す（純関数・画面からも読む＝サーバーの部品を import しない）
//
// 2026-12-05 作業員L 2代目（竹内さん 12/05 未明「お客さんの条件のところにも第一希望と第二希望ちゃんとわけて記載されているのか」
//   「LINE のお客さんの条件のところもこれ理解できるようになる必要がある」・統括役の頼み）:
//   物件出しツール（/customers）と LINE の会話の画面の両方で、この1つの形を使う（2か所でずれないように）。
//   出す物: 段ごとの 間取り・広さ・家賃／エリア（基準の駅・「〜も」で足した場所）／要確認の部品。事実の字だけ（お客様への文ではない）。
//   画面の切替は NEXT_PUBLIC_CONDITION_TIERS_UI（既定 off）。本番の判断は変えない。
import type { ConditionTiers, ConditionTier, CondPart } from "./condition-tiers";

// 2026-12-28 作業員W1（#2024 ③・KB b85c5702）: 段3＝「第三希望」（お客様が第三希望と書いた人だけ）
export type TierRowView = { label: "第一希望" | "第二希望" | "第三希望"; plans: string | null; size: string | null; rent: string | null; areaAdd: string | null; relax: boolean; changed: string[] };
export type TiersView = { tiers: TierRowView[]; areaBase: string | null; areaAdded: string[]; unsure: string[] };

const ITEM_JA: Record<string, string> = { floor_plan: "間取り", floor_area: "広さ", area: "エリア", rent: "家賃", building_age: "築年数", floor_level: "階", equipment: "設備", move_in: "入居時期", walk: "徒歩", initial_cost: "初期費用" };
const man = (yen: number) => `${(yen / 10000).toFixed(1).replace(/\.0$/, "")}万`;

function rowOf(t: ConditionTier): TierRowView {
  const size = [t.room_jo_min != null ? `洋室${t.room_jo_min}帖以上` : null, t.floor_area_min != null ? `${t.floor_area_min}㎡以上` : null].filter(Boolean).join("・") || null;
  return {
    label: t.rank === 1 ? "第一希望" : t.rank === 3 ? "第三希望" : "第二希望",
    plans: t.floor_plans.length ? t.floor_plans.join("・") : null,
    size,
    rent: t.rent_max != null ? `${man(t.rent_max)}まで` : null,
    areaAdd: t.area_add?.length ? t.area_add.join("・") : null,
    relax: !!t.relax,
    changed: (t.changed ?? []).map((c) => ITEM_JA[c] ?? c),
  };
}

/** 画面に出す形（純関数）。段が無い・null は null（何も出さない） */
export function tiersViewOf(ct: ConditionTiers | null | undefined): TiersView | null {
  if (!ct || !Array.isArray(ct.tiers) || !ct.tiers.length) return null;
  const tiers = [...ct.tiers].sort((a, b) => a.rank - b.rank).map(rowOf);
  // エリア: 基準（area plan の1行の頭・無ければお客様の言葉）と、「〜も・なども・や」で足した場所（並びの部品）
  const plan = ct.area?.plan ?? null;
  const areaBase = plan?.summary ? plan.summary.split("｜")[0] : ct.area?.raw ?? null;
  const added = new Set<string>();
  for (const w of plan?.extra?.wards ?? []) added.add(w.replace(/^大阪市/, ""));
  for (const s of plan?.extra?.stations ?? []) added.add(s);
  for (const p of (ct.parts ?? []) as CondPart[]) if (p.item === "area" && p.parallel && p.strength === "first") added.add(p.text);
  const unsure = ((ct.unsure ?? []) as CondPart[]).map((u) => `${ITEM_JA[u.item] ?? u.item}「${u.text}」`);
  return { tiers, areaBase, areaAdded: [...added].filter((x) => x && x !== areaBase), unsure };
}

/** 画面の切替（既定 off・"on" の時だけ出す） */
export const conditionTiersUiOn = (v: string | undefined = process.env.NEXT_PUBLIC_CONDITION_TIERS_UI): boolean => String(v ?? "").trim().toLowerCase() === "on";
