// 台帳 #870: 試験の候補のスイッチを段階で読む形（stagedOn）に移しても、今の読み（env の文字）と答えが1字も変わらないこと
// 実行: npx tsx app/lib/__tests__/staged-move-870.test.ts
import assert from "node:assert/strict";
import { applyRouteNextByTurnOn } from "../apply-route-next";
import { checkOrderGuideOn } from "../check-order-guide";
import { ackPickupAixPathOn } from "../repeat-brain-align";
import { chainInsightLineOn } from "../chain-patterns";
import { pickupWhyToBrainOn } from "../pickup-why-line";
import { equipmentWishLookupOn } from "../equipment-question";
import { firstContactReadyTwoStageOn } from "../two-stage";
import { screeningSignalBrainFirstOn } from "../screening-signal-brain-first";
import { ackSetupNotTodayOn, greetingSentSkipOn } from "../apply-route-next";
import { applyRouteBackplanOn } from "../route-backplan";
import { overrideDemoted } from "../override-demote";
import { aixEditCountOn } from "../aix-edit-count";
import { silentFollowupOn } from "../staff-todo-list";
import { pendingCheckAnsweredGuardOn } from "../pending-check-answered";
import { composeClosingTableOn } from "../compose-value-slots";
import { composeLeadJudgeFirstOn, composeDestFromBrainOn } from "../compose-sentence-plan";
import { STAGED_SWITCHES } from "../switch-stage";

/** 移す前の読み（そのまま写した） */
const OLD: Record<string, (env: Record<string, string | undefined>) => boolean> = {
  APPLY_ROUTE_NEXT_BY_TURN: (env) => (env.APPLY_ROUTE_NEXT_BY_TURN ?? "").trim().toLowerCase() === "on",
  CHECK_ORDER_GUIDE: (env) => String(env.CHECK_ORDER_GUIDE ?? "").trim().toLowerCase() === "on",
  ACK_PICKUP_AIX_PATH: (env) => (env.ACK_PICKUP_AIX_PATH ?? "").trim().toLowerCase() === "on",
  CHAIN_INSIGHT_LINE: (env) => (env.CHAIN_INSIGHT_LINE ?? "").trim().toLowerCase() === "on",
  PICKUP_WHY_TO_BRAIN: (env) => String(env.PICKUP_WHY_TO_BRAIN ?? "").trim().toLowerCase() === "on",
  EQUIPMENT_WISH_LOOKUP: (env) => (env.EQUIPMENT_WISH_LOOKUP ?? "").trim().toLowerCase() === "on",
  FIRST_CONTACT_READY_TWO_STAGE: (env) => (env.FIRST_CONTACT_READY_TWO_STAGE ?? "").trim().toLowerCase() === "on",
  SCREENING_SIGNAL_BRAIN_FIRST: (env) => (env.SCREENING_SIGNAL_BRAIN_FIRST ?? "").trim().toLowerCase() === "on",
  APPLY_ROUTE_ACK_SETUP_NOT_TODAY: (env) => (env.APPLY_ROUTE_ACK_SETUP_NOT_TODAY ?? "").trim().toLowerCase() === "on",
  APPLY_ROUTE_GREETING_SENT_SKIP: (env) => (env.APPLY_ROUTE_GREETING_SENT_SKIP ?? "").trim().toLowerCase() === "on",
  APPLY_ROUTE_BACKPLAN: (env) => (env.APPLY_ROUTE_BACKPLAN ?? "").trim().toLowerCase() === "on",
  AIX_EDIT_COUNT_RECOMMENDATION: (env) => (env.AIX_EDIT_COUNT_RECOMMENDATION ?? "").trim().toLowerCase() === "on",
  STAFF_TODO_SILENT_FOLLOWUP: (env) => (env.STAFF_TODO_SILENT_FOLLOWUP ?? "").trim().toLowerCase() === "on",
  COMPOSE_CLOSING_TABLE: (env) => (env.COMPOSE_CLOSING_TABLE ?? "").trim().toLowerCase() === "on",
  COMPOSE_LEAD_JUDGE_FIRST: (env) => (env.COMPOSE_LEAD_JUDGE_FIRST ?? "").trim().toLowerCase() === "on",
  COMPOSE_DEST_FROM_BRAIN: (env) => (env.COMPOSE_DEST_FROM_BRAIN ?? "").trim().toLowerCase() === "on",
  // generate-reply の stageOn("PENDING_CHECK_ANSWERED_GUARD", conv, env) と同じ（env の文字の読み・表が空の時）
  PENDING_CHECK_ANSWERED_GUARD: (env) => (env.PENDING_CHECK_ANSWERED_GUARD ?? "").trim().toLowerCase() === "on",
  // override-demote の旧の読み: =off→false・=on→true・それ以外→既定（この2家族は false）
  BRAIN_DEMOTE_ANSWERABLE_DIRECT: (env) => { const v = (env.BRAIN_DEMOTE_ANSWERABLE_DIRECT ?? "").trim().toLowerCase(); return v === "off" ? false : v === "on" ? true : false; },
  BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3: (env) => { const v = (env.BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3 ?? "").trim().toLowerCase(); return v === "off" ? false : v === "on" ? true : false; },
};
const NEW: Record<string, (env: Record<string, string | undefined>) => boolean> = {
  APPLY_ROUTE_NEXT_BY_TURN: applyRouteNextByTurnOn,
  CHECK_ORDER_GUIDE: checkOrderGuideOn,
  ACK_PICKUP_AIX_PATH: ackPickupAixPathOn,
  CHAIN_INSIGHT_LINE: chainInsightLineOn,
  PICKUP_WHY_TO_BRAIN: pickupWhyToBrainOn,
  EQUIPMENT_WISH_LOOKUP: equipmentWishLookupOn,
  FIRST_CONTACT_READY_TWO_STAGE: firstContactReadyTwoStageOn,
  SCREENING_SIGNAL_BRAIN_FIRST: screeningSignalBrainFirstOn,
  APPLY_ROUTE_ACK_SETUP_NOT_TODAY: ackSetupNotTodayOn,
  APPLY_ROUTE_GREETING_SENT_SKIP: greetingSentSkipOn,
  APPLY_ROUTE_BACKPLAN: applyRouteBackplanOn,
  AIX_EDIT_COUNT_RECOMMENDATION: aixEditCountOn,
  STAFF_TODO_SILENT_FOLLOWUP: silentFollowupOn,
  COMPOSE_CLOSING_TABLE: composeClosingTableOn,
  COMPOSE_LEAD_JUDGE_FIRST: composeLeadJudgeFirstOn,
  COMPOSE_DEST_FROM_BRAIN: composeDestFromBrainOn,
  PENDING_CHECK_ANSWERED_GUARD: pendingCheckAnsweredGuardOn,
  BRAIN_DEMOTE_ANSWERABLE_DIRECT: (env) => overrideDemoted("answerable_direct", env),
  BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3: (env) => overrideDemoted("signal_date_wish_s3", env),
};
const VALUES = [undefined, "", "on", "ON", " on ", "off", "OFF", "shadow", "log", "true", "1", "yes"];
let n = 0;
for (const name of Object.keys(OLD)) {
  assert.ok(STAGED_SWITCHES.some((s) => s.name === name && s.defaultStage.kind === "off"), `${name} は名簿に既定 off で入っている`);
  for (const v of VALUES) {
    const env = v === undefined ? {} : { [name]: v };
    assert.equal(NEW[name](env), OLD[name](env), `${name}=${JSON.stringify(v)} の答えが同じ`);
    n++;
  }
}
console.log(`staged-move-870: PASS（${n} 通り）`);
