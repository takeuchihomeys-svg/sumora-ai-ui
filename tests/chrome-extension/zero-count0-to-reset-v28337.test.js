"use strict";
/**
 * 2.8.337 竹内さん「前客が空なのにリセットされない／把握できているはず／手順書の分岐」
 *   本番 #1705: 0棟0戸なのに zero_count0_finish 無し・客完了→リセットに入れず
 *   → armed 前でも検索確認済なら終える／結果ページは reset_before_fill 見送り取消／reset_hidden 中は API いまへ進めない
 */
const fs = require("fs");
const path = require("path");
const EXT = path.join(__dirname, "..", "..", "chrome-extension");
const bulk = fs.readFileSync(path.join(EXT, "bulk-dl.js"), "utf8");
const bg = fs.readFileSync(path.join(EXT, "background.js"), "utf8");
const man = JSON.parse(fs.readFileSync(path.join(EXT, "manifest.json"), "utf8"));
const bn = fs.readFileSync(path.join(__dirname, "..", "..", "app", "lib", "ext-reflect-bottlenecks.ts"), "utf8");

let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log("  ✓ " + name); }
  else { fail++; console.log("  ✗ " + name); }
}

console.log("■ zero-count0→reset 2.8.337");
ok("版 ≥2.8.337", /^2\.8\.(33[7-9]|3[4-9]\d|[4-9]\d{2})$/.test(String(man.version)));
ok("_zeroCount0CanFinish がある", /function _zeroCount0CanFinish\(/.test(bulk));
ok("armed または検索確認で終えてよい", /_autoSendArmed[\s\S]{0,80}_isSearchConfirmGrasp/.test(bulk) || /_zeroCount0CanFinish\(\)/.test(bulk));
ok("確認済未armed の印", /確認済未armed/.test(bulk));
ok("rows0 待ちから zero 確認を呼ぶ", /if \(_zeroCount0Check\(why\)\) return false;/.test(bulk));
ok("建物詳細のままなら reset_before_fill 見送り取消", /見送り取消=建物詳細のまま/.test(bg));
ok("空フォーム（method=estate）では見送りを取消さない", !/見送り取消=検索結果のまま/.test(bg));
ok("reset_hidden 中は done_gap→API を進めない", /reset_hidden[\s\S]{0,120}_advanceNowAfterDoneGap|String\(_waitIdNow \|\| ""\) === "reset_hidden"[\s\S]{0,80}return false/.test(bulk));
ok("0件のいま＝リセットを押す最中", /zero→reset_press/.test(bulk) && /リセットを押す最中/.test(bulk));
ok("rows0 待ちで沈黙保険", /_armPipelineSilence\("rows0_wait"\)/.test(bulk));
ok("沈黙保険も検索確認済で客完了可", /_autoSendArmed \|\| _zeroCount0CanFinish\(\)/.test(bulk));
ok("結果表示待ちは60〜75秒", /PAGE_DISPLAY_WAIT_MIN_MS = 60000/.test(bulk) && /PAGE_DISPLAY_WAIT_MAX_MS = 75000/.test(bulk));
ok("bottleneck zero_count0_to_reset", /zero_count0_to_reset/.test(bn));

console.log("");
console.log("結果: " + pass + " 件 OK / " + fail + " 件 NG");
if (fail > 0) process.exit(1);
