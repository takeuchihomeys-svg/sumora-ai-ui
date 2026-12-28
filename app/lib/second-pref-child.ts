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
import { SECOND_PREF_LABEL, THIRD_PREF_LABEL } from "./second-pref-view";
export { SECOND_PREF_LABEL, FIRST_PREF_LABEL, THIRD_PREF_LABEL } from "./second-pref-view";
// 2026-12-28 作業員W1（#2024 ②③・竹内さん 12/28 14時台「サーバー側至急やっていって」・KB 442c1650／b85c5702／493462d9）:
//   ② 「第二希望」と書いた人だけ（not_stated）をやめ、印 customer_only の第二の段は全部行にする（沿線の駅・〜も検討可・〜でも可・〜でも大丈夫・2つの額）。
//      値は段の値（段が替えた項目）・替えていない項目は第一と同じ。根拠はお客様の幅の言葉のまま
//   ③ お客様が「第三希望」と書いた段3も同じ形で子の行「○○（第三希望）」にする（profile_label 第三希望・親は第一希望の行・印 meta.rank 3）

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
  // 2026-12-28 作業員W1（#2024・統括役 12/28 15時台）: 追加条件も第一と同じ（same_as_first）で写す＝子の行の追加条件が空にならない。
  //   ただし親に書き添えた「第二希望（第三希望）を「…」として分けました」の行は写さない（parentValueOf で外してから写す・比べる）
  "additional_conditions",
] as const;
export type SecondPrefColumn = (typeof SECOND_PREF_COLUMNS)[number];
/** 第二希望でエリアを言った時は写さない列（第一希望のエリアの書き添え・町名・探し方＝第一希望の場所の事） */
export const AREA_LINKED_COLUMNS: ReadonlyArray<SecondPrefColumn> = ["area_mode", "town_names", "area_normalized", "desired_area_note", "desired_area_note_fp"];

/** 親に書き添える1行（secondPrefNoteLine）の形: 「[12/28 15:21|auto] 第二希望を「○○（第二希望）」として分けました…」（第三希望も同じ） */
const PREF_NOTE_LINE = /^\s*\[[^\]\n]*\|auto\]\s*(第二希望|第三希望)を「[^」\n]*」として分けました/;
/** 追加条件から、子の行を分けた書き添えの行を外す（外す行が無ければそのまま・全部外れたら null） */
export function withoutPrefNoteLines(text: string): string | null {
  const lines = text.split(/\r?\n/);
  const kept = lines.filter((l) => !PREF_NOTE_LINE.test(l));
  if (kept.length === lines.length) return text;
  return kept.join("\n").trim() || null;
}
/** 子の行へ写す第一希望の値（追加条件だけは分けた書き添えの行を外す・ほかの列はそのまま） */
export function parentValueOf(parent: Partial<Record<SecondPrefColumn, unknown>> | null | undefined, col: SecondPrefColumn): unknown {
  const v = parent?.[col] ?? null;
  return col === "additional_conditions" && typeof v === "string" ? withoutPrefNoteLines(v) : v;
}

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
  /** 2026-12-28: 段（3＝第三希望の行・無い時は第二希望の行＝12/27 の形のまま） */
  rank?: 3;
};
export type SecondPrefParent = {
  id: string; customer_name: string | null; status: string | null; account: string | null; assignee: string | null;
  parent_customer_id?: string | null; profile_label?: string | null;
} & Partial<Record<SecondPrefColumn, unknown>>;
export type SecondPrefPlan = { fields: Record<string, unknown>; meta: SecondPrefMeta };
export type SecondPrefSkip = { skip: "no_second" | "not_parent" | "relax_only" | "no_rule" | "not_stated" };

/** 段の中の「お客様が言った第二希望」の段（印 customer_only・origin customer の時だけ） */
export function customerSecondTierOf(t: ConditionTiers | null | undefined): ConditionTier | null {
  return customerTierOf(t, 2);
}
/** 2026-12-28 #2024 ③: 段 rank（2＝第二・3＝第三）の「お客様が言った」段（印 customer_only・origin customer の時だけ） */
export function customerTierOf(t: ConditionTiers | null | undefined, rank: 2 | 3): ConditionTier | null {
  if (!t || t.second_rule !== "customer_only" || !Array.isArray(t.tiers)) return null;
  const tx = t.tiers.find((x) => x.rank === rank);
  return tx && tx.origin === "customer" ? tx : null;
}

const ITEM_COLUMN: Partial<Record<CondItem, SecondPrefColumn>> = {
  floor_plan: "floor_plan", floor_area: "floor_area_min", rent: "rent_max", area: "desired_area",
  walk: "walk_minutes", building_age: "building_age", initial_cost: "initial_cost_limit", move_in: "move_in_time",
};
const SECOND_AREA_TAIL_RE = /(?:も|でも)?\s*検討(?:可|可能|でき|OK|ok)[^、。]*$|(?:も|でも)\s*(?:可|OK|ok|大丈夫)(?:です)?$/;
const clean = (s: string) => s.replace(SECOND_AREA_TAIL_RE, "").replace(/[、,。\s]+$/, "").trim();

/** 段の言葉（その項目の第二・第三の部品の字） */
function tierPartsOf(t: ConditionTiers, item: CondItem, strength: "second" | "third"): CondPart[] {
  return (t.parts ?? []).filter((p) => p.item === item && p.strength === strength);
}

/**
 * 子の行の計画（純関数）。お客様が言った第二希望が無い・親でない・「条件を1つ変えた物も」だけ（具体の値が無い＝広げて検索で補う）の時は skip。
 *   値: 第二の段が替えた項目はその値（stated・根拠はお客様の言葉）・替えていない項目は第一希望の今の値（same_as_first・根拠は第二希望の言葉）
 */
export function planSecondPrefChild(parent: SecondPrefParent, t: ConditionTiers | null | undefined, nowIso: string): SecondPrefPlan | SecondPrefSkip {
  return planPrefChild(parent, t, nowIso, 2);
}
/** 2026-12-28 #2024 ③: 第三希望の行の計画（お客様が「第三希望」と書いた段3だけ・形は第二希望の行と同じ） */
export function planThirdPrefChild(parent: SecondPrefParent, t: ConditionTiers | null | undefined, nowIso: string): SecondPrefPlan | SecondPrefSkip {
  return planPrefChild(parent, t, nowIso, 3);
}
/** 段 rank（2・3）の子の行の計画（純関数） */
export function planPrefChild(parent: SecondPrefParent, t: ConditionTiers | null | undefined, nowIso: string, rank: 2 | 3): SecondPrefPlan | SecondPrefSkip {
  if (!parent || parent.parent_customer_id) return { skip: "not_parent" };
  if (!t || t.second_rule !== "customer_only") return { skip: "no_rule" };
  const t2 = customerTierOf(t, rank);
  if (!t2) return { skip: "no_second" };
  const label = rank === 3 ? THIRD_PREF_LABEL : SECOND_PREF_LABEL;
  const strength: "second" | "third" = rank === 3 ? "third" : "second";
  // 2026-12-27 統括役は「第二希望」と書いた人（said）だけ作った（not_stated）→ 2026-12-28 作業員W1（#2024 ②・竹内さん 12/28 KB 442c1650・493462d9）:
  //   印 customer_only の第二の段（お客様の言葉だけで作った段＝origin customer）は全部行にする。幅の言葉（〜も検討可・〜でも可・〜でも大丈夫）・2つの額・沿線の駅（12/09）も
  //   値は段の値（段が替えた項目だけ）・段が替えていない項目は第一希望と同じ（same_as_first）
  const said = t2.said ?? [];
  const stated = new Map<SecondPrefColumn, { value: unknown; quote: string | null }>();
  const unknown = new Map<SecondPrefColumn, string>();
  /** 根拠（お客様の言葉そのもの・幅の言葉もそのまま） */
  const words: string[] = [];
  const quoteOf = (item: CondItem) => said.find((x) => x.item === item)?.text ?? tierPartsOf(t, item, strength)[0]?.text ?? null;
  const take = (col: SecondPrefColumn, value: unknown, quote: string | null) => { stated.set(col, { value, quote }); if (quote) words.push(quote); };
  if (t2.changed.includes("floor_plan") && t2.floor_plans.length) take("floor_plan", t2.floor_plans.join("・"), quoteOf("floor_plan"));
  if (t2.changed.includes("floor_area") && t2.floor_area_min != null) take("floor_area_min", t2.floor_area_min, quoteOf("floor_area") ?? quoteOf("floor_plan"));
  if (t2.changed.includes("rent") && t2.rent_max != null) {
    take("rent_max", t2.rent_max, quoteOf("rent") ?? (t.parts ?? []).find((p) => p.item === "rent" && p.norm?.yenMax === t2.rent_max)?.text ?? null);
  }
  if (t2.changed.includes("area")) {
    const exp = said.filter((x) => x.item === "area").map((x) => x.text);
    const add = (t2.area_add ?? []).map(clean).filter(Boolean);
    const placed = t2.area?.added ? [...t2.area.added.stations, ...t2.area.added.wards] : [];
    // 沿線の駅（12/09・area-second-tier の from line）の根拠＝お客様がエリアに書いた言葉（駅と沿線）
    const lineWords = t2.area?.from === "line" && t.area?.raw ? [t.area.raw] : [];
    words.push(...exp, ...(t2.area_add ?? []), ...lineWords);
    if (t2.hold) unknown.set("desired_area", t2.hold);
    else {
      const value = exp.length ? exp.join("・") : add.length ? add.join("・") : placed.length ? placed.join("・") : null;
      if (value) stated.set("desired_area", { value, quote: exp[0] ?? (t2.area_add ?? [])[0] ?? lineWords[0] ?? t2.area?.why ?? null });
      else unknown.set("desired_area", `${label}の場所が読めない`);
    }
  }
  // 段で値を持たない項目（駅徒歩・築年数・初期費用・入居時期）は、お客様が「第二希望」（第三希望）と書いた部品の値
  for (const s of said) {
    const col = ITEM_COLUMN[s.item];
    if (!col || stated.has(col) || unknown.has(col) || ["floor_plan", "floor_area", "rent", "area"].includes(s.item)) {
      if (!col && !["floor_plan", "floor_area", "rent", "area"].includes(s.item)) unknown.set("preferences", `${label}の${s.item === "equipment" ? "設備" : s.item === "floor_level" ? "階" : "言葉"}「${s.text}」は欄に入れられない（要確認）`);
      continue;
    }
    const p = (t.parts ?? []).find((x) => x.item === s.item && x.explicit && x.strength === strength && x.text === s.text);
    const n = p?.norm;
    const v = s.item === "walk" ? n?.minutes : s.item === "building_age" ? n?.years : s.item === "initial_cost" ? n?.yenMax : s.item === "move_in" ? s.text : undefined;
    if (v == null) unknown.set(col, `${label}の「${s.text}」が読めない`);
    else stated.set(col, { value: v, quote: s.text });
  }
  if (!stated.size && !unknown.size) return { skip: t2.relax ? "relax_only" : "no_second" };
  // 根拠: お客様が書いた言葉（「第二希望」と書いた言葉・幅の言葉・沿線を書いた言葉）
  const evidence = [...new Set([...said.map((x) => x.text), ...words, ...[...stated.values()].map((x) => x.quote).filter((x): x is string => !!x)])];
  const evidenceLine = evidence.length ? `お客様の${label}の言葉「${evidence.join("／").slice(0, 80)}」はこの項目に触れていない＝第一希望と同じ` : `${label}の言葉はこの項目に触れていない＝第一希望と同じ`;
  const areaStated = stated.has("desired_area") || unknown.has("desired_area");
  const items: Partial<Record<SecondPrefColumn, SecondPrefItem>> = {};
  const fields: Record<string, unknown> = {
    customer_name: secondaryProfileName(parent.customer_name, label),
    profile_label: label,
    parent_customer_id: parent.id,
    status: parent.status ?? "hot",
    account: parent.account ?? null,
    assignee: parent.assignee ?? null,
  };
  for (const col of SECOND_PREF_COLUMNS) {
    const st = stated.get(col);
    if (st) { fields[col] = st.value; items[col] = { state: "stated", quote: st.quote, src: "read", value: st.value }; continue; }
    if (unknown.has(col)) { const v = col === "desired_area" ? (said.find((x) => x.item === "area")?.text ?? null) : parentValueOf(parent, col); fields[col] = v; items[col] = { state: "unknown", quote: unknown.get(col) ?? null, src: "read", value: v }; continue; }
    if (areaStated && AREA_LINKED_COLUMNS.includes(col)) { fields[col] = null; items[col] = { state: "stated", quote: `${label}の場所を言った（第一希望の場所の書き添えは写さない）`, src: "read", value: null }; continue; }
    // 第三希望の行も第一希望の今の値（第二希望の行の値ではない・parent＝第一希望の行）
    const v = parentValueOf(parent, col);
    fields[col] = v;
    items[col] = { state: "same_as_first", quote: evidenceLine, src: "read", value: v };
  }
  const hold = unknown.size ? [...unknown.values()].join("／") : null;
  return { fields, meta: { v: 1, src: "read", parent_id: parent.id, made_at: nowIso, synced_at: nowIso, evidence, items, hold, ...(rank === 3 ? { rank: 3 as const } : {}) } };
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
    if (next && next.state === "same_as_first" && it.state === "stated") { const v = parent ? parentValueOf(parent, col) : it.value; update[col] = v; items[col] = { ...next, value: v }; metaChanged = true; continue; }
    // ② 第一希望に合わせる
    if (it.state === "same_as_first" && parent && !sameVal(parentValueOf(parent, col), it.value)) { const v = parentValueOf(parent, col); update[col] = v; items[col] = { ...it, value: v }; metaChanged = true; }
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

/**
 * 子の行がある時の親の段: 第二・第三の段を外す（第二希望・第三希望は子の行で探す＝同じ人で第二・第三へ進まない）。
 *   2026-12-28 #2024 ③: thirdId＝第三希望の行の id（ある時だけ third_pref_child_id を付ける）・第三希望の行だけの人は childId が null
 */
export function parentTiersWithoutSecond<T extends { tiers?: unknown }>(t: T, childId: string | null, thirdId?: string | null): T & { second_state: "child"; second_pref_child_id: string | null; third_pref_child_id?: string } {
  const tiers = Array.isArray(t.tiers) ? (t.tiers as Array<{ rank?: number }>).filter((x) => x.rank === 1) : t.tiers;
  return { ...t, tiers, second_state: "child", second_pref_child_id: childId, ...(thirdId ? { third_pref_child_id: thirdId } : {}) } as T & { second_state: "child"; second_pref_child_id: string | null; third_pref_child_id?: string };
}

/** 子の行の名札（印 meta.rank 3＝第三希望・無い時は第二希望） */
export function prefLabelOfMeta(meta: Pick<SecondPrefMeta, "rank"> | null | undefined): string {
  return meta?.rank === 3 ? THIRD_PREF_LABEL : SECOND_PREF_LABEL;
}
/** 親の追加条件の帯に出す1行（物置の前例と同じ形） */
export function secondPrefNoteLine(stamp: string, childName: string, meta: SecondPrefMeta): string {
  const said = Object.entries(meta.items).filter(([k, v]) => v?.state === "stated" && v.src === "read" && v.value != null && !AREA_LINKED_COLUMNS.includes(k as SecondPrefColumn)).map(([k, v]) => `${COLUMN_JA[k as SecondPrefColumn] ?? k} ${String(v!.value).slice(0, 20)}`);
  return `[${stamp}|auto] ${prefLabelOfMeta(meta)}を「${childName}」として分けました${said.length ? `（${said.join("・")}）` : ""}${meta.hold ? `・要確認: ${meta.hold}` : ""}`;
}
export const COLUMN_JA: Partial<Record<SecondPrefColumn, string>> = {
  desired_area: "エリア", floor_plan: "間取り", rent_max: "家賃の上限", rent_min: "家賃の下限", floor_area_min: "広さ", floor_area_max: "広さの上限", floor_min: "階",
  walk_minutes: "駅徒歩", building_age: "築年数", initial_cost_limit: "初期費用", move_in_time: "入居時期", commute_station: "通勤の駅", commute_minutes: "通勤の分",
  pet: "ペット", preferences: "こだわり", ng_points: "NG", other_requests: "その他", structure_types: "構造", occupants: "人数",
  additional_conditions: "追加条件",
};
