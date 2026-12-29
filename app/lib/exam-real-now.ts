// app/lib/exam-real-now.ts — 試験の時計の外の「本当の今」（2026-12-29 作業員W2・台帳 #2037 (A3)）
//
// 試験（scripts/lib/exam-clock.ts の installExamClock）は Date を差し替え、Date.now()／new Date() を元の番の時刻（仮の今）に戻す。
//   試験だけで使う「OpenAI の使用額の線」（llm-alt-provider の examOpenaiStopWhy）は、本番が毎時書く控えの1行（書いた時刻＝本当の今）を読む。
//   仮の今で比べると控えが「先の時刻」に見え、examBudgetOf が null（決められない＝止めない）を返す。
//   12/27 に試験の時計が全部の回で既定 on（EXAM_FROZEN_CLOCK_ALL）になってから、試験の OpenAI の線は効いていなかった
//   （12/29 本番の控え at=01:00:19Z: 本当の今で読むと決まる・仮の今 1時間／1日／3日／6日前は全部 null）。
// 本番と、試験の時計を入れていない所は差し替えが無い＝Date.now() と同じ値。このファイルは何も読み込まない。
export const EXAM_REAL_NOW_KEY = "__sumoraExamRealNow";

/** 本当の今（ミリ秒）。試験の時計が入っていれば差し替える前の時計・無い／読めない時は Date.now() */
export function examRealNowMs(): number {
  try {
    const f = (globalThis as Record<string, unknown>)[EXAM_REAL_NOW_KEY];
    if (typeof f === "function") {
      const v = Number((f as () => unknown)());
      if (Number.isFinite(v)) return v;
    }
  } catch { /* 読めない時は Date.now() */ }
  return Date.now();
}
