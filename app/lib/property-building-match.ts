// app/lib/property-building-match.ts — 物件名どうし・文の中の物件名の照合（純関数・DB/LLM なし）
//
// 2026-12-11 作業員F（統括役 12/11 朝・鮮度で戻る17番の目読みで見つけた照合の誤り）:
//   ① 号室番号だけの一致を同じ物件とみなしていた（37677382: 前＝ザカラー東本町B棟 102号室・こちらの文＝ハルカス武庫川 102号室）
//   ② 建物の名前を頭10字で切って比べ、ローマ数字の棟の違いを落としていた（54f412ce: スプランディッド新大阪Ⅶ と スプランディッド新大阪VI）
//   → 建物の名前を揃える（NFKC・空白・号室と階を外す・Ⅶ／VII／7 を同じ数字へ）。数字が違えば別の建物。号室だけの一致は一致にしない。

/** ローマ数字（I〜XX）を数字へ。英字に挟まれた物（MAXIV・VIVI）は触らない */
const ROMAN_RE = /(?<![A-Za-z])(X{0,2}(?:IX|IV|V?I{0,3}))(?![A-Za-z])/g;
const ROMAN_VAL: Record<string, number> = { I: 1, V: 5, X: 10 };
function romanToInt(r: string): number {
  let n = 0;
  for (let i = 0; i < r.length; i++) {
    const v = ROMAN_VAL[r[i]], nx = ROMAN_VAL[r[i + 1]] ?? 0;
    n += v < nx ? -v : v;
  }
  return n;
}
function romanToDigits(s: string): string {
  return s.replace(ROMAN_RE, (m) => (m ? String(romanToInt(m)) : m));
}

/** 文や名前を照合用に揃える（NFKC・空白を外す・ローマ数字を数字へ・大文字へ） */
export function normPropText(s: string | null | undefined): string {
  // 数字と数字の間の空白は区切り（|）に残す（「新大阪6 305号室」が 6305号室 に繋がらないように）
  return romanToDigits(String(s ?? "").normalize("NFKC").toUpperCase().replace(/[\s・･]+/g, " ")).replace(/(\d) (?=\d)/g, "$1|").replace(/ /g, "");
}

/** 物件の表記 → 建物の鍵と号室（「名前 302号室」「名前(10階)」「名前 0203号室」） */
export function propertyKeyOf(name: string | null | undefined): { building: string; room: string | null } {
  const raw = String(name ?? "").normalize("NFKC").trim();
  const room = raw.match(/(\d{2,4})\s*号室?/)?.[1] ?? raw.match(/\s(\d{3,4})$/)?.[1] ?? null;
  const b = raw.replace(/\s*\d{2,4}\s*号室?.*$/, "").replace(/\s+\d{3,4}$/, "").replace(/[(（]\s*\d+\s*階\s*[)）]/g, "").replace(/\s*\d+\s*階$/, "");
  return { building: normPropText(b), room: room ? String(Number(room)) : null };
}

/** 2つの物件の表記が同じ建物か（号室は見ない）。数字が違えば別の建物（新大阪7 と 新大阪6） */
export function sameBuilding(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = propertyKeyOf(a).building, y = propertyKeyOf(b).building;
  if (x.length < 3 || y.length < 3) return false;
  if (x === y) return true;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  if (!l.startsWith(s)) return false;
  // 長い方の続きが数字で始まる（棟の番号）なら別の建物
  return !/^\d/.test(l.slice(s.length));
}

/** 文がその物件の建物を名前で指しているか（号室だけの一致は数えない・建物の後ろに別の数字が続けば別の建物） */
export function textNamesBuilding(text: string | null | undefined, name: string | null | undefined): boolean {
  const key = propertyKeyOf(name).building;
  if (key.length < 3) return false;
  const t = normPropText(text);
  let i = t.indexOf(key);
  while (i >= 0) {
    // 後ろに続く数字が号室・階（302号室・10階）なら同じ建物。号・階の付かない数字（新大阪6）は別の建物
    const rest = t.slice(i + key.length);
    if (!(/^\d/.test(rest) && !/\d$/.test(key)) || /^\d{1,4}(?:号|階|F)/.test(rest)) return true;
    i = t.indexOf(key, i + 1);
  }
  return false;
}

/** 文がその物件（建物＋号室がある時は号室も）を指しているか。号室だけが合っても指していない */
export function textNamesProperty(text: string | null | undefined, name: string | null | undefined): boolean {
  if (!textNamesBuilding(text, name)) return false;
  const room = propertyKeyOf(name).room;
  if (!room) return true;
  const rooms = [...String(text ?? "").normalize("NFKC").matchAll(/(\d{2,4})\s*号/g)].map((m) => String(Number(m[1])));
  return rooms.length === 0 || rooms.includes(room);
}

/** 文が、その物件と別の物件（別の建物の名前、または同じ建物の別の号室）を出しているか。号室の数字だけでは別とみなさない（建物の名前が無い号室は数えない） */
export function textNamesOtherProperty(text: string | null | undefined, name: string | null | undefined, others: ReadonlyArray<string> = []): boolean {
  if (others.some((o) => !sameBuilding(o, name) && textNamesBuilding(text, o))) return true;
  const room = propertyKeyOf(name).room;
  if (!room || !textNamesBuilding(text, name)) return false;
  const rooms = [...String(text ?? "").normalize("NFKC").matchAll(/(\d{2,4})\s*号/g)].map((m) => String(Number(m[1])));
  return rooms.length > 0 && !rooms.includes(room);
}
