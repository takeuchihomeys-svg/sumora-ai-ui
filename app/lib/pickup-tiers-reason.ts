// app/lib/pickup-tiers-reason.ts — AIX【物件ピックアップした】の2通目に、条件の段（D の condition-tiers）を「第二の段でも探した理由」の材料として渡す
//
// 2026-12-02 作業員A（竹内さん「今から優先」・統括役の頼み）:
//   第一の段（例 1DK）で少なく、第二の段（例 1K・洋室5帖以上）でも探して送る時に、2通目で
//   「ご希望の1DKのお部屋が少なかったため、1K（洋室5帖以上）のお部屋も含めてピックアップさせて頂きました！！」のように理由が書けるようにする。
// ■ 決め
//   ・②の条件（エリア・家賃・間取り）は今まで通り【今回実際に検索した条件】（pickup-search-facts）が正。段は理由の材料だけ（条件を作らない）
//   ・第二の段を「使った」と見るのは、今回送る物件の間取り・実際に検索した間取りに、第二の段だけの間取り（第一に無い物）が入っている時だけ。
//     入っていなければ何も足さない（第一だけで送った束に「少なかったので」を書かせない）
//   ・言い方は竹内さん本人の実送信（staff_writer=takeuchi・300日・広げた理由のある物件ピックアップした 5通を読んだ・12/02 昼）に合わせる:
//     「3口コンロの物件のみですと、物件数が少なく選択の幅が狭くなりますので、2口コンロの物件も併せてお送りさせて頂きました！！」（理由＋併せて）
//     「ご希望のご条件に合ったお部屋が現在募集御座いませんでしたので、〇〇駅のお部屋も含めてピックアップさせて頂きました！！」（理由＋含めて）
//     → 「第一（1DK）のみですと…少なく…ので、第二（1K 洋室5帖以上）も併せて」の形。「条件を広げた」の型（widen の③・expanded の欄）の1行として渡す
//   ・スイッチはブレインの側と同じ PROPERTY_CONDITION_TIERS（既定 off）。ブレイン・拡張の検索・2通目の段をずらさない
//   ・読みは loadConditionTiers（会話1つ＋お客様の発言 最新40通）。物件ピックアップした（property_send）の時だけ
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ConditionTiers } from "./condition-tiers";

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
export function secondPlanLabel(u: TierTwoUse): string {
  const extra = u.roomJoMin ? `（洋室${u.roomJoMin}帖以上）` : u.floorAreaMin ? `（${u.floorAreaMin}㎡以上）` : "";
  return `${u.usedPlans.join("・")}${extra}`;
}

/** widen の③（広げた条件の説明文）に足す1行。使っていなければ "" */
export function tiersReasonGuidance(u: TierTwoUse | null): string {
  if (!u) return "";
  const first = u.firstPlans.join("・") || "ご希望の間取り";
  return `間取り：ご希望の${first}のお部屋だけでは少ないため、${secondPlanLabel(u)}のお部屋も併せてお送りする旨。竹内さんの言い方（実送信）は「${first}のお部屋のみですと、物件数が少なく選択の幅が狭くなりますので、${secondPlanLabel(u)}のお部屋も併せてお送りさせて頂きました！！」か「〜のお部屋も含めてピックアップさせて頂きました！！」。間取りの字は今の字のまま（作らない）。②の条件は【今回実際に検索した条件】のまま`;
}

/** 材料の欄に足す事実の1行（理由の材料・条件の作文はしない） */
export function tiersReasonNote(u: TierTwoUse | null, tiersLine: string): string {
  if (!u || !tiersLine) return "";
  return `【条件の段（第二の段でも探した理由の材料・②の条件は【今回実際に検索した条件】が正）】${tiersLine}｜今回は第二の段の${secondPlanLabel(u)}のお部屋も入っている`;
}

export type TiersReason = { guidance: string; note: string; used: boolean };
const NONE: TiersReason = { guidance: "", note: "", used: false };

/**
 * 物件ピックアップした の時に段を読んで理由の材料を返す（スイッチ off・お客様の行が無い・段が無い・失敗は空）。
 * deps は試験用（読みと1行の差し替え）
 */
export async function pickupTiersReasonFor(
  sb: SupabaseClient,
  o: { action: string; customerId: string | null | undefined; layouts: ReadonlyArray<string | null | undefined>; conversationId?: string | null; snap?: Record<string, unknown> },
  deps?: { load?: (sb: SupabaseClient, customerId: string) => Promise<ConditionTiers | null>; lineOf?: (t: ConditionTiers | null) => string },
): Promise<TiersReason> {
  if (o.action !== "property_send" || !o.customerId) return NONE;
  try {
    const load = deps?.load ?? (async (s: SupabaseClient, id: string) => {
      const srv = await import("./condition-tiers-server");
      if (!srv.conditionTiersOn()) return null;
      const { data } = await s.from("property_customers")
        .select("id, parent_customer_id, desired_area, floor_plan, rent_min, rent_max, building_age, walk_minutes, initial_cost_limit, move_in_time, preferences, ng_points, floor_area_min")
        .eq("id", id).maybeSingle();
      return data ? srv.loadConditionTiers(s, data as never) : null;
    });
    const lineOf = deps?.lineOf ?? (await import("./condition-tiers")).conditionTiersLine;
    const t = await load(sb, String(o.customerId));
    const u = tierTwoUsed(t, o.layouts);
    const r: TiersReason = { guidance: tiersReasonGuidance(u), note: tiersReasonNote(u, lineOf(t)), used: !!u };
    if (t && o.snap) o.snap.condition_tiers_reason = { used: r.used, second: u?.usedPlans ?? [] }; // 送った記録（conditions_snapshot）に残す・中身は間取りの字だけ
    if (t) console.log(JSON.stringify({ tag: "aix:pickup-tiers-reason", conversationId: o.conversationId ?? null, used: r.used, second: u?.usedPlans ?? [] }));
    return r;
  } catch (e) {
    console.warn("[pickup-tiers-reason] 段を読めなかった（無しで続ける）:", e instanceof Error ? e.message : String(e));
    return NONE;
  }
}
