// app/lib/zero-initial-cost.ts（純関数＋スイッチ・DB/ネット/LLM に触れない）
// 2026-12-10 作業員L2（統括役の頼み・竹内さんの決め 12/10・KB 0dfb586e）
//
// ■ 竹内さんの言葉
//   「お客さん初期費用ゼロの物件って言っていたら 敷金礼金０円でADで前家賃以外の費用を割引出来ればそれが初期費用ゼロの条件となるので
//    敷金礼金０でAD２以上と把握して物件検索の条件のところに反映させて その点もAIXツールが把握できればちゃんと物件選定した検索できる」
// ■ 実物: KAWASAKI（516631e4）12/10 08:20「浪速区、天王寺区エリアで１LDK初期費用ゼロの物件ありますでしょうか？」
//   拡張の敷礼なしの網（background.js _detectShikireiFlag）は「敷礼なし・敷金礼金0・初期費用.*抑」だけ＝「初期費用ゼロ」に当たらない。
// ■ 2つの線を混ぜない
//   ・「初期費用ゼロ／0円／なし／かからない／ゼロゼロ」（言い切り）→ ここ: 条件の欄に「敷金礼金なし」を足す＋採点で AD2ヶ月以上を効かせる
//   ・「初期費用を抑えたい・安く」（P1 483b3f92）→ 今まで通り（敷礼0の点を高く・拡張の条件は今まで通り）。ここでは何もしない
//   ・「できれば・なるべく・近い」と一緒の言い方も言い切りではない（抑えたいの線のまま）
// ■ AD2ヶ月以上の書き方
//   preferences はブレイン（返信の生成）にも届くので、お客様に見せない「AD」の字は書かない。欄に書くのは「敷金礼金なし（初期費用ゼロ）」だけ。
//   AD2ヶ月以上は、同じ言い切りの読み（hasZeroInitialCost）から採点（property-brain）と項目（customer-wants）で毎回作る＝欄の写しを持たない。
// スイッチ ZERO_INITIAL_COST_COND（段の表・既定 off）。off の時は何もしない。
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const zeroInitialCostOn = (env?: Env) => stagedOnGlobal("ZERO_INITIAL_COST_COND", env); // 名前は文字列で直書き（stage-coverage の点検が読める形）

/** 言い切りの「初期費用ゼロ」。NFKC の後に当てる（０→0） */
const ZERO_RE = /初期費用\s*(?:が|は|を|も)?\s*(?:ゼロ|0(?![0-9.万〜~-])\s*円?|なし|無し|かからない|かからず|不要|無料|タダ)|初期\s*0\s*円|ゼロゼロ/;
/** 同じ節にあれば言い切りではない（否定・幅・「できれば」）。「抑えたい」の線（483b3f92）へ回す */
const NOT_STRICT_RE = /でなくても|じゃなくても|ではなくても|なくても(?:いい|良い|大丈夫|可)|こだわらない|気にしない|難しければ|無理なら|近い|に近|できれば|出来れば|なるべく|できるだけ|極力|理想|嬉し|うれし|ありがたい|助かる/;
export const ZERO_INIT_SHIKIREI_TEXT = "敷金礼金なし（初期費用ゼロ）";
/** 拡張の網（_detectShikireiFlag）と項目の網（SHIKIREI_SEARCH_RE）が当たる書き方が既にあるか */
const HAS_SHIKIREI_RE = /敷礼なし|敷金[・･]?礼金なし|敷金礼金0|敷金0礼金0|敷0礼0|敷礼0/;
export const ZERO_INIT_AD_MIN_MONTHS = 2;

/** 1つの文に言い切りの「初期費用ゼロ」があるか（節ごと・否定と「できれば」の節は外す） */
export function zeroInitialPhrase(text: unknown): string | null {
  const s = String(text ?? "").normalize("NFKC");
  if (!s) return null;
  for (const cl of s.split(/[\n。、,/・]/)) {
    const m = ZERO_RE.exec(cl);
    if (m && !NOT_STRICT_RE.test(cl)) return cl.trim();
  }
  return null;
}

type CustomerTextLike = { preferences?: unknown; other_requests?: unknown; ng_points?: unknown; additional_conditions?: unknown };
/** お客様の欄のどこかに言い切りの「初期費用ゼロ」があるか（採点・項目が使う。スイッチは見ない） */
export function hasZeroInitialCost(c: CustomerTextLike | null | undefined): boolean {
  if (!c) return false;
  return [c.preferences, c.other_requests, c.ng_points, c.additional_conditions].some((f) => zeroInitialPhrase(f) != null);
}

/** 欄の文に敷礼なしの書き方が既にあるか */
export function hasShikireiText(...texts: unknown[]): boolean {
  return texts.some((t) => HAS_SHIKIREI_RE.test(String(t ?? "").normalize("NFKC")));
}

/**
 * 書き込み（conds）と今の行（current）から、preferences に足す文を作る（純関数）。
 *   ・この書き込みで新しく足された文字（preferences・other_requests）に言い切りがある時だけ
 *   ・書いた後の preferences／other_requests に敷礼なしの書き方が既にあれば足さない（2回足さない）
 *   ・元の言い方（「初期費用ゼロ」）は消さない（other_requests はそのまま）
 */
export function zeroInitialFill(conds: Record<string, unknown>, current: Record<string, unknown> | null | undefined, addedText: (prev: unknown, next: unknown) => string): { preferences: string; quote: string } | null {
  const fields = ["preferences", "other_requests"] as const;
  const added = fields.filter((f) => f in conds).map((f) => addedText(current?.[f], conds[f])).filter(Boolean).join("・");
  if (!added) return null;
  const quote = zeroInitialPhrase(added);
  if (!quote) return null;
  const prefAfter = "preferences" in conds ? conds.preferences : current?.preferences;
  const otherAfter = "other_requests" in conds ? conds.other_requests : current?.other_requests;
  if (hasShikireiText(prefAfter, otherAfter)) return null;
  const base = String(prefAfter ?? "").trim();
  return { preferences: base ? `${base}・${ZERO_INIT_SHIKIREI_TEXT}` : ZERO_INIT_SHIKIREI_TEXT, quote };
}

/** 関所の入口から1行で呼ぶ: on の時、conds の preferences に「敷金礼金なし（初期費用ゼロ）」を足した写しを返す（off・足さない時は conds そのもの） */
export function withZeroInitialFill(conds: Record<string, unknown>, current: Record<string, unknown> | null | undefined, addedText: (prev: unknown, next: unknown) => string, o: { convId?: string | null; writer?: string; env?: Env } = {}): Record<string, unknown> {
  if (!zeroInitialCostOn(o.env)) return conds;
  const r = zeroInitialFill(conds, current, addedText);
  if (!r) return conds;
  console.log(JSON.stringify({ tag: "condition:zero-initial-fill", convId: o.convId ?? null, writer: o.writer ?? null }));
  return { ...conds, preferences: r.preferences };
}

export type ZeroInitAdCode = "ZERO_INIT_AD_OK" | "ZERO_INIT_AD_UNDER_2" | "ZERO_INIT_AD_UNKNOWN";
/**
 * 採点の札（property-brain の AD の所から1行で呼ぶ）。言い切りの「初期費用ゼロ」の方だけ。
 *   AD2ヶ月以上 → ZERO_INIT_AD_OK（0点の知らせ・AD の段の点は今まで通り AD_HIGH 等で付く）
 *   AD2ヶ月未満（読めた）→ ZERO_INIT_AD_UNDER_2（保留・前家賃以外を割り引けない＝初期費用ゼロにできない）
 *   AD が読めない → ZERO_INIT_AD_UNKNOWN（保留・外さない＝統括役の頼み「AD が読めない物は外さず保留」）
 *   外す（drop）にはしない（敷礼0でも AD が足りない物件を人が見て決められるように）
 */
export function zeroInitAdCode(zero: boolean, adMonthsEff: number | null | undefined, env?: Env): { code: ZeroInitAdCode; hold: boolean } | null {
  if (!zero || !zeroInitialCostOn(env)) return null;
  if (adMonthsEff == null || !Number.isFinite(adMonthsEff)) return { code: "ZERO_INIT_AD_UNKNOWN", hold: true };
  if (adMonthsEff + 0.01 >= ZERO_INIT_AD_MIN_MONTHS) return { code: "ZERO_INIT_AD_OK", hold: false };
  return { code: "ZERO_INIT_AD_UNDER_2", hold: true };
}

export const ZERO_INIT_JA: Record<ZeroInitAdCode, string> = {
  ZERO_INIT_AD_OK: "初期費用ゼロに届く（敷礼0の時・AD2ヶ月以上で前家賃以外を割引）",
  ZERO_INIT_AD_UNDER_2: "初期費用ゼロに届かない（AD2ヶ月未満・前家賃以外を割り引けない）",
  ZERO_INIT_AD_UNKNOWN: "要確認: 初期費用ゼロの AD（読めない・AD2ヶ月以上か確かめる）",
};
export const ZERO_INIT_POINTS: Record<ZeroInitAdCode, number> = { ZERO_INIT_AD_OK: 0, ZERO_INIT_AD_UNDER_2: -15, ZERO_INIT_AD_UNKNOWN: 0 };
/** 項目（customer-wants）の名前 */
export const ZERO_INIT_WANT_LABEL = "初期費用ゼロ＝敷金礼金なし・AD2ヶ月以上";
