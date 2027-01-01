// scripts/lib/__tests__/exam-cmd-usd-openai.test.ts — cmd の係が結果の json に OpenAI の分（usdOpenai）を書き、晩の2つの上限が分けて数えるか
//   （台帳 #2037・2026-12-31 作業員W2・統括役 12/31 08:44 の条件 a〜e）。LLM も DB も使わない（読むのは exam-conductor.ts の文だけ）
//   実行: npx tsx scripts/lib/__tests__/exam-cmd-usd-openai.test.ts（全 PASS で exit 0）
//   材料＝12/30 の晩の cmd の結果の実物の形: results/<label>.json の欄と out.log の llm-test-harness の行（額・回数・名札は実物のまま・会話の文は無い・
//   費用の行の間の行は省いた＝「途中の行」の1行が印）。12/30 の晩の cmd 14本の usd の計 $18.851 は exam_runs の cost_usd の計と同じ。依頼の env・作った時刻・上限も実物
//   2つ目のコミット: OpenAI の目の cmd も、分けの欄がある済みの結果は実の払い（判定の DeepSeek 等）を晩の上限に数える（nightJobOf の realSplit・resultHasOpenaiSplit）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { examOutUsdOf, resultHasOpenaiSplit, nightJobOf, openaiNightJobOf, nightBudgetGate, nightStartMs, type NightJob, type QueueJobLite } from "../exam-cost-gate";
import { realPartUsd } from "../exam-openai-spare";

let pass = 0, fail = 0;
function ok(name: string, cond: boolean, detail = "") { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } }
const near = (a: number | null | undefined, b: number) => a != null && Math.abs(a - b) < 1e-9;

/** 前の形（exam-conductor.summarize の 12/25〜12/31 の2行をそのまま写した物）＝brain-exam の係の読みが1字も変わらないかを比べる */
function oldSummarizeUsd(out: string): { usd: string | null; usdOpenai: string | null } {
  const usd = [...out.matchAll(/DeepSeek・Jev 等 \d+回 \$([0-9.]+)/g)].map((m) => Number(m[1])).reduce((a, x) => a + x, 0);
  const oa = [...out.matchAll(/うち OpenAI \d+回 \$([0-9.]+)/g)].map((m) => Number(m[1])).reduce((a, x) => a + x, 0);
  return { usd: usd ? `$${usd.toFixed(3)}` : null, usdOpenai: oa ? `$${oa.toFixed(3)}` : null };
}

// ─── 実物の out.log の費用の行（12/30 の晩・llm-test-harness の終わりの行の形のまま） ───
const head = (route: string, n: number) => `=== llm_usage_logs（route=script:${route}・この回）: ${n}行 ===`;
const ds = (n: number, usd: string, blocked: number) => `  Claude 0回 $0.0000／DeepSeek・Jev 等 ${n}回 $${usd}／止めた ${blocked}回`;
const oaSpare = (n: number, usd: string, taken: number, assigned: number, used: number) => `  うち OpenAI ${n}回 $${usd}（OpenAI の余りの内・試験の上限とは別・余りの道 ${taken}回／問題ごとの名簿 ${assigned}問（使った回 ${used}・1回の答えの上限で断った 0・名簿の問題なのに網で止めた 0））`;
const OUT: Record<string, string> = {
  "fit-2026-12-30-oa": [
    "=== 2026-12-30T17:05:51.249Z npx tsx --env-file=.env.local scripts/fit-loop.ts --run --max-turns=60 --max-usd=1.5 ===",
    "=== テスト「fit-loop」 試行錯誤（全部 DeepSeek・Claude は止める） ===",
    head("fit-loop", 240), ds(240, "1.4524", 0),
    "  うち OpenAI 240回 $1.4524（OpenAI の余りの内・試験の上限とは別・余りの道 0回／上限 0回）",
  ].join("\n"),
  "fit-p1-2026-12-30-oa-r2": [
    "=== 2026-12-30T21:01:29.328Z npx tsx --env-file=.env.local scripts/fit-loop.ts --run --steps=P0,P1 --max-turns=120 --max-usd=1 ===",
    head("fit-loop", 120), ds(120, "0.6019", 0),
    "  うち OpenAI 120回 $0.6019（OpenAI の余りの内・試験の上限とは別・余りの道 0回／上限 0回）",
  ].join("\n"),
  "frs-oa-2026-12-29": [head("brain-exam-frs-oa-2026-12-29", 236), ds(236, "4.6957", 0), "  うち OpenAI 79回 $4.3012（OpenAI の余りの内・試験の上限とは別）"].join("\n"),
  "nmk1890s-on-1230": [head("brain-exam-nmk1890s-on-1230", 125), ds(125, "0.9967", 0), oaSpare(24, "0.9081", 0, 0, 0)].join("\n"),
  "nmk1890s-off-1230": [head("brain-exam-nmk1890s-off-1230", 134), ds(134, "1.7437", 0), oaSpare(31, "1.6376", 0, 0, 0)].join("\n"),
  // 余りの道で OpenAI を使った DeepSeek の依頼（env に OpenAI の名指しなし）・脚が2本／4本（前の脚の分も同じ out.log に足される）
  "rt-on-1230": [head("brain-exam-rt-on-1230-m", 403), ds(381, "2.3884", 22), oaSpare(4, "0.3519", 4, 1, 1), "  q003 …（途中の行）", head("brain-exam-rt-on-1230-a", 222), ds(210, "1.1262", 12), oaSpare(2, "0.0065", 0, 1, 0)].join("\n"),
  "rt-main-1230": [
    "=== 2026-12-30T17:32:15.620Z npx tsx --env-file=.env.local scripts/realmiss-table-run.ts --group=main --label=rt-main-1230 --plan-cap-usd=7 --groups=2 --repeat-miss=1 --repeat-added=1 --repeat-guard=1 ===",
    head("brain-exam-rt-main-1230-prep-main", 129), ds(129, "0.0002", 0), oaSpare(0, "0.0000", 0, 1, 0),
    head("brain-exam-rt-main-1230-prep-on", 130), ds(130, "0.0002", 0), oaSpare(0, "0.0000", 0, 1, 0),
    head("brain-exam-rt-main-1230-m", 350), ds(331, "1.7778", 19), oaSpare(4, "0.3058", 4, 1, 1),
    head("brain-exam-rt-main-1230-a", 198), ds(183, "0.8282", 15), oaSpare(2, "0.0064", 0, 1, 0),
  ].join("\n"),
  // OpenAI を使わない依頼: OpenAI の行が 0回で出る（余りの道が on）／出ない（余りの道が off）
  "night-base-2026-12-30": [
    head("brain-exam-main-cead28b-f9ac86032e-pmyakh6iw", 13), ds(13, "0.0000", 0), oaSpare(0, "0.0000", 0, 0, 0),
    head("brain-exam-main-cead28b-f9ac86032e-rmyaknnn7", 210), ds(206, "0.6126", 4), oaSpare(0, "0.0000", 0, 0, 0),
    head("brain-exam-main-cead28b-f9ac86032e-pmyal8bs4", 12), ds(12, "0.0000", 0), oaSpare(0, "0.0000", 0, 0, 0),
    head("brain-exam-main-cead28b-f9ac86032e-rmyalf8lt", 227), ds(225, "0.5914", 2), oaSpare(0, "0.0000", 0, 0, 0),
    head("brain-exam-main-cead28b-f9ac86032e-rmyam0mia", 106), ds(104, "0.1872", 2), oaSpare(0, "0.0000", 0, 0, 0),
  ].join("\n"),
  "vo2008-on-1230": [head("brain-exam-vo2008-on-1230", 55), ds(53, "0.1447", 2), oaSpare(0, "0.0000", 0, 0, 0)].join("\n"),
  "vo2008-off-1230": [head("brain-exam-vo2008-off-1230", 56), ds(54, "0.1794", 2), oaSpare(0, "0.0000", 0, 0, 0)].join("\n"),
  "rf1771-on-1230": [head("brain-exam-rf1771-on-1230", 207), ds(205, "0.7049", 2)].join("\n"),
  "rf1771-off-1230": [head("brain-exam-rf1771-off-1230", 212), ds(210, "0.7152", 2)].join("\n"),
  "q003r-on-1230": [
    "=== 2026-12-30T17:03:17.486Z npx tsx --env-file=.env.local scripts/brain-exam.ts --label=q003r-on-1230 --conv=auto --repeat=3 --stage=brain --order=as-is --only=q003 ===",
    head("brain-exam-q003r-on-1230", 18), ds(18, "0.0781", 0),
  ].join("\n"),
  "q003r-off-1230": [head("brain-exam-q003r-off-1230", 17), ds(17, "0.0263", 0)].join("\n"),
};
/** 12/30 の晩に係が書いた usd（results/<label>.json・exam_runs の cost_usd と同じ）と、新しく書く usdOpenai（out.log の「うち OpenAI」の計） */
const REAL: Record<string, { usd: string; usdOpenai: string | null }> = {
  "fit-2026-12-30-oa": { usd: "$1.452", usdOpenai: "$1.452" }, "fit-p1-2026-12-30-oa-r2": { usd: "$0.602", usdOpenai: "$0.602" },
  "frs-oa-2026-12-29": { usd: "$4.696", usdOpenai: "$4.301" }, "nmk1890s-on-1230": { usd: "$0.997", usdOpenai: "$0.908" }, "nmk1890s-off-1230": { usd: "$1.744", usdOpenai: "$1.638" },
  "rt-on-1230": { usd: "$3.515", usdOpenai: "$0.358" }, "rt-main-1230": { usd: "$2.606", usdOpenai: "$0.312" },
  "night-base-2026-12-30": { usd: "$1.391", usdOpenai: null }, "vo2008-on-1230": { usd: "$0.145", usdOpenai: null }, "vo2008-off-1230": { usd: "$0.179", usdOpenai: null },
  "rf1771-on-1230": { usd: "$0.705", usdOpenai: null }, "rf1771-off-1230": { usd: "$0.715", usdOpenai: null }, "q003r-on-1230": { usd: "$0.078", usdOpenai: null }, "q003r-off-1230": { usd: "$0.026", usdOpenai: null },
};

// ─── 1. 読み（out.log → usd・usdOpenai）───
for (const [label, out] of Object.entries(OUT)) {
  const got = examOutUsdOf(out), want = REAL[label];
  ok(`読み ${label}: usd は係が 12/30 に書いた額と同じ・usdOpenai は「うち OpenAI」の計`, got.usd === want.usd && got.usdOpenai === want.usdOpenai, JSON.stringify(got));
  const old = oldSummarizeUsd(out);
  ok(`読み ${label}: 前の形（summarize の2行）と1字も同じ`, old.usd === got.usd && old.usdOpenai === got.usdOpenai, JSON.stringify({ old, got }));
}
ok("読み: 12/30 の晩の cmd 14本の usd の計は exam_runs の計 $18.851", near(Object.values(REAL).reduce((a, r) => a + Number(r.usd.slice(1)), 0), 18.851));
{
  const odd = [
    "", "費用は無い", ds(5, "1.2.3", 0), "  Claude 3回 $0.9000／DeepSeek・Jev 等 0回 $0.0000／止めた 0回",
    "  うち OpenAI 回 $0.5000（回数なし）", `${ds(2, "0.1000", 0)}\n  うち OpenAI 2回 $0.10`, `${ds(1, "0.0004", 0)}\n${oaSpare(1, "0.0004", 1, 0, 0)}`,
  ];
  for (const s of odd) { const a = examOutUsdOf(s), b = oldSummarizeUsd(s); ok(`読み（崩れた行）: 前の形と同じ「${s.slice(0, 24)}」`, a.usd === b.usd && a.usdOpenai === b.usdOpenai, JSON.stringify({ a, b })); }
  ok("読み: 何も無い出力は両方 null", JSON.stringify(examOutUsdOf("")) === JSON.stringify({ usd: null, usdOpenai: null }));
  ok("読み: 数の崩れ（$1.2.3）は数えない（null）", examOutUsdOf(ds(5, "1.2.3", 0)).usd === null);
  ok("読み: Claude の額は usd に入らない（前からの形のまま）", examOutUsdOf("  Claude 3回 $0.9000／DeepSeek・Jev 等 0回 $0.0000／止めた 0回").usd === null);
  ok("読み: 回数の無い OpenAI の行は数えない", examOutUsdOf("  うち OpenAI 回 $0.5000（回数なし）").usdOpenai === null);
  ok("読み: 3桁に丸める（$0.0004 は $0.000 で null にしない＝0 でない額は出す）", examOutUsdOf(`${ds(1, "0.0004", 0)}\n${oaSpare(1, "0.0004", 1, 0, 0)}`).usdOpenai === "$0.000");
}

// ─── 2. 結果の json の形（前＝欄なし・新＝usd の次に usdOpenai）───
const RES_FIT_REAL = '{"label":"fit-2026-12-30-oa","owner":"作業員W2","switch":"","runner":"cmd","cmds":["scripts/fit-loop.ts --run --max-turns=60 --max-usd=1.5"],"codes":[0],"usd":"$1.452","verdict":"流し終えた（採点は依頼者）","at":"2026-12-30T17:11:48.984Z","runHead":"cead28b905684cad847de6653708a9997b473b86"}';
type Res = { usd?: string | number | null; usdOpenai?: string | number | null };
/** 係が書く結果の形（exam-conductor の cmd の finish と同じ欄の順・新は usd の次に usdOpenai） */
const resultOf = (label: string, fresh: boolean): Record<string, unknown> & Res => {
  const s = examOutUsdOf(OUT[label]);
  return { label, owner: "作業員W2", switch: "", runner: "cmd", cmds: ["l"], codes: [0], usd: s.usd, ...(fresh ? { usdOpenai: s.usdOpenai } : {}), verdict: "流し終えた（採点は依頼者）", at: "2026-12-30T17:11:48.984Z" };
};
{
  const real = JSON.parse(RES_FIT_REAL) as Record<string, unknown>;
  const old = resultOf("fit-2026-12-30-oa", false), fresh = resultOf("fit-2026-12-30-oa", true);
  ok("形: 前の結果（12/30 の実物）に usdOpenai の欄は無い", !("usdOpenai" in real) && real.usd === old.usd && real.runner === "cmd");
  ok("形: 新しい結果は usd の次に usdOpenai（ファイルに書くと null も残る）", Object.keys(fresh).indexOf("usdOpenai") === Object.keys(fresh).indexOf("usd") + 1 && JSON.parse(JSON.stringify(resultOf("night-base-2026-12-30", true))).usdOpenai === null);
  ok("形: 欄を足しても usd は同じ（exam_runs の cost_usd は usd だけを読む）", fresh.usd === real.usd);
}

// ─── 3. 数え（晩の上限＝実の払い・OpenAI の晩＝OpenAI の分）: 12/30 の晩の cmd の依頼（env・作った時刻・上限は実物） ───
const oaEnv = { LLM_TEST_MODE: "deepseek-all", EXAM_BRAIN_PROVIDER: "openai" };
const JOBS: QueueJobLite[] = [
  { label: "frs-oa-2026-12-29", createdAt: "2026-12-30T03:01:44.276Z", notBefore: "2026-12-30T04:00:00.000Z", runner: "cmd", capUsd: 5.5, env: { ...oaEnv, EXAM_WRITER_PROVIDER: "openai", EXAM_OPENAI_SPARE: "off", EXAM_PROVIDER_AUTO: "on" }, cmds: ["scripts/full-record-solve-run.ts"] },
  { label: "nmk1890s-off-1230", createdAt: "2026-12-30T03:00:40.942Z", notBefore: "2026-12-30T04:00:00.000Z", runner: "cmd", capUsd: 2, env: { ...oaEnv, EXAM_WRITER_PROVIDER: "openai" }, cmds: ["scripts/brain-exam.ts --label=nmk1890s-off-1230"] },
  { label: "nmk1890s-on-1230", createdAt: "2026-12-30T03:01:14.315Z", notBefore: "2026-12-30T04:00:00.000Z", runner: "cmd", capUsd: 2, env: { ...oaEnv, EXAM_WRITER_PROVIDER: "openai" }, cmds: ["scripts/brain-exam.ts --label=nmk1890s-on-1230"] },
  { label: "vo2008-off-1230", createdAt: "2026-12-30T03:02:26.084Z", notBefore: "2026-12-30T13:00:00.000Z", nightOnly: true, runner: "cmd", capUsd: 0.5, env: { LLM_TEST_MODE: "deepseek-all" }, cmds: ["scripts/brain-exam.ts --label=vo2008-off-1230"] },
  { label: "vo2008-on-1230", createdAt: "2026-12-30T03:02:53.314Z", notBefore: "2026-12-30T13:00:00.000Z", nightOnly: true, runner: "cmd", capUsd: 0.5, env: { LLM_TEST_MODE: "deepseek-all" }, cmds: ["scripts/brain-exam.ts --label=vo2008-on-1230"] },
  { label: "rf1771-off-1230", createdAt: "2026-12-30T03:38:47.258Z", notBefore: "2026-12-30T13:00:00.000Z", nightOnly: true, runner: "cmd", capUsd: 0.9, env: { LLM_TEST_MODE: "deepseek-all", EXAM_OPENAI_SPARE: "off", EXAM_PROVIDER_AUTO: "off" }, cmds: ["scripts/brain-exam.ts --label=rf1771-off-1230"] },
  { label: "rf1771-on-1230", createdAt: "2026-12-30T03:39:14.995Z", notBefore: "2026-12-30T13:00:00.000Z", nightOnly: true, runner: "cmd", capUsd: 0.9, env: { LLM_TEST_MODE: "deepseek-all", EXAM_OPENAI_SPARE: "off", EXAM_PROVIDER_AUTO: "off" }, cmds: ["scripts/brain-exam.ts --label=rf1771-on-1230"] },
  { label: "q003r-off-1230", createdAt: "2026-12-30T03:49:33.350Z", notBefore: "2026-12-30T13:00:00.000Z", nightOnly: true, runner: "cmd", capUsd: 0.15, env: { LLM_TEST_MODE: "deepseek-all", EXAM_OPENAI_SPARE: "off", EXAM_PROVIDER_AUTO: "off" }, cmds: ["scripts/brain-exam.ts --label=q003r-off-1230"] },
  { label: "q003r-on-1230", createdAt: "2026-12-30T03:49:49.407Z", notBefore: "2026-12-30T13:00:00.000Z", nightOnly: true, runner: "cmd", capUsd: 0.15, env: { LLM_TEST_MODE: "deepseek-all", EXAM_OPENAI_SPARE: "off", EXAM_PROVIDER_AUTO: "off" }, cmds: ["scripts/brain-exam.ts --label=q003r-on-1230"] },
  { label: "fit-2026-12-30-oa", createdAt: "2026-12-30T06:37:17.366Z", nightOnly: true, runner: "cmd", capUsd: 1.5, env: oaEnv, cmds: ["scripts/fit-loop.ts --run --max-turns=60 --max-usd=1.5"] },
  { label: "night-base-2026-12-30", createdAt: "2026-12-30T12:00:34.130Z", nightOnly: true, runner: "cmd", capUsd: 12, env: { LLM_TEST_MODE: "deepseek-all" }, cmds: ["scripts/brain-exam.ts --label=night-base-2026-12-30 --baseline=main --baseline-only --stage=brain --repeat=4 --only=q003,q021"] },
  { label: "rt-main-1230", createdAt: "2026-12-30T13:05:05.711Z", nightOnly: true, runner: "cmd", capUsd: 2.98, env: {}, cmds: ["scripts/realmiss-table-run.ts --group=main --label=rt-main-1230 --plan-cap-usd=7"] },
  { label: "fit-p1-2026-12-30-oa-r2", createdAt: "2026-12-30T13:48:13.367Z", nightOnly: true, runner: "cmd", capUsd: 1, env: oaEnv, cmds: ["scripts/fit-loop.ts --run --steps=P0,P1 --max-turns=120 --max-usd=1"] },
  { label: "rt-on-1230", createdAt: "2026-12-30T18:37:28.873Z", nightOnly: true, runner: "cmd", capUsd: 3.5, env: {}, cmds: ["scripts/realmiss-table-run.ts --group=on --label=rt-on-1230 --main=rt-main-1230"] },
];
const ON = { unitUsd: 0.03, draftUnitUsd: 0.035, cmdOn: true };
const NOW = Date.parse("2026-12-31T02:30:00Z"); // 12/31 11:30 JST＝まだ 12/30 の晩（12時まで）
/** 係の数え（exam-conductor の nightJobsForBudget・openaiJobsForBudget と同じ道）: 済んだ依頼の結果の json を読んで1行ずつ */
const countOf = (fresh: boolean) => {
  const night: NightJob[] = [], oa: NightJob[] = [];
  for (const j of JOBS) {
    const res = resultOf(j.label, fresh);
    const realRes = realPartUsd(res.usd, res.usdOpenai);
    const a = nightJobOf(j, "done", realRes, { ...ON, realSplit: resultHasOpenaiSplit(res) }); if (a) night.push(a);
    const b = openaiNightJobOf(j, "done", res); if (b) oa.push(b);
  }
  const one = (xs: NightJob[], label: string) => xs.find((x) => x.label === label)?.usd ?? null;
  return { night, oa, one, nightUsd: nightBudgetGate(night, 0, NOW, 10).usedUsd, oaUsd: nightBudgetGate(oa, 0, NOW, 10).usedUsd };
};
{
  const before = countOf(false), after = countOf(true);
  ok("数え: 14本とも 12/30 の晩に入る", before.night.length === 14 && JOBS.every((j) => before.night.some((x) => x.label === j.label)));
  // 前の結果（欄なし）＝今まで通り
  ok("前の結果: 余りの道の DeepSeek の依頼は usd の全部を晩の上限に（rt-on $3.515）・OpenAI の晩に入らない", near(before.one(before.night, "rt-on-1230"), 3.515) && before.one(before.oa, "rt-on-1230") === null);
  ok("前の結果: OpenAI の目は晩の上限に 0・OpenAI の晩に usd の全部（frs-oa $4.696＝判定の DeepSeek も入る多めの側）", before.one(before.night, "frs-oa-2026-12-29") === 0 && near(before.one(before.oa, "frs-oa-2026-12-29"), 4.696));
  ok("前の結果: 晩の上限の計 $9.36・OpenAI の晩の計 $9.491", near(before.nightUsd, 9.36) && near(before.oaUsd, 9.491), `${before.nightUsd} ${before.oaUsd}`);
  // 新しい結果（usdOpenai あり）＝分けて数える
  ok("新しい結果: rt-on は晩の上限に実の払い $3.157（$3.515−$0.358）・OpenAI の晩に $0.358", near(after.one(after.night, "rt-on-1230"), 3.157) && near(after.one(after.oa, "rt-on-1230"), 0.358));
  ok("新しい結果: rt-main は晩の上限に $2.294・OpenAI の晩に $0.312", near(after.one(after.night, "rt-main-1230"), 2.294) && near(after.one(after.oa, "rt-main-1230"), 0.312));
  ok("新しい結果: frs-oa は OpenAI の晩に OpenAI の分 $4.301（usd でない）", near(after.one(after.oa, "frs-oa-2026-12-29"), 4.301));
  ok("新しい結果: fit（全部 OpenAI）は前と同じ（晩の上限 0・OpenAI の晩 $1.452）", after.one(after.night, "fit-2026-12-30-oa") === 0 && near(after.one(after.oa, "fit-2026-12-30-oa"), 1.452));
  ok("新しい結果: OpenAI を使っていない依頼（usdOpenai が null）は前と同じ", ["night-base-2026-12-30", "vo2008-on-1230", "rf1771-off-1230", "q003r-on-1230"].every((l) => after.one(after.night, l) === before.one(before.night, l) && after.one(after.oa, l) === null && before.one(before.oa, l) === null));
  ok("新しい結果: OpenAI の目は判定の DeepSeek 等の実の払いを晩の上限に（frs-oa $0.395・nmk1890s-on $0.089・off $0.106・全部 OpenAI の fit は 0）",
    near(after.one(after.night, "frs-oa-2026-12-29"), 0.395) && near(after.one(after.night, "nmk1890s-on-1230"), 0.089) && near(after.one(after.night, "nmk1890s-off-1230"), 0.106)
    && after.one(after.night, "fit-2026-12-30-oa") === 0 && after.one(after.night, "fit-p1-2026-12-30-oa-r2") === 0);
  ok("新しい結果: 晩の上限の計 $9.28（余りの道の OpenAI $0.67 を抜き、OpenAI の目の判定の分 $0.59 を足す）・OpenAI の晩の計 $9.571（rt の $0.67 を足し、OpenAI の目の判定の分 $0.59 を抜く）", near(after.nightUsd, 9.28) && near(after.oaUsd, 9.571), `${after.nightUsd} ${after.oaUsd}`);
  const sumUsd = Object.values(REAL).reduce((a, r) => a + Number(r.usd.slice(1)), 0);
  ok("新しい結果: どちらの上限にも入らない額も2回数える額も無い（晩の上限＋OpenAI の晩＝usd の計 $18.851）", near(after.nightUsd + after.oaUsd, sumUsd) && near(sumUsd, 18.851), `${after.nightUsd + after.oaUsd}`);
  ok("前の結果も計は同じ（分け方だけが違う＝rt の OpenAI が晩の上限に・OpenAI の目の判定の分が OpenAI の晩に入っていた）", near(before.nightUsd + before.oaUsd, sumUsd), `${before.nightUsd + before.oaUsd}`);
}
{
  // 前の結果（usdOpenai の欄が無い 12/30 までの cmd の結果）は今と同じ扱い: 1本ずつ決まった額で止める
  for (const j of JOBS) {
    const usd = Number(REAL[j.label].usd.slice(1)), isOa = j.env?.EXAM_BRAIN_PROVIDER === "openai";
    const r = resultOf(j.label, false);
    const a = nightJobOf(j, "done", realPartUsd(r.usd, r.usdOpenai), { ...ON, realSplit: resultHasOpenaiSplit(r) })?.usd ?? null, b = openaiNightJobOf(j, "done", r)?.usd ?? null;
    ok(`前の結果 ${j.label}: 今と同じ扱い（OpenAI の目は晩の上限 0・OpenAI の晩に usd の全部／ほかは晩の上限に usd の全部・OpenAI の晩に入らない）`, isOa ? a === 0 && near(b, usd) : near(a, usd) && b === null, `${a} ${b}`);
  }
  const start = nightStartMs(NOW);
  ok("数え: 14本とも流す晩が 12/30 の晩（JST 12/30 12時〜12/31 12時）", countOf(false).night.every((x) => { const t = Date.parse(x.nightAt ?? x.createdAt); return t >= start && t < start + 86_400_000; }));
  const fit = JOBS.find((j) => j.label === "fit-2026-12-30-oa")!;
  ok("結果のファイルが無い済みの OpenAI の依頼は上限（$1.5）・晩の上限は 0", openaiNightJobOf(fit, "done", {})!.usd === 1.5 && nightJobOf(fit, "done", realPartUsd(undefined, undefined), ON)!.usd === 0);
  const rt = JOBS.find((j) => j.label === "rt-on-1230")!;
  ok("結果のファイルが無い済みの DeepSeek の依頼は見込み（依頼の上限 $3.5）・OpenAI の晩に入らない", nightJobOf(rt, "done", realPartUsd(undefined, undefined), ON)!.usd === 3.5 && openaiNightJobOf(rt, "done", {}) === null);
}
// ─── 3b. 分けの欄と、晩の上限の分かれ道（2つ目のコミット・OpenAI の目の cmd の済み: 分けあり＝実の払い／なし＝0）───
{
  ok("分けの欄: 12/30 の実物（欄なし）は false", resultHasOpenaiSplit(JSON.parse(RES_FIT_REAL)) === false);
  ok("分けの欄: null（OpenAI を使っていない）も額も true・{}（結果のファイルが無い）・null・undefined は false",
    resultHasOpenaiSplit(JSON.parse('{"usd":"$1.391","usdOpenai":null}')) && resultHasOpenaiSplit(JSON.parse('{"usd":"$3.515","usdOpenai":"$0.358"}')) // 2026-12-31 統括役（tsc-bundle-1231i）: 結果の json の形で渡す（型に無い欄 usd の字の物は tsc の TS2353）
    && !resultHasOpenaiSplit({}) && !resultHasOpenaiSplit(null) && !resultHasOpenaiSplit(undefined));
  const frs = JOBS.find((j) => j.label === "frs-oa-2026-12-29")!, rt = JOBS.find((j) => j.label === "rt-on-1230")!;
  const S = { ...ON, realSplit: true };
  ok("分かれ道: OpenAI の目の済み＋分けあり＝実の払い・分けなし（印なし／false）＝0（今まで通り）",
    near(nightJobOf(frs, "done", 0.395, S)!.usd, 0.395) && nightJobOf(frs, "done", 0.395, ON)!.usd === 0 && nightJobOf(frs, "done", 0.395, { ...ON, realSplit: false })!.usd === 0);
  ok("分かれ道: まだ・流れている OpenAI の目は分けの印があっても 0（見込みは OpenAI の晩が上限で数える）", nightJobOf(frs, "queued", null, S)!.usd === 0 && nightJobOf(frs, "running", null, S)!.usd === 0);
  ok("分かれ道: 済みでも額の無い OpenAI の目は 0", nightJobOf(frs, "done", null, S)!.usd === 0 && nightJobOf(frs, "done", "", S)!.usd === 0);
  ok("分かれ道: --read-only は分けの印があっても 0", nightJobOf({ ...frs, readOnly: true }, "done", 0.395, S)!.usd === 0);
  ok("分かれ道: OpenAI を名指ししない cmd は分けの印で変わらない",
    JSON.stringify(nightJobOf(rt, "done", 3.157, S)) === JSON.stringify(nightJobOf(rt, "done", 3.157, ON)) && JSON.stringify(nightJobOf(rt, "queued", null, S)) === JSON.stringify(nightJobOf(rt, "queued", null, ON)));
  const be: QueueJobLite = { label: "b", createdAt: "2026-12-30T13:00:00Z", only: "q1,q2", repeat: 2, planUsd: 0.54 };
  const beOa: QueueJobLite = { ...be, env: { EXAM_BRAIN_PROVIDER: "openai" }, stage: "brain" };
  const sts: Array<"done" | "queued"> = ["done", "queued"];
  ok("分かれ道: brain-exam の依頼は分けの印で変わらない（brain-exam の数えは触らない・係がすべて OpenAI の物は 0 のまま）",
    [be, beOa].every((j) => sts.every((st) => JSON.stringify(nightJobOf(j, st, st === "done" ? "$1.20" : null, S)) === JSON.stringify(nightJobOf(j, st, st === "done" ? "$1.20" : null, ON))))
    && nightJobOf(beOa, "done", "$1.20", S)!.usd === 0 && near(nightJobOf(be, "done", "$1.20", S)!.usd, 1.2));
}

// ─── 4. 配線（exam-conductor.ts の文）───
{
  const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8").replace(/\r\n/g, "\n");
  const sumI = src.indexOf("function summarize(out: string)"), sumK = src.indexOf("\n}\n", sumI);
  const sum = src.slice(sumI, sumK);
  ok("配線: summarize は lib の読み（examOutUsdOf）を使い、usd と usdOpenai をそのまま返す", sumI > 0 && sum.includes("const cost = examOutUsdOf(out);") && sum.includes("usd: cost.usd, usdOpenai: cost.usdOpenai };"));
  ok("配線: 係の文に費用の読みの正規表現が残っていない（読みは1か所）", !src.includes("matchAll(/DeepSeek・Jev 等") && !src.includes("matchAll(/うち OpenAI"));
  ok("配線: examOutUsdOf を exam-cost-gate から読む", /import \{ examRefusalOf, examOutUsdOf, [^\n]*\} from "\.\/lib\/exam-cost-gate";/.test(src));
  const ci = src.indexOf('    if (j.runner === "cmd") {\n      log(`流す: ${j.label}'), ck = src.indexOf("      return;\n    }\n", ci);
  const cmd = src.slice(ci, ck);
  ok("配線: cmd の係は out.log 全体を summarize で読み（usd と同じ出所）、結果に usd の次に usdOpenai を書く", ci > 0 && ck > ci
    && cmd.includes('const s = summarize(readFileSync(outFile, "utf8"));')
    && cmd.includes('finish(j, { label: j.label, owner: j.owner, switch: j.switch, runner: "cmd", cmds: j.cmds, codes, usd: s.usd, usdOpenai: s.usdOpenai, verdict,')
    && cmd.indexOf("const s = summarize(") < cmd.indexOf("usdOpenai: s.usdOpenai"));
  ok("配線: brain-exam の係の結果は今まで通り summarize の全部を広げる（...s）", src.includes("code, early, ...s, worseSure: sw?.sure ?? null,"));
  ok("配線: 晩の上限は済んだ結果の usd から usdOpenai を引いて数える（realPartUsd）", src.includes("const realRes = done ? realPartUsd(res.usd, res.usdOpenai) : null;"));
  ok("配線: 晩の上限は済んだ結果に分けの欄がある時だけ OpenAI の目の実の払いを数える（realSplit）",
    src.includes("cmdOn, realSplit: done && resultHasOpenaiSplit(res) });") && /import \{ examRefusalOf, examOutUsdOf, resultHasOpenaiSplit, [^\n]*\} from "\.\/lib\/exam-cost-gate";/.test(src));
  // 2027-01-01 作業員W1（台帳 #2192）: 4つ目の引数（済んで額が両方読めない依頼が係の out.log で「0 と読めた」か）を足した呼び方に合わせた（試験は exam-openai-zero-read）
  ok("配線: OpenAI の晩は済んだ結果（usd・usdOpenai）をそのまま渡す", src.includes("const res = done ? readJson<{ usd?: string | number; usdOpenai?: string | number | null }>(join(RES, `${j.label}.json`), {}) : null;")
    && src.includes("const nj = openaiNightJobOf({ ...(j as unknown as QueueJobLite), createdAt: createdAtIso(j.createdAt as unknown) }, st, res, done && doneZeroReadAt(j.label, res, j));"));
}

console.log(`exam-cmd-usd-openai ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
