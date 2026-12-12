// 実行: npx tsx app/lib/__tests__/viewing-ack-date-close.test.ts
// 2026-12-13 作業員W1: 内覧が決まった後の了承の締めに日付（VIEWING_ACK_DATE_CLOSE・竹内さんの決め b9c483c5・②c）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { viewingAckDateCloseOn, viewingAckDateCloseOf, viewingAckTpoLabel } from "../viewing-ack-date-close";
import { closeOnlyShape } from "../ack-form-takeuchi";
import { renderTurnContractNote, type TurnContract } from "../turn-contract";
import { resolveViewingScheduled } from "../done-state";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }
type Appt = NonNullable<Parameters<typeof viewingAckDateCloseOf>[0]["appointment"]>;
const appt = (day: Appt["day"], dateMD: string | null, time: string | null = "13:00"): Appt => ({ dateMD, time, place: "現地エントランス", day, sentAt: "2026-12-03T02:29:00Z" });
const meet = { scheduled: true, source: "meeting_place" as const };

console.log("スイッチ");
t("既定 off", viewingAckDateCloseOn({}) === false);
t("=on で on", viewingAckDateCloseOn({ VIEWING_ACK_DATE_CLOSE: "on" }) === true);
t("段階の名簿に既定 off", /\{ name: "VIEWING_ACK_DATE_CLOSE", defaultStage: \{ kind: "off" \} \}/.test(readFileSync(join(__dirname, "..", "switch-stage.ts"), "utf8")));

console.log("実物の了承（36bb96d9 12/03「宜しくお願いします」・fff5b6a3 12/04「よろしくお願いします🙇🏻‍♀️⸒⸒」）");
// 36bb96d9: 12/03 に「12/5 13:00 ライオンズマンション江戸堀第2 704号室 現地エントランス」→ お客様「宜しくお願いします」（12/03 なので 12/5 は先）
t("それより先 → 「12/5は何卒…」", viewingAckDateCloseOf({ appointment: appt("later", "12/5"), scheduled: meet, customerText: "宜しくお願いします" }) === "12/5は何卒よろしくお願い致します！！");
// 36bb96d9 12/04「宜しくお願いします」（翌日 12/5）
t("明日 → 「明日何卒…」", viewingAckDateCloseOf({ appointment: appt("tomorrow", "12/5"), scheduled: meet, customerText: "宜しくお願いします" }) === "明日何卒よろしくお願い致します！！");
t("今日 → 「本日何卒…」", viewingAckDateCloseOf({ appointment: appt("today", "12/8"), scheduled: meet, customerText: "宜しくお願いします" }) === "本日何卒よろしくお願い致します！！");
// fff5b6a3 12/08 当日の朝「かしこまりました、よろしくお願いします！」は今の短い了承の網（isWholeShortAck）の外＝広げていない（既存の viewingAppointmentAckNote と同じ網）
t("「かしこまりました、よろしく…」は今の網の外のまま", viewingAckDateCloseOf({ appointment: appt("today", "12/8"), scheduled: meet, customerText: "かしこまりました、よろしくお願いします！" }) === null);
t("絵文字つきの了承も", viewingAckDateCloseOf({ appointment: appt("later", "12/8"), scheduled: meet, customerText: "よろしくお願いします🙇🏻‍♀️⸒⸒" }) === "12/8は何卒よろしくお願い致します！！");

console.log("過ぎた後・決まっていない・了承でない → null（今の締め）");
const now = Date.parse("2026-12-08T05:30:00Z"); // JST 14:30（13:00 から 90分）
const passed = resolveViewingScheduled({ appointment: appt("today", "12/8", "13:00"), viewingDone: null, thread: null, customerText: "ありがとうございました！", nowMs: now });
t("当日 60分過ぎは resolveViewingScheduled が外す", passed.scheduled === false);
t("→ 「本日」とも「明日」とも書かない", viewingAckDateCloseOf({ appointment: appt("today", "12/8", "13:00"), scheduled: passed, customerText: "ありがとうございました！" }) === null);
t("前日以前（台帳が null）", viewingAckDateCloseOf({ appointment: null, scheduled: { scheduled: false, source: null }, customerText: "宜しくお願いします" }) === null);
t("日付が読めない（unknown）", viewingAckDateCloseOf({ appointment: appt("unknown", null), scheduled: meet, customerText: "宜しくお願いします" }) === null);
t("待ち合わせ前（customer_accepted）は書かない（竹内さん 9/30）", viewingAckDateCloseOf({ appointment: appt("later", "12/5"), scheduled: { scheduled: true, source: "customer_accepted" }, customerText: "その時間帯でお願いいたします" }) === null);
t("了承だけでない（問い）", viewingAckDateCloseOf({ appointment: appt("tomorrow", "12/5"), scheduled: meet, customerText: "当日は駐車場ありますか？" }) === null);
t("リスケ（別日でお願いします）", viewingAckDateCloseOf({ appointment: appt("tomorrow", "12/5"), scheduled: meet, customerText: "すみません、別日でお願いします" }) === null);

console.log("本質の形（closeOnlyShape・turn-contract）");
t("締めが無い時は今の形のまま", closeOnlyShape({}) === closeOnlyShape({}, null) && /はい😊！！⏎何卒よろしくお願い致します！！/.test(closeOnlyShape({})));
t("締めがある時は日付つきの締め", /はい😊！！⏎12\/5は何卒よろしくお願い致します！！/.test(closeOnlyShape({}, "12/5は何卒よろしくお願い致します！！")) && /b9c483c5/.test(closeOnlyShape({}, "12/5は何卒よろしくお願い致します！！")));
const base: TurnContract = { asks: [], leadWith: null, closeOnly: true, mustNot: [], proposals: [], alreadySaid: [], settled: [], feeling: { kind: null, acknowledge: false }, humanChecks: [], source: "brain" };
const off = renderTurnContractNote(base);
const on = renderTurnContractNote({ ...base, viewingClose: "明日何卒よろしくお願い致します！！" });
t("off: 「日付を言い直さない」のまま", off.includes("前にした約束・予定・日付を言い直さない") && !off.includes("明日何卒"));
t("on: 日付の締めを書け・日付を言い直すなと並べない", on.includes("明日何卒よろしくお願い致します！！") && on.includes("決まっている内覧の日の締めだけは書く") && !on.includes("予定・日付を言い直さない"));

console.log("場面の札・配線");
t("札は締めをそのまま渡す", viewingAckTpoLabel("本日何卒よろしくお願い致します！！").includes("「本日何卒よろしくお願い致します！！」"));
const route = readFileSync(join(__dirname, "..", "..", "api", "generate-reply", "route.ts"), "utf8");
const iV = route.indexOf("if (viewingAckDateClose) return viewingAckTpoLabel(viewingAckDateClose);");
const iG = route.indexOf('if (isGratitudeReplyTPO) return "感謝返し');
const iS = route.indexOf("if (shortAckPromise && !staffPromisedPickupForLabel && !estimatePromised) return");
t("札: 決まった内覧の了承は短い了承・感謝返しより先", iV > 0 && iV < iS && iV < iG);
t("本質へ: tcBuilt.viewingClose", route.includes("if (viewingAckDateClose) tcBuilt.viewingClose = viewingAckDateClose;"));
t("スイッチを見る", route.includes("!viewingAckDateCloseOn() ? null"));
t("brain-core は触らない", !readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").includes("VIEWING_ACK_DATE_CLOSE"));

console.log(`viewing-ack-date-close: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
