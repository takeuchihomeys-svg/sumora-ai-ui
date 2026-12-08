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
    label: "検索後60〜75秒物件取得なし→0件把握→客完了→リセット（early rows0でzeroに届く）",
    must: [/_finishZeroOrNoAcquire/, /ACQUIRE_WAIT_MIN_MS = 60000/, /acquire_timeout_no_rows/, /early_rows0/],
    files: ["bulk-dl"],
    auditBad: /次客へ切り替える.*経過 2分|acquire_timeout|0棟.*把握/,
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
