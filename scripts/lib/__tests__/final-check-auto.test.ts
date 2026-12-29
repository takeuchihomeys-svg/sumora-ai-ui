// 2026-12-29 統括役（台帳 #2059 (b)）: 効きありで最後の確かめだけが足りないスイッチに、最後の確かめを1本ずつ積む（scripts/lib/final-check-auto.ts）
// 実行: npx tsx scripts/lib/__tests__/final-check-auto.test.ts
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { planFinalChecks, finalCheckAddArgv, finalCheckLabelOf, finalCheckQueueMode, tonightJst22Iso, readFinalCheckJobs, doneFileRecent, finalCheckBrainRouteOf, FINAL_CHECK_LIMITS,
  type FinalCheckDecisionLite, type FinalCheckGroupLite, type FinalCheckJobLite } from "../final-check-auto";
import { autoOnCandidates, type NightGroup } from "../night-results";
import { isOpenaiNightJob } from "../exam-cost-gate";
import { planFinalClaudeBrain } from "../exam-openai-spare";

let passed = 0, failed = 0;
const t = (name: string, c: boolean, d?: unknown) => { if (c) passed++; else { failed++; console.log("  NG  " + name + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };
const now = Date.parse("2026-12-30T06:30:00+09:00");
const day = "2026-12-30";
const dec = (sw: string, code: string, effect: string[], groups = [`switch-effect:${sw}`]): FinalCheckDecisionLite => ({ switch: sw, code, why: code, effect, groups });
const grp = (sw: string, o: Partial<FinalCheckGroupLite> = {}): FinalCheckGroupLite => ({ label: `switch-effect:${sw}`, switch: sw, claude: false, kind: "悪化0", ...o });
const job = (label: string, env: Record<string, string>, state: FinalCheckJobLite["state"], createdAt: string | null = null): FinalCheckJobLite => ({ label, env, state, createdAt });

// 1) no_claude だけを積む（守り・悪化・効き0 の止まりは積まない）
{
  const r = planFinalChecks({ decisions: [dec("A_SW", "no_claude", ["q1"]), dec("B_SW", "guard_unseen", ["q2"]), dec("C_SW", "worse", ["q3"]), dec("D_SW", "no_effect", []), dec("E_SW", "ok", ["q5"])],
    groups: [grp("A_SW", { reached: ["q1", "q9"] })], jobs: [], nowMs: now, dayJst: day });
  t("no_claude の1本だけ", r.plans.length === 1 && r.plans[0].switch === "A_SW", r.plans);
  t("問題＝効いた＋届いた守り", JSON.stringify(r.plans[0]?.only) === JSON.stringify(["q1", "q9"]), r.plans[0]?.only);
}
// 2) 効いた問題の無い no_claude（形の崩れ）は積まない
{
  const r = planFinalChecks({ decisions: [dec("A_SW", "no_claude", [])], groups: [], jobs: [], nowMs: now, dayJst: day });
  t("効いた問題0の no_claude は積まない", r.plans.length === 0);
}
// 3) 同じスイッチの最後の確かめが 列・流し中・3日以内に済み → 積まない（理由を出す）
{
  const mk = (state: FinalCheckJobLite["state"], createdAt: string | null) => planFinalChecks({ decisions: [dec("A_SW", "no_claude", ["q1"])], groups: [],
    jobs: [job("x", { A_SW: "on", LLM_TEST_FINAL_CLAUDE: "1" }, state, createdAt)], nowMs: now, dayJst: day });
  t("列にあれば積まない", mk("queued", null).plans.length === 0 && /列にある/.test(mk("queued", null).skips[0]?.why ?? ""));
  t("流し中なら積まない", mk("claimed", null).plans.length === 0 && /流し中/.test(mk("claimed", null).skips[0]?.why ?? ""));
  t("2日前に済みなら積まない", mk("done", "2026-12-28T13:00:00.000Z").plans.length === 0);
  t("4日前の済みなら積む", mk("done", "2026-12-25T13:00:00.000Z").plans.length === 1);
  // 悪い入力: 別のスイッチの最後の確かめ・試行錯誤（印なし）の同じスイッチは数えない
  const other = planFinalChecks({ decisions: [dec("A_SW", "no_claude", ["q1"])], groups: [],
    jobs: [job("y", { B_SW: "on", LLM_TEST_FINAL_CLAUDE: "1" }, "queued"), job("z", { A_SW: "on" }, "queued"), job("w", { A_SW: "off", LLM_TEST_FINAL_CLAUDE: "1" }, "queued")], nowMs: now, dayJst: day });
  t("別のスイッチ・印なし・off の依頼では止めない", other.plans.length === 1, other);
}
// 4) 1朝に2本まで・効いた問題の多い順
{
  const r = planFinalChecks({ decisions: [dec("A_SW", "no_claude", ["q1"]), dec("B_SW", "no_claude", ["q2", "q3", "q4"]), dec("C_SW", "no_claude", ["q5", "q6"])], groups: [], jobs: [], nowMs: now, dayJst: day });
  t("2本まで", r.plans.length === FINAL_CHECK_LIMITS.perMorning, r.plans.map((p) => p.switch));
  t("多い順（B→C）", r.plans.map((p) => p.switch).join(",") === "B_SW,C_SW", r.plans.map((p) => p.switch));
  t("3本目は次の朝へ（理由）", r.skips.some((s) => s.switch === "A_SW" && /次の朝/.test(s.why)), r.skips);
}
// 5) 問題の数の上限（効いた4・守り2・測れない2）と重ねない・Claude の組の問題は守りに数えない
{
  const r = planFinalChecks({ decisions: [dec("A_SW", "no_claude", ["q1", "q2", "q3", "q4", "q5"])],
    groups: [grp("A_SW", { guardsPass: ["g1", "q1"], reached: ["g2", "g3"], unmeasurable: ["u1", "u2", "u3"] }), grp("A_SW", { label: "cl", claude: true, guardsPass: ["c1"], reached: ["c2"] })],
    jobs: [], nowMs: now, dayJst: day });
  const only = r.plans[0]?.only ?? [];
  t("効いた4問まで", only.filter((x) => /^q/.test(x)).length === 4, only);
  t("守り2問まで（効いた問題を除く）", JSON.stringify(only.filter((x) => /^g/.test(x))) === JSON.stringify(["g1", "g2"]), only);
  t("測れない2問まで", only.filter((x) => /^u/.test(x)).length === 2, only);
  t("Claude の組の問題は入れない", !only.includes("c1") && !only.includes("c2"), only);
  t("重ならない", new Set(only).size === only.length, only);
  t("8問を越えない", only.length <= FINAL_CHECK_LIMITS.effect + FINAL_CHECK_LIMITS.guards + FINAL_CHECK_LIMITS.unmeasurable, only.length);
}
// 6) 積む引数: 人の最後の確かめ（w1-routenext-claude2）と同じ形＝スイッチの名が env に on・最後の確かめの印・夜だけ・1回・brain・上限
{
  const p = planFinalChecks({ decisions: [dec("MINDSET_GAP_NEAR_ONLY", "no_claude", ["q553"])], groups: [], jobs: [], nowMs: now, dayJst: day }).plans[0];
  const a = finalCheckAddArgv(p, { cwd: "C:/x/exam-night", notBeforeIso: tonightJst22Iso(now), brain: "claude" });
  const has = (s: string) => a.includes(s);
  t("--add で積む（積む前の関所を通る）", a[0] === "scripts/exam-conductor.ts" && has("--add"));
  t("env にスイッチ on と最後の確かめの印（Claude の時は OpenAI の印なし）", has("--env=MINDSET_GAP_NEAR_ONLY=on,LLM_TEST_FINAL_CLAUDE=1"), a);
  t("--switch がある（off 同士の比べを防ぐ関所が読む）", has("--switch=MINDSET_GAP_NEAR_ONLY"));
  t("夜だけ・1回・brain・上限", has("--night") && has("--repeat=1") && has("--stage=brain") && has(`--cap-usd=${FINAL_CHECK_LIMITS.capUsd}`), a);
  t("名は fin-<小文字>-<MMDD>", p.label === "fin-mindset-gap-near-only-1230", p.label);
  t("今晩 JST 22時", tonightJst22Iso(now) === "2026-12-30T13:00:00.000Z", tonightJst22Iso(now));
  t("名は24字で切って末の - を落とす", finalCheckLabelOf("BRAIN_AIX_FOLLOWS_PROMISE_ONLY", day) === "fin-brain-aix-follows-promis-1230" && finalCheckLabelOf("A__B___", day) === "fin-a-b-1230", finalCheckLabelOf("BRAIN_AIX_FOLLOWS_PROMISE_ONLY", day));
}
// 6b) 本番のブレインが OpenAI の時は OpenAI の印＝積む時の関所（exam-cost-gate.isOpenaiNightJob）が試験の OpenAI の晩の上限（d2c52b34）に入れて数える。
//     依頼の env の読みは exam-conductor.ts の --add と同じ（","で切り、最初の "=" で名と値に分ける）
{
  const p = planFinalChecks({ decisions: [dec("MINDSET_GAP_NEAR_ONLY", "no_claude", ["q553"])], groups: [], jobs: [], nowMs: now, dayJst: day }).plans[0];
  const envOfArgv = (argv: string[]): Record<string, string> => {
    const raw = (argv.find((x) => x.startsWith("--env=")) ?? "--env=").slice("--env=".length);
    return Object.fromEntries(raw.split(",").filter(Boolean).map((kv) => { const i = kv.indexOf("="); return [kv.slice(0, i), kv.slice(i + 1)]; }));
  };
  const lite = (env: Record<string, string>) => ({ label: p.label, createdAt: new Date(now).toISOString(), env, runner: "brain-exam", capUsd: FINAL_CHECK_LIMITS.capUsd } as unknown as Parameters<typeof isOpenaiNightJob>[0]);
  const ao = finalCheckAddArgv(p, { cwd: "C:/x/exam-night", notBeforeIso: tonightJst22Iso(now), brain: "openai" });
  const ac = finalCheckAddArgv(p, { cwd: "C:/x/exam-night", notBeforeIso: tonightJst22Iso(now), brain: "claude" });
  const eo = envOfArgv(ao), ec = envOfArgv(ac);
  t("OpenAI: 印 EXAM_BRAIN_PROVIDER=openai が付く", eo.EXAM_BRAIN_PROVIDER === "openai", eo);
  t("OpenAI: スイッチ on と最後の確かめの印は残る", eo.MINDSET_GAP_NEAR_ONLY === "on" && eo.LLM_TEST_FINAL_CLAUDE === "1", eo);
  t("OpenAI: 関所が OpenAI の依頼と見る（晩の $10 に数える）", isOpenaiNightJob(lite(eo)) === true);
  t("Claude: 印は付かない", !("EXAM_BRAIN_PROVIDER" in ec), ec);
  t("Claude: 関所は OpenAI の依頼と見ない（Claude と DeepSeek の晩の上限で数える）", isOpenaiNightJob(lite(ec)) === false);
  t("自己点検: 印が無いと関所は OpenAI と見ない（直す前の抜けの形）", isOpenaiNightJob(lite({ MINDSET_GAP_NEAR_ONLY: "on", LLM_TEST_FINAL_CLAUDE: "1" })) === false);
  // 送り先の読み（本物の planFinalClaudeBrain＝最後の確かめの入口と同じ決め）→ 依頼の印
  const facts = (manualStage: string, autoStage: string, claudeSpendUsd: number | null) => ({ mode: "shadow" as const, manualStage, autoStage, claudeSpendUsd, lineUsd: 150, spendFrom: null });
  t("手の段 all → openai", finalCheckBrainRouteOf(planFinalClaudeBrain(facts("all", "off", null)).prodOpenai) === "openai");
  t("手の段 yuma（試験は YUMA の道）→ openai", finalCheckBrainRouteOf(planFinalClaudeBrain(facts("yuma", "off", null)).prodOpenai) === "openai");
  t("両方 off → claude", finalCheckBrainRouteOf(planFinalClaudeBrain(facts("off", "off", null)).prodOpenai) === "claude");
  t("自動の段で使用額が読めない → unknown（積まない）", finalCheckBrainRouteOf(planFinalClaudeBrain(facts("off", "all", null)).prodOpenai) === "unknown");
  t("自動の段で線を越えた → openai", finalCheckBrainRouteOf(planFinalClaudeBrain(facts("off", "all", 200)).prodOpenai) === "openai");
  t("自動の段で線の手前 → claude", finalCheckBrainRouteOf(planFinalClaudeBrain(facts("off", "all", 10)).prodOpenai) === "claude");
  t("undefined も unknown", finalCheckBrainRouteOf(undefined) === "unknown");
}
// 7) 止める口
t("既定は on", finalCheckQueueMode({}) === "on");
t("off で止まる", finalCheckQueueMode({ AUTO_FINAL_CHECK_QUEUE: "off" }) === "off");
t("shadow は案だけ", finalCheckQueueMode({ AUTO_FINAL_CHECK_QUEUE: "Shadow" }) === "shadow");
// 8) 判定とつながる: 本物の判定（autoOnCandidates）の no_claude がこの関数に入り、積んだ確かめの組（claude=true・悪化0）が次の朝 ok に合流する
{
  const ds: NightGroup = { label: "switch-effect:X_SW", switch: "X_SW", onSwitches: ["X_SW"], claude: false, at: "2026-12-30T00:00:00Z", kind: "悪化0", verdict: "確かな悪化0", effect: ["q1"],
    guardsPass: [], guardsFail: [], reached: ["q1", "q2"], worse: [], worseFlaky: [] };
  const staged = new Set(["X_SW"]), pending = new Set<string>();
  const d1 = autoOnCandidates([ds], { staged, pending });
  t("確かめの組が無い朝は no_claude", d1[0]?.code === "no_claude", d1);
  const r = planFinalChecks({ decisions: d1, groups: [ds], jobs: [], nowMs: now, dayJst: day });
  t("no_claude から1本積む", r.plans.length === 1 && r.plans[0].only.join(",") === "q1,q2", r);
  const cl: NightGroup = { ...ds, label: r.plans[0].label, claude: true, effect: [] };
  const d2 = autoOnCandidates([ds, cl], { staged, pending });
  t("次の朝、確かめが悪化0なら ok に合流", d2[0]?.code === "ok", d2);
  const d3 = autoOnCandidates([ds, { ...cl, kind: "悪化" }], { staged, pending });
  t("確かめが悪化なら上げない（claude_not_ok）", d3[0]?.code === "claude_not_ok", d3);
  t("claude_not_ok は積み直さない", planFinalChecks({ decisions: d3, groups: [ds], jobs: [], nowMs: now, dayJst: day }).plans.length === 0);
}
// 9) ファイルの読み（列・流し中・済み・印は飛ばす・古い済みは読まない）
{
  const dir = mkdtempSync(join(tmpdir(), "fin-auto-"));
  try {
    mkdirSync(join(dir, "done"));
    writeFileSync(join(dir, "2026-12-30T01-00-00-000Z-a.json"), JSON.stringify({ label: "a", env: { A_SW: "on", LLM_TEST_FINAL_CLAUDE: "1" } }));
    writeFileSync(join(dir, "2026-12-30T01-00-01-000Z-b.json.claimed"), JSON.stringify({ label: "b", env: {} }));
    writeFileSync(join(dir, "config.json"), JSON.stringify({ examEnv: {} }));
    writeFileSync(join(dir, "broken.json"), "{");
    writeFileSync(join(dir, "done", "2026-12-28T01-00-00-000Z-c.json"), JSON.stringify({ label: "c", env: {}, createdAt: "2026-12-28T01:00:00Z" }));
    writeFileSync(join(dir, "done", "2026-11-01T01-00-00-000Z-old.json"), JSON.stringify({ label: "old", env: {} }));
    const js = readFinalCheckJobs(dir, Date.parse("2026-12-26T00:00:00Z"));
    t("列・流し中・新しい済みを読む", js.map((j) => `${j.label}:${j.state}`).sort().join(",") === "a:queued,b:claimed,c:done", js);
    t("印（config.json）と壊れた物は飛ばす", !js.some((j) => j.label === "config" || j.label === "broken"));
    t("古い済みは読まない", !js.some((j) => j.label === "old"));
    t("名の形が違う済みは読む", doneFileRecent("x.json", Date.now()) === true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

console.log(`final-check-auto: ${passed} ok / ${failed} NG`);
if (failed) process.exitCode = 1;
