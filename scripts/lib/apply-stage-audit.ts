// scripts/lib/apply-stage-audit.ts — #1733 E 直す前の数え: ブレインの申込へ！の先走りを止める上限の案と、節目の AIX の後に決定論の段が戻る番の下限の案を、
//   見張りの番（line_watch_turns）で数える純関数（DB も LLM も持たない・本文を持たない・お客様の文はその番の申込の意思の真偽だけ受け取る）
//
// 2026-12-25 作業員W1（台帳 #1733・統括役 12/25 11:37「correctBrainStage は内覧へ上げるだけで、申込への先走りを下げる決定論が無い」・
//   W1 の下調べ 12/25 14時半「直す前に従業員の番を夜に数える（ブレインの段 digest.cp・決定論の段 digest.sg・その後の手）」）:
//   ① 形: 上限＝ブレインの一手（申込へ！）を止めるかの分かれ道／下限＝決定論の段を節目より下げないかの分かれ道。どちらも記録だけ（本番の判断は変えない）
//   ② 前提: 見張りの番の書き手（竹内さん／従業員／不明）・その番に押した AIX（staff_aix）・前後に押した AIX（aix_usage_logs）・
//      ブレインの判断の記録（digest.cp＝checkpoint_stage・digest.sg＝customer-state の段・digest.ar＝地図の 駅|分かれ道|中の段|版 の短い1語・11/23 から）
//   ③ 入れ物: 上限は止める番を 直る（その番も72時間の中でも押さない）／早い（その番は押さず72時間の中で押した＝止めるとその番は合う・行き先は同じ）／
//      壊す（その番に押した・見張りが文で同じと見た）に分け、スタッフだけ申込へ！を押した番は 食い違い（案はそこを禁じる）で別に数える。
//      下限は上げる番のその番の手を 先の手（節目の段から先の AIX）／探し直しの手（物件の送り直し・条件の聞き直し）／間の手／返信だけ に分ける
//   ④ 竹内さんの全部の記録の 申込へ！ 11番は 見積 5・提案中 2・内覧決定 2・興味 1・内覧調整 1＝「内覧の前は出さない」は 7 を壊す（W1 12/25 14時半）。
//      地図（apply-route-map）は申込の意思の番に 提案中・興味・見積 の駅から内覧なしで申込へを許す（altNext）＝案 M は地図どおりの上限
//   読む台本は scripts/audit-apply-stage.ts（夜だけ・DB に書かない）。
import { STAGE_ORDER, MILESTONE_STAGE } from "../../app/lib/aix-miss-layer";
import { ROUTE_NODES, ROUTE_BRANCHES } from "../../app/lib/apply-route-map";

export const APPLY_AIX = "application_push";
export type Writer = "竹内さん" | "従業員" | "不明";
export const WRITERS: readonly Writer[] = ["竹内さん", "従業員", "不明"];
const H = 3_600_000;

export function writerOf(w: string | null | undefined): Writer {
  return w === "takeuchi" ? "竹内さん" : w === "employee" ? "従業員" : "不明";
}
/** customer-state の段の並びの位置（並びの外・空は -1） */
export function stageIdx(s: string | null | undefined): number {
  return s ? (STAGE_ORDER as readonly string[]).indexOf(s) : -1;
}
/** digest.ar（"駅|分かれ道|中の段|版"）→ 駅と分かれ道（空は null） */
export function parseAr(ar: string | null | undefined): { node: string | null; branch: string | null } {
  if (typeof ar !== "string" || !ar.trim()) return { node: null, branch: null };
  const [n, b] = ar.split("|");
  return { node: n?.trim() || null, branch: b?.trim() || null };
}

/** 見張りの1番（夜の台本が JSON の欄を道で切り出して渡す・本文なし） */
export type WatchApplyRow = {
  id: string; conversation_id: string; customer_turn_at: string; customer_last_at: string | null;
  staff_aix: unknown; vd_staff_aix: unknown; decision_id: string | null;
  aix_verdict: string | null; brain_aix: string | null; writer: string | null; bcs: string | null;
};
/** その番の判断の記録の印（digest の cp・sg・ar だけ） */
export type DecisionMarks = { cp: string | null; sg: string | null; ar: string | null };
/** この会話の押した AIX（種類と時刻だけ） */
export type Press = { key: string; t: number };

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const msOf = (v: string | null | undefined): number | null => { const n = v ? Date.parse(v) : NaN; return Number.isFinite(n) ? n : null; };

/** その番に押した AIX（verdict_detail.staff_aix の鍵が先・無ければ staff_aix の aix_type）と、その押した時刻（後の手から外す） */
export function turnPressesOf(r: Pick<WatchApplyRow, "staff_aix" | "vd_staff_aix">): { nowKeys: string[]; nowMs: number[] } {
  const els = (Array.isArray(r.staff_aix) ? r.staff_aix : []) as Array<{ at?: string; aix_type?: string }>;
  const nowMs = els.map((e) => msOf(e?.at ?? null)).filter((v): v is number => v != null);
  const nowKeys = Array.isArray(r.vd_staff_aix)
    ? (r.vd_staff_aix as unknown[]).map(str).filter((v): v is string => !!v)
    : els.map((e) => str(e?.aix_type)).filter((v): v is string => !!v);
  return { nowKeys, nowMs };
}

// ── (i) 申込へ！の先走りの上限 ──
export type PushClass = "合う" | "早い" | "押さない";
export const PUSH_CLASSES: readonly PushClass[] = ["合う", "早い", "押さない"];
export type ApplyRow = {
  conv: string; at: number; writer: Writer;
  /** ブレインの AIX が申込へ！ */
  brainPush: boolean;
  /** その番にスタッフが申込へ！を押した */
  staffPushNow: boolean;
  /** スタッフの手（ブレインが申込へ！の番の分け・スタッフだけの番は その番に押した＝合う） */
  pushClass: PushClass;
  sg: string | null; cp: string | null; node: string | null; branch: string | null;
  /** この会話でその番より前に 見積書送る／内覧日調整・待ち合わせ・内覧挨拶／申込へ！ を押した */
  estimateBefore: boolean; viewingBefore: boolean; pushBefore: boolean;
  /** お客様のその番の文に申込の意思（apply-info-state.isApplyIntentTurn・null＝文が読めない） */
  intent: boolean | null;
};
const VIEWING_PRESS: ReadonlySet<string> = new Set(["viewing_invite", "meeting_place", "greeting_viewing"]);

/** 申込へ！の番（ブレインが申込へ！か、スタッフがその番に押した）→ 上限の数えの1行。どちらでもない番は null */
export function applyRowOf(r: WatchApplyRow, d: DecisionMarks | null, presses: readonly Press[], intent: boolean | null, o: { afterH?: number } = {}): ApplyRow | null {
  const turnMs = msOf(r.customer_turn_at);
  if (turnMs == null) return null;
  const afterH = o.afterH ?? 72;
  const { nowKeys, nowMs } = turnPressesOf(r);
  const brainPush = r.brain_aix === APPLY_AIX;
  const staffPushNow = nowKeys.includes(APPLY_AIX);
  if (!brainPush && !staffPushNow) return null;
  const isNow = (t: number) => nowMs.some((n) => Math.abs(n - t) < 2_000);
  const before = presses.filter((p) => p.t < turnMs);
  const laterPush = presses.some((p) => p.key === APPLY_AIX && p.t > turnMs && p.t <= turnMs + afterH * H && !isNow(p.t));
  const pushClass: PushClass = staffPushNow || (brainPush && r.aix_verdict === "by_text") ? "合う" : laterPush ? "早い" : "押さない";
  const { node, branch } = parseAr(d?.ar);
  return {
    conv: r.conversation_id.slice(0, 8), at: turnMs, writer: writerOf(r.writer), brainPush, staffPushNow, pushClass,
    sg: str(d?.sg) ?? str(r.bcs), cp: str(d?.cp), node, branch,
    estimateBefore: before.some((p) => p.key === "estimate_sheet"),
    viewingBefore: before.some((p) => VIEWING_PRESS.has(p.key)),
    pushBefore: before.some((p) => p.key === APPLY_AIX),
    intent,
  };
}

/** 地図（apply-route-map）が申込へ！を次の一手に持つ所。駅の次・腕の一手／分かれ道の次／申込の意思の時の駅の別の次（altNext） */
const hasPush = (xs: readonly string[] | null | undefined) => !!xs && xs.includes(APPLY_AIX);
export type MapPush = { nodes: readonly string[]; altNodes: readonly string[]; branches: readonly string[] };
type NodeLike = { id: string; next: { aix: readonly string[] }; altNext?: { aix: readonly string[] }; arms?: ReadonlyArray<{ step: { aix: readonly string[] } }> };
type BranchLike = { id: string; next: { aix: readonly string[] } };
/** 地図の駅と分かれ道から、申込へ！を次の一手に持つ所を拾う（試験は作った地図でも当てる） */
export function mapPushOf(nodes: Readonly<Record<string, NodeLike>>, branches: Readonly<Record<string, BranchLike>>): MapPush {
  return {
    nodes: Object.values(nodes).filter((n) => hasPush(n.next.aix) || (n.arms ?? []).some((a) => hasPush(a.step.aix))).map((n) => n.id),
    altNodes: Object.values(nodes).filter((n) => hasPush(n.altNext?.aix)).map((n) => n.id),
    branches: Object.values(branches).filter((b) => hasPush(b.next.aix)).map((b) => b.id),
  };
}
export const MAP_PUSH: MapPush = mapPushOf(ROUTE_NODES, ROUTE_BRANCHES);
/**
 * 地図がその番に申込へ！を許すか（null＝駅の記録が無い・申込の意思が要る駅で文が読めない）。
 *   分かれ道の番は分かれ道の次が駅の次に代わる（地図の決まり）＝分かれ道の次に申込へ！がある時だけ許す
 */
export function mapAllowsPush(node: string | null, branch: string | null, intent: boolean | null, mp: MapPush = MAP_PUSH): boolean | null {
  if (!node && !branch) return null;
  if (branch) return mp.branches.includes(branch);
  if (node && mp.nodes.includes(node)) return true;
  if (node && mp.altNodes.includes(node)) return intent == null ? null : intent;
  return false;
}

export type CapId = "U1" | "U2" | "U3" | "M";
export type Cap = { id: CapId; label: string; blocks: (r: ApplyRow) => boolean | null };
const stageBefore = (s: string | null, limit: string): boolean | null => { const i = stageIdx(s); return i < 0 ? null : i < stageIdx(limit); };
const capU1 = (r: ApplyRow): boolean | null => { const b = stageBefore(r.sg, "estimate_sent"); return b == null ? null : b && !r.estimateBefore; };
const capU2 = (r: ApplyRow): boolean | null => { const b = stageBefore(r.sg, "viewing_scheduled"); return b == null ? null : b && !r.viewingBefore; };
const capU3 = (r: ApplyRow): boolean | null => { const u2 = capU2(r); if (u2 !== true) return u2; if (r.estimateBefore) return false; return r.intent == null ? null : !r.intent; };
const capM = (r: ApplyRow): boolean | null => { const a = mapAllowsPush(r.node, r.branch, r.intent); return a == null ? null : !a; };
export const CAPS: readonly Cap[] = [
  { id: "U1", label: "見積の前は出さない（段が見積済より手前で、見積書送るを押していない）", blocks: capU1 },
  { id: "U2", label: "内覧の前は出さない（段が内覧予定より手前で、内覧日調整・待ち合わせ・内覧挨拶を押していない）", blocks: capU2 },
  { id: "U3", label: "U2・ただし見積書送るを押した後か、お客様のその番の文に申込の意思があれば残す", blocks: capU3 },
  { id: "M", label: "地図が申込へ！を許さない番は出さない（駅の次・腕・分かれ道の次・申込の意思の時の駅の別の次）", blocks: capM },
];

/** ブレインが申込へ！の番を止める案の数え（直る＝押さない・早い・壊す＝合う）／スタッフだけ申込へ！の番で案がそこを禁じる＝食い違い */
export type CapCell = { 直る: number; 早い: number; 壊す: number; 止めない: number; 分からない: number; 食い違い: number; スタッフだけ: number };
export const emptyCapCell = (): CapCell => ({ 直る: 0, 早い: 0, 壊す: 0, 止めない: 0, 分からない: 0, 食い違い: 0, スタッフだけ: 0 });
export function tallyCaps(rows: readonly ApplyRow[], caps: readonly Cap[] = CAPS): Map<CapId, Map<Writer, CapCell>> {
  const out = new Map<CapId, Map<Writer, CapCell>>();
  for (const c of caps) {
    const m = new Map<Writer, CapCell>(WRITERS.map((w) => [w, emptyCapCell()]));
    for (const r of rows) {
      const cell = m.get(r.writer)!;
      const b = c.blocks(r);
      if (!r.brainPush) { cell.スタッフだけ++; if (b === true) cell.食い違い++; continue; }
      if (b == null) cell.分からない++;
      else if (!b) cell.止めない++;
      else if (r.pushClass === "押さない") cell.直る++;
      else if (r.pushClass === "早い") cell.早い++;
      else cell.壊す++;
    }
    out.set(c.id, m);
  }
  return out;
}

/** 見積・内覧・申込の意思の組の札（表の行） */
export function featureKeyOf(r: Pick<ApplyRow, "estimateBefore" | "viewingBefore" | "intent">): string {
  return `${r.estimateBefore ? "見積済" : "見積なし"}・${r.viewingBefore ? "内覧の AIX あり" : "内覧の AIX なし"}・${r.intent == null ? "意思?" : r.intent ? "意思あり" : "意思なし"}`;
}

// ── (ii) 節目の後に段が戻る番の下限 ──
export type Between = "物件を送った" | "確認の報告" | "その他の AIX" | "AIX なし";
export const BETWEENS: readonly Between[] = ["物件を送った", "確認の報告", "その他の AIX", "AIX なし"];
export type ActClass = "先の手" | "探し直しの手" | "間の手" | "返信だけ";
export const ACT_CLASSES: readonly ActClass[] = ["先の手", "探し直しの手", "間の手", "返信だけ"];
/** 探し直しの手（物件の送り直し・探す・条件の聞き直し・新着待ちの約束）＝段が戻ったのは設計どおり */
export const RESEARCH_AIX: ReadonlySet<string> = new Set(["property_send", "property_recommendation", "property_search", "condition_hearing", "zenryoku_support"]);
const SEND_AIX: ReadonlySet<string> = new Set(["property_send", "property_recommendation"]);
const CHECK_AIX: ReadonlySet<string> = new Set(["property_check_result", "acknowledge_check"]);
/** その AIX を押すのはこの段から先（節目の段と同じ・内覧挨拶は内覧予定の駅の次の一手） */
export const ACT_STAGE: Readonly<Record<string, string>> = { ...MILESTONE_STAGE, greeting_viewing: "viewing_scheduled" };

export function actClassOf(nowKeys: readonly string[], needIdx: number): ActClass {
  if (!nowKeys.length) return "返信だけ";
  if (nowKeys.some((k) => ACT_STAGE[k] != null && stageIdx(ACT_STAGE[k]) >= needIdx)) return "先の手";
  if (nowKeys.some((k) => RESEARCH_AIX.has(k))) return "探し直しの手";
  return "間の手";
}

export type FloorRow = {
  conv: string; at: number; writer: Writer;
  /** 見張りの AIX の判定が same／by_text（null＝AIX の判定が無い番） */
  agree: boolean | null;
  /** 段の下限になる節目の AIX（72時間の中で一番高い段・同じ段なら一番新しい）と、その段 */
  milestone: string; need: string;
  /** 決定論の段（need より手前） */
  sg: string;
  between: Between;
  act: ActClass;
  /** その番の後72時間の中の最初の AIX の手（その番の押した分は入れない・無ければ なし）。返信だけの番の行き先を見る */
  next72: ActClass | "なし";
};
/** 72時間の中に節目の AIX を押したのに決定論の段がそれより手前の番 → 下限の数えの1行（aix-miss-layer の H3 stage_behind と同じ線）。当たらない番は null */
export function floorRowOf(r: WatchApplyRow, d: DecisionMarks | null, presses: readonly Press[], o: { withinH?: number } = {}): FloorRow | null {
  const turnMs = msOf(r.customer_turn_at);
  if (turnMs == null) return null;
  const sg = str(d?.sg) ?? str(r.bcs);
  const si = stageIdx(sg);
  if (si < 0 || !sg) return null;
  const withinH = o.withinH ?? 72;
  const ms = presses.filter((p) => p.t < turnMs && p.t >= turnMs - withinH * H && MILESTONE_STAGE[p.key] != null);
  if (!ms.length) return null;
  const needIdx = Math.max(...ms.map((p) => stageIdx(MILESTONE_STAGE[p.key])));
  if (si >= needIdx) return null;
  const top = ms.filter((p) => stageIdx(MILESTONE_STAGE[p.key]) === needIdx).sort((a, b) => b.t - a.t)[0];
  const mid = presses.filter((p) => p.t > top.t && p.t < turnMs);
  const between: Between = mid.some((p) => SEND_AIX.has(p.key)) ? "物件を送った" : mid.some((p) => CHECK_AIX.has(p.key)) ? "確認の報告" : mid.length ? "その他の AIX" : "AIX なし";
  const { nowKeys, nowMs } = turnPressesOf(r);
  const first = presses.filter((p) => p.t > turnMs && p.t <= turnMs + withinH * H && !nowMs.some((n) => Math.abs(n - p.t) < 2_000)).sort((a, b) => a.t - b.t)[0];
  return {
    conv: r.conversation_id.slice(0, 8), at: turnMs, writer: writerOf(r.writer),
    agree: r.aix_verdict == null ? null : r.aix_verdict === "same" || r.aix_verdict === "by_text",
    milestone: top.key, need: STAGE_ORDER[needIdx], sg, between, act: actClassOf(nowKeys, needIdx),
    next72: first ? actClassOf([first.key], needIdx) : "なし",
  };
}

export type FloorId = "F1" | "F2" | "F3";
export type Floor = { id: FloorId; label: string; lifts: (r: FloorRow) => boolean };
export const FLOORS: readonly Floor[] = [
  { id: "F1", label: "72時間の中に押した節目より段を下げない", lifts: () => true },
  { id: "F2", label: "F1・ただし節目の後に物件を送った（物件ピックアップした・物件オススメ）なら下げてよい", lifts: (r) => r.between !== "物件を送った" },
  { id: "F3", label: "F2・節目の後に物件確認した・確認しますを押した時も下げてよい", lifts: (r) => r.between !== "物件を送った" && r.between !== "確認の報告" },
];
export type AgreeSplit = { 合う: number; 外れ: number; 判定なし: number };
export type FloorCell = Record<ActClass, AgreeSplit> & { 上げない: number };
export const emptyFloorCell = (): FloorCell => ({ 先の手: { 合う: 0, 外れ: 0, 判定なし: 0 }, 探し直しの手: { 合う: 0, 外れ: 0, 判定なし: 0 }, 間の手: { 合う: 0, 外れ: 0, 判定なし: 0 }, 返信だけ: { 合う: 0, 外れ: 0, 判定なし: 0 }, 上げない: 0 });
export function tallyFloors(rows: readonly FloorRow[], floors: readonly Floor[] = FLOORS): Map<FloorId, Map<Writer, FloorCell>> {
  const out = new Map<FloorId, Map<Writer, FloorCell>>();
  for (const f of floors) {
    const m = new Map<Writer, FloorCell>(WRITERS.map((w) => [w, emptyFloorCell()]));
    for (const r of rows) {
      const cell = m.get(r.writer)!;
      if (!f.lifts(r)) { cell.上げない++; continue; }
      const s = cell[r.act];
      if (r.agree == null) s.判定なし++; else if (r.agree) s.合う++; else s.外れ++;
    }
    out.set(f.id, m);
  }
  return out;
}

/** お客様のその番の文（番の初めから最後の通まで・customer だけ・1秒の幅）。無ければ null（本文は呼ぶ側の手元だけ・出さない） */
export function turnCustomerText(msgs: ReadonlyArray<{ sender: string; text: string | null; created_at: string }>, turnAt: string, lastAt: string | null): string | null {
  const lo = msOf(turnAt);
  if (lo == null) return null;
  const hi = msOf(lastAt) ?? lo;
  const xs = msgs.filter((m) => { if (m.sender !== "customer") return false; const t = msOf(m.created_at); return t != null && t >= lo - 1_000 && t <= hi + 1_000; })
    .map((m) => (m.text ?? "").trim()).filter(Boolean);
  return xs.length ? xs.join("\n") : null;
}
