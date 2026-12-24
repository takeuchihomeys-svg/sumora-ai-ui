// scripts/lib/exam-prod-marks.ts — 試験の問題ごとの「本番のその番の印・場面」（純関数・DB なし・LLM なし）
// 2026-12-24 作業員W2（台帳 #1587・竹内さん 12/24 の決め KB e6103ed5・統括役の診断 4579727a）:
//   試験の土台（exam-foundation）の効く問題は、手で書いた SWITCH_REACH.eff と前の on の回で印が出た問題だけだった（効く問題2問未満 322/391）。
//   問題の多くは本番の番（会話・お客様の最後の通の時刻＝spec の at）から作っている＝その番の本番の判断の記録（brain_decision_logs.digest.mtk）に
//   部品の印が立っていれば「その番で部品が動いた」＝効く問題の候補。同じ場面（line_watch_turns.scene_key）で印が立たなかった番は守りの候補。
//   置き場: <exam-cache>/problem-prod-marks.json（問題 id → 番の id・場面・印だけ。会話の id・文は書かない）。作るのは scripts/build-problem-prod-marks.ts、読むのは build-exam-foundation
import { marksOfMtk } from "../../app/lib/rollout-watch";

export type ProdProblemIn = { id: string; conv?: string | null; at?: string | null; watch?: number | string | null };
export type ProdTurnIn = { id: number; conversation_id: string; customer_last_at: string | null; scene_key: string | null; decision_id: string | null };
export type ProdMark = { watch: number | null; sceneKey: string | null; marks: string[] | null; via: "watch" | "time" | "decision_time" | null };
export type ProdMarksFile = { v: 1; at: string; days: number; problems: Record<string, ProdMark>; candidates: Record<string, { total: number; byScene: Record<string, number> }>; note?: string };

/** 問題 → 本番の番（純関数）: spec の watch があればその番、無ければ同じ会話でお客様の最後の通の時刻が at と tolMs 以内の番（12/02〜19 の問題 20問で at＝customer_last_at を確かめた） */
export function matchProblemTurns(problems: readonly ProdProblemIn[], turns: readonly ProdTurnIn[], tolMs = 2000): Map<string, { turn: ProdTurnIn; via: "watch" | "time" }> {
  const byId = new Map(turns.map((t) => [Number(t.id), t]));
  const byConv = new Map<string, ProdTurnIn[]>();
  for (const t of turns) { const xs = byConv.get(t.conversation_id) ?? []; xs.push(t); byConv.set(t.conversation_id, xs); }
  const out = new Map<string, { turn: ProdTurnIn; via: "watch" | "time" }>();
  for (const p of problems) {
    const w = p.watch == null || p.watch === "" ? null : Number(p.watch);
    if (w != null && byId.has(w)) { out.set(p.id, { turn: byId.get(w)!, via: "watch" }); continue; }
    const at = Date.parse(String(p.at ?? ""));
    if (!p.conv || !Number.isFinite(at)) continue;
    let best: ProdTurnIn | null = null, bestD = Infinity;
    for (const t of byConv.get(p.conv) ?? []) { const d = Math.abs(Date.parse(String(t.customer_last_at ?? "")) - at); if (Number.isFinite(d) && d <= tolMs && d < bestD) { best = t; bestD = d; } }
    if (best) out.set(p.id, { turn: best, via: "time" });
  }
  return out;
}

/** 番が無い問題の代わり（純関数）: 同じ会話で at から winMs 以内の最初の判断（判断はお客様の通の約40〜90秒後に書かれる） */
export function decisionAfter(at: string | null | undefined, ds: ReadonlyArray<{ id: string; created_at: string; mtk: string | null }>, winMs = 10 * 60_000): { id: string; mtk: string | null } | null {
  const a = Date.parse(String(at ?? "")); if (!Number.isFinite(a)) return null;
  const xs = ds.filter((d) => { const t = Date.parse(d.created_at); return Number.isFinite(t) && t >= a && t - a <= winMs; }).sort((x, y) => x.created_at.localeCompare(y.created_at));
  return xs[0] ?? null;
}

export const marksList = (mtk: string | null | undefined): string[] | null => (mtk == null ? null : [...marksOfMtk(mtk)].sort());

/** 申込以降の番（対象外）は新しい問題の候補にしない（memory/project_post_apply_out_of_scope.md） */
export const outOfScopeScene = (k: string | null | undefined) => /^対象外/.test(String(k ?? ""));

/** 新しい問題の候補（純関数）: 本番の番のうち、問題になっていない番で、印が立った番の数を場面ごとに（数だけ・統括役が何問・どの場面から作るかを決める） */
export function prodCandidates(turns: ReadonlyArray<{ id: number; scene_key: string | null; marks: readonly string[] | null }>, used: ReadonlySet<number>, wanted: ReadonlySet<string>): ProdMarksFile["candidates"] {
  const out: ProdMarksFile["candidates"] = {};
  for (const t of turns) {
    if (used.has(Number(t.id)) || outOfScopeScene(t.scene_key) || !t.marks) continue;
    for (const m of t.marks) {
      if (!wanted.has(m)) continue;
      const c = (out[m] ??= { total: 0, byScene: {} });
      c.total++; const k = t.scene_key ?? "-"; c.byScene[k] = (c.byScene[k] ?? 0) + 1;
    }
  }
  return out;
}
