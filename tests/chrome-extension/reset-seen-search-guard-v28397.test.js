/**
 * 2.8.397: リセットを押したら全部消える。見送るのは「最後のリセットより後に検索していない」時だけ。
 *   本番（2026-12-31 自動2客・優海2回目 #1815→#1816）: 優海の1回目で検索後に SW が落ち、送付後リセットが走らず
 *   優海自身の駅6・沿線5が残った。再開時に「前客（まさや）のリセット済み」だけを見て見送り、
 *   「前のお客さんの駅・沿線が残っている」と誤認して止まった（leftover_stuck 駅6・沿線5）。
 *   → 見送りは「最後のリセットより後に検索した印が無い」時だけ。検索印の方が新しければ見送らずリセットで空にする。
 *   あわせて、最終客の全希望が完了したらパネルに「一括N人 全員完了」を出す（竹内さん「全部完了したら分かるように」）。
 *   node tests/chrome-extension/reset-seen-search-guard-v28397.test.js
 */
"use strict";
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..", "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const man = JSON.parse(read("chrome-extension/manifest.json"));
const bg = read("chrome-extension/background.js");
const page = read("chrome-extension/page-script.js");
const itandi = read("chrome-extension/itandi-page-script.js");
const rules = read("app/lib/auto-procedure-rules.ts");
const itRules = read("app/lib/auto-itandi-rules.ts");
const graspTs = read("app/lib/bulk-panel-grasp.ts");
const graspJs = read("chrome-extension/bulk-panel-grasp.js");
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

console.log("■ reset-seen-search-guard-v28397");

ok("版 ≥2.8.397", /^2\.8\.(39[7-9]|[4-9]\d{2})$/.test(man.version));
ok("5か所同じ版", man.version === (page.match(/_AXLX_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (itandi.match(/_AXLX_ITANDI_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (rules.match(/AUTO_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]
  && man.version === (itRules.match(/ITANDI_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]);

// ── 変更1: 見送りは「最後のリセットより後に検索していない」時だけ ──
{
  const skip = bg.slice(bg.indexOf("var _prevOkFill = false;"), bg.indexOf("var _prevOkFill = false;") + 1500);
  ok("見送りはリセットと検索の時刻を比べる",
    /_lastResetAt397/.test(skip) && /_lastSearchAt397/.test(skip) && /self\._axlxLastPsReset/.test(skip) && /self\._axlxLastSearchDone/.test(skip));
  ok("リセットより後に検索した印があれば見送らずリセットで空にする",
    /if \(_lastSearchAt397 > _lastResetAt397\) \{/.test(skip) && /_skipPreFill = ""/.test(skip) && /リセット後に検索した印/.test(skip));
  ok("検索印が無ければ従来どおり見送る",
    /_skipPreFill = "前客のリセットが空と確かめ済み（そのまま入れる）"/.test(skip));
}

// ── 変更2: 最終客の全希望が完了したら「一括N人 全員完了」（2.8.398: 最後の客の印「一括完了」の時だけ） ──
{
  ok("TS に全員完了（一括完了の印の時だけ）", /一括" \+ total \+ "人 全員完了"/.test(graspTs) && /一括完了\/\.test\(move\)/.test(graspTs));
  ok("JS の写しに全員完了（一括完了の印の時だけ）", /一括" \+ total \+ "人 全員完了"/.test(graspJs) && /一括完了\/\.test\(move\)/.test(graspJs));
}

// ── 次から仕組みが見る（bn・層・最新ゲート・取りこぼし型）──
ok("bn に登録", /id: "reset_seen_search_guard"/.test(bn));
ok("層", /reset_seen_search_guard:\s*"handoff_next"/.test(layer));
ok("最新ゲート", /reset-seen-search-guard-v28397\.test\.js/.test(verify));
ok("取りこぼし型", /自分が入れた条件を前客の残りと誤認/.test(deep));

if (fail) {
  console.log("FAIL " + fail);
  process.exit(1);
}
console.log("reset-seen-search-guard-v28397.test OK");
