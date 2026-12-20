/**
 * 症状層の前までの bn 閉じ点検。
 *   npx tsx scripts/check-layer-upstream-sweep.ts
 *   npx tsx scripts/check-layer-upstream-sweep.ts --layer=during_press
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  checkUpstreamBottlenecksInCode,
  planUpstreamSweep,
  renderUpstreamSweepGuide,
} from "../app/lib/layer-upstream-sweep";

const root = process.cwd();
const arg = (k: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || "").slice(k.length + 3);
const layer = arg("layer") || "settle_empty";

console.log(renderUpstreamSweepGuide(layer));
console.log("");
const plan = planUpstreamSweep(layer);
console.log(`洗う層: ${plan.layersToWash.join(" → ")}`);
console.log(`bn ${plan.bottlenecks.length}／症状 ${plan.watchers.length}／待ち ${plan.waits.length}`);

const bundle = {
  background: readFileSync(join(root, "chrome-extension/background.js"), "utf8"),
  page: readFileSync(join(root, "chrome-extension/page-script.js"), "utf8"),
  map: readFileSync(join(root, "app/lib/loop-flow-map.ts"), "utf8"),
  "bulk-dl": readFileSync(join(root, "chrome-extension/bulk-dl.js"), "utf8"),
  "deep-cause": readFileSync(join(root, "app/lib/deep-cause-checklist.ts"), "utf8"),
  "search-audit": readFileSync(join(root, "chrome-extension/search-audit.js"), "utf8"),
};
const gaps = checkUpstreamBottlenecksInCode(layer, bundle);
if (gaps.length) {
  console.log("\n❌ 前段が開いたまま:");
  for (const g of gaps) console.log("  ・" + g);
  process.exit(1);
}
console.log("\n✅ checkUpstreamBottlenecksInCode 緑");
process.exit(0);
