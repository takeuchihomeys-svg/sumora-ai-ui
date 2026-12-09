// app/lib/tiers-turn-age-size.ts — フォームより後の発言で足した「築年数」「広さ」を、ブレインの条件の段の1行に添える（純関数・材料だけ）
//
// 2026-12-09 作業員D（統括役の頼み・q566・q567 が CONDITION_KINDS_MORE を on にしても外れのまま）:
//   条件の段（condition-tiers.buildConditionTiers）は、築年数と広さをフォームの欄（④・③）と列からしか読まず、
//   フォームでない発言（texts）はエリアの言い方にしか使っていなかった。さらに段の1行（conditionTiersLine）は
//   間取り・帖・家賃・エリアしか出さず、築年数と数の無い広さはブレインに届かない。
//   ・q566「（フォームを出し直した後に）こちらに変更御願いします。築浅5年以内。」→ 段の1行は「2LDK・家賃〜9万」だけ（築5年が無い）
//   ・q567「お願いします🙇‍♀️ 子供が3人いるので少し広めがいいです！」→ 段の1行は「1LDK・家賃〜6.5万」だけ（広めが無い）
//   → フォームより後の発言（最新の数通）から、築の上限（築N年以内・築浅）と数の無い広さ（広め）だけを拾い、1行に添える。
//      検索の値（parts・tiers）は変えない＝拡張の検索はそのまま（材料だけ）。広めは数を決めつけない（竹内さんの決め 12/09）。
//   スイッチ CONDITION_TIERS_TURN_AGE_SIZE（既定 off・段の表で読む・condition-tiers-server が呼ぶ）。brain-core は触らない。
import { readBuildingAgeText, clausesOf, SIZE_WIDE_RE, PART_WIDE_RE, NOT_PARTICULAR_RE } from "./condition-tiers";

/** 見る発言の数（新しい順）。古い発言の条件を今の条件として出さない */
export const TURN_AGE_SIZE_MAX_TEXTS = 3;

export type TurnAgeSize = { age: Array<{ years: number; newBuild: boolean; text: string }>; size: string[] };

/** フォームより後の発言（新しい順）から、築の上限と数の無い広さを拾う */
export function turnAgeSizeOf(newerTexts: ReadonlyArray<string | null | undefined>): TurnAgeSize {
  const age: TurnAgeSize["age"] = [];
  const size: string[] = [];
  for (const t0 of newerTexts.slice(0, TURN_AGE_SIZE_MAX_TEXTS)) {
    const t = String(t0 ?? "");
    if (!t.trim() || /^\s*\[画像\]/.test(t)) continue;
    for (const p of readBuildingAgeText(t, true)) {
      const y = p.norm?.years;
      if (typeof y === "number" && !age.some((a) => a.years === y)) age.push({ years: y, newBuild: !!p.norm?.newBuild, text: p.text.slice(0, 30) });
    }
    for (const c of clausesOf(t.normalize("NFKC"))) {
      if (SIZE_WIDE_RE.test(c) && !PART_WIDE_RE.test(c) && !NOT_PARTICULAR_RE.test(c) && !/\d\s*(?:畳|帖|㎡|平米|m2)/.test(c) && !size.includes(c)) size.push(c.slice(0, 30));
    }
  }
  return { age, size };
}

/** 段の1行に添える字（無ければ ""）。事実だけ・お客様への文ではない */
export function turnAgeSizeLine(newerTexts: ReadonlyArray<string | null | undefined>): string {
  const r = turnAgeSizeOf(newerTexts);
  const bits = [
    ...r.age.map((a) => `築${a.years}年以内${a.newBuild ? "（新築の希望）" : ""}「${a.text}」`),
    ...r.size.map((s) => `広さ「${s}」（数なし＝㎡・帖に決めつけず、人数や広さを確かめる）`),
  ];
  return bits.length ? `フォームより後の発言で足した条件（検索の値にはまだ入っていない）: ${bits.join("・")}` : "";
}
