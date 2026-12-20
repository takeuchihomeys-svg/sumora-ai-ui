// npx tsx app/lib/__tests__/zero-zero-single-room.test.ts
// 2026-12-10 作業員F（竹内さんの決め 12/10「敷金礼金0なら点数を高くする型・AIX ツールの部分で判断・拡張は今まで通り」）
// お客様は本番 effba46a の条件の答え（1K・家賃4〜8万・徒歩5分・初期費用の上限20万）を condition-answer-read で読んだ欄。物件は作った文
import assert from "node:assert/strict";
import { buildCustomerProfile, judgeProperty, parsePropertyFacts, reasonPoints, reasonJa } from "../property-brain";
import { readConditionAnswer, conditionAnswerFields } from "../condition-answer-read";
import { singleRoomOnly, zeroZeroCodeFor, zeroZeroSingleRoomOn } from "../zero-zero-single-room";

const today = new Date("2026-12-10T00:00:00Z");
const J = (summary: string, cust: Record<string, unknown>) => judgeProperty(parsePropertyFacts(summary), buildCustomerProfile(cust, [], [], null, { today }), 0, {});
const ZZ = "【1】A 101\n65,000円\n1K\n敷なし 礼なし\n○○駅 徒歩4分\nAD 1ヶ月";
const NOT_ZZ = "【2】B 101\n65,000円\n1K\n敷1 礼1\n○○駅 徒歩4分\nAD 1ヶ月";

// 1. 間取りの読み
assert.equal(singleRoomOnly({ any: false, plans: ["1K"] }), true);
assert.equal(singleRoomOnly({ any: false, plans: ["1R", "1K"] }), true);
assert.equal(singleRoomOnly({ any: false, plans: ["1K", "1DK"] }), false);
assert.equal(singleRoomOnly({ any: false, plans: ["1K"], alt: ["1LDK"] }), false);
assert.equal(singleRoomOnly({ any: true, plans: [] }), false);
assert.equal(singleRoomOnly(null), false);

// 2. 札の決め（書いた方・推した方は今まで通り）
const on = { ZERO_ZERO_SINGLE_ROOM: "on" };
assert.equal(zeroZeroCodeFor({ wantsLowInitialCost: true, lowInitialCostSource: "form", floorPlanWant: { plans: ["1K"] } }, on), "ZERO_ZERO_MATCH");
assert.equal(zeroZeroCodeFor({ wantsLowInitialCost: true, lowInitialCostSource: "history", floorPlanWant: { plans: ["1K"] } }, on), "ZERO_ZERO_INFERRED");
assert.equal(zeroZeroCodeFor({ wantsLowInitialCost: false, lowInitialCostSource: "none", floorPlanWant: { plans: ["1K"] } }, on), "ZERO_ZERO_SINGLE_ROOM");
assert.equal(zeroZeroCodeFor({ wantsLowInitialCost: false, lowInitialCostSource: "none", floorPlanWant: { plans: ["1LDK"] } }, on), "ZERO_ZERO");
assert.equal(zeroZeroCodeFor({ wantsLowInitialCost: false, lowInitialCostSource: "none", floorPlanWant: { plans: ["1K"] } }, {}), "ZERO_ZERO", "既定 off は今まで通り");
assert.equal(zeroZeroSingleRoomOn({}), false);
assert.equal(reasonPoints("ZERO_ZERO_SINGLE_ROOM"), 14);
assert.notEqual(reasonJa("ZERO_ZERO_SINGLE_ROOM"), "ZERO_ZERO_SINGLE_ROOM");

// 3. 実物の欄で judgeProperty を通す（初期費用を書いていない 1K の方）
const eff = conditionAnswerFields(readConditionAnswer("すぐにでも\n4〜8\nワンケー\n特に 桜川 大国 南船場 島之内 本町\n5\n20安ければ安いほど助かる\nトイレ風呂別 2階以上")!);
const plain1K = { rent_min: eff.rent_min, rent_max: eff.rent_max, floor_plan: eff.floor_plan, walk_minutes: eff.walk_minutes };
const prev = process.env.ZERO_ZERO_SINGLE_ROOM;
try {
  delete process.env.ZERO_ZERO_SINGLE_ROOM;
  const offR = J(ZZ, plain1K);
  assert.ok(offR.reasonCodes.includes("ZERO_ZERO") && !offR.reasonCodes.includes("ZERO_ZERO_SINGLE_ROOM"), `off: ${offR.reasonCodes}`);
  process.env.ZERO_ZERO_SINGLE_ROOM = "on";
  const onR = J(ZZ, plain1K);
  assert.ok(onR.reasonCodes.includes("ZERO_ZERO_SINGLE_ROOM") && !onR.reasonCodes.includes("ZERO_ZERO"), `on: ${onR.reasonCodes}`);
  assert.equal(onR.score - offR.score, 6, "on で +8 → +14（差 6 点）");
  // 敷礼0でない物件は減点も保留もしない（書いていない方に押し付けない）
  const notR = J(NOT_ZZ, plain1K);
  assert.ok(!notR.reasonCodes.some((c) => /^INITIAL_COST_NOT_ZERO/.test(c)), `not zz: ${notR.reasonCodes}`);
  // 1LDK の方は on でも今まで通り
  const ldk = J(ZZ.replace("1K", "1LDK"), { ...plain1K, floor_plan: "1LDK" });
  assert.ok(ldk.reasonCodes.includes("ZERO_ZERO"), `1LDK: ${ldk.reasonCodes}`);
  // effba46a の欄そのまま（「安ければ安いほど助かる」・上限20万）は今の読みでは「抑えたい」に当たらない（上限は15万以下だけ）→ on で +14 が付く＝この方に効く形
  const effR = J(ZZ, { ...plain1K, other_requests: eff.other_requests, initial_cost_limit: eff.initial_cost_limit });
  assert.ok(effR.reasonCodes.includes("ZERO_ZERO_SINGLE_ROOM"), `eff: ${effR.reasonCodes}`);
  // 初期費用を抑えたいと書いた 1K の方は今まで通り MATCH +20
  const wrote = J(ZZ, { ...plain1K, preferences: "初期費用を抑えたい" });
  assert.ok(wrote.reasonCodes.includes("ZERO_ZERO_MATCH") && !wrote.reasonCodes.includes("ZERO_ZERO_SINGLE_ROOM"), `wrote: ${wrote.reasonCodes}`);
} finally {
  if (prev == null) delete process.env.ZERO_ZERO_SINGLE_ROOM; else process.env.ZERO_ZERO_SINGLE_ROOM = prev;
}

console.log("zero-zero-single-room: ok");
