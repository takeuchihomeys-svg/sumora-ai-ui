/**
 * 2.8.335 竹内さん「リセット押した把握がいまに渡っていない／50〜90秒でいまを合わせる」
 *   層=押す最中→落ち着く／空確認の同期。待ち id・押した行が進んでも「いま」が押す最中のまま経過だけ伸びる型を止める。
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..", "..");
const dl = fs.readFileSync(path.join(root, "chrome-extension", "bulk-dl.js"), "utf8");
const grasp = fs.readFileSync(path.join(root, "chrome-extension", "bulk-panel-grasp.js"), "utf8");
const man = JSON.parse(fs.readFileSync(path.join(root, "chrome-extension", "manifest.json"), "utf8"));
const bn = fs.readFileSync(path.join(root, "app/lib/ext-reflect-bottlenecks.ts"), "utf8");

let failed = 0;
function ok(name, cond) {
  if (cond) console.log("  ✅ " + name);
  else {
    console.log("  ❌ " + name);
    failed++;
  }
}

console.log("■ now-wait-sync 2.8.335");
ok("版 ≥2.8.335", /^2\.8\.(33[5-9]|3[4-9]\d|[4-9]\d{2})$/.test(man.version));
ok("done_gap 200秒硬保険", /NOW_DONE_GAP_HARD_MS = 200000/.test(dl) && /_advanceNowAfterDoneGap/.test(dl) && /_armNowDoneGapHard/.test(dl));
ok("最終客／APIへいまを進める", /bulk_done/.test(dl) && /api_reload:/.test(dl) && /now_done_gap_advance/.test(dl));
ok("_NOW_FROM_WAIT に settle／empty", /_NOW_FROM_WAIT/.test(dl) && /reset_settle:/.test(dl) && /reset_empty_check:/.test(dl));
ok("_syncNowFromWaitId がある", /function _syncNowFromWaitId\(/.test(dl));
ok("_setBulkWaitById がいまを同期", /function _setBulkWaitById\([\s\S]{0,1200}_syncNowFromWaitId\(id/.test(dl));
ok("押した行→いま同期", /pressed_late[\s\S]{0,1200}_syncNowFromWaitId\("reset_settle"/.test(dl) || /_syncNowFromWaitId\("reset_settle", result\)/.test(dl));
ok("50〜90秒の軟同期", /NOW_PRESS_SOFT_MIN_MS = 50000/.test(dl) && /NOW_PRESS_SOFT_MAX_MS = 90000/.test(dl) && /_armNowPressSoftSync/.test(dl) && /now_press_soft_sync/.test(dl));
ok("grasp 配信で currentAction を消さない", /2\.8\.335: background の配信に currentAction が無い/.test(dl) && /_gIn\.currentAction = _bulkGraspState\.currentAction/.test(dl));
ok("パネル resetting が落ち着き／空確認も含む", /リセット後/.test(grasp) && /空確認後/.test(grasp));
ok("空確かめを押す最中に潰さない", !/リセットで空を確かめ\|外している最中/.test(grasp) && /外している最中\|外し中/.test(grasp));
ok("押したあと文を actionFromMove で押す最中にしない", /リセットを押して\|落ち着\|空を確か/.test(grasp));
ok("空確認OKでいまを reset_done_gap へ", /reset_check[\s\S]{0,200}reset_done_gap/.test(dl) || /_syncNowFromWaitId\("reset_done_gap"/.test(dl));
ok("軟保険は待ち把握でも進める", /_waitSaysPastPress/.test(dl));
ok("bottleneck now_wait_sync_reset", /now_wait_sync_reset/.test(bn) && /2\.8\.335/.test(bn));

if (failed) {
  console.log("FAIL " + failed);
  process.exit(1);
}
console.log("OK");
