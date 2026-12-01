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
import { alignConflicts, reachOf, alignGaps, type KbDecision, type ExamProblem } from "./lib/decision-exam-align";
import { isDaytimeJst } from "./lib/relation-weight";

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
  const subOf = new Map(listOf<ExamProblem>(rd(join(process.cwd(), "scripts", "brain-exam", "problems.json"))).map((p) => [p.id, p.sub]));
  const probs = spec.map((p) => ({ ...p, sub: p.sub ?? subOf.get(p.id) ?? undefined }));
  const { rows, linked } = alignConflicts(ds, probs);
  let reach: Map<string, number> | null = null;
  if (!flag("no-reach") && !isDaytimeJst(Date.now())) {
    const since = new Date(Date.now() - (Number(arg("days", "7")) || 7) * 86_400_000).toISOString();
    const lists: string[][] = [];
    for (let from = 0; from < 30000; from += 1000) {
      const { data, error: e } = await sb.from("brain_decision_logs").select("digest").gte("created_at", since).order("id").range(from, from + 999);
      if (e) throw new Error(e.message);
      for (const r of (data ?? []) as Array<{ digest: { pr?: { pulled?: { kb?: string[] } } } | null }>) lists.push(r.digest?.pr?.pulled?.kb ?? []);
      if ((data ?? []).length < 1000) break;
    }
    reach = reachOf(lists, [...linked.keys()]);
    console.log(`ブレインの記録 ${lists.length}（引いた設計知見のある記録 ${lists.filter((l) => l.length).length}）`);
  }
  const gaps = alignGaps(rows, linked, reach, day);
  console.log(`竹内さんの決め ${ds.length}・試験の問題 ${probs.length}・問題と一手が当たった決め ${linked.size}（当たり ${[...linked.values()].reduce((a, m) => a + m.length, 0)}）`);
  if (flag("verbose")) for (const [k, mv] of linked) console.log(`  当たり ${k}: ${mv.map((m) => `${m.problem} ${m.move} ${m.polarity === "allow" ? "許す" : "禁じる"}`).join("・")}`);
  console.log(`食い違い ${rows.length}:`);
  for (const r of rows) console.log(`- 決め ${r.kb}（P${r.priority ?? "-"}）× 場面 ${r.scene} × 問題 ${r.problem}: ${r.move} を決めは${r.polarity === "allow" ? "許す" : "禁じる"}・${r.kind}｜「${r.quote}」｜${r.title}`);
  if (reach) { const not = [...reach].filter(([, n]) => n === 0).map(([k]) => k); console.log(`届き: 問題と当たった決め ${reach.size} のうち ブレインが引いた記録が0の決め ${not.length}${not.length ? `（${not.slice(0, 12).join("・")}${not.length > 12 ? " ほか" : ""}）` : ""}`); }
  else console.log("届き: 数えていない（昼か --no-reach）");
  console.log(`穴 ${gaps.length}（食い違い＝counting・届いていない＝material）`);
  if (flag("write")) {
    const f = join(examCacheRoot(), "decision-exam-align.json");
    writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), day, decisions: ds.length, problems: probs.length, linked: Object.fromEntries(linked), rows, reach: reach ? Object.fromEntries(reach) : null, gaps, morning: `- 竹内さんの決めと試験の正解（決め ${ds.length}・問題と当たった決め ${linked.size}）: 食い違い ${rows.length}${rows.length ? `（${rows.slice(0, 3).map((r) => `${r.kb}×${r.problem}`).join("・")}）` : ""}・ブレインに届いていない決め ${reach ? [...reach.values()].filter((n) => n === 0).length : "（数えていない）"}` }, null, 1));
    console.log(`書いた: ${f}`);
  }
  if (!existsSync(join(process.cwd(), "scripts", "brain-exam", "problems.json"))) console.log("（problems.json が無い＝場面は spec の type）");
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
