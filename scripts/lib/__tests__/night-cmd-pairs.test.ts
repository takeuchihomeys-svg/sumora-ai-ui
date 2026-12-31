// scripts/lib/night-cmd-pairs.ts（作業員の対の試験 X-off / X-on を前の晩の結果の読みの組に束ねる・台帳 #2059 (a)）
// 実行: npx tsx scripts/lib/__tests__/night-cmd-pairs.test.ts
import assert from "node:assert/strict";
import { cmdPairsOf, pairVerdictOf, cmdPairsOn, cmdArgOf, examRunsOf, cmdPairSkipCounts, pairKeyOf, CMD_PAIRS_SWITCH, type CmdPairJob } from "../night-cmd-pairs";
import { kindOfVerdict, readGroup, autoOnCandidates, isSingleGroup } from "../night-results";
import type { RowLite } from "../exam-conductor-core";

const ROOT = "C:/Users/x/sumora-ai-ui/.claude/worktrees/exam-night";
const SINCE = Date.parse("2026-12-30T00:00:00Z");
const ONLY = "q476,q477,q478";
const cmdOf = (label: string, only = ONLY) => `scripts/brain-exam.ts --label=${label} --conv=auto --repeat=1 --stage=draft --only=${only}`;
const OA = { EXAM_BRAIN_PROVIDER: "openai", EXAM_WRITER_PROVIDER: "openai" };
const job = (label: string, o: Partial<CmdPairJob> = {}): CmdPairJob => ({ label, runner: "cmd", cwd: ROOT, cmds: [cmdOf(label)], env: { ...OA }, at: "2026-12-30T15:00:00Z", ...o });
const pairOf = (base: string, onEnv: Record<string, string>, o: { off?: Partial<CmdPairJob>; on?: Partial<CmdPairJob> } = {}) =>
  [job(`${base}-off`, o.off), job(`${base}-on`, { env: { ...OA, ...onEnv }, switch: Object.keys(onEnv)[0], at: "2026-12-30T16:00:00Z", ...o.on })];
const run = (jobs: CmdPairJob[], root = ROOT) => cmdPairsOf(jobs, { root, sinceMs: SINCE });

// ── 引数の読み
assert.equal(cmdArgOf(`scripts/brain-exam.ts --label="a b" --only=q1`, "label"), "a b", "引用符を外す");
assert.equal(cmdArgOf("scripts/brain-exam.ts --only=q1", "label"), null);
assert.equal(cmdArgOf("scripts/brain-exam.ts --xlabel=z --label=y", "label"), "y", "--xlabel を --label と取り違えない");
assert.deepEqual(examRunsOf([cmdOf("a"), "scripts/brain-exam.ts --report=a", "scripts/other.ts --label=b"]), [cmdOf("a")], "集計（--report= だけ）と別の台本は数えない");
assert.equal(examRunsOf(undefined).length, 0);
assert.equal(cmdPairsOn({}), true, "既定 on");
assert.equal(cmdPairsOn({ [CMD_PAIRS_SWITCH]: "off" }), false);
assert.equal(cmdPairsOn({ [CMD_PAIRS_SWITCH]: " OFF " }), false);

// ── 名札の形（12/24〜12/30 の係の済みの依頼にあった実物の名札）
const K = (l: string) => { const k = pairKeyOf(l); return k ? `${k.key}|${k.side}` : null; };
assert.equal(K("nfe1227-off"), "nfe1227|off");
assert.equal(K("nlc1227-p1-on"), "nlc1227-p1|on", "頭の中の - は頭のまま");
assert.equal(K("w1-1759-cm-off"), "w1-1759-cm|off");
assert.equal(K("nlc1227r-off"), "nlc1227r|off", "頭の尾の字は別の対（nlc1227 と混ぜない）");
assert.equal(K("n1933-off-1227"), "n1933-1227|off", "日付の尾");
assert.equal(K("n1933-offb-1227"), "n1933-1227|off", "やり直しの印（側の後）");
assert.equal(K("spcn-off-1227b"), "spcn-1227|off", "やり直しの印（日付の後）");
assert.equal(K("n1933w-onp-1227"), "n1933w-1227|on");
assert.equal(K("cat1943b-on2"), "cat1943b|on");
assert.equal(K("epf1227-oa-offb"), "epf1227-oa|off");
assert.equal(K("vo2008-on-1229"), "vo2008-1229|on"); assert.equal(K("vo2008-on-1230"), "vo2008-1230|on", "日付が違えば別の対");
for (const l of ["fit-p1-2026-12-29-oa-r1", "night-oa-2026-12-26", "frs-oa-2026-12-26-pair", "rt-main-1229", "abc-online", "x-off-y", "q003r"]) assert.equal(K(l), null, l);
assert.equal(K("rt-on-1229"), "rt-1229|on", "main の側の名札（rt-main）は off と読まない＝片方だけ");

// ── 正の対（12/27 の nfe1227 の形: OpenAI の試し・on の側だけ NANISOTSU_FIRST_ENTRANCE=on）
{
  const r = run(pairOf("nfe1227", { NANISOTSU_FIRST_ENTRANCE: "on" }));
  assert.equal(r.pairs.length, 1, JSON.stringify(r.skipped));
  const p = r.pairs[0];
  assert.equal(p.base, "nfe1227");
  assert.deepEqual(p.diff, ["NANISOTSU_FIRST_ENTRANCE"]);
  assert.deepEqual(p.shared, []);
  assert.deepEqual(p.env, { NANISOTSU_FIRST_ENTRANCE: "on" }, "EXAM_ の設定は渡さない＝on にしたスイッチは差の1本だけ");
  assert.equal(p.switch, "NANISOTSU_FIRST_ENTRANCE");
  assert.deepEqual(p.only, ["q476", "q477", "q478"]);
  assert.equal(p.off.rowsLabel, "nfe1227-off"); assert.equal(p.on.rowsLabel, "nfe1227-on");
  assert.equal(r.skipped.length, 0);
}
// 作業ツリーの道の書き方の違い（\ と /・大文字小文字・末尾の /）は同じ作業ツリー
assert.equal(run(pairOf("w", { NEAR_MAP_KEY: "on" }, { off: { cwd: ROOT.replace(/\//g, "\\") + "\\" }, on: { cwd: ROOT.toUpperCase() } })).pairs.length, 1);
// off の側に X=off と明示しても差は X（off→on）
assert.equal(run(pairOf("w", { NEAR_MAP_KEY: "on" }, { off: { env: { ...OA, NEAR_MAP_KEY: "off" } } })).pairs.length, 1);

// ── 読まない対（訳つき）
const why1 = (jobs: CmdPairJob[], root = ROOT) => { const r = run(jobs, root); assert.equal(r.pairs.length, 0, JSON.stringify(r.pairs)); assert.equal(r.skipped.length, 1); return r.skipped[0].why; };
assert.match(why1([job("shd1226-on", { env: { ...OA, X_SW: "on" } })]), /^片方だけ（off 0・on 1）/);
assert.match(why1(pairOf("a", { X_SW: "on" }, { on: { cwd: ROOT + "-other" } })), /^作業ツリーが違う/);
assert.match(why1(pairOf("a", { X_SW: "on" }, { off: { cwd: undefined } })), /^作業ツリーが違う/);
assert.match(why1(pairOf("a", { X_SW: "on" }), "C:/Users/x/sumora-ai-ui/.claude/worktrees/w1-newprop-1218"), /^main の写しでない作業ツリー/, "未合流のコードの効きで本番の段を上げない");
assert.match(why1(pairOf("a", { X_SW: "on" }, { on: { cmds: [cmdOf("a-on", "q476,q477")] } })), /^--only が違う/);
assert.match(why1(pairOf("a", { X_SW: "on" }, { off: { cmds: ["scripts/brain-exam.ts --label=a-off"] }, on: { cmds: ["scripts/brain-exam.ts --label=a-on"] } })), /^--only が無い/);
assert.match(why1(pairOf("a", { X_SW: "on" }, { on: { cmds: [] } })), /^試験の本が1本ずつでない（off 1・on 0）/);
assert.match(why1(pairOf("a", { X_SW: "on" }, { on: { cmds: [cmdOf("a-on"), cmdOf("a-on2")] } })), /^試験の本が1本ずつでない（off 1・on 2）/);
assert.match(why1([job("a-off"), job("a-on")]), /^スイッチの差が無い/);
assert.match(why1(pairOf("a", { X_SW: "on" }, { on: { env: { ...OA, X_SW: "on", EXAM_STOP_EARLY: "off" } } })), /^試験の設定が違う（EXAM_STOP_EARLY）/);
assert.match(why1(pairOf("a", { X_SW: "on" }, { on: { env: { EXAM_BRAIN_PROVIDER: "openai", X_SW: "on" } } })), /^試験の設定が違う（EXAM_WRITER_PROVIDER）/, "書き手の送り先が違う対は比べない");
assert.match(why1(pairOf("a", { X_SW: "shadow" })), /^スイッチの値が off→on でない（X_SW: off→shadow）/);
assert.match(why1(pairOf("a", { X_SW: "on" }, { off: { env: { ...OA, X_SW: "shadow" } } })), /^スイッチの値が off→on でない（X_SW: shadow→on）/);
assert.match(why1([job("a-off", { env: { ...OA, X_SW: "on" } }), job("a-on", { env: { ...OA } })]), /^スイッチの値が off→on でない（X_SW: on→off）/, "名札と逆の対");
assert.match(why1(pairOf("a", { X_SW: "on" }, { on: { switch: "Y_SW" } })), /^名札のスイッチ（Y_SW）が差（X_SW）に無い/);
// 窓の外の片方は無い物（＝片方だけ）
assert.match(why1(pairOf("a", { X_SW: "on" }, { off: { at: "2026-12-29T10:00:00Z" } })), /^片方だけ（off 0・on 1）/);
assert.match(why1(pairOf("a", { X_SW: "on" }, { off: { at: null } })), /^片方だけ/);
// runner=brain-exam（係の組）・頭が -off/-on でない名札は対にしない（ここでは数えもしない）
{ const r = run([job("b-off", { runner: "brain-exam" }), job("b-on", { runner: "brain-exam", env: { ...OA, X_SW: "on" } }), job("c-only")]); assert.equal(r.pairs.length + r.skipped.length, 0); }

// ── 差が2つ以上＝束の組（読むが、readGroup の on にしたスイッチが2本＝束の組として断られる）
{
  const r = run(pairOf("cat1943e", { AIX_CATALOG_DECIDED: "on", CHECK_SOURCE_AXIS: "on", DOC_FACT_AIX: "on" }));
  assert.equal(r.pairs.length, 1);
  assert.deepEqual(r.pairs[0].diff, ["AIX_CATALOG_DECIDED", "CHECK_SOURCE_AXIS", "DOC_FACT_AIX"]);
  assert.equal(r.pairs[0].switch, "AIX_CATALOG_DECIDED", "名札のスイッチの欄");
}
// 両方で on の土台のスイッチは差に入れないが on にしたスイッチには数える（土台の上の効き＝束の組）
{
  const r = run(pairOf("w1", { CONDITION_MAP_LINE: "on" }, { off: { env: { ...OA, NEAR_MAP_KEY: "on" } }, on: { env: { ...OA, NEAR_MAP_KEY: "on", CONDITION_MAP_LINE: "on" } } }));
  assert.equal(r.pairs.length, 1);
  assert.deepEqual(r.pairs[0].diff, ["CONDITION_MAP_LINE"]);
  assert.deepEqual(r.pairs[0].shared, ["NEAR_MAP_KEY"]);
  assert.deepEqual(Object.keys(r.pairs[0].env).sort(), ["CONDITION_MAP_LINE", "NEAR_MAP_KEY"]);
}
// 同じ頭が窓に2回＝新しい方の off と on
{
  const r = run([...pairOf("nlc1227", { NEAR_OPINION_LINE_TO_COMPOSE: "on" }), job("nlc1227-on", { env: { ...OA, NEAR_OPINION_LINE_TO_COMPOSE: "on" }, cmds: [cmdOf("nlc1227-on-r2")], at: "2026-12-30T20:00:00Z" })]);
  assert.equal(r.pairs.length, 1);
  assert.equal(r.pairs[0].on.rowsLabel, "nlc1227-on-r2", "新しい方の on の行");
  assert.equal(r.pairs[0].on.at, "2026-12-30T20:00:00Z");
}
// 日付の尾の形とやり直し: spcn-off-1227・spcn-off-1227b（新しい方）・spcn-on-1227 で1組／vo2008 は日付ごとに2組
{
  const sw = { SPC_NOTE: "on" };
  const r = run([job("spcn-off-1227", { at: "2026-12-30T10:00:00Z" }), job("spcn-off-1227b", { at: "2026-12-30T12:00:00Z" }), job("spcn-on-1227", { env: { ...OA, ...sw }, at: "2026-12-30T13:00:00Z" }),
    job("vo2008-off-1229"), job("vo2008-on-1229", { env: { ...OA, VO_X: "on" } }), job("vo2008-off-1230"), job("vo2008-on-1230", { env: { ...OA, VO_X: "on" } })]);
  assert.deepEqual(r.pairs.map((p) => p.base), ["spcn-1227", "vo2008-1229", "vo2008-1230"], JSON.stringify(r.skipped));
  assert.equal(r.pairs[0].off.job, "spcn-off-1227b", "やり直しの新しい方");
  assert.equal(r.pairs[0].off.rowsLabel, "spcn-off-1227b");
}
// やり直しの新しい off の --only が違う時は、合う古い off と組む（12/31 の試運転の epf1227-oa の形）。どれも合わなければ一番新しい組の訳
{
  const r = run([job("epf-oa-off", { at: "2026-12-30T10:00:00Z" }), job("epf-oa-offb", { cmds: [cmdOf("epf-oa-offb", "q476")], at: "2026-12-30T14:00:00Z" }), job("epf-oa-on", { env: { ...OA, EPF_X: "on" }, at: "2026-12-30T12:00:00Z" })]);
  assert.equal(r.pairs.length, 1, JSON.stringify(r.skipped)); assert.equal(r.pairs[0].off.job, "epf-oa-off");
  assert.match(why1([job("e2-offb", { cmds: [cmdOf("e2-offb", "q476")], at: "2026-12-30T14:00:00Z" }), job("e2-off", { cmds: [cmdOf("e2-off", "q477")] }), job("e2-on", { env: { ...OA, EPF_X: "on" } })]), /^--only が違う/);
}
// 最後の確かめの印（両方 LLM_TEST_FINAL_CLAUDE=1）は渡す＝Claude の側の組
{
  const fin = { ...OA, LLM_TEST_FINAL_CLAUDE: "1" };
  const r = run(pairOf("f", { X_SW: "on" }, { off: { env: fin }, on: { env: { ...fin, X_SW: "on" } } }));
  assert.equal(r.pairs[0].env.LLM_TEST_FINAL_CLAUDE, "1");
  assert.match(why1(pairOf("f", { X_SW: "on" }, { on: { env: { ...fin, X_SW: "on" } } })), /^試験の設定が違う（LLM_TEST_FINAL_CLAUDE）/, "片方だけ Claude の対は比べない");
}
// 訳の数（見張りの1行）
assert.deepEqual(cmdPairSkipCounts([{ base: "a", why: "片方だけ（off 0・on 1）" }, { base: "b", why: "片方だけ（off 1・on 0）" }, { base: "c", why: "--only が違う" }]), { "片方だけ": 2, "--only が違う": 1 });

// ── 判定の文（係の brain-exam の組と同じ頭＝kindOfVerdict がそのまま読む）
const L = (id: string, pass: boolean, x: Partial<RowLite> = {}): RowLite => ({ id, rep: 1, score: { pass }, ...x });
const NOFL = new Set<string>();
{
  const v = pairVerdictOf(["q1", "q2"], [], [L("q1", true)], NOFL);
  assert.match(v.verdict, /^比べられない（対の両方で解いた 0\/2問/); assert.equal(kindOfVerdict(v.verdict), "基準なし"); assert.deepEqual(v.worseSure, []);
}
{
  const v = pairVerdictOf(["q1", "q2"], [L("q1", false), L("q1", false), L("q2", true)], [L("q1", true), L("q1", true), L("q2", true)], NOFL);
  assert.match(v.verdict, /^確かな悪化 1（対 off→on・q1 合格 前 2\/2 → 今 0\/2/); assert.equal(kindOfVerdict(v.verdict), "悪化"); assert.deepEqual(v.worseSure, ["q1"]);
}
{
  const v = pairVerdictOf(["q1", "q2"], [L("q1", true)], [L("q1", true), L("q2", true)], NOFL);
  assert.match(v.verdict, /^比べた問題が少ない（対の両方で解いた 1\/2問・悪化0とは言わない/); assert.equal(kindOfVerdict(v.verdict), "少ない");
}
{
  const v = pairVerdictOf(["q1", "q2"], [L("q1", true), L("q2", false)], [L("q1", false), L("q2", false)], NOFL);
  assert.equal(v.verdict, "確かな悪化0（対 off→on・比べた 2/2問）"); assert.equal(kindOfVerdict(v.verdict), "悪化0");
}
// 失敗の回・混ざりの回は比べた数に入れない（係の comparedIds と同じ）
{
  const v = pairVerdictOf(["q1", "q2"], [L("q1", true), L("q2", true, { error: "timeout" })], [L("q1", true), L("q2", true, { foreignMsgs: 2 })], NOFL);
  assert.match(v.verdict, /^比べた問題が少ない（対の両方で解いた 1\/2問/);
}
// 揺れる問題の1回の差は確かな悪化にしない（揺れの範囲の差として文に残す）
{
  const v = pairVerdictOf(["q1"], [L("q1", false, { rep: 1 }), L("q1", true, { rep: 2 }), L("q1", false, { rep: 3 })], [L("q1", true), L("q1", true), L("q1", false)], new Set(["q1"]));
  assert.match(v.verdict, /^確かな悪化0（対 off→on・比べた 1\/1問・揺れの範囲の差 1（q1）/); assert.deepEqual(v.worseSure, []);
}
// --only の外の行は数えない
assert.equal(pairVerdictOf(["q1"], [L("q1", true), L("q9", false)], [L("q1", true), L("q9", true)], NOFL).verdict, "確かな悪化0（対 off→on・比べた 1/1問）");

// ── 通し: 対の組（OpenAI の試し・悪化0・印の届いた問題が off 不合格→on 合格）＋Claude の対の組（悪化0）＝自動で on の3つがそろう
{
  const sw = "ROUTE_MOVE_IN_LATER_SPLIT"; // 目当ての印 far_move_in_search_now（night-results の印の言い換え）
  const mk = (id: string, pass: boolean, mark = false) => ({ id, pass, marks: mark ? { far_move_in_search_now: 1 } : { core_ledger: 1 } });
  const fin = { ...OA, LLM_TEST_FINAL_CLAUDE: "1" };
  const jobs = [...pairOf("rml", { [sw]: "on" }), ...pairOf("rmlc", { [sw]: "on" }, { off: { env: fin }, on: { env: { ...fin, [sw]: "on" } } })];
  const { pairs } = run(jobs);
  assert.equal(pairs.length, 2);
  const groups = pairs.map((p) => {
    const cur = [L("q476", true), L("q477", true), L("q478", true)], base = [L("q476", false), L("q477", true), L("q478", true)];
    const v = pairVerdictOf(p.only, cur, base, NOFL);
    return readGroup({ label: `${p.base}-pair`, switch: p.switch, env: p.env, at: p.on.at, verdict: v.verdict, worseSure: v.worseSure, only: p.only,
      nowRows: [mk("q476", true, true), mk("q477", true), mk("q478", true)], baseRows: [mk("q476", false, true), mk("q477", true), mk("q478", true)] });
  });
  assert.deepEqual(groups.map((g) => [g.kind, g.claude, g.effect.join(",")]), [["悪化0", false, "q476"], ["悪化0", true, "q476"]]);
  assert.ok(groups.every(isSingleGroup), "on にしたスイッチは差の1本だけ（OpenAI の EXAM_ の設定は数えない）");
  const d = autoOnCandidates(groups, { staged: new Set([sw]), pending: new Set() });
  assert.equal(d.length, 1); assert.equal(d[0].code, "ok", d[0].why);
  // Claude の対が無ければ no_claude（#2059 (b) が最後の確かめを積む札）
  assert.equal(autoOnCandidates(groups.slice(0, 1), { staged: new Set([sw]), pending: new Set() })[0].code, "no_claude");
  // 土台の上で試した対（両方 NEAR_MAP_KEY=on）は束の組として断る
  const [p2] = run(pairOf("rmlb", { [sw]: "on" }, { off: { env: { ...OA, NEAR_MAP_KEY: "on" } }, on: { env: { ...OA, NEAR_MAP_KEY: "on", [sw]: "on" } } })).pairs;
  const g2 = readGroup({ label: "rmlb-pair", switch: p2.switch, env: p2.env, at: p2.on.at, verdict: "確かな悪化0（対 off→on・比べた 3/3問）", only: p2.only, nowRows: [mk("q476", true, true)], baseRows: [mk("q476", false, true)] });
  assert.equal(isSingleGroup(g2), false);
  assert.equal(autoOnCandidates([g2], { staged: new Set([sw]), pending: new Set() })[0].code, "bundle_only");
}

console.log("night-cmd-pairs: PASS");
