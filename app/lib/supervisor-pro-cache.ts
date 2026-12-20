// app/lib/supervisor-pro-cache.ts — 統括 Pro（DeepSeek v4 pro・learn_supervisor_pro）の呼び出しを減らし、キャッシュに当てる（純関数＋小さな控え）
//
// 2026-12-20 作業員W2（竹内さん「API読み込むときももっとプロンプトキャッシュや質高くできる方法あればおこなう」）:
//   実測（llm_usage_logs 直近3日）: learn_supervisor_pro 82回・入力 約15.9K/回・出力 約3.7K/回・キャッシュの当たり 41%。
//   ① 同じ材料（312行×9回）でも毎回呼んでいた → 材料の hash が前回と同じなら前の答えを使う（SUPERVISOR_PRO_REUSE_SAME・既定 off）
//   ② user の頭が lead（4通り）→ payload の頭が verdict・headline・block・self_check・score（毎回変わる）で、当たるのは system の 約6.5K だけ
//      → 並びを「変わりにくい物 → 変わる物」に・lead は JSON の後ろへ（SUPERVISOR_PRO_PROMPT_ORDER・既定 off）。目安 41% → 60% 以上
//   中身（キーと値）は変えない＝並びと置き場所だけ。
import { createHash } from "node:crypto";

/** 変わりにくい順（前に置く）。kb は問いが同じなら同じ・axes は名前が固定で値だけ変わる */
export const PRO_PAYLOAD_STABLE_FIRST = [
  "kb_query", "kb_hits", "axes", "vision_link", "weak_atoms", "tasks", "agenda", "today", "questions", "meet", "meet_notes",
] as const;
/** 毎回変わる物（後ろに置く）。log_memory は直近の統括のログ＝毎回変わるので一番後ろ */
export const PRO_PAYLOAD_VOLATILE_LAST = ["verdict", "headline", "block", "self_check", "score", "log_memory"] as const;

/** payload のキーを並べ替える（中身は同じ・知らないキーは真ん中に元の順で） */
export function orderProPayload(p: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const stable = PRO_PAYLOAD_STABLE_FIRST as readonly string[];
  const volatile = PRO_PAYLOAD_VOLATILE_LAST as readonly string[];
  for (const k of stable) if (k in p) out[k] = p[k];
  for (const k of Object.keys(p)) if (!stable.includes(k) && !volatile.includes(k)) out[k] = p[k];
  for (const k of volatile) if (k in p) out[k] = p[k];
  return out;
}

/** user の本文（ordered=false は今まで通り lead が先・true は JSON が先で lead が後ろ） */
export function proUserContent(lead: string, payload: Record<string, unknown>, ordered: boolean): string {
  if (!ordered) return lead + JSON.stringify(payload);
  return JSON.stringify(orderProPayload(payload)) + "\n\n" + lead.trim() + "\n";
}

/** キーを並べた JSON（hash 用・並びで hash が変わらないように） */
function stableStringify(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return "[" + v.map(stableStringify).join(",") + "]";
  const o = v as Record<string, unknown>;
  return "{" + Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => JSON.stringify(k) + ":" + stableStringify(o[k])).join(",") + "}";
}

/**
 * 材料の hash。log_memory（直近の統括のログ＝前の答えそのもの）は入れない（入れると毎回変わって当たらない）。
 * ISO の時刻（2026-12-19T12:07:08.168Z の形）も外す（同じ材料で作った時刻だけ違う物を同じと見る）。
 */
export function proMaterialHash(o: { model: string; system: string; lead: string; payload: Record<string, unknown> }): string {
  const rest: Record<string, unknown> = { ...o.payload };
  delete rest.log_memory;
  const body = stableStringify(rest).replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?/g, "<t>");
  return createHash("sha256").update(o.model + "\u0000" + o.system + "\u0000" + o.lead + "\u0000" + body).digest("hex").slice(0, 32);
}

/** 前の答えを使ってよい間（夜の作り直しの間＝12時間） */
export const PRO_REUSE_MAX_AGE_MS = 12 * 3600_000;

export type ProCacheEntry<T> = { hash: string; at: string; model: string; enrich: T };

/** 候補（新しい順）から、同じ hash・同じ model・期限内の物を選ぶ */
export function pickReusable<T>(cands: ReadonlyArray<Partial<ProCacheEntry<T>> | null | undefined>, hash: string, model: string, nowMs: number = Date.now()): ProCacheEntry<T> | null {
  for (const c of cands) {
    if (!c || c.hash !== hash || c.model !== model || c.enrich == null) continue;
    const at = Date.parse(String(c.at ?? ""));
    if (!Number.isFinite(at) || nowMs - at < 0 || nowMs - at > PRO_REUSE_MAX_AGE_MS) continue;
    return c as ProCacheEntry<T>;
  }
  return null;
}

/** 同じ実体の中の控え（最大20件）。DB（learn_supervisor_log の meeting.pro_cache）に無くても温かい実体なら当たる */
const MEMO_KEY = "__sumoraSupervisorProMemo";
function memo(): Map<string, ProCacheEntry<unknown>> {
  const g = globalThis as unknown as Record<string, Map<string, ProCacheEntry<unknown>> | undefined>;
  return (g[MEMO_KEY] ??= new Map());
}
export function memoGet<T>(hash: string, model: string, nowMs: number = Date.now()): ProCacheEntry<T> | null {
  return pickReusable<T>([memo().get(hash) as ProCacheEntry<T> | undefined], hash, model, nowMs);
}
export function memoPut<T>(e: ProCacheEntry<T>): void {
  const m = memo();
  if (m.size >= 20) { const first = m.keys().next().value; if (first !== undefined) m.delete(first); }
  m.set(e.hash, e as ProCacheEntry<unknown>);
}
export function __memoClearForTest(): void { memo().clear(); }
