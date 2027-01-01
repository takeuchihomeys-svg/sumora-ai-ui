// scripts/audit-exam-takeuchi.ts — 台帳 #2225 (b): 竹内さんの全部の番（7/11〜）を試験の正解に分けたかを数える（読むだけ・LLM 0・費用0）
//   exam_takeuchi:coverage（場面ごと・scope＝all か場面の名）／exam_takeuchi:fresh_days（毎朝の --roll の窓の終わりから、竹内さんの番を問題か守りにした一番新しい日まで）／
//   exam_takeuchi:record_reach（竹内さんの記録のうち、直前12時間の見張りの番が竹内さんの番だった割合・問3 ア・こちらから送る一手は外に数える）
// 2027-01-01 作業員W2（統括役 01/01 16時台の答え 問1〜3 ア）: 数え方は scripts/lib/exam-takeuchi-coverage.ts（純関数・試験 scripts/lib/__tests__/exam-takeuchi-coverage.test.ts）。
//   読む: 表 scripts/brain-exam/realmiss-table.json（窓の rows の書き手と takeuchi の行き先）・line_watch_turns の全部（id・会話・時刻・場面・札の書き手だけ）・
//   takeuchi_records（送った文・押した AIX・退役していない物の会話と時刻だけ）。テストの会話は除く。
//   出す: 数だけ（会話・本文・名前は出さない）。22時〜翌9時だけ（全部の行の読み）。--write で quality_daily に書く
// 実行: npx tsx --env-file=.env.local scripts/audit-exam-takeuchi.ts [--write] [--out=<json>]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { isNoLineTestConversation, isTestConversation } from "../app/lib/test-conversations";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { dedupePressedAix } from "./lib/full-record-turns";
import { nightOkJst, recordReachOf, takeuchiCoverageOf, takeuchiFreshDaysOf, takeuchiQualityRows, type TableWindowLite } from "./lib/exam-takeuchi-coverage";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const has = (k: string) => process.argv.includes(`--${k}`);
export const EXAM_TAKEUCHI_TABLE_FILE = "scripts/brain-exam/realmiss-table.json";
const jstDay = (ms: number) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
const isTest = (c: string | null | undefined) => !!c && (isTestConversation(c) || isNoLineTestConversation(c));

async function main() {
  if (!nightOkJst()) { console.log("見張りの番と記録の全部の行の読みは 22時〜翌9時だけ"); return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const table = existsSync(EXAM_TAKEUCHI_TABLE_FILE) ? (JSON.parse(readFileSync(EXAM_TAKEUCHI_TABLE_FILE, "utf8")) as { windows?: Record<string, TableWindowLite> }) : {};
  const windows = Object.values(table.windows ?? {});
  type TurnRow = { id: number; conversation_id: string; customer_turn_at: string; scene_key: string | null; verdict: string | null; writer: string | null };
  const { data: turnsRaw, error: te } = await fetchAllRowsResult<TurnRow>((f, t) => sb.from("line_watch_turns")
    .select("id, conversation_id, customer_turn_at, scene_key, verdict, writer:verdict_detail->>staff_writer").order("id").range(f, t) as unknown as PromiseLike<{ data: TurnRow[] | null; error: { message: string } | null }>, { label: "line_watch_turns" });
  if (te) throw new Error(`line_watch_turns: ${te.message}`);
  const turns = (turnsRaw ?? []).filter((r) => !isTest(r.conversation_id));
  type RecRow = { kind: string; conversation_id: string | null; said_at: string; source_table: string | null; scene_raw: string | null };
  const { data: recsRaw, error: re } = await fetchAllRowsResult<RecRow>((f, t) => sb.from("takeuchi_records")
    .select("kind, conversation_id, said_at, source_table, scene_raw").in("kind", ["sent_line", "pressed_aix"]).is("retired_at", null).not("conversation_id", "is", null).order("said_at").range(f, t) as unknown as PromiseLike<{ data: RecRow[] | null; error: { message: string } | null }>, { label: "takeuchi_records" });
  if (re) throw new Error(`takeuchi_records: ${re.message}`);
  // 2027-01-02 統括役（takeuchi-press-readers の関所）: 押した AIX は AIX の送信の通ごとに1行ある（2通目以降は messages 由来の aix_unknown）＝関所を通さないと
  //   record_reach の分母（記録）に1回の押しが「1＋通の数」で入る。full-record-turns と同じ dedupePressedAix で1回の押しにしてから数える
  const recs = dedupePressedAix((recsRaw ?? []).filter((r) => !isTest(r.conversation_id))).kept.map((r) => ({ conv: String(r.conversation_id), at: r.said_at }));
  // 分母: 見張りの札で竹内さんの番（判定のある番）＋窓が messages で竹内さんと決めた番（takeuchiCoverageOf が窓から足す）
  const labeled = turns.filter((r) => r.writer === "takeuchi" && r.verdict != null).map((r) => ({ id: r.id, scene: r.scene_key }));
  const coverage = takeuchiCoverageOf({ labeled, windows });
  const dayById = new Map(turns.map((r) => { const t = Date.parse(r.customer_turn_at); return [String(r.id), Number.isFinite(t) ? jstDay(t) : null] as const; }));
  const fresh = takeuchiFreshDaysOf(table.windows, (id) => dayById.get(id) ?? null);
  // 竹内さんの番＝札か、窓が messages で竹内さんと決めた番（札だけの割合も detail に並べる＝01/01 の 40% と比べられる）
  const msgTk = new Set(windows.flatMap((w) => Object.keys(w?.takeuchi?.rows ?? {})));
  const reach = recordReachOf(recs, turns.map((r) => ({ conv: r.conversation_id, at: r.customer_turn_at, takeuchi: r.writer === "takeuchi" || msgTk.has(String(r.id)) })));
  const reachLabel = recordReachOf(recs, turns.map((r) => ({ conv: r.conversation_id, at: r.customer_turn_at, takeuchi: r.writer === "takeuchi" })));
  const c = coverage.all;
  console.log(`exam_takeuchi:coverage ${c.pct ?? "—"}%（竹内さんの番 ${c.turns}・分けた ${c.classified}・上限で次の晩へ ${c.held}・守りに選ばなかった ${c.unpicked}・どの窓にも無い ${c.unseen}）`);
  for (const [s, v] of Object.entries(coverage.byScene).sort(([, a], [, b]) => b.turns - a.turns)) console.log(`  ${s}: ${v.pct ?? "—"}%（${v.classified}/${v.turns}・次の晩へ ${v.held}・選ばなかった ${v.unpicked}・無い ${v.unseen}）`);
  console.log(`exam_takeuchi:fresh_days ${fresh.value ?? "—"}（毎朝の窓の一番新しい終わりから、竹内さんの番を問題か守りにした一番新しい日まで）`);
  console.log(`exam_takeuchi:record_reach ${reach.pct ?? "—"}%（記録 ${reach.records}・竹内さんの番に結んだ ${reach.reached}・こちらから送る一手 ${reach.outbound}・ほかの番 ${reach.otherTurn}・札だけなら ${reachLabel.pct ?? "—"}%）`);
  const rows = takeuchiQualityRows({ coverage, fresh, reach, reachLabelOnly: reachLabel.pct });
  const out = arg("out");
  if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify({ coverage, fresh, reach, reachLabelOnly: reachLabel.pct }, null, 2)); console.log(`書いた: ${out}`); }
  if (has("write")) {
    const day = jstDay(Date.now());
    const q = rows.map((x) => ({ day, source: "scripts/audit-exam-takeuchi.ts", ...x }));
    const { error } = await sb.from("quality_daily").upsert(q, { onConflict: "day,metric,scope" });
    if (error) throw new Error(`quality_daily: ${error.message}`);
    console.log(`quality_daily に ${q.length} 行（${day}）`);
  } else console.log(`（--write で quality_daily に ${rows.length} 行）`);
}

if (process.argv[1] && /audit-exam-takeuchi\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
