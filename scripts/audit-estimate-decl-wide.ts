// scripts/audit-estimate-decl-wide.ts — LEDGER_ESTIMATE_DECL_WIDE（見積の約束の続ける形）を過去のスタッフの通に当て、off と on で台帳の行が変わる通を出す（作業員L・2026-11-30・読むだけ・LLM なし）
//   おかしな文の手順の⑦: 全件に当てて前後を目で読む。本文は --show の時だけ手元の画面に（頭100字）・報告には数と会話の頭8字だけ。
//   実行: npx tsx --env-file=.env.local scripts/audit-estimate-decl-wide.ts [--since=2026-09-01] [--show]
import { createClient } from "@supabase/supabase-js";
import { classifyStaffTextFacts } from "../app/lib/action-ledger";
import { isTestConversation } from "../app/lib/test-conversations";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const kinds = (text: string, at: string, on: boolean) => {
  process.env.LEDGER_ESTIMATE_DECL_WIDE = on ? "on" : "off";
  return classifyStaffTextFacts(text, at).map((e) => `${e.kind}/${e.status}`).sort().join(",");
};

(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const since = arg("since", "2026-09-01"), show = process.argv.includes("--show");
  let from = 0, staff = 0;
  const changed: Array<{ conv: string; at: string; off: string; on: string; text: string }> = [];
  for (;;) {
    const { data, error } = await sb.from("messages").select("id, conversation_id, sender, text, created_at").neq("sender", "customer").gte("created_at", since).order("created_at", { ascending: true }).order("id", { ascending: true }).range(from, from + 999);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as Array<{ conversation_id: string; text: string | null; created_at: string }>;
    for (const m of rows) {
      const t = (m.text ?? "").trim();
      if (!t || isTestConversation(m.conversation_id) || !/見積/.test(t)) continue;
      staff++;
      const a = kinds(t, m.created_at, false), b = kinds(t, m.created_at, true);
      if (a !== b) changed.push({ conv: m.conversation_id.slice(0, 8), at: m.created_at.slice(0, 16), off: a, on: b, text: t.replace(/\s+/g, " ").slice(0, 100) });
    }
    if (rows.length < 1000) break;
    from += 1000;
  }
  console.log(`見積の語があるスタッフの通 ${staff}・off と on で台帳が変わった ${changed.length}`);
  for (const c of changed) console.log(`- ${c.conv} ${c.at} off=[${c.off}] on=[${c.on}]${show ? ` ｜ ${c.text}` : ""}`);
  process.exitCode = 0;
})().catch((e) => { console.error(e); process.exitCode = 1; });
