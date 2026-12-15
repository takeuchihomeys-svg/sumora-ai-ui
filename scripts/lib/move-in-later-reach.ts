// scripts/lib/move-in-later-reach.ts — 分かれ道「入居時期が先」（分:move_in_later）の番で、竹内さんの決め（#737・9e1690b14）が地図の次の一手と合っているかを数える純関数
//
// 2026-12-16 作業員W3（統括役の頼み・台帳 #737「地図の土台の空き: 入居時期が先・次の一手 0/7」）:
//   決め: 入居まで約110日以内（日が分からない時も）は今から探す／〇月までには期限（日が分からない扱い）／良い物件があれば早めでも今から探す。
//   地図の次の一手（ROUTE_MOVE_IN_LATER_SPLIT が off の今）は「申込の時期を逆算して伝え、再開の時期を約束する」＝いつも「時期の約束」。
//   ここでは番ごとに ① off の地図の一手（いつも tell）② on の一手（route-move-in-later-split.moveInLaterNextOf）③ こちらの実際の一手 を並べ、どちらが実際に近いかを数える。
//   こちらの一手の読み（決定論・推測しない）:
//     search … 塊の最初の AIX が物件を送る・探す系／返信に「お探し・ピックアップ・お送り（させて|致）」
//     tell   … 返信に「〇月頃から・時期が近づきましたら・改めてご連絡」で、search の語が無い
//     other  … どちらでもない（数えるが一致の分母に入れない）
import { MOVE_IN_SEARCH_NOW_DAYS } from "../../app/lib/time-map";
import { moveInLaterNextOf, MOVE_IN_SEARCH_NOW_NEXT } from "../../app/lib/route-move-in-later-split";

export type StaffMove = "search" | "tell" | "other";
/** 探す・送る系の AIX（塊の最初の AIX がこれなら search） */
export const SEARCH_AIX: ReadonlySet<string> = new Set(["property_send", "property_recommendation", "condition_hearing"]);
const SEARCH_RE = /お探し|探して|探させて|ピックアップ|(?:お送り|送らせ)(?:させて|致|いた|します)/;
const TELL_RE = /(?:月|日)(?:頃|ごろ|くらい|ぐらい)?(?:から|に)(?:本格的に|改めて|お探し|ご連絡|ご紹介)|時期が近(?:づ|く)|近くなりましたら|改めてご連絡|その頃に(?:また)?ご連絡/;

export function staffMoveOf(firstAix: string | null, ourText: string): StaffMove {
  if (firstAix && SEARCH_AIX.has(firstAix)) return "search";
  const t = String(ourText ?? "").normalize("NFKC");
  if (TELL_RE.test(t) && !SEARCH_RE.test(t)) return "tell";
  if (SEARCH_RE.test(t)) return "search";
  return "other";
}

/** on の一手（決め）: search（今から探す）か tell（時期の約束） */
export function decidedMoveOf(daysUntilMoveIn: number | null, earlyOk: boolean): Exclude<StaffMove, "other"> {
  return moveInLaterNextOf(daysUntilMoveIn, earlyOk) === MOVE_IN_SEARCH_NOW_NEXT ? "search" : "tell";
}

export type ReachTurn = { conv8: string; days: number | null; earlyOk: boolean; staff: StaffMove; takeuchi: boolean };
export type ReachSummary = {
  n: number; nTakeuchi: number; other: number;
  offAgree: number; onAgree: number; judged: number;
  byBand: Record<"不明" | "≤110日" | ">110日", { n: number; search: number; tell: number; other: number }>;
  earlyOk: number; flips: number;
};

export function bandOf(days: number | null): "不明" | "≤110日" | ">110日" {
  return days == null ? "不明" : days <= MOVE_IN_SEARCH_NOW_DAYS ? "≤110日" : ">110日";
}

/** 番を数える（off の地図はいつも tell・on は決め） */
export function moveInLaterReachSummary(turns: ReadonlyArray<ReachTurn>): ReachSummary {
  const byBand: ReachSummary["byBand"] = { "不明": { n: 0, search: 0, tell: 0, other: 0 }, "≤110日": { n: 0, search: 0, tell: 0, other: 0 }, ">110日": { n: 0, search: 0, tell: 0, other: 0 } };
  let offAgree = 0, onAgree = 0, judged = 0, other = 0, early = 0, flips = 0;
  for (const t of turns) {
    const b = byBand[bandOf(t.days)]; b.n++; b[t.staff]++;
    if (t.earlyOk) early++;
    const on = decidedMoveOf(t.days, t.earlyOk);
    if (on !== "tell") flips++;
    if (t.staff === "other") { other++; continue; }
    judged++;
    if (t.staff === "tell") offAgree++;
    if (t.staff === on) onAgree++;
  }
  return { n: turns.length, nTakeuchi: turns.filter((t) => t.takeuchi).length, other, offAgree, onAgree, judged, byBand, earlyOk: early, flips };
}
