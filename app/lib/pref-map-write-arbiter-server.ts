// app/lib/pref-map-write-arbiter-server.ts — pref-map-write-arbiter.ts の DB の口（作業員E ⑩・2026-12-09）
// スイッチ PREF_MAP_WRITE_ARBITER（段階で読む・既定 off）。off の時は DB を読まずにそのまま返す（今と同じ動き）。
// on の時: お客様の condition_tiers（地図は readPrefMap だけで読む）と根拠の発言（本文・時刻）を読み、止める欄を外してログに残す。
//   地図が無い・発言が読めない時は「地図の時刻」の決まりを飛ばす（狭める書き込みの確かめは根拠の本文がある時だけ）。読みの失敗で書き込みは止めない。
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { prefMapWriteVerdict, PREF_MAP_ARBITER_AUTO_WRITERS, type PrefMapWriteVerdict } from "./pref-map-write-arbiter";

type Env = Record<string, string | undefined>;
export const prefMapWriteArbiterOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("PREF_MAP_WRITE_ARBITER", env, STAGE_OFF);

/** 純関数の束（テスト用）: 書く欄の束から止める欄を外す */
export function filterByPrefMap(args: {
  writer: string; current: Record<string, unknown> | null; updates: Record<string, unknown>;
  customer: { condition_tiers?: unknown } | null; messageAt: string | null; evidenceText: string | null;
}): { updates: Record<string, unknown>; skipped: PrefMapWriteVerdict[] } {
  const out: Record<string, unknown> = {};
  const skipped: PrefMapWriteVerdict[] = [];
  for (const [f, v] of Object.entries(args.updates)) {
    if (f === "updated_at") { out[f] = v; continue; }
    const r = prefMapWriteVerdict({
      field: f, writer: args.writer, current: args.current?.[f], proposed: v,
      messageAt: args.messageAt, evidenceText: args.evidenceText, customer: args.customer,
    });
    if (r.action === "skip") skipped.push(r); else out[f] = v;
  }
  return { updates: out, skipped };
}

export async function applyPrefMapWriteArbiter(
  db: SupabaseClient,
  args: { customerId: string; writer: string; messageId?: string | null; current: Record<string, unknown> | null; updates: Record<string, unknown>; convId?: string | null },
): Promise<Record<string, unknown>> {
  if (!prefMapWriteArbiterOn() || !args.customerId || !PREF_MAP_ARBITER_AUTO_WRITERS.has(args.writer) || Object.keys(args.updates).length === 0) return args.updates;
  try {
    const [{ data: pc }, msg] = await Promise.all([
      db.from("property_customers").select("condition_tiers").eq("id", args.customerId).maybeSingle(),
      args.messageId ? db.from("messages").select("text, created_at").eq("id", args.messageId).maybeSingle() : Promise.resolve({ data: null }),
    ]);
    const m = (msg?.data ?? null) as { text?: string | null; created_at?: string | null } | null;
    const r = filterByPrefMap({
      writer: args.writer, current: args.current, updates: args.updates,
      customer: (pc ?? null) as { condition_tiers?: unknown } | null, messageAt: m?.created_at ?? null, evidenceText: m?.text ?? null,
    });
    if (r.skipped.length) {
      console.log(JSON.stringify({
        tag: "condition:pref-map-arbiter:skip", convId: args.convId ?? null, customerId: args.customerId, writer: args.writer,
        fields: r.skipped.map((s) => ({ field: s.field, reason: s.reason, proposed: String(args.updates[s.field] ?? "").slice(0, 40) })),
      }));
    }
    return r.updates;
  } catch (e) {
    console.warn("[pref-map-arbiter]", e instanceof Error ? e.message : e);
    return args.updates;
  }
}
