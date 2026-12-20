// npx tsx app/lib/__tests__/material-used-move.test.ts
// 2026-12-21 W2（#747 の物差し）: 優先した材料の中身を実際の一手が使ったか
import assert from "node:assert/strict";
import { parseNowFulfillableLine, usedNowFulfillable, usedAckConfirm, usedByMove, moveHitsOf, moveNamesAny, buildingCore, pickNarrowCause } from "../material-used-move";
import { nowFulfillableLine } from "../situation-summary";
import { FOCUS_FIRST_KEYS, USED_MARKERS } from "../material-priority";

let n = 0;
const ok = (name: string, fn: () => void) => { fn(); n++; console.log("OK", name); };

const LINE = "- 今すぐ果たせる物（記録から。この場で AIX で果たせるか、確かめる約束にするかの材料）: 確認済み（今も募集中と分かっている）: エスリード新町 501・ローレルコート 302／見積を作れる（確認済み・見積まだ）: ローレルコート 302／見積済み: エスリード新町 501／確認が要る（お客様の持ち込みで未確認・送ってから7日超え）: アーバネックス 1201 ほか2件／送れる新しい候補: あり";

ok("材料の行を読み戻す（見出しの（…）: の後ろから）", () => {
  const f = parseNowFulfillableLine(LINE)!;
  assert.deepEqual(f.confirmed, ["エスリード新町 501", "ローレルコート 302"]);
  assert.deepEqual(f.estimateReady, ["ローレルコート 302"]);
  assert.deepEqual(f.estimated, ["エスリード新町 501"]);
  assert.deepEqual(f.needCheck, ["アーバネックス 1201"]);
  assert.equal(f.pickupReady, true);
});
ok("本物の作り手（situation-summary.nowFulfillableLine）の行も読み戻せる", () => {
  const now = Date.parse("2026-12-20T00:00:00Z");
  const room = (name: string, over: Record<string, unknown> = {}) => ({ key: name, name, status: "sent", sentByUs: true, estimateSent: false, events: [{ kind: "sent", at: new Date(now - 864e5).toISOString() }], ...over });
  const line = nowFulfillableLine({ rooms: [room("A棟 101"), room("B棟 202", { estimateSent: true })] as never, pickupReady: false, nowMs: now });
  const f = parseNowFulfillableLine(line)!;
  assert.deepEqual(f.confirmed, ["A棟 101", "B棟 202"]);
  assert.deepEqual(f.estimateReady, ["A棟 101"]);
  assert.equal(f.pickupReady, false);
});
ok("行が無い・形が違えば null", () => { assert.equal(parseNowFulfillableLine(""), null); assert.equal(parseNowFulfillableLine("ほかの行"), null); });
ok("建物名の芯・文の中の名前", () => {
  assert.equal(buildingCore("エスリード新町 501号室"), "エスリード新町");
  assert.equal(moveNamesAny("ローレルコートの302号室は募集中でした", ["ローレルコート 302"]), "ローレルコート 302");
  assert.equal(moveNamesAny("確認いたします", ["ローレルコート 302"]), null);
  assert.equal(moveNamesAny("（持ち込み）を確認", ["（持ち込み）"]), null); // 名前の分からない持ち込みは文で当てない
});

const F = parseNowFulfillableLine(LINE)!;
ok("now_fulfillable: 送れる候補ありで物件の AIX＝使った", () => assert.equal(usedNowFulfillable(F, { aix: "property_send", text: "" }).used, true));
ok("now_fulfillable: 見積を作れる物があって見積書＝使った", () => assert.equal(usedNowFulfillable({ ...F, pickupReady: false }, { aix: "estimate_sheet", text: "" }).used, true));
ok("now_fulfillable: 確認が要る物があって物件確認した＝使った", () => assert.equal(usedNowFulfillable({ ...F, pickupReady: false, estimateReady: [] }, { aix: "property_check_result", text: "" }).used, true));
ok("now_fulfillable: 返信で並んだ物件を指す＝使った（旧の目印は AIX が無いので外れ）", () => {
  const mv = { aix: "", text: "エスリード新町の501号室は引き続き募集中です！" };
  assert.equal(usedNowFulfillable(F, mv).used, true);
  assert.equal(USED_MARKERS.now_fulfillable({ aix: "" }), false);
});
ok("now_fulfillable: 果たせる物があるのに返信で先送り＝使わない", () => {
  const v = usedNowFulfillable(F, { aix: "", text: "かしこまりました！確認出来次第ご連絡させて頂きます" });
  assert.equal(v.used, false);
  assert.match(v.why, /返信/);
});
ok("now_fulfillable: 果たせる物と別の AIX（内覧の案内）＝使わない（旧の目印は当たり）", () => {
  assert.equal(usedNowFulfillable({ ...F, confirmed: [], estimateReady: [], needCheck: [] }, { aix: "viewing_invite", text: "" }).used, false);
  assert.equal(USED_MARKERS.now_fulfillable({ aix: "viewing_invite" }), true);
});
ok("now_fulfillable: 果たせる物が無い・一手が無い＝決められない", () => {
  assert.equal(usedNowFulfillable({ confirmed: [], estimateReady: [], estimated: [], needCheck: [], pickupReady: false }, { aix: "", text: "x" }).used, null);
  assert.equal(usedNowFulfillable(F, null).used, null);
});

ok("ack_confirm: 探す約束に物件の AIX＝使った・別の AIX＝使わない", () => {
  const f = { family: "探す" as const, customer: "了承だけ" };
  assert.equal(usedAckConfirm(f, { aix: "property_recommendation", text: "" }).used, true);
  assert.equal(usedAckConfirm(f, { aix: "viewing_invite", text: "" }).used, false);
});
ok("ack_confirm: 確認の約束に物件確認した・見積書＝使った", () => {
  const f = { family: "確認・連絡・見積・審査" as const, customer: "了承だけ" };
  assert.equal(usedAckConfirm(f, { aix: "property_check_result", text: "" }).used, true);
  assert.equal(usedAckConfirm(f, { aix: "estimate_sheet", text: "" }).used, true);
});
ok("ack_confirm: 返信なら短い受け・待ちの形＝使った／長い言い直し＝使わない", () => {
  const f = { family: "探す" as const, customer: "了承だけ" };
  assert.equal(usedAckConfirm(f, { aix: "", text: "はい！！ピックアップ出来次第お送りさせて頂きますので、何卒よろしくお願い致します😌！！" }).used, true);
  const long = "かしこまりました。改めましてご条件を整理させて頂きます。エリアは北区、家賃は10万円まで、2LDK、駅徒歩10分以内、築浅、ベランダ広め、WIC付きでございます。明日中に物件をお探しして、まとまり次第お送りさせて頂きます。何卒よろしくお願い致します。";
  assert.equal(usedAckConfirm(f, { aix: "", text: long }).used, false);
});
ok("ack_confirm: 了承だけの番でない＝決められない", () => assert.equal(usedAckConfirm({ family: "探す", customer: "質問あり" }, { aix: "", text: "はい" }).used, null));
ok("usedByMove: 目印の無いキーは決められない", () => assert.equal(usedByMove("topic_state", {}, { aix: "", text: "" }).used, null));

ok("moveHitsOf: 番の当たり・外れ・決められない（priorityHitsOf と同じ数え方）", () => {
  const s = moveHitsOf([
    { conv: "c1", at: "t1", keys: ["now_fulfillable"], facts: { now_fulfillable: F }, move: { aix: "property_send", text: "" } },
    { conv: "c2", at: "t2", keys: ["now_fulfillable"], facts: { now_fulfillable: F }, move: { aix: "", text: "確認します" } },
    { conv: "c3", at: "t3", keys: ["topic_state"], facts: {}, move: { aix: "", text: "はい" } },
    { conv: "c4", at: "t4", keys: ["now_fulfillable"], facts: { now_fulfillable: F }, move: null }, // 一手が無い番は数えない
  ]);
  assert.equal(s.turns, 3); assert.equal(s.hit, 1); assert.equal(s.miss, 1); assert.equal(s.undecided, 1);
  assert.equal(s.rate, 50);
  assert.deepEqual(s.byKey.now_fulfillable, { hit: 1, of: 2, undecided: 0 });
  assert.equal(s.byKey.topic_state.undecided, 1);
});

ok("選びの狭さ: 重点 close で駅の行が無い番は now_fulfillable 1つだけ", () => {
  const r = pickNarrowCause({ focus: "close", saysAix: false, marks: ["condition_tiers", "now_fulfillable", "topic_state"], focusKeys: FOCUS_FIRST_KEYS, aixKeys: ["check_promise_flow", "pickup_promise_flow", "aix_boundary"], stationKeys: ["station_state", "route_backplan"] });
  assert.deepEqual(r.present, ["now_fulfillable"]);
  assert.deepEqual(r.absent, ["station_state", "route_backplan"]);
});
ok("選びの狭さ: 重点が無ければ駅の2つだけが並ぶ", () => {
  const r = pickNarrowCause({ focus: null, saysAix: false, marks: [], focusKeys: FOCUS_FIRST_KEYS, aixKeys: [], stationKeys: ["station_state", "route_backplan"] });
  assert.deepEqual(r.order, ["station_state", "route_backplan"]);
});

console.log(`\nmaterial-used-move: ${n} 通り OK`);
