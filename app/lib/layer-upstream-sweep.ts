/**
 * 症状層の「前までの層」を洗って閉じる正本（2026-12-08）。
 *   竹内さん「改善したことによってボトルネックとなる前までの部分も見つけて改善する／細部にこだわって仕組み化」
 *
 * なぜ足りなかったか:
 *   症状の層（例: settle_empty のいまずれ）だけ直して完了にすると、
 *   前段（押す前の空誤読・押す最中の visAge・押したあとの late）がまだボトルネックのまま残る。
 *   下流連鎖（Q7）はあっても、上流ウォークの機械関所が無かった。
 *
 * 使いどころ:
 *   ・直す前: planUpstreamSweep(症状層) で洗う一覧を出す
 *   ・直した直後: checkUpstreamBottlenecksInCode で前段 bn がコードに残っているか
 *   ・improve-best: 発見した層ごとに前段を洗い、開いたままを次の手に出す
 *   ・深く考える Q9
 */

import { DEEP_CAUSE_LAYERS } from "./deep-cause-checklist";
import { EXT_REFLECT_BOTTLENECKS, findMissingBottleneckFixes, type ReflectBottleneck } from "./ext-reflect-bottlenecks";
import { AUDIT_SYMPTOM_WATCHERS } from "./ext-gap-discover";
import { LOOP_WAITS } from "./loop-flow-map";

export type DeepLayerId = (typeof DEEP_CAUSE_LAYERS)[number]["id"];

const LAYER_ORDER: readonly DeepLayerId[] = DEEP_CAUSE_LAYERS.map((l) => l.id);

/** ボトルネック → どの層の前段守りか（直しを足したらここにも書く） */
export const BOTTLENECK_LAYER: Readonly<Record<string, DeepLayerId | "other">> = {
  reset_empty_building: "before_press",
  reset_empty_hidden_form: "before_press",
  reset_skip_stale_building: "before_press",
  reset_press_visAge: "during_press",
  reset_press_wait_frame: "during_press",
  press_sum_pinned: "during_press",
  reset_empty_check_20_30: "settle_empty",
  now_wait_sync_reset: "settle_empty",
  reset_timeout_empty_grasp: "settle_empty",
  now_press_all_channels: "after_press",
  reset_press_runaway_post_search: "after_press",
  panel_now_closure: "settle_empty",
  deep_cause_checklist: "other",
  layer_upstream_sweep: "other",
  latest_improve_verify: "other",
  now_done_gap_to_api: "handoff_next",
  bulk_2nd_api_handoff: "handoff_next",
  bulk_skip_no_place: "before_press",
  station_select_budget_3m: "before_press",
  zero_count0_to_reset: "handoff_next",
  zero_acquire_timeout: "handoff_next",
  // ★ 2.8.348: 止めてリセット後の1人目把握欠落は「条件を入れる前〜入力中」層
  grasp_first_after_stop_reset: "before_press",
  // ★ 2.8.356〜358: 止めてリセットの残り消し／物件取得中の把握／駅読み替え／リセット後API kick 再試行
  stop_reset_wipe_leftovers: "before_press",
  bulk_grasp_during_acquire: "handoff_next",
  station_alias_autofill: "before_press",
  api_reload_after_reset_kick_retry: "handoff_next",
  // ★ 2.8.359: 取得中のリセット把握欠落は押したあと〜次客への橋
  reset_grasp_defer_during_acquire: "after_press",
  // ★ 2.8.360: 0件→リセット押す最中が欠けるのは次客への橋
  zero_to_reset_press_grasp: "handoff_next",
  // ★ 2.8.361: 空確認後のAPIキック遅延は次客への橋
  empty_ok_api_kick_early: "handoff_next",
  api_handoff_one_chain: "handoff_next",
  // ★ 2.8.364: API失敗の無音スキップ／詰まり連鎖飛ばしは次客への橋
  bulk_no_silent_skip_api_retry: "handoff_next",
  // ★ 2.8.365: factsheet直開きは物件取得層
  factsheet_no_direct_nav: "after_press",
  // ★ 2.8.366: 一覧の機械的押しは押す最中
  list_human_press_unify: "during_press",
  site_press_human_cursor: "during_press",
  // ★ 2.8.368: 結果ページ残りで API 把握が先に出るのは次客への橋（リセット押す前）
  reset_before_api_dirty_page: "handoff_next",
  reset_grasp_authoritative: "handoff_next",
  // ★ 2.8.369: 0件・最終頁のあと把握が物件取得／次客切替に戻るのは次客への橋
  zero_lastpage_grasp_lock: "handoff_next",
  // ★ 2.8.370: タイムアウト後にリセット未押しのまま kick が次客へ進むのは次客への橋
  timeout_reset_press_grasp: "handoff_next",
  // ★ 2.8.371: タイムアウト後リセットの空確認いま／駅入力途中打ち切りは空確認層と押す前
  timeout_reset_empty_now: "settle_empty",
  // ★ 2.8.372: 検索後に次が同じ客なのに直前の検索・希望段が見えないのは次客への橋
  last_search_tier_grasp: "handoff_next",
  // ★ 2.8.373: 送付後リセットのあと同じ客を第1希望からやり直すのは次客への橋
  same_customer_loop_after_reset: "handoff_next",
  // ★ 2.8.374: 第2希望のあと次客へ進まず同じ条件で繰り返すのは次客への橋
  tier2_done_goes_next: "handoff_next",
  // ★ 2.8.375: 送付の途中で同じ客を第1希望から入れ直すのは次客への橋
  same_customer_restart_during_send: "handoff_next",
  // ★ 2.8.376: 結果ページが残ったまま次客のAPI読み直しで止まるのは次客への橋
  api_reload_before_fill: "handoff_next",
  // ★ 2.8.380: 並べ替えの最中に裏が起き直し、検索済みの客を入力前リセットからやり直すのは次客への橋（同じ客の入れ直し）
  restart_keep_list_after_sort: "handoff_next",
  // ★ 2.8.376: 最後の客の第2希望を送ったあと、第1希望の古い印で第2希望を入れ直すのは次客（一括の出口）への橋
  tier2_stale_tier1_marks: "handoff_next",
  // ★ 2.8.376: 止めてリセットのあと古いループ・再開が続くのは、次に押す前の状態が空でない（押す前）
  stop_reset_verify_empty: "before_press",
  // ★ 2.8.381: 止めてリセットのあと条件が残って検索されるのは、次に入れる前の状態が空でない
  stop_reset_form_clear: "before_press",
  // ★ 2.8.383: 止めてリセットを押したのに記録が残らないのは、次に入れる前の状態を後から追えない（押す前）
  stop_reset_press_record: "before_press",
  // ★ 2.8.382: 個別検索の第1希望のあと第2希望へ進まず、古い一括が同じ客を第1希望からやり直すのは次客への橋
  individual_search_tier2: "handoff_next",
  // ★ 2.8.384: 一括の第1希望のあと第2希望へ進まず、同じ客を第1希望から繰り返すのは次客への橋
  bulk_tier2_then_next: "handoff_next",
  // ★ 2.8.385: 送付のあとリセットを繰り返し、第2希望の検索が始まらないのは次客への橋
  bulk_handoff_tier2_next: "handoff_next",
  bulk_tier2_after_not_again: "handoff_next",
  bulk_tier_done_grasp: "handoff_next",
  bulk_tier_link_individual: "handoff_next",
  batch_timeout_count_unknown: "handoff_next",
  bulk_handoff_reset_repeat: "handoff_next",
  // ★ 2.8.396: リセット後に publish_done が完了客へ巻き戻し、次客の「いま」が出ないのは次客への橋
  reset_grasp_promote_next: "handoff_next",
  // ★ 2.8.397: リセット後に検索した印を見ず、前客リセット済みだけで見送って前回の駅が残るのは次客への橋
  reset_seen_search_guard: "handoff_next",
};

/** LOOP_WAITS → 層（待ちがどの層の時計か） */
export const WAIT_LAYER: Readonly<Record<string, DeepLayerId | "other">> = {
  reset_gap: "before_press",
  reset_hidden: "before_press",
  reset_press_wait: "during_press",
  reset_settle: "after_press",
  reset_insure: "after_press",
  reset_empty_check: "settle_empty",
  reset_done_gap: "handoff_next",
  api_reload_gap: "handoff_next",
  search_to_sort: "after_press",
  sort_lag: "after_press",
  sort_resume_lag: "after_press",
  acquire_after_search: "after_press",
};

export type UpstreamSweepPlan = {
  symptomLayer: DeepLayerId;
  /** 症状層を含む・先頭からその層までの順 */
  layersToWash: DeepLayerId[];
  bottlenecks: Array<{ id: string; layer: string; label: string }>;
  watchers: Array<{ id: string; layer: string; label: string }>;
  waits: Array<{ id: string; layer: string; label: string }>;
  asks: string[];
};

function layerIndex(id: string): number {
  return LAYER_ORDER.indexOf(id as DeepLayerId);
}

/** 症状層の前まで（その層含む）を順に返す。未知の層なら全部 */
export function layersUpTo(symptomLayer: string): DeepLayerId[] {
  const i = layerIndex(symptomLayer);
  if (i < 0) return [...LAYER_ORDER];
  return LAYER_ORDER.slice(0, i + 1);
}

/** 症状層より後ろ（連鎖・下流）。任意で見せる */
export function layersAfter(symptomLayer: string): DeepLayerId[] {
  const i = layerIndex(symptomLayer);
  if (i < 0) return [];
  return LAYER_ORDER.slice(i + 1);
}

export function planUpstreamSweep(symptomLayer: string): UpstreamSweepPlan {
  const layersToWash = layersUpTo(symptomLayer);
  const set = new Set(layersToWash);
  const asks = layersToWash.map((id) => {
    const L = DEEP_CAUSE_LAYERS.find((x) => x.id === id);
    return `${id}（${L?.label || id}）: ${L?.ask || ""}`;
  });

  const bottlenecks = EXT_REFLECT_BOTTLENECKS.filter((b) => {
    const ly = BOTTLENECK_LAYER[b.id] || "other";
    return ly !== "other" && set.has(ly as DeepLayerId);
  }).map((b) => ({
    id: b.id,
    layer: String(BOTTLENECK_LAYER[b.id] || "other"),
    label: b.label,
  }));

  const watchers = AUDIT_SYMPTOM_WATCHERS.filter((w) => w.layer !== "other" && set.has(w.layer as DeepLayerId)).map(
    (w) => ({ id: w.id, layer: w.layer, label: w.label }),
  );

  const waits = LOOP_WAITS.filter((w) => {
    const ly = WAIT_LAYER[w.id] || "other";
    return ly !== "other" && set.has(ly as DeepLayerId);
  }).map((w) => ({
    id: w.id,
    layer: String(WAIT_LAYER[w.id] || "other"),
    label: w.label,
  }));

  return {
    symptomLayer: (layerIndex(symptomLayer) >= 0 ? symptomLayer : layersToWash[layersToWash.length - 1]) as DeepLayerId,
    layersToWash,
    bottlenecks,
    watchers,
    waits,
    asks,
  };
}

type CodeBundle = Parameters<typeof findMissingBottleneckFixes>[0];

/**
 * 前段に属するボトルネックがコードから消えていないか。
 * 症状層だけ直して前段 bn が欠けているとここで赤。
 */
export function checkUpstreamBottlenecksInCode(
  symptomLayer: string,
  bundle: CodeBundle,
  bottlenecks: readonly ReflectBottleneck[] = EXT_REFLECT_BOTTLENECKS,
): string[] {
  const plan = planUpstreamSweep(symptomLayer);
  const want = new Set(plan.bottlenecks.map((b) => b.id));
  const scoped = bottlenecks.filter((b) => want.has(b.id));
  // findMissing は sinceMax で絞れるが、ここでは「前段に属する bn 全部」を見る
  const missing: string[] = [];
  for (const b of scoped) {
    const text = b.files.map((f) => bundle[f] || "").join("\n");
    if (!b.must.every((re) => re.test(text))) {
      missing.push(`前段bn欠落 [${BOTTLENECK_LAYER[b.id] || "?"}] ${b.id}: ${b.label}`);
    }
  }
  // 表の対応漏れ: bn に layer が無いと前段ウォークから外れる
  for (const b of bottlenecks) {
    if (b.id === "deep_cause_checklist" || b.id === "layer_upstream_sweep") continue;
    if (!(b.id in BOTTLENECK_LAYER)) {
      missing.push(`BOTTLENECK_LAYER 未登録: ${b.id}（前段ウォークから外れる＝足したら層を書く）`);
    }
  }
  return missing;
}

/** 発見シグナルの層から、洗うべき前段の和集合プラン */
export function planUpstreamFromSignalLayers(layers: string[]): UpstreamSweepPlan {
  let maxI = -1;
  let symptom = LAYER_ORDER[0];
  for (const ly of layers) {
    const i = layerIndex(ly);
    if (i > maxI) {
      maxI = i;
      symptom = ly as DeepLayerId;
    }
  }
  if (maxI < 0) {
    // 層不明なら reset 系の最悪＝最後まで
    return planUpstreamSweep("handoff_next");
  }
  return planUpstreamSweep(symptom);
}

export function renderUpstreamSweepGuide(symptomLayer: string = "settle_empty"): string {
  const plan = planUpstreamSweep(symptomLayer);
  const after = layersAfter(symptomLayer);
  const lines: string[] = [];
  lines.push("■ ⑨ ボトルネックとなる前までの層を洗って閉じる（2026-12-08）");
  lines.push("  なぜ足りなかったか: 症状層だけ直して、前段（押す前→押す最中→押したあと…）の bn／待ち／症状を洗わなかった。");
  lines.push(`  症状層: ${plan.symptomLayer} → 洗う順（前まで）: ${plan.layersToWash.join(" → ")}`);
  if (after.length) lines.push(`  下流（連鎖・後で）: ${after.join(" → ")}`);
  lines.push("  【層ごとの問い】");
  for (const a of plan.asks) lines.push(`    ・${a}`);
  lines.push("  【前段ボトルネック（コードに残す）】");
  if (!plan.bottlenecks.length) lines.push("    （この層までに紐づく bn が無い＝BOTTLENECK_LAYER を足す）");
  for (const b of plan.bottlenecks) lines.push(`    ・[${b.layer}] ${b.id}: ${b.label}`);
  lines.push("  【前段の症状ウォッチャー（監査で洗う）】");
  for (const w of plan.watchers) lines.push(`    ・[${w.layer}] ${w.id}: ${w.label}`);
  lines.push("  【前段の待ち（LOOP_WAITS）】");
  for (const w of plan.waits) lines.push(`    ・[${w.layer}] ${w.id}`);
  lines.push("  関所: checkUpstreamBottlenecksInCode／planUpstreamSweep（layer-upstream-sweep.ts）");
  lines.push("  完了条件: 症状層の直し＋前段 bn がコードに残る＋improve-best が前段を次の手に出す");
  return lines.join("\n");
}
