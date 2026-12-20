// app/lib/__tests__/action-item-pending-check-keep.test.ts — 2026-12-18 作業員W1 AIX_ITEM_KEEP_PENDING_CHECK
//   実行: npx tsx app/lib/__tests__/action-item-pending-check-keep.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { keepPendingCheckItem, twoStageKindOfSource, aixItemKeepPendingCheckOn } from "../action-item-pending-check-keep";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };

const CREATED = "2026-12-08T01:48:00.000Z";
const NOW = Date.parse("2026-12-08T01:54:00.000Z");
const base = { openAction: "property_check_result", openCreatedAt: CREATED, twoStage: null as string | null, pendingCheck: false, brainPurpose: null as string | null, paused: false, nowMs: NOW };

t("既定 off", aixItemKeepPendingCheckOn({}) === false);
t("env on で on", aixItemKeepPendingCheckOn({ AIX_ITEM_KEEP_PENDING_CHECK: "on" }) === true);
const stageSrc = readFileSync(join(__dirname, "..", "switch-stage.ts"), "utf8");
t("名簿にある（既定 off）", /name: "AIX_ITEM_KEEP_PENDING_CHECK", defaultStage: \{ kind: "off" \}/.test(stageSrc));

// decision_source の読み（本番の実物の文字列）
t("brought_both は確認の2段", twoStageKindOfSource("no_aix:rule:two_stage_promise(brought_both)") === "check");
t("brought_estimate も確認が先", twoStageKindOfSource("no_aix:rule:two_stage_promise(brought_estimate)+two_choice_narrow(brought_estimate_promise)") === "check");
t("check_question は確認の2段", twoStageKindOfSource("no_aix:rule:two_stage_promise(check_question)") === "check");
t("pickup_unless_ack はピックアップ", twoStageKindOfSource("no_aix:rule:two_stage_promise(pickup_unless_ack)") === "pickup");
t("見積だけの2段", twoStageKindOfSource("rule:two_stage_promise(estimate)") === "estimate");
t("work_support は入れない", twoStageKindOfSource("rule:two_stage_promise(work_support)") === null);
t("2段でない出所", twoStageKindOfSource("no_aix:llm+not_pickup_turn") === null && twoStageKindOfSource(null) === null);

// (a) 4e5daff0 型: 1件目の確認の約束の後に画像2件「この2件も」→ 2段の規則が返信に → 閉じない
t("(a) 確認の2段の番は残す", keepPendingCheckItem({ ...base, twoStage: "check" }).why === "two_stage_check_promise");
// (c) 7f73dc32 型: 持ち込みの連投でブレイン自身が返信を選び、目的は確認の約束
t("(c) ブレインの目的が確認の約束なら残す", keepPendingCheckItem({ ...base, brainPurpose: "confirm_promise" }).why === "brain_confirm_promise");
// (b) 7f73dc32 11/21 型: スタッフが確認を約束した直後の読み直し（台帳の確認の約束 未報告）
t("(b) 台帳の確認の約束が未報告なら残す", keepPendingCheckItem({ ...base, pendingCheck: true }).why === "check_promised_unreported");

// 守らない時
t("材料が無ければ閉じる", keepPendingCheckItem(base).why === "no_pending_check");
t("ピックアップの2段なら台帳の約束があっても閉じる（cc5c9d1e 型）", keepPendingCheckItem({ ...base, twoStage: "pickup", pendingCheck: true }).why === "other_two_stage");
t("見積の2段も閉じる", keepPendingCheckItem({ ...base, twoStage: "estimate", pendingCheck: true }).why === "other_two_stage");
t("ピックアップの2段ではブレインの目的でも残さない", keepPendingCheckItem({ ...base, twoStage: "pickup", brainPurpose: "confirm_promise" }).keep === false);
t("ほかの目的（answer）は残さない", keepPendingCheckItem({ ...base, brainPurpose: "answer" }).keep === false);
t("止まった・断ったは取り下げ", keepPendingCheckItem({ ...base, twoStage: "check", paused: true }).why === "paused");
for (const a of ["property_send", "estimate_sheet", "viewing_invite"]) t(`対象外 ${a}`, keepPendingCheckItem({ ...base, openAction: a, twoStage: "check" }).why === "action_out_of_scope");
t("72時間を過ぎたら守らない", keepPendingCheckItem({ ...base, twoStage: "check", nowMs: Date.parse(CREATED) + 73 * 3600 * 1000 }).why === "over_72h");

// 呼び出しの位置: 同じ番の守り（AIX_ITEM_KEEP_SAME_TURN）の後・最後の取り下げの直前
const src = readFileSync(join(__dirname, "..", "aix-action-items.ts"), "utf8");
const iSame = src.indexOf("aixItemKeepSameTurnOn()");
const iKeep = src.indexOf("aixItemKeepPendingCheckOn()");
const iDismiss = src.indexOf('dismissed_reason: "brain_no_aix"');
t("呼び出しは同じ番の守りの後・取り下げの前", iSame > 0 && iKeep > iSame && iKeep < iDismiss);
t("meta の材料を読む", /meta\.pending_check/.test(src) && /meta\.two_stage \?\? twoStageKindOfSource\(meta\.decision_source\)/.test(src) && /meta\.judge_basis\?\.purpose/.test(src));

// brain-core: 新しい行を足さず、既存の pending_pickup の行の末尾に pending_check（申込以降は付けない）
const bc = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
t("brain-core は pending_pickup の行の末尾で pending_check を渡す", /pending_pickup: \(!farMoveIn && pendingPickup\.pending\) \|\| undefined, pending_check: \(brainLedger\.facts\.confirmationPromisedUnfulfilled && !isPostApplyStatus\(convStatus\)\) \|\| undefined,/.test(bc));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
