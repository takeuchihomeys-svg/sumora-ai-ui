// app/lib/map-tree-key.ts — 地図の木の鍵と節の型の正本（台帳 #2004 ⑧・純関数・LLM 0・DB 0・何も import しない＝画面でも本番でも試験でも同じ物）
//
// 2026-12-28 作業員W1（台帳 #2004・統括役 12/28 12時台「鍵と節の型は app/lib に置いてください。後で map-tree-server が同じ物を使うためです」
//   「駅と細かい状態の鍵の正本が app/lib に1つ（#1966 と #1964 の書き方の違いは読む側で吸収・試験で両方の書き方を通す）」「作業員W2 のファイルは触らないでください」）:
//   ・駅:場面 の鍵の正本＝mapSceneKeyOf。字は #1966 の枝の正本（scripts/lib/map-shape-compare.shapeSceneKeyOf・W2）と同じ「駅:場面」
//     （W2 のファイルは触らない＝同じ字になる事は試験 app/lib/__tests__/map-tree-key.test.ts が W2 の関数と突き合わせて止める）。
//   ・読む側は parseMapSceneKey・mapSceneCellOf で「駅:場面」（#1966）と「駅 > 場面」（#1964 の station-expect の表の書き方）の両方を受ける。
//   ・木の節の鍵＝段の値を「 > 」でつないだ物（2段目は 駅:場面・場面なしは「駅:（場面なし）」）。木を組む純関数は scripts/lib/map-tree.ts、
//     DB の表（map_tree_nodes・竹内さん 12/28 13時台「作ってよい」・書き手 scripts/map-tree-build.ts）と読み手（map-tree-server・既定 off のスイッチの後ろ）も同じ型を使う。
//   ・枝（2026-12-28 #2004 ⑦・W2 #2002 (a) と1通で合わせた形）: 本線＝お客様の通に答える番。追客の枝＝お客様が黙った時（2段目の場面の所が MAP_TREE_FOLLOWUP_SCENE・
//     3段目が黙った段・4段目が一手・鍵は同じ mapTreeKeysOf で作る・1段目の駅の根は本線の根＝枝は根の下にぶら下がる）。表の branch は mapTreeBranchOf で決める。
//   ・薄い節＝番が MAP_TREE_THIN_N 未満か、会話が MAP_TREE_THIN_CONVS 未満（統括役 12/28 12時台「1つの会話で5番では薄い」）。
//   ・古さ: 木は毎晩作り直す。作った時刻から MAP_TREE_MAX_AGE_HOURS を超えた木は読まない（PC が止まった晩に古い木を読まない）。流れの点検も同じ線で赤にする。
//   ・地図の駅（apply-route-map の ROUTE_NODES）は引数でもらう＝このファイルは何も import しない（apply-route-map → route-map-extras → station-expect →
//     ここ、の輪を作らない・station-expect が両方の書き方を読むためにここを読む）。
//
// ─── 駅:場面 の鍵（#1966 の正本の字） ─────────────────────────────
/** 場面なしの名（reply-scene の other・turn-situation.turnSceneOf も other を場面なしにする） */
export const MAP_SCENE_NONE = "other";
/** 正本の書き方（#1966）「駅:場面」 */
export const MAP_SCENE_SEP = ":";
/** #1964（station-expect の表）の書き方「駅 > 場面」。読む側だけが受ける（新しく書く所では使わない） */
export const MAP_SCENE_SEP_1964 = " > ";
/** 地図の駅の id の形（駅の一覧を渡さない時の確かめ・分かれ道の「分:<id>」や日本語の頭は駅でない） */
export const MAP_NODE_ID_RE = /^[a-z][a-z0-9_]*$/;
type Nodes = Readonly<Record<string, unknown>>;
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
/** 地図の駅か（nodes＝apply-route-map の ROUTE_NODES を渡す） */
export const isMapNodeIn = (nodes: Nodes, s: unknown): s is string => typeof s === "string" && has(nodes, s);

/** 番の場面（前後の空白を除く・空・other・字でない時は null＝場面なし） */
export function mapSceneOf(scene: unknown): string | null {
  const s = typeof scene === "string" ? scene.trim() : "";
  return s && s !== MAP_SCENE_NONE ? s : null;
}
/** 駅:場面 の鍵（駅か場面が空・場面が other の時は null＝その段では駅に戻す） */
export function mapSceneKeyOf(node: string | null | undefined, scene: unknown): string | null {
  const n = typeof node === "string" ? node.trim() : "", s = mapSceneOf(scene);
  return n && s ? `${n}${MAP_SCENE_SEP}${s}` : null;
}
/**
 * 駅:場面 の鍵を読む（「駅:場面」と「駅 > 場面」の両方）。木の3段目より深い鍵・駅でない頭（分かれ道の「分:<id>」等）・読めない鍵は null。
 * nodes を渡すと頭が地図の駅かを一覧で確かめる（渡さない時は駅の id の形 MAP_NODE_ID_RE で確かめる）。
 */
export function parseMapSceneKey(key: unknown, nodes?: Nodes): { node: string; scene: string } | null {
  if (typeof key !== "string") return null;
  const k = key.trim();
  let node: string, rest: string;
  const i = k.indexOf(MAP_SCENE_SEP_1964);
  if (i > 0 && !k.slice(0, i).includes(MAP_SCENE_SEP)) { node = k.slice(0, i); rest = k.slice(i + MAP_SCENE_SEP_1964.length); }
  else {
    const j = k.indexOf(MAP_SCENE_SEP);
    if (j <= 0) return null;
    node = k.slice(0, j); rest = k.slice(j + MAP_SCENE_SEP.length);
  }
  if (rest.includes(MAP_SCENE_SEP_1964) || rest.includes(MAP_SCENE_SEP)) return null;
  const n = node.trim(), s = mapSceneOf(rest);
  if (!n || !s) return null;
  return (nodes ? isMapNodeIn(nodes, n) : MAP_NODE_ID_RE.test(n)) ? { node: n, scene: s } : null;
}
/** 鍵を正本の書き方「駅:場面」へ（読めない鍵は null） */
export function canonMapSceneKey(key: unknown, nodes?: Nodes): string | null {
  const p = parseMapSceneKey(key, nodes);
  return p ? mapSceneKeyOf(p.node, p.scene) : null;
}
/** 駅:場面 のマスを引く（表の鍵が「駅:場面」でも「駅 > 場面」でも同じマス・正本の書き方を先に見る）。key＝表にあった鍵の字 */
export function mapSceneCellOf<T>(cells: Readonly<Record<string, T>> | null | undefined, node: string | null | undefined, scene: unknown): { key: string; cell: T } | null {
  const n = typeof node === "string" ? node.trim() : "", s = mapSceneOf(scene);
  if (!cells || !n || !s) return null;
  for (const key of [`${n}${MAP_SCENE_SEP}${s}`, `${n}${MAP_SCENE_SEP_1964}${s}`]) if (has(cells, key)) return { key, cell: cells[key] };
  return null;
}

// ─── 地図の木の鍵と節 ─────────────────────────────────────
/** 木の版。2026-12-28 #2012 ①: 4段目の札に both:<種類>（返信＋AIX）を足したので @2（前の版の木は札の種類が違う＝読む側は版が違う木を読まない） */
export const MAP_TREE_V = "map-tree@2";
/** 毎朝の物差しの名（quality_daily・頭は route＝地図）。ブレインが読むのはこの1行（#2004 ④）・DB の表 map_tree_nodes は節ごとの数と履歴（#2004 ⑦）。
 *  会話で数えた申込だけは、この1行に印 byConvIn がある晩に表の列 by_conv から付ける（#2003・MAP_TREE_BY_CONV_IN_TABLE） */
export const MAP_TREE_METRIC = "route:map_tree";
/** 段の名（古い木 app/lib/scene-map-tree.ts の LEVELS と同じ並び） */
export const MAP_TREE_LEVELS = ["駅", "細かい状態", "お客様の次の通", "竹内さんの一手"] as const;
/** 2段目の場面なし（#1966 の正本では駅だけの枝に数える番） */
export const MAP_TREE_NO_SCENE = "（場面なし）";
/** 3段目のお客様の通なし（竹内さんが続けて送った番・統括役 12/28「通なしの値で数え、落とさない」） */
export const MAP_TREE_NO_KIND = "（通なし）";
/** 一手の後の返事の窓が開いている（48時間たっていない） */
export const MAP_TREE_REPLY_OPEN = "（窓が開いている）";
/** 段をつなぐ字（2段目は 駅:場面 のまま） */
export const MAP_TREE_JOIN = " > ";
/** 次の駅が変わらずに終わった番の前置き（end:lost＝失注・end:stalled＝止まり・end:open＝まだ） */
export const MAP_TREE_END = "end:";
export const MAP_TREE_APPLY = "applying";
/** 終わりの名（画面・朝の1枚の字） */
export const MAP_TREE_END_JA: Readonly<Record<string, string>> = { applying: "申込", "end:lost": "失注", "end:stalled": "止まり", "end:open": "まだ" };
/** 細い節の線（番）。scripts/lib/map-dist.MAP_THIN_N（W2）と同じ 5（試験で突き合わせる） */
export const MAP_TREE_THIN_N = 5;
/** 細い節の線（会話）。1つか2つの会話だけの節は、その会話を除くと答えが残らないか1つの会話で決まる＝薄い */
export const MAP_TREE_THIN_CONVS = 3;
/** 木の古さの線（時間）。毎晩作り直すので、36時間を超えた木は前の晩に作れていない */
export const MAP_TREE_MAX_AGE_HOURS = 36;
/** 網をたどる最大の手数 */
export const MAP_TREE_MAX_STEPS = 8;
export type MapTreeOrigin = "takeuchi" | "polished_staff";
export const MAP_TREE_ORIGINS: readonly MapTreeOrigin[] = ["takeuchi", "polished_staff"];
/** 4段目に入れない一手の札の揺れ（scripts/lib/turn-outcomes.labelNoiseOf の名・#1964 の EXPECT_MOVE_NOISE と同じ・KB 584dd29b） */
export const MAP_TREE_ACT_NOISE: readonly string[] = ["style_writer", "aix_no_press", "aix_unknown"];

/** 木の節（DB の表 map_tree_nodes の1行と同じ形） */
export type MapTreeNode = {
  key: string; origin: MapTreeOrigin; depth: 1 | 2 | 3 | 4;
  station: string; scene: string | null; ck: string | null; act: string | null; parent: string | null;
  /** 番・会話・前に進んだ（次の駅が主の道で先か申込）・申込まで行った（結末 won/applied）・結末の分かる番・申込30日（分かる番 ap30N のうち） */
  n: number; convs: number; advanced: number; reached: number; finished: number; ap30: number; ap30N: number;
  /** 次の駅 → [番, そのうち申込まで行った番, 会話] */
  next: Record<string, [number, number, number]>;
  /** 本線は4段目だけ: 一手の後のお客様の返事 → 番。追客の枝（followup）は2〜4段目: 返した（48時間内）・返さない・（窓が開いている） → 番（W2 #2002 (a)） */
  nextReply: Record<string, number>;
  /** 申込まで行った番で一番多かった本人の一手（1〜3段目） */
  goalAct: string | null;
  /** 読む節（薄い節は数の足りる上の段の鍵＝元の印「上の段へ戻した」） */
  readKey: string;
  /** 会話で数えた申込（2026-12-28 作業員W1 #2003・番で数えると同じ会話の往復が重なって申込の割合が高く出る＝会話でも数える〔私の要約〕）。無い木（古い晩・追客の枝）は読む側が番の数に戻す */
  byConv?: MapTreeByConv;
};
/**
 * 会話で数えた申込（reached＝この節の会話のうち申込まで行った〔結末 won/applied〕会話・next＝次の駅ごとに、その枝を通った会話のうち申込まで行った会話＝0 の駅は入れない）。
 * 置き場（2026-12-28 #2003・竹内さんの OK〔問い 5a11a98c「足す（オススメ）」・KB 008d55cd〕）: DB の正本は表 map_tree_nodes の列 by_conv（scripts/lib/map-tree.ts の
 *   MAP_TREE_NODES_OPT_COLS）。列に書けた晩は quality_daily の detail の節から外して印 byConvIn（MAP_TREE_BY_CONV_IN_TABLE）を置き、読む側（map-tree-server）が列から付ける。
 *   列がまだ無い・表に書けなかった晩は今まで通り detail の節に入れる。晩の json（tree.json）と試験の写し（map-tree-snapshot.ts）は木を丸ごと持つ写しなので節に入れたまま
 */
export type MapTreeByConv = { reached: number; next: Record<string, number> };
/** 木の表の名（書き手 scripts/lib/map-tree.writeMapTreeNodes・読み手 map-tree-server〔会話で数えた申込の列だけ〕） */
export const MAP_TREE_NODES_TABLE = "map_tree_nodes";
/** 会話で数えた申込が表の列にある晩の印（quality_daily route:map_tree の detail.byConvIn の値・印が無い晩は detail の節の byConv を読む） */
export const MAP_TREE_BY_CONV_IN_TABLE = "map_tree_nodes";
/** 表の1組の日（作った時刻 built_at の JST の日・書き手 map-tree-build と読み手 map-tree-server が同じ物を使う）。読めない時刻は null */
export function mapTreeDayOf(builtAt: string): string | null {
  const ms = Date.parse(builtAt);
  return Number.isFinite(ms) ? new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10) : null;
}

// ─── 4段目の札（2026-12-28 作業員W1・台帳 #2012 ①・竹内さん 12/28 13時台「AIXと返信組み合わせる場面とか ちゃんとそれぞれ把握できるようになってるんかな」・KB 7425f2fc）───
/** 返信＋AIX の札の頭（同じ番に手打ちの文か直した下書きと、押した AIX の両方＝表の act_kind both）。札は both:<AIX の種類> */
export const MAP_TREE_BOTH = "both:";
/**
 * 4段目の札（純関数）: 記録の一手（reply:<意図>／aix:<種類>）と表の一手の種類（reply｜aix｜both）から作る。
 * both で記録の一手が aix の番だけ both:<種類>（返信＋AIX＝どの AIX と組んだか）。ほかはそのまま（both でも記録に AIX が無い番は記録の一手のまま）。
 * 木を組む所（scripts/lib/map-tree.buildMapTree）と追客の枝（W2）が同じ札を使う
 */
export function mapTreeActOf(act: string | null | undefined, actKind: string | null | undefined): string | null {
  if (!act) return null;
  return actKind === "both" && act.startsWith("aix:") ? `${MAP_TREE_BOTH}${act.slice(4)}` : act;
}
/** 4段目の札の一手の種類（reply｜aix｜both・読めない札は null） */
export type MapTreeMove = "reply" | "aix" | "both";
export function mapTreeMoveOf(act: string | null | undefined): MapTreeMove | null {
  if (!act) return null;
  return act.startsWith(MAP_TREE_BOTH) ? "both" : act.startsWith("aix:") ? "aix" : act.startsWith("reply:") ? "reply" : null;
}
/** 枝ごとの把握の当たり（#2012 ②・毎朝・LLM 0）の quality_daily の metric（書き手は scripts/map-tree-build.ts の1か所） */
export const MAP_TREE_HIT_METRIC = "route:map_tree_branch_hit";

// ─── 枝（2026-12-28 #2004 ⑦・表 map_tree_nodes の branch） ─────────────
/** 追客の枝（お客様が黙った時・W2 #2002 (a)）の2段目の場面の所の名。鍵は mapTreeKeysOf({ scene: これ, ck: "黙って<段>", … })＝「駅:（黙った時） > 黙って3〜7日 > 一手」 */
export const MAP_TREE_FOLLOWUP_SCENE = "（黙った時）";
/** 枝: reply＝お客様の通に答える番（本線）・followup＝お客様が黙った時の追客 */
export type MapTreeBranch = "reply" | "followup";
export const MAP_TREE_BRANCHES: readonly MapTreeBranch[] = ["reply", "followup"];
/** 節の枝（2段目より下で場面が MAP_TREE_FOLLOWUP_SCENE なら追客・ほかは本線。1段目の駅の根は本線＝追客の枝は本線の根の下にぶら下がる） */
export function mapTreeBranchOf(x: { depth: number; scene: string | null }): MapTreeBranch {
  return x.depth >= 2 && x.scene === MAP_TREE_FOLLOWUP_SCENE ? "followup" : "reply";
}

/** 申込への一番太い道（駅の網の厚い枝の割合の積・path は駅から申込まで・木を組む scripts/lib/map-tree.mapTreeNetworkOf と読む map-tree-read が同じ型） */
export type MapTreeBestPath = { from: string; path: string[]; steps: number; p: number };

/** 2段目の値（場面・other と空は場面なし） */
export function mapTreeSceneOf(scene: unknown): string {
  return mapSceneOf(scene) ?? MAP_TREE_NO_SCENE;
}
/** 節の鍵（1〜4段）。4段目は本人と確かめた一手がある番だけ（無ければ null）。駅が地図（nodes＝ROUTE_NODES）に無い番は null */
export function mapTreeKeysOf(r: { station: string | null; scene: unknown; ck: string | null; act: string | null; actOwn: boolean }, nodes: Nodes): [string, string, string, string | null] | null {
  if (!isMapNodeIn(nodes, r.station)) return null;
  const k1 = r.station;
  const k2 = mapSceneKeyOf(k1, r.scene) ?? `${k1}${MAP_SCENE_SEP}${MAP_TREE_NO_SCENE}`;
  const k3 = `${k2}${MAP_TREE_JOIN}${r.ck ?? MAP_TREE_NO_KIND}`;
  const k4 = r.act && r.actOwn ? `${k3}${MAP_TREE_JOIN}${r.act}` : null;
  return [k1, k2, k3, k4];
}
/** 厚い節（番も会話も足りる） */
export function mapTreeThick(n: number, convs: number, thinN = MAP_TREE_THIN_N, thinConvs = MAP_TREE_THIN_CONVS): boolean {
  return n >= thinN && convs >= thinConvs;
}
/** 木の古さ（作った時刻・今・線の時間）: fresh＝線の内（今より先の時刻・読めない時刻は fresh でない） */
export function mapTreeFreshOf(builtAt: string | null | undefined, nowMs: number, maxHours = MAP_TREE_MAX_AGE_HOURS): { fresh: boolean; hours: number | null } {
  const ms = typeof builtAt === "string" ? Date.parse(builtAt) : NaN;
  if (!Number.isFinite(ms) || !Number.isFinite(nowMs)) return { fresh: false, hours: null };
  const h = Math.round(((nowMs - ms) / 3_600_000) * 10) / 10;
  return { fresh: h >= -0.2 && h <= maxHours, hours: h };
}
/** 木の json・quality_daily の route:map_tree の detail から作った時刻（built_at）を読む（無い・形が違う時は null） */
export function mapTreeBuiltAtOf(detail: unknown): string | null {
  if (!detail || typeof detail !== "object" || Array.isArray(detail)) return null;
  const v = (detail as { built_at?: unknown }).built_at;
  return typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null;
}
/**
 * 流れの点検の1行の判定（純関数・統括役 12/28「built_at の古さを流れの点検に出す」）。
 * 入力＝quality_daily の route:map_tree の一番新しい行（無ければ null）。赤＝行が無い・作った時刻が読めない・線（36時間）を超えた。
 */
export function mapTreeStaleVerdictOf(row: { day?: unknown; detail?: unknown } | null | undefined, nowMs: number, maxHours = MAP_TREE_MAX_AGE_HOURS): { red: boolean; why: string; hours: number | null } {
  if (!row) return { red: true, why: `${MAP_TREE_METRIC} の行が無い（夜の map-tree-build が書いていない）`, hours: null };
  const at = mapTreeBuiltAtOf(row.detail);
  if (!at) return { red: true, why: `${MAP_TREE_METRIC} の作った時刻（built_at）が読めない`, hours: null };
  const f = mapTreeFreshOf(at, nowMs, maxHours);
  return f.fresh ? { red: false, why: `地図の木は ${f.hours}時間前に作った`, hours: f.hours } : { red: true, why: `地図の木が古い（${f.hours}時間前・線 ${maxHours}時間）`, hours: f.hours };
}
