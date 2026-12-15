// app/lib/search-condition-view.ts — 検索の見立て（#820 案A・記録だけ・純関数・LLM なし・2026-11-27 作業員A）
//
// 竹内さん 11/27 承認「その順で進める（推奨）」（台帳 #820）: 案B（探す条件の1枚）の次に、案A の記録だけ。検索に渡すのは試験の後。
//   調べ（30日の送った物件の検索 69回）で目で読んだ外れ: 「駐車場と併せて13万」が家賃の上限13万のまま・「共益費込みで15万」が上限14万。
//   ヒアリングのフォームの家賃の欄そのものが「ご希望家賃（管理費込み）」＝フォームで答えた金額は総額。込みの意味が欄にも検索にも無い。
//   「できれば・なるべく・でも大丈夫」の言葉が 27% の回にあるのに、検索は1本の線（強さ requirement_strength は判定と文だけで検索に渡らない）。
// ここは決まった網で「検索の見立て」を作るだけ（ブレインの判断はやり直させない＝q065 の教訓・新しい出力の欄は作らない）。
//   ① 家賃の上限が何を含むか（家賃だけ／管理費込み／駐車場込み）と、その金額
//   ② 欄ごとの強さ（絶対／できれば）を言った文
// スイッチ SEARCH_CONDITION_VIEW（既定 off）: on の時だけ探す命令の payload.search_view に残す（検索・欄・文は変えない）。

import { stagedOn, STAGE_OFF } from "./switch-stage";
import { normalizeMoneyText, bareUnitsOn, readRent } from "./condition-tiers";

type Env = Record<string, string | undefined>;
// 2026-11-27 作業員A（竹内さんの決め 11/27「これから on にする部品は段階で読む」・stage-coverage の点検）: 今の読み（=== "on"）と同じ答えを段階で読む＝夜の見張りが1段戻せる
export const searchConditionViewOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("SEARCH_CONDITION_VIEW", env, STAGE_OFF);

export type RentBasis = { basis: "rent_only" | "with_fee" | "with_parking"; amountMan: number | null; from: "form_label" | "text"; quote: string };
const N = (s: string) => String(s ?? "").normalize("NFKC");
const num = (s: string | undefined) => (s != null && Number.isFinite(Number(s)) ? Number(s) : null);

/**
 * 2026-12-04 作業員A（#820 のつなぎ・統括役の夜の見回り）: 条件の段の読みの直し（condition-tiers の CONDITION_TIERS_BARE_UNITS・作業員D）を見立てにも通す。
 *   見立ての家賃の金額は 1〜2桁＋万だけを読んでいたため、段では正しく読める答えで次の様に外れていた（_probe の実物の形）:
 *     「8万から11万」→ 8（下限）を上限として差 3万 ／「95,000円」→ 95万（"95" の2桁だけ拾う）／「120,000円」→ 12（偶然あう）
 *   bareUnits の時だけ: 段と同じ normalizeMoneyText で書き方をそろえ、欄の答えを先に読み、範囲は上の数・円の数は万に直す・「13万円〜◯万円」の様に上が読めない範囲は金額なし。
 *   off（既定）は今と同じ答え（テストで off の答えを固定）
 */
/**
 * 2026-12-04 朝 作業員A（#820 の残り②・統括役 06:57）: 金額の読みを段の読み（condition-tiers.readRent・bareUnits）にそろえた。
 *   見立ては「込み」の見出し・言い方の後ろの答えの1行だけを切り出し、段と同じ readRent で読む（範囲は上の数＝yenMax・上が読めない範囲は金額なし）。
 *   切り出しの守り（監査 scripts/audit-search-view-bare.ts で見つけた外れ）: 答えが空で次の欄の番号「3【希望の広さ…」を読まない／「初期費用30万」等の費用の数を家賃にしない
 */
// 「7.8万」の小数点を欄の番号「7.」と読まない（監査の実物）
const ITEM_HEAD_RE = /^\s*(?:\d{1,2}\s*(?:[【\[、)）]|[.．](?!\d))|[①-⑳]|\d{1,2}\s*ご?希望|【)/;
/** 見出し・言い方の後ろの答えの1行（空なら ""） */
export function answerLineAfter(t: string, end: number): string {
  let rest = t.slice(end, end + 80).replace(/^[\s)）】\]」]*[⇒:：=＝]?[ \t　]*/, "");
  if (rest.startsWith("\n")) rest = rest.replace(/^\n[ \t　]*/, "");
  const line = rest.split("\n")[0] ?? "";
  if (ITEM_HEAD_RE.test(line)) return "";
  return line.split(/(?=[②-⑳])|(?=\s\d{1,2}\s*(?:[【\[]|ご?希望))|(?=【)/)[0].trim();
}
/** 答えの1行の家賃の上（万）。段の readRent（bareUnits）で読む。費用の数が先に来る行・上が読めない範囲は null */
export function rentManByTiers(line: string): number | null {
  const d = line.search(/\d/);
  if (d < 0 || /初期|敷|礼|保証|駐車|仲介|手数料/.test(line.slice(0, d))) return null;
  const part = readRent(line, { bareUnits: true }).parts.find((p) => p.norm && (p.norm.yenMax != null || p.norm.yenMin != null));
  const max = part?.norm?.yenMax;
  return typeof max === "number" && max > 0 ? Math.round(max / 1000) / 10 : null;
}
function rentBasisBare(t: string): RentBasis | null {
  // 順番は off と同じく駐車場込みが先（フォームの欄の答えが「駐車場と併せて13万円」の実物＝駐車場込み 13万）
  const at = (m: RegExpMatchArray) => rentManByTiers(answerLineAfter(t, (m.index ?? 0) + m[0].length));
  const p = t.match(/駐車場(?:代)?(?:と|も)?(?:併せて|合わせて|込み|込みで|含めて)/);
  if (p) return { basis: "with_parking", amountMan: at(p), from: "text", quote: t.slice(p.index ?? 0, (p.index ?? 0) + 30) };
  const form = t.match(/ご?希望(?:の)?家賃[（(](?:管理費|共益費)込み?[）)]/);
  if (form) return { basis: "with_fee", amountMan: at(form), from: "form_label", quote: t.slice(form.index ?? 0, (form.index ?? 0) + 30).replace(/\s+/g, " ") };
  const f = t.match(/(?:管理費|共益費)(?:込み|込|含む|含め)/);
  if (f) return { basis: "with_fee", amountMan: at(f), from: "text", quote: t.slice(f.index ?? 0, (f.index ?? 0) + 30) };
  const RONLY = /家賃(?:のみ|だけ)で|管理費(?:は)?別で/;
  if (RONLY.test(t)) return { basis: "rent_only", amountMan: rentManByTiers(t.split("\n").find((l) => RONLY.test(l)) ?? ""), from: "text", quote: t.slice(0, 30) };
  return null;
}

/** 画像・動画・ファイルの書き起こしの通（受信の所が「[画像] …」の形で text に入れる） */
export const MEDIA_TRANSCRIPT_RE = /^\s*\[(?:画像|動画|ファイル|スタンプ)\]/;
/** 書き起こしの中でもお客様の上限と読める言い方（込みの見出しから30字の内） */
const MEDIA_LIMIT_WORD_RE = /まで|以内|以下|前後|くらい|ぐらい|程度|予算/;
/** ① 家賃の上限の含む物（新しい通ほど優先・最後に言った物）。opts.bareUnits は CONDITION_TIERS_BARE_UNITS と同じ読み（上の説明） */
export function rentBasisOf(texts: readonly string[], opts?: { bareUnits?: boolean }): RentBasis | null {
  if (opts?.bareUnits) {
    let o: RentBasis | null = null;
    // 2026-12-12 作業員N（夜の当て直し・統括役）: お客様が送った画像の書き起こし（「[画像] 【物件の画面…】…家賃管理費込み96,000円」・7822e109 11/17）は
    //   こちらの文や物件の値段を写した物＝お客様の家賃の上限ではない。単位の無い数も読む bareUnits の時だけ外す（off の読みは変えない）
    // 2026-12-15 作業員W2（統括役・(a) 群の目読み）: お客様の条件のメモの画像（3d2b1f6a 10/28「[画像] 【種類不明】…家賃\n管理費込み約7万まで…」）は
    //   お客様の上限そのもの。off は7万と読めていたのに on で金額ごと消えていた。書き起こしでも上限の言い方（まで・以内・以下・前後・くらい・程度・予算）が
    //   込みの見出しのすぐ後ろにある時だけ読む（物件の画面の「家賃管理費込み96,000円」には上限の言い方が無い＝今まで通り外す）
    for (const raw of texts) {
      const media = MEDIA_TRANSCRIPT_RE.test(raw);
      const r = rentBasisBare(normalizeMoneyText(N(raw)));
      if (!r) continue;
      if (media && !(r.amountMan != null && MEDIA_LIMIT_WORD_RE.test(r.quote))) continue;
      o = r;
    }
    return o;
  }
  let out: RentBasis | null = null;
  for (const raw of texts) {
    const t = N(raw);
    // 駐車場と併せて13万／駐車場込みで13万
    const p = t.match(/駐車場(?:代)?(?:と|も)?(?:併せて|合わせて|込み|込みで|含めて)[^0-9]{0,6}(\d{1,2}(?:\.\d)?)\s*万/);
    if (p) { out = { basis: "with_parking", amountMan: num(p[1]), from: "text", quote: p[0].slice(0, 30) }; continue; }
    // 共益費込みで家賃15万／管理費込み12万
    const f = t.match(/(?:管理費|共益費)(?:込み|込|含む|含め)[^0-9\n]{0,8}?(\d{1,2}(?:\.\d)?)\s*万/);
    if (f) { out = { basis: "with_fee", amountMan: num(f[1]), from: "text", quote: f[0].slice(0, 30) }; continue; }
    // フォームの欄「ご希望家賃（管理費込み）」の答え（〜万・〜万円〜〜万円）
    const form = t.match(/ご?希望(?:の)?家賃[（(](?:管理費|共益費)込み?[）)][^0-9\n]{0,10}\n?[^0-9\n]{0,6}(\d{1,2}(?:\.\d)?)(?:\s*万)?(?:\s*円)?(?:\s*[〜~～-]\s*(\d{1,2}(?:\.\d)?)\s*万)?/);
    if (form) { out = { basis: "with_fee", amountMan: num(form[2] ?? form[1]), from: "form_label", quote: form[0].replace(/\s+/g, " ").slice(0, 30) }; continue; }
    if (/家賃(?:のみ|だけ)で|管理費(?:は)?別で/.test(t)) { const m = t.match(/(\d{1,2}(?:\.\d)?)\s*万/); out = { basis: "rent_only", amountMan: num(m?.[1]), from: "text", quote: t.slice(0, 30) }; }
  }
  return out;
}

export type FieldStrength = { field: "rent" | "layout" | "area" | "walk" | "age" | "other"; strength: "must" | "soft"; quote: string };
const FIELD_RE: Array<[FieldStrength["field"], RegExp]> = [
  ["rent", /家賃|予算|万円|万以内|万まで/], ["layout", /間取り|[1-4](?:LDK|DK|K)|ワンルーム|広さ|㎡|平米/], ["walk", /徒歩|駅近|駅から/],
  ["age", /築|新築|築浅/], ["area", /エリア|駅|区|市|沿線|周辺/],
];
const SOFT_RE = /できれば|出来れば|なるべく|理想は|理想を言え|でも大丈夫|でも構いません|でもいい|でも可|妥協|多少(?:は)?(?:オーバー|超え)/;
const MUST_RE = /絶対|必須|譲れ(?:ない|ません)|マスト|必ず/;
/** ② 欄ごとの強さを言った文（文ごと・同じ欄は新しい方） */
export function fieldStrengthsOf(texts: readonly string[]): FieldStrength[] {
  const m = new Map<string, FieldStrength>();
  for (const raw of texts) for (const s of N(raw).split(/(?<=[。!?！？\n])/)) {
    const soft = SOFT_RE.test(s), must = MUST_RE.test(s);
    if (!soft && !must) continue;
    const field = FIELD_RE.find(([, re]) => re.test(s))?.[0] ?? "other";
    m.set(field, { field, strength: must && !soft ? "must" : "soft", quote: s.trim().slice(0, 40) });
  }
  return [...m.values()];
}

export type SearchConditionView = { v: 1; at: string; rent: RentBasis | null; strengths: FieldStrength[]; rentMaxYen: number | null; rentGapMan: number | null };
/** 見立て1枚（記録だけ）。rentGapMan＝込みの金額と検索の家賃の上限の差（込みなのに上限が同じ＝0 は「込みの分だけ高く探している」疑い） */
export function buildSearchConditionView(o: { customerTexts: readonly string[]; rentMaxYen: number | null | undefined; nowIso: string; env?: Env }): SearchConditionView {
  const rent = rentBasisOf(o.customerTexts, { bareUnits: bareUnitsOn(o.env ?? (typeof process !== "undefined" ? process.env : {})) });
  const rm = o.rentMaxYen && o.rentMaxYen > 0 ? o.rentMaxYen : null;
  const gap = rent && rent.amountMan != null && rm ? Math.round((rm / 10000 - rent.amountMan) * 10) / 10 : null;
  return { v: 1, at: o.nowIso, rent, strengths: fieldStrengthsOf(o.customerTexts), rentMaxYen: rm, rentGapMan: gap };
}
/** 込み（管理費・駐車場）の金額を、家賃の上限としてそのまま探している疑い（差が 0.5万以内・込みの言い方がある時） */
export function inclusiveRentRisk(v: SearchConditionView): boolean {
  return !!v.rent && v.rent.basis !== "rent_only" && v.rentGapMan != null && Math.abs(v.rentGapMan) <= 0.5;
}
