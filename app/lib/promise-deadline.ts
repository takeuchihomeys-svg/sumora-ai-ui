// app/lib/promise-deadline.ts — 約束の期限の計算（純関数・promise-drop-watch から 2026-11-29 に移した・作業員L）
//   画面の側（promise-due-text → promise-calendar → app/page.tsx）からも読むので、段階で読む switch-stage（node:async_hooks）を引き込まない
import { promiseDueDay } from "./promise-due";
import type { PromiseKindName } from "./promise-drop-watch";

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
export function promiseDeadlineMs(text: string, atMs: number, kind?: PromiseKindName | null, env?: Env): { ms: number; by: "words" | "default72h" } {
  const t = String(text ?? "").normalize("NFKC");
  // 「出来次第」「確認出来次第」は期限の言葉にしない（作業員N と決めた）。挨拶の「本日はお時間…」も期限にしない
  const scrubbed = t.replace(/(?:確認)?(?:出来|でき)次第/g, "").replace(/本日は(?:お時間|ご内覧|お電話|ありがとう)[^。！\n]*/g, "");
  const d = promiseDueDay(scrubbed, atMs);
  const h = kind && promiseDueByKindOn(env) ? PROMISE_DUE_HOURS_BY_KIND[kind] ?? PROMISE_DROP_MIN_H : PROMISE_DROP_MIN_H;
  return d != null ? { ms: d + 86_400_000 - 9 * 3_600_000, by: "words" } : { ms: atMs + h * 3_600_000, by: "default72h" };
}
