/**
 * 待ち→いま同期の契約試験（2026-12-08）。
 *   npx tsx app/lib/__tests__/now-wait-sync-rules.test.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  NOW_DONE_GAP_HARD_MS,
  NOW_FROM_WAIT,
  NOW_PRESS_SOFT_MAX_MS,
  NOW_PRESS_SOFT_MIN_MS,
  NOW_SEARCH_SOFT_MAX_MS,
  NOW_SEARCH_SOFT_MIN_MS,
  NOW_SORT_SOFT_MAX_MS,
  NOW_SORT_SOFT_MIN_MS,
  softSyncDelayMs,
  softSyncTargetId,
  waitSaysPastPress,
} from "../now-wait-sync-rules";
import { WAIT_IDS_NEED_NOW } from "../panel-now-closure";

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error("FAIL: " + msg);
}

{
  assert(NOW_PRESS_SOFT_MIN_MS === 50_000, "軟保険下限 50s");
  assert(NOW_PRESS_SOFT_MAX_MS === 90_000, "軟保険上限 90s");
  assert(NOW_DONE_GAP_HARD_MS === 200_000, "done_gap 硬上限 200s");
  for (const id of WAIT_IDS_NEED_NOW) {
    assert(!!NOW_FROM_WAIT[id], `表に ${id} がある`);
  }
  assert(!!NOW_FROM_WAIT.api_reload && !!NOW_FROM_WAIT.bulk_done, "API読込／一括完了のいま");
  assert(NOW_SORT_SOFT_MIN_MS === 40_000 && NOW_SORT_SOFT_MAX_MS === 55_000, "並べ替え軟保険");
  assert(NOW_SEARCH_SOFT_MIN_MS === 50_000 && NOW_SEARCH_SOFT_MAX_MS === 70_000, "検索軟保険");
  console.log("  ✓ 表・秒の正本");
}

{
  assert(softSyncTargetId({ currentAction: "リセットを押す最中", pressNoteSaysPressed: false, waitLabel: "" }) === null, "把握無しは進めない");
  assert(
    softSyncTargetId({ currentAction: "リセットを押す最中", pressNoteSaysPressed: true, waitLabel: "" }) === "reset_settle",
    "押した行あり→settle",
  );
  assert(
    softSyncTargetId({
      currentAction: "リセットを押す最中",
      pressNoteSaysPressed: false,
      waitLabel: "リセット後に空になったか確かめている",
    }) === "reset_empty_check",
    "待ちが空確認側→empty_check",
  );
  assert(
    softSyncTargetId({ currentAction: "一覧を読んでいる", pressNoteSaysPressed: true, waitLabel: "落ち着" }) === null,
    "いまが押す最中でない→進めない",
  );
  assert(waitSaysPastPress("落ち着かせている"), "過去判定");
  assert(!waitSaysPastPress("リセットを押す最中"), "押す最中は過去でない");
  console.log("  ✓ 軟保険の行き先決定");
}

{
  const a = softSyncDelayMs(0);
  const b = softSyncDelayMs(1);
  assert(a === NOW_PRESS_SOFT_MIN_MS, "rand0→下限");
  assert(b === NOW_PRESS_SOFT_MAX_MS, "rand1→上限");
  for (let i = 0; i < 20; i++) {
    const ms = softSyncDelayMs(Math.random());
    assert(ms >= NOW_PRESS_SOFT_MIN_MS && ms <= NOW_PRESS_SOFT_MAX_MS, "範囲内 " + ms);
  }
  console.log("  ✓ 軟保険の秒範囲");
}

{
  const dl = readFileSync(join(process.cwd(), "chrome-extension/bulk-dl.js"), "utf8");
  assert(new RegExp(`NOW_PRESS_SOFT_MIN_MS\\s*=\\s*${NOW_PRESS_SOFT_MIN_MS}`).test(dl), "bulk-dl 下限一致");
  assert(new RegExp(`NOW_PRESS_SOFT_MAX_MS\\s*=\\s*${NOW_PRESS_SOFT_MAX_MS}`).test(dl), "bulk-dl 上限一致");
  assert(new RegExp(`NOW_DONE_GAP_HARD_MS\\s*=\\s*${NOW_DONE_GAP_HARD_MS}`).test(dl), "bulk-dl done_gap 200s");
  // reset_press_wait／fill_ready／sort_* は地図 panel の now（手書き禁止）→ _panelWord 経由
  const PANEL_BACKED = new Set(["reset_press_wait", "fill_ready", "sort_lag", "sort_resume_lag"]);
  assert(/reset_press_wait\s*:\s*""/.test(dl) && /_panelWord\("reset", "now"\)/.test(dl), "bulk-dl reset_press_wait は panel");
  assert(/fill_ready\s*:\s*""/.test(dl) && /_panelWord\("fill", "now"\)/.test(dl), "bulk-dl fill_ready は panel");
  assert(/sort_lag\s*:\s*""/.test(dl) && /_panelWord\("list", "now"\)/.test(dl), "bulk-dl sort_lag は panel list");
  for (const [id, text] of Object.entries(NOW_FROM_WAIT)) {
    if (PANEL_BACKED.has(id)) continue;
    assert(new RegExp(`${id}\\s*:\\s*"${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`).test(dl), `bulk-dl 表 ${id}`);
  }
  assert(/function _waitSaysPastPress\(/.test(dl) && /落ち着\|空になったか\|空を確かめ/.test(dl), "bulk-dl 過去判定");
  assert(/_pressNoteSaysResetPressed\(\) && !_waitSaysPastPress\(\)/.test(dl) || /!_pressNoteSaysResetPressed\(\) && !_waitSaysPastPress\(\)/.test(dl), "把握門");
  assert(/function _advanceNowAfterDoneGap\(/.test(dl) && /hard_200/.test(dl), "done_gap 進出");
  assert(new RegExp(`NOW_SORT_SOFT_MIN_MS\\s*=\\s*${NOW_SORT_SOFT_MIN_MS}`).test(dl), "bulk-dl 並べ替え軟保険下限");
  assert(new RegExp(`NOW_SEARCH_SOFT_MIN_MS\\s*=\\s*${NOW_SEARCH_SOFT_MIN_MS}`).test(dl), "bulk-dl 検索軟保険下限");
  assert(/function _armNowSortSoftSync\(/.test(dl) && /function _armNowSearchSoftSync\(/.test(dl), "並べ替え／検索軟保険関数");
  assert(/press_note_sort_/.test(dl) && /press_search/.test(dl) && /press_note_next/.test(dl), "押した→いま（sort/search/next）");
  console.log("  ✓ bulk-dl と契約一致");
}

console.log("now-wait-sync-rules.test OK");
