/**
 * 2.8.361→362: 空確認後→次客API（統合後も25秒保険・bg門は残す）
 *   node tests/chrome-extension/empty-ok-api-kick-v28361.test.js
 */
const fs = require("fs");
const path = require("path");
function assert(c, m) { if (!c) throw new Error("FAIL: " + m); }
const root = path.join(__dirname, "../..");
const bulk = fs.readFileSync(path.join(root, "chrome-extension/bulk-dl.js"), "utf8");
const bg = fs.readFileSync(path.join(root, "chrome-extension/background.js"), "utf8");
const man = JSON.parse(fs.readFileSync(path.join(root, "chrome-extension/manifest.json"), "utf8"));

assert(man.version >= "2.8.361" || /^2\.8\.36[1-9]/.test(man.version), "manifest ≥2.8.361");
assert(/function _armEmptyOkApiKickEarly\(/.test(bulk), "空確認後キック互換");
assert(/EMPTY_OK_API_KICK_MS = API_HANDOFF_AFTER_EMPTY_MS|EMPTY_OK_API_KICK_MS = 25000/.test(bulk), "25秒");
assert(/empty_ok_api_kick_early/.test(bulk), "早期キック印");
assert(/why: "api_handoff"/.test(bulk), "kick why=api_handoff（362で一本化）");
assert(/api_handoff|empty_ok_early/.test(bg), "bg が handoff を通す");
assert(/emptyConfirmed \? 25000 : 60000/.test(bg), "空確認済みは25秒門");
assert(/function _scheduleApiHandoffAfterEmpty/.test(bulk), "1本の schedule");

const bn = fs.readFileSync(path.join(root, "app/lib/ext-reflect-bottlenecks.ts"), "utf8");
assert(/id: "empty_ok_api_kick_early"/.test(bn), "bn");
const layer = fs.readFileSync(path.join(root, "app/lib/layer-upstream-sweep.ts"), "utf8");
assert(/empty_ok_api_kick_early:\s*"handoff_next"/.test(layer), "層");

console.log("empty-ok-api-kick-v28361.test OK");
