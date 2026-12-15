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
import { jstDayStartMs, jstParts } from "./jst-date";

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
  /** 2026-12-15 VIEWING_CLOSE_EXPIRE: 渡した時だけ、締めの効く時刻（viewingCloseValidUntilMs）を過ぎていたら null（内覧が始まった後に「本日何卒」を作らない） */
  expireAtMs?: number;
}): string | null {
  const a = i.appointment;
  if (!a || !i.scheduled.scheduled || i.scheduled.source !== "meeting_place") return null;
  if (!isWholeShortAck(i.customerText)) return null;
  if (a.day === "unknown" || (a.day === "later" && !a.dateMD)) return null;
  if (i.expireAtMs != null) { const until = viewingCloseValidUntilMs(a, i.expireAtMs); if (until != null && i.expireAtMs >= until) return null; }
  return viewingAckLine(a);
}

/**
 * 2026-12-15 作業員W1（統括役の頼み・VIEWING_CLOSE_EXPIRE・既定 off）: 日付の締めの下書きを後で送るとずれる（30日の当ての時刻の違い 7）を入口で防ぐ。
 *   ・前の日の「明日何卒」を翌日に送る 2 → STALE_DAY_DRAFT_CLEAR（日をまたいだ日の言い方の下書きを消して作り直す）と組で防げる（9時より前に送る分は防げない）
 *   ・当日の「本日何卒」を内覧が始まった後に送る 3（36bb96d9 11/20・11/21・a3cc571e 12/10）→ STALE は同じ日なので効かない。
 *     下書きを作った時に「この締めがいつまで正しいか」（valid_until）を ai_draft_check.viewing_close に持たせ、過ぎた下書きは消して作り直す（本文は書き換えない・作り直しはブレインが今の状況で）。
 *     作り直しの時は expireAtMs で始まった後の締めを作らない（消す→同じ締めで作る→消す、の繰り返しを起こさない）
 *   「12/5は」のような絶対の日付は日をまたいでもずれないので、その日の始まりの時刻（無ければその日の終わり）まで正しい。
 * 締めが正しい最後の時刻（ms）。読めない時は null（触らない）
 */
export function viewingCloseValidUntilMs(a: NonNullable<LedgerFacts["viewingAppointment"]>, nowMs: number): number | null {
  const dayStart = jstDayStartMs(nowMs);
  const tm = String(a.time ?? "").match(/^([0-9]{1,2}):([0-9]{2})$/);
  const hm = tm ? (Number(tm[1]) * 60 + Number(tm[2])) * 60_000 : null;
  if (a.day === "today") return dayStart + (hm ?? 86_400_000);
  if (a.day === "tomorrow") return dayStart + 86_400_000; // 「明日」は今日のうちだけ正しい
  if (a.day === "later" && a.dateMD) {
    const md = a.dateMD.match(/^([0-9]{1,2})\/([0-9]{1,2})$/);
    if (!md) return null;
    const p = jstParts(nowMs);
    let y = p.y; if (Number(md[1]) < p.m - 6) y++; // 12月に「1/5」＝来年
    const start = Date.UTC(y, Number(md[1]) - 1, Number(md[2])) - 9 * 3_600_000;
    return start + (hm ?? 86_400_000);
  }
  return null;
}
export function viewingCloseExpireOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Env, d: { kind: "off" }) => boolean }).__switchStagedOn;
  return g ? g("VIEWING_CLOSE_EXPIRE", env, { kind: "off" }) : (env.VIEWING_CLOSE_EXPIRE ?? "").trim().toLowerCase() === "on";
}
/** ai_draft_check に持たせる印（JSONB・migrate-schema は要らない） */
export type ViewingCloseMark = { line: string; valid_until: string };
export function viewingCloseMarkOf(line: string | null, a: LedgerFacts["viewingAppointment"], nowMs: number): ViewingCloseMark | null {
  if (!line || !a) return null;
  const until = viewingCloseValidUntilMs(a, nowMs);
  return until == null ? null : { line, valid_until: new Date(until).toISOString() };
}
/** 下書きが、作った時の締めの効く時刻を過ぎたか（下書きにその締めの文が今も入っている時だけ＝別の下書きに入れ替わった番は触らない） */
export function isExpiredViewingCloseDraft(draft: string | null | undefined, check: unknown, nowMs: number): boolean {
  const m = (check as { viewing_close?: Partial<ViewingCloseMark> | null } | null)?.viewing_close;
  if (!m || !m.line || !m.valid_until) return false;
  const until = Date.parse(m.valid_until);
  if (!Number.isFinite(until) || nowMs < until) return false;
  // 締めの日の言い方（本日／明日／12/5）の直後に「何卒」が続く形（「本日は何卒」「12/5は何卒」も）。日の言い方の無い締めは触らない
  const core = m.line.replace(/何卒よろしくお願い致します！！$/, "").replace(/日?は$/, "");
  if (!/^(?:本日|明日|[0-9]{1,2}\/[0-9]{1,2})$/.test(core)) return false; // viewingAckLine の日の言い方だけ（正規表現の記号は入らない）
  return new RegExp(`${core}日?\\s*は?\\s*何卒`).test(String(draft ?? ""));
}

/** 本質の「返事の要らない番」の形は ack-form-takeuchi.closeOnlyShape(env, close)（turn-contract から done-state を読まないためそちらに置く） */
/** 場面の札（tpoNoteForLLM）。感謝返しより先に置く */
export function viewingAckTpoLabel(close: string): string {
  return `内覧が決まった後の了承（開口語「はい😊！！」→締め「${close}」の2行だけ。詳細・別物件・大きな営業の締めは書かない・竹内さんの決め b9c483c5）`;
}
