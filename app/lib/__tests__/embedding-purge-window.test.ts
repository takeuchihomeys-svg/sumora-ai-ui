// 実行: npx tsx app/lib/__tests__/embedding-purge-window.test.ts
import assert from "node:assert/strict";
import { embeddingPurgeNow, embeddingPurgeNightlyOn } from "../embedding-purge-window";

const at = (iso: string) => new Date(iso);
// 既定（未設定）＝夜1回
assert.equal(embeddingPurgeNightlyOn({}), true);
// 5分毎の sweep の1日分（288回）で、夜の窓に入るのは 18:10 の1回だけ・毎時の 0〜4分は走らない
let runs: string[] = [];
for (let m = 0; m < 24 * 60; m += 5) { const d = new Date(Date.UTC(2026, 10, 29, 0, m)); if (embeddingPurgeNow(d, {}).run) runs.push(d.toISOString().slice(11, 16)); }
assert.deepEqual(runs, ["18:10"], "既定は日本時間 3:10 の1回だけ");
assert.equal(embeddingPurgeNow(at("2026-11-29T18:14:59Z"), {}).run, true);
assert.equal(embeddingPurgeNow(at("2026-11-29T18:15:00Z"), {}).run, false);
assert.equal(embeddingPurgeNow(at("2026-11-29T03:00:00Z"), { EMBEDDING_PURGE_NIGHTLY: "on" }).run, false, "毎時の 0分は走らない");
// off＝今まで通り毎時（0〜4分）
runs = [];
for (let m = 0; m < 24 * 60; m += 5) { const d = new Date(Date.UTC(2026, 10, 29, 0, m)); if (embeddingPurgeNow(d, { EMBEDDING_PURGE_NIGHTLY: "off" }).run) runs.push(d.toISOString().slice(11, 16)); }
assert.equal(runs.length, 24); assert.equal(runs[0], "00:00");
assert.equal(embeddingPurgeNow(at("2026-11-29T18:10:00Z"), { EMBEDDING_PURGE_NIGHTLY: " OFF " }).mode, "hourly");
console.log("embedding-purge-window: PASS");
