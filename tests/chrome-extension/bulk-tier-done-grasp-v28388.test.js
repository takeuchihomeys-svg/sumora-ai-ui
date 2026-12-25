/**
 * 2.8.388: 第1希望が完了したと分かってから第2希望へ。第2希望が完了したと分かってから次のお客さんへ。
 *   完了とつぎの行動を同じ把握で結ぶ。同じ希望を繰り返さない。
 *   線の5と段の作り方は変えない。件数が分からない時は第2希望へ進まない。
 *   node tests/chrome-extension/bulk-tier-done-grasp-v28388.test.js
 */
"use strict";
var assert = require("assert");
var fs = require("fs");
var path = require("path");
var vm = require("vm");
var sim = require("./lib/bulk-sim.js");

var root = path.join(__dirname, "../..");
var read = function (p) { return fs.readFileSync(path.join(root, p), "utf8"); };
var man = JSON.parse(read("chrome-extension/manifest.json"));
var bg = read("chrome-extension/background.js");
var page = read("chrome-extension/page-script.js");
var itandi = read("chrome-extension/itandi-page-script.js");
var rules = read("app/lib/auto-procedure-rules.ts");
var itRules = read("app/lib/auto-itandi-rules.ts");
var graspJs = read("chrome-extension/bulk-panel-grasp.js");
var graspTs = read("app/lib/bulk-panel-grasp.ts");
var bulkDl = read("chrome-extension/bulk-dl.js");
var map = read("app/lib/loop-flow-map.ts");
var audit = read("chrome-extension/search-audit.js");
var bn = read("app/lib/ext-reflect-bottlenecks.ts");
var layer = read("app/lib/layer-upstream-sweep.ts");
var verify = read("app/lib/ext-latest-improve-verify.ts");
var deep = read("app/lib/deep-cause-checklist.ts");

var results = [];
async function scenario(name, fn) {
  try { await fn(); results.push({ name: name, ok: true }); }
  catch (e) { results.push({ name: name, ok: false, err: e }); }
}

function tiersPack() {
  return {
    retry: { minResults: 5 },
    tiers: [
      { rank: 1, floor_plans: ["1LDK"], rent_max: 80000 },
      { rank: 2, floor_plans: ["1LDK", "2K"], rent_max: 90000 },
    ],
  };
}
function cust(id, name, withTiers) {
  var c = { id: id, name: name, customer_name: name };
  if (withTiers) c.condition_tiers = tiersPack();
  return c;
}
function fills(world) {
  return world.autofills.map(function (a) { return a.cid + ":r" + (a.tierRank || 1); });
}
async function startBulk(world, ids) {
  var sw = world.startSw();
  await world.run(10);
  sw.call("_manualBulkRun", { site: "realnetpro", ids: ids, isWide: false, startIndex: 0, resume: false, why: "popup" });
  return sw;
}

(async function main() {
  assert.ok(man.version >= "2.8.388", "manifest " + man.version);
  assert.strictEqual((page.match(/_AXLX_PAGE_VER = "([^"]+)"/) || [])[1], man.version);
  assert.strictEqual((itandi.match(/_AXLX_ITANDI_PAGE_VER = "([^"]+)"/) || [])[1], man.version);
  assert.strictEqual((rules.match(/AUTO_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1], man.version);
  assert.strictEqual((itRules.match(/ITANDI_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1], man.version);

  var Grasp = require(path.join(root, "chrome-extension/bulk-panel-grasp.js"));
  var afterT1 = Grasp.formatBulkPanelGrasp({
    total: 2, index: 1, currentName: "たなか", nextName: "すずき",
    currentAction: "リセットを押す最中", resetPos: "post_send",
    nextIsTier2: true, doneTier: "第1希望", doneCount: 2,
  });
  assert.ok(afterT1 && /第1希望が完了・2件/.test(afterT1.next), "第1希望の完了がつぎの前に出る: " + (afterT1 && afterT1.next));
  assert.ok(/次は 第2希望/.test(afterT1.next) && /第2希望の次は すずきさん/.test(afterT1.next), "完了のあとつぎは第2希望: " + afterT1.next);
  assert.ok(/完了第1希望/.test(afterT1.grasp), "つかみに完了した希望: " + afterT1.grasp);

  var afterT2 = Grasp.formatBulkPanelGrasp({
    total: 2, index: 1, currentName: "たなか", nextName: "すずき",
    currentAction: "リセットを押す最中", resetPos: "post_send",
    nextIsTier2: false, doneTier: "第2希望", doneCount: 3,
  });
  assert.ok(afterT2 && /第2希望が完了・3件/.test(afterT2.next), "第2希望の完了がつぎの前に出る: " + (afterT2 && afterT2.next));
  assert.ok(/次は すずきさん/.test(afterT2.next) && !/次は 第2希望/.test(afterT2.next), "第2希望の完了のあとつぎは次のお客さん: " + afterT2.next);

  assert.ok(/doneTier \+ "が完了"/.test(graspJs) && /doneTier \+ "が完了"/.test(graspTs), "枠の言葉が TS と JS で同じ");
  assert.ok(/doneTier/.test(bg) && /tier_done_grasp/.test(bg) && /tier_done_grasp/.test(audit), "完了の印を枠と点検に残す");
  assert.ok(/await _rememberLastSearch\(customerId, customerName, conditions/.test(bg)
    && bg.indexOf("await _rememberLastSearch(customerId, customerName, conditions") < bg.indexOf("var _planEarly = await _publishHandoffNextGrasp"),
    "直前の検索を、つぎを出す前に残す");
  assert.ok(/doneTier: g\.doneTier/.test(bg), "同じ客の完了を配信で落とさない");
  assert.ok(/prev\.doneTier/.test(bulkDl), "ページの書き戻しで完了を消さない");
  assert.ok(/第1希望が完了したと分かってから第2希望へ/.test(map) && /第2希望が完了したと分かってから/.test(map), "地図が完了のあとにつぎを言う");
  assert.ok(/第1希望が完了したと分かってから第2希望へ/.test(rules), "手順書が完了のあとにつぎを言う");
  assert.ok(/bulk_tier_done_grasp/.test(bn) && /bulk_tier_done_grasp:\s*"handoff_next"/.test(layer), "bn と層");
  assert.ok(/bulk-tier-done-grasp-v28388\.test\.js/.test(verify), "最新ゲート");
  assert.ok(/同じ希望やリセットを繰り返した（2\.8\.388）/.test(deep), "取りこぼし型");

  var g = {};
  vm.runInNewContext(read("chrome-extension/condition-tiers-ext.js"), { self: g, module: { exports: {} }, console: console });
  var CT = g.AxlxConditionTiers;
  var base = { rank: 1, hasRetry: true, minResults: 5, countUnknown: false, alreadyTier2: false };
  assert.ok(CT.decideRetry(Object.assign({}, base, { sentCount: 2, searchCount: 19 })).needTier2, "送れた2 → 第2希望");
  assert.ok(!CT.decideRetry(Object.assign({}, base, { sentCount: 5 })).needTier2, "線は5のまま");
  assert.ok(!CT.decideRetry(Object.assign({}, base, { sentCount: null, countUnknown: true })).needTier2, "件数不明は第2希望へ進まない");

  await scenario("第1希望の完了を把握してから第2希望、第2希望の完了を把握してから次の客", async function () {
    var counts = [2, 3, 2, 1];
    var w = sim.createWorld({
      customers: [cust("c1", "客1", true), cust("c2", "客2", true)],
      listOmitTiers: true,
      page: function (_cid, idx) { return { count: counts[idx] }; },
    });
    await startBulk(w, ["c1", "c2"]);
    await w.run(25 * 60000);
    assert.deepStrictEqual(fills(w), ["c1:r1", "c1:r2", "c2:r1", "c2:r2"], fills(w).join(","));
    var t1done = w.publishes.filter(function (g) { return g && g.doneTier === "第1希望" && g.nextIsTier2 === true; });
    assert.ok(t1done.length >= 1, "第1希望が完了した把握と、つぎ＝第2希望が同時に出る");
    var t2done = w.publishes.filter(function (g) { return g && g.doneTier === "第2希望" && g.nextIsTier2 !== true; });
    assert.ok(t2done.length >= 1, "第2希望が完了した把握のあと、つぎは第2希望ではない");
    var t2again = w.publishes.filter(function (g, i) {
      return i > 0 && g && g.doneTier === "第2希望" && g.nextIsTier2 === true;
    });
    assert.strictEqual(t2again.length, 0, "第2希望が完了したあとに、つぎをまた第2希望にしない");
    var last = w.publishes[w.publishes.length - 1];
    assert.ok(!last || last.nextIsTier2 !== true, "終わったあとに、つぎが第2希望のまま残らない");
  });

  await scenario("第1希望で足りたら、完了のあと次のお客さんへ。第2希望は繰り返さない", async function () {
    var w = sim.createWorld({
      customers: [cust("c1", "客1", true), cust("c2", "客2", true)],
      listOmitTiers: true,
      page: function () { return { count: 5 }; },
    });
    await startBulk(w, ["c1", "c2"]);
    await w.run(20 * 60000);
    assert.deepStrictEqual(fills(w), ["c1:r1", "c2:r1"], fills(w).join(","));
    var t1done = w.publishes.filter(function (g) { return g && g.doneTier === "第1希望" && g.nextIsTier2 !== true; });
    assert.ok(t1done.length >= 1, "足りた第1希望の完了のあと、つぎは次のお客さん");
  });

  var fail = 0;
  results.forEach(function (r) {
    if (r.ok) console.log("  OK " + r.name);
    else {
      fail++;
      console.log("  NG " + r.name);
      console.log("      " + (r.err && r.err.stack ? r.err.stack.split("\n").slice(0, 6).join("\n      ") : r.err));
    }
  });
  if (fail) {
    console.log("NG " + fail);
    process.exit(1);
  }
  console.log("OK");
})();
