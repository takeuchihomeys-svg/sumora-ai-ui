// scripts/lib/completeness.ts — 「完全に強化された」を数で決める完成度の1行（作業員L・2026-11-30・純関数・LLM なし・DB なし）
//   竹内さん 11/30「仕組化して強化していく・完全に強化されるようになるまで」・統括役の頼み。今ある数だけで晩に数え、朝の1枚の一番上に出す（費用0）。
//   段（6つ）: ①輪の表の自動の段 ②土台の欄が全部そろった数 ③受け持ち表の反映 ④場面の決まりの空き（竹内さんの決め待ちは別）⑤作り終えて off の山と直っていない穴 ⑥分野の物差しが目標に届いた数
//   前の日・前の週との差。どれかが止まったまま7日動かなければ、その段を gap-intake の穴として流す（輪がそこに戻って直す）。
//   分野の目標の線は仮（統括役が後で決める・DOMAIN_TARGETS_PROVISIONAL）。
import type { Gap } from "./gap-types";
import { gapKeyOf } from "./gap-types";

export type StageId = "loop_auto" | "map_leaf" | "map_type" | "foundation_full" | "duty_reflect" | "scene_rule_gap" | "built_off" | "gaps_not_fixed" | "domain_reached";
/** 1段の数: done/total（total が無い段は値だけ）。better: 上がると良い／下がると良い */
export type StageVal = { id: StageId; ja: string; value: number | null; total: number | null; better: "up" | "down"; goal: string; extra?: string };
export type CompletenessDay = { day: string; vals: Partial<Record<StageId, number | null>> };
export type CompletenessHistory = CompletenessDay[];

/** 仮の目標の線（統括役が後で決める）。value は DOMAIN_CLOSE_METRICS の物差しの値（率は 0〜1 か %・費用は USD） */
export const DOMAIN_TARGETS_PROVISIONAL: Readonly<Record<string, { goal: number; better: "up" | "down" }>> = {
  返信: { goal: 0.8, better: "up" },
  AIX: { goal: 0.8, better: "up" },
  統括: { goal: 0.8, better: "up" },
  連鎖: { goal: 0.7, better: "up" },
  書き手: { goal: 0.7, better: "up" },
  関係の地図: { goal: 0.9, better: "up" },
  費用: { goal: 200, better: "down" }, // 2026-12-31 作業員W2（#1625 ②・統括役の決め B2）: 値は cost:claude_month_pace_forecast_usd（直近の勢いのままの見込み・domain-close）・線は特典 $200 のまま
};
/** 率を 0〜1 にそろえる（1 を超える値は % とみなす） */
export const rate01 = (v: number) => (v > 1 ? v / 100 : v);
/** 分野の物差しが目標に届いたか（値が無い分野は数えない） */
export function domainReached(values: Readonly<Record<string, number | null | undefined>>, targets = DOMAIN_TARGETS_PROVISIONAL): { reached: string[]; notReached: Array<{ domain: string; value: number; goal: number; gap: number }>; noValue: string[] } {
  const reached: string[] = [], notReached: Array<{ domain: string; value: number; goal: number; gap: number }> = [], noValue: string[] = [];
  for (const [d, t] of Object.entries(targets)) {
    const raw = values[d];
    if (raw == null || !Number.isFinite(raw)) { noValue.push(d); continue; }
    const v = t.better === "up" ? rate01(raw) : raw;
    const ok = t.better === "up" ? v >= t.goal : v <= t.goal;
    if (ok) reached.push(d); else notReached.push({ domain: d, value: v, goal: t.goal, gap: t.better === "up" ? t.goal - v : (v - t.goal) / Math.max(1, t.goal) });
  }
  return { reached, notReached: notReached.sort((a, b) => b.gap - a.gap), noValue };
}

const fmt = (s: StageVal) => (s.value == null ? "-" : s.total != null ? `${s.value}/${s.total}` : `${s.value}`);
const diff = (now: number | null | undefined, before: number | null | undefined) => (now == null || before == null ? "" : now === before ? "±0" : `${now - before > 0 ? "+" : ""}${Math.round((now - before) * 100) / 100}`);
const dayBefore = (h: CompletenessHistory, day: string, back: number): CompletenessDay | null => {
  const t = Date.parse(`${day}T00:00:00Z`) - back * 86_400_000;
  const want = new Date(t).toISOString().slice(0, 10);
  return [...h].filter((x) => x.day <= want).sort((a, b) => b.day.localeCompare(a.day))[0] ?? null;
};
/** 朝の1枚の一番上の1行（前の日・前の週との差） */
export function completenessLine(stages: readonly StageVal[], hist: CompletenessHistory, day: string): string {
  const d1 = dayBefore(hist, day, 1), d7 = dayBefore(hist, day, 7);
  const parts = stages.map((s) => {
    const a = diff(s.value, d1?.vals[s.id]), b = diff(s.value, d7?.vals[s.id]);
    const ch = [a && `前日 ${a}`, b && `前週 ${b}`].filter(Boolean).join("・");
    return `${s.ja} ${fmt(s)}${ch ? `（${ch}）` : ""}${s.extra ? ` ${s.extra}` : ""}`;
  });
  return `- ★完成度（${day}・費用0）: ${parts.join("｜")}`;
}
/** その日の値を履歴に足す（同じ日は上書き・60日まで） */
export function appendCompleteness(hist: CompletenessHistory, stages: readonly StageVal[], day: string): CompletenessHistory {
  const vals: CompletenessDay["vals"] = {};
  for (const s of stages) vals[s.id] = s.value;
  return [...hist.filter((x) => x.day !== day), { day, vals }].sort((a, b) => a.day.localeCompare(b.day)).slice(-60);
}
/** 目標に着いていない段のうち、7日（7晩の記録）同じ値で止まった物 → gap-intake の穴（輪がそこに戻る） */
export function stalledStageGaps(stages: readonly StageVal[], hist: CompletenessHistory, day: string, o: { days?: number } = {}): Gap[] {
  const days = o.days ?? 7;
  const out: Gap[] = [];
  const recent = [...hist.filter((x) => x.day < day)].sort((a, b) => b.day.localeCompare(a.day)).slice(0, days - 1);
  if (recent.length < days - 1) return out; // 記録が7晩そろうまでは言わない
  for (const s of stages) {
    if (s.value == null) continue;
    const atGoal = s.better === "up" ? s.total != null && s.value >= s.total : s.value === 0;
    if (atGoal) continue;
    if (!recent.every((x) => x.vals[s.id] === s.value)) continue;
    const g = { source: "found_gap" as const, foundation: null, scene: null, station: null, cause: "counting" as const, what: `完成度の段が${days}日止まった: ${s.ja}`, count: 1, convs: [], examIds: [], firstSeen: recent[recent.length - 1].day, lastSeen: day };
    out.push({ ...g, key: gapKeyOf(g) });
  }
  return out;
}
