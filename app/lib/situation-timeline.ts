// app/lib/situation-timeline.ts — 今の状況の記録の「時系列」の段（純関数・DB/LLM なし・1か所）
//
// 2026-11-15 作業員L（竹内さん 11/15「メモして状況をいつ言っていたか、いつ行ったかなど時系列の部分も具体的に強化する」
//   「カレンダーから予定もちゃんと把握する　時間がある予定は内覧予定」KB P1・統括役の頼み3と7）。
//   現状把握の物差し（scripts/audit-situation-grasp.ts）で、お客様の時の言葉（来週・月末・給料日…）を絶対の日付に直した値が
//   竹内さん本人の番 131番で1つも材料に無かった（土台の穴）。カレンダーも今日の内覧（is_hot）と【必ず】の一部しか読んでいない。
// ここで決める物（ブレイン・書き手・AIX・最終チェックが同じ関数を読む）:
//   ① resolveTimeWords: お客様の言葉の相対の言い方を、言った日（日本時間）を基準に絶対の日付・期間に直す。直せない言葉（給料日・ボーナス）は「日付は人による」
//      日の語（明日・昨日）は relative-date.resolveRelativeDays と同じ考え（長い語を先）。週は月曜始まり。
//   ② readCalendarEvents: calendar_events を「内覧の予定」と「約束・連絡の予定」に分ける。
//      決まり（竹内さん 11/15）: 時刻がある予定（all_day=false）は event_type が other・phone・application でも内覧の予定として読む。
//      終日の予定（property_send・follow_up・estimate_sheet・【必ず】・viewing の「〇〇 内覧調整」）は約束と連絡の予定として読む
//      （60日の数: 終日の viewing 187件の題は「〇〇 内覧調整」＝時刻の無い内覧ではなく内覧の調整の予定）。
//   ③ timelineBlock: ①②を1つの材料の塊【時系列の帳面】にする（事実だけ・道の言葉は書かない）。
// 置き方: BRAIN_SITUATION_TIMELINE（11/15 から既定 on・戻す =off）の時に brain-core が材料に足す。
import { stagedOnGlobal } from "./staged-global"; // 2026-12-10 作業員D（統括役の決め・env だけで読んでいた物を名簿へ・既定 off）
import { JST_OFFSET_MS, WEEKDAYS_JA, jstDayStartMs } from "./jst-date";
import { isConfirmedViewingEvent } from "./viewing-confirmed";
import { PROMISE_OF_DONE } from "./promise-close-link";
import { stagedOn, STAGE_OFF } from "./switch-stage"; // 2026-11-29 作業員L: 段階で読む（#870）

const DAY = 86_400_000;
type Env = Record<string, string | undefined>;
/**
 * 2026-11-21 作業員L（台帳 #7・scripts/audit-timeline-coverage.ts の本番の数え: 24時間の10会話で、時の言葉10のうち記録に入ったのは2。
 *   入らなかった8は全部ブレインが読む窓（直近20通）より前に言った言葉＝「11月上旬」「10月中」「11月末」など入居の時期が抜けていた。窓の中の言葉は 2/2）:
 *   時系列の帳面だけ、お客様の発言を窓の外まで（直近40通・1回の軽い読み）読む。SITUATION_TIMELINE_WIDE=on の時だけ（既定 off）
 */
// 2026-11-29 作業員L（台帳 #870・竹内さんの決め 11/27「on の部品は段階で読む」）: 今の読み（=== "on"＝既定 off）と同じ答えを段階で読む
export const situationTimelineWideOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("SITUATION_TIMELINE_WIDE", env, STAGE_OFF);
export const situationTimelineOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => (env.BRAIN_SITUATION_TIMELINE ?? "on").trim().toLowerCase() !== "off";
// 2026-11-15 作業員L: 試験 L1115-sitm-off → L1115-sitm-tlonly（16問・3回の過半数・DeepSeek）で悪くなった問題 0・最終の道 35/45→38/48・本質の道 25/45→30/48 ＝既定 on（戻す =off）

const ymdOf = (ms: number) => { const d = new Date(ms + JST_OFFSET_MS); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), w: d.getUTCDay() }; };
/** 日本時間のその日の 0時（UTC の ms） */
const jstMidnight = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) - JST_OFFSET_MS;
export const mdLabel = (ms: number) => { const x = ymdOf(ms); return `${x.m}/${x.d}（${WEEKDAYS_JA[x.w]}）`; };
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export type TimeWord = { word: string; fromMs: number | null; toMs: number | null; label: string };
/** お客様の言葉の相対の言い方 → 絶対の日付か期間（言った時刻 atMs を基準）。直せない言葉は fromMs=null */
export function resolveTimeWords(text: string | null | undefined, atMs: number): TimeWord[] {
  const t = String(text ?? "").normalize("NFKC");
  if (!t.trim()) return [];
  const out: TimeWord[] = [];
  const today = jstDayStartMs(atMs);
  const { y, m, w } = ymdOf(atMs);
  const mondayOf = (ms: number) => ms - ((ymdOf(ms).w + 6) % 7) * DAY;
  const add = (word: string, from: number | null, to: number | null, note?: string) => {
    if (out.some((o) => o.word === word)) return;
    const label = from == null ? note ?? "日付は人による（確かめないと決まらない）" : to != null && to !== from ? `${mdLabel(from)}〜${mdLabel(to)}` : mdLabel(from);
    out.push({ word, fromMs: from, toMs: to, label });
  };
  const taken: Array<[number, number]> = [];
  const hit = (re: RegExp, f: (mm: RegExpMatchArray) => void) => {
    for (const mm of t.matchAll(new RegExp(re.source, "g"))) {
      const i = mm.index ?? 0, e = i + mm[0].length;
      if (taken.some(([s, x]) => i < x && e > s)) continue;
      taken.push([i, e]); f(mm);
    }
  };
  // 長い・具体の言い方から先に
  hit(/(\d{1,2})月(\d{1,2})日/, (mm) => { const mo = Number(mm[1]), d = Number(mm[2]); const yy = mo < m - 1 ? y + 1 : y; const ms = jstMidnight(yy, mo, d); add(mm[0], ms, ms); });
  hit(/(\d{1,2})月(?:の)?(末|上旬|中旬|下旬|頭|初め|中|いっぱい)/, (mm) => {
    const mo = Number(mm[1]); const yy = mo < m - 1 ? y + 1 : y; const ld = lastDay(yy, mo);
    const r: Record<string, [number, number]> = { 末: [ld - 4, ld], 上旬: [1, 10], 頭: [1, 5], 初め: [1, 5], 中旬: [11, 20], 下旬: [21, ld], 中: [1, ld], いっぱい: [1, ld] };
    const [a, b] = r[mm[2]]; add(mm[0], jstMidnight(yy, mo, a), jstMidnight(yy, mo, b));
  });
  hit(/再来週/, () => { const mon = mondayOf(today) + 14 * DAY; add("再来週", mon, mon + 6 * DAY); });
  hit(/来週(?:末)?/, (mm) => { const mon = mondayOf(today) + 7 * DAY; add(mm[0], mm[0].endsWith("末") ? mon + 5 * DAY : mon, mon + 6 * DAY); });
  hit(/今週(?:末)?/, (mm) => { const mon = mondayOf(today); add(mm[0], mm[0].endsWith("末") ? mon + 5 * DAY : today, mon + 6 * DAY); });
  hit(/週末|土日/, (mm) => { const sat = mondayOf(today) + 5 * DAY; const s = w === 0 ? today : sat; add(mm[0], s, w === 0 ? today : sat + DAY); });
  hit(/来月(?:末|頭|中旬|上旬|下旬)?/, (mm) => {
    const mo = m === 12 ? 1 : m + 1, yy = m === 12 ? y + 1 : y, ld = lastDay(yy, mo); const tail = mm[0].slice(2);
    const r: Record<string, [number, number]> = { "": [1, ld], 末: [ld - 4, ld], 頭: [1, 5], 上旬: [1, 10], 中旬: [11, 20], 下旬: [21, ld] };
    const [a, b] = r[tail] ?? [1, ld]; add(mm[0], jstMidnight(yy, mo, a), jstMidnight(yy, mo, b));
  });
  hit(/今月(?:末|中)?|月末/, (mm) => { const ld = lastDay(y, m); add(mm[0], mm[0] === "今月中" ? today : jstMidnight(y, m, Math.max(ld - 4, 1)), jstMidnight(y, m, ld)); });
  hit(/年内/, () => add("年内", today, jstMidnight(y, 12, 31)));
  hit(/年明け/, () => add("年明け", jstMidnight(y + 1, 1, 1), jstMidnight(y + 1, 1, 15)));
  hit(/明々後日|明明後日|しあさって/, (mm) => add(mm[0], today + 3 * DAY, today + 3 * DAY));
  hit(/明後日|あさって/, (mm) => add(mm[0], today + 2 * DAY, today + 2 * DAY));
  hit(/明日|あした|明朝/, (mm) => add(mm[0], today + DAY, today + DAY));
  hit(/一昨日|おととい/, (mm) => add(mm[0], today - 2 * DAY, today - 2 * DAY));
  hit(/昨日|きのう/, (mm) => add(mm[0], today - DAY, today - DAY));
  hit(/(?<![月\d])(\d{1,2})日(?![本間程後前])/, (mm) => { const d = Number(mm[1]); if (d < 1 || d > 31) return; const cur = ymdOf(today); const thisM = jstMidnight(cur.y, cur.m, Math.min(d, lastDay(cur.y, cur.m))); const ms = thisM >= today - 3 * DAY ? thisM : jstMidnight(cur.m === 12 ? cur.y + 1 : cur.y, cur.m === 12 ? 1 : cur.m + 1, d); add(mm[0], ms, ms); });
  hit(/給料日|ボーナス|給料が入/, (mm) => add(mm[0], null, null));
  return out;
}

export type CalendarRow = { title?: string | null; event_type?: string | null; start_at?: string | null; end_at?: string | null; all_day?: boolean | null; is_done?: boolean | null; notes?: string | null };
export type CalendarRead = { kind: "viewing" | "promise" | "hold"; atMs: number; hasTime: boolean; done: boolean; type: string; title: string };
/**
 * 2026-11-22 作業員L（台帳 #590・作業員N2 の見つけ）: 時刻のある内覧の予定のうち、候補の【時間確保】（viewing-hold・本番30日で23件・13会話）は
 *   まだ決まっていない候補なのに「内覧の予定」として帳面に出ていた。TIMELINE_VIEWING_HOLD=on（既定 off）の時だけ、
 *   viewing-confirmed.isConfirmedViewingEvent で決まっていない時刻つきの内覧の予定を kind "hold"（内覧の候補の時間確保）に分ける。off は今と同じ
 */
export const timelineViewingHoldOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOnGlobal("TIMELINE_VIEWING_HOLD", env);
/** 竹内さんの決まり（11/15）: 時刻がある予定は内覧の予定（event_type を問わない）・終日の予定は約束と連絡の予定 */
export function readCalendarEvents(rows: ReadonlyArray<CalendarRow>, env?: Env): CalendarRead[] {
  const holdOn = timelineViewingHoldOn(env);
  return rows.flatMap((r) => {
    const at = Date.parse(String(r.start_at ?? ""));
    if (!Number.isFinite(at)) return [];
    const hasTime = r.all_day === false;
    // 題の中のお客様の名前（〇〇さん）は材料に出さない（種類と時刻だけ）
    const title = String(r.title ?? "").replace(/\S{0,12}さん/g, "").replace(/\s+/g, " ").trim().slice(0, 30);
    const hold = holdOn && hasTime && (r.event_type == null || r.event_type === "viewing") && !isConfirmedViewingEvent(r);
    return [{ kind: hold ? "hold" : hasTime ? "viewing" : "promise", atMs: at, hasTime, done: r.is_done === true, type: String(r.event_type ?? "other"), title } as CalendarRead];
  }).sort((a, b) => a.atMs - b.atMs);
}

const TYPE_JA: Record<string, string> = { viewing: "内覧", property_send: "物件の送付", follow_up: "追いかけの連絡", estimate_sheet: "御見積書", application: "申込", phone: "電話", photo: "写真", other: "その他" };
const hm = (ms: number) => { const d = new Date(ms + JST_OFFSET_MS); return `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };

export type TimelineInput = { customerMsgs: ReadonlyArray<{ text: string | null; atMs: number }>; calendar: ReadonlyArray<CalendarRow>; nowMs: number; env?: Env };
export type TimelineRecord = { words: Array<TimeWord & { saidAtMs: number }>; viewings: CalendarRead[]; promises: CalendarRead[]; holds?: CalendarRead[] };
export function buildTimeline(i: TimelineInput): TimelineRecord {
  // 2026-11-15 試験 q092 で直した: 「ここは最短11月中旬でしょうか？」は物件の入居日を聞いている問い＝お客様の予定ではない。
  //   問いの文（？・か で終わる）の日付は帳面に入れない（お客様が自分の予定として言った文だけ）
  const statements = (t: string | null) => String(t ?? "").split(/(?<=[。！!？?\n])/).filter((s) => s.trim() && !/[？?]\s*$|(?:でしょうか|ですか|ますか|か)\s*[。]?\s*$/.test(s.trim())).join("");
  const words = i.customerMsgs.flatMap((m) => resolveTimeWords(statements(m.text), m.atMs).map((w) => ({ ...w, saidAtMs: m.atMs })));
  const cal = readCalendarEvents(i.calendar, i.env);
  const holds = cal.filter((c) => c.kind === "hold");
  return { words: words.slice(-8), viewings: cal.filter((c) => c.kind === "viewing"), promises: cal.filter((c) => c.kind === "promise"), ...(holds.length ? { holds } : {}) };
}
// ─── 2026-11-23 作業員L（台帳 #649・#583 の照らしで見つけた・82c4d3e8）───
//   帳面の約束はカレンダーの終日の予定だけから作る。カレンダーは同じ見出しの【必ず】の行が開いている間は新しい約束の行を作らない
//   （promise-calendar.planPromiseInsert＝同じ約束をまとめる）ので、前の約束の行が後で閉じると、言い直した新しい約束の行がどこにも無い。
//   14日（11/23）: 開いている約束のある帳面 23 のうち 7 で帳面の約束が行動台帳（sent_facts の開いている約束・situation_now.promises_open）より少ない（同じ種類の2件目が落ちる）。
//   → TIMELINE_PROMISES_FROM_FACTS=on（既定 off・帳面はブレインと書き手の材料なので on は試験の後）の時だけ、行動台帳の開いている約束のうち
//     カレンダーに同じ種類・同じ時刻（前後10分）の行が無い物を、帳面の約束に足す（終日・済みの印なし・題は「行動台帳の約束」）
export const timelinePromisesFromFactsOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => (env.TIMELINE_PROMISES_FROM_FACTS ?? "").trim().toLowerCase() === "on";
export type FactLikeRow = { kind: string; status: string; sent_at: string; detail?: { closed_by?: unknown } | null };
/** 行動台帳の開いている約束（situation-now.promises_open と同じ線: 約束の行で closed_by が無く、後に同じ種類の済みが無い物） */
export function openFactPromises(facts: ReadonlyArray<FactLikeRow>): Array<{ kind: string; atMs: number }> {
  const doneOf = (k: string) => Object.entries(PROMISE_OF_DONE).find(([, p]) => p === k)?.[0];
  return facts.filter((f) => f.status === "promised" && doneOf(f.kind) && !f.detail?.closed_by)
    .filter((f) => !facts.some((d) => d.status === "done" && d.kind === doneOf(f.kind) && d.sent_at > f.sent_at))
    .map((f) => ({ kind: f.kind, atMs: Date.parse(f.sent_at) })).filter((x) => Number.isFinite(x.atMs));
}
/** 約束の種類 → カレンダーの event_type（promise-calendar の行の種類） */
const FACT_EVENT_TYPE: Record<string, string> = { pickup_declared: "property_send", confirmation_promised: "follow_up", estimate_declared: "estimate_sheet" };
export const FACT_MATCH_MS = 10 * 60_000;
/** 帳面の約束に、カレンダーに無い行動台帳の開いている約束を足した写し（足す物が無ければ同じ物） */
export function addFactPromises(rec: TimelineRecord, open: ReadonlyArray<{ kind: string; atMs: number }>): TimelineRecord {
  const add: CalendarRead[] = [];
  for (const p of open) {
    const type = FACT_EVENT_TYPE[p.kind] ?? "other";
    // この約束の行がカレンダーにある（同じ種類・同じ時刻・済みでも）か、同じ種類の開いている行がある（期日の日に置いた行・まとめた行）なら足さない
    //   （14日の試し: 期日の日に置いた行を時刻で結べず、開いている行があるのに足して帳面が台帳より多くなった 4会話）
    if (rec.promises.some((c) => c.type === type && (Math.abs(c.atMs - p.atMs) <= FACT_MATCH_MS || !c.done))) continue;
    if (add.some((c) => c.type === type && Math.abs(c.atMs - p.atMs) <= FACT_MATCH_MS)) continue;
    add.push({ kind: "promise", atMs: p.atMs, hasTime: false, done: false, type, title: "行動台帳の約束" });
  }
  return add.length ? { ...rec, promises: [...rec.promises, ...add].sort((a, b) => a.atMs - b.atMs) } : rec;
}
/** 材料の塊（事実だけ・空なら空文字） */
export function timelineBlock(rec: TimelineRecord, nowMs: number): string {
  const lines: string[] = [];
  if (rec.words.length) {
    lines.push("・お客様の時の言葉（言った日を基準に直した日付）:");
    for (const w of rec.words) lines.push(`  -「${w.word}」（${mdLabel(w.saidAtMs)}に言った）→ ${w.label}`);
  }
  const vFuture = rec.viewings.filter((v) => v.atMs >= jstDayStartMs(nowMs) && !v.done), vPast = rec.viewings.filter((v) => !vFuture.includes(v)).slice(-3);
  if (vFuture.length || vPast.length) {
    lines.push("・内覧の予定（カレンダーの時刻がある予定）:");
    for (const v of vFuture) lines.push(`  - ${mdLabel(v.atMs)} ${hm(v.atMs)}（これから・${TYPE_JA[v.type] ?? v.type}${v.title ? `・${v.title}` : ""}）`);
    for (const v of vPast) lines.push(`  - ${mdLabel(v.atMs)} ${hm(v.atMs)}（${v.done ? "済み" : "過ぎた・済みの印なし"}・${TYPE_JA[v.type] ?? v.type}）`);
  }
  const hFuture = (rec.holds ?? []).filter((h) => h.atMs >= jstDayStartMs(nowMs) && !h.done);
  if (hFuture.length) {
    lines.push("・内覧の候補の時間確保（候補日時を送って枠を押さえただけ・まだ決まっていない）:");
    for (const h of hFuture) lines.push(`  - ${mdLabel(h.atMs)} ${hm(h.atMs)}（候補）`);
  }
  const pOpen = rec.promises.filter((p) => !p.done).slice(-5);
  if (pOpen.length) {
    lines.push("・約束と連絡の予定（カレンダーの終日の予定・済みの印なし）:");
    for (const p of pOpen) lines.push(`  - ${mdLabel(p.atMs)}（${TYPE_JA[p.type] ?? p.type}${p.title ? `・${p.title}` : ""}${p.atMs < jstDayStartMs(nowMs) ? "・日が過ぎている" : ""}）`);
  }
  return lines.length ? `\n\n【時系列の帳面（日本時間・決まった計算）】\n${lines.join("\n")}` : "";
}
