// scripts/audit-ext-speed-daily.ts — 拡張の判定のサーバーの秒・近い番の意見の時間切れを1日分数えて quality_daily に（LLM なし・読むのは1日分だけ）
//
// 2026-12-23 作業員W2（台帳 #1481）: 数え方は scripts/lib/ext-speed-daily.ts（純関数）。ここは読む・書くだけ。
//   読む: その日（JST）の search_audits の steps（1日 数十回）・brain_decision_logs の digest.nop・ci・mtk（1日分・その3つの鍵だけ）
//   書く（--write の時だけ）: quality_daily の ext:judge_srv_ms・ext:judge_srv_ms_p90・brain:material_timeout:near_opinion・brain:material_timeout:overdue（scope=all）
//   2026-12-26 作業員W1（#1789）: digest.noe も読み、時計で切れた番だけの brain:material_timeout:near_opinion_clock を足す（near_opinion の数は今まで通り nop だけ）
//   2026-12-28 作業員W1（#1964）: digest.sxt も読み、駅の想定の表の読みの brain:material_timeout:station_expect を足す（sxt のある番が1つでもある日だけ・STATION_EXPECT_LINE 既定 off）
//   2026-12-28 作業員W1（#2004 ④）: digest.mtt も読み、地図の木の読みの brain:material_timeout:map_tree を足す（mtt のある番が1つでもある日だけ・MAP_TREE_LINE 既定 off）
//   呼ぶ所: 毎朝の自己改善（scripts/self-improve.ts・主の日）。JST 9〜22時は読まない（昼の重い読みの決まり）
// 実行: npx tsx --env-file=.env.local scripts/audit-ext-speed-daily.ts [--day=2026-12-22] [--write]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { judgeSrvDaily, nearOpinionTimeoutDaily, nearOpinionClockDaily, overdueTimeoutDaily, stationExpectReadDaily, mapTreeReadDaily, extSpeedRows, extSpeedMorningLine, type SpeedStep } from "./lib/ext-speed-daily";
import { thinDayRowsFor, THIN_DAY_FAMILIES } from "../app/lib/quality-thin-day"; // 2027-01-02 作業員W2（#2255 の次）: 送信の秒が0の日は ext:_thin の1行

const jstDay = (ms: number) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
const jstHour = (ms: number) => new Date(ms + 9 * 3600e3).getUTCHours();
const MAX_AUDITS = 1500, MAX_DECISIONS = 20000;

export async function runExtSpeedDaily(o: { sb: SupabaseClient; day?: string; write?: boolean; quiet?: boolean; nowMs?: number }): Promise<{ line: string; rows: number; skipped?: string }> {
  const now = o.nowMs ?? Date.now();
  const day = o.day ?? jstDay(now - 86_400_000);
  if (jstHour(now) >= 9 && jstHour(now) < 22) return { line: `- 拡張の重さ・材料の時間切れ（${day}）: 昼（JST 9〜22時）は数えない`, rows: 0, skipped: "daytime" };
  const from = new Date(`${day}T00:00:00+09:00`).toISOString(), to = new Date(Date.parse(from) + 86_400_000).toISOString();
  const audits: Array<{ steps?: SpeedStep[] | null }> = [];
  for (let i = 0; i < MAX_AUDITS; i += 250) {
    const { data, error } = await o.sb.from("search_audits").select("steps").gte("created_at", from).lt("created_at", to).order("created_at").range(i, i + 249);
    if (error) throw new Error(`search_audits: ${error.message}`);
    audits.push(...((data ?? []) as unknown as Array<{ steps?: SpeedStep[] | null }>));
    if (!data || data.length < 250) break;
  }
  const nops: Array<string | null> = [];
  const nearRows: Array<{ nop: string | null; noe: string | null }> = [];
  const odRows: Array<{ ci: string | null; mtk: string | null }> = [];
  const sxRows: Array<{ sxt: string | null; mtk: string | null }> = [];
  const mtRows: Array<{ mtt: string | null; mtk: string | null }> = [];
  for (let i = 0; i < MAX_DECISIONS; i += 1000) {
    const { data, error } = await o.sb.from("brain_decision_logs").select("nop:digest->>nop, noe:digest->>noe, ci:digest->>ci, mtk:digest->>mtk, sxt:digest->>sxt, mtt:digest->>mtt").gte("created_at", from).lt("created_at", to).order("created_at").range(i, i + 999);
    if (error) throw new Error(`brain_decision_logs: ${error.message}`);
    const ds = (data ?? []) as unknown as Array<{ nop: string | null; noe: string | null; ci: string | null; mtk: string | null; sxt: string | null; mtt: string | null }>;
    nops.push(...ds.map((r) => r.nop));
    nearRows.push(...ds.map((r) => ({ nop: r.nop, noe: r.noe })));
    odRows.push(...ds.map((r) => ({ ci: r.ci, mtk: r.mtk })));
    sxRows.push(...ds.map((r) => ({ sxt: r.sxt, mtk: r.mtk })));
    mtRows.push(...ds.map((r) => ({ mtt: r.mtt, mtk: r.mtk })));
    if (!data || data.length < 1000) break;
  }
  const judge = judgeSrvDaily(audits);
  const near = nearOpinionTimeoutDaily(nops);
  const nearClock = nearOpinionClockDaily(nearRows); // #1789: 時計だけ（near の数は nops だけ＝変わらない）
  const sx = stationExpectReadDaily(sxRows); // #1964: 駅の想定の表の読み（sxt の無い日は行を作らない）
  const mt = mapTreeReadDaily(mtRows); // #2004 ④: 地図の木の読み（mtt の無い日は行を作らない）
  // 前の日（同じ数）を並べる（quality_daily の数行だけ）
  const prevDay = jstDay(Date.parse(from) - 86_400_000);
  const { data: pq } = await o.sb.from("quality_daily").select("metric,value").eq("day", prevDay).eq("scope", "all").in("metric", ["ext:judge_srv_ms", "brain:material_timeout:near_opinion", "brain:material_timeout:overdue", "brain:material_timeout:near_opinion_clock", "brain:material_timeout:station_expect", "brain:material_timeout:map_tree"]);
  const pv = new Map(((pq ?? []) as unknown as Array<{ metric: string; value: number | null }>).map((r) => [r.metric, r.value] as const));
  // 期日超えの時間切れの印は 12/23 の直しの出しから＝前の日に行があるか、その日に切れた番がある時だけ「数えている」
  const overdue = { day: overdueTimeoutDaily(odRows), live: pv.has("brain:material_timeout:overdue") };
  const rows = extSpeedRows(judge, near, overdue, nearClock, sx, mt);
  const line = extSpeedMorningLine(day, judge, near, { judgeP50: pv.get("ext:judge_srv_ms") ?? null, nearShare: pv.get("brain:material_timeout:near_opinion") ?? null, overdueShare: pv.get("brain:material_timeout:overdue") ?? null, nearClockShare: pv.get("brain:material_timeout:near_opinion_clock") ?? null, stationExpectShare: pv.get("brain:material_timeout:station_expect") ?? null, mapTreeShare: pv.get("brain:material_timeout:map_tree") ?? null }, overdue, nearClock, sx, mt);
  // 2027-01-02 作業員W2（#2255 の次）: 拡張の送信の秒が0の日は ext の行を書かず、流れの点検が止まった書き手と見分けられなかった（01/01 #2190 ③・条件つきの表に手で足していた）。
  //   書く行の無い ext に ext:_thin の1行（value は null・n＝送信の秒のある回）。brain:* は書き手の多い族なので付けない
  const thin = thinDayRowsFor({ families: ["ext"], rows, day, source: "audit-ext-speed-daily", inputN: judge?.n ?? 0, min: 1, why: THIN_DAY_FAMILIES.ext.why });
  if (o.write && (rows.length || thin.length)) {
    const payload = [...rows.map((r) => ({ day, metric: r.metric, scope: "all", value: r.value, n: r.n, source: "audit-ext-speed-daily", detail: r.detail })), ...thin];
    const { error } = await o.sb.from("quality_daily").upsert(payload, { onConflict: "day,metric,scope" });
    if (error) throw new Error(`quality_daily: ${error.message}`);
  }
  if (!o.quiet) console.log(`${line}\n  検索の回 ${audits.length}・判定の行 ${nops.length}・${o.write ? `quality_daily に ${rows.length}行${thin.length ? `・材料の足りない日 ${thin.map((r) => r.metric).join("・")}` : ""}` : "書かない（--write で書く）"}`);
  return { line, rows: o.write ? rows.length : 0 };
}

if (process.argv[1] && /audit-ext-speed-daily\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  runExtSpeedDaily({ sb, day: arg("day"), write: process.argv.includes("--write") })
    .then((r) => { if (r.skipped) console.log(r.line); process.exit(0); })
    .catch((e) => { console.error(e); process.exit(1); });
}
