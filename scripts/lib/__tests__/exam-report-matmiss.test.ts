// npx tsx scripts/lib/__tests__/exam-report-matmiss.test.ts — brain-exam の --report／--baseline の材料の欠けの守り（#1698・2026-12-27 作業員W2・DB なし・LLM なし）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mergeMatMiss, REPORT_MAT_MISS_HEAD, REPORT_MAT_MISS_NO_RECORD, reportMatMissGuard, reportMatMissOn, runMatMissOf, type RunMatMiss } from "../exam-report-matmiss";
import { matMissWhyOf } from "../realmiss-compare";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log(`ok ${name}`); };
const run = (has: boolean, ids: string[], gap: string[] = []): RunMatMiss => ({ has, ids: new Set(ids), rowGapIds: new Set(gap) });
// 係（exam-conductor の summarize）と llm-test-children の ⑤ が読む形。守りの行はどれにも当たってはいけない
const CONDUCTOR_RES = [/悪くなった (\d+)/, /良くなった (\d+)/, /合格 前 (\d+) → 今 (\d+)/, /DeepSeek・Jev 等 \d+回 \$([0-9.]+)/, /うち OpenAI \d+回 \$([0-9.]+)/];

t("スイッチ: 既定 on・EXAM_REPORT_MATMISS=off で止まる", () => {
  assert.equal(reportMatMissOn({}), true);
  assert.equal(reportMatMissOn({ EXAM_REPORT_MATMISS: " OFF " }), false);
  assert.equal(reportMatMissOn({ EXAM_REPORT_MATMISS: "on" }), true);
});

t("1つの回: matmiss.json の byProblem だけで決める（? と 0 以下と数でない物は数えない）・行の matGap は参考の数だけ（外す元にしない）", () => {
  const r = runMatMissOf({ byProblem: { q1: 2, q2: 0, "?": 4, q3: -1, q4: "3", q8: "x" } }, [{ id: "q5", matGap: 1 }, { id: "q6", matGap: 0 }, { id: "q7" }, { id: "q1", matGap: 3 }]);
  assert.equal(r.has, true);
  assert.deepEqual([...r.ids].sort(), ["q1", "q4"]);
  assert.deepEqual([...r.rowGapIds].sort(), ["q1", "q5"]);
  // 同時に流した回の行の matGap は隣の問題の欠けも入る（shd1226-off: 行の和 78・ファイル 45）＝行だけ欠けた問題は外さない
  const g = reportMatMissGuard({ now: r, base: run(true, []), nowLabel: "a", baseLabel: "b", compared: ["q1", "q5"] });
  assert.deepEqual([...g.excluded], ["q1"]);
});

t("1つの回: ファイルが無い（古い回）＝has なし・外す物なし（行の matGap は参考の数だけ）", () => {
  const r = runMatMissOf(null, [{ id: "q5", matGap: 2 }]);
  assert.equal(r.has, false);
  assert.equal(r.ids.size, 0);
  assert.deepEqual([...r.rowGapIds], ["q5"]);
});

t("1つの回: 悪い入力（形の違うファイル・行が配列でない・壊れた行）で落ちない", () => {
  for (const f of [[], "x", 3, true, undefined]) assert.equal(runMatMissOf(f, []).has, false, String(f));
  const nb = runMatMissOf({ byProblem: null }, [{ id: "q2", matGap: 1 }]);
  assert.equal(nb.has, true); assert.equal(nb.ids.size, 0); // ファイルはある（欠けの記録あり）・byProblem が空＝欠けなし
  assert.equal(runMatMissOf({ byProblem: ["q1"] }, null).ids.size, 0);
  const bad = runMatMissOf({ byProblem: {} }, [null, 3, "q1", { id: 3, matGap: 1 }, { id: "", matGap: 1 }, { id: "q9", matGap: Number.NaN }, { id: "q10", matGap: "2" }] as unknown[]);
  assert.equal(bad.ids.size, 0); assert.deepEqual([...bad.rowGapIds], ["q10"]);
  assert.equal(runMatMissOf({ byProblem: {} }, "rows" as unknown as unknown[]).ids.size, 0);
});

t("続きの回: 前の分を足す（新しく始めた回は足さない）・数でない・0 以下は捨てる・? は残す（読む所が捨てる）", () => {
  const cur = { skip: 3, keyed: { match_conductor_focus: 2, conductor_turn_vectors: 1 }, byProblem: { q2: 3 } };
  assert.deepEqual(mergeMatMiss(null, cur), { skip: 3, keyed: { match_conductor_focus: 2, conductor_turn_vectors: 1 }, byProblem: { q2: 3 } });
  const m = mergeMatMiss({ skip: 5, keyed: { match_conductor_focus: 4, takeuchi_compose_examples: 1 }, byProblem: { q1: 4, "?": 1, q2: 1 } }, cur);
  assert.deepEqual(m, { skip: 8, keyed: { match_conductor_focus: 6, takeuchi_compose_examples: 1, conductor_turn_vectors: 1 }, byProblem: { q1: 4, "?": 1, q2: 4 }, merged: 2 });
  assert.equal(mergeMatMiss({ skip: 1, merged: 2 }, cur).merged, 3);
  for (const bad of [[], "x", 7, undefined]) assert.deepEqual(mergeMatMiss(bad, cur), mergeMatMiss(null, cur), String(bad));
  assert.deepEqual(mergeMatMiss({ skip: "x", keyed: [1], byProblem: { q1: -2, q3: Number.NaN, q4: "2" } }, { skip: -1, keyed: null, byProblem: undefined }), { skip: 0, keyed: {}, byProblem: { q4: 2 }, merged: 2 });
  // 足した物を読むと前の回の欠けも外す（続きの回で前の欠けが消えない）
  assert.deepEqual([...runMatMissOf(m, []).ids].sort(), ["q1", "q2"]);
});

t("続きの回: 問題ごとの読みの名（12/27 頼み5）も足す・空なら欄を持たない（今までの形）・形の違う物は捨てる", () => {
  const cur = { skip: 2, keyed: { takeuchi_compose_examples: 2 }, byProblem: { q2: 2 }, byProblemName: { q2: { takeuchi_compose_examples: 2 } } };
  assert.deepEqual(mergeMatMiss(null, cur), { skip: 2, keyed: { takeuchi_compose_examples: 2 }, byProblem: { q2: 2 }, byProblemName: { q2: { takeuchi_compose_examples: 2 } } });
  const m = mergeMatMiss({ skip: 3, keyed: { match_conductor_focus: 3 }, byProblem: { q1: 1, q2: 2 }, byProblemName: { q1: { match_conductor_focus: 1 }, q2: { match_conductor_focus: 2 } } }, cur);
  assert.deepEqual(m.byProblemName, { q1: { match_conductor_focus: 1 }, q2: { match_conductor_focus: 2, takeuchi_compose_examples: 2 } });
  assert.equal(m.merged, 2);
  // 名の無い前の回（12/27 より前）に足しても今の回の名は残る・名の無い今の回は欄を持たない
  assert.deepEqual(mergeMatMiss({ skip: 1, byProblem: { q1: 1 } }, cur).byProblemName, { q2: { takeuchi_compose_examples: 2 } });
  assert.equal("byProblemName" in mergeMatMiss({ skip: 1, byProblem: { q1: 1 } }, { skip: 1, byProblem: { q1: 1 } }), false);
  // 悪い形: 配列・数でない・0 以下・空の名は捨てる（問題ごと空なら持たない）
  const bad = mergeMatMiss(null, { skip: 1, byProblem: { q1: 1 }, byProblemName: { q1: { a: -1, b: "x" }, q2: [3], "": { c: 1 }, q3: { d: "2" } } });
  assert.deepEqual(bad.byProblemName, { q3: { d: 2 } });
  for (const x of [[], "x", 7, null]) assert.equal("byProblemName" in mergeMatMiss(null, { skip: 1, byProblemName: x }), false, String(x));
});

t("比べの守り: 片方でも欠けた問題を外す（今だけ・前だけ・両方）・比べていない問題は数えない", () => {
  const g = reportMatMissGuard({ now: run(true, ["q1", "q3", "q9"]), base: run(true, ["q2", "q3"]), nowLabel: "lb-on", baseLabel: "lb-off", compared: ["q1", "q2", "q3", "q4", "q4"] });
  assert.deepEqual([...g.excluded].sort(), ["q1", "q2", "q3"]);
  assert.equal(g.sideOf.get("q1"), "now"); assert.equal(g.sideOf.get("q2"), "base"); assert.equal(g.sideOf.get("q3"), "both");
  assert.deepEqual(g.counts, { now: 1, base: 1, both: 1 });
  assert.equal(g.excluded.has("q9"), false); // 両方で解いていない（比べていない）
  assert.equal(g.lines.length, 1);
  assert.ok(g.lines[0].includes(`⚠ ${REPORT_MAT_MISS_HEAD} 3`) && g.lines[0].includes("今だけ 1・前だけ 1・両方 1") && g.lines[0].endsWith(": q1,q2,q3"), g.lines[0]);
});

t("比べの守り: 欠けが無い・両方に記録がある＝今まで通り（外さない・行を出さない）", () => {
  const g = reportMatMissGuard({ now: run(true, []), base: run(true, ["q9"]), nowLabel: "a", baseLabel: "b", compared: ["q1", "q2"] });
  assert.equal(g.excluded.size, 0); assert.deepEqual(g.lines, []);
});

t("比べの守り: 古い回（matmiss.json が無い）は ⚠ 欠けの記録なし だけ・外さない（行の matGap は参考の数）", () => {
  const g = reportMatMissGuard({ now: run(true, []), base: run(false, [], ["q1", "q7"]), nowLabel: "lb-on", baseLabel: "lb-old", compared: ["q1", "q2"] });
  assert.equal(g.excluded.size, 0);
  assert.equal(g.lines.length, 1);
  assert.ok(g.lines[0].includes(`⚠ ${REPORT_MAT_MISS_NO_RECORD}（前 lb-old の matmiss.json が無い`) && g.lines[0].includes("外していない") && g.lines[0].includes("比べた問題のうち 1問に欠け（参考・"), g.lines[0]);
  const both = reportMatMissGuard({ now: run(false, []), base: run(false, []), nowLabel: "x", baseLabel: "y", compared: ["q1"] });
  assert.equal(both.excluded.size, 0); assert.equal(both.lines.length, 2);
  assert.ok(both.lines[0].includes("今 x") && both.lines[1].includes("前 y") && !both.lines[0].includes("参考"));
  // 記録の無い脚の ids は使わない（has=false の時に ids が入っていても外さない）
  assert.equal(reportMatMissGuard({ now: run(false, ["q1"]), base: run(true, []), nowLabel: "x", baseLabel: "y", compared: ["q1"] }).excluded.size, 0);
});

t("比べの守り: 記録のある脚の欠けは、もう片方が記録なしでも外す", () => {
  const g = reportMatMissGuard({ now: run(false, []), base: run(true, ["q1"]), nowLabel: "x", baseLabel: "y", compared: ["q1", "q2"] });
  assert.deepEqual([...g.excluded], ["q1"]); assert.equal(g.sideOf.get("q1"), "base");
  assert.equal(g.lines.length, 2); assert.ok(g.lines[0].includes(REPORT_MAT_MISS_HEAD) && g.lines[1].includes(REPORT_MAT_MISS_NO_RECORD));
});

t("比べの守り: 長い一覧は 30 で切る・悪い比べの名簿（空・数でない）で落ちない", () => {
  const ids = Array.from({ length: 35 }, (_, k) => `q${k + 1}`);
  const g = reportMatMissGuard({ now: run(true, ids), base: run(true, []), nowLabel: "a", baseLabel: "b", compared: ids });
  assert.equal(g.excluded.size, 35); assert.ok(g.lines[0].endsWith("…ほか 5"), g.lines[0]);
  const bad = reportMatMissGuard({ now: run(true, ["q1"]), base: run(true, []), nowLabel: "a", baseLabel: "b", compared: ["", 3, null, "q1"] as unknown as string[] });
  assert.deepEqual([...bad.excluded], ["q1"]);
  assert.equal(reportMatMissGuard({ now: run(true, ["q1"]), base: run(true, []), nowLabel: "a", baseLabel: "b", compared: [] }).lines.length, 0);
});

t("決まりが本物の外れの表と同じ: matMissWhyOf が訳を返す問題＝外す問題（両方に記録がある時）", () => {
  const base = new Set(["q2", "q3"]), now = new Set(["q1", "q3"]);
  const g = reportMatMissGuard({ now: run(true, [...now]), base: run(true, [...base]), nowLabel: "on", baseLabel: "main", compared: ["q1", "q2", "q3", "q4"] });
  for (const id of ["q1", "q2", "q3", "q4"]) assert.equal(g.excluded.has(id), matMissWhyOf(id, { main: base, on: now }) !== null, id);
});

t("守りの行は係の読む形（悪くなった N・良くなった N・合格 前 X → 今 Y・費用の2つ）に当たらない（自己点検つき）", () => {
  const lines = [
    ...reportMatMissGuard({ now: run(true, ["q1", "q3"]), base: run(true, ["q2", "q3"]), nowLabel: "on", baseLabel: "off", compared: ["q1", "q2", "q3"] }).lines,
    ...reportMatMissGuard({ now: run(false, [], ["q1"]), base: run(false, [], ["q2"]), nowLabel: "on", baseLabel: "off", compared: ["q1", "q2"] }).lines,
  ];
  assert.ok(lines.length >= 3);
  for (const l of lines) for (const re of CONDUCTOR_RES) assert.equal(re.test(l), false, `${re} が当たった: ${l}`);
  // 自己点検: 今の summarize の行の形なら当たる（形が変われば先にこの試験が落ちる）
  assert.ok(CONDUCTOR_RES[0].test("  悪くなった 2: q1[x] a→b") && CONDUCTOR_RES[1].test("  良くなった 0: なし") && CONDUCTOR_RES[2].test("（両方で解いた 3 問・材料の欠けで外した 2 問）: 合格 前 1 → 今 2｜道"));
});

t("つなぎ（brain-exam.ts の形）: 比べの3つ（両方・悪くなった・良くなった）が同じ守りを通る・終わりの比べの前に matmiss.json を書く", () => {
  const src = readFileSync("scripts/brain-exam.ts", "utf8");
  assert.ok(src.includes('from "./lib/exam-report-matmiss"'));
  assert.ok(/const mm = reportMatMissOn\(\) \? reportMatMissGuard\(\{ now: runMatMissOf\(mmFileOf\(label\), rows\), base: runMatMissOf\(mmFileOf\(baseline\), bRows\)/.test(src));
  assert.ok(src.includes("const worse = pp.filter((p) => cmp(p) && bp.get(p.id)!.pass && !p.pass), better = pp.filter((p) => cmp(p) && !bp.get(p.id)!.pass && p.pass);"));
  assert.ok(src.includes("const both = pp.filter(cmp);"));
  assert.ok(src.includes("if (mm) L.push(...mm.lines);"));
  // 守りの前の形（読まない比べ）が残っていない
  assert.equal(src.includes("const worse = pp.filter((p) => bp.get(p.id)?.pass && !p.pass)"), false);
  assert.equal(src.includes("const both = pp.filter((p) => bp.has(p.id));"), false);
  // 終わりの比べ（最後の summarize(LABEL, BASELINE || null)）の直前に書く・finally でも書く（書き出しは1つの関数だけ）
  const end = src.lastIndexOf("const s = summarize(LABEL, BASELINE || null);");
  const kb = src.lastIndexOf("await loadKbLinksForReport();", end);
  const w = src.indexOf("writeMatMissNow();", kb);
  assert.ok(end > 0 && kb > 0 && w > kb && w < end, `kb ${kb} w ${w} end ${end}`);
  assert.ok(src.indexOf("writeMatMissNow();", src.indexOf("await h.finish();")) > 0);
  assert.equal(src.split(".matmiss.json`, JSON.stringify(").length - 1, 1);
  assert.ok(src.includes("...mergeMatMiss(matMissPrev, { skip: dbSnap.skip, keyed: dbSnap.skipKeyed, byProblem: dbSnap.skipKeyedByProblem, byProblemName: dbSnap.skipKeyedByProblemName })"));
  // 12/27 頼み5: 写しの日も書く（係が晩と写しの日で脚を束ねる・夜の基準の日を使う回は EXAM_DB_SNAPSHOT_DAY に入っている）
  assert.ok(src.includes('day: (process.env.EXAM_DB_SNAPSHOT_DAY ?? "").trim() || snapshotDay(Date.now()), ...mergeMatMiss('));
  // 続きの回の前の分は、結果のファイルを作る（無ければ空で作る）より前に読む＝新しく始めた回は空のファイルで足さない
  const prevRead = src.indexOf("matMissPrev = JSON.parse(readFileSync(");
  const mk = src.indexOf('if (!existsSync(OUT)) writeFileSync(OUT, "");');
  assert.ok(prevRead > 0 && mk > prevRead && src.slice(prevRead - 120, prevRead).includes("existsSync(OUT) && readFileSync(OUT, \"utf8\").trim()"), `prev ${prevRead} mk ${mk}`);
});

console.log(`exam-report-matmiss ok ${n}`);
