// scripts/owner-questions.ts — 竹内さんへの質問の台帳（owner_questions）と、ブレインの分からない事（brain_unknowns）を見る・答えを入れる
//   2026-10-22 竹内さんの決定（設計知見 395e0064）: 確認事項は全部まとめて聞く → 答えを設計知見とブレインに入れる → 試験で確かめる。
//
//   npx tsx --env-file=.env.local scripts/owner-questions.ts --open                 … 未回答の質問を話題ごと・推奨つきで並べる（gold・judge は数だけ）
//   npx tsx --env-file=.env.local scripts/owner-questions.ts --answer <id> "<答え>"  … 答えを入れる。普通の質問は設計知見（P1・札 竹内さんの決定）も作り、問いの台帳の行（無ければ出どころの #N）の kb_ids に結ぶ（--dry で書かずに見るだけ・答え済みには入れない）
//                                                                                     judge_check は答えを same/partial/different（同じ/一部同じ/違う も可）で
//   npx tsx --env-file=.env.local scripts/owner-questions.ts --link-answered [--apply] … 答え済みの決めのうち台帳の kb_ids に無い物を、--answer と同じ結ぶ先に結ぶ（既定は見るだけ・退役した決めは数だけ）
//   npx tsx --env-file=.env.local scripts/owner-questions.ts --obsolete <id> "<理由>" … 不要にする
//   npx tsx --env-file=.env.local scripts/owner-questions.ts --gold | --judge         … 正解を決めてもらう番・AI の判定の比べの一覧
//   npx tsx --env-file=.env.local scripts/owner-questions.ts --unknowns [--limit=20]  … ブレインの分からない事（多い順）
//   npx tsx --env-file=.env.local scripts/owner-questions.ts --collect-exam [--dry]   … 試験の外れの理由（手元の reasons-latest.json）を brain_unknowns に足す（同じ回は二重に足さない）
//   <id> は先頭8字でよい。書くのはサーバーの鍵（RLS 有効の表）。LINE には何も送らない。
import { createClient } from "@supabase/supabase-js";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderOpenQuestions, kbRowForAnswer, optionsOf, VERDICT_JA, ledgerIdsOfSourceRef, withKbId, type OwnerQuestion } from "../app/lib/owner-questions";
import { aggregateUnknowns, unknownsFromExamReasons, UNKNOWN_KIND_JA, type UnknownKind } from "../app/lib/brain-unknowns";
import { upsertUnknowns } from "../app/lib/brain-unknowns-server";
import { embedKbRows } from "../app/lib/design-knowledge-rag-server";
import { normalizeTags } from "../app/lib/design-knowledge-priority";
import { entrySceneTags } from "./lib/kb-scene-estimate";
import { mojibakeFields } from "../app/lib/design-knowledge-curation";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
if (!url || !key) { console.error("SUPABASE_SERVICE_ROLE_KEY が要ります（表は RLS 有効・公開キーでは読めない）"); process.exit(1); }
const sb = createClient(url, key);
const argv = process.argv.slice(2);
const has = (f: string) => argv.includes(`--${f}`);
const arg = (f: string, d = "") => argv.find((a) => a.startsWith(`--${f}=`))?.slice(f.length + 3) ?? d;
const after = (f: string) => { const i = argv.indexOf(`--${f}`); return i < 0 ? [] : argv.slice(i + 1).filter((a) => !a.startsWith("--")); };

async function findOne(idPrefix: string): Promise<OwnerQuestion> {
  const p = idPrefix.trim().toLowerCase();
  if (!/^[0-9a-f-]{4,36}$/.test(p)) throw new Error(`id の形が違う: ${idPrefix}`);
  const { data, error } = await sb.from("owner_questions").select("*");
  if (error) throw new Error(error.message);
  const hits = ((data ?? []) as OwnerQuestion[]).filter((r) => r.id.startsWith(p));
  if (hits.length !== 1) throw new Error(hits.length ? `id が ${hits.length} 件に当たる（もっと長く）: ${p}` : `id が無い: ${p}`);
  return hits[0];
}

async function allRows(): Promise<OwnerQuestion[]> {
  const { data, error } = await sb.from("owner_questions").select("*").order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as OwnerQuestion[];
}

async function insertKb(row: Record<string, unknown>): Promise<string> {
  row.tags = normalizeTags(row.tags as string[]).tags;
  // 2026-12-25 作業員W1（台帳 #506 ①入口の根）: 答えの決め（P1）にも場面の札（kb-insert と同じ表＝題の型・題の AIX の名・機能の札）。
  //   前は札を1つも足さずに入っていた（12/25 の本番: 札なしの返信・AIX の決まり 180行のうち札「質問の台帳」の 10行がこの入口）
  { const es = entrySceneTags({ title: String(row.title), tags: row.tags as string[], priority: Number(row.priority ?? 1) }); if (es.add.length) row.tags = [...(row.tags as string[]), ...es.add]; }
  const mb = mojibakeFields(row as Parameters<typeof mojibakeFields>[0]);
  if (mb.length) throw new Error(`文字化けしています（${mb.join("・")}）`);
  const { data, error } = await sb.from("system_design_thinking").insert([row]).select("id");
  if (error) throw new Error(`設計知見の INSERT 失敗: ${error.message}`);
  const id = String((data as Array<{ id: string }>)[0].id);
  try { await embedKbRows(sb, { dry: false, ids: [id] }); } catch (e) { console.warn("  埋め込みに失敗（週の整理で埋める）:", e instanceof Error ? e.message : e); }
  // 2026-12-24 作業員W1（台帳 #1636 ①）: 答えの決め（P1）も決めの木へ（前は親なしで入り、新しい決めほど木の外に落ちていた）。
  //   KB_TREE_ATTACH（既定 dry＝案を出すだけ・on で付ける）。票が割れた時は付けずに要確認（memory/rules_digest_review.md）
  try {
    const { attachNewRows } = await import("./lib/kb-tree-attach-server");
    const ta = await attachNewRows(sb, [id], "owner-questions");
    for (const l of ta.lines) console.log(l);
    if (ta.review.length) appendFileSync("memory/rules_digest_review.md", `\n\n## 決めの木の要確認（owner-questions・${new Date().toISOString().slice(0, 10)}）\n${ta.review.join("\n")}\n`, "utf8");
  } catch (e) { console.warn("  🌳 決めの木の付けに失敗（INSERT は済み）:", e instanceof Error ? e.message : e); }
  return id;
}

type LedgerLinkRow = { id: number; stage: string | null; kb_ids: string[] | null };

/** 2026-12-31 統括役（KB 5b0ed51c・流れの点検 decision_floating）: 答えの設計知見を結ぶ台帳の行。
 *  ①問いを持つ台帳の行（work_items.owner_question_uuid）②無ければ出どころの字の #N のうち台帳にあって dropped でない最初の行 */
async function ledgerRowsForQuestion(q: Pick<OwnerQuestion, "id" | "source_ref">): Promise<LedgerLinkRow[]> {
  const { data, error } = await sb.from("work_items").select("id,stage,kb_ids").eq("owner_question_uuid", q.id).neq("stage", "dropped").order("id");
  if (error) throw new Error(`台帳の読み: ${error.message}`);
  if ((data ?? []).length) return data as LedgerLinkRow[];
  for (const n of ledgerIdsOfSourceRef(q.source_ref)) {
    const r = await sb.from("work_items").select("id,stage,kb_ids").eq("id", n).neq("stage", "dropped").maybeSingle();
    if (r.error) throw new Error(`台帳の読み: ${r.error.message}`);
    if (r.data) return [r.data as LedgerLinkRow];
  }
  return [];
}

/** 台帳の行の kb_ids に決めの id（頭8字）を足す（もう有れば書かない） */
async function linkKbToLedger(rows: LedgerLinkRow[], kbId: string): Promise<string[]> {
  const done: string[] = [];
  for (const r of rows) {
    const next = withKbId(r.kb_ids, kbId);
    if (next.length === (r.kb_ids ?? []).length) { done.push(`#${r.id}（もう結んである）`); continue; }
    const { error } = await sb.from("work_items").update({ kb_ids: next, updated_at: new Date().toISOString() }).eq("id", r.id);
    if (error) throw new Error(`台帳 #${r.id} の kb_ids: ${error.message}`);
    done.push(`#${r.id}`);
  }
  return done;
}

const NO_LEDGER_ROW_HINT = "台帳の行が見つかりません＝始めの表示と流れの点検の「台帳の行が無い決め」に出ます（作る物がある→柱の子に行を作り kb_ids に決めの id／作る物の無い決まり→設計知見の札「決まりだけ」）";

const VERDICT_IN: Record<string, string> = { same: "same", partial: "partial", different: "different", 同じ: "same", 一部同じ: "partial", 違う: "different" };

async function main() {
  if (has("open")) {
    console.log(renderOpenQuestions(await allRows()));
    return;
  }
  if (has("answer")) {
    const [id, ...rest] = after("answer");
    const answer = rest.join(" ").trim();
    if (!id || !answer) throw new Error('使い方: --answer <id> "<答え>"');
    const q = await findOne(id);
    if (q.status !== "open") throw new Error(`この質問は ${q.status}（答え済み・不要）です。設計知見を二重に作らないため止めます: ${q.id.slice(0, 8)}`);
    const now = new Date().toISOString();
    const patch: Record<string, unknown> = { status: "answered", answer, answered_at: now, updated_at: now };
    if (q.kind === "judge_check") {
      const v = VERDICT_IN[answer.split(/[\s（(]/)[0]];
      if (!v) throw new Error("judge_check の答えは same / partial / different（同じ・一部同じ・違う）で始める");
      patch.owner_verdict = v;
    } else if (q.kind === "gold") {
      patch.owner_verdict = answer;
    }
    if (has("dry")) {
      // 書かずに、入る物だけ見せる
      if (q.kind === "question") {
        const kb = kbRowForAnswer(q, answer, now); kb.tags = normalizeTags(kb.tags as string[]).tags; console.log("設計知見に入る行（dry）:", JSON.stringify(kb, null, 2));
        const rows = await ledgerRowsForQuestion(q);
        console.log(rows.length ? `台帳に結ぶ先（dry）: ${rows.map((r) => `#${r.id}`).join("・")}` : `台帳に結ぶ先（dry）: なし — ${NO_LEDGER_ROW_HINT}`);
      }
      console.log(`台帳の更新（dry・書いていません）: ${q.id.slice(0, 8)}（${q.kind}）`, JSON.stringify(patch));
      return;
    }
    if (q.kind === "question") {
      patch.kb_id = await insertKb(kbRowForAnswer(q, answer, now));
      console.log(`設計知見を作りました: ${String(patch.kb_id).slice(0, 8)}`);
    }
    const { error } = await sb.from("owner_questions").update(patch).eq("id", q.id);
    if (error) throw new Error(error.message);
    console.log(`答えを入れました: ${q.id.slice(0, 8)}（${q.kind}）${q.question.slice(0, 60)} → ${answer}`);
    // 2026-12-31 統括役: 決めを台帳の行に結ぶ（前は結ばず、出どころの行に答えの1行が有っても「台帳の行が無い決め」に出た）。結べなくても答えは入っている
    if (q.kind === "question" && patch.kb_id) {
      try {
        const rows = await ledgerRowsForQuestion(q);
        if (rows.length) console.log(`台帳 ${(await linkKbToLedger(rows, String(patch.kb_id))).join("・")} の kb_ids に決め ${String(patch.kb_id).slice(0, 8)} を結びました`);
        else console.warn(`⚠ ${NO_LEDGER_ROW_HINT}`);
      } catch (e) { console.warn(`⚠ 台帳に結べませんでした（答えと設計知見は入っています）: ${e instanceof Error ? e.message : e}`); }
    }
    return;
  }
  if (has("link-answered")) {
    // 2026-12-31 統括役: 前の --answer は台帳に結ばなかった。答え済みで設計知見のある問いのうち、決めの id がどの台帳の行（dropped 以外）の kb_ids にも無い物を
    //   --answer と同じ結ぶ先に結ぶ（--apply の時だけ書く・退役した決めは数だけ・結ぶ先の無い物は一覧に出す）
    const apply = has("apply");
    const qs = (await allRows()).filter((r) => r.kind === "question" && r.status === "answered" && r.kb_id);
    const linked = new Set<string>();
    for (let off = 0; off < 50_000; off += 1000) {
      const { data, error } = await sb.from("work_items").select("kb_ids").neq("stage", "dropped").not("kb_ids", "is", null).order("id").range(off, off + 999);
      if (error) throw new Error(error.message);
      for (const w of (data ?? []) as Array<{ kb_ids: string[] | null }>) for (const k of w.kb_ids ?? []) linked.add(String(k).trim().slice(0, 8).toLowerCase());
      if ((data ?? []).length < 1000) break;
    }
    const ids = qs.map((r) => String(r.kb_id));
    const cur = new Set<string>();
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await sb.from("system_design_thinking").select("id").in("id", ids.slice(i, i + 200)).eq("is_current", true);
      if (error) throw new Error(error.message);
      for (const d of (data ?? []) as Array<{ id: string }>) cur.add(String(d.id));
    }
    let retired = 0, linkedNow = 0, none = 0;
    for (const q of qs) {
      const k8 = String(q.kb_id).slice(0, 8).toLowerCase();
      if (linked.has(k8)) continue;
      if (!cur.has(String(q.kb_id))) { retired++; continue; }
      const rows = await ledgerRowsForQuestion(q);
      if (!rows.length) { none++; console.log(`- 結ぶ先なし: 問い ${q.id.slice(0, 8)}・決め ${k8}（出どころ ${String(q.source_ref ?? "なし").slice(0, 40)}）`); continue; }
      const to = apply ? (await linkKbToLedger(rows, String(q.kb_id))).join("・") : rows.map((r) => `#${r.id}`).join("・");
      linkedNow++;
      console.log(`- ${apply ? "結んだ" : "結ぶ（dry）"}: 問い ${q.id.slice(0, 8)}・決め ${k8} → 台帳 ${to}`);
    }
    console.log(`答え済みの決め ${qs.length}本のうち台帳に結ばれていない物: ${apply ? "結んだ" : "結べる"} ${linkedNow}・結ぶ先なし ${none}・退役した決め ${retired}（数だけ）${apply ? "" : "（--apply で書く）"}`);
    return;
  }
  if (has("obsolete")) {
    const [id, ...rest] = after("obsolete");
    if (!id) throw new Error('使い方: --obsolete <id> "<理由>"');
    const q = await findOne(id);
    const now = new Date().toISOString();
    const { error } = await sb.from("owner_questions").update({ status: "obsolete", answer: rest.join(" ").trim() || "不要", answered_at: now, updated_at: now }).eq("id", q.id);
    if (error) throw new Error(error.message);
    console.log(`不要にしました: ${q.id.slice(0, 8)} ${q.question.slice(0, 60)}`);
    return;
  }
  if (has("gold") || has("judge")) {
    const kind = has("gold") ? "gold" : "judge_check";
    const rows = (await allRows()).filter((r) => r.kind === kind && r.status === "open");
    console.log(`${kind === "gold" ? "正解を決めてもらう番" : "AI の判定の比べ"}（未回答 ${rows.length}件）`);
    rows.forEach((r, i) => {
      const ref = r.ref_exam_qid ? `試験 ${r.ref_exam_qid}` : r.ref_watch_turn_id ? `見張りの番 #${r.ref_watch_turn_id}` : "";
      const ai = r.ai_verdict ? `・AI の判定: ${VERDICT_JA[r.ai_verdict] ?? r.ai_verdict}` : "";
      console.log(`${i + 1}. ${r.question}（${ref}${ai}）`);
      const opts = optionsOf(r);
      if (opts.length) console.log(`   選択: ${opts.join(" ／ ")}`);
      if (r.recommended) console.log(`   → オススメ: ${r.recommended}`);
      console.log(`   [id ${r.id.slice(0, 8)}]`);
    });
    return;
  }
  if (has("unknowns")) {
    const limit = Math.max(1, Number(arg("limit", "20")) || 20);
    const { data, error } = await sb.from("brain_unknowns").select("kind, key, label, count, last_at, linked_question_id").order("count", { ascending: false }).limit(limit);
    if (error) throw new Error(error.message);
    console.log("ブレインの分からない事（多い順）");
    for (const r of (data ?? []) as Array<{ kind: UnknownKind; key: string; label: string | null; count: number; last_at: string; linked_question_id: string | null }>) {
      console.log(`- [${UNKNOWN_KIND_JA[r.kind] ?? r.kind}] ${r.label ?? r.key}: ${r.count}件（最後 ${r.last_at.slice(0, 10)}）${r.linked_question_id ? `・質問 ${r.linked_question_id.slice(0, 8)}` : ""}`);
    }
    return;
  }
  if (has("collect-exam")) {
    const dir = join(process.cwd(), ".claude", "exam-cache", "exam-brain", "conductor");
    const file = [join(dir, "reasons-latest.json"), join(process.cwd(), "..", "..", "..", ".claude", "exam-cache", "exam-brain", "conductor", "reasons-latest.json")].find((p) => existsSync(p));
    if (!file) { console.log("試験の外れの理由のファイルが無い（reasons-latest.json）"); return; }
    const rec = JSON.parse(readFileSync(file, "utf8")) as { label?: string; reasons?: Array<{ id: string; kind: string }> };
    // 同じ回（label）を二重に足さない: 既にその label を例に持つ型があれば止める
    const { data } = await sb.from("brain_unknowns").select("sample_ref").eq("kind", "exam_miss_type");
    const done = ((data ?? []) as Array<{ sample_ref: Array<{ exam_label?: string }> | null }>).some((r) => (r.sample_ref ?? []).some((s) => s.exam_label === rec.label));
    if (done) { console.log(`この回（${rec.label}）は足し済み`); return; }
    const aggs = aggregateUnknowns(unknownsFromExamReasons(rec));
    console.log(`試験 ${rec.label}: ${aggs.map((a) => `${a.key} ${a.n}`).join("・") || "外れの理由なし"}`);
    if (has("dry")) return;
    const r = await upsertUnknowns(sb, aggs);
    console.log(`brain_unknowns に足しました: ${r.rows}行・${r.hits}件`);
    return;
  }
  console.log(readFileSync(__filename, "utf8").split("\n").filter((l) => l.startsWith("//")).join("\n"));
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
