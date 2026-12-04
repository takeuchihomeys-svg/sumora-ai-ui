// app/lib/promise-due.ts — こちらの約束の文から「いつまで」（期限の日）を読み、今から見て「あと N日／今日／N日過ぎ」を出す（純関数・DB も LLM もなし）
//
// 2026-10-28 台帳 w05-promise-staleness（「約束・送った物件の古さの決まりが無い」→「〇日前・期限まであと／過ぎ」を言えない）:
//   既にある物: 約束の経過（promise-tracker の「N時間前・遅れ気味/遅れ」＝種類ごとの実測の中央値・90%）／送った物件の古さ
//   （SENT_CONFIRMED_NOTE＝何日前に送った・7日超は念のため確認／STALE_MATERIAL_NOTE＝7日以上前の資料）。
//   無かった物: 約束の文の中の期限（「明日一番で」「本日中に」「10/30までに」「週明けに」）の日と、今から見た残り・過ぎ。
//   ここは日を読むだけ。遅れの判断・どう返すかはブレイン（P0 9eb6aa9c）。重ならないよう、送った物件の古さは SENT_CONFIRMED_NOTE に任せる。
//   切替 PROMISE_DUE_NOTE=on の時だけ（既定 off）。テスト: app/lib/__tests__/promise-due.test.ts
import { jstParts } from "./jst-date";

export function promiseDueNoteEnabled(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  return (env.PROMISE_DUE_NOTE ?? "").trim().toLowerCase() === "on";
}

const DAY = 86_400_000;
const N = (s: string) => s.normalize("NFKC");
/** JST の暦の日（UTC の 0時で表す） */
const dayOf = (ms: number) => { const p = jstParts(ms); return Date.UTC(p.y, p.m - 1, p.d); };
const DOW: Record<string, number> = { 日: 0, 月: 1, 火: 2, 水: 3, 木: 4, 金: 5, 土: 6 };

/**
 * 2026-11-25 作業員L（台帳 #664 の②・統括役の了承・既定 off）: 期限の言葉の広げ PROMISE_DUE_WIDE=on。
 *   60日の種類の付いた約束 897 のうち、今の言葉で期限が読めるのは 24。残りの大半は「〜次第」（271）か時の言葉が無い＝言葉の取り出しの穴ではなく期限を言っていない。
 *   取り出せる形だけ足す: 「翌営業日」（土日を飛ばした次の日・祝日は見ない）・月の無い「〇日に／〇日まで」（言った日以降の一番近いその日）。「至急・すぐに」は日が決まらないので足さない
 */
export const promiseDueWideOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env.PROMISE_DUE_WIDE ?? "").trim().toLowerCase() === "on";
/**
 * 2026-12-04 作業員L 2代目（台帳 #952・統括役の頼み）: 週の言葉の期限 PROMISE_DUE_WEEK_WORDS（既定 off）。
 *   「週末まで」「土日まで」「来週中」「来週」は読めず 72時間に落ちていた（来週中の約束が言った週のうちに期日超えになる）。
 *   週末・土日＝言った週の日曜の終わり（日曜に言えばその日）／来週・来週中＝次の週の日曜の終わり。「来週の頭・週明け」「来週の金曜」は今までの読み（月曜・その曜日）のまま
 *   画面からも読まれうる＝switch-stage を import せず、サーバーで置かれる globalThis.__switchStagedOn の口で段階を読む（口が無い所は env の =on だけ）
 */
export const promiseDueWeekWordsOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean => {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Record<string, string | undefined>, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("PROMISE_DUE_WEEK_WORDS", env, { kind: "off" }) : (env.PROMISE_DUE_WEEK_WORDS ?? "").trim().toLowerCase() === "on";
};
/** 週の言葉の期限の日（読めなければ null・純関数） */
export function promiseDueWeekWordDay(t: string, base: number): number | null {
  const dow = new Date(base).getUTCDay();
  const toSunday = (7 - dow) % 7;
  if (/週末|土日(?:まで|中|に|の間)/.test(t)) return base + toSunday * DAY;
  if (/来週(?:中|いっぱい|まで|に|内)?/.test(t)) return base + (toSunday + 7) * DAY;
  return null;
}
function promiseDueDayWide(t: string, base: number): number | null {
  if (/翌営業日/.test(t)) { let d = base + DAY; while ([0, 6].includes(new Date(d).getUTCDay())) d += DAY; return d; }
  const dm = t.match(/(?<![0-9\/月])(3[01]|[12][0-9]|0?[1-9])\s*日\s*(?:に|まで|中|の(?:午前|午後|夕方))/);
  if (dm) {
    const b = new Date(base); const day = Number(dm[1]);
    let d = Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), day);
    if (d < base) d = Date.UTC(b.getUTCFullYear(), b.getUTCMonth() + 1, day);
    return d;
  }
  return null;
}
/** 約束の文の期限の日（JST の暦の日を UTC 0時で）。読めなければ null */
export function promiseDueDay(sentence: string, saidAtMs: number, env?: Record<string, string | undefined>): number | null {
  const t = N(sentence);
  const base = dayOf(saidAtMs);
  const md = t.match(/(?<![0-9])(1[0-2]|0?[1-9])\s*[\/月]\s*(3[01]|[12][0-9]|0?[1-9])\s*日?/);
  if (md) {
    const p = jstParts(saidAtMs);
    let d = Date.UTC(p.y, Number(md[1]) - 1, Number(md[2]));
    if (d < base - 30 * DAY) d = Date.UTC(p.y + 1, Number(md[1]) - 1, Number(md[2])); // 年をまたぐ（12月に「1/5」）
    return d;
  }
  if (/本日中|今日中|本日|今日/.test(t)) return base;
  if (/明後日|あさって/.test(t)) return base + 2 * DAY;
  if (/明日|明朝|あした/.test(t)) return base + DAY;
  const dowNow = new Date(base).getUTCDay();
  if (/週明け|来週(?:の)?(?:頭|初め|はじめ)/.test(t)) return base + (((8 - dowNow) % 7) || 7) * DAY; // 次の月曜
  if (/今週中/.test(t)) return base + ((7 - dowNow) % 7) * DAY; // その週の日曜
  const w = t.match(/(来週)?\s*の?\s*([月火水木金土日])曜/);
  if (w) {
    let diff = (DOW[w[2]] - dowNow + 7) % 7;
    if (w[1]) diff += diff === 0 ? 7 : (DOW[w[2]] > dowNow ? 7 : 0);
    return base + diff * DAY;
  }
  if (promiseDueWeekWordsOn(env)) { const wk = promiseDueWeekWordDay(t, base); if (wk != null) return wk; }
  if (promiseDueWideOn(env)) return promiseDueDayWide(t, base);
  return null;
}

/** 「期限 10/30（あと2日）」「期限 10/28（今日）」「期限 10/27（1日過ぎ）」。読めなければ null */
export function promiseDueLabel(sentence: string, saidAtMs: number, nowMs: number): string | null {
  const due = promiseDueDay(sentence, saidAtMs);
  if (due == null) return null;
  const diff = Math.round((due - dayOf(nowMs)) / DAY);
  const d = new Date(due);
  const md = `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
  return `期限 ${md}（${diff > 0 ? `あと${diff}日` : diff === 0 ? "今日" : `${-diff}日過ぎ`}）`;
}
