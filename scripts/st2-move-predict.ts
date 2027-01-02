// scripts/st2-move-predict.ts — 第2の竹内の一手の予想を回す（台帳 #1639・竹内さんの決め be7569b1・統括役 12/24 20時）
//   2026-12-24 夜 作業員W1。組み立ては scripts/lib/st2-move-predict.ts（純関数）にある。
//   ① 金で測る: 竹内さん本人の問題（書き手の札 writer-labels.json の takeuchi）で一手を当て、場面ごとの当たりを出す。
//      見せる手本は前の日付・別の会話の物だけ。
//   ② --rebuild の時だけ: 従業員・分からない問題の一手も予想し、銀の表（scripts/brain-exam/st2-silver.json）に置く（--write の時だけ）。
//      的は正解の元が従業員の送信・分からない問題だけ（scripts/lib/exam-owner-standard.ts の ref・2026-12-30 W2 #1649 の子）。竹内さんの決めが元の正解は作り直さない。
//      use＝①で線を超え、0円の物差し2つより当たった場面だけ。試験が銀を読む口は W2 が足す（統括役 12/24）。
//   読む物はファイルだけ（problems.json・writer-labels.json）で、DB は読まない。
//   LLM は夜だけ回す（memory/test_protocol_brain.md・LLM_TEST_MODE=deepseek-all・scripts/lib/llm-test-harness.ts を最初に通す）。
//   2027-01-01 W2（#1639・統括役 01/01 02:4x「関所は…第2の竹内の台本が LLM を呼ぶ共通の1か所に…どの台本からも、関所を通らずに DeepSeek へ行けない形に」）:
//     LLM は共通の口 scripts/lib/st2-llm.ts の st2Send だけで呼ぶ（送り先ごとの関所 scripts/lib/st2-send-gate.ts・先を見ない門・送る文の関所を必ず通る）。
//     DeepSeek 行きは、審査の事情の番と伏せた後に個人の値が残る番を、この番からも手本からも外す。
//     OpenAI 行きは審査の事情を外さない（竹内さんの答え 2415b490）。
//   ③ OpenAI の道（2027-01-01 W2）: --model=gpt-6-luna 等。使い方は表の係 conductor（名札 conductor_st2）・llm_usage_logs に1回ずつ・
//     上限の額 --max-usd（既定 $1・3 まで）に届いたら呼ばない（それまでの答えは残る）。--dry の見込みは考えの字（出力に数える）の上の端も出す
//   ③b（2027-01-01 W2・統括役 01/01 4時台）: 上限は --max-usd と係が渡す EXAM_MAX_USD（依頼の --cap-usd）の小さい方。DeepSeek の道も同じ上限 ST2_BUDGET で数える。
//     本当に呼ぶ回（--dry でない回）は手で回さず試験の列（exam-conductor の cmd の係・--cap-usd つき・--cwd は統括役の決める作業ツリー）に積む
//   個人情報:
//     - 問題は buildProblem が伏せて、申込の書類の手前で切った物。
//     - さらに maskPII を通す。申込の書類の印が1通でもある問題は外す。
//     - 画面とファイルに出すのは、数・場面・符号・問題の id だけ。
// 実行（夜だけ）: LLM_TEST_MODE=deepseek-all npx tsx --env-file=.env.local scripts/st2-move-predict.ts [--rebuild] [--write] [--max=<呼ぶ数の上限>] [--model=deepseek-flash|gpt-6-luna] [--max-usd=1] [--conc=4] [--json=<出力>]
//   費用の見込みと0円の物差しだけ（LLM なし・DB なし・いつでも）: npx tsx scripts/st2-move-predict.ts --dry [--labels-from-materials]
//   2027-01-02 作業員W1（#2235 ブレイン v2・統括役 01/02）: --prompt=st2-move-v2 は第2の竹内のブレイン（scripts/lib/st2-brain-run.ts）で回す。
//     頭＝P0 の決め・考え・AIX-META（キャッシュ）／後ろ＝竹内さんの近い番・近い決め・場面の割合（RAG・DB を読む＝--dry も DB の材料で数える）。
//     金の分け方はこの台本の v1 と同じ式（下の91〜100行）・v1 の道（問い・手本・採点）は1字も変えない。--compare=<v1 の --json> で同じ問題の比べ・--write で考えの採点（3つ目の元）
//     実行（夜だけ・係の cmd）: LLM_TEST_MODE=deepseek-all npx tsx --env-file=.env.local scripts/st2-move-predict.ts --prompt=st2-move-v2 [--max=] [--conc=4] [--max-usd=] [--json=] [--compare=] [--write]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { problemHash, validLabelOf, writerFromMaterials, type ExamWriter, type ExamWriterLabelsFile } from "./lib/exam-writer-labels";
import { ownerStandardIndex, rebuildRoleOf, REBUILD_SKIP_JA } from "./lib/exam-owner-standard";
import {
  baselineOf, moveSystemPrompt, moveUserPrompt, parseMoveAnswer, pickExamples, sceneOfSub, scoreMove, silverRowOf, st2SceneLine, summarizeEval,
  assertPriorOnly, ST2_PROMPT_VERSION, type St2Answer, type St2EvalRow, type St2Problem, type St2SilverFile, type St2SilverRow,
} from "./lib/st2-move-predict";
import { ST2_LINE_DRAFT } from "./lib/st2-move-baseline";
import { ST2_BRAIN_VERSION } from "./lib/st2-brain";
import { st2CapUsdOf, st2Plan, st2Send, ST2_BUDGET, ST2_REAL_TRANSPORTS } from "./lib/st2-llm";
import { st2GateLine, st2GateTally, st2PoolFor, st2ProviderOf, st2WhyHeadCounts, ST2_GATE_VERSION } from "./lib/st2-send-gate";
import { applicationMaterialReason } from "../app/lib/test-pii-guard";
import { maskPII } from "../app/lib/pii-mask";
import { altPriceOf } from "../app/lib/llm-price";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const has = (k: string) => process.argv.includes(`--${k}`);
const problemsPath = arg("problems") ?? join("scripts", "brain-exam", "problems.json");
const labelsPath = arg("labels") ?? join(dirname(problemsPath), "writer-labels.json");
const silverPath = arg("silver-out") ?? join(dirname(problemsPath), "st2-silver.json");
const model = (arg("model") ?? "deepseek-flash").trim();
const conc = Math.max(1, Math.min(8, Number(arg("conc") ?? 4) || 4));
const maxCalls = Math.max(0, Number(arg("max") ?? 0) || 0);
/** OpenAI の回の上限の額（$・3 まで）。DeepSeek の回には効かない */
const maxUsd = st2CapUsdOf(arg("max-usd"), process.env.EXAM_MAX_USD); // ③b: --max-usd と係の EXAM_MAX_USD（依頼の --cap-usd）の小さい方
const dry = has("dry"), rebuild = has("rebuild"), write = has("write");
/** 問いの版（既定 v1・st2-move-v2＝第2の竹内のブレイン）。知らない版は止める */
const promptVer = (arg("prompt") ?? ST2_PROMPT_VERSION).trim();
/** 続けて読めない・呼べない回がこの数になったら止める（API の止まり・形の崩れ） */
const STOP_AFTER_FAILS = 5;
const jstHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;

type Prob = St2Problem & Record<string, unknown>;
const mask = (s: string) => maskPII(s, [], { keepDates: true });
/** 申込の書類の印がある問題は外す（場面の通・この番のお客様の発言） */
function piiReason(p: Prob): string | null {
  for (const m of p.context ?? []) { const r = applicationMaterialReason(m.t ?? ""); if (r) return r; }
  return applicationMaterialReason(String(p.customer ?? ""));
}
function writerOf(p: Prob, file: ExamWriterLabelsFile | null, fromMaterials: boolean): ExamWriter | null {
  const l = validLabelOf(file, p);
  if (l) return l.writer;
  if (fromMaterials) return writerFromMaterials(p as never).writer ?? null;
  return null;
}
async function pool<T, R>(items: ReadonlyArray<T>, n: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { for (;;) { const i = next++; if (i >= items.length) return; out[i] = await fn(items[i], i); } }));
  return out;
}

async function main() {
  if (promptVer !== ST2_PROMPT_VERSION && promptVer !== ST2_BRAIN_VERSION) { console.error(`知らない問いの版: ${promptVer}（${ST2_PROMPT_VERSION} か ${ST2_BRAIN_VERSION}）`); process.exit(1); }
  if (promptVer === ST2_BRAIN_VERSION && rebuild) { console.error(`${ST2_BRAIN_VERSION} は金の当てだけ（--rebuild は v1 で）`); process.exit(1); }
  if (!existsSync(problemsPath)) { console.error(`問題の置き場が無い: ${problemsPath}`); process.exit(1); }
  const problems = JSON.parse(readFileSync(problemsPath, "utf8")) as Prob[];
  const labels: ExamWriterLabelsFile | null = existsSync(labelsPath) ? JSON.parse(readFileSync(labelsPath, "utf8")) as ExamWriterLabelsFile : null;
  // 札の表が無い晩は止める（材料の印だけで当てるのは統括役の許しがある時・--labels-from-materials。費用の見込み --dry は材料の印で数えてよい）
  const fromMaterials = has("labels-from-materials") || (dry && !labels);
  if (!labels && !fromMaterials) { console.error(`書き手の札の表が無い: ${labelsPath}（係の晩の仕事 scripts/exam-writer-labels.ts --write の後に回す）`); process.exit(1); }
  const skipped: Record<string, number> = {};
  const bump = (k: string) => { skipped[k] = (skipped[k] ?? 0) + 1; };
  const gold: Prob[] = [], targets: Prob[] = [];
  // 2026-12-30 W2（#1649 の子・統括役 12/30 18時台）: 作り直しの的は正解の元で決める（scripts/lib/exam-owner-standard.ts の印の ref だけ＝振り返りの1枚・段上げの門・本物の外れの比べと同じ1つの正本）。
  //   理解の書面（私の読み）: ①形＝問題を 金／的／外す に分ける1か所の分かれ道に1つ足す（書き手が takeuchi でない問題を正解の元で 的／外す に分ける）・金の道は変えない
  //   ②前提＝入口は problems.json と W1 の札の表（版2 の answerFrom）・出口は呼ぶ問題（金の当て＋作り直し）と --dry の見込み・銀の表（--write の時）
  //     例外＝札の表が無い（材料の印だけ: 金は今まで通り・的は 0）・印が違う・正解の元が無い（版1）は的にしない
  //   ③入れ物＝「外した」の数え（skipped）に訳を2つ足す＝今の1行で見える（新しい欄・スイッチなし）
  //   ④言い直し＝作り直すのは正解が従業員の送信か分からない物だけ（12/29 の札で 157）。竹内さんの決めで直した正解（52）は竹内さんの基準なので予想で上書きしない。金はそのまま
  const std = ownerStandardIndex(labels, problems);
  for (const p of problems) {
    const w = writerOf(p, labels, fromMaterials);
    if (!w) { bump("札なし"); continue; }
    if (piiReason(p)) { bump("申込の書類の印"); continue; }
    if (!(p.accept ?? []).length) { bump("正解なし"); continue; }
    const role = rebuildRoleOf(w, std.of(p.id));
    if (role === "gold") gold.push(p);
    else if (role === "target") targets.push(p);
    else bump(REBUILD_SKIP_JA[role]);
  }
  // 2027-01-02 W1（#2235 ブレイン v2）: 金の分け方はここまで v1 と同じ。ここから先は v2 の道（v1 の道は下のまま）
  if (promptVer === ST2_BRAIN_VERSION) {
    const answerKb8 = new Map(Object.entries(labels?.labels ?? {}).map(([id, l]) => [id, (l.answerKb ?? []).map(String)] as const));
    const { runSt2BrainV2 } = await import("./lib/st2-brain-run");
    await runSt2BrainV2({
      problems: problems.length, gold, targets: targets.length, skipped, answerKb8, labelsNote: labels ? "" : "｜札は材料の印だけ",
      model, conc, maxCalls, maxUsd, dry, write, json: arg("json") ?? null, compare: arg("compare") ?? null, forceDay: has("force-day"), scoreLabel: arg("score-label") ?? null, mask,
    });
    return;
  }
  const sys = moveSystemPrompt();
  // 2027-01-01 W2（#1639・統括役 01/01 02:4x）: 送り先はモデルの名前で決める（分からない名前は止める）。
  //   手本の候補は送り先の関所で先に絞る（手本の数を保つため・送る時の st2Send がもう一度見る）
  const to = st2ProviderOf(model);
  if (!to) throw new Error(`送り先の分からないモデル: ${model}（deepseek-* か gpt-*）`);
  const exPool = st2PoolFor(gold, to, mask);
  const jobs: Array<{ p: Prob; kind: "eval" | "rebuild"; ex: Prob[] }> = [
    ...gold.map((p) => ({ p, kind: "eval" as const, ex: pickExamples(p, exPool.pool) })),
    ...(rebuild ? targets.map((p) => ({ p, kind: "rebuild" as const, ex: pickExamples(p, exPool.pool) })) : []),
  ].filter((j) => j.ex.length > 0);
  // 2027-01-01 W2（#1639 ② ア の条件1）: 手本はその番より前の記録だけ。混ざったら呼ぶ前に止める（--dry でも・試験 st2-move-predict.test.ts が置き場所を見る）
  for (const j of jobs) assertPriorOnly(j.p, j.ex.map((e) => ({ at: e.at, id: e.id })));
  const noEx = gold.length + (rebuild ? targets.length : 0) - jobs.length;
  const run = maxCalls ? jobs.slice(0, maxCalls) : jobs;
  console.log(`問題 ${problems.length}｜竹内さん ${gold.length}（金）・作り直し待ち ${targets.length}｜外した ${Object.entries(skipped).map(([k, v]) => `${k} ${v}`).join("・") || "0"}｜手本0 ${noEx}｜呼ぶ ${run.length}（${rebuild ? "金＋作り直し" : "金だけ"}）${labels ? "" : "｜札は材料の印だけ"}`);

  // 0円の物差し2つ（同じ手本・同じ問題）
  const baseRow = (p: Prob, ex: Prob[], llm: St2Answer | null): St2EvalRow => {
    const b = baselineOf(p, ex);
    const acc = p.accept ?? [], mn = p.mustNot ?? [];
    return { id: p.id, scene: sceneOfSub(p.sub), examples: ex.length, llm: llm ? scoreMove(llm.code, acc, mn) : null, majority: b.majority ? scoreMove(b.majority, acc, mn) : null, nearest: b.nearest ? scoreMove(b.nearest, acc, mn) : null, sure: llm?.sure ?? null };
  };

  // 関所の見込み（LLM なし）: 本番と同じ st2Plan で組む＝見込みと本番で同じ物を数える（本番の呼び出しは st2Send が同じ物をもう一度組んで見る）
  const render = (p: Prob, ex: ReadonlyArray<Prob>) => moveUserPrompt(p, ex, [], mask);
  const plans = run.map((j) => st2Plan(j, { model, system: sys, render, mask }));
  console.log(st2GateLine(to, st2GateTally(plans, exPool.dropped)));

  if (dry) {
    const ready = plans.flatMap((pl) => (pl.status === "ready" ? [pl] : []));
    const chars = ready.map((pl) => pl.user.length).sort((a, b) => a - b);
    const tot = chars.reduce((a, b) => a + b, 0);
    const TOK_PER_CHAR = 0.8, OUT_TOK = 80;
    const OPENAI_OUT_HIGH = 1000; // OpenAI は考えの字も出力に数える（係 conductor は考えの深さ low）＝上の端の見込み
    const est = (m: string, outTok = OUT_TOK) => { const pr = altPriceOf(m); if (!pr) return "値段の表に無い"; const usd = (tot * TOK_PER_CHAR * pr.in + ready.length * sys.length * TOK_PER_CHAR * pr.read + ready.length * outTok * pr.out) / 1e6; return `$${usd.toFixed(2)}`; };
    console.log(`問いの字（関所を通った ${ready.length}）: system ${sys.length}（前置きのキャッシュ）・user p50 ${chars[Math.floor(chars.length / 2)] ?? 0}・p90 ${chars[Math.floor(chars.length * 0.9)] ?? 0}・合計 ${tot}`);
    console.log(`費用の見込み（夜・1字 ${TOK_PER_CHAR} トークン・出力 ${OUT_TOK}）: ${to === "deepseek" ? `flash ${est("deepseek-flash")}｜pro ${est("deepseek-v4-pro")}` : `${model} ${est(model)}（考えの字を足して1回 ${OPENAI_OUT_HIGH} トークンなら ${est(model, OPENAI_OUT_HIGH)}・上限 --max-usd $${maxUsd}）`}`);
    const s = summarizeEval(run.flatMap((j, i) => { const pl = plans[i]; return j.kind === "eval" && pl.status === "ready" ? [baseRow(j.p, pl.ex, null)] : []; }));
    console.log("0円の物差し（金・関所を通った番・場面ごと）:");
    for (const e of [...s.perScene, s.all]) console.log(st2SceneLine(e).replace(/｜第2の竹内 [^｜]*/, "").replace(/（読めない \d+）/, ""));
    return;
  }

  if (!(jstHour >= 22 || jstHour < 8) && !has("force-day")) { console.error(`昼（JST ${jstHour}時）は LLM を回さない（22〜8時・--force-day は統括役の許しがある時だけ）`); process.exit(2); }
  if (!ST2_REAL_TRANSPORTS[to]) { console.error(`${to} の道が無い`); process.exit(1); }
  const { setupLlmTest } = await import("./lib/llm-test-harness");
  // ③c（2027-01-01 W2）: 名前に送り先を足す＝llm_usage_logs の route が送り先ごとに分かれる（script:st2-move-predict-openai／-deepseek）。
  //   harness は終わりの行の額を「この route・この回の開始から」で数える＝晩に係が2本を同時に流しても、片方の行を他方の額に数えない
  //   （係はその行の「DeepSeek・Jev 等」「うち OpenAI」を晩の上限と OpenAI の晩の関所に数える）。action は今のまま script:st2-move-predict
  const h = await setupLlmTest(`st2-move-predict-${to}`);
  const t0 = Date.now();
  try {
    // 2027-01-01 W2（#1639・統括役 01/01 02:4x）: 呼ぶのは共通の口 st2Send だけ（送り先ごとの関所・先を見ない門・送る文の関所を通る）。
    //   関所で止まった番は呼ばない・数えない（読めないとも数えない）。手本は関所を通った物（plans と同じ）で0円の物差しも数える
    ST2_BUDGET.maxUsd = maxUsd; // この回の上限の額（送り先によらず1つ・共通の口の道が呼ぶ前に見る・③b）
    let fails = 0, stopped = false, calls = 0;
    const outs = await pool(run, conc, async (j) => {
      if (stopped) return null;
      const out = await st2Send(j, { model, system: sys, render, mask, parse: parseMoveAnswer, maxTokens: 200, timeoutMs: 45_000, action: "script:st2-move-predict" });
      if (out.status === "blocked") return out;
      calls++;
      if (out.value) fails = 0; else if (++fails >= STOP_AFTER_FAILS) { stopped = true; console.error(`続けて ${fails} 回 読めない・呼べない → 止める`); }
      return out;
    });
    const answers = outs.map((o) => (o && o.status === "sent" ? o.value : null));
    const gate = st2GateTally(outs, exPool.dropped);
    console.log(st2GateLine(to, gate));
    console.log(`この回の費用（手元の数え・${to === "openai" ? "llm_usage_logs にも1回ずつ" : "DeepSeek の読みの記録（llm_usage_logs）と同じ式"}）: $${ST2_BUDGET.spentUsd.toFixed(3)}（呼んだ ${ST2_BUDGET.calls}・上限 $${maxUsd}${process.env.EXAM_MAX_USD ? "（係の上限 EXAM_MAX_USD と比べた小さい方）" : ""}・上限で呼ばなかった ${ST2_BUDGET.over}）`);
    const evalRows: St2EvalRow[] = [], silver: St2SilverRow[] = [];
    run.forEach((j, i) => { const pl = plans[i]; if (j.kind === "eval" && pl.status === "ready") evalRows.push(baseRow(j.p, pl.ex, answers[i])); });
    const s = summarizeEval(evalRows);
    console.log(`\n第2の竹内の一手（金 ${evalRows.length}問・${model}・${ST2_PROMPT_VERSION}・呼んだ ${calls}・${Math.round((Date.now() - t0) / 1000)}秒${stopped ? "・途中で止めた" : ""}）`);
    for (const e of [...s.perScene, s.all]) console.log(st2SceneLine(e));
    const use = new Set(s.perScene.filter((e) => e.use).map((e) => e.scene));
    console.log(`使う場面: ${[...use].join("・") || "なし"}（線の案 番${ST2_LINE_DRAFT.minN}以上・下の端 道${ST2_LINE_DRAFT.routeLow}%・符号${ST2_LINE_DRAFT.codeLow}%・0円の物差し2つより当たる）`);
    run.forEach((j, i) => { const a = answers[i]; if (j.kind === "rebuild" && a) silver.push(silverRowOf(j.p, problemHash(j.p), a, use)); });
    if (rebuild) console.log(`作り直しの予想 ${silver.length}問（使う ${silver.filter((r) => r.use).length}・読めない ${run.filter((j, i) => j.kind === "rebuild" && plans[i].status === "ready").length - silver.length}）`);
    const json = arg("json");
    if (json) writeFileSync(json, JSON.stringify({ at: new Date().toISOString(), model, prompt: ST2_PROMPT_VERSION, line: ST2_LINE_DRAFT, counts: { problems: problems.length, gold: gold.length, targets: targets.length, skipped, calls }, gate: { version: ST2_GATE_VERSION, to, send: gate.send, blocked: st2WhyHeadCounts(gate.blocked), exDropped: st2WhyHeadCounts(gate.exDropped), poolDropped: st2WhyHeadCounts(gate.poolDropped) }, scenes: s.perScene, all: s.all, rows: evalRows, silver }, null, 1));
    if (write && rebuild) {
      const file: St2SilverFile = { version: 1, builtAt: new Date().toISOString(), model, prompt: ST2_PROMPT_VERSION, line: ST2_LINE_DRAFT, scenes: s.perScene, rows: silver };
      writeFileSync(silverPath, JSON.stringify(file, null, 1));
      console.log(`銀の表を書いた: ${silverPath}（${silver.length}行）`);
    }
  } finally {
    await h.finish();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
