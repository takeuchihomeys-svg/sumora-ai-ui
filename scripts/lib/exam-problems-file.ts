// scripts/lib/exam-problems-file.ts — brain-exam に別の問題の置き場を渡す口（--problems=<path> の1つだけ・既定は今のまま problems.json）。純関数・LLM 0・DB 0
//
// 2026-12-26 作業員W2（台帳 #1682 ②・統括役の決め 12/26 10時台 ③「brain-exam に別の問題の置き場を渡す口（--problems=<path> の1つだけ・既定は今のまま problems.json）は作ってよい」）:
//   形: 入口の分かれ道は2つだけ＝ 付けない（今まで通り problems.json・共有の置き場で埋める・spec に無い問題は回さない）／付ける（その置き場の問題だけを読む・共有の置き場も spec も見ない）。
//   前提: 別の置き場は全部の記録の物差し（scripts/full-record-solve.ts の夜の回）が作る自動の問題（id は fr- で始まる・spec.json に無い）。
//     場面に申込の書類・個人の値の印が残る問題を回さない門（brain-exam の dropScenePii）はどちらの道でも通す（ここは道を選ぶだけ）。
//   断る組み合わせ（黙って今の組と混ぜない）:
//     --baseline*（前の取り置きは problems.json の組を main で回した物＝別の置き場の問題には無い・前を作る子は problems.json を写す）
//     --select（RAG で選ぶ目録 exam_problem_index は problems.json の問題だけ）
//     空の値・.json でない・spec.json を指す（問題でなく正解の表）
//   problems.json そのものを指した時は付けないのと同じ（道は1つ）
import { normalize } from "node:path";

export const DEFAULT_PROBLEMS_FILE = "scripts/brain-exam/problems.json";
const SPEC_FILE_RE = /(?:^|[\\/])spec\.json$/i;

export type ProblemsPick = { path: string | null; refuse: string | null };

const same = (a: string, b: string) => normalize(a).replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase() === normalize(b).replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase();

/** 引数から問題の置き場を選ぶ（path: null＝今まで通り problems.json）。refuse があれば回さない */
export function problemsFileOf(argv: ReadonlyArray<string>): ProblemsPick {
  const hits = argv.filter((a) => a === "--problems" || a.startsWith("--problems="));
  if (!hits.length) return { path: null, refuse: null };
  if (hits.length > 1) return { path: null, refuse: "--problems は1つだけ（2つ以上の置き場は混ぜない）" };
  const raw = hits[0] === "--problems" ? "" : hits[0].slice("--problems=".length).trim().replace(/^["']|["']$/g, "");
  if (!raw) return { path: null, refuse: "--problems=<path> の値が空（問題の置き場の json を書く）" };
  if (!/\.json$/i.test(raw)) return { path: null, refuse: `--problems は問題の置き場の .json だけ（${raw}）` };
  if (SPEC_FILE_RE.test(raw)) return { path: null, refuse: `--problems に spec.json は渡さない（正解の表で、問題の置き場ではない・${raw}）` };
  if (same(raw, DEFAULT_PROBLEMS_FILE)) return { path: null, refuse: null };
  const bad = argv.find((a) => /^--baseline(?:[=-]|$)/.test(a));
  if (bad) return { path: null, refuse: `--problems と ${bad.split("=")[0]} は一緒に使わない（前の取り置きは problems.json の組を main で回した物・別の置き場の問題には無い）` };
  const sel = argv.find((a) => a === "--select" || a.startsWith("--select="));
  if (sel) return { path: null, refuse: "--problems と --select は一緒に使わない（RAG で選ぶ目録は problems.json の問題だけ）" };
  return { path: raw, refuse: null };
}
