// scripts/lib/__tests__/exam-quality.test.ts — 試験の質の物差し（係の記録の行は 12/08 の晩の実物の形）
import assert from "node:assert/strict";
import { flakyIdsOf, conductorLogFacts, summarizeQuality, repeatedBad, qualityDailyRows, qualityMorningLine, compareAround, type QRun } from "../exam-quality";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log("  OK  " + name); } catch (e) { fail++; console.log("  NG  " + name + "\n      " + (e as Error).message); } };
const run = (o: Partial<QRun> = {}): QRun => ({ label: "lab", usable: true, usd: 0.3, at: "2026-12-08T19:26:53.228Z", ...o });

console.log("■ 揺れる問題");
t("同じ側で3回以上・合否が割れた問題だけ", () => {
  const rows = [
    ...[true, false, true].map((p) => ({ id: "q001", pass: p, ms: 1000 })),
    ...[true, true].map((p) => ({ id: "q002", pass: p, ms: 1000 })), // 2回は数えない
    ...[false, false, false].map((p) => ({ id: "q003", pass: p, ms: 1000 })), // 割れていない
    { id: "q004", pass: null, ms: 1 }, { id: "q004", pass: true, ms: 1 }, { id: "q004", pass: false, ms: 1 }, // 合否の無い行は数えない
  ];
  assert.deepEqual(flakyIdsOf(rows), ["q001"]);
});

console.log("■ 係の記録の行");
t("流すの時刻と直前の入力の比べの行（20分以内）", () => {
  const f = conductorLogFacts([
    "2026-12-08T19:00:00.000Z   同じコミットの on/off の入力の比べ（EXAM_SELECT_INPUT_DIFF=shadow）: 6問のうち外す候補 2問（q045,q123）",
    "2026-12-08T19:16:15.484Z 流す: c-unscored-wish-1209-p2（作業員C・UNSCORED_WISH_LINE・6問・2回）",
    "2026-12-08T19:30:00.000Z 流す: other（作業員D・X・2問・2回）",
    "壊れた行",
  ]);
  assert.equal(f.get("c-unscored-wish-1209-p2")?.startedAt, "2026-12-08T19:16:15.484Z");
  assert.deepEqual(f.get("c-unscored-wish-1209-p2")?.probe, { n: 6, drop: 2 });
  assert.equal(f.get("other")?.probe, null); // 比べの行は1回の流すにだけ付ける
});

console.log("■ 1晩の物差し");
const runs: QRun[] = [
  run({ label: "a", startedAt: "2026-12-08T19:16:26.000Z", rows: [{ id: "q1", pass: true, ms: 40_000 }, { id: "q1", pass: false, ms: 60_000 }, { id: "q1", pass: true, ms: 50_000 }], onRun: true, switch: "SW_A", better: 1, effective: 3, probe: { n: 6, drop: 2 } }),
  run({ label: "b", usable: false, usd: 0.5, onRun: true, switch: "SW_B", better: 0, effective: 1 }),
  run({ label: "c", usable: true, usd: 0.2, onRun: true, switch: "SW_C", better: 0, effective: 4 }),
  run({ label: "d", usable: false, usd: 0.1 }),
];
const q = summarizeQuality("2026-12-08", runs);
t("① 使えた割合・② 使えなかった額（使えなかった回の額だけ）", () => { assert.equal(q.usableRatio, 0.5); assert.equal(q.wastedUsd, 0.6); assert.equal(q.usdAll, 1.1); });
t("③ 1問の秒（中央値）・1回の分（流す→結果）", () => { assert.equal(q.secPerQ, 50); assert.equal(q.minPerRun, 10.5); });
t("④ 入力の比べで外した割合", () => assert.deepEqual(q.probe, { runs: 1, probedQ: 6, droppedQ: 2, ratio: 0.333 }));
t("⑤ 揺れる問題", () => assert.deepEqual(q.flaky, { n: 1, ids: ["q1"] }));
t("⑥ 効きが見えた on の回（使えた on の回のうち better>0）", () => assert.deepEqual(q.effect, { onRuns: 2, visible: 1, ratio: 0.5 }));
t("⑦ 効く問題が2問未満の直し", () => assert.deepEqual(q.fewEff, { n: 1, switches: ["SW_B"] }));
t("悪い物差しと一番悪い物（線からの離れが一番大きい）", () => {
  const keys = q.bad.map((b) => b.key);
  assert.ok(keys.includes("usable") && keys.includes("few_eff") && !keys.includes("effect_visible") && !keys.includes("input_diff"));
  assert.equal(q.worst?.key, q.bad[0].key);
});
t("回が0の晩は何も悪くしない", () => { const z = summarizeQuality("2026-12-07", []); assert.equal(z.bad.length, 0); assert.match(qualityMorningLine(z), /試験の回が無い/); });

console.log("■ 2晩続き・DB の行・朝の1行・前後の比べ");
t("2晩続けて悪い物差しだけ", () => { const prev = summarizeQuality("2026-12-07", [run({ usable: false })]); assert.ok(repeatedBad(prev, q).includes("usable")); assert.deepEqual(repeatedBad(null, q), []); });
t("quality_daily の行は exam:* ・scope all・day は晩の日・値の無い物差しは書かない", () => {
  const rows = qualityDailyRows(q);
  assert.ok(rows.every((r) => r.metric.startsWith("exam:") && r.scope === "all" && r.day === "2026-12-08" && r.n === 4));
  assert.ok(rows.some((r) => r.metric === "exam:usable" && r.value === 0.5));
  const z = qualityDailyRows(summarizeQuality("2026-12-07", [run({ rows: [] })]));
  assert.ok(!z.some((r) => r.metric === "exam:sec_per_q" || r.metric === "exam:min_per_run" || r.metric === "exam:input_diff"));
});
t("朝の1行に一番悪い物差しと直しの候補", () => { const l = qualityMorningLine(q, ["usable"]); assert.match(l, /一番悪い: /); assert.match(l, /→ /); assert.match(l, /2晩続いた: 使えた回の割合/); });
t("直しの入った日の前後の平均", () => {
  const n1 = summarizeQuality("2026-12-06", [run({ usable: false })]), n2 = summarizeQuality("2026-12-08", [run()]);
  const c = compareAround({ [n1.night]: n1, [n2.night]: n2 }, "2026-12-07").find((x) => x.key === "usable")!;
  assert.deepEqual([c.before, c.after, c.nBefore, c.nAfter], [0, 1, 1, 1]);
});

console.log("■ 12/23 の晩を当てる（2026-12-24 W2 #1669 追記: 比べが全部壊れた晩に使えなかった額が $0 と出た）");
t("cmd の2本（rt-main-1223 $2.29・rt-on-1223 $4.499・どちらも使えない）を数えると使えなかった額が線（$1）を越えて赤", () => {
  const n1223 = summarizeQuality("2026-12-23", [run({ label: "b1", usd: 0.4 }), run({ label: "b2", usd: 0.3 }), run({ label: "b3", usd: 0.2 }), run({ label: "rt-main-1223", usable: false, usd: 2.29 }), run({ label: "rt-on-1223", usable: false, usd: 4.499 })]);
  assert.equal(n1223.wastedUsd, 6.789);
  assert.ok(n1223.bad.some((b) => b.key === "wasted_usd"));
  assert.match(qualityMorningLine(n1223), /使えなかった額 \$6\.789/);
  const before = summarizeQuality("2026-12-23", [run({ label: "b1", usd: 0.4 }), run({ label: "b2", usd: 0.3 }), run({ label: "b3", usd: 0.2 })]); // 今までの数え（cmd を飛ばす）
  assert.equal(before.wastedUsd, 0); assert.ok(!before.bad.some((b) => b.key === "wasted_usd"));
});

console.log(`exam-quality: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
