// app/lib/conductor-ownership.ts — 統括の受け持ち表（台帳 #662・竹内さん「統括をちゃんとできなければいけない」の続き・純関数・DB/LLM なし・記録だけ）
// 2026-11-26 作業員A（統括役の頼み）: 作った部品ごとに3段を毎朝数える
//   ① 持つ … その番の材料にあった（digest.mk＝material_marks のキーの並び）
//   ② 使う … MATERIAL_PRIORITY の先頭に来た（digest.mpr のキー）・判断がその材料の目印どおり（USED_MARKERS）
//   ③ 反映する … 判断の後に、目当ての AIX が実際に出た（aix_usage_logs の同じ会話・2時間の内）。返信が目当ての番は ③ を数えない（下書きの文に印が無い）
//   どの段にも印が無い部品は「欠け」として出す（台帳へ）。ブレインには効かない。
import { USED_MARKERS } from "./material-priority";

export type OwnRow = {
  key: string; name: string; owner: string;
  /** 材料のキー（material_marks・materialBlocks）。null＝ブレインの材料ではない（入口の読みへ渡す等）＝① の印が無い */
  mark: string | null;
  /** その番の目当ての AIX（null＝返信が目当て・undefined＝決められない） */
  want?: (d: Record<string, unknown>) => string | null | undefined;
  /** 2026-12-25 作業員W2（統括役 12/25 (c)）: ① 持つを材料の印でなく判断の記録（digest）から決める行（判断書の cdv 等・mark は null のまま） */
  has?: (d: Record<string, unknown>) => boolean;
  /** 2026-12-25 作業員W2（統括役 12/25 (c)）: ② 使うの目印（USED_MARKERS に行が無い部品の分・同じ形＝digest の最終の AIX と比べる・決められない番は null） */
  used?: (d: Record<string, unknown>) => boolean | null;
};
/** 逆算の計画の1手先の駅（digest.bpn）→ その駅の AIX（2026-12-26 W1 #1770: part-reach の勧めと同じ表を読むため export） */
export const BPN_AIX: Readonly<Record<string, string>> = { estimate: "estimate_sheet", viewing_arrange: "viewing_invite", viewing_scheduled: "meeting_place", apply_prep: "application_push", proposing: "property_send" };
/**
 * 2026-12-25 作業員W2（統括役 12/25 (c)「判断書の欄を、受け持ち表の『使う・反映』の印にする（conductor_todos のような印の無い部品の印も、ここから作る）」）:
 *   判断書（app/lib/conductor-decision.ts・meta.conductor_decision・CONDUCTOR_DECISION_RECORD）の短い形 digest.cdv.sg＝出所ごとの勧め
 *   （d＝AIX の統括の選び・m＝地図の次の手（"" は返信）・f＝気持ちの表の次・p＝優先の AIX・複数は + でつなぐ）を、ほかの目印と同じく
 *   最終の AIX（digest.aix）と比べる（竹内さんの一手に差し替えても同じ読み）。② 使う＝勧めどおりの手（勧めの AIX の鍵のどれか／返信の勧めに返信）・
 *   ③ 反映＝勧めの AIX（先頭）が2時間の内に出た（返信の勧めは数えない）。勧めの無い番は数えない。判断書が本番に出る前の番は数えない（cdv が無い）
 */
export type DecisionSource = "d" | "m" | "f" | "p";
const finalAixOf = (d: Record<string, unknown>) => String(d.aix ?? "").trim();
export function decisionSuggestOf(d: Record<string, unknown>, k: DecisionSource | "mt"): string | null {
  const c = d.cdv;
  const sg = c && typeof c === "object" ? (c as Record<string, unknown>).sg : null;
  const v = sg && typeof sg === "object" ? (sg as Record<string, unknown>)[k] : null;
  return typeof v === "string" ? v : null;
}
export function decisionSourceUsed(d: Record<string, unknown>, k: DecisionSource): boolean | null {
  const v = decisionSuggestOf(d, k);
  if (v == null) return null;
  const aix = finalAixOf(d);
  if (v === "") return aix === "";
  // 2026-12-29 作業員W2（#2055）: 地図の2段の一手（sg.mt＝約束を果たす AIX がある番）はこの番の返信（約束）も地図どおり（判断書 decisionMapHitOf と同じ読み）
  if (k === "m" && aix === "" && !!decisionSuggestOf(d, "mt")) return true;
  return !!aix && v.split("+").some((x) => !!x && aix.startsWith(x));
}
export function decisionSourceWant(d: Record<string, unknown>, k: DecisionSource): string | null | undefined {
  const v = decisionSuggestOf(d, k);
  if (v == null) return undefined;
  return v === "" ? null : v.split("+")[0] || null;
}
/** やる事の一覧（digest.td＝"答0/2,A0/1" の形）の AIX のやる事の数（一覧が無い番は null・2026-12-26 W1 #1770: part-reach が同じ読みを使うため export） */
export function todoAixCount(d: Record<string, unknown>): number | null {
  const td = typeof d.td === "string" && d.td ? d.td : null;
  if (!td) return null;
  const m = /(?:^|,)A\d+\/(\d+)/.exec(td);
  return m ? Number(m[1]) : 0;
}
/** conductor_todos の ② 使う: AIX のやる事がある番は最終が AIX・無い番は返信＝一覧どおり。
 *   一覧は最終の AIX からも足される（conductor-roles の initTurnTodos）ので、外れるのは「頼みを AIX と読んだのに最終が返信」等の番だけ＝弱い印
 *   （本番 12/22〜12/25 朝の3日・試しの会話を除く 135番: 合う 116・外れ 4・一覧なし 15）。本当に使ったかは一覧を読む所が要る（今は記録だけで読む所が無い） */
export function todosUsed(d: Record<string, unknown>): boolean | null {
  const n = todoAixCount(d);
  if (n == null) return null;
  const aix = finalAixOf(d);
  return n > 0 ? !!aix : aix === "";
}
/** conductor_todos の ③ 反映の目当て: AIX のやる事があり最終が AIX の番はその AIX（一覧に鍵が残らない＝最終の AIX で読む）・ほかは数えない */
export function todosWant(d: Record<string, unknown>): string | null | undefined {
  const n = todoAixCount(d);
  if (n == null) return undefined;
  const aix = finalAixOf(d);
  return n > 0 && aix ? aix : null;
}
export const OWN_ROWS: readonly OwnRow[] = [
  { key: "intake_route", name: "入口の駅（CONDUCTOR_INTAKE_ROUTE）", owner: "作業員A", mark: null },
  { key: "next_stone", name: "次の石（ROUTE_NEXT_STONE_LINE・未配線）", owner: "作業員A", mark: "next_stone" },
  { key: "chain_insight", name: "連鎖の見立て（CHAIN_INSIGHT_LINE）", owner: "作業員A", mark: "chain_insight" },
  { key: "route_backplan", name: "逆算の計画（APPLY_ROUTE_BACKPLAN）", owner: "作業員A", mark: "route_backplan", want: (d) => BPN_AIX[String(d.bpn ?? "")] ?? undefined },
  { key: "station_state", name: "駅の今の状態（STATION_STATE_LINE）", owner: "作業員A", mark: "station_state" },
  { key: "check_promise_flow", name: "確認の約束の流れ（BRAIN_CHECK_PROMISE_FLOW）", owner: "作業員A", mark: "check_promise_flow", want: (d) => (d.cpf ? (d.cpf === "a" ? "property_check_result" : null) : undefined) },
  { key: "pickup_promise_flow", name: "探す約束の後のお礼（BRAIN_PICKUP_PROMISE_FLOW）", owner: "作業員A", mark: "pickup_promise_flow", want: (d) => (d.ppf ? "property_send" : undefined) }, // 2027-01-02 統括役（#2307）: 候補の記録が無い番（n）も 12/31 の決め 4caa9324 で【物件ピックアップした】
  // 2026-12-16 作業員W1（#1366・統括役の決め）: aix_boundary（AIX_BOUNDARY_LINE）の行は退役で外した（off のままで印 abd が一度も出ない・確認の約束の行は check_promise_flow）
  { key: "aix_dictionary", name: "AIX の辞書（AIX_DICTIONARY_LINE）", owner: "作業員A", mark: "aix_dictionary", want: (d) => (d.dct && String(d.aix ?? "").trim() ? String(d.dct).split("+")[0] : undefined) },
  { key: "deal_flow_pre_apply", name: "成約データの1行（DEAL_FLOW_PRE_APPLY_LINE）", owner: "作業員L", mark: "deal_flow_pre_apply" },
  // 2026-11-26 作業員L（連携の一覧の3位）: 入口の見積の1行（入口の統括に渡す・印は material_marks.intake_estimate）。目当ては決められない（費用の答え・内覧の誘い・待ち）
  { key: "intake_estimate", name: "入口の見積の1行（CONDUCTOR_INTAKE_ESTIMATE）", owner: "作業員L", mark: "intake_estimate" },
  { key: "aix_state_card", name: "AIX の札（AIX_STATE_CARD・本番は shadow）", owner: "作業員A", mark: "aix_state_card" },
  { key: "mindset_station", name: "地図が気持ちを読む1行（ROUTE_MINDSET_LINE）", owner: "作業員L", mark: "mindset_station" },
  { key: "pickup_why", name: "物件を選んだ理由（PICKUP_WHY_TO_BRAIN）", owner: "作業員A", mark: "pickup_why" },
  { key: "now_fulfillable", name: "今果たせる約束（SITUATION_NOW_FULFILLABLE）", owner: "作業員1", mark: "now_fulfillable" },
  // 2026-11-30 作業員L（#662・統括役の頼み・A の f72693f69 の一覧の L の分 10）: 部品の表に無かった L の材料の印。本番はどれも off（ACK_SOFT_NEXT・BRAIN_MATERIAL_PARALLEL・
  //   SEARCH_CHOICE_TWO_MODE_SPLIT は 11/30 朝に rollout_overrides と本番の env の名前で確かめた＝どちらにも無い＝既定 off）
  { key: "ack_soft_next", name: "お礼の番の柔らかい次の一手の候補（ACK_SOFT_NEXT）", owner: "作業員L", mark: "ack_soft_next" },
  { key: "customer_karte", name: "お客様のカルテ（CUSTOMER_KARTE）", owner: "作業員L", mark: "customer_karte" },
  { key: "deal_flow_intake", name: "成約データの1行・入口（CONDUCTOR_DEAL_FLOW_LINE）", owner: "作業員L", mark: "deal_flow_intake" },
  { key: "estimate_reaction", name: "見積の後の反応の型（BRAIN_ESTIMATE_REACTION）", owner: "作業員L", mark: "estimate_reaction" },
  { key: "intake_staff_refresh", name: "入口の読みにスタッフの手の後を足す（CONDUCTOR_INTAKE_STAFF_REFRESH）", owner: "作業員L", mark: "intake_staff_refresh" },
  { key: "material_miss_note", name: "読めなかった材料の1行（BRAIN_MATERIAL_MISS_NOTE）", owner: "作業員L", mark: "material_miss_note" },
  { key: "material_parallel", name: "材料の読みを並べる（BRAIN_MATERIAL_PARALLEL）", owner: "作業員L", mark: "material_parallel" },
  { key: "overdue_call_view", name: "期日超えの電話・内覧の調整の約束（PROMISE_CALL_VIEW_FULFIL）", owner: "作業員L", mark: "overdue_call_view" },
  { key: "overdue_check_strict", name: "期日超えの確認の約束（PROMISE_CHECK_NO_SENT_CLOSE）", owner: "作業員L", mark: "overdue_check_strict" },
  { key: "overdue_pickup_strict", name: "期日超えの探す約束・確認の結果で閉じない（PROMISE_PICKUP_NO_CHECK_CLOSE・#78）", owner: "作業員L", mark: "overdue_pickup_strict" },
  { key: "estimate_keep_alt", name: "見積の約束を募集終了で閉じず別のお部屋として残す（PROMISE_ESTIMATE_KEEP_ALT・#69）", owner: "作業員L", mark: "estimate_keep_alt" },
  { key: "search_choice_two_mode", name: "探した結果の2択の分け（SEARCH_CHOICE_TWO_MODE_SPLIT）", owner: "作業員L", mark: "search_choice_two_mode" },
  // 2026-11-30 作業員A（#688・#882 ③）: 今日足した材料の1行（どちらも既定 off・目当ての AIX は決められない）
  { key: "aix_usage_context", name: "同じ状況の竹内さんの一手（AIX_USAGE_CONTEXT_LINE）", owner: "作業員A", mark: "aix_usage_context" },
  { key: "prorated_rent_line", name: "日割の家賃の1行（PRORATED_RENT_LINE）", owner: "作業員A", mark: "prorated_rent_line" },
  // 2026-11-30 作業員A（#662・統括役の決め: 部品の表に無い材料の印は作った作業員が振り分ける・分からない物は A）: A の分 47（目当ての AIX は決めない＝反映は数えない）
  { key: "ack_confirm", name: "ACK_FORM_BRAIN・ACK_CONFIRM_AIX_PATH", owner: "作業員A", mark: "ack_confirm" },
  { key: "conductor_todos", name: "CONDUCTOR_TODOS", owner: "作業員A", mark: "conductor_todos", used: todosUsed, want: todosWant }, // 2026-12-25 W2（(c)）: ②③ は判断の記録の td と最終の AIX から（弱い印・上の todosUsed）
  { key: "topic_state", name: "CONDUCTOR_TOPIC_STATE", owner: "作業員A", mark: "topic_state" },
  { key: "ack_pickup_path", name: "ACK_PICKUP_AIX_PATH", owner: "作業員A", mark: "ack_pickup_path" },
  { key: "answerable_direct_fired", name: "BRAIN_DEMOTE_ANSWERABLE_DIRECT", owner: "作業員A", mark: "answerable_direct_fired" },
  { key: "demote_answerable_direct", name: "BRAIN_DEMOTE_ANSWERABLE_DIRECT（決め打ちを下げた番）", owner: "作業員A", mark: "demote_answerable_direct" },
  { key: "application_line_docs_only", name: "APPLICATION_LINE_DOCS_ONLY", owner: "作業員A", mark: "application_line_docs_only" },
  { key: "backplan_next_stone", name: "BACKPLAN_NEXT_STONE", owner: "作業員A", mark: "backplan_next_stone" },
  { key: "backplan_to_writer", name: "BACKPLAN_TO_WRITER", owner: "作業員A", mark: "backplan_to_writer" },
  { key: "check_now_possible", name: "CHECK_NOW_POSSIBLE_LINE", owner: "作業員A", mark: "check_now_possible" },
  { key: "check_order_guide", name: "CHECK_ORDER_GUIDE", owner: "作業員A", mark: "check_order_guide" },
  { key: "cond_pickup_sent_first", name: "COND_PICKUP_SENT_FIRST", owner: "作業員A", mark: "cond_pickup_sent_first" },
  { key: "contract_all_sent", name: "CONTRACT_TERMS_ALL_SENT", owner: "作業員A", mark: "contract_all_sent" },
  { key: "contract_screening_guarantor", name: "CONTRACT_TERMS_SCREENING_GUARANTOR", owner: "作業員A", mark: "contract_screening_guarantor" },
  { key: "date_wish_s3_fired", name: "BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3", owner: "作業員A", mark: "date_wish_s3_fired" },
  { key: "demote_date_wish_s3", name: "BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3（決め打ちを下げた番）", owner: "作業員A", mark: "demote_date_wish_s3" },
  { key: "equip_wish", name: "EQUIPMENT_WISH_LOOKUP", owner: "作業員A", mark: "equip_wish" },
  { key: "material_fetch_got", name: "ブレインが無いと書いた材料を取りに行って取れた数（BRAIN_MATERIAL_FETCH）", owner: "作業員A", mark: "material_fetch_got" }, // 2026-11-30 built_off の印 #124
  { key: "contract_pet_cleaning", name: "契約条件の網がペット・クリーニング代を受け持った番（CONTRACT_TERMS_PET_CLEANING）", owner: "作業員A", mark: "contract_pet_cleaning" }, // 2026-11-30 built_off の印 #374
  { key: "send_combo", name: "返信と AIX の組を記録した番（SEND_COMBO_TABLE）", owner: "作業員A", mark: "send_combo" }, // 2026-11-30 built_off の印 #407
  { key: "route_ack_setup_not_today", name: "段取りの後のお礼で次の一手を選び直した番（APPLY_ROUTE_ACK_SETUP_NOT_TODAY）", owner: "作業員A", mark: "route_ack_setup_not_today" }, // 2026-11-30 built_off の印 #871
  { key: "route_greeting_sent_skip", name: "今日ご挨拶を送った番で次の一手を選び直した番（APPLY_ROUTE_GREETING_SENT_SKIP）", owner: "作業員A", mark: "route_greeting_sent_skip" }, // 2026-11-30 built_off の印 #872
  { key: "focus_guard", name: "触れない話題の決まりが入口の統括の指示文に入った番（CONDUCTOR_FOCUS_GUARD）", owner: "作業員A", mark: "focus_guard" }, // 2026-11-30 built_off の印 #73
  { key: "opener_schema", name: "ブレインが書き出しの欄に答えた番（BRAIN_OPENER_SCHEMA）", owner: "作業員A", mark: "opener_schema" }, // 2026-11-30 built_off の印 #133
  { key: "route_type_material", name: "番の型の材料を足した番（BRAIN_ROUTE_TYPE_MATERIAL）", owner: "作業員A", mark: "route_type_material" }, // 2026-11-30 built_off の印 #155
  { key: "first_contact_self_send", name: "初回にお客様が物件を送ると言った番を返信にした（FIRST_CONTACT_SELF_SEND_REPLY）", owner: "作業員A", mark: "first_contact_self_send" }, // 2026-11-30 built_off の印 #248
  { key: "fast_slow", name: "速く（1）・じっくり（2）に分けた番（BRAIN_FAST_SLOW）", owner: "作業員A", mark: "fast_slow" }, // 2026-11-30 built_off の印 #254
  { key: "screenshot_speaker", name: "スクショの話し手の札を付けた行の数（BRAIN_SCREENSHOT_SPEAKER）", owner: "作業員A", mark: "screenshot_speaker" }, // 2026-11-30 built_off の印 #468
  { key: "check_result_state", name: "確認の結果の状態の行を足した番（CHECK_RESULT_STATE）", owner: "作業員A", mark: "check_result_state" }, // 2026-11-30 built_off の印 #615
  { key: "substate_also_at", name: "駅の中の状態を隣の駅として合わせた番（ROUTE_SUBSTATE_ALSO_AT）", owner: "作業員A", mark: "substate_also_at" }, // 2026-11-30 built_off の印 #619
  { key: "route_lapsed_viewing", name: "内覧が流れた分かれ道を開いた番（VIEWING_LAPSED_BRANCH）", owner: "作業員A", mark: "route_lapsed_viewing" }, // 2026-11-30 built_off の印 #621
  { key: "ack_form_count_aix", name: "了承の番の数の1行が材料に入った番（ACK_FORM_COUNT_WITH_AIX）", owner: "作業員A", mark: "ack_form_count_aix" }, // 2026-11-30 built_off の印 #625
  { key: "brief_read_extra", name: "指示書に入った読む口の数（BRIEF_READ_EXTRA）", owner: "作業員A", mark: "brief_read_extra" }, // 2026-11-30 built_off の印 #674
  { key: "aix_catalog_learned", name: "ブレインの一覧のピッカーの行に学んだ1行を添えた番（AIX_CATALOG_LEARNED）", owner: "作業員A", mark: "aix_catalog_learned" }, // 2026-12-01 built_off の印 #367
  { key: "aix_desk_recheck", name: "AIX の統括が on で読み直しの口へ回した番（AIX_DESK_COMMAND）", owner: "作業員A", mark: "aix_desk_recheck" }, // 2026-12-01 built_off の印 #332
  { key: "station_ours_split", name: "駅×前の通の種類の分け（STATION_OURS_SPLIT_LINE）", owner: "作業員A", mark: "station_ours_split" }, // 2026-12-01
  { key: "brokerage_fee_sumora", name: "スモラの仲介手数料 2,980円の事実が材料に出た番（COMPANY_FACT_BROKERAGE_FEE）", owner: "作業員A", mark: "company_fact:brokerage_fee_sumora" }, // 2026-12-02 竹内さんの決め
  { key: "brokerage_fee_ieyasu_giga", name: "イエヤス・ギガの仲介手数料（基本 0円・AD が出ない物件は手数料あり）の事実が材料に出た番（COMPANY_FACT_BROKERAGE_FEE）", owner: "作業員A", mark: "company_fact:brokerage_fee_ieyasu_giga" }, // 2026-12-02 竹内さんの決め
  { key: "switch_from_other_agency", name: "他社で申込中の乗り換えの事実が材料に出た番（COMPANY_FACT_SWITCH_AGENCY）", owner: "作業員A", mark: "company_fact:switch_from_other_agency" }, // 2026-12-02 竹内さんの決め
  { key: "company_fact_check_direct", name: "二人入居・ライフラインの事実を 資料にあれば即答・無ければ AIX 直接 の文で渡した番（COMPANY_FACT_CHECK_DIRECT）", owner: "作業員A", mark: "company_fact:proxy_two_person_check" }, // 2026-12-02 竹内さんの決め 12/02 昼
  { key: "overdue_nudge_rule", name: "確認の約束の後の催促の番に竹内さんの決めの1行を渡した番（OVERDUE_NUDGE_RULE_LINE）", owner: "作業員A", mark: "overdue_nudge_rule" }, // 2026-12-02 #64
  { key: "condition_tiers", name: "物件出しの条件の段（第一・第二・エリアの駅・要確認）の1行をブレインに渡した番（PROPERTY_CONDITION_TIERS）", owner: "作業員A", mark: "condition_tiers" }, // 2026-12-02 竹内さん「今から優先」
  { key: "tiers_keep_pickup_aix", name: "条件の段で探せる条件が揃った了承だけの番にブレインの物件の AIX を守った番（BRAIN_TIERS_KEEP_PICKUP_AIX）", owner: "作業員A", mark: "tiers_keep_pickup_aix" }, // 2026-12-02 夕 q547・q549
  { key: "search_now_keep_aix", name: "探す約束の後のお礼だけ・条件そろいと読んだ番（印 ack_pickup_search_now）で、今までの守りが無い時にブレインの物件の AIX を最後の all_reply の書き換えから守る扱いにした番（ALL_REPLY_KEEP_SEARCH_NOW）", owner: "作業員W1", mark: "search_now_keep_aix" }, // 2026-12-30 #598 ③（q089・q351・q706・q710・q782）
  { key: "aix_set_ack", name: "AIX をセットした後のお礼・了承だけの番（約束の返信は済み）に、返信せず約束を果たす AIX の1行を渡した番・出口の書き換えから守る番（AIX_SET_ACK_TURN）", owner: "統括役", mark: "aix_set_ack" }, // 2027-01-02 #2307（2d0f33cf・d9dbb756・4caa9324）・印は off でも立つ
  { key: "first_contact_area_ask", name: "初回のエリアの指定なしで物件ピックアップの道を出さず聞き直しにした番（FIRST_CONTACT_AREA_ASK）", owner: "作業員A", mark: "first_contact_area_ask" }, // 2026-12-02 夜 q481
  { key: "first_contact_area_ask_two_stage", name: "初回のエリアの指定なしでブレインの2段（ピックアップの約束）を外した番（FIRST_CONTACT_AREA_ASK）", owner: "作業員A", mark: "first_contact_area_ask_two_stage" }, // 2026-12-03 q481（Claude で2段）
  { key: "fresh_volatile_last", name: "今回の層の材料を変わりにくい物と毎回変わる物に分けた番（BRAIN_FRESH_VOLATILE_LAST）", owner: "作業員A", mark: "fresh_volatile_last" }, // 2026-12-02 試験の費用の見直し
  { key: "aix_link_intake", name: "入口の統括に AIX の連携の地図の1行を渡した番（AIX_LINK_TO_INTAKE）", owner: "作業員A", mark: "aix_link_intake" }, // 2026-12-02 AIX の連携の地図の⑤-1
  { key: "current_property_name_repair", name: "今の番の物件名の読み違いを台帳の表記に寄せた番（CURRENT_PROPERTY_NAME_REPAIR）", owner: "作業員A", mark: "current_property_name_repair" }, // 2026-12-02 C の見積書の取り違え B 型
  { key: "estimate_multi_props", name: "複数の物件の見積を頼まれた番に頼まれたまとまりを今の番の物件の先頭に並べた番（ESTIMATE_MULTI_PROPS）", owner: "作業員A", mark: "estimate_multi_props" }, // 2026-12-02 C の見積書の取り違え A 型
  { key: "ack_pickup_search_now", name: "探す約束の後のお礼だけ・条件そろいで【物件ピックアップした】と読んだ番（ACK_PICKUP_SEARCH_NOW）", owner: "作業員A", mark: "ack_pickup_search_now" }, // 2026-12-01 C の調べ（pendingPromise の7問）
  { key: "owner_book_cards", name: "竹内さんの考え方の本で引いたカードがブレインの材料に入った番（BRAIN_OWNER_BOOK）", owner: "作業員A", mark: "owner_book_cards" }, // 2026-12-01 D の見つけ（引いたカードの id を記録に）
  { key: "focus_brain_wide", name: "入口の統括の重点の1行を広げた場面でブレインに渡した番（CONDUCTOR_FOCUS_TO_BRAIN_WIDE）", owner: "作業員A", mark: "focus_brain_wide" }, // 2026-12-01 統括→ブレインの受け渡し 案1
  { key: "focus_ack_keep", name: "了承だけの番で確認の約束が開いている時の重点を promise_keep に読み直した番（CONDUCTOR_ACK_KEEP_FOCUS）", owner: "作業員A", mark: "focus_ack_keep" }, // 2026-12-01 統括の層の外れ relation×T5
  { key: "aix_desk_review", name: "AIX の統括の見直し（AIX_DESK_REVIEW_REPLY）", owner: "作業員A", mark: "aix_desk_review" }, // 2026-12-01 AIX の連携の地図の土台①
  { key: "mindset_fresh", name: "気持ちの読み直し（MINDSET_FRESH_READ）", owner: "作業員A", mark: "mindset_fresh" }, // 2026-12-01 棚卸し info-kind-1112
  { key: "company_fact_proactive", name: "先回りの会社の事実（COMPANY_FACT_PROACTIVE）", owner: "作業員A", mark: "company_fact_proactive" }, // 2026-12-01 棚卸し info-kind-1112
  { key: "uptake_desk", name: "受け取られ方を AIX の統括へ（UPTAKE_TO_AIX_DESK）", owner: "作業員A", mark: "uptake_desk" }, // 2026-11-30 訴求の持つ→使う
  { key: "equip_install_only", name: "設置可の書き方だけの設備を言い分ける（EQUIP_INSTALL_ONLY_SPLIT）", owner: "作業員A", mark: "equip_install_only" }, // 2026-11-30 #479
  { key: "equip_text_loose", name: "資料の設備欄の言い換えを読む（EQUIP_TEXT_LOOSE）", owner: "作業員A", mark: "equip_text_loose" }, // 2026-11-30 #479
  { key: "exchange", name: "CONDUCTOR_EXCHANGE_LEDGER_BRAIN", owner: "作業員A", mark: "exchange" },
  { key: "exchange_intake", name: "CONDUCTOR_EXCHANGE_LEDGER", owner: "作業員A", mark: "exchange_intake" },
  { key: "far_move_in_search_now", name: "入居が先の今から探す（#737）", owner: "作業員A", mark: "far_move_in_search_now" },
  { key: "first_contact_two_stage", name: "FIRST_CONTACT_READY_TWO_STAGE", owner: "作業員A", mark: "first_contact_two_stage" },
  { key: "fulfil_turn", name: "BRAIN_FULFIL_TURN", owner: "作業員A", mark: "fulfil_turn" },
  { key: "info_fill", name: "INFO_FILL_MAP", owner: "作業員A", mark: "info_fill" },
  { key: "message_plan", name: "BRAIN_MESSAGE_PLAN", owner: "作業員A", mark: "message_plan" },
  { key: "move_in_general", name: "MOVE_IN_GENERAL_QUESTION_LINE", owner: "作業員A", mark: "move_in_general" },
  { key: "move_in_line", name: "MOVE_IN_LINE", owner: "作業員A", mark: "move_in_line" },
  { key: "move_in_past_line", name: "MOVE_IN_PAST_LINE", owner: "作業員C", mark: "move_in_past_line" }, // 2026-12-08 入居時期の欄が過ぎた時期のまま
  { key: "unscored_wish_line", name: "UNSCORED_WISH_LINE", owner: "作業員C", mark: "unscored_wish_line" }, // 2026-12-08 #790 設備の鍵に当たらない希望（点に入らない）の事実の1行
  { key: "msg_window_units", name: "BRAIN_MSG_WINDOW_UNITS", owner: "作業員A", mark: "msg_window_units" },
  { key: "our_parts_wide", name: "OUR_PARTS_PROMISE_WIDE", owner: "作業員A", mark: "our_parts_wide" },
  { key: "pickup_fit_now", name: "PICKUP_FIT_NOW_LINE", owner: "作業員A", mark: "pickup_fit_now" },
  { key: "pickup_why_pending", name: "PICKUP_WHY_PENDING_MATCH", owner: "作業員A", mark: "pickup_why_pending" },
  { key: "pickup_why_sip", name: "SIP_WHY_TO_BRAIN", owner: "作業員W1", mark: "pickup_why_sip" }, // 2027-01-02 作業員W1（#2266）: ブレインの道は SIP_JUDGE から SIP_WHY_TO_BRAIN（段階・選んだ channel だけ）へ
  { key: "residential_only", name: "COMPANY_FACT_RESIDENTIAL_ONLY", owner: "作業員A", mark: "residential_only" },
  { key: "where_agency", name: "COMPANY_FACT_WHERE_AGENCY（どこの不動産に行けば・どこで申込すればの網）", owner: "作業員A", mark: "company_fact:other_company_viewing" }, // 2026-12-02 D の A-3
  { key: "viewing_area", name: "COMPANY_FACT_VIEWING_AREA（会社の事実 内覧の対象エリア）", owner: "作業員A", mark: "company_fact:viewing_area" }, // 2026-12-02 竹内さんの決め 12/01
  { key: "route_estimate_next", name: "ROUTE_ESTIMATE_NEXT_REPLY", owner: "作業員A", mark: "route_estimate_next" },
  { key: "route_move_in_later_split", name: "ROUTE_MOVE_IN_LATER_SPLIT", owner: "作業員A", mark: "route_move_in_later_split" },
  { key: "route_next_by_turn", name: "APPLY_ROUTE_NEXT_BY_TURN", owner: "作業員A", mark: "route_next_by_turn" },
  { key: "route_path_line", name: "APPLY_ROUTE_PATH_LINE", owner: "作業員A", mark: "route_path_line" },
  { key: "route_substate", name: "APPLY_ROUTE_SUBSTATE", owner: "作業員A", mark: "route_substate" },
  { key: "rule6_open", name: "BRAIN_RULE6_OPEN_PROMISE", owner: "作業員A", mark: "rule6_open" },
  { key: "rule6_open_turn", name: "BRAIN_RULE6_OPEN_PROMISE（お礼だけの番）", owner: "作業員A", mark: "rule6_open_turn" },
  { key: "screening_no_rewrite_turn", name: "TWO_STAGE_SCREENING_NO_REWRITE", owner: "作業員A", mark: "screening_no_rewrite_turn" },
  { key: "screening_signal_brain_first", name: "SCREENING_SIGNAL_BRAIN_FIRST", owner: "作業員A", mark: "screening_signal_brain_first" },
  { key: "silent_since_ours", name: "SILENT_SINCE_OURS_LINE", owner: "作業員A", mark: "silent_since_ours" },
  { key: "substate_context", name: "SUBSTATE_CONTEXT", owner: "作業員A", mark: "substate_context" },
  { key: "substate_multi_station", name: "SUBSTATE_MULTI_STATION", owner: "作業員A", mark: "substate_multi_station" },
  { key: "unanswered", name: "UNANSWERED_ASKS_LINE", owner: "作業員A", mark: "unanswered" },
  { key: "vacate_viewing_hold", name: "VACATE_VIEWING_HOLD_FIRST", owner: "作業員A", mark: "vacate_viewing_hold" },
  { key: "viewed_state", name: "VIEWED_STATE_LINE", owner: "作業員A", mark: "viewed_state" },
  { key: "viewing_scheduled_state", name: "VIEWING_SCHEDULED_STATE_LINE", owner: "作業員D", mark: "viewing_scheduled_state" }, // 2026-12-09 #739
  { key: "move_in_later_state", name: "MOVE_IN_LATER_STATE_LINE", owner: "作業員D", mark: "move_in_later_state" }, // 2026-12-09 #739
  { key: "new_arrival_wait_state", name: "NEW_ARRIVAL_WAIT_STATE_LINE", owner: "作業員D", mark: "new_arrival_wait_state" }, // 2026-12-09 #739 の残り（q521）
  { key: "branch_split", name: "分かれ道×前の通の種類で決まる組の記録の1行（BRANCH_SPLIT_LINE）", owner: "作業員A", mark: "branch_split" }, // 2026-11-30 #752
  { key: "substate_fact", name: "駅の中の状態を事実の1行だけ（SUBSTATE_FACT_LINE）", owner: "作業員A", mark: "substate_fact" }, // 2026-11-30 #687
  { key: "aims_after_aix", name: "AIX の番でも状態の狙いを統括へ（AIMS_AFTER_AIX_TOO）", owner: "作業員A", mark: "aims_after_aix" }, // 2026-11-30 #687
  { key: "brought_check_pending", name: "持ち込みの確認の約束が開いた番の分かれ道（BROUGHT_CHECK_PENDING_BRANCH）", owner: "作業員A", mark: "brought_check_pending" }, // 2026-11-30 #657
  // 2026-12-01 作業員D（#878・関係の地図・入口の統括へ渡す欄。印は brain-core の material_marks に欄の字数）
  { key: "relation_promise", name: "関係の数・約束（RELATION_PROMISE_LINE）", owner: "作業員D", mark: "relation_promise" },
  { key: "relation_reply_speed", name: "関係の数・返事の速さ（RELATION_REPLY_SPEED_LINE）", owner: "作業員D", mark: "relation_reply_speed" },
  // 2026-12-08 作業員D（竹内さんの依頼 12/08・物件検索の条件整理・エリアの1行。印は brain-core の material_marks に1行の字数）
  { key: "area_plan_line", name: "エリアの1行（AREA_PLAN_LINE）", owner: "作業員D", mark: "area_plan_line" },
  { key: "relation_deep", name: "関係の数・深い質問＋催促（RELATION_DEEP_LINE）", owner: "作業員D", mark: "relation_deep" },
  { key: "relation_effect", name: "関係の数・打った手と効き（RELATION_EFFECT_LINE）", owner: "作業員D", mark: "relation_effect" },
  { key: "asks_map", name: "お客様の頼み事の地図（scripts/audit-asks-map.ts・晩の数え・材料にはまだ渡さない）", owner: "作業員D", mark: null }, // 2026-12-01 #n.asks
  // 2026-12-07 作業員L 2代目（竹内さんの決定 12/07 KB b250ded1「改善の循環はブレインと連携させる」・統括役の頼み 1）: 朝の1枚の「部品の表に無い材料の印 13」を表に載せる。
  //   どれも作業員L の系の部品（brain-core の materialMarks.<key> = の作り手）。土台は scripts/lib/conductor-duty.ts の PART_KEYS_1207。目当ての AIX は決めない（反映は数えない）
  { key: "d1103_n20", name: "保証会社の言い方の1行（BRAIN_GUARANTOR_WORDING・11/03 No.20）", owner: "作業員L", mark: "d1103_n20" },
  { key: "estimate_decl_wide", name: "見積の約束の言い方を広く拾う（LEDGER_ESTIMATE_DECL_WIDE）", owner: "作業員L", mark: "estimate_decl_wide" },
  { key: "fresh_stable_order", name: "材料の並びを鮮度で安定させる（BRAIN_FRESH_STABLE_ORDER）", owner: "作業員L", mark: "fresh_stable_order" },
  { key: "kb_situation", name: "設計知見を状況で選ぶ（BRAIN_PRIORITY_KB_SITUATION）", owner: "作業員L", mark: "kb_situation" },
  { key: "overdue_business_days", name: "期日超えの約束・営業日で数える（PROMISE_DUE_BUSINESS_DAYS）", owner: "作業員L", mark: "overdue_business_days" },
  { key: "overdue_week_words", name: "期日超えの約束・週末まで／来週中の期限（PROMISE_DUE_WEEK_WORDS）", owner: "作業員L", mark: "overdue_week_words" },
  { key: "pass_wide", name: "お見送りの反応を広く拾う（REACTION_PASS_WIDE）", owner: "作業員L", mark: "pass_wide" },
  { key: "payment_transfer_first", name: "会社の事実・お振込での一括が基本（COMPANY_FACT_PAYMENT_TRANSFER_FIRST）", owner: "作業員L", mark: "payment_transfer_first" },
  { key: "rag_examples", name: "お手本を RAG の行に差し替える（BRAIN_RAG_EXAMPLES）", owner: "作業員L", mark: "rag_examples" },
  { key: "sent_confirmed", name: "送った事を確かめた1行（SENT_CONFIRMED_NOTE）", owner: "作業員L", mark: "sent_confirmed" },
  { key: "seven_fields", name: "ブレインの7つの欄（BRAIN_SEVEN_FIELDS）", owner: "作業員L", mark: "seven_fields" },
  { key: "timeline_wide", name: "時系列の窓を広げる（SITUATION_TIMELINE_WIDE）", owner: "作業員L", mark: "timeline_wide" },
  { key: "viewing_confirmed_ack", name: "内覧が決まった後の了承だけの1行（VIEWING_CONFIRMED_ACK_WAIT）", owner: "作業員L", mark: "viewing_confirmed_ack" },
  // 2026-12-25 作業員W2（統括役 12/25 (c)）: 判断書の出所ごとの勧めの行（① は判断の記録の cdv.sg に勧めがあった番・② は最終の AIX と比べる・③ は勧めの AIX が2時間の内に出たか）。
  //   名前にスイッチ名を入れない（brain-reach・switch-duty-gate の名前の読みは材料の印の行の物・記録だけのスイッチ CONDUCTOR_DECISION_RECORD は印で測らない）
  { key: "decision_desk", name: "判断書の勧め: AIX の統括の選び（aix_desk の pick）", owner: "作業員W2", mark: null, has: (d) => decisionSuggestOf(d, "d") != null, used: (d) => decisionSourceUsed(d, "d"), want: (d) => decisionSourceWant(d, "d") },
  { key: "decision_map", name: "判断書の勧め: 地図の次の手（apply_route の next_aix・無い駅は返信）", owner: "作業員W2", mark: null, has: (d) => decisionSuggestOf(d, "m") != null, used: (d) => decisionSourceUsed(d, "m"), want: (d) => decisionSourceWant(d, "m") },
  { key: "decision_feel", name: "判断書の勧め: 気持ちの表の次（feeling_conductor の next）", owner: "作業員W2", mark: null, has: (d) => decisionSuggestOf(d, "f") != null, used: (d) => decisionSourceUsed(d, "f"), want: (d) => decisionSourceWant(d, "f") },
  { key: "decision_pri", name: "判断書の勧め: 優先の AIX（priorities）", owner: "作業員W2", mark: null, has: (d) => decisionSuggestOf(d, "p") != null, used: (d) => decisionSourceUsed(d, "p"), want: (d) => decisionSourceWant(d, "p") },
  // 2026-12-27 作業員W1（台帳 #1759 柱4・統括役 12/27 2時台の 5)「呼ばれない3つを包みにつなぐ・既定 off・印付き」）: 包みにつないだ地図の部品（on の番だけ材料の印が付く）。
  //   土台は scripts/lib/conductor-duty.ts の PART_KEYS_1227（道筋 route.path）。目当ての AIX は決めない（反映は数えない・決めるのはブレイン）
  { key: "condition_map", name: "条件の地図の1行（前回の検索で拡張が使った値と条件の要約の食い違い・CONDITION_MAP_LINE）", owner: "作業員W1", mark: "condition_map" },
  { key: "route_strategy", name: "作戦の表の候補（今の位置の葉を竹内さんのこの駅の一手の多い順に・STRATEGY_TABLE_LINE）", owner: "作業員W1", mark: "route_strategy" },
  { key: "route_arm", name: "駅の中の分かれ道（腕）と時刻で送る手（ROUTE_ARMS_LINE）", owner: "作業員W1", mark: "route_arm" },
  { key: "scene_tree", name: "大きな地図の木（竹内さんの全部の記録の駅ごとの割合と一手・SCENE_TREE_LINE）", owner: "作業員W1", mark: "scene_tree" },
  // 2026-12-28 作業員W1（#1971 ③）: 物件ごとの段の1行（今どこ＝route.now の下・scripts/lib/conductor-duty.ts の PART_KEYS_1228）
  { key: "property_stage", name: "物件ごとの段（送った→見積→内覧の調整・予定→内覧後→申込・PROPERTY_STAGE_LINE）", owner: "作業員W1", mark: "property_stage" },
  // 2026-12-28 作業員W1（#1964）: 駅の想定の1行（竹内さん本人の最新の記録の駅ごとの次の駅・一手ごとの次の駅・申込の見込み・道筋＝route.path の下・scripts/lib/conductor-duty.ts の PART_KEYS_1228）
  { key: "station_expect", name: "駅の想定（竹内さん本人の最新の記録から毎朝作る駅の地図の表・STATION_EXPECT_LINE）", owner: "作業員W1", mark: "station_expect" },
  // 2026-12-28 作業員W1（#2004 ④）: 木の節の1行（竹内さん本人の番の木の今の節〔駅→駅:場面→お客様の通〕とその節の本人の一手・今どこ＝route.now の下・scripts/lib/conductor-duty の PART_KEYS_1228）
  { key: "map_tree", name: "地図の木（竹内さん本人の番の木の今の節と本人の一手・MAP_TREE_LINE）", owner: "作業員W1", mark: "map_tree" },
  // 2026-12-28 作業員W1（#2003）: 逆算の道の1行（今の駅から1手先の駅を k 通り・その先は網の一番太い道で申込まで・竹内さん本人の番の数だけ・道筋＝route.path の下・scripts/lib/conductor-duty の PART_KEYS_1228）
  { key: "map_tree_routes", name: "逆算の道（竹内さん本人の番の木から今の駅→1手先→申込への道を k 通り・MAP_TREE_ROUTES_LINE）", owner: "作業員W1", mark: "map_tree_routes" },
  // 2026-12-29 作業員W1（#2003 手5）: 道の当てはめの1行（今の駅の次の駅の全部を今の節の数で 当てはまりそう／少ない／数で外せる に分ける・竹内さん本人の番の数だけ・どれが当てはまるかはブレインが決める・道筋＝route.path の下）
  { key: "map_tree_routes_fit", name: "道の当てはめ（竹内さん本人の番の木の今の駅の次の駅の全部を数で 当てはまりそう／少ない／数で外せる に分ける・MAP_TREE_ROUTES_FIT）", owner: "作業員W1", mark: "map_tree_routes_fit" },
  // 2026-12-30 作業員W1（#2003 L2 の2段目）: 道の当てはめの1行の後ろにブレインが道ごとに判断する道（木の頭 最大4本＋似た番の次の駅の頭1・最大5本）の名前を足す
  { key: "brain_route_fit", name: "判断する道（道の当てはめの1行の後ろにブレインが道ごとに判断する道の名前・最大5本・BRAIN_ROUTE_FIT）", owner: "作業員W1", mark: "brain_route_fit" },
  // 2027-01-02 作業員W2（#2253 の3歩目の続き・統括役の決め 01/02）: 材料の印はあるのに部品の表に行が無かった作ったまま off の3本（土台の置き場は scripts/lib/conductor-duty の PART_KEYS_0102）
  //   #1108 道筋（統括役の決め・同じファイルの印 9 のうち 7 と名の頭 APPLY_ROUTE_ の4本が道筋）／#1490 約束（統括役の決め・題「ブレインの依頼が約束だけの番を約束の返信に揃える」）／
  //   #1110 気持ち（名の頭 MINDSET_ の印のあるスイッチが気持ちだけ＝1つに決まる）
  { key: "interest_leaf", name: "気に入った物件ありの番の次の一手を葉に分けた番（APPLY_ROUTE_INTEREST_LEAF）", owner: "統括役", mark: "interest_leaf" },
  { key: "follows_promise_only", name: "AIX の依頼が約束だけの番を約束の返信に揃えた番（BRAIN_AIX_FOLLOWS_PROMISE_ONLY）", owner: "作業員W2", mark: "follows_promise_only" },
  { key: "mindset_gap_leaf", name: "決めきれない所の葉を作った番（MINDSET_GAP_NEAR_ONLY）", owner: "統括役", mark: "mindset_gap_leaf" },
];
export type OwnDecision = { digest: Record<string, unknown>; conv: string; at: string };
export type OwnAix = { conv: string; at: string; type: string };
export type OwnCount = { key: string; name: string; owner: string; hold: number | null; head: number | null; usedOk: number; usedOf: number; reflectOk: number; reflectOf: number; gaps: string[] };
const keysOf = (s: unknown) => (typeof s === "string" && s ? s.split(",") : []);
/** 部品ごとの3段（純関数） */
export function ownershipTable(ds: readonly OwnDecision[], aix: readonly OwnAix[], rows: readonly OwnRow[] = OWN_ROWS): OwnCount[] {
  const byConv = new Map<string, OwnAix[]>();
  for (const a of aix) byConv.set(a.conv, [...(byConv.get(a.conv) ?? []), a]);
  const markedRows = ds.filter((d) => typeof d.digest.mtk === "string");
  return rows.map((r) => {
    const has = r.mark ? markedRows.filter((d) => keysOf(d.digest.mtk).includes(r.mark!)) : r.has ? ds.filter((d) => r.has!(d.digest)) : [];
    const head = has.filter((d) => keysOf(String(d.digest.mpr ?? "").split("|")[3]).includes(r.key));
    const um = USED_MARKERS[r.key] ?? r.used;
    let usedOk = 0, usedOf = 0, reflectOk = 0, reflectOf = 0;
    for (const d of has) {
      const u = um ? um(d.digest) : null; if (u != null) { usedOf++; if (u) usedOk++; }
      const w = r.want ? r.want(d.digest) : undefined;
      if (typeof w === "string") {
        reflectOf++;
        const t = Date.parse(d.at);
        if ((byConv.get(d.conv) ?? []).some((a) => a.type.startsWith(w) && Date.parse(a.at) >= t && Date.parse(a.at) - t <= 2 * 3_600_000)) reflectOk++;
      }
    }
    const gaps: string[] = [];
    if (!r.mark && !r.has) gaps.push("① 持つの印が無い（ブレインの材料ではない・記録に欄が無い）");
    if (!um) gaps.push("② 使ったの目印が無い（USED_MARKERS に行が無い）");
    else if (r.key === "station_state") gaps.push("② 使ったの目印がいつも決められない（null）");
    if (!r.want) gaps.push("③ 反映の目当てが無い（目当ての AIX を決められない・返信の文の印が無い）");
    return { key: r.key, name: r.name, owner: r.owner, hold: r.mark || r.has ? has.length : null, head: r.mark ? head.length : null, usedOk, usedOf, reflectOk, reflectOf, gaps };
  });
}
/** 毎朝の1枚: 土台（CONDUCTOR_DUTY の行）の段の下に部品ごとの数を1行（受け持ち表は1つの題・2026-11-26 統括役の決め） */
export function dutyPartLine(partKeys: readonly string[] | undefined, cs: readonly OwnCount[]): string {
  const ps = (partKeys ?? []).map((k) => cs.find((c) => c.key === k)).filter((c): c is OwnCount => !!c);
  if (!ps.length) return "";
  return `    - 部品の数（番ごと）: ${ps.map((c) => `${c.name.replace(/（.*$/, "")} 持つ ${c.hold ?? "印なし"}・使った ${c.usedOf ? `${c.usedOk}/${c.usedOf}` : "—"}・反映 ${c.reflectOf ? `${c.reflectOk}/${c.reflectOf}` : "—"}`).join("｜")}`;
}
/** 毎朝の1枚の行（台本の出力用） */
export function ownershipLines(cs: readonly OwnCount[], decisions: number, marked: number): string[] {
  return [`### 統括の受け持ち・部品ごとの数（持つ／使う／反映する・判断の記録 ${decisions}番・材料の印のある番 ${marked}）`,
    ...cs.map((c) => `- ${c.name}: 持つ ${c.hold ?? "印なし"}・先頭 ${c.head ?? "—"}・使った ${c.usedOf ? `${c.usedOk}/${c.usedOf}` : "—"}・反映 ${c.reflectOf ? `${c.reflectOk}/${c.reflectOf}` : "—"}${c.gaps.length ? `｜欠け ${c.gaps.map((g) => g.slice(0, 2)).join("")}` : ""}`)];
}
