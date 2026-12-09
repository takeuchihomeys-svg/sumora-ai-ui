// app/lib/__tests__/station-gap-lines.test.ts — #739 駅の中の状態を材料に持たない駅の事実の1行（VIEWING_SCHEDULED_STATE_LINE・MOVE_IN_LATER_STATE_LINE）。文は作り物
import assert from "node:assert/strict";
import { viewingScheduledStateLine, viewingScheduledStateLineOn, moveInLaterStateLine, moveInLaterStateLineOn, MOVE_IN_LATER_MIN_DAYS, newArrivalWaitStateLine, newArrivalWaitStateLineOn, conditionRestatementsOf, stationGapLinesFor } from "../station-gap-lines";
import { readConditionStatements } from "../condition-reading";
import { MOVE_IN_SEARCH_NOW_DAYS } from "../time-map";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log("  OK  " + name); } catch (e) { fail++; console.log("  NG  " + name + "\n      " + (e as Error).message); } };
const NOW = Date.parse("2026-12-09T12:00:00+09:00");
const ago = (h: number) => new Date(NOW - h * 3600_000).toISOString();
const ymdAfter = (days: number) => { const d = new Date(NOW + 9 * 3600_000 + days * 86_400_000); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; };

console.log("■ スイッチ");
t("どちらも既定 off・env=on で on", () => {
  assert.equal(viewingScheduledStateLineOn({}), false); assert.equal(viewingScheduledStateLineOn({ VIEWING_SCHEDULED_STATE_LINE: "on" }), true);
  assert.equal(moveInLaterStateLineOn({}), false); assert.equal(moveInLaterStateLineOn({ MOVE_IN_LATER_STATE_LINE: "on" }), true);
});

console.log("■ ① 内覧予定の駅");
const V = { decided: true, daysTo: 2, meetingSent: true, greetingToday: false };
t("札が無い・日時が無い・過ぎた日は出さない", () => {
  assert.equal(viewingScheduledStateLine({ viewing: null, nowMs: NOW }), "");
  assert.equal(viewingScheduledStateLine({ viewing: { ...V, daysTo: null }, nowMs: NOW }), "");
  assert.equal(viewingScheduledStateLine({ viewing: { ...V, daysTo: -1 }, nowMs: NOW }), "");
});
t("当日・挨拶まだ（q335 の形）", () => {
  const ln = viewingScheduledStateLine({ viewing: { ...V, daysTo: 0, greetingToday: false }, nowMs: NOW });
  assert.ok(ln.includes("内覧は 今日") && ln.includes("今日の挨拶はまだ送っていない"), ln);
});
t("当日・挨拶済み", () => assert.ok(viewingScheduledStateLine({ viewing: { ...V, daysTo: 0, greetingToday: true }, nowMs: NOW }).includes("今日の挨拶は送った")));
t("明日・2日後の言い方・当日でなければ挨拶の欄は出さない", () => {
  assert.ok(viewingScheduledStateLine({ viewing: { ...V, daysTo: 1 }, nowMs: NOW }).includes("内覧は 明日"));
  const ln = viewingScheduledStateLine({ viewing: V, nowMs: NOW });
  assert.ok(ln.includes("内覧は 2日後") && !ln.includes("挨拶"), ln);
});
t("案内の後のお客様の通を数える（案内の後の了承の番）", () => {
  const msgs = [{ sender: "customer", createdAt: ago(1) }, { sender: "staff", createdAt: ago(2) }, { sender: "customer", createdAt: ago(5) }];
  assert.ok(viewingScheduledStateLine({ viewing: V, messages: msgs, meetingSentAtMs: NOW - 2 * 3600_000, nowMs: NOW }).includes("案内の後のお客様の通 1"));
  assert.ok(viewingScheduledStateLine({ viewing: V, messages: msgs, meetingSentAtMs: NOW - 0.5 * 3600_000, nowMs: NOW }).includes("案内の後のお客様の通はまだ無い"));
});
t("案内まだなら案内の後の通は出さない", () => {
  const ln = viewingScheduledStateLine({ viewing: { ...V, meetingSent: false }, messages: [{ sender: "customer", createdAt: ago(1) }], meetingSentAtMs: NOW - 2 * 3600_000, nowMs: NOW });
  assert.ok(ln.includes("待ち合わせの案内はまだ送っていない") && !ln.includes("案内の後"), ln);
});
t("何をするかは書かない（AIX・返信の語が無い）", () => assert.ok(!/AIX|返信|送ってください|べき/.test(viewingScheduledStateLine({ viewing: { ...V, daysTo: 0 }, nowMs: NOW }))));

console.log("■ ② 入居時期の線の内");
t("読めない・過ぎた日は出さない", () => {
  assert.equal(moveInLaterStateLine({ start: null, onBranch: true, nowMs: NOW }), "");
  assert.equal(moveInLaterStateLine({ start: ymdAfter(-3), onBranch: true, nowMs: NOW }), "");
});
t("108日（q482 の形・初回の駅）は出す・線の内", () => {
  const ln = moveInLaterStateLine({ start: ymdAfter(108), label: "3月下旬", onBranch: false, nowMs: NOW });
  assert.ok(ln.includes("約108日") && ln.includes(`約${MOVE_IN_SEARCH_NOW_DAYS}日の線の内`) && ln.includes("3月下旬"), ln);
});
t("線ちょうど 110日は内・111日は出さない（FAR_MOVE_IN_FACT の受け持ち）", () => {
  assert.ok(moveInLaterStateLine({ start: ymdAfter(MOVE_IN_SEARCH_NOW_DAYS), onBranch: true, nowMs: NOW }).includes(`約${MOVE_IN_SEARCH_NOW_DAYS}日`));
  assert.equal(moveInLaterStateLine({ start: ymdAfter(MOVE_IN_SEARCH_NOW_DAYS + 1), onBranch: true, nowMs: NOW }), "");
});
t("分かれ道の番は近くても出す・ほかの駅は45日より近いと出さない", () => {
  assert.ok(moveInLaterStateLine({ start: ymdAfter(20), onBranch: true, nowMs: NOW }).includes("約20日"));
  assert.equal(moveInLaterStateLine({ start: ymdAfter(MOVE_IN_LATER_MIN_DAYS - 1), onBranch: false, nowMs: NOW }), "");
  assert.ok(moveInLaterStateLine({ start: ymdAfter(MOVE_IN_LATER_MIN_DAYS), onBranch: false, nowMs: NOW }).includes(`約${MOVE_IN_LATER_MIN_DAYS}日`));
});
t("日付は JST で数える（UTC の夜 23時＝JST の翌朝）", () => {
  const lateUtc = Date.parse("2026-12-09T23:30:00Z"); // JST 12/10 08:30
  assert.ok(moveInLaterStateLine({ start: { y: 2027, m: 3, d: 1 }, onBranch: true, nowMs: lateUtc }).includes("約81日"));
});

console.log("■ ③ 新着待ちの駅（#739 の残り・q521）");
t("スイッチは既定 off・env=on で on", () => {
  assert.equal(newArrivalWaitStateLineOn({}), false);
  assert.equal(newArrivalWaitStateLineOn({ NEW_ARRIVAL_WAIT_STATE_LINE: "on" }), true);
});
t("条件の言い直し: 万の無い家賃の上限（q521 の本文）・共通の読み・お礼と初期費用は無し", () => {
  assert.deepEqual(conditionRestatementsOf("家賃は前回お伝えしてた7が限界です", readConditionStatements), ["家賃: 家賃は前回お伝えしてた7が限界"]);
  assert.deepEqual(conditionRestatementsOf("7万までで", readConditionStatements), ["家賃: 7万まで"]);
  assert.deepEqual(conditionRestatementsOf("1LDKでお願いします", readConditionStatements), ["間取り: 1LDK"]);
  assert.deepEqual(conditionRestatementsOf("ありがとうございます、よろしくお願いします", readConditionStatements), []);
  assert.deepEqual(conditionRestatementsOf("初期費用は20万くらいまでですか", readConditionStatements), []);
  // 誤読の恐れ（統括役 12/09）: 万の無い数の後に単位が続く物・大きすぎる数は読まない
  for (const s of ["家賃は7日までに振り込みます", "家賃の支払いは7時までですか", "予算的に7階までが良いです", "家賃安めで駅から7分以内", "家賃より7帖以上が優先", "家賃は2ヶ月以内に", "家賃70000円まで", "家賃は100まで", "家賃の件は3人までで相談"])
    assert.deepEqual(conditionRestatementsOf(s, () => []), [], s);
  assert.deepEqual(conditionRestatementsOf("家賃は6.5が上限です", () => []), ["家賃: 家賃は6.5が上限"]);
});
const W0 = Date.parse("2026-11-04T03:00:00Z"), NOW3 = Date.parse("2026-11-07T08:02:39Z");
t("q521 の形: 約束から3日・今回の通で家賃を言い直した", () => {
  const ln = newArrivalWaitStateLine({ watchSince: new Date(W0).toISOString(), messages: [{ sender: "customer", text: "よろしくお願いします", createdAt: "2026-11-04T04:00:00Z" }], turnText: "家賃は前回お伝えしてた7が限界です", nowMs: NOW3, read: readConditionStatements });
  assert.ok(ln.startsWith("【新着待ちの駅の状態（事実・材料）】新着が出次第お送りする約束から3日"), ln);
  assert.ok(ln.includes("約束の後にお客様が条件を言い直した（家賃:"), ln);
});
t("約束の前の条件は数えない・言い直しが無ければ無いと書く", () => {
  const ln = newArrivalWaitStateLine({ watchSince: new Date(W0).toISOString(), messages: [{ sender: "customer", text: "家賃7万までで", createdAt: "2026-11-03T00:00:00Z" }], turnText: "ありがとうございます", nowMs: NOW3, read: readConditionStatements });
  assert.ok(ln.includes("約束の後の条件の言い直しは無い"), ln);
});
t("約束の時刻が読めない・先の時刻は出さない", () => {
  assert.equal(newArrivalWaitStateLine({ watchSince: null, messages: [], turnText: "家賃7万まで", nowMs: NOW3, read: readConditionStatements }), "");
  assert.equal(newArrivalWaitStateLine({ watchSince: "2026-12-01T00:00:00Z", messages: [], turnText: "x", nowMs: NOW3, read: readConditionStatements }), "");
});
const base3 = { node: "proposing", branch: "new_arrival_wait", postApply: false, messages: [], aixRows: [], viewingHistory: [], lineTasks: [], turnText: "家賃は7が限界です", conditionMoveIn: null, nowMs: NOW3, watchSince: new Date(W0).toISOString() };
void (async () => {
  const off = await stationGapLinesFor(base3);
  t("入口: off（既定）は何も足さない", () => assert.deepEqual(off, []));
  process.env.NEW_ARRIVAL_WAIT_STATE_LINE = "on";
  const on = await stationGapLinesFor(base3);
  const post = await stationGapLinesFor({ ...base3, postApply: true });
  delete process.env.NEW_ARRIVAL_WAIT_STATE_LINE;
  t("入口: on は印 new_arrival_wait_state・申込以降は足さない", () => {
    assert.deepEqual(on.map((x) => x.key), ["new_arrival_wait_state"]);
    assert.deepEqual(post, []);
  });
  console.log(`\nstation-gap-lines: ${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
})();
