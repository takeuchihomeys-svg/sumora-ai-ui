/**
 * 2.8.377 竹内さん（2026-12-20「拡張ツールの重さ」「全部のお客さん表示されるのをクロード側で直している」）:
 *   1人を探すために全員分（454人・2.55MB・約4秒）を読まない。?id= で1人だけ取る（一覧が絞られても見失わない）。
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..", "..");
const read = (f) => fs.readFileSync(path.join(root, "chrome-extension", f), "utf8");
const bg = read("background.js");
const itandi = read("itandi-content.js");
const reins = read("reins-content.js");

let failed = 0;
function ok(name, cond) {
  if (cond) console.log("  ✅ " + name);
  else {
    console.log("  ❌ " + name);
    failed++;
  }
}

const FULL_GET = /fetch\("https:\/\/sumora-ai-ui\.vercel\.app\/api\/property-customers", \{ cache: "no-store" \}\)/;
// 2.8.378: 裏（background）は秒を残す _timedFetch("customer_id", …) で包んだ
const BY_ID = (v) => new RegExp('(?:fetch\\(|_timedFetch\\("customer_id", )"https://sumora-ai-ui\\.vercel\\.app/api/property-customers\\?id=" \\+ encodeURIComponent\\(String\\(' + v + '\\)\\), \\{ cache: "no-store" \\}\\)');

console.log("■ 1人を探すのに全員分を読まない 2.8.377");
const fetchOne = bg.slice(bg.indexOf('msg.type === "axlx-fetch-customer"'), bg.indexOf('msg.type === "axlx-fetch-customer"') + 800);
ok("裏の axlx-fetch-customer は ?id= で1人", BY_ID("msg\\.customerId").test(fetchOne) && !FULL_GET.test(fetchOne));
ok("ITANDI の画面（sumora_cid）は ?id= で1人", BY_ID("_cid").test(itandi) && !FULL_GET.test(itandi));
ok("レインズの画面（sumora_cid）は ?id= で1人", BY_ID("_cid").test(reins) && !FULL_GET.test(reins));
ok("?id= の返す配列から同じ id を探す（形は全員分と同じ）", /Array\.isArray\(list\)\s*\?\s*list\.find\(function \(x\) \{ return String\(x\.id\) === String\(_cid\); \}\)/.test(itandi) && /Array\.isArray\(list\)\s*\?\s*list\.find\(function \(x\) \{ return String\(x\.id\) === String\(_cid\); \}\)/.test(reins));

if (failed) {
  console.log("FAIL " + failed);
  process.exit(1);
}
console.log("OK");
