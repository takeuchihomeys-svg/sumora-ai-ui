// 実行: npx tsx app/lib/__tests__/current-property-name-repair.test.ts（決定論・LLM/DB なし・名前は形だけ実物に似せて作った物）
// 2026-12-02 作業員A（C の見積書の取り違え B 型）: 読み違いの名前を号室が同じ台帳の物件1つに寄せる
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repairNameToLedger, currentPropertyNameRepairOn, repairCurrentPropertyFor } from "../current-property-name-repair";
let pass = 0, fail = 0;
const t = (name: string, ok: boolean) => { if (ok) { pass++; console.log("  OK ", name); } else { fail++; console.log("  NG ", name); } };
t("既定 off", !currentPropertyNameRepairOn({}) && currentPropertyNameRepairOn({ CURRENT_PROPERTY_NAME_REPAIR: "on" }));
const a = repairNameToLedger("ラヴィータ西橘田603号室", ["ラ ヴィータ西梅田 603号室", "別の物件 101"]);
t("画像の読み取りの1字の崩れ（西橘田⇔西梅田）→ 台帳の表記", !!a?.repaired && /西梅田/.test(a.value));
const b = repairNameToLedger("サンシエ南泉 201", ["サンシエ南巽 201"]);
t("資料の読み取りの崩れ（南泉⇔南巽）→ 台帳の表記", !!b?.repaired && /南巽/.test(b.value));
const c = repairNameToLedger("シーズンフラッツ心斎橋イースト 805", ["シーズンフラッツ心斎橋EAST 805"]);
t("カナと英字（イースト⇔EAST）→ 台帳の書き方", !!c?.repaired && /EAST/.test(c.value));
t("台帳と書き方まで同じなら変えない", repairNameToLedger("プレジオ難波EURO 402", ["プレジオ難波EURO 402"])?.repaired === false);
t("号室が違う物件には寄せない", repairNameToLedger("テスト北タワー 704", ["テスト南タワー 1006"])?.repaired === false);
t("シリーズの番号が同じでも建物が遠ければ寄せない（スプランディッド難波WESTⅢ⇔鶴渡西Ⅲ）", repairNameToLedger("スプランディッド難波WESTⅢ 501", ["鶴渡西Ⅲ 501"])?.repaired === false);
t("当たる物が2つ以上なら寄せない（推測しない）", repairNameToLedger("ラヴィータ西橘田 603", ["ラヴィータ西梅田 603", "ラヴィータ西田辺 603"])?.repaired === false);
t("号室が無い名前は寄せない", repairNameToLedger("ラヴィータ西橘田", ["ラヴィータ西梅田 603"])?.repaired === false);
t("名前が無ければ null", repairNameToLedger(null, ["x 101"]) === null);
const src = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8").replace(/\r\n/g, "\n");
t("配線: 実在ゲートと台帳の寄せの後の1つの口（repairCurrentPropertyFor）", /\.repairCurrentPropertyFor\(refinedCp\.value, /.test(src));
{ const marks: Record<string, number> = {};
  t("口: off はそのまま", repairCurrentPropertyFor("サンシエ南泉 201", ["サンシエ南巽 201"], marks, null, {}) === "サンシエ南泉 201");
  t("口: on で寄せる・印", /南巽/.test(String(repairCurrentPropertyFor("サンシエ南泉 201", ["サンシエ南巽 201"], marks, null, { CURRENT_PROPERTY_NAME_REPAIR: "on" }))) && marks.current_property_name_repair === 1); }
console.log(`current-property-name-repair: ${pass} pass / ${fail} fail`);
if (fail) process.exitCode = 1;
