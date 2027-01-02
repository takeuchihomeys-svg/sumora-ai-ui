// scripts/lib/st2-brain-load.ts — 第2の竹内のブレイン v2 の材料を DB から読む（読むだけ・LLM 0・埋め込み 0）
//
// 2027-01-02 作業員W1（台帳 #2235・統括役 01/02 の形と意見4つ）。組み立ては scripts/lib/st2-brain.ts（純関数）。
// 理解の書面（CLAUDE.md 8）:
//   ① 形: 順に行う手（頭の3つを読む → 近さの表の竹内さんの番を全部読む → 送信の時刻と約束の種類 → 問題ごとにその番の行を結ぶ → 近い番と近い決めの RPC → 文を読む → 後ろを組む）。
//      分かれ道は1つ: その番の行が結べない問題は近い番・近い決めを空にする（新しく埋め込まない・数に出す）。
//   ② 前提: 頭＝P0（system_design_thinking の priority 0）・考え（takeuchi_thoughts のお客様の番の物＝work の絞り・退役を外す）・AIX-META（aix_registry の今の行）。
//      SQL は統括役の scripts/exam-pick.ts 131〜135行の写し（考えには work の絞りを足す＝表を読む台本の見張りが止める）。
//      問いのベクトル＝その番の近さの表の行（conductor_turn_vectors の embedding_v2＝状況の文だけ・答えは入っていない）。
//        問題の埋め込み（exam_problem_index）は「正解: 竹内さんの文」を入れて埋めている＝使わない（意見1）。
//      結び方＝scripts/exam-near-resolve.ts と同じ（会話・竹内さん・時刻の前後15分の行 → exam-near-origin.pickOriginRow の10分以内で一番近い・埋め込みのある物）。
//      近い番＝本番と同じ RPC match_conductor_focus（p_before＝その番の時刻・同じ会話は外す・竹内さんだけ）。答え（竹内さんの送信）の時刻が
//        その番より後の行は使わない（knownAt＝messages.created_at・先を見ない門 assertPriorOnly が見る）。1会話1つ（違う場面を見せる）。
//      近い決め＝match_design_thinking_exact（同じ埋め込みの空間）→ 決めの行（P1 か札「竹内さんの決定」・P0 は頭にあるので外す）で、その番より前に作った物だけ。
//      場面の割合＝近さの表の竹内さんの番（同じ場面・送信がその番より前）と、前の日付の竹内さんの問題の正解（呼ぶ側が渡す）。
//        数えるのは本線（お客様の発言への一手）の行だけ（2027-01-02 統括役・夜の束の名簿で落ちた所）。追客・ほかのスタッフの後の行（turn-row-kind の A3）が
//        表に入っても、割合・その番の行・送信の時刻の数は1つも変わらない（数だけ材料の1行の後ろに出す・今の表は A3 0行）。
//      立っている AIX＝AIX要対応の記録（aix_action_items・問題の会話だけ）をその番の時刻で切った物（st2-brain.openAixAt）。直前のこちらの返信の約束の種類は
//        会話の文から（staffActsOf → replyCodesOf）。記録が始まる前の番は行を出さない（統括役 01/02 19時台の条件 (a)〜(c)）。
//   ③ 入れ物: 1,000行切れ＝大きな表は range で頁を読む（readRowsUpTo）・messages は id の束ごとに limit。返信の番の約束の種類は竹内さんの送った文から読む
//      （customer-sim-shadow.staffActsOf → realmiss-table.replyCodesOf＝晩の表の数え方と同じ網）。文そのものは外に出さない。
//   ④ 言い直し: 「その番の状況の文のベクトルで、竹内さんが前に送った近い番と決めを引き、その番より後に分かった物は1つも入れない」
// テスト: scripts/lib/__tests__/st2-brain-load.test.ts（偽の DB・値はすべて作った物）
import type { SupabaseClient } from "@supabase/supabase-js";
import { readRowsUpTo } from "../../app/lib/read-all-rows";
import { staffActsOf } from "../../app/lib/customer-sim-shadow";
import { ST2_NOT_WORK_CS } from "./second-takeuchi-thoughts";
import { pickOriginRow } from "./exam-near-origin";
import { afterOf, didOf, gistOf, type TurnActualLite } from "./pick-st2";
import { replyCodesOf } from "./realmiss-table";
import { TURN_ROW_JSON_PATH, TURN_ROW_SELECT, a3CountsOf, a3NoteOf, splitTurnRows, withoutTurn, type A3Counts } from "./turn-row-kind";
import { prevStaffOf, priorOnly, sceneOfSub, type St2Problem } from "./st2-move-predict";
import {
  codeOfTurn, distOf, emptyDist, openAixAt, ST2_BRAIN_KB_N, ST2_BRAIN_LIKE_N,
  type St2AixItemRow, type St2BrainHead, type St2BrainTail, type St2LikeTurn, type St2NearDecision, type St2OriginIn,
} from "./st2-brain";

export const ST2_BRAIN_CANDIDATES = 30;
/** 近い決めの候補（今の決めの全部から近い順・その番より前に作った決めだけ残すので多めに引く＝01/02 の実測 80 では 6つに届かない番が多かった） */
export const ST2_BRAIN_KB_FETCH = 300;
export const ST2_BRAIN_MAX_DISTANCE = 0.45;
const CHUNK = 100, EMB_CHUNK = 40, READ_MAX = 20_000, JOIN_WINDOW_MIN = 15, JOIN_PICK_MIN = 10;
const DECISION_TAG = "竹内さんの決定";

export type St2BrainHeadLoad = { head: St2BrainHead; thoughtIds: Set<string>; thoughtKbFull: Set<string>; evidenceIds: number[] };

async function inChunks<T>(ids: ReadonlyArray<string | number>, size: number, read: (chunk: Array<string | number>) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += size) {
    const { data, error } = await read(ids.slice(i, i + size));
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
  }
  return out;
}
const lc = (s: unknown) => String(s ?? "").trim().toLowerCase();
const uuidOfKey = (k: string) => lc(k).replace(/^msg:/, "");
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 頭の3つ（P0・お客様の番の考え・AIX-META）。どれかが読めなければ投げる（欠けた頭で呼ばない） */
export async function loadBrainHead(sb: SupabaseClient): Promise<St2BrainHeadLoad> {
  const [p0, th, aix] = await Promise.all([
    sb.from("system_design_thinking").select("id, title, insight").eq("is_current", true).eq("priority", 0).limit(500),
    sb.from("takeuchi_thoughts").select("id, name, statement, when_yes, when_no, kb_ids, evidence_record_ids").is("retired_by", null).not("scenes", "cs", ST2_NOT_WORK_CS).limit(500),
    sb.from("aix_registry").select("key, button, picker_label, meaning, when_use, boundary").eq("is_current", true).limit(500),
  ]);
  for (const [name, r] of [["P0 の決め", p0], ["考え", th], ["AIX-META", aix]] as const) if (r.error) throw new Error(`頭の ${name} が読めない: ${r.error.message}`);
  type ThRow = { id: string; name: string; statement: string; when_yes: string | null; when_no: string | null; kb_ids: string[] | null; evidence_record_ids: number[] | null };
  const thoughts = (th.data ?? []) as ThRow[];
  return {
    head: {
      p0: ((p0.data ?? []) as Array<{ id: string; title: string | null; insight: string | null }>).map((x) => ({ id: x.id, title: x.title ?? "", insight: x.insight ?? "" })),
      thoughts: thoughts.map((t) => ({ id: t.id, name: t.name, statement: t.statement, when_yes: t.when_yes, when_no: t.when_no })),
      aix: (aix.data ?? []) as St2BrainHead["aix"],
    },
    thoughtIds: new Set(thoughts.map((t) => t.id)),
    thoughtKbFull: new Set(thoughts.flatMap((t) => (t.kb_ids ?? []).map(lc))),
    evidenceIds: [...new Set(thoughts.flatMap((t) => (t.evidence_record_ids ?? []).map(Number)).filter((x) => Number.isFinite(x)))].sort((a, b) => a - b),
  };
}

/** 考えの元の番の材料（根拠の記録 → 問い → 問題の id・番）。answerKb8 は書き手の札から呼ぶ側が渡す */
export async function loadOriginIn(sb: SupabaseClient, h: St2BrainHeadLoad, answerKb8: ReadonlyMap<string, ReadonlyArray<string>>): Promise<St2OriginIn & { stat: { evidence: number; oq: number; kb: number; qids: number; watch: number } }> {
  const rec = h.evidenceIds.length ? await inChunks<{ id: number; origin_ref: string | null }>(h.evidenceIds, CHUNK, (c) => sb.from("takeuchi_records").select("id, origin_ref").in("id", c as number[]).limit(CHUNK)) : [];
  const oq = new Set<string>(), kb = new Set<string>(h.thoughtKbFull);
  for (const r of rec) { const m = /^(kb|oq):([0-9a-f-]{36})$/i.exec(String(r.origin_ref ?? "")); if (m) (m[1].toLowerCase() === "kb" ? kb : oq).add(m[2].toLowerCase()); }
  type Q = { id: string; kb_id: string | null; ref_exam_qid: string | null; ref_watch_turn_id: number | null };
  const qs: Q[] = [
    ...(oq.size ? await inChunks<Q>([...oq], CHUNK, (c) => sb.from("owner_questions").select("id, kb_id, ref_exam_qid, ref_watch_turn_id").in("id", c as string[]).limit(CHUNK)) : []),
    ...(kb.size ? await inChunks<Q>([...kb], CHUNK, (c) => sb.from("owner_questions").select("id, kb_id, ref_exam_qid, ref_watch_turn_id").in("kb_id", c as string[]).limit(500)) : []),
  ];
  const qids = new Set(qs.map((q) => String(q.ref_exam_qid ?? "").trim()).filter((x) => /^q\d+$/.test(x)));
  const wids = [...new Set(qs.map((q) => Number(q.ref_watch_turn_id)).filter((x) => Number.isFinite(x) && x > 0))];
  const wt = wids.length ? await inChunks<{ id: number; conversation_id: string | null; customer_turn_at: string | null }>(wids, CHUNK, (c) => sb.from("line_watch_turns").select("id, conversation_id, customer_turn_at").in("id", c as number[]).limit(CHUNK)) : [];
  return {
    thoughtIds: h.thoughtIds, thoughtKb8: new Set([...kb].map((x) => x.slice(0, 8))), qids,
    watchTurns: wt.filter((w) => w.conversation_id && w.customer_turn_at).map((w) => ({ conv: lc(w.conversation_id), at: String(w.customer_turn_at) })),
    answerKb8,
    stat: { evidence: rec.length, oq: oq.size, kb: kb.size, qids: qids.size, watch: wt.length },
  };
}

type TurnRow = { source_key: string; conversation_id: string | null; scene: string | null; turn_at: string; actual: TurnActualLite; focus: string | null; next_customer_kind: string | null; next_at: string | null };
type Hit = { source_key: string; distance: number };
export type St2BrainLoadOpts = { likeN?: number; kbN?: number; candidates?: number; kbFetch?: number; maxDistance?: number; concurrency?: number };
export type St2BrainLoadStat = {
  problems: number; turnRows: number; sendTimes: number; replyCoded: number; joined: number; noJoin: number; rpcErrors: number; kbErrors: number;
  likeTotal: number; likeAfterDropped: number; kbTotal: number; kbAfterDropped: number; withLike: number; withKb: number;
  /** 立っている AIX の行: 記録の行数・記録の始まり・行が出た番（うち立っている物あり）・記録の前で出さない番 */
  aixRows?: number; aixRecordStart?: string | null; aixLine?: number; aixOpenTurns?: number; aixNoRecord?: number;
  /** 本線でない行（追客・ほかのスタッフの後・読めない）の数。数えに入れない */
  a3?: A3Counts;
};

/** 直前のこちらの返信（AIX でない通）の約束の種類（2段:…）。会話の文から読む＝その番より前の事実 */
export function prevPromiseOf(p: Pick<St2Problem, "context">): string[] {
  const prev = prevStaffOf(p.context);
  if (!prev || prev.aix || !String(prev.t ?? "").trim()) return [];
  return replyCodesOf(staffActsOf(String(prev.t))).filter((c) => c.startsWith("2段:"));
}

/**
 * 問題ごとの後ろ（近い番・近い決め・場面の割合）。examGold＝場面の割合の「竹内さんの問題の正解」を数える金の問題（前の日付の物だけを数える）。
 *   RPC は問題ごとに2つ（近い番・近い決め）。落ちた問題はその部分を空にして数える（止めない）
 */
export async function loadBrainTails(sb: SupabaseClient, problems: ReadonlyArray<St2Problem>, examGold: ReadonlyArray<St2Problem>, o: St2BrainLoadOpts = {}): Promise<{ tails: Map<string, St2BrainTail>; stat: St2BrainLoadStat }> {
  const likeN = o.likeN ?? ST2_BRAIN_LIKE_N, kbN = o.kbN ?? ST2_BRAIN_KB_N;
  const stat: St2BrainLoadStat = { problems: problems.length, turnRows: 0, sendTimes: 0, replyCoded: 0, joined: 0, noJoin: 0, rpcErrors: 0, kbErrors: 0, likeTotal: 0, likeAfterDropped: 0, kbTotal: 0, kbAfterDropped: 0, withLike: 0, withKb: 0 };

  // 近さの表の竹内さんの番（全部・軽い欄だけ）と、埋め込みの無い番。本線（お客様の発言への一手）の行だけを使う
  const tr = await readRowsUpTo<TurnRow & { turn?: unknown }>((a, b) => sb.from("conductor_turn_vectors").select(`source_key, conversation_id, scene, turn_at, actual, focus, next_customer_kind, next_at, ${TURN_ROW_SELECT}`).eq("writer", "takeuchi").order("source_key").range(a, b), READ_MAX, true);
  if (tr.error) throw new Error(`conductor_turn_vectors: ${tr.error.message}`);
  const turnSplit = splitTurnRows(tr.data, (r) => r.turn);
  const rows: TurnRow[] = turnSplit.main.map(withoutTurn);
  stat.turnRows = rows.length;
  stat.a3 = a3CountsOf(turnSplit);
  const noEmbQ = await sb.from("conductor_turn_vectors").select("source_key").eq("writer", "takeuchi").is("embedding_v2", null).is(TURN_ROW_JSON_PATH, null).limit(900);
  if (noEmbQ.error) throw new Error(`conductor_turn_vectors（埋め込み無し）: ${noEmbQ.error.message}`);
  const noEmb = new Set(((noEmbQ.data ?? []) as Array<{ source_key: string }>).map((r) => r.source_key));
  const byKey = new Map(rows.map((r) => [r.source_key, r] as const));

  // 竹内さんの送信の時刻（答えが出た時刻）と、返信の番の約束の種類（送った文から・文は外に出さない）
  const uuids = [...new Set(rows.map((r) => uuidOfKey(r.source_key)).filter((u) => UUID_RE.test(u)))];
  const sent = new Map<string, string>(), replyCodes = new Map<string, string[]>();
  for (const m of await inChunks<{ id: string; created_at: string | null; text: string | null }>(uuids, CHUNK, (c) => sb.from("messages").select("id, created_at, text").in("id", c as string[]).limit(CHUNK))) {
    const id = lc(m.id);
    if (m.created_at) sent.set(id, m.created_at);
    if (m.text) replyCodes.set(id, replyCodesOf(staffActsOf(m.text)));
  }
  stat.sendTimes = sent.size;
  const knownAtOf = (key: string) => sent.get(uuidOfKey(key)) ?? null;
  const codeOfRow = (r: TurnRow) => codeOfTurn(r.actual, r.actual?.route === "reply" ? replyCodes.get(uuidOfKey(r.source_key)) ?? null : null);
  stat.replyCoded = rows.filter((r) => r.actual?.route === "reply" && replyCodes.has(uuidOfKey(r.source_key))).length;

  // 決めの行（P1 か札・P0 は頭にある）の時刻
  type Dm = { id: string; created_at: string; priority: number | null; tags: string[] | null };
  const dm = await readRowsUpTo<Dm>((a, b) => sb.from("system_design_thinking").select("id, created_at, priority, tags").eq("is_current", true).order("id").range(a, b), READ_MAX, true);
  if (dm.error) throw new Error(`system_design_thinking（決めの時刻）: ${dm.error.message}`);
  const decisionAt = new Map<string, string>();
  for (const d of dm.data) if (d.priority !== 0 && ((d.priority ?? 9) <= 1 || (d.tags ?? []).includes(DECISION_TAG))) decisionAt.set(d.id, d.created_at);

  // その番の行を結ぶ（会話・前後15分 → 10分以内で一番近い・埋め込みのある物）
  const byConv = new Map<string, TurnRow[]>();
  for (const r of rows) { const c = lc(r.conversation_id); if (!c) continue; const a = byConv.get(c) ?? []; a.push(r); byConv.set(c, a); }
  const ownOf = new Map<string, string>();
  for (const p of problems) {
    const at = Date.parse(p.at);
    const cands = (byConv.get(lc(p.conv)) ?? []).filter((r) => Math.abs(Date.parse(r.turn_at) - at) <= JOIN_WINDOW_MIN * 60_000).map((r) => ({ source_key: r.source_key, turn_at: r.turn_at, has_emb: !noEmb.has(r.source_key) }));
    const own = pickOriginRow(cands, p.at, JOIN_PICK_MIN);
    if (own) ownOf.set(p.id, own.source_key); else stat.noJoin++;
  }
  stat.joined = ownOf.size;
  const embOf = new Map<string, string>();
  for (const r of await inChunks<{ source_key: string; embedding_v2: unknown }>([...new Set(ownOf.values())], EMB_CHUNK, (c) => sb.from("conductor_turn_vectors").select("source_key, embedding_v2").in("source_key", c as string[]).limit(EMB_CHUNK)))
    if (r.embedding_v2 != null) embOf.set(r.source_key, typeof r.embedding_v2 === "string" ? r.embedding_v2 : JSON.stringify(r.embedding_v2));

  // RPC（近い番・近い決め）
  const likeHits = new Map<string, Hit[]>(), kbHits = new Map<string, Array<{ id: string; similarity: number }>>();
  const queue = problems.filter((p) => embOf.has(ownOf.get(p.id) ?? ""));
  let next = 0;
  const work = async () => {
    while (next < queue.length) {
      const p = queue[next++];
      const emb = embOf.get(ownOf.get(p.id) as string) as string;
      const [lr, kr] = await Promise.all([
        sb.rpc("match_conductor_focus", { query_embedding: emb, p_before: p.at, p_exclude_conv: lc(p.conv), p_exclude_pc: null, match_count: o.candidates ?? ST2_BRAIN_CANDIDATES, max_distance: o.maxDistance ?? ST2_BRAIN_MAX_DISTANCE, p_writer: "takeuchi" }),
        sb.rpc("match_design_thinking_exact", { query_embedding: emb, match_count: o.kbFetch ?? ST2_BRAIN_KB_FETCH }),
      ]);
      if (lr.error) stat.rpcErrors++; else likeHits.set(p.id, ((lr.data ?? []) as Hit[]).filter((h) => h && typeof h.source_key === "string" && Number.isFinite(h.distance)));
      if (kr.error) stat.kbErrors++; else kbHits.set(p.id, ((kr.data ?? []) as Array<{ id: string; similarity: number }>).filter((h) => h && typeof h.id === "string" && Number.isFinite(h.similarity)));
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(o.concurrency ?? 4, 6)) }, work));

  // 選ぶ（先を見ない: 送信がその番より前・決めはその番より前に作った物）
  type Pick = { p: St2Problem; like: Array<{ row: TurnRow; sim: number; knownAt: string }>; kb: Array<{ id: string; sim: number; at: string }> };
  const picks: Pick[] = [];
  for (const p of problems) {
    const at = Date.parse(p.at);
    const cand = (likeHits.get(p.id) ?? []).slice().sort((a, b) => a.distance - b.distance || a.source_key.localeCompare(b.source_key))
      .map((h) => ({ h, row: byKey.get(h.source_key), knownAt: knownAtOf(h.source_key) }))
      .filter((x): x is { h: Hit; row: TurnRow; knownAt: string | null } => !!x.row && lc(x.row.conversation_id) !== lc(p.conv));
    const prior = priorOnly(p, cand.map((x) => ({ ...x, at: x.row.turn_at, id: x.row.source_key, knownAt: x.knownAt })));
    stat.likeAfterDropped += cand.length - prior.length;
    const seen = new Set<string>();
    const like: Pick["like"] = [];
    for (const x of prior) {
      if (like.length >= likeN) break;
      const c = lc(x.row.conversation_id);
      if (c && seen.has(c)) continue;
      if (c) seen.add(c);
      like.push({ row: x.row, sim: Math.round((1 - x.h.distance) * 1000) / 1000, knownAt: x.knownAt as string });
    }
    const kbAll = (kbHits.get(p.id) ?? []).filter((h) => decisionAt.has(h.id));
    const kb = kbAll.filter((h) => Date.parse(decisionAt.get(h.id) as string) < at).sort((a, b) => b.similarity - a.similarity || a.id.localeCompare(b.id)).slice(0, kbN)
      .map((h) => ({ id: h.id, sim: Math.round(h.similarity * 1000) / 1000, at: decisionAt.get(h.id) as string }));
    stat.kbAfterDropped += kbAll.filter((h) => !(Date.parse(decisionAt.get(h.id) as string) < at)).length;
    picks.push({ p, like, kb });
  }

  // 文（近い番の状況の文・返信の要旨・決めの題と本文）
  const likeKeys = [...new Set(picks.flatMap((x) => x.like.map((l) => l.row.source_key)))];
  const situation = new Map<string, string>();
  for (const r of await inChunks<{ source_key: string; situation: string | null }>(likeKeys, CHUNK, (c) => sb.from("conductor_turn_vectors").select("source_key, situation").in("source_key", c as string[]).limit(CHUNK)))
    if (r.situation) situation.set(r.source_key, r.situation);
  const replyUuids = likeKeys.filter((k) => byKey.get(k)?.actual?.route !== "aix").map(uuidOfKey).filter((u) => UUID_RE.test(u));
  const mainLine = new Map<string, string>();
  try {
    for (const r of await inChunks<{ message_id: string; main_line: string | null }>(replyUuids, CHUNK, (c) => sb.from("takeuchi_compose_examples").select("message_id, main_line").in("message_id", c as string[]).limit(CHUNK)))
      if (r.main_line) mainLine.set(lc(r.message_id), r.main_line);
  } catch { /* 要旨が無くても返信の種類と符号は言える */ }
  const kbIds = [...new Set(picks.flatMap((x) => x.kb.map((k) => k.id)))];
  const kbText = new Map<string, { title: string; insight: string }>();
  for (const r of await inChunks<{ id: string; title: string | null; insight: string | null }>(kbIds, CHUNK, (c) => sb.from("system_design_thinking").select("id, title, insight").in("id", c as string[]).limit(CHUNK)))
    kbText.set(r.id, { title: r.title ?? "", insight: r.insight ?? "" });

  // 立っている AIX（AIX要対応の記録 aix_action_items・問題の会話だけ）と記録の始まり（その前の番は行を出さない）
  const convs = [...new Set(problems.map((p) => lc(p.conv)).filter((c) => UUID_RE.test(c)))];
  const aixByConv = new Map<string, St2AixItemRow[]>();
  // 会話の束ごとに range で頁を読む（1,000行切れ＝limit の数を大きくしても 1,000 で切れる・supabase-limit-guard の名簿を増やさない）
  for (let i = 0; i < convs.length; i += CHUNK) {
    const c = convs.slice(i, i + CHUNK);
    const q = await readRowsUpTo<St2AixItemRow & { conversation_id: string | null }>((a, b) => sb.from("aix_action_items").select("conversation_id, action, check_pattern, status, created_at, done_at, updated_at").in("conversation_id", c).order("id").range(a, b), READ_MAX, true);
    if (q.error) throw new Error(`aix_action_items: ${q.error.message}`);
    for (const r of q.data) {
      const k = lc(r.conversation_id);
      if (!k) continue;
      const a = aixByConv.get(k) ?? [];
      a.push(r);
      aixByConv.set(k, a);
    }
  }
  const firstQ = await sb.from("aix_action_items").select("created_at").order("created_at", { ascending: true }).limit(1);
  if (firstQ.error) throw new Error(`aix_action_items（記録の始まり）: ${firstQ.error.message}`);
  const recordStart = ((firstQ.data ?? []) as Array<{ created_at: string | null }>)[0]?.created_at ?? null;
  const recordStartMs = recordStart ? Date.parse(recordStart) : null;
  let aixLine = 0, aixOpenTurns = 0, aixNoRecord = 0;

  // 場面の割合（前の日付の金の問題の正解・送信がその番より前の竹内さんの番）
  const jstDay = (iso: string) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t + 9 * 3600_000).toISOString().slice(0, 10) : ""; };
  const rowCode = new Map(rows.map((r) => [r.source_key, codeOfRow(r)] as const));
  const tails = new Map<string, St2BrainTail>();
  for (const { p, like, kb } of picks) {
    const at = Date.parse(p.at), day = jstDay(p.at), scene = sceneOfSub(p.sub);
    const dist = emptyDist();
    dist.exam = distOf(examGold.filter((q) => q.id !== p.id && !!day && jstDay(q.at) !== "" && jstDay(q.at) < day && sceneOfSub(q.sub) === scene).map((q) => String((q.accept ?? [])[0] ?? "").trim() || null));
    dist.turns = distOf(rows.filter((r) => r.scene === scene).filter((r) => { const k = knownAtOf(r.source_key); return !!k && Date.parse(k) < at && Date.parse(r.turn_at) < at; }).map((r) => rowCode.get(r.source_key) ?? null));
    const likeTurns: St2LikeTurn[] = like.map(({ row, sim, knownAt }) => ({
      ref: row.source_key, at: row.turn_at, knownAt, scene: row.scene ?? "", sim,
      gist: gistOf(situation.get(row.source_key)), did: didOf(row.actual, row.focus, mainLine.get(uuidOfKey(row.source_key)) ?? null),
      code: rowCode.get(row.source_key) ?? null,
      // その後は、その番より前に来た次のお客様の反応だけ（会話の行き先は時刻で切れないので入れない）
      after: row.next_customer_kind && row.next_at && Date.parse(row.next_at) < at ? afterOf(row.next_customer_kind, null) : null,
    }));
    const decisions: St2NearDecision[] = kb.filter((k) => kbText.has(k.id)).map((k) => ({ id: k.id, at: k.at, sim: k.sim, title: kbText.get(k.id)!.title, insight: kbText.get(k.id)!.insight }));
    stat.likeTotal += likeTurns.length; stat.kbTotal += decisions.length;
    if (likeTurns.length) stat.withLike++;
    if (decisions.length) stat.withKb++;
    const open = openAixAt(p, aixByConv.get(lc(p.conv)) ?? [], recordStartMs);
    const aix = open == null ? null : { items: open, promise: prevPromiseOf(p) };
    if (aix) { aixLine++; if (aix.items.length) aixOpenTurns++; } else aixNoRecord++;
    tails.set(p.id, { like: likeTurns, decisions, dist, joined: ownOf.has(p.id), aix });
  }
  Object.assign(stat, { aixRows: [...aixByConv.values()].reduce((a, b) => a + b.length, 0), aixRecordStart: recordStart, aixLine, aixOpenTurns, aixNoRecord });
  return { tails, stat };
}

/** 材料の1行（数だけ） */
export function brainLoadLine(s: St2BrainLoadStat): string {
  return `v2 の材料: 問題 ${s.problems}｜その番の行と結べた ${s.joined}（結べない ${s.noJoin}）｜近さの表 ${s.turnRows}番（送信の時刻 ${s.sendTimes}・返信の約束を読めた ${s.replyCoded}${s.a3 ? a3NoteOf(s.a3) : ""}）｜` +
    `近い番 ${s.withLike}問に 平均 ${s.problems ? (s.likeTotal / s.problems).toFixed(1) : "0"}（答えがその番より後で外した ${s.likeAfterDropped}）｜` +
    `近い決め ${s.withKb}問に 平均 ${s.problems ? (s.kbTotal / s.problems).toFixed(1) : "0"}（その番より後に作った決めを外した ${s.kbAfterDropped}）｜RPC の落ち 近い番 ${s.rpcErrors}・近い決め ${s.kbErrors}` +
    (s.aixLine != null ? `｜立っている AIX の行 ${s.aixLine}問（立っている物あり ${s.aixOpenTurns ?? 0}・無し ${s.aixLine - (s.aixOpenTurns ?? 0)}）・記録の前で出さない ${s.aixNoRecord ?? 0}（記録 ${s.aixRows ?? 0}行・始まり ${String(s.aixRecordStart ?? "-").slice(0, 10)}）` : "");
}
