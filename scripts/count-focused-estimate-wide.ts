// scripts/count-focused-estimate-wide.ts — FOCUSED_ESTIMATE_ASK_WIDE（主のお部屋への見積もりの依頼の形を広げた）を本番で見張る（読むだけ・LLM なし・軽い読み）
// 2026-12-09 作業員L2（統括役: all にした・明日の朝に本番で広げた形が当たった番を数える・誤りが1つでもあれば off）
//   brain_decision_logs の decision_source=signal:focused_estimate_request の行のうち、お客様の今回の連投が
//   今までの形（FOCUSED_ESTIMATE_ASK_RE）に当たらず広げた形（FOCUSED_ESTIMATE_ASK_WIDE_RE）だけに当たる物＝広げた形で決まった番。
//   各番の当たった所の前後（短く・電話と URL を伏せる）・スタッフが実際に送った AIX（actual_aix_type）を出す。誤りかは人が読んで決める。
// 実行: npx tsx --env-file=.env.local scripts/count-focused-estimate-wide.ts --since=2026-12-08T23:40:00Z
import { createClient } from "@supabase/supabase-js";
import { FOCUSED_ESTIMATE_ASK_RE, FOCUSED_ESTIMATE_ASK_WIDE_RE } from "../app/lib/focused-estimate-request";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
const since = process.argv.find((a) => a.startsWith("--since="))?.slice(8) ?? new Date(Date.now() - 86400e3).toISOString();
const mask = (s: string) => s.replace(/0\d{1,4}-?\d{1,4}-?\d{3,4}/g, "[電話]").replace(/https?:\/\/\S+/g, "[URL]").replace(/\s+/g, " ");

(async () => {
  const { data, error } = await sb.from("brain_decision_logs").select("conversation_id, created_at, analyzed_msg_ts, suggested_action, actual_aix_type, matched")
    .eq("decision_source", "signal:focused_estimate_request").gte("created_at", since).order("created_at").limit(500);
  if (error) throw new Error(error.message);
  let all = 0, wide = 0;
  for (const r of data ?? []) {
    all++;
    const upto = r.analyzed_msg_ts ?? r.created_at;
    const { data: ms } = await sb.from("messages").select("sender, text, created_at").eq("conversation_id", r.conversation_id).lte("created_at", upto).order("created_at", { ascending: false }).limit(15);
    const turn: string[] = [];
    for (const m of ms ?? []) { if (m.sender !== "customer") break; turn.unshift(m.text ?? ""); }
    const text = turn.join("\n");
    if (FOCUSED_ESTIMATE_ASK_RE.test(text) || !FOCUSED_ESTIMATE_ASK_WIDE_RE.test(text)) continue;
    wide++;
    const m = text.match(FOCUSED_ESTIMATE_ASK_WIDE_RE)!; const i = m.index ?? 0;
    console.log(`${String(r.conversation_id).slice(0, 8)} ${String(r.created_at).slice(0, 16)} 実際=${r.actual_aix_type ?? "（まだ）"} 一致=${r.matched ?? "-"} ｜ ${mask(text.slice(Math.max(0, i - 15), i + m[0].length + 15))}`);
  }
  console.log(`\nsince ${since}: 主のお部屋の見積の決まりで決まった ${all} 番・うち広げた形だけで決まった ${wide} 番`);
})();
