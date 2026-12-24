/**
 * 2.8.382 竹内さん（2026-12-23「進めてよい。それで大丈夫やで」）:
 *   個別検索でも、第1希望で送れた物件が5件より少なく第2希望があれば、同じお客さんで第2希望へ進む。
 *   判断は一括と同じ1つの関数。枝と件数の出所を search_audits に残す。
 *   個別の完了では、止まっている古い一括を再開しない。
 *   node tests/chrome-extension/individual-tier2-v28382.test.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "../..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const bg = read("chrome-extension/background.js");
const tiers = read("chrome-extension/condition-tiers-ext.js");
const audit = read("chrome-extension/search-audit.js");
const map = read("app/lib/loop-flow-map.ts");
const man = JSON.parse(read("chrome-extension/manifest.json"));
const page = read("chrome-extension/page-script.js");
const itandi = read("chrome-extension/itandi-page-script.js");
const rules = read("app/lib/auto-procedure-rules.ts");
const itRules = read("app/lib/auto-itandi-rules.ts");
const bn = read("app/lib/ext-reflect-bottlenecks.ts");
const layer = read("app/lib/layer-upstream-sweep.ts");
const verify = read("app/lib/ext-latest-improve-verify.ts");
const deep = read("app/lib/deep-cause-checklist.ts");

let failed = 0;
function ok(name, cond) {
  if (cond) console.log("  ✅ " + name);
  else {
    console.log("  ❌ " + name);
    failed++;
  }
}

console.log("■ individual-tier2-v28382");
ok("版は 2.8.382 以降", man.version >= "2.8.382");
ok("5か所同じ版", man.version === (page.match(/_AXLX_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (itandi.match(/_AXLX_ITANDI_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (rules.match(/AUTO_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]
  && man.version === (itRules.match(/ITANDI_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]);

const g = {};
vm.runInNewContext(tiers, { self: g, module: { exports: {} }, console });
const CT = g.AxlxConditionTiers;
ok("判断の関数が1つ", !!(CT && CT.decideRetry && CT.decideRetryText));

const base = { rank: 1, hasRetry: true, minResults: 5, countUnknown: false, alreadyTier2: false };
const d1779 = CT.decideRetry(Object.assign({}, base, { sentCount: 3, searchCount: 5 }));
ok("送れた3件・検索5件 → 第2希望（出所は送った件数）", d1779.needTier2 && d1779.branch === "tier2" && d1779.count === 3 && d1779.countFrom === "sent");
ok("判断文に枝と出所", /枝=tier2/.test(CT.decideRetryText(d1779)) && /出所=送った件数/.test(CT.decideRetryText(d1779)) && /検索=5/.test(CT.decideRetryText(d1779)));

const d5 = CT.decideRetry(Object.assign({}, base, { sentCount: 5, searchCount: 5 }));
ok("送れた5件 → 第2希望にしない", !d5.needTier2 && d5.branch === "enough");

const dSearch = CT.decideRetry(Object.assign({}, base, { sentCount: null, searchCount: 4 }));
ok("送れた件数が無い時だけ検索の件数", dSearch.needTier2 && dSearch.countFrom === "search" && dSearch.count === 4);

const dUnk = CT.decideRetry(Object.assign({}, base, { sentCount: 1, searchCount: 1, countUnknown: true }));
ok("件数不明 → しない", !dUnk.needTier2 && dUnk.branch === "count_unknown");

const dNo = CT.decideRetry(Object.assign({}, base, { hasRetry: false, sentCount: 1 }));
ok("第2希望が無い → しない", !dNo.needTier2 && dNo.branch === "no_tier2");

const dDone = CT.decideRetry(Object.assign({}, base, { rank: 2, alreadyTier2: true, sentCount: 1 }));
ok("すでに第2希望 → 繰り返さない", !dDone.needTier2 && dDone.branch === "already_tier2");

ok("線は5のまま", CT.decideRetry(Object.assign({}, base, { minResults: 5, sentCount: 4 })).needTier2
  && !CT.decideRetry(Object.assign({}, base, { minResults: 5, sentCount: 5 })).needTier2);

ok("一括の再開も同じ判断", /decideRetry\(/.test(bg) && /sentCount: out\.count/.test(bg));
ok("一括のループも同じ判断", /_tier2DecideFromMeta\(/.test(bg) && /tier_decide/.test(bg));
ok("古い一括の道も同じ判断", /_decLane\.needTier2/.test(bg));
ok("個別の完了で判断する", /async function _afterIndividualSearchDone/.test(bg) && /_continueIndividualTier2/.test(bg));
ok("個別の完了では古い一括を再開しない", /_individualDone/.test(bg) && /_doneTrig === "bulk_manual"/.test(bg)
  && /batch_done_no_loop/.test(bg));
ok("個別の第2希望は tierRank 2 で入れる", /tierRank: 2/.test(bg) && /pass: "tier2"/.test(bg));
ok("KEEP に tier_decide", /tier_decide/.test(audit));
ok("地図は個別検索も含む", /個別検索/.test(map) && /古い一括を再開しない/.test(map));
ok("地図の第2希望は次客と同じ流れのまま", /次のお客さんへ移る時と全く同じ流れ/.test(map));
ok("bn 登録", /individual_search_tier2/.test(bn) && /individual_search_tier2:\s*"handoff_next"/.test(layer));
ok("最新ゲート", /individual_search_tier2/.test(verify));
ok("取りこぼし型", /個別検索の第1希望が足りないのに第2希望へ進まず/.test(deep));

if (failed) {
  console.log("NG " + failed);
  process.exit(1);
}
console.log("OK");
