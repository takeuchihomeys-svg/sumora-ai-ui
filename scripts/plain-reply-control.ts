// scripts/plain-reply-control.ts — 当たり前の返信の対照（台帳 #1931 の2つ目・作業員W2 12/27・統括役 12/27 14:4x の OK と条件6つ）
//   純関数と理解の書面は scripts/lib/plain-reply-control.ts。ここは読み書きと呼び出しだけ。
//
//   選ぶ:   npx tsx --env-file=.env.local scripts/plain-reply-control.ts --plan --night=YYYY-MM-DD [--n=80] [--write]
//           （LLM 0・DB 0。frs の OpenAI の回の表と解いた行から、竹内さんが返信した番で AI の文の判定がある番を選ぶ。送らない番は数と種類だけ1行）
//   回す:   係に積む1行（--plan --write が出す）＝ LLM_TEST_MODE=deepseek-all・LLM_ALT_ROUTES=exam_plain_reply=openai で --run --night=YYYY-MM-DD --max-usd=1
//           （setupLlmTest・YUMA の印・送り先の守りが OpenAI と言わなければ1回も呼ばない・上限 $1 の前で止める・答えのモデルが違えばその場で止める）
//   数える: npx tsx scripts/plain-reply-control.ts --score --night=YYYY-MM-DD [--write]（LLM 0・数と場面の名だけ）
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { SOLVE_DIR, readSolveRows } from "./lib/full-record-solve";
import { parseSolveRun, solveRunNameOf, type SolveRun } from "./lib/full-record-solve-night";
import {
  PLAIN_CAND_SKIP_JA, PLAIN_DIR, PLAIN_REPLY_ACTION, PLAIN_REPLY_MAX_TOKENS, PLAIN_REPLY_PICKS_DEFAULT, PLAIN_REPLY_VERSION, frsWriterModelOf, plainBudgetStop, plainCandidatesOf,
  plainCapOf, plainModelOk, plainPickOf, plainPlanFileOf, plainPromptOf, plainReserveUsd, plainResultsFileOf, plainRouteCheck, plainScoreLines, plainScoreOf, plainSkipCount,
  plainSkipLine, plainSummaryFileOf, plainTextsFileOf, plainUsdOf, plainVerdictOf, type PlainCandidate, type PlainProblem, type PlainResultRow, type PlainSkipWhy, type PlainUsage,
} from "./lib/plain-reply-control";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => { const a = argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const flag = (k: string) => argv.includes(`--${k}`);
const fwd = (p: string) => p.replace(/\\/g, "/");

type SkipAcc = { why: Partial<Record<PlainSkipWhy, number>>; kinds: Record<string, number> };
type PlainPlan = { v: string; night: string; at: string; model: string; n: number; picks: PlainCandidate[]; candSkipped: Record<string, number>; skip: SkipAcc; reserveUsd: number };

/** その晩の OpenAI の frs の番の表（本の回と回の分け）。崩れた表は訳を返す（黙って0番にしない） */
function readRuns(root: string, night: string): { runs: SolveRun[]; bad: string[] } {
  const dir = SOLVE_DIR(root, "openai");
  const runs: SolveRun[] = [], bad: string[] = [];
  if (!existsSync(dir)) return { runs, bad };
  for (const f of readdirSync(dir).sort()) {
    const nm = solveRunNameOf(f);
    if (!nm || nm.night !== night) continue;
    try {
      const r = parseSolveRun(JSON.parse(readFileSync(join(dir, f), "utf8")));
      if (r.run) runs.push(r.run); else bad.push(`${f}（${r.why}）`);
    } catch { bad.push(`${f}（読めない）`); }
  }
  return { runs, bad };
}
/** 伏せた問題（frs の作る段が申込の門・申込の書類の手前の切り・maskExamText を当てた物）。読むのは送る文の材料の欄だけ */
const probCache = new Map<string, Map<string, PlainProblem>>();
function problemsOf(root: string, file: string): Map<string, PlainProblem> {
  if (!/^problems-\d{4}-\d{2}-\d{2}(?:-[a-z0-9]{1,12})?\.json$/.test(file)) throw new Error(`問題の表の名が違う（${file}）`);
  const hit = probCache.get(file);
  if (hit) return hit;
  const m = new Map<string, PlainProblem>();
  const f = join(SOLVE_DIR(root, "openai"), file);
  if (existsSync(f)) {
    const arr = JSON.parse(readFileSync(f, "utf8")) as unknown;
    if (Array.isArray(arr)) for (const p of arr as Array<Record<string, unknown>>) {
      if (!p || typeof p.id !== "string") continue;
      m.set(p.id, { id: p.id, afterOurs: !!p.afterOurs, context: Array.isArray(p.context) ? (p.context as PlainProblem["context"]) : [], staffText: typeof p.staffText === "string" ? p.staffText : null });
    }
  }
  probCache.set(file, m);
  return m;
}
const countBy = <T,>(xs: readonly T[], f: (x: T) => string) => xs.reduce((m, x) => { const k = f(x); m[k] = (m[k] ?? 0) + 1; return m; }, {} as Record<string, number>);
const joinCounts = (m: Record<string, number>) => Object.entries(m).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => `${k} ${n}`).join("・");

function plan(root: string, night: string): void {
  const { runs, bad } = readRuns(root, night);
  const { rows, bad: badRows } = readSolveRows(root, "openai");
  const { cands, skipped } = plainCandidatesOf(runs, rows, night);
  const candSkipped: Record<string, number> = Object.fromEntries(Object.entries(skipped).filter(([, n]) => n > 0).map(([k, n]) => [PLAIN_CAND_SKIP_JA[k as keyof typeof PLAIN_CAND_SKIP_JA], n]));
  const acc: SkipAcc = { why: {}, kinds: {} };
  const ok: Array<{ c: PlainCandidate; chars: number }> = [];
  let noProblem = 0;
  for (const c of cands) {
    const p = problemsOf(root, c.problemsFile).get(c.id);
    if (!p) { noProblem++; continue; }
    const pr = plainPromptOf(p);
    if (!pr.ok) { plainSkipCount(acc, pr); continue; }
    ok.push({ c, chars: pr.chars });
  }
  if (noProblem) candSkipped["伏せた問題が無い"] = noProblem;
  const n = Number(arg("n", String(PLAIN_REPLY_PICKS_DEFAULT)));
  const picks = plainPickOf(ok.map((x) => x.c), n);
  const chars = new Map<string, number>(ok.map((x): [string, number] => [x.c.key, x.chars]));
  const model = frsWriterModelOf(process.env);
  const reserveUsd = Math.round(picks.reduce((a, c) => a + plainReserveUsd(model, chars.get(c.key) ?? 0), 0) * 1e4) / 1e4;
  const tonightRows = rows.filter((r) => r.night === night).length;
  console.log(`当たり前の返信の対照 選ぶ（#1931 の2つ目・${PLAIN_REPLY_VERSION}・LLM 0・DB 0）: 晩 ${night}・OpenAI の frs の表 ${runs.length}（${runs.map((r) => `${r.label} ${r.items.length}番`).join("・") || "なし"}）${bad.length ? `・読めない表 ${bad.length}（${bad.join("・")}）` : ""}・その晩の解いた行 ${tonightRows}${badRows ? `（崩れた行 ${badRows}）` : ""}`);
  console.log(`  候補 ${cands.length}${Object.keys(candSkipped).length ? `（候補にしない: ${joinCounts(candSkipped)}）` : ""}`);
  console.log(`  ${plainSkipLine(acc.why, acc.kinds)}`);
  const mm0 = picks.filter((c) => !(Number(c.matMiss) > 0)).length;
  console.log(`  選んだ ${picks.length}（材料の欠けなし＝AI と比べる ${mm0}・欠けあり＝参考 ${picks.length - mm0}）・AI の判定 ${joinCounts(countBy(picks, (c) => c.ai)) || "—"}・場面 ${joinCounts(countBy(picks, (c) => c.scene ?? "（場面なし）")) || "—"}`);
  console.log(`  費用の見込み（高め・入力は字数×1.5・出力は上限 ${PLAIN_REPLY_MAX_TOKENS} いっぱい）: $${reserveUsd.toFixed(4)}・モデル ${model}（frs の書き手と同じ）・上限 $1（越える前に止める）`);
  if (!flag("write")) { console.log("  （数えるだけ・書く時は --write）"); return; }
  if (!picks.length) { console.log("  選んだ番が0＝書かない"); process.exitCode = 3; return; }
  mkdirSync(PLAIN_DIR(root), { recursive: true });
  const out: PlainPlan = { v: PLAIN_REPLY_VERSION, night, at: new Date().toISOString(), model, n: picks.length, picks, candSkipped, skip: acc, reserveUsd };
  writeFileSync(plainPlanFileOf(root, night), JSON.stringify(out, null, 1));
  console.log(`  書いた: ${fwd(plainPlanFileOf(root, night))}（番の鍵・id・場面・AI の判定の札だけ・本文なし）`);
  console.log(`  回す（統括役の OK の日の昼に1本・この台本は積まない）: npx tsx --env-file=.env.local scripts/exam-conductor.ts --add --runner=cmd --day-ok --label=prc-${night} --owner=作業員W2 --cwd="${fwd(process.cwd())}" --cap-usd=1 --env=LLM_TEST_MODE=deepseek-all,LLM_ALT_ROUTES=${PLAIN_REPLY_ACTION}=openai,EXAM_OPENAI_SPARE=off --cmd="scripts/plain-reply-control.ts --run --night=${night} --max-usd=1"`);
  console.log(`  数える（回した後・LLM 0）: npx tsx scripts/plain-reply-control.ts --score --night=${night} --write`);
}

function readResults(root: string, night: string): PlainResultRow[] {
  const f = plainResultsFileOf(root, night);
  if (!existsSync(f)) return [];
  const out: PlainResultRow[] = [];
  for (const line of readFileSync(f, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line) as PlainResultRow; if (r && typeof r.key === "string" && r.night === night) out.push(r); } catch { /* 崩れた行は数えない */ }
  }
  return out;
}

async function run(root: string, night: string): Promise<void> {
  const { setupLlmTest } = await import("./lib/llm-test-harness");
  const h = await setupLlmTest("plain-reply-control");
  let spent = 0, calls = 0, errs = 0, stopped: string | null = null;
  const acc: SkipAcc = { why: {}, kinds: {} };
  try {
    const { YUMA_CONVERSATION_ID } = await import("../app/lib/test-conversations");
    const { sumoraLlmMarks } = await import("../app/lib/llm-usage-recorder");
    h.assertYuma(YUMA_CONVERSATION_ID, "当たり前の返信の対照");
    const route = plainRouteCheck(process.env);
    if (!route.ok || !route.model) { console.log(`⛔ 送り先の守り: 1回も呼ばない（${route.why.join("／")}）`); process.exitCode = 3; return; }
    const model = route.model;
    const planFile = plainPlanFileOf(root, night);
    if (!existsSync(planFile)) { console.log(`⛔ 番の表が無い（${fwd(planFile)}）＝先に --plan --write`); process.exitCode = 2; return; }
    const plan = JSON.parse(readFileSync(planFile, "utf8")) as PlainPlan;
    if (plan.v !== PLAIN_REPLY_VERSION || plan.night !== night || !Array.isArray(plan.picks)) { console.log(`⛔ 番の表の版・晩が違う（${String(plan.v)}・${String(plan.night)}）`); process.exitCode = 2; return; }
    if (plan.model !== model) { console.log(`⛔ 番の表のモデル（${plan.model}）と送り先のモデル（${model}）が違う＝選び直す`); process.exitCode = 2; return; }
    const cap = plainCapOf(arg("max-usd"), process.env.EXAM_MAX_USD);
    const done = new Set(readResults(root, night).filter((r) => !r.err).map((r) => r.key));
    mkdirSync(PLAIN_DIR(root), { recursive: true });
    const resultsFile = plainResultsFileOf(root, night), textsFile = plainTextsFileOf(root, night);
    console.log(`当たり前の返信の対照 回す（#1931 の2つ目・${PLAIN_REPLY_VERSION}）: 晩 ${night}・番 ${plan.picks.length}（済み ${done.size}）・送り先 OpenAI ${model}（名札 ${PLAIN_REPLY_ACTION}）・上限 $${cap}`);
    let streak = 0;
    for (const c of plan.picks) {
      if (done.has(c.key)) continue;
      const p = problemsOf(root, c.problemsFile).get(c.id);
      if (!p) { acc.why.empty = (acc.why.empty ?? 0) + 1; continue; }
      const pr = plainPromptOf(p);
      if (!pr.ok) { plainSkipCount(acc, pr); continue; }
      const reserve = plainReserveUsd(model, pr.chars);
      if (plainBudgetStop(spent, reserve, cap)) { stopped = `上限 $${cap} の前で止めた（使った $${spent.toFixed(4)}・次の1回の高め $${reserve.toFixed(4)}）`; break; }
      calls++;
      let text: string | null = null, err: string | null = null, gotModel: string | null = null, usd = 0;
      try {
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY ?? "", "anthropic-version": "2023-06-01", ...sumoraLlmMarks(PLAIN_REPLY_ACTION, YUMA_CONVERSATION_ID) },
          body: JSON.stringify({ model: "claude-haiku-4-5", max_tokens: PLAIN_REPLY_MAX_TOKENS, system: pr.system, messages: [{ role: "user", content: pr.user }] }),
        });
        const d = (await res.json().catch(() => null)) as { model?: unknown; content?: Array<{ type?: string; text?: string }>; usage?: PlainUsage; stop_reason?: string } | null;
        const m0 = d?.model;
        gotModel = typeof m0 === "string" ? m0 : null;
        if (gotModel && /^gpt-/.test(gotModel)) usd = plainUsdOf(gotModel, d?.usage);
        if (!res.ok) err = `status ${res.status}`;
        else if (!plainModelOk(gotModel, model)) err = `答えのモデルが守りと違う（${gotModel ?? "不明"}）`;
        else {
          text = (d?.content ?? []).filter((b) => b?.type === "text").map((b) => String(b.text ?? "")).join("").trim() || null;
          if (!text) err = d?.stop_reason === "max_tokens" ? "答えが上限で切れて空" : "答えが空";
        }
      } catch (e) { err = `呼べない（${e instanceof Error ? e.message.split("\n")[0].slice(0, 60) : "?"}）`; }
      spent += usd;
      const plain = text ? plainVerdictOf(c.gold, text, p.staffText) : null;
      const row: PlainResultRow = { v: PLAIN_REPLY_VERSION, key: c.key, id: c.id, label: c.label, night, at: new Date().toISOString(), scene: c.scene, matMiss: c.matMiss, ai: c.ai, plain, err, usd: Math.round(usd * 1e6) / 1e6, model: gotModel, chars: pr.chars };
      appendFileSync(resultsFile, `${JSON.stringify(row)}\n`);
      if (text) appendFileSync(textsFile, `${JSON.stringify({ key: c.key, id: c.id, text })}\n`);
      if (err) errs++;
      if (gotModel && !plainModelOk(gotModel, model)) { stopped = `答えのモデルが守りと違う（${gotModel}）＝回を止めた`; break; }
      streak = err ? streak + 1 : 0;
      if (streak >= 3) { stopped = "3回続けて誤り＝回を止めた"; break; }
    }
    console.log(`  ${plainSkipLine(acc.why, acc.kinds)}`);
    console.log(`  呼んだ ${calls}回（誤り ${errs}）・値段の表で $${spent.toFixed(4)}${stopped ? `・${stopped}` : ""}`);
    if (stopped) process.exitCode = 4;
    const s = plainScoreOf(readResults(root, night));
    for (const l of plainScoreLines(s)) console.log(`  ${l}`);
  } finally {
    await h.finish();
  }
}

function score(root: string, night: string): void {
  const rows = readResults(root, night);
  if (!rows.length) { console.log(`判定の行が無い（${fwd(plainResultsFileOf(root, night))}）`); process.exitCode = 2; return; }
  const s = plainScoreOf(rows);
  console.log(`当たり前の返信の対照 数える（#1931 の2つ目・${PLAIN_REPLY_VERSION}・LLM 0）: 晩 ${night}`);
  for (const l of plainScoreLines(s)) console.log(`  ${l}`);
  if (flag("write")) { writeFileSync(plainSummaryFileOf(root, night), JSON.stringify({ v: PLAIN_REPLY_VERSION, night, at: new Date().toISOString(), score: s }, null, 1)); console.log(`  書いた: ${fwd(plainSummaryFileOf(root, night))}`); }
}

async function main(): Promise<void> {
  const night = arg("night");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(night)) throw new Error("--night=YYYY-MM-DD（frs の晩）が要る");
  const root = examCacheRoot();
  if (flag("plan")) return plan(root, night);
  if (flag("run")) return run(root, night);
  if (flag("score")) return score(root, night);
  console.log("--plan [--n=80] [--write]｜--run [--max-usd=1]｜--score [--write] のどれか（--night=YYYY-MM-DD）");
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
