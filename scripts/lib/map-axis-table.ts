// scripts/lib/map-axis-table.ts — 地図を軸の点検の1枚の表（台帳 #1762・柱4・純関数・DB/LLM なし）
//
// 2026-12-27 作業員W1（統括役 12/27 4時「8時まで: 試験の要らない柱4 の子を1つ」・#1762 の題「駅・分かれ道ごとに 土台（材料・決まり）／
//   連携（ブレインに届くか）／統括（判断書 #1720 がその駅で候補を絞れているか）／把握（駅の読みの当たり）の4つを1枚の表にし、穴を台帳へ
//   （地図の穴の todo の行もこの表で片付ける）」・KB 632f50ea・75e7121d）
//   行＝申込までの地図の駅（12）と分かれ道（17）。鍵は route-station-daily.stationKey と同じ（分かれ道は「分:<id>」）。
//   4つの欄は、どれも今ある数を並べるだけ（新しい数え方は作らない）:
//     土台 … 竹内さんの全部の記録の番（route-record-snapshot・5/30〜）・作戦の表の葉（進める／待つ）・葉と作戦に結んだ決まり（KB の頭8字）・
//            竹内さんの一手（記録の上位・n≥2・10まで）のうち、その駅の葉の最初の手に入っている番の割合（覆い）
//     連携 … 本番の判断の記録（brain_decision_logs.digest）の番のうち、駅の部品の印（MAP_STATION_MARKS）が1つでも付いた番の割合と主な印
//            （地図の1行 digest.ar は毎番届いている＝数えない。駅ごとの部品が届いたかを見る）
//     統括 … 判断書（digest.cdv）とスタッフの最初の一手（見張り）の突き合わせ＝conductor-decision-hand.handAggregate を駅ごとに
//     把握 … 毎朝の route:station:<鍵>:here／next／progress（app/lib/route-station-daily・竹内さんの番）
//   穴の線は仮（MAP_AXIS_LINES・統括役が決める）。穴は型に分ける（同じ型は台帳の1行に束ねる・柱9）。
//   ①形: 駅ごとの横並びの表（順に行う手ではない）。②前提: 読むのは数と鍵の名前だけ（本文・名前・会話 id は持たない）。
//   ③入れ物: 1枚の表（memory/map_axis_table.md）と quality_daily の1行（map_axis:holes・--write の時だけ）。
import { ROUTE_NODES, ROUTE_BRANCHES, type RouteNodeId, type RouteBranchId } from "../../app/lib/apply-route-map";
import { STRATEGY_LEAVES, STRATEGIES, leafFirstActs, strategyHoleOf, type StrategyLeaf, type StrategyId, type Strategy, type StrategyHole } from "../../app/lib/strategy-table";
import { ROUTE_RECORD, ROUTE_RECORD_META, type RouteRecordRow } from "../../app/lib/route-record-snapshot";
import { handAggregate, type HandTurn } from "../../app/lib/conductor-decision-hand";
import { stationKey } from "../../app/lib/route-station-daily";

export const MAP_AXIS_V = "2026-12-27-w1";
export const MAP_AXIS_METRIC = "map_axis:holes";

/** 駅ごとの部品の印（memory/map_brain_reach_table.md の 2-1 の地図の子と、駅で引く行）。地図の1行（digest.ar・route_brief）は毎番なので入れない */
export const MAP_STATION_MARKS: readonly string[] = [
  "route_substate", "substate_fact", "station_state", "viewed_state", "viewing_scheduled_state", "move_in_later_state", "new_arrival_wait_state",
  "route_backplan", "backplan_next_stone", "route_path_line", "route_estimate_next", "brought_check_pending", "route_move_in_later_split",
  "interest_leaf", "route_next_by_turn", "branch_split", "station_ours_split", "substate_also_at", "route_lapsed_viewing",
  "route_ack_setup_not_today", "route_greeting_sent_skip", "route_type_material", "deal_flow_pre_apply", "deal_flow_intake",
  "mindset_station", "chain_insight", "info_fill", "route_strategy", "route_arm", "scene_tree", "condition_map",
  // 2026-12-28 作業員W1（#1964）: 駅の想定の1行（駅ごとの次の駅・一手ごとの次の駅・申込の見込み・STATION_EXPECT_LINE 既定 off）
  "station_expect",
  // 2026-12-28 作業員W1（#2004 ④）: 木の節の1行（竹内さん本人の番の木の今の節とその節の本人の一手・MAP_TREE_LINE 既定 off）
  "map_tree",
  // 2026-12-28 作業員W1（#2003）: 逆算の道の1行（今の駅から1手先の駅を k 通り・その先は申込まで・MAP_TREE_ROUTES_LINE 既定 off）
  "map_tree_routes",
  // 2026-12-29 作業員W1（#2003 手5）: 道の当てはめの1行（今の駅の次の駅の全部を数で 当てはまりそう／少ない／数で外せる に分ける・MAP_TREE_ROUTES_FIT 既定 off）
  "map_tree_routes_fit",
  // 2026-12-30 作業員W1（#2003 L2 の2段目）: 道の当てはめの1行の後ろのブレインが道ごとに判断する道（BRAIN_ROUTE_FIT 既定 off）
  "brain_route_fit",
];

/** 入口の統括へ渡す行の印（ブレインの材料そのものではない）。連携は「ブレインの材料だけ」の割合も別に出し、穴はそちらで見る */
export const MAP_INTAKE_MARKS: readonly string[] = ["deal_flow_intake"];
/** 申込以降は対象外（memory の project_post_apply_out_of_scope: 申込以降は対象外・審査落ち→切り替えだけ）＝土台の穴にしない */
export const MAP_AXIS_OUT_OF_SCOPE: readonly string[] = ["applying", "won"];

/** 穴の線（仮・統括役が決める） */
export const MAP_AXIS_LINES = {
  /** 土台: 竹内さんの記録の番がこれより少ない＝薄い */
  recordMin: 10,
  /** 土台: 竹内さんの一手の覆い（%）がこれより低い */
  coverMin: 50,
  /** 連携: 番がこれ以上ある駅だけ見る */
  linkMinN: 5,
  /** 統括: 番がこれ以上ある駅だけ見る・候補に入る（%）がこれより低い */
  conductorMinN: 5,
  candsMin: 50,
  /** 把握: n がこれ以上ある駅だけ見る・今どこ（%）・次の一手（%）がこれより低い */
  graspMinN: 10,
  hereMin: 70,
  nextMin: 50,
} as const;
export type MapAxisLines = { [K in keyof typeof MAP_AXIS_LINES]: number };

const pct = (k: number, n: number): number | null => (n ? Math.round((k / n) * 1000) / 10 : null);

/** 表の行の鍵（駅は地図の順・分かれ道はその後） */
export function mapAxisKeys(): string[] {
  return [...(Object.keys(ROUTE_NODES) as RouteNodeId[]), ...(Object.keys(ROUTE_BRANCHES) as RouteBranchId[]).map((b) => `分:${b}`)];
}
export function keyNameOf(key: string): string {
  if (key.startsWith("分:")) return ROUTE_BRANCHES[key.slice(2) as RouteBranchId]?.name ?? key;
  return ROUTE_NODES[key as RouteNodeId]?.name ?? key;
}

// ── 土台 ──
export type FoundationCell = {
  recordN: number; push: number; wait: number; kb: string[]; cover: number | null; coverN: number;
  /** 覆いの出どころ: turns＝全部の記録の番ごとに作戦の表の葉に入るか（合図つき・matchStrategyLeaf）／snapshot＝写しの上位の一手だけの近い値 */
  coverSrc: "turns" | "snapshot";
  /** 葉に入らない訳（全部の記録の番ごと・strategyHoleOf） */
  coverHoles: Partial<Record<StrategyHole, number>>;
  /** 葉の最初の手に無い竹内さんの一手（番の多い順・3つまで）＝作戦の表に足す葉の候補 */
  uncovered: Array<[string, number]>;
};
/** その鍵で入る葉: 駅は stations にある葉・分かれ道は branches にある葉と、どこにも当たる広い葉（generic） */
export function leavesOfKey(key: string, leaves: readonly StrategyLeaf[] = STRATEGY_LEAVES): StrategyLeaf[] {
  if (key.startsWith("分:")) {
    const b = key.slice(2) as RouteBranchId;
    return leaves.filter((l) => (l.branches ?? []).includes(b) || l.generic === true);
  }
  return leaves.filter((l) => l.stations.includes(key as RouteNodeId));
}
/** 全部の記録の1番（駅・分かれ道・合図・竹内さんの一手だけ・本文なし） */
export type RecordTurn = { station: string | null; branch: string | null; signals: readonly string[]; act: string | null };
export type CoverCell = { coverN: number; covered: number; holes: Partial<Record<StrategyHole, number>>; uncovered: Array<[string, number]> };
/** 竹内さんの番ごとに、その番の一手が作戦の表の葉に入るか（駅と分かれ道と合図で・strategy-table と同じ読み）。一手の読めない番は数えない */
export function coverFromTurns(turns: readonly RecordTurn[], leaves: readonly StrategyLeaf[] = STRATEGY_LEAVES): Map<string, CoverCell> {
  const out = new Map<string, CoverCell>();
  const miss = new Map<string, Map<string, number>>();
  for (const t of turns) {
    const key = t.branch ? `分:${t.branch}` : t.station;
    if (!key) continue;
    const hole = strategyHoleOf(t, leaves);
    if (hole === "no_act") continue;
    const c = out.get(key) ?? { coverN: 0, covered: 0, holes: {}, uncovered: [] };
    c.coverN++;
    if (hole === null) c.covered++;
    else {
      c.holes[hole] = (c.holes[hole] ?? 0) + 1;
      const m = miss.get(key) ?? new Map<string, number>();
      m.set(t.act as string, (m.get(t.act as string) ?? 0) + 1);
      miss.set(key, m);
    }
    out.set(key, c);
  }
  for (const [key, m] of miss) out.get(key)!.uncovered = [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3);
  return out;
}
export function foundationOf(
  key: string,
  rec: Readonly<Record<string, RouteRecordRow>> = ROUTE_RECORD,
  leaves: readonly StrategyLeaf[] = STRATEGY_LEAVES,
  strategies: Readonly<Record<StrategyId, Strategy>> = STRATEGIES,
  cover?: CoverCell | null,
): FoundationCell {
  const ls = leavesOfKey(key, leaves);
  const r = rec[key];
  const first = new Set(ls.flatMap(leafFirstActs));
  const acts = r?.acts ?? [];
  const coverN = acts.reduce((s, a) => s + a[1], 0);
  const covered = acts.filter((a) => first.has(a[0])).reduce((s, a) => s + a[1], 0);
  const kb = [...new Set(ls.flatMap((l) => [...l.kb, ...(strategies[l.strategy]?.kb ?? [])]))].sort();
  const uncovered = acts.filter((a) => !first.has(a[0])).map((a): [string, number] => [a[0], a[1]]).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const base = { recordN: r?.n ?? 0, push: ls.filter((l) => l.push === "進める").length, wait: ls.filter((l) => l.push === "待つ").length, kb };
  if (cover) return { ...base, cover: pct(cover.covered, cover.coverN), coverN: cover.coverN, coverSrc: "turns", coverHoles: cover.holes, uncovered: cover.uncovered };
  return { ...base, cover: pct(covered, coverN), coverN, coverSrc: "snapshot", coverHoles: {}, uncovered };
}

// ── 連携 ──
/** conv は数えるだけ（会話の数）・表にも記録にも出さない */
export type LinkTurn = { key: string; marks: readonly string[]; conv?: string | null };
export type LinkCell = {
  n: number;
  /** 会話の数（1つの会話の番が多い駅を見分ける） */
  convs: number;
  withPart: number; share: number | null;
  /** 入口の統括へ渡す行（MAP_INTAKE_MARKS）を除いた、ブレインの材料の部品が付いた番 */
  withBrain: number; shareBrain: number | null;
  top: Array<[string, number]>;
};
/** digest.ar（"node|branch|sub|v1"）→ 鍵（読めなければ null） */
export function keyOfAr(ar: unknown): string | null {
  if (typeof ar !== "string" || !ar.trim()) return null;
  const [node, branch] = ar.split("|");
  if (!node && !branch) return null;
  return stationKey(node || null, branch || null);
}
/** digest.mtk（"a,b,c"）→ 印の名前 */
export const marksOfMtk = (mtk: unknown): string[] => (typeof mtk === "string" ? mtk.split(",").map((x) => x.trim()).filter(Boolean) : []);
export function linkCellsOf(turns: readonly LinkTurn[], marks: readonly string[] = MAP_STATION_MARKS, intakeMarks: readonly string[] = MAP_INTAKE_MARKS): Map<string, LinkCell> {
  const set = new Set(marks);
  const intake = new Set(intakeMarks);
  const by = new Map<string, LinkTurn[]>();
  for (const t of turns) by.set(t.key, [...(by.get(t.key) ?? []), t]);
  const out = new Map<string, LinkCell>();
  for (const [key, ts] of by) {
    const count = new Map<string, number>();
    let withPart = 0, withBrain = 0;
    for (const t of ts) {
      const hit = [...new Set(t.marks.filter((m) => set.has(m)))];
      if (hit.length) withPart++;
      if (hit.some((m) => !intake.has(m))) withBrain++;
      for (const m of hit) count.set(m, (count.get(m) ?? 0) + 1);
    }
    const top = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3);
    out.set(key, { n: ts.length, convs: new Set(ts.map((t) => t.conv).filter(Boolean)).size, withPart, share: pct(withPart, ts.length), withBrain, shareBrain: pct(withBrain, ts.length), top });
  }
  return out;
}

// ── 統括 ──
export type ConductorTurn = HandTurn & { key: string };
export type ConductorCell = { n: number; cands: number | null; pick: number | null; candsAvg: number | null; tkN: number; tkCands: number | null };
const candsLenOf = (cdv: unknown): number | null => {
  const d = cdv && typeof cdv === "object" && !Array.isArray(cdv) ? (cdv as Record<string, unknown>) : null;
  if (!d || d.v !== "v1" || d.t === 1 || !Array.isArray(d.c)) return null;
  return d.c.filter((x) => typeof x === "string" && x).length;
};
export function conductorCellsOf(turns: readonly ConductorTurn[]): Map<string, ConductorCell> {
  const by = new Map<string, ConductorTurn[]>();
  for (const t of turns) by.set(t.key, [...(by.get(t.key) ?? []), t]);
  const out = new Map<string, ConductorCell>();
  for (const [key, ts] of by) {
    const agg = handAggregate(ts);
    const lens = ts.map((t) => candsLenOf(t.cdv)).filter((x): x is number => x != null);
    out.set(key, {
      n: agg.all.n, cands: agg.all.cands, pick: agg.all.pick,
      candsAvg: lens.length ? Math.round((lens.reduce((s, x) => s + x, 0) / lens.length) * 10) / 10 : null,
      tkN: agg.takeuchi.n, tkCands: agg.takeuchi.cands,
    });
  }
  return out;
}

// ── 把握 ──
export type GraspCell = { here: number | null; hereN: number; next: number | null; nextN: number; progress: number | null; progressN: number; day: string | null };
export type GraspRow = { day: string; metric: string; value: number | null; n: number | null };
const GRASP_RE = /^route:station:(.+):(here|next|progress)$/;
/** quality_daily の route:station:<鍵>:<here|next|progress>（竹内さんの番）→ 鍵ごとの一番新しい日の値 */
export function graspCellsOf(rows: readonly GraspRow[]): Map<string, GraspCell> {
  const latest = new Map<string, GraspRow>();
  for (const r of rows) {
    if (!GRASP_RE.test(r.metric)) continue;
    const cur = latest.get(r.metric);
    if (!cur || r.day > cur.day) latest.set(r.metric, r);
  }
  const out = new Map<string, GraspCell>();
  for (const r of latest.values()) {
    const m = GRASP_RE.exec(r.metric);
    if (!m) continue;
    const [, key, kind] = m;
    const c = out.get(key) ?? { here: null, hereN: 0, next: null, nextN: 0, progress: null, progressN: 0, day: null };
    const v = typeof r.value === "number" ? r.value : null;
    const n = r.n ?? 0;
    if (kind === "here") { c.here = v; c.hereN = n; } else if (kind === "next") { c.next = v; c.nextN = n; } else { c.progress = v; c.progressN = n; }
    if (!c.day || r.day > c.day) c.day = r.day;
    out.set(key, c);
  }
  return out;
}

// ── 穴 ──
export type MapAxisHole = "foundation_thin" | "foundation_no_leaf" | "foundation_cover" | "foundation_no_rule" | "link_base_only" | "conductor_cands" | "grasp_here" | "grasp_next";
export const MAP_AXIS_HOLE_JA: Readonly<Record<MapAxisHole, string>> = {
  foundation_thin: "土台: 竹内さんの記録の番が薄い",
  foundation_no_leaf: "土台: 作戦の表に葉が無い",
  foundation_cover: "土台: 竹内さんの一手の半分以上が葉に無い",
  foundation_no_rule: "土台: 葉に結んだ決まりが無い",
  link_base_only: "連携: ブレインの材料に駅の部品が1つも届いていない（地図の1行だけ）",
  conductor_cands: "統括: 判断書の候補にスタッフの一手が入らない",
  grasp_here: "把握: 今どこの読みが外れる",
  grasp_next: "把握: 次の一手が竹内さんと合わない",
};
const STRATEGY_HOLE_JA_SHORT: Partial<Record<StrategyHole, string>> = { no_station: "駅なし", no_leaf_at_station: "駅に葉なし", move_not_in_table: "一手が表に無い", signal_mismatch: "合図が合わない" };
/** 表の升に書く短い名 */
export const MAP_AXIS_HOLE_SHORT: Readonly<Record<MapAxisHole, string>> = {
  foundation_thin: "土台・薄い", foundation_no_leaf: "土台・葉なし", foundation_cover: "土台・覆い", foundation_no_rule: "土台・決まりなし",
  link_base_only: "連携・部品0", conductor_cands: "統括・候補外", grasp_here: "把握・今どこ", grasp_next: "把握・次の一手",
};
export const MAP_AXIS_HOLE_ORDER: readonly MapAxisHole[] = ["foundation_thin", "foundation_no_leaf", "foundation_cover", "foundation_no_rule", "link_base_only", "conductor_cands", "grasp_here", "grasp_next"];

export type MapAxisRow = {
  key: string; name: string;
  foundation: FoundationCell; link: LinkCell | null; conductor: ConductorCell | null; grasp: GraspCell | null;
  holes: MapAxisHole[];
  /** この鍵を指す開いた「地図の穴」の台帳の行 */
  ledger: number[];
};
export function holesOf(r: Pick<MapAxisRow, "foundation" | "link" | "conductor" | "grasp"> & { key?: string }, lines: MapAxisLines = MAP_AXIS_LINES): MapAxisHole[] {
  const h: MapAxisHole[] = [];
  const f = r.foundation;
  if (!(r.key && MAP_AXIS_OUT_OF_SCOPE.includes(r.key))) {
    if (f.recordN < lines.recordMin) h.push("foundation_thin");
    if (f.push + f.wait === 0) h.push("foundation_no_leaf");
    if (f.cover != null && f.coverN >= lines.recordMin && f.cover < lines.coverMin) h.push("foundation_cover");
    if (f.push + f.wait > 0 && f.kb.length === 0) h.push("foundation_no_rule");
  }
  if (r.link && r.link.n >= lines.linkMinN && r.link.withBrain === 0) h.push("link_base_only");
  if (r.conductor && r.conductor.n >= lines.conductorMinN && r.conductor.cands != null && r.conductor.cands < lines.candsMin) h.push("conductor_cands");
  if (r.grasp && r.grasp.hereN >= lines.graspMinN && r.grasp.here != null && r.grasp.here < lines.hereMin) h.push("grasp_here");
  if (r.grasp && r.grasp.nextN >= lines.graspMinN && r.grasp.next != null && r.grasp.next < lines.nextMin) h.push("grasp_next");
  return h;
}
/** 「地図の穴: route:progress_60d/station=<鍵>[/miss=…]」の題 → 鍵 */
export function ledgerHoleKeyOf(title: string): string | null {
  const m = /地図の穴: route:[a-z0-9_]+\/station=([^/\s]+)/.exec(title);
  return m ? m[1] : null;
}

export type MapAxisInput = {
  link: ReadonlyMap<string, LinkCell>;
  conductor: ReadonlyMap<string, ConductorCell>;
  grasp: ReadonlyMap<string, GraspCell>;
  ledger: ReadonlyArray<{ id: number; title: string }>;
  /** 全部の記録の番ごとの覆い（無ければ写しの近い値） */
  cover?: ReadonlyMap<string, CoverCell>;
  rec?: Readonly<Record<string, RouteRecordRow>>;
  leaves?: readonly StrategyLeaf[];
  lines?: MapAxisLines;
};
/** 表の行（地図の鍵の全部＋データにだけある鍵）。並びは地図の順 */
export function mapAxisRows(input: MapAxisInput, keys: readonly string[] = mapAxisKeys()): MapAxisRow[] {
  const all = [...keys, ...[...input.link.keys(), ...input.conductor.keys(), ...input.grasp.keys()].filter((k) => !keys.includes(k))];
  const uniq = [...new Set(all)];
  const ledgerBy = new Map<string, number[]>();
  for (const w of input.ledger) { const k = ledgerHoleKeyOf(w.title); if (k) ledgerBy.set(k, [...(ledgerBy.get(k) ?? []), w.id].sort((a, b) => a - b)); }
  return uniq.map((key) => {
    const base = { foundation: foundationOf(key, input.rec, input.leaves, undefined, input.cover?.get(key) ?? null), link: input.link.get(key) ?? null, conductor: input.conductor.get(key) ?? null, grasp: input.grasp.get(key) ?? null };
    return { key, name: keyNameOf(key), ...base, holes: holesOf({ key, ...base }, input.lines), ledger: ledgerBy.get(key) ?? [] };
  });
}

/** 穴の型ごとの鍵（当たる番＝本番の番か記録の番の多い順） */
export function holesByType(rows: readonly MapAxisRow[]): Record<MapAxisHole, string[]> {
  const weight = (r: MapAxisRow) => (r.link?.n ?? 0) * 1000 + r.foundation.recordN;
  const out = Object.fromEntries(MAP_AXIS_HOLE_ORDER.map((h) => [h, [] as string[]])) as Record<MapAxisHole, string[]>;
  for (const r of [...rows].sort((a, b) => weight(b) - weight(a))) for (const h of r.holes) out[h].push(r.key);
  return out;
}

// ── 連携の訳: 駅の部品の印ごとに、本番に出ているか・出ない時はスイッチのどの段か（3041baaa「作った部品が本番に届いているか・足すより先につなぐ」）──
/** 印を出すスイッチ1つ（def＝コードの既定の段・null は段の名簿の外＝env だけ／table＝段の表 rollout_overrides の段・null は行なし） */
export type MarkSwitch = { name: string; def: string | null; table: string | null };
export type MarkWhyInput = { mark: string; n: number; switches: readonly MarkSwitch[] };
export type MarkWhy = "seen" | "up_but_zero" | "built_off" | "env_only" | "no_switch";
export const MARK_WHY_ORDER: readonly MarkWhy[] = ["seen", "up_but_zero", "built_off", "env_only", "no_switch"];
export const MARK_WHY_JA: Readonly<Record<MarkWhy, string>> = {
  seen: "本番で出ている",
  up_but_zero: "段は上がっているのに出ていない（その駅の番が無い・YUMA だけの段・書き手の印のどれか＝持ち主が確かめる）",
  // built_off の別の意味: 地図の軸の印の訳（スイッチのコードの既定が off で段の表に行が無い）。台帳の段の built_off（scripts/work-items.ts）ではない・2027-01-02 #2252
  built_off: "作ったまま off（コードの既定 off・段の表に行なし）",
  env_only: "段の名簿の外（env だけで入る・段の表で上げられない）で出ていない",
  no_switch: "印を出すスイッチが名簿に無いまま出ていない",
};
const isUp = (s: string | null) => !!s && s !== "off";
export function markWhyOf(x: MarkWhyInput): MarkWhy {
  if (x.n > 0) return "seen";
  if (!x.switches.length) return "no_switch";
  if (x.switches.some((s) => isUp(s.table) || (s.table === null && isUp(s.def)))) return "up_but_zero";
  if (x.switches.every((s) => s.def === null && s.table === null)) return "env_only";
  return "built_off";
}
export function markWhyGroups(xs: readonly MarkWhyInput[]): Record<MarkWhy, MarkWhyInput[]> {
  const out = Object.fromEntries(MARK_WHY_ORDER.map((w) => [w, [] as MarkWhyInput[]])) as Record<MarkWhy, MarkWhyInput[]>;
  for (const x of xs) out[markWhyOf(x)].push(x);
  for (const w of MARK_WHY_ORDER) out[w].sort((a, b) => b.n - a.n || a.mark.localeCompare(b.mark));
  return out;
}
const swStr = (s: MarkSwitch) => `${s.name}（${s.table !== null ? `表 ${s.table}` : s.def !== null ? `既定 ${s.def}` : "env だけ"}）`;

const v = (x: number | null | undefined, unit = "%") => (x == null ? "—" : `${x}${unit}`);
/** 1枚の表（markdown・本文なし） */
export function mapAxisMarkdown(rows: readonly MapAxisRow[], meta: { at: string; linkDays: number; linkTurns: number; handFrom: string; handTurns: number; graspDay: string | null; coverTurns?: number; lines?: MapAxisLines; markWhy?: readonly MarkWhyInput[] }): string {
  const lines = meta.lines ?? MAP_AXIS_LINES;
  const out: string[] = [];
  out.push("# 地図を軸の点検の1枚の表（台帳 #1762・柱4）");
  out.push("");
  out.push(`- 作った時: ${meta.at}（scripts/audit-map-axis.ts・版 ${MAP_AXIS_V}・LLM 0・本文と名前は読まない）`);
  out.push(`- 土台: 竹内さんの全部の記録 ${ROUTE_RECORD_META.from}〜${ROUTE_RECORD_META.to}（${ROUTE_RECORD_META.turns}番・指紋 ${ROUTE_RECORD_META.fingerprint}）と作戦の表の葉。覆いは${meta.coverTurns ? `全部の記録の番ごと（${meta.coverTurns}番・駅と分かれ道と合図で葉に入るか・strategy-table-readout と同じ当て方。作戦の表は同じ記録の読み出しで作ってきたので記録の中の当てはまり＝本番で当たるかは把握の次の一手で見る）` : "写しの上位の一手だけの近い値（全部の記録が読めない時）"}`);
  out.push(`- 連携: 本番の判断の記録の直近 ${meta.linkDays}日 ${meta.linkTurns}番（YUMA を除く）・駅の部品の印 ${MAP_STATION_MARKS.length}種（うち入口の統括へ渡す行 ${MAP_INTAKE_MARKS.join("・")} は「ブレインの材料」から除く・穴はブレインの材料で見る）`);
  out.push(`- 統括: 判断書（${meta.handFrom} から）とスタッフの最初の一手を突き合わせた ${meta.handTurns}番（見張りの判定のある番・YUMA を除く）`);
  out.push(`- 把握: 毎朝の route:station:<鍵>:here／next／progress（${meta.graspDay ?? "—"}・竹内さんの番）`);
  out.push(`- 穴の線（仮・統括役が決める）: 記録 ${lines.recordMin}番未満・覆い ${lines.coverMin}% 未満・連携は ${lines.linkMinN}番以上で部品 0・統括は ${lines.conductorMinN}番以上で候補に入る ${lines.candsMin}% 未満・把握は n ${lines.graspMinN} 以上で今どこ ${lines.hereMin}% 未満／次の一手 ${lines.nextMin}% 未満`);
  out.push("");
  out.push("| 駅・分かれ道 | 土台（記録の番・葉 進/待・決まり・竹内さんの一手の覆い） | 連携（番（会話）・部品が届いた番・うちブレインの材料・主な印） | 統括（番・候補に入る・選んだ手と合う・候補の数・竹内さんの番） | 把握（今どこ・次の一手・進んだ） | 穴 | 台帳の地図の穴 |");
  out.push("|---|---|---|---|---|---|---|");
  for (const r of rows) {
    const f = r.foundation;
    const fd = `${f.recordN}・${f.push}/${f.wait}・${f.kb.length}・${v(f.cover)}${f.coverN ? `（${f.coverN}）` : ""}`;
    const lk = r.link ? `${r.link.n}（${r.link.convs}会話）・${r.link.withPart}（${v(r.link.share)}）・ブレインの材料 ${r.link.withBrain}（${v(r.link.shareBrain)}）${r.link.top.length ? `・${r.link.top.map(([m, n]) => `${m} ${n}`).join("／")}` : ""}` : "—";
    const cd = r.conductor ? `${r.conductor.n}・${v(r.conductor.cands)}・${v(r.conductor.pick)}・${v(r.conductor.candsAvg, "")}・竹内さん ${r.conductor.tkN}（${v(r.conductor.tkCands)}）` : "—";
    const gr = r.grasp ? `${v(r.grasp.here)}（${r.grasp.hereN}）・${v(r.grasp.next)}（${r.grasp.nextN}）・${v(r.grasp.progress)}（${r.grasp.progressN}）` : "—";
    const hs = r.holes.map((h) => MAP_AXIS_HOLE_SHORT[h]).join("・");
    const scope = MAP_AXIS_OUT_OF_SCOPE.includes(r.key) ? "（申込以降は対象外）" : "";
    out.push(`| ${r.name}（${r.key}）${scope} | ${fd} | ${lk} | ${cd} | ${gr} | ${hs} | ${r.ledger.map((x) => `#${x}`).join("・")} |`);
  }
  out.push("");
  out.push("## 穴の型ごと（当たる番の多い順）");
  out.push("");
  const by = holesByType(rows);
  for (const h of MAP_AXIS_HOLE_ORDER) {
    if (!by[h].length) continue;
    out.push(`- ${MAP_AXIS_HOLE_JA[h]}: ${by[h].length}（${by[h].map(keyNameOf).join("・")}）`);
    if (h === "foundation_cover") for (const k of by[h]) {
      const r = rows.find((x) => x.key === k);
      if (r?.foundation.uncovered.length) out.push(`  - ${keyNameOf(k)}: 葉に入らない竹内さんの一手 ${r.foundation.uncovered.map(([a, n]) => `${a} ${n}`).join("・")}${Object.keys(r.foundation.coverHoles).length ? `（訳: ${Object.entries(r.foundation.coverHoles).map(([h, n]) => `${STRATEGY_HOLE_JA_SHORT[h as StrategyHole] ?? h} ${n}`).join("・")}）` : ""}`);
    }
  }
  if (meta.markWhy?.length) {
    out.push("");
    out.push(`## 連携の訳（駅の部品の印 ${meta.markWhy.length}種・本番の直近 ${meta.linkDays}日）`);
    out.push("");
    const g = markWhyGroups(meta.markWhy);
    for (const w of MARK_WHY_ORDER) {
      if (!g[w].length) continue;
      out.push(`- ${MARK_WHY_JA[w]}: ${g[w].length}（${g[w].map((x) => `${x.mark}${w === "seen" ? ` ${x.n}番` : ""}${x.switches.length && w !== "seen" ? ` ← ${x.switches.map(swStr).join("・")}` : ""}`).join("／")}）`);
    }
  }
  return out.join("\n") + "\n";
}

// ── 夜の鎖の --write（統括役 12/27 4時台の OK の条件: ①1日1行の上書き ③22〜8時の夜の鎖だけ・LLM 0）──
/** quality_daily の一意の鍵（quality_daily_uniq＝day・metric・scope）。upsert をこの鍵で当てる＝同じ日に回し直しても1行 */
export const MAP_AXIS_UPSERT_ON = "day,metric,scope";
/** 書いてよい時（JST 22時〜翌8時の前＝夜の鎖の時間だけ）。昼の手の回しは表（--out）だけ */
export function mapAxisNightWindowOk(nowMs: number): boolean {
  const h = new Date(nowMs + 9 * 3_600_000).getUTCHours();
  return h >= 22 || h < 8;
}
type UpsertClient = { from: (t: string) => { upsert: (rows: unknown[], o: { onConflict: string }) => PromiseLike<{ error: { message: string } | null }> } };
/** 1日1行の上書き（読み手は呼ぶ側・ここは書くだけ） */
export async function writeMapAxisDaily(sb: UpsertClient, row: ReturnType<typeof mapAxisQualityRow>): Promise<void> {
  const { error } = await sb.from("quality_daily").upsert([row], { onConflict: MAP_AXIS_UPSERT_ON });
  if (error) throw new Error(`quality_daily ${row.metric}: ${error.message}`);
}

/** quality_daily の1行（穴の数・鍵ごとの穴は detail に） */
export function mapAxisQualityRow(rows: readonly MapAxisRow[], day: string, source = "scripts/audit-map-axis.ts") {
  const by = holesByType(rows);
  const total = rows.reduce((s, r) => s + r.holes.length, 0);
  const withData = rows.filter((r) => r.link || r.conductor || r.grasp || r.foundation.recordN > 0).length;
  return {
    day, metric: MAP_AXIS_METRIC, scope: "all", value: total, n: withData, source,
    detail: {
      v: MAP_AXIS_V,
      byType: Object.fromEntries(MAP_AXIS_HOLE_ORDER.map((h) => [h, by[h].length])),
      keys: rows.filter((r) => r.holes.length).map((r) => ({ k: r.key, h: r.holes, l: r.ledger })),
    },
  };
}
