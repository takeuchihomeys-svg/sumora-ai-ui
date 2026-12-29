// 2026-12-29 作業員W2（#2037）: 試験の回の使った額（scripts/lib/exam-spent-usd.ts）と brain-exam の配線
// 実行: npx tsx scripts/lib/__tests__/exam-spent-usd.test.ts（自己完結・LLM も DB も使わない。全 PASS で exit 0）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { judgeCallUsd, examSpentUsd, childSpentUsd } from "../exam-spent-usd";
import { altUsageUsd } from "../../../app/lib/llm-price";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log(`ok ${n} ${name}`); };
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

// 平日 UTC 02:00（JST 11:00＝混雑）・土曜 UTC 02:00（混雑でない）・平日 UTC 05:00（JST 14:00＝混雑の間）
const PEAK = Date.parse("2026-12-29T02:00:00Z"), SAT = Date.parse("2026-12-26T02:00:00Z"), GAP = Date.parse("2026-12-29T05:00:00Z");
const U = { prompt_cache_miss_tokens: 353_673, prompt_cache_hit_tokens: 32_256, completion_tokens: 3_000 };
const base = altUsageUsd({ model: "deepseek-v4-pro", input_uncached: U.prompt_cache_miss_tokens, cache_read: U.prompt_cache_hit_tokens, output_tokens: U.completion_tokens, created_at: null });

t("判定の額: 混雑の時刻は2倍・混雑でない時刻はそのまま（llm-price と同じ単価）", () => {
  assert.ok(base > 0);
  assert.ok(near(judgeCallUsd("deepseek-v4-pro", U, PEAK), base * 2));
  assert.ok(near(judgeCallUsd("deepseek-v4-pro", U, SAT), base));
  assert.ok(near(judgeCallUsd("deepseek-v4-pro", U, GAP), base));
});
t("判定の額: 記録の数え（altUsageUsd・その時刻の混雑2倍）と1円も違わない", () => {
  for (const at of [PEAK, SAT, GAP]) {
    const rec = altUsageUsd({ model: "deepseek-v4-pro", input_uncached: U.prompt_cache_miss_tokens, cache_read: U.prompt_cache_hit_tokens, output_tokens: U.completion_tokens, created_at: new Date(at).toISOString() });
    assert.ok(near(judgeCallUsd("deepseek-v4-pro", U, at), rec), `${new Date(at).toISOString()}`);
  }
});
t("判定の額: 知らないモデル・usage 無しは 0（悪い入力）", () => {
  assert.equal(judgeCallUsd("unknown-model", U, PEAK), 0);
  assert.equal(judgeCallUsd("deepseek-v4-pro", null, PEAK), 0);
  assert.equal(judgeCallUsd("deepseek-v4-pro", undefined, PEAK), 0);
  assert.equal(judgeCallUsd("deepseek-v4-pro", {}, PEAK), 0);
});
t("★ 実物 12/28 rs1893 の子 1: 録音 $0.5836（判定 $0.1127 が中に入っている）＋判定 $0.1126 → 録音だけ $0.5836（旧は $0.6962）", () => {
  assert.ok(near(examSpentUsd({ cassetteRealUsd: 0.5836, judgeUsd: 0.1126 }), 0.5836));
  assert.ok(near(examSpentUsd({ cassetteRealUsd: 0.5836, judgeUsd: 0.1126, childUsd: 0.2994 }), 0.5836 + 0.2994));
});
t("録音が無い回（LLM_CASSETTE=off）は判定の数え＋子", () => {
  assert.ok(near(examSpentUsd({ cassetteRealUsd: null, judgeUsd: 0.1126 }), 0.1126));
  assert.ok(near(examSpentUsd({ cassetteRealUsd: undefined, judgeUsd: 0.05, childUsd: 0.2 }), 0.25));
  assert.ok(near(examSpentUsd({ cassetteRealUsd: Number.NaN, judgeUsd: 0.05 }), 0.05), "読めない数は無い扱い");
  assert.ok(near(examSpentUsd({ cassetteRealUsd: 0, judgeUsd: 0.05 }), 0), "録音があって 0 円なら 0（判定は録音の中）");
});
t("子の額: total があれば total だけ（判定は中）・無ければ判定・読めない物は 0", () => {
  assert.ok(near(childSpentUsd({ total: { realUsd: 0.5836 }, judge: { usd: 0.1126 } }), 0.5836));
  assert.ok(near(childSpentUsd({ judge: { usd: 0.1126 } }), 0.1126));
  assert.equal(childSpentUsd({}), 0);
  assert.equal(childSpentUsd(null), 0);
  assert.equal(childSpentUsd({ total: {} , judge: { usd: 0.1 } }), 0, "total があって額が無い＝録音は 0 円");
  assert.equal(childSpentUsd({ total: { realUsd: Number.NaN } }), 0);
});

// 配線（brain-exam.ts の字を読む）: 判定の額は本当の今・使った額は録音だけ・子と依頼の費用も同じ数え
const src = readFileSync(join(__dirname, "..", "..", "brain-exam.ts"), "utf8");
t("配線: 判定の1回の額は judgeCallUsd(model, j.usage, realNowMs())（試験の時計の new Date() で2倍を決めない）", () => {
  assert.match(src, /const usd1 = judgeCallUsd\(model, j\.usage, realNowMs\(\)\);/);
  assert.doesNotMatch(src, /isDeepseekPeakAt\(new Date\(\)\)/);
  assert.match(src, /import \{ realNow as realNowMs \} from "\.\/lib\/exam-clock";/);
});
t("配線: 判定の手元の控えの時刻も本当の今", () => {
  assert.match(src, /appendLocalSpend\(\{ at: new Date\(realNowMs\(\)\)\.toISOString\(\), tool: "brain-exam-judge"/);
});
t("配線: 回の上限の使った額は examSpentUsd（録音があれば判定を足さない）", () => {
  assert.match(src, /const spentUsdNow = \(\): number => \{ const st = cassetteStatsNow\(\); return examSpentUsd\(\{ cassetteRealUsd: st \? st\.total\.realUsd : null, judgeUsd: /);
  assert.doesNotMatch(src, /\(st\?\.total\.realUsd \?\? 0\) \+ \(typeof judgeCost === "undefined" \? 0 : judgeCost\.usd\)/);
});
t("配線: 前を作った子の額は childSpentUsd・依頼の費用は examSpentUsd（どこも判定を足し直さない）", () => {
  assert.match(src, /childUsd \+= childSpentUsd\(cost\);/);
  assert.doesNotMatch(src, /\(cost\.total\?\.realUsd \?\? 0\) \+ \(cost\.judge\?\.usd \?\? 0\)/);
  assert.match(src, /この依頼の費用（前を作った分も）: 約 \$\$\{examSpentUsd\(\{ cassetteRealUsd: cst\.total\?\.realUsd \?\? 0, judgeUsd: judgeCost\.usd, childUsd: baselineReuse\.childUsd \}\)\.toFixed\(4\)\}/);
  assert.doesNotMatch(src, /realUsd \?\? 0\) \+ judgeCost\.usd/);
});
t("前提: 判定の fetch は録音を通る（再生の印で数えないのはそのため）＝録音の数えに判定が入る", () => {
  assert.match(src, /if \(res\.headers\.get\("x-llm-cassette"\) === "replay"\) \{ judgeCost\.replayed\+\+;/);
  const cas = readFileSync(join(__dirname, "..", "llm-cassette.ts"), "utf8");
  assert.match(cas, /api\\\.deepseek\\\.com/, "録音の宛先に DeepSeek がある");
});
console.log(`\n${n} passed`);
