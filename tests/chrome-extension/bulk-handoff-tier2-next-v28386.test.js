/**
 * 2.8.386: 客完了のつぎは、第2希望があれば第2希望。その次が次のお客さん。
 *   線の5と段の作り方は変えない。件数が分からない時は第2希望へ進まない。
 *   node tests/chrome-extension/bulk-handoff-tier2-next-v28386.test.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "../..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const man = JSON.parse(read("chrome-extension/manifest.json"));
const bg = read("chrome-extension/background.js");
const page = read("chrome-extension/page-script.js");
const itandi = read("chrome-extension/itandi-page-script.js");
const bulkDl = read("chrome-extension/bulk-dl.js");
const graspJs = read("chrome-extension/bulk-panel-grasp.js");
const graspTs = read("app/lib/bulk-panel-grasp.ts");
const rules = read("app/lib/auto-procedure-rules.ts");
const itRules = read("app/lib/auto-itandi-rules.ts");
const map = read("app/lib/loop-flow-map.ts");
const bn = read("app/lib/ext-reflect-bottlenecks.ts");
const layer = read("app/lib/layer-upstream-sweep.ts");
const verify = read("app/lib/ext-latest-improve-verify.ts");
const deep = read("app/lib/deep-cause-checklist.ts");
const audit = read("chrome-extension/search-audit.js");
const tiers = read("chrome-extension/condition-tiers-ext.js");

let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  OK " + name);
  else {
    fail++;
    console.log("  NG " + name);
  }
}

console.log("■ bulk-handoff-tier2-next-v28386");
ok("版 ≥2.8.386", man.version >= "2.8.386");
ok("5か所同じ版", man.version === (page.match(/_AXLX_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (itandi.match(/_AXLX_ITANDI_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (rules.match(/AUTO_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]
  && man.version === (itRules.match(/ITANDI_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]);

const g = {};
vm.runInNewContext(tiers, { self: g, module: { exports: {} }, console });
const CT = g.AxlxConditionTiers;
const base = { rank: 1, hasRetry: true, minResults: 5, countUnknown: false, alreadyTier2: false };
ok("送れた2 → 第2希望", CT.decideRetry(Object.assign({}, base, { sentCount: 2, searchCount: 19 })).needTier2);
ok("線は5のまま", !CT.decideRetry(Object.assign({}, base, { sentCount: 5 })).needTier2);
ok("件数不明は第2希望へ進まない", !CT.decideRetry(Object.assign({}, base, { sentCount: null, countUnknown: true })).needTier2);

const Grasp = require(path.join(root, "chrome-extension/bulk-panel-grasp.js"));
const shown = Grasp.formatBulkPanelGrasp({
  total: 4, index: 1, currentName: "たなか", nextName: "すずき",
  currentAction: "リセットを押す最中", resetPos: "post_send", nextIsTier2: true,
});
ok("枠のつぎは第2希望、その次が次のお客さん",
  !!shown && /^次は 第2希望／第2希望の次は すずきさん/.test(shown.next) && !/^次は すずきさん/.test(shown.next));
ok("TS と JS が同じ印を見る", /nextIsTier2/.test(graspTs) && /nextIsTier2/.test(graspJs) && /次は 第2希望/.test(graspJs));

ok("客完了のページは次のお客さんと先に書かない",
  /リセットで空にして次へ/.test(bulkDl)
  && /空を確かめてから次へ/.test(bulkDl)
  && /axlx-handoff-next-grasp/.test(bulkDl)
  && /nextIsTier2: !!bg\.nextIsTier2/.test(bulkDl));
ok("裏がつぎを第2希望か次のお客さんか決めて枠へ出す",
  /async function _publishHandoffNextGrasp/.test(bg)
  && /つぎ=第2希望/.test(bg)
  && /axlx-handoff-next-grasp/.test(bg)
  && /nextIsTier2:/.test(bg));
ok("送付後に次のお客さんをいまへ進めない（第2希望が次の時）",
  /_manualBulkAlive && _needT2Handoff && _psOk/.test(bg)
  && /客完了→第2希望/.test(bg));
ok("第2希望の入れを始めたらつぎは第2希望ではない",
  /nextIsTier2: false/.test(bg) && /publish_tier2/.test(bg));
ok("ページの客完了も第2希望なら次のお客さんと書かない",
  /客完了→第2希望/.test(page) && /つぎ=第2希望/.test(page));
ok("同じ客の印をページの書き戻しで消さない", /function _sessionSetGrasp/.test(bulkDl));
ok("点検の段を残す", /handoff_next_grasp/.test(audit));
ok("手順書と地図",
  /枠のつぎは、第2希望へ進む時は第2希望、第2希望の次が次のお客さん/.test(rules)
  && /第1希望が完了したと分かってから第2希望へ/.test(map));
ok("bn と層", /bulk_handoff_tier2_next/.test(bn) && /bulk_handoff_tier2_next:\s*"handoff_next"/.test(layer));
ok("最新ゲート", /bulk-handoff-tier2-next-v28386\.test\.js/.test(verify));
ok("取りこぼし型", /第2希望がつぎに入らなかった（2\.8\.386）/.test(deep));

if (fail) {
  console.log("NG " + fail);
  process.exit(1);
}
console.log("OK");
