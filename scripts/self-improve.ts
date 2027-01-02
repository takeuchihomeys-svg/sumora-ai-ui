// scripts/self-improve.ts — 自己改善の統括の毎朝の1枚（LLM なし・作業員N・2026-11-21・台帳 #473）
//
// 竹内さん 11/21「自己改善できるように、そこを統括するものも作る。俺からの指示や思考がそこで構築され自動化される仕組み」。
//   memory/self_improve_cycle_1121.md のサイクルを毎朝1回、決まった計算で回す（統括役が手で回していた物の自動化）。新しい Vercel の cron は足さない＝毎朝の見回りから呼ぶ。
//   1 方針: 竹内さんの指摘（owner_pointers・閉じていない行）を型と分野で重み付け（7日以内は2倍）→ 今の重点の型・分野
//   2 外れ: 前の日（JST）の本番の物差し（line_watch_turns の一致・AIX の最初の一手の一致・竹内さんの番／全体）・重点の型の点検（owner-feedback-check）・試験（exam_runs の前の24時間）
//   3 組む: ①直しの候補（点検の穴）②今夜の試験の候補（指摘の直し中の問題・悪化0待ちのスイッチ）③on の候補（passed）④竹内さんへの確認（owner_questions の open・KB の下書き）
//   4 出す: memory/self_improve_daily/<日>.md・quality_daily（--write）・cron_run_logs（cron_name=self-improve）
//   5 学ぶ: 方針は毎回 owner_pointers から作る＝竹内さんの新しい指摘が入れば次の朝に自動で変わる
// 実行: npx tsx --env-file=.env.local scripts/self-improve.ts [--day=2026-11-20] [--write] [--out=<md>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync, mkdirSync, readFileSync, rmSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { POINTER_KIND_JA, type PointerKind } from "../app/lib/owner-pointers";
import { pointersForExam } from "../app/lib/owner-pointers-server";
import { LINKAGE_SWITCH_DEFAULTS } from "../app/lib/linkage-switch-defaults";
import { runChecks, gapRowsOf, isStubCheck } from "./owner-feedback-check";
import { sweepDecisionPointers, decisionSweepLine } from "./owner-feedback-check"; // 2027-01-02 統括役: 型が「その他」の指摘の点検
import { isTestConversation, isNoLineTestConversation } from "../app/lib/test-conversations";
import { checkLinkage, linkWeakLedgerItems } from "./check-linkage";
import { loadLinkStatus } from "./audit-conductor-duty";
import { LINKAGE_MAP } from "../app/lib/linkage-map";
import { CONDUCTOR_DUTY, conductorDutyOf, conductorDutySummary, conductorDutyGapsToAdd, dutyGapLinks, dutyDoneCount, dutyChanges, type DutyLedgerItem } from "./lib/conductor-duty";
import { checkConductor, CAUSE_JA, type Cause } from "./check-conductor";
import { checkFoundation } from "./check-foundation";
import { checkStale } from "./check-stale";
import { checkImproveFlow } from "./check-improve-flow"; // 2026-12-23 統括役（KB 9e0ef8e5）: 改善を回す流れの詰まり
import { flowMorningLines, flowLedgerTitle, mechanismParts } from "./lib/improve-flow-bottlenecks";
import { checkDecisionsReflected, decisionsMorningLines, offFixTop } from "./check-decisions-reflected";
import { scanStageReach, overrideEnvOnly, overrideEnvOnlyLines } from "./lib/stage-coverage";
import { maskNames } from "./lib/decisions-reflected";
import { subdivideMorningLine, subdivideDoneWeekOf, SUBDIVIDE_TITLE_HEAD } from "./lib/subdivide-leaves"; // 2026-12-07 作業員L 2代目（細かくできる葉の朝の1行）
import { checkWindows, isNightJst } from "./check-windows";
import { isWindowGap, windowGapLedgerItem } from "./lib/read-windows";
import { ledgerAreaFromTitle } from "../app/lib/ledger-area-dict"; // 2026-12-31 統括役（#1886）: 自動で作る行の分野を題から推す（推せない時の分野は呼ぶ所で決める）
import { checkCountVerified } from "./check-count-verified";
import { UNVERIFIED_JA, countGapsForLedger, countLedgerClose, countCloseOn, COUNT_TITLE_HEAD, COUNT_CLOSE_MIN_AGE_DAYS, type CountOpenRow } from "./lib/count-verified";
import { checkOffPath, isOffPathGap } from "./check-off-path";
import { addFoundGaps, type FoundGap } from "./lib/found-gap-ledger";
import { weakLeafRowsOf, weakLeafMorningLine, leafCoveredByOpen, WEAK_LEAF_MIN_MISSES, HOLE_TITLE_HEAD, WEAK_LEAF_TITLE_HEAD, mapHoleLedgerClose, mapHoleCloseOn, MAP_HOLE_CLOSE_MIN_AGE_DAYS, type OpenItem, type HoleOpenRow } from "./lib/weak-leaf-ledger";
import { currentOwnerOf } from "./lib/live-owner";
import { superviseProLine, type QdRow } from "./lib/supervise-pro-line";
import { flexMetricsOf, trustMetricsOf, routeSgMatchRowsOf, tsunagiRowsOf, type OffPatternJson, type PromiseKeptRow, type RouteProgressRow, type TsunagiCensusJson } from "./lib/flex-daily";
import { stationStatsOf, stationMetricRowsOf, weakStationsOf, type RouteStationRow } from "../app/lib/route-station-trust";
import { misreadMetricRowsOf, misreadRowsOfTurns, MISREAD_ALL_METRIC, type MisreadRow } from "../app/lib/route-station-misread";
import { loadRouteAllMaterial } from "./lib/route-misread-all";
import { propertyStageMetricRowsOf, stageRecordsByConvOf, PROPERTY_STAGE_METRIC } from "../app/lib/route-property-stages";
import { stationWindowFromRow, stationWindowStepNote } from "../app/lib/route-station-daily";
import { countChangeMorningLine } from "./lib/count-change-marks";
import { linkHolesMorningLine } from "./lib/switch-links";
import { toolMapMorningLine, type ToolPlace } from "./lib/tool-route-map";
import { examCacheRoot as examCacheRootTm } from "./lib/llm-cassette";
import { buildSwitchLinks } from "./build-switch-links";
import { comboDaily } from "./lib/combo-daily";
import { foundationFill } from "./foundation-fill";
import { fillNotShrinking, foundationLedgerClose, foundationCloseOn, FOUND_CLOSE_MIN_AGE_DAYS, type FoundOpenRow } from "./lib/foundation-fill";
import { groupOf, FIRST_MOVE_GROUPS, aixEditOfDay, writerLinkageNow, needsFix, GROWTH_OWNERS, pointersOfItems, pickupUnderstandingNow, runTsx, appealViaToolNow, estimateDoneUnsentNow, lastJsonLine, writerMetricRowsForQd } from "./lib/self-improve-growth";
import { existsSync as existsSyncPU } from "node:fs";
import { inOriginMain } from "./check-foundation";
import { mapDaily, type QdOut } from "./lib/metric-map-server";
import { orderSheetLines } from "./lib/sheet-order";
import { isHoleReachDay, holesNotReached, holesMaxNew, type HoleRow } from "./lib/hole-reach-weekly";
import { fetchAllRowsResult } from "./lib/fetch-all-rows";
import { brainLossBlock } from "./lib/brain-loss-block"; // 2026-12-10 作業員D: ブレインの手が文で消える型の上位5（読むだけ）
import { aixRootBlock } from "./lib/aix-root-block"; // 2026-12-10 作業員D: AIX のボタン・ピッカー 竹内さんの押した物 vs ブレインの予測（読むだけ・KB 8f01c623）
import { withoutThinDay } from "../app/lib/quality-thin-day"; // 2027-01-02 作業員W2（#2255）: 材料の足りない日の1行（image_fill:_thin）は欄に数えない・別の1行
import { linkBreakBlock } from "./lib/link-break-metrics"; // 2026-12-25 作業員W1（#1719）: 切れ目の物差し（つなぎ別・ブレイン→文／ブレイン→AIX・読むだけ）

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
const MEMORY_DIR = "C:/Users/竹内 悠馬/sumora-ai-ui/memory/self_improve_daily";

const jstDay = (ms: number) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);

/** 1 方針（純関数）: 指摘の型・分野の重み（7日以内は2倍・主の型は1.5倍） */
export function focusOf(rows: Array<{ kinds: string[]; areas: string[]; said_at: string; source?: string | null }>, nowMs: number) {
  const kw: Record<string, number> = {}, aw: Record<string, number> = {};
  for (const r of rows) {
    // 竹内さんの言葉そのまま（chat・work_item）を重く・設計知見から埋めた決定（meeting）は 0.5倍（統括役 11/21）
    const w = (nowMs - Date.parse(r.said_at) <= 7 * 86_400_000 ? 2 : 1) * (r.source === "meeting" ? 0.5 : 1);
    (r.kinds ?? []).forEach((k, i) => { if (k !== "other") kw[k] = (kw[k] ?? 0) + w * (i === 0 ? 1.5 : 1); });
    for (const a of r.areas ?? []) if (a !== "other") aw[a] = (aw[a] ?? 0) + w;
  }
  const top = (o: Record<string, number>, n: number) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ k, w: Math.round(v * 10) / 10 }));
  return { kinds: top(kw, 3), areas: top(aw, 3) };
}

const famOf = (t: string | null | undefined) => (t === "property_send" || t === "property_recommendation" ? "property" : String(t ?? ""));
/** 1日の本番の物差し: 返信の一致（line_watch_turns の verdict）と、AIX の最初の一手（scripts/audit-aix-first-move.ts と同じ数え方:
 *  押した AIX の直前24時間のブレインの判断の後に、お客様の新しい発言もスタッフの手打ちも無い番・ブレインが aix で同じ系統なら一致）。竹内さんの番は messages.staff_writer */
/** 2026-12-07 作業員D: その日の番のうち判定が付いた数（na を除く）。主の日の判定の割合の1行に */
async function judgedShare(d: string): Promise<{ n: number; judged: number } | null> {
  try {
    const s0 = new Date(`${d}T00:00:00+09:00`).toISOString(), e0 = new Date(Date.parse(s0) + 86_400_000).toISOString();
    const { data, error } = await sb.from("line_watch_turns").select("verdict").gte("customer_turn_at", s0).lt("customer_turn_at", e0).limit(5000);
    if (error) return null;
    const rs = ((data ?? []) as Array<{ verdict: string | null }>).filter((r) => r.verdict !== "na");
    return { n: rs.length, judged: rs.filter((r) => r.verdict != null).length };
  } catch { return null; }
}
/** 2026-12-07 作業員D: 朝の1枚の前に見張りの判定を追いつかせる（cron line-watch-eval と同じ関数・直近2日・quality_daily の返信の一致も足し直す）。
 *  --write の時だけ・JST 9〜22時はしない。返りは1枚に添える短い注（失敗しても1枚は出す） */
async function catchUpWatchEval(nowMs: number): Promise<string> {
  if (!process.argv.includes("--write") || String(process.env.SELF_IMPROVE_EVAL_FIRST ?? "").trim().toLowerCase() === "off") return "";
  const h = new Date(nowMs + 9 * 3600e3).getUTCHours();
  if (h >= 9 && h < 22) return "（判定の追いつきは営業時間なので飛ばした）";
  try {
    const { evaluateLineWatchTurns } = await import("../app/lib/line-watch-eval-server");
    const r = await evaluateLineWatchTurns(sb as never, { days: 2 });
    try { const q = await import("../app/lib/quality-daily-server"); if (q.qualityDailyFromEvalOn()) await q.refreshReplyMatchDays(sb as never, 3, nowMs); } catch { /* 足し直せなくても1枚は出す */ }
    return `（朝に判定を追いつかせた: 判定 ${r.judged}・窓が開いている ${r.pending}）`;
  } catch (e) { return `（判定の追いつきに失敗: ${String(e instanceof Error ? e.message : e).slice(0, 60)}）`; }
}
async function measureDay(d: string) {
  const s0 = new Date(`${d}T00:00:00+09:00`).toISOString(), e0 = new Date(Date.parse(s0) + 86_400_000).toISOString();
  const { data: wt } = await fetchAllRowsResult((f, t) => sb.from("line_watch_turns").select("verdict,vd_writer:verdict_detail->>staff_writer").gte("customer_turn_at", s0).lt("customer_turn_at", e0).not("verdict", "is", null).neq("verdict", "na").order("id").range(f, t) /* 2026-11-29 作業員L: 1回 1,000行の上限で切れない（前は .limit(3000)） */);
  const turns = (wt ?? []) as Array<{ verdict: string; vd_writer: string | null }>;
  const isMatch = (v: string) => v === "same" || v === "same_meaning";
  const m = (rs: typeof turns) => ({ n: rs.length, match: pct(rs.filter((r) => isMatch(r.verdict)).length, rs.length) });
  const { data: us } = await sb.from("aix_usage_logs").select("conversation_id,aix_type,sent_at,created_at,line_message_id").gte("sent_at", s0).lt("sent_at", e0).not("aix_type", "is", null).limit(3000);
  const presses = ((us ?? []) as Array<{ conversation_id: string; aix_type: string; sent_at: string | null; created_at: string; line_message_id: string | null }>).filter((u) => !isTestConversation(u.conversation_id) && !isNoLineTestConversation(u.conversation_id));
  const byConv = new Map<string, typeof presses>();
  for (const u of presses) byConv.set(u.conversation_id, [...(byConv.get(u.conversation_id) ?? []), u]);
  const first: Array<{ writer: string | null; kind: "same" | "other" | "reply"; group: string }> = [];
  for (const [c, list] of byConv) {
    const from = new Date(Date.parse(s0) - 86_400_000).toISOString();
    const [mq, bq] = await Promise.all([
      sb.from("messages").select("sender,created_at,is_aix_generated,staff_writer,line_message_id").eq("conversation_id", c).gte("created_at", from).lt("created_at", e0).order("created_at").limit(3000),
      fetchAllRowsResult((f, t) => sb.from("brain_decision_logs").select("created_at,suggested_action,suggested_reply_mode").eq("conversation_id", c).gte("created_at", from).lt("created_at", e0).order("created_at").order("id").range(f, t) /* 2026-11-29 作業員L: 1回 1,000行の上限で切れない（前は .limit(2000)） */),
    ]);
    const ms = (mq.data ?? []) as Array<{ sender: string; created_at: string; is_aix_generated: boolean | null; staff_writer: string | null; line_message_id: string | null }>;
    const bs = (bq.data ?? []) as Array<{ created_at: string; suggested_action: string | null; suggested_reply_mode: string | null }>;
    for (const u of list) {
      const at = Date.parse(u.sent_at ?? u.created_at);
      const b = [...bs].reverse().find((x) => Date.parse(x.created_at) <= at && at - Date.parse(x.created_at) <= 86_400_000);
      if (!b) continue;
      const bt = Date.parse(b.created_at);
      if (ms.some((x) => Date.parse(x.created_at) > bt && Date.parse(x.created_at) < at - 5000 && (x.sender === "customer" || (x.sender === "staff" && !x.is_aix_generated)))) continue;
      const w = ms.find((x) => x.line_message_id && x.line_message_id === u.line_message_id)?.staff_writer ?? null;
      first.push({ writer: w, group: groupOf(u.aix_type), kind: b.suggested_reply_mode === "aix" && famOf(b.suggested_action) === famOf(u.aix_type) ? "same" : b.suggested_reply_mode === "aix" ? "other" : "reply" });
    }
  }
  const f = (rs: typeof first) => ({ n: rs.length, rate: pct(rs.filter((r) => r.kind === "same").length, rs.length), reply: rs.filter((r) => r.kind === "reply").length, other: rs.filter((r) => r.kind === "other").length });
  const byGroup = Object.fromEntries([...FIRST_MOVE_GROUPS.map(([g]) => g), "その他"].map((g) => [g, f(first.filter((r) => r.writer === "takeuchi" && r.group === g))]));
  return { all: m(turns), takeuchi: m(turns.filter((r) => r.vd_writer === "takeuchi")), firstAll: f(first), firstTk: f(first.filter((r) => r.writer === "takeuchi")), byGroup, s0, e0 };
}

async function main() {
  const now = Date.now();
  // 2026-12-07 作業員D（竹内さんの決定 12/07「改善の循環を速く」・統括役の頼み①）: 主の日を前の前の日 → 前の日に。
  //   2日遅れの元は、見張りの判定（cron line-watch-eval）が JST 20:40 の1日1回だけで、前の日の 20:40 より後の番と夜〜朝のスタッフの一手が
  //   朝の1枚の時点で判定されていなかったこと（12/02〜12/05 の実測: 朝 8:43 までにスタッフの一手がある番は 74〜100%）。
  //   直し: 朝の1枚の前に判定をもう1回（evaluateLineWatchTurns・窓の開いている番は pending のまま＝早く決め打ちしない）→ 前の日を主に・判定の割合を出す。
  //   前の前の日は「確定の見直し」で並べる。戻す SELF_IMPROVE_MAIN_LAG=2（前の前の日を主・前の日を速報の今まで通り）
  const mainLag = String(process.env.SELF_IMPROVE_MAIN_LAG ?? "").trim() === "2" ? 2 : 1;
  const day = arg("day", jstDay(now - mainLag * 86_400_000));
  const dayStart = new Date(`${day}T00:00:00+09:00`).toISOString(), dayEnd = new Date(Date.parse(dayStart) + 86_400_000).toISOString();
  // 2026-11-21 竹内さん「次の朝ではなく、そのまま連携することはできないのか」: 出来事のたびに軽い所だけ回す（--only）
  //   policy … 新しい指摘を台帳に入れた時（work-items.ts --add --origin=owner_request の後）／candidates … 試験の1本が終わった時（H の recordPointerExam の後）／
  //   metrics … 見張りの判定が付いた時（その日の quality_daily を足し直す）。--only の時は毎朝の1枚（md）は書かない
  const only = arg("only", "");
  if (only && !["policy", "candidates", "metrics", "core"].includes(only)) throw new Error(`--only は policy・candidates・metrics・core のどれか: ${only}`);
  // 2026-12-23 統括役（竹内さんの決め c735abee「仕組みとして日々強化されるように」）: 朝の1枚は Windows の予定（scripts/ops/daily-self-improve.ps1・7:30）と
  //   セッションの中の予約（7:53）の両方から呼ぶ。同じ日の分が6時間以内に書けていたら2回目は飛ばす（費用と台帳の重なりを避ける）。もう一度書く時は --again
  if (!only && flag("write") && !flag("again") && !arg("day", "")) {
    const { data: done } = await sb.from("cron_run_logs").select("started_at, result_json").eq("cron_name", "self-improve").eq("ok", true).gte("started_at", new Date(now - 6 * 3_600_000).toISOString()).order("started_at", { ascending: false }).limit(5);
    const hit = ((done ?? []) as Array<{ started_at: string; result_json: { day?: string; only?: string | null; file?: string } | null }>).find((r) => r.result_json?.day === day && !r.result_json?.only);
    if (hit) { console.log(`済み: ${day} の分は ${new Date(Date.parse(hit.started_at) + 9 * 3_600_000).toISOString().slice(11, 16)} JST に書いてある（${hit.result_json?.file ?? `${MEMORY_DIR}/${day}.md`}）。もう一度書く時は --again`); return; }
  }
  const doPolicy = !only || only === "policy", doMetrics = !only || only === "metrics", doChecks = !only, doCandidates = !only || only === "candidates", doCore = !only || only === "core";
  const lines: string[] = [`# 自己改善の統括 毎朝の1枚（${day} の分・${new Date(now + 9 * 3600e3).toISOString().slice(0, 16).replace("T", " ")} JST に作った・LLM なし）`, ""];
  // 2026-12-24 作業員W2（台帳 #1625・統括役 12/24「self-improve の節が catch→console.warn で黙って落ちる」・KB 9e0ef8e5 の手順4）:
  //   console.warn だけで落ちていた節（7か所）は、その場に「- 名前: 失敗（…）」の1行を出す（ほかの節が catch で出す形と同じ）。落ちた節の名前は終わりに
  //   行から拾い（scripts/lib/stall-detectors.ts の sectionFailsOfLines）、その回の記録（cron_run_logs の result_json.sectionFails・quality_daily の
  //   self_improve:section_fail）に残す。2回続けて落ちた節は流れの点検（improve-flow-bottlenecks の self_improve_sections）が赤にする
  const sectionFail = (name: string, e: unknown) => {
    const msg = (e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").slice(0, 120);
    console.warn(`[self-improve] ${name}: ${msg}`);
    lines.push(`- ${name}: 失敗（${msg}）`);
  };
  // 2026-11-30 作業員L（竹内さん 11/30「完全に強化されるようになるまで」・統括役の頼み）: 完成度の1行を一番上に（晩の audit-completeness の completeness.json・36時間の内だけ）
  //   2026-11-30 統括役の頼み（15:57）: 晩の置き場から作る行は morning-cache-lines に1つにまとめた（一番上＝完成度・今日いちばん弱い所 上位3／本文＝下の方の1か所）
  const cacheLines = await (async () => { try { const [{ examCacheRoot }, { morningCacheLines }] = await Promise.all([import("./lib/llm-cassette"), import("./lib/morning-cache-lines")]); return morningCacheLines(examCacheRoot()); } catch { return { top: [] as string[], body: [] as string[] }; } })();
  // 2026-12-07 作業員C（竹内さんの決定 12/07「改善の循環を仕組みとして強化し速くする」P1・統括役の頼み）: 一番上に「off 残り N（前日 ±）・昨夜 on にした数・今夜積んだ数」の1行
  //   作り終えて off のまま（台帳 built_off）の棚卸しは scripts/off-backlog.ts（LLM なし・軽い読み）。本文の節は下の並べ直しの前に足す。止める SELF_IMPROVE_OFF_BACKLOG=off
  const offBl = !only && (process.env.SELF_IMPROVE_OFF_BACKLOG ?? "").trim().toLowerCase() !== "off"
    ? await (async () => { try { const m = await import("./off-backlog"); return { m, r: await m.runOffBacklog(sb) }; } catch (e) { console.error(`off の棚卸しは読めず: ${String(e).slice(0, 120)}`); return null; } })()
    : null;
  if (offBl) { const { offHeadline } = await import("./lib/off-backlog"); lines.push(offHeadline(offBl.r.head), ""); }
  // 2027-01-01 作業員W1（台帳 #2248 ②・竹内さん 01/01 22時台「今のやってる土台とかはちゃんと強化していってる部分が何であるんかとかって分からんようになる…
  //   最新のやつをちょっと引っ張ってくるなり、重要つけるなり」・KB 76e13454）: 今強化している土台（直近7日に作った・出した行・頼みと P0/P1 の決めが先・
  //   一言・スイッチの本番の段・KB）。決まりは scripts/lib/foundation-now.ts（始めの表示の hook は写し）。読むだけ・軽い・止める SELF_IMPROVE_FOUNDATION_NOW=off
  if (!only && (process.env.SELF_IMPROVE_FOUNDATION_NOW ?? "").trim().toLowerCase() !== "off") {
    try { const m = await import("./lib/foundation-now-server"); lines.push(...(await m.foundationNowFromDb(sb as never, { nowMs: Date.now(), max: 15 })).lines, ""); }
    catch (e) { lines.push(`- 🔴 今強化している土台: 読めない（${String(e instanceof Error ? e.message : e).slice(0, 100)}）`, ""); }
  }
  if (cacheLines.top.length) lines.push(...cacheLines.top, "");
  // 2026-12-10 作業員D（統括役・竹内さん 12/10 夕「仕組みちゃんとして強化していくようにする」）: 質の仕組みが静かに止まっていないか（昨夜の書き・遡りの進み・台帳の行と段・直した型の効き目）。
  //   赤は一番上（統括役の朝の見回りが最初に拾う所）・1行は質のブロックの先頭。読むだけ・費用0（scripts/lib/quality-chain-health.ts）
  const qHealth = !only ? await (async () => { try { const m = await import("./lib/quality-chain-health"); return await m.qualityChainHealth(sb as never); } catch (e) { return { line: `- 質の仕組みが回ったか: 読めない（${String(e).slice(0, 60)}・作業員D）`, reds: [`🔴 質の仕組みの点検が読めない（${String(e).slice(0, 60)}）`] }; } })() : null;
  if (qHealth?.reds.length) lines.push(`## 🔴 質の仕組みが止まった・効いていない（${qHealth.reds.length}件・quality-chain-health）`, ...qHealth.reds.map((x) => `- ${x}`), "");
  // 2026-12-11 作業員G（竹内さん「お金ちゃんと使う必要あるからこんなこと起きないようにしなければいけない」・Vercel の組み立て代 $337/月に1か月気づかなかった）:
  //   昨日（LA の日）の Vercel の費用を vercel usage で読み quality_daily（vercel_cost:*）に1行残し、ここに1行（上限 $5 を超えたら 🔴）。止める SELF_IMPROVE_VERCEL_COST=off
  if (!only && (process.env.SELF_IMPROVE_VERCEL_COST ?? "").trim().toLowerCase() !== "off") {
    try { const m = await import("./vercel-cost-daily"); lines.push((await m.runVercelCostDaily({ write: true, sb: sb as never })).line);
      // 2026-12-12 作業員R4（竹内さん 12/12 晩「今月は今から１００ドルで来月から毎月１００ドルにする」）: 月の合計・上限・残り・月末の見込み（8割 🟡・超え 🔴・止める SELF_IMPROVE_VERCEL_MONTHLY=off）
      if ((process.env.SELF_IMPROVE_VERCEL_MONTHLY ?? "").trim().toLowerCase() !== "off") { try { lines.push(m.runVercelMonthly().line); } catch (e) { lines.push(`- 🔴 Vercel の今月: 読めない（${String(e).slice(0, 80)}）`); } }
      lines.push(""); }
    catch (e) { lines.push(`- 🔴 Vercel の昨日の費用: 読めない（${String(e).slice(0, 80)}）`, ""); }
  }

  // 1 方針
  // 2026-12-23 作業員W1（竹内さんの決め 6b99087e・統括役の頼み）: 方針を作る前に帳面の掃き（14日の竹内さんの決定の設計知見・台帳の owner_request で帳面に無い物を足す・重ねない）。
  //   12/13〜12/23 は設計知見に入れた決定と SQL で直に足した台帳の行が帳面に入らず、方針に乗らなかった。--write の時だけ書く・LLM なし・軽い読み。止める SELF_IMPROVE_POINTER_SWEEP=off
  let sweepLine = "";
  if (doPolicy && (process.env.SELF_IMPROVE_POINTER_SWEEP ?? "").trim().toLowerCase() !== "off") {
    try {
      const { sweepPointers } = await import("../app/lib/owner-pointers-server");
      const { pointerSweepSinceIso } = await import("../app/lib/owner-pointers");
      const sw = await sweepPointers(sb as never, { sinceIso: pointerSweepSinceIso(now), dry: !flag("write"), actor: "self-improve" });
      sweepLine = `- 帳面の入口の取りこぼし（14日・12/12 より前は見ない）: 設計知見の決定 ${sw.kbAdd}・台帳 ${sw.wiAdd}・台帳のつなぎ ${sw.wiLink}${flag("write") ? `→ 足した ${sw.added.length}・つないだ ${sw.linked.length}` : "（--write で足す）"}${sw.errors.length ? `・🔴 入らない ${sw.errors.length}` : ""}`;
    } catch (e) { sweepLine = `- 🔴 帳面の入口の取りこぼし: 読めない（${String(e).slice(0, 100)}）`; }
  }
  // 2026-12-25 作業員W2（KB 4dfe36db と同じ型・#1695 ③ の重点の型の元）: .limit(2000) は1回 1,000行で静かに切れる。閉じていない指摘は 12/25 15時に 814行・1日 約80行増える
  //   （12/27〜28 に 1,000 を超える）→ 並びの無い 1,000行だけで重みを数え、上位3型と重点の型の台帳が黙って変わる。id の並びで全部読む
  const { data: ptr } = await fetchAllRowsResult((a, b) => sb.from("owner_pointers").select("id,kinds,areas,said_at,state,quote,kb_draft,source").neq("state", "closed").order("id").range(a, b), { label: "owner_pointers open" });
  const pointers = (ptr ?? []) as Array<{ id: number; kinds: string[]; areas: string[]; said_at: string; state: string; quote: string; kb_draft: string | null; source: string | null }>;
  const focus = focusOf(pointers, now);
  if (doPolicy) lines.push("## 1. 方針（竹内さんの指摘から・閉じていない " + pointers.length + "行）",
    ...(sweepLine ? [sweepLine] : []),
    `- 重点の型: ${focus.kinds.map((x) => `${POINTER_KIND_JA[x.k as PointerKind] ?? x.k}（${x.w}）`).join("・") || "なし"}`,
    `- 重点の分野: ${focus.areas.map((x) => `${x.k}（${x.w}）`).join("・") || "なし"}`,
    `- 新しい指摘（主の日）: ${pointers.filter((p) => p.said_at >= dayStart && p.said_at < dayEnd).map((p) => `P${p.id}「${p.quote.slice(0, 30)}」`).join(" ／ ") || "なし"}`, "");

  // 2 外れ: 本番の物差し。主＝前の前の日（判定がそろった日）・前の日は速報（統括役 11/21）
  const prelimDay = mainLag === 2 ? jstDay(Date.parse(dayStart) + 86_400_000) : jstDay(Date.parse(dayStart) - 86_400_000);
  // 朝の1枚の前に見張りの判定を追いつかせる（--write の時だけ・JST 9〜22時はしない＝重い読みをしない・止める SELF_IMPROVE_EVAL_FIRST=off）
  const evalNote = doMetrics && mainLag === 1 ? await catchUpWatchEval(now) : "";
  const mainCover = doMetrics ? await judgedShare(day) : null;
  const emptyM = { all: { n: 0, match: null }, takeuchi: { n: 0, match: null }, firstAll: { n: 0, rate: null, reply: 0, other: 0 }, firstTk: { n: 0, rate: null, reply: 0, other: 0 }, byGroup: {} as Record<string, { n: number; rate: number | null; reply: number; other: number }>, s0: dayStart, e0: dayEnd };
  const mMain = doMetrics ? await measureDay(day) : emptyM;
  const mPre = doMetrics && prelimDay < jstDay(now) ? await measureDay(prelimDay) : null;
  const preLabel = mainLag === 2 ? `速報（${prelimDay}・判定が途中）` : `確定の見直し（${prelimDay}・判定がそろった日）`;
  const mAll = mMain.all, mTk = mMain.takeuchi;
  // 前の日・前の週の同じ物（quality_daily・主の日どうしで比べる）
  const prevDay = jstDay(Date.parse(dayStart) - 1), prevWeek = jstDay(Date.parse(dayStart) - 7 * 86_400_000 + 1);
  const { data: qd } = await sb.from("quality_daily").select("day,metric,scope,value").in("day", [prevDay, prevWeek]).limit(500);
  const prev = (metric: string, scope: string, d: string) => ((qd ?? []) as Array<{ day: string; metric: string; scope: string; value: number | null }>).find((r) => r.day === d && r.metric === metric && r.scope === scope)?.value ?? null;
  const diff = (v: number | null, metric: string, scope: string) => {
    const x = prev(metric, scope, prevDay), y = prev(metric, scope, prevWeek);
    const f = (q: number | null) => (v == null || q == null ? "—" : `${v - q >= 0 ? "+" : ""}${Math.round((v - q) * 10) / 10}`);
    return `前の日 ${f(x)}・前の週 ${f(y)}`;
  };
  // 2026-12-24 作業員W1（竹内さんの決め owner_questions e63bb2f8・台帳 #1634／#1600・PDCA の C＝確かめ KB d746ec63）: 返信の完成の目安＝直近4週間（主の日まで28日）の
  //   竹内さんとの一致（reply_match scope=takeuchi）を番の数で重みづけ。主の日は今の回の数・前の27日は quality_daily の日ごとの行（読むのは28行まで・顧客の文は読まない）。
  //   30番未満は「番が少ない」と添えて判定しない。2週間の窓は ±9点揺れるので使わない（14日の owner_model の行はそのまま）。純関数は scripts/lib/owner-model-metrics.ts
  let completionLine = "";
  let completionQd: Array<{ day: string; metric: string; scope: string; value: number | null; n: number; detail: Record<string, unknown> }> = [];
  if (doMetrics) {
    try {
      const om = await import("./lib/owner-model-metrics");
      const { data: rm, error: rmErr } = await sb.from("quality_daily").select("day,value,n").eq("metric", "reply_match").eq("scope", "takeuchi")
        .gte("day", om.replyCompletionFrom(day)).lt("day", day).order("day", { ascending: false }).range(0, 99);
      if (rmErr) throw new Error(rmErr.message);
      const snapRows = [{ day, value: mTk.match, n: mTk.n }, ...((rm ?? []) as Array<{ day: string; value: number | string | null; n: number | string | null }>)];
      const snap = om.replyCompletionOf(snapRows, day);
      // 2026-12-28 統括役（台帳 #1970・型 T5 × 返信）: 28日は今の判定から数える（日ごとの行は朝に1回書いた数で、後から付いた判定・直った書き手が入らない）。
      //   読めない時は今まで通り日ごとの行で数える（detail.src に出す）。日ごとの行との差は reply_match_28d:snapshot_gap（型の帳面の物差し）
      let c = snap, src: "watch_turns" | "daily_rows" = "daily_rows", gap: ReturnType<typeof om.replyCompletionGapOf> | null = null;
      try {
        const nowDays = om.replyMatchDaysOf(await om.readReplyMatchTurns(sb, day));
        c = om.replyCompletionOf(nowDays, day); src = "watch_turns";
        gap = om.replyCompletionGapOf(c, snap, nowDays, snapRows);
      } catch (e) { console.warn(`[self-improve] 28日の一致を今の判定で読めない・日ごとの行で数える: ${String(e instanceof Error ? e.message : e).slice(0, 120)}`); }
      completionLine = om.replyCompletionLine(c) + (gap && gap.gapPt != null && gap.gapPt !== 0 ? `｜日ごとの行の足し算では ${snap.rate}%（${snap.n}番・差 ${gap.gapPt > 0 ? "+" : ""}${gap.gapPt}pt・数が違う日 ${gap.daysDiffer.length}）` : "");
      completionQd = [{ day, metric: "reply_match_28d", scope: "takeuchi", value: c.rate, n: c.n,
        detail: { se: c.se, state: c.state, days: c.days, hit: c.hit, from: c.from, gap_pt: c.gapPt, target_pct: om.COMPLETION_TARGET_PCT, min_n: om.COMPLETION_MIN_N, pdca: "C",
          src, snapshot: { rate: snap.rate, n: snap.n, hit: snap.hit } } }];
      if (gap) completionQd.push({ day, metric: "reply_match_28d:snapshot_gap", scope: "takeuchi", value: gap.gapPt == null ? null : Math.abs(gap.gapPt), n: c.n,
        detail: { signed_pt: gap.gapPt, n_diff: gap.nDiff, hit_diff: gap.hitDiff, days_differ: gap.daysDiffer.slice(0, 28), snapshot_rate: snap.rate, snapshot_n: snap.n, pattern: "T5", item: 1970 } });
    } catch (e) { completionLine = `- 返信の完成の目安（直近4週間・C 確かめ）: 読めない（${String(e instanceof Error ? e.message : e).slice(0, 80)}）`; }
  }
  // 2026-12-26 作業員W2（#1682 ③④・統括役の決め 12/26 ④「full_record:route_agree を朝の1枚に1行で（読むだけ・記録だけ）」・竹内さん 12/24「4週間の縛りがボトルネック」）:
  //   全部の記録の地図の一致（毎朝）と、今のブレインの一致（② の夜の回が始まって解いた番がある時だけ）を4週間の本番の一致の隣に。手元の表だけ（LLM 0・DB 0）
  let fullRecordLines: string[] = [];
  if (doMetrics) {
    try { fullRecordLines = (await import("./lib/full-record-solve")).fullRecordMorningLines(examCacheRootTm(), Date.now()); }
    catch (e) { fullRecordLines = [`- 全部の記録の一致（#1682）: 読めない（${String(e instanceof Error ? e.message : e).slice(0, 80)}）`]; }
  }
  if (doMetrics) lines.push("## 2. 外れ", `### 本番の物差し（主: ${day}・${mainLag === 2 ? "判定がそろった日" : `前の日・判定 ${mainCover ? `${mainCover.judged}/${mainCover.n}番（残り ${mainCover.n - mainCover.judged} は窓が開いている）` : "—"}`}）${evalNote}`,
    `- 返信の一致（竹内さんの番）: ${mTk.match ?? "—"}%（${mTk.n}番）｜${diff(mTk.match, "reply_match", "takeuchi")}`,
    ...(completionLine ? [completionLine] : []),
    ...fullRecordLines,
    `- 返信の一致（全体）: ${mAll.match ?? "—"}%（${mAll.n}番）｜${diff(mAll.match, "reply_match", "all")}`,
    `- AIX の最初の一手の一致（竹内さんの番・audit-aix-first-move と同じ数え方）: ${mMain.firstTk.rate ?? "—"}%（${mMain.firstTk.n}番・ブレインは返信 ${mMain.firstTk.reply}・別の AIX ${mMain.firstTk.other}）｜${diff(mMain.firstTk.rate, "aix_first_match", "takeuchi")}`,
    `- AIX の最初の一手の一致（全体）: ${mMain.firstAll.rate ?? "—"}%（${mMain.firstAll.n}番）｜${diff(mMain.firstAll.rate, "aix_first_match", "all")}`,
    ...(mPre ? [`- ${preLabel}: 返信の一致 竹内さん ${mPre.takeuchi.match ?? "—"}%（${mPre.takeuchi.n}番）・全体 ${mPre.all.match ?? "—"}%（${mPre.all.n}番）／AIX の最初の一手 竹内さん ${mPre.firstTk.rate ?? "—"}%（${mPre.firstTk.n}番）`] : []));
  // 2026-12-24 作業員W1（#1600）: 竹内さんの考えの当たり（C 確かめ・14日）の1行を入れる場所＝本番の物差しの終わり（組の本当の一致が出た後に、下の owner_model の所で入れる）
  const ownerModelAt = lines.length;

  // 2 外れ: 重点の型の点検（軽い物だけ・unread は1日）
  const kinds = focus.kinds.map((x) => x.k as PointerKind);
  const checkKinds = [...new Set<PointerKind>([...kinds, "unread", "no_measure", "left_off"])];
  const outs = doChecks ? await runChecks(checkKinds, 1) : [];
  // 2026-12-25 作業員W2（#1695 ③・統括役 12/25 4時）: 重点の型の台帳の数（型ごと・その朝の点検の行の数）と穴の上位（行の次の一手に添える）。
  //   数える点検のある型は点検の行の数（gapRowsOf）・連携が切れている は芯③ の弱い所・細分化が足りない は芯② の項目で上書き（上位3の外でも開いた行を数で閉じる）
  const kindCounts: Partial<Record<PointerKind, number | null>> = {};
  const kindDetail: Partial<Record<PointerKind, string>> = {};
  for (const o of outs) if (!isStubCheck(o)) kindCounts[o.kind] = gapRowsOf(o.gaps);
  // 物差しが無いスイッチは多いので、台帳の priority と本番で on の物から上位だけ（統括役 11/21）
  const { data: wi } = await sb.from("work_items").select("id,switch_name,priority,stage").not("switch_name", "is", null).not("stage", "in", "(done,dropped)").limit(3000);
  const prio = new Map(((wi ?? []) as Array<{ switch_name: string; priority: number | null }>).map((r) => [r.switch_name, r.priority ?? 999]));
  if (doChecks) lines.push("### 点検（重点の型＋読めていない・物差し・off のまま）");
  for (const o of outs) {
    if (o.kind === "no_measure" && o.gaps[0]) {
      const names = o.gaps[0].detail.split(",");
      const ranked = names.sort((a, b) => (LINKAGE_SWITCH_DEFAULTS[b] === "on" ? 1 : 0) - (LINKAGE_SWITCH_DEFAULTS[a] === "on" ? 1 : 0) || (prio.get(a) ?? 999) - (prio.get(b) ?? 999)).slice(0, 8);
      lines.push(`- ${POINTER_KIND_JA[o.kind]}: ${o.gaps[0].title}｜上位（本番で on・台帳の優先の順）${ranked.join("・")}`);
      kindDetail.no_measure = ranked.slice(0, 5).join("・");
    } else if (isStubCheck(o)) {
      // 2026-12-25 作業員W2（#1695 ③）: 数える点検の無い型は「穴 0」と書かない（12/24 の朝は重点の1位「連携が切れている」が 穴 0 のまま「この型の穴から直す」と出ていた）
      lines.push(`- ${POINTER_KIND_JA[o.kind]}: この型を数える点検は無い（穴 0 は数えていない印）${o.kind === "link_broken" ? "｜数は芯③ 連携が弱い の弱い所（重点の型の台帳）" : ""}${o.note ? `｜今ある点検 ${o.note}` : ""}`);
    } else lines.push(`- ${POINTER_KIND_JA[o.kind]}: 穴 ${o.gaps.length}${o.gaps.length ? `（${o.gaps.slice(0, 3).map((g) => g.title).join("／")}）` : ""}${o.note ? `｜今ある点検 ${o.note}` : ""}`);
  }

  // 2 外れ: 自己改善の芯の4つの点検（竹内さん 11/21「土台・細分化・連携・統括の判断を自己改善の仕組で特に強化」・memory/self_improve_cycle_1121.md）
  //   ③ 連携が弱い（check-linkage）。①土台・②細分化・④統括の判断は順に足す。--only=core で2時間おきに軽く回す（統括役の見回り）
  const coreRows: Array<{ metric: string; value: number | null; n: number | null }> = [];
  // 2027-01-01 統括役（#2234・#2233 S0）: 放置の地図の行（quality_daily backlog:<行列>・detail に7日の数）。夜の回だけ書く
  const backlogRows: Array<{ day: string; metric: string; scope: string; value: number; n: number; detail: unknown }> = [];
  const coreFix: string[] = [];
  const ledger: FoundGap[] = []; // 穴の型③〜⑤の穴（--write の時に台帳へ・題で重ねない）
  let linkNextWhy = ""; // 2026-11-26 作業員A: 次に何をなぜ に連携の切れ目の1位
  const mapQd: QdOut[] = []; // 芯 ⑤ 数ごとの地図（map:* / forecast:*・detail 付きで別に書く）
  // 2026-11-29 作業員L（統括役の決め）: 数え方の変わり目の印（scripts/lib/count-change-marks.ts・3日の内）
  { const cc = countChangeMorningLine(jstDay(now)); if (cc) lines.push(cc); }
  // 2026-12-10 作業員L2代目（統括役・KB 944f1baa→34c4e0e6 の「なぜ見つからなかったか」の一番の穴）: 影（机・最終の点検の門）が赤なのにそのまま出した数（記録だけ）
  // 2026-12-11 作業員F（竹内さん 12/11 昼「何でこれ読みとるの弱いのか…細部にこだわって強化する」）: 条件の読み残しの言い方 上位10と人数（記録だけ・COND_UNREAD_DAILY）
  try { const { stagedOn, STAGE_OFF: SO } = await import("../app/lib/switch-stage"); if (stagedOn("COND_UNREAD_DAILY", process.env, SO)) { const cu = await import("./lib/cond-unread-daily"); lines.push((await cu.runCondUnread(sb as never, { days: 7, write: process.argv.includes("--write"), day: jstDay(now) })).line); } } catch (e) { lines.push(`- 条件の読み残し: 失敗（${String(e).slice(0, 60)}）`); }
  // 2026-12-16 作業員W1（台帳 #815・KB 2ac1b4b9・3eb5ed5b）: スタッフが足した一言の型（書き直しを除いた番で足した／消した割合・過半数の型の数・記録だけ・STAFF_ADDED_PHRASES_MORNING 既定 off）
  try { const { stagedOn, STAGE_OFF: SO } = await import("../app/lib/switch-stage"); if (stagedOn("STAFF_ADDED_PHRASES_MORNING", process.env, SO)) { const sa = await import("./lib/staff-added-phrases-load"); lines.push(await sa.runStaffAddedMorning(sb as never, 30)); } } catch (e) { lines.push(`- スタッフが足した一言: 失敗（${String(e).slice(0, 60)}）`); }
  try { const sr = await import("./lib/shadow-red-sent"); lines.push(sr.shadowRedSentLine(await sr.countShadowRedSent(sb as never, { nowMs: Date.now(), hours: 24 }), 24)); } catch (e) { lines.push(`- 影が赤なのにそのまま出した: 失敗（${String(e).slice(0, 60)}）`); }
  // 2026-12-12 作業員C2（竹内さん 12/12「最終チェックの部分もボトルネックになっていないか連動して確認するようにする」）: 前日の上書きの検出（判断・文・出口）と出口の上位3（🔴 は実際に送った文から離れた出口の数・竹内さん 12/12 ①・記録だけ・OVERRIDE_WATCH_MORNING=off で止まる）
  try { const ow = await import("../app/lib/override-watch"); if (ow.overrideWatchMorningOn()) { const { collectOverrides } = await import("./lib/override-watch-run"); const od = new Date(now + 9 * 3_600_000 - 864e5).toISOString().slice(0, 10); const r = await collectOverrides(sb as never, od); lines.push(ow.overrideMorningLine(od, r.turns, r.all, r.exits)); } } catch (e) { lines.push(`- 上書きの検出: 読めない（${String(e).slice(0, 60)}）`); }
  // 2026-11-29 作業員L（竹内さん 11/29「スイッチも連携できる部分はちゃんと連携」）: スイッチのつながりの穴 ①作っても使われない・②読んでも届かない（コードの既定・費用0）
  try { lines.push(linkHolesMorningLine(buildSwitchLinks().holes)); } catch (e) { lines.push(`- スイッチのつながりの穴: 失敗（${String(e).slice(0, 60)}）`); }
  // 2026-12-08 作業員L2（竹内さん KB 379f3ca0 の③・統括役の OK）: 合う AIX が無い場面＋AIX があるのに手打ち（使われ方の見張り）＝晩の find-aix-gaps が書いた aix-gaps.json を読むだけ
  try { const ag = JSON.parse(readFileSync(join(examCacheRootTm(), "aix-gaps.json"), "utf8")) as { at?: string; line?: string }; lines.push(`- ${ag.line ?? "合う AIX が無い場面: 形が違う"}（${String(ag.at ?? "").slice(5, 16)}）`); } catch { lines.push("- 合う AIX が無い場面: 晩の結果なし（find-aix-gaps）"); }
  // 2026-12-29 作業員W2（台帳 #2037・統括役 12/29 17時台「毎朝の『残高の減り ÷ 記録の額』・0.9〜1.1 の外を赤」）: 費用の記録の見張り＝晩の初めと朝の回の scripts/cost-record-watch.ts が
  //   書いた cost-watch/summary.json を読むだけ（DeepSeek の残高の減り ÷ 記録・試験の回の道具÷記録・上限で早く止まった回・試験の OpenAI の止める線・関所の数え）。無い・古い（30時間）・形が違う時はそう出す
  try { const { costWatchSummaryLineOf } = await import("./lib/cost-record-watch"); const cw = (() => { try { return JSON.parse(readFileSync(join(examCacheRootTm(), "cost-watch", "summary.json"), "utf8")) as unknown; } catch { return undefined; } })(); lines.push(cw === undefined ? "- 🔴 費用の記録（#2037）: 見張りの数なし（scripts/cost-record-watch.ts が晩の初めと朝の回に書く cost-watch/summary.json が無い）" : costWatchSummaryLineOf(cw, Date.now())); } catch (e) { lines.push(`- 費用の記録（#2037）: 読めない（${String(e).slice(0, 60)}）`); }
  // 2026-12-09 作業員D（竹内さん「AIX も必要な物が見つかれば記録して、俺に確認する仕組み」・AIX_SUGGEST_TOP3 既定 off）: 晩の aix-suggestion-triage が書いた上位3つ（はい／いいえ）と件数の1行。答えは scripts/aix-suggestion-answer.ts --id=<id8> --yes|--no
  try { const st = JSON.parse(readFileSync(join(examCacheRootTm(), "aix-suggest-top3.json"), "utf8")) as { show?: boolean; counts?: string; top?: Array<{ line: string }> }; if (st.show) { lines.push(`- AIX の提案 上位3つ（答え: aix-suggestion-answer --id=<id8> --yes|--no）｜${st.counts ?? ""}`, ...(st.top ?? []).map((t) => `  - ${t.line}`)); } } catch { /* 晩の仕事がまだ・off */ }
  // 2026-12-09 作業員D（竹内さん 12/09「試験もやり方悪ければ改善されていく土台つける」・EXAM_UNUSABLE_LOOP 既定 off）: 晩の audit-exam-unusable が書いた「判断に使えなかった試験」の1行（訳ごとの数・使えなかった額・一番多い訳の直し・翌晩の積み直しの案）
  try { const { stagedOn: so, STAGE_OFF: SO } = await import("../app/lib/switch-stage"); if (so("EXAM_UNUSABLE_LOOP", process.env, SO)) { const { runExamUnusable } = await import("./audit-exam-unusable"); const eu = await runExamUnusable({}); if (eu.line) lines.push(eu.line); } /* 朝は明けた晩を数え直す（晩の初めの数えは前の晩）*/ } catch { /* 晩の仕事がまだ・off */ }
  // 2026-12-09 作業員D（竹内さん 12/09「試験の質も上げていくように仕組み化する」・EXAM_QUALITY_METRICS 既定 off）: 試験の質の物差し7つの1行（一番悪い物差しと直しの候補・2晩続いた物差し）
  // 2026-12-23 W2（統括役の頼み・根本①決めたのに届いていない）: 竹内さんの P1 の返信の決めのうち、コードの印も状況の表も無い＝ブレインに届く道の無い行の数（記録だけ・KB_REACH_GAP_MORNING=off で止まる）
  try { const kr = await import("../app/lib/kb-reach-gap"); if (kr.kbReachGapMorningOn()) { const { runKbReachGap, writeKbReachGap } = await import("./lib/kb-reach-gap-load"); const kg = await runKbReachGap(sb as never); lines.push(kg.line); /* 2027-01-01 統括役（#2243・KB 47a264e1）: 数を quality_daily に残す（流れの点検 brain_decisions_reach） */ if (process.argv.includes("--write")) { const we = await writeKbReachGap(sb as never, kg.summary, jstDay(now)); if (we) lines.push(`- 決めがブレインに届く道の記録: 書けなかった（${we.slice(0, 60)}）`); } } } catch (e) { lines.push(`- 決めがブレインに届く道: 読めない（${String(e).slice(0, 60)}）`); }
  // 2026-12-23 作業員W1（台帳 #1473・竹内さん 12/23 16時 KB 7c013cf3「統括とか…全部連携できてるんかな」）: 連携の地図（統括の役・竹内さんの P1 の決め・材料のスイッチ・後ろの決め打ち・竹内さんの頼み）＝晩の brain-link-map が書いた brain-link-map.json を読むだけ（36時間より古ければ「古い」）
  try { const { morningLineOfMapFile } = await import("./lib/brain-link-map"); const bl = (() => { try { return JSON.parse(readFileSync(join(examCacheRootTm(), "brain-link-map.json"), "utf8")) as { at?: string; line?: string; small?: boolean }; } catch { return null; } })(); lines.push(morningLineOfMapFile(bl, Date.now())); } catch (e) { lines.push(`- 連携の地図: 読めない（${String(e).slice(0, 60)}）`); }
  // 2026-12-12 作業員R3（統括役・台帳が宙に浮く穴）: 台帳だけ遅れの件数（記録だけ・LEDGER_LAG_WATCH=off で止まる・案のコマンドは work-items.ts --done-check）
  try { const ll = await import("../app/lib/ledger-lag"); if (ll.ledgerLagWatchOn()) { const { runLedgerLag } = await import("./lib/ledger-lag-load"); lines.push(ll.ledgerLagLine(await runLedgerLag(sb as never))); } } catch (e) { lines.push(`- 台帳だけ遅れ: 読めない（${String(e).slice(0, 60)}）`); }
  try { const { stagedOn: so, STAGE_OFF: SO } = await import("../app/lib/switch-stage"); if (so("EXAM_QUALITY_METRICS", process.env, SO)) { const { runExamQuality } = await import("./audit-exam-quality"); const eq = await runExamQuality({}); if (eq.line) lines.push(eq.line); } } catch { /* 晩の仕事がまだ・off */ }
  // 2026-12-12 作業員R3（統括役の頼み・狙いの問題の null が何晩も「比べた問題が少ない」で流れた）: 明けた晩の試験の null の回数と網の止まり・当たった語／網でない理由（2割超えで 🔴・EXAM_NULL_WATCH=off で止まる）
  try { const nw = await import("./lib/exam-null-watch"); if (nw.examNullWatchOn()) { const { nightKeyOf } = await import("./lib/exam-night-jobs"); const h = new Date(Date.now() + 9 * 3_600_000).getUTCHours(); const night = h >= 12 ? nightKeyOf(Date.now() - 24 * 3_600_000) : nightKeyOf(Date.now()); lines.push(nw.runExamNullWatch(join(examCacheRootTm(), "exam-queue", "results"), night).line); } } catch (e) { lines.push(`- 試験の null: 読めない（${String(e).slice(0, 60)}）`); }
  // 2026-12-24 夜 作業員W1（台帳 #1649・竹内さんの決め be7569b1・統括役「竹内さんの問題での通り具合は、別の読む台本（結果＋札 → quality_daily と朝の報告の1行）で」）: 本物の外れの表の夜の比べを
  //   書き手の札で分けた1行（C 確かめ・竹内さん本人の札の問題だけで main → 全部 on・従業員と分からないは作り直し待ちの数だけ）。ファイルだけ読む・--write の時だけ quality_daily exam_owner_pass:*
  try { const { runExamOwnerPass } = await import("./exam-owner-pass"); lines.push((await runExamOwnerPass({ sb: sb as never, write: process.argv.includes("--write"), quiet: true })).line); } catch (e) { lines.push(`- 試験の竹内さんの問題: 読めない（${String(e).slice(0, 60)}）`); }
  // 2026-12-15 作業員W2（統括役・試験の網の null の根）: AIX の担当の札が審査の事情の網に当たり、取り除く表に無い行（週1の作り直しで黙って外れた時に 🔴・記録だけ・DESK_CARD_SCREENING_MORNING=off で止まる）
  try { const dw = await import("../app/lib/desk-card-screening-watch"); if (dw.deskCardScreeningMorningOn()) { const { data, error } = await sb.from("aix_desk_cards").select("key, card_text, generated_at"); if (error) throw new Error(error.message); const rows = (data ?? []) as Array<{ key: string; card_text: string | null; generated_at: string | null }>; lines.push(dw.deskCardScreeningMorningLine(dw.deskCardScreeningSummary(dw.deskCardScreeningHits(rows.map((r) => ({ key: r.key, text: r.card_text })))), { cards: rows.length, generatedAt: rows.map((r) => r.generated_at ?? "").sort().pop() ?? null })); } } catch (e) { lines.push(`- 札の審査の事情の網: 読めない（${String(e).slice(0, 60)}）`); }
  // 2026-12-15 作業員W2（統括役 12/10・台帳 #1085: was_edited は1字でも違えば「直した」）: AIX の直しの大きさ（近さ・ずれの型）をボタン×ピッカーごとに（14日・竹内さんの送信とスタッフ全員の2行・記録だけ・AIX_EDIT_SIZE_MORNING 既定 off）
  try { const es = await import("../app/lib/aix-edit-size"); if (es.aixEditSizeMorningOn()) { const { runAixEditSize } = await import("./lib/aix-edit-size-load"); for (const writer of ["takeuchi", "all"]) { const r = await runAixEditSize(sb as never, { days: 14, writer }); lines.push(es.aixEditSizeMorningLine(r, { days: r.days, writer })); } } } catch (e) { lines.push(`- AIX の直しの大きさ: 読めない（${String(e).slice(0, 60)}）`); }
  // 2026-12-12 作業員S（竹内さん 12/12「地域や駅についてちゃんと読みとることが出来るように 読み取る力強化」）: エリアの読めた率（7日）と前の週・下がったら 🔴（記録だけ・AREA_READ_WATCH=off で止まる）
  // 2026-12-12 作業員R4（竹内さん 12/12 晩「どんどんすすめていく・ちゃんと反映されるようにする」・朝の段上げで pct:50 のまま17本が漏れた）: 段上げの候補（一部のまま1日以上・戻し0）と upsert の雛形（記録だけ・上げるのは統括役・STAGE_UP_CANDIDATES_WATCH=off で止まる）
  try { const su = await import("../app/lib/stage-up-candidates"); if (su.stageUpCandidatesWatchOn()) { const { runStageUpCandidates } = await import("./lib/stage-up-candidates-load"); lines.push(...su.stageUpMorningLines(await runStageUpCandidates(sb as never))); } } catch (e) { lines.push(`- 段上げの候補: 読めない（${String(e).slice(0, 60)}）`); }
  // 2026-12-15 作業員W3（統括役・最優先「物件検索とブレインの連携」の残り）: こだわりの地図が条件のある客に届いているか（7日・記録だけ・PREF_MAP_REACH_MORNING 既定 off）
  try { const pr = await import("../app/lib/pref-map-reach"); if (pr.prefMapReachMorningOn()) { const { data, error } = await sb.from("property_customers").select(pr.REACH_SELECT).gte("updated_at", new Date(Date.now() - 7 * 86_400_000).toISOString()).limit(2000); if (error) throw new Error(error.message); lines.push(pr.prefMapReachMorningLine(pr.prefMapReachSummary((data ?? []) as unknown as import("../app/lib/pref-map-reach").ReachRow[], 7))); } } catch (e) { lines.push(`- こだわりの地図の届き: 読めない（${String(e).slice(0, 60)}）`); }
  if ((process.env.AREA_READ_WATCH ?? "").trim().toLowerCase() !== "off") { try { const { areaReadMorningLine } = await import("./audit-area-read"); lines.push(await areaReadMorningLine()); } catch (e) { lines.push(`- エリアの読めた率: 読めない（${String(e).slice(0, 60)}）`); } }
  // 2026-11-29 作業員L: 道具の道筋の地図（晩の仕事が書いた tool-route-map.json を読むだけ）
  try { const tm = JSON.parse(readFileSync(join(examCacheRootTm(), "tool-route-map.json"), "utf8")) as { places: ToolPlace[]; mismatch: unknown[] }; lines.push(`${toolMapMorningLine(tm.places)}｜台帳の段との食い違い ${tm.mismatch.length}`); } catch { /* 晩の仕事がまだ */ }
  if (doCore) {
    const cl = await checkLinkage().catch(() => null);
    if (cl) {
      // 2026-11-28 作業員L（#858）: core:linkage の分母から親が off（on 待ち）の行を外した（この日から % の線が上がる・数え方の変わり目）。on 待ちの数は core:on_wait
      coreRows.push({ metric: "core:linkage", value: cl.score, n: cl.measured }, { metric: "core:no_denominator", value: cl.noDenominator.length, n: cl.measured + cl.noDenominator.length }, { metric: "core:on_wait", value: cl.onWait.length, n: cl.measured + cl.onWait.length });
      // 2026-12-25 作業員W2（#1695 ③）: 重点の型「連携が切れている」の数＝芯③ の弱い所（owner-feedback-check にこの型の点検は無い）
      kindCounts.link_broken = cl.weak.length;
      kindDetail.link_broken = cl.weak.slice(0, 5).map((w) => `${w.label}（${w.rate ?? "—"}%）`).join("・");
      if (cl.noDenominator.length) { lines.push(`### 芯: 記録に残らない（分母が無い・地図の行 ${cl.noDenominator.length}）`, ...cl.noDenominator.slice(0, 8).map((x) => `- ${x.id}｜${currentOwnerOf(x.owner, x.id)}｜${x.why.slice(0, 70)}`)); for (const x of cl.noDenominator.slice(0, 3)) coreFix.push(`記録に残らない（分母が無い）: ${x.id} → ${currentOwnerOf(x.owner, x.id)}`); }
      lines.push(`### 芯: 連携が弱い（地図のつながり ${cl.score ?? "—"}%＝${cl.connected}/${cl.measured}・弱い所 ${cl.weak.length}・on 待ち ${cl.onWait.length}・数が少ない ${cl.few.length}）`, ...cl.weak.slice(0, 8).map((w) => `- ${w.kind === "not_delivered" ? "届いていない" : "使われていない"}｜${w.label}｜${w.rate ?? "—"}%｜${currentOwnerOf(w.owner, w.id)}｜${w.why.slice(0, 70)}`));
      if (cl.netLine) lines.push(cl.netLine); // 2026-12-30 作業員W2（#2108・統括役の決め 12/30 8時台）: 判断の前に網を読む道の数と網の種類の混ざり
      for (const w of cl.weak.slice(0, 5)) coreFix.push(`連携が弱い: ${w.label}（${w.kind === "not_delivered" ? "届いていない" : "使われていない"}・${w.rate ?? "—"}%）→ ${currentOwnerOf(w.owner, w.id)}`);
      // 2026-12-25 作業員W2（#992 ④・統括役の決め）: 地図の「届いていない」行を台帳へ（1つの題に1行・開いている行の題にその id があればその題に重ねる・--write の時だけ書く）
      try { const { data: openLk } = await sb.from("work_items").select("title").like("title", "%連携%").not("stage", "in", "(done,dropped)").limit(300); ledger.push(...linkWeakLedgerItems(cl.weak, ((openLk ?? []) as Array<{ title: string }>).map((x) => x.title), currentOwnerOf)); } catch (e) { lines.push(`- 連携の台帳の入口: 失敗（${String(e).slice(0, 60)}）`); }
    }
    // 2026-11-23 作業員A（竹内さん 11/23・P0・#662「統括は全部管理して細かく細分化して反映できるように」）: 統括の受け持ち（土台ごとに 持つ／使う／反映）。
    //   段の状態は連携の地図の見張りの最新（無ければ今回す）。欠けのある土台は台帳へ（同じ土台の行が開いていれば足さない・--write の時だけ）
    try {
      const st = await loadLinkStatus(sb);
      const dr = conductorDutyOf(CONDUCTOR_DUTY, new Set(LINKAGE_MAP.map((r) => r.id)), st);
      const ds = conductorDutySummary(dr);
      coreRows.push({ metric: "core:conductor_duty:have", value: ds.have, n: ds.n }, { metric: "core:conductor_duty:use", value: ds.use, n: ds.n }, { metric: "core:conductor_duty:reflect", value: ds.reflect, n: ds.n });
      lines.push(`- ${ds.line}（作業員A・#662）`);
      // 2026-11-30 作業員A（#662 の続き）: 受け持ち表そのものの抜け（土台の表・部品の表・brain-core の材料の印と突き合わせ・コードを読むだけ）
      try {
        const cd = await import("./lib/conductor-duty"); const ft = await import("./lib/foundation-table"); const co0 = await import("../app/lib/conductor-ownership");
        const { readFileSync } = await import("node:fs");
        const cov = cd.dutyCoverageGaps({ foundations: ft.FOUNDATION_N.map((f) => f.id), duty: CONDUCTOR_DUTY, ownRows: co0.OWN_ROWS, marks: cd.materialMarkKeysOf(readFileSync(join(process.cwd(), "app", "lib", "brain-core.ts"), "utf8")) });
        lines.push(`  - ${cd.dutyCoverageLine(cov)}`);
      } catch (e) { lines.push(`  - 受け持ち表の抜け: 失敗（${String(e).slice(0, 60)}）`); }
      // 2026-12-07 作業員L 2代目（統括役の決め 3）: 受け持ち表の載り率（既定 off のスイッチのうち表に行がある割合・毎朝増えていくのを見る・9割で関所を block へ）
      try {
        const [sg, asm, sn, co1, sm] = await Promise.all([import("./lib/switch-duty-gate"), import("./audit-switch-marks"), import("./lib/exam-snapshot-need"), import("../app/lib/conductor-ownership"), import("./lib/switch-mark-coverage")]);
        const g = sg.switchDutyGate(sm.offSwitchesInDir(join(process.cwd(), "app", "lib")), { targetMark: sn.SWITCH_TARGET_MARK, ownRows: co1.OWN_ROWS, duty: CONDUCTOR_DUTY, exempt: asm.MARK_EXEMPT });
        const cr = sg.dutyCoverageRateLine(g);
        lines.push(`  - ${cr.line}`);
        coreRows.push({ metric: "core:duty_coverage", value: cr.rate, n: cr.n });
      } catch (e) { lines.push(`  - 受け持ち表の載り率: 失敗（${String(e).slice(0, 60)}）`); }
      // 2026-11-26 作業員A（#662・統括役の決め「受け持ち表は1つの題に」）: 土台の段の下に部品ごとの番の数（判断の記録 digest.mk・mpr・USED_MARKERS×AIX・1日・軽い読み・記録だけ）
      try {
        const co = await import("../app/lib/conductor-ownership");
        const since1 = new Date(now - 864e5).toISOString();
        const { data: dl } = await fetchAllRowsResult((f, t) => sb.from("brain_decision_logs").select("conversation_id,created_at,digest").gte("created_at", since1).order("id").range(f, t) /* 2026-11-29 作業員L: 1回 1,000行の上限で切れない（前は .limit(3000)） */);
        const { data: al } = await sb.from("aix_usage_logs").select("conversation_id,created_at,aix_type").gte("created_at", since1).limit(3000);
        const cs = co.ownershipTable(((dl ?? []) as Array<{ conversation_id: string; created_at: string; digest: Record<string, unknown> | null }>).map((r) => ({ conv: r.conversation_id, at: r.created_at, digest: r.digest ?? {} })), ((al ?? []) as Array<{ conversation_id: string; created_at: string; aix_type: string | null }>).map((r) => ({ conv: r.conversation_id, at: r.created_at, type: String(r.aix_type ?? "") })));
        for (const r of CONDUCTOR_DUTY) { const pl = co.dutyPartLine(r.partKeys, cs); if (pl) lines.push(`  - ${r.name}`, pl); }
      } catch (e) { lines.push(`  - 部品の数: 失敗（${String(e).slice(0, 60)}）`); }
      // 2026-11-26 作業員A（竹内さん 11/26「ほかのも連携したらより質上がる部分を連携させていく」）: 連携の切れ目の値打ちの高い順 上位3つ（linkage-gap-matrix・上から1つずつ既定 off でつなぐ→試験→on）
      try {
        const lg = await import("../app/lib/linkage-gap-matrix");
        lines.push("### 連携・連鎖（作業員A・竹内さん 11/26「仕組化」）", ...lg.gapTopLines());
        const top = lg.rankGaps()[0]; if (top) linkNextWhy = `- 連携の切れ目の1位「${top.name} → ${lg.SINK_JA[top.sink]}」（値打ち ${top.value}%）から既定 off でつなぐ（竹内さん 11/26「パズルのように組み合わせて連鎖させていく」）`;
        const { data: cq } = await sb.from("quality_daily").select("day,metric,value,n,detail").in("metric", ["chain:patterns", "chain:brain_match_hit", "chain:table_candidates"]).order("day", { ascending: false }).limit(9);
        const cr = (cq ?? []) as Array<{ day: string; metric: string; value: number | null; n: number | null; detail: { miss_rate?: number | null } | null }>;
        const pat = cr.filter((r) => r.metric === "chain:patterns"), hit = cr.filter((r) => r.metric === "chain:brain_match_hit");
        lines.push(`- 連鎖の型: ${pat[0]?.value ?? "—"}型（${pat[0]?.day ?? "まだ"}${pat[1] ? `・前の日 ${pat[1].value}` : ""}）・型が当てはまった番のブレインの一致 ${hit[0]?.value ?? "—"}%（${hit[0]?.n ?? 0}番・当てはまらない番 ${hit[0]?.detail?.miss_rate ?? "—"}%${hit[1]?.value != null && hit[0]?.value != null ? `・前の日との差 ${Math.round((hit[0].value - hit[1].value) * 10) / 10}pt` : ""}）`);
        { const tc = cr.filter((r) => r.metric === "chain:table_candidates")[0] as { value: number | null; day: string; detail: { added?: string[]; gone?: string[] } | null } | undefined; if (tc) lines.push(`- 連鎖の型の表に足す候補 ${tc.value ?? 0}（${tc.day}・消えた型 ${tc.detail?.gone?.length ?? 0}・表の書き足しは週1回・作業員がテスト付きで）${tc.detail?.added?.length ? `: ${tc.detail.added.slice(0, 3).join("・")}` : ""}`); }
        lines.push(`- 次の晩の試験の候補（作ったが off の切れ目・値打ちの順）: ${lg.gapBundleCandidates().join("・") || "なし"}`);
        const { data: openGap } = await sb.from("work_items").select("title").like("title", "連携の切れ目: %").not("stage", "in", "(done,dropped)").limit(300);
        for (const g of lg.gapLedgerItems(((openGap ?? []) as Array<{ title: string }>).map((x) => x.title))) ledger.push({ title: g.title, owner: g.owner, next: g.next, area: "統括" });
      } catch (e) { lines.push(`- 連携の切れ目: 失敗（${String(e).slice(0, 60)}）`); }
      // 2026-11-24 作業員A（#662）: 土台ごとの済んだ段の数（core:conductor_duty:f:<id>）と、前に書いた日からの変わり（増えた・減った土台）
      for (const r of dr) coreRows.push({ metric: `core:conductor_duty:f:${r.id}`, value: dutyDoneCount(r), n: 3 });
      {
        const { data: pq } = await sb.from("quality_daily").select("day,metric,value").like("metric", "core:conductor_duty:f:%").lt("day", jstDay(now)).order("day", { ascending: false }).limit(60);
        const rowsPq = (pq ?? []) as Array<{ day: string; metric: string; value: number | null }>;
        const lastDay = rowsPq[0]?.day ?? null;
        const prevMap: Record<string, number> = {}; for (const x of rowsPq.filter((y) => y.day === lastDay)) if (x.value != null) prevMap[x.metric.replace("core:conductor_duty:f:", "")] = x.value;
        const ch = dutyChanges(dr, prevMap);
        lines.push(lastDay ? `  - ${lastDay} からの変わり: 増えた ${ch.up.join("・") || "なし"}／減った ${ch.down.join("・") || "なし"}` : "  - 前の日の土台ごとの数がまだ無い（今日から書く）");
        // 2026-12-25 作業員W2（KB 4dfe36db と同じ型）: 開いた行は 1,078行（12/25）＝.limit(1000) は並びの無い 78行を黙って落とす（12/25 の欠けた段6つの行は #246〜#697 の古い行で今日の答えは同じ・新しい行に結ぶ時に落ちる）＝id の並びで全部読む
        const { data: wi } = await fetchAllRowsResult<DutyLedgerItem>((a, b) => sb.from("work_items").select("id, switch_name, stage, title").not("stage", "in", "(done,dropped)").order("id").range(a, b), { label: "conductor-duty open" });
        const links = dutyGapLinks(dr, LINKAGE_MAP, (wi ?? []) as DutyLedgerItem[]);
        const none = links.filter((l) => !l.items.length);
        lines.push(`  - 欠けた段 ${links.length}・次の直しが台帳にある ${links.length - none.length}${none.length ? `・台帳に無い ${none.map((l) => `${l.duty}の${l.row}`).join("・")}` : ""}`);
      }
      const { data: openDuty } = await sb.from("work_items").select("title").like("title", "統括の受け持ち %").not("stage", "in", "(done,dropped)").limit(200);
      for (const g of conductorDutyGapsToAdd(dr, ((openDuty ?? []) as Array<{ title: string }>).map((x) => x.title))) ledger.push({ title: g.title, owner: g.owner, next: g.next, area: "統括" });
    } catch (e) { lines.push(`- 統括の受け持ち: 失敗（${String(e).slice(0, 60)}・作業員A）`); }
    // 2026-11-24 作業員A（統括役の決め・新しい cron は作らない）: 今どこの読み違い（判断の駅×その後の一手・7日・軽い読み）をここで数えて quality_daily に（--write の時だけ書く）
    try { const { runMisreadMove } = await import("./audit-route-misread-move"); await runMisreadMove({ sb: sb as never, days: 7, write: process.argv.includes("--write"), quiet: true }); } catch (e) { lines.push(`- 今どこの読み違いの数え: 失敗（${String(e).slice(0, 60)}・作業員A）`); }
    // 2026-12-25 作業員W2（統括役の決め (a)「判断書でもこの数を毎日見て、減るかを物差しに」）: 統括の判断書の記録の数と、物差し（竹内さんの手と地図の位置の不一致・今どこの読み違い）を1行（上の数えの後に読む・CONDUCTOR_DECISION_RECORD=off で出さない）
    try { const cdl = await import("./lib/conductor-decision-load"); if (cdl.on()) lines.push(await cdl.conductorDecisionMorningLineLoad(sb as never)); } catch (e) { lines.push(`- 統括の判断書: 失敗（${String(e).slice(0, 60)}）`); }
    // 2026-12-23 作業員W2（台帳 #1481・竹内さん「土台整えて改善」「質が悪くなったら一番あかん」）: 拡張の判定のサーバーの秒（ext:judge_srv_ms）と近い番の意見の時間切れ（brain:material_timeout:near_opinion）を主の日で数えて quality_daily に（--write の時だけ書く・昼は読まない・audit-ext-speed-daily）
    try { const { runExtSpeedDaily } = await import("./audit-ext-speed-daily"); const es = await runExtSpeedDaily({ sb: sb as never, day, write: process.argv.includes("--write"), quiet: true }); lines.push(es.line); } catch (e) { lines.push(`- 拡張の重さ・材料の時間切れの数え: 失敗（${String(e).slice(0, 60)}・作業員W2）`); }
    // 2026-11-25 作業員A（台帳 #687・竹内さん「今どこかちゃんと把握して申込に向かって進んでいるのか・地図を細分化して強化」）: 駅ごとの物差しと一番弱い駅（軽い読み・
    //   数は夜の scripts/audit-route-station-daily.ts --write が quality_daily に書いた最新の日の物＝ここは読むだけ）
    try {
      const { data: wq } = await sb.from("quality_daily").select("day,metric,value,n,source").like("metric", "route:weak_station:%").order("day", { ascending: false }).limit(9);
      const w = ((wq ?? []) as Array<{ day: string; metric: string; value: number | null; n: number | null; source: string | null }>);
      const d0 = w[0]?.day; const top = w.filter((x) => x.day === d0).sort((a, b) => a.metric.localeCompare(b.metric));
      if (top.length) lines.push(`- 一番弱い駅（${d0}・竹内さん本人の番）: ${top.map((x) => `${x.metric.slice(-1)}. ${String(x.source ?? "").split("・").pop()}（弱さ ${x.value}・番 ${x.n}）`).join("　")}（#687・細分化は audit-route-station-daily）`);
      // 2026-12-16 作業員W4（#687・竹内さん「ちゃんと仕組み」・ROUTE_WEAK_LOOP_MORNING=on の時だけ・既定 off＝今の1枚と1字も変わらない）:
      //   一番弱い駅が何日前の数か・何日同じ1位か・台帳の段（todo／作り中／作った off／on）・次の一手（app/lib/route-weak-loop.ts・軽い読み2本）
      try {
        const wl = await import("../app/lib/route-weak-loop");
        if (wl.routeWeakLoopMorningOn()) {
          const { data: w1 } = await sb.from("quality_daily").select("day,value,n,source").eq("metric", "route:weak_station:1").order("day", { ascending: false }).limit(14);
          const wr = ((w1 ?? []) as Array<{ day: string; value: number | null; n: number | null; source: string | null }>).map((x) => ({ day: x.day, station: wl.stationOfSource(x.source), weak: x.value == null ? null : Number(x.value), n: x.n }));
          // 2026-12-24 作業員W1（KB 4dfe36db・統括役の頼み）: .limit(N>1000) は1回 1,000行で静かに切れる＝.range で全部読む（新しい順の 1,500行のつもりが 1,000行だった・上限 1,500 は残す）
          const { data: wi } = await fetchAllRowsResult<{ id: number; stage: string; title: string }>((a, b) => sb.from("work_items").select("id,stage,title").not("stage", "in", "(done,dropped)").order("id", { ascending: false }).range(a, b), { label: "self-improve route-weak work_items", enabled: true, max: 1500 });
          const today = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
          const ln = wl.routeWeakLoopLine(wl.routeWeakLoop(wr, ((wi ?? []) as Array<{ id: number; stage: string; title: string }>), today));
          if (ln) lines.push(ln);
        }
      } catch (e) { lines.push(`- 弱い駅の輪: 失敗（${String(e).slice(0, 60)}・作業員W4）`); }
      // 2026-11-29 作業員A（竹内さん 11/29「試験の弱い部分強化」・統括役の頼み）: 弱い駅の試験の問題の数（晩の audit-exam-scene-coverage --write の exam:scene_problems:<駅>・本番の竹内さん本人の番と並べる）
      if (top.length) {
        const nodes = top.map((x) => String(x.source ?? "").split("・").pop() ?? "").filter(Boolean);
        const { data: eq } = await sb.from("quality_daily").select("day,metric,value,n,detail").in("metric", nodes.map((nd) => `exam:scene_problems:${nd}`)).order("day", { ascending: false }).limit(nodes.length * 3);
        const er = ((eq ?? []) as Array<{ day: string; metric: string; value: number | null; n: number | null; detail: { deficit_pt?: number } | null }>);
        const ed = er[0]?.day;
        if (ed) lines.push(`- 弱い駅の試験の問題（${ed}・照らしに当たった問題）: ${nodes.map((nd) => { const r = er.find((x) => x.day === ed && x.metric === `exam:scene_problems:${nd}`); return r ? `${nd} 問題 ${r.value ?? 0}（本番の番 ${r.n ?? 0}・不足 ${r.detail?.deficit_pt ?? "—"}pt）` : `${nd} 問題 —`; }).join("　")}（audit-exam-scene-coverage）`);
      }
    } catch (e) { lines.push(`- 一番弱い駅: 読めない（${String(e).slice(0, 60)}・作業員A）`); }
    // 2026-12-10 作業員D（統括役の頼み・竹内さん 12/10 夕「最終チェックの部分もボトルネックにならないようにちゃんと改善されていくように仕組化」）:
    //   最終チェックの健康（夜の scripts/audit-final-check-health.ts --write が quality_daily fc_health:* に書いた最新の日と、その前の日の差）。読むだけ
    try {
      const { data: fq } = await sb.from("quality_daily").select("day,metric,scope,value,n,detail").like("metric", "fc_health:%").order("day", { ascending: false }).limit(80);
      const fr = (fq ?? []) as Array<{ day: string; metric: string; scope: string; value: number | null; n: number | null; detail: Record<string, unknown> | null }>;
      const fdays = [...new Set(fr.map((x) => x.day))].slice(0, 2);
      if (fdays.length) {
        const g = (d: string | undefined, m: string) => fr.find((x) => x.day === d && x.metric === m && x.scope === "all");
        const df = (m: string, pctV = false) => {
          const a = g(fdays[0], m)?.value, b = g(fdays[1], m)?.value;
          if (a == null) return "—";
          const v = pctV ? `${Math.round(a * 100)}%` : String(a);
          if (b == null) return v;
          const dlt = pctV ? Math.round((a - b) * 100) : a - b;
          return `${v}（前日比 ${dlt >= 0 ? "+" : ""}${dlt}${pctV ? "pt" : ""}）`;
        };
        const codes = ((g(fdays[0], "fc_health:over_line")?.detail as { codes?: Array<{ code: string; miss: number; judged: number }> } | null)?.codes ?? []);
        const gs = g(fdays[0], "fc_health:gate_skip")?.detail as { usd?: number } | null;
        const wr = g(fdays[0], "fc_health:would_revert")?.detail as { wrong?: number } | null;
        lines.push(`- 最終チェックの健康（${fdays[0]}・audit-final-check-health）: 外れ率 ${df("fc_health:miss_rate", true)}・方針の要を消した ${df("fc_health:brain_key_lost")}・書き直し後の新しい違反 ${df("fc_health:new_violation")}・held ${df("fc_health:held")}・gate の skip ${df("fc_health:gate_skip", true)}（費用 $${gs?.usd ?? "—"}）・守りで戻す ${df("fc_health:would_revert")}（誤って戻す候補 ${wr?.wrong ?? "—"}）`);
        if (codes.length) lines.push(`  - 線を超えた指摘 ${codes.length}: ${codes.slice(0, 6).map((c) => `${c.code} ${c.miss}/${c.judged}`).join("・")}（要確認と問いの候補は exam-cache/fc-health/・C が spec の案に）`);
      }
    } catch { /* 数が無い時は出さない */ }
    // 2026-11-29 作業員A（竹内さん 11/29「ブレインは実際の人間の脳のように」・統括役の決め）: ブレインの働きの表（6つの働きごとの on と切れ目の数）
    try {
      const { brainFunctionSummary } = await import("./lib/brain-function-map");
      lines.push(`- ブレインの働き: ${brainFunctionSummary().line}（scripts/lib/brain-function-map.ts・作る側→読む側は連携の地図と同じ）`);
    } catch { /* 表が読めない時は出さない */ }
    // 2026-12-10 作業員D（統括役の最優先・竹内さん 12/10 17:13 KB 5c6adef9／17:20 KB 9ae2c7ec／17:35「過去３０位置よりもさかのぼって質上げていく」）:
    //   ブレインの読み・手が文で消える型の上位5（読むだけ・数えは夜の scripts/audit-brain-direction-loss.ts＝D の brain_dir_loss と F の root-cause-diff＝root_layer:*）。
    //   直近30日と全期間（遡りの印）・前日比・実例・台帳の状態（材料に下げる案あり／試験待ち／段上げ済み）・どちらの台帳にも無い鍵は「台帳の行の案」
    if (qHealth) lines.push(qHealth.line);
    try { lines.push(...(await linkBreakBlock(sb as never))); } catch (e) { lines.push(`- 切れ目の物差し（つなぎ別）: 読めない（${String(e).slice(0, 60)}・作業員W1）`); }
    try { lines.push(...(await brainLossBlock(sb as never))); } catch (e) { lines.push(`- ブレインの手が文で消える型: 読めない（${String(e).slice(0, 60)}・作業員D）`); }
    try { lines.push(...(await aixRootBlock(sb as never))); } catch (e) { lines.push(`- AIX のボタン・ピッカー（竹内さん vs ブレイン）: 読めない（${String(e).slice(0, 60)}・作業員D）`); }
    // 2027-01-02 作業員W1（台帳 #1667 ⑤・統括役 01/02 15時台「朝の1枚の1行も次の sha に」）: 第2の竹内の輪（昨夜の st2-loop の ア〜エ・今晩書いた考え・エが 0 なら「まだ育っていない」）。
    //   読むのは quality_daily の st2_loop:*（scope takeuchi・新しい2晩の8行だけ・軽い）。行が無ければ「書いていない」と出す（止まったのに気づく・止まりの赤は流れの点検の NIGHT_JOBS）
    try {
      const { ST2_LOOP_METRICS, loopMorningLineOf } = await import("./lib/st2-loop");
      const { data: sq, error: se } = await sb.from("quality_daily").select("day,metric,value,n,detail").in("metric", Object.values(ST2_LOOP_METRICS)).eq("scope", "takeuchi").order("day", { ascending: false }).limit(8);
      lines.push(se ? `- 第2の竹内の輪（#1667）: 読めない（${se.message.slice(0, 60)}・作業員W1）` : loopMorningLineOf((sq ?? []) as Array<{ day: string; metric: string; value: number | null; n: number | null; detail: unknown }>));
    } catch (e) { lines.push(`- 第2の竹内の輪（#1667）: 読めない（${String(e).slice(0, 60)}・作業員W1）`); }
    // 2027-01-02 作業員W1（台帳 #2235・統括役「影（一覧だけ）で毎朝動く所まで」）: 第2の竹内の見立て係の影（止まった行の古い順 30本の4つの分け・採点・蛇口）。
    //   読むのは quality_daily の backlog_st2:shadow（scope all・新しい2晩の2行だけ・軽い）。行が無ければ「書いていない」（止まりの赤は流れの点検の NIGHT_JOBS）
    try {
      const { SHADOW_METRIC, shadowMorningLineOf } = await import("./lib/backlog-st2-shadow");
      const { data: bq, error: be } = await sb.from("quality_daily").select("day,metric,value,n,detail").eq("metric", SHADOW_METRIC).eq("scope", "all").order("day", { ascending: false }).limit(2);
      lines.push(be ? `- 第2の竹内の見立て係（#2235）: 読めない（${be.message.slice(0, 60)}・作業員W1）` : shadowMorningLineOf((bq ?? []) as Array<{ day: string; metric: string; value: number | null; n: number | null; detail: unknown }>));
    } catch (e) { lines.push(`- 第2の竹内の見立て係（#2235）: 読めない（${String(e).slice(0, 60)}・作業員W1）`); }
    // 2026-11-29 作業員A（台帳 #883・統括役「shadow の数を朝の1枚に・見てから on を決める」）: 内覧の記録を会話にそろえる計画（書いていない）
    try {
      const { data: vq } = await sb.from("quality_daily").select("day,metric,value,n,detail").like("metric", "viewing_sync:%").order("day", { ascending: false }).limit(12);
      const vr = (vq ?? []) as Array<{ day: string; metric: string; value: number; n: number; detail: { convs?: string[] } | null }>;
      const vd = vr[0]?.day;
      if (vd) { const g = (k: string) => vr.find((x) => x.day === vd && x.metric === `viewing_sync:${k}`); lines.push(`- 内覧の記録の shadow（#883・${vd}・書いていない・VIEWING_SYNC は off）: 内覧の話の会話 ${g("conversations")?.n ?? "—"}・そろえる会話 ${g("conversations")?.value ?? "—"}・作る行 ${g("insert")?.value ?? "—"}・時刻を直す行 ${g("update_time")?.value ?? "—"}（${(g("update_time")?.detail?.convs ?? []).slice(0, 4).join("・") || "—"}）・重なりで消す行 ${g("dedupe_rows")?.value ?? "—"}`); }
    } catch { /* 数が無い時は出さない */ }
    // 2026-11-29 作業員A（統括役の決め）: 記録・数えだけの部品を on にした日＝数え方の変わり目（前の日との比べの段差を直しの効きと取り違えない）
    try {
      const { recentCountChanges } = await import("./lib/count-change-days");
      const cc = recentCountChanges(new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10));
      if (cc.length) lines.push(`- 数え方の変わり目（記録だけの部品を on にした・前の日との比べに段差が出る）: ${cc.map((c) => `${c.switch}（${c.day}・#${c.item}・${c.what.slice(0, 30)}）`).join("・")}`);
    } catch { /* 表が読めない時は出さない */ }
    // 2026-11-29 作業員A（竹内さんの決め 11/29「自動で on にしてよい」）: 試験で3つがそろって自動で on にした物（晩の audit-night-results --apply・AUTO_STAGE_ON_FROM_EXAM=on の時だけ書かれる）
    try {
      const { data: aq } = await sb.from("rollout_overrides").select("switch_name,stage,reason,updated_at").eq("set_by", "auto-stage-on").gte("updated_at", new Date(Date.now() - 36 * 3_600_000).toISOString());
      const a = (aq ?? []) as Array<{ switch_name: string; stage: string; reason: string | null }>;
      if (a.length) lines.push(`- 自動で on にした物（試験で悪化0・効いた問題・Claude の確かめ）: ${a.map((x) => `${x.switch_name}（${x.stage}）`).join("・")}（悪化すれば rollout-watch が1段戻す）`);
    } catch (e) { lines.push(`- 自動で on にした物: 読めない（${String(e).slice(0, 60)}）`); }
    // 2026-11-25 作業員A（台帳 #688・竹内さん「なんで AIX の一致がこんなに弱いのか」・統括役の頼み）: スタッフが AIX を押した番でブレインが外した番を組ごとに（30日）。
    //   ④ スタッフだけが知る番（ブレインが知りようのない番）は弱さの数から外して別に数える。quality_daily は --write の時だけ（aix_miss:*_30d）
    try {
      const { runAixMissCauses } = await import("./audit-aix-miss-causes");
      const ms = await runAixMissCauses({ days: 30, write: process.argv.includes("--write"), quiet: true });
      const g = (k: string) => ms.find((m) => m.metric === k);
      const pairs = ms.filter((m) => m.metric.startsWith("aix_miss:pair:")).slice(0, 4).map((m) => `${m.metric.slice(14)} ${m.value}`).join("・");
      const rva = ms.filter((m) => m.metric.startsWith("aix_miss:reply_vs_aix:")).slice(0, 3).map((m) => `${m.metric.slice(22)} ${m.value}`).join("・");
      lines.push(`- AIX の外れ（30日・スタッフが押した番）: 弱さ ${g("aix_miss:weak_rate")?.value ?? "—"}%（${g("aix_miss:weak_rate")?.n ?? 0}番・④ スタッフだけが知る ${g("aix_miss:staff_only")?.value ?? 0}番は外す）・種類違いの組 ${pairs || "—"}・返信と取り違え ${rva || "—"}（#688・n≥10 の組だけ直しの候補）`);
    } catch (e) { lines.push(`- AIX の外れの数え: 失敗（${String(e).slice(0, 60)}・作業員A）`); }
    // 2026-11-24 作業員A（台帳 #608・統括役の頼み）: ブレインは地図をどこまで使えているか（地図の根2つ・今どこの読み違い・組の本当の一致の、最新の数と前の日からの変わり・軽い読み）
    try {
      const ms = ["map:route:progress_60d:value", "map:route:next_match_60d:value", "route:station_misread_move", "growth:combo:本当の一致"];
      const { data: q } = await sb.from("quality_daily").select("day,metric,value,n").in("metric", ms).order("day", { ascending: false }).limit(60);
      const rq = (q ?? []) as Array<{ day: string; metric: string; value: number | null; n: number | null }>;
      const pick = (m: string) => { const r = rq.filter((x) => x.metric === m); const a = r[0], b = r[1]; if (!a) return `—`; const d = a.value != null && b?.value != null ? Math.round((a.value - b.value) * 10) / 10 : null; return `${a.value ?? "—"}%（${a.n ?? "—"}番${d != null ? `・前の日から ${d >= 0 ? "+" : ""}${d}` : ""}）`; };
      lines.push(`- ブレインは地図をどこまで使えているか: 進み ${pick(ms[0])}・候補と一手の一致 ${pick(ms[1])}・今どこの読み違い ${pick(ms[2])}・組の本当の一致 ${pick(ms[3])}（作業員A・#608・次の直し #646／#650／#657／#624）`);
    } catch (e) { lines.push(`- 地図の使い方の数: 失敗（${String(e).slice(0, 60)}・作業員A）`); }
    // 2026-11-25 作業員A（竹内さん 18時台「地図の土台を整えて細分化・統括と連携」・#687）: 駅ごとの土台の欠け（決まり・材料・物差し・試験・統括）と連携の届き（audit-route-foundation --write の最新・軽い読み）
    try {
      const { data: fq } = await sb.from("quality_daily").select("day,metric,value,n,detail").like("metric", "route:foundation:%").gte("day", new Date(Date.parse(dayStart) - 3 * 86_400_000).toISOString().slice(0, 10)).order("day", { ascending: false }).limit(200);
      const fr = (fq ?? []) as Array<{ day: string; metric: string; value: number | null; n: number | null; detail: { gaps?: string[]; next?: { ok: number; n: number } } | null }>;
      const d0 = fr[0]?.day; const latest = fr.filter((r) => r.day === d0 && (r.value ?? 0) > 0).sort((a, b) => (b.n ?? 0) - (a.n ?? 0));
      for (const r of latest.slice(0, 6)) lines.push(`  - 駅 ${r.metric.replace("route:foundation:", "")}: 欠け ${(r.detail?.gaps ?? []).join("・")}${r.detail?.next ? `（次の一手 ${r.detail.next.ok}/${r.detail.next.n}）` : ""}`);
      const { data: lq } = await sb.from("quality_daily").select("value,n,detail").eq("metric", "route:link:brain_ar").order("day", { ascending: false }).limit(1);
      const l0 = (lq ?? [])[0] as { value: number | null; n: number | null; detail?: { empty?: number } } | undefined;
      if (latest.length || l0) lines.push(`- 地図の連携の届き: 判断の記録に駅 ${l0?.value ?? "—"}%（${l0?.n ?? 0}番・空 ${l0?.detail?.empty ?? 0}＝#676）・指示書に地図＝ROUTE_TO_BRIEF（会話の最新の記録で数える）・入口の統括の読みには駅が届いていない（作業員A・#687）`);
    } catch (e) { lines.push(`- 地図の駅ごとの土台: 失敗（${String(e).slice(0, 60)}・作業員A）`); }
    // 2026-11-25 作業員A（#745・竹内さん「2手先・逆算」）: 逆算の計画の この先 の駅が竹内さん本人の会話で当たった割合（audit-route-backplan-hit --write の最新）
    try {
      // 2026-12-25 作業員W2（#745「2手先の当たりの物差し」）: 材料が出す太い道の1手先・2手先も並べる（本線の2手先は材料の2手先ではない・scripts/lib/backplan-hit.ts）
      const { data: bq } = await sb.from("quality_daily").select("metric,value,n,detail").in("metric", ["route:backplan_hit1", "route:backplan_hit2", "route:backplan_takeuchi_match", "route:backplan_thick_hit1", "route:backplan_thick_hit2"]).order("day", { ascending: false }).limit(10);
      const bh = (bq ?? []) as Array<{ metric: string; value: number | null; n: number | null; detail?: { in3?: number | null } | null }>;
      const b1 = bh.find((x) => x.metric === "route:backplan_hit1"), b2 = bh.find((x) => x.metric === "route:backplan_hit2");
      const bt = bh.find((x) => x.metric === "route:backplan_takeuchi_match");
      const t1 = bh.find((x) => x.metric === "route:backplan_thick_hit1"), t2 = bh.find((x) => x.metric === "route:backplan_thick_hit2");
      if (b1 || b2 || bt) lines.push(`- 地図の先読み: 竹内さんの先読みとの一致（竹内さんの仕込みの狙いが太い道の この先 に入っている）${bt?.value ?? "—"}%（${bt?.n ?? 0}番）／材料の太い道: 1手先 ${t1?.value ?? "—"}%（${t1?.n ?? 0}番）・2手先 ${t2?.value ?? "—"}%（${t2?.n ?? 0}番・2つ目の変わり目が この先3駅のどれか ${t2?.detail?.in3 ?? "—"}%）／並べて見る: 本線の1手先 ${b1?.value ?? "—"}%（${b1?.n ?? 0}番）・2手先 ${b2?.value ?? "—"}%（${b2?.n ?? 0}番）（作業員A・#745）`);
    } catch (e) { lines.push(`- 地図の先読みの数: 失敗（${String(e).slice(0, 60)}・作業員A）`); }
    // 2026-11-24 作業員A（統括役の決め・COMPOSE_PLAN_REUSE=shadow 既定）: 前の日の返信の番で、設計図が作られた番・使い回しで作れた番（shadow の印）・作られなかった番（軽い読み・日付で絞る）
    try {
      const from = new Date(Date.parse(dayStart)).toISOString(), to = new Date(Date.parse(dayStart) + 86_400_000).toISOString();
      const { data: wt } = await fetchAllRowsResult((f, t) => sb.from("line_watch_turns").select("cp:materials->reply->compose_plan, sh:materials->reply->compose_plan_reuse_shadow, sk:materials->reply->compose_plan_skip").gte("created_at", from).lt("created_at", to).order("id").range(f, t) /* 2026-11-29 作業員L: 1回 1,000行の上限で切れない（前は .limit(3000)） */);
      const w = (wt ?? []) as Array<{ cp: unknown; sh: { built?: boolean } | null; sk: { reason?: string } | null }>;
      const made = w.filter((x) => x.cp).length, shadowBuilt = w.filter((x) => x.sh?.built).length, skip = w.filter((x) => x.sk).length;
      const reasons = new Map<string, number>(); for (const x of w) if (x.sk?.reason) reasons.set(x.sk.reason, (reasons.get(x.sk.reason) ?? 0) + 1);
      coreRows.push({ metric: "core:compose_plan_made", value: made, n: w.length }, { metric: "core:compose_plan_reuse_shadow", value: shadowBuilt, n: w.length });
      lines.push(`- 設計図（前の日の番 ${w.length}）: 作られた ${made}・使い回しで作れた（shadow・書き手には渡さない）${shadowBuilt}・作られなかった ${skip}（${[...reasons.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・") || "理由の記録なし"}）（作業員A・#673）`);
    } catch (e) { lines.push(`- 設計図の数: 失敗（${String(e).slice(0, 60)}・作業員A）`); }
  }

  if (doCore) {
    // 芯 ① 土台が無い（check-foundation・土台の表の4列: 決まり・物差し・本番の数字・担当の部品）
    const cf = await checkFoundation().catch(() => null);
    if (cf) {
      coreRows.push({ metric: "core:foundation", value: cf.score, n: cf.n });
      lines.push(`### 芯: 土台が無い（表 ${cf.tables.join("・")}・4列そろった ${cf.full}/${cf.n}＝${cf.score ?? "—"}%）`, ...cf.gaps.slice(0, 8).map((g) => `- ${g.name}（${currentOwnerOf(g.owner, g.id)}）: 欠け ${g.missing.join("・")}｜${g.detail.slice(0, 80)}`));
      // 2026-11-29 作業員A（#753・L の #858 と同じ扱い）: 物差しの元の欄の親が off の土台は「on 待ち」＝数が0でも弱い所に数えない
      if (cf.onWait?.length) lines.push(`- on 待ち（親が off・数が0でも弱いと見ない）: ${cf.onWait.map((x) => `${x.name}（${x.off.join("・")}）`).join("／")}`);
      for (const g of cf.gaps.slice(0, 5)) coreFix.push(`土台が無い: ${g.name}（欠け ${g.missing.join("・")}）→ ${currentOwnerOf(g.owner, g.id)}`);
    }
    // 2026-12-23 統括役（竹内さんの決め KB 9e0ef8e5「ボトルネックはまず埋めないとそこで止まってしまう」）: 改善を回す流れの詰まり
    //   （見張り・試験の結果の DB・段 yuma・pct の長居・係の鍵・作ったまま off の山・毎晩の試験）。正本は scripts/lib/improve-flow-bottlenecks.ts（抜けたら1行足す）。
    //   赤は台帳に priority 0 で足す（題で重ねない＝毎朝同じ題なら next_step だけ更新）。質の直しより先に埋める
    const fl = await checkImproveFlow(sb, now).catch(() => null);
    if (fl) {
      const bad = fl.results.filter((r) => r.state === "bad");
      coreRows.push({ metric: "core:flow_block", value: bad.length, n: fl.results.length });
      // 2026-12-26 統括役（KB 4b0a6d3c）: 質を上げる仕組みの8つの部品の緑の数（完全＝8）。始めの表示と毎日の推移で見る
      { const ps = mechanismParts(fl.results); coreRows.push({ metric: "core:mechanism_parts", value: ps.filter((p) => p.state === "緑").length, n: ps.length }); }
      lines.push(...flowMorningLines(fl.results));
      for (const r of bad) {
        coreFix.push(`改善の流れの詰まり: ${r.label}（${r.why.slice(0, 50)}）→ ${currentOwnerOf(r.owner)}`);
        ledger.push({ title: flowLedgerTitle(r), owner: r.owner, next: `${r.why}｜→ ${r.next}（KB 9e0ef8e5・check-improve-flow）`, priority: 0, area: "土台" });
      }
    }
    // 芯 ① の穴の型①「作ったのに回っていない」（check-stale・cron の最後の記録・毎日の数の最後の日・統括役 11/21 の5つの型）
    const st = await checkStale(sb, now).catch(() => null);
    if (st) {
      const never = st.stale.filter((x) => x.kind === "cron_never");
      const rest = st.stale.filter((x) => x.kind !== "cron_never");
      coreRows.push({ metric: "core:stale", value: rest.length, n: st.crons + st.metrics }, { metric: "core:cron_no_log", value: never.length, n: st.crons });
      lines.push(`### 芯: 作ったのに回っていない（止まっている・一度も無い ${rest.length}・cron の記録が一度も無い ${never.length}/${st.crons}）`, ...rest.slice(0, 10).map((x) => `- ${x.name}｜最後 ${x.last ?? "—"}｜${currentOwnerOf(x.owner)}｜${x.why.slice(0, 70)}`));
      for (const x of rest.slice(0, 5)) coreFix.push(`作ったのに回っていない: ${x.name}（${x.why.slice(0, 40)}）→ ${currentOwnerOf(x.owner)}`);
    }
    // 穴の型③「読む窓が狭くて届かない」（check-windows・作業員N2 11/21）: 発言の本文を読む重い読み＝夜（JST 22〜9時）の回だけ（--only=core の2時間おきの夜の回で毎日1回以上入る）
    if (isNightJst(now)) {
      const cw = await checkWindows(sb, { hours: 72, max: 40 }).catch(() => null);
      if (cw) {
        coreRows.push({ metric: "core:window_miss", value: cw.gaps.length, n: cw.misses.length }, ...cw.misses.map((m) => ({ metric: `core:window_miss:${m.id}`, value: m.rate, n: m.n })));
        lines.push(`### 芯: 読む窓が狭くて届かない（会話 ${cw.n}・窓 ${cw.misses.length}・穴 ${cw.gaps.length}・線 5% 以上かつ2会話）`, ...[...cw.misses].sort((a, b) => (b.rate ?? 0) - (a.rate ?? 0)).slice(0, 6).map((m) => `- ${isWindowGap(m) ? "穴" : "　"}｜${m.label}（${m.limit}）｜窓の外 ${m.outside}/${m.n}＝${m.rate ?? "—"}%`));
        for (const m of cw.gaps) { coreFix.push(`読む窓が狭くて届かない: ${m.label}（${m.rate}%）→ ${currentOwnerOf(m.stage)}`); ledger.push(windowGapLedgerItem(m)); } // 2026-12-31 統括役（#1886）: 行の形は read-windows の正本（分野つき）
      }
    } else lines.push("### 芯: 読む窓が狭くて届かない（昼は回さない・夜の回で書く）");
    // 穴の型④「数え方の誤りで低く見える」（check-count-verified）: 数えの台本ごとに実物1件で照らした日の記録（quality_daily count_verified）
    const cv = await checkCountVerified(sb, now).catch(() => null);
    if (cv) {
      coreRows.push({ metric: "core:count_unverified", value: cv.unverified.length, n: cv.units });
      const byKind = cv.unverified.reduce<Record<string, number>>((a, u) => ({ ...a, [u.kind]: (a[u.kind] ?? 0) + 1 }), {});
      lines.push(`### 芯: 数え方を実物で照らしていない（単位 ${cv.units}・穴 ${cv.unverified.length}＝${Object.entries(byKind).map(([k, n]) => `${UNVERIFIED_JA[k as keyof typeof UNVERIFIED_JA]} ${n}`).join("・") || "なし"}）`, ...cv.unverified.filter((u) => u.kind !== "never").slice(0, 6).map((u) => `- ${UNVERIFIED_JA[u.kind]}｜${u.key}｜${u.owner}`));
      for (const u of cv.unverified.filter((x) => x.kind === "mismatch").slice(0, 3)) coreFix.push(`数え方のズレを直していない: ${u.key} → ${currentOwnerOf(u.owner)}`);
      ledger.push(...countGapsForLedger(cv.unverified));
      // 2026-12-31 統括役（台帳 #2162・5つ目の作り手「数え方を実物で照らしていない」）: 今朝の点検なら作らない開いた行を閉じる（決まりは lib/count-verified.countLedgerClose・
      //   todo の行だけ・7日以上前・読み切れなかった朝は閉じない・前の next_step は消さずに上に1行）。12/31 の見込み: dropped 5（持ち主の名の読み替え 4・単位が無い 1）・残す 16。止める: COUNT_LEDGER_CLOSE=off
      if (flag("write") && countCloseOn()) {
        try {
          const { data: openCv } = await sb.from("work_items").select("id, title, stage, created_at, next_step").eq("origin", "found_gap").like("title", `${COUNT_TITLE_HEAD}%`).not("stage", "in", "(done,dropped)").order("id").limit(200); // 開いた行は 12/31 に 21本
          const cvRows = (openCv ?? []) as Array<CountOpenRow & { next_step: string | null }>;
          const at = new Date(), stamp = new Date(at.getTime() + 9 * 3_600_000).toISOString().slice(5, 16).replace("-", "/").replace("T", " ");
          let closedCv = 0;
          for (const c of countLedgerClose(cvRows, cv, at.getTime())) {
            const prev = cvRows.find((r) => r.id === c.id)?.next_step ?? "";
            const { data: up, error: ce } = await sb.from("work_items").update({ stage: c.stage, done_at: at.toISOString(), progress_at: at.toISOString(), next_step: `${c.stage === "done" ? `点検で緑に戻った（${stamp}・朝の自己改善・#2162）: ${c.why}` : `[${stamp} 朝の自己改善] 閉じた理由: ${c.why}（#2162・作った点検が自分で閉じる）`}\n${prev}`.slice(0, 4000) }).eq("id", c.id).eq("stage", "todo").select("id");
            if (!ce && (up ?? []).length) closedCv++;
          }
          lines.push(`- 数え方の行を閉じた ${closedCv}（今朝の点検で照らし済み・持ち主の名の読み替えで別の行に入った・数えの単位が無い＝今朝の点検なら作らない行・${COUNT_CLOSE_MIN_AGE_DAYS}日以上前の todo の行だけ${cv.complete ? "" : "・今朝は読み切れず閉じない"}・#2162）`);
        } catch (e) { lines.push(`- 数え方の行を閉じる: 止まった（${String(e instanceof Error ? e.message : e).slice(0, 80)}）`); }
      }
    }
    // 穴の型⑤「主な道の外から来る物の割合」（check-off-path）: 分野ごと（物件オススメ・返信・送信・内覧・見積）
    const op = await checkOffPath(sb, now).catch(() => null);
    if (op) {
      const og = op.filter(isOffPathGap);
      coreRows.push({ metric: "core:off_path", value: og.length, n: op.length }, ...op.map((o) => ({ metric: `core:off_path:${o.id}`, value: o.rate, n: o.n })));
      lines.push(`### 芯: 主な道の外から来る物（分野 ${op.length}・穴 ${og.length}・線 10% 以上かつ3件）`, ...op.map((o) => `- ${isOffPathGap(o) ? "穴" : "　"}｜${o.label}｜${o.off}/${o.n}＝${o.rate ?? "—"}%｜${o.owner}`));
      for (const o of og) { coreFix.push(`主な道の外から来る: ${o.label}（${o.rate}%）→ ${currentOwnerOf(o.owner)}`); ledger.push({ title: `主な道の外から来る: ${o.label}`, owner: o.owner, area: ledgerAreaFromTitle(`主な道の外から来る: ${o.label}`) ?? "改善の流れ", next: `check-off-path（穴の型⑤）: ${o.off}/${o.n}（${o.rate}%）・${o.why}${o.note ? `・${o.note}` : ""}・会話 ${o.convs.slice(0, 5).join(",")}・なぜ主な道を通らないかを実物で確かめる（台帳 #505）` }); }
    }
    // 2026-12-06 作業員C（竹内さん 12/06 夜「打ち合わせしたけど反映されていない土台がもっとあるはず…仕組み化する」）: 決めたのに入っていない
    //   （check-decisions-reflected・決まった計算・LLM なし・記録だけ＝台帳は書かない）。設計知見を全部読むので夜（JST 22〜9時）の回だけ
    if (isNightJst(now)) {
      // 12/06 夜 統括役の決め: 迷うだけ DeepSeek に読ませる（1回 約 $0.01・「入っていない」は採らない）
      const dr = await checkDecisionsReflected(sb, { llm: true, capUsd: 0.1 }).catch(() => null);
      if (dr) {
        coreRows.push({ metric: "core:decision_not_built", value: dr.byStatus.not_built, n: dr.n }, { metric: "core:decision_built_off", value: dr.byStatus.built_off, n: dr.n }, { metric: "core:decision_unsure", value: dr.byStatus.unsure, n: dr.n },
          // 12/11 作業員D（統括役の頼み a・b）: 止めたまま3日超（★＝決めの向きが off かも を除く）・一部だけ（pct）
          { metric: "core:decision_off_days_gt3", value: dr.offDaysGt3, n: dr.byStatus.built_off }, { metric: "core:decision_partial", value: dr.byStatus.partial, n: dr.n });
        lines.push(...decisionsMorningLines(dr, 10));
        // 2026-12-26 統括役（#1881 ②・KB 931ffc7f・竹内さん 12/26 17時台「設計知見にわたしても優先順位ひくいとやらないという場合ある…重要なのは重要にする土台」）:
        //   記録だけをやめ、台帳の行の無い決め（作っていない・作ったまま off・一部だけ）を柱3 の束に（--write の時だけ書く）。数は core:decision_floating（流れの点検 decision_floating が毎朝見る）
        try {
          const db = await import("./lib/decision-bridge-run");
          const br = await db.syncDecisionBundles(sb as never, dr, { dry: !process.argv.includes("--write") });
          lines.push(db.decisionBridgeLine(br));
          coreRows.push({ metric: "core:decision_floating", value: br.floating, n: dr.n });
        } catch (e) { lines.push(`- 決めの台帳への橋（#1881 ②）: 落ちた（${String(e instanceof Error ? e.message : e).slice(0, 80)}）`); }
        // 2027-01-02 統括役（流れの点検 owner_pointers_flow の赤・指摘 115本のうち型が「その他」だけ 113本が受けたまま）: 同じ分けで型の点検の無い指摘を進める（--write の時だけ書く）
        try {
          const sw = await sweepDecisionPointers(sb as never, dr.verdicts ?? [], { dry: !process.argv.includes("--write"), actor: "self-improve" });
          lines.push(decisionSweepLine(sw, !process.argv.includes("--write")));
        } catch (e) { lines.push(`- 型が「その他」の指摘の点検: 落ちた（${String(e instanceof Error ? e.message : e).slice(0, 80)}）`); }
        // 2026-12-24 作業員W1（台帳 #1636 ③・統括役の頼み・C 確かめ）: 決めの木の親6本ごとに 本番に入った／作ったまま off／作っていない（上の分けを根で数える）。
        //   読むのは木の線（id・親・段・現行の4列・約4回）だけ。quality_daily core:decision_tree:<A〜F|outside>＝入っていない数（作ったまま off＋作っていない＋作りかけ）・n＝決めの数
        try {
          const { loadTreeLinks } = await import("./lib/kb-tree-attach-server");
          const tm = await import("../app/lib/kb-tree-attach");
          const { byId } = await loadTreeLinks(sb as never);
          const tc = tm.treeDecisionCounts(dr.verdicts ?? [], byId);
          lines.push(...tm.treeDecisionLines(tc));
          coreRows.push(...tc.map((c) => ({ metric: `core:decision_tree:${c.root ? (tm.KB_TREE_ROOTS.find((r) => r.id === c.root)?.key ?? c.root.slice(0, 8)) : "outside"}`, value: c.built_off + c.not_built + c.in_ledger, n: c.n })));
        } catch (e) { lines.push(`- 決めの木の親ごとの入り方（C 確かめ）: 読めない（${String(e instanceof Error ? e.message : e).slice(0, 80)}）`); }
        for (const x of dr.notBuilt.slice(0, 3)) coreFix.push(`決めたのに入っていない: ${maskNames(x.d.title).slice(0, 50)} → 統括役が割り振る`);
        coreFix.push(...offFixTop(dr, 3));
      }
      // 2026-12-31 統括役（台帳 #1608 ①・竹内さん 12/26 0時「手つけてないこと多い・忘れてる」・KB 67bee165）: 宙に浮いたスイッチ（作ったまま off・誰の開いた行にもつながっていない）。
      //   名簿の側から数える（読むだけ・LLM 0・scripts/lib/switch-orphans.ts）。数は core:switch_off_orphan（流れの点検 switch_off_orphan が毎朝見る）・n＝名簿の既定 off で段の表に行の無い数。12/31 夜の数え 31本（表に行なし 266）
      try {
        const so = await (await import("./lib/switch-orphans-run")).switchOrphansNow(sb as never);
        if (so) {
          lines.push(...(await import("./lib/switch-orphans")).switchOrphanLines(so, 10));
          coreRows.push({ metric: "core:switch_off_orphan", value: so.orphans.length, n: so.offNoTable });
          if (so.orphans.length) coreFix.push(`宙に浮いたスイッチ ${so.orphans.length}本（新しい順の先頭 ${so.orphans[0].name}）→ 統括役が柱の子の行につなぐ（#1608）`);
        } else lines.push("- 宙に浮いたスイッチ（#1608 ①）: 段の表・本番の env の記録・台帳のどれかが読めない（数えない）");
      } catch (e) { lines.push(`- 宙に浮いたスイッチ（#1608 ①）: 落ちた（${String(e instanceof Error ? e.message : e).slice(0, 80)}）`); }
      // 2026-12-31 統括役（台帳 #1608 の部品の2つ目・#1603・竹内さん 12/26 0時「手つけてないこと多い・忘れてる」・KB 5b0ed51c・d746ec63）: 宙に浮いた物差し
      //   （quality_daily に書かれるのに、書き手の外のコードが読まず、開いた台帳の行にも名前が出ない族）。読むだけ・LLM 0（scripts/lib/metric-orphans.ts）。
      //   数は core:metric_floating（流れの点検 metric_floating が毎朝見る）・n＝直近7日に書かれた族の数
      try {
        const mo = await (await import("./lib/metric-orphans-run")).metricOrphansNow(sb as never);
        if (mo) {
          lines.push(...(await import("./lib/metric-orphans")).metricOrphanLines(mo, 10));
          coreRows.push({ metric: "core:metric_floating", value: mo.floating.length, n: mo.written });
          if (mo.floating.length) coreFix.push(`宙に浮いた物差し ${mo.floating.length}族（新しい順の先頭 ${mo.floating[0].family}）→ 統括役が読む所か柱の子の行につなぐ・要らなければ書くのを止める（#1608）`);
        } else lines.push("- 宙に浮いた物差し（#1608 の2つ目）: quality_daily・台帳・コードのどれかが読めない（数えない）");
      } catch (e) { lines.push(`- 宙に浮いた物差し（#1608 の2つ目）: 落ちた（${String(e instanceof Error ? e.message : e).slice(0, 80)}）`); }
      // 2027-01-01 統括役（台帳 #2234・#2233 S0・竹内さん 01/01 19〜20時台「土台作っていって強化していくように仕組みとしてちゃんとこだわって細部まで」
      //   「第2の竹内とも協力して」「質を高くすることめがけて」・KB 2fc83c3a・09fb006e・77a90990）: 放置の地図。待ち行列の正本の名簿（scripts/lib/backlog-queues.ts）の
      //   行列ごとに 止まり・開いた・7日の入った／反映／やめた を数え（読むだけ・LLM 0・scripts/lib/backlog-map-run.ts）、quality_daily backlog:<行列> に書く（流れの点検 backlog_map が毎朝見る）
      try {
        const bm = await (await import("./lib/backlog-map-run")).backlogMapNow(sb as never, { nowMs: now, root: process.cwd() });
        const bq = await import("./lib/backlog-queues");
        lines.push(...bq.backlogMapLines(bq.BACKLOG_QUEUES, bm.snaps));
        if (bm.failed.length) lines.push(`- 放置の地図: 読めなかった行列 ${bm.failed.join("・")}（地図では「数が無い」の赤）`);
        backlogRows.push(...bq.backlogQualityRows(bm.snaps, jstDay(now)));
        const growing = bm.snaps.filter((x) => x.created != null && x.reflected != null && x.dropped != null && x.created > x.reflected + x.dropped && (x.overRun ?? 0) >= bq.BACKLOG_OVERRUN_RED);
        if (growing.length) coreFix.push(`放置が溜まる行列 ${growing.length}（${growing.map((x) => x.id).join("・")}）→ 第2の竹内の見立て（#2235）で閉じる順を決める（#2234）`);
      } catch (e) { lines.push(`- 放置の地図（#2234）: 落ちた（${String(e instanceof Error ? e.message : e).slice(0, 80)}）`); }
    } else lines.push("### 芯: 決めたのに入っていない（昼は回さない・夜の回で書く）");
    // 2026-12-11 作業員D（統括役の頼み・静かな網）: 段の表（rollout_overrides）にあるのに、コードが env だけで読む・空の表で読む＝表の段が本番に届かない名前。
    //   12/11 朝の台帳 on・本番 off の照らしで6本（表は all・本番は off）。読むのは表の名前と段・コード（app/lib・app/api）だけ（軽い）
    {
      const { data: ovr } = await sb.from("rollout_overrides").select("switch_name, stage");
      const eo = overrideEnvOnly((ovr ?? []) as Array<{ switch_name: string; stage: string }>, scanStageReach(["app/lib", "app/api"]));
      const live = eo.filter((r) => !/^off$/i.test(r.stage));
      coreRows.push({ metric: "core:override_env_only", value: live.length, n: (ovr ?? []).length });
      lines.push(...overrideEnvOnlyLines(eo, 10));
      for (const r of live.slice(0, 3)) coreFix.push(`段の表が届かない: ${r.name}=${r.stage}（${r.how === "empty_table" ? "空の表" : "env だけ"}）→ 段階で読む口に直す`);
    }
    // 2026-12-07 作業員L 2代目（竹内さん 12/06「細かくしていく仕組化」・統括役の頼み）: 細かくできる葉 N・今週分けた葉 M（前の晩の audit-subdivide-leaves の json と台帳の「細分化: 」の行・LLM なし）
    {
      const sv = (() => { try { return JSON.parse(readFileSync(join(examCacheRootTm(), "subdivide-leaves.json"), "utf8")) as { day?: string; ready?: unknown[] }; } catch { return null; } })();
      const { data: sdr } = await sb.from("work_items").select("title, stage, updated_at").like("title", `${SUBDIVIDE_TITLE_HEAD}%`).limit(500);
      const doneWeek = subdivideDoneWeekOf((sdr ?? []) as Array<{ title: string | null; stage: string | null; updated_at: string | null }>);
      if (sv) {
        coreRows.push({ metric: "core:subdivide_ready", value: (sv.ready ?? []).length, n: null }, { metric: "core:subdivide_done_week", value: doneWeek, n: null });
        lines.push(`${subdivideMorningLine((sv.ready ?? []).length, doneWeek)}（${sv.day ?? "?"} の晩）`);
      } else lines.push(`${subdivideMorningLine(0, doneWeek)}（葉の数え subdivide-leaves.json がまだ無い）`);
    }
    // 芯 ② 細分化が足りない（owner-feedback-check の not_subdivided・ファイルと設計知見の札だけ）: 数は穴の項目の合計（少ないほど良い）
    const sd = (await runChecks(["not_subdivided"], 1).catch(() => []))[0];
    if (sd) {
      const items = sd.gaps.reduce((acc, g) => acc + Number((g.title.match(/(\d+)(?:行|欄)?\s*$/) ?? [])[1] ?? 0), 0); // 題の最後の数（行・欄の数）の合計
      coreRows.push({ metric: "core:subdivide", value: items, n: sd.gaps.length });
      // 2026-12-25 作業員W2（#1695 ③）: 重点の型「細分化が足りない」の数＝この項目（上位3の外でも毎朝読めて、開いた行を数で閉じられる）
      kindCounts.not_subdivided = items;
      kindDetail.not_subdivided = sd.gaps.map((g) => g.title).slice(0, 3).join("／");
      lines.push(`### 芯: 細分化が足りない（項目 ${items}・${sd.gaps.length}種）`, ...sd.gaps.filter((g) => !g.title.startsWith("連携の地図の段")).map((g) => `- ${g.title}`), `- 連携の地図で値の来る所が決まっていない行: ${sd.gaps.filter((g) => g.title.startsWith("連携の地図の段")).reduce((x, g) => x + g.detail.split(",").length, 0)}`);
      for (const g of sd.gaps.filter((g) => !g.title.startsWith("連携の地図の段"))) coreFix.push(`細分化が足りない: ${g.title} → 統括役が割り振る（決まりは持ち主の分野・欄は連携の地図の持ち主）`);
    }
    // 芯 ④ 統括の判断（check-conductor・竹内さんの番・7日）: 外れを原因の3つに分け、試験の問題の候補（作業員H）と教訓（作業員L）へ
    const cc = await checkConductor(7).catch(() => null);
    if (cc) {
      coreRows.push({ metric: "core:conductor", value: cc.score, n: cc.n });
      coreRows.push({ metric: "core:conductor_aix", value: cc.aixScore, n: cc.aixTurns }, { metric: "core:conductor_sway", value: cc.swayRate, n: cc.n });
      // 2026-11-23 統括役の決め（作業員A の照らし）: 竹内さんの番を端末の記録（messages.staff_writer）で選び直した数を、今の数（文の癖で選ぶ）と並べる（2週間並べて実物で確かめてから既定の切り替えを竹内さんに聞く）。
      //   欄は作業員A が checkConductor に足す（scoreDevice・nDevice・aixScoreDevice・aixTurnsDevice）。まだ無い版では出さない
      const dv = cc as unknown as { scoreDevice?: number | null; nDevice?: number | null; aixScoreDevice?: number | null; aixTurnsDevice?: number | null };
      if (dv.nDevice != null || dv.aixTurnsDevice != null) {
        coreRows.push({ metric: "core:conductor_device", value: dv.scoreDevice ?? null, n: dv.nDevice ?? null }, { metric: "core:conductor_aix_device", value: dv.aixScoreDevice ?? null, n: dv.aixTurnsDevice ?? null });
        lines.push(`- 端末の記録で竹内さんの番を選んだ時: 道の一致 ${dv.scoreDevice ?? "—"}%（${dv.nDevice ?? "—"}番）・AIX の番 ${dv.aixScoreDevice ?? "—"}%（${dv.aixTurnsDevice ?? "—"}番）｜今の数（文の癖）: ${cc.score ?? "—"}%（${cc.n}番）・AIX ${cc.aixScore ?? "—"}%（${cc.aixTurns}番）（作業員A・2週間並べる）`);
      }
      lines.push(`### 芯: 統括の判断（竹内さんの番 7日 ${cc.n}・送る直前の判断で道の一致 ${cc.score ?? "—"}%・AIX の番 ${cc.aixTurns} で ${cc.aixScore ?? "—"}%・揺れ ${cc.swayRate ?? "—"}%）`, `- 外れの種類: ${JSON.stringify(cc.byType)}`, `- 原因: ${Object.entries(cc.byCause).map(([k, n]) => `${CAUSE_JA[k as Cause]} ${n}`).join("・") || "なし"}`, ...Object.entries(cc.ids).map(([k, xs]) => `- 試験の問題の候補（${k}）: 見張りの番 ${xs.slice(0, 8).join(",")}`));
      const top = Object.entries(cc.byCause).sort((x, y) => y[1] - x[1])[0];
      // 2026-11-22 作業員N2（統括役・#433 の D）: 統括の学び（conductor_lessons の今の行の数）と、それを読んだ番（7日の brain_decision_logs で digest に ls がある番）。今は 0 行＝0 を書く（回っていると分かるように）
      const lc = await sb.from("conductor_lessons").select("id", { count: "exact", head: true }).eq("is_current", true);
      const lr = await sb.from("brain_decision_logs").select("id", { count: "exact", head: true }).gte("created_at", new Date(now - 7 * 86_400_000).toISOString()).not("digest->ls", "is", null);
      const lrAll = await sb.from("brain_decision_logs").select("id", { count: "exact", head: true }).gte("created_at", new Date(now - 7 * 86_400_000).toISOString());
      if (!lc.error) coreRows.push({ metric: "core:conductor_lessons", value: lc.count ?? 0, n: lc.count ?? 0 });
      if (!lr.error) coreRows.push({ metric: "core:lessons_read", value: lr.count ?? 0, n: lrAll.count ?? null });
      lines.push(`- 統括の学び: conductor_lessons の今の行 ${lc.error ? "読めない" : lc.count ?? 0}・読んだ番（7日・digest の ls）${lr.error ? "読めない" : `${lr.count ?? 0}/${lrAll.count ?? "—"}`}（#433）`);
      if (top) coreFix.push(`統括の判断: 外れの原因で一番多いのは「${CAUSE_JA[top[0] as Cause]}」${top[1]}番 → 問題の候補を作業員H（brain-exam-add）・教訓を作業員L（conductor_lessons）へ`);
    }
    // 2026-12-07 作業員D（竹内さんの決定 12/07 その2「仕組みそのものを強化する仕組み」P1）: 芯「仕組みの点検」（流れ・無駄・質・毎朝の「仕組み:」の行・週の前後の比べ）。
    //   書くのは --write の時だけ（台帳の行は1日1件ずつ・同じ鍵の開いた行があれば足さない）。止める SELF_IMPROVE_SYSTEM_CHECK=off
    // 2026-12-07 作業員D（竹内さんの決定 12/07・KB b250ded1「改善の循環はブレインと連携させる」P1）: on にした直しの「ブレインへの届き」3段（持つ・使う・反映）。
    //   7日で印が0回の直しは台帳に「連携: 届いていない」（--write・JST 22〜9時だけ・二重防止）。割合は仕組みの点検の質へ・行は #610 の突き合わせへ。止める BRAIN_REACH_CHECK=off
    let reachOut: { lines: string[]; reachPct: number | null; closed: number; reached: number; noMark?: number } | null = null;
    if ((process.env.BRAIN_REACH_CHECK ?? "on").toLowerCase() !== "off") {
      try {
        const [{ brainReach }, { MARK_EXEMPT }] = await Promise.all([import("./lib/brain-reach"), import("./audit-switch-marks")]);
        reachOut = await brainReach(sb as never, { now, write: flag("write"), exempt: MARK_EXEMPT });
      } catch (e) { reachOut = { lines: [`- ブレインへの届き: 止まった（${String(e instanceof Error ? e.message : e).slice(0, 80)}）`], reachPct: null, closed: 0, reached: 0 }; }
    }
    if ((process.env.SELF_IMPROVE_SYSTEM_CHECK ?? "on").toLowerCase() !== "off") {
      try {
        const { systemCheck } = await import("./lib/system-check");
        const sc = await systemCheck(sb as never, { now, write: flag("write"), day: jstDay(now), reach: reachOut });
        lines.push(...sc.lines); coreFix.push(...sc.fix);
      } catch (e) { lines.push(`### 芯: 仕組みの点検（止まった: ${String(e instanceof Error ? e.message : e).slice(0, 100)}）`); }
    }
    // 芯 ⑤ 数ごとの地図と見込みの突き合わせ（2026-11-23 作業員P・台帳 #610・竹内さん「この予測と今の部分と次の部分を把握するように連携するように」）:
    //   木（数 → AIX の種類 → 場面 → 外れの型 → 原因）は夜に1日1回だけ作る（60日の重い読み）・昼は前の木を読む。葉の順位＝次の一手・穴・子の合計の食い違い・見込みの外れを要確認へ。
    //   止める: SELF_IMPROVE_MAP=off
    if ((process.env.SELF_IMPROVE_MAP ?? "on").toLowerCase() !== "off") {
      // 2026-12-07 作業員D（竹内さんの決定 12/07・統括役の決め②）: 突き合わせの前に、見込みの無い on の直しへ見込みを自動で付ける（--write・JST 9〜22時は書かない・止める AUTO_FORECAST=off）
      let afLines: string[] = [];
      if ((process.env.AUTO_FORECAST ?? "on").toLowerCase() !== "off") {
        try {
          const [{ applyAutoForecasts }, { MARK_EXEMPT }, { writerMarkTable }, { forecastWatchTurnsOn }] = await Promise.all([import("./lib/auto-forecast"), import("./audit-switch-marks"), import("./lib/exam-snapshot-need"), import("./lib/forecast-watch-turns")]);
          // 2026-12-24 作業員W1（#1591・統括役の決め 3）: FORECAST_WATCH_TURNS（既定 all）が on なら、これからの自動の見込みは見張りの番（watch:match_7d）
          afLines = (await applyAutoForecasts(sb as never, { write: flag("write"), now, exempt: MARK_EXEMPT, writer: writerMarkTable(), watchTurns: await forecastWatchTurnsOn().catch(() => false) })).lines;
        } catch (e) { afLines = [`- 見込みの自動: 止まった（${String(e instanceof Error ? e.message : e).slice(0, 80)}）`]; }
      }
      const mp = await mapDaily(sb, { now, write: flag("write"), night: isNightJst(now) }).catch((e) => { lines.push(`### 芯: 数ごとの地図（止まった: ${e instanceof Error ? e.message.slice(0, 120) : e}）`); return null; });
      if (mp) {
        lines.push("### 芯: 数ごとの地図と見込みの突き合わせ（#610）", ...afLines, ...mp.lines, ...(reachOut?.lines ?? []));
        coreFix.push(...mp.fix.slice(0, 8));
        mapQd.push(...mp.qd);
        // 2026-12-31 統括役（台帳 #2162・柱9）: 地図の穴の行を作った点検が自分で閉じてから足す（足すだけで閉じる手が無く、12/31 の朝に開いた34本のうち14本が今朝の点検なら作らない行のまま残っていた）。
        //   決まりは weak-leaf-ledger.mapHoleLedgerClose（純関数・作る側と同じ線＝mapDaily の holeTrees）。todo の行だけ・前の next_step は消さずに上に1行
        //   （done は「点検で線の下に戻った（」＝4点の門 #1601 の点検が自分で閉じた印・dropped は「閉じた理由:」）。止める MAP_HOLE_LEDGER_CLOSE=off
        if (flag("write") && mapHoleCloseOn()) {
          try {
            const { data: openMh } = await sb.from("work_items").select("id, title, stage, origin, created_at, forecast_leaf, next_step").eq("origin", "found_gap").like("title", `${HOLE_TITLE_HEAD}%`).not("stage", "in", "(done,dropped)").order("id").limit(500); // 開いた地図の穴は 12/31 に 34本（1,000行の静かな切れの外・limit-guard）
            const mhRows = (openMh ?? []) as Array<HoleOpenRow & { next_step: string | null }>;
            const at = new Date(), stamp = new Date(at.getTime() + 9 * 3_600_000).toISOString().slice(5, 16).replace("-", "/").replace("T", " ");
            let closedMh = 0;
            for (const c of mapHoleLedgerClose(mhRows, mp.holeTrees, at.getTime())) {
              const prev = mhRows.find((r) => r.id === c.id)?.next_step ?? "";
              const { data: up, error: ce } = await sb.from("work_items").update({ stage: c.stage, done_at: at.toISOString(), progress_at: at.toISOString(), next_step: `${c.stage === "done" ? `点検で線の下に戻った（${stamp}・朝の自己改善・#2162）: ${c.why}` : `[${stamp} 朝の自己改善] 閉じた理由: ${c.why}（#2162・作った点検が自分で閉じる）`}\n${prev}`.slice(0, 4000) }).eq("id", c.id).eq("stage", "todo").select("id");
              if (!ce && (up ?? []).length) closedMh++;
            }
            lines.push(`- 地図の穴の行を閉じた ${closedMh}（今朝の木で葉が無い・番が少ない（判断保留）・外れが穴の線の下＝今朝の点検なら作らない行・${MAP_HOLE_CLOSE_MIN_AGE_DAYS}日以上前の todo の行だけ・#2162）`);
          } catch (e) { lines.push(`- 地図の穴の行を閉じる: 止まった（${String(e instanceof Error ? e.message : e).slice(0, 80)}）`); }
        }
        // 2026-11-23 統括役: 1回に新しく足す地図の穴は上限まで（外れの多い順・初めての夜は5行・翌晩から残り＝holesMaxNew）。題で重ねる物は先に外して数える
        const maxNew = holesMaxNew(now);
        const { data: openHoles } = await sb.from("work_items").select("title").eq("origin", "found_gap").like("title", "地図の穴:%").not("stage", "in", "(done,dropped)").limit(2000);
        const openT = new Set(((openHoles ?? []) as Array<{ title: string }>).map((x) => x.title));
        const newHoles = mp.holes.filter((h) => !openT.has(h.title)).sort((a, b) => b.misses - a.misses);
        const takeHoles = maxNew > 0 ? newHoles.slice(0, maxNew) : newHoles;
        if (takeHoles.length < newHoles.length) lines.push(`- 地図の穴: 新しい穴 ${newHoles.length}のうち今回は外れの多い ${takeHoles.length}行だけ台帳へ（残りは次の回・MAP_HOLES_MAX_NEW）`);
        ledger.push(...takeHoles.map(({ misses: _m, ...h }) => ({ ...h, owner: currentOwnerOf(h.owner) })));
        // 2026-12-07 作業員L 2代目（竹内さんの決定 12/07 KB「改善の循環を仕組みとして強化し速くする」P1・統括役の決め ③）: 外れ5以上で開いた行の無い弱い葉に「弱い葉: <鍵>」の行（持ち主は受け持ち表・forecast_leaf 付き）。
        //   開いた行＝地図の穴・弱い葉の題の鍵か forecast_leaf が葉かその上を指す作業（今回足す地図の穴も数える）。止める: MAP_WEAK_LEAF_LEDGER=off
        if ((process.env.MAP_WEAK_LEAF_LEDGER ?? "on").toLowerCase() !== "off" && mp.weakLeaves.length) {
          const cols = "id,title,stage,forecast_leaf,forecast_metric";
          const { data: openL } = await sb.from("work_items").select(cols).not("stage", "in", "(done,dropped)").not("forecast_leaf", "is", null).limit(3000);
          const { data: openH } = await sb.from("work_items").select(cols).eq("origin", "found_gap").not("stage", "in", "(done,dropped)").like("title", `${HOLE_TITLE_HEAD}%`).limit(2000);
          const { data: openWk } = await sb.from("work_items").select(cols).eq("origin", "found_gap").not("stage", "in", "(done,dropped)").like("title", `${WEAK_LEAF_TITLE_HEAD}%`).limit(2000);
          const openW = [...(openL ?? []), ...(openH ?? []), ...(openWk ?? [])];
          const openRows = [...(openW as unknown as OpenItem[]), ...newHoles.map((h) => ({ id: -1, title: h.title, forecast_leaf: h.leaf ?? null })) /* 上限で次の回に回した穴も数える＝弱い葉と二重にしない */];
          const cands = [...new Map(mp.weakLeaves.map((w) => [w.key, w])).values()];
          const add = weakLeafRowsOf(cands, openRows);
          const covered = cands.filter((c) => c.misses >= WEAK_LEAF_MIN_MISSES && leafCoveredByOpen(c.key, openRows)).length;
          lines.push(weakLeafMorningLine(add, covered));
          ledger.push(...add.map((r) => ({ title: r.title, owner: currentOwnerOf(r.owner), next: r.next, leaf: r.leaf, area: "土台" })));
        }
      }
      // 2026-11-23 統括役の決め: 試験の学び（conductor_lessons）に地図の葉の印（leaf_keys）を毎晩付ける＝「統括に届いているか」の学びの道（LLM なし・止める EXAM_LEAF_LESSONS=off）
      if (flag("write") && (process.env.EXAM_LEAF_LESSONS ?? "on").toLowerCase() !== "off") {
        try { const o = runTsx(["scripts/exam-leaf.ts", "--lessons", "--write"], 180_000); lines.push(`- 学びの葉の印: ${o.trim().split("\n").pop() ?? ""}`); }
        catch (e) { lines.push(`- 学びの葉の印: 止まった（${e instanceof Error ? e.message.slice(0, 80) : e}）`); }
      }
      // 2026-11-23 作業員N2（竹内さんの決定 KB 0f38f47f）: 週に1回（JST の月曜の回）、開いている地図の穴の行のうち統括に届いていない物を統括役に出す（読むだけ・軽い読み）
      if (isHoleReachDay(now)) {
        const sel = async (cols: string): Promise<{ data: unknown[] | null; error: { message: string } | null }> => (await sb.from("work_items").select(cols).eq("origin", "found_gap").like("title", "地図の穴:%").not("stage", "in", "(done,dropped)").limit(500)) as unknown as { data: unknown[] | null; error: { message: string } | null };
        let hq = await sel("id,title,owner,stage,next_step,conductor_reach");
        if (hq.error && /conductor_reach/.test(hq.error.message)) hq = await sel("id,title,owner,stage,next_step");
        const nr = holesNotReached((hq.data ?? []) as unknown as HoleRow[]);
        lines.push(`### 芯: 地図の穴で統括に届いていない物（週1回・${nr.length}行）`, ...nr.slice(0, 20).map((r) => `- #${r.id} ${r.title.replace(/^地図の穴: /, "")}（${r.owner ?? "統括役"}・${r.reach}）`));
        if (nr.length) coreFix.push(`地図の穴で統括に届いていない ${nr.length}行（${nr.slice(0, 5).map((r) => `#${r.id}`).join("・")}）→ 統括役が持ち主と統括の学び（conductor_lessons の leaf_keys）を決める`);
      }
    }
  }

  // 2026-12-25 作業員W2（台帳 #1695 ③・#797・統括役 12/25 4時「毎朝 self-improve の重みの上位3型を『細分化:』『連携:』の行に（持ち主は持ち場・完了は『その型の数が線の下』・
  //   戻れば自動で閉じる）。作業員の1日の仕事に上位の型を1本」）: 重点の型の台帳（scripts/lib/pointer-kind-ledger.ts・LLM なし・読むのは題に「重点の型「」のある台帳の行だけ）。
  //   全部の回だけ（--only の回はしない）・台帳に書くのは --write の時だけ。止める POINTER_KIND_LEDGER=off
  let kindQd: Array<{ day: string; metric: string; scope: string; value: number | null; n: number | null; detail: Record<string, unknown> }> = [];
  let kindTopNote = "";
  if (doChecks && doCore && (process.env.POINTER_KIND_LEDGER ?? "").trim().toLowerCase() !== "off") {
    try {
      const pk = await import("./lib/pointer-kind-ledger");
      const { data: kl, error: ke } = await sb.from("work_items").select("id,title,stage,owner").like("title", "%重点の型「%").order("id").limit(500);
      if (ke) throw new Error(ke.message);
      const plan = pk.planKindLedger({ focus: focus.kinds, counts: kindCounts, details: kindDetail, ledger: (kl ?? []) as Array<{ id: number; title: string; stage: string; owner: string | null }> });
      const res = flag("write") ? await pk.writeKindLedger(sb as never, plan, now) : null;
      lines.push(...pk.kindLedgerLines(plan, res));
      kindQd = pk.kindCountRows(plan, kindCounts, jstDay(now));
      const f0 = plan.focus[0];
      const id0 = f0 ? (f0.action === "create" ? res?.created.find((x) => x.kind === f0.kind)?.id ?? null : f0.rowId) : null;
      if (f0 && id0 != null) kindTopNote = `・台帳 #${id0}（${f0.owner}）`;
    } catch (e) { lines.push(`### 芯: 重点の型の台帳（止まった: ${String(e instanceof Error ? e.message : e).slice(0, 80)}）`); }
  }
  // 2026-12-25 作業員W2（台帳 #797・竹内さん 11/26「ほかのも連携したらより質上がる部分を連携させていく」）: 連携の地図（ブレイン・#1473）の上位3の線を台帳の行に結び、
  //   印のある行の線の効き（届いた／切れたまま／閉じたのに切れたまま）を次の朝に数える（scripts/lib/link-map-ledger.ts・LLM 0・読むのは晩の brain-link-map.json と台帳の題と印の行だけ）。
  //   全部の回だけ・台帳に書くのは --write の時だけ。止める LINK_MAP_LEDGER=off
  if (doChecks && doCore && (process.env.LINK_MAP_LEDGER ?? "").trim().toLowerCase() !== "off") {
    try {
      const lm = await import("./lib/link-map-ledger");
      const mj = (() => { try { return JSON.parse(readFileSync(join(examCacheRootTm(), "brain-link-map.json"), "utf8")) as import("./lib/link-map-ledger").MapFile; } catch { return null; } })();
      const use = lm.mapFileUsable(mj, now);
      if (!use.ok) lines.push(`### 芯: 連携の地図の上位の台帳（#797・${use.why}・台帳に触れない）`);
      else {
        const { data: openL, error: oe } = await fetchAllRowsResult<import("./lib/link-map-ledger").LedgerLite>((a, b) => sb.from("work_items").select("id,title,stage,owner,switch_name").not("stage", "in", "(done,dropped)").order("id").range(a, b), { label: "link-map open" });
        if (oe) throw new Error(oe.message);
        const { data: tagged, error: te } = await sb.from("work_items").select("id,title,stage,owner,switch_name,next_step").like("next_step", `%${lm.NOTE_TAG} %`).order("id").limit(500);
        if (te) throw new Error(te.message);
        const byId = new Map<number, import("./lib/link-map-ledger").LedgerLite>();
        for (const r of [...(openL ?? []), ...((tagged ?? []) as import("./lib/link-map-ledger").LedgerLite[])]) byId.set(r.id, { ...byId.get(r.id), ...r });
        const plan = lm.planLinkMapLedger({ map: mj!, rows: [...byId.values()], ownerOf: (o) => currentOwnerOf(o) });
        const res = flag("write") ? await lm.writeLinkMapLedger(sb as never, plan, now) : null;
        lines.push(...lm.linkMapLedgerLines(plan, res, mj!.at ?? null));
        coreRows.push(...lm.linkMapCoreRows(plan, res));
      }
    } catch (e) { lines.push(`### 芯: 連携の地図の上位の台帳（止まった: ${String(e instanceof Error ? e.message : e).slice(0, 80)}）`); }
  }

  // 2 外れ: 伸びしろの3つ（竹内さん 11/21「伸びしろの部分は自己改善で改善されるようになっているのか」）
  const { data: qd2 } = await sb.from("quality_daily").select("day,metric,scope,value").in("day", [prevDay, prevWeek]).like("metric", "growth:%").limit(500);
  const prev2 = (metric: string, d: string) => ((qd2 ?? []) as Array<{ day: string; metric: string; value: number | null }>).find((r) => r.day === d && r.metric === metric)?.value ?? null;
  const growthRows: Array<{ metric: string; value: number | null; n: number | null; key: "first_move" | "aix_edit" | "writer_link"; higherIsBetter: boolean; label: string }> = [];
  // 2026-11-21: 番が0の日も n=0・値なしで書く（回っていると分かるように・check-stale）
  for (const [g, c] of Object.entries(mMain.byGroup)) growthRows.push({ metric: `growth:first_move:${g}`, value: c.rate, n: c.n, key: "first_move", higherIsBetter: true, label: `AIX の最初の一手の一致（${g}・竹内さんの番）` });
  const ed = doMetrics ? await aixEditOfDay(sb, mMain.s0, mMain.e0) : { byType: {} as Record<string, { n: number; edited: number; withAi: number }>, features: {} as Record<string, number> };
  for (const [g, c] of Object.entries(ed.byType)) growthRows.push({ metric: `growth:aix_edit:${g}`, value: c.n ? Math.round((c.edited / c.n) * 1000) / 10 : null, n: c.n, key: "aix_edit", higherIsBetter: false, label: `AIX の文を竹内さんが直した割合（${g}・AI の元の文あり ${c.withAi}）` });
  const wl = doMetrics ? writerLinkageNow() : null;
  if (wl) {
    growthRows.push({ metric: "growth:writer_link:brief_used", value: wl.briefRate, n: wl.n, key: "writer_link", higherIsBetter: true, label: "統括の指示書の欄が下書きに入った割合（直近24時間）" });
    growthRows.push({ metric: "growth:writer_link:delivered", value: wl.deliverRate, n: wl.n, key: "writer_link", higherIsBetter: true, label: "決めた事の欄が書き手の注記に届いた割合（直近24時間）" });
    if (wl.notBuilt?.length) lines.push(`- 書き手への届きで作っていない欄（配線が無い・スイッチ off＝数えない）: ${wl.notBuilt.join("・")}（作業員L・台帳 #466）`);
    growthRows.push({ metric: "growth:writer_link:in_draft", value: wl.inDraftRate, n: wl.n, key: "writer_link", higherIsBetter: true, label: `決めた事の欄が下書きに入った割合（直近24時間・AIX の2通目に配線のある欄 ${wl.aix2Wired}）` });
  }
  const ptrs = await pointersOfItems(sb, [469, 466]).catch(() => ({} as Record<number, number[]>));
  const growthFix: string[] = [];
  if (doMetrics) lines.push("### 伸びしろ（毎朝追う・下がった／上がらない日は直しの候補へ）");
  for (const r of growthRows) {
    // 2026-11-26 作業員L（#466）: 書き手への届きは番が少ない（1日 5〜8番）ので、⚠ は 10番以上の日だけ
    const d = needsFix(r.value, prev2(r.metric, prevDay), prev2(r.metric, prevWeek), r.n, r.key === "writer_link" ? 10 : 3, r.higherIsBetter);
    lines.push(`- ${r.label}: ${r.value ?? "—"}%（${r.n ?? "—"}番）｜前の日 ${prev2(r.metric, prevDay) ?? "—"}・前の週 ${prev2(r.metric, prevWeek) ?? "—"}${d ? (d === "down" ? "｜⚠ 下がった" : "｜上がっていない") : ""}`);
    if (d) { const o = GROWTH_OWNERS[r.key]; growthFix.push(`${r.label} が${d === "down" ? "前の日より下がった" : "前の週から上がっていない"}（${r.value}%）→ ${o.owner}・台帳 #${o.item}・指摘 ${(ptrs[o.item] ?? []).map((x) => "P" + x).join(" ") || "（つないだ指摘なし）"}`); }
  }
  if (only === "core" && coreFix.length) lines.push("### 直しの候補（芯）", ...coreFix.map((x) => `- ${x}`));
  // ピックアップで送る物件の「物件の理解」の欄（作業員K2 の頼み・台帳 #469・送った行のうち埋まっている割合と、元はあるのに空の数）
  const pu = doMetrics ? pickupUnderstandingNow((x) => existsSyncPU(x) || inOriginMain(x)) : null;
  const puRows: Array<{ metric: string; value: number | null; n: number | null }> = [];
  if (pu) {
    const low: string[] = [];
    for (const [k, f] of Object.entries(pu.fields)) {
      const tot = f.filled + f.gap + f.none;
      const rate = tot ? Math.round((f.filled / tot) * 1000) / 10 : null;
      puRows.push({ metric: `growth:pickup_field:${k}`, value: rate, n: tot }, { metric: `growth:pickup_field_gap:${k}`, value: f.gap, n: tot });
      if (rate != null && rate < 90) low.push(`${k} ${rate}%（元はあるのに空 ${f.gap}）`);
    }
    lines.push(`- ピックアップの物件の理解（前の日・送った ${pu.n}行）: 90% に届かない欄 ${low.join("・") || "なし"}`);
    if (low.length) growthFix.push(`ピックアップの物件の理解の欄が低い: ${low.slice(0, 3).join("・")} → 作業員K2・台帳 #469`);
  }
  // 返信と AIX の組（作業員M の頼み・台帳 #405・#32 の物差し・竹内さん本人の番は少ないので14日の窓）
  // 2026-11-23 作業員A（台帳 #624・統括役の決め）: 本当の一致（combo_net）の印の元: 試験の問題（竹内さんの決定で正解を改めた番）と、P の地図の割れ・少数側の印（夜の地図が書いた時だけ・無ければ空）
  const netOpts = (() => {
    const read = (p: string) => { try { return existsSyncPU(p) ? JSON.parse(readFileSync(p, "utf8")) : null; } catch { return null; } };
    const spec = read("scripts/brain-exam/spec.json");
    const sides = read(process.env.COMBO_NET_SIDES_FILE ?? "scripts/.replay-out/aix-turn-sides.json");
    return { spec: Array.isArray(spec) ? spec : [], sides: Array.isArray(sides) ? sides : [] };
  })();
  const cd = doMetrics ? await comboDaily(sb, day, 14, netOpts).catch(() => null) : null;
  if (cd) {
    growthRows.push({ metric: "growth:combo:組の一致", value: cd.sameRate, n: cd.n, key: "first_move", higherIsBetter: true, label: `返信と AIX の組の一致（竹内さん本人の番・14日）` });
    const dc = needsFix(cd.sameRate, prev2("growth:combo:組の一致", prevDay), prev2("growth:combo:組の一致", prevWeek), cd.n, 3, true);
    lines.push(`- 返信と AIX の組の一致（竹内さん本人の番・14日）: ${cd.sameRate ?? "—"}%（${cd.n}番）${dc ? (dc === "down" ? "｜⚠ 下がった" : "｜上がっていない") : ""}`);
    // 2026-11-23 作業員A（#624）: 本当の一致（combo_net・今の数は変えずに並べる・竹内さんに出す数は2週間並べてから切り替えを聞く）
    if (cd.net) {
      const x = cd.net;
      // 2026-11-24 作業員A（統括役の頼み）: 今の組の一致と本当の一致を並べた1行・本当の外れの分け（並び・組の形・数え方の誤り）
      lines.push(`  - 組の一致 ${cd.sameRate ?? "—"}%（今の数え方・${cd.n}番）｜本当の一致 ${x.rate ?? "—"}%（${x.n}番）｜本当の外れ ${x.real.length}: 並び ${x.realKinds?.order ?? 0}・組の形 ${x.realKinds?.shape ?? 0}・数え方の誤り ${x.realKinds?.counting ?? 0}`);
      for (const k of ["order", "shape", "counting"] as const) growthRows.push({ metric: `growth:combo:本当の外れ:${k}`, value: x.realKinds?.[k] ?? 0, n: x.n, key: "first_move", higherIsBetter: false, label: `返信と AIX の組の本当の外れ（${k}）` });
      growthRows.push({ metric: "growth:combo:本当の一致", value: x.rate, n: x.n, key: "first_move", higherIsBetter: true, label: "返信と AIX の組の本当の一致（端末で竹内さん本人・2段の一致を一致に・決定／割れ／少数側／時刻で送る物を外す・14日）" });
      lines.push(`  - 本当の一致（combo_net）: ${x.rate ?? "—"}%（${x.same}/${x.n}・2段の一致 ${x.twoStageFirst}・外した 端末でない ${x.excluded.writer}／決定 ${x.excluded.decided}／割れ ${x.excluded.split}／少数側 ${x.excluded.minority}／時刻 ${x.excluded.timed}・本当の外れ ${x.real.length}${x.real.length ? `（${x.real.slice(0, 5).map((r) => r.conv).join("・")}）` : ""}）`);
    }
    if (dc) growthFix.push(`返信と AIX の組の一致が${dc === "down" ? "前の日より下がった" : "前の週から上がっていない"}（${cd.sameRate}%）→ 作業員A・台帳 #405・#32・#624`);
    lines.push(`- 組の外れ（14日・竹内さん本人の番 ${cd.n}）: AIX→返信の外れ ${cd.aixToReply}（${Object.entries(cd.aixToReplyByKind).map(([k, n]) => `${k} ${n}`).join("・") || "—"}）・返信→AIX の外れ ${cd.replyToAix}・2つ目の AIX の取りこぼし ${cd.secondAixMiss}｜会話 ${cd.examples.comboMiss.join(",") || "—"}`);
    lines.push(`- 要件の帳面（14日・竹内さん本人の番・記録なしを除く ${cd.ask.n}）: 合う ${cd.ask.合う率 ?? "—"}%・取りこぼし ${cd.ask.取りこぼし}・重ね ${cd.ask.重ね}・取り違え ${cd.ask.取り違え}・種類違い ${cd.ask.種類違い}｜外れの会話 ${cd.ask.misses.slice(0, 8).map((x) => `${x.conv}（${x.cls}）`).join(",") || "—"}（作業員M・台帳 #520）`);
  }
  // 2026-12-24 作業員W1（#1600・統括役の決め 12/24 17時台「物差し2本は2本とも・reply_match の所・朝の報告の 2. 外れ に1行・おすすめあり／なしを分ける」・PDCA の C＝確かめ KB d746ec63）:
  //   ① owner_model:question_hit＝問いの予想（ai_verdict）の当たり ② owner_model:takeuchi_turn＝竹内さん本人の番の一手（組の本当の一致）・文（見張りの判定）・両方。どれも14日の窓・SE 付き。
  //   読むのは問い（28日で数十行）と竹内さんの番の判定（14日で数十番）と前の窓の1行だけ・LLM なし（scripts/lib/owner-model-metrics.ts）。止める SELF_IMPROVE_OWNER_MODEL=off
  let ownerModelQd: Array<{ day: string; metric: string; scope: string; value: number | null; n: number; detail: Record<string, unknown> }> = [];
  if (doMetrics && (process.env.SELF_IMPROVE_OWNER_MODEL ?? "").trim().toLowerCase() !== "off") {
    try {
      const om = await import("./lib/owner-model-metrics");
      const w = om.ownerModelWindow(day), wp = { fromMs: w.fromMs - om.OWNER_MODEL_WINDOW_DAYS * 86_400_000, toMs: w.fromMs };
      const qs = await om.readOwnerQuestions(sb as never, wp.fromMs, w.toMs);
      const q = om.questionHitMetric(qs, w.fromMs, w.toMs), qPrev = om.questionHitMetric(qs, wp.fromMs, wp.toMs);
      const turn = cd?.net?.judged ? om.takeuchiTurnMetric(cd.net.judged, await om.readTakeuchiTurnTexts(sb as never, w.fromMs, w.toMs)) : null;
      // 前の14日の両方は、14日前の主の日（無ければその前の3日のうち新しい日）に書いた行（書き始めの2週間は無い＝—）
      const prevDayMs = Date.parse(dayStart) - om.OWNER_MODEL_WINDOW_DAYS * 86_400_000;
      const { data: tp } = await sb.from("quality_daily").select("value, n, detail").eq("metric", "owner_model:takeuchi_turn").eq("scope", "takeuchi")
        .lte("day", jstDay(prevDayMs)).gte("day", jstDay(prevDayMs - 3 * 86_400_000)).order("day", { ascending: false }).limit(1);
      const turnPrev = om.bothFromRow(((tp ?? []) as Array<{ value: number | string | null; n: number | null; detail: unknown }>)[0]);
      lines.splice(ownerModelAt, 0, om.ownerModelLine({ q, qPrev, turn, turnPrev }));
      ownerModelQd = om.ownerModelRows(day, q, turn);
    } catch (e) { lines.splice(ownerModelAt, 0, `- 竹内さんの考えの当たり（C 確かめ・14日）: 読めない（${String(e instanceof Error ? e.message : e).slice(0, 80)}）`); }
  }
  // 物件オススメが売上サポ（AIX ツール）を通っているか（作業員K2 の audit-appeal-vs-codes・台帳 #479・竹内さん 11/21「ここもちゃんと自己改善のところにいれる」・前の1日・書き手 all）
  const av = doMetrics ? appealViaToolNow(1, (x) => existsSyncPU(x)) : null;
  const avRows: Array<{ metric: string; value: number | null; n: number | null }> = [];
  if (av) {
    avRows.push({ metric: "growth:pickup_via_tool", value: av.rate, n: av.n }, ...Object.entries(av.textOnly).map(([k, v]) => ({ metric: `growth:appeal_text_only:${k}`, value: v, n: av.n })));
    // 書く日は前の日（jstDay(now-1日)）＝比べる前の日はその前の日
    const { data: qv } = await sb.from("quality_daily").select("value").eq("day", jstDay(now - 2 * 86_400_000)).eq("metric", "growth:pickup_via_tool").eq("scope", "all").limit(1);
    const pv = ((qv ?? []) as Array<{ value: number | null }>)[0]?.value ?? null;
    const notUp = av.rate != null && av.n > 0 && av.rate < 100 && pv != null && av.rate <= pv;
    lines.push(`- 物件オススメが売上サポを通った割合（前の1日・書き手 all）: ${av.rate ?? "—"}%（${av.matched}/${av.n}）｜前の日 ${pv ?? "—"}${notUp ? "｜上がっていない" : ""}｜文に書いたのに AIX の札に無い: ${Object.entries(av.textOnly).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${v}`).join("・") || "—"}`);
    if (notUp) growthFix.push(`物件オススメが売上サポ（AIX ツール）を通った割合が前の日から上がらない（${av.rate}%・前の日 ${pv}%）→ 作業員K2・台帳 #479`);
  }
  // 済みなのに見積を送っていない見積の予定・同じ会話・同じ時刻の重複（作業員K2 の audit-estimate-done-unsent・台帳 #580・#596・ESTIMATE_EVENT_GUARD の確かめ・2026-11-22 統括役の中継）
  //   書く日は前の日（avRows と同じ）。前の日より増えた日は直しの候補へ（作業員K2・台帳 #580）。on の前は 18（9会話）・15
  const ed2 = doMetrics ? estimateDoneUnsentNow((x) => existsSyncPU(x)) : null;
  if (ed2) {
    avRows.push({ metric: "growth:estimate:done_unsent", value: ed2.unsent, n: ed2.done }, { metric: "growth:estimate:dup", value: ed2.dup, n: ed2.done });
    const { data: qe } = await sb.from("quality_daily").select("metric, value").eq("day", jstDay(now - 2 * 86_400_000)).in("metric", ["growth:estimate:done_unsent", "growth:estimate:dup"]).eq("scope", "all").limit(2);
    const pe = (m: string) => ((qe ?? []) as Array<{ metric: string; value: number | null }>).find((r) => r.metric === m)?.value ?? null;
    const pu = pe("growth:estimate:done_unsent"), pd = pe("growth:estimate:dup");
    lines.push(`- 見積の予定（30日）: 済みなのに見積を送っていない ${ed2.unsent}（${ed2.unsentConvs}会話・済み ${ed2.done}）｜前の日 ${pu ?? "—"}・同じ会話・同じ時刻の重複 ${ed2.dup}｜前の日 ${pd ?? "—"}｜会話 ${ed2.convs.slice(0, 6).join(",") || "—"}`);
    if (pu != null && ed2.unsent > pu) growthFix.push(`済みなのに見積を送っていない見積の予定が前の日より増えた（${pu}→${ed2.unsent}）→ 作業員K2・台帳 #580`);
    if (pd != null && ed2.dup > pd) growthFix.push(`同じ会話・同じ時刻の見積の予定の重複が前の日より増えた（${pd}→${ed2.dup}）→ 作業員K2・台帳 #580`);
  }
  // 土台「臨機応変」の本番の数（台帳 #512・#158・2026-11-22 作業員N2）: audit-off-pattern（30日・竹内さん本人の番）を夜の回だけ流す（DB を読むので 22〜9時）
  const flexRows: Array<{ metric: string; value: number | null; n: number | null; detail?: Record<string, unknown> }> = []; // detail は #1971 の月ごとの数（無い行は今まで通り）
  const foundRows: Array<{ metric: string; value: number | null; n: number | null }> = []; // 土台の表の本番の数（scope=all・作った日）
  if (doMetrics && isNightJst(now) && existsSyncPU("scripts/audit-off-pattern.ts")) {
    const fo = join(tmpdir(), `off-pattern-${process.pid}.json`);
    try {
      runTsx(["scripts/audit-off-pattern.ts", "--days=30", `--out=${fo}`], 240_000);
      const fm = flexMetricsOf(JSON.parse(readFileSync(fo, "utf8")) as OffPatternJson);
      flexRows.push({ metric: "growth:flex:off_rate", value: fm.offRate, n: fm.turns }, { metric: "growth:flex:off_match", value: fm.offMatch, n: fm.off }, { metric: "growth:flex:normal_match", value: fm.normalMatch, n: fm.turns - fm.off });
      lines.push(`- 臨機応変（30日・竹内さん本人の番 ${fm.turns}）: 型外の番 ${fm.off}（${fm.offRate ?? "—"}%）・型外の一致 ${fm.offMatch ?? "—"}%・普段の一致 ${fm.normalMatch ?? "—"}%（台帳 #512）`);
      if (fm.offMatch != null && fm.normalMatch != null && fm.off >= 5 && fm.offMatch + 15 < fm.normalMatch) growthFix.push(`臨機応変: 型外の番の一致（${fm.offMatch}%）が普段（${fm.normalMatch}%）より15点以上低い＝決まりに無理に当てている疑い → 作業員N2・台帳 #158`);
    } catch { lines.push("- 臨機応変: audit-off-pattern が失敗（台帳 #512）"); } finally { try { rmSync(fo); } catch { /* 無し */ } }
  }
  // 土台「信頼」の本番の数（台帳 #514・#55 の B1・2026-11-22 作業員N2）: audit-promise-kept（30日）を夜の回だけ（会話ごとに読むので 22〜9時）
  if (doMetrics && isNightJst(now) && existsSyncPU("scripts/audit-promise-kept.ts")) {
    const to = join(tmpdir(), `promise-kept-${process.pid}.json`);
    try {
      runTsx(["scripts/audit-promise-kept.ts", "--days=30", `--out=${to}`], 300_000);
      const tm = trustMetricsOf(((JSON.parse(readFileSync(to, "utf8")) as { rows?: PromiseKeptRow[] }).rows ?? []));
      // 全体の数は scope=all（書き手を問わない）・竹内さん本人の数だけ scope=takeuchi（11/22 夜の確かめで全体が takeuchi に入っていたのを直した）
      foundRows.push({ metric: "growth:trust:promise_kept", value: tm.rate, n: tm.judged });
      flexRows.push({ metric: "growth:trust:promise_kept_takeuchi", value: tm.tkRate, n: tm.tkJudged });
      // 2026-11-22 作業員L の名前（台帳 #519・土台の表 n.promise の metric）: in_time ÷（in_time＋late＋overdue）＝上の promise_kept と同じ数（scope=all）
      foundRows.push({ metric: "foundation:promise:kept_in_time", value: tm.rate, n: tm.judged });
      lines.push(`- 信頼（30日・約束を期限内に果たした割合）: ${tm.rate ?? "—"}%（${tm.inTime}/${tm.judged}・期限切れ ${tm.overdue}）・竹内さん本人 ${tm.tkRate ?? "—"}%（${tm.tkJudged}）（台帳 #514）`);
    } catch { lines.push("- 信頼: audit-promise-kept が失敗（台帳 #514）"); } finally { try { rmSync(to); } catch { /* 無し */ } }
  }
  // AIX の土台の数（作業員K2・台帳 #541・#546・#537・2026-11-22 K2 の頼み・軽い読み）: 最初のピックアップの揃い・AIX の鮮度・受けの返し
  if (doMetrics) {
    const pr = existsSyncPU("scripts/audit-pickup-ready-daily.ts") ? (() => { try { return lastJsonLine<{ n?: number; ready?: number; rate?: number | null }>(runTsx(["scripts/audit-pickup-ready-daily.ts", "--days=7", "--json"], 180_000)); } catch { return null; } })() : null;
    if (pr && typeof pr.n === "number") { avRows.push({ metric: "growth:pickup_ready:最初", value: pr.rate ?? null, n: pr.n }); lines.push(`- 最初のピックアップが揃っていた割合（7日）: ${pr.rate ?? "—"}%（${pr.ready ?? 0}/${pr.n}）（作業員K2・台帳 #541）`); }
    // 2026-11-22 K2 の頼みの2本目（台帳 #541 系・軽い読み・台本が手元に無い日は飛ばす）: ピックアップを選んだ理由の結び付け・物件確認の名前の埋まり
    const jsonOf = <T,>(script: string): T | null => (existsSyncPU(script) ? (() => { try { return lastJsonLine<T>(runTsx([script, "--days=7", "--json"], 180_000)); } catch { return null; } })() : null);
    const ps = jsonOf<{ n?: number; why?: number; rate?: number | null; no_pickup_row?: number }>("scripts/audit-pickup-select-link.ts");
    if (ps && typeof ps.n === "number") { avRows.push({ metric: "growth:pickup_select:理由あり", value: ps.rate ?? null, n: ps.n }); lines.push(`- ピックアップを選んだ理由が結び付いた割合（7日）: ${ps.rate ?? "—"}%（${ps.why ?? 0}/${ps.n}・ピックアップの行が無い ${ps.no_pickup_row ?? "—"}）（作業員K2）`); }
    const cn = jsonOf<{ total?: number; empty?: number; filled_rate?: number | null }>("scripts/audit-check-name-fill.ts");
    if (cn && typeof cn.total === "number") { avRows.push({ metric: "growth:check_name:埋まり", value: cn.filled_rate ?? null, n: cn.total }); lines.push(`- 物件確認の名前の埋まり（7日）: ${cn.filled_rate ?? "—"}%（空 ${cn.empty ?? 0}/${cn.total}）（作業員K2）`); }
    // 2026-11-22 K2 の頼みの3本目: 番が来た時だけ書く記録（カウンターキッチンの画像の読み・刺さった点）が「番が来ていない0」か「来たのに書いていない0」か（on にした時刻より後の番だけ）
    const ew = jsonOf<{ ck?: { came?: number; wrote?: number }; hook?: { came?: number; wrote?: number } }>("scripts/audit-event-write-gaps.ts");
    if (ew && (ew.ck || ew.hook)) {
      avRows.push({ metric: "growth:event_write:ck_came", value: Number(ew.ck?.came ?? 0), n: null }, { metric: "growth:event_write:ck_wrote", value: Number(ew.ck?.wrote ?? 0), n: Number(ew.ck?.came ?? 0) },
        { metric: "growth:event_write:hook_came", value: Number(ew.hook?.came ?? 0), n: null }, { metric: "growth:event_write:hook_wrote", value: Number(ew.hook?.wrote ?? 0), n: Number(ew.hook?.came ?? 0) });
      lines.push(`- 番が来た時だけ書く記録（7日）: カウンターキッチン 来た ${ew.ck?.came ?? 0}・書いた ${ew.ck?.wrote ?? 0}｜刺さった点 来た ${ew.hook?.came ?? 0}・書いた ${ew.hook?.wrote ?? 0}（作業員K2）`);
      if ((ew.ck?.came ?? 0) > (ew.ck?.wrote ?? 0) || (ew.hook?.came ?? 0) > (ew.hook?.wrote ?? 0)) growthFix.push(`番が来たのに書いていない記録がある（カウンターキッチン ${ew.ck?.wrote ?? 0}/${ew.ck?.came ?? 0}・刺さった点 ${ew.hook?.wrote ?? 0}/${ew.hook?.came ?? 0}）→ 作業員K2`);
    }
    if (existsSyncPU("scripts/audit-aix-ack-and-fresh.ts")) {
      const ao = join(tmpdir(), `aix-ack-fresh-${process.pid}.json`);
      try {
        runTsx(["scripts/audit-aix-ack-and-fresh.ts", "--days=7", `--json=${ao}`], 180_000);
        const aj = JSON.parse(readFileSync(ao, "utf8")) as { ack?: { total?: number; other?: number }; fresh?: Record<string, { n: number; fresh: number }>; familyGap?: { v?: string; n?: number; gap?: number; listed?: number; gapKinds?: Record<string, number> } };
        for (const [k, v] of Object.entries(aj.fresh ?? {})) avRows.push({ metric: `growth:aix_fresh:${k}`, value: v.n ? Math.round((v.fresh / v.n) * 1000) / 10 : null, n: v.n });
        if (aj.ack) avRows.push({ metric: "growth:aix_ack:other", value: Number(aj.ack.other ?? 0), n: Number(aj.ack.total ?? 0) });
        // 2026-12-31 作業員W1（台帳 #2149）: 家の穴＝押した AIX のうち家にも名簿にも無い種類（app/lib/aix-family.ts・0 が正しい形）。穴があれば直しの候補へ
        const fg = aj.familyGap;
        if (fg) { avRows.push({ metric: "growth:aix_family_gap", value: Number(fg.gap ?? 0), n: Number(fg.n ?? 0) }); if (Number(fg.gap ?? 0) > 0) growthFix.push(`家にも名簿にも無い AIX の種類が押された（${Object.entries(fg.gapKinds ?? {}).map(([k, v]) => `${k} ${v}`).join("・")}）→ app/lib/aix-family.ts の家か名簿（訳つき）に入れる・作業員W1・台帳 #2149`); }
        lines.push(`- AIX の鮮度（7日）: ${Object.entries(aj.fresh ?? {}).map(([k, v]) => `${k} ${v.fresh}/${v.n}`).join("・") || "—"}｜受けの返しのうち代表以外 ${aj.ack?.other ?? "—"}/${aj.ack?.total ?? "—"}${fg ? `｜家の穴 ${fg.gap ?? 0}/${fg.n ?? 0}（名簿 ${fg.listed ?? 0}・家の版 ${fg.v ?? "-"}）` : ""}（作業員K2・台帳 #546・#537）`);
      } catch { lines.push("- AIX の鮮度・受けの返し: audit-aix-ack-and-fresh が失敗（作業員K2）"); } finally { try { rmSync(ao); } catch { /* 無し */ } }
    }
  }
  // 土台「時系列」の本番の数（作業員L・台帳 #518・土台の表 n.chrono の metric）: audit-timeline-coverage --json=（24時間・軽い読み）。--json の無い古い台本の日は飛ばす
  if (doMetrics && existsSyncPU("scripts/audit-timeline-coverage.ts") && readFileSync("scripts/audit-timeline-coverage.ts", "utf8").includes("foundation:chrono:timeline_reach")) {
    const tlo = join(tmpdir(), `timeline-coverage-${process.pid}.json`);
    try {
      runTsx(["scripts/audit-timeline-coverage.ts", "--hours=24", "--max=60", `--json=${tlo}`], 180_000);
      const tj = JSON.parse(readFileSync(tlo, "utf8")) as { metric?: string; value?: number | null; n?: number | null };
      if (tj.metric === "foundation:chrono:timeline_reach") {
        foundRows.push({ metric: tj.metric, value: tj.value ?? null, n: tj.n ?? null });
        lines.push(`- 時系列: 時の言葉が帳面に届いた割合（24時間）${tj.value ?? "—"}%（${tj.n ?? 0}語）（作業員L・台帳 #518）`);
      }
    } catch { lines.push("- 時系列: audit-timeline-coverage が失敗（作業員L・台帳 #518）"); } finally { try { rmSync(tlo); } catch { /* 無し */ } }
  }
  // 統括→書き手の欄ごとの数（作業員L・台帳 #466・作業員P の地図 #610 の葉・2026-11-23 統括役の頼み）: audit-writer-linkage --hours=72 --max=60 --metrics=（読むだけ・判断の60番まで）
  //   --metrics の無い古い台本（L の 60b98dfb2 が main に入る前）の日は飛ばす。既定の数（growth:writer_link:*）は変えない
  const wmRows: Array<{ metric: string; scope: string; value: number | null; n: number | null; detail?: Record<string, unknown> }> = [];
  if (doMetrics && existsSyncPU("scripts/audit-writer-linkage.ts") && readFileSync("scripts/audit-writer-linkage.ts", "utf8").includes("metricRowsOf")) {
    const wmo = join(tmpdir(), `writer-metrics-${process.pid}.json`);
    try {
      runTsx(["scripts/audit-writer-linkage.ts", "--hours=72", "--max=60", `--metrics=${wmo}`], 240_000);
      wmRows.push(...writerMetricRowsForQd(JSON.parse(readFileSync(wmo, "utf8")) as Array<{ metric: string; scope?: string; value: number | null; n: number | null; detail?: Record<string, unknown> }>));
      const low = wmRows.filter((r) => r.metric.endsWith(":in_draft") && r.value != null && r.value < 50 && (r.n ?? 0) >= 3).map((r) => `${r.metric.replace("writer_link:", "")} ${r.value}%（${r.n}）`);
      lines.push(`- 統括→書き手の欄（72時間）: ${wmRows.length}行・下書きに入ったのが半分より少ない欄 ${low.slice(0, 6).join("・") || "なし"}（作業員L・台帳 #466）`);
    } catch { lines.push("- 統括→書き手の欄: audit-writer-linkage --metrics が失敗（作業員L・台帳 #466）"); } finally { try { rmSync(wmo); } catch { /* 無し */ } }
  }
  // 時系列の帳面の届き方（作業員L・台帳 #7・作業員P の地図 #610 の葉・2026-11-23 統括役の頼み）: audit-timeline-delivery --hours=72 --max=80 --metrics=（読むだけ）
  //   writer_link:timeline:<欄>:to_brain／:to_writer。--metrics の無い古い台本（L の bea219c08 が main に入る前）の日は飛ばす。scope は draft（be8c8cfe0 と同じ読み替え）
  if (doMetrics && existsSyncPU("scripts/audit-timeline-delivery.ts") && readFileSync("scripts/audit-timeline-delivery.ts", "utf8").includes("--metrics")) {
    const tdo = join(tmpdir(), `timeline-delivery-${process.pid}.json`);
    try {
      runTsx(["scripts/audit-timeline-delivery.ts", "--hours=72", "--max=80", `--metrics=${tdo}`], 240_000);
      const tdRows = writerMetricRowsForQd(JSON.parse(readFileSync(tdo, "utf8")) as Array<{ metric: string; scope?: string; value: number | null; n: number | null; detail?: Record<string, unknown> }>);
      wmRows.push(...tdRows);
      const low = tdRows.filter((r) => r.value != null && r.value < 50 && (r.n ?? 0) >= 3).map((r) => `${r.metric.replace("writer_link:timeline:", "")} ${r.value}%（${r.n}）`);
      lines.push(`- 時系列の帳面の届き方（72時間）: ${tdRows.length}行・半分より少ない所 ${low.slice(0, 6).join("・") || "なし"}（作業員L・台帳 #7）`);
    } catch { lines.push("- 時系列の帳面の届き方: audit-timeline-delivery --metrics が失敗（作業員L・台帳 #7）"); } finally { try { rmSync(tdo); } catch { /* 無し */ } }
  }
  // 行動台帳の約束（作業員L・台帳 #519・作業員N の土台の表 n.promise・2026-11-23 統括役の頼み）: audit-promise-ledger --days=14 --metrics=（sent_facts の約束と済みの行だけ・軽い読み）
  //   foundation:promise:open（開いている約束の数）・foundation:promise:overdue_rate（うち期日超えの %）・foundation:promise:kept_72h（72時間の内に閉じた %）。行の scope は all のまま
  if (doMetrics && existsSyncPU("scripts/audit-promise-ledger.ts") && readFileSync("scripts/audit-promise-ledger.ts", "utf8").includes("--metrics")) {
    const plo = join(tmpdir(), `promise-ledger-${process.pid}.json`);
    try {
      runTsx(["scripts/audit-promise-ledger.ts", "--days=14", `--metrics=${plo}`], 180_000);
      const pl = (JSON.parse(readFileSync(plo, "utf8")) as Array<{ metric: string; scope?: string; value: number | null; n: number | null; detail?: Record<string, unknown> }>).filter((r) => typeof r.metric === "string" && r.metric.startsWith("foundation:promise:"));
      for (const r of pl) foundRows.push({ metric: r.metric, value: r.value ?? null, n: r.n ?? null });
      const g = (m: string) => pl.find((r) => r.metric === m);
      lines.push(`- 行動台帳の約束（14日）: 開いている ${g("foundation:promise:open")?.value ?? "—"}・うち期日超え ${g("foundation:promise:overdue_rate")?.value ?? "—"}%・72時間の内に閉じた ${g("foundation:promise:kept_72h")?.value ?? "—"}%（${g("foundation:promise:kept_72h")?.n ?? "—"}）（作業員L・台帳 #519）`);
    } catch { lines.push("- 行動台帳の約束: audit-promise-ledger --metrics が失敗（作業員L・台帳 #519）"); } finally { try { rmSync(plo); } catch { /* 無し */ } }
  }
  // 申込までの地図の駅ごとの一致（作業員R の audit-route-progress-takeuchi・作業員P の地図 route:sg_match・2026-11-23 統括役の頼み）: 会話ごとに customer-state を読む重い台本なので
  //   夜の回（22〜9時）だけ。sg の時代（11/03 05:42Z〜）の番しか数えないので --days=21 で足りる（60日でも同じ番）・会話は 150 まで。scope は takeuchi
  if (doMetrics && isNightJst(now) && existsSyncPU("scripts/audit-route-progress-takeuchi.ts")) {
    const rpo = join(tmpdir(), `route-progress-${process.pid}.json`);
    try {
      runTsx(["scripts/audit-route-progress-takeuchi.ts", "--days=21", "--max-conv=150", `--json=${rpo}`], 420_000);
      const rpoRows = JSON.parse(readFileSync(rpo, "utf8")) as RouteProgressRow[];
      const rr = routeSgMatchRowsOf(rpoRows);
      flexRows.push(...rr);
      // 2026-11-23 作業員A（竹内さん 11/23・#650／#653・決定 2d1c4c74「地図は道筋・一手を決めるのはブレイン」・置き場と名前は N2・P と決めた）:
      //   駅ごとの 地図の一致（:map・並べて見るだけ）と、竹内さん本人の一手の後の進み（:progress＝進んだ＋分かれ道から本線に戻った）。弱い駅は進みで見て台帳へ（同じ駅の行が開いていれば足さない）
      // 2026-11-23 作業員A（竹内さん 11/23・P0・#657「いまどこなのか現状把握」）: 「今どこ」の読み違いの型ごとの数（route:station_misread:<型>・同じ json）
      try {
        const mr = misreadMetricRowsOf(rpoRows as unknown as MisreadRow[]);
        flexRows.push(...mr);
        lines.push(`  - 「今どこ」の読み違い（決まった線・#657）: ${mr[0].value ?? "—"}%（${mr[0].n}番）・${mr.slice(1).filter((x) => (x.value ?? 0) > 0).map((x) => `${x.metric.replace("route:station_misread:", "")} ${x.value}`).join("・") || "型ごとに 0"}（作業員A）`);
      } catch (e) { lines.push(`  - 「今どこ」の読み違い: 失敗（${String(e).slice(0, 60)}・作業員A）`); }
      let stationLine = "";
      try {
        const ss = stationStatsOf(rpoRows as unknown as RouteStationRow[]);
        flexRows.push(...stationMetricRowsOf(ss));
        const { data: prevRows } = await sb.from("quality_daily").select("metric, value, n").like("metric", "route:station:%:progress").eq("scope", "takeuchi").eq("day", jstDay(now - 7 * 864e5)).limit(200);
        const prev = ((prevRows ?? []) as Array<{ metric: string; value: number | null; n: number | null }>).map((r) => ({ station: r.metric.replace(/^route:station:/, "").replace(/:progress$/, ""), n: r.n ?? 0, progressRate: r.value }));
        const weak = weakStationsOf(ss, prev);
        // 2026-11-29 作業員L（#858 と同じ扱い）: 晩の照らしの窓が比べる日と違えば段差の注（route:station:window・60日→9/1〜）
        let winNote = "";
        try {
          const { data: wr } = await sb.from("quality_daily").select("day, value, source").eq("metric", "route:station:window").eq("scope", "takeuchi").lte("day", jstDay(now)).order("day", { ascending: false }).limit(1);
          const { data: wp } = await sb.from("quality_daily").select("day, value, source").eq("metric", "route:station:window").eq("scope", "takeuchi").lte("day", jstDay(now - 7 * 864e5)).order("day", { ascending: false }).limit(1);
          winNote = stationWindowStepNote(stationWindowFromRow((wr ?? [])[0] as never), stationWindowFromRow((wp ?? [])[0] as never));
        } catch { /* 印が無い */ }
        // 2026-11-23 統括役の決め: 弱い駅を台帳に足すのは N2 の「地図の穴」の自動の台帳に一本化（同じ駅が2回上がるため）。ここは数と一覧だけ（線は N2 が穴の理由に取り込む）
        stationLine = `  - 駅ごとの進み（竹内さん本人の一手の後に申込へ近づいた番）: ${ss.filter((s) => s.n >= 10).map((s) => `${s.station} ${s.progressRate}%（${s.n}）`).join("・") || "n10 以上の駅なし"}｜弱い駅 ${weak.map((w) => w.station).join("・") || "なし"}（台帳へは N2 の地図の穴から・作業員A・#650）${winNote}`;
      } catch (e) { stationLine = `  - 駅ごとの進み: 失敗（${String(e).slice(0, 60)}・作業員A）`; }
      const all = rr[0];
      const low = rr.slice(1).filter((r) => r.n >= 5 && r.value != null && r.value < 50).map((r) => `${r.metric.replace("route:sg_match:", "")} ${r.value}%（${r.n}）`);
      lines.push(`- 申込までの地図の駅と判断の記録の段の一致（sg の時代・21日）: ${all?.value ?? "—"}%（${all?.n ?? 0}番）・半分より低い駅 ${low.slice(0, 6).join("・") || "なし"}（作業員R・M・#620）`);
      if (stationLine) lines.push(stationLine); // N2 の照らし③: 親の行の後に
    } catch { lines.push("- 申込までの地図の駅ごとの一致: audit-route-progress-takeuchi が失敗（作業員R）"); } finally { try { rmSync(rpo); } catch { /* 無し */ } }
  }
  // 2026-12-28 作業員W1（#657・統括役 12/28 05時台「物差しは割らない（帳面 T5）・全部の記録は route:station_misread:all・窓と同じ関数・毎朝」）:
  //   上の窓（audit-route-progress-takeuchi の json・21日・n 30 ほど）と同じ stationMisreadsOf に、竹内さんの全部の番（conductor_turn_vectors・7月〜）を通す。
  //   行の作りは misreadRowsOfTurns（純関数）・読むだけ・LLM 0・夜だけ（番 1,600・AIX 1,000・内覧 200 ほどの読み）
  // 2026-12-28 作業員W1（#1971・統括役 12/28 05時台「物件ごとの段・記録だけの物差し・route:station_misread の頭の下」）: 同じ読み（番は1回）で、
  //   駅と一番進んだ生きている物件の段の食い違い（route:station_misread:property・:behind・:ahead・:single・:mixed・:no_stage・:noname_aix は月ごと）。ブレインの判断も駅も変えない
  if (doMetrics && isNightJst(now)) {
    try {
      const mat = await loadRouteAllMaterial(sb);
      const ma = misreadMetricRowsOf(misreadRowsOfTurns(mat.turns, mat.aix, mat.vis), MISREAD_ALL_METRIC);
      flexRows.push(...ma);
      lines.push(`  - 「今どこ」の読み違い・全部の記録（窓と同じ線・#657）: ${ma[0].value ?? "—"}%（${ma[0].n}番）・${ma.slice(1).filter((x) => (x.value ?? 0) > 0).map((x) => `${x.metric.replace(`${MISREAD_ALL_METRIC}:`, "")} ${x.value}`).join("・") || "型ごとに 0"}（作業員W1）`);
      try {
        const pr = propertyStageMetricRowsOf(mat.turns, stageRecordsByConvOf(mat), now);
        flexRows.push(...pr);
        const pv = (k: string) => pr.find((r) => r.metric === `${PROPERTY_STAGE_METRIC}:${k}`);
        lines.push(`  - 駅と物件ごとの段の食い違い（記録だけ・#1971）: ${pr[0].value ?? "—"}%（段のある ${pr[0].n}番）・手前 ${pv("behind")?.value ?? 0}・先 ${pv("ahead")?.value ?? 0}（物件1つ ${pv("single")?.value ?? 0}・段が混ざる ${pv("mixed")?.value ?? 0}）｜送った記録なし ${pv("no_stage")?.value ?? 0}｜名前の無い AIX 今月 ${pv("noname_aix")?.value ?? 0}／${pv("noname_aix")?.n ?? 0}番（作業員W1）`);
      } catch (e) { lines.push(`  - 駅と物件ごとの段の食い違い: 失敗（${String(e).slice(0, 60)}・作業員W1）`); }
    } catch (e) { lines.push(`  - 「今どこ」の読み違い・全部の記録: 失敗（${String(e).slice(0, 60)}・作業員W1）`); }
  }
  // 土台「つなぎ」の本番の数（作業員H の tsunagi-census・土台の表 n.link・2026-11-23 統括役の頼み）: 竹内さん本人の送信（takeuchi_compose_examples・30日で絞る・--brain は使わない＝軽い読み）
  if (doMetrics && existsSyncPU("scripts/tsunagi-census.ts")) {
    const tso = join(tmpdir(), `tsunagi-census-${process.pid}.json`);
    try {
      runTsx(["scripts/tsunagi-census.ts", "--days=30", `--json=${tso}`], 180_000);
      const tr = tsunagiRowsOf(JSON.parse(readFileSync(tso, "utf8")) as TsunagiCensusJson);
      flexRows.push(...tr);
      const top = tr.filter((r) => r.metric.startsWith("foundation:link:kind:") && !r.metric.endsWith(":none")).sort((a, b) => Number(b.value) - Number(a.value)).slice(0, 4).map((r) => `${r.metric.replace("foundation:link:kind:", "")} ${r.value}%`);
      lines.push(`- つなぎ（30日・竹内さん本人の送信 ${tr[0]?.n ?? 0}通）: つなぎの入った通 ${tr[0]?.value ?? "—"}%｜多い型 ${top.join("・") || "—"}（作業員H）`);
    } catch { lines.push("- つなぎ: tsunagi-census が失敗（作業員H）"); } finally { try { rmSync(tso); } catch { /* 無し */ } }
  }
  // 統括Pro の数（作業員G・台帳 #474・supervisor-think の cron が毎晩 quality_daily に書く・2026-11-22 G の頼み）: 最新の日を前の日・前の週と比べる1行。下がった・増えた日は直しの候補（作業員G）
  if (doMetrics) {
    const { data: qs } = await sb.from("quality_daily").select("day, metric, value").like("metric", "search_%").eq("scope", "all").gte("day", jstDay(now - 9 * 86_400_000)).limit(1000);
    const sp = superviseProLine((qs ?? []) as QdRow[]);
    if (sp.line) { lines.push(sp.line); growthFix.push(...sp.fixes); }
    // 2026-12-09 作業員L2（台帳 #474・統括役の頼み）: 物件検索の外れの一番弱い所（pro_search_miss_weakest:*）を前の日と比べる1行。
    //   行は cron/search-audit-daily が SEARCH_MISS_DAILY を段の表で on と読んだ時だけ書く＝行が無ければ出さない（同じスイッチ・記録だけ）
    try {
      const { data: qm } = await sb.from("quality_daily").select("day, metric, value, n, detail").like("metric", "pro_search_miss_weakest:%").eq("scope", "all").gte("day", jstDay(now - 3 * 86_400_000)).limit(50);
      const { missWeakestMorningLine } = await import("../app/lib/search-miss-daily");
      const mw = missWeakestMorningLine(withoutThinDay((qm ?? []) as Array<{ day: string; metric: string; value: number | null; n: number | null; detail: unknown }>).rows); // 材料の足りない日の行（_thin）は外す（#2255 の次）
      if (mw.line) { lines.push(mw.line); growthFix.push(...mw.fixes); }
    } catch { /* 記録だけ・読めなければ出さない */ }
  }
  // 画像の種類×欄の埋まり（作業員G の scripts/image-field-fill-daily.ts・台帳 #509・前の日 JST を --write で quality_daily へ・新しい cron は足さない）
  //   台本が手元に無い（main に入る前）の日は飛ばす。90% に届かない欄を直しの候補に
  if (doMetrics && existsSyncPU("scripts/image-field-fill-daily.ts")) {
    const imgDay = jstDay(now - 86_400_000);
    try { runTsx(["scripts/image-field-fill-daily.ts", ...(flag("write") ? ["--write"] : []), `--day=${imgDay}`], 180_000); } catch { lines.push("- 画像の欄の埋まり: 台本が失敗（作業員G・台帳 #509）"); }
    const { data: qi0 } = await sb.from("quality_daily").select("metric,value,n").eq("day", imgDay).like("metric", "image_fill:%").limit(500);
    const { rows: qi, thin: qiThin } = withoutThinDay((qi0 ?? []) as Array<{ metric: string; value: number | null; n: number | null }>);
    const low = qi.filter((r) => r.value != null && r.value < 0.9).sort((a, b) => Number(a.value) - Number(b.value));
    lines.push(`- 画像の欄の埋まり（${imgDay}・${qi.length}欄${!qi.length && qiThin.length ? `・材料の足りない日＝画像 ${qiThin[0].n ?? 0}枚で種類ごとに5枚に届かず書いていない` : ""}）: 90% に届かない ${low.length}${low.length ? `（${low.slice(0, 6).map((r) => `${r.metric.replace("image_fill:", "")} ${Math.round(Number(r.value) * 100)}%`).join("・")}）` : ""}`);
    if (low.length) growthFix.push(`画像の欄の埋まりが 90% に届かない ${low.length}欄（${low.slice(0, 3).map((r) => `${r.metric.replace("image_fill:", "")} ${Math.round(Number(r.value) * 100)}%`).join("・")}）→ 作業員G・台帳 #509`);
  }
  // 物件検索の数（作業員D・2026-12-08 夜・統括役の頼み「今夜は物件検索が最優先」）: 前の日 JST の 5件未満・0件の検索／スタッフがエリアを広げて探し直した会話／送った物件のうち拡張が出した物の割合
  //   決まりは app/lib/search-morning-counts.ts（LLM なし・その日の分だけの軽い読み）。metric は morning_search:*（search_% の LIKE＝上の統括Pro の1行に当たらない頭）
  if (doMetrics && existsSyncPU("scripts/search-morning-counts.ts")) {
    const sDay = jstDay(now - 86_400_000);
    let sLine: string | null = null;
    try {
      const out = runTsx(["scripts/search-morning-counts.ts", ...(flag("write") ? ["--write"] : []), `--day=${sDay}`], 180_000);
      sLine = String(out ?? "").split(/\r?\n/).find((l) => l.startsWith("- 物件検索の数")) ?? null;
    } catch { lines.push("- 物件検索の数: 台本が失敗（作業員D・scripts/search-morning-counts.ts）"); }
    if (sLine) lines.push(sLine);
  }
  // 土台の埋まり（竹内さん 11/21「土台足りていない部分あればちゃんといれていき、細部までもととのえていく」・土台の統括＝作業員N・scripts/foundation-fill.ts）
  const ff = doMetrics ? await foundationFill(sb).catch(() => null) : null;
  const fillRows: Array<{ metric: string; value: number | null; n: number | null; detail?: Record<string, unknown> }> = [];
  if (ff) {
    const T = ff.totals;
    // 土台の葉（作業員P の #610 の地図が読む・found:<土台id>:<場面>:<欄>・value 1=埋まっている/0=空き・detail に持ち主と原因）
    for (const l of ff.leaves) fillRows.push({ metric: l.key, value: l.filled ? 1 : 0, n: null, detail: { owner: l.owner, cause: l.cause, writer_select: l.writer_select } });
    fillRows.push({ metric: "found:full", value: T.full, n: T.n }, { metric: "found:scene_rule_gap", value: T.sceneGap, n: T.sceneCells }, { metric: "found:scene_rule_gap_strict", value: T.sceneStrict, n: T.sceneCells }, { metric: "found:no_measure", value: T.noMeasure, n: T.n }, { metric: "found:correct_rate", value: T.correctRate, n: T.correctMeasured });
    const { data: qf } = await sb.from("quality_daily").select("metric,value").eq("day", jstDay(now - 86_400_000)).like("metric", "found:%").limit(50);
    const pv = (m: string) => ((qf ?? []) as Array<{ metric: string; value: number | null }>).find((r) => r.metric === m)?.value ?? null;
    const own = (f: (typeof ff.fill)[number]) => currentOwnerOf(f.cells[0]?.owner ?? "統括役");
    lines.push(`### 土台の埋まり（欄が全部そろった ${T.full}/${T.n}・場面の決まりの空き ${T.sceneGap}/${T.sceneCells}・物差しの無い土台 ${T.noMeasure}（${T.noMeasureNames.join("・") || "—"}）・正しさ ${T.correctRate ?? "—"}%）`,
      ...ff.fill.filter((f) => f.depth !== "—").map((f) => `- ${f.name}（${own(f)}）: 細かさの段 ${f.depth}・正しさ ${f.correctOk}/${f.correctMeasured}${f.emptyScenes.length ? `・決まりの無い場面 ${f.emptyScenes.length}` : ""}`));
    for (const x of fillNotShrinking(T, { full: pv("found:full"), sceneGap: pv("found:scene_rule_gap"), noMeasure: pv("found:no_measure") }, {
      sceneGap: ff.fill.filter((f) => f.cells.some((c) => c.col === "scene_rules" && !c.filled)).map(own),
      noMeasure: ff.fill.filter((f) => f.cells.some((c) => c.col === "measures" && !c.filled)).map(own),
      notFull: ff.fill.filter((f) => f.cells.some((c) => !c.filled)).map(own),
    })) growthFix.push(`土台の埋まり: ${x}・表 memory/foundation_fill.md`);
    // 2026-12-31 統括役（台帳 #2162・3つ目の作り手「土台」）: 土台の埋まりの表が作った開いた行を、同じ表が今朝「埋まった」と言ったら閉じる（決まりは lib/foundation-fill.foundationLedgerClose・
    //   todo の行だけ・前の next_step は消さずに上に1行）。12/31 の見込み: done 14・dropped 4（場面で分けない土台の場面の行）・残す 2。止める: FOUNDATION_LEDGER_CLOSE=off
    if (flag("write") && foundationCloseOn()) {
      try {
        const { data: openFd } = await sb.from("work_items").select("id, title, stage, origin, created_at, next_step").eq("origin", "found_gap").like("title", "土台「%").not("stage", "in", "(done,dropped)").order("id").limit(200); // 開いた土台の行は 12/31 に 26本
        const fdRows = (openFd ?? []) as Array<FoundOpenRow & { next_step: string | null }>;
        const at = new Date(), stamp = new Date(at.getTime() + 9 * 3_600_000).toISOString().slice(5, 16).replace("-", "/").replace("T", " ");
        let closedFd = 0;
        for (const c of foundationLedgerClose(fdRows, ff.fill, at.getTime())) {
          const prev = fdRows.find((r) => r.id === c.id)?.next_step ?? "";
          const { data: up, error: ce } = await sb.from("work_items").update({ stage: c.stage, done_at: at.toISOString(), progress_at: at.toISOString(), next_step: `${c.stage === "done" ? `点検で緑に戻った（${stamp}・朝の自己改善・#2162）: ${c.why}` : `[${stamp} 朝の自己改善] 閉じた理由: ${c.why}（#2162・作った点検が自分で閉じる）`}\n${prev}`.slice(0, 4000) }).eq("id", c.id).eq("stage", "todo").select("id");
          if (!ce && (up ?? []).length) closedFd++;
        }
        lines.push(`- 土台の行を閉じた ${closedFd}（今朝の土台の埋まりの表で欄が埋まった・場面で分けない土台の場面の行・表に無い土台＝今朝の点検なら作らない行・${FOUND_CLOSE_MIN_AGE_DAYS}日以上前の todo の行だけ・#2162）`);
      } catch (e) { lines.push(`- 土台の行を閉じる: 止まった（${String(e instanceof Error ? e.message : e).slice(0, 80)}）`); }
    }
  }
  if (only === "metrics" && growthFix.length) lines.push("### 直しの候補（伸びしろが下がった・上がらない）", ...growthFix.map((x) => `- ${x}`));
  if (Object.keys(ed.features).length) lines.push(`- ピックアップの直しの中身（竹内さん）: ${Object.entries(ed.features).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・")}`);

  // 2 外れ: 試験（前の24時間に走った exam_runs）
  // 2026-12-24 作業員W2（台帳 #1625・統括役「この3つの物差しの書き手を直すか止めてください」）: 前は created_at の24時間で数え、12/23 は 12/15〜12/21 に走った回を
  //   後から入れた分（70本・$21.28）まで足して exam_cost_usd を $29.05 と書いた（その24時間に走った回は $7.77）。走った時刻（ran_at・無ければ created_at）で数え、
  //   型の確かめ（tsc・費用 $0）は本に数えない。追いつきで入れた回は別に出す。ここの額は回の記録の額（照らし）・正の額は下の「API の費用」の節（控えの差＝llm_usage_logs）
  const erSince = new Date(now - 86_400_000).toISOString();
  const { data: er } = await sb.from("exam_runs").select("label,cost_usd,summary,ran_at,created_at").or(`ran_at.gte.${erSince},created_at.gte.${erSince}`).limit(1000);
  const { examRunsInWindow } = await import("../app/lib/spend-daily");
  const erWin = examRunsInWindow((er ?? []) as Array<{ label: string; cost_usd: number | null; summary: string | null; ran_at: string | null; created_at: string | null }>, now - 86_400_000, now + 60_000);
  const runs = erWin.runs;
  const worse = runs.filter((r) => /確かな悪化 [1-9]/.test(String(r.summary ?? "")));
  const cost = erWin.usd;
  if (!only || doCandidates) lines.push("### 試験（前の24時間に走った回・exam_runs）", `- 本 ${runs.length}・費用 $${cost}（回の記録の額＝照らし）・確かな悪化のあった本 ${worse.length}${worse.length ? `（${worse.slice(0, 5).map((r) => r.label).join("・")}）` : ""}${erWin.tsc ? `・型の確かめ ${erWin.tsc}本は数えない` : ""}${erWin.backfill.n ? `・追いつきで後から入れた ${erWin.backfill.n}本 $${erWin.backfill.usd} は走った日の分（ここに足さない）` : ""}`, "");
  // 2026-11-27 作業員L（作業員A の #817 の欄に渡す）: 晩の空き枠の1行
  let nightCapLine: string | null = null;
  // 2026-11-24 作業員L（台帳 #686・竹内さん「試験の費用も抑えて、質も上げていく仕組み」）: 試験の効率の物差し（scripts/audit-night-cost.ts --write が書いた test:efficiency:*）を1行で
  if (!only || doCandidates) {
    // 一番新しい日の分（audit-night-cost は晩の翌日の日付で書く・この1枚の day とずれるので日で絞らず新しい順）
    const { data: ef0 } = await sb.from("quality_daily").select("day, metric, value, detail").eq("scope", "all").like("metric", "test:efficiency:%").lte("day", jstDay(now)).order("day", { ascending: false }).limit(20);
    const ef = ((ef0 ?? []) as Array<{ day: string }>).filter((r, _i, a) => r.day === a[0]?.day);
    const ev = new Map((ef as unknown as Array<{ metric: string; value: number | null; detail: { why?: string[]; reason?: string | null } | null }>).map((r) => [r.metric.replace("test:efficiency:", ""), r]));
    if (ev.size) {
      const v = (k: string) => (ev.get(k)?.value == null ? null : Number(ev.get(k)!.value));
      const wn = ev.get("worse_night");
      lines.push(`- 試験の効率: 費用 $${(v("usd") ?? 0).toFixed(2)}（DeepSeek $${(v("usd_deepseek") ?? 0).toFixed(2)}・OpenAI $${(v("usd_openai") ?? 0).toFixed(2)}・Claude $${(v("usd_claude") ?? 0).toFixed(2)}）・on にできた直し ${v("fixes_on") ?? 0}本${v("usd_per_fix") != null ? `（1本あたり $${v("usd_per_fix")!.toFixed(2)}）` : ""}・確かな悪化を見つけた ${v("sure_worse") ?? 0}本・差なしの組の $ ${v("nodiff_share") != null ? `${Math.round(v("nodiff_share")! * 100)}%` : "—"}・止めた $${(v("stopped_usd") ?? 0).toFixed(2)}${v("worse_night") ? `・⚠ 効率が悪くなった（${(wn?.detail?.why ?? []).join("・")}）` : ""}`, "");
      // 2026-11-28 作業員L（#803 ①）: 晩に数え直していないと古い数が出続ける（test:efficiency は 11/25 に1回書いたきりだった）＝2日より古ければ印
      { const efDay = (ef[0] as { day: string } | undefined)?.day; if (efDay && now - Date.parse(`${efDay}T00:00:00+09:00`) > 2 * 86_400_000) lines.push(`  - ⚠ 試験の効率の数が古い（${efDay}・晩の費用0の仕事の audit-night-cost が書いていない）`); }
      // 2026-11-27 作業員L（#803・統括役の決め）: 晩の空き枠（上限 $10 の内）と流れ残った組（朝に列に残った試験の組）
      try { const { nightCapacity, leftoverJobs } = await import("./lib/night-capacity"); const { nightJobsOf } = await import("./build-exam-dictionary"); const { examCacheRoot } = await import("./lib/llm-cassette"); const { readdirSync: rd, readFileSync: rf } = await import("node:fs"); const Q = `${examCacheRoot()}/exam-queue`; const last = nightJobsOf(`${Q}/results`, 1); const spent = last.reduce((a, j) => a + j.usd, 0); const d0 = new Date(now + 9 * 3_600_000 - 864e5).toISOString().slice(0, 10); const ns = Date.parse(`${d0}T22:00:00+09:00`); const q = rd(Q).filter((f) => f.endsWith(".json") && !["config.json", "scene-map.json", "prod-env.json"].includes(f)).map((f) => { try { return JSON.parse(rf(`${Q}/${f}`, "utf8")); } catch { return {}; } }); const nc = nightCapacity({ spentUsd: spent, jobs: last.length, leftover: leftoverJobs(q, ns), openaiUsd: v("usd_openai") }); nightCapLine = nc.line; lines.push(nc.line, ""); } catch (e) { sectionFail("晩の空き枠", e); }
    }
  }
  // 2026-11-25 作業員L（台帳 #727）: 約束の一生の段ごとの数（audit-promise-lifecycle --write の promise_life:*・一番新しい日）
  if (!only || doCandidates) {
    const { data: pl0 } = await sb.from("quality_daily").select("day, metric, value").eq("scope", "all").like("metric", "promise_life:%").lte("day", jstDay(now)).order("day", { ascending: false }).limit(20);
    const pl = ((pl0 ?? []) as Array<{ day: string; metric: string; value: number | null }>).filter((r, _i, a) => r.day === a[0]?.day);
    if (pl.length) {
      const g = (k: string) => { const r = pl.find((x) => x.metric === `promise_life:${k}`); return r?.value == null ? "—" : `${Number(r.value)}%`; };
      lines.push(`- 約束の一生（${pl[0].day}）: 見つけるの外れ ${g("find_miss")}・文に期限 ${g("due_words")}・台帳 ${g("record_fact")}・期限内に果たした ${g("kept_in_time")}・閉じた時刻 ${g("closed_with_time")}・試験の約束の依頼の扱い ${g("exam_promise_covered")}（答え方 ${g("exam_promise_route")}）`, "");
      // 2026-11-28 作業員L（#664）: 晩に数え直していないと古い数が出続ける（11/25 に1回書いたきりだった）＝2日より古ければ印
      if (now - Date.parse(`${pl[0].day}T00:00:00+09:00`) > 2 * 86_400_000) lines.push(`  - ⚠ 約束の一生の数が古い（${pl[0].day}・晩の費用0の仕事の audit-promise-lifecycle が書いていない）`);
    }
  }
  // 2026-11-27 作業員L（台帳 #816 スイッチの一生の台帳）: 晩の費用0の仕事（scripts/switch-life.ts --write）が書いた <exam-cache>/switch-life.json の1行（36時間より古ければ出さない）
  if (!only || doCandidates) {
    try { const { examCacheRoot } = await import("./lib/llm-cassette"); const { readFileSync: rf } = await import("node:fs"); const j = JSON.parse(rf(`${examCacheRoot()}/switch-life.json`, "utf8")) as { at?: string; line?: string }; if (j.line && j.at && now - Date.parse(j.at) < 36 * 3600_000) lines.push(`- ${j.line}`); } catch { /* 無い晩は出さない */ }
  }
  // 2026-11-29 作業員L（統括役の頼み・毎晩の点検）: 作ってあるのに todo の候補（持ち主ごと）と、1,000行の上限で切れうる読みの数（前の日との増減）
  if (!only || doCandidates) {
    const { data: ls0 } = await sb.from("quality_daily").select("day, metric, value").eq("scope", "all").like("metric", "ledger:stale:%").lte("day", jstDay(now)).order("day", { ascending: false }).limit(40);
    const ls = ((ls0 ?? []) as Array<{ day: string; metric: string; value: number | null }>).filter((r, _i, a) => r.day === a[0]?.day);
    if (ls.length) {
      const byOwner = new Map<string, Record<string, number>>(); for (const r of ls) { const [, , v, o] = r.metric.split(":"); const m = byOwner.get(o) ?? {}; m[v] = Number(r.value ?? 0); byOwner.set(o, m); }
      lines.push(`- 作ってあるのに todo の候補（${ls[0].day}・台帳は書き換えない）: ${[...byOwner.entries()].map(([o, m]) => `${o} done 候補 ${m.done_candidate ?? 0}・built_off 候補 ${m.built_off_candidate ?? 0}・一部 ${m.partly ?? 0}`).join("／")}`);
    }
    const { data: lo0 } = await sb.from("quality_daily").select("day, metric, value").eq("scope", "all").like("metric", "code:limit_over_1000:%").lte("day", jstDay(now)).order("day", { ascending: false }).limit(8);
    const lo = (lo0 ?? []) as Array<{ day: string; metric: string; value: number | null }>;
    if (lo.length) {
      const days = [...new Set(lo.map((r) => r.day))]; const v = (d: string | undefined, k: string) => (d ? lo.find((r) => r.day === d && r.metric === `code:limit_over_1000:${k}`)?.value ?? null : null);
      const ln = (await import("./lib/limit-over-1000")).limitOverMorningLine({ day: days[0], app: v(days[0], "app"), scripts: v(days[0], "scripts") }, days[1] ? { app: v(days[1], "app"), scripts: v(days[1], "scripts") } : null);
      if (ln) lines.push(ln);
    }
  }
  // 2026-11-29 作業員L（竹内さん 11/29「試験の弱い部分強化する・土台もつくって」）: 試験の土台（exam-foundation.json・晩の費用0の仕事が作る）の1行と、比べから外す候補
  if (!only || doCandidates) {
    try { const { examCacheRoot } = await import("./lib/llm-cassette"); const { readFileSync: rf } = await import("node:fs"); const j = JSON.parse(rf(`${examCacheRoot()}/exam-foundation.json`, "utf8")); const fd = await import("./lib/exam-foundation"); lines.push(...fd.foundationMorningLines(j.rows ?? [], j.flags ?? [], String(j.at ?? "")));
      // 2026-11-29: 次の晩の組（EXAM_AUTO_QUEUE が on なら積んだ組・off なら選んだだけ）
      const aq = j.autoQueue as { on?: boolean; picks?: Array<{ sw: string; ids: string[]; guards: string[]; usd: number }> } | undefined;
      if (aq?.picks?.length) lines.push(`  - 次の晩の組（EXAM_AUTO_QUEUE=${aq.on ? "on＝積んだ" : "off＝選んだだけ"}）: ${aq.picks.map((x) => `${x.sw}（${x.ids.length}+${x.guards.length}問・$${x.usd}）`).join("・")}・計 $${aq.picks.reduce((t, x) => t + x.usd, 0).toFixed(2)}`); } catch { /* 無い晩は出さない */ }
  }
  // 2026-11-30 作業員L（統括役の頼み 15:57）: 晩の置き場の行（穴の集め口・新しい土台／地図の候補・質問の貯め口・台帳の on と本番・輪の表・分野の閉じる・A の朝の1枚への道）を決まった並びで（scripts/lib/morning-cache-lines）
  if (!only || doCandidates) lines.push(...cacheLines.body);
  // 2026-11-30 作業員L（#664 ⑤・統括役の決め）: 約束の知らせ2つの shadow（数日見せてから on を竹内さんに聞く）
  if (!only || doCandidates) {
    try { const { examCacheRoot } = await import("./lib/llm-cassette"); const { readFileSync: rf } = await import("node:fs"); const j = JSON.parse(rf(`${examCacheRoot()}/promise-reminders.json`, "utf8")) as { at?: string; perDay?: number; dueSoonMissedTotal?: number; missedAll?: number; weekendTotal?: number; days?: unknown[] };
      if (j.at && Date.now() - Date.parse(j.at) < 36 * 3_600_000) lines.push(`- 約束の知らせ（#664・既定 off・shadow ${(j.days ?? []).length}日）: 期限が近い約束 1日あたり ${j.perDay ?? 0}件（後で外れた約束のうち前日に出ていた ${j.dueSoonMissedTotal ?? 0}/${j.missedAll ?? 0}）・週末の約束 計 ${j.weekendTotal ?? 0}件`); } catch { /* 晩の shadow がまだ無い */ }
  }
  // 2026-11-30 作業員L（#684・統括役の決め）: 余地の関所のなぞり（前の7晩・晩の audit-room-rule --write-json）。EXAM_ROOM_GATE はまだ off＝止める組が出始めたら統括役へ
  if (!only || doCandidates) {
    try {
      const { examCacheRoot } = await import("./lib/llm-cassette"); const { readFileSync: rf } = await import("node:fs");
      const j = JSON.parse(rf(`${examCacheRoot()}/room-rule.json`, "utf8")) as { at?: string; jobs?: number; byDecision?: Record<string, number>; okBetter?: number; blockedBetter?: string[]; deferBetter?: string[] };
      if (j.at && Date.now() - Date.parse(j.at) < 36 * 3_600_000) {
        const b = j.byDecision ?? {}, blocked = b.block ?? 0;
        lines.push(`- 余地の関所のなぞり（#684・前の7晩 ${j.jobs ?? 0}組・EXAM_ROOM_GATE は off）: 余地あり ${b.ok ?? 0}（良くなった ${j.okBetter ?? 0}）・後回し ${b.defer ?? 0}・止める ${blocked}・決めない ${b.unknown ?? 0}${blocked ? `・⚠ 止める組が出た（良くなったのに止める ${(j.blockedBetter ?? []).length}）＝統括役へ` : ""}`);
      }
    } catch { /* 晩のなぞりがまだ無い */ }
  }
  // 2026-11-30 作業員L（#670・統括役の決め）: 場面ごとの切り替えの表（晩の build-provider-scene-table が書く・上げる案は竹内さんに聞く・戻した物）
  if (!only || doCandidates) {
    try { const { examCacheRoot } = await import("./lib/llm-cassette"); const { readFileSync: rf } = await import("node:fs"); const j = JSON.parse(rf(`${examCacheRoot()}/provider-scene-table.json`, "utf8")) as { morning?: string; at?: string }; if (j.morning && j.at && Date.now() - Date.parse(j.at) < 36 * 3_600_000) lines.push(j.morning); } catch { /* 晩の表がまだ無い */ }
  }
  // 2026-11-29 作業員L（統括役の頼み）: C ドライブの空きと大きい置き場（exam-cache・Temp\claude）の大きさ・空きが 5GB を切ったら ⚠（読むだけ・費用0・全部の1枚の時だけ＝2時間ごとの --only では数えない）
  if (!only) {
    try {
      const ds = await import("./lib/disk-space"); const { examCacheRoot } = await import("./lib/llm-cassette");
      const dirs = [{ label: "exam-cache", path: examCacheRoot() }, { label: "Temp\\claude", path: join(tmpdir(), "claude") }].map((d) => { try { return { label: d.label, ...ds.dirSizeOf(d.path, 20_000) }; } catch (e) { return { label: d.label, error: e instanceof Error ? e.message : String(e) }; } });
      lines.push(ds.diskLine(ds.freeBytesOf("C:/"), dirs));
    } catch { /* 読めない時は出さない */ }
  }
  // 2026-11-28 作業員L（#811 任せられる度）: 一番新しい日の deleg:*:全体（そのまま送れた割合・危ない間違い・AIX の番を返信で済ませた数）と、そのまま送れた割合の高い場面の上位3
  if (!only || doCandidates) {
    const { data: dl0 } = await sb.from("quality_daily").select("day, metric, value, n").eq("scope", "all").like("metric", "deleg:%").lte("day", jstDay(now)).order("day", { ascending: false }).limit(200);
    const dl = ((dl0 ?? []) as Array<{ day: string; metric: string; value: number | null; n: number | null }>).filter((r, _i, a) => r.day === a[0]?.day);
    if (dl.length) {
      const g = (m: string) => dl.find((r) => r.metric === m);
      const asIs = g("deleg:as_is:全体"), danger = g("deleg:danger:全体"), aixr = g("deleg:aix_as_reply:全体");
      const top = dl.filter((r) => r.metric.startsWith("deleg:as_is:") && !r.metric.endsWith(":全体") && (r.n ?? 0) >= 5 && r.value != null).sort((a, b) => Number(b.value) - Number(a.value)).slice(0, 3).map((r) => `${r.metric.slice("deleg:as_is:".length)} ${r.value}%（${r.n}番）`);
      lines.push(`- 任せられる度（#811・${dl[0].day}・前の30日）: そのまま送れた ${asIs?.value ?? "—"}%（返信の番 ${asIs?.n ?? "—"}）・危ない間違い ${danger?.value ?? "—"}・AIX の番を返信で済ませた ${aixr?.value ?? "—"}（AIX の番 ${aixr?.n ?? "—"}）${top.length ? `｜高い場面 ${top.join("・")}` : ""}`);
      if (now - Date.parse(`${dl[0].day}T00:00:00+09:00`) > 2 * 86_400_000) lines.push(`  - ⚠ 任せられる度の数が古い（${dl[0].day}・晩の費用0の仕事が書いていない）`);
    }
  }
  // 2026-11-28 作業員L（#803 ③）: 差なしの組の関所の前の24時間（止めた「つもり」の数と前の同じ組の $・conductor-marks/same-nodiff-gate.jsonl）
  if (!only || doCandidates) {
    try { const { examCacheRoot } = await import("./lib/llm-cassette"); const { readFileSync: rf, existsSync: ex } = await import("node:fs"); const f = `${examCacheRoot()}/conductor-marks/same-nodiff-gate.jsonl`; if (ex(f)) { const marks = rf(f, "utf8").split("\n").filter(Boolean).slice(-500).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); const ln = (await import("./lib/exam-same-nodiff")).sameNoDiffMorningLine(marks, now); if (ln) lines.push(ln); } } catch { /* 無い晩は出さない */ }
  }
  // 2026-11-28 作業員L（統括役の決め・試験の費用は llm_usage_logs の名札で数えるのが正）: 一番新しい晩の exam_cost:* と夜の上限 $10・手元の試験が $1 を超えたら ⚠ 係の外の試験
  if (!only || doCandidates) {
    const { data: ec0 } = await sb.from("quality_daily").select("day, metric, value, detail").eq("scope", "all").like("metric", "exam_cost:%").lte("day", jstDay(now)).order("day", { ascending: false }).limit(8);
    const ec = ((ec0 ?? []) as Array<{ day: string; metric: string; value: number | null; detail?: unknown }>).filter((r, _i, a) => r.day === a[0]?.day);
    if (ec.length) lines.push(...(await import("./lib/exam-cost-daily")).examCostMorningLines(ec));
    // 2026-12-24 作業員W2（#1669 追記）: 2つの数の食い違いの見張り（12/23 は $29.05 と $7.93）
    if (ec.length) { const gl = (await import("./lib/exam-cost-daily")).examCostGapLine(cost, ec.find((r) => r.metric === "exam_cost:total")?.value ?? null); if (gl) lines.push(gl); }
  }
  // 2026-11-28 作業員L（台帳 #806 お客様のカルテ）: 晩の費用0の仕事（scripts/audit-customer-karte.ts --write）が書いた quality_daily karte:*（一番新しい日）の1行
  if (!only || doCandidates) {
    const { data: kq0 } = await sb.from("quality_daily").select("day, metric, value, n").eq("scope", "all").like("metric", "karte:%").lte("day", jstDay(now)).order("day", { ascending: false }).limit(20);
    const kq = ((kq0 ?? []) as Array<{ day: string; metric: string; value: number | null; n: number | null }>).filter((r, _i, a) => r.day === a[0]?.day);
    if (kq.length) { const lines2 = (await import("./lib/karte-morning")).karteMorningLine(kq); if (lines2) lines.push(lines2); }
  }
  // 2026-11-25 作業員L（台帳 #664 の④・統括役の決め）: 統括に渡す期日超えの約束の「今」の差（OVERDUE_NOW_CLOCK=shadow の記録 digest.odn・前の24時間・日付で絞った軽い読み）。
  //   渡った数（最後の通の時刻で読んだ）より本当の今の数が多い番＝統括に渡り損ねた番。数日見て on を決める
  if (!only || doCandidates) {
    const { parseOverdueNowDigest } = await import("../app/lib/conductor-overdue-promises");
    const { data: odn } = await fetchAllRowsResult((f, t) => sb.from("brain_decision_logs").select("odn:digest->odn").gte("created_at", new Date(now - 86_400_000).toISOString()).not("digest->odn", "is", null).order("id").range(f, t) /* 2026-11-29 作業員L: 1回 1,000行の上限で切れない（前は .limit(2000)） */);
    const rs = ((odn ?? []) as Array<{ odn: unknown }>).map((r) => parseOverdueNowDigest(r.odn)).filter((x): x is NonNullable<typeof x> => !!x);
    if (rs.length) {
      const miss = rs.filter((r) => r.nNow > (r.nTurn ?? 0));
      lines.push(`- 統括に渡す期日超えの約束（本当の今で読んだ記録・前の24時間）: 記録 ${rs.length}番・渡り損ねた番 ${miss.length}（足りなかった約束 ${miss.reduce((a, r) => a + r.nNow - (r.nTurn ?? 0), 0)}件・時間切れで渡らなかった番 ${rs.filter((r) => r.nTurn == null).length}）`, "");
    }
  }

  // 2026-11-26 作業員L（台帳 #505・土台の帳面）: 入口の読みが間に合った割合を毎日の数に（core:intake_reach:in_time・入口を呼ぶ番が分母）
  const intakeReachRows: Array<{ metric: string; value: number | null; n: number }> = [];
  // 2026-11-26 作業員L（台帳 #747 MATERIAL_PRIORITY・統括役の物差し）: 統括の入口が選んだ「まず見る」の行が ①材料の先頭に来た割合 ②その行をブレインが使った割合（前の24時間・digest.mpr・日付で絞った軽い読み）。
  //   あわせて入口の読みが判断に間に合った割合（digest.ci のある番）。mpr の無い日（off）は間に合った割合だけ
  if (!only || doCandidates) {
    try {
      const { materialPriorityMeasures } = await import("../app/lib/material-priority");
      const { data: dg } = await fetchAllRowsResult((f, t) => sb.from("brain_decision_logs").select("conversation_id, created_at, conversation_status, digest").gte("created_at", new Date(now - 86_400_000).toISOString()).neq("source", "test").order("id").range(f, t) /* 2026-11-29 作業員L: 1回 1,000行の上限で切れない（前は .limit(2000)） */);
      const rowsD = (dg ?? []) as Array<{ conversation_id: string; created_at: string; conversation_status: string | null; digest: Record<string, unknown> | null }>;
      const ds = rowsD.map((r) => r.digest ?? {});
      if (ds.length) {
        // 2026-11-26 作業員L（#749）: 分母は入口を呼ぶ番だけ（申込以降は呼ばない決まり・最後の通がこちらの番はお客様の番でない）。会話と時刻で1件ずつの軽い読み
        const POST = new Set(["applying", "application", "screening", "approved", "contract", "closed_won"]);
        let elig = 0, eligCi = 0;
        const eligRows: Array<{ itm?: unknown; ci?: unknown }> = []; // 2026-12-26 作業員W1（#1830 ③）: 入口を呼ぶ番の itm・ci（数え直しの元）
        for (const r of rowsD) {
          if (POST.has(String(r.conversation_status ?? ""))) continue;
          const { data: lm } = await sb.from("messages").select("sender").eq("conversation_id", r.conversation_id).lte("created_at", r.created_at).order("created_at", { ascending: false }).limit(1);
          if (((lm ?? [])[0] as { sender?: string } | undefined)?.sender !== "customer") continue;
          elig++; if (typeof r.digest?.ci === "string") eligCi++;
          eligRows.push({ itm: r.digest?.itm, ci: r.digest?.ci });
        }
        // 2026-12-26 作業員W1（#1830 ③・統括役「core:intake_reach:in_time を itm の ready で数え直す。#749 を誤って閉じた」）: in_time は材料を組み終えた時（ブレインの呼び出しの直前）に
        //   入口の答えがあった番（digest.itm の ready）。前の数（digest.ci＝判断の記録に入った番）は core:intake_reach:recorded に名前を分けた（同じ分母）
        const efl = await import("./lib/exam-fix-loop"); const irc = efl.intakeReachCounts(eligRows);
        intakeReachRows.push({ metric: "core:intake_reach:in_time", value: elig ? Math.round((irc.inTime / elig) * 1000) / 10 : null, n: elig });
        intakeReachRows.push({ metric: "core:intake_reach:recorded", value: elig ? Math.round((eligCi / elig) * 1000) / 10 : null, n: elig });
        // 2026-11-26 作業員L（#795 ②）: 決め手の残りが読めた割合は「決めに行く場面の状態」だけで数える（記録・既定 on・mindset:decide_gap_readable）
        { const { readChainCounts } = await import("./audit-customer-read-chain"); const rc = readChainCounts(ds); intakeReachRows.push({ metric: "mindset:decide_gap_readable", value: rc.decideN ? Math.round((rc.decideBlocker / rc.decideN) * 1000) / 10 : null, n: rc.decideN }); lines.push(`- 決め手の残りが読めた（決めに行く場面の状態だけ・前の24時間）: ${rc.decideN ? Math.round((rc.decideBlocker / rc.decideN) * 100) : "—"}%（${rc.decideBlocker}/${rc.decideN}）`); }
        const ci = ds.filter((d) => typeof d.ci === "string").length;
        const m = materialPriorityMeasures(ds);
        lines.push(`- 統括の入口→ブレイン（前の24時間・判断 ${ds.length}番・入口を呼ぶ番 ${elig}）: ${efl.intakeReachCountsPhrase(irc)}（全部の判断で記録に届いた ${ci}）${m.picked ? `｜まず見る: 選んだ番 ${m.picked}（入口の答えあり ${m.ready}）・①先頭に来た ${m.headShare ?? "—"}%・②使った ${m.usedOf ? `${Math.round((m.used / m.usedOf) * 100)}%（${m.used}/${m.usedOf}）` : "—"}` : "｜まず見る: off"}`, "");
        // 2026-11-26 作業員L（竹内さん「統括の連携と優先度・かなり重要」）: MATERIAL_PRIORITY の shadow の当たり（入口が選んだ3つ × 竹内さん本人の一手 × USED_MARKERS・記録は晩の費用0の仕事 mp:shadow_hit）
        try { const { measurePriorityHits } = await import("./audit-material-priority-hit"); const ph = await measurePriorityHits(sb, new Date(now - 86_400_000).toISOString(), new Date(now).toISOString()); lines.push(`- MATERIAL_PRIORITY の shadow の当たり（mpr のある判断 ${ph.withMpr}・竹内さん本人の番 ${ph.turns}）: 当たり ${ph.hit}・外れ ${ph.miss}・決められない ${ph.undecided}${ph.rate != null ? `（${ph.rate}%）` : ""}${Object.keys(ph.byKey).length ? `・目印ごと ${Object.entries(ph.byKey).map(([k, v]) => `${k} ${v.hit}/${v.of}`).join("・")}` : ""}`); } catch (e) { sectionFail("shadow の当たりの数え", e); }
      }
    } catch (e) { sectionFail("入口→ブレインの行", e); }
  }

  // 2026-11-26 作業員L（統括役の決め・今月の昼の試験 $161 が晩の関所の外だった）: 前の日の昼（JST 8〜22時）に流れた試験の DeepSeek の額（0 でなければ ⚠）。日付と route で絞った軽い読み
  if (!only || doCandidates) {
    try {
      const { altUsageUsd } = await import("../app/lib/llm-price");
      const d0 = new Date(now + 9 * 3_600_000 - 24 * 3_600_000).toISOString().slice(0, 10);
      const a = new Date(Date.parse(`${d0}T08:00:00+09:00`)).toISOString(), b = new Date(Date.parse(`${d0}T22:00:00+09:00`)).toISOString();
      let usd = 0, n = 0, lastId = 0;
      for (let page = 0; page < 50; page++) {
        const { data } = await sb.from("llm_usage_logs").select("id, created_at, model, input_uncached, cache_read, output_tokens").gte("created_at", a).lt("created_at", b).like("route", "script:brain-exam%").ilike("model", "deepseek%").gt("id", lastId).order("id").limit(1000);
        const rs = (data ?? []) as Array<{ id: number }>;
        for (const r of rs) { usd += altUsageUsd(r as never); n++; lastId = r.id; }
        if (rs.length < 1000) break;
      }
      lines.push(`- 昼の試験（${d0} の 8〜22時・DeepSeek）: ${n ? `⚠ $${usd.toFixed(2)}（${n}回）＝晩の上限の外で流れた（EXAM_DAY_HOLD）` : "0"}`, "");
    } catch (e) { sectionFail("昼の試験の行", e); }
    // 2026-11-26 作業員L（台帳 #799 ①）: 晩の煙の1問（係の印 conductor-marks/night-smoke-last.json・止めた晩は ⚠）
    try {
      const { smokeMorningLine, SMOKE_MARK_FILE } = await import("./lib/exam-night-smoke");
      const { examCacheRoot } = await import("./lib/llm-cassette");
      const { existsSync: ex, readFileSync: rf } = await import("node:fs");
      const p = `${examCacheRoot()}/conductor-marks/${SMOKE_MARK_FILE}`;
      lines.push(smokeMorningLine(ex(p) ? JSON.parse(rf(p, "utf8")) : null, now), "");
    } catch (e) { sectionFail("晩の煙の1問の行", e); }
  }

  // 2026-11-24 作業員L（台帳 #670・竹内さん 11/24: Claude の月の特典 $200・OpenAI $100）: 今月の API の使用額と月末の見込み（llm_usage_logs×llm-price）
  // 2026-12-24 作業員W2（台帳 #1625・竹内さんの決め e7fc620c・統括役 12/24「日の数は quality_daily metric='budget:month_sums'・scope='all' の前日の行との差」
  //   「朝の報告の今月の API の使用額も monthSums（maxPages 500）をやめて控えの最新の行を読む形に」）: 月の全部の行（最大50万行）を読む作りをやめ、
  //   毎時の控え（ops-anomaly が毎時0〜4分に、その日の1行を上書き）の最新の行を読む。日の数は前の日の行との差（区切りの日は差を取らずにその日の値・
  //   app/lib/spend-daily.ts）。試験＝全体−prod。手元の道具（env が local・route が script: でない）は prod に入るので、前の日の窓だけ llm_usage_logs を
  //   数えて本番から外す（全部の回だけ・数百行）。見込みは暦の月でなく区切り（10日）の窓で出す（前の monthSpendLine は暦の月の割合で、12/24 の Claude を
  //   「月末の見込み $219」と出した・区切りの終わり 1/10 の見込みは約 $355）。12/12・12/22・12/23 の1枚はこの節が無かった（読めずに黙って飛ばした）
  const spendRows: Array<{ metric: string; value: number; n: number | null }> = [];
  const dayCostRows: Array<{ day: string; metric: string; scope: string; value: number; n: number | null; detail: Record<string, unknown> }> = [];
  let healthSpendLs: Array<{ provider: string; spendUsd: number | string; forecastUsd: number | string; creditUsd?: number | string | null; overCredit?: boolean; paceForecastUsd?: number | null; paceUsd?: number | null; paceDays?: number | null; localDefault?: readonly string[] }> = []; // #817 ブレインの健康の費用（下の欄で使う）
  // 2026-12-31 作業員W2（#1625 ①）: ブレインの健康の「試験の費用」に渡す控えの差の試験の窓（実の払いと OpenAI の余りを分ける）。控えが読めなければ null＝回の記録の和で決める
  let examCostSplit: import("../app/lib/spend-daily").ExamCostWindow[] | null = null;
  try {
    const [{ BUDGET_SNAPSHOT_METRIC, addRow }, { readBudgetConfig, spendWindowStart, claudeMonthSpendUsd }, sd] = await Promise.all([import("../app/lib/llm-budget-route-server"), import("../app/lib/llm-budget-route"), import("../app/lib/spend-daily")]);
    // 2026-11-25 18:43 の 1枚で「LLM_BUDGET_ROUTE=off・Claude 142.29」と出た（手元の env で読んだ）→ 使用額と切り替えの名前は本番のスイッチの組（prod-env.json）で読む
    const { budgetEnvFrom, readBudgetProdEnv } = await import("./lib/budget-prod-env");
    const pe = readBudgetProdEnv();
    const be = budgetEnvFrom(process.env, pe?.env ?? null);
    const bc = readBudgetConfig(be.env, now);
    const { data: snap0, error: snapErr } = await sb.from("quality_daily").select("day, detail").eq("scope", "all").eq("metric", BUDGET_SNAPSHOT_METRIC).gte("day", jstDay(now - 10 * 86_400_000)).lte("day", jstDay(now)).order("day", { ascending: true }).limit(20);
    if (snapErr) throw new Error(`控え（budget:month_sums）が読めない: ${snapErr.message}`);
    const snaps = (snap0 ?? []) as import("../app/lib/spend-daily").SnapRow[];
    const latest = snaps[snaps.length - 1];
    if (!latest?.detail) throw new Error("控え（budget:month_sums）が10日分無い（ops-anomaly の毎時の控えが止まっていないか）");
    const y = jstDay(now - 86_400_000);
    const allDays = sd.dailySpendOf(snaps, { claudeFactor: bc.factor });
    const past = allDays.filter((x) => x.day <= y);
    const yd = past.find((x) => x.day === y) ?? null;
    // 2026-12-31 作業員W2（#1625 ①）: 昨日の控えから今朝の控えまでの差（今夜の試験の大半・22〜23時の分は昨日の窓）。同じ控えの行で数える（DB は読み足さない）
    const todayPart = allDays.find((x) => x.day > y) ?? null;
    examCostSplit = sd.examWindowsOf([yd, todayPart]);
    let tools: { usd: number; n: number } | null = null, examUse: import("../app/lib/spend-daily").ExamDayUse | null = null;
    if (!only && yd?.fromMs && yd.toMs) {
      // 手元の道具（env が local・route が script: でない）＝控えの prod に入る分。前の日の窓だけ（12/23 は 108回・12/24 は朝6時までに 156回）
      // 2026-12-25 統括役（合流・supabase-limit-guard）: limit(20000) は1回 1,000行で切れる＝1,000行ずつ回して読む（20,000行まで）
      const ydFromIso = new Date(yd.fromMs).toISOString(), ydToIso = new Date(yd.toMs).toISOString(); // 回して読む関数の中では yd の絞りが効かない＝先に字にする
      const { data: tl, error: te } = await fetchAllRowsResult((from, to) => sb.from("llm_usage_logs").select("model, route, input_uncached, cache_read, cache_write, cache_write_5m, cache_write_1h, output_tokens").gte("created_at", ydFromIso).lt("created_at", ydToIso).like("env", "local%").order("id").range(from, to), { max: 20000, label: "手元の道具（前の日）" });
      if (!te) {
        const acc = { claudeUsd: 0, openaiUsd: 0, deepseekUsd: 0 }; let n = 0;
        for (const r of (tl ?? []) as Array<Parameters<typeof addRow>[1] & { route?: string | null }>) { if (/^script:/.test(String(r.route ?? ""))) continue; addRow(acc, r); n++; }
        tools = { usd: Math.round((acc.claudeUsd * bc.factor + acc.openaiUsd + acc.deepseekUsd) * 100) / 100, n };
      }
      // 判断に使えた回（係の結果のファイル・audit-exam-unusable と同じ分け方・窓は控えの差と同じ）
      try {
        const [{ collectRunsIn }, { summarizeNight }] = await Promise.all([import("./audit-exam-unusable"), import("./lib/exam-unusable")]);
        const su = summarizeNight(y, collectRunsIn(yd.fromMs, yd.toMs), []);
        examUse = { runs: su.runs, usable: su.usable, unusableUsd: Math.round(su.usdUnusable * 100) / 100, usdAll: Math.round(su.usdAll * 100) / 100 };
      } catch { examUse = null; }
    }
    const d = latest.detail;
    const ageH = Number.isFinite(Number(d.at)) ? (now - Number(d.at)) / 3_600_000 : null;
    const useBase = spendWindowStart(bc, now).useBase;
    const claudeNow = claudeMonthSpendUsd(bc, { useBase, sinceUsd: Number(d.claudeUsd ?? 0) });
    // 2026-12-31 作業員W2（#1625 ②③）: 勢いは控えの差の直近 PACE_DAYS 日（7日では本番を OpenAI に回した後も Claude の勢いが残った）・
    //   OpenAI の枠と区切りは控えの行（本番が毎時書く openaiAllowanceUsd・key の OpenAI の始め）を正に・行に無い物だけ手元の既定（字で出す・悪いと決めない）
    const pace = (p: "claude" | "openai" | "deepseek") => sd.avgDaily(past, p, sd.PACE_DAYS);
    const paceN = Math.min(sd.PACE_DAYS, past.length); // 勢いを数えた日の数（控えの差が3日より少ない時はその数・朝の行の「直近N日」と物差しの n）
    const oaAl = sd.openaiAllowanceOf(d, { creditUsd: bc.openaiCreditUsd, resetDay: bc.openaiResetDay });
    const credits = [
      sd.creditStateOf({ provider: "Claude", spentUsd: claudeNow, creditUsd: bc.claudeCreditUsd, resetDay: bc.resetDay, nowMs: now, avgDailyUsd: pace("claude"), paceDays: paceN }),
      sd.creditStateOf({ provider: "OpenAI", spentUsd: Number(d.openaiUsd ?? 0), creditUsd: oaAl.creditUsd, resetDay: oaAl.resetDay, nowMs: now, avgDailyUsd: pace("openai"), paceDays: paceN, localDefault: oaAl.localDefault }),
      sd.creditStateOf({ provider: "DeepSeek", spentUsd: Number(d.deepseekUsd ?? 0), creditUsd: 0, resetDay: bc.resetDay, nowMs: now, avgDailyUsd: pace("deepseek"), paceDays: paceN }),
    ];
    healthSpendLs = credits.map((c) => ({ provider: c.provider, spendUsd: c.spentUsd, forecastUsd: c.forecastUsd, creditUsd: c.creditUsd, overCredit: sd.creditOverOf(c), paceForecastUsd: c.paceForecastUsd, paceUsd: c.avgDailyUsd, paceDays: c.paceDays, localDefault: c.localDefault }));
    const prodC = Number(d.prod?.claudeUsd ?? 0) * bc.factor, prodO = Number(d.prod?.openaiUsd ?? 0), prodD = Number(d.prod?.deepseekUsd ?? 0);
    const atJst = ageH == null ? "書いた時刻が無い" : `${new Date(Number(d.at) + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ")} JST の行`;
    if (!only || doCandidates) lines.push(`### API の費用（控え quality_daily の budget:month_sums・${atJst}${ageH != null && ageH > 3 ? `・⚠ 控えが ${Math.round(ageH)}時間古い（ops-anomaly の毎時の控えが止まっていないか）` : ""}・Console と合わない分は CLAUDE_COST_FACTOR）`,
      ...sd.spendMorningLines(yd, { tools, exam: examUse, credits }),
      // 2026-11-25 統括役の頼み: 本番（route が script: でない）と試験を分けて出す（前は混ぜて「本番のブレインは DeepSeek」と読み違えた）
      `- 区切りからの本番（試験を除く・手元の道具を含む）: Claude ${prodC.toFixed(2)}・OpenAI ${prodO.toFixed(2)}・DeepSeek ${prodD.toFixed(2)}／試験: Claude ${(Number(d.claudeUsd ?? 0) * bc.factor - prodC).toFixed(2)}・OpenAI ${(Number(d.openaiUsd ?? 0) - prodO).toFixed(2)}・DeepSeek ${(Number(d.deepseekUsd ?? 0) - prodD).toFixed(2)}（Claude は${useBase ? "基準" : "区切り"}より後の行だけ）`,
      `- 切り替え: LLM_BUDGET_ROUTE=${bc.mode}・線 ${bc.switchAtUsd == null ? "未設定" : `${bc.switchAtUsd}`}（${be.from === "prod" ? `本番のスイッチの組 ${pe?.hash.slice(0, 8)}・無い名前はコードの既定` : "⚠ 本番の控えが無く手元の env"}${be.dropped.length ? `・手元の env と違うので捨てた: ${be.dropped.join(" ")}` : ""}）`);
    // 2026-11-30 作業員A（竹内さんの決め 11/30「案だけ出す」・BUDGET_FORECAST_ADVICE・段階で読む・既定 off）: Claude の見込みが特典を越えそうな時だけ、線を前に動かす案を1行（線は自動で動かさない）
    try {
      const { stagedOn, STAGE_OFF } = await import("../app/lib/switch-stage");
      if (stagedOn("BUDGET_FORECAST_ADVICE", be.env, STAGE_OFF) && (!only || doCandidates)) {
        const { budgetForecastAdvice } = await import("./lib/budget-forecast-advice");
        // 2026-12-31 W2（#1625 ②）: 案も悪いの判定と同じ見込み（直近の勢いのまま・勢いが無ければ区切りの平均）で
        const c = credits[0]; const adv = budgetForecastAdvice({ provider: c.provider, spendUsd: c.spentUsd, forecastUsd: c.paceForecastUsd ?? c.forecastUsd, creditUsd: c.creditUsd, lineUsd: bc.switchAtUsd ?? null });
        if (adv.line) lines.push(adv.line);
      }
    } catch { /* 案は出さないだけ */ }
    // 2026-12-25 W1（#1677 ②・統括役 12/24 夜）: 影（PROVIDER_SHADOW）の費用は 12/10〜24 記録されていなかった＝記録の無い回を同じ要求の Claude の行から見積もる1行（幅つき）
    // 2026-12-25 統括役（合流）: W2 #1625 の控え（budget:month_sums）の形に合わせ、OpenAI の額は credits の OpenAI の行から読む（W1 の版は monthSums の ms.openaiUsd）
    try {
      const [{ loadShadowCostEstimate, shadowCostLine }, { openaiWindowStart }, { altPriceOf }] = await Promise.all([import("./lib/shadow-cost-estimate"), import("../app/lib/llm-budget-route"), import("../app/lib/llm-price")]);
      // 2026-12-31 W2（#1625 ③）: 影の見積もりの窓と枠も控えの行の区切りと枠（前は手元の既定＝12/01 からの窓・枠 $100 で「枠の 284%〜422%」と出た）
      const est = await loadShadowCostEstimate(sb as never, openaiWindowStart({ openaiResetDay: oaAl.resetDay }, now), altPriceOf(process.env.PROVIDER_SHADOW_MODEL_FOR_ESTIMATE ?? "gpt-6.2-sol"));
      const openaiNow = credits.find((c) => c.provider === "OpenAI")?.spentUsd ?? 0;
      if (est && (!only || doCandidates)) lines.push(shadowCostLine(est, { openaiUsd: openaiNow, allowanceUsd: oaAl.creditUsd }));
    } catch (e) { console.warn("[self-improve] 影の費用の見積もりを作れない:", e instanceof Error ? e.message : String(e)); }
    // 2026-12-25 W1（#1679・統括役 12/24 夜「回った後の場面ごとの一致を、朝の報告に出す1行」）: Claude の線を越えた後に OpenAI で動いた回数と、
    //   場面ごとの一致（見張りの verdict・番のブレインの相手で分ける・同じ場面の Claude と並べる）。段は本番のスイッチの組と表で読む。LLM なし
    // 2026-12-25 統括役（合流）: W2 #1625 の控えの形に合わせ、Claude の額は credits の Claude の行から読む（W1 の版は ls[0].spendUsd）
    try {
      const [{ loadOverLineMorning }, ol, { stageOn, loadRolloutOverrides }] = await Promise.all([import("./lib/over-line-morning"), import("../app/lib/budget-over-line"), import("../app/lib/rollout")]);
      const on = stageOn(ol.OVER_LINE_SWITCH, null, be.env, await loadRolloutOverrides(), { kind: "all" });
      const r = await loadOverLineMorning(sb as never, { nowMs: now, days: 7, on, claudeSpendUsd: credits.find((c) => c.provider === "Claude")?.spentUsd ?? 0, lineUsd: ol.overLineUsdOf(be.env, bc.claudeCreditUsd) });
      if (r && (!only || doCandidates)) lines.push(r.line);
    } catch (e) { console.warn("[self-improve] 線を越えた後の OpenAI の行を作れない:", e instanceof Error ? e.message : String(e)); }
    // 2026-12-31 W2（#1625 ②・統括役の決め B2）: 前の2つの名前（区切りからの額・区切りの平均の見込み）は今まで通り書き、直近の勢いのままの見込みを
    //   新しい名前 cost:*_month_pace_forecast_usd で足す（spend-daily の monthSpendRows・分野「費用」の物差しは domain-close と completeness がこちらを読む）
    for (const c of credits) spendRows.push(...sd.monthSpendRows(c));
    if (yd && !only) dayCostRows.push(sd.dayCostRow(yd, { tools, exam: examUse }));
  } catch (e) { sectionFail("API の使用額", e); }

  // 2026-12-24 作業員W2（台帳 #1631・統括役「晩ごとの DB の読みの数を quality_daily に記録」）: 前の晩（22〜9時 JST）の手元の係の子の DB の要求の数。
  //   db-throttle.cjs の数えの行（<exam-cache>/db-reads/<晩>.jsonl と途中の数 live/）を読むだけ（DB は読まない）。流れの点検の night_db_reads が読む
  const dbReadRows: Array<{ day: string; metric: string; scope: string; value: number; n: number | null; detail: Record<string, unknown> }> = [];
  try {
    const [dr, { examCacheRoot }] = await Promise.all([import("./lib/db-reads-night"), import("./lib/llm-cassette")]);
    const night = dr.lastNightKeyOf(now);
    const r = dr.nightDbReadsOf(dr.readDbReadLines(join(examCacheRoot(), "db-reads"), night), night);
    lines.push(dr.nightDbReadsLine(r.processes ? r : null, night));
    if (r.processes && !only) dbReadRows.push(dr.nightDbReadsRow(r, jstDay(now)));
  } catch (e) { sectionFail("夜の DB の読み", e); }

  // 2026-11-27 作業員A（#817・統括役の頼み「朝の1枚にブレインの健康」）: 今ある物差しを1つの欄に束ねる（新しく数えない）。悪い所→変わらない所→分からない所。
  //   悪い所は BRAIN_HEALTH_LEDGER=on かつ --write の時だけ台帳（work_items・origin=found_gap）に積む（既定 off・記録だけから・題で重ねない）
  if (!only || doCandidates) {
    try {
      const bh = await import("./lib/brain-health");
      const items: import("./lib/brain-health").HealthItem[] = [];
      const lk = coreRows.find((r) => r.metric === "core:linkage");
      if (lk) items.push(bh.shareItem({ label: "連携の地図のつながり（core:linkage）", pct: lk.value, n: lk.n }));
      // 効き: on の部品の前後比べ（switch-regress-watch・本番の鍵で版の記録を読む）と夜の見張りの最後の決定（cron_run_logs）
      try {
        const srw = await import("../app/lib/switch-regress-watch");
        const { data: vers } = await sb.from("brain_switch_versions").select("switches, first_seen_at").order("first_seen_at", { ascending: true }).limit(200);
        const { data: qd } = await fetchAllRowsResult((f, t) => sb.from("quality_daily").select("day, metric, scope, value, n, source").in("metric", [...srw.WATCH_METRICS]).gte("day", jstDay(now - 70 * 86_400_000)).order("id").range(f, t) /* 2026-11-29 作業員L: 1回 1,000行の上限で切れない（前は .limit(2000)） */);
        const watch = srw.groupByOnDay(srw.switchesToWatch(srw.switchOnDays((vers ?? []) as never), jstDay(now)));
        items.push(...bh.regressItems(watch.map((w) => srw.decideSwitchRegress({ ...w, rows: (qd ?? []) as never, todayYmd: jstDay(now) }))));
      } catch (e) { items.push({ area: "効き", label: "on の部品の前後比べ", status: "unknown", owner: "作業員A", why: `読めない（${e instanceof Error ? e.message.slice(0, 60) : e}）` }); }
      try {
        const { data: rw } = await sb.from("cron_run_logs").select("result_json").eq("cron_name", "rollout-watch").order("started_at", { ascending: false }).limit(1);
        const ds = ((rw?.[0] as { result_json?: { decisions?: unknown[] } } | undefined)?.result_json?.decisions ?? []) as never[];
        if (ds.length) items.push(...bh.rolloutItems(ds));
        else items.push({ area: "効き", label: "段階の夜の見張り（rollout-watch）", status: "unknown", owner: "作業員A", why: "最後の回の決定が無い（ROLLOUT_WATCH が off か、見張る段が無い）" });
      } catch { /* 見張りの記録なし */ }
      // 2026-11-27 作業員L（A の頼み）: 前の晩の組の届きの関所（dictReachGate・辞書の手の印で）を届きの欄へ・晩の空き枠の行を費用の欄へ
      try {
        const de = await import("./build-exam-dictionary"); const { dictReachGate } = await import("./lib/exam-dictionary"); const { examCacheRoot } = await import("./lib/llm-cassette");
        const dict = de.loadExamDictionary();
        if (dict) {
          const jobs = de.nightJobsOf(`${examCacheRoot()}/exam-queue/results`, 1);
          // 2026-12-04 作業員D（朝の1枚の 0/N 16件の共通の元）: 答えの行は依頼の作業ツリーに書かれる＝自分の作業ツリーだけ読むと、
          //   他の作業ツリー（a-aix-1123・l2-karte-1202 等）で流れた組の行が見つからず「届かず 0/N」になっていた（例 CUSTOMER_KARTE は本当は 3/3）。
          //   依頼の cwd（exam-queue/done）を label で引き、その作業ツリーの results も読む（自分の作業ツリーが先）。戻す EXAM_REACH_JOB_CWD=off
          const cwdOf = (process.env.EXAM_REACH_JOB_CWD ?? "").trim().toLowerCase() === "off" ? new Map<string, string>() : de.jobCwdsOf(`${examCacheRoot()}/exam-queue`);
          const rowsOf = new Map(de.readRunsWithMarks(join(process.cwd(), "scripts", "brain-exam", "results")).runs.map((r) => [r.label, r.rowsFull]));
          for (const cwd of new Set(jobs.map((j) => cwdOf.get(j.label)).filter((x): x is string => !!x))) {
            try { for (const r of de.readRunsWithMarks(join(cwd, "scripts", "brain-exam", "results")).runs) if (!rowsOf.has(r.label)) rowsOf.set(r.label, r.rowsFull); } catch { /* 作業ツリーが無い（消した）時は飛ばす */ }
          }
          const reach: Array<{ sw: string; verdict: "比べる" | "届かず" | "印なし"; reached: number; targets: number }> = [];
          for (const j of jobs) { const targets = j.ids.filter((x) => !j.guards.includes(x)); for (const sw of j.switches) { const g = dictReachGate(dict, sw, rowsOf.get(j.label) ?? [], targets, Math.max(1, Math.min(3, targets.length))); /* 2026-12-04 作業員D: 目当ての問題が3より少ない組（1問だけの依頼）は全部届けば「比べる」（前は 1/1 でも届かず） */ reach.push({ sw: `${sw}（${j.label}）`, verdict: g.verdict, reached: g.reached.length, targets: targets.length }); } }
          items.push(...bh.reachItems(reach));
          // 2026-11-30 作業員A（#683・統括役の決め: 1週間は記録だけ）: 材料の目録からの推定（matEffect）と L の印の推定が食い違うスイッチ（あれば1行）
          { const mf = await import("./lib/exam-material-effect"); const why = mf.matMarkDisagreeWhy(mf.matMarkDisagreements(dict.switches)); if (why) items.push({ area: "届き", label: "材料の目録と印の推定の食い違い", status: "unknown", owner: "作業員A", why }); }
        } else items.push({ area: "届き", label: "辞書の届きの関所", status: "unknown", owner: "作業員L", why: "試験の辞書が無い（build-exam-dictionary を先に）" });
      } catch (e) { items.push({ area: "届き", label: "辞書の届きの関所", status: "unknown", owner: "作業員L", why: `読めない（${e instanceof Error ? e.message.slice(0, 60) : e}）` }); }
      items.push(...bh.examCostItems({ runs: runs.length, costUsd: cost, worseLabels: worse.map((r) => r.label), capacityLine: nightCapLine, split: examCostSplit }), ...bh.spendItems(healthSpendLs));
      // 2026-11-27 作業員A（#687）: 地図の木の毎晩の数え直し（scripts/nightly-scene-tree.ts --write が書く quality_daily の tree:*）の今の晩と前の晩
      try {
        const { data: tq } = await sb.from("quality_daily").select("day, metric, value, n, detail").in("metric", ["tree:dead_end_nogoal", "tree:agree"]).eq("scope", "takeuchi").order("day", { ascending: false }).limit(8);
        const rowsT = (tq ?? []) as Array<{ day: string; metric: string; value: number | null; detail: { weakest?: { key: string; agreePct: number | null; cause: string } } | null }>;
        const dead = rowsT.filter((r) => r.metric === "tree:dead_end_nogoal");
        items.push(bh.countItem({ area: "行き止まり", label: "地図の申込への道が無い節（#804・#687）", now: dead[0]?.value ?? null, prev: dead[1]?.value ?? null, owner: "作業員A", noRecordWhy: "毎晩の数え直し（nightly-scene-tree --write）がまだ回っていない", next: "増えた節の番を実物で読む" }));
        const wk = rowsT.find((r) => r.metric === "tree:agree")?.detail?.weakest;
        if (wk) items.push({ area: "行き止まり", label: `地図の一番弱い節: ${wk.key}`, status: "bad", owner: "作業員A", why: `一致 ${wk.agreePct ?? "—"}%・見込み ${wk.cause}`, next: "この節の番を実物で読み、原因を3つで確かめる（#687）" });
      } catch { items.push(bh.countItem({ area: "行き止まり", label: "地図の行き止まりの節（#804）", now: null, noRecordWhy: "quality_daily を読めない" })); }
      items.push(bh.countItem({ area: "答え漏れ", label: "まだ答えていない事（#814）", now: null, noRecordWhy: "UNANSWERED_ASKS_LINE が off（on の後に material_marks.unanswered で数える）" }));
      lines.push(...bh.brainHealthLines(items));
      // 2026-11-27 作業員A（#823 ③）: 試験を寄せる場面の順位（毎晩の audit-exam-focus-scenes --write が書いた1行・費用0）
      try { const { data: ef } = await sb.from("quality_daily").select("detail").eq("metric", "exam_focus:top").order("day", { ascending: false }).limit(1); const ln = ((ef?.[0] as { detail?: { line?: string } } | undefined)?.detail?.line) ?? null; lines.push(ln ?? "- 試験を寄せる場面: まだ数えていない（毎晩の audit-exam-focus-scenes）"); } catch { /* 読めなければ出さない */ }
      const healthBlank = lines.length; // 2026-12-31 統括役（#2162）: 閉じた数の1行をこの欄の終わりに入れる所
      lines.push("");
      if (flag("write") && bh.brainHealthLedgerOn()) {
        const { data: openH } = await sb.from("work_items").select("id, title, created_at, origin, next_step").like("title", "ブレインの健康: %").not("stage", "in", "(done,dropped)").limit(300);
        const openRows = (openH ?? []) as Array<{ id: number; title: string; created_at: string | null; origin: string | null; next_step: string | null }>;
        // 2026-12-31 統括役（台帳 #2162・柱9）: 点検が出さなくなった自分の行を閉じてから足す（足すだけで閉じる手が無く、12/31 の朝に 52本のうち 48本が今の点検に出ないまま残っていた）。
        //   決まりは brain-health.brainHealthLedgerClose（純関数）。前の next_step は消さずに上に1行（done は「点検で緑に戻った（」＝4点の門 #1601 の点検が自分で閉じた印・dropped は「閉じた理由:」）。止める BRAIN_HEALTH_LEDGER_CLOSE=off
        const closedIds = new Set<number>();
        if (bh.brainHealthCloseOn()) {
          const at = new Date(), stamp = new Date(at.getTime() + 9 * 3_600_000).toISOString().slice(5, 16).replace("-", "/").replace("T", " ");
          for (const c of bh.brainHealthLedgerClose(items, openRows, at.getTime())) {
            const prev = openRows.find((r) => r.id === c.id)?.next_step ?? "";
            const { error: ce } = await sb.from("work_items").update({ stage: c.stage, done_at: at.toISOString(), progress_at: at.toISOString(), next_step: `${c.stage === "done" ? `点検で緑に戻った（${stamp}・朝の自己改善・#2162）: ${c.why}` : `[${stamp} 朝の自己改善] 閉じた理由: ${c.why}（#2162・作った点検が自分で閉じる）`}\n${prev}`.slice(0, 4000) }).eq("id", c.id).not("stage", "in", "(done,dropped)");
            if (!ce) closedIds.add(c.id);
          }
          lines.splice(healthBlank, 0, `- ブレインの健康の行を閉じた ${closedIds.size}（今朝の点検で悪くない・一番弱い節が変わった・点検に出なくなって ${bh.HEALTH_CLOSE_MIN_AGE_DAYS}日以上・#2162）`);
        }
        for (const r of bh.brainHealthLedger(items, openRows.filter((x) => !closedIds.has(x.id)).map((x) => x.title))) ledger.push({ title: r.title, owner: r.owner, next: r.next, area: r.area, priority: r.priority });
      }
    } catch (e) { sectionFail("ブレインの健康の欄", e); }
  }

  // 3 組む
  const gaps = [...coreFix.map((x) => `芯: ${x}`), ...growthFix.map((x) => `伸びしろ: ${x}`), ...outs.flatMap((o) => o.gaps.map((g) => `${POINTER_KIND_JA[o.kind]}: ${g.title}`))];
  const examPtr = await pointersForExam(sb).catch(() => []);
  const { data: passed } = await sb.from("work_items").select("id,switch_name,priority,owner").eq("stage", "passed").order("priority", { ascending: true, nullsFirst: false }).limit(10);
  const { data: testing } = await sb.from("work_items").select("id,switch_name,priority,owner").eq("stage", "testing").not("switch_name", "is", null).order("priority", { ascending: true, nullsFirst: false }).limit(10);
  const { data: oq } = await sb.from("owner_questions").select("id,topic,question,recommended,priority").eq("status", "open").eq("kind", "question").order("priority", { ascending: true }).limit(5);
  const drafts = pointers.filter((p) => p.kb_draft);
  if (doCandidates) lines.push("## 3. 組む",
    `### ① 直しの候補（点検の穴・${gaps.length}）`, ...gaps.slice(0, 10).map((g) => `- ${g}`),
    `### ② 今夜の試験の候補`,
    `- 指摘の直し中で問題のある行: ${examPtr.length ? examPtr.map((p) => `P${p.id}（${p.exam_qids.join(",")}）`).join("・") : "なし"}`,
    `- 試験中のスイッチ: ${((testing ?? []) as Array<{ id: number; switch_name: string; owner: string | null }>).map((r) => `#${r.id} ${r.switch_name}（${currentOwnerOf(r.owner)}）`).join("・") || "なし"}`,
    `### ③ on の候補（悪化0 済み）`, ...((passed ?? []) as Array<{ id: number; switch_name: string | null; owner: string | null }>).map((r) => `- #${r.id} ${r.switch_name ?? "-"}（${currentOwnerOf(r.owner)}）`),
    `### ④ 竹内さんへの確認（open ${((oq ?? []) as unknown[]).length}件の上位・KB の下書き ${drafts.length}）`,
    ...((oq ?? []) as Array<{ topic: string; question: string; recommended: string | null }>).map((q) => `- ${q.topic}: ${q.question.slice(0, 60)}${q.recommended ? `（推奨: ${q.recommended.slice(0, 40)}）` : ""}`),
    ...drafts.slice(0, 5).map((p) => `- 下書き P${p.id}: ${String(p.kb_draft).slice(0, 80)}`), "",
    "## 4. 次に何をなぜ（決まった計算）",
    `- 重点の型「${POINTER_KIND_JA[(kinds[0] ?? "other") as PointerKind] ?? "-"}」の穴から直す（竹内さんの指摘の重みが一番大きい${kindTopNote}）`,
    `- 本番の一致が前の日より下がった物差しがあれば、その日の on のコミットを先に疑う（③の on は一致の線が戻ってから）`, ...(linkNextWhy ? [linkNextWhy] : []));
  // 2026-11-28 作業員L（台帳 #473 の 作業員の割り振り）: 組んだ物を誰が次に取るか（持ち主ごとに todo/building を priority の小さい順・止まっている・次の手が空・芯の直しの宛先）
  if (doCandidates) {
    // 2026-12-25 作業員W2（KB 4dfe36db と同じ型・.limit(1000) は 1,000行で静かに切れる）: todo/building は 502行（12/25・開いた行の全部は 1,078 でもう切れていた・この7日に新しく開いた行 271）＝1,000 を超える前に id の並びで全部読む
    const { data: openWi, error: owe } = await fetchAllRowsResult((a, b) => sb.from("work_items").select("id,title,owner,stage,priority,updated_at,next_step,switch_name,blocker").in("stage", ["todo", "building"]).order("id").range(a, b), { label: "worker-assign open" });
    if (owe) lines.push(`### 作業員ごとの割り振り`, `- 台帳が読めない: ${owe.message}`);
    // 2026-12-25 作業員W2: 持ち主の表のずれ（開いた行の持ち主なのに live-owner の表に無い名前）を割り振りの頭に1行（ownerTableDrift・#1601 ④）
    else { const { workerPlans, workerPlanLines, ownerTableDrift } = await import("./lib/worker-assign"); const wi = (openWi ?? []) as import("./lib/worker-assign").AssignItem[]; lines.push(...workerPlanLines(workerPlans(wi, coreFix, now), now, ownerTableDrift(wi))); }
  }

  // 2026-12-07 作業員C: off の棚卸しの節（4つの分け・値打ちの上位・今夜の口の案）と quality_daily core:off_backlog（明日の「前日 ±」の元）
  if (offBl) {
    lines.push("", ...offBl.m.offBacklogLines(offBl.r, 8), "");
    if (flag("write")) {
      const { error } = await sb.from("quality_daily").upsert({ day: offBl.r.day, metric: "core:off_backlog", scope: "all", value: offBl.r.head.remaining, n: offBl.r.verdicts.length, source: "scripts/self-improve.ts（off の棚卸し・scripts/off-backlog.ts）", detail: offBl.r.counts }, { onConflict: "day,metric,scope" });
      if (error) console.error(`quality_daily core:off_backlog は書けず: ${error.message}`);
    }
  }
  // 2027-01-02 作業員W2（#2253 の4歩目・統括役の決め 問3＝ア）: on にする前の関所（作ったまま off の6つの点検）の数を朝の1枚に・quality_daily core:on_ready（--write の時だけ）
  //   数える道は scripts/on-ready.ts の runOnReady（台本と同じ）・off の棚卸し（offBl.r）を使い回す。① の正解の時点は既定で読む（お客様の番ごとに30通までの軽い読み・止める SELF_IMPROVE_ON_READY_TIMING=off）
  //   ⑥ の元は <exam-cache>/on-ready-st2.json（別の置き場は SELF_IMPROVE_ON_READY_ST2）・無ければ ⑥ は全部「分からない」＝value は 0（⑥ を除く数は detail）。止める SELF_IMPROVE_ON_READY=off
  if (offBl && (process.env.SELF_IMPROVE_ON_READY ?? "").trim().toLowerCase() !== "off") {
    try {
      const [{ runOnReady }, { onReadySheetLines, onReadyDailyRow }, { examCacheRoot }] = await Promise.all([import("./on-ready"), import("./lib/on-ready"), import("./lib/llm-cassette")]);
      const st2Env = (process.env.SELF_IMPROVE_ON_READY_ST2 ?? "").trim();
      const st2File = st2Env || join(examCacheRoot(), "on-ready-st2.json");
      const timing = (process.env.SELF_IMPROVE_ON_READY_TIMING ?? "").trim().toLowerCase() !== "off";
      const r = await runOnReady(sb, { off: offBl.r, st2File: existsSync(st2File) ? st2File : null, timing });
      const info = { readyExceptSt2: r.readyExceptSt2, st2Source: r.st2Rows ? (st2Env ? "SELF_IMPROVE_ON_READY_ST2" : "exam-cache/on-ready-st2.json") : null, timing: r.timing };
      lines.push(...onReadySheetLines(r.b, info), "");
      if (flag("write")) {
        const { error } = await sb.from("quality_daily").upsert(onReadyDailyRow(r.b, { ...info, day: r.day }), { onConflict: "day,metric,scope" });
        if (error) console.error(`quality_daily core:on_ready は書けず: ${error.message}`);
      }
    } catch (e) { sectionFail("on にする前の関所", e); }
  }

  // 2026-12-24 作業員W2（#1625）: 落ちた節（「- 名前: 失敗（…）」等の行）を拾ってその回の記録に残す・1枚にもまとめて1行
  const { sectionFailsOfLines } = await import("./lib/stall-detectors");
  const sectionFails = sectionFailsOfLines(lines);
  if (sectionFails.length) lines.push("", `### 落ちた節（${sectionFails.length}・この回の記録 cron_run_logs の sectionFails・2回続けば流れの点検 self_improve_sections が赤）`, `- ${sectionFails.join("・")}`, "");
  // 2026-11-23 作業員N2（台帳 #473・統括役の頼み）: 竹内さんが朝に読む順に並べ直す（中身は変えない・止める SELF_IMPROVE_SHEET_ORDER=off）
  const sheet = (process.env.SELF_IMPROVE_SHEET_ORDER ?? "").trim().toLowerCase() === "off" ? lines : orderSheetLines(lines);
  const md = sheet.join("\n") + "\n";
  const out = arg("out", `${MEMORY_DIR}/${day}.md`);
  if (flag("write")) {
    if (!only) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, md); }
    const rows = [
      { day, metric: "reply_match", scope: "takeuchi", value: mTk.match, n: mTk.n }, { day, metric: "reply_match", scope: "all", value: mAll.match, n: mAll.n },
      { day, metric: "aix_first_match", scope: "takeuchi", value: mMain.firstTk.rate, n: mMain.firstTk.n }, { day, metric: "aix_first_match", scope: "all", value: mMain.firstAll.rate, n: mMain.firstAll.n },
      ...spendRows.map((r) => ({ day: jstDay(now), metric: r.metric, scope: "all", value: r.value, n: r.n })),
      ...intakeReachRows.map((r) => ({ day: jstDay(now), metric: r.metric, scope: "all", value: r.value, n: r.n })),
      { day, metric: "exam_cost_usd", scope: "all", value: cost, n: runs.length }, { day, metric: "exam_worse_runs", scope: "all", value: worse.length, n: runs.length },
      // 2026-12-24 作業員W2（#1625）: 前の日の費用（控えの差・合計／本番／試験／手元の道具／判断に使えた回）と、この回の落ちた節
      ...dayCostRows,
      // 2026-12-24 作業員W2（#1631）: 前の晩の手元の DB の要求（value＝一番多い1時間・n＝晩の窓の合計）
      ...dbReadRows,
      ...(!only ? [{ day: jstDay(now), metric: "self_improve:section_fail", scope: "all", value: sectionFails.length, n: null, detail: { names: sectionFails } }] : []),
      // 2026-12-25 作業員W2（#1695 ③）: 数える点検の無い型（isStubCheck）は 0 でなく空（null）＝「穴が無い」と読ませない（check_gaps:link_broken は毎日 0 だった）
      ...outs.map((o) => ({ day, metric: `check_gaps:${o.kind}`, scope: "all", value: isStubCheck(o) ? null : o.gaps.length, n: null })),
      // 2026-11-23 作業員N2（統括役の頼み）: 穴のまとまりの数（上）は残し、まとまりが表す行の数を並べる（not_subdivided の 8 は地図の7行＋設計知見 89行＋欄4つ）
      ...outs.map((o) => ({ day, metric: `check_gaps_rows:${o.kind}`, scope: "all", value: isStubCheck(o) ? null : gapRowsOf(o.gaps), n: isStubCheck(o) ? null : o.gaps.length })),
      // 2026-12-25 作業員W2（#1695 ③）: 重点の型の台帳の数（pointer_kind:<型>＝数・n は線／pointer_kind:focus_over＝上位のうち線を超えた型の数）
      ...kindQd,
      ...growthRows.map((r) => ({ day, metric: r.metric, scope: r.key === "writer_link" ? "all" : "takeuchi", value: r.value, n: r.n })),
      ...Object.entries(ed.features).map(([k, n]) => ({ day, metric: `growth:pickup_edit_feature:${k}`, scope: "takeuchi", value: n, n: null })),
      ...coreRows.map((r) => ({ day: jstDay(now), metric: r.metric, scope: "all", value: r.value, n: r.n })),
      // 2027-01-01 統括役（#2234）: 放置の地図（backlog:<行列>）
      ...backlogRows,
      ...puRows.map((r) => ({ day: jstDay(now - 86_400_000), metric: r.metric, scope: "all", value: r.value, n: r.n })),
      ...fillRows.map((r) => ({ day: jstDay(now), metric: r.metric, scope: "all", value: r.value, n: r.n, ...(r.detail ? { detail: r.detail } : {}) })),
      ...flexRows.map((r) => ({ day: jstDay(now), metric: r.metric, scope: "takeuchi", value: r.value, n: r.n, ...(r.detail ? { detail: r.detail } : {}) })),
      ...foundRows.map((r) => ({ day: jstDay(now), metric: r.metric, scope: "all", value: r.value, n: r.n })),
      ...wmRows.map((r) => ({ day: jstDay(now), metric: r.metric, scope: r.scope, value: r.value, n: r.n, ...(r.detail ? { detail: r.detail } : {}) })),
      ...avRows.map((r) => ({ day: jstDay(now - 86_400_000), metric: r.metric, scope: "all", value: r.value, n: r.n })),
      ...(cd ? [{ day, metric: "growth:combo:AIX→返信の外れ", scope: "takeuchi", value: cd.aixToReply, n: cd.n }, { day, metric: "growth:combo:返信→AIX の外れ", scope: "takeuchi", value: cd.replyToAix, n: cd.n }, { day, metric: "growth:combo:2つ目の AIX の取りこぼし", scope: "takeuchi", value: cd.secondAixMiss, n: cd.n }, ...Object.entries(cd.aixToReplyByKind).map(([k, v]) => ({ day, metric: `growth:combo:AIX→返信の外れ:${k}`, scope: "takeuchi", value: v, n: cd.n })),
        // 2026-11-22 作業員N2（作業員M の頼み・台帳 #520）: 要件の帳面の分け（combo-daily の同じ番・14日・記録なしは分母外）。合うは合う率（%）
        { day, metric: "growth:ask:取りこぼし", scope: "takeuchi", value: cd.ask.取りこぼし, n: cd.ask.n }, { day, metric: "growth:ask:重ね", scope: "takeuchi", value: cd.ask.重ね, n: cd.ask.n },
        { day, metric: "growth:ask:取り違え", scope: "takeuchi", value: cd.ask.取り違え, n: cd.ask.n }, { day, metric: "growth:ask:合う", scope: "takeuchi", value: cd.ask.合う率, n: cd.ask.n }] : []),
      // 2026-12-24 作業員W1（#1600）: 竹内さんの考えの当たり（C 確かめ・14日の窓・detail に SE・PDCA の段・おすすめあり／なし）
      ...ownerModelQd,
      // 2026-12-24 作業員W1（#1634／#1600）: 返信の完成の目安（28日・番の数で重み・detail に SE・判定の状態）。名前が reply_match で始まるので --only=core と doMetrics の外では書かない
      ...completionQd,
    ].filter((r) => (r.metric.startsWith("core:") ? doCore : true) && (doMetrics || r.metric.startsWith("core:") || !/^(?:reply_match|aix_first_match|growth:|owner_model:)/.test(r.metric)) && (doChecks || !/^check_gaps(?:_rows)?:/.test(r.metric)) && (!only || only === "metrics" || !/^exam_/.test(r.metric) || doCandidates))
     .filter((r) => !only || only === "metrics" || (only === "core" && r.metric.startsWith("core:")))
     .map((r) => ({ ...r, source: only ? `scripts/self-improve.ts --only=${only}` : "scripts/self-improve.ts" }));
    if (rows.length) { const { error } = await sb.from("quality_daily").upsert(rows, { onConflict: "day,metric,scope" }); if (error) throw new Error(`quality_daily: ${error.message}`); }
    if (mapQd.length) { const { error } = await sb.from("quality_daily").upsert(mapQd.map((r) => ({ ...r, source: "scripts/self-improve.ts（芯 ⑤ 地図・#610）" })), { onConflict: "day,metric,scope" }); if (error) console.log(`quality_daily（地図）: ${error.message}`); }
    if (ledger.length) { const added = await addFoundGaps(sb, ledger, "self-improve").catch(() => []); if (added.length) console.log(`台帳に足した（穴の型③〜⑤）${added.length}行: #${added.join("・#")}`); }
    // 2026-12-26 統括役（#1837 ①・KB e237c114）: 足した行も夜の道具が作った行も柱の外に生まれる → 朝のうちに柱の列へ（3時間ごとの流れの点検と同じ関数）
    // 2026-12-26 統括役（#1837 ③・KB e237c114）: 弱い所の表の直近に出た物を分野ごとの束にして柱の列へ（表は読むだけ・fixed にしない）
    try { const wb = await import("./lib/weakness-bridge-run"); console.log(wb.weakBridgeLine(await wb.syncWeaknessBundles(sb))); } catch (e) { console.log(`- 弱い所の表の結び: 落ちた（${e instanceof Error ? e.message : String(e)}）`); }
    try { const pi = await import("./lib/pillar-intake-run"); const { intakeLine } = await import("./lib/pillar-intake"); console.log(intakeLine(await pi.intakeFloating(sb))); } catch (e) { console.log(`- 柱の自動の入口: 落ちた（${e instanceof Error ? e.message : String(e)}）`); }
    // 2026-12-26 統括役（#1837 ④・#1881 ①・KB 931ffc7f）: 入口の後に柱の列の自動の帯を点（第2の竹内の仕事の重み＋決めの重さ）の順に並べ直す（書くのは pillar_order だけ）
    try { const pr = await import("./lib/pillar-rank-run"); console.log(pr.rankLine(await pr.rankPillars(sb))); } catch (e) { console.log(`- 柱の列の並べ: 落ちた（${e instanceof Error ? e.message : String(e)}）`); }
    // 2026-12-26 統括役（#1881 ③・KB 931ffc7f・07f2cbfa）: 並べた後の柱の今と次2本に、作業の前に読む決まり（設計知見の RAG・P0/P1 の上位）を1行（7日のうちに付けた行は引かない）
    try { const pl = await import("./lib/pillar-rules-run"); console.log(pl.rulesLine(await pl.markPillarHeads(sb))); } catch (e) { console.log(`- 作業の前に読む決まり: 落ちた（${e instanceof Error ? e.message : String(e)}）`); }
    await sb.from("cron_run_logs").insert({ cron_name: "self-improve", started_at: new Date(now).toISOString(), finished_at: new Date().toISOString(), ok: true, result_json: { day, only: only || null, focus, match: mMain, gaps: gaps.length, exam: { runs: runs.length, cost, worse: worse.length, tsc: erWin.tsc, backfill: erWin.backfill }, sectionFails, file: out } });
    console.log(`書いた: ${only ? `--only=${only}` : out}・quality_daily ${rows.length}行・cron_run_logs`);
  }
  console.log(md);
}

if (process.argv[1]?.endsWith("self-improve.ts")) main().catch(async (e) => {
  const msg = e instanceof Error ? e.message : String(e);
  if (flag("write")) await sb.from("cron_run_logs").insert({ cron_name: "self-improve", started_at: new Date().toISOString(), finished_at: new Date().toISOString(), ok: false, error_message: msg.slice(0, 500) });
  console.error(msg); process.exit(1);
});
