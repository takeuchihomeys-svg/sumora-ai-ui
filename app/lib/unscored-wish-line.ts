// app/lib/unscored-wish-line.ts — 「点に入らない希望」（設備の鍵に当たらない部屋・建物の希望）を、AIX ツールの判断の材料とブレインに1行で渡す（純関数・LLM/DB なし）
//
// 2026-12-08 作業員C（台帳 #790・竹内さんの決定 12/08「お客様の条件の欄は全部 AIX ツールの採点・判断に届かせる」P1・統括役の頼み）
//   条件の欄の文のうち、parseEquipmentWants がどの鍵（EquipKey）にも当てられない部屋・建物の希望（uncovered）は、点にも札にも入らず、
//   売上サポの行（property_pickups.equipment.uncovered）に残るだけだった。30日の数え: 20人・129行（例: 音が通りにくい部屋・カウンター付きキッチン・
//   洗面台が広い・文の帖数）。1人ずつ言い方が違うので点にはしない（推測で ○× を付けない）。代わりに「点に入っていない・資料で照らせていない」
//   事実だけを1行で渡す（次の一手・お客様への言葉は入れない＝判断はブレイン・P0 9eb6aa9c）。
//   ■ スイッチ UNSCORED_WISH_LINE（段・既定 off）: off の間はどこも1バイトも変わらない。
//   ■ 印 material_marks.unscored_wish_line＝ブレインに渡した1行の字数（渡した番だけ）。
// テスト: app/lib/__tests__/unscored-wish-line.test.ts
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export function unscoredWishLineOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOn("UNSCORED_WISH_LINE", env, STAGE_OFF);
}

/** pickup-equipment の NOT_NEEDED_CLAUSE_RE と同じ（竹内 2026-09-25「喫煙やとかは不要」）。ここで import しない（クライアントの束を重くしない） */
const NOT_NEEDED_RE = /喫煙|タバコ|たばこ|禁煙|家具|家電/;
const MAX_ITEMS = 6;
const MAX_ITEM_LEN = 24;

/** 点に入らない希望の文を、重ならないように最大6つ（短く切る） */
export function unscoredWishItems(uncovered: ReadonlyArray<string | { text: string }>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const u of uncovered) {
    const t = String(typeof u === "string" ? u : u?.text ?? "").normalize("NFKC").replace(/\s+/g, " ").replace(/\[(?:希望|必須)\]/g, "").trim();
    if (t.length < 2 || NOT_NEEDED_RE.test(t)) continue;
    const key = t.replace(/[\s、。・]/g, "");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t.length > MAX_ITEM_LEN ? `${t.slice(0, MAX_ITEM_LEN)}…` : t);
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}

/** ブレインの材料の1行（無ければ ""） */
export function unscoredWishLine(uncovered: ReadonlyArray<string | { text: string }>): string {
  const items = unscoredWishItems(uncovered);
  if (!items.length) return "";
  return `【点に入らない希望】条件の欄の「${items.join("」「")}」は物件の採点・札に入っていない（資料の設備の欄で照らせない希望・合うかは分からない＝合うと決めつけない）`;
}

/** AIX ツール（物件を送る文）の判断の材料の1行。送る束の行の equipment.uncovered を合わせて読む（無ければ ""） */
export function unscoredWishNoteForBundle(rows: ReadonlyArray<{ equipment?: unknown }>): string {
  const all: string[] = [];
  for (const r of rows) {
    const u = (r?.equipment as { uncovered?: unknown } | null | undefined)?.uncovered;
    if (Array.isArray(u)) for (const x of u) if (typeof x === "string") all.push(x);
  }
  const items = unscoredWishItems(all);
  if (!items.length) return "";
  return `[点に入らない希望（社内の材料・お客様にそのまま言わない）] 「${items.join("」「")}」は物件の採点に入っておらず、資料で合うか照らせていない。合うと書かない（書くなら資料・画像で確かめた物だけ）`;
}
