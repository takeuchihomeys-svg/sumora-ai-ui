/**
 * 2.8.359 物件取得中のリセット把握：遅延＋押す前にいま＝リセット＋空確認門
 *   node tests/chrome-extension/reset-grasp-defer-acquire-v28359.test.js
 *
 * 竹内さん「リセット押したのに把握できず／取得中に次客リセットが交ざる／カバーだけで進むと後で詰まる」
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function assert(c, m) {
  if (!c) throw new Error("FAIL: " + m);
}

const root = path.join(__dirname, "../..");
const bg = fs.readFileSync(path.join(root, "chrome-extension/background.js"), "utf8");
const bulk = fs.readFileSync(path.join(root, "chrome-extension/bulk-dl.js"), "utf8");

// --- background: post-search 門が送付後 phase／reset 待ちを開ける ---
const bgFn = bg.match(/function _bulkPhaseLooksPostSearch\(st\) \{[\s\S]*?\n\}/);
assert(!!bgFn, "bg 関数がある");
const bgSandbox = { Date: { now: () => 1_700_000_000_000 } };
vm.createContext(bgSandbox);
vm.runInContext(bgFn[0], bgSandbox);
const looks = bgSandbox._bulkPhaseLooksPostSearch;

assert(
  looks({ axlx_bulk_phase: { phase: "post_send_clear" }, axlx_bulk_grasp: { currentAction: "物件を取得している最中" } }) === false,
  "phase=post_send_clear → 門を開ける（物件取得文言が残っても）",
);
assert(
  looks({ axlx_box_live: { wait: { id: "reset_press_wait", until: 1_700_000_000_000 + 60000 } }, axlx_bulk_grasp: { currentAction: "物件取得最中" } }) === false,
  "待ち=reset_press_wait → 門を開ける",
);
assert(
  looks({ axlx_bulk_grasp: { currentAction: "リセットを押す最中" } }) === false,
  "いま=リセットを押す → 門を開ける",
);
assert(
  looks({ axlx_bulk_grasp: { currentAction: "物件を取得している最中" } }) === true,
  "いま=物件を取得している最中（本番文言）→ post-search（遅延対象）",
);
assert(
  looks({ axlx_bulk_grasp: { currentAction: "物件取得最中" } }) === true,
  "いま=物件取得（を無し）も post-search",
);
assert(
  looks({ axlx_bulk_grasp: { currentAction: "物件送付中" } }) === true,
  "いま=物件送付中も post-search",
);

assert(/function _announceResetGrasp\(/.test(bg), "押す前に把握をリセットへ");
assert(/_announceResetGrasp\(phase\)/.test(bg), "resetWithInsurance から呼ぶ");
assert(/reset_press_defer_post_search/.test(bg), "bg 遅延印");
assert(/axlx_pending_reset_press/.test(bg), "session に遅延キュー");

// --- bulk: 遅延・flush・空確認門 ---
assert(/press_defer_reset_post_search/.test(bulk), "枠で遅延");
assert(/function _flushPendingResetPress\(/.test(bulk), "flush 関数");
assert(/press_flush_reset_deferred/.test(bulk), "flush 印");
assert(/api_gate_block_no_empty/.test(bulk), "空確認無しで API へ進まない門");
assert(/opts\.flush/.test(bulk) || /opts && opts\.flush/.test(bulk), "flush 時は再遅延しない");
assert(/リセットを押す\|リセット後\|空を確か\|空確認後\|条件を読み直/.test(bulk), "枠の門もリセット本線を開ける");

// --- bn／層 ---
const bn = fs.readFileSync(path.join(root, "app/lib/ext-reflect-bottlenecks.ts"), "utf8");
assert(/id: "reset_grasp_defer_during_acquire"/.test(bn), "bn がある");
assert(/_announceResetGrasp/.test(bn) && /press_defer_reset_post_search/.test(bn), "bn must が本線");

const layer = fs.readFileSync(path.join(root, "app/lib/layer-upstream-sweep.ts"), "utf8");
assert(/reset_grasp_defer_during_acquire:\s*"after_press"/.test(layer), "BOTTLENECK_LAYER 登録");

console.log("reset-grasp-defer-acquire-v28359.test OK");
console.log("  ✓ post_send_clear／reset待ち／いま=リセットで門を開ける");
console.log("  ✓ 遅延キュー・flush・空確認門");
console.log("  ✓ bn／層表");
