// app/lib/__tests__/aix-map.test.ts — AIX の地図（2026-12-10 作業員D）
//   実行: npx tsx app/lib/__tests__/aix-map.test.ts
//   構造を見る: 全ボタンに②の行がある・台帳の写しが action-ledger と同じ・おすすめの鍵が実在する・12/10 の外れ（check_pattern のメニューは regex）が地図に出る
import assert from "node:assert/strict";
import { aixMapRows, aixMapGaps, AIX_RECORDS, PICKER_RECOMMEND, aixPickerMapLine } from "../aix-map";
import { AIX_PICKERS } from "../aix-pickers";
import { AIX_KIND } from "../action-ledger";

let pass = 0;
const t = (name: string, fn: () => void) => { fn(); pass++; console.log(`  OK  ${name}`); };

t("AIX_PICKERS の全ボタンに送った後の行（AIX_RECORDS）がある", () => {
  for (const k of Object.keys(AIX_PICKERS)) assert.ok(AIX_RECORDS[k], `AIX_RECORDS に ${k} が無い`);
});
t("AIX_RECORDS.ledger は action-ledger の AIX_KIND と同じ（写しが食い違わない）", () => {
  for (const [k, r] of Object.entries(AIX_RECORDS)) assert.equal(r.ledger, AIX_KIND[k]?.kind ?? null, `${k}: 地図 ${r.ledger} ／ 台帳 ${AIX_KIND[k]?.kind ?? null}`);
});
t("おすすめの鍵は AIX_PICKERS に実在する（ui: は画面だけ）", () => {
  for (const k of Object.keys(PICKER_RECOMMEND)) {
    if (k.startsWith("ui:")) continue;
    const [aix, key] = k.split(".");
    assert.ok(AIX_PICKERS[aix]?.pickers.some((p) => p.key === key), `${k} が AIX_PICKERS に無い`);
  }
});
t("全ピッカーが1行ずつ・子のピッカーは親の段を持つ", () => {
  const rows = aixMapRows();
  const n = Object.values(AIX_PICKERS).reduce((s, sp) => s + Math.max(1, sp.pickers.length), 0);
  assert.ok(rows.length >= n);
  const sub = rows.find((r) => r.aixType === "property_check_result" && r.pickerKey === "mgmt_cost_type");
  assert.ok(sub && sub.tier.startsWith("check_pattern=mgmt_initial_cost › "));
});
t("12/10 の外れ: 管理会社に確認した の check_pattern はメニューからは regex（brain_card_only）・抜けの一覧に出る", () => {
  const r = aixMapRows().find((x) => x.aixType === "property_check_result" && x.pickerKey === "check_pattern")!;
  assert.equal(r.recommend.source, "brain_card_only");
  assert.equal(r.brainKnows, "catalog");
  const g = aixMapGaps();
  assert.ok(g.regexRecommend.some((x) => x.startsWith("property_check_result.check_pattern")));
  assert.ok(g.brainUnknown.includes("property_check_result.mgmt_cost_type"));
});
t("ブレインへの1行は既定 off で空・on で子のピッカーの値を並べる", () => {
  assert.equal(aixPickerMapLine("property_check_result", {}), "");
  const on = aixPickerMapLine("property_check_result", { BRAIN_AIX_PICKER_MAP: "on" });
  assert.match(on, /mgmt_cost_type=estimate\/negotiation|mgmt_cost_type/);
  assert.ok(on.length <= 600);
});
console.log(`aix-map: ${pass} pass`);
