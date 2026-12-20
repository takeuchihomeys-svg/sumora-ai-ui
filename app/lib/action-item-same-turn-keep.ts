/**
 * 2026-12-17 作業員W1（統括役の依頼「ブレインの答えが揺れて『AIX なし』になっても、お客様の新しい発言が無い間は要対応を閉じない」）
 *   スイッチ AIX_ITEM_KEEP_SAME_TURN（既定 off）。
 *
 * なぜ: 要対応（aix_action_items）の自動の閉じ brain_no_aix（30日 34件・物件確認した）のうち、
 *   お客様の新しい発言が無いまま閉じた（同じ番をブレインが読み直して「AIX なし」に揺れた）のが 8件で、うち 4件はスタッフが後で【物件確認した】を押した。
 *   同じ番の読み直しで仕事が消えたわけではない＝「今回の発言に AIX は要らない」は新しい発言が来た時だけ言える。
 *
 * W4 の FIRST_CONTACT_PAIR（first-contact-followup.ts の keepFirstContactItem）との分け方:
 *   - W4 = 初回（この会話で AIX をまだ1本も送っていない）の【物件確認した】と2枚目の印の行を守る。新しい発言があっても守る。
 *   - これ = 初回かどうかを問わず「同じ番の読み直し」だけを守る。新しい発言が来たら守らない（その時の判断はブレインに任せる）。
 *   - 呼び出しは W4 の塊の後・最後の取り下げの直前。W4 が残した時はそこで return するので、二重に残す／二重に記録することは無い。
 *
 * 対象: 物件確認した・物件を送る（property_check_result / property_send / property_recommendation）。
 *   30日の実測で 同じ番で閉じた 見積書 4・内覧 6 は、スタッフが後で同じ AIX を押したのが 0 だったので入れない。
 * 守らない時: お客様が止まった・断った（pause）・新しい発言がある・判断の番が分からない・作ってから 72時間を過ぎた。
 */
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;

export const aixItemKeepSameTurnOn = (env: Env = typeof process !== "undefined" ? process.env : {}) =>
  stagedOn("AIX_ITEM_KEEP_SAME_TURN", env, STAGE_OFF);

export const SAME_TURN_KEEP_ACTIONS = new Set(["property_check_result", "property_send", "property_recommendation"]);
export const SAME_TURN_KEEP_MAX_MS = 72 * 3600 * 1000;

export type SameTurnKeepInput = {
  openAction: string | null | undefined;
  /** 要対応を作った（更新した）時のブレインの番（お客様の最後の発言の時刻） */
  openAnalyzedTs: string | null | undefined;
  openCreatedAt: string | null | undefined;
  /** 今回の判断の番（meta.analyzed_msg_ts） */
  analyzedMsgTs: string | null | undefined;
  paused: boolean;
  nowMs?: number;
};

export type SameTurnKeepResult = { keep: boolean; why: string };

const ms = (s: string | null | undefined): number | null => {
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
};

/** 純関数: 同じ番の読み直しで「AIX なし」に揺れた時だけ keep */
export function keepSameTurnItem(input: SameTurnKeepInput): SameTurnKeepResult {
  if (input.paused) return { keep: false, why: "paused" };
  if (!input.openAction || !SAME_TURN_KEEP_ACTIONS.has(input.openAction)) return { keep: false, why: "action_out_of_scope" };
  const now = ms(input.analyzedMsgTs);
  if (now == null) return { keep: false, why: "no_turn_ts" };
  // 要対応の番が無い古い行は作った時刻で見る（作った後のお客様の発言は無い＝同じ番）
  const base = ms(input.openAnalyzedTs) ?? ms(input.openCreatedAt);
  if (base == null) return { keep: false, why: "no_item_ts" };
  if (now > base) return { keep: false, why: "new_customer_turn" };
  const created = ms(input.openCreatedAt);
  if (created != null && (input.nowMs ?? Date.now()) - created > SAME_TURN_KEEP_MAX_MS) return { keep: false, why: "over_72h" };
  return { keep: true, why: "same_turn_reread" };
}
