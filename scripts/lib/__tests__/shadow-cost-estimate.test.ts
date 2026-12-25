// 実行: npx tsx scripts/lib/__tests__/shadow-cost-estimate.test.ts
// 2026-12-25 W1（台帳 #1677 ②）: 影の費用の見積もり（記録の無い回を同じ要求の Claude の行から・幅つき）。値はすべて合成
import assert from "node:assert/strict";
import { pairRange, shadowCostEstimate, shadowCostLine, SHADOW_PAIR_WINDOW_MS, SHADOW_REC_MIN_N, SHADOW_REC_ACTION_MIN_N, type ClaudeRowLite, type ShadowLogLite } from "../shadow-cost-estimate";
import { altPriceOf } from "../../../app/lib/llm-price";

const P = altPriceOf("gpt-6.2-sol");
assert.ok(P, "gpt-6.2-sol の単価がある");
const T = Date.parse("2026-12-20T03:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const c = (key: string, atMs: number, uncached: number, read: number, out: number): ClaudeRowLite => ({ created_at: iso(atMs), sys_key_full: key, input_uncached: uncached, cache_read: read, cache_write: 0, output_tokens: out });
const s = (key: string | null, atMs: number, action = "brain_fresh", usd: number | null = 0): ShadowLogLite => ({ created_at: iso(atMs), action, req_key: key, usd });

// 1組の幅: 低＝Claude と同じキャッシュ・高＝キャッシュなし・出力2倍
const r = pairRange(c("k", T, 30_000, 50_000, 2_000), P!);
assert.ok(Math.abs(r.low - (30_000 * 2 + 50_000 * 0.1 + 2_000 * 10) / 1e6) < 1e-12, `低 ${r.low}`);
assert.ok(Math.abs(r.high - (80_000 * 2 + 4_000 * 10) / 1e6) < 1e-12 && r.high > r.low, `高 ${r.high}`);

// 組の選び: 同じ鍵で一番近い行・10分を超える行は使わない・記録ありの回は見積もらない
const e = shadowCostEstimate(
  [s("k1", T + 30_000), s("k2", T + 60_000), s("k3", T), s(null, T, "brain_full"), s("k1", T, "brain_fresh", 0.05)],
  [c("k1", T, 30_000, 50_000, 2_000), c("k1", T + 9 * 60_000, 1, 1, 1), c("k2", T + SHADOW_PAIR_WINDOW_MS + 61_000, 1_000_000, 0, 0), c("k3", T - 60_000, 10_000, 0, 100)],
  P,
);
assert.equal(e.recordedN, 1); assert.ok(Math.abs(e.recordedUsd - 0.05) < 1e-12);
assert.equal(e.unrecordedN, 4, "記録の無い回 4");
assert.equal(e.paired, 2, "組は k1（近い方）と k3。k2 は10分の外・鍵なしは組なし");
const k1 = pairRange(c("k1", T, 30_000, 50_000, 2_000), P!), k3 = pairRange(c("k3", T - 60_000, 10_000, 0, 100), P!);
// 組の無い2回: k2 は brain_fresh の中央値（k1 と k3 の中央）・鍵なし brain_full は全部の中央値（同じ2つ）
const med = (a: number, b: number) => (a + b) / 2;
assert.ok(Math.abs(e.lowUsd - (k1.low + k3.low + 2 * med(k1.low, k3.low))) < 1e-12, `低の合計 ${e.lowUsd}`);
assert.ok(Math.abs(e.highUsd - (k1.high + k3.high + 2 * med(k1.high, k3.high))) < 1e-12, `高の合計 ${e.highUsd}`);
assert.ok(e.highUsd > e.lowUsd, "幅がある");

// 単価が無ければ数だけ
const z = shadowCostEstimate([s("k1", T)], [c("k1", T, 1, 1, 1)], null);
assert.equal(z.unrecordedN, 1); assert.equal(z.lowUsd, 0); assert.equal(z.paired, 0);

// 朝の1行: 記録だけの額と、見積もりを足した幅を枠の割合で出す
const line = shadowCostLine({ recordedN: 2, recordedUsd: 1, unrecordedN: 1000, paired: 900, lowUsd: 86, highUsd: 205 }, { openaiUsd: 53.67, allowanceUsd: 500 });
assert.ok(/記録の無い 1000回の見積もり \$86\.00〜\$205\.00/.test(line) && /\$139\.67〜\$258\.67/.test(line) && /28%〜52%/.test(line) && /記録だけなら \$53\.67/.test(line), line);
assert.ok(/全部の回に記録あり/.test(shadowCostLine({ recordedN: 3, recordedUsd: 0.3, unrecordedN: 0, paired: 0, lowUsd: 0, highUsd: 0 }, { openaiUsd: 10, allowanceUsd: 500 })));
assert.ok(/影の記録なし/.test(shadowCostLine({ recordedN: 0, recordedUsd: 0, unrecordedN: 0, paired: 0, lowUsd: 0, highUsd: 0 }, { openaiUsd: 10, allowanceUsd: 500 })));

// 2026-12-26 W2（#1680 ②・統括役 12/26 02時「12/25 からの記録の1回あたりで・幅の高い方をやめる」）: 記録の1回あたり（名札ごと・記録が少ない名札は全部の1回あたり）。
//   記録が SHADOW_REC_MIN_N 回より少なければ null・単価が無くても数える。値はすべて合成
{
  const rec: ShadowLogLite[] = [
    ...Array.from({ length: 25 }, (_, i) => s(null, T + i * 1000, "brain_fresh", 0.1)),
    ...Array.from({ length: 4 }, (_, i) => s(null, T + i * 1000, "brain_full", 0.2)),
  ];
  const unrec: ShadowLogLite[] = [...Array.from({ length: 10 }, () => s(null, T, "brain_fresh")), ...Array.from({ length: 3 }, () => s(null, T, "brain_full")), s(null, T, "reply_generate")];
  const r1 = shadowCostEstimate([...rec, ...unrec], [], null);
  const per = (25 * 0.1 + 4 * 0.2) / 29;
  assert.equal(r1.recordedN, 29); assert.equal(r1.unrecordedN, 14);
  assert.ok(Math.abs(r1.recPerCallUsd! - per) < 1e-12, `1回あたり ${r1.recPerCallUsd}`);
  // brain_fresh は自分の1回あたり（25回≥5）・brain_full は4回＜5＝全部の1回あたり・記録の無い名札 reply_generate も全部の1回あたり
  assert.ok(Math.abs(r1.recUsd! - (10 * 0.1 + 3 * per + 1 * per)) < 1e-12, `記録の1回あたりの額 ${r1.recUsd}`);
  assert.equal(r1.lowUsd, 0, "単価が無ければ幅は 0（記録の1回あたりは出す）");
  assert.ok(SHADOW_REC_MIN_N === 20 && SHADOW_REC_ACTION_MIN_N === 5);
  const r2 = shadowCostEstimate([...rec.slice(0, 19), ...unrec], [], null);
  assert.equal(r2.recUsd, null, "記録 19回＝少ない"); assert.ok((r2.recPerCallUsd ?? 0) > 0);
  assert.equal(shadowCostEstimate(rec, [], null).recUsd, 0, "記録の無い回が無ければ 0");
  assert.equal(e.recUsd, null, "上の試験の e は記録 1回＝null");
  assert.equal(shadowCostEstimate([], [], P).recPerCallUsd, null);
  const l2 = shadowCostLine({ recordedN: 44, recordedUsd: 4.7, unrecordedN: 1028, paired: 900, lowUsd: 85, highUsd: 223, recUsd: 110, recPerCallUsd: 4.7 / 44 }, { openaiUsd: 63.63, allowanceUsd: 500 });
  assert.ok(/記録の1回あたり（記録 44回・1回 \$0\.11・名札ごと）で数えると \$110\.00＝区切りの OpenAI は \$173\.63（枠の 35%・試験の余りの関所はこちら）/.test(l2), l2);
  assert.ok(/記録の無い 1028回の見積もり \$85\.00〜\$223\.00/.test(l2), "幅はそのまま残す");
  assert.ok(!/記録の1回あたり/.test(line), "記録の1回あたりが無い形の1行は前のまま");
}
console.log("shadow-cost-estimate ok 27");
