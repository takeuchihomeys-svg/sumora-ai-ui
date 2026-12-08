// scripts/lib/watch-pref-map-a-core.ts — こだわりの地図の (a) 3つのスイッチの本番の働きを1日分数える見張りの決め（作業員C・2026-12-09・純関数）
//   PREF_MAP_WRITE_ARBITER: 見張りの番の印 materials.brain.arbiter_skip_<書き手>（止めた欄）→ 後で同じ値が書かれた／今の値が止めた値＝誤り候補
//   PREF_MAP_JUDGE: property_pickups の reason_codes に残る札（PREF_MAP_MUST_DROP＝外す候補・*_PREF_SOFT＝第二の外れに下げた）→ 外したのにスタッフが送った＝誤って外す
//   PREF_MAP_TIERS: 保存の地図と登録の列の段に applyPrefMapToTiers を当て直す（API の出口と同じ純関数）→ 「必須なので第二で替えない」の項目を送った物件で外していた＝誤り候補
import { PREF_MAP_MUST_DROP, PREF_SOFT_SUFFIX } from "../../app/lib/pref-map-use";

export const WATCH_SWITCHES = ["PREF_MAP_WRITE_ARBITER", "PREF_MAP_JUDGE", "PREF_MAP_TIERS"] as const;
export type WatchSwitch = (typeof WATCH_SWITCHES)[number];

/** 見張りの番の materials から関所の印を取り出す（書き手ごとの鍵 arbiter_skip_<書き手>） */
export type ArbiterSkipMark = { conv: string; turnAt: string; at: string; customerId: string; writer: string; messageId: string | null; fields: Array<{ field: string; reason: string; current: string; proposed: string }> };
export function arbiterSkipsOf(conv: string, turnAt: string, materials: unknown): ArbiterSkipMark[] {
  const brain = (materials && typeof materials === "object" ? (materials as Record<string, unknown>).brain : null) as Record<string, unknown> | null;
  if (!brain || typeof brain !== "object") return [];
  const out: ArbiterSkipMark[] = [];
  for (const [k, v] of Object.entries(brain)) {
    if (!k.startsWith("arbiter_skip_") || !v || typeof v !== "object") continue;
    const o = v as Record<string, unknown>;
    if (o.switch !== "PREF_MAP_WRITE_ARBITER" || typeof o.customerId !== "string") continue;
    const fields = Array.isArray(o.fields) ? (o.fields as Array<Record<string, unknown>>).map((f) => ({ field: String(f.field ?? ""), reason: String(f.reason ?? ""), current: String(f.current ?? ""), proposed: String(f.proposed ?? "") })).filter((f) => f.field) : [];
    out.push({ conv, turnAt, at: String(o.at ?? turnAt), customerId: o.customerId, writer: String(o.writer ?? k.slice("arbiter_skip_".length)), messageId: typeof o.messageId === "string" ? o.messageId : null, fields });
  }
  return out;
}

export type HistLite = { property_customer_id: string; changed_field: string; new_value: string | null; source_message_id: string | null; created_at: string };
export type ArbiterLiveOutcome = "止めた・後で同じ値が書かれた（誤り候補）" | "止めた・今の値が止めた値（誤り候補）" | "止めた（値はそのまま）";
const norm = (s: unknown) => String(s ?? "").normalize("NFKC").replace(/\s+/g, "");
/** 止めた欄1つ: 止めた後に同じ欄へ止めた値（頭40字）が書かれた・今の値が止めた値 → 誤り候補 */
export function arbiterLiveOutcome(mark: Pick<ArbiterSkipMark, "customerId" | "at">, f: { field: string; proposed: string }, later: ReadonlyArray<HistLite>, nowValue: unknown): { outcome: ArbiterLiveOutcome; by: string | null } {
  const p = norm(f.proposed);
  if (!p) return { outcome: "止めた（値はそのまま）", by: null };
  const hit = later.find((h) => h.property_customer_id === mark.customerId && h.changed_field === f.field && h.created_at > mark.at && norm(h.new_value).slice(0, p.length) === p);
  if (hit) return { outcome: "止めた・後で同じ値が書かれた（誤り候補）", by: String(hit.source_message_id ?? "").split(":")[0] || "?" };
  if (norm(nowValue).slice(0, p.length) === p && norm(nowValue).length <= p.length + 2) return { outcome: "止めた・今の値が止めた値（誤り候補）", by: null };
  return { outcome: "止めた（値はそのまま）", by: null };
}

export type JudgeLiveOutcome = "外した・スタッフは送った（誤って外す）" | "外した・送っていない" | "第二の外れに下げた" | "触れていない";
/** 1つのピックアップの札から、地図で外した・下げたを読む */
export function judgeLiveOutcome(p: { reason_codes: ReadonlyArray<string> | null; sent_at: string | null }): { outcome: JudgeLiveOutcome; soft: string[] } {
  const codes = p.reason_codes ?? [];
  const soft = codes.filter((c) => c.endsWith(PREF_SOFT_SUFFIX));
  if (codes.includes(PREF_MAP_MUST_DROP)) return { outcome: p.sent_at ? "外した・スタッフは送った（誤って外す）" : "外した・送っていない", soft };
  if (soft.length) return { outcome: "第二の外れに下げた", soft };
  return { outcome: "触れていない", soft };
}

/** スイッチごとの数（働いた数・誤り）→ off に戻すスイッチ（誤りが1つでもある物） */
export type SwitchCount = { name: WatchSwitch; acted: number; wrong: number; note: string };
export function offTargets(counts: ReadonlyArray<SwitchCount>): WatchSwitch[] {
  return counts.filter((c) => c.wrong > 0).map((c) => c.name);
}
export const countText = (c: SwitchCount) => `${c.name}: 働いた ${c.acted}・誤り ${c.wrong}${c.note ? `（${c.note}）` : ""}`;
