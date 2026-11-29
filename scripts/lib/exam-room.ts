// scripts/lib/exam-room.ts — 本番の照らしで「直しに余地があるか」を先に見る（台帳 #684・2026-11-25 作業員L・純関数）
//   統括役の了承の設計: スイッチを積む前に、本番の直近14日の番（line_watch_turns＝ブレインの判断と実際の一手の照らし）から
//   そのスイッチが効く番を数え、その中で実際の一手と食い違った番（verdict=different・partial）＝余地を数える。
//   効く番の決め方（表は scripts/lib/exam-switch-reach.ts の1本・統括役の決め）:
//     ① fixes（直す番）がある時はそれだけ: turn＝お客様の番の文の判定（app/lib/decisions-1103 の同じ関数）・scene＝照らしの場面
//     ② 無ければ 要る材料（needs）が会話にある番・場面の表（返信の下書き）ならブレインが返信を選んだ番
//   決め: 表に無いスイッチがある→決めない（余地が分からない）／余地0→積まない／余地1〜2→後回し／余地3以上→積む
//   入れ方: EXAM_ROOM_GATE=off|warn|on（既定 warn＝記録だけ）。on にするのは前の晩の組になぞって「余地0なのに良くなった組」が0件の時
import { SWITCH_REACH, type SwitchReachDef, type TurnTestId } from "./exam-switch-reach";
import { SWITCH_SCENE } from "./exam-narrow";
import { closedThanksLine, layoutAskLine, farOtherFirstLine } from "../../app/lib/decisions-1103";
import { detectEquipmentQuestion } from "../../app/lib/equipment-question";

export type RoomTurn = {
  conv: string; at: number; isReply: boolean; mismatch: boolean; materials: Readonly<Record<string, number>>;
  /** 照らしの場面（line_watch_turns.scene_key・「返信:質問」「AIX:…」の言葉） */ scene?: string | null;
  /** 2026-11-30 作業員L: お客様の番の文の場面（resolveReplyScene＝試験の問題と brain_decision_logs と同じ言葉 ack・question 等）。fixes.scene と効く問題の場面はこちらで当てる（無ければ scene） */ replyScene?: string | null;
  /** お客様のこの番の文（連投はつなぐ）・直前のこちらの文（読むだけ・報告に出さない） */ text?: string; lastStaff?: string | null;
};
export type RoomDecision = "unknown" | "block" | "defer" | "ok";
export type RoomResult = { decision: RoomDecision; applicable: number; room: number; turns: number; why: string };
export const ROOM_MIN_OK = 3;
/** 2026-11-25 作業員L（なぞりで分かった事）: 本番の効く番がこれより少ない時は決めない。h1118-wish3 は本番の効く番 2・余地0 で「積まない」になったが、試験では2組とも良くなった（試験の問題は本番の14日より前の番から作る＝本番の番が少ないと余地を言えない） */
export const ROOM_MIN_APPLICABLE = 10;

/** 番の文の判定（コードの条件そのもの＝その関数が1行を出す番だけ効く） */
export const TURN_TESTS: Record<TurnTestId, (t: RoomTurn) => boolean> = {
  closed_thanks: (t) => !!closedThanksLine(t.text ?? "", t.lastStaff ?? ""),
  layout_ask: (t) => !!layoutAskLine(t.text ?? ""),
  far_other: (t) => !!farOtherFirstLine(t.text ?? ""),
  // on と off で読みが違う番だけ（同じなら答えも同じ）
  equip_wish: (t) => JSON.stringify(detectEquipmentQuestion(t.text ?? "", { EQUIPMENT_WISH_LOOKUP: "on" })) !== JSON.stringify(detectEquipmentQuestion(t.text ?? "", { EQUIPMENT_WISH_LOOKUP: "off" })),
};

export function roomGateMode(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): "off" | "warn" | "on" {
  const v = (env.EXAM_ROOM_GATE ?? "").trim().toLowerCase();
  return v === "off" ? "off" : v === "on" ? "on" : "warn";
}

/** 2026-11-30 作業員L（#684）: 試験の土台（exam-foundation.json）の行から、効く問題が2問以上あるスイッチの場面（効く問題の主な場面）。表に無いスイッチの効く番の代わり（EXAM_ROOM_EFF_SCENE・既定 off） */
export function effScenesOf(rows: ReadonlyArray<{ sw: string; effN?: number; scene?: string | null }>, minEff = 2): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const r of rows) if ((r.effN ?? 0) >= minEff && r.scene) out[r.sw] = [r.scene];
  return out;
}
// 2026-11-30 統括役の決め: 試験の側だけの物＝既定 on（=off で戻す）
export const roomEffSceneOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}) => (env.EXAM_ROOM_EFF_SCENE ?? "").trim().toLowerCase() !== "off";
export function roomOf(o: { onSwitches: readonly string[]; turns: readonly RoomTurn[]; table?: Record<string, SwitchReachDef>; scene?: Readonly<Record<string, { where: string }>>; minApplicable?: number; effScenes?: Readonly<Record<string, readonly string[]>> }): RoomResult {
  const table = o.table ?? SWITCH_REACH, scene = o.scene ?? SWITCH_SCENE;
  const sw = o.onSwitches.filter(Boolean);
  if (!sw.length) return { decision: "unknown", applicable: 0, room: 0, turns: o.turns.length, why: "on のスイッチが無い" };
  const inTable = (s: string) => !!(table[s]?.fixes?.turn || table[s]?.fixes?.scene?.length || table[s]?.needs?.length || scene[s]);
  const known = (s: string) => inTable(s) || !!o.effScenes?.[s]?.length;
  const unknown = sw.filter((s) => !known(s));
  if (unknown.length) return { decision: "unknown", applicable: 0, room: 0, turns: o.turns.length, why: `材料・場面の表に無いスイッチ（${unknown.join(",")}）＝効く番が分からない` };
  if (!o.turns.length) return { decision: "unknown", applicable: 0, room: 0, turns: 0, why: "本番の照らしの番が無い" };
  const appliesOne = (s: string, t: RoomTurn): boolean => {
    const sc = String(t.replyScene ?? t.scene ?? "");
    if (!inTable(s)) return (o.effScenes?.[s] ?? []).includes(sc); // 効く問題の場面の番
    const fx = table[s]?.fixes;
    if (fx?.turn || fx?.scene?.length) return (fx.turn ? TURN_TESTS[fx.turn](t) : true) && (fx.scene?.length ? fx.scene.includes(sc) : true);
    return (table[s]?.needs ?? []).some((n) => (t.materials[n] ?? 0) > 0) || (scene[s]?.where === "reply_draft" && t.isReply);
  };
  const ap = o.turns.filter((t) => sw.some((s) => appliesOne(s, t)));
  const room = ap.filter((t) => t.mismatch).length;
  const minAp = o.minApplicable ?? ROOM_MIN_APPLICABLE;
  if (ap.length < minAp) return { decision: "unknown", applicable: ap.length, room, turns: o.turns.length, why: `本番の効く番が少ない（${ap.length}/${o.turns.length}・${minAp} 未満）＝余地を言えない` };
  const decision: RoomDecision = room === 0 ? "block" : room < ROOM_MIN_OK ? "defer" : "ok";
  return { decision, applicable: ap.length, room, turns: o.turns.length, why: `効く番 ${ap.length}/${o.turns.length}・食い違い（余地）${room}` };
}

// ─── 2026-11-30 作業員L（#684・統括役の決め）: 照らしの窓を28日に。古い14日はブレインのコードが今と違う＝「新しい14日だけ」と「28日」の両方を出し、
//   決めるのは28日。2つの余地の割合（食い違い÷効く番）が線（仮に20点）より離れていたら決めない（下限10は下げない）
export const ROOM_WINDOW_DAYS = 28, ROOM_RECENT_DAYS = 14, ROOM_GAP_MAX = 0.2;
export type RoomWindows = RoomResult & { recent: RoomResult; wide: RoomResult };
export function roomOfWindows(o: Parameters<typeof roomOf>[0], nowMs: number, w: { days?: number; recentDays?: number; gapMax?: number } = {}): RoomWindows {
  const days = w.days ?? ROOM_WINDOW_DAYS, recentDays = w.recentDays ?? ROOM_RECENT_DAYS, gapMax = w.gapMax ?? ROOM_GAP_MAX;
  const wide = roomOf({ ...o, turns: o.turns.filter((t) => t.at < nowMs && t.at >= nowMs - days * 86_400_000) });
  const recent = roomOf({ ...o, turns: o.turns.filter((t) => t.at < nowMs && t.at >= nowMs - recentDays * 86_400_000) });
  const why = `${days}日: ${wide.why}／新しい${recentDays}日: ${recent.why}`;
  if (wide.decision === "unknown") return { ...wide, why, recent, wide };
  const rate = (r: RoomResult) => (r.applicable ? r.room / r.applicable : 0);
  const minAp = o.minApplicable ?? ROOM_MIN_APPLICABLE;
  if (recent.applicable >= minAp && Math.abs(rate(wide) - rate(recent)) > gapMax) {
    return { ...wide, decision: "unknown", why: `新旧の余地の割合が ${Math.round(Math.abs(rate(wide) - rate(recent)) * 100)}点離れている（線 ${Math.round(gapMax * 100)}点）＝決めない・${why}`, recent, wide };
  }
  return { ...wide, why, recent, wide };
}
