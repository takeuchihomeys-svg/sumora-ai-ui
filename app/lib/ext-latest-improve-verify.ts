/**
 * 最新改善（2.8.335〜：いま同期／いま閉じ／前段ウォーク）を試験で閉じる正本（2026-12-08）。
 *   竹内さん「最新の改善もちゃんとできているのか／テストして確認／ちゃんとテストも行う仕組み／細部／ほかに必要な仕組みも足す」
 *
 * なぜ足りなかったか:
 *   個別試験はあるが「改善後に必ず一本で回す」正本が無く、F58 スイートにも未登録。
 *   深く考えるが 9問になったのに試験が 7問のまま残る等、試験の置き去りが再発した。
 *   improve-best は構造点検だけで、試験スイート実行までは繋がっていなかった。
 *
 * 使い方:
 *   npx tsx scripts/ext-verify-latest-improve.ts
 *   → 関所＋必須試験を全部回し、1つでも赤なら終了 1。
 */

export type LatestImproveGate = {
  id: string;
  /** 人が読む用途 */
  why: string;
  /** node で回す .test.js／.ts、または tsx スクリプト */
  kind: "node" | "tsx";
  path: string;
  args?: string[];
};

/** 最新改善の必須ゲート（増やす時はここに足す＝一本の入口が忘れない） */
export const LATEST_IMPROVE_GATES: readonly LatestImproveGate[] = [
  {
    id: "now_wait_sync",
    why: "待ち→いま同期・50〜90秒軟保険・潰し禁止",
    kind: "node",
    path: "tests/chrome-extension/now-wait-sync-v28335.test.js",
  },
  {
    id: "now_done_gap_api",
    why: "空確認後の読み直し待ち→API／一括完了・200秒硬保険",
    kind: "node",
    path: "tests/chrome-extension/now-done-gap-api-v28336.test.js",
  },
  {
    id: "zero_count0_to_reset",
    why: "0棟0戸→客完了→リセット（armed前でも終える）",
    kind: "node",
    path: "tests/chrome-extension/zero-count0-to-reset-v28337.test.js",
  },
  {
    id: "zero_acquire_timeout",
    why: "検索後60〜75秒物件取得なし→0件把握→リセット",
    kind: "node",
    path: "tests/chrome-extension/zero-acquire-timeout-v28338.test.js",
  },
  {
    id: "reset_press_runaway",
    why: "検索後にリセット把握が暴走しない／物件ありは0件にしない（配線）",
    kind: "node",
    path: "tests/chrome-extension/reset-press-runaway-post-search-v28346.test.js",
  },
  {
    id: "grasp_first_after_stop_reset",
    why: "止めてリセット後も1人目把握・いま連動（box_live孤児／null代入）",
    kind: "node",
    path: "tests/chrome-extension/grasp-first-after-stop-reset-v28348.test.js",
  },
  {
    id: "reset_runaway_logic",
    why: "post-search／物件なし判定の純関数（根本・悪い入力）",
    kind: "node",
    path: "tests/chrome-extension/reset-runaway-logic-v28346.test.js",
  },
  {
    id: "reset_grasp_defer_acquire",
    why: "取得中リセット把握は遅延→flush／押す前にいま＝リセット／空確認門（2.8.359）",
    kind: "node",
    path: "tests/chrome-extension/reset-grasp-defer-acquire-v28359.test.js",
  },
  {
    id: "zero_to_reset_press",
    why: "0件→リセットを押す最中／空確認無しでAPIへ進まない（2.8.360）",
    kind: "node",
    path: "tests/chrome-extension/zero-to-reset-press-v28360.test.js",
  },
  {
    id: "empty_ok_api_kick",
    why: "空確認後25秒で次客APIキック／post_send中も通す（2.8.361）",
    kind: "node",
    path: "tests/chrome-extension/empty-ok-api-kick-v28361.test.js",
  },
  {
    id: "api_handoff_one_chain",
    why: "空確認後→APIは1本の順（wait_end本線／二重タイマー禁止・2.8.362）",
    kind: "node",
    path: "tests/chrome-extension/api-handoff-one-chain-v28362.test.js",
  },
  {
    id: "reset_before_api_dirty_page",
    why: "結果ページ残りではリセットをAPIより先に把握・実行（2.8.368）",
    kind: "node",
    path: "tests/chrome-extension/reset-before-api-dirty-page-v28368.test.js",
  },
  {
    id: "zero_lastpage_grasp_lock",
    why: "0件・最終頁のあとリセット把握を潰さない／running kick は同じ客（2.8.369）",
    kind: "node",
    path: "tests/chrome-extension/zero-lastpage-grasp-lock-v28369.test.js",
  },
  {
    id: "timeout_reset_press_grasp",
    why: "件数少ないタイムアウト後はリセット押し→把握まで次客へ飛ばない（2.8.370）",
    kind: "node",
    path: "tests/chrome-extension/timeout-reset-press-grasp-v28370.test.js",
  },
  {
    id: "timeout_reset_empty_now",
    why: "タイムアウト後リセットの空確認いま連携と、駅入力途中打ち切りでも検索する（2.8.371）",
    kind: "node",
    path: "tests/chrome-extension/timeout-reset-empty-now-v28371.test.js",
  },
  {
    id: "last_search_tier_grasp",
    why: "検索のあと次が同じ客でも直前の検索と第1／第2希望が枠で分かる（2.8.372）",
    kind: "node",
    path: "tests/chrome-extension/last-search-tier-grasp-v28372.test.js",
  },
  {
    id: "same_customer_loop_after_reset",
    why: "送付後リセットのあと、同じ客を第1希望からやり直さない（2.8.373）",
    kind: "node",
    path: "tests/chrome-extension/same-customer-loop-after-reset-v28373.test.js",
  },
  {
    id: "tier2_done_goes_next",
    why: "第2希望が済んだら同じ客で繰り返さず次のお客さんへ（2.8.374）",
    kind: "node",
    path: "tests/chrome-extension/tier2-done-next-customer-v28374.test.js",
  },
  {
    id: "same_customer_restart_during_send",
    why: "検索のあと送付が終わるまで、同じ客を第1希望から入れ直さない（2.8.375）",
    kind: "node",
    path: "tests/chrome-extension/same-customer-restart-during-send-v28375.test.js",
  },
  {
    id: "api_reload_before_fill",
    why: "結果ページが残っている間は次客のAPIを読まず、読み直したら入れて検索する（2.8.376）",
    kind: "node",
    path: "tests/chrome-extension/api-reload-before-fill-v28376.test.js",
  },
  {
    id: "tier2_stale_tier1_marks",
    why: "最後の客の第2希望を送り終えたら完了にし、第1希望の古い印で第2希望を繰り返さない（2.8.376）",
    kind: "node",
    path: "tests/chrome-extension/tier2-last-customer-done-v28376.test.js",
  },
  {
    id: "stop_reset_verify_empty",
    why: "止めてリセットで消して空を確かめ、止めた一括を書き戻して続けない（2.8.376）",
    kind: "node",
    path: "tests/chrome-extension/stop-reset-verify-empty-v28376.test.js",
  },
  {
    id: "stop_reset_form_clear",
    why: "止めてリセットで入力を止め、入れていたお客さんと条件を空にする（リアプロのリセットは押さない・2.8.381）",
    kind: "node",
    path: "tests/chrome-extension/stop-reset-form-v28381.test.js",
  },
  {
    id: "stop_reset_press_record",
    why: "止めてリセットを押した記録を毎回残し、開いている回は個別検索も含めて閉じる（2.8.383）",
    kind: "node",
    path: "tests/chrome-extension/stop-reset-record-v28383.test.js",
  },
  {
    id: "individual_search_tier2",
    why: "個別検索でも第1希望が足りなければ第2希望へ。判断は一括と同じ関数（2.8.382）",
    kind: "node",
    path: "tests/chrome-extension/individual-tier2-v28382.test.js",
  },
  {
    id: "bulk_tier2_then_next",
    why: "一括は第1希望のあと、足りなければ第2希望、第2希望のあと次のお客さん。印が20分で切れても第1希望からやり直さない（2.8.384）",
    kind: "node",
    path: "tests/chrome-extension/bulk-tier2-handoff-v28384.test.js",
  },
  {
    id: "bulk_handoff_reset_repeat",
    why: "送付の途中で裏が落ちても、回をすぐ閉じず、この客のリセットが済んでいれば入れる前のリセットを繰り返さない（2.8.385）",
    kind: "node",
    path: "tests/chrome-extension/bulk-handoff-reset-repeat-v28385.test.js",
  },
  {
    id: "bulk_handoff_tier2_next",
    why: "客完了のつぎは、第2希望があれば第2希望。その次が次のお客さん（2.8.386）",
    kind: "node",
    path: "tests/chrome-extension/bulk-handoff-tier2-next-v28386.test.js",
  },
  {
    id: "bulk_tier2_chain",
    why: "第1希望→第2希望→次のお客さん→その客の第2希望。第2希望のあとつぎをまた第2希望にしない（2.8.387）",
    kind: "node",
    path: "tests/chrome-extension/bulk-tier2-chain-v28387.test.js",
  },
  {
    id: "bulk_tier_done_grasp",
    why: "第1希望が完了したと分かってから第2希望へ。第2希望が完了したと分かってから次のお客さんへ（2.8.388）",
    kind: "node",
    path: "tests/chrome-extension/bulk-tier-done-grasp-v28388.test.js",
  },
  {
    id: "bulk_tier_link_individual",
    why: "個別の完了と一括の誤認でも、把握・いま・つぎ・行動を第2希望へつなぐ（2.8.389）",
    kind: "node",
    path: "tests/chrome-extension/bulk-tier-link-v28389.test.js",
  },
  {
    id: "bulk_real_autofill",
    why: "本物の入れ本体で合成3人・第2希望・読み直し・20秒・停止・合図欠落を隔離する",
    kind: "node",
    path: "tests/chrome-extension/bulk-real-autofill-v28390.test.js",
  },
  {
    id: "search_next_server_v28391",
    why: "次の検索をサーバーへ照会（対象・モード・点検の印を検証・2.8.391）",
    kind: "node",
    path: "tests/chrome-extension/aix-next.test.js",
  },
  {
    id: "reset_grasp_authoritative_v28392",
    why: "リセットの押した把握を正本にし、空フォームを URL だけでまたリセットしない（2.8.392）",
    kind: "node",
    path: "tests/chrome-extension/reset-grasp-authoritative-v28392.test.js",
  },
  {
    id: "reset_skip_stale_building_v28395",
    why: "リセットで空にした後も残る display=building（stale）で、前客リセット済みの見送りを取消さない（2.8.395）",
    kind: "node",
    path: "tests/chrome-extension/reset-skip-stale-building-v28395.test.js",
  },
  {
    id: "reset_grasp_promote_next_v28396",
    why: "リセットしたら次のお客さんを「いま」へ昇格し、api_reload_gap の間も SW を生かして次客の条件を入れる（2.8.396）",
    kind: "node",
    path: "tests/chrome-extension/reset-grasp-promote-next-v28396.test.js",
  },
  {
    id: "reset_seen_search_guard_v28397",
    why: "リセットを押したら全部消える。見送るのは「最後のリセットより後に検索していない」時だけ（2.8.397）",
    kind: "node",
    path: "tests/chrome-extension/reset-seen-search-guard-v28397.test.js",
  },
  {
    id: "api_gap_merge",
    why: "空確認後の20秒と読み直し後の20秒を1つにまとめる（タブの読み直し後・最初の客・90秒過ぎは20秒・2.8.377）",
    kind: "node",
    path: "tests/chrome-extension/api-gap-merge-v28377.test.js",
  },
  {
    id: "panel_now_closure",
    why: "いま書き手・潰し手・待ち表の閉じ",
    kind: "node",
    path: "tests/chrome-extension/panel-now-closure-v28335.test.js",
  },
  {
    id: "layer_upstream_sweep",
    why: "症状層の前までの bn／待ち／症状を洗う",
    kind: "node",
    path: "tests/chrome-extension/layer-upstream-sweep-v28335.test.js",
  },
  {
    id: "deep_cause_checklist",
    why: "深く考える正本（層・Q1〜Q9・取りこぼし）",
    kind: "tsx",
    path: "app/lib/__tests__/deep-cause-checklist.test.ts",
  },
  {
    id: "panel_now_closure_unit",
    why: "いま閉じの純関数＋悪い入力で赤",
    kind: "tsx",
    path: "app/lib/__tests__/panel-now-closure.test.ts",
  },
  {
    id: "layer_upstream_unit",
    why: "前段ウォークの純関数＋悪い入力で赤",
    kind: "tsx",
    path: "app/lib/__tests__/layer-upstream-sweep.test.ts",
  },
  {
    id: "now_wait_sync_rules",
    why: "軟保険の行き先決定・表の契約",
    kind: "tsx",
    path: "app/lib/__tests__/now-wait-sync-rules.test.ts",
  },
  {
    id: "check_panel_now",
    why: "ディスク上のいまチャネル実点検",
    kind: "tsx",
    path: "scripts/check-panel-now-closure.ts",
  },
  {
    id: "check_upstream",
    why: "settle_empty までの前段 bn 実点検",
    kind: "tsx",
    path: "scripts/check-layer-upstream-sweep.ts",
    args: ["--layer=settle_empty"],
  },
  {
    id: "check_upstream_after_press",
    why: "押したあと層までの前段 bn（リセット把握暴走含む）",
    kind: "tsx",
    path: "scripts/check-layer-upstream-sweep.ts",
    args: ["--layer=after_press"],
  },
  {
    id: "change_premise_check",
    why: "地図・深く考える・いま閉じ・前段ウォークの形",
    kind: "tsx",
    path: "scripts/change-premise.ts",
    args: ["--check"],
  },
  {
    id: "ext_reflect_chain",
    why: "反映鎖が最新改善を忘れない",
    kind: "node",
    path: "tests/chrome-extension/ext-reflect-chain-v28333.test.js",
  },
  {
    id: "ext_gap_discover",
    why: "抜け発見ウォッチャーが層と繋がる",
    kind: "node",
    path: "tests/chrome-extension/ext-gap-discover-v28333.test.js",
  },
  {
    id: "f64_root_cause",
    why: "Claude同型の根本改善完了線（F64・表面直し禁止）",
    kind: "tsx",
    path: "app/lib/__tests__/root-cause-improve-loop.test.ts",
  },
  {
    id: "tsc_gate",
    why: "型エラーが基準より増えていない（絶対ルール5）",
    kind: "tsx",
    path: "scripts/tsc-gate.ts",
  },
  {
    id: "improve_parity_claude",
    why: "Cursor×Claude Code 改善完了線の配線抜け0",
    kind: "tsx",
    path: "scripts/check-improve-parity-claude.ts",
  },
  {
    id: "improve_until_done",
    why: "原因の報告で止めず、同じ回で直して試験する（2026-12-23）",
    kind: "tsx",
    path: "app/lib/__tests__/improve-until-done.test.ts",
  },
] as const;

/** F58 スイートにも載せる（改善ループが最新を飛ばさない） */
export const LATEST_IMPROVE_SUITE_EXTRA: ReadonlyArray<{ id: string; path: string; why: string }> = [
  {
    id: "now_wait_sync_v28335",
    path: "tests/chrome-extension/now-wait-sync-v28335.test.js",
    why: "2.8.335 待ち→いま同期・軟保険",
  },
  {
    id: "now_press_all_channels_v28343",
    path: "tests/chrome-extension/now-press-all-channels-v28343.test.js",
    why: "2.8.343 並べ替え／検索／PDF／次へも押した→いま",
  },
  {
    id: "reset_press_runaway_v28346",
    path: "tests/chrome-extension/reset-press-runaway-post-search-v28346.test.js",
    why: "2.8.346〜347 検索後リセット把握暴走／物件なし把握",
  },
  {
    id: "reset_runaway_logic_v28346",
    path: "tests/chrome-extension/reset-runaway-logic-v28346.test.js",
    why: "2.8.346〜347 post-search／物件なし判定の根本試験",
  },
  {
    id: "reset_grasp_defer_acquire_v28359",
    path: "tests/chrome-extension/reset-grasp-defer-acquire-v28359.test.js",
    why: "2.8.359 取得中リセット把握の遅延・flush・空確認門",
  },
  {
    id: "reset_before_api_dirty_page_v28368",
    path: "tests/chrome-extension/reset-before-api-dirty-page-v28368.test.js",
    why: "2.8.368 結果ページ残りで API 把握を先に出さない",
  },
  {
    id: "zero_lastpage_grasp_lock_v28369",
    path: "tests/chrome-extension/zero-lastpage-grasp-lock-v28369.test.js",
    why: "2.8.369 0件・最終頁の把握ロックと kick 同客",
  },
  {
    id: "timeout_reset_press_grasp_v28370",
    path: "tests/chrome-extension/timeout-reset-press-grasp-v28370.test.js",
    why: "2.8.370 タイムアウト後リセット押し把握と kick 飛ばし禁止",
  },
  {
    id: "panel_now_closure_v28335",
    path: "tests/chrome-extension/panel-now-closure-v28335.test.js",
    why: "2.8.335 いまチャネル閉じ関所",
  },
  {
    id: "layer_upstream_sweep_v28335",
    path: "tests/chrome-extension/layer-upstream-sweep-v28335.test.js",
    why: "2.8.335 前段ウォーク関所",
  },
  {
    id: "deep_cause_checklist",
    path: "app/lib/__tests__/deep-cause-checklist.test.ts",
    why: "深く考える Q1〜Q9",
  },
  {
    id: "search_next_server_v28391",
    path: "tests/chrome-extension/aix-next.test.js",
    why: "2.8.391 次の検索をサーバーへ照会",
  },
];

export type LatestVerifyItem = {
  id: string;
  why: string;
  ok: boolean;
  ms: number;
  detail: string;
};

export type LatestVerifyStamp = {
  at: string;
  ok: boolean;
  pass_n: number;
  fail_n: number;
  gate_n: number;
  line: string;
  next: string;
  items: LatestVerifyItem[];
};

export const LATEST_IMPROVE_STAMP_REL = "memory/ext_latest_improve_verify_last.json";

export function evaluateLatestVerify(items: LatestVerifyItem[]): LatestVerifyStamp {
  const pass_n = items.filter((i) => i.ok).length;
  const fail_n = items.length - pass_n;
  const ok = fail_n === 0 && items.length === LATEST_IMPROVE_GATES.length;
  const fails = items.filter((i) => !i.ok);
  return {
    at: new Date().toISOString(),
    ok,
    pass_n,
    fail_n,
    gate_n: LATEST_IMPROVE_GATES.length,
    line: ok
      ? `最新改善ゲート ${pass_n}/${items.length} 全部緑`
      : `最新改善ゲート 赤 ${fail_n}（${fails.map((f) => f.id).join("・")}）`,
    next: ok
      ? "chrome 再読込→自動2客→ ext-reflect-ready --fix=<版> → ext-improve-best"
      : `赤を直す: ${fails.map((f) => f.id + "（" + f.why + "）").slice(0, 3).join(" → ")}`,
    items,
  };
}
