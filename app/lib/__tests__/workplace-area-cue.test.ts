// app/lib/__tests__/workplace-area-cue.test.ts — 地域の手がかり（職場・〇〇寄り・〇〇線も視野）→ 条件の変更の案（2026-12-08 作業員A・案 B）
//   実例は本番の形を伏せた物（fd241181・6c9dd6b7 の形・名前と住まいの地名は変えた）
// 実行: npx tsx app/lib/__tests__/workplace-area-cue.test.ts
import { readWorkplaceAreaCue as read0, workplaceCueStaffLine, mayHaveWorkplaceCue } from "../workplace-area-cue";
import { buildStationTokenIndex } from "../station-token-index";

// D の正本（station_map の確かな行）の形の見本。天六・淀川区のような言い方は表に無い＝駅にしない（推測しない）
const L = ["x線"];
const idx = buildStationTokenIndex(["南森町", "天満", "扇町", "難波", "心斎橋", "本町", "寺田町", "梅田", "天神橋筋六丁目", "新大阪"].map((token) => ({ token, confidence: 100, source: "hardcoded", realpro_lines: L })));
const readWorkplaceAreaCue = (t: string) => read0(t, idx);

let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };

// 実例1（fd241181 の形）: 職場の駅3つ＋JR 沿線も視野
const a = readWorkplaceAreaCue("ありがとうございます！ あと職場が南森町、天満、扇町が近いみたいなので高いかもですがJR沿線も視野に入れて良いかなって感じです");
t("実例1: 通勤先の案に南森町・天満・扇町", !!a && a.proposals.some((p) => p.field === "commute" && ["南森町駅", "天満駅", "扇町駅"].every((x) => p.value.includes(x))), a);
t("実例1: 希望エリアに JR沿線 を足す案", !!a && a.proposals.some((p) => p.field === "area_station" && p.op === "add" && p.value.includes("JR沿線")), a);
t("実例1: スタッフの1行", !!a && workplaceCueStaffLine(a).startsWith("条件の変更の案（要確認）: 通勤先＝南森町駅"), a && workplaceCueStaffLine(a));

// 実例2（6c9dd6b7 の形）: 今の住まい＋職場が難波＋難波寄りの心斎橋や本町側
const b = readWorkplaceAreaCue("すいません、今が〇〇区に住んでいて職場が難波にあります！ なるべく難波寄りの心斎橋や本町側の方が有難いです！！");
t("実例2: 通勤先の案に難波", !!b && b.proposals.some((p) => p.field === "commute" && p.value.includes("難波駅")), b);
t("実例2: 寄せる先（難波・心斎橋・本町）を足す案", !!b && b.proposals.some((p) => p.field === "area_station" && ["難波", "心斎橋", "本町"].every((x) => p.value.includes(x))), b);

// 読まない物
t("管理会社は職場ではない", readWorkplaceAreaCue("管理会社が梅田にあるので鍵の受け取りはそちらです") === null);
t("会社の場所が決まっていない（駅の語なし）", readWorkplaceAreaCue("こんな感じなんですけどね、勤務先がまだ配属決まってないんですよ") === null);
t("申込の書類は読まない", readWorkplaceAreaCue("【お申込者様記入欄】 勤務先が梅田です") === null);
t("物件の資料の画像は読まない", readWorkplaceAreaCue("[画像] 【物件の資料】 勤務先が本町") === null);
t("ただの物件の質問", readWorkplaceAreaCue("この物件はペット可ですか？") === null);
// 他の形
const c = readWorkplaceAreaCue("子どもの学校が寺田町なので、その近くがいいです");
t("学校の駅 → 通勤先の案", !!c && c.proposals.some((p) => p.field === "commute" && p.value.includes("寺田町駅")), c);
const d = readWorkplaceAreaCue("阪急沿線もありです");
t("阪急沿線もあり → 足す案", !!d && d.proposals.some((p) => p.field === "area_station" && p.value.includes("阪急沿線")), d);

// D の正本に無い語・町か駅か決め待ちの語
// 竹内さん 12/08 夕: 町の語は D の表（townWordStations）の近くの駅で。堀江駅は作らない
const e = readWorkplaceAreaCue("職場が堀江なのでその近くで探しています");
t("堀江 → 近くの駅（西長堀・桜川…）を通勤先の案に・堀江駅は作らない・要確認にしない", !!e && e.townPending.length === 0 && e.proposals.some((p) => p.field === "commute" && p.value.includes("西長堀駅") && p.value.includes("桜川駅")) && !e.proposals.some((p) => p.value.includes("堀江駅")), e);
t("堀江の1行に「堀江は近くの駅（…）で」", !!e && workplaceCueStaffLine(e).includes("堀江は近くの駅（西長堀・桜川・西大橋・四ツ橋・心斎橋）で") && !workplaceCueStaffLine(e).includes("竹内さんに確認"), e && workplaceCueStaffLine(e));
const e2 = readWorkplaceAreaCue("なるべくミナミ寄りが良いです");
t("ミナミ寄り → 足す案に なんば・心斎橋（正本の別名で寄る駅は寄せて重ねない）", !!e2 && e2.proposals.some((p) => p.field === "area_station" && p.value.includes("心斎橋")) && !!e2.townStations["ミナミ"], e2);
const e3 = readWorkplaceAreaCue("職場が新町周辺です");
t("新町周辺 → 新町の近くの駅", !!e3 && e3.proposals.some((p) => p.field === "commute" && p.value.includes("阿波座駅")) && !!e3.townStations["新町"], e3);
t("町の語の無い通に townStations は空", !!a && Object.keys(a.townStations).length === 0, a);
// 天六は正本の別名（osaka-geo の normStation）で天神橋筋六丁目に寄る＝推測ではない
const f = readWorkplaceAreaCue("職場が天六あたりです");
t("正本の別名（天六→天神橋筋六丁目）", !!f && f.proposals.some((p) => p.value.includes("天神橋筋六丁目駅")), f);
const g = readWorkplaceAreaCue("職場が淀川区の方です");
t("区の名前（淀川区）は駅にしない", g === null, g);
const h = readWorkplaceAreaCue("職場が高槻市天王町付近です");
t("表に無い駅（高槻市）は推測で駅にしない", h === null || !h.proposals.length, h);
t("駅の表が読めない時は何も出さない", read0("職場が梅田です", null) === null);
t("下見: 職場の語あり・家賃だけ・最寄りは無し", mayHaveWorkplaceCue("職場が梅田です") && !mayHaveWorkplaceCue("家賃は8万までです") && !mayHaveWorkplaceCue("梅田駅が最寄りです"));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
