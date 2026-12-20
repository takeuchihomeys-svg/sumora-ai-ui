/**
 * 2.8.362: 空確認後→API handoff は1本の順（二重タイマー禁止）
 *   node tests/chrome-extension/api-handoff-one-chain-v28362.test.js
 */
const fs = require("fs");
const path = require("path");
function assert(c, m) { if (!c) throw new Error("FAIL: " + m); }
const root = path.join(__dirname, "../..");
const bulk = fs.readFileSync(path.join(root, "chrome-extension/bulk-dl.js"), "utf8");
const bg = fs.readFileSync(path.join(root, "chrome-extension/background.js"), "utf8");
const man = JSON.parse(fs.readFileSync(path.join(root, "chrome-extension/manifest.json"), "utf8"));

assert(man.version >= "2.8.362" || /^2\.8\.36[2-9]/.test(man.version), "manifest ≥2.8.362");
assert(/function _scheduleApiHandoffAfterEmpty\(/.test(bulk), "schedule 1本");
assert(/function _runApiHandoffOnce\(/.test(bulk), "run once");
assert(/function _beginApiHandoffCycle\(/.test(bulk), "begin cycle");
assert(/why: "api_handoff"/.test(bulk), "kick why=api_handoff");
assert(/_isApiHandoffKick/.test(bg), "bg 門が api_handoff");
assert(/path === "api"/.test(bulk), "昇格後も api なら kick");
assert(/_runApiHandoffOnce\("wait_end"\)/.test(bulk), "wait_end が本線");
assert(!/EMPTY_OK_API_KICK_MS = 25000[\s\S]{0,200}NOW_DONE_GAP_HARD_MS = 200000[\s\S]{0,400}function _advanceNowAfterDoneGap/.test(bulk) ||
  /function _scheduleApiHandoffAfterEmpty/.test(bulk), "統合後も schedule がある");
// 二重武装の呼び出しが empty 把握で並ばない（arm + early の2連を禁止）
const emptyBlock = bulk.match(/reset_check" && \(result === "empty"[\s\S]{0,600}else if \(what === "reset_check"/);
assert(emptyBlock, "empty 把握ブロック");
assert(!/_armNowDoneGapHard\([\s\S]{0,80}_armEmptyOkApiKickEarly/.test(emptyBlock[0]), "empty で early+hard 二重武装しない");

const bn = fs.readFileSync(path.join(root, "app/lib/ext-reflect-bottlenecks.ts"), "utf8");
assert(/id: "api_handoff_one_chain"/.test(bn), "bn");
const layer = fs.readFileSync(path.join(root, "app/lib/layer-upstream-sweep.ts"), "utf8");
assert(/api_handoff_one_chain:\s*"handoff_next"/.test(layer), "層");

console.log("api-handoff-one-chain-v28362.test OK");
