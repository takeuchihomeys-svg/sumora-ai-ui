/**
 * 2.8.348: 止めてリセット後に1人目の把握・いまが連動しない抜けを止める
 * 竹内さん「遅れて検索はされたけど1人目を理解できていない／把握や今を連動」
 */
var fs = require("fs");
var path = require("path");
var root = path.join(__dirname, "..", "..", "chrome-extension");
var bg = fs.readFileSync(path.join(root, "background.js"), "utf8");
var dl = fs.readFileSync(path.join(root, "bulk-dl.js"), "utf8");
var fail = 0;
function ok(name, cond) {
  if (cond) console.log("OK  " + name);
  else { console.log("NG  " + name); fail++; }
}

ok("版 2.8.348+", /"version":\s*"2\.8\.(34[8-9]|3[5-9]\d|[4-9]\d\d)"/.test(fs.readFileSync(path.join(root, "manifest.json"), "utf8")));
ok("止めてリセットで box_live を消す", /function _boxLiveClear\(/.test(bg) && (/_boxLiveClear\("wipe:/.test(bg) || /_boxLiveClear\("bulk_on_stop:/.test(bg) || /_boxLiveClear\("bulk_reset_all:/.test(bg)));
ok("一括開始で1人目の名前を把握に載せる", /currentAction:\s*"1人目の条件を準備している最中"/.test(bg) && /index:\s*1,[\s\S]*?currentName:\s*_bulkNames\[0\]/.test(bg));
ok("入力前に把握を確保", /function _ensureGraspBeforeFill\(/.test(bg) && /grasp_ensure_fill/.test(bg) && /await _ensureGraspBeforeFill\(customer/.test(bg));
ok("把握配信に currentAction を含める", /currentAction:\s*g\.currentAction \? String\(g\.currentAction\)/.test(bg));
ok("枠: 把握 null でも _mutateGrasp で復旧", /function _mutateGrasp\(/.test(dl) && /grasp_restore_session/.test(dl) && /grasp_bootstrap_customer/.test(dl));
ok("枠: now-action / task-grasp は _mutateGrasp 経由", /axlx-now-action[\s\S]*?_mutateGrasp\(function \(g\)/.test(dl) && /axlx-task-grasp[\s\S]*?_mutateGrasp\(function \(g\)/.test(dl));
ok("枠: 把握無しの box_live は戻さない", /box_live_skip_no_grasp/.test(dl));
ok("枠: 止めてリセットで把握・box_live を消す", /axlx_box_live", "axlx_bulk_grasp"/.test(dl) || /axlx_bulk_grasp", "axlx_box_live"/.test(dl) || /\[\"axlx_auto_next_page\", \"axlx_search_grasped\", \"axlx_box_live\", \"axlx_bulk_grasp\"\]/.test(dl));
ok("枠: 一覧件数フォールバックに未把握を明示", /一覧 .*件（一括の客は未把握）/.test(dl));
ok("枠: box-live-clear 受信", /axlx-box-live-clear/.test(dl) && /box_live_cleared/.test(dl));

if (fail) { console.error("FAIL " + fail); process.exit(1); }
console.log("ALL OK");
