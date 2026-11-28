// scripts/lib/feeling-by-scene.ts — 土台「気持ち」の物差し（潜在の気持ち・その種類が下書きに入ったか）を場面（申込までの地図の駅・分かれ道）で分ける純関数（台帳 #753・2026-11-29 作業員A）
//   全体の物差しは scripts/audit-writer-linkage.ts（作業員L）の writer_link:field:latent_kind:in_draft。同じ欄の読み（delivery-check の DELIVERY_FIELDS の value）と
//   同じ入ったかの見方（writer-field-metrics.inDraftOf）を使い、場面だけを足す（新しい網は作らない）。
//   場面＝meta.apply_route（APPLY_ROUTE_RECORD 既定 on）の分かれ道があれば「分:<branch>」、無ければ駅 node。どちらも無い番は「場面なし」。
import { DELIVERY_FIELDS } from "../../app/lib/delivery-check";
import { inDraftOf } from "./writer-field-metrics";

export const FEELING_KEYS = ["latent_feeling", "latent_kind"] as const;
export type FeelingKey = (typeof FEELING_KEYS)[number];
export type FeelingTurn = { meta: Record<string, unknown>; draft: string };
export type FeelingScene = { scene: string; turns: number; val: Record<FeelingKey, number>; counted: Record<FeelingKey, number>; inDraft: Record<FeelingKey, number> };

export function sceneOfMeta(meta: Record<string, unknown>): string {
  const ar = (meta.apply_route ?? null) as { node?: string | null; branch?: string | null } | null;
  if (ar?.branch) return `分:${ar.branch}`;
  return ar?.node ? String(ar.node) : "場面なし";
}

const NOT_VALUE = /^(?:timeout|none|null|-)$/i;
/** 番ごとに場面を決め、気持ちの欄の値のある番・数えた番・下書きに入った番を数える（純関数） */
export function feelingByScene(turns: ReadonlyArray<FeelingTurn>): FeelingScene[] {
  const fields = FEELING_KEYS.map((k) => DELIVERY_FIELDS.find((f) => f.key === k)).filter((f): f is NonNullable<typeof f> => !!f);
  const by = new Map<string, FeelingScene>();
  const zero = () => ({ latent_feeling: 0, latent_kind: 0 }) as Record<FeelingKey, number>;
  for (const t of turns) {
    const scene = sceneOfMeta(t.meta);
    const s = by.get(scene) ?? { scene, turns: 0, val: zero(), counted: zero(), inDraft: zero() };
    s.turns++;
    for (const f of fields) {
      const v = f.value(t.meta as never);
      if (!v || NOT_VALUE.test(String(v).trim())) continue;
      const k = f.key as FeelingKey;
      s.val[k]++;
      const hit = inDraftOf(k, String(v), t.draft);
      if (hit !== null) { s.counted[k]++; if (hit) s.inDraft[k]++; }
    }
    by.set(scene, s);
  }
  return [...by.values()].sort((a, b) => b.turns - a.turns);
}
