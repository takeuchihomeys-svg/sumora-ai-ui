// app/lib/compose-name-mask.ts — 場面の RAG の表（takeuchi_compose_examples）に置く文の名前の伏せ（純関数）
//
// 2026-11-03 作業員6（統括の指示・伏せ直しの失敗の直し）: 正規表現で文の途中の「〇〇さん」を全部置き換えると、かなの続き
//   （「よろしければ〇〇さん」→「よろYUMAさん」・「最大限割引さ…」）まで名前として飲み込んだ（11/03 夜・353行を壊した）。
//   → **その会話のお客様の名前だけ**（conversations の表示名 customer_name・呼び名 call_name と、その姓・名＝空白・中黒で分けた物）を YUMA に置き換える。
//   長い名前から先に置き換える。2文字未満の部分は「さん」付きの時だけ置き換える（1文字の名前が言葉の途中に当たらないように）。
export function customerNameTokens(names: ReadonlyArray<string | null | undefined>): string[] {
  const out = new Set<string>();
  for (const raw of names) {
    const orig = String(raw ?? "").trim();
    const n = orig.normalize("NFKC").trim();
    if (!n || n === "YUMA") continue;
    // 2026-11-04 版 20261104b: 飾り文字の表示名（𝚂𝚊𝚗𝚊. 等）は NFKC で別の文字になり本文と当たらなかった → 元の形も足す
    if (orig && orig !== n) { out.add(orig.replace(/\s+/g, "")); out.add(orig); }
    out.add(n.replace(/\s+/g, ""));
    out.add(n);
    for (const part of n.split(/[\s　・･]+/)) if (part && part !== "YUMA") out.add(part);
    // 英字の表示名の英字の続き（takeo1022 → takeo・Sana. → Sana）も足す（大文字小文字は maskCustomerNames で区別しない・2文字は「さん」付きの時だけ）
    for (const run of n.match(/[A-Za-z]{2,}/g) ?? []) if (run !== "YUMA") out.add(run);
  }
  return [...out].filter(Boolean).sort((a, b) => Array.from(b).length - Array.from(a).length);
}
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** 英字だけの名前は大文字小文字を区別しない（表示名 satoko を SATOKO さんと呼ぶ・11/04 に7行残っていた）。英字の続きの途中には当てない */
function replaceName(r: string, n: string, to: string, withSan: boolean): string {
  if (/^[A-Za-z]+$/.test(n)) return r.replace(new RegExp(`(?<![A-Za-z])${escRe(n)}${withSan ? "さん" : "(?![A-Za-z])"}`, "gi"), withSan ? `${to}さん` : to);
  return r.split(withSan ? `${n}さん` : n).join(withSan ? `${to}さん` : to);
}
export function maskCustomerNames(text: string, tokens: ReadonlyArray<string>): string {
  let r = String(text ?? "");
  for (const n of tokens) r = replaceName(r, n, "YUMA", true);
  for (const n of tokens) if (Array.from(n).length >= (/^[A-Za-z]+$/.test(n) ? 3 : 2)) r = replaceName(r, n, "YUMA", false);
  return r;
}

/** 2026-11-04 版 20261104c: 伏せた後に英字の「〇〇さん」（YUMA 以外）が残っているか。英字の言葉に「さん」が付くのは、ほぼお客様の名前 */
export function leftLatinName(text: string): boolean {
  return /(?<![A-Za-z])[A-Za-z]{2,}さん/.test(String(text ?? "").normalize("NFKC").replace(/YUMAさん/g, ""));
}

/** 2026-11-04 版 20261104a: こちらが送った文の頭の「〇〇さん」（竹内さん・スタッフのお客様の呼び方）も伏せる名前に足す
 *  （表示名・呼び名と違う呼び方＝ローマ字の表示名をかなで呼ぶ・フルネームの表示名を苗字だけで呼ぶ が29行残っていた）。
 *  拾うのは文の頭だけ（文の途中の「〇〇さん」は拾わない）。こちら・皆・お客・管理会社・大家・業者・スタッフの名前は外す */
const NOT_NAMES = new Set(["こちら", "皆", "みな", "皆様", "お客", "管理会社", "大家", "業者", "鈴木", "竹内", "山之内", "YUMA"]);
export function staffHeadNames(staffTexts: ReadonlyArray<string | null | undefined>): string[] {
  const out = new Set<string>();
  for (const t of staffTexts) {
    const m = String(t ?? "").normalize("NFKC").trim().match(/^([^\s\n、。！!？?「（(]{1,8})さん/);
    if (m && !NOT_NAMES.has(m[1])) out.add(m[1]);
  }
  return [...out];
}

/** 2026-12-27 統括役（W2 #1941 の見つけ）: 他のお客様の文を材料・表・埋め込みに入れる所の名前の伏せを1か所に。
 *  11/04 の直し（呼び名・こちらの文の頭の「〇〇さん」・英字の名前の残り）は手本の表（takeuchi-compose-examples）と第2の竹内には入っていたが、
 *  近い番の表（conductor-turn-vectors・状況の文 v2 に英字の名前＋さんが7行）・近い番の意見（竹内さんの実際の文・頭の名前が表示名に無い送信 149通／71会話）・
 *  今の番の状況の文（conductor-focus・埋め込みに送る）は表示名だけだった。この3つはここを通す */
export function otherCustomerNameTokens(o: { customerName?: string | null; callName?: string | null; staffTexts?: ReadonlyArray<string | null | undefined> }): string[] {
  return customerNameTokens([o.customerName ?? null, o.callName ?? null, ...staffHeadNames(o.staffTexts ?? [])]);
}
/** 英字の「〇〇さん／様」で名前でない語（会社・サイトの名前）。12/27 の本番で英字＋さん／様が4会話以上に出たのは IEYAS だけ */
const NOT_LATIN_NAMES = new Set(["YUMA", "IEYAS", "IEYASU", "SUUMO", "HOMES", "ATHOME", "CHINTAI", "LIFULL", "LINE"]);
/** 伏せた後に残った英字の「〇〇さん／様」の名前（YUMA と会社・サイトの名前は外す・全角の英字も） */
export function leftLatinNameTokens(text: string): string[] {
  const out = new Set<string>();
  for (const m of String(text ?? "").matchAll(/(?<![A-Za-zＡ-Ｚａ-ｚ])([A-Za-zＡ-Ｚａ-ｚ]{2,})[ 　]?(?:さん|様)/g)) {
    if (!NOT_LATIN_NAMES.has(m[1].normalize("NFKC").toUpperCase())) out.add(m[1]);
  }
  return [...out];
}
/** 名前を伏せ、まだ英字の名前＋さん／様が残れば、その名前も足して伏せ直す（さん・様の付いた所と、文の途中の同じ名前＝3文字以上・大文字小文字は区別しない） */
export function maskOtherCustomerNames(text: string, tokens: ReadonlyArray<string>): string {
  let r = maskCustomerNames(text, tokens);
  const left = leftLatinNameTokens(r);
  if (!left.length) return r;
  for (const n of left) r = r.replace(new RegExp(`(?<![A-Za-zＡ-Ｚａ-ｚ])${escRe(n)}([ 　]?)(さん|様)`, "gi"), "YUMA$1$2");
  return maskCustomerNames(r, customerNameTokens(left));
}
