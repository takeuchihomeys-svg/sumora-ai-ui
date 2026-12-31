// scripts/audit-estimate-check-first-reach.ts — 見積の約束の AIX（promise:estimate）に、今の門（ESTIMATE_CHECK_FIRST）と広げた門（＋ESTIMATE_CHECK_FIRST_WIDE）を当て、
//   スタッフが次に押した AIX と並べる（読むだけ・LLM 0・DB は書かない・お客様の文・名前は出さない＝会話の頭8字と時刻だけ）
//
// 2026-12-24 作業員W2（統括役「AI は見積書送る・スタッフは物件確認した」30日11番の読み）:
//   段を上げる前に「門が変える番」と「スタッフの次の AIX」が合うかを数える道具。読むのは brain_decision_logs の promise:estimate の行（30日で約20行）と、
//   その会話の番までの30通・番の後48時間の最初の AIX だけ（会話ごとの小さな読み）。12/24 の読み: 今の門が変える 2（4132bbcc 合う・3ec3e8a4 竹内さんは見積書送る）・
//   広げが足す 1（5f455f99 合う）・他は変わらない。
// 実行: npx tsx --env-file=.env.local scripts/audit-estimate-check-first-reach.ts [--days=30]
import { createClient } from "@supabase/supabase-js";
import { promiseEstimateCheckFirst } from "../app/lib/estimate-check-first";
import { isTestConversation, isNoLineTestConversation } from "../app/lib/test-conversations";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const days = Math.min(Number(arg("days") ?? 30) || 30, 90);
const EST = { action: "estimate_sheet", kind: "estimate" } as const;
const jst = (iso: string) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ");
const quiet = <T>(f: () => T): T => { const log = console.log; console.log = () => {}; try { return f(); } finally { console.log = log; } };

async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const { data: ds, error } = await sb.from("brain_decision_logs").select("conversation_id, created_at, analyzed_msg_ts")
    .gte("created_at", since).eq("decision_source", "promise:estimate").order("created_at").limit(200);
  if (error) throw new Error(error.message);
  const seen = new Set<string>();
  const tally = { turns: 0, narrowChanges: 0, wideAdds: 0, narrowAgree: 0, wideAgree: 0 };
  console.log(`読んだ: brain_decision_logs promise:estimate ${ds?.length ?? 0}行（${days}日）・LLM 0`);
  for (const d of ds ?? []) {
    const key = `${d.conversation_id}@${d.analyzed_msg_ts ?? d.created_at}`;
    if (seen.has(key) || isTestConversation(d.conversation_id) || isNoLineTestConversation(d.conversation_id)) continue;
    seen.add(key);
    const upto = d.analyzed_msg_ts ?? d.created_at;
    const [{ data: ms }, { data: ax }] = await Promise.all([
      sb.from("messages").select("sender, text, created_at, is_aix_generated").eq("conversation_id", d.conversation_id).lte("created_at", upto).order("created_at", { ascending: false }).limit(30),
      sb.from("aix_usage_logs").select("aix_type, check_pattern").eq("conversation_id", d.conversation_id).gt("sent_at", d.created_at)
        .lte("sent_at", new Date(Date.parse(d.created_at) + 48 * 3_600_000).toISOString()).order("sent_at").limit(1),
    ]);
    const msgs = [...(ms ?? [])].reverse();
    const narrow = quiet(() => promiseEstimateCheckFirst(EST, msgs, null, { ESTIMATE_CHECK_FIRST: "on" }))?.action;
    const wide = quiet(() => promiseEstimateCheckFirst(EST, msgs, null, { ESTIMATE_CHECK_FIRST: "on", ESTIMATE_CHECK_FIRST_WIDE: "on" }))?.action;
    const next = ax?.[0]?.aix_type ?? null;
    tally.turns++;
    if (narrow !== "estimate_sheet") { tally.narrowChanges++; if (next === narrow) tally.narrowAgree++; }
    else if (wide !== narrow) { tally.wideAdds++; if (next === wide) tally.wideAgree++; }
    const mark = narrow !== "estimate_sheet" ? "今の門が変える" : wide !== narrow ? "広げが足す" : "";
    console.log(`  ${String(d.conversation_id).slice(0, 8)} ${jst(d.created_at)} 今の門 ${narrow} ／ 広げ ${wide} ／ 次の AIX ${next ? `${next}${ax?.[0]?.check_pattern ? `:${ax[0].check_pattern}` : ""}` : "（48時間なし）"} ${mark}`);
  }
  console.log(`番 ${tally.turns}・今の門が変える ${tally.narrowChanges}（次の AIX と同じ ${tally.narrowAgree}）・広げが足す ${tally.wideAdds}（同じ ${tally.wideAgree}）`);
}
main().catch((e) => { console.error(e); process.exit(1); });
