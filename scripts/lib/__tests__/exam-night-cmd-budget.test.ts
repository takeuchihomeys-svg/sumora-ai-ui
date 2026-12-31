// scripts/lib/__tests__/exam-night-cmd-budget.test.ts — 晩の上限の関所が runner=cmd の依頼も数えるか（2026-12-24 W2・KB 9e0ef8e5・LLM も DB も使わない）
//   実行: npx tsx scripts/lib/__tests__/exam-night-cmd-budget.test.ts
//   12/23 の晩の列（rt-main-1223・rt-on-1223・夜の基準・夜の2つ目の目・srdc-on-1223b）を同じ形の作り物の値で並べ、
//   今までの数え（cmd を数えない）では入り、新しい数えでは $10 を越える所で止まるかを見る
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { brainExamAllOpenai, cmdLineEstimateUsd, cmdJobPlanUsd, cmdCapMissing, nightJobOf, nightCapCmdOn, nightBudgetGate, nightBudgetGateRatio, budgetUsdOf, CMD_LINE_DEFAULT_USD, NIGHT_BASE_PLAN_RATIO, type NightJob, type QueueJobLite } from "../exam-cost-gate";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const U = { unitUsd: 0.03, draftUnitUsd: 0.035 };
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

// ─── 1本の見込み ───
t("brain-exam の前だけ（--baseline-only）＝問題×回×単価", () => assert.ok(near(cmdLineEstimateUsd("scripts/brain-exam.ts --label=nb --conv=auto --baseline=main --baseline-only --stage=brain --repeat=4 --only=qa1,qa2", U)!, 2 * 4 * 0.03)));
t("brain-exam の前と今（--baseline=main）＝2倍", () => assert.ok(near(cmdLineEstimateUsd("scripts/brain-exam.ts --label=x --baseline=main --repeat=2 --only=qa1,qa2,qa3", U)!, 3 * 2 * 2 * 0.03)));
t("brain-exam の前の控え（--baseline=<ファイル>）は今だけ", () => assert.ok(near(cmdLineEstimateUsd("scripts/brain-exam.ts --label=x --baseline=base-x.json --only=qa1", U)!, 0.03)));
t("下書きの段は下書きの単価・--repeat 無しは1回", () => assert.ok(near(cmdLineEstimateUsd("scripts/brain-exam.ts --label=x --stage=draft --only=qa1,qa2", U)!, 2 * 0.035)));
t("brain-exam で --only が無い（全問・RAG）は見込みを出さない", () => assert.equal(cmdLineEstimateUsd("scripts/brain-exam.ts --label=x --select=rag", U), null));
t("他の台本は行の --cap-usd", () => assert.equal(cmdLineEstimateUsd("scripts/realmiss-table-run.ts --group=on --only=@../../x.txt --cap-usd=1.8", U), 1.8));
t("他の台本で行の上限が無い＝見込みなし", () => assert.equal(cmdLineEstimateUsd("scripts/realmiss-table-run.ts --group=main --label=rt-main-x --plan-cap-usd=10 --groups=2", U), null));
t("引用符の中の空白で切れない（exam-plan.splitCmdArgs と同じ）", () => assert.equal(cmdLineEstimateUsd('scripts/exam-aix-text.ts --qfile="C:/a b/c.json" --cap-usd=0.7', U), 0.7));

// ─── 依頼の見込み ───
t("--read-only は $0", () => assert.deepEqual(cmdJobPlanUsd({ readOnly: true, cmds: ["scripts/x.ts"] }, U), { usd: 0, how: "read_only" }));
t("OpenAI の目は数えない（12/10 の決め・別に数える）", () => assert.deepEqual(cmdJobPlanUsd({ capUsd: 12, env: { EXAM_BRAIN_PROVIDER: "openai" }, cmds: ["scripts/brain-exam.ts --only=qa1,qa2 --repeat=1"] }, U), { usd: 0, how: "openai" }));
t("見込みと依頼の上限の小さい方（1本ずつ）", () => { const p = cmdJobPlanUsd({ capUsd: 0.2, cmds: ["scripts/brain-exam.ts --baseline=main --repeat=2 --only=qa1,qa2,qa3"] }, U); assert.ok(near(p.usd, 0.2)); assert.equal(p.how, "plan"); });
t("上限 $12 の前だけの依頼（2問×4回）は見込み $0.24 で数える（上限の $12 ではない）", () => assert.ok(near(cmdJobPlanUsd({ capUsd: 12, cmds: ["scripts/brain-exam.ts --label=nb --baseline=main --baseline-only --stage=brain --repeat=4 --only=qa1,qa2"] }, U).usd, 0.24)));
t("夜の基準（night-base-<日>）は見込み×0.35（使い回し・7晩の実際は見込みの 0.34 以下）", () => { assert.equal(NIGHT_BASE_PLAN_RATIO, 0.35); assert.ok(near(cmdJobPlanUsd({ label: "night-base-2026-12-23", capUsd: 12, cmds: ["scripts/brain-exam.ts --label=night-base-2026-12-23 --baseline=main --baseline-only --stage=brain --repeat=4 --only=qa1,qa2"] }, U).usd, 0.24 * 0.35)); assert.ok(near(cmdJobPlanUsd({ label: "base-auto-2026-12-23", capUsd: 12, cmds: ["scripts/brain-exam.ts --baseline=main --baseline-only --repeat=4 --only=qa1,qa2"] }, U).usd, 0.24)); });
t("見込みの出ない行は依頼の上限（EXAM_MAX_USD は1本ずつ渡る）", () => assert.deepEqual(cmdJobPlanUsd({ capUsd: 5, cmds: ["scripts/realmiss-table-run.ts --group=main"] }, U), { usd: 5, how: "cap" }));
t("上限も見込みも無い行は1本 $2・2本で $4", () => assert.deepEqual(cmdJobPlanUsd({ cmds: ["scripts/exam-aix-text.ts --a=1", "scripts/exam-aix-text.ts --a=2"] }, U), { usd: 2 * CMD_LINE_DEFAULT_USD, how: "default" }));
t("行の --cap-usd と依頼の上限の小さい方", () => assert.equal(cmdJobPlanUsd({ capUsd: 1, cmds: ["scripts/realmiss-table-run.ts --cap-usd=1.8"] }, U).usd, 1));

// ─── 積む時の断り ───
t("LLM を呼ぶ cmd に上限が無い＝断る", () => assert.ok(cmdCapMissing({ cmds: ["scripts/brain-exam.ts --only=qa1"] })?.includes("--cap-usd")));
t("--read-only は断らない", () => assert.equal(cmdCapMissing({ readOnly: true }), null));
t("上限があれば断らない", () => assert.equal(cmdCapMissing({ capUsd: 1.8 }), null));
t("上限 0 は無いのと同じ", () => assert.notEqual(cmdCapMissing({ capUsd: 0 }), null));
t("止める EXAM_NIGHT_CAP_CMD=off・既定は on", () => { assert.equal(nightCapCmdOn({}), true); assert.equal(nightCapCmdOn({ EXAM_NIGHT_CAP_CMD: "off" }), false); assert.equal(nightCapCmdOn({ EXAM_NIGHT_CAP_CMD: " OFF " }), false); });

// ─── 列の1行 ───
const on = { ...U, cmdOn: true }, off = { ...U, cmdOn: false };
t("tsc の依頼は数えない", () => assert.equal(nightJobOf({ label: "x-tsc", createdAt: "2026-12-23T10:00:00Z", runner: "tsc-remote" }, "queued", null, on), null));
t("cmd を数えない形（off）は今まで通り null", () => assert.equal(nightJobOf({ label: "rt", createdAt: "2026-12-23T10:00:00Z", runner: "cmd", capUsd: 5, cmds: ["scripts/realmiss-table-run.ts"] }, "queued", null, off), null));
t("済んだ cmd は結果の実際の額（$ の文字でも）", () => { const j = nightJobOf({ label: "rt", createdAt: "2026-12-23T10:00:00Z", runner: "cmd", capUsd: 5, cmds: ["scripts/realmiss-table-run.ts"] }, "done", "$2.290", on)!; assert.ok(near(j.usd, 2.29)); assert.equal(j.kind, "cmd"); assert.equal(j.planUsd, null); });
t("済んだ cmd で結果の額が無い（null）は見込み", () => assert.ok(near(nightJobOf({ label: "nb", createdAt: "2026-12-23T12:00:00Z", runner: "cmd", capUsd: 12, cmds: ["scripts/brain-exam.ts --baseline=main --baseline-only --repeat=4 --only=qa1,qa2"] }, "done", null, on)!.usd, 0.24)));
t("済んだ OpenAI の目は実際の額があっても数えない", () => assert.equal(nightJobOf({ label: "oa", createdAt: "2026-12-23T12:00:00Z", runner: "cmd", capUsd: 12, env: { EXAM_BRAIN_PROVIDER: "openai" }, cmds: ["scripts/brain-exam.ts --only=qa1"] }, "done", "$0.428", on)!.usd, 0));
t("brain-exam の行は今まで（budgetUsdOf）と同じ", () => {
  for (const [st, res, plan, cap] of [["queued", null, 0.54, null], ["done", "$0.377", 0.54, null], ["running", null, null, 2], ["done", "", null, null]] as const) {
    const j = nightJobOf({ label: "b", createdAt: "2026-12-23T12:00:00Z", only: "qa1,qa2,qa3", repeat: 2, planUsd: plan, capUsd: cap }, st, res, on)!;
    assert.ok(near(j.usd, budgetUsdOf({ state: st, resultUsd: res, planUsd: plan, capUsd: cap, problems: 3, repeat: 2, unitUsd: 0.03 })));
    assert.equal(j.kind, undefined);
  }
});

// ─── 12/23 の晩の列（作り物の値・同じ形） ───
const night1223: Array<{ job: QueueJobLite; state: "done" | "running" | "queued"; usd?: string | null }> = [
  { job: { label: "rt-main-1223", createdAt: "2026-12-23T04:09:19.580Z", runner: "cmd", capUsd: 5, cmds: ["scripts/realmiss-table-run.ts --group=main --label=rt-main-1223 --plan-cap-usd=10 --groups=2 --repeat-miss=1 --repeat-added=1 --repeat-guard=1"] }, state: "queued" },
  { job: { label: "rt-on-1223", createdAt: "2026-12-23T04:09:23.581Z", runner: "cmd", capUsd: 5, cmds: ["scripts/realmiss-table-run.ts --group=on --label=rt-on-1223 --main=rt-main-1223 --plan-cap-usd=10 --groups=2 --repeat-miss=1 --repeat-added=1 --repeat-guard=1"] }, state: "queued" },
  { job: { label: "night-base-2026-12-23", createdAt: "2026-12-23T12:09:58.100Z", runner: "cmd", capUsd: 12, cmds: ["scripts/brain-exam.ts --label=night-base-2026-12-23 --conv=auto --baseline=main --baseline-only --stage=brain --repeat=4 --only=qa1,qa2"] }, state: "queued" },
  { job: { label: "night-oa-2026-12-23", createdAt: "2026-12-23T12:09:58.100Z", runner: "cmd", capUsd: 12, env: { EXAM_BRAIN_PROVIDER: "openai", EXAM_BRAIN_MODEL: "gpt-x" }, cmds: ["scripts/brain-exam.ts --label=night-oa-2026-12-23 --conv=auto --stage=brain --repeat=1 --only=qa1,qa2"] }, state: "queued" },
];
const ADD_AT = Date.parse("2026-12-23T12:12:42.212Z"); // srdc-on-1223b を積んだ時刻（JST 21:12）
const jobsOf = (o: typeof on) => night1223.map((x) => nightJobOf(x.job, x.state, x.usd ?? null, o)).filter((x): x is NightJob => !!x);
t("12/23 実物の形: 今までの数え（cmd を数えない）は srdc-on-1223b（見込み $0.54）が入った", () => { const g = nightBudgetGate(jobsOf(off), 0.54, ADD_AT, 10); assert.equal(g.go, true); assert.ok(near(g.usedUsd, 0)); });
t("12/23 実物の形: 新しい数えは $5＋$5＋夜の基準 $0.084（OpenAI の目は0）＝ $10.08 で止まる", () => {
  const g = nightBudgetGate(jobsOf(on), 0.54, ADD_AT, 10);
  assert.equal(g.go, false); assert.ok(near(g.usedUsd, 10 + 0.24 * 0.35)); assert.ok(g.why.includes("$10.08") && g.why.includes("$10.00"), g.why);
});
t("12/23 実物の形: rt-on-1223 を積んだ時（rt-main の $5 だけ）は $10 ちょうどで入る（越える所で止める）", () => {
  const rtMainOnly = [nightJobOf(night1223[0].job, "queued", null, on)!];
  const p = cmdJobPlanUsd(night1223[1].job, U);
  assert.equal(p.usd, 5);
  assert.equal(nightBudgetGate(rtMainOnly, p.usd, Date.parse("2026-12-23T04:09:23.581Z"), 10).go, true);
  assert.equal(nightBudgetGate([...rtMainOnly, nightJobOf(night1223[1].job, "queued", null, on)!], 0.01, Date.parse("2026-12-23T04:10:00Z"), 10).go, false);
});
t("12/23 実物の形: rt の2本が済めば実際の額（$2.29＋$4.50）で数え直し、空いた分で入る", () => {
  const done = night1223.map((x, i) => nightJobOf(x.job, i < 2 ? "done" : x.state, i === 0 ? "$2.290" : i === 1 ? "$4.499" : null, on)).filter((x): x is NightJob => !!x);
  const g = nightBudgetGate(done, 0.54, Date.parse("2026-12-23T15:30:00Z"), 10);
  assert.equal(g.go, true); assert.ok(near(g.usedUsd, 2.29 + 4.499 + 0.24 * 0.35));
});
t("前の晩（12時より前に積んだ）cmd は今晩に数えない", () => assert.equal(nightBudgetGate(jobsOf(on), 0.54, Date.parse("2026-12-24T03:30:00Z"), 10).usedUsd, 0));
t("実際の比（EXAM_GATE_ACTUAL_RATIO）は cmd の見込みに掛けない", () => {
  const g = nightBudgetGateRatio([{ label: "c", createdAt: "2026-12-23T04:00:00Z", usd: 5, state: "queued", planUsd: null, actualUsd: null, kind: "cmd" }], 1, Date.parse("2026-12-23T05:00:00Z"), 5.2, 0.5);
  assert.equal(g.go, false); assert.ok(near(g.usedUsd, 5));
});

// ─── 係のつなぎ（exam-conductor.ts の文）: 数えに入れる所と、積む時に関所を通す所 ───
const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
t("係の数えは nightJobOf を通す（cmd を落とさない）", () => { assert.ok(src.includes("const nj = nightJobOf({ ...j, createdAt: createdAtIso(j.createdAt as unknown) }, st, realRes, { unitUsd: BRAIN_USD_PER_REP, draftUnitUsd: DRAFT_USD_PER_REP, cmdOn, realSplit: done && resultHasOpenaiSplit(res) });")); /* 12/31 W2（#2037）: 分けの欄がある結果だけ realSplit */ /* 12/25 W2: main の #1680（済んだ依頼の費用から OpenAI の余りの分を引く realPartUsd）と合わせた形＝cmd も brain-exam も同じ実の払いで数える */ assert.ok(src.includes("const realRes = done ? realPartUsd(res.usd, res.usdOpenai) : null;")); assert.ok(src.includes('j.runner !== "brain-exam" && j.runner !== "cmd")) continue;')); });
t("cmd を積む時に上限の断りと晩の上限の関所を通す", () => {
  const i = src.indexOf('} else if (arg("runner") === "cmd") {'), k = src.indexOf("const spec = readJson<Array<{ id: string; type: string }>>", i);
  const body = src.slice(i, k);
  assert.ok(i > 0 && k > i);
  assert.ok(body.includes("const miss = cmdCapMissing(job);") && body.includes('if (miss && !flag("force")) throw'));
  // 2026-12-26 統括役（#1829）: 関所の時刻はこの依頼が流れる晩（gateNowMsOf＝exam-cost-gate.nightAtMs）
  // 2026-12-26 統括役（#1707）: 上限は本物の外れの表の取り分を先に引いた物（capAfterReserve）
  assert.ok(body.includes("nightBudgetGate(nightJobsForBudget(), p.usd, gateNowMsOf(job), capAfterReserve(rr))") && body.includes('if (!nb.go && !flag("force")) throw'));
});

// 2026-12-26 統括役（W1 の指摘 12/26 23時台）: epf1227-oa（brain-exam・OpenAI・$1.74）が「$9.95＋$1.74 ＞ $10」で断られた＝cmd の OpenAI の目は $0 なのに brain-exam は数えていた
t("brain-exam で係がすべて OpenAI の依頼は晩の上限に数えない（書き手が DeepSeek の draft は数える）", () => {
  assert.equal(brainExamAllOpenai({ env: { EXAM_BRAIN_PROVIDER: "openai" }, stage: "brain" }), true);
  assert.equal(brainExamAllOpenai({ env: { EXAM_BRAIN_PROVIDER: " OpenAI " } }), true, "段が無い＝brain");
  assert.equal(brainExamAllOpenai({ env: { EXAM_BRAIN_PROVIDER: "openai" }, stage: "draft" }), false, "書き手は DeepSeek");
  assert.equal(brainExamAllOpenai({ env: { EXAM_BRAIN_PROVIDER: "openai", EXAM_WRITER_PROVIDER: "openai" }, stage: "draft" }), true);
  assert.equal(brainExamAllOpenai({ env: { EXAM_WRITER_PROVIDER: "openai" }, stage: "draft" }), false, "ブレインは DeepSeek");
  assert.equal(brainExamAllOpenai({ env: null, stage: "brain" }), false);
  const base = { label: "epf1227-oa", createdAt: "2026-12-26T14:30:00Z", runner: "brain-exam", only: "q016,q042", repeat: 1, planUsd: 1.74, capUsd: 2.5 };
  const oa = nightJobOf({ ...base, env: { EXAM_BRAIN_PROVIDER: "openai" }, stage: "brain" }, "queued", null, on)!;
  assert.equal(oa.usd, 0); assert.equal(oa.planUsd, null, "実際の比に入れない");
  assert.equal(nightJobOf({ ...base, env: { EXAM_BRAIN_PROVIDER: "openai" }, stage: "brain" }, "done", "$1.20", on)!.usd, 0, "済んでも数えない");
  assert.ok(near(nightJobOf({ ...base, env: { EXAM_BRAIN_PROVIDER: "openai" }, stage: "draft" }, "queued", null, on)!.usd, 1.74), "書き手が DeepSeek は見込みで数える");
  assert.ok(near(nightJobOf({ ...base, stage: "brain" }, "queued", null, on)!.usd, 1.74), "DeepSeek は今まで通り");
  // 12/26 の晩: 積んだ依頼 $9.95 に OpenAI の係だけの $1.74 を足しても入る（数えるのは $0）
  const used: NightJob[] = [{ label: "rt", createdAt: "2026-12-26T13:59:14Z", usd: 9.95, state: "queued", planUsd: null, actualUsd: null }];
  assert.equal(nightBudgetGate(used, 0, Date.parse("2026-12-26T14:30:00Z"), 10).go, true);
  assert.equal(nightBudgetGate(used, 1.74, Date.parse("2026-12-26T14:30:00Z"), 10).go, false, "今までの数えでは断られた");
  // 係の積む前の関所が同じ判定を通す
  const i = src.indexOf("// 2026-12-26 統括役（W1 の指摘・12/10 の決め・07d4d82a）"), k = src.indexOf("const sug = kindSuggest(", i);
  const body = src.slice(i, k);
  assert.ok(i > 0 && k > i, "brain-exam の関所の場所");
  assert.ok(body.includes("const nightUsd = oaOnly ? 0 : plan.cost.usd;") && body.includes("nightBudgetGate(nightJobsForBudget(), nightUsd, gateNowMsOf(job), capAfterReserve(rr))") && body.includes("nightBudgetGateRatio(nj, nightUsd,"), "見込みでなく nightUsd で数える");
  assert.ok(!body.includes("nightBudgetGate(nightJobsForBudget(), plan.cost.usd"), "見込みをそのまま足す形が残っていない");
});

console.log(`exam-night-cmd-budget ok ${ok}`);
