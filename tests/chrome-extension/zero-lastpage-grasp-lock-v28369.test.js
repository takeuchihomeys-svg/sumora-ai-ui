/**
 * 2.8.369: 0件・最終頁のあと「いま＝リセット」を潰さない。running の kick は同じ客。
 *   本番 2026-12-16 #1752 Ryo: 0件待ち中に次客へ切り替え／acquire_wait_end がリセットを物件取得へ戻した。
 *   #1744 筒井: 最終頁のあと 照合残:次ボタン画面に無し でいまがリセットから外れた。
 *   node tests/chrome-extension/zero-lastpage-grasp-lock-v28369.test.js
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

let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  OK " + name);
  else {
    fail++;
    console.log("  NG " + name);
  }
}

console.log("■ zero-lastpage-grasp-lock-v28369");
ok("版 ≥2.8.369", /^2\.8\.(369|3[7-9]\d|[4-9]\d{2})$/.test(man.version));
ok("リセット把握の鍵", /var _resetGraspLock = false/.test(dl) && /function _lockResetGrasp/.test(dl));
ok("0件把握で鍵", /_lockResetGrasp\("zero"\)/.test(dl));
ok("客完了で鍵", /_lockResetGrasp\(why \|\| "customer_done"\)/.test(dl));
ok("acquire_wait_end は0件なら物件取得へ戻さない", /待ち終わりで0件／客完了済みなら物件取得へ戻さない/.test(dl));
ok("announce done はリセット押す最中", /done→reset_press/.test(dl));
ok("now-action は鍵中に潰さない", /0件後の「次客へ切り替える」「物件取得最中」でリセット把握を潰さない/.test(dl));
ok("task-grasp も鍵中に潰さない", /task_grasp /.test(dl) && /now_lock_reset_block/.test(dl));
ok("最終頁の次無しは照合残にしない", /次ボタン無し・最終頁として把握/.test(dl));
ok("kick は running なら同じ客", /kick_hold_running/.test(bg) && /同じ客を続ける/.test(bg));
ok("画面の見張りも running なら同じ客", /handoff_kick_hold_running/.test(dl) && /裏が消えた→同じ客を続ける/.test(dl));
ok("0件の決まりのいまはリセット押す最中", /いま＝「リセットを押す最中」/.test(rules));

{
  const steps = [];
  sa.pushStep(steps, "begin", "bulk", 1);
  sa.pushStep(steps, "dl:zero_count0_finish", "検索後65秒", 2);
  sa.pushStep(steps, "dl:now_lock_reset", "zero", 3);
  sa.pushStep(steps, "dl:grasp_customer_done_reset", "skip_done", 4);
  sa.pushStep(steps, "kick_hold_running", "同じ客", 5);
  sa.pushStep(steps, "dl:list_no_next_advance", "最終頁", 6);
  for (let i = 0; i < 200; i++) sa.pushStep(steps, "dl:panel_text", "いま=取得" + i, 10 + i);
  ok("洪水でも zero_count0_finish が残る", steps.some((s) => s.k === "dl:zero_count0_finish"));
  ok("洪水でも now_lock_reset が残る", steps.some((s) => s.k === "dl:now_lock_reset"));
  ok("洪水でも kick_hold_running が残る", steps.some((s) => s.k === "kick_hold_running"));
  ok("洪水でも list_no_next_advance が残る", steps.some((s) => s.k === "dl:list_no_next_advance"));
  ok("上限は120", steps.length <= 120);
}

ok("bn", /id: "zero_lastpage_grasp_lock"/.test(bn));
ok("層", /zero_lastpage_grasp_lock:\s*"handoff_next"/.test(layer));
ok("最新ゲート", /zero-lastpage-grasp-lock-v28369\.test\.js/.test(verify));
ok("取りこぼし型", /0件・最終頁のあと「いま＝リセット」/.test(deep));

if (fail) {
  console.log("FAIL " + fail);
  process.exit(1);
}
console.log("zero-lastpage-grasp-lock-v28369.test OK");
