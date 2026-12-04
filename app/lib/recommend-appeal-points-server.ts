// app/lib/recommend-appeal-points-server.ts（サーバー専用・読むだけ）— AIX 物件オススメ（🌟）の訴求の材料を集めて注記にする
//   物件の事実: 売上サポの行（summary_text・pdf_text・terms・equipment）→ recommendation-snapshot-server.factsFromPickup／savedFactsFromPickup
//   お客様の希望: property_customers の条件欄＋画面が渡したお客様の発言（recommendation-gaps.customerWants）
//   広げた軸: 判定の札（reason_codes）。作り方は recommend-appeal-points.ts（純）
import { noteWriterMark } from "@/app/lib/writer-mark";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildAppealPoints, buildAppealPointsNote, recommendAppealPointsEnabled, type AppealPoints } from "@/app/lib/recommend-appeal-points";
import { customerWants } from "@/app/lib/recommendation-gaps";
import type { CandidateFacts } from "@/app/lib/candidate-facts";

export type AppealPickupRow = { summary_text: string | null; pdf_text: string | null; terms?: unknown; reason_codes?: string[] | null; room_no?: string | null; equipment?: unknown };

export async function loadRecommendAppealNote(
  db: SupabaseClient,
  input: { row: AppealPickupRow | null; propertyCustomerId: string | null | undefined; recentMessages?: unknown },
): Promise<{ note: string; points: AppealPoints | null }> {
  // 2026-12-02 夕 作業員A（連携の地図 recommend.rooms_jo・AIX_RECOMMEND_ROOMS_JO 既定 off）: 間取り図の読みで「段の広さの条件に合うか」の判定だけを足す
  //   （竹内さんの答え 12/02 午後: 読んだ帖数は文に書かない・判定にだけ使う・読めない時は「帖数は確認」）。訴求の材料（RECOMMEND_APPEAL_POINTS）とは別のスイッチ
  const base = await loadAppealBase(db, input);
  // 2026-12-02 夜 作業員A（AIX_TIER_FIT_LINE）: この物件の間取り（売上サポの行の読み＝pickup-send-facts と同じ）を段の照らしに渡す
  const planOf = input.row ? (await import("@/app/lib/pickup-send-facts")).parsePickupFact(input.row as never).layout : null;
  const rooms = await (await import("@/app/lib/recommend-rooms-jo")).recommendRoomsJoNote(db, input.row ? { ...(input.row as { id?: string | null; image_facts?: unknown }), floor_plan: planOf } : null, input.propertyCustomerId ?? null);
  // 2026-12-02 夜 作業員A（AIX_PROPERTY_FACTS_LINE 既定 off・C の物差しで物件オススメの事実の載る率 16%）: この物件の資料の事実を話題ごとに並べて足す（選ばない・作らない）
  let factsLine = "";
  try {
    const pf = await import("@/app/lib/property-facts-line");
    if (pf.propertyFactsLineOn() && input.row) {
      const { factsFromPickup, savedFactsFromPickup } = await import("@/app/lib/recommendation-snapshot-server");
      const rowFacts = { ...factsFromPickup(input.row as never), ...savedFactsFromPickup(input.row as never) } as CandidateFacts;
      // 2026-12-02 夜 作業員A（AIX_PROPERTY_FACTS_IMAGE 既定 off）: AIX ツールが一度読んだ資料の画像の行から設備の言葉だけ足す（新しい読みは呼ばない・数字は取らない）
      const r0 = input.row as { image_lines?: unknown; image_facts?: unknown; image_analysis?: unknown };
      factsLine = pf.propertyFactsLines(pf.propertyFactsImageOn() ? pf.withImageEquipment(rowFacts, pf.imageEquipmentOf(r0.image_lines, r0.image_facts, r0.image_analysis)) : rowFacts);
    }
  } catch (e) { console.warn("[recommend-appeal-points] 資料の事実の行を作れない（無しで続ける）:", e instanceof Error ? e.message : String(e)); }
  const extra = `${rooms}${factsLine}`;
  return extra ? { note: `${base.note}${extra}`, points: base.points } : base;
}

async function loadAppealBase(
  db: SupabaseClient,
  input: { row: AppealPickupRow | null; propertyCustomerId: string | null | undefined; recentMessages?: unknown },
): Promise<{ note: string; points: AppealPoints | null }> {
  if (!recommendAppealPointsEnabled() || !input.row) return { note: "", points: null };
  try {
    const { factsFromPickup, savedFactsFromPickup } = await import("@/app/lib/recommendation-snapshot-server");
    const facts = { ...factsFromPickup(input.row as never), ...savedFactsFromPickup(input.row as never) } as CandidateFacts;
    let pc: Record<string, any> | null = null;
    if (input.propertyCustomerId) {
      const { data } = await db.from("property_customers").select("rent_max, floor_plan, walk_minutes, building_age, initial_cost_limit, pet, move_in_time, floor_area_min, preferences, ng_points, other_requests, additional_conditions").eq("id", input.propertyCustomerId).maybeSingle();
      pc = (data as Record<string, any> | null) ?? null;
    }
    const msgs = Array.isArray(input.recentMessages)
      ? (input.recentMessages as Array<{ sender?: string | null; role?: string | null; text?: string | null; content?: string | null }>)
        .filter((m) => m && (m.sender === "customer" || m.role === "customer" || m.role === "user")).map((m) => String(m.text ?? m.content ?? ""))
      : [];
    const wants = customerWants({ conditions: pc as never, messages: msgs });
    const points = buildAppealPoints(facts, wants, { rentMax: pc?.rent_max ?? null, walkMax: pc?.walk_minutes ?? null, ageMax: pc?.building_age ?? null, sqmMin: pc?.floor_area_min ?? null }, { reasonCodes: input.row.reason_codes ?? null });
    const note = buildAppealPointsNote(points);
    if (note) noteWriterMark("appeal_points"); // 2026-12-01 作業員A（書き手の印・記録だけ）
    return { note, points };
  } catch (e) {
    console.warn("[recommend-appeal-points] 材料を作れない（画像だけで続ける）:", e instanceof Error ? e.message : String(e));
    return { note: "", points: null };
  }
}
