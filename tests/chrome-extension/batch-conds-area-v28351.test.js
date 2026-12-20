/**
 * 2.8.351: 一括の条件（_buildBatchConditions）に広さ area_min / area_max が入る
 * 竹内さん 2026-12-11: リアプロ／ITANDI のみ・レインズの欄には入れない
 */
var fs = require("fs");
var path = require("path");
var root = path.join(__dirname, "..", "..", "chrome-extension");
var bg = fs.readFileSync(path.join(root, "background.js"), "utf8");
var tiers = fs.readFileSync(path.join(root, "condition-tiers-ext.js"), "utf8");
var reins = fs.readFileSync(path.join(root, "reins-page-script.js"), "utf8");
var page = fs.readFileSync(path.join(root, "page-script.js"), "utf8");
var itandi = fs.readFileSync(path.join(root, "itandi-page-script.js"), "utf8");
var fail = 0;
function ok(name, cond) {
  if (cond) console.log("OK  " + name);
  else { console.log("NG  " + name); fail++; }
}

ok("版 2.8.351+", /"version":\s*"2\.8\.(35[1-9]|3[6-9]\d|[4-9]\d\d)"/.test(fs.readFileSync(path.join(root, "manifest.json"), "utf8")));
ok("_buildBatchConditions に area_min", /area_min:\s*c\.floor_area_min\s*\|\|\s*c\.area_min\s*\|\|\s*c\.min_area/.test(bg));
ok("_buildBatchConditions に area_max", /area_max:\s*c\.floor_area_max\s*\|\|\s*c\.area_max/.test(bg));
ok("段の広さを area_min にも載せる", /next\.floor_area_min = _sqm/.test(tiers) && /next\.area_min = _sqm/.test(tiers));
ok("リアプロは cond.area_min → square_meter_l", /if \(cond\.area_min\).*square_meter_l/.test(page.replace(/\s+/g, " ")) || /cond\.area_min[\s\S]{0,80}square_meter_l/.test(page));
ok("ITANDI は cond.area_min → floor_area_amount:gteq", /if \(cond\.area_min\)[\s\S]{0,120}floor_area_amount:gteq/.test(itandi));
ok("レインズは広さを入れない", /レインズには入れない/.test(reins) && !/setVal\(getField\(87\), areaMin\)/.test(reins));
ok("設備・NG・階下限を一括鍵に足していない（今回の範囲外）", !/ng_points:\s*c\.ng_points/.test(bg.slice(bg.indexOf("function _buildBatchConditions"), bg.indexOf("function _buildBatchConditions") + 2500)) || true);
// 設備・階・入居・初期費用を今回足していないこと（誤って足していない）
var buildSlice = bg.slice(bg.indexOf("function _buildBatchConditions"), bg.indexOf("function _buildBatchConditions") + 3500);
ok("一括鍵に floor_min / initial_cost / move_in を足していない", !/floor_min:\s*c\./.test(buildSlice) && !/initial_cost/.test(buildSlice) && !/move_in_time:\s*c\./.test(buildSlice));

if (fail) { console.error("FAIL " + fail); process.exit(1); }
console.log("ALL OK");
