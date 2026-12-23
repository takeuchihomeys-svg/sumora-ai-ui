// scripts/lib/exam-runs-resync.ts — 係（exam-conductor）の結果のファイルを exam_runs に入れ直す時の選び方（純関数・DB も LLM も使わない）
//
// 2026-12-23 W2（統括役の頼み）: 12/15〜12/23 の係は鍵なしの env で動き、結果は exam-queue/results/<label>.json にだけ残った（exam_runs は 12/13〜12/22 に0行）。
//   入れ直す物: 結果のファイル（<label>.json・.reps/.underlay/.leak-note は結果でない）で、時刻（at・無ければファイルの時刻）が窓の中、かつ exam_runs に無い label だけ。
//   今ある行は上書きしない（消さない・同じ label は今の行のまま）
export const NOT_RESULT_RE = /\.(?:reps|underlay|leak-note)\.json$/;

/** 結果のファイルの名前か（<label>.json・label に点を含まない） */
export function isQueueResultFile(name: string): boolean {
  return /^[^.]+\.json$/.test(name) && !NOT_RESULT_RE.test(name);
}

/** JST の日付（YYYY-MM-DD）の0時を ISO に */
export function jstDayStartIso(day: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day.trim());
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - 9 * 3_600_000;
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** 結果の時刻（at があればそれ・無ければファイルの時刻）が [since, until) の中か */
export function resultInWindow(at: string | null | undefined, fileMtimeMs: number, sinceIso: string, untilIso: string | null): boolean {
  const ms = at && Number.isFinite(Date.parse(at)) ? Date.parse(at) : fileMtimeMs;
  if (!Number.isFinite(ms)) return false;
  return ms >= Date.parse(sinceIso) && (untilIso == null || ms < Date.parse(untilIso));
}

/** 入れ直さない結果（係の finish を通らない物＝固まりの印 stale・label の無い物）。入れる物は null */
export function resyncSkipReason(result: Record<string, unknown> | null | undefined): string | null {
  if (!result || typeof result !== "object" || Array.isArray(result)) return "読めない";
  if (result.stale === true) return "固まりの印（係が済みに移しただけ・finish を通らない＝DB に書かない形）";
  return null;
}

export type ResyncPlanItem = { label: string; day: string; inDb: boolean };
/** 入れる物の計画: DB にある label は入れない。日ごとの数（JST）も返す */
export function resyncPlan(items: Array<{ label: string; atMs: number }>, inDb: ReadonlySet<string>): { insert: string[]; already: string[]; byDay: Record<string, { files: number; insert: number }> } {
  const insert: string[] = [], already: string[] = [], byDay: Record<string, { files: number; insert: number }> = {};
  for (const it of items) {
    const day = new Date(it.atMs + 9 * 3_600_000).toISOString().slice(0, 10);
    const d = (byDay[day] ??= { files: 0, insert: 0 });
    d.files++;
    if (inDb.has(it.label)) already.push(it.label);
    else { insert.push(it.label); d.insert++; }
  }
  return { insert, already, byDay };
}
