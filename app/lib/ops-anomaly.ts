// app/lib/ops-anomaly.ts — 本番の異常の知らせ（土台の8つ ③・2026-11-03 作業員1・指揮役が案B を選んだ）
//
// 何を見るか（5分ごとの cron・SQL の件数だけ・LLM は呼ばない＝費用0）:
//   llm_fail    直近15分の LLM の失敗（status 5xx か 0＝時間切れ・つながらない。テストの行・script: の行・個人情報で別の窓口を止めた alt_skipped_pii は数えない）
//               → 同じ曜日の同じ時間帯（過去4週の同じ15分）の平均と比べる。max(5, 平均×3+3) 以上で知らせる
//   draft_stuck 下書きを作り始めたまま15分〜6時間止まっている会話（conversations.draft_pending_at）。3件以上で知らせる
//               （6時間より古い印は前からの取り残し＝別の問題・数えない。11/03 実測: 15分より古い31件のうち6時間以内は1件）
//   cron_fail   直近30分の cron の失敗（cron_run_logs.ok=false）。3件以上で知らせる
//   brain_gap   JST 10〜22 に、直近90分にお客様の発言が4件以上あるのにブレインの判断の記録が0件
//               （9時台は夜間見送り（22〜9 は 9 時から）の発言が溜まっている＝30日の当て直しで 9:00 の4回が全部これ・10時から見る）
//   line_silence お客様の LINE が、昼の時間（JST 9〜22時）だけで数えて 8時間来ていない（2027-01-02 統括役・下の lineSilenceMode の上に訳）
// 30日の当て直し（11/03・SQL）: llm_fail は 10/22 23:15〜10/23 06:45 の障害の6回だけ・cron_fail 0回（30分の最大1件）・brain_gap 3回（10/20 18:30・10/27 13:30・10/28 13:30）
// 知らせ先（案B）: 記録の表 ops_anomalies（作業員が読む）＋画面の上の印（NEXT_PUBLIC_OPS_ANOMALY_BANNER=on の時だけ）。
//   宛先は OPS_ANOMALY_DESTINATIONS で足せる形（今は table だけ。後で line 等を足す時は notifyDestinations に足す）
//   売上番長グループには送らない（feedback_group_aix_only）
// 同じ種類が続く間は1行を更新する（開いた行＝resolved_at が null）。正常に戻った回に resolved_at を入れる。

export type AnomalyKind = "llm_fail" | "draft_stuck" | "cron_fail" | "brain_gap" | "llm_balance" | "line_silence";
export type AnomalyStats = {
  /** 直近15分の LLM の失敗 */ llmFail15: number;
  /** 過去4週の同じ曜日・同じ15分の LLM の失敗（週ごと） */ llmFailBaseline: number[];
  /** 下書きが15分〜6時間止まっている会話 */ draftStuck: number;
  /** 直近30分の cron の失敗 */ cronFail30: number;
  /** 失敗した cron の名前（多い順・最大5） */ cronFailNames?: string[];
  /** 直近90分のお客様の発言 */ customerMsgs90: number;
  /** 直近90分のブレインの判断の記録 */ brainLogs90: number;
  /** JST の時（0〜23） */ jstHour: number;
  /** 2026-11-05 直近15分の本番の 402（残高切れ・DeepSeek 等）。llmFail15 は 500 以上と 0 だけ数えるので別に数える */ llmBalance15?: number;
  /** 最後のお客様の通から今までの、昼の時間（JST 9〜22時）だけの長さ（時間）。読めなければ null */ lineSilentDayH?: number | null;
  /** 最後のお客様の通の時刻（JST の MM/DD HH:MM） */ lastCustomerJst?: string | null;
};
export type Anomaly = { kind: AnomalyKind; severity: "warn" | "high"; value: number; baseline: number | null; why: string; detail?: Record<string, unknown> };

export const ANOMALY_LABEL: Record<AnomalyKind, string> = {
  llm_fail: "AI の呼び出しの失敗が多い",
  draft_stuck: "下書きが止まっている",
  cron_fail: "定時の処理の失敗が続く",
  brain_gap: "ブレインの判断が止まっている",
  llm_balance: "AI の残高切れ（DeepSeek 等・402）",
  line_silence: "お客様の LINE が長く来ていない",
};

// ─── お客様の LINE の途切れ（2027-01-02 統括役）──────────────────────────────
//   実物: 元日 17:42 を最後に、お客様の通が 26時間0件のまま誰にも知らせが出ていなかった（作業員W2 が数えの途中で気づいた）。受け口（転送口・保存の口）は
//   「来ない」事を記録しない＝止まったのか静かなだけなのかを、こちらから見に行く物が無かった。
//   夜の空きは普通（7/11 からの一番長い空き 15.4時間は夜をまたぐ）なので、昼（JST 9〜22時）の時間だけで数える。昼だけの一番長い空きは 6.8時間（元日）・次が 6.5時間＝
//   線 8時間なら 7/11〜12/31 の記録で誤りの知らせは 0。13時間（昼の丸1日）で重い。
//   YUMA（竹内さん）の通も数える＝受け口が生きている印になる（確かめに1通送ると、その回で閉じる）。
//   知らせは 12/24 の決め（22c3d6c9「最初は記録だけで見分けが正しいかを確かめてから送る」「スタッフの報告は増やさない」）にそろえる: 既定は表に残すだけ・スタッフの画面に出さない。
export const LINE_SILENCE_WARN_H = 8, LINE_SILENCE_HIGH_H = 13, LINE_SILENCE_LONGEST_H = 6.8;
/** 2つの時刻の間の、昼の時間（JST 9〜22時）だけの長さ（時間） */
export function dayHoursBetween(fromMs: number, toMs: number): number {
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) return 0;
  const H = 3600_000, DAY = 24 * H, JST = 9 * H;
  let sum = 0;
  for (let d = Math.floor((fromMs + JST) / DAY) * DAY - JST; d < toMs; d += DAY) {
    const a = Math.max(fromMs, d + 9 * H), b = Math.min(toMs, d + 22 * H);
    if (b > a) sum += b - a;
  }
  return sum / H;
}
/** OPS_ANOMALY_LINE_SILENCE: off（見ない）／record（既定・表 ops_anomalies に残すだけ）／on（竹内さんの LINE にも、途切れ1回につき1通） */
export function lineSilenceMode(env: Record<string, string | undefined> = process.env): "off" | "record" | "on" { const v = String(env.OPS_ANOMALY_LINE_SILENCE ?? "").trim().toLowerCase(); return v === "on" ? "on" : v === "off" ? "off" : "record"; }

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export function evaluateAnomalies(s: AnomalyStats): Anomaly[] {
  const out: Anomaly[] = [];
  const base = avg(s.llmFailBaseline);
  const llmLine = Math.max(5, Math.ceil(base * 3 + 3));
  if (s.llmFail15 >= llmLine)
    out.push({ kind: "llm_fail", severity: s.llmFail15 >= Math.max(15, llmLine * 2) ? "high" : "warn", value: s.llmFail15, baseline: Math.round(base * 10) / 10, why: `直近15分の失敗 ${s.llmFail15}件（いつもの同じ時間帯 ${base.toFixed(1)}件・線 ${llmLine}）` });
  if (s.draftStuck >= 3)
    out.push({ kind: "draft_stuck", severity: s.draftStuck >= 8 ? "high" : "warn", value: s.draftStuck, baseline: null, why: `下書きを作り始めたまま15分以上止まっている会話 ${s.draftStuck}件` });
  if (s.cronFail30 >= 3)
    out.push({ kind: "cron_fail", severity: s.cronFail30 >= 10 ? "high" : "warn", value: s.cronFail30, baseline: null, why: `直近30分の cron の失敗 ${s.cronFail30}件${s.cronFailNames?.length ? `（${s.cronFailNames.join("・")}）` : ""}`, detail: s.cronFailNames?.length ? { crons: s.cronFailNames } : undefined });
  if (s.jstHour >= 10 && s.jstHour < 22 && s.customerMsgs90 >= 4 && s.brainLogs90 === 0)
    out.push({ kind: "brain_gap", severity: s.customerMsgs90 >= 10 ? "high" : "warn", value: s.customerMsgs90, baseline: 0, why: `直近90分にお客様の発言 ${s.customerMsgs90}件・ブレインの判断の記録 0件` });
  // 2026-11-05 作業員1（11/05 11:40〜 JST の DeepSeek の残高切れ・資料の読み取りが失敗して送った物件の記録が抜けた）: 本番で 402 が1回でもあれば重い
  if ((s.llmBalance15 ?? 0) >= 1)
    out.push({ kind: "llm_balance", severity: "high", value: s.llmBalance15 ?? 0, baseline: 0, why: `直近15分に本番で 402（残高切れ）${s.llmBalance15}件。入金を確かめる（読めなかった送付の資料は入金の後に夜の読み直しで埋まる）` });
  const silent = s.lineSilentDayH ?? 0;
  if (silent >= LINE_SILENCE_WARN_H)
    out.push({ kind: "line_silence", severity: silent >= LINE_SILENCE_HIGH_H ? "high" : "warn", value: Math.round(silent * 10) / 10, baseline: LINE_SILENCE_LONGEST_H, why: `お客様の LINE が、昼の時間（9〜22時）だけで ${silent.toFixed(1)}時間来ていない（最後は ${s.lastCustomerJst ?? "不明"}・これまでの一番長い空きは ${LINE_SILENCE_LONGEST_H}時間）。連休で静かなだけか受け口の止まりかを、LINE から1通送って確かめる` });
  return out;
}
/** 2026-11-05: 残高切れの知らせは OPS_ANOMALY_WATCH が dry（既定）でも表と LINE に出す（止める OPS_ANOMALY_BALANCE=off） */
export function opsAnomalyBalanceLive(env: Record<string, string | undefined> = process.env): boolean { return String(env.OPS_ANOMALY_BALANCE ?? "").trim().toLowerCase() !== "off"; }

/** 開いている行と今回の結果から、足す・更新する・閉じる を決める（純関数） */
export function planAnomalyWrites(open: Array<{ id: string; kind: string; severity: string; value: number }>, now: Anomaly[]): { insert: Anomaly[]; update: Array<{ id: string; a: Anomaly }>; resolve: string[] } {
  const insert: Anomaly[] = [], update: Array<{ id: string; a: Anomaly }> = [], resolve: string[] = [];
  for (const a of now) { const o = open.find((x) => x.kind === a.kind); if (o) update.push({ id: o.id, a }); else insert.push(a); }
  for (const o of open) if (!now.some((a) => a.kind === o.kind)) resolve.push(o.id);
  return { insert, update, resolve };
}

/** 知らせ先（OPS_ANOMALY_DESTINATIONS・既定 table,line）。line は宛先の env（OPS_ANOMALY_LINE_TO・OPS_ANOMALY_LINE_CHANNEL）がある時だけ送る */
export function anomalyDestinations(env: Record<string, string | undefined> = process.env): string[] {
  const v = String(env.OPS_ANOMALY_DESTINATIONS ?? "table,line").split(",").map((x) => x.trim()).filter(Boolean);
  return v.length ? v : ["table"];
}
/** OPS_ANOMALY_WATCH: off／dry（既定・11/03）（数えて決めてログに出すだけ・表に書かない＝最初の確かめ用。vercel crons run は query を渡せない）／on */
export function opsAnomalyWatchMode(env: Record<string, string | undefined> = process.env): "off" | "dry" | "on" { const v = String(env.OPS_ANOMALY_WATCH ?? "").trim().toLowerCase(); return v === "on" ? "on" : v === "off" ? "off" : "dry"; } // 11/03 指揮役: 既定は dry（数えてログに1行・表に書かない・送らない）
export function opsAnomalyWatchOn(env: Record<string, string | undefined> = process.env): boolean { return opsAnomalyWatchMode(env) === "on"; }

// ─── 竹内さん個人の LINE（2026-11-03 夕 竹内さんの決定・KB P1）──────────────────────────
//   記録の表・画面の印に加えて、竹内さん個人の LINE にも送る。売上番長グループには送らない（feedback_group_aix_only）。
//   送り先は「会話の id」（OPS_ANOMALY_LINE_CONVERSATION）で受け、その会話の line_user_id とアカウント（conversations.account）から鍵を選ぶ
//   （send-line-message と同じ対応: スモラ／イエヤス／ギガ賃貸・無ければスモラ）。既定は YUMA（11/03 夜 竹内さんの決定）。
//   送る通は LINE の push だけで messages の表には入れない＝AIX ツールの会話・ブレイン・見張り・試験には載らない（webhook は push を返さない）。
//   同じ種類は1時間に1回まで
import { YUMA_CONVERSATION_ID } from "./test-conversations";
export const LINE_NOTIFY_MIN_INTERVAL_MS = 60 * 60_000;
const ACCOUNT_TOKEN_ENV: Record<string, string> = { sumora: "LINE_SUMORA_CHANNEL_ACCESS_TOKEN", "スモラ": "LINE_SUMORA_CHANNEL_ACCESS_TOKEN", ieyasu: "LINE_IEYASU_CHANNEL_ACCESS_TOKEN", "イエヤス": "LINE_IEYASU_CHANNEL_ACCESS_TOKEN", giga: "LINE_GIGA_CHANNEL_ACCESS_TOKEN", "ギガ賃貸": "LINE_GIGA_CHANNEL_ACCESS_TOKEN", hasu: "LINE_HASU_CHANNEL_ACCESS_TOKEN" };
/** 会話の行から送り先と鍵を決める（個人の id＝U… だけ・グループ C… は送らない） */
export function anomalyLineTargetFrom(conv: { line_user_id?: string | null; account?: string | null } | null, env: Record<string, string | undefined> = process.env): { to: string; token: string } | null {
  const to = String(conv?.line_user_id ?? "").trim();
  if (!/^U[0-9a-f]{32}$/.test(to)) return null;
  const token = String(env[ACCOUNT_TOKEN_ENV[String(conv?.account ?? "").trim()] ?? "LINE_SUMORA_CHANNEL_ACCESS_TOKEN"] ?? "").trim();
  return token ? { to, token } : null;
}
export function anomalyLineConversation(env: Record<string, string | undefined> = process.env): string | null {
  // 11/03 夜 竹内さんの決定: 既定は YUMA（竹内さん本人・スモラのアカウント）。会話の id は鍵ではない。止める: OPS_ANOMALY_LINE_CONVERSATION=off
  const raw = String(env.OPS_ANOMALY_LINE_CONVERSATION ?? "").trim();
  if (raw.toLowerCase() === "off") return null;
  const v = raw || YUMA_CONVERSATION_ID;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : null;
}
/** LINE に送ってよいか: 宛先に line があり、同じ種類を直近1時間に LINE へ送っていない */
export function shouldLineNotify(kind: string, lastLineAtByKind: Record<string, string | undefined>, nowMs: number, dests: string[]): boolean {
  if (!dests.includes("line")) return false;
  const last = lastLineAtByKind[kind];
  return !last || nowMs - Date.parse(last) >= LINE_NOTIFY_MIN_INTERVAL_MS;
}
export function anomalyLineText(a: Anomaly): string {
  return `⚠ 本番の異常（${a.severity === "high" ? "重い" : "注意"}）: ${ANOMALY_LABEL[a.kind]}\n${a.why}\n（同じ種類は1時間に1回まで・画面の上の印と ops_anomalies にも記録）`;
}
