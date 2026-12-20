/**
 * 待ち→いま同期の決定論ルール（2026-12-08）。
 *   bulk-dl.js の軟保険・表と同じ契約を試験可能にする。
 *   竹内さん「50〜90秒でいまを合わせる／押した把握が無い時は進めない」
 *
 * ⚠ ここに書いた秒・正規表現を変えたら bulk-dl.js の同名・同値も同じ回で直す。
 *   試験 now-wait-sync-rules.test.ts が bulk-dl と突き合わせる。
 */

/** 軟保険の下限・上限（ms）— bulk-dl の NOW_PRESS_SOFT_* と一致必須 */
export const NOW_PRESS_SOFT_MIN_MS = 50_000;
export const NOW_PRESS_SOFT_MAX_MS = 90_000;

/**
 * 待ち id → 枠の「いま」文言（実行時の期待値）。
 *   reset_press_wait／fill_ready／sort_lag／sort_resume_lag は bulk-dl では _panelWord（地図 panel）経由。
 *   他は _NOW_FROM_WAIT と一致必須。
 */
export const NOW_FROM_WAIT: Readonly<Record<string, string>> = {
  reset_press_wait: "リセットを押す最中", // 地図 panel.reset.now
  reset_settle: "リセット後に落ち着かせている最中",
  reset_empty_check: "リセット後に空を確かめている最中",
  reset_done_gap: "空確認後、条件を読み直す待ち",
  reset_gap: "送付後、リセットまでの待ち",
  reset_insure: "リセット保険の待ち",
  reset_hidden: "タブ非表示のためリセット待ち",
  search_to_sort: "検索後、結果表示を待っている最中",
  sort_lag: "物件取得最中", // 地図 panel.list.now（押したあと）
  sort_resume_lag: "物件取得最中", // 地図 panel.list.now
  acquire_after_search: "検索後、物件取得の開始を待っている",
  api_reload: "条件をAPIから読み直している最中",
  api_reload_gap: "条件読み直し後、入れる待ち",
  fill_ready: "条件を入れている最中", // 地図 panel.fill.now
  bulk_done: "一括完了（リセット空確認まで済）",
};

/** 並べ替え軟保険（ms）— bulk-dl NOW_SORT_SOFT_* と一致 */
export const NOW_SORT_SOFT_MIN_MS = 40_000;
export const NOW_SORT_SOFT_MAX_MS = 55_000;
/** 検索軟保険（ms）— bulk-dl NOW_SEARCH_SOFT_* と一致 */
export const NOW_SEARCH_SOFT_MIN_MS = 50_000;
export const NOW_SEARCH_SOFT_MAX_MS = 70_000;
/** 次へ軟保険（ms）— bulk-dl NOW_NEXT_SOFT_* と一致 */
export const NOW_NEXT_SOFT_MIN_MS = 25_000;
export const NOW_NEXT_SOFT_MAX_MS = 40_000;

/** done_gap で止まって「いま」が進まない時の硬上限（ms）— bulk-dl NOW_DONE_GAP_HARD_MS と一致 */
export const NOW_DONE_GAP_HARD_MS = 200_000;

/** 待ちラベルが「押す最中」より先か（bulk-dl _waitSaysPastPress） */
export function waitSaysPastPress(waitLabel: string): boolean {
  return /落ち着|空になったか|空を確かめ|条件を読み直|保険の待ち/.test(String(waitLabel || ""));
}

/**
 * 軟保険が発火した時の行き先。
 *   null = 進めない（いまが押す最中でない／把握無し）
 */
export function softSyncTargetId(opts: {
  currentAction: string;
  pressNoteSaysPressed: boolean;
  waitLabel: string;
}): "reset_settle" | "reset_empty_check" | null {
  const act = String(opts.currentAction || "");
  if (!/リセットを押す/.test(act)) return null;
  const past = waitSaysPastPress(opts.waitLabel);
  if (!opts.pressNoteSaysPressed && !past) return null;
  if (past && /空になったか|空を確かめ/.test(String(opts.waitLabel || ""))) {
    return "reset_empty_check";
  }
  return "reset_settle";
}

/** 軟保険の待ち時間を範囲内で決める（試験用に乱数を差し替え可・bulk-dl と同じ式） */
export function softSyncDelayMs(rand01: number = Math.random()): number {
  const r = Math.max(0, Math.min(1, Number(rand01) || 0));
  const span = NOW_PRESS_SOFT_MAX_MS - NOW_PRESS_SOFT_MIN_MS;
  // Math.random() は [0,1)。r=1 を渡した試験では上限ちょうど。
  if (r >= 1) return NOW_PRESS_SOFT_MAX_MS;
  return NOW_PRESS_SOFT_MIN_MS + Math.floor(r * (span + 1));
}
