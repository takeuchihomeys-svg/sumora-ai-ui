// scripts/lib/exam-stage-from-problem.ts — 試験でブレインに渡す会話の段（status）を問題のその番の段にする（試験の道具・純関数＋ファイルの読み・LLM なし・DB なし）
//
// 2026-12-24 W2（統括役の頼み 12/24 08:5x「案1 試験の段を問題の status にする」・KB 246945a7）:
//   試験（scripts/brain-exam.ts の runBrain）は analyzeConversation(…, "proposing", …) と段を proposing に固定していた。本番は会話の段（conversations.status）を渡す
//   （brain-core の analyzeAndSave: brainStatus＝status、2番手の並行と申込の書類前の読み替えの後）。段は状況の表（BRAIN_PRIORITY_KB_SITUATION の stages・applied・first_contact）・
//   段の1行「現在のステータス」・場面の手本と決まりの段の絞り・申込の後の門（isPostApplyStatus）・行動の候補の絞り（STATUS_TO_PHASE）に効く。
//   12/24 W2 の読み（LLM なし）: 表の152問のうち、問題の status が proposing でないのは43問・上位3の決めが試験の固定で変わるのは25問（q564 の 0874801e・q666 の 560e73c8 等）。
//
// 段の決め方（problemConvStatus）: ①問題の status＝その番の時点の台帳の AIX の記録（aix_usage_logs）の一番新しい conversation_status（scripts/kb-situation.ts の factsOfProblem と同じ式）
//   ②無ければ見張りの行（line_watch_turns.conv_status・scripts/exam-stage-from-problem.ts --build が scripts/brain-exam/problem-conv-status.json に置く）
//   ③どちらも無ければ今の proposing（default）。
//   ⚠ 本番の2番手の並行（effectiveStatusForParallel）・申込の書類前の読み替え（brainStatusBeforeDocs）は当てない（試験は会話の段そのまま）。
//   ⚠ 見張りの行の conv_status は、その番の間に会話の行が書かれた最後の時の段（migrate-schema の line_watch_turns の trigger）＝返信の後に段が進んだ番は進んだ後の段になりうる。
// スイッチ EXAM_STAGE_FROM_PROBLEM=on|watch（既定 off＝今までと同じ proposing 固定・1字も変わらない）。試験の道具（EXAM_）なので段の表・関所の名簿には入れない
//   （scripts/lib/switch-mark-coverage.ts の NOT_PART_SWITCH_RE・exam-env-fp の FP_EXCLUDE_RE）。答えが変わるので on の時だけ試験の構成に足す（brain-exam.ts の cfg・前の答えと混ぜない）。
import { existsSync, readFileSync } from "node:fs";

type Env = Record<string, string | undefined>;
export const EXAM_STAGE_FROM_PROBLEM_ENV = "EXAM_STAGE_FROM_PROBLEM";
/** 今までの試験の固定の段 */
export const EXAM_DEFAULT_CONV_STATUS = "proposing";
/** 見張りの行から作った段の置き場（id と段だけ・会話の文は持たない） */
export const PROBLEM_CONV_STATUS_FILE = "scripts/brain-exam/problem-conv-status.json";

/** off（既定）／problem（on と同じ: ①問題の status→②見張り→③proposing）／watch（②見張り→①問題の status→③proposing・12/24 の build で両方ある122問のうち37問が食い違ったので比べ用） */
export type StageFromProblemMode = "off" | "problem" | "watch";
export function examStageFromProblemMode(env: Env = process.env): StageFromProblemMode {
  const v = String(env.EXAM_STAGE_FROM_PROBLEM ?? "").trim().toLowerCase();
  return v === "on" || v === "problem" ? "problem" : v === "watch" ? "watch" : "off";
}
export function examStageFromProblemOn(env: Env = process.env): boolean {
  return examStageFromProblemMode(env) !== "off";
}

export type StatusSrc = "problem" | "watch" | "default";
export type WatchStatus = { watchId: number; status: string | null; turnAt?: string | null; by: "id" | "turn" };
export type WatchStatusMap = ReadonlyMap<string, WatchStatus>;

/** 段の値として受ける形（小文字の英字と _ だけ。空・変な値は無い扱い） */
const STATUS_RE = /^[a-z][a-z_]{1,30}$/;
export function cleanStatus(v: unknown): string | null {
  const s = String(v ?? "").trim().toLowerCase();
  return STATUS_RE.test(s) ? s : null;
}

/** ① 問題の status: その番の時点の台帳の AIX の記録の一番新しい conversation_status（factsOfProblem と同じ式＝並びの後ろが新しい） */
export function ledgerStatusOf(p: { ledger?: Record<string, unknown> | null } | null | undefined): string | null {
  const logs = (((p?.ledger ?? {}) as Record<string, unknown>).aix_usage_logs ?? []) as Array<Record<string, unknown>>;
  const rows = (Array.isArray(logs) ? logs : []).map((x) => ((x && typeof x === "object" && "row" in x ? (x as { row: unknown }).row : x) ?? {}) as Record<string, unknown>);
  for (let i = rows.length - 1; i >= 0; i--) { const s = cleanStatus(rows[i].conversation_status); if (s) return s; }
  return null;
}

/** 問題の見張りの行の id（spec の watch・source の「line_watch_turns #123」）。無ければ null */
export function watchIdOf(spec: { watch?: unknown; source?: unknown } | null | undefined): number | null {
  const w = Number((spec as { watch?: unknown } | null)?.watch);
  if (Number.isInteger(w) && w > 0) return w;
  const m = String((spec as { source?: unknown } | null)?.source ?? "").match(/line_watch_turns\s*#\s*(\d+)/);
  return m ? Number(m[1]) : null;
}

/** 見張りの行の id が無い問題: 同じ会話の行のうち、番の時刻（at）より前（2分まで後ろも許す）で一番新しい番の行 */
export const TURN_MATCH_SLACK_MS = 2 * 60_000;
export function pickWatchRowForTurn<T extends { customer_turn_at: string | null }>(rows: ReadonlyArray<T>, at: string): T | null {
  const atMs = Date.parse(at);
  if (!Number.isFinite(atMs)) return null;
  let best: T | null = null, bestMs = -Infinity;
  for (const r of rows) {
    const ms = Date.parse(String(r.customer_turn_at ?? ""));
    if (!Number.isFinite(ms) || ms > atMs + TURN_MATCH_SLACK_MS) continue;
    if (ms > bestMs) { best = r; bestMs = ms; }
  }
  return best;
}

/** 段の決め方（純）: ①問題の status → ②見張りの行 → ③ proposing（watchFirst の時は ②→①→③） */
export function problemConvStatus(p: { id: string; ledger?: Record<string, unknown> | null }, watch: WatchStatusMap | null | undefined, o: { watchFirst?: boolean } = {}): { status: string; src: StatusSrc; watchId?: number } {
  const led = ledgerStatusOf(p);
  const w = watch?.get(p.id);
  const ws = cleanStatus(w?.status);
  if (o.watchFirst && w && ws) return { status: ws, src: "watch", watchId: w.watchId };
  if (led) return { status: led, src: "problem" };
  if (w && ws) return { status: ws, src: "watch", watchId: w.watchId };
  return { status: EXAM_DEFAULT_CONV_STATUS, src: "default" };
}

/** 試験でブレインに渡す段（off は必ず proposing＝今まで通り） */
export function examConvStatus(p: { id: string; ledger?: Record<string, unknown> | null }, watch: WatchStatusMap | null | undefined, env: Env = process.env): string {
  const mode = examStageFromProblemMode(env);
  return mode === "off" ? EXAM_DEFAULT_CONV_STATUS : problemConvStatus(p, watch, { watchFirst: mode === "watch" }).status;
}

/** 置き場のファイル → 問題 id ごとの見張りの段（無い・読めない時は空） */
export function parseWatchStatusFile(src: string): Map<string, WatchStatus> {
  const out = new Map<string, WatchStatus>();
  try {
    const j = JSON.parse(src) as { items?: Record<string, WatchStatus> };
    for (const [id, v] of Object.entries(j.items ?? {})) {
      if (!v || typeof v !== "object") continue;
      const watchId = Number(v.watchId);
      if (!Number.isInteger(watchId) || watchId <= 0) continue;
      out.set(id, { watchId, status: cleanStatus(v.status), turnAt: v.turnAt ?? null, by: v.by === "turn" ? "turn" : "id" });
    }
  } catch { /* 壊れたファイルは空＝③ proposing に落ちる */ }
  return out;
}
export function loadWatchStatusMap(cwd = "."): Map<string, WatchStatus> {
  const f = `${cwd}/${PROBLEM_CONV_STATUS_FILE}`;
  return existsSync(f) ? parseWatchStatusFile(readFileSync(f, "utf8")) : new Map();
}

/** on にした時の問題ごとの段の一覧の数え（純）。ids を渡すとその問題だけ */
export function stageChangeTally(rows: ReadonlyArray<{ id: string; status: string; src: StatusSrc }>): { n: number; changed: number; bySrc: Record<StatusSrc, number>; byStatus: Record<string, number> } {
  const bySrc: Record<StatusSrc, number> = { problem: 0, watch: 0, default: 0 };
  const byStatus: Record<string, number> = {};
  let changed = 0;
  for (const r of rows) {
    bySrc[r.src]++;
    byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    if (r.status !== EXAM_DEFAULT_CONV_STATUS) changed++;
  }
  return { n: rows.length, changed, bySrc, byStatus };
}
