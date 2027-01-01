// scripts/lib/backdata-check.ts — バックデータの毎朝の点検（backdata:* を quality_daily に・台帳 #1764 ②・純関数・LLM 0・DB 0・本文なし）
//
// 2026-12-26 作業員W2（竹内さん 12/26 0時「根本的な部分をちゃんと磨いて、改善していくっていう仕組みと土台を整える」・統括役 12/26 0時台の頼み 2）:
//   理解の書面 ① 形: 順に行う手（埋まり → 鮮度 → 正しさ を数えて quality_daily の行にする）。落ちた時の赤は流れの点検（improve-flow-bottlenecks）が読む。
//   ② 前提: 入口は表の行（鍵・時刻・地図と結末の列）と、竹内さんの全部の記録の表（full-record の turns・会話は頭8字）と deal_outcomes。
//      例外: 記録の表が無い日（埋まりの分母が無い＝coverage を書かない）・表が空（全部 0）・台帳の無い会話（結末の食い違いは数えない）。
//   ③ 入れ物: quality_daily（day・metric・scope・value・n・source・detail）。割合は 0〜100（detail.unit）・数は数。
//   ④ 言い直し: 「竹内さんの番がどれだけ表に入り、列がどれだけ埋まり、いつ埋めたか、結末と地図が台帳と食い違っていないかを毎朝数える」。
//   届き（ブレインに届いた割合）・使う・反映は W1 の #1770 の関数を使う（ここでは数えない）。
//
// 2026-12-26 03時台 作業員W2（台帳 #1736 の見張り・柱1）: AIX の番のボタン＋ピッカーの鍵（aix_pickers・#1736 の turn-pickers が作り、埋める台本が写す）を数える
//   backdata:aix_pickers:keyed を足した。それまで見えたのは backdata:fill:aix_pickers（全部の行のうち列がある割合＝返信の番も分母に入り、鎖が止まっても動きが小さい）だけ。
//   理解の書面 ① 形: 順に行う手（埋まり → 鮮度 → 正しさ → 把握 の次に1つ）。赤は backdata-red.ts の分かれ道に2つ足すだけ。
//   ② 前提: 分母は AIX の番（act_kind が aix か both）から、picker_choices の最初より前（none_before＝値を持てない）と、ボタンの分からない番（no_row＝aix:unknown）を除いた番。
//      つながらない＝列が空（写しの turn-pickers に番が無い）か、押した記録が窓に無い（row_missing）か種類が違う（type_mismatch）。空（empty）＝押した記録はあるが主のピッカーの値が無い。
//      例外: AIX の番が無い（分母 0）＝行は書くが赤にしない。
//   ③ 入れ物: quality_daily の1行（value＝鍵がある割合・n＝分母・detail に内訳）。流れの点検は backdata:% を全部読むので読む側は直さない。
//   ④ 言い直し: 「AIX の番のうちボタン＋ピッカーの鍵が付いた割合を毎朝数え、つながらない番が増えたら（鎖が止まった）・鍵の割合が落ちたら（押した記録に値が残らない）赤」。
//
// 2026-12-26 昼 作業員W2（台帳 #745「…＋2手先の当たりの物差し」・統括役 12/26 08:3x「#878 の direction_detail（申込までの残り・2手先3手先の駅）につなぐ」）:
//   表の版 @5 の direction_detail.plan（その番の時点の逆算の計画）と later（実際に変わった駅）を数える backdata:plan:filled・backdata:plan:hit2 を足した。
//   理解の書面 ① 形: 順に行う手（埋まり → … → ピッカー の次に1つ）。赤は backdata-red.ts の分かれ道に1つ（今の版の行で計画が埋まらない）。
//   ② 前提: 埋まりの分母は今の版（@5）で埋めた行のうち、駅が申込の手前の本線で分かれ道でない行（材料も brain-core でこの番だけ作る）。古い版の行は分母に入れない
//      （埋め直す前の朝に赤にしない）。2手先の当たりは版を問わず plan と later のある行の全部（毎晩の route:backplan_thick_hit2 と同じ thickHitsOf・
//      照らしの json の60日でなく表の全部・申込準備と申込は同じ「申込へ」）。例外: 分母 0 の日は当たりの行を書かない（0% と読ませない）。
//   ③ 入れ物: quality_daily の2行（value・n・detail に1手先・3駅のどれか・道ごと）。流れの点検は backdata:% を全部読むので読む側は直さない。
//   ④ 言い直し: 「材料と同じ逆算の計画が竹内さんの番の表に入っているか、その2手先が竹内さんの会話で当たったかを毎朝数える」。
//
// 2026-12-27 作業員W2（台帳 #1941・柱1・竹内さん 12/27 16時台「ちゃんと初回の問い合わせから完了までで流れで整備せなあかん／流れちゃんと入れていないと今の状況も把握する力弱くなる」・
//   KB 6b7250db・統括役 12/27 17時台の OK「案1 の物差し（backdata:flow:*）は今夜の束に」）: 流れの物差し backdata:flow:* を足した（flowCheckOf・純関数・LLM 0・DB 0）。
//   それまでの backdata:coverage は表全体の最初と最後で前・中・後に分けるだけで、申込の後の番・決まりで外した番（書き手が確かでない・追客・ほかの人の後）と
//   本当の穴（作り漏れ）を分けず、会話ごとの切れ目も数えなかった（12/26 朝の 56% の無い番 959 のうち、申込の後 258・6/28 より前の癖の書き手 236 は穴でない）。
//   理解の書面 ① 形: 流れそのものは一列の手ではなく、申込までの地図の上の道のり（本線＋分かれ道＋合流＋繰り返し）。ここで数えるのは、会話ごとに時刻で並べた
//      対象の番の並びと、その並びの穴。数え方は順に行う手（番を種類に分ける → 表にあるか → 会話ごとに切れ目と全部あるか → 鍵（駅と細かい状態））。
//   ② 前提: 入口は最初の問い合わせ・出口は申込（申込の後 post_apply・時候の挨拶は数えない）。表の最初の番より前の番は数えない（before_table に数だけ）。
//      例外: 記録に scope の欄が無い古い形の日・表が空の日は null（行を書かない）／joined・writerSrc の欄が無い番は unknown（作り漏れにしない）／
//      最初の行より前と最後の行より後の無い番は端（切れ目に数えない）／ほかのスタッフが受け持った区間は記録に竹内さんの番が無い（切れ目にならない）。
//   ③ 入れ物: quality_daily の7行（turns・rule_coverage・conv_complete・apply_complete・breaks・breaks:build_miss・key_full）。赤は backdata-red.ts の分かれ道に2つ
//      （rule_coverage 95% 未満・作り漏れの切れ目が前の日より増えた）。breaks:build_miss は赤の比べに前の日の数が要るので1行に分けた（prev は value だけを持つ）。
//      流れの点検は backdata:% を全部読むので読む側は直さない（improve-flow-bottlenecks の行に結ぶのは次・統括役 12/27）。
//   ④ 言い直し: 「お客様ごとに、最初の問い合わせから申込までの竹内さんの番がどれだけ切れ目なく表にあるか、無い番は決まりで外した物か本当の穴かを毎朝数える」。
//   番の種類の順は作る側（app/lib/conductor-turn-vectors-server.ts）の門の順: ①書き手が確か（SURE_WRITER_SOURCES＝guide-measure の DEVICE_WRITER_SOURCES と manual・表の行は全部この出所＝12/28 の数え: device 1,453・manual 124・group_speaker 1）
//      → ②お客様の発言の直後（joined first）。追客（followup）とほかの人の後（after_other）は作る門「お客様の発言への一手だけ」で外す（統括役 12/27: (i) まず数えるだけ）。
//
// 2026-12-28 作業員W2（台帳 #1941 ⑧・柱1・竹内さん 12/27 16時台「ちゃんと初回の問い合わせから完了までで流れで整備せなあかん／流れちゃんと入れていないと今の状況も
//   把握する力弱くなる」・統括役 12/27 23時台の OK「⑧ の物差しのコードも OK です（純関数＋試験・backdata:flow:* の隣・4行の形のとおり）」）: 道のりの物差し
//   backdata:flow:paths:* の4行を足した（flowPathsOf・純関数・LLM 0・DB の読みは増えない）。それまでの backdata:flow:* は「番が表にあるか（穴・切れ目）」だけで、
//   会話ごとにどの駅をどの順で通ったか・何通りに分かれて合流するか・記録の申込まで届いたか・細かい状態の置けない場所がいくつ残るかは数えていなかった
//   （12/28 0時の表 1,449行・280会話: 駅の並び 133通り・駅/分かれ道:細かい状態の並び 200通り・記録の申込まで 91会話・細かい状態の置けない場所 17/29）。
//   理解の書面 ① 形: 道のりは一列の手ではなく、地図の上の並び（本線＋分かれ道＋合流＋繰り返し）。数え方は順に行う手（会話ごとに時刻の順に並べる →
//      同じ回の中の続きの同じ駅は1つ → 回が変わる所に「|」→ 同じ並びの会話は1つの道に合流させて数える → 記録の申込との前後 → 地図の場所の一覧と照らす）。
//   ② 前提: 入口は表の行（会話・時刻・駅・分かれ道・細かい状態・回・向き）と deal_outcomes（表の会話だけ・毎朝もう読んでいる）。出口は記録の申込→成約
//      （flowLineRecordsOf＝⑦ の流れの線と同じ記録の取り方・outcome_events だけの申込は 12/28 0時で 0会話＝読みは足さない）。
//      例外: 回が2つ以上（18会話・回の境を跨いで縮めない・戻りにも移りにも数えない）／申込が内覧より前（記録で数える・地図の順で並べ替えない・内覧の駅を求めない）／
//      ほかの人の区間（表に行が無い＝道に何も足さない・ほかの会話の行は混ぜない）／駅の無い行（申込以降 286・それ以外 18＝道に入れずに数える・
//      駅が無いのに細かい状態がある 88 も数える）／地図に無い駅・分かれ道・一覧に無い状態（入れずに数える）／時刻の読めない行／表が空の日（null＝行を書かない）。
//   ③ 入れ物: quality_daily の4行（paths:station・paths:fine・paths:to_apply・paths:places_no_fine）。記録の表（full-record）が無い日も書く（表の行だけで数える）。
//      赤は足さない（線は places_no_fine の 17 → 0・#1957）。detail は駅・分かれ道・状態の id と数だけ（本文・名前なし）。
//   ④ 言い直し: 「お客様ごとに、最初の問い合わせから申込・成約まで地図のどの場所をどの順で通ったか、何通りの道があり、どこから申込に合流し、
//      細かい状態の置けない場所がいくつ残っているかを毎朝数える」。
//
// 2026-12-28 作業員W2（台帳 #1966 ⓪-0・統括役 12/28 2時台「⓪-0 物差しを先に作る（LLM 0）: backdata-check に map の行を足す」・KB 45d76c58・11265fa3・87b038bd）:
//   地図の枝とステータスの物差し backdata:map:* の12行を足した（数え方 scripts/lib/map-check.ts・赤の線 scripts/lib/map-red.ts・流れの点検の行 map_branches）。
//   ここは数えた物を日・出どころ付きの行にするだけ（形・前提・入れ物・言い直しは map-check.ts の頭の注）。記録の番に駅（station）も渡す＝ゴールの手前の番を記録と比べる。
import { turnKeyMs } from "./rag-vector-compare";
import { mapCheckOf, mapMetricRows, type MapCheck } from "./map-check";
import { BACKDATA_COLS, BACKDATA_VERSION, DIRECTION_AFTER_APPLY, episodeOf, outcomeOf, tableTurnLinksOf, type BdDeal, type OutcomeStage } from "./turn-backdata";
import { planHitsOf, TURN_BACKPLAN_VERSION, type PlanHits } from "./turn-backplan";
import { MAIN_ROUTE, ROUTE_BRANCHES, ROUTE_NODES } from "../../app/lib/apply-route-map";
import { SUBSTATES, SUBSTATE_ALSO_AT } from "../../app/lib/apply-route-substate";
import { flowLineRecordsOf } from "../../app/lib/turn-flow-line";
import { DIGEST_SINCE, GRASP_DICT_VERSION } from "../../app/lib/grasp-dictionary";
import { pressCheckPasses, type NowButtonSummary, type PressCheck } from "../../app/lib/now-button";
import { DEVICE_WRITER_SOURCES } from "./guide-measure";
import { WRITER_LABEL_MISSING, WRITER_LABEL_OTHER } from "../../app/lib/conductor-turn-vectors";
import { turnRowKindOf, type A3Kind } from "./turn-row-kind";

export const BACKDATA_CHECK_SOURCE = "audit-backdata-daily";
/** 点検する列（埋めた列。grasp は 12/26 02時台に BACKDATA_COLS に入った＝重ねて足さない。重ねると backdata:fill:grasp が1回の upsert に2行＝quality_daily の書き込みが落ちる） */
export const BACKDATA_CHECK_COLS = BACKDATA_COLS;
export type BackdataCheckCol = (typeof BACKDATA_CHECK_COLS)[number];

export type CheckRow = { source_key: string; conversation_id: string; turn_at: string; outcome?: unknown; stage?: string | null; scene?: string | null; backdata_at?: string | null; backdata_src?: string | null; next_at?: string | null; outcome_stage?: string | null; route_node?: string | null } & Partial<Record<BackdataCheckCol, unknown>>;
/** 竹内さんの全部の記録の番（full-record の turns・会話は頭8字）。scope・joined・writerSrc・end は流れの物差し（#1941）だけが読む（欄の無い古い形の日は流れを書かない） */
export type OwnerTurn = {
  conv: string; at: string; scope?: string | null; joined?: string | null; writerSrc?: string | null; end?: string | null; station?: string | null;
  /** 流れの線の印（#1941 ⑦・FULL_RECORD_FLOW_LINE=on で作った記録だけ・between＝伏せの線で外したが記録ではまだ申込の前／after＝記録の申込の後）。読むのは地図のゴールの手前の数え（map-check・#1966 ⓪-4）だけ */
  flowMark?: string | null;
  /** 作り手の門の印（#1966 ⓪-4・記録 full-record-turns の turnGateMarksOf＝表の作り手と同じ関数）: docsGate＝申込の書類の門で表に入れない番・writerLabel＝送信の書き手の札（sure／missing／other・conductor-turn-vectors.writerLabelOf）。印の無い古い記録は今まで通り */
  docsGate?: boolean | null; writerLabel?: string | null;
  /** #1975 の印（記録 full-record-turns・統括役の OK 案 A）: convRow＝会話の表（conversations）に行があるか（false＝消えた会話の通・下見 fill-turn-table-gaps の no_conv と同じ線）・
   *  windowOut＝番の直前の通が作り手の読む窓（送信の前 30日・正本 conductor-turn-vectors.TURN_VECTOR_PREV_DAYS）より前。印の無い古い記録（undefined・null）は今まで通り */
  convRow?: boolean | null; windowOut?: boolean | null;
  /** 番の場面（full-record-turns の turnSceneOf＝お客様の束の文の場面・場面なしは null）と分かれ道（#1966 ③・記録の JSON の欄）。読むのは地図の枝の正本の数え（map-check）だけ。
   *  scene の欄の無い古い記録（undefined）は記録で数え直さない */
  scene?: string | null; branch?: string | null;
};
export type QualityRow = { day: string; metric: string; scope: string; value: number; n: number; source: string; detail: Record<string, unknown> };

const D = 86_400_000;
const r1 = (x: number) => Math.round(x * 10) / 10;
const pct = (a: number, b: number) => (b > 0 ? r1((100 * a) / b) : 0);
const msOf = (v: string | null | undefined): number | null => { if (!v) return null; const m = Date.parse(v); return Number.isFinite(m) ? m : null; };
const AFTER_APPLY_STAGES: ReadonlySet<string> = new Set(["applying", "screening", "application", "closed_won"]);
const PRE_APPLY_NODES: ReadonlySet<string> = new Set((MAIN_ROUTE as readonly string[]).slice(0, (MAIN_ROUTE as readonly string[]).indexOf("apply_prep")));
const VIEWED_OR_LATER: ReadonlySet<string> = new Set((MAIN_ROUTE as readonly string[]).slice((MAIN_ROUTE as readonly string[]).indexOf("viewed")));

export type BackdataCheck = {
  rows: number; filled: number; oldVersion: number; fill: Record<BackdataCheckCol, number>;
  coverage: { owner: number; inTable: number; before: number; after: number; inside: number; recordAt: string | null } | null;
  freshDays: number | null; tableLagDays: number | null;
  mismatch: { outcomeDrift: number; afterApply: number; viewedNoViewing: number; stageAfterApply: number; checked: number };
  /** その時の把握: digest が入り始めた後の番（eligible）のうち grasp がある行・今の辞書の版の行 */
  grasp: { eligible: number; filled: number; current: number };
  /** AIX の番のボタン＋ピッカーの鍵（#1736）: base＝AIX の番から none_before と no_row を除いた番。unjoined＝列が空・row_missing・type_mismatch。unknown＝鍵はあるが一覧に無い値・ボタン */
  pickers: { aixTurns: number; base: number; keyed: number; empty: number; unjoined: number; noneBefore: number; noRow: number; unknown: number };
  /** 逆算の計画（#745）: eligible＝今の版の行で駅が申込の手前の本線・分かれ道でない行・filled＝そのうち計画がある行・outlook＝間に合い方の札の数・hits＝2手先の当たり（全部の行） */
  plan: { eligible: number; filled: number; outlook: Record<string, number>; hits: PlanHits };
  /** 流れの物差し（#1941）: 記録の番に scope の欄がある日だけ（無い日・表が空の日は null） */
  flow: FlowCheck | null;
  /** 道のりの物差し（#1941 ⑧）: 表の行と deal_outcomes だけで数える（表が空の日は null） */
  paths: FlowPaths | null;
  /** 地図の枝とステータスの物差し（#1966 ⓪-0・map-check.mapCheckOf）: 表が空の日は null */
  map: MapCheck | null;
};
/** 逆算の計画の数え（純関数） */
export function planCheckOf(rows: ReadonlyArray<Pick<CheckRow, "backdata_src" | "route_node" | "route_branch" | "direction" | "direction_detail">>): BackdataCheck["plan"] {
  const planOf = (r: Pick<CheckRow, "direction_detail">) => {
    const dd = r.direction_detail && typeof r.direction_detail === "object" ? (r.direction_detail as { plan?: unknown }) : null;
    return dd?.plan && typeof dd.plan === "object" ? (dd.plan as { outlook?: unknown }) : null;
  };
  const cur = rows.filter((r) => String(r.backdata_src ?? "").startsWith(`${BACKDATA_VERSION}|`));
  // 申込以降の番（向き 申込以降）は作らない番＝分母に入れない（12/26 昼の表では申込以降の 247行は駅が空＝もともと入らない・駅が残る写しの時の守り）
  const eligible = cur.filter((r) => !!r.route_node && PRE_APPLY_NODES.has(String(r.route_node)) && !r.route_branch && String(r.direction ?? "") !== DIRECTION_AFTER_APPLY);
  const outlook: Record<string, number> = {};
  let filled = 0;
  for (const r of eligible) { const p = planOf(r); if (!p) continue; filled++; const k = String(p.outlook ?? "(空)"); outlook[k] = (outlook[k] ?? 0) + 1; }
  return { eligible: eligible.length, filled, outlook, hits: planHitsOf(rows) };
}

const AIX_ACTS: ReadonlySet<string> = new Set(["aix", "both"]);
/** AIX の番のピッカーの数え（純関数） */
export function pickerCheckOf(rows: ReadonlyArray<Pick<CheckRow, "act_kind" | "aix_pickers">>): BackdataCheck["pickers"] {
  const p = { aixTurns: 0, base: 0, keyed: 0, empty: 0, unjoined: 0, noneBefore: 0, noRow: 0, unknown: 0 };
  for (const r of rows) {
    if (!AIX_ACTS.has(String(r.act_kind ?? ""))) continue;
    p.aixTurns++;
    const v = r.aix_pickers && typeof r.aix_pickers === "object" ? (r.aix_pickers as { key?: unknown; status?: unknown }) : null;
    const st = v ? String(v.status ?? "") : "";
    if (st === "none_before") { p.noneBefore++; continue; }
    if (st === "no_row") { p.noRow++; continue; }
    p.base++;
    if (!v || st === "row_missing" || st === "type_mismatch") { p.unjoined++; continue; }
    if (typeof v.key === "string" && v.key) { p.keyed++; if (st === "unknown_value" || st === "unknown_button") p.unknown++; continue; }
    p.empty++;
  }
  return p;
}

// 2026-12-26 10時台 作業員W2（#878・柱5・統括役 12/26 10:2x「dry の結果は、4本の行に効く数（③温度・⑤見込みの空き・手の反応の「その他」の割合）も一緒に work_log に」）:
//   RELATION_DEEP/MORE/PROMISE/REPLY_SPEED の4本を pct:50 に上げる前の確かめに、表の5つのメーター（direction_detail.meters・scripts/lib/turn-meters.ts）を数える。
//   数えるだけ（quality_daily には書かない・赤は無い・BackdataCheck の形も変えない＝audit-backdata-daily が別に呼んで1行で出す・dry でも出る）。
//   理解の書面 ① 形: 順に行う手（メーターのある行を選ぶ → ③温度の札 → ⑤見込みの空き → ④手の反応の足し合わせ）。分かれ道なし。
//   ② 前提: 分母はメーターのある行（申込以降・送信より前の通が無い番は meters が null＝入れない）。版（meters.v）も数えて出す（古い版が混ざる朝を見分ける）。
//      ③温度の「無し」＝temp が無いか、今の束の温度（t）が無い行（申込の近さ・流れの合図だけの行も 無し＝行に「今の束」が出ない）。⑤見込みの空き＝prospect が null の行（内覧済みでも追客3回無視でもない）。
//   ③ 入れ物: 数だけの型 MeterCheck（札の中身・お客様の言葉は持たない）。④ 言い直し: 「関係の4本の行の材料になる温度・見込み・手の反応が、表の行でどれだけ空か・その他か」を毎朝の点検で見る。
export type MeterCheck = {
  withMeters: number; versions: Record<string, number>;
  temp: Record<string, number>; tempNone: number; apply: Record<string, number>;
  prospect: Record<string, number>; prospectEmpty: number;
  react: { moved: number; stopped: number; silent: number; other: number; total: number };
};
/** 表の5つのメーターの数え（純関数・数だけ） */
export function meterCheckOf(rows: ReadonlyArray<Pick<CheckRow, "direction_detail">>): MeterCheck {
  const out: MeterCheck = { withMeters: 0, versions: {}, temp: {}, tempNone: 0, apply: {}, prospect: {}, prospectEmpty: 0, react: { moved: 0, stopped: 0, silent: 0, other: 0, total: 0 } };
  const inc = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0);
  const str = (x: unknown) => (typeof x === "string" && x ? x : null);
  for (const r of rows) {
    const dd = r.direction_detail && typeof r.direction_detail === "object" ? (r.direction_detail as { meters?: unknown }) : null;
    const m = dd?.meters && typeof dd.meters === "object" ? (dd.meters as { v?: unknown; temp?: unknown; prospect?: unknown; acts?: unknown }) : null;
    if (!m) continue;
    out.withMeters++;
    inc(out.versions, str(m.v) ?? "(版なし)");
    const tp = m.temp && typeof m.temp === "object" ? (m.temp as { t?: unknown; apply?: unknown }) : null;
    const t = str(tp?.t);
    if (t) inc(out.temp, t); else out.tempNone++;
    const ap = str(tp?.apply);
    if (ap) inc(out.apply, ap);
    const p = m.prospect && typeof m.prospect === "object" ? (m.prospect as { tier?: unknown; drop?: unknown }) : null;
    if (!p) out.prospectEmpty++;
    else inc(out.prospect, str(p.tier) ?? (str(p.drop) ? "外す" : "(札なし)"));
    for (const a of Array.isArray(m.acts) ? m.acts : []) {
      if (!a || typeof a !== "object") continue;
      const x = a as { moved?: unknown; stopped?: unknown; silent?: unknown; other?: unknown };
      out.react.moved += num(x.moved); out.react.stopped += num(x.stopped); out.react.silent += num(x.silent); out.react.other += num(x.other);
    }
  }
  out.react.total = out.react.moved + out.react.stopped + out.react.silent + out.react.other;
  return out;
}

// ─── #1941 流れの物差し（backdata:flow:*・頭の注 2026-12-27）─────────────────
/** 番の種類（作る側の門の順）。buildable＝今の決まりで表に作れる番（お客様の発言の直後・書き手が確か） */
export type FlowKind = "buildable" | "writer_unsure" | "followup" | "after_other" | "docs_gate" | "no_conv" | "window_out" | "writer_label_missing" | "writer_label_other" | "unknown";
/**
 * 表に無い番の理由（buildable の番が無い＝作り漏れ build_miss・それ以外は決まりで外した番か unknown）。
 *   #1966 ⓪-4（統括役 12/28）: docs_gate＝作り手の申込の書類の門（決まりで外す）・writer_label_missing／writer_label_other＝送信の書き手の札の穴（本物の穴・数だけ・赤にしない・作り漏れに入れない）
 *   #1975（統括役 12/28 案 A）: no_conv＝会話の表に行が無い会話の番・window_out＝直前の通が作り手の窓（送信の前 30日）より前の番＝どちらも決まりで外す（数だけ・赤にしない・表に作らない）
 */
export type FlowReason = "writer_unsure" | "followup" | "after_other" | "docs_gate" | "no_conv" | "window_out" | "writer_label_missing" | "writer_label_other" | "build_miss" | "unknown";
export const FLOW_REASONS: readonly FlowReason[] = ["writer_unsure", "followup", "after_other", "docs_gate", "no_conv", "window_out", "writer_label_missing", "writer_label_other", "build_miss", "unknown"];
/**
 * 書き手が確かな出所（作る側の門 staff_writer=takeuchi・sure と同じ番になる出所）: 端末の札（DEVICE_WRITER_SOURCES）と manual。
 * manual は竹内さんの答え（確認事項 6b84df83「竹内さんだけ」・KB e6edb42f）で付けた札＝12/28 の数えで 254通すべて takeuchi・sure（#1961 A2・統括役 12/28 1時台
 * 「flowKindOf の確かな出所に manual を足し、境目の試験を付けることです」）。足す前は manual の番が表に無い時に「書き手が確かでない」に数えていた（12/28: 表に無い manual の番 30）。
 * guide-measure の DEVICE_WRITER_SOURCES（端末だけの測り）には足さない（端末の札の測りは manual を数えない）。
 */
export const SURE_WRITER_SOURCES: ReadonlySet<string> = new Set([...DEVICE_WRITER_SOURCES, "manual"]);
/** 申込まで行った会話の結末（記録の end・会話で1つ） */
const APPLIED_ENDS: ReadonlySet<string> = new Set(["申込", "成約"]);
/**
 * 番の種類（①書き手が確かか → ②お客様の発言の直後か → ③作り手の門＝送信の書き手の札 → 申込の書類の門）。欄の無い古い記録の番は unknown（作り漏れにしない）。
 *   ③ は #1966 ⓪-4（2026-12-28 作業員W2・統括役の OK）: 作り手（conductor-turn-vectors-server）と同じ順＝札で選んでから書類の門。
 *   印の無い古い記録（docsGate・writerLabel が無い・null）は今まで通り buildable
 *   #1975（2026-12-28 作業員W2・統括役の OK 案 A）: 番の形の後に 会話の表に行が無い（下見の no_conv＝送信を読む前の門）→ 札 → 作り手の窓の外（直前の通が読めない＝お客様の発言への一手と分からない）→ 書類の門。
 *     印は true／false だけを見る（convRow は false だけ・windowOut は true だけ）＝印の無い古い記録は今まで通り
 */
export function flowKindOf(t: Pick<OwnerTurn, "joined" | "writerSrc" | "docsGate" | "writerLabel" | "convRow" | "windowOut">): FlowKind {
  if (t.writerSrc === undefined || t.joined === undefined) return "unknown";
  if (!t.writerSrc || !SURE_WRITER_SOURCES.has(t.writerSrc)) return "writer_unsure";
  if (t.joined === "followup") return "followup";
  if (t.joined === "after_other") return "after_other";
  if (t.joined !== "first") return "unknown";
  if (t.convRow === false) return "no_conv";
  if (t.writerLabel === WRITER_LABEL_MISSING) return "writer_label_missing";
  if (t.writerLabel === WRITER_LABEL_OTHER) return "writer_label_other";
  if (t.windowOut === true) return "window_out";
  return t.docsGate === true ? "docs_gate" : "buildable";
}
const reasonOfKind = (k: FlowKind): FlowReason => (k === "buildable" ? "build_miss" : k);
const zeroReasons = (): Record<FlowReason, number> => ({ writer_unsure: 0, followup: 0, after_other: 0, docs_gate: 0, no_conv: 0, window_out: 0, writer_label_missing: 0, writer_label_other: 0, build_miss: 0, unknown: 0 });
export type FlowCheck = {
  /** 表の最初の番（これより前の番は数えない） */
  startAt: string;
  /** 表の始まり以降の対象（scope in）の番・そのうち表にある番・表の始まりより前の対象の番・scope の欄が無い番 */
  inScope: number; inTable: number; beforeTable: number; noScope: number;
  /** 表に無い番の理由（和＝inScope − inTable） */
  missing: Record<FlowReason, number>;
  /** 今の決まりで作れる番（buildable）と、そのうち表にある番 */
  rule: { buildable: number; inTable: number };
  /** 会話ごと: 対象の番がある会話・全部ある・決まりで外した番を除けば全部ある（作り漏れ 0）・切れ目がある・申込まで行った（とその全部・決まりの中で全部） */
  convs: { n: number; complete: number; completeRule: number; withBreak: number; applied: number; appliedComplete: number; appliedCompleteRule: number };
  /** 切れ目＝会話の中で表にある番どうしの間の、表に無い番（最初の行より前・最後の行より後は端＝数えない） */
  breaks: { total: number; byReason: Record<FlowReason, number> };
  /** 近い番の柔らかい重みの鍵: 表にある対象の番の行・駅がある行・駅と細かい状態が両方ある行（駅ごと） */
  key: { rows: number; withNode: number; withSub: number; byNode: Record<string, { rows: number; sub: number }> };
};
/** 流れの数え（純関数）。表が空の日・記録に scope の欄が1つも無い（古い形の）日は null＝行を書かない */
export function flowCheckOf(rows: ReadonlyArray<Pick<CheckRow, "conversation_id" | "turn_at" | "route_node" | "route_substate" | "outcome">>, turns: ReadonlyArray<OwnerTurn>): FlowCheck | null {
  const ts = rows.map((r) => Date.parse(String(r.turn_at ?? ""))).filter((x) => Number.isFinite(x));
  if (!ts.length || !turns.some((t) => typeof t.scope === "string")) return null;
  // 表の始まり＝表の最初の行の時刻（お客様の通）の1秒前（送信の時刻が無い行をお客様の通で結ぶ線と同じ）
  //   #1966（12/28）→ #1996（12/28）: 行と番の結びは正本 tableTurnLinksOf（送信の時刻 ±2分の番・埋まり・地図の物差し・埋める台本と同じ1つの関数）
  const startMs = Math.min(...ts) - 1000;
  const { byTurn } = tableTurnLinksOf(rows, turns);
  const byConv = new Map<string, Array<{ t: OwnerTurn; ms: number }>>();
  let noScope = 0;
  for (const t of turns) {
    const ms = Date.parse(t.at);
    if (!Number.isFinite(ms)) continue;
    if (typeof t.scope !== "string") { noScope++; continue; }
    const l = byConv.get(t.conv);
    if (l) l.push({ t, ms }); else byConv.set(t.conv, [{ t, ms }]);
  }
  const out: FlowCheck = {
    startAt: new Date(startMs + 1000).toISOString(), inScope: 0, inTable: 0, beforeTable: 0, noScope, missing: zeroReasons(), rule: { buildable: 0, inTable: 0 },
    convs: { n: 0, complete: 0, completeRule: 0, withBreak: 0, applied: 0, appliedComplete: 0, appliedCompleteRule: 0 },
    breaks: { total: 0, byReason: zeroReasons() }, key: { rows: 0, withNode: 0, withSub: 0, byNode: {} },
  };
  for (const xs of byConv.values()) {
    xs.sort((a, b) => a.ms - b.ms);
    const applied = xs.some((x) => x.t.scope === "post_apply" || APPLIED_ENDS.has(String(x.t.end ?? "")));
    const ins = xs.filter((x) => x.t.scope === "in");
    out.beforeTable += ins.filter((x) => x.ms < startMs).length;
    const win = ins.filter((x) => x.ms >= startMs);
    if (!win.length) continue;
    const hit = win.map((x) => byTurn.get(turnKeyMs(x.t.conv, x.ms)));
    let miss = 0, missRule = 0;
    win.forEach((x, i) => {
      const k = flowKindOf(x.t);
      out.inScope++;
      if (k === "buildable") out.rule.buildable++;
      const ri = hit[i];
      if (ri === undefined) {
        miss++;
        const why = reasonOfKind(k);
        out.missing[why]++;
        if (why === "build_miss") missRule++;
        return;
      }
      out.inTable++;
      if (k === "buildable") out.rule.inTable++;
      const r = rows[ri];
      out.key.rows++;
      const node = r.route_node ? String(r.route_node) : null;
      if (!node) return;
      out.key.withNode++;
      const b = out.key.byNode[node] ?? { rows: 0, sub: 0 };
      out.key.byNode[node] = b;
      b.rows++;
      if (r.route_substate) { out.key.withSub++; b.sub++; }
    });
    const idx = hit.map((h, i) => (h !== undefined ? i : -1)).filter((i) => i >= 0);
    let br = 0;
    if (idx.length >= 2) {
      for (let i = idx[0] + 1; i < idx[idx.length - 1]; i++) {
        if (hit[i] !== undefined) continue;
        br++;
        out.breaks.byReason[reasonOfKind(flowKindOf(win[i].t))]++;
      }
    }
    out.breaks.total += br;
    const c = out.convs;
    c.n++;
    if (!miss) c.complete++;
    if (!missRule) c.completeRule++;
    if (br) c.withBreak++;
    if (applied) { c.applied++; if (!miss) c.appliedComplete++; if (!missRule) c.appliedCompleteRule++; }
  }
  return out;
}

// ─── #1941 ⑧ 道のりの物差し（backdata:flow:paths:*・頭の注 2026-12-28）─────────────────
/** 地図の場所＝駅 12＋分かれ道 17（ROUTE_NODES・ROUTE_BRANCHES の順） */
export const MAP_PLACES: readonly string[] = [...Object.keys(ROUTE_NODES), ...Object.keys(ROUTE_BRANCHES)];
/** 細かい状態の置ける場所＝状態の置き場（at）と足した駅（SUBSTATE_ALSO_AT）。表の札だけの状態（SUBSTATE_TABLE_ONLY）も表の行には付くので入れる */
export const FINE_PLACES: ReadonlySet<string> = new Set(SUBSTATES.flatMap((s) => [s.at as string, ...(SUBSTATE_ALSO_AT[s.id] ?? [])]));
const PATH_STATIONS: ReadonlySet<string> = new Set(Object.keys(ROUTE_NODES));
const PATH_BRANCHES: ReadonlySet<string> = new Set(Object.keys(ROUTE_BRANCHES));
const PATH_SUBSTATES: ReadonlySet<string> = new Set(SUBSTATES.map((s) => s.id));
/** 道のりの出口の駅（⑦ の流れの線が申込・成約の記録の後の番に付ける駅） */
const PATH_EXIT: readonly string[] = ["applying", "won"];
/** 回の境の印（回が変わる所に入れる＝境を跨いで縮めない・境の前後は移りにも戻りにも数えない） */
export const PATH_ROUND_MARK = "|";
const PATH_TOP = 8, PATH_MAX_CHARS = 300;
export type PathCount = [string, number];
export type FlowPaths = {
  /** 表の行がある会話・駅の並びが1つ以上ある会話・回が2つ以上ある会話 */
  convs: number; withPath: number; multiRound: number;
  /** 行: 全部・地図の駅がある・駅が無い（うち向き 申込以降）・地図に無い駅・時刻が読めない・駅が無いのに細かい状態がある・地図に無い分かれ道・一覧に無い細かい状態 */
  rows: { total: number; onMap: number; noNode: number; noNodeAfterApply: number; offMap: number; badTime: number; subWithoutNode: number; offMapBranch: number; subOffCatalog: number };
  /** 駅の並び: 違う並びの数・同じ回の中で前の駅に戻った会話（繰り返し）・並びの長さの平均・多い並び・最後の駅・駅から駅への移り（違う数・会話ごとに1つで多い移り） */
  station: { distinct: number; revisit: number; avgLen: number; top: PathCount[]; ends: Record<string, number>; edges: number; topEdges: PathCount[] };
  /** 駅/分かれ道:細かい状態 の並びの違う数・駅:細かい状態 だけの並びの違う数・多い並び */
  fine: { distinct: number; nodeSubOnly: number; top: PathCount[] };
  /** 記録の申込（一番早い申込か成約・⑦ と同じ flowLineRecordsOf）まで届いた会話・成約の記録・台帳の無い会話・道のりが申込・成約の駅に届く・申込準備の駅を通る・記録の申込の前の最後の駅 */
  toApply: { convs: number; reached: number; won: number; noRecord: number; pathExit: number; pathApplyPrep: number; lastBefore: Record<string, number> };
  /** 地図の場所の数・細かい状態の置ける場所・置けない場所（id）・置き場だけで数えた置けない場所の数・駅も分かれ道も置けない場所にいる行（場所ごと） */
  places: { total: number; withFine: number; noFine: string[]; homeWithout: number; rowsAtNoFine: number; rowsAtNoFineByPlace: Record<string, number> };
};
type PathRow = Pick<CheckRow, "source_key" | "conversation_id" | "turn_at" | "route_node" | "route_branch" | "route_substate" | "episode_no" | "direction">;
const strOf = (x: unknown): string | null => (typeof x === "string" && x ? x : null);
const bump = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const pathText = (els: readonly string[]) => els.join(">").split(`>${PATH_ROUND_MARK}>`).join(PATH_ROUND_MARK);
const topOf = (m: ReadonlyMap<string, number>): PathCount[] =>
  [...m.entries()].sort((a, b) => b[1] - a[1] || byName(a[0], b[0])).slice(0, PATH_TOP).map(([k, n]): PathCount => [k.length > PATH_MAX_CHARS ? `${k.slice(0, PATH_MAX_CHARS)}…` : k, n]);
/** 並びに1つ足す（同じ回の中の続きの同じ物は足さない・回の境では印を入れてから必ず足す）。足した時 true */
const pushEl = (els: string[], el: string, newRound: boolean): boolean => {
  if (newRound) { els.push(PATH_ROUND_MARK, el); return true; }
  if (els.length && els[els.length - 1] === el) return false;
  els.push(el);
  return true;
};
/** 道のりの数え（純関数）。表が空の日は null＝行を書かない。deals は会話の全部の id → deal_outcomes の回（毎朝の点検がもう読んでいる物） */
export function flowPathsOf(rows: ReadonlyArray<PathRow>, deals: ReadonlyMap<string, ReadonlyArray<BdDeal>>): FlowPaths | null {
  if (!rows.length) return null;
  const out: FlowPaths = {
    convs: 0, withPath: 0, multiRound: 0,
    rows: { total: rows.length, onMap: 0, noNode: 0, noNodeAfterApply: 0, offMap: 0, badTime: 0, subWithoutNode: 0, offMapBranch: 0, subOffCatalog: 0 },
    station: { distinct: 0, revisit: 0, avgLen: 0, top: [], ends: {}, edges: 0, topEdges: [] },
    fine: { distinct: 0, nodeSubOnly: 0, top: [] },
    toApply: { convs: 0, reached: 0, won: 0, noRecord: 0, pathExit: 0, pathApplyPrep: 0, lastBefore: {} },
    places: { total: MAP_PLACES.length, withFine: 0, noFine: [], homeWithout: 0, rowsAtNoFine: 0, rowsAtNoFineByPlace: {} },
  };
  const byConv = new Map<string, Array<{ r: PathRow; ms: number }>>();
  for (const r of rows) {
    const ms = Date.parse(String(r.turn_at ?? ""));
    if (!Number.isFinite(ms)) { out.rows.badTime++; continue; }
    const id = String(r.conversation_id ?? "");
    const l = byConv.get(id);
    if (l) l.push({ r, ms }); else byConv.set(id, [{ r, ms }]);
  }
  const stPaths = new Map<string, number>(), fiPaths = new Map<string, number>(), nsPaths = new Map<string, number>(), edgeConvs = new Map<string, number>();
  let lenSum = 0;
  for (const [id, xs] of byConv) {
    // 時刻の順（同じ時刻は鍵の順＝毎朝同じ並び）。地図の駅の順では並べ替えない（申込が内覧より前の会話もそのまま）
    xs.sort((a, b) => a.ms - b.ms || byName(String(a.r.source_key ?? ""), String(b.r.source_key ?? "")));
    out.convs++;
    const ds = deals.get(id) ?? [];
    if (!ds.length) out.toApply.noRecord++;
    const rec = flowLineRecordsOf(ds);
    // 記録の一番早い申込か成約（成約だけの記録・成約が申込より前に書かれた食い違いでも、早い方から後を申込の後と読む）
    const recMs = rec.appliedMs === null ? rec.wonMs : rec.wonMs === null ? rec.appliedMs : Math.min(rec.appliedMs, rec.wonMs);
    const st: string[] = [], fi: string[] = [], ns: string[] = [];
    const eps = new Set<number>(), seen = new Set<string>(), edges = new Set<string>();
    let lastEp: number | null = null, revisit = false, lastBefore: string | null = null;
    for (const { r, ms } of xs) {
      const ep = typeof r.episode_no === "number" && Number.isFinite(r.episode_no) ? r.episode_no : null;
      if (ep !== null) eps.add(ep);
      const node = strOf(r.route_node), br = strOf(r.route_branch), sub = strOf(r.route_substate);
      if (!node) {
        out.rows.noNode++;
        if (String(r.direction ?? "") === DIRECTION_AFTER_APPLY) out.rows.noNodeAfterApply++;
        if (sub) out.rows.subWithoutNode++;
        continue;
      }
      if (!PATH_STATIONS.has(node)) { out.rows.offMap++; continue; }
      out.rows.onMap++;
      const b = br && PATH_BRANCHES.has(br) ? br : null;
      if (br && !b) out.rows.offMapBranch++;
      const s = sub && PATH_SUBSTATES.has(sub) ? sub : null;
      if (sub && !s) out.rows.subOffCatalog++;
      // 状態の候補は駅か分かれ道のどちらかの置き場で出る（substatesFor と同じ）＝両方とも置けない場所の行だけ数える
      if (!FINE_PLACES.has(node) && !(b && FINE_PLACES.has(b))) { out.places.rowsAtNoFine++; bump(out.places.rowsAtNoFineByPlace, b ?? node); }
      // 記録の申込の時刻ちょうどの番は申込の後（⑦ の flowLineOf と同じ線）
      if (recMs !== null && ms < recMs) lastBefore = node;
      const newRound = lastEp !== null && ep !== null && ep !== lastEp;
      if (ep !== null) lastEp = ep;
      const prev = st.length ? st[st.length - 1] : null;
      if (newRound) seen.clear();
      if (pushEl(st, node, newRound)) {
        if (seen.has(node)) revisit = true;
        seen.add(node);
        if (!newRound && prev !== null) edges.add(`${prev}>${node}`);
      }
      pushEl(fi, `${node}${b ? `/${b}` : ""}${s ? `:${s}` : ""}`, newRound);
      pushEl(ns, `${node}${s ? `:${s}` : ""}`, newRound);
    }
    if (eps.size >= 2) out.multiRound++;
    if (recMs !== null) {
      out.toApply.reached++;
      bump(out.toApply.lastBefore, lastBefore ?? "(無し)");
      if (st.some((x) => PATH_EXIT.includes(x))) out.toApply.pathExit++;
      if (st.includes("apply_prep")) out.toApply.pathApplyPrep++;
    }
    if (rec.wonMs !== null) out.toApply.won++;
    if (!st.length) continue;
    out.withPath++;
    if (revisit) out.station.revisit++;
    lenSum += st.filter((x) => x !== PATH_ROUND_MARK).length;
    bump(out.station.ends, st[st.length - 1]);
    for (const [m, els] of [[stPaths, st], [fiPaths, fi], [nsPaths, ns]] as const) { const k = pathText(els); m.set(k, (m.get(k) ?? 0) + 1); }
    for (const e of edges) edgeConvs.set(e, (edgeConvs.get(e) ?? 0) + 1);
  }
  out.station.distinct = stPaths.size;
  out.station.avgLen = out.withPath ? r1(lenSum / out.withPath) : 0;
  out.station.top = topOf(stPaths);
  out.station.edges = edgeConvs.size;
  out.station.topEdges = topOf(edgeConvs);
  out.fine.distinct = fiPaths.size;
  out.fine.nodeSubOnly = nsPaths.size;
  out.fine.top = topOf(fiPaths);
  out.toApply.convs = out.convs;
  out.places.noFine = MAP_PLACES.filter((p) => !FINE_PLACES.has(p));
  out.places.withFine = MAP_PLACES.length - out.places.noFine.length;
  out.places.homeWithout = MAP_PLACES.filter((p) => !SUBSTATES.some((s) => s.at === p)).length;
  return out;
}

/** 点検（純関数）。ownerTurns が null の日は埋まりの分母を書かない */
export function backdataCheckOf(o: { rows: ReadonlyArray<CheckRow>; ownerTurns: ReadonlyArray<OwnerTurn> | null; recordAt?: string | null; deals: ReadonlyMap<string, ReadonlyArray<BdDeal>>; nowMs: number }): BackdataCheck {
  const rows = o.rows;
  const filledRows = rows.filter((r) => !!r.backdata_at);
  const fill = Object.fromEntries(BACKDATA_CHECK_COLS.map((c) => [c, 0])) as Record<BackdataCheckCol, number>;
  for (const r of rows) for (const c of BACKDATA_CHECK_COLS) { const v = r[c]; if (v !== null && v !== undefined) fill[c]++; }
  const oldVersion = filledRows.filter((r) => !String(r.backdata_src ?? "").startsWith(`${BACKDATA_VERSION}|`)).length;

  // 埋まり: 竹内さんの全部の番のうち表にある番（行→番の結びは正本 tableTurnLinksOf・#1996）
  let coverage: BackdataCheck["coverage"] = null;
  if (o.ownerTurns) {
    const { byTurn } = tableTurnLinksOf(rows, o.ownerTurns); // #1996: 送信の時刻 ±2分の番（流れの数え・地図の物差し・埋める台本と同じ1つの関数）
    const ts = rows.map((r) => Date.parse(r.turn_at)).filter(Number.isFinite);
    const first = ts.length ? Math.min(...ts) : Infinity, last = ts.length ? Math.max(...ts) : -Infinity;
    let inTable = 0, before = 0, after = 0, inside = 0;
    for (const t of o.ownerTurns) {
      const at = Date.parse(t.at);
      if (byTurn.has(turnKeyMs(t.conv, at))) { inTable++; continue; }
      if (at < first) before++; else if (at > last) after++; else inside++;
    }
    coverage = { owner: o.ownerTurns.length, inTable, before, after, inside, recordAt: o.recordAt ?? null };
  }

  // 鮮度: 最後に埋めた日・表の最後の番からの日数
  const fills = filledRows.map((r) => msOf(r.backdata_at)).filter((x): x is number => x !== null);
  const turnsMs = rows.map((r) => msOf(r.turn_at)).filter((x): x is number => x !== null);
  const freshDays = fills.length ? r1((o.nowMs - Math.max(...fills)) / D) : null;
  const tableLagDays = turnsMs.length ? r1((o.nowMs - Math.max(...turnsMs)) / D) : null;

  // 正しさ: 結末が今の台帳と食い違う・地図の駅が台帳の申込・内覧と食い違う・その時の会話の段と食い違う
  let outcomeDrift = 0, afterApply = 0, viewedNoViewing = 0, stageAfterApply = 0, checked = 0;
  for (const r of filledRows) {
    const deals = o.deals.get(r.conversation_id);
    // 結末は埋めた時と同じ番の時刻で数え直す（outcome.at・無い古い行は turn_at＝お客様の束の最初）
    // turn_at の正本は app/lib/conductor-turn-vectors.ts の TurnVectorRow（同じ列・2027-01-02 #2252）
    const oAt = r.outcome && typeof r.outcome === "object" ? (r.outcome as { at?: unknown }).at : undefined;
    const tMs = msOf(typeof oAt === "string" ? oAt : null) ?? msOf(r.turn_at);
    if (tMs === null) continue;
    const node = r.route_node ?? null;
    if (node && PRE_APPLY_NODES.has(node) && r.stage && AFTER_APPLY_STAGES.has(r.stage)) stageAfterApply++;
    if (!deals || !deals.length) continue;
    checked++;
    const d = episodeOf(deals, tMs);
    const now = outcomeOf(d, tMs, msOf(r.next_at), o.nowMs, null).stage;
    if (r.outcome_stage && r.outcome_stage !== now && !(r.outcome_stage === "stalled" && now === "open") && !(r.outcome_stage === "open" && now === "stalled")) outcomeDrift++;
    const ap = msOf(d?.applied_at) ?? msOf(d?.screening_at);
    if (node && PRE_APPLY_NODES.has(node) && ap !== null && ap < tMs - D) afterApply++;
    const v = msOf(d?.viewing_held_at) ?? msOf(d?.viewing_at);
    if (node && VIEWED_OR_LATER.has(node) && (v === null || v > tMs)) viewedNoViewing++;
  }
  // その時の把握: 判断の記録に digest が入り始めた後の番だけが分母（それより前の番は grasp を作れない）
  const since = Date.parse(DIGEST_SINCE);
  const eligibleRows = rows.filter((r) => (msOf(r.turn_at) ?? -Infinity) >= since);
  const graspOf = (r: CheckRow) => (r.grasp && typeof r.grasp === "object" ? (r.grasp as { v?: unknown }) : null);
  const grasp = { eligible: eligibleRows.length, filled: eligibleRows.filter((r) => graspOf(r) !== null).length, current: rows.filter((r) => graspOf(r)?.v === GRASP_DICT_VERSION).length };
  return { rows: rows.length, filled: filledRows.length, oldVersion, fill, coverage, freshDays, tableLagDays, mismatch: { outcomeDrift, afterApply, viewedNoViewing, stageAfterApply, checked }, grasp, pickers: pickerCheckOf(rows), plan: planCheckOf(rows), flow: o.ownerTurns ? flowCheckOf(rows, o.ownerTurns) : null, paths: flowPathsOf(rows, o.deals), map: mapCheckOf(rows, o.ownerTurns, { kindOf: flowKindOf }) };
}

/** quality_daily の行（backdata:*） */
export function backdataQualityRows(c: BackdataCheck, day: string): QualityRow[] {
  const row = (metric: string, value: number, n: number, detail: Record<string, unknown> = {}): QualityRow => ({ day, metric, scope: "all", value, n, source: BACKDATA_CHECK_SOURCE, detail });
  const out: QualityRow[] = [
    row("backdata:rows", c.rows, c.rows, { unit: "行" }),
    // #1961（2026-12-31 作業員W2・統括役 12/31「この直しの線（毎朝 0）として同じ便に入れて OK…新しい物差しの族は作らず、backdata:* の行か detail に足す形」）:
    //   empty＝表の本線の行のうちバックデータが空の行（backdata_at が無い・多くは Vercel の cron 01:50 の新しい番）。朝の鎖の3本目（fill-turn-backdata --apply）の後は 0 が線
    row("backdata:filled", pct(c.filled, c.rows), c.rows, { unit: "%", filled: c.filled, old_version: c.oldVersion, version: BACKDATA_VERSION, empty: c.rows - c.filled }),
  ];
  for (const col of BACKDATA_CHECK_COLS) out.push(row(`backdata:fill:${col}`, pct(c.fill[col], c.rows), c.rows, { unit: "%", filled: c.fill[col] }));
  if (c.coverage) out.push(row("backdata:coverage", pct(c.coverage.inTable, c.coverage.owner), c.coverage.owner, { unit: "%", in_table: c.coverage.inTable, missing_before: c.coverage.before, missing_after: c.coverage.after, missing_inside: c.coverage.inside, record_at: c.coverage.recordAt }));
  if (c.coverage) out.push(row("backdata:missing_turns", c.coverage.owner - c.coverage.inTable, c.coverage.owner, { unit: "番", before: c.coverage.before, after: c.coverage.after, inside: c.coverage.inside }));
  if (c.freshDays !== null) out.push(row("backdata:fresh_days", c.freshDays, c.filled, { unit: "日" }));
  if (c.tableLagDays !== null) out.push(row("backdata:table_lag_days", c.tableLagDays, c.rows, { unit: "日" }));
  const m = c.mismatch;
  out.push(row("backdata:mismatch:outcome_drift", m.outcomeDrift, m.checked, { unit: "行", note: "結末が今の deal_outcomes と食い違う（埋めた後に台帳が進んだ＝埋め直す）" }));
  out.push(row("backdata:mismatch:after_apply", m.afterApply, m.checked, { unit: "行", note: "駅が申込の前なのに、台帳では1日より前に申込済み" }));
  out.push(row("backdata:mismatch:viewed_no_viewing", m.viewedNoViewing, m.checked, { unit: "行", note: "駅が内覧の後なのに、台帳に番より前の内覧が無い" }));
  out.push(row("backdata:mismatch:stage_after_apply", m.stageAfterApply, c.filled, { unit: "行", note: "その時の会話の段は申込以降なのに、駅が申込の前" }));
  out.push(row("backdata:grasp:since_digest", pct(c.grasp.filled, c.grasp.eligible), c.grasp.eligible, { unit: "%", since: DIGEST_SINCE, eligible: c.grasp.eligible, filled: c.grasp.filled, current_version: c.grasp.current, version: GRASP_DICT_VERSION, note: "digest が入り始めた後の番のうち、その時の把握（grasp）がある割合（無い理由は fill-turn-backdata の出力）" }));
  // #745: 逆算の計画の埋まり（今の版の行だけ）と2手先の当たり（全部の行・分母 0 の日は書かない）
  const pl = c.plan;
  out.push(row("backdata:plan:filled", pct(pl.filled, pl.eligible), pl.eligible, { unit: "%", filled: pl.filled, version: TURN_BACKPLAN_VERSION, outlook: pl.outlook, note: "今の版で埋めた行のうち駅が申込の手前の本線・分かれ道でない行で、その番の時点の逆算の計画がある割合" }));
  const h = pl.hits;
  if (h.all.n2 > 0) {
    const byPath = Object.fromEntries(Object.entries(h.byPath).map(([k, x]) => [k, { hit2: pct(x.h2, x.n2), n2: x.n2 }]));
    out.push(row("backdata:plan:hit2", pct(h.all.h2, h.all.n2), h.all.n2, { unit: "%", hit2: h.all.h2, hit1: pct(h.all.h1, h.all.n1), n1: h.all.n1, in3: pct(h.all.in3, h.all.n2), by_path: byPath, rows: h.rows, note: "表の全部の行で、その番の計画の2手先（太い道）が2つ目に変わった駅と合った割合（申込準備と申込は同じ・正本 backplan-hit.thickHitsOf・毎晩の route:backplan_thick_hit2 は照らしの json の60日）" }));
  }
  const p = c.pickers;
  out.push(row("backdata:aix_pickers:keyed", pct(p.keyed, p.base), p.base, { unit: "%", aix_turns: p.aixTurns, keyed: p.keyed, empty: p.empty, unjoined: p.unjoined, none_before: p.noneBefore, no_row: p.noRow, unknown: p.unknown, note: "AIX の番（9/27 の picker_choices より前・ボタンの分からない番を除く）のうちボタン＋ピッカーの鍵がある割合。unjoined＝turn-pickers につながらない番（鎖が止まると増える）" }));
  // #1941: 流れの物差し（記録の番に scope の欄がある日だけ・頭の注 2026-12-27）
  const f = c.flow;
  if (f) {
    const cv = f.convs;
    out.push(row("backdata:flow:turns", pct(f.inTable, f.inScope), f.inScope, { unit: "%", in_table: f.inTable, before_table: f.beforeTable, no_scope: f.noScope, missing: f.missing, start_at: f.startAt, note: "表の最初の番より後の対象（申込の前）の竹内さんの番のうち表にある割合。無い番は理由ごと（書き手が確かでない・追客・ほかの人の後＝決まりで外す／作り漏れ＝本当の穴／unknown＝記録に欄が無い）" }));
    out.push(row("backdata:flow:rule_coverage", pct(f.rule.inTable, f.rule.buildable), f.rule.buildable, { unit: "%", in_table: f.rule.inTable, build_miss: f.missing.build_miss, note: "今の決まりで作れる番（お客様の発言の直後・書き手が確か）のうち表にある割合（95% 未満で赤）" }));
    out.push(row("backdata:flow:conv_complete", pct(cv.complete, cv.n), cv.n, { unit: "%", complete: cv.complete, complete_rule: cv.completeRule, complete_rule_pct: pct(cv.completeRule, cv.n), note: "対象の番が全部表にある会話の割合（complete_rule＝決まりで外した番を除けば全部ある＝作り漏れ 0 の会話）" }));
    if (cv.applied > 0) out.push(row("backdata:flow:apply_complete", pct(cv.appliedComplete, cv.applied), cv.applied, { unit: "%", complete: cv.appliedComplete, complete_rule: cv.appliedCompleteRule, complete_rule_pct: pct(cv.appliedCompleteRule, cv.applied), note: "申込まで行った会話（申込の後の番がある・結末が申込か成約）のうち、申込の前の流れが全部表にある割合" }));
    out.push(row("backdata:flow:breaks", f.breaks.total, cv.n, { unit: "番", convs_with_break: cv.withBreak, convs_with_break_pct: pct(cv.withBreak, cv.n), by_reason: f.breaks.byReason, note: "会話の中で表にある番どうしの間にある、表に無い番（最初の行より前・最後の行より後は端＝数えない）" }));
    out.push(row("backdata:flow:breaks:build_miss", f.breaks.byReason.build_miss, cv.n, { unit: "番", note: "切れ目のうち作り漏れ（今の決まりで作れるのに表に無い番）。前の日より増えたら赤" }));
    const byNode = Object.fromEntries(Object.entries(f.key.byNode).sort((a, b) => b[1].rows - a[1].rows).map(([k, x]) => [k, { rows: x.rows, sub_pct: pct(x.sub, x.rows) }]));
    out.push(row("backdata:flow:key_full", pct(f.key.withSub, f.key.rows), f.key.rows, { unit: "%", with_node: f.key.withNode, with_sub: f.key.withSub, by_node: byNode, note: "表にある対象の番の行のうち、駅と細かい状態が両方ある割合（近い番を引く時の柔らかい重みの鍵・KB b3c18415）" }));
  }
  // #1941 ⑧（2026-12-28 作業員W2）: 道のりの物差し（表の行と deal_outcomes だけで数える＝記録の表が無い日も書く・表が空の日は書かない・頭の注）
  const pa = c.paths;
  if (pa) {
    const ps = pa.station, pf = pa.fine, pt = pa.toApply, pp = pa.places;
    out.push(row("backdata:flow:paths:station", ps.distinct, pa.withPath, { unit: "通り", convs: pa.convs, with_path: pa.withPath, multi_round: pa.multiRound, revisit: ps.revisit, revisit_pct: pct(ps.revisit, pa.withPath), avg_len: ps.avgLen, edges: ps.edges, top: ps.top, top_edges: ps.topEdges, ends: ps.ends, rows: pa.rows, note: "会話ごとに時刻の順で駅を並べ、同じ回の中の続きの同じ駅は1つ・回の境は「|」にした並びの違う数（同じ並びの会話は1つの道に合流）。revisit＝同じ回の中で前の駅に戻った会話・edges＝駅から駅への移りの違う数（回の境は跨がない・会話ごとに1つ）" }));
    out.push(row("backdata:flow:paths:fine", pf.distinct, pa.withPath, { unit: "通り", node_sub_only: pf.nodeSubOnly, top: pf.top, sub_without_node: pa.rows.subWithoutNode, off_map_branch: pa.rows.offMapBranch, sub_off_catalog: pa.rows.subOffCatalog, note: "駅/分かれ道:細かい状態 の並びの違う数（分かれ道も地図の場所なので入れる・node_sub_only＝駅:細かい状態だけ）。sub_without_node＝駅が無いのに細かい状態がある行（道には入らない）" }));
    out.push(row("backdata:flow:paths:to_apply", pct(pt.reached, pt.convs), pt.convs, { unit: "%", reached: pt.reached, won: pt.won, no_record: pt.noRecord, path_exit: pt.pathExit, path_exit_pct: pct(pt.pathExit, pt.reached), path_apply_prep: pt.pathApplyPrep, last_before: pt.lastBefore, note: "表の会話のうち記録（deal_outcomes の申込・審査・成約の時刻・⑦ の流れの線と同じ取り方）の申込まで届いた割合。path_exit＝そのうち道のりが申込・成約の駅に届く会話（⑦ を on で埋め直すまで 0）・last_before＝記録の申込の前の最後の駅（どこから申込に合流したか）" }));
    out.push(row("backdata:flow:paths:places_no_fine", pp.noFine.length, pp.total, { unit: "場所", with_fine: pp.withFine, home_without: pp.homeWithout, no_fine: pp.noFine, rows_at_no_fine: pp.rowsAtNoFine, rows_at_no_fine_by_place: pp.rowsAtNoFineByPlace, note: "地図の場所（駅 12＋分かれ道 17）のうち細かい状態の置けない場所の数（置き場＋足した駅で数える・home_without＝置き場だけで数えた数）。線は 0（#1957）。rows_at_no_fine＝駅も分かれ道も状態の置けない場所にいる表の行" }));
  }
  // #1966 ⓪-0（2026-12-28 作業員W2）: 地図の枝とステータスの物差し（表が空の日は書かない・記録の要る行は記録のある日だけ・map-check.mapMetricRows）
  if (c.map) for (const x of mapMetricRows(c.map)) out.push(row(x.metric, x.value, x.n, x.detail));
  return out;
}

// ─── #1826 今のボタンで読んだ印（scripts/now-button-label.ts の now-button-summary.json・数だけ・本文なし）─────────────────
//   2026-12-26 作業員W2（台帳 #1826 の済みの線「毎朝 backdata:now_button:* の1行」・統括役 12/26 11時台「明朝の報告に「ウ」の番の数を1行」）:
//   形: 順に行う手（夜に印 → 朝にここで数を行にする）。前提: 夜の印のファイルが無い日・古い日（NOW_BUTTON_STALE_DAYS より前）は行を書かない（古い数を今日の数と読ませない）。
//   入れ物: quality_daily の行（印ごとの数・押した番での当たり）。流れの点検（backdata-red）はこの行を読まない＝赤の分かれ道は増やさない
export type NowButtonSummaryFile = { at?: string | null; version?: string | null; summary?: NowButtonSummary | null; inScope?: NowButtonSummary | null; check?: PressCheck | null; llm?: { applied?: boolean; calls?: number; usd?: number } | null };
export const NOW_BUTTON_STALE_DAYS = 3;
export function nowButtonQualityRows(f: NowButtonSummaryFile | null | undefined, day: string, nowMs: number): QualityRow[] {
  const s = f?.summary, c = f?.check;
  const atMs = Date.parse(String(f?.at ?? ""));
  if (!s || !c || !Number.isFinite(atMs) || nowMs - atMs > NOW_BUTTON_STALE_DAYS * D) return [];
  const si = f?.inScope ?? null;
  const top = (m: Record<string, number>, k: number) => Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, k));
  const base = { version: f?.version ?? s.version, at: f?.at ?? null };
  const row = (metric: string, value: number, n: number, detail: Record<string, unknown>): QualityRow => ({ day, metric, scope: "all", value, n, source: BACKDATA_CHECK_SOURCE, detail: { ...base, ...detail } });
  const out: QualityRow[] = [
    row("backdata:now_button:labeled", s.turns, s.turns, { unit: "番", by_label: s.byLabel, in_scope: si?.byLabel ?? null, note: "竹内さんの番（全部の記録）を今のボタンで読んだ印の数（ア 押した・イ ボタンがあったのに手打ち・ウ ボタンが無かった頃の手打ち・エ 返信・迷う）" }),
    row("backdata:now_button:u", s.byLabel.ウ, s.turns, { unit: "番", in_scope: si?.byLabel.ウ ?? null, keys: top(s.uKeys, 8), by_picker: s.uByPicker, note: "ボタン（ピッカー）がまだ無かった頃の手打ち＝今ならこのボタン×ピッカー" }),
    row("backdata:now_button:i", s.byLabel.イ, s.turns, { unit: "番", in_scope: si?.byLabel.イ ?? null, keys: top(s.iKeys, 8), before_record: s.iBeforeRecord, note: "ボタンがあったのに手打ち（一致の数え方 c932b191 は変えない＝外れのまま）" }),
    row("backdata:now_button:torn", s.byLabel.迷う, s.turns, { unit: "番", in_scope: si?.byLabel.迷う ?? null, llm_applied: f?.llm?.applied ?? false, note: "決まりの読みで割れた番（夜の DeepSeek の答えが門を通った時だけ印に入る）" }),
  ];
  if (c.decided > 0) out.push(row("backdata:now_button:press_hit", pct(c.sameStrict, c.decided), c.decided, { unit: "%", n: c.n, decided: c.decided, same_strict: c.sameStrict, torn: c.torn, torn_has_truth: c.tornHasTruth, missed: c.missed, gate: pressCheckPasses(c), note: "竹内さんが押した番の AIX の文を手打ちとして読み、押したボタンとちょうど同じだった割合（門 90%・決まった 30 以上）" }));
  return out;
}

// 流れの点検の赤（落ちた時）は scripts/lib/backdata-red.ts（流れの点検が軽く読めるよう import を持たない）
export const BACKDATA_OUTCOME_STAGES: readonly OutcomeStage[] = ["won", "applied", "viewed", "viewing_set", "lost", "stalled", "open"];

// ─── #1963 A3 の行の数え（2026-12-28 作業員W2・統括役 12/28 18時台の OK「本線の率には混ぜず、turn=followup／after_other の別の欄で並べてください」）─────
//   本線の数（backdataCheckOf）は本線の行だけで数える（呼ぶ側 audit-backdata-daily が正本 turn-row-kind の splitTurnRows で分けて渡す＝A3 の行が入っても1字も変わらない）。
//   ここは A3 の行だけ: 型ごとの行の数・記録の番との結び（正本 tableTurnLinksOf を A3 の行だけで呼ぶ＝本線の行の結びの取り合いに入らない）・結んだ番の joined が行の型と同じか
//   （違う＝作りの誤りの印）・記録の対象の番（scope in・書き手が確か＝flowKindOf が followup／after_other の番）のうち A3 の行がある番。行は backdata:a3:rows に1つ（A3 の行が無い日は書かない）
export type A3Check = {
  rows: Record<A3Kind | "unknown", number>;
  /** A3 の行のうち記録の番に結べた行・結んだ番の joined が行の型と同じ・違う */
  linked: number; sameKind: number; otherKind: number;
  /** 記録の対象の番（scope in・flowKindOf が followup／after_other）の [番, そのうち A3 の行がある番]。記録が無い日は null */
  turns: Record<A3Kind, [number, number]> | null;
};
/** A3 の行の数え（純関数）。rows は表の行（本線の行が混ざっていてもよい＝鍵の無い行は数えない）・turns は記録の番（無い日は null） */
export function a3CheckOf(rows: ReadonlyArray<Pick<CheckRow, "conversation_id" | "turn_at" | "outcome"> & { turn?: unknown }>, turns: ReadonlyArray<OwnerTurn> | null): A3Check {
  const out: A3Check = { rows: { followup: 0, after_other: 0, unknown: 0 }, linked: 0, sameKind: 0, otherKind: 0, turns: null };
  const a3: Array<(typeof rows)[number]> = [];
  for (const r of rows) {
    const k = turnRowKindOf(r.turn);
    if (k === "reply") continue;
    out.rows[k]++;
    a3.push(r);
  }
  if (!turns) return out;
  const turnOf = new Map<string, OwnerTurn>();
  for (const t of turns) { const ms = Date.parse(t.at); if (Number.isFinite(ms)) turnOf.set(turnKeyMs(t.conv, ms), t); }
  const { byTurn } = a3.length ? tableTurnLinksOf(a3, turns) : { byTurn: new Map<string, number>() };
  for (const [k, ri] of byTurn) {
    out.linked++;
    if (turnOf.get(k)?.joined === turnRowKindOf(a3[ri].turn)) out.sameKind++; else out.otherKind++;
  }
  const tc: Record<A3Kind, [number, number]> = { followup: [0, 0], after_other: [0, 0] };
  for (const t of turns) {
    if (t.scope !== "in") continue;
    const k = flowKindOf(t);
    if (k !== "followup" && k !== "after_other") continue;
    const ms = Date.parse(t.at);
    if (!Number.isFinite(ms)) continue;
    tc[k][0]++;
    if (byTurn.has(turnKeyMs(t.conv, ms))) tc[k][1]++;
  }
  out.turns = tc;
  return out;
}
/** A3 の行の1行（A3 の行が無い日は null＝書かない）。fill は A3 の行だけで数えた列ごとの埋まり（backdataCheckOf の fill・filled を呼ぶ側が渡す） */
export function a3QualityRow(a: A3Check, day: string, fill: { filled: number; fill: Record<string, number> } | null): QualityRow | null {
  const n = a.rows.followup + a.rows.after_other + a.rows.unknown;
  if (!n) return null;
  return {
    day, metric: "backdata:a3:rows", scope: "all", value: n, n, source: BACKDATA_CHECK_SOURCE,
    detail: { followup: a.rows.followup, after_other: a.rows.after_other, unknown: a.rows.unknown, linked: a.linked, same_kind: a.sameKind, other_kind: a.otherKind, turns: a.turns, filled: fill?.filled ?? null, fill: fill?.fill ?? null, note: "#1963 A3（追客・ほかの後の竹内さんの番の行）。本線の backdata:* には入れない。other_kind＝結んだ記録の番の joined が行の型と違う（作りの誤りの印）" },
  };
}
