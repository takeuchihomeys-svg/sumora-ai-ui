// scripts/audit-decision-exam-align.ts — 竹内さんの決め × 試験の正解 × ブレインへの届き（作業員D・2026-12-01・統括役の頼み・読むだけ・LLM なし・晩の仕事）
//   数え方は scripts/lib/decision-exam-align.ts（純関数）。読む物: 設計知見（現行の P0・P1・札「竹内さんの決定」）・scripts/brain-exam/spec.json（正解）・
//   problems.json（場面の sub・あれば）・ブレインの記録 brain_decision_logs.digest.pr.pulled.kb（届き・夜だけ）。
//   書く物: <exam-cache>/decision-exam-align.json（gaps は gap-intake が読む）。DB には書かない。
//   昼（JST 9〜22時）は届きを数えない（設計知見の決めの行だけ読む＝絞った1回）。--no-reach でも数えない。
//   実行: npx tsx --env-file=.env.local scripts/audit-decision-exam-align.ts [--days=7] [--no-reach] [--write]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { alignConflicts, reachOf, reachByMarks, switchesOfDecision, alignGaps, reachClassOf, DECISION_DELIVERY, type KbDecision, type ExamProblem } from "./lib/decision-exam-align";
import { resolveReplyScene } from "../app/lib/reply-scene";
import { SWITCH_TARGET_MARK } from "./lib/exam-snapshot-need";
import { isDaytimeJst } from "./lib/relation-weight";
// 2026-12-24 W2（台帳 #1622）: 問題の spec の試す決めの欄（decisions）でも数える（本文に問題の番号が無い決めもつながる・欄の決めの退役＝見直し待ち）
import { alignByField, type DecisionGold } from "./lib/exam-problem-decisions";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const rd = <T>(f: string): T | null => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return null; } };
const listOf = <T>(j: unknown): T[] => (Array.isArray(j) ? j : ((j as { problems?: T[] })?.problems ?? Object.values((j ?? {}) as Record<string, T>))) as T[];

(async () => {
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const kb: Array<Record<string, unknown>> = [];
  for (let from = 0; from < 10000; from += 1000) { const { data, error } = await sb.from("system_design_thinking").select("id, title, insight, priority, tags").eq("is_current", true).or("priority.lte.1,tags.cs.{竹内さんの決定}").order("id").range(from, from + 999); if (error) throw new Error(error.message); kb.push(...((data ?? []) as Array<Record<string, unknown>>)); if ((data ?? []).length < 1000) break; }
  const ds = kb.map((r) => ({ id: String(r.id), title: String(r.title ?? ""), insight: String(r.insight ?? ""), priority: (r.priority as number | null) ?? null, tags: (r.tags as string[] | null) ?? [] })) as KbDecision[];
  const spec = listOf<ExamProblem>(rd(join(process.cwd(), "scripts", "brain-exam", "spec.json")));
  const pj = listOf<ExamProblem & { customer?: string }>(rd(join(process.cwd(), "scripts", "brain-exam", "problems.json")));
  const subOf = new Map(pj.map((p) => [p.id, p.sub]));
  // 2026-12-01 作業員D（当て方を広げる）: 問題の場面＝お客様の通の場面（resolveReplyScene・設計知見の場面と同じ9つ）
  const sceneOf = new Map(pj.map((p) => [p.id, p.customer ? resolveReplyScene({ customerText: String(p.customer) }).scene : null]));
  const probs = spec.map((p) => ({ ...p, sub: p.sub ?? subOf.get(p.id) ?? undefined, scene: sceneOf.get(p.id) ?? null }));
  const { rows, linked } = alignConflicts(ds, probs);
  // 2026-12-24 W2（#1622）: 欄でつなぐ（決めの本文に問題の番号が無くても・12/23 までの「つなげた決め3本」は本文の番号の当たりだけ）。退役は上書き先の頭8字（2列だけ読む）
  const retired = new Map<string, string | null>();
  for (let from = 0; from < 20000; from += 1000) { const { data, error } = await sb.from("system_design_thinking").select("id, superseded_by").eq("is_current", false).order("id").range(from, from + 999); if (error) throw new Error(error.message); for (const r of (data ?? []) as Array<{ id: string; superseded_by: string | null }>) retired.set(String(r.id).slice(0, 8), r.superseded_by ? String(r.superseded_by).slice(0, 8) : null); if ((data ?? []).length < 1000) break; }
  const fa = alignByField(probs as unknown as Array<DecisionGold & { id: string }>, new Set(ds.map((d) => d.id.slice(0, 8))), retired);
  const byNumber = linked.size;
  for (const [k, l] of fa.linked) { const cur = linked.get(k) ?? []; for (const m of l) if (!cur.some((x) => x.problem === m.problem && x.move === m.move && x.polarity === m.polarity)) cur.push(m); linked.set(k, cur); }
  const probOf = new Map(probs.map((p) => [p.id, p]));
  for (const c of fa.conflicts) { const d = ds.find((x) => x.id.startsWith(c.kb)); const p = probOf.get(c.problem); rows.push({ kb: c.kb, title: (d?.title ?? "").slice(0, 60), priority: d?.priority ?? null, problem: c.problem, scene: p?.scene ?? p?.sub ?? p?.type ?? "-", move: c.move, polarity: c.polarity, kind: c.kind, quote: c.quote, strength: "欄" }); }
  console.log(`欄: 試す決めの欄を持つ問題 ${fa.withField}/${fa.problems}・欄でつないだ決め ${fa.linked.size}（本文の番号の当たり ${byNumber} と合わせて ${linked.size}）・欄の食い違い ${fa.conflicts.length}・欄の決めが退役 ${fa.retired.length}問（見直し待ち）・設計知見に無い ${fa.unknown.length}`);
  for (const r of fa.retired.slice(0, 20)) console.log(`  見直し待ち ${r.problem}: 決め ${r.kb} が退役（上書き ${r.by ?? "不明"}）`);
  let reach: Map<string, number> | null = null;
  if (!flag("no-reach") && !isDaytimeJst(Date.now())) {
    const since = new Date(Date.now() - (Number(arg("days", "7")) || 7) * 86_400_000).toISOString();
    const lists: string[][] = [], mtks: Array<string | null> = [];
    for (let from = 0; from < 30000; from += 1000) {
      const { data, error: e } = await sb.from("brain_decision_logs").select("digest").gte("created_at", since).order("id").range(from, from + 999);
      if (e) throw new Error(e.message);
      for (const r of (data ?? []) as Array<{ digest: { pr?: { pulled?: { kb?: string[] } }; mtk?: string } | null }>) { lists.push(r.digest?.pr?.pulled?.kb ?? []); mtks.push(r.digest?.mtk ?? null); }
      if ((data ?? []).length < 1000) break;
    }
    // 届きの元は2つ: 優先順位の段で引いた設計知見（pr.pulled.kb）と、決めの本文に出るスイッチの材料の印（digest.mtk）
    const known = new Set(Object.keys(SWITCH_TARGET_MARK));
    const marksOf = new Map([...linked.keys()].map((k) => { const d = ds.find((x) => x.id.startsWith(k))!; return [k, switchesOfDecision(d, known).map((sw) => SWITCH_TARGET_MARK[sw])] as [string, string[]]; }));
    const byPull = reachOf(lists, [...linked.keys()]), byMark = reachByMarks(mtks, marksOf);
    reach = new Map([...linked.keys()].map((k) => [k, (byPull.get(k) ?? 0) + (byMark.get(k) ?? 0)]));
    for (const k of linked.keys()) console.log(`  届き ${k}: 引き ${byPull.get(k) ?? 0}・材料の印 ${byMark.get(k) ?? 0}（${(marksOf.get(k) ?? []).join(",") || "印なし"}）`);
    console.log(`ブレインの記録 ${lists.length}（引いた設計知見のある記録 ${lists.filter((l) => l.length).length}）`);
  }
  // 2026-12-01 夜（統括役の決め）: 届きの穴の対象を P0（返信の判断）・状況の表の行・返信の判断の P1 に絞る。判定は本番の部品（brain-priority-server）の関数、
  //   状況の表は app/lib/kb-situations.json（#902・無ければ空）を読む
  const sitIds = new Set<string>(((rd<{ items?: Array<{ id: string }> }>(join(process.cwd(), "app", "lib", "kb-situations.json"))?.items) ?? []).map((x) => x.id));
  const bps = await import("../app/lib/brain-priority-server");
  const classOf = new Map([...linked.keys()].map((k) => { const d = ds.find((x) => x.id.startsWith(k))!; return [k, reachClassOf(d, { sitIds, isReplyP0: bps.isReplyP0 as never, isReplyP1: bps.isReplyP1Decision as never })] as [string, ReturnType<typeof reachClassOf>]; }));
  for (const [k, c] of classOf) console.log(`  届きの対象 ${k}: ${c ?? "対象の外（仕組み・試験の行）"}${DECISION_DELIVERY[k] ? `・別の道（${DECISION_DELIVERY[k].via}）` : ""}`);
  const gaps = alignGaps(rows, linked, reach, day, (k) => !!classOf.get(k));
  console.log(`竹内さんの決め ${ds.length}・試験の問題 ${probs.length}・問題と一手が当たった決め ${linked.size}（当たり ${[...linked.values()].reduce((a, m) => a + m.length, 0)}）`);
  if (flag("verbose")) for (const [k, mv] of linked) console.log(`  当たり ${k}: ${mv.map((m) => `${m.problem} ${m.move} ${m.polarity === "allow" ? "許す" : "禁じる"}`).join("・")}`);
  const strong = rows.filter((r) => r.strength !== "場面"), weak = rows.filter((r) => r.strength === "場面");
  console.log(`食い違い（問題の番号で当たった・穴にする） ${strong.length}／場面で当たった（要確認・穴にしない） ${weak.length}:`);
  for (const r of [...strong, ...weak.slice(0, 20)]) console.log(`- ${r.strength === "場面" ? "〔場面〕" : ""}決め ${r.kb}（P${r.priority ?? "-"}）× 場面 ${r.scene} × 問題 ${r.problem}: ${r.move} を決めは${r.polarity === "allow" ? "許す" : "禁じる"}・${r.kind}｜「${r.quote}」｜${r.title}`);
  if (reach) { const not = [...reach].filter(([, n]) => n === 0).map(([k]) => k); console.log(`届き: 問題と当たった決め ${reach.size} のうち ブレインが引いた記録が0の決め ${not.length}${not.length ? `（${not.slice(0, 12).join("・")}${not.length > 12 ? " ほか" : ""}）` : ""}`); }
  else console.log("届き: 数えていない（昼か --no-reach）");
  console.log(`穴 ${gaps.length}（食い違い＝counting・届いていない＝material）`);
  if (flag("write")) {
    const f = join(examCacheRoot(), "decision-exam-align.json");
    writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), day, decisions: ds.length, problems: probs.length, linked: Object.fromEntries(linked), rows, reach: reach ? Object.fromEntries(reach) : null, gaps, field: { withField: fa.withField, problems: fa.problems, linked: fa.linked.size, conflicts: fa.conflicts.length, retired: fa.retired, unknown: fa.unknown }, morning: `- 竹内さんの決めと試験の正解（決め ${ds.length}・問題と当たった決め ${linked.size}・試す決めの欄 ${fa.withField}/${fa.problems}問${fa.retired.length ? `・欄の決めが退役 ${fa.retired.length}問＝見直し待ち` : ""}）: 食い違い ${strong.length}${strong.length ? `（${strong.slice(0, 3).map((r) => `${r.kb}×${r.problem}`).join("・")}）` : ""}・場面で当たった要確認 ${weak.length}・ブレインに届いていない決め ${reach ? [...reach.values()].filter((n) => n === 0).length : "（数えていない）"}` }, null, 1));
    console.log(`書いた: ${f}`);
  }
  if (!existsSync(join(process.cwd(), "scripts", "brain-exam", "problems.json"))) console.log("（problems.json が無い＝場面は spec の type）");
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
