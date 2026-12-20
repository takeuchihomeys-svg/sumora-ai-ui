// 実行: npx tsx app/lib/__tests__/aix-check-direct.test.ts（決定論・LLM/DB なし・文は作った物）
// 2026-12-02 作業員A（竹内さんの決め 12/02 昼・AIX_CHECK_DIRECT_NOW）: 二人入居・ライフライン・入居者の条件は約束を挟まずすぐ AIX
import { aixCheckDirectNowOn, checkDirectRow, CHECK_DIRECT_PATTERNS } from "../aix-check-direct";
import { sceneSafetyRow } from "../aix-reply-set";
import { detectAixSceneEvidence } from "../aix-scene-evidence";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log("  OK ", name); } else { fail++; console.log("  NG ", name); } };
const ON = { AIX_CHECK_DIRECT_NOW: "on" };
t("既定 off", !aixCheckDirectNowOn({}) && aixCheckDirectNowOn(ON));
t("当てるのは 二人入居・ライフライン・入居者の条件（代理契約・保証会社・申込の状況は今まで通り）", ["mgmt_two_person", "mgmt_lifeline", "mgmt_occupant"].every((p) => CHECK_DIRECT_PATTERNS.has(p)) && !CHECK_DIRECT_PATTERNS.has("mgmt_proxy") && !CHECK_DIRECT_PATTERNS.has("mgmt_guarantor") && !CHECK_DIRECT_PATTERNS.has("mgmt_application_status"));
const row: { timing: "now" | "after_confirm"; bridge: string | null; urgency: string } = { timing: "after_confirm", bridge: "確認させて頂きます！！", urgency: "15分以内に橋渡し" };
t("off は同じ行", checkDirectRow(row, "mgmt_two_person", {}) === row);
const r2 = checkDirectRow(row, "mgmt_two_person", ON);
t("on: 二人入居は timing now・橋渡しの文なし", r2.timing === "now" && r2.bridge === null && /返信を挟まず/.test(r2.urgency));
t("on でも代理契約の交渉は今まで通り", checkDirectRow(row, "mgmt_proxy", ON) === row);
// sceneSafetyRow の戻りで当たる（process.env で on にして確かめる）
const o = { latestCustomerTurn: "このお部屋二人入居できますか？", hasCustomerImage: false, sentPropertyCount: 1 };
const before = sceneSafetyRow("property_check_result", "mgmt_two_person", o, detectAixSceneEvidence(o));
process.env.AIX_CHECK_DIRECT_NOW = "on";
const after = sceneSafetyRow("property_check_result", "mgmt_two_person", o, detectAixSceneEvidence(o));
delete process.env.AIX_CHECK_DIRECT_NOW;
t("場面の行: off は今まで通り（確認宣言→後で AIX）", before.timing === "after_confirm");
t("場面の行: on で二人入居はすぐ AIX（timing now・橋渡しなし）・ボタンは確認した（条件・交渉）", after.timing === "now" && after.bridge === null && after.check_pattern === "mgmt_two_person");
console.log(`aix-check-direct: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
