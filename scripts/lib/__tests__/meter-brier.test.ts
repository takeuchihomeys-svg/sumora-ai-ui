// scripts/lib/__tests__/meter-brier.test.ts — メーターを足すと後の会話の結末をよく当てられるか（台帳 #878・作り物の数だけ・LLM 0・DB 0）
//   実行: npx tsx scripts/lib/__tests__/meter-brier.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { aucOf, convSplitOf, featureKeysOf, fitLogit, meterBrierOf, predictLogit, scoreAucOf, type BrierSample } from "../meter-brier";
import { seededRandom } from "../rag-map-compare";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}\n    ${(e as Error).message}`); } };

/** 作り物の番: 会話 c ごとに n 番・時刻は会話の番号の順。札 A は y を強く当てる（効く）・札 N は雑音・駅は全部同じ */
function makeSamples(o: { convs: number; per: number; strong: boolean; seed: number }): BrierSample[] {
  const rnd = seededRandom(o.seed), xs: BrierSample[] = [];
  for (let c = 0; c < o.convs; c++) {
    for (let k = 0; k < o.per; k++) {
      const a = rnd() < 0.5 ? "有り" : "無し", noise = rnd() < 0.5 ? "x" : "z";
      const p = o.strong ? (a === "有り" ? 0.8 : 0.2) : 0.4;
      xs.push({ conv: `会話${String(c).padStart(3, "0")}`, at: c * 1000 + k, node: "proposing", facts: { "②効く札": a, "④雑音": noise }, y: rnd() < p });
    }
  }
  return xs;
}

t("会話で前と後に分ける: 同じ会話は片方だけ・新しい会話が後・前は番の半分ほど", () => {
  const xs = makeSamples({ convs: 40, per: 5, strong: false, seed: 1 });
  const late = convSplitOf(xs);
  for (const c of new Set(xs.map((s) => s.conv))) {
    const sides = new Set(xs.filter((s) => s.conv === c).map((s) => late.has(s.conv)));
    assert.equal(sides.size, 1, `${c} が両方に入った`);
  }
  assert.equal(late.has("会話000"), false, "一番古い会話は前");
  assert.equal(late.has("会話039"), true, "一番新しい会話は後");
  const nLate = xs.filter((s) => late.has(s.conv)).length;
  assert.ok(nLate === 100, `後 ${nLate}番（半分の 100 のはず）`);
  // 番の数が違う会話でも、前に入れるのは番の数で半分まで
  const ys: Array<{ conv: string; at: number }> = [{ conv: "古い", at: 1 }, ...Array.from({ length: 9 }, (_, i) => ({ conv: "古い", at: 2 + i })), { conv: "中", at: 50 }, { conv: "新しい", at: 100 }];
  assert.deepEqual([...convSplitOf(ys)].sort(), ["中", "新しい"].sort(), "古い会話の 10番で半分を超える＝残りは後");
});
t("札の鍵: M1 は駅だけ・M2 は駅＋札・抜く印の札は入らない", () => {
  const s: BrierSample = { conv: "c", at: 0, node: "viewed", facts: { "①申込まで残り": "2〜3駅", "③温度": "高" }, y: true };
  assert.deepEqual(featureKeysOf(s, "M1"), ["駅=viewed"]);
  assert.deepEqual(featureKeysOf(s, "M2"), ["駅=viewed", "①申込まで残り=2〜3駅", "③温度=高"]);
  assert.deepEqual(featureKeysOf(s, "M2", "③"), ["駅=viewed", "①申込まで残り=2〜3駅"]);
});
t("ロジスティック回帰: 効く札は正・逆の札は負・強い罰で 0 に寄る・全部同じ結末でも数が壊れない", () => {
  const xs = [
    ...Array.from({ length: 90 }, (_, i) => ({ f: ["a"], y: i < 81 })), ...Array.from({ length: 90 }, (_, i) => ({ f: ["b"], y: i < 9 })),
  ];
  const m = fitLogit(xs, 1);
  assert.ok((m.w.get("a") ?? 0) > 1 && (m.w.get("b") ?? 0) < -1, `重み a ${m.w.get("a")}・b ${m.w.get("b")}`);
  const pa = predictLogit(m, ["a"]), pb = predictLogit(m, ["b"]);
  assert.ok(Math.abs(pa - 0.9) < 0.03 && Math.abs(pb - 0.1) < 0.03, `当て a ${pa}・b ${pb}`);
  const strong = fitLogit(xs, 1000);
  assert.ok(Math.abs(strong.w.get("a") ?? 0) < Math.abs(m.w.get("a") ?? 0) / 3, "強い罰で小さくなる");
  assert.equal(predictLogit(m, ["前に無い札"]), predictLogit(m, []), "前に無い札は重み 0");
  const same = fitLogit(Array.from({ length: 30 }, () => ({ f: ["a"], y: true })), 3);
  const p = predictLogit(same, ["a"]);
  assert.ok(Number.isFinite(p) && p > 0.9 && p <= 1, `全部 true の当て ${p}`);
});
t("効く札がある時: 駅＋メーター（M2）が駅だけ（M1）より後の会話をよく当てる・その札の組を抜くと悪くなる", () => {
  const xs = makeSamples({ convs: 120, per: 4, strong: true, seed: 7 });
  const R = meterBrierOf(xs, { B: 300 });
  assert.ok(R.inN > 0 && R.outN > 0 && R.inConv + R.outConv === 120, `前 ${R.inConv}・後 ${R.outConv}`);
  assert.ok(R.m2! < R.m1! - 0.05, `M2 ${R.m2}・M1 ${R.m1}`);
  assert.ok(R.diff21.d! < 0 && R.diff21.hi! < 0, `差 ${R.diff21.d}（${R.diff21.lo}〜${R.diff21.hi}）`);
  const d2 = R.drop.find((d) => d.g === "②")!, d4 = R.drop.find((d) => d.g === "④")!;
  assert.ok(d2.worse! > 0.05, `②を抜くと ${d2.worse}`);
  assert.ok(Math.abs(d4.worse!) < 0.02, `④（雑音）を抜いても ${d4.worse}`);
  assert.ok(R.skill2! > 15 && Math.abs(R.skill1!) < 5, `M0 からの良くなり M1 ${R.skill1}%・M2 ${R.skill2}%`);
});
t("札が雑音だけの時: M2 は M1 より良くならない（差は 0.005 より小さい）", () => {
  const xs = makeSamples({ convs: 120, per: 4, strong: false, seed: 11 });
  const R = meterBrierOf(xs, { B: 300 });
  assert.ok(R.diff21.d! >= -0.005, `差 ${R.diff21.d}（${R.diff21.lo}〜${R.diff21.hi}）`);
  assert.ok(Math.abs(R.m2! - R.m1!) < 0.01, `M2 ${R.m2}・M1 ${R.m1}`);
});
t("並びの当たり AUC: 全部当たり 1・逆 0・同じ値は半分・陽性が無い時は null／効く札で M2 の AUC が上がる", () => {
  assert.equal(aucOf([0.1, 0.2, 0.8, 0.9], [false, false, true, true]), 1);
  assert.equal(aucOf([0.9, 0.8, 0.2, 0.1], [false, false, true, true]), 0);
  assert.equal(aucOf([0.5, 0.5, 0.5, 0.5], [false, true, false, true]), 0.5);
  assert.equal(aucOf([0.3, 0.6, 0.6], [false, true, false]), 0.75, "同じ値の組は半分");
  assert.equal(aucOf([0.1, 0.2], [false, false]), null);
  const R = meterBrierOf(makeSamples({ convs: 120, per: 4, strong: true, seed: 7 }), { B: 200 });
  assert.ok(R.auc2! > 0.7 && R.aucDiff21.d! > 0.15 && R.aucDiff21.lo! > 0, `AUC M1 ${R.auc1}・M2 ${R.auc2}（差 ${R.aucDiff21.d}・${R.aucDiff21.lo}〜${R.aucDiff21.hi}）`);
  assert.ok(R.drop.find((d) => d.g === "②")!.aucWorse! > 0.15, "②を抜くと並びが悪くなる");
});
t("学ばない点の AUC: 点の無い番は除く・幅は AUC を含む・同じ種で同じ答え", () => {
  const xs = [
    ...Array.from({ length: 30 }, (_, i) => ({ conv: `会話${i}`, score: i < 20 ? 2 : 0, y: i < 18 })),
    ...Array.from({ length: 30 }, (_, i) => ({ conv: `会話${i + 30}`, score: i < 10 ? 2 : 0, y: i < 3 })),
    { conv: "点なし", score: null, y: true },
  ];
  const a = scoreAucOf(xs, { B: 200 });
  assert.equal(a.n, 60, "点の無い番は除く");
  assert.ok(a.auc! > 0.7 && a.lo! <= a.auc! && a.auc! <= a.hi!, `AUC ${a.auc}（${a.lo}〜${a.hi}）`);
  assert.deepEqual(scoreAucOf(xs, { B: 200 }), a, "同じ種で同じ答え");
  assert.equal(scoreAucOf([{ conv: "c", score: 1, y: true }]).auc, null, "陰性が無い");
});
t("前か後が空の時は数を出さない（null）", () => {
  const R = meterBrierOf([{ conv: "c", at: 0, node: "n", facts: {}, y: true }]);
  assert.equal(R.m2, null); assert.equal(R.diff21.d, null); assert.ok(R.drop.every((d) => d.brier === null));
});
t("埋める台本の --brier は会話で分けて meterBrierOf を呼ぶ（会話の id は出さない）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "fill-turn-backdata.ts"), "utf8").split(/\r?\n/);
  assert.ok(src.some((l) => /built\.push\(\{ key: r\.source_key, conv: r\.conversation_id, cols \}\)/.test(l)), "会話を持たせていない");
  assert.ok(src.some((l) => /const R = meterBrierOf\(xs\)/.test(l)), "meterBrierOf を呼んでいない");
  const from = src.findIndex((l) => /^\s*if \(BRIER\) \{/.test(l)), to = src.findIndex((l) => /if \(!APPLY\)/.test(l));
  assert.ok(from > 0 && to > from, "--brier の区切りが無い");
  const brierBlock = src.slice(from, to);
  assert.ok(src.some((l) => /const APPLY = .*BRIER = flag\("brier"\)/.test(l)), "BRIER の印が無い");
  assert.ok(src.some((l) => /const why4 = BRIER && sendIdx >= 0 \? turnSilentWhyOf\(\{/.test(l)), "④の返事なしの訳を --brier の時だけ作っていない");
  assert.ok(brierBlock.filter((l) => /console\.log/.test(l)).every((l) => !/\.conv\b/.test(l)), "会話の id を出している");
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
