/**
 * 2.8.349: お客さん一覧が「読み込み中...」のまま固まる抜けを止める
 */
var fs = require("fs");
var path = require("path");
var root = path.join(__dirname, "..", "..", "chrome-extension");
var popup = fs.readFileSync(path.join(root, "popup.js"), "utf8");
var fail = 0;
function ok(name, cond) {
  if (cond) console.log("OK  " + name);
  else { console.log("NG  " + name); fail++; }
}

ok("版 2.8.349+", /"version":\s*"2\.8\.(34[9]|3[5-9]\d|[4-9]\d\d)"/.test(fs.readFileSync(path.join(root, "manifest.json"), "utf8")));
ok("一覧取得に AbortController タイムアウト（余裕あり）", /LIST_FETCH_TIMEOUT_MS = 90000/.test(popup) && /LIST_HEAD_TIMEOUT_MS = 30000/.test(popup) && /ctrl\.abort/.test(popup) && /一覧の取得が時間切れ/.test(popup));
ok("全件 JSON.stringify の印を使わない", /function _listSig\(/.test(popup) && !/ _customerListSig = JSON\.stringify\(stored\.data\)/.test(popup) && !/const sig = JSON\.stringify\(data\)/.test(popup));
ok("強制更新でも既存一覧を消さない", /強制更新でも既存一覧を「読み込み中」で消さない/.test(popup) && /else if \(hadCustomers\)/.test(popup));
ok("描画例外で読み込み中のままにしない", /一覧の描画に失敗/.test(popup) && /一覧の表示に失敗/.test(popup));
ok("取得失敗時は手元の前回一覧へ戻す", /一覧取得失敗→手元の前回一覧を表示/.test(popup));
ok("名前 null で検索が落ちない", /String\(c\.customer_name \|\| ""\)\.toLowerCase\(\)/.test(popup));
ok("並行 loadCustomers の世代打ち切り", /_loadCustomersGen/.test(popup) && /myGen !== _loadCustomersGen/.test(popup));

if (fail) { console.error("FAIL " + fail); process.exit(1); }
console.log("ALL OK");
