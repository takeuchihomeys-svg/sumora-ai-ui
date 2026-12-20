/**
 * 2.8.364: API失敗・一時エラーで監査なし次客飛ばし禁止／同じ客をやり直す
 */
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..", "..");
const bg = fs.readFileSync(path.join(root, "chrome-extension", "background.js"), "utf8");
const audit = fs.readFileSync(path.join(root, "chrome-extension", "search-audit.js"), "utf8");
const bn = fs.readFileSync(path.join(root, "app", "lib", "ext-reflect-bottlenecks.ts"), "utf8");
const layer = fs.readFileSync(path.join(root, "app", "lib", "layer-upstream-sweep.ts"), "utf8");

let n = 0;
let fail = 0;
function ok(name, cond) {
  n++;
  if (cond) console.log("  OK " + name);
  else {
    fail++;
    console.log("  NG " + name);
  }
}

console.log("■ bulk-no-silent-skip-api-v28364");
ok("API失敗に bulk_skip_api_reload 監査", /bulk_skip_api_reload/.test(bg));
ok("2回までは同じ客やり直し", /_failN < 3/.test(bg) && /_bulkLeaveForRetry = true/.test(bg));
ok("一時エラーは done+handled にしないで break", /bulk_retry_same/.test(bg) && /一時エラー→次客へ飛ばさず同じ客をやり直す/.test(bg));
ok("stuck_retry_same + retrySame", /stuck_retry_same/.test(bg) && /retrySame: true/.test(bg));
ok("recent_kick をやり直しでは通す", /stuck_retry_same/.test(bg) && /o\.retrySame && String\(why/.test(bg));
ok("_fetchOneCustomerById で欠落を埋める", /function _fetchOneCustomerById/.test(bg) && /_axlxMissing/.test(bg));
ok("再開でも ids の順を崩さない", /ids: _bulkIds\.map\(String\)/.test(bg));
ok("客間待ち中は API最中と偽らない", /次のお客さんまでの間/.test(bg) && /publish_api_reload/.test(bg));
ok("KEEP/RULE に新段", /bulk_skip_api_reload/.test(audit) && /bulk_retry_same/.test(audit));
ok("bottleneck 登録", /bulk_no_silent_skip_api_retry/.test(bn));
ok("BOTTLENECK_LAYER", /bulk_no_silent_skip_api_retry:\s*"handoff_next"/.test(layer));
ok("意図的スキップの handled 経路は残る", /AXLX_NO_PLACE\|AXLX_API_RELOAD_FAILED/.test(bg) && /handledCids: _bulkHandledCidsWith/.test(bg));

console.log(fail ? `\nFAIL ${fail}/${n}` : `\nPASS ${n}/${n}`);
process.exit(fail ? 1 : 0);
