// scripts/lib/feeling-by-reply-scene.ts — 気持ち（土台 n.feeling）の物差しを返信の場面ごとに（作業員A の scripts/lib/feeling-by-scene.ts＝申込までの地図の駅ごと とは別の軸・両方残す 11/30 統括役）（台帳 #505・作業員L・2026-11-30・純関数・LLM なし・DB なし）
//   今までは audit-writer-linkage の「潜在の気持ち・潜在の下の種類」の欄を全体だけで数えていた（土台×場面の表で「全体だけ」）。
//   番の場面は、ブレインの答えに残る場面（conductor_meta.scene・check_order_scene＝resolveReplyScene・brain_decision_logs と同じ言葉）。
//   数えるのは欄ごと・場面ごとに: 値のある番 → ①書き手の注記に届いた（delivery-check）→ ②下書きに入った（writer-field-metrics.inDraftOf・数えない値は分母から外す）
import { deliveryOfTurn, DELIVERY_FIELDS } from "../../app/lib/delivery-check";
import { inDraftOf } from "./writer-field-metrics";

export const FEELING_KEYS = ["latent_feeling", "latent_kind"] as const;
export type FeelingSceneRow = { key: string; scene: string; val: number; writerOk: number; inDraft: number; inDraftN: number };

/** ブレインの答え（meta）に残る場面。無ければ null */
export function sceneOfMeta(m: Record<string, unknown> | null | undefined): string | null {
  const cm = (m?.conductor_meta ?? null) as { scene?: unknown } | null;
  const s = typeof cm?.scene === "string" && cm.scene ? cm.scene : typeof m?.check_order_scene === "string" && m.check_order_scene ? (m.check_order_scene as string) : null;
  return s;
}

export function feelingByReplySceneOf(rows: ReadonlyArray<{ meta: Record<string, unknown>; draft: string }>): FeelingSceneRow[] {
  const out = new Map<string, FeelingSceneRow>();
  for (const f of DELIVERY_FIELDS.filter((x) => (FEELING_KEYS as readonly string[]).includes(x.key))) {
    for (const r of rows) {
      const v = f.value(r.meta as never);
      if (!v || /^(?:timeout|none|null|-)$/i.test(String(v).trim())) continue;
      const scene = sceneOfMeta(r.meta) ?? "(場面なし)";
      const k = `${f.key}|${scene}`;
      const c = out.get(k) ?? { key: f.key, scene, val: 0, writerOk: 0, inDraft: 0, inDraftN: 0 };
      c.val++;
      if (deliveryOfTurn(r.meta as never)[f.key]?.writer === "ok") c.writerOk++;
      const hit = inDraftOf(f.key, String(v), r.draft);
      if (hit !== null) { c.inDraftN++; if (hit) c.inDraft++; }
      out.set(k, c);
    }
  }
  return [...out.values()].sort((a, b) => a.key.localeCompare(b.key) || b.val - a.val || a.scene.localeCompare(b.scene));
}
