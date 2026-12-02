// 2026-12-01 作業員D（台帳 #878 ③ の下準備）
// 実行: npx tsx scripts/lib/__tests__/relation-weight.test.ts
import assert from "node:assert/strict";
import { weightTable, weightTableText, cutOf, isDaytimeJst, FEATURES, type WeightSample } from "../relation-weight";
import type { TrustMeter } from "../../../app/lib/relation-meters";

const T = (o: Partial<TrustMeter>): TrustMeter => ({ promises: { kept: 0, late: 0, overdue: 0, open: 0 }, watch: { kept: 0, open: 0 }, chases: 0, replyMedianMin: null, replyN: 0, deepTopics: [], ...o });
const S = (id: string, applied: boolean, t: Partial<TrustMeter>): WeightSample => ({ id8: id, applied, trust: T(t), fx: [] });
const ss = [
  S("a1", true, { promises: { kept: 2, late: 0, overdue: 0, open: 0 }, deepTopics: ["費用"], replyMedianMin: 30 }),
  S("a2", true, { promises: { kept: 1, late: 0, overdue: 0, open: 0 }, deepTopics: ["費用", "審査"], replyMedianMin: 50 }),
  S("b1", false, { promises: { kept: 1, late: 1, overdue: 0, open: 0 }, chases: 1, replyMedianMin: 2000 }),
  S("b2", false, { replyMedianMin: 400 }),
];
const t = weightTable(ss, 2);
assert.deepEqual(t.overall, { n: 4, applied: 2, rate: 0.5 });
const row = (f: string, b: string) => t.rows.find((r) => r.feature === f && r.bucket === b);
// 約束の無い会話は約束の数に入れない
assert.equal(row("promise_any_late", "有り")?.n, 1);
assert.equal(row("promise_any_late", "無し（全部守った）")?.n, 2);
assert.equal(row("promise_any_late", "無し（全部守った）")?.diff, 50);
assert.equal(row("reply_speed", "1時間未満")?.rate, 1);
assert.equal(row("reply_speed", "1日以上")?.few, true);
assert.equal(row("deep_n", "0")?.applied, 0);
assert.equal(row("deep_費用", "聞いた")?.n, 2);
assert.equal(row("chases", "有り")?.applied, 0);
// 手の無い会話は手の数に入れない
assert.ok(!t.rows.some((r) => r.feature.startsWith("fx_")));
const txt = weightTableText(t);
assert.ok(txt.startsWith("全体: 4件・申込に進んだ 2（50%）"));
assert.ok(!/a1|b1/.test(txt)); // 会話の id は表に出さない
assert.equal(new Set(FEATURES.map((f) => f.key)).size, FEATURES.length);
// 照らしの時点
assert.equal(cutOf({ appliedAt: "2026-11-01T00:01:00Z", lastCustomerAt: "2026-11-05T00:00:00Z" }), Date.parse("2026-11-01T00:00:00Z"));
assert.equal(cutOf({ appliedAt: null, lastCustomerAt: "2026-11-05T00:00:00Z" }), Date.parse("2026-11-05T00:00:00Z"));
assert.equal(cutOf({ appliedAt: null, lastCustomerAt: null }), null);
// 昼の止め（JST）
assert.equal(isDaytimeJst(Date.parse("2026-12-01T01:00:00Z")), true); // 10時
assert.equal(isDaytimeJst(Date.parse("2026-12-01T13:30:00Z")), false); // 22時半
assert.equal(isDaytimeJst(Date.parse("2026-12-01T23:00:00Z")), false); // 翌8時
console.log("relation-weight: ok");
