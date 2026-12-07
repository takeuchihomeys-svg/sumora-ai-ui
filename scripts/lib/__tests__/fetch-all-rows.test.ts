// npx tsx scripts/lib/__tests__/fetch-all-rows.test.ts
import assert from "node:assert/strict";
import { fetchAllRows } from "../fetch-all-rows";

// 1回 1,000行までしか返さない（サーバーの上限の形）表の写し
const table = Array.from({ length: 2345 }, (_, i) => ({ id: i }));
const calls: Array<[number, number]> = [];
const page = (from: number, to: number) => { calls.push([from, to]); return Promise.resolve({ data: table.slice(from, Math.min(to + 1, from + 1000)), error: null }); };
(async () => {
  const all = await fetchAllRows(page);
  assert.equal(all.length, 2345, "1,000行の上限を越えて全部読む");
  assert.deepEqual(calls, [[0, 999], [1000, 1999], [2000, 2999]], "短い頁で終わる");
  assert.deepEqual(all.map((r) => r.id).slice(998, 1002), [998, 999, 1000, 1001], "頁の境で重ならず抜けない");
  // ちょうど 1,000行の時は次の頁（空）を見て終わる
  calls.length = 0; const t2 = table.slice(0, 1000);
  assert.equal((await fetchAllRows((f, t) => { calls.push([f, t]); return Promise.resolve({ data: t2.slice(f, t + 1), error: null }); })).length, 1000);
  assert.equal(calls.length, 2);
  // エラーは投げる（黙って空にしない）
  await assert.rejects(fetchAllRows(() => Promise.resolve({ data: null, error: { message: "boom" } }), { label: "x" }), /x: boom/);
  // 上限で止めて知らせる
  let capped = 0; const big = await fetchAllRows(page, { max: 2000, onCap: (n) => { capped = n; } });
  assert.equal(big.length, 2000); assert.equal(capped, 2000);
  console.log("fetch-all-rows ok 7");
})();
