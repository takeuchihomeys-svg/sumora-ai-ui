// app/lib/__tests__/aix-picker-map-brain.test.ts — 子のピッカーの1行をブレインの AIX の一覧に届ける配線（BRAIN_AIX_PICKER_MAP・2026-12-11 作業員G）
//   実行: npx tsx app/lib/__tests__/aix-picker-map-brain.test.ts
//   構造を見る: off は一覧と1文字も同じ・on は一覧に出たボタンだけ1行ずつ・場面の外のまとめは拾わない・上限・印・入居日について が地図と行に出る・brain-core が差し替え先を呼ぶ
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { appendPickerMap, catalogBlockWithPickerMap, catalogButtonTypes, PICKER_MAP_MAX_CHARS } from "../aix-picker-map-brain";
import { catalogBlockForBrain } from "../aix-catalog";
import { aixMapRows, aixPickerMapLine } from "../aix-map";
import { pickerMapMarkInto, AIX_PICKER_MAP_HEAD } from "../aix-picker-map-mark";
import { catalogMapMarkInto } from "../aix-catalog-map";

let pass = 0;
const t = (name: string, fn: () => void) => { fn(); pass++; console.log(`  OK  ${name}`); };
const ON = { BRAIN_AIX_PICKER_MAP: "on" };

t("off（既定）は catalogBlockForBrain と1文字も同じ（場面あり・なし・全部）", () => {
  for (const scene of [null, "property_check", "viewing"] as const) {
    assert.equal(catalogBlockWithPickerMap(scene as never, { env: {} }), catalogBlockForBrain(scene as never, { env: {} }));
    assert.equal(catalogBlockWithPickerMap(scene as never, { env: {}, includeAll: true }), catalogBlockForBrain(scene as never, { env: {}, includeAll: true }));
  }
});
t("一覧のボタンの行から aix を拾う（重ねない・場面の外のまとめの行は拾わない）", () => {
  const block = ["【AIX のボタン×ピッカー（全部）】", "- property_check_result【物件確認した】 送る情報: x", "    ・募集状況（available）: y",
    "- property_check_result【確認した（条件・交渉）】 送る情報: z", "- estimate_sheet【見積書送る】 送る情報: w", "- 今の場面の外のボタン（…）: viewing_invite【内覧打診】"].join("\n");
  assert.deepEqual(catalogButtonTypes(block), ["property_check_result", "estimate_sheet"]);
  assert.deepEqual(catalogButtonTypes(""), []);
});
t("on: 一覧に出たボタンだけ、子のピッカーの1行を後ろに足す（元の一覧はそのまま頭に残る）", () => {
  const block = catalogBlockForBrain(null, { env: {}, includeAll: true });
  const out = appendPickerMap(block, ON);
  assert.ok(out.startsWith(block));
  const added = out.slice(block.length).split("\n").filter(Boolean);
  assert.ok(added.length >= 1);
  for (const l of added) {
    assert.ok(l.startsWith(AIX_PICKER_MAP_HEAD), l);
    const aix = l.slice(AIX_PICKER_MAP_HEAD.length).split("】")[0];
    assert.ok(catalogButtonTypes(block).includes(aix), `一覧に無いボタン ${aix}`);
  }
  assert.ok(out.slice(block.length).length <= PICKER_MAP_MAX_CHARS + added.length + 1);
});
t("on でも一覧に子のピッカーのあるボタンが無ければ何も足さない・空の一覧はそのまま", () => {
  assert.equal(appendPickerMap("【AIX のボタン×ピッカー】\n- followup_revive【追客】 送る情報: x", ON), "【AIX のボタン×ピッカー】\n- followup_revive【追客】 送る情報: x");
  assert.equal(appendPickerMap("", ON), "");
});
t("入居日について（about_move_in）が地図の行と1行に出る（12/11 main に入ったピッカー）", () => {
  const rows = aixMapRows().filter((r) => r.aixType === "property_check_result");
  const about = rows.find((r) => r.pickerKey === "about_choice");
  assert.ok(about && about.options.includes("about_move_in") && about.options.includes("room_vacancies") && about.options.includes("mgmt_pet"));
  const st = rows.find((r) => r.pickerKey === "about_move_in_status");
  assert.ok(st && st.tier.startsWith("check_pattern=about_move_in › ") && st.options.join("/") === "空室/居住中/退去予定");
  const line = aixPickerMapLine("property_check_result", ON);
  assert.ok(line.includes("about_move_in") && line.includes("空室/居住中/退去予定"), line);
  assert.ok(line.indexOf("about_choice") < line.indexOf("mgmt_cost_type") || !line.includes("mgmt_cost_type"), "物件について が先頭");
  assert.ok(line.length <= 600);
});
t("印: 子のピッカーの行の数・off（行なし）は印なし・表の印（aix_catalog_map）とは別", () => {
  const m: Record<string, number> = {};
  pickerMapMarkInto(m, `x\n${AIX_PICKER_MAP_HEAD}a】…\n${AIX_PICKER_MAP_HEAD}b】…`);
  assert.equal(m.aix_picker_map, 2);
  const m2: Record<string, number> = {};
  catalogMapMarkInto(m2, catalogBlockForBrain(null, { env: {}, includeAll: true }));
  assert.equal(m2.aix_picker_map, undefined);
  const m3: Record<string, number> = {};
  catalogMapMarkInto(m3, appendPickerMap(catalogBlockForBrain(null, { env: {}, includeAll: true }), ON));
  assert.ok((m3.aix_picker_map ?? 0) >= 1 && m3.aix_catalog_map === undefined);
});
t("brain-core は差し替え先を呼ぶ（行は足さない・catalogBlockForBrain を直に呼ぶ所が残らない）", () => {
  const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
  assert.ok(src.includes("${catalogBlockWithPickerMap(brainScene, { sceneUncertain: brainSceneUncertain })}"));
  assert.ok(!/\$\{catalogBlockForBrain\(/.test(src));
  assert.ok(src.includes("catalogMapMarkInto(materialMarks, aixCatalogText)"), "印は一覧の文から立てる（既存の1行）");
});
console.log(`aix-picker-map-brain: ${pass} pass`);
