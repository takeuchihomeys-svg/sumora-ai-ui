// app/lib/condition-answer-read.ts — 見出しの無い「条件の答え」（行ごとに値だけ）を読む（純関数・LLM/DB なし）
//   2026-12-10 作業員F（竹内さん 12/10 01:26 のスクショ・統括役の頼み 1「条件の行が作られない穴」）:
//     effba46a 12/09 16:20Z の最初の通「すぐにでも／4〜8／ワンケー／特に／桜川 大国 南船場 島之内 本町／5／20安ければ安いほど助かる／トイレ風呂別 2階以上」は、
//     line-webhook-text の isFormatMessage の語の表（家賃・間取り・1K・初期費用・バストイレ別…）に1つも当たらず（ワンケー・トイレ風呂別・N階以上・数字だけの行）、
//     property_customers の行が作られなかった＝拡張に条件が1つも渡らなかった。ブレインと返信は本文から読めていた。
//   ここは webhook の外（customer-from-answer.ts・generate-draft-bg-async の入口）で、会話にお客様の行が無い時だけ使う。
//   読み方: 行ごとに種類を決める（入居時期・家賃・間取り・エリア・徒歩・初期費用・その他・空の答え）。
//     数字だけの行は、うちのフォーマット（①入居時期 ②家賃 ③間取り ④築年数 ⑤エリア ⑥徒歩 ⑦初期費用 ⑧その他）の並びで家賃→徒歩→初期費用に当てる。
//   作る形（誤って作らない）: 行が4〜12・間取りの行・家賃の行・エリアの行がそろう。画像の文字起こし・物件の画面・番号付きの書式（①・1.・2:）は外す
//     （番号付きは webhook の isFormatMessage が拾う形。90日の監査で当たった 26通のうち、物件の画面の文字起こし 8通・番号付き 10通がここで外れる）。
//   推測で埋めない: 読めた欄だけ返す。

import { stagedOnGlobal } from "./staged-global";
import { readAreaFromTo } from "./area-range-from-to";

/**
 * 2026-12-12 作業員S（竹内さん 12/12 15:37・実物 b375bb14「入居時期　急ぎ／…／梅田から堀江ぐらいまでならどこでも」→ エリア「入居時期・急ぎ」）:
 *   ラベルの無い1行1項目の文で、行の種類を中身で決める所が「入居時期」の見出しの語を見ず（MOVE_RE に「急ぎ」も無い）、地域の行と読んでいた。
 *   2つ目の地域の行（本当のエリア）は other_requests に回った。スイッチ AREA_RANGE_FROM_TO（既定 off）の中で:
 *   ①行の頭の見出しの語（入居時期・家賃・間取り・エリア…）で種類を先に決める ②「急ぎ・至急・最短」も入居時期の語
 *   ③別の欄の語（入居・家賃・間取り・初期費用・築・徒歩）が入った行はエリアにしない（関所）
 *   ④「AからBまで」「A〜B」の範囲の行はエリア（行のまま渡し、書く口の desired-area-stations が駅に直す）。範囲の行は前の地域の行より先
 */
const areaRangeOn = () => stagedOnGlobal("AREA_RANGE_FROM_TO");
const LABEL_MOVE_RE = /^(?:ご?入居(?:の)?(?:時期|日|希望日|予定日?|希望)|引っ?越し?(?:の)?(?:時期|予定)|時期)\s*[:：は]?\s*/;
const LABEL_AREA_RE = /^(?:ご?希望(?:の)?)?(?:エリア|地域|場所|最寄り?駅?)\s*[:：は]?\s*/;
const MOVE_MORE_RE = /急ぎ|急いで|至急|最短|即/;
/** エリアに入れてはいけない別の欄の語（関所） */
export const NOT_AREA_WORD_RE = /入居|家賃|賃料|間取り|初期費用|敷金|礼金|築|徒歩|時期|急ぎ|至急|最短|[0-9]+\s*(?:万|分|㎡|帖|畳)/;

export type ConditionAnswer = {
  move_in_time?: string;
  rent_min?: number;
  rent_max?: number;
  floor_plan?: string;
  desired_area?: string;
  walk_minutes?: number;
  initial_cost_limit?: number;
  floor_min?: number;
  other_requests?: string;
};

const nz = (s: string) => s.normalize("NFKC").replace(/[ \t　]+/g, " ").trim();

const FP_TOKEN_RE = /(?:^|[^0-9A-Za-z])([1-4])\s*(SLDK|LDK|DK|K|R)(?![A-Za-z])|ワンルーム|ワンケー|ワンケイ|ワンディーケー|ワンエルディーケー|ツーエルディーケー/i;
const FP_WORDS: Record<string, string> = { ワンルーム: "1R", ワンケー: "1K", ワンケイ: "1K", ワンディーケー: "1DK", ワンエルディーケー: "1LDK", ツーエルディーケー: "2LDK" };
const MOVE_RE = /すぐ|即入居|今月|来月|再来月|[0-9]{1,2}\s*月|上旬|中旬|下旬|年内|今年中|年明け|未定|いつでも|なるべく早|早めに|早急|ヶ月後|か月後/;
const RANGE_RE = /([0-9]+(?:\.[0-9]+)?)\s*(?:万円?)?\s*[〜~\-ー－]\s*([0-9]+(?:\.[0-9]+)?)\s*(?:万円?)?/;
const MAN_RE = /([0-9]+(?:\.[0-9]+)?)\s*万/;
const LEAD_NUM_RE = /^([0-9]+(?:\.[0-9]+)?)/;
const OTHER_RE = /別|以上|オートロック|ペット|独立|宅配|駐車|駐輪|バイク|角部屋|南向き|築|新築|新し|綺麗|きれい|広い|浴室乾燥|ウォシュレット|エアコン|インターネット|ネット無料|IH|ガス|洗濯機|室内|楽器|二人|2人|1人|一人|カウンター|追い焚き|追焚|日当たり|女性|防犯|保証人|同棲|夜職|抑え|安い|安く|安ければ|助かる|㎡|m2|平米/;
const BLANK_RE = /^(?:特に)?(?:無し|なし|ない|特になし|指定なし|こだわらない|こだわりなし|問わない|問いません|気にしない|どこでも|未定)$/;
const FLOOR_MIN_RE = /([0-9]+)\s*階以上/;
// 物件の画面・画像の文字起こし・番号付きの書式・URL
const NOT_ANSWER_RE = /https?:\/\/|\[画像\]|】|⇒|物件名|所在地|号室|交通[:：]|問い合わせ|物件情報|管理費\s*[0-9]|築年月|#|ご条件|[①②③④⑤⑥⑦⑧⑨]/;
const NUMBERED_LINE_RE = /^[0-9]\s*[.:：、)）]/;
const AREA_LEAD_RE = /^(?:特に|主に|できれば|出来れば|希望は)\s*/;

type Kind = "blank" | "fp" | "move" | "rent" | "walk" | "cost" | "num" | "area" | "other";
function kindOf(l: string): Kind {
  if (areaRangeOn()) {
    if (LABEL_MOVE_RE.test(l) && l.replace(LABEL_MOVE_RE, "").trim()) return "move";
    if (MOVE_MORE_RE.test(l) && l.length <= 12 && !/万|㎡|分|年以内|年未満/.test(l)) return "move";
    if (readAreaFromTo(l)) return "area";
  }
  if (BLANK_RE.test(l.replace(/[。!！]+$/, ""))) return "blank";
  if (FP_TOKEN_RE.test(l) && l.length <= 24 && !/万/.test(l)) return "fp";
  if (/初期費用/.test(l)) return "cost";
  if (/徒歩|駅から|駅まで|歩いて/.test(l) && /[0-9]+\s*分/.test(l)) return "walk";
  if (MOVE_RE.test(l) && !/万|㎡|分|年以内|年未満/.test(l)) return "move";
  if (/家賃|管理費/.test(l)) return MAN_RE.test(l) ? "rent" : "other"; // 「管理費は5~6千円以内」を家賃の幅と読まない（実物 cccbe1f8）
  if (/年\s*(?:以内|未満|以下)|築/.test(l)) return "other"; // 築年数の答え（「7年以内」を初期費用と読まない・実物 f4ecb148）
  if (/^[0-9]/.test(l) && !OTHER_RE.test(l.replace(LEAD_NUM_RE, "").replace(/万円?|分|以内|まで|以下|くらい|位|程度|前後|[〜~\-ー－.0-9\s]/g, "").slice(0, 2)) ) return "num";
  if (OTHER_RE.test(l) || /[0-9]|円|です|ます|希望/.test(l) || l.length > 40) return "other";
  return "area";
}

/** 見出しの無い条件の答えなら読めた欄を返す。条件の答えに見えない時は null */
export function readConditionAnswer(text: string | null | undefined): ConditionAnswer | null {
  const t = String(text ?? "");
  if (!t.trim() || NOT_ANSWER_RE.test(t)) return null;
  const lines = t.split(/\r?\n/).map(nz).filter(Boolean);
  if (lines.length < 4 || lines.length > 12) return null;
  if (lines.filter((l) => NUMBERED_LINE_RE.test(l)).length >= 2) return null;
  const out: ConditionAnswer = {};
  const other: string[] = [];
  let sawFp = false;
  let costFromNum = false;
  let rangeArea = false;
  const rentFrom = (l: string): boolean => {
    const r = l.match(RANGE_RE);
    if (r && Number(r[2]) > Number(r[1]) && Number(r[2]) <= 50) { out.rent_min = Number(r[1]); out.rent_max = Number(r[2]); return true; }
    const m = l.match(MAN_RE) ?? l.match(LEAD_NUM_RE);
    const v = m ? Number(m[1]) : NaN;
    if (Number.isFinite(v) && v >= 2 && v <= 50) { out.rent_max = v; return true; }
    return false;
  };
  for (const l of lines) {
    const k = kindOf(l);
    if (k === "blank") continue;
    if (k === "fp") {
      const m = l.match(FP_TOKEN_RE)!;
      out.floor_plan = m[1] ? l.replace(/希望|ぐらい|くらい|程度/g, "").trim().slice(0, 20).replace(/([1-4])\s*(sldk|ldk|dk|k|r)(?![a-z])/gi, (_, n: string, s: string) => `${n}${s.toUpperCase()}`) : FP_WORDS[m[0]] ?? l;
      sawFp = true;
    } else if (k === "move") {
      const mv = areaRangeOn() ? (l.replace(LABEL_MOVE_RE, "").trim() || l) : l;
      if (!out.move_in_time) out.move_in_time = mv.slice(0, 20); else other.push(l);
    } else if (k === "rent") {
      if (out.rent_max != null || !rentFrom(l)) other.push(l);
    } else if (k === "walk") {
      const m = l.match(/([0-9]+)\s*分/);
      if (out.walk_minutes == null && m && Number(m[1]) <= 30) out.walk_minutes = Number(m[1]); else other.push(l);
    } else if (k === "cost") {
      const m = l.match(MAN_RE);
      if ((out.initial_cost_limit == null || costFromNum) && m && Number(m[1]) >= 5 && Number(m[1]) <= 200) { out.initial_cost_limit = Number(m[1]); costFromNum = false; }
      other.push(l);
    } else if (k === "num") {
      const m = l.match(LEAD_NUM_RE)!;
      const v = Number(m[1]);
      const tail = l.slice(m[0].length).replace(/^\s*(?:万円?|分)?\s*(?:以内|位内|まで|以下|くらい|ぐらい|位|程度|前後)?\s*/, "").trim();
      if (out.rent_max == null && !sawFp) { if (!rentFrom(l)) other.push(l); else if (tail && !RANGE_RE.test(l)) other.push(tail); }
      else if (out.walk_minutes == null && out.initial_cost_limit == null && /^[0-9]+\s*分?\s*(?:以内)?$/.test(l) && v >= 1 && v <= 30) out.walk_minutes = v;
      else if (out.initial_cost_limit == null && v >= 5 && v <= 200 && !/分/.test(l)) { out.initial_cost_limit = v; costFromNum = true; if (tail) other.push(tail); }
      else other.push(l);
    } else if (k === "area" && areaRangeOn() && (readAreaFromTo(l) || NOT_AREA_WORD_RE.test(l.replace(LABEL_AREA_RE, "")))) {
      // 範囲の行は行のまま（書く口が駅に直す・前の地域の行があれば範囲を先に・前の物は other へ）／別の欄の語の行はエリアにしない
      const body = l.replace(LABEL_AREA_RE, "").trim();
      if (!readAreaFromTo(body)) { other.push(l); }
      else { if (out.desired_area && !rangeArea) other.push(out.desired_area); if (!rangeArea) { out.desired_area = body.slice(0, 80); rangeArea = true; } else other.push(l); }
    } else if (k === "area") {
      const a = l.replace(AREA_LEAD_RE, "").replace(/(?:周辺|付近|辺り|あたり|らへん|ら辺)$/, "").split(/[\s、,・/／]+/).filter(Boolean);
      if (!a.length) continue; // 「特に」だけの行（実物 effba46a は「特に」の次の行がエリア）
      if (!out.desired_area) out.desired_area = a.join("・").slice(0, 80); else other.push(l);
    } else {
      other.push(l);
    }
    const fm = l.match(FLOOR_MIN_RE);
    if (fm && out.floor_min == null) out.floor_min = Number(fm[1]);
  }
  if (!out.floor_plan || out.rent_max == null || !out.desired_area) return null;
  if (other.length) out.other_requests = other.join("・").slice(0, 200);
  return out;
}

/** property_customers に入れる形（家賃・初期費用は円・floor_min は2〜50の時だけ） */
export function conditionAnswerFields(a: ConditionAnswer): Record<string, unknown> {
  const yen = (v: number | undefined) => (v == null ? undefined : v <= 300 ? Math.round(v * 10000) : v);
  const out: Record<string, unknown> = {
    move_in_time: a.move_in_time, floor_plan: a.floor_plan, desired_area: a.desired_area,
    rent_min: yen(a.rent_min), rent_max: yen(a.rent_max), initial_cost_limit: yen(a.initial_cost_limit),
    walk_minutes: a.walk_minutes, floor_min: a.floor_min != null && a.floor_min >= 2 && a.floor_min <= 50 ? a.floor_min : undefined, other_requests: a.other_requests,
  };
  for (const k of Object.keys(out)) if (out[k] == null || out[k] === "") delete out[k];
  return out;
}
