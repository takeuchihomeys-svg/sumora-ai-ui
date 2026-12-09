// ボタン×情報の種類の表が届いた番の印（app/lib/aix-catalog-map.ts の catalogMapMarkInto）の単体テスト（LLM も DB も使わない）
// 実行: npx tsx app/lib/__tests__/aix-catalog-map-mark.test.ts（全 PASS で exit 0）
import { catalogMapMarkInto } from "../aix-catalog-map";
import { catalogBlockForBrain } from "../aix-catalog";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, detail = "") => { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } };

const offText = catalogBlockForBrain(null, { env: {} });
const onText = catalogBlockForBrain(null, { env: { BRAIN_AIX_CATALOG_MAP: "on" } });
const mOff: Record<string, number> = {}; catalogMapMarkInto(mOff, offText);
ok("off: 一覧に表が無く印は立たない", mOff.aix_catalog_map === undefined && offText.length > 0);
const mOn: Record<string, number> = {}; catalogMapMarkInto(mOn, onText);
ok("on: 印はボタンの数（1以上）", (mOn.aix_catalog_map ?? 0) >= 1, JSON.stringify(mOn));
ok("on: ボタンの数は頭の行の数と同じ", mOn.aix_catalog_map === onText.split("［情報の種類 ").length - 1);
const keep: Record<string, number> = { other: 3 }; catalogMapMarkInto(keep, onText);
ok("ほかの印は消さない", keep.other === 3 && !!keep.aix_catalog_map);
const e: Record<string, number> = {}; catalogMapMarkInto(e, ""); catalogMapMarkInto(e, undefined as unknown as string);
ok("空の文でも落ちない", e.aix_catalog_map === undefined);
console.log(fail ? `FAIL ${fail}（PASS ${pass}）` : `ALL PASS ${pass}`);
process.exit(fail ? 1 : 0);
