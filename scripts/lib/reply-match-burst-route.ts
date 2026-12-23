// scripts/lib/reply-match-burst-route.ts — 返信の一致の物差しで、竹内さん（スタッフ）の道を「番の返事のまとまり（burst）」で決める（純関数・DB/LLM なし）
//
// 2026-12-23 作業員W1（統括役の頼み・竹内さんの決め 9e0ef8e5「詰まりはまず埋める」・KB a42e7458 の外れの表の物差し）:
//   本番の外れ 12/02〜19 の「AIX の番を返信にした」20番を両側から読むと、11番は物差しの穴だった（scratchpad realmiss-1202-1219.json）:
//   classifyTurn は番の窓（次のお客様の発言まで・最大24時間）に AIX が1つでもあると、竹内さんの道を AIX にしていた。
//   見張り（line-watch-judge）は返事のまとまり（最初の送信から10分以内のつながり・最長30分）を burst の印で持っているのに、物差しは使っていなかった。
//   ① 道は burst の送信で決める（後の AIX＝翌日の内覧の挨拶・前の番の約束の見積書は番の道に入れない）実物 21697・22179
//   ② 番に人が返事をしておらず、最初の送信が内覧当日・内覧後の挨拶（greeting_viewing・到着の確かめ・内覧の場の申込の案内）だけの番は
//      「なし」＝分母から外す 実物 19903・20390・22086・22126（見張りの M4 after_viewing_greeting と同じ考え・こちらはお客様の文が無くても
//      人の側だけで決める: 挨拶の印がある窓・お客様の最後の発言から60分以上後・挨拶の文に確かめの結果の報告が無い）
//   ③ AI の下書きの約束（確認・ピックアップ・見積）を、窓の中の後の AIX が果たした番は一致（見張りの two_stage_fulfilled と同じ考え・
//      見張りは burst の AIX だけを見ていた）実物 19520・20643・21054・21342・25257
//   ④ AI の道が無い番（下書きもブレインの道も無い）は数えない 実物 24873
//   既定 off（段の表 REPLY_MATCH_BURST_ROUTE）。記録だけの物差し（ブレインの判断・文は変えない）。on にする時は古い数え方と新しい数え方を並べて竹内さんに見せる。
import { staffActsOf, APPLY_DOCS_RE, APPLY_FORM_RE } from "../../app/lib/customer-sim-shadow";
import { stagedOnGlobal } from "../../app/lib/staged-global";

export const replyMatchBurstRouteOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => stagedOnGlobal("REPLY_MATCH_BURST_ROUTE", env);

export type BurstRouteInput = {
  customer_turn_at: string;
  customer_last_at?: string | null;
  draft_last?: string | null;
  brain_reply_mode?: string | null;
  brain_action?: string | null;
  verdict_detail?: Record<string, unknown> | null;
  staff_texts?: unknown;
  staff_aix?: unknown;
};
export type BurstSkip = "greeting_only" | "no_ai_output";
export type BurstRoute = {
  /** 数えない理由（無ければ null） */
  skip: BurstSkip | null;
  /** 番の返事のまとまりで決めた竹内さん（スタッフ）の道 */
  staffRoute: "reply" | "aix" | null;
  /** AI の約束を窓の中の AIX が果たした（一致に数える） */
  twoStageFulfilled: boolean;
  /** 番の道に入れなかった後の AIX の種類 */
  laterIgnored: string[];
  why: string;
};

type Press = { type: string; at: string | null; burst: boolean | null };
type Txt = { text: string; at: string | null; burst: boolean | null };
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const boolOrNull = (v: unknown): boolean | null => (v === true ? true : v === false ? false : null);
function pressesOf(v: unknown): Press[] {
  return arr(v).map((x) => {
    if (typeof x === "string") return { type: x, at: null, burst: null };
    const o = (x ?? {}) as { aix_type?: unknown; at?: unknown; burst?: unknown };
    return { type: String(o.aix_type ?? ""), at: typeof o.at === "string" ? o.at : null, burst: boolOrNull(o.burst) };
  }).filter((p) => p.type);
}
function textsOf(v: unknown): Txt[] {
  return arr(v).map((x) => {
    if (typeof x === "string") return { text: x, at: null, burst: null };
    const o = (x ?? {}) as { text?: unknown; at?: unknown; burst?: unknown };
    return { text: String(o.text ?? ""), at: typeof o.at === "string" ? o.at : null, burst: boolOrNull(o.burst) };
  }).filter((t) => t.text.trim());
}
const ms = (s: string | null | undefined) => (s ? Date.parse(s) : NaN);

/** 内覧当日・内覧後の挨拶の書き出し（AIX【内覧の挨拶】の文・手で直した物も）と、内覧の場の到着の確かめ */
export const VIEWING_DAY_OPENER_RE =
  /本日[^。！!？?\n]{0,14}(?:より|から)[^。！!？?\n]{0,10}ご案内させて(?:頂|いただ)きます|本日は?(?:お忙しい(?:中|ところ))?お時間(?:を)?(?:頂|いただ)き(?:誠に)?(?:ありがとう|有難う)|到着(?:して)?(?:おり|い)ますでしょうか|お気をつけてお越しください|(?:現地|エントランス)[^。！!？?\n]{0,10}(?:到着|お待ちして)/;
/** 挨拶の文に書き足した確かめの結果・答え（これがあれば番の答え＝「なし」にしない）実物 22021 */
export const RESULT_REPORT_RE =
  /確認させて(?:頂|いただ)きました(?:が|ところ)|募集に出て(?:い|お)(?:ない|りません)|募集(?:中|して(?:おり|い))(?:です|となります|でございます|ます)|(?:お)?申し?込み?が入って|空いて(?:おり|い)ます|[0-9][0-9,]{3,}\s*円/;
const greetingLike = (t: string) => VIEWING_DAY_OPENER_RE.test(t.normalize("NFKC")) && !RESULT_REPORT_RE.test(t.normalize("NFKC"));
const applyDocsLike = (t: string) => APPLY_DOCS_RE.test(t.normalize("NFKC")) || APPLY_FORM_RE.test(t.normalize("NFKC"));
/** ②の線: お客様の最後の発言から最初の送信までの分（これより短い番は返事として数える） */
export const GREETING_ONLY_GAP_MIN = 60;

/**
 * 確認の約束の言い方のうち CHECK_PROMISE_RE（customer-sim-shadow）が拾わない形: 「募集状況を確認してご連絡いたします」（実物 25257）。
 *   見張りの draft_acts にも入っていなかった（estimate だけ）
 */
export const CHECK_THEN_CONTACT_RE =
  /(?:募集状況|空室|空き状況|空き|入居可能日|管理会社|オーナー)[^\n。！!？?]{0,20}確認(?:し|致し|いたし)(?:て|た上で)[^\n。！!？?]{0,12}(?:ご連絡|ご報告|お知らせ)(?:させて(?:頂|いただ)きます|致します|いたします|します)/;

/** AI の下書きの約束（見張りの draft_acts ＋下書きを読み直した物） */
export function draftPromisesOf(t: Pick<BurstRouteInput, "draft_last" | "verdict_detail">): Set<"check_promise" | "pickup_promise" | "estimate_promise"> {
  const out = new Set<"check_promise" | "pickup_promise" | "estimate_promise">();
  const keep = (a: string) => { if (a === "check_promise" || a === "pickup_promise" || a === "estimate_promise") out.add(a); };
  for (const a of arr((t.verdict_detail ?? {}).draft_acts)) keep(String(a));
  const draft = String(t.draft_last ?? "");
  if (draft.trim()) {
    for (const a of staffActsOf(draft)) keep(a);
    if (CHECK_THEN_CONTACT_RE.test(draft.normalize("NFKC"))) out.add("check_promise");
  }
  return out;
}
/** その AIX が約束を果たすか（見張りの two_stage_fulfilled と同じ組・物件確認した の族を含む） */
export function fulfilsPromise(aix: string, promises: ReadonlySet<string>): boolean {
  return (promises.has("pickup_promise") && /^property_(?:send|recommendation|search|pickup)$/.test(aix))
    || (promises.has("check_promise") && (aix === "property_check_result" || aix === "acknowledge_check"))
    || (promises.has("estimate_promise") && aix === "estimate_sheet");
}

/** 1つの番の竹内さん（スタッフ）の道を返事のまとまりで決める（純関数） */
export function burstRouteOf(t: BurstRouteInput): BurstRoute {
  const presses = pressesOf(t.staff_aix);
  const texts = textsOf(t.staff_texts);
  // 古い行（burst の印が無い）は今まで通り窓の全部をまとまりとみなす
  const hasFlags = [...presses, ...texts].some((x) => x.burst !== null);
  const inBurst = (x: { burst: boolean | null }) => (hasFlags ? x.burst === true : true);
  const bp = presses.filter(inBurst);
  const bt = texts.filter(inBurst);
  const laterIgnored = presses.filter((p) => !inBurst(p)).map((p) => p.type);
  const vd = (t.verdict_detail ?? {}) as Record<string, unknown>;
  const aiRoute: "reply" | "aix" = t.brain_reply_mode === "aix" || vd.path === "AIX" ? "aix" : "reply";
  const base = { laterIgnored, twoStageFulfilled: false };

  // ④ AI の道が無い（下書きもブレインの道も種類も無い）
  if (!String(t.draft_last ?? "").trim() && !t.brain_reply_mode && !String(t.brain_action ?? "").trim() && aiRoute === "reply") {
    return { ...base, skip: "no_ai_output", staffRoute: null, why: "AI の下書きもブレインの道も無い" };
  }

  // ② 内覧の挨拶だけ（番に人が返事をしていない）
  const firstSendMs = Math.min(...[...presses, ...texts].map((x) => ms(x.at)).filter(Number.isFinite));
  const custMs = ms(t.customer_last_at ?? t.customer_turn_at);
  const gapMin = Number.isFinite(firstSendMs) && Number.isFinite(custMs) ? (firstSendMs - custMs) / 60_000 : NaN;
  const viewingDayWindow = presses.some((p) => p.type === "greeting_viewing");
  const hasApplyPress = bp.some((p) => p.type === "application_push");
  const greetingOnly = hasFlags && (bp.length + bt.length) > 0
    && bp.every((p) => p.type === "greeting_viewing" || p.type === "application_push")
    && bt.every((x) => greetingLike(x.text) || (hasApplyPress && applyDocsLike(x.text)))
    && viewingDayWindow && Number.isFinite(gapMin) && gapMin >= GREETING_ONLY_GAP_MIN;
  if (greetingOnly) {
    return { ...base, skip: "greeting_only", staffRoute: null, why: `最初の送信が内覧の挨拶だけ（${Math.round(gapMin)}分後）` };
  }

  const staffRoute: "reply" | "aix" | null = bp.length ? "aix" : bt.length ? "reply" : texts.length ? "reply" : presses.length ? "aix" : null;
  // ③ AI の約束を窓の中の AIX が果たした。まとまりに AIX がある時はその AIX が果たした時だけ（まとまりで別の AIX を先に押した番＝実物 22160 は道が違う）、
  //   まとまりが手打ちだけの時は後の AIX が果たしてもよい（約束の手打ち→後で結果の AIX の二段）
  if (aiRoute === "reply" && presses.length) {
    const promises = draftPromisesOf(t);
    const pool = bp.length ? bp : presses;
    const hit = pool.find((p) => fulfilsPromise(p.type, promises));
    if (hit) return { ...base, skip: null, staffRoute, twoStageFulfilled: true, why: `AI の約束（${[...promises].join("・")}）を ${hit.type} が果たした${inBurst(hit) ? "" : "（まとまりの後）"}` };
  }
  return { ...base, skip: null, staffRoute, why: laterIgnored.length && staffRoute === "reply" ? `後の AIX（${laterIgnored.join("・")}）は番の道に入れない` : "" };
}
