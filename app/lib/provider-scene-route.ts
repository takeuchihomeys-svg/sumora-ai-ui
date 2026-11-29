// app/lib/provider-scene-route.ts — 場面ごとの切り替えの表を本番の振り分けに使う（台帳 #670 ①・作業員L・2026-11-30・既定 off）
//   PROVIDER_SCENE_TABLE（段階で読む・rollout.stageOnNow・既定 off）が on の会話で、場面の行 PROVIDER_SCENE:<brain|writer>:<場面>
//   （rollout_overrides・off|pct:N|all・段は app/lib/provider-scene-table.ts の計算と竹内さんの確認で上げる）が on の時だけ、
//   ブレイン（brain_full・brain_fresh）・書き手（reply_generate）を OpenAI に回す。場面は呼び出し側がお客様の今の番の文から
//   resolveReplyScene で決めてヘッダ（x-sumora-scene・英字）で渡す。ヘッダが無い・表が off・場面の行が off なら今まで通り。
//   歯止め（申込以降・自動返信・個人の値・審査の事情・試験）は llm-alt-provider の今の網をそのまま通す（ここでは越えない）。
import { stageOnNow } from "./rollout";
import { sceneSwitchName, type SceneRoute } from "./provider-scene-table";

export const PROVIDER_SCENE_HEADER = "x-sumora-scene";
export const PROVIDER_SCENE_TABLE = "PROVIDER_SCENE_TABLE";

/** 名札 → 表の側（ブレイン・書き手）。それ以外は null（回さない） */
export function sceneRouteOf(routeName: string | null | undefined): SceneRoute | null {
  if (routeName === "brain_full" || routeName === "brain_fresh") return "brain";
  if (routeName === "reply_generate") return "writer";
  return null;
}
/** ヘッダの値として使える場面か（英字・数字・_ だけ・40字まで） */
export const sceneHeaderOk = (scene: string | null | undefined): scene is string => !!scene && /^[a-z][a-z0-9_]{0,39}$/.test(scene);

/** この呼び出しを OpenAI に回すか。表の段階（会話ごと）と場面の行の段階（会話ごと）の両方が on の時だけ */
export async function sceneRouteToOpenAI(routeName: string | null | undefined, scene: string | null | undefined, conversationId: string | null | undefined, on: (name: string, conv: string | null | undefined) => Promise<boolean> = stageOnNow): Promise<{ route: SceneRoute; name: string } | null> {
  const route = sceneRouteOf(routeName);
  if (!route || !sceneHeaderOk(scene) || !conversationId) return null;
  if (!(await on(PROVIDER_SCENE_TABLE, conversationId))) return null;
  const name = sceneSwitchName(route, scene);
  return (await on(name, conversationId)) ? { route, name } : null;
}
