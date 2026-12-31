// scripts/lib/digest-substate-rate.ts — 判断書（brain_decision_logs.digest.ar）に細かい状態（substate）が入る率を、駅ごと・書き手ごとに数える（純関数・LLM 0・DB 0・本文なし）
//
// 2026-12-29 作業員W2（台帳 #2002 の土台・#2081 (a) の朝の数え・統括役 12/29 22時台の決め）:
//   統括役「判断書 digest.ar の substate が入る率を、駅ごとに朝の数え（#2081 の (a)）に足してください。」（#2002 と #2081 の共通の土台・従業員の番の 74% に substate が無い）
//   digest.ar は "駅|分かれ道|細かい状態|版"（作るのは app/lib/apply-route-next.routeDigestOf・読むのは正本 app/lib/route-misread-move.parseAr）。
//   細かい状態は brain-core がお客様の文の網で付ける（app/lib/turn-aims-after.matchSubstateOf・SUBSTATE_CONTEXT=on なら substate-context.substateInContext）＝駅を見ない。
//   なので次を分けて数える（12/29 夜の下見: 14日の判断 585 のうち状態が入る 160＝27%・そのうち駅か分かれ道と合う 52＝9%）:
//     withSub＝状態が入った判断
//     atMatch＝入った状態の置き場（SUBSTATES の at）が判断の駅か分かれ道と同じ（正本 app/lib/route-record.substateAtMatch に空の env を渡す＝隣の駅の足しは数えない）
//     alsoAt＝置き場ではないが隣の駅に当たる（ROUTE_SUBSTATE_ALSO_AT が on なら合う扱いになる判断・atMatch とは重ねない）。隣の駅の表は route-record の SUBSTATE_ALSO_AT
//       （substateAtMatch が読む表）。apply-route-substate にも同じ名の表があるが、あれは材料の候補の駅（SUBSTATE_MULTI_STATION）で別の物＝ここでは使わない
//     unknownSub＝辞書（SUBSTATES）に無い id（版の差か作りの誤り・0 でない日は作りを見る）
//   駅の置き場の種類（地図の形の点検 scripts/lib/map-check.ts の MAP_NO_SUB_OK・MAP_SUB_TODO と同じ正本・stationSubHomeOf）:
//     net＝網で出る状態（表の札だけでない状態）の置き場がある駅／table_only＝置き場の状態が全部表の札だけ（SUBSTATE_TABLE_ONLY＝網には無い＝その駅の状態は判断書には入らない作り・
//     入るのは分かれ道の状態だけ）／no_sub_ok＝無しでよい訳（申込中・成約）／todo＝作る行がある／none＝どれも無い（地図の形の穴）
//   書き手（見張り line_watch_turns.decision_id でつなぐ・つなぐのは台本 scripts/grasp-hit-daily.ts）:
//     takeuchi／employee（ほかのスタッフ）／none（見張りの番だが書き手が決まらない）／unwatched（見張りの番につながらない判断＝作り直し・追客 等）
//
// 2026-12-29 23時台 v2（作業員W2・#2081 ■3 の決め ①）:
//   統括役「朝の数えで、申込の後（駅 applying）は分母から外し、別の行「申込の後（地図の外）」として数えてください。竹内さんの決め「申込以降は対象外」に合わせます。」
//   統括役「隣の駅の9番は、本番の段（ROUTE_SUBSTATE_ALSO_AT）を読んで、本番と同じく「合う」側に数えてください。読み方は env {} でなく、係が読む本番のスイッチの組（prod-env）と同じにします。detail の also_at は残してください。」
//   見つけ（■3・14日の合わない 85）: 申込の後の駅 applying が 55（会話の状態 screening・applying）・隣の駅が 9（本番は 12/12 晩から段 all＝合う扱い）だった。
//   ① 地図の外の駅＝MAP_NO_SUB_OK の駅（applying・won＝申込以降は対象外の結末・KB 11265fa3・地図の形の点検と同じ正本）の判断は、
//      total・書き手・駅ごと・offStation に入れず outOfMap に数える（駅ごとの判断の数は byNode）
//   ② 隣の駅は、行ごとの alsoOn（台本が本番のスイッチの組 brain_switch_versions＋段の表 rollout_overrides で ROUTE_SUBSTATE_ALSO_AT を会話ごとに
//      本番と同じ stageOn で読んだ答え）が true の時だけ atMatch に入れる。alsoAt は隣の駅の数のまま・そのうち合う側に数えた数は alsoCounted
//      （alsoOn の無い行＝false＝v1 と同じく隣の駅は合わない側）
//
// 2026-12-30 v3（作業員W2・#2081 ■3 の決め ②・統括役の書面の OK）: 隣の駅の表は正本 app/lib/substate-places.ts の match の列を読む（route-record の表もそこから作る＝中身は v2 と同じ・数は変わらない）。
//   足したのは2つだけ（値・n・ほかの数は v2 と同じ）:
//   (d) leafOnly＝状態が入ったが合わない判断のうち、駅か分かれ道がその状態の葉（strategy-table の STRATEGY_SUBSTATE_LEAF → 葉の stations・branches）に入る数
//       （12/30 0時台の手元の数え: 14日・申込の前の合わない 21 のうち葉の駅にはある 13）。合うの置き場を足す候補の入口（足すかは数を見て決める）。
//   自己点検 (a)〜(c)（substate-places.substatePlacesCheckOf・コードの表だけ）の数を grasp:substate の all の detail.places_check に残す（台本 grasp-hit-daily が渡す）。
// 2026-12-30 v4（作業員W2・#2081 ③・統括役 OK）: 葉の表（strategy-table）に4つ足した（葉に無い合うの置き場 4→0）＝(d) leaf_only の葉の入る所が広がった
//   （12/15 19:43Z〜12/29 19:44Z の14日では 22 のまま）。自己点検 (b) の数を1行の物差し grasp:substate:places_not_in_leaves（all・値は件数・n は合うの置き場の行の数）に書く
//   （台帳 #2093 の門は quality_daily の value だけを読む＝detail の中は読めない・統括役 12/30 7時台）。行は placesCheck を渡した時だけ出す。
// 2026-12-30 v5（作業員W2・#2108 案3・統括役 12/30 8時台 OK「(c) 強い分かれ道が先の番は、線の数から外すだけにせず、朝の1行に別の数として必ず出してください（見張りをごまかさないため）」）:
//   家が分かれ道の状態（SUBSTATES の at が ROUTE_BRANCHES の id）の判断（地図の中）を 合う／強い分かれ道が先／合わない の3つに分ける（homeBranch）。
//     合う＝今までの atMatch と同じ（家の分かれ道か駅・本番の段で合う側の隣の駅）
//     強い分かれ道が先＝分かれ道が家でなく、resolveRouteBranch の強い順（ROUTE_BRANCH_ORDER・写し・試験が本物の関数で組を当てて並びを確かめる）で家より先
//       （1つの番に家より強い分かれ道がある＝読みの誤りではない。14日の 6番のうち3番は家の分かれ道も開いていた・3番は発言の型が1つで家が開けなかった）
//     合わない＝それ以外（分かれ道が空か家より弱い）＝#2108 の線の数
//   後から開く2つ（viewing_lapsed・apply_check_first）は強い順に入れない＝強い側に数えない（見張りを甘くしない側）。
//   物差しの行 grasp:substate:home_branch_miss（all・値は合わないの割合 %・n は家が分かれ道の状態の判断・判断が0の日は行を出さない）。
//   強い分かれ道が先の数は朝の1行（substateRateLineOf）と行の detail.stronger に必ず出す。
//   12/15 19:43Z〜12/29 19:44Z の14日（手元の組の表）: 64＝合う 44・強い分かれ道が先 6・合わない 14（21.9%）。
// 2026-12-31 v6（作業員W2・台帳 #2175 ③-3 (a)・統括役 12/31 23時台「on にした日の朝の数に「#2175 ③-3 (a) の置き場で覆いが増えた分」と分かる印を残す形にしてください」
//   「地図の案（見張りの葉の列に書き手を入れる）は OK」）:
//   ① 足す行（正本 substate-places の足すの列・route-record.SUBSTATE_ALSO_AT_ADD）: addAt＝家でも隣の駅でもなく足す行の置き場に当たる判断・addCounted＝そのうち
//      本番の段で隣の駅と足す行の両方が on の行（行の addOn・入れ子＝本番の substateAtMatch と同じ）で合う側に数えた数＝「#2175 ③-3 (a) の置き場で覆いが増えた分」。
//      段が off の日は addCounted 0・値も n も v5 と同じ（足す行の置き場の判断は合わない側のまま・addAt で数だけ見える）。detail に match_add_stage（台本が読んだ本番の段の字）。
//   ② 見張りの葉 offStationAt: 置き場の外（札が入ったが合わない判断）を 札@駅 で並べ、書き手（竹内さん・従業員・書き手なし・見張りの外）と足す行の置き場の数（addAt）を付ける
//      （駅の無い分かれ道だけの判断は 札@-）。足すかの線は竹内さん本人の番（全部の記録）＝この葉は効き目の見張りで、足す線には使わない（統括役「従業員の番と網が自分で付けた札だけで、置き場を足さない」）。
import { SUBSTATES, SUBSTATE_TABLE_ONLY, SUBSTATE_ALSO_AT as MATERIAL_ALSO_AT } from "../../app/lib/apply-route-substate";
import { substateAtMatch, SUBSTATE_ALSO_AT as ROUTE_RECORD_ALSO_AT, SUBSTATE_ALSO_AT_ADD as ROUTE_RECORD_ALSO_AT_ADD, SUBSTATE_ALLOW_DEFAULT, SUBSTATE_ALLOW_DEFAULT_V2 } from "../../app/lib/route-record";
import { SUBSTATE_MATCH_ALSO_AT as ROUTE_SUBSTATE_ALSO_AT, SUBSTATE_MATCH_ADD_ALSO_AT, substateLeafPlacesOf, type SubstatePlacesCheckIn } from "../../app/lib/substate-places";
import { STRATEGY_LEAVES, STRATEGY_SUBSTATE_LEAF } from "../../app/lib/strategy-table";
import { ROUTE_NODES, ROUTE_BRANCHES, type RouteBranchId } from "../../app/lib/apply-route-map";
import { parseAr } from "../../app/lib/route-misread-move";
import { MAP_NO_SUB_OK, MAP_SUB_TODO } from "./map-check";

export const DIGEST_SUBSTATE_VERSION = "digest-substate@6";
/** 申込の後（地図の外）の別の行の metric（統括役 12/29 23時台の決め ①） */
export const DIGEST_SUBSTATE_OUT_OF_MAP_METRIC = "grasp:substate:out_of_map";
/** v4: 葉に無い合うの置き場の数（自己点検 (b)・all・値は件数＝0 が線） */
export const DIGEST_SUBSTATE_PLACES_METRIC = "grasp:substate:places_not_in_leaves";
/** v5: 家が分かれ道の状態の合わない割合（#2108 案3・all・値は %・強い分かれ道が先は detail.stronger＝線の数の外） */
export const DIGEST_SUBSTATE_HOME_MISS_METRIC = "grasp:substate:home_branch_miss";
/** v5: resolveRouteBranch（app/lib/apply-route-map.ts）の強い順の写し。並びが変われば試験（本物の関数で2つの引き金を同時に当てる）が止める */
export const ROUTE_BRANCH_ORDER: readonly RouteBranchId[] = [
  "declined", "postponed", "other_agent_viewing", "rank_waiting", "rank_offered", "competing_estimate", "screening_concern", "negotiation",
  "brought_property", "condition_change", "cannot_come_soon", "move_in_later", "considering", "new_arrival_wait", "silent",
];
/** v5: 位置を作った後から開く分かれ道（withLapsedViewing・withApplyCheckFirst）＝強い順に入れない（強い側に数えない） */
export const ROUTE_BRANCH_LATE: readonly RouteBranchId[] = ["viewing_lapsed", "apply_check_first"];
/** 朝の数えの窓（日）＝ほかの駅の物差し（route:station_misread_move 等）と同じ */
export const DIGEST_SUBSTATE_WINDOW_DAYS = 14;
export type WriterKind = "takeuchi" | "employee" | "none" | "unwatched";
export const WRITER_KINDS: readonly WriterKind[] = ["takeuchi", "employee", "none", "unwatched"];
export const WRITER_KIND_JA: Readonly<Record<WriterKind, string>> = { takeuchi: "竹内さん", employee: "従業員", none: "書き手なし", unwatched: "見張りの外" };
export type SubHomeKind = "net" | "table_only" | "no_sub_ok" | "todo" | "none";
export const SUB_HOME_JA: Readonly<Record<SubHomeKind, string>> = {
  net: "網で出る状態の置き場あり", table_only: "置き場は表の札だけ（判断書には入らない作り）", no_sub_ok: "無しでよい訳", todo: "作る行あり", none: "置き場も訳も無い",
};

/** 見張りの書き手（verdict_detail.staff_writer）→ 書き手の種類。見張りにつながらない判断は unwatched（watched=false） */
export function writerKindOf(staffWriter: string | null | undefined, watched: boolean): WriterKind {
  if (!watched) return "unwatched";
  const w = typeof staffWriter === "string" ? staffWriter.trim() : "";
  if (!w) return "none";
  return w === "takeuchi" ? "takeuchi" : "employee";
}

type ShapeIn = {
  substates: ReadonlyArray<{ id: string; at: string }>;
  tableOnly: ReadonlySet<string>;
  noSubOk: Readonly<Record<string, string>>;
  subTodo: Readonly<Record<string, string>>;
  /** v3 (d): 状態 → その状態の葉の入る所（駅と分かれ道）。無い＝leafOnly は数えない */
  leafPlaces?: ReadonlyMap<string, ReadonlySet<string>>;
  /** v5: 分かれ道の強い順（無い＝ROUTE_BRANCH_ORDER）。家が分かれ道の状態の「強い分かれ道が先」を決める */
  branchOrder?: readonly string[];
};
export const DIGEST_SUB_SHAPE: ShapeIn = {
  substates: SUBSTATES, tableOnly: SUBSTATE_TABLE_ONLY, noSubOk: MAP_NO_SUB_OK, subTodo: MAP_SUB_TODO,
  leafPlaces: substateLeafPlacesOf(STRATEGY_SUBSTATE_LEAF, STRATEGY_LEAVES),
};
/** 自己点検 (a)〜(c) の入力（本物の表・コードだけ）。合うの表は route-record が本番で読む物、材料の表は凍結の間の手書きの物 */
export const SUBSTATE_PLACES_CHECK_IN: SubstatePlacesCheckIn = {
  substates: SUBSTATES, tableOnly: SUBSTATE_TABLE_ONLY, matchTable: ROUTE_RECORD_ALSO_AT, materialTable: MATERIAL_ALSO_AT,
  leafTable: STRATEGY_SUBSTATE_LEAF, leaves: STRATEGY_LEAVES, mapPlaces: new Set([...Object.keys(ROUTE_NODES), ...Object.keys(ROUTE_BRANCHES)]),
  // v6（#2175）: 足すの表の差と、足す行の札が書き手に届かない事（本番の段は台本 grasp-hit-daily が matchAddOn で渡す）
  matchAddTable: ROUTE_RECORD_ALSO_AT_ADD, writerAllow: new Set([...SUBSTATE_ALLOW_DEFAULT, ...SUBSTATE_ALLOW_DEFAULT_V2]),
};
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** 駅の置き場の種類（置き場の状態が1つでも網で出るなら net。表の札だけなら table_only。置き場が無ければ 無しでよい訳 → 作る行 → none の順） */
export function stationSubHomeOf(node: string, shape: ShapeIn = DIGEST_SUB_SHAPE): SubHomeKind {
  const at = shape.substates.filter((s) => s.at === node);
  if (at.length) return at.some((s) => !shape.tableOnly.has(s.id)) ? "net" : "table_only";
  if (own(shape.noSubOk, node)) return "no_sub_ok";
  if (own(shape.subTodo, node)) return "todo";
  return "none";
}

/** alsoOn: 本番の段で隣の駅を合うと数えるか（台本が会話ごとに本番と同じ読み方で付ける）。無い＝false（隣の駅は合わない側）
 *  addOn（v6・#2175）: 本番の段で足す行（SUBSTATE_MATCH_ADD）を合うと数えるか。alsoOn と両方 true の時だけ合う側（入れ子）。無い＝false */
export type SubRateIn = { ar: string | null | undefined; writer: WriterKind; alsoOn?: boolean; addOn?: boolean };
/** atMatch は合う数（alsoOn の行は隣の駅も含む）・alsoAt は隣の駅の数・alsoCounted はそのうち合う側に数えた数・leafOnly は合わないうち葉の入る所にはある数（v3 (d)） */
export type SubRateCell = { n: number; withSub: number; atMatch: number; alsoAt: number; alsoCounted: number; leafOnly: number; unknownSub: number; subPct: number | null; atMatchPct: number | null;
  /** v6（#2175 ③-3 (a)）: 足す行の置き場に当たる判断・そのうち本番の段で合う側に数えた数（＝足す行で覆いが増えた分） */ addAt: number; addCounted: number };
/** v6（#2175）: 見張りの葉の1つ（札@駅）: 判断の数・書き手ごとの数・足す行の置き場の数 */
export type OffAtCell = { n: number; takeuchi: number; employee: number; none: number; unwatched: number; addAt: number };
export type SubRateStation = SubRateCell & { home: SubHomeKind; byWriter: Record<WriterKind, SubRateCell> };
/** v5: 家が分かれ道の状態の判断の数（n＝判断・match＝合う・stronger＝強い分かれ道が先・miss＝合わない＝線の数・3つの和は n） */
export type HomeBranchCell = { n: number; match: number; stronger: number; miss: number };
export type HomeBranchRate = HomeBranchCell & { missPct: number | null; strongerPct: number | null; bySub: Record<string, HomeBranchCell> };
export type SubRate = {
  version: string;
  /** 駅も分かれ道も読めない ar（空・"-|-|…"・文字列でない）と、駅が無く分かれ道だけの判断 */
  noAr: number; branchOnly: number;
  total: SubRateCell; byWriter: Record<WriterKind, SubRateCell>;
  /** 駅（ar の1つ目）ごと・判断の多い順 */
  byStation: Record<string, SubRateStation>;
  /** 駅と合わない状態の id ごとの数（網の作りを直す時の入口・多い順） */
  offStation: Record<string, number>;
  /** v6（#2175）: 見張りの葉＝駅と合わない状態を 札@駅（駅の無い分かれ道だけは 札@-）で・書き手ごと・足す行の置き場の数（多い順） */
  offStationAt: Record<string, OffAtCell>;
  /** 申込の後（地図の外＝MAP_NO_SUB_OK の駅）の判断（分母の外・byNode は駅ごとの判断の数） */
  outOfMap: SubRateCell & { byNode: Record<string, number> };
  /** v5: 家が分かれ道の状態の判断（地図の中）の 合う・強い分かれ道が先・合わない（#2108 案3） */
  homeBranch: HomeBranchRate;
};
const pct = (a: number, b: number): number | null => (b ? Math.round((a / b) * 1000) / 10 : null);
const cell = (): SubRateCell => ({ n: 0, withSub: 0, atMatch: 0, alsoAt: 0, alsoCounted: 0, leafOnly: 0, unknownSub: 0, subPct: null, atMatchPct: null, addAt: 0, addCounted: 0 });
const byW = (): Record<WriterKind, SubRateCell> => ({ takeuchi: cell(), employee: cell(), none: cell(), unwatched: cell() });
const fin = (c: SubRateCell): SubRateCell => ({ ...c, subPct: pct(c.withSub, c.n), atMatchPct: pct(c.atMatch, c.n) });
const finW = (w: Record<WriterKind, SubRateCell>): Record<WriterKind, SubRateCell> => ({ takeuchi: fin(w.takeuchi), employee: fin(w.employee), none: fin(w.none), unwatched: fin(w.unwatched) });

/** 判断書の ar の並びから、駅ごと・書き手ごとの率（ar の版の4つ目は見ない・駅の無い分かれ道だけの判断は total には入れ、駅ごとには入れない・地図の外の駅の判断は outOfMap だけ） */
export function substateRateOf(rows: ReadonlyArray<SubRateIn>, shape: ShapeIn = DIGEST_SUB_SHAPE): SubRate {
  const total = cell(), w = byW(), oom = cell();
  const oomBy: Record<string, number> = {};
  const st: Record<string, { c: SubRateCell; w: Record<WriterKind, SubRateCell> }> = {};
  const off: Record<string, number> = {};
  const offAt: Record<string, OffAtCell> = {};
  let noAr = 0, branchOnly = 0;
  const subById = new Map(shape.substates.map((s) => [s.id, s] as const));
  const order = shape.branchOrder ?? ROUTE_BRANCH_ORDER;
  const hb: HomeBranchCell = { n: 0, match: 0, stronger: 0, miss: 0 };
  const hbBy: Record<string, HomeBranchCell> = {};
  for (const r of rows) {
    const p = parseAr(typeof r.ar === "string" ? r.ar : null);
    if (!p) { noAr++; continue; }
    const kind: WriterKind = WRITER_KINDS.includes(r.writer) ? r.writer : "unwatched";
    const sub = p.substate ? subById.get(p.substate) ?? null : null;
    const has = !!p.substate, unknown = has && !sub;
    // 置き場は正本 route-record.substateAtMatch に空の env（ここでは隣の駅を足さない）・隣の駅は同じ正本の表で別に見て、本番の段（行の alsoOn）が on の時だけ合う側へ
    const exact = !!sub && substateAtMatch(sub as Parameters<typeof substateAtMatch>[0], p.node, p.branch, {});
    const also = !!sub && !exact && !!p.node && (ROUTE_SUBSTATE_ALSO_AT[sub.id] ?? []).includes(p.node);
    const counted = also && r.alsoOn === true;
    // v6（#2175 ③-3 (a)）: 足す行（正本の足すの列・家でも隣の駅でもない所）。本番の段で隣の駅と足す行の両方が on の行だけ合う側（入れ子・本番の substateAtMatch と同じ）
    const add = !!sub && !exact && !also && !!p.node && (SUBSTATE_MATCH_ADD_ALSO_AT[sub.id] ?? []).includes(p.node);
    const addCounted = add && r.alsoOn === true && r.addOn === true;
    const match = exact || counted || addCounted;
    // v3 (d): 合わない判断で、駅か分かれ道がその状態の葉の入る所にある（合うの置き場を足す候補の入口・合う数には入れない）
    const lp = sub && !match ? shape.leafPlaces?.get(sub.id) : undefined;
    const leafHit = !!lp && ((!!p.node && lp.has(p.node)) || (!!p.branch && lp.has(p.branch)));
    const bump = (c: SubRateCell) => { c.n++; if (has) c.withSub++; if (match) c.atMatch++; if (also) c.alsoAt++; if (counted) c.alsoCounted++; if (leafHit) c.leafOnly++; if (unknown) c.unknownSub++; if (add) c.addAt++; if (addCounted) c.addCounted++; };
    // 申込の後（地図の外）は分母の外の別の数え（竹内さんの決め「申込以降は対象外」・統括役 12/29 23時台の決め ①）
    if (p.node && own(shape.noSubOk, p.node)) { bump(oom); oomBy[p.node] = (oomBy[p.node] ?? 0) + 1; continue; }
    bump(total); bump(w[kind]);
    // v5（#2108 案3）: 家が分かれ道の状態は 合う／強い分かれ道が先／合わない に分ける（地図の中の判断だけ・駅の無い分かれ道だけの判断も入れる）
    if (sub && own(ROUTE_BRANCHES, sub.at)) {
      const hi = order.indexOf(sub.at), bi = p.branch ? order.indexOf(p.branch) : -1;
      const stronger = !match && !!p.branch && p.branch !== sub.at && bi >= 0 && hi >= 0 && bi < hi;
      const c = (hbBy[sub.id] ??= { n: 0, match: 0, stronger: 0, miss: 0 });
      for (const x of [hb, c]) { x.n++; if (match) x.match++; else if (stronger) x.stronger++; else x.miss++; }
    }
    if (has && !match) {
      off[p.substate!] = (off[p.substate!] ?? 0) + 1;
      // v6（#2175）: 見張りの葉（札@駅・書き手ごと・足す行の置き場の数）
      const e = (offAt[`${p.substate}@${p.node ?? "-"}`] ??= { n: 0, takeuchi: 0, employee: 0, none: 0, unwatched: 0, addAt: 0 });
      e.n++; e[kind]++; if (add) e.addAt++;
    }
    if (!p.node) { branchOnly++; continue; }
    const s = (st[p.node] ??= { c: cell(), w: byW() });
    bump(s.c); bump(s.w[kind]);
  }
  const byStation: Record<string, SubRateStation> = {};
  for (const [k, v] of Object.entries(st).sort((a, b) => b[1].c.n - a[1].c.n || a[0].localeCompare(b[0]))) {
    byStation[k] = { ...fin(v.c), home: stationSubHomeOf(k, shape), byWriter: finW(v.w) };
  }
  const offStation = Object.fromEntries(Object.entries(off).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
  const offStationAt = Object.fromEntries(Object.entries(offAt).sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0])));
  const byNode = Object.fromEntries(Object.entries(oomBy).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
  const homeBranch: HomeBranchRate = { ...hb, missPct: pct(hb.miss, hb.n), strongerPct: pct(hb.stronger, hb.n), bySub: Object.fromEntries(Object.entries(hbBy).sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]))) };
  return { version: DIGEST_SUBSTATE_VERSION, noAr, branchOnly, total: fin(total), byWriter: finW(w), byStation, offStation, offStationAt, outOfMap: { ...fin(oom), byNode }, homeBranch };
}

/** 朝の頁・係の1行（数と駅の id だけ） */
export function substateRateLineOf(r: SubRate, windowDays = DIGEST_SUBSTATE_WINDOW_DAYS): string {
  const t = r.total, e = r.byWriter.employee, k = r.byWriter.takeuchi;
  const homes = (kind: SubHomeKind) => Object.entries(r.byStation).filter(([, s]) => s.home === kind).map(([id]) => id);
  const net = Object.entries(r.byStation).filter(([, s]) => s.home === "net");
  const netN = net.reduce((a, [, s]) => a + s.n, 0), netM = net.reduce((a, [, s]) => a + s.atMatch, 0);
  const tbl = homes("table_only"), none = homes("none"), todo = homes("todo");
  const o = r.outOfMap;
  const offTop = Object.entries(r.offStationAt ?? {}).slice(0, 3).map(([k, e]) => `${k} ${e.n}（竹内さん ${e.takeuchi}・従業員 ${e.employee}）`).join("・");
  return [
    `判断書の細かい状態（${windowDays}日・判断 ${t.n}）: 入る ${t.withSub}（${t.subPct ?? "-"}%）・駅か分かれ道と合う ${t.atMatch}（${t.atMatchPct ?? "-"}%）・隣の駅 ${t.alsoAt}（うち本番の段で合う側 ${t.alsoCounted}）・合わないうち葉の入る所にはある ${t.leafOnly}・足す置き場（#2175 ③-3 (a)）${t.addAt}（うち本番の段で合う側 ${t.addCounted}＝覆いが増えた分）`,
    // v6（#2175）: 見張りの葉の上位3つ（札@駅・竹内さんと従業員の数）
    offTop ? `置き場の外の上位 ${offTop}` : "",
    `従業員 ${e.atMatch}/${e.n}（${e.atMatchPct ?? "-"}%）・竹内さん ${k.atMatch}/${k.n}（${k.atMatchPct ?? "-"}%）`,
    `網で出る置き場のある駅で合う ${netM}/${netN}（${pct(netM, netN) ?? "-"}%）`,
    // v5（#2108 案3）: 強い分かれ道が先は線の数の外だが、毎朝必ず別の数で出す（統括役「見張りをごまかさないため」）
    `家が分かれ道の状態 ${r.homeBranch.n}: 合わない ${r.homeBranch.miss}（${r.homeBranch.missPct ?? "-"}%）・強い分かれ道が先 ${r.homeBranch.stronger}（線の数の外・別に数える）`,
    o.n ? `申込の後（地図の外・分母の外）${o.n}（札あり ${o.withSub}）` : "",
    tbl.length ? `置き場が表の札だけの駅 ${tbl.join("・")}` : "",
    todo.length ? `作る行の駅 ${todo.join("・")}` : "",
    none.length ? `🔴 置き場も訳も無い駅 ${none.join("・")}` : "",
    r.total.unknownSub ? `🔴 辞書に無い状態 ${r.total.unknownSub}` : "",
  ].filter(Boolean).join("・");
}

/** quality_daily の source（どの台本が書いた行か） */
export const DIGEST_SUBSTATE_SOURCE = "grasp-hit-daily";
export type SubRateQualityRow = { day: string; metric: string; scope: string; value: number | null; n: number; source: string; detail: Record<string, unknown> };
/** quality_daily の行（day・metric・scope で上書き）: grasp:substate の all（駅か分かれ道と合う率）と書き手ごと（従業員・竹内さん）と、
 *  申込の後（地図の外）の別の行 grasp:substate:out_of_map（all・値は札が付いた割合・n は判断）。alsoAtStage は台本が読んだ本番の段の字（detail に残すだけ）。
 *  v4: placesCheck（substate-places.substatePlacesSummaryOf の形）を渡した時だけ、葉に無い合うの置き場の数の行 grasp:substate:places_not_in_leaves（all・値は件数・n は合うの置き場の行）。
 *  v5: 家が分かれ道の状態の合わない割合の行 grasp:substate:home_branch_miss（all・値は %・n は判断・強い分かれ道が先は detail.stronger・判断が0の日は出さない）。
 *  数が読めない（数でない）時は行を出さない（推測で 0 にしない） */
export function substateRateQualityRows(r: SubRate, day: string, windowDays = DIGEST_SUBSTATE_WINDOW_DAYS, opts: { alsoAtStage?: string | null; placesCheck?: Record<string, unknown> | null; matchAddStage?: string | null } = {}): SubRateQualityRow[] {
  const detail = (c: SubRateCell, extra: Record<string, unknown> = {}) => ({
    unit: "%", version: r.version, window_days: windowDays, with_sub: c.withSub, sub_pct: c.subPct, at_match: c.atMatch, also_at: c.alsoAt, also_counted: c.alsoCounted, leaf_only: c.leafOnly, unknown_sub: c.unknownSub,
    also_at_stage: opts.alsoAtStage ?? null, out_of_map_n: r.outOfMap.n, add_at: c.addAt, add_counted: c.addCounted, match_add_stage: opts.matchAddStage ?? null, ...extra,
  });
  const station = Object.fromEntries(Object.entries(r.byStation).map(([k, s]) => [k, {
    n: s.n, with_sub: s.withSub, at_match: s.atMatch, also_at: s.alsoAt, also_counted: s.alsoCounted, leaf_only: s.leafOnly, home: s.home, emp_n: s.byWriter.employee.n, emp_match: s.byWriter.employee.atMatch, add_at: s.addAt, add_counted: s.addCounted,
  }]));
  const out: SubRateQualityRow[] = [
    { day, metric: "grasp:substate", scope: "all", value: r.total.atMatchPct, n: r.total.n, source: DIGEST_SUBSTATE_SOURCE, detail: detail(r.total, { no_ar: r.noAr, branch_only: r.branchOnly, by_station: station, off_station: r.offStation, off_station_at: r.offStationAt, places_check: opts.placesCheck ?? null, note: "判断書 digest.ar の細かい状態が駅か分かれ道と合う率（入る率は sub_pct・合うは本番の段どおり隣の駅を含む＝also_counted・申込の後は分母の外＝out_of_map_n・#2175 ③-3 (a) の足す行の置き場で覆いが増えた分＝add_counted（段は match_add_stage）・見張りの葉＝off_station_at（札@駅・書き手ごと））" }) },
  ];
  for (const k of ["employee", "takeuchi"] as const) {
    const c = r.byWriter[k];
    if (c.n) out.push({ day, metric: "grasp:substate", scope: k, value: c.atMatchPct, n: c.n, source: DIGEST_SUBSTATE_SOURCE, detail: detail(c) });
  }
  const o = r.outOfMap;
  out.push({
    day, metric: DIGEST_SUBSTATE_OUT_OF_MAP_METRIC, scope: "all", value: o.subPct, n: o.n, source: DIGEST_SUBSTATE_SOURCE,
    detail: { unit: "%", version: r.version, window_days: windowDays, with_sub: o.withSub, at_match: o.atMatch, unknown_sub: o.unknownSub, by_node: o.byNode, note: "申込の後（地図の外＝MAP_NO_SUB_OK の駅）の判断＝竹内さんの決め「申込以降は対象外」で grasp:substate の分母から外した数（値は札が付いた割合）" },
  });
  // v5（#2108 案3）: 家が分かれ道の状態の合わない割合（判断が無い日は行を出さない＝推測で 0 にしない）。強い分かれ道が先は detail に必ず残す
  const hb = r.homeBranch;
  if (hb.n > 0) out.push({
    day, metric: DIGEST_SUBSTATE_HOME_MISS_METRIC, scope: "all", value: hb.missPct, n: hb.n, source: DIGEST_SUBSTATE_SOURCE,
    detail: { unit: "%", version: r.version, window_days: windowDays, match: hb.match, stronger: hb.stronger, stronger_pct: hb.strongerPct, miss: hb.miss, by_sub: hb.bySub, note: "家が分かれ道の状態の判断（地図の中）のうち、家の分かれ道でも合うの置き場でもなく、強い分かれ道が先でもない割合（#2108 の線の数）。強い分かれ道が先（stronger）は線の数の外で別に数える（resolveRouteBranch の強い順の写し ROUTE_BRANCH_ORDER）" },
  });
  const pc = opts.placesCheck;
  const notIn = pc ? pc.match_not_in_leaves : undefined, matchRows = pc ? pc.match : undefined;
  if (typeof notIn === "number" && Number.isFinite(notIn) && typeof matchRows === "number" && Number.isFinite(matchRows)) {
    out.push({
      day, metric: DIGEST_SUBSTATE_PLACES_METRIC, scope: "all", value: notIn, n: matchRows, source: DIGEST_SUBSTATE_SOURCE,
      detail: { unit: "件", version: r.version, at: Array.isArray(pc!.match_not_in_leaves_at) ? pc!.match_not_in_leaves_at : [], red: pc!.red === true, note: "判断書の合うの置き場（substate-places の match の列）のうち、その状態の葉（strategy-table の STRATEGY_SUBSTATE_LEAF の葉の駅と分かれ道）に入らない数＝0 が線（#2081 ③・コードの表だけ）" },
    });
  }
  return out;
}
