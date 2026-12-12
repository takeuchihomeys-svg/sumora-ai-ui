// app/lib/viewing-ack-date-close.ts — 内覧が決まった後の了承だけの番の締めに日付を入れる（純関数・DB/LLM なし）
// 2026-12-13 作業員W1（統括役の頼み・②c 4件・竹内さんの決め b9c483c5「内覧日程が決まった後は冒頭挨拶＋『本日／明日何卒よろしくお願い致します！！』のみ」）
//   ブレインには日付が届いていた（36bb96d9 12/03 の材料「これからの内覧の予定: 12/5 13:00」）。日付を消していたのは入口の2か所:
//     ① 本質（turn-contract）の返事の要らない番の形 closeOnlyShape が「はい😊！！⏎何卒よろしくお願い致します！！」に固定・さらに「日付を言い直さない」
//     ② 場面の札（tpoNoteForLLM）の「感謝返し・はい😊！！一択」が、決まった内覧の了承より先に決まる
//   直し: 決まった内覧がこれからの時だけ、締めを viewingAckLine（done-state・正本）の形にする。出口で書き換えない。
//   分かれ道（締めの場合分け・順に行う手ではない）:
//     今日（始まりから60分以内）→「本日何卒よろしくお願い致します！！」／明日→「明日何卒…」／それより先→「12/5は何卒…」
//     過ぎた後（当日60分過ぎ＝resolveViewingScheduled が外す・前日以前＝台帳が null・内覧後のお礼済み＝台帳が null）・日付が読めない（unknown）→ null＝今の締めのまま
//     待ち合わせをまだ送っていない（customer_accepted だけ）→ null（竹内さん 9/30: 待ち合わせを送るまでは内覧へのよろしくを言わない）
//   スイッチ: VIEWING_ACK_DATE_CLOSE（既定 off・段階の口）
// テスト: app/lib/__tests__/viewing-ack-date-close.test.ts
import { viewingAckLine, isWholeShortAck, type ViewingScheduled } from "./done-state";
import type { LedgerFacts } from "./action-ledger";

type Env = Record<string, string | undefined>;

export function viewingAckDateCloseOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Env, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("VIEWING_ACK_DATE_CLOSE", env, { kind: "off" }) : (env.VIEWING_ACK_DATE_CLOSE ?? "").trim().toLowerCase() === "on";
}

/** 締めの1行（日付つき）か null（今の締めのまま）。スイッチは見ない（呼ぶ側で見る） */
export function viewingAckDateCloseOf(i: {
  appointment: LedgerFacts["viewingAppointment"];
  scheduled: Pick<ViewingScheduled, "scheduled" | "source">;
  customerText: string | null | undefined;
}): string | null {
  const a = i.appointment;
  if (!a || !i.scheduled.scheduled || i.scheduled.source !== "meeting_place") return null;
  if (!isWholeShortAck(i.customerText)) return null;
  if (a.day === "unknown" || (a.day === "later" && !a.dateMD)) return null;
  return viewingAckLine(a);
}

/** 本質の「返事の要らない番」の形は ack-form-takeuchi.closeOnlyShape(env, close)（turn-contract から done-state を読まないためそちらに置く） */
/** 場面の札（tpoNoteForLLM）。感謝返しより先に置く */
export function viewingAckTpoLabel(close: string): string {
  return `内覧が決まった後の了承（開口語「はい😊！！」→締め「${close}」の2行だけ。詳細・別物件・大きな営業の締めは書かない・竹内さんの決め b9c483c5）`;
}
