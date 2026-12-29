// scripts/lib/route-map-version.ts — 地図（app/lib/apply-route-map）の版・印の無い表の確かめ・表どうしの地図の食い違い・固定の写しの名（台帳 #1726・#1721・LLM 0・DB 0・純関数）
//
// 2026-12-25 作業員W2（統括役 12/25 12時台「#1726 の『地図の位置で引く』比べが駅の鍵に依るので、地図に版を付けて、今夜の比べは今の apply-route-map の
//   固定の写しで回してください。版が変わったら表を版ごとに分けて出す」・W1 の #1730 B が内覧調整の駅を中の段（誘う前／誘った・日はまだ）に分け、
//   済んだ一度きりの AIX を駅の候補から外すかもしれない＝まず記録だけ）:
//   ①形: 地図 → 全部の記録の表（scripts/full-record-turns.ts・夜に作り直す・番ごとに 駅・分かれ道・候補）→ 比べ（#1726 rag-map-compare・rag-vector-compare）と
//      当てはめの輪（#1721 fit-loop の地図の塊・駅の読み）。版はこの鎖の最初に押す札（順に行う手の1つ目・分かれ道ではない）
//   ②前提: 比べと輪が地図から使うのは、表の station・branch（引く鍵 L0〜L3）・stationName・branchName・mapNext（輪の地図の塊）と、輪の駅の一覧（fit-loop STATIONS）だけ。
//      表は作った時の地図で駅を当てる＝表を作った後に地図のコードが変わっても、その表の駅は変わらない（作り直した晩から変わる）。
//      今の表（12/25 03:20）の後の地図の変更は 80ae74d26（内覧予定・内覧後の腕＝データと純関数だけ・当て方の関数 locateApplyRoute もブレインも腕を読まない）
//   ③入れ物: 版＝地図の語の指紋 m＋8桁（駅の id・名・次の一手の AIX・次の駅・脇道の AIX／分かれ道の id・名・次の一手の AIX／本線の順）。
//      説明の文（signals・label・aim・meaning・wayBack.how）と腕（arms）は入れない＝文の言い直しや段2 のデータで表を分けない。
//      語が同じで当て方の関数だけ変わる直し（済んだ AIX を候補から外す等）は版に出ない → 表を作り直す時に前の表と同じ番の駅・分かれ道・候補の食い違い（mapDriftOf）を数える
//   ④言い直し: 表に作った時の版の印を押す（full-record-turns の summary.mapVersion）。比べと輪は表の版を見出し・出力の名・晩の1行に書き、晩をまたぐ表は版ごとに分ける
//      （groupByMapVersion）。印の無い古い表は、表の駅・分かれ道の id と名が今の地図の語と全部同じ時だけ今の版と見なし、違えば表の語から作った別の札 t＋8桁（混ぜない）。
//      今夜の比べは表の固定の写し（<exam-cache>/full-record-pin/<版>-<表の日>/・rag-vector-compare --pin）で回す＝夜の作り直しや合流で表が変わっても今夜の数は今の地図の物
import { MAIN_ROUTE, ROUTE_BRANCHES, ROUTE_NODES } from "../../app/lib/apply-route-map";
import { fnv1a } from "../../app/lib/switch-fingerprint";

/** 地図の語（版の指紋の元）。駅は本線の順・ほかは id の順・分かれ道は id の順 */
export type MapVocab = {
  stations: Array<[id: string, name: string, next: string[], nextNode: string | null, alt: string[]]>;
  branches: Array<[id: string, name: string, next: string[]]>;
  main: string[];
};
type NodeLike = { name: string; next?: { aix?: readonly string[] } | null; nextNode?: string | null; altNext?: { aix?: readonly string[] } | null };
type BranchLike = { name: string; next?: { aix?: readonly string[] } | null };

export function mapVocabOf(nodes: Readonly<Record<string, NodeLike>>, branches: Readonly<Record<string, BranchLike>>, main: readonly string[]): MapVocab {
  const ids = Object.keys(nodes);
  const order = [...main.filter((k) => ids.includes(k)), ...ids.filter((k) => !main.includes(k)).sort()];
  return {
    stations: order.map((k) => [k, nodes[k].name, [...(nodes[k].next?.aix ?? [])], nodes[k].nextNode ?? null, [...(nodes[k].altNext?.aix ?? [])]]),
    branches: Object.keys(branches).sort().map((k) => [k, branches[k].name, [...(branches[k].next?.aix ?? [])]]),
    main: [...main],
  };
}
export const MAP_VERSION_RE = /^m[0-9a-f]{8}$/;
/** 版＝語の指紋（m＋FNV-1a 8桁）。同じ語なら同じ版・語が1つでも変われば別の版 */
export function mapVersionOf(v: MapVocab): string {
  return "m" + fnv1a(JSON.stringify(v));
}
/** 今のコードの地図の語と版（表を作る台本が印を押す・印の無い表を確かめる） */
export function currentMapVocab(): MapVocab {
  return mapVocabOf(ROUTE_NODES, ROUTE_BRANCHES, MAIN_ROUTE);
}
export function currentMapVersion(): string {
  return mapVersionOf(currentMapVocab());
}
/**
 * 2026-12-29 作業員W2（台帳 #2055）: 一手の返信の手と2段（apply-route-map の RouteStep.reply・afterPromise）の指紋 s＋8桁。地図の版（m＋8桁）には入れない＝
 *   label の言い直しと同じく、表の駅・分かれ道・mapNext を変えない（全部の記録の表を版で分けない・fill-turn-backdata の今の記録の門 loadRec は写しと版の一致で読む）。
 *   当てはめの P1 の塊の2段の書き方は、回した時のコードの正本で決まる＝輪の行に mapS として残す（書き方が変わった晩を分けて読める）
 */
export type MapStepVocab = Array<[key: string, reply: string[] | null, after: string[]]>;
type StepLike = { next?: { reply?: readonly string[]; afterPromise?: readonly string[] } | null };
export function mapStepVocabOf(nodes: Readonly<Record<string, StepLike>>, branches: Readonly<Record<string, StepLike>>): MapStepVocab {
  const row = (k: string, x: StepLike): [string, string[] | null, string[]] => [k, x.next?.reply ? [...x.next.reply] : null, [...(x.next?.afterPromise ?? [])]];
  return [...Object.keys(nodes).sort().map((k) => row(k, nodes[k])), ...Object.keys(branches).sort().map((k) => row(`分:${k}`, branches[k]))];
}
export const MAP_STEP_VERSION_RE = /^s[0-9a-f]{8}$/;
export function mapStepVersionOf(v: MapStepVocab): string {
  return "s" + fnv1a(JSON.stringify(v));
}
export function currentMapStepVersion(): string {
  return mapStepVersionOf(mapStepVocabOf(ROUTE_NODES, ROUTE_BRANCHES));
}

// ─── 表の確かめ（印の無い表）──────────────────────────────────────────────
export type MapTurnLike = {
  conv: string; at: string; station?: string | null; stationName?: string | null; branch?: string | null; branchName?: string | null; mapNext?: readonly string[] | null;
};
export type TableMapCheck = { stations: number; branches: number; unknownStation: string[]; stationNameDiff: string[]; unknownBranch: string[]; branchNameDiff: string[]; ok: boolean };
/** 表の駅・分かれ道の id と名が地図の語と同じか（名の欄が空の行は id だけ見る）。候補（mapNext）は番の合図で絞られるので語と比べない */
export function tableMapCheckOf(turns: ReadonlyArray<MapTurnLike>, vocab: MapVocab): TableMapCheck {
  const st = new Map(vocab.stations.map(([id, name]) => [id, name] as const));
  const br = new Map(vocab.branches.map(([id, name]) => [id, name] as const));
  const seenS = new Map<string, Set<string>>(), seenB = new Map<string, Set<string>>();
  const add = (m: Map<string, Set<string>>, k: string, name: string | null | undefined) => { if (!m.has(k)) m.set(k, new Set()); if (name) m.get(k)!.add(name); };
  for (const t of turns) {
    if (t.station) add(seenS, t.station, t.stationName);
    if (t.branch) add(seenB, t.branch, t.branchName);
  }
  const unknown = (seen: Map<string, Set<string>>, voc: Map<string, string>) => [...seen.keys()].filter((k) => !voc.has(k)).sort();
  const nameDiff = (seen: Map<string, Set<string>>, voc: Map<string, string>) => [...seen.entries()].filter(([k, names]) => voc.has(k) && [...names].some((n) => n !== voc.get(k))).map(([k]) => k).sort();
  const r = { stations: seenS.size, branches: seenB.size, unknownStation: unknown(seenS, st), stationNameDiff: nameDiff(seenS, st), unknownBranch: unknown(seenB, br), branchNameDiff: nameDiff(seenB, br) };
  return { ...r, ok: !r.unknownStation.length && !r.stationNameDiff.length && !r.unknownBranch.length && !r.branchNameDiff.length };
}
/** 表の語だけで作る札（印が無く今の地図と合わない表・今の版と混ぜないため） */
export function tableVocabVersionOf(turns: ReadonlyArray<MapTurnLike>): string {
  const s = new Set<string>(), b = new Set<string>();
  for (const t of turns) { if (t.station) s.add(`${t.station}=${t.stationName ?? ""}`); if (t.branch) b.add(`${t.branch}=${t.branchName ?? ""}`); }
  return "t" + fnv1a(JSON.stringify([[...s].sort(), [...b].sort()]));
}
export type TableMapVersion = { v: string; how: "stamp" | "check" | "table"; current: string; same: boolean; check: TableMapCheck; note: string };
/** 表の版: 印（summary.mapVersion）があれば印・無ければ今の地図の語と確かめて同じなら今の版・違えば表の語の札 */
export function tableMapVersionOf(summary: { mapVersion?: unknown } | null | undefined, turns: ReadonlyArray<MapTurnLike>, cur: MapVocab): TableMapVersion {
  const current = mapVersionOf(cur);
  const check = tableMapCheckOf(turns, cur);
  const raw = summary?.mapVersion;
  const stamp = typeof raw === "string" && MAP_VERSION_RE.test(raw) ? raw : null;
  if (stamp) {
    const same = stamp === current;
    return { v: stamp, how: "stamp", current, same, check, note: same ? "表の印＝今の地図の版" : `表の印 ${stamp}・今の地図 ${current}（表を作った後に地図が変わった＝この表は印の版で数える）` };
  }
  if (check.ok) return { v: current, how: "check", current, same: true, check, note: `印の無い表・駅 ${check.stations}・分かれ道 ${check.branches} の id と名が今の地図の語と全部同じ＝今の版と見なす（候補の並びは番ごとに絞られるので確かめていない）` };
  const v = tableVocabVersionOf(turns);
  const bad = [
    check.unknownStation.length ? `地図に無い駅 ${check.unknownStation.join(",")}` : "", check.stationNameDiff.length ? `名の違う駅 ${check.stationNameDiff.join(",")}` : "",
    check.unknownBranch.length ? `地図に無い分かれ道 ${check.unknownBranch.join(",")}` : "", check.branchNameDiff.length ? `名の違う分かれ道 ${check.branchNameDiff.join(",")}` : "",
  ].filter(Boolean).join("・");
  return { v, how: "table", current, same: false, check, note: `⚠ 印の無い表が今の地図の語と合わない（${bad}）＝表の語の札 ${v}（今の版 ${current} と混ぜない）` };
}

// ─── 表どうしの地図の食い違い（当て方の関数だけの変化を見る）──────────────────
export type MapDrift = { common: number; changed: number; station: number; branch: number; next: number; moves: Array<{ move: string; n: number }> };
/** 前の表と後の表の同じ番（会話の頭8字＋番の時刻）で、駅・分かれ道・候補が変わった番を数える（片方にしか無い番は数えない） */
export function mapDriftOf(before: ReadonlyArray<MapTurnLike>, after: ReadonlyArray<MapTurnLike>, top = 6): MapDrift {
  const key = (t: MapTurnLike) => `${t.conv}|${t.at}`;
  const old = new Map(before.map((t) => [key(t), t] as const));
  const moves = new Map<string, number>();
  let common = 0, changed = 0, station = 0, branch = 0, next = 0;
  for (const t of after) {
    const o = old.get(key(t));
    if (!o) continue;
    common++;
    const ds = (o.station ?? null) !== (t.station ?? null);
    const db = (o.branch ?? null) !== (t.branch ?? null);
    const dn = (o.mapNext ?? []).join(",") !== (t.mapNext ?? []).join(",");
    if (ds) { station++; const m = `${o.station ?? "-"}→${t.station ?? "-"}`; moves.set(m, (moves.get(m) ?? 0) + 1); }
    if (db) branch++;
    if (dn) next++;
    if (ds || db || dn) changed++;
  }
  return { common, changed, station, branch, next, moves: [...moves.entries()].sort((a, b) => b[1] - a[1]).slice(0, top).map(([move, n]) => ({ move, n })) };
}

// ─── 晩をまたぐ表を版ごとに分ける ───────────────────────────────────────────
export const NO_MAP_VERSION = "（版の欄なし）";
/** 行の版（mapV）ごとに、最初に出た順で分ける（欄の無い古い行は「版の欄なし」の組＝どの版とも混ぜない） */
export function groupByMapVersion<T extends { mapV?: string | null }>(xs: ReadonlyArray<T>): Array<{ mapV: string; items: T[] }> {
  const m = new Map<string, T[]>();
  for (const x of xs) {
    const k = typeof x.mapV === "string" && x.mapV ? x.mapV : NO_MAP_VERSION;
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(x);
  }
  return [...m.entries()].map(([mapV, items]) => ({ mapV, items }));
}
/** 1晩の行の版を1つに（無ければ null・2つ以上なら mixed:＝混ざった晩と分かるように） */
export function oneMapVersionOf(vs: ReadonlyArray<string | null | undefined>): string | null {
  const u = [...new Set(vs.filter((v): v is string => typeof v === "string" && !!v))].sort();
  return u.length === 0 ? null : u.length === 1 ? u[0] : `mixed:${u.join("+")}`;
}

// ─── 固定の写し（今夜の比べはこの写しで回す）─────────────────────────────────
export const MAP_PIN_DIR = "full-record-pin";
export const MAP_PIN_FILES = ["turns.jsonl", "convs.jsonl", "summary.json", "turn-outcomes.jsonl"] as const;
/** 写しの置き場の名: <版>-<表を作った JST の日 YYYYMMDD> */
export function pinNameOf(v: string, tableAt: string): string {
  const ms = Date.parse(tableAt);
  const day = Number.isFinite(ms) ? new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10).replace(/-/g, "") : "nodate";
  return `${v}-${day}`;
}
export type MapPin = {
  v: string; how: TableMapVersion["how"]; note: string; current: string; table: string; from: string; pinnedAt: string;
  files: Array<{ name: string; bytes: number; fp: string }>;
};
