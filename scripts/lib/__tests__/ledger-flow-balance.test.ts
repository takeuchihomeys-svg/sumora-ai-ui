// scripts/lib/__tests__/ledger-flow-balance.test.ts — 台帳の流入と流出・一度も進まない未着手（台帳 #2233 S1・KB 5e943e64・4ef50198）
// 実行: npx tsx scripts/lib/__tests__/ledger-flow-balance.test.ts
import assert from "node:assert/strict";
import {
  FLOW_BALANCE_DAYS, UNTOUCHED_TODO_DAYS, closedAtOf, ledgerFlowBalance, untouchedTodos, untouchedByOwner, flowBalanceVerdict, untouchedVerdict,
} from "../ledger-flow-balance";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const D = 86_400_000;
// 2027-01-01 19:30 JST
const NOW = Date.parse("2027-01-01T10:30:00.000Z");
const at = (daysAgo: number) => new Date(NOW - daysAgo * D).toISOString();
let seq = 1;
const row = (o: Partial<{ stage: string; created: number; done: number | null; updated: number | null; progress: number | null; owner: string | null; origin: string | null; title: string }>) => ({
  id: seq++, stage: o.stage ?? "todo", created_at: at(o.created ?? 1), done_at: o.done != null ? at(o.done) : null,
  updated_at: o.updated != null ? at(o.updated) : null, progress_at: o.progress != null ? at(o.progress) : null,
  owner: o.owner ?? null, origin: o.origin ?? null, title: o.title ?? "題", parent_id: null,
});

t("閉じた時刻: done は done_at（無ければ updated_at）・dropped は updated_at・開いた行は null", () => {
  assert.equal(closedAtOf({ stage: "done", done_at: at(2), updated_at: at(1) }), NOW - 2 * D);
  assert.equal(closedAtOf({ stage: "done", done_at: null, updated_at: at(1) }), NOW - D);
  assert.equal(closedAtOf({ stage: "dropped", done_at: null, updated_at: at(3) }), NOW - 3 * D);
  assert.equal(closedAtOf({ stage: "on", done_at: null, updated_at: at(1) }), null, "on は閉じたと数えない（本番の数まで）");
  assert.equal(closedAtOf({ stage: "done", done_at: "壊れた", updated_at: null }), null);
});

t("流入と流出: 作る側が上回る＝赤（本番の 01/01 の形: 作る速さが閉じる速さの約3倍）", () => {
  const rows = [
    ...Array.from({ length: 9 }, () => row({ created: 2 })),
    ...Array.from({ length: 3 }, () => row({ stage: "done", created: 20, done: 2 })),
  ];
  const b = ledgerFlowBalance(rows, NOW);
  assert.equal(b.days, FLOW_BALANCE_DAYS);
  assert.equal(b.created, 9); assert.equal(b.closed, 3); assert.equal(b.done, 3); assert.equal(b.dropped, 0);
  assert.equal(b.open, 9);
  assert.equal(b.perDay.length, 7); assert.equal(b.perDay[b.perDay.length - 1].day, "2026-12-31", "最後の日は昨日（今日は途中なので入れない）");
  const v = flowBalanceVerdict(b);
  assert.equal(v.state, "bad"); assert.match(v.why, /3倍/); assert.match(v.why, /未着手が毎日増える/);
});

t("流入と流出: 閉じた ≥ 作った＝緑・今日の分と窓の外は数えない", () => {
  const rows = [
    row({ created: 3 }), row({ stage: "dropped", created: 30, updated: 3 }), row({ stage: "done", created: 30, done: 4 }),
    row({ created: 0.1 }), // 今日作った＝数えない
    row({ created: 9 }), // 窓の外（8日より前）
  ];
  const b = ledgerFlowBalance(rows, NOW);
  assert.equal(b.created, 1); assert.equal(b.closed, 2); assert.equal(b.dropped, 1);
  assert.equal(flowBalanceVerdict(b).state, "ok");
  assert.equal(flowBalanceVerdict(null).state, "unknown");
});

t("流入と流出: 作った > 閉じた が昨日から何日続いたか（途切れたら止める）", () => {
  const rows = [row({ created: 1 }), row({ created: 2 }), row({ stage: "done", created: 20, done: 3 }), row({ stage: "done", created: 20, done: 3 }), row({ created: 4 })];
  const b = ledgerFlowBalance(rows, NOW);
  assert.equal(b.overRun, 2, "昨日・一昨日は作った > 閉じた、3日前は閉じたが上＝2日");
});

t("未着手: 一度も進まず14日を越えた todo だけ・古い順・進んだ行と作り中は入れない", () => {
  const rows = [
    row({ created: 15, owner: "統括役" }),
    row({ created: 30, owner: "作業員W2", origin: "owner_request" }),
    row({ created: 20, progress: 5, owner: "統括役" }), // 一度進んだ
    row({ created: 13, owner: "統括役" }), // まだ14日の手前
    row({ stage: "building", created: 40, owner: "作業員W1" }),
    row({ stage: "done", created: 40 }),
  ];
  const xs = untouchedTodos(rows, NOW);
  assert.deepEqual(xs.map((x) => x.ageDays), [30, 15]);
  assert.equal(UNTOUCHED_TODO_DAYS, 14);
  const v = untouchedVerdict(xs);
  assert.equal(v.state, "bad"); assert.match(v.why, /2本/); assert.match(v.why, /竹内さんの頼み 1本/); assert.match(v.why, /統括役 1/);
  assert.equal(untouchedVerdict([]).state, "ok");
  assert.equal(untouchedVerdict(null).state, "unknown");
});

t("持ち主ごと: 多い順・持ち主の無い行は「持ち主なし」", () => {
  const xs = [
    { id: 1, title: "", owner: "統括役", origin: null, ageDays: 20 }, { id: 2, title: "", owner: "統括役", origin: null, ageDays: 20 },
    { id: 3, title: "", owner: null, origin: null, ageDays: 20 }, { id: 4, title: "", owner: " ", origin: null, ageDays: 20 },
    { id: 5, title: "", owner: "作業員W1", origin: null, ageDays: 20 },
  ];
  assert.deepEqual(untouchedByOwner(xs), [{ owner: "持ち主なし", n: 2 }, { owner: "統括役", n: 2 }, { owner: "作業員W1", n: 1 }]);
});

console.log(`ok ${ok}`);
