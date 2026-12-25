/**
 * 2.8.389: 個別の完了でも、一括を個別と誤認した時でも、第1希望の完了を枠へ渡し、つぎを第2希望にする。
 *   第2希望の入れを始めたら、いまは第2希望。第2希望が終わったら、つぎは次のお客さん。
 *   個別の完了では、止まっている古い一括は再開しない。線の5と段の作り方は変えない。
 *   node tests/chrome-extension/bulk-tier-link-v28389.test.js
 */
"use strict";
var assert = require("assert");
var fs = require("fs");
var path = require("path");
var sim = require("./lib/bulk-sim.js");

var root = path.join(__dirname, "../..");
var read = function (p) { return fs.readFileSync(path.join(root, p), "utf8"); };
var man = JSON.parse(read("chrome-extension/manifest.json"));
var bg = read("chrome-extension/background.js");
var page = read("chrome-extension/page-script.js");
var itandi = read("chrome-extension/itandi-page-script.js");
var rules = read("app/lib/auto-procedure-rules.ts");
var itRules = read("app/lib/auto-itandi-rules.ts");
var map = read("app/lib/loop-flow-map.ts");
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
async function startIndividual(world, customer) {
  var sw = world.startSw();
  await world.run(10);
  var audit = await sw.call("_auditBegin", {
    site: "realnetpro", customer_id: customer.id, customer: customer, trigger: "single", is_wide: false,
  });
  await sw.call("_batchAutofill", customer, "realnetpro", false, { tierRank: 1 }, audit);
  return sw;
}
function assertHandoffReal(sw) {
  var names = ["_publishHandoffNextGrasp", "_afterIndividualSearchDone", "_continueIndividualTier2", "_publishTier2StartGrasp", "_findOpenDoneRun"];
  names.forEach(function (n) {
    var src = String(sw.sandbox[n] || "");
    assert.ok(src.indexOf(n) >= 0 && !sw.autoStubs.has(n), n + " が偽物になっている");
  });
  assert.ok(/async function _publishHandoffNextGrasp/.test(String(sw.sandbox._publishHandoffNextGrasp)), "把握の受け渡しが本物");
}

(async function main() {
  assert.ok(man.version >= "2.8.389", "manifest " + man.version);
  assert.strictEqual((page.match(/_AXLX_PAGE_VER = "([^"]+)"/) || [])[1], man.version);
  assert.strictEqual((itandi.match(/_AXLX_ITANDI_PAGE_VER = "([^"]+)"/) || [])[1], man.version);
  assert.strictEqual((rules.match(/AUTO_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1], man.version);
  assert.strictEqual((itRules.match(/ITANDI_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1], man.version);

  assert.ok(/function _findOpenDoneRun/.test(bg), "開いている一括の回を先に見る");
  assert.ok(/個別の完了でも同じ判断を枠へ出す/.test(bg), "個別の完了でも枠へ第2希望を渡す");
  assert.ok(!/msg\.customerId != null && !_individualDone/.test(bg), "個別だからといって枠への受け渡しを止めない");
  assert.ok(/async function _publishTier2StartGrasp/.test(bg), "第2希望の入れ始めに枠を書く");
  assert.ok(/await _publishTier2StartGrasp\(cid, applied/.test(bg), "個別の第2希望が枠のいまを第2希望にする");
  assert.ok(/await _publishHandoffNextGrasp\(cid, audit && audit\.runId/.test(bg), "個別の第2希望の終わりも枠へ渡す");
  assert.ok(/_keepFill\.tierLabel = "第2希望"/.test(bg) && /payload\.tierLabel = "第2希望"/.test(bg), "入れる前の把握復旧でも第2希望を落とさない");
  assert.ok(/_individualDone/.test(bg) && /_doneTrig === "bulk_manual"/.test(bg) && /batch_done_no_loop/.test(bg), "個別の完了では古い一括を再開しない印は残す");
  assert.ok(/一括の回が開いている完了は個別にしない/.test(map), "地図が一括の誤認を個別にしないと書く");
  assert.ok(/bulk_tier_link_individual/.test(bn) && /bulk_tier_link_individual:\s*"handoff_next"/.test(layer), "bn と層");
  assert.ok(/bulk-tier-link-v28389\.test\.js/.test(verify), "最新ゲート");
  assert.ok(/行動だけ第2希望に入った（2\.8\.389）/.test(deep), "取りこぼし型");

  var Grasp = require(path.join(root, "chrome-extension/bulk-panel-grasp.js"));
  var duringT2 = Grasp.formatBulkPanelGrasp({
    total: 2, index: 1, currentName: "たなか", nextName: "すずき",
    currentAction: "条件を入れている最中",
    tierLabel: "第2希望", nextIsTier2: false, doneTier: "第1希望", doneCount: 1,
  });
  assert.ok(duringT2 && /第2希望/.test(duringT2.now), "第2希望の入れのあいだ、いまは第2希望: " + (duringT2 && duringT2.now));
  assert.ok(duringT2 && /第1希望が完了/.test(duringT2.next) && !/次は 第2希望/.test(duringT2.next), "第2希望の入れのあいだ、つぎは次のお客さん: " + (duringT2 && duringT2.next));

  var afterT1 = Grasp.formatBulkPanelGrasp({
    total: 2, index: 1, currentName: "たなか", nextName: "すずき",
    currentAction: "リセットを押す最中", resetPos: "post_send",
    nextIsTier2: true, doneTier: "第1希望", doneCount: 1, tierLabel: "第1希望",
  });
  assert.ok(afterT1 && /次は 第2希望/.test(afterT1.next), "第1希望が1件なら、つぎは第2希望: " + (afterT1 && afterT1.next));

  await scenario("一括でも、第1希望の完了のあとつぎは第2希望、第2希望のいまも第2希望", async function () {
    var counts = [1, 2, 5];
    var w = sim.createWorld({
      customers: [cust("c1", "客1", true), cust("c2", "客2", true)],
      listOmitTiers: true,
      page: function (_cid, idx) { return { count: counts[idx] }; },
    });
    var sw = await startBulk(w, ["c1", "c2"]);
    assertHandoffReal(sw);
    await w.run(25 * 60000);
    assert.deepStrictEqual(fills(w), ["c1:r1", "c1:r2", "c2:r1"], fills(w).join(","));
    var t1done = w.publishes.filter(function (g) { return g && g.doneTier === "第1希望" && g.nextIsTier2 === true; });
    assert.ok(t1done.length >= 1, "第1希望が完了した把握と、つぎ＝第2希望が同時に出る");
    var t2now = w.publishes.filter(function (g) { return g && g.tierLabel === "第2希望"; });
    assert.ok(t2now.length >= 1, "第2希望の検索のあいだ、いまは第2希望");
    var t2done = w.publishes.filter(function (g) { return g && g.doneTier === "第2希望" && g.nextIsTier2 !== true; });
    assert.ok(t2done.length >= 1, "第2希望が完了した把握のあと、つぎは第2希望ではない");
  });

  await scenario("一括の鎖は、次の客の第2希望まで。把握・いま・つぎ・行動が同じ判断", async function () {
    var counts = [2, 3, 2, 1];
    var w = sim.createWorld({
      customers: [cust("c1", "客1", true), cust("c2", "客2", true)],
      listOmitTiers: true,
      page: function (_cid, idx) { return { count: counts[idx] }; },
    });
    var sw = await startBulk(w, ["c1", "c2"]);
    assertHandoffReal(sw);
    await w.run(25 * 60000);
    assert.deepStrictEqual(fills(w), ["c1:r1", "c1:r2", "c2:r1", "c2:r2"], fills(w).join(","));
    var t1done = w.publishes.filter(function (g) { return g && g.doneTier === "第1希望" && g.nextIsTier2 === true; });
    assert.ok(t1done.length >= 1, "把握: 第1希望の完了と、つぎ＝第2希望");
    var t2now = w.publishes.filter(function (g) { return g && g.tierLabel === "第2希望"; });
    assert.ok(t2now.length >= 1, "いま: 第2希望の入れ");
    var t2done = w.publishes.filter(function (g) { return g && g.doneTier === "第2希望" && g.nextIsTier2 !== true; });
    assert.ok(t2done.length >= 1, "つぎ: 第2希望の完了のあと、つぎは第2希望ではない");
  });

  await scenario("個別の第1希望のあと、行動も枠も第2希望", async function () {
    var counts = [2, 3];
    var w = sim.createWorld({
      customers: [cust("c1", "客1", true)],
      listOmitTiers: true,
      page: function (_cid, idx) { return { count: counts[idx] }; },
    });
    var sw = await startIndividual(w, cust("c1", "客1", true));
    assertHandoffReal(sw);
    await w.run(12 * 60000);
    assert.deepStrictEqual(fills(w), ["c1:r1", "c1:r2"], fills(w).join(","));
    var t1done = w.publishes.filter(function (g) { return g && g.doneTier === "第1希望" && g.nextIsTier2 === true; });
    assert.ok(t1done.length >= 1, "個別でも、第1希望の完了のあとつぎは第2希望");
    var t2now = w.publishes.filter(function (g) { return g && g.tierLabel === "第2希望" && /条件を入れている/.test(String(g.currentAction || "")); });
    assert.ok(t2now.length >= 1, "個別の第2希望の入れで、いまは第2希望");
    var t2done = w.publishes.filter(function (g) { return g && g.doneTier === "第2希望" && g.nextIsTier2 !== true; });
    assert.ok(t2done.length >= 1, "個別の第2希望が終わったら、つぎは第2希望ではない");
  });

  await scenario("送れた5件なら、個別でも第2希望へ進まない", async function () {
    var w = sim.createWorld({
      customers: [cust("c1", "客1", true)],
      listOmitTiers: true,
      page: function () { return { count: 5 }; },
    });
    await startIndividual(w, cust("c1", "客1", true));
    await w.run(8 * 60000);
    assert.deepStrictEqual(fills(w), ["c1:r1"], fills(w).join(","));
    assert.ok(!w.publishes.some(function (g) { return g && g.nextIsTier2 === true; }), "5件ならつぎを第2希望にしない");
  });

  await scenario("同じ客に新しい個別の回があっても、一括は第2希望と次の客へ", async function () {
    var counts = [2, 3, 2, 1];
    var w = sim.createWorld({
      customers: [cust("c1", "客1", true), cust("c2", "客2", true)],
      listOmitTiers: true,
      page: function (_cid, idx) { return { count: counts[idx] }; },
      onAutofill: function (world, cid) {
        if (cid !== "c1" || world._openedSingle) return;
        world._openedSingle = true;
        world.sw.tracker.begin({ site: "realnetpro", customer_id: "c1", trigger: "single" });
      },
    });
    var sw = await startBulk(w, ["c1", "c2"]);
    assertHandoffReal(sw);
    await w.run(25 * 60000);
    assert.deepStrictEqual(fills(w), ["c1:r1", "c1:r2", "c2:r1", "c2:r2"], fills(w).join(","));
    var t1done = w.publishes.filter(function (g) { return g && g.doneTier === "第1希望" && g.nextIsTier2 === true; });
    assert.ok(t1done.length >= 1, "一括を個別と見ても、つぎは第2希望のまま");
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
