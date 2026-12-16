// npx tsx scripts/lib/__tests__/pref-map-sync-cause.test.ts
// 2026-12-16 作業員W3（#1391 の (4)）: 必須・NG の増減の出所の分け（列が本当に変わったか）
import assert from "node:assert/strict";
import { strongChangesOf, causeOf } from "../pref-map-sync-cause";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const AT = "2026-12-09T04:00:00Z";

t("必須・NG に上がる／下がるだけを拾う（第一↔第二・字だけは拾わない）", () => {
  const r = strongChangesOf([
    { item: "rent", kind: "strength", from: "first", to: "must" },
    { item: "walk", kind: "strength", from: "ng", to: "second" },
    { item: "area", kind: "add", to: "ng" },
    { item: "pet", kind: "remove", from: "must" },
    { item: "floor_plan", kind: "strength", from: "first", to: "second" },
    { item: "equipment", kind: "quote", from: "a", to: "b" },
    { item: "building_age", kind: "strength", from: "must", to: "ng" },
  ]);
  assert.deepEqual(r.map((x) => `${x.item}:${x.dir}`), ["rent:up", "walk:down", "area:up", "pet:down"]);
});

t("地図の時刻より後にその項目の列が変わった＝direct", () => {
  assert.equal(causeOf("rent", AT, [{ changed_field: "rent_max", created_at: "2026-12-10T00:00:00Z" }], true), "direct");
});

t("地図の時刻より前の変わりは数えない＝none（読みの変わり）", () => {
  assert.equal(causeOf("rent", AT, [{ changed_field: "rent_max", created_at: "2026-12-01T00:00:00Z" }], true), "none");
});

t("別の項目の列だけ変わった＝none", () => {
  assert.equal(causeOf("rent", AT, [{ changed_field: "floor_plan", created_at: "2026-12-10T00:00:00Z" }], true), "none");
});

t("自由文の列だけ変わった＝text（設備は直接の列が無いので text か none）", () => {
  assert.equal(causeOf("equipment", AT, [{ changed_field: "preferences", created_at: "2026-12-10T00:00:00Z" }], true), "text");
  assert.equal(causeOf("equipment", AT, [], true), "none");
});

t("直接の列と自由文の両方が変わった時は direct を先に", () => {
  assert.equal(causeOf("area", AT, [{ changed_field: "ng_points", created_at: "2026-12-11T00:00:00Z" }, { changed_field: "desired_area", created_at: "2026-12-11T00:00:00Z" }], true), "direct");
});

t("地図が無かった客は new_map（履歴を問わない）", () => {
  assert.equal(causeOf("rent", null, [], false), "new_map");
});

console.log(`pass ${n}`);
