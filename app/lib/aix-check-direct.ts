// app/lib/aix-check-direct.ts — 資料に無い事（二人入居・ライフライン・入居者の条件）は 約束を挟まず、すぐ AIX【確認した（条件・交渉）】（純関数・2026-12-02 作業員A）
//   竹内さんの決め（12/02 昼・KB 7e13c776・9c749549）: 資料にあれば即答・無ければ先の約束を挟まず、すぐ AIX【確認した（条件・交渉）→管理会社に確認した】。「資料に記載がなかったため」とは書かない。
//   今の場面の行（aix-reply-set の sceneSafetyRow）は、これらの確認を timing "after_confirm"（確認宣言の返信→後で AIX）で出していた（aix-scene-evidence の timing）。
//   on の時: 二人入居（mgmt_two_person）・ライフライン（mgmt_lifeline）・入居者の条件（mgmt_occupant）の行を timing "now"・橋渡しの文なし にする（代理契約の交渉・申込の状況・保証会社 等は今まで通り）。
//   スイッチ AIX_CHECK_DIRECT_NOW（既定 off・段階の口＝globalThis.__switchStagedOn・画面からも読まれうる）
type Env = Record<string, string | undefined>;
export function aixCheckDirectNowOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Env, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("AIX_CHECK_DIRECT_NOW", env, { kind: "off" }) : (env.AIX_CHECK_DIRECT_NOW ?? "").trim().toLowerCase() === "on";
}
/** 約束を挟まずすぐ AIX にする確認の種類（ピッカー） */
export const CHECK_DIRECT_PATTERNS: ReadonlySet<string> = new Set(["mgmt_two_person", "mgmt_lifeline", "mgmt_occupant"]);
type Row = { timing: "now" | "after_confirm"; bridge: string | null; urgency: string; check_pattern?: string | null };
// 2026-12-12 作業員R2（MGMT_FACT_CHECK_DIRECT・既定 off・竹内さんの決め 12/02 9c749549 を広げる）: ペット・駐車場・床の色・契約の条件の行も、
//   管理会社の営業時間（9〜18時 JST）の間だけ timing now にする。時間外は 10/28 の決め（9fd703f4「本日管理会社営業時間外の為明日確認」の約束→翌日 AIX）のまま。
//   交渉（mgmt_initial_cost・mgmt_rent_negotiation・mgmt_proxy）・入居日（作業員C の about_move_in）・設備・保証会社は入れない
export function mgmtFactCheckDirectOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Env, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("MGMT_FACT_CHECK_DIRECT", env, { kind: "off" }) : (env.MGMT_FACT_CHECK_DIRECT ?? "").trim().toLowerCase() === "on";
}
export const MGMT_FACT_DIRECT_PATTERNS: ReadonlySet<string> = new Set(["mgmt_pet", "mgmt_parking", "mgmt_floor_color", "mgmt_contract_terms"]);
const jstHourNow = () => new Date(Date.now() + 9 * 3600e3).getUTCHours();
/** 行を決めに合わせる（当たらない・off は同じ行）。hourJst は試験用（省くと今の時刻） */
export function checkDirectRow<T extends Row>(row: T, checkPattern: string | null | undefined, env?: Env, hourJst?: number): T {
  if (!checkPattern) return row;
  const base = CHECK_DIRECT_PATTERNS.has(checkPattern) && aixCheckDirectNowOn(env);
  const h = hourJst ?? jstHourNow();
  const wide = !base && MGMT_FACT_DIRECT_PATTERNS.has(checkPattern) && h >= 9 && h < 18 && mgmtFactCheckDirectOn(env);
  if (!base && !wide) return row;
  return { ...row, timing: "now", bridge: null, urgency: "資料に無ければ返信を挟まず、管理会社に確認してすぐ AIX（資料にあれば本文で即答）" };
}
