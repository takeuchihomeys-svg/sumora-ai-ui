// app/lib/result-now-ready.ts — 「今すぐ結果を出せるか」の事実の1行（営業時間・台帳の候補・資料の空き）（純関数＋サーバーの読み1つ）
//
// 2026-12-16 竹内さんの決め（KB e97d7467・P1）「営業時間も見る」:
//   探す・確かめるが数分で済むか（9391e150 のすぐ結果 AIX）の見分けは、管理会社の営業時間も材料にする。
//   営業時間の外は約束の返信。営業時間の中で手元に候補・資料がある時は結果の AIX。
//   本番30日（W2）: 結果の AIX を先に出したのは 確認の番 15%・ピックアップの番 19%。営業時間の外は 0%、台帳に候補がある時は 40%。
// 中身は事実だけ（どちらにするかはブレインが決める・P0 9eb6aa9c・決め打ちにしない）:
//   ①時刻の線（竹内さん 12/16 T1・T2）: 空きの確かめ（募集の確認）は 21時の線（18〜21時でも候補・資料があれば結果の AIX）。
//     18時の線（9〜18時）は管理会社への確認・交渉だけ（1ceffebb・9fd703f4）。
//     管理会社の休みは「会社ごとに違う」＝土日祝を一律に休みと書かない（time-facts の「土日祝は休みの扱い」は使わない・会社の休みが分かる時だけ＝今は材料に無いので書かない）。
//   ②台帳の候補（property_pickups の pending・7日以内・期限切れでない）の件数
//   ③この会話で読んだ物件の資料の空き（image_read_ledgers の書き写し → aix-check-about の propertyAboutFacts・読めない欄は書かない）
// スイッチ RESULT_NOW_READY_LINE（段階・既定 off）。CHECK_NOW_POSSIBLE_LINE（同じ物件の確認の記録）と並べて出す。
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { computeTimeFacts } from "./time-facts";
import { MGMT_CLOSE_HOUR } from "./business-clock";
import { MGMT_OPEN_HOUR } from "./time-facts";
import { COMPANY_CLOSE_HOUR } from "./mgmt-hours-split";
import { CHECK_ASK_RE } from "./check-now-possible";
import { propertyAboutFacts } from "./aix-check-about";

type Env = Record<string, string | undefined>;
export const resultNowReadyOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("RESULT_NOW_READY_LINE", env, STAGE_OFF);

/** 結果を出す番になり得る問い（確かめる事・探す事）。無い番は1行を出さない */
export const READY_ASK_RE = new RegExp(`${CHECK_ASK_RE.source}|探し|探して|ピックアップ|他(?:に|の)(?:物件|お部屋)|お部屋|物件`);
export const CANDIDATE_DAYS = 7;
export const DOC_DAYS = 30;

export type DocVacancy = { status: string | null; moveInTiming: string | null };

/** 資料の空きを数える（読めない資料は「読めない」に数える） */
export function summarizeDocs(docs: readonly DocVacancy[]): string {
  if (!docs.length) return "この会話で読んだ物件の資料: なし";
  const c = new Map<string, number>();
  for (const d of docs) {
    const k = d.status ? `${d.status}${d.moveInTiming ? `・${d.moveInTiming}` : ""}` : "空きの記載を読めない";
    c.set(k, (c.get(k) ?? 0) + 1);
  }
  return `この会話で読んだ物件の資料 ${docs.length}枚: ${[...c.entries()].map(([k, n]) => `${k} ${n}`).join("／")}`;
}

/**
 * 時刻の線の事実（竹内さん 12/16 T1・T2）。
 *   listing＝空きの確かめは 21時まで／mgmt＝管理会社への確認・交渉は 9〜18時（休みは会社ごと＝曜日で決めない）
 */
export function mgmtHoursFact(o: { nowMs: number; hour?: number }): { listingOpen: boolean; mgmtOpen: boolean; text: string } {
  const tf = computeTimeFacts({ nowMs: o.nowMs, hour: o.hour });
  const h = tf.now.hour;
  const listingOpen = h < COMPANY_CLOSE_HOUR;
  const mgmtOpen = h >= MGMT_OPEN_HOUR && h < MGMT_CLOSE_HOUR;
  const day = tf.now.holiday ? `祝日（${tf.now.holiday}）` : `${tf.now.dow}曜`;
  return {
    listingOpen, mgmtOpen,
    text: `今 ${day} ${h}時: 空きの確かめは${listingOpen ? "21時の線の内" : "21時の線の外"}／管理会社への確認・交渉は${mgmtOpen ? `${MGMT_OPEN_HOUR}〜${MGMT_CLOSE_HOUR}時の内` : `${MGMT_OPEN_HOUR}〜${MGMT_CLOSE_HOUR}時の外`}（管理会社の休みは会社ごと・分かる時だけ）`,
  };
}

/** 事実の1行（問いが無い番は空文字） */
export function resultNowReadyLine(o: { customerText: string; nowMs: number; hour?: number; candidates: number | null; docs: readonly DocVacancy[] | null }): string {
  if (!READY_ASK_RE.test(String(o.customerText ?? "").normalize("NFKC"))) return "";
  const hrs = mgmtHoursFact(o);
  const cand = o.candidates == null ? "台帳の候補: 読めない" : `台帳の候補（${CANDIDATE_DAYS}日以内・未送付）: ${o.candidates}件`;
  const docs = o.docs == null ? "物件の資料: 読めない" : summarizeDocs(o.docs);
  return `【今すぐ結果を出せるか（事実だけ・竹内さん 12/16: 線の外は約束の返信、内で手元に候補・資料があれば結果の AIX。空きの確かめは21時・管理会社への確認・交渉は18時の線。決めるのはあなた）】${hrs.text}／${cand}／${docs}`;
}

/** 本番の読み（台帳の候補・資料）。読めない時は null（行に「読めない」と書く） */
export async function resultNowReadyLineServer(o: { conversationId: string; customerText: string; nowMs?: number; hour?: number }): Promise<string> {
  if (!resultNowReadyOn()) return "";
  const nowMs = o.nowMs ?? Date.now();
  if (!READY_ASK_RE.test(String(o.customerText ?? "").normalize("NFKC"))) return "";
  const { supabase } = await import("@/app/lib/supabase-server");
  let candidates: number | null = null;
  try {
    const { data, error } = await supabase.from("property_pickups").select("created_at, expired_at")
      .eq("conversation_id", o.conversationId).eq("status", "pending")
      .gte("created_at", new Date(nowMs - CANDIDATE_DAYS * 864e5).toISOString()).limit(50);
    if (error) throw error;
    candidates = ((data ?? []) as Array<{ expired_at: string | null }>).filter((r) => !r.expired_at).length;
  } catch { candidates = null; }
  let docs: DocVacancy[] | null = null;
  try {
    const { data, error } = await supabase.from("image_read_ledgers").select("ledger, created_at")
      .eq("conversation_id", o.conversationId).not("ledger", "is", null)
      .gte("created_at", new Date(nowMs - DOC_DAYS * 864e5).toISOString()).order("created_at", { ascending: false }).limit(10);
    if (error) throw error;
    docs = ((data ?? []) as Array<{ ledger: { isProperty?: boolean; transcript?: string } | null }>)
      .filter((r) => r.ledger?.isProperty && r.ledger.transcript)
      .map((r) => { const f = propertyAboutFacts(String(r.ledger?.transcript ?? "")); return { status: f.status, moveInTiming: f.moveInTiming }; });
  } catch { docs = null; }
  return resultNowReadyLine({ customerText: o.customerText, nowMs, hour: o.hour, candidates, docs });
}
