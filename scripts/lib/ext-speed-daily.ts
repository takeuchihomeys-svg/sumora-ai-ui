// scripts/lib/ext-speed-daily.ts — 拡張の判定の秒（サーバーの側）とブレインの材料の時間切れを日ごとに数える（純関数・LLM なし・DB なし）
//
// 2026-12-23 作業員W2（台帳 #1481・竹内さん「他に何か改善できるとこあるんやったら、ちゃんと土台整えて改善する」「質が悪くなったりしたら一番あかん」）:
//   速くする直し（LIST_PAGE_PARALLEL・JUDGE_PARALLEL_LOAD・物件検索の口の sin1）の前と後を、毎朝同じ物差しで見るための数。
//   ・ext:judge_srv_ms … 拡張が受けた判定（POST /api/property-brain/judge）のサーバーの秒。search_audits の steps の
//       dl:one_send_ms（1件ごと・「判定6.2s(srv5.6s) 送り…」）の srv が本体。dl:api_wait（2秒以上か失敗だけ・「judge 6.2s ok srv5.6s」）は遅い回の数として別に数える
//   ・brain:material_timeout:near_opinion … ブレインの入口の「近い番の意見」が時間切れになった番の割合。
//       brain_decision_logs の digest.nop（meta.near_opinion の頭60字）が "timeout" の番 ÷ nop のある番（brain-core 4395 行: 時間切れは "timeout" と残す）
//   ・brain:material_timeout:overdue … 期日超えの約束の読み（入口の統括・conductor-overdue-promises）が待ちの上限で切れた番の割合。
//       12/23 まで timedOut は console だけだった→ 切れた番に material_marks.overdue_timeout=1（markOverdueTimeout・digest の mtk に入る）。分母は入口の統括が回った番（digest の ci）。
//       印が出る版より前の日は 0 と区別できない＝その日に切れた番があるか、前の日に行がある時だけ書く（"0" と「数えていない」を混ぜない）
//   ・brain:material_timeout:near_opinion_clock … 2026-12-26 作業員W1（台帳 #1789・記録だけ）: 上の near_opinion のうち時計で切れた番だけの割合（分母は同じ＝nop のある番）。
//       nop "timeout" には、時計の前に読みが空で返った番（申込の線の内側 cut・状況の文 sit・埋め込み emb・近さの引き rpc・例外 err）が混ざっていた（30日 769 のうち 248 は線の内側）。
//       先に終えた側は digest.noe（app/lib/near-opinion-end.ts）。near_opinion の数は今まで通り nop だけで数える＝変わらない。
//       noe の無い時間切れ（出しより前の記録）が1つでも残る日は書かない（"0" と「数えていない」を混ぜない）
import { pct } from "./ext-heavy-metrics";
import { nearOpinionEndCounts, nearOpinionNullTotal, type NearOpinionEndCounts } from "../../app/lib/near-opinion-end";

export type SpeedStep = { k?: string; d?: string };

/** dl:one_send_ms の文の srv（ms）。「判定6.2s(srv5.6s) 送り1.0s」→ 5600。srv が無い（古い版・失敗）は null */
export function judgeSrvFromOneSend(d: string | null | undefined): number | null {
  const m = String(d ?? "").match(/\(srv([0-9]+(?:\.[0-9]+)?)s\)/);
  return m ? Math.round(Number(m[1]) * 1000) : null;
}
/** dl:api_wait の行の judge の srv（ms）。「judge 6.2s ok srv5.6s | pending 3.1s ok」→ [5600]。srv の無い judge（時間切れ・失敗）は数えない */
export function judgeSrvFromApiWait(d: string | null | undefined): number[] {
  const out: number[] = [];
  for (const part of String(d ?? "").split("|")) {
    const m = part.trim().match(/^judge\s+[0-9.]+s\s+\S+\s+srv([0-9]+(?:\.[0-9]+)?)s/);
    if (m) out.push(Math.round(Number(m[1]) * 1000));
  }
  return out;
}

export type JudgeSrvDaily = { n: number; p50: number | null; p90: number | null; max: number | null; apiWaitN: number; apiWaitP50: number | null };
/** 1日の検索の回（steps）から判定のサーバーの秒の中央値・上位1割（p90）・一番遅い回 */
export function judgeSrvDaily(rows: ReadonlyArray<{ steps?: SpeedStep[] | null }>): JudgeSrvDaily {
  const one: number[] = [], wait: number[] = [];
  for (const r of rows) for (const s of r.steps ?? []) {
    const k = String(s.k ?? "");
    if (k === "dl:one_send_ms") { const v = judgeSrvFromOneSend(s.d); if (v != null) one.push(v); }
    else if (k === "dl:api_wait") wait.push(...judgeSrvFromApiWait(s.d));
  }
  return { n: one.length, p50: pct(one, 0.5), p90: pct(one, 0.9), max: one.length ? Math.max(...one) : null, apiWaitN: wait.length, apiWaitP50: pct(wait, 0.5) };
}

export type MaterialTimeoutDaily = { total: number; timeout: number; share: number | null };
/** digest.nop の並びから、時間切れ（"timeout"）の番の割合（%・小数1桁）。nop の無い番（意見を読まない番）は数えない */
export function nearOpinionTimeoutDaily(nops: ReadonlyArray<string | null | undefined>): MaterialTimeoutDaily {
  const got = nops.filter((x): x is string => typeof x === "string" && x.length > 0);
  const timeout = got.filter((x) => x === "timeout").length;
  return { total: got.length, timeout, share: got.length ? Math.round((timeout / got.length) * 1000) / 10 : null };
}

export type NearClockDaily = { total: number; ends: NearOpinionEndCounts; live: boolean; share: number | null };
/** 2026-12-26 作業員W1（#1789）: 時計で切れた番だけの割合（%・小数1桁）。分母は nearOpinionTimeoutDaily と同じ（nop のある番）。
 *  share は時間切れの番が全部 noe（先に終えた側）を持つ時だけ（時間切れ 0 の日は 0%）。live＝その日に noe が1つでもある */
export function nearOpinionClockDaily(rows: ReadonlyArray<{ nop?: string | null; noe?: string | null }>): NearClockDaily {
  const total = rows.filter((r) => typeof r.nop === "string" && r.nop.length > 0).length;
  const ends = nearOpinionEndCounts(rows);
  const live = rows.some((r) => typeof r.noe === "string" && r.noe.trim().length > 0);
  return { total, ends, live, share: total > 0 && ends.noMark === 0 ? Math.round((ends.clock / total) * 1000) / 10 : null };
}

/** digest の ci（入口の統括が回った番）と mtk（material_marks の鍵の並び）から、期日超えの約束の読みが切れた番の割合（%・小数1桁）。
 *  分母は ci のある番（mtk に overdue_timeout があれば ci が無くても分母に入れる） */
export function overdueTimeoutDaily(rows: ReadonlyArray<{ ci?: string | null; mtk?: string | null }>): MaterialTimeoutDaily {
  let total = 0, timeout = 0;
  for (const r of rows) {
    const to = typeof r.mtk === "string" && r.mtk.split(",").includes("overdue_timeout");
    if (!(typeof r.ci === "string" && r.ci.length > 0) && !to) continue;
    total++; if (to) timeout++;
  }
  return { total, timeout, share: total ? Math.round((timeout / total) * 1000) / 10 : null };
}

export type StationExpectReadDaily = { total: number; timeout: number; share: number | null; fresh: number; cached: number; ok: number; p50: number | null; max: number | null };
/**
 * 2026-12-28 作業員W1（#1964・STATION_EXPECT_LINE 既定 off・統括役 12/28 11時台「読みの時間は digest の欄・時間切れは材料の印・数えは同じ書き手に」）:
 *   駅の想定の表の読み（digest.sxt＝"<ms か c>|<1|0>"・c＝置いていた答え）の時間切れの割合（%・小数1桁）と、DB を読んだ番の ms の中央・最長。
 *   分母は sxt のある番（スイッチが on の番だけ）。時間切れ＝mtk に station_expect_timeout（ほかの時計と同じ印の形・mtk は先頭 30 鍵）。
 *   sxt の無い日は total 0＝行を作らない（「0」と「数えていない」を混ぜない）
 */
export function stationExpectReadDaily(rows: ReadonlyArray<{ sxt?: string | null; mtk?: string | null }>): StationExpectReadDaily {
  return readTimeDaily(rows.map((r) => ({ v: r.sxt, mtk: r.mtk })), "station_expect_timeout");
}
/** 読みの時間の欄（"<ms か c>|<1|0>"）と時間切れの材料の印から数える共通の形（駅の想定 sxt・木の節 mtt・2026-12-28 #2004 ④ で1つに） */
function readTimeDaily(rows: ReadonlyArray<{ v?: string | null; mtk?: string | null }>, timeoutMark: string): StationExpectReadDaily {
  let total = 0, timeout = 0, cached = 0, ok = 0;
  const ms: number[] = [];
  for (const r of rows) {
    const m = /^(\d+|c)\|([01])$/.exec(String(r.v ?? "").trim());
    if (!m) continue;
    total++;
    if (m[2] === "1") ok++;
    if (m[1] === "c") cached++; else ms.push(Number(m[1]));
    if (typeof r.mtk === "string" && r.mtk.split(",").includes(timeoutMark)) timeout++;
  }
  return { total, timeout, share: total ? Math.round((timeout / total) * 1000) / 10 : null, fresh: ms.length, cached, ok, p50: pct(ms, 0.5), max: ms.length ? Math.max(...ms) : null };
}
/**
 * 2026-12-28 作業員W1（#2004 ④・MAP_TREE_LINE 既定 off・統括役 12/28 13時台「届いたか（時間切れで落ちていないか）の印を必ず残す形で（#1964 と同じ）」）:
 *   地図の木の読み（digest.mtt）の時間切れの割合と DB を読んだ番の ms。分母は mtt のある番（スイッチが on の番だけ）・時間切れ＝mtk に map_tree_timeout。
 *   mtt の無い日は total 0＝行を作らない（駅の想定と同じ数え方）
 */
export function mapTreeReadDaily(rows: ReadonlyArray<{ mtt?: string | null; mtk?: string | null }>): StationExpectReadDaily {
  return readTimeDaily(rows.map((r) => ({ v: r.mtt, mtk: r.mtk })), "map_tree_timeout");
}

export type SpeedRow = { metric: string; value: number; n: number; detail: Record<string, unknown> };
/** quality_daily の行（scope=all）。数が無い物は行を作らない＝「0」と「数えていない」を混ぜない */
export function extSpeedRows(judge: JudgeSrvDaily | null, near: MaterialTimeoutDaily | null, overdue?: { day: MaterialTimeoutDaily; live: boolean } | null, nearClock?: NearClockDaily | null, stationExpect?: StationExpectReadDaily | null, mapTree?: StationExpectReadDaily | null): SpeedRow[] {
  const out: SpeedRow[] = [];
  if (judge && judge.n > 0 && judge.p50 != null) {
    out.push({ metric: "ext:judge_srv_ms", value: judge.p50, n: judge.n, detail: { p90: judge.p90, max: judge.max, api_wait_slow: judge.apiWaitN, api_wait_p50: judge.apiWaitP50, from: "search_audits.steps dl:one_send_ms(srv)" } });
    if (judge.p90 != null) out.push({ metric: "ext:judge_srv_ms_p90", value: judge.p90, n: judge.n, detail: { p50: judge.p50, max: judge.max } });
  }
  if (near && near.total > 0 && near.share != null) {
    out.push({ metric: "brain:material_timeout:near_opinion", value: near.share, n: near.total, detail: { timeout: near.timeout, from: "brain_decision_logs.digest.nop=timeout" } });
  }
  // #1789: 時計で切れた番だけ（時間切れが全部 noe を持つ日だけ）。上の near_opinion の行は nearClock を渡しても1字も変わらない
  if (nearClock && nearClock.share != null) {
    out.push({ metric: "brain:material_timeout:near_opinion_clock", value: nearClock.share, n: nearClock.total, detail: { clock: nearClock.ends.clock, timeout: nearClock.ends.timeout, null: { ...nearClock.ends.nullBy }, from: "brain_decision_logs.digest.noe=clock / digest.nop" } });
  }
  // 期日超えの読みの時間切れ: 印が出ている（その日に切れた番がある・前の日に行がある）時だけ。印の無い版の日の 0 を書かない
  if (overdue && overdue.day.total > 0 && overdue.day.share != null && (overdue.day.timeout > 0 || overdue.live)) {
    out.push({ metric: "brain:material_timeout:overdue", value: overdue.day.share, n: overdue.day.total, detail: { timeout: overdue.day.timeout, from: "brain_decision_logs.digest.mtk overdue_timeout / digest.ci" } });
  }
  // #1964: 駅の想定の表の読み（sxt のある番が1つでもある日だけ・上の行は渡しても1字も変わらない）。読みの ms は DB を読んだ番だけ（置いていた答え c は数えない）
  if (stationExpect && stationExpect.total > 0 && stationExpect.share != null) {
    out.push({ metric: "brain:material_timeout:station_expect", value: stationExpect.share, n: stationExpect.total, detail: { timeout: stationExpect.timeout, fresh: stationExpect.fresh, cached: stationExpect.cached, ok: stationExpect.ok, p50_ms: stationExpect.p50, max_ms: stationExpect.max, from: "brain_decision_logs.digest.sxt / digest.mtk station_expect_timeout" } });
  }
  // #2004 ④: 地図の木の読み（mtt のある番が1つでもある日だけ・上の行は渡しても1字も変わらない）
  if (mapTree && mapTree.total > 0 && mapTree.share != null) {
    out.push({ metric: "brain:material_timeout:map_tree", value: mapTree.share, n: mapTree.total, detail: { timeout: mapTree.timeout, fresh: mapTree.fresh, cached: mapTree.cached, ok: mapTree.ok, p50_ms: mapTree.p50, max_ms: mapTree.max, from: "brain_decision_logs.digest.mtt / digest.mtk map_tree_timeout" } });
  }
  return out;
}

/** 朝の1枚の行（前の日と比べる） */
export function extSpeedMorningLine(day: string, judge: JudgeSrvDaily | null, near: MaterialTimeoutDaily | null, prev?: { judgeP50?: number | null; nearShare?: number | null; overdueShare?: number | null; nearClockShare?: number | null; stationExpectShare?: number | null; mapTreeShare?: number | null }, overdue?: { day: MaterialTimeoutDaily; live: boolean } | null, nearClock?: NearClockDaily | null, stationExpect?: StationExpectReadDaily | null, mapTree?: StationExpectReadDaily | null): string {
  const s = (ms: number | null | undefined) => (ms == null ? "—" : `${(ms / 1000).toFixed(1)}秒`);
  const j = judge && judge.n ? `判定のサーバーの秒 中央 ${s(judge.p50)}・上位1割 ${s(judge.p90)}・最長 ${s(judge.max)}（${judge.n}件${judge.apiWaitN ? `・2秒以上の待ち ${judge.apiWaitN}回` : ""}${prev?.judgeP50 != null ? `・前の日 ${s(prev.judgeP50)}` : ""}）` : "判定のサーバーの秒 数え無し（srv の無い回だけ）";
  // #1789: 時計だけの数と空の理由は noe がある日だけ足す（noe の無い日は今までと1字も同じ）
  const nb = nearClock?.ends.nullBy;
  const nc = !nearClock || !nb ? ""
    : nearClock.share != null ? `・うち時計 ${nearClock.share}%（${nearClock.ends.clock}番${prev?.nearClockShare != null ? `・前の日 ${prev.nearClockShare}%` : ""}）・読みが空 ${nearOpinionNullTotal(nearClock.ends)}番（申込の線 ${nb.cut}・状況の文 ${nb.sit}・埋め込み ${nb.emb}・近さの引き ${nb.rpc}・例外 ${nb.err}${nb.unk ? `・印の付け忘れ ${nb.unk}` : ""}）`
    : nearClock.live ? `・うち時計 数え無し（印 noe の無い時間切れ ${nearClock.ends.noMark}番）` : "";
  const nr = near && near.total ? `近い番の意見の時間切れ ${near.share}%（${near.timeout}/${near.total}番${prev?.nearShare != null ? `・前の日 ${prev.nearShare}%` : ""}）${nc}` : "近い番の意見の時間切れ 数え無し";
  const od = overdue && overdue.day.total && (overdue.day.timeout > 0 || overdue.live)
    ? `期日超えの約束の読みの時間切れ ${overdue.day.share}%（${overdue.day.timeout}/${overdue.day.total}番${prev?.overdueShare != null ? `・前の日 ${prev.overdueShare}%` : ""}）`
    : "期日超えの約束の読みの時間切れ 数え無し（印 overdue_timeout がまだ出ていない）";
  // #1964: 駅の想定の表の読みは sxt のある日だけ足す（無い日は今までと1字も同じ）
  const sx = stationExpect && stationExpect.total > 0
    ? `／駅の想定の表の読みの時間切れ ${stationExpect.share}%（${stationExpect.timeout}/${stationExpect.total}番${prev?.stationExpectShare != null ? `・前の日 ${prev.stationExpectShare}%` : ""}・DB を読んだ ${stationExpect.fresh}番の中央 ${stationExpect.p50 ?? "—"}ms・最長 ${stationExpect.max ?? "—"}ms・置いた答え ${stationExpect.cached}番）`
    : "";
  // #2004 ④: 地図の木の読みも mtt のある日だけ足す（無い日は今までと1字も同じ）
  const mt = mapTree && mapTree.total > 0
    ? `／地図の木の読みの時間切れ ${mapTree.share}%（${mapTree.timeout}/${mapTree.total}番${prev?.mapTreeShare != null ? `・前の日 ${prev.mapTreeShare}%` : ""}・DB を読んだ ${mapTree.fresh}番の中央 ${mapTree.p50 ?? "—"}ms・最長 ${mapTree.max ?? "—"}ms・置いた答え ${mapTree.cached}番）`
    : "";
  return `- 拡張の重さ・材料の時間切れ（${day}・#1481）: ${j}／${nr}／${od}${sx}${mt}`;
}
