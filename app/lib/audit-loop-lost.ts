// app/lib/audit-loop-lost.ts — 一括の「裏が落ちた回」（error_kind=loop_lost）を完走とも止まりとも別に数える・見回りを最後の進みから数える（純関数）
//
// 2026-12-20 作業員W2（Cursor の指示書 memory/brief_stall_loop_lost_for_claude.md・竹内さん「リアプロで検索が止まる原因」）:
//   拡張 2.8.379 から、裏（Service Worker）が落ちて一括ループが消えた回を status=finished・error_kind=loop_lost で閉じる
//   （段 bulk_loop_lost「一括ループが途切れていた→<why>・最後の動き <段> から N分」・起き直しの段 sw_lost_inflight「…段=<段>」）。
//   今のサーバーはこの回を ①完走（finished）に数え ②点検は ERROR_LOOP_LOST の bad で DeepSeek の見立てを頼み、③途中で切れた入力の札（駅が入らない等）も付けていた。
//   → スイッチ LOOP_LOST_SEPARATE（既定 off）が on の時: 札は LOOP_LOST の1つだけ（warn・見立てなし）・cause_key は loop_lost:<site>:<最後の段>、
//     統括の集計・日ごとの失敗・見張りの当たり外れでは「完走」にも「止まり」にも入れず別に数える。
//   steps 無しで届く finished（再読み込みで戻せなかった回）は、recordFinished が DB の行の steps と重ねてから点検するので、ここは steps を受け取るだけ。
//
//   見回り（SWEEP_FROM_LAST_STEP・既定 off）: 作成からではなく最後の進み（steps の最後の at）から STALL_MINUTES を数える。
//   本番: 止まりの最後の段は作成から5〜15分・正しく長い回は作成から54〜56分まで進んでいた。作成から数えたまま秒を縮めると長い回を切る。

import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;

/** 画面からも読まれる（search-audit-check は PickupReview・screen-watch は ExtensionSnapshotsView が読む）＝switch-stage は読まず staged-global の口を使う */
export function loopLostSeparateOn(env?: Env): boolean { return stagedOnGlobal("LOOP_LOST_SEPARATE", env); }
export function sweepFromLastStepOn(env?: Env): boolean { return stagedOnGlobal("SWEEP_FROM_LAST_STEP", env); }

/** 裏が落ちた回か（error_kind が無い古い行は error の頭で） */
export function isLoopLost(r: { error_kind?: string | null; error?: string | null } | null | undefined): boolean {
  if (!r) return false;
  return r.error_kind === "loop_lost" || /^loop_lost:/.test(String(r.error ?? ""));
}

type Step = { k?: unknown; d?: unknown; at?: unknown };
/** 段の名前に数えない印（拡張の BULK_RESUME_MARK_STEP と同じ並び＋page:） */
const MARK_STEP = /^(sw_restart_restored|sw_lost_inflight|sw_wd_wait|bulk_kick|kick_|bulk_loop_lost|dl:api_wait|dl:learn_refresh_ms)/;

/** 最後の動きの段: ① bulk_loop_lost の「最後の動き <段> から」 ② sw_lost_inflight の「段=<段>」 ③ 印でない最後の段 ④ none */
export function loopLostStage(steps: unknown): string {
  const s = (Array.isArray(steps) ? steps : []) as Step[];
  for (let i = s.length - 1; i >= 0; i--) {
    if (String(s[i]?.k ?? "") !== "bulk_loop_lost") continue;
    const m = String(s[i]?.d ?? "").match(/最後の動き\s*(\S+?)\s*から/);
    if (m && m[1] && m[1] !== "none") return m[1];
  }
  for (let i = s.length - 1; i >= 0; i--) {
    if (String(s[i]?.k ?? "") !== "sw_lost_inflight") continue;
    const m = String(s[i]?.d ?? "").match(/段=([^\s・,]+)/);
    if (m && m[1]) return m[1];
  }
  for (let i = s.length - 1; i >= 0; i--) {
    const k = String(s[i]?.k ?? "").trim();
    if (k && !MARK_STEP.test(k)) return k;
  }
  return "none";
}

/** 原因の鍵の部品（search-audit-check の keyPart と同じ形: 空白→_・40字） */
function part(s: string): string {
  const t = String(s ?? "").trim().replace(/\s+/g, "_").slice(0, 40);
  return t || "-";
}

export type LoopLostCheck = { code: "LOOP_LOST"; severity: "warn"; cause_key: string; title: string; detail: string };
/** loop_lost の回の点検（札は1つ・warn＝見立てを頼まない・0件ではない） */
export function loopLostVerdict(siteKey: string, steps: unknown, error?: string | null): { checks: LoopLostCheck[]; severity: "warn"; cause_key: string; cause_keys: string[]; zero: false } {
  const stage = loopLostStage(steps);
  const key = `loop_lost:${siteKey}:${part(stage)}`;
  const c: LoopLostCheck = {
    code: "LOOP_LOST", severity: "warn", cause_key: key,
    title: "拡張の裏が落ちて一括ループが途切れた（完走でも止まりでもない）",
    detail: `最後の段: ${stage}${error ? `／${String(error).slice(0, 200)}` : ""}`.slice(0, 300),
  };
  return { checks: [c], severity: "warn", cause_key: key, cause_keys: [key], zero: false };
}

/** 最後の進みの時刻（ms）＝ steps の at の最大（無ければ作成）。未来の at は now で抑える */
export function lastProgressMs(r: { created_at?: string | null; steps?: unknown }, nowMs: number = Date.now()): number | null {
  const created = Date.parse(String(r.created_at ?? ""));
  let best = Number.isFinite(created) ? created : null;
  for (const st of (Array.isArray(r.steps) ? r.steps : []) as Step[]) {
    const raw = st?.at;
    const t = typeof raw === "number" ? raw : Date.parse(String(raw ?? ""));
    if (!Number.isFinite(t) || t <= 0) continue;
    const c = Math.min(t, nowMs);
    if (best == null || c > best) best = c;
  }
  return best;
}

/** 見回りが止まりにするか（fromLast=false は今まで通り作成から） */
export function sweepShouldAbandon(r: { created_at?: string | null; steps?: unknown }, nowMs: number, stallMinutes: number, fromLast: boolean): boolean {
  const base = fromLast ? lastProgressMs(r, nowMs) : Date.parse(String(r.created_at ?? ""));
  if (base == null || !Number.isFinite(base)) return true; // 時刻が読めない行は今まで通り片付ける
  return nowMs - base >= stallMinutes * 60_000;
}
