// app/lib/prefetch-answer-cache.ts — 画像の先読みが「この会話で on か」の答えを会話 id ごとに覚える（画面からも読む・純関数）
//
// 2026-12-03 作業員A（L2 の指摘・統括役の頼み）: AixModal は答えを1つだけ覚えていて、同じ画面で別の会話に切り替えると前の会話の答えを使っていた
//   （YUMA で on → 他の会話に切り替え → 先にアップロード＝POST は off で弾かれても Storage に溜まる）。会話 id ごとに覚え、聞くのは会話ごとに1回だけ。
export function prefetchAnswerFor(cache: Map<string, Promise<boolean>>, conversationId: string, ask: (conversationId: string) => Promise<boolean>): Promise<boolean> {
  if (!conversationId) return Promise.resolve(false);
  let p = cache.get(conversationId);
  if (!p) { p = ask(conversationId).catch(() => false); cache.set(conversationId, p); }
  return p;
}
