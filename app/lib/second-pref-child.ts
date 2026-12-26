// app/lib/second-pref-child.ts — お客様が言った第二希望を子の行「○○（第二希望）」にする計画（純関数・2026-12-27 統括役）
//
// 竹内さんの決め（12/27 0〜1時台）:
//   - 第二希望はお客様にちゃんとある時だけ入れる（前後1駅・家賃の上げは広げて検索で補う）— KB a4fa6861
//   - 拡張では第二希望を独立した項目にする（第一希望の中に入れない・第一希望に従属させない）「○○さん（第一希望）」「○○さん（第二希望）」— KB 05e032a2
//   - 第二希望の条件も第一希望と同じ項目を全部持って埋める — KB 493462d9
//   - 拡張の AIX は AIX（選択）＝選んだ項目だけ・AIX（自動）＝自動の動き — KB 0d3f4fd4
// 入れ物: 10/06 の物置の前例（KB 621bb098・secondary-profile.ts）と同じ子の行（parent_customer_id＝第一希望の行・profile_label「第二希望」・
//   名前「○○（第二希望）」・会話と LINE は親の物を使う）。新しい列は足さない。
// 項目ごとの状態（Cursor の指示書 第4版の3状態に合わせる）:
//   stated＝お客様が第二希望で言った（quote＝その言葉）／same_as_first＝第二希望の言葉はこの項目に触れていない＝第一希望と同じ
//   （quote＝第二希望の言葉そのもの＝「この項目は言っていない」の根拠・値は第一希望の今の値・第一希望が変われば合わせる）／
//   unknown＝第二希望で言ったが読めない（hold＝探さない・第一希望の値で代わりに探さない）
// スタッフが子の行の欄を直したら、その欄は stated（src manual）になり、第一希望に合わせるのをやめる（syncSecondPrefChild）。
import type { ConditionTiers, ConditionTier, CondItem, CondPart } from "./condition-tiers";
import { secondaryProfileName } from "./secondary-profile";
import { stagedOnGlobal } from "./staged-global";
import { SECOND_PREF_LABEL } from "./second-pref-view";
export { SECOND_PREF_LABEL, FIRST_PREF_LABEL } from "./second-pref-view";

type Env = Record<string, string | undefined>;

/** スイッチ SECOND_PREF_CHILD（既定 off）。SECOND_PREF_CUSTOMER_ONLY と一緒に on にする（段の印 customer_only の無い段からは子を作らない） */
export function secondPrefChildOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("SECOND_PREF_CHILD", env);
}

/** 子の行が第一希望から持つ条件の列（検索に効く物・本番の列 12/27 で確かめた） */
export const SECOND_PREF_COLUMNS = [
  "desired_area", "floor_plan", "rent_max", "rent_min", "rent_max_includes_mgmt", "floor_area_min", "floor_area_max", "floor_min",
  "walk_minutes", "building_age", "initial_cost_limit", "move_in_time", "commute_station", "commute_minutes", "commute_mode",
  "pet", "preferences", "ng_points", "other_requests", "structure_types", "occupants", "requirement_strength",
  "exclusion_areas", "adjacent_ok", "area_mode", "town_names", "area_normalized", "desired_area_note", "desired_area_note_fp",
  "rp_update_days", "itandi_update_days",
] as const;
export type SecondPrefColumn = (typeof SECOND_PREF_COLUMNS)[number];
/** 第二希望でエリアを言った時は写さない列（第一希望のエリアの書き添え・町名・探し方＝第一希望の場所の事） */
export const AREA_LINKED_COLUMNS: ReadonlyArray<SecondPrefColumn> = ["area_mode", "town_names", "area_normalized", "desired_area_note", "desired_area_note_fp"];

export type SecondPrefState = "stated" | "same_as_first" | "unknown";
export type SecondPrefItem = { state: SecondPrefState; quote: string | null; src: "read" | "manual"; value: unknown };
export type SecondPrefMeta = {
  v: 1;
  src: "read" | "manual";
  parent_id: string;
  made_at: string;
  synced_at: string;
  /** お客様の第二希望の言葉（根拠） */
  evidence: string[];
  items: Partial<Record<SecondPrefColumn, SecondPrefItem>>;
  /** 探さない理由（読めない第二希望の場所 等）。null＝探してよい */
  hold: string | null;
};
export type SecondPrefParent = {
  id: string; customer_name: string | null; status: string | null; account: string | null; assignee: string | null;
  parent_customer_id?: string | null; profile_label?: string | null;
} & Partial<Record<SecondPrefColumn, unknown>>;
export type SecondPrefPlan = { fields: Record<string, unknown>; meta: SecondPrefMeta };
export type SecondPrefSkip = { skip: "no_second" | "not_parent" | "relax_only" | "no_rule" | "not_stated" };

/** 段の中の「お客様が言った第二希望」の段（印 customer_only・origin customer の時だけ） */
export function customerSecondTierOf(t: ConditionTiers | null | undefined): ConditionTier | null {
  if (!t || t.second_rule !== "customer_only" || !Array.isArray(t.tiers)) return null;
  const t2 = t.tiers.find((x) => x.rank === 2);
  return t2 && t2.origin === "customer" ? t2 : null;
}

const ITEM_COLUMN: Partial<Record<CondItem, SecondPrefColumn>> = {
  floor_plan: "floor_plan", floor_area: "floor_area_min", rent: "rent_max", area: "desired_area",
  walk: "walk_minutes", building_age: "building_age", initial_cost: "initial_cost_limit", move_in: "move_in_time",
};
const SECOND_AREA_TAIL_RE = /(?:も|でも)?\s*検討(?:可|可能|でき|OK|ok)[^、。]*$|(?:も|でも)\s*(?:可|OK|ok|大丈夫)(?:です)?$/;
const clean = (s: string) => s.replace(SECOND_AREA_TAIL_RE, "").replace(/[、,。\s]+$/, "").trim();

/** 第二の段の言葉（その項目の第二の部品の字） */
function secondPartsOf(t: ConditionTiers, item: CondItem): CondPart[] {
  return (t.parts ?? []).filter((p) => p.item === item && p.strength === "second");
}

/**
 * 子の行の計画（純関数）。お客様が言った第二希望が無い・親でない・「条件を1つ変えた物も」だけ（具体の値が無い＝広げて検索で補う）の時は skip。
 *   値: お客様が第二希望で言った項目はその値（stated）・言っていない項目は第一希望の今の値（same_as_first・根拠は第二希望の言葉）
 */
export function planSecondPrefChild(parent: SecondPrefParent, t: ConditionTiers | null | undefined, nowIso: string): SecondPrefPlan | SecondPrefSkip {
  if (!parent || parent.parent_customer_id) return { skip: "not_parent" };
  if (!t || t.second_rule !== "customer_only") return { skip: "no_rule" };
  const t2 = customerSecondTierOf(t);
  if (!t2) return { skip: "no_second" };
  // 2026-12-27 統括役（本番の読みだけの数え: 作る候補 12人のうち「第二希望」と書いたのは 2人・残り 10人は「〜でも大丈夫」「〜も検討可」の幅の言葉）:
  //   第二希望の行は、お客様が「第二希望」（第一・第二の順）と書いた時だけ作る（said）。幅の言葉は第一の広げて検索で補う＝別の行にしない
  //   （竹内さん 12/27「第二希望がない人は第二希望があると誤解させないようにする」「第二希望ちゃんとあればいれるかたち」KB a4fa6861）
  if (!(t2.said ?? []).length) return { skip: "not_stated" };
  const said = t2.said ?? [];
  const stated = new Map<SecondPrefColumn, { value: unknown; quote: string | null }>();
  const unknown = new Map<SecondPrefColumn, string>();
  const quoteOf = (item: CondItem) => said.find((x) => x.item === item)?.text ?? secondPartsOf(t, item)[0]?.text ?? null;
  // 2026-12-27 統括役: 値にするのはお客様が「第二希望」と書いた項目だけ（said）。同じ人の「〜でも可」の幅の言葉は第二希望の行に混ぜない（第一と同じ）
  const saidItems = new Set(said.map((x) => x.item));
  const saidSize = saidItems.has("floor_area") || said.some((x) => x.item === "floor_plan" && /[帖畳㎡]|平米|m2/i.test(x.text));
  // 間取りの値も「第二希望」と書いた字に出る物だけ（「1DKでも可」の幅の間取りを混ぜない・読めない時は段の間取りのまま）
  const saidPlanText = said.filter((x) => x.item === "floor_plan").map((x) => x.text.normalize("NFKC").toUpperCase()).join(" ");
  const saidPlans = t2.floor_plans.filter((x) => saidPlanText.includes(String(x).normalize("NFKC").toUpperCase()));
  if (t2.changed.includes("floor_plan") && t2.floor_plans.length && saidItems.has("floor_plan")) stated.set("floor_plan", { value: (saidPlans.length ? saidPlans : t2.floor_plans).join("・"), quote: quoteOf("floor_plan") });
  if (t2.changed.includes("floor_area") && t2.floor_area_min != null && saidSize) stated.set("floor_area_min", { value: t2.floor_area_min, quote: quoteOf("floor_area") });
  if (t2.changed.includes("rent") && t2.rent_max != null && saidItems.has("rent")) {
    const q = quoteOf("rent") ?? (t.parts ?? []).find((p) => p.item === "rent" && p.norm?.yenMax === t2.rent_max)?.text ?? null;
    stated.set("rent_max", { value: t2.rent_max, quote: q });
  }
  if (t2.changed.includes("area") && saidItems.has("area")) {
    const exp = said.filter((x) => x.item === "area").map((x) => x.text);
    const add = (t2.area_add ?? []).map(clean).filter(Boolean);
    const placed = t2.area?.added ? [...t2.area.added.stations, ...t2.area.added.wards] : [];
    if (t2.hold) unknown.set("desired_area", t2.hold);
    else {
      const value = exp.length ? exp.join("・") : add.length ? add.join("・") : placed.length ? placed.join("・") : null;
      if (value) stated.set("desired_area", { value, quote: exp[0] ?? (t2.area_add ?? [])[0] ?? t2.area?.why ?? null });
      else unknown.set("desired_area", "第二希望の場所が読めない");
    }
  }
  // 段で値を持たない項目（駅徒歩・築年数・初期費用・入居時期）は、お客様が「第二希望」と書いた部品の値
  for (const s of said) {
    const col = ITEM_COLUMN[s.item];
    if (!col || stated.has(col) || unknown.has(col) || ["floor_plan", "floor_area", "rent", "area"].includes(s.item)) {
      if (!col && !["floor_plan", "floor_area", "rent", "area"].includes(s.item)) unknown.set("preferences", `第二希望の${s.item === "equipment" ? "設備" : s.item === "floor_level" ? "階" : "言葉"}「${s.text}」は欄に入れられない（要確認）`);
      continue;
    }
    const p = (t.parts ?? []).find((x) => x.item === s.item && x.explicit && x.strength === "second" && x.text === s.text);
    const n = p?.norm;
    const v = s.item === "walk" ? n?.minutes : s.item === "building_age" ? n?.years : s.item === "initial_cost" ? n?.yenMax : s.item === "move_in" ? s.text : undefined;
    if (v == null) unknown.set(col, `第二希望の「${s.text}」が読めない`);
    else stated.set(col, { value: v, quote: s.text });
  }
  if (!stated.size && !unknown.size) return { skip: t2.relax ? "relax_only" : "no_second" };
  // 根拠も「第二希望」と書いた言葉だけ（幅の言葉の area_add は場所を第二希望と書いた時だけ）
  const evidence = [...new Set([...said.map((x) => x.text), ...(saidItems.has("area") ? (t2.area_add ?? []) : []), ...[...stated.values()].map((x) => x.quote).filter((x): x is string => !!x)])];
  const evidenceLine = evidence.length ? `お客様の第二希望の言葉「${evidence.join("／").slice(0, 80)}」はこの項目に触れていない＝第一希望と同じ` : "第二希望の言葉はこの項目に触れていない＝第一希望と同じ";
  const areaStated = stated.has("desired_area") || unknown.has("desired_area");
  const items: Partial<Record<SecondPrefColumn, SecondPrefItem>> = {};
  const fields: Record<string, unknown> = {
    customer_name: secondaryProfileName(parent.customer_name, SECOND_PREF_LABEL),
    profile_label: SECOND_PREF_LABEL,
    parent_customer_id: parent.id,
    status: parent.status ?? "hot",
    account: parent.account ?? null,
    assignee: parent.assignee ?? null,
  };
  for (const col of SECOND_PREF_COLUMNS) {
    const st = stated.get(col);
    if (st) { fields[col] = st.value; items[col] = { state: "stated", quote: st.quote, src: "read", value: st.value }; continue; }
    if (unknown.has(col)) { const v = col === "desired_area" ? (said.find((x) => x.item === "area")?.text ?? null) : (parent[col] ?? null); fields[col] = v; items[col] = { state: "unknown", quote: unknown.get(col) ?? null, src: "read", value: v }; continue; }
    if (areaStated && AREA_LINKED_COLUMNS.includes(col)) { fields[col] = null; items[col] = { state: "stated", quote: "第二希望の場所を言った（第一希望の場所の書き添えは写さない）", src: "read", value: null }; continue; }
    const v = parent[col] ?? null;
    fields[col] = v;
    items[col] = { state: "same_as_first", quote: evidenceLine, src: "read", value: v };
  }
  const hold = unknown.size ? [...unknown.values()].join("／") : null;
  return { fields, meta: { v: 1, src: "read", parent_id: parent.id, made_at: nowIso, synced_at: nowIso, evidence, items, hold } };
}

const sameVal = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** 子の行の condition_tiers から第二希望の印（meta）を読む */
export function secondPrefMetaOf(ct: unknown): SecondPrefMeta | null {
  const m = (ct as { second_pref?: unknown } | null)?.second_pref as SecondPrefMeta | undefined;
  return m && typeof m === "object" && m.v === 1 && m.items && typeof m.items === "object" ? m : null;
}

/**
 * 子の行を合わせる（純関数）:
 *   ① スタッフが直した欄（今の値が前に合わせた値と違う）＝stated（src manual）にして、以後は第一希望に合わせない
 *   ② same_as_first の欄＝第一希望の今の値に合わせる
 *   ③ お客様の新しい第二希望の言葉（plan）＝src read の欄だけ替える（スタッフが直した欄は触らない）
 *   変わる物が無ければ null
 */
export function syncSecondPrefChild(
  child: Partial<Record<SecondPrefColumn, unknown>>,
  meta: SecondPrefMeta,
  parent: SecondPrefParent | null,
  plan: SecondPrefPlan | null,
  nowIso: string,
): { update: Record<string, unknown>; meta: SecondPrefMeta } | null {
  const items: Partial<Record<SecondPrefColumn, SecondPrefItem>> = { ...meta.items };
  const update: Record<string, unknown> = {};
  let metaChanged = false;
  for (const col of SECOND_PREF_COLUMNS) {
    const it = items[col];
    if (!it) continue;
    // ① スタッフの直し
    if (it.src !== "manual" && !sameVal(child[col], it.value)) { items[col] = { state: "stated", quote: "スタッフが条件一覧で直した", src: "manual", value: child[col] ?? null }; metaChanged = true; continue; }
    if (it.src === "manual") continue;
    // ③ お客様の新しい第二希望の言葉
    const next = plan?.meta.items[col];
    if (next && next.state !== "same_as_first" && (!sameVal(next.value, it.value) || next.state !== it.state)) { update[col] = plan!.fields[col] ?? null; items[col] = next; metaChanged = true; continue; }
    if (next && next.state === "same_as_first" && it.state === "stated") { const v = parent ? parent[col] ?? null : it.value; update[col] = v; items[col] = { ...next, value: v }; metaChanged = true; continue; }
    // ② 第一希望に合わせる
    if (it.state === "same_as_first" && parent && !sameVal(parent[col], it.value)) { const v = parent[col] ?? null; update[col] = v; items[col] = { ...it, value: v }; metaChanged = true; }
  }
  // 第一希望の読みに第二希望が無くなった（plan が null）時も子は消さない・印も替えない（消すのは竹内さんの判断）
  const hold = plan ? plan.meta.hold : meta.hold;
  if (!Object.keys(update).length && !metaChanged && hold === meta.hold) return null;
  return { update, meta: { ...meta, items, hold, synced_at: nowIso, ...(plan ? { evidence: plan.meta.evidence } : {}) } };
}

/** 第二希望の状態（API が返す・スイッチ SECOND_PREF_CUSTOMER_ONLY の印がある段だけ。印が無い時は null＝今まで通り何も足さない） */
export type SecondState = "child" | "has" | "hold" | "none" | "empty" | "unknown";
export function secondStateOf(t: (ConditionTiers & { second_state?: string; stored_stale?: string }) | Record<string, unknown> | null | undefined, opts?: { on?: boolean; childId?: string | null }): SecondState | null {
  if (!opts?.on) return null;
  if (opts.childId) return "child";
  const x = t as (ConditionTiers & { second_state?: string; stored_stale?: string }) | null | undefined;
  if (!x || !Array.isArray(x.tiers)) return "unknown";
  if (x.second_state === "unknown") return "unknown";
  if (x.second_rule !== "customer_only") return "unknown";
  const t2 = x.tiers.find((y) => y.rank === 2);
  if (t2?.hold) return "hold";
  if (t2) return "has";
  if (x.second_none) return "none";
  return "empty";
}

/**
 * 第二希望の行そのものの段（純関数）: 第二の段は作らない（第二希望の行が第二希望そのもの・その中で第三へ進まない）。
 *   段は第二希望の行の欄だけで作る（呼ぶ側 condition-tiers-server が親の会話のフォーム・発言を読まない）
 */
export function secondPrefChildTiersOf<T extends ConditionTiers>(t: T | null, parentId: string): (T & { second_state: "self"; second_of: string }) | null {
  if (!t) return null;
  return { ...t, tiers: (t.tiers ?? []).filter((x) => x.rank === 1), second_state: "self", second_of: parentId };
}

/** 子の行がある時の親の段: 第二の段を外す（第二希望は子の行で探す＝同じ人で第二へ進まない） */
export function parentTiersWithoutSecond<T extends { tiers?: unknown }>(t: T, childId: string): T & { second_state: "child"; second_pref_child_id: string } {
  const tiers = Array.isArray(t.tiers) ? (t.tiers as Array<{ rank?: number }>).filter((x) => x.rank === 1) : t.tiers;
  return { ...t, tiers, second_state: "child", second_pref_child_id: childId } as T & { second_state: "child"; second_pref_child_id: string };
}

/** 親の追加条件の帯に出す1行（物置の前例と同じ形） */
export function secondPrefNoteLine(stamp: string, childName: string, meta: SecondPrefMeta): string {
  const said = Object.entries(meta.items).filter(([k, v]) => v?.state === "stated" && v.src === "read" && v.value != null && !AREA_LINKED_COLUMNS.includes(k as SecondPrefColumn)).map(([k, v]) => `${COLUMN_JA[k as SecondPrefColumn] ?? k} ${String(v!.value).slice(0, 20)}`);
  return `[${stamp}|auto] 第二希望を「${childName}」として分けました${said.length ? `（${said.join("・")}）` : ""}${meta.hold ? `・要確認: ${meta.hold}` : ""}`;
}
export const COLUMN_JA: Partial<Record<SecondPrefColumn, string>> = {
  desired_area: "エリア", floor_plan: "間取り", rent_max: "家賃の上限", rent_min: "家賃の下限", floor_area_min: "広さ", floor_area_max: "広さの上限", floor_min: "階",
  walk_minutes: "駅徒歩", building_age: "築年数", initial_cost_limit: "初期費用", move_in_time: "入居時期", commute_station: "通勤の駅", commute_minutes: "通勤の分",
  pet: "ペット", preferences: "こだわり", ng_points: "NG", other_requests: "その他", structure_types: "構造", occupants: "人数",
};
