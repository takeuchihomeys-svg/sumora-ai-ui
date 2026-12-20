// app/lib/__tests__/listing-equipment-loose.test.ts — 資料の設備欄の言い換えを拾う（#479・EQUIP_TEXT_LOOSE・既定 off）
import { readEquipmentItemsFromText } from "../listing-equipment";
import { resolveEquipAnswer } from "../equipment-question";
import { equipInstallOnlySplitOn, splitInstallOnly, equipTextLooseOn, fillLooseEquipment, fillLoosePartial, equipCoverageOf, tallyEquipCoverage } from "../listing-equipment-loose";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };

t("既定 off", equipTextLooseOn({}) === false);
t("on で読む", equipTextLooseOn({ EQUIP_TEXT_LOOSE: "on" }) === true);

const fill = (s: string) => fillLooseEquipment(readEquipmentItemsFromText(s), s);
// 言い換え → 有る
for (const [s, k] of [
  ["カウンター付キッチン", "counter_kitchen"], ["カウンター付きキッチン", "counter_kitchen"], ["アイランドキッチン", "counter_kitchen"],
  ["対面型キッチン", "counter_kitchen"], ["ガス2口", "gas_stove"], ["2口ガス", "gas_stove"], ["ガスレンジ", "gas_stove"],
  ["自転車置き場", "bike_parking"], ["24時間ごみ出し", "garbage24"], ["ゴミ出し24時間", "garbage24"], ["TVモニターホン", "monitor_intercom"],
  ["TVインターホン", "monitor_intercom"], ["洗浄便座", "washlet"], ["室内洗濯置場", "laundry_in"], ["宅配便ボックス", "delivery_box"],
  ["無料Wi-Fi", "net_free"], ["冷暖房機", "aircon"], ["カ ウ ン タ ー 付\nキッチン", "counter_kitchen"],
] as const) {
  const r = fill(s);
  t(`言い換え ${s}→${k}`, r.items[k].status === "ok" && r.filled.includes(k), r.filled);
}
// 厳しい読みで決まっている物は触らない
{
  const s = "エアコンなし・冷暖房機";
  const r = fill(s);
  t("ng は上げない", r.items.aircon.status === "ng" && !r.filled.includes("aircon"), r.items.aircon);
}
{
  const s = "カウンターキッチン";
  const r = fill(s);
  t("厳しい読みの有るはそのまま（filled に入れない）", r.items.counter_kitchen.status === "ok" && !r.filled.includes("counter_kitchen"));
}
// 打ち消し・設置可 は拾わない
for (const s of ["ガスレンジ設置可", "ガス2口対応", "自転車置き場なし", "TVインターホン無", "洗浄便座(残置)", "宅配便ボックス不可"]) {
  t(`打ち消しは拾わない ${s}`, fill(s).filled.length === 0, fill(s).filled);
}
// 2026-12-12 作業員N: 文の形の打ち消し（実物 #169764「バイク、自転車の駐輪スペースはありません」）
for (const s of ["ご相談下さい・バイク、自転車の駐輪スペースはありません・大阪シティバス", "自転車置き場はございません", "駐輪スペースは出来ません", "自転車置き場はできません", "宅配便ボックスがない", "TVインターホンも無い"]) {
  t(`文の形の打ち消しは拾わない ${s}`, !fill(s).filled.includes("bike_parking") && !fill(s).filled.includes("delivery_box") && !fill(s).filled.includes("monitor_intercom"), fill(s).filled);
}
t("打ち消しの無い 駐輪スペース は今まで通り上げる", fill("駐輪スペースあり・オートロック").filled.includes("bike_parking"));
// 「無料」の「無」は打ち消しにしない
t("無料Wi-Fi は打ち消しでない", fill("無料Wi-Fi").filled.includes("net_free"));
// 2026-11-30 竹内さんの決め①: 推しの書き方も「あり」（独立洗面台を除く）
for (const [s, k] of [["フルオートバス", "reheating"], ["オートバス", "reheating"], ["自動湯はり", "reheating"], ["インターネット使用料込", "net_free"]] as const) {
  const r = fill(s);
  t(`推しも上げる ${s}`, r.items[k].status === "ok" && r.filled.includes(k), r.items[k]);
}
t("グリル付きコンロは上げない（IH もある）", fill("グリル付きコンロ").items.gas_stove.status === "unlisted");
// 独立洗面台（竹内さんの訂正 11/30）: 洗面台がある＋トイレと分かれている、の両方が読める時だけ
t("シャンプードレッサーだけ → 記載なし", fill("シャンプードレッサー").items.washbasin.status === "unlisted");
t("洗面化粧台だけ → 記載なし", fill("洗面化粧台・エアコン").items.washbasin.status === "unlisted");
{
  const r = fill("バス・トイレ別・洗面化粧台");
  t("バス・トイレ別＋洗面化粧台 → あり", r.items.washbasin.status === "ok" && r.filled.includes("washbasin") && /洗面化粧台/.test(r.items.washbasin.evidence ?? "") && /バス・?トイレ別/.test(r.items.washbasin.evidence ?? ""), r.items.washbasin);
}
t("セパレート＋シャンプードレッサー → あり", fill("セパレート シャンプードレッサー").items.washbasin.status === "ok");
t("3点ユニット＋洗面化粧台 → 記載なし", fill("3点ユニット・洗面化粧台").items.washbasin.status === "unlisted");
t("3点ユニットとバス・トイレ別が両方 → 記載なし（言い切らない）", fill("バス・トイレ別・3点ユニット・洗面化粧台").items.washbasin.status === "unlisted");
t("リアプロのユニットバス（浴槽の型）＋バス・トイレ別＋洗面化粧台 → あり", fill("風呂（ユニットバス）・バス・トイレ別・洗面化粧台").items.washbasin.status === "ok");
t("洗面台なし＋バス・トイレ別 → 記載なし", fill("バス・トイレ別・洗面台なし").items.washbasin.status === "unlisted");
t("厳しい読みの独立洗面台はそのまま", fill("独立洗面台").items.washbasin.status === "ok" && !fill("独立洗面台").filled.includes("washbasin"));
// 言い換えが無い文字は何も変えない
{
  const s = "都市ガス・バス・トイレ別・独立洗面台";
  const before = readEquipmentItemsFromText(s);
  const r = fillLooseEquipment(before, s);
  t("言い換えが無ければ同じ", r.filled.length === 0 && JSON.stringify(r.items) === JSON.stringify(before));
}
// Partial（答えの経路）
t("Partial: null はそのまま", fillLoosePartial(null, "ガス2口").items === null);
t("Partial: 無い項目も上げる", fillLoosePartial({}, "アイランドキッチン").items?.counter_kitchen?.status === "ok");
t("Partial: 元を書き換えない", (() => { const o = {}; fillLoosePartial(o, "アイランドキッチン"); return Object.keys(o).length === 0; })());

// 数える
{
  const c = equipCoverageOf("システムキッチン・カウンター付キッチン・ガスコンロ設置可・シャンプードレッサー・浴室乾燥機");
  t("数え: 厳しい読み", c.system_kitchen?.cls === "strict_ok" && c.bath_dryer?.cls === "strict_ok", c);
  t("数え: 言い換え", c.counter_kitchen?.cls === "loose_fill", c.counter_kitchen);
  t("数え: 推し", c.washbasin?.cls === "hint_only", c.washbasin);
  t("数え: 設置可の印", c.gas_stove?.cls === "strict_ok" && c.gas_stove?.installOnly === true, c.gas_stove);
  t("数え: 話題だけ（口数が読めない）", c.burner2?.cls === "topic_only", c.burner2);
  t("数え: 無い", c.loft?.cls === "absent");
  const tl = tallyEquipCoverage([c, equipCoverageOf("アイランドキッチン"), equipCoverageOf("")]);
  t("束: 項目ごと", tl.counter_kitchen.loose_fill === 2 && tl.gas_stove.installOnly === 1, tl.counter_kitchen);
  t("束: 例は前後の語だけ", (tl.counter_kitchen.examples.loose_fill ?? []).every((e) => e.length <= 20), tl.counter_kitchen.examples);
}
t("空の資料は空", Object.keys(equipCoverageOf(null)).length === 0);

// 設置可の言い分け（EQUIP_INSTALL_ONLY_SPLIT・既定 off）
t("設置可: 既定 off", equipInstallOnlySplitOn({}) === false && equipInstallOnlySplitOn({ EQUIP_INSTALL_ONLY_SPLIT: "on" }) === true);
const sp = (s: string) => splitInstallOnly(readEquipmentItemsFromText(s), s);
for (const s of ["ガスコンロ設置可", "ガスコンロ（設置可）", "ガスコンロ対応", "ガスコンロ設置可能"]) {
  const r = sp(s);
  t(`設置可: ${s} → 記載なし`, r.items?.gas_stove?.status === "unlisted" && !!r.items?.gas_stove?.hint && r.split.includes("gas_stove"), r.items?.gas_stove);
}
{
  const r = sp("2口ガスコンロ設置可");
  t("設置可: 口数も付いているとは言わない", r.items?.gas_stove?.status === "unlisted" && r.items?.burner2?.status === "unlisted", r.items);
}
for (const s of ["ガスコンロ", "システムキッチン・ガスコンロ（2口）", "ガスコンロ・エアコン設置可"]) {
  t(`設置可: 付いている書き方は下げない ${s}`, sp(s).items?.gas_stove?.status === "ok", sp(s).items?.gas_stove);
}
t("設置可: 別の所に付いている書き方があれば下げない", sp("ガスコンロ設置可・ガスキッチン").items?.gas_stove?.status === "ok");
t("設置可: エアコン取付可も", sp("エアコン取付可").items?.aircon?.status === "unlisted");
t("設置可: 無い・下げない物は触らない", sp("エアコンなし").items?.aircon?.status === "ng" && sp("エアコンなし").split.length === 0);
t("設置可: null はそのまま", splitInstallOnly(null, "ガスコンロ設置可").items === null);
{
  const items = sp("ガスコンロ設置可").items;
  const a = resolveEquipAnswer("gas_stove" as never, { text: items, textLabel: "資料の設備欄", plan: null } as never);
  t("設置可: 答えは 付いている と言わず根拠に設置可の書き方", a.verdict !== "listed" && a.verdict !== "yes" && a.basis.some((b) => b.includes("設置可")), a);
  const b = resolveEquipAnswer("gas_stove" as never, { text: readEquipmentItemsFromText("ガスコンロ設置可"), textLabel: "資料の設備欄", plan: null } as never);
  t("設置可: off の今は listed（今まで通り）", b.verdict === "listed", b);
}

console.log(`listing-equipment-loose: ${pass} 通過 / ${fail} 失敗`);
if (fail) process.exit(1);
