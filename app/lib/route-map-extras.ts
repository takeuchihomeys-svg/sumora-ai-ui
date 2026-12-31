// app/lib/route-map-extras.ts — 申込までの地図の文に、作戦の表の候補・駅の中の腕・大きな地図の木の1行を足す包み（既定 off 3つ・作業員W1・2026-12-27）
//
// #1759 柱4（地図のブレイン）・統括役 12/27 2時台の頼み「呼ばれない3つ（大きな地図の木・作戦の表と腕・条件の地図の1行）を包みにつなぐ作業を、
//   既定 off・印付き・brain-core は今の呼び出しのままで」（memory/map_brain_reach_table.md の 5）:
//   呼ぶのは apply-route-map.applyRouteBrainTextIfEnabled の最後（brain-core 4819 の呼び出しはそのまま）。足した行は位置の loc.extra に載り、
//   buildApplyRouteBrainText が ※の行の前に出す（後の段 route-brought-check・route-estimate-next・route-move-in-later-split が文を作り直しても残る）。
//   印は位置の根拠（evidence）に「作戦の候補:」「腕:」「地図の木:」を付け、interest-leaf.routeEvidenceMarks が material_marks に写す
//   （brain-core 4935 の今の呼び出し・route_strategy＝候補の数・route_arm＝1・scene_tree＝読んだ節の深さ）。
//   地図の正本（apply-route-map.ts）は作戦の表を直に import しない（腕の関数は呼ぶ側から受け取る・作戦の表を読むのはこの包みだけ）。
//
// 3つのスイッチ（どれも stagedOnGlobal・既定 off＝地図の文は1バイトも変わらない）:
//   STRATEGY_TABLE_LINE … 作戦の表（strategy-table.ts）の今の位置の葉（leavesAt は 9〜17）を、竹内さんのこの駅の一手の数（全部の記録）の多い順に
//     進める葉・待つ葉を2つずつまで（この番の一手が同じ葉は1つ）＝2〜4。KB 99ffcdbf（P1・12/24）「作戦の表は候補を絞る物（とらわれない）・判断の前の材料」。
//     待つ葉を必ず並べる（f94d233b・11/12 の凍結の訳＝進める一手だけ並べると q065・q425・q406 で道が引っ張られた）。
//   ROUTE_ARMS_LINE … 駅の中の分かれ道の腕（#1696 段3・routeArmOf の番への返しの腕と、番への返しにしない時刻の腕）。腕の一手が地図の次の一手と同じ番は出さない。
//   SCENE_TREE_LINE … 大きな地図の木（scene-map-tree.readWithBackoff・n 10 未満は出さない）の1段目＝今の位置の竹内さんの番の数・14日の内に内覧・
//     30日の内に申込の割合・申込まで行った番の一手の多い順。木は全部の記録（route-record-snapshot・竹内さん 12/24「4週間の縛り」）。
//     scene-map-tree の頭「置き方（C）が決まるまで記録だけ」＝ on にする前に守りの問題（c5fd146d の q065・q425・q406・q057・q353）で悪化0を確かめる。
//   PROPERTY_STAGE_LINE … 2026-12-28 作業員W1（#1971 ③・#657 の子・統括役 12/28 05時台「物件ごとの段・既定 off のスイッチの下で影の材料に」）:
//     生きている物件ごとの段（送った→見積→内覧の調整・予定→内覧後→申込・route-property-stages.ts）の1行。段2以上の物件がある番だけ。
//     材料は brain-core が今もう読んでいる行（送った物件・AIX の記録・内覧の記録）を今の呼び出しの値で受け取るだけ（この包みは DB を読まない・brain-core に文も分かれ道も足さない）。
//     駅は会話に1つのまま（地図の形も駅も変えない）・物件の名前はもう材料に出ている送った物件の名前だけ。印 property_stage＝一番上の段。
//     2026-12-28 統括役 8時台（見つけ①）: 送った物件に合わない見積の物件は、見積の記録（AIX の id・item_index のつながり）の物件名を出す。
//     つながりは on の時だけ route-property-stages-server.stageEstimateLinksOf が読む（off は読まない＝1字も変わらない）・brain-core は今の呼び出しの値に入れるだけ。
//   STATION_EXPECT_LINE … 2026-12-28 作業員W1（#1964・柱4・KB 181aad1b「駅の地図は竹内さんの最新の記録から毎朝作り直して AIX-META に届ける」）:
//     駅の想定（station-expect.ts の表・夜に quality_daily へ・読むのは brain-core が今の呼び出しの値に入れる station-expect-server.stationExpectNow）の1行＝
//     次の駅（駅×場面のマス・薄ければ上の段へ戻した事を書く）・一手ごとの次の駅（一手ごとの申込は出さない）・駅ごとの申込の見込み。この包みは DB を読まない。
//     1行が出た番は木の1行（SCENE_TREE_LINE）を出さない（同じ駅の割合を2回並べない）。読みの時間（ms・ok）は行が出なくても根拠「駅の想定の読み:」に残す
//     （interest-leaf が digest の sxt と時間切れの印 station_expect_timeout にする）。印 station_expect＝元（1 本人・2 磨いた従業員・3 上の段へ戻した）。
//   MAP_TREE_LINE … 2026-12-28 作業員W1（#2004 ④・柱4・統括役 12/28 13時台の OK）: 地図の木（map-tree-read.ts・竹内さん本人の番の木・夜に quality_daily route:map_tree へ・
//     読むのは brain-core が今の呼び出しの値に入れる map-tree-server.mapTreeNow）の1行＝今の節（駅 → 駅:場面 → お客様の通・薄い段は上の段へ戻した事を書く）と
//     その節の竹内さん本人の一手（番の多い順・勧める順ではない・一手の後のお客様の返事と次の駅）。木の1行の役目は「竹内さんがその節で何をしたか」の材料。
//     ① 同じ番に駅の想定の1行が出る時は次の駅を外す（withNext:false・次の駅の出どころは #1964 の1つ）② 申込への一番太い道は出さない（withBest:false・#2003 で
//     駅ごとの実際の申込の割合と並べて出す）。1行が出た番は古い木の1行（SCENE_TREE_LINE）も出さない。お客様の通はこの包みが今の通の文から決める
//     （classifyCustomerBurst＝木を組んだ表と同じ分け方・通が無い番は「通なし」の節）。読みの時間（ms・ok・時間切れ）は行が出なくても根拠「木の節の読み:」に残す
//     （interest-leaf が digest の mtt と時間切れの印 map_tree_timeout にする＝届いたかを番ごとに数える）。印 map_tree＝読んだ段（1 駅・2 駅:場面・3 通）。
//   MAP_TREE_ROUTES_LINE … 2026-12-28 作業員W1（#2003・柱4・統括役 12/28 16時台の OK「つなぐのは route-map-extras の1行だけ、brain-core は触らない」）:
//     逆算の道（map-tree-routes.ts・同じ木の読みの値）の1行＝今の番から申込までの道を k=3 通り（木の1つ目＋駅の段で埋める）・道ごとに1手先の割合と番・会話、
//     その道の会話が実際に申込まで行った割合、網の一番太い道と網の割合の積、最後に今の駅の実際の申込の割合（入口の駅の割合を道の積と読み違えない）。
//     どの道で進めるかはブレインが会話を読んで決める（数だけ・勧めない）。同じ番に駅の想定の1行が出る時は1手先の割合を外す（withShare:false・#1964 の1つ）。
//     木の1行の後に足す（木の1行は道を出さない＝同じ道を2回並べない）。読みの根拠「木の節の読み:」は木の1行と同じ1つ（どちらかが on の番だけ・2回足さない）。
//     印 map_tree_routes＝出した道の数（interest-leaf）。上限で落ちる時は残す順の外（駅の想定・木の節と同じ一番先に落とす所）。
//     12/28 17時台（統括役の決め・地図の案1・2）: 駅に申込の枝があり k 本に申込が無い時は申込への1手を k の外に1つ・道ごとに「その次」
//     （1手先の駅の次に一番多い駅）。1行は 350字まで（駅の想定と同じ番は1手先の割合を外すので短い）。この包みの呼び出しは変えない（既定の引数のまま）。
//   MAP_TREE_ROUTES_FIT … 2026-12-29 作業員W1（#2003・手5「当てはめて判断」KB 5c06b451・3b3bacfb・統括役 12/29 19時台の OK「作る順は案のまま」）:
//     道の当てはめ（map-tree-route-fit.ts・同じ木の読みの値）の1行＝今の駅の次の駅の全部（細分化した道・k 本に絞らない）を今の節の数で
//     当てはまりそう（割合 5% 以上）／少ない／数で外せる（今の節 10番以上と親の段の両方で 0）に分け、当てはまりそうの頭3本（＋申込への1手）に割合・申込まで・その次。
//     どの道が当てはまるかはブレインが会話と把握を読んで決める（数だけ・P0 9eb6aa9c）。on の番は逆算の道の1行の代わり（同じ道を2回並べない）・木の1行の後。
//     出た番は木の1行の次の駅を外す（同じ節の割合を2回並べない）。上限で道の当てはめが落ちた番は、入るなら木の1行を次の駅つきに戻す（次の駅の割合を失わない）。
//     駅の想定が出た番は割合を外す（#1964 の1つ）。印 map_tree_routes_fit＝並べた道の数（interest-leaf）・落とした時は map_tree_routes_fit_dropped。
//   BRAIN_ROUTE_FIT … 2026-12-30 作業員W1（#2003 L2 の2段目・竹内さんの答え c3cdbbce＝最大5本まででよい・統括役 12/30 19時台の書面の OK）:
//     道の当てはめの1行が出る番だけ、詳しく書く道を4本にし、後ろに「／判断する道: ①…⑤似た番:…」（ブレインが道ごとに判断する道の名前・木の頭 最大4本＋
//     竹内さんの似た番の次の駅の頭1・app/lib/brain-route-fit.ts）を足す。似た番の行は地図の文の材料の値 routeFitSimilar（行と数える番の時刻・無い番は木の頭だけ）。
//     入らない時は L1 の縮め方で縮め、それでも入らなければ段を落とす。根拠「判断する道:」は行ではないので木の節の読みの前に足し、段か1行を落とした番は
//     「足した行を落とした:判断する道:…」（印 brain_route_fit／brain_route_fit_dropped・interest-leaf）。候補が無い番と off の時は1字も変わらない。
//     2026-12-31 4時台 4段目（統括役 12/30 21時台の決め）: 段が地図の文に残った番だけ、根拠「判断する道:」の後ろに駅の id の並び「判断する道の駅:」（段の丸数字の順・
//     app/lib/brain-route-answer.ts）。地図の文の入口（apply-route-map.applyRouteBrainTextIfEnabled）がこの根拠のある番にだけ答えの欄 route_fit の頼みを付け、
//     interest-leaf が flow_marks.rfc にする（答えの番号を駅に戻す）。段を落とした番・1行を落とした番・候補の無い番・off は今と1字も同じ（根拠も足さない）。
// どれも事実と候補だけ（一手を決めない・2d1c4c74・P0 9eb6aa9c「判断はすべてブレイン基準」）。お客様の言葉・名前・金額は入れない。
import type { ApplyRouteLocation, ApplyRouteSignals, RouteArm, RouteNodeId } from "./apply-route-map";
import { leafFirstActs, leavesAt, REPLY_CLOSE_JA, STRATEGY_LEAVES, type ReplyClose, type StrategyLeaf } from "./strategy-table";
import { readWithBackoff, type TreeNode } from "./scene-map-tree";
import { customerSignalsOf, turnSceneOf } from "./turn-situation";
import { stationExpectEvidenceOf, stationExpectLineOf, stationExpectLineOn, stationExpectReadEvidenceOf } from "./station-expect";
import { mapTreeEvidenceOf, mapTreeLineOf, mapTreeLineOn, mapTreeReadEvidenceOf } from "./map-tree-read";
import { mapTreeRoutesAt, mapTreeRoutesEvidenceOf, mapTreeRoutesLineOf, mapTreeRoutesLineOn } from "./map-tree-routes";
import { mapTreeRouteFitAt, mapTreeRouteFitEvidenceOf, mapTreeRouteFitLineOf, mapTreeRouteFitOn } from "./map-tree-route-fit";
import { brainRouteCandsAt, brainRouteFitLineOf, brainRouteFitOn } from "./brain-route-fit";
import { brainRouteFitViasEvidenceOf } from "./brain-route-answer";
import { MAP_TREE_BOTH } from "./map-tree-key";
import { classifyCustomerBurst, REACTION_JA, type ReactionCat } from "./customer-reaction-predict";
import { ROUTE_RECORD, ROUTE_RECORD_META, type RouteRecordRow } from "./route-record-snapshot";
import { stagedOnGlobal } from "./staged-global";
import { propertyStagesAt, propertyStagesLine, stageRecordsOfLive } from "./route-property-stages";
import { ROUTE_EXTRA_DROPPED } from "./interest-leaf";

type Env = Record<string, string | undefined>;
const procEnv = (): Env => (typeof process !== "undefined" ? process.env : {});
export const strategyTableLineOn = (env: Env = procEnv()) => stagedOnGlobal("STRATEGY_TABLE_LINE", env);
export const routeArmsLineOn = (env: Env = procEnv()) => stagedOnGlobal("ROUTE_ARMS_LINE", env);
export const sceneTreeLineOn = (env: Env = procEnv()) => stagedOnGlobal("SCENE_TREE_LINE", env);
export const propertyStageLineOn = (env: Env = procEnv()) => stagedOnGlobal("PROPERTY_STAGE_LINE", env);

/** 包みが足す行の上限（2026-12-27 作業員W1・既定 off のスイッチの時だけ）。正本はここ（apply-route-map は同じ名前で出し直すだけ）。
 *  2026-12-28 #1994 の測り（今の表・作り物の物件の材料）: 4本とも on だと駅の多くで 529〜650字＝超える（後ろの物件の段の行が落ちる）・どの2本の組も入る（最大 約394字）。
 *  2026-12-28 統括役 9時台の決め（#1759 ①・作業員W1 の案1＋案2）: 420 → 620。問題集の駅のある 386問で4本の計は最大 608・9割 519（3本は最大 453）＝今の表では落ちる行 0。
 *    1回の増えは平均 約36トークン・最大 270トークン（o200k_base）。それでも超えた時は ROUTE_EXTRA_KEEP_ORDER の順に残す */
export const APPLY_ROUTE_EXTRA_MAX = 620;
/** 上限を超えた時に残す順（先ほど残す・根拠の頭の名前）。統括役 12/28 9時台の決め（#1759 ①）: 物件の段（その会話の事実）→腕→作戦の表→木（数だけ）。表示の順は足した順のまま。
 *  2026-12-28 #1964: 駅の想定（駅の想定:…・数だけ）はこの並びに入れない＝知らない根拠の一番後ろ。駅の想定が出た番は木を出さない（同じ番に2つは並ばない）ので、
 *  木と同じ「一番先に落とす」所になる（正本の並びは変えない・試験 route-map-extras.test.ts が見る） */
export const ROUTE_EXTRA_KEEP_ORDER = ["物件の段", "腕", "作戦の候補", "地図の木"] as const;
/** 足した行の根拠（「物件の段:3」等）から残す順の番号（小さいほど先に残す・知らない根拠は一番後ろ） */
export function routeExtraRankOf(why: string): number {
  const i = ROUTE_EXTRA_KEEP_ORDER.findIndex((k) => why.startsWith(`${k}:`));
  return i < 0 ? ROUTE_EXTRA_KEEP_ORDER.length : i;
}

/**
 * 2026-12-28 作業員W1（#1994・統括役 12/28 8時台「行の途中で切らない・上限を超えたら行ごとに落とし、どの行を落としたかの印を残す」・地図関連が先 12f57af9）:
 *   足した行を上限 max 字（行の間の改行も数える）に入るだけ、行ごとに丸ごと残す（純関数）。前の行ほど先に入れ（足した順＝作戦の表→腕→木→物件の段）、
 *   入らない行は丸ごと落とし、その後ろの行は入れば残す。1行で上限を超える行も丸ごと落とす（途中で切らない・「…」も付けない）。空の行は数えない（今までの filter(Boolean)）。
 *   上限の内なら全部を同じ順で返す＝kept.join("\n") は今までの文と1字も同じ。dropped は落とした行の番号（渡した並びの番号・小さい順）
 *   2026-12-28 #1759 ①: rank（行ごとの残す順の番号・小さいほど先）を渡すと、その順に入れる（同じ番号は前の行が先）。kept は渡した並び（表示の順）のまま。
 *     行の計は並びによらない（字の和＋改行の数）ので、残す行の組だけが変わる。rank 無しは前の行ほど先（#1994 のまま）
 */
export function fitRouteExtraLines(lines: ReadonlyArray<string>, max: number = APPLY_ROUTE_EXTRA_MAX, rank?: ReadonlyArray<number>): { kept: string[]; dropped: number[] } {
  const order = lines.map((_, i) => i);
  if (rank) order.sort((a, b) => (rank[a] ?? 0) - (rank[b] ?? 0) || a - b);
  const keep = new Set<number>(), dropped: number[] = [];
  let used = 0;
  for (const i of order) {
    const l = lines[i];
    if (!l) continue;
    const add = (keep.size ? 1 : 0) + l.length;
    if (used + add <= max) { keep.add(i); used += add; } else dropped.push(i);
  }
  return { kept: lines.filter((_, i) => keep.has(i)), dropped: dropped.sort((a, b) => a - b) };
}

/** 候補の数の上限（99ffcdbf の 2〜4）・片側（進める／待つ）の上限 */
export const STRATEGY_CAND_MAX = 4;
export const STRATEGY_CAND_PER_PUSH = 2;
/** 木の節を読む n の線（scene-map-tree.readWithBackoff の既定と同じ） */
export const SCENE_TREE_MIN_N = 10;
/** 木の1行に出す一手（申込の分かる番がこれ以上の一手だけ） */
export const SCENE_TREE_ACT_MIN_N = 5;

/** 全部の記録の鍵（分かれ道があれば「分:<分かれ道>」・無ければ駅＝夜の木の1段目と同じ鍵） */
export const recordKeyOf = (loc: { node: RouteNodeId | string | null; branch: string | null }): string | null => (loc.branch ? `分:${loc.branch}` : loc.node ?? null);

/** 一手の読み方（reply:<締め>＝作戦の表の言葉・aix:<種類>＝AIX の名前のまま） */
export function actJa(act: string): string {
  if (act.startsWith("reply:")) { const c = act.slice(6) as ReplyClose; return REPLY_CLOSE_JA[c] ?? `返信（${c}）`; }
  // 2026-12-28 #2012 ①: 地図の木の4段目の返信＋AIX（both:<種類>・map-tree-key.MAP_TREE_BOTH）
  if (act.startsWith(MAP_TREE_BOTH)) return `返信＋AIX ${act.slice(MAP_TREE_BOTH.length)}`;
  return act.startsWith("aix:") ? `AIX ${act.slice(4)}` : act;
}

/**
 * 作戦の表の候補（純関数）: 位置の葉を竹内さんのこの駅の一手の数の多い順に、進める・待つを2つずつまで（この番の一手が全部使われた葉は飛ばす）。
 *   一手の数が 0 の葉は後回し（片側が空になる時だけ、その側の一番上を1つ入れる＝進める葉と待つ葉の両方を並べる）
 */
export function strategyCandidates(
  t: { station: string | null; branch: string | null; signals: readonly string[] },
  rec: Readonly<Record<string, RouteRecordRow>> = ROUTE_RECORD,
  leaves: readonly StrategyLeaf[] = STRATEGY_LEAVES,
): StrategyLeaf[] {
  const at = leavesAt({ station: t.station, branch: t.branch, signals: t.signals }, leaves);
  if (!at.length) return [];
  const row = rec[recordKeyOf({ node: t.station, branch: t.branch }) ?? ""];
  const cnt = new Map<string, number>((row?.acts ?? []).map(([a, n]) => [a, n]));
  const scored = at.map((l, i) => ({ l, i, s: leafFirstActs(l).reduce((x, a) => x + (cnt.get(a) ?? 0), 0) }))
    .sort((a, b) => b.s - a.s || Number(!!a.l.generic) - Number(!!b.l.generic) || a.i - b.i);
  const used = new Set<string>();
  const out: StrategyLeaf[] = [];
  const per: Record<string, number> = { 進める: 0, 待つ: 0 };
  const take = (l: StrategyLeaf) => { leafFirstActs(l).forEach((a) => used.add(a)); per[l.push]++; out.push(l); };
  for (const x of scored) {
    if (out.length >= STRATEGY_CAND_MAX) break;
    if (x.s <= 0 || per[x.l.push] >= STRATEGY_CAND_PER_PUSH || leafFirstActs(x.l).every((a) => used.has(a))) continue;
    take(x.l);
  }
  for (const push of ["進める", "待つ"] as const) {
    if (per[push] > 0) continue;
    const x = scored.find((y) => y.l.push === push && !out.includes(y.l) && !leafFirstActs(y.l).every((a) => used.has(a)));
    if (!x) continue;
    if (out.length >= STRATEGY_CAND_MAX) { const i = out.map((l) => l.push).lastIndexOf(push === "進める" ? "待つ" : "進める"); if (i >= 0) out.splice(i, 1); }
    take(x.l);
  }
  return out;
}

/** 作戦の候補の1行（候補が無ければ ""） */
export function strategyCandidatesLine(cands: readonly StrategyLeaf[]): string {
  if (!cands.length) return "";
  const side = (p: "進める" | "待つ") => cands.filter((l) => l.push === p).map((l) => `「${l.label}」`).join("・");
  const go = side("進める"), wait = side("待つ");
  return `作戦の表の候補（今の位置の葉を竹内さんのこの駅の一手の多い順に絞った・決め打ちではない）: ${[go ? `進める＝${go}` : "", wait ? `待つ＝${wait}` : ""].filter(Boolean).join("／")}（進める＝締めで次の駅へ誘う／待つ＝誘わない）`;
}

export type ArmDeps = {
  armOf: (loc: { node: RouteNodeId | null; branch?: string | null }, s?: { routeType?: ApplyRouteSignals["routeType"] }) => RouteArm | null;
  timedArmsOf: (node: RouteNodeId | null) => RouteArm[];
};
/** 駅の中の腕の1行（腕の無い駅・分かれ道の番・腕の一手が地図の次の一手と同じ番は ""） */
export function routeArmsLine(loc: Pick<ApplyRouteLocation, "node" | "branch" | "next">, routeType: ApplyRouteSignals["routeType"], deps: ArmDeps): { line: string; armId: string | null } {
  const arm = deps.armOf({ node: loc.node, branch: loc.branch }, { routeType });
  if (!arm || arm.step.label === loc.next?.label) return { line: "", armId: null };
  const timed = deps.timedArmsOf(loc.node).filter((a) => a.step.label !== loc.next?.label);
  const aix = arm.step.aix.length ? `・合う AIX: ${arm.step.aix.join("・")}` : "";
  const tl = timed.length ? `／時刻で送る手（番への返しにはしない）: ${timed.map((a) => a.step.label).join("・")}` : "";
  return { line: `駅の中の分かれ道（腕）: この番は「${arm.step.label}」（${arm.push}${aix}）${tl}`, armId: arm.id };
}

const pct = (a: number, n: number) => (n ? `${Math.round((a / n) * 100)}%（${a}/${n}）` : "—");
const md = (ymd: string) => ymd.slice(5).replace("-", "/").replace(/^0/, "").replace(/\/0/, "/");
/** 大きな地図の木の1行（n が線に届かない・記録の無い位置は ""）。節は全部の記録の1段目（駅か分かれ道） */
export function sceneTreeLine(key: string | null, rec: Readonly<Record<string, RouteRecordRow>> = ROUTE_RECORD, meta: { from: string; to: string } = ROUTE_RECORD_META): { line: string; depth: number } {
  const row = key ? rec[key] : undefined;
  if (!key || !row) return { line: "", depth: 0 };
  const node: TreeNode = { key, depth: 1, n: row.n, advanced: row.viewing, reached: row.apply, children: {}, goalAct: Object.fromEntries(row.acts.filter(([, , , aN]) => aN >= SCENE_TREE_ACT_MIN_N).map(([a, , ap]) => [a, ap])) };
  const nd = readWithBackoff(new Map([[key, node]]), [key], SCENE_TREE_MIN_N);
  if (!nd) return { line: "", depth: 0 };
  const top = row.acts.filter(([a]) => (nd.goalAct[a] ?? 0) > 0).sort((a, b) => b[2] - a[2] || b[1] - a[1]).slice(0, 3);
  const acts = top.length ? `。申込まで行った番の一手の多い順: ${top.map(([a, , ap, aN]) => `${actJa(a)} ${ap}/${aN}`).join("・")}` : "";
  return {
    line: `大きな地図の木（竹内さんの全部の記録 ${md(meta.from)}〜${md(meta.to)}・この位置の番 ${row.n}）: 14日の内に内覧 ${pct(row.viewing, row.viewingN)}・30日の内に申込 ${pct(row.apply, row.applyN)}${acts}（数だけ・この番の一手はあなたが会話を読んで決める）`,
    depth: nd.depth,
  };
}

/**
 * 地図の位置に3つの行を足す（スイッチが全部 off・位置が無い時は同じ物を返す）。行は loc.extra、印の根拠は loc.evidence に足す。
 * deps は腕の関数（apply-route-map から受け取る＝この包みは地図を型だけ読む）。
 * 2026-12-28 #1994: 足した行が上限（APPLY_ROUTE_EXTRA_MAX）に入らない時は行ごとに丸ごと落とし（fitRouteExtraLines・#1759 ① から残す順は ROUTE_EXTRA_KEEP_ORDER）、落とした行の根拠は「足した行を落とした:<根拠>」に替える
 *   ＝材料の印（route_strategy・route_arm・scene_tree・property_stage）はブレインが見た行だけに付き、落とした行は <印>_dropped（記録だけ・interest-leaf.routeEvidenceMarks）。上限の内は今までと同じ物
 * 2026-12-28 #1964: 駅の想定（STATION_EXPECT_LINE）は木の位置に足し、出た番は木を出さない。読みの根拠（駅の想定の読み:）は行ではないので上限の数えに入れず最後に足す
 * 2026-12-28 #2004 ④: 地図の木（MAP_TREE_LINE）の1行は駅の想定の後に足す（駅の想定が出た番は次の駅を外す・道は出さない）。出た番は古い木を出さない。読みの根拠（木の節の読み:）も最後に足す
 * 2026-12-28 #2003: 逆算の道（MAP_TREE_ROUTES_LINE）の1行は木の1行の後に足す（同じ木の読み・駅の想定が出た番は1手先の割合を外す）。読みの根拠は木の1行と同じ1つ
 * 2026-12-29 #2003 手5: 道の当てはめ（MAP_TREE_ROUTES_FIT）の1行は逆算の道の代わりに木の1行の後に足す。出た番は木の1行の次の駅を外し、
 *   上限で道の当てはめが落ちた番だけ木の1行を次の駅つきに戻す（入る時だけ・次の駅の割合を失わない）。読みの根拠は木の1行と同じ1つ
 * 2026-12-30 #2003 L2 の2段目: BRAIN_ROUTE_FIT が on で道の当てはめの1行が出る番は、その1行の後ろに判断する道の段（brain-route-fit）。根拠「判断する道:」は
 *   行の根拠の後・読みの根拠の前に1つ（段か1行を落とした番は「足した行を落とした:」を頭に）
 * 2026-12-31 4時台 #2003 L2 の4段目: 段が残った番だけ、その根拠の後ろに「判断する道の駅:」（落とした番は足さない＝頼みも付かない）
 */
export function withRouteMapExtras(loc: ApplyRouteLocation, s: Pick<ApplyRouteSignals, "customerTurnText" | "routeType" | "nowMs" | "viewingHistoryRows" | "stageSentProps" | "stageAixLogs" | "stageEstimateLinks" | "stationExpect" | "mapTree" | "routeFitSimilar">, env: Env | undefined, deps: ArmDeps): ApplyRouteLocation {
  const e = env ?? procEnv();
  const st = strategyTableLineOn(e), arms = routeArmsLineOn(e), tree = sceneTreeLineOn(e), ps = propertyStageLineOn(e), sx = stationExpectLineOn(e), mt = mapTreeLineOn(e), rt = mapTreeRoutesLineOn(e), ft = mapTreeRouteFitOn(e), bf = brainRouteFitOn(e);
  if ((!st && !arms && !tree && !ps && !sx && !mt && !rt && !ft) || (!loc.node && !loc.branch)) return loc;
  const lines: string[] = [];
  const ev: string[] = [];
  const rd: string[] = []; // 行の無い根拠（駅の想定・木の節の読みの時間）
  const put = (line: string, why: string) => { lines.push(line); ev.push(why); }; // 行と根拠は同じ番号（#1994 で落とした行の根拠を替える）
  if (st) {
    const signals = customerSignalsOf(s.customerTurnText ?? "", { atMs: s.nowMs ?? Date.now(), silentH: null });
    const cands = strategyCandidates({ station: loc.node, branch: loc.branch, signals });
    const ln = strategyCandidatesLine(cands);
    if (ln) put(ln, `作戦の候補:${cands.map((l) => l.id).join(",")}`);
  }
  if (arms) {
    const a = routeArmsLine(loc, s.routeType ?? null, deps);
    if (a.line && a.armId) put(a.line, `腕:${a.armId}`);
  }
  let sxShown = false;
  if (sx && s.stationExpect) {
    rd.push(stationExpectReadEvidenceOf(s.stationExpect));
    const tb = s.stationExpect.table;
    const sl = tb ? stationExpectLineOf(tb, loc, turnSceneOf(s.customerTurnText ?? "")) : null;
    if (sl) { put(sl.line, stationExpectEvidenceOf(sl)); sxShown = true; }
  }
  let mtShown = false;
  let swap: { at: number; fitAt: number; line: string; why: string } | null = null; // #2003 手5: 道の当てはめが上限で落ちた時に戻す木の1行（次の駅つき）
  let bfr: { at: number; why: string; segDropped: boolean; vias: string[] } | null = null; // #2003 L2: 判断する道の段（足した1行の番号・根拠・段を落としたか・段の駅の id）
  if ((mt || rt || ft) && s.mapTree) {
    rd.push(mapTreeReadEvidenceOf(s.mapTree));
    const tr = s.mapTree.tree;
    const txt = s.customerTurnText ?? "";
    const where = { station: loc.node, scene: turnSceneOf(txt), ck: txt.trim() ? classifyCustomerBurst(txt.split("\n")) : null };
    // #2003 手5: 道の当てはめ（同じ今の節から・on の番は逆算の道の代わり）。出す番は木の1行の次の駅を外す（同じ節の割合を2回並べない）
    const f0 = ft && tr && loc.node ? mapTreeRouteFitAt(tr, where) : null;
    // #2003 L2 の2段目: on の番は詳しく書く道4本＋判断する道の段（候補が無い番は null＝今の1行のまま）
    const bl = bf && tr && f0 ? brainRouteFitLineOf(tr, f0, brainRouteCandsAt(tr, where, s.routeFitSimilar?.rows ?? [], s.routeFitSimilar?.atMs ?? Number.NaN), { withShare: !sxShown }) : null;
    const fl = bl ? bl.fl : tr && f0 ? mapTreeRouteFitLineOf(tr, f0, { withShare: !sxShown }) : null;
    const treeOpts = { names: { act: actJa, kind: (k: string) => REACTION_JA[k as ReactionCat] ?? k }, withBest: false };
    const ml = mt && tr && loc.node ? mapTreeLineOf(tr, where, { ...treeOpts, withNext: !sxShown && !fl }) : null;
    const mi = lines.length;
    if (ml) { put(ml.line, mapTreeEvidenceOf(ml)); mtShown = true; }
    // #2003: 逆算の道（同じ今の節から・木の1行の後）
    const rl = rt && !fl && tr && loc.node ? mapTreeRoutesLineOf(tr, mapTreeRoutesAt(tr, where), { withShare: !sxShown }) : null;
    if (rl) put(rl.line, mapTreeRoutesEvidenceOf(rl));
    if (fl) {
      const m1 = ml && tr && !sxShown ? mapTreeLineOf(tr, where, { ...treeOpts, withNext: true }) : null;
      if (m1 && m1.line !== ml?.line) swap = { at: mi, fitAt: lines.length, line: m1.line, why: mapTreeEvidenceOf(m1) };
      if (bl) bfr = { at: lines.length, why: bl.why, segDropped: bl.segDropped, vias: bl.vias };
      put(bl ? bl.line : fl.line, mapTreeRouteFitEvidenceOf(fl));
    }
  }
  if (tree && !sxShown && !mtShown) {
    const tr = sceneTreeLine(recordKeyOf(loc));
    if (tr.line) put(tr.line, `地図の木:${tr.depth}`);
  }
  if (ps) {
    const pst = propertyStagesAt(s.nowMs ?? Date.now(), stageRecordsOfLive({ sent: s.stageSentProps, aix: s.stageAixLogs, vis: s.viewingHistoryRows, est: s.stageEstimateLinks }));
    const ln = propertyStagesLine(pst, (s.stageSentProps ?? []).filter((p) => !p.shared_only).map((p) => p.property_name));
    if (ln && pst.top) put(ln, `物件の段:${pst.top}`);
  }
  if (!lines.length) return rd.length ? { ...loc, evidence: [...loc.evidence, ...rd] } : loc;
  const prev = loc.extra ?? [];
  // 前の行（今は書く所が無い）は先に残す・足した行は根拠の頭で残す順（#1759 ①）
  const rank = [...prev.map(() => -1), ...ev.map(routeExtraRankOf)];
  let fit = fitRouteExtraLines([...prev, ...lines], APPLY_ROUTE_EXTRA_MAX, rank);
  // #2003 手5: 道の当てはめが落ちて、次の駅を外した木の1行が残った番は、次の駅つきの木の1行に戻す（それも入る時だけ・入らなければ外したまま）
  if (swap && fit.dropped.includes(prev.length + swap.fitAt) && !fit.dropped.includes(prev.length + swap.at)) {
    const was = lines[swap.at];
    lines[swap.at] = swap.line;
    const f2 = fitRouteExtraLines([...prev, ...lines], APPLY_ROUTE_EXTRA_MAX, rank);
    if (f2.dropped.includes(prev.length + swap.at)) lines[swap.at] = was;
    else { ev[swap.at] = swap.why; fit = f2; }
  }
  const gone = new Set(fit.dropped.map((i) => i - prev.length));
  // #2003 L2: 判断する道の根拠（段を落とした番・1行を上限で落とした番は落とした形）。4段目: 段が残った番だけ駅の id の並び（答えの欄の頼みの元）
  const bfGone = !!bfr && (bfr.segDropped || gone.has(bfr.at));
  const bfe = bfr ? [bfGone ? `${ROUTE_EXTRA_DROPPED}${bfr.why}` : bfr.why, ...(bfGone ? [] : [brainRouteFitViasEvidenceOf(bfr.vias)])] : [];
  if (!fit.dropped.length) return { ...loc, extra: [...prev, ...lines], evidence: [...loc.evidence, ...ev, ...bfe, ...rd] };
  return { ...loc, extra: fit.kept.length ? fit.kept : undefined, evidence: [...loc.evidence, ...ev.map((x, j) => (gone.has(j) ? `${ROUTE_EXTRA_DROPPED}${x}` : x)), ...bfe, ...rd] };
}
