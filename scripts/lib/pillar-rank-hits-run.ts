// scripts/lib/pillar-rank-hits-run.ts — 並べの写しを残し、竹内さんの新しい頼みが前にあった物か埋もれていた物かを数える（仕組みの部品④・台帳 #1837 ③・KB e237c114・4b0a6d3c）
//
// 2026-12-26 統括役: 決まりは scripts/lib/pillar-rank-hits.ts（純関数・試験あり）。ここは読む→近さ→書くだけ。
// 呼ぶ所: scripts/check-improve-flow.ts --ledger／--intake（3時間ごと・入口→並べ→作業の前に読む決まり の後＝並べ直した後の並びを写す）。--dry で書かない。
// 順: ①前の回までの写しで、まだ数えていない頼みを数える（言う前の並び）→ ②今の並びを今日の写しの行に足す。
// 静かに壊れない: 読めない・書けない時は run.error に出す（流れの点検 pillar_rank_hits は写しの新しさを見るので、止まれば 26時間で赤）。
// 費用: 数えていない頼みがある時だけ text-embedding-3-small（頼みの行＋前からの開いた行 約1,000本・約 $0.002）。LLM なし。頼みが無い回は埋め込みを呼ばない。
//   DB は work_items を頁で読む（小さな表・昼も可）・quality_daily は2つの metric の数日分だけ。
import type { SupabaseClient } from "@supabase/supabase-js";
import { embedTexts } from "../../app/lib/design-knowledge-rag-server";
import { cosine } from "../../app/lib/design-knowledge-rag";
import { fetchAllRowsResult } from "./fetch-all-rows";
import { pillarMembership } from "./pillar-intake";
import {
  RANK_FRONT_METRIC, RANK_HITS_METRIC, RANK_HITS_WINDOW_DAYS, appendSnap, frontSnapOf, hitItemOf, hitItemsOf, mergeHitDay, olderOpenRows, requestGroupsOf, snapBefore, snapsOf,
  type FrontSnap, type HitItem, type RankHitsFacts, type RankRow,
} from "./pillar-rank-hits";

const H = 3_600_000;
/** 数える頼みの窓（3時間ごとの回が少し抜けても拾う） */
const JUDGE_DAYS = 3;
const jstDay = (ms: number) => new Date(ms + 9 * H).toISOString().slice(0, 10);
const text = (r: { title: string }) => String(r.title ?? "").replace(/\s+/g, " ").slice(0, 300);

export type RankHitsRun = { snapped: boolean; judged: number; hits: number; misses: number; fresh: number; skippedNoSnap: number; tokens: number; dry?: boolean; error?: string };

export async function runRankHits(sb: SupabaseClient, opts: { dry?: boolean; nowMs?: number } = {}): Promise<RankHitsRun> {
  const nowMs = opts.nowMs ?? Date.now();
  const run: RankHitsRun = { snapped: false, judged: 0, hits: 0, misses: 0, fresh: 0, skippedNoSnap: 0, tokens: 0, ...(opts.dry ? { dry: true } : {}) };
  const { data, error } = await fetchAllRowsResult<RankRow>(
    (a, b) => sb.from("work_items").select("id,title,origin,stage,parent_id,pillar_order,created_at,requested_at,requested_quote,done_at").order("id").range(a, b),
    { label: "pillar-rank-hits" },
  );
  if (error || !data) return { ...run, error: `台帳を読めなかった（${error?.message ?? "?"}）` };
  const rows = data;
  const sinceDay = jstDay(nowMs - (JUDGE_DAYS + 1) * 24 * H);
  const fq = await sb.from("quality_daily").select("day, detail").eq("metric", RANK_FRONT_METRIC).eq("scope", "all").gte("day", sinceDay).order("day");
  if (fq.error) return { ...run, error: `写しを読めなかった（${fq.error.message.slice(0, 120)}）` };
  const snapRows = (fq.data ?? []) as Array<{ day: string; detail: unknown }>;
  const snaps: FrontSnap[] = snapRows.flatMap((r) => snapsOf(r.detail));
  const hq = await sb.from("quality_daily").select("day, detail").eq("metric", RANK_HITS_METRIC).eq("scope", "all").gte("day", sinceDay);
  if (hq.error) return { ...run, error: `数を読めなかった（${hq.error.message.slice(0, 120)}）` };
  const hitRows = (hq.data ?? []) as Array<{ day: string; detail: unknown }>;
  const judged = new Set(hitRows.flatMap((r) => hitItemsOf(r.detail).map((x) => x.key)));

  // ① 数える: 最初の写しより後に作った頼みで、まだ数えていない物（写しの無い時の頼みは、言う前の並びが分からないので数えない）
  const firstSnapMs = snaps.length ? Math.min(...snaps.map((s) => Date.parse(s.at))) : null;
  const groups = firstSnapMs == null ? [] : requestGroupsOf(rows, Math.max(firstSnapMs, nowMs - JUDGE_DAYS * 24 * H), nowMs).filter((g) => !judged.has(g.key));
  if (groups.length) {
    try {
      const inside = pillarMembership(rows);
      const byId = new Map(rows.map((r) => [r.id, r]));
      const cands = groups.map((g) => olderOpenRows(rows, g));
      const need = [...new Set([...groups.flatMap((g) => g.ids), ...cands.flat().map((r) => r.id)])];
      const vec = new Map<number, number[]>();
      for (let i = 0; i < need.length; i += 200) {
        const chunk = need.slice(i, i + 200);
        const e = await embedTexts(chunk.map((id) => text(byId.get(id)!)));
        run.tokens += e.tokens;
        chunk.forEach((id, j) => { const v = e.vectors[j]; if (v) vec.set(id, v); });
      }
      const add = new Map<string, HitItem[]>();
      groups.forEach((g, gi) => {
        let best: { row: RankRow; sim: number } | null = null;
        for (const id of g.ids) {
          const v = vec.get(id);
          if (!v) continue;
          for (const e of cands[gi]) { const w = vec.get(e.id); if (!w) continue; const s = cosine(v, w); if (!best || s > best.sim) best = { row: e, sim: s }; }
        }
        const item = hitItemOf(g, best, snapBefore(snaps, g.atMs), (id) => inside.get(id) ?? null);
        if (!item) { run.skippedNoSnap++; return; }
        run.judged++;
        if (item.verdict === "当たり") run.hits++; else if (item.verdict === "外れ") run.misses++; else run.fresh++;
        const day = jstDay(g.atMs);
        add.set(day, [...(add.get(day) ?? []), item]);
      });
      if (!opts.dry) {
        for (const [day, items] of add) {
          const m = mergeHitDay(hitRows.find((r) => r.day === day)?.detail ?? null, items);
          const { error: we } = await sb.from("quality_daily").upsert({ day, metric: RANK_HITS_METRIC, scope: "all", value: m.value, n: m.n, source: "pillar-rank-hits", detail: m.detail } as never, { onConflict: "day,metric,scope" });
          if (we) run.error = `数を書けなかった（${we.message.slice(0, 120)}）`;
        }
      }
    } catch (e) {
      run.error = `頼みを数えられなかった（${e instanceof Error ? e.message.slice(0, 120) : String(e).slice(0, 120)}）＝写しだけ残した`;
    }
  }

  // ② 写し: 並べ直した後の今の並び（柱ごとの今と次4本）を今日の行に足す
  const snap = frontSnapOf(rows, new Date(nowMs).toISOString());
  if (!opts.dry) {
    const today = jstDay(nowMs);
    const { error: se } = await sb.from("quality_daily").upsert({
      day: today, metric: RANK_FRONT_METRIC, scope: "all",
      value: Object.keys(snap.fronts).length, n: Object.values(snap.fronts).reduce((a, b) => a + b.length, 0),
      source: "pillar-rank-hits", detail: appendSnap(snapRows.find((r) => r.day === today)?.detail ?? null, snap),
    } as never, { onConflict: "day,metric,scope" });
    if (se) run.error = `写しを書けなかった（${se.message.slice(0, 120)}）`; else run.snapped = true;
  }
  return run;
}

export const rankHitsLine = (r: RankHitsRun): string =>
  `- 並べの当たり（④）: ${r.error ? `落ちた所あり（${r.error}）・` : ""}写し${r.dry ? "（試し・書いていない）" : r.snapped ? "を残した" : "は残せていない"}・数えた頼み ${r.judged}（当たり ${r.hits}・外れ ${r.misses}・新しい話 ${r.fresh}）${r.skippedNoSnap ? `・言う前の写しが無く数えない ${r.skippedNoSnap}` : ""}${r.tokens ? `・埋め込み ${r.tokens} tokens` : ""}`;

/** 流れの点検の読み: 一番新しい写しの時刻と、窓の中の数えた物（読めなければ null） */
export async function rankHitsFacts(sb: SupabaseClient, nowMs: number): Promise<RankHitsFacts | null> {
  const f = await sb.from("quality_daily").select("day, detail").eq("metric", RANK_FRONT_METRIC).eq("scope", "all").order("day", { ascending: false }).range(0, 0);
  if (f.error) return null;
  const last = ((f.data ?? []) as Array<{ detail: unknown }>)[0];
  const ats = last ? snapsOf(last.detail).map((s) => s.at).sort((a, b) => Date.parse(a) - Date.parse(b)) : [];
  const h = await sb.from("quality_daily").select("day, detail").eq("metric", RANK_HITS_METRIC).eq("scope", "all").gte("day", jstDay(nowMs - RANK_HITS_WINDOW_DAYS * 24 * H));
  if (h.error) return null;
  return { snapAt: ats.length ? ats[ats.length - 1] : null, items: ((h.data ?? []) as Array<{ detail: unknown }>).flatMap((r) => hitItemsOf(r.detail)) };
}
