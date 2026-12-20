/**
 * 2.8.342 竹内さん「タイムアウトでリセットした場合把握できていない／物件1件だとミスしやすい」
 *   層=空確認（押す最中のタイムアウト把握→空確認のいま同期）。
 *   本番 #1715: reset_press 押した先=late → empty_check → settled。画面は空確認のまま経過2分・読めず表示が残る型。
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..", "..");
const dl = fs.readFileSync(path.join(root, "chrome-extension", "bulk-dl.js"), "utf8");
const bg = fs.readFileSync(path.join(root, "chrome-extension", "background.js"), "utf8");
const page = fs.readFileSync(path.join(root, "chrome-extension", "page-script.js"), "utf8");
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

console.log("■ reset-timeout-empty-grasp 2.8.342");
ok("版 ≥2.8.342", /^2\.8\.(34[2-9]|3[5-9]\d|[4-9]\d{2})$/.test(man.version));
ok("empty_by_press を押した行で成功と出す", /empty_by_press[\s\S]{0,80}空を確認した/.test(dl));
ok("empty_by_press でいまを done_gap へ", /empty_by_press[\s\S]{0,200}reset_done_gap/.test(dl));
ok("残りあり（empty===false）では empty_by_press しない", /empty === false[\s\S]{0,120}empty_by_press/.test(bg));
ok("件数0戸も解除の証拠", /clearedToZero|n === 0/.test(page) && /2\.8\.342/.test(page));
ok("空確認の軟保険 45〜70秒", /NOW_EMPTY_SOFT_MIN_MS = 45000/.test(dl) && /NOW_EMPTY_SOFT_MAX_MS = 70000/.test(dl) && /now_empty_soft_sync/.test(dl));
ok("空確認待ち終了でいまを進める", /reset_empty_check[\s\S]{0,200}empty_wait_end/.test(dl));
ok("遅延確かめを timeout 以外にも広げる", /_needLate/.test(bg) && /queue_idle_not_fired/.test(bg) && /no_answer/.test(bg));
ok("遅延確かめ後に pressed で上書きしない", /if \(!_press\.late\) _bulkPressShow\("reset", "pressed"/.test(bg));
ok("bottleneck reset_timeout_empty_grasp", /reset_timeout_empty_grasp/.test(bn) && /2\.8\.342/.test(bn));

if (failed) {
  console.log("FAIL " + failed);
  process.exit(1);
}
console.log("OK");
