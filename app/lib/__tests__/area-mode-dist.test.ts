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

console.log("■ 竹内さんに聞く型（Q1・Q2）は on でも変えない");
t("Q1 手段なし「梅田から20分以内」は読まない", read("梅田から20分以内", true).length === 0);
t("Q1 手段なし「大阪駅まで30分圏内」は今のまま", sig("大阪駅まで30分圏内", true) === sig("大阪駅まで30分圏内", false));
t("Q2 「梅田、新大阪まで車で10分」は今のまま（起点は新大阪だけ）", sig("梅田、新大阪まで車で10分ほどで行ける距離", true) === sig("梅田、新大阪まで車で10分ほどで行ける距離", false));

console.log("■ 悪い入力");
t("駅でない語の並び（「スーパーや公園付近」）は読まない", read("スーパーや公園付近", true).length === 0);
t("1つだけ駅に当たる並び（「天満や公園付近」）は J では読まない", !read("天満や公園付近", true).some((h) => /並べた/.test(h.why)));
t("起点の無い km（「3キロ以内」だけ）は読まない", read("3キロ以内", true).length === 0);
t("離れた km（「本町駅周辺。駐車場は3キロ以内か」）は前の起点を引き継がない", !read("本町駅周辺。駐車場は近くか3キロ以内", true).some((h) => /前の言い方/.test(h.why)));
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
