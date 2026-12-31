// app/lib/ext-cond-words.ts（純関数＋スイッチ・DB/ネット/LLM に触れない）
// 2026-12-10 作業員L2（統括役の頼み・「初期費用ゼロ」が拡張の網から漏れたのと同じ型の洗い出し）
//
// ■ 拡張が条件の欄から語で読む網（chrome-extension・読むだけ・12/10 時点）
//   ・敷礼なし（background.js _detectShikireiFlag・content.js・itandi-content.js・popup.js detectShikireiFlag）:
//       /敷礼なし|敷金[・･]?礼金なし|敷金礼金0|敷金0礼金0|敷0礼0|敷礼0|初期費用.*抑/（preferences・ng_points・other_requests・property_memo・notes・additional_conditions …）
//   ・バス・トイレ別（ITANDI だけ・itandi-page-script.js・itandi-guide-plan.js）: /バス.*トイレ別|トイレ別|バストイレ別/ を **preferences だけ**に当てる
//   ・ペット（自動・一括の検索 background.js _buildBatchConditions・content.js・itandi-content.js）: **列 pet だけ**（文は見ない）。
//       手動の popup.js だけ文の網 /ペット|pet|犬|猫|…/ も見る
//   ・構造（structure_types の列）・広さ（floor_area_min の列・popup は文の「〇平米以上」も）
// ■ 60日の数え（property_customers 431行・12/10 昼の軽い読み）
//   ・敷礼: 「敷金礼金無し」「敷金礼金ゼロ」「敷金礼金無料」「敷礼無し」 10行が網に当たらない
//   ・バス・トイレ別: 「トイレ風呂別」「風呂トイレ別」「トイレとお風呂が別」、または other_requests にだけある 41行が ITANDI のチェックに届かない
//   ・ペット: 文に「ペット可」「猫可」「小型犬可」があるのに列 pet が false の行 約65（自動・一括の検索でペットの条件が付かない）
// ■ 直し（拡張は触らない・初期費用ゼロ zero-initial-cost.ts と同じ形）: 書き込みの関所の入口（gatePrefMapPath）で、新しく足された文字に当たれば
//   ・敷礼の言い換え → preferences に「敷金礼金なし」を足す
//   ・バス・トイレ別の言い換え → preferences に「バストイレ別」を足す（preferences に網の語が無い時だけ）
//   ・ペットの希望（言い切り）→ 列 pet を true にする（今が true でない時・書き込み自体が pet を持たない時）
//   「できれば・嬉しい・将来」の言い方と否定（不可・なし・NG・こだわらない）は寄せない
// スイッチ EXT_COND_WORDS_FILL（段の表・既定 off）
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const extCondWordsFillOn = (env?: Env) => stagedOnGlobal("EXT_COND_WORDS_FILL", env); // 名前は文字列で直書き（stage-coverage の点検が読める形）

/** 拡張の網の写し（読むだけ・ずれの見張りは試験で） */
export const EXT_SHIKIREI_RE = /敷礼なし|敷金[・･]?礼金なし|敷金礼金0|敷金0礼金0|敷0礼0|敷礼0|初期費用.*抑/;
export const EXT_BATH_RE = /バス.*トイレ別|トイレ別|バストイレ別/i;

const SHIKIREI_VARIANT_RE = /(?:敷金|敷)\s*[・･、,と]?\s*(?:礼金|礼)\s*(?:が|は|も)?\s*(?:無し|なし|ゼロ|0円?|無料|不要|かからない)|ゼロゼロ/;
const BATH_VARIANT_RE = /(?:お?風呂|バス)\s*[・･、,と]?\s*トイレ\s*(?:が|は)?\s*(?:別|セパレート)|トイレ\s*[・･、,と]?\s*(?:お?風呂|バス)\s*(?:が|は)?\s*(?:別|セパレート)|トイレ\s*(?:お?風呂|バス)\s*洗面\s*別|セパレート(?:タイプ)?|BT別/i;
const PET_WANT_RE = /(?:ペット|小型犬|中型犬|大型犬|犬|猫|ねこ|ネコ|小動物|うさぎ|コーギー|柴犬|チワワ|トイプードル)[^・、,。\n]{0,10}?(?:可|OK|ok|相談|飼育|飼って|飼い|います|いる|あり|有り|連れ)/;
/** 寄せない（否定・幅・「できれば」）。節の中に1つでもあれば外す */
const SOFT_OR_NEG_RE = /不可|NG|ng|なし|無し|無(?:\s|$|・)|いない|いません|飼っていない|飼ってない|飼育なし|じゃなくても|でなくても|なくても|こだわらない|気にしない|問わない|嬉し|うれし|できれば|出来れば|なるべく|将来|いずれ|ゆくゆく|かも|理想|ありがたい|助かる/;
/** ペットの節の取り違え（駅名・施設名） */
const PET_NOT_RE = /動物園|動物病院|ペットショップ|ペット用品|ペット駐車場/;

function clauses(text: string): string[] {
  // 「敷金・礼金」「トイレ・バス」の中黒は節の区切りにしない（先に詰める）
  const t = text.normalize("NFKC").replace(/(敷金|敷)[・･]\s*(礼金|礼)/g, "$1$2").replace(/(トイレ)[・･]\s*(お?風呂|バス)/g, "$1$2").replace(/(お?風呂|バス)[・･]\s*(トイレ)/g, "$1$2");
  return t.split(/[・、,，。\n/／|｜]|\s{2,}/).map((x) => x.trim()).filter(Boolean);
}
/** 当たった節（否定・「できれば」の節は外す）。matchNeg: 当たった語そのものが「なし・無し」を含む物（敷礼）は、その語を除いて否定を見る */
function hit(text: string, re: RegExp, o: { matchNeg?: boolean; extra?: (c: string) => boolean } = {}): string | null {
  for (const c of clauses(text)) {
    if (!re.test(c) || (o.extra && !o.extra(c))) continue;
    if (SOFT_OR_NEG_RE.test(o.matchNeg ? c.replace(re, "") : c)) continue;
    return c;
  }
  return null;
}

/** 敷礼の言い換え（網に当たらない物だけ）。当たった節（言い切りだけ） */
export function shikireiVariant(text: string): string | null {
  if (EXT_SHIKIREI_RE.test(text.normalize("NFKC"))) return null;
  return hit(text, SHIKIREI_VARIANT_RE, { matchNeg: true });
}
/** バス・トイレ別の言い換え。当たった節 */
export function bathVariant(text: string): string | null {
  return hit(text, BATH_VARIANT_RE);
}
/** ペットの希望（言い切り）。当たった節 */
export function petWant(text: string): string | null {
  return hit(text, PET_WANT_RE, { extra: (c) => !PET_NOT_RE.test(c) });
}

export type ExtCondFill = { updates: Record<string, unknown>; kinds: Array<"shikirei" | "bath" | "pet">; quotes: Record<string, string> };

/**
 * 書き込み（conds）と今の行（current）から、一緒に書く物を作る（純関数）。新しく足された文字（preferences・other_requests・ng_points は見ない）だけを見る。
 *   preferences に足す語は、書いた後の preferences に網の語が既にあれば足さない
 */
export function extCondFill(conds: Record<string, unknown>, current: Record<string, unknown> | null | undefined, addedText: (prev: unknown, next: unknown) => string): ExtCondFill {
  const out: ExtCondFill = { updates: {}, kinds: [], quotes: {} };
  const added = (["preferences", "other_requests"] as const).filter((f) => f in conds).map((f) => addedText(current?.[f], conds[f])).filter(Boolean).join("・");
  if (!added) return out;
  return fillFromText(added, conds, current, out);
}

/** 文（足された文字・過去分の埋めでは欄の全文）から作る（純関数） */
export function fillFromText(text: string, conds: Record<string, unknown>, current: Record<string, unknown> | null | undefined, out: ExtCondFill = { updates: {}, kinds: [], quotes: {} }): ExtCondFill {
  let pref = String(("preferences" in conds ? conds.preferences : current?.preferences) ?? "").trim();
  const allNow = [pref, "other_requests" in conds ? conds.other_requests : current?.other_requests, current?.ng_points, current?.property_memo, current?.additional_conditions].map((x) => String(x ?? "")).join(" ");
  const add = (w: string) => { pref = pref ? `${pref}・${w}` : w; out.updates.preferences = pref; };
  const sk = shikireiVariant(text);
  if (sk && !EXT_SHIKIREI_RE.test(allNow.normalize("NFKC"))) { add("敷金礼金なし"); out.kinds.push("shikirei"); out.quotes.shikirei = sk; }
  const bt = bathVariant(text);
  if (bt && !EXT_BATH_RE.test(pref.normalize("NFKC"))) { add("バストイレ別"); out.kinds.push("bath"); out.quotes.bath = bt; }
  const pt = petWant(text);
  if (pt && !("pet" in conds) && current?.pet !== true) { out.updates.pet = true; out.kinds.push("pet"); out.quotes.pet = pt; }
  return out;
}

/** 関所の入口から1行で呼ぶ: on の時、conds に足した写しを返す（off・足す物が無い時は conds そのもの） */
export function withExtCondFill(conds: Record<string, unknown>, current: Record<string, unknown> | null | undefined, addedText: (prev: unknown, next: unknown) => string, o: { convId?: string | null; writer?: string; env?: Env } = {}): Record<string, unknown> {
  if (!extCondWordsFillOn(o.env)) return conds;
  const r = extCondFill(conds, current, addedText);
  if (!r.kinds.length) return conds;
  console.log(JSON.stringify({ tag: "condition:ext-cond-words", convId: o.convId ?? null, writer: o.writer ?? null, kinds: r.kinds }));
  return { ...conds, ...r.updates };
}
