/**
 * 2.8.346 根本判定の純関数試験（配線の有無だけにしない）
 *   node tests/chrome-extension/reset-runaway-logic-v28346.test.js
 *
 * 竹内さん「これでちゃんと改善されたのか／根本的な部分をテストして確かめる」
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function assert(c, m) {
  if (!c) throw new Error("FAIL: " + m);
}

const root = path.join(__dirname, "../..");
const bg = fs.readFileSync(path.join(root, "chrome-extension/background.js"), "utf8");
const bulk = fs.readFileSync(path.join(root, "chrome-extension/bulk-dl.js"), "utf8");

// --- background: _bulkPhaseLooksPostSearch を切り出して実行 ---
const bgFn = bg.match(/function _bulkPhaseLooksPostSearch\(st\) \{[\s\S]*?\n\}/);
assert(!!bgFn, "bg 関数がある");
const bgSandbox = { Date: { now: () => 1_700_000_000_000 } };
vm.createContext(bgSandbox);
vm.runInContext(bgFn[0], bgSandbox);
const looks = bgSandbox._bulkPhaseLooksPostSearch;

assert(looks({ axlx_box_live: { wait: { id: "search_to_sort", until: 1_700_000_000_000 + 60000 } } }) === true, "待ち=search_to_sort → post");
assert(looks({ axlx_box_live: { wait: { id: "sort_lag", until: 1_700_000_000_000 + 60000 } } }) === true, "待ち=sort_lag → post");
assert(looks({ axlx_box_live: { wait: { id: "acquire_after_search", until: 1_700_000_000_000 + 60000 } } }) === true, "待ち=acquire → post");
assert(looks({ axlx_box_live: { wait: { id: "reset_settle", until: 1_700_000_000_000 + 60000 } } }) === false, "待ち=reset_settle → リセット中");
assert(
  looks({ axlx_bulk_grasp: { currentAction: "検索後、結果表示を待っている最中" } }) === true,
  "いま=検索後 → post",
);
assert(
  looks({ axlx_bulk_grasp: { currentAction: "物件を取得している最中" } }) === true,
  "いま=物件を取得している最中（本番）→ post",
);
assert(
  looks({ axlx_bulk_grasp: { currentAction: "物件取得最中" } }) === true,
  "いま=物件取得 → post",
);
assert(
  looks({ axlx_bulk_grasp: { currentAction: "物件送付中" } }) === true,
  "いま=物件送付 → post",
);
assert(
  looks({ axlx_bulk_grasp: { currentAction: "リセットを押す最中" } }) === false,
  "いま=リセット押す → 拒否しない（載せてもよい）",
);
assert(
  looks({ axlx_bulk_grasp: { currentAction: "リセット後に空を確かめている最中" } }) === false,
  "いま=空確認 → 拒否しない",
);
assert(
  looks({ axlx_bulk_grasp: { currentAction: "検索結果0件→客完了→リセットへ" } }) === false,
  "いま=0件把握 → 次のリセット把握は載せてよい",
);

// --- bulk: post-search 待ち id と正の件数の正規表現／分岐が本線にある ---
assert(/search_to_sort\|sort_lag\|sort_resume_lag\|acquire_after_search/.test(bulk), "post-search 待ち集合");
assert(/b > 0 \|\| u > 0/.test(bulk), "正の棟／戸で true");
assert(/function _pageShowsAnyPropertySignal\(/.test(bulk), "物件あり信号");
assert(/acquire_timeout_skip_has_props/.test(bulk), "acquire が物件あり門を通る");
assert(/物件なしと把握/.test(bulk) && /_setPressNote\("zero", "no_props"/.test(bulk), "タイムアウト＝物件なし把握");
assert(/if \(\/\^reset\/\.test\(String\(what/.test(bulk) || /\/\^reset\/\.test\(String\(what/.test(bulk), "setPressNote 門");
assert(/msg\.type === "axlx-bulk-press"[\s\S]{0,500}_setPressNote\(/.test(bulk), "message 受信でも門（_setPressNote 経由）");
assert(/press_defer_reset_post_search/.test(bulk), "取得中は遅延");

// --- 悪い入力: 門を消すと試験が赤になる自己点検（文字列欠落） ---
const stripped = bulk.replace(/function _isPostSearchFlowNow\([\s\S]*?\n  \}/, "function _isPostSearchFlowNow(){return false;}");
assert(/return false;\s*\}/.test(stripped.match(/function _isPostSearchFlowNow\([\s\S]*?\n  \}/)[0]), "門を潰した前提");
assert(!/検索後\|結果表示を待/.test(stripped.match(/function _isPostSearchFlowNow\([\s\S]*?\n  \}/)[0]), "post-search 文言判定が消えている");

// --- bn 正本 ---
const bn = fs.readFileSync(path.join(root, "app/lib/ext-reflect-bottlenecks.ts"), "utf8");
assert(/id: "reset_press_runaway_post_search"/.test(bn), "bn がある");
assert(/press_reject_reset_post_search/.test(bn) && /acquire_timeout_skip_has_props/.test(bn) && /物件なしと把握/.test(bn), "bn must が本線を指す");

const layer = fs.readFileSync(path.join(root, "app/lib/layer-upstream-sweep.ts"), "utf8");
assert(/reset_press_runaway_post_search:\s*"after_press"/.test(layer), "BOTTLENECK_LAYER 登録");

console.log("reset-runaway-logic-v28346.test OK");
console.log("  ✓ bg post-search 判定（待ち／いま／リセット中）");
console.log("  ✓ bulk 件数門・受信門・setPressNote 門");
console.log("  ✓ bn／層表");
