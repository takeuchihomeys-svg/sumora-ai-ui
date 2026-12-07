// scripts/audit-ledger-facts-rate.ts — AIX_PROPERTY_FACTS_LEDGER を on にした後の本番の物件オススメで、台帳の事実が載った率（2026-12-03 作業員A・統括役の依頼）
//   読むだけ・LLM なし。aix_generate_log の property_recommendation の直近だけを軽く読む（列は created_at・conversation_id・conditions_snapshot の印・property_details の有無）。
//   本文・名前・言葉は出さない（会話は頭8字だけ）。営業時間（9〜22時）は --limit を小さく（既定 200 行）。
//   実行: npx tsx --env-file=.env.local scripts/audit-ledger-facts-rate.ts [--since=2026-12-03T08:00:00Z] [--limit=200] [--json]
import { createClient } from "@supabase/supabase-js";
import { summarizeLedgerFactsRate, ledgerFactsRateLine, type RateRow } from "./lib/ledger-facts-rate";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const since = arg("since", new Date(Date.now() - 24 * 3_600_000).toISOString());
const limit = Math.max(1, Math.min(1000, Number(arg("limit", "200")) || 200));

(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const { data, error } = await sb
    .from("aix_generate_log")
    .select("created_at, conversation_id, ledger_facts:conditions_snapshot->ledger_facts, guard_skipped:conditions_snapshot->fact_guard->>skipped, has_details:property_details->>src")
    .eq("action_type", "property_recommendation")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) { console.error("読めない:", error.message); process.exit(1); }
  const rows: RateRow[] = (data ?? []).map((r: Record<string, unknown>) => ({
    conv8: String(r.conversation_id ?? "").slice(0, 8),
    mark: r.ledger_facts && typeof r.ledger_facts === "object" ? (r.ledger_facts as RateRow["mark"]) : null,
    guardSkipped: typeof r.guard_skipped === "string" ? r.guard_skipped : null,
    ledgerLater: r.has_details != null,
  }));
  const s = summarizeLedgerFactsRate(rows);
  console.log(`期間: ${since} 以降・${rows.length}行（上限 ${limit}）`);
  console.log(ledgerFactsRateLine(s));
  if (s.unmarked.total) console.log(`  印なし ${s.unmarked.total}件: 生成の時に台帳が間に合わなかった印（fact_guard）${s.unmarked.guardNotReady}件・後で台帳が読めた ${s.unmarked.ledgerLater}件`);
  if (s.states.off) console.log(`  off の元: 入れ物の外 ${s.offWhy.outside}・表の読みが時間切れ（env だけ） ${s.offWhy.fellBack}・表は読めた ${s.offWhy.tableRead}・様子なし（12/04 より前の版） ${s.offWhy.unknown}`);
  if (s.notReadyConvs.length) console.log(`  間に合わなかった会話（頭8字）: ${s.notReadyConvs.join(" ")}`);
  if (process.argv.includes("--json")) console.log(JSON.stringify({ since, limit, ...s }));
})();
