// app/lib/meet-start-from-offer.ts — 待ち合わせの開始時刻を「直前にこちらが出した同じ日の枠」から読む（純関数・DB/LLM なし）
//
// 2026-12-10 竹内さん（KB 944f1baa→34c4e0e6・effba46a 12:28 の番）:
//   こちら 12:27「直近ですと 明日(11日）13:00～15:00 12日 15:00～17:00 ご案内可能です」→ お客様 12:28「明日のお昼行けますよ」。
//   正解は ① AIX【待ち合わせ】（12/11 13:00）→ ② 返信。ブレインは「開始時刻が決まっていない」と読み、待ち合わせを出さなかった
//   （brain-core の決まり: meeting_place は日と開始時刻が決まった時）。「お昼」を、こちらが出した 13:00〜15:00 に当てれば開始は 13:00。
//
// 決め方（統括役の決め 12/10）:
//   - お客様の今の番の日（明日・12日・12/11・〇曜）と、時刻の言い方（お昼／午後／夕方／朝・午前／〇時から・〇時〜・〇:〇〇）を読む
//   - こちらが直前に出した枠（日＋時間の幅）のうち、同じ日の枠に当てる
//     ・〇時 → その時刻を含む枠があれば、その時刻が開始
//     ・お昼／午後／夕方／朝 → 枠の開始がその時間帯に入る枠が1つだけなら、その枠の開始
//   - 決めない（空のまま）: 枠が無い／日が2つ以上／出した日と違う／時刻が2つに割れる／枠の外／時刻の言い方が無い
//   - 日を言わない時は、出した枠が1日だけならその日（how の印で分けて数える）
//
// ⚠ 判断（待ち合わせを出すか）はブレインが決める（P0 9eb6aa9c）。ここは「開始時刻はいつか」の読みだけ。
// 誤り0の数え: scripts/audit-meet-start-from-offer.ts（実送信の待ち合わせの時刻と比べる・22時後）
import { extractRequestedViewingDates, viewingAskClauses } from "./viewing-date-request";
import { jstParts } from "./jst-date";

const DAY_MS = 86_400_000;
const N = (s: string | null | undefined) => String(s ?? "").normalize("NFKC");
const pad2 = (n: number) => String(n).padStart(2, "0");

export type OfferedSlot = {
  /** 'YYYY-MM-DD'（日本時間） */
  ymd: string;
  /** 'HH:MM' */
  start: string;
  end: string;
};

function ymdFromUtc(t: number): string {
  const x = new Date(t);
  return `${x.getUTCFullYear()}-${pad2(x.getUTCMonth() + 1)}-${pad2(x.getUTCDate())}`;
}
function validUtc(y: number, m: number, d: number): number {
  const t = Date.UTC(y, m - 1, d);
  const x = new Date(t);
  return x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? t : NaN;
}
const toMin = (hhmm: string) => {
  const m = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};
const fromMin = (min: number) => `${pad2(Math.floor(min / 60))}:${pad2(min % 60)}`;

/** 日の印（M/D・今日/明日/明後日(D日)・D日）と時間の幅を、文の順に読む */
const TOKEN_RE =
  /((?<!\d)(\d{1,2}):(\d{2})\s*[〜~\-－ー]\s*(\d{1,2}):(\d{2}))|((?<![\d:])(\d{1,2})\s*[\/／]\s*(\d{1,2})(?![\d:]))|(明後日|あさって|明日|あした|本日|今日)(?:\s*\(\s*(\d{1,2})\s*日?\s*(?:\(?[月火水木金土日]\)?)?\s*\))?|((?<![\d\/:月])(\d{1,2})\s*日(?!間|後|前|以内|程度|ほど|中|分))/g;
/** TOKEN_RE の組の番号（名前付きの組は tsc の target の外で通らない） */
const G = { range: 1, sh: 2, sm: 3, eh: 4, em: 5, md: 6, mo: 7, mdd: 8, rel: 9, reld: 10, dd: 11, ddn: 12 } as const;

/**
 * こちらの文から出した枠を読む（「明日(11日)13:00〜15:00 12日 15:00〜17:00」「12/11(木) 13:00〜15:00」）。
 * 時間の幅は、その前に出た一番近い日の印の日に付ける。日の印より前の幅・読めない日の幅は捨てる。
 * baseMs はこちらの文の送った時刻（「明日」はその日から数える）。
 * 「明日(11日)」で明日と 11日 が食い違う時は、その日の幅を捨てる（決めない）。
 */
export function parseOfferedSlots(staffText: string | null | undefined, baseMs: number): OfferedSlot[] {
  const t = N(staffText);
  const now = jstParts(baseMs);
  const today = Date.UTC(now.y, now.m - 1, now.d);
  const dayOfMonth = (d: number): number => {
    let x = validUtc(now.y, now.m, d);
    if (!Number.isFinite(x) || x < today) {
      const nm = now.m === 12 ? 1 : now.m + 1;
      const ny = now.m === 12 ? now.y + 1 : now.y;
      x = validUtc(ny, nm, d);
    }
    return x;
  };
  let cur: number | null = null; // NaN = 読めない日（その後の幅は捨てる）
  const out: OfferedSlot[] = [];
  const seen = new Set<string>();
  for (const m of t.matchAll(TOKEN_RE)) {
    const g = Object.fromEntries(Object.entries(G).map(([k, n]) => [k, m[n]])) as Record<keyof typeof G, string | undefined>;
    if (g.range) {
      if (cur === null || !Number.isFinite(cur)) continue;
      const s = Number(g.sh) * 60 + Number(g.sm);
      const e = Number(g.eh) * 60 + Number(g.em);
      if (!(s < e) || Number(g.sh) > 23 || Number(g.eh) > 24) continue;
      const slot = { ymd: ymdFromUtc(cur), start: fromMin(s), end: fromMin(e) };
      const k = `${slot.ymd} ${slot.start}`;
      if (!seen.has(k)) { seen.add(k); out.push(slot); }
    } else if (g.md) {
      const mo = Number(g.mo);
      const da = Number(g.mdd);
      if (mo < 1 || mo > 12) { cur = NaN; continue; }
      let x = validUtc(now.y, mo, da);
      if (Number.isFinite(x) && x < today - 60 * DAY_MS) x = validUtc(now.y + 1, mo, da); // 年またぎ
      cur = x;
    } else if (g.rel) {
      const off = /明後日|あさって/.test(g.rel) ? 2 : /明日|あした/.test(g.rel) ? 1 : 0;
      const x = today + off * DAY_MS;
      if (g.reld) {
        const y = dayOfMonth(Number(g.reld));
        cur = y === x ? x : NaN;
      } else cur = x;
    } else if (g.dd) {
      cur = dayOfMonth(Number(g.ddn));
    }
  }
  return out;
}

export type MeetTimeWord = "morning" | "noon" | "afternoon" | "evening";
/** 時間帯の言葉 → 枠の開始が入る幅（分・[from, to)） */
export const MEET_TIME_WORD_WINDOW: Record<MeetTimeWord, readonly [number, number]> = {
  morning: [9 * 60, 12 * 60],
  noon: [11 * 60, 14 * 60],
  afternoon: [12 * 60, 18 * 60],
  evening: [16 * 60, 19 * 60],
};
const TIME_WORD_RES: Array<[MeetTimeWord, RegExp]> = [
  ["morning", /朝方|朝(?:イチ|一|早く|から|なら|は|に|の|でも|$)|午前/],
  ["noon", /お昼|昼(?:頃|ごろ|なら|は|に|過ぎ|すぎ|から|でも|の|間|$)/],
  ["afternoon", /午後/],
  ["evening", /夕方/],
];

/** お客様の文の時刻（〇時・〇時半・〇:〇〇）。「13時〜15時」の幅は始まりだけ。1〜8時は午後と読む（内覧は 9時〜）。 */
export function explicitStartsOf(text: string): number[] {
  const t = N(text);
  const out = new Set<number>();
  const re = /(?<![\d:\/])(\d{1,2})\s*(?::\s*(\d{2})|時\s*(半)?(?:\s*(\d{1,2})\s*分)?)(?!\s*(?:間|分間))(\s*[〜~\-－ー]\s*\d{1,2}\s*(?::\s*\d{2}|時))?/g;
  for (const m of t.matchAll(re)) {
    let h = Number(m[1]);
    if (h > 24) continue;
    const min = m[2] ? Number(m[2]) : m[3] ? 30 : m[4] ? Number(m[4]) : 0;
    if (min > 59) continue;
    if (h >= 1 && h <= 8) h += 12;
    out.add(h * 60 + min);
  }
  return [...out].sort((a, b) => a - b);
}
export function timeWordsOf(text: string): MeetTimeWord[] {
  const t = N(text);
  return TIME_WORD_RES.filter(([, re]) => re.test(t)).map(([k]) => k);
}

export type MeetStartReason =
  | "ok"
  | "no_offer"      // こちらの直前の文に枠が無い
  | "no_day"        // お客様が日を言わず、出した枠が2日以上
  | "split_day"     // お客様の日が2つ以上
  | "day_mismatch"  // お客様の日に出した枠が無い
  | "no_time"       // 時刻の言い方が無い
  | "split_time"    // 時刻が2つ以上・時間帯が2つ以上・時間帯に当たる枠が2つ以上
  | "outside_slot"; // 時刻・時間帯に当たる枠が無い

export type MeetStartReading = {
  ymd: string | null;
  /** 'HH:MM'（決まった時だけ） */
  start: string | null;
  slot: OfferedSlot | null;
  /** 日の出所（said=お客様が言った／only_offer=出した枠が1日だけ）と時刻の出所（hour=〇時／word=お昼等） */
  dayHow: "said" | "only_offer" | null;
  timeHow: "hour" | "word" | null;
  reason: MeetStartReason;
};

const EMPTY = (reason: MeetStartReason, ymd: string | null = null, dayHow: MeetStartReading["dayHow"] = null): MeetStartReading =>
  ({ ymd, start: null, slot: null, dayHow, timeHow: null, reason });

/**
 * お客様の今の番の文から、待ち合わせの開始時刻を読む（こちらが出した枠に当てる）。
 * 断りの文（「明日は厳しい」）・入居等の文は読まない（viewing-date-request と同じ切り方）。
 */
export function readMeetStart(i: { customerText: string | null | undefined; customerAtMs: number; offered: ReadonlyArray<OfferedSlot> }): MeetStartReading {
  if (!i.offered.length) return EMPTY("no_offer");
  const clauses = viewingAskClauses(N(i.customerText));
  const asked = clauses.join("\n");
  const days = extractRequestedViewingDates(asked, i.customerAtMs).map((d) => d.ymd);
  const offeredDays = [...new Set(i.offered.map((s) => s.ymd))];
  let ymd: string;
  let dayHow: "said" | "only_offer";
  if (days.length > 1) return EMPTY("split_day");
  if (days.length === 1) {
    ymd = days[0];
    dayHow = "said";
    if (!offeredDays.includes(ymd)) return EMPTY("day_mismatch", ymd, dayHow);
  } else {
    if (offeredDays.length !== 1) return EMPTY("no_day");
    ymd = offeredDays[0];
    dayHow = "only_offer";
  }
  const slots = i.offered.filter((s) => s.ymd === ymd);
  const hours = explicitStartsOf(asked);
  if (hours.length > 1) return EMPTY("split_time", ymd, dayHow);
  if (hours.length === 1) {
    const h = hours[0];
    const hit = slots.filter((s) => toMin(s.start) <= h && h < toMin(s.end));
    if (hit.length !== 1) return EMPTY(hit.length ? "split_time" : "outside_slot", ymd, dayHow);
    return { ymd, start: fromMin(h), slot: hit[0], dayHow, timeHow: "hour", reason: "ok" };
  }
  const words = timeWordsOf(asked);
  if (!words.length) return EMPTY("no_time", ymd, dayHow);
  if (words.length > 1) return EMPTY("split_time", ymd, dayHow);
  const [from, to] = MEET_TIME_WORD_WINDOW[words[0]];
  const hit = slots.filter((s) => from <= toMin(s.start) && toMin(s.start) < to);
  if (hit.length !== 1) return EMPTY(hit.length ? "split_time" : "outside_slot", ymd, dayHow);
  return { ymd, start: hit[0].start, slot: hit[0], dayHow, timeHow: "word", reason: "ok" };
}

/** こちらの直前の文（枠を出した文）とお客様の今の番から、まとめて読む */
export function meetStartFromTurn(i: { staffText: string | null | undefined; staffAtMs: number; customerText: string | null | undefined; customerAtMs: number }): MeetStartReading {
  return readMeetStart({ customerText: i.customerText, customerAtMs: i.customerAtMs, offered: parseOfferedSlots(i.staffText, i.staffAtMs) });
}

/** 印（meta・監査に1語で残す）: ok:12-11T13:00/word.said ・ 決めない時は理由 */
export function meetStartMark(r: MeetStartReading): string {
  if (r.reason !== "ok" || !r.ymd || !r.start) return r.reason;
  return `ok:${r.ymd.slice(5)}T${r.start}/${r.timeHow}.${r.dayHow}`;
}

/**
 * 2026-12-10 作業員L2（統括役の決め・22時後の監査 60日 読めた31・食い違い0）: 記録の段（MEET_START_RECORD）の入口。
 * 番の履歴（古い→新しい）から「こちらの直前の文字の発言（枠）」と「その後のお客様の発言」を取り出して読む。
 * 枠が無い番（no_offer）・お客様の発言が無い番は null（記録しない＝見張りを汚さない）
 */
export function meetStartWatchOf(msgs: ReadonlyArray<{ sender: string; text?: string | null; createdAt?: string | null }>): { mark: string; reading: MeetStartReading } | null {
  let li = -1;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (m.sender === "staff" && m.text && !/^\s*\[(?:画像|動画|スタンプ|ファイル)\]\s*$/.test(m.text)) { li = i; break; }
  }
  if (li < 0) return null;
  const staff = msgs[li];
  const cust = msgs.slice(li + 1).filter((m) => m.sender === "customer" && m.text);
  if (!cust.length) return null;
  const staffAtMs = Date.parse(String(staff.createdAt ?? ""));
  const customerAtMs = Date.parse(String(cust[cust.length - 1].createdAt ?? ""));
  if (!Number.isFinite(staffAtMs) || !Number.isFinite(customerAtMs)) return null;
  const reading = meetStartFromTurn({ staffText: staff.text, staffAtMs, customerText: cust.map((m) => m.text).join("\n"), customerAtMs });
  if (reading.reason === "no_offer") return null;
  return { mark: meetStartMark(reading), reading };
}
