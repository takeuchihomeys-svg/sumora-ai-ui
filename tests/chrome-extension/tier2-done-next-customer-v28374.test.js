/**
 * 2.8.374: 第2希望が済んだら、同じ客で第2希望を繰り返さず次のお客さんへ進む。
 *   本番 #1764→#1768: 枠は第2希望、入れる条件は第1希望のまま、pass=tier1、同じ客を繰り返した。
 *   node tests/chrome-extension/tier2-done-next-customer-v28374.test.js
 */
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "../..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const man = JSON.parse(read("chrome-extension/manifest.json"));
const bg = read("chrome-extension/background.js");
const page = read("chrome-extension/page-script.js");
const itandi = read("chrome-extension/itandi-page-script.js");
const popup = read("chrome-extension/popup.js");
const under = read("chrome-extension/underbar.js");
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

console.log("■ tier2-done-next-customer-v28374");
ok("版 ≥2.8.374", /^2\.8\.(37[4-9]|3[8-9]\d|[4-9]\d{2})$/.test(man.version));
ok("5か所同じ版", man.version === (page.match(/_AXLX_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (itandi.match(/_AXLX_ITANDI_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (rules.match(/AUTO_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]
  && man.version === (itRules.match(/ITANDI_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]);

ok("第2希望の印を残す", /function _stampTierProgress/.test(bg) && /axlx_tier_progress/.test(bg));
ok("第2希望の印を下げない", /同じ客の第2希望の印を、あとの第1希望の印で下げない/.test(bg));
ok("第2希望済みなら次客", /if \(out\.tierRank === 2\) return out/.test(bg)
  && /第2希望が済んだ印があれば/.test(bg));
ok("第2希望の途中は第1希望へ戻さない", /第2希望の途中で裏が落ちても、第1希望へ戻さず第2希望から続ける/.test(bg)
  && /Number\(_tpResume\.rank\) === 2 && Number\(_tpResume\.doneRank\) !== 2/.test(bg));
ok("第2希望の終わりを残して次客へ", /_stampLastSearchDone\(String\(_bc\.id\), _bulkPropN, 2\)/.test(bg)
  && /第2希望が終わった→次のお客さんへ/.test(bg));
ok("送付完了は印を書いてから kick", /第2希望の印を書いてから kick する/.test(bg)
  && /_stampDoneP\.then/.test(bg));
ok("popup へ希望段を渡す", /tierRank:\s+opts && Number\(opts\.tierRank\) === 2 \? 2 : 1/.test(bg)
  && /tierRank: msg\.tierRank \|\| null/.test(under)
  && /self\._axlxBulkTierRank = d && Number\(d\.tierRank\) === 2 \? 2 : 1/.test(popup));
ok("popup は第2希望の条件で入れる", /function _applyBulkTierToSelected/.test(popup)
  && /AxlxConditionTiers\.apply\(selectedCustomer, 2\)/.test(popup)
  && /_bulkTier2Fill\(\)/.test(popup)
  && /function _bulkTier2Fill\(\) \{\s*try \{ return Number\(self\._axlxBulkTierRank\) === 2;/.test(popup)
  && /function _ensureBulkTierReady/.test(popup)
  && /読み直しは第1希望の行。第2希望の回は載せ直さないと駅・家賃が第1希望へ戻る/.test(popup)
  && /欄を読む前に第2希望を載せる/.test(popup));
ok("第2希望の印を第1希望の検索終わりで下げない", /Number\(prog\.doneRank\) === 2/.test(bg)
  && /_tpRem && Number\(_tpRem\.doneRank\) === 2/.test(bg));
ok("点検の pass は入れた段", /_tierRankNow = \(ctx && Number\(ctx\.tierRank\) === 2\)/.test(popup)
  && /_CT\.apply\(customer, _tierRankNow\)/.test(popup));
ok("止めてリセットで印を消す", /axlx_tier_progress/.test(bg) && /_bulkWipeLeftovers/.test(bg));
ok("KEEP/PIN に tier2_done", sa.KEEP_STEP.test("tier2_done") && sa.PIN_STEP.test("tier2_done"));
ok("bn と層", /tier2_done_goes_next/.test(bn) && /tier2_done_goes_next:\s*"handoff_next"/.test(layer));
ok("latest-improve に載せる", /tier2-done-next-customer-v28374\.test\.js/.test(verify));
ok("取りこぼし型に足す", /第2希望まで進んだのに、第2希望の検索を繰り返して次のお客さんへ進まなかった（2\.8\.374）/.test(deep));

if (fail) {
  console.log("NG " + fail);
  process.exit(1);
}
console.log("OK");
