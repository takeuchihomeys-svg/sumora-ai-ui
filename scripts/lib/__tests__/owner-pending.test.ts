// 実行: npx tsx scripts/lib/__tests__/owner-pending.test.ts
// 2027-01-02 統括役（#2253・出口の鎖）: 竹内さんが答えた後の名前を「答え待ち」のまま自動で on の対象から外し続けない・本当に待っている名前は外す
import assert from "node:assert/strict";
import { ownerPendingOf, switchNamesOfCell } from "../owner-pending";

const st = new Map([["u-open", "open"], ["u-ans", "answered"], ["u-obs", "obsolete"]]);
const r = (switch_name: string | null, o: Record<string, unknown> = {}) => ({ switch_name, stage: "built_off", owner_question_id: null, owner_question_uuid: null, ...o });
// 答え済み・取り下げの問いは待ちでない（01/02 に止まったままだった3本の形）
const a = ownerPendingOf([r("ANSWERED_ONE", { owner_question_uuid: "u-ans" }), r("OBSOLETE_ONE", { owner_question_uuid: "u-obs" }), r("OPEN_ONE", { owner_question_uuid: "u-open" }), r("STAGE_WAIT", { stage: "waiting_owner" })], st);
assert.deepEqual([...a.keys()].sort(), ["OPEN_ONE", "STAGE_WAIT"]);
// 見つからない問い・番号だけの古い結びは安全側（待ち）
const b = ownerPendingOf([r("LOST_Q", { owner_question_uuid: "u-none" }), r("OLD_ID", { owner_question_id: 12 })], st);
assert.deepEqual([...b.keys()].sort(), ["LOST_Q", "OLD_ID"]);
// やめた行・名前の無い行は数えない・「A,B」の欄は両方・同じ名前の別の行が待ちなら待ち
assert.equal(ownerPendingOf([r("GONE_ONE", { stage: "dropped", owner_question_uuid: "u-open" }), r(null, { stage: "waiting_owner" })], st).size, 0);
assert.deepEqual([...ownerPendingOf([r("PAIR_A,PAIR_B", { owner_question_uuid: "u-open" })], st).keys()], ["PAIR_A", "PAIR_B"]);
assert.ok(ownerPendingOf([r("TWO_ROWS", { owner_question_uuid: "u-ans" }), r("TWO_ROWS", { owner_question_uuid: "u-open" })], st).has("TWO_ROWS"));
assert.deepEqual(switchNamesOfCell("FOO_BAR・BAZ_QUX (説明)"), ["FOO_BAR", "BAZ_QUX"]); assert.deepEqual(switchNamesOfCell(null), []);
console.log("owner-pending OK");
