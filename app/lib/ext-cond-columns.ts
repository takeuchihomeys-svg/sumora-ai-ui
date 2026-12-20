// app/lib/ext-cond-columns.ts（純関数＋スイッチ・DB/ネット/LLM に触れない）
// 2026-12-10 作業員L2（統括役の頼み・ペットと同じ型: 文にだけある条件を、自動・一括の検索が読む列へ寄せる）
//   拡張の自動・一括の検索（background.js _buildBatchConditions）は 構造を列 structure_types、広さを列 floor_area_min だけから読む
//   （other_requests の残りは検索画面の隅に8秒出すだけ）。文に「鉄骨造・鉄筋造」「木造NG」「25㎡以上」とあっても検索の条件に入らない。
//   ■ 構造 → structure_types（今の列の形「鉄骨造　RC造　SRC造」＝全角の空白区切り・拡張の STRUCTURE_MAP の語）
//       RC・鉄筋（コンクリート）→ RC造　SRC造／SRC・鉄骨鉄筋 → SRC造／鉄骨（軽量・重量でない）→ 鉄骨造
//       木造NG・木造以外・木造不可 → 鉄骨造　RC造　SRC造（列の今の値と同じ形）
//       「できれば・嬉しい・望ましい」・否定（こだわらない・木造でも可）は寄せない。列が空の時だけ
//   ■ 広さ → floor_area_min は作業員F の cond-text-numeric.numericFromText（「〇㎡以上」の言い切りだけ・帖と「広め」は値にしない）を使う
//       関所の入口では F の COND_TEXT_NUMERIC_FILL が既に同じ読みで書く（ここでは書かない＝二重にしない）。過去分の台本だけがこの読みを使う
// スイッチ EXT_COND_COLUMN_FILL（段の表・既定 off）
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const extCondColumnFillOn = (env?: Env) => stagedOnGlobal("EXT_COND_COLUMN_FILL", env); // 名前は文字列で直書き（stage-coverage の点検が読める形）

const SOFT_RE = /できれば|出来れば|嬉し|うれし|望まし|なるべく|理想|ありがたい|助かる|こだわらない|気にしない|問わない|でも(?:可|いい|良い|大丈夫|OK)|なくても/;
/** 「できれば・理想」と否定の節か（過去分の広さの読みでも使う＝F の読みは幅を見ないので「理想は45平米以上」を外す） */
export function softClause(c: string): boolean { return SOFT_RE.test(c.normalize("NFKC")); }
const WOOD_NG_RE = /木造\s*(?:NG|ng|不可|以外|は?(?:避け|嫌|いや|ダメ|だめ|無理)|×)|木造(?:じゃない|でない|ではない)/;
const RC_RE = /RC|ＲＣ|鉄筋コンクリート|鉄筋造|鉄筋(?!鉄骨)/i;
const SRC_RE = /SRC|鉄骨鉄筋/i;
const STEEL_RE = /鉄骨(?!鉄筋)/;
const ORDER = ["鉄骨造", "RC造", "SRC造"] as const;

function clauses(text: string): string[] {
  return text.normalize("NFKC").split(/[・、,，。\n/／|｜]|\s{2,}/).map((x) => x.trim()).filter(Boolean);
}

/** 文から構造の希望（列の形の語の並び）。言い切りの節だけ。無ければ null */
export function structureWant(text: string): { value: string; quote: string } | null {
  const want = new Set<string>();
  let quote = "";
  for (const c of clauses(text)) {
    if (SOFT_RE.test(c)) continue;
    if (WOOD_NG_RE.test(c)) { ORDER.forEach((x) => want.add(x)); quote = quote || c; continue; }
    if (/木造/.test(c)) continue; // 木造を望む・木造でも可 は寄せない
    if (!/造|RC|SRC|鉄筋|鉄骨|コンクリート/i.test(c)) continue;
    let hit = false;
    if (SRC_RE.test(c)) { want.add("SRC造"); hit = true; }
    if (RC_RE.test(c.replace(SRC_RE, ""))) { want.add("RC造"); want.add("SRC造"); hit = true; }
    if (STEEL_RE.test(c.replace(/鉄骨鉄筋|軽量鉄骨|重量鉄骨/g, ""))) { want.add("鉄骨造"); hit = true; }
    if (hit) quote = quote || c;
  }
  if (!want.size) return null;
  return { value: ORDER.filter((x) => want.has(x)).join("　"), quote };
}

export type ColumnFill = { updates: Record<string, unknown>; kinds: Array<"structure" | "floor_area">; quotes: Record<string, string> };

/** 文（足された文字・過去分では欄の全文）と今の行から、構造の列を作る（純関数）。列が空の時・書き込みが列を持たない時だけ */
export function structureFill(text: string, conds: Record<string, unknown>, current: Record<string, unknown> | null | undefined): ColumnFill {
  const out: ColumnFill = { updates: {}, kinds: [], quotes: {} };
  if ("structure_types" in conds || String(current?.structure_types ?? "").trim()) return out;
  const s = structureWant(text);
  if (s) { out.updates.structure_types = s.value; out.kinds.push("structure"); out.quotes.structure = s.quote; }
  return out;
}

/** 関所の入口から1行で呼ぶ: on の時、新しく足された文字（preferences・other_requests）から構造の列を足した写しを返す */
export function withExtCondColumnFill(conds: Record<string, unknown>, current: Record<string, unknown> | null | undefined, addedText: (prev: unknown, next: unknown) => string, o: { convId?: string | null; writer?: string; env?: Env } = {}): Record<string, unknown> {
  if (!extCondColumnFillOn(o.env)) return conds;
  const added = (["preferences", "other_requests"] as const).filter((f) => f in conds).map((f) => addedText(current?.[f], conds[f])).filter(Boolean).join("・");
  if (!added) return conds;
  const r = structureFill(added, conds, current);
  if (!r.kinds.length) return conds;
  console.log(JSON.stringify({ tag: "condition:ext-cond-columns", convId: o.convId ?? null, writer: o.writer ?? null, kinds: r.kinds }));
  return { ...conds, ...r.updates };
}
