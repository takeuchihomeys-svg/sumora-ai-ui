// 2026-12-20 W2: judge の材料を並べて読む（judge-parallel-load.ts）— 順番版と同じ答え・時間は一番遅い物・依存の順・控え
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadJudgeSequential, loadJudgeParallel, judgeCacheKey, judgeCacheGet, judgeCachePut, __judgeCacheClearForTest, JUDGE_CACHE_TTL_MS, type JudgeLoaders } from "../judge-parallel-load";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Closing = { target: string };
type Profit = { discountMedianYen: number | null; n: number };

function makeLoaders(o: { profitDiscount: number | null; estimate: number | null; delay: number }) {
  const log: string[] = [];
  let tiersMade = false;
  const L: JudgeLoaders<Closing, Profit> = {
    profit: async () => { log.push("profit"); await sleep(o.delay); return { discountMedianYen: o.profitDiscount, n: 3 }; },
    estimateText: async () => { log.push("estimate"); await sleep(o.delay); return o.estimate; },
    prefW: async () => { log.push("prefW"); await sleep(o.delay); return { w: 1.2 }; },
    hookLean: async () => { log.push("hookLean"); await sleep(o.delay); return ["h"]; },
    scoringWeights: async () => { log.push("scoring"); await sleep(o.delay); return undefined; },
    closing: async () => { log.push("closing"); await sleep(o.delay); return { target: "2LDK" }; },
    proposalRange: async (c) => { log.push("range"); await sleep(o.delay); return { wide: c?.target === "2LDK" }; },
    reactions: async () => { log.push("reactions"); await sleep(o.delay); return ["遠い"]; },
    sentLike: async () => { log.push("sentLike"); await sleep(o.delay); return null; },
    ensureTiers: async () => { log.push("tiers"); await sleep(o.delay); tiersMade = true; return null; },
    prefMaps: async () => { log.push("prefMaps"); return { judge: tiersMade ? "map" : "none", equip: null }; },
  };
  return { L, log };
}

(async () => {
  let n = 0;
  for (const c of [
    { profitDiscount: 30000, estimate: 10000 },
    { profitDiscount: null, estimate: 20000 },
    { profitDiscount: null, estimate: null },
  ]) {
    const a = makeLoaders({ ...c, delay: 20 }), b = makeLoaders({ ...c, delay: 20 });
    const t0 = Date.now(); const seq = await loadJudgeSequential(a.L); const tSeq = Date.now() - t0;
    const t1 = Date.now(); const par = await loadJudgeParallel(b.L); const tPar = Date.now() - t1;
    assert.deepEqual(par, seq, "同じ材料＝同じ答え"); n++;
    assert.equal(par.prefMaps && (par.prefMaps as { judge: string }).judge, "map", "地図は作った後に読む（順の依存）"); n++;
    assert.deepEqual(par.proposalRange, { wide: true }, "提案の範囲は決め手を受け取る"); n++;
    assert.ok(tPar < tSeq / 2, `並べると速い（順 ${tSeq}ms → 並べ ${tPar}ms）`); n++;
    assert.equal(b.log.includes("estimate"), c.profitDiscount == null, "利益の割引がある時は見積の本文を読まない（今と同じ）"); n++;
  }
  // 割引の出所
  assert.equal((await loadJudgeParallel(makeLoaders({ profitDiscount: 30000, estimate: 1, delay: 0 }).L)).discountSource, "estimate_records"); n++;
  assert.equal((await loadJudgeParallel(makeLoaders({ profitDiscount: null, estimate: 1, delay: 0 }).L)).discountSource, "estimate_sheet_text"); n++;
  assert.equal((await loadJudgeParallel(makeLoaders({ profitDiscount: null, estimate: null, delay: 0 }).L)).discountYen, null); n++;

  // 控え: 条件の行が変われば鍵が変わる・60秒で切れる
  __judgeCacheClearForTest();
  const k1 = judgeCacheKey("c1", "v1", { rent_max: 8 }, ["v1"]);
  assert.notEqual(k1, judgeCacheKey("c1", "v1", { rent_max: 9 }, ["v1"]), "条件が変われば別の鍵"); n++;
  assert.notEqual(k1, judgeCacheKey("c1", "v2", { rent_max: 8 }, ["v1"]), "会話が違えば別の鍵"); n++;
  judgeCachePut(k1, { x: 1 }, 1000);
  assert.deepEqual(judgeCacheGet(k1, 1000 + JUDGE_CACHE_TTL_MS - 1), { x: 1 }); n++;
  assert.equal(judgeCacheGet(k1, 1000 + JUDGE_CACHE_TTL_MS + 1), null, "60秒で切れる"); n++;

  // 順番版は route.ts の off の道と同じ順（route の読みの順をコードで確かめる）
  const src = readFileSync(join(__dirname, "..", "..", "api", "property-brain", "judge", "route.ts"), "utf8");
  const post = src.slice(src.indexOf("export async function POST"));
  const order = ["loadCustomerProfit(", "aix_usage_logs", "prefWeightForCustomer(supabase", "hookLeanForJudge(supabase", "applyScoringWeightsForJudge(supabase", "loadClosingTargetState(supabase", "loadProposalRange(supabase", "loadReactionState(supabase", "loadSentLikeProfile(supabase", "ensureTiersOnRead(supabase", "prefMapForJudge(supabase"];
  const pos = order.map((s) => post.indexOf(s));
  assert.ok(pos.every((p) => p > 0), "off の道の読みが全部ある"); n++;
  assert.deepEqual([...pos].sort((x, y) => x - y), pos, "off の道の順は順番版と同じ"); n++;
  assert.ok(post.includes('stagedOn("JUDGE_PARALLEL_LOAD")'), "スイッチで包んでいる"); n++;
  // 2026-12-23 W2（台帳 #1481・統括役「入れ物の外で読んでいる」・station-map bdeab349c と同じ型）: 段の表を最初の読みの前に読み始め、材料の4本と並べて待ち、入れ物に入ってから段を読む
  {
    const ctxAt = post.indexOf("const switchCtxP = loadSwitchStageCtx(null)");
    const firstReadAt = post.indexOf('from("conversations").select("property_customer_id")');
    const allAt = post.indexOf("const [custRes, sentRes, patRes, convsRes, switchCtx] = await Promise.all([");
    const inAllAt = post.indexOf("switchCtxP,", allAt);
    const enterAt = post.indexOf("enterSwitchStage(switchCtx)");
    const readAt = post.indexOf('stagedOn("JUDGE_PARALLEL_LOAD")');
    assert.ok(ctxAt > 0 && firstReadAt > ctxAt, `段の表は最初の読みより前に読み始める（表 ${ctxAt}・最初の読み ${firstReadAt}）`); n++;
    assert.ok(allAt > 0 && inAllAt > allAt && enterAt > inAllAt, `材料の4本と並べて待つ（並べ ${allAt}・表 ${inAllAt}・入る ${enterAt}）`); n++;
    assert.ok(readAt > enterAt, `入れ物に入ってから段を読む（入る ${enterAt}・段 ${readAt}）`); n++;
    assert.equal(post.split("stagedOn(").length - 1, 1, "この口の段の読みは1か所（入れ物の後）"); n++;
  }
  // 送った物件と条件の行は控えない（毎回読む）
  assert.ok(post.indexOf('from("sent_properties")') < post.indexOf("preloadJudge("), "送った物件は控えの前に毎回読む"); n++;
  console.log(`judge-parallel-load: ${n} 通り OK`);
})().catch((e) => { console.error(e); process.exit(1); });
