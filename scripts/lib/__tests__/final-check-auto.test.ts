// 2026-12-29 統括役（台帳 #2059 (b)）: 効きありで最後の確かめだけが足りないスイッチに、最後の確かめを1本ずつ積む（scripts/lib/final-check-auto.ts）
// 実行: npx tsx scripts/lib/__tests__/final-check-auto.test.ts
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { planFinalChecks, finalCheckAddArgv, finalCheckLabelOf, finalCheckQueueMode, tonightJst22Iso, readFinalCheckJobs, doneFileRecent, finalCheckBrainRouteOf, FINAL_CHECK_LIMITS,
  type FinalCheckDecisionLite, type FinalCheckGroupLite, type FinalCheckJobLite } from "../final-check-auto";
// 2027-01-02 作業員W2（出口の鎖の後ろ半分）: 断りを消さない・控え・台帳の行・取り分・積み直し・7日の結果・後の関所
import { finalCheckAddOutcomeOf, finalCheckAddTimeoutMs, FINAL_CHECK_FRAME_SEC_DEFAULT, FINAL_CHECK_ADD_TIMEOUT, mergeFinalCheckOutcomes, stuckFinalChecks, finalCheckStuckLine, FINAL_CHECK_LEDGER_ITEM,
  finalCheckRerunOf, notComparableVerdict, finalCheckReserveUsd, finalCheckLabelSeen, finalCheckReserveFor, finalCheckLedgerPath, readFinalCheckLedger, finalCheckResultUsable, FINAL_CHECK_RESULT_DAYS,
  switchCodeFilesOf, finalCheckHoldWhy, prependLedgerLines, finalCheckAlignDecision, refusalForLabelSince, type FinalCheckAddOutcome, type FinalCheckRefusalLedger, finalCheckWhenOf } from "../final-check-auto";
import { examDayHoldWhy } from "../exam-conductor-core";
import { nightResultsMorningArgs, NIGHT_RESULTS_MORNING_FRAME_MIN, nightKeyOf } from "../exam-night-jobs";
import { finalCheckPerDayMax, trimFinalCheckPlans, FINAL_CHECK_DAY_MAX_DEFAULT } from "../final-check-auto";
import { sameVersionPartners } from "../exam-worktree-sync";
import * as ts from "typescript";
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

// ─── 2027-01-02 作業員W2（出口の鎖の後ろ半分・統括役 01/02）: 断りを消さない・後の関所・待ちの長さ・控え・台帳の行・取り分・積み直し・7日の結果 ───
{
  // 10) 1本の --add の結果を分ける（本番の控えの形そのまま・本文なし）
  const P = { switch: "BRAIN_FAR_OTHER_FIRST", label: "fin-brain-far-other-first-0102" };
  // 12/31 朝の形: 90秒で打ち切り・最後の行は記録の途中・後から依頼が列に入った → 積んだ
  const a = finalCheckAddOutcomeOf({ plan: P, status: null, timedOut: true, stdout: "2026-12-30T21:36:38.879Z   使い方の表の版: ブレイン openai-brain-v1・書き手 -\n", stderr: "", sec: 90, queuedFile: true, refusal: null });
  t("打ち切りでも列に入っていれば積んだ（4本の偽の断り）", a.kind === "queued" && /打ち切り/.test(a.why) && /列に入った/.test(a.why), a);
  // 12/31 晩の形: 打ち切り・最後の行は「晩の上限: …≤…」・断りの控えに上限の断り → 断られた（訳は控えの1行）
  const b = finalCheckAddOutcomeOf({ plan: P, status: null, timedOut: true, stdout: "2026-12-31T14:18:30.936Z   晩の上限: 晩の合計 $9.99 ≤ $10.00\n", stderr: "", sec: 90, queuedFile: false,
    refusal: { why: "積まない（試験の OpenAI の晩（d2c52b34）: この晩に積んだ依頼の上限の合計 $9.61＋この依頼 $0.60 ＞ 晩の上限 $10.00（全員で））" } });
  t("断りの控えの訳を使う（出力の最後の行でない）", b.kind === "refused" && /＞ 晩の上限 \$10\.00/.test(b.why) && !/≤/.test(b.why), b);
  // 01/01 晩の形: 終わりの番号 1・stderr の最後は Node.js v25.8.1（前は これが訳に出た）
  const stack = "file:///x/scripts/exam-conductor.ts:907\n        if (!bg.go) throw new Error(`積まない: ${bg.why}`);\n                          ^\n\nError: 積まない: 作業ツリーが origin/main より 1個古い（写しの無い問題・前が作れない問題が出て「比べた問題が少ない」になる）。載せ直す: git -C <作業ツリー> merge origin/main\n    at addJob (file:///x/scripts/exam-conductor.ts:907:27)\n\nNode.js v25.8.1\n";
  const c = finalCheckAddOutcomeOf({ plan: P, status: 1, timedOut: false, stdout: "2027-01-01T14:27:30.000Z   重点: 決められない\n", stderr: stack, sec: 48, queuedFile: false, refusal: null });
  t("stderr の Error の行から断りの訳（Node.js v… でない）", c.kind === "refused" && /^積まない: 作業ツリーが origin\/main より 1個古い/.test(c.why), c);
  t("自己点検: 前の拾い方（最後の1行）は Node.js v… になる", String(stack).trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] === "Node.js v25.8.1");
  // 01/02 朝の形: 打ち切り・依頼も断りの控えも無い → 打ち切り（次の回に積み直す）
  const d = finalCheckAddOutcomeOf({ plan: P, status: null, timedOut: true, stdout: "2027-01-01T21:37:16.135Z   重点: 決められない（差分から場面を決められない）\n", stderr: "", sec: 90, queuedFile: false, refusal: null });
  t("跡の無い打ち切りは timeout（消えない）", d.kind === "timeout" && /90秒で終わらない/.test(d.why) && /重点: 決められない/.test(d.why) && !/^2027/.test(d.why.split("最後の行: ")[1] ?? ""), d);
  t("終わりの番号 0 は積んだ", finalCheckAddOutcomeOf({ plan: P, status: 0, timedOut: false, stdout: "足した: x\n", stderr: "", sec: 100, queuedFile: true, refusal: null }).kind === "queued");
  t("終わりの番号 0 でも「積まない」の行（物差しの道）は断られた", finalCheckAddOutcomeOf({ plan: P, status: 0, timedOut: false, stdout: "2027-01-02T00:00:00.000Z 積まない: fin-x（物差し）\n", stderr: "", sec: 30, queuedFile: false, refusal: null }).kind === "refused");
  const e = finalCheckAddOutcomeOf({ plan: P, status: 1, timedOut: false, stdout: "", stderr: "TypeError: fetch failed\n    at x (y:1:1)\nNode.js v25.8.1\n", sec: 20, queuedFile: false, refusal: null });
  t("積まないでない落ち方は failed・Error の行が訳", e.kind === "failed" && /TypeError: fetch failed/.test(e.why), e);
  t("sec は結果に残る", a.sec === 90 && c.sec === 48);
}
{
  // 11) 待ちの長さ（回の枠の残りから・最大 240秒・60秒に届かなければ後回し）
  const at = (frameSec: number, elapsedSec: number) => finalCheckAddTimeoutMs({ frameSec, startedMs: 0, nowMs: elapsedSec * 1000 });
  t("朝の回（600秒）の1本目は 240秒", at(600, 25) === 240_000, at(600, 25));
  t("晩の初め（300秒）の1本目は残り（300−30−45−30＝195秒）", at(300, 30) === 195_000, at(300, 30));
  t("晩の初めの2本目（140秒たった）は 85秒", at(300, 140) === 85_000, at(300, 140));
  t("残りが 60秒に届かなければ null（後回し）", at(300, 180) === null && at(300, 250) === null);
  t("既定の枠は 300秒（晩の初め）", FINAL_CHECK_FRAME_SEC_DEFAULT === 300);
  t("打ち切りの後の待ちは 30秒", FINAL_CHECK_ADD_TIMEOUT.waitAfterSec === 30);
}
{
  // 12) 控え（名前・日・回数・訳・次に積み直す日）: far-other の 12/31〜01/02 の4回をそのまま足す
  const ms = (iso: string) => Date.parse(iso);
  const o = (kind: FinalCheckAddOutcome["kind"], why: string): FinalCheckAddOutcome => ({ switch: "BRAIN_FAR_OTHER_FIRST", label: "fin-brain-far-other-first-x", kind, why, sec: kind === "deferred" ? null : 90 });
  let L = mergeFinalCheckOutcomes(null, [o("deferred", "1朝に 2本まで（次の朝に回す）")], { day: "2026-12-31", nowMs: ms("2026-12-31T06:35:00+09:00") });
  const r1 = L.rows.BRAIN_FAR_OTHER_FIRST;
  t("朝の後回し: 回数 1・次に積み直す日は同じ日（晩の初めの回）", r1.count === 1 && r1.nextDay === "2026-12-31" && r1.firstDay === "2026-12-31", r1);
  t("5つがそろう（名前・日・回数・訳・次の日）", !!r1.switch && !!r1.label && !!r1.lastDay && r1.count > 0 && !!r1.why && !!r1.nextDay);
  L = mergeFinalCheckOutcomes(L, [o("deferred", "1朝に 2本まで（次の朝に回す）")], { day: "2027-01-01", nowMs: ms("2027-01-01T07:01:00+09:00") });
  L = mergeFinalCheckOutcomes(L, [o("refused", "積まない: 作業ツリーが origin/main より 1個古い")], { day: "2027-01-01", nowMs: ms("2027-01-01T23:27:00+09:00") });
  t("晩の断り: 次に積み直す日は次の日の朝", L.rows.BRAIN_FAR_OTHER_FIRST.nextDay === "2027-01-02" && L.rows.BRAIN_FAR_OTHER_FIRST.count === 3, L.rows.BRAIN_FAR_OTHER_FIRST);
  L = mergeFinalCheckOutcomes(L, [o("timeout", "--add が 90秒で終わらない")], { day: "2027-01-02", nowMs: ms("2027-01-02T06:35:00+09:00") });
  const r4 = L.rows.BRAIN_FAR_OTHER_FIRST;
  t("4回続けて積めない（後回し 2・断られた 1・打ち切り 1）", r4.count === 4 && r4.firstDay === "2026-12-31" && r4.lastDay === "2027-01-02" && r4.kind === "timeout" && r4.history.length === 4, r4);
  const again = mergeFinalCheckOutcomes(L, [o("timeout", "--add が 90秒で終わらない")], { day: "2027-01-02", nowMs: ms("2027-01-02T07:40:00+09:00") });
  t("同じ朝の回を2度流しても数えない", again.rows.BRAIN_FAR_OTHER_FIRST.count === 4, again.rows.BRAIN_FAR_OTHER_FIRST);
  const done = mergeFinalCheckOutcomes(L, [{ ...o("queued", "積んだ"), label: "fin-brain-far-other-first-0102" }], { day: "2027-01-02", nowMs: ms("2027-01-02T22:05:00+09:00") });
  t("積めたら控えから消える", !done.rows.BRAIN_FAR_OTHER_FIRST);
  const closed = mergeFinalCheckOutcomes(L, [], { day: "2027-01-03", nowMs: ms("2027-01-03T06:35:00+09:00"), close: [{ switch: "BRAIN_FAR_OTHER_FIRST", why: "判定が ok" }] });
  t("判定から外れたら閉じる（消さない・訳を残す）", closed.rows.BRAIN_FAR_OTHER_FIRST?.state === "closed" && /ok/.test(closed.rows.BRAIN_FAR_OTHER_FIRST.closedWhy ?? ""), closed.rows.BRAIN_FAR_OTHER_FIRST);
  const pruned = mergeFinalCheckOutcomes(closed, [], { day: "2027-01-17", nowMs: ms("2027-01-17T06:35:00+09:00") });
  t("閉じて14日たった行は消える", !pruned.rows.BRAIN_FAR_OTHER_FIRST);
  const reopened = mergeFinalCheckOutcomes(closed, [o("refused", "x")], { day: "2027-01-04", nowMs: ms("2027-01-04T06:35:00+09:00") });
  t("閉じた行にまた積めなかったら1から数え直す", reopened.rows.BRAIN_FAR_OTHER_FIRST.state === "open" && reopened.rows.BRAIN_FAR_OTHER_FIRST.count === 1);
  // 13) 台帳の行（3回で1行・次は3回増えたら・alert はすぐ・閉じた行は出さない）
  t("3回に届いたら台帳へ", stuckFinalChecks(L).map((r) => r.switch).join(",") === "BRAIN_FAR_OTHER_FIRST");
  const rep = { ...L, rows: { ...L.rows, BRAIN_FAR_OTHER_FIRST: { ...r4, reported: 4 } } };
  t("出した後は3回増えるまで出さない", stuckFinalChecks(rep).length === 0 && stuckFinalChecks({ ...rep, rows: { BRAIN_FAR_OTHER_FIRST: { ...r4, reported: 4, count: 7 } } }).length === 1);
  t("閉じた行は出さない", stuckFinalChecks(closed).length === 0);
  const al = mergeFinalCheckOutcomes(null, [{ switch: "MINDSET_GAP_NEAR_ONLY", label: "fin-m", kind: "held", why: "最後の確かめが 2本とも比べられない", sec: null, alert: true }], { day: "2027-01-02", nowMs: ms("2027-01-02T06:35:00+09:00") });
  t("alert は1回目でも台帳へ", stuckFinalChecks(al).length === 1);
  const hd = mergeFinalCheckOutcomes(null, [{ switch: "FOLLOWS_PROMISE_ONLY", label: "fin-f", kind: "held", why: "後の関所で止まる＝積まない（受け持ち表に行が無い（x））", sec: null }], { day: "2027-01-02", nowMs: ms("2027-01-02T06:35:00+09:00") });
  const hdLine = finalCheckStuckLine(hd.rows.FOLLOWS_PROMISE_ONLY);
  t("止めた行（後の関所）は1回目で台帳へ・「N回続けて」と書かない", stuckFinalChecks(hd).length === 1 && /FOLLOWS_PROMISE_ONLY の最後の確かめを積まない/.test(hdLine) && !/回続けて/.test(hdLine) && /受け持ち表に行が無い/.test(hdLine), hdLine);
  t("止めた行は出した後は重ねない（4回目でも出さない）", stuckFinalChecks({ ...hd, rows: { FOLLOWS_PROMISE_ONLY: { ...hd.rows.FOLLOWS_PROMISE_ONLY, reported: 1, count: 4 } } }).length === 0);
  t("積み直す種類は2回では出さない", stuckFinalChecks({ ...L, rows: { X_SW: { ...r4, switch: "X_SW", count: 2 } } }).length === 0);
  const line = finalCheckStuckLine(r4);
  t("台帳の1行に 名前・回数・日・訳・次の日・名・控えの置き場", /BRAIN_FAR_OTHER_FIRST/.test(line) && /4回続けて/.test(line) && /2026-12-31〜2027-01-02/.test(line) && /訳: --add が 90秒/.test(line) && /次に積み直す日 2027-01-02/.test(line) && /後回し 2・断られた 1・打ち切り 1/.test(line) && /final-check-refusals\.json/.test(line), line);
  t("止めた行は「後の関所が通るまで積まない」", /後の関所が通るまで/.test(finalCheckStuckLine(al.rows.MINDSET_GAP_NEAR_ONLY)));
  t("台帳の行は #2059", FINAL_CHECK_LEDGER_ITEM === 2059);
}
{
  // 14) 控えの物を先に積む・後の関所で止める・後回し／列にある の印
  const day2 = "2027-01-02", now2 = Date.parse("2027-01-02T06:35:00+09:00");
  const led = (sw: string, count: number, nextDay: string, kind: FinalCheckAddOutcome["kind"] = "timeout") => ({ v: 1 as const, updatedAt: null, rows: { [sw]: { switch: sw, label: "fin-x", firstDay: "2026-12-31", lastDay: "2027-01-01", count, kind, why: "x", nextDay, sec: 90, reported: 0, state: "open" as const, history: [] } } });
  const ds = [dec("A_SW", "no_claude", ["q1", "q2", "q3"]), dec("C_SW", "no_claude", ["q5", "q6"]), dec("B_SW", "no_claude", ["q4"])];
  const base = planFinalChecks({ decisions: ds, groups: [], jobs: [], nowMs: now2, dayJst: day2 });
  t("控えなし: 効いた問題の多い順（A→C）", base.plans.map((p) => p.switch).join(",") === "A_SW,C_SW", base.plans.map((p) => p.switch));
  const pri = planFinalChecks({ decisions: ds, groups: [], jobs: [], nowMs: now2, dayJst: day2, ledger: led("B_SW", 4, "2027-01-02") });
  t("控えで4回続いた B が先（後回しにならない）", pri.plans[0]?.switch === "B_SW" && pri.plans[0]?.retry === 4 && /控えの 4回目/.test(pri.plans[0]?.why ?? ""), pri.plans);
  t("3本目は後回しの印", pri.skips.some((s) => s.defer && /次の朝/.test(s.why)), pri.skips);
  t("次の日がまだの控えは先にしない", planFinalChecks({ decisions: ds, groups: [], jobs: [], nowMs: now2, dayJst: day2, ledger: led("B_SW", 4, "2027-01-03") }).plans[0]?.switch === "A_SW");
  t("止めた控えは先にしない", planFinalChecks({ decisions: ds, groups: [], jobs: [], nowMs: now2, dayJst: day2, ledger: led("B_SW", 4, "2027-01-02", "held") }).plans[0]?.switch === "A_SW");
  const held = planFinalChecks({ decisions: ds, groups: [], jobs: [], nowMs: now2, dayJst: day2, hold: (sw) => (sw === "A_SW" ? "段が効かない: 読み込み時の定数" : null) });
  t("後の関所で止まる物は積まない（印 hold・訳つき）", !held.plans.some((p) => p.switch === "A_SW") && held.skips.some((s) => s.switch === "A_SW" && s.hold && /読み込み時の定数/.test(s.why)) && held.plans.map((p) => p.switch).join(",") === "C_SW,B_SW", held);
  const live = planFinalChecks({ decisions: [dec("A_SW", "no_claude", ["q1"])], groups: [], jobs: [job("fin-a", { A_SW: "on", LLM_TEST_FINAL_CLAUDE: "1" }, "queued")], nowMs: now2, dayJst: day2 });
  t("列にある物は印 queued（控えから消す）", live.skips[0]?.queued === true);
}
{
  // 15) (a) 比べられなかった最後の確かめの積み直し（2本まで・前は今の main で作る）
  const now2 = Date.parse("2027-01-02T06:35:00+09:00"), day2 = "2027-01-02";
  const groupsA = [{ switch: "APPLY_ROUTE_INTEREST_LEAF", claude: true, verdict: "比べられない（基準の回が無い・両方で解いた 0/4問）" }, { switch: "APPLY_ROUTE_INTEREST_LEAF", claude: false, verdict: "確かな悪化0" }];
  const decA = [dec("APPLY_ROUTE_INTEREST_LEAF", "claude_not_ok", ["q815"])];
  const rr = finalCheckRerunOf(decA, groupsA);
  t("比べられない Claude の組だけの claude_not_ok は積み直しの候補", rr.get("APPLY_ROUTE_INTEREST_LEAF") === "比べられない", [...rr]);
  t("確かな悪化が混じれば候補にしない", finalCheckRerunOf(decA, [...groupsA, { switch: "APPLY_ROUTE_INTEREST_LEAF", claude: true, verdict: "確かな悪化 1（q1）" }]).size === 0);
  t("比べた問題が少ない も候補", finalCheckRerunOf([dec("M_SW", "claude_not_ok", ["q1"])], [{ switch: "M_SW", claude: true, verdict: "比べた問題が少ない（両方で解いた 2/6問）" }]).size === 1);
  const done1 = [job("fin-apply-route-interest-lea-0101", { APPLY_ROUTE_INTEREST_LEAF: "on", LLM_TEST_FINAL_CLAUDE: "1" }, "done", "2027-01-01T13:00:00.000Z")];
  const p1 = planFinalChecks({ decisions: decA, groups: [], jobs: done1, nowMs: now2, dayJst: day2, rerun: rr });
  t("1本目が済んでいても積み直す（3日の待ちに止められない）・名に -r2", p1.plans.length === 1 && p1.plans[0].label === "fin-apply-route-interest-lea-0102-r2" && p1.plans[0].rerun === 2, p1);
  t("積み直しは前を今の main で作る（EXAM_BASELINE_NIGHTLY=off）", JSON.stringify(p1.plans[0]?.env) === JSON.stringify(["EXAM_BASELINE_NIGHTLY=off"]) &&
    finalCheckAddArgv(p1.plans[0], { cwd: "C:/x/exam-night", notBeforeIso: tonightJst22Iso(now2), brain: "openai" }).includes("--env=APPLY_ROUTE_INTEREST_LEAF=on,LLM_TEST_FINAL_CLAUDE=1,EXAM_BASELINE_NIGHTLY=off,EXAM_BRAIN_PROVIDER=openai"), p1.plans[0]);
  const done2 = [...done1, job("fin-apply-route-interest-lea-0102-r2", { APPLY_ROUTE_INTEREST_LEAF: "on", LLM_TEST_FINAL_CLAUDE: "1" }, "done", "2027-01-02T13:00:00.000Z")];
  const p2 = planFinalChecks({ decisions: decA, groups: [], jobs: done2, nowMs: now2, dayJst: day2, rerun: rr });
  t("2本とも比べられなければ積まない・台帳へ（alert）", p2.plans.length === 0 && p2.skips.some((s) => s.alert && s.hold && /2本とも比べられない/.test(s.why)), p2);
  t("候補に無い claude_not_ok は今まで通り積まない", planFinalChecks({ decisions: decA, groups: [], jobs: done1, nowMs: now2, dayJst: day2 }).plans.length === 0);
  t("上限は2本", FINAL_CHECK_LIMITS.rerunMax === 2);
  t("判定の頭で見分ける", notComparableVerdict("比べられない（…）") && notComparableVerdict("比べた問題が少ない（…）") && !notComparableVerdict("確かな悪化0（…）") && !notComparableVerdict("確かな悪化 1"));
}
{
  // 16) ④ 試験の OpenAI の晩の上限の中の取り分
  const row = (sw: string, o: Partial<{ kind: FinalCheckAddOutcome["kind"]; nextDay: string; lastDay: string; state: "open" | "closed" }> = {}) => ({ switch: sw, label: "x", firstDay: "2027-01-01", lastDay: o.lastDay ?? "2027-01-02",
    count: 2, kind: o.kind ?? "timeout", why: "x", nextDay: o.nextDay ?? "2027-01-02", sec: 90, reported: 0, state: o.state ?? "open", history: [] });
  const ledger: FinalCheckRefusalLedger = { v: 1, updatedAt: null, rows: { A_SW: row("A_SW"), B_SW: row("B_SW"), C_SW: row("C_SW") } };
  const r = (label: string, names: string[] = [], l: FinalCheckRefusalLedger = ledger, env: Record<string, string> = {}) => finalCheckReserveUsd({ label, nightKey: "2027-01-02", env, names, ledger: l });
  t("まだ列に無い物 3本分（昼の1日の本数 4 まで）＝$1.80", r("se1964oa-off").usd === 1.8, r("se1964oa-off"));
  t("昼の本数を 2 にすれば取り分も 2本分＝$1.20", r("se1964oa-off", [], ledger, { FINAL_CHECK_DAY_MAX: "2" }).usd === 1.2);
  t("その晩の名の依頼が入った物は数えない", r("se1964oa-off", ["2027-01-02T12-00-00-000Z-fin-a-sw-0102.json", "fin-b-sw-0102.json"]).usd === 0.6);
  t("最後の確かめの依頼そのものは 0", r("fin-a-sw-0102").usd === 0);
  t("止める口", r("se1964oa-off", [], ledger, { FINAL_CHECK_RESERVE: "off" }).usd === 0);
  t("止めた・閉じた・古い・次の日がまだの行は数えない", r("x", [], { v: 1, updatedAt: null, rows: { A: row("A", { kind: "held" }), B: row("B", { state: "closed" }), C: row("C", { lastDay: "2026-12-28" }), D: row("D", { nextDay: "2027-01-03" }) } }).usd === 0);
  t("控えが無ければ 0", r("x", [], { v: 1, updatedAt: null, rows: {} }).usd === 0);
  t("名の見分け: やり直し・分けた依頼・流し中も見る／似た名は見ない", finalCheckLabelSeen(["a-fin-x-0102-r2.json"], "fin-x-0102") && finalCheckLabelSeen(["a-fin-x-0102-p1.json.claimed"], "fin-x-0102") && finalCheckLabelSeen(["fin-x-0102.json"], "fin-x-0102")
    && !finalCheckLabelSeen(["a-fin-x-01021.json", "xfin-x-0102.json", "fin-x-0102.out.log"], "fin-x-0102"));
  const dir = mkdtempSync(join(tmpdir(), "fin-res-"));
  try {
    mkdirSync(join(dir, "conductor-marks"));
    writeFileSync(join(dir, "conductor-marks", "final-check-refusals.json"), JSON.stringify(ledger));
    const fr = finalCheckReserveFor({ label: "se1964oa-off", nightMs: Date.parse("2027-01-02T22:30:00+09:00"), env: {}, names: [], cacheRoot: dir });
    t("係の関所の1か所の形: 控えを読み、その晩の鍵で数えて注を返す", fr.usd === 1.8 && /最後の確かめの取り分 \$1\.80/.test(fr.note) && /FINAL_CHECK_RESERVE=off/.test(fr.note), fr);
    t("控えが無い置き場は 0（今まで通り）", finalCheckReserveFor({ label: "x", nightMs: Date.now(), env: {}, names: [], cacheRoot: join(dir, "none") }).usd === 0);
    t("控えの置き場は exam-queue の外（依頼として読まれない）", !/exam-queue/.test(finalCheckLedgerPath(dir)) && readFinalCheckLedger(join(dir, "none.json")).v === 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
{
  // 17) (c②) 最後の確かめの結果を 7日読む・コードが変わっていたら使わない
  const H = 3_600_000;
  t("24時間以内は使う", finalCheckResultUsable({ ageMs: 20 * H, runHead: null, changedFiles: null }).use);
  t("3日前・版あり・変わっていない → 使う", finalCheckResultUsable({ ageMs: 72 * H, runHead: "164b99ac9e", changedFiles: [] }).use);
  t("3日前・そのスイッチのコードが変わった → 使わない", !finalCheckResultUsable({ ageMs: 72 * H, runHead: "164b99ac9e", changedFiles: ["app/lib/brain-core.ts"] }).use);
  t("版が無い・数えられない → 使わない", !finalCheckResultUsable({ ageMs: 72 * H, runHead: null, changedFiles: [] }).use && !finalCheckResultUsable({ ageMs: 72 * H, runHead: "x", changedFiles: null }).use);
  t("7日より前は使わない", !finalCheckResultUsable({ ageMs: 8 * 24 * H, runHead: "x", changedFiles: [] }).use && FINAL_CHECK_RESULT_DAYS === 7);
  t("そのスイッチのコード＝app/ の名を読むファイル（名簿・受け持ち表・試験は外す）", JSON.stringify(switchCodeFilesOf(["HEAD:app/lib/brain-aims.ts", "app/lib/switch-stage.ts", "app/lib/conductor-ownership.ts", "app/lib/__tests__/a.test.ts", "scripts/lib/x.ts", "app\\api\\generate-reply\\route.ts"]))
    === JSON.stringify(["app/lib/brain-aims.ts", "app/api/generate-reply/route.ts"]));
}
{
  // 18) 後の関所の順・19) 台帳の行の足し方・20) 揃えるか・21) 断りの控えの読み
  t("関所の順: 表に行 → 今の段 → 段が効かない → 影 → 受け持ち表", /段の表に行がもうある/.test(finalCheckHoldWhy({ hasRow: "pct:10", writeBlock: "x", stageHold: "y", shadow: "z", duty: { ok: false, why: "w" } }) ?? "")
    && /^今の段/.test(finalCheckHoldWhy({ hasRow: null, writeBlock: "x", stageHold: "y", shadow: null, duty: null }) ?? "") && /^段が効かない/.test(finalCheckHoldWhy({ hasRow: null, writeBlock: null, stageHold: "y", shadow: "z", duty: null }) ?? "")
    && /^本番の影/.test(finalCheckHoldWhy({ hasRow: null, writeBlock: null, stageHold: null, shadow: "z", duty: { ok: false, why: "w" } }) ?? "") && /受け持ち表/.test(finalCheckHoldWhy({ hasRow: null, writeBlock: null, stageHold: null, shadow: null, duty: { ok: false, why: "w" } }) ?? "")
    && finalCheckHoldWhy({ hasRow: null, writeBlock: null, stageHold: null, shadow: null, duty: { ok: true, why: "ok" } }) === null);
  // 2027-01-02 統括役（#2253）: 表が効かなくても、コードの既定で on にできる物は最後の確かめまで進める（共有の時計・要確認は止める）
  t("段が効かない物のうちコードの既定で on にできる物は止めない・共有の時計と要確認は止める",
    ["X は読み込み時の定数（名簿の loadTimeOnly）＝表の行は効かない", "settings_reach 赤: 入れ物の外だけ", "画面が会話なしに読む（stagedOnGlobal）＝yuma・pct は画面で全員 off"].every((stageHold) => finalCheckHoldWhy({ hasRow: null, writeBlock: null, stageHold, shadow: null, duty: { ok: true, why: "ok" } }) === null)
    && ["X は共有の時計 intakeDoneGet（4秒）をブレインの前で呼ぶ所のスイッチ", "settings_reach 要確認: 要確認（API_SWITCH_STAGE_ENTRY の口だけ）"].every((stageHold) => /^段が効かない/.test(finalCheckHoldWhy({ hasRow: null, writeBlock: null, stageHold, shadow: null, duty: { ok: true, why: "ok" } }) ?? ""))
    && /^本番の影/.test(finalCheckHoldWhy({ hasRow: null, writeBlock: null, stageHold: "読み込み時の定数", shadow: "z", duty: null }) ?? ""));
  t("表に行があれば（off でも）止める＝(c①)", /段の表に行がもうある（off）/.test(finalCheckHoldWhy({ hasRow: "off", writeBlock: null, stageHold: null, shadow: null, duty: null }) ?? ""));
  t("台帳の行は1行目（今の一手）の後ろに入る", prependLedgerLines("今の一手\n古い行", ["新しい行"]) === "今の一手\n新しい行\n古い行" && prependLedgerLines("一手だけ", ["a", "b"]) === "一手だけ\na\nb" && prependLedgerLines("x\ny", []) === "x\ny");
  t("揃える: 流し中・対の後ろ・off の時はしない", !finalCheckAlignDecision({ env: {}, claimedHere: true, pairPin: { pin: false, line: "" } }).go && !finalCheckAlignDecision({ env: {}, claimedHere: false, pairPin: { pin: true, line: "対" } }).go
    && !finalCheckAlignDecision({ env: { FINAL_CHECK_ALIGN: "off" }, claimedHere: false, pairPin: { pin: false, line: "" } }).go && finalCheckAlignDecision({ env: {}, claimedHere: false, pairPin: { pin: false, line: "" } }).go);
  const txt = [JSON.stringify({ at: "2027-01-01T14:27:37.500Z", label: "fin-a-0101", why: "古い" }), "{壊れた", JSON.stringify({ at: "2027-01-01T14:30:00.000Z", label: "fin-b-0101", why: "別の名" }), JSON.stringify({ at: "2027-01-01T14:40:00.000Z", label: "fin-a-0101", why: "新しい" })].join("\n");
  t("断りの控え: その名で始めた後の最後の行", refusalForLabelSince(txt, "fin-a-0101", Date.parse("2027-01-01T14:28:00Z"))?.why === "新しい" && refusalForLabelSince(txt, "fin-a-0101", Date.parse("2027-01-01T15:00:00Z")) === null);
}
{
  // 22) 配線（台本と係の関所がこの部品を使う・古い形に戻ると落ちる）
  const src = readFileSync(join(__dirname, "..", "..", "audit-night-results.ts"), "utf8");
  const has = (s: string) => src.includes(s);
  t("積む計画に控え・後の関所・積み直しを渡す", has("ledger: ledger0, hold: (sw) => hold.get(sw) ?? null, rerun });"));
  const holdFn = src.slice(src.indexOf("async function finalCheckHoldsOf("), src.indexOf("function alignBeforeFinalChecks("));
  t("後の関所は名前をまとめて1回（finalCheckHoldsOf の中の stageUpHold は1回・名ごとの輪の中でない）", has("const hold = await finalCheckHoldsOf(sb, candNames,") && holdFn.length > 0
    && (holdFn.match(/stageUpHold\(/g) ?? []).length === 1 && holdFn.includes("const holdMap = stageUpHold(names.map((n) => ({ switch_name: n, stage: first })));")
    && holdFn.indexOf("stageUpHold(") < holdFn.indexOf("for (const sw of names) {"));
  t("後の関所の段の表は名前をまとめて1回で読む（.in）", holdFn.includes('.from("rollout_overrides").select("switch_name, stage").in("switch_name", names)'));
  t("--add の待ちは回の枠から（90秒の決め打ちに戻っていない）", has("const to = finalCheckAddTimeoutMs({ frameSec, startedMs: T0, nowMs: Date.now() });") && has("shell: true, timeout: to });") && !has("timeout: 90_000"));
  t("結果の行に --add の秒", has("--add ${sec}秒"));
  t("打ち切りの後に列と断りの控えを見る", has("finalCheckLabelSeen(queueNamesNow(), p.label), refusal = refusalSince(p.label, t1);"));
  t("控えを足して書く・台帳の行", has("mergeFinalCheckOutcomes(ledger0, finOut, { day, nowMs: Date.now(), close });") && has("writeFileSync(ledgerPath, JSON.stringify(ledger1, null, 1));") && has("wrote = await writeFinalCheckStuckLines(sb, stuck, day);"));
  t("積む前に作業ツリーを揃える（ループの前）", src.indexOf("const al = alignBeforeFinalChecks(process.cwd());") > 0 && src.indexOf("const al = alignBeforeFinalChecks(process.cwd());") < src.indexOf("for (const p of fin.plans) {"));
  t("最後の確かめの結果は 7日・ほかは24時間", has("const sinceFin = Math.min(since, Date.now() - FINAL_CHECK_RESULT_DAYS * 86_400_000);") && has("Date.parse(r.at) >= sinceFin);") && has(`String(job.env?.LLM_TEST_FINAL_CLAUDE ?? "").trim() !== "1") continue;`));
  const cond = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
  const gate = cond.slice(cond.indexOf("function openaiAddGateOf("), cond.indexOf("function openaiAddGate(job"));
  t("係の関所: openaiAddGateOf の1か所で取り分を引く", (cond.match(/finalCheckReserveFor\(/g) ?? []).length === 1 && gate.includes("finalCheckReserveFor(") && gate.includes("const capR = Math.max(0, cap - fr.usd);") && gate.includes("nightBudgetGate(openaiJobsForBudget(), mine, gateNowMsOf(job), capR)"));
  const nj = readFileSync(join(__dirname, "..", "exam-night-jobs.ts"), "utf8");
  const fm = NIGHT_RESULTS_MORNING_FRAME_MIN;
  t("朝の回は枠 600秒を渡す・係の打ち切り（10分）と同じ数", nightResultsMorningArgs("x.json").includes(`--frame-sec=${fm * 60}`) && fm === 10 && /nightResultsMorningArgs\(join\(MARKS[\s\S]{0,400}timeout: 10 \* 60_000/.test(cond));
  t("晩の初めの回は枠 300秒（timeoutMin 5）", /"--frame-sec=300"\], timeoutMin: 5 \}/.test(nj));
  t("流す時刻は純関数から（今晩 22時の決め打ちに戻っていない）", has("const when = brain === \"unknown\" ? null : finalCheckWhenOf({ nowMs: Date.now(), brain, env: process.env });")
    && has("notBeforeIso: when.notBeforeIso, night: when.night, brain });") && !has("tonightJst22Iso("));
}
{
  // 23) 昼の最後の確かめ（統括役 01/02 の続き②・KB 612ac823）: 送り先が OpenAI の朝の回は今日の昼 12時から・その日の晩の上限に数える
  const am = Date.parse("2027-01-03T06:35:00+09:00"), pm = Date.parse("2027-01-02T22:05:00+09:00");
  const w1 = finalCheckWhenOf({ nowMs: am, brain: "openai", env: {} });
  t("OpenAI の朝の回 → 今日の昼 12時・夜だけにしない", w1.night === false && w1.notBeforeIso === "2027-01-03T03:00:00.000Z", w1);
  t("昼 12時からの依頼はその日の晩の鍵（晩の上限が同じ）・朝 6時台のままなら前の晩の鍵", nightKeyOf(Date.parse(w1.notBeforeIso)) === "2027-01-03" && nightKeyOf(Date.parse("2027-01-03T22:00:00+09:00")) === "2027-01-03" && nightKeyOf(am) === "2027-01-02");
  t("Claude の送り先は今晩 22時（夜だけ）", (() => { const w = finalCheckWhenOf({ nowMs: am, brain: "claude", env: {} }); return w.night && w.notBeforeIso === "2027-01-03T13:00:00.000Z"; })());
  t("晩の回（22時台）は今晩（夜だけ）", (() => { const w = finalCheckWhenOf({ nowMs: pm, brain: "openai", env: {} }); return w.night && w.notBeforeIso === "2027-01-02T13:00:00.000Z"; })());
  t("止める口 FINAL_CHECK_DAY=off", finalCheckWhenOf({ nowMs: am, brain: "openai", env: { FINAL_CHECK_DAY: "off" } }).night === true);
  const p = { switch: "A_SW", label: "fin-a-sw-0103", only: ["q1"], why: "x" };
  const day = finalCheckAddArgv(p, { cwd: "C:/x", notBeforeIso: w1.notBeforeIso, night: w1.night, brain: "openai" });
  t("昼の依頼は --night なし・時刻は昼 12時・OpenAI の印あり", !day.includes("--night") && day.includes("--not-before=2027-01-03T03:00:00.000Z") && day.some((a) => /EXAM_BRAIN_PROVIDER=openai/.test(a)), day);
  t("既定（night を渡さない）は今まで通り --night", finalCheckAddArgv(p, { cwd: "C:/x", notBeforeIso: w1.notBeforeIso, brain: "claude" }).includes("--night"));
  // 係の昼の関所と合う: OpenAI の印のある最後の確かめは昼も流す（DeepSeek の試験だけ昼は止める）
  t("係の昼の関所は OpenAI の印の最後の確かめを止めない", examDayHoldWhy({ runner: "brain-exam", env: { A_SW: "on", LLM_TEST_FINAL_CLAUDE: "1", EXAM_BRAIN_PROVIDER: "openai" } }, new Date("2027-01-03T13:30:00+09:00"), {}) === null
    && examDayHoldWhy({ runner: "brain-exam", env: { A_SW: "on", LLM_TEST_FINAL_CLAUDE: "1" } }, new Date("2027-01-03T13:30:00+09:00"), {}) !== null);
}

{
  // 24) 1回に積む本数（統括役 01/02 の足し「1本だけ on の組が増えたら1朝2本では足りない・昼で1日の本数を上げられる形に（OpenAI の枠の中で）」）
  t("晩（Claude の送り先・晩の回）は今まで通り 2本", finalCheckPerDayMax({}, true) === 2 && finalCheckPerDayMax({ FINAL_CHECK_DAY_MAX: "6" }, true) === 2);
  t("昼は既定 4・FINAL_CHECK_DAY_MAX で上げ下げ（1〜8）", finalCheckPerDayMax({}, false) === FINAL_CHECK_DAY_MAX_DEFAULT && FINAL_CHECK_DAY_MAX_DEFAULT === 4 && finalCheckPerDayMax({ FINAL_CHECK_DAY_MAX: "6" }, false) === 6
    && finalCheckPerDayMax({ FINAL_CHECK_DAY_MAX: "20" }, false) === 8 && finalCheckPerDayMax({ FINAL_CHECK_DAY_MAX: "x" }, false) === 4 && finalCheckPerDayMax({ FINAL_CHECK_DAY_MAX: "0" }, false) === 4 && finalCheckPerDayMax({ FINAL_CHECK_DAY_MAX: " 1 " }, false) === 1);
  const nowA = Date.parse("2027-01-03T06:35:00+09:00");
  const many = planFinalChecks({ decisions: [1, 2, 3, 4, 5].map((i) => dec(`S${i}_SW`, "no_claude", [`q${i}`])), groups: [], jobs: [], nowMs: nowA, dayJst: "2027-01-03", limits: { perMorning: 4 } });
  t("昼の上限で案を作る（4本・5本目は後回し）", many.plans.length === 4 && many.skips.filter((s) => s.defer).length === 1, many);
  const night = trimFinalCheckPlans(many, 2);
  t("晩は 2本に切る・越えた案は後回しの印（控えに残る）", night.plans.length === 2 && night.skips.filter((s) => s.defer).length === 3 && night.skips.some((s) => /1回に 2本まで/.test(s.why)), night);
  t("上限の内なら切らない（同じ物を返す）", trimFinalCheckPlans(many, 4) === many);
  const src = readFileSync(join(__dirname, "..", "..", "audit-night-results.ts"), "utf8");
  t("配線: 昼の上限で案を作り、時刻が決まってから切る", src.includes("limits: { perMorning: Math.max(FINAL_CHECK_LIMITS.perMorning, finalCheckPerDayMax(process.env, false)) },")
    && src.includes("const perRun = finalCheckPerDayMax(process.env, when ? when.night : true);") && src.includes(": trimFinalCheckPlans(fin0, perRun);")
    && src.indexOf("const when = brain === \"unknown\" ? null : finalCheckWhenOf(") < src.indexOf(": trimFinalCheckPlans(fin0, perRun);"));
  // 積む前の早送り: 1本だけ on の組（one-<名>-<MMDD>）が待つ時も、その晩の main の組と同じ版のまま（統括役 01/02）
  t("同じ版の相手: 1本だけ on の組 → その晩の main の組・対は今まで通り", sameVersionPartners("one-aims-after-0102").includes("rt-main-0102") && sameVersionPartners("rt-on-0102").includes("rt-main-0102") && sameVersionPartners("nmk1890-off").includes("nmk1890-on"));
  t("配線: 積む前の早送りは sameVersionPartners で対の後ろを数える（pairPartnerLabels に戻っていない）", src.includes("const partnersOf = (label: string): PairPartnerRun[] => sameVersionPartners(label).flatMap(") && !src.includes("pairPartnerLabels(label).flatMap("));
}

{
  // 25) 配線の字を見る試験は、字があっても文が壊れていれば気づかない（01/02 に1度あった: 行の途中に // の注を入れて後ろの文を消し、字の試験は 150 ok のまま通った）
  //     ＝読む台本が文として読めるか（構文の誤り0）も見る
  for (const f of ["audit-night-results.ts", "exam-conductor.ts"]) {
    const text = readFileSync(join(__dirname, "..", "..", f), "utf8");
    const d = ts.transpileModule(text, { reportDiagnostics: true, fileName: f, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).diagnostics ?? [];
    t(`文として読める（${f}・構文の誤り0）`, d.length === 0, d.slice(0, 2).map((x) => ts.flattenDiagnosticMessageText(x.messageText, " ")));
  }
}

console.log(`final-check-auto: ${passed} ok / ${failed} NG`);
if (failed) process.exitCode = 1;
