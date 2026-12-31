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
//   退役の見張り（2026-12-24 W2 #1623・試験の考え方の正本 原則3・晩の費用0の仕事）: … --retired-watch [--write-ledger]
//     退役した決めを持つ問題（問題の文の id・試す決めの欄・結んだつなぎ）を <exam-cache>/problem-decisions-retired.json に（朝の1行 morning・流れの点検の数の元）。
//     --write-ledger: 決めごとに台帳 work_items「試験の正解の見直し待ち: 退役した決め <頭8字>（→ <新しい行>）」を作る・次の一手を今の問題に・見直し済みは閉じる
//     （書くのは JST 22〜9時だけ＝統括役の決め・auto-forecast.writeHourOk と同じ）。problems.json（50MB）は読まない・spec.json と設計知見と目録のつなぎだけ
//     --dated-quotes（2026-12-29 W2 #2060）: 5つ目の持ち方「日付と言葉」（問題の文が退役した決めを日付＋題の『』「」の言葉で引く）の組も見直し待ちに入れる。
//       無い時は数えるだけ（記録の datedCandidates・counts.dated・朝の1行の「日付と言葉の候補」）＝晩の数えを統括役に見せてから入れる
//     決めを引く形の数え（2026-12-31 W2 #2061）: 毎晩、問題の文が決めを引く形（id・日付＋言葉・日付＋段・日付だけ・言葉だけ）ごとの問題の数と、
//       どの持ち方にも当たらない問題を記録の citeForms・citeLine に（数えるだけ・見直し待ちと台帳は変えない・流れの点検 gold_cite_forms_held の元）
import { createClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { countPlan, namedProblemsOf, planProblem, toField, NEAR_MIN_SIM, alignByField, retiredReviews, retiredAutoLinks, retiredMorningLine, planRetiredLedger, RETIRED_LEDGER_PREFIX, retiredCitations, retiredDatedQuotes, reviewedPairsOf, reviewedRetiredCount, citeFormCounts, citeFormsLine, type DecisionGold, type PlanRow, type ProblemDecision } from "./lib/exam-problem-decisions";
import { writeHourOk } from "./lib/auto-forecast";
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveReplyScene } from "../app/lib/reply-scene";
import { maskForEmbedding } from "../app/lib/pii-mask";
import { loadKbSets, loadRetiredRows, retiredTextsOf, type RetiredRow } from "./lib/exam-problem-decisions-server";

const args = process.argv.slice(2);
const arg = (k: string, d = "") => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => args.includes(`--${k}`);
const SPEC_FILE = "scripts/brain-exam/spec.json";
const PROBLEMS_FILE = "scripts/brain-exam/problems.json";
export const PLAN_FILE = () => join(examCacheRoot(), "problem-decisions-plan.json");
export const RETIRED_FILE = () => join(examCacheRoot(), "problem-decisions-retired.json");

/** 試験の目録のつなぎ（4列だけ・頁で読む）。表が読めない時は手元の置き場。問題 id → [{ 決めの頭8字・kind・近さ }] */
async function readLinks(sb: SupabaseClient): Promise<{ map: Map<string, Array<{ kb: string; kind: string; score: number }>>; from: "表" | "手元" | "無し"; rows: number }> {
  const { LINK_TABLE, LINKS_FILE } = await import("./lib/exam-rag-store");
  const links: Record<string, Array<{ kbId: string; kind: string; score: number }>> = {};
  let error: { message: string } | null = null;
  for (let from = 0; from < 50000; from += 1000) { // 1回の読みは 1,000 行まで（PostgREST）＝頁で読む
    const r = await sb.from(LINK_TABLE).select("problem_id, kb_id, kind, score").order("problem_id").order("kb_id").range(from, from + 999);
    if (r.error) { error = r.error; break; }
    for (const x of (r.data ?? []) as Array<{ problem_id: string; kb_id: string; kind: string; score: number }>) (links[x.problem_id] ??= []).push({ kbId: x.kb_id, kind: x.kind, score: x.score });
    if ((r.data ?? []).length < 1000) break;
  }
  let from: "表" | "手元" | "無し" = "表";
  if (error) {
    console.log(`  試験の目録のつなぎの表が読めない（${error.message}）→ 手元の置き場`);
    if (existsSync(LINKS_FILE)) { Object.assign(links, JSON.parse(readFileSync(LINKS_FILE, "utf8")) as typeof links); from = "手元"; } else from = "無し";
  }
  const map = new Map(Object.entries(links).map(([pid, ls]) => [pid, ls.map((l) => ({ kb: String(l.kbId).slice(0, 8).toLowerCase(), kind: String(l.kind), score: Number(l.score) || 0 }))]));
  return { map, from, rows: [...map.values()].reduce((a, l) => a + l.length, 0) };
}

async function main() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY が無い（設計知見の退役の行・試験の目録のつなぎは公開キーでは読めない）");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key, { auth: { persistSession: false } });
  const spec = JSON.parse(readFileSync(SPEC_FILE, "utf8")) as Array<DecisionGold & { id: string } & Record<string, unknown>>;
  if (flag("retired-watch")) return retiredWatch(sb, spec);
  const pj = existsSync(PROBLEMS_FILE) ? (JSON.parse(readFileSync(PROBLEMS_FILE, "utf8")) as Array<{ id: string; customer?: string }>) : [];
  const inProblems = new Set(pj.map((p) => p.id));
  // 問題の場面＝お客様の通の場面（audit-decision-exam-align と同じ resolveReplyScene・手元で決める＝費用0）
  const sceneOf = new Map(pj.map((p) => [p.id, p.customer ? resolveReplyScene({ customerText: String(p.customer) }).scene : null] as [string, string | null]));
  const kb = await loadKbSets(sb);
  console.log(`設計知見: 現行の決め ${kb.decisions.length}・決めでない現行の行 ${kb.otherCurrent.size}・退役 ${kb.retired.size}`);
  let near: Map<string, Array<{ kb: string; sim: number }>> | undefined;
  if (!flag("no-near")) {
    // つなぎは4列だけ読む（exam-rag-store.loadLinks は設計知見の本文を結んで読む＝重い）。表が読めない時は手元の置き場
    const links = await readLinks(sb);
    near = new Map([...links.map].map(([pid, ls]) => [pid, ls.filter((l) => l.kind === "auto" || l.kind === "fixed").map((l) => ({ kb: l.kb, sim: l.kind === "fixed" ? 1 : l.score }))]));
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

/** 退役の見張り（#1623）: 退役した決めを持つ問題を数えて JSON と朝の1行に・--write-ledger で台帳の見直し待ち（夜だけ書く） */
async function retiredWatch(sb: SupabaseClient, spec: Array<DecisionGold & { id: string } & Record<string, unknown>>): Promise<void> {
  const kb = await loadKbSets(sb);
  const links = await readLinks(sb);
  const named = namedProblemsOf(kb.decisions);
  // 近さは使わない（退役の判定は確かな持ち方だけ: 問題の文の id・本文の問題番号・欄・結んだつなぎ）
  const rows = spec.map((p) => planProblem(p, { decisions: kb.decisions, retired: kb.retired, otherCurrent: kb.otherCurrent }, kb.byId8, named));
  const field = alignByField(spec, kb.current, kb.retired);
  // 2026-12-24 W2（統括役 12/24 q777）: 4つ目の持ち方＝退役した決めの本文が問題番号か会話（＋日付）を名指し。見直した組（問題の欄 retiredReviewed）は外す
  let retiredRows: RetiredRow[] = [];
  try { retiredRows = await loadRetiredRows(sb); } catch (e) { console.log(`  退役した行の本文を読めない（${e instanceof Error ? e.message : String(e)}）→ 決めの名指し・日付と言葉は数えない`); }
  const texts = retiredTextsOf(retiredRows);
  const cite = retiredCitations(texts, spec, kb.current);
  const reviewed = reviewedPairsOf(spec as Array<{ id: string; retiredReviewed?: unknown }>);
  // 2026-12-29 W2（#2060）: 5つ目の持ち方「日付と言葉」は毎晩数える・見直し待ちに入れるのは --dated-quotes の時だけ（統括役が晩の数えを見てから）
  const datedOn = flag("dated-quotes");
  const dated = retiredDatedQuotes(retiredRows, spec, kb.current).filter((x) => kb.retired.has(x.kb) && !reviewed.get(x.problem)?.has(x.kb));
  const reviews = retiredReviews(rows, field, links.map, kb.retired, kb.current, { cited: cite.pairs, dated: datedOn ? dated : [], reviewed });
  const autoLinks = retiredAutoLinks(links.map, kb.retired, kb.current);
  const holding = new Set(reviews.flatMap((r) => r.problems.map((x) => x.id))).size;
  const reviewedN = reviewedRetiredCount(reviewed, kb.retired, kb.current);
  const counts = { problems: spec.length, holding, retiredKb: reviews.length, retiredRead: kb.retired.size, retiredTexts: texts.size, cited: cite.pairs.length, citedConvOnly: cite.convOnly.length, citedConvOnlyProblems: cite.convOnly.reduce((a, x) => a + x.problems, 0), dated: dated.length, datedOn, reviewed: reviewedN, autoLinks, links: links.rows, linksFrom: links.from };
  const morning = retiredMorningLine(reviews, { problems: spec.length, retiredRead: kb.retired.size, autoLinks, reviewed: reviewedN, datedHeld: datedOn ? 0 : dated.length });
  // 2026-12-31 W2（#2061）: 決めを引く形の数え（数えるだけ）。id は設計知見の頭8字だけ（現行の決め・決めでない現行・退役＝会話の頭8字は id にしない）。
  //   問題の文を読まない持ち方（結んだつなぎ fixed・決めが名指し＝現行の決めの本文の問題番号と退役した行の名指し）が持つ問題は当たる側に数える
  const isKb = (k: string) => kb.current.has(k) || kb.otherCurrent.has(k) || kb.retired.has(k);
  const otherHeld = new Set<string>([...[...links.map].filter(([, ls]) => ls.some((l) => l.kind === "fixed")).map(([pid]) => pid), ...named.keys(), ...cite.pairs.map((x) => x.problem)]);
  const citeForms = citeFormCounts(spec, { isKb, otherHeld });
  const citeLine = citeFormsLine(citeForms);
  writeFileSync(RETIRED_FILE(), JSON.stringify({ at: new Date().toISOString(), counts, morning, reviews, datedCandidates: dated, citeForms, citeLine }, null, 1));
  console.log(morning);
  console.log(citeLine);
  if (dated.length) console.log(`日付と言葉の候補 ${dated.length}組: ${dated.slice(0, 40).map((x) => `${x.kb}:${x.problem}`).join("・")}${dated.length > 40 ? " ほか" : ""}${datedOn ? "（見直し待ちに入れた）" : "（数えるだけ・--dated-quotes で見直し待ちに入れる）"}`);
  console.log(`記録: ${RETIRED_FILE()}（つなぎ ${links.rows}本・${links.from}）`);
  const { data: open, error } = await sb.from("work_items").select("id, title, stage, next_step").like("title", `${RETIRED_LEDGER_PREFIX}%`).limit(500);
  if (error) { console.log(`台帳を読めない（${error.message}）→ 台帳は触らない`); return; }
  const plan = planRetiredLedger(reviews, (open ?? []) as Array<{ id: number; title: string; stage: string; next_step: string | null }>);
  console.log(`台帳の計画: 作る ${plan.create.length}（${plan.create.map((c) => c.kb).join("・") || "-"}）・次の一手を更新 ${plan.update.length}・見直し済みで閉じる ${plan.close.length}`);
  if (!flag("write-ledger")) { console.log("（--write-ledger で台帳に書く。今は書かない）"); return; }
  const now = Date.now();
  if (!writeHourOk(now)) { console.log("台帳は JST 22〜9時だけ書く（統括役の決め・auto-forecast.writeHourOk）＝今は書かない"); return; }
  const iso = new Date(now).toISOString();
  let wrote = 0;
  for (const c of plan.create) {
    const { error: e } = await sb.from("work_items").insert({
      title: c.title, area: "試験", origin: "found_gap", requested_at: iso, stage: "todo", priority: 1, owner: "統括役",
      requested_quote: "#1623 退役の見張り（試験の考え方の正本 ③ 正解は今の決めと合う・KB e6d3fb79・fb274b38）",
      done_definition: `退役した決め ${c.kb} を持つ問題が 0（scripts/exam-problem-decisions.ts --retired-watch の晩の数え・流れの点検の「試験の考え方 ③」）`,
      next_step: c.next.slice(0, 2000), kb_ids: c.kbIds,
    });
    if (e) console.log(`  作れない ${c.kb}: ${e.message}`); else wrote++;
  }
  for (const u of plan.update) { const { error: e } = await sb.from("work_items").update({ next_step: u.next.slice(0, 2000), updated_at: iso }).eq("id", u.id); if (e) console.log(`  更新できない #${u.id}: ${e.message}`); else wrote++; }
  for (const c of plan.close) { const { error: e } = await sb.from("work_items").update({ stage: "done", done_at: iso, updated_at: iso, next_step: `見直し済み（${iso.slice(0, 16)}Z の退役の見張りで、退役した決め ${c.kb} を持つ問題が 0）` }).eq("id", c.id); if (e) console.log(`  閉じられない #${c.id}: ${e.message}`); else wrote++; }
  console.log(`台帳に書いた: ${wrote}行`);
}

if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
