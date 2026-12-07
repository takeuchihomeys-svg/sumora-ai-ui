// scripts/audit-new-arrival-room-only.ts — 売上サポの🆕新着の⑤（送った物件で外す）を、NEW_ARRIVAL_SENT_ROOM_ONLY の off（建物で外す）と
//   on（こちらが前に送った同じ部屋だけ外す・物件確認した は外す元にしない）で過去の「通す」の行に当てて比べる（読むだけ・LLM なし・2026-12-06 作業員A）
//   ⑤ 以外の決まり（未読・72時間・未送信）は過去の行では今と違うので見ない＝「⑤ の答えが変わる行」を数える。送った記録はその行が届く前の物だけ使う。
//   画面には件数と、変わった行の「建物名の頭 12字・号室 → 外した元の行の届け方・号室」だけを出す（お客様の名前・会話の id は出さない）
//   実行: npx tsx --env-file=.env.local scripts/audit-new-arrival-room-only.ts [--days=30] [--samples=40]
import { createClient } from "@supabase/supabase-js";
import { hitsSentBuilding, hitsOurSentRoom, ourSentRoomIndex, isCheckResultSend, type SentBuilding } from "../app/lib/new-arrivals";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
type Pick = { id: number; created_at: string; property_customer_id: string | null; conversation_id: string | null; property_name: string | null; room_no: string | null };
type Sent = SentBuilding & { conversation_id: string | null; property_customer_id: string | null; sent_at: string; delivery: string | null };

async function readAll<T>(mk: (a: number, b: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>, max = 20000): Promise<T[]> {
  const out: T[] = [];
  for (let a = 0; a < max; a += 1000) {
    const { data, error } = await mk(a, a + 999);
    if (error) throw new Error(error.message);
    if (!data?.length) break;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
  const days = Number(arg("days", "30"));
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  const picks = await readAll<Pick>((a, b) => sb.from("property_pickups").select("id, created_at, property_customer_id, conversation_id, property_name, room_no")
    .eq("verdict", "pass").gte("created_at", since).order("id", { ascending: true }).range(a, b));
  // 送った記録は窓の前も要る（前に送った部屋）。一覧の API と同じ「お客様に届いた行」の線
  const sentSince = new Date(Date.now() - (days + 90) * 86400_000).toISOString();
  const sent = await readAll<Sent>((a, b) => sb.from("sent_properties").select("conversation_id, property_customer_id, property_name, room_no, channel, source, sent_at, delivery")
    .gte("sent_at", sentSince).or("delivery.eq.customer,and(delivery.is.null,source.neq.line_group)").order("id", { ascending: true }).range(a, b));
  const byConv = new Map<string, Sent[]>(), byPc = new Map<string, Sent[]>();
  for (const s of sent) {
    if (s.conversation_id) { const x = byConv.get(s.conversation_id) ?? []; x.push(s); byConv.set(s.conversation_id, x); }
    if (s.property_customer_id) { const x = byPc.get(s.property_customer_id) ?? []; x.push(s); byPc.set(s.property_customer_id, x); }
  }
  let n = 0, offEx = 0, onEx = 0, freed = 0, newlyEx = 0;
  const why: Record<string, number> = {};
  const samples: string[] = [], newlySamples: string[] = [];
  for (const p of picks) {
    const pool = new Set<Sent>([...(p.conversation_id ? byConv.get(p.conversation_id) ?? [] : []), ...(p.property_customer_id ? byPc.get(p.property_customer_id) ?? [] : [])]);
    const before = [...pool].filter((s) => s.sent_at < p.created_at);
    n++;
    const off = hitsSentBuilding(p.property_name, before);
    const on = hitsOurSentRoom(p, ourSentRoomIndex(before));
    if (off) offEx++;
    if (on) onEx++;
    if (off && !on) {
      freed++;
      const hits = before.filter((s) => hitsSentBuilding(p.property_name, [s]));
      const ours = hits.filter((s) => !isCheckResultSend(s));
      const k = ours.length === 0 ? "物件確認した だけ"
        : !String(p.room_no ?? "").trim() ? "新着の側の号室が無い"
        : ours.every((s) => !String(s.room_no ?? "").trim()) ? "送った側の号室が無い"
        : "同じ建物の別の部屋";
      why[k] = (why[k] ?? 0) + 1;
      if (samples.length < Number(arg("samples", "40"))) {
        samples.push(`  [${k}] ${String(p.property_name ?? "").slice(0, 12)} ${p.room_no ?? "-"} ← ${hits.slice(0, 3).map((s) => `${s.channel ?? s.source ?? "?"}:${String(s.property_name ?? "").slice(0, 12)} ${s.room_no || "-"}`).join(" ／ ")}`);
      }
    }
    if (!off && on) { newlyEx++; if (newlySamples.length < 20) newlySamples.push(`  ${String(p.property_name ?? "").slice(0, 12)} ${p.room_no ?? "-"}`); }
  }
  console.log(`直近${days}日の「通す」の行 ${n}件・⑤で外れる: off ${offEx}件 → on ${onEx}件`);
  console.log(`off で外れ on で新着に戻る ${freed}件: ${Object.entries(why).map(([k, v]) => `${k} ${v}`).join("・")}`);
  console.log(`off で外れず on で外れる ${newlyEx}件（建物名の線が違う物・0 が望ましい）`);
  if (samples.length) console.log(`── 戻る行の例\n${samples.join("\n")}`);
  if (newlySamples.length) console.log(`── on だけで外れる行の例\n${newlySamples.join("\n")}`);
})().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
