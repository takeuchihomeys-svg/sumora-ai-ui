// scripts/exam-problem-thoughts.ts — 問題集（problems.json）の thoughts 欄だけを、表 takeuchi_thought_problems（status=in_exam）の写しに直す（LLM 0・表を1回軽く読む・会話は読まない）
//
// 2026-12-26 作業員W2（台帳 #1835・統括役 12/26 18時台・KB 70417c22 のつなぎ目 (3)）: 作り直し（brain-exam-add.ts --rebuild）は DB を問題ごとに読むので毎晩は回さない。
//   欄だけをこの台本で毎晩写す（晩の費用0の仕事 scripts/lib/exam-night-jobs.ts・係の作業ツリーの problems.json）。部品と前提は scripts/lib/exam-problem-thoughts.ts。
//   表が読めない晩は問題集に触らない（終わりの番号 1＝晩の記録に「落ちた」）。問題集が無い作業ツリーは何もしない（0）。止める: EXAM_PROBLEM_THOUGHTS=off
//   書く物: problems.json（変わった時だけ・一時ファイル → rename）と <exam-cache>/exam-problem-thoughts.json（数と問題の番号だけ・本文なし）。--dry はどちらも書かない
// 実行: npx tsx --env-file=.env.local scripts/exam-problem-thoughts.ts [--problems=<道>] [--dry]
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { atomicWriteJson } from "./lib/exam-shared-file";
import { examCacheRoot } from "./lib/llm-cassette";
import { problemThoughtsOn, readThoughtLinks, thoughtsFillLine, withProblemThoughts, PROBLEM_THOUGHTS_SUMMARY } from "./lib/exam-problem-thoughts";

const args = process.argv.slice(2);
const arg = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const dry = args.includes("--dry");
const problemsPath = arg("problems") ?? join("scripts", "brain-exam", "problems.json");

async function main() {
  if (!problemThoughtsOn()) { console.log("考えの欄（#1835）: EXAM_PROBLEM_THOUGHTS=off＝問題集はそのまま"); return; }
  if (!existsSync(problemsPath)) { console.log(`考えの欄（#1835）: 問題集が無い（${problemsPath}）＝写す物なし`); return; }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error("考えの欄（#1835）: SUPABASE_SERVICE_ROLE_KEY が無い（--env-file=.env.local）＝問題集はそのまま"); process.exitCode = 1; return; }
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const th = await readThoughtLinks(sb);
  if (!th.links) { console.error(`考えの欄（#1835）: 表が読めない（${th.why}）＝問題集はそのまま`); process.exitCode = 1; return; }
  const raw = JSON.parse(readFileSync(problemsPath, "utf8")) as unknown;
  if (!Array.isArray(raw)) { console.error(`考えの欄（#1835）: 問題集が配列でない（${problemsPath}）＝触らない`); process.exitCode = 1; return; }
  const problems = raw as Array<Record<string, unknown>>;
  const f = withProblemThoughts(problems, th.links.links);
  const wrote = !dry && (f.changed > 0 || f.cleared > 0);
  if (wrote) atomicWriteJson(problemsPath, f.problems, true);
  const line = thoughtsFillLine(th.links, f, problems.length, wrote);
  if (!dry) try { // 下見は数の置き場にも書かない（共有の exam-cache を下見で変えない）
    atomicWriteJson(join(examCacheRoot(), PROBLEM_THOUGHTS_SUMMARY), {
      at: new Date().toISOString(), problemsFile: resolve(problemsPath), problems: problems.length, rows: th.links.rows, thoughts: th.links.thoughts,
      linkedProblems: th.links.links.size, linked: f.linked, changed: f.changed, cleared: f.cleared, notInProblems: f.notInProblems, skipped: th.links.skipped, wrote, line,
    }, true);
  } catch (e) { console.warn(`考えの欄の数を書けない: ${e instanceof Error ? e.message : String(e)}`); }
  console.log(line);
}

if (require.main === module) main().catch((e) => { console.error(`考えの欄（#1835）: ${e instanceof Error ? e.message : String(e)}`); process.exitCode = 1; });
