// app/lib/listing-equipment-loose.ts — 物件の資料の設備欄で、厳しい読み（listing-equipment の RULES）が拾えない書き方を拾う（#479・作業員A・2026-11-30）
//
// 11/28 の点検で「設備 › カウンターキッチン・コンロ 等が資料にも画像の読みにも無い」が残っていた。
//   手元で書き方を当てると、厳しい読みは「カウンター付キッチン」「アイランドキッチン」「対面型キッチン」「ガス2口」「ガスレンジ」
//   「自転車置き場」「24時間ごみ出し」「TVモニターホン」「洗浄便座」「室内洗濯置場」「宅配便ボックス」「無料Wi-Fi」を unlisted に置く
//   （書いてあるのに「記載なし」）。
// 2つの段に分ける:
//   fill: 同じ物の別の書き方（言い換えだけ）。EQUIP_TEXT_LOOSE が on の時、厳しい読みが unlisted の項目だけ ok に上げる（ng は触らない・ok を下げない）
//   hint: 意味の推し。11/30 竹内さんの決め①で「オートバス」→追い焚き 等は fill へ上げた。独立洗面台は訂正のとおり洗面台＋トイレと分かれている、の両方が読める時だけ（washbasinOfSeparation）。
//         グリル付きコンロ（IH もある）・洗面台の語だけ は上げずに数える
//   どちらも直後に「なし・無・不可・残置・設置可・対応」が続けば拾わない（有ると言わない側に倒す）
// 純関数（fs・DB・LLM なし）。数えるのは scripts/audit-equip-coverage.ts（晩・DB の写し）
import { readEquipmentItemsFromText, splitInstallOnlyItems, type EquipKey, type EquipFact } from "./listing-equipment";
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
  aircon: [/冷暖房機/],
  // 2026-11-30 竹内さんの決め①（#479）: 推しの書き方も「あり」と答える（資料の言葉は添えなくてよい）。独立洗面台だけは下の washbasinOfSeparation（訂正）
  reheating: [/(?:フル|セミ)?オートバス/, /自動湯(?:はり|張り)/],
  net_free: [/無料(?:Wi-?Fi|ネット|インターネット)/i, /インターネット使用料込/, /ネット(?:使用料)?込/],
};

/** 意味の推し（上げない・数えて聞くだけ）。2026-11-30: 竹内さんの決め①で多くは上の表へ。残すのは
 *   グリル付きコンロ＝IH のグリルもある（ガスコンロと言い切れない）／洗面台の語だけ（トイレと分かれているか読めない＝独立洗面台とは言わない） */
export const LOOSE_HINT: Partial<Record<EquipKey, RegExp[]>> = {
  washbasin: [/シャンプードレッサー/, /洗髪洗面化粧台/, /洗面化粧台/],
  gas_stove: [/グリル付き?コンロ/],
};

// ── 独立洗面台（竹内さんの訂正 11/30）: 「ちゃんと資料みて、洗面台とトイレが分かれていて独立していて、そのうえで洗面台がある場合、独立洗面台となる」
//   ①洗面台がある（シャンプードレッサー・洗面化粧台 等）かつ ②トイレと分かれている（バス・トイレ別・セパレート 等）の両方が読めて、3点ユニットの書き方が無い時だけ「あり」。
//   ②が読めない・3点ユニットなら上げない（記載なしのまま＝確かめる番）。「ユニットバス」はリアプロで浴槽の型の書き方（バス・トイレ別と両方ある）なので3点ユニットに数えない
const WASHBASIN_WORD = [/シャンプードレッサー/, /洗髪洗面化粧台/, /洗面化粧台/, /洗面台/];
const BATH_TOILET_SEPARATE = [/バス・?トイレ別/, /風呂・?トイレ別/, /バストイレ別/, /トイレ・?バス別/, /セパレート/];
const THREE_UNIT = /3点ユニット|3点式ユニット|バス・?トイレ(?:一緒|同室)|トイレ同室/;
// 2026-12-15 作業員W2（統括役・(a) 群の目読み）: 「洗面台(浴室内)＋バス・トイレ別」（2点ユニット＝洗面台が浴室の中）が独立洗面台に上がっていた（30日 14件・#163817・#173477・#194042 ほか）。
//   浴室の中の洗面台は独立洗面台ではない。3点ユニットと同じく上げない（記載なしのまま＝確かめる番）。「洗髪洗面化粧台」と並んでも食い違うので上げない（#213603）
const WASHBASIN_IN_BATH = /洗面(?:台|化粧台)?\((?:浴室|バス(?:ルーム)?|風呂)内?\)|洗面台?付き?(?:の)?ユニットバス|[2二]点(?:式)?ユニット/;
export function washbasinOfSeparation(raw: string | null | undefined, bathToilet?: EquipFact | null): EquipFact | null {
  const scope = scopeOf(raw);
  if (!scope || THREE_UNIT.test(scope) || WASHBASIN_IN_BATH.test(scope) || bathToilet?.status === "ng") return null;
  const w = firstPlainHit(scope, WASHBASIN_WORD);
  const sep = bathToilet?.status === "ok" ? bathToilet.evidence : firstPlainHit(scope, BATH_TOILET_SEPARATE);
  return w && sep ? { status: "ok", evidence: `${w}＋${sep}` } : null;
}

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
// 2026-12-12 作業員N（夜の当て直し・統括役）: 「自転車の駐輪スペースはありません」（#169764）が 駐輪場あり に上がっていた。
//   文の形の打ち消し（は／が／も ＋ ありません・ございません・出来ません・できません・ない・無い）も拾わない。見る幅は 6→9 字（「はございません」7字）
const NOT_THERE_AFTER = /^[:：・]?[（(]?(?:なし|無し|無(?!料)|ナシ|不可|残置|設置可|設置可能|対応|取付可|持込|(?:は|が|も)?(?:(?:あり|有り|ござい|御座い|出来|でき)ません|ない|無い))/;

/** 当たった所のうち、直後が打ち消しでない最初の物 */
export function firstPlainHit(scope: string, res: RegExp[] | undefined): string | null {
  for (const re of res ?? []) {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    for (const m of scope.matchAll(g)) {
      if (!m[0]) continue;
      const end = (m.index ?? 0) + m[0].length;
      if (NOT_THERE_AFTER.test(scope.slice(end, end + 9))) continue;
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
  if (!out.washbasin || out.washbasin.status === "unlisted") { const wb = washbasinOfSeparation(raw, out.bath_toilet ?? null); if (wb) { out.washbasin = wb; filled.push("washbasin"); } }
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
    const fill = firstPlainHit(scope, LOOSE_FILL[k]) ?? (k === "washbasin" ? washbasinOfSeparation(raw, s.bath_toilet ?? null)?.evidence ?? null : null);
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
/** 「有る」の項目のうち、根拠が「〜設置可・対応・取付可」の書き方しか無い物を unlisted（hint 付き）に下げる。上げることは無い（芯は listing-equipment.splitInstallOnlyItems） */
export function splitInstallOnly(items: Partial<Record<EquipKey, EquipFact>> | null, raw: string | null | undefined): { items: Partial<Record<EquipKey, EquipFact>> | null; split: EquipKey[] } {
  if (!items) return { items, split: [] };
  return splitInstallOnlyItems(items, raw);
}
