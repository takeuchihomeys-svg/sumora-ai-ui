// scripts/lib/__tests__/area-read-judge.test.ts — エリアの読み取りの物差しの判定（作業員S・2026-12-12）
// npx tsx scripts/lib/__tests__/area-read-judge.test.ts
import { judgeAreaRead, areaMentionsOf, areaSectionOf } from "../area-read-judge";
import { readAreaRanges } from "../../../app/lib/area-range-from-to";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const B375 = "入居時期　急ぎ\n家賃は15万ぐらい\n1LDK\n築浅\n梅田から堀江ぐらいまでならどこでも\n10分以内\nできるだけ初期費用は安くしたい\n現在、任意整理中なんですがいけますか？";
{
  const v = judgeAreaRead(B375, { desired_area: "入居時期・急ぎ" });
  t("b375bb14 直す前: 誤った欄の語＋範囲の取りこぼし", !v.ok && v.misses.includes("wrong_field") && v.misses.includes("range"), v);
  const v2 = judgeAreaRead(B375, { desired_area: "梅田・大阪・西梅田・北新地・淀屋橋・本町・心斎橋・肥後橋・四ツ橋・西長堀・桜川・西大橋" });
  t("b375bb14 直した後: 読めた", v2.ok, v2);
}
t("地域の無い文は分母に入れない", judgeAreaRead("よろしくお願いします！", { desired_area: null }).noArea);
t("フォームの⑤だけを見る（⑧の駅は数えない）", areaMentionsOf("⑤【ご希望のエリア・駅名】⇒十三\n⑥【ご希望の駅徒歩分数】⇒10分\n⑧【その他】⇒天王寺の会社").map((m) => m.word).join() === "十三");
t("画像の文字起こしは外す", !areaSectionOf("条件は梅田\n[画像] 【物件の画面】 天王寺 徒歩5分").includes("天王寺"));
t("NG の語は希望に数えない", !areaMentionsOf("淀川方面はNG 堺筋本町").some((m) => m.word === "淀川"));
t("線の前置き（中央線吉田）は線で数えない", !areaMentionsOf("中央線吉田、荒本").some((m) => m.kind === "line"));
t("京橋行きやすい は通勤先（commute_station で受ける）", judgeAreaRead("京橋行きやすいエリア", { desired_area: "都島区", commute_station: "京橋駅" }).ok);
t("駅の取りこぼし", !judgeAreaRead("桜川駅、長堀橋駅", { desired_area: "桜川" }).ok);
// 2026-12-12 作業員S2: 物件名（建物の名）の中の駅の名は地域として数えない（物差しの偽陽性）
{
  const words = (t: string) => areaMentionsOf(t).map((m) => m.word);
  t("ボヌール尼崎・MAXIV尼崎 は数えない", !words("ボヌール尼崎とMAXIV尼崎の空きありますか").includes("尼崎"), words("ボヌール尼崎とMAXIV尼崎の空きありますか"));
  t("H-maison千船 は数えない", !words("H-maison千船の写真ください").includes("千船"));
  t("シーズンフラッツ心斎橋イースト は数えない", !words("シーズンフラッツ心斎橋イースト気になってます").includes("心斎橋"));
  t("物件名の駅だけの文は分母に入れない", judgeAreaRead("ハルカス武庫川の初期費用教えてください", { desired_area: "大物" }).noArea);
  t("JR尼崎 は駅のまま", words("JR尼崎あたりで").includes("尼崎"), words("JR尼崎あたりで"));
  t("梅田エリア は駅のまま", words("梅田エリアで探してます").includes("梅田"));
  t("物件名と希望の駅が同じ文: 希望の駅だけ数える", words("アクシリア尼崎もいいですが杭瀬で探してます").join() === "杭瀬", words("アクシリア尼崎もいいですが杭瀬で探してます"));
  t("ふつうの駅の並びはそのまま", words("千船・杭瀬・大物").length === 3);
  t("御堂筋線or四ツ橋 の or は並べる語（959bfb80）", words("御堂筋線or四ツ橋").includes("四ツ橋"), words("御堂筋線or四ツ橋"));
  t("リノン天王寺北（96f67a98）・レジデンス放出（ae321772）は物件名", !words("リノン天王寺北に関しては間取りが微妙").includes("天王寺") && !words("レジデンス放出の見積もりと空室状況").includes("放出"));
}
// 2026-12-12 夜 作業員S2: 送った物件を指す行の駅は数えない／範囲の間の駅は語で照らす（字の一部で当てない）
{
  const words = (t: string) => areaMentionsOf(t).map((m) => m.word);
  const E815 = "最寄りは、阪神線で 千船・杭瀬・大物・阪神尼崎・出屋敷・尼崎センタープール・武庫川\n送っていただいた、千船・武庫川・神田南通・歌島橋・塚本の物件の内装写真送ってほしいです";
  t("e8154cab: 送っていただいた…の物件の行の塚本は数えない", !words(E815).includes("塚本") && words(E815).includes("杭瀬"), words(E815));
  t("お部屋の写真・号室の行も外す", !words("天満のお部屋の写真ください").includes("天満") && !words("十三 302号室の空きは").includes("十三"));
  t("ふつうの希望の行は残す（梅田周辺で物件探してます）", words("梅田周辺で物件探してます").includes("梅田"));
  t("フォームの⑤は外さない", areaMentionsOf("⑤【ご希望のエリア・駅名】⇒送っていただいた十三の物件の辺り\n⑥【ご希望の駅徒歩分数】⇒10分").length === 1);
  const CD05 = "1.12月 2.3万〜8 3 25平米以上 4 20年以下 5 江坂〜西田辺 野田阪神〜小路 玉出〜西梅田 田辺〜野江内代 九条〜深江橋 大正〜京橋 動物園前〜天神橋筋六丁目 6 10分 7 15万 8 バストイレ別";
  const raw = judgeAreaRead(CD05, { desired_area: "江坂〜西田辺・野田阪神〜小路・玉出〜西梅田・田辺〜野江内代・九条〜深江橋・大正〜京橋・動物園前〜天神橋筋六丁目" });
  t("cd0503c7: 範囲の文字のまま保存＝7区間とも読めていない（西梅田の梅田で当てない）", !raw.ok && raw.missedWords.length === 7, raw.missedWords);
  const opened = judgeAreaRead(CD05, { desired_area: [...new Set(readAreaRanges(areaSectionOf(CD05)).flatMap((r) => r.stations))].join("・") });
  t("cd0503c7: 駅に開いた物は読めた", opened.ok, opened.missedWords);
}
console.log(`area-read-judge: ${pass} ok / ${fail} ng`);
if (fail) process.exit(1);
