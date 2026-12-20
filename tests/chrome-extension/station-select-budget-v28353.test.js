/**
 * 2.8.353 竹内さん「ずっと駅の選択で駅探し続けている／3分で見つからなければ選んだ分で確定」
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..", "..");
const page = fs.readFileSync(path.join(root, "chrome-extension", "page-script.js"), "utf8");
const man = JSON.parse(fs.readFileSync(path.join(root, "chrome-extension", "manifest.json"), "utf8"));
const bn = fs.readFileSync(path.join(root, "app/lib/ext-reflect-bottlenecks.ts"), "utf8");
const map = fs.readFileSync(path.join(root, "app/lib/loop-flow-map.ts"), "utf8");
const audit = fs.readFileSync(path.join(root, "chrome-extension", "search-audit.js"), "utf8");

let failed = 0;
function ok(name, cond) {
  if (cond) console.log("  ✅ " + name);
  else {
    console.log("  ❌ " + name);
    failed++;
  }
}

console.log("■ station select budget 2.8.353");
ok("版 ≥2.8.353", /^2\.8\.(35[3-9]|3[6-9]\d|[4-9]\d{2})$/.test(man.version));
ok("3分予算定数", /STATION_SELECT_BUDGET_MS = 180000/.test(page));
ok("武装", /function _armStationSelectBudget\(/.test(page));
ok("押す列クリア", /station_select_budget_qclear/.test(page));
ok("部分確定", /station_select_budget_partial/.test(page) && /__axlxStationPartialConfirm/.test(page));
ok("closeStationModal が部分確定を許す", /_partialOk && \(_wantOkC < 1/.test(page) || /__axlxStationPartialConfirm && _wantOkC >= 1/.test(page));
ok("試行上限でも部分確定", /station_select_timeout_partial/.test(page));
ok("地図 onFail に3分", /壁時計3分/.test(map) && /station_select_budget_partial/.test(map));
ok("KEEP_STEP", /page:station_select_budget_/.test(audit));
ok("bottleneck", /station_select_budget_3m/.test(bn));

if (failed) {
  console.log("FAIL " + failed);
  process.exit(1);
}
console.log("OK");
