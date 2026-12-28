// app/lib/map-tree-read.ts — 地図の木を読む純関数・スイッチ・根拠の印（台帳 #2004 ④ と逆算 #2003 の共通の口・LLM 0・DB 0・読むのは map-tree-key と staged-global だけ）
//
// 2026-12-28 作業員W1（台帳 #2004・統括役 12/28 12時台「ブレインと逆算（#2003）が読むのは新しい木だけ」「鍵と節の型は app/lib に置いてください。後で map-tree-server が同じ物を使うため」
//   「読む側は「駅:場面」と「駅 > 場面」の両方を受けます」）:
//   入口＝quality_daily の route:map_tree の detail（厚い節だけ）か、晩の exam-cache/map-tree/tree.json（全部の節）。どちらも読む時に厚い節だけにそろえる
//     （薄い節は読まない＝数の足りる一番細かい上の段を読む＝木を組む時の readKey と同じ）。
//   出口＝今の番の節（駅 → 駅:場面 → お客様の通・上の段へ戻したかの印）・その下の竹内さん本人の一手（4段目の厚い節・番の多い順）・申込への一番太い道・数だけの1行。
//   例外＝版・地図の駅の指紋が違う・作った時刻が読めない・古い（36時間）・形が違う木は null（読む側は今のまま）。会話 id も本文も入らない（木に無い）。
//   一手を勧めない（並びは番の多い順＝竹内さんがよくした順・一手ごとの申込は出さない・P0 9eb6aa9c「判断はすべてブレイン基準」・#1964 と同じ）。
//   名前: 駅は木に入れた名前（書き手が今の地図から・指紋で守る）・一手とお客様の通は呼ぶ側が渡す（route-map-extras.actJa 等を import すると輪になる）。
// 2026-12-28 作業員W1（#2004 ④・統括役 12/28 13時台の OK）: スイッチ MAP_TREE_LINE（既定 off・段で読む）の後ろで、地図の包み route-map-extras が1行を足す。
//   ① 同じ番に #1964 の駅の想定の1行が出る時は次の駅を外す（withNext:false・次の駅の出どころは #1964 の1つ）
//   ② 申込への一番太い道は1行に出さない（withBest:false・道は #2003 で駅ごとの実際の申込の割合と並べて出す）。木の1行の役目は「竹内さんがその節で何をしたか」の材料。
//   根拠の印: 1行＝「木の節:<読んだ段 1〜3>:<t 本人の節|b 上の段へ戻した>:<一手の数>」（材料の印 map_tree＝読んだ段）・読みの時間＝「木の節の読み:<ms か c>:<1|0>[:t]」
//   （interest-leaf が digest の欄 mtt と時間切れの材料の印 map_tree_timeout にする・#1964 の sxt／station_expect_timeout と同じ形）。
import { stagedOnGlobal } from "./staged-global";
import {
  MAP_SCENE_SEP, MAP_TREE_APPLY, MAP_TREE_BY_CONV_IN_TABLE, MAP_TREE_END_JA, MAP_TREE_JOIN, MAP_TREE_MAX_AGE_HOURS, MAP_TREE_NO_KIND, MAP_TREE_NO_SCENE, MAP_TREE_REPLY_OPEN, MAP_TREE_V,
  canonMapSceneKey, mapSceneKeyOf, mapTreeBuiltAtOf, mapTreeFreshOf, mapTreeThick, type MapTreeBestPath, type MapTreeByConv, type MapTreeNode,
} from "./map-tree-key";

type Env = Record<string, string | undefined>;
/** スイッチ（既定 off・switch-stage の STAGED_SWITCHES） */
export const MAP_TREE_SWITCH = "MAP_TREE_LINE";
/** スイッチを段階で読む（影の比べが ALS で on にした番も効く・読む所は地図の包みと map-tree-server の2つ＝同じ口） */
export const mapTreeLineOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean => stagedOnGlobal(MAP_TREE_SWITCH, env);
/** 材料の印（読んだ段 1 駅・2 駅:場面・3 駅:場面 > 通）と、読みの時間切れの印 */
export const MAP_TREE_MARK = "map_tree";
export const MAP_TREE_TIMEOUT_MARK = "map_tree_timeout";
/** 根拠（evidence）の頭: 1行を足した（木の節:<段>:<t|b>:<一手の数>）・読みの時間（木の節の読み:<ms か c>:<1|0>[:t]）。古い木の「地図の木:」とは別の頭 */
export const MAP_TREE_EVIDENCE = "木の節:";
export const MAP_TREE_READ_EVIDENCE = "木の節の読み:";

/** 1行を出さない駅（申込から先はこのツールの外・station-expect の STATION_EXPECT_OUT_OF_SCOPE と同じ＝試験で突き合わせる） */
export const MAP_TREE_OUT_OF_SCOPE: readonly string[] = [MAP_TREE_APPLY, "won"];
/** 1行の上限（字・#1964 の STATION_EXPECT_LINE_MAX と同じ 300）。超える時は一手を後ろから落とし、次に道、次に次の駅を落とす */
export const MAP_TREE_LINE_MAX = 300;
/** 1行に出す本人の一手（番の多い順） */
export const MAP_TREE_ACTS_MAX = 3;

/** 読んだ木（竹内さん本人の厚い節だけ） */
export type MapTreeRead = {
  v: string; builtAt: string; thinN: number; thinConvs: number; mapFp: string | null;
  record: { from: string | null; to: string | null; rows: number; convs: number };
  /** 駅の名前（木に入れた物・無い駅は id のまま） */
  names: Readonly<Record<string, string>>;
  nodes: ReadonlyMap<string, MapTreeNode>;
  best: readonly MapTreeBestPath[];
  /** 会話で数えた申込が表 map_tree_nodes の列にある晩の印（detail.byConvIn・2026-12-28 #2003）。ある時は節に byConv が無く、map-tree-server が列から付ける（mapTreeWithByConvRows） */
  byConvIn?: typeof MAP_TREE_BY_CONV_IN_TABLE;
};
/** 読みの結果（map-tree-server が返す・地図の包みが根拠の印にする）。ms＝読みにかかった ms（置いていた答えは cached）・ok＝使える木があった */
export type MapTreeReadResult = {
  tree: MapTreeRead | null; ms: number | null; ok: boolean; timeout: boolean; cached: boolean;
  /** 2026-12-28 #2003: 印 byConvIn のある木だけ＝表の列から会話の数を付けた（table）／付けられなかった（none・番の数に戻る・置くのは 5分） */
  byConv?: "table" | "none";
};
/** 今の番の節（want＝読もうとした段・node.depth＝読めた段・backoff＝上の段へ戻した） */
export type MapTreeAt = { node: MapTreeNode; want: 1 | 2 | 3; backoff: boolean };
/** 今の番（station＝地図の駅・scene: undefined＝分からない〔駅で止める〕／null・other＝場面なし・ck: undefined＝分からない〔駅:場面で止める〕／null＝通なし） */
export type MapTreeWhere = { station: string | null | undefined; scene?: unknown; ck?: string | null };
/** 節の下の一手（番の多い順）。reply＝一手の後のお客様の返事（多い順・窓が開いている番を含む）・next＝次の駅（多い順） */
export type MapTreeActRow = { act: string; n: number; convs: number; reply: Array<[string, number]>; next: Array<[string, number]> };
/** 名前（呼ぶ側が渡す・無い時は id のまま）。申込・終わり（失注・止まり・まだ）は MAP_TREE_END_JA */
export type MapTreeNames = { station?: (id: string) => string; act?: (act: string) => string; kind?: (kind: string) => string };
export type MapTreeLine = { line: string; key: string; depth: 1 | 2 | 3; want: 1 | 2 | 3; backoff: boolean; acts: number; best: boolean; next: boolean };

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isStrOrNull = (x: unknown) => x === null || typeof x === "string";
const okTriple = (x: unknown) => Array.isArray(x) && x.length === 3 && x.every(isNum);
const NUM_KEYS = ["n", "convs", "advanced", "reached", "finished", "ap30", "ap30N"] as const;
/** 会話で数えた申込の形（節の byConv と表の列 by_conv の同じ確かめ） */
const okByConv = (x: unknown): x is MapTreeByConv => isObj(x) && isNum(x.reached) && isObj(x.next) && Object.values(x.next).every(isNum);
const okNode = (x: unknown): x is MapTreeNode => isObj(x) && typeof x.key === "string" && typeof x.station === "string" && [1, 2, 3, 4].includes(x.depth as number)
  && (x.origin === "takeuchi" || x.origin === "polished_staff") && isStrOrNull(x.parent) && isStrOrNull(x.act) && isStrOrNull(x.ck) && isStrOrNull(x.scene)
  && NUM_KEYS.every((k) => isNum(x[k])) && isObj(x.next) && Object.values(x.next).every(okTriple)
  && isObj(x.nextReply) && Object.values(x.nextReply).every(isNum) && isStrOrNull(x.goalAct) && typeof x.readKey === "string"
  // 2026-12-28 #2003: 会話で数えた申込（無い木＝古い晩・追客の枝・列に移した晩は読める・ある時は形を確かめる）
  && (x.byConv === undefined || okByConv(x.byConv));
/** 節の形の確かめ（読む時・表 map_tree_nodes に入れる追客の枝の晩の json を読む時の同じ物・2026-12-28 #2004 ⑦） */
export const mapTreeNodeOk: (x: unknown) => x is MapTreeNode = okNode;
const okBest = (x: unknown): x is MapTreeBestPath => isObj(x) && typeof x.from === "string" && Array.isArray(x.path) && x.path.every((p) => typeof p === "string") && isNum(x.steps) && isNum(x.p);
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const desc = (o: Readonly<Record<string, number>>): Array<[string, number]> => Object.entries(o).sort((a, b) => b[1] - a[1] || cmp(a[0], b[0]));
/** 次の駅の数（[番, 申込まで, 会話]）→ 番だけ・多い順 */
const nextDesc = (next: MapTreeNode["next"]): Array<[string, number]> => desc(Object.fromEntries(Object.entries(next).map(([k, v]): [string, number] => [k, v[0]])));

/**
 * 木を読む（純関数）。detail＝quality_daily の route:map_tree の detail か晩の tree.json。
 * maxAgeHours: null＝時刻を見ない（試験の写し）・既定 MAP_TREE_MAX_AGE_HOURS。mapFp: 渡すと木の指紋と同じ時だけ読む（今の地図の駅と違う木を読まない）。
 * 版・指紋・作った時刻・古さ・形のどれかが合わなければ null。節は竹内さん本人（origin takeuchi）の厚い節だけ（磨いた従業員の節は #2002 が入れる時に読む所を決める）。
 */
export function mapTreeOf(detail: unknown, o: { nowMs: number; maxAgeHours?: number | null; mapFp?: string }): MapTreeRead | null {
  if (!isObj(detail) || detail.v !== MAP_TREE_V) return null;
  const mapFp = typeof detail.mapFp === "string" ? detail.mapFp : null;
  if (o.mapFp !== undefined && mapFp !== o.mapFp) return null;
  const builtAt = mapTreeBuiltAtOf(detail);
  if (!builtAt) return null;
  if (o.maxAgeHours !== null && !mapTreeFreshOf(builtAt, o.nowMs, o.maxAgeHours ?? MAP_TREE_MAX_AGE_HOURS).fresh) return null;
  const { thinN, thinConvs, record: rec, network: net, nodes: raw } = detail;
  if (!isNum(thinN) || thinN < 1 || !isNum(thinConvs) || thinConvs < 1 || !isObj(rec) || !Array.isArray(raw) || !isObj(net)) return null;
  if (!raw.every(okNode)) return null;
  const best: unknown[] = Array.isArray(net.best) ? net.best : [];
  if (!best.every(okBest)) return null;
  const nodes = new Map<string, MapTreeNode>();
  for (const x of raw as MapTreeNode[]) if (x.origin === "takeuchi" && mapTreeThick(x.n, x.convs, thinN, thinConvs)) nodes.set(x.key, x);
  const names: Record<string, string> = {};
  if (isObj(detail.names)) for (const [k, v] of Object.entries(detail.names)) if (typeof v === "string" && v) names[k] = v;
  return {
    v: MAP_TREE_V, builtAt, thinN, thinConvs, mapFp,
    record: { from: typeof rec.from === "string" ? rec.from : null, to: typeof rec.to === "string" ? rec.to : null, rows: isNum(rec.rows) ? rec.rows : 0, convs: isNum(rec.convs) ? rec.convs : 0 },
    names, nodes, best: best as MapTreeBestPath[],
    ...(detail.byConvIn === MAP_TREE_BY_CONV_IN_TABLE ? { byConvIn: MAP_TREE_BY_CONV_IN_TABLE as typeof MAP_TREE_BY_CONV_IN_TABLE } : {}),
  };
}

/**
 * 表 map_tree_nodes の列 by_conv を木の節に付ける（純関数・2026-12-28 作業員W1 #2003・竹内さんの OK〔問い 5a11a98c「足す（オススメ）」・KB 008d55cd〕）。
 * rows＝表の行（key・built_at・by_conv）。木と同じ組（built_at が木の作った時刻と同じ時刻＝書き方の違う時刻の字も同じに見る）で、形の合う by_conv だけを同じ鍵の節に付ける。
 * 付かない節は会話で数えた申込が無いまま（逆算の道は番の数に戻る＝今まで通り）。木そのものは変えない（新しい木を返す）
 */
export function mapTreeWithByConvRows(t: MapTreeRead, rows: unknown): { tree: MapTreeRead; attached: number } {
  const at = Date.parse(t.builtAt);
  const got = new Map<string, MapTreeByConv>();
  for (const r of Array.isArray(rows) ? (rows as unknown[]) : []) {
    if (!isObj(r) || typeof r.key !== "string" || typeof r.built_at !== "string" || Date.parse(String(r.built_at)) !== at || !okByConv(r.by_conv)) continue;
    const bc = r.by_conv as MapTreeByConv;
    got.set(String(r.key), { reached: bc.reached, next: { ...bc.next } });
  }
  let attached = 0;
  const nodes = new Map<string, MapTreeNode>();
  for (const [k, x] of t.nodes) {
    const bc = got.get(k);
    if (bc) attached++;
    nodes.set(k, bc ? { ...x, byConv: bc } : x);
  }
  return attached ? { tree: { ...t, nodes }, attached } : { tree: t, attached: 0 };
}

/** 節を鍵で引く（木の鍵そのまま・2段目は「駅:場面」と #1964 の「駅 > 場面」の両方を受ける）。厚い節が無ければ null */
export function mapTreeNodeOfKey(t: MapTreeRead, key: unknown): MapTreeNode | null {
  if (typeof key !== "string") return null;
  const k = key.trim();
  const hit = t.nodes.get(k);
  if (hit) return hit;
  const c = canonMapSceneKey(k);
  return c ? t.nodes.get(c) ?? null : null;
}

/** 今の番の節（駅 → 駅:場面 → お客様の通の順に細かく・厚い節が無い段は上の段へ戻す）。駅が無い・駅の厚い節も無ければ null */
export function mapTreeNodeAt(t: MapTreeRead, at: MapTreeWhere): MapTreeAt | null {
  const st = typeof at.station === "string" ? at.station.trim() : "";
  if (!st) return null;
  const keys = [st];
  if (at.scene !== undefined) {
    const k2 = mapSceneKeyOf(st, at.scene) ?? `${st}${MAP_SCENE_SEP}${MAP_TREE_NO_SCENE}`;
    keys.push(k2);
    if (at.ck !== undefined) keys.push(`${k2}${MAP_TREE_JOIN}${at.ck ?? MAP_TREE_NO_KIND}`);
  }
  const want = keys.length as 1 | 2 | 3;
  for (let i = keys.length - 1; i >= 0; i--) {
    const node = t.nodes.get(keys[i]);
    if (node) return { node, want, backoff: i + 1 < want };
  }
  return null;
}

/** 節の下の竹内さん本人の一手（3段目の節の下の厚い4段目・番の多い順・同じ番は一手の名の順）。3段目でない節は [] */
export function mapTreeActsAt(t: MapTreeRead, node: MapTreeNode, max = MAP_TREE_ACTS_MAX): MapTreeActRow[] {
  if (node.depth !== 3) return [];
  const out: MapTreeActRow[] = [];
  for (const x of t.nodes.values()) {
    if (x.depth !== 4 || x.parent !== node.key || !x.act) continue;
    out.push({ act: x.act, n: x.n, convs: x.convs, reply: desc(x.nextReply), next: nextDesc(x.next) });
  }
  return out.sort((a, b) => b.n - a.n || cmp(a.act, b.act)).slice(0, Math.max(0, max));
}

/** 駅からの申込への一番太い道（無ければ null） */
export function mapTreeBestFrom(t: MapTreeRead, station: string | null | undefined): MapTreeBestPath | null {
  return typeof station === "string" ? t.best.find((b) => b.from === station) ?? null : null;
}

const pc = (a: number, n: number) => (n > 0 ? Math.round((a / n) * 100) : 0);
const md = (ymd: string | null) => (ymd && /^\d{4}-\d{2}-\d{2}/.test(ymd) ? `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}` : "—");
const LEVEL_JA: Readonly<Record<1 | 2 | 3, string>> = { 1: "この駅", 2: "この駅・この場面", 3: "この駅・この場面・このお客様の通" };

/**
 * 地図の木の1行（純関数・数だけ）。駅が無い・申込から先・駅の厚い節も無い・出す物が無い時は null。
 *   今の節: 読めた段と本人の番・会話（上の段へ戻した時はその事と訳を書く）。
 *   次の駅（withNext・既定 true）: 節の次の駅の多い順に3つ。#1964 の駅の想定の1行が同じ番に出る時は呼ぶ側が false にする（同じ割合を2回並べない）。
 *   本人の一手: 3段目の節の時だけ、厚い4段目を番の多い順に MAP_TREE_ACTS_MAX まで＝一手の後のお客様の返事（窓が開いている番は除いて割る）と次の駅の一番多い物。
 *   申込への一番太い道（withBest・既定 true）: 駅の網の厚い枝の割合の積（逆算 #2003 の候補の道の1つ目・道を何通り並べるかは #2003 が決める＝その時は false にできる）。
 */
export function mapTreeLineOf(t: MapTreeRead, at: MapTreeWhere, o: { names?: MapTreeNames; withNext?: boolean; withBest?: boolean; maxActs?: number; maxLen?: number } = {}): MapTreeLine | null {
  const st = typeof at.station === "string" ? at.station.trim() : "";
  if (!st || MAP_TREE_OUT_OF_SCOPE.includes(st)) return null;
  const hit = mapTreeNodeAt(t, at);
  if (!hit) return null;
  const { node, want, backoff } = hit;
  const depth = node.depth as 1 | 2 | 3;
  const nmSt = (id: string) => MAP_TREE_END_JA[id] ?? (o.names?.station ? o.names.station(id) : Object.prototype.hasOwnProperty.call(t.names, id) ? t.names[id] : id);
  const nmAct = (a: string) => (o.names?.act ? o.names.act(a) : a);
  const nmKind = (k: string) => (o.names?.kind ? o.names.kind(k) : k);
  const where = backoff
    ? `〔上の段へ戻した・${depth === 1 ? "この場面" : "このお客様の通"}は本人の番が少ない・${LEVEL_JA[depth]}の本人 ${node.n}番/${node.convs}会話〕`
    : `${LEVEL_JA[depth]}の本人 ${node.n}番/${node.convs}会話`;
  const nx = nextDesc(node.next);
  const nextText = o.withNext === false || !nx.length ? "" : `次の駅: ${nx.slice(0, 3).map(([k, n]) => `${nmSt(k)} ${pc(n, node.n)}%`).join("・")}`;
  const actText = (a: MapTreeActRow) => {
    const known = a.reply.filter(([k]) => k !== MAP_TREE_REPLY_OPEN);
    const kn = known.reduce((s, [, n]) => s + n, 0);
    const rep = known.length ? `お客様 ${nmKind(known[0][0])} ${pc(known[0][1], kn)}%` : "";
    const nxt = a.next.length ? `次 ${nmSt(a.next[0][0])} ${pc(a.next[0][1], a.n)}%` : "";
    return `${nmAct(a.act)}（${a.n}番）→${[rep, nxt].filter(Boolean).join("・")}`;
  };
  const acts = depth === 3 ? mapTreeActsAt(t, node, o.maxActs ?? MAP_TREE_ACTS_MAX) : [];
  const b = o.withBest === false ? null : mapTreeBestFrom(t, node.station);
  const bestText = b && b.steps >= 1 ? `申込への一番太い道（駅の枝の割合の積）: ${b.path.map(nmSt).join("→")} ${Math.round(b.p * 1000) / 10}%` : "";
  const head = `地図の木（竹内さん本人の記録 ${md(t.record.from)}〜${md(t.record.to)}・数だけ・どの一手もあなたが会話を読んで決める）: ${where}`;
  const build = (nxPart: string, actRows: readonly MapTreeActRow[], bestPart: string) =>
    [head, nxPart, actRows.length ? `この通の本人の一手（多い順・勧める順ではない）: ${actRows.map(actText).join("、")}` : "", bestPart].filter(Boolean).join("／");
  if (!nextText && !acts.length && !bestText) return null;
  const max = o.maxLen ?? MAP_TREE_LINE_MAX;
  let shown = acts, bestPart = bestText, nxPart = nextText;
  let line = build(nxPart, shown, bestPart);
  while (line.length > max && shown.length) { shown = shown.slice(0, -1); line = build(nxPart, shown, bestPart); }
  if (line.length > max && bestPart) { bestPart = ""; line = build(nxPart, shown, bestPart); }
  if (line.length > max && nxPart) { nxPart = ""; line = build(nxPart, shown, bestPart); }
  if (line.length > max || (!nxPart && !shown.length && !bestPart)) return null;
  return { line, key: node.key, depth, want, backoff, acts: shown.length, best: !!bestPart, next: !!nxPart };
}

/** 1行の根拠（木の節:<読んだ段>:<t 本人の節|b 上の段へ戻した>:<一手の数>） */
export const mapTreeEvidenceOf = (l: Pick<MapTreeLine, "depth" | "backoff" | "acts">): string => `${MAP_TREE_EVIDENCE}${l.depth}:${l.backoff ? "b" : "t"}:${l.acts}`;
/** 根拠 → 材料の印 map_tree の値（読んだ段 1〜3・読めない時は 1） */
export function mapTreeMarkOf(evidence: string): number {
  const d = Number(evidence.slice(MAP_TREE_EVIDENCE.length).split(":")[0]);
  return d === 1 || d === 2 || d === 3 ? d : 1;
}
/** 読みの根拠（木の節の読み:<ms か c>:<1|0>[:t]）。c＝置いていた答え（DB を読んでいない） */
export function mapTreeReadEvidenceOf(r: Pick<MapTreeReadResult, "ms" | "ok" | "timeout" | "cached">): string {
  const ms = r.cached ? "c" : String(Math.max(0, Math.round(r.ms ?? 0)));
  return `${MAP_TREE_READ_EVIDENCE}${ms}:${r.ok ? 1 : 0}${r.timeout ? ":t" : ""}`;
}
/** 読みの根拠 → digest の欄 mtt（"<ms か c>|<1|0>"）と時間切れ。形が違えば null */
export function mapTreeReadOf(evidence: string): { mtt: string; timeout: boolean } | null {
  const m = /^(\d+|c):([01])(:t)?$/.exec(evidence.slice(MAP_TREE_READ_EVIDENCE.length));
  return m ? { mtt: `${m[1]}|${m[2]}`, timeout: !!m[3] } : null;
}
