// npx tsx scripts/lib/__tests__/full-record-turns.test.ts
// 2026-12-25 作業員W2（台帳 #1682 段1・KB b8746c44）: 全部の記録の番・合図・めがけた所・結末・記録の割り当て（作った文だけ・本番の本文は使わない）
import assert from "node:assert/strict";
import { fullTurnsOf, customerSignalsOf, monthsAheadOf, aimOfAct, materialGapsAt, convEndOf, nextMilestoneOf, assignRecords, compressSeq, majorityOf, type FMsg } from "../full-record-turns";
import { guideTurnsOf } from "../guide-measure";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const at = (h: number) => new Date(Date.UTC(2026, 9, 1, 0, 0) + h * 3_600_000).toISOString();
const cust = (h: number, text: string): FMsg => ({ sender: "customer", text, created_at: at(h) });
const tk = (h: number, text: string, aix = false, writer: string | null = "takeuchi"): FMsg => ({ sender: "staff", text, created_at: at(h), staff_writer: writer, staff_writer_source: writer ? "device" : null, is_aix_generated: aix });

t("最初の通が AIX の番も番にする（guideTurnsOf は飛ばす＝地図の監査が数えていない番）", () => {
  const ms = [cust(0, "物件ありますか"), tk(1, "物件のご案内", true, null), tk(1.1, "ご確認ください"), cust(5, "ありがとうございます"), tk(6, "ご都合のよろしい日時はございますか？")];
  const aix = [{ aix_type: "property_send", sent_at: at(1), created_at: at(1) }];
  const ours = fullTurnsOf(ms, aix);
  assert.equal(ours.length, 2);
  assert.equal(ours[0].act, "aix:property_send");
  assert.equal(ours[0].firstIsAix, true);
  assert.equal(ours[1].act, "reply:ask_schedule");
  const g = guideTurnsOf("c", ms as never, aix, [], 48, {});
  assert.equal(g.length, 1, "guideTurnsOf は最初の通が AIX の番を数えない（この差を出力の dropped で数える）");
});

t("書き手は番のこちらの通の中で最初に分かった物・従業員だけの番は入れない・従業員の後に竹内さんが続けた所は竹内さんの番（after_other）", () => {
  const ms = [cust(0, "こんにちは"), tk(1, "こんにちは", false, "employee"), cust(2, "質問です"), tk(3, "はい")];
  const ours = fullTurnsOf(ms, []);
  assert.equal(ours.length, 1);
  assert.equal(ours[0].at, at(3));
  assert.equal(ours[0].joined, "first");
  const mixed = [cust(0, "物件ありますか"), tk(0.1, "確認します", false, "employee"), tk(1, "物件のご案内", true, "takeuchi"), tk(1.1, "いかがでしょうか")];
  const x = fullTurnsOf(mixed, [{ aix_type: "property_send", sent_at: at(1), created_at: at(1) }]);
  assert.equal(x.length, 1);
  assert.equal(x[0].joined, "after_other");
  assert.equal(x[0].at, at(1));
  assert.equal(x[0].act, "aix:property_send");
  assert.equal(fullTurnsOf([cust(0, "a"), tk(1, "b", true, null)], [], { writer: null }).length, 1, "書き手の分からない番を数える");
  assert.equal(fullTurnsOf(mixed, [], { writer: null }).length, 0);
});

t("束の文は [画像] の通を外す・画像だけで期限切れは burstImageLost・返事が止まった時間", () => {
  const ms: FMsg[] = [{ sender: "customer", text: "[画像]", created_at: at(0), image_url: "x", image_expires_at: at(1) }, tk(60, "その後いかがでしょうか")];
  const [x] = fullTurnsOf(ms, [], { nowMs: Date.parse(at(100)) });
  assert.equal(x.burstText, "");
  assert.equal(x.burstImageLost, true);
  assert.equal(x.quietH, 60);
  const [y] = fullTurnsOf([{ sender: "customer", text: "[画像] 【物件の画面】", created_at: at(0), image_url: "x", image_expires_at: at(1) }, tk(1, "確認します")], [], { nowMs: Date.parse(at(100)) });
  assert.equal(y.burstImageLost, false, "読みの文が付いた画像は残る");
});

t("合図: 8つの語の決まり（写真を見たいは部屋を見たいにしない・返事が止まったは48時間）", () => {
  const A = Date.parse(at(0));
  assert.deepEqual(customerSignalsOf("内覧できますか", { atMs: A, quietH: 1 }), ["部屋を見たい"]);
  assert.deepEqual(customerSignalsOf("写真をもっと見たいです", { atMs: A, quietH: 1 }), ["その他"]);
  assert.deepEqual(customerSignalsOf("初期費用はいくらですか", { atMs: A, quietH: 1 }), ["費用を気にする"]);
  assert.deepEqual(customerSignalsOf("東京から引っ越すので現地に行けないです", { atMs: A, quietH: 1 }), ["遠方"]);
  assert.deepEqual(customerSignalsOf("他の物件と迷っています", { atMs: A, quietH: 1 }), ["比べている"]);
  assert.deepEqual(customerSignalsOf("家族と相談します", { atMs: A, quietH: 1 }), ["家族と相談"]);
  assert.deepEqual(customerSignalsOf("ありがとうございます", { atMs: A, quietH: 72 }), ["返事が止まった"]);
  assert.deepEqual(customerSignalsOf("内覧したいけど初期費用が気になる", { atMs: A, quietH: 1 }), ["部屋を見たい", "費用を気にする"], "並びは統括役の並び");
});

t("入居が先: 入居・引越の行の N月が2か月以上先・まだ先 等の語（日付の内覧の話は数えない）", () => {
  const oct = Date.parse("2026-10-05T03:00:00Z");
  assert.equal(monthsAheadOf("1月に入居したいです", oct), 3);
  assert.equal(monthsAheadOf("10月25日に内覧したいです", oct), null);
  assert.deepEqual(customerSignalsOf("1月に入居したいです", { atMs: oct, quietH: 1 }), ["入居が先"]);
  assert.deepEqual(customerSignalsOf("11月に引越し予定です", { atMs: oct, quietH: 1 }), ["その他"], "翌月は先にしない");
  assert.deepEqual(customerSignalsOf("入居はまだ先です", { atMs: oct, quietH: 1 }), ["入居が先"]);
  assert.deepEqual(customerSignalsOf("3ヶ月後に住みたい", { atMs: oct, quietH: 1 }), ["入居が先"]);
});

t("めがけた所: AIX・返信の締め・AIX の後の手打ちの誘い", () => {
  assert.deepEqual(aimOfAct("aix:estimate_sheet"), ["見積"]);
  assert.deepEqual(aimOfAct("aix:property_send", "invite_viewing"), ["物件を送る", "内覧"]);
  assert.deepEqual(aimOfAct("aix:application_push", "invite_apply"), ["申込で押さえる"]);
  assert.deepEqual(aimOfAct("reply:invite_apply"), ["申込で押さえる"]);
  assert.deepEqual(aimOfAct("reply:wait"), ["関係をつなぐ"]);
  assert.deepEqual(aimOfAct("reply:ask"), ["条件を聞く"]);
  assert.deepEqual(aimOfAct("aix:unknown"), ["その他の AIX"]);
});

t("材料の欠け・結末・番の後の節目", () => {
  assert.deepEqual(materialGapsAt(Date.parse("2026-08-01T00:00:00Z"), { 送った物件: "2026-08-16T00:00:00Z", 前の判断: "2026-09-05T00:00:00Z", AIX: "2026-06-26T00:00:00Z", 無い表: null }), ["送った物件", "前の判断"]);
  const e = convEndOf([{ viewing_at: "2026-10-03T00:00:00Z" }, { applied_at: "2026-10-09T00:00:00Z", lost_type: null }]);
  assert.equal(e.end, "申込"); assert.equal(e.ledger, true);
  assert.equal(convEndOf([]).end, "止まった"); assert.equal(convEndOf([]).ledger, false);
  assert.equal(convEndOf([{ won_at: "2026-10-20T00:00:00Z", applied_at: "2026-10-10T00:00:00Z" }]).end, "成約");
  assert.deepEqual(nextMilestoneOf(Date.parse("2026-10-02T00:00:00Z"), e.at), { kind: "内覧", h: 24 });
  assert.equal(nextMilestoneOf(Date.parse("2026-12-01T00:00:00Z"), e.at), null);
});

t("記録の割り当て: 番の2分前から次のお客様の通まで・外は -1", () => {
  const turns = [{ at: at(1), endAt: at(5) }, { at: at(6), endAt: null }];
  assert.deepEqual(assignRecords(turns, [at(0.99), at(4.9), at(5.5), at(9), at(0)]), [0, 0, -1, 1, -1]);
});

t("並びの圧縮・一番多い物", () => {
  assert.deepEqual(compressSeq(["見積", "見積", "内覧", "見積"]), ["見積", "内覧", "見積"]);
  assert.equal(majorityOf(["ack", null, "cost", "cost"]), "cost");
  assert.equal(majorityOf([null]), null);
});

console.log(`\n${n} ok`);
