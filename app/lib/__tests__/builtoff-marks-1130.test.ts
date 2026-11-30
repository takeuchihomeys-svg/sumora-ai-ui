// app/lib/__tests__/builtoff-marks-1130.test.ts — built_off の印だけ足した分（2026-11-30 作業員A・統括役の決め・中身は変えない）
//   ブレインの段で印が無かった部品と、辞書の印が推定だけだった部品に material_marks の印を足した。印は表（SWITCH_TARGET_MARK・部品の表）とそろう事を見る
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SWITCH_TARGET_MARK } from "../../../scripts/lib/exam-snapshot-need";
import { OWN_ROWS } from "../conductor-ownership";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");

const MARKS: Array<[string, string, RegExp]> = [
  ["BRAIN_MATERIAL_FETCH", "material_fetch_got", /material_fetch_got: got/],
  ["CONTRACT_TERMS_PET_CLEANING", "contract_pet_cleaning", /materialMarks\.contract_pet_cleaning = 1/],
  ["SEND_COMBO_TABLE", "send_combo", /send_combo: 1 \}/],
  ["APPLY_ROUTE_ACK_SETUP_NOT_TODAY", "route_ack_setup_not_today", /選び直し:ack_setup_not_today"\)\) materialMarks\.route_ack_setup_not_today = 1/],
  ["APPLY_ROUTE_GREETING_SENT_SKIP", "route_greeting_sent_skip", /選び直し:greeting_sent_today"\)\) materialMarks\.route_greeting_sent_skip = 1/],
  ["VIEWING_LAPSED_BRANCH", "route_lapsed_viewing", /"内覧後・実施の記録なし"\)\) materialMarks\.route_lapsed_viewing = 1/],
  ["CONDUCTOR_FOCUS_GUARD", "focus_guard", /cf\.focusGuardOn\(\)\) materialMarks\.focus_guard = 1/],
  ["BRAIN_OPENER_SCHEMA", "opener_schema", /BRAIN_OPENER_SCHEMA \?\? ""\)\.toLowerCase\(\) === "on" && normalizeBrainOpener\(parsed\.reply_opener\)\) materialMarks\.opener_schema = 1/],
  ["BRAIN_ROUTE_TYPE_MATERIAL", "route_type_material", /if \(routeTypeText\) materialMarks\.route_type_material/],
  ["FIRST_CONTACT_SELF_SEND_REPLY", "first_contact_self_send", /if \(selfSendReply\) \{ materialMarks\.first_contact_self_send = 1/],
  ["BRAIN_FAST_SLOW", "fast_slow", /materialMarks\.fast_slow = fastSlow\.level === "hard" \? 2 : 1/],
  ["BRAIN_SCREENSHOT_SPEAKER", "screenshot_speaker", /if \(speakerTag\) screenshotSpeakerMarkN\+\+/],
  ["CHECK_RESULT_STATE", "check_result_state", /if \(checkResultStateLine\) materialMarks\.check_result_state/],
  ["ROUTE_SUBSTATE_ALSO_AT", "substate_also_at", /substate_also_at: 1/],
  ["ACK_FORM_COUNT_WITH_AIX", "ack_form_count_aix", /if \(ackLine && ackFormCountWithAixOn\(\)\) materialMarks\.ack_form_count_aix = 1/],
  ["BRIEF_READ_EXTRA", "brief_read_extra", /brief_read_extra: exN/],
  ["SIP_JUDGE", "pickup_why_sip", /materialMarks\.pickup_why_sip = fromSip/],
];
for (const [sw, mk, re] of MARKS) {
  t(`${sw}: ブレインに印 ${mk}`, re.test(src));
  t(`${sw}: SWITCH_TARGET_MARK`, SWITCH_TARGET_MARK[sw] === mk, SWITCH_TARGET_MARK[sw]);
  t(`${sw}: 部品の表`, OWN_ROWS.some((r) => r.mark === mk), mk);
}
// 中身は変えない: 確認の結果の状態の行は前と同じ足し方（off の時は空）
t("確認の結果の文は前と同じ足し方", src.includes("const checkResultStateLine = checkResultStateOn() ? checkResultStateText(checkResultState(allTasks)) : \"\";") && src.includes("+ checkResultStateLine;"));
// 話し手の札の数は札の関数より前で宣言（使う前に宣言）
t("話し手の数の宣言は使う所より前", src.indexOf("let screenshotSpeakerMarkN = 0") < src.indexOf("screenshotSpeakerMarkN++"));
console.log(`builtoff-marks-1130: ${pass} 通過 / ${fail} 失敗`);
if (fail) process.exit(1);
