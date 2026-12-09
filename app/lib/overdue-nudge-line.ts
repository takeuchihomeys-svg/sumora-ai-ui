// app/lib/overdue-nudge-line.ts — 確認の約束の後に「どうなりましたか」と催促された番の決まりの1行（純関数・LLM/DB なし）
//   2026-12-02 作業員A（作業員D の照らし owner-decisions-1202-fit の #64・統括役の頼み）:
//     竹内さんの決め: 確認の約束の期限を過ぎて「どうなりましたか」と聞かれた番は、結果があれば AIX【物件確認した】（管理会社の答えなら【確認した（条件・交渉）】）、
//     無ければお詫び＋新しい期限の返信。期限超えの事実は統括の材料に届いている（CONDUCTOR_OVERDUE_PROMISES）が、この決まりの1行がブレインに無かった。
//   当てる番: お客様の今の通が催促（override-demote.isPromiseNudge）で、まだ果たしていない確認の約束がある番（行動台帳）。結果があるかはブレインが材料で決める。
//   スイッチ OVERDUE_NUDGE_RULE_LINE（既定 off・段階で読む・サーバーだけ）・印 material_marks.overdue_nudge_rule（字数）
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { isPromiseNudge } from "./override-demote";
import { checkTagLine, checkTagMarkInto, type CheckTag } from "./check-tag";

type Env = Record<string, string | undefined>;
export const overdueNudgeRuleLineOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("OVERDUE_NUDGE_RULE_LINE", env, STAGE_OFF);

export const OVERDUE_NUDGE_RULE_LINE = "【確認の約束の後の催促（竹内さんの決め・材料）】こちらが確認を約束して、お客様に「どうなりましたか」と聞かれた番: "
  + "確認の結果が手元にあれば、返信を挟まず AIX で結果を送る（募集状況なら【物件確認した】・管理会社の答え（駐車場・設備・条件・交渉）なら【確認した（条件・交渉）】）。"
  + "結果がまだ無ければ、お待たせしているお詫びと、いつまでにお伝えするか（新しい期限）の返信。結果があるかは材料（AIX の流れ・行動台帳・期限を過ぎた約束）で決める。";

/** 1行（当たらない番・off は ""）。2026-12-10 作業員F: checkTag を渡すと確認の札の材料の1行（BRAIN_CHECK_RESULT_TURN・既定 off・check-tag.ts）も後ろに足す
 *   （brain-core の呼び口に if を足さないため・TS2563。札の行は催促の番に限らず、お客様の番で札が open/in_hand・24時間以内の時） */
export function overdueNudgeLineFor(o: { text: string; confirmOpen: boolean; isCustomerTurn: boolean; checkTag?: CheckTag | null; marks?: Record<string, number> }, env?: Env): string {
  // 2026-12-10 作業員F: 印 check_tag_line もここで立てる（brain-core に1文足すと TS2563 で本番のビルドが落ちた・11b083994）
  if (o.marks) checkTagMarkInto(o.marks, o.checkTag, { isCustomerTurn: o.isCustomerTurn }, env);
  const ct = checkTagLine(o.checkTag, { isCustomerTurn: o.isCustomerTurn }, env);
  const od = !o.isCustomerTurn || !o.confirmOpen || !isPromiseNudge(o.text) ? "" : overdueNudgeRuleLineOn(env) ? OVERDUE_NUDGE_RULE_LINE : "";
  return [od, ct].filter(Boolean).join("\n\n");
}
