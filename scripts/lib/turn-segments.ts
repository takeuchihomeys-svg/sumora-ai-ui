// scripts/lib/turn-segments.ts — 竹内さんの番の切り方の正本（純関数・DB/LLM なし・本文は読まない＝送り手・時刻・書き手だけ）
// 2026-12-25 作業員W2（台帳 #1682・統括役の決め1 12/25 2時「guideTurnsOf を fullTurnsOf に揃える（はい）」・KB b8746c44・0769f158）:
//   全部の記録の物差し（full-record-turns.fullTurnsOf）と申込までの地図の監査（guide-measure.guideTurnsOf の fullTurns）が同じ番を数えるよう、
//   番の切り方をここ1か所に置く。2つが別々に切り方を持っていたので、12/25 の全部の記録の表で竹内さんの番 2,179 のうち 865（40%）を
//   地図の監査が数えていなかった（最初の通が AIX の番・従業員が先に返した並びで竹内さんが続けた番・追客の番）。切り方を変える時はここだけを直す。
//
// 番＝お客様の束の後のこちらの並び（次のお客様の通まで）を、前の通から FOLLOWUP_GAP_MS 以上空いた所で切った1切れ。
//   書き手（writer）の番だけ返す: 切れの中で最初に分かった書き手が writer なら切れの始めから（first／追客は followup）、
//   違えば切れの中の writer の最初の通から（after_other）。writer の通が無い切れは返さない。
//   writer=null は書き手が1通も分からない切れだけ（数えるため）・writer="*" は書き手を問わない（スタッフ全員の番・切れの始めから）

/**
 * 2026-12-25 W2（統括役の点検 2「番の単位」）: こちらの並びの中で、前のこちらの通から FOLLOWUP_GAP_MS 以上空いた通は追客の番にする。
 *   12/25 本番: 竹内さんの送信で、前の通もこちら・24時間以上空いた物 167通（6時間以上 211・1時間以上 275）
 */
export const FOLLOWUP_GAP_MS = 24 * 3_600_000;

export type SegMsg = { sender: string; created_at: string; staff_writer?: string | null };
export type TurnJoined = "first" | "after_other" | "followup";
export type TurnSeg = {
  /** 番の最初のこちらの通（writer の最初の通）の位置（古い順の添字） */ start: number;
  /** 切れ（from から to の前まで） */ from: number; to: number;
  /** 番の前のお客様の束（burstFrom から burstTo の前まで・追客の番も同じ束） */ burstFrom: number; burstTo: number;
  /** 次のお客様の通の位置（無ければ通の数） */ nextCust: number;
  /** この切れがこちらの並びの最後か（最後でなければ次は自分の追客＝お客様の返事はまだ来ていない） */ last: boolean;
  joined: TurnJoined;
  /** 番の終わり（次の切れの始め・無ければ次のお客様の通・それも無ければ null） */ endAt: string | null;
  /** 番の書き手（writer="*" の時は切れの中で最初に分かった書き手・分からなければ null） */ writer: string | null;
  /** 追客の番だけ: こちらの前の通の時刻（本番 brain-core の lastStaffAtIfStaffLast と同じ形）。ほかは null */ prevOursAt: string | null;
};

/** ms は古い順に並べて渡す（並べ替えはしない＝添字を呼ぶ側の配列と揃える） */
export function turnSegmentsOf(ms: ReadonlyArray<SegMsg>, o: { writer?: string | null; gapMs?: number } = {}): TurnSeg[] {
  const writer = o.writer === undefined ? "takeuchi" : o.writer;
  const gapMs = o.gapMs ?? FOLLOWUP_GAP_MS;
  const out: TurnSeg[] = [];
  for (let i = 1; i < ms.length; i++) {
    if (ms[i].sender === "customer" || ms[i - 1].sender !== "customer") continue;
    let k = i; while (k < ms.length && ms[k].sender !== "customer") k++;
    const nextCustAt = k < ms.length ? ms[k].created_at : null;
    let j = i - 1; while (j > 0 && ms[j - 1].sender === "customer") j--;
    const segs: Array<{ from: number; to: number }> = [];
    let s0 = i;
    for (let q = i + 1; q < k; q++) if (Date.parse(ms[q].created_at) - Date.parse(ms[q - 1].created_at) >= gapMs) { segs.push({ from: s0, to: q }); s0 = q; }
    segs.push({ from: s0, to: k });
    for (let si = 0; si < segs.length; si++) {
      const { from, to } = segs[si];
      let w: string | null = null;
      for (let q = from; q < to; q++) { const sw = ms[q].staff_writer; if (sw) { w = sw; break; } }
      let off = 0;
      if (writer === "*") { /* 書き手を問わない＝切れの始めから */ }
      else if (writer === null) { if (w !== null) continue; }
      else if (w !== writer) {
        off = -1;
        for (let q = from; q < to; q++) if (ms[q].staff_writer === writer) { off = q - from; break; }
        if (off < 0) continue;
      }
      out.push({
        start: from + off, from, to, burstFrom: j, burstTo: i, nextCust: k, last: si + 1 === segs.length,
        joined: si > 0 ? "followup" : off > 0 ? "after_other" : "first",
        endAt: si + 1 < segs.length ? ms[segs[si + 1].from].created_at : nextCustAt,
        writer: writer === "*" ? w : writer, prevOursAt: si > 0 ? ms[from - 1].created_at : null,
      });
    }
  }
  return out;
}
