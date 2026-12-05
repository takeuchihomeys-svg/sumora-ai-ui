// 2026-12-05 作業員L 2代目（竹内さん「第一希望と第二希望ちゃんとわけて」・画面の部品の形）
// 実行: npx tsx app/lib/__tests__/condition-tiers-view.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildConditionTiers } from "../condition-tiers";
import { tiersViewOf, conditionTiersUiOn } from "../condition-tiers-view";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
const ON = { PROPERTY_CONDITION_TIERS: "on" };
t("既定 off", !conditionTiersUiOn(undefined) && !conditionTiersUiOn("") && conditionTiersUiOn("on"));
t("段が無い・null は何も出さない", tiersViewOf(null) === null && tiersViewOf(undefined) === null);
// 実物の形（C の束 cr001 の答え）: 1DK あれば嬉しいが 1K5 など・家賃 6万台前半・京橋行きやすい・東淀川なども・和室NG
const ct = buildConditionTiers({ form: { floor_plan: "1dkあれば嬉しいが1k5など、8畳あれば助かる", rent: "60000円台前半", area: "京橋行きやすいエリア、東淀川なども", other: "風呂トイレ別で和室NG、二階以上でお願いします" }, env: ON })!;
const v = tiersViewOf(ct)!;
t("第一希望と第二希望の2行", v.tiers.length === 2 && v.tiers[0].label === "第一希望" && v.tiers[1].label === "第二希望");
t("第一: 間取り 1DK・家賃", v.tiers[0].plans === "1DK" && /万まで$/.test(v.tiers[0].rent ?? ""));
t("第二: 1K・洋室5帖以上・替えた項目", v.tiers[1].plans === "1K" && (v.tiers[1].size ?? "").includes("洋室5帖以上") && v.tiers[1].changed.includes("間取り"));
t("エリア: 基準と足した場所（東淀川）", !!v.areaBase && v.areaAdded.some((x) => x.includes("東淀川")));
// 要確認
const u = tiersViewOf(buildConditionTiers({ form: { area: "指定なし", floor_plan: "1K" }, env: ON }))!;
t("要確認の部品を出す", u.unsure.some((x) => x.startsWith("エリア「")));
// 2つの画面で同じ部品を使う（ずれない）
const root = join(__dirname, "..", "..");
const cust = readFileSync(join(root, "customers", "page.tsx"), "utf8"), line = readFileSync(join(root, "page.tsx"), "utf8");
t("物件出しツールと LINE の画面が同じ部品", cust.includes("<ConditionTiersPanel pcId={c.id} />") && line.includes("<ConditionTiersPanel pcId={lc.id}"));
const comp = readFileSync(join(root, "components", "ConditionTiersPanel.tsx"), "utf8");
t("部品はサーバーの部品を読まない（形は純関数・型だけ）", !/from "\.\.\/lib\/(?:condition-tiers-server|supabase-server|switch-stage)"/.test(comp) && comp.includes("tiersViewOf"));
console.log(`condition-tiers-view ok ${n}`);
