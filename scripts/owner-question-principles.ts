// scripts/owner-question-principles.ts — 竹内さんに聞く前に「もう決めがあるか」を設計知見で確かめ、問いの予想の原則の欄に印を付ける
//   （統括役・2027-01-01・台帳 #2005 (5'')・LLM 0＝問いの埋め込みの呼び出しだけ・純関数は scripts/lib/owner-question-principles.ts）
//   読む: owner_questions の開いた問い（status open/pending/asked）・設計知見（kb.ts と同じ searchKbPinned・退役した行は出ない）。
//   既定は見るだけ（候補を出す）。--fix で ai_verdict の原則の欄に〔KB: …〕を書く（予想・軸・自信は変えない）。印のある問いは --all の時だけ引き直す。
//   候補が出た問いは、統括役が決めの本文（kb.ts --id=<id8>）を読み、決めで答えが決まるなら聞かずに第2の竹内の予想で進めて朝に見せる（決め 4512d30f）・
//   決まらないなら選択肢と予想に決めを入れて聞く。問いの文は個人の情報を持たない作り（owner-question-intake の scrubPii）。
//   実行: npx tsx --env-file=.env.local scripts/owner-question-principles.ts [--fix] [--all] [--limit=20]
import { createClient } from "@supabase/supabase-js";
import { loadRagRows, searchKbPinned } from "../app/lib/design-knowledge-rag-server";
import { questionQuery } from "../app/lib/feedback-auto-answer";
import { hasKbMark, kbMarkOf, kbMarkTally, principleCandidatesOf, withKbMark } from "./lib/owner-question-principles";

const has = (k: string) => process.argv.includes(`--${k}`);
const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;

(async () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL・SUPABASE_SERVICE_ROLE_KEY が env に無い");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const fix = has("fix"), all = has("all"), limit = Math.max(1, Number(arg("limit", "20")) || 20);
  const { data, error } = await sb.from("owner_questions").select("id, topic, question, ai_verdict, status").in("status", ["open", "pending", "asked"]).order("created_at", { ascending: false }).limit(200);
  if (error) throw new Error(`owner_questions: ${error.message}`);
  const qs = (data ?? []) as Array<{ id: string; topic: string | null; question: string | null; ai_verdict: string | null; status: string }>;
  const before = kbMarkTally(qs);
  const todo = qs.filter((q) => all || !hasKbMark(q.ai_verdict)).slice(0, limit);
  console.log(`開いた問い ${before.open}・印あり ${before.marked}（決めの候補あり ${before.withCand}）・印なし ${before.unmarked}・予想の行が無い ${before.noVerdict}｜今回引く ${todo.length}${fix ? "（--fix: 書く）" : "（見るだけ）"}`);
  if (!todo.length) return;
  const rows = await loadRagRows(sb);
  const vecCache = new Map<string, Map<string, number>>();
  let wrote = 0, noVerdict = 0, found = 0;
  for (const q of todo) {
    const text = questionQuery(`${q.topic ?? ""} ${q.question ?? ""}`);
    const { pinned, hits } = await searchKbPinned(sb, text, { k: 8, rows, vecCache });
    const cands = principleCandidatesOf([...pinned, ...hits].map((s) => ({ id: s.row.id, title: s.row.title, priority: s.priority, raw: s.raw })));
    if (cands.length) found++;
    console.log(`- ${q.id.slice(0, 8)}（${String(q.topic ?? "").slice(0, 30)}）: ${kbMarkOf(cands)}${cands.length ? "＝決めの本文を読んでから聞くか決める" : "＝近い決め無し（聞く）"}`);
    const next = withKbMark(q.ai_verdict, cands);
    if (!next) { noVerdict++; console.log("  （予想の行が無い・読めない＝先に予想を書く・印は書かない）"); continue; }
    if (!fix || next === q.ai_verdict) continue;
    const { error: e } = await sb.from("owner_questions").update({ ai_verdict: next, updated_at: new Date().toISOString() }).eq("id", q.id);
    if (e) console.log(`  書けない: ${e.message}`); else wrote++;
  }
  console.log(`計: 引いた ${todo.length}・決めの候補あり ${found}・予想の行が無い ${noVerdict}${fix ? `・書いた ${wrote}` : "（--fix で書く）"}`);
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
