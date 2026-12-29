// scripts/lib/exam-null-named.ts — 試験の null に理由の名前が付いているかの点検（改善の流れの点検 exam_null_named の事実と判定・LLM なし・DB なし）
//
// 2026-12-29 作業員W2（台帳 #2036 ③・統括役 12/28「③ 名前の無い null が出た朝は、改善の流れの点検（scripts/lib/improve-flow-bottlenecks.ts）で
//   赤になる行を1本足して、試験も付ける。次に別の型の null が出ても隠れないようにするためです。」）:
//   14日で 7回・53回・14問の null が「理由の行なし」に沈み、名前が無いので型として数えられなかった
//   （訳は app/lib/test-replay-floor の線の控えの古さ・0767edbe6／名前は exam-null-watch の brainAbortOf と写した通の行で付けた）。
//   直近2晩の晩の結果（exam-queue/results/<label>.out.log）を exam-null-watch で読み、網でない null のうち名前の無い物を数える。
//   1回でもあれば赤（名前を足すまで＝次の型を隠さない）。名前は exam-null-watch に足す（brain-core の止まりの行・写した通の行・⛔ の行）。
import { existsSync } from "node:fs";
import { runExamNullWatch, NULL_REASON_NONE } from "./exam-null-watch";
import { nightKeyOf } from "./exam-night-jobs";

/** 開く結果の新しさ（直近2晩を数えるので 60時間） */
export const NULL_NAMED_WINDOW_H = 60;

export type ExamNullNamedFact = {
  nights: string[];
  /** 数えた回（組）の数・null の回・名前の無い null の回 */
  runs: number;
  nulls: number;
  unnamed: number;
  /** 網でない null の理由ごとの回（名前の無い物は NULL_REASON_NONE） */
  reasons: Record<string, number>;
  unnamedLabels: Array<{ label: string; unnamed: number; nulls: number }>;
};

/** 事実を集める（ファイルだけ）。置き場が無ければ null */
export function examNullNamedFactOf(resultsDir: string, nowMs: number): ExamNullNamedFact | null {
  if (!existsSync(resultsDir)) return null;
  try {
    const nights = [...new Set([nightKeyOf(nowMs), nightKeyOf(nowMs - 86_400_000)])];
    const f: ExamNullNamedFact = { nights, runs: 0, nulls: 0, unnamed: 0, reasons: {}, unnamedLabels: [] };
    for (const night of nights) {
      const { sum } = runExamNullWatch(resultsDir, night, { minMtimeMs: nowMs - NULL_NAMED_WINDOW_H * 3_600_000 });
      f.runs += sum.labels.length;
      f.nulls += sum.nulls;
      for (const [k, v] of Object.entries(sum.reasons)) f.reasons[k] = (f.reasons[k] ?? 0) + v;
      for (const l of sum.labels) {
        const n = l.reasons[NULL_REASON_NONE] ?? 0;
        if (n) f.unnamedLabels.push({ label: l.label, unnamed: n, nulls: l.nulls });
      }
    }
    f.unnamed = f.reasons[NULL_REASON_NONE] ?? 0;
    f.unnamedLabels.sort((a, b) => b.unnamed - a.unnamed || a.label.localeCompare(b.label));
    return f;
  } catch { return null; }
}

const topOf = (m: Record<string, number>, n: number) => Object.entries(m).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([k, v]) => `${k} ${v}`).join("・");

/** 判定（純）: 名前の無い null が1回でもあれば赤。読めなければ ？ */
export function examNullNamedVerdict(f: ExamNullNamedFact | null | undefined): { state: "ok" | "bad" | "unknown"; why: string } {
  if (!f) return { state: "unknown", why: "試験の結果の置き場を読めなかった" };
  if (!f.runs) return { state: "ok", why: `直近2晩（${f.nights.join("・")}）に数える回なし` };
  if (f.unnamed > 0) {
    const where = f.unnamedLabels.slice(0, 3).map((l) => `${l.label} ${l.unnamed}/${l.nulls}`).join("・");
    return { state: "bad", why: `名前の無い null ${f.unnamed}回（null ${f.nulls}回のうち・${where}）＝null の行の前の brain-core の行・⛔ の行・写した通の行を見て exam-null-watch に名前を足す` };
  }
  const named = Object.fromEntries(Object.entries(f.reasons).filter(([k]) => k !== NULL_REASON_NONE));
  return { state: "ok", why: f.nulls ? `null ${f.nulls}回は全部名前あり（${topOf(named, 3) || "網の止まりだけ"}）` : `回 ${f.runs}・null なし` };
}
