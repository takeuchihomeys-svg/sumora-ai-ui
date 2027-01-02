// 実行: npx tsx app/lib/__tests__/prevaix-boundary-v2.test.ts
// 2026-12-13 作業員W1: PREVAIX_BOUNDARY_V2（aix-boundary の旧3行を今の決まりに合わせた V2 の3行・既定 off）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AIX_BOUNDARIES, boundariesFor, boundaryExpect, prevAixBoundaryV2On, aixBoundaryLine, type BoundaryCtx } from "../aix-boundary";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }
const ids = (c: BoundaryCtx) => boundariesFor(c).map((b) => b.id);
const base: BoundaryCtx = { checkScene: null, pickupScene: null, customerAsked: false };

console.log("スイッチ");
t("既定 off", prevAixBoundaryV2On({}) === false);
t("=on で on", prevAixBoundaryV2On({ PREVAIX_BOUNDARY_V2: "on" }) === true);
const ss = readFileSync(join(__dirname, "..", "switch-stage.ts"), "utf8");
t("段階の名簿に既定 off で載っている", /\{ name: "PREVAIX_BOUNDARY_V2", defaultStage: \{ kind: "off" \} \}/.test(ss));

console.log("off は今と同じ（旧3行）");
t("見積の番・まだ AIX なし → prev_none", ids({ ...base, prevAixOn: true, prevAix: "なし", estimateTurn: true, v2On: false }).join() === "estimate_vs_check_prev_none");
t("見積の番・直前 物件確認した → prev_check", ids({ ...base, prevAixOn: true, prevAix: "property_check_result", estimateTurn: true, v2On: false }).join() === "estimate_vs_check_prev_check");
t("探す約束の後のお礼・候補なし → pickup_ack_not_ready", ids({ ...base, pickupScene: "ack_not_ready", v2On: false }).join() === "pickup_ack_not_ready");
t("v2On を渡さない時は env（既定 off）", ids({ ...base, pickupScene: "ack_not_ready" }).join() === "pickup_ack_not_ready");

console.log("on は V2 の3行に替わる");
t("まだ AIX なし → v2_origin", ids({ ...base, prevAixOn: true, prevAix: "なし", estimateTurn: true, v2On: true }).join() === "estimate_vs_check_v2_origin");
t("直前 物件確認した → v2_promise", ids({ ...base, prevAixOn: true, prevAix: "property_check_result", estimateTurn: true, v2On: true }).join() === "estimate_vs_check_v2_promise");
t("候補なしのお礼 → v2_conditions", ids({ ...base, pickupScene: "ack_not_ready", v2On: true }).join() === "pickup_ack_v2_conditions");
t("直前 物件オススメ（prev_recommend）は触らない", ids({ ...base, prevAixOn: true, prevAix: "property_recommendation", estimateTurn: true, v2On: true }).join() === "estimate_vs_check_prev_recommend");
t("候補ありのお礼（pickup_ack_ready）は触らない", ids({ ...base, pickupScene: "ack_ready", v2On: true }).join() === "pickup_ack_ready");
t("PREVAIX が off なら V2 でも見積の行は出ない", ids({ ...base, prevAix: "なし", estimateTurn: true, v2On: true }).length === 0);
t("確認の約束の4行がある番は重ねない", ids({ ...base, checkScene: "ack_wait", prevAixOn: true, prevAix: "なし", estimateTurn: true, v2On: true }).join() === "check_ack_wait");
t("V2 と旧の行が同時に出ない", !ids({ ...base, pickupScene: "ack_not_ready", prevAixOn: true, prevAix: "property_check_result", estimateTurn: true, v2On: true }).some((i) => /prev_none|prev_check|pickup_ack_not_ready/.test(i)));

console.log("行の中身（今の決まりの id と向き）");
const row = (id: string) => AIX_BOUNDARIES.find((b) => b.id === id)!;
t("v2_origin は 9de893ed・44fd05d5 を出所に・送った部屋＝見積書／持ち込み＝確認", /9de893ed/.test(row("estimate_vs_check_v2_origin").source) && /44fd05d5/.test(row("estimate_vs_check_v2_origin").source) && /送った部屋なら 見積書送る/.test(row("estimate_vs_check_v2_origin").take) && /持ち込んだ部屋なら/.test(row("estimate_vs_check_v2_origin").take));
t("v2_promise は a092eb66・確認＋見積は確認が先・見積だけはすぐ見積書", /a092eb66/.test(row("estimate_vs_check_v2_promise").source) && /確認＋見積/.test(row("estimate_vs_check_v2_promise").take) && /見積だけの約束なら/.test(row("estimate_vs_check_v2_promise").take));
t("v2_conditions は 4caa9324・d9dbb756・候補の記録が無くても条件が揃っていなくても AIX", /^竹内さんの決め 4caa9324/.test(row("pickup_ack_v2_conditions").source) && /d9dbb756/.test(row("pickup_ack_v2_conditions").source) && /候補の記録が無くても/.test(row("pickup_ack_v2_conditions").take));
t("材料の1行は『決めるのはあなた』のまま", aixBoundaryLine(boundariesFor({ ...base, pickupScene: "ack_not_ready", v2On: true })).includes("決めるのはあなた"));

console.log("行が言う向き（当ての物差し）");
t("旧 prev_none は事実によらず見積書", boundaryExpect("estimate_vs_check_prev_none", { roomOrigin: "brought" }) === "estimate_sheet");
t("v2_origin: 送った部屋＝見積書・持ち込み＝物件確認した・分からない＝null", boundaryExpect("estimate_vs_check_v2_origin", { roomOrigin: "sent" }) === "estimate_sheet" && boundaryExpect("estimate_vs_check_v2_origin", { roomOrigin: "brought" }) === "property_check_result" && boundaryExpect("estimate_vs_check_v2_origin", {}) === null);
t("旧 prev_check は物件確認した", boundaryExpect("estimate_vs_check_prev_check") === "property_check_result");
t("v2_promise: 確認がまだ＝物件確認した・返した後＝見積書", boundaryExpect("estimate_vs_check_v2_promise", { checkOpen: true }) === "property_check_result" && boundaryExpect("estimate_vs_check_v2_promise", { checkOpen: false }) === "estimate_sheet");
t("旧 pickup_ack_not_ready も物件ピックアップした（12/31 の決め 4caa9324）", boundaryExpect("pickup_ack_not_ready") === "property_send" && row("pickup_ack_not_ready").aix === "property_send" && /4caa9324/.test(row("pickup_ack_not_ready").source));
t("v2_conditions: 条件が揃っていても揃っていなくても物件ピックアップした（12/31 の決め 4caa9324）", boundaryExpect("pickup_ack_v2_conditions", { conditionsReady: true }) === "property_send" && boundaryExpect("pickup_ack_v2_conditions", { conditionsReady: false }) === "property_send");
t("知らない id は null", boundaryExpect("nope") === null);

console.log("brain-core に V2 の行を足していない");
const bc = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
t("brain-core は PREVAIX_BOUNDARY_V2 を読まない（boundariesFor の中で読む）", !bc.includes("PREVAIX_BOUNDARY_V2") && !bc.includes("prevAixBoundaryV2On"));

console.log(`prevaix-boundary-v2: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
