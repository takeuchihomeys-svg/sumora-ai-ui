// app/lib/conductor-combine.ts — 統括の順番の表の「combine」（何通・どの順・各通の受け持ち）を、判断の後に1回だけ決めて meta に置く（作業員5・11/05 に既定 off で作り 11/18 から既定 on・純関数）
//
// 竹内さんの決定（KB 3701b532）: AIX と返信の組み合わせ（何通・順番・各通の役目＝答える／信頼／訴求）は統括が決める。
//   中身は作業員7の two-message-plan.planForConductor。重点（P0 575a7cd5・meta.conductor_focus）は「訴求できる場面か」にだけ使う（canAppealFromFocus）。
//   返信か AIX か（判断のブレインの action）は決め直さない＝後の役は前の役が決めた事を決め直さない（0dbfbc97）。
//   置き場は meta.two_message_plan（1つの正・テンプレート・画面・書き手は planFromMeta で読むだけ）。digest は tm（組み立て）と or（使った順番）。
// 切替: CONDUCTOR_COMBINE＝判断の後に combine を meta に置くか（既定 on＝2026-11-18 から・k1115-combine-p1/p2 の9問で悪化0・=off で meta に何も足さない＝11/05 の作った時の形）
//   2027-01-02 作業員W1（台帳 #2252・統括役の頼み）: 注が「既定 off」のまま残っていた（コードは 11/18 から off でなければ on）。本番の DB でも直近1日の判断 11本とも digest に tm と or がある
import { planForConductor, type PlanAsk, type TwoMessagePlan } from "./two-message-plan";
import { FOCUS_KINDS, focusOrder, orderDigest, type Focus } from "./conductor-focus";

type Env = Record<string, string | undefined>;
export const conductorCombineOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => (env.CONDUCTOR_COMBINE ?? "").trim().toLowerCase() !== "off"; // 2026-11-18 既定 on（k1115-combine-p1/p2・9問 悪化0）

/** seen_customer_at＝この組み立てが見た一番新しいお客様の発言の時刻（meta.analyzed_msg_ts）。読む側はこれより新しい発言があれば使わない（conductor-replan.planIsStale・ea2a9405②） */
export type CombinePatch = { two_message_plan: TwoMessagePlan & { seen_customer_at?: string | null }; two_message_plan_digest: string | null; conductor_order: string | null; combine_check?: unknown };
/** 判断の後の meta から、組み立てと使った順番を作る（meta は変えない・呼ぶ側が足す）。返信の番も AIX の番も作る */
export function combineFromMeta(meta: Record<string, unknown> | null | undefined, o: { scene?: string | null; firstContact?: boolean; imageOnly?: boolean } = {}): CombinePatch | null {
  if (!meta) return null;
  const tc = meta.turn_contract as { asks?: unknown } | null | undefined;
  const asks = Array.isArray(tc?.asks) ? (tc!.asks as PlanAsk[]).filter((a) => a && typeof a === "object" && typeof (a as PlanAsk).route === "string" && typeof (a as PlanAsk).quote === "string") : null;
  const finalAix = meta.reply_mode === "auto_reply" ? null : (typeof meta.action === "string" && meta.action ? meta.action : null);
  const cf = meta.conductor_focus as { focus?: unknown; keepPromise?: unknown } | null | undefined;
  const focus = typeof cf?.focus === "string" && (FOCUS_KINDS as readonly string[]).includes(cf.focus) ? (cf.focus as Focus) : null;
  const r = planForConductor({ asks, finalAix, firstContact: o.firstContact, imageOnly: o.imageOnly, focus });
  const order = focus ? orderDigest(focusOrder(o.scene ?? null, focus, { keep: cf?.keepPromise === true })) : null;
  const seen = typeof meta.analyzed_msg_ts === "string" ? meta.analyzed_msg_ts : null;
  return { two_message_plan: { ...r.plan, seen_customer_at: seen }, two_message_plan_digest: r.digest, conductor_order: order, ...(r.check ? { combine_check: r.check } : {}) };
}
