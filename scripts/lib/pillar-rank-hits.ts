// scripts/lib/pillar-rank-hits.ts — 柱の並べの当たりを数える決まり（純関数・仕組みの部品④ pillar_rank_hits・台帳 #1837 ③・#1881・KB e237c114・4b0a6d3c）
//
// 2026-12-26 統括役（竹内さん 12/26 16時台「第二の竹内…から協力してさ、改善していったらいい」→ e237c114「第2の竹内が竹内さんの順で並べ…」・
//   20時台「最優先で整える／かんりょうするまでちゃんとおこなう」→ 4b0a6d3c ④「第2の竹内の並べ（件数×効き目×竹内さんの重み・当たりを数える）」）:
//   当たりの意味（私の受け取り・理解の書面は台帳 #1837）: 竹内さんの順で並んでいれば、竹内さんがもう一度言う前に、その事は柱の前（今と次4本＝始めの表示）にある。
//     ・当たり＝竹内さんの新しい頼みが、前（24時間より前）からある開いた行と同じ話で、言われる前の写しでその行が柱の前5本にいた
//     ・外れ＝同じ話の行はあったのに、言われる前の写しで柱の前5本にいなかった（後ろ・柱の外）＝竹内さんが思い出させた（12/26 0時「手つけてないこと多い・忘れてる」の型）
//     ・新しい話＝同じ話の行が無かった（並べでは先回りできない・数えない。先回りは柱7 の穴の予想の仕事）
//   12/26 21時の本番の下見（7日の頼み 133本・前からの行 1,780本・題の埋め込み）: 一番近い行の近さ 0.72 以上で同じ話と読んだ物は
//     #1649→#450（試験の問題を竹内さんの番だけに・0.787）・#1771→#1585（AIX のボタンの全部の把握・0.734）・#1787→#1623（試験の問題の目録・0.732）など
//     読んで違うと分かった物が無かった。0.70〜0.72 は違う話が混じった（#1461→#1184 0.716・#1763→#805 0.702）＝線は 0.72・0.68〜0.72 は「迷い」に出すだけ。
//   1つの頼みから何本も行を作った物（12/24 10:19 の「材料に下げる」20本など）は、頼みの時刻（分）と言葉の頭で1件にまとめる。
//   偏り（私の見立て）: 前にある行の話を竹内さんがもう一度言った時は、新しい行にせず今の行に書き足すことが多いので、当たりは少なめに出る。
//     数は「外れ」（埋もれていた物）を見つけて前へ出すための物として使う。当たりの割合を物差しの線にはしない（線は竹内さんが決める）。
//   入れ物: quality_daily（scope は all だけ・DDL なし）。写し pillar_rank:front＝1日1行に1回分ずつ足す（SNAP_KEEP 回まで）・
//     数 pillar_rank:hits＝頼みの日ごとに1行（detail.items に1件ずつ・同じ頼みは2回数えない）。
import { pillarHeads, type HeadRow } from "./pillar-rules";
import { isPillarTitle } from "./pillar-intake";

const H = 3_600_000;
export const RANK_FRONT_METRIC = "pillar_rank:front";
export const RANK_HITS_METRIC = "pillar_rank:hits";
/** 柱の前＝今と次4本（始めの表示 sync-sumora-memory.js の絶対リストと同じ本数） */
export const RANK_FRONT_PER = 5;
/** 同じ話と読む近さ（題の埋め込みのコサイン） */
export const SAME_TOPIC_MIN = 0.72;
/** ここから SAME_TOPIC_MIN 未満は「迷い」に出すだけ（数えない） */
export const SAME_TOPIC_UNSURE = 0.68;
/** 前からある行＝頼みの行を作った時より、これだけ前に作った行 */
export const OLDER_THAN_H = 24;
/** 本物の新しい頼み＝頼まれた時（requested_at）から行を作るまでがこれ以内（後から並べた古い頼みの行を外す） */
export const REQUEST_LAG_MAX_H = 6;
/** 1日の写しの行に残す回数（3時間ごと＝8回＋朝） */
export const SNAP_KEEP = 12;
/** 最後の写しがこれより古い＝並べの写しが止まっている（3時間ごと） */
export const RANK_SNAP_STALE_H = 26;
/** 写しを書く直しが main に入って最初の3時間ごとの回の後（これより前に写しが無いのは次の回待ち） */
export const RANK_HITS_FIRST_DUE = "2026-12-27T18:00:00+09:00";
/** 流れの点検で数える窓 */
export const RANK_HITS_WINDOW_DAYS = 7;

export type FrontSnap = { at: string; fronts: Record<string, number[]> };
export type RankRow = HeadRow & { origin: string | null; created_at: string; requested_at?: string | null; requested_quote?: string | null; done_at?: string | null };
export type ReqGroup = { key: string; ids: number[]; atMs: number; title: string };
export type HitVerdict = "当たり" | "外れ" | "新しい話";
export type HitBand = "手" | "自動" | "柱の外";
export type HitItem = {
  key: string; req: number[]; at: string; verdict: HitVerdict;
  row?: number; sim?: number; pillar?: number | null; pos?: number | null; band?: HitBand; snapAt?: string | null;
  unsure?: { row: number; sim: number } | null;
};

const CLOSED = new Set(["done", "dropped", "on"]);
const AUTO_ZONE = 100;
const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** その時の柱ごとの前5本（今→次の順） */
export function frontSnapOf(rows: ReadonlyArray<HeadRow>, atIso: string): FrontSnap {
  const pillarIds = rows.filter((r) => isPillarTitle(r.title) && r.stage !== "dropped").map((r) => r.id).sort((a, b) => a - b);
  const fronts: Record<string, number[]> = {};
  for (const h of pillarHeads(rows, pillarIds, RANK_FRONT_PER)) (fronts[String(h.pillar)] ??= []).push(h.row.id);
  return { at: atIso, fronts };
}

/** quality_daily の detail から写しの並び（壊れた物は捨てる） */
export function snapsOf(detail: unknown): FrontSnap[] {
  const runs = detail && typeof detail === "object" ? (detail as { runs?: unknown }).runs : null;
  if (!Array.isArray(runs)) return [];
  return runs.flatMap((x) => {
    const s = x as { at?: unknown; fronts?: unknown };
    if (typeof s?.at !== "string" || !Number.isFinite(Date.parse(s.at)) || !s.fronts || typeof s.fronts !== "object") return [];
    const fronts: Record<string, number[]> = {};
    for (const [k, v] of Object.entries(s.fronts as Record<string, unknown>)) if (Array.isArray(v)) fronts[k] = v.map(Number).filter(Number.isFinite);
    return [{ at: s.at, fronts }];
  });
}

/** 1日の写しの行に1回分を足す（同じ時刻は置き換え・古い物から捨てて SNAP_KEEP 回まで） */
export function appendSnap(detail: unknown, snap: FrontSnap, keep = SNAP_KEEP): { runs: FrontSnap[] } {
  const runs = [...snapsOf(detail).filter((r) => r.at !== snap.at), snap].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return { runs: runs.slice(-keep) };
}

/** t より前で一番新しい写し */
export function snapBefore(snaps: ReadonlyArray<FrontSnap>, tMs: number): FrontSnap | null {
  let best: FrontSnap | null = null;
  for (const s of snaps) { const t = Date.parse(s.at); if (t <= tMs && (!best || t > Date.parse(best.at))) best = s; }
  return best;
}

/** (since, until] に作った竹内さんの新しい頼み。1つの頼みから作った何本もの行は、頼みの時刻（分）と言葉の頭で1件にまとめる */
export function requestGroupsOf(rows: ReadonlyArray<RankRow>, sinceMs: number, untilMs: number): ReqGroup[] {
  const m = new Map<string, ReqGroup>();
  for (const r of rows) {
    if (r.origin !== "owner_request" || isPillarTitle(r.title) || !r.requested_at) continue;
    const c = Date.parse(r.created_at), q = Date.parse(r.requested_at);
    if (!Number.isFinite(c) || !Number.isFinite(q) || !(c > sinceMs && c <= untilMs) || c - q > REQUEST_LAG_MAX_H * H) continue;
    const key = `${new Date(q).toISOString().slice(0, 16)}|${String(r.requested_quote ?? "").replace(/\s+/g, "").slice(0, 40)}`;
    const g = m.get(key);
    if (g) { g.ids.push(r.id); if (c < g.atMs) g.atMs = c; } else m.set(key, { key, ids: [r.id], atMs: c, title: r.title });
  }
  return [...m.values()].map((g) => ({ ...g, ids: [...g.ids].sort((a, b) => a - b) })).sort((a, b) => a.atMs - b.atMs);
}

const ancestorsOf = (id: number, parentOf: ReadonlyMap<number, number | null>): Set<number> => {
  const s = new Set<number>();
  let p = parentOf.get(id) ?? null;
  while (p != null && !s.has(p)) { s.add(p); p = parentOf.get(p) ?? null; }
  return s;
};

/** 頼みの時に前からあった開いた行（柱の行・頼みの行どうし・頼みの親と子は除く） */
export function olderOpenRows(rows: ReadonlyArray<RankRow>, g: ReqGroup): RankRow[] {
  const parentOf = new Map(rows.map((r) => [r.id, r.parent_id]));
  const mine = new Set(g.ids);
  const related = new Set<number>();
  for (const id of g.ids) for (const a of ancestorsOf(id, parentOf)) related.add(a);
  return rows.filter((e) => {
    if (mine.has(e.id) || related.has(e.id) || isPillarTitle(e.title)) return false;
    if (!(Date.parse(e.created_at) < g.atMs - OLDER_THAN_H * H)) return false;
    const openThen = !CLOSED.has(e.stage) || (e.done_at != null && Date.parse(e.done_at) > g.atMs);
    if (!openThen) return false;
    const anc = ancestorsOf(e.id, parentOf);
    return !g.ids.some((id) => anc.has(id));
  });
}

/** 1件の頼みの判定。best＝一番近い前からの行。写しが無い（言う前の並びが分からない）同じ話は null（数えない） */
export function hitItemOf(g: ReqGroup, best: { row: RankRow; sim: number } | null, snap: FrontSnap | null, pillarOfNow: (id: number) => number | null): HitItem | null {
  const base = { key: g.key, req: g.ids, at: new Date(g.atMs).toISOString() };
  if (!best || best.sim < SAME_TOPIC_MIN) {
    return { ...base, verdict: "新しい話", unsure: best && best.sim >= SAME_TOPIC_UNSURE ? { row: best.row.id, sim: r3(best.sim) } : null };
  }
  if (!snap) return null;
  const band = (id: number, order: number | null | undefined): HitBand => (pillarOfNow(id) == null ? "柱の外" : (order ?? 1e9) < AUTO_ZONE ? "手" : "自動");
  for (const [p, ids] of Object.entries(snap.fronts)) {
    const pos = ids.indexOf(best.row.id);
    if (pos >= 0) return { ...base, verdict: "当たり", row: best.row.id, sim: r3(best.sim), pillar: Number(p), pos, band: (best.row.pillar_order ?? 1e9) < AUTO_ZONE ? "手" : "自動", snapAt: snap.at };
  }
  return { ...base, verdict: "外れ", row: best.row.id, sim: r3(best.sim), pillar: pillarOfNow(best.row.id), pos: null, band: band(best.row.id, best.row.pillar_order), snapAt: snap.at };
}

/** quality_daily の detail から数えた物（壊れた物は捨てる） */
export function hitItemsOf(detail: unknown): HitItem[] {
  const items = detail && typeof detail === "object" ? (detail as { items?: unknown }).items : null;
  if (!Array.isArray(items)) return [];
  return items.filter((x): x is HitItem => !!x && typeof (x as HitItem).key === "string" && ["当たり", "外れ", "新しい話"].includes(String((x as HitItem).verdict)));
}

/** 日の行の中身（同じ頼みは置き換え・value＝当たり÷（当たり＋外れ）・n＝当たり＋外れ） */
export function mergeHitDay(detail: unknown, add: ReadonlyArray<HitItem>): { detail: { items: HitItem[] }; value: number | null; n: number } {
  const byKey = new Map(hitItemsOf(detail).map((x) => [x.key, x]));
  for (const x of add) byKey.set(x.key, x);
  const items = [...byKey.values()].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const hit = items.filter((x) => x.verdict === "当たり").length, miss = items.filter((x) => x.verdict === "外れ").length;
  return { detail: { items }, value: hit + miss ? r3(hit / (hit + miss)) : null, n: hit + miss };
}

export type RankHitsFacts = { snapAt: string | null; items: ReadonlyArray<HitItem> };
export type RankHitsVerdict = { state: "ok" | "bad" | "unknown"; why: string; stall?: "wait_next_run" | "owner_stalled" | "not_shipped" };

const hm = (iso: string) => new Date(Date.parse(iso) + 9 * H).toISOString().slice(5, 16).replace("-", "/").replace("T", " ");

/** 流れの点検の判定。facts: null＝読めなかった。写しが動いていれば緑（数は理由の文に出す・外れは前へ出す候補として名前を出す） */
export function rankHitsVerdict(facts: RankHitsFacts | null | undefined, nowMs: number): RankHitsVerdict {
  if (!facts) return { state: "unknown", why: "quality_daily の pillar_rank:front・pillar_rank:hits を読めなかった" };
  if (!facts.snapAt) {
    if (nowMs < Date.parse(RANK_HITS_FIRST_DUE)) {
      return { state: "unknown", why: `並べの写し（${RANK_FRONT_METRIC}）はまだ1回も無い＝写しを書く直しが main に入った後の最初の3時間ごとの回待ち（${hm(RANK_HITS_FIRST_DUE)} までに見る）`, stall: "wait_next_run" };
    }
    return { state: "bad", why: `並べの写し（${RANK_FRONT_METRIC}）が一度も出ていない＝3時間ごとの流れの点検（--ledger）で写しを書けていない（${hm(RANK_HITS_FIRST_DUE)} が最初の見込みだった）`, stall: "not_shipped" };
  }
  const ageH = (nowMs - Date.parse(facts.snapAt)) / H;
  if (ageH > RANK_SNAP_STALE_H) {
    return { state: "bad", why: `並べの写しの最後が ${hm(facts.snapAt)}（${Math.floor(ageH)}時間前）＝3時間ごとの流れの点検が止まっている`, stall: "owner_stalled" };
  }
  const since = nowMs - RANK_HITS_WINDOW_DAYS * 24 * H;
  const win = facts.items.filter((x) => Date.parse(x.at) >= since);
  const hit = win.filter((x) => x.verdict === "当たり"), miss = win.filter((x) => x.verdict === "外れ");
  const fresh = win.filter((x) => x.verdict === "新しい話"), unsure = fresh.filter((x) => x.unsure);
  const bands = (["自動", "手", "柱の外"] as const).map((b) => [b, miss.filter((x) => x.band === b).length] as const).filter(([, n]) => n);
  const missTail = miss.length ? `（${bands.map(([b, n]) => `${b === "柱の外" ? "柱の外" : `${b}の帯`} ${n}`).join("・")}・${miss.slice(-3).map((x) => `#${x.row}←#${x.req[0]}`).join("・")}）` : "";
  return {
    state: "ok",
    why: `並べの当たり（${RANK_HITS_WINDOW_DAYS}日）: 竹内さんがもう一度言った事 ${hit.length + miss.length}件のうち 言う前に柱の前5本にあった ${hit.length}・後ろに埋もれていた ${miss.length}${missTail}・新しい話 ${fresh.length}${unsure.length ? `（迷い ${unsure.length}）` : ""}・写し ${hm(facts.snapAt)}`,
  };
}
