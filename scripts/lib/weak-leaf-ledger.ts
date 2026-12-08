// scripts/lib/weak-leaf-ledger.ts — 持ち主の無い弱い葉を台帳の行に結ぶ（純関数・DB/LLM なし・作業員L 2代目・2026-12-07）
//
// 竹内さんの決定 12/07（KB「改善の循環を仕組みとして強化し速くする」P1）・統括役の決め ①②③:
//   朝の1枚の「次の一手」の多くが「作業がまだ無い所（持ち主を決める）」のままだった。
//   調べると、その葉の多くには「地図の穴: <葉の鍵>」の行が台帳に開いていて持ち主も付いていた（12/07 朝 30行）。
//   それでも持ち主を決めると出たのは、地図の順位（rankLeaves）が作業を forecast_leaf（無ければ forecast_metric）でしか結ばず、
//   地図の穴の行は forecast_leaf が全部空だったから（行はあるのに作業の無い葉に見えた）。
//   ① 地図の穴の行を作る時に forecast_leaf に葉の鍵を入れる（found-gap-ledger の leaf）
//   ② 開いている地図の穴の行に、題から読める葉の鍵を後から入れる（holeLeafBackfill・UPDATE は夜）
//   ③ 外れが線（5）以上で、開いた行（地図の穴・弱い葉・forecast_leaf が葉かその上を指す作業）の無い葉だけ「弱い葉: <鍵>」の行を作る。
//      持ち主は土台の受け持ち表（CONDUCTOR_DUTY）から付ける（weakLeafOwnerOf）。書き込みは夜の仕事（self-improve --write）だけ。
// 止める: MAP_WEAK_LEAF_LEDGER=off（③だけ止まる・①は行の欄を足すだけ）
import { CONDUCTOR_DUTY } from "./conductor-duty";
import { covers, materialRowsOfLeaf, ownerOfLeaf } from "../../app/lib/metric-map";

export const WEAK_LEAF_TITLE_HEAD = "弱い葉: ";
export const HOLE_TITLE_HEAD = "地図の穴: ";
export const WEAK_LEAF_ORIGIN = "found_gap";
/** 外れの線（統括役の頼みの例「5件以上」） */
export const WEAK_LEAF_MIN_MISSES = 5;
/** 1回に足す行の上限（初めての夜に一度に増えすぎない・外れの多い順） */
export const WEAK_LEAF_MAX_NEW = 8;

/** 葉の鍵の形（根の metric＋「/dim=値」の並び）。地図の穴の古い題（「AIX の番（端末）› …」の日本語の並び）は鍵ではない */
const LEAF_KEY_RE = /^[a-z_]+(?::[a-z0-9_]+)+(?:\/[a-z_]+=[^/\s]+)*$/;
export function isLeafKey(s: string): boolean {
  return LEAF_KEY_RE.test(s.trim());
}
/** 題から葉の鍵（「地図の穴: 」「弱い葉: 」の後ろ）。鍵の形でなければ null */
export function leafKeyOfTitle(title: string): string | null {
  for (const head of [HOLE_TITLE_HEAD, WEAK_LEAF_TITLE_HEAD]) {
    if (title.startsWith(head)) { const k = title.slice(head.length).trim(); return isLeafKey(k) ? k : null; }
  }
  return null;
}

export type OpenItem = { id: number; title: string; stage?: string; forecast_leaf?: string | null; forecast_metric?: string | null };

/** ② 開いている地図の穴の行の forecast_leaf の後入れ（空の行だけ）。題から鍵が読めない行は unreadable（統括役へ一覧） */
export function holeLeafBackfill(rows: readonly OpenItem[]): { updates: Array<{ id: number; leaf: string }>; unreadable: Array<{ id: number; title: string }> } {
  const updates: Array<{ id: number; leaf: string }> = [], unreadable: Array<{ id: number; title: string }> = [];
  for (const r of rows) {
    if (!r.title.startsWith(HOLE_TITLE_HEAD) || r.forecast_leaf) continue;
    const k = leafKeyOfTitle(r.title);
    if (k) updates.push({ id: r.id, leaf: k }); else unreadable.push({ id: r.id, title: r.title });
  }
  return { updates, unreadable };
}
/** ② の UPDATE 文（夜に統括役へ見せてから流す・id ごとに1行） */
export function holeLeafBackfillSql(updates: ReadonlyArray<{ id: number; leaf: string }>): string {
  return updates.map((u) => `UPDATE work_items SET forecast_leaf = '${u.leaf.replace(/'/g, "''")}' WHERE id = ${u.id} AND forecast_leaf IS NULL;`).join("\n");
}

/** 根の metric の頭 → 受け持ち表の土台（上から順に当てる・長い頭を先に） */
export const ROOT_DUTY: ReadonlyArray<{ head: string; duty: string }> = [
  { head: "route:closing", duty: "n.closing" },
  { head: "route:", duty: "route.path" },
  { head: "promise:", duty: "n.promise" },
  { head: "appeal:", duty: "n.appeal" },
  { head: "feeling:", duty: "n.feeling" },
  { head: "situation:", duty: "route.now" },
];
/**
 * ③ 弱い葉の持ち主（土台の受け持ち表から）:
 *   1) 根の頭が土台に当たれば、その土台の持ち主
 *   2) 葉の材料の道（LEAF_MATERIAL_ROWS → 連携の地図の行）を「持つ」に挙げる土台の持ち主（最初に当たった土台）
 *   3) どちらも無ければ葉の持ち主の案（ownerOfLeaf・無ければ根の持ち主）
 */
export function weakLeafOwnerOf(key: string, rootOwner: string, duty: ReadonlyArray<{ id: string; owner: string; have: readonly string[] }> = CONDUCTOR_DUTY): { owner: string; why: string } {
  const root = key.split("/")[0];
  const byRoot = ROOT_DUTY.find((x) => root.startsWith(x.head));
  const d1 = byRoot ? duty.find((d) => d.id === byRoot.duty) : undefined;
  if (d1) return { owner: d1.owner, why: `受け持ち表 ${d1.id}（根 ${root}）` };
  const rows = materialRowsOfLeaf(key);
  const d2 = duty.find((d) => d.have.some((h) => rows.includes(h)));
  if (d2) return { owner: d2.owner, why: `受け持ち表 ${d2.id}（材料 ${rows.filter((r) => d2.have.includes(r)).join("・")}）` };
  const o = ownerOfLeaf(key, rootOwner);
  return { owner: o.owner, why: `受け持ち表に無い・${o.why}` };
}

export type WeakLeafCand = { key: string; n: number; misses: number; rootOwner: string; rootLabel?: string };
export type WeakLeafRow = { title: string; owner: string; leaf: string; misses: number; next: string };

/** 開いた行が葉を受け持っているか（題の鍵か forecast_leaf が葉かその上を指す） */
export function leafCoveredByOpen(key: string, open: readonly OpenItem[]): boolean {
  return open.some((it) => {
    if (it.stage === "done" || it.stage === "dropped") return false;
    const at = it.forecast_leaf ?? leafKeyOfTitle(it.title);
    return !!at && covers(at, key);
  });
}

/** ③ 足す行（外れの線以上・開いた行の無い葉・同じ回の中でも重ねない・外れの多い順に上限まで） */
export function weakLeafRowsOf(cands: readonly WeakLeafCand[], open: readonly OpenItem[], o: { minMisses?: number; maxNew?: number; duty?: ReadonlyArray<{ id: string; owner: string; have: readonly string[] }> } = {}): WeakLeafRow[] {
  const min = o.minMisses ?? WEAK_LEAF_MIN_MISSES, max = o.maxNew ?? WEAK_LEAF_MAX_NEW;
  const out: WeakLeafRow[] = [];
  const taken: OpenItem[] = [...open];
  for (const c of [...cands].filter((x) => x.misses >= min && isLeafKey(x.key)).sort((a, b) => b.misses - a.misses || a.key.localeCompare(b.key))) {
    if (out.length >= max) break;
    if (leafCoveredByOpen(c.key, taken)) continue;
    const own = weakLeafOwnerOf(c.key, c.rootOwner, o.duty);
    const row: WeakLeafRow = { title: `${WEAK_LEAF_TITLE_HEAD}${c.key}`, owner: own.owner, leaf: c.key, misses: c.misses,
      next: `外れ ${c.misses}/${c.n}・持ち主の無い弱い葉（朝の1枚の「持ち主を決める」）・持ち主 ${own.owner}（${own.why}）→ 外れの番を実物で読み、原因の4つで直しを作る（足すより先に今ある off の部品をつなぐ・P0 3041baaa）` };
    out.push(row);
    taken.push({ id: -1, title: row.title, forecast_leaf: c.key });
  }
  return out;
}

/** 朝の1枚の1行 */
export function weakLeafMorningLine(added: readonly WeakLeafRow[], skippedCovered: number): string {
  return `- 弱い葉の台帳: 今回足す ${added.length}${added.length ? `（${added.slice(0, 4).map((r) => `${r.leaf.split("/").slice(1).join("/") || r.leaf}→${r.owner}`).join("・")}${added.length > 4 ? " ほか" : ""}）` : ""}・開いた行が既にある葉 ${skippedCovered}`;
}
