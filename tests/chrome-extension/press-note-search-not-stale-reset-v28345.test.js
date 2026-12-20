/**
 * 2.8.344〜345: 検索後は手順書どおり（並べ替えへ）。古いリセット把握／つぎの先走りを止める
 *   node tests/chrome-extension/press-note-search-not-stale-reset-v28345.test.js
 */
const fs = require("fs");
const path = require("path");
function assert(c, m) { if (!c) throw new Error("FAIL: " + m); }
const bulk = fs.readFileSync(path.join(__dirname, "../../chrome-extension/bulk-dl.js"), "utf8");
const man = JSON.parse(fs.readFileSync(path.join(__dirname, "../../chrome-extension/manifest.json"), "utf8"));
assert(/^2\.8\.(34[5-9]|3[5-9]\d|[4-9]\d{2})$/.test(man.version), "manifest ≥2.8.345");
assert(/function _persistPressLive\(/.test(bulk), "押したを session に残す");
assert(/box_live_skip_stale_reset_press/.test(bulk), "検索後待ちで古いリセット押したを戻さない");
assert(/press_clear_stale_reset/.test(bulk), "search_to_sort で stale リセット把握を消す");
assert(/function _alignGraspNextFromPlaybook\(/.test(bulk), "つぎを手順書 panel に揃える");
assert(/_alignGraspNextFromPlaybook\("search"/.test(bulk), "検索後のつぎ＝並べ替え");
assert(/_alignGraspNextFromPlaybook\("list"/.test(bulk), "並べ替え後のつぎ＝物件取得");
console.log("press-note-search-not-stale-reset-v28345.test OK");
