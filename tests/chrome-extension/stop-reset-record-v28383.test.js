/**
 * 2.8.383 止めてリセット: 押した記録を毎回残し、開いている回は trigger に関わらず閉じる。
 *   旧: 閉じるのは trigger=bulk_manual の回だけ。結果は chrome.storage.local だけ。
 *   回が開いていない時・個別検索の最中に押した分は、押したのか止まらなかったのかが記録から分からなかった。
 *   node tests/chrome-extension/stop-reset-record-v28383.test.js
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
async function drive(w, p, ms) {
  var done = false; var val;
  Promise.resolve(p).then(function (v) { done = true; val = v; });
  await w.run(ms || 8000);
  assert.ok(done, "時計を進めても戻らない");
  return val;
}

(async function () {
  await scenario("閉じる回は止めてリセットの時だけ trigger を問わない", function () {
    var bg = read("chrome-extension/background.js");
    var wipe = bg.slice(bg.indexOf("async function _bulkWipeLeftovers("), bg.indexOf("async function _bulkEndNow("));
    assert.ok(/var _closeAll = !!\(opt && opt\.closeAll\)/.test(wipe), "閉じる範囲の切り替えがある");
    assert.ok(/if \(!_closeAll && _or\.trigger !== "bulk_manual"\) continue;/.test(wipe), "止めてリセット以外は一括の回だけ閉じる");
    assert.ok(/await _bulkWipeLeftovers\(w, \{ closeAll: true \}\)/.test(bg), "止めてリセットは開いている回を全部閉じる");
    assert.ok(/error_kind: "stopped"/.test(wipe), "閉じた回は stopped");
  });

  await scenario("押した記録は回が無くても search_audits へ送る", function () {
    var bg = read("chrome-extension/background.js");
    var fn = bg.slice(bg.indexOf("async function _recordStopResetPress("), bg.indexOf("function _bulkPhaseSet("));
    assert.ok(/await _recordStopResetPress\(w, _rep\)/.test(bg), "止めてリセットの最後に記録する");
    assert.ok(/trigger: "reset"/.test(fn), "送り先の trigger は reset");
    assert.ok(/error: "stop_reset"/.test(fn) && /error_kind: "stopped"/.test(fn), "trigger が列に残らない間も error で見分ける");
    assert.ok(/stop_reset_press/.test(fn), "段に押した記録");
    assert.ok(/screen=/.test(fn) && /closed=/.test(fn) && /clean=/.test(fn) && /left=/.test(fn) && /cleared=/.test(fn), "時刻以外の中身（画面・閉じた数・空か・残り・消した物）");
    assert.ok(/current_customer_conditions/.test(fn), "消した物に条件の控え");
    assert.ok(!/customer_name|current_customer_name/.test(fn), "名前は入れない");
    var au = read("chrome-extension/search-audit.js");
    assert.ok(/\|stop_reset_press\|/.test(au), "点検の段に stop_reset_press");
  });

  await scenario("受け口と表は、OK 前に reset を列へ書かない", function () {
    var server = read("app/lib/search-audit-server.ts");
    var schema = read("app/api/migrate-schema/route.ts");
    assert.ok(/const TRIGGERS = new Set\(\[[^\]]*\]\)/.test(server), "受け口の名簿がある");
    assert.ok(!/TRIGGERS = new Set\(\[[^\]]*"reset"/.test(server), "名簿に reset を足すのは CHECK を直したあと");
    assert.ok(/trigger IN \('bulk_queue', 'bulk_manual', 'single', 'scrape_compare', 'web_brain'\)/.test(schema), "表の CHECK は今の名簿のまま");
  });

  await scenario("模擬: 回が無くても押すと記録が送られ、リアプロのリセットは押さない", async function () {
    var w = sim.createWorld({ customers: customers(1) });
    var sw = w.startSw();
    await w.run(10);
    var before = (w.fetches || []).length;
    var rep = await drive(w, sw.call("_bulkResetAll", "button"), 60000);
    assert.ok(rep && typeof rep.closed === "number", JSON.stringify(rep));
    assert.strictEqual(w.resetPressCalls, 0, "リアプロのリセットは押さない");
    var sent = (w.fetches || []).slice(before).map(function (f) { return f.body || ""; }).join("\n");
    assert.ok(/"trigger":"reset"/.test(sent), "押した記録が送られる: " + sent.slice(0, 240));
    assert.ok(/"error":"stop_reset"/.test(sent) && /stop_reset_press/.test(sent), "error と段が付く");
    assert.ok(/"screen":"realpro"/.test(sent), "どの画面で押したか");
    assert.ok(!/客1/.test(sent), "名前を送らない");
  });

  await scenario("登録: bn・層・最新ゲート", function () {
    assert.ok(/id: "stop_reset_press_record"/.test(read("app/lib/ext-reflect-bottlenecks.ts")), "bn");
    assert.ok(/stop_reset_press_record:\s*"before_press"/.test(read("app/lib/layer-upstream-sweep.ts")), "層");
    assert.ok(/stop-reset-record-v28383\.test\.js/.test(read("app/lib/ext-latest-improve-verify.ts")), "最新ゲート");
  });

  var fail = 0;
  results.forEach(function (r) {
    if (r.ok) console.log("  ✓ " + r.name);
    else { fail++; console.log("  ✗ " + r.name + "\n      " + (r.err && r.err.stack ? r.err.stack.split("\n").slice(0, 4).join("\n      ") : r.err)); }
  });
  console.log("\n" + (results.length - fail) + " 通り / " + fail + " 落ち");
  process.exit(fail ? 1 : 0);
})();
