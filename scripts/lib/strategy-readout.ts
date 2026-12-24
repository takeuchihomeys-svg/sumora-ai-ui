// scripts/lib/strategy-readout.ts — 作戦の表（app/lib/strategy-table.ts）に竹内さんの全部の番を当てて数える（台帳 #1681 段1・2026-12-25 作業員W1・純関数・DB/LLM なし）
//
// 材料: W2 の全部の記録の表（exam-cache/full-record/turns.jsonl・#1682 段1・押した AIX の重複を落とした後の物）。本文・名前・会話の id は出力に出さない（数だけ）。
// 数える物（数は表に書かず、ここで出す＝静的は正本・動的は出力）:
//   ・葉ごと: 入った番の数・確かな番の数・主の物差し「次の駅に N 日以内に進んだか」（統括役 12/25: 成約は1葉1〜2件と少ない）・会話の結末の内訳・駅の内訳
//     10件未満の葉には順位を付けない（STRATEGY_MEASURE.minRankN）。持ち主と目標の欄は W2 の名簿（#1676）のため（目標は空で渡す）
//     駅をまたぐ順位は駅の進みやすさが混ざる（内覧予定の駅は内覧済みへ進みやすい）＝比べは駅の中で（byStation・同じく10件未満は順位なし）
//   ・竹内さんの一手が葉に入る割合（全部・確かな番だけ）と、入らない訳（穴の種類）ごとの数・多い型
//   ・駅ごとの竹内さんの一手の数（STRATEGY_RULE_NOTES の見込みを数で確かめる）・駅ごとの進める／待つの数
// 範囲: scope=in の番だけ数える（申込以降 post_apply と時刻で送った挨拶は入れない＝このツールは申込まで）。進んだかの先は申込以降の番も見る（申込に着いた＝進んだ）。
// 確かでない番: 手引きの外（inGuide=false）・AIX が先でない・最初の番（joined=first）の3つがそろう番（W2 の注記）。確かな番だけの数も出す。
// 番より前の列と答えの列を混ぜない（W2 12/25）: 葉に入る合図・替える合図・待つ合図は番より前の列（合図 signal・駅・分かれ道）だけ。
//   act（竹内さんの一手）は「どの葉を選んだか」の当てにだけ使い、節目 next・結末 end・後の番は物差し（答え）にだけ使う（試験が止める）。
// 2026-12-25 W1（#1696 ⑤ 見張り）: 地図の次の一手と竹内さんの一手が違う番の割合を駅ごとに数え、半分を超える駅を朝の1行に足す（mapDisagreeOf）。
//   合う側は全部の記録の主の物差しと同じ AGREE_SIDE（scripts/lib/full-record-turns.ts・W2）。agree の欄が無い表は 0 と言わずに「欄なし」と出す。
//   作戦の表の合図の名に無い合図が番にあれば数えて出す（unknownSignals・全部の記録の表に合図が足された時に気づく）。
import { matchStrategyLeaf, strategyHoleOf, STRATEGY_LEAVES, STRATEGY_MEASURE, STRATEGY_SIGNALS, type StrategyHole } from "../../app/lib/strategy-table";
import { MAIN_ROUTE, ROUTE_NODES } from "../../app/lib/apply-route-map";
import { AGREE_SIDE } from "./full-record-turns";

/** 全部の記録の表の1番（使う欄だけ） */
export type FullTurn = {
  conv: string; n: number; at: string; scope: string; inGuide?: boolean; firstIsAix?: boolean; joined?: string;
  station: string | null; branch: string | null; signal?: readonly string[] | null; act: string | null;
  /** 地図の次の一手（素の next）と竹内さんの一手の合い方（full-record-turns の routeAgreement・null＝穴の番） */
  agree?: string | null;
  /** 番の後の最初の節目（内覧・申込・成約）と番からの時間（full-record-turns の nextMilestoneOf） */
  next?: { kind?: string | null; h?: number | null } | null; end?: string | null;
};

export const isUncertainTurn = (t: Pick<FullTurn, "inGuide" | "firstIsAix" | "joined">) => t.inGuide === false && t.firstIsAix === false && t.joined === "first";
const STATION_INDEX = new Map<string, number>(MAIN_ROUTE.map((s, i) => [s, i]));
/** 駅の順（申込以降の番は申込の駅＝applying・駅の無い番は null） */
export function stationIndexOf(t: Pick<FullTurn, "station" | "scope">): number | null {
  if (t.scope === "post_apply") return STATION_INDEX.get("applying") ?? null;
  return t.station ? STATION_INDEX.get(t.station) ?? null : null;
}
/** 節目の駅（内覧＝内覧済み・申込と成約＝申込。本線は申込で終わる） */
export const MILESTONE_STATION: Readonly<Record<string, string>> = { 内覧: "viewed", 申込: "applying", 成約: "applying" };

/**
 * i 番目の番の後、N 日以内に次の駅（本線でより先の駅）へ進んだか。駅が分からない番は null（分母に入れない）。
 *   ①節目（内覧・申込・成約）が N 日以内で、その駅が今より先 ②同じ会話の後の番（申込以降も含む）の駅が N 日以内に今より先、のどちらかで進んだ。
 */
export function advancedWithin(convTurns: readonly FullTurn[], i: number, days: number): boolean | null {
  const t = convTurns[i];
  const cur = t ? stationIndexOf(t) : null;
  if (!t || cur == null) return null;
  const t0 = Date.parse(t.at);
  if (!Number.isFinite(t0)) return null;
  const limit = t0 + days * 86_400_000;
  const ev = t.next?.kind ? MILESTONE_STATION[t.next.kind] : undefined;
  if (ev && typeof t.next?.h === "number" && t.next.h >= 0 && t.next.h <= days * 24 && (STATION_INDEX.get(ev) ?? -1) > cur) return true;
  for (let j = i + 1; j < convTurns.length; j++) {
    const u = convTurns[j];
    const at = Date.parse(u.at);
    if (!Number.isFinite(at)) continue;
    if (at > limit) break;
    const idx = stationIndexOf(u);
    if (idx != null && idx > cur) return true;
  }
  return false;
}

export type LeafRow = {
  leaf: string; strategy: string; push: string; mode: string; label: string;
  /** 入った番（全部）・確かな番だけ */
  n: number; nSure: number;
  /** 主の物差し: 分母（駅の分かる番）・進んだ番・割合（分母0は null） */
  advN: number; advanced: number; advRate: number | null;
  /** 順位（n が minRankN 以上の葉だけ・進んだ割合の高い順） */
  rank: number | null;
  ends: Record<string, number>; stations: Record<string, number>;
  /** W2 の名簿（#1676）の欄: 持ち主と目標（目標は空で渡す） */
  owner: string; target: number | null;
};
export type HoleRow = { kind: StrategyHole; station: string | null; branch: string | null; act: string | null; n: number };
/** 駅の中の葉の比べ（駅をまたぐ順位は駅の進みやすさが混ざる＝内覧予定の駅は内覧済みへ進みやすい。比べは同じ駅の中で） */
export type StationLeafRow = { leaf: string; push: string; n: number; advN: number; advanced: number; advRate: number | null; rank: number | null };
export type Readout = {
  measure: { main: string; days: number; minRankN: number };
  turnsIn: number; sure: number;
  coverage: { all: number | null; sure: number | null; matched: number; matchedSure: number };
  holes: Record<string, number>;
  pushByStation: Record<string, { 進める: number; 待つ: number; 穴: number }>;
  stationMoves: Record<string, Array<[string, number]>>;
  leaves: LeafRow[];
  /** 駅ごとの葉の比べ（順位はその駅で minRankN 以上の葉だけ） */
  byStation: Record<string, StationLeafRow[]>;
  topHoles: HoleRow[];
  /** 地図と違う一手の駅ごとの割合（#1696） */
  mapDisagree: MapDisagree;
  /** 作戦の表の合図の名（STRATEGY_SIGNALS）に無い合図と番の数（対象の番だけ） */
  unknownSignals: Record<string, number>;
};

/** 駅ごとの地図と違う一手（対象の番・分かれ道なし・agree のある番）。arms＝地図にその駅の腕がある（直しは段3 で材料に渡す待ち） */
export type MapDisagreeRow = { station: string; name: string; n: number; bad: number; rate: number; arms: boolean };
export type MapDisagree = { rows: MapDisagreeRow[]; over: MapDisagreeRow[]; minN: number; withAgree: number; noAgree: number };
/** 地図の次の一手（素の next＝ブレインが今読む物）と竹内さんの一手の違う番を駅ごとに。半分を超える駅（minN 番以上）が over */
export function mapDisagreeOf(all: readonly FullTurn[], minN: number = STRATEGY_MEASURE.minRankN): MapDisagree {
  const by = new Map<string, { n: number; bad: number }>();
  let withAgree = 0, noAgree = 0;
  for (const t of all) {
    if (t.scope !== "in" || t.branch || !t.station) continue;
    if (t.agree == null) { noAgree++; continue; }
    withAgree++;
    const o = by.get(t.station) ?? { n: 0, bad: 0 };
    o.n++;
    if (!AGREE_SIDE.includes(t.agree)) o.bad++;
    by.set(t.station, o);
  }
  const nodes = ROUTE_NODES as Readonly<Record<string, { name: string; arms?: readonly unknown[] }>>;
  const order = (s: string) => { const i = (MAIN_ROUTE as readonly string[]).indexOf(s); return i < 0 ? MAIN_ROUTE.length : i; };
  const rows = [...by.entries()]
    .map(([station, o]) => ({ station, name: nodes[station]?.name ?? station, n: o.n, bad: o.bad, rate: r3(o.bad / o.n), arms: !!nodes[station]?.arms?.length }))
    .sort((a, b) => order(a.station) - order(b.station) || a.station.localeCompare(b.station));
  return { rows, over: rows.filter((r) => r.n >= minN && r.rate > 0.5), minN, withAgree, noAgree };
}
/** 朝の1行の地図の部分（agree の欄が無い表は「欄なし」＝見張りの0を信じない） */
export function mapDisagreeLine(m: MapDisagree): string {
  if (!m.withAgree) return `地図と違う一手: 全部の記録の表に agree の欄が無い（対象の番 ${m.noAgree}・表を作り直して確かめる）`;
  const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;
  const list = m.over.map((r) => `${r.name} ${pct(r.rate)}${r.arms ? "〔腕あり・段3待ち〕" : ""}`).join("・");
  return `地図と違う一手が半分を超える駅 ${m.over.length}${list ? `（${list}）` : ""}（${m.minN}番以上の駅）`;
}
/** 合図の名が揃っているか（全部の記録の表の SIGNALS → 作戦の表の STRATEGY_SIGNALS）。空＝揃っている */
export function signalSyncProblems(fullRecord: readonly string[], table: readonly string[]): string[] {
  const out: string[] = [];
  for (const s of fullRecord) if (!table.includes(s)) out.push(`作戦の表の合図に無い: ${s}`);
  const common = table.filter((s) => fullRecord.includes(s));
  if (common.join("|") !== fullRecord.filter((s) => table.includes(s)).join("|")) out.push("合図の並びが違う");
  if (fullRecord[fullRecord.length - 1] !== "その他" || table[table.length - 1] !== "その他") out.push("その他（合図なし）が最後でない");
  return out;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** 全部の番から読み出しを作る（scope=in の番だけ数える・進んだかの先は全部の番） */
export function readoutOf(all: readonly FullTurn[], opts: { days?: number; minRankN?: number; owner?: string } = {}): Readout {
  const days = opts.days ?? STRATEGY_MEASURE.days;
  const minRankN = opts.minRankN ?? STRATEGY_MEASURE.minRankN;
  const byConv = new Map<string, FullTurn[]>();
  for (const t of all) { const a = byConv.get(t.conv) ?? []; a.push(t); byConv.set(t.conv, a); }
  for (const a of byConv.values()) a.sort((x, y) => x.n - y.n || Date.parse(x.at) - Date.parse(y.at));

  const rows = new Map<string, LeafRow>(STRATEGY_LEAVES.map((l) => [l.id, {
    leaf: l.id, strategy: l.strategy, push: l.push, mode: l.mode, label: l.label,
    n: 0, nSure: 0, advN: 0, advanced: 0, advRate: null, rank: null, ends: {}, stations: {}, owner: opts.owner ?? "作業員W1", target: null,
  }]));
  const holes: Record<string, number> = {};
  const holeRows = new Map<string, HoleRow>();
  const pushByStation: Readout["pushByStation"] = {};
  const stationMoves = new Map<string, Map<string, number>>();
  const stationLeaf = new Map<string, Map<string, StationLeafRow>>();
  const knownSignals = new Set<string>(STRATEGY_SIGNALS);
  const unknownSignals: Record<string, number> = {};
  let turnsIn = 0, sure = 0, matched = 0, matchedSure = 0;

  for (const conv of byConv.values()) {
    conv.forEach((t, i) => {
      if (t.scope !== "in") return;
      turnsIn++;
      const certain = !isUncertainTurn(t);
      if (certain) sure++;
      const st = t.station ?? "(駅なし)";
      const act = t.act ?? "(なし)";
      const sm = stationMoves.get(st) ?? new Map<string, number>();
      sm.set(act, (sm.get(act) ?? 0) + 1);
      stationMoves.set(st, sm);
      for (const s of t.signal ?? []) if (!knownSignals.has(s)) unknownSignals[s] = (unknownSignals[s] ?? 0) + 1;
      const turn = { station: t.station, branch: t.branch, signals: t.signal ?? [], act: t.act };
      const m = matchStrategyLeaf(turn);
      const ps = (pushByStation[st] ??= { 進める: 0, 待つ: 0, 穴: 0 });
      if (!m) {
        const kind = strategyHoleOf(turn) ?? "move_not_in_table";
        holes[kind] = (holes[kind] ?? 0) + 1;
        const key = `${kind}|${t.station ?? ""}|${t.branch ?? ""}|${t.act ?? ""}`;
        const h = holeRows.get(key) ?? { kind, station: t.station, branch: t.branch, act: t.act, n: 0 };
        h.n++;
        holeRows.set(key, h);
        ps.穴++;
        return;
      }
      matched++;
      if (certain) matchedSure++;
      ps[m.leaf.push]++;
      const row = rows.get(m.leaf.id) as LeafRow;
      row.n++;
      if (certain) row.nSure++;
      row.stations[st] = (row.stations[st] ?? 0) + 1;
      const end = t.end ?? "(なし)";
      row.ends[end] = (row.ends[end] ?? 0) + 1;
      const adv = advancedWithin(conv, i, days);
      if (adv != null) { row.advN++; if (adv) row.advanced++; }
      const sl = stationLeaf.get(st) ?? new Map<string, StationLeafRow>();
      const sr = sl.get(m.leaf.id) ?? { leaf: m.leaf.id, push: m.leaf.push, n: 0, advN: 0, advanced: 0, advRate: null, rank: null };
      sr.n++;
      if (adv != null) { sr.advN++; if (adv) sr.advanced++; }
      sl.set(m.leaf.id, sr);
      stationLeaf.set(st, sl);
    });
  }
  const rankBy = <T extends { n: number; advRate: number | null; rank: number | null }>(xs: T[]) => {
    xs.filter((r) => r.n >= minRankN && r.advRate != null).sort((a, b) => (b.advRate as number) - (a.advRate as number) || b.n - a.n).forEach((r, i) => { r.rank = i + 1; });
  };
  const leaves = [...rows.values()];
  for (const r of leaves) r.advRate = r.advN ? r3(r.advanced / r.advN) : null;
  rankBy(leaves);
  const byStation: Record<string, StationLeafRow[]> = {};
  for (const [st, sl] of stationLeaf) {
    const xs = [...sl.values()];
    for (const r of xs) r.advRate = r.advN ? r3(r.advanced / r.advN) : null;
    rankBy(xs);
    byStation[st] = xs.sort((a, b) => b.n - a.n);
  }
  return {
    measure: { main: STRATEGY_MEASURE.main, days, minRankN },
    turnsIn, sure,
    coverage: { all: turnsIn ? r3(matched / turnsIn) : null, sure: sure ? r3(matchedSure / sure) : null, matched, matchedSure },
    holes,
    pushByStation,
    stationMoves: Object.fromEntries([...stationMoves.entries()].map(([s, m]) => [s, [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)])),
    leaves: leaves.sort((a, b) => b.n - a.n),
    byStation,
    topHoles: [...holeRows.values()].sort((a, b) => b.n - a.n).slice(0, 40),
    mapDisagree: mapDisagreeOf(all, minRankN),
    unknownSignals,
  };
}

/** 朝の報告の1行（竹内さんの一手が葉に入る割合・順位の付いた葉の数・穴の多い型） */
export function strategyMorningLine(r: Readout): string {
  const pct = (x: number | null) => (x == null ? "—" : `${Math.round(x * 1000) / 10}%`);
  const ranked = r.leaves.filter((l) => l.rank != null).length;
  const top = r.topHoles.slice(0, 2).map((h) => `${h.station ?? h.branch ?? "駅なし"}の${h.act ?? "?"} ${h.n}`).join("・");
  const unknown = Object.entries(r.unknownSignals).sort((a, b) => b[1] - a[1]).map(([s, n]) => `${s} ${n}番`).join("・");
  return `作戦の表: 竹内さんの一手が葉に入る ${pct(r.coverage.all)}（確かな番 ${pct(r.coverage.sure)}・${r.coverage.matched}/${r.turnsIn}番）・順位の付いた葉 ${ranked}/${r.leaves.length}（${r.measure.minRankN}件以上）${top ? `・穴の多い型 ${top}` : ""}・${mapDisagreeLine(r.mapDisagree)}${unknown ? `・作戦の表の合図に無い合図 ${unknown}` : ""}`;
}
