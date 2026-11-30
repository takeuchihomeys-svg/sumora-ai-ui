// app/lib/guarantor-contact-filled.ts — 緊急連絡先・連帯保証人の欄に値を書いたお客様の通か（純関数・台帳 #882）
//
// 2026-11-30 作業員A（統括役の決め 11/30・申込の線 APPLICATION_LINE_DOCS_ONLY の続き）:
//   9b9b81ba 10-08 の実物: 【申込へ】の後に「緊急連絡先」の欄と携帯の番号を書いた11行の通が届いたが、記入済みの申込フォームの判定（isFilledApplicationForm）に当たらず、
//   書類だけの線ではそこに線が引かれなかった。→ 欄（緊急連絡先・連帯保証人）＋値（名前・続柄・電話番号のどれか）がある通は申込の記録に数える（安全の側）。
//   当てないもの: 欄の名前を聞くだけの通・お客様の問い（「緊急連絡先って要りますか」「父でも大丈夫ですか？」）・空の記入欄（値の無い型紙）。
//   見るのはお客様の通だけ（呼び出し側が sender=customer で絞る）。

const LABEL_RE = /緊急連絡先|連帯保証人/;
const REL_WORDS = "実父|実母|義父|義母|祖父|祖母|叔父|叔母|伯父|伯母|父親|母親|配偶者|父|母|兄|姉|弟|妹|夫|妻|息子|娘|友人|知人";
/** 続柄の値（「続柄：父」「（母）」「・父」「関係 兄」） */
const REL_VALUE_RE = new RegExp(`(?:続柄|関係)\\s*[:：は]?\\s*(?:${REL_WORDS})|[（(]\\s*(?:${REL_WORDS})\\s*[）)]|(?:^|[\\s・:：、])(?:${REL_WORDS})(?=\\s*(?:$|[\\s、。・）)]))`, "m");
/** 名前の欄の値（欄の名前の後に、別の欄の名前・記号でない2字以上） */
const NAME_VALUE_RE = /(?:氏名|お名前|名前|フリガナ|ふりがな)\s*[:：]?\s*(?![・\s]|氏名|お名前|名前|続柄|電話|住所|フリガナ|ふりがな|生年月日)[^\s:：?？・、。]{2,}/;
const QUESTION_RE = /[?？]|ですか|ますか|でしょうか|要り|いります|必要|大丈夫/;

/** 電話番号の値（0 から始まる 10〜11桁・区切りの有無を問わない） */
export function hasPhoneValue(text: string): boolean {
  const t = text.normalize("NFKC");
  for (const m of t.matchAll(/0\d[\d\-‐ー−\s]{8,14}\d/g)) {
    const d = m[0].replace(/\D/g, "");
    if (d.length === 10 || d.length === 11) return true;
  }
  return false;
}

export function isGuarantorContactFilled(text: string | null | undefined): boolean {
  const t = String(text ?? "").normalize("NFKC");
  if (!LABEL_RE.test(t)) return false;
  // 電話番号の値があれば（問いの形でも）数える＝番号は個人の値そのもの
  if (hasPhoneValue(t)) return true;
  // 名前・続柄の値だけの時は、問いの形でない・2行以上（欄に書いた形）の時だけ
  if (QUESTION_RE.test(t)) return false;
  if (t.split(/\n/).filter((l) => l.trim()).length < 2) return false;
  return REL_VALUE_RE.test(t) || NAME_VALUE_RE.test(t);
}
