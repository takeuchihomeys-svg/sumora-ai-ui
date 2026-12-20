/**
 * 枠の「いま」の閉じ点検（2026-12-08／343）。
 *   竹内さん「なんで改善の際に抜けを把握できていなかったのか／ちゃんと把握して改善まで」
 *   竹内さん「そのようにちゃんと今に届くように細かく徹底的にかいぜんする」
 *
 * なぜ足りなかったか（今回の型）:
 *   待ち→いまの「本線1本」だけ直して完了扱いにした。いまを書く経路・潰す経路を全部列挙せず、
 *   playbookAction／actionFromMove が押したあとの言葉をまた『押す最中』に戻す抜けを見逃した。
 *   リセット以外（並べ替え／検索／PDF／次へ）の押した行→いまも同型で抜けていた。
 *
 * 使いどころ:
 *   ・直す前／直した直後: checkPanelNowClosure（change-premise・ext-improve-best・試験）
 *   ・深く考える Q8（いまの書き手・潰し手）
 *   ・表面1か所で止めない関所（Q7 の「全部連動」を枠チャネルにも当てる）
 */

import { LOOP_WAITS } from "./loop-flow-map";

/** リセット待ちのうち、「いま」へ同期必須の id（枠の本線） */
export const RESET_WAIT_IDS_NEED_NOW: readonly string[] = [
  "reset_press_wait",
  "reset_settle",
  "reset_empty_check",
  "reset_done_gap",
  "reset_gap",
  "reset_insure",
  "reset_hidden",
] as const;

/** リセット以外の待ちも「いま」へ同期必須（2.8.343） */
export const FLOW_WAIT_IDS_NEED_NOW: readonly string[] = [
  "search_to_sort",
  "sort_lag",
  "sort_resume_lag",
  "acquire_after_search",
  "api_reload_gap",
] as const;

/** LOOP_WAITS 全 id でいま同期が要るもの（合成 api_reload／fill／bulk_done は表側で別途） */
export const WAIT_IDS_NEED_NOW: readonly string[] = [
  ...RESET_WAIT_IDS_NEED_NOW,
  ...FLOW_WAIT_IDS_NEED_NOW,
] as const;

/** いまを進める／守る書き手（コードに残すべき断片） */
export const PANEL_NOW_WRITERS: ReadonlyArray<{ id: string; label: string; must: RegExp }> = [
  { id: "wait_sync", label: "待ち id → いま", must: /function _syncNowFromWaitId\(/ },
  { id: "now_from_wait", label: "_NOW_FROM_WAIT 表", must: /_NOW_FROM_WAIT\s*=\s*\{/ },
  { id: "press_to_settle", label: "押した行 → settle のいま", must: /_syncNowFromWaitId\("reset_settle"/ },
  { id: "empty_to_done_gap", label: "空確認OK → done_gap のいま", must: /_syncNowFromWaitId\("reset_done_gap"/ },
  { id: "soft_50_90", label: "50〜90秒軟保険", must: /NOW_PRESS_SOFT_MIN_MS\s*=\s*50000/ },
  { id: "soft_wait_grasp", label: "軟保険が待ち把握も見る", must: /_waitSaysPastPress/ },
  { id: "grasp_merge", label: "grasp 配信でいまを消さない", must: /_gIn\.currentAction\s*=\s*_bulkGraspState\.currentAction/ },
  // ★ 2.8.343: 並べ替え／検索／PDF／次へも押した→いま
  { id: "press_sort_now", label: "並べ替え押した → list いま", must: /_announcePhase\("list", "press_note_sort_/ },
  { id: "press_search_now", label: "検索押した → 結果待ちいま", must: /_syncNowFromWaitId\("search_to_sort", "press_search"\)/ },
  { id: "press_pdf_now", label: "PDF押した → list いま", must: /_announcePhase\("list", "press_note_pdf_/ },
  { id: "press_next_now", label: "次へ押した → next_page いま", must: /_announcePhase\("next_page", "press_note_next"\)/ },
  { id: "soft_sort", label: "並べ替え軟保険", must: /function _armNowSortSoftSync\(/ },
  { id: "soft_search", label: "検索軟保険", must: /function _armNowSearchSoftSync\(/ },
  { id: "soft_next", label: "次へ軟保険", must: /function _armNowNextSoftSync\(/ },
  { id: "reset_grasp_lock", label: "0件・客完了後はいま＝リセットを鍵で守る", must: /_resetGraspLock/ },
  { id: "timeout_reset_press_open", label: "タイムアウト後は鍵／waitingFor＝リセットで押した把握の門を開ける", must: /_resetGraspLock\) return false/ },
  { id: "timeout_reset_empty_now", label: "タイムアウト後も押した把握を空確認のいまへ渡す", must: /empty_soft_from_press/ },
];

/**
 * 「潰し手」禁止パターン（これが残ると本線同期が無意味になる）。
 *   graspJs に当たったら NG。
 */
export const PANEL_NOW_COLLAPSE_BANS: ReadonlyArray<{ id: string; label: string; bad: RegExp }> = [
  {
    id: "playbook_empty_collapse",
    label: "playbookAction が空確かめを押す最中に潰す",
    bad: /リセットで空を確かめ\s*\|\s*外している最中/,
  },
];

/** 潰し手を止める必須断片（grasp Js/Ts 両方） */
export const PANEL_NOW_COLLAPSE_GUARDS: ReadonlyArray<{ id: string; label: string; must: RegExp }> = [
  {
    id: "action_from_move_post_press",
    label: "actionFromMove が押したあと文を押す最中にしない",
    must: /リセットを押して\|落ち着\|空を確か/,
  },
];

export type PanelNowClosureBundle = {
  bulkDl: string;
  graspJs: string;
  graspTs: string;
};

/** ディスク上の bulk-dl／grasp 写しが「いまチャネル」を閉じているか。問題文の配列（空＝OK） */
export function checkPanelNowClosure(bundle: PanelNowClosureBundle): string[] {
  const out: string[] = [];
  const { bulkDl, graspJs, graspTs } = bundle;

  for (const w of PANEL_NOW_WRITERS) {
    if (!w.must.test(bulkDl)) out.push(`書き手欠落: ${w.id}（${w.label}）が bulk-dl に無い`);
  }

  const nowFromWaitBlock = bulkDl.match(/_NOW_FROM_WAIT\s*=\s*\{[\s\S]*?\n\s*\};/);
  if (!nowFromWaitBlock) {
    out.push("書き手欠落: _NOW_FROM_WAIT 表ブロックが bulk-dl に無い");
  } else {
    for (const id of WAIT_IDS_NEED_NOW) {
      if (!new RegExp(`${id}\\s*:`).test(nowFromWaitBlock[0])) {
        out.push(`待ち→いまの表に ${id} が無い（LOOP_WAITS とずれて枠が止まる）`);
      }
    }
  }

  // LOOP_WAITS の全 id が表の対象から漏れていないか（正本との突合）
  for (const w of LOOP_WAITS) {
    if (!WAIT_IDS_NEED_NOW.includes(w.id)) {
      out.push(`LOOP_WAITS の ${w.id} が WAIT_IDS_NEED_NOW に無い＝いま同期の対象外のまま`);
    }
  }

  for (const b of PANEL_NOW_COLLAPSE_BANS) {
    if (b.bad.test(graspJs)) out.push(`潰し手残存: ${b.id}（${b.label}）が bulk-panel-grasp.js にある`);
  }

  for (const g of PANEL_NOW_COLLAPSE_GUARDS) {
    if (!g.must.test(graspJs)) out.push(`潰し防止欠落(JS): ${g.id}（${g.label}）`);
    if (!g.must.test(graspTs)) out.push(`潰し防止欠落(TS): ${g.id}（${g.label}）`);
  }

  return out;
}

/** change-premise／improve-best 用の説明文 */
export function renderPanelNowClosureGuide(): string {
  const lines: string[] = [];
  lines.push("■ ⑧ 枠の「いま」チャネルを閉じる（2026-12-08・抜けを見逃した型の関所／343で並べ替え・検索・PDF・次へも）");
  lines.push("  なぜ足りなかったか: 本線1本（待ち同期など）だけ直して、いまを書く／潰す全経路を列挙しなかった。");
  lines.push("  完了前に必ず:");
  lines.push("    1. 書き手を列挙（wait／press／empty／軟保険／grasp merge／sort／search／pdf／next）→ checkPanelNowClosure");
  lines.push("    2. 潰し手を洗う（playbookAction／actionFromMove が押したあと→押す最中に戻さない）");
  lines.push("    3. LOOP_WAITS 全 id が _NOW_FROM_WAIT に全部ある（reset 以外も）");
  lines.push("    4. 試験 panel-now-closure ／ now-wait-sync が緑");
  lines.push("  道具: app/lib/panel-now-closure.ts ／ npx tsx scripts/change-premise.ts --area=reset");
  lines.push("  書き手:");
  for (const w of PANEL_NOW_WRITERS) lines.push(`    ・${w.id}: ${w.label}`);
  lines.push("  待ち→いま必須:");
  lines.push("    ・" + WAIT_IDS_NEED_NOW.join("／"));
  return lines.join("\n");
}
