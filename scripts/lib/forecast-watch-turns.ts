// scripts/lib/forecast-watch-turns.ts — 見込みの物差しを見張りの番に・細い見込みを pending から外す（純関数・DB なし・LLM なし）
//   2026-12-24 作業員W1（台帳 #1591・統括役の決め 3・PDCA の C 確かめ・切替 FORECAST_WATCH_TURNS・既定 all＝記録だけ）
//
// 実物（12/24 の数え）: 見込みの pending 177本のうち、窓（7日）を過ぎた物が 162（core:conductor_aix 160・reply_match takeuchi 2）。
//   core:conductor_aix は竹内さんの AIX の番だけで、7日の n は 2〜7（quality_daily 12/07〜12/24）。MIN_N 5 に届かず、
//   7日・14日の突き合わせがほとんど「判断保留」のまま積もっていた（判定できた見込みは in 10・below 2 だけ）。
// 決め（統括役 12/24 18:5x）:
//   ① これからの自動の見込みは、見張りの番（line_watch_turns の一致・7日で約126番）で判定する。
//      core:conductor_aix は判定に使わず、記録だけ残す（毎朝の core:conductor_aix の行はそのまま）
//   ② 窓を過ぎた古い pending は、別の物差しで判定し直さない。「細い（n<MIN_N）」と理由を付けて pending から外し、数は別に出す
//   ③ 記録だけの直しなので、既定は all（=off で 12/24 の形に戻る）
// 線: 本番に入る前の7日と、突き合わせの日の前の7日（7日目＝入ってからの7日・14日目＝8〜14日目）の一致を比べる。
//   max(NO_BAND_TOL 2pt, 2.5×差の標準誤差) を超えて下がれば below。2.5 は rollout-watch の新しい線（#1591 決め 1）と同じ倍数。
//   12/24 の A/A では、同じ会話の番は似るので本当の揺れは二項の SE の約1.24倍だった。幅（forecast_low/high）を人が書いた見込みは、その幅で見る。
// DB の CHECK（work_items_forecast_verdict_chk）は 'thin' を許さない。細い物は forecast_verdict を NULL にし、
//   forecast_gap_note の頭を THIN_NOTE にする（isThinForecast で見分ける）。'thin' を verdict に入れるには DDL が要る（竹内さんの OK）。
import { forecastVerdictOf, MIN_N, type ForecastVerdict } from "../../app/lib/metric-map";

export const WATCH_FORECAST_METRIC = "watch:match_7d";
export const WATCH_FORECAST_DAYS = 7;
export const WATCH_FORECAST_SE_K = 2.5;
/** 線の下限（auto-forecast の「前の値 −2pt」と同じ・metric-map-server の NO_BAND_TOL） */
export const WATCH_FORECAST_TOL = 2;
export const THIN_NOTE = "細い（n<MIN_N）";
export const CONDUCTOR_AIX_METRIC = "core:conductor_aix";
const DAY = 86_400_000;

/** 見張りの番1つ（判定のある番だけ・テスト用の会話は除いてから渡す） */
export type WatchTurnLite = { at: number; match: boolean };
export type WatchRate = { n: number; match: number; value: number | null };

/** [fromMs, toMs) の番の一致（%・小数1桁） */
export function watchRateOf(turns: ReadonlyArray<WatchTurnLite>, fromMs: number, toMs: number): WatchRate {
  let n = 0, match = 0;
  for (const t of turns) if (t.at >= fromMs && t.at < toMs) { n++; if (t.match) match++; }
  return { n, match, value: n ? Math.round((1000 * match) / n) / 10 : null };
}

/** 2つの組の一致率の差の標準誤差（pt・合わせた一致率で）。どちらかが0番なら null（rollout-watch の diffSePt と同じ式） */
export function pooledSePt(a: { n: number; match: number }, b: { n: number; match: number }): number | null {
  if (!a.n || !b.n) return null;
  const p = (a.match + b.match) / (a.n + b.n);
  return 100 * Math.sqrt(p * (1 - p) * (1 / a.n + 1 / b.n));
}

export type WatchWindowVerdict = {
  value: number | null; n: number; before: number | null; beforeN: number;
  low: number | null; high: number | null; sePt: number | null; verdict: ForecastVerdict; note: string;
};
/**
 * 見張りの番での突き合わせ1つ（純）。checkDay は 7 か 14。
 *   後ろ＝[start+(checkDay−7)日, start+checkDay日)・前＝[start−7日, start)。
 *   幅を人が書いた見込み（low と high がある）はその幅で見る。無い時は前の値から max(2pt, 2.5×SE) までを幅にする（上は無し）
 */
export function watchWindowVerdict(turns: ReadonlyArray<WatchTurnLite>, startMs: number, checkDay: number, o: { low?: number | null; high?: number | null; minN?: number } = {}): WatchWindowVerdict {
  const minN = o.minN ?? MIN_N;
  const after = watchRateOf(turns, startMs + (checkDay - WATCH_FORECAST_DAYS) * DAY, startMs + checkDay * DAY);
  const before = watchRateOf(turns, startMs - WATCH_FORECAST_DAYS * DAY, startMs);
  const se = pooledSePt(after, before);
  const sePt = se == null ? null : Math.round(se * 10) / 10;
  const base = { value: after.value, n: after.n, before: before.value, beforeN: before.n, sePt };
  if (o.low != null && o.high != null) {
    return { ...base, low: o.low, high: o.high, verdict: forecastVerdictOf(o.low, o.high, after.value, after.n, minN), note: "（人が書いた幅）" };
  }
  if (before.value == null) return { ...base, low: null, high: null, verdict: "pending", note: "（本番に入る前の7日に見張りの番が無い）" };
  const line = Math.round(Math.max(WATCH_FORECAST_TOL, WATCH_FORECAST_SE_K * (se ?? 0)) * 10) / 10;
  const low = Math.round((before.value - line) * 10) / 10;
  return { ...base, low, high: Number.POSITIVE_INFINITY, verdict: forecastVerdictOf(low, Number.POSITIVE_INFINITY, after.value, after.n, minN), note: `（前の7日 ${before.value}%・${before.n}番 から max(${WATCH_FORECAST_TOL}pt, ${WATCH_FORECAST_SE_K}×SE ${sePt ?? "—"}) ＝ −${line}pt まで）` };
}

export type ForecastLite = {
  forecast_metric: string | null; forecast_verdict: string | null; forecast_gap_note: string | null;
  forecast_start_at: string | null; forecast_window_days: number | null;
  forecast_checks: ReadonlyArray<{ day: number; value: number | null; n: number | null; verdict: string }> | null;
  done_at?: string | null;
};
/** 細い（n<MIN_N）として pending から外した見込みか（verdict が NULL で、注の頭が THIN_NOTE） */
export function isThinForecast(it: Pick<ForecastLite, "forecast_verdict" | "forecast_gap_note">): boolean {
  return it.forecast_verdict == null && String(it.forecast_gap_note ?? "").startsWith(THIN_NOTE);
}
const startMsOf = (it: Pick<ForecastLite, "forecast_start_at" | "done_at">): number | null => {
  const ms = Date.parse(String(it.forecast_start_at ?? it.done_at ?? ""));
  return Number.isFinite(ms) ? ms : null;
};
const windowDaysOf = (it: Pick<ForecastLite, "forecast_window_days">) => (it.forecast_window_days && it.forecast_window_days > 0 ? it.forecast_window_days : WATCH_FORECAST_DAYS);

export type ThinSweep = { thin: false } | { thin: true; reason: string };
/**
 * pending から外すか（純）。外すのは pending だけで、次のどちらか。
 *   (a) core:conductor_aix の見込みで、窓を過ぎた物（判定に使わない物差し・決め 3 ①）
 *   (b) ほかの物差しで、14日の突き合わせの頃を過ぎ、最後の突き合わせの n が MIN_N 未満（か数が無い）物（次の突き合わせがもう無い）
 *   n が足りているのに pending の物（前の値・幅が無い等）は外さない＝本当の保留として流れの点検の赤に数える
 */
export function thinSweepOf(it: ForecastLite, nowMs: number, o: { minN?: number } = {}): ThinSweep {
  const minN = o.minN ?? MIN_N;
  if (it.forecast_verdict !== "pending" || !it.forecast_metric) return { thin: false };
  const start = startMsOf(it);
  if (start == null) return { thin: false };
  const checks = it.forecast_checks ?? [];
  const lastN = checks.length ? checks[checks.length - 1].n : null;
  if (it.forecast_metric === CONDUCTOR_AIX_METRIC) {
    if (nowMs < start + windowDaysOf(it) * DAY) return { thin: false };
    return { thin: true, reason: `core:conductor_aix（竹内さんの AIX の番だけ・7日で n 2〜7）は判定に使わない物差し・最後の n ${lastN ?? "—"}` };
  }
  if (nowMs < start + 14 * DAY || !checks.length) return { thin: false };
  if (lastN != null && lastN >= minN) return { thin: false };
  return { thin: true, reason: `${it.forecast_metric} の n ${lastN ?? "—"}（MIN_N ${minN}）のまま14日の突き合わせが済んだ` };
}
/** 外した時の注（頭は THIN_NOTE・前の注があれば後ろに残す） */
export function thinNoteOf(reason: string, nowMs: number, prevNote?: string | null): string {
  const md = new Date(nowMs + 9 * 3_600_000).toISOString().slice(5, 10).replace("-", "/");
  return `${THIN_NOTE}: ${reason}・${md} に pending から外した（12/24 統括役の決め 3・別の物差しで判定し直さない）${prevNote ? `／前の注: ${prevNote}` : ""}`;
}

/** 流れの点検の数（純）: 窓を過ぎた見込み（細い物を除く）・そのうち pending・細い物 */
export function forecastHealthOf(items: ReadonlyArray<ForecastLite>, nowMs: number): { past: number; pendingPast: number; thin: number } {
  let past = 0, pendingPast = 0, thin = 0;
  for (const it of items) {
    if (!it.forecast_metric) continue;
    if (isThinForecast(it)) { thin++; continue; }
    const start = startMsOf(it);
    if (start == null || nowMs < start + windowDaysOf(it) * DAY) continue;
    past++;
    if (it.forecast_verdict === "pending") pendingPast++;
  }
  return { past, pendingPast, thin };
}

/** 見込みの物差しの n が days 日続けて minN 未満か（純）。新しい順でなくてよい。日が飛んだら続けてにしない・行の無い日は数えない */
export function thinStreakOf(rows: ReadonlyArray<{ day: string; n: number | null }>, minN: number, days = 7): { streak: boolean; days: string[]; ns: Array<number | null> } {
  const byDay = new Map<string, number | null>();
  for (const r of rows) if (!byDay.has(r.day)) byDay.set(r.day, r.n);
  const sorted = [...byDay.keys()].sort().reverse().slice(0, days);
  const ns = sorted.map((d) => byDay.get(d) ?? null);
  if (sorted.length < days) return { streak: false, days: sorted, ns };
  for (let i = 1; i < sorted.length; i++) if (Date.parse(`${sorted[i - 1]}T00:00:00Z`) - Date.parse(`${sorted[i]}T00:00:00Z`) !== DAY) return { streak: false, days: sorted, ns };
  return { streak: ns.every((n) => n == null || n < minN), days: sorted, ns };
}

/**
 * 切替 FORECAST_WATCH_TURNS（名簿・既定 all）。段の表も読む（入れ物の外で表の off を効かせるため読み直す）。読めない時は env／既定だけ。
 * 呼ぶのは DB のある所だけ（このファイルの純関数は試験から読む＝ここで switch-stage を静的に読まない）
 */
export async function forecastWatchTurnsOn(env: Record<string, string | undefined> = process.env): Promise<boolean> {
  const ss = await import("../../app/lib/switch-stage");
  try { return ss.runWithSwitchStage(await ss.loadSwitchStageCtx(null), () => ss.stagedOn("FORECAST_WATCH_TURNS", env, { kind: "all" })); }
  catch { return ss.stagedOn("FORECAST_WATCH_TURNS", env, { kind: "all" }); }
}
