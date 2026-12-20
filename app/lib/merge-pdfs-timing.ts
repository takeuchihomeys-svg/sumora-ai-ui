// app/lib/merge-pdfs-timing.ts — 資料の束ね（/api/merge-pdfs）の時間の内訳（純関数・記録だけ）
//
// 2026-12-20 作業員W2（指示書 memory/brief_stall_loop_lost_for_claude.md の3・竹内さん「リアプロが重すぎて検索ツールとズレる」）:
//   拡張は merge-pdfs の応答を待つ間に裏（SW）が落ちることがある。どこで時間を食っているか（資料の取得／束ね／置き場／🌟の順位／LINE／記録）を
//   1行のログと応答の timing_ms に出す。⚠ 先に応答して後で送る形には変えない（竹内さんの OK が要る）。
export type MergePdfsPhase = "fetch_pdfs" | "merge" | "upload" | "rank" | "line" | "record";

export type MergePdfsTimer = {
  /** 1つの段の時間を足す（同じ段を2回測ったら足し合わせる） */
  add: (phase: MergePdfsPhase, ms: number) => void;
  /** 段を測りながら走らせる */
  time: <T>(phase: MergePdfsPhase, fn: () => Promise<T>) => Promise<T>;
  /** 応答に入れる形（段ごとの ms＋total） */
  snapshot: () => Record<string, number>;
  /** ログの1行（JSON） */
  line: (extra?: Record<string, unknown>) => string;
};

export function createMergePdfsTimer(now: () => number = Date.now): MergePdfsTimer {
  const start = now();
  const ms: Partial<Record<MergePdfsPhase, number>> = {};
  const add = (phase: MergePdfsPhase, v: number) => {
    if (!Number.isFinite(v) || v < 0) return;
    ms[phase] = (ms[phase] ?? 0) + Math.round(v);
  };
  const time = async <T,>(phase: MergePdfsPhase, fn: () => Promise<T>): Promise<T> => {
    const t = now();
    try { return await fn(); } finally { add(phase, now() - t); }
  };
  const snapshot = () => ({ ...(ms as Record<string, number>), total: Math.max(0, Math.round(now() - start)) });
  const line = (extra?: Record<string, unknown>) => JSON.stringify({ tag: "merge-pdfs:timing", ...snapshot(), ...(extra ?? {}) });
  return { add, time, snapshot, line };
}
