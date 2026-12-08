// app/lib/condition-aix-stage.ts — 条件の欄ごとに「AIX ツールの採点・判断に入ったか（入った値）」の正本（純関数・DB/LLM なし）
//
// 2026-12-08 作業員C（竹内さんの決定 12/08「お客様の条件の欄は全部 AIX ツールの採点・判断に届かせる」P1・統括役の頼み）
//   欄の名前は L2 の条件の地図（app/lib/condition-map.ts）の15欄にそろえる。ここは6段の aix の段（葉の鍵 condition:match/field=<欄>/stage=aix）。
//   採点は property-brain.ts の judgeProperty（行は property_pickups.reason_codes に全部の札が入る・reasons_ja は一部だけなので数えるのは札）。
//   欄ごとに: 札の形（reason_codes の正規表現）・お客様の値を読む所・判定（通す／保留／外す）で効くか・採点に入る道が無い部分。
//   採点に入る道が無い（2026-12-08 のコードの読み）: 高層階・低層階／南以外の向き／「家賃のみ・管理費込み」の区別／階・設備・向きの第一・第二の段／
//   会話だけで言われて条件の欄（property_customers の列）に入っていない条件。
export type ConditionField =
  | "area_station" | "area_town" | "rent" | "floor_plan" | "floor_area" | "floor_level" | "building_age" | "walk"
  | "equipment" | "move_in" | "initial_cost" | "commute" | "preference" | "ng" | "tier";

export type AixStageRow = {
  field: ConditionField;
  /** その欄が採点に入った札（property_pickups.reason_codes） */
  codes: RegExp | null;
  /** お客様の値を読む所（property_customers の列・解析） */
  reads: string;
  /** 判定（hold・drop）に効く札があるか */
  verdict: boolean;
  /** 採点に入る道が無い部分（無ければ null） */
  gap: string | null;
};

export const AIX_STAGE_TABLE: readonly AixStageRow[] = [
  { field: "area_station", codes: /^(?:AREA_(?!WARD)|PROPOSAL_AREA)/, reads: "desired_area・preferences → parseAreaWant（area-want.ts）", verdict: true, gap: null },
  { field: "area_town", codes: /^(?:AREA_|PROPOSAL_AREA)/, reads: "desired_area の区・町 → parseAreaWant", verdict: true, gap: "区・町の希望も駅と同じ AREA_ の札にまとまる（区・町だけの一致は札で分けられない）" },
  { field: "rent", codes: /^RENT_/, reads: "rent_max・max_rent・rent_min（上限は家賃＋管理費で比べる）", verdict: true, gap: "「家賃のみ／管理費込み」の希望を区別する道が無い" },
  { field: "floor_plan", codes: /^FLOOR_PLAN_/, reads: "floor_plan・layout・raw_format_text の「も可」", verdict: true, gap: null },
  { field: "floor_area", codes: /^(?:SQM_|ROOM_JO|LDK_JO)/, reads: "floor_area_min・文の帖数", verdict: true, gap: null },
  { field: "floor_level", codes: /^(?:EQUIP_FLOOR|EQUIP_TOP_FLOOR|IMAGE_FLOOR)/, reads: "preferences・ng_points 等の文 → parseEquipmentWants の floor2・floor・top_floor", verdict: true, gap: "高層階・低層階は解析しない（直近30日は条件の欄に0件）" },
  { field: "building_age", codes: /^(?:BUILDING_AGE|AGE_)/, reads: "building_age", verdict: true, gap: null },
  { field: "walk", codes: /^WALK_/, reads: "walk_minutes・文の「駅近」", verdict: true, gap: null },
  { field: "equipment", codes: /^(?:EQUIP_(?!FLOOR|TOP_FLOOR|STRUCTURE|PET)|IMAGE_(?!FLOOR))/, reads: "preferences・ng_points・other_requests・additional_conditions → parseEquipmentWants（キーに当たらない節は uncovered＝点なし）", verdict: true, gap: "南以外の向き・キーに無い設備は点に入らない" },
  { field: "move_in", codes: /^MOVE_IN/, reads: "move_in_time → parseMoveInWant（資料の入居時期と照らす）", verdict: true, gap: "過ぎた希望・いつでも・幅のある希望は MOVE_IN_WANT_KINDS_SCORE が on の時だけ札" },
  { field: "initial_cost", codes: /^(?:INITIAL_COST|ZERO_ZERO|FREE_RENT)/, reads: "initial_cost_limit・文の初期費用", verdict: false, gap: null },
  { field: "commute", codes: /^COMMUTE_/, reads: "commute_station・commute_minutes → parseCommuteWants", verdict: true, gap: null },
  { field: "preference", codes: /^(?:EQUIP_|IMAGE_|CONDITION_)/, reads: "preferences の文 → 設備・画像・入居の条件の札", verdict: true, gap: "どの札にも当たらない節は uncovered に残るだけ" },
  { field: "ng", codes: /^(?:EQUIP_|STRUCTURE_|PET_|IMAGE_)/, reads: "ng_points の文・structure_types・pet", verdict: true, gap: null },
  { field: "tier", codes: /^(?:TIER_|.*_MUST)/, reads: "requirement_strength・condition-tiers（PROPERTY_CONDITION_TIERS 既定 off）", verdict: false, gap: "段は間取り・㎡・帖だけ・verdict は変えない。階・設備・向きの第一／第二は道が無い" },
];

const BY_FIELD = new Map(AIX_STAGE_TABLE.map((r) => [r.field, r]));

/** その欄が採点に入った値（札）。入っていなければ []。表に無い欄・札の形が無い欄も [] */
export function aixStageOf(field: ConditionField, reasonCodes: ReadonlyArray<string> | null | undefined): string[] {
  const re = BY_FIELD.get(field)?.codes;
  if (!re) return [];
  return (reasonCodes ?? []).filter((c) => re.test(c));
}

/** 葉の鍵（L2 の条件の地図と同じ形） */
export const aixLeafKey = (field: ConditionField) => `condition:match/field=${field}/stage=aix`;

/** お客様の条件の列（property_customers）から、欄ごとの希望があるか（12/08 の数えと同じ線・階数は文の「N階以上・1階不可・最上階」） */
export type CustomerCols = Partial<Record<"rent_max" | "max_rent" | "walk_minutes" | "floor_plan" | "layout" | "floor_area_min" | "building_age" | "desired_area" | "commute_station" | "move_in_time" | "pet" | "structure_types" | "initial_cost_limit" | "preferences" | "ng_points" | "other_requests" | "additional_conditions" | "requirement_strength", unknown>>;
const has = (v: unknown) => v != null && !(typeof v === "string" && !v.trim()) && !(Array.isArray(v) && !v.length) && !(typeof v === "object" && !Array.isArray(v) && !Object.keys(v as object).length);
export function wishOfCustomer(k: CustomerCols): Partial<Record<ConditionField, boolean>> {
  const text = [k.preferences, k.ng_points, k.other_requests, k.additional_conditions].map((v) => (v == null ? "" : typeof v === "string" ? v : JSON.stringify(v))).join(" ");
  const area = String(k.desired_area ?? "");
  return {
    rent: has(k.rent_max) || has(k.max_rent),
    walk: has(k.walk_minutes),
    floor_plan: has(k.floor_plan) || has(k.layout),
    floor_area: has(k.floor_area_min),
    building_age: has(k.building_age),
    area_station: /駅|線/.test(area),
    area_town: /区|市|町/.test(area),
    commute: has(k.commute_station),
    move_in: has(k.move_in_time),
    floor_level: /階以上|1階(?:不可|NG|×|以外|は避け)|一階(?:不可|NG)|最上階/.test(text),
    initial_cost: has(k.initial_cost_limit),
    preference: has(k.preferences),
    ng: has(k.ng_points),
    tier: has(k.requirement_strength),
  };
}

/** 欄ごとの「希望あり・採点に入った割合」（行＝物件1件。wish はその行のお客様にその欄の希望があるか） */
export function aixStageRates(rows: ReadonlyArray<{ wish: Partial<Record<ConditionField, boolean>>; reasonCodes: ReadonlyArray<string> | null }>): Array<{ field: ConditionField; wish: number; hit: number; rate: number | null }> {
  return AIX_STAGE_TABLE.map(({ field }) => {
    const ws = rows.filter((r) => r.wish[field]);
    const hit = ws.filter((r) => aixStageOf(field, r.reasonCodes).length > 0).length;
    return { field, wish: ws.length, hit, rate: ws.length ? Math.round((hit / ws.length) * 1000) / 1000 : null };
  });
}
