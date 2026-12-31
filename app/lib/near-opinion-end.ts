// app/lib/near-opinion-end.ts — 入口の意見の読みが「どう終わったか」の言葉（書く側と読む側を1か所に・純関数・import なし）
//
// 2026-12-26 作業員W1（台帳 #1789・柱3・統括役の頼み「黙って null になる理由を記録し、時計で切れた数だけを分ける」・記録だけ・スイッチなし・LLM 0・DDL なし・KB 83e9229f 静かに壊れる）:
//   入口の意見は「読み（conductor-near-opinion-server.nearOpinionForTurn）」と「時計（brain-core の待ち 2秒／NEAR_OPINION_WAIT=on で 5秒）」の早い方で終わる。
//   今までは読みが空で返った番も時計で切れた番も digest.nop "timeout" の1語で、30日の "timeout" 769 のうち 248 は時計の前に空で返った番（申込の線の内側）だった。
//   埋め込み・近さの引き（RPC）・例外で黙って空になった番は、記録に出ず数えられなかった。
//   ① 形: 分かれ道（読みの終わり方: 答えた ok／空で返した cut・sit・emb・rpc・err／時計 clock）。合流は今まで通り（空と時計は材料の1行なし→ブレインは今まで通り）。
//   ② 前提: 先に終えた側が、終えたその時に trace.end へ書く（先に書いた方が残る）。材料の先読み（BRAIN_MATERIAL_PARALLEL）で受け取りが遅れても順は崩れない。
//      例外: trace を渡さない呼び方（予算と止め時の 0.65 等）は何も書かない。
//   ③ 入れ物: digest.nop（meta.near_opinion）は変えない＝文の統括の「近い番の意見」の行・AIX の統括の札選び・届いたかの確かめが読む値は1字も変わらない。
//      空の番（nop "timeout"）だけ meta.near_opinion_end → digest.noe（8字）に先に終えた側を残す。今の brain:material_timeout:near_opinion（nop だけで数える）は変わらない。
//   ④ 言い直し: 時間切れの数を「時計で切れた数」と「読みが空で返った数（理由ごと）」に分けて、時計の数だけを brain:material_timeout:near_opinion_clock に書く。
// テスト: app/lib/__tests__/near-opinion-end.test.ts

/** 読みが空で返した理由。cut＝申込の線の守り（線の内側・線が読めない・記入済みの申込フォーム）／sit＝状況の文が作れない（読みの例外・空の文）／
 *  emb＝埋め込みが空／rpc＝近さの引き（match_conductor_focus）の失敗／err＝その他の例外 */
export const NEAR_OPINION_NULL_WHY = ["cut", "sit", "emb", "rpc", "err"] as const;
export type NearOpinionNullWhy = (typeof NEAR_OPINION_NULL_WHY)[number];
/** 読みと時計のどちらが先に終えたか: ok＝読みが答えを返した（意見の有無は問わない）・clock＝時計・cut〜err＝読みが空で返した理由 */
export type NearOpinionEnd = "ok" | "clock" | NearOpinionNullWhy;
/** 記録の1語（空の番だけ）: 先に終えた側。unk＝どちらも書いていない（今の作りでは起きない・起きたら印の付け忘れ） */
export type NearOpinionEndMark = "clock" | NearOpinionNullWhy | "unk";

/** 先に終えた側を書く（先に書いた方が残る）。trace が無い呼び方では何もしない */
export function markNearOpinionEnd(trace: { end?: string } | null | undefined, end: NearOpinionEnd): void {
  if (trace) trace.end ??= end;
}

/** digest.noe の1語を読む（clock・cut〜err はそのまま・それ以外の字は unk・空は null） */
export function nearOpinionEndOfDigest(noe: string | null | undefined): NearOpinionEndMark | null {
  const s = String(noe ?? "").trim();
  if (!s) return null;
  if (s === "clock") return "clock";
  return (NEAR_OPINION_NULL_WHY as readonly string[]).includes(s) ? (s as NearOpinionNullWhy) : "unk";
}

export type NearOpinionEndCounts = {
  /** nop が "timeout" の番（今の brain:material_timeout:near_opinion の分子と同じ数え） */
  timeout: number;
  /** そのうち時計で切れた番 */
  clock: number;
  /** そのうち読みが空で返った番（理由ごと・unk を含む） */
  nullBy: Record<NearOpinionNullWhy | "unk", number>;
  /** そのうち noe の無い番（#1789 の出しより前の記録）＝時計か空か分からない */
  noMark: number;
};
/** 判断の記録の並び（digest.nop・digest.noe）から、時間切れの番の内訳。nop が "timeout" でない番は数えない（noe があっても） */
export function nearOpinionEndCounts(rows: ReadonlyArray<{ nop?: string | null; noe?: string | null }>): NearOpinionEndCounts {
  const out: NearOpinionEndCounts = { timeout: 0, clock: 0, nullBy: { cut: 0, sit: 0, emb: 0, rpc: 0, err: 0, unk: 0 }, noMark: 0 };
  for (const r of rows) {
    if (r.nop !== "timeout") continue;
    out.timeout++;
    const e = nearOpinionEndOfDigest(r.noe);
    if (e === null) out.noMark++;
    else if (e === "clock") out.clock++;
    else out.nullBy[e]++;
  }
  return out;
}

/** 空で返った番の数（理由の合計） */
export const nearOpinionNullTotal = (c: NearOpinionEndCounts): number => Object.values(c.nullBy).reduce((a, b) => a + b, 0);
