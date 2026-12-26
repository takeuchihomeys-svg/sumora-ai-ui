// app/lib/condition-map.ts — 条件→物件検索→AIX ツールの地図の正本（欄の名前・段・最初の葉・持ち主）（純関数・DB/LLM なし・作業員L 2代目・2026-12-08）
//
// 竹内さん 12/08「徹底的に・条件の読み取る力／AIX ツール／拡張ツールの連携の部分」「地図ちゃんと構築して最善のうごきできるように」・統括役の頼み:
//   4人（L・C・D・A）＋拡張（Cursor）の作業を1本につなぐため、条件の欄の名前と値の形の正本をここに1つだけ持つ。
//   C（AIX ツールの採点の対応表）・D（エリア・駅＝station_map の正本）・A（拡張への渡しの確かめ）・拡張は全部この名前を使う。
//   地図の型（KB 0f38f47f: 土台→細分化→物差し→自動で弱い所→統括につなぐ）を当てる:
//     土台   … CONDITION_FIELDS（欄）
//     細分化 … 欄×段（CONDITION_STAGES の6段）の葉。葉の鍵は地図の葉と同じ形「condition:match/field=<欄>/stage=<段>[/site=<サイト>]」
//              （scripts/lib/weak-leaf-ledger の isLeafKey・metric-map の covers がそのまま使える）
//     物差し … 葉ごとの一致（段の間で値が同じか）を毎朝 quality_daily（condition:match:<欄>:<段>）
//     自動で弱い所 … 外れの多い葉を台帳へ（weak-leaf-ledger の口）
//     統括につなぐ … その客の条件の地図の「今切れている葉」を1行でブレインの統括へ（既定 off・CONDITION_MAP_LINE）
//   竹内さん 12/08: 堀江（北堀江・南堀江）・新町は大阪市西区の町＝エリアの欄は「駅」と「町」に分ける（町は区＋町名で持ち、拡張の町の選択へ渡す）。
import type { CondItem } from "./condition-tiers";

/** 欄（土台）。name が正本の名前。item は condition-tiers の読みの項目（ある物だけ）。columns は property_customers の列 */
export type ConditionFieldName =
  | "area_station" | "area_town" | "rent" | "floor_plan" | "floor_area" | "floor_level" | "building_age" | "walk"
  | "equipment" | "move_in" | "initial_cost" | "commute" | "preference" | "ng" | "tier" | "search_mode";
export type ConditionField = { name: ConditionFieldName; ja: string; item: CondItem | null; columns: string[]; owner: string; shape: string };
export const CONDITION_FIELDS: readonly ConditionField[] = [
  { name: "area_station", ja: "エリア（駅）", item: "area", columns: ["desired_area"], owner: "作業員D", shape: "駅名の並び（station_map の token・サイトごとの表記は condition-tiers-sites）" },
  { name: "area_town", ja: "エリア（町）", item: "area", columns: ["town_names"], owner: "作業員D", shape: "区＋町名の並び（例 大阪市西区 北堀江）・列 town_names（text[]）を拡張の町の選択（popup.js の TOWN_CODE_MAP）が読む・1人の検索は所在地か駅のどちらか一方" },
  { name: "rent", ja: "家賃", item: "rent", columns: ["rent_min", "rent_max"], owner: "作業員L", shape: "円の下限・上限（管理費の込み／別は事実として別に）" },
  { name: "floor_plan", ja: "間取り", item: "floor_plan", columns: ["floor_plan"], owner: "作業員L", shape: "PLAN_ORDER の並び（1K…4LDK）" },
  { name: "floor_area", ja: "広さ", item: "floor_area", columns: ["floor_area_min"], owner: "作業員L", shape: "専有㎡の下限・洋室の帖の下限（room_jo_min）" },
  { name: "floor_level", ja: "階数", item: "floor_level", columns: ["other_requests"], owner: "作業員L", shape: "〜階以上・〜階以下" },
  { name: "building_age", ja: "築年数", item: "building_age", columns: ["building_age"], owner: "作業員L", shape: "築年数の上限（年）" },
  { name: "walk", ja: "駅徒歩", item: "walk", columns: ["walk_minutes"], owner: "作業員L", shape: "徒歩分の上限" },
  { name: "equipment", ja: "設備", item: "equipment", columns: ["preferences", "other_requests"], owner: "作業員L", shape: "設備の名前の並び（言い換えは設備の表で1つに）" },
  { name: "move_in", ja: "入居時期", item: "move_in", columns: ["move_in_time"], owner: "作業員L", shape: "年月（上旬・中旬・下旬）" },
  { name: "initial_cost", ja: "初期費用", item: "initial_cost", columns: ["initial_cost_limit"], owner: "作業員L", shape: "円の上限" },
  { name: "commute", ja: "通勤（職場）", item: null, columns: ["commute_station", "commute_minutes"], owner: "作業員D", shape: "職場の駅・分（「職場が〇〇」もここ）" },
  { name: "preference", ja: "こだわり", item: null, columns: ["preferences"], owner: "作業員L", shape: "お客様の言葉の節（設備に入らない物）" },
  { name: "ng", ja: "NG", item: null, columns: ["ng_points"], owner: "作業員L", shape: "芯のある節だけ（NG_POINTS_GROUNDED）" },
  { name: "tier", ja: "第一・第二の別", item: null, columns: ["condition_tiers"], owner: "作業員L", shape: "condition_tiers.tiers[].rank と changed（condition-tiers-store）" },
  // 竹内さん 12/08: 所在地で探すお客さんか・駅で探すお客さんか・第一希望→第二希望と分けて探すお客さんかを、条件と LINE から判断（ブレイン筆頭）
  { name: "search_mode", ja: "検索の形（所在地／駅／段分け）", item: null, columns: ["condition_tiers"], owner: "作業員L", shape: "location | station | tiered（＋place）・根拠（会話の引用・欄・id8）・確かさ・要確認（search-mode.ts の材料・決めるのはブレインの統括）" },
];

/** 段（細分化の6段）。順に値が流れる。site を持つ段は拡張の検索のサイトごと */
export type ConditionStageName = "words" | "read" | "summary" | "search" | "aix" | "staff";
export const CONDITION_STAGES: ReadonlyArray<{ name: ConditionStageName; ja: string; owner: string; where: string }> = [
  { name: "words", ja: "お客様の言葉", owner: "作業員L", where: "フォームの答え・発言（condition-format.analyzeSumoraForm）" },
  { name: "read", ja: "読んだ値（条件の読み）", owner: "作業員L", where: "condition-tiers.buildConditionTiers（読みの正本・サーバーの1か所）" },
  { name: "summary", ja: "条件の要約（スタッフの欄）", owner: "作業員L", where: "property_customers の列・condition_summary・condition_tiers" },
  { name: "search", ja: "拡張が検索に使った値（サイトごと）", owner: "作業員A", where: "search_audits.intended（サイトごと）・拡張の記録" },
  { name: "aix", ja: "AIX ツールの採点・判断に入ったか", owner: "作業員C", where: "AIX ツールの採点の対応表" },
  { name: "staff", ja: "スタッフ・竹内さんが実際に使った値", owner: "作業員L", where: "スタッフの検索・送った物件の事実" },
];
export const CONDITION_SITES = ["realpro", "itandi", "reins"] as const;
export type ConditionSite = (typeof CONDITION_SITES)[number];

export const CONDITION_MAP_ROOT = "condition:match";
/** 葉の鍵（地図の葉と同じ形） */
export function conditionLeafKey(field: ConditionFieldName, stage: ConditionStageName, site?: ConditionSite | null): string {
  return `${CONDITION_MAP_ROOT}/field=${field}/stage=${stage}${site ? `/site=${site}` : ""}`;
}
/** 鍵 → 欄・段・サイト（地図の鍵でなければ null） */
export function parseConditionLeafKey(key: string): { field: ConditionFieldName; stage: ConditionStageName; site: ConditionSite | null } | null {
  const m = key.match(/^condition:match\/field=([a-z_]+)\/stage=([a-z]+)(?:\/site=([a-z]+))?$/);
  if (!m) return null;
  const field = CONDITION_FIELDS.find((f) => f.name === m[1])?.name, stage = CONDITION_STAGES.find((s) => s.name === m[2])?.name;
  const site = m[3] ? ((CONDITION_SITES as readonly string[]).includes(m[3]) ? (m[3] as ConditionSite) : undefined) : null;
  return field && stage && site !== undefined ? { field, stage, site } : null;
}

/**
 * 最初の葉（作業員A の報告で分かった切れ目・12/08）。持ち主: 拡張の中の切れ目は Cursor（拡張の担当）・駅と町の表は D・読みは L。
 *   どれも「段の前の値は正しいのに、その段で別の値になった」所（切れた段に葉を付ける）
 */
export const CONDITION_MAP_SEED_LEAVES: ReadonlyArray<{ key: string; owner: string; why: string }> = [
  { key: conditionLeafKey("area_town", "search"), owner: "作業員D", why: "地域名が駅として渡る（堀江・北堀江・南堀江・新町＝大阪市西区の町・竹内さん 12/08）→ 町の欄で区＋町名として拡張の町の選択へ" },
  { key: conditionLeafKey("area_station", "search", "reins"), owner: "作業員D", why: "reins_line が空の JR 12駅（station_map の正本で埋める）" },
  { key: conditionLeafKey("area_station", "search", "realpro"), owner: "Cursor", why: "拡張の駅の突き合わせの誤爆（拡張の中の切れ目＝拡張の担当）" },
  { key: conditionLeafKey("commute", "read"), owner: "作業員L", why: "「職場が〇〇」が読まれない（作業員A の案 B）" },
];

/** 段の間の一致（純関数）: 前の段の値と後の段の値を正規化して比べる。どちらかが無い時は数えない（null） */
export function stageMatch(prev: ReadonlyArray<string> | string | null | undefined, next: ReadonlyArray<string> | string | null | undefined): boolean | null {
  const norm = (v: ReadonlyArray<string> | string | null | undefined) => {
    if (v == null) return null;
    const xs = (Array.isArray(v) ? v : String(v).split(/[、,・\s]+/)).map((x) => String(x).normalize("NFKC").trim().toUpperCase()).filter(Boolean);
    return xs.length ? [...new Set(xs)].sort().join("|") : null;
  };
  const a = norm(prev), b = norm(next);
  return a == null || b == null ? null : a === b;
}

/** 毎朝の物差し（純関数）: 観測（欄・段・サイト・一致か）→ 葉ごとの n と外れ */
/** narrow: 外れの向き（狭い＝欲しい物件が漏れる）。外れの時だけ・数えには使わない（2026-12-27 作業員W1・ブレインの1行が向きを言う） */
export type ConditionObs = { field: ConditionFieldName; stage: ConditionStageName; site?: ConditionSite | null; match: boolean | null; narrow?: boolean };
export function conditionLeafCounts(obs: readonly ConditionObs[]): Array<{ key: string; n: number; misses: number; rate: number | null }> {
  const m = new Map<string, { n: number; misses: number }>();
  for (const o of obs) {
    if (o.match == null) continue;
    const k = conditionLeafKey(o.field, o.stage, o.site ?? null);
    const c = m.get(k) ?? { n: 0, misses: 0 };
    c.n++; if (!o.match) c.misses++;
    m.set(k, c);
  }
  return [...m].map(([key, c]) => ({ key, ...c, rate: c.n ? Math.round(((c.n - c.misses) / c.n) * 1000) / 10 : null })).sort((a, b) => b.misses - a.misses || a.key.localeCompare(b.key));
}

/** 統括につなぐ1行（純関数・その客の今切れている葉）。既定 off のスイッチ CONDITION_MAP_LINE の時だけ呼ぶ側が足す */
export function conditionMapLine(cut: ReadonlyArray<{ field: ConditionFieldName; stage: ConditionStageName; site?: ConditionSite | null }>, max = 4): string {
  if (!cut.length) return "";
  const ja = (f: ConditionFieldName) => CONDITION_FIELDS.find((x) => x.name === f)?.ja ?? f;
  const sj = (s: ConditionStageName) => CONDITION_STAGES.find((x) => x.name === s)?.ja.replace(/（.*$/, "") ?? s;
  return `条件の地図で切れている所: ${cut.slice(0, max).map((c) => `${ja(c.field)}が「${sj(c.stage)}」で${c.site ? `（${c.site}）` : ""}`).join("・")}${cut.length > max ? " ほか" : ""}（確かめる順番に入れる）`;
}
