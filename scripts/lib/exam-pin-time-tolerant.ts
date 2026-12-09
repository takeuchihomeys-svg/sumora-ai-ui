// scripts/lib/exam-pin-time-tolerant.ts — 前の main の答え（pin）を使う時、要求の違いが「N分前・N時間前・N日経過」の小さなずれだけなら同じとみる（既定 off）
//
// 2026-12-09 作業員L2代目（統括役の頼み: 昼の 12本で前の main の使い回しが 0問・見込みの時間の3〜5割を前の作り直しに使っていた）:
//   今日の下見（*.inputdiff.json）で最初に違った所を録音の本文で比べた（37件・scratchpad の why-changed）。
//   同じ問題・近い時刻の2回で、相対の時刻の数だけが1刻みずれていた物が 10件:
//     【直近AIXアクション】「12分前」→「11分前」・【⏱ 送信と返信のバランス】「3.7日経過」→「3.8日経過」「16.7時間経過」→「16.9時間経過」・
//     ピッカーの「物件のピックアップ（4分前）」→「（3分前）」・「39時間前」→「40時間前」
//   時計の合わせ直し（EXAM_CLOCK_ANCHOR）はブレインを呼ぶ直前だが、材料を集める数十秒〜1分の間も時計は進む＝刻みの境い目の近くでは回ごとに1刻み変わる。
//   ブレインの判断を変える違いではない（同じ場面の同じ経過）。→ この違いだけの時は前の main の答えを使う（下見で「同じ」に数える）。
//   守り: 相対の時刻の数の個数と単位が全部同じ・それ以外の字は全部同じ・ずれは1つずつ「1刻み（小数は 0.1・整数は 1）または 5%」まで。
//   止める・始める: EXAM_PIN_TIME_TOLERANT=on（既定 off）

export const pinTimeTolerantOn = (env: Record<string, string | undefined> = process.env): boolean => String(env.EXAM_PIN_TIME_TOLERANT ?? "").trim().toLowerCase() === "on";

/** 相対の時刻の言い方（数＋単位＋前/経過）。単位の後に「前」「経過」が付く物だけ（日付・件数・％は含めない） */
const REL_RE = /(\d+(?:\.\d+)?)(分|時間|日)(前|経過)/g;

export type RelTok = { v: number; dec: number; unit: string; tail: string };
/** 本文から相対の時刻を抜き、数を印に替えた形（純関数） */
export function splitRelTimes(s: string): { shape: string; toks: RelTok[] } {
  const toks: RelTok[] = [];
  const shape = s.replace(REL_RE, (_m, n: string, unit: string, tail: string) => {
    toks.push({ v: Number(n), dec: n.includes(".") ? n.split(".")[1].length : 0, unit, tail });
    return `\u0000${unit}${tail}`;
  });
  return { shape, toks };
}

/** 2つの要求が「相対の時刻の小さなずれ」だけ違うか（全く同じ時は false＝呼ぶ側は普通の一致で拾う）（純関数） */
export function sameExceptRelTime(a: string, b: string): boolean {
  if (a === b) return false;
  const A = splitRelTimes(a), B = splitRelTimes(b);
  if (!A.toks.length || A.shape !== B.shape || A.toks.length !== B.toks.length) return false;
  let diff = 0;
  for (let i = 0; i < A.toks.length; i++) {
    const x = A.toks[i], y = B.toks[i];
    if (x.unit !== y.unit || x.tail !== y.tail) return false;
    const d = Math.abs(x.v - y.v);
    if (d === 0) continue;
    const step = Math.max(x.dec, y.dec) > 0 ? 0.1 : 1;
    if (d > Math.max(step + 1e-9, Math.max(x.v, y.v) * 0.05)) return false;
    diff++;
  }
  return diff > 0;
}
