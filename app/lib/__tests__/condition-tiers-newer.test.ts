// npx tsx app/lib/__tests__/condition-tiers-newer.test.ts
// 2026-12-05 作業員D: 条件の段は最新の希望の条件で（本当の変更だけで退役・足すだけは足した場所・揺れは見ない・CONDITION_TIERS_NEWER_COLUMNS）
import { newerColumnsOverForm, annotateRetired, rentTextOf, appendedPlaces, FORM_SELF_WRITE_MS } from "../condition-tiers-newer";
import { buildConditionTiers } from "../condition-tiers";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, detail?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}`, detail ?? ""); } };

const formAt = "2026-11-20T01:00:00Z";
const form = { area: "京橋行きやすいエリア、東淀川なども", floor_plan: "1dkあれば嬉しいが1k5など", rent: "60000円台前半" };
const after = (min: number) => new Date(Date.parse(formAt) + min * 60_000).toISOString();

// 本当の変更（お客様の発言の道 p4）: エリアを別の駅に入れ替えた
const r1 = newerColumnsOverForm({ form, formAt, columns: { desired_area: "忍ケ丘駅周辺(片町線沿線付近)" }, history: [{ changed_field: "desired_area", old_value: "京橋行きやすいエリア・東淀川", new_value: "忍ケ丘駅周辺(片町線沿線付近)", created_at: after(2 * 1440), source_message_id: "p4:e1c353e7" }] });
t("お客様の発言で入れ替えたエリアは列の字に替える（退役）", r1.form?.area === "忍ケ丘駅周辺(片町線沿線付近)" && r1.retired.length === 1 && r1.retired[0].key === "area");
t("変わっていない間取り・家賃はフォームのまま", r1.form?.floor_plan === form.floor_plan && r1.form?.rent === form.rent);

// 書き込みの揺れ（path_c が駅を足し続ける・brain_bridge・書き手なし）は見ない
const r2 = newerColumnsOverForm({ form, formAt, columns: { desired_area: "京橋行きやすいエリア・東淀川・大阪・福島・野田" }, history: [
  { changed_field: "desired_area", old_value: "京橋行きやすいエリア・東淀川", new_value: "京橋行きやすいエリア・東淀川・大阪・福島・野田", created_at: after(2 * 1440), source_message_id: "path_c:07f89" },
  { changed_field: "floor_plan", old_value: "1DK", new_value: "1LDK", created_at: after(3 * 1440), source_message_id: "brain_bridge" },
  { changed_field: "rent_max", old_value: "63000", new_value: "70000", created_at: after(4 * 1440), source_message_id: null },
] });
t("path_c・brain_bridge・書き手なしは退役させない（揺れ）", JSON.stringify(r2.form) === JSON.stringify(form) && r2.retired.length === 0 && r2.added.length === 0, r2);

// 足すだけ（お客様の発言の道で駅を足した）は足した場所として足す
const r3 = newerColumnsOverForm({ form, formAt, columns: { desired_area: "玉出駅・粉浜" }, history: [{ changed_field: "desired_area", old_value: "玉出駅", new_value: "玉出駅・粉浜", created_at: after(1440), source_message_id: "p4:547b7" }] });
t("足すだけはフォームを残して「〜なども」で足す（退役しない）", r3.form?.area === `${form.area}、粉浜なども` && r3.retired.length === 0 && r3.added.join() === "粉浜", r3);

const r4 = newerColumnsOverForm({ form, formAt, columns: { rent_max: 85000 }, history: [{ changed_field: "rent_max", old_value: "90000", new_value: "85000", created_at: after(20 * 1440), source_message_id: "screen_edit" }] });
t("画面の手の直しの家賃は退役・「8.5万以内」", r4.form?.rent === "8.5万以内" && r4.retired[0]?.key === "rent");
t("段の家賃の上限が新しい値（8.5万）", buildConditionTiers({ form: r4.form, env: { PROPERTY_CONDITION_TIERS: "on" } })?.tiers[0]?.rent_max === 85000);

t("前と後が同じ値の書き込みは変更に数えない", newerColumnsOverForm({ form, formAt, columns: { floor_plan: "1DK" }, history: [{ changed_field: "floor_plan", old_value: "1DK", new_value: "1DK", created_at: after(1440), source_message_id: "scope:x" }] }).retired.length === 0);
t("フォームそのものからの登録（10分以内）は数えない", newerColumnsOverForm({ form, formAt, columns: { floor_plan: "2DK" }, history: [{ changed_field: "floor_plan", old_value: "1DK", new_value: "2DK", created_at: after(2), source_message_id: "p4:x" }] }).retired.length === 0 && FORM_SELF_WRITE_MS === 600_000);

// 「やっぱり元の条件で」（restore）: 戻した値＝列
const r5 = newerColumnsOverForm({ form, formAt, columns: { floor_plan: "1DK" }, history: [
  { changed_field: "floor_plan", old_value: "1DK", new_value: "1LDK", created_at: after(1440), source_message_id: "scope:a" },
  { changed_field: "floor_plan", old_value: "1LDK", new_value: "1DK", created_at: after(2 * 1440), source_message_id: "restore:b" },
] });
t("戻した時は戻した値（列）・時刻は最後の変更", r5.form?.floor_plan === "1DK" && r5.retired[0].at === after(2 * 1440));
t("履歴が無い（今回だけ・変更なし）は段を変えない", JSON.stringify(newerColumnsOverForm({ form, formAt, columns: { desired_area: "梅田" }, history: [] }).form) === JSON.stringify(form));
t("フォームが無い時は何もしない", newerColumnsOverForm({ form: null, formAt, columns: {}, history: [] }).form === null);

// 統括役 12/05 未明: 「新神戸辺り」→「新神戸」の言い方の差は同じ場所（足しただけなら足す扱い・フォームの「辺り」は残す）
const formK = { area: "東灘区、灘区、中央区、新神戸辺り、芦屋辺り", rent: "15万まで" };
const rK = newerColumnsOverForm({ form: formK, formAt, columns: { desired_area: "東灘区・灘区・中央区・新神戸・芦屋・須磨区・妙法" }, history: [{ changed_field: "desired_area", old_value: "東灘区・灘区・中央区・新神戸・芦屋", new_value: "東灘区・灘区・中央区・新神戸・芦屋・須磨区・妙法", created_at: after(1440), source_message_id: "scope:x" }] });
t("言い方の差（辺り）を除いて足しただけなら足す・フォームの「辺り」は残す", rK.retired.length === 0 && rK.form?.area === "東灘区、灘区、中央区、新神戸辺り、芦屋辺り、須磨区、妙法なども", rK);
t("「今回だけ」の書き戻し（scope:temp）は本当の変更に数えない", newerColumnsOverForm({ form: formK, formAt, columns: { desired_area: "東灘区・灘区・中央区・新神戸・芦屋" }, history: [{ changed_field: "desired_area", old_value: "東灘区・灘区・中央区・新神戸・芦屋・西宮市の下辺り", new_value: "東灘区・灘区・中央区・新神戸・芦屋", created_at: after(1440), source_message_id: "scope:temp" }] }).retired.length === 0);
t("言い方の差: 周辺・駅・かっこの添え書きも同じ場所", JSON.stringify(appendedPlaces("忍ヶ丘駅周辺（車で30~40分圏内）", "忍ヶ丘・今里")) === JSON.stringify(["今里"]));
t("足すだけの判定: 前を全部残して足した", JSON.stringify(appendedPlaces("玉出駅", "玉出駅・粉浜")) === JSON.stringify(["粉浜"]) && appendedPlaces("京橋", "忍ケ丘") === null);
t("家賃の字: 下限と上限・下限だけ", rentTextOf({ rent_min: 60000, rent_max: 70000 }) === "6万〜7万" && rentTextOf({ rent_min: 80000 }) === "8万〜◯万");
const an = annotateRetired([{ item: "area", why: "書いてあるエリア" }, { item: "rent", why: "書いてある家賃" }], r1.retired);
t("退役の理由を部品の why に残す（エリアだけ）", /エリアは 11\/22 の LINE で変更・フォームの字は退役/.test(an[0].why) && an[1].why === "書いてある家賃", an);

console.log(`\ncondition-tiers-newer: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
