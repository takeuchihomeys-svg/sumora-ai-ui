/**
 * 2.8.355: 検索完了→物件取得中も一括把握を維持
 * （一覧N件・未把握のままピックアップが進む穴）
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

console.log("■ bulk grasp during acquire 2.8.355");
ok("版 ≥2.8.355", /^2\.8\.(35[5-9]|3[6-9]\d|[4-9]\d{2})$/.test(man.version));
ok("page版 ≥2.8.355", /_AXLX_PAGE_VER = "2\.8\.(35[5-9]|3[6-9]\d|[4-9]\d{2})"/.test(page));
ok("itandi版 ≥2.8.355", /_AXLX_ITANDI_PAGE_VER = "2\.8\.(35[5-9]|3[6-9]\d|[4-9]\d{2})"/.test(itandi));
ok("fill後に把握再配信", /publish_after_fill/.test(bg) && /grasp_after_fill/.test(bg));
ok("物件取得のいま", /物件を取得している最中/.test(bg));
ok("枠の客から復旧", /function _bootstrapGraspFromCustomer\(/.test(bulk));
ok("paintが復旧を試す", /_bootstrapGraspFromCustomer\(function \(ok\)/.test(bulk));
ok("bottleneck", /bulk_grasp_during_acquire/.test(bn));

if (failed) {
  console.log("FAIL " + failed);
  process.exit(1);
}
console.log("OK");
