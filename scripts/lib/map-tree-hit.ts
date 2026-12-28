// scripts/lib/map-tree-hit.ts — 地図の木の枝ごとの把握の当たり（台帳 #2012 ②・純関数・LLM 0・DB 0・本文は持たない＝札と数だけを返す）
//
// 2026-12-28 作業員W1（竹内さん 12/28 13時台「ツリーのところでもこうきたらAIXやここはAIXでつなげていくや　AIXと返信組み合わせる場面とか
//   ちゃんとそれぞれ把握できるようになってるんかな　それぞれのツリーで　枝分かれしたところで　把握能力はちゃんとできるようになっているのか指標として」・
//   KB 7425f2fc・統括役 12/28 13時台「④ の次（#2003 より先）」「判断の出所を本番の見張りにするか試験の結果にするかを、理解の書面で決めてから作る」）:
//   理解の書面（CLAUDE.md 8）:
//   ① 形: 繰り返し（木の節ごとに数える）と合流（直す順の1本の並び）。番ごとの分かれ道は1つ＝結べない／木の外／数えない理由がある／数える（当たり・外れ）。
//      鍵は木を組む所と同じ（scripts/lib/map-tree.mapTreeRowKeysOf・4段目は返信＋AIX を both:<種類> に分けた札＝#2012 ①）。
//   ② 前提: 入口は木と同じ竹内さん本人の番の表の行（conductor_turn_vectors writer＝takeuchi）と、本番の見張り line_watch_turns の竹内さんの番
//      （verdict_detail.staff_writer＝takeuchi・判定のある行・9月〜の全部＝28日の窓で縛らない＝全部の記録の決まり）。
//      結び＝会話の頭8字が同じで、表の turn_at と見張りの customer_turn_at が一番近い行（±2分）。12/28 昼の数: ブレインの判断がある竹内さんの番 712 のうち 607 が結べる。
//      判断の一致は scripts/lib/reply-match-daily.classifyTurn（毎朝の reply_turn:judge と同じ・節の数を足すと全体の数になる）。
//      AIX の種類は見張りの aix_verdict が same（毎朝の aix_match と同じ）。当たり＝判断が合い、両方 AIX の番は種類も同じ。
//      出所を試験の結果にしない訳: 問題は選んだ番（難しい番に寄る）で枝ごとの割合がゆがむ・同じ問題を毎晩解く・スイッチの組で答えが変わる（on と off の判断に使う物）。
//      全部の記録の解き直し（W2 #1682・今のブレインで竹内さんの全部の番を解く）が物差しの本筋だが、12/28 は使える番が 16（OpenAI 119行のうち 109行が材料の欠け）
//      → 番が貯まったら別の列として横に並べる（混ぜない・今は作らない）。
//      例外: ブレインの判断が無い番（brain_reply_mode が空＝7〜8月の埋め戻し 265・9月 61・10〜12月 15）は測れない＝数えない理由 no_brain
//      （classifyTurn は道の無い番を返信と読むので、結ぶ前に外す。毎朝の reply_turn:judge は 90日の窓なので 7〜8月は入っていない）／結べない番／
//      木の外の番（申込以降・駅なし）は別に数える。9月の埋め戻し（verdict_detail.backfill）でブレインの判断がある番は、その時のブレインの判断なので数える。
//      28日の窓の数（本番の見張り）は横に置くだけで、直す順には使わない。
//   ③ 入れ物: 4段目は1つの文字の札で both: の頭を足せば表せる（表 map_tree_nodes の act 列もそのまま）。直す順は quality_daily route:map_tree_branch_hit の
//      detail の並び（3段目＝駅 > 場面 > お客様の通 の厚い節を外れの多い順・2段目の並びも横に）。
//   ④ 竹内さんの言葉の言い直し: 木の分かれ道ごとに「こう来たら AIX」「ここは返信と AIX を組む」をブレインが竹内さんと同じに選べているかを毎朝の数にし、
//      外れの多い分かれ道から直す。
//   分かった穴: ブレインには「返信＋AIX」を1つの判断で出す出口が無い（見張りの brain_reply_mode は auto_reply か aix の2つだけ）。AIX の後に続けて送るテンプレ
//      （brain-core の after_aix_template）は見張りの行に残っていない＝組み合わせの一言の当たりは今は測れない。返信＋AIX の番は、ブレインが AIX を選んだか（判断）・
//      同じ AIX か（種類）まで数える。
//   #1965（W2・把握の欄ごとの当たり）と組にする時は、同じ結び（mapTreeHitLinkOf）と同じ鍵で、枝×欄を並べる。
import { classifyTurn, type WatchTurn } from "./reply-match-daily";
import { mapTreeApplicable, mapTreeRowKeysOf, type MapTreeBuild, type MapTreeRow } from "./map-tree";
import { MAP_TREE_BOTH, MAP_TREE_HIT_METRIC, MAP_TREE_JOIN, MAP_TREE_V, mapTreeThick, type MapTreeMove } from "../../app/lib/map-tree-key";
import { REACTION_JA, type ReactionCat } from "../../app/lib/customer-reaction-predict";
import { REPLY_CLOSE_JA, type ReplyClose } from "../../app/lib/strategy-table";

/** 結びの幅（表の turn_at と見張りの customer_turn_at・12/28 の数で 603/607 は同じ時刻） */
export const MAP_TREE_HIT_LINK_MS = 2 * 60_000;
/** 横に置く見張りの窓（直す順には使わない） */
export const MAP_TREE_HIT_RECENT_DAYS = 28;
/** 直す順に入れる節の、数えた番の下限 */
export const MAP_TREE_HIT_MIN_N = 5;
/** 直す順の長さ */
export const MAP_TREE_HIT_ORDER_MAX = 12;
/** 見張りの読む列（scripts/audit-reply-match-daily.ts と同じ＝同じ判定・本文の列は判定のためだけに読み、出さない・書かない） */
export const MAP_TREE_HIT_WATCH_COLS = [
  "conversation_id", "customer_turn_at", "customer_last_at", "conv_status", "verdict", "verdict_detail", "brain_reply_mode", "brain_action", "scene_key", "draft_last", "staff_texts", "staff_aix",
] as const;

/** 数えた1番（札と数だけ・会話 id も本文も持たない） */
export type MapTreeHitTurn = {
  keys: readonly [string, string, string, string | null];
  /** 竹内さんの一手の種類（表の act_kind＝木の4段目と同じ分け） */
  move: MapTreeMove | null;
  /** 竹内さんの AIX の種類（表の aix_type） */
  aix: string | null;
  /** ブレインの道と AIX の種類（brain_action） */
  brain: "reply" | "aix"; brainAix: string | null;
  /** 判断の一致（classifyTurn.judgeMatch） */
  judge: boolean;
  /** AIX の種類（竹内さんもブレインも AIX の番だけ・aix_verdict same＝true／other＝false・ほかは null） */
  kind: boolean | null;
  /** 当たり＝判断が合い、種類が外れていない */
  hit: boolean;
  /** 28日の窓の内（見張り・直す順には使わない） */
  recent: boolean;
};
export type MapTreeHitLink = { watch: number; test: number; unlinked: number; outside: number; skipped: Record<string, number>; counted: number };

const moveOfKind = (k: string | null): MapTreeMove | null => (k === "reply" || k === "aix" || k === "both" ? k : null);

/**
 * 見張りの番を木の行に結んで、数える番にする（純関数）。rows＝木と同じ表の行（mapTreeRowsOf の出力）・watch＝見張りの竹内さんの番。
 * isTest＝試しの会話（audit-reply-match-daily と同じ・数えない）
 */
export function mapTreeHitTurnsOf(
  rows: readonly MapTreeRow[], watch: readonly WatchTurn[],
  o: { nowMs: number; isTest?: (cid: string) => boolean; nodes?: Readonly<Record<string, unknown>>; linkMs?: number },
): { turns: MapTreeHitTurn[]; link: MapTreeHitLink } {
  const isTest = o.isTest ?? (() => false);
  const linkMs = o.linkMs ?? MAP_TREE_HIT_LINK_MS;
  const byConv = new Map<string, MapTreeRow[]>();
  for (const r of rows) {
    if (!Number.isFinite(r.atMs)) continue;
    const xs = byConv.get(r.conv);
    if (xs) xs.push(r); else byConv.set(r.conv, [r]);
  }
  const link: MapTreeHitLink = { watch: watch.length, test: 0, unlinked: 0, outside: 0, skipped: {}, counted: 0 };
  const turns: MapTreeHitTurn[] = [];
  const recentFrom = o.nowMs - MAP_TREE_HIT_RECENT_DAYS * 86_400_000;
  for (const w of watch) {
    const cid = String(w.conversation_id ?? "");
    if (isTest(cid)) { link.test++; continue; }
    if (!String(w.brain_reply_mode ?? "").trim()) { link.skipped.no_brain = (link.skipped.no_brain ?? 0) + 1; continue; }
    const t = Date.parse(String(w.customer_turn_at ?? ""));
    let best: MapTreeRow | null = null, bd = Infinity;
    for (const r of byConv.get(cid.slice(0, 8)) ?? []) { const d = Math.abs(r.atMs - t); if (d < bd) { bd = d; best = r; } }
    if (!best || !(bd <= linkMs)) { link.unlinked++; continue; }
    const keys = mapTreeApplicable(best) && best.station ? mapTreeRowKeysOf(best, o.nodes) : null;
    if (!keys) { link.outside++; continue; }
    const c = classifyTurn(w, isTest);
    if (c.skip || c.judgeMatch === null || !c.writerTakeuchi) { const k = c.skip ?? (c.writerTakeuchi ? "no_judge" : "not_takeuchi"); link.skipped[k] = (link.skipped[k] ?? 0) + 1; continue; }
    const vd = (w.verdict_detail ?? {}) as Record<string, unknown>;
    const av = String(vd.aix_verdict ?? "");
    const kind = c.staffRoute === "aix" && c.aiRoute === "aix" ? (av === "same" ? true : av === "other" ? false : null) : null;
    const judge = c.judgeMatch;
    turns.push({
      keys, move: moveOfKind(best.actKind), aix: best.aixType ?? null,
      brain: c.aiRoute, brainAix: c.aiRoute === "aix" ? (String(w.brain_action ?? "").trim() || null) : null,
      judge, kind, hit: judge && kind !== false, recent: Number.isFinite(t) && t >= recentFrom,
    });
    link.counted++;
  }
  return { turns, link };
}

/** 節ごとの数（n＝数えた番・hit＝当たり・judge＝判断だけ・kind＝[両方 AIX の番, 種類も同じ]・move＝竹内さんの一手ごと [番, 当たり]・recent＝28日の窓 [番, 当たり]・miss＝外れの組 → 番） */
export type MapTreeHitCell = {
  n: number; hit: number; judge: number; kind: [number, number];
  move: Partial<Record<MapTreeMove, [number, number]>>; recent: [number, number]; miss: Record<string, number>;
};
const newCell = (): MapTreeHitCell => ({ n: 0, hit: 0, judge: 0, kind: [0, 0], move: {}, recent: [0, 0], miss: {} });

/** 外れの組の札（竹内さんの一手 → ブレイン）。id だけ（本文なし） */
export function mapTreeHitMissOf(t: Pick<MapTreeHitTurn, "move" | "aix" | "brain" | "brainAix" | "judge" | "kind">): string {
  const mv = t.move === "both" ? `返信＋AIX:${t.aix ?? "?"}` : t.move === "aix" ? `AIX:${t.aix ?? "?"}` : t.move === "reply" ? "返信" : "一手不明";
  const br = t.brain === "aix" ? `AIX:${t.brainAix ?? "?"}` : "返信";
  return `${mv}→ブレイン ${br}${t.judge && t.kind === false ? "（種類違い）" : ""}`;
}

function add(c: MapTreeHitCell, t: MapTreeHitTurn): void {
  c.n++;
  if (t.hit) c.hit++;
  if (t.judge) c.judge++;
  if (t.kind !== null) { c.kind[0]++; if (t.kind) c.kind[1]++; }
  if (t.move) { const m = c.move[t.move] ?? (c.move[t.move] = [0, 0]); m[0]++; if (t.hit) m[1]++; }
  if (t.recent) { c.recent[0]++; if (t.hit) c.recent[1]++; }
  if (!t.hit) { const k = mapTreeHitMissOf(t); c.miss[k] = (c.miss[k] ?? 0) + 1; }
}

export type MapTreeHitOrderRow = { key: string; depth: number; n: number; hit: number; miss: number; pct: number | null; judgePct: number | null; kind: [number, number]; top: Array<[string, number]> };
export type MapTreeHit = {
  v: string; link: MapTreeHitLink; all: MapTreeHitCell;
  /** 厚い節（竹内さん本人の節・木の線）ごとの数（数えた番がある節だけ） */
  cells: Record<string, MapTreeHitCell>;
  /** 直す順（3段目・2段目の厚い節・数えた番が MAP_TREE_HIT_MIN_N 以上・外れの多い順） */
  order: MapTreeHitOrderRow[]; order2: MapTreeHitOrderRow[];
};
const pct = (a: number, b: number): number | null => (b ? Math.round((a / b) * 1000) / 10 : null);
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const topMiss = (m: Record<string, number>, k = 3): Array<[string, number]> => Object.entries(m).sort((a, b) => b[1] - a[1] || cmp(a[0], b[0])).slice(0, k);

/** 節ごとに数えて直す順に並べる（純関数）。b＝同じ晩の木（厚い節の線は木の thinN・thinConvs） */
export function mapTreeHitOf(b: Pick<MapTreeBuild, "nodes" | "thinN" | "thinConvs">, x: { turns: readonly MapTreeHitTurn[]; link: MapTreeHitLink }, o: { minN?: number; max?: number } = {}): MapTreeHit {
  const depthOf = new Map<string, number>();
  for (const nd of b.nodes) if (nd.origin === "takeuchi" && mapTreeThick(nd.n, nd.convs, b.thinN, b.thinConvs)) depthOf.set(nd.key, nd.depth);
  const all = newCell();
  const cells: Record<string, MapTreeHitCell> = {};
  for (const t of x.turns) {
    add(all, t);
    for (const k of t.keys) if (k && depthOf.has(k)) add(cells[k] ?? (cells[k] = newCell()), t);
  }
  const minN = o.minN ?? MAP_TREE_HIT_MIN_N, max = o.max ?? MAP_TREE_HIT_ORDER_MAX;
  const orderAt = (d: number): MapTreeHitOrderRow[] => Object.entries(cells)
    .filter(([k, c]) => depthOf.get(k) === d && c.n >= minN && c.hit < c.n)
    .map(([key, c]) => ({ key, depth: d, n: c.n, hit: c.hit, miss: c.n - c.hit, pct: pct(c.hit, c.n), judgePct: pct(c.judge, c.n), kind: c.kind, top: topMiss(c.miss) }))
    .sort((p, q) => q.miss - p.miss || (p.pct ?? 0) - (q.pct ?? 0) || cmp(p.key, q.key))
    .slice(0, max);
  return { v: MAP_TREE_V, link: x.link, all, cells, order: orderAt(3), order2: orderAt(2) };
}

/** quality_daily の1行（value＝当たりの割合・n＝数えた番・detail＝結び・全体・厚い節ごとの数・直す順）。会話 id・本文は入らない */
export function mapTreeHitQualityRow(h: MapTreeHit, day: string, builtAt: string): { day: string; metric: string; scope: string; value: number | null; n: number; source: string; detail: Record<string, unknown> } {
  return {
    day, metric: MAP_TREE_HIT_METRIC, scope: "all", value: pct(h.all.hit, h.all.n), n: h.all.n, source: "map-tree-build",
    detail: {
      v: h.v, built_at: builtAt, src: "line_watch_turns（竹内さん本人の番・判定のある行・9月〜の全部）× 竹内さん本人の番の表（木と同じ行）",
      judge: "reply-match-daily.classifyTurn（reply_turn:judge と同じ）・AIX の種類は aix_verdict same（aix_match と同じ）・当たり＝判断が合い種類が外れていない",
      recentDays: MAP_TREE_HIT_RECENT_DAYS, minN: MAP_TREE_HIT_MIN_N, link: h.link, all: h.all, cells: h.cells, order: h.order, order2: h.order2,
    },
  };
}

/** 鍵を読める名に（駅＝木の名前・お客様の通＝REACTION_JA・一手＝返信の型／AIX／返信＋AIX） */
export function mapTreeHitKeyJa(key: string, names: Readonly<Record<string, string>> = {}): string {
  const [head, ck, act] = key.split(MAP_TREE_JOIN);
  const i = head.indexOf(":");
  const st = i < 0 ? head : head.slice(0, i);
  const parts = [`${names[st] ?? st}${i < 0 ? "" : `:${head.slice(i + 1)}`}`];
  if (ck !== undefined) parts.push(REACTION_JA[ck as ReactionCat] ?? ck);
  if (act !== undefined) {
    parts.push(act.startsWith("reply:") ? (REPLY_CLOSE_JA[act.slice(6) as ReplyClose] ?? act) : act.startsWith(MAP_TREE_BOTH) ? `返信＋AIX ${act.slice(MAP_TREE_BOTH.length)}` : act.startsWith("aix:") ? `AIX ${act.slice(4)}` : act);
  }
  return parts.join(MAP_TREE_JOIN);
}

const cellPct = (c: [number, number] | undefined): string => (c && c[0] ? `${pct(c[1], c[0])}%（${c[0]}）` : "—");

/** 朝の行（数だけ・会話 id も本文も出さない） */
export function mapTreeHitLinesOf(h: MapTreeHit, names: Readonly<Record<string, string>> = {}): string[] {
  const l = h.link, a = h.all;
  const sk = Object.entries(l.skipped).sort((p, q) => q[1] - p[1] || cmp(p[0], q[0])).slice(0, 4).map(([k, v]) => `${k} ${v}`).join("・");
  const ord = (xs: MapTreeHitOrderRow[]) => xs.slice(0, 3).map((x, i) => `${i + 1}. ${mapTreeHitKeyJa(x.key, names)} 外れ ${x.miss}/${x.n}（当たり ${x.pct}%・判断だけ ${x.judgePct}%${x.top.length ? `・多い外れ: ${x.top.map(([k, v]) => `${k} ${v}`).join("／")}` : ""}）`).join(" ");
  return [
    `### 地図の木の枝ごとの判断の当たり（#2012・${h.v}・本番の見張りの竹内さん本人の番・9月〜の全部・LLM 0）`,
    `- 見張りの番 ${l.watch}（試し ${l.test}）・結べない ${l.unlinked}・木の外 ${l.outside}・数えない理由 ${Object.values(l.skipped).reduce((s, v) => s + v, 0)}（${sk || "—"}）・数えた番 ${l.counted}`,
    `- 当たり（判断も AIX の種類も）${pct(a.hit, a.n) ?? "—"}%（${a.n}）・判断だけ ${pct(a.judge, a.n) ?? "—"}%・AIX の種類 ${cellPct(a.kind)}・竹内さんの一手ごと: 返信 ${cellPct(a.move.reply)}・AIX ${cellPct(a.move.aix)}・返信＋AIX ${cellPct(a.move.both)}・${MAP_TREE_HIT_RECENT_DAYS}日の窓 ${cellPct(a.recent)}（見張り）`,
    `- 直す順（3段目の厚い節・数えた番 ${MAP_TREE_HIT_MIN_N} 以上・外れの多い順）: ${ord(h.order) || "—"}`,
    `- 2段目（駅:場面）: ${ord(h.order2) || "—"}`,
  ];
}
