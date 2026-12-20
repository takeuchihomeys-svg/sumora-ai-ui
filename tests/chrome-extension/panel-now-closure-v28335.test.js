/**
 * 2.8.335 竹内さん「改善の際に抜けを把握できていなかった／ちゃんと把握して改善まで」
 *   本線1本で止めず、いまの書き手・潰し手・待ち表を機械点検する関所。
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..", "..");
const closurePath = path.join(root, "app/lib/panel-now-closure.ts");
const deep = fs.readFileSync(path.join(root, "app/lib/deep-cause-checklist.ts"), "utf8");
const premise = fs.readFileSync(path.join(root, "scripts/change-premise.ts"), "utf8");
const best = fs.readFileSync(path.join(root, "scripts/ext-improve-best.ts"), "utf8");
const bn = fs.readFileSync(path.join(root, "app/lib/ext-reflect-bottlenecks.ts"), "utf8");
const gap = fs.readFileSync(path.join(root, "app/lib/ext-gap-discover.ts"), "utf8");
const claude = fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8");
const bulkDl = fs.readFileSync(path.join(root, "chrome-extension/bulk-dl.js"), "utf8");
const graspJs = fs.readFileSync(path.join(root, "chrome-extension/bulk-panel-grasp.js"), "utf8");
const graspTs = fs.readFileSync(path.join(root, "app/lib/bulk-panel-grasp.ts"), "utf8");
const closureSrc = fs.readFileSync(closurePath, "utf8");

let failed = 0;
function ok(name, cond) {
  if (cond) console.log("  ✅ " + name);
  else {
    console.log("  ❌ " + name);
    failed++;
  }
}

console.log("■ panel-now-closure 関所 2.8.335");
ok("正本ファイルがある", fs.existsSync(closurePath));
ok("checkPanelNowClosure／書き手／待ち必須", /checkPanelNowClosure/.test(closureSrc) && /PANEL_NOW_WRITERS/.test(closureSrc) && /RESET_WAIT_IDS_NEED_NOW/.test(closureSrc));
ok("深く考える Q8", /いまの書き手・潰し手/.test(deep) && /n: 8/.test(deep));
ok("取りこぼし型に本線1本", /本線1か所（待ち同期など）だけ直して/.test(deep));
ok("change-premise が閉じて点検", /checkPanelNowClosure/.test(premise) && /renderPanelNowClosureGuide/.test(premise));
ok("improve-best ①b", /①b 枠のいま/.test(best) && /checkPanelNowClosure/.test(best));
ok("bottleneck panel_now_closure", /panel_now_closure/.test(bn));
ok("症状ウォッチャー panel_now_stuck", /panel_now_stuck_pressing/.test(gap));
ok("CLAUDE 8b に Q8", /いまの書き手・潰し手/.test(claude) && /panel-now-closure/.test(claude));

// 実行点検（正本スクリプト）
const { spawnSync } = require("child_process");
const r = spawnSync("npx", ["tsx", "scripts/check-panel-now-closure.ts"], {
  cwd: root,
  encoding: "utf8",
  shell: true,
});
const out = (r.stdout || "") + (r.stderr || "");
ok("checkPanelNowClosure が緑", r.status === 0 && /緑/.test(out));
if (r.status !== 0) console.log("    detail:", out.split(/\r?\n/).filter(Boolean).slice(-6).join(" / "));

ok("ディスク上の潰し禁止が無い", !/リセットで空を確かめ\s*\|\s*外している最中/.test(graspJs));
ok("ディスク上の押したあと除外がある", /リセットを押して\|落ち着\|空を確か/.test(graspJs) && /リセットを押して\|落ち着\|空を確か/.test(graspTs));
ok("empty→done_gap 同期がある", /_syncNowFromWaitId\("reset_done_gap"/.test(bulkDl));

if (failed) {
  console.log("FAIL " + failed);
  process.exit(1);
}
console.log("OK");
