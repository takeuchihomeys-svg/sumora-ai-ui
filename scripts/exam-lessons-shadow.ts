// scripts/exam-lessons-shadow.ts — 試験の確かな悪化を統括の学びの下書きにして conductor_lessons に shadow で書く（LLM なし・作業員L・竹内さん 11/29）
//   読む物: 係の済んだ依頼と結果（exam-queue/done・results・既定 7日）・試験の辞書の場面（exam-dictionary.json）。
//   書く物: <exam-cache>/exam-lessons-shadow.json（下書きの一覧・試験の土台の表が読む）。
//   --write かつ CONDUCTOR_LESSONS_FROM_EXAM=on（既定 off）の時だけ conductor_lessons に is_current=false（本番は読まない）で書く（dedupe_key が同じ行は書かない）
// 実行: npx tsx --env-file=.env.local scripts/exam-lessons-shadow.ts [--days=7] [--write]
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { shadowLessonsOf, lessonsFromExamOn, lessonBackOf, type ExamResultLite, type RouteSkip, type ShadowLesson } from "./lib/exam-lessons-shadow";
import { lessonRowProblems } from "./lib/conductor-lessons-write";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const readJson = <T>(f: string, d: T): T => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return d; } };
const OFF = /^(?:off|0|false|)$/i;

(async () => {
  const root = examCacheRoot(), Q = join(root, "exam-queue");
  const days = Number(arg("days", "7")) || 7;
  const cut = new Date(Date.now() - days * 86_400_000).toISOString().replace(/:/g, "-").slice(0, 19);
  const dict = readJson<{ problems?: Record<string, { scene?: string }> } | null>(join(root, "exam-dictionary.json"), null);
  const results: ExamResultLite[] = [];
  for (const f of existsSync(join(Q, "done")) ? readdirSync(join(Q, "done")) : []) {
    if (!f.endsWith(".json") || f.slice(0, 19) < cut) continue;
    const j = readJson<{ label?: string; runner?: string; env?: Record<string, string>; createdAt?: string } | null>(join(Q, "done", f), null);
    if (!j?.label || j.runner !== "brain-exam") continue;
    const r = readJson<{ worseSure?: Array<{ id: string; why?: string }>; missStages?: ExamResultLite["missStages"] } | null>(join(Q, "results", `${j.label}.json`), null);
    if (!r?.worseSure?.length) continue;
    results.push({ label: j.label, at: j.createdAt ?? f.slice(0, 19), switches: Object.entries(j.env ?? {}).filter(([, v]) => !OFF.test(String(v ?? "").trim())).map(([k]) => k), worseSure: r.worseSure, missStages: r.missStages ?? [] });
  }
  // 2026-11-29 作業員L（作業員A と分担・⑥学ぶ→②気づく）: --from=<作業員A の audit-night-results --lessons-out の json>（{ v:1, night, results: ExamResultLite[] }）も読む。
  //   同じ印の組は上の読みと重ねない。場面は missStages[].scene があれば辞書より先
  const fromFiles = arg("from", "").split(",").filter(Boolean);
  const sceneOfMiss = new Map<string, string>();
  for (const ff of fromFiles) {
    const j = readJson<{ v?: number; results?: Array<ExamResultLite & { missStages: Array<ExamResultLite["missStages"][number] & { scene?: string }> }> } | null>(ff, null);
    for (const r of j?.results ?? []) {
      if (!r?.label || !r.worseSure?.length || results.some((x) => x.label === r.label)) continue;
      for (const m of r.missStages ?? []) if (m.scene) sceneOfMiss.set(`${r.label}|${m.id}`, m.scene);
      results.push({ label: r.label, at: r.at, switches: r.switches ?? [], worseSure: r.worseSure, missStages: r.missStages ?? [] });
    }
  }
  // 2027-01-02 W2（#1661 B）: 正解の道は問題の accept（試験の採点の正解・scripts/brain-exam/spec.json）。読めない問題は下書きにしない（訳 accept で数える）
  const spec = readJson<Array<{ id?: string; accept?: string[] }> | null>(join("scripts", "brain-exam", "spec.json"), null);
  const acceptById = new Map((Array.isArray(spec) ? spec : []).filter((p) => p?.id && Array.isArray(p.accept)).map((p) => [p.id!, p.accept!]));
  const drafts: ShadowLesson[] = []; const seen = new Set<string>(); const skipped: Partial<Record<RouteSkip, number>> = {};
  for (const r of results) for (const d of shadowLessonsOf(r, (id) => sceneOfMiss.get(`${r.label}|${id}`) ?? dict?.problems?.[id]?.scene ?? null, (id) => acceptById.get(id) ?? null, skipped)) { if (seen.has(d.dedupe_key) || lessonRowProblems(d as never).length) continue; seen.add(d.dedupe_key); drafts.push(d); }
  // 2027-01-02 W2（#1661・統括役 01/02 12時台「書く口が空のまま回っていた＝動いているかの見張りの穴」）: 確かな悪化の数・作業員の対から来た組・書かなかった訳も残す（見張りが「下書き 0」の訳を読む）
  const worse = results.reduce((a, r) => a + r.worseSure.length, 0);
  const fromPairs = results.filter((r) => /-pair$/.test(r.label)).length;
  writeFileSync(join(root, "exam-lessons-shadow.json"), JSON.stringify({ at: new Date().toISOString(), days, results: results.length, worse, fromPairs, skipped, specRead: acceptById.size, drafts, back: lessonBackOf(results, new Set(drafts.map((d) => d.dedupe_key))) }, null, 1));
  const sk = Object.entries(skipped).filter(([, n]) => (n ?? 0) > 0).map(([k, n]) => `${({ route: "答えの道が読めない", accept: "正解が分からない", pathOk: "道は正解（文の外れ）", noMiss: "外れの段の記録が無い" } as Record<string, string>)[k] ?? k} ${n}`).join("・");
  console.log(`試験の外れ→学びの下書き: 確かな悪化のあった依頼 ${results.length}（うち作業員の対 ${fromPairs}）・確かな悪化 ${worse}・下書き ${drafts.length}${sk ? `・書かなかった ${sk}` : ""}（${days}日・正解の表 ${acceptById.size}問）`);
  if (!argv.includes("--write")) return;
  if (!lessonsFromExamOn()) { console.log("  conductor_lessons には書かない（CONDUCTOR_LESSONS_FROM_EXAM は既定 off）"); return; }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  if (!drafts.length) return;
  const { error } = await sb.from("conductor_lessons").upsert(drafts, { onConflict: "dedupe_key", ignoreDuplicates: true });
  console.log(error ? `  書けない: ${error.message}` : `  conductor_lessons に shadow（is_current=false）で ${drafts.length}行（同じ鍵は書かない）`);
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
