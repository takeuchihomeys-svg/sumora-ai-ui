// app/lib/__tests__/aix-set-ack.test.ts — 「AIX をセットした後のお礼・了承だけの番」の材料・印・守り（台帳 #2307・スイッチ AIX_SET_ACK_TURN 既定 off）
//   実行: npx tsx app/lib/__tests__/aix-set-ack.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { aixSetNowOf } from "../aix-set-ack";
import { staffPromiseMaterialLine } from "../override-demote";
import { promiseOnlyFollow } from "../aix-follows-contract";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, got?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name} ${got === undefined ? "" : JSON.stringify(got)}`); } };
const ON = { AIX_SET_ACK_TURN: "on" }, OFF = {};
const talk = (c: string, s: string) => [{ sender: "customer", text: c }, { sender: "staff", text: s }, { sender: "customer", text: "お願いできますか？" }];
const THX = "ありがとうございます！よろしくお願いします";
const PICK = talk(THX, "条件に合うお部屋をピックアップしてお送りさせて頂きます！！");
const CHECK = talk(THX, "募集状況を管理会社に確認させて頂きます！！");
const EST = talk(THX, "御見積書を作成してお送りさせて頂きます！！");
const BOTH = talk(THX, "募集状況を管理会社に確認させて頂きます！！\n御見積書を作成してお送りさせて頂きます！！");
const wrote = () => ({ yes: true, why: "書き換える" });

// off・この番でない・申込以降は、どの値も今までと同じ
for (const [name, n] of [
  ["off", aixSetNowOf(PICK, false, OFF)],
  ["on でも問いの番", aixSetNowOf(talk("ありがとうございます！初期費用はいくらですか？", "募集状況を管理会社に確認させて頂きます！！"), false, ON)],
  ["on でも申込以降", aixSetNowOf(CHECK, true, ON)],
  ["on でも会話が空", aixSetNowOf([], false, ON)],
  ["壊れた入力でも投げない", aixSetNowOf(null as unknown as [], false, ON)],
] as const) {
  t(`${name}: 値は今までと同じ`, n.line === "" && !n.on && !n.pickup && !n.keeps("property_send") && !n.keeps("property_check_result") && n.or(false) === false && n.or(true) === true && n.pickupOr(false) === false && n.pickupOr(true) === true
    && n.clean("あ（ただしピックアップの約束の直後のお礼・了承だけの番は、竹内さんの決定 C で返信＝物件の AIX はその後）") !== "あ" && n.source("property_check_result", "llm") === "llm" && n.guard("property_send", wrote).yes === true, n);
}
t("印 aix_set_ack は off でもこの番なら立つ・1行の字数は立たない", JSON.stringify(aixSetNowOf(PICK, false, OFF).marks) === '{"aix_set_ack":1}');
t("この番でない時は印も立たない", JSON.stringify(aixSetNowOf(talk("初期費用はいくらですか？", "募集状況を管理会社に確認させて頂きます！！"), false, ON).marks) === "{}");

// on: 材料の1行
{ const n = aixSetNowOf(PICK, false, ON);
  t("探す約束: 1行・印・今ある条件で", n.on && n.pickup && n.line.startsWith("\n\n【今の番（竹内さんの決め") && n.line.includes("property_send") && n.line.includes("今ある条件で探して送る") && n.line.includes("返信の下書きは作らない") && n.marks.aix_set_ack === 1 && n.marks.aix_set_ack_line === n.line.length, n.line);
  t("探す約束: 物件の AIX だけを守る", n.keeps("property_send") && n.keeps("property_recommendation") && !n.keeps("property_check_result") && !n.keeps("estimate_sheet") && !n.keeps(null) && !n.keeps(""));
  t("探す約束: or・pickupOr は true", n.or(false) && n.pickupOr(false)); }
{ const n = aixSetNowOf(CHECK, false, ON);
  t("確認の約束: 1行は物件確認した・条件の字は入らない", n.on && !n.pickup && n.line.includes("property_check_result") && !n.line.includes("今ある条件で") && !n.line.includes("property_send"), n.line);
  t("確認の約束: 物件確認した・内覧調整を守る・探す側は変えない", n.keeps("property_check_result") && n.keeps("viewing_invite") && !n.keeps("property_send") && n.pickupOr(false) === false && n.or(false) === true);
  t("守る AIX は書き換えの判定をしない・違う AIX は今まで通り", n.guard("property_check_result", wrote).yes === false && n.guard("meeting_place", wrote).yes === true); }
{ const n = aixSetNowOf(EST, false, ON);
  t("見積の約束: 見積書送るを守る（返信への書き換えを止める）", n.line.includes("estimate_sheet") && n.guard("estimate_sheet", wrote).yes === false); }
{ const n = aixSetNowOf(BOTH, false, ON);
  t("確認と見積の両方: 物件確認した に御見積書も一緒に", n.line.includes("御見積書も一緒に") && n.keeps("estimate_sheet") && n.keeps("property_check_result"), n.line); }
// 依頼が約束だけの番を返信に戻す決まり（BRAIN_AIX_FOLLOWS_PROMISE_ONLY・aix-follows-contract ④）が、この番では当たらない
{ const ask = [{ route: "promise", about: "vacancy" }], i = { finalAix: "property_check_result", rawAix: "property_check_result", asks: ask };
  t("④ 依頼が約束だけ＝返信: この番でない時は今まで通り当たる", promiseOnlyFollow({ ...i, decisionSource: aixSetNowOf(CHECK, false, OFF).source("property_check_result", "llm") }));
  t("④ 依頼が約束だけ＝返信: この番は約束を果たす AIX のまま", !promiseOnlyFollow({ ...i, decisionSource: aixSetNowOf(CHECK, false, ON).source("property_check_result", "llm") })); }
// 退役した決定 C の1文（今の本番の材料の字そのもの）を外す
{ const line = staffPromiseMaterialLine({ pickupPromisedUnfulfilled: true }, {});
  t("今の本番の材料に決定 C の1文が入っている（外す相手が本当にある）", line.includes("決定 C で返信"), line);
  const c = aixSetNowOf(PICK, false, ON).clean(line);
  t("on: 決定 C の1文だけが外れる", !c.includes("決定 C") && c.includes("【まだ果たしていないこちらの約束（材料）】") && c.includes("約束を果たす AIX の番"), c); }

// 配線: 同じ見分けを、材料・2段・見積の書き換え・出口の守りの全部に渡している（1つでも外れると番によって答えが割れる）
const root = join(__dirname, "..", "..", ".."), rd = (p: string) => readFileSync(join(root, p), "utf8");
const bc = rd("app/lib/brain-core.ts");
for (const [name, s] of [
  ["見分けは1つ", "aixSetNowOf(typedMessages, isPostApplyStatus(convStatus))"], ["約束の材料の行", "aixSetNow.clean(staffPromiseMaterialLine(brainLedger.facts))"],
  ["探す今の番", "ackAfterPickup: aixSetNow.pickupOr(ackAfterPickupNow)"], ["条件が揃っていない時も", "condReady: () => aixSetNow.pickupOr("], ["材料の1行", "${aixSetNow.line}"], ["印", "...aixSetNow.marks"],
  ["見積の書き換え", "aixSetNow.guard(finalAix, () => estimateToReply("], ["物件の AIX の守り", "given: aixSetNow.pickupOr(ackPickupPathGiven)"], ["約束だけ＝返信の守り", "decisionSource: aixSetNow.source(finalAix, decisionSource)"], ["2段", "aixSetKeep: aixSetNow.keeps(finalAix)"],
] as const) t(`配線: ${name}`, bc.includes(s));
// 名簿6か所（1つでも抜けると、出口の鎖・毎晩の表・朝の数のどこかで見えなくなる）
for (const [p, s] of [
  ["app/lib/switch-stage.ts", "AIX_SET_ACK_TURN"], ["app/lib/conductor-ownership.ts", 'key: "aix_set_ack"'], ["app/lib/part-reach.ts", "aix_set_ack:"],
  ["scripts/lib/exam-snapshot-need.ts", 'AIX_SET_ACK_TURN: "aix_set_ack"'], ["scripts/lib/flow-placement.ts", 'AIX_SET_ACK_TURN: "act"'], ["scripts/lib/conductor-duty.ts", '"aix_set_ack"'],
] as const) t(`名簿: ${p}`, rd(p).includes(s));

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
