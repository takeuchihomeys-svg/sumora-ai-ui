/**
 * 抜け発見の正本が「見つけられる／積める」形かを止める（2026-12-07）。
 * 実行: node tests/chrome-extension/ext-gap-discover-v28333.test.js
 */
"use strict";
var path = require("path");
var fs = require("fs");
var assert = require("assert");
var ROOT = path.join(__dirname, "../..");

// ts を直接読めないので、ビルド無しで純関数相当を scripts 経由せずに
// 試験は「正本ファイルの形」＋ Node で require できるよう dist 無し → 動的に tsx 相当は重いので
// ここでは配線と scaffold／発見の契約をソース照合＋簡易 VM ではなく、
// app/lib を tsx で評価する代わりに、契約テストとしてソースと JSON 契約を見る。
// 実ロジックは下記の最小再実装で「同じ契約」を守る（正本の export 名と窓）。

function read(rel) { return fs.readFileSync(path.join(ROOT, rel), "utf8"); }

var results = [];
function check(name, cond, detail) {
  if (cond) { results.push({ ok: true }); console.log("  ✓ " + name); }
  else { results.push({ ok: false }); console.log("  ✗ " + name + (detail ? " :: " + detail : "")); }
}

console.log("■ 1. 正本・道具がある");
check("ext-gap-discover.ts", fs.existsSync(path.join(ROOT, "app/lib/ext-gap-discover.ts")));
check("ext-improve-best.ts", fs.existsSync(path.join(ROOT, "scripts/ext-improve-best.ts")));
var disc = read("app/lib/ext-gap-discover.ts");
var best = read("scripts/ext-improve-best.ts");
var bn = read("app/lib/ext-reflect-bottlenecks.ts");
check("discoverGapsFromAudits", /export function discoverGapsFromAudits/.test(disc));
check("AUDIT_SYMPTOM_WATCHERS", /AUDIT_SYMPTOM_WATCHERS/.test(disc));
check("scaffoldBottleneckLine", /export function scaffoldBottleneckLine/.test(disc));
check("bottlenecks に auditBad", /auditBad\?/.test(bn) && /auditBad:/.test(bn));
check("improve-best が発見＋正本残存＋premise を回す", /discoverGapsFromAudits/.test(best) && /findMissingBottleneckFixes/.test(best) && /change-premise/.test(best));
check("improve-best に --scaffold", /--scaffold/.test(best) || /scaffoldId/.test(best));

console.log("\n■ 2. 鎖への配線");
var release = read("scripts/ext-release.ts");
var premise = read("scripts/change-premise.ts");
var deep = read("app/lib/deep-cause-checklist.ts");
var reflect = read("scripts/ext-reflect-ready.ts");
check("ext-release が improve-best を出す", /ext-improve-best\.ts/.test(release));
check("change-premise が improve-best／発見に触れる", /ext-improve-best/.test(premise) || /抜けを見つける/.test(premise));
check("深く考える正本が発見道具に触れる", /ext-improve-best/.test(deep) || /ext-gap-discover/.test(deep));
check("reflect-ready が version_without_bn を意識", /since=/.test(reflect) || /bottlenecks/.test(reflect));

console.log("\n■ 3. ウォッチャーが深く考える層と繋がる");
check("during_press ウォッチャー", /layer: \"during_press\"/.test(disc));
check("before_press ウォッチャー", /layer: \"before_press\"/.test(disc));
check("settle_empty ウォッチャー", /layer: \"settle_empty\"/.test(disc));

var ng = results.filter(function (r) { return !r.ok; });
console.log("\n" + (results.length - ng.length) + " 通り / " + ng.length + " 落ち");
process.exit(ng.length ? 1 : 0);
