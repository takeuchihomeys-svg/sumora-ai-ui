// npx tsx app/lib/__tests__/sip-judge.test.ts
// 2026-11-21 作業員K2（台帳 #511）: 売上サポを通らない物件を画像の読みから判定に通す（SIP_JUDGE・既定 off）
import assert from "node:assert/strict";
import { sipJudgeOn, judgeSip, judgeSips, sipWhyToBrainOn, sipWhyRowsOf, sipWhyJudgments, SIP_WHY_CHANNELS, type SipLike } from "../sip-judge";
import { pickupWhyLine, pickupWhyOf } from "../pickup-why-line";
import { STAGED_SWITCHES } from "../switch-stage";
import type { Channel } from "../sent-delivery";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
// 画像の読みの形（本番の facts の鍵・値は伏せた形）
const facts = { rent: 72000, admin_fee_yen: 8000, room_no: "302", deposit_months: 0, key_money_months: 0, floor_plan: "1LDK", area_sqm: 35.2, station: "本町", walk_minutes: 5, built_ym: "2019年3月" };
const customer = { rent_max: 85000, floor_plan: "1LDK", walk_minutes: 10, building_age: 10, preferences: "初期費用を抑えたい" };
t("既定 off", () => { assert.equal(sipJudgeOn({}), false); assert.equal(sipJudgeOn({ SIP_JUDGE: "on" }), true); });
t("読みから札が付く（家賃・間取り・駅・敷礼0）", () => {
  const j = judgeSip({ property_name: "物件A", room_no: "302", facts }, customer);
  assert.ok(j && j.reason_codes.includes("RENT_OK") && j.reason_codes.includes("FLOOR_PLAN_MATCH"), j?.reason_codes.join(","));
  assert.ok(j!.reason_codes.includes("ZERO_ZERO_MATCH"), j!.reason_codes.join(","));
});
t("お客様・読み・名前が無ければ null", () => {
  assert.equal(judgeSip({ property_name: "物件A", facts }, null), null);
  assert.equal(judgeSip({ property_name: "物件A", facts: null }, customer), null);
  assert.equal(judgeSip({ property_name: "", facts }, customer), null);
});
t("同じ部屋は新しい1つだけ", () => {
  const rows = [{ property_name: "物件A", room_no: "302", facts, created_at: "2026-11-20T00:00:00Z" }, { property_name: "物件A", room_no: "0302", facts, created_at: "2026-11-21T00:00:00Z" }, { property_name: "物件B", room_no: "101", facts, created_at: "2026-11-19T00:00:00Z" }];
  assert.equal(judgeSips(rows, customer).length, 2);
});
// ── 2027-01-02 作業員W1（台帳 #2266）: ブレインの「選んだ理由」の道（SIP_WHY_TO_BRAIN・既定 off）──
t("SIP_WHY_TO_BRAIN は既定 off・段の名簿にある・=on で開く・SIP_JUDGE=on も今まで通り開ける", () => {
  assert.equal(sipWhyToBrainOn({}), false);
  assert.equal(sipWhyToBrainOn({ SIP_WHY_TO_BRAIN: "on" }), true);
  assert.equal(sipWhyToBrainOn({ SIP_WHY_TO_BRAIN: "off" }), false);
  assert.equal(sipWhyToBrainOn({ SIP_JUDGE: "on" }), true);
  const e = STAGED_SWITCHES.find((s) => s.name === "SIP_WHY_TO_BRAIN");
  assert.ok(e, "名簿に無い＝全部 on の晩に入らない（SIP_JUDGE が env だけで一度も効かなかった型）");
  assert.equal(e!.defaultStage.kind, "off");
});
// 送った資料の読みの channel は sent-delivery の Channel で全部（足した時はここで分け方を決めないと tsc が止める）
const CLASS: Record<Channel, "in" | "out"> = { pickup: "in", recommendation: "in", staff_image: "in", check: "out", estimate: "out", aix_other: "out", extension_group: "out" };
t("選んだ channel は Channel の分け方と一致（物件確認・見積書・ほかの AIX・グループ共有は入れない）", () => {
  const want = Object.entries(CLASS).filter(([, v]) => v === "in").map(([k]) => k).sort();
  assert.deepEqual([...SIP_WHY_CHANNELS].sort(), want);
});
t("sipWhyRowsOf: 選んだ channel と channel の無い行だけ残す", () => {
  const rows: SipLike[] = (Object.keys(CLASS) as Channel[]).map((c, i) => ({ property_name: `物件${i}`, facts, channel: c }));
  rows.push({ property_name: "物件古", facts, channel: null }, { property_name: "物件空", facts });
  const kept = sipWhyRowsOf(rows).map((r) => r.channel ?? "-");
  assert.deepEqual(kept.sort(), ["-", "-", "pickup", "recommendation", "staff_image"].sort());
});
t("sipWhyJudgments: 物件確認の画像は判定に通さず、送った物件だけが1行になる（悪い入力: check だけ→空）", () => {
  const onlyCheck: SipLike[] = [{ property_name: "物件C", room_no: "101", facts, channel: "check", created_at: "2026-12-30T00:00:00Z" }];
  assert.deepEqual(sipWhyJudgments(onlyCheck, customer), []);
  const mixed: SipLike[] = [...onlyCheck, { property_name: "物件P", room_no: "302", facts, channel: "pickup", created_at: "2026-12-30T01:00:00Z" }];
  const js = sipWhyJudgments(mixed, customer);
  assert.deepEqual(js.map((j) => j.property_name), ["物件P"]);
  // ブレインの1行（pickup-why-line）まで通す: brain-core と同じ渡し方（recommended 0・送った時刻＝読みの時刻）
  const nowMs = Date.parse("2026-12-30T05:00:00Z");
  const line = pickupWhyLine(pickupWhyOf(js.map((j) => ({ property_name: j.property_name, room_no: j.room_no, recommended: 0, score: j.score, reason_codes: j.reason_codes, sent_at: "2026-12-30T01:00:00Z" })), { nowMs }));
  assert.ok(line.includes("物件P") && !line.includes("物件C"), line);
  assert.ok(/合う点/.test(line), line);
});
t("sipWhyJudgments: 既定は最大3件（brain-core の 3 と同じ）", () => {
  const many: SipLike[] = [1, 2, 3, 4, 5].map((i) => ({ property_name: `物件${i}`, room_no: String(100 + i), facts, channel: "pickup", created_at: `2026-12-30T0${i}:00:00Z` }));
  assert.equal(sipWhyJudgments(many, customer).length, 3);
});
console.log(`${n} ok`);
