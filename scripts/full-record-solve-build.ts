// scripts/full-record-solve-build.ts — 全部の記録の物差しの夜の回の1つ目の手「作る」（台帳 #1835 ①・#1682 ②・KB 2c377b1d）
//   今夜の番の表（<exam-cache>/full-record-solve/plan-<晩>.json・full-record-solve.ts --plan --write）→ 問題の置き場 problems-<晩>.json と番の表 run-<晩>.json。
//   DB を読む（会話の id・お客様の最後の通の時刻・問題の材料＝brain-exam-add.buildProblem の申込の門・申込の書類の手前で切る・伏せる）・LLM 0・埋め込み 0。
//   spec.json と problems.json は書かない（試験の問題集に足さない＝物差しの問題だけ）。伏せた後に個人の値が残る問題は書かない（realmiss と同じ problemPiiLeft）。
//   昼（JST 9〜22時）は --sample=N（5まで）の試しだけ（営業時間に重い読みをしない）・夜は全部。
//   形と前提は scripts/lib/full-record-solve-night.ts の頭の注（作る → 解く（係の順番待ち・統括役の OK の晩から）→ 行にする --collect）
// 実行:
//   npx tsx --env-file=.env.local scripts/full-record-solve-build.ts [--night=YYYY-MM-DD] [--sample=3] [--write] [--cost-dir=<brain-exam の results>]
//   （--write で置き場と番の表を書く・無ければ数えるだけ。最後に出る係の順番待ちの1行は人が積む＝この台本は積まない・LLM を呼ばない）
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { convIndexOf } from "./lib/turn-table-gaps";
import { tallyReasons } from "./lib/realmiss-table";
import { FULL_RECORD_SOLVE_VERSION, SOLVE_DIR, costPerTurnOf, examCostSamplesOf, readSolveRows, solveCostOf, solvePlanFileOf, upcomingNightKeyOf, type SolvePlan } from "./lib/full-record-solve";
import {
  SOLVE_BUILD_SAMPLE_MAX, solveLabelOf, solveProblemIdOf, solveProblemsFileOf, solveQueueCmdOf, solveRunCostOf, solveRunFileOf, solveRunItemOf, solveSpecOf, solveSpecProblemOf,
  type SolveRun, type SolveRunItem,
} from "./lib/full-record-solve-night";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);
const jstHour = (ms: number) => new Date(ms + 9 * 3_600_000).getUTCHours();

/** その番のお客様の最後の通の時刻（竹内さんの最初の送信より前・時刻だけ読む＝exam-pick-turns と同じ読み） */
async function custAtRead(sb: SupabaseClient, fullConv: string, sendAt: string): Promise<string | null> {
  const { data, error } = await sb.from("messages").select("created_at").eq("conversation_id", fullConv).eq("sender", "customer")
    .lt("created_at", new Date(Date.parse(sendAt)).toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle(); // 一番新しい1通だけ（切り捨ての読みではない）
  if (error) throw new Error(`messages: ${error.message}`);
  return (data as { created_at: string } | null)?.created_at ?? null;
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const now = Date.now();
  const night = arg("night") || upcomingNightKeyOf(now);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(night)) throw new Error(`--night は YYYY-MM-DD（${night}）`);
  const sampleRaw = arg("sample");
  const sample = sampleRaw ? Number(sampleRaw) : null;
  if (sample != null && (!Number.isInteger(sample) || sample < 1)) throw new Error(`--sample は 1 以上の整数（${sampleRaw}）`);
  const h = jstHour(now);
  if (h >= 9 && h < 22 && (sample == null || sample > SOLVE_BUILD_SAMPLE_MAX)) throw new Error(`昼（JST 9〜22時）は --sample=${SOLVE_BUILD_SAMPLE_MAX} までの試しだけ（営業時間に重い読みをしない・今 ${h}時）`);
  const root = examCacheRoot();
  const pf = solvePlanFileOf(root, night);
  if (!existsSync(pf)) throw new Error(`今夜の番の表が無い（${pf}）。先に npx tsx scripts/full-record-solve.ts --plan --night=${night} --write`);
  const plan = JSON.parse(readFileSync(pf, "utf8")) as SolvePlan;
  if (plan.night !== night || !Array.isArray(plan.picks)) throw new Error(`番の表の晩が違う・番が無い（${pf}）`);
  const picks = sample != null ? plan.picks.slice(0, sample) : plan.picks;

  const sb = createClient(url, key, { auth: { persistSession: false } });
  const convIds = await fetchAllRows<{ id: string }>((a, b) => sb.from("conversations").select("id").order("id").range(a, b), { label: "conversations" });
  const convIdx = convIndexOf(convIds.map((r) => r.id));
  const { buildProblem } = await import("./brain-exam-add"); // 台本の入口（require.main）は走らない＝問題を作る部品だけ
  const { problemPiiLeft } = await import("./lib/realmiss-table");

  const problems: unknown[] = [], items: SolveRunItem[] = [], skipped: string[] = [];
  for (let i = 0; i < picks.length; i++) {
    const p = picks[i];
    const full = convIdx.get(String(p.conv).slice(0, 8).toLowerCase());
    if (!full) { skipped.push("会話の id が決まらない"); continue; }
    const custAt = await custAtRead(sb, full, p.at);
    if (!custAt) { skipped.push("お客様の通が読めない"); continue; }
    const custIso = new Date(Date.parse(custAt)).toISOString();
    const s = solveSpecOf(p, { fullConv: full, custAt: custIso });
    const bad = solveSpecProblemOf(s, p.at);
    if (bad) { skipped.push(bad); continue; }
    const id = solveProblemIdOf(night, plan.picks.indexOf(p));
    const b = await buildProblem({ ...s, id } as never);
    if (typeof b === "string") { skipped.push(b.startsWith("申込の門") ? "申込の門" : b.slice(0, 24)); continue; }
    const { data: conv } = await sb.from("conversations").select("customer_name").eq("id", full).maybeSingle(); // 伏せの確かめだけ（出さない）
    const raw = String((conv as { customer_name?: string | null } | null)?.customer_name ?? "");
    if (problemPiiLeft(b as never, [raw, ...raw.split(/[\s　]+/)])) { skipped.push("伏せた後に個人の値が残る"); continue; }
    problems.push(b);
    items.push(solveRunItemOf(id, p, custIso));
  }

  const costDir = arg("cost-dir") || join(process.cwd(), "scripts", "brain-exam", "results");
  const brainCost = solveCostOf(readSolveRows(root).rows) ?? costPerTurnOf(examCostSamplesOf(costDir, { take: 40 }));
  const est = solveRunCostOf(items, brainCost);
  const fwd = (p: string) => p.replace(/\\/g, "/"); // 係の --cmd に入れる道は / で（引用符の中の \ の読み違いを作らない）
  const problemsFile = fwd(solveProblemsFileOf(root, night));
  const run: SolveRun = {
    v: FULL_RECORD_SOLVE_VERSION, night, ref: plan.ref, label: solveLabelOf(night), problemsFile, at: new Date(now).toISOString(), picks: plan.picks.length, sample,
    items, skipped: Object.fromEntries(tallyReasons(skipped)),
  };
  const count = (xs: ReadonlyArray<string>) => tallyReasons(xs).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・") || "なし";
  const drafts = items.filter((x) => x.draft).length;
  console.log(`全部の記録の物差し 夜の回 ① 作る（#1835 ①・#1682 ②・LLM 0）: 晩 ${night}・版 ${plan.ref}・今夜の番 ${plan.picks.length}${sample != null ? `（試し ${picks.length}）` : ""}`);
  console.log(`  作れた問題 ${items.length}（竹内さんが返信した番＝文を比べる ${drafts}・AIX の番 ${items.length - drafts}・取っておいた組 ${items.filter((x) => x.group === "hold").length}）・作れなかった ${skipped.length}（${count(skipped)}）`);
  console.log(`  費用の見込み（解く回）: ${est.usd == null ? "—（ブレインの段の過去の実額が無い）" : `約 $${est.usd.toFixed(2)}（高め $${(est.hi ?? 0).toFixed(2)}）→ 係の上限 --cap-usd=${est.capUsd}`}・ブレインの段 1番 ${brainCost.perTurn == null ? "—" : `$${brainCost.perTurn}`}（${brainCost.src}）＋下書きの段は返信の番だけ`);
  if (flag("write") && items.length) {
    mkdirSync(SOLVE_DIR(root), { recursive: true });
    writeFileSync(problemsFile, JSON.stringify(problems, null, 1));
    writeFileSync(solveRunFileOf(root, night), JSON.stringify(run, null, 1));
    console.log(`  書いた: ${problemsFile}（伏せた問題 ${items.length}）／${solveRunFileOf(root, night)}（番の表・本文なし）`);
    console.log(`  解く（統括役の OK の晩に係へ積む・この台本は積まない）: ${solveQueueCmdOf(run, { cwd: fwd(process.cwd()), capUsd: est.capUsd ?? 0.5 })}`);
    console.log(`  行にする（解いた後・LLM 0）: npx tsx scripts/full-record-solve.ts --collect --night=${night} --write → --summarize --write`);
  } else console.log(flag("write") ? "  作れた問題が0＝書かない" : "  （数えるだけ・書く時は --write）");
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
