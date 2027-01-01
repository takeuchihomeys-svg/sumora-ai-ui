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
import { factRootsOf, factRootTally, factRootLinesOf, factRootQdRows, factRootOwnedBy, factRootOwnedQdRows, FACT_ROOT_TITLE_HEAD, FACT_ROOT_JA, type FactRootItem } from "../app/lib/fact-root";
import { ownedDaysOf, type LedgerItem } from "../app/lib/miss-layer";
import { factRootGapTypesOf, foundationGapLinesOf, foundationGapNightOf, foundationGapQdRow } from "../app/lib/foundation-gap";
import { factRootInputOf, type FrExample, type FrMsg, type FrRecords, type FrWatchRow } from "./lib/fact-root-prod";
import { classifyMiss, isTextMiss, MISS_CAUSE_JA, type MissCause, type MissRow } from "../app/lib/line-watch-miss-cause";

const arg = (k: string) => process.argv.find((a) => a === `--${k}` || a.startsWith(`--${k}=`));
const val = (k: string) => { const a = arg(k); return a && a.includes("=") ? a.slice(a.indexOf("=") + 1) : undefined; };
const D = 86_400_000;
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const jstHour = (ms: number) => new Date(ms + 9 * 3_600_000).getUTCHours();
const SOURCE = "scripts/audit-fact-root.ts";
const chunks = <T,>(xs: readonly T[], n: number): T[][] => { const out: T[][] = []; for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n)); return out; };

type WatchRaw = Omit<FrWatchRow, "facts"> & { facts: FrWatchRow["facts"]; fact_diff: string | null; staff_writer: string | null; verdict: string | null; scene_key: string | null; vd: Record<string, unknown> | null };

async function main() {
  const now = Date.now();
  const days = Math.max(1, Math.min(60, Math.floor(Number(val("days") ?? 30)) || 30));
  const h = jstHour(now), daytime = h >= 9 && h < 22;
  if (daytime && arg("write")) { console.error(`9〜22時は --write をしない（今 ${h}時）`); process.exitCode = 2; return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const fromIso = new Date(now - days * D).toISOString();

  const { data: wr, error: we } = await fetchAllRowsResult<WatchRaw>((f, t) => sb.from("line_watch_turns")
    .select("id, conversation_id, customer_turn_at, customer_last_at, staff_first_at, draft_last, draft_first, draft_versions, draft_first_at, staff_texts, staff_aix, verdict, scene_key, vd:verdict_detail, facts:verdict_detail->facts, fact_diff:verdict_detail->>fact_diff, staff_writer:verdict_detail->>staff_writer")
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
    // 2027-01-01 作業員W1（supabase-limit-guard の赤・自分の #2221 の書き方）: 1回の .range(0, 4999) は静かに切れる形＝fetchAllRowsResult で id の順に全部読む
    const s = await fetchAllRowsResult<FrRecords["sent"][number] & { conversation_id: string }>((f, t) => sb.from("sent_properties").select("conversation_id, property_name, room_no, rent, sent_at").in("conversation_id", ch).order("id").range(f, t) as never, { max: 20_000, label: "sent_properties", enabled: true });
    if (s.error) throw new Error(`sent_properties: ${s.error.message}`);
    for (const x of (s.data ?? []) as Array<FrRecords["sent"][number] & { conversation_id: string }>) (recs.get(x.conversation_id)!.sent as unknown[]).push(x);
    const v = await fetchAllRowsResult<FrRecords["viewings"][number] & { conversation_id: string }>((f, t) => sb.from("viewing_history").select("conversation_id, scheduled_date, scheduled_time, property_name, created_at").in("conversation_id", ch).order("id").range(f, t) as never, { max: 20_000, label: "viewing_history", enabled: true });
    if (v.error) throw new Error(`viewing_history: ${v.error.message}`);
    for (const x of (v.data ?? []) as Array<FrRecords["viewings"][number] & { conversation_id: string }>) (recs.get(x.conversation_id)!.viewings as unknown[]).push(x);
    const n = await sb.from("conversations").select("id, customer_name, call_name").in("id", ch);
    if (n.error) throw new Error(`conversations: ${n.error.message}`);
    for (const x of (n.data ?? []) as Array<{ id: string; customer_name: string | null; call_name: string | null }>) (recs.get(x.id)!.names as unknown[]).push(x.customer_name, x.call_name);
    const e = await fetchAllRowsResult<FrExample & { conversation_id: string; created_at: string; sent_at: string | null }>((f, t) => sb.from("ai_reply_examples").select("conversation_id, created_at, sent_at, mats:reply_context_snapshot->>materials, scm:reply_context_snapshot->>sceneMaterials, lsh:reply_context_snapshot->>lastStaffMsgHead, bdir:reply_context_snapshot->>brainReplyDirection")
      .in("conversation_id", ch).gte("created_at", fromIso).lt("created_at", untilIso).order("id").range(f, t) as never, { max: 20_000, label: "ai_reply_examples", enabled: true });
    if (e.error) throw new Error(`ai_reply_examples: ${e.error.message}`);
    for (const x of (e.data ?? []) as Array<FrExample & { conversation_id: string; created_at: string; sent_at: string | null }>) { const a = exs.get(x.conversation_id) ?? []; a.push({ ...x, at: x.sent_at ?? x.created_at }); exs.set(x.conversation_id, a); }
  }
  const exOf = (r: WatchRaw): FrExample | null => {
    const lo = Date.parse(r.customer_turn_at), ref = Date.parse(r.staff_first_at ?? r.customer_turn_at), hi = ref + 30 * 60_000;
    let best: (FrExample & { at: string }) | null = null, bd = Infinity;
    for (const x of exs.get(r.conversation_id) ?? []) { const t = Date.parse(x.at); if (t < lo || t > hi) continue; const d = Math.abs(t - ref); if (d < bd) { bd = d; best = x; } }
    return best;
  };

  type Out = { id: number; conv8: string; takeuchi: boolean; factDiff: boolean; linked: boolean; items: FactRootItem[]; skipped?: string; cause?: { off: MissCause; on: MissCause } };
  const outs: Out[] = [];
  for (const r of rows) {
    const ex = exOf(r);
    const x = factRootInputOf(r, msgs.get(r.conversation_id) ?? null, recs.get(r.conversation_id) ?? null, ex);
    const base = { id: Number(r.id), conv8: r.conversation_id.slice(0, 8), takeuchi: r.staff_writer === "takeuchi", factDiff: r.fact_diff === "true", linked: !!ex };
    if (!x) { outs.push({ ...base, items: [], skipped: "no_draft_or_staff" }); continue; }
    const items = factRootsOf(x);
    // 2027-01-01 #2221 ①: 今の原因の分け（classifyMiss）と、食い違いを根で分け直した分け（LINE_WATCH_MISS_CAUSE_FACT_ROOT=on の形）を並べる
    const mr: MissRow = { scene_key: r.scene_key, verdict: r.verdict, draft_last: r.draft_last, staff_texts: r.staff_texts as MissRow["staff_texts"], staff_aix: r.staff_aix as MissRow["staff_aix"], verdict_detail: r.vd };
    const cause = isTextMiss(mr) ? { off: classifyMiss(mr, { factRootMode: "off" }).cause, on: classifyMiss(mr, { factRoots: items, factRootMode: "on" }).cause } : undefined;
    outs.push({ ...base, items, ...(cause ? { cause } : {}) });
  }
  /** 原因の分けの数（off＝今の分け・on＝根で分け直した分け）と移り変わり */
  const causeTable = (xs: readonly Out[]) => {
    const c = xs.filter((o) => o.cause);
    const cnt = (k: "off" | "on") => Object.fromEntries((Object.keys(MISS_CAUSE_JA) as MissCause[]).map((m) => [m, c.filter((o) => o.cause![k] === m).length]).filter(([, n]) => Number(n) > 0));
    const moves: Record<string, number> = {};
    for (const o of c) if (o.cause!.off !== o.cause!.on) { const k = `${o.cause!.off} → ${o.cause!.on}`; moves[k] = (moves[k] ?? 0) + 1; }
    return { turns: c.length, off: cnt("off"), on: cnt("on"), moves };
  };
  const causeAll = causeTable(outs), causeTk = causeTable(outs.filter((o) => o.takeuchi));
  const causeLines = (t: ReturnType<typeof causeTable>, label: string) => [
    `- 原因の分け（${label}・返信の道の文の外れのうち事実の種類がある ${t.turns}番）: 今の分け ${Object.entries(t.off).map(([k, n]) => `${k} ${n}`).join("・") || "—"} ／ 根で分け直す（スイッチ on の形）${Object.entries(t.on).map(([k, n]) => `${k} ${n}`).join("・") || "—"}`,
    `    移り変わり: ${Object.entries(t.moves).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・") || "なし"}`,
  ];
  const tAll = factRootTally(outs.map((o) => o.items));
  const tDiff = factRootTally(outs.filter((o) => o.factDiff).map((o) => o.items));
  const tTk = factRootTally(outs.filter((o) => o.takeuchi).map((o) => o.items));
  console.log(`事実の違いの根（${jstDay(now - days * D)}〜${jstDay(now)}・LLM 0・値と本文は出さない）: 事実の種類がある文の外れ ${rows.length}番（fact_diff ${outs.filter((o) => o.factDiff).length}・竹内さん ${outs.filter((o) => o.takeuchi).length}・書き手の材料に結べた ${outs.filter((o) => o.linked).length}・読めない ${outs.filter((o) => o.skipped).length}）`);
  for (const l of factRootLinesOf(tDiff, { label: "fact_diff の番（食い違いが金額・日時・物件）" })) console.log(l);
  for (const l of factRootLinesOf(tAll, { label: "事実の種類がある番の全部（片側・名前も）" })) console.log(l);
  for (const l of factRootLinesOf(tTk, { label: "竹内さんの番" })) console.log(l);
  // 2027-01-01 #2221 問3: 土台の穴の型（土台が無い・取り切れていない・材料に載らない × 種類・会話 id8）＝晩の仕事 foundation-gap-ledger.ts が台帳へ写す（既定 on・止める時は REACH_GAP_FOUNDATION=off）
  const gapTypes = factRootGapTypesOf(outs);
  for (const l of foundationGapLinesOf(gapTypes, { label: "本番の土台の穴（事実の根）" })) console.log(l);
  for (const l of causeLines(causeAll, "全員")) console.log(l);
  for (const l of causeLines(causeTk, "竹内さん")) console.log(l);

  const j = arg("json");
  if (j) {
    const out = j.includes("=") ? resolve(j.slice(j.indexOf("=") + 1)) : join(examCacheRoot(), "fact-root", `${jstDay(now)}.json`);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify({ v: "fact-root@1", built_at: new Date(now).toISOString(), days, tally: { all: tAll, factDiff: tDiff, takeuchi: tTk }, missCause: { all: causeAll, takeuchi: causeTk }, rows: outs }));
    console.log(`json: ${out}`);
  }
  // 一番多い根の台帳の行（読むだけ・【線】fact_root:top_owned_days ≧ 7）
  const { data: items, error: itemsErr } = await fetchAllRowsResult<LedgerItem>((f, t) => sb.from("work_items").select("id, stage, owner, title, forecast_leaf")
    .or(`title.like."${FACT_ROOT_TITLE_HEAD}%",forecast_leaf.like."fact_root/%"`).order("id").range(f, t) as never, { max: 2_000, label: "work_items（事実の根の行）" });
  if (itemsErr) { console.error(`work_items: ${itemsErr.message}`); process.exitCode = 1; }
  const led = items ?? [];
  const ownAll = factRootOwnedBy(tAll.top, led), ownTk = factRootOwnedBy(tTk.top, led);
  const ownJa = (t: typeof tAll, o: LedgerItem | null) => (t.top ? `${FACT_ROOT_JA[t.top.root]} → ${o ? `#${o.id}（${o.owner}）` : "台帳の行なし"}` : "—");
  console.log(`- 一番多い根の台帳の行: 全員 ${ownJa(tAll, ownAll)}／竹内さん ${ownJa(tTk, ownTk)}`);
  if (arg("write")) {
    const day = jstDay(now - D);
    const { data: hist } = await fetchAllRowsResult<{ day: string; value: number | null }>((f, t) => sb.from("quality_daily").select("day, value").eq("metric", "fact_root:top_owned").eq("scope", "all")
      .gte("day", jstDay(now - 60 * D)).order("day").range(f, t) as never, { max: 200, label: "quality_daily（fact_root:top_owned）" });
    const ownedDays = ownedDaysOf(day, !!ownAll, (hist ?? []).map((x) => ({ day: String(x.day).slice(0, 10), value: x.value == null ? null : Number(x.value) })));
    const q = [...factRootQdRows(tTk, { day, scope: "takeuchi", source: SOURCE, owned: ownTk ? { id: ownTk.id, owner: ownTk.owner } : null, extra: { days, missCause: causeTk } }),
      ...factRootQdRows(tAll, { day, scope: "all", source: SOURCE, owned: ownAll ? { id: ownAll.id, owner: ownAll.owner } : null, extra: { days, missCause: causeAll } }),
      ...factRootOwnedQdRows({ day, scope: "all", owned: !!ownAll, days: ownedDays, source: SOURCE, detail: ownAll ? { id: ownAll.id, owner: ownAll.owner, root: tAll.top?.root ?? null } : { root: tAll.top?.root ?? null } }),
      foundationGapQdRow({ day: foundationGapNightOf(now), source: "fact_root", types: gapTypes, script: SOURCE, extra: { days } })];
    const { error } = await sb.from("quality_daily").upsert(q, { onConflict: "day,metric,scope" });
    if (error) { console.error(`quality_daily: ${error.message}`); process.exitCode = 1; } else console.log(`quality_daily: ${q.length}行（${day}）`);
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
