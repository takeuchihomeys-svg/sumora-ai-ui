// app/lib/owner-pointers-server.ts — 竹内さんの指摘の帳面（owner_pointers）を読む・書く（サーバーの鍵だけ・LLM なし）
//
// 2026-11-21 作業員N（台帳 #472・統括役の頼み）。試験の係（作業員H・#463）との受け口は H と決めた形（11/21）:
//   pointersForExam … 夜の1本を組む所で1回。state=fixing かつ exam_qids がある行の qids を優先の枠に入れる
//   recordPointerExam … 夜の全部の部が終わった後に1回（label の一覧）。その行の exam_qids が全部 compared に入り、どれも worseSure に無い時だけ exam_passed へ。
//                        揺れ（flaky）だけの時は進めず events に残す。二分の子（-bA/-bB）の結果は呼ぶ側で外して渡す
import type { SupabaseClient } from "@supabase/supabase-js";
import { readRowsUpTo } from "./read-all-rows";
import { canAdvance, exampleTurnRefsOf, kbPointerToLink, planPointerSweep, pointerFromKb, pointerFromWorkItem, withExampleTurns, type KbLite, type PointerLite, type PointerState, type WorkItemLite } from "./owner-pointers";

const POINTER_LITE_COLS = "id,source,source_ref,kb_ids,work_item_ids,state,said_at";

/** 見張りの番の id で本当にある物だけ（line_watch_turns を id で引く・軽い読み） */
async function validTurnIds(sb: SupabaseClient, ids: ReadonlyArray<number>): Promise<number[]> {
  const want = [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))];
  if (!want.length) return [];
  const { data, error } = await sb.from("line_watch_turns").select("id").in("id", want);
  if (error) return [];
  return ((data ?? []) as Array<{ id: number }>).map((r) => Number(r.id)).sort((a, b) => a - b);
}

/**
 * 2026-12-23 作業員W1（統括役の決め: 列は作らず check_detail.example_turns）: 帳面の行に例の番（見張りの番の id）を足す。本当にある番だけ・重ねない・他の鍵は残す。
 *   足した番を返す（無ければ空）
 */
export async function attachExampleTurns(sb: SupabaseClient, pointerId: number, turns: ReadonlyArray<number>, actor: string): Promise<number[]> {
  const valid = await validTurnIds(sb, turns);
  if (!valid.length) return [];
  const { data: p } = await sb.from("owner_pointers").select("check_detail").eq("id", pointerId).maybeSingle();
  const prev = (p as { check_detail?: unknown } | null)?.check_detail ?? null;
  const had = (prev as { example_turns?: unknown } | null)?.example_turns;
  const before = new Set(Array.isArray(had) ? had.map(Number) : []);
  const fresh = valid.filter((n) => !before.has(n));
  if (!fresh.length) return [];
  await sb.from("owner_pointers").update({ check_detail: withExampleTurns(prev, fresh), updated_at: new Date().toISOString() }).eq("id", pointerId);
  await sb.from("owner_pointer_events").insert({ pointer_id: pointerId, kind: "link", actor, detail: { example_turns: fresh } });
  return fresh;
}

/** 台帳の行を帳面の今ある行につなぐ（work_item_ids に足す・events に link） */
async function linkWorkItem(sb: SupabaseClient, p: PointerLite, workItemId: number, actor: string): Promise<number> {
  const ids = [...new Set([...(p.work_item_ids ?? []), workItemId])];
  await sb.from("owner_pointers").update({ work_item_ids: ids, updated_at: new Date().toISOString() }).eq("id", p.id);
  await sb.from("owner_pointer_events").insert({ pointer_id: p.id, kind: "link", from_state: p.state, to_state: null, actor, detail: { work_item_id: workItemId, linked_to: p.source } });
  return p.id;
}

/**
 * 竹内さんの新しい指示を台帳に入れた時（work-items.ts --add --origin=owner_request）に、その場で指摘の行を1つ足す。もうあれば何もしない（source_ref=台帳の id）。
 *   2026-12-23 作業員W1: 同じ決定が設計知見の口（source=kb・3日の内）で先に入っていれば、新しい行を作らず台帳の id をつなぐ（重ねない・kbPointerToLink）
 */
export async function addPointerForWorkItem(sb: SupabaseClient, workItemId: number, actor = "work-items --add", opts: { exampleTurns?: ReadonlyArray<number> } = {}): Promise<number | null> {
  const { data: have } = await sb.from("owner_pointers").select("id").eq("source", "work_item").eq("source_ref", String(workItemId)).maybeSingle();
  if (have) {
    if (opts.exampleTurns?.length) await attachExampleTurns(sb, (have as { id: number }).id, opts.exampleTurns, actor);
    return (have as { id: number }).id;
  }
  const { data: w, error } = await sb.from("work_items").select("id,title,requested_quote,requested_at,created_at,stage,kb_ids,switch_name,next_step").eq("id", workItemId).single();
  if (error || !w) return null;
  const wl = w as WorkItemLite & { next_step?: string | null };
  // 例の番: 渡された番（--turn=）＋題・竹内さんの言葉・次の一手の #5〜6桁
  const turns = [...(opts.exampleTurns ?? []), ...exampleTurnRefsOf(`${wl.title} ${wl.requested_quote ?? ""} ${wl.next_step ?? ""}`)];
  const kb8 = (wl.kb_ids ?? []).map((x) => String(x).slice(0, 8)).filter(Boolean);
  if (kb8.length) {
    const { data: same } = await sb.from("owner_pointers").select(POINTER_LITE_COLS).eq("source", "kb").overlaps("kb_ids", kb8).neq("state", "closed").limit(20);
    const p = kbPointerToLink(wl, (same ?? []) as PointerLite[]);
    if (p) {
      const id = await linkWorkItem(sb, p, workItemId, actor);
      if (turns.length) await attachExampleTurns(sb, id, turns, actor);
      return id;
    }
  }
  const valid = await validTurnIds(sb, turns);
  const row = { ...pointerFromWorkItem(wl), ...(valid.length ? { check_detail: withExampleTurns(null, valid) } : {}) };
  const { data: ins, error: e2 } = await sb.from("owner_pointers").insert(row).select("id").single();
  if (e2 || !ins) return null;
  await sb.from("owner_pointer_events").insert({ pointer_id: (ins as { id: number }).id, kind: "link", to_state: row.state, actor, detail: { work_item_id: workItemId, kinds: row.kinds } });
  return (ins as { id: number }).id;
}

/**
 * 2026-12-23 作業員W1（竹内さんの決め 6b99087e・統括役の頼み）: 竹内さんの決定を設計知見に入れた時（kb-insert.ts）に、その場で帳面に1行（source=kb・source_ref=KB の id）。
 *   もう帳面にある決定（同じ id の source_ref・kb_ids に id8）は重ねない。新しく足した時だけ added=true
 */
export async function addPointerForKb(sb: SupabaseClient, kb: KbLite, actor = "kb-insert", opts: { exampleTurns?: ReadonlyArray<number> } = {}): Promise<{ id: number | null; added: boolean; quoteSrc?: "context" | "title"; why?: string; exampleTurns?: number[] }> {
  // 例の番: 渡された番（kb-insert の JSON の "example_turns"）＋状況・本文の #5〜6桁
  const turns = [...(opts.exampleTurns ?? []), ...exampleTurnRefsOf(`${kb.context ?? ""} ${kb.insight ?? ""}`)];
  const { data: have, error } = await sb.from("owner_pointers").select("id").or(`source_ref.eq.${kb.id},kb_ids.cs.{${kb.id.slice(0, 8)}}`).limit(1);
  if (error) return { id: null, added: false, why: `帳面が読めない: ${error.message}` };
  if ((have ?? []).length) {
    const hid = (have as Array<{ id: number }>)[0].id;
    const ex = turns.length ? await attachExampleTurns(sb, hid, turns, actor) : [];
    return { id: hid, added: false, why: "もう帳面にある", exampleTurns: ex };
  }
  const { row: base, quoteSrc } = pointerFromKb(kb);
  const valid = await validTurnIds(sb, turns);
  const row = { ...base, ...(valid.length ? { check_detail: withExampleTurns(null, valid) } : {}) };
  const { data: ins, error: e2 } = await sb.from("owner_pointers").insert(row).select("id").single();
  if (e2 || !ins) return { id: null, added: false, why: `帳面に入らない: ${e2?.message ?? "?"}` };
  const id = (ins as { id: number }).id;
  await sb.from("owner_pointer_events").insert({ pointer_id: id, kind: "link", to_state: row.state, actor, detail: { kb_id: kb.id, kinds: row.kinds, quote_src: quoteSrc } });
  return { id, added: true, quoteSrc, exampleTurns: valid };
}

/**
 * 帳面の掃き（2026-12-23 作業員W1）: since 以降の竹内さんの決定（設計知見）と台帳の owner_request で、帳面に無い物を足す・つなぐ（planPointerSweep）。
 *   台帳を SQL で直に足した行（work_item_events の無い owner_request・12/05〜12/23 に5行）も拾う。dry は数だけ。LLM なし・軽い読み（帳面と since 以降の行だけ）
 */
export async function sweepPointers(sb: SupabaseClient, o: { sinceIso: string; dry?: boolean; actor?: string; only?: "kb" | "work_items"; requireQuote?: boolean }) {
  const actor = o.actor ?? "owner-pointers --sweep";
  // only: 片方だけ掃く（古い幅の台帳だけ埋める時など）。読まない側は空
  const [kb, wi, ps] = await Promise.all([
    o.only === "work_items" ? { data: [], error: null } : sb.from("system_design_thinking").select("id,title,insight,context,tags,created_at").eq("is_current", true).gte("created_at", o.sinceIso).order("created_at").limit(2000),
    // 2026-12-24 作業員W1（KB 4dfe36db）: 台帳の読みは .range で全部（.limit(2000) は 1,000行で静かに切れる）
    o.only === "kb" ? { data: [], error: null } : readRowsUpTo<WorkItemLite>((a, b) => sb.from("work_items").select("id,title,requested_quote,requested_at,created_at,stage,kb_ids,switch_name").eq("origin", "owner_request").gte("created_at", o.sinceIso).order("created_at").order("id").range(a, b), 200_000, true),
    // 2026-12-25 作業員W2（同じ型）: 帳面も .limit(5000) は 1,000行で切れる（12/25 15時に 816行・1日 約80行）。切れると id の大きい（新しい）指摘が見えず、
    //   帳面にある決定をもう一度足す（重なりが増える）→ id の並びで全部読む
    readRowsUpTo<PointerLite>((a, b) => sb.from("owner_pointers").select(POINTER_LITE_COLS).order("id").range(a, b), 200_000, true),
  ]);
  for (const r of [kb, wi, ps]) if (r.error) throw new Error(`帳面の掃きの読み: ${r.error.message}`);
  const plan = planPointerSweep({ kbRows: (kb.data ?? []) as KbLite[], workItems: (wi.data ?? []) as WorkItemLite[], pointers: (ps.data ?? []) as PointerLite[], requireQuote: o.requireQuote });
  const out = { kbAdd: plan.kbAdd.length, wiAdd: plan.wiAdd.length, wiLink: plan.wiLink.length, added: [] as number[], linked: [] as number[], titleQuotes: 0, errors: [] as string[], plan };
  out.titleQuotes = plan.kbAdd.filter((r) => pointerFromKb(r).quoteSrc === "title").length;
  if (o.dry) return out;
  const realId = new Map<string, number>(); // KB の id → 足した帳面の id（同じ回のつなぎ先）
  for (const r of plan.kbAdd) {
    const a = await addPointerForKb(sb, r, actor);
    if (a.id) realId.set(r.id, a.id);
    if (a.added && a.id) out.added.push(a.id); else if (!a.id) out.errors.push(`${r.id.slice(0, 8)}: ${a.why}`);
  }
  for (const l of plan.wiLink) {
    const pid = l.pointer.id > 0 ? l.pointer.id : realId.get(String(l.pointer.source_ref)) ?? null;
    if (!pid) { out.errors.push(`#${l.workItemId}: つなぎ先が入らなかった`); continue; }
    out.linked.push(await linkWorkItem(sb, { ...l.pointer, id: pid }, l.workItemId, actor));
  }
  for (const w of plan.wiAdd) {
    const id = await addPointerForWorkItem(sb, w.id, actor);
    if (id) out.added.push(id); else out.errors.push(`#${w.id}: 帳面に入らない`);
  }
  return out;
}

/**
 * 2026-12-23 作業員W1（竹内さんの決め 6b99087e ③）: 指摘の根が決まらない・自信が無い時は、推奨つきの問いを owner_questions に1行（dedupe_key で重ねない）。
 *   足した時だけ id・もうある時は null。帳面の行の owner_question_ids にもつなぐ
 */
export async function askOwnerAboutPointer(sb: SupabaseClient, q: { pointerId: number; key: string; topic?: string; question: string; options: string[]; recommended: string; why: string; refWatchTurnId?: number | null; priority?: number }): Promise<string | null> {
  const dedupe = `pointer-root:${q.pointerId}:${q.key}`;
  const { data, error } = await sb.from("owner_questions").upsert([{
    kind: "question", topic: q.topic ?? "ブレインの判断", question: q.question, options: q.options, recommended: q.recommended, why: q.why,
    source_kind: "owner_pointer", source_ref: `P${q.pointerId}`, status: "open", priority: q.priority ?? 2, dedupe_key: dedupe, ref_watch_turn_id: q.refWatchTurnId ?? null,
  }], { onConflict: "dedupe_key", ignoreDuplicates: true }).select("id");
  if (error) throw new Error(`owner_questions: ${error.message}`);
  const id = ((data ?? []) as Array<{ id: string }>)[0]?.id ?? null;
  if (id) {
    const { data: p } = await sb.from("owner_pointers").select("owner_question_ids").eq("id", q.pointerId).maybeSingle();
    const ids = [...new Set([...(((p as { owner_question_ids?: string[] } | null)?.owner_question_ids) ?? []), id])];
    await sb.from("owner_pointers").update({ owner_question_ids: ids, updated_at: new Date().toISOString() }).eq("id", q.pointerId);
    // events の kind は state・check・kb・exam・link だけ（CHECK）＝問いをつないだ記録は link
    await sb.from("owner_pointer_events").insert({ pointer_id: q.pointerId, kind: "link", actor: "pointer-root", detail: { owner_question_id: id, key: q.key } });
  }
  return id;
}

export type PointerExamRow = { id: number; kinds: string[]; exam_qids: string[]; said_at: string };

export async function pointersForExam(sb: SupabaseClient, limit = 50): Promise<PointerExamRow[]> {
  const { data, error } = await sb.from("owner_pointers").select("id,kinds,exam_qids,said_at").eq("state", "fixing").neq("exam_qids", "{}").order("said_at", { ascending: false }).limit(limit);
  if (error) throw new Error(`owner_pointers: ${error.message}`);
  return (data ?? []) as PointerExamRow[];
}

/** 1行の判定（純関数）: 全部比べた・確かな悪化なし→進める／揺れがある→残すだけ／比べていない qid がある→待つ */
export function pointerExamVerdict(qids: ReadonlyArray<string>, r: { compared: ReadonlyArray<string>; worseSure: ReadonlyArray<string>; flaky: ReadonlyArray<string> }): "advance" | "worse" | "flaky" | "incomplete" {
  if (!qids.length) return "incomplete";
  if (qids.some((q) => r.worseSure.includes(q))) return "worse";
  if (!qids.every((q) => r.compared.includes(q))) return "incomplete";
  if (qids.some((q) => r.flaky.includes(q))) return "flaky";
  return "advance";
}

export async function recordPointerExam(sb: SupabaseClient, o: { pointerIds: number[]; labels: string[]; compared: string[]; worseSure: string[]; flaky: string[]; actor?: string }): Promise<Array<{ id: number; verdict: string }>> {
  if (!o.pointerIds.length) return [];
  const { data, error } = await sb.from("owner_pointers").select("id,state,exam_qids").in("id", o.pointerIds);
  if (error) throw new Error(`owner_pointers: ${error.message}`);
  const out: Array<{ id: number; verdict: string }> = [];
  for (const p of (data ?? []) as Array<{ id: number; state: PointerState; exam_qids: string[] }>) {
    const v = pointerExamVerdict(p.exam_qids ?? [], o);
    const to: PointerState | null = v === "advance" && canAdvance(p.state, "exam_passed") ? "exam_passed" : null;
    if (to) await sb.from("owner_pointers").update({ state: to, updated_at: new Date().toISOString() }).eq("id", p.id);
    await sb.from("owner_pointer_events").insert({ pointer_id: p.id, kind: "exam", from_state: p.state, to_state: to, actor: o.actor ?? "exam-conductor",
      detail: { labels: o.labels, verdict: v, qids: p.exam_qids, worse: (p.exam_qids ?? []).filter((q) => o.worseSure.includes(q)), flaky: (p.exam_qids ?? []).filter((q) => o.flaky.includes(q)) } });
    out.push({ id: p.id, verdict: v });
  }
  return out;
}
