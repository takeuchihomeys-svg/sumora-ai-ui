// scripts/ask-second-takeuchi.ts — 竹内さんの指示を受けた時、「最善の方法」を考える材料を設計知見と第2の竹内から1回で引く（台帳 #1827・KB f0245bdf）
//
// 2026-12-26 統括役（竹内さん 12/26 11時「設計知見と第二の竹内協力してさ、指示とかあったらそこ最善の方法を考えて俺に言ってもらったら一番いいと思う」）:
//   指示の言葉のまま作ると、同じ決めが既にあっても重ねて作る（12/26 11時の頼みは、同じ向きの決め4本と台帳の未着手3行に重なっていた）。
//   引く順を1つにする（読む順もこの順）:
//     ① 設計知見（kb.ts と同じ RAG・★P0 の別枠つき）＝同じ決めが既にあるか・食い違う決めは無いか
//     ② 第2の竹内の考え（takeuchi_thoughts・仕事の進め方（場面 work）とお客様の番に分けて埋め込みの近さ順）＝竹内さんならどの重み・軸・原則・順で考えるか（採点 0 は「仮説」と出す）
//     ③ 竹内さんの過去の言葉（takeuchi_records の 決め・指示・答え・打ち合わせ・訂正・記憶＝お客様の本文の無い種類だけ・語の重なり順）
//     ④ 統括役の予想が外れた問い（owner_questions の owner_verdict が 外れ:*・語の重なり順）＝この分野で私の読みがずれやすい所
//     ⑤ 台帳の重なり（work_items の開いている行・語の重なり順）＝新しい行を重ねず今ある行に足す
//     ⑥ 竹内さんに伝える「最善の方法」の見出し
//   費用: 埋め込み1回（問い＋表に埋め込みの無い考え・text-embedding-3-small・約 $0.00001〜0.0001・伏せ字を通す）。LLM は呼ばない。DB は小さな表を4回読むだけ（昼に回してよい）。
//   出す文は頭 90字だけ・伏せ字を通す（お客様の名前・電話を出さない）。
// 使い方: npx tsx --env-file=.env.local scripts/ask-second-takeuchi.ts --q="竹内さんの言葉（そのまま）" [--k=6] [--json=<path>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { embedTexts, searchKbPinned } from "../app/lib/design-knowledge-rag-server";
import { cosine } from "../app/lib/design-knowledge-rag";
import { maskForEmbedding } from "../app/lib/pii-mask";
import { askKeywordsOf, rankByOverlap, rankThoughts, ilikeOrOf, oneLine, BEST_WAY_HEADINGS } from "./lib/ask-second-takeuchi";
import { thoughtEmbedText, isWorkThought } from "./lib/second-takeuchi-thoughts";

const arg = (k: string, d = "") => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const Q = arg("q").trim();
const K = Math.max(1, Math.min(20, Number(arg("k", "6")) || 6));
const JSON_OUT = arg("json");
const show = (s: string | null | undefined, n = 90) => oneLine(maskForEmbedding(s ?? ""), n);
const day = (s: string | null | undefined) => (s ? new Date(Date.parse(s) + 9 * 3600_000).toISOString().slice(5, 10) : "--");

/** 竹内さんの言葉の種類（お客様の本文が入らない物だけ） */
const WORD_KINDS = ["decision", "instruction", "answer", "meeting", "correction", "memory_note"] as const;
const KIND_JA: Record<string, string> = { decision: "決め", instruction: "指示", answer: "答え", meeting: "打ち合わせ", correction: "訂正", memory_note: "記憶" };
const THOUGHT_JA: Record<string, string> = { axis: "軸", principle: "原則", order: "順", emphasis: "重み", style: "書き方" };

async function main() {
  if (!Q) throw new Error('--q="竹内さんの言葉" が要る');
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const kws = askKeywordsOf(Q);
  const out: Record<string, unknown> = { q: show(Q, 400), keywords: kws };
  console.log(`問い（頭）: ${show(Q, 120)}`);
  console.log(`引く語: ${kws.join("・") || "（無い＝③④⑤は出ない）"}`);

  // ① 設計知見
  const kb = await searchKbPinned(sb, Q, { k: K });
  console.log(`\n① 設計知見（★ 絶対・最優先 ${kb.pinned.length}・近い決め ${kb.hits.length}）`);
  for (const h of kb.pinned) console.log(`  ★ ${h.row.id.slice(0, 8)} P${h.row.priority ?? "?"} ${oneLine(h.row.title, 90)}`);
  for (const h of kb.hits) console.log(`  ・${h.row.id.slice(0, 8)} P${h.row.priority ?? "?"} ${day(h.row.created_at)} ${oneLine(h.row.title, 90)}`);
  out.kb = { pinned: kb.pinned.map((h) => h.row.id.slice(0, 8)), hits: kb.hits.map((h) => ({ id: h.row.id.slice(0, 8), p: h.row.priority ?? null, title: oneLine(h.row.title, 120) })) };

  // ② 第2の竹内の考え（仕事の進め方とお客様の番に分けて近い順）
  // 2026-12-26 統括役（#1827）: 表の29本は埋め込みが全部空で、近さで並べたつもりが表の順のままだった。空の考えはこの場で埋め込みを作って並べる
  //   （表に書くのは second-takeuchi-import.ts --thoughts-only --write）。作れない時は全部を語の重なりで並べる（rankThoughts・近さと混ぜない）
  const th = await sb.from("takeuchi_thoughts").select("id, kind, name, statement, when_yes, when_no, scenes, status, hit_n, miss_n, embedding").is("retired_by", null).order("id").range(0, 499);
  if (th.error) throw new Error(`takeuchi_thoughts: ${th.error.message}`);
  type ThoughtIn = { id: string; kind: string; name: string; statement: string; when_yes: string | null; when_no: string | null; scenes: string[] | null; status: string; hit_n: number | null; miss_n: number | null; embedding: string | number[] | null };
  const vecOf = (e: string | number[] | null): number[] | null => { if (!e) return null; if (Array.isArray(e)) return e; try { const v = JSON.parse(e); return Array.isArray(v) ? v : null; } catch { return null; } };
  const thoughts = ((th.data ?? []) as ThoughtIn[]).map((t) => ({ ...t, text: thoughtEmbedText(t), vec: vecOf(t.embedding) }));
  const missing = thoughts.filter((t) => !t.vec);
  const emb = await embedTexts([Q, ...missing.map((t) => t.text)]).catch(() => ({ vectors: [] as Array<number[] | null>, tokens: 0 }));
  const qv = emb.vectors[0] ?? null;
  missing.forEach((t, i) => { t.vec = emb.vectors[i + 1] ?? null; });
  const ranked = rankThoughts(thoughts, qv, kws, { work: Math.min(K, 4), other: Math.min(K, 3) }, cosine);
  const nWork = thoughts.filter((t) => isWorkThought(t)).length;
  console.log(`\n② 第2の竹内の考え（${thoughts.length}本＝仕事の進め方 ${nWork}・お客様の番 ${thoughts.length - nWork}・確か ${thoughts.filter((t) => t.status === "confirmed").length}・残りは仮説｜並べ方: ${ranked.by === "embedding" ? "埋め込みの近さ" : "語の重なり（埋め込みが作れなかった）"}${missing.length ? `｜埋め込みの無い ${missing.length}本はこの場で作った＝表に書くのは second-takeuchi-import.ts --thoughts-only --write` : ""}）`);
  const line = (x: { row: (typeof thoughts)[number]; sim: number | null; overlap: number }) =>
    `  ・${x.row.id} ${THOUGHT_JA[x.row.kind] ?? x.row.kind}${x.row.status === "confirmed" ? "" : "（仮説）"} 当たり ${x.row.hit_n ?? 0}／外れ ${x.row.miss_n ?? 0}${x.sim != null ? `・近さ ${x.sim.toFixed(2)}` : `・重なり ${x.overlap}`}: ${oneLine(x.row.name, 40)} — ${oneLine(x.row.statement, 70)}`;
  console.log("  ［仕事の進め方＝竹内さんが仕事を頼む時に重く見る事］");
  for (const x of ranked.work) console.log(line(x));
  if (!nWork) console.log("  ⚠ 仕事の進め方の考えが表に無い（second-takeuchi-import.ts --thoughts-only --write で入れる・台帳 #1827）＝今は設計知見の P0 と③④で補う");
  console.log("  ［お客様の番の考え］");
  for (const x of ranked.other) console.log(line(x));
  out.thoughts = { by: ranked.by, missingEmbeddings: missing.length, work: ranked.work.map((x) => ({ id: x.row.id, sim: x.sim == null ? null : Number(x.sim.toFixed(3)) })), other: ranked.other.map((x) => ({ id: x.row.id, sim: x.sim == null ? null : Number(x.sim.toFixed(3)) })) };

  if (kws.length) {
    // ③ 竹内さんの過去の言葉
    const rc = await sb.from("takeuchi_records").select("id, kind, said_at, quote").in("kind", [...WORD_KINDS]).is("retired_at", null).or(ilikeOrOf("quote", kws)).order("said_at", { ascending: false }).limit(400);
    if (rc.error) throw new Error(`takeuchi_records: ${rc.error.message}`);
    const words = rankByOverlap((rc.data ?? []) as Array<{ id: number; kind: string; said_at: string; quote: string }>, (r) => r.quote, (r) => r.said_at, kws, K);
    console.log(`\n③ 竹内さんの過去の言葉（決め・指示・答え・打ち合わせ・訂正・記憶のうち語の重なる ${words.length}）`);
    for (const w of words) console.log(`  ・${day(w.row.said_at)} ${KIND_JA[w.row.kind] ?? w.row.kind}［${w.hit.join("・")}］${show(w.row.quote)}`);
    out.records = words.map((w) => ({ id: w.row.id, kind: w.row.kind, at: w.row.said_at, hit: w.hit }));

    // ④ 統括役の予想が外れた問い
    const oq = await sb.from("owner_questions").select("id, topic, question, answer, ai_verdict, owner_verdict, answered_at").like("owner_verdict", "外れ%").or(ilikeOrOf(["question", "topic"], kws)).order("answered_at", { ascending: false }).limit(200);
    if (oq.error) throw new Error(`owner_questions: ${oq.error.message}`);
    const misses = rankByOverlap((oq.data ?? []) as Array<{ id: string; topic: string | null; question: string; answer: string | null; ai_verdict: string | null; owner_verdict: string; answered_at: string | null }>, (r) => `${r.topic ?? ""} ${r.question}`, (r) => r.answered_at, kws, Math.min(K, 5));
    console.log(`\n④ 私の予想が外れた問い（語の重なる ${misses.length}）`);
    for (const m of misses) console.log(`  ・${m.row.id.slice(0, 8)} ${day(m.row.answered_at)} ${m.row.owner_verdict}｜問い: ${show(m.row.question, 60)}｜予想: ${show(m.row.ai_verdict, 50)}｜答え: ${show(m.row.answer, 50)}`);
    out.misses = misses.map((m) => ({ id: m.row.id.slice(0, 8), verdict: m.row.owner_verdict }));

    // ⑤ 台帳の重なり（開いている行）
    const wi = await sb.from("work_items").select("id, title, stage, owner, priority, parent_id, updated_at").not("stage", "in", "(done,dropped)").or(ilikeOrOf("title", kws)).order("updated_at", { ascending: false }).limit(400);
    if (wi.error) throw new Error(`work_items: ${wi.error.message}`);
    const items = rankByOverlap((wi.data ?? []) as Array<{ id: number; title: string; stage: string; owner: string | null; priority: number | null; parent_id: number | null; updated_at: string }>, (r) => r.title, (r) => r.updated_at, kws, K + 2);
    console.log(`\n⑤ 台帳の重なり（開いている行のうち語の重なる ${items.length}・新しい行を作る前にここへ足せないか見る）`);
    for (const it of items) console.log(`  ・#${it.row.id} ${it.row.stage}・${it.row.owner ?? "?"}・p${it.row.priority ?? "?"}${it.row.parent_id ? `・柱 #${it.row.parent_id}` : ""}［${it.hit.join("・")}］${oneLine(it.row.title, 80)}`);
    out.items = items.map((it) => ({ id: it.row.id, stage: it.row.stage, owner: it.row.owner, hit: it.hit }));
  }

  // ⑥ 伝える見出し
  console.log(`\n⑥ 竹内さんに伝える「最善の方法」（私の要約と書く・DB の数を添える）`);
  BEST_WAY_HEADINGS.forEach((h, i) => console.log(`  ${i + 1}. ${h}`));
  if (JSON_OUT) { writeFileSync(JSON_OUT, JSON.stringify(out, null, 1)); console.log(`\nJSON: ${JSON_OUT}`); }
}
main().catch((e) => { console.error(`⛔ ${(e as Error).message}`); process.exitCode = 1; });
