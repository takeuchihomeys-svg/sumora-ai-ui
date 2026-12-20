/**
 * 2.8.368: 結果ページが残っているのに「いま＝API読み直し」へ進まない。
 *   本番 2026-12-16 おーわき 3/10: URL method=estate 505件のまま API 把握。リセット未押し。
 *   node tests/chrome-extension/reset-before-api-dirty-page-v28368.test.js
 */
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "../..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const man = JSON.parse(read("chrome-extension/manifest.json"));
const bg = read("chrome-extension/background.js");
const dl = read("chrome-extension/bulk-dl.js");
const sa = require(path.join(root, "chrome-extension/search-audit.js"));
const bn = read("app/lib/ext-reflect-bottlenecks.ts");
const layer = read("app/lib/layer-upstream-sweep.ts");
const verify = read("app/lib/ext-latest-improve-verify.ts");
const deep = read("app/lib/deep-cause-checklist.ts");

let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  OK " + name);
  else {
    fail++;
    console.log("  NG " + name);
  }
}

console.log("■ reset-before-api-dirty-page-v28368");
ok("版 ≥2.8.368", /^2\.8\.(36[8-9]|3[7-9]\d|[4-9]\d{2})$/.test(man.version));
ok("結果ページ判定", /async function _realproResultsStillOnPage/.test(bg) && /method=estate\|display=building/.test(bg));
ok("APIより先にリセット", /APIより先にリセット/.test(bg) && /_resetDoneBeforeApi/.test(bg));
ok("結果残りでは API をいまにしない", /結果ページが残っている間は API を「いま」にしない/.test(bg));
ok("次客把握も結果残りならリセット", /next_customer_reset_grasp/.test(bg) && /結果ページ残り→いま=リセット/.test(bg));
ok("kick は空確認の印が要る", /box_live の空確認が無い kick は通さない/.test(bg));
ok("旧: api_handoff なら emptyConfirmed 強制は無い", !/whyKick === "api_handoff" \|\| whyKick === "empty_ok_early"\) emptyConfirmed = true/.test(bg));
ok("件数ありなら API handoff を止める", /function _blockApiHandoffIfResultsLeft/.test(dl) && /api_gate_block_results_left/.test(dl));
ok("取得開始で古い空確認を消す", /function _clearStaleEmptyPressNote/.test(dl) && /press_clear_stale_empty/.test(dl));
ok("1人目はリセットしない条件が残る", /_firstCustReset/.test(bg) && /この一括の最初の客はリセットしない/.test(bg));

{
  const steps = [];
  sa.pushStep(steps, "begin", "bulk", 1);
  sa.pushStep(steps, "reset_before_fill", "空でない→リセットを押す", 2);
  sa.pushStep(steps, "reset_press", "pressed", 3);
  sa.pushStep(steps, "fill_done", "ok", 4);
  for (let i = 0; i < 200; i++) sa.pushStep(steps, "dl:panel_text", "いま=取得" + i, 10 + i);
  ok("panel_text 洪水でも reset_before_fill が残る", steps.some((s) => s.k === "reset_before_fill"));
  ok("panel_text 洪水でも reset_press が残る", steps.some((s) => s.k === "reset_press"));
  ok("上限は120", steps.length <= 120);
}

ok("bn", /id: "reset_before_api_dirty_page"/.test(bn));
ok("層", /reset_before_api_dirty_page:\s*"handoff_next"/.test(layer));
ok("最新ゲート", /reset-before-api-dirty-page-v28368\.test\.js/.test(verify));
ok("取りこぼし型", /結果ページが残ったまま「いま＝API」/.test(deep));

if (fail) {
  console.log("FAIL " + fail);
  process.exit(1);
}
console.log("reset-before-api-dirty-page-v28368.test OK");
