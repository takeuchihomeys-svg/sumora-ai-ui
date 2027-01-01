// scripts/lib/aix-miss-watch.ts — 本番の見張り（line_watch_turns）の外れ1番を app/lib/aix-miss-layer の入力に組む（純関数・DB も LLM も持たない・本文を読まない）
//
// 2026-12-25 作業員W1（台帳 #1727）: 読む台本は scripts/aix-miss-layers.ts。W2 の当てはめの輪は turn-outcomes の near72 から同じ関数（aixMissLayerOf）に渡す。
//   その番の押した AIX（staff_aix の at）は「後」に入れない（その番の分は staffAix）。後＝番の時刻から72時間・前＝14日。
//   書き手は verdict_detail.staff_writer（takeuchi／employee／無し＝9〜10月の書き手の印の前）。
//   ピッカーの辞書のずれ（H1 dict）は、その番に物件確認した（property_check_result）を押した時だけ見る（ブレインが出せるピッカーの名簿 vocab の外＝picker:<値>）。
//   会話が続いた印（統括役 12/25 (d)・skip_back と skip_quiet の分け）: o.turnsAt＝この会話のお客様の番の時刻（line_watch_turns の customer_turn_at）。
//     その番より後で72時間の中の番を "turn:customer" の手で後に入れる。渡さない時は会話が続いたか分からない（skip の形で AIX が後に無ければ skip_quiet＝分からない）
import { labelFromWatch, aixKeysInSteps, type AixMissInput, type MissBlocks, type MissKind, type NearAct } from "../../app/lib/aix-miss-layer";

export type WatchMissRow = {
  id: string; conversation_id: string; customer_turn_at: string; customer_last_at: string | null;
  brain_at: string | null; brain_analyzed_msg_ts: string | null; staff_first_at: string | null; staff_aix: unknown;
  decision_id: string | null; verdict: string | null; aix_verdict: string | null; reason: string | null; brain_aix: string | null;
  vd_staff_aix: unknown; writer: string | null; should_be: unknown; blocks: unknown;
};
export type DecisionRow = { id: string; digest: Record<string, unknown> | null; suggested_next_steps: unknown };
export type PressRow = { conversation_id: string; aix_type: string | null; check_pattern: string | null; created_at: string; pickup_type?: string | null };
export type WatchWriter = "竹内さん" | "従業員" | "不明";
export const WATCH_WRITERS: readonly WatchWriter[] = ["竹内さん", "従業員", "不明"];

const H = 3_600_000;
const MISS_KINDS: ReadonlySet<string> = new Set(["other", "not_pressed", "unexpected"]);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const ms = (v: string | null | undefined): number | null => { const n = v ? Date.parse(v) : NaN; return Number.isFinite(n) ? n : null; };

export function watchWriterOf(w: string | null | undefined): WatchWriter {
  return w === "takeuchi" ? "竹内さん" : w === "employee" ? "従業員" : "不明";
}

/**
 * 2027-01-01 作業員W1（台帳 #2217・外れの層 app/lib/miss-layer.ts）: AIX の種類によらない欄（前の14日に押した AIX・ブレインの入力の塊・時間・段）だけを、
 *   どの番（文の外れ・一致の番＝比べの側も）にも組む。watchMissInput も同じ関数で組む（動きは前と同じ＝試験 aix-miss-watch の数が変わらない）
 */
export type WatchConditionRow = Pick<WatchMissRow, "conversation_id" | "customer_turn_at" | "customer_last_at" | "brain_at" | "brain_analyzed_msg_ts" | "staff_first_at" | "blocks">;
export function watchConditionOf(r: WatchConditionRow, d: DecisionRow | null, presses: readonly PressRow[], o: { beforeH?: number } = {}): Pick<AixMissInput, "before" | "blocks" | "timing" | "brainPhase" | "customerStage"> | null {
  const turnMs = ms(r.customer_turn_at);
  if (turnMs == null) return null;
  const beforeH = o.beforeH ?? 14 * 24;
  const before: NearAct[] = [];
  for (const p of presses) {
    if (p.conversation_id !== r.conversation_id || !p.aix_type) continue;
    const t = ms(p.created_at);
    if (t != null && t < turnMs && t >= turnMs - beforeH * H) before.push({ act: `aix:${p.aix_type}`, h: (turnMs - t) / H });
  }
  const bts = ms(r.brain_analyzed_msg_ts), last = ms(r.customer_last_at), bat = ms(r.brain_at), sfa = ms(r.staff_first_at);
  const dg = d?.digest ?? null;
  const blocks = (r.blocks && typeof r.blocks === "object" ? r.blocks : null) as MissBlocks | null;
  return {
    before, blocks,
    brainPhase: str(dg?.cp), customerStage: str(dg?.sg) ?? str(blocks?.customerStage),
    timing: { noBrain: bat == null, stale: bts == null || last == null ? null : bts < last - 5_000, afterStaff: bat != null && sfa != null ? bat > sfa : null },
  };
}

/** 外れ1番 → aixMissLayerOf の入力（外れの種類でない番は null）。presses はこの会話の押した AIX（時刻順でなくてよい） */
export function watchMissInput(r: WatchMissRow, d: DecisionRow | null, presses: readonly PressRow[], vocab: ReadonlySet<string>, o: { afterH?: number; beforeH?: number; turnsAt?: readonly string[] | null } = {}): { input: AixMissInput; writer: WatchWriter; turnMs: number } | null {
  const kind = r.aix_verdict && MISS_KINDS.has(r.aix_verdict) ? (r.aix_verdict as MissKind) : null;
  const turnMs = ms(r.customer_turn_at);
  const cond = watchConditionOf(r, d, presses, { beforeH: o.beforeH });
  if (!kind || turnMs == null || !cond) return null;
  const afterH = o.afterH ?? 72;
  const els = (Array.isArray(r.staff_aix) ? r.staff_aix : []) as Array<{ at?: string; aix_type?: string; check_pattern?: string | null }>;
  const nowMs = els.map((e) => ms(e.at ?? null)).filter((v): v is number => v != null);
  const staffAix = Array.isArray(r.vd_staff_aix) ? (r.vd_staff_aix as unknown[]).map(str).filter((v): v is string => !!v) : els.map((e) => str(e.aix_type)).filter((v): v is string => !!v);
  const mine = presses.filter((p) => p.conversation_id === r.conversation_id && p.aix_type);
  const isNow = (t: number) => nowMs.some((n) => Math.abs(n - t) < 2_000);
  const after: NearAct[] = [];
  for (const p of mine) {
    const t = ms(p.created_at);
    if (t == null) continue;
    if (t > turnMs && t <= turnMs + afterH * H && !isNow(t)) after.push({ act: `aix:${p.aix_type}`, h: (t - turnMs) / H });
  }
  for (const at of o.turnsAt ?? []) {
    const t = ms(at);
    if (t != null && t > turnMs && t <= turnMs + afterH * H) after.push({ act: "turn:customer", h: (t - turnMs) / H });
  }
  const { label, staffHandAix } = labelFromWatch(kind, r.verdict, { reason: r.reason, should_be: (r.should_be ?? null) as { key?: string | null; via?: string | null; match?: boolean | string | null } | null });
  const bAix = str(r.brain_aix);
  // 物件の束（ブレイン ピックアップした・押したのは オススメ）で、オススメの押下に pickup_type が無い
  if (kind === "other" && bAix === "property_send" && staffAix.includes("property_recommendation")) {
    const recAt = els.filter((e) => e.aix_type === "property_recommendation").map((e) => ms(e.at ?? null)).filter((v): v is number => v != null);
    const rec = mine.filter((p) => p.aix_type === "property_recommendation" && recAt.some((a) => Math.abs(a - (ms(p.created_at) ?? -1)) < 2_000));
    if (rec.length && rec.every((p) => !str(p.pickup_type))) label.pickupTypeEmpty = true;
  }
  const dg = d?.digest ?? null;
  const checkPickers = els.filter((e) => e.aix_type === "property_check_result").map((e) => str(e.check_pattern)).filter((v): v is string => !!v);
  const input: AixMissInput = {
    kind, brainAix: kind === "unexpected" ? null : bAix,
    rewrite: d == null ? undefined : str(dg?.rw) ?? null,
    brainNext: kind === "unexpected" && d ? aixKeysInSteps(d.suggested_next_steps) : null,
    staffAix, staffHandAix,
    after, before: cond.before, blocks: cond.blocks,
    brainPhase: cond.brainPhase, customerStage: cond.customerStage,
    timing: cond.timing,
    label,
    dictGaps: els.some((e) => e.aix_type === "property_check_result") ? checkPickers.filter((p) => !vocab.has(p)).map((p) => `picker:${p}`) : null,
  };
  return { input, writer: watchWriterOf(r.writer), turnMs };
}
