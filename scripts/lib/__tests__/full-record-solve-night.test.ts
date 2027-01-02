// scripts/lib/__tests__/full-record-solve-night.test.ts — 全部の記録の物差しの夜の回（台帳 #1835 ①・#1682 ②）。作り物の番・答案・下書きだけ・LLM 0・DB 0
//   実行: npx tsx scripts/lib/__tests__/full-record-solve-night.test.ts
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  SOLVE_BUILD_SAMPLE_MAX, SOLVE_COLLECT_SKIP, SOLVE_DRAFT_ADDON_USD, SOLVE_DRAFT_BRAIN_AIX, SOLVE_PROBLEM_TYPE,
  parseSolveRun, solveDraftWanted, solveExamArgsOf, solveLabelOf, solveProblemIdOf, solveQueueCmdOf, solveRowsOf, solveRunCostOf, solveRunItemOf, solveCarryEnvOf, solveAddFileOf, solveLabelPartOf,
  solveSpecOf, solveSpecProblemOf, solveStaffTextsOf, solveTextOf, type SolveResultIn, type SolveRun,
} from "../full-record-solve-night";
import { FULL_RECORD_SOLVE_VERSION, agreeOfRow, parseSolveLines, solveAgreeOf, solveBrainOf, solveGoldOf, solveGroupOf, solveKeyOf, solveSummaryOf, type SolvePick, type SolveTurnIn } from "../full-record-solve";
import { problemsFileOf } from "../exam-problems-file";
import { resultProviderOk, solvePartOf, solveProblemsFileOf, solveRunFileOf, solveRunNameOf } from "../full-record-solve-night";
import { remarkSolveLines, solveMatMissOf } from "../full-record-solve-night"; // 2026-12-27 作業員W2（#1698）: 材料の欠けの印
import { SOLVE_DIR, rowProviderOf } from "../full-record-solve";
import { splitCmdArgs, BRAIN_USD_PER_REP, DRAFT_USD_PER_REP } from "../exam-plan";
import { jobExamCallsOf, snapDayOf } from "../exam-near-prep"; // 2026-12-27 作業員W2（#1698 ①②）: 係の下ごしらえが解く回を拾うか・写しの日
import { SOLVE_COMPOSE_READ, SOLVE_ITEMS, SOLVE_ITEM_NOTE, solveMorningLine, solvePairOf } from "../full-record-solve"; // 2026-12-27 作業員W2（#1835）: 止めた名札・書き方の例だけの欠け
import { solveBlockedOf, solveBlockedOfLog, solveBlockedTagsOf } from "../full-record-solve-night";
import { installBlockedRecord, writeBlockedRecord, TEST_BLOCKED_KEY } from "../exam-blocked-record"; // brain-exam の書き手 → --collect の読み手の約束を1つの試験で
import { tmpdir } from "node:os";
import { solveGoldShapeOf, solveGoldShapesOf, solveItemShapeOf, type SolveGoldShape } from "../full-record-solve-both"; // 2027-01-02 作業員W2（#2247 ②）
import { SOLVE_QUEUE_PRIORITY } from "../full-record-solve-night"; // 2027-01-02 作業員W2（#2249 ⑤）: 積む1行の並び
import { nightOpenaiEyeJob } from "../exam-night-openai-eye";
import { nightBaseJobDue } from "../exam-base-pin";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };

const NIGHT = "2026-12-26";
const convs = Array.from({ length: 60 }, (_, i) => `d${i.toString(16).padStart(7, "0")}`);
const FIT = convs.filter((c) => solveGroupOf(c) === "fit");
const HOLD = convs.filter((c) => solveGroupOf(c) === "hold");
const turnOf = (conv: string, d: number, act: string): SolveTurnIn => ({ conv, at: new Date(Date.UTC(2026, 9, 1 + d, 3)).toISOString(), n: d, scope: "in", status: "作り直せる（材料そろう）", scene: act.startsWith("aix") ? "property_share" : "question", act });
const pickOf = (tn: SolveTurnIn, why: SolvePick["why"] = "new"): SolvePick => ({ key: solveKeyOf(tn), conv: tn.conv, at: tn.at, n: tn.n ?? null, scene: tn.scene ?? null, group: solveGroupOf(tn.conv), why, gold: solveGoldOf(tn)! });
const custOf = (at: string, min = 30) => new Date(Date.parse(at) - min * 60_000).toISOString();
const STAFF = "ありがとうございます！かしこまりました。確認してまたご連絡致します。";

// 作り物の番: AIX の番・返信の番（同じ文）・返信の番（ブレインが AIX）・返信の番（下書きの生成の失敗）・結果の無い番・誤りの番・約束の番（近い文）
const T = [
  turnOf(FIT[0], 1, "aix:property_recommendation"), turnOf(FIT[1], 2, "reply:answer"), turnOf(FIT[2], 3, "reply:answer"),
  turnOf(FIT[3], 4, "reply:answer"), turnOf(FIT[4], 5, "reply:answer"), turnOf(HOLD[0], 6, "aix:viewing_schedule"), turnOf(FIT[5], 7, "reply:promise"),
];
const P = T.map((x) => pickOf(x));
const items = P.map((p, i) => solveRunItemOf(solveProblemIdOf(NIGHT, i), p, custOf(p.at)));
const RUN: SolveRun = { v: FULL_RECORD_SOLVE_VERSION, night: NIGHT, ref: "abc123def", label: solveLabelOf(NIGHT), problemsFile: "C:/Users/竹内 悠馬/.claude/exam-cache/full-record-solve/problems-2026-12-26.json", at: "2026-12-26T13:00:00.000Z", picks: P.length, sample: null, items, skipped: {} };
const brainAix = (action: string) => ({ reply_mode: "aix", action });
const brainReply = { reply_mode: "auto_reply", reply_direction: "お客様の質問に答える" };
const brainPromise = { reply_mode: "auto_reply", two_stage: "check", reply_direction: "確認して連絡すると約束する" };
const RESULTS: SolveResultIn[] = [
  { id: items[0].id, rep: 1, model: "deepseek-all", brain: brainAix("property_recommendation") },
  { id: items[1].id, rep: 2, model: "deepseek-all", brain: brainAix("viewing_schedule") }, // 2回目（1回目より後に読む）
  { id: items[1].id, rep: 1, model: "deepseek-all", brain: brainReply, draft: { text: STAFF } },
  { id: items[2].id, rep: 1, model: "deepseek-all", brain: brainAix("viewing_schedule"), draft: { text: null, skipped: SOLVE_DRAFT_BRAIN_AIX } },
  { id: items[3].id, rep: 1, model: "deepseek-all", brain: brainReply, draft: null, draftSkippedNote: "下書きの生成に失敗（試験の歯止め等・数えない）" },
  // items[4] は結果が無い
  { id: items[5].id, rep: 1, model: "deepseek-all", brain: null, error: "timeout" },
  { id: items[6].id, rep: 1, model: "deepseek-all", brain: brainPromise, draft: { text: "かしこまりました。確認してご連絡致します。" } },
  { id: "fr-261226-999", rep: 1, model: "deepseek-all", brain: brainReply }, // 番の表に無い
];
const staffOf = (id: string) => (id === items[1].id || id === items[2].id || id === items[3].id || id === items[6].id ? `${STAFF}\n―\n【AIX】物件のご案内` : null);
const usdOf = (id: string) => (id === items[0].id ? 0.031 : 0.027);

t("問題の id と印: fr-YYMMDD-NNN（spec の q 番号とぶつからない）・晩ごとの印 frs-<晩>", () => {
  assert.equal(solveProblemIdOf(NIGHT, 0), "fr-261226-001");
  assert.equal(solveProblemIdOf(NIGHT, 119), "fr-261226-120");
  assert.equal(new Set(Array.from({ length: 400 }, (_, i) => solveProblemIdOf(NIGHT, i))).size, 400, "1晩の上限の上限 400 まで重ならない");
  assert.equal(solveLabelOf(NIGHT), "frs-2026-12-26");
  assert.ok(items.every((x) => !/^q\d/.test(x.id)));
});

t("問題の形: 正解は竹内さんの一手の符号の写し・言ってはいけない側は空・回す所は brain・札に場面と組・why は札だけ", () => {
  const s = solveSpecOf(P[0], { fullConv: `${FIT[0]}-0000-0000-0000-000000000000`, custAt: custOf(P[0].at) });
  assert.equal(s.type, SOLVE_PROBLEM_TYPE); assert.deepEqual(s.accept, ["AIX:property_recommendation"]); assert.deepEqual(s.mustNot, []); assert.equal(s.stage, "brain");
  assert.ok(s.tags!.includes("場面:property_share") && s.tags!.includes("組:fit") && s.tags!.includes("書き手:竹内さん"));
  assert.notEqual(s.accept, P[0].gold.accept, "正解の配列は写し（番の表の正解を書き換えない）");
  const sp = solveSpecOf(P[6], { fullConv: "x", custAt: custOf(P[6].at) });
  assert.deepEqual(sp.accept, ["2段"], "約束の番は 2段");
  assert.equal(solveSpecOf(pickOf(T[5]), { fullConv: "x", custAt: custOf(T[5].at) }).tags!.includes("組:hold"), true);
});
t("作る前の自己点検（悪い入力）: 正解が無い・お客様の時刻が送信より後・読めない時刻は止める", () => {
  assert.equal(solveSpecProblemOf({ conv: "c", at: custOf(P[0].at), accept: ["返信"] }, P[0].at), null);
  assert.match(String(solveSpecProblemOf({ conv: "c", at: custOf(P[0].at), accept: [] }, P[0].at)), /正解/);
  assert.match(String(solveSpecProblemOf({ conv: "c", at: new Date(Date.parse(P[0].at) + 60_000).toISOString(), accept: ["返信"] }, P[0].at)), /送信より後/);
  assert.match(String(solveSpecProblemOf({ conv: "c", at: "x", accept: ["返信"] }, P[0].at)), /読めない/);
});
t("下書きの段を回す番＝竹内さんが返信した番だけ（約束も）・AIX の番は回さない", () => {
  assert.deepEqual(items.map((x) => x.draft), [false, true, true, true, true, false, true]);
  assert.equal(solveDraftWanted(solveGoldOf({ act: "aix:unknown" })!), false);
});

t("竹内さんの文: 通の区切りで分け、AIX の通は入れない（手打ちの文だけ）", () => {
  assert.deepEqual(solveStaffTextsOf(`${STAFF}\n―\n【AIX】物件のご案内\n―\n  追伸です  `), [STAFF, "追伸です"]);
  assert.deepEqual(solveStaffTextsOf(null), []);
  assert.deepEqual(solveStaffTextsOf("【AIX】だけ"), []);
});
t("文の判定: 見張りと同じ読み（同じ＝same・近い＝same_meaning・余計な一手＝partial）・測れない物は null", () => {
  const g = solveGoldOf({ act: "reply:answer" })!;
  assert.equal(solveTextOf(g, { text: STAFF }, [STAFF]), "same");
  assert.equal(solveTextOf(g, { text: "かしこまりました。確認してご連絡致します。" }, [STAFF]), "same_meaning");
  assert.equal(solveTextOf(g, { text: "内覧は土曜日の10時はいかがでしょうか？" }, [STAFF]), "partial");
  assert.equal(solveTextOf(g, { text: null, skipped: SOLVE_DRAFT_BRAIN_AIX }, [STAFF]), "no_draft", "竹内さんは返信したのにブレインが AIX＝外れ");
  assert.equal(solveTextOf(g, { text: null, skipped: "こちらの通の後（お客様の今の発言が無い）" }, [STAFF]), null, "こちらの通の後は測れない");
  assert.equal(solveTextOf(g, { text: STAFF }, [STAFF], { skippedNote: "下書きの生成に失敗" }), null, "生成の失敗は測れない（外れにしない）");
  assert.equal(solveTextOf(g, null, [STAFF]), null, "下書きの段を回していない");
  assert.equal(solveTextOf(g, { text: STAFF }, []), null, "竹内さんの文が無い");
  assert.equal(solveTextOf(solveGoldOf({ act: "aix:property_recommendation" })!, { text: STAFF }, [STAFF]), null, "AIX の番は文を比べない");
});
t("一致の数え: partial は外れ（本番の見張りの一致と同じ・前は null で文の一致を高く見せていた）", () => {
  const g = solveGoldOf({ act: "reply:answer" })!, b = solveBrainOf(brainReply as never);
  assert.equal(solveAgreeOf(g, b, { text: "partial" }).text, false);
  assert.equal(solveAgreeOf(g, b, { text: "same_meaning" }).text, true);
  assert.equal(solveAgreeOf(g, b, { text: "no_draft" }).text, false);
  assert.equal(solveAgreeOf(g, b, { text: "na" }).text, null);
});

t("番の表の読み: 正しい表は通す・頭の崩れ・id の形・重なり・鍵の食い違いは訳を返す（黙って0問にしない）", () => {
  assert.equal(parseSolveRun(JSON.parse(JSON.stringify(RUN))).why, null);
  assert.match(String(parseSolveRun(null).why), /読めない/);
  assert.match(String(parseSolveRun({ ...RUN, night: "12/26" }).why), /頭/);
  assert.match(String(parseSolveRun({ ...RUN, items: [{ ...items[0], id: "q123" }] }).why), /崩れ/);
  assert.match(String(parseSolveRun({ ...RUN, items: [items[0], items[0]] }).why), /重なっている/);
  assert.match(String(parseSolveRun({ ...RUN, items: [{ ...items[0], key: "x|y" }] }).why), /崩れ/);
});

t("解く回の引数: 置き場は1つ（--problems）・ブレインまで＋返信の番だけ下書き・判定なし・1回・テスト専用の会話・前の取り置きと RAG の選びは付けない", () => {
  const a = solveExamArgsOf(RUN);
  assert.equal(a[0], "scripts/brain-exam.ts");
  for (const x of ["--stage=brain", "--no-judge", "--repeat=1", "--conv=auto", `--label=${RUN.label}`]) assert.ok(a.includes(x), x);
  assert.equal(a.find((x) => x.startsWith("--draft-ids="))!.slice(12).split(",").length, 5, "返信の番 5 だけ下書き");
  assert.ok(!a.some((x) => /^--(?:baseline|select)/.test(x)), "--baseline・--select は付けない");
  // 2026-12-27（#1698・統括役 08:5x の決め ①）: --only に番の表の全部の id（並びも同じ）＝係の下ごしらえが拾える
  assert.deepEqual(a.find((x) => x.startsWith("--only="))!.slice(7).split(","), items.map((x) => x.id));
  const viaQueue = splitCmdArgs(a.join(" "));
  const pk = problemsFileOf(viaQueue);
  assert.equal(pk.refuse, null); assert.equal(pk.path, RUN.problemsFile, "係の splitCmdArgs を通しても空白のある道が1つの引数で届く");
});
t("係の下ごしらえが解く回を拾う（構造・#1698 ①）: 積む1行の --cmd を係と同じ splitCmdArgs で分けると jobExamCallsOf の組が1つ＝番の表の全部の id・同じ置き場・下書きは返信の番だけ", () => {
  const c = solveQueueCmdOf(RUN, { cwd: "C:/wt/x", capUsd: 1 });
  const inner = /--cmd="(.*)"$/.exec(c)?.[1]?.replace(/\\"/g, '"') ?? "";
  const calls = jobExamCallsOf({ runner: "cmd", cmds: [splitCmdArgs(inner)] });
  assert.equal(calls.skip, null, String(calls.skip)); assert.equal(calls.groups.length, 1);
  const g = calls.groups[0];
  assert.deepEqual(g.ids, items.map((x) => x.id)); assert.equal(g.problems, RUN.problemsFile, "空白のある置き場の道が1つで届く（下ごしらえも同じ問題を解く）");
  assert.deepEqual(g.draftIds, items.filter((x) => x.draft).map((x) => x.id)); assert.equal(g.stage, "brain");
  // 自己点検: 前の形（--only なし）は「問題が決まっていない」で外れる＝12/26 の晩の5本と同じ（この試験が止める）
  const old = jobExamCallsOf({ runner: "cmd", cmds: [splitCmdArgs(inner.replace(/ --only=\S+/, ""))] });
  assert.equal(old.groups.length, 0); assert.ok(old.skipped.some((s) => s.includes("--only なし")), JSON.stringify(old.skipped));
});
t("係の順番待ちの1行: 夜だけ・cmd・上限つき・DeepSeek だけの env・中の台本は scripts/ の .ts から始まる", () => {
  const c = solveQueueCmdOf(RUN, { cwd: "C:/wt/x", capUsd: 4.9 });
  for (const x of ["--add", "--night", "--runner=cmd", "--cap-usd=4.9", "LLM_TEST_MODE=deepseek-all", "EXAM_OPENAI_SPARE=off", `--label=${RUN.label}`, "--priority=10"]) assert.ok(c.includes(x), x);
  // 2027-01-02 作業員W2（#2249 ⑤）: 並びは毎晩の回（night-oa・night-base）の後ろ＝毎晩の回を作る関数が付ける並びより大きい（数を写さず、作る関数の答えと比べる）
  const oaJob = nightOpenaiEyeJob({ id: "1", env: {} }, "2027-01-02", ["q001"], {}).job as { priority?: number } | null;
  const baseJob = nightBaseJobDue(null, new Date("2027-01-02T12:30:00.000Z"), { cwd: "C:/wt/x" }).job as { priority?: number } | null; // JST 21:30
  assert.ok(oaJob && typeof oaJob.priority === "number" && baseJob && typeof baseJob.priority === "number", "毎晩の回の並びが読める");
  assert.ok(SOLVE_QUEUE_PRIORITY > oaJob!.priority! && SOLVE_QUEUE_PRIORITY > baseJob!.priority!, `積む1行 ${SOLVE_QUEUE_PRIORITY}・night-oa ${oaJob!.priority}・night-base ${baseJob!.priority}`);
  assert.ok(new RegExp(`--priority=${SOLVE_QUEUE_PRIORITY}( |$)`).test(c) && (c.match(/--priority=/g) ?? []).length === 1, "積む1行の並びは1つ");
  assert.ok(solveQueueCmdOf({ ...RUN, provider: "openai" as const, label: solveLabelOf(NIGHT, "openai") }, { cwd: "C:/wt/x", capUsd: 4 }).includes(`--priority=${SOLVE_QUEUE_PRIORITY}`), "OpenAI の回も同じ並び");
  const cond = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
  assert.ok(/if \(arg\("priority"\)\) \(base as Record<string, unknown>\)\.priority = Number\(arg\("priority"\)\);/.test(cond), "係が --priority を依頼に写す");
  // 2026-12-27（#1698・統括役 08:5x の決め ②）: 写しの日は晩（JST 4時をまたいでも同じ日・下ごしらえも同じ env）
  const env = /--env=(\S+)/.exec(c)?.[1] ?? "";
  assert.ok(env.split(",").includes(`EXAM_DB_SNAPSHOT_DAY=${RUN.night}`), env);
  assert.equal(snapDayOf(Object.fromEntries(env.split(",").map((kv) => kv.split("=") as [string, string])), Date.parse("2026-12-27T20:30:00Z")), RUN.night, "朝の5時半（JST）に流れても写しの日は晩");
  const inner = /--cmd="(.*)"$/.exec(c)?.[1]?.replace(/\\"/g, '"') ?? "";
  assert.match(inner, /^scripts\/[\w./-]+\.ts(\s|$)/, "係の --cmd の決まり（scripts/ の .ts から）");
  assert.ok(!/FINAL_CLAUDE|ALLOW_CLAUDE|EXAM_OPENAI_SPARE=on/.test(c), "Claude・OpenAI の道は付けない");
});
t("費用の見込み: ブレインの段の実額×番＋返信の番の下書きの上乗せ（係の見込みと同じ差）・実額が無ければ出さない・上限の目安は最低 $0.5", () => {
  assert.equal(SOLVE_DRAFT_ADDON_USD, Math.round((DRAFT_USD_PER_REP - BRAIN_USD_PER_REP) * 10_000) / 10_000);
  assert.deepEqual(solveRunCostOf(items, { perTurn: null, p90: null }), { usd: null, hi: null, capUsd: null });
  const c = solveRunCostOf(items, { perTurn: 0.0271, p90: 0.0323 });
  assert.equal(c.usd, Math.round((7 * 0.0271 + 5 * SOLVE_DRAFT_ADDON_USD) * 100) / 100);
  assert.ok((c.hi ?? 0) >= (c.usd ?? 0)); assert.ok((c.capUsd ?? 0) >= 0.5);
  const big = solveRunCostOf(Array.from({ length: 120 }, (_, i) => ({ draft: i % 2 === 0 })), { perTurn: 0.0271, p90: 0.0323 });
  assert.ok((big.usd ?? 0) > 3 && (big.usd ?? 0) < 4, `120番 約 $3〜4（${big.usd}）`);
});

t("行にする: 番ごとに最初の回だけ・結果の無い番は書かない・誤りは解けなかった行・番の表に無い id は数えるだけ・文は返信の番だけ", () => {
  const out = solveRowsOf(RUN, RESULTS, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-26T20:00:00.000Z" });
  assert.equal(out.rows.length, 6, "7番のうち結果の無い1番は書かない");
  assert.equal(out.skip[SOLVE_COLLECT_SKIP.noResult], 1); assert.equal(out.skip[SOLVE_COLLECT_SKIP.notInRun], 1);
  const by = new Map(out.rows.map((r) => [r.key, r]));
  const r1 = by.get(items[1].key)!;
  assert.deepEqual(r1.brain?.codes, ["返信"], "rep 2 の AIX ではなく rep 1 の返信");
  assert.equal(r1.text, "same"); assert.ok(r1.replyKind, "返信の型は下書きから");
  assert.equal(by.get(items[2].key)!.text, "no_draft");
  assert.equal(by.get(items[3].key)!.text, null, "下書きの生成の失敗は測れない");
  assert.equal(by.get(items[0].key)!.text, null, "AIX の番は文を比べない");
  const r5 = by.get(items[5].key)!;
  assert.equal(r5.brain, null); assert.equal(r5.err, "timeout");
  assert.equal(by.get(items[6].key)!.text, "same_meaning");
  assert.equal(by.get(items[0].key)!.usd, 0.031);
  assert.deepEqual(out.text, { same: 1, no_draft: 1, 測れない: 1, same_meaning: 1 }, "文の数え（返信の番 5 のうち結果のある 4）");
  const ag = agreeOfRow(r1);
  assert.equal(ag.route, true); assert.equal(ag.text, true);
  assert.equal(agreeOfRow(by.get(items[2].key)!).text, false);
});
t("行にする: 行に本文が入らない（下書き・竹内さんの文）・今の行の読みで崩れない・同じ晩に2回流しても増えない", () => {
  const out = solveRowsOf(RUN, RESULTS, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-26T20:00:00.000Z" });
  const js = out.rows.map((r) => JSON.stringify(r)).join("\n");
  assert.ok(!js.includes("確認して") && !js.includes("物件のご案内"), "下書き・竹内さんの文は行に入れない");
  const back = parseSolveLines(js);
  assert.equal(back.bad, 0); assert.equal(back.rows.length, out.rows.length);
  const again = solveRowsOf(RUN, RESULTS, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-26T21:00:00.000Z", existing: out.rows });
  assert.equal(again.rows.length, 0); assert.equal(again.skip[SOLVE_COLLECT_SKIP.sameNight], 6);
  const other = solveRowsOf({ ...RUN, night: "2026-12-27" }, RESULTS, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-27T20:00:00.000Z", existing: out.rows });
  assert.equal(other.rows.length, 6, "ほかの晩の行は止めない（毎晩ずらして解く）");
});
t("数え（朝の1行の元）: 文の欄は返信の番で測れた行だけ（n）・解けなかった番は一致の n に入れない", () => {
  const out = solveRowsOf(RUN, RESULTS, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-26T20:00:00.000Z" });
  const s = solveSummaryOf(out.rows, { nowIso: "2026-12-27T00:00:00.000Z" });
  assert.equal(s.solved, 5); assert.equal(s.failed, 1);
  assert.equal(s.items.text.n, 3, "same・no_draft・same_meaning の3（生成の失敗は入れない）");
  assert.equal(s.items.text.k, 2);
});

t("台本の配線（構造）: 作る台本は LLM を呼ばない・昼は試しだけ・書くのは置き場と番の表と積む1行の3つ・spec と problems.json は書かない", () => {
  const src = readFileSync(join(__dirname, "..", "..", "full-record-solve-build.ts"), "utf8").replace(/\r\n/g, "\n"); // 取り出しで CRLF になる手元（core.autocrlf）でも同じ
  assert.ok(!/setupLlmTest|llm-test-harness|deepseek-client|anthropic|embedding|generate-reply|llm-alt-provider|from "openai"|new OpenAI\(/i.test(src), "LLM・埋め込みの入口が無い（送り先の名の openai と余りの関所の読みは LLM を呼ばない）");
  assert.ok(src.indexOf("SOLVE_BUILD_SAMPLE_MAX") > 0 && src.indexOf("SOLVE_BUILD_SAMPLE_MAX)") < src.indexOf("createClient(url"), "昼の守りは DB の前");
  assert.equal(SOLVE_BUILD_SAMPLE_MAX, 5);
  assert.equal((src.match(/writeFileSync\(/g) ?? []).length, 3); // 2027-01-01 統括役（#2247）: 3つ目＝積む1行の置き場（add-<晩>.txt・solveAddFileOf）
  assert.ok(/writeFileSync\(problemsFile,/.test(src) && /writeFileSync\(solveRunFileOf\(root, night, provider, part\),/.test(src) && /writeFileSync\(af, addLine/.test(src));
  // 送り先（B）: 守りか OpenAI の余りの関所が断ったら積む1行を出さない＝1行より前で止める・OpenAI の余りの関所は DB の読みだけ（中で読む）
  assert.ok(src.indexOf("if (!guard.ok || !spareOk)") > 0 && src.indexOf("if (!guard.ok || !spareOk)") < src.indexOf("solveQueueCmdOf(run, {"), "断られた時は1行の前で止める");
  assert.match(src, /await import\("\.\/lib\/exam-openai-spare-read"\)/);
  assert.ok(!/^import\s+(?!type)[^;]*from "\.\/lib\/exam-openai-spare/m.test(src), "余りの関所は OpenAI の回だけ中で読む（DeepSeek の回の読み込みを増やさない）");
  assert.match(src, /planExamProvider\(\{\s*mode: "on", manual: \{ brain: true, writer: true \}/, "brain-exam の回の頭と同じ名指しの OpenAI の回の決め");
  assert.ok(!/spec\.json|brain-exam\/problems\.json/.test(src.replace(/^\s*\/\/.*$/gm, "")), "spec.json・problems.json の道を持たない（注の外）");
  assert.ok(!/^import\s+(?!type)[^;]*from "\.\/brain-exam-add"/m.test(src), "brain-exam-add は中で読む（台本の入口を走らせない）");
  assert.match(src, /await import\("\.\/brain-exam-add"\)/);
  assert.ok(!/\.limit\((?!1\))/.test(src), ".limit は1行の読みだけ（全件は fetchAllRows）");
  assert.match(src, /fetchAllRows<\{ id: string \}>/);
  assert.ok(!/console\.log\([^)]*(?:raw|customer_name|staffText)/.test(src), "名前・文を出さない");
});
t("台本の配線（構造）: 行にする所は DB の口を持たず、部品は --collect の中で読む（--plan・--summarize の読み込みを増やさない）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "full-record-solve.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(!/from "@supabase|createClient\(|setupLlmTest\(|\bfetch\(|llm-test-harness/.test(src));
  assert.match(src, /else if \(flag\("collect"\)\) collect\(\)/);
  assert.match(src, /await import\("\.\/lib\/full-record-solve-night"\)/);
  assert.ok(!/^import \{[^}]*\} from "\.\/lib\/full-record-solve-night"/m.test(src), "値の import は無い（型だけ）");
  const lib = readFileSync(join(__dirname, "..", "full-record-solve-night.ts"), "utf8").replace(/\r\n/g, "\n"); // 下の ;$ の線（m）は CRLF だと外れる
  assert.ok(!/from "@supabase|createClient\(|setupLlmTest\(|\bfetch\(|llm-test-harness/.test(lib), "部品の側も DB・LLM の口が無い");
  assert.match(lib, /^import type \{ ExamSpec \} from "\.\.\/brain-exam-add";$/m, "brain-exam-add は型だけ");
});


// ─── 送り先（統括役 12/26 21:5x の B）──────────────────────────────────────────────────
t("送り先の印と置き場: DeepSeek は今まで通り（frs-<晩>・full-record-solve）・OpenAI は frs-oa-<晩>・別の置き場・比べの回は印と名の後ろに part", () => {
  assert.equal(solveLabelOf(NIGHT), "frs-2026-12-26"); assert.equal(solveLabelOf(NIGHT, "deepseek"), "frs-2026-12-26");
  assert.equal(solveLabelOf(NIGHT, "openai"), "frs-oa-2026-12-26"); assert.equal(solveLabelOf(NIGHT, "openai", "pair"), "frs-oa-2026-12-26-pair");
  assert.notEqual(solveLabelOf(NIGHT, "openai"), solveLabelOf(NIGHT), "同じ印の続きで前の送り先が継がれない");
  const root = "C:/x/exam-cache";
  assert.equal(solveRunFileOf(root, NIGHT), join(SOLVE_DIR(root), "run-2026-12-26.json"));
  assert.equal(solveRunFileOf(root, NIGHT, "openai", "pair"), join(SOLVE_DIR(root, "openai"), "run-2026-12-26-pair.json"));
  assert.equal(solveProblemsFileOf(root, NIGHT, "openai"), join(SOLVE_DIR(root, "openai"), "problems-2026-12-26.json"));
  assert.deepEqual(solvePartOf(""), { part: null, why: null }); assert.deepEqual(solvePartOf("pair"), { part: "pair", why: null });
  for (const bad of ["Pair", "pa ir", "../x", "a".repeat(13), "pair-1"]) assert.ok(solvePartOf(bad).why, bad);
  assert.deepEqual(solveRunNameOf("run-2026-12-26.json"), { night: NIGHT, part: null });
  assert.deepEqual(solveRunNameOf("run-2026-12-26-pair.json"), { night: NIGHT, part: "pair" });
  for (const bad of ["plan-2026-12-26.json", "run-2026-12-26.json.bak", "run-2026-12-26-.json", "run-12-26.json"]) assert.equal(solveRunNameOf(bad), null, bad);
});

const OA_RUN: SolveRun = { ...RUN, label: solveLabelOf(NIGHT, "openai"), provider: "openai" };
t("番の表の読み（送り先）: 印が送り先と回の分けから決まる物と同じ・知らない送り先と回の分けは止める", () => {
  assert.ok(parseSolveRun(RUN).run, "今までの番の表（送り先なし）は DeepSeek として読める");
  assert.ok(parseSolveRun(OA_RUN).run);
  assert.ok(parseSolveRun({ ...OA_RUN, label: solveLabelOf(NIGHT, "openai", "pair"), part: "pair" }).run);
  assert.match(parseSolveRun({ ...RUN, provider: "openai" }).why ?? "", /印が送り先と合わない/, "DeepSeek の印のまま OpenAI にしない");
  assert.match(parseSolveRun({ ...OA_RUN, provider: undefined }).why ?? "", /印が送り先と合わない/);
  assert.match(parseSolveRun({ ...RUN, provider: "claude" as never }).why ?? "", /送り先が読めない/);
  assert.match(parseSolveRun({ ...OA_RUN, part: "Pair!" }).why ?? "", /回の分けが読めない/);
  assert.equal(rowProviderOf(OA_RUN), "openai"); assert.equal(rowProviderOf(RUN), "deepseek");
});

t("係の順番待ちの1行（送り先）: DeepSeek は EXAM_PROVIDER_AUTO=off で OpenAI の札なし・OpenAI はブレインも書き手も OpenAI で余りの関所 on・どちらも Claude の札なし", () => {
  const d = solveQueueCmdOf(RUN, { cwd: "C:/wt/x", capUsd: 0.5 });
  assert.ok(d.includes("EXAM_PROVIDER_AUTO=off") && !/EXAM_BRAIN_PROVIDER|EXAM_WRITER_PROVIDER/.test(d), d);
  const o = solveQueueCmdOf(OA_RUN, { cwd: "C:/wt/x", capUsd: 4 });
  for (const x of ["--label=frs-oa-2026-12-26", "--cap-usd=4", "LLM_TEST_MODE=deepseek-all", "EXAM_OPENAI_SPARE=off", "EXAM_BRAIN_PROVIDER=openai", "EXAM_WRITER_PROVIDER=openai", "EXAM_PROVIDER_AUTO=on"]) assert.ok(o.includes(x), x);
  assert.ok(!/FINAL_CLAUDE|ALLOW_CLAUDE|EXAM_OPENAI_SPARE=on/.test(o));
  const inner = /--cmd="(.*)"$/.exec(o)?.[1]?.replace(/\\"/g, '"') ?? "";
  assert.ok(inner.includes("--label=frs-oa-2026-12-26"), "brain-exam の結果の名も OpenAI の印（DeepSeek の結果の続きにしない）");
});

t("行にする（送り先）: 行に送り先の札・OpenAI の回は道の札をブレインの版に・答案の送り先が番の表と違う結果は書かない・ほかの送り先の同じ晩の行は止めにしない", () => {
  const prof = { brain: "brain_fresh@v3", writer: "reply_generate@v2" };
  const oaRes: SolveResultIn[] = RESULTS.map((r) => ({ ...r, profiles: prof }));
  const o = solveRowsOf(OA_RUN, oaRes, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-27T00:00:00.000Z" });
  const d0 = solveRowsOf(RUN, RESULTS, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-27T00:00:00.000Z" });
  assert.equal(o.rows.length, d0.rows.length); assert.ok(o.rows.every((r) => r.provider === "openai" && r.model === "openai:brain_fresh@v3"), JSON.stringify(o.rows.map((r) => r.model)));
  assert.ok(d0.rows.every((r) => r.provider === "deepseek" && r.model === "deepseek-all"));
  assert.deepEqual(o.text, d0.text, "文の判定は送り先で変わらない（同じ答案なら同じ）");
  // 悪い入力: OpenAI の回なのに答案に版が無い（DeepSeek で解いた）／DeepSeek の回なのに答案に OpenAI の版
  const mix = solveRowsOf(OA_RUN, RESULTS.map((r, i) => ({ ...r, profiles: i % 2 ? prof : { brain: null, writer: null } })), { staffTextOf: staffOf, usdOf, nowIso: "2026-12-27T00:00:00.000Z" });
  assert.ok((mix.skip[SOLVE_COLLECT_SKIP.otherProvider] ?? 0) >= 1, JSON.stringify(mix.skip));
  assert.ok(mix.rows.length < o.rows.length);
  const dsBad = solveRowsOf(RUN, RESULTS.map((r) => ({ ...r, profiles: prof })), { staffTextOf: staffOf, usdOf, nowIso: "2026-12-27T00:00:00.000Z" });
  assert.equal(dsBad.rows.length, 0, "DeepSeek の回に OpenAI の答案は1行も書かない");
  assert.equal(resultProviderOk("openai", {}), true, "版の欄の無い古い答案は番の表を信じる"); assert.equal(resultProviderOk("openai", { profiles: { brain: "b", writer: null } }), false, "書き手だけ DeepSeek も混ぜない");
  assert.equal(resultProviderOk("deepseek", { profiles: { brain: null, writer: "w" } }), false);
  // 同じ晩・同じ番でも、ほかの送り先の行は「もうある」にしない（置き場が別・比べの回が書けなくならない）
  const again = solveRowsOf(OA_RUN, oaRes, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-27T00:00:00.000Z", existing: d0.rows });
  assert.equal(again.rows.length, o.rows.length);
  const same = solveRowsOf(OA_RUN, oaRes, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-27T00:00:00.000Z", existing: o.rows });
  assert.equal(same.rows.length, 0, "同じ送り先の同じ晩の行がある＝書かない（今まで通り）");
});

// ─── 材料の欠けの印（2026-12-27 作業員W2・#1698・統括役 08:1x の承認）──────────────────────────────
t("材料の欠けの記録: matmiss.json の byProblem だけ（? と 0 以下・数でない物は捨てる）・欠け 0 の記録も記録・形の違う物は記録なし", () => {
  const m = solveMatMissOf({ at: "2026-12-26T23:06:56.342Z", skip: 7, keyed: { match_conductor_focus: 5 }, byProblem: { [items[0].id]: 3, [items[1].id]: "5", "?": 2, [items[2].id]: 0, [items[3].id]: -1, [items[4].id]: "x" } });
  assert.equal(m.has, true); assert.equal(m.skip, 7); assert.equal(m.problems, 2);
  assert.deepEqual(items.map((x) => m.of(x.id)), [3, 5, 0, 0, 0, 0, 0]);
  assert.equal(m.of("?"), 0, "問題の分からない欠けは問題に付けない");
  const zero = solveMatMissOf({ at: "x", skip: 0, keyed: {}, byProblem: {} });
  assert.equal(zero.has, true, "欠け 0 の回（pair の形）も記録がある＝印 0 を付ける"); assert.equal(zero.of(items[0].id), 0);
  for (const bad of [null, undefined, [], "x", 3]) { const z = solveMatMissOf(bad); assert.equal(z.has, false, String(bad)); assert.equal(z.of(items[0].id), 0); }
  assert.equal(solveMatMissOf({ byProblem: [1, 2] }).problems, 0); assert.equal(solveMatMissOf({ skip: "x" }).skip, 0);
});
t("行にする（材料の欠け）: 記録のある回は行に matMiss（欠けなし 0）・記録の無い回は欄を持たない（今までの形）・数えは欠けた答えを一致に入れない", () => {
  const m = solveMatMissOf({ skip: 6, byProblem: { [items[1].id]: 3, [items[6].id]: 3 } });
  const out = solveRowsOf(RUN, RESULTS, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-26T20:00:00.000Z", matMissOf: m.of });
  const by = new Map(out.rows.map((r) => [r.key, r]));
  assert.equal(by.get(items[1].key)!.matMiss, 3); assert.equal(by.get(items[6].key)!.matMiss, 3); assert.equal(by.get(items[0].key)!.matMiss, 0);
  assert.equal(by.get(items[5].key)!.matMiss, 0, "解けなかった行にも記録の数");
  const plain = solveRowsOf(RUN, RESULTS, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-26T20:00:00.000Z" });
  assert.ok(plain.rows.every((r) => !("matMiss" in r)), "記録の無い回は欄を持たない");
  const noRec = solveRowsOf(RUN, RESULTS, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-26T20:00:00.000Z", matMissOf: null });
  assert.deepEqual(noRec.rows, plain.rows, "null は渡さないのと同じ");
  // 読み戻しても印は残る・数えは欠けた2番（返信の当たり same と約束の same_meaning）を数えない
  const back = parseSolveLines(out.rows.map((r) => JSON.stringify(r)).join("\n"));
  assert.equal(back.bad, 0); assert.equal(back.rows.find((r) => r.key === items[1].key)!.matMiss, 3);
  const s = solveSummaryOf(out.rows, { nowIso: "2026-12-27T00:00:00.000Z" });
  assert.equal(s.solved, 3, "解けた5番のうち欠けた2番を数えない"); assert.equal(s.failed, 1, "解けなかった番は今まで通り（欠けた答えは解けなかったに入れない）");
  assert.deepEqual(s.matMiss, { keys: 2, rows: 2, composeOnly: 0 });
  assert.equal(s.items.text.n, 1, "文は欠けていない no_draft の1番だけ");
});
t("書いた行の印の付け直し: 同じ晩・同じ送り先・番の表の番の行だけ・ほかの行と読めない行と空行は文のまま・2回目は 0", () => {
  const m = solveMatMissOf({ skip: 3, byProblem: { [items[1].id]: 3 } });
  const oa = solveRowsOf(OA_RUN, RESULTS.map((r) => ({ ...r, profiles: { brain: "b@1", writer: "w@1" } })), { staffTextOf: staffOf, usdOf, nowIso: "2026-12-27T00:00:00.000Z" });
  const ds = solveRowsOf(RUN, RESULTS, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-27T00:00:00.000Z" });
  const otherNight = solveRowsOf({ ...OA_RUN, night: "2026-12-25" }, RESULTS.map((r) => ({ ...r, profiles: { brain: "b@1", writer: "w@1" } })), { staffTextOf: staffOf, usdOf, nowIso: "2026-12-26T00:00:00.000Z" });
  const lines = [...otherNight.rows.slice(0, 2).map((r) => JSON.stringify(r)), "{ 読めない行", ...oa.rows.map((r) => JSON.stringify(r)), ...ds.rows.slice(0, 2).map((r) => JSON.stringify(r)), ""];
  const text = lines.join("\n");
  const a = remarkSolveLines(text, OA_RUN, { matMiss: m.of });
  assert.equal(a.seen, oa.rows.length, "OpenAI の同じ晩の番の行だけ見る（ほかの晩・DeepSeek の行は見ない）");
  assert.equal(a.changed, oa.rows.length, "記録のある回は全部の行に印（欠けなし 0 も）");
  const outLines = a.text.split("\n");
  assert.equal(outLines.length, lines.length, "行の数と並びは同じ");
  for (const i of [0, 1, 2, lines.length - 3, lines.length - 2, lines.length - 1]) assert.equal(outLines[i], lines[i], `${i} 行目は文のまま`);
  const back = parseSolveLines(a.text);
  assert.equal(back.bad, 1, "読めない行は読めないまま残す");
  const oaBack = back.rows.filter((r) => r.provider === "openai" && r.night === NIGHT);
  assert.equal(oaBack.find((r) => r.key === items[1].key)!.matMiss, 3); assert.ok(oaBack.filter((r) => r.key !== items[1].key).every((r) => r.matMiss === 0));
  assert.ok(back.rows.filter((r) => r.night !== NIGHT || r.provider !== "openai").every((r) => !("matMiss" in r)), "ほかの行に欄を足さない");
  // 2回目は変わらない・本文の要らない所（鍵・正解・答案）は変えない
  const b = remarkSolveLines(a.text, OA_RUN, { matMiss: m.of });
  assert.equal(b.changed, 0); assert.equal(b.text, a.text);
  const before = parseSolveLines(text).rows.find((r) => r.key === items[1].key && r.provider === "openai" && r.night === NIGHT)!;
  const after = oaBack.find((r) => r.key === items[1].key)!;
  assert.deepEqual({ ...after, matMiss: undefined }, { ...before, matMiss: undefined });
  // CRLF の文でも同じ行を見る（書く時は LF）
  assert.equal(remarkSolveLines(text.replace(/\n/g, "\r\n"), OA_RUN, { matMiss: m.of }).changed, oa.rows.length);
  assert.deepEqual(remarkSolveLines("", OA_RUN, { matMiss: m.of }), { text: "", changed: 0, seen: 0 });
});
t("台本の配線（構造・材料の欠け）: --collect が <label>.matmiss.json を読み、新しい行に印・書いた行の付け直しは --write の時だけ控えの後で新しい行を足す前・要約と朝の1行に欠けた数", () => {
  const src = readFileSync(join(__dirname, "..", "..", "full-record-solve.ts"), "utf8").replace(/\r\n/g, "\n");
  const col = src.slice(src.indexOf("async function collect()"), src.indexOf("/** 番の表の送り先"));
  assert.ok(col.length > 100, "collect が見つからない");
  const why = (c: string): string | null => {
    const read = c.indexOf("`${run.label}.matmiss.json`"), mm = c.indexOf("const mm = solveMatMissOf(mmRaw);"), rows = c.indexOf("matMissOf: mm.has ? mm.of : null"), rm = c.indexOf("remarkSolveLines(readFileSync(sf, \"utf8\"), run, { ...(mm.has ? { matMiss: mm.of } : {})");
    const bak = c.indexOf("copyFileSync(sf, bak);"), wr = c.indexOf("writeFileSync(`${sf}.tmp`, rm.text);"), mv = c.indexOf("renameSync(`${sf}.tmp`, sf);"), app = c.indexOf("appendFileSync(SOLVES_FILE(root, PROVIDER)");
    if (read < 0 || mm < 0) return "matmiss.json を読んでいない";
    if (rows < 0) return "新しい行に印を付けていない";
    if (rm < 0) return "書いた行の印を付け直していない";
    if (!(read < mm && mm < rows && rows < rm && rm < bak && bak < wr && wr < mv && mv < app)) return `並び（読み ${read}・記録 ${mm}・行 ${rows}・付け直し ${rm}・控え ${bak}・書き ${wr}・置き換え ${mv}・足す ${app}）`;
    const w = c.slice(rm, bak);
    if (!/else if \(!flag\("write"\)\)/.test(w)) return "--write でない時も書き換える";
    return null;
  };
  assert.equal(why(col), null, String(why(col)));
  // 自分を確かめる: 悪い配線を止める
  assert.match(String(why(col.replace("copyFileSync(sf, bak);", ""))), /並び/);
  assert.match(String(why(col.replace("matMissOf: mm.has ? mm.of : null", "matMissOf: null"))), /新しい行に印/);
  assert.match(String(why(col.replace('else if (!flag("write"))', "else if (false)"))), /--write でない時/);
  assert.match(String(why(col.replace("const mm = solveMatMissOf(mmRaw);", "const mm = solveMatMissOf(null);"))), /matmiss\.json を読んでいない/);
  assert.match(src, /import \{ appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync \} from "node:fs";/);
  assert.match(src, /材料が欠けた答えの行 \$\{num\(s\.matMiss\.rows\)\}/, "--summarize の頭の1行に欠けた行の数");
});

// ─── 歯止めで止めた番の印（2026-12-27 作業員W2・#1835・統括役 08:5x の決め）──────────────────────────────
const LOG_HEAD = "=== 2026-12-26T16:15:07.213Z npx tsx --env-file=.env.local scripts/brain-exam.ts --label=frs-oa-2026-12-26-pair --problems=\"C:/x/problems.json\"";
const LANES = "レーン（EXAM_CONCURRENCY=2）: 2本 YUMA2（d040f80a・線 scripts/.replay-out/a.json）・YUMA3（f7deb105・線 scripts/.replay-out/b.json）";
const STOP = (tag: string, why = "申込以降の会話") => `[llm-test-mode] ⛔ LLM_TEST_MODE=deepseek-all の間に Claude へ行こうとした呼び出しを止めました（名札: ${tag}・理由: ${why}）。`;
const CONV = (c: string) => `{"tag":"gen:blueprint-patterns","conversationId":"${c}-0000-0000-0000-000000000000","ids":[]}`;
const DONE = (n: number) => `  Claude 0回 $0.0000／DeepSeek・Jev 等 61回 $1.3680／止めた ${n}回`;
const pairLog = [
  "=== 2026-12-25T16:00:00.000Z npx tsx scripts/brain-exam.ts --label=frs-oa-2026-12-26-pair", STOP("brain_full"), "[YUMA2] ✕ fr-261226-001#1 [全部の記録の解き直し] ブレイン=-", DONE(1), // 前の回（数えない）
  LOG_HEAD, LANES,
  CONV("f7deb105"), `[llm-alt] 本文に審査の事情 → 別クラウドに出さない {"route":"aix_desk_consult","conversationId":"f7deb105-0000"}`, STOP("aix_desk_consult", "本文に審査の事情"), "  どうするか: ①…",
  CONV("d040f80a"), "[YUMA2] ✕ fr-261226-002#1 [全部の記録の解き直し] ブレイン=返信 正解=AIX:estimate_sheet", // YUMA2 は止まりなし
  CONV("f7deb105"), STOP("reply_generate"), `  cause: LlmTestBlockedError: ${STOP("reply_generate")}`, // 例外の口の繰り返しは数えない
  "[YUMA3] DB の読みの区切り待ち 75秒（手元の全部の直近5分 1952本 ≧ 1800本）→ fr-261226-008#1", // 区切り待ちは結果でない
  "[YUMA3] ○ fr-261226-004#1 [全部の記録の解き直し] 本質=2段:pickup ブレイン=2段:pickup 正解=2段 ⛔x", // 結果の行の中の ⛔ は止まりでない
  DONE(2), "⛔ テストの歯止めで止めた呼び出し 2回（上のログの理由を読んで直す）:", `  ${STOP("aix_desk_consult")}`, `  ${STOP("reply_generate")}`,
].join("\n");
t("止めた名札（係の口のログ）: 最後の回だけ・レーンで結んで次の結果の問題に・例外の口の繰り返しと終わりの一覧と結果の行の中の ⛔ は数えない・区切り待ちは結果でない", () => {
  const b = solveBlockedOfLog(pairLog);
  assert.equal(b.has, true); assert.equal(b.src, "log"); assert.equal(b.total, 2); assert.equal(b.unassigned, 0);
  assert.deepEqual(b.byProblem, { "fr-261226-004": { aix_desk_consult: 1, reply_generate: 1 } });
  assert.deepEqual(solveBlockedTagsOf(b, "fr-261226-004"), ["aix_desk_consult", "reply_generate"]);
  assert.deepEqual(solveBlockedTagsOf(b, "fr-261226-002"), [], "記録のある回の止まりの無い問題＝空（欄は持つ）");
  assert.equal(solveBlockedTagsOf(solveBlockedOf(null), "fr-261226-004"), null, "記録の無い回＝null（欄を持たない）");
  assert.equal(solveBlockedOfLog(pairLog.replace(/\r?\n/g, "\r\n")).total, 2, "CRLF のログも同じ");
});
t("止めた名札（係の口のログ・悪い入力）: 終わりの数の無い回＝記録なし・0回は記録あり・レーンの分からない止まりと結果の来ない止まりは当てない・終わりの数が多ければ当てない分に足す・1本の回", () => {
  assert.equal(solveBlockedOfLog([LOG_HEAD, LANES, STOP("brain_full")].join("\n")).has, false, "途中で落ちた回（終わりの数なし）は記録なし");
  assert.equal(solveBlockedOfLog("").has, false);
  const zero = solveBlockedOfLog([LOG_HEAD, LANES, "[YUMA2] ○ fr-261226-002#1 [t]", DONE(0)].join("\n"));
  assert.equal(zero.has, true); assert.equal(zero.total, 0); assert.deepEqual(zero.byProblem, {});
  const stray = solveBlockedOfLog([LOG_HEAD, LANES, CONV("abcdef12"), STOP("aix_desk_command"), CONV("d040f80a"), STOP("final_check_revision"), "[YUMA2] ✕ fr-261226-003#1 [t]", CONV("f7deb105"), STOP("reply_generate"), DONE(4)].join("\n"));
  assert.deepEqual(stray.byProblem, { "fr-261226-003": { final_check_revision: 1 } });
  assert.equal(stray.total, 4); assert.equal(stray.unassigned, 3, "レーンの分からない1・結果の来ない1・終わりの数より少ない1");
  const one = solveBlockedOfLog([LOG_HEAD, STOP("final_check_anomaly_scan"), "✕ fr-261226-005#1 [t] ブレイン=返信", DONE(1)].join("\n"));
  assert.deepEqual(one.byProblem, { "fr-261226-005": { final_check_anomaly_scan: 1 } }, "レーンの頭の無い1本の回は1つのレーン");
});
t("止めた名札（brain-exam の <label>.blocked.json）: 問題ごとの名札の数（0 以下・数でない・形の違う物は捨てる）・形の違う物は記録なし", () => {
  const b = solveBlockedOf({ at: "x", label: "l", total: 3, unassigned: "1", byProblem: { "fr-261226-001": { reply_generate: 2, x: 0, y: "q" }, "fr-261226-002": [], "fr-261226-003": {} } });
  assert.equal(b.has, true); assert.equal(b.src, "json"); assert.equal(b.total, 3); assert.equal(b.unassigned, 1);
  assert.deepEqual(b.byProblem, { "fr-261226-001": { reply_generate: 2 } });
  for (const bad of [null, undefined, [], "x", 3]) assert.equal(solveBlockedOf(bad).has, false, String(bad));
  assert.deepEqual(solveBlockedOf({}).byProblem, {}); assert.equal(solveBlockedOf({ total: -2 }).total, 0);
});
t("書き手と読み手の約束（構造）: brain-exam の書き方（installBlockedRecord・控えの push・writeBlockedRecord）で書いた物を --collect の solveBlockedOf がそのまま読む・続きの回は前の分に足す", () => {
  const dir = mkdtempSync(join(tmpdir(), "frs-blk-"));
  try {
    const file = join(dir, "results", "frs-x.blocked.json");
    let cur = "fr-261226-004";
    const g1: Record<string, unknown> = {};
    assert.equal(installBlockedRecord({ file, label: "frs-x", problemOf: () => cur, continuing: false, g: g1 }), true);
    const arr = g1[TEST_BLOCKED_KEY] as string[];
    arr.push(STOP("aix_desk_consult")); arr.push(STOP("reply_generate")); cur = ""; arr.push(STOP("brain_full")); cur = "fr-261226-005"; arr.push(STOP("final_check_revision"));
    assert.equal(arr.length, 4, "止めた控えの動きは今まで通り（harness が数える）");
    assert.equal(writeBlockedRecord("2026-12-27T13:00:00.000Z"), true);
    const b = solveBlockedOf(JSON.parse(readFileSync(file, "utf8")));
    assert.equal(b.total, 4); assert.equal(b.unassigned, 1);
    assert.deepEqual(solveBlockedTagsOf(b, "fr-261226-004"), ["aix_desk_consult", "reply_generate"]); assert.deepEqual(solveBlockedTagsOf(b, "fr-261226-005"), ["final_check_revision"]);
    // 続きの回（同じ label）: 前の分を読んで足す
    const g2: Record<string, unknown> = {};
    installBlockedRecord({ file, label: "frs-x", problemOf: () => "fr-261226-004", continuing: true, g: g2 });
    (g2[TEST_BLOCKED_KEY] as string[]).push(STOP("reply_generate"));
    writeBlockedRecord("2026-12-27T14:00:00.000Z");
    const b2 = solveBlockedOf(JSON.parse(readFileSync(file, "utf8")));
    assert.equal(b2.total, 5); assert.deepEqual(b2.byProblem["fr-261226-004"], { aix_desk_consult: 1, reply_generate: 2 });
    // 新しく始めた回は前の分を足さない
    installBlockedRecord({ file, label: "frs-x", problemOf: () => "fr-261226-006", continuing: false, g: {} });
    writeBlockedRecord("2026-12-27T15:00:00.000Z");
    assert.deepEqual(solveBlockedOf(JSON.parse(readFileSync(file, "utf8"))).byProblem, {});
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
const blockedMap: Record<string, string[]> = { [items[0].id]: ["aix_desk_consult"], [items[1].id]: ["reply_generate"], [items[6].id]: ["brain_full"] };
const blockedOfT = (id: string) => blockedMap[id] ?? [];
t("行にする（止めた名札・欠けた読みの名）: 記録のある回は行に blocked（止まりなし []）・名の記録のある欠けた番は matMissNames・null の問題は欄を持たない・読み戻せる・形の違う欄は読めない行", () => {
  const out = solveRowsOf(RUN, RESULTS, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-27T13:00:00.000Z", blockedOf: blockedOfT, matMissOf: (id) => (id === items[1].id ? 2 : 0), matMissNamesOf: (id) => (id === items[1].id ? [SOLVE_COMPOSE_READ] : null) });
  const by = new Map(out.rows.map((r) => [r.key, r]));
  assert.deepEqual(by.get(items[0].key)!.blocked, ["aix_desk_consult"]); assert.deepEqual(by.get(items[2].key)!.blocked, []);
  assert.deepEqual(by.get(items[1].key)!.matMissNames, [SOLVE_COMPOSE_READ]); assert.ok(!("matMissNames" in by.get(items[0].key)!), "欠けていない番は名の欄を持たない");
  const plain = solveRowsOf(RUN, RESULTS, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-27T13:00:00.000Z" });
  assert.ok(plain.rows.every((r) => !("blocked" in r) && !("matMissNames" in r)), "記録の無い回は今までの形");
  const back = parseSolveLines(out.rows.map((r) => JSON.stringify(r)).join("\n"));
  assert.equal(back.bad, 0); assert.deepEqual(back.rows.find((r) => r.key === items[6].key)!.blocked, ["brain_full"]);
  const one = JSON.stringify(out.rows[0]);
  for (const bad of [{ blocked: "brain_full" }, { blocked: [1] }, { matMissNames: { a: 1 } }, { matMissNames: [null] }]) assert.equal(parseSolveLines(JSON.stringify({ ...JSON.parse(one), ...bad })).bad, 1, JSON.stringify(bad));
  assert.equal(parseSolveLines(JSON.stringify({ ...JSON.parse(one), blocked: null, matMissNames: null })).bad, 0, "null は記録なしとして読む");
});
t("数え（止めた名札）: 止まった段に頼る物差しだけ数えない（AIX の相談＝種類・めがけた所／返信の下書き＝文／ブレイン＝全部）・数えなかった数＝測れたのに外した数・朝の1行に名と数", () => {
  const plain = solveRowsOf(RUN, RESULTS, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-27T13:00:00.000Z" }).rows;
  const blk = solveRowsOf(RUN, RESULTS, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-27T13:00:00.000Z", blockedOf: blockedOfT }).rows;
  const s0 = solveSummaryOf(plain, { nowIso: "2026-12-27T14:00:00.000Z" }), s1 = solveSummaryOf(blk, { nowIso: "2026-12-27T14:00:00.000Z" });
  assert.equal(s1.solved, s0.solved, "解いた番の数は変わらない（止まった番も解いた番）");
  assert.equal(s1.blocked!.rows, 3);
  for (const it of ["route", "kind", "aim", "text"] as const) assert.equal(s1.blocked!.items[it], s0.items[it].n - s1.items[it].n, `${it}: 数えなかった数＝外した番の数`);
  assert.equal(s1.items.route.n, s0.items.route.n - 1, "返信か AIX か を外すのはブレインの段が止まった番だけ");
  assert.ok(s1.blocked!.items.kind >= 1 && s1.blocked!.items.text >= 1, JSON.stringify(s1.blocked));
  assert.deepEqual(agreeOfRow(blk.find((r) => r.key === items[0].key)!), { ...agreeOfRow(plain.find((r) => r.key === items[0].key)!), kind: null, aim: null });
  const line = solveMorningLine(s1, Date.parse("2026-12-27T15:00:00.000Z"))!;
  const parts = SOLVE_ITEMS.filter((it) => s1.blocked!.items[it]).map((it) => `${SOLVE_ITEM_NOTE[it]} ${s1.blocked!.items[it]}`);
  assert.equal(parts[0], "返信か AIX か 1"); assert.ok(parts.length >= 3, parts.join("・"));
  assert.ok(line.includes(`・止めた呼び出しのあった番 3（数えない ${parts.join("・")}・#1835）`), line);
  assert.doesNotMatch(solveMorningLine(s0, Date.parse("2026-12-27T15:00:00.000Z"))!, /止めた呼び出し/, "止めた番が無ければ出さない");
  // 自己点検: 名札を見ない数え（前の形）なら止まった答えの外れを外れに数える＝この試験が気づく
  const naive = SOLVE_ITEMS.map((it) => solveAgreeOf(blk[0].gold, blk[0].brain, { replyKind: blk[0].replyKind, text: blk[0].text })[it]);
  assert.notDeepEqual(naive, SOLVE_ITEMS.map((it) => agreeOfRow(blk[0])[it]));
});
t("送り先の比べ（止めた名札）: どちらかの答えでその段が止まった番は 2つの答えが同じか に数えない（止まった答えと止まらない答えを比べない）", () => {
  const prof = { brain: "brain_fresh@v3", writer: "reply_generate@v2" };
  const ds = solveRowsOf(RUN, RESULTS, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-27T13:00:00.000Z" }).rows;
  const oaOf = (bo: ((id: string) => string[] | null) | null) => solveRowsOf(OA_RUN, RESULTS.map((r) => ({ ...r, profiles: prof })), { staffTextOf: staffOf, usdOf, nowIso: "2026-12-27T13:00:00.000Z", blockedOf: bo }).rows;
  const p0 = solvePairOf(ds, oaOf(null)), p1 = solvePairOf(ds, oaOf(blockedOfT));
  assert.equal(p1.n, p0.n, "両方が解いた番の数は同じ");
  assert.equal(p1.sameRoute.n, p0.sameRoute.n - 1, "ブレインの段が止まった1番だけ 返信か AIX か の比べから外す");
  assert.equal(p1.sameKind.n, p0.sameKind.n - 1, "AIX の相談が止まった AIX の番を種類の比べから外す");
  assert.equal(p1.openai.kind.n, p0.openai.kind.n - 2, "送り先ごとの一致も止まった段の物差しは数えない");
});
t("書き方の例だけの欠け（統括役 08:5x「印で外す分として別に数える」）: matmiss.json の byProblemName から番ごとの名・数えは欠けた番のうち書き方の例だけの番・朝の1行に「うち」", () => {
  const m = solveMatMissOf({ skip: 5, byProblem: { [items[1].id]: 2, [items[6].id]: 3 }, byProblemName: { [items[1].id]: { [SOLVE_COMPOSE_READ]: 2 }, [items[6].id]: { match_conductor_focus: 2, [SOLVE_COMPOSE_READ]: 1, x: 0 }, [items[0].id]: { [SOLVE_COMPOSE_READ]: 1 } } });
  assert.equal(m.named, true); assert.equal(m.composeOnly, 1);
  assert.deepEqual(m.names(items[1].id), [SOLVE_COMPOSE_READ]); assert.deepEqual(m.names(items[6].id), ["match_conductor_focus", SOLVE_COMPOSE_READ]);
  assert.equal(m.names(items[0].id), null, "欠けの数の無い問題の名は使わない"); assert.equal(solveMatMissOf({ byProblem: { [items[1].id]: 2 } }).names(items[1].id), null, "名の記録が無い回＝null");
  const rows = solveRowsOf(RUN, RESULTS, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-27T13:00:00.000Z", matMissOf: m.of, matMissNamesOf: m.names }).rows;
  const s = solveSummaryOf(rows, { nowIso: "2026-12-27T14:00:00.000Z" });
  assert.deepEqual(s.matMiss, { keys: 2, rows: 2, composeOnly: 1 });
  assert.match(solveMorningLine(s, Date.parse("2026-12-27T15:00:00.000Z"))!, /・材料が欠けて数えない 2（うち書き方の例だけ 1・#1698・次の晩に選び直す）/);
});
t("書いた行の印の付け直し（欄ごと）: 渡した欄だけ揃える・null は欄を消す・matMiss だけの付け直しは名札に触らない・2回目は 0", () => {
  const prof = { brain: "b@1", writer: "w@1" };
  const oa = solveRowsOf(OA_RUN, RESULTS.map((r) => ({ ...r, profiles: prof })), { staffTextOf: staffOf, usdOf, nowIso: "2026-12-27T00:00:00.000Z" }).rows;
  const text = oa.map((r) => JSON.stringify(r)).join("\n");
  const a = remarkSolveLines(text, OA_RUN, { matMiss: () => 0, blocked: blockedOfT, matMissNames: (id) => (id === items[1].id ? [SOLVE_COMPOSE_READ] : null) });
  assert.equal(a.seen, oa.length); assert.equal(a.changed, oa.length);
  const back = parseSolveLines(a.text).rows;
  assert.deepEqual(back.find((r) => r.key === items[0].key)!.blocked, ["aix_desk_consult"]); assert.deepEqual(back.find((r) => r.key === items[2].key)!.blocked, []);
  assert.deepEqual(back.find((r) => r.key === items[1].key)!.matMissNames, [SOLVE_COMPOSE_READ]); assert.ok(!("matMissNames" in back.find((r) => r.key === items[0].key)!));
  assert.equal(remarkSolveLines(a.text, OA_RUN, { matMiss: () => 0, blocked: blockedOfT, matMissNames: (id) => (id === items[1].id ? [SOLVE_COMPOSE_READ] : null) }).changed, 0, "2回目は変わらない");
  const onlyMm = parseSolveLines(remarkSolveLines(a.text, OA_RUN, { matMiss: () => 1 }).text).rows;
  assert.deepEqual(onlyMm.find((r) => r.key === items[0].key)!.blocked, ["aix_desk_consult"], "渡さない欄は触らない");
  const cleared = remarkSolveLines(a.text, OA_RUN, { blocked: () => null });
  assert.equal(cleared.changed, oa.length); assert.ok(parseSolveLines(cleared.text).rows.every((r) => !("blocked" in r)), "null＝欄を消す（記録なし）");
});
t("台本の配線（構造・止めた名札）: --collect が <label>.blocked.json → 無ければ係の口のログを読み、新しい行と書いた行の付け直しの両方に名札と欠けた読みの名を渡す", () => {
  const src = readFileSync(join(__dirname, "..", "..", "full-record-solve.ts"), "utf8").replace(/\r\n/g, "\n");
  const col = src.slice(src.indexOf("async function collect()"), src.indexOf("/** 番の表の送り先"));
  const why = (c: string): string | null => {
    const js = c.indexOf("`${run.label}.blocked.json`"), lg = c.indexOf("`${run.label}.out.log`"), fb = c.indexOf("if (!blk.has)");
    const rows = c.indexOf("matMissNamesOf: mm.named ? mm.names : null, blockedOf, m8Of });"), rm = c.indexOf("...(blockedOf ? { blocked: blockedOf } : {})");
    const rmNames = c.indexOf("...(mm.named ? { matMissNames: mm.names } : {})"), gate = c.indexOf("if (existsSync(sf)) {"); // 2027-01-02 作業員W2（#2247）: M8 の印も揃えるので、欠け・名札の記録の無い回も付け直す（印の無い欄は触らない）
    if (js < 0) return "blocked.json を読んでいない";
    if (lg < 0 || fb < 0 || !(js < fb && fb < lg)) return "係の口のログは blocked.json の無い時だけ";
    if (rows < 0) return "新しい行に名札を付けていない";
    if (rm < 0 || rmNames < 0) return "書いた行の付け直しに名札・名を渡していない";
    if (gate < 0) return "名札だけの記録の回は付け直さない";
    if (!(lg < rows && rows < gate && gate < rm)) return `並び（ログ ${lg}・行 ${rows}・付け直し ${gate}・名札 ${rm}）`;
    return null;
  };
  assert.equal(why(col), null, String(why(col)));
  // 自己点検: 悪い配線を止める
  assert.match(String(why(col.split("`${run.label}.blocked.json`").join("`${run.label}.x.json`"))), /blocked\.json を読んでいない/);
  assert.match(String(why(col.replace("if (!blk.has)", "if (true)"))), /無い時だけ/);
  assert.match(String(why(col.replace("...(blockedOf ? { blocked: blockedOf } : {})", ""))), /付け直しに名札/);
  assert.match(String(why(col.replace("if (existsSync(sf)) {", "if (mm.has && existsSync(sf)) {"))), /名札だけの記録/);
});

// 2027-01-01 統括役（#2247・KB 84c4a643 動線を整える）: 竹内さんの足しの env を積む1行に写す・1行を置き場にも残す
t("積む1行に竹内さんの足しを写す: OpenAI の回だけ・数の値だけ・DeepSeek の回には付けない・作る台本が同じ口で写して置き場に書く", () => {
  const env = { EXAM_OPENAI_NIGHT_CAP_USD: "50", EXAM_OPENAI_EXTRA_NIGHT_USD: "40.5", OTHER: "1" };
  assert.deepEqual(solveCarryEnvOf(env, "openai"), { EXAM_OPENAI_NIGHT_CAP_USD: "50", EXAM_OPENAI_EXTRA_NIGHT_USD: "40.5" });
  assert.deepEqual(solveCarryEnvOf(env, "deepseek"), {}, "DeepSeek の回は OpenAI の足しを持たない");
  assert.deepEqual(solveCarryEnvOf({ EXAM_OPENAI_NIGHT_CAP_USD: "off", EXAM_OPENAI_EXTRA_NIGHT_USD: "0" }, "openai"), {}, "数でない・0 は写さない");
  assert.deepEqual(solveCarryEnvOf({ EXAM_OPENAI_EXTRA_NIGHT_USD: "5,X=1" }, "openai"), {}, "区切りの字を混ぜた値は写さない（--env を壊さない）");
  const o = solveQueueCmdOf(OA_RUN, { cwd: "C:/wt/x", capUsd: 4, carryEnv: solveCarryEnvOf(env, "openai") });
  const envPart = /--env=(\S+)/.exec(o)?.[1] ?? "";
  assert.ok(envPart.split(",").includes("EXAM_OPENAI_NIGHT_CAP_USD=50") && envPart.split(",").includes("EXAM_OPENAI_EXTRA_NIGHT_USD=40.5"), envPart);
  assert.ok(envPart.split(",").includes("EXAM_PROVIDER_AUTO=on"), "送り先の env は残す");
  const d = solveQueueCmdOf(RUN, { cwd: "C:/wt/x", capUsd: 0.5, carryEnv: { EXAM_OPENAI_EXTRA_NIGHT_USD: "50" } });
  assert.ok(!d.includes("EXAM_OPENAI_EXTRA_NIGHT_USD"), "DeepSeek の回の1行には口で渡しても付けない");
  assert.equal(solveQueueCmdOf(OA_RUN, { cwd: "C:/wt/x", capUsd: 4 }), solveQueueCmdOf(OA_RUN, { cwd: "C:/wt/x", capUsd: 4, carryEnv: {} }), "足しが無ければ今まで通り");
  const root = "C:/r";
  assert.ok(solveAddFileOf(root, "2027-01-01", "openai", "both1").replace(/\\/g, "/").endsWith("full-record-solve-openai/add-2027-01-01-both1.txt"));
  assert.equal(join(solveAddFileOf(root, "2027-01-01", "openai"), ".."), join(solveRunFileOf(root, "2027-01-01", "openai"), ".."), "番の表と同じ置き場");
  const fb = readFileSync(join(__dirname, "..", "..", "full-record-solve-build.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.match(fb, /const addLine = solveQueueCmdOf\(run, \{ cwd: fwd\(process\.cwd\(\)\), capUsd, carryEnv: solveCarryEnvOf\(process\.env, provider\) \}\);/);
  assert.ok(fb.indexOf("writeFileSync(af, addLine") > fb.indexOf("const addLine"), "書くのは出す1行と同じ字");
  assert.ok(fb.indexOf("if (!guard.ok || !spareOk)") < fb.indexOf("const addLine"), "断られた時は1行を出さず置き場にも書かない");
  assert.match(fb, /const copyPart = cp\.part;/); assert.match(fb, /solveRunFileOf\(root, night, copyFrom, copyPart\)/);
});

// 2027-01-02 作業員W2（#2247 ②）: ブレインの組（答案の trace）・竹内さんの組（表の本線の行を お客様の束の最初の通 で結んだ写しを番の鍵で引く）・行の custAt
t("#2247 行にする: 回の答案が組を1行でも記録していれば brain.tm（無い行は null＝組なし）・1行も無い回は欄なし・番の表に無い id の trace は数えない", () => {
  const none = solveRowsOf(RUN, RESULTS, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-26T20:00:00.000Z" });
  assert.ok(none.rows.every((r) => !r.brain || !("tm" in r.brain)), "記録の無い回は欄を持たない（古い答案と同じ形）");
  const outside = RESULTS.map((r) => (r.id === "fr-261226-999" ? { ...r, trace: { two_message_plan_digest: "single:A" } } : r));
  assert.ok(solveRowsOf(RUN, outside, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-26T20:00:00.000Z" }).rows.every((r) => !r.brain || !("tm" in r.brain)));
  const withTm = RESULTS.map((r) => (r.id === items[0].id ? { ...r, trace: { two_message_plan_digest: "reply_first:R>A", conductor_order: "x" } } : r));
  const out = solveRowsOf(RUN, withTm, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-26T20:00:00.000Z" });
  const by = new Map(out.rows.map((r) => [r.key, r]));
  assert.equal(by.get(items[0].key)!.brain!.tm, "reply_first:R>A");
  assert.equal(by.get(items[1].key)!.brain!.tm, null, "記録した回で組の無い行は null");
  assert.equal(by.get(items[5].key)!.brain, null, "解けなかった行は brain なしのまま");
  assert.deepEqual(by.get(items[0].key)!.brain!.codes, none.rows.find((r) => r.key === items[0].key)!.brain!.codes, "道の札は変えない");
});
t("#2247 行にする: goldShapeOf を渡すと正解に竹内さんの組と結んだ表の鍵・渡さないと欄なし（今までの形）・行に番の表の custAt・読み直しで崩れない・形の違う欄は使わない", () => {
  const out0 = solveRowsOf(RUN, RESULTS, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-26T20:00:00.000Z" });
  assert.ok(out0.rows.every((r) => !("shape" in r.gold) && !("move" in r.gold)));
  const burstFirst = new Date(Date.parse(items[0].custAt) - 5 * 60_000).toISOString(); // お客様の連投の最初の通（custAt より前）
  const shapes = solveGoldShapesOf([{ conversation_id: items[0].conv + "-0000-4000-8000-000000000000", turn_at: burstFirst, act_kind: "both", writer: "takeuchi", shape: "RA" }]);
  const byItem = new Map<string, SolveGoldShape>([[items[0].key, solveItemShapeOf(items[0], burstFirst, shapes)], [items[1].key, solveItemShapeOf(items[1], items[1].custAt, shapes)]]);
  const out = solveRowsOf(RUN, RESULTS, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-26T20:00:00.000Z", goldShapeOf: (it) => solveGoldShapeOf(it, byItem) });
  const by = new Map(out.rows.map((r) => [r.key, r]));
  assert.deepEqual([by.get(items[0].key)!.gold.shape, by.get(items[0].key)!.gold.move, by.get(items[0].key)!.gold.shapeKey], ["RA", "both", `${items[0].conv.slice(0, 8)}|${Date.parse(burstFirst)}`]);
  assert.deepEqual([by.get(items[1].key)!.gold.shape, by.get(items[1].key)!.gold.move, by.get(items[1].key)!.gold.shapeKey], [null, null, null], "結べない番は null（欄なしの古い行と分ける）");
  assert.deepEqual([by.get(items[2].key)!.gold.shape, by.get(items[2].key)!.gold.shapeKey], [null, null], "写しに無い番も結べない扱い");
  assert.ok(!("shapeWhy" in by.get(items[1].key)!.gold), "訳の無い結べない番は欄を持たない");
  const nb = solveRowsOf(RUN, RESULTS, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-26T20:00:00.000Z", goldShapeOf: (it) => (it.key === items[3].key ? solveItemShapeOf(it, null, shapes) : { shape: null, move: null, key: null }) });
  assert.equal(nb.rows.find((r) => r.key === items[3].key)!.gold.shapeWhy, "no_burst", "送信の直前がお客様の通でない番は訳を行に");
  // 今夜の係から外した番（統括役 01/02 0時台の答え イ）: 結果の無い番のうち写しが no_burst の番は「外した」・ほかは「結果が無い」
  const some = RESULTS.filter((r) => r.id !== items[3].id && r.id !== items[4].id);
  const dr = solveRowsOf(RUN, some, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-26T20:00:00.000Z", goldShapeOf: (it) => (it.key === items[3].key ? solveItemShapeOf(it, null, shapes) : { shape: null, move: null, key: null }) });
  assert.equal(dr.skip[SOLVE_COLLECT_SKIP.dropped], 1); assert.ok(!dr.rows.some((r) => r.key === items[3].key));
  assert.equal(dr.skip[SOLVE_COLLECT_SKIP.noResult], (solveRowsOf(RUN, some, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-26T20:00:00.000Z" }).skip[SOLVE_COLLECT_SKIP.noResult] ?? 0) - 1, "写しの無い回は今まで通り全部「結果が無い」");
  assert.equal(SOLVE_COLLECT_SKIP.dropped, "外した（no_burst・今夜の係から外した）");
  // 写す比べの回の写す元の印
  for (const [pv, pt] of [["openai", "both1"], ["deepseek", null], ["deepseek", "pair"]] as const) assert.deepEqual(solveLabelPartOf(solveLabelOf("2027-01-01", pv, pt)), { provider: pv, night: "2027-01-01", part: pt });
  assert.equal(solveLabelPartOf("frs-oa-2027-1-01"), null);
  const col = readFileSync(join(__dirname, "..", "..", "full-record-solve.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(col.includes("const srcShf = !existsSync(ownShf) && cfp && cfp.provider === run.copiedFrom!.provider ? solveShapesFileOf(solveRunFileOf(root, cfp.night, cfp.provider, cfp.part)) : null;") && col.includes("parseSolveShapesFile(JSON.parse(readFileSync(shf, \"utf8\")), shLabel)"), "写しの無い写す比べの回は写す元の写しを写す元の印で読む");
  for (const r of out.rows) assert.equal(r.custAt, items.find((x) => x.key === r.key)!.custAt);
  assert.deepEqual({ ...by.get(items[0].key)!.gold, shape: undefined, move: undefined, shapeKey: undefined }, { ...items[0].gold, shape: undefined, move: undefined, shapeKey: undefined }, "正解の道・種類・符号は変えない");
  const back = parseSolveLines(out.rows.map((r) => JSON.stringify(r)).join("\n"));
  assert.equal(back.bad, 0); assert.equal(back.rows[0].gold.move, out.rows[0].gold.move);
  const base = JSON.parse(JSON.stringify(out.rows[0])) as Record<string, any>;
  const bads = [
    { ...base, gold: { ...base.gold, move: "x" } }, { ...base, gold: { ...base.gold, shape: 1 } },
    { ...base, brain: { ...base.brain, tm: 3 } }, { ...base, custAt: "読めない" }, { ...base, gold: { ...base.gold, shapeKey: 5 } }, { ...base, gold: { ...base.gold, shapeWhy: "x" } },
  ];
  assert.equal(parseSolveLines(bads.map((x) => JSON.stringify(x)).join("\n")).bad, bads.length, "形の違う組の欄は使わない");
});

console.log(`\n${pass} ok / ${fail} ng`);
if (fail) process.exit(1);
