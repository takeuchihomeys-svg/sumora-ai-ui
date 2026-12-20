/**
 * 2.8.370: 件数少ないタイムアウトのあと、リセットを押して押した把握が残るまで次客へ飛ばない。
 *   本番 2026-12-16 #1752 Ryo: acquire_timeout → zero→reset_press のあと
 *   裏ループ無し → handoff_kick startIndex 5。reset_press / reset_settled / reset_empty_check は残っていない。
 *   node tests/chrome-extension/timeout-reset-press-grasp-v28370.test.js
 */
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "../..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const man = JSON.parse(read("chrome-extension/manifest.json"));
const bg = read("chrome-extension/background.js");
const dl = read("chrome-extension/bulk-dl.js");
const sa = require(path.join(root, "chrome-extension/search-audit.js"));
const bn = read("app/lib/ext-reflect-bottlenecks.ts");
const layer = read("app/lib/layer-upstream-sweep.ts");
const verify = read("app/lib/ext-latest-improve-verify.ts");
const deep = read("app/lib/deep-cause-checklist.ts");
const rules = read("app/lib/auto-procedure-rules.ts");
const map = read("app/lib/loop-flow-map.ts");
const page = read("chrome-extension/page-script.js");
const itandi = read("chrome-extension/itandi-page-script.js");
const itRules = read("app/lib/auto-itandi-rules.ts");

let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  OK " + name);
  else {
    fail++;
    console.log("  NG " + name);
  }
}

console.log("■ timeout-reset-press-grasp-v28370");
ok("版 ≥2.8.370", /^2\.8\.(37[0-9]|3[8-9]\d|[4-9]\d{2})$/.test(man.version));
ok("5か所同じ版", man.version === (page.match(/_AXLX_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (itandi.match(/_AXLX_ITANDI_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (rules.match(/AUTO_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]
  && man.version === (itRules.match(/ITANDI_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]);

ok("タイムアウト入口は残る", /ACQUIRE_WAIT_MIN_MS = 60000/.test(dl) && /acquire_timeout_no_rows/.test(dl) && /_finishZeroOrNoAcquire/.test(dl));
ok("0件把握でリセット押す最中", /zero→reset_press/.test(dl) && /リセットを押す最中/.test(dl));

// 旧穴: wait_batch_done を済み扱いで idx+1
ok("wait_batch_done だけでは次客へ進めない", !/wait_batch_done\|post_send_clear\|release_lock\)\.test\(String\(_phDone\)\)/.test(bg));
ok("リセット未確認なら先にリセット", /kick_reset_then_next/.test(bg) && /_needResetThenNext/.test(bg) && /_postSendClearOrReset\(String\(q\.cid\)/.test(bg));
ok("この客のリセットOKを見る", /_thisCidResetOk/.test(bg) && /_stampLastPsReset/.test(bg));
ok("同じ客のまま stage を done にしない", /同じ客を続ける時は stage を done にしない/.test(bg) && /if \(start === idx\) _bulkQueueSave\(\{ stage: "running" \}\)/.test(bg));
ok("リセット失敗なら次へ進まない", /reset_not_done/.test(bg));
ok("最終客もリセット未確認なら先にリセット", /最終客/.test(bg) || /kick_end/.test(bg) && /_rrLast/.test(bg));

ok("鍵中は押した把握の門を開ける", /_resetGraspLock\) return false/.test(dl));
ok("waitingFor＝リセットなら門を開ける（page）", /waitingFor \|\| ""\) === "リセット"/.test(dl));
ok("waitingFor＝リセットなら門を開ける（bg）", /waitingFor \|\| ""\) === "リセット"/.test(bg));
ok("lastDone 物件なしなら門を開ける", /検索結果0件\|物件なし/.test(dl) && /lastDone/.test(dl));

ok("見張りは wait_batch_done でも同じ客", /0件・タイムアウト後も同じ客/.test(dl) && /sameCid && qStage !== "done"/.test(dl));
ok("見張りは wait_batch_done を hold 除外しない", !/midRun = sameCid && qStage === "running" && !\(p && \/wait_batch_done\|post_send_clear\|release_lock\//.test(dl));

{
  const steps = [];
  sa.pushStep(steps, "begin", "bulk", 1);
  sa.pushStep(steps, "dl:acquire_timeout", "ms=64677", 2);
  sa.pushStep(steps, "dl:zero_count0_finish", "検索後65秒", 3);
  sa.pushStep(steps, "kick_reset_then_next", "リセット未確認", 4);
  sa.pushStep(steps, "reset_press", "押した", 5);
  sa.pushStep(steps, "reset_settled", "空", 6);
  for (let i = 0; i < 200; i++) sa.pushStep(steps, "dl:panel_text", "いま=取得" + i, 10 + i);
  ok("洪水でも acquire_timeout が残る", steps.some((s) => s.k === "dl:acquire_timeout"));
  ok("洪水でも kick_reset_then_next が残る", steps.some((s) => s.k === "kick_reset_then_next"));
  ok("洪水でも reset_press が残る", steps.some((s) => s.k === "reset_press"));
  ok("洪水でも reset_settled が残る", steps.some((s) => s.k === "reset_settled"));
  ok("上限は120", steps.length <= 120);
}

ok("bn", /id: "timeout_reset_press_grasp"/.test(bn));
ok("層", /timeout_reset_press_grasp:\s*"handoff_next"/.test(layer));
ok("最新ゲート", /timeout-reset-press-grasp-v28370\.test\.js/.test(verify));
ok("取りこぼし型", /wait_batch_done を済み扱い/.test(deep));
ok("決まりに 2.8.370", /2\.8\.370/.test(rules) && /kick_reset_then_next/.test(rules));
ok("地図 b_zero_acquire に 2.8.370", /2\.8\.370/.test(map));
ok("待ち終わりの0件は客完了合図まで出す", /_finishZeroOrNoAcquire\("acquire_wait_end"/.test(dl));
ok("kick_busy は見張り回数に入れない", /kick_busy.*recent_kick/.test(dl) && /w\.kicks\+\+/.test(dl));
ok("リセット成功の印は skipped 以外の ok", /res\.ok && !res\.skipped/.test(bg));
ok("条件を読み直はリセット要求にしない", !/条件を読み直\|検索結果0件/.test(bg));
ok("完了合図で客完了の印を残す", /_stampCustomerDone\(msg\.customerId\)/.test(bg) && /axlx_customer_done/.test(bg));
ok("完了合図の印があれば把握が無くてもリセットしてから次へ", /_thisCidCustomerDone/.test(bg) && /_custDoneThis/.test(bg));
ok("止めてリセットで客完了の印も消す", /axlx_customer_done/.test(bg) && /axlx_last_ps_reset/.test(bg));

function topFn(src, name) {
  var i = src.indexOf("function " + name + "(");
  if (i < 0) return "";
  if (src.slice(i - 6, i) === "async ") i -= 6;
  var s = src.slice(i).replace(/\r\n/g, "\n");
  var e = s.indexOf("\n}\n");
  return e < 0 ? s.slice(0, 12000) : s.slice(0, e + 2);
}

(async function () {
  const vm = require("vm");
  const kick = topFn(bg, "_bulkKick");
  const clamp = topFn(bg, "_bulkClampStart");
  ok("kick 本体を切り出せる", kick.length > 200 && /_needResetThenNext/.test(kick));
  const calls = [];
  let resetCalls = 0;
  const ctx = {
    console: { log: function () {}, warn: function () {} },
    Date: Date,
    _bulkKickAt: 0,
    _bulkPhase: { phase: "wait_batch_done", cid: "a" },
    _bulkPhaseRunId: null,
    _manualBulkGen: 0,
    _manualBulkAlive: false,
    _bulkQueue: null,
    _bulkQueueLoad: async function () { return ctx._q; },
    _bulkQueueSave: function (p) { ctx._q = Object.assign({}, ctx._q, p); },
    _auditStep: function () {},
    _quietClear: function () { return false; },
    _withTimeout: function (p) { return p; },
    _publishBulkGrasp: async function () {},
    _manualBulkRun: function (o) { calls.push(o); },
    _bulkKickBusy: false,
    chrome: { storage: { session: { get: async function () { return {}; } } } },
    self: {},
    _thisCidResetOk: async function () { return false; },
    _thisCidCustomerDone: async function () { return !!ctx._done; },
    _graspWantsResetNow: function () { return false; },
    _announceResetGrasp: function () {},
    _postSendClearOrReset: async function () { resetCalls++; return { ok: true }; },
    _stampLastPsReset: function () {},
    _stampCustomerDone: function () {},
    _auditOpenRunId: function () { return null; },
    _bulkPhaseSet: function () {},
  };
  vm.createContext(ctx);
  vm.runInContext(clamp + "\n" + kick, ctx);

  ctx._q = { ids: ["a", "b"], index: 0, stage: "running", cid: "a", site: "realnetpro" };
  ctx._done = true;
  ctx._bulkKickAt = 0;
  calls.length = 0;
  resetCalls = 0;
  const rDone = await ctx._bulkKick("batch_done_no_loop", { doneCid: "a" });
  ok("完了合図あり・リセット未確認 → 先にリセットして次の客", rDone.ok && resetCalls === 1 && calls[0] && calls[0].startIndex === 1);

  ctx._q = { ids: ["a", "b"], index: 0, stage: "running", cid: "a", site: "realnetpro" };
  ctx._done = false;
  ctx._bulkPhase = { phase: "wait_batch_done", cid: "a" };
  ctx._bulkKickAt = 0;
  calls.length = 0;
  resetCalls = 0;
  const rHold = await ctx._bulkKick("page_watch", { doneCid: "a" });
  ok("検索途中の doneCid だけではリセットも次客もしない", rHold.ok && resetCalls === 0 && calls[0] && calls[0].startIndex === 0);

  if (fail) {
    console.log("FAIL " + fail);
    process.exit(1);
  }
  console.log("timeout-reset-press-grasp-v28370.test OK");
})().catch(function (e) {
  console.log("FAIL " + (e && e.stack || e));
  process.exit(1);
});
