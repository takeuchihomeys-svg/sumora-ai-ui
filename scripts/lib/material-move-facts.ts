// scripts/lib/material-move-facts.ts — #747 の新しい物差し（app/lib/material-used-move.ts）に渡す、番ごとの材料の中身と実際の一手を DB から組み直す（読むだけ・LLM なし）
//
// 2026-12-21 作業員W2（統括役の頼み）: 判断の記録（digest）には材料の行の文が残っていない（印 mtk と長さだけ）。そこで材料の中身を、その番の時刻より前の記録から
//   決まった手順で組み直す（situation-summary.nowFulfillableOf の近似）:
//     確認済み＝その番の前 7日にお客様へ送った物件（sent_properties・delivery が shared でない）
//     見積済み＝その番より前の estimate_records の物件／見積を作れる＝確認済みで見積済みでない
//     確認が要る＝前 21日にお客様が物件（URL・物件の資料・画面の写真）を送り、その後にこちらの 物件確認した が無い（名前は分からないので「持ち込み」の1件）
//     送れる新しい候補＝その番の時点で作られていて、まだ送っていない・切れていない property_pickups がある
//   了承の材料＝その番の前の通（古い順）を repeat-brain-align.ackFormFacts に通した物（材料の行を作る時と同じ関数）。
//   実際の一手＝その番の後 24時間の内の最初のこちらの通（文）・AIX ならその前後 3分の aix_usage_logs の種類。
import type { SupabaseClient } from "@supabase/supabase-js";
import { ackFormFacts } from "../../app/lib/repeat-brain-align";
import type { ActualMove, AckFacts, NowFulfillableFacts } from "../../app/lib/material-used-move";

const DAY = 864e5;
const BROUGHT = /https?:\/\/|物件名|【(?:物件の資料|物件の画面|物件の写真|間取り図)/;

export type TurnMove = { move: ActualMove; writer: string | null; at: string } | null;

/** その番の後 24時間の内の最初のこちらの通（無ければ null） */
export async function actualMoveAfter(sb: SupabaseClient, conv: string, atIso: string): Promise<TurnMove> {
  const t = Date.parse(atIso);
  const { data: m } = await sb.from("messages").select("created_at, text, is_aix_generated, staff_writer").eq("conversation_id", conv).eq("sender", "staff").gt("created_at", atIso).lt("created_at", new Date(t + DAY).toISOString()).order("created_at").limit(1);
  const x = ((m ?? []) as Array<{ created_at: string; text: string | null; is_aix_generated: boolean | null; staff_writer: string | null }>)[0];
  if (!x) return null;
  let aix = "";
  if (x.is_aix_generated) {
    const xt = Date.parse(x.created_at);
    const { data: a } = await sb.from("aix_usage_logs").select("aix_type").eq("conversation_id", conv).gte("created_at", new Date(xt - 180_000).toISOString()).lte("created_at", new Date(xt + 180_000).toISOString()).limit(1);
    aix = String(((a ?? []) as Array<{ aix_type: string | null }>)[0]?.aix_type ?? "").split("/")[0] || "aix_unknown";
  }
  return { move: { aix, text: String(x.text ?? "") }, writer: x.staff_writer, at: x.created_at };
}

const nm = (r: { property_name?: string | null; room_no?: string | null }) => `${String(r.property_name ?? "").trim()}${r.room_no ? ` ${String(r.room_no).trim()}` : ""}`.trim();

/** 今すぐ果たせる物の近似（その番の時刻 atIso より前の記録だけ） */
export async function nowFulfillableAt(sb: SupabaseClient, conv: string, atIso: string): Promise<NowFulfillableFacts> {
  const t = Date.parse(atIso);
  const [sp, er, pk, cm, ax] = await Promise.all([
    sb.from("sent_properties").select("property_name, room_no, sent_at, delivery, source").eq("conversation_id", conv).lt("sent_at", atIso).gte("sent_at", new Date(t - 7 * DAY).toISOString()).limit(300),
    sb.from("estimate_records").select("property_name, room_no, created_at").eq("conversation_id", conv).lt("created_at", atIso).limit(100),
    sb.from("property_pickups").select("created_at, sent_at, expired_at").eq("conversation_id", conv).lt("created_at", atIso).limit(300),
    sb.from("messages").select("text, created_at").eq("conversation_id", conv).eq("sender", "customer").lt("created_at", atIso).gte("created_at", new Date(t - 21 * DAY).toISOString()).order("created_at", { ascending: false }).limit(60),
    sb.from("aix_usage_logs").select("aix_type, created_at").eq("conversation_id", conv).lt("created_at", atIso).gte("created_at", new Date(t - 21 * DAY).toISOString()).limit(200),
  ]);
  const sent = ((sp.data ?? []) as Array<{ property_name: string | null; room_no: string | null; delivery: string | null; source: string | null }>)
    .filter((r) => r.delivery !== "shared" && r.source !== "line_group" && r.property_name);
  const confirmed = [...new Set(sent.map(nm))];
  const estNames = new Set(((er.data ?? []) as Array<{ property_name: string | null; room_no: string | null }>).map((r) => String(r.property_name ?? "").trim()).filter(Boolean));
  const estimated = confirmed.filter((n) => [...estNames].some((e) => e && n.startsWith(e)));
  const estimateReady = confirmed.filter((n) => !estimated.includes(n));
  const pickupReady = ((pk.data ?? []) as Array<{ sent_at: string | null; expired_at: string | null }>)
    .some((r) => (!r.sent_at || Date.parse(r.sent_at) > t) && (!r.expired_at || Date.parse(r.expired_at) > t));
  const brought = ((cm.data ?? []) as Array<{ text: string | null; created_at: string }>).find((m) => BROUGHT.test(String(m.text ?? "")));
  const checkedAfter = brought && ((ax.data ?? []) as Array<{ aix_type: string | null; created_at: string }>).some((a) => String(a.aix_type ?? "").startsWith("property_check_result") && a.created_at > brought.created_at);
  return { confirmed, estimateReady, estimated, needCheck: brought && !checkedAfter ? ["（持ち込み）"] : [], pickupReady };
}

/** 了承の材料（その番の前の通・古い順 → ackFormFacts） */
export async function ackFactsAt(sb: SupabaseClient, conv: string, atIso: string): Promise<AckFacts | null> {
  const { data } = await sb.from("messages").select("sender, text, created_at").eq("conversation_id", conv).lte("created_at", atIso).order("created_at", { ascending: false }).limit(30);
  const asc = ((data ?? []) as Array<{ sender: string; text: string | null; created_at: string }>).reverse();
  const f = ackFormFacts(asc);
  return f ? { family: f.family, customer: f.customer, topics: f.topics } : null;
}
