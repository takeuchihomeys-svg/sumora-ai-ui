// app/lib/area-own-words.ts — 希望エリアは「お客様が自分の言葉で言った地名」の時だけ書き換える（純関数・2026-12-05 作業員A）
//
// 12/04 の1件: お客様の短い返事（「できるだけ近い所」等・地名なし）に、P4（line-webhook-text の条件の抜き出し・Haiku）が
//   前のスタッフの文（物件の紹介＝物件の最寄りの「忍ケ丘」）を読んで、登録の希望エリア（desired_area）を「忍ケ丘駅周辺(片町線沿線付近)」に丸ごと置き換えた。
//   物件の名前・物件の話の中の地名はお客様の希望ではない。
// 決め（統括役の頼み・竹内さん 12/05 最優先）: 抜き出した希望エリアの地名が、お客様のその発言の字に1つも無い時は、希望エリアを書き換えない。
//   地名の字の当て方: 抜き出した値を「・、/」で分け、「駅」「周辺」「付近」「沿線」「(…)」「大阪市」等を外した頭の字（2字以上）がお客様の字にあるか
// スイッチ P4_AREA_OWN_WORDS（段で読む・既定 off）: off の間もログ P4:area-own-words に「止めたつもり」を残す
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const p4AreaOwnWordsOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("P4_AREA_OWN_WORDS", env, STAGE_OFF);
/** 会話の段（rollout_overrides の yuma 等）でも読む（webhook は段の入れ物の外のことがある） */
export async function p4AreaOwnWordsOnFor(conversationId: string | null | undefined): Promise<boolean> {
  try { return await (await import("./rollout")).stageOnNow("P4_AREA_OWN_WORDS", conversationId ?? null); } catch { return p4AreaOwnWordsOn(); }
}

/** ブレインの橋（brain_bridge）・条件ブレイン（condition_brain）の希望エリアの書き込みにも同じ判定を当てる（BRAIN_AREA_OWN_WORDS 既定 off・2026-12-05） */
export async function brainAreaOwnWordsOnFor(conversationId: string | null | undefined): Promise<boolean> {
  try { return await (await import("./rollout")).stageOnNow("BRAIN_AREA_OWN_WORDS", conversationId ?? null); } catch { return stagedOn("BRAIN_AREA_OWN_WORDS", process.env, STAGE_OFF); }
}

const nk = (s: string) => String(s ?? "").normalize("NFKC").replace(/\s+/g, "");
/** 希望エリアの値 → 地名の芯（2字以上・重なりなし） */
export function areaCores(area: string | null | undefined): string[] {
  const out = new Set<string>();
  for (const raw of nk(area ?? "").split(/[・、,，/／|｜]+/)) {
    const c = raw
      .replace(/[（(][^）)]*[）)]/g, "")
      .replace(/^大阪府/, "").replace(/^大阪市/, "")
      .replace(/(?:駅)?(?:周辺|付近|近辺|辺り|あたり|エリア|沿線|全域|方面)+$/, "")
      .replace(/駅$/, "")
      .trim();
    if (c.length >= 2) out.add(c);
  }
  return [...out];
}
/** 抜き出した希望エリアの地名が、お客様の発言の字に1つでもあるか（地名が取れない値は「ある」とみなす＝止めない） */
export function areaInOwnWords(newArea: string | null | undefined, customerText: string | null | undefined, oldArea?: string | null): { ok: boolean; cores: string[] } {
  // 前の値に無かった地名（今回足した・置き換えた分）だけを見る
  const old = new Set(areaCores(oldArea));
  const cores = areaCores(newArea).filter((c) => !old.has(c));
  if (!cores.length) return { ok: true, cores };
  const t = nk(customerText ?? "");
  const hit = cores.some((c) => t.includes(c) || (c.endsWith("区") && t.includes(c.slice(0, -1))) || (c.endsWith("市") && t.includes(c.slice(0, -1))));
  // 路線・地域の言い方（「環状線や片町線」「御堂筋線沿い」「ミナミ近く」）は駅に広げて書く道がある＝地名の字が一致しなくても止めない（監査 path_c の4番）
  const placeTalk = /[線駅区市町村]|沿い|方面|エリア|周辺|ミナミ|キタ|梅田|難波|なんば|天王寺|京橋/.test(t);
  return { ok: hit || placeTalk, cores };
}
