/**
 * 2.8.387: 一括は第1希望→（足りなければ）第2希望→次のお客さん→その客の第2希望。
 *   第2希望のあと、送れた件数が線未満でも、つぎをまた第2希望にしない。
 *   線の5と段の作り方は変えない。件数が分からない時は第2希望へ進まない。
 *   node tests/chrome-extension/bulk-tier2-chain-v28387.test.js
 */
"use strict";
var assert = require("assert");
var fs = require("fs");
var path = require("path");
var sim = require("./lib/bulk-sim.js");

var root = path.join(__dirname, "../..");
var man = JSON.parse(fs.readFileSync(path.join(root, "chrome-extension/manifest.json"), "utf8"));
var bg = fs.readFileSync(path.join(root, "chrome-extension/background.js"), "utf8");
var page = fs.readFileSync(path.join(root, "chrome-extension/page-script.js"), "utf8");
var itandi = fs.readFileSync(path.join(root, "chrome-extension/itandi-page-script.js"), "utf8");
var rules = fs.readFileSync(path.join(root, "app/lib/auto-procedure-rules.ts"), "utf8");
var itRules = fs.readFileSync(path.join(root, "app/lib/auto-itandi-rules.ts"), "utf8");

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
  assert.ok(man.version >= "2.8.387", "manifest " + man.version);
  assert.strictEqual((page.match(/_AXLX_PAGE_VER = "([^"]+)"/) || [])[1], man.version);
  assert.strictEqual((itandi.match(/_AXLX_ITANDI_PAGE_VER = "([^"]+)"/) || [])[1], man.version);
  assert.strictEqual((rules.match(/AUTO_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1], man.version);
  assert.strictEqual((itRules.match(/ITANDI_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1], man.version);
  assert.ok(/_alreadyT2/.test(bg) && /plan\.tierRank = 2/.test(bg), "第2希望のあとは件数だけで第2希望に戻さない");
  assert.ok(/nextIsTier2: false,[\s\S]{0,500}nextMove: _bulkNextNm \? "リセットで空にして次のお客さんへ"/.test(bg), "客が終わったらつぎの第2希望を外す");

  await scenario("一覧に段が無くても、第1希望2件→第2希望→次客→その客の第2希望", async function () {
    var customers = [cust("c1", "客1", true), cust("c2", "客2", true)];
    var counts = [2, 3, 2, 1];
    var w = sim.createWorld({
      customers: customers,
      listOmitTiers: true,
      page: function (_cid, idx) { return { count: counts[idx] }; },
    });
    await startBulk(w, ["c1", "c2"]);
    await w.run(25 * 60000);
    assert.deepStrictEqual(fills(w), ["c1:r1", "c1:r2", "c2:r1", "c2:r2"], fills(w).join(","));
    assert.strictEqual(w.sw.get("_manualBulkAlive"), false, "ループは終わっている");
    assert.deepStrictEqual(w.clock.errors, [], "時計の例外: " + w.clock.errors.map(String).join(" / "));
    var t2pubs = w.publishes.filter(function (g) { return g && g.nextIsTier2 === true; });
    assert.ok(t2pubs.length >= 1, "第1希望のあと、つぎが第2希望と出る");
    var afterT2 = w.publishes.filter(function (g) { return g && g.tierLabel === "第2希望"; });
    assert.ok(afterT2.length >= 1, "第2希望の入れで希望段が出る");
    var last = w.publishes[w.publishes.length - 1];
    assert.ok(!last || last.nextIsTier2 !== true, "終わったあとに、つぎが第2希望のまま残らない: " + JSON.stringify(last && { nextIsTier2: last.nextIsTier2, nextMove: last.nextMove }));
  });

  await scenario("第1希望で5件送れたら、段があっても次のお客さんへ", async function () {
    var w = sim.createWorld({
      customers: [cust("c1", "客1", true), cust("c2", "客2", true)],
      listOmitTiers: true,
      page: function () { return { count: 5 }; },
    });
    await startBulk(w, ["c1", "c2"]);
    await w.run(20 * 60000);
    assert.deepStrictEqual(fills(w), ["c1:r1", "c2:r1"], fills(w).join(","));
  });

  await scenario("第2希望の段が無ければ、2件でも次のお客さんへ", async function () {
    var w = sim.createWorld({
      customers: [cust("c1", "客1", false), cust("c2", "客2", false)],
      listOmitTiers: true,
      page: function () { return { count: 2 }; },
    });
    await startBulk(w, ["c1", "c2"]);
    await w.run(20 * 60000);
    assert.deepStrictEqual(fills(w), ["c1:r1", "c2:r1"], fills(w).join(","));
  });

  await scenario("次の客だけ第2希望なら、1人目のあと2人目が第2希望へ", async function () {
    var w = sim.createWorld({
      customers: [cust("c1", "客1", false), cust("c2", "客2", true)],
      listOmitTiers: true,
      page: function (_cid, idx) { return { count: idx === 0 ? 2 : 3 }; },
    });
    await startBulk(w, ["c1", "c2"]);
    await w.run(20 * 60000);
    assert.deepStrictEqual(fills(w), ["c1:r1", "c2:r1", "c2:r2"], fills(w).join(","));
  });

  var fail = 0;
  results.forEach(function (r) {
    if (r.ok) console.log("  OK " + r.name);
    else {
      fail++;
      console.log("  NG " + r.name);
      console.log("      " + (r.err && r.err.stack ? r.err.stack.split("\n").slice(0, 4).join("\n      ") : r.err));
    }
  });
  console.log((results.length - fail) + " / " + results.length);
  process.exit(fail ? 1 : 0);
})();
