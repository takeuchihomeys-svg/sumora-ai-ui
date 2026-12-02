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

import { customerAreaPlan } from "./area-want";
import { joToFloorAreaMin } from "./rent-raise";
import type { AreaPlan } from "./osaka-area-profile";

export type CondItem = "floor_plan" | "floor_area" | "area" | "rent" | "building_age" | "floor_level" | "equipment" | "move_in" | "walk" | "initial_cost";
export type Strength = "first" | "second" | "must" | "ng" | "unsure";
export const ITEM_JA: Record<CondItem, string> = {
  floor_plan: "間取り", floor_area: "広さ", area: "エリア", rent: "家賃", building_age: "築年数", floor_level: "階",
  equipment: "設備", move_in: "入居時期", walk: "徒歩", initial_cost: "初期費用",
};
export const STRENGTH_JA: Record<Strength, string> = { first: "第一", second: "第二", must: "必須", ng: "NG", unsure: "要確認" };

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
  norm?: {
    plans?: string[];        // ["1DK"]
    jo?: number;             // 洋室の帖
    sqm?: number;            // 専有の㎡
    yenMax?: number;         // 円
    yenMin?: number;
    years?: number;          // 築年数の上限
    floorMin?: number;       // 〜階以上
    minutes?: number;        // 徒歩分
  };
};

export type ConditionTier = {
  rank: 1 | 2;
  floor_plans: string[];
  room_jo_min: number | null;
  floor_area_min: number | null;
  rent_max: number | null;
  /** この段で第二に替えた項目（rank 2 だけ） */
  changed: CondItem[];
  /** 画面・ブレインに出す1行（事実だけ） */
  line: string;
};

export type ConditionTiers = {
  v: 1;
  parts: CondPart[];
  tiers: ConditionTier[];
  area: { raw: string; plan: AreaPlan | null } | null;
  retry: { minResults: number };
  /** 要確認（決めつけられない言い方）・読めなかった言葉 */
  unsure: CondPart[];
  unread: string[];
  /** 入力がフォームの答えか列か */
  source: "form" | "columns";
};

export const RETRY_MIN_RESULTS = 5;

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
  { strength: "ng", re: /NG|ＮＧ|不可(?!能)|(?:は|が)?(?:嫌|いや|イヤ)(?:です)?|避けたい|以外|ダメ|だめ|無理|×/i, label: "NG・不可・嫌・避けたい・以外" },
  { strength: "must", re: /絶対|必須|必ず|マスト|じゃないと|でないと|は譲れない|譲れない/, label: "絶対・必須・必ず・譲れない" },
  { strength: "unsure", re: /かも(?:しれ)?|迷って|迷い|どちらでも|どっちでも|相談|検討中|未定|わから|分から/, label: "かも・迷って・どちらでも・相談・未定" },
  { strength: "second", re: /でも(?:可|OK|ok|大丈夫|いい|良い|構いません|かまいません)?|なら(?:可|OK|ok|大丈夫|いい|良い)|妥協|最悪|許容|ギリギリ|ぎりぎり|まででも|など(?!も)/, label: "でも可・なら可・妥協・最悪・など" },
  { strength: "first", re: /できれば|出来れば|あれば(?:嬉しい|うれしい|助かる|いい|良い)|が(?:理想|いい|良い|希望)|希望|理想|第一|第1|優先|ほしい|欲しい/, label: "できれば・あれば嬉しい・希望・理想・第一" },
];

const nf = (s: string) => String(s ?? "").normalize("NFKC");
/** 逆接・区切りで節に分ける（「1dkあれば嬉しいが1k5など、8畳あれば助かる」→ 3節） */
export function clausesOf(text: string): string[] {
  return nf(text)
    .replace(/(嬉しい|うれしい|助かる|希望|理想|いい|良い)(?:です)?(?:が|けど|けれど|けれども)/g, "$1｜")
    .split(/[｜、,，。\n／/（）()]|(?:ですが|ですけど|けど|けれど)/)
    .map((x) => x.trim())
    .filter(Boolean);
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

const PLAN_RE = /([1-5])\s*(S?LDK|DK|K|R)(?![a-z])\s*(?:(\d{1,2}(?:\.\d)?)\s*(?:畳|帖|j(?![a-z]))?)?/gi;
const JO_RE = /(\d{1,2}(?:\.\d)?)\s*(?:畳|帖|j(?![a-z]))/gi;
const SQM_RE = /(\d{2,3}(?:\.\d)?)\s*(?:㎡|平米|m2|m²)/gi;

/** ③広さ・間取り の答えを読む */
export function readFloorPlan(text: string): { parts: CondPart[]; unread: string[] } {
  const parts: CondPart[] = [];
  const unread: string[] = [];
  let planSeen = 0;
  let lastPlanStrength: Strength = "first";
  for (const c of clausesOf(text)) {
    const s = strengthOf(c);
    const plans: Array<{ plan: string; jo: number | null }> = [];
    for (const m of c.matchAll(PLAN_RE)) {
      const plan = `${m[1]}${m[2].toUpperCase()}`;
      const jo = m[3] ? Number(m[3]) : null;
      plans.push({ plan, jo: jo != null && jo >= 3 && jo <= 30 ? jo : null });
    }
    if (plans.length) {
      // 2つ目以降の間取りの節は、強さの言葉が無くても第二（「1DKあれば嬉しいが1K」）
      const strength: Strength = s?.strength ?? (planSeen > 0 ? "second" : "first");
      const why = s?.why ?? (planSeen > 0 ? "2つ目の間取り（逆接の後）" : "書いてある間取り");
      for (const p of plans) {
        parts.push({ item: "floor_plan", strength, text: c, why, norm: { plans: [p.plan] } });
        if (p.jo != null) parts.push({ item: "floor_area", strength, text: c, why: `${p.plan}の後ろの数（${p.jo}帖）`, norm: { jo: p.jo } });
      }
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
    if (!/^(?:特に(?:なし|無し|ない)|なし|無し|こだわらない)$/.test(c)) unread.push(c);
    void lastPlanStrength;
  }
  return { parts, unread };
}

/** ②家賃（「6万円台前半」「6〜6.5万」「7万まで、最悪7.5万」） */
export function readRent(text: string): { parts: CondPart[]; unread: string[] } {
  const parts: CondPart[] = [];
  const unread: string[] = [];
  let seen = 0;
  for (const c of clausesOf(text)) {
    const s = strengthOf(c);
    const t = c.replace(/,/g, "");
    let yenMax: number | null = null, yenMin: number | null = null;
    const band = t.match(/(\d{1,2}(?:\.\d)?)\s*万(?:円)?台(前半|半ば|後半)?/);
    const range = t.match(/(\d{1,2}(?:\.\d)?)\s*万?\s*(?:円)?\s*[〜~～-]\s*(\d{1,2}(?:\.\d)?)\s*万/);
    const single = t.match(/(\d{1,2}(?:\.\d)?)\s*万(?:円)?/);
    const yen = t.match(/(\d{5,6})\s*円?/);
    if (band) {
      const base = Number(band[1]);
      yenMin = Math.round(base * 10000);
      yenMax = Math.round((base + (band[2] === "前半" ? 0.3 : band[2] === "半ば" ? 0.6 : 0.9)) * 10000);
    } else if (range) { yenMin = Math.round(Number(range[1]) * 10000); yenMax = Math.round(Number(range[2]) * 10000); }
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
export function readArea(text: string, env?: Record<string, string | undefined>): { parts: CondPart[]; plan: AreaPlan | null } {
  const raw = nf(text).trim();
  if (!raw || /^(?:特に(?:なし|無し|ない)|なし|どこでも|こだわらない)$/.test(raw)) return { parts: [], plan: null };
  const plan = customerAreaPlan(raw, null, env);
  const parts: CondPart[] = [];
  if (plan) {
    for (const a of plan.anchors) parts.push({ item: "area", strength: "first", text: raw, why: `${a.station}に電車${plan.rule.minutes ?? "-"}分・乗り換え${plan.rule.maxTransfers}回まで`, norm: { minutes: plan.rule.minutes ?? undefined } });
    for (const w of plan.extra?.wards ?? []) parts.push({ item: "area", strength: "first", parallel: true, text: raw, why: `並び（〜も・なども・や）: ${w.replace(/^大阪市/, "")}` });
  } else {
    for (const c of clausesOf(raw)) {
      const s = strengthOf(c);
      parts.push({ item: "area", strength: s?.strength ?? "first", text: c, why: s?.why ?? "書いてあるエリア" });
    }
  }
  return { parts, plan };
}

/** ⑧その他（「風呂トイレ別・和室NG・2階以上」）: 階・設備・NG を節ごとに */
export function readOther(text: string): { parts: CondPart[]; unread: string[] } {
  const parts: CondPart[] = [];
  const unread: string[] = [];
  for (const c of nf(text).split(/[、,，。\n・／/]/).map((x) => x.trim()).filter(Boolean)) {
    if (/^(?:特に(?:なし|無し|ない)|なし|無し)$/.test(c)) continue;
    const s = strengthOf(c);
    const fl = c.match(/(\d{1,2})\s*階以上/);
    if (fl) { parts.push({ item: "floor_level", strength: s?.strength === "unsure" ? "unsure" : (s?.strength === "second" ? "second" : s?.strength ?? "first"), text: c, why: s?.why ?? "階の下限", norm: { floorMin: Number(fl[1]) } }); continue; }
    if (/1\s*階/.test(c) && s?.strength === "ng") { parts.push({ item: "floor_level", strength: "ng", text: c, why: s.why, norm: { floorMin: 2 } }); continue; }
    parts.push({ item: "equipment", strength: s?.strength ?? "first", text: c, why: s?.why ?? "書いてある設備・こだわり" });
  }
  return { parts, unread };
}

function simplePart(item: CondItem, text: string | null | undefined, normOf?: (t: string) => CondPart["norm"] | null): CondPart[] {
  const t = nf(String(text ?? "")).trim();
  if (!t || /^(?:特に(?:なし|無し|ない)|なし|無し|こだわらない|指定なし)$/.test(t)) return [];
  const s = strengthOf(t);
  const norm = normOf?.(t) ?? undefined;
  return [{ item, strength: s?.strength ?? "first", text: t, why: s?.why ?? "書いてある", ...(norm ? { norm } : {}) }];
}

export type TierInput = {
  /** ヒアリングのフォームの答え（analyzeSumoraForm().values） */
  form?: Record<string, string> | null;
  /** property_customers の列（form が無い時） */
  columns?: { desired_area?: string | null; floor_plan?: string | null; rent_max?: number | null; rent_min?: number | null; building_age?: number | null; walk_minutes?: number | null; initial_cost_limit?: number | null; move_in_time?: string | null; preferences?: string | null; ng_points?: string | null; floor_area_min?: number | null } | null;
  env?: Record<string, string | undefined>;
};

/** お客様の答えから段を作る */
export function buildConditionTiers(input: TierInput): ConditionTiers | null {
  const f = input.form && Object.keys(input.form).length ? input.form : null;
  const c = input.columns ?? null;
  if (!f && !c) return null;
  const parts: CondPart[] = [];
  const unread: string[] = [];
  let areaRaw = "";
  let plan: AreaPlan | null = null;
  const take = (r: { parts: CondPart[]; unread?: string[] }) => { parts.push(...r.parts); unread.push(...(r.unread ?? [])); };
  if (f) {
    if (f.floor_plan) take(readFloorPlan(f.floor_plan));
    if (f.rent) take(readRent(f.rent));
    if (f.area) { areaRaw = f.area; const a = readArea(f.area, input.env); plan = a.plan; parts.push(...a.parts); }
    if (f.other) take(readOther(f.other));
    parts.push(...simplePart("building_age", f.building_age, (t) => { const m = t.match(/(\d{1,2})\s*年/); return m ? { years: Number(m[1]) } : null; }));
    parts.push(...simplePart("walk", f.walk, (t) => { const m = t.match(/(\d{1,2})\s*分/); return m ? { minutes: Number(m[1]) } : null; }));
    parts.push(...simplePart("initial_cost", f.initial_cost, (t) => { const m = t.replace(/,/g, "").match(/(\d{1,3}(?:\.\d)?)\s*万/); return m ? { yenMax: Math.round(Number(m[1]) * 10000) } : null; }));
    parts.push(...simplePart("move_in", f.move_in));
  } else if (c) {
    if (c.floor_plan) take(readFloorPlan(c.floor_plan));
    if (c.rent_max) parts.push({ item: "rent", strength: "first", text: `${c.rent_max}円`, why: "登録の家賃の上限", norm: { yenMax: c.rent_max, ...(c.rent_min ? { yenMin: c.rent_min } : {}) } });
    if (c.desired_area) { areaRaw = c.desired_area; const a = readArea(c.desired_area, input.env); plan = a.plan; parts.push(...a.parts); }
    if (c.preferences) take(readOther(c.preferences));
    if (c.ng_points) for (const p of readOther(c.ng_points).parts) parts.push({ ...p, strength: p.strength === "first" ? "ng" : p.strength, why: p.strength === "first" ? "NG の欄" : p.why });
    if (c.building_age) parts.push({ item: "building_age", strength: "first", text: `築${c.building_age}年`, why: "登録の築年数", norm: { years: c.building_age } });
    if (c.walk_minutes) parts.push({ item: "walk", strength: "first", text: `徒歩${c.walk_minutes}分`, why: "登録の徒歩分", norm: { minutes: c.walk_minutes } });
    if (c.initial_cost_limit) parts.push({ item: "initial_cost", strength: "first", text: `${c.initial_cost_limit}円`, why: "登録の初期費用", norm: { yenMax: c.initial_cost_limit } });
    if (c.move_in_time) parts.push(...simplePart("move_in", c.move_in_time));
    if (c.floor_area_min && !parts.some((p) => p.item === "floor_area")) parts.push({ item: "floor_area", strength: "first", text: `${c.floor_area_min}㎡`, why: "登録の広さ", norm: { sqm: c.floor_area_min } });
  }
  // 広げて検索が吸収する項目の第二は第一に寄せる（段に分けない）
  for (const p of parts) if (p.strength === "second" && WIDE_ABSORBS.has(p.item)) { p.strength = "first"; p.why = `${p.why}${WIDE_ABSORB_NOTE}`; }
  const tiers = tiersOf(parts);
  return {
    v: 1, parts, tiers,
    area: areaRaw ? { raw: areaRaw, plan } : null,
    retry: { minResults: RETRY_MIN_RESULTS },
    unsure: parts.filter((p) => p.strength === "unsure"),
    unread, source: f ? "form" : "columns",
  };
}

/** 段を作る: 第一の段＝第一・必須／第二の段＝第二がある項目だけ替える */
export function tiersOf(parts: ReadonlyArray<CondPart>): ConditionTier[] {
  const pick = (item: CondItem, strengths: Strength[]) => parts.filter((p) => p.item === item && strengths.includes(p.strength));
  const plansOf = (ps: CondPart[]) => [...new Set(ps.flatMap((p) => p.norm?.plans ?? []))];
  const joOf = (ps: CondPart[]) => { const v = ps.map((p) => p.norm?.jo).filter((x): x is number => x != null); return v.length ? Math.min(...v) : null; };
  const sqmOf = (ps: CondPart[]) => { const v = ps.map((p) => p.norm?.sqm).filter((x): x is number => x != null); return v.length ? Math.min(...v) : null; };
  const rentOf = (ps: CondPart[]) => { const v = ps.map((p) => p.norm?.yenMax).filter((x): x is number => x != null); return v.length ? Math.max(...v) : null; };
  const firstPlans = plansOf(pick("floor_plan", ["first", "must"]));
  const firstRent = rentOf(pick("rent", ["first", "must"]));
  // 第一の段の広さ: 間取りと同じ節で言った帖（「1K5帖」）と、間取りの無い節の「あれば」の広さは別。
  //   「8畳あれば助かる」（あれば良い）は段の下限にしない＝第一の段の広さは必須の物だけ
  const mustJo = joOf(pick("floor_area", ["must"]));
  const mustSqm = sqmOf(pick("floor_area", ["must"]));
  const t1: ConditionTier = {
    rank: 1, floor_plans: firstPlans, room_jo_min: mustJo, floor_area_min: mustSqm ?? (mustJo != null ? joToFloorAreaMin(mustJo) : null), rent_max: firstRent, changed: [],
    line: "",
  };
  t1.line = tierLine(t1);
  const tiers: ConditionTier[] = [t1];
  // 広げて検索が足す間取り（1LDK 第一・1DK 第二）は段に分けない
  const wideAdds = wideAddedPlans(firstPlans);
  const secPlans = plansOf(pick("floor_plan", ["second"])).filter((x) => !wideAdds.includes(x) && !firstPlans.includes(x));
  const secPlanParts = pick("floor_plan", ["second"]);
  // 第二の間取りと同じ節の帖（「1k5など」の 5）は、その間取りの広さの下限
  const secJo = joOf(parts.filter((p) => p.item === "floor_area" && p.strength === "second" && secPlanParts.some((sp) => sp.text === p.text)));
  // 広さだけの第二（「狭くても20㎡なら」）も段にする（広げて検索は広さの下限を変えない）
  const secAreaOnly = secPlans.length ? null : (() => { const ps = parts.filter((p) => p.item === "floor_area" && p.strength === "second"); return ps.length ? { jo: joOf(ps), sqm: sqmOf(ps) } : null; })();
  if (secPlans.length || secAreaOnly) {
    const changed: CondItem[] = [];
    const t2: ConditionTier = { ...t1, rank: 2, changed, line: "" };
    if (secPlans.length) {
      t2.floor_plans = secPlans; changed.push("floor_plan");
      if (secJo != null) { t2.room_jo_min = secJo; t2.floor_area_min = joToFloorAreaMin(secJo); changed.push("floor_area"); }
    }
    if (secAreaOnly) { t2.room_jo_min = secAreaOnly.jo; t2.floor_area_min = secAreaOnly.sqm ?? (secAreaOnly.jo != null ? joToFloorAreaMin(secAreaOnly.jo) : null); changed.push("floor_area"); }
    t2.line = tierLine(t2);
    tiers.push(t2);
  }
  return tiers;
}

function tierLine(t: ConditionTier): string {
  const bits = [
    t.floor_plans.length ? t.floor_plans.join("/") : null,
    t.room_jo_min != null ? `洋室${t.room_jo_min}帖以上` : null,
    t.rent_max != null ? `家賃〜${(t.rent_max / 10000).toFixed(1).replace(/\.0$/, "")}万` : null,
  ].filter(Boolean);
  return `${t.rank === 1 ? "第一" : "第二"}: ${bits.join("・") || "（段で変わる条件なし）"}`;
}

/** ブレイン・画面に出す1行（事実だけ・お客様への文ではない） */
export function conditionTiersLine(t: ConditionTiers | null): string {
  if (!t || !t.tiers.length) return "";
  const head = t.tiers.map((x) => x.line).join("／");
  const area = t.area?.plan ? `エリア: ${t.area.plan.summary.split("｜")[0]}${t.area.plan.extra ? `＋${(t.area.plan.extra.wards.map((w) => w.replace(/^大阪市/, "")).join("・")) || t.area.plan.extra.stations.join("・")}` : ""}` : "";
  const unsure = t.unsure.length ? `要確認: ${t.unsure.map((u) => `${ITEM_JA[u.item]}「${u.text}」`).join("・")}` : "";
  return [`条件の段 ${head}`, area, unsure].filter(Boolean).join("｜");
}
