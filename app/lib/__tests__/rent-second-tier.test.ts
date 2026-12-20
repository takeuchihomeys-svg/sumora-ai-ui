// app/lib/__tests__/rent-second-tier.test.ts — 第二希望の家賃（RENT_SECOND_TIER・竹内さんの決め 12/08 20時）（作業員D・2026-12-08 夜）
//   実物の言葉（会話 9d5c3c23・83391dda・235f6589・7beca4f5 のフォームの家賃の欄）をそのまま使う。第一が変わらない事（2つの額の人以外）も見る
import { buildConditionTiers, rentTiersOf, rentSecondTierOn, RENT_SECOND_STEP_YEN, RENT_WITH_PARKING_RE, type ConditionTiers } from "../condition-tiers";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const BASE = { PROPERTY_CONDITION_TIERS: "on", CONDITION_TIERS_SIZE_PLAN: "on", CONDITION_TIERS_NEWER_COLUMNS: "on", CONDITION_TIERS_AREA_EXAMPLES: "on" }; // 本番の段（CONDITION_TIERS_BARE_UNITS は off）・BARE_UNITS on でも下で確かめる
const ON = { ...BASE, RENT_SECOND_TIER: "on" };
const form = (rent: string, extra?: Record<string, string>, env: Record<string, string> = ON) => buildConditionTiers({ form: { rent, area: "本町", ...(extra ?? {}) }, env }) as ConditionTiers;
const rents = (x: ConditionTiers) => x.tiers.map((y) => y.rent_max);

// ── ① 2つの額を書いた人: 第一＝理想の額・第二＝上限の額
t("2つの額: 5.6万程希望(8万程も検討可)（9d5c3c23）→ 第一 5.6万・第二 8万", JSON.stringify(rents(form("5.6万程希望(8万程も検討可)"))) === "[56000,80000]", rents(form("5.6万程希望(8万程も検討可)")));
t("2つの額: 家賃10万くらい（管理費込みで12万上限）（83391dda）→ 10万／12万", JSON.stringify(rents(form("家賃10万くらい（管理費込みで12万上限）"))) === "[100000,120000]", rents(form("家賃10万くらい（管理費込みで12万上限）")));
// 12/09 竹内さん「12のまま」で上書き: 安い方が駐車場代込みなので第一を下げない（下の「駐車場代込み」の試験）
t("2つの額: 12万までですが…駐車場代込で10万（235f6589）→ 12万のまま／第二 13万", JSON.stringify(rents(form("12万までですが、駐車場代込で10万円くらいであるととても良いです。"))) === "[120000,130000]", rents(form("12万までですが、駐車場代込で10万円くらいであるととても良いです。")));
t("2つの額: 〜7.5万、可能なら7.0万（7beca4f5）→ 7万／7.5万", JSON.stringify(rents(form("〜7.5万、可能なら7.0万"))) === "[70000,75000]", rents(form("〜7.5万、可能なら7.0万")));
{ const x = form("5.6万程希望(8万程も検討可)"); t("2つの額: 第二の段は家賃だけ替えた段（changed rent）", x.tiers[1].rank === 2 && JSON.stringify(x.tiers[1].changed) === '["rent"]', x.tiers[1]); }

// ── ② 1つだけ書いた人: 第二＝第一＋1万・第一は今のまま
for (const r of ["〜8万", "最大9.5万まで", "MAX17万円くらいまで", "7万円〜11万円", "上限12万"]) {
  const off = form(r, undefined, BASE), on = form(r);
  t(`1つの額: ${r} → 第一は off と同じ段（1字も変わらない）`, JSON.stringify(on.tiers[0]) === JSON.stringify(off.tiers[0]), { on: on.tiers[0], off: off.tiers[0] });
  t(`1つの額: ${r} → 第二＝第一＋1万（10万超も +1万）`, on.tiers.length === 2 && on.tiers[1].rent_max === (off.tiers[0].rent_max ?? 0) + RENT_SECOND_STEP_YEN, rents(on));
}
{ const x = buildConditionTiers({ columns: { desired_area: "本町", rent_max: 60000 }, env: ON })!; t("列だけ（rent_max 6万）→ 第一 6万・第二 7万", JSON.stringify(rents(x)) === "[60000,70000]", rents(x)); }

// ── 作らない
t("必須の家賃は第二を作らない・第一も下げない", rentTiersOf([{ item: "rent", strength: "must", text: "8万以内必須", why: "", norm: { yenMax: 80000 } }, { item: "rent", strength: "first", text: "7万", why: "", norm: { yenMax: 70000 } }]) === null);
{ const x = form("8万以内必須"); t("必須（フォーム）: 段は1つのまま", x.tiers.length === 1 && x.tiers[0].rent_max === 80000, rents(x)); }
{ const x = buildConditionTiers({ form: { area: "本町", floor_plan: "1K" }, env: ON })!; t("家賃の記入なし: 第二の家賃を作らない", x.tiers.length === 1 && x.tiers[0].rent_max === null, x.tiers); }

// ── 間取りの第二と一緒: 1つの第二の段にまとめる
{
  const off = form("〜8万", { floor_plan: "1DK（1Kでも可）" }, BASE), on = form("〜8万", { floor_plan: "1DK（1Kでも可）" });
  t("間取りの第二と一緒: 段は2つ・第二は間取りと家賃の両方", off.tiers.length === 2 && on.tiers.length === 2 && on.tiers[1].changed.includes("floor_plan") && on.tiers[1].changed.includes("rent") && on.tiers[1].rent_max === 90000 && JSON.stringify(on.tiers[1].floor_plans) === JSON.stringify(off.tiers[1].floor_plans), on.tiers);
  t("間取りの第二と一緒: 第一は off と同じ", JSON.stringify(on.tiers[0]) === JSON.stringify(off.tiers[0]));
}
// ── off は今まで通り
{ const off = form("5.6万程希望(8万程も検討可)", undefined, BASE); t("off: 今まで通り第一は大きい方・段は1つ", JSON.stringify(rents(off)) === "[80000]", rents(off)); }
t("スイッチ: 既定 off", rentSecondTierOn({}) === false);
t("スイッチ: env on で on", rentSecondTierOn({ RENT_SECOND_TIER: "on" }) === true);

// ── CONDITION_TIERS_BARE_UNITS on でも同じ
{ const B = { ...ON, CONDITION_TIERS_BARE_UNITS: "on" }; for (const [r, want] of [["5.6万程希望(8万程も検討可)", "[56000,80000]"], ["〜7.5万、可能なら7.0万", "[70000,75000]"], ["〜8万", "[80000,90000]"]] as const) { const x = form(r, undefined, B); t(`BARE_UNITS on: ${r}`, JSON.stringify(rents(x)) === want, rents(x)); } }
// ── 30万を超える額は第二を作らない（12/08 夜 全件監査の変な値5人の実物の額・第一は off と同じ）
//   監査の5人の額は列（rent_max）から来た yenMax（フォームの字の読みは 1200000円 を 120000 に読む）なので、部分を直に作って確かめる
const rp = (...ys: number[]) => ys.map((y) => ({ item: "rent", strength: "first", text: `${y}円`, norm: { yenMax: y } })) as unknown as Parameters<typeof rentTiersOf>[0];
for (const y of [1_200_000, 1_000_000, 600_000, 300_001]) t(`30万超: ${y} 第二なし`, rentTiersOf(rp(y)) === null, rentTiersOf(rp(y)));
t("30万超: 2つの額の一方が80万", rentTiersOf(rp(80_000, 800_000)) === null);
t("30万ちょうど: 第二 31万", rentTiersOf(rp(300_000))?.second === 310_000);
{ const on = form("300000円"); t("ちょうど30万は第二を作る", JSON.stringify(rents(on)) === "[300000,310000]", rents(on)); }
{ const off = form("8万 / 80万", undefined, BASE), on = form("8万 / 80万"); t("2つの額で一方が30万超: 第一を下げない", JSON.stringify(on.tiers[0]) === JSON.stringify(off.tiers[0]), { on: on.tiers[0], off: off.tiers[0] }); }
// ── 安い方が駐車場代込みの額は第一を下げない（竹内さん 12/09「12のまま」・実物 c2c15bbe のフォームの家賃の欄）
{ const R = "12万までですが、駐車場代込で10万円くらいであるととても良いです。";
  const off = form(R, undefined, BASE), on = form(R);
  t("駐車場代込み: 2つの額として読めている", on.parts.filter((p) => p.item === "rent").length >= 2, on.parts.filter((p) => p.item === "rent").map((p) => [p.text, p.norm?.yenMax]));
  t("駐車場代込み: 第一は12万のまま（off と同じ）", on.tiers[0].rent_max === 120000 && JSON.stringify(on.tiers[0]) === JSON.stringify(off.tiers[0]), { on: on.tiers[0], off: off.tiers[0] });
  t("駐車場代込み: 第二は1つだけの人と同じ形（第一＋1万）", JSON.stringify(rents(on)) === "[120000,130000]", rents(on)); }
t("駐車場代込みの字", ["駐車場代込で10万円くらい", "駐車場込み9万", "駐車場代含めて8万"].every((x) => RENT_WITH_PARKING_RE.test(x)) && !RENT_WITH_PARKING_RE.test("駐車場付きで8万") && !RENT_WITH_PARKING_RE.test("管理費込み7万"));
//   駐車場代込みが高い方の額の時は今まで通り（安い方が家賃だけの理想の額）
t("駐車場代込みが高い方: 第一は安い方に下がる", JSON.stringify(rentTiersOf([{ item: "rent", strength: "first", text: "家賃8万", norm: { yenMax: 80000 } }, { item: "rent", strength: "first", text: "駐車場代込で10万", norm: { yenMax: 100000 } }] as unknown as Parameters<typeof rentTiersOf>[0])) === JSON.stringify({ first: 80000, second: 100000, two: true }));
console.log(`rent-second-tier: ${pass} 通過・${fail} 失敗`);
if (fail) process.exitCode = 1;
