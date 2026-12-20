/**
 * 拡張の学びの DB の古い行の片付け（DB を読む・書く側）。決まりは app/lib/learn-db-retention.ts。
 *   既定は数えるだけ（dry）。apply でも JST 22時〜翌8時の外では消さない。1回の消す量と時間に上限を付ける（次の晩に続き）。
 */
import { supabase } from "./supabase-server";
import {
  LEARN_DB_RETENTION_DAYS, MOTION_DELETE_MODES, KEEP_SUPERVISOR_LOG_IDS,
  retentionCutoffIso, isRetentionApplyHour, pickSupervisorLogDeletions, chunk, type SupervisorLogLite,
} from "./learn-db-retention";

export type LearnDbRetentionResult = {
  mode: "apply" | "dry";
  applied: boolean;
  why_not_applied: string | null;
  days: number;
  cutoff: string;
  motion: { candidates: number | null; deleted: number };
  supervisor_log: { older_rows: number; candidates: number; kept_daily: number; kept_pinned: number; deleted: number };
  more: boolean;
  error: string | null;
};

const DELETE_CHUNK = 200;

export async function runLearnDbRetention(o: { mode: "apply" | "dry"; nowMs?: number; budgetMs?: number; maxDeletePerTable?: number }): Promise<LearnDbRetentionResult> {
  const now = o.nowMs ?? Date.now();
  const started = Date.now();
  const budget = Math.max(5_000, o.budgetMs ?? 45_000);
  const maxDel = Math.max(0, o.maxDeletePerTable ?? 5_000);
  const cutoff = retentionCutoffIso(now, LEARN_DB_RETENTION_DAYS);
  const inHours = isRetentionApplyHour(now);
  const applied = o.mode === "apply" && inHours;
  const res: LearnDbRetentionResult = {
    mode: o.mode, applied, why_not_applied: o.mode !== "apply" ? "dry（LEARN_DB_RETENTION_MODE=apply の時だけ消す）" : inHours ? null : "営業時間（JST 22時〜翌8時だけ消す）",
    days: LEARN_DB_RETENTION_DAYS, cutoff,
    motion: { candidates: null, deleted: 0 },
    supervisor_log: { older_rows: 0, candidates: 0, kept_daily: 0, kept_pinned: 0, deleted: 0 },
    more: false, error: null,
  };
  const timeLeft = () => Date.now() - started < budget;
  try {
    // ① 動きの記録: 60日より前・自動（aix・ai）・写真を読んでいない行
    const modes = [...MOTION_DELETE_MODES] as string[];
    const cnt = await supabase.from("human_motion_learn").select("id", { count: "exact", head: true })
      .lt("created_at", cutoff).in("mode", modes).is("shot_learn", null);
    if (cnt.error) throw new Error("motion count: " + cnt.error.message);
    res.motion.candidates = cnt.count ?? 0;
    if (applied) {
      while (res.motion.deleted < maxDel && timeLeft()) {
        const page = await supabase.from("human_motion_learn").select("id")
          .lt("created_at", cutoff).in("mode", modes).is("shot_learn", null)
          .order("created_at", { ascending: true }).limit(1000);
        if (page.error) throw new Error("motion ids: " + page.error.message);
        const ids = ((page.data ?? []) as Array<{ id: number }>).map((r) => r.id);
        if (!ids.length) break;
        for (const c of chunk(ids, DELETE_CHUNK)) {
          if (res.motion.deleted >= maxDel || !timeLeft()) break;
          const d = await supabase.from("human_motion_learn").delete().in("id", c);
          if (d.error) throw new Error("motion delete: " + d.error.message);
          res.motion.deleted += c.length;
        }
        if (ids.length < 1000) break;
      }
      if ((res.motion.candidates ?? 0) > res.motion.deleted) res.more = true;
    }

    // ② 統括のログ: 60日より前を日ごとの代表1行に畳む（試験の正解の行は残す）
    const rows: SupervisorLogLite[] = [];
    for (let from = 0; from < 50_000 && timeLeft(); from += 1000) {
      const r = await supabase.from("learn_supervisor_log").select("id, scope, created_at, verdict")
        .lt("created_at", cutoff).order("id", { ascending: true }).range(from, from + 999);
      if (r.error) throw new Error("supervisor_log read: " + r.error.message);
      const got = (r.data ?? []) as SupervisorLogLite[];
      rows.push(...got);
      if (got.length < 1000) break;
    }
    const plan = pickSupervisorLogDeletions(rows, cutoff, KEEP_SUPERVISOR_LOG_IDS);
    res.supervisor_log = { older_rows: rows.length, candidates: plan.deleteIds.length, kept_daily: plan.keptRepresentatives, kept_pinned: plan.keptPinned, deleted: 0 };
    if (applied) {
      for (const c of chunk(plan.deleteIds.slice(0, maxDel), DELETE_CHUNK)) {
        if (!timeLeft()) break;
        const d = await supabase.from("learn_supervisor_log").delete().in("id", c);
        if (d.error) throw new Error("supervisor_log delete: " + d.error.message);
        res.supervisor_log.deleted += c.length;
      }
      if (plan.deleteIds.length > res.supervisor_log.deleted) res.more = true;
    }
  } catch (e) {
    res.error = String((e as Error)?.message ?? e).slice(0, 300);
  }
  return res;
}
