// npx tsx scripts/lib/__tests__/worker-assign.test.ts
// 2026-12-25 作業員W2: 持ち主の表が今の作業員W1・W2 に（もういない名前は統括役）・持ち主の表のずれの見張り（ownerTableDrift）
import assert from "node:assert/strict";
import { workerPlans, workerPlanLines, orderForPick, coreFixOwner, ownerTableDrift, ownerDriftLine, type AssignItem } from "../worker-assign";
import { bucketOfHead } from "../sheet-order";
const now = Date.parse("2026-11-28T00:00:00Z");
const d = (days: number) => new Date(now - days * 86_400_000).toISOString();
const it = (o: Partial<AssignItem> & { id: number }): AssignItem => ({ title: `件${o.id}`, owner: "作業員W2", stage: "todo", priority: 1, updated_at: d(0), next_step: "次", switch_name: null, blocker: null, ...o });
// 選び方: priority → building が先 → 古い id
const rows = [it({ id: 900, priority: 0 }), it({ id: 806, priority: 0, stage: "building" }), it({ id: 473, priority: 0, switch_name: "X_ON" }), it({ id: 10, priority: 2 }), it({ id: 11, stage: "done", priority: -5 })];
assert.deepEqual([...rows].filter((r) => r.stage !== "done").sort(orderForPick).map((r) => r.id), [806, 473, 900, 10]);
// 持ち主の読み替え（もういない N2 → 統括役）・空の持ち主→統括役・止まっている・次の手が空
const items = [...rows, it({ id: 505, owner: "作業員N2", stage: "building", updated_at: d(5), next_step: "" }), it({ id: 7, owner: null }), it({ id: 8, owner: "作業員W1", priority: 0 }), it({ id: 12, owner: "統括役（入口の直しは W1）", priority: 3 })];
const plans = workerPlans(items, ["連携が弱い: x → 作業員W2", "土台が無い: y → 作業員N", "z → 作業員W1", "宛先なし", "w → 作業員L"], now);
const W2 = plans.find((p) => p.worker === "作業員W2")!;
assert.equal(W2.open, 4); assert.equal(W2.renamed, 0); assert.equal(W2.noNext, 0); assert.deepEqual(W2.stale, []); assert.equal(W2.coreFix, 1);
assert.deepEqual(W2.next.map((x) => x.id), [806, 473, 900]);
assert.equal(W2.dayNext?.id, 806, "スイッチの無い一番上");
const C = plans.find((p) => p.worker === "統括役")!;
assert.equal(C.open, 3); assert.equal(C.renamed, 1, "もういない N2 の行は統括役の「持ち主が今いない名前」（統括役の注記つきは数えない）"); assert.equal(C.noNext, 1); assert.deepEqual(C.stale.map((x) => x.id), [505]);
assert.equal(C.coreFix, 2, "もういない作業員（N・L）宛ての芯の直しは統括役へ");
assert.equal(plans.find((p) => p.worker === "作業員W1")?.coreFix, 1);
assert.ok(plans.every((p) => p.worker !== "作業員L" && p.worker !== "作業員A"), "もういない A・L の欄は出さない");
assert.deepEqual(plans.map((p) => p.worker), ["作業員W1", "作業員W2", "統括役"]);
assert.equal(coreFixOwner("宛先なし"), null);
assert.equal(coreFixOwner("x → 作業員L"), "統括役");
const lines = workerPlanLines(plans, now);
assert.equal(lines[0], "### 作業員ごとの割り振り（台帳 todo/building・priority の小さい順・LLM なし）");
assert.ok(lines.some((l) => l === "- 作業員W2（開いている 4・芯の直しの宛先 1）"));
assert.ok(lines.some((l) => l.startsWith("- 統括役（開いている 3・止まっている 1・次の手が空 1・持ち主が今いない名前 1・芯の直しの宛先 2）")));
assert.equal(workerPlans([it({ id: 1, owner: "作業員L・作業員W2" }), it({ id: 2, owner: "作業員W1・作業員W2" })], [], now).find((p) => p.worker === "作業員W2")?.renamed, 1, "先の名前が読み替わった行だけ「今いない名前」（W1・W2 の並びは W1 のまま）");
assert.ok(lines.some((l) => l.includes("#473［夜の試験］")));
assert.ok(lines.some((l) => l === "  - 止まっている: #505（5日）"));
assert.equal(bucketOfHead(lines[0]), "conductor");
assert.deepEqual(workerPlanLines([], now), []);

// 持ち主の表のずれ（#1601 ④ の見張り）
const dr = ownerTableDrift(items);
assert.deepEqual(dr, { offTable: [{ name: "作業員N2", n: 1 }], idleLive: [] }, "開いた行の持ち主で表に無い名前（空の持ち主・done は数えない）");
const withDrift = workerPlanLines(plans, now, dr);
assert.equal(withDrift[0], lines[0], "見出しは同じ（朝の1枚の並びの箱は変えない）");
assert.equal(withDrift[1], "- 持ち主の表のずれ: 開いた行の持ち主なのに表に無い名前 作業員N2 1（統括役に数えている） → 今いる作業員なら scripts/lib/live-owner.ts の LIVE_WORKERS に足す・もういない作業員なら行を付け替える");
assert.deepEqual(withDrift.slice(2), lines.slice(1), "ずれの1行の他は同じ");
// 12/25 15時の形: 表が A・L のまま・開いた行は W1・W2・統括役
const now1225 = [it({ id: 1, owner: "作業員W2" }), it({ id: 2, owner: "作業員W2", stage: "building" }), it({ id: 3, owner: "作業員W1" }), it({ id: 4, owner: "統括役" }), it({ id: 5, owner: "統括役（入口の直しは W1）" }), it({ id: 6, owner: "作業員A", stage: "on" }), it({ id: 9, owner: "作業員L", stage: "done" })];
const stale = ownerTableDrift(now1225, ["作業員A", "作業員L"]);
assert.deepEqual(stale, { offTable: [{ name: "作業員W2", n: 2 }, { name: "作業員W1", n: 1 }], idleLive: ["作業員A", "作業員L"] }, "表が古い: 今いる W1・W2 が表に無く、表の A・L に開いた行が無い（on・done の A・L は数えない）");
assert.match(ownerDriftLine(stale)!, /表に無い名前 作業員W2 2・作業員W1 1（統括役に数えている）／表の作業員で開いた行が0: 作業員A・作業員L → /);
const clean = ownerTableDrift(now1225);
assert.deepEqual(clean, { offTable: [], idleLive: [] }, "表を W1・W2 に直した後はずれ無し（統括役の注記つき・on・done の古い名前は数えない）");
assert.equal(ownerDriftLine(clean), null);
assert.equal(workerPlanLines(plans, now, clean).length, lines.length, "ずれが無ければ1行も足さない");
assert.deepEqual(ownerTableDrift([it({ id: 1, owner: "read" }), it({ id: 2, owner: "  " })]).offTable, [], "段の鍵・空は名前に数えない");
const many = ownerTableDrift(["作業員D", "作業員C", "作業員F", "作業員L2", "作業員S2", "作業員R1", "作業員R1"].map((o, i) => it({ id: 100 + i, owner: o })));
assert.equal(many.offTable[0].name, "作業員R1", "多い順");
assert.match(ownerDriftLine(many)!, / ほか 1名（統括役に数えている）/);
assert.equal(ownerDriftLine(null), null);
console.log("worker-assign ok 39");
