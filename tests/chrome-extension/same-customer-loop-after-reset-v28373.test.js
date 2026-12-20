/**
 * 2.8.373: 送付後リセットが済んだ客を、裏の起き直しで第1希望からやり直さない。
 *   本番 #1761→#1762→#1763: 全部 pass=tier1・件数148/215・済=0・再開:sw_restart。
 *   node tests/chrome-extension/same-customer-loop-after-reset-v28373.test.js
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

console.log("■ same-customer-loop-after-reset-v28373");
ok("版 ≥2.8.373", /^2\.8\.(37[3-9]|3[8-9]\d|[4-9]\d{2})$/.test(man.version));
ok("5か所同じ版", man.version === (page.match(/_AXLX_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (itandi.match(/_AXLX_ITANDI_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (rules.match(/AUTO_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]
  && man.version === (itRules.match(/ITANDI_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]);

ok("検索終わりの印を残す", /function _stampLastSearchDone/.test(bg) && /axlx_last_search_done/.test(bg));
ok("済んだ客の行き先を決める", /async function _bulkFinishedPlan/.test(bg));
ok("検索の印だけでは次客へ進めない", /if \(!done && !\(last && resetOk\)\) return out/.test(bg)
  && /out\.searched = true/.test(bg));
ok("件数が足りれば第2希望にしない", /shouldRetry\(meta\.minResults, out\.count, false\)/.test(bg));
ok("kick は済んだ客を第1希望からやり直さない", /検索が済んだ客は stage=pre でも第1希望からやり直さない/.test(bg)
  && /_finPlan\.finished && !_finPlan\.needTier2/.test(bg)
  && /start = idx \+ 1/.test(bg));
ok("検索済・送付待ちは入れ直さない", /_finPlan\.searched && !_finPlan\.finished/.test(bg)
  && /search_done_wait/.test(bg));
ok("件数少ない時だけ同じ客の第2希望", /_finPlan\.finished && _finPlan\.needTier2/.test(bg)
  && /_startRank = 2/.test(bg)
  && /_startRank !== 2/.test(bg));
ok("再開はキューを読んで済んだ客を飛ばす", /if \(_resume\) \{\s*try \{ await _bulkQueueLoad/.test(bg)
  && /済んだ客を飛ばす/.test(bg)
  && /_finSkip\.finished && !_finSkip\.needTier2 && _resetSkip/.test(bg));
ok("再開で検索済・送付待ちなら入れ直さない", /_finSkip\.searched && !_finSkip\.finished/.test(bg)
  && /_bulkHoldForSend = true/.test(bg)
  && /_finSkip\.finished && !_finSkip\.needTier2 && !_resetSkip/.test(bg));
ok("裏の起き直しは済んだ客を待たず kick", /検索とリセットが済んだ客は、入力中扱いで待たず次へ/.test(bg)
  && /if \(_finSw\.finished\)/.test(bg)
  && /_searchedSw = !!_finSw\.searched/.test(bg)
  && /q\.stage === "running" \|\| _searchedSw/.test(bg));
ok("見張りの beat が新しい時は見直す", /if \(_swTry < 40\) setTimeout\(function \(\) \{ _swWdRun\(_swTry \+ 1\); \}, 30000\)/.test(bg));
ok("送付完了でも検索終わりの印", /_stampLastSearchDone\(msg\.customerId/.test(bg));
ok("止めてリセットで印を消す", /axlx_last_search_done/.test(bg) && /_bulkWipeLeftovers/.test(bg));
ok("KEEP/PIN に kick_advance_finished", sa.KEEP_STEP.test("kick_advance_finished") && sa.PIN_STEP.test("kick_advance_finished"));
ok("bn と層", /same_customer_loop_after_reset/.test(bn) && /same_customer_loop_after_reset:\s*"handoff_next"/.test(layer));
ok("latest-improve に載せる", /same-customer-loop-after-reset-v28373\.test\.js/.test(verify));
ok("取りこぼし型に足す", /送付後リセットのあと、同じ客を第1希望からやり直していた（2\.8\.373）/.test(deep));

if (fail) {
  console.log("NG " + fail);
  process.exit(1);
}
console.log("OK");
