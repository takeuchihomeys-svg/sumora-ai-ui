// scripts/audit-domain-close-metrics.ts — 分野ごとの閉じるの物差しのうち、まだ毎晩入っていない物を書く（作業員D・2026-12-02・L から引き取り・読むだけ（数える読み）・LLM なし・晩の仕事）
//   数え方は scripts/lib/domain-close-metrics.ts。読みはどれも小さい（数えるだけ・cron の最新1行・質問の表）。
//   --write の時だけ quality_daily に health:failures・kb:eval_miss・auto_reply_map:auto_scenes・owner_q:answered_to_kb を書く。
//   自動返信の地図は同じ晩の automap:goal:at_all を読む＝晩の仕事で audit-auto-reply-map の後に流す。
//   実行: npx tsx --env-file=.env.local scripts/audit-domain-close-metrics.ts [--write]
import { createClient } from "@supabase/supabase-js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { kbEvalMissOf, answeredToKbOf, healthFailuresOf, viewingSyncMatchOf, estimatePropertyMatchOf, estimateThinInputOf, pickupChosenRateOf, type KbEvalOverall } from "./lib/domain-close-metrics";
import { thinDayRowsFor, THIN_DAY_FAMILIES } from "../app/lib/quality-thin-day"; // 2027-01-02 作業員W2（#2255 の次）: 見積の押下が0の日は estimate:_thin の1行

(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const now = Date.now(), since = new Date(now - 86_400_000).toISOString();
  const day = new Date(now + 9 * 3_600_000).toISOString().slice(0, 10), source = "scripts/audit-domain-close-metrics.ts（作業員D）";
  const rows: Array<Record<string, unknown>> = [];
  // 本番の健康
  const { count: cronFailed } = await sb.from("cron_run_logs").select("id", { count: "exact", head: true }).gte("started_at", since).eq("ok", false);
  // 12/02: 試験の台本の呼び出し（route が script: で始まる・試験で止めた test_blocked）は本番の健康に数えない（12/02 の24時間の失敗 218 は全部試験の物だった）
  const { count: llmFailed } = await sb.from("llm_usage_logs").select("id", { count: "exact", head: true }).gte("created_at", since).not("error_type", "is", null).neq("error_type", "test_blocked").not("route", "like", "script:%");
  const h = healthFailuresOf(cronFailed ?? 0, llmFailed ?? 0);
  rows.push({ day, metric: "health:failures", scope: "all", value: h.value, n: null, detail: h.detail, source });
  console.log(`本番の健康: 前の24時間の失敗 ${h.value}（cron ${h.detail.cron}・LLM ${h.detail.llm}）`);
  // 設計知見
  const { data: ke } = await sb.from("cron_run_logs").select("result_json, started_at").eq("cron_name", "kb-eval").eq("ok", true).order("started_at", { ascending: false }).limit(1).maybeSingle();
  const km = kbEvalMissOf(((ke?.result_json ?? null) as { overall?: KbEvalOverall } | null)?.overall);
  if (km) rows.push({ day, metric: "kb:eval_miss", scope: "all", value: km.value, n: km.n, detail: { evalAt: ke?.started_at ?? null }, source });
  console.log(`設計知見: 引けない問い ${km ? `${km.value}／${km.n}（${String(ke?.started_at ?? "").slice(0, 10)} の kb-eval）` : "（kb-eval の結果が無い）"}`);
  // 自動返信の地図（同じ晩の automap:goal:at_all）
  const { data: am } = await sb.from("quality_daily").select("day, value, n").eq("metric", "automap:goal:at_all").order("day", { ascending: false }).limit(1).maybeSingle();
  if (am && am.day === day) rows.push({ day, metric: "auto_reply_map:auto_scenes", scope: "all", value: am.value, n: am.n, detail: { from: "automap:goal:at_all" }, source });
  console.log(`自動返信の地図: 自動にできる場面 ${am ? `${am.value}（${am.day}）` : "（automap の行が無い）"}${am && am.day !== day ? "・今日の行が無いので書かない" : ""}`);
  // 内覧（同じ晩の viewing_sync:conversations の行から・新しい読み無し）
  const { data: vs } = await sb.from("quality_daily").select("day, value, n").eq("metric", "viewing_sync:conversations").eq("day", day).maybeSingle();
  const vm = viewingSyncMatchOf(vs as { value: number | null; n: number | null } | null);
  if (vm) rows.push({ day, metric: "viewing_sync:match", scope: "all", value: vm.value, n: vm.n, detail: { from: "viewing_sync:conversations" }, source });
  console.log(`内覧: 記録が会話と合う ${vm ? `${vm.value}%（${vm.n}会話）` : "（今日の viewing_sync の行が無い）"}`);
  // 見積（物件の地図 --prod の見積書の照らし・exam-cache/property-map.json）
  const pm = (() => { try { return JSON.parse(readFileSync(join(examCacheRoot(), "property-map.json"), "utf8")); } catch { return null; } })();
  const em = estimatePropertyMatchOf(pm, day);
  if (em) rows.push({ day, metric: "estimate:property_match", scope: "all", value: em.value, n: em.n, detail: { from: "property-map.json prodMixups.estimate_sheet" }, source });
  // 2027-01-02 作業員W2（#2255 の次）: 見積の押下が窓（14日）に無い日は1行も書かず、流れの点検が止まった書き手と見分けられなかった（12/27 #1888・条件つきの表に手で足していた）。
  //   今日の物件の地図（pm.day＝今日・本番の照らしつき）があるのに見積の押下が0の日だけ estimate:_thin（地図が古い日は書かない＝地図の止まりは書き手の止まりとして見える）
  const emThinN = estimateThinInputOf(pm, day);
  if (emThinN != null) rows.push(...thinDayRowsFor({ families: ["estimate"], rows: rows.map((r) => ({ metric: String(r.metric) })), day, source, inputN: emThinN, min: 1, why: THIN_DAY_FAMILIES.estimate.why }));
  console.log(`見積: 見積書の物件が合う ${em ? `${em.value}%（${em.n}番）` : emThinN != null ? "（見積の押下が14日の窓に0＝材料の足りない日の1行 estimate:_thin）" : "（今日の物件の地図の --prod が無い）"}`);
  // 物件出し（2026-12-02 作業員C の audit-property-map --prod --write が書く prodByStage＝前の30日・申込の前の本番の葉の段・C e7772eea9）
  const ps = pm?.prodByStage as { day?: string; byStage?: Record<string, number>; convs?: number; days?: number } | undefined;
  const pc = ps && ps.day === day ? pickupChosenRateOf(ps.byStage) : null;
  if (pc) rows.push({ day, metric: "pickup:chosen_rate", scope: "all", value: pc.value, n: pc.n, detail: { from: "property-map.json prodByStage", convs: ps?.convs ?? null, days: ps?.days ?? null }, source });
  console.log(`物件出し: 内覧が決まった段まで進んだ葉 ${pc ? `${pc.value}%（葉 ${pc.n}・会話 ${ps?.convs ?? "—"}）` : "（今日の物件の地図の prodByStage が無い）"}`);
  // 竹内さんへの質問
  const { data: oq } = await sb.from("owner_questions").select("status, answered_at, kb_id").eq("status", "answered").order("answered_at", { ascending: false }).limit(1000);
  const ak = answeredToKbOf((oq ?? []) as Array<{ status: string; answered_at: string | null; kb_id: string | null }>, now);
  if (ak.value != null) rows.push({ day, metric: "owner_q:answered_to_kb", scope: "all", value: ak.value, n: ak.n, source });
  console.log(`竹内さんへの質問: 前の30日に答えた ${ak.n} のうち設計知見まで届いた ${ak.value ?? "—"}%`);
  if (process.argv.includes("--write") && rows.length) {
    const { error } = await sb.from("quality_daily").upsert(rows, { onConflict: "day,metric,scope" });
    if (error) throw new Error(error.message);
    console.log(`書いた: quality_daily ${rows.length}行（${day}）`);
  }
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
