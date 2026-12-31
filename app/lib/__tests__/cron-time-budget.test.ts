// npx tsx app/lib/__tests__/cron-time-budget.test.ts
// 2026-11-22 作業員N2（台帳 #591・#592）: cron の時間の残り・一括更新の小分け
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { updateKnowledgeBudgetOn, canStartWithin, UPDATE_KNOWLEDGE_BUDGET, autoStarBulkChunk, chunksOf, updateKnowledgeUnusedMarkOn } from "../cron-time-budget";

assert.equal(updateKnowledgeBudgetOn({}), true, "11/29 竹内さん【6】既定 on"); assert.equal(updateKnowledgeBudgetOn({ UPDATE_KNOWLEDGE_TIME_BUDGET: "off" }), false);
assert.equal(updateKnowledgeBudgetOn({ UPDATE_KNOWLEDGE_TIME_BUDGET: "on" }), true);
// 11/21 の本番の形: 1組目の書き込みが 41秒で終わる → 2組目は始めない（始めると 60秒で切れていた）
assert.equal(canStartWithin(0, 41_000, UPDATE_KNOWLEDGE_BUDGET.nextChunkUntilMs), false);
assert.equal(canStartWithin(0, 20_000, UPDATE_KNOWLEDGE_BUDGET.nextChunkUntilMs), true);
assert.equal(canStartWithin(0, 39_000, UPDATE_KNOWLEDGE_BUDGET.cleanupUntilMs), true);
assert.equal(autoStarBulkChunk({}), 20, "既定は20行ずつ（11/29）"); assert.equal(autoStarBulkChunk({ AUTO_STAR_BULK_CHUNK: "off" }), null, "=off で1文");
assert.equal(autoStarBulkChunk({ AUTO_STAR_BULK_CHUNK: "10" }), 10);
assert.equal(autoStarBulkChunk({ AUTO_STAR_BULK_CHUNK: "0" }), null);
assert.equal(autoStarBulkChunk({ AUTO_STAR_BULK_CHUNK: "abc" }), null);
const ids = Array.from({ length: 46 }, (_, i) => `id${i}`);
assert.deepEqual(chunksOf(ids, 10).map((c) => c.length), [10, 10, 10, 10, 6]);
assert.deepEqual(chunksOf(ids, null).map((c) => c.length), [46], "off は今まで通り1文");
assert.deepEqual(chunksOf([], 10), []);
assert.equal(updateKnowledgeUnusedMarkOn({}), true, "印も既定 on（11/29 竹内さん【6】）"); assert.equal(updateKnowledgeUnusedMarkOn({ UPDATE_KNOWLEDGE_UNUSED_MARK: "off" }), false);
assert.equal(updateKnowledgeUnusedMarkOn({ UPDATE_KNOWLEDGE_UNUSED_MARK: "on" }), true);
// 2026-12-31 #2161: 週の整理（/api/cron/design-knowledge）の上限は、成功した回の一番長い 261秒（11/30）の2倍より長く、Pro で route に書ける 800 以下
{ const src = readFileSync(join(__dirname, "..", "..", "api", "cron", "design-knowledge", "route.ts"), "utf8");
  const m = src.match(/^export const maxDuration = (\d+);/m); const sec = m ? Number(m[1]) : NaN;
  assert.ok(sec >= 261 * 2, `週の整理の上限 ${sec} 秒は成功した回の一番長い 261秒の2倍より短い（12/28 は 300 で切れた）`);
  assert.ok(sec <= 800, `週の整理の上限 ${sec} 秒は route に書ける 800 を超える（関数ごとの設定が要る）`); }
// 2026-12-31 #2165: 物件の自動検索の便（/api/cron/auto-property-search）の上限は、14日28回で成功した一番長い 57.3秒の2倍より長く、800 以下
//   （60 の時は 12/24・12/27・12/30・12/31 の4回、積む途中で Vercel に止められた）
{ const src = readFileSync(join(__dirname, "..", "..", "api", "cron", "auto-property-search", "route.ts"), "utf8");
  const m = src.match(/^export const maxDuration = (\d+);/m); const sec = m ? Number(m[1]) : NaN;
  assert.ok(sec >= 57.3 * 2, `物件の自動検索の便の上限 ${sec} 秒は成功した回の一番長い 57.3秒の2倍より短い（60 の時は4回止められた）`);
  assert.ok(sec <= 800, `物件の自動検索の便の上限 ${sec} 秒は route に書ける 800 を超える`); }
// 2026-12-31 #2165 の続き（同じ型「上限の手前で走る cron」）: 月曜の朝の週の仕事は毎週伸びている。上限は成功した一番長い回の2倍以上・800 以下
//   （12/28 は design-knowledge・kb-eval が 300 で止められ、property-search-knowledge 287.5・scoring-pref-learning 288.5 は上限の 96%）
for (const [route, longestOk, ja] of [
  ["property-search-knowledge", 287.5, "物件検索の週の知見（12/28）"],
  ["kb-eval", 249.0, "設計知見の RAG の週の物差し（12/21・12/28 は止められた）"],
  ["scoring-pref-learning", 288.5, "好みの重みの週の学び（12/28）"],
  ["update-knowledge", 54.5, "知見の毎晩の更新（12/24 からの一番長い回・中の枠 25秒・40秒の上の余裕）"],
] as const) {
  const src = readFileSync(join(__dirname, "..", "..", "api", "cron", route, "route.ts"), "utf8");
  const m = src.match(/^export const maxDuration = (\d+);/m); const sec = m ? Number(m[1]) : NaN;
  assert.ok(sec >= longestOk * 2, `${ja}の上限 ${sec} 秒は成功した一番長い ${longestOk}秒の2倍より短い（毎週伸びている）`);
  assert.ok(sec <= 800, `${ja}の上限 ${sec} 秒は route に書ける 800 を超える`);
}
// 2026-12-31 #2165 の続き: 画像の片付け（/api/cleanup-images・cron の置き場の外）は 12/30 に 60 秒で止められた（いつもは 17〜28秒）。
//   止められた上限の2倍以上（成功した一番長い 28.3秒の2倍は 60 に収まっていたのに止められた＝止められた時は上限そのものを2倍以上に）・800 以下
{ const src = readFileSync(join(__dirname, "..", "..", "api", "cleanup-images", "route.ts"), "utf8");
  const m = src.match(/^export const maxDuration = (\d+);/m); const sec = m ? Number(m[1]) : NaN;
  assert.ok(sec >= 60 * 2, `画像の片付けの上限 ${sec} 秒は止められた 60 秒の2倍より短い（12/30 12:23 に止められた）`);
  assert.ok(sec <= 800, `画像の片付けの上限 ${sec} 秒は route に書ける 800 を超える`); }
console.log("cron-time-budget: ok");
