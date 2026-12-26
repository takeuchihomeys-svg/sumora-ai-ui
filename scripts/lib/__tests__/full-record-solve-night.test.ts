// scripts/lib/__tests__/full-record-solve-night.test.ts — 全部の記録の物差しの夜の回（台帳 #1835 ①・#1682 ②）。作り物の番・答案・下書きだけ・LLM 0・DB 0
//   実行: npx tsx scripts/lib/__tests__/full-record-solve-night.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  SOLVE_BUILD_SAMPLE_MAX, SOLVE_COLLECT_SKIP, SOLVE_DRAFT_ADDON_USD, SOLVE_DRAFT_BRAIN_AIX, SOLVE_PROBLEM_TYPE,
  parseSolveRun, solveDraftWanted, solveExamArgsOf, solveLabelOf, solveProblemIdOf, solveQueueCmdOf, solveRowsOf, solveRunCostOf, solveRunItemOf,
  solveSpecOf, solveSpecProblemOf, solveStaffTextsOf, solveTextOf, type SolveResultIn, type SolveRun,
} from "../full-record-solve-night";
import { FULL_RECORD_SOLVE_VERSION, agreeOfRow, parseSolveLines, solveAgreeOf, solveBrainOf, solveGoldOf, solveGroupOf, solveKeyOf, solveSummaryOf, type SolvePick, type SolveTurnIn } from "../full-record-solve";
import { problemsFileOf } from "../exam-problems-file";
import { resultProviderOk, solvePartOf, solveProblemsFileOf, solveRunFileOf, solveRunNameOf } from "../full-record-solve-night";
import { remarkSolveLines, solveMatMissOf } from "../full-record-solve-night"; // 2026-12-27 作業員W2（#1698）: 材料の欠けの印
import { SOLVE_DIR, rowProviderOf } from "../full-record-solve";
import { splitCmdArgs, BRAIN_USD_PER_REP, DRAFT_USD_PER_REP } from "../exam-plan";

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
  assert.ok(!a.some((x) => /^--(?:baseline|select|only)/.test(x)), "--baseline・--select・--only は付けない");
  const viaQueue = splitCmdArgs(a.join(" "));
  const pk = problemsFileOf(viaQueue);
  assert.equal(pk.refuse, null); assert.equal(pk.path, RUN.problemsFile, "係の splitCmdArgs を通しても空白のある道が1つの引数で届く");
});
t("係の順番待ちの1行: 夜だけ・cmd・上限つき・DeepSeek だけの env・中の台本は scripts/ の .ts から始まる", () => {
  const c = solveQueueCmdOf(RUN, { cwd: "C:/wt/x", capUsd: 4.9 });
  for (const x of ["--add", "--night", "--runner=cmd", "--cap-usd=4.9", "LLM_TEST_MODE=deepseek-all", "EXAM_OPENAI_SPARE=off", `--label=${RUN.label}`]) assert.ok(c.includes(x), x);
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

t("台本の配線（構造）: 作る台本は LLM を呼ばない・昼は試しだけ・書くのは置き場と番の表の2つ・spec と problems.json は書かない", () => {
  const src = readFileSync(join(__dirname, "..", "..", "full-record-solve-build.ts"), "utf8").replace(/\r\n/g, "\n"); // 取り出しで CRLF になる手元（core.autocrlf）でも同じ
  assert.ok(!/setupLlmTest|llm-test-harness|deepseek-client|anthropic|embedding|generate-reply|llm-alt-provider|from "openai"|new OpenAI\(/i.test(src), "LLM・埋め込みの入口が無い（送り先の名の openai と余りの関所の読みは LLM を呼ばない）");
  assert.ok(src.indexOf("SOLVE_BUILD_SAMPLE_MAX") > 0 && src.indexOf("SOLVE_BUILD_SAMPLE_MAX)") < src.indexOf("createClient(url"), "昼の守りは DB の前");
  assert.equal(SOLVE_BUILD_SAMPLE_MAX, 5);
  assert.equal((src.match(/writeFileSync\(/g) ?? []).length, 2);
  assert.ok(/writeFileSync\(problemsFile,/.test(src) && /writeFileSync\(solveRunFileOf\(root, night, provider, part\),/.test(src));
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
  assert.deepEqual(s.matMiss, { keys: 2, rows: 2 });
  assert.equal(s.items.text.n, 1, "文は欠けていない no_draft の1番だけ");
});
t("書いた行の印の付け直し: 同じ晩・同じ送り先・番の表の番の行だけ・ほかの行と読めない行と空行は文のまま・2回目は 0", () => {
  const m = solveMatMissOf({ skip: 3, byProblem: { [items[1].id]: 3 } });
  const oa = solveRowsOf(OA_RUN, RESULTS.map((r) => ({ ...r, profiles: { brain: "b@1", writer: "w@1" } })), { staffTextOf: staffOf, usdOf, nowIso: "2026-12-27T00:00:00.000Z" });
  const ds = solveRowsOf(RUN, RESULTS, { staffTextOf: staffOf, usdOf, nowIso: "2026-12-27T00:00:00.000Z" });
  const otherNight = solveRowsOf({ ...OA_RUN, night: "2026-12-25" }, RESULTS.map((r) => ({ ...r, profiles: { brain: "b@1", writer: "w@1" } })), { staffTextOf: staffOf, usdOf, nowIso: "2026-12-26T00:00:00.000Z" });
  const lines = [...otherNight.rows.slice(0, 2).map((r) => JSON.stringify(r)), "{ 読めない行", ...oa.rows.map((r) => JSON.stringify(r)), ...ds.rows.slice(0, 2).map((r) => JSON.stringify(r)), ""];
  const text = lines.join("\n");
  const a = remarkSolveLines(text, OA_RUN, m.of);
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
  const b = remarkSolveLines(a.text, OA_RUN, m.of);
  assert.equal(b.changed, 0); assert.equal(b.text, a.text);
  const before = parseSolveLines(text).rows.find((r) => r.key === items[1].key && r.provider === "openai" && r.night === NIGHT)!;
  const after = oaBack.find((r) => r.key === items[1].key)!;
  assert.deepEqual({ ...after, matMiss: undefined }, { ...before, matMiss: undefined });
  // CRLF の文でも同じ行を見る（書く時は LF）
  assert.equal(remarkSolveLines(text.replace(/\n/g, "\r\n"), OA_RUN, m.of).changed, oa.rows.length);
  assert.deepEqual(remarkSolveLines("", OA_RUN, m.of), { text: "", changed: 0, seen: 0 });
});
t("台本の配線（構造・材料の欠け）: --collect が <label>.matmiss.json を読み、新しい行に印・書いた行の付け直しは --write の時だけ控えの後で新しい行を足す前・要約と朝の1行に欠けた数", () => {
  const src = readFileSync(join(__dirname, "..", "..", "full-record-solve.ts"), "utf8").replace(/\r\n/g, "\n");
  const col = src.slice(src.indexOf("async function collect()"), src.indexOf("/** 番の表の送り先"));
  assert.ok(col.length > 100, "collect が見つからない");
  const why = (c: string): string | null => {
    const read = c.indexOf("`${run.label}.matmiss.json`"), mm = c.indexOf("const mm = solveMatMissOf(mmRaw);"), rows = c.indexOf("matMissOf: mm.has ? mm.of : null"), rm = c.indexOf("remarkSolveLines(readFileSync(sf, \"utf8\"), run, mm.of)");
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

console.log(`\n${pass} ok / ${fail} ng`);
if (fail) process.exit(1);
