// scripts/audit-exam-cost-daily.ts — 晩ごとの試験の費用を llm_usage_logs の名札で数えて quality_daily に書く（統括役の決め 11/28・作業員L・LLM 0）
//   読みは DB の関数 exam_cost_by_night の集計1本だけ（全件を読まない）。前の N 晩を書き直す（遅れて入る行があるので既定 3晩）。
//   書く物: quality_daily exam_cost:main・own・other・total（day＝晩・scope all・own の detail に名札ごとの上位15）。朝の1枚が1行で出す（self-improve）
//   2026-12-25 作業員W2（#1680・KB 061d883d）: total の detail に試験の OpenAI の分（openai）と実の払い（real）。OpenAI の行（env local%・gpt-%・1晩 数十行）だけを読む。
//     読めない時は今まで通り（detail は cap だけ・朝の1枚は計で上限を見る）
//   2026-12-26 作業員W2（竹内さんの決め KB 07d4d82a・統括役 12/26 23時台「足しを使った額は、報告と費用の行で「竹内さんの足し 07d4d82a」と分けて」）:
//     関所の記録（exam-cache/openai-spare の provider-auto.jsonl・gate.jsonl・この PC の試験の置き場）のその晩の今夜の上限の内訳で、OpenAI の分を
//     余りの分・竹内さんの足し・今夜の上限の外に分ける（extraByNightOf）。記録が無い・内訳の無い晩は今まで通り（足しの欄なし）
// 実行: npx tsx --env-file=.env.local scripts/audit-exam-cost-daily.ts [--nights=3] [--write]
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { nightCostsOf, qualityRowsOf, openaiByNightOf, extraByNightOf, OPENAI_EXTRA_KB, type CostRow } from "./lib/exam-cost-daily";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { examCacheRoot } from "./lib/llm-cassette";
import { altUsageUsd } from "../app/lib/llm-price";

/** 関所の記録の行（新しい 5,000行・読めない行は飛ばす・ファイルが無ければ空） */
function spareGateRows(): Array<{ at?: unknown; baseCapUsd?: unknown; extraCapUsd?: unknown }> {
  const out: Array<{ at?: unknown; baseCapUsd?: unknown; extraCapUsd?: unknown }> = [];
  for (const name of ["provider-auto.jsonl", "gate.jsonl"]) {
    const f = join(examCacheRoot(), "openai-spare", name);
    if (!existsSync(f)) continue;
    for (const line of readFileSync(f, "utf8").split(/\r?\n/).filter(Boolean).slice(-5000)) { try { out.push(JSON.parse(line)); } catch { /* 途中で切れた行 */ } }
  }
  return out;
}

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const nightKey = (ms: number) => new Date(ms + 9 * 3_600_000 - 12 * 3_600_000).toISOString().slice(0, 10);

async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const nights = Math.max(1, Number(arg("nights", "3")) || 3);
  const to = nightKey(Date.now()), from = nightKey(Date.now() - (nights - 1) * 86_400_000);
  const { data, error } = await sb.rpc("exam_cost_by_night", { p_from: from, p_to: to });
  if (error) throw new Error(`exam_cost_by_night: ${error.message}`);
  const costs = nightCostsOf((data ?? []) as CostRow[]);
  // 晩の窓（exam_cost_by_night と同じ: from の日の JST 12時 〜 to の次の日の JST 12時）の試験の OpenAI の行
  const fromIso = new Date(Date.parse(`${from}T12:00:00+09:00`)).toISOString(), toIso = new Date(Date.parse(`${to}T12:00:00+09:00`) + 86_400_000).toISOString();
  const oaRows = await fetchAllRowsResult<{ created_at: string; model: string | null; action: string | null; input_uncached: number | null; cache_read: number | null; output_tokens: number | null }>((a, b) =>
    sb.from("llm_usage_logs").select("created_at, model, action, input_uncached, cache_read, output_tokens").like("env", "local%").like("model", "gpt-%").gte("created_at", fromIso).lt("created_at", toIso).order("id").range(a, b),
  { label: "audit-exam-cost-daily OpenAI", max: 20_000 });
  const oaBy = oaRows.error || !oaRows.data ? null : openaiByNightOf(oaRows.data, (r) => altUsageUsd(r));
  if (!oaBy) console.warn("試験の OpenAI の行を読めない＝分けずに書く（detail は cap だけ）");
  const exBy = oaBy ? extraByNightOf(spareGateRows(), oaBy) : null;
  for (const c of costs) {
    const ex = exBy?.[c.night];
    const exTxt = ex ? `（うち竹内さんの足し ${OPENAI_EXTRA_KB} $${ex.extraUsd.toFixed(2)}／足しの今夜の分 $${ex.extraCapUsd.toFixed(2)}・余りの分 $${ex.baseCapUsd.toFixed(2)}${ex.overUsd > 0 ? `・今夜の上限の外 $${ex.overUsd.toFixed(2)}` : ""}）` : "";
    console.log(`${c.night}: 係 $${c.main}・手元 $${c.own}・ほか $${c.other}・計 $${c.total}${oaBy ? `（うち OpenAI $${(oaBy[c.night] ?? 0).toFixed(2)}${exTxt}）` : ""}${c.own > 1 ? `｜手元の上位 ${c.ownRoutes.slice(0, 3).map((x) => `${x.route} $${x.usd}`).join("・")}` : ""}`);
  }
  if (argv.includes("--write") && costs.length) {
    const rows = costs.flatMap((c) => qualityRowsOf(c, "scripts/audit-exam-cost-daily.ts（作業員L）", { openaiUsd: oaBy ? oaBy[c.night] ?? 0 : null, openaiExtra: exBy?.[c.night] ?? null }));
    const { error: we } = await sb.from("quality_daily").upsert(rows, { onConflict: "day,metric,scope" });
    if (we) throw new Error(`quality_daily: ${we.message}`);
    console.log(`quality_daily に ${rows.length}行（${from}〜${to}）`);
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
