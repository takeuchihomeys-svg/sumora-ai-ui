// scripts/lib/decision-turn-hits.ts — 竹内さんの決め1行が本番の何番に当たるか（純関数・LLM なし・DB なし）
//
// 2026-12-24 作業員W1（#1600・統括役の頼み 12/24 17時台「軸の9行は、22時以降に、9行それぞれが30日で何番に当たるかを数えてください（費用0）。
//   その数の多い順に、明日の昼に統括役が予想付きでまとめて聞きます」・3696fe20 と 69491851 の食い違いは 69491851 を採る＝聞くのは残りの8行）。
//   元の全体探しは設計知見 74bae3ff（締め・次の一手の P1 決め 82行のうち、1つの答えで書いた決まりで軸＝段・役目・物件の状態で分かれる見込みの物）。
//   番は line_watch_turns の番（申込以降・試しの会話は外す）。1行ごとに「当たる番」の網（場面の印・お客様の文・前の番の AIX）を決め、
//   当たった番を軸の値で分けて数え、スタッフが実際にした事（全力・新着・内覧・押した AIX）も数える。網は目安（文の読みは決定論の語の網）。
//   本文は外に出さない（数と会話の頭8字だけ）
import { isThanksOnly, viewedAlready, notViewableYet } from "../../app/lib/hold-soft-next";
import { staffWindowOf, type WindowMsg } from "../../app/lib/line-watch-judge";

const N = (s: string | null | undefined) => String(s ?? "").normalize("NFKC");
const H = 3_600_000;

export type HitMsg = { sender: string; text: string | null; created_at: string; is_aix_generated?: boolean | null; image_url?: string | null; file_url?: string | null; quoted_message_id?: string | null; referenced_property_id?: string | null };
export type HitPress = { aix_type: string; at: string };
/** 1番の材料: cust＝番のお客様の発言（連投）・staff＝窓のスタッフの手打ち・aixTexts＝窓の AIX の文・presses＝窓で押した AIX・hist＝番より前の発言・prior＝前の番で押した AIX */
export type HitTurn = {
  conv: string; at: string; scene: string | null; writer: string | null;
  cust: HitMsg[]; staff: string[]; aixTexts: string[]; presses: string[];
  hist: HitMsg[]; prior: HitPress[];
};
export type HitAxis = "stage" | "role" | "property_state";
export type DecisionHit = { kb: string; title: string; axis: HitAxis; hits: (t: HitTurn) => boolean };

const custText = (t: HitTurn) => t.cust.map((m) => N(m.text)).join("\n");
const within = (t: HitTurn, iso: string, hours: number) => { const d = Date.parse(t.at) - Date.parse(iso); return d >= 0 && d <= hours * H; };
const PROP_AIX = new Set(["property_send", "property_recommendation"]);
/** 前の72時間に物件を送った（物件資料・物件ピックアップ） */
export const sentPropsRecently = (t: HitTurn, hours = 72) => t.prior.some((p) => PROP_AIX.has(p.aix_type) && within(t, p.at, hours));
const HOLD_RE = /迷っ|悩ん|悩み|決めきれ|決められ|検討(?:します|させ|中|して)|考え(?:ます|させ|中|て(?:み|から))|もう少し(?:考え|検討)/;
export const isHoldTurn = (t: HitTurn) => t.scene === "返信:検討中・一時保留" || HOLD_RE.test(custText(t));
const FAMILY_RE = /(?:家族|親|両親|母|父|妻|嫁|夫|主人|旦那|彼氏|彼女|パートナー|友人|友達|同居|婚約者|身内)[^。！!？?\n]{0,20}(?:相談|話し合|話して|聞いて|確認して)|(?:相談|話し合)[^。！!？?\n]{0,12}(?:家族|親|両親|妻|嫁|夫|主人|旦那|彼氏|彼女|パートナー|友人|友達)/;
const MOVE_IN_RE = /入居(?:可能|日|時期|頂|いただ|して頂|出来|でき|は)/;
const LIKE_RE = /気にな|興味(?:が|を)?(?:あ|持)|いいな|良いな|ここ(?:が|も|の)(?:気|いい|良)/;
const custSentDoc = (t: HitTurn) => t.cust.some((m) => !!(m.image_url || m.file_url || m.quoted_message_id || m.referenced_property_id));
/** 番の前の最後に押した AIX（72時間以内） */
const lastPrior = (t: HitTurn, hours = 72) => [...t.prior].filter((p) => within(t, p.at, hours)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0] ?? null;

/** 数える8行（KB 74bae3ff の9行から 3696fe20 を外した物・統括役 12/24） */
export const DECISION_HITS: ReadonlyArray<DecisionHit> = [
  { kb: "b66f9a9b", title: "送った部屋に触れないお礼だけ→新着＋全力・内覧の話なら内覧へ", axis: "stage", hits: (t) => sentPropsRecently(t) && isThanksOnly(custText(t)) },
  { kb: "a7a7ae4c", title: "物件を見せた後のお礼だけ・保留で刺さっていない→誘わず新着＋全力", axis: "stage", hits: (t) => sentPropsRecently(t) && (isThanksOnly(custText(t)) || isHoldTurn(t)) },
  { kb: "5bb9f76a", title: "家族・友人と相談→簡単に締め＋サポートの1文（内覧・申込の提案を足さない）", axis: "stage", hits: (t) => FAMILY_RE.test(custText(t)) },
  { kb: "006c7bb8", title: "条件を言い直した・足した番（最初の番でない）も全力サポートで締める", axis: "role", hits: (t) => t.scene === "返信:条件提示" && t.hist.some((m) => m.sender === "customer") },
  { kb: "6c20aec9", title: "決めきれないお客様の締め＝全部の文に全力サポートを入れない", axis: "role", hits: (t) => isHoldTurn(t) },
  { kb: "73fac451", title: "物件確認した で入居できる日を伝えた後は内覧へ", axis: "property_state", hits: (t) => {
    const p = lastPrior(t);
    if (!p || p.aix_type !== "property_check_result") return false;
    const pm = Date.parse(p.at);
    return t.hist.some((m) => m.sender !== "customer" && m.is_aix_generated && Math.abs(Date.parse(m.created_at) - pm) <= 10 * 60_000 && MOVE_IN_RE.test(N(m.text)));
  } },
  { kb: "34c4e0e6", title: "送った物件を送り返し＋気になってます→AIX【内覧日調整】", axis: "property_state", hits: (t) => custSentDoc(t) && LIKE_RE.test(custText(t)) && t.prior.some((p) => PROP_AIX.has(p.aix_type) && within(t, p.at, 14 * 24)) },
  { kb: "01684665", title: "物件資料の2通目は内覧の誘いを増やす", axis: "property_state", hits: (t) => t.presses.includes("property_send") },
];

/** 軸の値（目安）: 段＝申込の話・内覧済み・内覧の話・まだ／役目＝AIX・探す約束・聞いて終える・受けて閉じる／物件の状態＝まだ見られない・見られる */
export function axisValueOf(axis: HitAxis, t: HitTurn): string {
  if (axis === "stage") {
    const h = t.hist.slice(-80);
    if (t.prior.some((p) => p.aix_type === "application_push") || h.some((m) => m.sender !== "customer" && /お申込(?:み)?(?:頂|いただ|の(?:流れ|手続|書類|フォーム))|審査/.test(N(m.text)))) return "申込の話あり";
    if (viewedAlready(h.map((m) => ({ sender: m.sender, text: m.text })))) return "内覧済み";
    const recent = h.filter((m) => Date.parse(t.at) - Date.parse(m.created_at) <= 72 * H);
    if (t.prior.some((p) => /viewing|meeting_place/.test(p.aix_type) && within(t, p.at, 72)) || recent.some((m) => /内覧|ご案内/.test(N(m.text)))) return "内覧の話あり";
    return "まだ";
  }
  if (axis === "role") {
    const s = t.staff.map(N).join("\n");
    if (t.presses.length) return "AIX を送った";
    if (/お探し|探させ|ピックアップ|新着|お送り(?:させ|します|致し)/.test(s)) return "探す約束で終える";
    if (/[?？]|でしょうか|ますか/.test(s)) return "聞いて終える";
    return s.trim() ? "受けて閉じる" : "返事なし";
  }
  return notViewableYet([...t.hist, ...t.cust].map((m) => ({ sender: m.sender, text: m.text }))) ? "まだ見られない（退去予定など）" : "見られる";
}

/** スタッフが実際にした事（決めと比べる目安） */
export function practiceOf(t: HitTurn): { zenryoku: boolean; shinchaku: boolean; viewing: boolean; aix: string[] } {
  const hand = t.staff.map(N).join("\n"), all = `${hand}\n${t.aixTexts.map(N).join("\n")}`;
  return { zenryoku: /全力/.test(hand), shinchaku: /新着/.test(hand), viewing: /内覧|ご案内/.test(all), aix: t.presses };
}

export type DecisionCount = {
  kb: string; title: string; axis: HitAxis; n: number; nTakeuchi: number; byAxis: Record<string, number>; byAxisTakeuchi: Record<string, number>;
  practice: { zenryoku: number; shinchaku: number; viewing: number; aix: Record<string, number> }; convs: string[];
};
export function countDecisionHits(turns: ReadonlyArray<HitTurn>, rows: ReadonlyArray<DecisionHit> = DECISION_HITS): DecisionCount[] {
  return rows.map((r) => {
    const out: DecisionCount = { kb: r.kb, title: r.title, axis: r.axis, n: 0, nTakeuchi: 0, byAxis: {}, byAxisTakeuchi: {}, practice: { zenryoku: 0, shinchaku: 0, viewing: 0, aix: {} }, convs: [] };
    for (const t of turns) {
      if (!r.hits(t)) continue;
      const v = axisValueOf(r.axis, t), p = practiceOf(t);
      out.n++; out.byAxis[v] = (out.byAxis[v] ?? 0) + 1;
      if (t.writer === "takeuchi") { out.nTakeuchi++; out.byAxisTakeuchi[v] = (out.byAxisTakeuchi[v] ?? 0) + 1; }
      if (p.zenryoku) out.practice.zenryoku++;
      if (p.shinchaku) out.practice.shinchaku++;
      if (p.viewing) out.practice.viewing++;
      for (const a of p.aix) out.practice.aix[a] = (out.practice.aix[a] ?? 0) + 1;
      const c8 = t.conv.slice(0, 8);
      if (!out.convs.includes(c8) && out.convs.length < 12) out.convs.push(c8);
    }
    return out;
  }).sort((a, b) => b.n - a.n || b.nTakeuchi - a.nTakeuchi);
}

// ─── 番の材料を作る（line_watch_turns の行と会話の発言から・窓は見張りの staffWindowOf そのもの＝線がずれない） ───
export type WatchTurnRow = { conversation_id: string; customer_turn_at: string; scene_key: string | null; staff_aix: unknown; writer: string | null };
/** line_watch_turns.staff_aix（窓で押した AIX: [{aix_type, at, …}]）から種類と時刻だけ */
export const pressesOf = (x: unknown): HitPress[] => (Array.isArray(x) ? x : []).flatMap((p) => {
  const o = (p ?? {}) as { aix_type?: unknown; at?: unknown };
  return typeof o.aix_type === "string" && o.aix_type ? [{ aix_type: o.aix_type, at: typeof o.at === "string" ? o.at : "" }] : [];
});
/**
 * 番を作る。rows は数える期間より前の番も入れてよい（前の番の AIX＝prior に使う・番にはしない）。sinceMs より前の番は返さない。
 *   cust＝customer_turn_at から番の最後のお客様の発言まで（staffWindowOf の customerLastAt）・staff／aixTexts＝窓の手打ち／AIX の文・hist＝番より前の発言
 */
export function buildHitTurns(rows: ReadonlyArray<WatchTurnRow>, msgsByConv: ReadonlyMap<string, ReadonlyArray<HitMsg>>, sinceMs: number, nowMs = Date.now()): HitTurn[] {
  const ms = (s: string) => Date.parse(s);
  const byConv = new Map<string, WatchTurnRow[]>();
  const seen = new Set<string>();
  for (const r of rows) {
    const key = `${r.conversation_id}|${ms(r.customer_turn_at)}`;
    if (seen.has(key)) continue; // 同じ番が2行あっても1番
    seen.add(key);
    const l = byConv.get(r.conversation_id);
    if (l) l.push(r); else byConv.set(r.conversation_id, [r]);
  }
  const out: HitTurn[] = [];
  for (const [conv, list] of byConv) {
    const msgs = [...(msgsByConv.get(conv) ?? [])].sort((a, b) => ms(a.created_at) - ms(b.created_at));
    const wmsgs: WindowMsg[] = msgs.map((m) => ({ sender: m.sender, created_at: m.created_at, text: m.text, is_aix_generated: m.is_aix_generated ?? null }));
    const sorted = [...list].sort((a, b) => ms(a.customer_turn_at) - ms(b.customer_turn_at));
    for (let k = 0; k < sorted.length; k++) {
      const r = sorted[k], turnMs = ms(r.customer_turn_at);
      if (!(turnMs >= sinceMs)) continue;
      const w = staffWindowOf({ customerTurnAt: r.customer_turn_at, msgs: wmsgs, nowMs });
      const lastMs = ms(w.customerLastAt);
      out.push({
        conv, at: r.customer_turn_at, scene: r.scene_key, writer: r.writer,
        cust: msgs.filter((m) => m.sender === "customer" && ms(m.created_at) >= turnMs && ms(m.created_at) <= lastMs),
        staff: w.texts.map((x) => N(x.text)), aixTexts: (w.aixTexts ?? []).map((x) => N(x.text)),
        presses: pressesOf(r.staff_aix).map((p) => p.aix_type),
        hist: msgs.filter((m) => ms(m.created_at) < turnMs),
        prior: sorted.slice(0, k).flatMap((p) => pressesOf(p.staff_aix).map((x) => ({ aix_type: x.aix_type, at: x.at || p.customer_turn_at }))),
      });
    }
  }
  return out;
}
