// app/lib/prorated-rent-server.ts（サーバー専用・DB）— 日割の家賃の材料の1行（台帳 #882 ③・PRORATED_RENT_LINE・段階で読む・既定 off）
//
// 2026-11-30 作業員A（竹内さんの決定 11/29 KB 955299ea・統括役の決め）: お客様の今の番が日割を聞いている時だけ、
//   対象の部屋の管理費込みの家賃から1日あたりの額を決まった計算で出し、ブレインの材料に1行で渡す（何を書くかは書かない）。
//   家賃の出所: ① この会話で送った画像の読み取り（sent_image_properties.facts の rent・admin_fee_yen）→ ② 売上サポの資料（property_pickups.pdf_text・60日以内）。
//   対象の部屋: 主のお部屋（号室まで分かる時）→ 送った物件のうちお客様が名前を出した・引用した物件 → 直前の送付（30日で送った部屋が1つだけの時）。
//   部屋・家賃・管理費・月のどれかが読めない時は計算しない（推測で額を書かない・null）。LLM なし
import { supabase } from "@/app/lib/supabase-server";
import { stagedOn, STAGE_OFF } from "@/app/lib/switch-stage";
import { pickEquipmentTargets, type SentPropertyLite } from "@/app/lib/equipment-question";
import { parseLoose } from "@/app/lib/property-name-loose";
import { canonicalRoomNo } from "@/app/lib/room-no";
import { parseListingTerms } from "@/app/lib/listing-terms";
import { isProratedAsk, proratedMonthOf, proratedRentLine, reconcileRentSources, type RentPair } from "@/app/lib/prorated-rent";

export function proratedRentLineOn(env: Record<string, string | undefined> = process.env): boolean {
  return stagedOn("PRORATED_RENT_LINE", env, STAGE_OFF);
}

const sameRoom = (aName: string | null | undefined, aRoom: string | null | undefined, bName: string, bRoom: string | null): boolean => {
  const a = parseLoose(aName), b = parseLoose(bName);
  if (!a || !b || a.key !== b.key) return false;
  const ra = canonicalRoomNo(aRoom ?? a.room ?? ""), rb = canonicalRoomNo(bRoom ?? b.room ?? "");
  return !!ra && ra === rb;
};
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export type ProratedRentMaterial = { line: string; perDay: number; source: "sent_image" | "pickup"; estimateChecked: boolean; target: { name: string; roomNo: string | null }; mismatch?: false }
  /** 見積の記録と資料の額が合わない（1行は出さない・印 prorated_rent_mismatch だけ） */
  | { mismatch: true; line: null; target: { name: string; roomNo: string | null } };

export async function loadProratedRentLine(o: {
  conversationId: string; customerText: string; nowIso?: string;
  /** お客様の前の発言（新しい順・月や入居日を言った通を探す） */
  recentCustomer?: ReadonlyArray<{ text: string | null; at: string }>;
  target?: { name: string; roomNo: string | null } | null;
}): Promise<ProratedRentMaterial | null> {
  if (!proratedRentLineOn() || !isProratedAsk(o.customerText)) return null;
  const nowIso = o.nowIso ?? new Date().toISOString();
  const skip = (why: string) => { console.log(JSON.stringify({ tag: "prorated-rent:skip", conv: o.conversationId.slice(0, 8), why })); return null; };
  const month = proratedMonthOf([{ text: o.customerText, at: nowIso }, ...(o.recentCustomer ?? [])], nowIso);
  if (!month) return skip("no_month");
  const { data: sent } = await supabase.from("sent_image_properties").select("property_name, room_no, channel, created_at, image_url, facts")
    .eq("conversation_id", o.conversationId).order("created_at", { ascending: false }).limit(60);
  const sentRows = (sent ?? []) as Array<SentPropertyLite & { facts: Record<string, unknown> | null }>;
  let target: { name: string; roomNo: string | null } | null = o.target?.roomNo ? { name: o.target.name, roomNo: o.target.roomNo } : null;
  if (!target) {
    const picked = pickEquipmentTargets(o.customerText, sentRows, { askedAt: nowIso, max: 1 });
    const p = picked[0];
    const recentRooms = new Set(sentRows.filter((r) => Date.parse(nowIso) - Date.parse(r.created_at) <= 30 * 86_400_000).map((r) => `${parseLoose(r.property_name)?.key ?? r.property_name}|${canonicalRoomNo(r.room_no ?? "")}`));
    if (p && p.room_no && (p.by === "name" || p.by === "quote" || (p.by === "latest" && recentRooms.size === 1))) target = { name: p.property_name, roomNo: p.room_no };
  }
  if (!target?.roomNo) return skip("no_target_room");
  const t = target;
  // 額の候補: ① 送った画像の読み取り ② 売上サポの資料（家賃・管理費の両方が読めた物だけ）
  const pairs: RentPair[] = [];
  const fromSent = sentRows.find((r) => sameRoom(r.property_name, r.room_no, t.name, t.roomNo) && num(r.facts?.rent) !== null && num(r.facts?.admin_fee_yen) !== null);
  if (fromSent) pairs.push({ rentYen: num(fromSent.facts?.rent)!, adminYen: num(fromSent.facts?.admin_fee_yen)!, source: "sent_image" });
  const since = new Date(Date.parse(nowIso) - 60 * 86_400_000).toISOString();
  const [{ data: picks }, { data: ests }] = await Promise.all([
    supabase.from("property_pickups").select("property_name, room_no, pdf_text, created_at")
      .eq("conversation_id", o.conversationId).gte("created_at", since).not("pdf_text", "is", null).order("created_at", { ascending: false }).limit(60),
    // 見積の記録（その部屋の一番新しい家賃）を一番に見る（統括役の決め 11/30）
    supabase.from("estimate_records").select("property_name, room_no, rent, created_at")
      .eq("conversation_id", o.conversationId).not("rent", "is", null).lte("created_at", nowIso).order("created_at", { ascending: false }).limit(40),
  ]);
  for (const pk of (picks ?? []) as Array<{ property_name: string | null; room_no: string | null; pdf_text: string | null; created_at: string }>) {
    if (!sameRoom(pk.property_name, pk.room_no, t.name, t.roomNo)) continue;
    const lt = parseListingTerms(pk.pdf_text, { today: pk.created_at });
    if (num(lt.rentYen) !== null && (lt.rentYen as number) > 0 && num(lt.adminFeeYen) !== null) { pairs.push({ rentYen: lt.rentYen as number, adminYen: lt.adminFeeYen as number, source: "pickup" }); break; }
  }
  const est = ((ests ?? []) as Array<{ property_name: string | null; room_no: string | null; rent: number | null }>).find((e) => sameRoom(e.property_name, e.room_no, t.name, t.roomNo));
  const rc = reconcileRentSources(est?.rent ?? null, pairs);
  if (rc.kind === "mismatch") {
    console.log(JSON.stringify({ tag: "prorated-rent:mismatch", conv: o.conversationId.slice(0, 8), estimate: rc.estimateRentYen, rent: rc.pair.rentYen, admin: rc.pair.adminYen, source: rc.pair.source }));
    return { mismatch: true, line: null, target: t };
  }
  if (rc.kind === "none") return skip(rc.why);
  const r = proratedRentLine({ name: t.name, roomNo: t.roomNo, rentYen: rc.pair.rentYen, adminYen: rc.pair.adminYen, source: rc.pair.source, month, estimateChecked: rc.estimateChecked });
  if (!r) return skip("no_amount");
  return { ...r, source: rc.pair.source, estimateChecked: rc.estimateChecked, target: t };
}

/** 時間の枠つき（ブレインを待たせない）。枠を過ぎた・失敗は null＝今まで通り */
export async function loadProratedRentLineWithin(ms: number, o: Parameters<typeof loadProratedRentLine>[0]): Promise<ProratedRentMaterial | null> {
  if (!proratedRentLineOn() || !isProratedAsk(o.customerText)) return null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([loadProratedRentLine(o), new Promise<null>((res) => { timer = setTimeout(() => res(null), ms); })]);
  } catch (e) {
    console.warn("[prorated-rent] 失敗:", o.conversationId.slice(0, 8), e instanceof Error ? e.message : e);
    return null;
  } finally { if (timer) clearTimeout(timer); }
}

/**
 * 2026-12-06 作業員A（台帳 #882 の棚卸し・統括役の頼み「届いていない欄が残っていれば既定 off でつなぐ」）:
 *   日割の1行はブレインの材料（PRORATED_RENT_LINE）にしか入らず、返信の書き手（generate-reply）には届いていなかった
 *   （書き手は契約条件の網を自分で読むが、日割は網の項目に無い）。額が下書きに入っても資料の値の裏付け（materialFacts）に無いと最後の確かめで消える余地もあった。
 *   WRITER_PRORATED_RENT（段階で読む・既定 off・PRORATED_RENT_LINE も on の時だけ）: 同じ計算の1行を書き手の注記と資料の値の裏付けに渡す。印 writer_prorated_rent
 */
export function writerProratedRentOn(env: Record<string, string | undefined> = process.env): boolean {
  return stagedOn("WRITER_PRORATED_RENT", env, STAGE_OFF);
}
export async function loadProratedRentForWriter(o: {
  conversationId: string; customerText: string;
  recent?: ReadonlyArray<{ sender: string; text?: string | null; createdAt?: string }>;
  target?: { name: string; roomNo: string | null } | null;
}): Promise<{ line: string } | null> {
  if (!writerProratedRentOn()) return null;
  const recentCustomer = (o.recent ?? []).filter((m) => m.sender === "customer" && m.createdAt).map((m) => ({ text: m.text ?? null, at: m.createdAt as string }))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 30);
  const pr = await loadProratedRentLineWithin(6_000, { conversationId: o.conversationId, customerText: o.customerText, recentCustomer, target: o.target ?? null });
  return pr && !pr.mismatch && pr.line ? { line: pr.line } : null;
}
