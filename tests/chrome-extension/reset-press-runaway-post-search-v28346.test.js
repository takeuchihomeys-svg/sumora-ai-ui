/**
 * 2.8.346〜347: 検索後にリセット把握が暴走しない／物件ありで0件にしない／タイムアウト＝物件なし把握
 *   node tests/chrome-extension/reset-press-runaway-post-search-v28346.test.js
 */
const fs = require("fs");
const path = require("path");
function assert(c, m) { if (!c) throw new Error("FAIL: " + m); }
const root = path.join(__dirname, "../..");
const bulk = fs.readFileSync(path.join(root, "chrome-extension/bulk-dl.js"), "utf8");
const bg = fs.readFileSync(path.join(root, "chrome-extension/background.js"), "utf8");
const man = JSON.parse(fs.readFileSync(path.join(root, "chrome-extension/manifest.json"), "utf8"));
assert(/^2\.8\.(34[6-9]|3[5-9]\d|[4-9]\d{2})$/.test(man.version), "manifest ≥2.8.346");
assert(/function _isPostSearchFlowNow\(/.test(bulk), "post-search 門");
assert(/press_reject_reset_post_search/.test(bulk), "枠でリセット把握を門（359は defer 同経路）");
assert(/press_defer_reset_post_search/.test(bulk), "359: 捨てず遅延");
assert(/function _pageShowsAnyPropertySignal\(/.test(bulk), "物件あり信号");
assert(/acquire_timeout_skip_has_props/.test(bulk), "物件ありで acquire timeout しない");
assert(/物件なしと把握/.test(bulk), "タイムアウト＝物件なし把握");
assert(/_setPressNote\("zero", "no_props"/.test(bulk), "0件終了で zero 押した行");
assert(/検索結果0件\|物件なしと把握\|客完了→リセット/.test(bulk), "0件後はリセット把握を止めない");
assert(/function _bulkPhaseLooksPostSearch\(/.test(bg), "background の post-search 判定");
assert(/reset_press_skip_post_search/.test(bg), "background がリセット把握を門（359は defer）");
assert(/reset_press_defer_post_search/.test(bg), "359: bg 遅延印");
assert(/検索結果0件\|物件なしと把握\|客完了→リセット/.test(bg), "bg も0件後は載せ可");
console.log("reset-press-runaway-post-search-v28346.test OK");
