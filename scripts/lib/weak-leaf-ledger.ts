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
import { covers, materialRowsOfLeaf, ownerOfLeaf, idleItemOf, MIN_N, HOLE_MISSES } from "../../app/lib/metric-map";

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

// ─────────────────────────────────────────────────────────────────────────────
// ④ 2026-12-31 統括役（台帳 #2162・柱9）: 地図の穴の行を、作った点検（朝の自己改善の mapDaily）が自分で閉じる
//   理解の書面（決まり8）:
//   ① 形: 朝の一本の流れ「点検が穴を見つける → 台帳に行（地図の穴: <鍵>・forecast_leaf）→ 地図の順位がその行を葉の作業として指す → 葉が直る → 閉じる」の
//      最後の手が無かった（足すだけ）。足すのは分かれ道（今朝の木でこの穴は まだ穴／葉が無い／番が少ない／線の下／線の上だが穴にしない）で、どの枝も「残す」か「閉じる」に合流する。
//   ② 前提: 入口＝self-improve --write の朝（木は夜に作る・今日の木だけで判断）。出口＝行の stage（done／dropped）と next_step の上に1行（前の行は消さない）。
//      例外: 今日の木が無い根は判断しない・段が todo でない行（人が持つ）は触らない・題も forecast_leaf も鍵の形でない古い行は触らない・7日より新しい行は触らない・
//      外れが線の上なのに今朝の点検が穴にしない行（別の作業が葉を持つ・穴の鍵が上の段に移った等）は閉じない（人が見る）。
//   ③ 入れ物: 作る側と同じ線（app/lib/metric-map の MIN_N・HOLE_MISSES と、mapDaily が地図の穴の行を除いた作業で holesOf を数えた holeKeys・弱い駅）を使う＝写しを作らない。
//      done の文は「点検で線の下に戻った（」＝4点の門（pattern-book の AUTO_GAP_CLOSE_RE）が点検の閉じと分かる印・dropped は「閉じた理由:」（stall-detectors の DROP_REASON_RE）。
//   ④ 竹内さんの言葉（柱9 12/26「整理を仕組みにする」・退役は消さない・毎朝数える）の言い直し: 穴の行は作った点検が毎朝見直し、直った物と意味の無くなった物は理由を付けて閉じる（消さない）。
//   12/31 の朝の木で: 開いた地図の穴 34本のうち閉じる 14（葉が無い 2・番が5未満 9・線の下 3）・まだ穴 18・ほかの形 2（段 on の #641・鍵の無い #1737）。
//   止める: MAP_HOLE_LEDGER_CLOSE=off
export type HoleOpenRow = { id: number; title: string; stage: string; origin?: string | null; created_at: string | null; forecast_leaf?: string | null };
/** 今朝の根の木（mapDaily の holeTrees）。holeKeys＝地図の穴の行が無いとして今朝の点検が穴にする鍵（弱い駅を含む）・fresh＝今日作った木か今日の木を読んだ */
export type HoleTree = { root: string; day: string | null; fresh: boolean; nodes: ReadonlyArray<{ key: string; n: number; misses: number }>; holeKeys: readonly string[] };
export type HoleClose = { id: number; title: string; stage: "done" | "dropped"; why: string };
export const MAP_HOLE_CLOSE_MIN_AGE_DAYS = 7;
/** 1朝に閉じる上限（id の小さい順） */
export const MAP_HOLE_CLOSE_MAX = 40;
export const mapHoleCloseOn = (env: Record<string, string | undefined> = process.env) => (env.MAP_HOLE_LEDGER_CLOSE ?? "on").trim().toLowerCase() !== "off";
/** 閉じる行（純関数）: 今朝の点検なら作らない行だけ。葉が無い→dropped・番が MIN_N 未満→dropped・外れが HOLE_MISSES 未満→done・ほかは残す */
export function mapHoleLedgerClose(open: readonly HoleOpenRow[], trees: readonly HoleTree[], nowMs: number, o: { minN?: number; holeMisses?: number; minAgeDays?: number; max?: number } = {}): HoleClose[] {
  const minN = o.minN ?? MIN_N, line = o.holeMisses ?? HOLE_MISSES, minAge = o.minAgeDays ?? MAP_HOLE_CLOSE_MIN_AGE_DAYS, max = o.max ?? MAP_HOLE_CLOSE_MAX;
  const out: HoleClose[] = [];
  for (const r of [...open].sort((a, b) => a.id - b.id)) {
    if (out.length >= max) break;
    if ((r.origin ?? WEAK_LEAF_ORIGIN) !== WEAK_LEAF_ORIGIN || r.stage !== "todo" || !r.title.startsWith(HOLE_TITLE_HEAD)) continue;
    const key = leafKeyOfTitle(r.title) ?? (r.forecast_leaf && isLeafKey(r.forecast_leaf) ? r.forecast_leaf.trim() : null);
    if (!key) continue;
    const created = r.created_at ? Date.parse(r.created_at) : NaN;
    if (!Number.isFinite(created)) continue;
    const age = Math.floor((nowMs - created) / 86_400_000);
    if (age < minAge) continue;
    const root = key.split("/")[0];
    const ts = trees.filter((t) => t.root === root && t.fresh);
    if (!ts.length) continue; // 今日の木が無い根は判断しない
    if (ts.some((t) => t.holeKeys.includes(key))) continue; // 今朝の点検も穴にする＝残す
    const x = ts.map((t) => t.nodes.find((y) => y.key === key)).find(Boolean);
    if (!x) { out.push({ id: r.id, title: r.title, stage: "dropped", why: `今朝の地図の木（${root}・${ts[0].day ?? "—"}）に葉が無い・${age}日前の行（60日の窓に番が無いか葉の鍵が変わった＝また外れが線を越えれば新しい行が立つ）` }); continue; }
    if (x.n < minN) { out.push({ id: r.id, title: r.title, stage: "dropped", why: `今朝の地図で番 ${x.n}（${minN} 未満＝判断保留・穴の線の外）・外れ ${x.misses}・${age}日前の行（番が戻って外れが線を越えれば新しい行が立つ）` }); continue; }
    if (x.misses < line) { out.push({ id: r.id, title: r.title, stage: "done", why: `今朝の地図で外れ ${x.misses}/${x.n}（穴の線 ${line} の下）・${age}日前の行` }); continue; }
    // 外れが線の上で今朝の点検が穴にしない（別の作業が葉を持つ・穴の鍵が上の段に移った等）＝閉じない（人が見る）
  }
  return out;
}

// 2027-01-02 作業員W1（台帳 #2235・統括役「動いていない行（stage が todo で、progress_at が空か14日より古い）は「作業がある」に数えない。
//   ただし同じ葉の行がもうあるので、新しい行は作らず、その行を「穴のまま・行だけ N日」として出す（次の手の字・holes の数・流れの点検の今ある地図の行）」）
// 理解の書面（決まり8）
//   ① 形＝見張る段の数え（分かれ道ではない）。台帳の行を1本ずつ見て、動いていない地図の穴の行だけを出す。
//   ② 前提＝入口は流れの点検が柱の読みで1回読んだ台帳の全部の行（DB を2回読まない）。出口は流れの点検の地図の行（map_children_stale）の訳の後ろの1節。
//      例外: 段が todo でない行（人が持つ・作り中）は出さない・題が「地図の穴: 」でない行は出さない・時刻が読めない行は日数 null（出す）。
//   ③ 入れ物＝動いていないの定めは app/lib/metric-map の idleItemOf（地図の穴の数と同じ定め・写しを作らない）。
//   ④ 言い直し＝「地図の穴の行が立っているだけで誰も動かしていない物を、行があるから緑と見ずに、日数付きで毎朝見せる」
export type IdleHoleRow = { id: number; owner: string | null; days: number | null };
/** 開いた地図の穴の行のうち動いていない物（todo・progress_at が空か14日より古い）。日数の多い順・同じなら番号の小さい順（純関数） */
export function idleHoleRowsOf(
  rows: ReadonlyArray<{ id: number; title: string | null; stage: string; owner?: string | null; progress_at?: string | null; created_at?: string | null }>, nowMs: number,
): IdleHoleRow[] {
  const out: IdleHoleRow[] = [];
  for (const r of rows) {
    if (!(r.title ?? "").startsWith(HOLE_TITLE_HEAD)) continue;
    const it = idleItemOf({ id: r.id, stage: r.stage, progress_at: r.progress_at ?? null, created_at: r.created_at ?? null }, nowMs);
    if (it) out.push({ id: r.id, owner: r.owner ?? null, days: it.days });
  }
  return out.sort((a, b) => (b.days ?? -1) - (a.days ?? -1) || a.id - b.id);
}
