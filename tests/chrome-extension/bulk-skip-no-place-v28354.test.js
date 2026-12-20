/**
 * 2.8.354 竹内さん「地域や駅が指定していないお客さん（Riki）は一括では省いて次へ」
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..", "..");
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

console.log("■ bulk skip no place 2.8.354");
ok("版 ≥2.8.354", /^2\.8\.(35[4-9]|3[6-9]\d|[4-9]\d{2})$/.test(man.version));
ok("判定関数", /function _bulkCustomerHasSearchablePlace\(/.test(bg));
ok("非地名フィルタ", /function _tokenLooksLikeNonPlace\(/.test(bg) && /入居\|即入\|急ぎ/.test(bg));
ok("手動一括で飛ばす", /bulk_skip_no_place/.test(bg) && /地域・駅の指定なし → この客は飛ばして次へ/.test(bg));
ok("バッチレーンでも飛ばす", /why: "no_place"/.test(bg));
ok("入力直前の安全網", /AXLX_NO_PLACE/.test(bg));
ok("意図スキップは知らせない", /_intentionalSkip/.test(bg));
ok("bottleneck", /bulk_skip_no_place/.test(bn));

// 純関数として抜き出して Riki 型を確かめる
const extract = bg.match(/function _tokenLooksLikeNonPlace[\s\S]*?function _bulkCustomerHasSearchablePlace[\s\S]*?\n\}/);
ok("関数抽出", !!extract);
if (extract) {
  const sandbox = { console };
  vm.createContext(sandbox);
  vm.runInContext(extract[0] + "; this._bulkCustomerHasSearchablePlace = _bulkCustomerHasSearchablePlace; this._tokenLooksLikeNonPlace = _tokenLooksLikeNonPlace;", sandbox);
  const has = sandbox._bulkCustomerHasSearchablePlace;
  ok("Riki型（空）→なし", has({ customer_name: "Riki", desired_area: "", rent_max: 150000 }) === false);
  ok("入居時期・急ぎだけ→なし", has({ desired_area: "入居時期・急ぎ" }) === false);
  ok("梅田駅あり→あり", has({ desired_area: "梅田", stations: ["梅田"] }) === true);
  ok("大阪市西区→あり", has({ desired_area: "大阪市西区" }) === true);
  ok("stationsだけ→あり", has({ stations: ["難波"] }) === true);
}

if (failed) {
  console.log("FAIL " + failed);
  process.exit(1);
}
console.log("OK");
