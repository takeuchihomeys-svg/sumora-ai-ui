// app/lib/check-cm-opening.ts — AIX【物件確認した】「会話を合わせる」道の「物件なかった」の冒頭（〇〇につきまして）を決める（純関数・LLM なし・DB なし）
//
// 2026-12-16 作業員W1（統括役の頼み・#827 の off/on 試験 e0ac64a9 で見つけた）:
//   会話を合わせる道（aix/action の conversation_match・cmPattern === "unavailable"）は、送られた物件数（sent_property_count）があると
//   物件名が分かっていても「お送り頂きました物件1件につきまして」を土台にしていた。画面から来る物件名は property_names（配列）で、
//   この道は property_name（単数）しか見ていなかった。名前が入るかは後ろの LLM の言い直し任せ（同じ入力で off は名前・on は「物件1件」）。
//   会話を合わせない道には竹内さんの決め 25714f9b（物件名が分かる時は「お送り頂きました〈物件名〉につきまして」・件数は名前が無い時だけ）が入っている＝同じ順にする。
//   ■ 順: ① 画面の物件名（property_name）② property_names が1件ならその名前 ③ 台帳（お客様が送ってきた物件）の名前（全部読めて件数が合う時だけ）④ 無ければ null（呼ぶ側の今の件数の形）
//   ■ 推測で名前を作らない（「物件1」「物件②」は名前にしない）。
//   ■ スイッチ AIX_CM_UNAVAIL_NAME_FIRST（段で読む・既定 off）。印 aix_cm_unavail_name_first。費用 0（台帳の読みは会話を合わせない道と同じ物・4秒で諦める）。
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const cmUnavailNameFirstOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean => stagedOn("AIX_CM_UNAVAIL_NAME_FIRST", env, STAGE_OFF);

const PLACEHOLDER_RE = /^物件\s*[①-⑩\d]*$/;
const clean = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const isName = (v: string): boolean => v.length >= 2 && !PLACEHOLDER_RE.test(v);

export type CmUnavailOpeningIn = {
  propertyName?: unknown;
  propertyNames?: unknown;
  /** 台帳（loadBroughtPrefillFor）の名前と件数。読まない・読めない時は null */
  brought?: { names: readonly (string | null | undefined)[]; count: number } | null;
  sentCount?: number | null;
};
export type CmUnavailOpening = { opening: string; via: "property_name" | "property_names" | "brought" };

/** 名前が決まる時だけ冒頭を返す（決まらなければ null＝呼ぶ側の件数の形のまま） */
export function cmUnavailOpening(inp: CmUnavailOpeningIn): CmUnavailOpening | null {
  const one = clean(inp.propertyName);
  if (isName(one)) return { opening: `お送り頂きました${one}につきまして`, via: "property_name" };
  const arr = Array.isArray(inp.propertyNames) ? inp.propertyNames.map(clean).filter(Boolean) : [];
  if (arr.length === 1 && isName(arr[0]) && (inp.sentCount == null || inp.sentCount <= 1)) return { opening: `お送り頂きました${arr[0]}につきまして`, via: "property_names" };
  const b = inp.brought;
  if (b && b.count > 0) {
    const named = b.names.map(clean).filter(isName);
    if (named.length === b.count && (inp.sentCount == null || inp.sentCount === b.count)) return { opening: `お送り頂きました${named.join("・")}につきまして`, via: "brought" };
  }
  return null;
}
/** 台帳の読みが要るか（画面の名前で決まらない時だけ読む） */
export function cmUnavailNeedsBrought(inp: Omit<CmUnavailOpeningIn, "brought">): boolean {
  return cmUnavailOpening({ ...inp, brought: null }) === null;
}
