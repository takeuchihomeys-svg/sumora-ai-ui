// scripts/lib/__tests__/map-shape-compare.test.ts — 細かい段の形の比べ（#1966 ⓪-2・LLM 0・DB 0）
//   構造を見る: 分けずに測る数は朝の物差し（nextHitOf）と同じ当て方・段を選ぶ組と測る組は会話で分かれる（測る組の答えで選ばない）・
//   測る時の数えは分けずにと同じ（選び方の膨らみだけを見る）／strict は選ぶ組だけで数える・番の少ない駅は駅だけ（MAP_THIN_N の境目）・
//   同じ数は駅だけ・その会話の答えが漏れる段は選ばない・組の分け方は会話の名と seed だけで決まり seed で本当に変わる・悪い入力は数えない
import assert from "node:assert/strict";
import { nextHitOf, MAP_THIN_N } from "../map-check";
import { shapeChooseOf, shapeChooseOneOf, shapeCompareOf, shapeFoldOf, SHAPE_STATION, type ShapeSample } from "../map-shape-compare";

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

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
