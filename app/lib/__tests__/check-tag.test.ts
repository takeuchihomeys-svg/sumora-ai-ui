// npx tsx app/lib/__tests__/check-tag.test.ts
// 2026-12-10 作業員F（竹内さん「それでおねがい」・確認の札）。会話は本番の実物 f9ec0b0d 10/22（猫可の部屋の募集状況の確認の約束 → お礼 → 106分後に手打ちの結果）
import assert from "node:assert/strict";
import { buildActionLedger, type LedgerMessage } from "../action-ledger";
import { checkTagDigest, checkTagDigestStr, checkTagLine, checkTagMarkInto, checkTagOf } from "../check-tag";
import { brainDecisionDigestExtra } from "../brain-decision-ledger";
import { overdueNudgeLineFor } from "../overdue-nudge-line";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const ON = { BRAIN_CHECK_RESULT_TURN: "on" };

const base: LedgerMessage[] = [
  { sender: "staff", createdAt: "2026-10-22T04:07:13Z", text: "はい！！ お手隙の際にご査収ください😊！！ お気に召されましたらお部屋のご案内も手配させていただきます😌！！ 気になる点御座いましたらお気軽にお知らせください！！" },
  { sender: "customer", createdAt: "2026-10-22T04:23:35Z", text: "エステムコート谷町九丁目は猫OKな部屋空きありますか？" },
  { sender: "staff", createdAt: "2026-10-22T04:24:46Z", text: "かしこまりました！！ エステムコート谷町九丁目の猫可のお部屋の募集状況確認させて頂きます！！ 確認出来次第ご連絡させて頂きます！！" },
  { sender: "customer", createdAt: "2026-10-22T04:25:02Z", text: "有難うございます！ よろしくお願いいたします(よろしくお願いします)" },
];
const result: LedgerMessage = { sender: "staff", createdAt: "2026-10-22T06:11:25Z", text: "エステムコート谷町9丁目管理会社に交渉させていただきましたが小型犬の飼育のみ可能な多部屋とのご返事でした！！ お手隙の際にご確認ください！！" };
const nowAck = Date.parse("2026-10-22T04:26:00Z");

t("約束の直後のお礼の番: 札は open（約束から1時間以内）", () => {
  const tag = buildActionLedger({ messages: base, lastCustomerAt: "2026-10-22T04:25:02Z", now: nowAck }).facts.checkTag!;
  assert.equal(tag.state, "open");
  assert.equal(tag.promisedAt, "2026-10-22T04:24:46Z");
  assert.ok(tag.hours! < 1);
});
t("open の材料の1行: on の時だけ・AIX【物件確認した】が候補・約束を言い直さない", () => {
  const tag = buildActionLedger({ messages: base, lastCustomerAt: "2026-10-22T04:25:02Z", now: nowAck }).facts.checkTag!;
  assert.equal(checkTagLine(tag, { isCustomerTurn: true }, {}), "");
  const line = checkTagLine(tag, { isCustomerTurn: true }, ON);
  assert.match(line, /AIX【物件確認した】/);
  assert.match(line, /1時間以内/);
  assert.match(line, /言い直さない/);
  assert.equal(checkTagLine(tag, { isCustomerTurn: false }, ON), "");
});
t("電話の内容が入った: in_hand・内容を札の結果に持つ・台帳の報告済みにはしない", () => {
  const lg = buildActionLedger({ messages: base, lastCustomerAt: "2026-10-22T04:25:02Z", now: Date.parse("2026-10-22T06:00:00Z"),
    callNotes: [{ at: "2026-10-22T05:50:00Z", text: "管理会社: 猫は不可・小型犬1匹のみ" }] });
  assert.equal(lg.facts.checkTag!.state, "in_hand");
  assert.equal(lg.facts.checkTag!.result, "管理会社: 猫は不可・小型犬1匹のみ");
  assert.equal(lg.facts.confirmationReported, false);
  assert.equal(lg.facts.confirmationPromisedUnfulfilled, true);
  const line = checkTagLine(lg.facts.checkTag, { isCustomerTurn: true }, ON);
  assert.match(line, /手元にあります/);
  assert.match(line, /返信の文に書かない/);
});
t("約束より前の電話の内容は札に付けない", () => {
  const tag = buildActionLedger({ messages: base, now: nowAck, callNotes: [{ at: "2026-10-22T04:00:00Z", text: "前の電話" }] }).facts.checkTag!;
  assert.equal(tag.state, "open");
});
t("手打ちの結果の文が来た: closed（staff_text で閉じる）・材料は出さない", () => {
  const tag = buildActionLedger({ messages: [...base, result], now: Date.parse("2026-10-22T06:12:00Z") }).facts.checkTag!;
  assert.equal(tag.state, "closed");
  assert.equal(tag.closedBy, "staff_text");
  assert.equal(checkTagLine(tag, { isCustomerTurn: true }, ON), "");
});
t("AIX【物件確認した】の送信で closed（aix_log）", () => {
  const tag = buildActionLedger({ messages: base, now: Date.parse("2026-10-22T06:12:00Z"),
    recentAixRows: [{ aix_type: "property_check_result", created_at: "2026-10-22T06:11:00Z", sent_at: "2026-10-22T06:11:00Z" } as never] }).facts.checkTag!;
  assert.equal(tag.state, "closed");
  assert.equal(tag.closedBy, "aix_log");
});
t("24時間を過ぎた札は材料にしない（12時間後の結果の番は 3%）", () => {
  const tag = buildActionLedger({ messages: base, now: Date.parse("2026-10-23T06:00:00Z") }).facts.checkTag!;
  assert.equal(tag.state, "open");
  assert.equal(checkTagLine(tag, { isCustomerTurn: true }, ON), "");
});
t("約束が無い会話: none", () => {
  const tag = buildActionLedger({ messages: base.slice(0, 2), now: nowAck }).facts.checkTag!;
  assert.equal(tag.state, "none");
});
t("brain-core の呼び口（overdueNudgeLineFor に checkTag）: off は今まで通り・on は札の行が足される", () => {
  const tag = buildActionLedger({ messages: base, now: nowAck }).facts.checkTag!;
  const o = { text: base[3].text, confirmOpen: true, isCustomerTurn: true, checkTag: tag };
  assert.equal(overdueNudgeLineFor(o, {}), "");
  assert.equal(overdueNudgeLineFor(o, ON), checkTagLine(tag, { isCustomerTurn: true }, ON));
});
t("digest.ck: none は残さない・open は状態と要件と時間", () => {
  assert.equal(checkTagDigest(checkTagOf([], { nowMs: nowAck })), undefined);
  const d = checkTagDigest(buildActionLedger({ messages: base, now: nowAck }).facts.checkTag)!;
  assert.equal(d.s, "open");
  assert.ok(d.h! < 1);
});
t("digest.ck の1語: 状態|要件|時間|閉じた証拠・形の違う物は空", () => {
  assert.equal(checkTagDigestStr({ s: "closed", o: "募集状況", h: 1.8, by: "staff_text" }), "closed|募集状況|1.8|staff_text");
  assert.equal(checkTagDigestStr({ s: "none" }), "");
  assert.equal(checkTagDigestStr(null), "");
  const out = brainDecisionDigestExtra({ check_tag: checkTagDigest(buildActionLedger({ messages: base, now: nowAck }).facts.checkTag) }, {}) as Record<string, unknown>;
  assert.match(String(out.ck), /^open|/);
});
t("印 check_tag_line: on で材料の1行が出る番だけ字数・off とお客様の番でない時は立てない", () => {
  const tag = buildActionLedger({ messages: base, lastCustomerAt: "2026-10-22T04:25:02Z", now: nowAck }).facts.checkTag!;
  const off: Record<string, number> = {}; checkTagMarkInto(off, tag, { isCustomerTurn: true }, {}); assert.deepEqual(off, {});
  const on: Record<string, number> = {}; checkTagMarkInto(on, tag, { isCustomerTurn: true }, ON); assert.equal(on.check_tag_line, checkTagLine(tag, { isCustomerTurn: true }, ON).length);
  const staff: Record<string, number> = {}; checkTagMarkInto(staff, tag, { isCustomerTurn: false }, ON); assert.deepEqual(staff, {});
  const none: Record<string, number> = {}; checkTagMarkInto(none, null, { isCustomerTurn: true }, ON); assert.deepEqual(none, {});
});
console.log(`check-tag: ${n} ok`);
