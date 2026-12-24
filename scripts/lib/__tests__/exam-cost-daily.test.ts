// npx tsx scripts/lib/__tests__/exam-cost-daily.test.ts
import assert from "node:assert/strict";
import { nightCostsOf, qualityRowsOf, examCostMorningLines, examRunsWindow, examCostGapLine } from "../exam-cost-daily";
import { nightZeroCostSteps } from "../exam-night-jobs";
const rows = [
  { night: "2026-11-24", cat: "main", route: null, n: 670, usd: 2.58 },
  { night: "2026-11-24", cat: "own", route: "script:brain-exam-l-w30-v3-sol-med", n: 247, usd: 2.46 },
  { night: "2026-11-24", cat: "own", route: "script:brain-exam-a-x", n: 10, usd: 0.05 },
  { night: "2026-11-24", cat: "other", route: "/api/aix/action", n: 6, usd: 0.11 },
  { night: "2026-11-25", cat: "main", route: null, n: 573, usd: 0.18 },
];
const c = nightCostsOf(rows);
assert.equal(c.length, 2);
assert.deepEqual([c[0].main, c[0].own, c[0].other, c[0].total], [2.58, 2.51, 0.11, 5.2]);
assert.equal(c[0].ownRoutes[0].route, "brain-exam-l-w30-v3-sol-med");
const q = qualityRowsOf(c[0], "t");
assert.deepEqual(q.map((r) => r.metric), ["exam_cost:main", "exam_cost:own", "exam_cost:other", "exam_cost:total"]);
assert.ok(q.every((r) => r.scope === "all" && r.day === "2026-11-24"), "scope は quality_daily_scope_chk の許す all");
const lines = examCostMorningLines(q.map((r) => ({ day: r.day, metric: r.metric, value: r.value, detail: r.detail })));
assert.equal(lines[0], "- 試験の費用（llm_usage_logs の名札・2026-11-24 の晩）: 係の試験 $2.58・手元の試験 $2.51・ほか $0.11・計 $5.20／夜の上限 $10 の 52%");
assert.match(lines[1], /⚠ 係の外の試験 \$2\.51（\$1 超え）: brain-exam-l-w30-v3-sol-med \$2\.46（247件）$/);
// 手元が $1 以下なら ⚠ は出さない
assert.equal(examCostMorningLines(qualityRowsOf(c[1], "t") as never).length, 1);
assert.deepEqual(examCostMorningLines([]), []);
assert.ok(nightZeroCostSteps("x.json").some((s) => s.args[0] === "scripts/audit-exam-cost-daily.ts" && s.args.includes("--write")));
// 2026-12-24 W2（#1669 追記）: 12/23 の形＝取り込み直しの 180行（12/15〜21 に流れた・12/23 01:26 に作られた）は朝の「前の24時間」に入れない
{
  const since = Date.parse("2026-12-22T22:30:00Z"), until = Date.parse("2026-12-23T22:30:00Z");
  const imported = Array.from({ length: 180 }, (_, i) => ({ cost_usd: i < 179 ? 0.118 : 21.28 - 0.118 * 179, ran_at: `2026-12-${15 + (i % 7)}T03:00:00Z`, created_at: "2026-12-23T01:26:30Z" }));
  const ranIn = Array.from({ length: 78 }, (_, i) => ({ cost_usd: i < 77 ? 0.1 : 7.77 - 0.1 * 77, ran_at: "2026-12-23T15:00:00Z", created_at: "2026-12-23T15:01:00Z" }));
  const sum = (xs: Array<{ cost_usd: number }>) => Math.round(xs.reduce((a, r) => a + r.cost_usd, 0) * 100) / 100;
  assert.equal(sum([...imported, ...ranIn]), 29.05); // 今までの数え（作った時刻の窓）
  const w = examRunsWindow([...imported, ...ranIn], since, until);
  assert.equal(w.length, 78); assert.equal(sum(w), 7.77); // 流した時刻の窓＝名札で数えた払い $7.93 とほぼ同じ
  assert.equal(examRunsWindow([{ ran_at: null, created_at: "2026-12-23T10:00:00Z" }], since, until).length, 1); // ran_at が無い行は作った時刻
  assert.equal(examRunsWindow([{ ran_at: "壊れた", created_at: null }], since, until).length, 0);
}
assert.match(examCostGapLine(29.05, 7.93) ?? "", /食い違う/); // 12/23 の今までの数え
assert.equal(examCostGapLine(7.77, 7.93), null); // 流した時刻で数えた後
assert.equal(examCostGapLine(1.5, 0.8), null); // 差が $1 以下
assert.equal(examCostGapLine(5, null), null);
assert.match(examCostGapLine(29.05, "7.93") ?? "", /\$7\.93/); // DB の numeric が文字で来ても読む
console.log("exam-cost-daily ok 18");
