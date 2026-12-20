// app/lib/pref-map-move-in-brain.ts — ⑧ ブレインへの頼みの1行（作業員E・2026-12-09・サーバーだけ＝switch-stage を読む）
// PREF_MAP_MOVE_IN と PREF_MAP_BRAIN（作業員C・地図の作り手）がどちらも on で、この番で地図を頼む時だけ、move_in の value を月の幅で書く頼みを足す。
// off・頼まない番は空＝プロンプトは1文字も変わらない。brain-core からは式の中で呼ぶだけ。
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { prefMapBrainOn, prefMapAskThisTurn } from "./pref-map-brain";
import { PREF_MAP_MOVE_IN_LINE } from "./pref-map-move-in";

type Env = Record<string, string | undefined>;
export const prefMapMoveInOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("PREF_MAP_MOVE_IN", env, STAGE_OFF);

export function prefMapMoveInCallLine(
  pc: Record<string, unknown> | null | undefined,
  messages: ReadonlyArray<{ sender: string; text: string | null; created_at?: string | null }> | null | undefined,
  env?: Env,
): string {
  if (!prefMapMoveInOn(env) || !prefMapBrainOn(env)) return "";
  return prefMapAskThisTurn(pc ?? null, messages).ask ? PREF_MAP_MOVE_IN_LINE : "";
}

// 2026-12-09 作業員E ⑨: エリアの読めない語の材料の1行（PREF_MAP_AREA_UNREAD と PREF_MAP_BRAIN がどちらも on・地図を頼む番だけ・off は空）
import { areaUnreadMaterialText } from "./pref-map-area-unread";
export const prefMapAreaUnreadBrainOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("PREF_MAP_AREA_UNREAD", env, STAGE_OFF);
export function prefMapAreaUnreadCallLine(
  pc: Record<string, unknown> | null | undefined,
  messages: ReadonlyArray<{ sender: string; text: string | null; created_at?: string | null }> | null | undefined,
  env?: Env,
): string {
  if (!prefMapAreaUnreadBrainOn(env) || !prefMapBrainOn(env) || !pc) return "";
  return prefMapAskThisTurn(pc, messages).ask ? areaUnreadMaterialText(typeof pc.desired_area === "string" ? pc.desired_area : null) : "";
}
