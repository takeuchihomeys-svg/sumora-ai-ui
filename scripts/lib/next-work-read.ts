// scripts/lib/next-work-read.ts — 戻り先の試験の印が全部結果を持ったか（exam_runs）を読む（読むだけ・LLM 0・小さい読み1回）
//
// 2026-12-29 統括役（台帳 #2063・KB 303df21a）: scripts/next-work.ts（持ち主ごとの次）と scripts/check-improve-flow.ts（行 return_to_returned）が
//   同じ読みを使う。判定は純関数 labelsLandedAtOf（scripts/lib/next-work.ts）。exam_runs は係が1本終わるたびに label ごとに1行（同じ label は上書き）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { labelsLandedAtOf } from "./next-work";

/** 読む印の数の上限（戻り先は数本・印は1本に数個＝余裕を見て 200） */
const MAX_LABELS = 200;

/** testing の戻り先ごとに、試験の印が全部結果を持った一番遅い時刻（持っていない戻り先は入れない）。読めなければ null（判定は今まで通りの「待ち」） */
export async function landedAtByTarget(
  sb: SupabaseClient,
  targets: ReadonlyArray<{ id: number; stage: string; exam_labels: string[] | null }>,
): Promise<Map<number, string> | null> {
  const testing = targets.filter((t) => t.stage === "testing" && (t.exam_labels ?? []).length > 0);
  const labels = [...new Set(testing.flatMap((t) => t.exam_labels ?? []).map((l) => String(l).trim()).filter(Boolean))].slice(0, MAX_LABELS);
  const out = new Map<number, string>();
  if (!labels.length) return out;
  const { data, error } = await sb.from("exam_runs").select("label, ran_at, created_at").in("label", labels).limit(500);
  if (error) return null;
  const runs = ((data ?? []) as Array<{ label: string; ran_at: string | null; created_at: string | null }>).map((r) => ({ label: r.label, at: r.ran_at ?? r.created_at }));
  for (const t of testing) {
    const at = labelsLandedAtOf(t.exam_labels, runs); // 上限で切った印は結果が無い扱い＝null（待ちのまま・赤にしない側）
    if (at) out.set(t.id, at);
  }
  return out;
}
