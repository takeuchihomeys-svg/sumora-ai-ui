/**
 * 2.8.360: 0件終了→リセットを押す最中／空確認無しで API へ進まない
 *   node tests/chrome-extension/zero-to-reset-press-v28360.test.js
 *
 * 竹内さん「0件と次客は分かっているのにリセット把握が無く詰まる」
 */
const fs = require("fs");
const path = require("path");
function assert(c, m) { if (!c) throw new Error("FAIL: " + m); }
const root = path.join(__dirname, "../..");
const bulk = fs.readFileSync(path.join(root, "chrome-extension/bulk-dl.js"), "utf8");
const man = JSON.parse(fs.readFileSync(path.join(root, "chrome-extension/manifest.json"), "utf8"));

assert(/^2\.8\.(36\d|[4-9]\d{2})$/.test(man.version) || man.version >= "2.8.360", "manifest ≥2.8.360");
assert(/zero→reset_press/.test(bulk), "0件→リセット押す印");
assert(/function _graspZeroDone\(/.test(bulk) && /リセットを押す最中/.test(bulk), "0件後いま＝リセットを押す最中");
assert(/_markCustomerDoneForReset\(why \|\| "skip_done"\)/.test(bulk), "skip完了でもリセット把握");
assert(/api_gate_block_no_empty/.test(bulk), "空確認門");
assert(/why !== "api_start"/.test(bulk), "wait_end も空確認必須（hard_200 だけではない）");
// 悪い入力: 文言「空確認後」だけで通す門に戻ったら赤
const softOnly = bulk.replace(
  /if \(why !== "api_start"\) \{[\s\S]*?_liveDlStep\("api_gate_block_no_empty"[\s\S]*?return false;\s*\}/,
  "if (false) { return false; }"
);
assert(!/why !== "api_start"[\s\S]{0,200}api_gate_block_no_empty/.test(softOnly), "門を潰すと試験が検知");

const bn = fs.readFileSync(path.join(root, "app/lib/ext-reflect-bottlenecks.ts"), "utf8");
assert(/id: "zero_to_reset_press_grasp"/.test(bn), "bn がある");
const layer = fs.readFileSync(path.join(root, "app/lib/layer-upstream-sweep.ts"), "utf8");
assert(/zero_to_reset_press_grasp:\s*"handoff_next"/.test(layer), "層登録");

console.log("zero-to-reset-press-v28360.test OK");
