/**
 * 2.8.376 止めてリセット: 止めて、今の物・溜まっている物を消し、空になったかを確かめる。消した物を書き戻させない。
 *   竹内さん 2026-12-20「止めてリセット押した際ちゃんとリセットできずに続くバグも起きる／ゴミデータがのこらないように」
 *   本番 2026-12-20: 一括の回 #1773・#1774・#1775（同じ客）が started のまま閉じずに残った。
 *   node tests/chrome-extension/stop-reset-verify-empty-v28376.test.js
 */
"use strict";
var assert = require("assert");
var fs = require("fs");
var path = require("path");
var sim = require("./lib/bulk-sim.js");

var ROOT = path.join(__dirname, "..", "..");
function read(p) { return fs.readFileSync(path.join(ROOT, p), "utf8").replace(/\r\n/g, "\n"); }

var results = [];
async function scenario(name, fn) {
  try { await fn(); results.push({ name: name, ok: true }); }
  catch (e) { results.push({ name: name, ok: false, err: e }); }
}
function customers(n) { var a = []; for (var i = 1; i <= n; i++) a.push({ id: "c" + i, name: "客" + i }); return a; }
function ids(n) { return customers(n).map(function (c) { return c.id; }); }
function cidsFilled(w) { return w.autofills.map(function (a) { return a.cid; }); }
async function drive(w, p, ms) {
  var done = false; var val;
  Promise.resolve(p).then(function (v) { done = true; val = v; });
  await w.run(ms || 5000);
  assert.ok(done, "時計を進めても戻らない");
  return val;
}
function runFresh(sw, n) { return sw.call("_manualBulkRun", { site: "realnetpro", ids: ids(n), isWide: false, startIndex: 0, resume: false, why: "popup" }); }
function hangOnce(cid) {
  var hung = false;
  return function (c) {
    if (c === cid && !hung) { hung = true; return { noFillDone: true, dropBatchDone: true, noPageWatch: true, fillMs: 99 * 3600000 }; }
    return {};
  };
}
var WIPE_KEYS = [
  "axlx_bulk_queue", "axlx_bulk_phase", "axlx_bulk_grasp", "axlx_box_live", "axlx_quiet", "axlx_search_grasped",
  "axlx_auto_next_page", "axlx_pending_auto_send", "axlx_last_ps_reset", "axlx_customer_done", "axlx_last_search_done", "axlx_tier_progress",
];
function sessionLeft(w) { return WIPE_KEYS.filter(function (k) { return w.session.data[k] != null; }); }

(async function main() {
  await scenario("S1 固まった一括で止めてリセット → 空を確かめ・古い書き戻しは捨て・次へ進まず・立ち上げ直しでも再開しない", async function () {
    var w = sim.createWorld({ customers: customers(3), page: hangOnce("c1") });
    var sw = w.startSw();
    await w.run(10);
    runFresh(sw, 3);
    await w.run(3 * 60000);
    assert.strictEqual(sw.get("_manualBulkAlive"), true, "固まって動いている印が残っている");
    var rep = await drive(w, sw.call("_bulkResetAll", "button"), 60000);
    assert.ok(rep && rep.clean === true, "空を確かめた: " + JSON.stringify(rep));
    assert.strictEqual(w.resetPressCalls, 0, "止めてリセットでリアプロのリセットは押さない");
    assert.strictEqual(rep.left.length, 0, "残り 0");
    assert.deepStrictEqual(sessionLeft(w), [], "session の印が残らない: " + sessionLeft(w).join(","));
    var left = await drive(w, sw.call("_bulkLeftoversNow"), 2000);
    assert.strictEqual(left.length, 0, "裏の確かめも 0: " + left.join(","));
    var st = await w.local.get(["axlx_bulk_stop_epoch", "axlx_reset_report", "batchStopRequested"]);
    assert.ok(st.axlx_bulk_stop_epoch && st.axlx_bulk_stop_epoch.at > 0, "止めた時刻を残す");
    assert.ok(st.axlx_reset_report && st.axlx_reset_report.clean === true, "結果を残す");
    assert.ok(!st.batchStopRequested, "停止の合図は下りている（次の開始を邪魔しない）");

    // 待ちの途中にいた古いループの書き込み（記録・段）は通らない
    sw.call("_bulkQueueSave", { ids: ids(3), index: 1, cid: "c2", stage: "pre" });
    sw.call("_bulkPhaseSet", "autofill", 300000, {});
    assert.strictEqual(w.session.data.axlx_bulk_queue == null, true, "記録を書き戻さない");
    assert.strictEqual(w.session.data.axlx_bulk_phase == null, true, "段を書き戻さない");

    await w.run(20 * 60000);
    assert.deepStrictEqual(cidsFilled(w), ["c1"], "止めたあと次の人へ進まない: " + cidsFilled(w).join(","));
    w.killSw("idle");
    var sw2 = w.startSw();
    await w.run(60000);
    assert.deepStrictEqual(cidsFilled(w), ["c1"], "立ち上げ直しでも再開しない: " + cidsFilled(w).join(","));
    // 起き直したあとも止めた時刻は効く
    sw2.call("_bulkQueueSave", { ids: ids(3), index: 2, cid: "c3", stage: "pre" });
    await w.run(10);
    assert.strictEqual(w.session.data.axlx_bulk_queue == null, true, "起き直したあとも古い記録を書き戻さない");

    // 止めたあとに新しく始めた一括はそのまま動く
    runFresh(sw2, 3);
    await w.run(20 * 60000);
    assert.deepStrictEqual(cidsFilled(w), ["c1", "c1", "c2", "c3"], "新しい一括は最初から3人とも: " + cidsFilled(w).join(","));
    assert.deepStrictEqual(w.clock.errors, [], "時計の中で例外: " + w.clock.errors.map(String).join(" / "));
  });

  await scenario("S2 何も動いていない時の止めてリセットも空と返す", async function () {
    var w = sim.createWorld({ customers: customers(1) });
    var sw = w.startSw();
    await w.run(10);
    var rep = await drive(w, sw.call("_bulkResetAll", "button"), 60000);
    assert.ok(rep && rep.clean === true, JSON.stringify(rep));
    assert.ok(rep && rep.formEmpty === true, "入れていた条件も空: " + JSON.stringify(rep));
    assert.strictEqual(w.resetPressCalls, 0, "止めてリセットでリアプロのリセットは押さない");
    assert.deepStrictEqual(w.clock.errors, []);
  });

  await scenario("配線: 古いループの抜け道・監査の閉じ・枠の表示", function () {
    var bg = read("chrome-extension/background.js");
    assert.ok(/止めてリセットで待ちが解かれた古いループは、ここで抜ける/.test(bg), "第1希望の送付待ちのあと第2希望へ進まない");
    assert.ok(/第2希望の入れ前に止めた／引き継いだ → 古いループは抜ける/.test(bg), "第2希望の入れ前で抜ける");
    assert.ok(/第2希望の送付待ちの間に止めた／引き継いだ → 印を書かずに抜ける/.test(bg), "消した印を書き戻さない");
    assert.ok(/await _withTimeout\(_auditRestoreP, 3000, "audit_restore_wait"\)/.test(bg), "起き直した直後は開いていた回を戻してから閉じる");
    assert.ok(/"bulk_wipe_verified"/.test(bg) && /消したあと空を確かめた/.test(bg), "空の確かめを監査に残す");
    assert.ok(/function _auditCloseSameCustomerBulkRuns/.test(bg) && /_auditCloseSameCustomerBulkRuns\(run\)/.test(bg), "同じ客の一括の回を始め直したら前の回を閉じる");
    assert.ok(/再開しない（一括の記録が無い＝止めてリセット済み）/.test(bg), "記録が無い再開は始めない");
    var bd = read("chrome-extension/bulk-dl.js");
    var fn = bd.slice(bd.indexOf("function _stopAndReset("), bd.indexOf("function stopAutoPdfs("));
    assert.ok(/止めてリセット: 空を確かめました/.test(fn) && /消しきれない残り/.test(fn), "枠に空の確かめの結果を出す");
    var wipeFn = bd.slice(bd.indexOf("function _wipeLocalBulkLeftovers("), bd.indexOf("function _stopAndReset("));
    ["axlx_last_ps_reset", "axlx_customer_done", "axlx_last_search_done", "axlx_tier_progress"].forEach(function (k) {
      assert.ok(wipeFn.indexOf('"' + k + '"') >= 0, "枠側でも消す: " + k);
    });
    var au = read("chrome-extension/search-audit.js");
    assert.ok(/\|bulk_wipe_verified\|/.test(au), "点検の段に bulk_wipe_verified");
  });

  await scenario("登録: bn・層・最新ゲート・取りこぼし型", function () {
    assert.ok(/id: "stop_reset_verify_empty"/.test(read("app/lib/ext-reflect-bottlenecks.ts")), "bn");
    assert.ok(/stop_reset_verify_empty:\s*"before_press"/.test(read("app/lib/layer-upstream-sweep.ts")), "層");
    assert.ok(/stop-reset-verify-empty-v28376\.test\.js/.test(read("app/lib/ext-latest-improve-verify.ts")), "最新ゲート");
    assert.ok(/止めてリセットのあと古いループが続き、消した記録を書き戻していた（2\.8\.376）/.test(read("app/lib/deep-cause-checklist.ts")), "取りこぼし型");
  });

  var fail = 0;
  results.forEach(function (r) {
    if (r.ok) console.log("  ✓ " + r.name);
    else { fail++; console.log("  ✗ " + r.name + "\n      " + (r.err && r.err.stack ? r.err.stack.split("\n").slice(0, 4).join("\n      ") : r.err)); }
  });
  console.log("\n" + (results.length - fail) + " 通り / " + fail + " 落ち");
  process.exit(fail ? 1 : 0);
})();
