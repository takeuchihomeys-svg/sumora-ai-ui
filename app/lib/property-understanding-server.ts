// app/lib/property-understanding-server.ts — 物件ごとの理解の札（property-understanding）のスイッチと地図の読み（サーバーだけ・作業員L2・2026-12-09・台帳 #479）
//   スイッチ PROPERTY_UNDERSTAND_CARD（既定 off）。off の時は DB を読まず空＝今まで通り。
//   on の時、地図が無いお客様でも条件の欄の項目で事実・合う・外れ・読めていない欄を出す（統括役 12/09）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { loadPrefMap } from "./pref-map-use-server";
import { understandProperty, buildUnderstandingNote, type UnderstandRow } from "./property-understanding";

type Env = Record<string, string | undefined>;
export const propertyUnderstandCardOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("PROPERTY_UNDERSTAND_CARD", env, STAGE_OFF);

/** AIX【物件ピックアップした】の材料の1段（スイッチ off・行が無い・失敗は空） */
export async function propertyUnderstandingNoteFor(
  sb: SupabaseClient,
  o: { action: string; customerId: string | null | undefined; rows: ReadonlyArray<UnderstandRow>; conditionsText?: string | null; conversationId?: string | null; snap?: Record<string, unknown> },
): Promise<string> {
  if (o.action !== "property_send" || !o.rows.length || !propertyUnderstandCardOn()) return "";
  try {
    const map = await loadPrefMap(sb, o.customerId ? String(o.customerId) : null);
    const us = o.rows.map((r) => understandProperty(r, { map, conditionsText: o.conditionsText ?? null }));
    const note = buildUnderstandingNote(us);
    const counts = { props: us.length, mapped: !!map, ok: us.reduce((s, u) => s + u.why.length, 0), miss: us.reduce((s, u) => s + u.misses.length, 0), unread: us.reduce((s, u) => s + u.unread.length, 0), chars: note.length };
    if (o.snap) o.snap.property_understanding = counts; // 送った記録には数だけ（物件名・お客様の字は入れない）
    console.log(JSON.stringify({ tag: "aix:property-understanding", conversationId: o.conversationId ?? null, ...counts }));
    return note;
  } catch (e) {
    console.warn("[property-understanding] 作れなかった（無しで続ける）:", e instanceof Error ? e.message : String(e));
    return "";
  }
}
