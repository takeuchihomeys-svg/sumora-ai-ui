// app/lib/current-property-carry.ts — 今の番の物件（current_property）が null になった時、前の番の物件を持ち越す（純関数・DB/LLM なし）
//
// 2026-12-11 作業員F（統括役 12/11 朝・鮮度で戻る17番の目読み）:
//   current_property は「鮮度リセット」の項目で毎番ゼロから読む。お客様の発言が空（こちらが送った後の番）やお礼だけの番では
//   話題の物件を書く手がかりが無く null になり、次のこちらの一手（結果の AIX・見積・申込の取り消しの説明）は前の物件のままだった。
//   30日（scripts/audit-viewing-skip-apply.ts (ii)）: 前の番に物件・間に別の物件なし・今の番で null が 80番、うち次のこちらの一手が前の物件を前提にした 17番を目読み
//     → 本当に前の物件が要った 約9（fff5b6a3・2cb0feb7・dbe2cf9c・7f73dc32・3f41d183・a27f2d0a・51bdf318・af78236a・36bb96d9）／
//       照合の誤り 4（号室だけの一致・新大阪Ⅶ/VI → property-building-match.ts）／新しい探しで null が正しい 3（3623ee42・51bdf318 04:43/05:01＝お客様が条件や別の建物を書いた）
//   → お客様の発言が空かお礼だけで、前の番の物件の後に別の物件が出ていない番だけ、前の番の物件を持ち越す。
//   スイッチ CURRENT_PROPERTY_CARRY（段階で読む・既定 off）。持ち越した番は marks.current_property_carry=1 とログ（brain:current_property_carry）
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { isAckOnlyTurn } from "./ack-topic-scope";
import { textNamesOtherProperty, textNamesBuilding, sameBuilding } from "./property-building-match";

type Env = Record<string, string | undefined>;
export const currentPropertyCarryOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("CURRENT_PROPERTY_CARRY", env, STAGE_OFF);

/** お客様の発言が空かお礼・了承だけか（「有り難う」は「ありがとう」に揃える） */
export function emptyOrAckOnly(text: string | null | undefined): boolean {
  const s = String(text ?? "").trim();
  if (!s) return true;
  return isAckOnlyTurn(s.replace(/有り難う/g, "ありがとう").replace(/有難う/g, "ありがとう"));
}

type Msg = { sender: string; text: string | null; created_at: string };
type Aix = { aix_type: string | null; created_at: string; property_names?: string[] | null };
const SEARCH_PROMISE_RE = /ピックアップ(?:して|させて|出来次第|でき次第)|探させて|お探しさせて|新着で.{0,20}(?:出次第|お送り)/;
const SEND_TYPES = new Set(["property_send", "property_recommendation", "property_pickup", "station_pickup"]);

/**
 * 持ち越すか。持ち越す時は前の番の物件の表記、持ち越さない時は今の値（null のまま）を返す。
 *   prevAt＝前の番の判断の時刻（無ければ、今の番の前のお客様の発言の時刻から見る）
 */
export function carryCurrentProperty(cur: string | null, i: {
  prevProp: string | null | undefined; prevAt?: string | null; customerText: string | null | undefined; hasImage?: boolean;
  messagesNewestFirst: ReadonlyArray<Msg>; aixLogs?: ReadonlyArray<Aix>; knownNames?: ReadonlyArray<string>;
  propertyPass?: boolean; marks?: Record<string, number>; /** 監査用: 持ち越さなかった理由 */ why?: string[]; conversationId?: string | null; env?: Env;
}): string | null {
  if (cur || !currentPropertyCarryOn(i.env)) return cur;
  const prev = String(i.prevProp ?? "").trim();
  if (!prev || prev === "null") return cur;
  if (i.hasImage || i.propertyPass || !emptyOrAckOnly(i.customerText)) { i.why?.push("customer"); return cur; }
  // 見る範囲: 前の番の判断の後（無ければ直前のお客様の発言の1つ前のお客様の発言の後）
  let fromMs = i.prevAt ? Date.parse(i.prevAt) : NaN;
  if (!Number.isFinite(fromMs)) {
    const cust = i.messagesNewestFirst.filter((m) => m.sender === "customer");
    fromMs = cust[1] ? Date.parse(cust[1].created_at) : -Infinity;
  }
  // 守り（30日の当てで持ち越しが外れた型）: 直前のこちらの文が探す約束（ピックアップ・探させて）＝話題は新しい物件探しに移っている（前の物件の名前を出した結果の報告の締めの「新着で出次第お送り」は除く）
  const lastOurs = i.messagesNewestFirst.find((m) => m.sender !== "customer" && String(m.text ?? "").trim() && !/^\[(?:画像|動画|スタンプ|ファイル)\]/.test(String(m.text)));
  if (lastOurs && SEARCH_PROMISE_RE.test(String(lastOurs.text)) && !textNamesBuilding(lastOurs.text, prev)) { i.why?.push("search_promise"); return cur; }
  const others = (i.knownNames ?? []).filter((n) => n && !sameBuilding(n, prev));
  const win = i.messagesNewestFirst.filter((m) => Date.parse(m.created_at) > fromMs);
  if (win.some((m) => textNamesOtherProperty(m.text, prev, others))) { i.why?.push("other_named"); return cur; }
  const sentOther = (i.aixLogs ?? []).some((l) => SEND_TYPES.has(String(l.aix_type)) && Date.parse(l.created_at) > fromMs
    && !((l.property_names ?? []).length && (l.property_names ?? []).every((n) => sameBuilding(n, prev))));
  if (sentOther) { i.why?.push("other_sent"); return cur; }
  if (i.marks) i.marks.current_property_carry = 1;
  console.log(JSON.stringify({ tag: "brain:current_property_carry", conversationId: i.conversationId ?? null, prev }));
  return prev;
}
