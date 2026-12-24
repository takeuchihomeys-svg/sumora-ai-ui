/**
 * 2.8.381 竹内さん（2026-12-23）「止めてリセットおしてもまだ中のこと残っていてリセットされずに条件のこっており
 *   検索されることがある／今のちゃんととまって、入れている拡張の条件もりせっとされるようにする」
 *   「リアプロのリセットは押さなくてよい。今入っているお客さんや町の条件たくさんをリセットして空にする」
 *   旧: 止めてリセットは拡張の印を消してページを読み直すだけ。入力の解除も fillRunning と押す列だけで、
 *   検索の保険タイマー・移った先で入力を続ける控え・今のお客さんと条件が残り、検索まで進み得た。
 */
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..", "..");
const read = (f) => fs.readFileSync(path.join(root, "chrome-extension", f), "utf8");
const bg = read("background.js");
const page = read("page-script.js");
const bulk = read("bulk-dl.js");
const popup = read("popup.js");
const audit = read("search-audit.js");

let failed = 0;
function ok(name, cond) {
  if (cond) console.log("  ✅ " + name);
  else { console.log("  ❌ " + name); failed++; }
}

console.log("■ 入力を止める");
ok("止めてリセットの解除で入力を止める印", /__axlxStopResetHalt = true/.test(page) && /stop_reset_halt/.test(page));
ok("検索の保険タイマーを消す", /stop_reset\|user_reset\|\^button\$/.test(page) && /__axSearchFallbackTimer/.test(page));
ok("検索の保険は止めたあと押さない", /if \(window\.__axlxStopResetHalt\) return;/.test(page));
ok("検索ボタンも止めたあと押さない", /search_block_stop_reset/.test(page));
ok("待ちの続きも止めたあと進まない", /if \(window\.__axlxStopResetHalt\) return; \/\/ ★ 2\.8\.381/.test(page));
ok("止めたあとは押しを全部止める", /if \(window\.__axlxStopResetHalt\) return false;/.test(page));
ok("止めた直後の入力は始めず、次の検索では止めの印を下ろす", /止めてリセットのあとなので入力を始めない/.test(page) && /sessionStorage\.removeItem\("axlx_stop_reset_halt"\)/.test(page));

console.log("■ 入れていた条件を空にする（リアプロのリセットは押さない）");
ok("止めてリセットはリアプロのリセットを押す関数を呼ばない", !/_stopResetFormRealpro/.test(bg) && !/await _stopResetFormRealpro/.test(bg));
ok("止めてリセットが入力を止め、一括を閉じてから入れていた条件を空にする", /await _stopResetHaltPages\(\)[\s\S]{0,200}await _bulkWipeLeftovers\(w, \{ closeAll: true \}\)[\s\S]{0,200}await _stopResetClearEntered\(/.test(bg));
ok("今のお客さんと条件を storage から消す", /STOP_RESET_CUSTOMER_KEYS/.test(bg) && /current_customer_conditions/.test(bg));
ok("枠とページの控え（移った先で続ける条件）も消す", /axlx_refill_after_nav/.test(page) && /axlx_refill_after_nav/.test(bulk));
ok("止めたあとの読み直しでは控えの入力を続けない", /axlx_stop_reset_halt/.test(page) && /Number\(j\.at\) <= _haltAt/.test(page));
ok("一覧の今のお客さんも空にする", /axlx-stop-reset-clear-customer/.test(bg) && /axlx-stop-reset-clear-customer/.test(popup) && /selectedCustomer = null/.test(popup));
ok("空でなければ clean にしない", /入れていた条件/.test(bg) && /formEmpty/.test(bg));
ok("枠は返事のあと読み直す", /setTimeout\(reload, 1200\)/.test(bulk));
ok("返事が無い時の読み直しは15秒", /setTimeout\(reload, 15000\)/.test(bulk));

console.log("■ 記録");
ok("KEEP_STEP に stop_reset_form", /\|stop_reset_form\|/.test(audit));

if (failed) { console.log("\n❌ " + failed + " 件失敗"); process.exit(1); }
console.log("\n✅ 全部通過");
