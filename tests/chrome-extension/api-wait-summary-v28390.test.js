/**
 * 2.8.390: 自動の点検の回の外でも、API の失敗・遅さを数えて1行にする。
 * 見る物: 空なら送らない／全部成功なら送らない／同じ API の失敗が続く／800字を超えない／お客様の名前が入らない。
 * 悪い入力の自己点検: 名前らしい文字列を混ぜたら外れる。
 * node tests/chrome-extension/api-wait-summary-v28390.test.js
 */
const fs = require("fs");
const path = require("path");
const S = require("../../chrome-extension/api-wait-summary.js");

const root = path.join(__dirname, "../..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const bg = read("chrome-extension/background.js");
const man = JSON.parse(read("chrome-extension/manifest.json"));
const page = read("chrome-extension/page-script.js");
const itandi = read("chrome-extension/itandi-page-script.js");
const rules = read("app/lib/auto-procedure-rules.ts");
const itRules = read("app/lib/auto-itandi-rules.ts");

let failed = 0;
function ok(name, cond, extra) {
  if (cond) console.log("  ✅ " + name);
  else {
    console.log("  ❌ " + name + (extra == null ? "" : " " + String(extra).slice(0, 180)));
    failed++;
  }
}

console.log("■ api-wait-summary-v28390");
ok("版は 2.8.390 以降", man.version >= "2.8.390", man.version);
ok("5か所同じ版", man.version === (page.match(/_AXLX_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (itandi.match(/_AXLX_ITANDI_PAGE_VER = "([^"]+)"/) || [])[1]
  && man.version === (rules.match(/AUTO_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]
  && man.version === (itRules.match(/ITANDI_RULES_REVIEWED_UP_TO = "([^"]+)"/) || [])[1]);

ok("background が要約の純関数を読む", /import "\.\/api-wait-summary\.js"/.test(bg));
ok("心拍は _timedFetch snap", /_timedFetch\("snap"/.test(bg));
ok("心拍の失敗は毎回 console.warn しない", !/\[snap\] poll error \(transient\)/.test(bg));
ok("3回続けて失敗したら5分あける", /_snapFailStreak >= 3/.test(bg) && /_snapSetPeriod\(5\)/.test(bg));
ok("通ったら1分に戻す", /periodInMinutes: 1/.test(bg));
ok("feedback へ [api] を送る", /chrome-extension-feedback/.test(bg) && /\[api\]/.test(read("chrome-extension/api-wait-summary.js")));
ok("SW の誤りを数える", /unhandledrejection/.test(bg) && /noteError/.test(bg));

console.log("\n■ 純関数");
const empty = S.emptyState();
ok("空なら送らない", S.buildLine(empty, { ver: "2.8.390" }) == null);

const allOk = S.emptyState();
S.noteApi(allOk, "customers", 180, "ok");
S.noteApi(allOk, "snap", 200, "ok");
S.noteApi(allOk, "pending", 90, "ok");
ok("全部成功で遅くなければ送らない", S.buildLine(allOk, { ver: "2.8.390", site: "realpro" }) == null);

const slowOk = S.emptyState();
S.noteApi(slowOk, "customers", 2500, "ok");
const slowLine = S.buildLine(slowOk, { ver: "2.8.390", site: "realpro", windowMin: 10 });
ok("遅い成功だけでも送る", !!slowLine && /遅い1/.test(slowLine) && /customers/.test(slowLine), slowLine);

const rpt = S.emptyState();
S.noteApi(rpt, "snap", 8001, "timeout");
S.noteApi(rpt, "snap", 8002, "timeout");
S.noteApi(rpt, "snap", 8003, "timeout");
S.noteApi(rpt, "customers", 180, "ok");
S.noteApi(rpt, "customers", 8012, "http_504");
S.noteApi(rpt, "customers", 7900, "http_504");
S.noteError(rpt, "Failed to fetch");
S.noteError(rpt, "Failed to fetch");
const rptLine = S.buildLine(rpt, { ver: "2.8.390", site: "realpro", windowMin: 10 });
ok("同じ API の失敗が続く", !!rptLine && /snap 呼び3/.test(rptLine) && /timeout×3/.test(rptLine), rptLine);
ok("http の番号ごとに数える", !!rptLine && /http_504×2/.test(rptLine), rptLine);
ok("誤りの頭を数える", !!rptLine && /Failed to fetch"×2/.test(rptLine), rptLine);
ok("例の頭", !!rptLine && rptLine.indexOf("[api] v2.8.390 realpro 10分") === 0, rptLine);

const long = S.emptyState();
for (let i = 0; i < 40; i++) {
  S.noteApi(long, "api" + i, 9000, "timeout");
  S.noteError(long, "Error number " + i + " happened while waiting");
}
const longLine = S.buildLine(long, { ver: "2.8.390", site: "itandi", windowMin: 10 });
ok("800字を超えない", !!longLine && longLine.length <= 800, longLine && longLine.length);

const named = S.emptyState();
S.noteApi(named, "山田太郎", 4000, "error");
S.noteApi(named, "customers", 100, "ok");
S.noteError(named, "お客様 山田太郎 様の条件");
S.noteError(named, "住所 大阪市北区梅田1丁目");
S.noteError(named, "https://www.realnetpro.com/main.php?method=estate&city=大阪");
const namedLine = S.buildLine(named, { ver: "2.8.390", site: "realpro" });
ok("お客様の名前が入らない", !!namedLine && namedLine.indexOf("山田") < 0 && namedLine.indexOf("大阪") < 0 && namedLine.indexOf("梅田") < 0, namedLine);
ok("URL の検索条件が入らない", !!namedLine && !/https?:/i.test(namedLine) && namedLine.indexOf("?") < 0 && namedLine.indexOf("method=estate") < 0, namedLine);
ok("名前らしい API 名は other", S.safeApiName("山田太郎") === "other");

const chk = S.selfCheck();
ok("自己点検が通る", !!(chk && chk.ok), chk && chk.why);
ok("自己点検の行にも名前が無い", !!(chk && chk.line && chk.line.indexOf("山田") < 0 && chk.line.indexOf("大阪") < 0));

console.log("\n" + (failed ? "✗ " + failed + " 失敗" : "✓ 全部通過"));
process.exit(failed ? 1 : 0);
