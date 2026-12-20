/**
 * 2.8.367: 残っていた直押しもカーソル移動してから押す
 */
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..", "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const man = JSON.parse(read("chrome-extension/manifest.json"));
const pu = read("chrome-extension/pointer-ui.js");
const ps = read("chrome-extension/page-script.js");
const dl = read("chrome-extension/bulk-dl.js");
const itb = read("chrome-extension/itandi-bulk-dl.js");
const itc = read("chrome-extension/itandi-content.js");
const itp = read("chrome-extension/itandi-page-script.js");
const reins = read("chrome-extension/reins-page-script.js");
const reinsDl = read("chrome-extension/reins-bulk-dl.js");
const bn = read("app/lib/ext-reflect-bottlenecks.ts");
const layer = read("app/lib/layer-upstream-sweep.ts");

let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  OK " + name);
  else {
    fail++;
    console.log("  NG " + name);
  }
}

console.log("■ site-press-human-cursor-v28367");
ok("版 ≥2.8.367", /^2\.8\.(36[7-9]|3[7-9]\d|[4-9]\d{2})$/.test(man.version));
ok("pointer-ui に humanPress", /function humanPress\s*\(/.test(pu) && /humanPress: humanPress/.test(pu));
ok("詰まり回復は enqueueHumanClick", /詰まり回復のモーダル進みも/.test(ps) && /enqueueHumanClick\(actEl/.test(ps));
ok("住居検索は _humanPointerClick", /住居検索も他と同じくカーソル/.test(ps));
ok("押し直しはカーソル", /押し直しも直押しせず/.test(ps));
ok("並べ替え高→低は _humanPressEl", /高→低も _humanPressEl/.test(dl));
ok("ITANDI 一覧ヘルパー", /function _itHumanPress/.test(itb));
ok("ITANDI 次へは人が押す形", /P\.humanPress\(nextBtn/.test(itc) || /humanPress\(nextBtn/.test(itc));
ok("ITANDI 更新日も _humanClick", /更新日の欄もカーソルを動かしてから押す/.test(itp));
ok("レインズ _reinsPress", /function _reinsPress/.test(reins) && /await _reinsPress\(searchBtn\)/.test(reins));
ok("レインズ一覧も人が押す形", /function _reinsHumanPress/.test(reinsDl));
ok("bottleneck", /site_press_human_cursor/.test(bn));
ok("BOTTLENECK_LAYER", /site_press_human_cursor:\s*"during_press"/.test(layer));
ok("page 版", /_AXLX_PAGE_VER = "2\.8\.(36[7-9]|3[7-9]\d|[4-9]\d{2})"/.test(ps));
ok("itandi 版", /_AXLX_ITANDI_PAGE_VER = "2\.8\.(36[7-9]|3[7-9]\d|[4-9]\d{2})"/.test(itp));

console.log(fail ? "\nFAIL " + fail : "\nPASS");
process.exit(fail ? 1 : 0);
