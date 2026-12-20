/**
 * 2026-12-07: 大阪駅の照合が「大阪上本町」「大阪狭山市」に広がらないこと
 */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const ROOT = path.resolve(__dirname, "../..");
const src = fs.readFileSync(path.join(ROOT, "chrome-extension/page-script.js"), "utf8");
const m = src.match(/function _stationNameMatch\(ptxt, clean\) \{[\s\S]*?\n  \}/);
assert.ok(m, "_stationNameMatch がある");
const fn = new Function("ptxt", "clean", m[0].replace(/^function _stationNameMatch\(ptxt, clean\) \{/, "").replace(/\n  \}$/, ""));
function match(a, b) { return fn(a, b); }

let n = 0;
function ok(name, cond) {
  assert.ok(cond, name);
  n++;
  console.log("  ✓ " + name);
}

console.log("\n■ 大阪駅の完全一致（前方一致しない）");
ok("大阪＝大阪", match("大阪", "大阪"));
ok("大阪駅＝大阪", match("大阪駅", "大阪"));
ok("大阪≠大阪上本町", !match("大阪上本町", "大阪"));
ok("大阪≠大阪狭山市", !match("大阪狭山市", "大阪"));
ok("大阪≠大阪梅田", !match("大阪梅田", "大阪"));
ok("大阪≠新大阪", !match("新大阪", "大阪"));
ok("本町＝本町", match("本町", "本町"));
ok("本町≠堺筋本町", !match("堺筋本町", "本町"));
ok("谷町9丁目＝谷町九丁目", match("谷町9丁目", "谷町九丁目"));
ok("四天王寺前夕陽ヶ丘＝四天王寺前夕陽ケ丘", match("四天王寺前夕陽ヶ丘", "四天王寺前夕陽ケ丘"));
ok("天満≠天満橋", !match("天満橋", "天満"));
ok("popup に括弧形の乗り換えなし", /LINE_HUB_PAREN_COMMUTE_RE/.test(fs.readFileSync(path.join(ROOT, "chrome-extension/popup.js"), "utf8")));

console.log("\n■ 読み替え（完全一致で当たらない時だけ・前方一致はしない）");
ok("我孫子＝あびこ", match("あびこ", "我孫子"));
ok("あびこ＝我孫子", match("我孫子", "あびこ"));
ok("我孫子駅＝あびこ", match("あびこ", "我孫子駅"));
ok("我孫子≠我孫子前", !match("我孫子前", "我孫子"));
ok("我孫子≠我孫子町", !match("我孫子町", "我孫子"));
ok("なんば＝難波", match("難波", "なんば"));

console.log("\nOK " + n + " checks\n");
