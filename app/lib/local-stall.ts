// app/lib/local-stall.ts — 外からの見張り（台帳 #1630・竹内さんの決め KB 22c3d6c9・2026-12-24 W1）:
//   手元（このPC）の仕事の記録が止まったら、サーバー（Vercel の cron）から竹内さんの LINE に1通だけ送る。止まった時だけ・スタッフの朝の報告には足さない。
//   12/14〜12/21 の止まり: 手元の .env.local から DB の鍵が消え（KB 5b608bf0・954b5780）、朝の自己改善・晩の台本・見張りが毎回すぐ落ちていた
//   （12/21 03:30〜12/23 朝はセッションの止まりも重なった）。手元の見張りは見張る相手と同じ PC・鍵・セッションに頼るので一緒に止まる（型 T7）。
//   止まりの形は2つ（①手元が動いていても DB に書けない ②手元が動いていない）。サーバーから最後の記録の古さを見れば、どちらも同じ形で見える
//   → 知らせの文は事実だけ（どの記録・最後の時刻・何時間前）。原因の当て推量は書かない。
//
// どの記録で決めるか（2026-12-24 W1 が本番で数えた・1時間ごとにまとめた記録の間の空き。exam_runs・work_log は 11/09〜12/24 の45日、
//   quality_daily は表の最初の行 11/21 12時から33日）:
//   scripts  quality_daily の source が「scripts/」で始まる行（朝 6時台・晩 22時台の台本）: 止まり以外の一番長い空きは 24時間
//            （12/05 22時→12/06 22時・12/07 22時→12/08 22時）。止まりは 12/13 06時→12/23 08時の 242時間。
//            26時間の線で45日の空振り0・止まりは 12/14 08時に分かる。
//   exam     exam_runs（夜の試験）: 止まり以外の一番長い空きは 25時間（12/07 10時→12/08 11時）。11/15 23時→11/18 06時の 55時間
//            （週の上限でセッションが止まった時・台本は動いていた）・12/13 16時→12/23 09時の 233時間。
//            36時間の線で、試験の少ない晩が1つあっても鳴らさず、セッションの止まり（11/15〜18）は分かる。
//   使わない記録（数えで外した）:
//     quality_daily の self-improve の行だけ: 1日抜け（48時間・46時間・38時間）が45日で4回＝26時間の線で空振り4回。
//     quality_daily の全部: サーバーの cron も止まりの間に毎日29〜39行書く＝止まりが見えない。
//     （work_log の正本は app/api/migrate-schema/route.ts の表の注。下の行は止まりの間に見た事実で、定義ではない・2027-01-02 #2252）
//     work_log: 止まりの間も 12/15〜12/21 に221行書かれていた（セッションは別の鍵で書けた）・止まっていない 11/28〜12/07 に 103時間・130時間の空き
//       ＝両方の向きに外れる。「3つとも26時間より古ければ」だと 12/15 12時の work_log で閉じ、その後の6日の止まりを知らせない。
//   → 既定は scripts（26時間）か exam（36時間）のどちらかが線を超えたら止まり。選ぶ記録は LOCAL_STALL_SIGNALS（例 "scripts"）。
//   毎時に並べた当て直し（45日）: 止まりとみなすのは 11/17 11時（試験・週の上限）と 12/14 08時（台本・鍵）の2回だけで、記録が戻った
//   11/18 06時・12/23 09時に閉じる。「3つとも26時間」（self-improve・exam_runs・work_log）は 12/14 18時に開き、12/15 12時に work_log で閉じ、
//   12/22 05時にまた開く（止まりの途中で6日閉じて2通）。self-improve だけは止まり以外に4回（11/24・12/06・12/08・12/12）鳴る。
//
// 知らせの印（表は足さない）: ops_anomalies の kind="local_stall" の開いた行（resolved_at が空）＝「止まって1通送った」。
//   止まった＋開いた行が無い → 行を足して LINE に1通／止まったまま → 行を更新するだけ（重ねて送らない。前の送りが失敗していた時だけ送り直す）／
//   記録が戻った → 行を閉じる → また止まったら新しい行でもう1通。ops-anomaly の見張り（ANOMALY_LABEL の種類）はこの行を開け閉めしない。
//   宛先は ops-anomaly と同じ（OPS_ANOMALY_LINE_CONVERSATION・既定 YUMA＝竹内さん本人・11/03 夜の竹内さんの決め）。売上番長グループには送らない。
//   画面の上の印（/api/ops-anomalies）には出さない（スタッフの画面に出さない）。
// スイッチ LOCAL_STALL_WATCH: off／dry（既定・決めて Vercel のログに1行だけ・表に書かない・送らない）／on。OPS_ANOMALY_WATCH・ROLLOUT_WATCH と同じ形
//   （段の表は off／pct／all で dry を持たない）。毎時1回（ops-anomaly の5分ごとの回のうち毎時0〜4分）。LLM は呼ばない・費用0。
//
// テスト: npx tsx app/lib/__tests__/local-stall.test.ts
import { jstMDHm } from "./jst-date";

type Env = Record<string, string | undefined>;

export type LocalStallMode = "off" | "dry" | "on";
/** LOCAL_STALL_WATCH: off／dry（既定）／on */
export function localStallMode(env: Env = typeof process !== "undefined" ? process.env : {}): LocalStallMode {
  const v = String(env.LOCAL_STALL_WATCH ?? "").trim().toLowerCase();
  return v === "on" ? "on" : v === "off" ? "off" : "dry";
}

export type LocalSignalKey = "scripts" | "exam";
export const LOCAL_SIGNAL_DEF: Record<LocalSignalKey, { label: string; where: string; hours: number }> = {
  scripts: { label: "朝晩の台本の記録", where: "quality_daily の source が scripts/", hours: 26 },
  exam: { label: "夜の試験の記録", where: "exam_runs", hours: 36 },
};
const DEFAULT_KEYS: LocalSignalKey[] = ["scripts", "exam"];
const isKey = (x: string): x is LocalSignalKey => Object.prototype.hasOwnProperty.call(LOCAL_SIGNAL_DEF, x);
/** 止まりを決める記録（LOCAL_STALL_SIGNALS・既定 scripts,exam・知らない名前は捨てる・全部知らなければ既定） */
export function localStallSignals(env: Env = typeof process !== "undefined" ? process.env : {}): LocalSignalKey[] {
  const raw = String(env.LOCAL_STALL_SIGNALS ?? "").trim();
  if (!raw) return [...DEFAULT_KEYS];
  const keys = [...new Set(raw.split(",").map((x) => x.trim().toLowerCase()).filter(isKey))];
  return keys.length ? keys : [...DEFAULT_KEYS];
}

/** 読んだ記録（readOk=false は DB を読めなかった＝止まりに数えない） */
export type LocalSignalRead = { key: LocalSignalKey; lastAt: string | null; readOk: boolean };
export type LocalSignalVerdict = LocalSignalRead & { label: string; where: string; hours: number; ageH: number | null; stale: boolean };
export type LocalStallVerdict = { stalled: boolean; signals: LocalSignalVerdict[]; why: string };

/** 止まったか（純関数）。どれか1つでも線を超えたら止まり。読めなかった記録は止まりに数えない（サーバー側の失敗を手元の止まりと取り違えない） */
export function evaluateLocalStall(reads: ReadonlyArray<LocalSignalRead>, nowMs: number, keys: ReadonlyArray<LocalSignalKey> = DEFAULT_KEYS): LocalStallVerdict {
  const signals: LocalSignalVerdict[] = keys.map((k) => {
    const r = reads.find((x) => x.key === k) ?? { key: k, lastAt: null, readOk: false };
    const def = LOCAL_SIGNAL_DEF[k];
    const t = r.lastAt ? Date.parse(r.lastAt) : NaN;
    const age = Number.isFinite(t) ? Math.max(0, (nowMs - t) / 3_600_000) : null;
    // 読めて行が無い（lastAt が空）時も止まり（見る期間に1行も無い）
    const stale = r.readOk && (age == null || age >= def.hours);
    return { key: k, lastAt: r.lastAt, readOk: r.readOk, label: def.label, where: def.where, hours: def.hours, ageH: age == null ? null : Math.round(age * 10) / 10, stale };
  });
  const st = signals.filter((s) => s.stale);
  return {
    stalled: st.length > 0,
    signals,
    why: st.length ? st.map((s) => `${s.label}が${s.ageH == null ? "見る期間に無い" : `${Math.floor(s.ageH)}時間ない`}（線 ${s.hours}時間）`).join("・") : "止まりなし",
  };
}

export const LOCAL_STALL_KIND = "local_stall";
export const LOCAL_STALL_LABEL = "手元の仕事の記録が止まっている";

/** 竹内さんの LINE に送る1通（事実だけ: どの記録・最後の時刻・何時間前。原因は書かない） */
export function localStallLineText(v: LocalStallVerdict): string {
  const lines = v.signals.map((s) => {
    const when = s.lastAt ? `最後 ${jstMDHm(s.lastAt)}（${Math.floor(s.ageH ?? 0)}時間前）` : s.readOk ? "見る期間に記録なし" : "読めなかった";
    return `・${s.label}（${s.where}）: ${when}${s.stale ? ` ← ${s.hours}時間を超えた` : ""}`;
  });
  return ["⚠ 手元の仕事の記録が止まっています（サーバーの見張り）", ...lines, "止まっている間は重ねて送りません。記録が戻った後にまた止まったら、もう1通送ります。"].join("\n");
}

/** 開いた行（kind=local_stall・resolved_at が空）の中で読む所 */
export type LocalStallOpen = { id: string; notified: string[] | null } | null;
export type LocalStallPlan = { action: "insert" | "update" | "resolve" | "none"; notify: boolean };
/**
 * 足す・更新する・閉じる と、LINE に送るか（純関数）。
 *   止まった＋開いた行なし → 足して送る／止まった＋開いた行あり → 更新（line をまだ送れていない行だけ送り直す）／
 *   止まっていない＋開いた行あり → 閉じる／どちらでもない → 何もしない
 */
export function planLocalStall(open: LocalStallOpen, v: LocalStallVerdict): LocalStallPlan {
  if (v.stalled) return open ? { action: "update", notify: !(open.notified ?? []).includes("line") } : { action: "insert", notify: true };
  return open ? { action: "resolve", notify: false } : { action: "none", notify: false };
}

/** 毎時1回（ops-anomaly の5分ごとの回のうち毎時0〜4分の回・llm-budget の控えと同じ間合い） */
export const localStallDue = (nowMs: number): boolean => new Date(nowMs).getUTCMinutes() < 5;
