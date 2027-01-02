// scripts/lib/conductor-duty.ts — 統括の受け持ち表（土台ごとに 統括が ①持つ ②使う ③反映する のどこまで行っているか・純関数・LLM/DB なし）
//
// 2026-11-23 作業員A（竹内さん 11/23・P0・台帳 #662「ちゃんと統括は全部管理して細かく細分化して反映できるように」）。
//   設計知見: 575a7cd5（統括の芯＝重点を先に決めて必要なブレインだけ動かす）・7d6fe3eb（確認の順番となぜ）・3041baaa（作った部品が本番に届いているか・足すより先につなぐ）・
//   0f38f47f（土台→細分化→物差し→弱い所を自動で→統括につなぐ）。
// 段: 持つ＝その土台の材料が統括・ブレインの入力に入っている（連携の地図の read.* の行）／使う＝統括がその材料を見て決めた印がある（conductor.* の行）／
//     反映＝決めた事が指示書の役目・書き手・AIX に渡った（conductor.compose_*・writer.*・conductor.delivery の行）
//   段の状態は連携の地図の見張り（cron_run_logs の linkage-watch・作業員L）の最新: 全部つながっている＝済・切れ／親が off＝欠け・測れない行がある・行が無い＝未確認
//   ⚠ 土台 → 連携の地図の行の対応は 11/23 の作業員A の案（行の名前と作り手から当てた）。持ち主が確かめて直す
/** 連携の地図にまだ行が無い（足してもらう予定の）行。入るまでその段は「未確認」（11/23 統括役の決め: 申込予測 apply-readiness は作業員L が行を足す） */
// 2026-11-24 作業員A: 作業員L が連携の地図に read.apply_readiness を足した（main）＝待つ行は無くなった
export const DUTY_PENDING_ROWS: ReadonlySet<string> = new Set<string>([]);
export type DutyStage = "have" | "use" | "reflect";
export const DUTY_JA: Record<DutyStage, string> = { have: "持つ", use: "使う", reflect: "反映" };
export type DutyRow = { id: string; name: string; owner: string; have: string[]; use: string[]; reflect: string[]; parts?: string[];
  /** 2026-11-26 作業員A（#662・統括役の決め「受け持ち表は1つの題に」）: この土台の下の部品（app/lib/conductor-ownership の OWN_ROWS の key）＝毎朝の1枚で土台の段の下に部品ごとの番の数を1行 */
  partKeys?: string[];
  /** 2026-11-30 作業員A（統括役の決め）: 段には数えない物差しの行（受け持ち表は統括のつながりを数える物・物差しはここに残す） */
  measure?: string[];
  /** 2027-01-02 統括役（#2253）: 流れの置き場と連携の地図から自動で載せたスイッチの名（scripts/lib/duty-placed・手で書いた partKeys が先） */
  placed?: string[] };
/**
 * 2026-11-30 作業員A（#662・統括役の決め）: 部品の表に無かった材料の印のうち A の分を土台の下へ（土台の行そのものは触らない・下で足す）。
 *   L の分 10（L の 7647f8d33 の振り分け）もここで受ける＝土台の行の partKeys は触らない（今夜の合わせで L の行の partKeys と重なっても数えるのは1回）。
 *   11/30 作業員A（統括役の決め）: built_off の印 16（ブレインの段・印なし と ①のみ）をそれぞれ近い土台へ
 *   11/30 統括役が L の直しの案3つを採った: ack_confirm→約束・pickup_fit_now→要件・our_parts_wide→信頼
 */
export const PART_KEYS_1130: Readonly<Record<string, readonly string[]>> = {
  "n.flex": ["fresh_volatile_last", "check_order_guide", "date_wish_s3_fired", "demote_date_wish_s3", "material_miss_note", "search_choice_two_mode", "focus_guard", "fast_slow", "focus_brain_wide", "focus_ack_keep"],
  "n.promise": ["overdue_nudge_rule", "conductor_todos", "ack_pickup_path", "ack_pickup_search_now", "check_now_possible", "fulfil_turn", "rule6_open", "rule6_open_turn", "ack_confirm", "overdue_call_view", "overdue_check_strict", /* 2026-12-02 作業員L 2代目（#78・#69） */ "overdue_pickup_strict", "estimate_keep_alt", "check_result_state", "ack_form_count_aix"],
  "route.now": ["topic_state", "application_line_docs_only", "info_fill", "route_substate", "substate_context", "substate_multi_station", "viewed_state", "new_arrival_wait_state", "brought_check_pending", "route_type_material", "substate_also_at", "station_ours_split", "viewing_scheduled_state", "move_in_later_state"],
  "n.feeling": ["mindset_fresh"],
  "n.asks": ["viewing_area", "where_agency", "company_fact_check_direct", "brokerage_fee_sumora", "brokerage_fee_ieyasu_giga", "switch_from_other_agency", "estimate_multi_props", "current_property_name_repair", "answerable_direct_fired", "demote_answerable_direct", "contract_all_sent", "contract_screening_guarantor", "equip_wish", "equip_text_loose", "equip_install_only", "move_in_general", "move_in_line", "move_in_past_line", "area_plan_line", "residential_only", "screening_no_rewrite_turn", "screening_signal_brain_first", "unanswered", "pickup_fit_now", "material_fetch_got", "contract_pet_cleaning", "first_contact_self_send", "screenshot_speaker", "company_fact_proactive"],
  "route.path": ["condition_tiers", "unscored_wish_line", "tiers_keep_pickup_aix", "first_contact_area_ask", "first_contact_area_ask_two_stage", "backplan_next_stone", "backplan_to_writer", "cond_pickup_sent_first", "far_move_in_search_now", "first_contact_two_stage", "route_estimate_next", "route_move_in_later_split", "route_next_by_turn", "route_path_line", "substate_fact", "aims_after_aix", "branch_split", "route_ack_setup_not_today", "route_greeting_sent_skip", "route_lapsed_viewing"],
  "n.trust": ["exchange", "exchange_intake", "our_parts_wide", "customer_karte", "opener_schema"],
  "n.link": ["message_plan", "ack_soft_next", "estimate_reaction", "send_combo", "brief_read_extra", "aix_desk_recheck"],
  "n.chrono": ["msg_window_units", "silent_since_ours"],
  "n.appeal": ["pickup_why_pending", "pickup_why_sip", "uptake_desk", "aix_catalog_learned", "aix_desk_review", "aix_link_intake"],
  "n.closing": ["vacate_viewing_hold"],
  "l.dealflow": ["deal_flow_intake"],
  "l.intake_reach": ["intake_staff_refresh", "material_parallel"],
  "n.lessons": ["owner_book_cards"], // 2026-12-01 作業員A（D の見つけ）: 竹内さんの考え方の本のカード
};
import { FOUNDATION_N } from "./foundation-table";
import { placedByDuty } from "./duty-placed"; // 2027-01-02 統括役（#2253）: 受け持ち表の行を流れの置き場から自動で
const CONDUCTOR_DUTY_BASE: readonly DutyRow[] = [
  { id: "n.promise", name: "約束", owner: "作業員L", have: ["read.overdue_promises"], use: ["conductor.our_side"], reflect: ["conductor.compose_roles"], parts: ["BRIEF_CARRY_TO_WRITER"], partKeys: ["check_promise_flow", "pickup_promise_flow", "now_fulfillable"] },
  { id: "n.chrono", name: "時系列", owner: "作業員L", have: ["read.timeline"], use: ["conductor.brief"], reflect: ["writer.situation"] },
  { id: "route.path", name: "道筋（申込までの地図）", owner: "作業員A", have: ["read.route_map", "read.route_substate"], use: ["conductor.aims"], reflect: ["conductor.compose_roles"], parts: ["ROUTE_TO_BRIEF", "ROUTE_PATH_TO_BRIEF", "BRAIN_TURN_AIMS"], partKeys: ["route_backplan", "intake_route", "next_stone", "chain_insight"] },
  { id: "route.now", name: "今どこ", owner: "作業員A", have: ["read.situation_now", "read.route_map"], use: ["conductor.brief_now"] /* 2026-11-30 統括役の決め: 使う＝統括の指示書が今どこを読んだ印（前は物差し next.situation_grasp＝下の measure へ） */, measure: ["next.situation_grasp"], reflect: ["conductor.brief"], parts: ["ROUTE_DIGEST"], partKeys: ["station_state", "aix_state_card"] /* 2026-11-24 #657: 物差し route:station_misread_move（scripts/audit-route-misread-move.ts・判断の駅×その後の一手） */ },
  { id: "n.closing", name: "決めに行く", owner: "作業員A", have: ["read.mindset", "read.route_map", "read.situation_now", "read.apply_readiness"], use: ["conductor.focus"], reflect: ["writer.reply", "writer.aix_second"], partKeys: ["deal_flow_pre_apply", "intake_estimate"] }, // 11/23 P の確かめ: 申込までの段と今の状況も要る・AIX【申込の後押し】の側も（申込予測 apply-readiness は地図に行が無い＝L に頼む）
  { id: "n.flex", name: "臨機応変", owner: "作業員L", have: ["read.turn_read"], use: ["conductor.check_order"], reflect: ["conductor.compose_plan"] },
  { id: "n.trust", name: "信頼", owner: "作業員L", have: ["read.exchange"], use: ["conductor.our_side"], reflect: ["writer.reply"] },
  { id: "n.feeling", name: "気持ち", owner: "作業員A", have: ["read.mindset", "read.latent_five"], use: ["conductor.focus"], reflect: ["conductor.compose_roles"], partKeys: ["mindset_station"] },
  { id: "n.appeal", name: "訴求", owner: "作業員A", have: ["read.uptake"], use: ["conductor.aix_desk"], reflect: ["writer.aix_second"], partKeys: ["aix_dictionary", "pickup_why", "aix_usage_context"] }, // 2026-12-16 作業員W1（#1366）: aix_boundary は退役で外した
  { id: "n.asks", name: "要件", owner: "作業員A", have: ["read.turn_read"], use: ["conductor.brief"], reflect: ["conductor.delivery"], partKeys: ["prorated_rent_line"] },
  { id: "n.link", name: "つなぎ", owner: "作業員L", have: ["read.uptake"], use: ["conductor.combo"], reflect: ["writer.reply"] },
  { id: "n.lessons", name: "統括の学び", owner: "作業員L", have: ["rag.near_focus"], use: ["conductor.near"], reflect: ["conductor.brief"], parts: ["CONDUCTOR_LESSONS"] },
  // 2026-11-30 作業員L（統括役の頼み・A の dutyCoverageGaps d9780b7bc で「表に行の無い土台」だった3つ・持ち主の案）:
  //   l.dealflow＝成約データの1行（申込までの地図の駅から）を入口の統括に渡し（conductor.intake）、指示書に返す
  { id: "l.dealflow", name: "成約データの流れ（申込までの実際の道）", owner: "作業員L", have: ["read.route_map"], use: ["conductor.intake"], reflect: ["conductor.brief"], parts: ["CONDUCTOR_DEAL_FLOW_LINE", "DEAL_FLOW_PRE_APPLY_LINE"] }, // 部品 deal_flow_pre_apply は決めに行く（n.closing）の下のまま（部品は1つの土台の下）
  //   l.intake_reach＝入口の統括（conductor.intake）の決めがブレインの本質の帯（read.brain）に入り、物差し（next.measure）で数える
  { id: "l.intake_reach", name: "統括の入口がブレインに届く", owner: "作業員L", have: ["conductor.intake"], use: ["read.brain"], reflect: ["next.measure"], parts: ["CONDUCTOR_INTAKE"] },
  //   l.writer_reach＝指示書（conductor.brief）の決めが届いたかの記録（conductor.delivery）を経て書き手（writer.reply）に入る
  { id: "l.writer_reach", name: "統括の決めが書き手に届く", owner: "作業員L", have: ["conductor.brief"], use: ["conductor.delivery"], reflect: ["writer.reply"], parts: ["DELIVERY_CHECK"] },
];
/** 2026-11-30 作業員L（統括役の決め・表の自動の行）: 土台の表（FOUNDATION_N）にあって受け持ち表に無い土台を、3段とも空の行で足す（＝欠けとして出る・手の行は上書き分だけ）。純関数 */
export function dutyRowsWithFoundations(base: readonly DutyRow[], foundations: ReadonlyArray<{ id: string; name: string; owner: string }>): DutyRow[] {
  const have = new Set(base.map((r) => r.id));
  return [...base, ...foundations.filter((f) => !have.has(f.id)).map((f) => ({ id: f.id, name: f.name, owner: f.owner, have: [], use: [], reflect: [] }))];
}
/** 2026-12-01 作業員D（台帳 #878・統括役の決めたつなぎ先・app/lib/relation-wire.ts）: 関係の地図の4つの欄を土台の下へ（土台の行・A の PART_KEYS_1130 は触らない） */
export const PART_KEYS_RELATION_1201: Readonly<Record<string, readonly string[]>> = {
  "n.promise": ["relation_promise"], "n.trust": ["relation_reply_speed", "relation_deep"], "n.appeal": ["relation_effect"],
  "n.asks": ["asks_map"], // 2026-12-01 作業員D: お客様の頼み事の地図（scripts/audit-asks-map.ts・晩の数え・まだブレインには渡さない）
};
/** 2026-12-07 作業員L 2代目（竹内さんの決定 12/07 KB b250ded1・統括役の頼み 1）: 部品の表に無かった材料の印 13 を土台の下へ（A の PART_KEYS_1130・D の表は触らない） */
export const PART_KEYS_1207: Readonly<Record<string, readonly string[]>> = {
  "n.promise": ["estimate_decl_wide", "overdue_business_days", "overdue_week_words"],
  "n.chrono": ["fresh_stable_order", "sent_confirmed", "timeline_wide"],
  "n.asks": ["d1103_n20", "payment_transfer_first"],
  "n.flex": ["kb_situation", "rag_examples"],
  "n.feeling": ["pass_wide"],
  "route.now": ["seven_fields", "viewing_confirmed_ack"],
};
/** 2026-12-25 作業員W2（統括役 12/25 (c)）: 判断書の出所ごとの勧めの行（app/lib/conductor-ownership の decision_*）を土台の下へ（土台の行・ほかの表は触らない）。
 *   AIX の統括の選び→訴求（使う conductor.aix_desk）・地図の次の手→道筋・気持ちの表の次→気持ち・優先の AIX→要件 */
export const PART_KEYS_1225: Readonly<Record<string, readonly string[]>> = {
  "n.appeal": ["decision_desk"], "route.path": ["decision_map"], "n.feeling": ["decision_feel"], "n.asks": ["decision_pri"],
};
/** 2026-12-27 作業員W1（台帳 #1759 柱4・統括役 12/27 2時台の 5)）: 包みにつないだ地図の部品（app/lib/conductor-ownership の condition_map・route_strategy・route_arm・scene_tree）を道筋の土台の下へ（ほかの表は触らない） */
export const PART_KEYS_1227: Readonly<Record<string, readonly string[]>> = {
  "route.path": ["condition_map", "route_strategy", "route_arm", "scene_tree"],
};
/** 2026-12-28 作業員W1（台帳 #1971 ③）: 物件ごとの段の1行（app/lib/conductor-ownership の property_stage）を今どこ（route.now）の土台の下へ（ほかの表は触らない）。
 *  同日 #1964: 駅の想定の1行（station_expect・次の駅と申込の見込み）を道筋（route.path）の土台の下へ。
 *  同日 #2004 ④: 木の節の1行（map_tree・今の節〔駅→駅:場面→お客様の通〕とその節の本人の一手）を今どこ（route.now）の土台の下へ。
 *  同日 #2003: 逆算の道の1行（map_tree_routes・今の駅から1手先の駅を k 通り・その先は申込まで）を道筋（route.path）の土台の下へ。
 *  12/29 #2003 手5: 道の当てはめの1行（map_tree_routes_fit・今の駅の次の駅の全部を数で分ける）も道筋（route.path）の土台の下へ */
export const PART_KEYS_1228: Readonly<Record<string, readonly string[]>> = {
  "route.now": ["property_stage", "map_tree"],
  "route.path": ["station_expect", "map_tree_routes", "map_tree_routes_fit"],
};
/** 2026-12-30 作業員W1（台帳 #598 ③・ALL_REPLY_KEEP_SEARCH_NOW）: 探す今の番の守りの印（app/lib/conductor-ownership の search_now_keep_aix）を、同じ出口の守り tiers_keep_pickup_aix と同じ道筋（route.path）の土台の下へ（ほかの表は触らない） */
export const PART_KEYS_1230: Readonly<Record<string, readonly string[]>> = {
  // 同日 作業員W1（#2003 L2 の2段目・BRAIN_ROUTE_FIT）: ブレインが道ごとに判断する道の名前（app/lib/conductor-ownership の brain_route_fit）も道筋（route.path）の土台の下へ
  "route.path": ["search_now_keep_aix", "brain_route_fit"],
};
/** 2027-01-02 作業員W2（#2253 の3歩目の続き・統括役の決め 01/02）: 材料の印はあるのに部品の表に行が無かった作ったまま off の3本（app/lib/conductor-ownership の interest_leaf・follows_promise_only・mindset_gap_leaf）を土台の下へ（ほかの表は触らない） */
export const PART_KEYS_0102: Readonly<Record<string, readonly string[]>> = {
  "route.path": ["interest_leaf", "aix_set_ack" /* 統括役 #2307・AIX_SET_ACK_TURN（search_now_keep_aix と同じ道筋） */], "n.promise": ["follows_promise_only"], "n.feeling": ["mindset_gap_leaf"],
};
const DUTY_ROWS_0 = dutyRowsWithFoundations(CONDUCTOR_DUTY_BASE, FOUNDATION_N);
const PLACED = placedByDuty(DUTY_ROWS_0);
export const CONDUCTOR_DUTY: readonly DutyRow[] = DUTY_ROWS_0.map((r0) => {
  const r: DutyRow = PLACED.get(r0.id)?.length ? { ...r0, placed: PLACED.get(r0.id) } : r0;
  const add = [...(PART_KEYS_1130[r.id] ?? []), ...(PART_KEYS_RELATION_1201[r.id] ?? []), ...(PART_KEYS_1207[r.id] ?? []), ...(PART_KEYS_1225[r.id] ?? []), ...(PART_KEYS_1227[r.id] ?? []), ...(PART_KEYS_1228[r.id] ?? []), ...(PART_KEYS_1230[r.id] ?? []), ...(PART_KEYS_0102[r.id] ?? [])];
  return add.length ? { ...r, partKeys: [...new Set([...(r.partKeys ?? []), ...add])] } : r;
});

export type LinkStatus = { cut: ReadonlySet<string>; off: ReadonlySet<string>; unmeasured?: ReadonlySet<string> };
export type StageState = "済" | "欠け" | "未確認";
export type DutyResult = { id: string; name: string; owner: string; stages: Record<DutyStage, { state: StageState; rows: string[]; bad: string[] }>; reach: DutyStage | null; parts: string[] };

function stageOf(rows: readonly string[], known: ReadonlySet<string>, st: LinkStatus | null): { state: StageState; rows: string[]; bad: string[] } {
  if (!rows.length || !st) return { state: "未確認", rows: [...rows], bad: [] };
  const missing = rows.filter((r) => !known.has(r));
  const bad = rows.filter((r) => st.cut.has(r) || st.off.has(r));
  if (bad.length) return { state: "欠け", rows: [...rows], bad };
  if (missing.length || rows.some((r) => st.unmeasured?.has(r))) return { state: "未確認", rows: [...rows], bad: [] };
  return { state: "済", rows: [...rows], bad: [] };
}

/** 土台ごとの3段（known＝連携の地図にある行の id・st＝見張りの最新） */
export function conductorDutyOf(table: readonly DutyRow[], known: ReadonlySet<string>, st: LinkStatus | null): DutyResult[] {
  return table.map((r) => {
    const stages = { have: stageOf(r.have, known, st), use: stageOf(r.use, known, st), reflect: stageOf(r.reflect, known, st) };
    // どこまで行っているか＝前の段から続けて済の一番先（持つが済でなければ null）
    const reach: DutyStage | null = stages.have.state !== "済" ? null : stages.use.state !== "済" ? "have" : stages.reflect.state !== "済" ? "use" : "reflect";
    return { id: r.id, name: r.name, owner: r.owner, stages, reach, parts: r.parts ?? [] };
  });
}

/** 毎朝の1枚の1行と数 */
export function conductorDutySummary(res: readonly DutyResult[]): { line: string; have: number; use: number; reflect: number; n: number; notReflected: DutyResult[] } {
  const n = res.length;
  // 段は前から続けて済の数（持つが済でない土台は、使う・反映が済でも数えない）
  const order: Array<DutyStage | null> = [null, "have", "use", "reflect"];
  const c = (s: DutyStage) => res.filter((r) => order.indexOf(r.reach) >= order.indexOf(s)).length;
  const notReflected = res.filter((r) => r.reach !== "reflect").sort((a, b) => ["reflect", "use", "have", null].indexOf(b.reach) - ["reflect", "use", "have", null].indexOf(a.reach));
  const top = notReflected.slice(0, 5).map((r) => `${r.name}（${r.reach ? `${DUTY_JA[r.reach]}まで` : "持つが未"}${(["have", "use", "reflect"] as DutyStage[]).filter((s) => r.stages[s].state === "欠け").map((s) => `・${DUTY_JA[s]}が欠け ${r.stages[s].bad.join(",")}`).join("")}）`);
  return { line: `統括の受け持ち: 持つ ${c("have")}/${n}・使う ${c("use")}/${n}・反映 ${c("reflect")}/${n}｜反映まで行っていない ${top.join("・") || "なし"}`, have: c("have"), use: c("use"), reflect: c("reflect"), n, notReflected };
}

/** 台帳に足す行（欠けの段がある土台だけ・同じ土台の行が開いていれば足さない） */
export const dutyGapPrefix = (name: string) => `統括の受け持ち ${name}:`;

/**
 * 2026-11-30 作業員A（#662 の続き・統括役の頼み「全部の土台を3段で数え、欠けを見つける」）: 受け持ち表そのものの抜け（純関数）。
 *   noDuty      … 土台の表（foundation-table の FOUNDATION_N 等）にあるのに、受け持ち表（CONDUCTOR_DUTY）に行が無い土台＝3段を数えていない
 *   orphanParts … 部品の表（conductor-ownership の OWN_ROWS）にあるのに、どの土台の partKeys にも入っていない部品＝土台の下で数えない
 *   unlistedMarks … ブレインが材料の印を付けている（brain-core の materialMarks.<key> =）のに、部品の表に無い印＝持つ段も数えていない
 *   undefinedParts … 土台の partKeys にあるのに部品の表に無い名前（書き間違い）
 */
export type DutyCoverage = { noDuty: string[]; orphanParts: string[]; unlistedMarks: string[]; undefinedParts: string[] };
export function dutyCoverageGaps(o: { foundations: readonly string[]; duty: readonly Pick<DutyRow, "id" | "partKeys">[]; ownRows: ReadonlyArray<{ key: string; mark: string | null }>; marks: readonly string[] }): DutyCoverage {
  const dutyIds = new Set(o.duty.map((d) => d.id));
  const partKeys = new Set(o.duty.flatMap((d) => d.partKeys ?? []));
  const ownKeys = new Set(o.ownRows.map((r) => r.key));
  const ownMarks = new Set(o.ownRows.map((r) => r.mark).filter((x): x is string => !!x));
  return {
    noDuty: [...new Set(o.foundations)].filter((f) => !dutyIds.has(f)).sort(),
    orphanParts: o.ownRows.map((r) => r.key).filter((k) => !partKeys.has(k)).sort(),
    // 部品の印の脇の印（版ずれ・食い違い・外した数）は部品ではない
    unlistedMarks: [...new Set(o.marks)].filter((m) => !ownMarks.has(m) && !/_(?:skew|mismatch|dropped|checked)$/.test(m)).sort(), // 2026-12-25 作業員W2（#992）: _checked＝確かめが動いた番の印（部品の印ではない）
    undefinedParts: [...partKeys].filter((k) => !ownKeys.has(k)).sort(),
  };
}
/** brain-core の本文から材料の印の名前（materialMarks.<key> = の形・core-material-marks の試験と同じ読み） */
export function materialMarkKeysOf(src: string): string[] {
  return [...new Set([...src.matchAll(/materialMarks\.([a-z0-9_]+)\s*=/g)].map((m) => m[1]))].sort();
}
/** 朝の1枚の1行 */
export function dutyCoverageLine(c: DutyCoverage, max = 6): string {
  const part = (label: string, xs: readonly string[]) => (xs.length ? `${label} ${xs.length}（${xs.slice(0, max).join("・")}${xs.length > max ? " ほか" : ""}）` : `${label} 0`);
  return `受け持ち表の抜け: ${[part("表に行の無い土台", c.noDuty), part("土台の下に無い部品", c.orphanParts), part("部品の表に無い材料の印", c.unlistedMarks), part("名前の無い部品", c.undefinedParts)].join("・")}`;
}
export function conductorDutyGapsToAdd(res: readonly DutyResult[], openTitles: readonly string[]): Array<{ title: string; owner: string; next: string }> {
  return res.filter((r) => (["have", "use", "reflect"] as DutyStage[]).some((s) => r.stages[s].state === "欠け") && !openTitles.some((t) => t.startsWith(dutyGapPrefix(r.name))))
    .map((r) => {
      const bad = (["have", "use", "reflect"] as DutyStage[]).filter((s) => r.stages[s].state === "欠け");
      return { title: `${dutyGapPrefix(r.name)} ${bad.map((s) => `${DUTY_JA[s]}が欠け（${r.stages[s].bad.join("・")}）`).join("・")}`, owner: r.owner,
        next: `今ある既定 off の部品を先につなぐ（${r.parts.join("・") || "連携の地図の切れている行の持ち主に確かめる"}）・新しく作るのは最後（P0 3041baaa）` };
    });
}

// ── 2026-11-24 作業員A（台帳 #662・統括役の頼み）: 欠けた段を台帳の行に結ぶ・昨日からの変わり ─────────────────
/** 欠けた段の地図の行 → 台帳の行（スイッチの名前が地図の行の作る側・読む側にある行／設計図の行は COMPOSE_PLAN_REUSE・今どこの使うは #657） */
export type DutyLedgerItem = { id: number; switch_name: string | null; stage: string; title: string };
export type DutyGapLink = { duty: string; owner: string; stage: DutyStage; row: string; items: number[] };
export function dutyGapLinks(res: readonly DutyResult[], map: ReadonlyArray<{ id: string; switches: string[]; readerSwitches: string[]; readers?: string[] }>, items: readonly DutyLedgerItem[]): DutyGapLink[] {
  const open = items.filter((x) => x.stage !== "done" && x.stage !== "dropped");
  const byId = new Map(map.map((r) => [r.id, r]));
  const out: DutyGapLink[] = [];
  for (const r of res) for (const s of ["have", "use", "reflect"] as DutyStage[]) {
    if (r.stages[s].state !== "欠け") continue;
    for (const row of r.stages[s].bad) {
      const m = byId.get(row);
      const sws = new Set([...(m?.switches ?? []), ...(m?.readerSwitches ?? [])]);
      const ids = new Set(open.filter((x) => x.switch_name && sws.has(x.switch_name)).map((x) => x.id));
      // 設計図（compose_plan・compose_roles）は判断を新しく作った番にしか作られない＝COMPOSE_PLAN_REUSE（#673）の直しに結ぶ
      // 2026-11-24 統括役: 設計図を読むだけの作る側の行（turn_read 等）は #673 に寄せず、本来の部品の行に結ぶ
      if (/^conductor\.compose_(plan|roles)$/.test(row)) for (const x of open.filter((y) => y.switch_name === "COMPOSE_PLAN_REUSE")) ids.add(x.id);
      // 台帳の題にその地図の行の id がある行（受け持ちの欠けとして足した行 等）
      for (const x of open.filter((y) => y.title.includes(row))) ids.add(x.id);
      // 今どこの物差し（next.situation_grasp）は台帳 #657
      if (row === "next.situation_grasp") for (const x of open.filter((y) => y.id === 657)) ids.add(x.id);
      out.push({ duty: r.name, owner: r.owner, stage: s, row, items: [...ids].sort((a, b) => a - b) });
    }
  }
  return out;
}
/** 土台ごとの済んだ段の数（0〜3・毎朝の1枚の core:conductor_duty:f:<id>） */
export function dutyDoneCount(r: DutyResult): number {
  return (["have", "use", "reflect"] as DutyStage[]).filter((s) => r.stages[s].state === "済").length;
}
/** 前に書いた日からの変わり: 済んだ段が増えた・減った土台 */
export function dutyChanges(res: readonly DutyResult[], prev: Readonly<Record<string, number>>): { up: string[]; down: string[] } {
  const up: string[] = [], down: string[] = [];
  for (const r of res) { const p = prev[r.id]; if (p == null) continue; const n = dutyDoneCount(r); if (n > p) up.push(`${r.name}（${p}→${n}）`); else if (n < p) down.push(`${r.name}（${p}→${n}）`); }
  return { up, down };
}
