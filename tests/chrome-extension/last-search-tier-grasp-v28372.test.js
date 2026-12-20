/**
 * 2.8.372: 検索のあと「つぎ」が同じ客でも、直前の検索と第1／第2希望が枠で分かる。
 *   node tests/chrome-extension/last-search-tier-grasp-v28372.test.js
 */
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "../..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const man = JSON.parse(read("chrome-extension/manifest.json"));
const bg = read("chrome-extension/background.js");
const graspJs = read("chrome-extension/bulk-panel-grasp.js");
const graspTs = read("app/lib/bulk-panel-grasp.ts");
const page = read("chrome-extension/page-script.js");
const itandi = read("chrome-extension/itandi-page-script.js");
const rules = read("app/lib/auto-procedure-rules.ts");
const itRules = read("app/lib/auto-itandi-rules.ts");
const bn = read("app/lib/ext-reflect-bottlenecks.ts");
const layer = read("app/lib/layer-upstream-sweep.ts");
const sa = read("chrome-extension/search-audit.js");

let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  OK " + name);
  else {
    fail++;
    console.log("  NG " + name);
  }
}

console.log("■ last-search-tier-grasp-v28372");
ok("版 ≥2.8.372", /^2\.8\.(37[2-9]|3[8-9]\d|[4-9]\d{2})$/.test(man.version));
ok("5か所同じ版", man.version === (page.match(/_AXLX_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (itandi.match(/_AXLX_ITANDI_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (rules.match(/AUTO_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]
  && man.version === (itRules.match(/ITANDI_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]);

ok("枠が直前の検索を出す", /直前の検索:/.test(graspJs) && /直前の検索:/.test(graspTs));
ok("同じ客の第2希望を言う", /同じお客さんの第2希望/.test(graspJs) && /同じお客さんの第2希望/.test(graspTs));
ok("入れ直しは第2希望の切り替えではないと言う", /第2希望の切り替えではない/.test(graspJs) && /第2希望の切り替えではない/.test(graspTs));
ok("検索後に直前の検索を残す", /_rememberLastSearch/.test(bg) && /last_search_grasp/.test(bg));
ok("同じ客のあいだ希望段を落とさない", /同じ客のあいだは第1／第2希望を落とさない/.test(bg));
ok("点検に last_search_grasp を残す", /last_search_grasp/.test(sa));
ok("bn last_search_tier_grasp", /last_search_tier_grasp/.test(bn) && /last_search_tier_grasp/.test(layer));
ok("条件に入れた希望段を残す", /tierRank: opts && Number\(opts\.tierRank\)/.test(bg));

const graspApi = require(path.join(root, "chrome-extension/bulk-panel-grasp.js"));
const retry = graspApi.formatBulkPanelGrasp({
  total: 5, index: 1, currentName: "はるか", nextName: "いんにー",
  currentAction: "リセット後に空を確かめている最中", resetPos: "pre_fill",
  tierLabel: "第2希望",
  lastSearch: { name: "はるか", tier: "第1希望", summary: "広げて・1K・家賃4〜8.5万", count: 24 },
});
ok("第2希望のとき直前は第1希望", !!(retry && /同じお客さんの第2希望/.test(retry.next) && /直前の検索:はるかさん／第1希望/.test(retry.next) && /24件/.test(retry.next)));
const redo = graspApi.formatBulkPanelGrasp({
  total: 5, index: 1, currentName: "はるか", nextName: "いんにー",
  currentAction: "リセット後に空を確かめている最中", resetPos: "pre_fill",
  lastSearch: { name: "はるか", tier: "第1希望", summary: "広げて・1K", count: 24 },
});
ok("第1希望の入れ直しは第2希望の切り替えではない", !!(redo && /第1希望の入れ直し/.test(redo.next) && /第2希望の切り替えではない/.test(redo.next)));
ok("把握行に直前", !!(redo && /直前はるか第1希望/.test(redo.grasp)));

if (fail) {
  console.log("FAIL " + fail);
  process.exit(1);
}
console.log("PASS");
