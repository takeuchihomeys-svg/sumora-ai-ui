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

t("未着手: 束の中の行は束1本に数える（#2235 問2）・束が14日に満たなくても中の一番古い日数で残す・束が進めば中は数えない・束でない親はそのまま", () => {
  const b = { ...row({ stage: "todo", created: 6, title: "束: 「地図の穴」14 本（柱 #1779 の分）", owner: "統括役" }), id: 1854 };
  const kids = [20, 30, 40].map((d, i) => ({ ...row({ stage: "todo", created: d, owner: "統括役" }), id: 701 + i, parent_id: 1854 }));
  const pillar = { ...row({ stage: "building", created: 40, title: "【絶対・柱3】作った題" }), id: 1778 };
  const direct = { ...row({ stage: "todo", created: 25, owner: "作業員W1" }), id: 689, parent_id: 1778 };
  const xs = untouchedTodos([b, ...kids, pillar, direct], NOW);
  assert.deepEqual(xs.map((x) => [x.id, x.ageDays, x.bundled ?? 0]), [[1854, 40, 3], [689, 25, 0]]);
  assert.match(untouchedVerdict(xs).why, /うち束 1本＝中の行 3本を束1本に数えた/);
  const moved = { ...b, progress_at: at(1) };
  assert.deepEqual(untouchedTodos([moved, ...kids, direct], NOW).map((x) => x.id), [689], "束が進んだら中は数えない");
  const doneB = { ...b, stage: "done" };
  assert.deepEqual(untouchedTodos([doneB, ...kids], NOW).map((x) => x.id), [703, 702, 701], "済んだ束の中は1本ずつ（束ではない）");
  const oldB = { ...b, created_at: at(50) };
  assert.deepEqual(untouchedTodos([oldB, ...kids], NOW).map((x) => [x.id, x.ageDays, x.bundled]), [[1854, 50, 3]], "束自身も古ければ二重にしない");
});

t("流入と流出: 済んだのに開いた扱いの行（出し直し・スイッチが on でない＝redetect-guard の印）は開いた行に数える（#2235 問3）", () => {
  const rows = [
    { ...row({ stage: "done", created: 30, done: 20 }), next_step: "前\n[01/01 20:40 入口] 出し直しが来た・スイッチが本番で on でない＝反映の抜け（開いた扱いで数える）: スイッチ X" },
    { ...row({ stage: "done", created: 30, done: 20 }), next_step: "[01/01 20:40 入口] 同じ題の出し直しを止めた（work-items --add・#2235）" },
    row({ stage: "todo", created: 3 }),
  ];
  const b = ledgerFlowBalance(rows, NOW);
  assert.equal(b.open, 2);
  assert.equal(b.reopened, 1);
  assert.match(flowBalanceVerdict(b).why, /うち済んだのに開いた扱い 1/);
});
t("流入と流出: 再発で開き直した行（#2235 統括役の選択 イ）は閉じた数から外れて開いた数に入る＝閉じた数が戻るのを数で見せる", () => {
  // 開き直す前: 3日前に閉じた done の行（点検が緑で自動で済み）
  const before = row({ stage: "done", created: 10, done: 3 });
  const other = row({ stage: "done", created: 10, done: 2 });
  const b0 = ledgerFlowBalance([before, other], NOW);
  assert.deepEqual([b0.closed, b0.open, b0.redone], [2, 0, 0]);
  // 開き直した後: 同じ行が段 todo・done_at 空・頭に再発の1行（今日 01/01 18:00 JST）
  const after = { ...before, stage: "todo", done_at: null, next_step: "[01/01 18:00 再発] 済んだ行を、同じ題の赤でまた開いた（check-improve-flow・前の済み 12/29・試しの赤の訳）\n前の字" };
  const b1 = ledgerFlowBalance([after, other], NOW);
  assert.deepEqual([b1.closed, b1.open, b1.redone], [1, 1, 1], "閉じた数が1つ戻り、開いた数に1つ入る");
  assert.match(flowBalanceVerdict(b1).why, /再発で開き直した 1（閉じた数から外れて開いた数に入った）/);
  // 窓の外の古い再発は数えない（開いた数には入る）
  const old = { ...after, next_step: "[12/20 18:00 再発] 済んだ行を、同じ題の赤でまた開いた（reach-gap-run・前の済み 12/18）" };
  const b2 = ledgerFlowBalance([old, other], NOW);
  assert.deepEqual([b2.open, b2.redone], [1, 0]);
});

console.log(`ok ${ok}`);
