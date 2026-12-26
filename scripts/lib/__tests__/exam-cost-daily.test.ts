// npx tsx scripts/lib/__tests__/exam-cost-daily.test.ts
import assert from "node:assert/strict";
import { nightCostsOf, qualityRowsOf, examCostMorningLines, examRunsWindow, examCostGapLine, openaiByNightOf, extraByNightOf, OPENAI_EXTRA_KB } from "../exam-cost-daily";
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
// 2026-12-25 W2（#1680・KB 061d883d）: 試験の OpenAI の分は夜の上限（実の払い）と別に数えて分けて出す
{
  const oaRows = [
    { created_at: "2026-11-24T14:00:00Z", model: "gpt-6.2-sol", action: "brain_full" }, // 11/24 23時 JST＝11/24 の晩
    { created_at: "2026-11-25T02:00:00Z", model: "gpt-6.1-terra", action: "conductor_intake" }, // 11/25 11時 JST＝まだ 11/24 の晩
    { created_at: "2026-11-25T04:00:00Z", model: "gpt-6.2-sol", action: null }, // 11/25 13時 JST＝11/25 の晩
    { created_at: "2026-11-24T15:00:00Z", model: "deepseek-v4-pro", action: "brain_full" }, // OpenAI でない
    { created_at: "2026-11-24T15:00:00Z", model: "gpt-6.2-sol", action: "learn_supervisor_pro" }, // 学びは試験でない
  ];
  const usd: Record<string, number> = { brain_full: 1.004, conductor_intake: 0.5, "": 0.2, learn_supervisor_pro: 9 };
  const by = openaiByNightOf(oaRows, (r) => usd[String(r.action ?? "")] ?? 0);
  assert.deepEqual(by, { "2026-11-24": 1.5, "2026-11-25": 0.2 });
  const q2 = qualityRowsOf(c[0], "t", { openaiUsd: by["2026-11-24"] });
  const t2 = q2.find((r) => r.metric === "exam_cost:total")!;
  assert.deepEqual(t2.detail, { cap: 10, openai: 1.5, real: 3.7 });
  assert.equal(t2.value, 5.2, "計は今まで通り（DB の関数の数え）");
  const l2 = examCostMorningLines(q2.map((r) => ({ day: r.day, metric: r.metric, value: r.value, detail: r.detail })));
  assert.equal(l2[0], "- 試験の費用（llm_usage_logs の名札・2026-11-24 の晩）: 係の試験 $2.58・手元の試験 $2.51・ほか $0.11・計 $5.20（うち OpenAI の余り $1.50・実の払い $3.70）／夜の上限 $10 の 37%（実の払いで）");
  // 上限の判定も実の払いで: 計 $12 でも OpenAI $5 なら実の払い $7＝超えていない
  const big = nightCostsOf([{ night: "2026-12-25", cat: "main", route: null, n: 10, usd: 12 }])[0];
  assert.doesNotMatch(examCostMorningLines(qualityRowsOf(big, "t", { openaiUsd: 5 }) as never)[0], /超えた/);
  assert.match(examCostMorningLines(qualityRowsOf(big, "t") as never)[0], /⚠ 上限を超えた/, "OpenAI の分が分からない晩は今まで通り計で見る");
  // OpenAI の分は計を超えない（DB の関数と読みの時刻のずれ）・読めない（null）なら detail は今まで通り
  assert.deepEqual(qualityRowsOf(c[1], "t", { openaiUsd: 99 }).find((r) => r.metric === "exam_cost:total")!.detail, { cap: 10, openai: 0.18, real: 0 });
  assert.deepEqual(qualityRowsOf(c[1], "t", { openaiUsd: null }).find((r) => r.metric === "exam_cost:total")!.detail, { cap: 10 });
}
// 2026-12-26 W2（竹内さんの決め KB 07d4d82a・統括役 12/26 23時台「足しを使った額は、報告と費用の行で「竹内さんの足し 07d4d82a」と分けて」）
{
  const rowsG = [
    { at: "2026-12-27T13:30:00Z", baseCapUsd: 12.5, extraCapUsd: 20 }, // 12/27 22:30 JST＝12/27 の晩の一番早い行
    { at: "2026-12-27T16:00:00Z", baseCapUsd: 12.4, extraCapUsd: 20 }, // 同じ晩の後の行（使わない）
    { at: "2026-12-26T14:00:00Z" }, // 前の形の行（内訳なし）＝12/26 の晩は分からない
    { at: "2026-12-28T05:00:00Z", baseCapUsd: 10, extraCapUsd: 5 }, // 12/28 14時 JST＝12/28 の晩
    { at: "壊れた", baseCapUsd: 1, extraCapUsd: 1 },
    null,
    { at: "2026-12-29T14:00:00Z", baseCapUsd: "10", extraCapUsd: 20 }, // 数でない＝使わない
  ];
  const ex = extraByNightOf(rowsG, { "2026-12-27": 25, "2026-12-28": 40, "2026-12-26": 9 });
  assert.deepEqual(ex["2026-12-27"], { baseCapUsd: 12.5, extraCapUsd: 20, extraUsd: 12.5, overUsd: 0 });
  assert.deepEqual(ex["2026-12-28"], { baseCapUsd: 10, extraCapUsd: 5, extraUsd: 5, overUsd: 25 }, "足しは今夜の分まで・越えた分は上限の外");
  assert.equal(ex["2026-12-26"], undefined, "内訳の無い晩は分からない（0 と言わない）");
  assert.equal(ex["2026-12-29"], undefined);
  const one = [{ at: "2026-12-27T13:30:00Z", baseCapUsd: 12.5, extraCapUsd: 20 }];
  assert.deepEqual(extraByNightOf(one, { "2026-12-27": 3 })["2026-12-27"], { baseCapUsd: 12.5, extraCapUsd: 20, extraUsd: 0, overUsd: 0 }, "余りの分の内＝足しは使っていない");
  assert.equal(extraByNightOf(one, {})["2026-12-27"].extraUsd, 0);
  // 費用の行と朝の1枚
  const big = nightCostsOf([{ night: "2026-12-27", cat: "main", route: null, n: 10, usd: 30 }])[0];
  const q3 = qualityRowsOf(big, "t", { openaiUsd: 25, openaiExtra: ex["2026-12-27"] });
  assert.deepEqual(q3.find((r) => r.metric === "exam_cost:total")!.detail, { cap: 10, openai: 25, real: 5, openai_extra: 12.5, openai_over: 0, openai_caps: { base: 12.5, extra: 20 }, extra_kb: "07d4d82a" });
  const l3 = examCostMorningLines(q3.map((r) => ({ day: r.day, metric: r.metric, value: r.value, detail: r.detail })));
  assert.equal(l3[0], "- 試験の費用（llm_usage_logs の名札・2026-12-27 の晩）: 係の試験 $30.00・手元の試験 $0.00・ほか $0.00・計 $30.00（うち OpenAI の余り $25.00（うち竹内さんの足し 07d4d82a $12.50）・実の払い $5.00）／夜の上限 $10 の 50%（実の払いで）");
  const big2 = nightCostsOf([{ night: "2026-12-28", cat: "main", route: null, n: 10, usd: 45 }])[0];
  assert.match(examCostMorningLines(qualityRowsOf(big2, "t", { openaiUsd: 40, openaiExtra: ex["2026-12-28"] }) as never)[0], /（うち OpenAI の余り \$40\.00（うち竹内さんの足し 07d4d82a \$5\.00・今夜の上限の外 \$25\.00）・実の払い \$5\.00）/);
  // 足しは OpenAI の分（計で切った分）を越えない・内訳の無い晩・OpenAI の分が分からない晩は今まで通り
  const small = nightCostsOf([{ night: "2026-12-27", cat: "main", route: null, n: 1, usd: 4 }])[0];
  assert.equal((qualityRowsOf(small, "t", { openaiUsd: 25, openaiExtra: ex["2026-12-27"] }).find((r) => r.metric === "exam_cost:total")!.detail as { openai_extra?: number }).openai_extra, 4);
  assert.deepEqual(qualityRowsOf(big, "t", { openaiUsd: 25, openaiExtra: null }).find((r) => r.metric === "exam_cost:total")!.detail, { cap: 10, openai: 25, real: 5 });
  assert.deepEqual(qualityRowsOf(big, "t", { openaiUsd: null, openaiExtra: ex["2026-12-27"] }).find((r) => r.metric === "exam_cost:total")!.detail, { cap: 10 });
  assert.doesNotMatch(examCostMorningLines(qualityRowsOf(big, "t", { openaiUsd: 25 }) as never)[0], /足し/, "内訳の無い晩の朝の1枚は今まで通り");
  assert.equal(OPENAI_EXTRA_KB, "07d4d82a");
}
console.log("exam-cost-daily ok 40");
