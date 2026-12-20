// 物件名の照合（property-building-match.ts・2026-12-11 作業員F）。実物の表記（建物名は会話に出た物件の名前・お客様の名前は無い）
// 実行: npx tsx app/lib/__tests__/property-building-match.test.ts
import { normPropText, propertyKeyOf, sameBuilding, textNamesBuilding, textNamesProperty, textNamesOtherProperty } from "../property-building-match";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, d?: unknown) => { if (ok) pass++; else { fail++; console.log("  NG  " + n + (d !== undefined ? "  " + JSON.stringify(d) : "")); } };

// ローマ数字・全角・空白
t("Ⅶ と VII と 7 を揃える", normPropText("スプランディッド新大阪Ⅶ") === normPropText("スプランディッド新大阪VII") && normPropText("スプランディッド新大阪VII") === normPropText("スプランディッド新大阪7"), normPropText("スプランディッド新大阪Ⅶ"));
t("英字に挟まれたローマ数字は触らない（MAXIV）", normPropText("MAXIV尼崎806").startsWith("MAXIV"));
t("末尾の I は 1", normPropText("エクセルエルI") === "エクセルエル1");
t("号室を外す", propertyKeyOf("GrandPaseo south 302号室").building === normPropText("GrandPaseo south") && propertyKeyOf("GrandPaseo south 302号室").room === "302");
t("号室 0203 は 203", propertyKeyOf("アーバングランデ新大阪 0203号室").room === "203");
t("階の書き方を外す", propertyKeyOf("ラブニール西長堀パークフロント(10階)").building === normPropText("ラブニール西長堀パークフロント"));

// 54f412ce: 新大阪Ⅶ と 新大阪VI は別の建物
t("54f412ce: Ⅶ と VI は別の建物", !sameBuilding("スプランディッド新大阪Ⅶ", "スプランディッド新大阪VI 305号室"));
t("Ⅶ と VII は同じ建物", sameBuilding("スプランディッド新大阪Ⅶ", "スプランディッド新大阪VII 201号室"));
t("54f412ce: 文の VI は Ⅶ を指さない", !textNamesBuilding("【スプランディッド新大阪VI 305号室】 初期費用さらに 🌟70,000円割引させて頂き", "スプランディッド新大阪Ⅶ"));
t("番号の無い名前の後ろに数字が続けば別の建物", !textNamesBuilding("スプランディッド新大阪6 305号室", "スプランディッド新大阪"));
t("空白の違いは同じ", textNamesBuilding("お送り頂きましたGrand Paseo south は現在募集中のお部屋ございませんでした", "GrandPaseo south 302号室"));

// 37677382: 号室だけの一致は一致にしない
t("37677382: 号室 102 だけでは前の物件を指さない", !textNamesProperty("【ハルカス武庫川 102号室】 初期費用さらに 🌟31,000円割引させて頂き", "ザカラー東本町B棟 102号室"));
t("建物と号室が合えば指す", textNamesProperty("ザカラー東本町B棟 102号室のお申し込みさせて頂きます", "ザカラー東本町B棟 102号室"));
t("同じ建物の別の号室は指さない", !textNamesProperty("スプランディッド大阪EAST 202号室", "スプランディッド大阪EAST 902号室"));
t("別の物件: 名前の分かる別の建物", textNamesOtherProperty("【ハルカス武庫川 102号室】お見積書", "ザカラー東本町B棟 102号室", ["ハルカス武庫川 102号室"]));
t("別の物件: 号室の数字だけでは別にしない", !textNamesOtherProperty("102号室と203号室のご案内", "ザカラー東本町B棟 102号室"));
t("別の物件: 同じ建物の別の号室", textNamesOtherProperty("スプランディッド大阪EAST 202号室も空いております", "スプランディッド大阪EAST 902号室"));
t("別の物件: 前の物件だけ", !textNamesOtherProperty("セレニテ梅田北グランデ 1401号室 初期費用", "セレニテ梅田北グランデ 1401号室", ["セレニテ梅田北グランデ 1401号室"]));

console.log(`property-building-match: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
