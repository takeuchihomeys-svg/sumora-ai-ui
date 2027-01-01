// scripts/audit-fact-root.ts — 本番の見張りの文の外れのうち「事実が違う」番の根を数える（台帳 #2221・#2217 の事実の層・LLM 0・DB は読むだけ・--write の時だけ quality_daily へ・夜だけ）
//
// 2027-01-01 作業員W1（app/lib/fact-root.ts の書面・統括役の頼み）: 番は 30日の見張り（verdict partial／different・文の判定 text_verdict あり・verdict_detail.facts に種類がある）。
//   文（下書き・スタッフの文・会話・書き手の材料）は手元で字を読み直すだけで、出力にも json にも値と本文を入れない（見張りの行 id・会話の頭8字・種類・根だけ）。
//   読む物（軽い読み＝30日の事実の違いの番は 20〜30番）: line_watch_turns・その会話の messages（番の最後のお客様の発言まで・4日より前も）・sent_properties・viewing_history・
//   conversations（名前と呼び方）・ai_reply_examples（書き手の材料とブレインの方向・番〜スタッフの送信＋30分の一番近い行）。
//   出す物: 朝の1枚の行（全員・竹内さん・fact_diff の番だけ）・--json（既定 <exam-cache>/fact-root/<日>.json）・--write（夜だけ・quality_daily fact_root:* の scope takeuchi／all）
// 実行: npx tsx --env-file=.env.local scripts/audit-fact-root.ts [--days=30] [--json[=<出力>]] [--write]
import { createClient } from "@supabase/supabase-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { examCacheRoot } from "./lib/llm-cassette";
import { isTestConversation } from "../app/lib/test-conversations";
import { factRootsOf, factRootTally, factRootLinesOf, factRootQdRows, type FactRootItem } from "../app/lib/fact-root";
import { factRootInputOf, type FrExample, type FrMsg, type FrRecords, type FrWatchRow } from "./lib/fact-root-prod";

const arg = (k: string) => process.argv.find((a) => a === `--${k}` || a.startsWith(`--${k}=`));
const val = (k: string) => { const a = arg(k); return a && a.includes("=") ? a.slice(a.indexOf("=") + 1) : undefined; };
const D = 86_400_000;
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const jstHour = (ms: number) => new Date(ms + 9 * 3_600_000).getUTCHours();
const SOURCE = "scripts/audit-fact-root.ts";
const chunks = <T,>(xs: readonly T[], n: number): T[][] => { const out: T[][] = []; for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n)); return out; };

type WatchRaw = Omit<FrWatchRow, "facts"> & { facts: FrWatchRow["facts"]; fact_diff: string | null; staff_writer: string | null; verdict: string | null };

async function main() {
  const now = Date.now();
  const days = Math.max(1, Math.min(60, Math.floor(Number(val("days") ?? 30)) || 30));
  const h = jstHour(now), daytime = h >= 9 && h < 22;
  if (daytime && arg("write")) { console.error(`9〜22時は --write をしない（今 ${h}時）`); process.exitCode = 2; return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const fromIso = new Date(now - days * D).toISOString();

  const { data: wr, error: we } = await fetchAllRowsResult<WatchRaw>((f, t) => sb.from("line_watch_turns")
    .select("id, conversation_id, customer_turn_at, customer_last_at, staff_first_at, draft_last, draft_first, draft_versions, draft_first_at, staff_texts, staff_aix, verdict, facts:verdict_detail->facts, fact_diff:verdict_detail->>fact_diff, staff_writer:verdict_detail->>staff_writer")
    .gte("customer_turn_at", fromIso).in("verdict", ["partial", "different"]).not("verdict_detail->>text_verdict", "is", null).order("id").range(f, t) as never, { max: 3_000, label: "line_watch_turns（事実の根）" });
  if (we) throw new Error(`line_watch_turns: ${we.message}`);
  const hasFact = (r: WatchRaw) => ["conflict", "draftOnly", "staffOnly"].some((k) => Array.isArray((r.facts as Record<string, unknown> | null)?.[k]) && ((r.facts as Record<string, unknown[]>)[k]).length > 0);
  const rows = (wr ?? []).filter((r) => !isTestConversation(r.conversation_id) && hasFact(r));
  const convs = [...new Set(rows.map((r) => r.conversation_id))];
  const maxLast = Math.max(...rows.map((r) => Date.parse(r.staff_first_at ?? r.customer_last_at ?? r.customer_turn_at)).filter(Number.isFinite), now - days * D) + 3_600_000;
  const untilIso = new Date(maxLast).toISOString();

  // 会話・記録・書き手の材料（会話ごとに読む）
  const msgs = new Map<string, FrMsg[]>(), recs = new Map<string, FrRecords>(), exs = new Map<string, Array<FrExample & { at: string }>>();
  for (const c of convs) recs.set(c, { sent: [], viewings: [], names: [] });
  for (const ch of chunks(convs, 10)) {
    const m = await fetchAllRowsResult<FrMsg & { conversation_id: string }>((f, t) => sb.from("messages").select("conversation_id, sender, text, created_at").in("conversation_id", ch).lt("created_at", untilIso).order("id").range(f, t) as never, { max: 40_000, label: "messages（事実の根）" });
    if (m.error) throw new Error(`messages: ${m.error.message}`);
    for (const x of m.data ?? []) { const a = msgs.get(x.conversation_id) ?? []; a.push(x); msgs.set(x.conversation_id, a); }
    const s = await sb.from("sent_properties").select("conversation_id, property_name, room_no, rent, sent_at").in("conversation_id", ch).range(0, 4999);
    if (s.error) throw new Error(`sent_properties: ${s.error.message}`);
    for (const x of (s.data ?? []) as Array<FrRecords["sent"][number] & { conversation_id: string }>) (recs.get(x.conversation_id)!.sent as unknown[]).push(x);
    const v = await sb.from("viewing_history").select("conversation_id, scheduled_date, scheduled_time, property_name, created_at").in("conversation_id", ch).range(0, 4999);
    if (v.error) throw new Error(`viewing_history: ${v.error.message}`);
    for (const x of (v.data ?? []) as Array<FrRecords["viewings"][number] & { conversation_id: string }>) (recs.get(x.conversation_id)!.viewings as unknown[]).push(x);
    const n = await sb.from("conversations").select("id, customer_name, call_name").in("id", ch);
    if (n.error) throw new Error(`conversations: ${n.error.message}`);
    for (const x of (n.data ?? []) as Array<{ id: string; customer_name: string | null; call_name: string | null }>) (recs.get(x.id)!.names as unknown[]).push(x.customer_name, x.call_name);
    const e = await sb.from("ai_reply_examples").select("conversation_id, created_at, sent_at, mats:reply_context_snapshot->>materials, scm:reply_context_snapshot->>sceneMaterials, lsh:reply_context_snapshot->>lastStaffMsgHead, bdir:reply_context_snapshot->>brainReplyDirection")
      .in("conversation_id", ch).gte("created_at", fromIso).lt("created_at", untilIso).range(0, 4999);
    if (e.error) throw new Error(`ai_reply_examples: ${e.error.message}`);
    for (const x of (e.data ?? []) as Array<FrExample & { conversation_id: string; created_at: string; sent_at: string | null }>) { const a = exs.get(x.conversation_id) ?? []; a.push({ ...x, at: x.sent_at ?? x.created_at }); exs.set(x.conversation_id, a); }
  }
  const exOf = (r: WatchRaw): FrExample | null => {
    const lo = Date.parse(r.customer_turn_at), ref = Date.parse(r.staff_first_at ?? r.customer_turn_at), hi = ref + 30 * 60_000;
    let best: (FrExample & { at: string }) | null = null, bd = Infinity;
    for (const x of exs.get(r.conversation_id) ?? []) { const t = Date.parse(x.at); if (t < lo || t > hi) continue; const d = Math.abs(t - ref); if (d < bd) { bd = d; best = x; } }
    return best;
  };

  type Out = { id: number; conv8: string; takeuchi: boolean; factDiff: boolean; linked: boolean; items: FactRootItem[]; skipped?: string };
  const outs: Out[] = [];
  for (const r of rows) {
    const ex = exOf(r);
    const x = factRootInputOf(r, msgs.get(r.conversation_id) ?? null, recs.get(r.conversation_id) ?? null, ex);
    const base = { id: Number(r.id), conv8: r.conversation_id.slice(0, 8), takeuchi: r.staff_writer === "takeuchi", factDiff: r.fact_diff === "true", linked: !!ex };
    if (!x) { outs.push({ ...base, items: [], skipped: "no_draft_or_staff" }); continue; }
    outs.push({ ...base, items: factRootsOf(x) });
  }
  const tAll = factRootTally(outs.map((o) => o.items));
  const tDiff = factRootTally(outs.filter((o) => o.factDiff).map((o) => o.items));
  const tTk = factRootTally(outs.filter((o) => o.takeuchi).map((o) => o.items));
  console.log(`事実の違いの根（${jstDay(now - days * D)}〜${jstDay(now)}・LLM 0・値と本文は出さない）: 事実の種類がある文の外れ ${rows.length}番（fact_diff ${outs.filter((o) => o.factDiff).length}・竹内さん ${outs.filter((o) => o.takeuchi).length}・書き手の材料に結べた ${outs.filter((o) => o.linked).length}・読めない ${outs.filter((o) => o.skipped).length}）`);
  for (const l of factRootLinesOf(tDiff, { label: "fact_diff の番（食い違いが金額・日時・物件）" })) console.log(l);
  for (const l of factRootLinesOf(tAll, { label: "事実の種類がある番の全部（片側・名前も）" })) console.log(l);
  for (const l of factRootLinesOf(tTk, { label: "竹内さんの番" })) console.log(l);

  const j = arg("json");
  if (j) {
    const out = j.includes("=") ? resolve(j.slice(j.indexOf("=") + 1)) : join(examCacheRoot(), "fact-root", `${jstDay(now)}.json`);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify({ v: "fact-root@1", built_at: new Date(now).toISOString(), days, tally: { all: tAll, factDiff: tDiff, takeuchi: tTk }, rows: outs }));
    console.log(`json: ${out}`);
  }
  if (arg("write")) {
    const day = jstDay(now - D);
    const q = [...factRootQdRows(tTk, { day, scope: "takeuchi", source: SOURCE, extra: { days } }), ...factRootQdRows(tAll, { day, scope: "all", source: SOURCE, extra: { days } })];
    const { error } = await sb.from("quality_daily").upsert(q, { onConflict: "day,metric,scope" });
    if (error) { console.error(`quality_daily: ${error.message}`); process.exitCode = 1; } else console.log(`quality_daily: ${q.length}行（${day}）`);
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
