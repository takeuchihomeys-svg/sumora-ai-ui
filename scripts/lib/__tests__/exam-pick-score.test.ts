// scripts/lib/__tests__/exam-pick-score.test.ts — 試験のブレインの予想の朝の答え合わせ（台帳 #2233・KB cb9a0410）。作った問題の番号・スイッチの名だけ（本番の会話は使わない）
//   実行: npx tsx scripts/lib/__tests__/exam-pick-score.test.ts
//   見る物: 比べられる組だけで数える・比べられない訳ごとの数・同じ晩の組だけ（引き継いだ予想も試した晩で）・base・brier・次の晩の先頭の行（8本・120字・時刻と費用なし）・
//     quality_daily の3行（作る案の字を入れない）・控えの形の確かめ・置き場（書きかけを読ませない・今夜より前の一番新しい答え合わせ）
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rankPicks, type MissPick, type PickFile } from "../exam-pick";
import { isQdScope } from "../../../app/lib/quality-daily-scope";
import { oneLabelOf, type OneProblem, type OneResult } from "../one-only";
import {
  brainQdRowsOf, BRAIN_QD_METRICS, calibLinesOf, morningPickCheck, PICK_NOT_COMPARED, PICK_SCORE_LINE_MAX, PICK_SCORE_LINES_MAX, pickOfJson, pickScoreFileOf, pickScoreLines, pickScorePathOf, readPickFile, scorePicks, writePickScore, type PickScore,
} from "../exam-pick-score";

let n = 0;
const ok = (name: string, fn: () => void) => { try { fn(); n++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const NIGHT = "2027-01-02";
const pk = (sw: string, p: number) => ({ sw, p, how: "段が変わる" });
const miss = (id: string, picks: MissPick["picks"], o: Partial<MissPick> = {}): MissPick => ({ id, turn: null, weight: 3, state: "no_fix", why: "約束が抜けた", layer: "読み違い", think: "探す約束を添える", picks, refs: [], build: null, key: "k", ...o });
const file = (misses: MissPick[], o: Partial<PickFile> = {}): PickFile => ({ v: 1, night: NIGHT, at: "2027-01-02T14:05:00Z", basedOn: "rt-main-0102", mode: "on", head: { chars: 4000, hash: "h", sections: [{ key: "rules", n: 1, chars: 900 }] }, misses, failed: [], rank: rankPicks(misses), usage: { calls: 3, usd: 0.05, hit: 0.8 }, ...o });
const P = (id: string, move: OneProblem["move"], sure = true): OneProblem => ({ id, main: { pass: 0, n: 3 }, on: { pass: 1, n: 3 }, move, sure, reach: "mark", inputDiff: true });
const R = (sw: string, problems: OneProblem[], o: Partial<OneResult> = {}): OneResult => ({ v: 1, label: oneLabelOf(sw, "0102"), switch: sw, night: NIGHT, at: "2027-01-02T18:00:00Z", main: "rt-main-0102", head: "aaa", ok: true, why: null, problems, usd: 0.3, capUsd: 0.6, recheckSkipped: [], ...o });

// 予想: q1→A 0.6・B 0.2／q2→A 0.3／q3→C 0.5（前の晩から引き継いだ）／q4→D 0.4（組が無い）／q5→A 1.5（組に問題が無い）／q7→E（組が判定に使えない）／q8→F（比べられない）／
//   q6→A（動いたが確かめ直せていない）／q9→A（見込みが読めない）／q1→A の重なり（1つに）
const PICK = file([
  miss("q1", [pk("A_SW", 0.6), pk("B_SW", 0.2)]), miss("q2", [pk("A_SW", 0.3)]), miss("q3", [pk("C_SW", 0.5)], { carried: "2027-01-01", layer: "枝が無い" }), miss("q4", [pk("D_SW", 0.4)]),
  miss("q5", [pk("A_SW", 1.5)]), miss("q7", [pk("E_SW", 0.2)]), miss("q8", [pk("F_SW", 0.3)]), miss("q6", [pk("A_SW", 0.5)]), miss("q9", [{ sw: "A_SW", p: Number.NaN, how: "" }]), miss("q1", [pk("A_SW", 0.9)]),
]);
const ONES: OneResult[] = [
  R("A_SW", [P("q1", "良くなった"), P("q2", "同じ"), P("q9", "良くなった"), P("q6", "悪くなった", false)]), R("B_SW", [P("q2", "同じ")]), R("C_SW", [P("q3", "悪くなった")]),
  R("E_SW", [P("q7", "良くなった")], { ok: false, why: "版が main と違う" }), R("F_SW", [P("q8", "比べられない")]),
  // 引き継いだ予想の「聞いた晩」の組＝数えない（試した晩＝控えの晩の結果で数える）・ほかの晩の A も数えない
  R("C_SW", [P("q3", "良くなった")], { night: "2027-01-01", at: "2027-01-01T18:00:00Z", label: oneLabelOf("C_SW", "0101") }), R("A_SW", [P("q2", "良くなった")], { night: "2027-01-01", at: "2027-01-01T18:00:00Z" }),
];

ok("数え: 比べられる組だけを n に入れ、直った・悪くなった・見込みの平均・brier・base を出す（比べられない物は訳ごとの数だけ）", () => {
  const s = scorePicks(PICK, ONES);
  assert.deepEqual([s.night, s.n, s.hit, s.worse, s.pMean, s.rateMoved, s.brier, s.base, s.baseN, s.carried, s.notCompared], [NIGHT, 3, 1, 1, 0.467, 0.333, 0.167, 0.4, 5, 1, 7]);
  assert.deepEqual(s.notComparedBy, { 組に問題が無い: 2, 組が無い: 1, 組の答えが使えない: 1, 答えが比べられない: 1, 確かめ直せていない: 1, 見込みが読めない: 1 });
  assert.deepEqual(s.rows.map((r) => `${r.id}/${r.sw}:${r.why}:${r.moved}`), [
    "q1/A_SW:良くなった:true", "q1/B_SW:組に問題が無い:null", "q2/A_SW:同じ:false", "q3/C_SW:悪くなった:false", "q4/D_SW:組が無い:null", "q5/A_SW:組に問題が無い:null",
    "q7/E_SW:組の答えが使えない:null", "q8/F_SW:答えが比べられない:null", "q6/A_SW:確かめ直せていない:null", "q9/A_SW:見込みが読めない:null",
  ]);
  assert.equal(s.rows.find((r) => r.id === "q1" && r.sw === "A_SW")?.p, 0.6, "同じ問題×同じスイッチは先の番の予想だけ");
  assert.equal(s.rows.find((r) => r.id === "q3")?.carried, "2027-01-01");
  assert.ok(Object.keys(s.notComparedBy).every((k) => PICK_NOT_COMPARED.includes(k as never)));
});

ok("数え: 控えが無い・予想が空・組が1本も無い晩は 0 と null（割り算をしない）", () => {
  for (const s of [scorePicks(null, ONES), scorePicks(file([]), ONES), scorePicks(PICK, [])]) {
    assert.deepEqual([s.n, s.hit, s.pMean, s.rateMoved, s.brier], [0, 0, null, null, null]);
  }
  assert.equal(scorePicks(null, ONES).night, null);
  assert.equal(scorePicks(PICK, []).base, null);
  assert.equal(scorePicks(PICK, []).notComparedBy.組が無い, 10);
});

ok("次の晩の先頭の行: 全体（base と比べる）→ 見込みの段 → 悪くなった → 直った の順・字は問題の番号とスイッチの名と数だけ", () => {
  const lines = pickScoreLines(scorePicks(PICK, ONES));
  assert.deepEqual(lines, [
    "全体: 予想した 3組のうち直った 1組（33%・見込みの平均 0.47）・何でもない問題が直る割合 40%＝予想の方が低い（狙いがずれている）",
    "見込み 0.5 以上は 2組中1組当たった（合っている）",
    "q3: C_SW 0.5 → 悪くなった（直ると読んだ番を壊した＝このスイッチの説明を読み直す）",
    "q1: A_SW 0.6 → 直った",
  ]);
  assert.ok(lines.every((l) => !/\d{1,2}:\d{2}|\$|20\d\d-\d\d-\d\d/.test(l)), "時刻・費用・日付を入れない（毎晩変わる字はキャッシュに当たらない）");
});

ok("次の晩の先頭の行: 付けすぎ・低すぎ・同じ層で直らない（候補に直す物が無い）・高い見込みの外れ", () => {
  const ms = [miss("qa", [pk("H1_SW", 0.7), pk("H2_SW", 0.7)], { layer: "届いていない" }), miss("qb", [pk("H3_SW", 0.7)], { layer: "届いていない" }), miss("qc", [pk("H4_SW", 0.7)], { layer: "書く文" }), miss("qd", [pk("L1_SW", 0.1), pk("L2_SW", 0.1)], { layer: "書く文" })];
  const ones = [R("H1_SW", [P("qa", "同じ")]), R("H2_SW", [P("qa", "同じ")]), R("H3_SW", [P("qb", "同じ")]), R("H4_SW", [P("qc", "良くなった")]), R("L1_SW", [P("qd", "良くなった")]), R("L2_SW", [P("qd", "良くなった")])];
  const lines = pickScoreLines(scorePicks(file(ms), ones));
  assert.ok(lines.includes("見込み 0.5 以上は 4組中1組しか当たらなかった（付けすぎ）"), lines.join("\n"));
  assert.ok(lines.includes("見込み 0.2 未満は 2組中2組当たった（低すぎ＝もっと高く付けてよい）"), lines.join("\n"));
  assert.ok(lines.includes("層「届いていない」の qa・qb は 3組試して0組＝候補に直す物が無い（build に根を書く）"), lines.join("\n"));
  assert.ok(lines.some((l) => /^qa: H1_SW 0\.7 → 直らなかった（見込みが高すぎた）$/.test(l)), lines.join("\n"));
  assert.ok(lines.length <= PICK_SCORE_LINES_MAX);
});

ok("次の晩の先頭の行: 1組も比べられない晩は1行で訳を言う・予想が無い晩は何も言わない・8本と1本120字を超えない", () => {
  assert.deepEqual(pickScoreLines(scorePicks(PICK, [])), ["前の晩の予想 10組は1組も比べられなかった（組が無い 10）＝当たり外れはまだ分からない。見込みは控えめに付ける"]);
  assert.deepEqual(pickScoreLines(scorePicks(file([]), ONES)), []);
  // 段ごとの上限（悪くなった2・高い見込みの外れ2・直った3）の合計が8本を超える晩: 全体1＋見込みの段3＋悪くなった2＋外れ2＋直った3＝11本 → 8本で切る（並びの前から残す）
  const long = "X".repeat(150), plan = [[0.9, "悪くなった"], [0.85, "悪くなった"], [0.8, "同じ"], [0.75, "同じ"], [0.7, "良くなった"], [0.65, "良くなった"], [0.6, "良くなった"], [0.3, "同じ"], [0.4, "同じ"], [0.1, "同じ"], [0.15, "同じ"]] as const;
  const ms = plan.map(([p], i) => miss(`q${100 + i}`, [pk(`${long}${i}`, p)]));
  const lines = pickScoreLines(scorePicks(file(ms), ms.map((m, i) => R(m.picks[0].sw, [P(m.id, plan[i][1])]))));
  assert.equal(lines.length, PICK_SCORE_LINES_MAX, lines.join("\n"));
  assert.ok(lines[0].startsWith("全体: 予想した 11組のうち直った 3組"), lines[0]);
  assert.ok(["見込み 0.5 以上は ", "見込み 0.2〜0.5は ", "見込み 0.2 未満は "].every((x, i) => lines[1 + i].startsWith(x)), lines.slice(1, 4).join("\n"));
  assert.ok(lines.slice(4, 6).every((l) => /^q10[01]: /.test(l) && l.length === PICK_SCORE_LINE_MAX), "悪くなった2本（長い名は120字で切る）");
  assert.ok(lines.every((l) => l.length <= PICK_SCORE_LINE_MAX), lines.map((l) => l.length).join(","));
});

ok("控えの形: 決まった形（rows は sw・id・p・moved・why だけ・lines つき）・晩の無い数えは書かない", () => {
  const f = pickScoreFileOf(scorePicks(PICK, ONES));
  assert.ok(f);
  assert.deepEqual(Object.keys(f).sort(), ["base", "brier", "hit", "lines", "n", "night", "pMean", "rateMoved", "rows", "v"]);
  assert.deepEqual(Object.keys(f.rows[0]).sort(), ["id", "moved", "p", "sw", "why"]);
  assert.equal(pickScoreFileOf(scorePicks(null, ONES)), null);
});

ok("quality_daily の3行: 使われた（積んだ組のうち並びにある組）・当たり・作る案（字は入れず場所と番号だけ）・日と出所を渡せばそのまま書ける形・scope は表の決まりの内（all）", () => {
  const withBuild = file([...PICK.misses, miss("q20", [pk("A_SW", 0.1)], { build: { what: "秘密の字を入れない物件名の案", where: "材料の段（資料の読み）" } }), miss("q21", [], { build: { what: "同じく入れない", where: "材料の段（資料の読み）" } })]);
  const s = scorePicks(withBuild, ONES), rows = brainQdRowsOf(withBuild, [oneLabelOf("A_SW", "0102"), oneLabelOf("Z_SW", "0102"), oneLabelOf("A_SW", "0102")], s, { day: "2027-01-03", source: "scripts/exit-plan.ts（統括役・#2253）" });
  assert.deepEqual(rows.map((r) => [r.metric, r.scope, r.value, r.n, r.day, r.source]), [
    ["exit_chain:brain_used", "all", 1, 2, "2027-01-03", "scripts/exit-plan.ts（統括役・#2253）"], ["exit_chain:brain_hit", "all", s.hit, s.n, "2027-01-03", "scripts/exit-plan.ts（統括役・#2253）"], ["exit_chain:brain_build", "all", 2, withBuild.misses.length, "2027-01-03", "scripts/exit-plan.ts（統括役・#2253）"],
  ]);
  assert.deepEqual(rows.map((r) => r.metric), [...BRAIN_QD_METRICS]);
  assert.ok(rows.every((r) => isQdScope(r.scope)), "表の決まり quality_daily_scope_chk の外の scope（01/01 の晩に audit-miss-layer が丸ごと断られた型）");
  assert.deepEqual((rows[0].detail as { fromRank: string[] }).fromRank, [oneLabelOf("A_SW", "0102")]);
  assert.deepEqual((rows[2].detail as { byWhere: Record<string, number>; ids: string[] }), { night: NIGHT, byWhere: { "材料の段（資料の読み）": 2 }, ids: ["q20", "q21"] });
  assert.ok(!JSON.stringify(rows).includes("秘密の字"), "作る案の中身（LLM の字）は quality_daily に入れない");
  assert.equal((rows[1].detail as { lift: number }).lift, -0.067);
  const none = brainQdRowsOf(null, [oneLabelOf("A_SW", "0102")], scorePicks(null, ONES));
  assert.deepEqual(none.map((r) => [r.metric, r.value, r.n, "day" in r]), [["exit_chain:brain_used", 0, 1, false], ["exit_chain:brain_hit", 0, 0, false], ["exit_chain:brain_build", 0, 0, false]]);
  assert.equal((none[0].detail as { pick: boolean }).pick, false);
  // 計画が前の晩の控えで並べた晩（今夜の控えが無い）: 組の名の MMDD は積んだ晩＝night を渡すと数が合う・渡さないと名が合わず 0
  const older = brainQdRowsOf(withBuild, [oneLabelOf("A_SW", "0103")], s, { night: "2027-01-03" });
  assert.deepEqual([older[0].value, older[0].n, (older[0].detail as { stackNight?: string }).stackNight], [1, 1, "2027-01-03"]);
  assert.equal(brainQdRowsOf(withBuild, [oneLabelOf("A_SW", "0103")], s)[0].value, 0);
  assert.equal((rows[0].detail as { stackNight?: string }).stackNight, undefined, "同じ晩の控えなら stackNight は書かない");
});

ok("控えの形の確かめ: 形が違う物は null・mode は on 以外を shadow に寄せる・壊れた予想の行を外す", () => {
  assert.equal(pickOfJson(null), null); assert.equal(pickOfJson({ ...PICK, v: 2 }), null); assert.equal(pickOfJson({ ...PICK, night: "0102" }), null); assert.equal(pickOfJson({ ...PICK, misses: undefined }), null);
  const j = pickOfJson(JSON.parse(JSON.stringify({ ...PICK, mode: "off", head: undefined, usage: undefined, failed: undefined, misses: [...PICK.misses, null, { id: 3 }, { ...PICK.misses[0], picks: [null, { sw: 1 }, pk("A_SW", 0.4)] }] })));
  assert.ok(j);
  assert.deepEqual([j.mode, j.head.chars, j.usage.calls, j.failed.length, j.misses.length, j.misses[j.misses.length - 1].picks.map((x) => x.sw)], ["shadow", 0, 0, 0, PICK.misses.length + 1, ["A_SW"]]);
  assert.deepEqual(pickOfJson(JSON.parse(JSON.stringify(PICK)))?.rank, PICK.rank);
});

ok("置き場: 朝の答え合わせが score-<晩>.json を書く（書きかけを残さない）・控えが無い晩は書かない・次の晩は今夜より前の一番新しい答え合わせの行を読む", () => {
  const root = mkdtempSync(join(tmpdir(), "exam-pick-score-"));
  try {
    assert.equal(readPickFile(root, NIGHT), null);
    const miss0 = morningPickCheck(root, NIGHT, ONES);
    assert.deepEqual([miss0.pick, miss0.path, miss0.file, existsSync(pickScorePathOf(root, NIGHT))], [null, null, null, false]);
    mkdirSync(join(root, "exam-brain"), { recursive: true });
    writeFileSync(join(root, "exam-brain", `pick-${NIGHT}.json`), JSON.stringify(PICK));
    const r = morningPickCheck(root, NIGHT, ONES);
    assert.equal(r.path, pickScorePathOf(root, NIGHT));
    const saved = JSON.parse(readFileSync(r.path!, "utf8"));
    assert.deepEqual([saved.v, saved.night, saved.n, saved.hit, saved.lines.length], [1, NIGHT, 3, 1, 4]);
    assert.deepEqual(readdirSync(join(root, "exam-brain")).sort(), [`pick-${NIGHT}.json`, `score-${NIGHT}.json`], "書きかけ（.tmp）を残さない");
    assert.deepEqual(calibLinesOf(root, "2027-01-03"), { from: NIGHT, lines: saved.lines });
    assert.deepEqual(calibLinesOf(root, NIGHT), { from: null, lines: [] }, "今夜の答え合わせは今夜の先頭に入れない（今夜より前だけ）");
    writePickScore(root, { ...pickScoreFileOf(scorePicks(PICK, ONES))!, night: "2027-01-04", lines: Array.from({ length: 12 }, (_, i) => `行${i}${"あ".repeat(200)}`) });
    writeFileSync(join(root, "exam-brain", "score-2027-01-05.json"), "{書きかけ");
    const c = calibLinesOf(root, "2027-01-06");
    assert.deepEqual([c.from, c.lines.length, c.lines.every((l) => l.length <= PICK_SCORE_LINE_MAX)], ["2027-01-04", PICK_SCORE_LINES_MAX, true], "壊れた晩は飛ばして前の晩を読む・8本・120字まで");
    assert.deepEqual(calibLinesOf(join(root, "none"), NIGHT), { from: null, lines: [] });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

ok("自己点検: 数えの型（PickScore）の比べた数と行の数が合う", () => {
  const s: PickScore = scorePicks(PICK, ONES);
  assert.equal(s.rows.filter((r) => r.moved !== null).length, s.n);
  assert.equal(s.rows.length - s.n, s.notCompared);
});

console.log(`exam-pick-score: ${n} ok`);
