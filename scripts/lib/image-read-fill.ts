// scripts/lib/image-read-fill.ts — 画像の読み（sent_image_properties.facts）の欄ごとの空き率を2つの窓で比べる（純関数・DB なし・LLM なし）
// 2026-12-09 作業員D（統括役の決め 12/09・IMAGE_READ_ROOMS の見張り）:
//   IMAGE_READ_ROOMS は Vision の指示に1行（部屋ごとの帖数）を足す＝他の欄の読みが変わる恐れ。上げた後と前の日で、欄ごとに「値が入った割合」を比べる。
//   rooms 自体は増えて当たり前なので比べる欄から外し、件数だけ出す。
export type FactsRow = { facts: Record<string, unknown> | null; src?: string | null; source?: string | null };

/** 2026-12-10 作業員D（統括役の頼み）: 読み直しの行（source が aix_log:*・facts.backfill あり）か。
 *  F の案3の読み直し（12/10 未明・46行）は敷礼・家賃の欄だけを持つ行で、そのまま数えると駅・㎡などの空き率が 28〜42pt 下がって見えた（IMAGE_READ_ROOMS とは無関係）。本番の生の読みだけを比べるため外す */
export function isBackfillRow(r: FactsRow): boolean {
  if (typeof r.source === "string" && r.source.startsWith("aix_log:")) return true;
  const f = r.facts;
  return !!f && typeof f === "object" && Object.prototype.hasOwnProperty.call(f, "backfill") && (f as Record<string, unknown>).backfill != null;
}

/** 比べる欄（rooms は外す・src/model は記録の札なので外す） */
export const FILL_KEYS = ["rent", "admin_fee_yen", "room_no", "floor", "deposit_months", "key_money_months", "area_sqm", "station", "walk_minutes", "floor_plan", "built_ym", "status"] as const;

/** 値が入っている（null・""・空の配列は空き。0 は入っている＝「なし」と読めた） */
export function filled(v: unknown): boolean {
  if (v === null || v === undefined) return false;
  if (typeof v === "string") return v.trim() !== "";
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

export type FillRates = { n: number; rooms: number; rate: Record<string, number> };
export function fillRates(rows: ReadonlyArray<FactsRow>): FillRates {
  const rs = rows.filter((r) => r.facts && typeof r.facts === "object");
  const rate: Record<string, number> = {};
  for (const k of FILL_KEYS) rate[k] = rs.length ? rs.filter((r) => filled((r.facts as Record<string, unknown>)[k])).length / rs.length : 0;
  const rooms = rs.filter((r) => filled((r.facts as Record<string, unknown>).rooms)).length;
  return { n: rs.length, rooms, rate };
}

export type FillDiff = { key: string; before: number; after: number; diffPt: number; flag: boolean };
/** 欄ごとの差（ポイント）。下がりが dropPt 以上の欄に印（両方の窓が minN 以上の時だけ・少ない時は判定しない） */
export function compareFill(before: FillRates, after: FillRates, dropPt = 10, minN = 30): { judged: boolean; diffs: FillDiff[]; flagged: string[] } {
  const judged = before.n >= minN && after.n >= minN;
  const diffs = FILL_KEYS.map((key) => {
    const b = before.rate[key] ?? 0, a = after.rate[key] ?? 0;
    const diffPt = Math.round((a - b) * 1000) / 10;
    return { key, before: b, after: a, diffPt, flag: judged && diffPt <= -dropPt };
  });
  return { judged, diffs, flagged: diffs.filter((d) => d.flag).map((d) => d.key) };
}
