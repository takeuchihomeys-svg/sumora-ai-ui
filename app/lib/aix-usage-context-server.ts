// app/lib/aix-usage-context-server.ts（サーバー専用）— AIX_USAGE_CONTEXT_LINE（台帳 #688・段階で読む・既定 off）
// 2026-11-30 作業員A: 今の番の状況（お客様の通の種類×こちらの前の通の種類×直前の AIX）と同じ状況で竹内さんがどう動いたかの1行（aix-usage-context.contextDistributionLine）。
//   表は aix-usage-context-learned.ts（scripts/learn-aix-usage-context.ts の生成物）。DB は読まない（材料の会話と AIX の記録から作る）
import { stagedOn, STAGE_OFF } from "@/app/lib/switch-stage";
import { contextOf, contextDistributionLine, OURS_KIND_VERSION, type UsageProfile } from "@/app/lib/aix-usage-context";
import { AIX_USAGE_CONTEXT, AIX_USAGE_CONTEXT_KIND_VERSION } from "@/app/lib/aix-usage-context-learned";
import { AIX_BUTTON_LABELS } from "@/app/lib/aix-taxonomy";

export function aixUsageContextLineOn(env: Record<string, string | undefined> = process.env): boolean {
  return stagedOn("AIX_USAGE_CONTEXT_LINE", env, STAGE_OFF);
}

export type UsageContextResult = { line: string | null; versionSkew: boolean };
/**
 * 表の版がコードの分け方の版と違う時は1行を出さない（状況の鍵が合わない・versionSkew＝印に残す・統括役の決め 11/30）
 *   table・tableVersion は試験用（既定は生成物）
 */
export function aixUsageContextFor(
  newestFirst: ReadonlyArray<{ sender: string; text: string | null; created_at: string }>, aixLogs: ReadonlyArray<{ aix_type: string | null; created_at: string }>,
  o: { table?: Readonly<Record<string, UsageProfile>>; tableVersion?: string } = {},
): UsageContextResult {
  const ver = o.tableVersion ?? AIX_USAGE_CONTEXT_KIND_VERSION;
  if (ver !== OURS_KIND_VERSION) return { line: null, versionSkew: true };
  return { line: lineFrom(newestFirst, aixLogs, o.table ?? AIX_USAGE_CONTEXT), versionSkew: false };
}
/** 1行だけ（版ずれは null） */
export function aixUsageContextLineFor(newestFirst: ReadonlyArray<{ sender: string; text: string | null; created_at: string }>, aixLogs: ReadonlyArray<{ aix_type: string | null; created_at: string }>): string | null {
  return aixUsageContextFor(newestFirst, aixLogs).line;
}
function lineFrom(newestFirst: ReadonlyArray<{ sender: string; text: string | null; created_at: string }>, aixLogs: ReadonlyArray<{ aix_type: string | null; created_at: string }>, table: Readonly<Record<string, UsageProfile>>): string | null {
  const burst: string[] = []; let i = 0; let custAt: string | null = null;
  for (; i < newestFirst.length && newestFirst[i].sender === "customer"; i++) { burst.unshift(newestFirst[i].text ?? ""); custAt = newestFirst[i].created_at; }
  if (!burst.length || !custAt) return null;
  const prevOurs = i < newestFirst.length ? newestFirst[i].text : null;
  const ca = Date.parse(custAt);
  const prevAix = [...aixLogs].filter((l) => l.aix_type && Date.parse(l.created_at) < ca && ca - Date.parse(l.created_at) < 14 * 86_400_000)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0]?.aix_type ?? null;
  return contextDistributionLine(contextOf({ customerText: burst.join("\n"), prevOursText: prevOurs, prevAix }), table, AIX_BUTTON_LABELS);
}
