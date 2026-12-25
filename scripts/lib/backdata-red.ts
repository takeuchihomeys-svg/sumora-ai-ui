// scripts/lib/backdata-red.ts — バックデータの流れの点検の赤（台帳 #1764 ②・純関数・import なし＝流れの点検が軽く読む）
//
// 2026-12-26 作業員W2（統括役 12/26 0時台の頼み 2「落ちたら流れの点検で赤」）: 毎朝の点検（scripts/audit-backdata-daily.ts）が書いた quality_daily の backdata:* を読み、
//   止まった・埋まりが落ちた・竹内さんの番が表に入らなくなった・結末が台帳と食い違い始めた、の4つで赤にする。数え方は scripts/lib/backdata-check.ts。
export type BackdataMetricRow = { day: string; metric: string; value: number; n: number; detail?: Record<string, unknown> | null };
export type BackdataFlowFact = { today: string; latest: BackdataMetricRow[]; prev: Array<Pick<BackdataMetricRow, "day" | "metric" | "value">> };
const D = 86_400_000;

/** 流れの点検の赤（落ちた時）。latest は一番新しい日の backdata:* の行・prev は前の7日の行・todayYmd は JST の今日 */
export type BackdataRed = { red: boolean; reasons: string[] };
export function backdataRedOf(latest: ReadonlyArray<BackdataMetricRow>, prev: ReadonlyArray<Pick<BackdataMetricRow, "day" | "metric" | "value">>, todayYmd: string): BackdataRed {
  const reasons: string[] = [];
  const get = (k: string) => latest.find((r) => r.metric === k);
  const day = latest.length ? latest.map((r) => r.day).sort().slice(-1)[0] : null;
  if (!day) return { red: true, reasons: ["backdata:* が1行も無い（毎朝の点検が回っていない）"] };
  const lagDays = Math.round((Date.parse(`${todayYmd}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / D);
  if (lagDays > 2) reasons.push(`backdata:* の最後の日が ${day}（${lagDays}日前・点検が止まった）`);
  const filled = get("backdata:filled");
  if (filled && filled.n > 0 && filled.value < 95) reasons.push(`表の行の埋まりが ${filled.value}%（95% より下＝埋める台本が回っていない）`);
  const cov = get("backdata:coverage");
  const prevCov = prev.filter((r) => r.metric === "backdata:coverage").map((r) => r.value);
  if (cov && prevCov.length && Math.max(...prevCov) - cov.value >= 5) reasons.push(`竹内さんの番のうち表にある割合が ${cov.value}%（前の7日の高い時 ${Math.max(...prevCov)}% から 5点以上下がった）`);
  const miss = get("backdata:missing_turns");
  const after = Number(miss?.detail?.after ?? 0);
  if (after > 0) reasons.push(`竹内さんの記録にあるのに表の最後より後で表に無い番 ${after}（近い過去の番の表の作りが止まった）`);
  const drift = get("backdata:mismatch:outcome_drift");
  if (drift && drift.n > 0 && drift.value / drift.n > 0.05) reasons.push(`結末が台帳と食い違う行 ${drift.value}/${drift.n}（5% より多い＝結末の埋め直しが回っていない）`);
  return { red: reasons.length > 0, reasons };
}
/** 流れの点検の1行の判定（集めていない＝undefined は「？」・読めない＝null も「？」） */
export function backdataFlowVerdict(f: BackdataFlowFact | null | undefined): { state: "ok" | "bad" | "unknown"; why: string } {
  if (f === undefined) return { state: "unknown", why: "集めていない" };
  if (f === null) return { state: "unknown", why: "quality_daily の backdata:* を読めない" };
  const r = backdataRedOf(f.latest, f.prev, f.today);
  if (r.red) return { state: "bad", why: r.reasons.join("／") };
  const g = (k: string) => f.latest.find((x) => x.metric === k);
  const rows = g("backdata:rows"), filled = g("backdata:filled"), cov = g("backdata:coverage");
  return { state: "ok", why: `${f.latest[0]?.day ?? "-"}: 表の行 ${rows?.value ?? "-"}・埋まり ${filled?.value ?? "-"}%・竹内さんの番のうち表にある ${cov?.value ?? "-"}%` };
}
