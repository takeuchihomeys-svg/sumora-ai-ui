// scripts/lib/exam-rag-store.ts — 試験の問題の札（exam-rag.ts）の置き場・埋め込み・設計知見（KB）の読み
//
// 2026-10-16 竹内「試験の問題を DB にためて RAG で選ぶ」: 表（exam_problem_index・exam_problem_kb_links）は竹内さんの OK まで作らない。
//   表が無い間は全部の作業ツリーで共有する置き場（<倉庫の根>/.claude/exam-cache/brain-exam-rag/・.gitignore）に同じ形で持つ。
//   表ができたら（select が通れば）表を読む・書く（止める: EXAM_RAG_STORE=local）。表の設計は scripts/exam-rag-migration.sql。
//   KB（system_design_thinking）は読むだけ（行・RPC match_design_thinking_exact）。書き込みは今まで通り kb-insert。
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { examCacheRoot, NEAR_INDEX_BUILT, NEAR_INDEX_DIR, nearIndexFile } from "./llm-cassette";
import { atomicWriteJson, updateJsonFile } from "./exam-shared-file";
import { cosine, prefixKeyOfBody, type ExamCard, type KbLink, type KbSnapshot, type Vec } from "./exam-rag";
import { readRowsUpTo } from "../../app/lib/read-all-rows";
import { safeSlice, stripBrokenSurrogates } from "../../app/lib/safe-slice";

export const RAG_DIR = join(examCacheRoot(), "brain-exam-rag");
export const CARDS_FILE = join(RAG_DIR, "cards.json");
export const LINKS_FILE = join(RAG_DIR, "kb-links.json");
export const KB_SNAPSHOT_FILE = join(RAG_DIR, "kb-snapshot.json");
export const PREFIX_FILE = join(RAG_DIR, "prefix.json");
export const PENDING_LINKS_FILE = join(RAG_DIR, "kb-links-pending.json");
export const CARD_TABLE = "exam_problem_index";
export const LINK_TABLE = "exam_problem_kb_links";

const readJson = <T,>(f: string, d: T): T => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return d; } };

/** 表を使うか（表があって EXAM_RAG_STORE が local でない）。1回だけ調べる */
let tableOk: boolean | null = null;
export async function useDbStore(sb: SupabaseClient | null, env: Record<string, string | undefined> = process.env): Promise<boolean> {
  if (!sb || String(env.EXAM_RAG_STORE ?? "").trim().toLowerCase() === "local") return false;
  if (tableOk != null) return tableOk;
  // 2026-10-16 確かめる人: 表は RLS で方針なし＝anon の select はエラー無しで 0 行を返す（表があるのに札が空に見え、書き込みは失敗する）。
  //   service role の鍵が無い時（手元の .env.local は anon だけ）は表に切り替えない＝手元の置き場
  if (!String(env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim()) { tableOk = false; return false; }
  const { error } = await sb.from(CARD_TABLE).select("id").limit(1);
  tableOk = !error;
  return tableOk;
}

// ─── 札 ─────────────────────────────────────────────────────────────────
type CardRow = { id: string; spec_hash: string; type: string; sub: string; tags: string[]; stage: string; words: string; answer: string; accept: string[]; parts: ExamCard["parts"]; conv_hash: string; added_at: string | null; source: string; embedding: string | number[] | null; embedding_hash: string | null };
const toCard = (r: CardRow): ExamCard => ({ id: r.id, specHash: r.spec_hash, type: r.type, sub: r.sub, tags: r.tags ?? [], stage: r.stage === "draft" ? "draft" : "brain", words: r.words, answer: r.answer, accept: r.accept ?? [], parts: r.parts ?? { files: [], actions: [] }, convHash: r.conv_hash, addedAt: r.added_at, source: r.source === "takeuchi_send" ? "takeuchi_send" : "spec", embedding: typeof r.embedding === "string" ? JSON.parse(r.embedding) as Vec : r.embedding, embeddingHash: r.embedding_hash });
const toRow = (c: ExamCard) => ({ id: c.id, spec_hash: c.specHash, type: c.type, sub: c.sub, tags: c.tags, stage: c.stage, words: c.words, answer: c.answer, accept: c.accept, parts: c.parts, conv_hash: c.convHash, added_at: c.addedAt, source: c.source, embedding: c.embedding ?? null, embedding_hash: c.embeddingHash ?? null, updated_at: new Date().toISOString() });

export async function loadCards(sb: SupabaseClient | null): Promise<Record<string, ExamCard>> {
  if (await useDbStore(sb)) {
    const out: Record<string, ExamCard> = {};
    for (let p = 0; p < 20; p++) {
      const { data, error } = await sb!.from(CARD_TABLE).select("*").order("id").range(p * 500, p * 500 + 499);
      if (error) throw new Error(`${CARD_TABLE}: ${error.message}`);
      for (const r of (data ?? []) as CardRow[]) out[r.id] = toCard(r);
      if ((data ?? []).length < 500) break;
    }
    // 2027-01-02 統括役: 表に書けなかった札は手元にだけある → 表に無い id は手元で補う（exam-near-resolve がこの答えを手元へ写す時にも消えない）
    for (const [id, c] of Object.entries(readJson<{ cards?: Record<string, ExamCard> }>(CARDS_FILE, {}).cards ?? {})) if (!out[id]) out[id] = c;
    return out;
  }
  return readJson<{ cards?: Record<string, ExamCard> }>(CARDS_FILE, {}).cards ?? {};
}
/** 束で書く（write は落ちた訳か null を返す）。束が落ちたら1行ずつ書き直し、落ちた行だけを返す＝1行の悪い札で後ろの束を全部落とさない。
 *  1束が1行も書けない時は表そのものが書けない＝残りは回さずに全部を落ちた行で返す（2027-01-02 統括役・目録が 12/25 から増えていなかった直し） */
export async function writeInBatches<T>(rows: T[], write: (part: T[]) => Promise<string | null>, size = 50): Promise<Array<{ row: T; why: string }>> {
  const failed: Array<{ row: T; why: string }> = [];
  for (let i = 0; i < rows.length; i += size) {
    const part = rows.slice(i, i + size);
    const err = await write(part);
    if (!err) continue;
    let ok = 0;
    for (const row of part) { const e = await write([row]); if (e) failed.push({ row, why: e }); else ok++; }
    if (!ok && part.length > 1) { for (const row of rows.slice(i + size)) failed.push({ row, why: err }); break; }
  }
  return failed;
}
const whyOf = (e: unknown): string => String(e instanceof Error ? e.message : (e as { message?: string } | null)?.message ?? e).slice(0, 160);
/** 書いた先と、表に書けなかった物（手元の置き場には入れてある）。呼ぶ側は failed が空でなければ 0 で終わらない */
export type SaveOut = { store: "db" | "local"; failed: Array<{ id: string; why: string }> };
export async function saveCards(sb: SupabaseClient | null, cards: ExamCard[]): Promise<SaveOut> {
  let rest = cards; const failed: SaveOut["failed"] = [];
  const db = await useDbStore(sb);
  if (db) {
    // 2026-10-16 確かめる人: 表への書き込みが失敗しても試験を止めない（手元の置き場に書く・次の読みで札が無い問題は安全側で入る）
    const bad = await writeInBatches(cards, async (part) => {
      try { const { error } = await sb!.from(CARD_TABLE).upsert(part.map(toRow), { onConflict: "id" }); return error ? whyOf(error) : null; } catch (e) { return whyOf(e); }
    });
    for (const b of bad) failed.push({ id: b.row.id, why: b.why });
    if (bad.length) console.warn(`表（${CARD_TABLE}）に書けない札 ${bad.length}/${cards.length} → 手元の置き場に書く: ${bad.slice(0, 5).map((b) => `${b.row.id}（${b.why.slice(0, 60)}）`).join("・")}`);
    rest = bad.map((b) => b.row);
  }
  if (rest.length) updateJsonFile<{ version: number; cards: Record<string, ExamCard> }>(CARDS_FILE, () => ({ version: 1, cards: {} }), (cur) => {
    const next = { ...cur.cards };
    for (const c of rest) next[c.id] = c;
    return { version: 1, cards: next };
  });
  return { store: db ? "db" : "local", failed };
}

// ─── 問題 ↔ 知見の紐付け ───────────────────────────────────────────────
/** 知見の題・決めた事を手元・結果に写す時の伏せ方（共通の伏せ字。KB の本文に残る会話の名前を写さない） */
export async function kbTextMask(): Promise<(s: string) => string> {
  const { maskForEmbedding } = await import("../../app/lib/pii-mask");
  return (s: string) => maskForEmbedding(s);
}
// 表には知見の文の写しを置かない（KB の本文に会話の名前が残っている行がある＝写すと増える）。題・決めた事は読む時に KB から引き、伏せてから持つ
type LinkRow = { problem_id: string; kb_id: string; kind: string; score: number; note: string | null; created_at: string; system_design_thinking?: { title: string; insight: string } | null };
export async function loadLinks(sb: SupabaseClient | null): Promise<Record<string, KbLink[]>> {
  if (await useDbStore(sb)) {
    const out: Record<string, KbLink[]> = {};
    // 2027-01-02 統括役: .limit(20000) は1回 1,000行で静かに切れていた（3,340行のうち 1,000行＝約200問だけが読めて、残りの問題は毎晩「つなぎが無い」と数えられていた）→ 頁で読む
    const { data, error } = await readRowsUpTo<LinkRow>((a, b) => sb!.from(LINK_TABLE).select("problem_id, kb_id, kind, score, note, created_at, system_design_thinking(title, insight)").order("problem_id").order("kb_id").range(a, b) as never, 40_000, true);
    if (error) throw new Error(`${LINK_TABLE}: ${error.message}`);
    const mask = await kbTextMask();
    for (const r of data) (out[r.problem_id] ??= []).push({ kbId: r.kb_id, kind: r.kind === "fixed" ? "fixed" : "auto", score: r.score, title: r.system_design_thinking?.title ? mask(r.system_design_thinking.title) : undefined, decided: r.system_design_thinking?.insight ? mask(r.system_design_thinking.insight).slice(0, 120) : undefined, note: r.note ?? undefined, at: r.created_at });
    return out;
  }
  return readJson<Record<string, KbLink[]>>(LINKS_FILE, {});
}
/** 問題ごとに紐付けを置き換える（change は今の紐付けを受けて次を返す）。
 *  2027-01-02 統括役: 1問で落ちても次の問題へ進む・先に書いてから余りを消す（書けなかった問題の前の紐付けは残る） */
export async function updateLinks(sb: SupabaseClient | null, change: (cur: Record<string, KbLink[]>) => Record<string, KbLink[]>): Promise<SaveOut> {
  if (await useDbStore(sb)) {
    const failed: SaveOut["failed"] = [];
    let cur: Record<string, KbLink[]>;
    try { cur = await loadLinks(sb); } catch (e) { const why = whyOf(e); console.warn(`紐付けの表を読めない → 手元の置き場に書く: ${why}`); updateJsonFile<Record<string, KbLink[]>>(LINKS_FILE, () => ({}), change); return { store: "local", failed: [{ id: "*", why }] }; }
    const next = change(cur);
    for (const [pid, ls] of Object.entries(next)) {
      if (JSON.stringify(cur[pid] ?? []) === JSON.stringify(ls)) continue;
      try {
        if (ls.length) {
          const up = await sb!.from(LINK_TABLE).upsert(ls.map((l) => ({ problem_id: pid, kb_id: l.kbId, kind: l.kind, score: l.score, note: l.note ? safeSlice(stripBrokenSurrogates(l.note), 200) : null, created_at: l.at })), { onConflict: "problem_id,kb_id" });
          if (up.error) throw up.error;
        }
        const q = sb!.from(LINK_TABLE).delete().eq("problem_id", pid);
        const del = await (ls.length ? q.not("kb_id", "in", `(${ls.map((l) => l.kbId).join(",")})`) : q);
        if (del.error) throw del.error;
      } catch (e) { failed.push({ id: pid, why: whyOf(e) }); }
    }
    if (failed.length) {
      console.warn(`紐付けの表（${LINK_TABLE}）に書けない問題 ${failed.length} → 手元の置き場に書く: ${failed.slice(0, 5).map((f) => `${f.id}（${f.why.slice(0, 60)}）`).join("・")}`);
      updateJsonFile<Record<string, KbLink[]>>(LINKS_FILE, () => ({}), (c) => ({ ...c, ...Object.fromEntries(failed.map((f) => [f.id, next[f.id] ?? []])) }));
    }
    return { store: "db", failed };
  }
  updateJsonFile<Record<string, KbLink[]>>(LINKS_FILE, () => ({}), change);
  return { store: "local", failed: [] };
}

// ─── 直して通った時の紐付けの控え（知見の id がまだ無い＝親が kb-insert する前は題で控え、次の --index で id に解く） ───
export type PendingLink = { problemId: string; kbRef: string; at: string; note?: string };
export function readPendingLinks(): PendingLink[] { return readJson<PendingLink[]>(PENDING_LINKS_FILE, []); }
export function addPendingLinks(ls: PendingLink[]): void { updateJsonFile<PendingLink[]>(PENDING_LINKS_FILE, () => [], (cur) => [...cur, ...ls]); }
export function writePendingLinks(ls: PendingLink[]): void { atomicWriteJson(PENDING_LINKS_FILE, ls, true); }

// ─── KB（読むだけ） ─────────────────────────────────────────────────────
export type KbRow = { id: string; title: string; insight: string; rationale: string | null; tags: string[] | null; created_at: string; updated_at?: string | null; retired_at?: string | null };
export async function loadKbRows(sb: SupabaseClient): Promise<KbRow[]> {
  const out: KbRow[] = [];
  for (let p = 0; p < 50; p++) {
    const { data, error } = await sb.from("system_design_thinking").select("id, title, insight, rationale, tags, created_at, updated_at").eq("is_current", true).order("created_at").range(p * 1000, p * 1000 + 999);
    if (error) throw new Error(`system_design_thinking: ${error.message}`);
    out.push(...((data ?? []) as KbRow[]));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}
/** 埋め込みの近い現行の知見（RPC・読むだけ） */
export async function matchKb(sb: SupabaseClient, v: Vec, k = 8): Promise<Array<{ id: string; similarity: number }>> {
  const { data, error } = await sb.rpc("match_design_thinking_exact", { query_embedding: v, match_count: k });
  if (error) throw new Error(`match_design_thinking_exact: ${error.message}`);
  return (data ?? []) as Array<{ id: string; similarity: number }>;
}
export async function kbEmbeddings(sb: SupabaseClient, ids: string[]): Promise<Map<string, Vec>> {
  const out = new Map<string, Vec>();
  for (let i = 0; i < ids.length; i += 50) {
    const { data, error } = await sb.from("system_design_thinking").select("id, embedding").in("id", ids.slice(i, i + 50));
    if (error) throw new Error(`system_design_thinking embedding: ${error.message}`);
    for (const r of (data ?? []) as Array<{ id: string; embedding: string | number[] | null }>) {
      const e = typeof r.embedding === "string" ? JSON.parse(r.embedding) as Vec : r.embedding;
      if (e?.length) out.set(r.id, e);
    }
  }
  return out;
}
export function readKbSnapshot(): KbSnapshot | null { return existsSync(KB_SNAPSHOT_FILE) ? readJson<KbSnapshot | null>(KB_SNAPSHOT_FILE, null) : null; }
export function writeKbSnapshot(s: KbSnapshot): void { atomicWriteJson(KB_SNAPSHOT_FILE, s); }
/** 新しい・変えた知見に近い問題（紐付けがまだ無い知見の分） */
export function nearProblemsOf(kbVec: Vec, cards: ExamCard[], k = 3, min = 0.35): Array<{ id: string; sim: number }> {
  return cards.filter((c) => c.embedding?.length).map((c) => ({ id: c.id, sim: cosine(kbVec, c.embedding!) })).filter((x) => x.sim >= min).sort((a, b) => b.sim - a.sim).slice(0, k);
}

// ─── 録音から: 問題ごとの前置きの印と、見た名札 ───────────────────────────
export type PrefixInfo = { prefix: string | null; actions: string[]; at: string };
/** 録音の置き場を一度読んで、問題ごとに「ブレインの前置きの印（一番新しい録音）」と「名札の一覧」を作る（onlySubs＝小分けを絞る・照らしの試し用） */
export function scanCassetteForProblems(dir: string, o: { onlySubs?: ReadonlySet<string> } = {}): Record<string, PrefixInfo> {
  const out: Record<string, PrefixInfo & { _at?: string }> = {};
  if (!existsSync(dir)) return out;
  for (const sub of readdirSync(dir)) {
    if (o.onlySubs && !o.onlySubs.has(sub)) continue;
    const d = join(dir, sub);
    try { if (!statSync(d).isDirectory()) continue; } catch { continue; }
    for (const f of readdirSync(d)) {
      if (!f.endsWith(".json")) continue;
      let e: { action: string | null; tag?: Record<string, string>; firstAt: string; normBody: string };
      try { e = JSON.parse(readFileSync(join(d, f), "utf8")); } catch { continue; }
      const pid = e.tag?.problem;
      if (!pid) continue;
      const cur = (out[pid] ??= { prefix: null, actions: [], at: "" });
      const a = e.action ?? "(名札なし)";
      if (!cur.actions.includes(a)) cur.actions.push(a);
      if (/^brain_(?:full|fresh)/.test(a) && e.firstAt > cur.at) { const k = prefixKeyOfBody(e.normBody); if (k) { cur.prefix = k; cur.at = e.firstAt; } }
    }
  }
  for (const v of Object.values(out)) v.actions.sort();
  return out;
}
/** 2026-12-25 作業員W2（#1688・#1623 の晩の1回目の前・LLM 0・DB 0）: 上の全部読みは録音を全部開いて JSON を読む。12/25 の置き場は約22万個・19GB
 *  （小分け1つ 約870個・75MB を2つ読んで 5.3秒＝256個で約11分）で、晩の段の上限 20分に迫り、録音が増えるたびに伸びる。
 *  名札ごとの索引（llm-cassette の _index/<名札の hash>.jsonl・{k 鍵, p 問題, at 初めて録った時}・12/09 から録るたびに足す・それより前は cassette-index-build が作った）で、
 *  問題ごとの名札は索引から、前置きの印は brain_full/fresh の新しい順に、印が取れるまでその録音だけを読む。
 *  全部読みと同じ答えにする所: ①今ある録音の鍵は小分けの名から（消えた録音の索引の行は使わない）②索引に無い録音（_index の前に録った・書けなかった・
 *  名札の名が確かめられない索引）はファイルを読む ③前置きの印＝印の取れる録音のうち初めて録った時が一番新しい物・同じ時は小分け→ファイルの名の順で先の物（全部読みの > と同じ）。
 *  索引が無い（_built.txt が無い）時は null＝呼ぶ側が全部読む。indexed＝索引で済んだ録音・read＝開いた録音 */
export function scanCassetteForProblemsIndexed(dir: string, o: { onlySubs?: ReadonlySet<string> } = {}): { out: Record<string, PrefixInfo>; indexed: number; read: number; keys: number } | null {
  const idxDir = join(dir, NEAR_INDEX_DIR);
  if (!existsSync(join(idxDir, NEAR_INDEX_BUILT))) return null;
  // ① 今ある録音の鍵（小分けの名だけ・中身は読まない）。順は全部読みと同じ（小分け→ファイル）
  const keys = new Map<string, string>();
  for (const sub of readdirSync(dir)) {
    if (sub === NEAR_INDEX_DIR || (o.onlySubs && !o.onlySubs.has(sub))) continue;
    const d = join(dir, sub);
    try { if (!statSync(d).isDirectory()) continue; } catch { continue; }
    for (const f of readdirSync(d)) if (f.endsWith(".json")) keys.set(f.slice(0, -5), sub);
  }
  const fileOf = (k: string) => join(dir, keys.get(k)!, `${k}.json`);
  type Entry = { action: string | null; tag?: Record<string, string>; firstAt: string; normBody: string };
  const readOne = (k: string): Entry | null => { try { return JSON.parse(readFileSync(fileOf(k), "utf8")) as Entry; } catch { return null; } };
  let read = 0;
  // ② 索引: 索引のファイルごとに行を読み、名札の名は今ある録音を1つ読んで hash が合うかで確かめる（合わない・読めない索引の鍵はファイルで読む）
  const ix = new Map<string, { p: string | null; at: string; action: string | null }>();
  for (const f of readdirSync(idxDir)) {
    if (!f.endsWith(".jsonl")) continue;
    const lines: Array<{ k: string; p: string | null; at: string | null }> = [];
    for (const l of readFileSync(join(idxDir, f), "utf8").split("\n")) {
      if (!l) continue;
      try { const x = JSON.parse(l) as { k?: unknown; p?: unknown; at?: unknown }; if (typeof x.k === "string" && keys.has(x.k)) lines.push({ k: x.k, p: typeof x.p === "string" ? x.p : null, at: typeof x.at === "string" ? x.at : null }); } catch { /* 書きかけの行 */ }
    }
    let action: string | null | undefined;
    for (const l of lines.slice(0, 50)) {
      const e = readOne(l.k); read++;
      if (e && nearIndexFile(dir, e.action) === join(idxDir, f)) { action = e.action ?? null; break; }
    }
    if (action === undefined) continue;
    for (const l of lines) if (!ix.has(l.k)) ix.set(l.k, { p: l.p, at: l.at ?? "", action });
  }
  // ③ 問題ごとの名札（索引か、索引に無い録音はファイル）と、前置きの印の候補（brain_full/fresh）
  const out: Record<string, PrefixInfo> = {};
  const cands = new Map<string, Array<{ k: string; at: string }>>();
  const add = (pid: string, action: string | null, k: string, at: string) => {
    const cur = (out[pid] ??= { prefix: null, actions: [], at: "" });
    const a = action ?? "(名札なし)";
    if (!cur.actions.includes(a)) cur.actions.push(a);
    if (/^brain_(?:full|fresh)/.test(a)) { const xs = cands.get(pid) ?? []; xs.push({ k, at }); cands.set(pid, xs); }
  };
  let indexed = 0;
  for (const k of keys.keys()) {
    const x = ix.get(k);
    if (x) { indexed++; if (x.p) add(x.p, x.action, k, x.at); continue; }
    const e = readOne(k); read++;
    const pid = e?.tag?.problem;
    if (e && pid) add(pid, e.action ?? null, k, e.firstAt);
  }
  for (const [pid, xs] of cands) {
    const sorted = [...xs].sort((a, b) => (a.at === b.at ? 0 : a.at < b.at ? 1 : -1)); // 新しい順・同じ時は元の順（安定）
    for (const c of sorted) {
      if (!(c.at > "")) break;
      const e = readOne(c.k); read++;
      const pk = e ? prefixKeyOfBody(e.normBody) : null;
      if (pk) { out[pid].prefix = pk; out[pid].at = c.at; break; }
    }
  }
  for (const v of Object.values(out)) v.actions.sort();
  return { out, indexed, read, keys: keys.size };
}
export function readPrefixes(): Record<string, PrefixInfo> { return readJson<Record<string, PrefixInfo>>(PREFIX_FILE, {}); }
export function writePrefixes(m: Record<string, PrefixInfo>): void { atomicWriteJson(PREFIX_FILE, m); }
