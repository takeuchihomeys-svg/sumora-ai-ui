// scripts/lib/map-check.ts — 地図の枝とステータス（駅＋細かい状態）の毎朝の物差し（backdata:map:*・台帳 #1966 ⓪-0・純関数・LLM 0・DB 0・本文なし）
//
// 2026-12-28 作業員W2（竹内さん 12/28 1時台「地図の枝もしっかり整備してそろえていく／かなり今弱い」「データベースで強化していく」・2時台「ゴール申込で細かく整えるように／
//   見つかった穴改善していくし土台ちゃんと整えるように／仕組として強化していく」・KB 45d76c58・11265fa3・87b038bd・統括役 12/28 2時台の頼み「⓪-0 物差しを先に作る（LLM 0）」）:
//   ⓪-1〜⓪-5（状態の無い駅を作る・形を比べて決める・名前の辞書・ゴールの手前を埋める・細かく持ち引く時は戻す）を直す前に、穴を毎朝の数にした。
//   数は毎朝の scripts/audit-backdata-daily.ts --write（朝の鎖）が backdata-check.backdataQualityRows を通して quality_daily に書き、赤の線は scripts/lib/map-red.ts。
//   理解の書面 ① 形: 順に行う手（表の行 → 対象の番を分ける → 行ごとに駅・分かれ道・状態を数える → 記録の番と結ぶ → 次の駅の当たり → 行にする）。
//      物差しどうしは独立（1つが落ちても他は数える）。地図の形の点検（mapShapeIssuesOf）は表の行と別の入口（コードの正本だけ・試験が止める）。
//   ② 前提: 入口は近い過去の番の表（conductor_turn_vectors の駅・分かれ道・細かい状態・向き・後の駅・結末・回）と、竹内さんの全部の記録の番（full-record の turns・会話は頭8字）。
//      ゴールは申込: 向きが「申込以降」の行（申込中・成約）は対象外の結末＝番を埋めない・分母に入れない（KB 11265fa3）。
//      例外: 表が空の日＝行を書かない・記録の表が無い日＝記録の要る3つ（送信から離れた結び・記録に当たらない行・ゴールの手前の記録の数）は書かない／分母 0 にする・
//      後の駅の無い行（最後の番・申込以降）は次の駅の分母に入れない・結末の終わっていない回（open・viewing_set・viewed）は申込に届いた割合に入れない。
//   ③ 入れ物: quality_daily の 12行（backdata:map:*・value・n・detail に駅・分かれ道・状態の id と数だけ＝本文・名前なし）。流れの点検は backdata:% を全部読む＝読む側は直さない。
//   ④ 言い直し: 「竹内さんの番の表で、駅の無い番・細かい状態の無い番・その駅に置けない状態・状態の無い駅・正本に無い名前・細い枝・ゴールの手前の番の抜けを数え、
//      次の駅をその会話を除いて当てた時に素朴な基準（駅だけで一番多い次の駅）を上回るか、駅と枝ごとに申込に届いた割合、
//      送信から離れた記録の番に結んだ行、記録の番に当たらない行を毎朝数える」。
//   12/28 03時の本番（表 1,578行・申込以降 288・対象 1,290・記録 2,293番）: 駅なし 8.7%（112＝写し 12/25 に番の無い A2 の 94＋7日より後の遅い返事 18）・
//      細かい状態なし 31.4%（370/1,178）・置けない状態 46.3%（374/808）・状態の無い駅 4（問い合わせ・物件ピックアップ・内覧予定・内覧後）・正本に無い名前 0・
//      細い枝（5番未満）59/109 本・その番 10.6%・ゴールの手前 16番（内覧後 15・申込準備 1）・次の駅（その会話を除く）1手先 細かい段 40.7% 対 素朴 36.2%・
//      2手先 28.1% 対 30.1%（細かい状態が2手先を当てない＝⓪-2 の形の比べに渡す）・送信から2分より離れた結び 0・記録の番に当たらない行 18。
//   なぜ「その会話を除く」か: 同じ会話の別の番は同じ続きの駅を持つ。その番だけ除くと細かい段ほど同じ会話の答えが漏れて甘くなる（12/28: 1手先の細かい段 41.0%→40.7%・
//      自分も入れると 48.1%）。正本はここ 1つ（#1964 の指標の作り手も同じ数え方を使う・統括役 12/28 2時台「素朴な基準を上回らない指標は使いません」）。
// 2026-12-28 作業員W2（#1966 ③・統括役 12/28 7時台「#1966 ③ は A で進めてください」・KB 45d76c58 の③「細い枝は近い枝へ束ねるか、竹内さんの全部の記録で番を埋める」）:
//   理解の書面 ① 形: 分かれ道（駅の中でお客様の番は場面で分かれ、どの枝も駅の流れ＝次の駅か申込に合流する）。細い枝＝番が少なく、その先の分かれ方が読めない枝。
//   ② 前提: 入口は表の行（駅・場面・札）と竹内さんの全部の記録の番（駅・場面・分かれ道）。出口は朝の行の detail だけ（表の札は書き換えない・value と赤は今のまま）。
//      例外: 申込以降は数えない・駅なしは別に数える・場面なし＝駅だけの枝（どの場面の枝にも入らない番＝no_scene）。記録に場面の欄が無い日は記録で数え直さない。
//   ③ 入れ物: 札（SUBSTATES）は「1つの駅に置く話題」で駅×話題を表せない。枝の正本は駅×場面（⓪-2 の1つの段・route_node と scene の今ある2つの列）。
//      札は名前の辞書（apply-route-substate.substateSceneOf）で場面に束ねる（辞書に無い札・場面に当たらない札は束ねない＝数と名を detail に出す）。
//   ④ 言い直し（私の要約）: 「番の少ない枝は親の駅と一緒に読むか、竹内さんの全部の番で数えて番を足す」。
//   12/28 の写し（表 1,194番・記録 1,722番）: 表の枝 73・細い枝 27（番 6.1%）→ 記録で数え直すと 枝 79・細い枝 23（番 3.4%）・表の細い枝のうち 10本が記録で5番以上。
//      札の話題＝番の場面 526/817・置けない札 377 のうち 195 は番の場面が札の話題と同じ（別の駅の同じ話題）。
//   組分けは会話 id を全部使う（統括役 12/28 7時台）: 表の番は会話 id のまま・記録の番は表の会話 id に引き直す（表に無い会話・頭8字が同じ別の会話がある時は頭8字のまま＝数を出す）。
//      写し（頭8字）で数えた ③ の比べとは組分けが違う＝分けての数が 1点ほどずれる（その会話を除く whole と駅だけは同じ・試験が止める）。
// 2026-12-29 作業員W2（#1966 ③⑤・統括役 12/29 12時台の決め「⑤ の 2手先は駅で読む（細かい段は素朴を上回るまで使わない）」「③ は満たしていると読む。
//   朝の行 backdata:map:thin・next1・next2 の value と赤を決めた段（1手先 駅×場面・2手先 駅）に替え、朝の 1行に「駅へ束ねた N・記録で埋まる N」を足す」・KB 12f57af9）:
//   理解の書面 ① 形: 分かれ道（どの段で読むか＝手先ごとに1つ・SHAPE_READ_LEVEL）。value はその読む段の当たり（細い枝は駅へ戻す＝束ねる）。
//   ② 前提: 入口は今までと同じ番（next と nextShape は同じ番）。前の段（駅×札＝表の札）の数は消さずに detail.sub へ移す。12/29 06:33 の本番: 1手先 駅×場面 分けて 40.4% 対 素朴 36.0%・
//      2手先 駅 29.9% 対 29.9%（駅で読むと素朴な基準そのもの＝差 0）・細い枝 駅×場面 27/73（その番 6.1%）・記録で埋まる 10。
//      例外: 読む段を数えていない日（1つの段の数が無い・level が読む段と違う）は前の段の数を value に置き value_level で分かる（map-red が食い違いを赤にする）。
//   ③ 入れ物: 行の名前・数は増やさない（value・n・detail の欄を替えて足すだけ・版 map-check@2）。読む側（map-red）は value_level・read・naive_level を読む（型だけの import のまま）。
//   ④ 言い直し（私の要約）: 「朝の数と赤は、実際に読む段（1手先 駅×場面・2手先 駅）で数える。読む段が駅でない手先だけ素朴を下回ったら赤。読む段と赤の段がずれたら赤」。
// 2026-12-30 作業員W2（台帳 #2116・統括役 12/30 12時台「良い案です」）: 数えた表の指紋（mapTableFpOf・地図が読む列だけ）と行の数を朝の行の detail.table に写す。
//   前の朝と比べて「表が前の朝と同じ（動いていない）」の印を付けるのは scripts/lib/map-same.ts（書く前の朝の点検が足す・value と赤は変えない・版 @2 のまま）。
// 2027-01-01 作業員W2（台帳 #2098 ⑧・KB b1092e9e・統括役 01/01「#2098 ⑧: 4か所（chainHitOf を含む）・value を新に・版 map-check@3 で作ってよい。
//   chainHitOf は私の 12/31 のコードだが、直してよい」）: 次の駅の当たりを時刻そろえに（版 map-check@3）。
//   理解の書面 ① 形: 順に行う手（数える番ごとに、その番の時に本番が読めた表を作る → その表で当てる → 当たりを数える）。分かれ道は1つ
//      （表の番が足りるか＝細かい段 → 駅 → 全部の順に戻す・表が空＝当てられない番として外れに数える）。古い数え（その会話を除く）は参考の道＝detail.loo（合流しない）。
//   ② 前提: 入口は表の行の turn_at と direction_detail.later の n・d（記録の番は laterStationsOf の n・d）。札（次の駅）の分かった時刻＝turn_at＋（d＋0.05）日
//      （map-time-cut.mapTimeLaterAtOf＝W1 の mapTreeKnownOf と同じ式）。切りは map-time-cut.mapTimeCutOf（作り直し 22:25・表 01:50）をそのまま使い、
//      同じ会話の前の番も切りより前なら入る（本番の表にも入っている）。例外: d の無い札は表に入れない（答え合わせの正解には使う）・turn_at の読めない番は数えない（untimed）。
//   ③ 入れ物: 次の駅の見本（Sample）に番の時刻 atMs と札の分かった時刻 yAt を足した。4か所: nextHitOf → nextHitTimeOf（1手先・2手先の 全体・駅だけ・駅×札・駅×場面）／
//      shapeDailyOf → shapeDailyTimeOf（value の読む段・use_line・駅ごとの差）／nextShapeRecord（全部の記録の番）／chainHitOf → chainHitTimeOf（2手先の連鎖）。
//      朝の行 backdata:map:next1・next2 の value・naive・margin・sub・shape・shape_record・chain は新、古い数えは detail.loo に同じ欄名で並べる（loo.one_out＝その番だけ除く）。
//      読む側: map-red（value_level・read・naive_level・cut で訳の字）・station-expect の gate1（shape_record → shape の level・station・one.split・use_line＝新の数が入る）・流れの点検 map_foresight。
//   ④ 言い直し（私の要約）: 「朝の地図の当たりも、本番がその番の時に持っていた表だけで当て、後から分かった次の駅を混ぜない。古い数えは参考に並べる」。
//   朝の数は新で下がる見込み（12/31 晩の W1 の数え直し ⑥: 駅 36.9→32.4%・駅:場面 42.7→35.5%・2手先 素朴 29.2→21.6%）。下がるのは数え方の直しで、質の下がりではない。
import type { CheckRow, OwnerTurn } from "./backdata-check";
import { turnKeyMs } from "./rag-vector-compare";
import { DIRECTION_AFTER_APPLY, DIRECTIONS, tableTurnLinksOf, TURN_SEND_MAX_MS } from "./turn-backdata";
import { ROUTE_BRANCHES, ROUTE_NODES } from "../../app/lib/apply-route-map";
import { SUBSTATES, SUBSTATE_ALSO_AT, substateSceneOf } from "../../app/lib/apply-route-substate";
import { MAP_METRIC, MAP_RED_LINE } from "./map-red";
import { FLOW_LINE_AFTER, FLOW_LINE_BETWEEN } from "../../app/lib/turn-flow-line";
import { MAP_THIN_N, mapDistAdd, mapDistTop, type MapDist } from "./map-dist";
import { shapeDailyLineOf, shapeDailyOf, shapeReadHitOf, shapeSceneKeyOf, shapeSceneOf, shapeUseLineOf, SHAPE_READ_LEVEL, SHAPE_SCENE, SHAPE_STATION, type ShapeDaily, type ShapeSample } from "./map-shape-compare";
import { laterStationsOf } from "./turn-backplan";
import { MAP_TIME_CUT_V, MAP_TIME_LAG, mapTimeGroupsOf, mapTimeLagLabelOf, mapTimeLaterAtOf, type MapTimeLag } from "./map-time-cut";

/** 版（2026-12-29 #1966 ③⑤ で @2: thin・next1・next2 の value を決めた段に替えた＝@1 の行の value は駅×札の段。
 *  2027-01-01 #2098 ⑧ で @3: next1・next2 の value・naive・sub・shape・shape_record・chain を時刻そろえに替えた＝@2 の行の数はその会話を除く古い数え） */
export const MAP_CHECK_VERSION = "map-check@3";
/** 前の段（駅×札＝表の札・route_substate）。@1 の thin・next1・next2 の value の段。@2 からは detail.sub に残す（消さない） */
export const MAP_SUB_LEVEL = "駅×札";
/** ゴール（申込）。向きが「申込以降」の行は対象外の結末（番を埋めない） */
export const MAP_GOAL = "applying";
/** 申込以降の向きの名（書き手 turn-backdata の名をそのまま使う＝名前の辞書 #1966 ⓪-3） */
export const MAP_AFTER_APPLY_DIRECTION: string = DIRECTION_AFTER_APPLY;
/** ゴールの手前の駅（⓪-4 で埋めるのはここだけ・統括役 12/28 2時台） */
export const MAP_GOAL_FRONT: readonly string[] = ["viewed", "apply_prep"];
/**
 * ゴールの手前の記録の番（#1966 ⓪-4・統括役 12/28「申込中・成約は対象外の結末（番は埋めない）。⓪-4 で埋めるのは内覧後と申込の準備だけ」）:
 *   in＝伏せの線の中（scope in）の番・between＝流れの線（#1941 ⑦）で記録ではまだ申込の前と分かった番（伏せの線の外）。
 *   申込の後（印 after＝申込中・成約）と、流れの線の番でゴールの手前の外の駅の番は数えない。
 *   between の番は申込の書類の門（conductor-turn-vectors の APPLY_DOCS_RE）で表に入れない＝表は伏せの線のまま、地図の流れは記録で埋める
 */
export function goalFrontSideOf(t: Pick<MapTurn, "scope" | "station" | "flowMark">): "in" | "between" | null {
  if (!t.station || !MAP_GOAL_FRONT.includes(t.station)) return null;
  if (t.scope === "in") return "in";
  return t.flowMark === FLOW_LINE_BETWEEN ? "between" : null;
}
/** 表に無いゴールの手前の番の形: 伏せの線の番（流れの線の番・表に入れない決まり） */
export const MAP_PRIVACY_KIND = "privacy_line";
/** 表に無い番のうち決まりで外す形（作り漏れでない＝赤にしない・backdata-check.flowKindOf の名と同じ・docs_gate＝作り手の申込の書類の門 #1966 ⓪-4・
 *  no_conv＝会話の表に行が無い会話・window_out＝直前の通が作り手の窓の外 #1975） */
export const MAP_RULE_OUT_KINDS: readonly string[] = ["writer_unsure", "followup", "after_other", "docs_gate", "no_conv", "window_out"];
/** 表に無い番のうち送信の書き手の札の穴（本物の穴・統括役 12/28「別の種類として朝の行に数だけ出し、赤にはしない」・作り漏れにも決まりで外すにも入れない・flowKindOf の名と同じ） */
export const MAP_LABEL_KINDS: readonly string[] = ["writer_label_missing", "writer_label_other"];
/** 細い枝の線（この番より少ない枝は細い）。次の駅の当たりで細かい段から戻す線も同じ（細い枝は戻す）。正本は map-dist（#1966 ④ で移した・名と値は同じ） */
export { MAP_THIN_N };
/** 太い枝の線（この番以上） */
export const MAP_THICK_N = 20;
/** 終わった結末・申込に届いた結末（申込に届いた割合の分母と分子） */
export const MAP_FINISHED: readonly string[] = ["won", "applied", "lost", "stalled"];
export const MAP_REACHED: readonly string[] = ["won", "applied"];
const BY_TOP = 12;
/** 記録でも細い枝の名と番を detail に出す数（#1966 ③・12/28 の写しで 23本） */
export const MAP_CANON_THIN_LIST_MAX = 30;

/** 細かい状態が無くてよい駅と訳（申込中・成約は対象外の結末＝番を埋めない・KB 11265fa3） */
export const MAP_NO_SUB_OK: Readonly<Record<string, string>> = {
  applying: "申込以降は対象外の結末（番は埋めない・ゴールは申込・KB 11265fa3）",
  won: "申込以降は対象外の結末（番は埋めない・ゴールは申込・KB 11265fa3）",
};
/** 細かい状態の置き場がまだ無い駅と作る行（作ったら外す＝試験が「作ったのに残っている」を止める）。足した駅（SUBSTATE_ALSO_AT）だけの駅も置き場は無い扱い */
export const MAP_SUB_TODO: Readonly<Record<string, string>> = {
  viewed: "#1966 ⓪-1（全部の記録で24番・15会話・どの場面も10番未満＝⓪-2 の比べの後に決める）",
  // 物件ピックアップ・内覧予定・問い合わせは 12/28 に作った（apply-route-substate の SUBSTATE_BY_SCENE・表の札だけ）
};

// ─── 地図の形の点検（コードの正本だけ・表の行は読まない）─────────────────
export type ShapeNode = { nextNode: string | null; altNext?: { node: string } | null; arms?: ReadonlyArray<{ to: string }> };
export type ShapeInput = {
  nodes: Readonly<Record<string, ShapeNode>>;
  branches: Readonly<Record<string, { wayBack: { to: string | null } }>>;
  substates: ReadonlyArray<{ id: string; at: string }>;
  alsoAt: Readonly<Record<string, readonly string[]>>;
  noSubOk: Readonly<Record<string, string>>;
  subTodo: Readonly<Record<string, string>>;
  goal: string;
  goalFront: readonly string[];
};
export const MAP_SHAPE: ShapeInput = { nodes: ROUTE_NODES, branches: ROUTE_BRANCHES, substates: SUBSTATES, alsoAt: SUBSTATE_ALSO_AT, noSubOk: MAP_NO_SUB_OK, subTodo: MAP_SUB_TODO, goal: MAP_GOAL, goalFront: MAP_GOAL_FRONT };
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** 地図の形の点検（純関数）。返すのは問題の文（id だけ）。空＝よい。
 *  どの駅も本線・内覧なしの道・腕の先で申込に着く（ゴールの後の駅を除く）／分かれ道の戻り先は止まり（null）か申込に着く駅／
 *  細かい状態の置き場と足した駅は地図にある／どの駅にも細かい状態の置き場があるか「無しでよい訳」か「作る行」がある（作った駅に訳・作る行が残らない） */
export function mapShapeIssuesOf(s: ShapeInput): string[] {
  const out: string[] = [];
  const nodeIds = Object.keys(s.nodes), brIds = Object.keys(s.branches);
  const isNode = (x: string) => has(s.nodes, x), isBranch = (x: string) => has(s.branches, x);
  if (!isNode(s.goal)) out.push(`ゴール ${s.goal} が駅に無い`);
  for (const id of nodeIds) if (isBranch(id)) out.push(`${id} が駅にも分かれ道にもある（置き場の名が重なる）`);
  const edges = (id: string): string[] => {
    const n = s.nodes[id];
    return [n.nextNode, n.altNext?.node ?? null, ...(n.arms ?? []).map((a) => a.to)].filter((x): x is string => typeof x === "string" && x.length > 0);
  };
  for (const id of nodeIds) for (const to of edges(id)) if (!isNode(to)) out.push(`駅 ${id} の行き先 ${to} が駅に無い`);
  // ゴールに着く駅（行き先がゴールに着く駅を足していく）とゴールより後の駅（ゴールから前へたどる）
  const reach = new Set<string>(isNode(s.goal) ? [s.goal] : []);
  for (let changed = true; changed; ) {
    changed = false;
    for (const id of nodeIds) if (!reach.has(id) && edges(id).some((to) => reach.has(to))) { reach.add(id); changed = true; }
  }
  const after = new Set<string>();
  const stack = isNode(s.goal) ? [s.goal] : [];
  while (stack.length) { const x = stack.pop()!; for (const to of edges(x)) if (isNode(to) && !after.has(to)) { after.add(to); stack.push(to); } }
  for (const id of nodeIds) if (!reach.has(id) && !after.has(id)) out.push(`駅 ${id} から申込（${s.goal}）に着かない（ゴールの後の駅でもない）`);
  for (const id of brIds) {
    const to = s.branches[id].wayBack.to;
    if (to === null) continue; // 止まり（検討・音信不通＝お客様の反応で戻る）
    if (!isNode(to)) out.push(`分かれ道 ${id} の戻り先 ${to} が駅に無い`);
    else if (!reach.has(to)) out.push(`分かれ道 ${id} の戻り先 ${to} から申込に着かない`);
  }
  for (const id of s.goalFront) if (!isNode(id) || !reach.has(id)) out.push(`ゴールの手前の ${id} が申込に着く駅に無い`);
  const ids = new Set<string>();
  for (const x of s.substates) {
    if (ids.has(x.id)) out.push(`細かい状態 ${x.id} が2つある`);
    ids.add(x.id);
    if (!isNode(x.at) && !isBranch(x.at)) out.push(`細かい状態 ${x.id} の置き場 ${x.at} が地図に無い`);
  }
  for (const [id, xs] of Object.entries(s.alsoAt)) {
    if (!ids.has(id)) out.push(`足した駅の表の ${id} が細かい状態の一覧に無い`);
    for (const p of xs) if (!isNode(p) && !isBranch(p)) out.push(`細かい状態 ${id} の足した駅 ${p} が地図に無い`);
  }
  const home = new Set(s.substates.map((x) => x.at));
  for (const id of nodeIds) {
    const ok = has(s.noSubOk, id) ? s.noSubOk[id] : undefined, todo = has(s.subTodo, id) ? s.subTodo[id] : undefined;
    if (home.has(id)) {
      if (ok !== undefined) out.push(`駅 ${id} は細かい状態があるのに「無しでよい訳」が残っている`);
      if (todo !== undefined) out.push(`駅 ${id} は細かい状態を作ったのに「作る行」が残っている（外す）`);
      continue;
    }
    if (ok === undefined && todo === undefined) out.push(`駅 ${id} に細かい状態も「無しでよい訳」も「作る行」も無い`);
    if (ok !== undefined && todo !== undefined) out.push(`駅 ${id} に「無しでよい訳」と「作る行」の両方がある`);
    if (ok !== undefined && !ok.trim()) out.push(`駅 ${id} の「無しでよい訳」が空`);
    if (todo !== undefined && !todo.trim()) out.push(`駅 ${id} の「作る行」が空`);
  }
  for (const id of [...Object.keys(s.noSubOk), ...Object.keys(s.subTodo)]) if (!isNode(id)) out.push(`「無しでよい訳」「作る行」の ${id} が駅に無い`);
  return out;
}

// ─── 表の行の物差し ─────────────────
export type MapRow = Pick<CheckRow, "source_key" | "conversation_id" | "turn_at" | "route_node" | "route_branch" | "route_substate" | "direction" | "direction_detail" | "outcome" | "outcome_stage" | "episode_no" | "scene">;
export type MapTurn = Pick<OwnerTurn, "conv" | "at" | "scope" | "station" | "joined" | "writerSrc" | "flowMark" | "docsGate" | "writerLabel" | "convRow" | "windowOut" | "scene" | "branch">;
/**
 * 地図が読む表の列（MapRow の列＝この数えが読む全部・#2116）。指紋はこの列だけで作る（表のほかの列＝計画・把握などの埋め直しでは指紋は変わらない＝地図にとっては動いていない）
 */
export const MAP_TABLE_FP_COLS: ReadonlyArray<keyof MapRow> = ["source_key", "conversation_id", "turn_at", "route_node", "route_branch", "route_substate", "direction", "direction_detail", "outcome", "outcome_stage", "episode_no", "scene"];
/**
 * 地図が読む表の列の指紋（純関数・#2116・2026-12-30 作業員W2）: 表の行を source_key・turn_at の順に並べ、MAP_TABLE_FP_COLS の値（無い欄は null）を FNV-1a 32 で 8字に。
 *   前の朝と同じ指紋＝地図が読む列が1字も同じ（表が動いていない）。行の並びが違っても同じ指紋。本文・会話の id は朝の行に写さない（指紋の 8字だけ・元には戻せない）
 */
export function mapTableFpOf(rows: ReadonlyArray<MapRow>): string {
  const keyOf = (r: MapRow) => `${r.source_key}\u0000${r.turn_at}`;
  const sorted = [...rows].sort((a, b) => { const ka = keyOf(a), kb = keyOf(b); return ka < kb ? -1 : ka > kb ? 1 : 0; });
  let h = 0x811c9dc5;
  const feed = (s: string) => { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } };
  for (const r of sorted) { feed(JSON.stringify(MAP_TABLE_FP_COLS.map((k) => r[k] ?? null))); feed("\n"); }
  return (h >>> 0).toString(16).padStart(8, "0");
}
export type NextHit = {
  step: 1 | 2; n: number; convs: number;
  /** その会話を除いて数えた当たり（fine＝細かい段から戻す・naive＝駅だけ＝素朴な基準・overall＝全体だけ） */
  fine: number; naive: number; overall: number;
  /** 自分も入れた駅だけ（12/28 の素朴な基準 b7f033b5 と同じ数え方・甘い） */
  naiveIn: number;
  /** その番だけ除いた当たり（同じ会話の別の番は残す・比べのため） */
  loo: { fine: number; naive: number };
  /** 細かい状態があり、その会話を除いても同じ枝に番がある行だけで比べた駅だけ 対 細かい段 */
  paired: { n: number; naive: number; fine: number };
  /** 細かい段から戻した先（細かい段・駅・全体） */
  used: { fine: number; node: number; all: number };
};
export type MapCheck = {
  rows: number; inScope: number; afterApply: number;
  /** 数えた表（#2116）: rows＝表の行・fp＝地図が読む列の指紋（mapTableFpOf）。朝の行の detail.table に写し、前の朝と比べる（scripts/lib/map-same.ts） */
  table: { rows: number; fp: string };
  noNode: { n: number; noNode: number; noDirection: number; recordHasStation: number | null };
  noSub: { n: number; noSub: number; byNode: Record<string, { rows: number; noSub: number }> };
  mismatch: { n: number; mismatch: number; bySub: Record<string, number>; atNode: { same: number; other: number; noNode: number } };
  nodesNoSub: { stations: number; todo: string[]; ok: string[]; borrowed: string[]; branchesNoHome: number; rowsAt: Record<string, number> };
  /** 正本に無い名（駅・分かれ道・細かい状態・後の駅・向き＝turn-backdata の DIRECTIONS・#1966 ⓪-3） */
  unknown: { rows: number; node: Record<string, number>; branch: Record<string, number>; substate: Record<string, number>; later: Record<string, number>; direction: Record<string, number> };
  thin: { branches: number; thin: number; thick: number; rows: number; thinRows: number; thickRows: number };
  /**
   * ゴールの手前（内覧後・申込準備）。rows＝表の対象の行。record＝記録の番（inScope＝伏せの線の中・between＝流れの線の番・#1966 ⓪-4）のうち表にある・無い。
   *   無い番の分け: privacy＝伏せの線の番（表に入れない決まり）・ruleOut＝決まりで外す形（書き手が確かでない・追客・従業員の後）・
   *   label＝送信の書き手の札の穴（数だけ・赤にしない・#1966 ⓪-4）・buildMiss＝作れるのに表に無い番（表の最初より後だけ＝赤）。beforeTable＝表の最初より前の無い番（どの形でも）
   */
  goalFront: { rows: number; convs: number; byNode: Record<string, number>; record: { total: number; inScope: number; between: number; byNode: Record<string, number>; inTable: number; missing: number; byKind: Record<string, number>; privacy: number; ruleOut: number; label: number; buildMiss: number; beforeTable: number } | null };
  /** 流れの線の番の数（記録に印がある日だけ・無い日は null）: between＝申込の前（atGoalFront＝ゴールの手前の駅・elsewhere＝ほかの駅ごと）・after＝申込の後（申込中・成約＝埋めない） */
  flow: { between: number; atGoalFront: number; elsewhere: Record<string, number>; after: number } | null;
  /** その会話を除く古い数え（nextHitOf・#2098 ⑧ から参考＝朝の行の detail.loo） */
  next: NextHit[];
  /** 時刻をそろえた次の駅の当たり（#2098 ⑧・nextHitTimeOf・[1手先, 2手先]）＝朝の行の value・naive・sub の正 */
  nextTime: [NextHitTime, NextHitTime];
  /**
   * 1つの段（⓪-2 の決め＝駅×場面）の朝の数（#1966 ④・[1手先, 2手先]・番の無い手先は null）: 駅ごとの差（1つの段−駅だけ）・使う線。
   *   #2098 ⑧ から時刻そろえ（shapeDailyTimeOf・nextTime と同じ番と表）。赤にしない（統括役 12/28「並べて見張る」・先読みの赤は #1964 の物差しの作り手）
   */
  nextShape: [ShapeDaily | null, ShapeDaily | null];
  /** 1つの段のその会話を除く古い数え（⓪-2 の比べと同じ shapeDailyOf・#2098 ⑧ から参考＝朝の行の detail.loo.shape） */
  nextShapeLoo: [ShapeDaily | null, ShapeDaily | null];
  /** 2手先を連鎖で読む当たり（#2065・#2098 ⑧ から時刻そろえ chainHitTimeOf・並べて見張る＝value・赤・読む段は替えない）。2手先の番が無い日は null */
  nextChain: ChainHit | null;
  /** 連鎖のその会話を除く古い数え（chainHitOf・#2098 ⑧ から参考＝朝の行の detail.loo.chain） */
  nextChainLoo: ChainHit | null;
  /**
   * 枝の正本（#1966 ③・駅×場面＝⓪-2 の1つの段・場面なしは駅だけの枝）。表の対象の番（駅が正本の番＝thin と同じ番）の枝・細い枝・太い枝・場面なし。
   *   record＝竹内さんの全部の記録の対象の番（scope in・駅が正本）で数え直した物（記録が無い日・場面の欄の無い記録は null）: filled＝表の細い枝のうち記録では MAP_THIN_N 番以上の枝
   *   （filledRows＝その表の番）・thinList＝記録でも細い枝（名と番・番の少ない順・MAP_CANON_THIN_LIST_MAX まで）。
   *   2026-12-29（#1966 ③・統括役の決め）: 赤と thin の value はこの段（駅×場面）。toStation＝駅へ束ねた枝（表で MAP_THIN_N 番未満の駅×場面の枝＝読む時は駅へ戻す・場面なしの
   *   駅だけの枝は束ねる先が自分なので入れない）・toStationRows＝その番・record.toStationFilled＝そのうち記録で MAP_THIN_N 番以上（記録で埋まる）・toStationFilledRows＝その表の番
   */
  canon: { branches: number; thin: number; thick: number; rows: number; thinRows: number; thickRows: number; noScene: number; toStation: number; toStationRows: number;
    record: { turns: number; branches: number; thin: number; thinRows: number; thick: number; noScene: number; filled: number; filledRows: number; toStationFilled: number; toStationFilledRows: number; thinList: Array<[string, number]> } | null };
  /**
   * 札を名前の辞書（apply-route-substate.substateSceneOf）で場面に束ねた時の、札の話題と番の場面（#1966 ③）。labeled＝札のある対象の番（駅が正本）・agree＝札の話題＝番の場面・
   *   noTurnScene＝番に場面なし・none＝辞書にあるが場面に当たらない札・missing＝辞書に無い札（どちらも束ねない＝名と数を出す・静かに消さない）・
   *   mismatch＝その駅にも分かれ道にも置けない札（subMismatch と同じ数）・mismatchSame＝そのうち札の話題＝番の場面（別の駅の同じ話題＝札の誤りでなく入れ物の形）
   */
  labelScene: { labeled: number; agree: number; noTurnScene: number; none: number; noneIds: Record<string, number>; missing: number; missingIds: Record<string, number>; mismatch: number; mismatchSame: number };
  /**
   * 記録の番の1つの段（#1966 ③・[1手先, 2手先]・nextShape と同じ数え方 shapeDailyOf）。後の駅は turn-backplan.laterStationsOf（表の direction_detail.later の作り手と同じ数え方・
   *   相談の台帳の申込の時刻は記録に無い＝申込は申込以降の番で数える）。convs＝記録の対象の会話のうち表の会話 id に引き直せた数（full）・頭8字のまま（head8）。記録が無い日・場面の欄が無い記録は null
   *   #2098 ⑧: steps＝時刻そろえ（記録の番の時刻と後の駅の d・nextShape と同じ切り）・stepsLoo＝その会話を除く古い数え（参考）
   */
  nextShapeRecord: { steps: [ShapeDaily | null, ShapeDaily | null]; stepsLoo: [ShapeDaily | null, ShapeDaily | null]; convs: { full: number; head8: number } } | null;
  reach: { finished: number; reached: number; byNode: Record<string, { rows: number; reached: number; eps: number; epsReached: number }>; byBranch: Array<[string, number, number]> };
  far: { linked: number; far: number; noSendAt: number; maxGapMin: number } | null;
  /**
   * 記録の番に当たらない行（結びの正本 tableTurnLinksOf の訳・#1996）: noConv＝会話が記録に無い・noSendAt＝送信の時刻が無く、お客様の通からの番も無い・
   * noTurnNear＝送信 ±2分に番が無い（記録にその行の番が無い）・collision＝その番を送信により近い別の行に取られた。late＝送信の時刻で結んだ遅い返事
   * （番がお客様の通から7日より後）・fallback＝送信の時刻が無くお客様の通から7日の内の番に結んだ行（late と fallback は結べた行の内訳）
   */
  unmatched: { rows: number; unmatched: number; noConv: number; noSendAt: number; noTurnNear: number; collision: number; late: number; fallback: number } | null;
};

const r1 = (x: number) => Math.round(x * 10) / 10;
const pct = (a: number, b: number) => (b > 0 ? r1((100 * a) / b) : 0);
const strOf = (x: unknown): string | null => (typeof x === "string" && x ? x : null);
const msOf = (x: unknown): number | null => { if (typeof x !== "string" || !x) return null; const m = Date.parse(x); return Number.isFinite(m) ? m : null; };
const bump = (o: Record<string, number>, k: string, by = 1) => { o[k] = (o[k] ?? 0) + by; };
const NODE_SET: ReadonlySet<string> = new Set(Object.keys(ROUTE_NODES));
const BRANCH_SET: ReadonlySet<string> = new Set(Object.keys(ROUTE_BRANCHES));
const DIRECTION_SET: ReadonlySet<string> = new Set<string>(DIRECTIONS);
/** 状態 → 置ける場所（置き場＋足した駅・backdata-check.FINE_PLACES と同じ置き方） */
const SUB_AT: ReadonlyMap<string, readonly string[]> = new Map(SUBSTATES.map((s) => [s.id, [s.at as string, ...(SUBSTATE_ALSO_AT[s.id] ?? [])]] as const));
const SUB_HOME: ReadonlyMap<string, string> = new Map(SUBSTATES.map((s) => [s.id, s.at as string] as const));
/** 後の駅（direction_detail.later の n・位置は残す＝1手先・2手先） */
const laterOf = (dd: unknown): Array<string | null> => {
  const l = dd && typeof dd === "object" ? (dd as { later?: unknown }).later : undefined;
  return Array.isArray(l) ? l.map((x) => (x && typeof x === "object" ? strOf((x as { n?: unknown }).n) : null)) : [];
};
/** 後の駅の d（番から何日後・direction_detail.later の d・位置は laterOf と同じ・数でない時は null）＝札の分かった時刻の元（#2098 ⑧） */
const laterDOf = (dd: unknown): Array<number | null> => {
  const l = dd && typeof dd === "object" ? (dd as { later?: unknown }).later : undefined;
  return Array.isArray(l) ? l.map((x) => { const d = x && typeof x === "object" ? (x as { d?: unknown }).d : undefined; return typeof d === "number" && Number.isFinite(d) ? d : null; }) : [];
};
const topCounts = (o: Record<string, number>, k = BY_TOP): Record<string, number> => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, k).map(([n, c]) => [n.slice(0, 40), c]));

// 数え（addTo）と一番多い答え（topOf）は map-dist（#1966 ④・2026-12-28 作業員W2）: 朝の数が形の比べ（map-shape-compare）を読むようになったので、
//   両方が使う部品を map-dist に移した（map-check ⇄ map-shape-compare の輪を作らない・中身は同じ＝数え方を2つに分けない）
type Dist = MapDist;
const addTo = mapDistAdd, topOf = mapDistTop;
/** 次の駅の1番。fine＝駅:細かい状態（表の札）・scene＝駅:場面（⓪-2 の1つの段の鍵 shapeSceneKeyOf・朝の1つの段の数え #1966 ④ だけが読む）。
 *  atMs＝番の時刻・yAt＝答え（y＝後の駅）が分かった時刻（#2098 ⑧・mapTimeLaterAtOf・null＝分からない＝時刻そろえの表に入れない）。古い数え（nextHitOf・chainHitOf）は読まない */
type Sample = { conv: string; node: string; fine: string | null; scene?: string | null; y: string; atMs?: number; yAt?: number | null };
/** 次の駅の当たり（純関数・#2098 ⑧ から古い数え＝参考）。細かい段（駅:状態）→駅→全体の順に、その会話を除いて MAP_THIN_N 番以上ある段で一番多い次の駅を当てる。
 *  その会話を除いても、後の時刻の番と後から分かった次の駅が表に入る＝甘い（KB b1092e9e）。正は nextHitTimeOf */
export function nextHitOf(samples: ReadonlyArray<Sample>, step: 1 | 2): NextHit {
  const tot = { all: new Map<string, Dist>(), node: new Map<string, Dist>(), fine: new Map<string, Dist>() };
  const conv = { all: new Map<string, Dist>(), node: new Map<string, Dist>(), fine: new Map<string, Dist>() };
  for (const s of samples) {
    addTo(tot.all, "*", s.y); addTo(conv.all, `${s.conv}|*`, s.y);
    addTo(tot.node, s.node, s.y); addTo(conv.node, `${s.conv}|${s.node}`, s.y);
    if (s.fine) { addTo(tot.fine, s.fine, s.y); addTo(conv.fine, `${s.conv}|${s.fine}`, s.y); }
  }
  const out: NextHit = { step, n: samples.length, convs: new Set(samples.map((s) => s.conv)).size, fine: 0, naive: 0, overall: 0, naiveIn: 0, loo: { fine: 0, naive: 0 }, paired: { n: 0, naive: 0, fine: 0 }, used: { fine: 0, node: 0, all: 0 } };
  for (const s of samples) {
    const cAll = conv.all.get(`${s.conv}|*`), cNode = conv.node.get(`${s.conv}|${s.node}`), cFine = s.fine ? conv.fine.get(`${s.conv}|${s.fine}`) : undefined;
    const allL = topOf(tot.all.get("*"), cAll), nodeL = topOf(tot.node.get(s.node), cNode), fineL = s.fine ? topOf(tot.fine.get(s.fine), cFine) : { top: null, n: 0 };
    if (allL.top === s.y) out.overall++;
    if (nodeL.top === s.y) out.naive++;
    if (topOf(tot.node.get(s.node)).top === s.y) out.naiveIn++;
    let p: string | null;
    if (s.fine && fineL.n >= MAP_THIN_N) { p = fineL.top; out.used.fine++; } else if (nodeL.n >= MAP_THIN_N) { p = nodeL.top; out.used.node++; } else { p = allL.top; out.used.all++; }
    if (p === s.y) out.fine++;
    if (s.fine && fineL.n > 0) { out.paired.n++; if (nodeL.top === s.y) out.paired.naive++; if (fineL.top === s.y) out.paired.fine++; }
    // その番だけ除く（比べのため・同じ戻し方）
    const nodeO = topOf(tot.node.get(s.node), null, s.y), fineO = s.fine ? topOf(tot.fine.get(s.fine), null, s.y) : { top: null, n: 0 };
    if (nodeO.top === s.y) out.loo.naive++;
    const pO = s.fine && fineO.n >= MAP_THIN_N ? fineO.top : nodeO.n >= MAP_THIN_N ? nodeO.top : topOf(tot.all.get("*"), null, s.y).top;
    if (pO === s.y) out.loo.fine++;
  }
  return out;
}

/** 2手先の行の読みの名（#2065・連鎖＝1手先の表を2回たどる）。読む段（SHAPE_READ_LEVEL）にはまだ入れない＝detail.chain の read に書くだけ */
export const MAP_CHAIN_READ = "連鎖";
/**
 * 2手先を連鎖で読む当たり（#2065・2026-12-31 統括役・純関数・LLM 0）。理解の書面は台帳 #2065:
 *   1手先の表（今の駅 → 次の駅・その会話を除く）を2回たどり、P(1手先|今の駅) × P(その次|1手先) を足して一番大きい駅を当てる
 *   （1手先を一番多い駅1つに決めずに、1手先の候補を全部重みで足す）。同じ数は名の順で先（mapDistTop と同じ＝毎朝同じ）。
 *   今の駅の1手先の番が MAP_THIN_N 未満・たどれない時は 駅だけ に戻す（その会話を除く・MAP_THIN_N 未満は全体＝shapeCompareOf の 駅だけ と同じ戻し方）。
 *   2手先の表を直に数えるより番が多い（1手先は、2手先がまだ無い新しい番からも教わる）＝番の薄い駅で答えが割れにくい。
 *   12/31 の表（638番・142会話・$S の数え）: 連鎖 30.3% 対 駅だけ 29.2%（連鎖だけ当たり 9・駅だけ当たり 2・会話で引き直す幅 −0.2〜+2.4点・
 *   時間で分けて +2番/192）。上がったのは 興味あり 0→5番・内覧の日が決まった 0→4番、見積は 29→27番。
 *   1手先を一番多い駅1つに決めてたどる形（#2003 の then と同じ形）は 24.1%（幅 −8.0〜−2.0点＝駅だけより確かに低い）。
 *   one＝1手先の見本（mapCheckOf の samples[0]）・two＝2手先の見本（samples[1]）。two が空なら null。
 */
export type ChainHit = {
  n: number; convs: number;
  /** 連鎖の当たり・駅だけの当たり（同じ番・その会話を除く） */
  chain: number; station: number;
  /** 連鎖で当てた番（残りは駅だけに戻した）・連鎖だけ当たった番・駅だけ当たった番 */
  used: number; onlyChain: number; onlyStation: number;
  byNode: Record<string, { n: number; station: number; chain: number }>;
  /** #2098 ⑧: 時刻そろえの印（chainHitTimeOf だけが付ける）と、表が空で連鎖も駅だけも当てられない番（外れに数える） */
  cut?: string; noPred?: number;
};
/** 連鎖の古い数え（#2065・#2098 ⑧ から参考＝朝の行の detail.loo.chain）。正は chainHitTimeOf */
export function chainHitOf(one: ReadonlyArray<Sample>, two: ReadonlyArray<Sample>): ChainHit | null {
  if (!two.length) return null;
  const t1 = new Map<string, Dist>(), c1 = new Map<string, Dist>();
  for (const s of one) { addTo(t1, s.node, s.y); addTo(c1, `${s.conv}|${s.node}`, s.y); }
  const t2 = { all: new Map<string, Dist>(), node: new Map<string, Dist>() }, c2 = { all: new Map<string, Dist>(), node: new Map<string, Dist>() };
  for (const s of two) { addTo(t2.all, "*", s.y); addTo(c2.all, `${s.conv}|*`, s.y); addTo(t2.node, s.node, s.y); addTo(c2.node, `${s.conv}|${s.node}`, s.y); }
  /** その駅の1手先の数え（その会話を除く・名の順・0 以下は入れない） */
  const oneOf = (node: string, conv: string): Array<[string, number]> => {
    const d = t1.get(node), mi = c1.get(`${conv}|${node}`);
    if (!d) return [];
    const out: Array<[string, number]> = [];
    for (const k of [...d.keys()].sort()) { const v = (d.get(k) ?? 0) - (mi?.get(k) ?? 0); if (v > 0) out.push([k, v]); }
    return out;
  };
  const out: ChainHit = { n: two.length, convs: new Set(two.map((s) => s.conv)).size, chain: 0, station: 0, used: 0, onlyChain: 0, onlyStation: 0, byNode: {} };
  for (const s of two) {
    const nd = topOf(t2.node.get(s.node), c2.node.get(`${s.conv}|${s.node}`));
    const st = nd.n >= MAP_THIN_N ? nd.top : topOf(t2.all.get("*"), c2.all.get(`${s.conv}|*`)).top;
    const p1 = oneOf(s.node, s.conv), n1 = p1.reduce((a, [, v]) => a + v, 0);
    let ch: string | null = null;
    if (n1 >= MAP_THIN_N) {
      const score = new Map<string, number>();
      for (const [y1, v1] of p1) {
        const p2 = oneOf(y1, s.conv), n2 = p2.reduce((a, [, v]) => a + v, 0);
        if (!n2) continue;
        for (const [z, v2] of p2) score.set(z, (score.get(z) ?? 0) + (v1 / n1) * (v2 / n2));
      }
      let bv = 0;
      for (const z of [...score.keys()].sort()) { const v = score.get(z) ?? 0; if (v > bv) { bv = v; ch = z; } }
    }
    if (ch !== null) out.used++;
    const p = ch ?? st;
    const hc = p === s.y, hs = st === s.y;
    if (hc) out.chain++;
    if (hs) out.station++;
    if (hc && !hs) out.onlyChain++;
    if (hs && !hc) out.onlyStation++;
    const b = out.byNode[s.node] ?? (out.byNode[s.node] = { n: 0, station: 0, chain: 0 });
    b.n++; if (hs) b.station++; if (hc) b.chain++;
  }
  return out;
}
/** 2手先の行の detail.chain（#2065）: 連鎖で読んだ当たりを、駅だけ（value と同じ戻し方）と並べる。value・赤・読む段は替えない */
function chainDetailOf(c: ChainHit | null, value: number): Record<string, unknown> | null {
  if (!c || !c.n) return null;
  const v = pct(c.chain, c.n), st = pct(c.station, c.n);
  const byNode = Object.fromEntries(Object.entries(c.byNode).sort((a, b) => b[1].n - a[1].n || (a[0] < b[0] ? -1 : 1)).map(([k, x]) => [k, { n: x.n, station: x.station, chain: x.chain }]));
  const how = c.cut ? `時刻そろえ（${c.cut}・数える番の時に本番が読めた1手先・2手先の表だけ・同じ会話の前の番も入る）` : "その会話を除いて";
  return {
    read: MAP_CHAIN_READ, value: v, station: st, margin: r1(v - st), beats_station: c.chain > c.station, vs_value: r1(v - value),
    used: c.used, only_chain: c.onlyChain, only_station: c.onlyStation, by_node: byNode,
    ...(c.cut ? { cut: c.cut, no_pred: c.noPred ?? 0 } : {}),
    note: `2手先を連鎖で読んだ当たり（#2065・1手先の表を${how}2回たどり、1手先の候補を全部重みで足す・1手先が5番未満の駅は駅だけへ戻す）。station＝同じ番・同じ戻し方の駅だけ（読む段が駅だけの日は value と同じ）。by_node は番の数（%でない）。value・赤・読む段は替えない（並べて見張る）`,
  };
}

// ─── 時刻そろえ（#2098 ⑧・2027-01-01 作業員W2・KB b1092e9e）─────────────────
/** 全体の段の名（細かい鍵も駅も使わない） */
export const MAP_ALL_LEVEL = "全体";
/** 時刻そろえで数える段（全体・駅だけ＝素朴な基準・駅×札＝前の段・駅×場面＝1手先の読む段）。読む段（SHAPE_READ_LEVEL）がここに無い時は前の段を value に置く（nextValueOf） */
export const MAP_TIME_LEVELS: readonly string[] = [MAP_ALL_LEVEL, SHAPE_STATION, MAP_SUB_LEVEL, SHAPE_SCENE];
/**
 * 時刻をそろえた次の駅の当たり（nextHitTimeOf）。n＝番の時刻の読める番（untimed＝読めない番は数えない）・hit＝段ごとの当たりの数・
 * used＝段ごとの戻し（key＝その段の鍵・node＝駅へ戻した・all＝全体へ戻した・none＝表が空で当てられない＝外れに数える）・byNode＝駅ごとの番と段ごとの当たり・
 * noKnown＝答えの分かった時刻が読めない番（d が無い＝表に入れない・答え合わせには使う）
 */
export type NextHitTime = {
  step: 1 | 2; n: number; convs: number; cut: string; lag: string;
  hit: Record<string, number>;
  used: Record<string, { key: number; node: number; all: number; none: number }>;
  byNode: Record<string, { n: number; hit: Record<string, number> }>;
  untimed: number; noKnown: number;
};
type TimeTab = { all: Map<string, Dist>; node: Map<string, Dist>; key: Map<string, Map<string, Dist>> };
const timeTabOf = (): TimeTab => ({ all: new Map(), node: new Map(), key: new Map() });
const levelKeyOf = (s: Sample, level: string): string | null => (level === MAP_SUB_LEVEL ? s.fine : level === SHAPE_SCENE ? s.scene ?? null : null);
const timeAdd = (t: TimeTab, s: Sample): void => {
  addTo(t.all, "*", s.y); addTo(t.node, s.node, s.y);
  for (const lv of [MAP_SUB_LEVEL, SHAPE_SCENE]) {
    const k = levelKeyOf(s, lv);
    if (!k) continue;
    let m = t.key.get(lv);
    if (!m) { m = new Map(); t.key.set(lv, m); }
    addTo(m, k, s.y);
  }
};
const isTimed = (s: Sample): boolean => typeof s.atMs === "number" && Number.isFinite(s.atMs);
/** 表に入る時刻の順の出来事（答えの分かった時刻 yAt・番の時刻より後＝番より前には入らない）。yAt の無い番は入れない */
const timeEventsOf = (xs: ReadonlyArray<Sample>): Array<{ at: number; s: Sample }> =>
  xs.filter(isTimed).map((s) => ({ s, at: typeof s.yAt === "number" && Number.isFinite(s.yAt) ? Math.max(s.yAt, (s.atMs as number) + 1) : Number.NaN }))
    .filter((e) => Number.isFinite(e.at)).sort((a, b) => a.at - b.at);
/** 段の戻し方（nextHitOf・shapeDailyOf と同じ: 鍵の段 MAP_THIN_N 番以上 → 駅 MAP_THIN_N 番以上 → 全体）。表が空は当てない（none） */
function timePredictOf(t: TimeTab, s: Sample, level: string): { p: string | null; by: "key" | "node" | "all" | "none" } {
  const k = levelKeyOf(s, level);
  if (k) { const f = topOf(t.key.get(level)?.get(k)); if (f.n >= MAP_THIN_N) return { p: f.top, by: "key" }; }
  if (level !== MAP_ALL_LEVEL) { const nd = topOf(t.node.get(s.node)); if (nd.n >= MAP_THIN_N) return { p: nd.top, by: "node" }; }
  const a = topOf(t.all.get("*"));
  return a.top === null ? { p: null, by: "none" } : { p: a.top, by: "all" };
}
/**
 * 時刻をそろえた次の駅の当たり（純関数・#2098 ⑧・KB b1092e9e の3つ）: 数える番ごとに、本番がその番の時に読めた表（切りの時刻 map-time-cut.mapTimeCutOf より前の番で、
 *   答えの次の駅もそこまでに分かった物＝yAt ≦ 切り）だけで、段ごとに一番多い次の駅を当てる。同じ切りの番は同じ表（mapTimeGroupsOf）。同じ会話の前の番も入る。
 *   素朴な基準（駅だけ）も同じ表・同じ戻し方（駅が MAP_THIN_N 番未満は全体）。表が空の番（最初の晩）は当てられない＝外れ（none）。lag＝null は遅れなし（試験の道）
 */
export function nextHitTimeOf(samples: ReadonlyArray<Sample>, step: 1 | 2, lag: MapTimeLag = MAP_TIME_LAG): NextHitTime {
  const timed = samples.filter(isTimed);
  const zero = () => Object.fromEntries(MAP_TIME_LEVELS.map((l) => [l, 0])) as Record<string, number>;
  const out: NextHitTime = {
    step, n: timed.length, convs: new Set(timed.map((s) => s.conv)).size, cut: MAP_TIME_CUT_V, lag: mapTimeLagLabelOf(lag),
    hit: zero(), used: Object.fromEntries(MAP_TIME_LEVELS.map((l) => [l, { key: 0, node: 0, all: 0, none: 0 }])), byNode: {},
    untimed: samples.length - timed.length, noKnown: 0,
  };
  const evs = timeEventsOf(timed);
  out.noKnown = timed.length - evs.length;
  const t = timeTabOf();
  let ei = 0;
  for (const g of mapTimeGroupsOf(timed, (s) => s.atMs as number, lag)) {
    while (ei < evs.length && evs[ei].at <= g.cut) timeAdd(t, evs[ei++].s);
    for (const s of g.items) {
      const b = out.byNode[s.node] ?? (out.byNode[s.node] = { n: 0, hit: zero() });
      b.n++;
      for (const l of MAP_TIME_LEVELS) {
        const r = timePredictOf(t, s, l);
        out.used[l][r.by]++;
        if (r.p !== null && r.p === s.y) { out.hit[l]++; b.hit[l]++; }
      }
    }
  }
  return out;
}
/** 朝の行の value（#2098 ⑧）: 読む段の時刻そろえの当たり（%）。読む段を数えていない時（MAP_TIME_LEVELS に無い段・全体）は前の段（駅×札）＝value_level で分かる（map-red の食い違いの赤） */
export function nextValueOf(h: NextHitTime, read: string): { value: number; level: string } {
  if (read !== MAP_ALL_LEVEL && Object.prototype.hasOwnProperty.call(h.hit, read)) return { value: pct(h.hit[read], h.n), level: read };
  return { value: pct(h.hit[MAP_SUB_LEVEL] ?? 0, h.n), level: MAP_SUB_LEVEL };
}
/**
 * 時刻をそろえた1つの段の朝の数（純関数・#2098 ⑧・ShapeDaily の形＝読む側 station-expect の gate1・shapeDailyLineOf がそのまま読む）:
 *   station＝駅だけ・one＝level（同じ表・同じ番）。段は選ばない（読む段は決めで固定）・組に分けない＝seeds・folds・picked は 0・one.whole・split・strict は同じ数・膨らみ 0・
 *   使う線＝上がり分 > 0（shapeUseLineOf の膨らみ 0）。駅ごとの差と下がる駅は shapeDailyOf と同じ形。level が駅だけ・数えていない段・番が無い時は null
 */
export function shapeDailyTimeOf(h: NextHitTime, level: string): ShapeDaily | null {
  if (!level || level === SHAPE_STATION || level === MAP_ALL_LEVEL || !h.n || !Object.prototype.hasOwnProperty.call(h.hit, level)) return null;
  const z = (x: number) => x + 0;
  const pt = (a: number, b: number, n: number) => (n > 0 ? z(r1((100 * (a - b)) / n)) : 0);
  const st = h.hit[SHAPE_STATION] ?? 0, one = h.hit[level] ?? 0;
  const gainRaw = (100 * (one - st)) / h.n;
  const byNode: ShapeDaily["byNode"] = {};
  const downs: Array<[string, number]> = [];
  for (const [node, x] of Object.entries(h.byNode).sort((a, b) => b[1].n - a[1].n || (a[0] < b[0] ? -1 : 1))) {
    const s0 = x.hit[SHAPE_STATION] ?? 0, o0 = x.hit[level] ?? 0;
    const sP = pct(s0, x.n), oP = pct(o0, x.n), d = pt(o0, s0, x.n);
    byNode[node] = { n: x.n, station: sP, one: oP, diff: d, strict: { station: sP, one: oP, diff: d } };
    if (o0 - s0 < 0) downs.push([node, (o0 - s0) / x.n]);
  }
  const stP = pct(st, h.n), oneP = pct(one, h.n);
  return {
    level, n: h.n, convs: h.convs, seeds: 0, folds: 0, picked: 0,
    station: stP, one: { whole: oneP, split: oneP, strict: oneP }, strict: { station: stP, level: oneP },
    gain: z(r1(gainRaw)), inflation: 0, useLine: shapeUseLineOf(gainRaw, 0),
    byNode, down: downs.sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1)).map(([n]) => n),
    cut: h.cut, lag: h.lag, noPred: h.used[level]?.none ?? 0,
  };
}
/**
 * 2手先を連鎖で読む当たりの時刻そろえ（純関数・#2098 ⑧・chainHitOf と同じ読み方）: 数える2手先の番ごとに、その番の時に本番が読めた1手先の表と2手先の表
 *   （切りの時刻より前の番で、答えもそこまでに分かった物だけ・同じ会話の前の番も入る）で、P(1手先|今の駅) × P(その次|1手先) を足して一番大きい駅を当てる。
 *   今の駅の1手先が MAP_THIN_N 番未満・たどれない時は駅だけ（2手先の表・駅が MAP_THIN_N 番未満は全体）。表が空は当てない（noPred・外れ）。2手先の番（時刻の読める）が無ければ null
 */
export function chainHitTimeOf(one: ReadonlyArray<Sample>, two: ReadonlyArray<Sample>, lag: MapTimeLag = MAP_TIME_LAG): ChainHit | null {
  const timed2 = two.filter(isTimed);
  if (!timed2.length) return null;
  const t1 = new Map<string, Dist>(), t2 = { all: new Map<string, Dist>(), node: new Map<string, Dist>() };
  const evs = [...timeEventsOf(one).map((e) => ({ ...e, w: 1 as const })), ...timeEventsOf(timed2).map((e) => ({ ...e, w: 2 as const }))].sort((a, b) => a.at - b.at);
  const add = (e: (typeof evs)[number]) => { if (e.w === 1) addTo(t1, e.s.node, e.s.y); else { addTo(t2.all, "*", e.s.y); addTo(t2.node, e.s.node, e.s.y); } };
  /** その駅の1手先の数え（切りまでの表・名の順・0 以下は入れない） */
  const oneOf = (node: string): Array<[string, number]> => {
    const d = t1.get(node);
    if (!d) return [];
    const out: Array<[string, number]> = [];
    for (const k of [...d.keys()].sort()) { const v = d.get(k) ?? 0; if (v > 0) out.push([k, v]); }
    return out;
  };
  const out: ChainHit = { n: timed2.length, convs: new Set(timed2.map((s) => s.conv)).size, chain: 0, station: 0, used: 0, onlyChain: 0, onlyStation: 0, byNode: {}, cut: MAP_TIME_CUT_V, noPred: 0 };
  let ei = 0;
  for (const g of mapTimeGroupsOf(timed2, (s) => s.atMs as number, lag)) {
    while (ei < evs.length && evs[ei].at <= g.cut) add(evs[ei++]);
    for (const s of g.items) {
      const nd = topOf(t2.node.get(s.node));
      const st = nd.n >= MAP_THIN_N ? nd.top : topOf(t2.all.get("*")).top;
      const p1 = oneOf(s.node), n1 = p1.reduce((a, [, v]) => a + v, 0);
      let ch: string | null = null;
      if (n1 >= MAP_THIN_N) {
        const score = new Map<string, number>();
        for (const [y1, v1] of p1) {
          const p2 = oneOf(y1), n2 = p2.reduce((a, [, v]) => a + v, 0);
          if (!n2) continue;
          for (const [z, v2] of p2) score.set(z, (score.get(z) ?? 0) + (v1 / n1) * (v2 / n2));
        }
        let bv = 0;
        for (const z of [...score.keys()].sort()) { const v = score.get(z) ?? 0; if (v > bv) { bv = v; ch = z; } }
      }
      if (ch !== null) out.used++;
      const p = ch ?? st;
      if (p === null) out.noPred = (out.noPred ?? 0) + 1;
      const hc = p !== null && p === s.y, hs = st !== null && st === s.y;
      if (hc) out.chain++;
      if (hs) out.station++;
      if (hc && !hs) out.onlyChain++;
      if (hs && !hc) out.onlyStation++;
      const b = out.byNode[s.node] ?? (out.byNode[s.node] = { n: 0, station: 0, chain: 0 });
      b.n++; if (hs) b.station++; if (hc) b.chain++;
    }
  }
  return out;
}

/** 地図の物差しの数え（純関数）。表が空の日は null＝行を書かない。turns が null の日は記録の要る数を出さない。kindOf は記録の番の形（backdata-check.flowKindOf を渡す）。
 *  lag＝時刻そろえの夜の作り直しの遅れ（#2098 ⑧・既定 MAP_TIME_LAG・null は遅れなし＝試験の道） */
export function mapCheckOf(rows: ReadonlyArray<MapRow>, turns: ReadonlyArray<MapTurn> | null, o: { kindOf?: (t: MapTurn) => string; lag?: MapTimeLag } = {}): MapCheck | null {
  if (!rows.length) return null;
  const lag: MapTimeLag = o.lag === undefined ? MAP_TIME_LAG : o.lag;
  const m: MapCheck = {
    rows: rows.length, inScope: 0, afterApply: 0,
    table: { rows: rows.length, fp: mapTableFpOf(rows) },
    noNode: { n: 0, noNode: 0, noDirection: 0, recordHasStation: null },
    noSub: { n: 0, noSub: 0, byNode: {} },
    mismatch: { n: 0, mismatch: 0, bySub: {}, atNode: { same: 0, other: 0, noNode: 0 } },
    nodesNoSub: { stations: NODE_SET.size, todo: [], ok: [], borrowed: [], branchesNoHome: 0, rowsAt: {} },
    unknown: { rows: 0, node: {}, branch: {}, substate: {}, later: {}, direction: {} },
    thin: { branches: 0, thin: 0, thick: 0, rows: 0, thinRows: 0, thickRows: 0 },
    goalFront: { rows: 0, convs: 0, byNode: {}, record: null },
    next: [], nextTime: [nextHitTimeOf([], 1, lag), nextHitTimeOf([], 2, lag)], nextShape: [null, null], nextShapeLoo: [null, null], nextChain: null, nextChainLoo: null, nextShapeRecord: null,
    canon: { branches: 0, thin: 0, thick: 0, rows: 0, thinRows: 0, thickRows: 0, noScene: 0, toStation: 0, toStationRows: 0, record: null },
    labelScene: { labeled: 0, agree: 0, noTurnScene: 0, none: 0, noneIds: {}, missing: 0, missingIds: {}, mismatch: 0, mismatchSame: 0 },
    reach: { finished: 0, reached: 0, byNode: {}, byBranch: [] },
    far: null, unmatched: null, flow: null,
  };
  // 状態の置き場の無い駅（コードの正本から・表の行の数は下で足す）
  const home = new Set(SUBSTATES.map((s) => s.at as string));
  const also = new Set(Object.values(SUBSTATE_ALSO_AT).flat());
  m.nodesNoSub.todo = [...NODE_SET].filter((n) => !home.has(n) && !has(MAP_NO_SUB_OK, n));
  m.nodesNoSub.ok = [...NODE_SET].filter((n) => !home.has(n) && has(MAP_NO_SUB_OK, n));
  m.nodesNoSub.borrowed = m.nodesNoSub.todo.filter((n) => also.has(n));
  m.nodesNoSub.branchesNoHome = [...BRANCH_SET].filter((b) => !home.has(b)).length;
  const todoSet = new Set(m.nodesNoSub.todo);
  const branchCount = new Map<string, number>();
  const canonCount = new Map<string, number>();
  /** 駅×場面の鍵の枝（場面なしの駅だけの枝は入れない＝駅へ束ねる先が自分） */
  const canonScene = new Set<string>();
  const samples: [Sample[], Sample[]] = [[], []];
  const eps = new Map<string, { nodes: Set<string>; lastMs: number; stage: string | null }>();
  const reachBranch = new Map<string, [number, number]>();
  const gfConvs = new Set<string>();
  const noNodeIdx: number[] = [];
  rows.forEach((r, i) => {
    // 正本に無い名前（全部の行・申込以降も）
    const node0 = strOf(r.route_node), br0 = strOf(r.route_branch), sub0 = strOf(r.route_substate);
    let unknown = false;
    if (node0 && !NODE_SET.has(node0)) { bump(m.unknown.node, node0); unknown = true; }
    if (br0 && !BRANCH_SET.has(br0)) { bump(m.unknown.branch, br0); unknown = true; }
    if (sub0 && !SUB_AT.has(sub0)) { bump(m.unknown.substate, sub0); unknown = true; }
    const later = laterOf(r.direction_detail);
    for (const n of later) if (n && !NODE_SET.has(n)) { bump(m.unknown.later, n); unknown = true; }
    const dir0 = strOf(r.direction);
    if (dir0 && !DIRECTION_SET.has(dir0)) { bump(m.unknown.direction, dir0); unknown = true; }
    if (unknown) m.unknown.rows++;
    if (String(r.direction ?? "") === MAP_AFTER_APPLY_DIRECTION) { m.afterApply++; return; }
    m.inScope++;
    const conv = String(r.conversation_id ?? "");
    if (!node0) {
      m.noNode.noNode++;
      if (!strOf(r.direction)) m.noNode.noDirection++;
      noNodeIdx.push(i);
      const h = sub0 ? SUB_HOME.get(sub0) : undefined;
      if (h && NODE_SET.has(h)) m.mismatch.atNode.noNode++;
      return;
    }
    if (!NODE_SET.has(node0)) return; // 正本に無い駅（上で数えた）は地図の数に入れない
    const node = node0;
    m.noSub.n++;
    const bn = m.noSub.byNode[node] ?? (m.noSub.byNode[node] = { rows: 0, noSub: 0 });
    bn.rows++;
    if (todoSet.has(node)) bump(m.nodesNoSub.rowsAt, node);
    let misplaced = false;
    if (!sub0) { m.noSub.noSub++; bn.noSub++; }
    else if (SUB_AT.has(sub0)) {
      m.mismatch.n++;
      const at = SUB_AT.get(sub0)!;
      if (!at.includes(node) && !(br0 && at.includes(br0))) { m.mismatch.mismatch++; bump(m.mismatch.bySub, sub0); misplaced = true; }
      const h = SUB_HOME.get(sub0)!;
      if (NODE_SET.has(h)) { if (h === node) m.mismatch.atNode.same++; else m.mismatch.atNode.other++; }
    }
    const fine = sub0 ? `${node}:${sub0}` : null;
    const scene = shapeSceneKeyOf(node, strOf(r.scene));
    const bk = fine ?? node;
    branchCount.set(bk, (branchCount.get(bk) ?? 0) + 1);
    // #1966 ③: 枝の正本（駅×場面・場面なしは駅だけの枝）と、札を辞書で場面に束ねた時の札の話題と番の場面
    const ck = scene ?? node;
    canonCount.set(ck, (canonCount.get(ck) ?? 0) + 1);
    if (!scene) m.canon.noScene++; else canonScene.add(ck);
    if (sub0) {
      const ls = m.labelScene, sd = substateSceneOf(sub0), turnScene = shapeSceneOf(r.scene);
      const same = !!sd.scene && sd.scene === turnScene;
      ls.labeled++;
      if (!turnScene) ls.noTurnScene++;
      if (!sd.inDict) { ls.missing++; bump(ls.missingIds, sub0); }
      else if (!sd.scene) { ls.none++; bump(ls.noneIds, sub0); }
      else if (same) ls.agree++;
      if (misplaced) { ls.mismatch++; if (same) ls.mismatchSame++; }
    }
    if (MAP_GOAL_FRONT.includes(node)) { m.goalFront.rows++; bump(m.goalFront.byNode, node); gfConvs.add(conv); }
    // #2098 ⑧: 番の時刻と、答え（後の駅）の分かった時刻（番の時刻＋その後の駅の d 日＋丸めの分）を見本に付ける（時刻そろえの表の入り方）
    const atMs = msOf(r.turn_at) ?? Number.NaN, ds = laterDOf(r.direction_detail);
    for (const step of [0, 1] as const) { const y = later[step]; if (y) samples[step].push({ conv, node, fine, scene, y, atMs, yAt: mapTimeLaterAtOf(atMs, ds[step]) }); }
    // 申込に届いた割合（行ごと・回ごと）
    const stage = strOf(r.outcome_stage);
    const ek = `${conv}|${typeof r.episode_no === "number" ? r.episode_no : "-"}`;
    const ms = msOf(r.turn_at) ?? -Infinity;
    const e = eps.get(ek) ?? { nodes: new Set<string>(), lastMs: -Infinity, stage: null };
    e.nodes.add(node);
    if (ms >= e.lastMs) { e.lastMs = ms; e.stage = stage; }
    eps.set(ek, e);
    if (stage && MAP_FINISHED.includes(stage)) {
      const ok = MAP_REACHED.includes(stage);
      m.reach.finished++; if (ok) m.reach.reached++;
      const rn = m.reach.byNode[node] ?? (m.reach.byNode[node] = { rows: 0, reached: 0, eps: 0, epsReached: 0 });
      rn.rows++; if (ok) rn.reached++;
      const rb = reachBranch.get(bk) ?? [0, 0];
      rb[0]++; if (ok) rb[1]++;
      reachBranch.set(bk, rb);
    }
  });
  m.noNode.n = m.inScope;
  for (const e of eps.values()) {
    if (!e.stage || !MAP_FINISHED.includes(e.stage)) continue;
    const ok = MAP_REACHED.includes(e.stage);
    for (const n of e.nodes) { const rn = m.reach.byNode[n] ?? (m.reach.byNode[n] = { rows: 0, reached: 0, eps: 0, epsReached: 0 }); rn.eps++; if (ok) rn.epsReached++; }
  }
  m.reach.byBranch = [...reachBranch.entries()].filter(([, [n]]) => n >= MAP_THIN_N).sort((a, b) => b[1][0] - a[1][0] || (a[0] < b[0] ? -1 : 1)).slice(0, BY_TOP).map(([k, [n, ok]]): [string, number, number] => [k, n, ok]);
  m.goalFront.convs = gfConvs.size;
  m.thin.branches = branchCount.size;
  for (const n of branchCount.values()) {
    m.thin.rows += n;
    if (n < MAP_THIN_N) { m.thin.thin++; m.thin.thinRows += n; }
    if (n >= MAP_THICK_N) { m.thin.thick++; m.thin.thickRows += n; }
  }
  m.canon.branches = canonCount.size;
  for (const n of canonCount.values()) {
    m.canon.rows += n;
    if (n < MAP_THIN_N) { m.canon.thin++; m.canon.thinRows += n; }
    if (n >= MAP_THICK_N) { m.canon.thick++; m.canon.thickRows += n; }
  }
  for (const [k, n] of canonCount) if (n < MAP_THIN_N && canonScene.has(k)) { m.canon.toStation++; m.canon.toStationRows += n; }
  // #2098 ⑧（2027-01-01 作業員W2）: 正は時刻そろえ（nextTime・nextShape・nextChain）・その会話を除く古い数え（next・nextShapeLoo・nextChainLoo）は参考に並べる（同じ見本）
  m.next = [nextHitOf(samples[0], 1), nextHitOf(samples[1], 2)];
  m.nextTime = [nextHitTimeOf(samples[0], 1, lag), nextHitTimeOf(samples[1], 2, lag)];
  // #2065（2026-12-31 統括役）: 2手先を連鎖で読む当たりも同じ番で数える（並べて見張る・value と赤は替えない）
  m.nextChain = chainHitTimeOf(samples[0], samples[1], lag);
  m.nextChainLoo = chainHitOf(samples[0], samples[1]);
  // #1966 ④（2026-12-28 作業員W2・統括役 12/28 5時台「下がる駅（物件ピックアップ −1.4・内覧調整 −3.4）は外さない。代わりに毎朝の数に駅ごとの差
  //   （1つの段−駅だけ）を並べて見張る。strict も朝の数に並べる（#1964 の材料）」）: ⓪-2 の決めの1つの段（駅×場面・場面は表の scene 列・other は場面なし）を、
  //   ⓪-2 と同じ数え方（shapeCompareOf を 駅だけ と 駅×場面 の2つで・seed 5つ）で毎朝数える。2手先は読むのが駅だけでも、同じ段を並べて見張る
  const shapeOf = (s: Sample): ShapeSample => ({ conv: s.conv, node: s.node, y: s.y, keys: { [SHAPE_SCENE]: s.scene ?? null } });
  // #2098 ⑧: 1つの段も時刻そろえ（nextTime と同じ表・同じ番）が正・⓪-2 と同じ数え方（その会話を除く・組に分ける）は参考
  m.nextShape = [shapeDailyTimeOf(m.nextTime[0], SHAPE_SCENE), shapeDailyTimeOf(m.nextTime[1], SHAPE_SCENE)];
  m.nextShapeLoo = [shapeDailyOf(samples[0].map(shapeOf), SHAPE_SCENE), shapeDailyOf(samples[1].map(shapeOf), SHAPE_SCENE)];

  // 記録の番との結び（正本 tableTurnLinksOf・#1996: 送信の時刻 ±2分の番・送信の時刻が無い行だけお客様の通から7日の内・毎朝の点検の埋まりと流れ・埋める台本と同じ1つの関数）
  if (turns) {
    const sm = tableTurnLinksOf(rows, turns);
    const lite = sm.lite;
    const byTurn = sm.byTurn;
    const turnByKey = new Map<string, MapTurn>();
    for (const t of turns) {
      const ms = Date.parse(t.at);
      if (!Number.isFinite(ms)) continue;
      turnByKey.set(turnKeyMs(t.conv, ms), t);
    }
    const turnOfRow = new Map<number, MapTurn>();
    for (const [k, ri] of byTurn) { const t = turnByKey.get(k); if (t) turnOfRow.set(ri, t); }
    // 送信から2分より離れた番への結び（見張り: 正本の結びでは送信の時刻がある行は2分の内だけ＝作りの上で 0。送信の時刻が無い行はお客様の通で結ぶ＝no_send_at に数える）
    const far = { linked: turnOfRow.size, far: 0, noSendAt: 0, maxGapMin: 0 };
    for (const [ri, t] of turnOfRow) {
      const send = lite[ri].sendMs;
      if (!Number.isFinite(send)) { far.noSendAt++; continue; }
      const gap = Math.abs(Date.parse(t.at) - send);
      if (gap > TURN_SEND_MAX_MS) far.far++;
      far.maxGapMin = Math.max(far.maxGapMin, r1(gap / 60_000));
    }
    m.far = far;
    // 記録の番に当たらない行（正本の訳）と、結べた行のうち送信の時刻で結んだ遅い返事・お客様の通で結んだ行
    const u = sm.unmatched;
    m.unmatched = { rows: rows.length, unmatched: u.noConv + u.noSendAt + u.noTurnNear + u.collision, noConv: u.noConv, noSendAt: u.noSendAt, noTurnNear: u.noTurnNear, collision: u.collision, late: sm.lateRows.length, fallback: sm.linked.fallback };
    // 駅の無い対象の番のうち、結んだ記録の番に駅がある（写しを今の記録から作り直せば駅が入る）
    m.noNode.recordHasStation = noNodeIdx.filter((ri) => !!strOf(turnOfRow.get(ri)?.station)).length;
    // ゴールの手前の竹内さんの番（記録・申込の前＝伏せの線の中と流れの線の番 #1966 ⓪-4）のうち表にある番
    const firstMs = Math.min(...lite.map((x) => x.atMs).filter(Number.isFinite));
    const rec = { total: 0, inScope: 0, between: 0, byNode: {} as Record<string, number>, inTable: 0, missing: 0, byKind: {} as Record<string, number>, privacy: 0, ruleOut: 0, label: 0, buildMiss: 0, beforeTable: 0 };
    let flow: MapCheck["flow"] = null;
    for (const t of turns) {
      if (t.flowMark === FLOW_LINE_BETWEEN || t.flowMark === FLOW_LINE_AFTER) {
        const f = flow ?? (flow = { between: 0, atGoalFront: 0, elsewhere: {}, after: 0 });
        if (t.flowMark === FLOW_LINE_AFTER) f.after++;
        else { f.between++; if (t.station && MAP_GOAL_FRONT.includes(t.station)) f.atGoalFront++; else bump(f.elsewhere, t.station || "(駅なし)"); }
      }
      const side = goalFrontSideOf(t);
      if (!side) continue;
      const ms = Date.parse(t.at);
      if (!Number.isFinite(ms)) continue;
      rec.total++;
      if (side === "between") rec.between++; else rec.inScope++;
      bump(rec.byNode, String(t.station));
      if (byTurn.has(turnKeyMs(t.conv, ms))) { rec.inTable++; continue; }
      rec.missing++;
      const kind = side === "between" ? MAP_PRIVACY_KIND : o.kindOf ? o.kindOf(t) : "unknown";
      bump(rec.byKind, kind);
      if (ms < firstMs) rec.beforeTable++;
      if (kind === MAP_PRIVACY_KIND) rec.privacy++;
      else if (MAP_RULE_OUT_KINDS.includes(kind)) rec.ruleOut++;
      else if (MAP_LABEL_KINDS.includes(kind)) rec.label++;
      else if (ms >= firstMs) rec.buildMiss++;
    }
    m.goalFront.record = rec;
    m.flow = flow;
    // #1966 ③: 竹内さんの全部の記録の番で枝の正本（駅×場面）を数え直す（細い枝を記録の番で埋める）と、記録の番の1つの段（nextShape と同じ数え方）。
    //   場面の欄の無い古い形の記録（どの番も scene が undefined）は数えない（null）。記録の対象＝scope in・駅が正本の番（申込以降・従業員の後の番は入らない）
    if (turns.some((t) => t.scene !== undefined)) {
      const recIn = turns.filter((t) => t.scope === "in" && !!t.station && NODE_SET.has(t.station));
      const rc = new Map<string, number>();
      const cr = { turns: recIn.length, branches: 0, thin: 0, thinRows: 0, thick: 0, noScene: 0, filled: 0, filledRows: 0, toStationFilled: 0, toStationFilledRows: 0, thinList: [] as Array<[string, number]> };
      for (const t of recIn) { const k = shapeSceneKeyOf(t.station, t.scene); if (!k) cr.noScene++; const kk = k ?? String(t.station); rc.set(kk, (rc.get(kk) ?? 0) + 1); }
      cr.branches = rc.size;
      for (const n of rc.values()) { if (n < MAP_THIN_N) { cr.thin++; cr.thinRows += n; } if (n >= MAP_THICK_N) cr.thick++; }
      for (const [k, n] of canonCount) if (n < MAP_THIN_N && (rc.get(k) ?? 0) >= MAP_THIN_N) { cr.filled++; cr.filledRows += n; if (canonScene.has(k)) { cr.toStationFilled++; cr.toStationFilledRows += n; } }
      cr.thinList = [...rc].filter(([, n]) => n < MAP_THIN_N).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1)).slice(0, MAP_CANON_THIN_LIST_MAX);
      m.canon.record = cr;
      // 組分けは会話 id を全部使う: 記録の会話（頭8字）を表の会話 id に引き直す（表に無い会話・頭8字が同じ別の会話が表にある時は頭8字のまま）
      const fullOf = new Map<string, string | null>();
      for (const r of rows) { const id = String(r.conversation_id ?? ""); if (id.length <= 8) continue; const h = id.slice(0, 8), was = fullOf.get(h); if (was === undefined) fullOf.set(h, id); else if (was !== id) fullOf.set(h, null); }
      const convOf = (c: string) => fullOf.get(c) ?? c;
      const convs = { full: 0, head8: 0 };
      for (const c of new Set(recIn.map((t) => t.conv))) { if (convOf(c).length > 8) convs.full++; else convs.head8++; }
      // 後の駅: 同じ会話の全部の番（対象の外の番も・申込以降の番で申込に入る）から laterStationsOf（分かれ道の番は駅に数えない）
      const byConv = new Map<string, MapTurn[]>();
      for (const t of turns) { const xs = byConv.get(t.conv); if (xs) xs.push(t); else byConv.set(t.conv, [t]); }
      const rs: [ShapeSample[], ShapeSample[]] = [[], []];
      // #2098 ⑧: 時刻そろえの見本（記録の番の時刻・後の駅の d で答えの分かった時刻＝表の行と同じ式 mapTimeLaterAtOf・同じ切り）
      const rt: [Sample[], Sample[]] = [[], []];
      for (const t of recIn) {
        const after = laterStationsOf(t, byConv.get(t.conv) ?? [], { max: 2 });
        const sk = shapeSceneKeyOf(t.station, t.scene);
        const keys = { [SHAPE_SCENE]: sk };
        const atMs = msOf(t.at) ?? Number.NaN;
        for (const step of [0, 1] as const) {
          const a = after[step], y = a?.n;
          if (!y) continue;
          rs[step].push({ conv: convOf(t.conv), node: String(t.station), y, keys });
          rt[step].push({ conv: convOf(t.conv), node: String(t.station), fine: null, scene: sk, y, atMs, yAt: mapTimeLaterAtOf(atMs, a.d) });
        }
      }
      m.nextShapeRecord = {
        steps: [shapeDailyTimeOf(nextHitTimeOf(rt[0], 1, lag), SHAPE_SCENE), shapeDailyTimeOf(nextHitTimeOf(rt[1], 2, lag), SHAPE_SCENE)],
        stepsLoo: [shapeDailyOf(rs[0], SHAPE_SCENE), shapeDailyOf(rs[1], SHAPE_SCENE)], convs,
      };
    }
  }
  return m;
}

/** 1つの段の朝の数（#1966 ④）を行の detail の形に（数と駅の id だけ・本文なし）。read＝その手先で読む段（⓪-2 の決め） */
function shapeDetailOf(d: ShapeDaily | null, step: 1 | 2): Record<string, unknown> | null {
  if (!d) return null;
  return {
    level: d.level, read: SHAPE_READ_LEVEL[step], seeds: d.seeds, folds: d.folds, picked: d.picked, n: d.n, convs: d.convs, station: d.station, one: d.one, strict: d.strict, gain: d.gain, inflation: d.inflation, use_line: d.useLine, by_node: d.byNode, down: d.down,
    // #2098 ⑧: 時刻そろえの印（shapeDailyTimeOf の物だけ・古い数えの shape には付かない）
    ...(d.cut ? { cut: d.cut, lag: d.lag ?? null, no_pred: d.noPred ?? 0 } : {}),
  };
}
/** 記録の番の1つの段（#1966 ③）を行の detail の形に（shape と同じ欄＋会話の引き直しの数）。loo＝その会話を除く古い数え（#2098 ⑧・参考） */
function shapeRecordDetailOf(m: MapCheck, step: 1 | 2, loo = false): Record<string, unknown> | null {
  const r = m.nextShapeRecord, d = shapeDetailOf((loo ? r?.stepsLoo : r?.steps)?.[step - 1] ?? null, step);
  return r && d ? { ...d, conv_ids: { full: r.convs.full, head8: r.convs.head8 } } : null;
}
/** 次の駅の行の detail.loo（#2098 ⑧・参考＝その会話を除く古い数え・map-check@2 の value の数え方を同じ欄名で）。one_out＝その番だけ除く（@2 の loo） */
function nextLooDetailOf(m: MapCheck, h: NextHit): Record<string, unknown> {
  const read = SHAPE_READ_LEVEL[h.step], naive = pct(h.naive, h.n), subV = pct(h.fine, h.n);
  const sh = m.nextShapeLoo[h.step - 1];
  const at = shapeReadHitOf(sh, read);
  const value = at ?? subV, level = at !== null ? read : MAP_SUB_LEVEL;
  return {
    cut: "loo", n: h.n, convs: h.convs, value, value_level: level, naive, naive_in_sample: pct(h.naiveIn, h.n), overall: pct(h.overall, h.n),
    margin: r1(value - naive), beats_naive: value > naive,
    sub: { level: MAP_SUB_LEVEL, value: subV, margin: r1(subV - naive), beats_naive: h.fine > h.naive },
    one_out: { fine: pct(h.loo.fine, h.n), naive: pct(h.loo.naive, h.n) }, paired: { n: h.paired.n, naive: pct(h.paired.naive, h.paired.n), fine: pct(h.paired.fine, h.paired.n) },
    used: h.used, shape: shapeDetailOf(sh, h.step), shape_record: shapeRecordDetailOf(m, h.step, true),
    ...(h.step === 2 ? { chain: chainDetailOf(m.nextChainLoo, value) } : {}),
    note: "参考の古い数え（#2098 ⑧・その会話を除く＝後の時刻の番と後から分かった次の駅も表に入る＝甘い・map-check@2 までの value の数え方）。naive＝駅だけ（戻しなし）・naive_in_sample＝自分も入れた素朴な基準・one_out＝その番だけ除く・shape＝⓪-2 と同じ数え方（組に分ける）",
  };
}
export type MapMetricOut = { metric: string; value: number; n: number; detail: Record<string, unknown> };
/** 朝の点検の ③ の行（#1966 ③・audit-backdata-daily が書く前に出す＝dry でも出る・数と駅・場面の id だけ・本文と会話の id なし） */
export function mapCanonLinesOf(m: MapCheck): string[] {
  const c = m.canon, r = c.record, l = m.labelScene, sr = m.nextShapeRecord;
  const out = [
    `地図の枝の正本（#1966 ③・${SHAPE_SCENE}・表 ${c.rows}番）: 枝 ${c.branches}・細い枝 ${c.thin}（その番 ${pct(c.thinRows, c.rows)}%）・場面なし ${c.noScene}番` +
      (r ? `／記録 ${r.turns}番で数え直すと 枝 ${r.branches}・細い枝 ${r.thin}（その番 ${pct(r.thinRows, r.turns)}%）・表の細い枝 ${c.thin} のうち記録で${MAP_THIN_N}番以上 ${r.filled}（表の ${r.filledRows}番）` : "／記録に場面の欄が無い日（数え直さない）") +
      `／駅へ束ねた ${c.toStation}（その番 ${c.toStationRows}・${MAP_THIN_N}番未満の${SHAPE_SCENE}の枝は駅で読む）・記録で埋まる ${r ? `${r.toStationFilled}（表の ${r.toStationFilledRows}番）` : "-"}` +
      `（thin の value と赤はこの段＝細い枝にいる番 ${MAP_RED_LINE.thinRowsPct}% を越えたら赤・#1966 ③ 12/29 の決め）`,
    `札を場面に束ねる（#1966 ③・名前の辞書）: 札のある番 ${l.labeled}・札の話題＝番の場面 ${l.agree}（${pct(l.agree, l.labeled)}%）・番に場面なし ${l.noTurnScene}・場面に当たらない札 ${l.none}・辞書に無い札 ${l.missing}（どちらも束ねない）／置けない札 ${l.mismatch} のうち札の話題＝番の場面 ${l.mismatchSame}（${pct(l.mismatchSame, l.mismatch)}%＝別の駅の同じ話題）`,
  ];
  if (sr) for (const step of [1, 2] as const) { const d = sr.steps[step - 1]; if (d) out.push(`${shapeDailyLineOf(d, step, { src: "記録" })}（会話は表の id ${sr.convs.full}・頭8字のまま ${sr.convs.head8}）`); }
  return out;
}
/** quality_daily の行の中身（backdata-check.backdataQualityRows が日・出どころを付けて書く）。記録の要る行は記録のある日だけ */
export function mapMetricRows(m: MapCheck): MapMetricOut[] {
  const L = MAP_RED_LINE, v = MAP_CHECK_VERSION;
  const out: MapMetricOut[] = [];
  // #2116（2026-12-30 作業員W2）: どの行にも数えた表（行の数と地図の列の指紋）を写す＝次の朝が「表が前の朝と同じ」を指紋で比べる（印は scripts/lib/map-same.ts が書く前に足す）
  const row = (metric: string, value: number, n: number, detail: Record<string, unknown>) => out.push({ metric, value, n, detail: { ...detail, version: v, table: { rows: m.table.rows, fp: m.table.fp } } });
  row(MAP_METRIC.noNode, pct(m.noNode.noNode, m.noNode.n), m.noNode.n, { unit: "%", no_node: m.noNode.noNode, no_direction: m.noNode.noDirection, record_has_station: m.noNode.recordHasStation, after_apply_rows: m.afterApply, line: L.noNodePct, note: "対象（向きが申込以降でない）の番のうち駅の無い番。no_direction＝埋めた時に写しの番に結べなかった行・record_has_station＝今の記録の番には駅がある（写しを作り直せば入る）" });
  const byNode = Object.fromEntries(Object.entries(m.noSub.byNode).sort((a, b) => b[1].rows - a[1].rows).map(([k, x]) => [k, { rows: x.rows, no_sub: x.noSub, pct: pct(x.noSub, x.rows) }]));
  row(MAP_METRIC.noSub, pct(m.noSub.noSub, m.noSub.n), m.noSub.n, { unit: "%", no_sub: m.noSub.noSub, by_node: byNode, line: L.noSubPct, note: "駅のある対象の番のうち細かい状態の無い番（駅ごと）" });
  row(MAP_METRIC.subMismatch, pct(m.mismatch.mismatch, m.mismatch.n), m.mismatch.n, { unit: "%", mismatch: m.mismatch.mismatch, by_sub: topCounts(m.mismatch.bySub), at_node: m.mismatch.atNode, line: L.mismatchPct,
    label_scene: { labeled: m.labelScene.labeled, agree: m.labelScene.agree, agree_pct: pct(m.labelScene.agree, m.labelScene.labeled), no_turn_scene: m.labelScene.noTurnScene, none: m.labelScene.none, none_ids: topCounts(m.labelScene.noneIds), missing: m.labelScene.missing, missing_ids: topCounts(m.labelScene.missingIds), mismatch: m.labelScene.mismatch, mismatch_same: m.labelScene.mismatchSame, mismatch_same_pct: pct(m.labelScene.mismatchSame, m.labelScene.mismatch) },
    note: "細かい状態のある番のうち、その駅にも分かれ道にも置けない（置き場・足した駅に無い）状態。at_node＝置き場が駅の状態の番の駅が置き場と同じ・違う・駅なし（形は ⓪-2 で決める）。label_scene＝札を名前の辞書で場面に束ねた時の札の話題と番の場面（#1966 ③・none＝場面に当たらない札・missing＝辞書に無い札＝どちらも束ねない・mismatch_same＝置けない札のうち番の場面が札の話題と同じ＝別の駅の同じ話題）" });
  row(MAP_METRIC.nodesNoSub, m.nodesNoSub.todo.length, m.nodesNoSub.stations, { unit: "駅", todo: m.nodesNoSub.todo, todo_rows: m.nodesNoSub.rowsAt, ok: m.nodesNoSub.ok, borrowed: m.nodesNoSub.borrowed, branches_no_home: m.nodesNoSub.branchesNoHome, note: "細かい状態の置き場（at）が無く「無しでよい訳」（申込中・成約）も無い駅（1以上で赤）。borrowed＝足した駅だけで状態が出る駅・分かれ道の番は駅の状態を使う" });
  row(MAP_METRIC.unknownNames, m.unknown.rows, m.rows, { unit: "行", node: topCounts(m.unknown.node, 5), branch: topCounts(m.unknown.branch, 5), substate: topCounts(m.unknown.substate, 5), later: topCounts(m.unknown.later, 5), direction: topCounts(m.unknown.direction, 5), note: "駅・分かれ道・細かい状態・後の駅・向きの名が正本（apply-route-map・apply-route-substate・turn-backdata の DIRECTIONS）に無い行（1以上で赤）" });
  // #1966 ③（12/29 の決め）: value・n・赤の欄（rows・thin_rows・thin_rows_pct）は枝の正本（駅×場面）。前の段（駅×札）の数は sub に残す
  const cn = m.canon, cnr = cn.record;
  row(MAP_METRIC.thin, pct(cn.thin, cn.branches), cn.branches, { unit: "%", value_level: SHAPE_SCENE, thin: cn.thin, thick: cn.thick, rows: cn.rows, thin_rows: cn.thinRows, thin_rows_pct: pct(cn.thinRows, cn.rows), thick_rows: cn.thickRows, thin_n: MAP_THIN_N, thick_n: MAP_THICK_N, line: L.thinRowsPct,
    to_station: { branches: cn.toStation, rows: cn.toStationRows },
    record_fill: cnr ? { branches: cnr.toStationFilled, rows: cnr.toStationFilledRows } : null,
    sub: { level: MAP_SUB_LEVEL, branches: m.thin.branches, thin: m.thin.thin, thick: m.thin.thick, rows: m.thin.rows, thin_rows: m.thin.thinRows, thin_rows_pct: pct(m.thin.thinRows, m.thin.rows), thick_rows: m.thin.thickRows },
    canon: { level: SHAPE_SCENE, branches: m.canon.branches, thin: m.canon.thin, thick: m.canon.thick, rows: m.canon.rows, thin_rows: m.canon.thinRows, thin_rows_pct: pct(m.canon.thinRows, m.canon.rows), thick_rows: m.canon.thickRows, no_scene: m.canon.noScene,
      record: m.canon.record && { turns: m.canon.record.turns, branches: m.canon.record.branches, thin: m.canon.record.thin, thin_rows: m.canon.record.thinRows, thin_rows_pct: pct(m.canon.record.thinRows, m.canon.record.turns), thick: m.canon.record.thick, no_scene: m.canon.record.noScene, filled: m.canon.record.filled, filled_rows: m.canon.record.filledRows, thin_list: Object.fromEntries(m.canon.record.thinList) } },
    note: "枝の正本（#1966 ③・駅×場面・場面なしは駅だけの枝）のうち細い枝（5番未満）の割合（value・12/29 の決めで駅×札から替えた）。赤は細い枝にいる番の割合（thin_rows_pct・分け過ぎ）。to_station＝駅へ束ねた枝（5番未満の駅×場面の枝＝読む時は駅へ戻す）・record_fill＝そのうち竹内さんの全部の記録で5番以上の枝（記録で埋まる・記録の無い日は null）。sub＝前の段（駅×札＝表の札・map-check@1 の value の段）。canon＝同じ段の枝と、全部の記録の番で数え直した数（filled＝表の細い枝のうち記録では5番以上・thin_list＝記録でも細い枝）" });
  row(MAP_METRIC.goalFront, m.goalFront.rows, m.goalFront.record?.total ?? 0, { unit: "番", by_node: m.goalFront.byNode, convs: m.goalFront.convs, record: m.goalFront.record && { total: m.goalFront.record.total, in_scope: m.goalFront.record.inScope, between: m.goalFront.record.between, by_node: m.goalFront.record.byNode, in_table: m.goalFront.record.inTable, missing: m.goalFront.record.missing, by_kind: m.goalFront.record.byKind, privacy: m.goalFront.record.privacy, rule_out: m.goalFront.record.ruleOut, label: m.goalFront.record.label, build_miss: m.goalFront.record.buildMiss, before_table: m.goalFront.record.beforeTable }, flow: m.flow && { between: m.flow.between, at_goal_front: m.flow.atGoalFront, elsewhere: m.flow.elsewhere, after: m.flow.after }, note: "ゴールの手前（内覧後・申込準備）の対象の番。record＝竹内さんの全部の記録の同じ駅の番（伏せの線の中＋流れの線で申込の前と分かった番・#1966 ⓪-4）のうち表にある・無い（無い番の形ごと・作れるのに表に無い番 build_miss が1以上で赤・伏せの線の番と決まりで外す番は数だけ）。flow＝流れの線の番（申込の後＝申込中・成約は埋めない）" });
  // #1966 ⑤（12/29 の決め）: value はその手先の読む段（SHAPE_READ_LEVEL・1手先 駅×場面＝分けて測る・2手先 駅だけ）の当たり。読む段を数えていない日は前の段（駅×札）の数を置き、
  //   value_level で分かる（map-red が「読む段と赤の段の食い違い」を赤にする）。前の段の数は sub に残す（消さない）
  // #2098 ⑧（2027-01-01 作業員W2・版 @3）: value・naive・margin・sub・shape・shape_record・chain は時刻そろえ（nextTime・正）。その会話を除く古い数えは loo（参考・同じ欄名）
  for (const step of [1, 2] as const) {
    const h = m.nextTime[step - 1], old = m.next[step - 1];
    if (!h.n) continue;
    const read = SHAPE_READ_LEVEL[step];
    const { value, level } = nextValueOf(h, read);
    const naive = pct(h.hit[SHAPE_STATION] ?? 0, h.n), subV = pct(h.hit[MAP_SUB_LEVEL] ?? 0, h.n);
    row(step === 1 ? MAP_METRIC.next1 : MAP_METRIC.next2, value, h.n, {
      unit: "%", convs: h.convs, cut: h.cut, lag: h.lag, value_level: level, read, naive_level: SHAPE_STATION,
      naive, overall: pct(h.hit[MAP_ALL_LEVEL] ?? 0, h.n),
      margin: r1(value - naive), beats_naive: value > naive,
      no_pred: h.used[level]?.none ?? 0, untimed: h.untimed, no_known: h.noKnown,
      sub: { level: MAP_SUB_LEVEL, value: subV, margin: r1(subV - naive), beats_naive: (h.hit[MAP_SUB_LEVEL] ?? 0) > (h.hit[SHAPE_STATION] ?? 0) },
      used: h.used[level] ?? null, backoff_n: MAP_THIN_N, shape: shapeDetailOf(m.nextShape[step - 1] ?? null, step), shape_record: shapeRecordDetailOf(m, step),
      ...(step === 2 ? { chain: chainDetailOf(m.nextChain, value) } : {}),
      loo: old && old.n ? nextLooDetailOf(m, old) : null,
      note: `${step}手先の次の駅の当たりを時刻そろえ（cut＝${h.cut}・#2098 ⑧ KB b1092e9e: 数える番の時に本番が読めた表だけ＝番より前の一番新しい夜の作り直しの日の表の埋めより前の番で、次の駅もそこまでに分かった物だけ・同じ会話の前の番も入る・lag＝${h.lag}）で、読む段（read＝${read}・#1966 ⑤ 12/29 の決め）で数えた value（value_level＝value の段・${MAP_THIN_N}番未満の枝は駅→全体へ戻す・表が空の番は当てられない＝外れ＝no_pred）。naive＝駅だけ（素朴な基準・同じ表・同じ戻し方）。赤は読む段が${SHAPE_STATION}でなく value が素朴な基準を下回る時と、value_level が read と食い違う時だけ（分母 ${L.nextMinN} 以上）。sub＝前の段（${MAP_SUB_LEVEL}＝表の札）を同じ表で。shape＝1つの段（${SHAPE_SCENE}・場面は表の scene 列）を同じ表・同じ番で数えた駅ごとの差と使う線（時刻そろえは段を選ばない＝膨らみ 0）・shape_record＝同じ数え方を竹内さんの全部の記録の番で（#1966 ③・後の駅は laterStationsOf の n と d・会話は表の id に引き直す＝conv_ids）。untimed＝番の時刻が読めない番（数えない）・no_known＝次の駅の d が無く表に入れない番。loo＝その会話を除く古い数え（map-check@2 までの value・後から分かった答えも混ざって甘い・参考）（この手先で読む段は ${read}）`,
    });
  }
  const rbn = Object.fromEntries(Object.entries(m.reach.byNode).sort((a, b) => b[1].rows - a[1].rows).map(([k, x]) => [k, { rows: x.rows, reached: x.reached, pct: pct(x.reached, x.rows), eps: x.eps, eps_reached: x.epsReached, eps_pct: pct(x.epsReached, x.eps) }]));
  row(MAP_METRIC.reach, pct(m.reach.reached, m.reach.finished), m.reach.finished, { unit: "%", reached: m.reach.reached, by_node: rbn, by_branch: m.reach.byBranch.map(([k, n, ok]) => ({ branch: k, rows: n, reached: ok, pct: pct(ok, n) })), finished: MAP_FINISHED, reached_stages: MAP_REACHED, note: `結末の終わった対象の番のうち申込（申込・成約）に届いた割合（駅ごと・枝ごと＝${MAP_THIN_N}番以上の枝だけ・eps＝回ごと）。赤なし（見る数・当てはまりは #1964 の物差し）` });
  if (m.far) row(MAP_METRIC.farMatch, m.far.far, m.far.linked, { unit: "行", no_send_at: m.far.noSendAt, max_gap_min: m.far.maxGapMin, send_max_min: TURN_SEND_MAX_MS / 60_000, note: "記録の番に結んだ行のうち、結んだ番が行の送信（outcome.at）から2分より離れた行（別の番の駅と結末を読む恐れ・1以上で赤）。#1996 から結びの正本は送信の時刻 ±2分＝作りの上で 0（結びが崩れた時の見張り）・no_send_at＝送信の時刻が無くお客様の通で結んだ行" });
  if (m.unmatched) row(MAP_METRIC.unmatched, m.unmatched.unmatched, m.unmatched.rows, { unit: "行", no_conv: m.unmatched.noConv, no_send_at: m.unmatched.noSendAt, no_turn_near: m.unmatched.noTurnNear, collision: m.unmatched.collision, late: m.unmatched.late, fallback: m.unmatched.fallback, send_max_min: TURN_SEND_MAX_MS / 60_000, note: "表の行のうち記録の番に当たらない行（結びの正本 tableTurnLinksOf・#1996: 送信の時刻 ±2分の番・送信の時刻が無い行だけお客様の通から7日の内）。no_conv＝会話が記録に無い・no_send_at＝送信の時刻が無くお客様の通からの番も無い・no_turn_near＝送信 ±2分に番が無い（記録にその行の番が無い）・collision＝その番を送信により近い別の行に取られた。late＝送信の時刻で結んだ遅い返事（番がお客様の通から7日より後・#1966 の 18行の型）・fallback＝送信の時刻が無くお客様の通で結んだ行（late と fallback は結べた行の内訳）。前の日より増えたら赤" });
  return out;
}
