// app/lib/sip-judge.ts — 売上サポ（AIX ツール）を通らずに送った物件を、画像の読み（sent_image_properties.facts）から判定に通す（純関数・LLM なし・既定 off）
//
// 2026-11-21 作業員K2（台帳 #511・#479 の子・統括役の了承）: 直近7日の物件オススメ 35件のうち 24件は売上サポに同じ建物の行が無かった
//   （AIX の画面に貼った画像を Vision で読んだ 9・トークに貼った画像 6・ピックアップで送ったが行が無い 2・共有 1・記録なし 6）。
//   画像の読み（facts）はほぼ全部埋まっている（vision/pickup 57/57・staff_image 37/37）のに、判定（推す点・合う点・合わない点の札）に通していなかった。
//   作業員K の見積書の道（estimate-sent-image-appeal: summaryFromSipFacts → judgeProperty）と同じ形で、物件オススメの2通目の締め・ブレインの「選んだ理由」・数えに通す。
// ■ スイッチ SIP_JUDGE: 既定 off／on（呼ぶ側が使う）
// ■ 2027-01-02 作業員W1（台帳 #2266・#790 の子・統括役の決め）: ブレインの「選んだ理由」の道だけを SIP_WHY_TO_BRAIN（段階・既定 off）に分けた（下の sipWhyToBrainOn）。
//   止まった訳（本番の記録・DB を読むだけ）: 選んだ理由は property_pickups の「送った」の印（status=sent）の行からしか読まない。その印は画面
//   （app/page.tsx の onAfterSend）が売上サポから来た送信（pickupHandoffRef）の時だけ付ける（拡張ではない）。11/23 の週から物件の AIX は
//   売上サポを通らず AIX の画面で画像をセットして送る形になった（送った資料の読み vision/pickup 16〜22/週 → 52〜154/週・aix:property_send 93〜106/週 → 2〜21/週・
//   送った印 39〜52/週 → 0〜4/週・最後 12/16）。選んだ物と送った物もほぼ別（45日の pending 699行のうち AIX の物件名と合う 6・送った資料の読みと合う 34）。
//   一方、送った資料の読み（facts）は送った AIX の 244/259（30日）にある＝判定に通せば送った物件の合う点・気になる点が作れる。
//   SIP_JUDGE は同じ道を持つが ①全部 on の晩に入らない（01/02 直し: env だけが訳ではない＝組は env で NAME=on にする。スイッチの一生が閉じた別件の台帳の行 #648 を見て
//   「退役」と読み、組に入れない＝scripts/lib/retired-live.ts の型・#2267）②AIX の2通目（aix-template-generate）と同じ名前
//   ③物件確認（check）・見積書（estimate）の画像も「選んだ理由」に混ぜる、の3つで本番で一度も効いていない（digest の pickup_why 3/1,283 番・30日）。
//   ブレインの道は SIP_WHY_TO_BRAIN で段階に載せ、選んだ channel（SIP_WHY_CHANNELS）だけに絞る。SIP_JUDGE=on は今まで通りこの道も開ける（AIX の2通目は SIP_JUDGE だけ）。
// テスト: app/lib/__tests__/sip-judge.test.ts
import { buildCustomerProfile, judgeProperty, parsePropertyFacts, type CustomerLike } from "./property-brain";
import { summaryFromSipFacts } from "./estimate-sent-image-appeal";
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export function sipJudgeOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return String(env.SIP_JUDGE ?? "").trim().toLowerCase() === "on";
}

export type SipLike = { property_name: string | null; room_no?: string | null; facts: Record<string, unknown> | null; created_at?: string | null; channel?: string | null };
export type SipJudgment = { property_name: string; room_no: string | null; verdict: string; score: number; reason_codes: string[] };

/** 1つの読み → 判定（読めない時は null） */
export function judgeSip(row: SipLike, customer: CustomerLike | null): SipJudgment | null {
  if (!customer || !row.facts || !(row.property_name ?? "").trim()) return null;
  try {
    const j = judgeProperty(parsePropertyFacts(summaryFromSipFacts(String(row.property_name), row.facts)), buildCustomerProfile(customer));
    return { property_name: String(row.property_name), room_no: (row.room_no ?? (row.facts.room_no as string | undefined) ?? null) || null, verdict: j.verdict, score: j.score, reason_codes: j.reasonCodes };
  } catch { return null; }
}

/** 同じ部屋（建物＋号室）の読みは新しい1つだけにして判定（最大 max 件） */
export function judgeSips(rows: ReadonlyArray<SipLike>, customer: CustomerLike | null, max = 5): SipJudgment[] {
  const k = (r: SipLike) => `${String(r.property_name ?? "").normalize("NFKC").replace(/[\s　]/g, "")}#${String(r.room_no ?? r.facts?.room_no ?? "").replace(/\D/g, "").replace(/^0+(?=\d)/, "")}`;
  const seen = new Set<string>(); const out: SipJudgment[] = [];
  for (const r of [...rows].sort((a, b) => Date.parse(b.created_at ?? "") - Date.parse(a.created_at ?? ""))) {
    if (seen.has(k(r))) continue; seen.add(k(r));
    const j = judgeSip(r, customer); if (j) out.push(j);
    if (out.length >= max) break;
  }
  return out;
}

/** ブレインの「選んだ理由」に使う送った資料の読みの channel＝こちらが選んで送った物（AIX の物件ピックアップ・物件オススメ・トークに貼った資料）。
 *  物件確認の結果（check）・見積書（estimate）・ほかの AIX（aix_other）は選んだ物ではないので入れない（sent_image_properties.channel の値） */
export const SIP_WHY_CHANNELS: ReadonlySet<string> = new Set(["pickup", "recommendation", "staff_image"]);

/** ブレインの「選んだ理由」を送った資料の読みから作るか（SIP_WHY_TO_BRAIN の段・既定 off。SIP_JUDGE=on の時も今まで通り開ける） */
export function sipWhyToBrainOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOn("SIP_WHY_TO_BRAIN", env, STAGE_OFF) || sipJudgeOn(env);
}

/** 選んだ channel の行だけ（channel の無い行は今まで通り残す・純関数） */
export function sipWhyRowsOf<T extends SipLike>(rows: ReadonlyArray<T>): T[] {
  return rows.filter((r) => r.channel == null || String(r.channel).trim() === "" || SIP_WHY_CHANNELS.has(String(r.channel).trim()));
}

/** ブレインの1行（pickup-why-line）に入れる判定: 選んだ channel だけ・同じ部屋は新しい1つ・最大 max 件 */
export function sipWhyJudgments(rows: ReadonlyArray<SipLike>, customer: CustomerLike | null, max = 3): SipJudgment[] {
  return judgeSips(sipWhyRowsOf(rows), customer, max);
}
