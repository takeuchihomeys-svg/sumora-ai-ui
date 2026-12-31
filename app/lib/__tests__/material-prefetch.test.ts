// 2026-11-27 作業員L: ブレインの材料の読みを先に始めて並べて待つ（app/lib/material-prefetch.ts・BRAIN_MATERIAL_PARALLEL・既定 off）
// 実行: npx tsx app/lib/__tests__/material-prefetch.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EARLY_MAX_AGE_MS, EARLY_STORE_MAX, createMaterialPrefetch, earlyStart, earlyStoreSize, makeLimiter, makePromotableLimiter, materialParallelMax, pruneEarlyStore } from "../material-prefetch";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function main() {
  assert.equal(materialParallelMax({}), 4); assert.equal(materialParallelMax({ BRAIN_MATERIAL_PARALLEL_MAX: "2" }), 2); assert.equal(materialParallelMax({ BRAIN_MATERIAL_PARALLEL_MAX: "99" }), 8);

  // off: 登録だけ・置き場で初めて呼ぶ（今まで通り）
  { let calls = 0; const p = createMaterialPrefetch(false); p.register("a", async () => { calls++; return 1; }); assert.equal(calls, 0, "off は登録で呼ばない"); assert.equal(await p.take<number>("a"), 1); assert.equal(calls, 1); }
  // on: 登録で先に始め、置き場で同じ答え・2回呼ばない
  { let calls = 0; const p = createMaterialPrefetch(true); p.register("a", async () => { calls++; await sleep(10); return "x"; }); assert.equal(await p.take<string>("a"), "x"); assert.equal(calls, 1, "on でも1回だけ"); }
  // on: guard が false の読みは先に始めない（置き場で今まで通り）
  { let calls = 0; const p = createMaterialPrefetch(true); p.register("a", async () => { calls++; return 2; }, false); await sleep(5); assert.equal(calls, 0); assert.equal(await p.take<number>("a"), 2); assert.equal(calls, 1); }
  // 失敗は置き場で同じ例外（置き場の try/catch がそのまま効く）
  for (const on of [false, true]) { const p = createMaterialPrefetch(on); p.register("e", async () => { throw new Error("読めない"); }); await sleep(1); await assert.rejects(p.take("e"), /読めない/); }
  // 答えは on と off で同じ・置き場の順に足せば並びも同じ
  {
    const jobs: Array<[string, number, string]> = [["a", 30, "A"], ["b", 5, "B"], ["c", 15, "C"], ["d", 1, "D"], ["e", 20, "E"]];
    const build = async (on: boolean) => { const p = createMaterialPrefetch(on, 2); for (const [k, ms, v] of jobs) p.register(k, async () => { await sleep(ms); return v; }); let s = ""; for (const [k] of jobs) s += `【${await p.take<string>(k)}】`; return s; };
    const off = await build(false), on = await build(true);
    assert.equal(on, off, "on と off で材料の文字が同じ（並べた順も置き場の順）");
    assert.equal(on, "【A】【B】【C】【D】【E】");
  }
  // 上限: 同時に走るのは max まで
  {
    const lim = makeLimiter(3); let running = 0, peak = 0;
    await Promise.all(Array.from({ length: 10 }, () => lim(async () => { running++; peak = Math.max(peak, running); await sleep(5); running--; })));
    assert.equal(peak, 3, "同時に走るのは上限まで");
  }
  // 並べると待ちが重なる（材料の区間が短くなる）
  {
    const t = async (on: boolean) => { const p = createMaterialPrefetch(on, 4); for (const k of ["a", "b", "c", "d"]) p.register(k, async () => { await sleep(40); return k; }); const t0 = Date.now(); for (const k of ["a", "b", "c", "d"]) await p.take(k); return Date.now() - t0; };
    const off = await t(false), on = await t(true);
    assert.ok(off >= 150 && on < 100, `off ${off}ms・on ${on}ms`);
  }
  // 登録していない読みは止める（書き間違いを黙って通さない）
  await assert.rejects(createMaterialPrefetch(true).take("無い"), /登録されていない/);
  // 8秒の待ちの間に先に始めた読み: 一番新しい通が同じで新しい時だけ受け取る・受け取りは1回・違えば捨てて読み直す
  {
    const { earlyStart, adoptEarly } = await import("../material-prefetch");
    let calls = 0; const job = { a: async () => { calls++; return "早い"; } };
    earlyStart("c1", "2026-11-27T03:00:00Z", job, 4, 1000);
    assert.equal(adoptEarly("c1", "2026-11-27T03:00:09Z", 2000), null, "待ちの間に新しい通が来たら捨てる");
    assert.equal(adoptEarly("c1", "2026-11-27T03:00:00Z", 2000), null, "捨てた後は残らない（受け取りは1回）");
    earlyStart("c2", "t", job, 4, 1000);
    assert.equal(adoptEarly("c2", "t", 1000 + 61_000), null, "60秒より古ければ捨てる");
    earlyStart("c3", "t", job, 4, 1000);
    const got = adoptEarly("c3", "t", 5000); assert.ok(got);
    const p = createMaterialPrefetch(true, 4, got);
    let lateCalls = 0; p.register("a", async () => { lateCalls++; return "遅い"; });
    assert.equal(await p.take<string>("a"), "早い", "受け取った読みを使う（同じ関数の答え）"); assert.equal(lateCalls, 0, "読み直さない");
    const q = createMaterialPrefetch(true, 4, null); q.register("a", async () => "読み直し"); assert.equal(await q.take<string>("a"), "読み直し", "受け取れない時は今まで通り読む");
    assert.equal(adoptEarly(null, "t"), null);
    void calls;
  }
  // ─── 2026-12-26 作業員W1（台帳 #1831 ②）: 受け取りでまだ始まっていない読みは今始める（上限の待ち行列で off より遅くしない）・控えを箱に残し続けない ───
  let w1 = 0; const W = (c: boolean, m: string) => { assert.ok(c, m); w1++; };
  // ① 待ち行列の道具: promote で今すぐ始まる・2回呼ばない・始めた後の promote は何もしない
  {
    const lim = makePromotableLimiter(1); let release!: () => void; let calls = 0;
    const a = lim(() => new Promise<string>((r) => { release = () => r("A"); }));
    const b = lim(async () => { calls++; return "B"; });
    await sleep(5);
    W(a.started() && !b.started() && calls === 0, "上限1: 2つ目は待ち行列（まだ始まっていない）");
    b.promote(); b.promote();
    W((await b.p) === "B" && calls === 1 && b.started(), "promote で今すぐ始まり、1回だけ呼ぶ（1つ目を待たない）");
    release(); W((await a.p) === "A", "1つ目はそのまま終わる");
    const c = lim(async () => { calls++; return "C"; }); await c.p; c.promote();
    W(calls === 2, "始めた後の promote は何もしない（2回呼ばない）");
  }
  // ② 上限: promote した読みの分だけ一時に増えるが、待ち行列から始まる数は上限のまま
  {
    const lim = makePromotableLimiter(2); let running = 0, peak = 0;
    const job = () => lim(async () => { running++; peak = Math.max(peak, running); await sleep(20); running--; return 1; });
    const runs = Array.from({ length: 6 }, job);
    runs[5].promote();
    await Promise.all(runs.map((r) => r.p));
    W(peak === 3, `上限2＋promote 1＝一時に3まで（${peak}）`);
    let r2 = 0, p2 = 0; const lim2 = makePromotableLimiter(2);
    await Promise.all(Array.from({ length: 6 }, () => lim2(async () => { r2++; p2 = Math.max(p2, r2); await sleep(10); r2--; }).p));
    W(p2 === 2, `promote しなければ上限のまま（${p2}）`);
    const old = makeLimiter(3); let r3 = 0, p3 = 0;
    await Promise.all(Array.from({ length: 8 }, () => old(async () => { r3++; p3 = Math.max(p3, r3); await sleep(5); r3--; })));
    W(p3 === 3, "makeLimiter（前の形）は同じ動き");
    const e = makePromotableLimiter(1); const bad = e(async () => { throw new Error("読めない"); }); bad.promote();
    await assert.rejects(bad.p, /読めない/); W(true, "悪い入力: 失敗した読みも同じ例外で返す（promote しても）");
  }
  // ③ 構造: brain-core の登録と受け取り（読みの名前は全部同じ・どの受け取りの前にも登録がある・登録は最初の受け取りより前）
  const core = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
  const reg = [...core.matchAll(/mpf\.register\("([A-Za-z]+)"/g)].map((m) => ({ k: m[1], at: m.index ?? -1 }));
  const take = [...core.matchAll(/mpf\.take[\s\S]*?\("([A-Za-z]+)"\)/g)].map((m) => ({ k: m[1], at: m.index ?? -1 }));
  W(reg.length >= 8 && take.length === reg.length, `登録 ${reg.length}・受け取り ${take.length}（1つずつ）`);
  W([...new Set(reg.map((x) => x.k))].sort().join(",") === [...new Set(take.map((x) => x.k))].sort().join(",") && new Set(reg.map((x) => x.k)).size === reg.length, "登録した名前と受け取る名前が同じ（受け取らない読みが枠を取らない・重ねて登録しない）");
  W(Math.max(...reg.map((x) => x.at)) < Math.min(...take.map((x) => x.at)), "登録は全部、最初の受け取りより前（材料の初めで1回）");
  W(core.includes("mpMod.createMaterialPrefetch(mpOn, mpMod.materialParallelMax(), mpEarly)"), "ブレインは createMaterialPrefetch（受け取りで promote する形）を使う");
  // ④ brain-core の登録の順と受け取りの順で、上限 1〜4 のどれでも、どの受け取りも off（受け取りの所で呼ぶ）より遅くならない（promote が無いと上限1で pendNow が約160ms 待つ形）
  {
    const ms: Record<string, number> = { offline: 20, ptNote: 60, nearOpinion: 40, sentBundles: 30, customerMemo: 80, pendNow: 10, prevDecision: 10, condHistory: 10, dealOutcomes: 10, reapply: 30 };
    const order = take.map((x) => x.k), regOrder = reg.map((x) => x.k);
    const run = async (on: boolean, max: number) => {
      const mp = createMaterialPrefetch(on, max);
      for (const k of regOrder) mp.register(k, async () => { await sleep(3 * (ms[k] ?? 20)); return k; });
      const waits: number[] = []; let text = "";
      for (const k of order) { const t0 = Date.now(); text += `【${await mp.take<string>(k)}】`; waits.push(Date.now() - t0); }
      return { waits, text };
    };
    for (const max of [1, 4]) {
      const off = await run(false, max), on = await run(true, max);
      const worst = Math.max(...on.waits.map((w, i) => w - off.waits[i]));
      W(worst <= 25, `上限 ${max}: どの受け取りも off より遅くならない（一番の差 ${worst}ms・誤差 25ms まで）`);
      W(on.text === off.text, `上限 ${max}: 材料の文字は on と off で同じ（受け取りの順）`);
    }
  }
  // ⑤ 控え（8秒の待ちの間の先読み）: 60秒より古い物と上限を超えた分を消す・新しい控えは受け取れる
  {
    const { adoptEarly } = await import("../material-prefetch");
    const job = { a: async () => "早い" };
    pruneEarlyStore(Number.MAX_SAFE_INTEGER); // 前の試験の控えを空に
    W(earlyStoreSize() === 0, "空から");
    earlyStart("old1", "t", job, 4, 1_000); earlyStart("old2", "t", job, 4, 2_000);
    W(earlyStoreSize() === 2, "受け取られなかった控えは残っていた");
    earlyStart("new1", "t", job, 4, 2_000 + EARLY_MAX_AGE_MS); // old1 は 61秒前・old2 はちょうど60秒前
    W(earlyStoreSize() === 2 && adoptEarly("old1", "t", 2_000 + EARLY_MAX_AGE_MS) === null, "足す時に60秒より古い控えを消す（old1）・境目ちょうど（old2）は残す（adoptEarly と同じ線）");
    W(!!adoptEarly("new1", "t", 2_000 + EARLY_MAX_AGE_MS + 2), "新しい控えは今まで通り受け取れる");
    pruneEarlyStore(Number.MAX_SAFE_INTEGER);
    for (let i = 0; i < EARLY_STORE_MAX + 20; i++) earlyStart(`c${i}`, "t", job, 4, 10_000 + i);
    W(earlyStoreSize() === EARLY_STORE_MAX, `上限 ${EARLY_STORE_MAX} を超えない（${earlyStoreSize()}）`);
    W(adoptEarly("c0", "t", 10_100) === null && !!adoptEarly(`c${EARLY_STORE_MAX + 19}`, "t", 10_200), "超えた分は古い順に消す（一番新しい控えは残る）");
    W(pruneEarlyStore(10_000 + EARLY_MAX_AGE_MS + 500) > 0 && earlyStoreSize() < EARLY_STORE_MAX, "pruneEarlyStore は消した数を返す");
    pruneEarlyStore(Number.MAX_SAFE_INTEGER);
  }
  console.log(`material-prefetch ok 21＋${w1}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
