// app/lib/pref-map.ts — お客様のこだわりの地図（項目ごとの必須・第一・第二・NG・要確認・強く言った・ゆるめる順）の正本（純関数・DB/LLM なし）
//
// 2026-12-09 作業員C（竹内さんの決定 12/09・設計知見 P1 f77f229c「物件検索の決め打ちは全部ブレインと連携する」・統括役の頼み）:
//   今は同じお客様の同じこだわりを、検索（condition-tiers の STRENGTH_WORDS）・判定（property-brain）・AIX（pickup-tiers-reason・equip-wish-pickup・
//   aix-sent-equipment）がそれぞれ別の決め打ちで読んでいる（30日: 保留なのにスタッフが送った物件 24行・うち築年数の超過 10行＝築年数を必須で見ていた）。
//   → 1つの地図をここに置き、全部が同じ地図を読む。答えはブレイン（出力の欄 pref_map）・決定論の読みは材料の1行（prefMapRuleItems）。
//
// ■ 置き場所: property_customers.condition_tiers.pref_map（jsonb の中・新しい列なし＝DDL・migrate-schema の変更なし）。
//   search_mode と同じ入れ物。段の作り直し（saveConditionTiersAfterWrite）は search_mode と同じく pref_map も残す（呼ぶ側で keepExtrasOf）。
// ■ 読み口（他の作業員が上に積む所）:
//   readPrefMap(customer)        … 保存された地図（形が違えば null）
//   prefItemOf(map, item)        … 1項目（無ければ null）
//   relaxOrderOf(map)            … ゆるめる順（relax_rank の小さい順・must/ng は入れない）
//   mergePrefMap(prev, items, o) … 合わせ方（項目ごとに新しい方・full のときは作り直し＝無い項目は消す）
//   acceptBrainPrefMap(raw, o)   … ブレインの欄の受け取り（根拠＝quote がお客様の字に無い・決定論の must/ng と食い違う → 要確認に下げて記録）
//   prefMapLine(map)             … ブレイン・AIX のブレインに渡す1行
// ■ スイッチ: 作り手は PREF_MAP_BRAIN（既定 off・pref-map-brain.ts）。使う側は各自のスイッチ（PREF_MAP_TIERS・PREF_MAP_JUDGE・PREF_MAP_AIX 等）で off から。
//   ここは純関数だけ＝スイッチを読まない（呼ぶ側が決める）。
import type { CondItem, CondPart, Strength } from "./condition-tiers";

/** 地図の項目（条件の段の項目＋通勤・ペット・その他のこだわり） */
export type PrefKey = CondItem | "commute" | "pet" | "other";
export const PREF_KEYS: ReadonlyArray<PrefKey> = ["area", "rent", "floor_plan", "floor_area", "building_age", "walk", "floor_level", "equipment", "move_in", "initial_cost", "commute", "pet", "other"];
export const PREF_KEY_JA: Record<PrefKey, string> = {
  area: "エリア", rent: "家賃", floor_plan: "間取り", floor_area: "広さ", building_age: "築年数", walk: "徒歩", floor_level: "階",
  equipment: "設備", move_in: "入居時期", initial_cost: "初期費用", commute: "通勤", pet: "ペット", other: "その他",
};
const STRENGTHS: ReadonlyArray<Strength> = ["must", "first", "second", "ng", "unsure"];
const STRENGTH_JA: Record<Strength, string> = { must: "必須", first: "第一", second: "第二", third: "第三", ng: "NG", unsure: "要確認" };

export type PrefItem = {
  item: PrefKey;
  strength: Strength;
  /** お客様が強く言った（「絶対」「どうしても」・何度も言った・理由つきで言った） */
  emphasis: boolean;
  /** ゆるめる順（1＝最初にゆるめてよい）。must・ng・ゆるめない物は null */
  relax_rank: number | null;
  /** お客様の字のまま（30字まで）。根拠 */
  quote: string;
  /** 値の短い書き方（「1LDK」「8万まで」「築20年まで」）。無くてよい */
  value?: string;
  /** どこから読んだか（form＝ヒアリングの答え／message＝発言／columns＝登録の列） */
  src: "form" | "message" | "columns";
  /** 発言の時刻（src=message の時・MM-DD HH:mm） */
  src_at?: string;
  /** 決めた時刻（ISO） */
  at: string;
  /** 根拠が無い・決定論の読みと食い違う等で、決めつけずに確かめる物 */
  needs_check?: boolean;
};

/** ブレインの答えと決定論の読みの食い違い（記録だけ・答えは変えない。直近 DISAGREE_MAX 件） */
export type PrefDisagree = { item: PrefKey; brain: Strength; rule: Strength | null; why: string; at: string; conv: string };

export type PrefMap = { v: 1; at: string; conv: string; items: PrefItem[]; disagree: PrefDisagree[] };

export const QUOTE_MAX = 30;
export const DISAGREE_MAX = 20;

const isKey = (x: unknown): x is PrefKey => typeof x === "string" && (PREF_KEYS as ReadonlyArray<string>).includes(x);
const isStrength = (x: unknown): x is Strength => typeof x === "string" && (STRENGTHS as ReadonlyArray<string>).includes(x);

function itemOf(x: unknown): PrefItem | null {
  const o = (x ?? null) as Record<string, unknown> | null;
  if (!o || !isKey(o.item) || !isStrength(o.strength)) return null;
  const rr = Number(o.relax_rank);
  return {
    item: o.item, strength: o.strength, emphasis: o.emphasis === true,
    relax_rank: o.strength === "must" || o.strength === "ng" || !Number.isFinite(rr) || rr < 1 ? null : Math.round(rr),
    quote: String(o.quote ?? "").slice(0, QUOTE_MAX),
    ...(o.value != null && String(o.value).trim() ? { value: String(o.value).slice(0, 40) } : {}),
    src: o.src === "form" || o.src === "columns" ? o.src : "message",
    ...(typeof o.src_at === "string" && o.src_at ? { src_at: o.src_at.slice(0, 16) } : {}),
    at: typeof o.at === "string" ? o.at : "",
    ...(o.needs_check === true ? { needs_check: true } : {}),
  };
}

/** 保存された地図を読む（condition_tiers.pref_map・形が違えば null） */
export function readPrefMap(customer: { condition_tiers?: unknown } | null | undefined): PrefMap | null {
  const ct = customer?.condition_tiers;
  const pm = ct && typeof ct === "object" ? (ct as Record<string, unknown>).pref_map : null;
  if (!pm || typeof pm !== "object") return null;
  const o = pm as Record<string, unknown>;
  if (o.v !== 1 || !Array.isArray(o.items)) return null;
  const items = o.items.map(itemOf).filter((x): x is PrefItem => !!x);
  const disagree = (Array.isArray(o.disagree) ? o.disagree : []).filter((d): d is PrefDisagree => !!d && isKey((d as PrefDisagree).item)).slice(-DISAGREE_MAX);
  return { v: 1, at: String(o.at ?? ""), conv: String(o.conv ?? ""), items, disagree };
}

export function prefItemOf(map: PrefMap | null | undefined, item: PrefKey): PrefItem | null {
  return map?.items.find((x) => x.item === item) ?? null;
}

/** ゆるめる順（relax_rank の小さい順・同じ順位は項目の並び。must・ng・要確認・順位なしは入れない） */
export function relaxOrderOf(map: PrefMap | null | undefined): PrefKey[] {
  if (!map) return [];
  return map.items
    .filter((x) => x.relax_rank != null && x.strength !== "must" && x.strength !== "ng" && !x.needs_check)
    .sort((a, b) => (a.relax_rank! - b.relax_rank!) || (PREF_KEYS.indexOf(a.item) - PREF_KEYS.indexOf(b.item)))
    .map((x) => x.item);
}

/**
 * 合わせ方: 項目ごとに新しい方（at の新しい方。同じ時刻は後から来た方）。
 *   full=true（戦略の層の作り直し・地図が無い時の初めての作り）は、新しい items に無い項目を消す。full=false（番ごとの更新）は残す。
 *   disagree は足して直近 DISAGREE_MAX 件。
 */
export function mergePrefMap(
  prev: PrefMap | null | undefined,
  items: ReadonlyArray<PrefItem>,
  o: { at: string; conv: string; full?: boolean; disagree?: ReadonlyArray<PrefDisagree> },
): PrefMap {
  const by = new Map<PrefKey, PrefItem>();
  if (prev && !o.full) for (const x of prev.items) by.set(x.item, x);
  for (const x of items) {
    const old = by.get(x.item);
    const xa = x.at || o.at;
    if (!old || !old.at || xa >= old.at) by.set(x.item, { ...x, at: xa });
  }
  const sorted = [...by.values()].sort((a, b) => PREF_KEYS.indexOf(a.item) - PREF_KEYS.indexOf(b.item));
  return { v: 1, at: o.at, conv: o.conv.slice(0, 8), items: sorted, disagree: [...(prev?.disagree ?? []), ...(o.disagree ?? [])].slice(-DISAGREE_MAX) };
}

/** 2つの地図が同じか（時刻を除いて） */
export function samePrefMap(a: PrefMap | null | undefined, b: PrefMap | null | undefined): boolean {
  const strip = (m: PrefMap | null | undefined) => (m ? JSON.stringify([...m.items].sort((a, b) => PREF_KEYS.indexOf(a.item) - PREF_KEYS.indexOf(b.item)).map((x) => ({ ...x, at: "" }))) : "");
  return strip(a) === strip(b) && (a?.disagree.length ?? 0) === (b?.disagree.length ?? 0);
}

/** 決定論の読み（condition-tiers の parts）を、項目ごとの強さにまとめる（材料の1行と食い違いの比べに使う）。
 *  同じ項目に強さが2つ以上ある時は、強い方（ng > must > unsure > first > second）を代表にし、全部を texts に残す */
export type RuleItem = { item: PrefKey; strength: Strength; texts: string[] };
// 2026-12-28 統括役（#2024 ③ の型の追いつき）: third（お客様が「第三希望」と書いた段）は第二より弱い＝一番下。third の部品は SECOND_PREF_CUSTOMER_ONLY の時だけ作られる（off は今まで通り）
const RANK: Record<Strength, number> = { ng: 5, must: 4, unsure: 3, first: 2, second: 1, third: 0 };
export function prefMapRuleItems(parts: ReadonlyArray<Pick<CondPart, "item" | "strength" | "text">> | null | undefined): RuleItem[] {
  const by = new Map<PrefKey, RuleItem>();
  for (const p of parts ?? []) {
    if (!isKey(p.item)) continue;
    const cur = by.get(p.item);
    const t = String(p.text ?? "").slice(0, QUOTE_MAX);
    if (!cur) { by.set(p.item, { item: p.item, strength: p.strength, texts: t ? [t] : [] }); continue; }
    // 2026-12-10 作業員L2（本番の地図で確かめ・8b5d58d4 等）: 強さが上がった時に前の字を残すと「設備=NG「独立洗面台」」（希望の字に NG の強さ）になる
    //   （希望の欄と NG の欄が同じ項目に入る）。強さが上がった時はその字を先頭に置く（quote＝先頭の字が強さと食い違わない・弱い字も後ろに残す）
    if (RANK[p.strength] > RANK[cur.strength]) { cur.strength = p.strength; if (t) cur.texts = [t, ...cur.texts.filter((x) => x !== t)].slice(0, 3); continue; }
    if (t && !cur.texts.includes(t) && cur.texts.length < 3) cur.texts.push(t);
  }
  return [...by.values()].sort((a, b) => PREF_KEYS.indexOf(a.item) - PREF_KEYS.indexOf(b.item));
}

/** 字の比べ（空白・句読点・全角半角の差を消す） */
export function normQuote(s: string): string {
  return String(s ?? "").normalize("NFKC").replace(/[\s、。，．,.!！?？・「」『』（）()〜~ー－-]/g, "").toLowerCase();
}

/**
 * ブレインの欄（pref_map: [{item, strength, emphasis, relax_rank, quote, value}]）の受け取り。
 *   ① 形の違う行は捨てる ② quote がお客様の字（customerTexts・フォームの答えを含む）に無い → needs_check（根拠なし）
 *   ③ 決定論の読みが must/ng なのにブレインが first/second（ゆるめてよい側）にした → needs_check と食い違いの記録
 *      逆（決定論が first/second・ブレインが must/ng）は記録だけ（ブレインが「強く言った」を読んだ形・答えは変えない）
 */
export function acceptBrainPrefMap(
  raw: unknown,
  o: { customerTexts: ReadonlyArray<string>; rule: ReadonlyArray<RuleItem>; at: string; conv: string },
): { items: PrefItem[]; disagree: PrefDisagree[] } | null {
  const arr = Array.isArray(raw) ? raw : Array.isArray((raw as { items?: unknown } | null)?.items) ? (raw as { items: unknown[] }).items : null;
  if (!arr) return null;
  const hay = normQuote(o.customerTexts.join("\n"));
  const items: PrefItem[] = [];
  const disagree: PrefDisagree[] = [];
  const seen = new Set<PrefKey>();
  for (const r of arr) {
    const x = itemOf({ ...(r as object), at: o.at });
    if (!x || seen.has(x.item)) continue;
    seen.add(x.item);
    const q = normQuote(x.quote);
    if (!q || !hay.includes(q)) x.needs_check = true;
    const rule = o.rule.find((y) => y.item === x.item) ?? null;
    if (rule && rule.strength !== x.strength) {
      const loosen = (rule.strength === "must" || rule.strength === "ng") && (x.strength === "first" || x.strength === "second");
      if (loosen) x.needs_check = true;
      disagree.push({ item: x.item, brain: x.strength, rule: rule.strength, why: loosen ? "決定論は必須/NG・ブレインはゆるめてよい側（要確認に下げた）" : "強さの読みが違う（記録だけ）", at: o.at, conv: o.conv.slice(0, 8) });
    }
    items.push(x);
  }
  return { items, disagree };
}

/** ブレイン・AIX のブレインに渡す1行（事実だけ・お客様への文ではない）。地図が無ければ "" */
export function prefMapLine(map: PrefMap | null | undefined, max = 8): string {
  if (!map || !map.items.length) return "";
  const xs = map.items.slice(0, max).map((x) => {
    const tag = `${STRENGTH_JA[x.strength]}${x.emphasis ? "・強く言った" : ""}${x.relax_rank != null ? `・ゆるめる順${x.relax_rank}` : ""}${x.needs_check ? "・要確認" : ""}`;
    return `${PREF_KEY_JA[x.item]}=${tag}${x.value ? `(${x.value})` : ""}${x.quote ? `「${x.quote}」` : ""}`;
  });
  return `こだわりの地図: ${xs.join("／")}`;
}

/** 決定論の読みの1行（ブレインの材料・地図を作る前の手がかり）。無ければ "" */
export function prefRuleLine(rule: ReadonlyArray<RuleItem>): string {
  if (!rule.length) return "";
  return `強さの決め打ちの読み（言葉の表で読んだ手がかり・答えではない）: ${rule.map((r) => `${PREF_KEY_JA[r.item]}=${STRENGTH_JA[r.strength]}${r.texts[0] ? `「${r.texts[0]}」` : ""}`).join("／")}`;
}

/** condition_tiers を書き直す時に残す欄（search_mode・pref_map）。段の作り直しが消さないように */
export function keepExtrasOf(ct: unknown): Record<string, unknown> {
  if (!ct || typeof ct !== "object") return {};
  const o = ct as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (o.search_mode && typeof o.search_mode === "object") out.search_mode = o.search_mode;
  if (o.pref_map && typeof o.pref_map === "object") out.pref_map = o.pref_map;
  // 2026-12-27 統括役（SECOND_PREF_CHILD）: 第二希望の行の印（項目ごとの状態と根拠・second-pref-child.ts）も段の作り直しで消さない
  if (o.second_pref && typeof o.second_pref === "object") out.second_pref = o.second_pref;
  return out;
}
