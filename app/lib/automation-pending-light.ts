// app/lib/automation-pending-light.ts — /api/automation/pending（拡張が30秒ごとに呼ぶ）を軽くする（純関数）
//
// 2026-12-20 作業員W2（竹内さん「拡張ツールかなりおもい」・AUTOMATION_PENDING_LIGHT・既定 off）:
//   ① 候補の一覧（最大200行）を select("*") で読んでいた＝results（検索の結果の JSON）・customer_ids まで毎回運んでいた。
//      選ぶ関数（pickClaimable・deferForRealproNotReady・notForThisInstall・isPreviousDayAuto・waitStartMs）が読むのは
//      id・created_at・status・command_type・sites・payload・picked_up_at だけ。
//      拡張に返す1件は、拾った時の update().select() の行（全部の列）から返す＝拡張が読む id・command_type・customer_ids・sites・payload・status は今まで通り届く。
//   ② running の戻し（30分）と期限切れの片付け（closeExpiredPending）を毎回（30秒×PC の数）回していた → 同じ実体の中で1分に1回。
//      cron（/api/cron/search-audit-sweep）も同じ片付けを回しているので、遅れても最大1分。

/** 候補を選ぶのに要る列だけ */
export const PENDING_PICK_COLS = "id, created_at, status, command_type, sites, payload, picked_up_at";

/** 片付けの間（同じ実体の中） */
export const PENDING_SWEEP_GAP_MS = 60_000;

/** 今片付けるか（前回から gap 以上たったか・前回が無ければ片付ける） */
export function shouldSweepNow(lastMs: number | null | undefined, nowMs: number, gapMs: number = PENDING_SWEEP_GAP_MS): boolean {
  if (!lastMs || !Number.isFinite(lastMs)) return true;
  if (nowMs < lastMs) return true; // 時計が戻った時は片付ける（安全側）
  return nowMs - lastMs >= gapMs;
}

/**
 * 拡張に返す1件。拾った行（全部の列）に、選んだ時の行（細い列）を重ねる＝今まで（select("*") の行＋status running）と同じ中身。
 * 拾った行が無い時は選んだ行のまま。
 */
export function claimedCommandOut(picked: Record<string, unknown>, claimedRow: Record<string, unknown> | null | undefined): Record<string, unknown> {
  return { ...(claimedRow ?? {}), ...picked, status: "running" };
}
