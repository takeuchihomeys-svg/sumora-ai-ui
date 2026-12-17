/**
 * 2026-12-18 作業員W1（統括役の依頼「お客様の新しい発言（物件の URL・画像の追加・別の物件の依頼）で【物件確認した】の要対応が閉じ、
 *   スタッフが後で【物件確認した】を押した型を材料側で直す」）スイッチ AIX_ITEM_KEEP_PENDING_CHECK（既定 off）。
 *
 * 本番で1件ずつ読んだ結果（30日・brain_no_aix で閉じた【物件確認した】のうち新しい発言の番 8件・初回を除く）:
 *   - 8件ともブレイン（または2段の約束の規則）が選んだのは「まず確認の約束で返信」で、スタッフも実際に約束の返信をしていた（返信の判断は合っている）。
 *   - 外れたのは要対応の閉じ: 「今回の発言は返信（確認の約束）」と「確認の仕事が無くなった」を同じ扱いにして閉じていた
 *     （竹内さん 9/23 あっぴ事例の決まり「今回 AIX 不要と残っている仕事が無くなったを同じ扱いにしない」の確認版が無かった。ピックアップには pending_pickup がある）。
 *   - 要対応の側に届いていなかった材料は2つ（どちらもブレインは持っている）:
 *       (a) 今回の返信が2段の確認の約束である（meta.two_stage / decision_source の two_stage_promise(brought_*|check*)）
 *       (b) 行動台帳の「確認の約束済み・未報告」（ledger.facts.confirmationPromisedUnfulfilled → meta.pending_check・申込以降の会話は付けない）
 *   実測（scripts/audit-pending-check-keep.ts・32日の brain_no_aix【物件確認した】40件）: (a) で残す 6・後で押した 6／(b) で残す 12・後で押した 9
 *     （押さなかった3は 申込以降の契約の会話2＝brain-core で pending_check を付けない・新着の依頼のピックアップの2段1＝下の other_two_stage）
 *   ここは決め打ちで AIX を出すのではない（画面の判断・返信の下書きはブレインのまま）。売上番長グループの要対応を閉じないだけ。
 *
 * 守らない時: お客様が止まった・断った（pause）・開いている要対応が【物件確認した】でない・作ってから 72時間を過ぎた・(a)(b) のどちらも無い。
 * 呼び出しは aix-action-items.ts の同じ番の守り（AIX_ITEM_KEEP_SAME_TURN）の後・最後の取り下げの直前。
 */
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;

export const aixItemKeepPendingCheckOn = (env: Env = typeof process !== "undefined" ? process.env : {}) =>
  stagedOn("AIX_ITEM_KEEP_PENDING_CHECK", env, STAGE_OFF);

export const PENDING_CHECK_KEEP_MAX_MS = 72 * 3600 * 1000;

/** decision_source（例 "no_aix:rule:two_stage_promise(brought_both)"）から、今回の返信が確認の約束の2段か。
 *  brought_estimate も入れる（竹内さんの決め a092eb66: 持ち込みの確認＋見積は【物件確認した】が先）。pickup・estimate・work_support は入れない */
export function twoStageKindOfSource(decisionSource: string | null | undefined): "check" | "pickup" | "estimate" | null {
  const m = /two_stage_promise\(([a-z_]+)\)/.exec(String(decisionSource ?? ""));
  if (!m) return null;
  if (/^(?:check|check_question|brought_both|brought_check|brought_estimate|brought)$/.test(m[1])) return "check";
  if (/^pickup/.test(m[1])) return "pickup";
  if (m[1] === "estimate") return "estimate";
  return null;
}

export type PendingCheckKeepInput = {
  openAction: string | null | undefined;
  openCreatedAt: string | null | undefined;
  /** meta.two_stage（"check" | "pickup" | "estimate"）か twoStageKindOfSource(decision_source) */
  twoStage: string | null | undefined;
  /** meta.pending_check（行動台帳の確認の約束済み・未報告） */
  pendingCheck: boolean | null | undefined;
  /** ブレイン自身が書いた今回の目的（meta.judge_basis.purpose・無ければ judge_basis_rec）。"confirm_promise"＝確認の約束が今回の目的 */
  brainPurpose?: string | null;
  paused: boolean;
  nowMs?: number;
};

export type PendingCheckKeepResult = { keep: boolean; why: string };

export function keepPendingCheckItem(input: PendingCheckKeepInput): PendingCheckKeepResult {
  if (input.paused) return { keep: false, why: "paused" };
  if (input.openAction !== "property_check_result") return { keep: false, why: "action_out_of_scope" };
  const created = input.openCreatedAt ? Date.parse(input.openCreatedAt) : NaN;
  if (Number.isFinite(created) && (input.nowMs ?? Date.now()) - created > PENDING_CHECK_KEEP_MAX_MS) return { keep: false, why: "over_72h" };
  if (input.twoStage === "check") return { keep: true, why: "two_stage_check_promise" };
  // (c) 2段の規則を通らずブレイン自身が返信を選んだ番でも、目的が「確認の約束」なら確認の仕事は続く（11/23 の持ち込みの連投で aix/返信 が交互に揺れた3件）
  if (input.brainPurpose === "confirm_promise" && input.twoStage !== "pickup" && input.twoStage !== "estimate") return { keep: true, why: "brain_confirm_promise" };
  // 今回の返信が別の約束（ピックアップ・見積）の2段なら、確認の約束が台帳に残っていても今の仕事はそちら（12/17 の新着の依頼で押さなかった1件）
  if (input.twoStage === "pickup" || input.twoStage === "estimate") return { keep: false, why: "other_two_stage" };
  if (input.pendingCheck === true) return { keep: true, why: "check_promised_unreported" };
  return { keep: false, why: "no_pending_check" };
}
