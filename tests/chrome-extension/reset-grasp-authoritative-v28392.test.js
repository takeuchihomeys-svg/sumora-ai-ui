/**
 * 2.8.392: リセットの「押した把握」を正本にして、空フォームをまたリセットしない。
 *   本番（2026-12-28 自動2客テスト）: 1人目（松山）送付後のリセット・空確認は済んだのに、
 *   2人目（金太郎）の開始時にまたリセットが押され「リセット確認できず停止／空を確かめられず止めた」。
 *   原因: method=estate の URL は「空フォーム（リセット後）」と「結果ページ」の両方に付くのに、
 *   _realproResultsStillOnPage／_resetBeforeFillOnce が URL だけで「結果が残っている」と判断して
 *   リセットを押し直していた。空フォームは空判定を読んで「残りなし」とし、押し直しを止める。
 *   node tests/chrome-extension/reset-grasp-authoritative-v28392.test.js
 */
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "../..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const man = JSON.parse(read("chrome-extension/manifest.json"));
const bg = read("chrome-extension/background.js");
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

console.log("■ reset-grasp-authoritative-v28392");
ok("版 ≥2.8.392", /^2\.8\.(39[2-9]|[4-9]\d{2})$/.test(man.version));
ok("結果残り判定は空フォームを読む", /async function _realproResultsStillOnPage/.test(bg) && /results_still_probe/.test(bg) && /__axlxResetVerifyP\(\{ maxMs: 2500, cid: "" \}\)/.test(bg));
ok("建物詳細だけ空判定を飛ばす", /if \(!\/display=building\/i\.test\(_url\)\)/.test(bg));
ok("空フォームを残りと見ない", /_v && _v\.ok && _v\.empty\) _val = false/.test(bg));
ok("入力前リセットは建物詳細だけ空判定を飛ばす", /if \(\/display=building\/i\.test\(_urlPre\)\)/.test(bg));
ok("method=estate を一括で空判定飛ばしにしない", !/if \(\/method=estate\|display=building\/i\.test\(_urlPre\)\)/.test(bg));
ok("API前の「結果残り」判定は押した把握があれば読まない", /if \(!_prevResetOk\) \{/.test(bg));
ok("リセット後の再判定も押した把握があれば読まない", /if \(!_firstCustReset && !_prevResetOk\) \{/.test(bg));
ok("API直前に「いま」を出す判定（_dirtyApiPub）も押した把握があれば読まない", /var _dirtyApiPub = false;[\s\S]*?if \(!_prevResetOk\) \{[\s\S]*?_dirtyApiPub = await _realproResultsStillOnPage\(\)/.test(bg));
ok("API読み直し前の停止判定（_dirtyBeforeFetch）も押した把握があれば読まない", /!\(_bi === _startIndex && !_resume\) && !_prevResetOk\) \{[\s\S]*?_dirtyBeforeFetch = await _realproResultsStillOnPage\(\)/.test(bg));
ok("送付後ハンドオフ（_dirtyHandoff）もこの客の空確認済み（_resetCleared）なら読まない", /if \(!_resetCleared\) \{[\s\S]*?_dirtyHandoff = await _realproResultsStillOnPage\(\)/.test(bg));
ok("前客リセット済みの見送り取消は建物詳細だけ", /if \(\/display=building\/i\.test\(_urlForce\)\)/.test(bg));
ok("前客リセット済みの見送りを method=estate で取消さない", !/if \(\/method=estate\|display=building\/i\.test\(_urlForce\)\)/.test(bg));

{
  const steps = [];
  sa.pushStep(steps, "begin", "bulk", 1);
  sa.pushStep(steps, "reset_settled", "押して33秒待った→空を確認（完了）", 2);
  sa.pushStep(steps, "reset_before_fill", "見送り=前客のリセットが空と確かめ済み", 3);
  sa.pushStep(steps, "fill_done", "ok", 4);
  ok("空確認済みのあと reset_before_fill は見送りで残る", steps.some((s) => s.k === "reset_before_fill"));
}

ok("bn", /id: "reset_grasp_authoritative"/.test(bn));
ok("層", /reset_grasp_authoritative:\s*"handoff_next"/.test(layer));
ok("最新ゲート", /reset-grasp-authoritative-v28392\.test\.js/.test(verify));
ok("取りこぼし型", /空フォームを URL だけで結果ページと見てまたリセット/.test(deep));

if (fail) {
  console.log("FAIL " + fail);
  process.exit(1);
}
console.log("reset-grasp-authoritative-v28392.test OK");
