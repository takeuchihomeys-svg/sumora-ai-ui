// app/lib/pickup-tiers-reason.ts — AIX【物件ピックアップした】の2通目に、条件の段（D の condition-tiers）を「第二の段でも探した理由」の材料として渡す
//
// 2026-12-02 作業員A（竹内さん「今から優先」・統括役の頼み）:
//   第一の段（例 1DK）で少なく、第二の段（例 1K・洋室5帖以上）でも探して送る時に、2通目で
//   「ご希望の1DKのお部屋が少なかったため、1K（洋室5帖以上）のお部屋も含めてピックアップさせて頂きました！！」のように理由が書けるようにする。
// ■ 決め
//   ・②の条件（エリア・家賃・間取り）は今まで通り【今回実際に検索した条件】（pickup-search-facts）が正。段は理由の材料だけ（条件を作らない）
//   ・第二の段を「使った」と見るのは、今回送る物件の間取り・実際に検索した間取りに、第二の段だけの間取り（第一に無い物）が入っている時だけ。
//     入っていなければ何も足さない（第一だけで送った束に「少なかったので」を書かせない）
//   ・2026-12-02 夕 統括役の決め（AIX の文の改善は提案タブを通す・memory feedback_aix_improvement_flow）: ここは材料（第二の段を使った事実・第一と第二の間取り）だけ。
//     言い回しの手本（竹内さん本人の実送信「〜のみですと、物件数が少なく選択の幅が狭くなりますので、〜も併せてお送りさせて頂きました！！」）は
//     コードから外し、aix_feature_suggestions に提案として出した（採用は竹内さんの画面）。「条件を広げた」の型（widen の③・expanded の欄）の材料の1行として渡す
//   ・2026-12-02 夕（竹内さん「徹底的に強化」・連携の地図 pickup.cond_words／pickup.area_anchor）: 同じ段の読みから、
//     ①お客様の元の字（ヒアリングのフォームの答え・強さつき）AIX_PICKUP_COND_WORDS と ②エリアの基準（area-want の基準の駅・分）AIX_PICKUP_AREA_ANCHOR を
//     事実の1行で渡す（どちらも既定 off・段の読みが要るので PROPERTY_CONDITION_TIERS も on の時だけ）。言い回しの指示は書かない
//   ・スイッチはブレインの側と同じ PROPERTY_CONDITION_TIERS（既定 off）。ブレイン・拡張の検索・2通目の段をずらさない
//   ・読みは loadConditionTiers（会話1つ＋お客様の発言 最新40通）。物件ピックアップした（property_send）の時だけ
import type { SupabaseClient } from "@supabase/supabase-js";
import { tierFitOf, TIER_FIT_JA, type ConditionTiers, type TierFitCode } from "./condition-tiers";
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const pickupCondWordsOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_PICKUP_COND_WORDS", env, STAGE_OFF);
export const pickupAreaExtraReasonOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_PICKUP_AREA_EXTRA_REASON", env, STAGE_OFF);
export const aixTierFitLineOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_TIER_FIT_LINE", env, STAGE_OFF);
export const pickupAreaAnchorOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_PICKUP_AREA_ANCHOR", env, STAGE_OFF);
const STRENGTH_JA: Record<string, string> = { first: "第一", second: "第二", must: "必須", ng: "NG", unsure: "要確認" };
const ITEM_JA: Record<string, string> = { floor_plan: "間取り", floor_area: "広さ", area: "エリア", rent: "家賃", building_age: "築年数", floor_level: "階", equipment: "設備", move_in: "入居時期", walk: "徒歩", initial_cost: "初期費用" };

export type TierTwoUse = { firstPlans: string[]; secondPlans: string[]; usedPlans: string[]; roomJoMin: number | null; floorAreaMin: number | null };

const normPlan = (s: string) => String(s ?? "").normalize("NFKC").toUpperCase().replace(/\s+/g, "").replace(/^ワンルーム$/, "1R");

/** 送る物件・検索した間取りに第二の段だけの間取りが入っているか（入っていなければ null） */
export function tierTwoUsed(t: ConditionTiers | null | undefined, layouts: ReadonlyArray<string | null | undefined>): TierTwoUse | null {
  if (!t || !Array.isArray(t.tiers)) return null;
  const first = t.tiers.find((x) => x.rank === 1);
  const second = t.tiers.find((x) => x.rank === 2);
  if (!first || !second) return null;
  const firstSet = new Set(first.floor_plans.map(normPlan));
  const onlySecond = second.floor_plans.map(normPlan).filter((p) => p && !firstSet.has(p));
  if (!onlySecond.length) return null;
  const seen = new Set(layouts.filter((x): x is string => !!x).map(normPlan));
  const used = onlySecond.filter((p) => seen.has(p));
  if (!used.length) return null;
  return { firstPlans: first.floor_plans.map(normPlan), secondPlans: onlySecond, usedPlans: used, roomJoMin: second.room_jo_min ?? null, floorAreaMin: second.floor_area_min ?? null };
}

/** 第二の段の間取りの言い方（例「1K（洋室5帖以上）」） */
/**
 * 2026-12-03 作業員A（C の測り 37c9da0a・統括役の頼み）: 文に「洋室5帖以上」（on）・「洋室8畳以上」（off）が出て、採点で作り事になった。
 *   竹内さんの決め（12/02 午後）「読んだ帖数は文に書かない」の線＝送る部屋が広さの条件に合うかは確かめていない（帖数は確認）ので、
 *   AIX の材料では第二の段を間取りの字だけで言い、広さは「条件がある・合うかは確かめていない」の事実だけにする（数字を材料に出さない）。
 *   広さの条件の字そのもの（お客様の言い方）は元の字の行（condWordsNote）に残る＝条件の説明としては書ける
 */
export function secondPlanLabel(u: TierTwoUse): string {
  return u.usedPlans.join("・");
}
/** 第二の段に広さの条件があるか（数字は出さない） */
export function secondSizeNote(u: TierTwoUse): string {
  return u.roomJoMin || u.floorAreaMin ? "（第二の段には広さの条件があるが、送る部屋が合うかは確かめていない＝帖数・㎡は文に書かない）" : "";
}
/** 段の1行（conditionTiersLine）から広さの数字（洋室N帖以上・N㎡以上）を落とす */
export function stripSizeNumbers(line: string): string {
  return String(line ?? "")
    .replace(/[・、]?(?:洋室)?\s*\d+(?:\.\d+)?\s*(?:帖|畳|㎡)(?:以上|以下)?/g, "")
    .replace(/（\s*）/g, "")
    .replace(/[・、]{2,}/g, "・");
}

/** widen の③（広げた条件の説明文）に足す材料の1行（事実だけ・言い回しの手本は提案タブ）。使っていなければ "" */
export function tiersReasonGuidance(u: TierTwoUse | null): string {
  if (!u) return "";
  const first = u.firstPlans.join("・") || "ご希望の間取り";
  return `間取り：第一の段（${first}）のお部屋だけでは少なかったため、第二の段（${secondPlanLabel(u)}）のお部屋も併せて送る（事実）${secondSizeNote(u)}。間取りの字は今の字のまま（作らない）。②の条件は【今回実際に検索した条件】のまま`;
}

/** ①お客様の元の字（フォームの答え・強さつき）。フォームから作った段の時だけ（列から作った段は今の材料と同じなので出さない） */
export function condWordsNote(t: ConditionTiers | null | undefined): string {
  if (!t || t.source !== "form" || !Array.isArray(t.parts) || !t.parts.length) return "";
  const seen = new Set<string>();
  const bits: string[] = [];
  // 2026-12-02 21時 統括役: 条件の段が同じ項目で「元の字の一部」と「元の字の全部」を別の部品にする（D の 66d8d9402 の area）→ 一部の方は書かない（同じ字を2回見せない）
  const covered = (p: (typeof t.parts)[number]) => !!p.text && t.parts.some((q) => q !== p && q.item === p.item && !!q.text && q.text !== p.text && q.text.includes(p.text));
  for (const p of t.parts) {
    const key = `${p.item}|${p.text}`;
    if (seen.has(key) || !p.text || covered(p)) continue;
    seen.add(key);
    bits.push(`${ITEM_JA[p.item] ?? p.item}「${p.text}」${p.strength !== "first" ? `（${STRENGTH_JA[p.strength] ?? p.strength}）` : ""}`);
  }
  // 2026-12-02 夜 作業員A（C の物差し: on で ng に触れる行 24→49）: 区切りは「、」・多くて5つ（長い1行で詰め込まない）
  return bits.length ? `【お客様の元の字（ヒアリングの答え）】${bits.slice(0, 5).join("、")}` : "";
}

/** ②エリアの基準（お客様の言い方と、基準の駅・分）。基準が読めた時だけ */
export function areaAnchorNote(t: ConditionTiers | null | undefined): string {
  const a = t?.area;
  if (!a?.plan?.summary) return "";
  const head = a.plan.summary.split("｜")[0].replace(/\s*\d+駅$/, "").trim();
  const extra = a.plan.extra ? [...new Set([...a.plan.extra.wards.map((w) => w.replace(/^大阪市/, "")), ...a.plan.extra.stations])].slice(0, 3).join("、") : "";
  if (!head) return "";
  return `【エリアの基準（事実）】お客様の言い方「${a.raw}」＝基準: ${head}${extra ? `｜足した場所: ${extra}` : ""}`;
}

/** 材料の欄に足す事実の1行（理由の材料・条件の作文はしない） */
export function tiersReasonNote(u: TierTwoUse | null, tiersLine: string): string {
  if (!u || !tiersLine) return "";
  return `【条件の段（第二の段でも探した理由の材料・②の条件は【今回実際に検索した条件】が正）】${stripSizeNumbers(tiersLine)}｜今回は第二の段の${secondPlanLabel(u)}のお部屋も入っている${secondSizeNote(u)}`;
}

/** お客様1人の段（PROPERTY_CONDITION_TIERS off・行が無い時は null）。物件オススメの広さの照らし（recommend-rooms-jo）とも同じ読み */
export async function loadTiersForCustomer(sb: SupabaseClient, id: string): Promise<ConditionTiers | null> {
  const srv = await import("./condition-tiers-server");
  if (!srv.conditionTiersOn()) return null;
  const { data } = await sb.from("property_customers")
    .select("id, parent_customer_id, desired_area, floor_plan, rent_min, rent_max, building_age, walk_minutes, initial_cost_limit, move_in_time, preferences, ng_points, floor_area_min")
    .eq("id", id).maybeSingle();
  return data ? srv.loadConditionTiers(sb, data as never) : null;
}

/**
 * 2026-12-02 夜 作業員A（連携の地図 pickup.area_extra_reason・AIX_PICKUP_AREA_EXTRA_REASON 既定 off）:
 *   竹内さんは足した場所の物件を入れた時に一言添える（例「〇〇区となりますが〇〇に近く人気エリアなので含めさせて」）。
 *   お客様の「〜も・なども」で足した場所（area-want の plan.extra）に、今回送る物件が何件入っているかを事実の1行で渡す（言い回しは書かない）
 */
const normWardName = (w: string) => String(w ?? "").normalize("NFKC").replace(/^大阪府/, "").replace(/^大阪市/, "").trim();
export function areaExtraNote(t: ConditionTiers | null | undefined, wards: ReadonlyArray<string | null | undefined>): string {
  const extra = t?.area?.plan?.extra?.wards ?? [];
  if (!extra.length || !wards.length) return "";
  const set = new Set(extra.map(normWardName).filter(Boolean));
  const counts = new Map<string, number>();
  for (const w of wards) { const n = normWardName(String(w ?? "")); if (n && set.has(n)) counts.set(n, (counts.get(n) ?? 0) + 1); }
  if (!counts.size) return "";
  const bits = [...counts].map(([w, n]) => `${w} ${n}件`).join("、");
  return `【足した場所の物件（事実）】${bits}（お客様の言い方「${t?.area?.raw ?? ""}」で足した場所・基準の範囲の外）`;
}

/**
 * 2026-12-02 夜 作業員A（連携の地図 recommend.tier_fit・pickup の束・AIX_TIER_FIT_LINE 既定 off）:
 *   D の tierFitOf（物件が第何の段に合うか）を、AIX の文の材料の事実の1行にする。帖数・㎡の読んだ数字は出さない（竹内さんの答え 12/02 午後）
 */
export function tierFitSummary(t: ConditionTiers | null | undefined, layouts: ReadonlyArray<string | null | undefined>): string {
  if (!t || !Array.isArray(t.tiers) || t.tiers.length < 2) return ""; // 段が1つなら「第一に合う」だけで材料にならない
  const counts = new Map<TierFitCode, number>();
  for (const l of layouts) {
    if (!l) continue;
    for (const c of tierFitOf(t.tiers, { plan: l }).codes) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  if (!counts.size) return "";
  const order: TierFitCode[] = ["TIER_1", "TIER_2", "JO_UNKNOWN", "TIER_NONE"];
  const bits = order.filter((c) => counts.has(c)).map((c) => `${TIER_FIT_JA[c]} ${counts.get(c)}件`);
  return `【今回の物件と条件の段（事実）】${bits.join("、")}`;
}

export type TiersReason = { guidance: string; note: string; used: boolean; words: string; anchor: string; extra: string; fit: string };
const NONE: TiersReason = { guidance: "", note: "", used: false, words: "", anchor: "", extra: "", fit: "" };

/**
 * 物件ピックアップした の時に段を読んで理由の材料を返す（スイッチ off・お客様の行が無い・段が無い・失敗は空）。
 * deps は試験用（読みと1行の差し替え）
 */
export async function pickupTiersReasonFor(
  sb: SupabaseClient,
  o: { action: string; customerId: string | null | undefined; layouts: ReadonlyArray<string | null | undefined>; conversationId?: string | null; snap?: Record<string, unknown>; wards?: ReadonlyArray<string | null | undefined>; sentLayouts?: ReadonlyArray<string | null | undefined> },
  deps?: { load?: (sb: SupabaseClient, customerId: string) => Promise<ConditionTiers | null>; lineOf?: (t: ConditionTiers | null) => string },
): Promise<TiersReason> {
  if (o.action !== "property_send" || !o.customerId) return NONE;
  try {
    const load = deps?.load ?? loadTiersForCustomer;
    const lineOf = deps?.lineOf ?? (await import("./condition-tiers")).conditionTiersLine;
    const t = await load(sb, String(o.customerId));
    const u = tierTwoUsed(t, o.layouts);
    const r: TiersReason = { guidance: tiersReasonGuidance(u), note: tiersReasonNote(u, lineOf(t)), used: !!u, words: pickupCondWordsOn() ? condWordsNote(t) : "", anchor: pickupAreaAnchorOn() ? areaAnchorNote(t) : "", extra: pickupAreaExtraReasonOn() ? areaExtraNote(t, o.wards ?? []) : "", fit: aixTierFitLineOn() ? tierFitSummary(t, o.sentLayouts ?? o.layouts) : "" };
    if (t && o.snap) o.snap.condition_tiers_reason = { used: r.used, second: u?.usedPlans ?? [], words: r.words.length, anchor: r.anchor.length, extra: r.extra.length, fit: r.fit.length }; // 送った記録（conditions_snapshot）に残す・中身は間取りの字だけ
    if (t) console.log(JSON.stringify({ tag: "aix:pickup-tiers-reason", conversationId: o.conversationId ?? null, used: r.used, second: u?.usedPlans ?? [] }));
    return r;
  } catch (e) {
    console.warn("[pickup-tiers-reason] 段を読めなかった（無しで続ける）:", e instanceof Error ? e.message : String(e));
    return NONE;
  }
}
