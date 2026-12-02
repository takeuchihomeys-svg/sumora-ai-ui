// scripts/audit-relation-meters.ts — #878 ②④ の数え方（app/lib/relation-meters.ts）を本物の会話に当てて、本文と照らす（作業員L・2026-11-30・読むだけ・LLM なし）
//   9/1 以降・申込の前・テストでない会話から n 件を選び、行動台帳を組み直して2つのメーターと事実の1行を出す。
//   --dump=<id8> の時だけ、その会話の通（時刻・送り手・頭の60字）と台帳の行を手元の画面に出す（照らす用・報告には書かない）。
//   実行: npx tsx --env-file=.env.local scripts/audit-relation-meters.ts [--n=8] [--since=2026-09-01] [--dump=<id8>]
import { createClient } from "@supabase/supabase-js";
import { buildActionLedger, type LedgerAixRow, type LedgerTask } from "../app/lib/action-ledger";
import { trustMeterOf, actionEffectOf, relationMeterLine } from "../app/lib/relation-meters";
import { isPostApplyStatus } from "../app/lib/llm-alt-provider";
import { isTestConversation } from "../app/lib/test-conversations";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;

(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const n = Number(arg("n", "8")) || 8, since = arg("since", "2026-09-01"), dump = arg("dump", "");
  const { data: convs } = await sb.from("conversations").select("id, status, created_at").gte("created_at", since).order("created_at", { ascending: false }).limit(400);
  const cands = ((convs ?? []) as Array<{ id: string; status: string | null }>).filter((c) => !isTestConversation(c.id) && !isPostApplyStatus(c.status) && (!dump || c.id.startsWith(dump)));
  let shown = 0;
  for (const c of cands) {
    if (shown >= n) break;
    const { data: ms } = await sb.from("messages").select("sender, text, created_at, is_aix_generated, line_message_id").eq("conversation_id", c.id).order("created_at", { ascending: true }).limit(400);
    const msgs = (ms ?? []) as Array<{ sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null; line_message_id: string | null }>;
    if (msgs.length < 20) continue;
    const { data: ax } = await sb.from("aix_usage_logs").select("aix_type, check_pattern, created_at, sent_at, line_message_id, generated_text, property_names, estimate_sent, template_name, prop_statuses").eq("conversation_id", c.id).order("created_at", { ascending: true }).limit(200);
    if (!(ax ?? []).length) continue;
    const { data: tk } = await sb.from("line_tasks").select("task_type, status, created_at, completed_at, result").eq("conversation_id", c.id).limit(200);
    const lastAt = Date.parse(msgs[msgs.length - 1].created_at);
    const ledger = buildActionLedger({
      messages: msgs.map((m) => ({ sender: m.sender, text: m.text ?? "", createdAt: m.created_at, isAix: !!m.is_aix_generated, lineMessageId: m.line_message_id })),
      recentAixRows: (ax ?? []) as LedgerAixRow[], lineTasks: (tk ?? []) as LedgerTask[], now: lastAt,
    });
    const mm = msgs.map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at }));
    const t = trustMeterOf({ entries: ledger.entries, msgs: mm, nowMs: lastAt });
    const fx = actionEffectOf({ entries: ledger.entries, msgs: mm });
    console.log(`\n## ${c.id.slice(0, 8)}（通 ${msgs.length}・AIX ${(ax ?? []).length}・台帳 ${ledger.entries.length}）`);
    console.log(relationMeterLine(t, fx) || "（数なし）");
    if (dump) {
      for (const e of ledger.entries) console.log(`  台帳 ${e.at?.slice(5, 16)} ${e.kind}/${e.status}${e.fulfilledBy != null ? `→${e.fulfilledBy}` : ""} 反応=${e.customerReactionAfter ?? "-"}`);
      for (const m of msgs) console.log(`  ${m.created_at.slice(5, 16)} ${m.sender === "customer" ? "客" : m.is_aix_generated ? "AIX" : "店"} ${(m.text ?? "").replace(/\s+/g, " ").slice(0, 60)}`);
    }
    shown++;
  }
  process.exitCode = 0;
})().catch((e) => { console.error(e); process.exitCode = 1; });
