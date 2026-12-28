// app/lib/pref-map-area-unread.ts — エリアの読めない語（「治安が良い」等）をこだわりの地図の quote と strength で読む（作業員E ⑨・2026-12-09）
//
// 竹内さんの決定 12/09（設計知見 f77f229c「物件検索の決め打ちは全部ブレインと連携」）:
//   area-want.ts が駅・区・線に直せない語は unread に残り、condition-tiers は「要確認（unsure）」の1行にするだけだった（強さが分からない）。
//   → ① ブレインに読めない語を材料で渡し、地図（pref_map）の area か other に、その語を quote（お客様の字のまま）と strength で書かせる
//      （areaUnreadCallLine・PREF_MAP_BRAIN の地図を頼む番だけ）
//     ② API の出口で、段の「エリアに読めない言葉＝要確認」の行に地図の強さを当てる（withAreaUnreadPrefMap・段の作り直しはしない・condition_tiers は書かない）
//   駅に直す所（area-want・condition-tiers の読み）は今の部品のまま。地図の項目が要確認（unsure・needs_check）・quote が重ならない時は今のまま。
//   決定論（要確認）と地図の強さの違いは、行の why に「地図: …（決定論は要確認）」で残す（記録）。
// スイッチ PREF_MAP_AREA_UNREAD（既定 off）。off・地図なしは何も変えない。地図は readPrefMap だけで読む（作業員C の約束）。
import type { ConditionTiers, CondPart, Strength } from "./condition-tiers";
import { parseAreaWant } from "./area-want";
import { readPrefMap, normQuote, PREF_KEY_JA, type PrefMap, type PrefItem } from "./pref-map";
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const prefMapAreaUnreadOn = (env?: Env) => stagedOnGlobal("PREF_MAP_AREA_UNREAD", env);

const STRENGTH_JA: Record<Strength, string> = { must: "必須", first: "第一", second: "第二", third: "第三", ng: "NG", unsure: "要確認" };

/** 読めない語に重なる地図の項目（area か other・要確認でない物）。重なり＝字を揃えて片方がもう片方を含む（2字以上） */
export function prefItemForUnread(map: PrefMap | null | undefined, unread: string): PrefItem | null {
  const u = normQuote(unread);
  if (!map || u.length < 2) return null;
  for (const it of map.items) {
    if (it.item !== "area" && it.item !== "other") continue;
    if (it.strength === "unsure" || it.needs_check) continue;
    const q = normQuote(it.quote);
    if (q.length >= 2 && (q.includes(u) || u.includes(q))) return it;
  }
  return null;
}

/** ② 段の「エリアに読めない言葉＝要確認」の行に地図の強さを当てる（純関数・当たらなければ t のまま） */
export function applyAreaUnreadPrefMap(t: ConditionTiers, map: PrefMap | null | undefined): ConditionTiers {
  if (!map) return t;
  let touched = false;
  const parts: CondPart[] = t.parts.map((p) => {
    if (p.item !== "area" || p.strength !== "unsure" || !/読めない言葉/.test(p.why)) return p;
    const it = prefItemForUnread(map, p.text);
    if (!it) return p;
    touched = true;
    return { ...p, strength: it.strength, why: `地図: ${STRENGTH_JA[it.strength]}「${it.quote}」（${PREF_KEY_JA[it.item]}・決定論は要確認）` };
  });
  // 駅に直せた言い方と並んだ読めない語（「梅田周辺・治安が良いところ」）は、段に行が作られず消えていた → 地図に強さがある時だけ行を足す
  for (const u of parseAreaWant(t.area?.raw ?? "").unread) {
    if (parts.some((p) => p.item === "area" && normQuote(p.text).includes(normQuote(u)))) continue;
    const it = prefItemForUnread(map, u);
    if (!it) continue;
    touched = true;
    parts.push({ item: "area", strength: it.strength, text: u, why: `地図: ${STRENGTH_JA[it.strength]}「${it.quote}」（${PREF_KEY_JA[it.item]}・決定論は段に無し）` });
  }
  return touched ? { ...t, parts } : t;
}

/** API の出口（withPrefMapTiers の後に重ねる）。off・地図なしは t のまま */
export function withAreaUnreadPrefMap(t: ConditionTiers | null, storedTiers: unknown, env?: Env): ConditionTiers | null {
  if (!t || !prefMapAreaUnreadOn(env)) return t;
  return applyAreaUnreadPrefMap(t, readPrefMap({ condition_tiers: storedTiers }));
}

/** ① ブレインへの材料の1行（スイッチ・地図を頼む番かは呼ぶ側で見る）。読めない語が無ければ空 */
export function areaUnreadMaterialText(desiredArea: string | null | undefined): string {
  const raw = String(desiredArea ?? "").trim();
  if (!raw) return "";
  const unread = parseAreaWant(raw).unread.filter((u) => normQuote(u).length >= 2).slice(0, 5);
  if (!unread.length) return "";
  return `\n【エリアの読めない語（駅・区に直せない）】${unread.map((u) => `「${u}」`).join("・")}。pref_map の area（エリアのこだわり）か other に、quote をこの字のまま入れて strength を決める（駅に直すのは別の部品・推測で駅を書かない）`;
}
