/**
 * 2.8.395: リセットで空にした後も URL に残る display=building（stale）で、前客リセット済みの見送りを取消さない。
 *   本番（2026-12-31 松原→優海 2客テスト・v2.8.394）:
 *   1人目（松原=masaya）送付後リセットで空を確認済みなのに、2人目（優海）の開始時に
 *   「見送り取消=建物詳細のまま→リセット必須」が出て、もう一度リセットを押していた（無駄に2回）。
 *   原因: display=building はリセット後も URL に残る stale な値なのに、
 *   見送り取消（_skipPreFill → 空）が「押した把握（前客リセット空確認済み）」まで取消していた。
 *   「この一括の最初の客はリセットしない」だけは前回の残りを直すため取消す（従来どおり）。
 *   node tests/chrome-extension/reset-skip-stale-building-v28395.test.js
 */
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "../..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const man = JSON.parse(read("chrome-extension/manifest.json"));
const bg = read("chrome-extension/background.js");
const bn = read("app/lib/ext-reflect-bottlenecks.ts");
const verify = read("app/lib/ext-latest-improve-verify.ts");

let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  OK " + name);
  else {
    fail++;
    console.log("  NG " + name);
  }
}

console.log("■ reset-skip-stale-building-v28395");
ok("版 ≥2.8.395", /^2\.8\.(39[5-9]|[4-9]\d{2})$/.test(man.version));
// 押した把握（リセット空確認済み）の見送りには、リセット確認済みの印を立てる
ok("見送りの印（_skipPreFillResetOk）がある", /var _skipPreFillResetOk = false/.test(bg));
ok("前客リセット済みの見送りに印を立てる", /前客のリセットが空と確かめ済み（そのまま入れる）";\s*_skipPreFillResetOk = true/.test(bg));
ok("この客リセット済み（第2希望）の見送りに印を立てる", /この客のリセットが空と確かめ済み（第2希望もそのまま入れる）";\s*_skipPreFillResetOk = true/.test(bg));
// 見送り取消は「押した把握が無い（最初の客）」だけ。リセット確認済みの見送りは display=building で取消さない
ok("見送り取消はリセット確認済みでない時だけ", /if \(_skipPreFill && !_skipPreFillResetOk\) \{/.test(bg));
ok("見送り取消の建物詳細判定は残る", /if \(\/display=building\/i\.test\(_urlForce\)\)/.test(bg));
ok("見送り取消の文言は建物詳細のみ", /見送り取消=建物詳細のまま→リセット必須/.test(bg));

// 正本（ボトルネック）と最新ゲートへの登録
ok("bn に登録", /reset_skip_stale_building/.test(bn));
ok("最新ゲートに登録", /reset-skip-stale-building-v28395\.test\.js/.test(verify));

if (fail) {
  console.log("FAIL " + fail);
  process.exit(1);
}
console.log("reset-skip-stale-building-v28395.test OK");
