/**
 * 拡張「更新したら最新／ボトルネック残存」の鎖が切れないことを止める試験（2026-12-07）。
 *   竹内さん「ちゃんと最新になるように／抜けはないのか／仕組みとして」
 * 実行: node tests/chrome-extension/ext-reflect-chain-v28333.test.js
 */
"use strict";
var fs = require("fs");
var path = require("path");
var assert = require("assert");
var ROOT = path.join(__dirname, "../..");
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), "utf8"); }
function exists(rel) { return fs.existsSync(path.join(ROOT, rel)); }

var results = [];
function check(name, cond, detail) {
  if (cond) { results.push({ name: name, ok: true }); console.log("  ✓ " + name); }
  else { results.push({ name: name, ok: false }); console.log("  ✗ " + name + (detail ? " :: " + detail : "")); }
}

console.log("■ 1. 正本ファイルが揃っている");
check("ext-reflect-ready.ts", exists("scripts/ext-reflect-ready.ts"));
check("ext-release.ts", exists("scripts/ext-release.ts"));
check("ext-reflect-bottlenecks.ts", exists("app/lib/ext-reflect-bottlenecks.ts"));
check("deep-cause-checklist.ts", exists("app/lib/deep-cause-checklist.ts"));
check("change-premise.ts", exists("scripts/change-premise.ts"));

console.log("\n■ 2. 鎖の配線（抜けたら『更新したつもり』に戻る）");
var release = read("scripts/ext-release.ts");
var reflect = read("scripts/ext-reflect-ready.ts");
var premise = read("scripts/change-premise.ts");
var deep = read("app/lib/deep-cause-checklist.ts");
var claude = read("CLAUDE.md");
var rules = read(".cursor/rules/sumora-ai-ui.mdc");
check("ext-release が人の手で ext-reflect-ready を出す", /ext-reflect-ready\.ts/.test(release));
check("ext-release --attach 後に ⑪ で reflect-ready を回す", /■ ⑪|ext-reflect-ready\.ts/.test(release) && /--fix=/.test(release));
check("ext-release が improve-best（抜け発見）を出す", /ext-improve-best\.ts/.test(release));
check("ext-release の未コミット監視に reflect 鎖が入る", /ext-reflect-ready\.ts/.test(release) && /change-premise\.ts/.test(release));
check("ext-reflect-ready がボトルネック正本を使う", /ext-reflect-bottlenecks/.test(reflect) && /findMissingBottleneckFixes/.test(reflect));
check("change-premise に ⑦ 反映鎖がある", /⑦/.test(premise) && /ext-reflect-ready/.test(premise));
check("change-premise --check が reflect 鎖を止める", /reflectOk/.test(premise) && /releaseOk/.test(premise));
check("深く考える正本に反映鎖がある", /ext-reflect-ready\.ts/.test(deep) && /ext-release\.ts/.test(deep));
check("深く考える正本に抜け発見がある", /ext-improve-best/.test(deep));
check("CLAUDE.md 8c がある", /8c\.|改善したら拡張が最新/.test(claude));
check("Cursor ルールに再読込＝最新がある", /再読込＝最新|ext-reflect-ready/.test(rules));
check("抜け発見正本がある", fs.existsSync(path.join(ROOT, "app/lib/ext-gap-discover.ts")));
check("最善チェック道具がある", fs.existsSync(path.join(ROOT, "scripts/ext-improve-best.ts")));

console.log("\n■ 3. ボトルネック正本のパターンがコードに残っている");
var bnSrc = read("app/lib/ext-reflect-bottlenecks.ts");
check("正本に EXT_REFLECT_BOTTLENECKS がある", /EXT_REFLECT_BOTTLENECKS/.test(bnSrc));
check("正本に findMissingBottleneckFixes がある", /findMissingBottleneckFixes/.test(bnSrc));
var bg = read("chrome-extension/background.js");
var ps = read("chrome-extension/page-script.js");
var map = read("app/lib/loop-flow-map.ts");
var dl = read("chrome-extension/bulk-dl.js");
check("visAge／reset_press_hidden", /Math\.round\(visAge \/ 1000\)/.test(ps) && /reset_press_hidden/.test(ps));
check("reset_press_wait 枠", /_bulkWaitShow\("reset_press_wait"/.test(bg) && /reset_press_wait/.test(map) && /reset_press_wait/.test(dl));
check("建物ページは空とみなさない", /建物・物件ページのまま→空とみなさずリセットを押す/.test(bg));
check("hidden／not_search_form", /why: "tab_hidden"/.test(bg) && /why: "not_search_form"/.test(bg));
check("empty_check 20〜30秒", /_verifyMs = 20000 \+ Math\.floor\(Math\.random\(\) \* 10000\)/.test(bg));

console.log("\n■ 4. 版5か所が揃っている（再読込＝ディスクの前提）");
var ver = function (re, t) { var m = t.match(re); return m ? m[1] : ""; };
var vs = {
  manifest: ver(/"version":\s*"([\d.]+)"/, read("chrome-extension/manifest.json")),
  page: ver(/_AXLX_PAGE_VER\s*=\s*"([\d.]+)"/, read("chrome-extension/page-script.js")),
  itandi: ver(/_AXLX_ITANDI_PAGE_VER\s*=\s*"([\d.]+)"/, read("chrome-extension/itandi-page-script.js")),
  rules: ver(/AUTO_RULES_REVIEWED_UP_TO\s*=\s*"([\d.]+)"/, read("app/lib/auto-procedure-rules.ts")),
  itandiRules: ver(/ITANDI_RULES_REVIEWED_UP_TO\s*=\s*"([\d.]+)"/, read("app/lib/auto-itandi-rules.ts")),
};
check("5か所同じ版 " + (vs.manifest || "?"), Object.keys(vs).every(function (k) { return vs[k] === vs.manifest; }), JSON.stringify(vs));

var ng = results.filter(function (r) { return !r.ok; });
console.log("\n" + (results.length - ng.length) + " 通り / " + ng.length + " 落ち");
process.exit(ng.length ? 1 : 0);
