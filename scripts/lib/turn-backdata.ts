// scripts/lib/turn-backdata.ts — 近い過去の番の表（conductor_turn_vectors）のバックデータの列を作る（台帳 #1764・純関数・LLM 0・DB 0・本文は返さない）
//
// 2026-12-26 作業員W2（竹内さん 12/26 0時「列を足していい。その形で進めて…根本的な部分をちゃんと磨いて、改善していくっていう仕組みと土台を整える…
//   バックデータをちゃんと整える形で」・統括役 12/26 0時台「足した列を source_key で埋める台本・夜だけ・1回の上限・同じ版は埋め直さない・
//   本文は書かない（列は鍵と札だけ）」・列の意味は migrate-schema 553fad1ca と aeb956917 の注）:
//   理解の書面 ① 形: 順に行う手（行ごとに 地図の位置 → その番の中身と手元の印 → 竹内さんの一手 → 次に起きた事 → 結末 → 向き を並べて1行にする）。分かれ道・合流は無い。
//   ② 前提: 入口＝表の行（source_key＝竹内さんの送信 msg:<id>・turn_at＝その前のお客様の塊の最初の時刻）と、竹内さんの全部の記録の表の写し（会話は頭8字・番の時刻）。
//      （turn_at の正本は app/lib/conductor-turn-vectors.ts の TurnVectorRow・同じ列・2027-01-02 #2252）
//      行と番は tableTurnLinksOf で結ぶ（#1996 から送信の時刻 ±2分の番・正本は rag-vector-compare.rowTurnLinksOf・前は #1726 の A1/A2 と同じお客様の通からの結び方）。結べない行は地図の列（駅・分かれ道・意図・一手）を空のまま＝DB から分かる列だけ。
//      例外: 最初の番（前の番なし＝向きは「最初」）・最後の番（次の番なし＝next_act は空）・窓が閉じていない番（次の通は null・結末は open）・申込以降の番（駅なし）。
//   ③ 入れ物: 列は全部 NULL 可・今の読み（match_conductor_turns・match_conductor_focus）は変えない＝書くだけ。版（backdata_src）が同じ行は埋め直さない。
//      ここは鍵と札だけを返す（お客様の文は種類の判定にだけ使い、返す値に入れない）。
//   ④ 言い直し: 「表の行に、地図のどこで・何が手元にあって・何をして・次に何が起き・結末はどうなり・どちらへ向いていたかを、鍵と札だけで書く」。
//   列の決まり（統括役の注のとおり・足す時は版を上げる）:
//     route_substate … apply-route-substate の細かい状態（turn-aims-after.matchSubstateOf・網は v1＝既定）
//     customer_kind / next_customer_kind … お客様の束の種類（customer-reaction-predict の REACTION_CATS の鍵・#804 の木の深さ3 と同じ）。
//       次の通は竹内さんの送信から48時間（#804 の表と同じ）に来なければ silent・48時間たっていなければ null
//     next_at … お客様の次の通の時刻（48時間の外でも実際の時刻）
//     staff_at_hand … その番の時点のスタッフの手元の印（P 物件ピックアップの完了・T やること・C 予定・F ブレインの AIX 要対応。番の2分前まで・作って5分より後）
//     act_kind … reply｜aix｜both（both＝同じ番に手で送った文か下書きの送信と、押した AIX の両方）
//     aix_pickers … {key: ボタン/ピッカーの鍵, status}（#1736 の turn-pickers・picker_choices の値そのものは書かない＝鍵だけ）
//     outcome_stage … この番の後に同じ相談（deal_outcomes の episode）で一番先まで行った所: won > applied > viewed > viewing_set > lost > stalled > open
//     direction … 番の並びから（地図の主の道 MAIN_ROUTE の上で 前進／足踏み／後退・7日以上あいたら 再開・最初・申込以降）。#878・#745 の部品が出来たら差し替える
//     grasp … その時の把握（台帳 #1769・KB c464b0ad）: 竹内さんが送る前に、ブレインがその番のお客様の通を読んだ判断の記録（brain_decision_logs.digest）を
//       辞書 app/lib/grasp-dictionary.ts の名前の札と数だけにした物（graspOfTurn・本文と名前は入れない）。判断が無い番は null（理由は埋める台本が数える）
import { classifyCustomerBurst, type ReactionCat } from "../../app/lib/customer-reaction-predict";
import { matchSubstateOf } from "../../app/lib/turn-aims-after";
import { MAIN_ROUTE } from "../../app/lib/apply-route-map";
import { GRASP_DICT_VERSION, type GraspCell } from "../../app/lib/grasp-dictionary";
import { TURN_METERS_VERSION, type TurnMeters } from "./turn-meters";
import { TURN_BACKPLAN_VERSION, type LaterStation, type TurnBackplan } from "./turn-backplan";
import { substateDecisionOf, substateNetV2Of, substateSrcTagOf, type SubstateMode, type SubstateSrc } from "./turn-substate-src";
import { rowTurnLinksOf, type RowTurnLinks } from "./rag-vector-compare";
import { turnOutcomeOf, type Milestones } from "./turn-outcomes";

// @2（12/26 00時台）: outcome に番の時刻 at を足した（毎朝の点検が同じ時刻で結末を数え直せる）
// @3（12/26 02時台）: grasp（その時の把握・辞書の版を src に入れる＝辞書の版が上がったら埋め直す）を足した
// @4（12/26 04時台・#878）: direction_detail.meters（その番の時点のお客様ごとの関係の5つのメーター・scripts/lib/turn-meters.ts・札と数だけ）を足した
// @5（12/26 昼・#745）: direction_detail.plan（その番の時点の申込から逆算した計画・scripts/lib/turn-backplan.ts）・later（実際に変わった駅）を足し、
//   null だった days_to_move_in（その時点の入居の時期まで何日）と outlook（間に合い方の札）を埋めた
export const BACKDATA_VERSION = "turn-backdata@5";
/** 埋めた台本と版（同じ版の行は埋め直さない・メーター・計画・辞書の版も入れる＝どれかが上がったら埋め直す。grasp は最後のまま＝読む側が endsWith で見る）
 *  2026-12-27 作業員W2（#1941 (b)）: 網の印は札の出どころのスイッチで決める（off＝今まで通り sub:v1／on＝sub:v2keep・turn-substate-src.substateSrcTagOf）
 *  2026-12-28 作業員W2（#2002 ③・統括役 12/28 13時台の OK「写しを毎晩取り直さない」「写しに番の無い行だけ、今の記録の番で埋める（送信の時刻 ±2分・出どころの札を分ける）」）:
 *    from＝番の出どころ。pin＝写し（full-record-pin・今まで通り）／rec＝今の全部の記録（写しに番が無い行だけ・名は <地図の版>-<記録の日>）。
 *    頭（BACKDATA_VERSION|）は同じ＝毎朝の点検の版の数えはそのまま。rec の行は写しの版と違う＝毎晩作り直す（記録は毎晩作り直すので、その晩の記録に合わせる） */
export type BackdataTurnFrom = "pin" | "rec";
export const backdataSrcOf = (pinName: string, subMode: SubstateMode = "off", from: BackdataTurnFrom = "pin"): string => `${BACKDATA_VERSION}|${from}:${pinName}|${substateSrcTagOf(subMode)}|meters:${TURN_METERS_VERSION}|plan:${TURN_BACKPLAN_VERSION}|grasp:${GRASP_DICT_VERSION}`;

const MIN = 60_000, H = 3_600_000, D = 24 * H;
/** 次の通の窓（#804 の木・audit-next-line-ready と同じ48時間） */
export const NEXT_REPLY_WINDOW_MS = 48 * H;
/** 止まり（turn-outcomes の stop7 と同じ7日） */
export const STALL_MS = 7 * D;
/** 再開とみなす前の番からの間 */
export const RESUME_GAP_MS = 7 * D;

export type BdMsg = { id: string; sender: string; text: string | null; atMs: number; /** 行動台帳を組み直す時だけ（#878 のメーター） */ isAix?: boolean; lineMessageId?: string | null };
export type BdTurn = {
  conv: string; n?: number; at: string; scope?: string | null; station?: string | null; branch?: string | null;
  aim?: string[] | null; act?: string | null; signal?: string[] | null;
  moves?: { sent_line?: number; pressed_aix?: number; edited_draft?: number } | null;
};
export type BdPick = { key: string | null; status: string };
export type BdDeal = {
  episode_no: number; started_at: string | null; ended_at?: string | null;
  viewing_at?: string | null; viewing_held_at?: string | null; applied_at?: string | null; screening_at?: string | null;
  won_at?: string | null; lost_at?: string | null; result?: string | null; max_stage?: string | null;
};
/** 手元の印の出来事（会話ごと・時刻は ms）。s: pick=物件ピックアップの完了・task=line_tasks・cal=calendar_events・flag=aix_action_items・aix=aix_usage_logs */
export type BdEvent = { s: "pick" | "task" | "cal" | "flag" | "aix"; ty: string | null; st: string | null; t0: number | null; t1: number | null; due: number | null; n: number | null };
export type BdWin = { reply24: boolean | null; viewing14: boolean | null; apply30: boolean | null; stop7: boolean | null };

export type ActKind = "reply" | "aix" | "both";
export type OutcomeStage = "viewing_set" | "viewed" | "applied" | "won" | "lost" | "stalled" | "open";
export const OUTCOME_STAGES: readonly OutcomeStage[] = ["won", "applied", "viewed", "viewing_set", "lost", "stalled", "open"];
export type Direction = "最初" | "前進" | "足踏み" | "後退" | "止まりそう" | "再開" | "申込以降";
export const DIRECTIONS: readonly Direction[] = ["最初", "前進", "足踏み", "後退", "止まりそう", "再開", "申込以降"];
/** 申込以降の番の向き（書くのはここ・読む側＝map-check・backdata-check はこの名を使う＝名前の辞書 #1966 ⓪-3・字を2か所に書かない） */
export const DIRECTION_AFTER_APPLY: Direction = "申込以降";
export type NextAct = { kind: ActKind | null; aix_type: string | null; pickers: string | null; at: string; h: number };
export type OutcomeJson = {
  /** 結末を数えた番の時刻（竹内さんの番の時刻・無ければ送信の時刻） */
  at: string;
  viewing: string | null; viewing_held: boolean; applied: string | null; won: string | null; lost: string | null;
  days: { viewing: number | null; applied: number | null; won: number | null; lost: number | null };
  result: string | null; max_stage: string | null; episode: number | null; win: BdWin | null; src: "deal_outcomes" | "none";
};
export type DirectionDetail = {
  node: string | null; prev_node: string | null; step: number | null; gap_days: number | null;
  main_idx: number | null; remaining_to_apply: number | null; recent_steps: number[]; days_to_move_in: number | null; outlook: string | null;
  /** その番の時点の5つのメーター（#878・turn-meters の版つき・申込以降と通の無い番は null・渡さない呼び方では欄なし） */
  meters?: TurnMeters | null;
  /** その番の時点の申込から逆算した計画（#745・turn-backplan の版つき・材料と同じ部品・作らない番は null・渡さない呼び方では欄なし）。2手先＝ahead[1]・3手先＝ahead[2] */
  plan?: TurnBackplan | null;
  /** その番より後に実際に変わった駅（3つまで・申込に入ったら applying で終わり・後の事実＝計画の当たりを数える側・渡さない呼び方では欄なし） */
  later?: LaterStation[];
};
export type BackdataCols = {
  map_version: string | null; route_node: string | null; route_branch: string | null; route_substate: string | null;
  /** 札の出どころ（#1941 (b)・BACKDATA_SUBSTATE_KEEP=on の時だけ入る＝off の時は列ごと無い＝今まで通り書かない） */
  route_substate_src?: SubstateSrc | null;
  customer_kind: ReactionCat | null; aims: string[] | null; staff_at_hand: string[] | null; act_kind: ActKind | null;
  aix_type: string | null; aix_pickers: BdPick | null;
  next_customer_kind: ReactionCat | null; next_act: NextAct | null; next_at: string | null;
  episode_no: number | null; outcome_stage: OutcomeStage | null; outcome: OutcomeJson | null;
  direction: Direction | null; direction_detail: DirectionDetail | null;
  grasp: GraspCell | null;
  backdata_at: string; backdata_src: string;
};
/** 埋まりを数える列（backdata_at・backdata_src は数えない） */
export const BACKDATA_COLS = [
  "map_version", "route_node", "route_branch", "route_substate", "customer_kind", "aims", "staff_at_hand", "act_kind", "aix_type", "aix_pickers",
  "next_customer_kind", "next_act", "next_at", "episode_no", "outcome_stage", "outcome", "direction", "direction_detail", "grasp",
] as const;
export type BackdataCol = (typeof BACKDATA_COLS)[number];

const r1 = (x: number) => Math.round(x * 10) / 10;
const iso = (ms: number) => new Date(ms).toISOString();
const jstDay = (ms: number) => new Date(ms + 9 * H).toISOString().slice(0, 10);
const msOf = (v: string | null | undefined): number | null => { if (!v) return null; const m = Date.parse(v); return Number.isFinite(m) ? m : null; };

// ─── 表の行と写しの番の結び（#1961 A2 ⑤・2026-12-28 作業員W2・統括役 12/28 2時台「違う駅を書くより、駅なしのまま残す方が安全です」）───
/**
 * 結んだ写しの番の時刻（turn.at＝竹内さんの送信の時刻）と、表の行の送信（source_key の通）の時刻の差の上限。
 * matchRowsToTurns は「行の時刻（お客様の通）以後の最初の番（7日の内）」に結ぶので、写しにその行の番が無い時は後の別の番に結んでしまう
 * （12/28: A2 で新しく入った 11行が 10〜91時間後の番に結ばれ、違う駅・結末が書かれるところだった・前から埋まっていた 1,449行は 0行）。
 * #1996 から結びは送信の時刻 ±2分（tableTurnLinksOf）なので、送信の時刻がある行は作りの上でこの線の内。守りは結びの作りが崩れた時の止めとして残す
 * （送信の時刻が無い行は差が比べられない＝今まで通り結ぶ）。
 */
export const TURN_SEND_MAX_MS = 2 * 60_000;
/** 結んだ番が送信から TURN_SEND_MAX_MS より離れていれば結ばない（null＝写しに番が無い扱い）。差が比べられない（送信が見つからない・番の時刻が読めない＝NaN）時は今まで通り結ぶ */
export function turnNearSendOf<T extends { at: string }>(turn: T | null, sendMs: number, maxMs: number = TURN_SEND_MAX_MS): T | null {
  if (!turn) return null;
  const gap = Math.abs(sendMs - Date.parse(turn.at));
  return gap > maxMs ? null : turn;
}
/**
 * #2002 ③（2026-12-28 作業員W2・統括役 12/28 13時台の OK「写しに番の無い行だけ、今の記録の番で埋める（送信の時刻 ±2分・出どころの札を分ける）」）:
 *   pinTurn＝守り（turnNearSendOf）を通した後の写しの番。あればそれ（今まで通り・送信の時刻が読めない行も今まで通り）。
 *   無い時だけ今の全部の記録の番（recTurn）を、送信の時刻 ±maxMs で確かめて使う。送信の時刻が読めない行・番の時刻が読めない番は今の記録では結ばない
 *   （差が比べられない＝7日の窓で後の別の番に結んだ恐れ・#1961 の 11行の型）。12/28: 駅なしの 94行のうち 86 は #1961 ④ で記録に入れた 5〜7月の夜の送信で、12/25 の写しに番が無い。
 */
export function pinOrRecTurnOf<T extends { at: string }>(pinTurn: T | null, recTurn: T | null, sendMs: number, maxMs: number = TURN_SEND_MAX_MS): { turn: T | null; from: BackdataTurnFrom | null } {
  if (pinTurn) return { turn: pinTurn, from: "pin" };
  if (!Number.isFinite(sendMs) || !recTurn || !Number.isFinite(Date.parse(recTurn.at))) return { turn: null, from: null };
  const r = turnNearSendOf(recTurn, sendMs, maxMs);
  return r ? { turn: r, from: "rec" } : { turn: null, from: null };
}
/**
 * #2002 ③: 今の記録の番の行き先の印（写しの turn-outcomes.jsonl と同じ作り＝scripts/rag-map-compare.ts と同じ turnOutcomeOf・範囲の中の番だけ・ほかは null＝写しと同じ）。
 *   今の記録の置き場の turn-outcomes.jsonl は 12/25 の古い物（番の n が今の記録とずれる）なので読まない。snapshotMs＝記録を作った時刻（summary.json の at）
 */
export function recWinOf(t: BdTurn & { nextCustH?: number | null; next?: { kind: string; h: number } | null }, ms: Milestones | null | undefined, snapshotMs: number): BdWin | null {
  if (t.scope !== "in" || !Number.isFinite(snapshotMs)) return null;
  const o = turnOutcomeOf(t, ms, snapshotMs);
  return { reply24: o.reply24, viewing14: o.viewing14, apply30: o.apply30, stop7: o.stop7 };
}

// ─── 遅い返事の行を送信の時刻で結ぶ（#1966・2026-12-28 作業員W2・統括役 12/28 2〜3時台「記録の番に当たらない 18 行の直し（送信の時刻±2分で結ぶ）」
//     「結ぶ物差しは、今夜の守り（送信から2分より離れた番には結ばない）と同じ ±2分にそろえてください」「7日の窓を広げる形にはしないでください。遅い返信を別の番に結ぶ恐れがあるからです」）───
//   12/28 03時の数え: 表の 1,578行のうち 18行（16会話）は、お客様の通から 7.8〜28.3日後の返事（遅い返事）で、1回目の7日の窓の外＝番に結べず駅なしだった。
//   全部の記録にも 12/25 の写しにも、18行とも送信と同じ時刻（差 0秒）の番がある。7日の窓を広げると、写しに番が無い行を後の別の番に結ぶ（A2 の 11行と同じ型）。
//   結び方は #1996 から rag-vector-compare.rowTurnLinksOf（送信の時刻 ±TURN_SEND_MAX_MS の番だけ・取り合いは近い方から・入口は下の tableTurnLinksOf）。ここは送信の時刻の読み方と入口。
/** 表の行の送信の時刻＝outcome.at（埋める時に、番に結べた行は番の時刻＝送信から2分の内・結べない行は送信の時刻を書く＝backdataOf）。無い・読めない＝NaN */
export function rowSendMsOf(outcome: unknown): number {
  const at = outcome && typeof outcome === "object" ? (outcome as { at?: unknown }).at : undefined;
  return typeof at === "string" && at ? Date.parse(at) : Number.NaN;
}

// ─── 表の行と記録の番の結びの入口（#1996・2026-12-28 作業員W2・統括役 12/28 9時台「fill・流れの物差し（flowCheckOf）・audit は同じ結びの関数を呼ぶ（正本は1つ）」）───
/** 送信の時刻が無い行だけに使う窓（お客様の通から7日の内の最初の番・前からの matchRowsToTurns の既定と同じ）。送信の時刻がある行は TURN_SEND_MAX_MS だけで結び、この日数は遅い返事（late）の線にだけ使う */
export const ROW_TURN_MAX_DAYS = 7;
/**
 * 表の行（conductor_turn_vectors）と記録・写しの番を結ぶ1つの入口: 埋める台本 fill-turn-backdata・毎朝の点検の埋まり backdataCheckOf・流れ flowCheckOf・
 * 地図の物差し mapCheckOf が呼ぶ。結び方は rag-vector-compare.rowTurnLinksOf（送信の時刻 ±TURN_SEND_MAX_MS の番・送信の時刻が無い行だけお客様の通から ROW_TURN_MAX_DAYS の内）。
 * 送信の時刻＝source_key の通の時刻。表では outcome.at（rowSendMsOf・埋める時に、送信の通の時刻か、そこから2分の内の番の時刻を書く）。
 * 埋める台本は、この回に作る行の送信の通の時刻を sendMsOf で渡す。返す lite は結びに使った値（地図の物差しが同じ値で送信と番の差を数える）。
 */
export function tableTurnLinksOf<R extends { conversation_id?: string | null; turn_at?: string | null; outcome?: unknown }>(
  rows: ReadonlyArray<R>, turns: ReadonlyArray<{ conv: string; at: string }>, sendMsOf?: (r: R, ri: number) => number,
): RowTurnLinks & { lite: Array<{ conv: string; atMs: number; sendMs: number }> } {
  const lite = rows.map((r, ri) => ({ conv: String(r.conversation_id ?? "").slice(0, 8), atMs: Date.parse(String(r.turn_at ?? "")), sendMs: sendMsOf ? sendMsOf(r, ri) : rowSendMsOf(r.outcome) }));
  return { ...rowTurnLinksOf(lite, turns, TURN_SEND_MAX_MS, ROW_TURN_MAX_DAYS), lite };
}

// ─── お客様の束（表の作りと同じ: 送信の直前に続くお客様の通・12通まで） ─────────────────
/** 送信（index）の直前のお客様の束の文（時刻順）。直前がお客様でなければ空 */
export function burstBefore(msgs: ReadonlyArray<BdMsg>, sendIdx: number, max = 12): string[] {
  const out: string[] = [];
  for (let i = sendIdx - 1; i >= 0 && out.length < max; i--) {
    if (msgs[i].sender !== "customer") break;
    out.unshift(String(msgs[i].text ?? ""));
  }
  return out;
}
/** 送信の後のお客様の次の通: 時刻と、48時間の内なら束の種類（来ない・窓が閉じた＝silent／窓が開いている＝null） */
export function nextCustomerOf(msgs: ReadonlyArray<BdMsg>, sendIdx: number, nowMs: number): { kind: ReactionCat | null; atMs: number | null } {
  const sendMs = msgs[sendIdx]?.atMs;
  if (sendMs === undefined) return { kind: null, atMs: null };
  let k = -1;
  for (let i = sendIdx + 1; i < msgs.length; i++) if (msgs[i].sender === "customer") { k = i; break; }
  if (k < 0) return { kind: nowMs - sendMs >= NEXT_REPLY_WINDOW_MS ? "silent" : null, atMs: null };
  const atMs = msgs[k].atMs;
  if (atMs - sendMs > NEXT_REPLY_WINDOW_MS) return { kind: "silent", atMs };
  const burst: string[] = [];
  for (let i = k; i < msgs.length && msgs[i].sender === "customer"; i++) burst.push(String(msgs[i].text ?? ""));
  return { kind: classifyCustomerBurst(burst), atMs };
}
/** 束の種類（空＝null） */
export function customerKindOf(texts: ReadonlyArray<string>): ReactionCat | null {
  return texts.length ? classifyCustomerBurst(texts) : null;
}
/** 細かい状態の id（網 v1＝既定・環境で変えない） */
export function substateIdOf(texts: ReadonlyArray<string>): string | null {
  return texts.length ? matchSubstateOf(texts.join("\n"), {})?.id ?? null : null;
}

// ─── 竹内さんの一手 ─────────────────────────────────────────
export function actKindOf(t: Pick<BdTurn, "act" | "moves"> | null | undefined): ActKind | null {
  if (!t) return null;
  const sl = t.moves?.sent_line ?? 0, ed = t.moves?.edited_draft ?? 0, pa = t.moves?.pressed_aix ?? 0;
  const act = String(t.act ?? "");
  if ((sl > 0 || ed > 0) && pa > 0) return "both";
  if (act.startsWith("aix:") || pa > 0) return "aix";
  return act ? "reply" : null;
}
/** 押した AIX の型（ボタン）。act の aix:<型>（unknown は除く）→ ピッカーの鍵のボタン */
export function aixTypeOf(t: Pick<BdTurn, "act"> | null | undefined, pick: BdPick | null | undefined): string | null {
  const act = String(t?.act ?? "");
  if (act.startsWith("aix:")) { const ty = act.slice(4).trim(); if (ty && ty !== "unknown") return ty; }
  const k = pick?.key ? pick.key.split("/")[0].trim() : "";
  return k || null;
}
/** 同じ会話の次の竹内さんの番（時刻が後の一番近い番） */
export function nextActOf(t: BdTurn, sameConv: ReadonlyArray<BdTurn>, pickOf: (u: BdTurn) => BdPick | null): NextAct | null {
  const atMs = msOf(t.at);
  if (atMs === null) return null;
  let best: BdTurn | null = null, bestMs = Infinity;
  for (const u of sameConv) { const m = msOf(u.at); if (m !== null && m > atMs && m < bestMs) { best = u; bestMs = m; } }
  if (!best) return null;
  const p = pickOf(best);
  return { kind: actKindOf(best), aix_type: aixTypeOf(best, p), pickers: p?.key ?? null, at: best.at, h: r1((bestMs - atMs) / H) };
}

// ─── 手元の印（12/25 夜の A6 の5つ目の重みの比べと同じ決まり） ────────────────────────
/** 番の時刻の2分前までに起きた事だけ（AIX を送った直後の完了の書き込みを覗かない） */
export const AT_HAND_GUARD_MS = 2 * MIN;
/** 開いている印は番の5分前より前に作られた物だけ */
export const AT_HAND_OPEN_AGE_MS = 5 * MIN;
const TASK_TYPES: ReadonlySet<string> = new Set(["property_check", "estimate_sheet", "property_send"]);
const CAL_TYPES: ReadonlySet<string> = new Set(["estimate_sheet", "property_send", "phone", "application", "viewing"]);
/** その番の時点のスタッフの手元の印（並びは決まった順・同じ印は1つ） */
export function staffAtHandOf(turnMs: number, evs: ReadonlyArray<BdEvent> | null | undefined): string[] {
  const out: string[] = [];
  if (!evs || !Number.isFinite(turnMs)) return out;
  const cut = turnMs - AT_HAND_GUARD_MS;
  // P: 物件ピックアップの完了（24時間の内）で、その後この会話に物件の AIX（物件ピックアップした・物件オススメ）をまだ送っていない
  for (const e of evs) {
    if (e.s !== "pick") continue;
    const f = e.t1 ?? e.t0;
    if (f === null || f > cut || f < turnMs - D) continue;
    const sentAfter = evs.some((a) => a.s === "aix" && a.t1 !== null && a.t1 > f && a.t1 <= cut && (a.ty === "property_send" || a.ty === "property_recommendation"));
    if (!sentAfter) { out.push("P:pickup_unsent"); break; }
  }
  // T: やること（line_tasks）が番の2分前に開いている（5分より前に作られた・14日の内）
  for (const e of evs) {
    if (e.s !== "task" || !e.ty || !TASK_TYPES.has(e.ty)) continue;
    if (e.t0 === null || e.t0 > turnMs - AT_HAND_OPEN_AGE_MS || e.t0 < turnMs - 14 * D) continue;
    if (e.t1 !== null && e.t1 <= cut) continue;
    if (e.st !== "pending" && e.t1 === null) continue;
    out.push(`T:${e.ty}`);
  }
  // C: 予定（calendar_events）が開いていて約束の日が来た（見積・物件・電話・申込は期日が24時間先まで・7日の内／内覧は2時間前〜72時間先）
  for (const e of evs) {
    if (e.s !== "cal" || !e.ty || !CAL_TYPES.has(e.ty)) continue;
    if (e.t0 === null || e.t0 > turnMs - AT_HAND_OPEN_AGE_MS) continue;
    if (e.t1 !== null && e.t1 <= cut) continue;
    if (e.st === "done" && e.t1 === null) continue;
    if (e.due === null) continue;
    const ok = e.ty === "viewing" ? e.due >= turnMs - 2 * H && e.due <= turnMs + 72 * H : e.due <= turnMs + D && e.due >= turnMs - 7 * D;
    if (ok) out.push(`C:${e.ty}`);
  }
  // F: ブレインの AIX 要対応（aix_action_items）が番の2分前に開いている（5分より前に知らせた・7日の内）
  for (const e of evs) {
    if (e.s !== "flag" || !e.ty) continue;
    const t = e.n ?? e.t0;
    if (t === null || t > turnMs - AT_HAND_OPEN_AGE_MS || t < turnMs - 7 * D) continue;
    if (e.t1 !== null && e.t1 <= cut) continue;
    if (e.st !== "pending" && e.t1 === null) continue;
    out.push(`F:${e.ty}`);
  }
  return [...new Set(out)];
}

// ─── 相談の回と結末（deal_outcomes） ───────────────────────────────
/** 番の時刻に開いていた相談（始まりが番より前の一番新しい回・始まりが無い回は一番前とみなす・どれも後なら最初の回） */
export function episodeOf(deals: ReadonlyArray<BdDeal> | null | undefined, turnMs: number): BdDeal | null {
  if (!deals || !deals.length) return null;
  const xs = [...deals].sort((a, b) => a.episode_no - b.episode_no);
  let pick: BdDeal | null = null;
  for (const d of xs) { const s = msOf(d.started_at); if (s === null || s <= turnMs) pick = d; }
  return pick ?? xs[0];
}
/** この番の後の結末（同じ相談の節目のうち番の時刻より後の物・1分の遊び） */
export function outcomeOf(deal: BdDeal | null, turnMs: number, nextCustAtMs: number | null, nowMs: number, win: BdWin | null): { stage: OutcomeStage; json: OutcomeJson } {
  const after = (v: string | null | undefined): number | null => { const m = msOf(v); return m !== null && m >= turnMs - MIN ? m : null; };
  const vSet = after(deal?.viewing_at), vHeld = after(deal?.viewing_held_at);
  const ap = after(deal?.applied_at) ?? after(deal?.screening_at);
  const won = after(deal?.won_at), lost = after(deal?.lost_at);
  const stalled = (nextCustAtMs === null || nextCustAtMs - turnMs > STALL_MS) && nowMs - turnMs >= STALL_MS;
  const stage: OutcomeStage = won !== null ? "won" : ap !== null ? "applied" : vHeld !== null ? "viewed" : vSet !== null ? "viewing_set" : lost !== null ? "lost" : stalled ? "stalled" : "open";
  const vMs = vHeld ?? vSet;
  const dd = (m: number | null) => (m === null ? null : r1((m - turnMs) / D));
  const json: OutcomeJson = {
    at: iso(turnMs),
    viewing: vMs === null ? null : jstDay(vMs), viewing_held: vHeld !== null, applied: ap === null ? null : jstDay(ap), won: won === null ? null : jstDay(won), lost: lost === null ? null : jstDay(lost),
    days: { viewing: dd(vMs), applied: dd(ap), won: dd(won), lost: dd(lost) },
    result: deal?.result ?? null, max_stage: deal?.max_stage ?? null, episode: deal?.episode_no ?? null, win: win ?? null, src: deal ? "deal_outcomes" : "none",
  };
  return { stage, json };
}

// ─── 向き（番の並びから・#878 と #745 の部品が出来たら差し替える） ────────────────────────
const mainIdx = (node: string | null | undefined): number | null => { if (!node) return null; const i = (MAIN_ROUTE as readonly string[]).indexOf(node); return i >= 0 ? i : null; };
const APPLY_IDX = (MAIN_ROUTE as readonly string[]).indexOf("apply_prep");
/** 同じ会話の前の番（時刻順で前・最大 3 つ）から向きを読む。止まりそう＝足踏みの番で、お客様の束が「止まる・検討」か合図に「返事が止まった」 */
export function directionOf(t: BdTurn, prevTurns: ReadonlyArray<BdTurn>, o: { customerKind?: ReactionCat | null } = {}): { direction: Direction | null; detail: DirectionDetail } {
  const atMs = msOf(t.at) ?? NaN;
  const prev = [...prevTurns].filter((u) => { const m = msOf(u.at); return m !== null && m < atMs; }).sort((a, b) => (msOf(a.at) ?? 0) - (msOf(b.at) ?? 0));
  const p = prev.length ? prev[prev.length - 1] : null;
  const cur = mainIdx(t.station), pi = p ? mainIdx(p.station) : null;
  const step = cur !== null && pi !== null ? cur - pi : null;
  const gap = p ? r1((atMs - (msOf(p.at) ?? atMs)) / D) : null;
  const seq = [...prev.slice(-3), t].map((u) => mainIdx(u.station));
  const recent: number[] = [];
  for (let i = 1; i < seq.length; i++) { const a = seq[i - 1], b = seq[i]; if (a !== null && b !== null) recent.push(b - a); }
  const detail: DirectionDetail = {
    node: t.station ?? null, prev_node: p?.station ?? null, step, gap_days: gap, main_idx: cur,
    remaining_to_apply: cur !== null && APPLY_IDX >= 0 ? Math.max(0, APPLY_IDX - cur) : null, recent_steps: recent, days_to_move_in: null, outlook: null,
  };
  let direction: Direction | null = null;
  if (t.scope === "post_apply") direction = DIRECTION_AFTER_APPLY;
  else if (!p) direction = "最初";
  else if (gap !== null && gap * D >= RESUME_GAP_MS) direction = "再開";
  else if (step !== null) {
    if (step > 0) direction = "前進";
    else if (step < 0) direction = "後退";
    else direction = o.customerKind === "stall" || (t.signal ?? []).includes("返事が止まった") ? "止まりそう" : "足踏み";
  }
  return { direction, detail };
}

// ─── 1行にまとめる ────────────────────────────────────────────
export type BackdataInput = {
  nowMs: number; src: string; mapVersion: string | null;
  /** 竹内さんの送信（source_key の通）の時刻と、その会話の通（時刻順）での位置 */
  msgs: ReadonlyArray<BdMsg>; sendIdx: number;
  /** 結べた全部の記録の番（無ければ地図の列は空） */
  turn: BdTurn | null; sameConvTurns: ReadonlyArray<BdTurn>;
  pickOf: (u: BdTurn) => BdPick | null;
  win: BdWin | null;
  deals: ReadonlyArray<BdDeal> | null;
  /** 札の出どころ（#1941 (b)・渡さない呼び方＝今まで通り網 v1・出どころは書かない）。current は表の今の札と出どころ */
  substate?: { mode: SubstateMode; current: { label: string | null; src: string | null } | null };
  events: ReadonlyArray<BdEvent> | null;
  /** その時の把握（app/lib/grasp-dictionary.graspOfTurn の cell・判断を読んでいない／無い番は null か省く） */
  grasp?: GraspCell | null;
  /** その番の時点の5つのメーター（scripts/lib/turn-meters.turnMetersOf・省いた時は direction_detail に欄を足さない） */
  meters?: TurnMeters | null;
  /** その番の時点の逆算の計画（scripts/lib/turn-backplan.turnBackplanOf・省いた時は欄を足さない・outlook はここから） */
  plan?: TurnBackplan | null;
  /** その番より後に実際に変わった駅（scripts/lib/turn-backplan.laterStationsOf・省いた時は欄を足さない） */
  later?: LaterStation[];
  /** その番の時点の入居の時期まで何日（scripts/lib/turn-backplan.moveInAsOfTurn・計画の無い番も埋める・省いた時は null のまま） */
  moveInDays?: number | null;
};
/** 向きの欄（directionOf の detail に、渡された物だけ足す＝省いた呼び方では今までと同じ形） */
function directionDetailOf(base: DirectionDetail, x: Pick<BackdataInput, "meters" | "plan" | "later" | "moveInDays">): DirectionDetail {
  const out: DirectionDetail = { ...base };
  if (x.moveInDays !== undefined) out.days_to_move_in = x.moveInDays;
  if (x.plan !== undefined) { out.outlook = x.plan?.outlook ?? null; out.plan = x.plan; }
  if (x.later !== undefined) out.later = x.later;
  if (x.meters !== undefined) out.meters = x.meters;
  return out;
}
export function backdataOf(x: BackdataInput): BackdataCols {
  const send = x.msgs[x.sendIdx];
  const sendMs = send ? send.atMs : NaN;
  const before = send ? burstBefore(x.msgs, x.sendIdx) : [];
  const ck = customerKindOf(before);
  const nx = send ? nextCustomerOf(x.msgs, x.sendIdx, x.nowMs) : { kind: null, atMs: null };
  const t = x.turn;
  const turnMs = t ? msOf(t.at) ?? sendMs : sendMs;
  const pick = t ? x.pickOf(t) : null;
  const deal = episodeOf(x.deals, turnMs);
  const oc = Number.isFinite(turnMs) ? outcomeOf(deal, turnMs, nx.atMs, x.nowMs, x.win) : null;
  const dir = t ? directionOf(t, x.sameConvTurns, { customerKind: ck }) : null;
  // #1941 (b): on の時だけ表の出どころを読む（llm の札は残す・ほかは網 v2）。off・渡さない時は今まで通り網 v1 で、出どころの列は返さない
  const netV1 = substateIdOf(before);
  const sub = x.substate && x.substate.mode === "on" ? substateDecisionOf({ mode: "on", current: x.substate.current, netV1, netV2: substateNetV2Of(before) }) : null;
  return {
    map_version: t ? x.mapVersion : null,
    route_node: t?.station ?? null,
    route_branch: t?.branch ?? null,
    route_substate: sub ? sub.label : netV1,
    ...(sub && sub.src !== null ? { route_substate_src: sub.src } : {}),
    customer_kind: ck,
    aims: t && t.aim && t.aim.length ? [...t.aim] : null,
    staff_at_hand: x.events ? staffAtHandOf(turnMs, x.events) : null,
    act_kind: t ? actKindOf(t) : null,
    aix_type: t ? aixTypeOf(t, pick) : null,
    aix_pickers: pick ? { key: pick.key, status: pick.status } : null,
    next_customer_kind: nx.kind,
    next_act: t ? nextActOf(t, x.sameConvTurns, x.pickOf) : null,
    next_at: nx.atMs === null ? null : iso(nx.atMs),
    episode_no: deal?.episode_no ?? null,
    outcome_stage: oc?.stage ?? null,
    outcome: oc?.json ?? null,
    direction: dir?.direction ?? null,
    direction_detail: dir ? directionDetailOf(dir.detail, x) : null,
    grasp: x.grasp ?? null,
    backdata_at: iso(x.nowMs),
    backdata_src: x.src,
  };
}

/** 列ごとの埋まり（null は埋まっていない。手元の印の空の配列は「読んで何も無かった」＝埋まった） */
export function fillCountsOf(rows: ReadonlyArray<Partial<Record<BackdataCol, unknown>>>): Record<BackdataCol, number> {
  const out = Object.fromEntries(BACKDATA_COLS.map((c) => [c, 0])) as Record<BackdataCol, number>;
  for (const r of rows) for (const c of BACKDATA_COLS) { const v = r[c]; if (v !== null && v !== undefined) out[c]++; }
  return out;
}
