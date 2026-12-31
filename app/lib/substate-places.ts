// app/lib/substate-places.ts — 駅の中の細かい状態が「家（SUBSTATES の at）のほかにどの駅で起きるか」の正本（表は1つ・行＝状態×置き場・列＝読み手）（純関数・DB/LLM なし・実行時の import なし）
//
// 2026-12-30 作業員W2（台帳 #2081 ■3 の決め ②・#2090 を広げる形・統括役の書面の OK「状態×駅 → 葉の正本を1つにする」）
//   統括役（そのまま）: 「②OK: 「状態×駅 → 葉」の正本を1つにする書面を先に書いてください（決まり8 の4点・#2090 を広げる形）。書く事: 4つの入れ物
//     （SUBSTATES.at・route-record の ALSO_AT・材料の ALSO_AT・葉の stations）それぞれの役目、食い違いの数、1つにした後に誰が何を読むか。」
//   見つけ（12/30 0時台の数え・コードの表だけ）: 同じ名の表 SUBSTATE_ALSO_AT が2つ（route-record＝判断書の「合う」・本番の段 all／apply-route-substate＝材料の候補・本番 off）
//     あり、10 状態で中身が違った（材料だけ 4 か所・合うだけ 15 か所・同じ 2 か所）。点検の2つ（map-check・backdata-check の FINE_PLACES）は材料の表を読み、本番の「合う」と別の所を見ていた。
//
// ── 理解の書面（決まり8 の4点）──
//   ① 形: 順に行う手ではない。「状態がどの駅（分かれ道）で起きるか」という1つの事実を、読み手（判断書の合う・材料の候補・葉・点検）が読む形。
//      状態そのものは駅の中の分かれ道で、どれも駅の次の一手か申込に合流する（apply-route-substate の 12/28 の書面と同じ）。
//   ② 前提: 入口は判断書の札（お客様の文の網・駅を見ない）と地図の駅。出口は 判断書の at_match（本番・ROUTE_SUBSTATE_ALSO_AT）・材料の候補（本番 off・SUBSTATE_MULTI_STATION）・
//      葉（作戦の表・本番 off）・点検（map-check・FINE_PLACES・朝の数え）。例外: 申込の後（applying・won）は地図の外（統括役 12/29 23時台の決め ①）。
//      家が分かれ道の状態が4つ（brought_property・considering・condition_change・screening_concern）。表の札だけの状態はブレインの材料に出さない（11/12 の凍結）。
//   ③ 入れ物: 2つの表を別々に手で書いていた＝どの置き場をどの読み手が使うかが表に無かった → この表を正本にし、行ごとに読み手の列（match・material）を持たせる。
//      家（SUBSTATES.at）は動かさない（凍結のファイル）。材料の表（apply-route-substate の SUBSTATE_ALSO_AT）も凍結の間は手で書いたまま残し、
//      この表の material の列と同じ事を試験（substate-places.test.ts）と朝の数え（grasp-hit-daily の detail.places_check）で止める。
//   ④ 言い直し（私の言い直し・竹内さんの言葉で確かめたのではない）: 状態がどの駅で起きるかの事実を1か所に置き、本番の判断・材料・葉・点検が同じ事実を読む。
//      食い違いは自己点検（substatePlacesCheckOf）で数え、0 になるまで閉じない（KB e1b48e32）。申込以降は対象外（KB 11265fa3）。
//
// ── 読み手（本番の答えは変えない）──
//   route-record.SUBSTATE_ALSO_AT（判断書の合う）＝この表の match の列（中身は 12/30 までの手書きの 17 か所と1字も同じ＝試験が止める）
//   apply-route-substate.SUBSTATE_ALSO_AT（材料の候補）＝凍結の間は手書きのまま・この表の material の列と同じ事を試験が止める
//   scripts/lib/digest-substate-rate（朝の数え）＝この表の match の列（数は変わらない）・自己点検の数を detail に残す
//   map-check・backdata-check の FINE_PLACES＝今は材料の表のまま。置ける場所（SUBSTATE_PLACEABLE_ALSO_AT＝match か material）へ替えるのは、前後の数を統括役に見せて OK の後
//   葉（strategy-table の STRATEGY_SUBSTATE_LEAF・葉の stations）＝中身は今のまま。match の置き場がその状態の葉に入るかを自己点検で数えるだけ（入らない所は ③ の後で直す）
//   ③（2026-12-30 作業員W2・統括役 OK・書面の4点）: 葉に無い合うの置き場 4（brought_vacancy@pickup・viewing_dates@viewing_scheduled・cost_over_budget@proposing・
//      cost_installment@proposing）を葉の表の側で 0 にした（STRATEGY_SUBSTATE_LEAF に3つ・va_slots の駅に1つ・この表は変えない）。0 を保つため (b) も赤に入れた。
//      材料の列の置き場は (b) の外（材料だけの apply_screening_worry@hearing・@inquiry の2つは葉に無いが、決め 12/02 で選ぶ所＝台帳の別の行）
//   ③-3 (a)（2026-12-31 23時台 作業員W2・台帳 #2175・統括役「ア（竹内さん本人の番で2番以上）で進めてください」「竹内さんの番は、窓でなく全部の記録（7/11〜）で
//      数え直してください」「書き手への字が1字も変わらない事は、単体の試験で止めてください…記録だけの直しなので、対の試験は積みません」）:
//      判断書の「合う」に足す行（列 matchAdd）を、スイッチ SUBSTATE_MATCH_ADD（既定 off・段で読む・ROUTE_SUBSTATE_ALSO_AT の入れ子）の時だけ足す。今の match・material・either の列は1字も変えない。
//      線（11/27 #804 と同じ）: 竹内さん本人の番で、全部の記録（conductor_turn_vectors の writer takeuchi・7/11〜・札は表の正本＝LLM の札と網 v2）に2番以上。
//        従業員の番と判断書の網の札（12/31 朝の数えの置き場の外 33）だけでは足さない（地図は竹内さんの地図・KB b1c37024・P0 2e164f41）。行ごとの数は full。
//      12/31 の数え（全部の記録）: 足す 5＝apply_screening_worry@hearing 2番2会話・@inquiry 2・2・proposing_liked_one@pickup 3・3（この3つは #804 の材料の行）・
//        cost_over_budget@pickup 4・4・proposing_liked_one@viewing_arrange 7・7。
//        足さない 4: apply_screening_worry@interested（全部の記録で 1番＝線に届かない・材料の行は #804 のまま）・viewing_dates@interested 3・3 と proposing_considering@pickup 2・2
//        （線には届くが書き手に届く札＝許しの名簿 v2・v1 → 書き手の字が変わる＝対の試験が要る・問題の候補は台帳 #2175）・
//        apply_screening_worry@pickup 5・5（札が網 v2 だけ＝LLM の札 0）。01/01 0時台 統括役「イ です。網 v2 の札だけの行（審査の不安@ピックアップ 0／5）を外して5行に」
//        「「網が自分で付けた札だけで置き場を足さない」の狙いは、網が自分の札で自分の置き場を増やす輪を作らない事です。LLM の札が1つでもある行（審査の不安@ヒアリング 1／1）は
//        網だけではないので残します」＝線に LLM の札 1つ以上（SUBSTATE_MATCH_ADD_MIN_LLM）を足し、自己点検 (c) で止める。
//      書き手に届く欄（turn_aim・mid_aim・plants・phrasing・routeAimNoteForWriter・compose-brief-roles の route）は usable（許しの名簿）だけで決まる＝足す行の札は名簿の外
//        （自己点検 (c) が止める・試験 substate-match-add.test.ts が全通りで止める）。ROUTE_SUBSTATE_ALLOW=all にすると足す行も書き手に届く（その時は対の試験）。
//      葉: 足す行のうち 4 は葉（作戦の表・本番 off）に無い。段が on の時は (b) に数えて赤（葉と合うの食い違いを隠さない）＝on の前か後に葉の側の行が要る
//        （01/01 0時台 統括役: 朝の段上げで on にしない・葉の側の行は統括役が昼に候補を読んで決める）。
//      理解の書面（決まり8 の4点）: ① 形＝順の手でも分かれ道でもない・1つの事実の表に行を足すだけ（状態は駅の中の分かれ道で駅の次の一手か申込に合流＝今のまま）
//        ② 前提＝入口は判断書の札と地図の駅・出口は判断書の at_match（記録）・brain-core の印 substate_also_at（記録）・朝の数え（覆い）。例外: 隣の駅 off は足さない（入れ子）・申込の後は地図の外
//        ③ 入れ物＝この表に列 matchAdd と数 full を足す（今の列ではスイッチで足す置き場を表せない）④ 言い直し（私の言い直し）＝「竹内さん本人の番で全部の記録に2番以上出た置き場だけを、
//        スイッチが on の時だけ判断書の合うに足す。書き手に届く札と、従業員の番・網の札だけの置き場は足さない」
//      深く考える（8b）: 層＝判断の記録（書き手の前）・本番 DB を読んだ（grasp:substate 12/31 の 105・72・33・conductor_turn_vectors の竹内さん 1,582 番・段 ROUTE_SUBSTATE_ALSO_AT all・
//        SUBSTATE_MULTI_STATION は本番の組に無い＝off）・時計＝朝の窓 14日 と 置き場の線の全部の記録（7/11〜）・見送りの門＝usable・地図の外・入れ子・
//        枠の id＝SUBSTATE_MATCH_ADD・FLOW_PLACEMENT map_pos・印 substate_also_at・連鎖＝足す行→at_match→印→朝の数え（覆い add_counted）→見張りの葉（札@駅・書き手ごと off_station_at）
//
// ⚠ 実行時の import を持たない（route-record が本番で読む・循環と重さを足さない）。点検に要る表は呼ぶ側が渡す（substatePlacesCheckOf の入力）。

/** 状態 × 家のほかの置き場 */
export type SubstatePlaceRow = {
  /** 状態の id（apply-route-substate の SUBSTATES の id） */
  id: string;
  /** 家（at）のほかの置き場（地図の駅の id） */
  place: string;
  /** 判断書の「合う」に入れる（route-record.substateAtMatch・ROUTE_SUBSTATE_ALSO_AT=on の時） */
  match: boolean;
  /** ブレインの材料の候補に出す（apply-route-substate.substatesFor・SUBSTATE_MULTI_STATION=on の時） */
  material: boolean;
  /** 竹内さん本人の番で、その状態がこの置き場で出た数（数えた時の数・行ごとの数が残っていない物は null＝推測で埋めない） */
  n: number | null;
  /** 足した訳（どの数え・台帳） */
  why: string;
  /** 2026-12-31 #2175 ③-3 (a): 判断書の「合う」に足す行（スイッチ SUBSTATE_MATCH_ADD=on・入れ子 ROUTE_SUBSTATE_ALSO_AT=on の時だけ・route-record.substateAtMatch）。match と一緒には付けない */
  matchAdd?: boolean;
  /** 2026-12-31 #2175: 全部の記録（conductor_turn_vectors の竹内さん本人の番・7/11〜）でこの状態がこの置き場で出た番・会話の数と札の出どころ（LLM・網 v2）＝足す行の線の数 */
  full?: { turns: number; convs: number; llm: number; net: number };
};

const W619 = "#619 作業員M 11/23（竹内さん本人の番 262・状態の at と駅の食い違い 2版 34→14・1版 48→37）";
const W619_NEXT = `${W619}: 同じ状態が隣の駅でも出る（行ごとの数は残っていない）`;
const W619_BRANCH = `${W619}: 家が分かれ道の状態は、その分かれ道が開く駅でも合う`;
const W804 = "#804 作業員A 11/27（照らしの json 60日・竹内さん本人の番で2番以上出た駅だけ足した）";
const W2175 = "#2175 ③-3 (a) 作業員W2 12/31（全部の記録＝conductor_turn_vectors の竹内さん本人の番 7/11〜・2番以上・判断書の合うにスイッチ SUBSTATE_MATCH_ADD で足す）";

/** 正本の表。並びは読み手の表の並び（match の列は route-record の手書きの並びと同じ・材料だけの行は後ろ） */
export const SUBSTATE_PLACES: readonly SubstatePlaceRow[] = Object.freeze([
  { id: "hearing_many_conditions", place: "inquiry", match: true, material: false, n: null, why: `${W619}: 条件が多い＝問い合わせ・ピックアップでも出る` },
  { id: "hearing_many_conditions", place: "pickup", match: true, material: false, n: null, why: `${W619}: 条件が多い＝問い合わせ・ピックアップでも出る` },
  { id: "proposing_considering", place: "proposing", match: true, material: true, n: 3, why: `${W619_BRANCH}（検討します＝提案中・気に入った・見積の後）・${W804}: 検討しますが提案中 3` },
  { id: "proposing_considering", place: "interested", match: true, material: false, n: null, why: `${W619_BRANCH}（検討します＝提案中・気に入った・見積の後）` },
  { id: "proposing_considering", place: "estimate", match: true, material: false, n: null, why: `${W619_BRANCH}（検討します＝提案中・気に入った・見積の後）` },
  { id: "proposing_liked_one", place: "proposing", match: true, material: true, n: 2, why: `${W619_NEXT}・${W804}: 1件に好意が提案中 2` },
  { id: "proposing_mismatch", place: "proposing", match: true, material: false, n: null, why: W619_BRANCH },
  { id: "proposing_mismatch", place: "pickup", match: true, material: false, n: null, why: W619_BRANCH },
  { id: "brought_vacancy", place: "pickup", match: true, material: false, n: null, why: W619_BRANCH },
  { id: "brought_vacancy", place: "proposing", match: true, material: false, n: null, why: W619_BRANCH },
  { id: "viewing_dates", place: "viewing_scheduled", match: true, material: false, n: null, why: W619_NEXT },
  { id: "proposing_detail_question", place: "estimate", match: true, material: false, n: null, why: W619_NEXT },
  { id: "proposing_detail_question", place: "interested", match: true, material: false, n: null, why: W619_NEXT },
  { id: "cost_over_budget", place: "proposing", match: true, material: false, n: null, why: W619_NEXT },
  { id: "cost_over_budget", place: "interested", match: true, material: false, n: null, why: W619_NEXT },
  { id: "cost_installment", place: "proposing", match: true, material: false, n: null, why: W619_NEXT },
  { id: "cost_installment", place: "interested", match: true, material: false, n: null, why: W619_NEXT },
  // 材料の候補だけ（#804・判断書の合うには入れていない）
  { id: "apply_screening_worry", place: "hearing", match: false, material: true, n: 7, why: `${W804}: 審査の不安がヒアリング 7・${W2175}: 2番 2会話`, matchAdd: true, full: { turns: 2, convs: 2, llm: 1, net: 1 } },
  { id: "apply_screening_worry", place: "inquiry", match: false, material: true, n: 2, why: `${W804}: 審査の不安が問い合わせ 2・${W2175}: 2番 2会話`, matchAdd: true, full: { turns: 2, convs: 2, llm: 2, net: 0 } },
  // #2175: apply_screening_worry@interested は全部の記録で 1番 1会話（札は網 v2）＝線に届かないので足す行にしない（材料の行は #804 のまま）
  { id: "apply_screening_worry", place: "interested", match: false, material: true, n: 2, why: `${W804}: 審査の不安が気に入った 2` },
  { id: "proposing_liked_one", place: "pickup", match: false, material: true, n: 2, why: `${W804}: 1件に好意がピックアップ 2・${W2175}: 3番 3会話`, matchAdd: true, full: { turns: 3, convs: 3, llm: 2, net: 1 } },
  // 足す行だけ（#2175 ③-3 (a)・判断書の合うにスイッチで足す・材料の候補には出さない）。足さない 2（viewing_dates@interested・proposing_considering@pickup）は書き手に届く札＝対の試験の後
  { id: "cost_over_budget", place: "pickup", match: false, material: false, n: 4, why: `${W2175}: 4番 4会話（札は LLM 4）`, matchAdd: true, full: { turns: 4, convs: 4, llm: 4, net: 0 } },
  // #2175 イ（01/01 0時台 統括役）: apply_screening_worry@pickup は全部の記録で 5番 5会話だが札は網 v2 だけ（LLM 0・net 5）＝網が自分の札で自分の置き場を増やす輪を作らない＝足す行にしない
  { id: "proposing_liked_one", place: "viewing_arrange", match: false, material: false, n: 7, why: `${W2175}: 7番 7会話（札は LLM 7）`, matchAdd: true, full: { turns: 7, convs: 7, llm: 7, net: 0 } },
].map((r) => Object.freeze(r.full ? { ...r, full: Object.freeze({ ...r.full }) } : r)));

export type SubstatePlaceColumn = "match" | "material" | "either" | "match_add";
/** 列から「状態 → 家のほかの置き場」を作る（並びは表の並び・either＝match か material のどちらか・match_add＝match か足す行＝#2175 のスイッチ on の時の合う） */
export function substateAlsoAtOf(col: SubstatePlaceColumn, rows: readonly SubstatePlaceRow[] = SUBSTATE_PLACES): Readonly<Record<string, readonly string[]>> {
  const out: Record<string, string[]> = {};
  for (const r of rows) {
    const on = col === "either" ? r.match || r.material : col === "match_add" ? r.match || r.matchAdd === true : r[col];
    if (!on) continue;
    const xs = (out[r.id] ??= []);
    if (!xs.includes(r.place)) xs.push(r.place);
  }
  for (const k of Object.keys(out)) Object.freeze(out[k]);
  return Object.freeze(out);
}
/** 判断書の「合う」の置き場（route-record.SUBSTATE_ALSO_AT はこれ） */
export const SUBSTATE_MATCH_ALSO_AT: Readonly<Record<string, readonly string[]>> = substateAlsoAtOf("match");
/** 材料の候補の置き場（凍結の間は apply-route-substate の手書きの表と同じ事を試験が止める） */
export const SUBSTATE_MATERIAL_ALSO_AT: Readonly<Record<string, readonly string[]>> = substateAlsoAtOf("material");
/** 置ける場所（家のほか・match か material）。map-check・FINE_PLACES を替える時に読む（替えるのは前後の数を見せて OK の後） */
export const SUBSTATE_PLACEABLE_ALSO_AT: Readonly<Record<string, readonly string[]>> = substateAlsoAtOf("either");
/** 2026-12-31 #2175 ③-3 (a): スイッチ SUBSTATE_MATCH_ADD=on の時の判断書の「合う」の置き場（match の列＋足す行・route-record.SUBSTATE_ALSO_AT_ADD はこれ） */
export const SUBSTATE_MATCH_ADD_ALSO_AT: Readonly<Record<string, readonly string[]>> = substateAlsoAtOf("match_add");
/** 2026-12-31 #2175: 足す行の線（11/27 #804 と同じ＝竹内さん本人の番で2番以上・1番だけの物は足さない＝揺れを置き場にしない） */
export const SUBSTATE_MATCH_ADD_MIN_TURNS = 2;
/** 2027-01-01 #2175 イ（統括役 01/01 0時台「網が自分で付けた札だけで置き場を足さない」の狙いは、網が自分の札で自分の置き場を増やす輪を作らない事）:
 *  足す行の札のうち LLM の付け直しの札が1つ以上（網 v2 の札だけの行は足さない・LLM の札が1つでもあれば網だけではない） */
export const SUBSTATE_MATCH_ADD_MIN_LLM = 1;

// ─── 自己点検（純関数・表は呼ぶ側が渡す）─────────────────────────────
export type SubstatePlacesLeaf = { id: string; stations: readonly string[]; branches?: readonly string[] };
export type SubstatePlacesCheckIn = {
  /** 状態と家（apply-route-substate の SUBSTATES） */
  substates: ReadonlyArray<{ id: string; at: string }>;
  /** 表の札だけの状態（SUBSTATE_TABLE_ONLY＝材料に出さない） */
  tableOnly: ReadonlySet<string>;
  /** 判断書の合うの表（route-record の SUBSTATE_ALSO_AT） */
  matchTable: Readonly<Record<string, readonly string[]>>;
  /** 材料の候補の表（apply-route-substate の SUBSTATE_ALSO_AT・凍結の間は手書き） */
  materialTable: Readonly<Record<string, readonly string[]>>;
  /** 状態 → 葉の id（strategy-table の STRATEGY_SUBSTATE_LEAF） */
  leafTable: Readonly<Record<string, readonly string[]>>;
  /** 葉（strategy-table の STRATEGY_LEAVES の id・stations・branches） */
  leaves: ReadonlyArray<SubstatePlacesLeaf>;
  /** 地図の駅と分かれ道の id（apply-route-map の ROUTE_NODES・ROUTE_BRANCHES の鍵） */
  mapPlaces: ReadonlySet<string>;
  /** 正本の表（既定 SUBSTATE_PLACES・試験で悪い表を渡す） */
  rows?: readonly SubstatePlaceRow[];
  /** 2026-12-31 #2175: スイッチ on の時の合うの表（route-record の SUBSTATE_ALSO_AT_ADD）。無い＝足すの列の (a) は見ない */
  matchAddTable?: Readonly<Record<string, readonly string[]>>;
  /** 2026-12-31 #2175: 本番の段で SUBSTATE_MATCH_ADD が off でない＝足す行も合うの置き場（(b) に数える＝葉に無ければ赤） */
  matchAddOn?: boolean;
  /** 2026-12-31 #2175: 書き手に届く札（route-record の許しの名簿 v1・v2 の和）。足す行の札がここにあると形の誤り（記録だけの直しでなくなる） */
  writerAllow?: ReadonlySet<string>;
};
export type SubstatePlacesCheck = {
  rows: number; match: number; material: number;
  /** (a) 読み手の表と正本の列の差（"id@置き場（表だけ）"・"id@置き場（正本だけ）"） */
  matchDiff: string[]; materialDiff: string[];
  /** (b) 合うの置き場で、その状態の葉（駅と分かれ道）のどれにも入らない所（"id@置き場"） */
  matchNotInLeaves: string[];
  /** (c) 葉の行が無い状態・家が葉に入らない状態・葉の id が無い所（"id→葉"）・どの表にも無い状態の id（"表:id"）・表の形の誤り（"id@置き場: 訳"） */
  noLeafEntry: string[]; homeNotInLeaves: string[]; missingLeafIds: string[]; danglingIds: string[]; badRows: string[];
  /** 2026-12-31 #2175: 足す行の数・(a) 足すの表（スイッチ on の時の合う）と正本の差・足す行で葉に無い所（段が on の時は matchNotInLeaves にも入る）・段が on か */
  matchAdd: number; matchAddDiff: string[]; matchAddNotInLeaves: string[]; matchAddOn: boolean;
};
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const pairsOf = (t: Readonly<Record<string, readonly string[]>>): string[] => Object.entries(t).flatMap(([id, xs]) => [...xs].map((p) => `${id}@${p}`));
function diffOf(table: Readonly<Record<string, readonly string[]>>, canon: Readonly<Record<string, readonly string[]>>): string[] {
  const a = pairsOf(table), b = pairsOf(canon);
  const sa = new Set(a), sb = new Set(b);
  return [
    ...a.filter((x) => !sb.has(x)).map((x) => `${x}（表だけ）`),
    ...b.filter((x) => !sa.has(x)).map((x) => `${x}（正本だけ）`),
    ...a.filter((x, i) => a.indexOf(x) !== i).map((x) => `${x}（表に2つ）`),
  ];
}
/** 状態 → その状態の葉の入る所（駅と分かれ道） */
export function substateLeafPlacesOf(leafTable: Readonly<Record<string, readonly string[]>>, leaves: ReadonlyArray<SubstatePlacesLeaf>): ReadonlyMap<string, ReadonlySet<string>> {
  const byId = new Map(leaves.map((l) => [l.id, l] as const));
  const out = new Map<string, ReadonlySet<string>>();
  for (const [id, ls] of Object.entries(leafTable)) {
    const s = new Set<string>();
    for (const x of ls) { const l = byId.get(x); if (!l) continue; for (const p of l.stations) s.add(p); for (const p of l.branches ?? []) s.add(p); }
    out.set(id, s);
  }
  return out;
}

/** 自己点検 (a)〜(c)（(d) 実データの「葉の駅にはあり合うに無い」番は朝の数え digest-substate-rate の leafOnly） */
export function substatePlacesCheckOf(i: SubstatePlacesCheckIn): SubstatePlacesCheck {
  const rows = i.rows ?? SUBSTATE_PLACES;
  const home = new Map(i.substates.map((s) => [s.id, s.at] as const));
  const leafPlaces = substateLeafPlacesOf(i.leafTable, i.leaves);
  const leafIds = new Set(i.leaves.map((l) => l.id));
  const badRows: string[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const k = `${r.id}@${r.place}`;
    if (seen.has(k)) badRows.push(`${k}: 同じ行が2つ`);
    seen.add(k);
    if (home.get(r.id) === r.place) badRows.push(`${k}: 家と同じ置き場`);
    if (!i.mapPlaces.has(r.place)) badRows.push(`${k}: 地図に無い置き場`);
    if (!r.match && !r.material && r.matchAdd !== true) badRows.push(`${k}: どの読み手の列も無い`);
    if (r.material && i.tableOnly.has(r.id)) badRows.push(`${k}: 表の札だけの状態に材料の列`);
    // 2026-12-31 #2175: 足す行の形（合うと両方・線に届かない・書き手に届く札・表の札だけの状態・01/01 イ: 札が網 v2 だけ）
    if (r.matchAdd === true) {
      if (r.match) badRows.push(`${k}: 合うと足すの両方`);
      if (!(r.full && Number.isInteger(r.full.turns) && r.full.turns >= SUBSTATE_MATCH_ADD_MIN_TURNS)) badRows.push(`${k}: 足す行が全部の記録で${SUBSTATE_MATCH_ADD_MIN_TURNS}番に届かない`);
      if (r.full && !(Number.isInteger(r.full.llm) && r.full.llm >= SUBSTATE_MATCH_ADD_MIN_LLM)) badRows.push(`${k}: 足す行の札が網 v2 だけ（LLM の札が${SUBSTATE_MATCH_ADD_MIN_LLM}つに届かない＝網が自分の札で置き場を増やす輪）`);
      if (i.writerAllow?.has(r.id)) badRows.push(`${k}: 足す行の札が書き手に届く（許しの名簿）`);
      if (i.tableOnly.has(r.id)) badRows.push(`${k}: 表の札だけの状態に足す行`);
    }
  }
  const danglingIds = [
    ...[...new Set(rows.map((r) => r.id))].filter((id) => !home.has(id)).map((id) => `正本:${id}`),
    ...Object.keys(i.matchTable).filter((id) => !home.has(id)).map((id) => `合う:${id}`),
    ...Object.keys(i.materialTable).filter((id) => !home.has(id)).map((id) => `材料:${id}`),
    ...Object.keys(i.leafTable).filter((id) => !home.has(id)).map((id) => `葉:${id}`),
  ];
  const noLeafEntry: string[] = [], homeNotInLeaves: string[] = [], missingLeafIds: string[] = [];
  for (const s of i.substates) {
    const ls = own(i.leafTable, s.id) ? i.leafTable[s.id] : [];
    if (!ls.length) { noLeafEntry.push(s.id); continue; }
    for (const x of ls) if (!leafIds.has(x)) missingLeafIds.push(`${s.id}→${x}`);
    if (!leafPlaces.get(s.id)?.has(s.at)) homeNotInLeaves.push(s.id);
  }
  const notInLeaf = (r: SubstatePlaceRow) => own(i.leafTable, r.id) && i.leafTable[r.id].length > 0 && !leafPlaces.get(r.id)?.has(r.place);
  // 2026-12-31 #2175: 足す行（合うの列でない物）で葉に無い所。本番の段が on の時は合うの置き場と同じに (b) に数える（葉と合うの食い違いを隠さない）
  const matchAddNotInLeaves = rows.filter((r) => r.matchAdd === true && !r.match && notInLeaf(r)).map((r) => `${r.id}@${r.place}`);
  const matchAddOn = i.matchAddOn === true;
  const matchNotInLeaves = [...rows.filter((r) => r.match && notInLeaf(r)).map((r) => `${r.id}@${r.place}`), ...(matchAddOn ? matchAddNotInLeaves : [])];
  return {
    rows: rows.length, match: rows.filter((r) => r.match).length, material: rows.filter((r) => r.material).length,
    matchDiff: diffOf(i.matchTable, substateAlsoAtOf("match", rows)), materialDiff: diffOf(i.materialTable, substateAlsoAtOf("material", rows)),
    matchNotInLeaves, noLeafEntry, homeNotInLeaves, missingLeafIds, danglingIds, badRows,
    matchAdd: rows.filter((r) => r.matchAdd === true).length, matchAddDiff: i.matchAddTable ? diffOf(i.matchAddTable, substateAlsoAtOf("match_add", rows)) : [], matchAddNotInLeaves, matchAddOn,
  };
}

/** 赤（直すまで閉じない）: (a)・(b)・(c)。(b) は ③（12/30）で 0 にした＝0 を保つため赤に入れた（③ の前は赤にせず数だけ出していた） */
export function substatePlacesRedOf(c: SubstatePlacesCheck): boolean {
  // 2026-12-31 #2175: 足すの表の差も (a) と同じに赤・足す行の葉に無いは段が on の時だけ (b)（matchNotInLeaves）で赤
  return !!(c.matchDiff.length || c.materialDiff.length || c.matchNotInLeaves.length || c.noLeafEntry.length || c.homeNotInLeaves.length || c.missingLeafIds.length || c.danglingIds.length || c.badRows.length || c.matchAddDiff.length);
}
/** 朝の頁・係の1行（数と id だけ） */
export function substatePlacesLineOf(c: SubstatePlacesCheck): string {
  const list = (xs: string[]) => (xs.length ? `（${xs.slice(0, 6).join("・")}${xs.length > 6 ? `・ほか ${xs.length - 6}` : ""}）` : "");
  return [
    `${substatePlacesRedOf(c) ? "🔴 " : ""}状態の置き場の正本（substate-places）: 行 ${c.rows}（合う ${c.match}・材料 ${c.material}・足す ${c.matchAdd}）`,
    `表と正本の差 合う ${c.matchDiff.length}${list(c.matchDiff)}・材料 ${c.materialDiff.length}${list(c.materialDiff)}・足す ${c.matchAddDiff.length}${list(c.matchAddDiff)}`,
    `合うの置き場で葉に無い ${c.matchNotInLeaves.length}${list(c.matchNotInLeaves)}`,
    `足す行（SUBSTATE_MATCH_ADD・${c.matchAddOn ? "on＝合うの葉に無いにも数える" : "off"}）で葉に無い ${c.matchAddNotInLeaves.length}${list(c.matchAddNotInLeaves)}`,
    `葉の行が無い ${c.noLeafEntry.length}${list(c.noLeafEntry)}・家が葉に無い ${c.homeNotInLeaves.length}${list(c.homeNotInLeaves)}・葉の id が無い ${c.missingLeafIds.length}${list(c.missingLeafIds)}・どの表にも無い id ${c.danglingIds.length}${list(c.danglingIds)}・表の形の誤り ${c.badRows.length}${list(c.badRows)}`,
  ].join("・");
}
/** 朝の数えの detail に残す形（数と id だけ） */
export function substatePlacesSummaryOf(c: SubstatePlacesCheck): Record<string, unknown> {
  return {
    rows: c.rows, match: c.match, material: c.material, red: substatePlacesRedOf(c),
    match_diff: c.matchDiff.length, material_diff: c.materialDiff.length,
    match_not_in_leaves: c.matchNotInLeaves.length, match_not_in_leaves_at: c.matchNotInLeaves,
    no_leaf_entry: c.noLeafEntry.length, home_not_in_leaves: c.homeNotInLeaves.length, missing_leaf_ids: c.missingLeafIds.length,
    dangling_ids: c.danglingIds.length, bad_rows: c.badRows.length,
    match_add: c.matchAdd, match_add_diff: c.matchAddDiff.length, match_add_not_in_leaves: c.matchAddNotInLeaves.length, match_add_not_in_leaves_at: c.matchAddNotInLeaves, match_add_on: c.matchAddOn,
  };
}
