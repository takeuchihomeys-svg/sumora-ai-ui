// scripts/lib/part-place.ts — ブレインの材料の部品（PART_ROWS）を流れの手（ENTRY_ORDER ⓪〜⑦・一手・下流）に置き、手ごとに 持つ→届く→使う→反映 を数える
//   （台帳 #1770・#2066・純・LLM 0・DB 0）
//
// 2026-12-30 統括役（竹内さん 12/29 17時台「何通りもやってさ、どれが一番いいんかっていうのが、ちゃんと試験してさ」「じゃあどの順番がいいかとかっていうのをちゃんと把握して」
//   ・KB 5e4aef1e・bbf36ee2「試験は連携を確かめる」）: #2078（順番と組み合わせを試験で比べる）と #2079（試験のたびの振り返り）の前に、手ごとに部品が届いて使われているかを
//   数で見えるようにする（届いていない部品は比べない）。12/29 の置く表は台帳の行のあるスイッチだけを数え、部品 161 のうち手に置けたのは 56 だった。
// 理解の書面:
//   ① 形＝順に行う手（⓪→①→②→③→④→⑤→⑥→一手→⑦・下流）に部品を置く分け（分かれ道ではない）。数は部品ごとの4つ（part-reach.ts の partReachTable）を手で束ねる
//   ② 前提＝部品の名前のスイッチ名で引く（地図の行が入る手 → 置く表 FLOW_PLACEMENT → この表 PART_PLACEMENT の順）。名前にスイッチ名が無い部品だけこの表に書く。
//            どこにも無い部品は「置けない」（理由つき・0 にするのが目当て）
//   ③ 入れ物＝手の正本は ENTRY_ORDER の rows（地図の行）と FLOW_PLACEMENT（地図に無いスイッチ）。この表に地図や置く表で決まる部品を書かない（試験 part-place が止める）。
//            数は毎朝の own:_reach:summary の detail.byPlace と試験の報告に同じ関数で出す（新しい物差しの名前は作らない）
//   ④ 言い直し＝順番を比べる前に、どの手の部品が実際に持たれ・使われ・反映されているかを手ごとに出す
import { PART_ROWS, partReachSummary, type PartReachCount, type PartReachSummary } from "../../app/lib/part-reach";
import type { OwnRow } from "../../app/lib/conductor-ownership";
import { LINKAGE_MAP } from "../../app/lib/linkage-map";
import { ENTRY_ORDER, type EntryStep } from "../../app/lib/entry-order";
import { FLOW_PLACEMENT, DOWNSTREAM_ORDER, DOWNSTREAM_LABEL, type PlaceId } from "./flow-placement";

/** 名前にスイッチ名が無い部品だけ（地図の行・置く表で手が決まる部品は書かない） */
export const PART_PLACEMENT: Readonly<Record<string, PlaceId>> = {
  near_opinion: "aixmeta_rag", // 近い番の意見（竹内さんの近い番の最初の一手・#1765）＝⓪ の近い番
  far_move_in_search_now: "goal", // 入居が先の今から探す（#737）＝次の一手（ROUTE_MOVE_IN_LATER_SPLIT と同じ手）
  decision_desk: "act", // 判断書の勧め（記録だけ）: AIX の統括の選び
  decision_map: "act", // 判断書の勧め: 地図の次の手
  decision_feel: "act", // 判断書の勧め: 気持ちの表の次
  decision_pri: "act", // 判断書の勧め: 優先の AIX
  asks_map: "next", // お客様の頼み事の地図（晩の数えだけ・材料にはまだ渡さない＝物差し）
};

export const PART_SWITCH_RE = /[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+/g;
/** 部品の名前の中のスイッチ名（出た順・重なりなし） */
export function switchesOfPartName(name: string): string[] {
  return [...new Set(String(name ?? "").match(PART_SWITCH_RE) ?? [])];
}

export type PartPlaceHow = "map" | "table" | "part";
export type PartPlace = { key: string; place: PlaceId | null; how: PartPlaceHow | null; sw: string | null; why: string };
type MapRowLite = { id: string; switches: readonly string[]; readerSwitches: readonly string[] };
export type PlaceSources = {
  steps?: ReadonlyArray<Pick<EntryStep, "id" | "rows">>;
  mapRows?: ReadonlyArray<MapRowLite>;
  table?: Readonly<Record<string, PlaceId>>;
  partTable?: Readonly<Record<string, PlaceId>>;
};

function indexOf(src: PlaceSources) {
  const steps = src.steps ?? ENTRY_ORDER, mapRows = src.mapRows ?? LINKAGE_MAP;
  const rowStep = new Map<string, PlaceId>();
  for (const s of steps) for (const r of s.rows) if (!rowStep.has(r)) rowStep.set(r, s.id);
  const swRows = new Map<string, string[]>();
  // 作る側のスイッチの行を先に（読む側の親のスイッチの行は後ろ）
  for (const r of mapRows) for (const sw of r.switches) swRows.set(sw, [...(swRows.get(sw) ?? []), r.id]);
  for (const r of mapRows) for (const sw of r.readerSwitches) if (!(swRows.get(sw) ?? []).includes(r.id)) swRows.set(sw, [...(swRows.get(sw) ?? []), r.id]);
  return { rowStep, swRows, table: src.table ?? FLOW_PLACEMENT, partTable: src.partTable ?? PART_PLACEMENT };
}

/** 1部品の手（地図の行の手 → 置く表 → 部品の表）。置けない時は place null と理由 */
export function partPlaceOf(row: Pick<OwnRow, "key" | "name">, src: PlaceSources = {}): PartPlace {
  const { rowStep, swRows, table, partTable } = indexOf(src);
  const sws = switchesOfPartName(row.name);
  let onMapNoStep: string | null = null;
  for (const sw of sws) {
    const rows = swRows.get(sw) ?? [];
    const hit = rows.find((r) => rowStep.has(r));
    if (hit) return { key: row.key, place: rowStep.get(hit) as PlaceId, how: "map", sw, why: `地図の行 ${hit}` };
    const t = table[sw];
    if (t) return { key: row.key, place: t, how: "table", sw, why: "置く表" };
    if (rows.length && !onMapNoStep) onMapNoStep = `${sw} の地図の行 ${rows[0]} がどの手の rows にも無い（入口の手の配列に足す）`;
  }
  const p = partTable[row.key];
  if (p) return { key: row.key, place: p, how: "part", sw: null, why: "部品の表" };
  const why = onMapNoStep ?? (sws.length ? `スイッチ ${sws.join("・")} が地図にも置く表にも無い（置く表に1行）` : "名前にスイッチ名が無い（部品の表 PART_PLACEMENT に1行）");
  return { key: row.key, place: null, how: null, sw: null, why };
}

export function partPlacesOf(rows: readonly Pick<OwnRow, "key" | "name">[] = PART_ROWS, src: PlaceSources = {}): Map<string, PartPlace> {
  return new Map(rows.map((r) => [r.key, partPlaceOf(r, src)]));
}

/** 部品の表の点検（純）: 知らない部品・知らない手・地図か置く表で決まる部品を二重に書いた（正本が2つ） */
export function partPlacementProblems(rows: readonly Pick<OwnRow, "key" | "name">[] = PART_ROWS, src: PlaceSources = {}): string[] {
  const partTable = src.partTable ?? PART_PLACEMENT;
  const steps = src.steps ?? ENTRY_ORDER;
  const ok = new Set<string>([...steps.map((s) => s.id), ...DOWNSTREAM_ORDER]);
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const out: string[] = [];
  for (const [k, p] of Object.entries(partTable)) {
    if (!ok.has(p)) out.push(`${k}: 知らない手 ${p}`);
    const r = byKey.get(k);
    if (!r) { out.push(`${k}: 部品の表（PART_ROWS）に無い`); continue; }
    const derived = partPlaceOf(r, { ...src, partTable: {} });
    if (derived.place) out.push(`${k}: ${derived.why} で手が決まる（部品の表にも書いた＝正本が2つ）`);
  }
  return out;
}

// ---- 手ごとの数 ----
export const UNPLACED = "unplaced" as const;
export type PlaceKey = PlaceId | typeof UNPLACED;
export type PlaceReach = {
  place: PlaceKey; no: string; label: string;
  keys: string[];
  summary: PartReachSummary;
  /** 持つのある部品のうち、届くを数えた（届くの印のある）部品 */
  deliveredCounted: number;
  heldKeys: string[];
  /** 持つのある部品のうち、使うを1番も数えられなかった部品 */
  gapUsedKeys: string[];
  /** 持つのある部品のうち、反映を番でも試験の対でも数えられなかった部品（lift だけ） */
  liftOnlyKeys: string[];
};

/** 並び: 入口の手の配列 → 下流 → 置けない */
export function placeOrder(steps: ReadonlyArray<Pick<EntryStep, "id" | "no" | "label">> = ENTRY_ORDER): Array<{ place: PlaceKey; no: string; label: string }> {
  return [
    ...steps.map((s) => ({ place: s.id as PlaceKey, no: s.no, label: s.label })),
    ...DOWNSTREAM_ORDER.map((d) => ({ place: d as PlaceKey, no: "下流", label: DOWNSTREAM_LABEL[d] })),
    { place: UNPLACED, no: "?", label: "置けない部品" },
  ];
}

export function partReachByPlace(cs: readonly PartReachCount[], places: ReadonlyMap<string, PartPlace>, steps: ReadonlyArray<Pick<EntryStep, "id" | "no" | "label">> = ENTRY_ORDER): PlaceReach[] {
  const of = (c: PartReachCount): PlaceKey => places.get(c.key)?.place ?? UNPLACED;
  const refl = (c: PartReachCount) => c.reflected.of > 0 || (c.pair?.of ?? 0) > 0;
  return placeOrder(steps).map(({ place, no, label }): PlaceReach => {
    const sub = cs.filter((c) => of(c) === place);
    const held = sub.filter((c) => c.hold > 0);
    return {
      place, no, label,
      keys: sub.map((c) => c.key),
      summary: partReachSummary(sub),
      deliveredCounted: held.filter((c) => c.delivered.of > 0).length,
      heldKeys: held.map((c) => c.key),
      gapUsedKeys: held.filter((c) => c.used.of === 0).map((c) => c.key),
      liftOnlyKeys: held.filter((c) => !refl(c)).map((c) => c.key),
    };
  }).filter((r) => r.place !== UNPLACED || r.keys.length > 0);
}

/** 人が読む形（数だけ・部品の鍵まで・本文や目印の中身は出さない） */
export function partPlaceLines(byPlace: readonly PlaceReach[], label: string, places?: ReadonlyMap<string, PartPlace>): string[] {
  const L: string[] = [
    `### 手ごとの連携の4つ（持つ→届く→使う→反映・${label}・部品を手に置く表 scripts/lib/part-place.ts）`,
    "| 手 | 部品 | 持つ | 届く 数えた | 使う 数えた | 使うの目印が無い | 反映 番で数えた | lift だけ | lift 近づいた／遠のいた |",
    "|---|---|---|---|---|---|---|---|---|",
  ];
  for (const r of byPlace) {
    const s = r.summary;
    L.push(`| ${r.no} ${r.label} | ${s.parts} | ${s.held} | ${r.deliveredCounted} | ${s.usedCounted} | ${s.gapUsed}${r.gapUsedKeys.length ? `（${r.gapUsedKeys.slice(0, 4).join("・")}${r.gapUsedKeys.length > 4 ? " ほか" : ""}）` : ""} | ${s.reflectCounted} | ${s.reflectLiftOnly} | ${s.liftUp}／${s.liftDown} |`);
  }
  const un = byPlace.find((r) => r.place === UNPLACED);
  if (un && un.keys.length) {
    L.push(`置けない部品 ${un.keys.length}: ${un.keys.slice(0, 8).map((k) => `${k}（${places?.get(k)?.why ?? "理由なし"}）`).join("・")}${un.keys.length > 8 ? " ほか" : ""}`);
  } else L.push("置けない部品 0（全部の部品が手にある）");
  return L;
}

/** own:_reach:summary の detail に入れる短い形（数と部品の鍵だけ） */
export function partPlaceDetail(byPlace: readonly PlaceReach[]): Record<string, { parts: number; held: number; delivered: number; usedCounted: number; gapUsed: number; reflectCounted: number; liftOnly: number; liftUp: number; liftDown: number; gapUsedKeys?: string[] }> {
  return Object.fromEntries(byPlace.map((r) => [r.place, {
    parts: r.summary.parts, held: r.summary.held, delivered: r.deliveredCounted, usedCounted: r.summary.usedCounted, gapUsed: r.summary.gapUsed,
    reflectCounted: r.summary.reflectCounted, liftOnly: r.summary.reflectLiftOnly, liftUp: r.summary.liftUp, liftDown: r.summary.liftDown,
    ...(r.gapUsedKeys.length ? { gapUsedKeys: r.gapUsedKeys.slice(0, 12) } : {}),
  }]));
}
