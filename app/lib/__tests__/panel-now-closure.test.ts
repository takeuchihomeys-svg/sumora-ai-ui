/**
 * いまチャネル閉じの純関数試験（2026-12-08）。
 *   npx tsx app/lib/__tests__/panel-now-closure.test.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  checkPanelNowClosure,
  FLOW_WAIT_IDS_NEED_NOW,
  PANEL_NOW_COLLAPSE_BANS,
  RESET_WAIT_IDS_NEED_NOW,
  WAIT_IDS_NEED_NOW,
} from "../panel-now-closure";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error("FAIL: " + msg);
}

const root = process.cwd();
const good = {
  bulkDl: readFileSync(join(root, "chrome-extension/bulk-dl.js"), "utf8"),
  graspJs: readFileSync(join(root, "chrome-extension/bulk-panel-grasp.js"), "utf8"),
  graspTs: readFileSync(join(root, "app/lib/bulk-panel-grasp.ts"), "utf8"),
};

{
  const gaps = checkPanelNowClosure(good);
  assert(gaps.length === 0, "ディスクは緑: " + gaps.join(" / "));
  assert(RESET_WAIT_IDS_NEED_NOW.includes("reset_press_wait"), "press_wait");
  assert(RESET_WAIT_IDS_NEED_NOW.includes("reset_done_gap"), "done_gap");
  assert(FLOW_WAIT_IDS_NEED_NOW.includes("sort_lag"), "sort_lag");
  assert(FLOW_WAIT_IDS_NEED_NOW.includes("search_to_sort"), "search_to_sort");
  assert(WAIT_IDS_NEED_NOW.includes("acquire_after_search"), "acquire");
  console.log("  ✓ ディスク緑");
}

{
  // 悪い入力: 書き手を消す
  const badWriters = checkPanelNowClosure({
    ...good,
    bulkDl: good.bulkDl.replace(/function _syncNowFromWaitId\(/g, "function _goneSync("),
  });
  assert(badWriters.some((g) => /書き手欠落.*wait_sync/.test(g)), "書き手欠落で赤");
  console.log("  ✓ 書き手欠落を止める");
}

{
  // 悪い入力: 潰し手が復活
  const ban = PANEL_NOW_COLLAPSE_BANS[0];
  const poisoned = good.graspJs + "\n// " + "リセットで空を確かめ|外している最中" + "\n";
  const badCollapse = checkPanelNowClosure({ ...good, graspJs: poisoned });
  assert(badCollapse.some((g) => g.includes(ban.id) || /潰し手/.test(g)), "潰し手残存で赤");
  console.log("  ✓ 潰し手残存を止める");
}

{
  // 悪い入力: _NOW_FROM_WAIT 表から id 欠落（WAIT_WORDS 側だけ消すと関所をすり抜ける）
  const stripped = good.bulkDl.replace(
    /(_NOW_FROM_WAIT\s*=\s*\{[\s\S]*?)reset_done_gap:\s*"[^"]*",?\n?/,
    "$1",
  );
  assert(!/_NOW_FROM_WAIT\s*=\s*\{[\s\S]*?reset_done_gap\s*:/.test(stripped), "表から消えている前提");
  const badTable = checkPanelNowClosure({ ...good, bulkDl: stripped });
  assert(badTable.some((g) => /reset_done_gap/.test(g)), "表欠落で赤: " + badTable.join(" / "));
  console.log("  ✓ 待ち表欠落を止める");
}

console.log("panel-now-closure.test OK");
