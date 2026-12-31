// app/lib/viewing-range-pick.ts — 幅の候補日の中の時刻を選んだ番を、待ち合わせ場所のまま残すか（純関数・DB/LLM なし）
// 2026-12-12 作業員R1（#688 根本③・統括役の決め・VIEWING_MEETING_RANGE_PICK 既定 off）
//   brain-core の signal:viewing_flow_meeting_too_early は、ブレインが待ち合わせ場所を選んでも内覧の段階が none／wished／proposing なら内覧調整に戻す。
//   こちらが候補日を幅（「15日は13:00〜17:00でご案内可能です！！ご都合よろしいお時間…」）で出した後に、お客様が「13:00から可能でしょうか？」
//   「その時間帯でお願いいたします」と返した番を、段階の読みが日時が決まったと読めず（幅の1通は候補の打診の網に当たらない）戻していた。
//   60日の本番で3回動き、スタッフは待ち合わせ場所 2（fff5b6a3 11/12・36bb96d9 12/02）・AIX なし 1。ブレインは2回とも待ち合わせ場所で合っていた。
//   段階の読み（viewing-flow.ts）は画面・台帳・出口の関所が同じ値を見るので変えない。この戻しの網だけ、この形の番では当てない。
// テスト: app/lib/__tests__/viewing-range-pick.test.ts
// 2026-12-24 作業員W2（統括役「両方 AIX で種類が違う番」の残り20番・内覧調整→待ち合わせ場所 5番のうち網 meeting_too_early が3番・VIEWING_MEETING_AGREED_WIDE 既定 off）:
//   30日の本番でこの網が当たったのは4回（brain_decision_logs）で、スタッフの次の AIX は 待ち合わせ場所 3・内覧前の挨拶 1＝内覧調整は0。
//   幅の形（上）は 36bb96d9 12/02 の1回だけ。残りの2回は別の形で、日時が決まっているのに段階の読みが決まったと読めていない:
//   (1) こちらが時刻1つで打診（「17：00ごろからお部屋ご案内させていただきたいのですがいかがでしょうか」）→ お客様「その時間帯でお願いいたします」（36bb96d9 12/17）
//   (2) こちらが日時を書いた（「12/18日16:00よりお部屋ご案内可能ですので…」）→ お客様「お伺いしてもよいご住所をまた教えて下さい」（cc5c9d1e 12/12）
//   on の時は、この2つの形でもブレインの待ち合わせ場所を内覧調整に戻さない（網が待ち合わせ場所を作ることはない＝ブレインが選んだ時だけ効く）。
//   試験の問題 593問でこの2つの形に当たるのは q649（住所の問い・正解 待ち合わせ・言ってはいけない 内覧調整）と q713（守り・正解 待ち合わせ）の2問だけ＝外れ0。
//   off の時は今と1字も変わらない（brain-core の呼び出し keepMeetingOnRangePick はそのまま・ここに口を足しただけ）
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

/** 2026-12-24 作業員W2: 日時が決まった形の広げ（時刻1つの打診を受けた・日時を書いた後の住所の問い）。既定 off */
export function viewingMeetingAgreedWideOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("VIEWING_MEETING_AGREED_WIDE", env);
}
/** 最後のこちらの文と、その後のお客様の連投（古い順の会話・媒体と空は除く） */
function lastStaffAndCustomerTail(messagesOldestFirst: ReadonlyArray<Msg>): { staff: string; cust: string } | null {
  const xs = messagesOldestFirst.filter((m) => { const t = String(m.text ?? "").trim(); return t && !isMedia(t); });
  let i = xs.length - 1;
  const cust: string[] = [];
  while (i >= 0 && xs[i].sender === "customer") { cust.unshift(String(xs[i].text ?? "")); i--; }
  if (!cust.length || i < 0) return null;
  return { staff: String(xs[i].text ?? ""), cust: cust.join("\n") };
}
const VIEWING_WORD_RE = /ご案内|ご内覧|内見|内覧/;
const TIME_WORD_RE = /\d{1,2}\s*[:時]\s*\d{0,2}/g;
/** (1) こちらが内覧の時刻を1つだけ出し（幅でない）、お客様がその時刻・その時間帯で受けた（問い返し・別の日は除く） */
export function singleTimeAcceptAfterOffer(messagesOldestFirst: ReadonlyArray<Msg>): boolean {
  const x = lastStaffAndCustomerTail(messagesOldestFirst);
  if (!x) return false;
  const s = x.staff.normalize("NFKC");
  const times = s.match(TIME_WORD_RE) ?? [];
  return times.length === 1 && VIEWING_WORD_RE.test(s) && !/[〜~～]/.test(s) && isPickWithinOffer(x.cust) && !/[？?]/.test(x.cust.normalize("NFKC"));
}
/** (2) こちらが内覧の時刻を書いた後に、お客様が待ち合わせの場所・住所を尋ねた */
export function meetingAddressAskAfterTime(messagesOldestFirst: ReadonlyArray<Msg>): boolean {
  const x = lastStaffAndCustomerTail(messagesOldestFirst);
  if (!x) return false;
  const s = x.staff.normalize("NFKC");
  if (/現住所|住民票|申込|申し込み/.test(x.cust)) return false; // お申込みの情報（お客様の住所）は待ち合わせの問いではない
  return /(?:住所|場所|待ち合わせ|集合)[^。？?]{0,15}(?:教え|お願い|どこ|伺|知り)|どこに(?:行けば|伺えば|向かえば|集合)/.test(x.cust) && /\d{1,2}\s*[:時]/.test(s) && VIEWING_WORD_RE.test(s);
}

/** 内覧調整に戻す網（meeting_too_early）を当てないか＝スイッチ on かつ幅の中の時刻を選んだ番（＋VIEWING_MEETING_AGREED_WIDE on の時は上の2つの形も） */
export function keepMeetingOnRangePick(messagesOldestFirst: ReadonlyArray<Msg>, env?: Env): boolean {
  if (viewingMeetingRangePickOn(env) && rangePickAfterOffer(messagesOldestFirst)) return true;
  return viewingMeetingAgreedWideOn(env) && (singleTimeAcceptAfterOffer(messagesOldestFirst) || meetingAddressAskAfterTime(messagesOldestFirst));
}
