// app/lib/listing-equipment-loose.ts — 物件の資料の設備欄で、厳しい読み（listing-equipment の RULES）が拾えない書き方を拾う（#479・作業員A・2026-11-30）
//
// 11/28 の点検で「設備 › カウンターキッチン・コンロ 等が資料にも画像の読みにも無い」が残っていた。
//   手元で書き方を当てると、厳しい読みは「カウンター付キッチン」「アイランドキッチン」「対面型キッチン」「ガス2口」「ガスレンジ」
//   「自転車置き場」「24時間ごみ出し」「TVモニターホン」「洗浄便座」「室内洗濯置場」「宅配便ボックス」「無料Wi-Fi」を unlisted に置く
//   （書いてあるのに「記載なし」）。
// 2つの段に分ける:
//   fill: 同じ物の別の書き方（言い換えだけ）。EQUIP_TEXT_LOOSE が on の時、厳しい読みが unlisted の項目だけ ok に上げる（ng は触らない・ok を下げない）
//   hint: 意味の推し（「シャンプードレッサー」→独立洗面台・「オートバス」→追い焚き 等）は竹内さんの決めが要る＝上げない。数えて質問の下書きにだけ出す
//   どちらも直後に「なし・無・不可・残置・設置可・対応」が続けば拾わない（有ると言わない側に倒す）
// 純関数（fs・DB・LLM なし）。数えるのは scripts/audit-equip-coverage.ts（晩・DB の写し）
import { readEquipmentItemsFromText, type EquipKey, type EquipFact } from "./listing-equipment";
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const equipTextLooseOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("EQUIP_TEXT_LOOSE", env, STAGE_OFF);

/** 言い換えだけ（上げてよい）。照らす文字は NFKC＋空白・改行を詰めた物 */
export const LOOSE_FILL: Partial<Record<EquipKey, RegExp[]>> = {
  counter_kitchen: [/カウンター付き?キッチン/, /アイランド(?:型)?キッチン/, /ペニンシュラ(?:型)?キッチン/, /対面(?:型)?キッチン/, /対面(?:式|型)?カウンター/],
  gas_stove: [/ガス(?:コンロ)?[（(]?(?:[2-9]|二|三)口/, /(?:[2-9]|二|三)口ガス/, /ガスレンジ/],
  system_kitchen: [/システム・キッチン/],
  bike_parking: [/自転車置き場/, /駐輪(?:スペース|所)/],
  garbage24: [/(?:ゴミ|ごみ)出し24時間/, /24時間(?:ごみ|ゴミ)(?:出し|捨て)/],
  monitor_intercom: [/TV(?:モニター?)?(?:インターホン|ドアホン|モニターホン)/, /カラーモニター(?:付き?)?(?:インターホン|ドアホン)/, /モニター?付き?ドアホン/, /録画(?:機能)?付き?(?:インターホン|ドアホン)/],
  washlet: [/(?<!温水)洗浄便座/],
  laundry_in: [/室内洗濯置き?場/],
  delivery_box: [/宅配便(?:BOX|ボックス|ロッカー)/i],
  net_free: [/無料(?:Wi-?Fi|ネット|インターネット)/i],
  aircon: [/冷暖房機/],
};

/** 意味の推し（上げない・数えて聞くだけ） */
export const LOOSE_HINT: Partial<Record<EquipKey, RegExp[]>> = {
  washbasin: [/シャンプードレッサー/, /洗髪洗面化粧台/],
  reheating: [/(?:フル|セミ)?オートバス/, /自動湯(?:はり|張り)/],
  net_free: [/インターネット使用料込/, /ネット(?:使用料)?込/],
  gas_stove: [/グリル付き?コンロ/],
};

/** 話題の語（どちらの読みにも当たらないが、その項目の話が資料にある＝読めていない候補） */
export const TOPIC_WORDS: Partial<Record<EquipKey, RegExp>> = {
  counter_kitchen: /キッチン/, system_kitchen: /キッチン/, gas_stove: /コンロ|レンジ/, ih: /IH|電気コンロ|クッキングヒーター/,
  burner2: /口|コンロ/, burner3: /口|コンロ/, bike_parking: /駐輪|自転車|バイク/, garbage24: /ゴミ|ごみ/,
  monitor_intercom: /インターホン|ドアホン|モニタ/, washbasin: /洗面/, laundry_in: /洗濯/, reheating: /追|オートバス|給湯/,
  washlet: /便座|洗浄/, bath_dryer: /乾燥|浴室暖/, delivery_box: /宅配/, net_free: /ネット|Wi-?Fi/i, aircon: /エアコン|冷暖房/,
  autolock: /オートロック/, elevator: /エレベ|(?<![A-Z])EV/, walk_in_closet: /クロー?ゼット|WIC|WCL/i, shoebox: /シューズ|下駄/,
  flooring: /フローリング|床/, balcony: /バルコニー|ベランダ/, loft: /ロフト/, city_gas: /ガス/, bath_toilet: /バス|トイレ|風呂/,
};

const RADICAL: Record<string, string> = { "⻄": "西", "⻑": "長", "⻘": "青", "⻝": "食" };
function scopeOf(raw: string | null | undefined): string {
  return String(raw ?? "").normalize("NFKC").replace(/[⺀-⻿]/g, (c) => RADICAL[c] ?? c).replace(/[‧･]/g, "・").replace(/\s+/g, "");
}
/** 直後の打ち消し・「設置可／対応」（器具が付いていない） */
const NOT_THERE_AFTER = /^[:：・]?[（(]?(?:なし|無し|無(?!料)|ナシ|不可|残置|設置可|設置可能|対応|取付可|持込)/;

/** 当たった所のうち、直後が打ち消しでない最初の物 */
export function firstPlainHit(scope: string, res: RegExp[] | undefined): string | null {
  for (const re of res ?? []) {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    for (const m of scope.matchAll(g)) {
      if (!m[0]) continue;
      const end = (m.index ?? 0) + m[0].length;
      if (NOT_THERE_AFTER.test(scope.slice(end, end + 6))) continue;
      return m[0];
    }
  }
  return null;
}

export type LooseFill = { items: Record<EquipKey, EquipFact>; filled: EquipKey[] };
/** 厳しい読みが unlisted の項目だけ、言い換え（LOOSE_FILL）で ok に上げる。ng・ok は触らない。印は filled */
export function fillLooseEquipment(items: Record<EquipKey, EquipFact>, raw: string | null | undefined): LooseFill {
  const r = fillLoosePartial(items, raw);
  return { items: r.items as Record<EquipKey, EquipFact>, filled: r.filled };
}
/** Partial（答えの経路の text）向け。null はそのまま */
export function fillLoosePartial(items: Partial<Record<EquipKey, EquipFact>> | null, raw: string | null | undefined): { items: Partial<Record<EquipKey, EquipFact>> | null; filled: EquipKey[] } {
  if (!items) return { items, filled: [] };
  const scope = scopeOf(raw);
  const out = { ...items }; const filled: EquipKey[] = [];
  if (!scope) return { items: out, filled };
  for (const [key, res] of Object.entries(LOOSE_FILL) as Array<[EquipKey, RegExp[]]>) {
    if (out[key] && out[key]!.status !== "unlisted") continue;
    const hit = firstPlainHit(scope, res);
    if (hit) { out[key] = { status: "ok", evidence: hit }; filled.push(key); }
  }
  return { items: out, filled };
}

/** 1つの資料の項目ごとの読め方 */
export type CoverageClass = "strict_ok" | "strict_ng" | "loose_fill" | "hint_only" | "topic_only" | "absent";
export type EquipCoverage = Partial<Record<EquipKey, { cls: CoverageClass; evidence: string | null; installOnly?: boolean }>>;

/** 厳しい読み→言い換え→推し→話題の語 の順に分ける（数えるため・読みは変えない） */
export function equipCoverageOf(raw: string | null | undefined, strict?: Record<EquipKey, EquipFact>): EquipCoverage {
  const scope = scopeOf(raw);
  const out: EquipCoverage = {};
  if (!scope) return out;
  const s = strict ?? readEquipmentItemsFromText(raw);
  const keys = new Set<EquipKey>([...Object.keys(TOPIC_WORDS), ...Object.keys(LOOSE_FILL), ...Object.keys(LOOSE_HINT)] as EquipKey[]);
  for (const k of keys) {
    const f = s[k];
    if (f?.status === "ok") {
      // 厳しい読みの ok のうち「ガスコンロ設置可」のように器具が付かない書き方（数えるだけ・読みは変えない）
      const ev = f.evidence ?? "";
      const at = ev ? scope.indexOf(scopeOf(ev)) : -1;
      const installOnly = at >= 0 && NOT_THERE_AFTER.test(scope.slice(at + scopeOf(ev).length, at + scopeOf(ev).length + 6)) && /設置|対応|取付|持込/.test(scope.slice(at + scopeOf(ev).length, at + scopeOf(ev).length + 6));
      out[k] = { cls: "strict_ok", evidence: f.evidence, ...(installOnly ? { installOnly } : {}) }; continue;
    }
    if (f?.status === "ng") { out[k] = { cls: "strict_ng", evidence: f.evidence }; continue; }
    const fill = firstPlainHit(scope, LOOSE_FILL[k]);
    if (fill) { out[k] = { cls: "loose_fill", evidence: fill }; continue; }
    const hint = firstPlainHit(scope, LOOSE_HINT[k]);
    if (hint) { out[k] = { cls: "hint_only", evidence: hint }; continue; }
    const tw = TOPIC_WORDS[k];
    const tm = tw ? scope.match(tw) : null;
    if (tm) {
      const i = tm.index ?? 0;
      out[k] = { cls: "topic_only", evidence: scope.slice(Math.max(0, i - 6), i + tm[0].length + 6) }; continue;
    }
    out[k] = { cls: "absent", evidence: null };
  }
  return out;
}

export type CoverageTally = Record<string, Record<CoverageClass, number> & { installOnly: number; examples: Partial<Record<CoverageClass, string[]>> }>;
/** 資料の束を項目ごとに数える（例は各段 maxEx 個まで・語の前後6字だけ＝本文や人の名前は持たない） */
export function tallyEquipCoverage(rows: EquipCoverage[], maxEx = 5): CoverageTally {
  const t: CoverageTally = {};
  for (const r of rows) for (const [k, v] of Object.entries(r)) {
    if (!v) continue;
    const e = (t[k] ??= { strict_ok: 0, strict_ng: 0, loose_fill: 0, hint_only: 0, topic_only: 0, absent: 0, installOnly: 0, examples: {} });
    e[v.cls]++;
    if (v.installOnly) e.installOnly++;
    if (v.evidence && v.cls !== "strict_ok" && v.cls !== "absent") { const ex = (e.examples[v.cls] ??= []); if (ex.length < maxEx && !ex.includes(v.evidence)) ex.push(v.evidence); }
  }
  return t;
}

// ───────────────────────── 設置可（器具が付いているとは書いていない）─────────────────────────
// 2026-11-30 作業員A（#479・統括役の指示）: 厳しい読みは「ガスコンロ設置可」「エアコン取付可」を「有る」と読む。お客様への答えでは
//   事実と違う事（付いています）を言う恐れがある → 答えの経路だけ、その書き方しか無い項目を「記載なし（設置可の書き方だけ）」に言い分ける。
//   EQUIP_INSTALL_ONLY_SPLIT（既定 off）。物件出しの点数（parseListingEquipment）は変えない＝竹内さんの決め待ち
export const equipInstallOnlySplitOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("EQUIP_INSTALL_ONLY_SPLIT", env, STAGE_OFF);
// 根拠の語の後に区切り無しで続く短い語（「2口」＋「ガスコンロ」＋「設置可」）も同じ書き方として見る
const INSTALL_SUFFIX = /^([^・、,，／/]{0,6}?)[:：]?[（(]?(設置可能?|対応|取付可能?|取り付け可能?|持込可?)[)）]?/;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 「有る」の項目のうち、根拠が「〜設置可・対応・取付可」の書き方しか無い物を unlisted（hint 付き）に下げる。上げることは無い */
export function splitInstallOnly(items: Partial<Record<EquipKey, EquipFact>> | null, raw: string | null | undefined): { items: Partial<Record<EquipKey, EquipFact>> | null; split: EquipKey[] } {
  if (!items) return { items, split: [] };
  const scope = scopeOf(raw);
  const out = { ...items }; const split: EquipKey[] = [];
  if (!scope) return { items: out, split };
  for (const [key, f] of Object.entries(items) as Array<[EquipKey, EquipFact | undefined]>) {
    if (f?.status !== "ok" || !f.evidence) continue;
    const ev = scopeOf(f.evidence);
    const at = scope.indexOf(ev);
    if (at < 0) continue;
    const suf = INSTALL_SUFFIX.exec(scope.slice(at + ev.length, at + ev.length + 10));
    if (!suf) continue;
    // 設置可の書き方を外しても、別の所で同じ項目が「有る」と読めるなら下げない
    const stripped = scope.replace(new RegExp(`${escapeRe(ev)}[^・、,，／\/]{0,6}?[:：]?[（(]?(?:設置可能?|対応|取付可能?|取り付け可能?|持込可?)[)）]?`, "g"), "／");
    if (readEquipmentItemsFromText(stripped)[key]?.status === "ok") continue;
    out[key] = { status: "unlisted", evidence: null, hint: `「${ev}${suf[1]}${suf[2]}」の書き方だけ＝付いているとは書いていない` };
    split.push(key);
  }
  return { items: out, split };
}
