// app/lib/brain-pickup-tiers.ts — 物件出しの番のブレインに、条件の段（第一・第二・エリアの駅の一覧・要確認）を1行で渡す部品
//
// 2026-12-02 作業員A（竹内さん「今から優先しておこなう」・統括役の頼み）:
//   作業員D の condition-tiers（app/lib/condition-tiers.ts・condition-tiers-server.ts）は API と拡張の検索には届いていたが、
//   ブレインの物件検索統括の材料には届いていなかった。その1行（conditionTiersLine・事実だけ・お客様への文ではない）を物件検索統括の下に足す。
//   ■ スイッチは D と同じ PROPERTY_CONDITION_TIERS（既定 off）。別の名前にしない理由: ブレインが見る段と拡張が実際に検索する段がずれないように
//     （片方だけ on だと「第二で探す」とブレインが読んでも検索は1段のまま、になる）。off の間は loadConditionTiers が null を返し、ここは "" を返す。
//   ■ 印 material_marks.condition_tiers＝渡した1行の字数（渡した番だけ）。
//   ■ brain-core には呼び出しの1行だけ（制御の流れの上限・if/try はここに置く）。読みは会話1つ＋お客様の発言 最新40通（loadConditionTiers の軽い読み）。
//   ■ 2026-12-27 作業員W1（#1759 柱4・CONDITION_MAP_LINE 既定 off）: 段の1行の後に、条件の地図の切れている葉の1行（condition-map-brain）を足す。
//     段のスイッチ（PROPERTY_CONDITION_TIERS）とは別（段の読みが off・失敗でも足す）。off の時は今までと同じ文字列を返す。印は condition_map。
import type { SupabaseClient } from "@supabase/supabase-js";
import { type ConditionTiers } from "./condition-tiers";
import { tiersReadyForPickup } from "./tiers-ready-initial-cost";
import { ackFormFacts } from "./repeat-brain-align";
import { stagedOn, STAGE_OFF } from "./switch-stage";

/** この番に読んだ段（会話ごと・同じ番の後の判定 tiersKeepPropertyAix が読み直さずに使う。古い物は捨てる） */
const TIERS_SEEN = new Map<string, { t: ConditionTiers | null; at: number }>();
const TIERS_SEEN_MAX = 200;
const TIERS_SEEN_TTL_MS = 10 * 60_000;
function rememberTiers(conversationId: string | undefined, t: ConditionTiers | null) {
  if (!conversationId) return;
  TIERS_SEEN.set(conversationId, { t, at: Date.now() });
  if (TIERS_SEEN.size > TIERS_SEEN_MAX) { const k = TIERS_SEEN.keys().next().value; if (k !== undefined) TIERS_SEEN.delete(k); }
}
export function tiersSeenFor(conversationId: string | undefined, now = Date.now()): ConditionTiers | null {
  const e = conversationId ? TIERS_SEEN.get(conversationId) : undefined;
  return e && now - e.at <= TIERS_SEEN_TTL_MS ? e.t : null;
}

type Env = Record<string, string | undefined>;
export const brainTiersKeepPickupAixOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("BRAIN_TIERS_KEEP_PICKUP_AIX", env, STAGE_OFF);
/** 2026-12-30 作業員W1（#598 ③・統括役 12/30 の OK の書面）: 探す今の番（印 ack_pickup_search_now）のブレインの物件の AIX を all_reply から守る（段階で読む・既定 off） */
export const allReplyKeepSearchNowOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("ALL_REPLY_KEEP_SEARCH_NOW", env, STAGE_OFF);

/**
 * 2026-12-02 夕 作業員A（q547・q549・D の見つけ・BRAIN_TIERS_KEEP_PICKUP_AIX 既定 off）:
 *   本質は AIX:property_send で正しいのに、最後の aix_follows_contract（rule all_reply）が返信に書き換えていた。
 *   書き換えを止める keepBrainPropertyAix は「ピックアップの道の1行を渡した番」（ACK_PICKUP_AIX_PATH）だけだった。
 *   条件の段から「探せる条件（エリア・家賃・間取りが第一にあり要確認でない）」が揃っていて、お客様の番が探す約束への了承だけ（条件つきでない）なら、ブレインの物件の AIX を残す。
 *   竹内さんの決め（12/02 19時台・直接）: 送れる候補の記録が無い時（手で探す時）でも、条件が揃っていればお礼の番は【物件ピックアップした】の AIX
 *   （11/26「揃っていれば AIX」の明確化）＝ pickupReady は見ない（引数は記録のため残す）
 *   brain-core は今までの値（given）を渡すだけ＝ off の時は今までと同じ値を返す。
 *
 * 2026-12-30 作業員W1（台帳 #598 ③・統括役 12/30 の OK の書面・ALL_REPLY_KEEP_SEARCH_NOW 既定 off）:
 *   ACK_PICKUP_SEARCH_NOW（12/01）は「探す約束の後のお礼だけ・条件そろい」の番に【物件ピックアップした】の1行をブレインに渡し、4-3 の下げの条件にも入っている。
 *   ところがこの守り（keepBrainPropertyAix）は道の1行（given）と条件の段（上の BRAIN_TIERS_KEEP_PICKUP_AIX）しか見ておらず、
 *   ブレインがお礼だけの番で依頼を none と書いた回は ① all_reply が返信に戻していた（届いた部品が出口で上書きされる型・根本の③）。
 *   試験の8日（全答え 1,604・片方だけ材料の欠けを除く）: 印 ack_pickup_search_now の 123 のうち all_reply で返信に下げた 9 は正解が全部 AIX（合格 0）・
 *   AIX のまま 103 は全部合格（q089・q351・q706・q710・q782）。決め 1f03674d（竹内さん 12/02 お礼だけの番は条件が揃えば【物件ピックアップした】）・P0 9eb6aa9c。
 *   ■ 順番: 今までの2つ（given・条件の段）を先に見る＝ on でも今までの印（tiers_keep_pickup_aix）は1つも変わらない。足すのは守りが無かった番だけ（印 search_now_keep_aix）。
 *   ■ 守るのはブレイン自身の aix が物件の AIX の時だけ（alignAixToContract の今の条件のまま・ここは true を返すだけ）。
 *   ■ brain-core は今ある呼び出しの物に欄 searchNow（ackPickupSearchNowRec）を1つ渡すだけ（if・const・try を足さない）。off の時は今までと同じ値。
 */
export function tiersKeepPropertyAix(
  i: { given: boolean; messagesNewestFirst: ReadonlyArray<{ sender: string; text: string | null; created_at?: string | null }>; pickupReady: boolean | null; conversationId?: string; tiers?: ConditionTiers | null; /** 2026-12-30 作業員W1（#598 ③）: ACK_PICKUP_SEARCH_NOW が物件ピックアップと読んだ番（brain-core の ackPickupSearchNowRec） */ searchNow?: boolean },
  marks?: Record<string, number>,
  env?: Env,
): boolean {
  if (i.given) return true;
  if (tiersKeepByTiers(i, marks, env)) return true;
  return searchNowKeepAix(i.searchNow, marks, env);
}

/** 2026-12-30 作業員W1（#598 ③）: 探す今の番の守り（on で searchNow の時だけ true・印 search_now_keep_aix）。off・searchNow でない時は false＝今まで通り */
export function searchNowKeepAix(searchNow: boolean | undefined, marks?: Record<string, number>, env?: Env): boolean {
  if (searchNow !== true || !allReplyKeepSearchNowOn(env)) return false;
  if (marks) marks.search_now_keep_aix = 1;
  return true;
}

/** 条件の段の守り（2026-12-02 夕 作業員A の中身そのまま・12/30 に tiersKeepPropertyAix から分けただけ） */
function tiersKeepByTiers(
  i: { messagesNewestFirst: ReadonlyArray<{ sender: string; text: string | null; created_at?: string | null }>; conversationId?: string; tiers?: ConditionTiers | null },
  marks?: Record<string, number>,
  env?: Env,
): boolean {
  if (!brainTiersKeepPickupAixOn(env)) return false;
  try {
    const t = i.tiers !== undefined ? i.tiers : tiersSeenFor(i.conversationId);
    // 2026-12-10 作業員L2（竹内さんの決め 12/10・TIERS_READY_INITIAL_COST_NO_RENT 既定 off）: エリア・間取り・初期費用が揃えば家賃が無くても探せる（tiers-ready-initial-cost.ts・off は今まで通り）
    const rd = tiersReadyForPickup(t, env);
    if (!t || !rd.ready) return false;
    const f = ackFormFacts([...i.messagesNewestFirst].reverse());
    if (!f || f.customer !== "了承だけ" || f.family !== "探す" || f.conditional) return false;
    if (marks) { marks.tiers_keep_pickup_aix = 1; if (rd.by) marks.tiers_ready_no_rent = 1; }
    return true;
  } catch { return false; }
}

export type TiersMarks = Record<string, number> | ((k: string, n: number) => void);

/** 材料の1行（先頭の改行つき）。段が無い・空の時は "" */
export function pickupTiersMaterialText(line: string): string {
  const s = (line ?? "").trim();
  return s ? `\n【物件出しの条件の段（お客様の答えから・事実だけ。第一で探し、第一で少ない時は第二の段で広げる。要確認は決めつけずに確かめる）】\n${s}` : "";
}

function putMark(marks: TiersMarks | undefined, n: number, key = "condition_tiers") {
  if (!marks || n <= 0) return;
  if (typeof marks === "function") marks(key, n);
  else marks[key] = n;
}

/**
 * 1人のお客様の段を読んで材料の1行を返す（スイッチ off・お客様の行が無い・失敗は ""）。
 * row は brain-core の property_customers の行（id は無いので customerId と合わせる）。
 */
export async function brainPickupTiersMaterial(
  sb: SupabaseClient,
  customerId: string | null | undefined,
  row: Record<string, unknown> | null | undefined,
  marks?: TiersMarks,
  conversationId?: string,
  deps?: { load?: (sb: SupabaseClient, row: never) => Promise<ConditionTiers | null>; lineOf?: (t: ConditionTiers | null) => string; conditionMap?: Parameters<typeof import("./condition-map-brain").brainConditionMapMaterial>[5] },
): Promise<string> {
  if (!customerId || !row) return "";
  const tiersPart = async (): Promise<string> => {
  try {
    const load = deps?.load ?? (await import("./condition-tiers-server")).loadConditionTiers;
    const lineOf = deps?.lineOf ?? (await import("./condition-tiers")).conditionTiersLine;
    const t = await load(sb, { ...row, id: customerId } as never);
    rememberTiers(conversationId, t);
    const text = pickupTiersMaterialText(lineOf(t));
    if (text) {
      putMark(marks, text.length);
      // 2027-01-02 作業員W2（#2253 Q4 の残り・#1202）: フォームの後の発言の築年数・広さを1行に添えた番だけの印（turn_line は CONDITION_TIERS_TURN_AGE_SIZE が on の時だけ
      //   condition-tiers-server.withTurnAgeSize が書く＝off では立たない）。condition_tiers の字数は off でも立つので、スイッチの効きを分けられなかった
      if (t?.turn_line) putMark(marks, 1, "tiers_turn_age_size");
      console.log(JSON.stringify({ tag: "brain:condition-tiers", conversationId: conversationId ?? null, tiers: t?.tiers?.length ?? 0, unsure: t?.unsure?.length ?? 0, source: t?.source ?? null }));
    }
    return text;
  } catch (e) {
    console.warn("[brain-pickup-tiers] 段を読めなかった（無しで続ける）:", e instanceof Error ? e.message : String(e));
    return "";
  }
  };
  const conditionMapPart = async (): Promise<string> => {
    try { return await (await import("./condition-map-brain")).brainConditionMapMaterial(sb, customerId, row, marks, conversationId, deps?.conditionMap); } catch { return ""; }
  };
  return (await tiersPart()) + (await conditionMapPart());
}
