// app/lib/promise-read-mark.ts — 約束の読み（PROMISE_READ_UNIFIED）を書き手の側で読んだ所の記録だけの印（#152・作業員A・2026-11-30・統括役の決め）
//
// PROMISE_READ_UNIFIED は書き手の側の6か所（compose-blueprint・conductor-focus・conductor-our-side・exchange-ledger・second-message-materials・writing-blueprint）で読み、
//   ブレインの material_marks には出ない＝書き手の試験（brain-exam の下書きの段）で効く問題を拾えなかった。
//   ここは印を付ける口だけ（純関数・画面からも読める・node の部品を使わない）。数える器は promise-read-mark-server.ts（AsyncLocalStorage）が
//   globalThis に置き、器が無い所（画面・テスト）では何もしない＝中身は1字も変わらない
export type PromiseReadSite = "compose_blueprint" | "conductor_focus" | "conductor_our_side" | "exchange_ledger" | "second_message" | "writing_blueprint";
type Hook = (site: PromiseReadSite) => void;
const G = globalThis as { __promiseReadMarkHook?: Hook };
/** 統一の読みを使った所で呼ぶ（器が無ければ何もしない） */
export function notePromiseRead(site: PromiseReadSite): void {
  try { G.__promiseReadMarkHook?.(site); } catch { /* 印だけ */ }
}
/** 器を置く（サーバーだけ・promise-read-mark-server から） */
export function setPromiseReadMarkHook(h: Hook | undefined): void { G.__promiseReadMarkHook = h; }
