/**
 * Cursor × Claude Code 改善完了線の配線抜け点検。
 *   npx tsx scripts/check-improve-parity-claude.ts
 */
import {
  checkImproveParityWiringGaps,
  renderImproveParityGuide,
} from "../app/lib/improve-parity-with-claude";

const root = process.cwd();
console.log(renderImproveParityGuide(root));
const gaps = checkImproveParityWiringGaps(root);
if (gaps.length) {
  console.log("\n❌ 配線抜けあり（人の手は別）");
  process.exit(1);
}
console.log("\n✅ improve parity（配線）緑");
process.exit(0);
