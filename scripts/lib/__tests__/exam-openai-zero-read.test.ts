// scripts/lib/__tests__/exam-openai-zero-read.test.ts — 試験の晩の関所が、費用 0 と読めた済みの依頼を上限・見込みで数えないか（台帳 #2192・2027-01-01 作業員W1）
//   統括役 01/01 03:4x の守り: 「費用の行が無い・読めない」と「0 と読めた」を分ける。0 と読めた時だけ 0 で数え、読めない時は今のまま上限（安全側）。
//   試験に入れる物: 12/31 の晩の列と結果のファイルの形で $6.343 になる例。壊す試しで「0 を null に戻す」「読めない時も 0 にする」の2つが止まること。
//   統括役 01/01 03:5x: 晩の上限（DeepSeek と Claude の $10・nightJobOf）も同じ形なら同じ純関数で直し、試験を両方に付ける。
//   材料＝12/31 の晩（JST 12/31 12時〜01/01 12時）に OpenAI の晩の関所が数えた11本の実物の形: 依頼の名札・作った時刻・流す時刻・上限・OpenAI の名指し、
//   結果の json の欄（usd・usdOpenai・codes/code）、out.log の llm-test-harness の費用の行（額・回数は実物のまま・行の後ろの説明は省いた・会話の文は無い）。
//   晩の上限の例（DeepSeek の brain-exam・cmd）は作り物（12/30 の実物の依頼の形に合わせた）。LLM 0・DB 0。
//   実行: npx tsx scripts/lib/__tests__/exam-openai-zero-read.test.ts（全 PASS で exit 0）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  examOutCostReadOf, doneCodesAllZero, doneZeroReadFor, zeroReadNightJob, examOutUsdOf, openaiNightJobOf, nightJobOf, nightBudgetGate, nightAtMs, nightStartMs, actualRatioOf,
  type NightJob, type QueueJobLite,
} from "../exam-cost-gate";

let pass = 0, fail = 0;
function ok(name: string, cond: boolean, detail = "") { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } }
const near = (a: number | null | undefined, b: number) => a != null && Math.abs(a - b) < 1e-9;

// ─── 費用の行（llm-test-harness の終わりの行の形のまま） ───
const ds = (claudeN: number, claudeUsd: string, n: number, usd: string) => `  Claude ${claudeN}回 $${claudeUsd}／DeepSeek・Jev 等 ${n}回 $${usd}／止めた 0回`;
const oa = (n: number, usd: string) => `  うち OpenAI ${n}回 $${usd}（OpenAI の余りの内・試験の上限とは別・…）`;
const ZERO = [ds(0, "0.0000", 0, "0.0000"), oa(0, "0.0000")].join("\n");

type Res = { usd?: string | number | null; usdOpenai?: string | number | null; codes?: unknown; code?: unknown };
type Row = { job: QueueJobLite; state: "done" | "queued"; res: Res | null; out: string | null };
const oaEnv = { LLM_TEST_MODE: "deepseek-all", EXAM_BRAIN_PROVIDER: "openai" };
const oaBoth = { ...oaEnv, EXAM_WRITER_PROVIDER: "openai" };
// 12/31 の晩に OpenAI の晩の関所が数えた11本（01/01 03:09 JST の時点・列の待ち 3本＋済み 8本）
const NIGHT_1231: Row[] = [
  { state: "queued", res: null, out: null, job: { label: "night-oa-2026-12-31", createdAt: "2026-12-31T12:00:36.841Z", nightOnly: true, runner: "cmd", capUsd: 3, env: oaEnv, cmds: ["scripts/brain-exam.ts --label=night-oa-2026-12-31"] } },
  { state: "queued", res: null, out: null, job: { label: "fit-2026-12-31-auto", createdAt: "2026-12-31T13:03:02.819Z", nightOnly: true, runner: "cmd", capUsd: 0.85, env: oaEnv, cmds: ["scripts/fit-loop.ts --run"] } },
  { state: "queued", res: null, out: null, job: { label: "fin-mindset-gap-near-only-1231-r", createdAt: "2026-12-31T17:45:55.026Z", nightOnly: true, notBefore: "2026-12-31T13:00:00.000Z", capUsd: 0.6, env: oaEnv, only: "q1,q2,q3,q4,q5,q6", repeat: 1 } },
  { state: "done", job: { label: "fin-mindset-gap-near-only-1231", createdAt: "2026-12-30T21:35:46.131Z", nightOnly: true, notBefore: "2026-12-31T13:00:00.000Z", capUsd: 0.6, env: oaEnv, only: "q1,q2,q3,q4,q5,q6", repeat: 1 },
    res: { usd: "$0.214", usdOpenai: "$0.207", code: 0 }, out: [ZERO, "  q1 …（途中の行）", ds(2, "0.0552", 11, "0.2140"), oa(4, "0.2069")].join("\n") },
  { state: "done", job: { label: "fin-aims-after-aix-too-1231", createdAt: "2026-12-30T21:37:27.020Z", nightOnly: true, notBefore: "2026-12-31T13:00:00.000Z", capUsd: 0.6, env: oaEnv, only: "q1,q2,q3,q4", repeat: 1 },
    res: { usd: "$0.161", usdOpenai: "$0.121", code: 0 }, out: [ZERO, ds(11, "0.2308", 15, "0.0931"), oa(2, "0.0713"), ds(1, "0.0273", 12, "0.0675"), oa(1, "0.0501")].join("\n") },
  { state: "done", job: { label: "f60-off-1231", createdAt: "2026-12-31T00:11:32.729Z", notBefore: "2026-12-31T03:05:00.000Z", runner: "cmd", capUsd: 1.2, env: oaBoth, cmds: ["scripts/brain-exam.ts --label=f60-off-1231"] },
    res: { usd: "$1.212", codes: [0] }, out: [ds(0, "0.0000", 70, "1.2116"), oa(19, "1.1644")].join("\n") },
  { state: "done", job: { label: "f60-on-1231", createdAt: "2026-12-31T00:12:02.132Z", notBefore: "2026-12-31T03:05:00.000Z", runner: "cmd", capUsd: 1.2, env: oaBoth, cmds: ["scripts/brain-exam.ts --label=f60-on-1231"] },
    res: { usd: "$0.353", codes: [0] }, out: [ds(0, "0.0000", 42, "0.3530"), oa(6, "0.3266")].join("\n") },
  // 0 と読めた4本（結果の json は usd null・usdOpenai の欄なし＝12/31 の cmd の結果の形・out.log は「0回 $0.0000」）
  ...([["shd1231-off", "2026-12-31T00:48:16.825Z", 1.2], ["shd1231-bp", "2026-12-31T00:48:40.964Z", 0.6], ["shd1231-bare", "2026-12-31T00:49:01.877Z", 0.6], ["shd1231-img", "2026-12-31T00:49:22.523Z", 0.6]] as const).map(([label, createdAt, capUsd]): Row => ({
    state: "done", res: { usd: null, codes: [0] }, out: ["=== テスト「brain-exam」 試行錯誤（全部 DeepSeek・Claude は止める） ===", ZERO].join("\n"),
    job: { label, createdAt, notBefore: "2026-12-31T03:10:00.000Z", runner: "cmd", capUsd, env: oaBoth, cmds: [`scripts/brain-exam.ts --label=${label}`] },
  })),
];
const NOW = Date.parse("2026-12-31T18:09:28Z"); // 01/01 03:09 JST＝関所が「晩の合計 $9.34」で se1964oa（上限 $2）を断った時
/** 係の呼び方（exam-conductor.doneZeroReadAt と同じ: 流す晩は nightAtMs・読むのは out.log）。calls は out.log を読んだ回数 */
const zeroOf = (r: Row, calls?: { n: number }) => r.state === "done" && doneZeroReadFor(r.res, nightAtMs(r.job), NOW, () => { if (calls) calls.n++; return r.out; });
/** OpenAI の晩の数え（exam-conductor.openaiJobsForBudget と同じ道）: withZero＝#2192 の後／前 */
const oaCountOf = (rows: Row[], withZero: boolean, calls?: { n: number }) => {
  const xs: NightJob[] = [];
  for (const r of rows) { const nj = openaiNightJobOf(r.job, r.state, r.res, withZero ? zeroOf(r, calls) : undefined); if (nj) xs.push(nj); }
  return { xs, one: (label: string) => xs.find((x) => x.label === label) ?? null, used: nightBudgetGate(xs, 0, NOW, 10).usedUsd };
};
const ON = { unitUsd: 0.03, draftUnitUsd: 0.035, cmdOn: true };
/** 晩の上限の数え（exam-conductor.nightJobsForBudget と同じ道: 済みの額は usd−usdOpenai〈ここでは usd だけの依頼〉→ nightJobOf → zeroReadNightJob） */
const dsCountOf = (rows: Row[], withZero: boolean, calls?: { n: number }) => {
  const xs: NightJob[] = [];
  for (const r of rows) {
    const realRes = r.state === "done" ? (r.res?.usd ?? null) : null;
    const nj0 = nightJobOf(r.job, r.state, realRes, { ...ON, realSplit: r.state === "done" && r.res != null && r.res.usdOpenai !== undefined });
    const nj = withZero ? zeroReadNightJob(nj0, r.state === "done" && realRes == null && zeroOf(r, calls)) : nj0;
    if (nj) xs.push(nj);
  }
  return { xs, one: (label: string) => xs.find((x) => x.label === label) ?? null, used: nightBudgetGate(xs, 0, NOW, 10).usedUsd };
};

// ─── 1. out.log の読み（純関数）───
{
  const z = examOutCostReadOf(ZERO);
  ok("読み: 「0回 $0.0000」の行は読めて計 0（うち OpenAI も 0）", z.read && z.usd === 0 && z.usdOpenai === 0, JSON.stringify(z));
  const f = examOutCostReadOf(NIGHT_1231.find((r) => r.job.label === "f60-off-1231")!.out);
  ok("読み: f60-off の行は計 $1.2116・うち OpenAI $1.1644（丸めない）", f.read && near(f.usd, 1.2116) && near(f.usdOpenai, 1.1644), JSON.stringify(f));
  const m = examOutCostReadOf(NIGHT_1231.find((r) => r.job.label === "fin-aims-after-aix-too-1231")!.out);
  ok("読み: 脚が3つ（前の回の分も足される out.log）は全部の計（$0.1606・うち OpenAI $0.1214）", m.read && near(m.usd, 0.1606) && near(m.usdOpenai, 0.1214), JSON.stringify(m));
  const bad: Array<[string, string | null]> = [["空", ""], ["null", null], ["費用の行が無い（落ちて終わった）", "=== テスト「brain-exam」 ===\nError: something"], ["Claude だけの行（DeepSeek の行の形でない）", "  Claude 3回 $0.9000"],
    ["うち OpenAI だけ（DeepSeek の行が無い）", oa(0, "0.0000")], ["額の崩れ（$0.0.0）", ds(0, "0.0000", 0, "0.0.0")], ["うち OpenAI の額の崩れ", [ds(0, "0.0000", 0, "0.0000"), "  うち OpenAI 0回 $0.0.0（…）"].join("\n")]];
  for (const [name, s] of bad) { const r = examOutCostReadOf(s); ok(`読み: ${name}は読めない（read false）`, r.read === false && r.usd === 0 && r.usdOpenai === 0, JSON.stringify(r)); }
  ok("読み: examOutUsdOf（結果の json の欄の読み）は変えていない＝0 と読めた out.log も両方 null のまま", JSON.stringify(examOutUsdOf(ZERO)) === JSON.stringify({ usd: null, usdOpenai: null }));
}
// ─── 2. 終わりの番号・「0 と読めた」の決め ───
{
  const T: Array<[string, Res | null, boolean]> = [
    ["cmd の codes [0]", { codes: [0] }, true], ["cmd の codes [0,0]", { codes: [0, 0] }, true], ["cmd の codes [0,1]（落ちた脚）", { codes: [0, 1] }, false], ["cmd の codes []", { codes: [] }, false],
    ["brain-exam の code 0", { code: 0 }, true], ["brain-exam の code 1", { code: 1 }, false], ["番号が無い", {}, false], ["null の番号", { code: null }, false], ["結果が無い", null, false],
    ["codes [0] と code 1", { codes: [0], code: 1 }, false], ["codes の字 \"0\"", { codes: ["0"] }, false],
  ];
  for (const [name, res, want] of T) ok(`番号: ${name} → ${want}`, doneCodesAllZero(res) === want);
  const at = Date.parse("2026-12-31T03:10:00.000Z"), calls = { n: 0 };
  const rd = (s: string | null) => () => { calls.n++; return s; };
  ok("決め: 額が両方読めない・番号 0・今の晩・0 の行 → true", doneZeroReadFor({ usd: null, codes: [0] }, at, NOW, rd(ZERO)) === true);
  ok("決め: 額のある行 → false", doneZeroReadFor({ usd: null, codes: [0] }, at, NOW, rd(ds(0, "0.0000", 3, "0.0100"))) === false);
  ok("決め: out.log が無い（null）→ false", doneZeroReadFor({ usd: null, codes: [0] }, at, NOW, rd(null)) === false);
  ok("決め: 前の晩（12/30 の晩）も読む → true", doneZeroReadFor({ usd: null, codes: [0] }, nightStartMs(NOW) - 3600_000, NOW, rd(ZERO)) === true);
  const n0 = calls.n;
  ok("決め: 結果の json に額（$0.500）→ false・読まない", doneZeroReadFor({ usd: "$0.500", codes: [0] }, at, NOW, rd(ZERO)) === false);
  ok("決め: usdOpenai だけ額 → false・読まない", doneZeroReadFor({ usd: null, usdOpenai: "$0.100", codes: [0] }, at, NOW, rd(ZERO)) === false);
  ok("決め: 番号 1 → false・読まない（落ちた脚の費用が行に出ていない恐れ）", doneZeroReadFor({ usd: null, codes: [1] }, at, NOW, rd(ZERO)) === false);
  ok("決め: 2晩より前（前の晩の始まりより前）→ false・読まない（関所は数えない晩）", doneZeroReadFor({ usd: null, codes: [0] }, nightStartMs(NOW) - 86_400_000 - 1, NOW, rd(ZERO)) === false);
  ok("決め: 流す晩が読めない（NaN）→ false・読まない", doneZeroReadFor({ usd: null, codes: [0] }, NaN, NOW, rd(ZERO)) === false);
  ok("決め: 結果が無い（null）→ false・読まない", doneZeroReadFor(null, at, NOW, rd(ZERO)) === false);
  ok("決め: 上の6つは out.log を1回も読まない", calls.n === n0, `${calls.n - n0}`);
}
// ─── 3. 12/31 の晩の列と結果のファイルの形（OpenAI の晩）: 前 $9.343 → 後 $6.343 ───
{
  const before = oaCountOf(NIGHT_1231, false), calls = { n: 0 }, after = oaCountOf(NIGHT_1231, true, calls);
  ok("OpenAI の晩: 11本とも 12/31 の晩に入る（前も後も）", before.xs.length === 11 && after.xs.length === 11);
  ok("OpenAI の晩: 前（0 と読めたかを見ない）は $9.343＝関所が 01/01 03:09 に出した額", near(before.used, 9.343), String(before.used));
  ok("OpenAI の晩: 後（0 と読めた4本を 0）は $6.343", near(after.used, 6.343), String(after.used));
  ok("OpenAI の晩: 違いは shd1231 の4本の上限 $3.00 だけ（4本は usd 0・actualUsd 0）", near(before.used - after.used, 3)
    && ["shd1231-off", "shd1231-bp", "shd1231-bare", "shd1231-img"].every((l) => after.one(l)!.usd === 0 && after.one(l)!.actualUsd === 0 && before.one(l)!.actualUsd === null));
  ok("OpenAI の晩: 実費の読める4本は前と同じ額（usdOpenai→usd の多めの側のまま・f60 は欄が無いので usd の全部）",
    ["fin-mindset-gap-near-only-1231", "fin-aims-after-aix-too-1231", "f60-off-1231", "f60-on-1231"].every((l) => after.one(l)!.usd === before.one(l)!.usd)
    && near(after.one("fin-mindset-gap-near-only-1231")!.usd, 0.207) && near(after.one("f60-off-1231")!.usd, 1.212));
  ok("OpenAI の晩: まだの3本は上限のまま（$3＋$0.85＋$0.6）", near(after.one("night-oa-2026-12-31")!.usd, 3) && near(after.one("fit-2026-12-31-auto")!.usd, 0.85) && near(after.one("fin-mindset-gap-near-only-1231-r")!.usd, 0.6));
  ok("OpenAI の晩: out.log を読んだのは額が両方読めない済みの4本だけ（読める額のある済み・まだの依頼は読まない）", calls.n === 4, String(calls.n));
  const g0 = nightBudgetGate(before.xs, 2, NOW, 10), g1 = nightBudgetGate(after.xs, 2, NOW, 10);
  ok("関所: 上限 $2 の依頼は 前＝断る（$9.343＋$2）・後＝積める（$8.343 ≤ $10）", !g0.go && g1.go, `${g0.why} / ${g1.why}`);
}
// ─── 4. 晩の上限（DeepSeek と Claude の $10・nightJobOf）も同じ形 ───
{
  // 12/31 の晩の実物: 0 と読めた4本は OpenAI の目（cmd）＝晩の上限には前から 0（変わらない）
  const real = dsCountOf(NIGHT_1231.filter((r) => r.job.label.startsWith("shd1231")), true), real0 = dsCountOf(NIGHT_1231.filter((r) => r.job.label.startsWith("shd1231")), false);
  ok("晩の上限: 12/31 の 0 と読めた4本は OpenAI の目＝前も後も 0", real.xs.length === 4 && real.xs.every((x) => x.usd === 0) && real0.xs.every((x) => x.usd === 0));
  // 作り物（12/30 の実物の依頼の形）: DeepSeek の brain-exam と cmd が、全部録音の再生で費用 0 のまま済んだ晩
  const dsEnv = { LLM_TEST_MODE: "deepseek-all" };
  const be: Row = { state: "done", res: { usd: null, code: 0 }, out: ZERO, job: { label: "vo-replay-off", createdAt: "2026-12-31T03:02:26.084Z", notBefore: "2026-12-31T13:00:00.000Z", nightOnly: true, only: "q1,q2,q3", repeat: 2, planUsd: 0.54, capUsd: 0.9, env: dsEnv } };
  const cmd: Row = { state: "done", res: { usd: null, codes: [0] }, out: ZERO, job: { label: "rf-replay-off", createdAt: "2026-12-31T03:38:47.258Z", notBefore: "2026-12-31T13:00:00.000Z", nightOnly: true, runner: "cmd", capUsd: 0.9, env: dsEnv, cmds: ["scripts/brain-exam.ts --label=rf-replay-off"] } };
  const beCost: Row = { ...be, res: { usd: "$0.312", code: 0 }, out: ds(0, "0.0000", 40, "0.3120"), job: { ...be.job, label: "vo-cost-on" } };
  const beNoLine: Row = { ...be, out: "=== テスト「brain-exam」 ===\nError: boom", job: { ...be.job, label: "vo-noline" } };
  const cmdFail: Row = { ...cmd, res: { usd: null, codes: [0, 1] }, job: { ...cmd.job, label: "rf-fail" } };
  const ro: Row = { ...cmd, job: { ...cmd.job, label: "ro-read", readOnly: true } };
  const rows = [be, cmd, beCost, beNoLine, cmdFail, ro];
  const b = dsCountOf(rows, false), calls = { n: 0 }, a = dsCountOf(rows, true, calls);
  ok("晩の上限: 前は 0 と読めた brain-exam を見込み $0.54・cmd を上限 $0.9 で数えていた", near(b.one("vo-replay-off")!.usd, 0.54) && near(b.one("rf-replay-off")!.usd, 0.9));
  ok("晩の上限: 後は 0 と読めた2本が 0", a.one("vo-replay-off")!.usd === 0 && a.one("rf-replay-off")!.usd === 0);
  ok("晩の上限: actualUsd は null のまま（見込みと実際の比に入れない＝比の数え方は変えない）", a.one("vo-replay-off")!.actualUsd === null && a.one("rf-replay-off")!.actualUsd === null);
  ok("晩の上限: 額の読める済み（$0.312）・行の無い済み（見込み $0.54）・落ちた脚のある済み（上限 $0.9）・読むだけ（0）は前と同じ",
    ["vo-cost-on", "vo-noline", "rf-fail", "ro-read"].every((l) => a.one(l)!.usd === b.one(l)!.usd) && near(a.one("vo-cost-on")!.usd, 0.312) && near(a.one("vo-noline")!.usd, 0.54) && near(a.one("rf-fail")!.usd, 0.9) && a.one("ro-read")!.usd === 0);
  ok("晩の上限: 晩の合計 前 $3.192 → 後 $1.752（0 と読めた2本の $1.44 だけ減る）", near(b.used, 3.192) && near(a.used, 1.752), `${b.used} ${a.used}`);
  ok("晩の上限: out.log を読んだのは額が読めない済みで番号が全部 0 の物だけ（vo-replay-off・rf-replay-off・vo-noline・ro-read の4本）", calls.n === 4, String(calls.n));
  const nextNight = NOW + 86_400_000;
  ok("晩の上限: 見込みと実際の比（actualRatioOf）は前と後で同じ", JSON.stringify(actualRatioOf(a.xs, nextNight)) === JSON.stringify(actualRatioOf(b.xs, nextNight)));
  ok("晩の上限: zeroReadNightJob は まだ・流れ中・actualUsd のある行・null を変えない",
    zeroReadNightJob(null, true) === null && zeroReadNightJob({ label: "q", createdAt: "x", usd: 1, state: "queued", planUsd: null, actualUsd: null }, true)!.usd === 1
    && zeroReadNightJob({ label: "r", createdAt: "x", usd: 1, state: "running", planUsd: null, actualUsd: null }, true)!.usd === 1
    && zeroReadNightJob({ label: "d", createdAt: "x", usd: 0.4, state: "done", planUsd: 0.5, actualUsd: 0.4 }, true)!.usd === 0.4
    && zeroReadNightJob({ label: "z", createdAt: "x", usd: 0.9, state: "done", planUsd: null, actualUsd: null }, false)!.usd === 0.9);
}
// ─── 5. 読めない時は今まで通り上限（安全側）───
{
  const shd = NIGHT_1231.find((r) => r.job.label === "shd1231-off")!;
  const one = (patch: Partial<Row>) => oaCountOf([{ ...shd, ...patch }], true).one("shd1231-off")!;
  ok("読めない: out.log が無い（null）→ 上限 $1.2", one({ out: null }).usd === 1.2 && one({ out: null }).actualUsd === null);
  ok("読めない: 費用の行が無い（落ちて終わった）→ 上限", one({ out: "=== テスト「brain-exam」 ===\nError: boom" }).usd === 1.2);
  ok("読めない: 額の崩れ → 上限", one({ out: ds(0, "0.0000", 0, "0.0.0") }).usd === 1.2);
  ok("読めない: 終わりの番号が 0 でない（codes [1]）→ 0 の行があっても上限", one({ res: { usd: null, codes: [1] } }).usd === 1.2);
  ok("読めない: 終わりの番号が無い → 上限", one({ res: { usd: null } }).usd === 1.2);
  ok("読めない: 結果のファイルが無い（{}）→ 上限", one({ res: {} }).usd === 1.2);
  ok("読めない: 行に額があるのに結果の json が null（食い違い）→ 上限（0 と読めたのではない）", one({ out: [ds(0, "0.0000", 5, "0.0400"), oa(2, "0.0300")].join("\n") }).usd === 1.2);
  ok("前の呼び方（4つ目を渡さない）は今まで通り上限", openaiNightJobOf(shd.job, "done", shd.res)!.usd === 1.2);
  const noCap = { ...shd.job, capUsd: undefined, cmds: ["a", "b"] };
  ok("上限の無い古い依頼: 読めない時は今まで通り1行 $2（2行で $4）・0 と読めれば 0", openaiNightJobOf(noCap, "done", shd.res, false)!.usd === 4 && openaiNightJobOf(noCap, "done", shd.res, true)!.usd === 0);
  ok("まだ・流れ中は zeroRead が true でも上限（済みだけを 0 にする）", openaiNightJobOf(shd.job, "queued", null, true)!.usd === 1.2 && openaiNightJobOf(shd.job, "running", null, true)!.usd === 1.2);
  ok("額の読める済みは zeroRead が true でも額のまま（$0.500）", openaiNightJobOf(shd.job, "done", { usd: "$0.500" }, true)!.usd === 0.5);
  const ds0: QueueJobLite = { label: "rf-off", createdAt: "2026-12-31T13:00:00.000Z", runner: "cmd", capUsd: 0.9, env: { LLM_TEST_MODE: "deepseek-all" }, cmds: ["x"] };
  ok("OpenAI を使わない依頼は OpenAI の晩では今まで通り（0 と読めても数えない・額のある余りの道は額）", openaiNightJobOf(ds0, "done", { usd: null }, true) === null
    && near(openaiNightJobOf(ds0, "done", { usd: "$0.700", usdOpenai: "$0.300" }, true)!.usd, 0.3));
}
// ─── 6. 配線（exam-conductor.ts の文）───
{
  const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8").replace(/\r\n/g, "\n");
  const hi = src.indexOf("function doneZeroReadAt("), hk = src.indexOf("\n}\n", hi), helper = src.slice(hi, hk);
  ok("配線: 係の決め（doneZeroReadAt）は流す晩を nightAtMs で出し、results/<label>.out.log を読む関数を doneZeroReadFor に渡す", hi > 0
    && helper.includes("const nightAt = nightAtMs({ createdAt: createdAtIso(job.createdAt), notBefore: job.notBefore ?? null, nightOnly: job.nightOnly ?? null });")
    && helper.includes("return doneZeroReadFor(res, nightAt, Date.now(), () => { try { return readFileSync(join(RES, `${label}.out.log`), \"utf8\"); } catch { return null; } });"));
  ok("配線: OpenAI の晩は済んだ物だけ係の決めを渡す", src.includes("}, st, res, done && doneZeroReadAt(j.label, res, j));"));
  ok("配線: 晩の上限は nightJobOf の行に zeroReadNightJob を当てて積む（nightJobOf の呼び方は前のまま）", src.includes("const njz = zeroReadNightJob(nj, done && realRes == null && doneZeroReadAt(j.label, res, j));\n      if (njz) out.push(njz);")
    && src.includes("const nj = nightJobOf({ ...j, createdAt: createdAtIso(j.createdAt as unknown) }, st, realRes, { unitUsd: BRAIN_USD_PER_REP, draftUnitUsd: DRAFT_USD_PER_REP, cmdOn, realSplit: done && resultHasOpenaiSplit(res) });"));
  ok("配線: 呼ぶ所は各1か所（openaiNightJobOf・nightJobOf・zeroReadNightJob・doneZeroReadAt は2か所）",
    (src.match(/openaiNightJobOf\(/g) ?? []).length === 1 && (src.match(/ nightJobOf\(/g) ?? []).length === 1 && (src.match(/zeroReadNightJob\(/g) ?? []).length === 1 && (src.match(/doneZeroReadAt\(j\.label/g) ?? []).length === 2);
}

console.log(`exam-openai-zero-read ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
