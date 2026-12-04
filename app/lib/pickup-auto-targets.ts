// app/lib/pickup-auto-targets.ts（純関数・DB 依存なし）
// 売上サポに届いた時の自動の読み取り（pickup-auto-analyze.ts）で「どの物件を読むか」を決める。テストできるように分けた。
// 2026-09-25 竹内「必要な分は自動で判定する形とする」
import { wantFeatures, WANT_FEATURES, type ImageWant } from "./image-wants";
import type { SheetSourceRow } from "./sheet-read-server";
import type { PickupEquipment } from "./pickup-equipment";

export const AUTO_ANALYZE_MAX = 20;
export const AUTO_ANALYZE_CONCURRENCY = 3;
export const AUTO_ACTION = "pickup_image_analysis_auto";

/** 画像の希望の強い設備 → 資料の設備欄のキー（設備欄で ○/× が決まれば画像で読まない） */
const FEATURE_TO_EQUIP: Record<string, string> = {
  wic: "walk_in_closet", counter_kitchen: "counter_kitchen", bath_toilet: "bath_toilet", washbasin: "washbasin", laundry_in: "laundry_in",
};

/** 推奨の強い設備（キー）。画像でしか分からない物だけ（WIC・対面キッチン・収納・配置・水回り） */
export function strongFeatures(wants: ImageWant[]): string[] {
  const out = new Set<string>();
  for (const w of wants) for (const k of wantFeatures(w.text)) if (WANT_FEATURES.find((f) => f.key === k)?.strong) out.add(k);
  return [...out];
}

/**
 * その物件で画像を読む必要があるか（推奨の強い設備のうち、設備欄で決まっていない物が1つでもあれば読む）。
 * 2026-09-27 洋室の帖数（room_jo）は判定の札で決める: 資料の文字で ○×（ROOM_JO_OK／_NG／_SOFT_NG）が付いた物件は読まない・
 *   要確認（ROOM_JO_UNKNOWN）か札の無い物件は読む（竹内「帖数が資料に書かれていなかったら間取り図から読み取る」）
 */
export function rowNeedsImage(features: string[], equipment: Pick<PickupEquipment, "match"> | null | undefined, reasonCodes?: ReadonlyArray<string> | null): boolean {
  if (!features.length) return false;
  const decided = new Set((equipment?.match ?? []).filter((m) => m.result !== "unlisted").map((m) => m.key));
  const joDecided = (reasonCodes ?? []).some((c) => /^ROOM_JO_(?:OK|NG|SOFT_NG|IMG_NG)$/.test(c));
  return features.some((f) => {
    if (f === "room_jo") return !joDecided;
    const e = FEATURE_TO_EQUIP[f];
    return !e || !decided.has(e);
  });
}

export type AutoRow = SheetSourceRow & { verdict: string | null; equipment: PickupEquipment | null; rank: number; score?: number | null; reason_codes?: string[] | null };

/** 読む物件を選ぶ（純関数・テスト用に分ける） */
export function pickAutoTargets(rows: AutoRow[], features: string[], max = AUTO_ANALYZE_MAX): { targets: AutoRow[]; skipped: Array<{ id: number; why: string }> } {
  const skipped: Array<{ id: number; why: string }> = [];
  const targets: AutoRow[] = [];
  // 2026-09-26: まとめ（複数の回）で1回だけ読むようにしたので、回ごとの順位（【N】）ではなく判定の点の高い順（点なしは後・同点は順位）に上限まで読む
  const sc = (r: AutoRow) => (typeof r.score === "number" && Number.isFinite(r.score) ? r.score : null);
  const order = (a: AutoRow, z: AutoRow) => { const sa = sc(a), sz = sc(z); if (sa != null && sz != null && sa !== sz) return sz - sa; if (sa == null && sz != null) return 1; if (sa != null && sz == null) return -1; return (a.rank - z.rank) || (a.id - z.id); };
  for (const r of [...rows].sort(order)) {
    if (r.verdict === "drop") { skipped.push({ id: r.id, why: "外す候補" }); continue; }
    if (r.image_analysis) { skipped.push({ id: r.id, why: "保存済み" }); continue; }
    if (!r.pdf_blob_url && !r.page_image_url && !r.trim_image_url) { skipped.push({ id: r.id, why: "資料なし" }); continue; }
    if (!rowNeedsImage(features, r.equipment, r.reason_codes)) { skipped.push({ id: r.id, why: "設備欄で決まった" }); continue; }
    if (targets.length >= max) { skipped.push({ id: r.id, why: "上限" }); continue; }
    targets.push(r);
  }
  return { targets, skipped };
}

/**
 * 2026-12-04 作業員A（竹内さんの決め 12/04 朝「設備を読むための物件画像の自動の分析は全部の行に回す」・統括役・PICKUP_AUTO_ANALYZE_ALL 既定 off）:
 *   今の自動の分析は、画像でしか分からない強い希望（imageAnalysisNeed=recommended）のお客様の行だけ回る＝30日の売上サポの行の多くは分析が無く、
 *   カウンターキッチン（壁付け＝無い）・コンロ（ガス・IH・口数）が資料の字に無い行は「読めていない」のままだった。
 *   広げる回は、希望が無くても、資料の字（equipment.facts）で台所（カウンターキッチンの有無とコンロ）が決まっていない行を読む。
 *   ・使うのは「壁付け＝無い」とコンロだけ（counter-kitchen-image-judge の絞り・5d0d489fe）
 *   ・回数の上限: 1日（JST）の行数 PICKUP_AUTO_ANALYZE_ALL_DAILY_MAX（既定 60）・1回の束は今と同じ最大 20件
 *   ・費用の記録: llm_usage_logs の action を pickup_image_analysis_auto_wide に分ける（今の auto と並べて見られる）
 *   ・画像の元（pdf_blob_url・page_image_url・trim_image_url）は届いた時しか無い（後の片付けで消える）＝読むのは届いた時の束だけ
 */
export const AUTO_ACTION_WIDE = "pickup_image_analysis_auto_wide";
export const AUTO_WIDE_DAILY_MAX_DEFAULT = 60;
/** 1日の上限（env・空や不正は既定） */
export function autoWideDailyMax(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): number {
  const raw = String(env.PICKUP_AUTO_ANALYZE_ALL_DAILY_MAX ?? "").trim();
  const n = Number(raw);
  return raw !== "" && Number.isFinite(n) && n >= 0 ? Math.floor(n) : AUTO_WIDE_DAILY_MAX_DEFAULT;
}
const STOVE_KEYS = ["gas_stove", "ih", "burner2", "burner3"];
/** 資料の字（設備の札）で台所が決まっていないか（カウンターキッチンの有無かコンロのどちらかが無い） */
export function rowNeedsKitchenRead(equipment: { facts?: Record<string, unknown> | null } | null | undefined): boolean {
  const f = (equipment?.facts ?? {}) as Record<string, unknown>;
  return !("counter_kitchen" in f) || !STOVE_KEYS.some((k) => k in f);
}
/** 広げる回の読む物件（今の pickAutoTargets と同じ外し方＋台所が資料の字で決まった行は読まない・1日の残りで切る） */
export function pickWideTargets(rows: AutoRow[], dailyLeft: number, max = AUTO_ANALYZE_MAX): { targets: AutoRow[]; skipped: Array<{ id: number; why: string }> } {
  const skipped: Array<{ id: number; why: string }> = [];
  const targets: AutoRow[] = [];
  const cap = Math.max(0, Math.min(max, dailyLeft));
  for (const r of [...rows].sort((a, z) => (a.rank - z.rank) || (a.id - z.id))) {
    if (r.verdict === "drop") { skipped.push({ id: r.id, why: "外す候補" }); continue; }
    if (r.image_analysis) { skipped.push({ id: r.id, why: "保存済み" }); continue; }
    if (!r.pdf_blob_url && !r.page_image_url && !r.trim_image_url) { skipped.push({ id: r.id, why: "資料なし" }); continue; }
    if (!rowNeedsKitchenRead(r.equipment as { facts?: Record<string, unknown> } | null)) { skipped.push({ id: r.id, why: "資料の字で台所が決まった" }); continue; }
    if (targets.length >= cap) { skipped.push({ id: r.id, why: dailyLeft <= targets.length ? "1日の上限" : "上限" }); continue; }
    targets.push(r);
  }
  return { targets, skipped };
}
