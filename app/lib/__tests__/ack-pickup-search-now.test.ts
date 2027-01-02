// 実行: npx tsx app/lib/__tests__/ack-pickup-search-now.test.ts（決定論・LLM/DB なし）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ackPickupSearchNow, ackPickupSearchNowOn, ackPickupSearchNowLine, ackPickupSearchNowFor } from "../ack-pickup-search-now";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log("  OK ", name); } else { fail++; console.log("  NG ", name); } };
t("既定 off・on で読む", !ackPickupSearchNowOn({}) && ackPickupSearchNowOn({ ACK_PICKUP_SEARCH_NOW: "on" }));
t("3つそろい（①②＝ackAfterPickup・③条件）で読む", ackPickupSearchNow({ ackAfterPickup: true, condReady: true }));
t("条件がそろっていない・分からない時は読まない", !ackPickupSearchNow({ ackAfterPickup: true, condReady: false }) && !ackPickupSearchNow({ ackAfterPickup: true, condReady: null }));
t("お礼だけの番でない・探す約束が無い（ackAfterPickup false）は読まない", !ackPickupSearchNow({ ackAfterPickup: false, condReady: true }));
t("1行は候補の数で決めない事と AIX の種類を言う", /候補が無くても/.test(ackPickupSearchNowLine()) && /property_send/.test(ackPickupSearchNowLine()));
// 配線: 候補0件の時だけ・4-3 の下げの口の中（BRAIN_DEMOTE_TWO_STAGE=off なら効かない）
const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").replace(/\r\n/g, "\n");
t("口: 候補がある・決定 C の番でない・off は false", !ackPickupSearchNowFor({ readyNow: true, ackAfterPickup: true, condReady: () => true }, { ACK_PICKUP_SEARCH_NOW: "on" }) && !ackPickupSearchNowFor({ readyNow: false, ackAfterPickup: false, condReady: () => true }, { ACK_PICKUP_SEARCH_NOW: "on" }) && !ackPickupSearchNowFor({ readyNow: false, ackAfterPickup: true, condReady: () => true }, {}));
t("口: 候補0件・決定 C の番・条件そろい・on で true", ackPickupSearchNowFor({ readyNow: false, ackAfterPickup: true, condReady: () => true }, { ACK_PICKUP_SEARCH_NOW: "on" }));
t("配線: 候補0件の番だけ1行を差し替える", /ackPickupSearchNowRec = \(await import\("@\/app\/lib\/ack-pickup-search-now"\)\)\.ackPickupSearchNowFor\(\{ readyNow, ackAfterPickup: aixSetNow\.pickupOr\(ackAfterPickupNow\)/.test(src) && /ackPickupSearchNowRec \? \(await import\("@\/app\/lib\/ack-pickup-search-now"\)\)\.ackPickupSearchNowLine\(aixSetNow\.pickup\) : pickupReadyMaterialLine/.test(src));
t("2027-01-02（#2307）: 条件が揃っていない時の1行は「そろっている」と言わない・今ある条件で探す", !/そろっている/.test(ackPickupSearchNowLine(true)) && /今ある条件で/.test(ackPickupSearchNowLine(true)) && /property_send/.test(ackPickupSearchNowLine(true)) && ackPickupSearchNowLine(false) === ackPickupSearchNowLine());
t("配線: 4-3 の下げの条件に並べる", /pickupReadyForChoice === true \|\| ackPickupSearchNowRec/.test(src));
t("配線: 印 ack_pickup_search_now", /materialMarks\.ack_pickup_search_now = 1/.test(src));
console.log(`ack-pickup-search-now: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
