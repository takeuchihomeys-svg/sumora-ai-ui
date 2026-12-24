// scripts/lib/exam-compare-line.ts — 「比べた問題が少ない」の線（純関数・LLM なし・費用0）
//
// 2026-12-09 作業員L2代目（統括役の決め 14:27 の後・EXAM_COMPARE_LINE_EFF=on・既定 off）:
//   今までは 1問でも両方で解けないと「比べた問題が少ない」＝判断に使えない（12/09 昼の6本は全部 1〜3問の欠けで落ちた）。
//   新しい線: 狙いの問題（--eff・無ければ守りを除いた問題）が全部比べられていて、かつ 比べた ≥ max(3, 8割) なら判断に使う。
//   欠けた問題は名前と理由（網の null・従業員の番・前の基準なし・今の回なし・その他の失敗）を必ず出す。守りが欠けた時は「守り n 問欠け」で悪化0の言い方を弱める。
//   悪化の数えは今まで通り比べた問題だけ（splitWorse は両方の行がある問題だけを見る）。

import { underUsable } from "./exam-queue-usable";

export function compareLineEffOn(env: Record<string, string | undefined> = process.env): boolean {
  return String(env.EXAM_COMPARE_LINE_EFF ?? "").trim().toLowerCase() === "on";
}

export type MissReason = "網の null" | "従業員の番" | "前の基準なし" | "今の回なし" | "両方なし" | "その他の失敗";

/** 欠けた問題の理由（純関数）。cur/base は行の状態（ok・null・網・err・なし）、employee は spec の writer:employee */
export function missReasonOf(o: { cur: "ok" | "null" | "網" | "err" | "なし"; base: "ok" | "null" | "網" | "err" | "なし"; employee: boolean }): MissReason {
  if (o.employee && o.cur === "なし" && o.base === "なし") return "従業員の番";
  if (o.cur === "網" || o.base === "網") return "網の null";
  if (o.cur === "なし" && o.base === "なし") return "両方なし";
  if (o.base === "なし") return "前の基準なし";
  if (o.cur === "なし") return "今の回なし";
  return "その他の失敗";
}

export type CompareLine = { usable: boolean; need: number; targets: string[]; targetMissing: string[]; guardMissing: string[]; missNote: string; line: string };

/**
 * 判断に使えるか（純関数）。ids＝回した問題（守りを含む）・compared＝両方で解いた問題・eff＝狙い（空なら守りを除いた問題）・reasons＝欠けた問題の理由
 */
export function compareLine(o: { ids: readonly string[]; compared: readonly string[]; eff?: readonly string[]; guards?: readonly string[]; reasons?: Readonly<Record<string, string>> }): CompareLine {
  const guards = new Set(o.guards ?? []);
  const cmp = new Set(o.compared);
  const targets = (o.eff && o.eff.length ? o.eff.filter((x) => o.ids.includes(x)) : o.ids.filter((x) => !guards.has(x)));
  const need = Math.max(3, Math.ceil(o.ids.length * 0.8));
  const missing = o.ids.filter((x) => !cmp.has(x));
  const targetMissing = targets.filter((x) => !cmp.has(x));
  const guardMissing = missing.filter((x) => guards.has(x) && !targets.includes(x));
  const cmpN = o.ids.filter((x) => cmp.has(x)).length;
  const usable = targets.length > 0 && targetMissing.length === 0 && cmpN >= need;
  const missNote = missing.length ? `欠け: ${missing.map((x) => `${x}（${o.reasons?.[x] ?? "理由不明"}）`).join("・")}` : "";
  const line = usable
    ? `比べた ${cmpN}/${o.ids.length}問（狙い ${targets.length}問は全部比べた・線 ${need}問）${guardMissing.length ? `・守り ${guardMissing.length}問欠け（守りの見張りは弱い）` : ""}`
    : `比べた ${cmpN}/${o.ids.length}問（${targetMissing.length ? `狙いの欠け ${targetMissing.join(",")}` : `線 ${need}問に足りない`}）`;
  return { usable, need, targets, targetMissing, guardMissing, missNote, line };
}

/**
 * 2026-12-24 作業員W2（台帳 #1606・#1588・既定 on・止める EXAM_VERDICT_UNMEASURABLE=off／傘 EXAM_QUEUE_USABLE=off）:
 *   試行の回（deepseek-all）で測れない問題＝前も今も網の null（審査の事情は DeepSeek に出さない・Claude は試行の歯止めで止まる）か、
 *   従業員の番（brain-exam が回さない）で前も今も行が無い問題。12/16 以降の比べの回 12本のうち使えない 5本の 3本がこれ（お客様の文の網・各回1問）。
 *   積む前に会話の文で当てると外し過ぎる（30日で比べられていた 21問×回・確かな悪化の q003 を含む）ので、その回の実際の行で決める。
 *   使える＝測れない問題がある・測れる問題が全部比べられた・測れる狙いが1問以上・測れない問題が回した問題の2割まで（比べた問題の線の 8割と同じ）。
 *   悪化の数えは今まで通り比べた問題だけ。測れない問題は呼ぶ側が result の unmeasurable に残す（自動の段上げは Claude の確かめを待つ）
 */
export function verdictUnmeasurableOn(env: Record<string, string | undefined> = process.env): boolean {
  return underUsable("EXAM_VERDICT_UNMEASURABLE", env);
}
export type SideState = "ok" | "null" | "網" | "err" | "なし";
export const UNMEASURABLE_MAX_SHARE = 0.2;
/** 行の状態（純関数）: 行が無い＝なし・1つでも失敗でない行＝ok・全部ブレインの null＝網（screen に入る問題）か null・それ以外の失敗＝err */
export function rowStateOf(rows: ReadonlyArray<{ id: string; error?: unknown }>, id: string, screen: ReadonlySet<string>): SideState {
  const mine = rows.filter((r) => r.id === id);
  if (!mine.length) return "なし";
  if (mine.some((r) => !r.error)) return "ok";
  return mine.some((r) => /ブレインが null/.test(String(r.error))) ? (screen.has(id) ? "網" : "null") : "err";
}
export type Unmeasurable = { usable: boolean; unmeasurable: string[]; why: Record<string, string>; measurable: number; compared: number; line: string };
export function unmeasurableRule(o: { ids: readonly string[]; compared: readonly string[]; eff?: readonly string[]; guards?: readonly string[]; state: (id: string) => { cur: SideState; base: SideState }; employee?: ReadonlySet<string>; maxShare?: number }): Unmeasurable {
  const cmp = new Set(o.compared);
  const why: Record<string, string> = {};
  for (const id of o.ids) {
    if (cmp.has(id)) continue;
    const s = o.state(id);
    if (s.cur === "網" && s.base === "網") why[id] = "前も今も網の null";
    else if (o.employee?.has(id) && s.cur === "なし" && s.base === "なし") why[id] = "従業員の番";
  }
  const un = o.ids.filter((id) => why[id]);
  const meas = o.ids.filter((id) => !why[id]);
  const guards = new Set(o.guards ?? []);
  const targets = o.eff && o.eff.length ? o.eff.filter((x) => meas.includes(x)) : meas.filter((x) => !guards.has(x));
  const cmpN = meas.filter((x) => cmp.has(x)).length;
  const max = o.maxShare ?? UNMEASURABLE_MAX_SHARE;
  const share = o.ids.length ? un.length / o.ids.length : 0;
  const usable = un.length > 0 && cmpN === meas.length && cmpN > 0 && targets.length > 0 && share <= max + 1e-9;
  const list = un.map((id) => `${id}（${why[id]}）`).join("・");
  const tail = usable ? "" : share > max + 1e-9 ? `・測れない問題が ${Math.round(share * 100)}%（2割まで）` : cmpN < meas.length ? "・測れる問題にも欠け" : "・測れる狙いが無い";
  const line = un.length ? `試行で測れない ${un.length}問: ${list}＝Claude の最後の回で確かめる・測れる問題は ${cmpN}/${meas.length}問比べた${tail}` : "";
  return { usable, unmeasurable: un, why, measurable: meas.length, compared: cmpN, line };
}
