// scripts/lib/backdata-red.ts — バックデータの流れの点検の赤（台帳 #1764 ②・純関数・import なし＝流れの点検が軽く読む）
//
// 2026-12-26 作業員W2（統括役 12/26 0時台の頼み 2「落ちたら流れの点検で赤」）: 毎朝の点検（scripts/audit-backdata-daily.ts）が書いた quality_daily の backdata:* を読み、
//   止まった・埋まりが落ちた・竹内さんの番が表に入らなくなった・結末が台帳と食い違い始めた、の4つで赤にする。数え方は scripts/lib/backdata-check.ts。
// 2026-12-26 03時台 作業員W2（台帳 #1736 の見張り）: AIX の番のボタン＋ピッカー（backdata:aix_pickers:keyed）の2つを足した＝つながらない番が分母の 5% より多い
//   （turn-pickers --fetch/--run が鎖で回っていない）・鍵がある割合が前の7日の高い時から 5点以上下がった（押した記録に主のピッカーの値が残らなくなった）。
// 2026-12-27 作業員W2（#1941）: 流れの物差しの2つを足した＝今の決まりで作れる番のうち表にある割合（backdata:flow:rule_coverage・分母 50 以上）が 95% 未満・
//   作り漏れの切れ目（backdata:flow:breaks:build_miss）が前の日より増えた。
export type BackdataMetricRow = { day: string; metric: string; value: number; n: number; detail?: Record<string, unknown> | null };
export type BackdataFlowFact = { today: string; latest: BackdataMetricRow[]; prev: Array<Pick<BackdataMetricRow, "day" | "metric" | "value">> };
const D = 86_400_000;
/** 2026-12-28 作業員W2（#1960・#1957 ⑥ A1・統括役 12/28 1時台の OK「線を1日に」）: 一番新しい日がこれより前なら「点検が止まった」の赤（日）。
 *  前は 2＝12/27・12/28 の朝が古い 12/26 の数で緑のまま（どの鎖にも書き手が無かったのを2日隠した）。朝の鎖（BACKDATA_DAILY_MORNING_STEP）が毎朝書く＝
 *  朝の後は 0日・朝の前（0〜4時の点検）は 1日。1回落ちた朝は NIGHT_JOBS（quality-chain-health）がその朝に赤・ここは次の日（2日前）に赤 */
export const BACKDATA_STALE_DAYS = 1;

/** 流れの点検の赤（落ちた時）。latest は一番新しい日の backdata:* の行・prev は前の7日の行・todayYmd は JST の今日 */
export type BackdataRed = { red: boolean; reasons: string[] };
export function backdataRedOf(latest: ReadonlyArray<BackdataMetricRow>, prev: ReadonlyArray<Pick<BackdataMetricRow, "day" | "metric" | "value">>, todayYmd: string): BackdataRed {
  const reasons: string[] = [];
  const get = (k: string) => latest.find((r) => r.metric === k);
  const day = latest.length ? latest.map((r) => r.day).sort().slice(-1)[0] : null;
  if (!day) return { red: true, reasons: ["backdata:* が1行も無い（毎朝の点検が回っていない）"] };
  const lagDays = Math.round((Date.parse(`${todayYmd}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / D);
  if (lagDays > BACKDATA_STALE_DAYS) reasons.push(`backdata:* の最後の日が ${day}（${lagDays}日前・点検が止まった）`);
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
  const pk = get("backdata:aix_pickers:keyed");
  if (pk && pk.n > 0) {
    const unjoined = Number(pk.detail?.unjoined ?? 0);
    if (unjoined / pk.n > 0.05) reasons.push(`AIX の番のうちボタン＋ピッカーにつながらない番 ${unjoined}/${pk.n}（5% より多い＝turn-pickers --fetch/--run が鎖で回っていない）`);
    const prevPk = prev.filter((r) => r.metric === "backdata:aix_pickers:keyed").map((r) => r.value);
    if (prevPk.length && Math.max(...prevPk) - pk.value >= 5) reasons.push(`AIX の番のうちボタン＋ピッカーの鍵がある割合が ${pk.value}%（前の7日の高い時 ${Math.max(...prevPk)}% から 5点以上下がった＝押した記録に主のピッカーの値が残らない）`);
  }
  // 2026-12-26 昼 作業員W2（#745）: 今の版で埋めた行（分母は 20 以上の時だけ）で、駅が申込の手前の本線なのに逆算の計画が 90% 未満＝組み直しが止まった（古い版の行は分母に入らない＝埋め直す前は赤にならない）
  const pl = get("backdata:plan:filled");
  if (pl && pl.n >= 20 && pl.value < 90) reasons.push(`今の版の行で逆算の計画がある割合が ${pl.value}%（${pl.n}行・90% より下＝その番の時点の計画の組み直しが止まった）`);
  // 2026-12-27 作業員W2（#1941・統括役 12/27 17時台「赤の線: rule_coverage 95% 未満・作り漏れの切れ目が前の日より増えた時」）:
  //   今の決まりで作れる竹内さんの番（分母 50 以上の時だけ）のうち表にある割合が 95% 未満＝近い過去の番の表の作りが止まったか、作る門が変わった。
  //   作り漏れの切れ目は前の日（prev の一番新しい日）の数と比べる（前の日の行が無い朝は比べない＝赤にしない）
  const rc = get("backdata:flow:rule_coverage");
  if (rc && rc.n >= 50 && rc.value < 95) reasons.push(`今の決まりで作れる竹内さんの番のうち表にある割合が ${rc.value}%（${rc.n}番・95% より下＝近い過去の番の表の作りが止まったか、作る門が変わった）`);
  const bm = get("backdata:flow:breaks:build_miss");
  const prevBm = prev.filter((r) => r.metric === "backdata:flow:breaks:build_miss" && r.day < day).sort((a, b) => b.day.localeCompare(a.day))[0];
  if (bm && prevBm && bm.value > prevBm.value) reasons.push(`流れの切れ目のうち作り漏れが ${bm.value}（前の日 ${prevBm.day} の ${prevBm.value} より増えた＝お客様の発言の直後の竹内さんの番が表に入らなかった）`);
  return { red: reasons.length > 0, reasons };
}
/** 流れの点検の1行の判定（集めていない＝undefined は「？」・読めない＝null も「？」） */
export function backdataFlowVerdict(f: BackdataFlowFact | null | undefined): { state: "ok" | "bad" | "unknown"; why: string } {
  if (f === undefined) return { state: "unknown", why: "集めていない" };
  if (f === null) return { state: "unknown", why: "quality_daily の backdata:* を読めない" };
  const r = backdataRedOf(f.latest, f.prev, f.today);
  if (r.red) return { state: "bad", why: r.reasons.join("／") };
  const g = (k: string) => f.latest.find((x) => x.metric === k);
  const rows = g("backdata:rows"), filled = g("backdata:filled"), cov = g("backdata:coverage"), pk = g("backdata:aix_pickers:keyed");
  const pl = g("backdata:plan:filled"); // #745: 今の版の行がある日だけ（埋め直す前の朝は出さない）
  const rc = g("backdata:flow:rule_coverage"); // #1941: 記録の番に scope の欄がある日だけ
  return { state: "ok", why: `${f.latest[0]?.day ?? "-"}: 表の行 ${rows?.value ?? "-"}・埋まり ${filled?.value ?? "-"}%・竹内さんの番のうち表にある ${cov?.value ?? "-"}%${pk ? `・AIX の番のピッカー ${pk.value}%` : ""}${pl && pl.n > 0 ? `・逆算の計画 ${pl.value}%` : ""}${rc && rc.n > 0 ? `・流れ（決まりの中）${rc.value}%` : ""}` };
}
