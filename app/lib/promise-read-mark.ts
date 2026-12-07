// app/lib/promise-read-mark.ts — 約束の読み（PROMISE_READ_UNIFIED）を書き手の側で読んだ所の記録だけの印（#152・作業員A・2026-11-30・統括役の決め）
//
// PROMISE_READ_UNIFIED は書き手の側の6か所（compose-blueprint・conductor-focus・conductor-our-side・exchange-ledger・second-message-materials・writing-blueprint）で読み、
//   ブレインの material_marks には出ない＝書き手の試験（brain-exam の下書きの段）で効く問題を拾えなかった。
//   2026-12-01: 書き手の印の一般の口（writer-mark）に寄せた。印は promise_read_unified（合計）と promise_read:<所>（所ごと）
import { noteWriterMark } from "./writer-mark";
export type PromiseReadSite = "compose_blueprint" | "conductor_focus" | "conductor_our_side" | "exchange_ledger" | "second_message" | "writing_blueprint";
/** 統一の読みを使った所で呼ぶ（器が無ければ何もしない） */
export function notePromiseRead(site: PromiseReadSite): void {
  noteWriterMark("promise_read_unified");
  noteWriterMark(`promise_read:${site}`);
}
