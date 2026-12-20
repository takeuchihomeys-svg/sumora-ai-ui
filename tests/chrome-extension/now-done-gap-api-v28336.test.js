/**
 * 2.8.336 竹内さん「条件をAPIで読み直す待ちと理解しているのに来ない／200秒で入る／把握で検索APIへ」
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..", "..");
const dl = fs.readFileSync(path.join(root, "chrome-extension", "bulk-dl.js"), "utf8");
const bg = fs.readFileSync(path.join(root, "chrome-extension", "background.js"), "utf8");
const man = JSON.parse(fs.readFileSync(path.join(root, "chrome-extension", "manifest.json"), "utf8"));
const bn = fs.readFileSync(path.join(root, "app/lib/ext-reflect-bottlenecks.ts"), "utf8");
const rules = fs.readFileSync(path.join(root, "app/lib/now-wait-sync-rules.ts"), "utf8");

let failed = 0;
function ok(name, cond) {
  if (cond) console.log("  ✅ " + name);
  else {
    console.log("  ❌ " + name);
    failed++;
  }
}

console.log("■ now-done-gap→API 2.8.336");
ok("版 ≥2.8.336", /^2\.8\.(33[6-9]|3[4-9]\d|[4-9]\d{2})$/.test(man.version));
ok("_advanceNowAfterDoneGap", /function _advanceNowAfterDoneGap\(/.test(dl));
ok("200秒硬保険", /NOW_DONE_GAP_HARD_MS = 200000/.test(dl) && /_armNowDoneGapHard/.test(dl));
ok("次客あり→api_reload／無し→bulk_done", /_nowFromWaitId\("api_reload"\)/.test(dl) && /_nowFromWaitId\("bulk_done"\)/.test(dl));
ok("待ち終了で進出", /endedId === "reset_done_gap"[\s\S]{0,120}(_runApiHandoffOnce\("wait_end"\)|_advanceNowAfterDoneGap\("wait_end")/.test(dl));
ok("handoff kick（api_handoff／旧hard_200）", /why: "api_handoff"/.test(dl) || /done_gap_hard_200/.test(dl));
ok("gap 終了で wait クリア", /_bulkWaitShow\(waitId, 0\)/.test(bg));
ok("API読込開始でいま同期", /_bulkWaitShow\("api_reload"/.test(bg));
ok("最終客 nextMove=一括完了", /var _moveName = !_nxtNm\s*\n\s*\? "一括完了"/.test(bg) || /var _moveName = !_nxtNm\s*\? "一括完了"/.test(bg));
ok("最終客リセット完了印", /last_customer_reset_done/.test(bg));
ok("bottleneck now_done_gap_to_api", /now_done_gap_to_api/.test(bn));
ok("rules に 200s", /NOW_DONE_GAP_HARD_MS = 200_000/.test(rules));

if (failed) {
  console.log("FAIL " + failed);
  process.exit(1);
}
console.log("OK");
