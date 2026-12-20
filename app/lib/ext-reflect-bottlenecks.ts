/**
 * 拡張「改善したのに昔のボトルネックが残る」を止める正本（2026-12-07）。
 *   ext-reflect-ready の C と試験が同じ一覧を見る。直しを足したらここに1行足す。
 *
 * なぜ散らしていたか: reflect-ready にハードコードすると、試験が無く・直しが増えるたびに見落とした。
 */
export type ReflectBottleneck = {
  id: string;
  since: string; // 直しが入った版
  label: string;
  /** 全ファイルの連結テキストに対する必須パターン（全部当たること） */
  must: RegExp[];
  files: ReadonlyArray<"background" | "page" | "map" | "bulk-dl" | "deep-cause" | "search-audit">;
  /**
   * 直した版以降の監査にこれが出たら再発（ext-gap-discover が見つける）。
   * 足し忘れ防止: 直しの時に「直ったあとに出てはいけない印／文言」を1つ書く。
   */
  auditBad?: RegExp;
};

export const EXT_REFLECT_BOTTLENECKS: readonly ReflectBottleneck[] = [
  {
    id: "stop_reset_verify_empty",
    since: "2.8.376",
    label: "止めてリセットで今の物・溜まった物を消し、空を確かめる。止めた一括を古いループ・再開が書き戻して続けない",
    must: [
      /var BULK_STOP_EPOCH_KEY = "axlx_bulk_stop_epoch"/,
      /async function _bulkLeftoversNow/,
      /"bulk_wipe_verified"/,
      /function _auditCloseSameCustomerBulkRuns/,
      /止めてリセット: 空を確かめました/,
    ],
    files: ["background", "bulk-dl"],
    auditBad: /消したあとも残り/,
  },
  {
    id: "tier2_stale_tier1_marks",
    since: "2.8.376",
    label: "第2希望の途中は第1希望の完了印で判断しない。第2希望を送り終えたら（最後の客なら一括も）完了にする",
    must: [
      /async function _tier2StartedAt/,
      /async function _isBeforeOpenTier2/,
      /第2希望を2回入れた → 3回目はしない/,
      /第2希望の送付済み・リセット未確認→リセットしてこの客を完了/,
    ],
    files: ["background"],
    auditBad: /第2希望を[3-9]回入れた/,
  },
  {
    id: "restart_keep_list_after_sort",
    since: "2.8.380",
    label: "並べ替えの次は物件取得。裏が起き直しても検索済みの客を入力前リセットからやり直さない（リセット保険がいまにならない）",
    must: [
      /async function _bulkSearchedEvidence/,
      /await _bulkSearchedEvidence\(cid, t2Open\)/,
      /"sw_restart_keep_list"/,
    ],
    files: ["background"],
    auditBad: /一括ループが途切れていた→sw_restart_before_search・最後の動き (fill_done|search_done_hold|dl:sort|dl:load)/,
  },
  {
    id: "api_reload_before_fill",
    since: "2.8.376",
    label: "結果ページが残っている間は次客のAPIを読まず、読み直したら入れて検索する",
    must: [
      /https:\/\/www\.realnetpro\.com\/\*", "https:\/\/realnetpro\.com\/\*"/,
      /結果ページ残り → API読み直しの前に止める/,
      /ループ先頭の読み直し結果を、入れる前に監査へ残す/,
      /kick_retry_before_search/,
      /sw_restart_before_search/,
    ],
    files: ["background"],
    auditBad: /結果ページ残り.*API|API読み直し.*結果ページ/,
  },
  {
    id: "same_customer_restart_during_send",
    since: "2.8.375",
    label: "検索のあと送付が終わるまで、同じ客を第1希望から入れ直さない",
    must: [
      /function _bulkSameCidSearchOpen/,
      /検索が終わった→送付が終わるまで同じ客を入れ直さない/,
      /search_done_hold/,
      /検索後の送付中→入れ直さない/,
      /_sendOpenKick = await _bulkSameCidSearchOpen\(q\.cid\)/,
      /else if \(_sendOpenKick\)/,
    ],
    files: ["background"],
    auditBad: /送付中に同じ客を入れ直|送付の途中で同じ客/,
  },
  {
    id: "tier2_done_goes_next",
    since: "2.8.374",
    label: "第2希望が済んだら同じ客で繰り返さず、次のお客さんへ進む",
    must: [
      /_stampTierProgress/,
      /axlx_tier_progress/,
      /第2希望が終わった→次のお客さんへ/,
      /tierRank:     opts && Number\(opts\.tierRank\) === 2 \? 2 : 1/,
      /if \(out\.tierRank === 2\) return out/,
    ],
    files: ["background"],
    auditBad: /第2希望.*また第2希望|第2希望を繰り返/,
  },
  {
    id: "same_customer_loop_after_reset",
    since: "2.8.373",
    label: "送付後リセットのあと、同じ客を第1希望からやり直さず次客へ進む",
    must: [
      /_stampLastSearchDone/,
      /_bulkFinishedPlan/,
      /検索が済んだ客は stage=pre でも第1希望からやり直さない/,
      /kick_advance_finished/,
      /if \(!done && !\(last && resetOk\)\) return out/,
    ],
    files: ["background"],
    auditBad: /済んだ客を第1希望からやり直/,
  },
  {
    id: "last_search_tier_grasp",
    since: "2.8.372",
    label: "検索のあと次が同じ客でも、直前の検索と第1／第2希望を枠で分かるようにする",
    must: [
      /_rememberLastSearch/,
      /last_search_grasp/,
      /同じ客のあいだは第1／第2希望を落とさない/,
    ],
    files: ["background"],
    auditBad: /次の動き:.*条件をAPIから読み直して入れる(?!.*直前の検索)/,
  },
  {
    id: "timeout_reset_empty_now",
    since: "2.8.371",
    label: "タイムアウト後リセットの押した把握を空確認のいまへ渡し、駅など入力途中の打ち切りでも検索まで進める",
    must: [
      /empty_soft_from_press/,
      /empty_wait_end_grasp/,
      /axlx_reset_grasp_lock/,
      /_restoreResetGraspLock/,
      /station_timeout_keep_search/,
      /confirm_effect_partial_continue/,
      /ward_timeout_partial/,
    ],
    files: ["bulk-dl", "page", "background"],
    auditBad: /いま=.*空を確かめている最中.*経過 2分|station_confirm_blocked.*3分|ward_verify_fail.*検索はしない/,
  },
  {
    id: "timeout_reset_press_grasp",
    since: "2.8.370",
    label: "件数少ないタイムアウトのあと、リセットを押して押した把握が残るまで次客へ進まない",
    must: [
      /kick_reset_then_next/,
      /_thisCidResetOk/,
      /_stampLastPsReset/,
      /_stampCustomerDone/,
      /waitingFor \|\| ""\) === "リセット"/,
      /同じ客を続ける時は stage を done にしない/,
      /0件・タイムアウト後も同じ客/,
    ],
    files: ["background", "bulk-dl"],
    auditBad: /acquire_timeout.*handoff_kick_res.*startIndex|zero_count0_finish.*裏の一括ループが消えていた/,
  },
  {
    id: "reset_press_visAge",
    since: "2.8.333",
    label: "押す待ちは見える時間（visAge）で数える",
    must: [/Math\.round\(visAge \/ 1000\)/, /reset_press_hidden/],
    files: ["page"],
    auditBad: /reset_press.*timeout|壁時計.*タイムアウト.*リセット/,
  },
  {
    id: "reset_press_wait_frame",
    since: "2.8.333",
    label: "枠に reset_press_wait がある",
    must: [/_bulkWaitShow\("reset_press_wait"/, /reset_press_wait/],
    files: ["background", "map", "bulk-dl"],
  },
  {
    id: "reset_empty_building",
    since: "2.8.333",
    label: "建物ページは空とみなさず押す",
    must: [/建物・物件ページのまま→空とみなさずリセットを押す/],
    files: ["background"],
    auditBad: /建物・物件ページのまま→空とみな|display=building.*空/,
  },
  {
    id: "reset_empty_hidden_form",
    since: "2.8.333",
    label: "hidden／検索フォーム無しは空とみなさない",
    must: [/why: "tab_hidden"/, /why: "not_search_form"/],
    files: ["background"],
  },
  {
    id: "reset_empty_check_20_30",
    since: "2.8.328",
    label: "空確認は 20〜30秒（旧1.5秒を正にしない）",
    must: [/_verifyMs = 20000 \+ Math\.floor\(Math\.random\(\) \* 10000\)/],
    files: ["background"],
    auditBad: /empty_check.*1\.5|verifyMs\s*=\s*1500/,
  },
  {
    id: "deep_cause_checklist",
    since: "2.8.333",
    label: "深く考える正本がある",
    must: [/DEEP_CAUSE_QUESTIONS/, /DEEP_CAUSE_LAYERS/, /renderDeepCauseChecklist/],
    files: ["deep-cause"],
  },
  {
    id: "press_sum_pinned",
    since: "2.8.334",
    label: "press_sum は監査上限でも落とさない（PIN）",
    must: [/page:\(press_sum/, /2\.8\.334: page:press_sum も PIN/],
    files: ["search-audit"],
  },
  {
    id: "now_wait_sync_reset",
    since: "2.8.335",
    label: "リセットの待ち／押した把握を「いま」へ同期（50〜90秒軟保険）",
    must: [/_syncNowFromWaitId/, /now_press_soft_sync/, /NOW_PRESS_SOFT_MIN_MS = 50000/, /NOW_PRESS_SOFT_MAX_MS = 90000/],
    files: ["bulk-dl"],
    auditBad: /いま=.*リセットを押す最中.*経過 2分|now_wait_sync.*欠/,
  },
  {
    id: "reset_timeout_empty_grasp",
    since: "2.8.342",
    label: "タイムアウト／空確認の把握をいまへ渡す（empty_by_press・件数0戸・空確認軟保険）",
    must: [
      /empty_by_press/,
      /now_empty_soft_sync/,
      /NOW_EMPTY_SOFT_MIN_MS = 45000/,
      /clearedToZero/,
      /_needLate/,
    ],
    files: ["bulk-dl", "background", "page"],
    auditBad: /いま=.*空を確かめている最中.*経過 2分|empty_by_press.*読めず|押した先=late.*空確認のまま/,
  },
  {
    id: "now_press_all_channels",
    since: "2.8.343",
    label: "並べ替え／検索／PDF／次へも押した→いまへ届く（軟保険・待ち表・待ち終了）",
    must: [
      /press_note_sort_/,
      /press_search/,
      /press_note_pdf_/,
      /press_note_next/,
      /function _armNowSortSoftSync\(/,
      /function _armNowSearchSoftSync\(/,
      /function _armNowNextSoftSync\(/,
      /search_to_sort:\s*"検索後、結果表示/,
    ],
    files: ["bulk-dl"],
    auditBad: /いま=.*並べ替え最中.*経過 2分|いま=.*検索を押す最中.*経過 2分|押した=.*高→低.*いま=.*並べ替え最中/,
  },
  {
    id: "reset_press_runaway_post_search",
    since: "2.8.346",
    label: "検索後〜物件取得中にリセット把握／0件タイムアウトが暴走しない",
    must: [
      /press_reject_reset_post_search/,
      /reset_press_skip_post_search/,
      /_isPostSearchFlowNow/,
      /_pageShowsAnyPropertySignal/,
      /acquire_timeout_skip_has_props/,
      /_bulkPhaseLooksPostSearch/,
      /物件なしと把握/,
    ],
    files: ["bulk-dl", "background"],
    auditBad: /検索後.*リセットを押せなかった|acquire_timeout.*棟[1-9]|press_reject_reset_post_search.*欠/,
  },
  {
    id: "panel_now_closure",
    since: "2.8.335",
    label: "いまの書き手・潰し手を閉じる関所（panel-now-closure）",
    must: [/checkPanelNowClosure/, /panel-now-closure/, /いまの書き手・潰し手/, /本線1か所（待ち同期など）だけ直して/],
    files: ["deep-cause"],
    auditBad: /本線1か所.*潰し手|playbookAction.*押す最中に潰/,
  },
  {
    id: "layer_upstream_sweep",
    since: "2.8.335",
    label: "症状層の前までの層を洗って閉じる（layer-upstream-sweep）",
    must: [/planUpstreamSweep/, /checkUpstreamBottlenecksInCode/, /ボトルネックとなる前まで/, /layersUpTo/, /layer-upstream-sweep/],
    files: ["deep-cause"],
    auditBad: /症状層だけ直して前段/,
  },
  {
    id: "latest_improve_verify",
    since: "2.8.335",
    label: "最新改善を試験で閉じる一本（ext-verify-latest-improve）",
    must: [/LATEST_IMPROVE_GATES/, /evaluateLatestVerify/, /ext-verify-latest-improve/, /now-wait-sync-rules/],
    files: ["deep-cause"],
    auditBad: /最新改善ゲート.*赤|試験置き去り/,
  },
  {
    id: "now_done_gap_to_api",
    since: "2.8.336",
    label: "空確認後の読み直し待ち→API読込／一括完了へいまを進める（200秒硬保険）",
    must: [/_advanceNowAfterDoneGap/, /NOW_DONE_GAP_HARD_MS = 200000/, /now_done_gap_advance/, /last_customer_reset_done/],
    files: ["bulk-dl", "background"],
    auditBad: /条件を読み直す待ち.*経過 2分|done_gap.*stuck/,
  },
  {
    id: "stop_reset_wipe_leftovers",
    since: "2.8.356",
    label: "止めてリセットで前客の残り（キュー・ロック・quiet・把握・送付待ち）を必ず消す",
    must: [
      /function _bulkWipeLeftovers\(/,
      /bulk_wipe_leftovers/,
      /_abandonAllBulkWaiters/,
      /_wipeLocalBulkLeftovers/,
      /axlx-local-bulk-wipe/,
    ],
    files: ["background", "bulk-dl"],
    auditBad: /abandoned.*物件取得最中|batch_running.*物件の送付を待つ/,
  },
  {
    id: "bulk_grasp_during_acquire",
    since: "2.8.355",
    label: "検索完了→物件取得中も一括把握を維持（一覧N件・未把握のままピックアップが進む穴）",
    must: [
      /publish_after_fill/,
      /grasp_after_fill/,
      /_bootstrapGraspFromCustomer/,
      /物件を取得している最中/,
    ],
    files: ["background", "bulk-dl"],
    auditBad: /一覧 \d+件（一括の客は未把握）|一括の客をまだ把握していない/,
  },
  {
    id: "bulk_skip_no_place",
    since: "2.8.354",
    label: "一括：地域・駅なし客（入居時期などの非地名だけ含む）は飛ばして次客へ",
    must: [
      /_bulkCustomerHasSearchablePlace/,
      /_tokenLooksLikeNonPlace/,
      /bulk_skip_no_place/,
      /AXLX_NO_PLACE/,
      /入居\|即入\|急ぎ/,
    ],
    files: ["background"],
    auditBad: /場所条件なしで検索|未登録地名: 入居時期/,
  },
  {
    id: "station_select_budget_3m",
    since: "2.8.353",
    label: "駅選択が探し続けない：壁時計3分で選べた駅で確定（押す列忙しさで試行が進まない型）",
    must: [
      /STATION_SELECT_BUDGET_MS = 180000/,
      /_armStationSelectBudget/,
      /station_select_budget_partial/,
      /station_select_budget_qclear/,
      /__axlxStationPartialConfirm/,
    ],
    files: ["page"],
    auditBad: /駅選択.*経過 [4-9]分|station_select.*stuck|ずっと駅/,
  },
  {
    id: "station_alias_autofill",
    since: "2.8.357",
    label: "自動の駅照合も案内と同じ読み替え（我孫子⇔あびこ）。完全一致だけだとリアプロ札に当たらず駅モーダル選択失敗",
    must: [
      /我孫子.*あびこ|あびこ.*我孫子/,
      /STATION_NAME_ALIASES/,
      /完全一致で当たらない時だけ案内と同じ読み替え/,
    ],
    files: ["page"],
    auditBad: /駅モーダル選択失敗|stations_missing.*我孫子|我孫子.*見つから/,
  },
  {
    id: "bulk_2nd_api_handoff",
    since: "2.8.352",
    label: "2人目以降：空確認後→次客をいまへ昇格しAPI読み直し（硬保険kickをpost_send中でも通す／publish_preでcurrentAction）",
    must: [
      /_promoteNextCustomerForApiReload/,
      /now_done_gap_hard_keep/,
      /done_gap_hard_kick/,
      /next_customer_api_grasp/,
      /currentAction\s*[:=]\s*"条件をAPIから読み直している最中"/,
    ],
    files: ["bulk-dl", "background"],
    auditBad: /空確認後、条件を読み直す待ち.*経過 4|reason: "alive".*post_send_clear/,
  },
  {
    id: "api_reload_after_reset_kick_retry",
    since: "2.8.358",
    label: "リセット後API待ち：硬保険kickがpost_send中に拒否されても再試行（1発拒否で30分固まる型）／停止時はAPI把握を残さない",
    must: [
      /function _kickDoneGapHard/,
      /done_gap_hard_kick_res/,
      /phaseAge >= needAge|phaseAge >= 60000/,
      /alive_wait/,
      /リセット確認できず停止/,
    ],
    files: ["bulk-dl", "background"],
    auditBad: /条件をAPIから読み直している最中.*経過 3[0-9]分|空確認後、条件を読み直す待ち.*経過 3[0-9]分/,
  },
  {
    id: "reset_grasp_defer_during_acquire",
    since: "2.8.359",
    label: "物件取得中のリセット把握：捨てず遅延→終了後flush／押す前にいま＝リセット／送付後phaseは門を開ける（押したのに把握できない・取得中に次客リセットが交ざる型）",
    must: [
      /_announceResetGrasp/,
      /press_defer_reset_post_search/,
      /press_flush_reset_deferred/,
      /reset_press_defer_post_search/,
      /axlx_pending_reset_press/,
      /api_gate_block_no_empty/,
      /post_send_clear\|pre_fill_reset\|release_lock/,
      /物件を\?取得\|取得している/,
    ],
    files: ["bulk-dl", "background"],
    auditBad: /物件を取得している最中.*リセットを押した|押したのに把握/,
  },
  {
    id: "zero_to_reset_press_grasp",
    since: "2.8.360",
    label: "0件終了→いま＝リセットを押す最中／空確認押した行無しではAPIへ進まない（文言「→リセットへ」「空確認後」だけで次客へ先走り19分詰まる型）",
    must: [
      /zero→reset_press/,
      /リセットを押す最中/,
      /api_gate_block_no_empty/,
      /_markCustomerDoneForReset\(why \|\| "skip_done"\)/,
      /why !== "api_start"/,
    ],
    files: ["bulk-dl"],
    auditBad: /検索結果0件→客完了→リセットへ.*空確認後.*経過 1[0-9]分|0棟 0 戸.*リセット確認できず/,
  },
  {
    id: "empty_ok_api_kick_early",
    since: "2.8.361",
    label: "空確認後→25秒で次客APIキック（硬保険200秒待ち／post_send中60秒拒否で枠だけ読み直す待ちに固まる型）／空確認済みは kick 諦めない",
    must: [
      /_armEmptyOkApiKickEarly/,
      /empty_ok_api_kick_early/,
      /EMPTY_OK_API_KICK_MS/,
      /emptyConfirmed \? 25000 : 60000/,
    ],
    files: ["bulk-dl", "background"],
    auditBad: /空確認後、条件を読み直す待ち.*経過 1[0-9]分|条件をAPIから読み直している最中.*経過 1[5-9]分/,
  },
  {
    id: "api_handoff_one_chain",
    since: "2.8.362",
    label: "空確認後→APIは1本の順（wait_end本線／25秒欠落保険／200秒最後／kick why=api_handoffのみ・二重タイマー禁止）",
    must: [
      /function _scheduleApiHandoffAfterEmpty/,
      /function _runApiHandoffOnce/,
      /function _beginApiHandoffCycle/,
      /why: "api_handoff"/,
      /_isApiHandoffKick/,
      /path === "api"/,
    ],
    files: ["bulk-dl", "background"],
    auditBad: /空確認後、条件を読み直す待ち.*経過 1[0-9]分|条件をAPIから読み直している最中.*経過 2[0-9]分/,
  },
  {
    id: "bulk_no_silent_skip_api_retry",
    since: "2.8.364",
    label: "API失敗・一時エラーで監査なし次客飛ばし禁止（同じ客をやり直す／ids欠落は?id=で位置維持）",
    must: [
      /bulk_skip_api_reload/,
      /_bulkLeaveForRetry/,
      /stuck_retry_same/,
      /_fetchOneCustomerById/,
      /bulk_retry_same/,
    ],
    files: ["background"],
    auditBad: /つぎ=次は 鮎川|次は 鮎川うさぎ.*条件をAPIから読み直/,
  },
  {
    id: "factsheet_no_direct_nav",
    since: "2.8.365",
    label: "印刷用PDFの機械的clickでfactsheet直開き禁止（downloads API＋www揃え／正しくないアクセスは一覧へ戻す）",
    must: [
      /_downloadFactsheetViaBg/,
      /_normalizeRealproWww/,
      /pdf_press_dl_api/,
      /!ev\.isTrusted && _isFactsheetHref/,
      /factsheet_bad_access_bounce/,
      /not_factsheet/,
    ],
    files: ["bulk-dl", "background"],
    auditBad: /正しくないアクセス|factsheet\.php\?id=.*org=1/,
  },
  {
    id: "list_human_press_unify",
    since: "2.8.366",
    label: "一覧の押し（PDF／次へ／ページャー）は_humanPressEl一本・検索条件表示も人の間（機械的短間隔禁止）",
    must: [
      /function _humanPressEl/,
      /_humanPressEl\(btn, function \(done\)/,
      /clickNextPageBtn: 人が押す形/,
      /旧は 80〜180ms の機械的短間隔/,
      /高→低も _humanPressEl/,
    ],
    files: ["bulk-dl", "page"],
  },
  {
    id: "site_press_human_cursor",
    since: "2.8.367",
    label: "残っていた直押し（回復・住居検索・ITANDI一覧・レインズ）もカーソル移動してから押す",
    must: [
      /詰まり回復のモーダル進みも/,
      /住居検索も他と同じくカーソル/,
      /押し直しも直押しせず/,
      /高→低も _humanPressEl/,
    ],
    files: ["page", "bulk-dl"],
  },
  {
    id: "reset_before_api_dirty_page",
    since: "2.8.368",
    label: "結果ページ残り／前客リセット未確認なら API より先にリセット。いま＝API にしない（おーわき型）",
    must: [
      /async function _realproResultsStillOnPage/,
      /APIより先にリセット/,
      /_resetDoneBeforeApi/,
      /結果ページが残っている間は API を「いま」にしない/,
      /next_customer_reset_grasp/,
      /api_gate_block_results_left/,
      /_blockApiHandoffIfResultsLeft/,
      /box_live の空確認が無い kick は通さない/,
    ],
    files: ["background", "bulk-dl"],
    auditBad: /method=estate.*条件をAPIから読み直している最中|いま=.*条件をAPIから読み直.*505/,
  },
  {
    id: "zero_lastpage_grasp_lock",
    since: "2.8.369",
    label: "0件・最終頁のあと「いま＝リセット」を物件取得・次客切替・照合残で潰さない。running の kick は同じ客",
    must: [
      /_resetGraspLock/,
      /now_lock_reset/,
      /acquire_wait_end/,
      /done→reset_press/,
      /kick_hold_running/,
      /handoff_kick_hold_running/,
      /次ボタン無し・最終頁として把握/,
    ],
    files: ["background", "bulk-dl"],
    auditBad: /次客へ切り替える.*running|zero→reset_press.*物件取得最中|照合残:次ボタン画面に無し/,
  },
  {
    id: "zero_count0_to_reset",
    since: "2.8.337",
    label: "0棟0戸→客完了→リセット（armed前でも検索確認済なら終える／結果ページは見送り取消）",
    must: [/_zeroCount0CanFinish/, /見送り取消=検索結果のまま/, /_waitIdNow \|\| ""\) === "reset_hidden"/],
    files: ["bulk-dl", "background"],
    auditBad: /flow_atom_gap_after_search_rows rows0.*handoff_watch|0棟0戸.*条件をAPIから読み直/,
  },
  {
    id: "zero_acquire_timeout",
    since: "2.8.338",
    label: "検索後60〜75秒物件取得なし→0件把握→客完了→リセット（early rows0でzeroに届く／347:物件ありはtimeoutしない・なしは物件なし把握）",
    must: [
      /_finishZeroOrNoAcquire/,
      /ACQUIRE_WAIT_MIN_MS = 60000/,
      /acquire_timeout_no_rows/,
      /early_rows0/,
      // ★ 2.8.347: 前に入った zero_acquire の抜け（物件ありで0件扱い／把握がリセット押せなかった）
      /_pageShowsAnyPropertySignal/,
      /acquire_timeout_skip_has_props/,
      /物件なしと把握/,
      /_setPressNote\("zero", "no_props"/,
    ],
    files: ["bulk-dl"],
    auditBad: /次客へ切り替える.*経過 2分|acquire_timeout_skip_has_props.*欠|検索後.*リセットを押せなかった/,
  },
  {
    id: "grasp_first_after_stop_reset",
    since: "2.8.348",
    label: "止めてリセット後も1人目の把握・いまが連動（box_live孤児／把握null代入を止める）",
    must: [
      /function _boxLiveClear\(/,
      /function _ensureGraspBeforeFill\(/,
      /grasp_ensure_fill/,
      /1人目の条件を準備している最中/,
      /function _mutateGrasp\(/,
      /box_live_skip_no_grasp/,
      /grasp_bootstrap_customer/,
    ],
    files: ["bulk-dl", "background"],
    auditBad: /一括の客をまだ把握していない.*駅の選定|grasp_ensure_fill.*欠|box_live_skip_no_grasp.*欠/,
  },
] as const;

/** ファイル束からボトルネックが残っていないか（残っていたらラベル配列） */
export function findMissingBottleneckFixes(bundle: {
  background: string;
  page: string;
  map: string;
  "bulk-dl": string;
  "deep-cause": string;
  "search-audit"?: string;
}, sinceMax?: string): string[] {
  const missing: string[] = [];
  for (const b of EXT_REFLECT_BOTTLENECKS) {
    if (sinceMax && cmpVer(b.since, sinceMax) > 0) continue;
    const text = b.files.map((f) => bundle[f] || "").join("\n");
    if (!b.must.every((re) => re.test(text))) missing.push(`${b.id}: ${b.label}`);
  }
  return missing;
}

function cmpVer(a: string, b: string): number {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}
