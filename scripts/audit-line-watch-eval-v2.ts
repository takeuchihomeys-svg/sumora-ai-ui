// scripts/audit-line-watch-eval-v2.ts — 見張りの物差し V2（LINE_WATCH_EVAL_V2）を off／on で同じ番に当て、変わる判定を全部出す（読むだけ・DB に書かない・LLM なし）
//
// 2026-12-13 作業員W2（統括役・竹内さんの決め 29aa8791）。判定は cron と同じ関数（line-watch-turn-eval.evalWatchTurn）・読み方も line-watch-rejudge.ts と同じ。
// 実行: npx tsx --env-file=.env.local scripts/audit-line-watch-eval-v2.ts [--days=14] [--out=<json のパス>]
//   出す物: off→on の判定の移り変わり・一致率（na を除く）の前後・竹内さんの番の前後・変わった番の全部（会話 id 頭8字・下書き・スタッフの文の頭）
import { createClient } from "@supabase/supabase-js";
import { isTestConversation } from "../app/lib/test-conversations";
import { evalWatchTurn, type WatchTurnInput } from "../app/lib/line-watch-turn-eval";
import { isAgree, type Verdict, type WindowMsg, type WindowPress } from "../app/lib/line-watch-judge";
import { maskPII } from "../app/lib/pii-mask";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Number(arg("days", "14"));
const OUT = arg("out");
const DAY = 86_400_000, HOUR = 3_600_000;
const P = (s: string) => Date.parse(s);
const iso = (n: number) => new Date(n).toISOString();

async function readAll<T>(q: (f: number, t: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < 2_000_000; i += 1000) { const r = await q(i, i + 999); if (r.error) throw new Error(r.error.message); const d = (r.data ?? []) as T[]; out.push(...d); if (d.length < 1000) break; }
  return out;
}
type Row = WatchTurnInput & { id: number };
type Msg = WindowMsg & { conversation_id: string };
type Press = WindowPress & { conversation_id: string };
type Dec = { id: string; conversation_id: string; created_at: string; analyzed_msg_ts: string | null; intent: string | null };

(async () => {
  const nowMs = Date.now();
  const rows = await readAll<Row>((f, t) => sb.from("line_watch_turns").select("id, conversation_id, customer_turn_at, conv_status, draft_last, draft_last_at, draft_first, draft_first_at, draft_versions, draft_sentinel, brain_action, brain_reply_mode, brain_versions, tpo_label")
    .gte("customer_turn_at", iso(nowMs - DAYS * DAY)).order("customer_turn_at").order("id").range(f, t));
  const turns = rows.filter((r) => !isTestConversation(r.conversation_id));
  const convIds = [...new Set(turns.map((t) => t.conversation_id))];
  const since = iso(Math.min(...turns.map((t) => P(t.customer_turn_at))) - HOUR);
  const msgs: Msg[] = [], presses: Press[] = [], decs: Dec[] = [];
  for (let i = 0; i < convIds.length; i += 50) {
    const chunk = convIds.slice(i, i + 50);
    msgs.push(...await readAll<Msg>((f, t) => sb.from("messages").select("conversation_id, sender, created_at, text, is_aix_generated, staff_writer, staff_writer_source").in("conversation_id", chunk).gte("created_at", iso(P(since) - 4 * DAY)).order("created_at").order("id").range(f, t)));
    presses.push(...await readAll<Press>((f, t) => sb.from("aix_usage_logs").select("conversation_id, aix_type, check_pattern, created_at").in("conversation_id", chunk).gte("created_at", since).not("aix_type", "is", null).order("created_at").order("id").range(f, t)));
    decs.push(...await readAll<Dec>((f, t) => sb.from("brain_decision_logs").select("id, conversation_id, created_at, analyzed_msg_ts, intent:digest->>intent").in("conversation_id", chunk).gte("created_at", since).order("created_at").order("id").range(f, t)));
  }
  const group = <T extends { conversation_id: string }>(xs: T[]) => { const m = new Map<string, T[]>(); for (const x of xs) { if (!m.has(x.conversation_id)) m.set(x.conversation_id, []); m.get(x.conversation_id)!.push(x); } return m; };
  const mBy = group(msgs), pBy = group(presses), dBy = group(decs);
  const run = (t: Row, v2: "on" | "off") => {
    process.env.LINE_WATCH_EVAL_V2 = v2;
    const ev = evalWatchTurn(t, { msgs: mBy.get(t.conversation_id) ?? [], presses: pBy.get(t.conversation_id) ?? [], decisions: dBy.get(t.conversation_id) ?? [], nowMs });
    return { verdict: ev.judgement.verdict as Verdict | null, d: ev.judgement.detail as unknown as Record<string, unknown>, ev };
  };
  const moves = new Map<string, number>();
  const changedRows: Array<Record<string, unknown>> = [];
  const st = { bN: 0, bA: 0, aN: 0, aA: 0, tbN: 0, tbA: 0, taN: 0, taA: 0, rbN: 0, rbA: 0, raN: 0, raA: 0 };
  for (const t of turns) {
    const a = run(t, "off"), b = run(t, "on");
    const tak = (b.d.staff_writer ?? a.d.staff_writer) === "takeuchi";
    const reply = a.d.path === "返信";
    if (a.verdict && a.verdict !== "na") { st.bN++; if (isAgree(a.verdict)) st.bA++; if (tak) { st.tbN++; if (isAgree(a.verdict)) st.tbA++; } if (reply) { st.rbN++; if (isAgree(a.verdict)) st.rbA++; } }
    if (b.verdict && b.verdict !== "na") { st.aN++; if (isAgree(b.verdict)) st.aA++; if (tak) { st.taN++; if (isAgree(b.verdict)) st.taA++; } if (b.d.path === "返信") { st.raN++; if (isAgree(b.verdict)) st.raA++; } }
    if (a.verdict === b.verdict && a.d.reason === b.d.reason) continue;
    const key = `${a.verdict}(${a.d.reason}) → ${b.verdict}(${b.d.reason})`;
    moves.set(key, (moves.get(key) ?? 0) + 1);
    const staff = b.ev.window.texts.filter((x) => x.burst).map((x) => x.text).join(" / ");
    changedRows.push({ conv: t.conversation_id.slice(0, 8), at: t.customer_turn_at.slice(0, 16), move: key, brain: `${t.brain_action ?? "-"}/${t.brain_reply_mode ?? "-"}`, staff_aix: b.d.staff_aix, staff_fact: b.d.staff_fact, notes: b.d.measure_notes,
      draft: maskPII(String(t.draft_last ?? t.draft_first ?? "")).replace(/\s+/g, " ").slice(0, 220), staff: maskPII(staff).replace(/\s+/g, " ").slice(0, 260) });
  }
  const pct = (x: number, n: number) => (n ? `${Math.round((x / n) * 1000) / 10}%` : "—");
  console.log(`# 物差し V2 の当て（直近 ${DAYS}日・番 ${turns.length}・dry）`);
  console.log(`一致率（na を除く）: off ${st.bA}/${st.bN}＝${pct(st.bA, st.bN)} → on ${st.aA}/${st.aN}＝${pct(st.aA, st.aN)}`);
  console.log(`返信の道: off ${st.rbA}/${st.rbN}＝${pct(st.rbA, st.rbN)} → on ${st.raA}/${st.raN}＝${pct(st.raA, st.raN)}`);
  console.log(`竹内さんの番: off ${st.tbA}/${st.tbN}＝${pct(st.tbA, st.tbN)} → on ${st.taA}/${st.taN}＝${pct(st.taA, st.taN)}`);
  console.log(`\n## 移り変わり（off → on）変わった番 ${changedRows.length}`);
  for (const [k, v] of [...moves].sort((x, y) => y[1] - x[1])) console.log(`  ${String(v).padStart(3)}  ${k}`);
  console.log(`\n## 変わった番（全部）`);
  for (const r of changedRows) console.log(`--- ${r.at} ${r.conv} ${r.move} brain=${r.brain} aix=${JSON.stringify(r.staff_aix ?? [])} fact=${JSON.stringify(r.staff_fact ?? [])} notes=${JSON.stringify(r.notes ?? [])}\n    案「${r.draft}」\n    実「${r.staff}」`);
  if (OUT) (await import("node:fs")).writeFileSync(OUT, JSON.stringify({ days: DAYS, stats: st, moves: Object.fromEntries(moves), changed: changedRows }, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
