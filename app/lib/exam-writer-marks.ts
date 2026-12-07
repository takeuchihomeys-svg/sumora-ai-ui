// app/lib/exam-writer-marks.ts — 書き手の側の部品の印（下書き・最終チェック）を試験の係へ渡す（作業員L・2026-11-29 晩・台帳 #884）
//   今の印は brain.material_marks だけ＝ブレインの材料の部品しか「効く問題」を拾えない。下書きの段（generate-reply）で動く部品
//   （FINAL_CHECK_GATE ほか）は、試験の結果の行の draft.marks に印を置き、辞書・届きの読みが brain の印と合わせて読む。
//   渡し方: 試験（brain-exam・同じ process で POST を呼ぶ）が本文に examWriterMarksKey を付けた時だけ、route が globalThis の箱に置く。
//   本番（キーが無い・shadowNoWrite でない）は何もしない。本文・プロンプト・保存する物は変えない（記録だけ）。
export type WriterMarks = Record<string, number>;
type Sink = Record<string, WriterMarks>;
const sink = (): Sink => {
  const g = globalThis as { __examWriterMarks?: Sink };
  if (!g.__examWriterMarks) g.__examWriterMarks = {};
  return g.__examWriterMarks;
};

/** 最終チェックの要否の判定などから印を作る（純関数）。gate は判定した番だけ（off＝影の運用でも判定は付く＝効く問題の印） */
export function writerMarksOf(o: { gate?: { run?: string; applied?: boolean } | null }): WriterMarks {
  const m: WriterMarks = {};
  if (o.gate) {
    m.fc_gate_judged = 1;
    if (o.gate.run === "skip") m.fc_gate_skip = 1; // 省ける候補（FINAL_CHECK_GATE=on の時だけ実際に省く）
    if (o.gate.applied) m.fc_gate_applied = 1;
  }
  return m;
}

/** route が置く（キーが無い・印が空なら何もしない） */
export function putExamWriterMarks(key: string | null | undefined, marks: WriterMarks): void {
  if (!key || !Object.keys(marks).length) return;
  sink()[key] = marks;
}

/** 試験の係が受け取る（受け取ったら箱から消す） */
export function takeExamWriterMarks(key: string): WriterMarks | null {
  const s = sink();
  const m = s[key] ?? null;
  delete s[key];
  return m;
}
