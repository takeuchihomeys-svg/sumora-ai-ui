// scripts/audit-reply-match-tree.ts — 返信の一致（reply_match_28d＝90% の数）の木の出所（見張りの判定を読むだけ・LLM なし・DB に書かない）
//
// 2027-01-01 統括役（台帳 #2190 ①）: 毎朝の木（scripts/lib/metric-map-server の JSON_SOURCES.reply_match）が夜に回して json を読む。
//   番は self-improve の reply_match_28d と同じ（scripts/lib/owner-model-metrics の readReplyMatchTurns と同じ窓・同じ絞り・試しの会話を外す）。
//   読むのは判定の欄だけ（顧客の文・下書きの文・later_texts・事実の中身は読まない＝facts.staffOnly は数にしてすぐ捨てる）。
//   28日の竹内さん本人の番は60行ほど（self-improve が毎朝読むのと同じ軽い読み）。
//   木の作り・数え方は app/lib/reply-match-map（純関数）と app/lib/metric-map の buildTree。ここは読むだけ。
// 実行: npx tsx --env-file=.env.local scripts/audit-reply-match-tree.ts [--days=28] [--day=YYYY-MM-DD（主の日・既定は self-improve と同じ前の日）] [--json=<出力>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { replyCompletionFrom, COMPLETION_WINDOW_DAYS } from "./lib/owner-model-metrics";
import { isTestConversation } from "../app/lib/test-conversations";
import { replyMatchTurnsOf, type ReplyMatchTreeRow } from "../app/lib/reply-match-map";
import { buildTree, leafJa, MAP_ROOTS } from "../app/lib/metric-map";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const D = 86_400_000;
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
/** 読む列（判定の欄だけ・顧客の文・下書きの文・later_texts は読まない） */
const SELECT = "id, conversation_id, customer_turn_at, verdict, scene_key, reason:verdict_detail->>reason, missing_acts:verdict_detail->missing_acts, extra_acts:verdict_detail->extra_acts, brain_aix:verdict_detail->>brain_aix, staff_only:verdict_detail->facts->staffOnly";
type Raw = { id: number; conversation_id: string | null; customer_turn_at: string; verdict: string | null; scene_key: string | null; reason: string | null;
  missing_acts: unknown; extra_acts: unknown; brain_aix: string | null; staff_only: unknown };

async function main() {
  const now = Date.now();
  // self-improve と同じ主の日（SELF_IMPROVE_MAIN_LAG=2 なら前の前の日）
  const mainLag = String(process.env.SELF_IMPROVE_MAIN_LAG ?? "").trim() === "2" ? 2 : 1;
  const mainDay = arg("day") ?? jstDay(now - mainLag * D);
  const days = Math.max(1, Math.min(90, Math.floor(Number(arg("days") ?? COMPLETION_WINDOW_DAYS)) || COMPLETION_WINDOW_DAYS));
  const fromDay = replyCompletionFrom(mainDay, days);
  const fromIso = new Date(Date.parse(`${fromDay}T00:00:00+09:00`)).toISOString();
  const toIso = new Date(Date.parse(`${mainDay}T00:00:00+09:00`) + D).toISOString();
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const raw = await fetchAllRows<Raw>((f, t) => sb.from("line_watch_turns").select(SELECT)
    .eq("verdict_detail->>staff_writer", "takeuchi").not("verdict", "is", null).neq("verdict", "na")
    .gte("customer_turn_at", fromIso).lt("customer_turn_at", toIso).order("id").range(f, t) as never, { label: "line_watch_turns（返信の一致の木）" });
  const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x)) : []);
  const rows: ReplyMatchTreeRow[] = raw.filter((r) => !isTestConversation(r.conversation_id)).map((r) => ({
    id: Number(r.id), at: r.customer_turn_at, verdict: r.verdict, sceneKey: r.scene_key, brainAix: r.brain_aix, reason: r.reason,
    missingActs: strs(r.missing_acts), extraActs: strs(r.extra_acts), staffOnly: Array.isArray(r.staff_only) ? r.staff_only.length : 0,
  }));
  const def = MAP_ROOTS.find((x) => x.metric === "reply_match_28d");
  if (!def) throw new Error("MAP_ROOTS に reply_match_28d が無い");
  const nodes = buildTree(replyMatchTurnsOf(rows), def); // 窓（days）は上の読みの絞りで当てた（buildTree は窓を読まない）
  const top = nodes[0];
  console.log(`返信の一致の木（${fromDay}〜${mainDay}・竹内さん本人の番）: ${top?.value ?? "—"}%（${top?.n ?? 0}番中 ${top?.ok ?? 0}番が一致・外れ ${top?.misses ?? 0}）・試しの会話を外した ${raw.length - rows.length}番`);
  for (const x of nodes.filter((y) => y.depth === 1 && y.misses > 0).sort((a, b) => b.misses - a.misses || a.key.localeCompare(b.key))) {
    console.log(`- ${leafJa(x.key)}: 外れ ${x.misses}／${x.n}番`);
    for (const c of nodes.filter((y) => y.parent === x.key && y.misses > 0).sort((a, b) => b.misses - a.misses || a.key.localeCompare(b.key))) {
      console.log(`    ${leafJa(c.key).split(" › ").slice(1).join(" › ")}: ${c.misses}`);
    }
  }
  const out = arg("json");
  if (out) { writeFileSync(out, JSON.stringify({ turns: rows, main_day: mainDay, from_day: fromDay })); console.log(`json: ${out}（${rows.length}行）`); }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
