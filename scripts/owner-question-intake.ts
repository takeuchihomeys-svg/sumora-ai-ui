// scripts/owner-question-intake.ts — 輪の「竹内さんの決めが要る」を owner_questions に貯める口（作業員L・2026-11-30・LLM なし）
//   読む: --dir=<A の晩の置き場>（無ければ exam-cache の一番新しい night-a-*）の *.json の plan（needsOwner）・<exam-cache>/gap-intake.json の unplaced.items（gap-unplaced の案）。
//   既定は記録だけ: 書くはずの行を <exam-cache>/owner-questions-pending.json に（初めの数晩は統括役が読む）。--db で表にある dedupe_key と照らし、--write の時だけ表に足す（重ねない）。
//   --kb-drafts（--db と一緒）: 答えが入って設計知見がまだの行 → <exam-cache>/owner-answers-kb-drafts-<日>.json（kb-insert の JSON の下書き・入れるのは統括役）
//   実行: npx tsx --env-file=.env.local scripts/owner-question-intake.ts [--dir=<置き場>] [--db] [--write] [--kb-drafts]
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { questionOfPlan, questionOfUnplaced, dedupeQuestions, kbDraftOfAnswer, sceneRuleQuestionsOf, intakeOutcomeOf, sameGapSplit, nightDirAgeOf, type OwnerQuestionRow, type PlanLike, type UnplacedLike, type PriorQuestion } from "./lib/owner-question-intake";
import { plansOf } from "./morning-a-digest";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const C = examCacheRoot();
const rd = <T>(f: string): T | null => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return null; } };
const KINDS = ["gap_subdivide", "gap_unplaced", "scene_rule_gap"];

(async () => {
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  const dir = arg("dir") || (() => { try { const d = readdirSync(C).filter((f) => /^night-a-/.test(f)).sort().pop(); return d ? join(C, d) : ""; } catch { return ""; } })();
  // 2026-12-28 統括役（#2005 (4)）: 置き場の古さ。12/01 の手の回しの置き場を27晩読み続けても誰も気づかなかった＝古さを終わりの行と控えの json（dirDay・staleNights）に出す（流れの点検が読む）
  const age = dir ? nightDirAgeOf(dir, Date.now()) : { day: null, staleNights: null };
  if (age.staleNights != null && age.staleNights > 2) console.log(`  ⚠ 細分化の置き場が古い: ${dir.split(/[\\/]/).pop()}（${age.day}・${age.staleNights}晩前）＝細分化の点検3つが晩の鎖で流れていない`);
  const rows: OwnerQuestionRow[] = [];
  if (dir && existsSync(dir)) {
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
      const j = rd<unknown>(join(dir, f)); if (!j) continue;
      for (const p of plansOf(f, j)) { const q = questionOfPlan(p.name, p.plan as PlanLike); if (q) rows.push(q); }
    }
  }
  const gi = rd<{ unplaced?: { items?: UnplacedLike[] } }>(join(C, "gap-intake.json"));
  for (const p of gi?.unplaced?.items ?? []) if (p.needsOwner || p.n >= 5) rows.push(questionOfUnplaced(p));
  let existing = new Set<string>();
  let prior: PriorQuestion[] = [];
  let sb: import("@supabase/supabase-js").SupabaseClient | null = null;
  const readErrors: string[] = []; // 2026-12-25 作業員W1（#1700 の続き）: 読めなかった事を終わりの1行と番号に（intakeOutcomeOf）
  if (process.argv.includes("--db")) {
    const { createClient } = await import("@supabase/supabase-js");
    sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
    const { data, error: exErr } = await sb.from("owner_questions").select("dedupe_key, source_ref, status, question").like("dedupe_key", "loop:%").limit(5000);
    if (exErr) readErrors.push(`表の dedupe_key: ${exErr.message}`);
    existing = new Set(((data ?? []) as Array<{ dedupe_key: string | null }>).map((r) => r.dedupe_key ?? "").filter(Boolean));
    prior = ((data ?? []) as Array<{ source_ref: string | null; status: string | null; question: string | null }>).map((r) => ({ source_ref: r.source_ref, status: r.status, question: r.question })); // 同じ穴の前の問い（sameGapSplit）
    // 2026-11-30 作業員L: 場面の決まりの空き（最新の日の found:*:*:scene_rules が 0 の欄・数で決める台本が無い土台だけ問いに）
    try {
      const { data: d0 } = await sb.from("quality_daily").select("day").like("metric", "found:%:scene_rules").order("day", { ascending: false }).limit(1);
      const last = ((d0 ?? []) as Array<{ day: string }>)[0]?.day;
      if (last) {
        const { data: lv } = await sb.from("quality_daily").select("metric, value").eq("day", last).like("metric", "found:%:scene_rules").limit(1000);
        const [{ sceneRulePlanOf }, { FOUNDATION_N }] = await Promise.all([import("./lib/foundation-scene-rule-plan"), import("./lib/foundation-table")]);
        const countable = new Set(sceneRulePlanOf(FOUNDATION_N.map((f) => ({ id: f.id, name: f.name, owner: f.owner, emptyScenes: ["x"] })), { days: 30, outDir: "." }).filter((p) => p.cmd).map((p) => p.id)); // 数で形を決める台本がある土台
        const sr = sceneRuleQuestionsOf(((lv ?? []) as Array<{ metric: string; value: number | null }>).map((r) => ({ metric: r.metric, value: r.value == null ? null : Number(r.value) })), countable);
        rows.push(...sr.questions);
        console.log(`  場面の決まりの空き（${last}）: 問い ${sr.questions.length}・数で決める途中（台本あり）${sr.counting}`);
      }
    } catch (e) { console.warn("場面の決まりの空きを読めない:", String(e).slice(0, 100)); readErrors.push(`場面の決まりの空き: ${String(e).slice(0, 100)}`); }
  }
  // 2026-12-28 統括役（#2005 (4)）: 鍵が違っても同じ穴（source_ref）を前に聞いた物は新しい問いにしない。開いている・答えがある穴は重ねない。
  //   閉じただけの穴は聞き直しの候補（前と今の番の数）として控えの reaskCandidates に出す＝rows に入れない（ページと朝の1枚に自動で戻さない・統括役が決める）
  const sg = sameGapSplit(dedupeQuestions(rows, existing), prior);
  const fresh = sg.ask;
  const write = !!sb && process.argv.includes("--write");
  console.log(`- 竹内さんへの質問の貯め口（owner_questions・${dir ? dir.split(/[\\/]/).pop() : "置き場なし"}${age.day ? `・${age.day}` : ""}）: 新しい ${fresh.length}（元 ${rows.length}・表にもうある ${rows.length - fresh.length - sg.same.length - sg.reask.length}・同じ穴が開いているか答えあり ${sg.same.length}・閉じた穴の聞き直しの候補 ${sg.reask.length}＝統括役が決める）${write ? "・書く" : "・記録だけ"}`);
  for (const r of fresh.slice(0, 8)) console.log(`  [${r.topic}] ${r.question.slice(0, 80)}｜オススメ: ${r.recommended || "なし（予想は ai_verdict）"}`);
  for (const x of sg.reask.slice(0, 8)) console.log(`  聞き直しの候補: ${x.source_ref}（前 ${x.before ?? "?"}番 → 今 ${x.now ?? "?"}番）`);
  writeFileSync(join(C, "owner-questions-pending.json"), JSON.stringify({ at: new Date().toISOString(), day, dir, dirDay: age.day, staleNights: age.staleNights, sameGap: sg.same.length, reaskCandidates: sg.reask, rows: fresh }, null, 1));
  let writeError: string | null = null;
  if (sb && write && fresh.length) {
    const { error } = await sb.from("owner_questions").upsert(fresh, { onConflict: "dedupe_key", ignoreDuplicates: true });
    if (error) { writeError = error.message; console.warn("owner_questions に書けない:", error.message); }
  }
  if (sb && process.argv.includes("--kb-drafts")) {
    const { data, error: kbErr } = await sb.from("owner_questions").select("id, topic, question, recommended, ai_verdict, answer, answered_at, source_kind, source_ref").in("source_kind", KINDS).eq("status", "answered").not("answer", "is", null).is("kb_id", null).limit(200); // 2026-12-28 統括役（#2005）: 閉じた問い（obsolete・answer に閉じた訳）を設計知見の下書きにしない
    if (kbErr) readErrors.push(`答えの行: ${kbErr.message}`);
    const drafts = ((data ?? []) as Array<Parameters<typeof kbDraftOfAnswer>[0]>).map(kbDraftOfAnswer);
    writeFileSync(join(C, `owner-answers-kb-drafts-${day}.json`), JSON.stringify(drafts, null, 1));
    console.log(`  答えから設計知見の下書き ${drafts.length}（owner-answers-kb-drafts-${day}.json・入れるのは統括役）`);
  }
  const oc = intakeOutcomeOf({ write, fresh: fresh.length, writeError, readErrors });
  console.log(`  貯め口の終わり: ${oc.line}`);
  process.exitCode = oc.failed ? 1 : 0;
})().catch((e) => { console.error(e); process.exitCode = 1; });
