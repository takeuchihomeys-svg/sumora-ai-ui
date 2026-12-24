// scripts/lib/exam-problem-decisions-server.ts — 試す決めの欄（exam-problem-decisions.ts）の設計知見の読み（読むだけ・LLM なし）
//
// 2026-12-24 W2（台帳 #1622）: 決め＝現行の P0・P1・札「竹内さんの決定」（audit-decision-exam-align と同じ絞り）。退役した行は superseded_by で新しい行へ。
//   足す入口は名指しの頭8字だけを uuid の幅で引く（軽い・昼でよい）。全部の付け直しは決め（本文つき）＋現行の id＋退役の id と上書き先（2列）を1回ずつ読む。
import type { SupabaseClient } from "@supabase/supabase-js";
import type { KbDecision } from "./decision-exam-align";
import { decisionsGateOn, checkProblemDecisions, type DecisionGold } from "./exam-problem-decisions";

type Row = { id: string; title: string | null; insight: string | null; priority: number | null; tags: string[] | null; is_current?: boolean | null; superseded_by?: string | null };
const id8 = (s: string | null | undefined) => String(s ?? "").slice(0, 8).toLowerCase();
const toDecision = (r: Row): KbDecision => ({ id: String(r.id), title: String(r.title ?? ""), insight: String(r.insight ?? ""), priority: r.priority ?? null, tags: r.tags ?? [] });
/** 決めの行か（audit-decision-exam-align の絞りと同じ: P0・P1・札「竹内さんの決定」） */
export const isDecisionRow = (r: Pick<Row, "priority" | "tags">): boolean => (r.priority != null && r.priority <= 1) || (r.tags ?? []).includes("竹内さんの決定");

export type KbSets = { decisions: KbDecision[]; byId8: Map<string, KbDecision>; current: Set<string>; otherCurrent: Set<string>; retired: Map<string, string | null> };
async function pages<T>(q: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>, max = 20000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await q(from, from + 999);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}
/** 全部の付け直し用（決めの本文・現行の id・退役の id と上書き先） */
export async function loadKbSets(sb: SupabaseClient): Promise<KbSets> {
  const dec = await pages<Row>((a, b) => sb.from("system_design_thinking").select("id, title, insight, priority, tags").eq("is_current", true).or("priority.lte.1,tags.cs.{竹内さんの決定}").order("id").range(a, b));
  const cur = await pages<{ id: string }>((a, b) => sb.from("system_design_thinking").select("id").eq("is_current", true).order("id").range(a, b));
  const ret = await pages<{ id: string; superseded_by: string | null }>((a, b) => sb.from("system_design_thinking").select("id, superseded_by").eq("is_current", false).order("id").range(a, b));
  const decisions = dec.map(toDecision);
  const byId8 = new Map(decisions.map((d) => [id8(d.id), d]));
  const current = new Set(byId8.keys());
  const otherCurrent = new Set(cur.map((r) => id8(r.id)).filter((k) => !current.has(k)));
  const retired = new Map(ret.map((r) => [id8(r.id), r.superseded_by ? id8(r.superseded_by) : null] as [string, string | null]));
  return { decisions, byId8, current, otherCurrent, retired };
}
/** 2026-12-24 W2（#1623・統括役 12/24 q777）: 退役した行の本文（題・中身・根拠・状況）＝決めが名指しした問題（retiredCitations）を探す元。退役の行だけ（約190行・軽い） */
export async function loadRetiredTexts(sb: SupabaseClient): Promise<Map<string, string>> {
  const rows = await pages<{ id: string; title: string | null; insight: string | null; rationale: string | null; context: string | null }>((a, b) => sb.from("system_design_thinking").select("id, title, insight, rationale, context").eq("is_current", false).order("id").range(a, b));
  return new Map(rows.map((r) => [id8(r.id), [r.title, r.insight, r.rationale, r.context].map((x) => String(x ?? "")).join("\n")] as [string, string]));
}
/** 足す入口用: 名指しの頭8字だけ引く（uuid の幅で1本ずつ） */
export async function kbSetsForIds(sb: SupabaseClient, ids: readonly string[]): Promise<Pick<KbSets, "byId8" | "current" | "retired">> {
  const byId8 = new Map<string, KbDecision>(), current = new Set<string>(), retired = new Map<string, string | null>();
  for (const k of [...new Set(ids.map((x) => id8(x)).filter((x) => /^[0-9a-f]{8}$/.test(x)))]) {
    const { data, error } = await sb.from("system_design_thinking").select("id, title, insight, priority, tags, is_current, superseded_by")
      .gte("id", `${k}-0000-0000-0000-000000000000`).lte("id", `${k}-ffff-ffff-ffff-ffffffffffff`).limit(5);
    if (error) throw new Error(`system_design_thinking ${k}: ${error.message}`);
    for (const r of (data ?? []) as Row[]) {
      if (r.is_current === false) { retired.set(k, r.superseded_by ? id8(r.superseded_by) : null); continue; }
      if (isDecisionRow(r)) { byId8.set(k, toDecision(r)); current.add(k); }
    }
  }
  return { byId8, current, retired };
}
/** 足す入口の門（欄が無い・形が違う・退役・現行の決めに無い・正解と食い違う・その一手を試していない → 理由）。門が off なら null */
export async function decisionGateRefusal(sb: SupabaseClient, p: DecisionGold, env: Record<string, string | undefined> = process.env): Promise<string | null> {
  if (!decisionsGateOn(env)) return null;
  const ids = (p.decisions ?? []).map((d) => d.kb);
  const sets = ids.length ? await kbSetsForIds(sb, ids) : { current: new Set<string>(), retired: new Map<string, string | null>() };
  const ck = checkProblemDecisions(p, { current: sets.current, retired: new Set(sets.retired.keys()) });
  return ck.ok ? null : `試す決めの欄の門（#1622・止める EXAM_ADD_DECISIONS=off）: ${ck.why.join("／")}`;
}
