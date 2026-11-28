// 2.8.329: 読み込みの帳簿（dl:load・dl:load_sum）が正しく付いているかを構造で見る。
// 竹内さん「同じのが大量に入って固まっていないか」を数字で確かめるための計測。動きは変えない。
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..", "..");
const bulk = fs.readFileSync(path.join(root, "chrome-extension", "bulk-dl.js"), "utf8");
const audit = fs.readFileSync(path.join(root, "chrome-extension", "search-audit.js"), "utf8");
const report = fs.readFileSync(path.join(root, "scripts", "load-report.ts"), "utf8");

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log("  ✓ " + name); }
  else { fail++; console.log("  ✗ " + name + (extra ? "  :: " + extra : "")); }
};

console.log("■ 1. 読み込みの1回ごとの記録（dl:load）");
ok("帳簿の仕組み（_axlxLoadLedger）がある", /function _axlxLoadLedger\(\)/.test(bulk) || /_axlxLoadLedger\(\) \{/.test(bulk) || bulk.includes("_axlxLoadLedger"));
ok("読み込みの種類を performance の navigation.type から取る", /getEntriesByType\("navigation"\)/.test(bulk) && /nav\.type/.test(bulk));
ok("押した・読み直し・戻るの種類を分ける", /navigate: "押した"/.test(bulk) || (/navigate/.test(bulk) && /reload/.test(bulk) && /back_forward/.test(bulk)));
ok("同じ住所を30秒以内に再読込を印す", /30秒内に再読込/.test(bulk) && /gapS < 30/.test(bulk));
ok("印は dl:load として送る（_liveDlStep）", /_liveDlStep\("load", /.test(bulk));
ok("数は sessionStorage に置く（読み直しをまたぐ）", /sessionStorage\.setItem\(KEY/.test(bulk) && /axlx_load_ledger/.test(bulk));

console.log("■ 2. 客ごとの集計（dl:load_sum）");
ok("集計は window.__axlxLoadSum として出す", /window\.__axlxLoadSum = function/.test(bulk));
ok("集計の印は dl:load_sum", /_liveDlStep\("load_sum", /.test(bulk));
ok("客の完了（次の客への受け渡しの後）で集計を呼ぶ", /_stampSeriesToNextCustomer\(why \|\| "send_batch_done"\); \} catch \(_\) \{\}\s*try \{ if \(window\.__axlxLoadSum\)/.test(bulk));
ok("集計のあと数を0に戻す（次の客は0から）", /s2\.cnt = \{ navigate: 0, reload: 0, back_forward: 0, other: 0 \}/.test(bulk));

console.log("■ 3. 点検に残す（間引きで消えない）");
ok("KEEP_STEP に dl:load", /var KEEP_STEP = \/\^\([^\n]*dl:load\|/.test(audit));
ok("KEEP_STEP に dl:load_sum", /var KEEP_STEP = \/\^\([^\n]*dl:load_sum\|/.test(audit));

console.log("■ 4. 集計スクリプト（load-report.ts）");
ok("search_audits を期間と件数で小分けに読む", /\.gte\("created_at", since\)/.test(report) && /\.limit\(limit\)/.test(report));
ok("件数の上限がある（既定200・最大1000）", /Math.min\(1000/.test(report));
ok("営業時間の注意を書いてある", /営業時間/.test(report));
ok("dl:load と dl:load_sum と tab_reload を読む", report.includes('"dl:load"') && report.includes('"dl:load_sum"') && report.includes('"tab_reload"'));

console.log("■ 5. 悪い入力を止める（記録の付け忘れ）");
{
  const bad = bulk.replace(/try \{ if \(window\.__axlxLoadSum\) window\.__axlxLoadSum\(why \|\| "send_batch_done"\); \} catch \(_\) \{\}/, "");
  ok("集計の呼び出しを外したら赤になる（この試験が本当に見ている）", bad !== bulk && !/function _sendBatchDone\([\s\S]{0,400}__axlxLoadSum/.test(bad));
}

console.log("");
console.log("結果: " + pass + " 合格 / " + fail + " 不合格");
if (fail) process.exit(1);

