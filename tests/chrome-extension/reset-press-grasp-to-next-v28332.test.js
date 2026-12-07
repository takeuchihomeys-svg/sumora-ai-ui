/**
 * 2026-12-07: リセット「押した」把握を次客（api_reload）へ繋ぐ。読めずだけで保険へ落とさない。
 * 時間の鎖（LOOP_WAITS）とコード・決まりがずれていないかも見張る。
 */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const ROOT = path.resolve(__dirname, "../..");
const bg = fs.readFileSync(path.join(ROOT, "chrome-extension/background.js"), "utf8");
const map = fs.readFileSync(path.join(ROOT, "app/lib/loop-flow-map.ts"), "utf8");
const rules = fs.readFileSync(path.join(ROOT, "app/lib/auto-procedure-rules.ts"), "utf8");
const facts = fs.readFileSync(path.join(ROOT, "app/lib/reset-facts.ts"), "utf8");
const dl = fs.readFileSync(path.join(ROOT, "chrome-extension/bulk-dl.js"), "utf8");

let n = 0;
function ok(name, cond) {
  assert.ok(cond, name);
  n++;
  console.log("  ✓ " + name);
}

console.log("\n■ リセット押した把握 → 次へ");
ok("empty_by_press がある", /empty_by_press/.test(bg));
ok("押した把握で次へ の stamp", /押した把握で次へ/.test(bg));
ok("空の読み 20〜30秒", /_verifyMs = 20000 \+ Math\.floor\(Math\.random\(\) \* 10000\)/.test(bg) && /reset_empty_check/.test(bg));
ok("読む前にタブ完了待ち", /reset_ready_wait/.test(bg));
ok("地図に reset_empty_check 待ち", /"reset_empty_check"/.test(map));
ok("地図に reset_press_wait", /reset_press_wait/.test(map));
ok("地図 b_reset_insure が押した＋読み直しを保険外に", /押した＋読み直しありで空が読めないだけ、は保険に入れない/.test(map));
ok("WAIT reset_insure が残り／押せず向け", /残りが見える／押せなかった/.test(dl) || /残りが見える／押せなかった/.test(map));

console.log("\n■ 時間の鎖（1つずらすと全体がずれる）");
ok("コード settle 30〜34秒", /RESET_SETTLE_MIN_MS = 30000/.test(bg) && /RESET_SETTLE_JITTER_MS = 4000/.test(bg));
ok("コード empty_check 20〜30秒", /_verifyMs = 20000 \+ Math\.floor\(Math\.random\(\) \* 10000\)/.test(bg));
ok("コード gaps 20秒", /_gapBeforeNext\([^)]*"reset_gap", 20000\)/.test(bg) && /_gapBeforeNext\([^)]*"reset_done_gap", 20000\)/.test(bg) && /_gapBeforeNext\([^)]*"api_reload_gap", 20000\)/.test(bg));
ok("押す待ちを枠に出す", /_bulkWaitShow\("reset_press_wait", RESET_PRESS_HARD_MS_BG\)/.test(bg));
ok("入れる前リセットは空判定より先に前面化", /建物・物件ページのまま→空とみなさずリセットを押す/.test(bg));
ok("ページは見えない間をタイムアウトに入れない", /reset_press_hidden/.test(fs.readFileSync(path.join(ROOT, "chrome-extension/page-script.js"), "utf8")));
ok("reset-facts に empty_check 正本", /RESET_EMPTY_CHECK_RANGE = "20〜30秒"/.test(facts) && /RESET_AFTER_PRESS_CHAIN/.test(facts));
ok("決まりに empty_check（reset_between）", /id: "reset_between_customers"[\s\S]*?reset_empty_check/.test(rules));
ok("決まりに empty_check（quiet）", /id: "quiet_window_no_interrupt"[\s\S]*?空確認 20〜30秒/.test(rules));
ok("旧『待つだけ＝空とみなす』肯定が決まりに無い", !/待つだけ＝空とみなす|待機＝空とみなす|30〜34秒待つ→空とみなす/.test(rules));
ok("旧1.5秒読みを空確認の正とする文が無い", !/最大1\.5秒だけ/.test(bg) && !/空かの読み戻しの繰り返し・写真・5〜9秒の猶予は置かない/.test(bg));
ok("パネル done が settle+empty_check", /30〜34秒落ち着かせ→20〜30秒空を確かめる/.test(fs.readFileSync(path.join(ROOT, "chrome-extension/bulk-panel-grasp.js"), "utf8")));

console.log("\nOK " + n + " checks\n");
