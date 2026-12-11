// app/lib/floor-plan-column.ts — 間取りの欄（property_customers.floor_plan）を記号にそろえる（純関数・2026-12-11 作業員D）
//
// 統括役の頼み（物件検索×ブレイン・竹内さん「これ最優先」の条件の読みの続き・作業員F の45日の表の型「③間取りの欄に文」申込前16人）:
//   例「1K以外」「1DK希望（1Kでも8畳あれば可）」「2LDK、またはリビングと…」。段1の間取りが空になる／ブレインにも「1K以外」が渡る。
//   拡張（page-script.js の間取りの節・realpro-guide-plan.js floorPlanValues）は「X以上」「X〜Y」か、区切り（・ , 、 / または もしくは）の
//   語ごとに記号を探す。文の中の記号を拾うので「1K以外」は 1K を選ぶ（逆の意味）。
// 書き方（FLOOR_PLAN_COLUMN_SYMBOLS・段・既定 off）:
//   - もう記号だけ（1K／1LDK以上／1DK〜1LDK／1DK・1LDK）→ そのまま
//   - 記号と文が混ざる → 記号にそろえ（範囲「X〜Y」・「X以上」・「X〜」→ X以上・それ以外は「・」でつなぐ）、文の部分があれば元の文を
//     other_requests の先頭に「間取りの元の言い方: <元の文>」で1行（同じ行が既にあれば足さない）
//   - 記号が1つも無い → 間取りの欄は書かず（前の値のまま）、元の文を other_requests へ
//   - 否定・上限の言い方（以外・除く・NG・不可・じゃない・ではなく・以下・まで・最大・頭の〜 等）と数字だけの片側の範囲（1〜2LDK）→ 推測で記号にしない。
//     書き換えず kind=negation/upper/unsure で返す
//     （統括役「型と件数を出して止める・竹内さんに聞く候補」）
type Env = Record<string, string | undefined>;
import { stagedOnGlobal } from "./staged-global";

export const FLOOR_PLAN_COLUMN_SWITCH = "FLOOR_PLAN_COLUMN_SYMBOLS";
export const floorPlanColumnOn = (env?: Env) => stagedOnGlobal("FLOOR_PLAN_COLUMN_SYMBOLS", env);
export const FLOOR_PLAN_ORIGINAL_NOTE_HEAD = "間取りの元の言い方: ";

const SYM = "(?:[1-9](?:SLDK|SDK|LDK|DK|K|R)|ワンルーム|スタジオタイプ|スタジオ|メゾネット)";
const SEP = "[・,、/／\\s]+";
const CLEAN_RE = new RegExp(`^(?:${SYM}(?:以上)?|${SYM}[〜～~]${SYM}|${SYM}(?:${SEP}${SYM})+)$`);
const SYM_G = new RegExp(SYM, "g");
const RANGE_RE = new RegExp(`(${SYM})\\s*[〜～~]\\s*(${SYM})`);
const IJOU_RE = new RegExp(`(${SYM})\\s*(?:以上|[〜～~](?!\\s*${SYM}))`);
export const FLOOR_NEGATION_RE = /以外|除く|除いて|除き|NG|不可|じゃない|じゃなく|ではない|ではなく|でなく|ダメ|だめ|嫌|いや(?:です|だ)|避け|無理/;
export const FLOOR_UPPER_RE = /以下|まで|最大|^\s*[〜～~]/;
// 数字だけの片側の範囲（「1〜2LDK」）: 1LDK〜2LDK とも 1K〜2LDK とも読める＝推測しない
export const FLOOR_BARE_RANGE_RE = /(?:^|[^0-9A-Z])[1-9]\s*[〜～~]\s*[1-9]\s*(?:SLDK|SDK|LDK|DK|K|R)/;
// 記号のほかに「意味の無い」つなぎの語（これだけなら元の文を other_requests に回さない）
const FILLER_RE = /または|もしくは|もしくわ|あるいは|か|や|と|で|の|が|も|を|は|希望|がいい|が良い|がよい|いい|良い|よい|お願いします|くらい|ぐらい|程度|など|等|[・,、/／\s。．.()（）「」!！?？〜～~]|以上/g;

// 2026-12-11 統括役: 「希望なし・特になし・特にこだわりなし・なんでも可」は other_requests に回さず捨てる（欄は前の値のまま）
export const FLOOR_NO_PREFERENCE_RE = /^(?:特に)?(?:希望|こだわり)?(?:は)?(?:なし|無し|ない|ありません)$|^(?:なんでも|何でも)(?:可|OK|ok|いい|良い|大丈夫)$/;
export type FloorPlanColumnKind = "empty" | "clean" | "symbols" | "no_symbol" | "no_preference" | "negation" | "upper" | "unsure";
export type FloorPlanColumn = { kind: FloorPlanColumnKind; floorPlan: string | null; note: string | null; original: string };

const z2h = (s: string) => s.replace(/[Ａ-Ｚａ-ｚ０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
const canon = (s: string) => z2h(s).replace(/1ルーム/g, "ワンルーム").replace(/([1-9])\s*l(?=$|[^a-z])/gi, "$1LDK").replace(/([1-9])\s*(sldk|sdk|ldk|dk|k|r)\b/gi, (_m, d: string, t: string) => `${d}${t.toUpperCase()}`);

/** 1つの値を記号にそろえる（純関数） */
export function normalizeFloorPlanColumn(raw: string | null | undefined): FloorPlanColumn {
  const original = String(raw ?? "").trim();
  if (!original) return { kind: "empty", floorPlan: null, note: null, original };
  const s = canon(original).trim();
  // 記号だけ: 字の形（全角・1ルーム・小文字）だけ違う時はそろえた字を書く
  if (CLEAN_RE.test(s)) return s === original ? { kind: "clean", floorPlan: original, note: null, original } : { kind: "symbols", floorPlan: s, note: null, original };
  if (FLOOR_NEGATION_RE.test(s)) return { kind: "negation", floorPlan: original, note: null, original };
  if (FLOOR_UPPER_RE.test(s)) return { kind: "upper", floorPlan: original, note: null, original };
  if (FLOOR_BARE_RANGE_RE.test(s)) return { kind: "unsure", floorPlan: original, note: null, original };
  if (FLOOR_NO_PREFERENCE_RE.test(s.replace(/[s。．.!！]/g, ""))) return { kind: "no_preference", floorPlan: null, note: null, original };
  const syms = [...new Set(s.match(SYM_G) ?? [])];
  if (!syms.length) return { kind: "no_symbol", floorPlan: null, note: original, original };
  let floorPlan: string;
  const range = s.match(RANGE_RE);
  const ijou = s.match(IJOU_RE);
  if (range && syms.every((x) => x === range[1] || x === range[2])) floorPlan = `${range[1]}〜${range[2]}`;
  else if (ijou && syms.every((x) => x === ijou[1])) floorPlan = `${ijou[1]}以上`;
  else floorPlan = syms.join("・");
  const rest = s.replace(SYM_G, "").replace(FILLER_RE, "").trim();
  return { kind: "symbols", floorPlan, note: rest.length >= 1 ? original : null, original };
}

/** other_requests の先頭に1行（同じ行が既にあれば足さない） */
export function withFloorPlanOriginalNote(otherRequests: string | null | undefined, original: string): string {
  const line = `${FLOOR_PLAN_ORIGINAL_NOTE_HEAD}${original.trim()}`;
  const cur = String(otherRequests ?? "");
  if (cur.split(/\r?\n/).some((l) => l.trim() === line)) return cur;
  return cur.trim() ? `${line}\n${cur}` : line;
}

export type FloorPlanStore = { changed: boolean; kind: FloorPlanColumnKind | null; from: string | null; to: string | null };
/**
 * 書く直前の updates（property_customers の列）に当てる。**updates をその場で書き換える**（書く口の多くが Object.assign せずに同じ物を書くため・
 * desired-area-stations-server.storeDesiredAreaStationsFor の頭から呼ぶ）。current は今の行（other_requests を引き継ぐ・updates にあればそちらが先）。
 * スイッチの判定は呼ぶ側（on を渡す）。negation・upper・clean・empty は書き換えない
 */
export function applyFloorPlanColumn(updates: Record<string, unknown>, current: { other_requests?: unknown } | null | undefined, on: boolean): FloorPlanStore {
  const none: FloorPlanStore = { changed: false, kind: null, from: null, to: null };
  if (!updates || typeof updates.floor_plan !== "string" || !updates.floor_plan.trim()) return none;
  const r = normalizeFloorPlanColumn(updates.floor_plan);
  const res: FloorPlanStore = { changed: false, kind: r.kind, from: r.original, to: r.floorPlan };
  if (!on || (r.kind !== "symbols" && r.kind !== "no_symbol" && r.kind !== "no_preference")) return res;
  const baseOther = "other_requests" in updates ? (updates.other_requests as string | null | undefined) : (current?.other_requests as string | null | undefined);
  if (r.kind === "no_symbol" || r.kind === "no_preference") delete updates.floor_plan;
  else updates.floor_plan = r.floorPlan;
  if (r.note) updates.other_requests = withFloorPlanOriginalNote(baseOther, r.note);
  return { ...res, changed: true };
}

export function floorPlanStoreLog(writer: string, r: FloorPlanStore, on: boolean): string {
  return JSON.stringify({ tag: "condition:floor-plan-column", writer, on, kind: r.kind, changed: r.changed, from: r.from?.slice(0, 60) ?? null, to: r.to });
}
