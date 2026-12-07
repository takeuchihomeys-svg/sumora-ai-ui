// app/lib/writer-mark.ts — 書き手・2通目・出口の段の「記録だけの印」を付ける口（作業員A・2026-12-01・統括役の決め①）
//
// ブレインの段の印は material_marks（meta）に残るが、書き手（generate-reply）・AIX の文（aix-template-generate・aix/action）・出口の印は
//   残す所が無く、試験で「スイッチが効いた番」を拾えなかった（built_off の書き手の段 26件）。#152 の約束の読みの印（promise-read-mark）を一般にした口。
//   ここは印を付けるだけ（純関数・画面からも読める・node の部品を使わない）。数える器は writer-mark-server.ts（AsyncLocalStorage）が globalThis に置き、
//   器が無い所（画面・テスト・器の外）では何もしない＝中身は1字も変わらない。印は「スイッチが on の枝に入って、文の入力か出力を変えた時」だけ付ける
type Hook = (key: string, n: number) => void;
const G = globalThis as { __writerMarkHook?: Hook };
/** 書き手の側の印（キーは writer-marks-table の値）。器が無ければ何もしない */
export function noteWriterMark(key: string, n = 1): void {
  try { if (n > 0) G.__writerMarkHook?.(key, n); } catch { /* 印だけ */ }
}
/** 器を置く（サーバーだけ・writer-mark-server から） */
export function setWriterMarkHook(h: Hook | undefined): void { G.__writerMarkHook = h; }
