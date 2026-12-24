// scripts/exam-problem-decisions.ts — 今ある試験の問題に「試す決め」の欄（spec.json の decisions）を費用0で付ける（LLM なし・DB は読むだけ・本番に書かない）
//
// 2026-12-24 W2（台帳 #1622・統括役の頼み・竹内さん 12/24 KB 4d192a1b「試験の土台とかもちゃんと整備して」）:
//   付け方は費用0の物から（部品と決まりは scripts/lib/exam-problem-decisions.ts）:
//     ① 欄＝もう付いている行（そのまま残す）
//     ② id＝問題の中に書いてある決めの頭8字（欄 kb・札「決め:」・正解の訳・書き手の注・要点・言ってはいけない・kbCheck）
//     ③ 本文の問題番号＝決めの本文が問題を名指しした（decision-exam-align.movesOfDecision）
//     ④ 近さ＝試験の目録のつなぎ（exam_problem_kb_links・exam-rag --index が作る・確かな行が無い問題だけ・--min-sim 以上）
//   どれも、決めの本文の一手（返信・2段・AIX の種類）が問題の正解（accept／mustNot）に当たった物だけを欄にする。決めは決まったが一手が当たらない物は
//   「迷う」に残す（推測で埋めない・安い時間に DeepSeek か人で決める）。正解と食い違う物・退役した決めを持つ問題は数えて出す（見直し待ち）。
//   書く物: --apply の時だけ spec.json の decisions（problems.json は書かない＝問題の中身の hash を変えない）。計画は <exam-cache>/problem-decisions-plan.json。
//
// 使い方（npx tsx --env-file=.env.local の後ろ）:
//   下見: scripts/exam-problem-decisions.ts [--min-sim=0.5] [--max-near=2] [--no-near] [--verbose]
//   書く: … --apply
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { countPlan, namedProblemsOf, planProblem, toField, NEAR_MIN_SIM, type DecisionGold, type PlanRow, type ProblemDecision } from "./lib/exam-problem-decisions";
import { resolveReplyScene } from "../app/lib/reply-scene";
import { maskForEmbedding } from "../app/lib/pii-mask";
import { loadKbSets } from "./lib/exam-problem-decisions-server";

const args = process.argv.slice(2);
const arg = (k: string, d = "") => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => args.includes(`--${k}`);
const SPEC_FILE = "scripts/brain-exam/spec.json";
const PROBLEMS_FILE = "scripts/brain-exam/problems.json";
export const PLAN_FILE = () => join(examCacheRoot(), "problem-decisions-plan.json");

async function main() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY が無い（設計知見の退役の行・試験の目録のつなぎは公開キーでは読めない）");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key, { auth: { persistSession: false } });
  const spec = JSON.parse(readFileSync(SPEC_FILE, "utf8")) as Array<DecisionGold & { id: string } & Record<string, unknown>>;
  const pj = existsSync(PROBLEMS_FILE) ? (JSON.parse(readFileSync(PROBLEMS_FILE, "utf8")) as Array<{ id: string; customer?: string }>) : [];
  const inProblems = new Set(pj.map((p) => p.id));
  // 問題の場面＝お客様の通の場面（audit-decision-exam-align と同じ resolveReplyScene・手元で決める＝費用0）
  const sceneOf = new Map(pj.map((p) => [p.id, p.customer ? resolveReplyScene({ customerText: String(p.customer) }).scene : null] as [string, string | null]));
  const kb = await loadKbSets(sb);
  console.log(`設計知見: 現行の決め ${kb.decisions.length}・決めでない現行の行 ${kb.otherCurrent.size}・退役 ${kb.retired.size}`);
  let near: Map<string, Array<{ kb: string; sim: number }>> | undefined;
  if (!flag("no-near")) {
    // つなぎは4列だけ読む（exam-rag-store.loadLinks は設計知見の本文を結んで読む＝重い）。表が読めない時は手元の置き場
    const { LINK_TABLE, LINKS_FILE } = await import("./lib/exam-rag-store");
    const links: Record<string, Array<{ kbId: string; kind: string; score: number }>> = {};
    let error: { message: string } | null = null;
    for (let from = 0; from < 50000; from += 1000) { // 1回の読みは 1,000 行まで（PostgREST）＝頁で読む
      const r = await sb.from(LINK_TABLE).select("problem_id, kb_id, kind, score").order("problem_id").order("kb_id").range(from, from + 999);
      if (r.error) { error = r.error; break; }
      for (const x of (r.data ?? []) as Array<{ problem_id: string; kb_id: string; kind: string; score: number }>) (links[x.problem_id] ??= []).push({ kbId: x.kb_id, kind: x.kind, score: x.score });
      if ((r.data ?? []).length < 1000) break;
    }
    if (error) {
      console.log(`  試験の目録のつなぎの表が読めない（${error.message}）→ 手元の置き場`);
      if (existsSync(LINKS_FILE)) Object.assign(links, JSON.parse(readFileSync(LINKS_FILE, "utf8")) as typeof links);
    }
    near = new Map(Object.entries(links).map(([pid, ls]) => [pid, ls.filter((l) => l.kind === "auto" || l.kind === "fixed").map((l) => ({ kb: String(l.kbId).slice(0, 8).toLowerCase(), sim: l.kind === "fixed" ? 1 : Number(l.score) || 0 }))]));
    const all = [...near.values()].flat();
    const q = (p: number) => { const s = all.map((x) => x.sim).sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(3) : "-"; };
    console.log(`試験の目録のつなぎ: 問題 ${near.size}・つなぎ ${all.length}（近さ 中央 ${q(0.5)}・上位1割 ${q(0.9)}）`);
  }
  const named = namedProblemsOf(kb.decisions);
  const minSim = Number(arg("min-sim", String(NEAR_MIN_SIM))) || NEAR_MIN_SIM, maxNear = Number(arg("max-near", "2")) || 2;
  const rows: PlanRow[] = spec.map((p) => planProblem(p, { decisions: kb.decisions, retired: kb.retired, otherCurrent: kb.otherCurrent, near, minSim, maxNear, sceneOf }, kb.byId8, named));
  const c = countPlan(rows), cIn = countPlan(rows.filter((r) => inProblems.has(r.id)));
  const line = (x: typeof c) => `問題 ${x.problems}・欄を付けられる ${x.withEntries}（欄 ${x.byVia.欄}・id ${x.byVia.id}・本文の問題番号 ${x.byVia.本文の問題番号}・近さ ${x.byVia.近さ}）・迷う ${x.ambiguousProblems}問（${x.ambiguous}本）・食い違い ${x.conflictProblems}問（${x.conflicts}本）・退役した決めを持つ ${x.retiredProblems}問（${x.retired}本）・決めでない設計知見の id ${x.notDecision}本・何も無い ${x.none}`;
  console.log(`\n■ spec の全部: ${line(c)}`);
  console.log(`■ 回す問題（problems.json）: ${line(cIn)}`);
  const ids = (f: (r: PlanRow) => boolean) => rows.filter(f).map((r) => r.id);
  const show = (label: string, l: string[]) => console.log(`  ${label} ${l.length}: ${l.slice(0, 40).join(",")}${l.length > 40 ? " ほか" : ""}`);
  console.log(`  うち文の決め（書き方の決めを問題が名指し・一手は問題の正解の先頭）: ${rows.filter((r) => r.entries.some((e) => e.text)).length}問`);
  show("迷う（決めはあるが一手が正解に当たらない・近いだけ）", ids((r) => !r.entries.length && r.ambiguous.length > 0));
  show("食い違い（決めの一手が正解と逆）", ids((r) => r.conflicts.length > 0));
  show("退役した決めを持つ（見直し待ち）", ids((r) => r.retired.length > 0));
  if (flag("verbose")) for (const r of rows.filter((x) => x.entries.length || x.conflicts.length || x.retired.length || x.ambiguous.length)) {
    console.log(`  ${r.id}: ${r.entries.map((e) => `${e.kb} ${e.move} ${e.polarity}（${e.via}${e.sim !== undefined ? ` ${e.sim}` : ""}）`).join("・") || "-"}${r.conflicts.length ? `｜食い違い ${r.conflicts.map((e) => `${e.kb} ${e.move} ${e.polarity}`).join("・")}` : ""}${r.retired.length ? `｜退役 ${r.retired.map((x) => `${x.kb}→${x.by ?? "?"}`).join("・")}` : ""}${r.ambiguous.length ? `｜迷う ${r.ambiguous.map((x) => `${x.kb}（${x.via}）`).join("・")}` : ""}`);
  }
  writeFileSync(PLAN_FILE(), JSON.stringify({ at: new Date().toISOString(), minSim, maxNear, near: !!near, count: c, countInProblems: cIn, rows }, null, 1));
  console.log(`\n計画: ${PLAN_FILE()}`);
  if (!flag("apply")) { console.log("（--apply で spec.json の decisions に書く。今は書かない）"); return; }
  let changed = 0;
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const p of spec) {
    const r = byId.get(p.id);
    if (!r || !r.entries.length) continue;
    // 決めの言葉は設計知見の本文から＝会話の名前が残る行がある → 伏せてから書く（exam-rag-store.kbTextMask と同じ伏せ方）
    const next: ProblemDecision[] = toField(r.entries).map((e) => ({ ...e, quote: maskForEmbedding(e.quote) }));
    if (JSON.stringify(p.decisions ?? []) === JSON.stringify(next)) continue;
    (p as { decisions?: ProblemDecision[] }).decisions = next;
    changed++;
  }
  if (!changed) { console.log("書く物なし（欄は今のまま）"); return; }
  writeFileSync(SPEC_FILE, JSON.stringify(spec, null, 1));
  console.log(`書いた: spec.json の decisions ${changed}問（problems.json は書かない＝問題の中身の hash は変えない）`);
}

if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
