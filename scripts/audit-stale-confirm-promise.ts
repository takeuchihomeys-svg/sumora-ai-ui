// scripts/audit-stale-confirm-promise.ts — 古い確認の約束の取り残し（fff5b6a3 の型）を数える（読むだけ・LLM なし・夜だけ）
// 2026-12-10 作業員F: 行動台帳（action-ledger.buildActionLedger）で「確認を約束した（confirmation_promised・promised）」のまま、
//   その後に確認の結果（confirmation_reported・物件確認した の AIX）が無い約束を、約束からの日数の帯で数える。
//   あわせて、その後にお客様が聞き直した（催促・「どうなりましたか」等）番があったかを数える。
// 実行: npx tsx --env-file=.env.local scripts/audit-stale-confirm-promise.ts [--days=30] [--examples=5]
import { createClient } from "@supabase/supabase-js";
import { buildActionLedger, type LedgerAixRow, type LedgerMessage } from "../app/lib/action-ledger";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Number(arg("days", "30"));
const EXAMPLES = Number(arg("examples", "5"));
{
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
  if (h >= 9 && h < 22) { console.error("昼（9〜22時）は重い読みをしない"); process.exit(1); }
}
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const YUMA = "dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7";
const CHASE_RE = /どうなり|いかがでしょう|まだですか|その後|返事|ご連絡(?:まだ|待って)|確認(?:どう|取れ)/;
const since = new Date(Date.now() - DAYS * 86400_000).toISOString();
const since2 = new Date(Date.now() - (DAYS + 30) * 86400_000).toISOString();

(async () => {
  const convIds = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("messages").select("conversation_id").eq("sender", "staff").gte("created_at", since).range(from, from + 999);
    if (error) throw error;
    for (const r of data ?? []) if (r.conversation_id !== YUMA) convIds.add(r.conversation_id);
    if (!data || data.length < 1000) break;
  }
  const bands = { "1日未満": 0, "1〜3日": 0, "3〜7日": 0, "7日以上": 0 } as Record<string, number>;
  let open = 0, chased = 0, convOpen = 0;
  const ex: string[] = [];
  const now = Date.now();
  for (const cid of convIds) {
    const { data: ms } = await sb.from("messages").select("sender, text, created_at, is_aix_generated, line_message_id").eq("conversation_id", cid).gte("created_at", since2).order("created_at").limit(1000);
    const { data: ax } = await sb.from("aix_usage_logs").select("aix_type, check_pattern, created_at, sent_at, line_message_id, generated_text, property_names, estimate_sent, template_name, prop_statuses").eq("conversation_id", cid).gte("created_at", since2).order("created_at").limit(500);
    const messages: LedgerMessage[] = (ms ?? []).map((m) => ({ sender: m.sender, text: m.text ?? "", createdAt: m.created_at, isAix: !!m.is_aix_generated, lineMessageId: m.line_message_id }));
    const led = buildActionLedger({ messages, recentAixRows: (ax ?? []) as LedgerAixRow[], now });
    const promises = led.entries.filter((e) => e.kind === "confirmation_promised" && e.status === "promised" && e.at && Date.parse(e.at) >= Date.parse(since));
    const reports = led.entries.filter((e) => (e.kind === "confirmation_reported" || e.status === "done" && e.kind === "confirmation_promised") && e.at);
    let any = false;
    for (const p of promises) {
      const t = Date.parse(p.at!);
      if (reports.some((r) => Date.parse(r.at!) > t)) continue;
      any = true; open++;
      const age = (now - t) / 86400_000;
      bands[age < 1 ? "1日未満" : age < 3 ? "1〜3日" : age < 7 ? "3〜7日" : "7日以上"]++;
      const ch = (ms ?? []).some((m) => m.sender === "customer" && Date.parse(m.created_at) > t && CHASE_RE.test(m.text ?? ""));
      if (ch) chased++;
      if (ex.length < EXAMPLES && age >= 3) ex.push(`${cid.slice(0, 8)} ${p.at!.slice(0, 16)} ${Math.floor(age)}日 催促${ch ? "あり" : "なし"}「${String(p.evidence ?? "").replace(/\s+/g, " ").slice(0, 60)}」`);
    }
    if (any) convOpen++;
  }
  console.log(`古い確認の約束の取り残し（${DAYS}日・会話 ${convIds.size}）: ${open}件・${convOpen}会話・その後お客様が聞き直した ${chased}件`);
  console.log(`  帯: ${Object.entries(bands).map(([k, v]) => `${k} ${v}`).join("・")}`);
  for (const e of ex) console.log("  例 " + e);
})().catch((e) => { console.error(e); process.exit(1); });
