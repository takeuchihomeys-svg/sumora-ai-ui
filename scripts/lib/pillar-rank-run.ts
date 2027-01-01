// scripts/lib/pillar-rank-run.ts — 柱の列の自動の帯（pillar_order 100 から）を並べ直す（台帳 #1837 ④・#1881 ①・KB 4b0a6d3c・931ffc7f）
//   決まりは scripts/lib/pillar-rank.ts（純関数・試験あり）。ここは読む→書くだけ。書くのは自動の帯の開いた行の pillar_order だけ（題・段・next_step は触らない）。
//   読む物: 台帳（id・題・段・親・並び・kb_ids など）と、設計知見の現行の P0/P1（id・段・題の3列だけ・決めの重さの点に使う）。LLM なし・埋め込みなし。
//   呼ぶ所: scripts/check-improve-flow.ts --ledger（3時間ごと・柱の自動の入口の後）・scripts/self-improve.ts --write（朝）・手は scripts/pillar-intake.ts --rank [--dry]。
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./fetch-all-rows";
import { promoteCandidates, rankAutoZone, rankCtxOf, rankFactsOf, type RankCtx, type RankFacts, type RankRow } from "./pillar-rank";
import { floorLedgerLine, floorMoves, importanceHits, FLOOR_ANSWER_DAYS, type AnsweredQ, type FloorHit } from "./importance-floor"; // 2027-01-01 統括役（KB 47a264e1）: 重要度の床
import { withLedgerLine } from "../../app/lib/rollout-watch";
import { stagedOnGlobal } from "../../app/lib/staged-global";

export type RankRun = { moved: number; floored?: number; flooredBuilt?: number; candidates: Array<{ id: number; pillar: number; score: number; title: string; decision?: boolean; over?: number | null }>; error?: string; note?: string; dry?: boolean };

type KbRow = { id: string; priority: number | null; title: string | null };

/** 台帳の全部の行と、決めの重さの材料（設計知見を読めない時は ctx なし＝決めの点を足さずに並べる） */
export async function loadRankInputs(sb: SupabaseClient): Promise<{ rows: RankRow[]; ctx?: RankCtx; kbError?: string } | { error: string }> {
  const { data, error } = await fetchAllRowsResult<RankRow>((a, b) => sb.from("work_items").select("id,title,origin,stage,parent_id,pillar_order,created_at,next_step,kb_ids,owner,progress_at,updated_at,commits").order("id").range(a, b), { label: "pillar-rank" });
  if (error || !data) return { error: `台帳を読めなかった（${error?.message ?? "?"}）` };
  const { data: kb, error: ke } = await fetchAllRowsResult<KbRow>((a, b) => sb.from("system_design_thinking").select("id,priority,title").eq("is_current", true).lte("priority", 1).order("id").range(a, b), { label: "pillar-rank（設計知見 P0/P1）" });
  if (ke || !kb) return { rows: data, kbError: `設計知見を読めなかった（${ke?.message ?? "?"}）・決めの点なしで並べた` };
  return { rows: data, ctx: rankCtxOf(data, kb) };
}

/** 2027-01-01 統括役（KB 47a264e1）: 重要度の床の材料＝45日以内に答えの付いた竹内さんへの問い（id・答えた時・source_ref の3列だけ）。読めなければ null */
export async function loadAnsweredQuestions(sb: SupabaseClient, nowMs: number): Promise<AnsweredQ[] | null> {
  const since = new Date(nowMs - FLOOR_ANSWER_DAYS * 86_400_000).toISOString();
  const { data, error } = await fetchAllRowsResult<AnsweredQ>((a, b) => sb.from("owner_questions").select("id,answered_at,source_ref").neq("status", "open").gte("answered_at", since).order("id").range(a, b), { label: "importance-floor（答えの付いた問い）" });
  return error || !data ? null : data;
}

export async function rankPillars(sb: SupabaseClient, opts: { dry?: boolean } = {}): Promise<RankRun> {
  const inp = await loadRankInputs(sb);
  if ("error" in inp) return { moved: 0, candidates: [], error: inp.error };
  const now = Date.now();
  // 2027-01-01 統括役（KB 47a264e1・竹内さん 01/01 20時台「重要度がめっちゃ低いからが原因…直したとしてもまた抜けてしまう」）: 竹内さんが答えた問いが指す開いた行は、
  //   点の足し算（下の自動の帯）でなく床の帯（scripts/lib/importance-floor.ts・-40〜-11）へ。柱の今（作り中・試験中の今）は床の前へ（-41 から前）＝今を追い越さない。
//   床と柱の今の行は自動の帯の並べ直しから外す。
  //   止める: IMPORTANCE_FLOOR=off（段の表か env）。問いを読めない時は床なしで今まで通り
  const floor = stagedOnGlobal("IMPORTANCE_FLOOR", process.env, { kind: "all" }) ? await loadAnsweredQuestions(sb, now).then((a) => (a ? floorMoves(importanceHits(a, inp.rows, now), inp.rows) : [])).catch(() => []) : [];
  const floorIds = new Set(floor.map((m) => m.id));
  const moves = rankAutoZone(inp.rows, now, inp.ctx).filter((m) => !floorIds.has(m.id));
  const candidates = promoteCandidates(inp.rows, now, { ctx: inp.ctx }).filter((c) => !floorIds.has(c.id));
  // 2027-01-01 22時 統括役（#2246・KB d9a37376「土台とか強化した部分をフル活用できるように、ちゃんと重要として考えとかなあかへん」）:
  //   床の2つ目の組＝作って止まった行（built_off・コミットあり・3日動かない）を、竹内さんが答えた行の後ろへ（importanceHits）
  const builtN = (xs: typeof floor) => xs.filter((m) => m.kind === "floor" && m.source === "built").length;
  if (opts.dry) return { moved: moves.length, floored: floor.filter((m) => m.kind === "floor").length, flooredBuilt: builtN(floor), candidates, dry: true, note: inp.kbError };
  let floored = 0;
  let flooredBuilt = 0;
  const byId = new Map(inp.rows.map((r) => [r.id, r] as const));
  const atJst = new Date(now + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ").replace("-", "/");
  for (const m of floor) {
    // 床の帯に入る時だけ next_step に1行（帯の中の並び替え・柱の今の前出しでは足さない）
    const patch: Record<string, unknown> = { pillar_order: m.to, updated_at: new Date().toISOString() };
    if (m.enterBand) patch.next_step = withLedgerLine((byId.get(m.id) as { next_step?: string | null } | undefined)?.next_step ?? null, floorLedgerLine(m, atJst));
    const stages = m.kind === "floor" ? ["todo", "waiting_owner", "built_off"] : ["todo", "waiting_owner", "built_off", "building", "testing", "passed", "blocked"];
    let q = sb.from("work_items").update(patch as never).eq("id", m.id).eq("parent_id", m.pillar).in("stage", stages);
    q = m.from == null ? q.is("pillar_order", null) : q.eq("pillar_order", m.from);
    const { error: fe } = await q;
    if (!fe && m.kind === "floor") { floored++; if (m.source === "built") flooredBuilt++; }
  }
  let moved = 0;
  for (const m of moves) {
    // 読んだ時のまま（自動の帯・開いた行）の物だけ動かす
    let q = sb.from("work_items").update({ pillar_order: m.to } as never).eq("id", m.id).eq("parent_id", m.pillar).not("stage", "in", "(on,done,dropped)");
    q = m.from == null ? q.is("pillar_order", null) : q.eq("pillar_order", m.from);
    const { error: ue } = await q;
    if (!ue) moved++;
  }
  return { moved, floored, flooredBuilt, candidates, note: inp.kbError };
}

/** 流れの点検（important_sunk）の材料: 竹内さんが答えた問いが指す開いた行＋作って止まった行（#2246）。読めなければ null（2027-01-01 統括役・#2242・KB 47a264e1・d9a37376） */
export async function floorFacts(sb: SupabaseClient, nowMs: number): Promise<FloorHit[] | null> {
  const inp = await loadRankInputs(sb);
  if ("error" in inp) return null;
  const a = await loadAnsweredQuestions(sb, nowMs);
  return a ? importanceHits(a, inp.rows, nowMs) : null;
}

/** 流れの点検（pillar_next_ranked）の材料。読めなければ null */
export async function rankFacts(sb: SupabaseClient, nowMs: number): Promise<RankFacts | null> {
  const inp = await loadRankInputs(sb);
  if ("error" in inp || !inp.ctx) return null;
  return rankFactsOf(inp.rows, nowMs, inp.ctx);
}

export function rankLine(r: RankRun): string {
  if (r.error) return `- 柱の列の並べ: 動かなかった（${r.error}）`;
  const top = r.candidates.slice(0, 3).map((c) => `#${c.id}（柱 #${c.pillar}・点 ${c.score}${c.decision ? "・決め" : ""}）`).join("・");
  const dec = r.candidates.filter((c) => c.decision).length;
  return `- 柱の列の並べ（第2の竹内の仕事の重み＋決めの重さ）: ${r.floored ? `重要の床の帯へ ${r.floored}本（竹内さんが答えた行 ${r.floored - (r.flooredBuilt ?? 0)}・作って止まった行 ${r.flooredBuilt ?? 0}）・` : ""}自動の帯で並びを変えた ${r.moved}本${r.dry ? "（試し・書いていない）" : ""}・前に出す候補 ${r.candidates.length}本（うち竹内さんの決めにつながる ${dec}本）${top ? `（${top}）` : ""}${r.note ? `｜${r.note}` : ""}`;
}
