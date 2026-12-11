// app/lib/cond-text-numeric.ts（純関数＋スイッチ・DB/ネット/LLM に触れない）
// 2026-12-09 作業員F（統括役の頼み・竹内さん「全部前倒し」・物件検索とブレインのつなぎ）
//
// ■ 何が起きていたか（90日の数え・scripts/count-post-form-cond-addons.ts）
//   用紙より後のお客様の言い足し（築浅・〇万以内・〇畳・広め）は、文字の列（other_requests・preferences）には入るのに、
//   検索の値の元になる数の列（building_age・rent_max・floor_area_min）には入らない番があった。
//     65c2df5b 11/20「須磨区、妙法寺、名谷駅ら辺で、築浅家賃八万程度」→ other_requests に「・築浅」は足されたが building_age=20 のまま（築浅＝10年以内・竹内さんの決め 12/09）
//     969f0162 9/19「花隈周辺だと8畳ぐらいで…15万以内」→ preferences に「8畳程度」・floor_area_min は空（家賃は 150000 が入った・10/06 に画面で人が 80000 に直した）
//     d99ab7e6「ペット猫2匹のため広めの物件」→ other_requests だけ（数の無い広め＝値にしない）
// ■ 根（書き込み口）
//   書いたのは line-webhook-text.ts の autoParseFormat（書き手 format・カジュアル更新）。LLM の読み（PARSE_FORMAT_SYSTEM_PROMPT）が
//   数にできない言い方を other_requests に文字で入れ、数の列は空のまま返す。merge（computeCasualUpdate）も数の列を足さない。
//   line-webhook-text.ts は触らない約束なので、format・p4 の書き込みが必ず通る関所 pref-map-arbiter-paths.gatePrefMapPath の入口で、
//   その書き込みで新しく足された文字から数の列を一緒に作る（入口の直し・書き込みと同じ時に書く＝新しい方が古い数を上書きする）。
// ■ 決まり
//   ・作るのは、その書き込みで新しく足された文字（今の列の文字に無かった部分）からだけ。書き込み自体が数の列を持っていればそちらが先（読みの答えを上書きしない）
//   ・築浅／新しめ → building_age 10（12/09 の決め）。築〇年以内 → 〇
//   ・〇万以内・まで・程度（家賃の文・初期費用・敷金・礼金・管理費の文は外す）→ rent_max
//   ・〇㎡以上 → floor_area_min。〇畳・〇帖は部屋の広さで専有面積ではない → 値にしない（㎡の候補＝要確認の印）
//   ・数の無い広め → 値にしない（要確認の印）
//   スイッチ COND_TEXT_NUMERIC_FILL（段の表で読む・既定 off）。off の時は何もしない。
import { stagedOn, STAGE_OFF } from "./switch-stage";

type Env = Record<string, string | undefined>;
export const condTextNumericFillOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("COND_TEXT_NUMERIC_FILL", env, STAGE_OFF);

export const TEXT_FIELDS = ["other_requests", "preferences"] as const;
export const SHINCHIKU_AGE = 10; // 築浅＝10年以内（竹内さんの決め 12/09）
/** 1畳の目安（㎡）。候補の表示だけに使う（値にしない） */
const JO_M2 = 1.62;

export type NumericPending = { kind: "size_jo" | "size_vague" | "wish"; quote: string; candidateM2?: number };
export type NumericFill = { updates: Record<string, number>; pending: NumericPending[]; evidence: Record<string, string> };

const KANJI: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
/** 「八」「十二」「12」「12.5」を数に（それ以外は NaN） */
export function numOf(s: string): number {
  const t = s.normalize("NFKC").trim();
  if (/^[0-9]+(?:\.[0-9]+)?$/.test(t)) return Number(t);
  if (/^[一二三四五六七八九十]+$/.test(t)) {
    if (t.length === 1) return KANJI[t];
    const m = /^([一二三四五六七八九])?十([一二三四五六七八九])?$/.exec(t);
    if (m) return (m[1] ? KANJI[m[1]] : 1) * 10 + (m[2] ? KANJI[m[2]] : 0);
  }
  return NaN;
}

/** 今の列の文字に無かった部分（新しく足された文字）。前の文字で始まる時は残り、そうでなければ新しい文字の中で前に無い区切りだけ */
export function addedText(prev: unknown, next: unknown): string {
  const a = String(prev ?? "").trim(), b = String(next ?? "").trim();
  if (!b || a === b) return "";
  if (!a) return b;
  if (b.startsWith(a)) return b.slice(a.length);
  const old = new Set(a.split(/[・、,\n]/).map((x) => x.trim()).filter(Boolean));
  return b.split(/[・、,\n]/).map((x) => x.trim()).filter((x) => x && !old.has(x)).join("・");
}

/** 望みの言い方（線ではない）。「希望」だけは条件の言い方（家賃の希望は8万以内）でも使うので入れない */
export const WISH_RE = /理想|できれば|出来れば|できたら|出来たら|なるべく|なるだけ|欲を言えば|欲を言うと|叶うなら|かなうなら|贅沢を言えば|あれば(?:嬉しい|うれしい|いい|良い|ありがたい)|だと(?:嬉しい|うれしい|ありがたい)/;
const NOT_RENT_RE =/初期費用|敷金|礼金|保証金|管理費|共益費のみ|仲介手数料|見積|年収|月収|給料|貯金/;
// 2026-12-11 作業員F（統括役・条件の層の直す順5の目読み）: 築の言い方で築浅（10年）に入らなかった物（45日で 8人中 3人・building_age が空のまま）
//   13f37ce2「なるべく新築」／eb4e5d3b「築年数は浅いほど良い」「浅ければ浅い方がいい」／58e0e507「築年数はできるだけ新しい」。
//   新築は築10年以内に含まれる（広く探すだけで外さない）。スイッチ COND_TEXT_NUMERIC_AGE_MORE（段の表で読む・既定 off）。off は今のまま。
export const condTextNumericAgeMoreOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("COND_TEXT_NUMERIC_AGE_MORE", env, STAGE_OFF);
export const AGE_MORE_RE = /新築|築[^・]{0,6}浅い|浅(?:い|ければ)[^・]{0,6}(?:ほど|方)|築年数?[^・]{0,8}新し/;
/** 新しく足された文字から数の列を作る（純関数） */
export function numericFromText(text: string, ageMore: boolean = condTextNumericAgeMoreOn()): NumericFill {
  const out: NumericFill = { updates: {}, pending: [], evidence: {} };
  const t = text.normalize("NFKC");
  for (const seg of t.split(/[・、,\n。]/).map((x) => x.trim()).filter(Boolean)) {
    // 2026-12-09 過去分の一覧（backfill --list）を目で読んで足した: 「築浅にはこだわらない・築30年程度以上の物件でも可」（0a4086ed）を 10年／30年にしていた。
    //   こだわらない・でも可・以上（古くてよい）の文は築を作らない。「〇年くらい・程度」は幅なので作らない（以内・まで・未満・以下だけ）
    // 2026-12-10 作業員F（L2 の過去分の一覧・統括役の中継）: 「理想は2LDK45平米以上」を 45 として floor_area_min に書いていた。
    //   望みの言い方（理想・できれば・なるべく・欲を言えば・叶うなら・あれば嬉しい）は条件の線ではないので、その文の家賃（〇万）・広さ（〇㎡）は数の列にしない（印だけ残す）。築浅・築〇年は外さない（竹内さん 12/09「築浅＝10年以内」・統括役 12/10）
    const wish = WISH_RE.test(seg);
    const relaxed = /こだわらない|こだわりはない|気にしない|問わない|でも(?:可|いい|良い|大丈夫|OK|ok)|なくても|不要|築[^・]{0,10}以上/.test(seg);
    // 築
    const age = relaxed ? null : /築\s*([0-9一二三四五六七八九十]+)\s*年\s*(?:以内|まで|未満|以下)/.exec(seg);
    if (age && !("building_age" in out.updates)) { const n = numOf(age[1]); if (Number.isFinite(n) && n > 0 && n <= 60) { out.updates.building_age = n; out.evidence.building_age = seg; } }
    else if (!relaxed && (/築浅|新しめ|新しい(?:物件|お部屋|部屋|とこ|ところ)|新築(?:か|や|に近い)/.test(seg) || (ageMore && AGE_MORE_RE.test(seg))) && !("building_age" in out.updates)) { out.updates.building_age = SHINCHIKU_AGE; out.evidence.building_age = seg; }
    // 家賃（「7万円くらい」は幅＝上限にしない。d649b9cf の一覧で 85000→70000 に狭める案が出た・以内・以下・まで だけ）
    if (!NOT_RENT_RE.test(seg) && !("rent_max" in out.updates)) {
      const r = /([0-9一二三四五六七八九十]+(?:\.[0-9]+)?)\s*万\s*(?:円)?\s*(?:以内|以下|まで)/.exec(seg);
      if (r && wish) out.pending.push({ kind: "wish", quote: seg });
      else if (r) { const n = numOf(r[1]); if (Number.isFinite(n) && n >= 2 && n <= 50) { out.updates.rent_max = Math.round(n * 10000); out.evidence.rent_max = seg; } }
    }
    // 広さ（「〇㎡以上」「(〇m2)より広い」だけ。㎡だけの文は送った部屋の説明の事がある）
    const m2 = /([0-9]+(?:\.[0-9]+)?)\s*(?:㎡|m2|平米)\s*\)?\s*(?:以上|より広|は欲しい|はほしい)/.exec(seg);
    if (m2 && wish) out.pending.push({ kind: "wish", quote: seg });
    else if (m2 && !("floor_area_min" in out.updates)) { const n = Number(m2[1]); if (n >= 10 && n <= 150) { out.updates.floor_area_min = Math.round(n); out.evidence.floor_area_min = seg; } }
    const jo = /([0-9一二三四五六七八九十]+(?:\.[0-9]+)?)\s*(?:畳|帖)/.exec(seg);
    if (jo) { const n = numOf(jo[1]); if (Number.isFinite(n)) out.pending.push({ kind: "size_jo", quote: seg, candidateM2: Math.round(n * JO_M2 * 10) / 10 }); }
    else if (/広め|広い|広く/.test(seg) && !m2) out.pending.push({ kind: "size_vague", quote: seg });
  }
  return out;
}

/**
 * 書き込み（conds）と今の行（current）から、一緒に書く数の列を作る（純関数）。
 *   ・conds が文字の列（other_requests・preferences）を変える時だけ見る（新しく足された文字だけ）
 *   ・conds が既にその数の列を持っていれば作らない（読みの答えが先）
 *   ・今の値と同じなら作らない
 */
export function textNumericFill(conds: Record<string, unknown>, current: Record<string, unknown> | null | undefined): NumericFill {
  const added = TEXT_FIELDS.filter((f) => f in conds).map((f) => addedText(current?.[f], conds[f])).filter(Boolean).join("・");
  const empty: NumericFill = { updates: {}, pending: [], evidence: {} };
  if (!added) return empty;
  const r = numericFromText(added);
  for (const k of Object.keys(r.updates)) {
    if (k in conds || Number(current?.[k]) === r.updates[k]) { delete r.updates[k]; delete r.evidence[k]; }
  }
  return r;
}

/** 関所の入口から1行で呼ぶ: on の時、conds に数の列を足した写しを返す（off・足す物が無い時は conds そのもの） */
export function withTextNumericFill(conds: Record<string, unknown>, current: Record<string, unknown> | null | undefined, o: { convId?: string | null; writer?: string; env?: Env } = {}): Record<string, unknown> {
  if (!condTextNumericFillOn(o.env)) return conds;
  const r = textNumericFill(conds, current);
  if (r.pending.length) console.log(JSON.stringify({ tag: "condition:text-numeric-pending", convId: o.convId ?? null, writer: o.writer ?? null, pending: r.pending.map((p) => ({ kind: p.kind, m2: p.candidateM2 ?? null })) }));
  if (!Object.keys(r.updates).length) return conds;
  console.log(JSON.stringify({ tag: "condition:text-numeric-fill", convId: o.convId ?? null, writer: o.writer ?? null, fields: r.updates }));
  return { ...conds, ...r.updates };
}
