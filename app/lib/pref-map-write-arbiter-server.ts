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
      // 2026-12-09 作業員C（統括役の決め・DDL なし）: 止めた欄を見張りの番（line_watch_turns.materials.brain.arbiter_skip_<書き手>）に印＝
      //   止めた欄は property_condition_history に残らないので、見張りの台本（scripts/watch-pref-map-a.ts）が会話と時刻で数える所。
      //   開いている番（お客様の通の後・こちらの送信の前）が無い時は印が付かない（7日の自動の書き込みの 88% に番がある・台本が数え漏れの割合も出す）。
      //   値は条件の語を40字まで（名前・連絡先の欄は条件に無い）。書き手ごとの鍵（同じ番で上書きしない）
      if (args.convId) {
        try {
          const { noteWatchMaterials } = await import("./line-watch-materials-server");
          noteWatchMaterials(args.convId, "brain", `arbiter_skip_${args.writer}`, {
            switch: "PREF_MAP_WRITE_ARBITER", customerId: args.customerId, writer: args.writer, messageId: args.messageId ?? null,
            fields: r.skipped.slice(0, 8).map((s) => ({ field: s.field, reason: s.reason.slice(0, 80), current: String(args.current?.[s.field] ?? "").slice(0, 40), proposed: String(args.updates[s.field] ?? "").slice(0, 40) })),
          });
        } catch { /* 印の失敗で本処理を止めない */ }
      }
    }
    return r.updates;
  } catch (e) {
    console.warn("[pref-map-arbiter]", e instanceof Error ? e.message : e);
    return args.updates;
  }
}
