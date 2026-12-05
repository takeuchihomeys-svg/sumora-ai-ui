// app/lib/automation-expire.ts
// 拾われない検索の指示（automation_commands の pending）を閉じる決まりを1か所に。
//
// 2026-12-05 統括役（物件検索を優先・作業員D の切り分け）: 自動便（auto_schedule）が 11/20 16時から1件も拾われず
//   pending のまま 1,325件たまり、毎日 60〜120件ずつ増えていた。閉じる処理（3時間・前の日の自動便）は
//   拡張が /api/automation/pending を呼んだ時にしか動かず、拾い手の PC が来ない間は誰も片付けなかった。
//   → 同じ決まりを cron（/api/cron/search-audit-sweep・15分ごと）からも回す（AUTOMATION_EXPIRE_CRON=off で止める）。
//   ⚠ 行は消さない。今までと同じく status を error（3時間）／cancelled（前の日の自動便）にして終わりの印を付けるだけ。
//   ⚠ 決まり（何を閉じるか）は pending の口と同じ関数（isPickerWaitExpired・jstDateOf）＝口と cron で食い違わない。
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  AIX_ONLY_SOURCES, BRAIN_ONLY_SOURCES, WAIT_FOR_PICKER_MS, AIX_EXPIRE_MESSAGE, BRAIN_EXPIRE_MESSAGE, AUTO_DAY_EXPIRE_MESSAGE,
  isPickerWaitExpired, pickerActiveAt, jstDateOf,
} from "@/app/lib/automation-sources";

export type PendingRow = { id: string; created_at?: string | null; payload?: unknown };

/** 3時間の決まりで閉じる id（候補は積んだ時刻が3時間より前の pending） */
export function idsToExpire(rows: ReadonlyArray<PendingRow>, nowMs: number, activeAtMs: number | null): string[] {
  return (rows ?? []).filter((r) => isPickerWaitExpired(r, nowMs, activeAtMs)).map((r) => r.id);
}

/** 前の日（JST）の自動便の id。jst_date が無い物は閉じない（fail-open・口と同じ） */
export function idsPreviousDayAuto(rows: ReadonlyArray<PendingRow>, nowMs: number): string[] {
  const today = jstDateOf(nowMs);
  return (rows ?? []).filter((r) => {
    const p = (r.payload && typeof r.payload === "object" ? r.payload : {}) as Record<string, unknown>;
    if (p.source !== "auto_schedule") return false;
    const jd = typeof p.jst_date === "string" ? p.jst_date : "";
    return !!jd && jd !== today;
  }).map((r) => r.id);
}

/** cron で回すか（既定 on・AUTOMATION_EXPIRE_CRON=off で止める） */
export function expireCronOn(env: Record<string, string | undefined> = process.env): boolean {
  const v = (env.AUTOMATION_EXPIRE_CRON ?? "").trim().toLowerCase();
  return !(v === "off" || v === "0" || v === "false");
}

export type ExpireReport = {
  ok: boolean;
  dry: boolean;
  aix: number;
  brain: number;
  previous_day: number;
  rounds: number;
  errors: string[];
};

const CAND_LIMIT = 200;
const PREV_LIMIT = 300;
// dry（見込みを数えるだけ）はたまった分を全部見る（書かないので1回で数え切る・DB の1回の上限 1000 行ごとに区切って読む）
const DRY_LIMIT = 5000;
const PAGE = 1000;
type Res = { data: unknown; error: { message: string } | null };
type Q = { limit(n: number): PromiseLike<Res>; range(a: number, b: number): PromiseLike<Res> };

/**
 * pending の口（拡張が呼ぶ）と cron の両方から呼ぶ。1回 = 3時間の AIX/自動便 → 3時間の web_brain → 前の日の自動便。
 *   rounds: 1回で閉じ切れない時（たまった分）に繰り返す上限（口は1・cron はたまった分を片付けるため多め）。
 *   dry: 数えるだけ（書かない）。dry の時は繰り返しても同じ行を数えるので rounds は1回だけ。
 */
export async function closeExpiredPending(
  sb: SupabaseClient,
  opts: { nowMs?: number; dry?: boolean; rounds?: number; logTag?: string } = {},
): Promise<ExpireReport> {
  const nowMs = opts.nowMs ?? Date.now();
  const dry = opts.dry === true;
  const maxRounds = dry ? 1 : Math.max(1, Math.min(20, opts.rounds ?? 1));
  const expireBefore = new Date(nowMs - WAIT_FOR_PICKER_MS).toISOString();
  const nowIso = new Date(nowMs).toISOString();
  const rep: ExpireReport = { ok: true, dry, aix: 0, brain: 0, previous_day: 0, rounds: 0, errors: [] };
  const fail = (m: string) => { rep.ok = false; rep.errors.push(m); };
  // dry は書かないので、同じ行が3時間と前の日の両方で数えられる。先に数えた方だけにする（本番の順＝3時間が先と同じ）
  const counted = new Set<string>();
  const uniq = (ids: string[]): string[] => { if (!dry) return ids; const out = ids.filter((id) => !counted.has(id)); out.forEach((id) => counted.add(id)); return out; };

  // 本番は1巡 limit 件・dry は全部（1000 行ずつ）
  const readRows = async (make: () => unknown, limit: number): Promise<{ rows: PendingRow[]; error: string | null }> => {
    if (!dry) {
      const { data, error } = await (make() as Q).limit(limit);
      return { rows: (data ?? []) as PendingRow[], error: error?.message ?? null };
    }
    const out: PendingRow[] = [];
    for (let off = 0; off < DRY_LIMIT; off += PAGE) {
      const { data, error } = await (make() as Q).range(off, off + PAGE - 1);
      if (error) return { rows: out, error: error.message };
      const page = (data ?? []) as PendingRow[];
      out.push(...page);
      if (page.length < PAGE) break;
    }
    return { rows: out, error: null };
  };

  const activeAtFor = async (sources: readonly string[]): Promise<number | null> => {
    const { data, error } = await sb
      .from("automation_commands")
      .select("picked_up_at, completed_at")
      .in("payload->>source", [...sources])
      .not("picked_up_at", "is", null)
      .gte("picked_up_at", expireBefore)
      .order("picked_up_at", { ascending: false })
      .limit(20);
    if (error) { fail(`picker activity: ${error.message}`); return null; }
    return pickerActiveAt((data ?? []) as Array<{ picked_up_at: string | null; completed_at: string | null }>);
  };

  // 1回分の3時間の閉じ（閉じた／数えた件数・候補が上限いっぱいだったか）
  const closeWait = async (sources: readonly string[], message: string): Promise<{ n: number; full: boolean }> => {
    const activeAt = await activeAtFor(sources);
    const { rows, error } = await readRows(() => sb
      .from("automation_commands")
      .select("id, created_at, payload")
      .eq("status", "pending")
      .in("payload->>source", [...sources])
      .lt("created_at", expireBefore)
      .order("created_at", { ascending: true }), CAND_LIMIT);
    if (error) { fail(`expire select: ${error}`); return { n: 0, full: false }; }
    const ids = uniq(idsToExpire(rows, nowMs, activeAt));
    if (ids.length && !dry) {
      const { error: upErr } = await sb
        .from("automation_commands")
        .update({ status: "error", error_message: message, completed_at: nowIso })
        .eq("status", "pending")
        .in("id", ids);
      if (upErr) { fail(`expire update: ${upErr.message}`); return { n: 0, full: false }; }
    }
    return { n: ids.length, full: rows.length >= CAND_LIMIT && ids.length > 0 };
  };

  const closePrevDay = async (): Promise<{ n: number; full: boolean }> => {
    const today = jstDateOf(nowMs);
    const { rows, error } = await readRows(() => sb
      .from("automation_commands")
      .select("id, payload")
      .eq("status", "pending")
      .eq("payload->>source", "auto_schedule")
      .neq("payload->>jst_date", today)
      .order("created_at", { ascending: true }), PREV_LIMIT);
    if (error) { fail(`previous-day select: ${error}`); return { n: 0, full: false }; }
    const ids = uniq(idsPreviousDayAuto(rows, nowMs));
    if (ids.length && !dry) {
      const { error: upErr } = await sb
        .from("automation_commands")
        .update({ status: "cancelled", error_message: AUTO_DAY_EXPIRE_MESSAGE, completed_at: nowIso })
        .eq("status", "pending")
        .in("id", ids);
      if (upErr) { fail(`previous-day update: ${upErr.message}`); return { n: 0, full: false }; }
    }
    return { n: ids.length, full: rows.length >= PREV_LIMIT && ids.length > 0 };
  };

  for (let i = 0; i < maxRounds; i++) {
    rep.rounds++;
    const a = await closeWait(AIX_ONLY_SOURCES, AIX_EXPIRE_MESSAGE);
    const b = await closeWait(BRAIN_ONLY_SOURCES, BRAIN_EXPIRE_MESSAGE);
    const p = await closePrevDay();
    rep.aix += a.n; rep.brain += b.n; rep.previous_day += p.n;
    if (!rep.ok) break;
    if (!a.full && !b.full && !p.full) break;
  }
  const total = rep.aix + rep.brain + rep.previous_day;
  if (total > 0 || !rep.ok) {
    console.log(JSON.stringify({
      tag: opts.logTag ?? "automation-expire", dry, aix: rep.aix, brain: rep.brain, previous_day: rep.previous_day,
      rounds: rep.rounds, ok: rep.ok, err: rep.errors[0] ?? null,
    }));
  }
  return rep;
}
