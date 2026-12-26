// scripts/lib/pillar-intake.ts — 柱の外の開いた行を柱の列へ入れる時の決まり（純関数・台帳 #1837・KB e237c114）
//
// 2026-12-26 統括役（竹内さん 12/26 16時台「弱い部分とかって見つかったらちゃんと強化されるような仕組み…めっちゃ弱い気する・毎回放置」）:
//   作業員は柱の「次」からしか取らない（8a553342）のに、見つける道具が作る行は柱の子にならず、開いた行の 726 本が柱の外に溜まった。
//   ここは「どの柱か」「同じ型の束か」「列の順」を決めるだけ（DB は読まない・書かない）。
//   ・どの柱か: 柱の中の行（済みも含む）と柱の題への近さの上位 K の和で決める（近い行の多い柱）。自信が低い行は「迷う」で残す（推測で入れない）
//   ・同じ型の束: 題の頭（「：」「:」「（」の前）が同じ物が3本以上 → 1行の束にまとめ、件数で直す（竹内さんの頼みは束ねない＝1本ずつ見える所に）
//     作ったまま off（built_off の段）は「試験→on か理由つきで閉じる」で同じ手なので、柱ごとに1束
//   ・列の順: 題の中の件数（106番・31件 など）の多い順 → 竹内さんの頼み → 古い順（件数の多い型から直す・12/21 竹内さん）
//     第2の竹内の重みで並べ直すのは次の段（#1837 ④）

export type IntakeRow = { id: number; title: string; origin: string | null; stage: string; created_at: string; switch_name?: string | null };

/** 題の頭（束の鍵の候補）。2〜24字の時だけ返す（長い頭は1本ずつの大きな話＝束ねない） */
export function headOf(title: string): string | null {
  const t = (title ?? "").replace(/\s+/g, " ").trim();
  const m = t.match(/^(.+?)[：:（(]/);
  if (!m) return null;
  const h = m[1].trim();
  if (h.length < 2 || h.length > 24) return null;
  if (/^[A-Z0-9_]+$/.test(h)) return null; // スイッチの名前だけの頭（REPLY_X: …）は1本ずつ違う物
  return h;
}

/** 題の中の件数（番・件・本・通・問）の一番大きい数。#1234・日付・% は数えない */
export function countOf(title: string): number {
  let best = 0;
  const re = /(^|[^#\d.,/])(\d{1,3}(?:,\d{3})+|\d+)\s*(番|件|本|通|問)/g;
  for (const m of (title ?? "").matchAll(re)) {
    const n = Number(m[2].replace(/,/g, ""));
    if (Number.isFinite(n) && n > best) best = n;
  }
  return best;
}

/** 束の鍵: 作ったまま off は "built_off"・竹内さんの頼みは束ねない・頭が rows の中で minCount 本以上ある物だけ */
export function bundleKeys(rows: IntakeRow[], minCount = 3): Map<number, string> {
  const heads = new Map<number, string>();
  const count = new Map<string, number>();
  for (const r of rows) {
    if (r.origin === "owner_request") continue;
    if (r.stage === "built_off" && r.origin === "built_off") { heads.set(r.id, "built_off"); continue; }
    const h = headOf(r.title);
    if (!h) continue;
    heads.set(r.id, h);
    count.set(h, (count.get(h) ?? 0) + 1);
  }
  const out = new Map<number, string>();
  for (const [id, h] of heads) if (h === "built_off" || (count.get(h) ?? 0) >= minCount) out.set(id, h);
  return out;
}

/** 列の順（小さいほど先）: 件数の多い順 → 竹内さんの頼み → 古い順 */
export function rankRows<T extends IntakeRow>(rows: T[]): T[] {
  return [...rows].sort((a, b) =>
    countOf(b.title) - countOf(a.title)
    || Number(b.origin === "owner_request") - Number(a.origin === "owner_request")
    || Date.parse(a.created_at) - Date.parse(b.created_at)
    || a.id - b.id);
}

export type Neighbor = { pillar: number; sim: number };
export type PillarPick = { pillar: number | null; conf: number; topSim: number; second: number | null; top?: number | null };

/** 近い行の上位 K の近さを柱ごとに足し、一番の柱を選ぶ。自信（一番の和 ÷ 上位 K の和）が minConf 未満か、一番近い行が minSim 未満なら「迷う」（pillar=null） */
export function pickPillar(neighbors: Neighbor[], k = 7, minConf = 0.45, minSim = 0.3): PillarPick {
  const top = [...neighbors].sort((a, b) => b.sim - a.sim).slice(0, k);
  if (!top.length) return { pillar: null, conf: 0, topSim: 0, second: null };
  const sum = new Map<number, number>();
  for (const n of top) sum.set(n.pillar, (sum.get(n.pillar) ?? 0) + Math.max(0, n.sim));
  const ranked = [...sum.entries()].sort((a, b) => b[1] - a[1]);
  const total = ranked.reduce((s, [, v]) => s + v, 0);
  const conf = total > 0 ? ranked[0][1] / total : 0;
  const topSim = top[0].sim;
  const ok = conf >= minConf && topSim >= minSim;
  return { pillar: ok ? ranked[0][0] : null, conf: Math.round(conf * 100) / 100, topSim: Math.round(topSim * 1000) / 1000, second: ranked[1]?.[0] ?? null };
}

/** 柱の大きさで偏らない選び方（12/26 の1回目は上位 K の和で選び、子の多い柱3 に 215本が寄った）:
 *  柱ごとに、その柱の中の行（と柱の題）への近さの上位 m 本の平均を点にし、一番の柱と二番の柱の差が minMargin 未満か、一番の点が minSim 未満なら迷う */
export function pickPillarBalanced(neighbors: Neighbor[], m = 3, minMargin = 0.012, minSim = 0.36): PillarPick {
  const by = new Map<number, number[]>();
  for (const n of neighbors) by.set(n.pillar, [...(by.get(n.pillar) ?? []), n.sim]);
  const score = [...by.entries()].map(([pillar, sims]) => { const top = sims.sort((a, b) => b - a).slice(0, m); return { pillar, v: top.reduce((s, x) => s + x, 0) / top.length }; }).sort((a, b) => b.v - a.v);
  if (!score.length) return { pillar: null, conf: 0, topSim: 0, second: null };
  const margin = score.length > 1 ? score[0].v - score[1].v : score[0].v;
  const ok = score[0].v >= minSim && margin >= minMargin;
  return { pillar: ok ? score[0].pillar : null, conf: Math.round(margin * 1000) / 1000, topSim: Math.round(score[0].v * 1000) / 1000, second: score[1]?.pillar ?? null, top: score[0].pillar };
}

// ── 毎朝の点検の数え（check-improve-flow の pillarLedgerFacts が使う・#1837 ②・#1838 ①）──
export type PillarLedgerRow = {
  id: number; parent_id: number | null; stage: string; origin: string | null; title: string | null; owner: string | null; created_at: string;
  done_at?: string | null; progress_at?: string | null; updated_at?: string | null; measured_at?: string | null; measured_after?: number | string | null; next_step?: string | null;
};
export const isPillarTitle = (t: string | null | undefined) => (t ?? "").startsWith("【絶対・柱");
const CLOSED_STAGES = new Set(["on", "done", "dropped"]);

/** 柱の木の中の行 → その柱の id（柱の行そのものは入れない・親をたどって柱に着く物だけ） */
export function pillarMembership(rows: ReadonlyArray<Pick<PillarLedgerRow, "id" | "parent_id" | "title" | "stage">>): Map<number, number> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const pillars = new Set(rows.filter((r) => isPillarTitle(r.title) && r.stage !== "dropped").map((r) => r.id));
  const out = new Map<number, number>();
  for (const r of rows) {
    if (pillars.has(r.id)) continue;
    let cur = r.parent_id != null ? byId.get(r.parent_id) : undefined; const seen = new Set<number>([r.id]);
    while (cur && !seen.has(cur.id)) {
      if (pillars.has(cur.id)) { out.set(r.id, cur.id); break; }
      seen.add(cur.id);
      cur = cur.parent_id != null ? byId.get(cur.parent_id) : undefined;
    }
  }
  return out;
}

/** 柱の外の開いた行（on・done・dropped 以外で、柱の木に入っていない・柱の行は除く）。竹内さんの頼みの数と一番古い日数も */
export function outsidePillars(rows: ReadonlyArray<PillarLedgerRow>, nowMs: number): { open: number; req: number; oldestDays: number | null; ids: number[] } {
  const inside = pillarMembership(rows);
  const xs = rows.filter((r) => !CLOSED_STAGES.has(r.stage) && !isPillarTitle(r.title) && !inside.has(r.id));
  const oldest = xs.reduce<number | null>((m, r) => { const t = Date.parse(r.created_at); return Number.isFinite(t) && (m == null || t < m) ? t : m; }, null);
  return { open: xs.length, req: xs.filter((r) => r.origin === "owner_request").length, oldestDays: oldest == null ? null : Math.floor((nowMs - oldest) / 86_400_000), ids: xs.map((r) => r.id).sort((a, b) => a - b) };
}

/** 本番の数があるか: 数の欄（measured_at・measured_after）・流れの点検が緑に戻って閉じた・next_step に「本番の数／本番で／持つ・届く・使う・反映」と数字が並ぶ */
export function hasProductionMeasure(r: Pick<PillarLedgerRow, "measured_at" | "measured_after" | "next_step">): boolean {
  if (r.measured_at || (r.measured_after != null && r.measured_after !== "")) return true;
  const s = r.next_step ?? "";
  return /点検で緑に戻った/.test(s) || /(本番の数|本番で)[^\n]{0,60}\d/.test(s) || /(持つ|届く|使う|反映)[^\n]{0,30}\d/.test(s);
}

/** days 日以内に on／done にした行のうち、本番の数の無い物（柱の行は除く・閉じた時刻は done_at → progress_at → updated_at） */
export function closedWithoutMeasure(rows: ReadonlyArray<PillarLedgerRow>, nowMs: number, days = 7): Array<{ id: number; title: string; owner: string | null; origin: string | null }> {
  const since = nowMs - days * 86_400_000;
  return rows
    .filter((r) => (r.stage === "on" || r.stage === "done") && !isPillarTitle(r.title))
    .filter((r) => { const t = Date.parse(r.done_at ?? r.progress_at ?? r.updated_at ?? ""); return Number.isFinite(t) && t >= since; })
    .filter((r) => !hasProductionMeasure(r))
    .map((r) => ({ id: r.id, title: r.title ?? "", owner: r.owner, origin: r.origin }))
    .sort((a, b) => b.id - a.id);
}
