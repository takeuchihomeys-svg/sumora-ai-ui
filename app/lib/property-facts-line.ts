// app/lib/property-facts-line.ts — AIX【物件オススメ】の材料に、この物件の資料から読めた事実を全部（話題ごと・決まった並び）1〜2行で渡す（純関数・LLM なし・DB なし）
//
// 2026-12-02 夜 作業員A（統括役の頼み・C の物差し audit-aix-pickup-text: 物件オススメの事実の載る率は全体 16%・appeal 15%）:
//   竹内さんの物件オススメの推し（appeal）は、物件の資料の事実を並べる（敷金礼金なし・築年・設備・帖数・駅徒歩・家賃と管理費）。
//   今の訴求の材料（recommend-appeal-points・RECOMMEND_APPEAL_POINTS）は「お客様の希望に合う強み」を1〜2点選ぶ形で、資料の事実の大半が材料に載らない。
//   ここは選ばずに「資料に有る事実」を話題ごとに並べるだけ（どれを書くかは文を書く側）。#479 の決まり（設備の言い換えは「あり」・「設置可」だけは付いている扱いにしない）は
//   話題の判定（recommendation-gaps.factTopics）にそのまま従う＝ここで新しく判定しない。
// ■ 決め
//   ・資料に値が無い話題は出さない（作らない）。数字は資料の値そのまま（factPhrase）。間取り図の画像で読んだ帖数は書かない（竹内さんの答え 12/02 午後）
//   ・1行に「・」を4つ以上並べない（入れない事＝詰め込んだ長い行）＝区切りは「、」、話題は「お金」「建物」「設備」の3行に分ける
//   ・スイッチ AIX_PROPERTY_FACTS_LINE（既定 off）
import type { CandidateFacts } from "./candidate-facts";
import { factTopics, TOPIC_LABEL, type TopicKey } from "./recommendation-gaps";
import { factPhrase } from "./recommend-appeal-points";
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const propertyFactsLineOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_PROPERTY_FACTS_LINE", env, STAGE_OFF);

const MONEY: TopicKey[] = ["rent", "zero_deposit", "free_rent", "low_initial"];
const BUILDING: TopicKey[] = ["layout", "spacious", "new_build", "floor2", "corner", "station_near", "pet"];
const EQUIP: TopicKey[] = ["bath_toilet", "washbasin", "laundry_in", "kitchen", "autolock", "delivery_box", "security", "bath_dryer", "reheating", "internet", "storage", "parking", "furnished", "sunny"];

/** この物件の事実（資料にある物だけ）を3行まで。何も無ければ "" */
export function propertyFactsLines(c: CandidateFacts | null | undefined): string {
  if (!c) return "";
  const yes = new Set(factTopics(c).yes);
  const phrase = (k: TopicKey): string | null => {
    if (k === "layout") return c.floor_plan ? String(c.floor_plan) : null;
    if (k === "rent") return factPhrase("rent", c);
    if (k === "spacious" || k === "station_near" || k === "new_build" || k === "floor2") return factPhrase(k, c);
    return yes.has(k) ? (factPhrase(k, c) ?? TOPIC_LABEL[k]) : null;
  };
  const row = (label: string, keys: TopicKey[]) => {
    const bits = [...new Set(keys.map(phrase).filter((x): x is string => !!x))];
    return bits.length ? `${label}: ${bits.join("、")}` : "";
  };
  const lines = [row("お金", MONEY), row("建物", BUILDING), row("設備", EQUIP)].filter(Boolean);
  return lines.length ? `\n【この物件の資料の事実（資料に有る物だけ・どれを書くかは文の側）】\n${lines.join("\n")}` : "";
}
