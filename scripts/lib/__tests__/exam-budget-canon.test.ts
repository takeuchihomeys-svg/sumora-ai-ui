// 試験の費用の上限の正本（scripts/lib/exam-budget-canon.ts）と、それを読む道（係の OpenAI の晩・余りの関所・枠の読み）の試験（LLM も DB も使わない）
// 2026-12-28 統括役（台帳 #1953・竹内さんの決め d2c52b34「試験のopenai１日１０ドルまで　deepsheekも１日１０ドルまで」）
// 実行: npx tsx scripts/lib/__tests__/exam-budget-canon.test.ts（全 PASS で exit 0）
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXAM_BUDGET_KB, EXAM_OPENAI_DAILY_CAP_USD, EXAM_DEEPSEEK_DAILY_CAP_USD, OPENAI_MONTH_ALLOWANCE_USD, OPENAI_MONTH_RESET_DAY, examOpenaiNightCapUsd } from "../exam-budget-canon";
import { nightCapUsd, nightBudgetGate, isOpenaiNightJob, openaiNightJobOf, openaiCapMissing, openaiQueuedTonightUsd, CMD_LINE_DEFAULT_USD, type NightJob, type QueueJobLite } from "../exam-cost-gate";
import { dailyCapUsd } from "../exam-brain";
import { spareAllowanceOf, openaiQueuedUsdNow } from "../exam-openai-spare-read";
import { decideExamSpare, type SpareFacts } from "../exam-openai-spare";

let fail = 0, pass = 0;
function ok(name: string, cond: boolean, detail = "") { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } }
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
const jst = (s: string) => Date.parse(`${s}+09:00`);
const iso = (ms: number) => new Date(ms).toISOString();

// ─── 正本の数 ───
ok("正本: OpenAI 1日 $10・DeepSeek 1日 $10・月の枠 $500・10日区切り・KB d2c52b34",
  EXAM_OPENAI_DAILY_CAP_USD === 10 && EXAM_DEEPSEEK_DAILY_CAP_USD === 10 && OPENAI_MONTH_ALLOWANCE_USD === 500 && OPENAI_MONTH_RESET_DAY === 10 && EXAM_BUDGET_KB === "d2c52b34");
ok("OpenAI の晩の上限: 既定 $10", examOpenaiNightCapUsd({}) === 10);
ok("OpenAI の晩の上限: off／0／none＝上限なし", [ "off", "OFF", "0", "none" ].every((v) => examOpenaiNightCapUsd({ EXAM_OPENAI_NIGHT_CAP_USD: v }) === null));
ok("OpenAI の晩の上限: 数はその額", examOpenaiNightCapUsd({ EXAM_OPENAI_NIGHT_CAP_USD: " 7.5 " }) === 7.5);
ok("OpenAI の晩の上限: 読めない値・負は既定（上げない側）", [ "abc", "-3", "Infinity" ].every((v) => examOpenaiNightCapUsd({ EXAM_OPENAI_NIGHT_CAP_USD: v }) === 10));
ok("DeepSeek の晩の上限（係）と試験のブレインの1日の上限の既定は正本", nightCapUsd({}) === EXAM_DEEPSEEK_DAILY_CAP_USD && dailyCapUsd({}) === EXAM_DEEPSEEK_DAILY_CAP_USD);
ok("DeepSeek の晩の上限: 今まで通り off で無し・数で変える", nightCapUsd({ EXAM_NIGHT_CAP_USD: "off" }) === null && nightCapUsd({ EXAM_NIGHT_CAP_USD: "6" }) === 6);

// ─── OpenAI を使う依頼の見分け ───
const J = (o: Partial<QueueJobLite>): QueueJobLite => ({ label: "x", createdAt: iso(jst("2026-12-28T20:00:00")), ...o });
ok("見分け: brain-exam のブレインが openai", isOpenaiNightJob(J({ env: { EXAM_BRAIN_PROVIDER: "openai" } })));
ok("見分け: brain-exam の書き手だけ openai も OpenAI を使う（混ざりも数える）", isOpenaiNightJob(J({ stage: "draft", env: { EXAM_WRITER_PROVIDER: "OpenAI" } })));
ok("見分け: brain-exam の DeepSeek は使わない", !isOpenaiNightJob(J({ env: { LLM_TEST_MODE: "deepseek-all" } })) && !isOpenaiNightJob(J({})));
ok("見分け: cmd の EXAM_BRAIN_PROVIDER=openai", isOpenaiNightJob(J({ runner: "cmd", env: { EXAM_BRAIN_PROVIDER: "openai" }, cmds: ["scripts/x.ts"] })));
ok("見分け: cmd の --read-only は使わない", !isOpenaiNightJob(J({ runner: "cmd", readOnly: true, env: { EXAM_BRAIN_PROVIDER: "openai" } })));
ok("見分け: tsc 等は数えない", !isOpenaiNightJob(J({ runner: "tsc-remote", env: { EXAM_BRAIN_PROVIDER: "openai" } })));

// ─── 1行の数え ───
{
  const oa = { EXAM_BRAIN_PROVIDER: "openai" };
  const q = openaiNightJobOf(J({ label: "a", runner: "cmd", env: oa, capUsd: 1.6, cmds: ["l1"] }), "queued", null);
  ok("数え: まだの依頼は上限", q != null && q.usd === 1.6 && q.state === "queued" && q.actualUsd === null);
  const nocap = openaiNightJobOf(J({ label: "b", runner: "cmd", env: oa, cmds: ["l1", "l2"] }), "queued", null);
  ok("数え: 上限の無い古い依頼は1行 $2（多めの側）", nocap != null && nocap.usd === 2 * CMD_LINE_DEFAULT_USD);
  const d1 = openaiNightJobOf(J({ label: "c", env: oa, capUsd: 6 }), "done", { usd: "$5.10", usdOpenai: 4.83 });
  ok("数え: 済みは結果の OpenAI の額", d1 != null && near(d1.usd, 4.83) && near(d1.actualUsd ?? -1, 4.83));
  const d2 = openaiNightJobOf(J({ label: "d", env: oa, capUsd: 6 }), "done", { usd: "$1.846" });
  ok("数え: OpenAI の額が無い済みは usd（判定の DeepSeek も入る多めの側）", d2 != null && near(d2.usd, 1.846));
  const d3 = openaiNightJobOf(J({ label: "e", env: oa, capUsd: 12 }), "done", {});
  ok("数え: 結果の無い済み（固まりで済みに移した等）は上限", d3 != null && d3.usd === 12 && d3.actualUsd === null);
  const ds = openaiNightJobOf(J({ label: "f", env: { LLM_TEST_MODE: "deepseek-all" } }), "done", { usd: 2, usdOpenai: 0.7 });
  ok("数え: DeepSeek の依頼も済んだ物の OpenAI の分（余りの道）は数える", ds != null && near(ds.usd, 0.7));
  ok("数え: DeepSeek の依頼で OpenAI の分が無い・まだの物は数えない",
    openaiNightJobOf(J({ label: "g" }), "done", { usd: 2, usdOpenai: 0 }) === null && openaiNightJobOf(J({ label: "h" }), "queued", null) === null);
  const na = openaiNightJobOf(J({ label: "i", env: oa, capUsd: 1, nightOnly: true, createdAt: iso(jst("2026-12-28T10:30:00")) }), "queued", null);
  ok("数え: 流す晩（--night）を持つ", na?.nightAt === iso(jst("2026-12-28T22:00:00")), String(na?.nightAt));
  ok("断り: OpenAI を使う依頼に上限が無い", /--cap-usd が無い/.test(openaiCapMissing(J({ env: oa })) ?? ""));
  ok("断り: 上限があれば・OpenAI を使わなければ断らない", openaiCapMissing(J({ env: oa, capUsd: 2 })) === null && openaiCapMissing(J({})) === null);
}

// ─── 積む時の関所（12/27→28 の晩の形）───
{
  const now = jst("2026-12-28T04:30:00");
  const jobs: NightJob[] = [
    { label: "cat1943-on", createdAt: iso(jst("2026-12-27T23:10:00")), usd: 4.83, state: "done" },
    { label: "frs-oa-2026-12-27-pair", createdAt: iso(jst("2026-12-28T03:48:00")), usd: 1.6, state: "queued" },
    { label: "yesterday", createdAt: iso(jst("2026-12-27T10:00:00")), usd: 40, state: "done" },
  ];
  const go = nightBudgetGate(jobs, 3, now, examOpenaiNightCapUsd({}));
  ok("関所: 今夜の OpenAI $6.43＋この依頼 $3 ≤ $10 は積む（前の晩の分は数えない）", go.go && near(go.usedUsd, 6.43), go.why);
  const no = nightBudgetGate(jobs, 4, now, examOpenaiNightCapUsd({}));
  ok("関所: $6.43＋$4 ＞ $10 は積まない", !no.go, no.why);
  ok("関所: 上限なし（off）は止めない", nightBudgetGate(jobs, 99, now, examOpenaiNightCapUsd({ EXAM_OPENAI_NIGHT_CAP_USD: "off" })).go);
  ok("取り置き: まだ流れていない今夜の物だけ（済み・流れている・次の晩は入れない・同じ名は1回）", near(openaiQueuedTonightUsd([
    ...jobs,
    { label: "running", createdAt: iso(jst("2026-12-28T01:00:00")), usd: 2, state: "running" },
    { label: "next", createdAt: iso(now), nightAt: iso(jst("2026-12-28T22:00:00")), usd: 5, state: "queued" },
    { label: "frs-oa-2026-12-27-pair", createdAt: iso(jst("2026-12-28T03:49:00")), usd: 1.6, state: "queued" },
  ], now), 1.6));
}

// ─── 余りの関所の枠の読み（作業員の shell・remote の係でも枠が分かる）───
{
  const now = jst("2026-12-28T04:30:00");
  const c = spareAllowanceOf({}, {}, now);
  ok("枠: 試験の env も本番の枠の名も無い時は正本（$500・10日）＝「枠が分からない」で止めない", c.allowanceUsd === 500 && c.resetDay === 10 && c.from === "canon", JSON.stringify(c));
  const e = spareAllowanceOf({ EXAM_OPENAI_SPARE_ALLOWANCE_USD: "500" }, {}, now);
  ok("枠: 試験の env の枠で区切りの日が無い時は正本の 10日（コードの既定の暦の月初にしない）", e.from === "exam_env" && e.resetDay === 10, JSON.stringify(e));
  const e2 = spareAllowanceOf({ EXAM_OPENAI_SPARE_ALLOWANCE_USD: "300", EXAM_OPENAI_SPARE_RESET_DAY: "4" }, {}, now);
  ok("枠: 試験の env の枠と区切りの日はそのまま", e2.allowanceUsd === 300 && e2.resetDay === 4 && e2.from === "exam_env");
  const off = spareAllowanceOf({ EXAM_OPENAI_SPARE_ALLOWANCE_USD: "off" }, {}, now);
  ok("枠: off で枠 0（今まで通り回さない）", off.allowanceUsd === 0 && off.from === "none");
  const b = spareAllowanceOf({}, { OPENAI_ALLOWANCE_USD: "400", OPENAI_CREDIT_RESET_DAY: "7" }, now);
  ok("枠: 本番の枠の名がある時はその読み", b.from === "budget_env" && b.allowanceUsd === 400 && b.resetDay === 7, JSON.stringify(b));
}

// ─── 余りの関所: 係の列の OpenAI の依頼の上限を先に取っておく ───
{
  const dir = mkdtempSync(join(tmpdir(), "exam-budget-canon-"));
  try {
    const now = Date.now();
    const at = iso(now - 60_000);
    writeFileSync(join(dir, "a-oa.json"), JSON.stringify({ label: "a-oa", runner: "cmd", createdAt: at, capUsd: 1.6, env: { EXAM_BRAIN_PROVIDER: "openai" }, cmds: ["l"] }));
    writeFileSync(join(dir, "b-ds.json"), JSON.stringify({ label: "b-ds", runner: "cmd", createdAt: at, capUsd: 3, env: { LLM_TEST_MODE: "deepseek-all" }, cmds: ["l"] }));
    writeFileSync(join(dir, "c-run.json.claimed"), JSON.stringify({ label: "c-run", createdAt: at, capUsd: 6, env: { EXAM_BRAIN_PROVIDER: "openai" } }));
    writeFileSync(join(dir, "d-bad.json"), "{");
    writeFileSync(join(dir, "prod-env.json"), JSON.stringify({ label: "x", env: { EXAM_BRAIN_PROVIDER: "openai" } }));
    const q = openaiQueuedUsdNow(now, dir);
    ok("列の取り置き: まだの OpenAI の依頼の上限だけ（DeepSeek・流れている・壊れた・控えのファイルは入れない）", q != null && near(q, 1.6), String(q));
    ok("列の取り置き: 列が読めない時は null（取っておかない）", openaiQueuedUsdNow(now, join(dir, "nai")) === null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const NOW = Date.parse("2026-12-25T01:00:00+09:00");
  const calls = Array.from({ length: 200 }, (_, i) => ({ atMs: NOW - (i + 1) * 3_000_000, usd: i % 2 === 0 ? 0.057 : 0.05 }));
  const base: SpareFacts = {
    nowMs: NOW, periodStartMs: Date.parse("2026-12-10T00:00:00+09:00"), periodEndMs: Date.parse("2027-01-10T00:00:00+09:00"),
    allowanceUsd: 500, stopShare: 0.95, baseUsd: 0, baseAtMs: Date.parse("2026-12-10T00:00:00+09:00"),
    recordedUsd: 53.67, shadowUnrecorded: { n: 1028, lowUsd: 84.68, highUsd: 222.65 }, recorded7dUsd: 30, shadowUnrecorded7d: { n: 478, lowUsd: 39.4, highUsd: 103.5 },
    examCalls7d: calls, examTonightUsd: 2, skipped: null,
  };
  const LOW = { EXAM_OPENAI_SPARE_SHADOW_EST: "low" };
  const d0 = decideExamSpare(base, LOW);
  const d1 = decideExamSpare({ ...base, openaiQueuedUsd: 1.6 }, LOW);
  ok("余りの関所: 今夜の残り＝1日の上限 $10−今夜の分 $2", near(d0.nightLeftUsd, 8), String(d0.nightLeftUsd));
  ok("余りの関所: 係の列のまだの OpenAI の依頼 $1.6 を先に引く", near(d1.nightLeftUsd, 6.4) && d1.maxCalls === Math.floor(6.4 / 0.057 + 1e-9), `${d1.nightLeftUsd} ${d1.maxCalls}`);
  ok("余りの関所: 行に取り置きを書く・無い時は書かない", /係の列でまだ流れていない OpenAI の依頼の上限 \$1\.60 を取っておく/.test(d1.line) && !/係の列で/.test(d0.line));
  ok("余りの関所: 取り置きで今夜の残りが尽きたら回さない", decideExamSpare({ ...base, openaiQueuedUsd: 8 }, LOW).why === "今夜の上限を使い切った");
}

// ─── 配線（係のコードが関所を呼んでいるか・文で見る）───
{
  const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
  ok("配線: brain-exam の積む道で openaiAddGate を呼ぶ", /openaiAddGate\(job\); \/\/ 2026-12-28 統括役（#1953・d2c52b34）\r?\n    \}/.test(src));
  ok("配線: cmd の積む道で openaiAddGate を呼ぶ", /openaiAddGate\(job\); \/\/ 2026-12-28 統括役（#1953・d2c52b34）: cmd の OpenAI の目も/.test(src));
  ok("配線: 夜の2つ目の目は OpenAI の晩に収まる時だけ積む", /const fit = oa\.job \? openaiAddGateOf\(oa\.job as unknown as ExamJob\) : null;/.test(src));
  const fb = readFileSync(join(__dirname, "..", "..", "full-record-solve-build.ts"), "utf8");
  ok("配線: frs の作る台本は余りの関所の読み（枠は正本で分かる）を通す", /loadExamSpareFacts\(sb as never, env, Date\.now\(\)\)/.test(fb));
}

console.log(`${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
