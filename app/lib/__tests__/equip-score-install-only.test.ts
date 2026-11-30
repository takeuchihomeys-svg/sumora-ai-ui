// app/lib/__tests__/equip-score-install-only.test.ts — 物件出しの点数でも「設置可」だけは付いている扱いにしない（#479・竹内さんの決め② 11/30・EQUIP_SCORE_INSTALL_ONLY 既定 off）
import { parseListingEquipment, equipScoreInstallOnlyOn, splitInstallOnlyItems, readEquipmentItemsFromText } from "../listing-equipment";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const withEnv = <T,>(v: string | undefined, f: () => T): T => { const o = process.env.EQUIP_SCORE_INSTALL_ONLY; if (v === undefined) delete process.env.EQUIP_SCORE_INSTALL_ONLY; else process.env.EQUIP_SCORE_INSTALL_ONLY = v; try { return f(); } finally { if (o === undefined) delete process.env.EQUIP_SCORE_INSTALL_ONLY; else process.env.EQUIP_SCORE_INSTALL_ONLY = o; } };

t("既定 off", equipScoreInstallOnlyOn({}) === false && equipScoreInstallOnlyOn({ EQUIP_SCORE_INSTALL_ONLY: "on" }) === true);
const doc = "所在階 4 階 主要採光面 南向き\n設備\n都市ガス , バス‧トイレ別 , ガスコンロ設置可 , エアコン取付可 , 独立洗面台\n備考\nなし";
const off = withEnv(undefined, () => parseListingEquipment(doc));
const on = withEnv("on", () => parseListingEquipment(doc));
t("off: 今まで通り（設置可も有る）", off.items.gas_stove.status === "ok" && off.items.aircon.status === "ok", { g: off.items.gas_stove, a: off.items.aircon });
t("on: 設置可だけは記載なし", on.items.gas_stove.status === "unlisted" && on.items.aircon.status === "unlisted" && /設置可/.test(on.items.gas_stove.hint ?? ""), { g: on.items.gas_stove, a: on.items.aircon });
t("on: ほかの項目は同じ", on.items.washbasin.status === off.items.washbasin.status && on.items.bath_toilet.status === off.items.bath_toilet.status && on.items.city_gas.status === off.items.city_gas.status && on.items.south.status === off.items.south.status);
const doc2 = "所在階 3 階 主要採光面 東向き\n設備\nシステムキッチン（ガスコンロ） , ガスコンロ設置可\n備考\nなし";
t("on: 別の所に付いている書き方があれば下げない", withEnv("on", () => parseListingEquipment(doc2)).items.gas_stove.status === "ok");
t("芯: 上げることは無い", splitInstallOnlyItems(readEquipmentItemsFromText("エアコンなし"), "エアコンなし").items.aircon?.status === "ng");
console.log(`equip-score-install-only: ${pass} 通過 / ${fail} 失敗`);
if (fail) process.exit(1);
