/**
 * 2.8.356 竹内さん「前のお客さんの残ったままとまっている／止めてリセットで残りを消して新しく」
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..", "..");
const bg = fs.readFileSync(path.join(root, "chrome-extension", "background.js"), "utf8");
const bulk = fs.readFileSync(path.join(root, "chrome-extension", "bulk-dl.js"), "utf8");
const man = JSON.parse(fs.readFileSync(path.join(root, "chrome-extension", "manifest.json"), "utf8"));
const page = fs.readFileSync(path.join(root, "chrome-extension", "page-script.js"), "utf8");
const itandi = fs.readFileSync(path.join(root, "chrome-extension", "itandi-page-script.js"), "utf8");
const bn = fs.readFileSync(path.join(root, "app/lib/ext-reflect-bottlenecks.ts"), "utf8");

let failed = 0;
function ok(name, cond) {
  if (cond) console.log("  ✅ " + name);
  else {
    console.log("  ❌ " + name);
    failed++;
  }
}

console.log("■ stop-reset wipe leftovers 2.8.356");
ok("版 ≥2.8.356", /^2\.8\.(35[6-9]|3[6-9]\d|[4-9]\d{2})$/.test(man.version));
ok("page版", /_AXLX_PAGE_VER = "2\.8\.(35[6-9]|3[6-9]\d|[4-9]\d{2})"/.test(page));
ok("itandi版", /_AXLX_ITANDI_PAGE_VER = "2\.8\.(35[6-9]|3[6-9]\d|[4-9]\d{2})"/.test(itandi));
ok("wipe関数", /function _bulkWipeLeftovers\(/.test(bg));
ok("待ち手を全部解く", /function _abandonAllBulkWaiters\(/.test(bg));
ok("監査に wipe を残す", /bulk_wipe_leftovers/.test(bg));
ok("キュー・ロック・quiet・把握を消す",
  /axlx_bulk_queue/.test(bg)
  && /axlx_pipeline_job/.test(bg)
  && /axlx_quiet/.test(bg)
  && /axlx_bulk_grasp/.test(bg)
  && /axlx_pending_auto_send/.test(bg));
ok("止めてリセットが必ず wipe", /async function _bulkResetAll[\s\S]*?_bulkWipeLeftovers\(w\)/.test(bg));
ok("onStopも必ず wipe（alive条件なし）",
  /async function _bulkOnStop[\s\S]*?_bulkWipeLeftovers\(/.test(bg)
  && !/async function _bulkOnStop[\s\S]*?if \(_manualBulkAlive \|\| \(q && !q\.done\)\)/.test(bg));
ok("枠側の局所 wipe", /function _wipeLocalBulkLeftovers\(/.test(bulk));
ok("裏→枠 wipe メッセージ", /axlx-local-bulk-wipe/.test(bulk) && /axlx-local-bulk-wipe/.test(bg));
ok("止めてリセットの再送", /tried < 2/.test(bulk) && /axlx-reset-all/.test(bulk));
ok("bottleneck", /stop_reset_wipe_leftovers/.test(bn));

if (failed) {
  console.log("FAIL " + failed);
  process.exit(1);
}
console.log("OK");
