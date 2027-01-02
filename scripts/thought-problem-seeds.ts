// scripts/thought-problem-seeds.ts — #1624 直近の竹内さんの決めで試験の問題の無い物から、問題の種を takeuchi_thought_problems に置く（読むのは第2の竹内の表・LLM なし・費用 0）
//
// 2026-12-24 作業員W1（竹内さんの決め KB 4d192a1b・台帳 #1624・統括役「表ができたら直近30日の決めで問題の無い物から始める（竹内さんの番の多い場面の順）」）:
//   決め＝①記録の decision／instruction／correction（kb:<uuid>・退役していない物）。考え＝②（takeuchi_thoughts・退役していない物）。
//   問題のある決め＝problems.json・spec.json に決めの id の先頭8字が出る物（W2 の decisions 欄も文の中で拾う）。作り方は scripts/lib/thought-problem-seeds.ts。
//   既定は dry（数えるだけ）。--write で status='seed'・origin='backfill' の行を足す（同じ (考え, 問題) は重ねない）。種を問題にするのは試験の側（W2 の夜の作り直し）
//   重い読みは夜だけ（22〜8時 JST・--force-day は統括役の許しがある時だけ）。画面に出すのは決めの id8・考え・境目（竹内さんの決めの言葉）だけ（お客様の文は出さない）
//
// 実行（exam-night で・problems.json はそこにある）:
//   npx tsx --env-file=.env.local scripts/thought-problem-seeds.ts [--days=30] [--write] [--list] [--problems=<道>] [--spec=<道>] [--json=<道>（数だけ）] [--force-day]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { readRowsUpTo } from "../app/lib/read-all-rows";
import { thoughtsWithKbHeir } from "../app/lib/kb-heir-server";
import { thoughtKbHeirLine } from "../app/lib/kb-heir";
import { decisionIdsInExam, planSeeds, type SeedDecision, type SeedSend, type SeedThought } from "./lib/thought-problem-seeds";
// 2026-12-26 統括役（#1827）: 仕事の進め方の考え（場面 work）は読まない＝働き方の決めからお客様の試験の種を作らない
import { ST2_NOT_WORK_CS } from "./lib/second-takeuchi-thoughts";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const has = (k: string) => process.argv.includes(`--${k}`);
const jstHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", hour12: false }).format(new Date())) % 24;
if (jstHour >= 8 && jstHour < 22 && !has("force-day")) {
  console.error(`今は JST ${jstHour}時。重い読みは 22〜8時だけ（--force-day は統括役の許しがある時だけ）`);
  process.exit(2);
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("SUPABASE_SERVICE_ROLE_KEY が無い（--env-file=.env.local）"); process.exit(1); }
const sb = createClient(url, key, { auth: { persistSession: false } });
const days = Number(arg("days") ?? 30) || 30;
const write = has("write");
const problemsPath = arg("problems") ?? join(process.cwd(), "scripts", "brain-exam", "problems.json");
const specPath = arg("spec") ?? join(process.cwd(), "scripts", "brain-exam", "spec.json");

type Res<T> = { data: T[] | null; error: { message: string } | null };
async function readAll<T>(label: string, mk: (a: number, b: number) => PromiseLike<Res<T>>): Promise<T[]> {
  const r = await readRowsUpTo<T>(mk, 50_000, true);
  if (r.error) throw new Error(`${label}: ${r.error.message}`);
  return r.data;
}

async function main() {
  for (const p of [problemsPath, specPath]) if (!existsSync(p)) { console.error(`試験の問題の置き場が無い: ${p}（exam-night で回すか --problems= / --spec=）`); process.exit(1); }
  const examIds = decisionIdsInExam([readFileSync(problemsPath, "utf8"), readFileSync(specPath, "utf8")]);
  const now = Date.now();
  const since = new Date(now - days * 86_400_000).toISOString();
  const sendSince = new Date(now - (days + 30) * 86_400_000).toISOString();
  type Rec = { id: number; origin_ref: string; kind: string; quote: string; context: string | null; scene: string | null; said_at: string; source_id: string };
  const decisionsRaw = await readAll<Rec>("takeuchi_records(decisions)", (a, b) => sb.from("takeuchi_records").select("id, origin_ref, kind, quote, context, scene, said_at, source_id")
    .in("kind", ["decision", "instruction", "correction"]).like("origin_ref", "kb:%").is("retired_at", null).gte("said_at", since).order("said_at", { ascending: false }).order("id").range(a, b));
  const sendsRaw = await readAll<Rec>("takeuchi_records(sends)", (a, b) => sb.from("takeuchi_records").select("id, origin_ref, kind, quote, context, scene, said_at, source_id")
    .in("kind", ["sent_line", "pressed_aix"]).gte("said_at", sendSince).order("said_at", { ascending: false }).order("id").range(a, b));
  const thoughtsRaw = await readAll<{ id: string; kind: string; kb_ids: string[] | null }>("takeuchi_thoughts", (a, b) => sb.from("takeuchi_thoughts").select("id, kind, kb_ids").neq("status", "retired").not("scenes", "cs", ST2_NOT_WORK_CS).order("id").range(a, b));
  const decisions: SeedDecision[] = decisionsRaw.map((r) => ({ recordId: r.id, kbId: r.source_id, quote: r.quote, context: r.context, scene: r.scene, saidAt: r.said_at }));
  const sends: SeedSend[] = sendsRaw.map((r) => ({ recordId: r.id, quote: r.quote, scene: r.scene, saidAt: r.said_at }));
  // 2027-01-02 作業員W1（#2235・統括役の頼み 3）: 根拠の決めが退役していたら、読む時に今の後継ぎの id も持たせて決めと結ぶ（元の id は残す・表には書かない・app/lib/kb-heir.ts）
  const heir = await thoughtsWithKbHeir(sb, thoughtsRaw);
  const thoughts: SeedThought[] = heir.rows.map((r) => ({ id: r.id, kind: r.kind, kb_ids: r.kb_ids ?? [] }));
  if (!thoughts.length) { console.error("考えの表（takeuchi_thoughts）が空＝先に second-takeuchi-import.ts --thoughts-only --write"); process.exit(1); }
  const plan = planSeeds({ decisions, thoughts, sends, examIds, origin: "backfill" });
  let written = 0;
  if (write && plan.rows.length) {
    for (let i = 0; i < plan.rows.length; i += 200) {
      const { data, error } = await sb.from("takeuchi_thought_problems").upsert(plan.rows.slice(i, i + 200), { onConflict: "thought_id,problem_id", ignoreDuplicates: true }).select("problem_id");
      if (error) throw new Error(`takeuchi_thought_problems: ${error.message}`);
      written += (data ?? []).length;
    }
  }
  const seededDecisions = new Set(plan.rows.map((r) => r.kb_id)).size;
  console.log(`#1624 種: 直近${days}日の決め ${plan.decisions}本（試験の問題あり ${plan.withProblems}・無し ${plan.decisions - plan.withProblems}）→ 種にした決め ${seededDecisions}本・種 ${plan.rows.length}行${write ? `（新しく ${written}・既に ${plan.rows.length - written}）` : "（dry）"}・考えに当たらない決め ${plan.noThought.length}本`);
  console.log(`   考えごと: ${Object.entries(plan.byThought).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・")}`);
  console.log(`   ${thoughtKbHeirLine(heir.stat, heir.error)}`);
  console.log(`   正解の出どころ: ${Object.entries(plan.bySource).map(([k, v]) => `${k} ${v}`).join("・")}`);
  const noScene = new Map<string, number>();
  for (const x of plan.noThought) noScene.set(x.scene ?? "場面なし", (noScene.get(x.scene ?? "場面なし") ?? 0) + 1);
  console.log(`   考えに当たらない決めの場面: ${[...noScene.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・") || "なし"}`);
  if (has("list")) {
    for (const r of plan.rows) console.log(`   - ${r.problem_id} ${r.thought_id} ${r.side}${r.polarity ? `/${r.polarity}` : ""} ${r.value ?? "（決め全体）"} → ${r.move ?? "—"}（正解 ${r.gold_source} #${r.gold_record_id}）`);
    if (plan.noThought.length) console.log(`   考えに当たらない決め: ${plan.noThought.map((x) => x.kb8).join(" ")}`);
  }
  const j = arg("json");
  if (j) writeFileSync(j, JSON.stringify({ days, decisions: plan.decisions, withProblems: plan.withProblems, seededDecisions, rows: plan.rows.length, written, noThought: plan.noThought.length, byThought: plan.byThought, bySource: plan.bySource, kbHeir: heir.stat ?? { error: heir.error } }, null, 2));
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
