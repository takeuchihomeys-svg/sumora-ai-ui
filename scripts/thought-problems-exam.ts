// scripts/thought-problems-exam.ts — #1667 ③ 試験に入っている問題（q###）の正解を決めた竹内さんの決めから、考え⇔問題の行（takeuchi_thought_problems・status in_exam）を作る（LLM なし・費用 0）
//
// 2026-12-25 作業員W1（台帳 #1667 ③「考えと試験の問題をつなぐ（今 0）」・当てはめの輪 #1721 (e) の正解・統括役 12/25 4時 E8「thought_problems を試験の問題の札と同じ id で埋める」）:
//   読む物: spec.json の decisions 欄（問題の id・決めの8字・move・polarity）・takeuchi_thoughts（id・kb_ids・退役していない物）・
//          takeuchi_records の決めの記録（id・origin_ref・source_id だけ＝本文は読まない・退役した記録は読まない）。作り方は scripts/lib/thought-problem-seeds.ts planExamThoughtRows
//   既定は dry（数えるだけ・軽い読みなので昼も可）。--write で行を足す（同じ (考え, 問題) は重ねない）。書くのは夜（22〜8時 JST）だけ・--force-day は統括役の許しがある時だけ
//   --with-seeds: まだ表に入っていない考えの種（second-takeuchi-thoughts の seedThoughts）の根拠も足して数える（dry だけ・書く時は表にある考えだけ＝外部キー）
//   出す物: 数（問題・決めの欄・付いた問題・考えごと・考えに当たらない決めの8字）だけ。決めの言葉・お客様の文は出さない
// 順（統括役の OK の後・夜）: second-takeuchi-import.ts --thoughts-only --write（足した順番の考え3つ）→ この台本 --write → W2 の夜の作り直しが problems.json の thoughts 欄に写す
// 実行（exam-night で・spec.json はそこにある）:
//   npx tsx --env-file=.env.local scripts/thought-problems-exam.ts [--spec=<道>] [--with-seeds] [--write] [--json=<道>（数だけ）] [--force-day]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { readRowsUpTo } from "../app/lib/read-all-rows";
import { thoughtsWithKbHeir } from "../app/lib/kb-heir-server";
import { thoughtKbHeirLine } from "../app/lib/kb-heir";
import { planExamThoughtRows, type ExamDecisionSpec, type SeedThought } from "./lib/thought-problem-seeds";
// 2026-12-26 統括役（#1827）: 仕事の進め方の考え（場面 work）は読まない＝試験の問題の考えはお客様の番の考えだけ
import { seedThoughts, ST2_NOT_WORK_CS } from "./lib/second-takeuchi-thoughts";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const has = (k: string) => process.argv.includes(`--${k}`);
const write = has("write"), withSeeds = has("with-seeds");
if (write && withSeeds) { console.error("--with-seeds は数えるだけ（書く時は表にある考えだけ＝外部キー）"); process.exit(2); }
const jstHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
if (write && jstHour >= 8 && jstHour < 22 && !has("force-day")) {
  console.error(`今は JST ${jstHour}時。書くのは 22〜8時だけ（--force-day は統括役の許しがある時だけ）`);
  process.exit(2);
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("SUPABASE_SERVICE_ROLE_KEY が無い（--env-file=.env.local）"); process.exit(1); }
const sb = createClient(url, key, { auth: { persistSession: false } });
const specPath = arg("spec") ?? join(process.cwd(), "scripts", "brain-exam", "spec.json");

type Res<T> = { data: T[] | null; error: { message: string } | null };
async function readAll<T>(label: string, mk: (a: number, b: number) => PromiseLike<Res<T>>): Promise<T[]> {
  const r = await readRowsUpTo<T>(mk, 50_000, true);
  if (r.error) throw new Error(`${label}: ${r.error.message}`);
  return r.data;
}

async function main() {
  if (!existsSync(specPath)) { console.error(`試験の問題の置き場が無い: ${specPath}（exam-night で回すか --spec=）`); process.exit(1); }
  const raw = JSON.parse(readFileSync(specPath, "utf8")) as unknown;
  const list = (Array.isArray(raw) ? raw : Object.values((raw ?? {}) as Record<string, unknown>)) as Array<Record<string, unknown>>;
  const specs: ExamDecisionSpec[] = list.map((s) => ({ id: String(s?.id ?? ""), writer: typeof s?.writer === "string" ? s.writer : null, decisions: Array.isArray(s?.decisions) ? (s.decisions as ExamDecisionSpec["decisions"]) : null }));
  const thoughtsRaw = await readAll<{ id: string; kind: string; kb_ids: string[] | null }>("takeuchi_thoughts", (a, b) => sb.from("takeuchi_thoughts").select("id, kind, kb_ids").neq("status", "retired").not("scenes", "cs", ST2_NOT_WORK_CS).order("id").range(a, b));
  const recs = await readAll<{ id: number; origin_ref: string; source_id: string }>("takeuchi_records（決めの記録）", (a, b) => sb.from("takeuchi_records").select("id, origin_ref, source_id")
    .like("origin_ref", "kb:%").is("retired_at", null).order("id").range(a, b));
  const kbFull = new Map<string, string>(), ambiguous = new Set<string>();
  const recId = new Map<string, number>();
  for (const r of recs) {
    const uuid = String(r.origin_ref).slice(3).toLowerCase();
    const k8 = uuid.slice(0, 8);
    if (kbFull.has(k8) && kbFull.get(k8) !== uuid) ambiguous.add(k8); else kbFull.set(k8, uuid);
    recId.set(`kb:${uuid}`, r.id);
  }
  for (const k of ambiguous) kbFull.delete(k); // 8字の重なる決めは引かない（取り違えない）
  const dbIds = new Set(thoughtsRaw.map((t) => t.id));
  // 2027-01-02 作業員W1（#2235・統括役の頼み 3）: 根拠の決めが退役していたら、読む時に今の後継ぎの id も持たせて問題の決めと結ぶ（元の id は残す・表には書かない・app/lib/kb-heir.ts）
  const heir = await thoughtsWithKbHeir(sb, thoughtsRaw);
  const thoughts: SeedThought[] = heir.rows.map((t) => ({ id: t.id, kind: t.kind, kb_ids: t.kb_ids ?? [] }));
  const extra = withSeeds ? seedThoughts().filter((s) => !dbIds.has(s.id)).map((s) => ({ id: s.id, kind: s.kind, kb_ids: [...s.kb8] })) : [];
  const plan = planExamThoughtRows({ specs, thoughts: [...thoughts, ...extra], kbFull, recId });
  let written = 0;
  if (write) {
    const rows = plan.rows.filter((r) => dbIds.has(r.thought_id));
    for (let i = 0; i < rows.length; i += 200) {
      const { data, error } = await sb.from("takeuchi_thought_problems").upsert(rows.slice(i, i + 200), { onConflict: "thought_id,problem_id", ignoreDuplicates: true }).select("problem_id");
      if (error) throw new Error(`takeuchi_thought_problems: ${error.message}`);
      written += (data ?? []).length;
    }
  }
  const holes = Object.entries(plan.noThought).sort((a, b) => b[1] - a[1]);
  console.log(`#1667 ③ 試験の問題の考え: 問題 ${plan.problems}・決めの欄 ${plan.withDecisions}（従業員の正解 ${plan.employee}・id の形違い ${plan.badProblemId}）→ 付いた問題 ${plan.covered}・行 ${plan.rows.length}`
    + `${write ? `（新しく ${written}・既に ${plan.rows.length - written}）` : "（dry）"}${withSeeds ? `（まだ表に無い考えの種 ${extra.length} も入れた見込み）` : ""}・寄せた ${plan.merged}`);
  console.log(`   考えごと: ${Object.entries(plan.byThought).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}`);
  console.log(`   ${thoughtKbHeirLine(heir.stat, heir.error)}`);
  console.log(`   考えに当たらない決め（問題の数の多い順・8字）: ${holes.slice(0, 12).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}（種類 ${holes.length}）`);
  console.log(`   決めの記録が無い決め: ${plan.noRecord.length}（退役か記録の取り込み前）${ambiguous.size ? `・8字の重なる決め ${ambiguous.size}` : ""}`);
  const j = arg("json");
  if (j) writeFileSync(j, JSON.stringify({ problems: plan.problems, withDecisions: plan.withDecisions, covered: plan.covered, rows: plan.rows.length, written, employee: plan.employee, merged: plan.merged, byThought: plan.byThought, holes: holes.length, noRecord: plan.noRecord.length, withSeeds, kbHeir: heir.stat ?? { error: heir.error } }, null, 2));
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
