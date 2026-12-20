/**
 * 2.8.377 竹内さん（2026-12-20「APIを動かす時が重い」→「20秒の待ちを1つにまとめてよい」）:
 *   空確認後の20秒（reset_done_gap）が直前に済み、タブを読み直していなければ、読み直し後の20秒（api_reload_gap）を重ねない。
 *   最初のお客さん・タブの読み直し後・90秒を過ぎた時・ITANDI は今まで通り20秒。1回の done_gap は1回の入力にだけ使う。
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..", "..");
const bg = fs.readFileSync(path.join(root, "chrome-extension", "background.js"), "utf8");
const man = JSON.parse(fs.readFileSync(path.join(root, "chrome-extension", "manifest.json"), "utf8"));
const map = fs.readFileSync(path.join(root, "app/lib/loop-flow-map.ts"), "utf8");
const rules = fs.readFileSync(path.join(root, "app/lib/auto-procedure-rules.ts"), "utf8");

let failed = 0;
function ok(name, cond) {
  if (cond) console.log("  ✅ " + name);
  else {
    console.log("  ❌ " + name);
    failed++;
  }
}

console.log("■ api_reload_gap を reset_done_gap にまとめる 2.8.377");
ok("版 ≥2.8.377", /^2\.8\.(37[7-9]|3[89]\d|[4-9]\d{2})$/.test(man.version));

// --- 判定そのものを取り出して動かす ---
const start = bg.indexOf("var _doneGapEndedAt = 0;");
const fnAt = bg.indexOf("function _apiGapMergedIntoDoneGap(");
const endM = fnAt >= 0 ? /\r?\n\}\r?\n/.exec(bg.slice(fnAt)) : null;
const end = endM ? fnAt + endM.index + endM[0].length : -1;
ok("判定の関数がある", start >= 0 && fnAt > start && end > fnAt);
if (start >= 0 && fnAt > start && end > fnAt) {
  const src = bg.slice(start, end);
  const make = new Function(src + "\nreturn { set: function (d, r) { _doneGapEndedAt = d; _realproTabReloadedAt = r; }, run: _apiGapMergedIntoDoneGap };");
  const g = make();
  const T = 1_800_000_000_000;
  g.set(0, 0);
  ok("最初のお客さん（done_gap 無し）→まとめない＝20秒あける", g.run(T) === false);
  g.set(T - 5_000, 0);
  ok("done_gap が5秒前に済み・タブ読み直し無し→まとめる", g.run(T) === true);
  g.set(T - 91_000, 0);
  ok("done_gap から90秒を過ぎた（再開・やり直し）→まとめない", g.run(T) === false);
  g.set(T - 5_000, T - 2_000);
  ok("done_gap の後にタブを読み直した→まとめない", g.run(T) === false);
  g.set(T - 5_000, T - 30_000);
  ok("タブの読み直しが done_gap より前→まとめる", g.run(T) === true);
}

// --- 使う所 ---
ok("done_gap が済んだ時刻を残す（成功の時だけ）", /if \(rr && rr\.ok\) \{\s*await _gapBeforeNext\(customerId, auditRunId, "reset_done_gap", 20000\);\s*_doneGapEndedAt = Date\.now\(\);/.test(bg));
ok("タブを読み直した時刻を残す", /_auditStep\(runId, "tab_reload",[^\n]*\n\s*_realproTabReloadedAt = Date\.now\(\);/.test(bg));
const gapAt = bg.indexOf('"api_reload_gap", "空確認後の20秒');
const gapBlock = gapAt > 0 ? bg.slice(gapAt - 600, gapAt + 900) : "";
ok("リアプロだけまとめる（ITANDI は20秒のまま）", /site === "realnetpro" && _apiGapMergedIntoDoneGap\(\)/.test(gapBlock));
ok("まとめた時も監査に api_reload_gap を残す", gapAt > 0);
ok("まとめた時は枠の待ちを0秒で閉じる（いま＝入れるへ進む）", /_bulkWaitShow\("api_reload_gap", 0\)/.test(gapBlock));
ok("まとめない時は今まで通り20秒", /_gapBeforeNext\(customer && customer\.id, null, "api_reload_gap", 20000\)/.test(gapBlock));
ok("1回の done_gap は1回の入力だけ（使ったら消す）", /_gapBeforeNext\(customer && customer\.id, null, "api_reload_gap", 20000\);\s*\}\s*\/\/[^\n]*\n\s*_doneGapEndedAt = 0;/.test(gapBlock));
ok("読み直し失敗の時は消さない（同じ客のやり直しでも使える）", /if \(!_rlFailed\) \{[\s\S]*_doneGapEndedAt = 0;\s*\}/.test(gapBlock));

// --- 正本の文 ---
ok("地図 api_reload の補足にまとめる条件", /重ねずにすぐ入れる（API読み直しは画面を触らない・2\.8\.377/.test(map));
ok("決まりの文が地図と同じ向き", /api_reload_gap は重ねない（2\.8\.377）/.test(rules));

if (failed) {
  console.log("FAIL " + failed);
  process.exit(1);
}
console.log("OK");
