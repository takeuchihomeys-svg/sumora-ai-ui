/**
 * 2.8.376: 次の客の条件は、結果ページが残っていないことを確かめてから API で読み直し、入れる。
 *   本番 2026-12-20 #1772: 2人目の監査が started のまま steps 空。画面は結果ページのまま「APIから読み直している最中」。
 *   node tests/chrome-extension/api-reload-before-fill-v28376.test.js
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

let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  OK " + name);
  else {
    fail++;
    console.log("  NG " + name);
  }
}

console.log("■ api-reload-before-fill-v28376");
ok("版 ≥2.8.376", /^2\.8\.(37[6-9]|3[8-9]\d|[4-9]\d{2})$/.test(man.version));
ok("5か所同じ版", man.version === (page.match(/_AXLX_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (itandi.match(/_AXLX_ITANDI_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (rules.match(/AUTO_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]
  && man.version === (itRules.match(/ITANDI_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]);

ok("結果ページ判定は www あり／なしの両方", /async function _realproResultsStillOnPage/.test(bg)
  && /https:\/\/www\.realnetpro\.com\/\*", "https:\/\/realnetpro\.com\/\*"/.test(bg));
ok("リセットのタブも www あり／なし", /_resetBeforeFillOnce/.test(bg)
  && (bg.match(/chrome\.tabs\.query\(\{ url: \["https:\/\/www\.realnetpro\.com\/\*", "https:\/\/realnetpro\.com\/\*"\] \}\)/g) || []).length >= 3);
ok("結果残りでは API を読まない", /結果ページ残り → API読み直しの前に止める/.test(bg)
  && /結果ページが残ったまま → この客のAPI読み直しに入らない/.test(bg));
ok("API前リセットの印は前客の開いている回へ", /この客の監査はまだ始まっていない。印は前客の開いている回へ残す/.test(bg));
ok("始めた直後に段を送る", /始めた直後に段を送る/.test(bg) && /flushSoon\(run\.run_id, 800\)/.test(bg));
ok("読み直し結果を入れる前に監査へ残す", /ループ先頭の読み直し結果を、入れる前に監査へ残す/.test(bg)
  && /customer_api_reload/.test(bg));
ok("検索前の running は送付待ちにしない", /kick_retry_before_search/.test(bg)
  && /sw_restart_before_search/.test(bg)
  && /検索前で止まっていた→同じ客のAPI読み直しからやり直す/.test(bg));
ok("検索済みの送付待ちは残る", /検索後の送付中→リセットも入れ直しもしない/.test(bg)
  && /function _bulkSameCidSearchOpen/.test(bg));
ok("1人目はリセットしない条件が残る", /_firstCustReset/.test(bg) && /この一括の最初の客はリセットしない/.test(bg));

ok("bn", /id: "api_reload_before_fill"/.test(bn));
ok("層", /api_reload_before_fill:\s*"handoff_next"/.test(layer));
ok("最新ゲート", /api-reload-before-fill-v28376\.test\.js/.test(verify));
ok("取りこぼし型", /結果ページが残ったまま次客のAPI読み直しで止まり、入れる所まで進まなかった（2\.8\.376）/.test(deep));

if (fail) {
  console.log("FAIL " + fail);
  process.exit(1);
}
console.log("api-reload-before-fill-v28376.test OK");
