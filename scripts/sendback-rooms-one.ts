// scripts/sendback-rooms-one.ts — 1つの会話で「お客様が送り返した部屋」を再生する（読むだけ・LLM なし・/api/sendback-rooms と同じ読みと当て方）
//   2026-12-10 作業員L2（竹内さん 19:40・はるか effba46a の4部屋）。出力は物件名・号室・時刻・売上サポの行の id だけ（お客様の文は出さない）
// 実行: npx tsx --env-file=<鍵のある .env> scripts/sendback-rooms-one.ts --conv=<会話 id>
import { createClient } from "@supabase/supabase-js";
import { sendbackRoomsOf, latestSendbackItemCount, sendbackPreselectKeys, type SendbackSent } from "../app/lib/sendback-rooms";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
const conv = process.argv.find((a) => a.startsWith("--conv="))?.slice(7) ?? "";

(async () => {
  if (!/^[0-9a-f-]{36}$/i.test(conv)) throw new Error("--conv=<会話 id>");
  const since = new Date(Date.now() - 60 * 86400_000).toISOString();
  const { data: cv } = await sb.from("conversations").select("property_customer_id").eq("id", conv).maybeSingle();
  const pcId = (cv as { property_customer_id?: string | null } | null)?.property_customer_id ?? null;
  const byConvOrPc = pcId ? `conversation_id.eq.${conv},property_customer_id.eq.${pcId}` : `conversation_id.eq.${conv}`;
  const [pk, sp, ms] = await Promise.all([
    sb.from("property_pickups").select("id, property_name, room_no, sent_at, status").or(byConvOrPc).gte("created_at", since).is("expired_at", null).limit(200),
    sb.from("sent_properties").select("property_name, room_no, delivery, source").or(byConvOrPc).gte("sent_at", since).limit(200),
    sb.from("messages").select("text, created_at").eq("conversation_id", conv).eq("sender", "customer").gte("created_at", since).like("text", "%【物件の資料】%").order("created_at", { ascending: false }).limit(60),
  ]);
  type Pk = { id: number; property_name: string | null; room_no: string | null; sent_at: string | null; status: string | null };
  const pickups = (pk.data ?? []) as Pk[];
  const sent: SendbackSent[] = [
    ...pickups.filter((p) => p.sent_at || p.status === "sent").map((p) => ({ name: p.property_name, room: p.room_no, pickupId: p.id })),
    ...((sp.data ?? []) as Array<{ property_name: string | null; room_no: string | null; delivery: string | null; source: string | null }>)
      .filter((s) => s.delivery === "customer" || (s.delivery == null && s.source !== "line_group")).map((s) => ({ name: s.property_name, room: s.room_no })),
  ];
  const msgs = ((ms.data ?? []) as Array<{ text: string | null; created_at: string }>).map((m) => ({ text: m.text, at: m.created_at }));
  const rooms = sendbackRoomsOf(sent, msgs, pickups.map((p) => ({ name: p.property_name, room: p.room_no, pickupId: p.id })));
  const latestItems = latestSendbackItemCount(msgs);
  console.log(`会話 ${conv.slice(0, 8)}: 送った ${sent.length}・資料の発言 ${msgs.length}・一番新しいまとまりの資料 ${latestItems}・当たった部屋 ${rooms.length}`);
  for (const r of rooms) console.log(`  ${r.latest ? "★" : " "} ${r.name} ${r.room ?? ""}｜${r.at.slice(0, 16)}｜売上サポの行 ${r.pickupIds.join(",") || "なし"}｜key ${r.keys.length}`);
  console.log(`先に選ぶ（見積書の枠 3）: ${sendbackPreselectKeys(rooms, latestItems, 3).length}件／（枠 4）: ${sendbackPreselectKeys(rooms, latestItems, 4).length}件`);
})().catch((e) => { console.error(e); process.exit(1); });
