// scripts/lib/__tests__/map-shape-compare.test.ts — 細かい段の形の比べ（#1966 ⓪-2・LLM 0・DB 0）
//   構造を見る: 分けずに測る数は朝の物差し（nextHitOf）と同じ当て方・段を選ぶ組と測る組は会話で分かれる（測る組の答えで選ばない）・
//   測る時の数えは分けずにと同じ（選び方の膨らみだけを見る）／strict は選ぶ組だけで数える・番の少ない駅は駅だけ（MAP_THIN_N の境目）・
//   同じ数は駅だけ・その会話の答えが漏れる段は選ばない・組の分け方は会話の名と seed だけで決まり seed で本当に変わる・悪い入力は数えない
//   #1966 ④（朝の1つの段の数）: 読む段の決め（1手先＝駅×場面・2手先＝駅だけ）・使う線の境目・駅×場面の鍵（other は場面なし）・shapeCompareOf と同じ数・
//   手で数えた例（膨らみで使う線を通らない・下がる駅）・悪い入力・部品は map-dist の1つ（map-check ⇄ map-shape-compare の輪が無い）
import assert from "node:assert/strict";
import { nextHitOf, MAP_THIN_N } from "../map-check";
import { shapeChooseOf, shapeChooseOneOf, shapeCompareOf, shapeFoldOf, SHAPE_STATION, type ShapeSample } from "../map-shape-compare";
import { shapeDailyLineOf, shapeDailyOf, shapeSceneKeyOf, shapeSceneOf, shapeUseLineOf, SHAPE_DAILY_SEEDS, SHAPE_READ_LEVEL, SHAPE_SCENE } from "../map-shape-compare";
import { MAP_THIN_N as DIST_THIN_N, mapDistTop } from "../map-dist";
import { resolveReplyScene } from "../../../app/lib/reply-scene";
import { turnSceneOf } from "../../../app/lib/turn-situation";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };
const L = "駅×場面", B = "分かれ道（駅をまたぐ）";
const ST = SHAPE_STATION;
/** seed の組が分かっている会話の名（組0・組1 を n 個ずつ） */
const poolOf = (seed: number, n: number, tag: string): [string[], string[]] => {
  const p: [string[], string[]] = [[], []];
  for (let i = 0; p[0].length < n || p[1].length < n; i++) { const c = `${tag}${i}`; const f = shapeFoldOf(c, seed); if (p[f].length < n) p[f].push(c); }
  return p;
};
/** 組0 では段 L で答えが分かれ（a→X・b→Y）、組1 は段 L の鍵が1つ（c）で答えは全部 Y。手で数えた答え:
 *  分けずに 駅だけ 18・L 24／全部で選ぶと L（24）／組0 で選ぶと L・組1 で選ぶと同じ数で 駅だけ／
 *  分けて（数えは全部・その会話を除く）18／strict（数えも選ぶ組だけ）6 */
const caseA = (): ShapeSample[] => {
  const [f0, f1] = poolOf(0, 12, "a");
  const xs: ShapeSample[] = [];
  f0.forEach((c, i) => xs.push({ conv: c, node: "n1", y: i % 2 ? "Y" : "X", keys: { [L]: i % 2 ? "n1:b" : "n1:a" } }));
  f1.forEach((c) => xs.push({ conv: c, node: "n1", y: "Y", keys: { [L]: "n1:c" } }));
  return xs;
};
/** 決まった乱数（線形合同法）で作る番: 3駅・鍵4つ（2割は鍵なし）・鍵 a/b は答えに寄る・番の少ない駅（n9・3番）も入れる */
const rnd = (seed: number) => () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 2 ** 32; };
const randomSamples = (): ShapeSample[] => {
  const r = rnd(7), xs: ShapeSample[] = [];
  for (let c = 0; c < 60; c++) {
    const m = 1 + Math.floor(r() * 4);
    for (let j = 0; j < m; j++) {
      const node = ["n1", "n2", "n3"][Math.floor(r() * 3)];
      const k = r() < 0.2 ? null : ["a", "b", "c", "d"][Math.floor(r() * 4)];
      const y = k === "a" && r() < 0.8 ? "X" : k === "b" && r() < 0.7 ? "Y" : ["X", "Y", "Z"][Math.floor(r() * 3)];
      xs.push({ conv: `r${c}`, node, y, keys: { [L]: k ? `${node}:${k}` : null } });
    }
  }
  for (let i = 0; i < 3; i++) xs.push({ conv: `r-few${i}`, node: "n9", y: "Z", keys: { [L]: "n9:a" } });
  return xs;
};
const shuffle = <X>(xs: X[], seed: number): X[] => { const r = rnd(seed), a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const close = (a: number, b: number, msg: string) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} と ${b}`);

console.log("■ 組の分け方");
t("会話の名と seed だけで決まる（同じ入力は同じ組・0 か 1 だけ・値を固定して毎朝同じ）", () => {
  const names = ["a", "conv-1", "c0000001-0000-0000-0000-000000000000", "dd34f5b0", "zz"];
  assert.deepEqual(names.map((n) => shapeFoldOf(n, 0)), [1, 1, 1, 1, 1]);
  assert.deepEqual(names.map((n) => shapeFoldOf(n, 1)), [1, 0, 1, 0, 1]);
  assert.deepEqual(names.map((n) => shapeFoldOf(n, 7)), [1, 1, 0, 0, 1]);
  assert.deepEqual(names.map((n) => shapeFoldOf(n)), names.map((n) => shapeFoldOf(n, 0)), "seed の既定は 0");
  for (let i = 0; i < 50; i++) assert.ok([0, 1].includes(shapeFoldOf(`x${i}`, i)));
});
t("組はほぼ半分ずつ・seed を変えると本当に別の分け方（ただの入れ替えでない＝FNV の下の1ビットの偶奇だけで決めない）", () => {
  for (const [sa, sb] of [[0, 1], [0, 2], [1, 2], [0, 7]]) {
    let d = 0, one = 0;
    for (let i = 0; i < 400; i++) { const a = shapeFoldOf(`g${i}`, sa), b = shapeFoldOf(`g${i}`, sb); if (a !== b) d++; one += a; }
    assert.ok(one >= 160 && one <= 240, `seed ${sa} の組1 が ${one}/400`);
    assert.ok(d >= 120 && d <= 280, `seed ${sa} と ${sb} で組が変わる会話 ${d}/400（0 や 400 は分け方が1通り）`);
  }
});

console.log("■ 分けずに測る数＝朝の物差しと同じ当て方");
t("段を決めた当たりは nextHitOf の fine と同じ（細かい段・駅だけ）・3つの戻り方を全部通る", () => {
  const xs = randomSamples();
  const r = shapeCompareOf(xs, [L]);
  const fine = nextHitOf(xs.map((s) => ({ conv: s.conv, node: s.node, fine: (s.keys?.[L] as string | null) ?? null, y: s.y })), 1);
  const station = nextHitOf(xs.map((s) => ({ conv: s.conv, node: s.node, fine: null, y: s.y })), 1);
  assert.equal(r.whole[L], fine.fine);
  assert.equal(r.whole[ST], station.fine);
  assert.ok(fine.used.fine > 0 && fine.used.node > 0 && fine.used.all > 0, `細かい段・駅・全体の3つを通る ${JSON.stringify(fine.used)}`);
  assert.equal(r.n, xs.length);
  assert.equal(r.convs, new Set(xs.map((s) => s.conv)).size);
});
t("駅ごとの数を足すと全体の数（番・分けずに・strict・段を選んだ当たり）", () => {
  const r = shapeCompareOf(randomSamples(), [L], { seeds: [0, 1, 2] });
  const nodes = Object.values(r.byNode);
  assert.equal(nodes.reduce((a, x) => a + x.n, 0), r.n);
  for (const l of r.levels) {
    assert.equal(nodes.reduce((a, x) => a + x.whole[l], 0), r.whole[l]);
    close(nodes.reduce((a, x) => a + x.strict[l], 0), r.strict[l], `strict ${l}`);
  }
  assert.equal(nodes.reduce((a, x) => a + x.pick.whole, 0), r.pick.whole);
  close(nodes.reduce((a, x) => a + x.pick.split, 0), r.pick.split, "分けて選んだ当たり");
  close(nodes.reduce((a, x) => a + x.pick.strict, 0), r.pick.strict, "strict で選んだ当たり");
  assert.ok(nodes.some((x) => x.pick.whole !== x.pick.split), "駅ごとに膨らみが見える（全部で選ぶと分けての差）");
  assert.equal(nodes.reduce((a, x) => a + x.one.whole, 0), r.one.whole);
  close(nodes.reduce((a, x) => a + x.one.split, 0), r.one.split, "1つの段を分けて選んだ当たり");
  close(nodes.reduce((a, x) => a + x.one.strict, 0), r.one.strict, "1つの段を strict で選んだ当たり");
});

console.log("■ 段を選ぶ組と測る組を会話で分ける");
t("手で数えた例: 分けずに 18/24・全部で選ぶと 24（膨らむ）・分けて 18・strict 6", () => {
  const r = shapeCompareOf(caseA(), [L]);
  assert.deepEqual(r.levels, [ST, L]);
  assert.deepEqual(r.whole, { [ST]: 18, [L]: 24 });
  assert.deepEqual(r.strict, { [ST]: 6, [L]: 6 });
  assert.deepEqual(r.pick, { whole: 24, split: 18, strict: 6 });
  assert.deepEqual(r.pickRange, { split: [18, 18], strict: [6, 6] });
  assert.deepEqual(r.chosen.whole, { n1: L });
  assert.deepEqual(r.chosen.split, [[{ n1: L }, { n1: ST }]], "組0 で選ぶと L・組1 で選ぶと同じ数で 駅だけ");
  assert.deepEqual(r.folds, [[12, 12]]);
  assert.deepEqual(r.byNode, { n1: { n: 24, whole: { [ST]: 18, [L]: 24 }, strict: { [ST]: 6, [L]: 6 }, pick: { whole: 24, split: 18, strict: 6 }, one: { whole: 24, split: 18, strict: 6 } } });
  // 駅が1つ＝全部の駅で1つの段も同じ数
  assert.deepEqual(r.one, { whole: 24, split: 18, strict: 6 });
  assert.deepEqual(r.oneRange, { split: [18, 18], strict: [6, 6] });
  assert.deepEqual(r.chosen.one, { whole: L, split: [[L, ST]] });
});
t("seed ごとの選びは、その組の番だけで shapeChooseOf を回した物と同じ（測る組の番を見ない）", () => {
  const xs = randomSamples();
  for (const seed of [1, 4]) {
    const r = shapeCompareOf(xs, [L], { seeds: [seed] });
    const f0 = xs.filter((s) => shapeFoldOf(s.conv, seed) === 0), f1 = xs.filter((s) => shapeFoldOf(s.conv, seed) === 1);
    assert.deepEqual(r.chosen.split, [[shapeChooseOf(f0, [L]), shapeChooseOf(f1, [L])]]);
    assert.deepEqual(r.chosen.one.split, [[shapeChooseOneOf(f0, [L]), shapeChooseOneOf(f1, [L])]]);
    assert.equal(r.chosen.one.whole, shapeChooseOneOf(xs, [L]));
    assert.deepEqual(r.folds, [[f0.length, f1.length]]);
    assert.deepEqual(r.chosen.whole, shapeChooseOf(xs, [L]));
  }
});
t("その会話の答えが漏れる段（会話の名が鍵）は選ばない・分けずにの当たりも駅だけと同じ", () => {
  const xs: ShapeSample[] = [];
  for (let c = 0; c < 6; c++) for (let j = 0; j < 6; j++) xs.push({ conv: `k${c}`, node: "n1", y: (c % 2 ? j < 5 : j >= 5) ? "X" : "Y", keys: { [L]: `own:k${c}` } });
  assert.deepEqual(shapeChooseOf(xs, [L]), { n1: ST });
  assert.equal(shapeChooseOneOf(xs, [L]), ST, "1つの段でも選ばない");
  const r = shapeCompareOf(xs, [L]);
  assert.equal(r.whole[L], r.whole[ST]);
  assert.equal(r.whole[ST], 6);
});
t("番の少ない駅（MAP_THIN_N＝5 番未満）は選ばずに駅だけ・5番ちょうどから選ぶ・同じ数は駅だけ", () => {
  assert.equal(MAP_THIN_N, 5, "統括役の線（MAP_THIN_N と同じ5番）");
  const thin = (n2: number): ShapeSample[] => {
    const xs: ShapeSample[] = [];
    for (let i = 0; i < n2; i++) xs.push({ conv: `t2-${i}`, node: "n2", y: "Z", keys: { [B]: "br:x" } });
    for (let i = 0; i < 10; i++) xs.push({ conv: `t3-${i}`, node: "n3", y: "Z", keys: { [B]: "br:x" } });
    for (let i = 0; i < 20; i++) xs.push({ conv: `t4-${i}`, node: "n4", y: "W" });
    return xs;
  };
  assert.deepEqual(shapeChooseOf(thin(4), [B]), { n2: ST, n3: ST, n4: ST }, "n2 は4番＝選ばない（駅をまたぐ鍵なら当たっても）");
  assert.deepEqual(shapeChooseOf(thin(5), [B]), { n2: B, n3: ST, n4: ST }, "n2 は5番＝選べる・n3 は同じ数＝駅だけ・n4 は鍵なし＝駅だけ");
  assert.equal(shapeChooseOneOf(thin(4), [B]), ST, "1つの段: 当たりが増えるのが4番の n2 だけ＝選ばない");
  assert.equal(shapeChooseOneOf(thin(5), [B]), B, "1つの段: n2 が5番ちょうど＝数に入る");
  // 駅の線の境目（その会話を除いて5番ちょうど＝駅の答え）と、番の少ない駅は全体の一番多い答え（どちらも nextHitOf と同じ）
  const edge: ShapeSample[] = [...Array.from({ length: 10 }, (_, i) => ({ conv: `e1-${i}`, node: "n1", y: "X" })), ...Array.from({ length: 6 }, (_, i) => ({ conv: `e5-${i}`, node: "n5", y: "W" }))];
  assert.equal(shapeCompareOf(edge, []).whole[ST], 16, "n5 は除いて5番＝駅の答え W で当たる");
  assert.equal(nextHitOf(edge.map((s) => ({ ...s, fine: null })), 1).fine, 16);
  const few: ShapeSample[] = [...Array.from({ length: 10 }, (_, i) => ({ conv: `f1-${i}`, node: "n1", y: "X" })), { conv: "f2-0", node: "n2", y: "X" }, { conv: "f2-1", node: "n2", y: "X" }];
  assert.equal(shapeCompareOf(few, []).whole[ST], 12, "n2 は2番＝全体の X で当たる");
  assert.equal(nextHitOf(few.map((s) => ({ ...s, fine: null })), 1).fine, 12);
  // 駅だけを先に置く（呼ぶ側が後ろに書いても・重ねても）
  const r = shapeCompareOf(thin(5), [B, ST, B]);
  assert.deepEqual(r.levels, [ST, B]);
  assert.deepEqual(r.chosen.whole, { n2: B, n3: ST, n4: ST });
});

console.log("■ 全部の駅で1つの段（選ぶのは1回だけ）");
/** n1: 段 L で答えが分かれる（駅だけは同じ数＝その会話を除くと外れる）／n3: L の鍵が答えを混ぜる（L で悪くなる）／
 *  n5: L と駅だけが同じ数／n4: 4番だけ・駅をまたぐ鍵なら当たる。手で数えた答え: 駅ごとに選ぶ 36（n1 だけ L）・1つの段 L 30・分けずに 駅だけ 24・L 34 */
const oneCase = (): ShapeSample[] => {
  const xs: ShapeSample[] = [];
  for (let i = 0; i < 12; i++) xs.push({ conv: `o1-${i}`, node: "n1", y: i % 2 ? "Y" : "X", keys: { [L]: i % 2 ? "n1:b" : "n1:a" } });
  for (let i = 0; i < 12; i++) xs.push({ conv: `o3-${i}`, node: "n3", y: i % 2 ? "Y" : "X", keys: { [L]: "n3:w" } });
  for (let i = 0; i < 8; i++) xs.push({ conv: `o3k-${i}`, node: "n3", y: "X", keys: { [L]: null } });
  for (let i = 0; i < 10; i++) xs.push({ conv: `o5-${i}`, node: "n5", y: "Z", keys: { [L]: "sh:z" } });
  for (let i = 0; i < 4; i++) xs.push({ conv: `o4-${i}`, node: "n4", y: "Z", keys: { [L]: "sh:z" } });
  return xs;
};
t("駅ごとに選ぶと1つの段は別の数（悪くなる駅にも同じ段を使う）・番の少ない駅は1つの段でも駅だけ", () => {
  const xs = oneCase();
  assert.deepEqual(shapeChooseOf(xs, [L]), { n1: L, n3: ST, n4: ST, n5: ST });
  assert.equal(shapeChooseOneOf(xs, [L]), L);
  const r = shapeCompareOf(xs, [L], { seeds: [0, 1, 2] });
  assert.deepEqual(r.whole, { [ST]: 24, [L]: 34 }, "分けずには段を決めて（4番の n4 も L で当たる）");
  assert.equal(r.pick.whole, 36);
  assert.equal(r.one.whole, 30, "n4 は4番＝1つの段でも駅だけ（L なら当たっても使わない）");
  assert.equal(r.byNode.n4.one.whole, 0);
  assert.equal(r.byNode.n4.one.split, 0, "分けて測っても n4 は選ぶ組で4番未満＝駅だけ");
  assert.equal(r.byNode.n4.pick.split, 0);
  assert.equal(r.byNode.n3.one.whole, 8, "n3 は L で悪くなる（駅だけなら 14）");
  assert.equal(r.byNode.n3.pick.whole, 14);
  assert.ok(r.oneRange.split[0] <= r.one.split + 1e-9 && r.one.split <= r.oneRange.split[1] + 1e-9);
});
t("1つの段: 同じ数は駅だけ・番の少ない駅だけの番では駅だけ・空は駅だけ", () => {
  const tie: ShapeSample[] = [];
  for (let i = 0; i < 10; i++) tie.push({ conv: `q-${i}`, node: "n1", y: "X", keys: { [L]: "n1:a" } });
  assert.equal(shapeChooseOneOf(tie, [L]), ST);
  const few: ShapeSample[] = [];
  for (let i = 0; i < 4; i++) few.push({ conv: `p-${i}`, node: "n4", y: "Z", keys: { [L]: "sh:z" } });
  for (let i = 0; i < 10; i++) few.push({ conv: `p5-${i}`, node: "n5", y: "Z", keys: { [L]: "sh:z" } });
  for (let i = 0; i < 20; i++) few.push({ conv: `pw-${i}`, node: "n6", y: "W" });
  assert.equal(shapeChooseOneOf(few, [L]), ST, "当たりが増えるのは4番の n4 だけ＝選ばない");
  assert.equal(shapeChooseOneOf([], [L]), ST);
});

t("分けて測る時の「番の少ない駅」は選ぶ組の番で数える（全部の番で6番でも、選ぶ組で3番なら駅だけ）", () => {
  const [a0, a1] = poolOf(0, 12, "d1-"), [z0, z1] = poolOf(0, 6, "d5-"), [s0, s1] = poolOf(0, 3, "d7-");
  const xs: ShapeSample[] = [];
  for (const g of [a0, a1]) g.forEach((c, i) => xs.push({ conv: c, node: "n1", y: i % 2 ? "Y" : "X", keys: { [L]: i % 2 ? "n1:b" : "n1:a" } }));
  for (const c of [...z0, ...z1]) xs.push({ conv: c, node: "n5", y: "Z", keys: { [L]: "sh:z" } });
  [...s0, ...s1].forEach((c, i) => xs.push(i % 2 ? { conv: c, node: "n7", y: "V", keys: { [L]: null } } : { conv: c, node: "n7", y: "Z", keys: { [L]: "sh:z" } }));
  const r = shapeCompareOf(xs, [L]);
  assert.deepEqual(r.chosen.one.split, [[L, L]], "前提: どちらの組で選んでも L");
  assert.ok(r.byNode.n7.whole[L] > r.byNode.n7.whole[ST], "前提: n7 は L なら当たる");
  assert.equal(r.byNode.n7.one.split, 0, "n7 は選ぶ組で3番＝駅だけ");
  assert.equal(r.byNode.n7.pick.split, 0);
  assert.equal(r.byNode.n7.one.whole, r.byNode.n7.whole[L], "全部の番では6番＝1つの段 L を使う");
});

console.log("■ seed（組の分け方を変えて平均）");
t("seed ごとの平均・小さい方と大きい方の間・1つずつ回した物の平均と同じ・重ねた seed は1つ・空は [0]", () => {
  const xs = randomSamples();
  const r = shapeCompareOf(xs, [L], { seeds: [0, 1, 2] });
  assert.deepEqual(r.seeds, [0, 1, 2]);
  assert.equal(r.folds.length, 3);
  assert.equal(r.chosen.split.length, 3);
  const one = [0, 1, 2].map((s) => shapeCompareOf(xs, [L], { seeds: [s] }));
  close(r.pick.split, one.reduce((a, x) => a + x.pick.split, 0) / 3, "split の平均");
  close(r.pick.strict, one.reduce((a, x) => a + x.pick.strict, 0) / 3, "strict の平均");
  for (const l of r.levels) close(r.strict[l], one.reduce((a, x) => a + x.strict[l], 0) / 3, `strict ${l} の平均`);
  assert.deepEqual(r.whole, one[0].whole, "分けずには seed で変わらない");
  assert.equal(r.pick.whole, one[0].pick.whole);
  assert.ok(r.pickRange.split[0] <= r.pick.split + 1e-9 && r.pick.split <= r.pickRange.split[1] + 1e-9);
  assert.ok(r.pickRange.strict[0] <= r.pick.strict + 1e-9 && r.pick.strict <= r.pickRange.strict[1] + 1e-9);
  assert.deepEqual(r.pickRange.split, [Math.min(...one.map((x) => x.pick.split)), Math.max(...one.map((x) => x.pick.split))]);
  assert.deepEqual(shapeCompareOf(xs, [L], { seeds: [1, 1] }).seeds, [1]);
  assert.deepEqual(shapeCompareOf(xs, [L], { seeds: [] }).seeds, [0]);
  assert.deepEqual(shapeCompareOf(xs, [L], { seeds: [] }), shapeCompareOf(xs, [L]));
});
t("番の並びを変えても同じ答え（組は会話で決まる）", () => {
  const xs = randomSamples();
  assert.deepEqual(shapeCompareOf(shuffle(xs, 3), [L], { seeds: [0, 1, 2] }), shapeCompareOf(xs, [L], { seeds: [0, 1, 2] }));
  assert.deepEqual(shapeCompareOf(shuffle(caseA(), 9), [L]), shapeCompareOf(caseA(), [L]));
});

console.log("■ 悪い入力");
t("空の番: 全部 0・選びは空・組は [0,0]・小さい方と大きい方も 0", () => {
  const r = shapeCompareOf([], [L]);
  assert.deepEqual(r, {
    n: 0, convs: 0, levels: [ST, L], seeds: [0], whole: { [ST]: 0, [L]: 0 }, strict: { [ST]: 0, [L]: 0 },
    pick: { whole: 0, split: 0, strict: 0 }, pickRange: { split: [0, 0], strict: [0, 0] },
    one: { whole: 0, split: 0, strict: 0 }, oneRange: { split: [0, 0], strict: [0, 0] },
    chosen: { whole: {}, split: [[{}, {}]], one: { whole: ST, split: [[ST, ST]] } }, folds: [[0, 0]], byNode: {},
  });
  assert.deepEqual(shapeChooseOf([], [L]), {});
});
t("会話・駅・答えが空の番と null は数えない（足しても答えが同じ）", () => {
  const bad = [{ conv: "", node: "n1", y: "X" }, { conv: "c", node: "", y: "X" }, { conv: "c", node: "n1", y: "" }, null, { conv: "c", node: "n1" }] as unknown as ShapeSample[];
  assert.deepEqual(shapeCompareOf([...caseA(), ...bad], [L]), shapeCompareOf(caseA(), [L]));
  assert.deepEqual(shapeChooseOf([...caseA(), ...bad], [L]), shapeChooseOf(caseA(), [L]));
});
t("鍵が null・空・字でない・受け継いだ物は、その段では駅に戻す（2つの駅の答えを1つの鍵に混ぜない）", () => {
  const mk = (keys: (i: number) => ShapeSample["keys"]): ShapeSample[] => {
    const xs: ShapeSample[] = [];
    for (let i = 0; i < 10; i++) xs.push({ conv: `b1-${i}`, node: "n1", y: "X", keys: keys(i) });
    for (let i = 0; i < 10; i++) xs.push({ conv: `b2-${i}`, node: "n2", y: "Y", keys: keys(i) });
    return xs;
  };
  const inherited = Object.create({ [L]: "受け継いだ鍵" }) as Record<string, string>;
  for (const [name, keys] of [
    ["null", () => ({ [L]: null })], ["空", () => ({ [L]: "" })], ["数", () => ({ [L]: 5 as unknown as string })],
    ["受け継いだ", () => inherited], ["無い", () => undefined], ["別の段の鍵だけ", () => ({ other: "o" })],
  ] as Array<[string, (i: number) => ShapeSample["keys"]]>) {
    const r = shapeCompareOf(mk(keys), [L]);
    assert.equal(r.whole[ST], 20, name);
    assert.equal(r.whole[L], 20, `${name}: 駅に戻す（混ぜると 0）`);
    assert.deepEqual(r.chosen.whole, { n1: ST, n2: ST }, name);
  }
  // 比べ: 同じ鍵（字）を2つの駅に付けると混ざって当たらない＝上の 20 は戻した証し
  assert.equal(shapeCompareOf(mk(() => ({ [L]: "同じ鍵" })), [L]).whole[L], 0);
});

// ─── 朝の1つの段の数（#1966 ④・統括役 12/28 5時台「下がる駅は外さない。代わりに毎朝の数に駅ごとの差（1つの段−駅だけ）を並べて見張る。strict も朝の数に並べる」）─────
console.log("■ 朝の1つの段の数（#1966 ④）");
const pc1 = (a: number, n: number) => Math.round(((100 * a) / n) * 10) / 10;
t("読む段の決め（⓪-2）: 1手先＝駅×場面・2手先＝駅だけ／使う線＝上がり分>0 かつ 膨らみ≤上がり分（境目・数でない物は使わない）", () => {
  assert.equal(SHAPE_SCENE, "駅×場面");
  assert.deepEqual(SHAPE_READ_LEVEL, { 1: SHAPE_SCENE, 2: SHAPE_STATION });
  assert.equal(shapeUseLineOf(1, 1), true, "膨らみ＝上がり分ちょうどは通る");
  assert.equal(shapeUseLineOf(1, 1.01), false);
  assert.equal(shapeUseLineOf(0, 0), false, "上がり分 0 は通らない");
  assert.equal(shapeUseLineOf(0.1, -2), true, "膨らみが負（分けての方が良い）は通る");
  assert.equal(shapeUseLineOf(-1, -5), false);
  for (const [g, i] of [[NaN, 0], [1, NaN], [Infinity, 0], [1, -Infinity]]) assert.equal(shapeUseLineOf(g, i), false, `${g}/${i}`);
  assert.deepEqual([...SHAPE_DAILY_SEEDS], [0, 1, 2, 3, 4], "⓪-2 の比べと同じ seed 5つ");
});
t("駅×場面 の鍵: 場面の other・空・字でない物・駅が空は null（記録の場面 turnSceneOf と同じく other は場面なし）", () => {
  assert.equal(shapeSceneKeyOf("proposing", "ack"), "proposing:ack");
  assert.equal(shapeSceneKeyOf(" proposing ", " ack "), "proposing:ack");
  for (const s of ["other", " other ", "", "  ", null, undefined]) assert.equal(shapeSceneKeyOf("proposing", s), null, String(s));
  assert.equal(shapeSceneKeyOf("", "ack"), null); assert.equal(shapeSceneKeyOf(null, "ack"), null);
  assert.equal(shapeSceneKeyOf("proposing", 3 as unknown as string), null);
  const ot = resolveReplyScene({ customerText: "電話します" }).scene;
  assert.equal(ot, "other");
  assert.equal(turnSceneOf("電話します"), null, "記録の場面も other は場面なし");
  assert.equal(shapeSceneKeyOf("n1", ot), null);
  const ok = resolveReplyScene({ customerText: "ありがとうございます" }).scene;
  assert.equal(shapeSceneKeyOf("n1", ok), turnSceneOf("ありがとうございます") ? `n1:${turnSceneOf("ありがとうございます")}` : null, "場面がある文は記録の場面と同じ鍵");
});
t("朝の数は shapeCompareOf を [駅だけ, 段] で回した物と同じ（全体・strict・選んだ回数・駅ごと・番の多い順）", () => {
  const xs = randomSamples();
  const d = shapeDailyOf(xs, L)!;
  const r = shapeCompareOf(xs, [L], { seeds: SHAPE_DAILY_SEEDS });
  assert.deepEqual([d.level, d.n, d.convs, d.seeds, d.folds], [L, r.n, r.convs, 5, 10]);
  assert.equal(d.station, pc1(r.whole[ST], r.n));
  assert.deepEqual(d.one, { whole: pc1(r.one.whole, r.n), split: pc1(r.one.split, r.n), strict: pc1(r.one.strict, r.n) });
  assert.deepEqual(d.strict, { station: pc1(r.strict[ST], r.n), level: pc1(r.strict[L], r.n) });
  assert.equal(d.gain, Math.round(((100 * (r.one.split - r.whole[ST])) / r.n) * 10) / 10);
  assert.equal(d.inflation, Math.round(((100 * (r.one.whole - r.one.split)) / r.n) * 10) / 10);
  assert.equal(d.useLine, shapeUseLineOf((100 * (r.one.split - r.whole[ST])) / r.n, (100 * (r.one.whole - r.one.split)) / r.n));
  assert.equal(d.picked, r.chosen.one.split.flat().filter((l) => l === L).length);
  assert.ok(d.picked >= 0 && d.picked <= d.folds);
  const order = Object.entries(r.byNode).sort((a, b) => b[1].n - a[1].n || (a[0] < b[0] ? -1 : 1)).map(([k]) => k);
  assert.deepEqual(Object.keys(d.byNode), order, "駅は番の多い順・同じ数は名の順");
  for (const [nd, x] of Object.entries(r.byNode)) {
    const y = d.byNode[nd];
    assert.deepEqual(y, { n: x.n, station: pc1(x.whole[ST], x.n), one: pc1(x.one.split, x.n), diff: Math.round(((100 * (x.one.split - x.whole[ST])) / x.n) * 10) / 10,
      strict: { station: pc1(x.strict[ST], x.n), one: pc1(x.one.strict, x.n), diff: Math.round(((100 * (x.one.strict - x.strict[ST])) / x.n) * 10) / 10 } }, nd);
  }
  assert.equal(Object.values(d.byNode).reduce((a, x) => a + x.n, 0), d.n, "駅ごとの番を足すと全体");
  assert.deepEqual(d.down, Object.entries(r.byNode).filter(([, x]) => x.one.split - x.whole[ST] < -1e-9).sort((a, b) => (a[1].one.split - a[1].whole[ST]) / a[1].n - (b[1].one.split - b[1].whole[ST]) / b[1].n || (a[0] < b[0] ? -1 : 1)).map(([k]) => k));
});
t("手で数えた例（caseA・seed 0）: 全部で選ぶと 100%・分けて 75%＝駅だけと同じ＝上がり分 0・膨らみ 25 で使う線を通らない・組の選びは 1/2", () => {
  const d = shapeDailyOf(caseA(), L, { seeds: [0] })!;
  assert.deepEqual([d.n, d.seeds, d.folds, d.picked], [24, 1, 2, 1]);
  assert.deepEqual([d.station, d.one.whole, d.one.split, d.one.strict], [75, 100, 75, 25]);
  assert.deepEqual(d.strict, { station: 25, level: 25 });
  assert.deepEqual([d.gain, d.inflation, d.useLine], [0, 25, false]);
  assert.deepEqual(d.byNode, { n1: { n: 24, station: 75, one: 75, diff: 0, strict: { station: 25, one: 25, diff: 0 } } });
  assert.deepEqual(d.down, []);
});
/** 下がる駅の例（seed 0・組ごとに同じ形）: n1 は鍵 a→X・b→Y（段で全部当たる）／n2 は鍵 q が X と Y 半々（その会話を除くと答えがひっくり返る）＋鍵なし Y。
 *  手で数えた答え: 全体 48番・駅だけ 18（37.5%）・1つの段 分けて 36（75%）・全部で 36・strict 駅だけ 30（62.5%）・段 42（87.5%）／
 *  n1 は 0→24（差 +100・strict 12→24 の +50）・n2 は 18→12（差 −25・strict 18→18 の 0）＝下がる駅は n2 だけ */
const downCase = (): ShapeSample[] => {
  const xs: ShapeSample[] = [];
  const [a0, a1] = poolOf(0, 12, "d1-"), [b0, b1] = poolOf(0, 12, "d2-");
  for (const f of [a0, a1]) f.forEach((c, i) => xs.push({ conv: c, node: "n1", y: i < 6 ? "X" : "Y", keys: { [L]: i < 6 ? "n1:a" : "n1:b" } }));
  for (const f of [b0, b1]) f.forEach((c, i) => xs.push({ conv: c, node: "n2", y: i < 3 ? "X" : "Y", keys: { [L]: i < 6 ? "n2:q" : null } }));
  return xs;
};
t("手で数えた例（下がる駅）: 1つの段は全部の駅で使い、差が負の駅は外さずに down に並べる・使う線は全体で決める", () => {
  const d = shapeDailyOf(downCase(), L, { seeds: [0] })!;
  assert.deepEqual([d.n, d.picked, d.folds], [48, 2, 2]);
  assert.deepEqual([d.station, d.one.whole, d.one.split, d.one.strict], [37.5, 75, 75, 87.5]);
  assert.deepEqual(d.strict, { station: 62.5, level: 87.5 });
  assert.deepEqual([d.gain, d.inflation, d.useLine], [37.5, 0, true]);
  assert.deepEqual(d.byNode.n1, { n: 24, station: 0, one: 100, diff: 100, strict: { station: 50, one: 100, diff: 50 } });
  assert.deepEqual(d.byNode.n2, { n: 24, station: 75, one: 50, diff: -25, strict: { station: 75, one: 75, diff: 0 } });
  assert.deepEqual(Object.keys(d.byNode), ["n1", "n2"], "同じ番の数は名の順");
  assert.deepEqual(d.down, ["n2"], "下がる駅は外さない（数えた番にも全体の当たりにも残る）");
  const line = shapeDailyLineOf(d, 1);
  assert.match(line, /1手先・読むのは 駅×場面・48番）: 駅×場面 分けて 75%・駅だけ 37\.5%（上がり分 \+37\.5・膨らみ 0・使う線 通る・組 2\/2 で 駅×場面）・strict 87\.5% 対 62\.5%・下がる駅 n2 -25（strict 0）（外さない・赤にしない）$/);
  assert.ok(!/d1-|d2-/.test(line), "会話の名を写さない");
  assert.match(shapeDailyLineOf(shapeDailyOf(caseA(), L, { seeds: [0] })!, 2), /2手先・読むのは 駅だけ・24番）.*使う線 通らない.*下がる駅 なし/);
});
t("朝の1行の出どころ（#1966 ③）: src を渡すと頭だけ変わる（記録の番）・渡さない時は今の1行のまま", () => {
  const d = shapeDailyOf(downCase(), L, { seeds: [0] })!;
  const a = shapeDailyLineOf(d, 1), b = shapeDailyLineOf(d, 1, { src: "記録" }), c = shapeDailyLineOf(d, 1, {}), e = shapeDailyLineOf(d, 1, { src: "" });
  assert.equal(c, a, "空の o は今の1行");
  assert.equal(e, a, "空の src も今の1行");
  assert.ok(a.startsWith("地図の先読みの1つの段（#1966 ④・1手先・読むのは 駅×場面・48番）: "), a);
  assert.ok(b.startsWith("地図の先読みの1つの段（#1966 ③・記録の番・1手先・読むのは 駅×場面・48番）: "), b);
  assert.equal(b.slice(b.indexOf("・1手先・")), a.slice(a.indexOf("・1手先・")), "数の所は同じ");
  assert.ok(shapeDailyLineOf(d, 2, { src: "記録" }).includes("記録の番・2手先・読むのは 駅だけ・"));
});
t("番の場面（#1966 ③）: shapeSceneOf は鍵と同じ線（other・空・字でない物は null・前後の空白は除く）＝札を束ねた場面との比べも同じ物を使う", () => {
  for (const s of ["other", " other ", "", "  ", null, undefined, 3, {}]) assert.equal(shapeSceneOf(s), null, String(s));
  assert.equal(shapeSceneOf(" ack "), "ack");
  assert.equal(shapeSceneOf("cost"), "cost");
  for (const s of ["ack", " cost ", "other", "", null, undefined]) assert.equal(shapeSceneKeyOf("n1", s), shapeSceneOf(s) ? `n1:${shapeSceneOf(s)}` : null, String(s));
});
t("下がる駅の並び: 差の小さい順・同じ差は名の順（差が負でない駅は入れない）", () => {
  const xs = downCase();
  const twin = xs.filter((s) => s.node === "n2").map((s) => ({ ...s, conv: `t${s.conv}`, node: "n0", keys: { [L]: s.keys?.[L] ? "n0:q" : null } }));
  const d = shapeDailyOf([...xs, ...twin], L, { seeds: [0] })!;
  assert.equal(d.byNode.n0.diff, d.byNode.n2.diff);
  assert.deepEqual(d.down, ["n0", "n2"]);
  // 差の順と名の順が逆の例: na（鍵 q が X と Y 半々＋鍵なし Y 18・差 −12.5）と nb（n2 と同じ形・差 −25）→ 差の小さい nb が先
  const xs2: ShapeSample[] = xs.filter((s) => s.node === "n1");
  const [p0, p1] = poolOf(0, 24, "na-"), [q0, q1] = poolOf(0, 12, "nb-");
  for (const f of [p0, p1]) f.forEach((c, i) => xs2.push({ conv: c, node: "na", y: i < 3 ? "X" : "Y", keys: { [L]: i < 6 ? "na:q" : null } }));
  for (const f of [q0, q1]) f.forEach((c, i) => xs2.push({ conv: c, node: "nb", y: i < 3 ? "X" : "Y", keys: { [L]: i < 6 ? "nb:q" : null } }));
  const d2 = shapeDailyOf(xs2, L, { seeds: [0] })!;
  assert.deepEqual([d2.byNode.na.diff, d2.byNode.nb.diff, d2.picked], [-12.5, -25, 2]);
  assert.deepEqual(d2.down, ["nb", "na"], "差の小さい順（名の順でない）");
});
t("番の少ない駅（MAP_THIN_N 未満）は1つの段でも駅だけ＝差 0・下がる駅に入らない（seed 5つの平均でも 0）", () => {
  const thin: ShapeSample[] = [["t1", "X", "n9:z"], ["t2", "Y", "n9:z"], ["t3", "X", "n9:w"], ["t4", "Y", "n9:w"]].map(([c, y, k]) => ({ conv: c, node: "n9", y, keys: { [L]: k } }));
  const d = shapeDailyOf([...downCase(), ...thin], L)!;
  assert.ok(d.byNode.n9.n < MAP_THIN_N);
  assert.deepEqual([d.byNode.n9.diff, d.byNode.n9.one], [0, d.byNode.n9.station]);
  assert.ok(!d.down.includes("n9"));
});
t("悪い入力: 番が無い・段が空・段が駅だけは null（行に書かない）／seed が空は既定の5つ／鍵の無い番は駅に戻り差 0・上がり分 0 で使う線を通らない", () => {
  assert.equal(shapeDailyOf([], L), null);
  assert.equal(shapeDailyOf([{ conv: "", node: "n1", y: "X" }], L), null, "数えない番だけ＝null");
  assert.equal(shapeDailyOf(randomSamples(), ""), null);
  assert.equal(shapeDailyOf(randomSamples(), ST), null, "駅だけ と 駅だけ は比べない");
  assert.deepEqual(shapeDailyOf(randomSamples(), L, { seeds: [] }), shapeDailyOf(randomSamples(), L), "seed が空は既定");
  const bare = randomSamples().map((s) => ({ conv: s.conv, node: s.node, y: s.y }));
  const d = shapeDailyOf(bare, L)!;
  assert.deepEqual([d.gain, d.inflation, d.useLine, d.picked, d.down], [0, 0, false, 0, []]);
  assert.ok(Object.values(d.byNode).every((x) => x.diff === 0 && x.strict.diff === 0 && x.one === x.station));
  assert.equal(d.one.split, d.station);
});
t("部品は map-dist の1つ（map-check も map-shape-compare もそこから読む・map-shape-compare は map-check を読まない＝輪が無い・数えの中身を2つ書かない）", () => {
  const rd = (f: string) => readFileSync(join(__dirname, "..", f), "utf8").replace(/\r\n/g, "\n");
  const sc = rd("map-shape-compare.ts"), mc = rd("map-check.ts"), md = rd("map-dist.ts");
  assert.ok(/from "\.\/map-dist";/.test(sc) && !/from "\.\/map-check"/.test(sc), "map-shape-compare は map-check を読まない");
  assert.ok(/import \{ MAP_THIN_N, mapDistAdd, mapDistTop, type MapDist \} from "\.\/map-dist";/.test(mc));
  assert.ok(/from "\.\/map-shape-compare";/.test(mc), "朝の数（map-check）が1つの段を数える");
  assert.ok(!/^import /m.test(md), "map-dist は何も読まない");
  for (const src of [sc, mc]) assert.ok(!/minusOne \? 1 : 0/.test(src) && !/d\.set\(y, \(d\.get\(y\) \?\? 0\) \+ 1\)/.test(src), "数えの中身は map-dist だけ");
  assert.equal(DIST_THIN_N, MAP_THIN_N, "細い線は同じ1つ");
  assert.deepEqual(mapDistTop(new Map([["Y", 2], ["X", 2]])), { top: "X", n: 4 }, "同じ数は名の順");
  assert.deepEqual(mapDistTop(new Map([["X", 3], ["Y", 3]]), null, "X"), { top: "Y", n: 5 }, "その番（X）を1つ引く");
  assert.deepEqual(mapDistTop(new Map([["X", 3], ["Y", 3]]), new Map([["Y", 3]])), { top: "X", n: 3 }, "その会話の分を引く（0 になった答えは数えない）");
  assert.deepEqual(mapDistTop(new Map([["X", 1]]), new Map([["X", 2]])), { top: null, n: 0 }, "引いて負は数えない");
  assert.deepEqual(mapDistTop(undefined), { top: null, n: 0 });
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
