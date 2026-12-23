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
import { pct } from "./ext-heavy-metrics";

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

export type SpeedRow = { metric: string; value: number; n: number; detail: Record<string, unknown> };
/** quality_daily の行（scope=all）。数が無い物は行を作らない＝「0」と「数えていない」を混ぜない */
export function extSpeedRows(judge: JudgeSrvDaily | null, near: MaterialTimeoutDaily | null, overdue?: { day: MaterialTimeoutDaily; live: boolean } | null): SpeedRow[] {
  const out: SpeedRow[] = [];
  if (judge && judge.n > 0 && judge.p50 != null) {
    out.push({ metric: "ext:judge_srv_ms", value: judge.p50, n: judge.n, detail: { p90: judge.p90, max: judge.max, api_wait_slow: judge.apiWaitN, api_wait_p50: judge.apiWaitP50, from: "search_audits.steps dl:one_send_ms(srv)" } });
    if (judge.p90 != null) out.push({ metric: "ext:judge_srv_ms_p90", value: judge.p90, n: judge.n, detail: { p50: judge.p50, max: judge.max } });
  }
  if (near && near.total > 0 && near.share != null) {
    out.push({ metric: "brain:material_timeout:near_opinion", value: near.share, n: near.total, detail: { timeout: near.timeout, from: "brain_decision_logs.digest.nop=timeout" } });
  }
  // 期日超えの読みの時間切れ: 印が出ている（その日に切れた番がある・前の日に行がある）時だけ。印の無い版の日の 0 を書かない
  if (overdue && overdue.day.total > 0 && overdue.day.share != null && (overdue.day.timeout > 0 || overdue.live)) {
    out.push({ metric: "brain:material_timeout:overdue", value: overdue.day.share, n: overdue.day.total, detail: { timeout: overdue.day.timeout, from: "brain_decision_logs.digest.mtk overdue_timeout / digest.ci" } });
  }
  return out;
}

/** 朝の1枚の行（前の日と比べる） */
export function extSpeedMorningLine(day: string, judge: JudgeSrvDaily | null, near: MaterialTimeoutDaily | null, prev?: { judgeP50?: number | null; nearShare?: number | null; overdueShare?: number | null }, overdue?: { day: MaterialTimeoutDaily; live: boolean } | null): string {
  const s = (ms: number | null | undefined) => (ms == null ? "—" : `${(ms / 1000).toFixed(1)}秒`);
  const j = judge && judge.n ? `判定のサーバーの秒 中央 ${s(judge.p50)}・上位1割 ${s(judge.p90)}・最長 ${s(judge.max)}（${judge.n}件${judge.apiWaitN ? `・2秒以上の待ち ${judge.apiWaitN}回` : ""}${prev?.judgeP50 != null ? `・前の日 ${s(prev.judgeP50)}` : ""}）` : "判定のサーバーの秒 数え無し（srv の無い回だけ）";
  const nr = near && near.total ? `近い番の意見の時間切れ ${near.share}%（${near.timeout}/${near.total}番${prev?.nearShare != null ? `・前の日 ${prev.nearShare}%` : ""}）` : "近い番の意見の時間切れ 数え無し";
  const od = overdue && overdue.day.total && (overdue.day.timeout > 0 || overdue.live)
    ? `期日超えの約束の読みの時間切れ ${overdue.day.share}%（${overdue.day.timeout}/${overdue.day.total}番${prev?.overdueShare != null ? `・前の日 ${prev.overdueShare}%` : ""}）`
    : "期日超えの約束の読みの時間切れ 数え無し（印 overdue_timeout がまだ出ていない）";
  return `- 拡張の重さ・材料の時間切れ（${day}・#1481）: ${j}／${nr}／${od}`;
}
