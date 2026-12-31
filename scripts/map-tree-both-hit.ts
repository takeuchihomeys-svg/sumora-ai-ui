// scripts/map-tree-both-hit.ts — 返信＋AIX の枝（4段目 both:<種類>）の組み合わせの当たりを数えて出すだけ（台帳 #2025・LLM 0・読むだけ・DB に書かない）
//
// 2026-12-28 作業員W2（統括役 12/28 15時台「③ 純関数＋試験で「返信＋AIX」の当たり（AIX の種類が合う＋返信の一言の役目が合う）を数える形」）:
//   数え方は scripts/lib/map-tree-both-hit.ts（W1 の map-tree-hit をそのまま1番ずつ呼ぶ＝結び・判断・種類・4段目の鍵は W1 と同じ）。ここは読むだけ:
//     表 conductor_turn_vectors（竹内さん本人の行・W1 の木と同じ列＋actual.shape）・見張り line_watch_turns（W1 と同じ列と線＋decision_id）・
//     判断 brain_decision_logs（decision_id の行の digest.tm・digest.aat・digest.cmb だけ・100件ずつ）・全部の記録の写し（W1 の mapTreeRowsOf と同じ turns.jsonl）。
//     2026-12-28 作業員W2（#2025 ③）: digest.cmb＝組の表の選びの短い字（BRAIN_DIGEST_AFTER_AIX_TEMPLATE が on の日から入る・それまでは空＝数は「—」）。
//   夜（JST 22〜8時）だけ回す（昼は表と見張りを全部読まない決まり）。書くのは --out の手元の json だけ（会話 id も本文も入らない）。
//   毎朝の1行（quality_daily）に書くかは統括役の決め（今は書かない）。
//   2026-12-28 作業員W2（#1963 A3・統括役 18時台の OK）: 表の行は本線（お客様の発言への一手）だけを数える（鍵 actual.turn の無い行・正本 scripts/lib/turn-row-kind）。
//     追客・ほかの後の行（A3）は数えに入れず、読んだ行の1行の後ろと json の a3 に数だけ並べる（A3 の行が無い日は出力も json も今と1字も同じ）。
//   実行: npx tsx --env-file=.env.local scripts/map-tree-both-hit.ts [--dir=<全部の記録の写し>] [--out=<json>]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRows } from "./lib/fetch-all-rows";
import type { OutcomeTurn } from "./lib/turn-outcomes";
import { MAP_TREE_TABLE_COLS, mapTreeRowsOf, type MapTreeTableRow } from "./map-tree-build";
import { MAP_TREE_HIT_WATCH_COLS } from "./lib/map-tree-hit";
import { nightWriteOk } from "./station-expect-build";
import { bothHitLinesOf, bothHitOf, bothHitTurnsOf, bothRowKeyOf, type BothPlan, type BothWatch } from "./lib/map-tree-both-hit";
import { isNoLineTestConversation, isTestConversation } from "../app/lib/test-conversations";
import { TURN_ROW_SELECT, a3CountsOf, a3NoteOf, a3TotalOf, splitTurnRows, withoutTurn } from "./lib/turn-row-kind";

/** 表の列（W1 の木と同じ列＋竹内さんの型＋番の型 #1963 A3） */
export const BOTH_HIT_TABLE_COLS = [...MAP_TREE_TABLE_COLS, "shape:actual->>shape", TURN_ROW_SELECT] as const;
/** 見張りの列（W1 と同じ列＋判断の id） */
export const BOTH_HIT_WATCH_COLS = [...MAP_TREE_HIT_WATCH_COLS, "decision_id"] as const;
/** 判断の列（組の字・テンプレの名前・組の表の選びの短い字だけ） */
export const BOTH_HIT_PLAN_COLS = "id, tm:digest->>tm, aat:digest->>aat, cmb:digest->>cmb";
/** 判断を読む束の大きさ */
export const BOTH_HIT_PLAN_CHUNK = 100;

export type BothTableRow = MapTreeTableRow & { shape?: string | null; turn?: string | null };

/** 表の行 → 竹内さんの型（会話の頭8字｜turn_at の ms → actual.shape）。同じ鍵が2つある時は先の行（W1 の結びは同じ近さなら先の行）（純関数） */
export function bothShapesOf(rows: readonly BothTableRow[]): Map<string, string | null> {
  const m = new Map<string, string | null>();
  for (const r of rows) {
    if (r.writer && r.writer !== "takeuchi") continue;
    const ms = Date.parse(String(r.turn_at ?? ""));
    if (!Number.isFinite(ms)) continue;
    const k = bothRowKeyOf(String(r.conversation_id ?? r.conv ?? "").slice(0, 8), ms);
    if (!m.has(k)) m.set(k, typeof r.shape === "string" ? r.shape : null);
  }
  return m;
}

const readJsonl = <T>(p: string): T[] => readFileSync(p, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as T);

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
  const nowMs = Date.now();
  if (!nightWriteOk(nowMs)) throw new Error("昼（JST 9〜22時）は数えない: 表と見張りを全部読むので夜（22〜8時）に回す");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const dir = arg("dir", join(examCacheRoot(), "full-record"));
  const turns = readJsonl<OutcomeTurn & { scope?: string | null }>(join(dir, "turns.jsonl"));
  const tableSel: string = BOTH_HIT_TABLE_COLS.join(", ");
  const tableAll = await fetchAllRows<BothTableRow>((a, z) => sb.from("conductor_turn_vectors").select(tableSel).eq("writer", "takeuchi").order("source_key").range(a, z).overrideTypes<BothTableRow[], { merge: false }>(), { label: "conductor_turn_vectors" });
  // #1963 A3: 本線の行だけ数える（鍵の欄は外す＝木と型の入力は今と1字も同じ・追客・ほかの後の行は数だけ別に並べる）
  const split = splitTurnRows(tableAll, (r) => r.turn);
  const table: BothTableRow[] = split.main.map(withoutTurn);
  const a3 = a3CountsOf(split);
  const { rows } = mapTreeRowsOf(table, turns);
  const shapes = bothShapesOf(table);
  const watchSel: string = BOTH_HIT_WATCH_COLS.join(", ");
  const watch = await fetchAllRows<BothWatch>((a, z) => sb.from("line_watch_turns").select(watchSel).not("verdict", "is", null).eq("verdict_detail->>staff_writer", "takeuchi").order("id").range(a, z).overrideTypes<BothWatch[], { merge: false }>(), { label: "line_watch_turns" });
  const ids = [...new Set(watch.map((w) => String(w.decision_id ?? "").trim()).filter(Boolean))];
  const plans = new Map<string, BothPlan>();
  const planSel: string = BOTH_HIT_PLAN_COLS;
  for (let i = 0; i < ids.length; i += BOTH_HIT_PLAN_CHUNK) {
    const { data, error } = await sb.from("brain_decision_logs").select(planSel).in("id", ids.slice(i, i + BOTH_HIT_PLAN_CHUNK)).limit(BOTH_HIT_PLAN_CHUNK);
    if (error) throw new Error(`brain_decision_logs: ${error.message}`);
    for (const r of (data ?? []) as unknown as Array<{ id: string; tm: string | null; aat: string | null; cmb: string | null }>) plans.set(r.id, { tm: r.tm, aat: r.aat, cmb: r.cmb });
  }
  const x = bothHitTurnsOf(rows, shapes, watch, plans, { nowMs, isTest: (c) => isTestConversation(c) || isNoLineTestConversation(c) });
  const h = bothHitOf(x);
  for (const l of bothHitLinesOf(h)) console.log(l);
  console.log(`- 読んだ: 表の行 ${table.length}${a3NoteOf(a3)}・見張りの番 ${watch.length}・判断 ${plans.size}/${ids.length}（DB には書いていない）`);
  const out = arg("out");
  if (out) {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify({ built_at: new Date(nowMs).toISOString(), ...h, ...(a3TotalOf(a3) ? { a3 } : {}) }));
    console.log(`書いた（手元の json だけ）: ${out}`);
  }
}

if (process.argv[1] && /map-tree-both-hit\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  main().then(() => process.exit(0)).catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
}
