/**
 * 2.8.365: 印刷用PDFの機械的 click で factsheet 直開きしない
 */
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..", "..");
const dl = fs.readFileSync(path.join(root, "chrome-extension", "bulk-dl.js"), "utf8");
const bg = fs.readFileSync(path.join(root, "chrome-extension", "background.js"), "utf8");
const ub = fs.readFileSync(path.join(root, "chrome-extension", "underbar.js"), "utf8");
const bn = fs.readFileSync(path.join(root, "app", "lib", "ext-reflect-bottlenecks.ts"), "utf8");
const man = JSON.parse(fs.readFileSync(path.join(root, "chrome-extension", "manifest.json"), "utf8"));

let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  OK " + name);
  else {
    fail++;
    console.log("  NG " + name);
  }
}

console.log("■ factsheet-no-direct-nav-v28365");
ok("版 ≥2.8.365", /^2\.8\.(36[5-9]|3[7-9]\d|[4-9]\d{2})$/.test(man.version));
ok("_downloadFactsheetViaBg", /function _downloadFactsheetViaBg/.test(dl));
ok("www 揃え", /_normalizeRealproWww/.test(dl) && /realnetpro\.com(?=\\\/\|\$)/.test(dl) || /replace\(\/\^https\?:\\\/\\\/realnetpro/.test(dl));
ok("自動押しは DL API", /_isFactsheetHref\(href\)/.test(dl) && /_downloadFactsheetViaBg\(href, "auto_press"\)/.test(dl));
ok("isTrusted=false で preventDefault", /!ev\.isTrusted && _isFactsheetHref/.test(dl) && /ev\.preventDefault/.test(dl));
ok("bg も www 揃え＋factsheetのみ", /axlx-download-realpro-pdf/.test(bg) && /not_factsheet/.test(bg));
ok("正しくないアクセスは一覧へ", /factsheet_bad_access_bounce/.test(ub) && /正しくないアクセス/.test(ub));
ok("bottleneck", /factsheet_no_direct_nav/.test(bn));

console.log(fail ? "\nFAIL " + fail : "\nPASS");
process.exit(fail ? 1 : 0);
