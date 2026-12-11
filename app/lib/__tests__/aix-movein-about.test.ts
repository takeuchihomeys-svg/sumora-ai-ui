// npx tsx app/lib/__tests__/aix-movein-about.test.ts
// 2026-12-11 竹内さん（58ae93f3・AIX_MOVEIN_ABOUT_PICKER 既定 off）: 退去予定でない物件の入居日の問い → AIX【物件確認した→物件について→入居日について】を直接
import assert from "node:assert/strict";
import { moveInScenePattern, moveInAboutDirect, keepMoveInAboutOverBrain, moveInAboutPromptNote, moveInAboutMarks } from "../aix-movein-about";
import { detectAixSceneEvidence } from "../aix-scene-evidence";
import { sceneSafetyRow } from "../aix-reply-set";
import { normalizeBrainCheckPattern, resolveCheckKindWithBrain } from "../brain-check-pattern";
import { propertyCheckKindFor } from "../aix-taxonomy";
import { buildSceneEvidencePromptText, resolveBrainCheckPattern } from "../brain-aix-feedback";
import { resolveTwoStageOrDirect, type TwoStageInput } from "../two-stage";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const ON = { AIX_MOVEIN_ABOUT_PICKER: "on" };
const setOn = (on: boolean) => { if (on) process.env.AIX_MOVEIN_ABOUT_PICKER = "on"; else delete process.env.AIX_MOVEIN_ABOUT_PICKER; };

// 実物（58ae93f3・12/11 14:27 JST）の文
const REAL = "ここの場合いつ頃入居になりますか？？";
const input = (status?: "move_out_scheduled" | "unknown") => ({ latestCustomerTurn: REAL, hasCustomerImage: false, sentPropertyCount: 3, propertyStatus: status });

// ── 純関数 ──
t("off（既定）は今まで通り mgmt_move_in・after_confirm", () => assert.deepEqual(moveInScenePattern("unknown", {}), { checkPattern: "mgmt_move_in", timing: "after_confirm" }));
t("on・退去予定でない → about_move_in・now", () => assert.deepEqual(moveInScenePattern("unknown", ON), { checkPattern: "about_move_in", timing: "now" }));
t("on・状態なし（null）も退去予定でない扱い", () => assert.equal(moveInScenePattern(null, ON).checkPattern, "about_move_in"));
t("on でも退去予定は今まで通り（推測で変えない）", () => assert.deepEqual(moveInScenePattern("move_out_scheduled", ON), { checkPattern: "mgmt_move_in", timing: "after_confirm" }));

const DIRECT = { moveInAbout: true, coreSource: "rule:two_stage_promise(check_question)" };
t("2段の直接: on・check_question → 直接", () => assert.equal(moveInAboutDirect(DIRECT, ON), true));
t("2段の直接: on・check → 直接", () => assert.equal(moveInAboutDirect({ ...DIRECT, coreSource: "rule:two_stage_promise(check)" }, ON), true));
t("2段の直接: off は直接にしない", () => assert.equal(moveInAboutDirect(DIRECT, {}), false));
t("2段の直接: 場面が about_move_in でない番はしない", () => assert.equal(moveInAboutDirect({ ...DIRECT, moveInAbout: false }, ON), false));
for (const src of ["viewing_check", "room_photo_shoot", "brought_both", "work_support", "pickup", "estimate"]) {
  t(`2段の直接: 別の約束（${src}）はしない`, () => assert.equal(moveInAboutDirect({ ...DIRECT, coreSource: `rule:two_stage_promise(${src})` }, ON), false));
}
t("2段の直接: 初回はしない", () => assert.equal(moveInAboutDirect({ ...DIRECT, firstContact: true }, ON), false));
t("2段の直接: 申込以降はしない", () => assert.equal(moveInAboutDirect({ ...DIRECT, postApply: true }, ON), false));
t("2段の直接: 持ち込みはしない（募集状況の確認が先）", () => assert.equal(moveInAboutDirect({ ...DIRECT, broughtCount: 1 }, ON), false));

t("ブレインの値: 証拠 about_move_in・ブレイン mgmt_move_in → 証拠", () => assert.equal(keepMoveInAboutOverBrain("about_move_in", "mgmt_move_in", ON), true));
t("ブレインの値: 証拠 about_move_in・ブレイン値なし → 証拠", () => assert.equal(keepMoveInAboutOverBrain("about_move_in", null, ON), true));
t("ブレインの値: ブレインが募集状況（availability）→ ブレインのまま", () => assert.equal(keepMoveInAboutOverBrain("about_move_in", "availability", ON), false));
t("ブレインの値: 証拠が mgmt_move_in → 触らない", () => assert.equal(keepMoveInAboutOverBrain("mgmt_move_in", "mgmt_move_in", ON), false));
t("ブレインの値: off は触らない", () => assert.equal(keepMoveInAboutOverBrain("about_move_in", "mgmt_move_in", {}), false));

t("プロンプトの1文: off は空", () => assert.equal(moveInAboutPromptNote("about_move_in", {}), ""));
t("プロンプトの1文: on・about_move_in だけ", () => { assert.ok(/check_pattern=about_move_in/.test(moveInAboutPromptNote("about_move_in", ON)) && /クリーニング/.test(moveInAboutPromptNote("about_move_in", ON))); assert.equal(moveInAboutPromptNote("mgmt_move_in", ON), ""); });
t("印: about_move_in の番だけ", () => { assert.deepEqual(moveInAboutMarks({ checkPattern: "about_move_in" }), { movein_about: 1 }); assert.deepEqual(moveInAboutMarks({ checkPattern: "mgmt_move_in" }), {}); assert.deepEqual(moveInAboutMarks(null), {}); });

// ── つなぎ（実物の文で端から端まで） ──
setOn(false);
const offEv = detectAixSceneEvidence(input("unknown"));
t("off: 実物の文は今まで通り S2・mgmt_move_in・after_confirm", () => { assert.equal(offEv?.scene, "S2_move_in"); assert.equal(offEv?.checkPattern, "mgmt_move_in"); assert.equal(offEv?.timing, "after_confirm"); });
const offRow = sceneSafetyRow("property_check_result", null, input("unknown"), offEv);
t("off: 行は約束の橋渡しのまま", () => { assert.equal(offRow.timing, "after_confirm"); assert.ok(offRow.bridge); });
t("off: プロンプトの文に決定の1文が出ない", () => assert.ok(!/竹内さんの決定（12\/11）/.test(buildSceneEvidencePromptText(offEv, [], false))));
t("off: ブレインの値 about_move_in は読まない", () => assert.equal(normalizeBrainCheckPattern("about_move_in"), null));
t("off: 印なし", () => assert.deepEqual(moveInAboutMarks(offEv), {}));

setOn(true);
try {
  const ev = detectAixSceneEvidence(input("unknown"));
  t("on: 実物の文は S2・about_move_in・now", () => { assert.equal(ev?.scene, "S2_move_in"); assert.equal(ev?.checkPattern, "about_move_in"); assert.equal(ev?.timing, "now"); });
  const vac = detectAixSceneEvidence(input("move_out_scheduled"));
  t("on: 退去予定の物件は今まで通り mgmt_move_in・after_confirm", () => { assert.equal(vac?.checkPattern, "mgmt_move_in"); assert.equal(vac?.timing, "after_confirm"); });
  const row = sceneSafetyRow("property_check_result", "about_move_in", input("unknown"), ev);
  const rowBrain = sceneSafetyRow("property_check_result", "about_move_in", input("unknown"), null);
  t("on: 証拠なしでブレインが about_move_in の時も now・橋渡しなし", () => { assert.equal(rowBrain.timing, "now"); assert.equal(rowBrain.bridge, null); });
  t("on: 行は now・橋渡しなし・ラベルは物件について→入居日について", () => { assert.equal(row.timing, "now"); assert.equal(row.bridge, null); assert.ok(/物件について→入居日について/.test(row.label)); });
  t("on: プロンプトに決定の1文", () => assert.ok(/竹内さんの決定（12\/11）/.test(buildSceneEvidencePromptText(ev, [], false))));
  t("on: ブレインの値 about_move_in を読む", () => assert.equal(normalizeBrainCheckPattern("about_move_in"), "about_move_in"));
  const kind = propertyCheckKindFor("about_move_in");
  t("ボタンは 物件について（確認した（条件・交渉）ではない）", () => { assert.equal(kind?.check_pattern, "about_move_in"); assert.notEqual(kind?.ui_button, "確認した（条件・交渉）"); });
  const rule = resolveBrainCheckPattern("property_check_result", ev, null, REAL);
  t("on: 決まりの細目は about_move_in", () => assert.equal(rule?.check_pattern, "about_move_in"));
  t("on: ブレインが mgmt_move_in と言っても about_move_in", () => assert.equal(resolveCheckKindWithBrain({ finalAix: "property_check_result", brainValue: "mgmt_move_in", ruleKind: rule, ruleDecided: false }).kind?.check_pattern, "about_move_in"));
  t("on: ブレインが募集状況と言った時はブレイン", () => assert.notEqual(resolveCheckKindWithBrain({ finalAix: "property_check_result", brainValue: "availability", ruleKind: rule, ruleDecided: false }).kind?.check_pattern, "about_move_in"));
  t("on: 印あり", () => assert.deepEqual(moveInAboutMarks(ev), { movein_about: 1 }));

  // 2段: 本番の外れと同じ出所（check_question）→ AIX 直接
  const ts: TwoStageInput = { finalAix: "property_check_result", decisionSource: "llm", pickupReady: false, postApply: false, customerText: REAL, ackOnly: false, hourJst: 14, moveInAbout: true };
  const r = resolveTwoStageOrDirect(ts);
  t("on: 2段の確認の約束にせず AIX 直接（property_check_result）", () => { assert.equal(r.direct, "property_check_result"); assert.equal(r.verdict, null); assert.ok(/two_stage_promise\(check/.test(r.coreSource ?? "")); });
  const rNight = resolveTwoStageOrDirect({ ...ts, hourJst: 21 });
  t("on: 夜でも直接（管理会社に聞く事ではない）", () => assert.equal(rNight.direct, "property_check_result"));
  const rNot = resolveTwoStageOrDirect({ ...ts, moveInAbout: false });
  t("場面が about_move_in でない番は今まで通り（2段の約束）", () => assert.ok(rNot.verdict && !rNot.direct));
  const rFirst = resolveTwoStageOrDirect({ ...ts, firstContact: true });
  t("初回は今まで通り", () => assert.notEqual(rFirst.direct, "property_check_result"));
} finally { setOn(false); }

// off の時の2段は今まで通り（moveInAbout が真でも）
const offTs = resolveTwoStageOrDirect({ finalAix: "property_check_result", decisionSource: "llm", pickupReady: false, postApply: false, customerText: REAL, ackOnly: false, hourJst: 14, moveInAbout: true });
const offTsBase = resolveTwoStageOrDirect({ finalAix: "property_check_result", decisionSource: "llm", pickupReady: false, postApply: false, customerText: REAL, ackOnly: false, hourJst: 14 });
t("off: 2段の答えは moveInAbout の有無で同じ", () => assert.deepEqual(offTs, offTsBase));

console.log(`\n${n} passed`);
