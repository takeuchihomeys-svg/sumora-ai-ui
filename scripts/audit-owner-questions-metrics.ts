// scripts/audit-owner-questions-metrics.ts — 竹内さんへの質問の ⑤閉じる の物差し（作業員D・2026-12-02・統括役の決め＝未定41 の #11・読むだけ・LLM なし・晩の仕事）
//   owner_questions（小さい表・上限つきの1回）から、まだの確認の数と、前の30日に答えた問いの答えまでの日数（中央）を数える。
//   --write の時だけ quality_daily に owner_q:open・owner_q:answer_days（scope all）を書く。数が減る／日数が縮む＝閉じる。
//   実行: npx tsx --env-file=.env.local scripts/audit-owner-questions-metrics.ts [--write]
import { createClient } from "@supabase/supabase-js";
import { ownerQuestionMetricsOf, type OqRow } from "./lib/owner-questions-metrics";

(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const { data, error } = await sb.from("owner_questions").select("status, created_at, answered_at").in("status", ["open", "answered"]).order("created_at", { ascending: false }).limit(2000);
  if (error) throw new Error(error.message);
  const m = ownerQuestionMetricsOf((data ?? []) as OqRow[], Date.now());
  console.log(`竹内さんへの質問: まだ ${m.open}（7日より古い ${m.openOld}）・前の30日に答えた ${m.answered30}・答えまで中央 ${m.answerDaysMedian ?? "—"}日`);
  if (process.argv.includes("--write")) {
    const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10), source = "scripts/audit-owner-questions-metrics.ts（作業員D）";
    const rows = [
      { day, metric: "owner_q:open", scope: "all", value: m.open, n: m.open, detail: { openOld: m.openOld }, source },
      { day, metric: "owner_q:answer_days", scope: "all", value: m.answerDaysMedian, n: m.answered30, source },
    ];
    const { error: e2 } = await sb.from("quality_daily").upsert(rows, { onConflict: "day,metric,scope" });
    if (e2) throw new Error(e2.message);
    console.log(`書いた: quality_daily ${rows.length}行（${day}）`);
  }
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
