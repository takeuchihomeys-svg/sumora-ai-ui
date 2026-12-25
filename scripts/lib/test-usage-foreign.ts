// scripts/lib/test-usage-foreign.ts — 試験の LLM の使い方（scripts/test-llm-usage.ts）の ④「試験の会話以外の行」の決め（純関数・DB なし）
//
// 2026-12-25 作業員W2（統括役 12/25 03時の頼み・#1698 と一緒の小さな直し）: ④ は YUMA_CONVERSATION_ID だけを試験の会話と見ていた＝
//   試験のレーン（YUMA2〜・app/lib/test-conversations.ts の NO_LINE_TEST_CONVERSATIONS）の行を全部「YUMA 以外 ⛔」と数えた（12/24 の晩 485回）。
//   いつも鳴る見張りは本物の漏れ（お客様の会話に試験が書いた・読んだ）を隠す。→ 試験だけの会話（isTestOnlyConversation＝YUMA と YUMA2〜）に揃える。
//   スタッフの内部の会話（STAFF_INTERNAL）は試験の会話ではない＝数える（試験が触れてはいけない）。手元（env=local）の行は今まで通り数えない
import { isTestOnlyConversation } from "../../app/lib/test-conversations";

export type UsageConvRow = { conversation_id: string | null; env: string | null };
/** 試験の env で、試験だけの会話（YUMA・YUMA2〜）以外の会話に付いた行 */
export function foreignTestRows<T extends UsageConvRow>(rows: ReadonlyArray<T>): T[] {
  return rows.filter((r) => !!r.conversation_id && !isTestOnlyConversation(r.conversation_id) && r.env !== "local");
}
/** 画面に出す会話の id は頭8字だけ（会話の UUID をそのまま出さない） */
export const convHead = (id: string | null | undefined): string => String(id ?? "-").slice(0, 8);
