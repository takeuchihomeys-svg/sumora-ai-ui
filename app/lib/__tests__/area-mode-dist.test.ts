// app/lib/__tests__/area-mode-dist.test.ts
// 2026-12-11 作業員C（竹内さん 12/11「駅の部分の距離のところ電車と自転車とかの距離の部分の判断のところの強化 他のパターンがあれば他も」・AREA_MODE_DIST 既定 off）
//   構造: 手段ごとに範囲の形が決まる（電車＝乗り換え無しの到達・徒歩/自転車＝円・km＝円）／off の時は今と同じ／Q1・Q2（竹内さんに聞く）の型は on でも変えない
//   悪い入力: 駅でない語・別の句を挟む・起点の無い km・1つだけの名・長い並び
// 実行: npx tsx app/lib/__tests__/area-mode-dist.test.ts（DB・LLM なし）
import { readAreaPhrases, splitListedStations, areaModeDistOn } from "../area-phrases";
import { guardCommuteMode } from "../commute-mode-guard";

let passed = 0, failed = 0;
function t(name: string, ok: boolean, info?: unknown) {
  if (ok) { passed++; console.log("  ✓ " + name); } else { failed++; console.log("  ✗ " + name + (info !== undefined ? "  " + JSON.stringify(info).slice(0, 300) : "")); }
}
const read = (s: string, on: boolean) => { process.env.AREA_MODE_DIST = on ? "on" : ""; const h = readAreaPhrases(s); process.env.AREA_MODE_DIST = ""; return h; };
const sig = (s: string, on: boolean) => JSON.stringify(read(s, on).map((h) => [h.kind, h.base, h.stations.length]));

console.log("■ スイッチ");
t("既定 off", !areaModeDistOn({}));
t("on で入る", areaModeDistOn({ AREA_MODE_DIST: "on" }));

console.log("■ 構造: 手段ごとの範囲の形（on）");
{
  const d = read("日本橋から電車30分以内", true);
  t("D から＋電車 → ride_minutes（乗り換え無しの到達・起点を含む）", d.length === 1 && d[0].kind === "ride_minutes" && d[0].stations.includes("日本橋") && d[0].stations.length > 20, d.map((h) => h.kind));
  const i = read("本町駅から3駅以内か3キロ以内", true);
  t("I 「か3キロ」→ 前の起点（本町）の円が足される・駅の数で数える形と別の当たり", i.some((h) => h.kind === "stops") && i.some((h) => h.kind === "near" && h.base.includes("本町") && /3km/.test(h.why)), i.map((h) => [h.kind, h.why]));
  const j1 = read("長堀橋心斎橋周辺", true);
  t("J 続けて書いた名 → 2駅の周辺", j1.length === 1 && j1[0].base.length === 2 && ["長堀橋", "心斎橋"].every((s) => j1[0].stations.includes(s)), j1);
  const j2 = read("東大阪市、近鉄八尾や久宝寺付近", true);
  t("J 「や」で並べた名 → 2駅の周辺", j2.some((h) => h.kind === "near" && h.base.includes("近鉄八尾") && h.base.includes("久宝寺")), j2.map((h) => h.base));
}
console.log("■ off は今と同じ");
for (const s of ["日本橋から電車30分以内", "長堀橋心斎橋周辺", "近鉄八尾や久宝寺付近"]) t(`off「${s}」→ 読まない（今と同じ）`, read(s, false).length === 0);
for (const s of ["梅田まで電車で30分程度", "天王寺駅周辺", "梅田と難波の間", "なんば自転車で15分以内エリア", "大阪駅まで乗り換え一回であれば嬉しい"]) t(`on でも今と同じ「${s}」`, sig(s, true) === sig(s, false));

console.log("■ Q1 手段なしの「Xから N分」は「Xまで N分」と同じ電車の読み（2026-12-11 統括役・竹内さんの答えが別なら直す）");
{
  const kara = read("梅田から20分以内", true), made = read("梅田まで20分以内", false);
  t("Q1 on「梅田から20分以内」→ ride_minutes", kara.length === 1 && kara[0].kind === "ride_minutes" && kara[0].base.join() === "梅田", kara.map((h) => h.kind));
  t("Q1 構造: 「から」の駅の組 ＝ 今の「まで」の駅の組（同じ起点・同じ分）", kara.length === 1 && made.length === 1 && [...kara[0].stations].sort().join() === [...made[0].stations].sort().join(), { kara: kara[0]?.stations.length, made: made[0]?.stations.length });
  t("Q1 off「梅田から20分以内」は今と同じ（読まない）", read("梅田から20分以内", false).length === 0);
  t("Q1 「本町駅から通勤30分」も電車の読み", read("本町駅から通勤30分", true).some((h) => h.kind === "ride_minutes" && h.base.includes("本町")));
  for (const s of ["梅田から自転車で15分", "梅田から徒歩10分", "梅田から車で20分", "梅田からバスで20分"]) t(`Q1 悪い入力: 手段のある「${s}」は電車にしない`, !read(s, true).some((h) => h.kind === "ride_minutes"), read(s, true).map((h) => h.kind));
  t("Q1 悪い入力: 駅でない起点（「会社から20分」）は読まない", read("会社から20分", true).length === 0);
}
console.log("■ Q1 同じ文の手段の語（語の並びに関わらず・竹内さん 12/11「文読めば徒歩か自転車の場合も判断できる」）");
{
  const k = (s: string) => read(s, true).map((h) => h.kind);
  t("「大阪駅まで20分ぐらい、自転車で」→ 自転車（電車にしない）", k("大阪駅まで20分ぐらい、自転車で").join() === "bike", k("大阪駅まで20分ぐらい、自転車で"));
  t("「梅田まで20分（徒歩）」→ 徒歩の円（near・電車にしない）", (() => { const h = read("梅田まで20分(徒歩)", true); return h.length === 1 && h[0].kind === "near" && /徒歩/.test(h[0].why); })(), k("梅田まで20分(徒歩)"));
  t("「本町から15分、チャリで通います」→ 自転車", k("本町から15分、チャリで通います").join() === "bike");
  t("「梅田まで30分くらい、車で」→ 車の区", k("梅田まで30分くらい、車で").join() === "car");
  // AREA_MODE_DIST_MORE（竹内さん 12/11 Q3・KB c60a1370）の off と on を両方決めて試す（段上げで env が変わっても赤くならない）
  const withMore = <R,>(on: boolean, f: () => R): R => { const was = process.env.AREA_MODE_DIST_MORE; process.env.AREA_MODE_DIST_MORE = on ? "on" : ""; try { return f(); } finally { if (was === undefined) delete process.env.AREA_MODE_DIST_MORE; else process.env.AREA_MODE_DIST_MORE = was; } };
  t("MORE off: バス・バイクは速さが決まっていない（Q3）→ 当たりを作らず電車にもしない", withMore(false, () => !read("梅田まで30分、バスで通勤", true).length && !read("梅田まで30分、バイク通勤", true).length));
  const bikeOn = withMore(true, () => read("梅田まで30分、バイク通勤", true));
  t("MORE on: バスは答えが無いので今のまま（当たりなし）", withMore(true, () => !read("梅田まで30分、バスで通勤", true).length));
  t("MORE on: バイクは車より少し遅い（1分0.35km）→ 梅田から約10.5km の区・電車にはしない", bikeOn.length === 1 && bikeOn[0].kind === "car" && bikeOn[0].base.includes("梅田") && /バイク/.test(bikeOn[0].why) && /10\.5km/.test(bikeOn[0].why) && !bikeOn.some((h) => h.kind === "ride_minutes"), bikeOn.map((h) => [h.kind, h.why]));
  t("構造: 自転車の範囲は円（電車の到達より狭い）", (() => { const b = read("大阪駅まで20分ぐらい、自転車で", true)[0], tr = read("大阪駅まで20分ぐらい", true)[0]; return !!b && !!tr && b.stations.length < tr.stations.length; })());
  t("off は今と同じ（電車）", sig("大阪駅まで20分ぐらい、自転車で", false) === sig("大阪駅まで20分ぐらい", false));
  t("文が別（。で区切る）なら手段は移らない", k("梅田まで20分。自転車も持っています").join() === "ride_minutes");
  t("電車と書いた句は電車のまま", k("梅田まで電車で20分、駅まで自転車").includes("ride_minutes"));
  console.log("  守り: 手段の語が別の意味の文");
  for (const s of ["梅田まで20分、自転車置き場あり", "梅田まで20分、駐輪場があると嬉しい", "梅田まで20分、駅徒歩10分以内", "梅田まで20分で徒歩10分以内", "梅田まで20分、バス・トイレ別", "梅田まで20分、駐車場付き", "梅田まで20分、徒歩圏内のスーパー"]) t(`「${s}」は電車のまま`, k(s).join() === "ride_minutes", k(s));
  t("自分の分を持つ別の手段の句は移らない（「梅田まで20分、天満橋から自転車で10分」→ 梅田は電車）", (() => { const h = read("梅田まで20分、天満橋から自転車で10分", true); return h.some((x) => x.kind === "ride_minutes" && x.base.includes("梅田")) && h.some((x) => x.kind === "bike" && x.base.includes("天満橋")); })(), read("梅田まで20分、天満橋から自転車で10分", true).map((h) => [h.kind, h.base]));
  console.log("  通勤の欄の出口");
  t("on: 「大阪駅まで20分ぐらい、自転車で」の通勤 大阪・20 は落とす", guardCommuteMode({ commute_station: "大阪", commute_minutes: 20 }, "大阪駅まで20分ぐらい、自転車で", { AREA_MODE_DIST: "on" }).dropped === true);
  t("on: 「梅田まで30分、バスで通勤」も電車の通勤にしない", guardCommuteMode({ commute_station: "梅田", commute_minutes: 30 }, "梅田まで30分、バスで通勤", { AREA_MODE_DIST: "on" }).dropped === true);
  t("on: 「梅田まで20分、自転車置き場あり」は落とさない（電車）", guardCommuteMode({ commute_station: "梅田", commute_minutes: 20 }, "梅田まで20分、自転車置き場あり", { AREA_MODE_DIST: "on" }).dropped === false);
  t("on: 「梅田まで20分、駅徒歩10分以内」は落とさない（電車）", guardCommuteMode({ commute_station: "梅田", commute_minutes: 20 }, "梅田まで20分、駅徒歩10分以内", { AREA_MODE_DIST: "on" }).dropped === false);
  t("off: 「大阪駅まで20分ぐらい、自転車で」は今と同じ（落とさない）", guardCommuteMode({ commute_station: "大阪", commute_minutes: 20 }, "大阪駅まで20分ぐらい、自転車で", {}).dropped === false);
}
console.log("■ 竹内さんに聞く型（Q2）は on でも変えない");
t("Q1 手段なし「大阪駅まで30分圏内」は今のまま", sig("大阪駅まで30分圏内", true) === sig("大阪駅まで30分圏内", false));
t("Q2 「梅田、新大阪まで車で10分」は今のまま（起点は新大阪だけ）", sig("梅田、新大阪まで車で10分ほどで行ける距離", true) === sig("梅田、新大阪まで車で10分ほどで行ける距離", false));

console.log("■ 悪い入力");
t("駅でない語の並び（「スーパーや公園付近」）は読まない", read("スーパーや公園付近", true).length === 0);
t("1つだけ駅に当たる並び（「天満や公園付近」）は J では読まない", !read("天満や公園付近", true).some((h) => /並べた/.test(h.why)));
t("起点の無い km（「3キロ以内」だけ）は読まない", read("3キロ以内", true).length === 0);
t("離れた km（「本町駅周辺。駐車場は3キロ以内か」）は前の起点を引き継がない", !read("本町駅周辺。駐車場は近くか3キロ以内", true).some((h) => /前の言い方/.test(h.why)));
t("境で区切った文（本番 fe0cc81a の形）は J で前後の駅に広げない", !read("本町通り北側（中之島の川まで）西は阿波座、東は天満橋。御堂筋線優先、本町や淀屋橋周辺ベスト", true).some((h) => /並べた/.test(h.why)));
t("境の無い同じ並び（「本町や淀屋橋周辺」）は J で広げる", read("本町や淀屋橋周辺", true).some((h) => /並べた/.test(h.why)));
t("splitListedStations: 1つの名は空", splitListedStations("天王寺").length === 0);
t("splitListedStations: 途中で当たらない名は空", splitListedStations("長堀橋ほげ").length === 0);
t("「電車」を挟まない「Xから N分」の別の句（「梅田から近い・30分」）は D で読まない", read("梅田から近い・30分", true).length === 0);

console.log("■ 通勤の欄のガード（徒歩＋地名）");
{
  const txt = "ミナミから徒歩20分県内";
  t("on: 通勤の欄 ミナミ・20 は落とす（徒歩）", guardCommuteMode({ commute_station: "ミナミ", commute_minutes: 20 }, txt, { AREA_MODE_DIST: "on" }).dropped === true);
  t("off: 今と同じ（落とさない）", guardCommuteMode({ commute_station: "ミナミ", commute_minutes: 20 }, txt, {}).dropped === false);
  t("on: 電車の文（ミナミまで電車で20分）は落とさない", guardCommuteMode({ commute_station: "ミナミ", commute_minutes: 20 }, "ミナミまで電車で20分", { AREA_MODE_DIST: "on" }).dropped === false);
  t("on: 別の地名（キタ）は落とさない", guardCommuteMode({ commute_station: "キタ", commute_minutes: 20 }, txt, { AREA_MODE_DIST: "on" }).dropped === false);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
