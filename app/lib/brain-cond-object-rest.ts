// app/lib/brain-cond-object-rest.ts — 指し示し・持ち込み・送った範囲の文を除いた「残り」に、お客様の条件・希望の言い方があるか（純関数・画面からも読める＝重い import をしない）
// 2026-12-09 深夜 作業員L2代目（統括役の頼み・q565 守り BRAIN_COND_OBJECT_GUARD を過去の下書きに当て直した結果）:
//   scripts/audit-sent-scope-similar.ts（120日）の型 B＝「守りが当たるのにスタッフは条件の約束・探し直しをした」12番は、
//   どれも同じ連投の別の文でお客様が条件・希望を言っていた（「1ldk 鶴橋今里あたり希望です」＋持ち込み・条件のフォーム＋画像・
//   「こんなかんじがいいです」＋URL・「このあたりありましたら一緒に」＋画像 等）。守りは指し示しの文だけを見て、その文を見落としていた。
//   作業員F の BRAIN_COND_OBJECT_SOURCE（brain-cond-object-source.ts）は同じ「残り」の見方（kept）を持っていたので、行の網をここに移して2つの守りでそろえる。
//   ここは readConditionStatements（地図のデータを読む）を使わず、軽い語の網だけ＝reply-context（画面からも読まれる）から使える。
import { brainCondPointsAtObject, SENT_SCOPE_RE, type BrainCondObjectReason } from "./brain-cond-object-guard";

/** 指し示し・持ち込みの行（これを除いた残りに条件の言い方があるかを見る） */
export const POINTER_LINE_RE = /(?:^|[\s、。！!？?])(?:ここ|こちら|この(?:物件|お部屋|部屋))(?:は|って|の|なら|なんです|です|も)|^\s*(?:\[画像\]|【物件の)|https?:\/\//;
/** お客様の希望の言い方（readConditionStatements が読まない形も拾う＝残す側に倒す） */
//   2026-12-09 試験の問題に当てて足した（作業員F）: 指し示しの行と別に「〜物件ってどんな感じですか」「10月後半に入れるところとかありますか」（新しく探す問い・q183/q092）
export const WISH_LINE_RE = /(?:とこ|ところ|物件|お?部屋|家)(?:が|の方が)?(?:いい|良い|希望)|(?:で|を)(?:探して|お願い)|希望(?:です|で|は)|(?:以内|以下|まで)(?:で|が)|(?:物件|お?部屋|ところ|とこ)(?:って|とか|は)?(?:あんまり|あまり|他に|ほかに)?(?:どんな|あります|ありません|ないです|ない(?:でしょう)?か|ないですかね)/;
/** 2026-12-09 作業員L2代目（型 B の残り3番）: 「こんなかんじがいいです」（似た物を探す）・「このあたりありましたら一緒に」「この辺りも気になって」（場所の希望） */
export const WISH_EXTRA_RE = /こんな(?:かんじ|感じ)(?:が|の)|ありましたら|あれば(?:お願い|教え|送|一緒)|この(?:辺り|あたり|へん|辺)/;
/** 軽い条件の言い方（readConditionStatements の代わり・画面から読める形）: 条件のフォーム・「〇万以下／まで」・「1DKで」「2LDKの部屋」・「〜とかないでしょうか」
 *  語だけ（「6.75万」「2LDK」「オートロック」「築9年」）は持ち込みの画像の読み取りの文字（[画像] の通の2行目から先）にも出るので使わない
 *  （1回目の当て直しで、読み取りの文字の家賃・間取り・設備で守りが外れた番が 76 出た・3bc32fb5 の元の外れも外れた） */
export const LIGHT_COND_RE = /【ご入居|ご希望の|お探し中|^\s*[①②③④⑤⑥⑦⑧⑨⑩]\s*\S|(?<![\d.])\d+(?:\.\d+)?\s*万(?:円)?(?:以下|以内|まで|くらい|前後|が限界)|(?<![\dA-Za-z])[1-5]\s*(?:S?LDK|DK|K)\s*(?:で|が|の(?:お?部屋|物件|ところ|とこ))|とか(?:ない|無い)(?:です|でしょう)か|(?:所|ところ|とこ)(?:とか|って|は)?(?:あり|有り)ますか/im;

/** 指し示し・持ち込み・送った範囲の文を除いた残り */
export function condObjectRestText(raw: string | null | undefined): string {
  const own = String(raw ?? "").normalize("NFKC");
  // URL は行ごと落とさず URL だけ除く（「URL 11月から見学可能です。URL この辺りも気になって」の後ろの文を残す）。画像・資料の読み取りの行は今までどおり落とす
  return own.split(/\n|(?<=[。！!？?])/)
    .map((l) => (/^\s*(?:\[画像\]|【物件の)/.test(l) ? l : l.replace(/https?:\/\/\S+/g, " ")).trim())
    .filter((l) => l && !POINTER_LINE_RE.test(l) && !SENT_SCOPE_RE.test(l)).join("\n");
}
/** 残りに希望の言い方があればその語（無ければ null）。light=true の時は軽い条件の語も見る */
export function condObjectRestWish(restText: string, light: boolean): string | null {
  if (!restText) return null;
  const w = WISH_LINE_RE.exec(restText) ?? WISH_EXTRA_RE.exec(restText) ?? (light ? LIGHT_COND_RE.exec(restText) : null);
  return w ? w[0] : null;
}

/**
 * BRAIN_COND_OBJECT_GUARD の当たり（reply-context ④・generate-reply の条件の注）: 指し示し・持ち込み・送った範囲の番で、
 * 残りに条件・希望の言い方が無い時だけ理由を返す（ある時は null＝ブレインの条件の変更を残す）
 */
export function brainCondGuardReason(raw: string | null | undefined, opts: { sentAny: boolean }): BrainCondObjectReason | null {
  const reason = brainCondPointsAtObject(raw, opts);
  if (!reason) return null;
  return condObjectRestWish(condObjectRestText(raw), true) ? null : reason;
}
