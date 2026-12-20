// npx tsx app/lib/__tests__/brain-pet-wording.test.ts
// 2026-12-11 作業員D（統括役・F の調べ）: ブレインの材料の pet=false を「ペット: 不可」と書かない（BRAIN_PET_FALSE_WORDING・既定 off）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { petCondPart, petSearchValue, brainPetFalseWordingOn } from "../brain-pet-wording";
import { petCondPart as reCond, petSearchValue as reSearch } from "../condition-change-scope";

let n = 0; const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };

// off（今の字のまま）
ok(petCondPart(true, false) === "ペット: 可" && petCondPart(false, false) === "ペット: 不可" && petCondPart(null, false) === null && petCondPart(undefined, false) === null, "off: 顧客条件は今のまま");
ok(petSearchValue(true, false) === "可" && petSearchValue(false, false) === "不可" && petSearchValue(null, false) === "未設定", "off: 検索条件は今のまま");
// on
ok(petCondPart(true, true) === "ペット: 可（必須）", "on: true は可（必須）");
ok(petCondPart(false, true) === null && petCondPart(null, true) === null, "on: false・null は顧客条件に書かない");
ok(petSearchValue(true, true) === "可（必須）" && petSearchValue(false, true) === "希望なし" && petSearchValue(null, true) === "未設定", "on: 検索条件 true 可（必須）・false 希望なし・null 未設定");
ok(![petCondPart(false, true), petSearchValue(false, true)].some((s) => s?.includes("不可")), "on: false の時「不可」の字が出ない");
// スイッチ
ok(!brainPetFalseWordingOn({}) && brainPetFalseWordingOn({ BRAIN_PET_FALSE_WORDING: "on" }), "既定 off・env の =on");
ok(petCondPart(false) === "ペット: 不可", "既定（口なし・env なし）は今のまま");
// 再輸出・配線（brain-core は既存の2行だけを替える）
ok(reCond === petCondPart && reSearch === petSearchValue, "condition-change-scope から再輸出");
const root = join(__dirname, "..", "..", "..");
const core = readFileSync(join(root, "app/lib/brain-core.ts"), "utf8");
ok(core.includes("petCondPart(pc?.pet as boolean | null | undefined)") && core.includes("ペット: ${petSearchValue(pc.pet as boolean | null | undefined)}"), "brain-core の2行が関数を通る");
ok(!core.includes('ペット: ${pc.pet ? "可" : "不可"}') && !core.includes('(pc.pet ? "可" : "不可")'), "brain-core に古い書き方が残っていない");
ok(readFileSync(join(root, "app/lib/switch-stage.ts"), "utf8").includes('{ name: "BRAIN_PET_FALSE_WORDING", defaultStage: { kind: "off" } }'), "段の表（既定 off）");
console.log(`brain-pet-wording: ${n} OK`);
