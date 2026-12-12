// app/lib/viewing-range-pick.ts — 幅の候補日の中の時刻を選んだ番を、待ち合わせ場所のまま残すか（純関数・DB/LLM なし）
// 2026-12-12 作業員R1（#688 根本③・統括役の決め・VIEWING_MEETING_RANGE_PICK 既定 off）
//   brain-core の signal:viewing_flow_meeting_too_early は、ブレインが待ち合わせ場所を選んでも内覧の段階が none／wished／proposing なら内覧調整に戻す。
//   こちらが候補日を幅（「15日は13:00〜17:00でご案内可能です！！ご都合よろしいお時間…」）で出した後に、お客様が「13:00から可能でしょうか？」
//   「その時間帯でお願いいたします」と返した番を、段階の読みが日時が決まったと読めず（幅の1通は候補の打診の網に当たらない）戻していた。
//   60日の本番で3回動き、スタッフは待ち合わせ場所 2（fff5b6a3 11/12・36bb96d9 12/02）・AIX なし 1。ブレインは2回とも待ち合わせ場所で合っていた。
//   段階の読み（viewing-flow.ts）は画面・台帳・出口の関所が同じ値を見るので変えない。この戻しの網だけ、この形の番では当てない。
// テスト: app/lib/__tests__/viewing-range-pick.test.ts
import { stagedOnGlobal } from "./staged-global";
import { isRangeSlotOffer, isPickWithinOffer } from "./aix-catalog-boundary-notes";

type Env = Record<string, string | undefined>;
type Msg = { sender: string; text?: string | null };

export function viewingMeetingRangePickOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("VIEWING_MEETING_RANGE_PICK", env);
}

const isMedia = (t: string) => /^\s*\[(画像|動画|スタンプ|ファイル)\]/.test(t);

/** 最後のこちらの文が幅の候補日で、その後のお客様の連投がその中の時刻・その時間帯を選んだか（古い順の会話） */
export function rangePickAfterOffer(messagesOldestFirst: ReadonlyArray<Msg>): boolean {
  const xs = messagesOldestFirst.filter((m) => { const t = String(m.text ?? "").trim(); return t && !isMedia(t); });
  let i = xs.length - 1;
  const cust: string[] = [];
  while (i >= 0 && xs[i].sender === "customer") { cust.unshift(String(xs[i].text ?? "")); i--; }
  if (!cust.length || i < 0) return false;
  return isRangeSlotOffer(xs[i].text) && isPickWithinOffer(cust.join("\n"));
}

/** 内覧調整に戻す網（meeting_too_early）を当てないか＝スイッチ on かつ幅の中の時刻を選んだ番 */
export function keepMeetingOnRangePick(messagesOldestFirst: ReadonlyArray<Msg>, env?: Env): boolean {
  return viewingMeetingRangePickOn(env) && rangePickAfterOffer(messagesOldestFirst);
}
