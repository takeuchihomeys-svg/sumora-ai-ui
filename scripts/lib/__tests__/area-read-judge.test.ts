// scripts/lib/__tests__/area-read-judge.test.ts — エリアの読み取りの物差しの判定（作業員S・2026-12-12）
// npx tsx scripts/lib/__tests__/area-read-judge.test.ts
import { judgeAreaRead, areaMentionsOf, areaSectionOf } from "../area-read-judge";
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
console.log(`area-read-judge: ${pass} ok / ${fail} ng`);
if (fail) process.exit(1);
