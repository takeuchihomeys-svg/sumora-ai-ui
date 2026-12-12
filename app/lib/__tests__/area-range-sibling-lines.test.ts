// 実行: npx tsx app/lib/__tests__/area-range-sibling-lines.test.ts
// 並べた範囲の線の決まらない区間は、同じ文の他の区間（全部地下鉄）か「地下鉄」の語で地下鉄の線を選ぶ（作業員S2・2026-12-12・実物 cd0503c7・AREA_RANGE_SIBLING_LINES 既定 off）
import { readAreaRanges, areaRangeSiblingLinesOn } from "../area-range-from-to";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note: unknown = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${JSON.stringify(note)}`); } }

const CD05 = "江坂〜西田辺 野田阪神〜小路 玉出〜西梅田 田辺〜野江内代 九条〜深江橋 大正〜京橋 動物園前〜天神橋筋六丁目";
const pick = (text: string, phrase: string) => readAreaRanges(text).find((r) => r.phrase === phrase);
const lines = (text: string, phrase: string) => (pick(text, phrase)?.sections ?? []).map((s) => s.line.replace(/^大阪市高速軌道/, "")).join("/");

t("既定 off・=on で入る", areaRangeSiblingLinesOn({}) === false && areaRangeSiblingLinesOn({ AREA_RANGE_SIBLING_LINES: "on" }) === true);

delete process.env.AREA_RANGE_SIBLING_LINES;
t("off: cd0503c7 の大正〜京橋は今まで通り駅の少ない環状線", lines(CD05, "大正〜京橋") === "大阪環状線", lines(CD05, "大正〜京橋"));

process.env.AREA_RANGE_SIBLING_LINES = "on";
{
  const r = pick(CD05, "大正〜京橋");
  t("on: cd0503c7 の大正〜京橋は長堀鶴見緑地線（他の6区間が全部地下鉄）", lines(CD05, "大正〜京橋") === "長堀鶴見緑地線" && r?.lineChoice === "context", r?.sections);
  t("on: 長堀鶴見緑地線の間の駅（心斎橋・松屋町・森ノ宮）が入り、環状線だけの駅（弁天町・福島）は入らない",
    !!r && ["心斎橋", "松屋町", "森ノ宮"].every((s) => r.stations.includes(s)) && !r.stations.includes("弁天町") && !r.stations.includes("福島"), r?.stations);
  t("on: 他の6区間は変わらない", readAreaRanges(CD05).filter((x) => x.phrase !== "大正〜京橋").every((x) => x.lineChoice === "single"));
}
t("on: 「地下鉄で大正〜京橋」も地下鉄の線", lines("地下鉄で大正〜京橋", "大正〜京橋") === "長堀鶴見緑地線");
t("on: 手がかりの無い「大正〜京橋」1つだけは今まで通り環状線", lines("大正〜京橋", "大正〜京橋") === "大阪環状線");
t("on: 他の区間が1つだけ（2つ未満）なら決めない", lines("江坂〜西田辺 大正〜京橋", "大正〜京橋") === "大阪環状線");
t("on: 他の区間に地下鉄でない線が混ざれば決めない", lines("天王寺〜新今宮 江坂〜西田辺 大正〜京橋", "大正〜京橋") === "大阪環状線" || !pick("天王寺〜新今宮 江坂〜西田辺 大正〜京橋", "天王寺〜新今宮"), lines("天王寺〜新今宮 江坂〜西田辺 大正〜京橋", "大正〜京橋"));
t("on: 梅田から堀江（並走の御堂筋＋四つ橋）は変わらない", lines("梅田から堀江ぐらいまで", "梅田から堀江ぐらいまで") === "御堂筋線/四つ橋線");
t("on: お客様が書いた線（環状線 大正〜京橋）はそのまま", lines("江坂〜西田辺 野田阪神〜小路 環状線 大正〜京橋", "環状線 大正〜京橋") === "大阪環状線", readAreaRanges("江坂〜西田辺 野田阪神〜小路 環状線 大正〜京橋").map((r) => r.phrase));
delete process.env.AREA_RANGE_SIBLING_LINES;

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
