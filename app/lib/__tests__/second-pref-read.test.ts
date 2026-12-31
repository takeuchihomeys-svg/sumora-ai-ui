// app/lib/__tests__/second-pref-read.test.ts — お客様が書いた「第N希望」の読み（second-pref-read.ts・2026-12-27 統括役・KB 8438b72d）
//   合成データ（本番の2人の言い方の形だけを写し、駅・間取り・言葉は替えた）。本番の会話の字は使わない。
import { readRankLabels, rankTextsOf, rankItemsOf } from "../second-pref-read";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const texts = (s: string) => rankTextsOf(readRankLabels(s));

// ── 言葉が後ろに付く形（後の発言の形）
{
  const s = "クローゼットは広めが希望。 2DKが第1希望どこも無ければ1LDKが第2希望でお願いします。";
  const r = readRankLabels(s);
  t("後ろの形: 第1＝2DK・第2＝1LDK", JSON.stringify(rankTextsOf(r)) === JSON.stringify({ first: "2DK", second: "1LDK", third: null }), rankTextsOf(r));
  t("後ろの形: 前の文は残りの字に（第一の読みに使う）", !!r && r.rest.includes("クローゼットは広めが希望") && !r.rest.includes("1LDK"), r?.rest);
  t("後ろの形: 頭のつなぎ「どこも無ければ」を値に入れない", r?.segs[1]?.text === "1LDK", r?.segs);
  t("後ろの形: shape は after", !!r && r.segs.every((x) => x.shape === "after"), r?.segs);
}
t("後ろの形（読点）: 1DKが第1希望、1Kが第2希望です", JSON.stringify(texts("1DKが第1希望、1Kが第2希望です")) === JSON.stringify({ first: "1DK", second: "1K", third: null }), texts("1DKが第1希望、1Kが第2希望です"));
t("後ろの形（は）: 江坂は第一希望で、桃山台は第二希望です", texts("江坂は第一希望で、桃山台は第二希望です").second === "桃山台", texts("江坂は第一希望で、桃山台は第二希望です"));

// ── 言葉が前に付く形（フォームの欄の形）
{
  const s = "第一希望 江坂駅〜緑地公園駅 第二希望 千里中央駅、桃山台駅 第三希望 豊中駅周辺";
  const r = readRankLabels(s);
  t("前の形: 第1・第2・第3", JSON.stringify(rankTextsOf(r)) === JSON.stringify({ first: "江坂駅〜緑地公園駅", second: "千里中央駅、桃山台駅", third: "豊中駅周辺" }), rankTextsOf(r));
  t("前の形: 全部が言葉の値＝残りの字は空", r?.rest === "", r?.rest);
}
t("前の形（は・読点）: 第1希望は1DK、第2希望は1K", JSON.stringify(texts("第1希望は1DK、第2希望は1K")) === JSON.stringify({ first: "1DK", second: "1K", third: null }), texts("第1希望は1DK、第2希望は1K"));
t("前の形（全角・コロン）: 第２希望：梅田駅周辺", texts("第２希望：梅田駅周辺").second === "梅田駅周辺", texts("第２希望：梅田駅周辺"));
t("前の形（漢数字・で）: 第二希望は難波で探してください", texts("第二希望は難波で探してください").second === "難波", texts("第二希望は難波で探してください"));
{
  const r = readRankLabels("本町・堺筋本町（第2希望 心斎橋）");
  t("括弧の中の第2希望: 第2＝心斎橋", rankTextsOf(r).second === "心斎橋", rankTextsOf(r));
  t("括弧の中の第2希望: 残りの字に第2を混ぜない・空の括弧を残さない", r?.rest === "本町・堺筋本町", r?.rest);
}
t("フォームの続き（丸数字で止まる）: …第二希望 吹田駅 ⑥【徒歩】10分", texts("第一希望 茨木駅 第二希望 吹田駅 ⑥【ご希望の駅徒歩分数】⇒10分").second === "吹田駅", texts("第一希望 茨木駅 第二希望 吹田駅 ⑥【ご希望の駅徒歩分数】⇒10分"));
t("改行で止まる", texts("第1希望 本町\n第2希望 心斎橋\n家賃は8万まで").second === "心斎橋", texts("第1希望 本町\n第2希望 心斎橋\n家賃は8万まで"));

// ── 第二希望は無い（お客様が言った）
{
  const r = readRankLabels("第1希望は本町です。第2希望は特にないです");
  t("第2希望は特にない → secondNone・第2の値なし", !!r && r.secondNone && rankTextsOf(r).second === null, r);
}
t("第二希望はなし → secondNone", readRankLabels("第二希望はなし")?.secondNone === true, readRankLabels("第二希望はなし"));

// ── 読まない（第二希望を作らない）
t("第1希望だけ → null（第一だけの言い方で第二希望を作らない）", readRankLabels("第1希望は1DKです") === null);
t("第2候補（物件の順位）→ null", readRankLabels("第一候補がAハイツ 第2候補がBコートです") === null);
t("第2候補以降で考えている → null", readRankLabels("そのため第2候補以降で考えているので保留でお願いします") === null);
t("「第一希望の物件」「第二希望のお部屋」→ null（物件の話）", readRankLabels("第一希望の物件はAハイツ、第二希望のお部屋はBコートです") === null);
t("言葉の無い文 → null", readRankLabels("1DKか1LDKでお願いします") === null && readRankLabels("") === null && readRankLabels(null) === null);
t("「希望」だけ（第の無い）→ null", readRankLabels("2LDK希望です。家賃は10万希望") === null);

// ── 値の項目（字の形）
const items = (s: string) => rankItemsOf(s).join(",");
t("項目: 1LDK → 間取り", items("1LDK") === "floor_plan", items("1LDK"));
t("項目: ワンルーム → 間取り", items("ワンルーム") === "floor_plan", items("ワンルーム"));
t("項目: 8万まで → 家賃", items("8万まで") === "rent", items("8万まで"));
t("項目: 千里中央駅、桃山台駅 → エリア", items("千里中央駅、桃山台駅") === "area", items("千里中央駅、桃山台駅"));
t("項目: 徒歩10分 → 徒歩（エリアにしない）", items("徒歩10分") === "walk", items("徒歩10分"));
t("項目: 築15年以内 → 築年数", items("築15年以内") === "building_age", items("築15年以内"));
t("項目: 25㎡以上 → 広さ", items("25㎡以上") === "floor_area", items("25㎡以上"));
t("項目: 1K 8万 → 間取り・家賃", items("1K 8万") === "floor_plan,rent", items("1K 8万"));
t("項目: 西区 → エリア", items("西区") === "area", items("西区"));
t("項目: Bコート（物件の名前）→ 無し", items("Bコート") === "", items("Bコート"));

console.log(`second-pref-read: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
