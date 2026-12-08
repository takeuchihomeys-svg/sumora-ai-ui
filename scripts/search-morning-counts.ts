// scripts/search-morning-counts.ts — 物件検索の毎朝の3つの数を quality_daily に書く（作業員D・2026-12-08 夜・LLM なし・決まりは app/lib/search-morning-counts.ts）
//   ① 5件未満・0件で終わった検索 ② スタッフがエリアを広げて探し直した数 ③ 拡張が出した物件とスタッフが送った物件の重なり
//   読み: 前の日（JST）の search_audits・スタッフの LINE の文・送った物件と直前14日の拡張の物件（その日の分だけ・軽い）。毎朝の1枚（scripts/self-improve.ts）が呼ぶ
//   npx tsx --env-file=.env.local scripts/search-morning-counts.ts [--day=2026-12-07] [--write] [--json]
import { supabase } from "../app/lib/supabase-server";
import { abandonedOf, fewResultsOf, staffAreaWidenOf, auditAreaWidenPairsOf, sentOverlapOf, searchMorningRows, searchMorningLine, OVERLAP_WINDOW_DAYS, type AuditRow, type SentRow, type PickupRow } from "../app/lib/search-morning-counts";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? null;
const write = process.argv.includes("--write");
const jstDay = (ms: number) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);

async function pages<T>(q: (from: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let f = 0; f < 20000; f += 1000) { const { data, error } = await q(f); if (error) throw new Error(error.message); const d = (data ?? []) as T[]; out.push(...d); if (d.length < 1000) break; }
  return out;
}

(async () => {
  const day = arg("day") ?? jstDay(Date.now() - 864e5);
  const from = new Date(`${day}T00:00:00+09:00`).toISOString();
  const to = new Date(Date.parse(from) + 864e5).toISOString();
  // 検索は前の日＋続きの検索を見るため翌日の朝まで（組の後ろ）
  const audits = await pages<AuditRow>((f) => supabase.from("search_audits").select("id, created_at, status, trigger, property_customer_id, is_wide, intended, result, cause_key, steps, filled").gte("created_at", from).lt("created_at", new Date(Date.parse(to) + 864e5).toISOString()).order("id").range(f, f + 999));
  const dayAudits = audits.filter((r) => r.created_at < to);
  const msgs = await pages<{ conversation_id: string; text: string | null }>((f) => supabase.from("messages").select("conversation_id, text").eq("sender", "staff").gte("created_at", from).lt("created_at", to).not("text", "is", null).order("id").range(f, f + 999));
  const sent = await pages<SentRow>((f) => supabase.from("sent_properties").select("property_customer_id, property_name, room_no, sent_at, pickup_id, channel, delivery, source").eq("channel", "pickup").eq("delivery", "customer").gte("sent_at", from).lt("sent_at", to).range(f, f + 999));
  const custIds = [...new Set(sent.map((s) => s.property_customer_id).filter((x): x is string => !!x))];
  const pickups: PickupRow[] = [];
  for (let i = 0; i < custIds.length; i += 100) {
    const { data, error } = await supabase.from("property_pickups").select("id, property_customer_id, property_name, room_no, created_at").in("property_customer_id", custIds.slice(i, i + 100)).gte("created_at", new Date(Date.parse(from) - OVERLAP_WINDOW_DAYS * 864e5).toISOString()).lt("created_at", to).limit(5000);
    if (error) throw new Error(error.message);
    pickups.push(...((data ?? []) as PickupRow[]));
  }
  const few = fewResultsOf(dayAudits);
  const widen = staffAreaWidenOf(msgs);
  const pairs = auditAreaWidenPairsOf(audits.filter((r) => r.created_at < to || audits.some((a) => a.created_at < to && a.property_customer_id === r.property_customer_id)));
  const overlap = sentOverlapOf(sent, pickups);
  const rows = searchMorningRows({ few, widen, pairs, overlap, abandoned: abandonedOf(dayAudits) });
  console.log(searchMorningLine(day, rows));
  if (process.argv.includes("--json")) console.log(JSON.stringify({ day, rows }));
  if (write) {
    const { error } = await supabase.from("quality_daily").upsert(rows.map((r) => ({ day, metric: r.metric, scope: "all", value: r.value, n: r.n, source: "scripts/search-morning-counts.ts", detail: r.detail })), { onConflict: "day,metric,scope" });
    if (error) throw new Error(`quality_daily: ${error.message}`);
    console.log(`quality_daily に ${rows.length} 行（${day}）`);
  }
})().catch((e) => { console.error(e); process.exit(1); });
