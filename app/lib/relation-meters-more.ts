// app/lib/relation-meters-more.ts — お客様ごとの関係の地図（台帳 #878）の残りの3つ: ①進み ③温度 ⑤見込み（作業員W4・2026-12-15・純関数・LLM/DB なし）
//
// 棚卸し（2026-12-15 統括役の頼み）: ②信頼・④打った手と効きは作業員L の relation-meters.ts と作業員D の relation-wire.ts（RELATION_*_LINE 4本・既定 off）で作ってある。
//   残りの3つは、部品がばらばらにあるのに「関係の数」として1つに並んでいなかった:
//     ①進み   = 申込までの地図（apply-route-map の resolveRouteNode／resolveRouteBranch・MAIN_ROUTE）。駅の名前は統括の入口に出ている（印 route_*・deal_flow_intake）が「本線の何駅目・申込まで残り何駅」は無かった
//     ③温度   = customer-reaction-predict の readCustomerMind（temperature 高/中/低・tempWhy）＋ apply-readiness の申込の近さ（low/warm/hot）＋ flow-signals（遅くなった・短くなった・絵文字が消えた 等）
//     ⑤見込み = brain-attention の classifyTarget（竹内さんの🌟の決まり: ①内覧済み ②審査落ち ③新規 ④物件検索中）と hotDropOf（追客3回無視・長く無言で外す＝離れそう #805）
//   ここは3つを決まった形の数にして、relation-meters と同じ「事実の1行」にするだけ。何をせよとは書かない・高い低いの重みは付けない
//   （重みは #878 ③ で deal_outcomes の申込に届いた合図と照らして決める）。入力は呼ぶ側が既に計算した値を渡す（ここで会話を読み直さない）。
//   スイッチ RELATION_MORE_LINE（既定 off・段階で読む）。配線は brain-core の relation-wire の呼び出しの中（focusLine の後ろ・行は増やさない・統括役の決め 12/15）。
//   申込以降の会話には使わない（呼ぶ側で外す。審査落ちの切り替えだけは classifyTarget が残す）。
import { MAIN_ROUTE, ROUTE_NODES, ROUTE_BRANCHES, type RouteNodeId, type RouteBranchId } from "./apply-route-map";
import { readCustomerMind, type Temperature } from "./customer-reaction-predict";
import type { ApplyLevel } from "./apply-readiness";
import { detectFlowSignals, type FlowSignalKind } from "./flow-signals";
import { TARGET_TIER_LABEL, TARGET_TIER_RANK, classifyTarget, type TargetTier } from "./brain-attention";
import { brainHotDrop, ignoredFollowUpStreak, FOLLOWUP_AIX_TYPES } from "./brain-hot-drop";
import { stagedOn } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const RELATION_MORE_SWITCH = "RELATION_MORE_LINE";
export const RELATION_MORE_MARK = "relation_more";
export const relationMoreOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("RELATION_MORE_LINE", env); // 2026-12-16 W1: 名前を直書き（stage-coverage が数える・RELATION_MORE_SWITCH と同じ）

// ─── ①進み ─────────────────────────────────────────────────────────────
export type ProgressMeter = { node: RouteNodeId; name: string; step: number | null; total: number; remaining: number | null; branch: { id: RouteBranchId; name: string } | null };
const APPLY_GOAL: RouteNodeId = "applying";
/** 本線の何駅目・申込（申込の手続き中）まで残り何駅。本線に無い駅（won 等）は step を null に。分かれ道は名前だけ添える */
export function progressMeterOf(i: { node: RouteNodeId | null; branch?: RouteBranchId | null }): ProgressMeter | null {
  if (!i.node) return null;
  const idx = MAIN_ROUTE.indexOf(i.node), goal = MAIN_ROUTE.indexOf(APPLY_GOAL);
  const br = i.branch ? ROUTE_BRANCHES[i.branch] : null;
  return {
    node: i.node, name: ROUTE_NODES[i.node]?.name ?? i.node,
    step: idx >= 0 ? idx + 1 : null, total: goal + 1,
    remaining: idx >= 0 ? Math.max(0, goal - idx) : null,
    branch: br ? { id: br.id, name: br.name } : null,
  };
}

// ─── ③温度 ─────────────────────────────────────────────────────────────
export const FLOW_KIND_JA: Readonly<Record<FlowSignalKind, string>> = {
  repeat_q: "同じ質問の繰り返し", sent_ignored: "送った物件に反応なし", sent_reacted: "送った物件に反応あり",
  slower: "返事が遅くなった", shorter: "返事が短くなった", emoji_gone: "絵文字が消えた", consult: "相談相手の気配",
};
export type TemperatureMeter = { temperature: Temperature | null; why: string[]; applyLevel: ApplyLevel | null; signals: string[] };
/** 呼ぶ側が計算済みの3つ（readCustomerMind・detectApplyReadiness・detectFlowSignals）を並べるだけ。どれも無ければ null */
export function temperatureMeterOf(i: { mind?: { temperature: Temperature; tempWhy?: readonly string[] } | null; applyLevel?: ApplyLevel | null; flowKinds?: readonly FlowSignalKind[] | null }): TemperatureMeter | null {
  const signals = [...new Set(i.flowKinds ?? [])].map((k) => FLOW_KIND_JA[k] ?? k);
  const m = i.mind ?? null;
  if (!m && !i.applyLevel && !signals.length) return null;
  return { temperature: m?.temperature ?? null, why: [...(m?.tempWhy ?? [])].slice(0, 2), applyLevel: i.applyLevel ?? null, signals };
}

// ─── ⑤見込み ───────────────────────────────────────────────────────────
export type ProspectMeter = { tier: TargetTier | null; label: string | null; rank: number | null; reason: string | null; drop: { reason: string } | null };
/** classifyTarget（🌟の段）と hotDropOf（外す理由）の答えを並べる。両方無ければ null */
export function prospectMeterOf(i: { target?: { tier: TargetTier; reason: string } | null; hotDrop?: { drop: boolean; reason: string | null } | null }): ProspectMeter | null {
  const t = i.target ?? null;
  const drop = i.hotDrop?.drop ? { reason: i.hotDrop.reason ?? "理由なし" } : null;
  if (!t && !drop) return null;
  return { tier: t?.tier ?? null, label: t ? TARGET_TIER_LABEL[t.tier] : null, rank: t ? TARGET_TIER_RANK[t.tier] : null, reason: t?.reason ?? null, drop };
}

const APPLY_JA: Record<ApplyLevel, string> = { low: "低", warm: "中", hot: "高" };
/** 事実の1行（何をするかは書かない・重みなし）。どれも無ければ空 */
export function relationMoreLine(p: ProgressMeter | null, t: TemperatureMeter | null, s: ProspectMeter | null): string {
  const parts: string[] = [];
  if (p) parts.push(`進み: ${p.name}${p.step != null ? `（本線 ${p.step}/${p.total}駅・申込まで残り${p.remaining}駅）` : "（本線の外）"}${p.branch ? `・分かれ道 ${p.branch.name}` : ""}`);
  if (t) {
    const xs: string[] = [];
    if (t.temperature) xs.push(`今の束 ${t.temperature}${t.why.length ? `（${t.why.join("・")}）` : ""}`);
    if (t.applyLevel) xs.push(`申込の近さ ${APPLY_JA[t.applyLevel]}`);
    if (t.signals.length) xs.push(`流れの合図 ${t.signals.join("・")}`);
    parts.push(`温度: ${xs.join("・")}`);
  }
  if (s) parts.push(`見込み: ${s.label ? `🌟${s.label}（${s.reason}）` : "🌟の段なし"}${s.drop ? `・外す合図 ${s.drop.reason}` : ""}`);
  return parts.length ? `【関係の地図（事実だけ）】${parts.join("｜")}` : "";
}

/** 配線の口（純関数）: off なら数えもしない＝空。印は行の字数 */
export function relationMoreWireOf(i: { on: boolean; progress: Parameters<typeof progressMeterOf>[0]; temperature: Parameters<typeof temperatureMeterOf>[0]; prospect: Parameters<typeof prospectMeterOf>[0] }, marks?: Record<string, number> | null): string {
  if (!i.on) return "";
  const line = relationMoreLine(progressMeterOf(i.progress), temperatureMeterOf(i.temperature), prospectMeterOf(i.prospect));
  if (line && marks) marks[RELATION_MORE_MARK] = line.length;
  return line;
}

// ─── 番ごとの組み立て（brain-core の relation-wire の呼び出しの中から1回呼ぶ・純関数） ─────────────────
// 2026-12-15 作業員W4（統括役の決め: 配線は relation-wire の focusLine の後ろ・brain-core の行は増やさない）:
//   ③温度は今の通から readCustomerMind と detectFlowSignals をここで回す（どちらも純関数・会話の通だけ）。申込の近さは brain-core が計算済みの level を受け取る。
//   ⑤見込みは番の中で確かに分かる物だけ: 内覧に行った（台帳の viewingDone＝内覧後のお礼の時刻）→ classifyTarget の「内覧済み」の線（TARGET_PRIORITY_DAYS 以内）と、
//     追客（FOLLOWUP_AIX_TYPES の AIX）3回続けて返事なし（brainHotDrop）。新規・物件検索中の段は朝の🌟の計算（brain-attention-server）が会話の外の材料
//     （登録日・ブレインの meta・連絡の約束）で決めるので、番の中で作り直さない（足りない材料で段を決めて食い違わないように）。

export type RelationMoreTurnInput = {
  node: RouteNodeId | null;
  msgs: ReadonlyArray<{ sender: string; text: string | null; createdAt: string }>;
  applyLevel: ApplyLevel | null;
  /** 台帳の内覧後のお礼の時刻（viewingDone.thankedAt・無ければ null） */
  viewedAt: string | null;
  aixLogs: ReadonlyArray<{ aix_type: string | null; sent_at: string | null }>;
  status: string | null;
  nowMs: number;
};
export function relationMoreFromTurn(i: RelationMoreTurnInput, marks?: Record<string, number> | null): string {
  const lastCustomerAt = [...i.msgs].reverse().find((m) => m.sender === "customer")?.createdAt ?? null;
  const mind = (() => { try { return readCustomerMind(i.msgs.map((m) => ({ sender: m.sender, text: m.text, createdAt: m.createdAt }))); } catch { return null; } })();
  const flow = (() => { try { return detectFlowSignals({ messages: i.msgs.map((m) => ({ sender: m.sender, text: m.text, created_at: m.createdAt })) }).kinds; } catch { return [] as FlowSignalKind[]; } })();
  const viewed = i.viewedAt ? classifyTarget({ status: i.status, meta: null, lastCustomerAt, lastViewedAt: i.viewedAt, nowMs: i.nowMs }) : null;
  const ignored = ignoredFollowUpStreak(i.aixLogs.filter((a) => a.aix_type && FOLLOWUP_AIX_TYPES.includes(a.aix_type)).map((a) => a.sent_at), lastCustomerAt);
  return relationMoreWireOf({
    on: true,
    progress: { node: i.node },
    temperature: { mind, applyLevel: i.applyLevel, flowKinds: flow },
    prospect: { target: viewed?.tier === "viewed" ? viewed : null, hotDrop: brainHotDrop({ ignored, nowMs: i.nowMs }) },
  }, marks);
}
