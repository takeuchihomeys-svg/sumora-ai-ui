"use strict";
/**
 * 2.8.338 竹内さん「また0件把握していなかった／検索後物件取得しないタイムアウトでリセット→次客」
 */
const fs = require("fs");
const path = require("path");
const EXT = path.join(__dirname, "..", "..", "chrome-extension");
const bulk = fs.readFileSync(path.join(EXT, "bulk-dl.js"), "utf8");
const man = JSON.parse(fs.readFileSync(path.join(EXT, "manifest.json"), "utf8"));
const bn = fs.readFileSync(path.join(__dirname, "..", "..", "app", "lib", "ext-reflect-bottlenecks.ts"), "utf8");
const sa = fs.readFileSync(path.join(EXT, "search-audit.js"), "utf8");

let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log("  ✓ " + name); }
  else { fail++; console.log("  ✗ " + name); }
}

console.log("■ zero+acquire-timeout 2.8.338");
ok("版 ≥2.8.338", /^2\.8\.(33[8-9]|3[4-9]\d|[4-9]\d{2})$/.test(String(man.version)));
ok("0棟だけでも 0/0", /大阪 0棟|normDig\(m0\[1\]\) === "0"/.test(bulk) && /out\.count = "0\/0"/.test(bulk));
ok("early rows0 で zero に届く", /early_rows0/.test(bulk) && /_zeroCount0Check\(why \|\| "early_rows0"\)/.test(bulk));
ok("検索後物件取得待ち 60〜75秒", /ACQUIRE_WAIT_MIN_MS = 60000/.test(bulk) && /ACQUIRE_WAIT_MAX_MS = 75000/.test(bulk));
ok("acquire_timeout 印", /acquire_timeout/.test(bulk) && /acquire_wait_arm/.test(bulk));
ok("タイムアウトで客完了→リセット", /acquire_timeout_no_rows/.test(bulk) && /_finishZeroOrNoAcquire/.test(bulk));
ok("いま＝リセットを押す最中（0件後）", /zero→reset_press/.test(bulk) && /リセットを押す最中/.test(bulk));
// ★ 2.8.347: 前に入った zero_acquire の抜けを試験でも見る
ok("物件あり信号で timeout しない", /_pageShowsAnyPropertySignal/.test(bulk) && /acquire_timeout_skip_has_props/.test(bulk));
ok("timeout＝物件なしと把握", /物件なしと把握/.test(bulk) && /_setPressNote\("zero", "no_props"/.test(bulk));
ok("KEEP dl:acquire_", /dl:acquire_/.test(sa));
ok("地図待ち acquire_after_search", /acquire_after_search/.test(bulk) && /ACQUIRE_WAIT_MIN_MS = 60000/.test(bulk));
ok("いま＝取得待ちが WAIT と連動", /acquire_after_search:\s*"検索後、物件取得の開始を待っている"/.test(bulk));
ok("bottleneck", /zero_acquire_timeout/.test(bn) && /物件なしと把握/.test(bn));

console.log("");
console.log("結果: " + pass + " 件 OK / " + fail + " 件 NG");
if (fail > 0) process.exit(1);
