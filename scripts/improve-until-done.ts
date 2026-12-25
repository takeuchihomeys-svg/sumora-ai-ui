/**
 * 原因のあと、改善まで閉じているかを出す（2026-12-23）。
 *   npx tsx --env-file=.env.local scripts/improve-until-done.ts
 *   npx tsx --env-file=.env.local scripts/improve-until-done.ts --check
 *
 * 竹内さん「これちゃんと改善まで細かくできるように土台整えておくこんごも」
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  checkImproveLinkCoverage,
  checkImproveUntilDoneWiring,
  evaluateImproveUntilDone,
  renderImproveUntilDoneGuide,
} from "../app/lib/improve-until-done";

const root = process.cwd();
const checkOnly = process.argv.includes("--check");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

const wiring = checkImproveUntilDoneWiring({
  canon: read("app/lib/improve-until-done.ts"),
  script: read("scripts/improve-until-done.ts"),
  premise: read("scripts/change-premise.ts"),
  rules: read(".cursor/rules/sumora-ai-ui.mdc"),
  claude: read("CLAUDE.md"),
  best: read("scripts/ext-improve-best.ts"),
  deep: read("app/lib/deep-cause-checklist.ts"),
});
const linkGaps = checkImproveLinkCoverage({
  linkTest: read("tests/chrome-extension/bulk-tier-link-v28389.test.js"),
  graspTest: read("tests/chrome-extension/bulk-tier-done-grasp-v28388.test.js"),
  chainTest: read("tests/chrome-extension/bulk-tier2-chain-v28387.test.js"),
  sim: read("tests/chrome-extension/lib/bulk-sim.js"),
});

if (!checkOnly) {
  console.log(renderImproveUntilDoneGuide());
  console.log("");
}

if (wiring.length) {
  console.log("❌ 改善まで閉じる土台の配線が欠けている:");
  for (const g of wiring) console.log("  - " + g);
  process.exit(1);
}
if (linkGaps.length) {
  console.log("❌ 連携の欄が、試験の模擬まで届いていない:");
  for (const g of linkGaps) console.log("  - " + g);
  process.exit(1);
}

const causeOnly = evaluateImproveUntilDone({
  dbRead: true,
  premiseRead: true,
  layer: "handoff_next",
  writersListed: true,
  causeWritten: true,
  causeOnlyStop: true,
  ownerAskedCauseOnly: false,
  requestTruncated: true,
  sessionAsksImprove: true,
  codeChanged: false,
  testsRan: false,
  testsCheckStructure: false,
  linkChecked: {},
  symptomIsLink: true,
  latestGateOk: false,
  claimedDiskDone: false,
  claimedReflected: false,
  runtimeReloadedAndTwoCustomers: false,
});
if (causeOnly.ok) {
  console.log("❌ 原因だけで止めた入力を通している");
  process.exit(1);
}

console.log("✅ 改善まで閉じる土台の配線はある。原因だけで止めた入力は赤。連携の欄は試験の模擬まで届いている");
if (!checkOnly) {
  console.log("  次: 原因を書いたら同じ回で直す → 試験 → ext-verify-latest-improve");
  console.log("  反映済みは、再読込と自動2客の前に言わない");
}
