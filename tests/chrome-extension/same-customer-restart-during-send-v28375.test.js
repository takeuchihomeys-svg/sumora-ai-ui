/**
 * 2.8.375: 検索のあと送付が終わるまで、同じ客を第1希望から入れ直さない。
 *   本番 #1769→#1770: 2頁目の送付中に裏が起き直し、同じ客の第1希望がまた始まった。
 *   node tests/chrome-extension/same-customer-restart-during-send-v28375.test.js
 */
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "../..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const man = JSON.parse(read("chrome-extension/manifest.json"));
const bg = read("chrome-extension/background.js");
const page = read("chrome-extension/page-script.js");
const itandi = read("chrome-extension/itandi-page-script.js");
const rules = read("app/lib/auto-procedure-rules.ts");
const itRules = read("app/lib/auto-itandi-rules.ts");
const bn = read("app/lib/ext-reflect-bottlenecks.ts");
const layer = read("app/lib/layer-upstream-sweep.ts");
const verify = read("app/lib/ext-latest-improve-verify.ts");
const deep = read("app/lib/deep-cause-checklist.ts");
const sa = require(path.join(root, "chrome-extension/search-audit.js"));

let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  OK " + name);
  else {
    fail++;
    console.log("  NG " + name);
  }
}

console.log("■ same-customer-restart-during-send-v28375");
ok("版 ≥2.8.375", /^2\.8\.(37[5-9]|3[8-9]\d|[4-9]\d{2})$/.test(man.version));
ok("5か所同じ版", man.version === (page.match(/_AXLX_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (itandi.match(/_AXLX_ITANDI_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (rules.match(/AUTO_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]
  && man.version === (itRules.match(/ITANDI_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]);

ok("検索終わりの印は送付の前", /検索が終わった時点で印を残す/.test(bg)
  && /_stampLastSearchDone\(customerId, _keepFillCount, _rankFillDone\)/.test(bg)
  && /search_done_hold/.test(bg));
ok("送付中の同じ客を見る", /async function _bulkSameCidSearchOpen/.test(bg)
  && /送付は頁の上限まで10分を超える/.test(bg));
ok("kick は送付中に入れ直さない", /検索後の送付中→入れ直さない/.test(bg)
  && /_sendOpenKick = await _bulkSameCidSearchOpen\(q\.cid\)/.test(bg)
  && /else if \(_sendOpenKick\)/.test(bg));
ok("再開は送付中に入れ直さない", /_sendOpenSkip && !_finSkip\.finished/.test(bg)
  && /_bulkHoldForSend = true/.test(bg));
ok("送付中は入力前リセットもしない", /検索後の送付がまだ → リセットも入れ直しもしない/.test(bg)
  && /_sendOpenApi/.test(bg));
ok("裏の起き直しは送付中を待つ", /_bulkSameCidSearchOpen\(String\(q\.cid\)\)/.test(bg)
  && /_wdOpen/.test(bg)
  && /送付中=/.test(bg));
ok("入力前リセットの印は開いている回へ残す", /_resetBeforeFill\(_bc, _auditOpenRunId\(String\(_bc\.id\), "realpro"\)\)/.test(bg));
ok("KEEP/PIN に search_done_hold", sa.KEEP_STEP.test("search_done_hold") && sa.PIN_STEP.test("search_done_hold"));
ok("bn と層", /same_customer_restart_during_send/.test(bn)
  && /same_customer_restart_during_send:\s*"handoff_next"/.test(layer));
ok("latest-improve に載せる", /same-customer-restart-during-send-v28375\.test\.js/.test(verify));
ok("取りこぼし型に足す", /検索のあと送付の途中で、同じ客を第1希望から入れ直していた（2\.8\.375）/.test(deep));

if (fail) {
  console.log("NG " + fail);
  process.exit(1);
}
console.log("OK");
