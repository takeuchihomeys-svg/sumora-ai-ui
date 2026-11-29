// app/lib/aix-usage-context-server.ts（サーバー専用）— AIX_USAGE_CONTEXT_LINE（台帳 #688・段階で読む・既定 off）
// 2026-11-30 作業員A: 今の番の状況（お客様の通の種類×こちらの前の通の種類×直前の AIX）と同じ状況で竹内さんがどう動いたかの1行（aix-usage-context.contextDistributionLine）。
//   表は aix-usage-context-learned.ts（scripts/learn-aix-usage-context.ts の生成物）。DB は読まない（材料の会話と AIX の記録から作る）
import { stagedOn, STAGE_OFF } from "@/app/lib/switch-stage";
import { contextOf, contextDistributionLine } from "@/app/lib/aix-usage-context";
import { AIX_USAGE_CONTEXT } from "@/app/lib/aix-usage-context-learned";
import { AIX_BUTTON_LABELS } from "@/app/lib/aix-taxonomy";

export function aixUsageContextLineOn(env: Record<string, string | undefined> = process.env): boolean {
  return stagedOn("AIX_USAGE_CONTEXT_LINE", env, STAGE_OFF);
}

/** newestFirst: 会話（新しい順）・aixLogs: AIX の記録（aix_type・created_at） */
export function aixUsageContextLineFor(newestFirst: ReadonlyArray<{ sender: string; text: string | null; created_at: string }>, aixLogs: ReadonlyArray<{ aix_type: string | null; created_at: string }>): string | null {
  const burst: string[] = []; let i = 0; let custAt: string | null = null;
  for (; i < newestFirst.length && newestFirst[i].sender === "customer"; i++) { burst.unshift(newestFirst[i].text ?? ""); custAt = newestFirst[i].created_at; }
  if (!burst.length || !custAt) return null;
  const prevOurs = i < newestFirst.length ? newestFirst[i].text : null;
  const ca = Date.parse(custAt);
  const prevAix = [...aixLogs].filter((l) => l.aix_type && Date.parse(l.created_at) < ca && ca - Date.parse(l.created_at) < 14 * 86_400_000)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0]?.aix_type ?? null;
  return contextDistributionLine(contextOf({ customerText: burst.join("\n"), prevOursText: prevOurs, prevAix }), AIX_USAGE_CONTEXT, AIX_BUTTON_LABELS);
}
