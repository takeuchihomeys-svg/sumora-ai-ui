/**
 * 2.8.371: タイムアウト後リセットの押した把握を空確認のいまへ渡し、
 *   駅などを入れている途中の打ち切りでも検索ボタンまで進める。
 *   node tests/chrome-extension/timeout-reset-empty-now-v28371.test.js
 */
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "../..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const man = JSON.parse(read("chrome-extension/manifest.json"));
const bg = read("chrome-extension/background.js");
const dl = read("chrome-extension/bulk-dl.js");
const page = read("chrome-extension/page-script.js");
const itandi = read("chrome-extension/itandi-page-script.js");
const sa = require(path.join(root, "chrome-extension/search-audit.js"));
const bn = read("app/lib/ext-reflect-bottlenecks.ts");
const layer = read("app/lib/layer-upstream-sweep.ts");
const verify = read("app/lib/ext-latest-improve-verify.ts");
const deep = read("app/lib/deep-cause-checklist.ts");
const rules = read("app/lib/auto-procedure-rules.ts");
const map = read("app/lib/loop-flow-map.ts");
const itRules = read("app/lib/auto-itandi-rules.ts");
const closure = read("app/lib/panel-now-closure.ts");

let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  OK " + name);
  else {
    fail++;
    console.log("  NG " + name);
  }
}

console.log("■ timeout-reset-empty-now-v28371");
ok("版 ≥2.8.371", /^2\.8\.(37[1-9]|3[8-9]\d|[4-9]\d{2})$/.test(man.version));
ok("5か所同じ版", man.version === (page.match(/_AXLX_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (itandi.match(/_AXLX_ITANDI_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (rules.match(/AUTO_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]
  && man.version === (itRules.match(/ITANDI_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]);

ok("待ち文言はリセット後の空確認", /reset_empty_check: "リセット後に空になったかを確かめている/.test(dl));
ok("いま文言は空を確かめている最中", /reset_empty_check: "リセット後に空を確かめている最中"/.test(dl));

ok("announce は空確認中に押す最中へ戻さない", /reset_\(settle\|empty_check\|done_gap\|insure\)/.test(bg) && /空を確か/.test(bg));
ok("鍵を session に残す", /axlx_reset_grasp_lock/.test(dl) && /_restoreResetGraspLock/.test(dl));
ok("読み直し後に鍵を戻す", /try \{ _restoreResetGraspLock\(\); \}/.test(dl));
ok("押した行は鍵／waitingFor／reset待ちでもいまを進める", /_resetGraspLock/.test(dl) && /waitingFor \|\| ""\) === "リセット"/.test(dl) && /\/\^reset_\//.test(dl));
ok("待ちが空確認なら押した把握で空確認のいまへ", /_waitP === "reset_empty_check"\) _syncNowFromWaitId\("reset_empty_check"/.test(dl));
ok("空確認軟保険は待ちが空確認でも動く", /empty_soft_from_press/.test(dl) && /String\(_waitIdNow \|\| ""\) !== "reset_empty_check"/.test(dl));
ok("空確認待ち終わりは把握だけでもいまを揃える", /empty_wait_end_grasp/.test(dl));
ok("box_live は把握待ちで即捨てない", /box_live_wait_grasp/.test(dl) && /_boxLiveRestoreTries < 5/.test(dl));
ok("リセット鍵中は押した行を遅延しない", /axlx_reset_grasp_lock/.test(bg) && /リセット鍵が残っていれば/.test(bg));

ok("確定門は部分駅数でも通す", /_stationSelectPartialCount\(cond\.station_names\)/.test(page) && /_partialN >= 1/.test(page));
ok("駅タイムアウト後は小窓残りでも検索へ", /confirm_effect_partial_continue/.test(page) && /station_timeout_keep_search/.test(page));
ok("駅タイムアウト後は押す列を空にする", /_afterStationThenBasicSearch/.test(page) && /clearClickQueue\(\)/.test(page));
ok("区タイムアウトは入った区で検索へ", /ward_timeout_partial/.test(page) && /ward_timeout_keep_search/.test(page));
ok("駅0は今まで通り中止", /after_station 駅0/.test(page) && /全件検索防止のため中止/.test(page));

{
  const steps = [];
  sa.pushStep(steps, "begin", "bulk", 1);
  sa.pushStep(steps, "reset_press", "押した", 2);
  sa.pushStep(steps, "reset_empty_check", "空を読む", 3);
  sa.pushStep(steps, "page:station_timeout_keep_search", "駅2残→検索へ", 4);
  sa.pushStep(steps, "page:ward_timeout_partial", "区1で確定", 5);
  sa.pushStep(steps, "dl:box_live_wait_grasp", "reset_empty_check", 6);
  for (let i = 0; i < 200; i++) sa.pushStep(steps, "dl:panel_text", "いま=取得" + i, 10 + i);
  ok("洪水でも reset_empty_check が残る", steps.some((s) => s.k === "reset_empty_check"));
  ok("洪水でも station_timeout_keep_search が残る", steps.some((s) => s.k === "page:station_timeout_keep_search"));
  ok("洪水でも ward_timeout_partial が残る", steps.some((s) => s.k === "page:ward_timeout_partial"));
  ok("上限は120", steps.length <= 120);
}

ok("bn", /id: "timeout_reset_empty_now"/.test(bn));
ok("層", /timeout_reset_empty_now:\s*"settle_empty"/.test(layer));
ok("最新ゲート", /timeout-reset-empty-now-v28371\.test\.js/.test(verify));
ok("取りこぼし型", /空確認のいまへ渡らず/.test(deep) && /検索ボタンまで行かなかった/.test(deep));
ok("決まりに 2.8.371", /2\.8\.371/.test(rules) && /settle→空確認のいまへ渡す/.test(rules));
ok("地図に 2.8.371", /2\.8\.371/.test(map));
ok("いま閉じ", /empty_soft_from_press/.test(closure));

if (fail) {
  console.log("FAIL " + fail);
  process.exit(1);
}
console.log("timeout-reset-empty-now-v28371.test OK");
