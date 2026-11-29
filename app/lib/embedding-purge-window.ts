// app/lib/embedding-purge-window.ts（純関数・brain-sweep の embedding_cache の削除をいつ走らせるか）
// 2026-10-28 一覧の固まりの調べ: 削除は平均 1.36秒・表は約 549MB。DB が詰まる昼を避けて夜1回にする案（台帳 #328）。
// 2026-11-29 作業員A（竹内さん 11/29「全部推奨で」【7】#328）: 既定 on＝1日1回・日本時間 3:10〜3:14（UTC 18:10〜18:14・5分毎の sweep のうち1回）だけ。
//   消す行は今と同じ（30日より古い行）・時間帯だけ変わる。毎時（毎時0〜4分）は on の間は走らない。EMBEDDING_PURGE_NIGHTLY=off で今まで通り毎時。
export function embeddingPurgeNightlyOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return String(env.EMBEDDING_PURGE_NIGHTLY ?? "").trim().toLowerCase() !== "off";
}
export function embeddingPurgeNow(now: Date, env?: Record<string, string | undefined>): { run: boolean; mode: "nightly" | "hourly" } {
  if (embeddingPurgeNightlyOn(env)) return { run: now.getUTCHours() === 18 && now.getUTCMinutes() >= 10 && now.getUTCMinutes() < 15, mode: "nightly" };
  return { run: now.getUTCMinutes() < 5, mode: "hourly" };
}
