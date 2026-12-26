// scripts/audit-map-axis.ts — 地図を軸の点検の1枚の表を本番の数で作る（台帳 #1762・柱4・LLM 0・読むだけ／--write の時だけ quality_daily に1行）
//
// 2026-12-27 作業員W1（統括役 12/27 4時・#1762）。数え方の正本は scripts/lib/map-axis-table.ts（純関数・試験 scripts/lib/__tests__/map-axis-table.test.ts）。
//   読む物（数と鍵の名前だけ・本文・名前・会話 id は出さない・YUMA は除く）:
//     brain_decision_logs の digest.ar・digest.mtk（直近 --days 日）＝連携
//     line_watch_turns（見張りの判定のある番・本文なしの欄）× brain_decision_logs.digest.cdv（判断書の記録が始まった日から昨日まで）＝統括
//     quality_daily の route:station:<鍵>:here／next／progress（竹内さんの番・直近5日の一番新しい日）＝把握
//     work_items の開いた「地図の穴: route:…/station=<鍵>」の行＝台帳の穴
//   使い方: npx tsx --env-file=.env.local scripts/audit-map-axis.ts [--days=7] [--out=memory/map_axis_table.md|auto] [--write]
//     --write は quality_daily に map_axis:holes の1行（scope all・値＝穴の数・detail に鍵ごとの穴）。--out=auto は <exam-cache>/map-axis/latest.md（作業ツリーを汚さない）
//   2026-12-27 統括役 4時台の OK（夜の鎖に --write を足す・条件5つ）: ①1日1行の上書き（quality_daily_uniq の day・metric・scope で upsert）
//     ②読みは fetchAllRows の .range（.limit(1000超) を使わない）③夜の鎖（22〜8時）だけ・LLM 0（--write は昼は書かずに終わりの番号 1）
//     ④見張り: scripts/lib/quality-chain-health.ts の NIGHT_JOBS（流れの点検が読む）⑤試験: 同じ日に2回書いても1行（map-axis-table.test）
//     晩の鎖の置き場は scripts/lib/exam-night-jobs.ts の nightZeroCostSteps（駅ごとの物差しの後＝同じ晩の route:station を読む）
import { createClient } from "@supabase/supabase-js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { examCacheRoot } from "./lib/llm-cassette";
import { actualFirstMoveOf, HAND_FROM_DAY } from "../app/lib/conductor-decision-hand";
import { YUMA_CONVERSATION_ID } from "../app/lib/test-conversations";
import { stationKey } from "../app/lib/route-station-daily";
import { STAGED_SWITCHES } from "../app/lib/switch-stage";
import { SWITCH_TARGET_MARK, writerMarkTable } from "./lib/exam-snapshot-need";
import {
  conductorCellsOf, coverFromTurns, graspCellsOf, holesByType, type RecordTurn, MAP_STATION_MARKS, type MarkWhyInput, mapAxisNightWindowOk, writeMapAxisDaily, keyOfAr, linkCellsOf, mapAxisMarkdown, mapAxisQualityRow, mapAxisRows, marksOfMtk,
  MAP_AXIS_HOLE_JA, MAP_AXIS_HOLE_ORDER, type ConductorTurn, type GraspRow, type LinkTurn,
} from "./lib/map-axis-table";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const jstStamp = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");

type Page<T> = (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
/** 読みは全部 fetchAllRows（.range の頁・統括役の条件②） */
const readAll = <T,>(mk: Page<T>, max = 20_000): Promise<T[]> => fetchAllRows<T>(mk, { max, label: "audit-map-axis" });

(async () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const sb = createClient(url, key);
  const nowMs = Date.now();
  if (flag("write") && !mapAxisNightWindowOk(nowMs)) { console.error("書かない: --write は夜の鎖（JST 22〜8時）だけ（統括役 12/27 の条件③）。表だけなら --write を外す"); process.exit(1); }
  const days = Math.max(1, Number(arg("days", "7")) || 7);

  // 連携: 判断の記録の駅と材料の印
  const since = new Date(nowMs - days * 86_400_000).toISOString();
  type D = { conversation_id: string | null; ar: string | null; mtk: string | null };
  const ds = await readAll<D>((f, t) => sb.from("brain_decision_logs").select("conversation_id, ar:digest->>ar, mtk:digest->>mtk").gte("created_at", since).order("created_at").range(f, t) as unknown as PromiseLike<{ data: D[] | null; error: { message: string } | null }>);
  const linkTurns: LinkTurn[] = ds.filter((d) => d.conversation_id !== YUMA_CONVERSATION_ID).flatMap((d) => { const key = keyOfAr(d.ar); return key ? [{ key, marks: marksOfMtk(d.mtk), conv: d.conversation_id }] : []; });

  // 統括: 見張りの番 × 判断書（判断書の記録が始まった日から昨日まで＝窓の閉じた日だけ）
  const s0 = new Date(`${HAND_FROM_DAY}T00:00:00+09:00`).toISOString();
  const e0 = new Date(`${jstDay(nowMs)}T00:00:00+09:00`).toISOString();
  type W = { conversation_id: string; decision_id: string | null; brain_action: string | null; verdict: string | null; writer: string | null; fm: unknown; t0: string | null; staff_aix: unknown };
  const ws = (await readAll<W>((f, t) => sb.from("line_watch_turns")
    .select("conversation_id, decision_id, brain_action, verdict, writer:verdict_detail->>staff_writer, fm:verdict_detail->first_move, t0:staff_texts->0->>at, staff_aix")
    .gte("customer_turn_at", s0).lt("customer_turn_at", e0).not("verdict", "is", null).neq("verdict", "na").not("decision_id", "is", null)
    .order("id").range(f, t) as unknown as PromiseLike<{ data: W[] | null; error: { message: string } | null }>)).filter((r) => r.conversation_id !== YUMA_CONVERSATION_ID && r.decision_id);
  const ids = [...new Set(ws.map((r) => r.decision_id as string))];
  const cdvOf = new Map<string, { cdv: unknown; ar: string | null }>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await sb.from("brain_decision_logs").select("id, cdv:digest->cdv, ar:digest->>ar").in("id", ids.slice(i, i + 100)).limit(100);
    if (error) throw new Error(error.message);
    for (const d of (data ?? []) as Array<{ id: string; cdv: unknown; ar: string | null }>) cdvOf.set(d.id, { cdv: d.cdv, ar: d.ar });
  }
  const conductorTurns: ConductorTurn[] = [];
  for (const r of ws) {
    const d = cdvOf.get(r.decision_id as string);
    const c = d?.cdv && typeof d.cdv === "object" ? (d.cdv as Record<string, unknown>) : null;
    const k = c && (typeof c.n === "string" || typeof c.b === "string") ? stationKey(typeof c.n === "string" ? c.n : null, typeof c.b === "string" ? c.b : null) : keyOfAr(d?.ar ?? null);
    if (!k) continue;
    conductorTurns.push({ key: k, writer: r.writer, actual: actualFirstMoveOf({ verdict: r.verdict, writer: r.writer, fm: r.fm, t0: r.t0, staff_aix: r.staff_aix, brain_action: r.brain_action }), cdv: d?.cdv ?? null });
  }

  // 把握: 毎朝の駅ごとの3つ（竹内さんの番）
  const g = await readAll<GraspRow>((f, t) => sb.from("quality_daily").select("day, metric, value, n").like("metric", "route:station:%").eq("scope", "takeuchi").gte("day", jstDay(nowMs - 5 * 86_400_000)).order("day").range(f, t) as unknown as PromiseLike<{ data: GraspRow[] | null; error: { message: string } | null }>);

  // 台帳: 開いた地図の穴の行
  const wi = await readAll<{ id: number; title: string }>((f, t) => sb.from("work_items").select("id, title").like("title", "地図の穴: route:%station=%").not("stage", "in", "(done,dropped)").order("id").range(f, t) as unknown as PromiseLike<{ data: Array<{ id: number; title: string }> | null; error: { message: string } | null }>);

  // 土台の覆い: 竹内さんの全部の記録（W2 の full-record・scope in）の番ごとに作戦の表の葉に入るか（読むのは駅・分かれ道・合図・一手だけ）
  const frDir = arg("full-record", join(examCacheRoot(), "full-record"));
  const frFile = join(frDir, "turns.jsonl");
  const recordTurns: RecordTurn[] = existsSync(frFile)
    ? readFileSync(frFile, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as { scope?: string; station?: string | null; branch?: string | null; signal?: string[]; act?: string | null })
        .filter((t) => t.scope === "in").map((t) => ({ station: t.station ?? null, branch: t.branch ?? null, signals: Array.isArray(t.signal) ? t.signal : [], act: t.act ?? null }))
    : [];

  const grasp = graspCellsOf(g);
  const rows = mapAxisRows({ link: linkCellsOf(linkTurns), conductor: conductorCellsOf(conductorTurns), grasp, ledger: wi, cover: recordTurns.length ? coverFromTurns(recordTurns) : undefined });
  const graspDay = [...grasp.values()].map((c) => c.day).filter((x): x is string => !!x).sort().pop() ?? null;
  // 連携の訳: 印ごとの本番の番と、印を出すスイッチ（ブレインの段の名簿 SWITCH_TARGET_MARK・書き手の段）・コードの既定・段の表（段の名前だけ読む）
  const ov = await readAll<{ switch_name: string; stage: string | null }>((f, t) => sb.from("rollout_overrides").select("switch_name, stage").order("switch_name").range(f, t) as unknown as PromiseLike<{ data: Array<{ switch_name: string; stage: string | null }> | null; error: { message: string } | null }>);
  const tableOf = new Map(ov.map((o) => [o.switch_name, o.stage ?? null]));
  const stageStr = (s: unknown): string => { const o = s as { kind?: string; pct?: number } | undefined; return !o?.kind ? "off" : o.kind === "pct" ? `pct:${o.pct}` : o.kind; };
  const defOf = new Map(STAGED_SWITCHES.map((s) => [s.name, stageStr(s.defaultStage)]));
  const swOfMark = new Map<string, string[]>();
  for (const [sw, m] of [...Object.entries(SWITCH_TARGET_MARK), ...Object.entries(writerMarkTable())]) { const a = swOfMark.get(m) ?? []; if (!a.includes(sw)) a.push(sw); swOfMark.set(m, a); }
  const markWhy: MarkWhyInput[] = MAP_STATION_MARKS.map((m) => ({
    mark: m, n: linkTurns.filter((t) => t.marks.includes(m)).length,
    switches: (swOfMark.get(m) ?? []).map((sw) => ({ name: sw, def: defOf.get(sw) ?? null, table: tableOf.has(sw) ? (tableOf.get(sw) as string | null) : null })),
  }));

  const md = mapAxisMarkdown(rows, { at: jstStamp(nowMs), linkDays: days, linkTurns: linkTurns.length, handFrom: HAND_FROM_DAY, handTurns: conductorTurns.length, graspDay, coverTurns: recordTurns.length, markWhy });

  const out0 = arg("out");
  const out = out0 === "auto" ? join(examCacheRoot(), "map-axis", "latest.md") : out0;
  if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, md.replace(/\r?\n/g, "\r\n")); console.log(`書いた: ${out}`); } else process.stdout.write(md);
  const by = holesByType(rows);
  console.log(`連携 ${linkTurns.length}番・統括 ${conductorTurns.length}番・把握の日 ${graspDay ?? "—"}・台帳の地図の穴 ${wi.length}行`);
  for (const h of MAP_AXIS_HOLE_ORDER) if (by[h].length) console.log(`  ${MAP_AXIS_HOLE_JA[h]}: ${by[h].length}`);
  if (flag("write")) {
    const row = mapAxisQualityRow(rows, jstDay(nowMs));
    await writeMapAxisDaily(sb as never, row);
    console.log(`quality_daily に ${row.metric}（${row.day}・値 ${row.value}・n ${row.n}）`);
  }
})().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
