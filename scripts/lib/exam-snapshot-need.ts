// scripts/lib/exam-snapshot-need.ts — スイッチが効くのに要る行が試験の写し（problems.json の ledger）に有るか・on の回で部品の印が出たか（純関数・LLM/DB なし）
// 2026-11-27 作業員A（台帳 #683・作業員L の #803 試験の辞書 scripts/lib/exam-dictionary.ts が import する・表は1つ）
//   ① SNAPSHOT_NEED: スイッチ → 要る行（複数は全部要る＝AND）。snapshotHas で problems.json の ledger[table]（{ ago, row }）を見る
//   ② reachGateOf: on にした回で目当ての材料の印（material_marks）が出た問題だけを比べる。届いた数が少なければ結果を出さず「届かず」（統括役 11/27 の頼み）
//      11/26 の晩の a-cpf 4本で約束の流れの1行（check_promise_flow）が届いたのは q203・q468 の2回だけ＝効くはずの問題で部品が動かないまま比べていた
export type SnapshotNeed = { table: string; where?: Record<string, string>; min: number };
export const SNAPSHOT_NEED: Record<string, SnapshotNeed[]> = {
  BRAIN_PICKUP_PROMISE_FLOW: [{ table: "property_pickups", where: { status: "pending" }, min: 0 }, { table: "aix_usage_logs", min: 0 }],
  PICKUP_WHY_TO_BRAIN: [{ table: "property_pickups", where: { status: "sent" }, min: 1 }],
  PICKUP_WHY_PENDING_MATCH: [{ table: "property_pickups", where: { status: "pending" }, min: 1 }, { table: "aix_usage_logs", where: { aix_type: "property_send" }, min: 1 }],
  SIP_JUDGE: [{ table: "sent_image_properties", min: 1 }],
  SIP_WHY_TO_BRAIN: [{ table: "sent_image_properties", min: 1 }], // 2027-01-02 統括役（#2266 を昼の束に入れた時・SIP_JUDGE と同じ塊を段で開く＝同じ表が要る）
  AIX_STATE_CARD: [{ table: "aix_usage_logs", min: 1 }],
  BRAIN_CHECK_PROMISE_FLOW: [{ table: "aix_usage_logs", min: 0 }],
  // 2026-12-27 作業員W1（#1759 柱4）: 条件の地図の1行は前回の検索の記録（search_audits）が要る。試験の写し（brain-exam-add の LEDGER_TABLES）に search_audits は無い＝今は試験できない（写しに入れて、試験の回の読み止め condition-map-brain.conditionMapExamRun を外すのが先）
  CONDITION_MAP_LINE: [{ table: "search_audits", min: 1 }],
};
/** 写しに要る行が有るか（純関数・min 0 の行は表が写っていれば良い） */
export function snapshotHas(needs: readonly SnapshotNeed[], ledger: Record<string, unknown> | null | undefined): boolean {
  if (!ledger) return false;
  return needs.every((n) => {
    const rows = ledger[n.table];
    if (!Array.isArray(rows)) return false;
    const hit = rows.filter((r) => { const row = ((r as { row?: Record<string, unknown> })?.row ?? {}) as Record<string, unknown>; return Object.entries(n.where ?? {}).every(([k, v]) => String(row[k] ?? "").split("/")[0] === v); });
    return hit.length >= n.min;
  });
}
/** スイッチ → on の回で目当ての材料の印（material_marks の欄）。印の無い部品は無い＝「判定できない（印を足すのが先）」 */
export const SWITCH_TARGET_MARK: Record<string, string> = {
  BRAIN_CHECK_PROMISE_FLOW: "check_promise_flow", BRAIN_PICKUP_PROMISE_FLOW: "pickup_promise_flow", APPLY_ROUTE_BACKPLAN: "route_backplan",
  AIX_BOUNDARY_LINE: "aix_boundary", AIX_DICTIONARY_LINE: "aix_dictionary", CHAIN_INSIGHT_LINE: "chain_insight", AIX_STATE_CARD: "aix_state_card",
  PICKUP_WHY_TO_BRAIN: "pickup_why", PICKUP_WHY_PENDING_MATCH: "pickup_why_pending", STATION_STATE_LINE: "station_state",
  AREA_PLAN_LINE: "area_plan_line", // 2026-12-08 作業員D（エリアの1行を足した番だけ）
  UNSCORED_WISH_LINE: "unscored_wish_line", // 2026-12-08 作業員C（#790・点に入らない希望の1行を足した番だけ）
  MOVE_IN_PAST_LINE: "move_in_past_line", // 2026-12-08 作業員C（過ぎた入居の希望の1行を足した番だけ）
  MOVE_IN_LINE: "move_in_line", CUSTOMER_KARTE: "customer_karte", BRAIN_ESTIMATE_REACTION: "estimate_reaction", // 2026-11-28 作業員L（見積の後の反応の型を足した番だけ）
  BRAIN_MATERIAL_PARALLEL: "material_parallel", SEARCH_CHOICE_TWO_MODE_SPLIT: "search_choice_two_mode", CONDUCTOR_INTAKE_STAFF_REFRESH: "intake_staff_refresh", BRAIN_MATERIAL_MISS_NOTE: "material_miss_note", ACK_SOFT_NEXT: "ack_soft_next", // 2026-11-27 作業員L（#818 案 A） // 2026-11-27 作業員L（材料の読みを並べる・プロンプトは同じ＝記録の印だけ）
  COND_PICKUP_SENT_FIRST: "cond_pickup_sent_first", TWO_STAGE_SCREENING_NO_REWRITE: "screening_no_rewrite_turn", // 2026-11-27 作業員L（印を足す順の1番目） // 2026-11-27 作業員L（#806 お客様のカルテ） // 2026-11-27 作業員L（入居の時期と期限の1行）
  // 2026-11-27: 印なしだった3部品に印を足した（brain-core・on の時だけ）
  UNANSWERED_ASKS_LINE: "unanswered", // 2026-11-27 #814 まだ答えていない事
  AIX_MOVEIN_ABOUT_PICKER: "movein_about", // 2026-12-11 作業員C（竹内さん 58ae93f3）: on で退去予定でない物件の入居日の問いの番（場面の証拠 about_move_in）
  SENT_SCOPE_EQUIPMENT_AIX: "sent_scope_equipment", // 2026-12-08 作業員L2（竹内さん KB 379f3ca0）: on で送った物件の中の設備の問いの番（材料の1行）
  SEARCH_MODE_AREA_READING: "search_mode_area_reading", // 2026-12-09 作業員L2: on で希望エリアの読みの1行が材料に入った番
  PREF_MAP_BRAIN: "pref_map_material", // 2026-12-09 作業員C: on で地図の材料を足した番（prefMapMarkInto の印・試験の道でも立つ。保存の印 pref_map は試験では立たない）
  SEARCH_RESULT_PREF_LINE: "search_result_pref_line", // 2026-12-09 作業員L2（pref_map ⑥）: 送れる候補と地図の必須の1行が材料に入った番
  SEARCH_MODE_BRAIN: "search_mode", // 2026-12-08 作業員L 2代目（竹内さん 12/08 検索の形）: on で物件出しの客がいる番（材料の1行と出力の欄）
  PROMISE_PICKUP_NO_CHECK_CLOSE: "overdue_pickup_strict", PROMISE_ESTIMATE_KEEP_ALT: "estimate_keep_alt", // 2026-12-02 作業員L 2代目（#78・#69）
  PROMISE_CHECK_NO_SENT_CLOSE: "overdue_check_strict", PROMISE_CALL_VIEW_FULFIL: "overdue_call_view", // 2026-11-28 作業員L（#856・#669・期日超えの約束の材料に入った番だけ）
  PROMISE_DUE_BUSINESS_DAYS: "overdue_business_days", // 2026-12-02 作業員L（遅れの照らし・週末をまたいだ既定72h）: on で期日超えの約束の材料を読んだ番
  PROMISE_DUE_WEEK_WORDS: "overdue_week_words", // 2026-12-04 作業員L 2代目（#952）: on で期日超えの約束の材料を読んだ番（週末まで・来週中の期限）
  CONDUCTOR_DEAL_FLOW_LINE: "deal_flow_intake", DEAL_FLOW_PRE_APPLY_LINE: "deal_flow_pre_apply", // 2026-11-28 作業員L（#728 ③ 成約データの1行・入口と申込準備の手前の駅）
  // 2026-11-29 作業員L（built_off の仕分け 2A・統括役の決め）: 1本ずつの組の前の印
  COMPANY_FACT_PAYMENT_TRANSFER_FIRST: "payment_transfer_first", // 2026-11-29 支払いの文の順
  BRAIN_DEEP_RECHECK: "deep_recheck_due",
  BRAIN_DEEP_RECHECK_MULTI_ASK: "deep_recheck_due", // 2026-12-05 作業員A（読み直しの理由がある番・BRAIN_DEEP_RECHECK と同じ印） // 2026-11-29 作業員L（印を足す順）: 読み直す理由がある番（off の時も付く）
  REACTION_PASS_WIDE: "pass_wide", LEDGER_ESTIMATE_DECL_WIDE: "estimate_decl_wide", // 2026-11-30 作業員L（#878 ② の照らし・台帳の読みが今までと違った番だけ）
  LEDGER_SAGASU_PROMISE: "sagasu_promise", // 2026-12-23 作業員W2（fb9b0e79・台帳が網に当たらない「探させて頂きます」を探す約束と読む通がある番だけ）
  FURTHER_DISCOUNT_THANKS_SKIP: "further_discount_thanks", // 2026-12-10 作業員C（割引へのお礼だけの番＝off でも付く）
  PROCEDURE_MATERIAL_FRESH: "procedure_material_stale", // 2026-12-10 作業員C（資料の入居時期が古い番＝off でも付く）
  FC_NG_EXCLUDE_ASKED: "fc_ng_asked", // 2026-12-10 作業員C（書き手の側の印・聞かれた物件を名簿から外せる番＝off でも付く）
  FINAL_CHECK_GATE: "fc_gate_skip", // 2026-11-29 晩 作業員L（#884 書き手の側の印・結果の行の draft.marks・省ける候補と判定した番＝off でも付く）
  SENT_CONFIRMED_NOTE: "sent_confirmed", VIEWING_CONFIRMED_ACK_WAIT: "viewing_confirmed_ack", // 2026-11-29 晩 作業員L（印を足す順・#69・#88・on で1行を足した番だけ）
  BRAIN_SEVEN_FIELDS: "seven_fields", SITUATION_TIMELINE_WIDE: "timeline_wide", BRAIN_GUARANTOR_WORDING: "d1103_n20",
  TIME_MAP_LINE: "time_map", // 2026-11-27 #808（2026-12-09 作業員C: brain-core に配線・印 time_map＝1行の字数）
  TIME_MAP_VIEWING_ALIGN: "time_map_viewing_conflict", // 2026-12-09 作業員L2代目（1=1つにそろえた・2=決まらず注・TIME_MAP_LINE と一緒に on）
  TIME_MAP_MGMT_CLOSED_LINE: "mgmt_closed_line", // 2026-12-09 作業員L2代目（1=休みの日・2=営業時間外）
  BACKPLAN_TO_WRITER: "backplan_to_writer", BACKPLAN_NEXT_STONE: "backplan_next_stone",
  ACK_PICKUP_AIX_PATH: "ack_pickup_path", BRAIN_RULE6_OPEN_PROMISE: "rule6_open_turn", APPLY_ROUTE_NEXT_BY_TURN: "route_next_by_turn", APPLY_ROUTE_NEXT_SHADOW_MARK: "route_next_by_turn_shadow" /* 2026-12-15 作業員W3（#617・off の番で選び直しが当たる番の影の印） */,
  MINDSET_GAP_NEAR_ONLY: "mindset_gap_leaf", // 2026-12-11 作業員C（作業員L2代目 65abf7ecc の心の読みの葉・葉を作った番だけ・customer-mindset.normalizeMindset の ctx.marks）
  APPLY_ROUTE_INTEREST_LEAF: "interest_leaf", // 2026-12-11 作業員C（作業員L2代目 65abf7ecc の関心の葉・葉で次の一手を選び直した番だけ・interest-leaf.routeEvidenceMarks）
  BRAIN_AIX_REGISTRY_FACTS: "aix_registry_facts", // 2026-12-27 作業員W1（#1771・表の事実の行がブレインの AIX の一覧に届いた番・aix-registry-facts.registryFactsMarkInto）
  AIX_CATALOG_DECIDED: "aix_catalog_decided", // 2026-12-27 作業員W1（#1943・竹内さんの今の決めの文と分かれ道が AIX の一覧に届いた番・aix-catalog-decided.catalogDecidedMarkInto）
  AIX_MOVEIN_DOC_ROUTE: "movein_doc_route", // 2026-12-31 作業員W1（#2168・入居日の資料の分かれ道が付いた番 1〜7／入居日の場面で資料を読めていない番 9・aix-movein-about.moveInAboutMarks）
  AIX_CATALOG_ABOUT_SIBLINGS: "aix_catalog_about_siblings", // 2026-12-31 作業員W1（#2125 案5・設備について（sent_equipment）の行か境目の線が AIX の一覧に届いた番・aix-catalog-about-siblings.aboutSiblingsMarkInto）
  AIX_FLOW_OLD_MAP_DROP: "core_aix_history", // 2026-12-30 作業員W1（#1727 案④ (0)）: 外す部品なので「足した番」の印は無い。流れの注そのものの印（core_aix_history＝注の字数・中心の材料の印）を目当てにする＝注がある番（直近の AIX がある）だけを比べる。外れたかは off と on の字数の差で見る（直近の AIX の種類が古い表に無い番は差 0）
  BRAIN_AIX_PICKER_MAP: "aix_picker_map", // 2026-12-11 作業員G（子のピッカーの1行が AIX の一覧に届いた番・aix-picker-map-mark.pickerMapMarkInto）
  // 2026-11-27 作業員A（統括役の頼み・L の switch-mark-coverage で止まった2本と、今朝「印なし」だった2本）
  SUBSTATE_CONTEXT: "substate_context", // 細かい状態を前提つきで読んだ番（外した番は substate_context_dropped も）
  ROUTE_STATION_FROM_RECORD: "route_station_unify", // まだ配線していない（route-station-unify.ts）。配線する時に同じ名前の印を付ける
  FIRST_CONTACT_READY_TWO_STAGE: "first_contact_two_stage", // 初回で条件が揃った番にピックアップの約束の2段を作った番
  // 2026-11-27 作業員A（L の昼の届きの確かめで「印なし」だった A の持ち物）
  BRAIN_MESSAGE_PLAN: "message_plan", // 1通の計画が出た番
  CONDUCTOR_EXCHANGE_LEDGER: "exchange_intake", // 入口の統括に照らし合わせの1行を渡した番（ブレインの材料の側は CONDUCTOR_EXCHANGE_LEDGER_BRAIN＝exchange）
  CONDUCTOR_EXCHANGE_LEDGER_BRAIN: "exchange",
  CONDUCTOR_TODOS: "conductor_todos", // やる事の一覧の記録を作った番
  CHECK_NOW_POSSIBLE_LINE: "check_now_possible",
  PICKUP_FIT_NOW_LINE: "pickup_fit_now", // 2026-11-27 #821 送れる候補が今の条件にも合うか // 2026-11-27 #821 今確かめられるか（事実の1行を足した番）
  VACATE_VIEWING_HOLD_FIRST: "vacate_viewing_hold", // 2026-11-27 #830 退去予定の部屋の内覧が7日以内で材料の1行を足した番
  SCREENING_SIGNAL_BRAIN_FIRST: "screening_signal_brain_first", // 2026-11-28 #169 審査の問いでブレインが AIX なしと言い、S3 の信号で埋めなかった番
  SILENT_SINCE_OURS_LINE: "silent_since_ours", // 2026-11-28 #805 最後がこちらの通で 24〜48時間返事が無い事実の1行を足した番
  ROUTE_MOVE_IN_LATER_SPLIT: "route_move_in_later_split", // 2026-11-28 #737 分かれ道 入居時期が先 で次の一手を替えた番（1＝今から探す・2＝時期の約束）
  VIEWED_STATE_LINE: "viewed_state", // 2026-11-28 #739 内覧後の駅の状態の1行を足した番
  VIEWING_SCHEDULED_STATE_LINE: "viewing_scheduled_state", // 2026-12-09 作業員D #739 内覧予定の駅の状態の1行を足した番
  MOVE_IN_LATER_STATE_LINE: "move_in_later_state", // 2026-12-09 作業員D #739 入居まで約110日の線の内の1行を足した番
  NEW_ARRIVAL_WAIT_STATE_LINE: "new_arrival_wait_state", // 2026-12-09 作業員D #739 の残り 新着待ちの約束から何日・約束の後の条件の言い直しの1行を足した番
  ROUTE_ESTIMATE_NEXT_REPLY: "route_estimate_next", // 2026-11-28 #804 見積の駅の次の一手の候補を返信へ替えた番
  CHECK_ORDER_GUIDE: "check_order_guide", // 2026-11-27 #818 竹内さんの P0 7d6fe3eb（確かめる順番となぜの1行を材料に足した番）
  EQUIPMENT_WISH_LOOKUP: "equip_wish", // 2026-11-29 作業員A（試験の要る物で効く問題がある物の印・brain-core の material_marks.equip_wish＝設備の希望の1行を足した番）
  MOVE_IN_GENERAL_QUESTION_LINE: "move_in_general", // 2026-11-29 作業員A（#876・brain-core の material_marks.move_in_general＝物件を指していない入居時期の問いの1行を足した番）
  CONTRACT_TERMS_SCREENING_GUARANTOR: "contract_screening_guarantor", // 2026-11-29 作業員A（#882 ②・審査の通りやすさの問いから保証会社の行を読んだ番）
  CONTRACT_TERMS_ALL_SENT: "contract_all_sent", // 2026-11-29 作業員A（#882 ⑤・brain-core の material_marks.contract_all_sent＝送った物件の全体を並べた番）
  BRANCH_SPLIT_LINE: "branch_split", // 2026-11-30 作業員A（#752・分かれ道×前の通の種類で決まる組の記録の1行を足した番）
  BRAIN_MATERIAL_FETCH: "material_fetch_got", // 2026-11-30 作業員A（built_off の印・#124・ブレインが無いと書いた材料を取りに行って取れた数）
  CONTRACT_TERMS_PET_CLEANING: "contract_pet_cleaning", // 2026-11-30 作業員A（built_off の印・#374・契約条件の網がペット・クリーニング代を受け持った番）
  SEND_COMBO_TABLE: "send_combo", // 2026-11-30 作業員A（built_off の印・#407・返信と AIX の組を記録した番）
  APPLY_ROUTE_ACK_SETUP_NOT_TODAY: "route_ack_setup_not_today", // 2026-11-30 作業員A（built_off の印・#871・段取りの後のお礼で次の一手を選び直した番）
  APPLY_ROUTE_GREETING_SENT_SKIP: "route_greeting_sent_skip", // 2026-11-30 作業員A（built_off の印・#872・今日ご挨拶を送った番で次の一手を選び直した番）
  CONDUCTOR_FOCUS_GUARD: "focus_guard", // 2026-11-30 作業員A（built_off の印・#73・触れない話題の決まりが入口の統括の指示文に入った番）
  BRAIN_OPENER_SCHEMA: "opener_schema", // 2026-11-30 作業員A（built_off の印・#133・ブレインが書き出しの欄に答えた番）
  BRAIN_ROUTE_TYPE_MATERIAL: "route_type_material", // 2026-11-30 作業員A（built_off の印・#155・番の型の材料を足した番）
  FIRST_CONTACT_SELF_SEND_REPLY: "first_contact_self_send", // 2026-11-30 作業員A（built_off の印・#248・初回にお客様が物件を送ると言った番を返信にした）
  BRAIN_FAST_SLOW: "fast_slow", // 2026-11-30 作業員A（built_off の印・#254・速く（1）・じっくり（2）に分けた番）
  BRAIN_SCREENSHOT_SPEAKER: "screenshot_speaker", // 2026-11-30 作業員A（built_off の印・#468・スクショの話し手の札を付けた行の数）
  CHECK_RESULT_STATE: "check_result_state", // 2026-11-30 作業員A（built_off の印・#615・確認の結果の状態の行を足した番）
  SUBSTATE_MATCH_ADD: "substate_also_at", // 2026-12-31 作業員W2（#2175 ③-3 (a)・足す行で判断書の合うにした番も brain-core の同じ印 substate_also_at・記録だけ）
  ROUTE_SUBSTATE_ALSO_AT: "substate_also_at", // 2026-11-30 作業員A（built_off の印・#619・駅の中の状態を隣の駅として合わせた番）
  VIEWING_LAPSED_BRANCH: "route_lapsed_viewing", // 2026-11-30 作業員A（built_off の印・#621・内覧が流れた分かれ道を開いた番）
  ACK_FORM_COUNT_WITH_AIX: "ack_form_count_aix", // 2026-11-30 作業員A（built_off の印・#625・了承の番の数の1行が材料に入った番）
  SIP_JUDGE: "pickup_why_sip", // 2026-11-30 作業員A（built_off の印・#648・画像の読みから足した物件の数（印は前から有る））
  SIP_WHY_TO_BRAIN: "pickup_why_sip", // 2027-01-02 統括役（#2266 を昼の束に入れた時・switch-mark-coverage で落ちた所）: 同じ塊（brain-core の materialMarks.pickup_why_sip = fromSip）を段で開く＝同じ印
  BRIEF_READ_EXTRA: "brief_read_extra", // 2026-11-30 作業員A（built_off の印・#674・指示書に入った読む口の数）
  AIX_CATALOG_LEARNED: "aix_catalog_learned", // 2026-12-01 作業員A（#367・ブレインの一覧のピッカーの行に学んだ1行を添えた番）
  AIX_DESK_COMMAND: "aix_desk_recheck", // 2026-12-01 作業員A（#332・AIX の統括が on で読み直しの口へ回した番）
  AIX_DESK_PROMISE_RECHECK: "desk_promise_recheck_due", // 2026-12-24 作業員W2（机の差し戻し promise の番・off の時も付く）
  STATION_OURS_SPLIT_LINE: "station_ours_split", // 2026-12-01 作業員A（駅×前の通の種類の記録の1行を足した番）
  AIX_DESK_REVIEW_REPLY: "aix_desk_review", // 2026-12-01 作業員A（AIX の連携の地図の土台①）
  CONDUCTOR_FOCUS_TO_BRAIN_WIDE: "focus_brain_wide", // 2026-12-01 作業員A（統括→ブレインの受け渡し 案1）
  BRAIN_OWNER_BOOK: "owner_book_cards", // 2026-12-01 作業員A（D の見つけ）: 考え方の本で引いたカードが材料に入った番（記録だけ）
  CONDUCTOR_ACK_KEEP_FOCUS: "focus_ack_keep", // 2026-12-01 作業員A（統括の層の外れ relation×T5）
  ACK_PICKUP_SEARCH_NOW: "ack_pickup_search_now", // 2026-12-01 作業員A（C の調べ・pendingPromise の7問）
  ESTIMATE_MULTI_PROPS: "estimate_multi_props", // 2026-12-02 作業員A（C の見積書の取り違え A 型）
  CURRENT_PROPERTY_NAME_REPAIR: "current_property_name_repair", // 2026-12-02 作業員A（C の見積書の取り違え B 型）
  AIX_DICTIONARY_FULL: "aix_dictionary", // 2026-12-04 作業員A（#688 の続き・辞書の1行が出た番・AIX_DICTIONARY_LINE と同じ印）
  AIX_BOUNDARY_PREVAIX: "aix_boundary", // 2026-12-02 作業員A（境目の1行が出た番・AIX_BOUNDARY_LINE と同じ印）
  PREVAIX_BOUNDARY_V2: "aix_boundary", // 2026-12-23 統括役（switch-mark-coverage が main で赤のままだった直し）: W1 12/13 の境目の1行の V2 の3行＝AIX_BOUNDARY_LINE の中で効く・同じ印
  PREVAIX_ESTIMATE_NARROW: "aix_boundary", // 2026-12-23 統括役（同上）: W1 12/13 の境目の1行の見積の語の読みの前の剥がし＝AIX_BOUNDARY_LINE の中で効く・同じ印
  BRANCH_SPLIT_PREVAIX: "branch_split", // 2026-12-02 作業員A（分かれ道の分けの1行が出た番・BRANCH_SPLIT_LINE と同じ印）
  AIX_LINK_TO_INTAKE: "aix_link_intake", // 2026-12-02 作業員A（AIX の連携の地図の⑤-1）
  BRAIN_FRESH_VOLATILE_LAST: "fresh_volatile_last", // 2026-12-02 作業員A（今回の層の材料を分けた番）
  OVERDUE_NUDGE_RULE_LINE: "overdue_nudge_rule", // 2026-12-02 作業員A（#64）
  PROPERTY_CONDITION_TIERS: "condition_tiers", // 2026-12-02 作業員A（ブレインに条件の段の1行を渡した番・brain-pickup-tiers）
  RENT_SECOND_TIER: "condition_tiers", // 2026-12-08 夜 作業員D（第二希望の家賃・条件の段の第二の段の家賃が変わる＝ブレインに条件の段の1行を渡した番と同じ印）
  SECOND_PREF_CUSTOMER_ONLY: "condition_tiers", // 2026-12-27 統括役（言った第二希望だけ・推測の第二の段を作らない＝条件の段の第二が変わる＝ブレインに条件の段の1行を渡した番と同じ印）
  CUSTOMER_KARTE_TIERS: "customer_karte", // 2026-12-02 夜 作業員L 2代目（カルテの欄を段から作った番も customer_karte の印・本文の「（第一）」で見分ける）
  BRAIN_TIERS_KEEP_PICKUP_AIX: "tiers_keep_pickup_aix", // 2026-12-02 夕 作業員A（q547・q549）
  AIX_SET_ACK_TURN: "aix_set_ack", // 2027-01-02 統括役（#2307）: 約束の返信は済み・お客様はお礼だけの番（スイッチを除いた条件で立つ＝off/on の比べで当たる番だけを比べる）
  ALL_REPLY_KEEP_SEARCH_NOW: "search_now_keep_aix", // 2026-12-30 作業員W1（#598 ③）: 探す今の番で今までの守りが無い時に守る扱いにした番（12/31 の晩の off/on の届いたかの見張り）
  FIRST_CONTACT_AREA_ASK: "first_contact_area_ask", // 2026-12-02 夜 作業員A（q481）
  COMPANY_FACT_CHECK_DIRECT: "company_fact:proxy_two_person_check", // 2026-12-02 作業員A（二人入居・ライフラインの事実が材料に出た番＝company_fact:<id> の印）
  COMPANY_FACT_BROKERAGE_FEE: "company_fact:brokerage_fee_sumora", // 2026-12-02 作業員A
  COMPANY_FACT_SWITCH_AGENCY: "company_fact:switch_from_other_agency", // 2026-12-02 作業員A
  MINDSET_FRESH_READ: "mindset_fresh", // 2026-12-01 作業員A（棚卸しの作り直し・前回の温度感を外した番）
  COMPANY_FACT_PROACTIVE: "company_fact_proactive", // 2026-12-01 作業員A（棚卸しの作り直し・先回りの会社の事実の字数）
  UPTAKE_TO_AIX_DESK: "uptake_desk", // 2026-11-30 作業員A（訴求・AIX の統括に受け取られ方の1行を足した番）
  EQUIP_INSTALL_ONLY_SPLIT: "equip_install_only", // 2026-11-30 作業員A（#479・設備の答えで設置可の書き方だけの項目を言い分けた数）
  EQUIP_TEXT_LOOSE: "equip_text_loose", // 2026-11-30 作業員A（#479・設備の質問の答えで資料の言い換えから有るに上げた項目の数）
  SUBSTATE_FACT_LINE: "substate_fact", // 2026-11-30 作業員A（#687・駅の中の状態を事実の1行だけ渡した番）
  AIMS_AFTER_AIX_TOO: "aims_after_aix", // 2026-11-30 作業員A（#687・AIX の番でも状態の狙いを meta.turn_aims_after に残した番）
  BROUGHT_CHECK_PENDING_BRANCH: "brought_check_pending", // 2026-11-30 作業員A（#657・brain-core の material_marks.brought_check_pending＝持ち込みの確認の約束が開いていて地図の分かれ道を開いた番）
  AIX_USAGE_CONTEXT_LINE: "aix_usage_context", // 2026-11-30 作業員A（#688・brain-core の material_marks.aix_usage_context＝同じ状況の竹内さんの一手の1行を足した番）
  PRORATED_RENT_LINE: "prorated_rent_line", // 2026-11-30 作業員A（#882 ③・brain-core の material_marks.prorated_rent_line＝日割を聞いた番に1日あたりの1行を足した番）
  COST_Q_OTHER_UNSENT: "cost_q_other_unsent", // 2027-01-02 作業員W2（#2253 の5歩目・#53）: brain-core の material_marks.cost_q_other_unsent＝費用の問いで ⑧ まだ送って頂いていない他の物件の分かれ道に入った番（cost-question-estimate.costQOtherUnsentMark）
  // 2027-01-02 作業員W2（#2253 の5歩目）: 部品が前から markSink に印を書いていたのに表に無かった3本（on-ready ①「印なし」・4歩目の2枚目の許しに誤って入れた）。どれも段で on の時だけ・当たった番だけ書く
  VIEWING_CHECK_OTHER_APPLICATION: "viewing_other_application", // #1432 viewing-other-application.viewingOtherApplicationFor（他の方の申込の話が直前にある内覧の依頼の番）
  ACK_HEAD_ADDON_ASK: "ack_head_addon_ask", // #1339 ack-head-addon-ask.applyAckHeadAddOnAsks（了承の頭の後の条件の言い足しを依頼に足した行の数）
  CURRENT_PROPERTY_CARRY: "current_property_carry", // #1532 current-property-carry.carryCurrentProperty（空・了承だけの番で前の番の今の物件を持ち越した番）
  BRAIN_AIX_CATALOG_MAP: "aix_catalog_map", // 一覧にボタン×情報の種類の表の頭の行が届いた番（aix-catalog-map.catalogMapMarkInto・off は頭の行が無い）
  BRAIN_ANSWER_ONLY_NOTE: "answer_only_note", // 答えるだけの番の材料の1行の字数（answer-only-brain-note.answerOnlyBrainLine）
  BRAIN_CHECK_RESULT_TURN: "check_tag_line", // 確認の札の材料の1行の字数（check-tag.checkTagMarkInto・overdue-nudge-line から）
  BRAIN_COND_OBJECT_SOURCE: "cond_object_source", // 条件の変更の種類を消した番（brain-cond-object-source.applyCondObjectSource・候補の印 cond_object_cand は影の比べ用）
  FIRST_CONTACT_SNS_DETAIL_CHECK: "first_contact_sns_detail", // 初回の SNS の物件の詳細の依頼で AIX を物件確認したにした番（2段を外した番は first_contact_sns_detail_two_stage・表は1つだけ持つ）
  VIEWING_ADD_SENT_DIRECT: "viewing_add_sent", // 決まった内覧に送った物件も見たいと言った番の材料の1行の字数（viewing-add-sent.viewingAddSentBrainLine）
  BRAIN_RELATIVE_DATES: "relative_dates_note", // 2027-01-02 作業員W2（#2253 の5歩目・#211）: 日付の距離の材料の1行を足した番の字数（relative-dates.relativeDatesBrainNoteFor・brain-core は入れ物を渡すだけ）
  TWO_STAGE_STAMP_ACK: "two_stage_stamp_ack", // 2027-01-02 作業員W2（#2253 の5歩目・#97）: two-stage のピックアップの約束の直後のお礼の分かれ道に来た番（スイッチを除いた条件・brain-core は markSink を渡すだけ）
  TWO_STAGE_ACK_NO_CHECK: "two_stage_ack_no_check", // 2027-01-02 作業員W2（#2253 の5歩目・#229）: two-stage の物件確認の約束で問いの無いお礼・了承だけの番
  TWO_STAGE_EQUIP_DEFER_BRINGIN_ONLY: "equip_answer_first", // 2027-01-02 作業員W2（#2253 の5歩目・#1336）: 送った・確かめた部屋の設備の問い（持ち込みなし・確認の約束以外）の番
  BRAIN_SEARCH_COND_EXTRA: "search_cond_extra", // 2027-01-02 作業員W2（#2253 の5歩目・#1360）: 条件に NG か階の下限の値がある番（brain-search-cond-extra.searchCondExtraMark・brain-core は材料の印の式に足すだけ）
  GENERAL_MOVEIN_ANSWER: "general_movein_material", // 2027-01-02 作業員W2（#2253 の5歩目・#1335）: brain-core の material_marks.general_movein_material＝物件を指さない入居時期の問いの1行を足した番（部品は前から返していたが brain-core が捨てていた）
  PRORATED_TARGET_WIDE: "prorated_rent_line", // 2026-12-06 作業員A（#882 ③ の届き）: 部屋・月を広げて同じ1行が作れた番（同じ印・広げた所はログ prorated-rent:wide）
  APPLICATION_LINE_DOCS_ONLY: "application_line_docs_only", // 2026-11-30 作業員A（#882・brain-core の material_marks.application_line_docs_only＝書類だけの線で押下だけの会話が申込前になった番）
  COMPANY_FACT_RESIDENTIAL_ONLY: "residential_only", // 2026-11-29 作業員A（#881・brain-core の material_marks.residential_only＝住居用のみの事実を渡した番）
  COMPANY_FACT_VIEWING_AREA: "company_fact:viewing_area", // 2026-12-02 作業員A（会社の事実が材料に出た番の印 company_fact:<id>・f0c86c712）
  COMPANY_FACT_WHERE_AGENCY: "company_fact:other_company_viewing", // 2026-12-02 作業員A（広げた網で他社の内覧の事実が材料に出た番）
  BRAIN_DEMOTE_ANSWERABLE_DIRECT: "answerable_direct_fired", // 2026-11-28 届いた＝決め打ちが動いた番（食い違った番だけの demote_answerable_direct は差の印・11/27 の晩は印0で届いたか分からなかった）
  // 2027-01-02 作業員W2（#2253 Q4・統括役の決め イ）: 印なしだけが欠けの部品の印。on の時だけ立つ（off では立たない・app/lib/switch-acted-marks の表と two-stage）
  TURN_ELAPSED_TWO_CHOICE: "turn_elapsed_line", APPLY_READINESS_WIDE: "apply_readiness_wide", MATERIAL_PRIORITY: "material_priority_moved",
  BRAIN_READ_CANDIDATES: "read_candidates_on", TIMELINE_VIEWING_HOLD: "timeline_viewing_hold", BROUGHT_SCREENING_NO_PROMISE: "brought_screening_no_promise",
  CONTRACT_TERMS_PARKING_REQUEST: "contract_terms_parking", BRAIN_OWNER_BOOK_ONLY_BASE: "owner_book_only_base", VIEWING_NO_VIEW_ONE_PROPERTY_APPLY: "viewing_no_view_apply", APPLY_INTENT_CHECK_FIRST: "apply_check_first", VIEWING_LAPSED_FROM_HISTORY: "lapsed_from_history", ESTIMATE_CHECK_FIRST_WIDE: "estimate_check_first_wide",
  BRAIN_DEMOTE_SEARCH_EXHAUSTED: "demote_search_exhausted",
  CONDITION_TIERS_TURN_AGE_SIZE: "tiers_turn_age_size", // 2027-01-02 作業員W2（#2253 Q4 の残り・#1202）: 条件の段の1行にフォームの後の築年数・広さを添えた番だけ（brain-pickup-tiers・turn_line は on の時だけ）。検索の値は変えない＝物件検索の試験では効きが出ない
  BRIEF_FILL_FROM_TYPE: "brief_fill_from_type", // 2027-01-02 作業員W2（#2253 Q4・#465）: 答案の brain.conductor_brief から取る印（ROW_DERIVED_MARKS・on の枝だけが type_table を書く・CONDUCTOR_BRIEF が off なら指示書が無い＝届かない） // 2027-01-02 作業員W2（#2253 Q4・#40）: スイッチ自身が出し切りの上書きを下げた番だけ（off では立たない・override-demote の ownOnly）
  BRAIN_DEMOTE_SIGNAL_GUARANTOR: "guarantor_signal_fired", // 2026-12-16 作業員W1（保証会社の問いの信号が当たった番・記録だけ）
  BRAIN_DEMOTE_BROUGHT_ESTIMATE: "brought_estimate_material", // 2026-12-16 作業員W1（持ち込みの見積の材料を渡した番）
  BRAIN_DEMOTE_SIGNAL_ROOM_PHOTO: "room_photo_signal_fired", // 2026-12-16 作業員W1（室内写真の信号が当たった番）
  BRAIN_DEMOTE_CUSTOMER_WILL_SEND_VIEWING: "cws_viewing_fired", // 2026-12-16 作業員W1（持込の予告がブレインの内覧調整・待ち合わせを消しかけた番）
  BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3: "date_wish_s3_fired", // 2026-11-28 届いた＝内覧の日の希望・S3 の信号が動いた番（demote_date_wish_s3 は食い違った番だけ）
  SUBSTATE_MULTI_STATION: "substate_multi_station", // 2026-11-27 #804 細かい状態の出てよい駅を複数（足した駅の状態を材料の候補に入れた番）
  PROMISE_READ_UNIFIED: "promise_read_unified", // 2026-11-30 作業員L（A の #152）: 下書きの段で約束の統一の読みを書き手が読んだ数（row.writerMarks）
  BRAIN_FRESH_STABLE_ORDER: "fresh_stable_order",
  BRAIN_RAG_EXAMPLES: "rag_examples",
  BRAIN_PRIORITY_KB_SITUATION: "kb_situation", // 2026-12-01 作業員L（#902）: 状況で引いた竹内さんの決め（P1）の数 // 2026-12-01 作業員L（#888）: お手本を RAG の行に差し替えた番（数） // 2026-12-01 作業員L: 今回の層の並べ替えをした番（今回の層の全部の番＝効き目は答えの比べ）
  HOLD_NEW_ARRIVAL_PIERCE: "hold_new_arrival", // 2026-12-23 作業員W1（470df100）: 保留の番の新着の一言の読みを材料に足した番（decided-turn-close ③・字数）。書き手の側も同じ名の writer mark
  // 2026-12-24 作業員W1（統括役の決め）: decided-turn-close が本番の digest.mtk に書いている印なのに表に無く、届きを測れなかった3つ（見張りの影 (a)・試験の reachGate が使う）
  CHECK_PARTIAL_ACK_CLOSE: "check_partial_ack_close", // 募集なしの報告の後のお礼だけの番の締め（216ef0bb・357b2fb6・①）
  SECOND_RANK_WAIT_CLOSE: "second_rank_wait_close", // 2番手で申込中の「検討します」の番の締め（fa3c2889・5e6912d4・②）
  SECOND_RANK_DECLINE_CONTINUE: "second_rank_decline_continue", // 2番手で申込中に持ち込みを見送って「引き続き」の番の締め（46571924・④）
  BRAIN_MSG_WINDOW_UNITS: "msg_window_units", // 束ねた画像の行＋いつもの窓より多く読めた通の数（0＝off と同じ材料）
  // 2026-12-01 作業員D（#878・relation-wire.ts・入口の統括に関係の数の欄を渡した番＝欄の字数）
  RELATION_PROMISE_LINE: "relation_promise", RELATION_REPLY_SPEED_LINE: "relation_reply_speed", RELATION_DEEP_LINE: "relation_deep", RELATION_EFFECT_LINE: "relation_effect",
  BRAIN_AIX_FOLLOWS_PROMISE_ONLY: "follows_promise_only", // 2026-12-24 作業員W2（aix-follows-contract ④・見積書／物件確認した の AIX を依頼の約束に揃えた番だけ）
  APPEAL_POSITIVE_GUARD: "appeal_positive_guard", // 2026-12-27 作業員W2（#1903・前向きの語があったが訴求の読みで前向きと読まなかった番だけ・appeal-timing.appraisalGuardOf）
  APPEAL_POSITIVE_VIEWING_OPTIONAL: "appeal_viewing_optional", // 2026-12-29 作業員W2（#2008・物件を送った後の前向き×今ご案内できる部屋で、必須だった内覧の1文を材料にした番だけ・appeal-timing.VIEWING_OPTIONAL_SCENES）
  // 2026-12-27 作業員W1（#1759 柱4・統括役 12/27 2時台の 5)・既定 off・on の番だけ付く）: 呼ばれていなかった地図3つと条件の地図の1行の印
  CONDITION_MAP_LINE: "condition_map", // 条件の地図の1行を物件出しの条件の段の後ろに足した番（食い違いの欄の数・condition-map-brain）
  STRATEGY_TABLE_LINE: "route_strategy", // 作戦の表の候補を地図の文に足した番（候補の数・route-map-extras → interest-leaf.routeEvidenceMarks）
  ROUTE_ARMS_LINE: "route_arm", // 駅の中の腕の1行を足した番（1）
  SCENE_TREE_LINE: "scene_tree", // 大きな地図の木の1行を足した番（読んだ節の深さ）
  PROPERTY_STAGE_LINE: "property_stage", // 2026-12-28 作業員W1（#1971 ③）: 物件ごとの段の1行を地図の文に足した番（一番上の段 2〜5・route-map-extras → interest-leaf.routeEvidenceMarks）
  STATION_EXPECT_LINE: "station_expect", // 2026-12-28 作業員W1（#1964）: 駅の想定の1行を地図の文に足した番（元 1 竹内さん本人・2 磨いた従業員・3 上の段へ戻した・route-map-extras → interest-leaf.routeEvidenceMarks）
  MAP_TREE_LINE: "map_tree", // 2026-12-28 作業員W1（#2004 ④）: 木の節の1行を地図の文に足した番（読んだ段 1 駅・2 駅:場面・3 お客様の通・route-map-extras → interest-leaf.routeEvidenceMarks）
  MAP_TREE_ROUTES_LINE: "map_tree_routes", // 2026-12-28 作業員W1（#2003）: 逆算の道の1行を地図の文に足した番（並べた道の数 1〜5・route-map-extras → interest-leaf.routeEvidenceMarks）
  MAP_TREE_ROUTES_FIT: "map_tree_routes_fit", // 2026-12-29 作業員W1（#2003 手5）: 道の当てはめの1行を地図の文に足した番（並べた道の数＝当てはまりそう・少ない・数で外せる の計 1〜・route-map-extras → interest-leaf.routeEvidenceMarks）
  BRAIN_ROUTE_FIT: "brain_route_fit", // 2026-12-30 作業員W1（#2003 L2 の2段目）: 道の当てはめの1行の後ろにブレインが道ごとに判断する道の名前を足した番（見せた道の数 1〜5・段を落とした番は brain_route_fit_dropped）
  NEAR_MAP_KEY: "near_map_key", // 2026-12-28 作業員W2（#1890 A・統括役の決め）: on で入口の意見を地図の重みで並べ直し、材料の1行が今の1行と替わった番だけ（near-map-key.nearMapMarksOf・brain-core の受け取りの次の1行）
  BRAIN_READ_FIRST: "read_first", // 2026-12-29 作業員W1（#2064 案2）: ブレインを2回呼んだ番（1 2回で決めた・3 2回で決めて ② の読みの駅が決まりの駅と違い両方を見せた・2 今の1回に合流）
  BRAIN_READ_INTAKE: "read_intake", // 2026-12-29 作業員W1（#2064 案1）: 入口の統括の ② の読みでブレインが決めた番（1 駅＝決まりの駅・3 駅が食い違った・2 今の1回に合流）
  BRAIN_READ_ORDER: "read_order", // 2026-12-29 作業員W1（#2064 案3）: 1回のまま答えの順（読み→駅→一手）で決めた番（1・3・2 は案1・案2 と同じ書き方）
};
/** 結果の行の印（brain.material_marks と、書き手の側の draft.marks を合わせる・純関数）。2026-11-29 作業員L（#884）
 *  2026-11-30 作業員L（統括役の頼み・A の #152）: 答案の row.writerMarks（下書きの段で書き手が読んだ数・例 promise_read_unified）も合わせる */
/** 2027-01-02 作業員W2（#2253 Q4・統括役の決め「off の時に印が立たない事を確かめる」）: on の時だけ立つ作りの印（switch-acted-marks の表・two-stage・override-demote の ownOnly）。
 *  朝の読み（night-results.readGroup）が、比べる元（off の側）の答案にこの印が立っていたら offMarked に出す＝作りの外れを晩ごとに見張る */
export const ON_ONLY_MARKS: ReadonlySet<string> = new Set(["turn_elapsed_line", "apply_readiness_wide", "material_priority_moved", "read_candidates_on", "timeline_viewing_hold", "brought_screening_no_promise", "demote_search_exhausted", "apply_check_first", "lapsed_from_history", "estimate_check_first_wide", "contract_terms_parking", "owner_book_only_base", "viewing_no_view_apply", "brief_fill_from_type", "tiers_turn_age_size"]);
/** 2027-01-02 作業員W2（#2253 Q4・統括役の決め イ＝meta から取る汎用の印）: 答案に既にある欄から取る印（本番のコードに口を足さない・答案の読みだけ）。
 *  brief_fill_from_type＝統括の指示書の要点・中期を型の表で埋めた番（conductor-brief の BRIEF_FILL_FROM_TYPE=on の枝だけが keyPointFrom／midFrom に type_table を書く） */
export const ROW_DERIVED_MARKS: Readonly<Record<string, (brain: Record<string, unknown>) => number>> = {
  brief_fill_from_type: (b) => { const aim = ((b.conductor_brief ?? null) as { aim?: { keyPointFrom?: unknown; midFrom?: unknown } } | null)?.aim; return aim && (aim.keyPointFrom === "type_table" || aim.midFrom === "type_table") ? 1 : 0; },
};
export function rowMarksOf(r: { brain?: { material_marks?: Record<string, unknown> | null } | null; draft?: { marks?: Record<string, unknown> | null } | null; writerMarks?: Record<string, unknown> | null }): Record<string, unknown> | null {
  const a = r.brain?.material_marks ?? null, b = r.draft?.marks ?? null, c = r.writerMarks ?? null;
  const d: Record<string, number> = {};
  if (r.brain) for (const [k, f] of Object.entries(ROW_DERIVED_MARKS)) { try { const n = f(r.brain as Record<string, unknown>); if (n > 0) d[k] = n; } catch { /* 印だけ */ } }
  if (!a && !b && !c && !Object.keys(d).length) return null;
  return { ...(a ?? {}), ...(b ?? {}), ...(c ?? {}), ...d };
}
/** 2026-12-01 作業員L（統括役の頼み）: A の書き手の印の表（scripts/lib/writer-marks-table.ts の SWITCH_WRITER_MARK＝スイッチ→{ mark, path: draft|aix }）も読む。
 *  A のコミットが入るまで表が無い枝では空（require を包む＝無くても落ちない）。印は答案の row.writerMarks（rowMarksOf が合わせる） */
export function writerMarkTable(): Record<string, string> {
  try { const m = require("./writer-marks-table") as { SWITCH_WRITER_MARK?: Record<string, { mark?: string }> }; return Object.fromEntries(Object.entries(m.SWITCH_WRITER_MARK ?? {}).filter(([, v]) => typeof v?.mark === "string").map(([k, v]) => [k, v.mark as string])); } catch { return {}; }
}
/** スイッチ → 目当ての印（ブレインの段 SWITCH_TARGET_MARK が先・無ければ書き手の段） */
export const targetMarkOf = (sw: string): string | null => SWITCH_TARGET_MARK[sw] ?? writerMarkTable()[sw] ?? null;
export type ReachRow = { id: string; marks: Record<string, unknown> | null | undefined };
export type ReachVerdict = { mark: string | null; reached: string[]; notReached: string[]; verdict: "比べる" | "届かず" | "印なし" };
/** on の回の行（問題 id と brain.material_marks）から、目当ての印が出た問題だけを比べる（純関数）。届いた問題が minReached より少なければ「届かず」 */
export function reachGateOf(sw: string, onRows: readonly ReachRow[], targets: readonly string[], minReached = 3): ReachVerdict {
  const mark = targetMarkOf(sw);
  if (!mark) return { mark: null, reached: [], notReached: [...targets], verdict: "印なし" };
  const reached = targets.filter((id) => onRows.some((r) => r.id === id && Number((r.marks ?? {})[mark] ?? 0) > 0));
  const notReached = targets.filter((id) => !reached.includes(id));
  return { mark, reached, notReached, verdict: reached.length >= minReached ? "比べる" : "届かず" };
}
