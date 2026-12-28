// app/lib/condition-tiers.ts — 物件出しの条件の段（第一・第二・必須・NG・要確認）を、お客様の言葉から決定論で読む（純関数・DB 依存なし）
//
// 2026-12-02 作業員D（竹内さん 12/02 昼「これ優先でここの部分細かく把握できるように強化していく。第２希望の部分も強化。
//   お客さんによってちゃんと把握できるように」・統括役の頼み）。
//   実例（ギガ賃貸のお客様・名前は伏せる）のヒアリングの答え:
//     ③広さ・間取り「1dkあれば嬉しいが1k5など、8畳あれば助かる」⑤エリア「京橋行きやすいエリア、東淀川なども」
//   拡張に届いていたのは「所在地: 京橋行きやすいエリア・東淀川」「1DK希望（1Kでも8畳あれば可）」だけで、
//   ・京橋に行きやすい駅（10/02 の決め ⑯ 電車15分・乗り換えなし）は「東淀川」の区があるため作られず（area-want の isConcreteArea）
//   ・1DK と 1K を1回で検索し、1K の広さの条件は入っていなかった（「8畳あれば」は「以上」が無く読まれない）
//   竹内さんの決め（12/02 昼）: 第一 1DK／第二 1K で洋室5帖以上・「京橋に行きやすい」は電車15分まで・東淀川なども＝和集合。
//
// ■ 決まり
//   1. 希望の強さの言葉の表（STRENGTH_WORDS）で、項目ごとの言い方を 第一（first）・第二（second）・必須（must）・NG（ng）・要確認（unsure）に分ける。
//      何も付かずに書いた条件は第一（その人の希望）。決めつけられない言い方（「かも」「迷って」「どちらでも」「相談」・強さの言葉がぶつかる）は要確認。
//   2. 同じ項目で、逆接（「〜が」「けど」「でも」）や「〜でも可」「〜など」「妥協」「最悪」の後に出た物は第二。
//      「〜も」「〜なども」「〜や」はエリアでは並び（第一と同じ強さで足す＝和集合）。
//   3. 段（tiers）: 第一の段＝第一と必須だけ・第二の段＝第一の段のうち第二がある項目だけ第二に替えた物（第二が1つも無ければ段は1つ）。
//   4. 推測で値を作らない（読めない言い方は parts に出さず unread に残す）。お客様の元の言葉（raw）はいつも残す。
//   4b. 2026-12-02 竹内さんの訂正「家賃とかは広げて検索で出来るので細かい部分は大丈夫…第一希望の広げて検索すればその家賃５千円の差は埋まる」:
//      拡張の「広げて検索」が吸収する差（家賃 +5,000円〈10万超は +10,000円・家賃が必須の人は上げない〉・築年数 +5年・駅の前後1駅・
//      LDK→同じ部屋数の DK・難波/心斎橋の3区）は段に分けない＝第一（広げて検索で拾う）にする（WIDE_ABSORBS）。
//      段に分けるのは広げて検索で埋まらない物だけ: 間取りの種類（1DK→1K）・広さの下限・エリアの言い方の並び。
//   5. 検索し直しの線: 第一の段の検索の結果が RETRY_MIN_RESULTS（5件）より少なければ第二の段で検索し直す（拡張が行う・ここは線を渡すだけ）。
//
// ■ 入力
//   ヒアリングのフォームの答え（condition-format の analyzeSumoraForm().values・元の言葉のまま）が一番確か。
//   無い時は property_customers の列（desired_area・floor_plan 等＝LLM が書いた文）から読む（言葉が要約されて「なども」等が落ちている事がある）。
//
// ■ スイッチ PROPERTY_CONDITION_TIERS（既定 off）。off の間は API が condition_tiers を返さない（area-want の和集合も off）。

import { customerAreaPlan, parseAreaWant } from "./area-want";
import { joToFloorAreaMin } from "./rent-raise";
import { linesInText, normWard, normStation, STATION_LINES, wardOfStation, stationsInText, wardsInText, stationKeyOf } from "./osaka-geo";
import { readAreaPhrases, type AreaPhraseHit } from "./area-phrases";
import { transitData } from "./transit-route"; // 2026-12-04 作業員L 2代目（線の区間）
import { parseListingText } from "./listing-text";
import type { AreaPlan } from "./osaka-area-profile";
import { rangeLineSecondOf } from "./area-range-line-second"; // 2026-12-12 作業員S2（AREA_RANGE_LINE_SECOND）
import { readRankLabels, rankTextsOf, rankItemsOf } from "./second-pref-read"; // 2026-12-27 統括役（SECOND_PREF_CUSTOMER_ONLY・お客様が書いた「第N希望」・KB 8438b72d）

export type CondItem = "floor_plan" | "floor_area" | "area" | "rent" | "building_age" | "floor_level" | "equipment" | "move_in" | "walk" | "initial_cost";
/** 2026-12-28 作業員W1（#2024 ③・竹内さん 12/28 14時台「第三希望の行も作る」KB b85c5702）: third＝お客様が「第三希望」と書いた値（段3・SECOND_PREF_CUSTOMER_ONLY の時だけ作る） */
export type Strength = "first" | "second" | "third" | "must" | "ng" | "unsure";
export const ITEM_JA: Record<CondItem, string> = {
  floor_plan: "間取り", floor_area: "広さ", area: "エリア", rent: "家賃", building_age: "築年数", floor_level: "階",
  equipment: "設備", move_in: "入居時期", walk: "徒歩", initial_cost: "初期費用",
};
export const STRENGTH_JA: Record<Strength, string> = { first: "第一", second: "第二", third: "第三", must: "必須", ng: "NG", unsure: "要確認" };

/** 1つの言い方（項目×強さ×値）。norm は検索・判定に使える形に直せた時だけ */
export type CondPart = {
  item: CondItem;
  strength: Strength;
  /** お客様の言葉のその部分 */
  text: string;
  /** 決めた理由（当たった強さの言葉） */
  why: string;
  /** 並び（エリアの「〜も・なども・や」＝第一と同じ強さで足す） */
  parallel?: boolean;
  /** 2026-12-27 統括役（SECOND_PREF_CUSTOMER_ONLY・KB 8438b72d）: お客様が自分で「第N希望」と書いた値（広げて検索に寄せない・第二希望の根拠） */
  explicit?: boolean;
  norm?: {
    plans?: string[];        // ["1DK"]
    jo?: number;             // 洋室の帖
    sqm?: number;            // 専有の㎡
    yenMax?: number;         // 円
    yenMin?: number;
    years?: number;          // 築年数の上限
    floorMin?: number;       // 〜階以上
    floorMax?: number;       // 〜階以下
    minutes?: number;        // 徒歩分
    near?: boolean;          // 駅近の印（竹内さんの決め 12/09: 駅近＝徒歩10分以内・minutes に 10 を入れる・2026-12-09 CONDITION_KINDS_MORE）
    newBuild?: boolean;      // 新築の印（築浅＝築10年以内の中の印・2026-12-09 CONDITION_KINDS_MORE）
  };
};

export type ConditionTier = {
  /** 2026-12-28 #2024 ③: 3＝お客様が「第三希望」と書いた段（SECOND_PREF_CUSTOMER_ONLY の時だけ・並びは 第一→第二→第三） */
  rank: 1 | 2 | 3;
  floor_plans: string[];
  room_jo_min: number | null;
  floor_area_min: number | null;
  rent_max: number | null;
  /** この段で第二に替えた項目（rank 2 だけ） */
  changed: CondItem[];
  /** ⑩ 第二の段で足すエリア（お客様の言葉のまま・「〜も検討可」） */
  area_add?: string[];
  /** ⑫ 条件を1つ変えた物も別に探す（お客様が頼んだ） */
  relax?: boolean;
  /** 画面・ブレインに出す1行（事実だけ） */
  line: string;
  /** 2026-12-08 夜 作業員D（AREA_SECOND_TIER・既定 off・API の出口で area-second-tier が付ける）: この段で探すエリア */
  area?: TierArea;
  /** 2026-12-09 作業員D（PREF_MAP_TIERS・既定 off・API の出口で pref-map-tiers が付ける）: こだわりの地図で第二を替えた・替えなかった理由 */
  pref?: string[];
  /** 2026-12-27 統括役（SECOND_PREF_CUSTOMER_ONLY・既定 off）: 第二の段の出どころ（customer＝お客様が言った第二希望だけで作った段） */
  origin?: "customer";
  /** 2026-12-27 統括役: お客様が第二希望で言った言葉（段で値を持たない項目も・画面と第二希望の行に出す） */
  said?: Array<{ item: CondItem; text: string }>;
  /** 2026-12-27 統括役（SECOND_PREF_CUSTOMER_ONLY）: この段は探さない（要確認）の理由。お客様が書いた第二希望の場所が駅・区の表で読めない時など＝第一の値で代わりに探さない */
  hold?: string;
};
/**
 * 段ごとのエリア（AREA_SECOND_TIER）。stations・wards はこの段で探す駅・区の全部。
 *   added はこの段で第一に足した分（第一の駅・区は外す）。第一の段は added が null。
 *   エリアだけを替えた第二の段は stations＝added（第一はもう探した）。間取り等も替えた第二の段は stations＝第一∪added（第一の場所の第二の間取りも探す）
 */
export type TierArea = {
  stations: string[];
  wards: string[];
  added: { stations: string[]; wards: string[] } | null;
  /** first＝第一のまま／order＝お客様が書いた順／adjacent＝駅で書いた希望の同じ路線の前後1駅／line＝駅と沿線の両方を書いた希望のその沿線の駅（12/09 竹内さん） */
  from: "first" | "order" | "adjacent" | "line";
  why: string;
  sites?: import("./condition-tiers-sites").TiersSites;
};

export type ConditionTiers = {
  v: 1;
  parts: CondPart[];
  tiers: ConditionTier[];
  /** エリア: 元の言葉・基準の駅の範囲（area_plan）・言い方ごとの駅（phrases）。stations・wards は検索に入れる和集合（拡張はこれを使う） */
  area: { raw: string; plan: AreaPlan | null; phrases: AreaPhraseHit[]; stations: string[]; wards: string[]; /** 2026-12-05 作業員L 2代目（CONDITION_TIERS_SITES・既定 off）: サイトごとの駅・区の表記（API の出口で付ける・condition-tiers-sites） */ sites?: import("./condition-tiers-sites").TiersSites } | null;
  /** ⑪「古すぎなければ」＝築は問わない・古い物件はリノベ済みを優先（ピックアップの並べ方の印・竹内さんの決め 12/02） */
  renovated_first: boolean;
  /** ⑫「それ以外でも〜も探して」「どれか1つ条件を変えた物件も」＝第二希望として別に探す（お客様の言葉） */
  relax: Array<{ text: string; why: string }>;
  /** 2026-12-09 作業員D（PREF_MAP_RELAX_ORDER・既定 off・API の出口で pref-map-tiers が付ける）: 0件・少ない時にゆるめる順（こだわりの地図の relax_rank の順・拡張が1つずつ当てる） */
  relax_order?: Array<{ item: string; to: number | string | string[]; why: string }>;
  /** 場面B: 気に入った物件の画像から読んだ参考（第一・第二は書き換えない・食い違いは unsure に1行・竹内さんの決め 38①） */
  reference: ConditionReference[];
  retry: { minResults: number };
  /** 要確認（決めつけられない言い方）・読めなかった言葉 */
  unsure: CondPart[];
  unread: string[];
  /** 入力がフォームの答えか列か */
  source: "form" | "columns";
  /** 2026-12-05 作業員D（CONDITION_TIERS_NEWER_COLUMNS）: フォームより後に LINE で変わり、列の字に替えた項目（フォームの字は退役）。無い時は付けない */
  formRetired?: Array<{ key: "area" | "floor_plan" | "rent"; at: string }>;
  /** 2026-12-09 作業員D（CONDITION_TIERS_TURN_AGE_SIZE・既定 off・tiers-turn-age-size.ts）: フォームより後の発言で足した築年数・数の無い広さ（1行に添えるだけ・検索の値は変えない）。無い時は付けない */
  turn_line?: string;
  /** 2026-12-27 統括役（SECOND_PREF_CUSTOMER_ONLY・既定 off・KB 8438b72d）: この段を「お客様が言った第二希望だけ」の決まりで作った印（保存した段の古い作り方と分ける） */
  second_rule?: "customer_only";
  /** 2026-12-27 統括役: お客様が「第二希望は特にない」と言った（読めない・時間切れは付けない＝無いと決めない） */
  second_none?: true;
};

export const RETRY_MIN_RESULTS = 5;
/**
 * 条件の段に使うフォームの答え（純関数）: 埋まったフォーム（受信の見分け）か、見出しが3つ以上あって値が3つ以上読めた物（見出しの次の行に値を書く形・holdout ch009）。
 *   受信の見分け（isFilledForm）は変えない＝ここだけの読み
 */
export function formValuesForTiers(v: { isFilledForm: boolean; labelCount: number; values: Record<string, string> }): Record<string, string> | null {
  const n = Object.keys(v.values ?? {}).length;
  return n && (v.isFilledForm || (v.labelCount >= 3 && n >= 3)) ? v.values : null;
}
/** ⑪ 築は問わない言い方 */
export const OLD_OK_RE = /古すぎ(?:なければ|なかったら|ない(?:なら|限り|程度))|古くなければ|古過ぎなければ|築(?:年数)?(?:は)?(?:古すぎなければ|問わない|こだわらない|気にしない)/;
/** ⑫ 条件を変えた物も別に探す言い方 */
export const RELAX_RE = /それ以外(?:でも|も)[^。\n]{0,20}(?:探して|お願い|見たい|紹介)|(?:どれか|いずれか|何か)\s*[1一ひと]つ(?:の)?条件(?:を)?(?:変え|ずらし|外し)[^。\n]{0,12}|条件(?:を)?[1一ひと]つ(?:変え|ずらし|外し)[^。\n]{0,12}/g;

/**
 * 拡張の「広げて検索」が吸収する項目（chrome-extension の popup.js・resolution-core.js・wide-rent.js・page-script.js を読んだ・12/02）。
 *   ここに入る項目の「第二」は段に分けず、第一（広げて検索で拾う）に寄せる。
 */
export const WIDE_ABSORBS: ReadonlySet<CondItem> = new Set<CondItem>(["rent", "building_age", "walk"]);
export const WIDE_ABSORB_NOTE = "（広げて検索で拾う）";
/** 広げて検索が足す間取り（LDK → 同じ部屋数の DK・page-script／itandi-page-script） */
export function wideAddedPlans(plans: ReadonlyArray<string>): string[] {
  return plans.filter((p) => /LDK$/i.test(p)).map((p) => p.replace(/LDK$/i, "DK"));
}

/**
 * 希望の強さの言葉の表（項目に関係なく使う）。上から順に見る。
 *   ng と must は第一より強い。second は同じ項目の2つ目以降に付く言い方。unsure は決めつけられない言い方。
 */
export const STRENGTH_WORDS: ReadonlyArray<{ strength: Strength; re: RegExp; label: string }> = [
  { strength: "ng", re: /NG|ＮＧ|不可(?!能)|(?:は|が)?(?:嫌|いや|イヤ)(?:です)?|避けたい|以外|ダメ|だめ|無理|×|❌|(?:和室|ロフト|3点ユニット|三点ユニット|ユニットバス|階段)(?:は)?(?:なし|無し|がない|が無い)/i, label: "NG・不可・嫌・避けたい・以外・❌・和室なし" },
  { strength: "must", re: /絶対|必須|必ず|マスト|じゃないと|でないと|は譲れない|譲れない/, label: "絶対・必須・必ず・譲れない" },
  { strength: "unsure", re: /かも(?:しれ)?|迷って|迷い|どちらでも|どっちでも|要相談|相談(?:したい|させて|中|して(?:から|決め))|検討中|未定|わから|分から|分かりません|わかりません|決めて(?:い)?ません|決めてない|決まって(?:い)?(?:ない|ません)/, label: "かも・迷って・どちらでも・相談・未定" },
  { strength: "second", re: /でも(?:可|OK|ok|大丈夫|いい|良い|構いません|かまいません)?|なら(?:可|OK|ok|大丈夫|いい|良い)|妥協|最悪|許容|ギリギリ|ぎりぎり|まででも|など(?!も)|検討(?:可|可能|でき|OK)/, label: "でも可・なら可・妥協・最悪・など・検討可" },
  { strength: "first", re: /できれば|出来れば|あれば(?:嬉しい|うれしい|助かる|いい|良い)|が(?:理想|いい|良い|希望)|希望|理想|第一|第1|優先|ほしい|欲しい/, label: "できれば・あれば嬉しい・希望・理想・第一" },
];

const nf = (s: string) => String(s ?? "").normalize("NFKC");
/** 逆接・区切りで節に分ける（「1dkあれば嬉しいが1k5など、8畳あれば助かる」→ 3節） */
export function clausesOf(text: string): string[] {
  return clausesWithContrast(text).map((c) => c.text);
}
/** 節と「逆接の後か」（「〜が」「けど」の後の節は譲った言い方＝同じ項目なら第二）。並べただけ（「1LDK、2DK」「AかB」）は逆接ではない */
export function clausesWithContrast(text: string): Array<{ text: string; contrast: boolean }> {
  return nf(text)
    .replace(/(嬉しい|うれしい|助かる|希望|理想|いい|良い)(?:です)?(?:が|けど|けれど|けれども)/g, "$1｜※")
    .replace(/(?:ですが|ですけど|けど|けれど)/g, "｜※")
    .split(/[｜、,，。\n／/（）()]/)
    .map((x) => x.trim())
    .filter((x) => x && x !== "※")
    .map((x) => (x.startsWith("※") ? { text: x.slice(1).trim(), contrast: true } : { text: x, contrast: false }))
    .filter((x) => !!x.text);
}

/** ④ 「最大で1LDK」「1LDKまで」→ 1K〜その間取り（竹内さんの決め 12/02 昼） */
export const PLAN_ORDER = ["1K", "1DK", "1LDK", "2K", "2DK", "2LDK", "3K", "3DK", "3LDK", "4K", "4DK", "4LDK"] as const;
export function plansUpTo(max: string): string[] {
  const i = (PLAN_ORDER as ReadonlyArray<string>).indexOf(max.toUpperCase());
  return i < 0 ? [] : PLAN_ORDER.slice(0, i + 1);
}
/** 節の強さ（表の上から最初に当たった物）。何も当たらなければ null（呼ぶ側で既定の強さ） */
export function strengthOf(clause: string): { strength: Strength; why: string } | null {
  const hits = STRENGTH_WORDS.filter((w) => w.re.test(clause));
  if (!hits.length) return null;
  // first と second が同じ節に出たら second（「1Kでもあれば嬉しい」は譲った言い方）。ng・must・unsure は先に当たった物
  const strong = hits.find((h) => h.strength === "ng" || h.strength === "must" || h.strength === "unsure");
  if (strong) return { strength: strong.strength, why: strong.label };
  const second = hits.find((h) => h.strength === "second");
  if (second) return { strength: "second", why: second.label };
  return { strength: hits[0].strength, why: hits[0].label };
}

const PLAN_RE = /([1-5])\s*(S?LDK|DK|K|R)(?![a-z])\s*(?:(\d{1,2}(?:\.\d)?)(?:\s*(?:畳|帖|j(?![a-z]))|(?![\d.A-Za-z])))?/gi;
/** 「1〜2LDK」＝1LDK と 2LDK（並び） */
const PLAN_NUM_RANGE_RE = /([1-4])\s*[〜~～-]\s*([1-4])\s*(S?LDK|DK|K)(?![a-z])/i;
const JO_RE = /(\d{1,2}(?:\.\d)?)\s*(?:畳|帖|j(?![a-z]))/gi;
const SQM_RE = /(\d{2,3}(?:\.\d)?)\s*(?:㎡|平米|m2|m²)/gi;

// ── 2026-12-09 作業員D（統括役の決め・竹内さんの決め 12/09・CONDITION_KINDS_MORE 既定 off）──────────────────────
//   30日のお客様の通で condition-tiers の読みが拾えなかった言い方（広め・築浅・新築・駅近）を、ここ（読みの1か所）に足す。
//   condition-reading.readConditionStatements の 広さ・築年数・階・徒歩 も、この読みを呼ぶ（別の正規表現を作らない）。
//   竹内さんの決め 12/09: 「築浅」は築10年以内・「駅近」は徒歩10分以内で探す（検索の値に入れる）。新築は築浅の中の印（newBuild）として残す。
//   「広め」は数を決めつけない（norm なし＝検索の値にしない・印と言葉だけ）。
export const AGE_NEW_YEARS = 10;
export const STATION_NEAR_MINUTES = 10;
export function kindsMoreOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Record<string, string | undefined>, d: { kind: "off" }) => boolean }).__switchStagedOn;
  if (g) return g("CONDITION_KINDS_MORE", env, { kind: "off" });
  return (env.CONDITION_KINDS_MORE ?? "").trim().toLowerCase() === "on";
}
export const SIZE_WIDE_RE = /広め|広い(?:お?部屋|所|ところ|物件|方)|広さ(?:重視|優先|が欲しい|がほしい)/;
/** 部屋の一部（キッチン・収納 等）の広さはお部屋の広さではない（30日の監査:「キッチン広めのパントリー」「クローゼットは少し広めで」） */
export const PART_WIDE_RE = /(?:キッチン|台所|クローゼット|収納|押入|パントリー|バルコニー|ベランダ|玄関|浴室|お風呂|風呂|浴槽|トイレ|洗面|脱衣|駐車|駐輪|庭)[^、。,\n]{0,6}広/;
/** こだわらない言い方（「新築じゃなくても」「広さは気にしません」） */
export const NOT_PARTICULAR_RE = /(?:じゃなく|でなく|ではなく)て?も|こだわ(?:らない|りません|りはない|りない|りなし)|気にしない|気にしません|問わない|問いません|不問|特になし|特に無し|どちらでも|何でも|なんでも/;
const AGE_NEW_RE = /築浅|新築/;
const STATION_NEAR_RE = /駅近|駅チカ|駅ちか|駅(?:から|に)(?:近|ちか)/;
const bareNumOf = (t: string, max: number, bare: boolean) => { if (!bare) return null; const u = nf(t).trim(); const m = u.match(/^(?:築)?\s*(?:\d{1,2}\s*[〜~～\-]\s*|[〜~～\-]\s*)?(\d{1,2})\s*(?:以内|以下|まで|くらい|ぐらい|程度)?$/); return m && Number(m[1]) > 0 && Number(m[1]) <= max ? Number(m[1]) : null; };
/** 築年数の欄の答え・築の節 → norm（数の「N年」・単位の無い数〈bare〉・more の時は築浅/新築＝10年以内） */
export function buildingAgeNormOf(t: string, bare: boolean, more = false): CondPart["norm"] | null {
  const m = t.match(/(\d{1,2})\s*年/); if (m) return { years: Number(m[1]) };
  const b = bareNumOf(t, 60, bare); if (b != null) return { years: b };
  if (more && AGE_NEW_RE.test(t) && !NOT_PARTICULAR_RE.test(t) && !OLD_OK_RE.test(t)) return { years: AGE_NEW_YEARS, ...(/新築/.test(t) ? { newBuild: true } : {}) };
  return null;
}
/** 徒歩の欄の答え・徒歩の節 → norm（「N分」・単位の無い数〈bare〉・more の時は駅近＝徒歩10分以内と近めの印） */
export function walkNormOf(t: string, bare: boolean, more = false): CondPart["norm"] | null {
  const m = t.match(/(\d{1,2})\s*分/); if (m) return { minutes: Number(m[1]) };
  const b = bareNumOf(t, 30, bare); if (b != null) return { minutes: b };
  if (more && STATION_NEAR_RE.test(t) && !NOT_PARTICULAR_RE.test(t)) return { minutes: STATION_NEAR_MINUTES, near: true };
  return null;
}
/** フォームでない発言の築年数（「築5年までがいい」「築浅物件をピックアップ」）。物件の話（「築20年の物件ですね」）は上限の言葉が無いので読まない */
export function readBuildingAgeText(text: string, more: boolean): CondPart[] {
  const out: CondPart[] = [];
  for (const c of clausesOf(nf(text))) {
    if (!/築/.test(c) || NOT_PARTICULAR_RE.test(c) || OLD_OK_RE.test(c)) continue;
    const limited = /築\s*浅?\s*\d{1,2}\s*年\s*(?:以内|まで|以下|未満|くらい|ぐらい|程度)/.test(c);
    if (!limited && !(more && AGE_NEW_RE.test(c))) continue;
    const norm = buildingAgeNormOf(c, false, more);
    if (!norm) continue;
    const s = strengthOf(c);
    out.push({ item: "building_age", strength: s?.strength ?? "first", text: c, why: s?.why ?? (limited ? "築年数の上限" : "築浅＝築10年以内（竹内さんの決め 12/09）"), norm });
  }
  return out;
}
/** フォームでない発言の駅近（「もう少し駅から近い物件」）。数のある徒歩は呼ぶ側の読み（walk-minutes-text）のまま */
export function readStationNearText(text: string, more: boolean): CondPart[] {
  if (!more) return [];
  const out: CondPart[] = [];
  for (const c of clausesOf(nf(text))) {
    if (!STATION_NEAR_RE.test(c) || NOT_PARTICULAR_RE.test(c) || /\d{1,2}\s*分/.test(c)) continue;
    const s = strengthOf(c);
    out.push({ item: "walk", strength: s?.strength ?? "first", text: c, why: s?.why ?? "駅近＝徒歩10分以内（竹内さんの決め 12/09）", norm: { minutes: STATION_NEAR_MINUTES, near: true } });
  }
  return out;
}

/** ③広さ・間取り の答えを読む */
export function readFloorPlan(text0: string, opts?: { bareUnits?: boolean; sizePlan?: boolean; more?: boolean }): { parts: CondPart[]; unread: string[] } {
  // 「2L D K以上」（実物 ch015）の間取りの字の間の空白を寄せる
  // 「1K（洋室5帖以上）でも可」（作業員A の場面1・12/02 夜）: 間取りの直後のかっこは、その間取りの添え書き。
  // かっこで節を切ると「でも可」が間取りから離れて第一に読まれるので、かっこを外して同じ節に戻す
  // 「45以上　1LDK以上」（実物 dbe2cf9c・CONDITION_TIERS_BARE_UNITS）: 広さの欄の単位の無い 2〜3桁＋以上は㎡（15〜200）。別の節に切り出す
  const pre = opts?.bareUnits
    ? nf(text0).replace(/(^|[\s、,])(\d{2,3})\s*以上(?=$|[\s、,])/g, (all, head: string, n: string) => (Number(n) >= 15 && Number(n) <= 200 ? `${head}、${n}㎡以上、` : all))
    : text0;
  const text = nf(pre)
    .replace(/(?<=[0-9SLDKR])\s+(?=[SLDKR])/gi, "")
    .replace(/([1-5]\s*(?:S?LDK|DK|K|R))\s*[（(]([^（）()]{1,20})[）)]/gi, "$1 $2");
  const parts: CondPart[] = [];
  const unread: string[] = [];
  let planSeen = 0;
  let lastPlanStrength: Strength = "first";
  for (const cc of clausesWithContrast(text)) {
    const c = cc.text;
    const s = strengthOf(c);
    const plans: Array<{ plan: string; jo: number | null }> = [];
    // ④ 「最大で1LDK」「最大1LDK」「1LDKまで」は 1K〜1LDK を並び（第一）で
    // 2026-12-04 作業員L 2代目（C の新しい34件・#4・CONDITION_TIERS_SIZE_PLAN の時だけ）: 頭に「〜」だけの「〜2ldk」も上限まで（1K〜2LDK）＝「最大で」と同じ読み
    const upTo = c.match(/最大\s*(?:で|は)?\s*([1-4]\s*(?:S?LDK|DK|K))/i) ?? c.match(/([1-4]\s*(?:S?LDK|DK|K))\s*まで(?!でも)/i) ?? (opts?.sizePlan ? c.match(/^\s*[〜~～]\s*([1-4]\s*(?:S?LDK|DK|K))(?![a-z])/i) : null);
    if (upTo) {
      const range = plansUpTo(upTo[1].replace(/\s+/g, "").toUpperCase());
      if (range.length) {
        for (const pl of range) parts.push({ item: "floor_plan", strength: "first", text: c, why: `「${upTo[0]}」＝1K〜${upTo[1].toUpperCase()}（竹内さんの決め 12/02）`, norm: { plans: [pl] } });
        planSeen += range.length;
        continue;
      }
    }
    // 「1〜2LDK」＝1LDK と 2LDK（並び・第一）
    const nr = c.match(PLAN_NUM_RANGE_RE);
    if (nr) {
      for (const n of [nr[1], nr[2]]) parts.push({ item: "floor_plan", strength: "first", text: c, why: `「${nr[0]}」＝${nr[1]}${nr[3].toUpperCase()}と${nr[2]}${nr[3].toUpperCase()}`, norm: { plans: [`${n}${nr[3].toUpperCase()}`] } });
      planSeen += 2;
      continue;
    }
    for (const m of c.matchAll(PLAN_RE)) {
      const plan = `${m[1]}${m[2].toUpperCase()}`;
      const jo = m[3] ? Number(m[3]) : null;
      plans.push({ plan, jo: jo != null && jo >= 3 && jo <= 30 ? jo : null });
    }
    if (plans.length) {
      // 2つ目以降の間取りの節は、強さの言葉が無くても第二（「1DKあれば嬉しいが1K」）
      const strength: Strength = s?.strength ?? (planSeen > 0 && cc.contrast ? "second" : "first");
      const why = s?.why ?? (planSeen > 0 && cc.contrast ? "2つ目の間取り（逆接の後）" : planSeen > 0 ? "並べた間取り" : "書いてある間取り");
      // 間取りが1つの節で「洋室5帖以上」のように広さが添えてあれば、その間取りの広さ（かっこを外した添え書き）
      const sideJo = plans.length === 1 && plans[0].jo == null
        ? [...c.matchAll(JO_RE)].map((m) => Number(m[1])).find((v) => v >= 3 && v <= 30) ?? null
        : null;
      for (const p of plans) {
        parts.push({ item: "floor_plan", strength, text: c, why, norm: { plans: [p.plan] } });
        if (p.jo != null) parts.push({ item: "floor_area", strength, text: c, why: `${p.plan}の後ろの数（${p.jo}帖）`, norm: { jo: p.jo } });
        else if (sideJo != null) parts.push({ item: "floor_area", strength, text: c, why: `${p.plan}に添えた広さ（${sideJo}帖）`, norm: { jo: sideJo } });
      }
      // 「2LDKまたは50m2以上の1LDK」（C の読み直し 12/03 夜の実物・CONDITION_TIERS_BARE_UNITS）: 間取りの節の中の㎡も広さの部品にする
      if (opts?.bareUnits) {
        const sideSqm = [...c.matchAll(SQM_RE)].map((m) => Number(m[1])).find((v) => v >= 15 && v <= 200);
        if (sideSqm != null && !parts.some((p) => p.item === "floor_area" && p.text === c)) parts.push({ item: "floor_area", strength, text: c, why: `間取りの節に書いた広さ（${sideSqm}㎡）`, norm: { sqm: sideSqm } });
      }
      // 2026-12-09 作業員D（CONDITION_KINDS_MORE）: 「広めの1LDK」＝間取りの節の数の無い広さ（norm なし＝検索の値にしない・印と言葉だけ）
      if (opts?.more && SIZE_WIDE_RE.test(c) && !PART_WIDE_RE.test(c) && !NOT_PARTICULAR_RE.test(c) && !parts.some((p) => p.item === "floor_area" && p.text === c)) parts.push({ item: "floor_area", strength, text: c, why: "広め（数なし・検索の値にしない）" });
      planSeen += plans.length;
      lastPlanStrength = strength;
      continue;
    }
    const jo = [...c.matchAll(JO_RE)].map((m) => Number(m[1])).find((v) => v >= 3 && v <= 30);
    const sqm = [...c.matchAll(SQM_RE)].map((m) => Number(m[1])).find((v) => v >= 10 && v <= 200);
    if (jo != null || sqm != null) {
      // 広さだけの節（「8畳あれば助かる」）は、言葉が無ければ第一の希望（あれば良い）
      const strength: Strength = s?.strength ?? "first";
      parts.push({ item: "floor_area", strength, text: c, why: s?.why ?? "書いてある広さ", norm: jo != null ? { jo } : { sqm: sqm! } });
      continue;
    }
    // 2026-12-09 作業員D（CONDITION_KINDS_MORE の時だけ）: 数の無い「広め」「広いところ」＝広さの部品（norm なし＝検索の値は決めつけない・印と言葉だけ）。
    //   部屋の一部（キッチン・収納 等）の広さはお部屋の広さではない
    if (opts?.more && SIZE_WIDE_RE.test(c) && !PART_WIDE_RE.test(c) && !NOT_PARTICULAR_RE.test(c)) {
      parts.push({ item: "floor_area", strength: s?.strength ?? "first", text: c, why: s?.why ?? "広め（数なし・検索の値にしない）" });
      continue;
    }
    // 「寝るだけなので広さにこだわりなし」（実物 4af14d77）＝指定なし（読めない字ではない）。条件の部品は作らない
    if (!/^(?:特に(?:なし|無し|ない)|なし|無し|こだわらない)$/.test(c) && !/(?:広さ|間取り)?(?:に|は)?こだわり(?:は)?(?:なし|無し|ない|ません)|(?:広さ|間取り)(?:は)?(?:問わない|何でも|なんでも|どれでも)/.test(c)) unread.push(c);
    void lastPlanStrength;
  }
  return { parts, unread };
}

/** ②家賃（「6万円台前半」「6〜6.5万」「7万まで、最悪7.5万」） */
/**
 * 2026-12-03 作業員D（C の読み直しの道具で見つかった穴・dbe2cf9c「15〜17」・3623ee42「20~24」・dbe2cf9c「45以上 1LDK以上」）:
 *   フォームの家賃・初期費用・広さの欄は単位を書かない人がいる（欄の見出しが「◯万円〜◯万円」）。単位の無い数を、欄ごとの単位で読む。
 *   家賃・初期費用は 1〜2桁（〜99）なら万円、広さの欄の 2〜3桁＋「以上」（15〜200）は㎡。スイッチ CONDITION_TIERS_BARE_UNITS（既定 off）
 */
export function bareUnitsOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Record<string, string | undefined>, d: { kind: "off" }) => boolean }).__switchStagedOn;
  if (g) return g("CONDITION_TIERS_BARE_UNITS", env, { kind: "off" });
  return (env.CONDITION_TIERS_BARE_UNITS ?? "").trim().toLowerCase() === "on";
}
/** 単位の無い家賃・初期費用の数（「15〜17」「20~24」「8」）に万を付ける。万・円・4桁以上の数がある時は触らない */
export function withManUnit(t: string): string {
  if (/万|円|\d{4,}/.test(t)) return t;
  if (!/^[\s~〜～\-ー]*\d{1,2}(?:\.\d)?(?:\s*[〜~～\-]\s*\d{1,2}(?:\.\d)?)?\s*(?:以内|以下|まで|くらい|ぐらい|程度|前後)?$/.test(t.trim())) return t;
  return t.replace(/(\d{1,2}(?:\.\d)?)(?![\d.])/g, "$1万");
}

/**
 * お金の書き方をそろえる（CONDITION_TIERS_BARE_UNITS の時だけ・C の読み直し 12/03 夜の「埋まる→空」の実物）:
 *   「120,000円」の桁の「,」（節に切られて 120 と 000円 に割れていた）・「9マン」・「8万から11万」・「5万〜6.5位」（後ろの数に万が無い）
 */
export function normalizeMoneyText(t0: string): string {
  return nf(t0)
    .replace(/(\d),(?=\d{3}(?!\d))/g, "$1")
    .replace(/マン|まん(?=[^぀-ゟ]|$)/g, "万")
    .replace(/(\d(?:\.\d)?\s*万?\s*円?)\s*から\s*(?=\d)/g, "$1〜")
    // 前に万がある範囲の後ろの数（「5万〜6.5位」）にも万を付ける
    .replace(/(\d{1,2}(?:\.\d)?\s*万\s*円?\s*[〜~～\-]\s*)(\d{1,2}(?:\.\d)?)(?![\d.万円])/g, "$1$2万");
}

export function readRent(text: string, opts?: { bareUnits?: boolean }): { parts: CondPart[]; unread: string[] } {
  const parts: CondPart[] = [];
  const unread: string[] = [];
  let seen = 0;
  for (const c of clausesOf(opts?.bareUnits ? normalizeMoneyText(text) : text)) {
    const s = strengthOf(c);
    const t = opts?.bareUnits ? withManUnit(c.replace(/,/g, "")) : c.replace(/,/g, "");
    if (opts?.bareUnits) {
      // 「13万円〜◯万円」（上限が書いていない＝下限だけ）・「45000~50000」（円の幅）
      const lowOnly = t.match(/^(\d{1,2}(?:\.\d)?)\s*万\s*円?\s*[〜~～\-]\s*[◯〇○]+\s*万?/);
      const yenRange = t.match(/(\d{5,6})\s*円?\s*[〜~～\-]\s*(\d{5,6})/);
      if (lowOnly || yenRange) {
        const norm = lowOnly ? { yenMin: Math.round(Number(lowOnly[1]) * 10000) } : { yenMin: Number(yenRange![1]), yenMax: Number(yenRange![2]) };
        parts.push({ item: "rent", strength: s?.strength ?? (seen > 0 ? "second" : "first"), text: c, why: lowOnly ? "家賃の下限だけ（上限は書いていない）" : "円で書いた家賃の幅", norm: norm as CondPart["norm"] });
        seen++;
        continue;
      }
    }
    let yenMax: number | null = null, yenMin: number | null = null;
    // 「6万円台前半」と「60000円台前半」（実物 cr001）の両方
    const bandYen = t.match(/(\d)0000\s*円?台(前半|半ば|後半)?/);
    // 「6万前半」（台なし・作業員A の場面1）も同じ帯
    const band = t.match(/(\d{1,2}(?:\.\d)?)\s*万(?:円)?台(前半|半ば|後半)?/) ?? t.match(/(\d{1,2})\s*万(?:円)?(前半|半ば|後半)/) ?? bandYen;
    const range = t.match(/(\d{1,2}(?:\.\d)?)\s*万?\s*(?:円)?\s*[〜~～-]\s*(\d{1,2}(?:\.\d)?)\s*万/);
    const single = t.match(/(\d{1,2}(?:\.\d)?)\s*万(?:円)?/);
    const yen = t.match(/(\d{5,6})\s*円?/);
    if (band) {
      const base = Number(band[1]);
      yenMin = Math.round(base * 10000);
      yenMax = Math.round((base + (band[2] === "前半" ? 0.3 : band[2] === "半ば" ? 0.6 : 0.9)) * 10000);
    } else if (range) { yenMin = Math.round(Number(range[1]) * 10000); if (opts?.bareUnits && yenMin === 0) yenMin = null; yenMax = Math.round(Number(range[2]) * 10000); } // 「0〜9万」の 0 は下限なし（BARE_UNITS の時だけ）
    else if (single) yenMax = Math.round(Number(single[1]) * 10000);
    else if (yen) yenMax = Number(yen[1]);
    if (yenMax == null) { if (c.trim()) unread.push(c); continue; }
    const strength: Strength = s?.strength ?? (seen > 0 ? "second" : "first");
    parts.push({ item: "rent", strength, text: c, why: s?.why ?? (seen > 0 ? "2つ目の家賃（逆接の後）" : "書いてある家賃"), norm: { yenMax, ...(yenMin != null ? { yenMin } : {}) } });
    seen++;
  }
  return { parts, unread };
}

/** ⑤エリア（area-want の area_plan で基準の駅＋足す場所を作る。強さは「〜も・なども・や」の並び＝第一と同じ） */
/** ⑨ エリアの指定が無い言い方（竹内さんの決め 12/02 昼: 要確認＝聞き直す） */
export const AREA_NONE_RE = /^(?:指定なし|指定無し|特に(?:なし|無し|ない|指定なし)|なし|無し|どこでも|こだわらない|お任せ|おまかせ|未定)$|駅[チち]カ(?:なら|であれば|なら特に)?(?:どこでも|問わない|こだわらない)|(?:エリア|場所|地域)(?:は|に)?(?:問わない|こだわらない|どこでも)/;
/** ⑩ 「〜も検討可」（エリアの第二＝竹内さんの決め 12/02 昼） */
export const AREA_SECOND_RE = /(?:も|でも)?\s*検討(?:可|可能|でき|OK|ok)|(?:も|でも)\s*(?:可|OK|ok|大丈夫)(?:です)?$|尚(?:いい|良い)|なお(?:いい|良い)|優先(?:順位)?(?:は|が)?低い/;

/**
 * エリアの言い方が決めつけられない形（要確認の線・2026-12-02 夕 作業員D・C の束 cr024・cr028）:
 *   ・「〜路線」「〜沿線」で線の名前が読めない（「新加美〜難波路線」＝どの線か分からない）
 *   ・「区(地名…)」の括弧の中の駅が、その区に無い（「中央区(堀江、桜川、大国町)」の桜川・大国町は浪速区）＝区の中だけか地名で読むか
 */
export function areaAmbiguity(raw: string): { text: string; why: string } | null {
  const t = nf(raw);
  for (const c of clausesOf(t)) {
    if (/路線|沿線/.test(c) && !linesInText(c).length) return { text: c, why: `「${c}」はどの線か読めない＝要確認` };
  }
  for (const m of t.matchAll(/([^\s、,・()（）]{1,8}?[区市])\s*[（(]([^）)]+)[）)]/g)) {
    const outer = normWard(m[1]);
    if (!outer) continue;
    const off = m[2].split(/[、,・\s]+/).filter(Boolean).filter((w) => { const s = normStation(w); const wd = STATION_LINES.has(s) ? wardOfStation(s) : null; return wd && wd !== outer; });
    if (off.length) return { text: m[0], why: `${m[1]}の括弧の中の${off.join("・")}は別の区＝区の中だけか地名で読むか要確認` };
  }
  return null;
}

/**
 * 2026-12-04 作業員L 2代目（C の新しい34件・#1・#2・統括役の頼み）: エリアの例の並びと範囲の言い方を第一に（CONDITION_TIERS_AREA_EXAMPLES・既定 off）。
 *   ① 例を並べた「など」（「東成区付近(駅だと鶴橋、玉造、今里、布施など)」「西区(本町駅、阿波座駅、堺筋本町駅など)」）は「〜も」の第二ではなく第一の説明
 *     ・括弧の中の例の並びは第一の説明として読む（区の外の駅があっても要確認にしない）
 *   ② 「港区から車で30分ぐらいの距離ならどこでも」の「（なら）どこでも」は範囲を言い切っただけ＝第一（第二の足しにしない）
 *   ③ 線の区間「御堂筋 中津〜本町」を区間の駅に（D の読み合わせ 12/04: 本番 all の段の答えを変える＝このスイッチの中）
 *   画面からも読まれうる＝switch-stage を import せず __switchStagedOn の口（BARE_UNITS と同じ）
 */
export function areaExamplesFirstOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Record<string, string | undefined>, d: { kind: "off" }) => boolean }).__switchStagedOn;
  if (g) return g("CONDITION_TIERS_AREA_EXAMPLES", env, { kind: "off" });
  return (env.CONDITION_TIERS_AREA_EXAMPLES ?? "").trim().toLowerCase() === "on";
}
/** 強さを読む前に、例の並びの「など」と範囲の「（なら）どこでも」を外す（純関数・スイッチ on の時だけ呼ぶ） */
/** 括弧の中の並びが全部「〇〇駅」か（純関数・D の読み合わせ 12/04） */
export function bracketAllStations(text: string): boolean {
  const m = nf(text).match(/[（(]([^）)]+)[）)]/);
  if (!m) return false;
  const items = m[1].replace(/など$/, "").split(/[、,・\s]+/).map((x) => x.replace(/など$/, "")).filter(Boolean);
  return items.length > 0 && items.every((x) => /駅$/.test(x));
}
/**
 * 2026-12-04 作業員L 2代目（D の読み合わせ 12/04・統括役）: 間取りと㎡の読み（④ 頭に「〜」の間取り・⑤ 言い切った㎡の下限）CONDITION_TIERS_SIZE_PLAN（既定 off）。
 *   地域（CONDITION_TIERS_AREA_EXAMPLES）と分ける＝段を別に上げられる。画面からも読まれうる＝__switchStagedOn の口
 */
export function sizePlanOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Record<string, string | undefined>, d: { kind: "off" }) => boolean }).__switchStagedOn;
  if (g) return g("CONDITION_TIERS_SIZE_PLAN", env, { kind: "off" });
  return (env.CONDITION_TIERS_SIZE_PLAN ?? "").trim().toLowerCase() === "on";
}
export function areaClauseForStrength(c: string): string {
  return c.replace(/など(?!も)/g, "").replace(/(?:なら|であれば|だったら)?どこでも/g, "");
}
/**
 * 2026-12-04 作業員L 2代目（C の新しい34件・#3）: 線の区間「御堂筋 中津〜本町」「堺筋線 北浜〜日本橋」を区間の駅に広げる（拡張の resolution-core の沿線区間と同じ読み）。
 *   線の名前は「線」が無くても足して読む・両端の駅が同じ線にある時だけ（線の駅の並びで両端を含む）。読めなければ null（今まで通り）
 */
export function lineSectionStations(text: string): { line: string; stations: string[] } | null {
  const t = nf(text).trim();
  const m = t.match(/^(.+?)[\s　]*(?:の|で)?[\s　]*([^\s　〜~～、,]+?)駅?[\s　]*[〜~～\-ー]+[\s　]*([^\s　〜~～、,]+?)駅?(?:間|の間|まで)?$/);
  if (!m) return null;
  const word = m[1].replace(/[\s　]+$/, "");
  const hits = [...linesInText(word), ...(/線$/.test(word) ? [] : linesInText(`${word}線`))].flatMap((h) => h.lines);
  if (!hits.length) return null;
  const a = normStation(m[2]), b = normStation(m[3]);
  const d = transitData();
  for (const line of [...new Set(hits)]) {
    const st = d.lines[line] ?? [];
    const i = st.indexOf(a), j = st.indexOf(b);
    if (i >= 0 && j >= 0 && i !== j) return { line, stations: st.slice(Math.min(i, j), Math.max(i, j) + 1) };
  }
  return null;
}

/**
 * 2026-12-08 夕 作業員D（統括役・C の比べ 4d51caa5「本町・堺筋本町・四ツ橋（四ツ橋から徒歩5分も）」）: 言い方（周辺・徒歩N分 等）がある時、
 *   area.stations は言い方の駅だけになり、同じ欄に並べた駅（本町・堺筋本町）が検索から落ちていた（condition-tiers-sites が stations を拡張に渡す）。
 *   言い方の文を外した残りを区切り、駅そのものの区切りだけ（駅でない語・「以外」等は足さない）を stations に足す。既定 on（AREA_LISTED_WITH_PHRASES=off で戻す）
 */
/**
 * 2026-12-10 作業員L2（台帳 #1079・統括役の頼み・0a4086ed の地図の要確認の字）: エリアの列の「・」の並び（「中央区（本町通りまで）・西区の出来るだけ本町に近い方・城東区の本町に近い方・大阪梅田・…」）は
 *   括弧で切った後の残りが「・」で始まる1つの長い節になり、こだわりの地図・条件の段の字が「・西区の…・…」の切れ端になっていた（全407人のうち 9人の列が括弧の後や頭に「・」）。
 *   on の時だけ、読めない範囲（plan なし）の節の頭・尻の「・」を落とす（並びの「北区・福島区」は1つの節のまま＝全部を分けると 173人の段が変わり、地図の字は項目ごとに3つまでなので長い並びが落ちる）。既定 off（作りの状態・試験の後に段で上げる）
 */
export function areaDotTrimOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Record<string, string | undefined>, d: { kind: "off" }) => boolean }).__switchStagedOn;
  if (g) return g("CONDITION_TIERS_AREA_DOT_TRIM", env, { kind: "off" });
  return (env.CONDITION_TIERS_AREA_DOT_TRIM ?? "").trim().toLowerCase() === "on";
}
/** 節の頭・尻の「・」（括弧で切った残りの切れ端）を落とす（純関数・空になった節は捨てる） */
export function areaClausesDotTrim(clauses: ReadonlyArray<string>): string[] {
  return clauses.map((c) => c.replace(/^[・\s]+|[・\s]+$/g, "")).filter(Boolean);
}
export function areaListedWithPhrasesOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Record<string, string | undefined>, d: { kind: "all" }) => boolean }).__switchStagedOn;
  if (g) return g("AREA_LISTED_WITH_PHRASES", env, { kind: "all" });
  return (env.AREA_LISTED_WITH_PHRASES ?? "").trim().toLowerCase() !== "off";
}
/** 言い方の文を外した残りの、駅そのものの区切り（純関数） */
export function listedStationsBesidePhrases(raw: string, phrases: ReadonlyArray<AreaPhraseHit>): string[] {
  // 行き先の言い方（「梅田、新大阪まで車で10分」の梅田）は住む所でなく行き先＝その直前に区切りだけで並べた駅は足さない（監査 488ffa72）
  const DEST = "\u0001";
  const isDest = (h: AreaPhraseHit) => ["ride_minutes", "one_ride", "soft", "transfer1", "between"].includes(h.kind) || /まで|へ/.test(h.phrase);
  let rest = nf(raw);
  for (const h of phrases) rest = rest.split(nf(h.phrase)).join(isDest(h) ? `、${DEST}、` : "、");
  const pieces = rest.split(/[、,，・/／\s()（）]+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < pieces.length; i++) {
    if (pieces[i] === DEST || pieces[i + 1] === DEST) continue;
    const w = pieces[i].replace(/^(?:も|と|や|か|又は|または)+|(?:も|と|や|か|など|辺り|あたり)+$/g, "").replace(/駅$/, "").trim();
    if (!w) continue;
    const k = stationKeyOf(w);
    if (k && !out.includes(k)) out.push(k);
  }
  return out;
}

export function readArea(text: string, env?: Record<string, string | undefined>): { parts: CondPart[]; plan: AreaPlan | null; phrases: AreaPhraseHit[]; listed?: string[] } {
  const raw0 = nf(text).trim().replace(/[。．.！!]+$/, "");
  if (!raw0) return { parts: [], plan: null, phrases: [] };
  if (AREA_NONE_RE.test(raw0)) return { parts: [{ item: "area", strength: "unsure", text: raw0, why: "エリアの指定なし＝聞き直す（竹内さんの決め 12/02）" }], plan: null, phrases: [] };
  // 2026-12-12 作業員S2（竹内さんの答え 12/12「範囲が第一・沿線は第二」・AREA_RANGE_LINE_SECOND 既定 off・実物 79f97cea）:
  //   「御堂筋線梅田～大国町までの間 御堂筋線が繋がってれば他の駅でも」＝範囲の駅が第一・書き添えは第二（第二の駅は area-second-tier が沿線から作る）
  {
    const rls = rangeLineSecondOf(raw0, {}, env);
    if (rls) {
      const why = `${rls.rangePhrase}＝範囲の駅が第一（${rls.first.length}駅・竹内さんの答え 12/12「範囲が第一・沿線は第二」）`;
      return {
        parts: [{ item: "area", strength: "first", text: rls.rangePhrase, why }, { item: "area", strength: "second", text: rls.qualifier, why: `「${rls.qualifier}」＝沿線の他の駅は第二（竹内さんの答え 12/12）` }],
        plan: null,
        phrases: [{ kind: "line", phrase: rls.rangePhrase, base: [rls.first[0], rls.first[rls.first.length - 1]], stations: rls.first, wards: [], why }],
      };
    }
  }
  // ⑩ 「〜も検討可」の節は第二（エリアの段）。範囲（area_plan）は第一の節だけで作る
  const cls = clausesOf(raw0);
  const secondCls = cls.filter((c) => AREA_SECOND_RE.test(c));
  const raw = secondCls.length && secondCls.length < cls.length ? cls.filter((c) => !secondCls.includes(c)).join("、") : raw0;
  const plan = customerAreaPlan(raw, null, env);
  const parts: CondPart[] = [];
  if (raw !== raw0) for (const c of secondCls) parts.push({ item: "area", strength: "second", text: c, why: "「〜も検討可」＝エリアの第二（竹内さんの決め 12/02）" });
  // ⑥⑦ 自転車・車の範囲（区・駅の一覧）
  const phrases = readAreaPhrases(raw);
  // 2026-12-04 作業員L 2代目（#3・CONDITION_TIERS_AREA_EXAMPLES の時だけ＝地域の読み）: 線の区間（今の言い方の網に無い時だけ）
  const exFirst = areaExamplesFirstOn(env);
  if (!phrases.length && exFirst) { const sec = lineSectionStations(raw); if (sec) phrases.push({ kind: "line", phrase: raw, base: [sec.stations[0], sec.stations[sec.stations.length - 1]], stations: sec.stations, wards: [], why: `${sec.line.replace(/^大阪市高速軌道/, "")}の区間（${sec.stations[0]}〜${sec.stations[sec.stations.length - 1]}・${sec.stations.length}駅）` }); }
  for (const h of phrases) parts.push({ item: "area", strength: "first", text: h.phrase, why: h.why });
  if (plan) {
    for (const a of plan.anchors) parts.push({ item: "area", strength: "first", text: raw, why: `${a.station}に電車${plan.rule.minutes ?? "-"}分・乗り換え${plan.rule.maxTransfers}回まで`, norm: { minutes: plan.rule.minutes ?? undefined } });
    for (const w of plan.extra?.wards ?? []) parts.push({ item: "area", strength: "first", parallel: true, text: raw, why: `並び（〜も・なども・や）: ${w.replace(/^大阪市/, "")}` });
  } else {
    // 読めない言葉（どの線か分からない「新加美〜難波路線」・区の中に別の区の地名 等）がある時は要確認（推測で範囲を作らない）
    const unread = parseAreaWant(raw).unread;
    if (!phrases.length && unread.length) parts.push({ item: "area", strength: "unsure", text: unread.join("・"), why: `エリアに読めない言葉（${unread.join("・")}）＝要確認` });
    else { const amb = areaAmbiguity(raw); if (amb && !(exFirst && /括弧/.test(amb.why) && bracketAllStations(amb.text))) /* 括弧の中が全部「〇〇駅」の例の並び（C の #1）だけ第一の説明に・地名や駅と地名の混ざり（cr024・「西区(本町駅、堀江)」）は D の要確認のまま */ parts.push({ item: "area", strength: "unsure", text: areaDotTrimOn(env) ? (areaClausesDotTrim([amb.text])[0] ?? amb.text) : amb.text, why: amb.why }); }
    for (const c of areaDotTrimOn(env) ? areaClausesDotTrim(clausesOf(raw)) : clausesOf(raw)) {
      if (phrases.some((h) => c.includes(h.phrase) || h.phrase.includes(c))) continue;
      const s = strengthOf(exFirst ? areaClauseForStrength(c) : c);
      parts.push({ item: "area", strength: s?.strength ?? "first", text: c, why: s?.why ?? "書いてあるエリア" });
    }
  }
  const listed = !plan && phrases.length && areaListedWithPhrasesOn(env) ? listedStationsBesidePhrases(raw, phrases) : [];
  return { parts, plan, phrases, ...(listed.length ? { listed } : {}) };
}

/** ⑧その他（「風呂トイレ別・和室NG・2階以上」）: 階・設備・NG を節ごとに */
export function readOther(text: string): { parts: CondPart[]; unread: string[] } {
  const parts: CondPart[] = [];
  const unread: string[] = [];
  // 「風呂トイレ別で和室NG」（実物 cr001）の「〜別で」「〜NGで」も区切り。「二階以上」の漢数字も読む
  const kanji: Record<string, string> = { 一: "1", 二: "2", 三: "3", 四: "4", 五: "5" };
  for (const c of nf(text).replace(/(別|NG|不可|付き|あり)で/g, "$1、").split(/[、,，。\n・／/]|\s{1,}(?=\S{2,})/).map((x) => x.trim()).filter(Boolean)) {
    if (/^(?:特に(?:なし|無し|ない)|なし|無し)$/.test(c)) continue;
    const s = strengthOf(c);
    const fl = c.replace(/([一二三四五])(?=\s*階)/g, (k) => kanji[k] ?? k).match(/(\d{1,2})\s*階以上/);
    // 「3階以下」「最上階」「高層階」「低層階」（統括役の頼み・階の読み分け）
    const flMax = c.replace(/([一二三四五])(?=\s*階)/g, (k) => kanji[k] ?? k).match(/(\d{1,2})\s*階(?:以下|まで)/);
    if (flMax && !fl) { parts.push({ item: "floor_level", strength: s?.strength === "ng" ? "ng" : s?.strength ?? "first", text: c, why: s?.why ?? "階の上限", norm: { floorMax: Number(flMax[1]) } }); continue; }
    // 竹内さんの決め 12/02 午後（memory 33）: 「最上階」「高層階」はあれば良い（第一）＝優先して送るが他の階も送る（検索の階の下限にはしない）
    if (/最上階|高層階|上層階|低層階/.test(c)) { parts.push({ item: "floor_level", strength: s?.strength === "must" || s?.strength === "ng" ? s.strength : "first", text: c, why: s?.why && s.strength !== "first" ? s.why : "最上階・高層階はあれば良い＝優先して送り、他の階も送る（竹内さんの決め 12/02）" }); continue; }
    // 竹内さんの決め 12/02 午後: 「2階以上はエレベーター必須」＝2階以上の部屋はエレベーター付きだけ・1階はエレベーター無しでも可（階の下限にはしない）
    if (fl && /階以上\s*(?:は|なら|の場合)/.test(c)) {
      parts.push({ item: "floor_level", strength: "first", text: c, why: "「N階以上は〜」＝条件つき（階の下限にしない・1階も可）（竹内さんの決め 12/02）" });
      if (/エレベ|EV|ＥＶ/.test(c)) parts.push({ item: "equipment", strength: "must", text: c, why: `エレベーターは${fl[1]}階以上の部屋だけ必須・1階は無しでも可（竹内さんの決め 12/02）`, norm: { floorMin: Number(fl[1]) } });
      continue;
    }
    if (/階段(?:は)?(?:なし|無し|がない|が無い|NG)/.test(c)) { parts.push({ item: "floor_level", strength: "ng", text: c, why: "階段なし＝階段で上がる部屋は NG" }); continue; }
    if (fl) {
      parts.push({ item: "floor_level", strength: s?.strength === "unsure" ? "unsure" : (s?.strength === "second" ? "second" : s?.strength ?? "first"), text: c, why: s?.why ?? "階の下限", norm: { floorMin: Number(fl[1]) } });
      // 「2階以上でエレベーター付き」（実物 cr026）＝階の下限とエレベーターの両方
      if (/エレベ|EV|ＥＶ/.test(c)) parts.push({ item: "equipment", strength: s?.strength === "must" ? "must" : "first", text: c, why: "エレベーター付き（階の下限と両方の条件）" });
      continue;
    }
    // 竹内さんの決め 12/02 午後: 「1階NG」は「2階以上」と同じ扱い（2階以上で検索）
    if (/(?:^|[^\d])1\s*階/.test(c) && s?.strength === "ng") { parts.push({ item: "floor_level", strength: "first", text: c, why: "1階NG＝2階以上と同じ（2階以上で検索・竹内さんの決め 12/02）", norm: { floorMin: 2 } }); continue; }
    // 「西成区、玉出…治安面で避けたいエリアは除外」（実物 cr002・L2 のカルテの照らし 12/02 夜）: NG の場所はエリアの NG（設備にしない）
    if (s?.strength === "ng" && isPlaceClause(c)) { parts.push({ item: "area", strength: "ng", text: c, why: `避けたい場所＝エリアの NG（${s.why}）` }); continue; }
    parts.push({ item: "equipment", strength: s?.strength ?? "first", text: c, why: s?.why ?? "書いてある設備・こだわり" });
  }
  return { parts, unread };
}
/** 節が場所（区・駅・「エリア」「地域」）を指すか。NG の欄・避けたい言い方の場所をエリアの NG に回すのに使う */
export function isPlaceClause(c: string): boolean {
  if (/エリア|地域|地区|治安/.test(c)) return true;
  if (wardsInText(c).length) return true;
  // 駅名は2字以上の語だけ（1字の駅名が設備の語の中に当たるのを避ける）
  return stationsInText(c).some((h) => h.word.length >= 2);
}

function simplePart(item: CondItem, text: string | null | undefined, normOf?: (t: string) => CondPart["norm"] | null): CondPart[] {
  const t = nf(String(text ?? "")).trim();
  if (!t || /^(?:特に(?:なし|無し|ない)|なし|無し|こだわらない|指定なし)$/.test(t)) return [];
  const s = strengthOf(t);
  const norm = normOf?.(t) ?? undefined;
  return [{ item, strength: s?.strength ?? "first", text: t, why: s?.why ?? "書いてある", ...(norm ? { norm } : {}) }];
}

/**
 * 2026-12-27 統括役（竹内さん 12/27 0時台「第二希望がない人は第二希望があると誤解させないようにする」・KB 8438b72d／577c3f0e／493462d9）:
 *   第二希望はお客様が自分で言った人だけ（SECOND_PREF_CUSTOMER_ONLY・既定 off）。on の時:
 *   ① 推測の第二を作らない（家賃を1つだけ書いた人の第一＋1万・駐車場代込みの人の+1万＝f2d33e23 の②）。2つの額（理想と上限）はお客様の言葉なので残す
 *   ② お客様が「第N希望」と書いた欄は、第一の読みに第二の字を混ぜない（second-pref-read）。第二はお客様が書いた第二希望の部品（explicit）・第三は要確認
 *   ③ 段に印 second_rule（保存した段の古い作り方と分ける）・「第二希望は特にない」は second_none
 *   画面からも読まれうる＝__switchStagedOn の口（rentSecondTierOn と同じ）
 */
export function secondPrefCustomerOnlyOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Record<string, string | undefined>, d: { kind: "off" }) => boolean }).__switchStagedOn;
  if (g) return g("SECOND_PREF_CUSTOMER_ONLY", env, { kind: "off" });
  return (env.SECOND_PREF_CUSTOMER_ONLY ?? "").trim().toLowerCase() === "on";
}
/** お客様が「第N希望」と書いた欄を、第一の字と第二・第三の字に分ける（off・言葉なしは元の字のまま第一） */
export function splitRankedText(text: string | null | undefined, on: boolean): { first: string; second: string | null; third: string | null; none: boolean } {
  const src = String(text ?? "");
  if (!on || !src) return { first: src, second: null, third: null, none: false };
  const r = readRankLabels(src);
  if (!r) return { first: src, second: null, third: null, none: false };
  const t = rankTextsOf(r);
  return { first: [r.rest, t.first].filter((x) => x && x.trim()).join(" ").trim(), second: t.second, third: t.third, none: r.secondNone };
}
/** 第二の字の読み（どの読み手でも）を「お客様が書いた第二希望」の部品に直す（NG・要確認はそのまま） */
function asExplicitSecond(r: { parts: CondPart[]; unread?: string[] }, label: string, strength: "second" | "third" = "second"): { parts: CondPart[]; unread: string[] } {
  return { parts: r.parts.map((p) => (p.strength === "ng" || p.strength === "unsure" ? p : { ...p, strength: strength as Strength, explicit: true, why: `お客様が「${label}」と書いた（${p.why}）` })), unread: r.unread ?? [] };
}
/** 第三希望の字が読めない時の要確認の部品（2026-12-28 #2024 ③ の前は第三希望は全部これ＝要確認。今は読めない時だけ・推測で第二に混ぜない） */
const thirdPart = (item: CondItem, text: string): CondPart => ({ item, strength: "unsure", text: `第三希望 ${text}`, why: "第三希望の字が読めない（要確認で聞き直す・推測で第二に混ぜない）" });
/** お客様が「第二希望」と書いた字を、その項目の読み手で読む（項目が分からない時は字の形で分ける・どれにも当たらなければ何も返さない） */
export function explicitSecondParts(text: string, item: CondItem | null, o: { bare: boolean; sizePlan: boolean; more: boolean }): CondPart[] {
  return explicitRankParts(text, item, o, 2);
}
/** 2026-12-28 #2024 ③: お客様が「第三希望」と書いた字を、第二希望と同じ読み手で読む（部品の強さは third＝段3・第二の段には混ざらない） */
export function explicitThirdParts(text: string, item: CondItem | null, o: { bare: boolean; sizePlan: boolean; more: boolean }): CondPart[] {
  return explicitRankParts(text, item, o, 3);
}
function explicitRankParts(text: string, item: CondItem | null, o: { bare: boolean; sizePlan: boolean; more: boolean }, rank: 2 | 3): CondPart[] {
  const items: CondItem[] = item ? [item] : (rankItemsOf(text) as CondItem[]);
  const out: CondPart[] = [];
  const label = rank === 3 ? "第三希望" : "第二希望";
  const strength: "second" | "third" = rank === 3 ? "third" : "second";
  for (const it of [...new Set(items)]) {
    if (it === "floor_plan" || it === "floor_area") out.push(...asExplicitSecond(readFloorPlan(text, { bareUnits: o.bare, sizePlan: o.sizePlan, more: o.more }), label, strength).parts.filter((p) => (it === "floor_plan" ? true : p.item === "floor_area")));
    else if (it === "rent") out.push(...asExplicitSecond(readRent(text, { bareUnits: o.bare }), label, strength).parts);
    else if (it === "area") out.push({ item: "area", strength, explicit: true, text, why: `お客様が「${label}」と書いたエリア` });
    else if (it === "building_age") out.push(...asExplicitSecond({ parts: simplePart("building_age", text, (t) => buildingAgeNormOf(t, o.bare, o.more)) }, label, strength).parts);
    else if (it === "walk") out.push(...asExplicitSecond({ parts: simplePart("walk", text, (t) => walkNormOf(t, o.bare, o.more)) }, label, strength).parts);
    else out.push({ item: it, strength, explicit: true, text, why: `お客様が「${label}」と書いた` });
  }
  const seen = new Set<string>();
  return out.filter((p) => { const k = `${p.item}|${p.strength}|${p.text}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

export type TierInput = {
  /** ヒアリングのフォームの答え（analyzeSumoraForm().values） */
  form?: Record<string, string> | null;
  /** property_customers の列（form が無い時） */
  columns?: { desired_area?: string | null; floor_plan?: string | null; rent_max?: number | null; rent_min?: number | null; building_age?: number | null; walk_minutes?: number | null; initial_cost_limit?: number | null; move_in_time?: string | null; preferences?: string | null; ng_points?: string | null; floor_area_min?: number | null } | null;
  env?: Record<string, string | undefined>;
  /** お客様の最近の発言（フォームでない文）。はっきりした通勤の言い方（〇〇まで電車でN分・1本・自転車・車・N駅以内）だけをエリアに足す */
  texts?: ReadonlyArray<string> | null;
  /** お客様が送った物件の画像の書き起こし（"[画像] 【物件の資料】…"・申込の間の物は呼ぶ側で外す） */
  imageTexts?: ReadonlyArray<string> | null;
};
/** 発言の文から足してよい言い方（周辺・線沿い・地名は会話の別の話題を拾いやすいので入れない） */
export const TEXT_PHRASE_KINDS: ReadonlySet<AreaPhraseHit["kind"]> = new Set(["ride_minutes", "one_ride", "bike", "car", "stops", "transfer1", "between", "loop", "soft"]);
/** ⑧その他から足すエリアの言い方（フォームの中なので周辺・区の周辺・線沿いも足す。地名だけ〈ミナミ〉は足さない） */
export const OTHER_AREA_KINDS: ReadonlySet<AreaPhraseHit["kind"]> = new Set(["ride_minutes", "one_ride", "bike", "car", "stops", "near", "ward_near", "line", "transfer1", "between", "loop", "soft"]);

/** お客様の答えから段を作る */
export function buildConditionTiers(input: TierInput): ConditionTiers | null {
  // 2026-12-27 統括役（SECOND_PREF_CUSTOMER_ONLY・既定 off・KB 8438b72d）: お客様が「第一希望 A 第二希望 B」「1DKが第1希望…1Kが第2希望」と書いた欄は、
  //   第一の読みに第二の字を混ぜない（第二はお客様が書いた第二希望の部品・第三は要確認）。off は今まで通り（1字も変えない）
  const so = secondPrefCustomerOnlyOn(input.env ?? (typeof process !== "undefined" ? process.env : {}));
  const ranked: Array<{ key: string; second: string | null; third: string | null; firstEmpty: boolean }> = [];
  let secondNone = false;
  const firstOnly = <T extends Record<string, unknown>>(o: T | null, keys: ReadonlyArray<string>): T | null => {
    if (!o || !so) return o;
    let out: T | null = null;
    for (const k of keys) {
      const v = o[k];
      if (typeof v !== "string" || !v) continue;
      const sp = splitRankedText(v, true);
      if (!sp.second && !sp.third && !sp.none) continue;
      out = out ?? { ...o };
      (out as Record<string, unknown>)[k] = sp.first;
      ranked.push({ key: k, second: sp.second, third: sp.third, firstEmpty: !sp.first });
      if (sp.none) secondNone = true;
    }
    return out ?? o;
  };
  const f0 = input.form && Object.keys(input.form).length ? input.form : null;
  const f = firstOnly(f0, f0 ? Object.keys(f0) : []);
  const c = f ? (input.columns ?? null) : firstOnly(input.columns ?? null, ["desired_area", "floor_plan", "preferences", "other_requests"]);
  if (!f && !c) return null;
  const parts: CondPart[] = [];
  const unread: string[] = [];
  let areaRaw = "";
  let plan: AreaPlan | null = null;
  let phrases: AreaPhraseHit[] = [];
  let listed: string[] = [];
  const take = (r: { parts: CondPart[]; unread?: string[] }) => { parts.push(...r.parts); unread.push(...(r.unread ?? [])); };
  if (f) {
    const bare = bareUnitsOn(input.env ?? (typeof process !== "undefined" ? process.env : {}));
    if (f.floor_plan) take(readFloorPlan(f.floor_plan, { bareUnits: bare, sizePlan: sizePlanOn(input.env ?? (typeof process !== "undefined" ? process.env : {})), more: kindsMoreOn(input.env ?? (typeof process !== "undefined" ? process.env : {})) }));
    if (f.rent) take(readRent(f.rent, { bareUnits: bare }));
    // 家賃の欄が空（実物 ch010）＝要確認（聞き直す・推測で埋めない）。列に家賃があればそれを使う
    else if (!input.columns?.rent_max) parts.push({ item: "rent", strength: "unsure", text: "（家賃の記入なし）", why: "家賃の記入なし＝要確認" });
    if (f.area) { areaRaw = f.area; const a = readArea(f.area, input.env); plan = a.plan; phrases = a.phrases; listed = a.listed ?? []; parts.push(...a.parts); }
    if (f.other) take(readOther(f.other));
    // 単位の無い築年数「0〜35」「〜10」・徒歩「15」「15以内」（C の読み直し 12/03 夜の実物・CONDITION_TIERS_BARE_UNITS）＝欄の単位（年・分）。幅は上の数
    const more = kindsMoreOn(input.env ?? (typeof process !== "undefined" ? process.env : {}));
    parts.push(...simplePart("building_age", f.building_age, (t) => buildingAgeNormOf(t, bare, more)));
    parts.push(...simplePart("walk", f.walk, (t) => walkNormOf(t, bare, more)));
    parts.push(...simplePart("initial_cost", f.initial_cost, (t) => {
      // 「10〜20」「20~24」（単位なし・実物 dbe2cf9c・3623ee42）＝万円の幅（CONDITION_TIERS_BARE_UNITS）
      if (bare) { const w = withManUnit(normalizeMoneyText(t).replace(/,/g, "")).match(/(\d{1,2}(?:\.\d)?)万\s*[〜~～\-]\s*(\d{1,2}(?:\.\d)?)万/); if (w) return { yenMin: Math.round(Number(w[1]) * 10000), yenMax: Math.round(Number(w[2]) * 10000) }; }
      const u = bare ? withManUnit(normalizeMoneyText(t).replace(/,/g, "")) : t.replace(/,/g, ""); const m = u.match(/(\d{1,3}(?:\.\d)?)\s*万/); if (m) return { yenMax: Math.round(Number(m[1]) * 10000) }; const y = u.match(/(\d{5,7})\s*円?/); return y ? { yenMax: Number(y[1]) } : null; }));
    parts.push(...simplePart("move_in", f.move_in).map((p) => (p.strength === "unsure" && /早め|早く|早期|すぐ|なるべく早/.test(p.text) ? { ...p, strength: "first" as Strength, why: "未定でも早めの希望＝第一" } : p)));
  } else if (c) {
    if (c.floor_plan) take(readFloorPlan(c.floor_plan, { sizePlan: sizePlanOn(input.env ?? (typeof process !== "undefined" ? process.env : {})), more: kindsMoreOn(input.env ?? (typeof process !== "undefined" ? process.env : {})) }));
    if (c.rent_max) parts.push({ item: "rent", strength: "first", text: `${c.rent_max}円`, why: "登録の家賃の上限", norm: { yenMax: c.rent_max, ...(c.rent_min ? { yenMin: c.rent_min } : {}) } });
    if (c.desired_area) { areaRaw = c.desired_area; const a = readArea(c.desired_area, input.env); plan = a.plan; phrases = a.phrases; listed = a.listed ?? []; parts.push(...a.parts); }
    if (c.preferences) take(readOther(c.preferences));
    if (c.ng_points) for (const p of readOther(c.ng_points).parts) {
      // NG の欄の場所（「西成区」「玉出」）はエリアの NG（実物 cr002）
      const item = p.item === "equipment" && isPlaceClause(p.text) ? "area" : p.item;
      parts.push({ ...p, item, strength: p.strength === "first" ? "ng" : p.strength, why: p.strength === "first" ? (item === "area" ? "NG の欄の場所＝エリアの NG" : "NG の欄") : p.why });
    }
    if (c.building_age) parts.push({ item: "building_age", strength: "first", text: `築${c.building_age}年`, why: "登録の築年数", norm: { years: c.building_age } });
    if (c.walk_minutes) parts.push({ item: "walk", strength: "first", text: `徒歩${c.walk_minutes}分`, why: "登録の徒歩分", norm: { minutes: c.walk_minutes } });
    if (c.initial_cost_limit) parts.push({ item: "initial_cost", strength: "first", text: `${c.initial_cost_limit}円`, why: "登録の初期費用", norm: { yenMax: c.initial_cost_limit } });
    if (c.move_in_time) parts.push(...simplePart("move_in", c.move_in_time).map((p) => (p.strength === "unsure" && /早め|早く|早期|すぐ|なるべく早/.test(p.text) ? { ...p, strength: "first" as Strength, why: "未定でも早めの希望＝第一" } : p)));
    if (c.floor_area_min && !parts.some((p) => p.item === "floor_area")) parts.push({ item: "floor_area", strength: "first", text: `${c.floor_area_min}㎡`, why: "登録の広さ", norm: { sqm: c.floor_area_min } });
  }
  // 2026-12-27 統括役（SECOND_PREF_CUSTOMER_ONLY）: お客様が書いた第二希望の字を、同じ欄の読み手で読んで第二の部品に（第三は要確認）。
  //   後の発言（フォームでない文）の「1DKが第1希望…1Kが第2希望」も同じ（第一の字は使わない＝第一はフォーム・列のまま）
  if (so) {
    const env0 = input.env ?? (typeof process !== "undefined" ? process.env : {});
    const KEY_ITEM: Record<string, CondItem | null> = { floor_plan: "floor_plan", rent: "rent", area: "area", desired_area: "area", building_age: "building_age", walk: "walk", initial_cost: "initial_cost", move_in: "move_in", other: null, preferences: null, other_requests: null };
    const secondOf = (text: string, item: CondItem | null) => explicitSecondParts(text, item, { bare: bareUnitsOn(env0), sizePlan: sizePlanOn(env0), more: kindsMoreOn(env0) });
    // 2026-12-28 作業員W1（#2024 ③・竹内さん 12/28 14時台「第三希望の行も作る」KB b85c5702）: お客様が書いた「第三希望」は第二と同じ読み手で読んで段3の部品（third）に。
    //   読めない字だけ今まで通り要確認（thirdPart・推測で第二に混ぜない・第一の値で埋めない）
    const thirdOf = (text: string, item: CondItem | null): CondPart[] => {
      const ps = explicitThirdParts(text, item, { bare: bareUnitsOn(env0), sizePlan: sizePlanOn(env0), more: kindsMoreOn(env0) });
      return ps.some((p) => p.strength === "third") ? ps : [...ps, thirdPart(item ?? ((rankItemsOf(text)[0] as CondItem | undefined) ?? "area"), text)];
    };
    for (const r of ranked) {
      if (r.second) parts.push(...secondOf(r.second, KEY_ITEM[r.key] ?? null));
      if (r.third) parts.push(...thirdOf(r.third, KEY_ITEM[r.key] ?? null));
      if (r.firstEmpty && r.second) parts.push({ item: KEY_ITEM[r.key] ?? "area", strength: "unsure", text: `第二希望 ${r.second}`, why: "第二希望だけ書いて第一希望が無い＝要確認（第二を第一にしない）" });
    }
    for (const tx of input.texts ?? []) {
      const rr = readRankLabels(tx);
      if (!rr) continue;
      if (rr.secondNone) secondNone = true;
      for (const sg of rr.segs) {
        if (sg.rank === 2) parts.push(...secondOf(sg.text, null));
        else if (sg.rank === 3) parts.push(...thirdOf(sg.text, null));
      }
    }
  }
  // ⑧その他ご要望の中のエリアの言い方（「子供の保育園が、寺田町辺りなので、自転車送迎可能な範囲希望です。」・実物 cr032）も⑤と和集合
  //   拾うのはエリアの言い方の形（周辺・自転車・車・1本・N駅以内・電車でN分・区の周辺・線沿い）だけ。設備・階の文は readOther のまま
  if (f?.other) for (const h of readAreaPhrases(f.other)) {
    if (!OTHER_AREA_KINDS.has(h.kind) || phrases.some((x) => x.phrase === h.phrase)) continue;
    phrases.push(h);
    parts.push({ item: "area", strength: "first", parallel: true, text: h.phrase, why: `${h.why}（⑧その他ご要望から・⑤と和集合）` });
    if (!areaRaw) areaRaw = h.phrase;
  }
  // フォームでない発言のはっきりした通勤の言い方（「七道駅まで電車で15分程度で行ける範囲」）もエリアに
  for (const tx of input.texts ?? []) for (const h of readAreaPhrases(tx)) {
    if (!TEXT_PHRASE_KINDS.has(h.kind) || phrases.some((x) => x.phrase === h.phrase)) continue;
    phrases.push(h);
    parts.push({ item: "area", strength: "first", text: h.phrase, why: `${h.why}（お客様の発言から）` });
    if (!areaRaw) areaRaw = h.phrase;
  }
  // ⑩ フォームでない発言の「大阪市内・京都市内も検討可能ですが、希望としては阪急京都線沿線で」（実物 cr037）＝検討可の節はエリアの第二
  for (const tx of input.texts ?? []) for (const cl of clausesOf(tx)) {
    if (!AREA_SECOND_RE.test(cl) || !(/市内|[区市町]|線|駅|エリア|沿線|周辺/.test(cl) || stationsInText(cl).length > 0)) continue;
    if (parts.some((p) => p.item === "area" && p.strength === "second" && p.text === cl)) continue;
    parts.push({ item: "area", strength: "second", text: cl, why: "「〜も検討可」＝エリアの第二（竹内さんの決め 12/02・お客様の発言から）" });
  }
  // ⑪ 「古すぎなければ」「築浅でなくても」＝築は問わない（数を持たない）・古い物件はリノベ済みを優先（並べ方の印）
  const allText = [...Object.values(f ?? {}), c?.preferences ?? "", c?.ng_points ?? "", c?.move_in_time ?? ""].join("\n");
  const renovatedFirst = OLD_OK_RE.test(allText);
  if (renovatedFirst) {
    for (let i = parts.length - 1; i >= 0; i--) if (parts[i].item === "building_age" && OLD_OK_RE.test(parts[i].text)) parts.splice(i, 1);
    parts.push({ item: "building_age", strength: "first", text: (allText.match(OLD_OK_RE) ?? [""])[0], why: "古すぎなければ＝築は問わない・古い物件はリノベ済みを優先（竹内さんの決め 12/02）" });
  }
  // ⑫ 「それ以外でも〜も探して」「どれか1つ条件を変えた物件も」＝第二希望として別に探す
  const relax: Array<{ text: string; why: string }> = [];
  for (const m of allText.matchAll(RELAX_RE)) relax.push({ text: m[0], why: "第二希望として別に探す（竹内さんの決め 12/02）" });
  // 広げて検索が吸収する項目の第二は第一に寄せる（段に分けない）
  for (const p of parts) if (p.strength === "second" && WIDE_ABSORBS.has(p.item) && !p.explicit) { p.strength = "first"; p.why = `${p.why}${WIDE_ABSORB_NOTE}`; }
  const tiers = tiersOf(parts, relax.length > 0, { sizePlan: sizePlanOn(input.env ?? (typeof process !== "undefined" ? process.env : {})), rentSecond: rentSecondTierOn(input.env ?? (typeof process !== "undefined" ? process.env : {})), customerOnly: so });
  const reference = referencesFromImageTexts(input.imageTexts ?? [], tiers);
  for (const r of reference) for (const c of r.conflicts) parts.push({ item: c.startsWith("間取り") ? "floor_plan" : "rent", strength: "unsure", text: c, why: "気に入った物件の画像と希望が食い違う＝要確認（竹内さんの決め 12/02・第一は書き換えない）" });
  return {
    v: 1, parts, tiers,
    area: areaRaw ? { raw: areaRaw, plan, phrases, stations: [...new Set([...(plan?.stations ?? []).map((x) => x.station), ...phrases.flatMap((h) => h.stations), ...listed])], wards: [...new Set([...(plan?.extra?.wards ?? []), ...phrases.flatMap((h) => h.wards)])] } : null,
    renovated_first: renovatedFirst,
    relax,
    reference,
    retry: { minResults: RETRY_MIN_RESULTS },
    unsure: parts.filter((p) => p.strength === "unsure"),
    unread, source: f ? "form" : "columns",
    ...(so ? { second_rule: "customer_only" as const } : {}),
    ...(so && secondNone && !parts.some((p) => p.explicit && p.strength === "second") ? { second_none: true as const } : {}),
  };
}

/** 段を作る: 第一の段＝第一・必須／第二の段＝第二がある項目だけ替える */
/**
 * 2026-12-08 夜 作業員D（竹内さんの決め 12/08 20時・RENT_SECOND_TIER 既定 off）: 第二希望の家賃。
 *   ① 家賃を2つの額で書いた人（「5.6万程希望(8万程も検討可)」「家賃10万くらい（管理費込みで12万上限）」・実物5人）: 第一＝小さい方（理想の額）・第二＝大きい方（上限の額）
 *   ② 家賃を1つだけ書いた人: 第二＝第一＋1万（スタッフが件数の少ない時に上げた額で一番多い形 3/4・10万超も +1万）
 *   家賃が必須（must）の人は第二を作らない・第一も下げない。画面からも読まれうる＝__switchStagedOn の口（sizePlanOn と同じ）
 */
export const RENT_SECOND_STEP_YEN = 10_000;
export const RENT_SECOND_MAX_FIRST_YEN = 300_000;
/** 駐車場代込みの額（「駐車場代込で10万」「駐車場込み」「駐車場代含め」） */
export const RENT_WITH_PARKING_RE = /駐車場(?:代|料金|料)?(?:も)?(?:込|含)/;
export function rentSecondTierOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Record<string, string | undefined>, d: { kind: "off" }) => boolean }).__switchStagedOn;
  if (g) return g("RENT_SECOND_TIER", env, { kind: "off" });
  return (env.RENT_SECOND_TIER ?? "").trim().toLowerCase() === "on";
}
/** 第一・第二の家賃（純関数）。作らない時は null */
export function rentTiersOf(parts: ReadonlyArray<CondPart>): { first: number; second: number; two: boolean } | null {
  const rent = parts.filter((p) => p.item === "rent");
  if (rent.some((p) => p.strength === "must")) return null;
  const vals = [...new Set(rent.filter((p) => p.strength === "first" && p.norm?.yenMax != null && p.norm.yenMax > 0).map((p) => p.norm!.yenMax!))].sort((a, b) => a - b);
  if (!vals.length) return null;
  // 2026-12-08 夜 統括役の決め（全件監査の変な値5人・1200000円 等の0の打ち間違いに見える額）: 額が30万を超える時は第二を作らない（変な額を広げない・第一は今まで通り）。
  //   2つの額の人も、どちらかが30万を超える時は第一を下げない（「8万 / 80万」の様な打ち間違いで第一を動かさない）
  if (vals[vals.length - 1] > RENT_SECOND_MAX_FIRST_YEN) return null;
  // 2026-12-09 0時すぎ 竹内さん「12のまま」（統括役経由・実物 c2c15bbe「12万まで / 駐車場代込で10万円くらいであるととても良いです」）:
  //   安い方の額が駐車場代込みの額の時は、家賃だけの理想の額ではないので第一を下げない。第二は決めの無い所＝1つだけの人と同じ形（第一＋1万）
  if (vals.length >= 2) {
    const cheap = rent.filter((p) => p.strength === "first" && p.norm?.yenMax === vals[0]);
    if (cheap.some((p) => RENT_WITH_PARKING_RE.test(String(p.text ?? "")))) { const top = vals[vals.length - 1]; return { first: top, second: top + RENT_SECOND_STEP_YEN, two: false }; }
  }
  if (vals.length >= 2) return { first: vals[0], second: vals[vals.length - 1], two: true };
  return { first: vals[0], second: vals[0] + RENT_SECOND_STEP_YEN, two: false };
}
export function tiersOf(parts: ReadonlyArray<CondPart>, relax = false, opts?: { sizePlan?: boolean; rentSecond?: boolean; customerOnly?: boolean }): ConditionTier[] {
  const pick = (item: CondItem, strengths: Strength[]) => parts.filter((p) => p.item === item && strengths.includes(p.strength));
  const plansOf = (ps: CondPart[]) => [...new Set(ps.flatMap((p) => p.norm?.plans ?? []))];
  const joOf = (ps: CondPart[]) => { const v = ps.map((p) => p.norm?.jo).filter((x): x is number => x != null); return v.length ? Math.min(...v) : null; };
  const sqmOf = (ps: CondPart[]) => { const v = ps.map((p) => p.norm?.sqm).filter((x): x is number => x != null); return v.length ? Math.min(...v) : null; };
  const rentOf = (ps: CondPart[]) => { const v = ps.map((p) => p.norm?.yenMax).filter((x): x is number => x != null); return v.length ? Math.max(...v) : null; };
  const firstPlans = plansOf(pick("floor_plan", ["first", "must"]));
  const rentTiers = opts?.rentSecond ? rentTiersOf(parts) : null;
  // RENT_SECOND_TIER: 2つの額を書いた人だけ第一を理想の額（小さい方）に。それ以外の第一は今まで通り
  const firstRent = rentTiers?.two ? rentTiers.first : rentOf(pick("rent", ["first", "must"]));
  // 第一の段の広さ: 間取りと同じ節で言った帖（「1K5帖」）と、間取りの無い節の「あれば」の広さは別。
  //   「8畳あれば助かる」（あれば良い）は段の下限にしない＝第一の段の広さは必須の物だけ
  const mustJo = joOf(pick("floor_area", ["must"]));
  // 2026-12-04 作業員L 2代目（C の新しい34件・#5・CONDITION_TIERS_SIZE_PLAN の時だけ）: 広さの欄に㎡だけを言い切った物（「35平米以上」「40平米」）も下限に。
  //   「あれば・できれば・理想・希望」等の柔らかい言葉がある節（FIRST の強さの言葉）と帖（「8畳あれば」）は今まで通り段の下限にしない
  //   幅の「40〜60平米」は下の数（holdout ch016・部品の sqm は後ろの 60 を持つ＝そのまま下限にすると 40〜59㎡ を外す）
  //   間取りと同じ節の㎡（「2LDKまたは50m2以上の1LDK」の 50㎡）はその間取りの添え書き＝下限にしない（D の読み合わせ 12/04・50㎡ が 2LDK にも掛かるのを防ぐ）
  const plainSqmParts = opts?.sizePlan ? pick("floor_area", ["first"]).filter((p) => p.norm?.sqm != null && !STRENGTH_WORDS.some((w) => w.strength === "first" && w.re.test(p.text)) && !/[1-5]\s*(?:S?LDK|DK|K|R)(?![a-z])/i.test(nf(p.text))) : [];
  const plainSqm = sqmOf(plainSqmParts.map((p) => { const r = nf(p.text).match(/(\d{2,3}(?:\.\d)?)\s*(?:㎡|平米|m2|m²)?\s*[〜~～\-]\s*\d{2,3}(?:\.\d)?\s*(?:㎡|平米|m2|m²)/i); return r ? { ...p, norm: { ...p.norm, sqm: Number(r[1]) } } : p; }));
  const mustSqm = sqmOf(pick("floor_area", ["must"])) ?? plainSqm;
  const t1: ConditionTier = {
    rank: 1, floor_plans: firstPlans, room_jo_min: mustJo, floor_area_min: mustSqm ?? (mustJo != null ? joToFloorAreaMin(mustJo) : null), rent_max: firstRent, changed: [],
    line: "",
  };
  t1.line = tierLine(t1);
  const tiers: ConditionTier[] = [t1];
  // 広げて検索が足す間取り（1LDK 第一・1DK 第二）は段に分けない
  const wideAdds = wideAddedPlans(firstPlans);
  // 2026-12-27 統括役（SECOND_PREF_CUSTOMER_ONLY）: お客様が「第二希望」と書いた間取りは、広げて検索が足す間取り（1LDK→1DK）でも第二に（お客様の言葉）
  const explicitPlans = new Set(plansOf(parts.filter((p) => p.item === "floor_plan" && p.strength === "second" && p.explicit)));
  const secPlans = plansOf(pick("floor_plan", ["second"])).filter((x) => (explicitPlans.has(x) || !wideAdds.includes(x)) && !firstPlans.includes(x));
  const secPlanParts = pick("floor_plan", ["second"]);
  // 第二の間取りと同じ節の帖（「1k5など」の 5）は、その間取りの広さの下限
  const secJo = joOf(parts.filter((p) => p.item === "floor_area" && p.strength === "second" && secPlanParts.some((sp) => sp.text === p.text)));
  // 広さだけの第二（「狭くても20㎡なら」）も段にする（広げて検索は広さの下限を変えない）
  const secAreaOnly = secPlans.length ? null : (() => { const ps = parts.filter((p) => p.item === "floor_area" && p.strength === "second" && (p.norm?.jo != null || p.norm?.sqm != null)); /* 2026-12-09 作業員D: 数の無い広さ（広め）は段にしない */ return ps.length ? { jo: joOf(ps), sqm: sqmOf(ps) } : null; })();
  // ⑩ エリアの「〜も検討可」は第二（エリアの段）
  const secArea = pick("area", ["second"]).map((p) => p.text);
  // 2026-12-27 統括役（SECOND_PREF_CUSTOMER_ONLY・KB 8438b72d）: 推測の第二（家賃を1つだけ書いた人の第一＋1万・駐車場代込みの人の+1万）は作らない。
  //   残すのは 2つの額（理想と上限＝お客様の言葉）と、お客様が「第二希望」と書いた額だけ
  const secRentRead = rentTiers && firstRent != null && rentTiers.second > firstRent && (!opts?.customerOnly || rentTiers.two) ? rentTiers.second : null;
  const exRent = opts?.customerOnly ? rentOf(parts.filter((p) => p.item === "rent" && p.strength === "second" && p.explicit)) : null;
  const secRent = exRent != null && exRent !== firstRent ? exRent : secRentRead;
  const said = opts?.customerOnly ? [...new Map(parts.filter((p) => p.explicit && p.strength === "second").map((p) => [`${p.item}|${p.text}`, { item: p.item, text: p.text }] as const)).values()] : [];
  if (secPlans.length || secAreaOnly || secArea.length || relax || secRent != null || said.length) {
    const changed: CondItem[] = [];
    const t2: ConditionTier = { ...t1, rank: 2, changed, line: "" };
    if (secPlans.length) {
      t2.floor_plans = secPlans; changed.push("floor_plan");
      if (secJo != null) { t2.room_jo_min = secJo; t2.floor_area_min = joToFloorAreaMin(secJo); changed.push("floor_area"); }
    }
    if (secArea.length) { t2.area_add = secArea; changed.push("area"); }
    if (relax) t2.relax = true;
    if (secRent != null) { t2.rent_max = secRent; changed.push("rent"); }
    if (opts?.customerOnly) t2.origin = "customer";
    if (said.length) t2.said = said;
    if (secAreaOnly) { t2.room_jo_min = secAreaOnly.jo; t2.floor_area_min = secAreaOnly.sqm ?? (secAreaOnly.jo != null ? joToFloorAreaMin(secAreaOnly.jo) : null); changed.push("floor_area"); }
    t2.line = tierLine(t2);
    tiers.push(t2);
  }
  // 2026-12-28 作業員W1（#2024 ③・竹内さん 12/28 14時台「第三希望の行も作る」KB b85c5702）: 段3＝お客様が「第三希望」と書いた値だけ。
  //   替えていない項目は第一と同じ（第二の値は写さない・493462d9）。third の部品は SECOND_PREF_CUSTOMER_ONLY の時だけ作られる＝off は今まで通り段3は無い
  const thirdParts = opts?.customerOnly ? parts.filter((p) => p.strength === "third" && p.explicit) : [];
  if (thirdParts.length) {
    const changed: CondItem[] = [];
    const said3 = [...new Map(thirdParts.map((p) => [`${p.item}|${p.text}`, { item: p.item, text: p.text }] as const)).values()];
    const t3: ConditionTier = { ...t1, rank: 3, changed, line: "", origin: "customer", said: said3 };
    const plans3 = plansOf(thirdParts.filter((p) => p.item === "floor_plan")).filter((x) => !firstPlans.includes(x));
    if (plans3.length) { t3.floor_plans = plans3; changed.push("floor_plan"); }
    const size3 = thirdParts.filter((p) => p.item === "floor_area");
    const jo3 = joOf(size3), sqm3 = sqmOf(size3);
    if (jo3 != null || sqm3 != null) { t3.room_jo_min = jo3; t3.floor_area_min = sqm3 ?? (jo3 != null ? joToFloorAreaMin(jo3) : null); changed.push("floor_area"); }
    const rent3 = rentOf(thirdParts.filter((p) => p.item === "rent"));
    if (rent3 != null && rent3 !== firstRent) { t3.rent_max = rent3; changed.push("rent"); }
    const area3 = thirdParts.filter((p) => p.item === "area").map((p) => p.text);
    if (area3.length) { t3.area_add = area3; changed.push("area"); }
    t3.line = tierLine(t3);
    tiers.push(t3);
  }
  return tiers;
}

/** 段の頭の字（第一・第二・第三） */
export const TIER_RANK_JA: Readonly<Record<1 | 2 | 3, string>> = { 1: "第一", 2: "第二", 3: "第三" };
export function tierLine(t: ConditionTier): string {
  const bits = [
    t.floor_plans.length ? t.floor_plans.join("/") : null,
    t.room_jo_min != null ? `洋室${t.room_jo_min}帖以上` : null,
    t.rent_max != null ? `家賃〜${(t.rent_max / 10000).toFixed(1).replace(/\.0$/, "")}万` : null,
    t.area_add?.length ? (t.said?.some((x) => x.item === "area") ? `${TIER_RANK_JA[t.rank]}希望のエリア ${t.area_add.join("・")}` : `エリアに${t.area_add.join("・")}も`) : null,
    t.relax ? "条件を1つ変えた物も" : null,
    ...(t.said ?? []).filter((x) => !["floor_plan", "rent", "area", "floor_area"].includes(x.item)).map((x) => `${ITEM_JA[x.item]}「${x.text}」`),
  ].filter(Boolean);
  return `${TIER_RANK_JA[t.rank] ?? "第二"}: ${bits.join("・") || "（段で変わる条件なし）"}`;
}

/** ブレイン・画面に出す1行（事実だけ・お客様への文ではない） */
export function conditionTiersLine(t: ConditionTiers | null): string {
  if (!t || !t.tiers.length) return "";
  const head = t.tiers.map((x) => x.line).join("／");
  const area = t.area?.plan ? `エリア: ${t.area.plan.summary.split("｜")[0]}${t.area.plan.extra ? `＋${(t.area.plan.extra.wards.map((w) => w.replace(/^大阪市/, "")).join("・")) || t.area.plan.extra.stations.join("・")}` : ""}` : "";
  const unsure = t.unsure.length ? `要確認: ${t.unsure.map((u) => `${ITEM_JA[u.item]}「${u.text}」`).join("・")}` : "";
  return [`条件の段 ${head}`, area, unsure, t.turn_line ?? ""].filter(Boolean).join("｜");
}

// ─── 2026-12-02 午後 作業員D: 物件が第何の段に合うか（tierFitOf）・間取り図を読むかの条件・届いた印の要約（竹内さんの決め 12/02 午後 memory 38）───
//   決め: ① 気に入った物件の画像から読んだ条件は参考（第一は書き換えない）② 帖数が読めない物件も「帖数は確認」と添えて第二の段の候補に入れる
//         ③ 画像で読んだ帖数は AIX の文に書かない（合う／合わないの判定にだけ使う＝ここは印と理由だけを返し、数字を文の材料にしない）
//   持ち主: tierFitOf と読む条件は D・点数と札への配線は C・間取り図を読む関数は A（property-image-read の rooms）。

/** 物件の札（property_pickups.reason_codes に足す名前） */
export const TIER_FIT_CODES = ["TIER_1", "TIER_2", "TIER_NONE", "JO_UNKNOWN"] as const;
export type TierFitCode = (typeof TIER_FIT_CODES)[number];
export const TIER_FIT_JA: Record<TierFitCode, string> = { TIER_1: "第一の段に合う", TIER_2: "第二の段に合う", TIER_NONE: "どの段の間取り・広さにも合わない", JO_UNKNOWN: "帖数は確認" };

/** 物件の事実（間取り・専有㎡・部屋ごとの帖＝A の rooms） */
export type PropertyFitFacts = { plan?: string | null; sqm?: number | null; rooms?: ReadonlyArray<{ name: string; jo: number | null }> | null };
export type TierFit = { rank: 1 | 2 | null; codes: TierFitCode[]; why: string };

const normPlan = (p: string | null | undefined) => String(p ?? "").normalize("NFKC").replace(/\s+/g, "").toUpperCase().replace(/^ワンルーム$/, "1R");
/** 居室（洋室・和室・寝室・居室）の一番広い帖。LDK・DK・K は数えない */
function roomJoMax(rooms: PropertyFitFacts["rooms"]): number | null {
  const v = (rooms ?? []).filter((r) => r.jo != null && /洋室|和室|寝室|居室|主寝室|部屋/.test(r.name) && !/LDK|DK|キッチン|ダイニング|リビング/.test(r.name)).map((r) => r.jo as number);
  return v.length ? Math.max(...v) : null;
}

/**
 * 物件が第何の段に合うか（純関数）。間取りが段の間取りに入るか → 段に帖の下限があれば居室の帖で確かめる。
 *   帖が読めない（rooms が無い）時は、間取りが合えばその段の候補に入れて JO_UNKNOWN（「帖数は確認」・竹内さんの決め②）。
 *   第一の段から順に見て、最初に合った段を返す。どれにも合わなければ TIER_NONE。段が1つで間取り・広さの条件が無い時は TIER_1。
 */
export function tierFitOf(tiers: ReadonlyArray<ConditionTier> | null | undefined, facts: PropertyFitFacts): TierFit {
  if (!tiers || !tiers.length) return { rank: null, codes: [], why: "段が無い" };
  const plan = normPlan(facts.plan);
  const jo = roomJoMax(facts.rooms);
  for (const t of tiers) {
    // 2026-12-28 #2024 ③: 段3（第三希望）は第三希望の行で別に探す＝同じ行の物件の札（TIER_1/TIER_2）には入れない（今まで通り）
    const rk = t.rank;
    if (rk === 3) continue;
    if (t.floor_plans.length && (!plan || !t.floor_plans.map(normPlan).includes(plan))) continue;
    if (t.room_jo_min != null) {
      if (jo == null) return { rank: rk, codes: [rk === 1 ? "TIER_1" : "TIER_2", "JO_UNKNOWN"], why: `${t.line}の間取りに合う・帖数は確認` };
      if (jo < t.room_jo_min) continue;
    }
    if (t.floor_area_min != null && t.room_jo_min == null && facts.sqm != null && facts.sqm < t.floor_area_min) continue;
    return { rank: rk, codes: [rk === 1 ? "TIER_1" : "TIER_2"], why: `${t.line}に合う` };
  }
  return { rank: null, codes: ["TIER_NONE"], why: "どの段の間取り・広さにも合わない" };
}

/**
 * 間取り図を読む（A の IMAGE_READ_ROOMS の読み）かの条件（純関数）: 段に帖の下限がある・その物件の間取りが帖の下限のある段に入る・
 *   前に読んだ帖が無い・候補に上がった物件・この検索で読んだ枚数が上限（3枚）より少ない。
 */
export const FLOOR_PLAN_READ_MAX_PER_SEARCH = 3;
export function shouldReadFloorPlan(tiers: ReadonlyArray<ConditionTier> | null | undefined, facts: PropertyFitFacts, ctx: { isCandidate: boolean; readSoFar: number }): boolean {
  if (!tiers || !ctx.isCandidate || ctx.readSoFar >= FLOOR_PLAN_READ_MAX_PER_SEARCH) return false;
  if (roomJoMax(facts.rooms) != null) return false;
  const plan = normPlan(facts.plan);
  return tiers.some((t) => t.rank !== 3 && t.room_jo_min != null && (!t.floor_plans.length || (!!plan && t.floor_plans.map(normPlan).includes(plan))));
}

/** 段3〜5 の届いた印（search_audits.intended.condition_tiers に並べる要約・個人の言葉は入れない） */
export function conditionTiersSummary(t: ConditionTiers | null): Record<string, unknown> | null {
  if (!t) return null;
  return {
    v: 1, source: t.source, tiers: t.tiers.length,
    second_changed: t.tiers.find((x) => x.rank === 2)?.changed ?? [],
    plans: t.tiers.map((x) => x.floor_plans),
    room_jo_min: t.tiers.map((x) => x.room_jo_min),
    area_stations: t.area?.stations.length ?? 0, area_wards: t.area?.wards.length ?? 0,
    area_kinds: [...new Set((t.area?.phrases ?? []).map((h) => h.kind))],
    area_extra: !!t.area?.plan?.extra,
    unsure: t.unsure.map((u) => u.item), relax: t.relax.length > 0, renovated_first: t.renovated_first,
  };
}

// ─── 2026-12-02 午後 作業員D: 場面B 気に入った物件の画像の参考（竹内さんの決め 38①: 参考にとどめる・第一は書き換えない・食い違いは要確認）───
//   入力はお客様が送った画像の書き起こし（messages.text = "[画像] 【物件の資料】\n<書き起こし>"・image-label の形）。
//   listing-text.parseListingText で間取り・専有㎡・家賃・駅を読む。読めた物だけ（推測しない）。
export type ConditionReference = { from: "image"; plan: string | null; sqm: number | null; rentYen: number | null; stations: string[]; conflicts: string[] };
/** 物件の画像の見出し（参考にする物だけ・身分証・申込書などは対象外） */
export const REFERENCE_IMAGE_HEAD_RE = /^\[画像\]\s*【(?:物件の資料|物件の写真|物件の画面|間取り図)】/;
export function referencesFromImageTexts(texts: ReadonlyArray<string | null | undefined>, tiers: ReadonlyArray<ConditionTier>): ConditionReference[] {
  const out: ConditionReference[] = [];
  for (const raw of texts) {
    const t = String(raw ?? "");
    if (!REFERENCE_IMAGE_HEAD_RE.test(t)) continue;
    const body = t.replace(REFERENCE_IMAGE_HEAD_RE, "");
    const f = parseListingText(body);
    // 資料の形が読めない書き起こし（ポータルの画面のスクショ等）は、間取り・㎡・駅を文字から拾う（読めた物だけ）
    const pm = nf(body).match(/([1-5])\s*(S?LDK|DK|K|R)(?![a-z])/i);
    const plan = f.madori ? f.madori.normalize("NFKC").replace(/\s+/g, "").toUpperCase() : pm ? `${pm[1]}${pm[2].toUpperCase()}` : null;
    const sq = nf(body).match(/(\d{2,3}(?:\.\d{1,2})?)\s*(?:㎡|m2|m²|平米)/i);
    const rentYen = f.rentYen != null ? f.rentYen + (f.adminFeeYen ?? 0) : null;
    const stations = [...new Set([...f.access.map((a) => a.station).filter((s): s is string => !!s), ...stationsInText(body).map((s) => s.station)])].slice(0, 3);
    if (f.areaSqm == null && sq) f.areaSqm = Number(sq[1]);
    if (!plan && f.areaSqm == null && rentYen == null && !stations.length) continue;
    const conflicts: string[] = [];
    const allPlans = new Set(tiers.flatMap((x) => x.floor_plans));
    if (plan && allPlans.size && !allPlans.has(plan) && !wideAddedPlans([...allPlans]).includes(plan)) conflicts.push(`間取り（画像は${plan}・希望は${[...allPlans].join("/")}）`);
    const rentMax = tiers[0]?.rent_max ?? null;
    if (rentYen != null && rentMax != null && rentYen > rentMax + (rentMax <= 100000 ? 5000 : 10000)) conflicts.push("家賃（画像の物件は希望の上限＋広げて検索の幅を超える）");
    out.push({ from: "image", plan, sqm: f.areaSqm, rentYen, stations, conflicts });
    if (out.length >= 3) break;
  }
  return out;
}

// ─── 2026-12-02 夜 作業員D（統括役の頼み・試験 d-condtiers-dig-1202-day の q547・q549・q481）───
//   探す約束の後のお礼の番（竹内さんの決め 11/26 fact_search_promise_thanks: 送れる物件が揃っていれば【物件ピックアップした】・揃っていなければ短い返信）。
//   「揃っている」は本来「送れる候補（売上サポの行）がある」で、条件の段だけでは分からない（9月の実物は売上サポの行が無い＝staff-hand の pickupReady は false）。
//   ここは条件の側の「探せる条件が揃っているか」だけを返す（純関数）。道を変えるかは A の配線（brain-core は1行・既定 off）と、竹内さんの決め待ち（下の問い）。
/** 探せる条件が揃っているか（エリア・家賃・間取りか広さが第一にあり、どれも要確認でない） */
export function tiersSearchReady(t: ConditionTiers | null): { ready: boolean; missing: Array<"area" | "rent" | "plan"> } {
  if (!t) return { ready: false, missing: ["area", "rent", "plan"] };
  const unsure = new Set(t.unsure.map((u) => u.item));
  const has = (item: CondItem) => t.parts.some((p) => p.item === item && (p.strength === "first" || p.strength === "must"));
  const missing: Array<"area" | "rent" | "plan"> = [];
  if (unsure.has("area") || !(has("area") || (t.area?.stations.length ?? 0) > 0)) missing.push("area");
  if (unsure.has("rent") || !has("rent")) missing.push("rent");
  if (unsure.has("floor_plan") || !(t.tiers[0]?.floor_plans.length || has("floor_area"))) missing.push("plan");
  return { ready: missing.length === 0, missing };
}
/** エリアの指定が無い言い方か（⑨・hearing-form の pickupConditionsReady が「駅チカであれば問わない」をエリアありと数える件・q481） */
export function areaUnspecified(text: string | null | undefined): boolean {
  const t = nf(String(text ?? "")).trim().replace(/[。．.！!]+$/, "");
  return !!t && AREA_NONE_RE.test(t);
}
