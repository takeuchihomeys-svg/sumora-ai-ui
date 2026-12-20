// app/lib/__tests__/search-condition-view.test.ts — 検索の見立て（#820 案A・記録だけ・2026-11-27 作業員A）
//   実行: npx tsx app/lib/__tests__/search-condition-view.test.ts
//   文は本番の会話の言い方（お客様の名前・物件名は入れない）
import { rentBasisOf, fieldStrengthsOf, buildSearchConditionView, inclusiveRentRisk, searchConditionViewOn } from "../search-condition-view";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`); } };

t("駐車場と併せて13万＝駐車場込み 13万", (() => { const r = rentBasisOf(["②ご希望家賃（管理費込み）\n駐車場と併せて13万円（駐車場は近隣でも可）"]); return r?.basis === "with_parking" && r.amountMan === 13; })());
t("共益費込みで家賃15万＝管理費込み 15万", (() => { const r = rentBasisOf(["条件を変えて、共益費込みで家賃15万の物件もご紹介いただけますか？"]); return r?.basis === "with_fee" && r.amountMan === 15; })());
t("フォームの欄「ご希望家賃（管理費込み）」の答え 9〜12万＝管理費込み 12万（上の端）", (() => { const r = rentBasisOf(["②ご希望家賃（管理費込み）\n9〜12万円\n③ご希望間取り"]); return r?.basis === "with_fee" && r.amountMan === 12 && r.from === "form_label"; })());
t("込みの言い方が無ければ null", rentBasisOf(["②5〜7\n③1LDK", "家賃は8万までで"]) === null);
t("新しい通が優先", rentBasisOf(["共益費込みで12万", "駐車場と併せて14万で"])?.basis === "with_parking");

const st = fieldStrengthsOf(["できれば新築がいいです", "家賃は絶対10万以内でお願いします", "駅から10分以上でも大丈夫です"]);
t("強さ: 築はできれば・家賃は絶対・徒歩はでも大丈夫", st.find((x) => x.field === "age")?.strength === "soft" && st.find((x) => x.field === "rent")?.strength === "must" && st.find((x) => x.field === "walk")?.strength === "soft");
t("強さの言葉が無い文は数えない", fieldStrengthsOf(["1LDKで探しています"]).length === 0);

const v = buildSearchConditionView({ customerTexts: ["駐車場と併せて13万円（駐車場は近隣でも可）"], rentMaxYen: 130000, nowIso: "2026-11-27T00:00:00Z" });
t("込みの金額をそのまま家賃の上限に（差 0）＝疑いあり", v.rentGapMan === 0 && inclusiveRentRisk(v));
t("上限が込みの分だけ下がっていれば疑いなし", !inclusiveRentRisk(buildSearchConditionView({ customerTexts: ["駐車場と併せて13万円"], rentMaxYen: 110000, nowIso: "x" })));
t("既定 off", !searchConditionViewOn({}) && searchConditionViewOn({ SEARCH_CONDITION_VIEW: "on" }));
const ai = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "aix-action-items.ts"), "utf8");
t("配線: on の時だけ・命令の payload.search_view に（新しい命令・未着手の命令の両方）・検索の欄は変えない", ai.includes("sv.searchConditionViewOn()") && (ai.match(/search_view: searchView/g) ?? []).length === 2);
// 2026-12-04 作業員A（#820 のつなぎ）: 段の読みの直し（CONDITION_TIERS_BARE_UNITS・作業員D）を見立てにも通す（フォームの欄の答えの実物の形）
{
  const FORM = (v: string) => `（ご希望のお部屋探しご条件）\n①【ご希望の間取り】⇒1K\n②【ご希望家賃（管理費込み）】⇒${v}\n⑤【ご希望のエリア・駅名】⇒難波`;
  const B = (v: string) => rentBasisOf([FORM(v)], { bareUnits: true });
  t("off の答えは今のまま（「8万から11万」は 8・「95,000円」は 95）", rentBasisOf([FORM("8万から11万")])?.amountMan === 8 && rentBasisOf([FORM("95,000円")])?.amountMan === 95);
  t("bare: 「8万から11万」＝上の 11万・欄の答え", (() => { const r = B("8万から11万"); return r?.amountMan === 11 && r.from === "form_label" && r.basis === "with_fee"; })());
  t("bare: 「95,000円」＝9.5万", B("95,000円")?.amountMan === 9.5);
  t("bare: 「120,000円」＝12万", B("120,000円")?.amountMan === 12);
  t("bare: 「5万〜6.5位」＝6.5万", B("5万〜6.5位")?.amountMan === 6.5);
  t("bare: 「45000~50000」＝5万", B("45000~50000")?.amountMan === 5);
  t("bare: 「13万円〜◯万円」は上が読めない＝金額なし", (() => { const r = B("13万円〜◯万円"); return r?.basis === "with_fee" && r.amountMan === null; })());
  t("bare: 「9〜12万円」＝12万（off と同じ）", B("9〜12万円")?.amountMan === 12 && rentBasisOf([FORM("9〜12万円")])?.amountMan === 12);
  t("bare: 文の「駐車場と併せて13万円」＝駐車場込み 13万（off と同じ）", (() => { const r = rentBasisOf(["駐車場と併せて13万円"], { bareUnits: true }); return r?.basis === "with_parking" && r.amountMan === 13; })());
  t("bare: 文の「共益費込みで家賃15万」＝15万（off と同じ）", rentBasisOf(["共益費込みで家賃15万の物件も"], { bareUnits: true })?.amountMan === 15);
  t("bare: 込みの言い方が無ければ null（off と同じ）", rentBasisOf(["②5〜7\n③1LDK", "家賃は8万までで"], { bareUnits: true }) === null);
  // 2026-12-04 朝: 段の読み（readRent）にそろえた後の切り出しの守り（監査の実物の形）
  t("bare: 欄の答えが空で次の欄が「3【希望の広さ・間取り】」＝金額なし（3万にしない）", (() => { const r = rentBasisOf(["②【ご希望家賃（管理費込み）】⇒\n3【希望の広さ・間取り】⇒30平米以上"], { bareUnits: true }); return r?.basis === "with_fee" && r.amountMan === null; })());
  t("bare: 「共益費込み）初期費用30万まで」＝金額なし（費用の数を家賃にしない）", rentBasisOf(["②【ご希望家賃（共益費込み）】⇒初期費用30万まで"], { bareUnits: true })?.amountMan === null);
  t("bare: 答えが次の行「②ご希望家賃（管理費込み）\\n9〜12万円」＝12万", rentBasisOf(["②ご希望家賃（管理費込み）\n9〜12万円\n③ご希望間取り"], { bareUnits: true })?.amountMan === 12);
  t("bare: 同じ行の後ろの欄は読まない「6~7 3ご希望間取り 1K」＝7万", rentBasisOf(["②【ご希望家賃（管理費込み）】⇒6~7 3ご希望間取り 1K"], { bareUnits: true })?.amountMan === 7);
  t("bare: 「7.8万 3ご希望間取り」＝7.8万（小数点を欄の番号にしない）", rentBasisOf(["②ご希望家賃(管理費込み)7.8万 3ご希望間取り1K、1DK"], { bareUnits: true })?.amountMan === 7.8);
  t("bare: 文「管理費込で¥107,000で」＝10.7万", rentBasisOf(["管理費込で¥107,000で おさまりそうなので確認お願いします"], { bareUnits: true })?.amountMan === 10.7);
  t("見立ては CONDITION_TIERS_BARE_UNITS で切り替わる（上限 11万と込み 11万＝疑いあり／off は差 3万）", (() => {
    const on = buildSearchConditionView({ customerTexts: [FORM("8万から11万")], rentMaxYen: 110000, nowIso: "x", env: { CONDITION_TIERS_BARE_UNITS: "on" } });
    const off = buildSearchConditionView({ customerTexts: [FORM("8万から11万")], rentMaxYen: 110000, nowIso: "x", env: {} });
    return on.rentGapMan === 0 && inclusiveRentRisk(on) && off.rentGapMan === 3 && !inclusiveRentRisk(off);
  })());
}
// 2026-12-12 作業員N: 画像の書き起こし（実物 7822e109 11/17・名前は伏せた）は bareUnits の時に読まない。お客様の文の読みは今まで通り
{
  const img = "[画像] 【物件の画面（SNS・広告）】 【LINEメッセージスクリーンショット】 スモラ担当者からの提案： ⭐Tio Verde 202号室 新築・ペット飼育可能・家賃管理費込み96,000円で、〇〇様にかなりオススメ出来るお部屋となります！！";
  t("画像の書き起こしは bareUnits で家賃の上限にしない", rentBasisOf([img], { bareUnits: true }) === null);
  t("画像の書き起こしの後のお客様の文は読む", rentBasisOf([img, "管理費込み) 10万前後"], { bareUnits: true })?.amountMan === 10);
}
console.log(`search-condition-view: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
