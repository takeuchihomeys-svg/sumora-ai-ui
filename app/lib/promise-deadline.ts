// app/lib/promise-deadline.ts — 約束の期限の計算（純関数・promise-drop-watch から 2026-11-29 に移した・作業員L）
//   画面の側（promise-due-text → promise-calendar → app/page.tsx）からも読むので、段階で読む switch-stage（node:async_hooks）を引き込まない
import { promiseDueDay } from "./promise-due";
import type { PromiseKindName } from "./promise-drop-watch";
import { isBusinessDay } from "./time-map";

type Env = Record<string, string | undefined>;
export const PROMISE_DROP_MIN_H = 72;
/** 期限: 約束の文の期限の言葉（promise-due.promiseDueDay・「明日」「本日中」「週明け」「〇日までに」）ならその日の終わり（JST 24時）、無ければ 72時間 */
/**
 * 2026-11-25 作業員L（台帳 #664 の②・統括役の頼み「72時間が竹内さんの感覚に合っているか」）: 期限の言葉が無い約束の期限を種類ごとに（PROMISE_DUE_BY_KIND・既定 off）。
 *   竹内さん本人の約束が実際に果たされた時間（B1 60日・scripts/audit-promise-hours.ts）: 確認 30件 中央 1.0時間・8割 15.8時間・72時間超え0／
 *   ピックアップ 65件 中央 11.3時間・8割 42.2時間・72時間超え8／見積 2件（数が小さい）。確認の 72時間は竹内さんの感覚より長すぎる＝期日超えに気づくのが2日遅い。
 *   案: 確認 24時間・ピックアップ 48時間（8割の時間に少し余裕）・見積と他は 72時間のまま。by は今まで通り default72h（読む側を変えない）
 */
// 2026-12-02 作業員L 2代目（退役・竹内さんの決め 12/02 昼 #75「日付の言葉が無い約束は今のまま 72時間」）: 種類ごとに短くする案（確認 24h・ピックアップ 48h）は決めと逆＝off のまま固定（env を読まない）
export const promiseDueByKindOn = (_env?: Env): boolean => false;
export const PROMISE_DUE_HOURS_BY_KIND: Readonly<Partial<Record<PromiseKindName, number>>> = { check: 24, pickup: 48 };
/**
 * 2026-12-02 作業員L（統括役の頼み・夜の読み「遅れ」の照らし: B1 の遅れの新しい10件が全部週末をまたいでいた）: 期限の言葉が無い約束の時間を、
 *   管理会社の営業日（time-map.isBusinessDay＝土日・祝日・年末年始 12/29〜1/3 は休み）の時間だけで数える（PROMISE_DUE_BUSINESS_DAYS・既定 off）。
 *   B1 60日の既定72hで果たした約束 264件: 今の72h で遅れ 30（竹内さん本人 11）→ 営業日だけで数えると 16（竹内さん 6）。確認 5→3・ピックアップ 21→10・見積 1→0・連絡 3→3。
 *   「72h＋休みの日の数×24h」も同じ数（16）だったので、意味の分かりやすい「休みの日は数えない」を採った。期限の言葉がある約束（by=words）は変えない。
 *   この file は画面の側からも読まれる＝switch-stage を import せず、サーバーで置かれる globalThis.__switchStagedOn の口で段階に読む（口が無い画面は env の =on だけ）
 */
type DueStagedFn = (name: string, env: Env, d: { kind: "off" }) => boolean;
export const promiseDueBusinessDaysOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean => {
  const g = (globalThis as { __switchStagedOn?: DueStagedFn }).__switchStagedOn;
  return g ? g("PROMISE_DUE_BUSINESS_DAYS", env, { kind: "off" }) : (env.PROMISE_DUE_BUSINESS_DAYS ?? "").trim().toLowerCase() === "on";
};
const jstYmd = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
/** atMs から営業日の時間だけで h 時間進めた時刻（休みの日の JST 0〜24時は数えない・純関数） */
export function addBusinessHoursMs(atMs: number, h: number): number {
  let left = h * 3_600_000, t = atMs;
  for (let i = 0; left > 0 && i < 400; i++) {
    const dayEnd = Date.parse(`${jstYmd(t)}T00:00:00Z`) - 9 * 3_600_000 + 86_400_000;
    const step = Math.min(left, dayEnd - t);
    if (isBusinessDay(jstYmd(t))) left -= step;
    t += step;
  }
  return t;
}
export function promiseDeadlineMs(text: string, atMs: number, kind?: PromiseKindName | null, env?: Env): { ms: number; by: "words" | "default72h" } {
  const t = String(text ?? "").normalize("NFKC");
  // 「出来次第」「確認出来次第」は期限の言葉にしない（作業員N と決めた）。挨拶の「本日はお時間…」も期限にしない
  const scrubbed = t.replace(/(?:確認)?(?:出来|でき)次第/g, "").replace(/本日は(?:お時間|ご内覧|お電話|ありがとう)[^。！\n]*/g, "");
  const d = promiseDueDay(scrubbed, atMs);
  const h = kind && promiseDueByKindOn(env) ? PROMISE_DUE_HOURS_BY_KIND[kind] ?? PROMISE_DROP_MIN_H : PROMISE_DROP_MIN_H;
  if (d != null) return { ms: d + 86_400_000 - 9 * 3_600_000, by: "words" };
  return { ms: promiseDueBusinessDaysOn(env) ? addBusinessHoursMs(atMs, h) : atMs + h * 3_600_000, by: "default72h" };
}
