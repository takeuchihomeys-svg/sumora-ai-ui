/**
 * 2.8.352 竹内さん「一括2人目でAPI入れなおすとこで止まってしまう／いまちゃんとAPI入れる把握」
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..", "..");
const dl = fs.readFileSync(path.join(root, "chrome-extension", "bulk-dl.js"), "utf8");
const bg = fs.readFileSync(path.join(root, "chrome-extension", "background.js"), "utf8");
const man = JSON.parse(fs.readFileSync(path.join(root, "chrome-extension", "manifest.json"), "utf8"));
const bn = fs.readFileSync(path.join(root, "app/lib/ext-reflect-bottlenecks.ts"), "utf8");

let failed = 0;
function ok(name, cond) {
  if (cond) console.log("  ✅ " + name);
  else {
    console.log("  ❌ " + name);
    failed++;
  }
}

console.log("■ bulk 2人目 API handoff 2.8.352");
ok("版 ≥2.8.352", /^2\.8\.(35[2-9]|3[6-9]\d|[4-9]\d{2})$/.test(man.version));
ok("次客昇格", /function _promoteNextCustomerForApiReload\(/.test(dl));
ok("進出時に昇格", /_promoteNextCustomerForApiReload\(\)/.test(dl) && /_advanceNowAfterDoneGap/.test(dl));
ok("硬保険の再武装しない", /now_done_gap_hard_keep/.test(dl) && /既に武装済みならゼロから数え直さない/.test(dl));
ok("空確認軟同期で硬保険武装", /_armNowDoneGapHard\("empty_soft_ok"\)/.test(dl));
ok("空確認把握で硬保険武装", /_armNowDoneGapHard\(result === "empty_by_press"/.test(dl));
ok("post_send中でも硬保険kick（60秒〜・2.8.358）", /done_gap_hard_kick/.test(bg) && (/phaseAge >= needAge/.test(bg) || /phaseAge >= 60000/.test(bg)) && /25000 : 60000/.test(bg));
ok("kick拒否は alive_wait（再試行用）", /alive_wait/.test(bg));
ok("硬保険kick再試行", /function _kickDoneGapHard/.test(dl) && (/done_gap_hard_kick_res/.test(dl) || /api_handoff_kick_res/.test(dl)));
ok("停止時にAPI把握を消す", /リセット確認できず停止/.test(bg));
ok("実API直前で currentAction=API（客間待ちと混ぜない・2.8.364）", /currentAction:\s*"条件をAPIから読み直している最中"/.test(bg) && /publish_api_reload/.test(bg));
ok("送付後に次客API把握", /next_customer_api_grasp/.test(bg));
ok("API読込で把握を載せ直す", /条件をAPIから読み直している最中/.test(bg) && /_refreshCustomerBeforeSearch/.test(bg));
ok("bottleneck bulk_2nd_api_handoff", /bulk_2nd_api_handoff/.test(bn));
ok("bottleneck api_reload_after_reset_kick_retry", /api_reload_after_reset_kick_retry/.test(bn));

if (failed) {
  console.log("FAIL " + failed);
  process.exit(1);
}
console.log("OK");
