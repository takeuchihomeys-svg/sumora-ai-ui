// app/lib/staged-conv-server.ts — 会話の入れ物の無い所（送信・受信・cron の1件）で、その会話の段を読む（サーバー専用・2026-12-06 作業員D）
//   loadSwitchStageCtx で表を読み（同じ番は使い回し）、その会話の入れ物の中で fn を回す。表が読めない時は env だけ（今と同じ）
import { loadSwitchStageCtx, runWithSwitchStage } from "./switch-stage";

/** その会話の入れ物の中で fn を回す（fn の中の stagedOn・stagedOnGlobal が会話の段を読む） */
export async function withConversationStage<T>(conversationId: string | null | undefined, fn: () => T): Promise<T> {
  const ctx = await loadSwitchStageCtx(conversationId ?? null);
  return runWithSwitchStage(ctx, fn);
}
