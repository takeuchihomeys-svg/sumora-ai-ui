/**
 * 2.8.366: 一覧の押しを人が押す形に揃える（_humanPressEl／検索条件表示の人の間）
 */
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..", "..");
const dl = fs.readFileSync(path.join(root, "chrome-extension", "bulk-dl.js"), "utf8");
const ps = fs.readFileSync(path.join(root, "chrome-extension", "page-script.js"), "utf8");
const bn = fs.readFileSync(path.join(root, "app", "lib", "ext-reflect-bottlenecks.ts"), "utf8");
const layer = fs.readFileSync(path.join(root, "app", "lib", "layer-upstream-sweep.ts"), "utf8");
const man = JSON.parse(fs.readFileSync(path.join(root, "chrome-extension", "manifest.json"), "utf8"));

let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  OK " + name);
  else {
    fail++;
    console.log("  NG " + name);
  }
}

console.log("■ list-human-press-unify-v28366");
ok("版 ≥2.8.366", /^2\.8\.(36[6-9]|3[7-9]\d|[4-9]\d{2})$/.test(man.version));
ok("_humanPressEl 本体", /function _humanPressEl\s*\(/.test(dl));
ok("印刷用PDFが _humanPressEl", /function _pressPrintPdf[\s\S]*?_humanPressEl\(btn/.test(dl));
ok("自動の次へが _humanPressEl", /次へも _humanPressEl[\s\S]{0,800}_humanPressEl\(btn, function \(done\)[\s\S]{0,500}press_next/.test(dl));
ok("clickNextPageBtn が人が押す形", /clickNextPageBtn: 人が押す形/.test(dl) && /_humanPressEl\(el/.test(dl));
ok("並べ替え高→低が人が押す形", /高→低も _humanPressEl/.test(dl) || (/goHuman/.test(dl) && /たまにためらう/.test(dl)));
ok("検索条件表示は人の間（短間隔禁止）", /旧は 80〜180ms の機械的短間隔/.test(ps) && /_uiGapMin\(\)/.test(ps));
ok("bottleneck", /list_human_press_unify/.test(bn));
ok("BOTTLENECK_LAYER", /list_human_press_unify:\s*"during_press"/.test(layer));
ok("ためらい二重発火防止", /pressStarted/.test(dl) && /hesitate > driftMs/.test(dl));

console.log(fail ? "\nFAIL " + fail : "\nPASS");
process.exit(fail ? 1 : 0);
