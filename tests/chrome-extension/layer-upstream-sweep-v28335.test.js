/**
 * 2.8.335 竹内さん「ボトルネックとなる前までの部分も見つけて改善／細部にこだわって仕組み化」
 */
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.join(__dirname, "..", "..");
const up = fs.readFileSync(path.join(root, "app/lib/layer-upstream-sweep.ts"), "utf8");
const deep = fs.readFileSync(path.join(root, "app/lib/deep-cause-checklist.ts"), "utf8");
const premise = fs.readFileSync(path.join(root, "scripts/change-premise.ts"), "utf8");
const best = fs.readFileSync(path.join(root, "scripts/ext-improve-best.ts"), "utf8");
const bn = fs.readFileSync(path.join(root, "app/lib/ext-reflect-bottlenecks.ts"), "utf8");
const claude = fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8");

let failed = 0;
function ok(name, cond) {
  if (cond) console.log("  ✅ " + name);
  else {
    console.log("  ❌ " + name);
    failed++;
  }
}

console.log("■ layer-upstream-sweep 関所 2.8.335");
ok("正本がある", /planUpstreamSweep/.test(up) && /checkUpstreamBottlenecksInCode/.test(up) && /BOTTLENECK_LAYER/.test(up));
ok("layersUpTo／前まで", /layersUpTo/.test(up) && /ボトルネックとなる前まで/.test(up));
ok("深く考える Q9", /n: 9/.test(deep) && /ボトルネックとなる前まで/.test(deep));
ok("取りこぼし型", /症状層だけ直して、ボトルネックとなる前まで/.test(deep));
ok("change-premise 配線", /renderUpstreamSweepGuide/.test(premise) && /checkUpstreamBottlenecksInCode/.test(premise));
ok("improve-best ①c／②b", /①c/.test(best) && /②b/.test(best) && /planUpstreamFromSignalLayers/.test(best));
ok("bn layer_upstream_sweep", /layer_upstream_sweep/.test(bn));
ok("CLAUDE に前段", /前まで/.test(claude) && /layer-upstream-sweep|上流/.test(claude));

// settle_empty の前に before_press と during_press が入る
ok("settle_empty の前に押す前・押す最中", /before_press[\s\S]*during_press/.test(up) || /LAYER_ORDER/.test(up));

const r = spawnSync("npx", ["tsx", "scripts/check-layer-upstream-sweep.ts", "--layer=settle_empty"], {
  cwd: root,
  encoding: "utf8",
  shell: true,
});
ok("check-layer-upstream-sweep 緑", r.status === 0 && /緑/.test(r.stdout || ""));
if (r.status !== 0) console.log("    detail:", ((r.stdout || "") + (r.stderr || "")).split(/\r?\n/).filter(Boolean).slice(-8).join(" / "));

if (failed) {
  console.log("FAIL " + failed);
  process.exit(1);
}
console.log("OK");
