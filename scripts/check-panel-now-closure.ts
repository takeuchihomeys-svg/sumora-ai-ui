/**
 * 枠の「いま」チャネル閉じ点検（単体実行）。
 *   npx tsx scripts/check-panel-now-closure.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkPanelNowClosure } from "../app/lib/panel-now-closure";

const root = process.cwd();
const gaps = checkPanelNowClosure({
  bulkDl: readFileSync(join(root, "chrome-extension/bulk-dl.js"), "utf8"),
  graspJs: readFileSync(join(root, "chrome-extension/bulk-panel-grasp.js"), "utf8"),
  graspTs: readFileSync(join(root, "app/lib/bulk-panel-grasp.ts"), "utf8"),
});
if (gaps.length) {
  console.log("❌ いまチャネルが閉じていない:");
  for (const g of gaps) console.log("  ・" + g);
  process.exit(1);
}
console.log("✅ checkPanelNowClosure 緑");
process.exit(0);
