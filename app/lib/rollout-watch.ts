// app/lib/rollout-watch.ts — 段階で広げたスイッチの夜の見張り（悪化なら1段戻す）・判断の純関数（2026-11-03 作業員1・作業員2の設計 §5）
//
// 見る物: 見張り line_watch_turns の一致（same・same_meaning）と外れ（partial・different）。na・未判定は数えない。テスト用の会話は数えない。
//   pct:N のスイッチ … 直近7日で、そのスイッチが on の会話の組（bucket < N）と off の組の一致率を比べる（同じ週・同じ本番＝他の変化が混ざりにくい）
//   all（7日以内に all に上がった）… 上がった後の7日と、その前の7日を比べる（他の変化が混ざる＝参考の重み・線を厳しく）
//   yuma・off … 見ない（お客様に出ていない）
// 戻す線: 一致率が 5pt 以上下がり、両方の組に20番以上ある時（all の前後比べは 8pt）。戻す先は stepDown（all→pct:50→pct:10→yuma）。
//   数が足りない時は戻さず「足りない」と残す。戻した事は理由つきで rollout_overrides と知らせ（ops_anomalies の kind=rollout_down）に出す
import { stepDown, stageText, stageOf, parseStage, type Stage, type RolloutOverride } from "./rollout";

export type GroupRate = { n: number; match: number };
export type WatchInput = { name: string; stage: Stage; on: GroupRate; off: GroupRate; mode: "pct" | "all_change" };
export type WatchDecision = { name: string; action: "down" | "keep" | "thin"; from: string; to?: string; why: string; dropPt: number | null };

export const ROLLOUT_MIN_N = 20;
export const ROLLOUT_DROP_PT = 5;
export const ROLLOUT_DROP_PT_ALL = 8;
const rate = (g: GroupRate) => (g.n ? (100 * g.match) / g.n : 0);

export function decideRollout(w: WatchInput): WatchDecision {
  const from = stageText(w.stage);
  if (w.on.n < ROLLOUT_MIN_N || w.off.n < ROLLOUT_MIN_N) return { name: w.name, action: "thin", from, why: `数が足りない（on ${w.on.n}番・off ${w.off.n}番・各 ${ROLLOUT_MIN_N} 番から）`, dropPt: null };
  const drop = Math.round((rate(w.off) - rate(w.on)) * 10) / 10;
  const line = w.mode === "all_change" ? ROLLOUT_DROP_PT_ALL : ROLLOUT_DROP_PT;
  const desc = `一致 on ${rate(w.on).toFixed(1)}%（${w.on.match}/${w.on.n}）・${w.mode === "pct" ? "off の組" : "上げる前の7日"} ${rate(w.off).toFixed(1)}%（${w.off.match}/${w.off.n}）`;
  if (drop >= line) { const to = stepDown(w.stage); return { name: w.name, action: "down", from, to: stageText(to), why: `${desc}・${drop}pt 下がった（線 ${line}pt）`, dropPt: drop }; }
  return { name: w.name, action: "keep", from, why: `${desc}・差 ${drop}pt（線 ${line}pt）`, dropPt: drop };
}

/** 見張る名前: env の <NAME>_STAGE が pct:N か all の物＋段階で読む名簿（switch-stage.STAGED_SWITCHES）のうち今 pct か all の物（=on・コードの既定 all も含む）。
 *  2026-11-27 作業員A（竹内さんの決め 11/27「段階で読む形に移して、悪化したら自動で戻す」）: 名簿が空なら前と同じ答え
 *  2026-12-23 統括役（竹内さんの決め 4704e294「YUMA で見てから on の物は pct:10 で入れ見張りで確かめる」）: 段の表（rollout_overrides）で
 *    pct にした物が1本も見張られていなかった（名簿の段を表なし [] で読んでいた＝表の pct:10・pct:50 の物は env も既定も off なので外れる）。
 *    表の行も見る: pct の物は全部・all の物は表で7日以内に all にした物だけ（古い all の行は前後比べをしないので並べない）。表を渡さない時は前と同じ答え */
export function watchedSwitches(env: Record<string, string | undefined>, roster: ReadonlyArray<{ name: string; defaultStage: Stage }> = [], overrides: ReadonlyArray<RolloutOverride> = [], nowMs = Date.now()): string[] {
  const fromEnv = Object.keys(env).filter((k) => k.endsWith("_STAGE") && /^(pct:\d+|all)$/i.test(String(env[k] ?? "").trim())).map((k) => k.slice(0, -"_STAGE".length));
  const fromRoster = roster.filter((r) => { const s = stageOf(r.name, env, [], r.defaultStage); return s.kind === "pct" || s.kind === "all"; }).map((r) => r.name);
  const fromTable = overrides.filter((o) => {
    const s = parseStage(String(o.stage ?? ""));
    if (!s) return false;
    if (s.kind === "pct") return true;
    if (s.kind !== "all") return false;
    const since = overrideSinceMs(o.switch_name, overrides);
    return since !== null && nowMs - since <= WATCH_DAYS * DAY_MS;
  }).map((o) => o.switch_name);
  return [...new Set([...fromEnv, ...fromRoster, ...fromTable])].sort();
}
const DAY_MS = 86_400_000;
export const WATCH_DAYS = 7;
/** 段の表でその名前の行を最後に変えた時刻（ms）。行が無い・時刻が読めない時は null */
export function overrideSinceMs(name: string, overrides: ReadonlyArray<RolloutOverride>): number | null {
  const row = overrides.find((o) => o.switch_name === name);
  const ms = row?.updated_at ? Date.parse(row.updated_at) : NaN;
  return Number.isFinite(ms) ? ms : null;
}
/** pct の比べの始まり（ms）: 直近 days 日の頭と、表で今の段にした時刻の遅い方。
 *  2026-12-23 統括役: 今日 pct:10 にした物の on の組に「段を変える前（off の時）」の番が混ざらないように（混ざると on/off の差が薄まり悪化が見えない）。
 *  表の行が無い物（env・コードの既定の pct）は前と同じ直近 days 日 */
export function pctWindowStartMs(name: string, overrides: ReadonlyArray<RolloutOverride>, nowMs: number, days = WATCH_DAYS): number {
  const base = nowMs - days * DAY_MS;
  const since = overrideSinceMs(name, overrides);
  return since !== null && since > base ? since : base;
}
/** 表で all にした時刻（ms）。表の行が all でない時は null（env・版の記録の道 allSinceMs を使う） */
export function tableAllSinceMs(name: string, overrides: ReadonlyArray<RolloutOverride>): number | null {
  const row = overrides.find((o) => o.switch_name === name);
  return row && parseStage(String(row.stage ?? ""))?.kind === "all" ? overrideSinceMs(name, overrides) : null;
}
/** all に上がった時刻（ms）: 版の記録（brain_switch_versions）で「all を含まない最後の版」の次の版が初めて見えた時。
 *  版に1度も出ない物（コードの既定を on にした物）は codeDefaultOnDay（その既定が入った commit の日・JST）を使う。どちらも無ければ null。
 *  2026-11-27 作業員A: cron の中に書いてあった計算を純関数に（env の道は前と同じ答え） */
export function allSinceMs(name: string, versions: ReadonlyArray<{ switches: string; first_seen_at: string }>, codeDefaultOnDay?: string | null): number | null {
  const has = (s: string) => new RegExp(`^${name}_STAGE=all$|^${name}=on$`, "m").test(s);
  let lastWithout = -1; versions.forEach((v, i) => { if (!has(v.switches)) lastWithout = i; });
  if (lastWithout >= 0 && versions[lastWithout + 1]) return Date.parse(versions[lastWithout + 1].first_seen_at);
  if (!versions.some((v) => has(v.switches)) && codeDefaultOnDay && /^\d{4}-\d{2}-\d{2}$/.test(codeDefaultOnDay)) return Date.parse(`${codeDefaultOnDay}T00:00:00+09:00`);
  return null;
}
export const isMatchVerdict = (v: string | null | undefined) => v === "same" || v === "same_meaning";
export const isJudgedVerdict = (v: string | null | undefined) => v === "same" || v === "same_meaning" || v === "partial" || v === "different";
export function rolloutWatchMode(env: Record<string, string | undefined> = process.env): "off" | "dry" | "on" { const v = String(env.ROLLOUT_WATCH ?? "").trim().toLowerCase(); return v === "on" ? "on" : v === "dry" ? "dry" : "off"; }
