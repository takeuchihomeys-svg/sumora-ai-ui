// app/lib/condition-aix-stage.ts — 条件の欄ごとに「AIX ツールの採点・判断に入ったか（入った値）」の正本（純関数・DB/LLM なし）
//
// 2026-12-08 作業員C（竹内さんの決定 12/08「お客様の条件の欄は全部 AIX ツールの採点・判断に届かせる」P1・統括役の頼み）
//   欄の名前は L2 の条件の地図（app/lib/condition-map.ts）の15欄にそろえる。ここは6段の aix の段（葉の鍵 condition:match/field=<欄>/stage=aix）。
//   採点は property-brain.ts の judgeProperty（行は property_pickups.reason_codes に全部の札が入る・reasons_ja は一部だけなので数えるのは札）。
//   欄ごとに: 札の形（reason_codes の正規表現）・お客様の値を読む所・判定（通す／保留／外す）で効くか・採点に入る道が無い部分。
//   採点に入る道が無い（2026-12-08 のコードの読みと数え・#790）: 高層階・低層階／南以外の向き／「家賃のみ」の上限／向きの第一・第二の段／キーに無い設備の希望／
//   会話だけで言われて条件の欄（property_customers の列）に入っていない条件。
export type ConditionField =
  | "area_station" | "area_town" | "rent" | "floor_plan" | "floor_area" | "floor_level" | "building_age" | "walk"
  | "equipment" | "move_in" | "initial_cost" | "commute" | "preference" | "ng" | "tier"
  // 2026-12-08 作業員C（L2 の頼み・竹内さん 12/08「検索の形はブレインが決める」SEARCH_MODE_BRAIN 既定 off）: 検索の形（condition_tiers.search_mode）
  | "search_mode";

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
  { field: "rent", codes: /^RENT_/, reads: "rent_max・max_rent・rent_min（上限は家賃＋管理費で比べる）", verdict: true, gap: "「家賃のみ（管理費を含めない上限）」の希望だけ道が無い（「管理費込み」は上限を家賃＋管理費で比べる今の道で入る・2026-12-08 の数え: 込み35人・30日77行／家賃のみ1人・30日0行）" },
  { field: "floor_plan", codes: /^FLOOR_PLAN_/, reads: "floor_plan・layout・raw_format_text の「も可」", verdict: true, gap: null },
  { field: "floor_area", codes: /^(?:SQM_|ROOM_JO|LDK_JO)/, reads: "floor_area_min・文の帖数", verdict: true, gap: null },
  { field: "floor_level", codes: /^(?:EQUIP_FLOOR|EQUIP_TOP_FLOOR|IMAGE_FLOOR)/, reads: "preferences・ng_points 等の文 → parseEquipmentWants の floor2・floor・top_floor", verdict: true, gap: "高層階・低層階は解析しない（直近30日は条件の欄に0件）" },
  { field: "building_age", codes: /^(?:BUILDING_AGE|AGE_)/, reads: "building_age", verdict: true, gap: null },
  { field: "walk", codes: /^WALK_/, reads: "walk_minutes・文の「駅近」", verdict: true, gap: null },
  { field: "equipment", codes: /^(?:EQUIP_(?!FLOOR|TOP_FLOOR|STRUCTURE|PET)|IMAGE_(?!FLOOR))/, reads: "preferences・ng_points・other_requests・additional_conditions → parseEquipmentWants（キーに当たらない節は uncovered＝点なし）", verdict: true, gap: "南以外の向き（2026-12-08 の数え: 1人・30日0行・南向きの札も0行）・キーに無い設備（音・カウンターキッチン・洗面台の広さ等）は点に入らない" },
  { field: "move_in", codes: /^MOVE_IN/, reads: "move_in_time → parseMoveInWant（資料の入居時期と照らす）", verdict: true, gap: "過ぎた希望・いつでも・幅のある希望は MOVE_IN_WANT_KINDS_SCORE（段・売上サポの記録の口で読む）が on の会話だけ札" },
  { field: "initial_cost", codes: /^(?:INITIAL_COST|ZERO_ZERO|FREE_RENT)/, reads: "initial_cost_limit・文の初期費用", verdict: false, gap: null },
  { field: "commute", codes: /^COMMUTE_/, reads: "commute_station・commute_minutes → parseCommuteWants", verdict: true, gap: null },
  { field: "preference", codes: /^(?:EQUIP_|IMAGE_|CONDITION_)/, reads: "preferences の文 → 設備・画像・入居の条件の札", verdict: true, gap: "どの札にも当たらない節は uncovered に残るだけ" },
  { field: "ng", codes: /^(?:EQUIP_|STRUCTURE_|PET_|IMAGE_)/, reads: "ng_points の文・structure_types・pet", verdict: true, gap: null },
  { field: "search_mode", codes: /^SEARCH_MODE_/, reads: "condition_tiers.search_mode（mode=location|station|tiered・needs_check）", verdict: false, gap: "採点に入る道がまだ無い（案: needs_check=false の時だけ、所在地／駅の別を物件の当たりに使う・SEARCH_MODE_ の札）。希望に数えるのは needs_check=false の行だけ" },
  { field: "tier", codes: /^(?:TIER_|.*_MUST|.*_SOFT_OK)/, reads: "requirement_strength・condition-tiers（PROPERTY_CONDITION_TIERS 既定 off）", verdict: false, gap: "間取り・㎡・帖は TIER_（verdict は変えない）。設備・階の第一／第二は EQUIP の強さの札（_MUST_OK +5／_SOFT_OK +2）で入る（2026-12-08 の照らし: 段と強さの食い違い0・バス・トイレ別は必須の決めどおり）。向きの第一／第二は道が無い（効く行0）" },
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
export type CustomerCols = Partial<Record<"rent_max" | "max_rent" | "walk_minutes" | "floor_plan" | "layout" | "floor_area_min" | "building_age" | "desired_area" | "commute_station" | "move_in_time" | "pet" | "structure_types" | "initial_cost_limit" | "preferences" | "ng_points" | "other_requests" | "additional_conditions" | "requirement_strength" | "condition_tiers", unknown>>;
/** 2026-12-08 作業員C（段 0.34 の原因の分け）: 段の希望は「強い・絶対」の要望だけ。「できれば（nice）」は札が出ない作り（requirement-strength.strengthCodes）なので希望に数えない（直近30日の段の外れ 約57行がこれ） */
/** 2026-12-08 作業員C: 検索の形が決まっている（condition_tiers.search_mode が有り needs_check が false）。要確認の形は希望に数えない */
function searchModeDecided(v: unknown): boolean {
  let o: unknown = v;
  if (typeof o === "string") { try { o = JSON.parse(o); } catch { return false; } }
  const sm = o && typeof o === "object" ? (o as { search_mode?: unknown }).search_mode : null;
  if (!sm || typeof sm !== "object") return false;
  const m = sm as { mode?: unknown; needs_check?: unknown };
  return /^(?:location|station|tiered)$/.test(String(m.mode ?? "")) && m.needs_check === false;
}
function strongStrength(v: unknown): boolean {
  let o: unknown = v;
  if (typeof o === "string") { try { o = JSON.parse(o); } catch { return false; } }
  if (!o || typeof o !== "object" || Array.isArray(o)) return false;
  return Object.values(o as Record<string, unknown>).some((x) => !!x && typeof x === "object" && /^(?:strong|must)$/.test(String((x as { strength?: unknown }).strength ?? "")));
}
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
    // 12/08 作業員C: 上限 0 は「未入力」と区別できない作り（property-brain の detectWantsLowInitialCost・0 の人に「負担が増えてもよい」がいた）なので希望に数えない。文の「初期費用・敷礼」の希望は数える
    initial_cost: (Number(k.initial_cost_limit) > 0) || /初期費用|敷金|礼金|敷礼|ゼロゼロ/.test(text),
    preference: has(k.preferences),
    ng: has(k.ng_points),
    tier: strongStrength(k.requirement_strength),
    search_mode: searchModeDecided(k.condition_tiers),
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
