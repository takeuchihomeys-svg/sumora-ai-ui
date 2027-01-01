// scripts/lib/backlog-map-run.ts — 放置の地図の夜の数え（読むだけ・LLM 0・DB は小さな表を行列ごとに頁で読む・git は手元の枝だけ）。純関数は ./backlog-queues.ts
//
// 2027-01-01 統括役（台帳 #2234・#2233 S0・KB 2fc83c3a・09fb006e・77a90990）:
//   朝の self-improve の夜の回から呼ぶ（quality_daily backlog:<行列>・流れの点検 backlog_map が毎朝見る）。9〜22時は呼ばない（夜の回の中だけ）。
//   読む量（01/01 の実物）: 台帳 2,122行・work_log 2,929行・AIX の提案 441・弱い所 410・指摘 1,046・問い 302・考え 46（列は状態と時刻だけ・本文を読まない）。
//   行列ごとに読めない時はその行列だけ抜く（地図では「数が無い」の赤）。表の列の違いはここで GenericRow（状態・作った・閉じた・動いた）にそろえる
import { execFileSync } from "node:child_process";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BACKLOG_QUEUES, itemsOf, queueSnapshot, seriesSnapshot, type BacklogQueue, type GenericRow, type QueueSnapshot } from "./backlog-queues";

const PAGE = 1000;
const D = 86_400_000;
type Row = Record<string, unknown>;
const s = (v: unknown) => (v == null ? null : String(v));

async function pageAll(sb: SupabaseClient, table: string, cols: string, max = 30_000): Promise<Row[] | null> {
  const out: Row[] = [];
  for (let off = 0; off < max; off += PAGE) {
    const { data, error } = await sb.from(table).select(cols).order("id", { ascending: true }).range(off, off + PAGE - 1);
    if (error) return null;
    const rows = (data ?? []) as unknown as Row[];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

/** 表の1行を GenericRow に写す（純関数・試験あり） */
export const TO_GENERIC: Record<string, { table: string; cols: string; map: (r: Row) => GenericRow }> = {
  ledger: {
    table: "work_items", cols: "id,stage,created_at,done_at,updated_at,progress_at",
    // 閉じた時刻: done は done_at（無ければ updated_at）・dropped は updated_at（ledger-flow-balance の closedAtOf と同じ）。動いた＝progress_at（人が1行足すと動く・段を変えない更新では動かない）
    map: (r) => ({ state: String(r.stage ?? ""), created_at: s(r.created_at), closed_at: r.stage === "done" ? (s(r.done_at) ?? s(r.updated_at)) : r.stage === "dropped" ? s(r.updated_at) : null, moved_at: s(r.progress_at) }),
  },
  aix_suggestions: {
    table: "aix_feature_suggestions", cols: "id,status,created_at,updated_at",
    map: (r) => ({ state: String(r.status ?? ""), created_at: s(r.created_at), closed_at: s(r.updated_at), moved_at: s(r.updated_at) }),
  },
  brain_weaknesses: {
    table: "brain_weaknesses", cols: "id,status,created_at,updated_at",
    map: (r) => ({ state: String(r.status ?? ""), created_at: s(r.created_at), closed_at: s(r.updated_at), moved_at: s(r.updated_at) }),
  },
  owner_pointers: {
    table: "owner_pointers", cols: "id,state,created_at,updated_at,closed_at",
    map: (r) => ({ state: String(r.state ?? ""), created_at: s(r.created_at), closed_at: s(r.closed_at) ?? s(r.updated_at), moved_at: s(r.updated_at) }),
  },
  st2_thoughts: {
    table: "takeuchi_thoughts", cols: "id,status,retired_by,created_at,updated_at,last_scored_at,confirmed_at",
    // 退役＝やめた（retired）。動いた＝採点か確かめの時刻（埋め込みの書き直しの updated_at は動きに数えない）
    map: (r) => ({ state: r.retired_by ? "retired" : String(r.status ?? ""), created_at: s(r.created_at), closed_at: r.retired_by ? s(r.updated_at) : s(r.confirmed_at), moved_at: s(r.last_scored_at) ?? s(r.confirmed_at) }),
  },
  owner_questions: {
    table: "owner_questions", cols: "id,status,created_at,updated_at,answered_at",
    map: (r) => ({ state: String(r.status ?? ""), created_at: s(r.created_at), closed_at: s(r.answered_at) ?? s(r.updated_at), moved_at: s(r.updated_at) }),
  },
};

/** work_log は作業名ごとに1件（最初の行＝作った・最後の行の状態と時刻＝今）。純関数 */
export function workLogThreads(rows: ReadonlyArray<{ task: unknown; status: unknown; created_at: unknown }>): GenericRow[] {
  const by = new Map<string, { first: string; last: string; status: string }>();
  for (const r of rows) {
    const task = String(r.task ?? "").trim(), at = s(r.created_at);
    if (!task || !at) continue;
    const cur = by.get(task);
    if (!cur) { by.set(task, { first: at, last: at, status: String(r.status ?? "") }); continue; }
    if (Date.parse(at) < Date.parse(cur.first)) cur.first = at;
    if (Date.parse(at) >= Date.parse(cur.last)) { cur.last = at; cur.status = String(r.status ?? ""); }
  }
  return [...by.values()].map((x) => ({ state: x.status, created_at: x.first, closed_at: x.last, moved_at: x.last }));
}

/** 手元の枝のうち origin/main に中身（patch）の無いコミットがある物（git cherry の +）。読めなければ null */
export function gitBranchSnapshot(q: BacklogQueue, nowMs: number, root: string): QueueSnapshot | null {
  const git = (args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", timeout: 20_000, stdio: ["ignore", "pipe", "ignore"] });
  let refs: string;
  try { refs = git(["for-each-ref", "--format=%(refname:short)|%(committerdate:unix)", "refs/heads"]); } catch { return null; }
  let open = 0, stalled = 0, oldest: number | null = null;
  for (const line of refs.split("\n")) {
    const [name, unix] = line.split("|");
    if (!name || name === "main") continue;
    let ahead = 0;
    try { ahead = git(["cherry", "origin/main", name]).split("\n").filter((l) => l.startsWith("+")).length; } catch { continue; }
    if (!ahead) continue;
    open++;
    const age = (nowMs - Number(unix) * 1000) / D;
    if (Number.isFinite(age) && age > q.stalledDays) { stalled++; oldest = Math.max(oldest ?? 0, Math.floor(age)); }
  }
  return { id: q.id, kind: "git", open, stalled, created: null, reflected: null, dropped: null, overRun: null, oldestStalledDays: oldest };
}

export async function backlogMapNow(sb: SupabaseClient, o: { nowMs: number; seriesNow?: Readonly<Record<string, number>>; root?: string; git?: boolean }): Promise<{ snaps: QueueSnapshot[]; failed: string[] }> {
  const snaps: QueueSnapshot[] = [];
  const failed: string[] = [];
  for (const q of BACKLOG_QUEUES) {
    try {
      if (q.kind === "series") {
        let v = q.metric ? o.seriesNow?.[q.metric] : undefined;
        if (v == null && q.metric) {
          const { data, error } = await sb.from("quality_daily").select("value").eq("metric", q.metric).eq("scope", "all").order("day", { ascending: false }).range(0, 0);
          const x = !error ? (data as Array<{ value: number | null }> | null)?.[0]?.value : null;
          v = x == null ? undefined : Number(x);
        }
        if (v == null || !Number.isFinite(v)) { failed.push(q.id); continue; }
        snaps.push(seriesSnapshot(q.id, v));
        continue;
      }
      if (q.kind === "git") {
        if (o.git === false) continue;
        const g = gitBranchSnapshot(q, o.nowMs, o.root ?? process.cwd());
        if (g) snaps.push(g); else failed.push(q.id);
        continue;
      }
      let rows: GenericRow[] | null;
      if (q.id === "work_log") {
        const raw = await pageAll(sb, "work_log", "id,task,status,created_at");
        rows = raw ? workLogThreads(raw as Array<{ task: unknown; status: unknown; created_at: unknown }>) : null;
      } else {
        const g = TO_GENERIC[q.id];
        if (!g) { failed.push(q.id); continue; }
        const raw = await pageAll(sb, g.table, g.cols);
        rows = raw ? raw.map(g.map) : null;
      }
      if (!rows) { failed.push(q.id); continue; }
      const { items, unknownStates } = itemsOf(q, rows);
      const snap = queueSnapshot(q.id, q.kind, items, o.nowMs, q.stalledDays);
      snaps.push(Object.keys(unknownStates).length ? { ...snap, unknownStates } : snap);
    } catch { failed.push(q.id); }
  }
  return { snaps, failed };
}
