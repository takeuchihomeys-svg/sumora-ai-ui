// app/lib/aix-miss-layer.ts — AIX の外れ1番に「なぜ」（原因の軸 H1〜H8・不明）と「どう外れたか」（行き先が合う H5／違う H4／分からない）の2つの印を付ける純関数
//
// 2026-12-25 作業員W1（台帳 #1727・#1721 当てはめの輪の部品・統括役 12/25 の層 H1〜H8 と「軸を2つ」・KB aeb12650／ccd50d9a／52a707ff）:
//   竹内さん 12/25「ここの根本的な部分強化しないと質上がらないし AIX の判断力もよわい…次の一手どうするかも判断できるようになれば
//   どこに向かっているのかも判断でいるようになれば かなり全体的に質上がる」。問いは「次の一手」と「どこへ向かっているか」の2つ＝印も2つ:
//     原因の軸（cause）… 網を H7 → H8 → H6 → H2 → H1 → H3 → H5 → H4 の順に当て、最初に当たった層。どれにも当たらなければ unknown（推測で埋めない）
//     どう外れたか（direction）… 全部の外れに必ず付ける（H2 や H6 が主の番でも）。same_dest＝行き先が合う（H5）／other_dest＝行き先が違う（H4）／unknown＝分からない
//   本番の外れ（line_watch_turns・scripts/aix-miss-layers.ts）と W2 の当てはめの輪の外れ（turn-outcomes の near72）の両方に同じ関数で印を付ける（同じ物差し）。
//   DB も LLM も本文も持たない。入力の欄が無い層は unseen に残す（見ていない＝外れでも当たりでもない）。
//
// ── 層（統括役 12/25 の定義。sub の名前は私の言葉）──
//   H7 正解の印の揺れ … AIX の中身を押さずに文で（by_text＝確認の宣言・見積の宣言）・手書き／押し間違いが同じ意味（via_hand／mis_press）・窓の中で押した（in_window）・
//      同じ系統（same_family）・物件の束の取り違え（property_bundle＝物件ピックアップした↔物件オススメ・押した番も文で行った番も）・オススメの pickup_type が空（pickup_type_empty）・
//      文の誘いがブレインの AIX と同じ一手（by_text_intent）… ここまでは中身が同じ＝「行き先が合う」の label_same。
//      返信＋AIX の組（pair）・押した記録が無い（no_press）・種類が分からない（unknown_aix）は印の揺れだが中身が同じとは言えない＝どう外れたかは計算する
//      ※ 見張りの判定 same／same_meaning でも、文の判定（下書きの文がそのまま送られた・exact／acts_equal_close 等）は AIX の印の揺れでない:
//        見張りは押さずに文を送った番を文の判定で返す（line-watch-judge の AI は AIX の枝・後で押した AIX は aix_verdict に残すだけ）＝AIX は窓の中で押されていない。
//        H7 にせず注記 draft_same（notes）に残し、原因は残りの網で決める（本番の外れ 125番・12/25 の1回目の数えで H7 に入れていたのを直した）
//   H8 時間切れ … 判断が無い（no_brain）・古い発言への判断（stale）・スタッフが動いた後の判断（after_staff）
//      ※ 入口の答えの間に合い（digest.itm の3つ目）は使わない: 本番の外れで記録のある 107番のうち ready=1 は 0。
//        材料を組んだ瞬間に 0 ミリ秒だけ待った記録（#749・brain-core の intakeTimingRec）＝時間切れの証拠でない
//   H6 決め打ちの上書き … rw（"la→fin@by"）があり、LLM の一手（la）が実際と合っていた番。sub は決まりの名前（by）。家族と戻すスイッチは overrideFamilyOf
//   H2 材料が届いていない … 前14日に AIX が押されていたのに aixHistory の塊が空（aix_history_cut）・物件を送ったのに sentProps が空（sent_props_cut）。
//      viewings は customerState があれば空でよい（brain-core の内覧の塊の決まり）＝customerState も無い時だけ（viewing_cut）
//   H1 AIX の意味を知らない … aixCatalog の塊が空（catalog_cut）・呼ぶ側が渡す辞書のずれ（dict:<印>）
//   H3 今の位置の読み違い … ブレインの段（checkpoint_stage 5段）と決定論の段（customerState 11段）が2段以上離れる（phase_ahead／phase_behind）・
//      72時間前に押した節目の AIX（見積書・内覧日調整・待ち合わせ・申込へ）より決定論の段が手前（stage_behind）
//   H5 順番の読み違い（行き先は合う）… 上から順に repeat（前14日に同じ1回きりの AIX）→ skip（実際に先に押された AIX がブレインの AIX より前の駅）→
//      behind（実際の AIX がブレインの AIX の続きの駅＝ブレインが遅い・3つに当たらない4つ目）→ early（ブレインの AIX かその続きが72時間以内に押された）。
//      返信の番（unexpected）で計画の AIX が後に来たのに先の AIX が前の駅でない時だけ order_other（残り）
//      ※ skip の形（先に前の駅）は、行き先（ブレインの AIX かその続き）が72時間に出た時だけ H5 skip。出ずに会話が続いた番は H4 skip_back（前の駅へ戻った）、
//        その間に会話が静かだった番（後の手が何も無い）は分からない skip_quiet（統括役 12/25 (d) の答え「H5＝行き先が合う、という軸の決めに合わせる」・skip の形は sub で両方に残る）
//   H4 行き先の読み違い … ブレインの AIX もその続きも72時間に出てこない: 別の AIX へ行った（elsewhere）／AIX が出てこない（quiet）／前の駅へ戻った（skip_back）
//      後の手（after）には AIX のほか、会話が続いた印（返信の手 "reply:<型>"・お客様の次の番 "turn:customer" など AIX でない手）を入れてよい。AIX でない手は skip_back と skip_quiet を分けるだけに使う
//   中身が同じ H7（label_same の印）は「行き先が合う」の label_same にする（順番の外れでないので H5 は付けない）
// 駅は申込までの地図の正本（apply-route-map の ROUTE_NODES・MAIN_ROUTE の next.aix）から作る（手で書かない）。続き＝駅の +1〜+2。
// 試験: app/lib/__tests__/aix-miss-layer.test.ts（網の順・軸2つ・H5 の sub の順・地図から駅・決め打ちの名前の表と brain-core の照らし合わせ・自己点検）
import type { CustomerStage } from "./customer-state";
import { ROUTE_NODES, MAIN_ROUTE, type RouteNode, type RouteNodeId } from "./apply-route-map";
import { AIX_BUTTON_LABELS } from "./aix-taxonomy";
import { DEMOTE_ENV, type OverrideFamily } from "./override-demote";
import { VIEWING_CUSTOMER_STAGES } from "./brain-stage";

export type MissKind = "other" | "not_pressed" | "unexpected";
export type MissLayer = "H1" | "H2" | "H3" | "H4" | "H5" | "H6" | "H7" | "H8";
export type MissCause = MissLayer | "unknown";
export type MissDirection = "same_dest" | "other_dest" | "unknown";

/** 網の順（原因の軸）。H5・H4 は「どう外れたか」の値をそのまま使う */
export const MISS_NET_ORDER: readonly MissLayer[] = ["H7", "H8", "H6", "H2", "H1", "H3", "H5", "H4"];
export const MISS_LAYER_NOTE: Readonly<Record<MissCause, string>> = {
  H1: "AIX の意味を知らない", H2: "材料が届いていない", H3: "今の位置の読み違い", H4: "行き先の読み違い",
  H5: "順番の読み違い（行き先は合う）", H6: "決め打ちの上書き", H7: "正解の印の揺れ", H8: "時間切れ", unknown: "不明",
};
export const MISS_DIRECTION_NOTE: Readonly<Record<MissDirection, string>> = { same_dest: "行き先が合う（H5）", other_dest: "行き先が違う（H4）", unknown: "分からない" };

/** W2 の near72 と同じ形。act は "aix:<鍵>"（"aix:<鍵>/<ピッカー>" も可）か "reply:<型>"。h はその番からの時間（前の手も正の数） */
export type NearAct = { act: string; h: number };

/** 正解の印の揺れ（H7）の印。本番は labelFromWatch、W2 の輪は labelFromNoise で作る */
export type MissLabel = {
  /** 押さずに、AIX の中身を文で行った（見張りの aix_ack_by_text＝確認の宣言・aix_estimate_by_text_v2＝見積の宣言） */
  byText?: boolean;
  /** ブレインの下書きの文がそのまま送られた（見張りの文の判定 same・same_meaning）。AIX の印の揺れではない＝層にせず注記だけ */
  draftSame?: boolean;
  /** 手書きの文がブレインの AIX の意味（見張りの should_be が via=hand で一致） */
  viaHand?: boolean;
  /** 押し間違い（should_be が via=mis_press で一致） */
  misPress?: boolean;
  /** ブレインの AIX が見張りの窓の中で押された（aix_in_window） */
  inWindow?: boolean;
  /** 同じ系統の AIX（aix_same_family_v2） */
  sameFamily?: boolean;
  /** 返信＋AIX の組 */
  pair?: boolean;
  /** オススメを押したのに pickup_type が空（ピックアップかオススメか分からない） */
  pickupTypeEmpty?: boolean;
  /** AIX の番なのに押した記録が無い（W2 aix_no_press） */
  noPress?: boolean;
  /** AIX の種類が分からない（W2 aix_unknown） */
  unknownAix?: boolean;
};

/** ブレインの入力の塊（materials.brain.blocks）。chars＝中身のある塊の文字数・empty＝空だった塊。どちらにも無い塊は記録の前（見ていない） */
export type MissBlocks = { empty?: readonly string[] | null; chars?: Readonly<Record<string, number>> | null; customerStage?: string | null };

export type AixMissInput = {
  kind: MissKind;
  /** ブレインの最終の AIX（"鍵" か "鍵/ピッカー"）。unexpected（ブレインは返信）は null */
  brainAix: string | null;
  /** 上書きの印 digest.rw（"la→fin@by"）。null＝判断の記録はあるが上書きなし・undefined＝判断の記録を見ていない */
  rewrite?: string | null;
  /** ブレインの計画に出てくる AIX の鍵（suggested_next_steps を aixKeysInSteps で読んだ物）。unexpected の行き先に使う */
  brainNext?: readonly string[] | null;
  /** その番に押された AIX */
  staffAix?: readonly string[] | null;
  /** 押さずに文で行った AIX（見張りの should_be の鍵・ブレインと違う時）。先に押した物より前に数える */
  staffHandAix?: string | null;
  /** その番の文の型（W2 の act "reply:<型>"）。invite_viewing 等がブレインの AIX と同じ一手なら H7 by_text_intent */
  staffReplyType?: string | null;
  /** その番の後の手（その番の分は入れない）。null／無し＝見ていない */
  after?: readonly NearAct[] | null;
  /** その番の前の手。repeat は14日まで見る（W2 の near72.prev は72時間・4つまでなので、14日は別に作って渡す） */
  before?: readonly NearAct[] | null;
  blocks?: MissBlocks | null;
  /** ブレインの段（digest.cp＝checkpoint_stage・5段） */
  brainPhase?: string | null;
  /** 決定論の段（digest.sg か blocks.customerStage・customer-state の11段） */
  customerStage?: string | null;
  /** 時間の印。null／無し＝見ていない */
  timing?: { noBrain?: boolean; stale?: boolean | null; afterStaff?: boolean | null } | null;
  label?: MissLabel | null;
  /** 辞書のずれ（呼ぶ側が決める短い印・例 picker:other_room_check）。null／無し＝見ていない */
  dictGaps?: readonly string[] | null;
};

export type MissHit = { layer: MissLayer; sub: string };
export type AixMissMark = {
  cause: MissCause;
  causeSub: string;
  direction: MissDirection;
  directionSub: string;
  /** 当たった層を網の順に全部（どう外れたかの H5／H4 も入る） */
  hits: readonly MissHit[];
  /** 材料が無くて見られなかった層 */
  unseen: readonly MissLayer[];
  /** 上書きの決まりの名前（rw の @ の後）。H6 に当たらなくても rw があれば入る */
  overrideRule: string | null;
  /** repeat の番だけ: ブレインの入力の aixHistory の塊（seen＝見えていたのに繰り返した・empty＝空＝H2・unseen＝記録の前） */
  repeatSeen: "seen" | "empty" | "unseen" | null;
  /** 実際に先に押された AIX の駅 − ブレインの AIX の駅（返信の番は計画の AIX の駅）。どちらかが本線の外なら null */
  stationGap: number | null;
  /** ブレインの AIX かその続きが、その番か72時間以内に出たか（null＝後を見ていない） */
  destSeen: boolean | null;
  /** 実際の最初の AIX（その番に押した・文で行った AIX のうちブレインと違う物。無ければ後で最初に押された AIX）。返信の番はその番に押した AIX */
  firstAix: string | null;
  /** 行き先（ブレインの AIX かその続き・返信の番は計画の AIX）が出るまでの時間。その番に押した＝0・72時間に出ない／後を見ていない＝null */
  destH: number | null;
  /** 層でない注記（draft_same＝ブレインの下書きの文はそのまま送られた） */
  notes: readonly string[];
  why: string;
};

const uniq = <T,>(xs: readonly T[]): T[] => [...new Set(xs)];
const nonNull = <T,>(v: T | null | undefined): v is T => v != null;

/** AIX の鍵（"aix:" と "/ピッカー" を外す）。返信・空・unknown は null */
export function aixKeyOf(s: string | null | undefined): string | null {
  const t = String(s ?? "").trim();
  if (!t || t.startsWith("reply:")) return null;
  const k = t.replace(/^aix:/, "").split("/")[0].trim();
  return k && k !== "unknown" && k !== "返信" && k !== "-" && k !== "null" ? k : null;
}

type Act = { isAix: boolean; key: string | null; h: number };
function actsOf(xs: readonly NearAct[] | null | undefined, maxH: number): Act[] | null {
  if (xs == null) return null;
  return xs
    .filter((a) => a != null && Number.isFinite(a.h) && a.h > 0 && a.h <= maxH)
    .map((a) => { const s = String(a.act ?? "").trim(); const isAix = s.startsWith("aix:"); return { isAix, key: isAix ? aixKeyOf(s) : null, h: a.h }; })
    .sort((a, b) => a.h - b.h);
}

// ── 駅（地図の正本から）──
/** AIX の鍵 → 本線の駅の番号（その AIX が next.aix に最初に出る駅）。本線の外の AIX は入らない */
export function aixStationsOf(nodes: Readonly<Record<string, RouteNode>> = ROUTE_NODES, main: readonly RouteNodeId[] = MAIN_ROUTE): ReadonlyMap<string, number> {
  const m = new Map<string, number>();
  main.forEach((id, i) => { for (const k of nodes[id]?.next.aix ?? []) if (!m.has(k)) m.set(k, i); });
  return m;
}
export const AIX_STATIONS: ReadonlyMap<string, number> = aixStationsOf();
/** ブレインの AIX の続き＝駅の +1〜+2 にある AIX */
export function aixContinuationOf(key: string | null | undefined, stations: ReadonlyMap<string, number> = AIX_STATIONS): string[] {
  const s = key ? stations.get(key) : undefined;
  if (s == null) return [];
  return [...stations].filter(([, i]) => i > s && i <= s + 2).map(([k]) => k);
}

/** 物件の束（two-message-plan の aixFamilyKey の property_bundle と同じ2つ） */
const PROPERTY_BUNDLE: ReadonlySet<string> = new Set(["property_send", "property_recommendation"]);
export function sameAixLoose(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && (a === b || (PROPERTY_BUNDLE.has(a) && PROPERTY_BUNDLE.has(b)));
}
/** 1回きりの手（前14日に押されていれば repeat）。物件の送り・確認のように何度も押す物は入れない（統括役 12/25 の読み (1)） */
export const ONE_SHOT_AIX: ReadonlySet<string> = new Set(["condition_hearing", "estimate_sheet", "viewing_invite", "meeting_place", "greeting_viewing", "application_push"]);
const VIEWING_AIX: ReadonlySet<string> = new Set(["viewing_invite", "meeting_place", "greeting_viewing"]);
/** W2 の文の型 → 同じ一手の AIX（文で誘った＝AIX の中身を文で送った） */
export const REPLY_INTENT_AIX: Readonly<Record<string, string>> = { invite_viewing: "viewing_invite", invite_estimate: "estimate_sheet", invite_apply: "application_push" };

// ── 上書きの印 ──
export function parseRewrite(rw: string | null | undefined): { llm: string | null; fin: string | null; by: string | null } | null {
  const s = String(rw ?? "").trim();
  const at = s.indexOf("@");
  if (!s || at < 0) return null;
  const [l, f] = s.slice(0, at).split("→");
  const by = s.slice(at + 1).trim();
  return { llm: aixKeyOf(l), fin: aixKeyOf(f), by: by && by !== "-" ? by : null };
}
/**
 * 上書きの決まりの名前（decision_source・rw の @ の後）→ 下げる家族（override-demote の DEMOTE_ENV）。
 *   brain-core の applyOverride の家族と出所の組から作った（試験が brain-core の字の組と照らす）。無い＝下げるスイッチがまだ無い決まり
 */
const OVERRIDE_FAMILY_BY_SRC: ReadonlyArray<readonly [RegExp, OverrideFamily]> = [
  [/^signal:scene_S3_guarantor\b/, "signal_guarantor"],
  [/^signal:scene_S11_room_photo\b/, "signal_room_photo"],
  [/^signal:(?:viewing_flow_date_wish\b|scene_S3(?:_|$))/, "signal_date_wish_s3"],
  [/^signal:(?:viewing_flow_|scene_S2(?:_|$)|scene_S11(?:_|$))/, "signal_decided"],
  [/^signal:/, "signal"],
  [/^promise:/, "staff_promise"],
  [/^correction:image_only\b/, "image_only"],
  [/^rule:procedure_question/, "procedure_move_in"],
  [/^rule:closed_ack_wait\b/, "closed_ack_wait"],
  [/^rule:viewing_day_ack\b/, "viewing_day_ack"],
  [/^guard:(?:not_pickup_turn|estimate_to_reply|guarantor_as_condition|viewing_to_reply|online_viewing_ack)|\+(?:estimate|viewing)_to_reply\b/, "turn_route_guards"],
  [/^rule:answerable_direct\b/, "answerable_direct"],
  [/^rule:two_stage_promise\(brought_estimate/, "brought_estimate"],
  [/^rule:two_stage_promise\(work_support/, "work_support"],
  [/^rule:two_stage_promise\b/, "two_stage_promise"],
  [/^rule:search_(?:exhausted|split)\b/, "search_exhausted"],
  [/^rule:customer_will_send\b/, "customer_will_send_viewing"],
];
export function overrideFamilyOf(src: string | null | undefined): { family: OverrideFamily; env: string } | null {
  const s = String(src ?? "").trim();
  if (!s) return null;
  const hit = OVERRIDE_FAMILY_BY_SRC.find(([re]) => re.test(s));
  return hit ? { family: hit[1], env: DEMOTE_ENV[hit[1]] } : null;
}

// ── 段 ──
export const CHECKPOINT_PHASES = ["hearing", "proposing", "viewing", "applying", "contract"] as const;
/** customer-state の段の順（dropped は外す。試験が customer-state の STAGE_LABEL と照らす） */
export const STAGE_ORDER: readonly CustomerStage[] = ["first", "searching", "proposing", "interested", "estimate_sent", "viewing_arranging", "viewing_scheduled", "viewed", "apply_prep", "applying", "won"];
function stagePhaseOf(s: string | null | undefined): number | null {
  const v = String(s ?? "") as CustomerStage;
  if (v === "first" || v === "searching") return 0;
  if (v === "proposing" || v === "interested" || v === "estimate_sent") return 1;
  if (VIEWING_CUSTOMER_STAGES.has(v)) return 2;
  if (v === "apply_prep" || v === "applying") return 3;
  if (v === "won") return 4;
  return null;
}
/** 押した事が決定論の段の下限になる節目の AIX（2026-12-25 W1 #1733 E: 下限の案の夜の数え scripts/lib/apply-stage-audit.ts が同じ線で読むので export） */
export const MILESTONE_STAGE: Readonly<Record<string, CustomerStage>> = { estimate_sheet: "estimate_sent", viewing_invite: "viewing_arranging", meeting_place: "viewing_scheduled", application_push: "apply_prep" };

type BlockState = "present" | "empty" | "absent";
function blockState(b: MissBlocks, name: string): BlockState {
  if ((b.chars?.[name] ?? 0) > 0) return "present";
  if ((b.empty ?? []).includes(name)) return "empty";
  return "absent";
}

/** 中身が同じ（順番の外れでない）H7 の印 */
const LABEL_SAME_SUBS: ReadonlySet<string> = new Set(["by_text", "via_hand", "mis_press", "in_window", "same_family", "property_bundle", "pickup_type_empty", "by_text_intent"]);

type Dir = { dir: MissDirection; sub: string; gap: number | null; destSeen: boolean | null; firstAix: string | null; destH: number | null };
function directionOf(x: AixMissInput, B: string | null, nowKeys: readonly string[], after: Act[] | null, before: Act[] | null, rw: ReturnType<typeof parseRewrite>, st: ReadonlyMap<string, number>): Dir {
  const stOf = (k: string | null | undefined): number | null => (k ? st.get(k) ?? null : null);
  const minSt = (ks: readonly string[]): number | null => { const xs = ks.map(stOf).filter(nonNull); return xs.length ? Math.min(...xs) : null; };
  const anyAixAfter = (after ?? []).some((a) => a.isAix);
  const firstAfter = after?.find((a) => a.isAix && a.key)?.key ?? null;
  if (x.kind === "unexpected" || !B) {
    // ブレインは返信。行き先＝計画の AIX（次の一手の文に出る AIX・上書きで返信にされた LLM の AIX）
    const intended = uniq([...(x.brainNext ?? []).map(aixKeyOf), rw && rw.llm && !rw.fin ? rw.llm : null].filter(nonNull));
    const isIntended = (k: string | null | undefined): boolean => intended.some((i) => sameAixLoose(i, k));
    const destNow = nowKeys.some(isIntended);
    const destH = destNow ? 0 : after?.find((a) => isIntended(a.key))?.h ?? null;
    const R = (dir: MissDirection, sub: string, gap: number | null, destSeen: boolean | null): Dir => ({ dir, sub, gap, destSeen, firstAix: nowKeys[0] ?? firstAfter, destH });
    if (!intended.length) return R("unknown", "no_brain_aix", null, null);
    const sA = minSt(nowKeys), sI = minSt(intended);
    const gap = sA != null && sI != null ? sA - sI : null;
    if (destNow) return R("same_dest", "behind", gap, true);
    if (after == null) return R("unknown", "no_after", gap, null);
    if (destH != null) return R("same_dest", gap != null && gap < 0 ? "skip" : "order_other", gap, true);
    return R("other_dest", nowKeys.length || anyAixAfter ? "elsewhere" : "quiet", gap, false);
  }
  const sB = stOf(B);
  const dest = [B, ...aixContinuationOf(B, st)];
  const inDest = (k: string | null | undefined): boolean => !!k && dest.some((d) => sameAixLoose(d, k));
  const others = nowKeys.filter((k) => !sameAixLoose(k, B));
  const destNow = others.some(inDest);
  const destAfterH = after?.find((a) => inDest(a.key))?.h ?? null;
  const destLater = after == null ? null : destAfterH != null;
  const destSeen = destNow || destLater === true ? true : destLater === false ? false : null;
  const first = others[0] ?? firstAfter;
  const sF = stOf(first);
  const gap = sB != null && sF != null ? sF - sB : null;
  const R = (dir: MissDirection, sub: string): Dir => ({ dir, sub, gap, destSeen, firstAix: first, destH: destNow ? 0 : destAfterH });
  if (ONE_SHOT_AIX.has(B) && (before ?? []).some((a) => sameAixLoose(a.key, B))) return R("same_dest", "repeat");
  if (gap != null && gap < 0) {
    // skip の形（先に前の駅）: 行き先が出れば H5 skip・出ずに会話が続けば H4 skip_back・後を見ていない／会話が静かなら分からない
    if (destSeen === true) return R("same_dest", "skip");
    if (after == null) return R("unknown", "no_after");
    return after.length ? R("other_dest", "skip_back") : R("unknown", "skip_quiet");
  }
  if (destNow) return R("same_dest", "behind");
  if (after == null) return R("unknown", "no_after");
  if (destLater) return R("same_dest", "early");
  return R("other_dest", others.length || anyAixAfter ? "elsewhere" : "quiet");
}

// ── 2027-01-01 作業員W1（台帳 #2217・統括役 01/01「部品の表は今ある対応で足りるかを先に見て、足りない分だけをその正本に足す」）──
//   AIX の種類によらない網（H8 時間切れ・H2 材料が届いていない・H1 AIX の意味・H3 今の位置）を1つずつ関数にし、外れの層（app/lib/miss-layer.ts）が
//   文の外れの番と一致の番（比べの側）にも同じ網を当てる（conditionNetsOf）。aixMissLayerOf は前と同じ順で同じ関数を呼ぶ＝動きは1字も同じ（試験 aix-miss-layer.test.ts）。
/** 網の結果（当たった層と、材料が無くて見られなかった層） */
export type NetResult = { hits: MissHit[]; unseen: MissLayer[] };
/**
 * 見張りの事実の種類（line-watch-judge の FactKind・verdict_detail.facts の字）→ その事実が入るブレインの入力の塊（materials.brain.blocks の名前）。
 *   どの正本の写しでもない訳: 事実の種類と塊を結ぶ表は今どこにも無い（H2 は押した AIX の鍵と塊・part-reach は材料の印と部品・strategy-table は作戦の葉と読み手）。
 *   brain-core で確かめた物だけ入れる: 金額＝送った物件の塊（見積の初期費用を attachEstimates で足す）と会社の事実（仲介手数料）・物件＝送った物件と探した物件。
 *   名前と日時は入る塊が1つに決まらない（お客様の名前・担当の名前・内覧の日時・入居の日）＝入れない（推測で結ばない）
 */
export const FACT_KIND_BLOCKS: Readonly<Record<string, readonly string[]>> = { money: ["sentProps", "companyFacts"], property: ["sentProps", "propertySearch"] };

function timingNet(tm: AixMissInput["timing"]): NetResult {
  const hits: MissHit[] = [], unseen: MissLayer[] = [];
  if (tm == null) unseen.push("H8");
  else {
    if (tm.noBrain) hits.push({ layer: "H8", sub: "no_brain" });
    if (tm.stale === true) hits.push({ layer: "H8", sub: "stale" });
    if (tm.afterStaff === true) hits.push({ layer: "H8", sub: "after_staff" });
  }
  return { hits, unseen };
}
/** H2（その番より前に押された事実が、ブレインの入力の塊に無い）。factKinds（#2217・外れの層だけが渡す）＝その番の竹内さんの文の事実の種類で、種類の塊が全部空なら fact_cut:<種類> */
function materialNet(bl: MissBlocks | null, before: Act[] | null, factKinds?: readonly string[] | null): NetResult {
  const hits: MissHit[] = [], unseen: MissLayer[] = [];
  if (bl == null || before == null) unseen.push("H2");
  else {
    const keys = before.filter((a) => a.isAix).map((a) => a.key);
    if (keys.length && blockState(bl, "aixHistory") === "empty") hits.push({ layer: "H2", sub: "aix_history_cut" });
    if (keys.some((k) => !!k && PROPERTY_BUNDLE.has(k)) && blockState(bl, "sentProps") === "empty") hits.push({ layer: "H2", sub: "sent_props_cut" });
    if (keys.some((k) => !!k && VIEWING_AIX.has(k)) && blockState(bl, "viewings") === "empty" && blockState(bl, "customerState") !== "present") hits.push({ layer: "H2", sub: "viewing_cut" });
  }
  if (bl != null) for (const k of uniq(factKinds ?? [])) {
    const need = FACT_KIND_BLOCKS[k];
    if (need?.length && need.every((n) => blockState(bl, n) === "empty")) hits.push({ layer: "H2", sub: `fact_cut:${k}` });
  }
  // 前の手を見ていなくても事実の種類で当たった番は「見ていない」にしない（factKinds を渡さない AIX の道は当たりが無い＝前と同じ）
  return { hits, unseen: hits.length ? unseen.filter((u) => u !== "H2") : unseen };
}
function catalogNet(bl: MissBlocks | null, dictGaps: readonly string[] | null | undefined): NetResult {
  const hits: MissHit[] = [], unseen: MissLayer[] = [];
  const cat: BlockState = bl ? blockState(bl, "aixCatalog") : "absent";
  if (cat === "empty") hits.push({ layer: "H1", sub: "catalog_cut" });
  for (const g of dictGaps ?? []) if (g) hits.push({ layer: "H1", sub: `dict:${g}` });
  if (cat === "absent" && dictGaps == null) unseen.push("H1");
  return { hits, unseen };
}
function phaseNet(customerStage: string | null | undefined, brainPhase: string | null | undefined, bl: MissBlocks | null, before: Act[] | null): NetResult {
  const hits: MissHit[] = [], unseen: MissLayer[] = [];
  const cs = customerStage ?? bl?.customerStage ?? null;
  const csPhase = stagePhaseOf(cs);
  const bp = brainPhase ? (CHECKPOINT_PHASES as readonly string[]).indexOf(brainPhase) : -1;
  if (csPhase == null || (bp < 0 && before == null)) unseen.push("H3");
  else {
    if (bp >= 0 && Math.abs(bp - csPhase) >= 2) hits.push({ layer: "H3", sub: bp > csPhase ? "phase_ahead" : "phase_behind" });
    const need = Math.max(-1, ...(before ?? []).filter((a) => a.h <= 72 && a.key && MILESTONE_STAGE[a.key]).map((a) => STAGE_ORDER.indexOf(MILESTONE_STAGE[a.key as string])));
    if (need >= 0 && STAGE_ORDER.indexOf(cs as CustomerStage) < need) hits.push({ layer: "H3", sub: "stage_behind" });
  }
  return { hits, unseen };
}
/** 網に渡す物（AIX の種類によらない欄だけ）。factKinds は H2 の fact_cut だけが読む */
export type MissConditionInput = Pick<AixMissInput, "timing" | "blocks" | "before" | "customerStage" | "brainPhase" | "dictGaps"> & { factKinds?: readonly string[] | null };
/** AIX の種類によらない網を H8 → H2 → H1 → H3 の順に当てる（純関数・#2217 の外れの層と一致の番の比べ用）。opt.beforeH は前の窓（既定 14日） */
export function conditionNetsOf(x: MissConditionInput, opt: { beforeH?: number } = {}): NetResult {
  const before = actsOf(x.before, opt.beforeH ?? 14 * 24);
  const bl = x.blocks ?? null;
  const rs = [timingNet(x.timing ?? null), materialNet(bl, before, x.factKinds), catalogNet(bl, x.dictGaps), phaseNet(x.customerStage, x.brainPhase, bl, before)];
  return { hits: rs.flatMap((r) => r.hits), unseen: uniq(rs.flatMap((r) => r.unseen)) };
}

/** AIX の外れ1番の印（原因の軸・どう外れたかの軸）。opt.afterH／beforeH は窓（既定 72時間・14日） */
export function aixMissLayerOf(x: AixMissInput, opt: { afterH?: number; beforeH?: number; stations?: ReadonlyMap<string, number> } = {}): AixMissMark {
  const st = opt.stations ?? AIX_STATIONS;
  const after = actsOf(x.after, opt.afterH ?? 72);
  const before = actsOf(x.before, opt.beforeH ?? 14 * 24);
  const B = x.kind === "unexpected" ? null : aixKeyOf(x.brainAix);
  const hand = aixKeyOf(x.staffHandAix);
  const nowKeys = uniq([hand, ...(x.staffAix ?? []).map(aixKeyOf)].filter(nonNull));
  const rw = parseRewrite(x.rewrite);
  const hits: MissHit[] = [];
  const unseen: MissLayer[] = [];

  // H7 正解の印の揺れ
  const lb = x.label ?? null;
  const intent = x.staffReplyType ? REPLY_INTENT_AIX[String(x.staffReplyType).replace(/^reply:/, "")] ?? null : null;
  // 物件の束: 押した（other）か文で行った（not_pressed の staffHandAix）物件の AIX が、ブレインの物件の AIX と束の中で違うだけ
  const bundle = x.kind !== "unexpected" && !!B && nowKeys.some((k) => k !== B && sameAixLoose(k, B));
  if (lb == null && x.staffReplyType == null && !bundle) unseen.push("H7");
  else {
    const flags: Array<[boolean | undefined, string]> = [
      [lb?.byText, "by_text"], [lb?.viaHand, "via_hand"], [lb?.misPress, "mis_press"], [lb?.inWindow, "in_window"], [lb?.sameFamily, "same_family"],
      [lb?.pair, "pair"], [bundle, "property_bundle"], [lb?.pickupTypeEmpty, "pickup_type_empty"],
      [x.kind === "not_pressed" && !!B && !!intent && sameAixLoose(intent, B), "by_text_intent"], [lb?.noPress, "no_press"], [lb?.unknownAix, "unknown_aix"],
    ];
    for (const [on, sub] of flags) if (on) hits.push({ layer: "H7", sub });
  }

  // H8 時間切れ（#2217: 網の関数を前と同じ順で呼ぶ）
  const push = (r: NetResult) => { hits.push(...r.hits); unseen.push(...r.unseen); };
  push(timingNet(x.timing ?? null));

  // H6 決め打ちの上書き（LLM の一手が実際と合っていた番だけ）
  if (x.rewrite === undefined) unseen.push("H6");
  else if (rw?.by) {
    const agrees = x.kind === "not_pressed"
      ? (rw.llm == null ? hand == null : sameAixLoose(rw.llm, hand))
      : rw.llm != null && nowKeys.some((k) => sameAixLoose(k, rw.llm));
    if (agrees) hits.push({ layer: "H6", sub: rw.by });
  }

  // H2 材料が届いていない（その番より前に押された事実が、ブレインの入力の塊に無い）
  const bl = x.blocks ?? null;
  push(materialNet(bl, before));

  // H1 AIX の意味を知らない
  push(catalogNet(bl, x.dictGaps));

  // H3 今の位置の読み違い
  push(phaseNet(x.customerStage, x.brainPhase, bl, before));

  // どう外れたか（全部の番に付ける）
  const d0 = directionOf(x, B, nowKeys, after, before, rw, st);
  const labelSame = hits.some((h) => h.layer === "H7" && LABEL_SAME_SUBS.has(h.sub));
  const d: Dir = labelSame ? { ...d0, dir: "same_dest", sub: "label_same" } : d0;
  if (d.dir === "same_dest" && d.sub !== "label_same") hits.push({ layer: "H5", sub: d.sub });
  else if (d.dir === "other_dest") hits.push({ layer: "H4", sub: d.sub });
  else if (d.dir === "unknown") unseen.push("H5", "H4");

  const ordered = hits.map((h, i) => ({ h, i })).sort((a, b) => MISS_NET_ORDER.indexOf(a.h.layer) - MISS_NET_ORDER.indexOf(b.h.layer) || a.i - b.i).map((o) => o.h);
  const top = ordered[0] ?? null;
  const cause: MissCause = top ? top.layer : "unknown";
  const causeSub = top ? top.sub : unseen.length ? `unseen:${unseen.join("+")}` : "";
  const repeatSeen = d.sub === "repeat" ? (bl == null ? "unseen" : ({ present: "seen", empty: "empty", absent: "unseen" } as const)[blockState(bl, "aixHistory")]) : null;
  return {
    cause, causeSub, direction: d.dir, directionSub: d.sub, hits: ordered, unseen: uniq(unseen),
    overrideRule: rw?.by ?? null, repeatSeen, stationGap: d.gap, destSeen: d.destSeen, firstAix: d.firstAix, destH: d.destH, notes: lb?.draftSame ? ["draft_same"] : [],
    why: `${MISS_LAYER_NOTE[cause]}${causeSub ? `（${causeSub}）` : ""}／${MISS_DIRECTION_NOTE[d.dir]}（${d.sub}）`,
  };
}

/** 印の自己点検（壊れた印を数えに入れない）。問題の文の一覧（空＝よい） */
export function checkMissMark(m: AixMissMark): string[] {
  const out: string[] = [];
  if (m.cause !== "unknown" && !MISS_NET_ORDER.includes(m.cause)) out.push(`原因の層が網に無い: ${m.cause}`);
  if (!(m.direction in MISS_DIRECTION_NOTE)) out.push(`どう外れたかの値が3つに無い: ${String(m.direction)}`);
  const idx = m.hits.map((h) => MISS_NET_ORDER.indexOf(h.layer));
  if (idx.some((v, i) => i > 0 && v < idx[i - 1])) out.push("当たった層が網の順でない");
  if (m.hits.length ? m.cause !== m.hits[0].layer : m.cause !== "unknown") out.push("原因が最初に当たった層でない");
  if (m.cause === "H5" && m.direction !== "same_dest") out.push("原因 H5 なのに行き先が合うでない");
  if (m.cause === "H4" && m.direction !== "other_dest") out.push("原因 H4 なのに行き先が違うでない");
  if (m.direction === "same_dest" && m.directionSub !== "label_same" && !m.hits.some((h) => h.layer === "H5")) out.push("行き先が合うのに H5 の当たりが無い");
  if (m.direction === "other_dest" && !m.hits.some((h) => h.layer === "H4")) out.push("行き先が違うのに H4 の当たりが無い");
  if (m.hits.some((h) => m.unseen.includes(h.layer))) out.push("当たった層が見ていない層にもある");
  if ((m.directionSub === "repeat") !== (m.repeatSeen != null)) out.push("repeat の番だけに aixHistory の印を付ける");
  return out;
}

// ── 行き過ぎの見張り（#1729 A・統括役 12/25「月ごとの skip 見積→確認 と behind 確認→見積 を並べる見張りの1行」）──
/** 番の印の行（台本の --json と同じ欄）。brain＝ブレインの AIX の鍵（返信の番は「返信」） */
export type FlipRow = { at: string; brain: string | null; firstAix: string | null; directionSub: string };
const SKIP_SHAPE: ReadonlySet<string> = new Set(["skip", "skip_back", "skip_quiet"]);
/**
 * 前の直しが反対側へ行き過ぎていないかを月ごとに並べる（JST の月）。ahead＝先の駅の AIX・back＝前の駅の AIX（例 見積書 と 物件確認した）。
 *   前へ出すぎ（ahead）: ブレインは ahead、実際は先に back を押した skip の形（skip・skip_back・skip_quiet）
 *   遅れ（lag）: ブレインは back、実際は ahead を押した behind
 *   どちらかが月をまたいで増え、もう片方が減ったら、寄せた直しが反対側へ越えた合図（9〜10月 lag 竹内さん 11 → 11月以降 ahead 25 の型）
 */
export function flipByMonth(rows: readonly FlipRow[], ahead: string, back: string): Array<{ month: string; ahead: number; lag: number }> {
  const m = new Map<string, { ahead: number; lag: number }>();
  for (const r of rows) {
    const t = Date.parse(r.at);
    if (!Number.isFinite(t)) continue;
    const isAhead = r.brain === ahead && r.firstAix === back && SKIP_SHAPE.has(r.directionSub);
    const isLag = r.brain === back && r.firstAix === ahead && r.directionSub === "behind";
    if (!isAhead && !isLag) continue;
    const month = new Date(t + 9 * 3_600_000).toISOString().slice(0, 7);
    const c = m.get(month) ?? { ahead: 0, lag: 0 };
    if (isAhead) c.ahead++; else c.lag++;
    m.set(month, c);
  }
  return [...m].sort(([a], [b]) => a.localeCompare(b)).map(([month, c]) => ({ month, ...c }));
}
/** 見張りの1行（例「見積書↔物件確認した 2026-09 先へ 6・遅れ 10｜2026-10 …」）。無ければ「該当なし」 */
export function flipLine(rows: readonly FlipRow[], ahead: string, back: string): string {
  const xs = flipByMonth(rows, ahead, back);
  const name = (k: string) => AIX_BUTTON_LABELS[k as keyof typeof AIX_BUTTON_LABELS] ?? k;
  return `${name(ahead)}↔${name(back)} ${xs.length ? xs.map((x) => `${x.month} 先へ ${x.ahead}・遅れ ${x.lag}`).join("｜") : "該当なし"}`;
}

// ── 呼ぶ側の口（本番の見張り・W2 の輪）──
/** ブレインの一手と実際の一手（"aix:<鍵>" か "reply:<型>"）→ 外れの種類（外れでない・返信どうしは null） */
export function missKindOf(brainAct: string | null | undefined, actualAct: string | null | undefined): MissKind | null {
  const b = String(brainAct ?? ""), a = String(actualAct ?? "");
  const bAix = b.startsWith("aix:"), aAix = a.startsWith("aix:");
  if (bAix && aAix) return sameAixLoose(aixKeyOf(b), aixKeyOf(a)) ? null : "other";
  if (bAix && a.startsWith("reply:")) return "not_pressed";
  if (b.startsWith("reply:") && aAix) return "unexpected";
  return null;
}
/** W2 の印の揺れ（turn-outcomes の LabelNoise）→ MissLabel。style_writer は書き手の列で見る（層にしない・統括役 12/25 の読み (3)） */
export function labelFromNoise(noise: readonly string[] | null | undefined): MissLabel {
  const s = new Set(noise ?? []);
  return { pair: s.has("pair") || s.has("reply_with_press"), noPress: s.has("aix_no_press"), unknownAix: s.has("aix_unknown") };
}
/** 本番の見張り（line_watch_turns の verdict・verdict_detail）→ MissLabel と、文で行った AIX（should_be がブレインと違う時の鍵） */
export function labelFromWatch(kind: MissKind, verdict: string | null | undefined, vd: { reason?: string | null; should_be?: { key?: string | null; via?: string | null; match?: boolean | string | null } | null } | null | undefined): { label: MissLabel; staffHandAix: string | null } {
  const r = String(vd?.reason ?? "");
  const sb = vd?.should_be ?? null;
  const match = sb?.match === true || sb?.match === "true";
  const same = verdict === "same" || verdict === "same_meaning";
  const byText = kind === "not_pressed" && (r === "aix_ack_by_text" || r === "aix_estimate_by_text_v2");
  const viaHand = sb?.via === "hand" && match, misPress = sb?.via === "mis_press" && match;
  const inWindow = r === "aix_in_window", sameFamily = r === "aix_same_family_v2";
  const pair = kind === "unexpected" && /(?:^|_)plus_aix$/.test(r);
  const label: MissLabel = {
    byText, viaHand, misPress, inWindow, sameFamily, pair,
    // 文の判定で同じ（下書きの文がそのまま送られた）＝AIX は押されていない・別の AIX だった。印の揺れでなく注記
    draftSame: same && !byText && !viaHand && !misPress && !inWindow && !sameFamily && !pair,
  };
  const staffHandAix = sb && !match && (sb.via === "hand" || sb.via === "mis_press") ? aixKeyOf(sb.key ?? null) : null;
  return { label, staffHandAix };
}
/** ブレインの次の一手の文（suggested_next_steps）に出る AIX【ボタン名】→ 鍵（ボタン名は aix-taxonomy の AIX_BUTTON_LABELS・「（」の前だけでも合う） */
export function aixKeysInSteps(steps: unknown): string[] {
  const xs = Array.isArray(steps) ? steps.map((s) => String(s ?? "")) : typeof steps === "string" ? [steps] : [];
  const byLabel = new Map<string, string>();
  for (const [k, label] of Object.entries(AIX_BUTTON_LABELS)) { byLabel.set(label, k); const head = label.split("（")[0]; if (head && !byLabel.has(head)) byLabel.set(head, k); }
  const out: string[] = [];
  for (const s of xs) for (const m of s.matchAll(/AIX【([^】]{1,30})】/g)) {
    const lab = m[1].trim();
    const k = byLabel.get(lab) ?? byLabel.get(lab.split("（")[0]);
    if (k && !out.includes(k)) out.push(k);
  }
  return out;
}
