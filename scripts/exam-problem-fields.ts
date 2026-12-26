// scripts/exam-problem-fields.ts — 問題集（problems.json）に、spec.json の問題の中身でない欄（試す決め・作戦の欄）と表の考えの欄（thoughts）を写し、欄ごとの届きを数える（LLM 0・表を1回軽く読む・会話は読まない）
//
// 2026-12-26 作業員W2（台帳 #1887・柱1・統括役 12/26 19時20分「問題集の欄 thoughts/decisions/strategy の数を spec.json と比べて流れの点検に出す」）:
//   #1835 の考えの欄だけの台本（scripts/exam-problem-thoughts.ts）をこの1本にまとめた＝50MB の問題集を毎晩1回だけ読み書きする。
//   作り直し（brain-exam-add.ts --rebuild）は DB を問題ごとに読むので毎晩は回さない。欄だけをこの台本で毎晩写す（晩の費用0の仕事 scripts/lib/exam-night-jobs.ts・係の作業ツリーの problems.json）。
//   部品と前提: spec の欄は scripts/lib/problem-field-reach.ts・考えの欄は scripts/lib/exam-problem-thoughts.ts（どちらも問題の中身の印に入らない欄だけ＝前の取り置き・書き手の札を作り直さない）。
//   分かれ道: 問題集が無い作業ツリーは何もしない（0）／spec.json が無い・形が違う時は触らない（1）／表が読めない晩は spec の欄だけ写して 1（晩の記録に「落ちた」）・考えの欄は前のまま。
//   書く物: problems.json（変わった時だけ・一時ファイル → rename）と problems.json の隣の problem-fields.json（欄ごとの数・問題の番号だけ・本文なし・流れの点検 problem_fields_reach が読む）。--dry はどちらも書かない
//   止める: EXAM_PROBLEM_FIELDS=off（写さない・数えるだけ＝流れの点検は赤のまま）・EXAM_PROBLEM_THOUGHTS=off（考えの欄だけ写さない）
// 実行: npx tsx --env-file=.env.local scripts/exam-problem-fields.ts [--problems=<道>] [--spec=<道>] [--dry]
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { atomicWriteJson } from "./lib/exam-shared-file";
import { problemThoughtsOn, readThoughtLinks, withProblemThoughts, type ThoughtLinks } from "./lib/exam-problem-thoughts";
import {
  fieldCountsOf, keepUnsafeAsIs, mirrorSpecFields, otherSpecFieldsOf, problemFieldsLine, problemFieldsOn,
  PROBLEM_FIELDS_FILE, PROBLEM_FIELDS_VERSION, type ProblemFieldsFile,
} from "./lib/problem-field-reach";

const args = process.argv.slice(2);
const arg = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const dry = args.includes("--dry");
const problemsPath = arg("problems") ?? join("scripts", "brain-exam", "problems.json");
const specPath = arg("spec") ?? join("scripts", "brain-exam", "spec.json");
type Row = Record<string, unknown>;

async function readLinks(): Promise<{ links: ThoughtLinks | null; why: string | null }> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return { links: null, why: "SUPABASE_SERVICE_ROLE_KEY が無い（--env-file=.env.local）" };
  const th = await readThoughtLinks(createClient(url, key, { auth: { persistSession: false } }));
  return { links: th.links, why: th.links ? null : th.why };
}

async function main() {
  if (!existsSync(problemsPath)) { console.log(`問題集の欄（#1887）: 問題集が無い（${problemsPath}）＝写す物なし`); return; }
  if (!existsSync(specPath)) { console.error(`問題集の欄（#1887）: spec.json が無い（${specPath}）＝触らない`); process.exitCode = 1; return; }
  const rawSpec = JSON.parse(readFileSync(specPath, "utf8")) as unknown;
  const raw = JSON.parse(readFileSync(problemsPath, "utf8")) as unknown;
  if (!Array.isArray(rawSpec) || !Array.isArray(raw)) { console.error(`問題集の欄（#1887）: spec.json か問題集が配列でない＝触らない`); process.exitCode = 1; return; }
  const spec = rawSpec as Row[], problems = raw as Row[];
  const thOff = !problemThoughtsOn();
  const th = thOff ? { links: null, why: "EXAM_PROBLEM_THOUGHTS=off" } : await readLinks();
  const linkMap = th.links?.links ?? null;
  const before = fieldCountsOf(problems, spec, { thoughts: linkMap });
  const mirrorOn = problemFieldsOn();
  let final: Row[] = problems, notInProblems: string[] = [];
  if (mirrorOn) {
    const m = mirrorSpecFields(problems, spec);
    final = m.problems;
    if (linkMap) {
      const t = withProblemThoughts(final, linkMap);
      final = keepUnsafeAsIs(m.problems, t.problems).problems;
      notInProblems = t.notInProblems;
    }
  } else if (linkMap) notInProblems = withProblemThoughts(problems, linkMap).notInProblems;
  const changed = final.some((p, i) => p !== problems[i]);
  const wrote = !dry && mirrorOn && changed;
  if (wrote) atomicWriteJson(problemsPath, final, true);
  const after = fieldCountsOf(final, spec, { thoughts: linkMap });
  const out: ProblemFieldsFile = {
    version: PROBLEM_FIELDS_VERSION, builtAt: new Date().toISOString(), problemsFile: resolve(problemsPath), mirrorOn, wrote, before, after,
    thoughts: { off: thOff, read: !!th.links, why: th.why, rows: th.links?.rows ?? null, notInProblems },
    other: otherSpecFieldsOf(final, spec),
  };
  if (!dry) try { atomicWriteJson(join(dirname(problemsPath), PROBLEM_FIELDS_FILE), out, true); } // 下見は数の表にも書かない
  catch (e) { console.warn(`問題集の欄の数を書けない: ${e instanceof Error ? e.message : String(e)}`); }
  console.log(problemFieldsLine(out, dry));
  if (out.other.length) console.log(`  写さない欄（中身の印に入る・知らせるだけ）: ${out.other.map((o) => `${o.field} ${o.missing}${o.differ ? `＋違う ${o.differ}` : ""}`).join("・")}`);
  if (notInProblems.length) console.log(`  問題集に無い考えの結び ${notInProblems.length}問（${notInProblems.slice(0, 8).join(",")}）＝作り直し待ちか門で外れた問題`);
  if (!thOff && !th.links) { console.error(`問題集の欄（#1887）: 考えの表が読めない（${th.why}）＝考えの欄は前のまま`); process.exitCode = 1; }
}

if (require.main === module) main().catch((e) => { console.error(`問題集の欄（#1887）: ${e instanceof Error ? e.message : String(e)}`); process.exitCode = 1; });
