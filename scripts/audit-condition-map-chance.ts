// scripts/audit-condition-map-chance.ts — 条件の地図の行（CONDITION_MAP_LINE）の機会の大きさを、竹内さんの全部の番で数える晩の読み（台帳 #2038・読むだけ・LLM 0・書かない）
//
// 2026-12-29 作業員W1（柱4・#1759 ③ の続き・統括役 12/29 9時台「先に機会の大きさを数える・少なければ訳を書いて todo で止める・多ければ影の比べの案」）:
//   竹内さんの全部の番（conductor_turn_vectors の竹内さんの本線の番・7/11〜）ごとに、本番の条件の地図の行の読み
//   （condition-map-brain.brainConditionMapMaterial: 番の14日前からの検索を新しい順に12回→サイトごとの最新→切れている葉）を当て、
//   その番の竹内さんの一手（AIX の種類・返信の文のまとまり）が、ずれを直す方（探し直し・条件の確かめ）だったかを数える。数え方の正本は scripts/lib/condition-map-chance.ts。
//   ■ 読むだけ（書かない・quality_daily にも書かない）。お客様の文・名前・id は出さない（数だけ）。返信の文は分ける間だけ手元で持つ。
//   ■ 営業時間（JST 9〜22時）は回さない。手元の確かめは --force と --limit を一緒に付けた時だけ（新しい N 番だけ読む）。
//   ■ 番の型の正本（turn-row-kind・#1963 A3）: 本線（お客様の発言への一手）の行だけを数える。追客・ほかの後の行は数だけ頭の行に出す（無ければ出ない）。
//   ■ 終わりは process.exitCode（process.exit で落とさない・統括役 12/29 の決め）。
// 実行: node --env-file=<鍵のある env> <tsx> scripts/audit-condition-map-chance.ts [--limit=20 --force]
import { createClient } from "@supabase/supabase-js";
import { join } from "node:path";
import { installDbThrottle } from "./lib/db-throttle.cjs";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { isTestConversation } from "../app/lib/test-conversations";
import { TURN_ROW_SELECT, a3CountsOf, a3NoteOf, splitTurnRows, withoutTurn } from "./lib/turn-row-kind";
import {
  chanceCutsAt, chanceLines, chanceMoveOf, chanceSummaryOf, researchAfterTurn, storedModeAtTurn, type ChanceAudit, type ChanceMoveOf, type ChanceTurn, type ResearchAfter,
} from "./lib/condition-map-chance";

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const FORCE = argv.includes("--force");
const LIMIT = Math.max(0, Math.floor(Number(arg("limit", "0")) || 0));
const jstNow = () => new Date(Date.now() + 9 * 3_600_000);
const DAY = jstNow().toISOString().slice(0, 10);
const dayJstOf = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const BURST_MS = 6 * 3_600_000;

type TurnRow = { source_key: string; conversation_id: string; property_customer_id: string | null; turn_at: string; act_kind: string | null; aix_type: string | null };
type AuditRow = { property_customer_id: string | null; site: string | null; area_mode: string | null; created_at: string; customer_snapshot: Record<string, unknown> | null; intended: Record<string, unknown> | null };
type CustRow = { id: string; rent_max: unknown; floor_plan: unknown; building_age: unknown; walk_minutes: unknown; desired_area: unknown; sm: unknown };
type MsgRow = { id: string; sender: string | null; created_at: string; text: string | null; is_aix_generated: boolean | null };
const NO_MOVE: ChanceMoveOf = { move: "ほか", via: "返信:ほか", askedCutField: null };
const chunks = <T,>(xs: readonly T[], n: number): T[][] => { const out: T[][] = []; for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n)); return out; };

async function main(): Promise<void> {
  const jstHour = jstNow().getUTCHours();
  if (jstHour >= 9 && jstHour < 22 && !(FORCE && LIMIT > 0)) { console.log(`営業時間（JST ${jstHour}時）は回さない（22時以降に・手元の確かめは --force と --limit を一緒に）`); return; }
  // DB の数えと待ち（audit-rag-quality と同じ・1本ごとの待ちは既定 5／秒・数えは晩の置き場 exam-cache/db-reads に残る）
  const THR = installDbThrottle({
    env: { ...process.env, EXAM_DB_REQ_RPS: process.env.EXAM_DB_REQ_RPS ?? "5" },
    dir: String(process.env.EXAM_DB_THROTTLE_DIR ?? "").trim() || join(examCacheRoot(), "db-reads"),
    label: "audit-condition-map-chance",
  });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const t0 = Date.now();
  await THR?.pace();

  // ① 竹内さんの番（本線だけ・A3 は数だけ）
  const sel = `source_key, conversation_id, property_customer_id, turn_at, act_kind, aix_type, ${TURN_ROW_SELECT}` as const; // as const＝字の型のまま select に渡す（string に広がると行の型が GenericStringError になり tsc が落ちた・12/29 統括役）
  const read: Array<TurnRow & { turn?: unknown }> = LIMIT
    ? await (async () => {
      const { data, error } = await sb.from("conductor_turn_vectors").select(sel).eq("writer", "takeuchi").like("source_key", "msg:%").order("turn_at", { ascending: false }).limit(LIMIT);
      if (error) throw new Error(`conductor_turn_vectors: ${error.message}`);
      return ((data ?? []) as unknown as Array<TurnRow & { turn?: unknown }>).reverse();
    })()
    : await fetchAllRows<TurnRow & { turn?: unknown }>(
      (a, b) => sb.from("conductor_turn_vectors").select(sel).eq("writer", "takeuchi").like("source_key", "msg:%").order("turn_at").order("source_key").range(a, b),
      { label: "conductor_turn_vectors" },
    );
  const turnSplit = splitTurnRows(read, (r) => r.turn);
  const a3 = a3CountsOf(turnSplit);
  let testSkipped = 0;
  const turns: TurnRow[] = turnSplit.main.map(withoutTurn).filter((t) => { const test = isTestConversation(t.conversation_id); if (test) testSkipped++; return !test; });

  // ② 検索の記録（最初の1回の時刻・番のお客様の全部の回を古い順に）
  const first = await sb.from("search_audits").select("created_at").order("created_at", { ascending: true }).limit(1);
  if (first.error) throw new Error(`search_audits: ${first.error.message}`);
  const firstAuditMs = first.data?.[0]?.created_at ? Date.parse(String(first.data[0].created_at)) : Number.POSITIVE_INFINITY;
  const custIds = [...new Set(turns.map((t) => t.property_customer_id).filter((x): x is string => !!x))];
  const auditsOf = new Map<string, ChanceAudit[]>();
  let auditRows = 0;
  for (const ids of chunks(custIds, 50)) {
    const rows = await fetchAllRows<AuditRow>(
      (a, b) => sb.from("search_audits").select("property_customer_id, site, area_mode, created_at, customer_snapshot, intended").in("property_customer_id", ids).order("created_at").range(a, b),
      { label: "search_audits" },
    );
    auditRows += rows.length;
    for (const r of rows) {
      const k = String(r.property_customer_id ?? "");
      const atMs = Date.parse(r.created_at);
      if (!k || !Number.isFinite(atMs)) continue;
      const l = auditsOf.get(k) ?? [];
      l.push({ site: r.site, area_mode: r.area_mode, created_at: new Date(atMs).toISOString(), customer_snapshot: r.customer_snapshot, intended: r.intended, atMs });
      auditsOf.set(k, l);
    }
  }
  for (const l of auditsOf.values()) l.sort((x, y) => x.atMs - y.atMs);

  // ③ お客様の今の行（条件の欄と検索の形の決めだけ・名前は読まない）
  const custOf = new Map<string, CustRow>();
  for (const ids of chunks(custIds.filter((id) => auditsOf.has(id)), 50)) {
    const { data, error } = await sb.from("property_customers").select("id, rent_max, floor_plan, building_age, walk_minutes, desired_area, sm:condition_tiers->search_mode").in("id", ids);
    if (error) throw new Error(`property_customers: ${error.message}`);
    for (const c of (data ?? []) as unknown as CustRow[]) custOf.set(String(c.id), c);
  }

  // ④ 番ごとに数える（検索のある番だけ返信の文を読む）
  const out: ChanceTurn[] = [];
  const side = { textRead: 0, textMissing: 0, msgErr: 0 };
  for (const t of turns) {
    const atMs = Date.parse(t.turn_at);
    if (!Number.isFinite(atMs)) continue;
    const beforeAudits = atMs < firstAuditMs;
    const cid = t.property_customer_id ?? "";
    const audits = auditsOf.get(cid) ?? [];
    const c = custOf.get(cid) ?? null;
    const storedMode = storedModeAtTurn(c?.sm ?? null, atMs);
    const nowRow = c ? { rent_max: c.rent_max, floor_plan: c.floor_plan, building_age: c.building_age, walk_minutes: c.walk_minutes, desired_area: c.desired_area } : null;
    const cuts = chanceCutsAt(audits, atMs, storedMode, nowRow);
    let move = NO_MOVE;
    let research: ResearchAfter | null = null;
    if (!beforeAudits && cid && cuts.searched) {
      let replyText: string | null = null;
      if (t.act_kind !== "aix") {
        const { data, error } = await sb.from("messages").select("id, sender, created_at, text, is_aix_generated").eq("conversation_id", t.conversation_id).gte("created_at", t.turn_at).order("created_at").limit(40);
        if (error) side.msgErr++;
        const ms = (data ?? []) as MsgRow[];
        const sendId = t.source_key.slice(4);
        const i = ms.findIndex((m) => m.id === sendId);
        if (i >= 0) {
          const sendMs = Date.parse(ms[i].created_at);
          const burst: string[] = [];
          for (let j = i; j < ms.length; j++) {
            const m = ms[j];
            if (m.sender === "customer" || Date.parse(m.created_at) - sendMs > BURST_MS) break;
            if (!m.is_aix_generated && (m.text ?? "").trim()) burst.push(String(m.text));
          }
          replyText = burst.length ? burst.join("\n") : null;
          side.textRead++;
        } else side.textMissing++;
      }
      move = chanceMoveOf({ actKind: t.act_kind, aixType: t.aix_type, replyText, cutFields: cuts.upper.map((x) => x.field) });
      research = researchAfterTurn(audits, atMs, cuts.upper, storedMode);
    }
    out.push({ dayJst: dayJstOf(atMs), beforeAudits, hasCustomer: !!cid, cuts, move, research });
  }

  const s = chanceSummaryOf(out, DAY);
  console.log(`条件の地図の行の機会（#2038・書かない・LLM 0・${DAY}）: 竹内さんの番 ${read.length}（試験の会話を除く ${testSkipped}${LIMIT ? `・新しい ${LIMIT} 番だけ` : ""}）→ 数える番 ${out.length}${a3NoteOf(a3)}`);
  for (const l of chanceLines(s)) console.log(l);
  console.log(`読み: 検索の記録 ${auditRows}回（お客様 ${auditsOf.size}）・お客様の行 ${custOf.size}・返信の文 読めた ${side.textRead}／見つからない ${side.textMissing}／読めない ${side.msgErr}・${Math.round((Date.now() - t0) / 1000)}秒`);
  if (THR) { const st = THR.stats(); console.log(`DB の要求: ${st.total}本（書き ${st.writes}）・1本ごとの待ち 合計 ${Math.round(st.waitedMs / 1000)}秒`); }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exitCode = 1; });
