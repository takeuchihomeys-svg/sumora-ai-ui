/**
 * 2.8.343: 並べ替え／検索／PDF／次へも「押した」→「いま」へ届く
 *   node tests/chrome-extension/now-press-all-channels-v28343.test.js
 */
const fs = require("fs");
const path = require("path");

function assert(cond, msg) {
  if (!cond) throw new Error("FAIL: " + msg);
}

const root = path.join(__dirname, "../..");
const bulk = fs.readFileSync(path.join(root, "chrome-extension/bulk-dl.js"), "utf8");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "chrome-extension/manifest.json"), "utf8"));

assert(/^2\.8\.(34[3-9]|3[5-9]\d|[4-9]\d{2})$/.test(manifest.version), "manifest ≥2.8.343");

const nowBlock = bulk.match(/_NOW_FROM_WAIT\s*=\s*\{[\s\S]*?\n\s*\};/);
assert(!!nowBlock, "_NOW_FROM_WAIT 表がある");
for (const id of ["search_to_sort", "sort_lag", "sort_resume_lag", "acquire_after_search"]) {
  assert(new RegExp(id + "\\s*:").test(nowBlock[0]), "表 " + id);
}

assert(/_announcePhase\("list", "press_note_sort_/.test(bulk), "sort press → list");
assert(/_syncNowFromWaitId\("search_to_sort", "press_search"\)/.test(bulk), "search press → 結果待ち");
assert(/_announcePhase\("list", "press_note_pdf_/.test(bulk), "pdf → list");
assert(/_announcePhase\("next_page", "press_note_next"\)/.test(bulk), "next → next_page");
assert(/_announcePhase\("list", "press_note_moved"\)/.test(bulk), "moved → list");

assert(/endedId === "search_to_sort"/.test(bulk) && /search_to_sort_end/.test(bulk), "search_to_sort 終了");
assert(/endedId === "sort_lag"/.test(bulk), "sort_lag 終了");
assert(/insure_end/.test(bulk), "insure 終了→done_gap");

assert(/function _armNowSortSoftSync\(/.test(bulk) && /NOW_SORT_SOFT_MIN_MS = 40000/.test(bulk), "sort soft");
assert(/function _armNowSearchSoftSync\(/.test(bulk) && /NOW_SEARCH_SOFT_MIN_MS = 50000/.test(bulk), "search soft");
assert(/function _armNowNextSoftSync\(/.test(bulk) && /NOW_NEXT_SOFT_MIN_MS = 25000/.test(bulk), "next soft");

console.log("now-press-all-channels-v28343.test OK");
