// app/lib/property-understanding.ts — AIX【物件ピックアップした】で送る物件ごとの「理解の札」（純関数・DB/LLM なし）
//
// 2026-12-09 作業員L2（台帳 #479「AIX ツールが物件をちゃんと理解する土台」・統括役の頼み）:
//   棚卸し（12/09 未明）: 送る行（property_pickups）の札（reason_codes）は判定の時にできているのに、AIX の文の材料に届いていたのは
//   間取り・家賃・区（parsePickupFact・wardOfPickupRow）と束全体の合う／合わない（pickup-wants-fit）だけ。
//   物件ごとの「合う・外れ・読めていない欄・なぜ選んだか」と、こだわりの地図（pref-map）の強さをつなぐ物が無かった。
//   → 札の合い方（property-brain.fitVerdictOf）を地図の項目（PrefKey）に寄せ、物件1件＝1行の材料にする。
// ■ 決め
//   - 地図がある時: 地図の項目ごとに 合う／広げた幅／少し外れ／外れ／読めていない（札が無い・札が読めない）。強さ（必須・第一・第二・NG・要確認）と強く言った（★）を付ける
//   - 地図が無い時（統括役 12/09: PREF_MAP_BRAIN が行き渡るまで地図の無いお客様が多い）: 条件の欄（エリア・間取り・家賃・駅徒歩・入居・築年数）
//     にある項目だけを同じ形で出す（強さは付けない）。事実と読めていない欄は地図が無くても出す
//   - なぜ選んだか: 合う項目を 必須→強く言った→第一→その他 の順に（AD・利益・点数は入れない＝社内用）
//   - 物件1件の字数の上限 PER_PROP_MAX・全体の件数の上限 MAX_PROPS（統括役 12/09「物件の数だけ増えるので上限を決める」）
//   - 言い回しの指示は足さない。注意は「読めていない欄を合うと書かない」だけ
import { fitVerdictOf, equipKeyLabel, type FitVerdict } from "./property-brain";
import { parsePickupFact, parseConditionFields } from "./pickup-send-facts";
import { wardOfPickupRow, shortWard, type PickupMaterialRow } from "./aix-material-facts";
import { PREF_KEY_JA, type PrefKey, type PrefMap } from "./pref-map";
import type { Strength } from "./condition-tiers";

/** 1物件の行の字数の上限（名前・事実・合う・外れ・読めていないの合計） */
export const PER_PROP_MAX = 160;
/** 物件の件数の上限（超えた分は「ほか N件」） */
export const MAX_PROPS = 8;

/** 札の家（fitVerdictOf の fam）→ 地図の項目 */
const FAM_KEY: Record<string, PrefKey> = {
  家賃: "rent", "初期費用（敷礼0）": "initial_cost", 初期費用の上限: "initial_cost", 間取り: "floor_plan",
  広さ: "floor_area", 洋室の帖数: "floor_area", リビングの帖数: "floor_area", 徒歩: "walk", 築年: "building_age",
  エリア: "area", 通勤: "commute", 入居時期: "move_in", ペット: "pet",
};
/** fitVerdictOf の表に無いが項目の合い方が分かる札（お客様が書いていない時の加点の札）。実物の行（12/08 の売上サポの行）で多かった物だけ */
const EXTRA: Record<string, [PrefKey, FitVerdict]> = {
  ZERO_ZERO: ["initial_cost", "ok"], ZERO_ZERO_INFERRED: ["initial_cost", "ok"], ZERO_ZERO_SINGLE_ROOM: ["initial_cost", "ok"], INITIAL_COST_WITHIN_LIMIT: ["initial_cost", "ok"], INITIAL_COST_UNKNOWN: ["initial_cost", "unread"], INITIAL_COST_PARTIAL: ["initial_cost", "unread"],
  WALK_NEAR_N: ["walk", "ok"],
};
/** 設備の札のうち、地図では別の項目の物（EQUIP_PET_* はペット・EQUIP_FLOOR2_* は階） */
const EQUIP_AS_KEY: Record<string, PrefKey> = { PET: "pet", FLOOR2: "floor_level" };
/** 地図が無い時に見る条件の欄（formatConditions の見出し）→ 地図の項目 */
const FIELD_KEY: ReadonlyArray<[string, PrefKey]> = [["エリア", "area"], ["間取り", "floor_plan"], ["家賃", "rent"], ["駅徒歩", "walk"], ["入居", "move_in"], ["築年数", "building_age"]];

export type UnderstandItem = { item: PrefKey; strength: Strength | null; emphasis: boolean; verdict: FitVerdict; by: string[] };
export type PropertyUnderstanding = {
  name: string;
  /** 資料の事実（間取り・家賃・区）。読めない物は入れない */
  facts: string[];
  items: UnderstandItem[];
  /** 合う項目（選んだ理由の順） */
  why: UnderstandItem[];
  /** 外れ・少し外れ */
  misses: UnderstandItem[];
  /** 読めていない欄 */
  unread: UnderstandItem[];
  /** 地図を使ったか */
  mapped: boolean;
};
export type UnderstandRow = PickupMaterialRow & { property_name?: string | null; summary_text?: string | null; image_lines?: readonly string[] | null; reason_codes?: readonly string[] | null };

const RANK: Record<FitVerdict, number> = { ok: 4, wide: 3, soft_ng: 2, ng: 1, unread: 0 };
const STRENGTH_JA: Record<Strength, string> = { must: "必須", first: "第一", second: "第二", third: "第三", ng: "NG", unsure: "要確認" };
// 2026-12-28 統括役（#2024 ③）: third は second の次（無いと ord が NaN で並びが崩れる）。今ある段どうしの前後は変わらない
const STRENGTH_ORDER: Record<string, number> = { must: 0, ng: 1, first: 2, unsure: 3, second: 4, third: 5, none: 6 };

/** 札を項目ごとに: 家ごとに一番良い合い方（summarizeFit と同じ）→ 同じ項目の家どうしは一番悪い合い方（広さ ○ でも帖数 × なら ×）。読めないだけの家は読めた家があれば数えない */
export function verdictsByKey(codes: readonly string[], equipWords: readonly string[] = []): Map<PrefKey, { v: FitVerdict; by: string[] }> {
  const fam = new Map<string, { key: PrefKey; v: FitVerdict; code: string }>();
  for (const code of codes) {
    const ex = EXTRA[code];
    const f = ex ? { fam: `札:${code}`, v: ex[1] } : fitVerdictOf(code);
    if (!f) continue;
    let key: PrefKey | undefined = ex ? ex[0] : FAM_KEY[f.fam] ?? EQUIP_AS_KEY[f.fam.startsWith("設備:") ? f.fam.slice(3) : ""];
    if (!key && f.fam.startsWith("設備:")) {
      const label = equipKeyLabel(f.fam.slice(3));
      // 地図の設備の言葉がある時は、その言葉に当たる設備だけ（無い時は全部）
      if (equipWords.length && !equipWords.some((w) => w && (label.includes(w) || w.includes(label.replace(/（.*$/, ""))))) continue;
      key = "equipment";
    }
    if (!key) continue;
    const prev = fam.get(f.fam);
    if (!prev || RANK[f.v] > RANK[prev.v]) fam.set(f.fam, { key, v: f.v, code });
  }
  const out = new Map<PrefKey, { v: FitVerdict; by: string[] }>();
  for (const { key, v, code } of fam.values()) {
    const prev = out.get(key);
    if (!prev) { out.set(key, { v, by: [code] }); continue; }
    if (prev.v === "unread" && v !== "unread") { out.set(key, { v, by: [code] }); continue; }
    if (v === "unread") continue;
    if (RANK[v] < RANK[prev.v]) out.set(key, { v, by: [code, ...prev.by] });
    else prev.by.push(code);
  }
  return out;
}

/** 物件1件の理解の札（地図が無い時は条件の欄の項目だけ） */
export function understandProperty(row: UnderstandRow, o: { map: PrefMap | null | undefined; conditionsText?: string | null }): PropertyUnderstanding {
  const fact = parsePickupFact(row);
  const ward = wardOfPickupRow(row);
  const facts = [fact.layout, fact.rentYen != null ? `${Math.round(fact.rentYen / 100) / 100}万円` : null, ward ? shortWard(ward) : null].filter((x): x is string => !!x);
  const mapItems = (o.map?.items ?? []).filter((it) => it.item !== "other");
  const equipIt = mapItems.find((it) => it.item === "equipment");
  const equipWords = equipIt ? [equipIt.quote, equipIt.value ?? ""].join(" ").split(/[、,・\s]+/).filter((w) => w.length >= 2) : [];
  const byKey = verdictsByKey(row.reason_codes ?? [], equipWords);
  const mapped = mapItems.length > 0;
  const want: Array<{ item: PrefKey; strength: Strength | null; emphasis: boolean }> = mapped
    ? mapItems.map((it) => ({ item: it.item, strength: it.strength, emphasis: !!it.emphasis }))
    : (() => { const f = parseConditionFields(o.conditionsText); return FIELD_KEY.filter(([h]) => !!f.get(h)).map(([, item]) => ({ item, strength: null, emphasis: false })); })();
  const items: UnderstandItem[] = want.map((w) => {
    const hit = byKey.get(w.item);
    return { ...w, verdict: hit?.v ?? "unread", by: hit?.by ?? [] };
  });
  const ord = (x: UnderstandItem) => (x.strength === "must" ? 0 : x.emphasis ? 1 : STRENGTH_ORDER[x.strength ?? "none"] + 1);
  const sorted = [...items].sort((a, b) => ord(a) - ord(b));
  return {
    name: String(row.property_name ?? "").trim(),
    facts,
    items,
    why: sorted.filter((x) => x.verdict === "ok" || x.verdict === "wide"),
    misses: sorted.filter((x) => x.verdict === "ng" || x.verdict === "soft_ng"),
    unread: sorted.filter((x) => x.verdict === "unread"),
    mapped,
  };
}

const tag = (x: UnderstandItem, extra = "") => {
  const bits = [x.strength ? STRENGTH_JA[x.strength] : "", x.emphasis ? "強く言った" : "", extra].filter(Boolean);
  return `${PREF_KEY_JA[x.item]}${bits.length ? `(${bits.join("・")})` : ""}`;
};

/** 物件1件の1行（PER_PROP_MAX 字まで・超えたら末尾を…で切る） */
export function understandingLine(u: PropertyUnderstanding, i: number, perMax = PER_PROP_MAX): string {
  const parts = [`${i}. ${u.name || "（名前なし）"}${u.facts.length ? `（${u.facts.join("・")}）` : ""}`];
  if (u.why.length) parts.push(`合う: ${u.why.map((x) => tag(x, x.verdict === "wide" ? "幅の内" : "")).join("・")}`);
  if (u.misses.length) parts.push(`外れ: ${u.misses.map((x) => tag(x, x.verdict === "soft_ng" ? "少し" : "")).join("・")}`);
  if (u.unread.length) parts.push(`読めていない: ${u.unread.map((x) => tag(x)).join("・")}`);
  const line = parts.join("｜");
  return line.length > perMax ? `${line.slice(0, perMax - 1)}…` : line;
}

/** 束の材料（物件が無い・どの物件にも項目が無い時は空） */
export function buildUnderstandingNote(us: readonly PropertyUnderstanding[], o: { perMax?: number; maxProps?: number } = {}): string {
  const maxProps = o.maxProps ?? MAX_PROPS;
  if (!us.length || !us.some((u) => u.items.length)) return "";
  const lines = us.slice(0, maxProps).map((u, i) => understandingLine(u, i + 1, o.perMax ?? PER_PROP_MAX));
  if (us.length > maxProps) lines.push(`ほか ${us.length - maxProps}件`);
  const head = us.some((u) => u.mapped) ? "【送る物件ごとの合う・外れ・読めていない欄（ブレインのこだわりの地図×資料の札・事実だけ）】" : "【送る物件ごとの合う・外れ・読めていない欄（条件の欄×資料の札・事実だけ）】";
  return `${head}\n${lines.join("\n")}\n（読めていない欄は合うと書かない）`;
}
