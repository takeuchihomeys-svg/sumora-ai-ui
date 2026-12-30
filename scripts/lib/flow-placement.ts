// scripts/lib/flow-placement.ts — 台帳のスイッチを流れの正本の手に置く表（台帳 #2066・純・LLM 0・DB 0）
//
// 2026-12-29 統括役（竹内さん 12/29 12時台「一連の流れにちゃんと組み込める部分…考えて整備」・KB ced2ea36／
//   16時台「AIX-METAとブレインの方が地図やツリーよりもさきやで…そこからまたブレインにわたす」・KB 253a706b）:
//   #2066 の題「今ある部品を全部どこかの手に置き、置けない物（組み込める物）…を数えて、上流から1つずつ直す」の「置く」の正本。
//   連携の地図（app/lib/linkage-map.ts）の行に載っているスイッチはそちらが正本（ここに書かない＝試験で止める）。
//   ここは地図の行に載っていないスイッチ（12/29 の棚卸しで 194本）を、新しい順の手（ENTRY_ORDER ⓪〜⑦・一手）か下流（書き手・最終・物差し等）に置く。
//   置き方の線（統括役がコードの頭のコメントと台帳の題を読んで決めた・迷った物はコメントに訳）:
//     ⓪ 番の頭の RAG（近い番・竹内さんの決め・手本・考え方の本を状況で引く物）／① 状況（時間・約束・関係・カルテ・入口の統括の重点）
//     ② 今の番の読み（一通の読み・潜在・気持ち・どの物件の話か・材料の条件）／③〜⑤ 指標（駅と分かれ道／木／その先とゴール・次の一手・狙い）
//     ⑥ 確かめの順（先に確かめる）／一手（返信か AIX か・組と順番・決め打ちの上書きを下げる・竹内さんの決めの網）
//     下流: 返信の書き手／AIX の書き手／最終チェック／物差しと試験／物件出しと拡張／スタッフの画面／費用と運用
//   新しいスイッチを作ったらここか連携の地図に1行（棚卸し scripts/audit-flow-canon.ts が「置けない物」に数える）。
import type { EntryStepId } from "../../app/lib/linkage-map";

export type DownstreamId = "writer" | "writer_aix" | "check" | "next" | "tool" | "staff" | "ops";
export type PlaceId = EntryStepId | DownstreamId;

export const DOWNSTREAM_ORDER: readonly DownstreamId[] = ["writer", "writer_aix", "check", "next", "tool", "staff", "ops"];
export const DOWNSTREAM_LABEL: Readonly<Record<DownstreamId, string>> = {
  writer: "返信の書き手（返信の文の材料・形）",
  writer_aix: "AIX の書き手（AIX の1通目・2通目の材料・形）",
  check: "最終チェック（出口）",
  next: "物差しと試験（改善の輪）",
  tool: "物件出しと拡張（物件検索）",
  staff: "スタッフの画面",
  ops: "費用と運用",
};

/** 置く表（スイッチの名 → 手）。連携の地図の行に載っている名前は書かない（12/29 は5本: SITUATION_TIMELINE_WIDE・CUSTOMER_IMAGE_TASTE_WANTS・TURN_READ・LATENT_FIVE・SITUATION_WRITER_TIMELINE_PROMISES＝地図の行が正本・12/30 に2本 NEAR_MAP_KEY・SUBSTATE_FACT_LINE を地図の行へ移した＝作業員W2 #2108） */
export const FLOW_PLACEMENT: Readonly<Record<string, PlaceId>> = {
  // ── ⓪ 番の頭の RAG（今の番の状況を鍵に、竹内さんの過去の番・決め・手本を引く）
  // NEAR_MAP_KEY（#1890）は 12/30 から連携の地図の行 read.substate_near が正本（#2108・統括役の決め 12/30 8時台「道ごとに行を分ける」・前の置き場 ⓪ aixmeta_rag）
  AIX_USAGE_CONTEXT_LINE: "aixmeta_rag", // #1198 今の番と同じ状況で竹内さんがどう動いたか（AIX の種類ごとの使い方の表）
  BRAIN_PRIORITY_KB_SITUATION: "aixmeta_rag", // #1221 竹内さんの決め（P1）を状況で引く
  BRAIN_OWNER_BOOK_ONLY_BASE: "aixmeta_rag", // #307 竹内さんの考え方の本を場面で引く（近さに下限）
  BRAIN_RAG_EXAMPLES: "aixmeta_rag", // #1220 手本を状況で絞る
  BRAIN_MATERIAL_PARALLEL: "aixmeta_rag", // #1831 近い番の意見を含む材料の読みを番の頭で先に走らせる（⓪ を一番早く）
  // ── ① 状況の読み（統括の入口・時間・約束・関係・カルテ）
  CONDUCTOR_FOCUS_TO_BRAIN_WIDE: "situation", // #1174 入口の統括の重点をブレインへ広く渡す
  CONDUCTOR_ACK_KEEP_FOCUS: "situation", // #1175 了承の番でも重点を保つ
  BRIEF_FILL_FROM_TYPE: "situation", // #465 統括の指示書の空・浅い欄を材料から埋める
  BRIEF_CARRY_TO_WRITER: "situation", // #595 前の番で答えていない要件・結果がまだの約束を書き手と AIX へ
  RELATION_PROMISE_LINE: "situation", // #1223 約束の数
  RELATION_REPLY_SPEED_LINE: "situation", // #1224 返事の速さ
  RELATION_DEEP_LINE: "situation", // #1225 深い質問の話題と催促
  RELATION_EFFECT_LINE: "situation", // #1226 打った手と効き
  RELATION_MORE_LINE: "situation", // #1471 関係の進み・温度・見込み
  AIX_LINK_TO_INTAKE: "situation", // #1181 入口の統括に、この場面で竹内さんが AIX で動いた割合（静的な表＝⓪ の RAG ではない）
  UPTAKE_TO_AIX_DESK: "situation", // #1167 直前のこちらの送信の受け取られ方
  TIMELINE_VIEWING_HOLD: "situation", // #590 【時間確保】の候補を内覧の予定として読む
  VIEWING_CONFIRMED_ONLY: "situation", // #589 今日の内覧の読み
  TIME_MAP_LINE: "situation", // #1298 予定表の1行（入居・申込の目安・内覧・約束）
  TIME_MAP_VIEWING_ALIGN: "situation", // #1299 今の状況とカレンダーを合わせる
  BRAIN_RELATIVE_DATES: "situation", // #211 日付の距離と古さ
  PROMPT_TIME_WORDS_LEDGER: "situation", // #1317 日付の言葉の帳面
  PROMISE_DUE_BUSINESS_DAYS: "situation", // #1212 約束の期限（営業日）
  PROMISE_DUE_WEEK_WORDS: "situation", // #1213 約束の期限（週末まで・来週中）
  SILENT_SINCE_OURS_LINE: "situation", // #1152 こちらの連絡の後の返事の止まり
  CUSTOMER_KARTE: "situation", // #1242 お客様のカルテ
  CUSTOMER_KARTE_TIERS: "situation", // #1243 カルテの欄を条件の段で
  CONDITION_TIERS_TURN_AGE_SIZE: "situation", // #1202 条件の段（フォームの古さ・大きさ）
  CONDITION_TIERS_IMAGE: "situation", // #1276 条件の段にお客様の画像の書き起こし
  OFFLINE_RESULT_MATERIAL: "situation", // #440 電話・内覧・管理会社・申込の結果をスタッフが残して材料へ（コードはまだ）
  STAFF_CHECK_NOTE_MATERIAL: "situation", // #1111 スタッフの確認の控えを材料へ
  ABOUT_MOVE_IN: "situation", // #1109 入居の頼みの帳面
  MOVE_IN_PAST_LINE: "situation", // #1329 入居時期が過ぎた時期のまま
  APPLICATION_LINE_STATUS_NEEDS_DOCS: "situation", // #1516 申込の状態でも書類が届くまでは申込前
  REAPPLY_FORM_ON_HAND_LINE: "situation", // #363 再申込で書類が手元にある
  // ── ② 今の番の読み（ブレインがまず読む・まだ一手は決めない）
  BRAIN_READ_CANDIDATES: "brain_read", // #175 読みの候補と選んだ読み
  MINDSET_FRESH_READ: "brain_read", // #1189 気持ちの読み直し
  MINDSET_GAP_NEAR_ONLY: "brain_read", // #1110 お部屋探しの気持ち（状態）
  CUSTOMER_PART_TYPES: "brain_read", // #1037 お客様の一通の部分の型
  BRAIN_SCREENSHOT_SPEAKER: "brain_read", // #468 スクショの中の文の話し手
  BRAIN_MSG_WINDOW_UNITS: "brain_read", // #134 会話の流れの読みの窓
  MATERIAL_PRIORITY: "brain_read", // #747 材料に優先順位
  BRAIN_DEEP_RECHECK_MULTI_ASK: "brain_read", // #1245 問いが複数の番の読み直し
  CURRENT_PROPERTY_CARRY: "brain_read", // #1532 どの物件の話か（前の物件を引き継ぐ）
  PROPERTY_REF_ANCHOR_HINT: "brain_read", // #1337 「この部屋みたいな」の指す物件
  PROPERTY_THREAD_SAME_BUILDING_FOCUS: "brain_read", // #1349 同じ建物の話
  ESTIMATE_REPORT_NOT_PROMISE: "brain_read", // #1474 見積を送った報告を約束と読まない
  BRAIN_SEARCH_COND_EXTRA: "brain_read", // #1360 材料の条件に NG と階の下限
  BRAIN_PET_FALSE_WORDING: "brain_read", // #1361 pet=false を「ペット不可」と書かない
  BRAIN_COND_OBJECT_SOURCE: "brain_read", // #1338 条件の出所
  AREA_PLAN_LINE: "brain_read", // #1324 エリアの1行
  UNSCORED_WISH_LINE: "brain_read", // #1330 設備の鍵に当たらない希望
  PREF_MAP_BRAIN: "brain_read", // #1237 こだわりの地図をブレインへ（竹内さんの決め f77f229c）
  BRAIN_READ_FIRST: "brain_read", // #2064 案2 ブレインを2回呼ぶ（② 読む→③〜⑤ の数→一手・2026-12-29 作業員W1）
  BRAIN_READ_INTAKE: "brain_read", // #2064 案1 入口の統括の LLM が ② を読む（ブレインは1回・2026-12-29 作業員W1）
  BRAIN_READ_ORDER: "brain_read", // #2064 案3 1回のまま答えの順（読み→駅→一手・2026-12-29 作業員W1）
  // ── ③ 地図の位置（駅・分かれ道・細かい状態＝指標）
  STATION_EXPECT_LINE: "map_pos", // #1964 駅ごとの想定（次の駅の割合・素朴な基準の門）
  PROPERTY_STAGE_LINE: "map_pos", // #1971 物件ごとの段と駅の食い違い
  INFO_FILL_MAP: "map_pos", // #439 今の駅で足りない情報
  // SUBSTATE_FACT_LINE（#1195）は 12/30 から連携の地図の行 read.substate_fact が正本（#2108・前の置き場 ③ map_pos）
  NEW_ARRIVAL_WAIT_STATE_LINE: "map_pos", // #1204 新着待ちの状態
  VIEWING_SCHEDULED_STATE_LINE: "map_pos", // #1293 内覧予定の駅の状態
  MOVE_IN_LATER_STATE_LINE: "map_pos", // #1294 入居まで約110日の線の内
  VIEWING_LAPSED_FROM_HISTORY: "map_pos", // #1292 分かれ道「内覧が流れた」
  BRANCH_SPLIT_PREVAIX: "map_pos", // #1180 分かれ道「条件変更」を直前の AIX で分ける
  BROUGHT_CHECK_PENDING_BRANCH: "map_pos", // #1197 持ち込みの確認の結果待ちの分かれ道
  APPLY_ROUTE_INTEREST_LEAF: "map_pos", // #1108 興味の葉
  // ── ④ 木の枝（指標）
  MAP_TREE_LINE: "tree", // #2004 地図の木の1行
  MAP_TREE_ROUTES_LINE: "tree", // #2003 逆算の道を何通りか（k=3）
  MAP_TREE_ROUTES_FIT: "tree", // #2003 手5 の材料＝細分化した道と数の当てはまり（道の全部を数で分ける・判断はブレイン・2026-12-29 作業員W1。手5 が正本の並びに入ったら置き場所は統括役が決める）
  // ── ⑤ その先とゴール（申込までの逆算・次の一手・狙い＝指標）
  APPLY_ROUTE_BACKPLAN: "goal", // #873 申込から逆算した計画
  APPLY_ROUTE_NEXT_BY_TURN: "goal", // #617 次の一手の候補を番の型・内覧の日で選び直す
  APPLY_ROUTE_ACK_SETUP_NOT_TODAY: "goal", // #871 段取りの後のお礼で内覧が2日以上先
  APPLY_ROUTE_GREETING_SENT_SKIP: "goal", // #872 当日のご挨拶を送った番は次の一手から外す
  ROUTE_ESTIMATE_NEXT_REPLY: "goal", // #1153 見積の駅の次の一手を返信へ
  AIMS_AFTER_AIX_TOO: "goal", // #1196 道が決まった後の狙いを AIX の番でも
  VIEWING_NO_VIEW_ONE_PROPERTY_APPLY: "goal", // #1350 内覧なしで1物件の申込の狙い
  AIX_BRAIN_AIM_NUDGE: "goal", // #1311 AIX の狙いの一押し
  APPLY_READINESS_WIDE: "goal", // #1024 申込の近さを7日の通で測る
  // ── ⑥ 確かめの順（先に確かめる）
  APPLY_INTENT_CHECK_FIRST: "check_order", // #1388 申込の意思の番は先に確かめる
  ESTIMATE_CHECK_FIRST_WIDE: "check_order", // #1523 確認＋見積の約束は物件確認を先に
  VIEWING_CHECK_OTHER_APPLICATION: "check_order", // #1432 他の方の申込が入っている部屋は案内の前に確認
  // ── 一手（返信か AIX か・組と順番・決め打ちの上書きを下げる＝ブレインに戻す）
  FIRST_CONTACT_READY_TWO_STAGE: "act", // #36 2段（返信→AIX）
  TWO_STAGE_STAMP_ACK: "act", // #97
  TWO_STAGE_SCREENING_NO_REWRITE: "act", // #98
  BROUGHT_SCREENING_NO_PROMISE: "act", // #113
  TWO_STAGE_ACK_NO_CHECK: "act", // #229
  TWO_STAGE_EQUIP_DEFER_BRINGIN_ONLY: "act", // #1336
  TWO_STAGE_KEEP_AIX_AFTER_PROMISE: "act", // #1531
  TWO_MESSAGE_SEND_TEMPLATE: "act", // #421 AIX の種類ごとの2通の形（組）
  TURN_ELAPSED_TWO_CHOICE: "act", // #15 お客様の通からの経過時間で返信と AIX
  BRAIN_DEMOTE_SEARCH_EXHAUSTED: "act", // #40 決め打ちを材料に下げる
  BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3: "act", // #875
  BRAIN_DEMOTE_WORK_SUPPORT: "act", // #1461
  BRAIN_DEMOTE_CONDITIONS_INCOMPLETE: "act", // #1496（コードはまだ）
  STAFF_PROMISE_C_NOTE_FOLLOW: "act", // #598
  HOLD_BRAIN_MOVE_FIRST: "act", // #1460 検討中の往復の型よりブレインを先に
  PAIR_BRAIN_FIRST: "act", // #1348 往復の型よりブレインを先に
  SCREENING_SIGNAL_BRAIN_FIRST: "act", // #169 審査の問いはブレインを先に
  BRAIN_AIX_PICKER_MAP: "act", // #1100 AIX のボタンとピッカー
  AIX_CATALOG_DECIDED: "act", // #1943 AIX の決めをブレインの一覧に
  AIX_DICTIONARY_FULL: "act", // #1266 AIX の辞書（使う時）
  BRAIN_AIX_FOLLOWS_PROMISE_ONLY: "act", // #1490
  AIX_DESK_PROMISE_RECHECK: "act", // #1500
  AIX_CHECK_DIRECT_NOW: "act", // #1188 資料に無い事はすぐ AIX【確認した】
  BRAIN_CHECK_PROMISE_FLOW: "act", // #1168 確認の約束の後の流れ
  BRAIN_PICKUP_PROMISE_FLOW: "act", // #1171 ピックアップの約束の後の流れ
  HOLD_NEW_ARRIVAL_PIERCE: "act", // #1431 保留の番の新着
  SECOND_RANK_DECLINE_CONTINUE: "act", // #1464 断りの番
  REPLY_NO_UNASKED_PROMISE: "act", // #1385 答えるだけの番に頼まれていない約束を付けない
  REPLY_NO_UNASKED_PROMISE_GAPS: "act", // #1488
  REPLY_NO_UNASKED_MUST_INCLUDE: "act", // #1513
  GENERAL_MOVEIN_ANSWER: "act", // #1335 物件を指さない最短の入居はその場で
  FIRST_CONTACT_SELF_SEND_REPLY: "act", // #248
  BRAIN_LAYOUT_ASK_TEMPORARY: "act", // #574 竹内さんの決め No.17
  BRAIN_FAR_OTHER_FIRST: "act", // #575 竹内さんの決め No.19
  OVERDUE_NUDGE_RULE_LINE: "act", // #1183 催促の番の決まり
  PREVAIX_ESTIMATE_NARROW: "act", // #1386 見積の行の入口
  PREVAIX_BOUNDARY_V2: "act", // #1443（退役の候補）
  VIEWING_MEETING_AGREED_WIDE: "act", // #1524 内覧の待ち合わせ
  ACK_HEAD_ADDON_ASK: "act", // #1339 言い足しを受けて聞く返信
  BRAIN_DIR_FULL: "act", // #1352 ブレインの方向を切らずに書き手へ
  // 2026-12-30 統括役（#2066・棚卸しの「置けない物 2」）: 12/30 に on→testing へ開き直した行は閉じていない行に戻る＝表に無いと置けない物に入る
  CHECK_PARTIAL_ACK_CLOSE: "act", // #1999 竹内さんの決め 216ef0bb・357b2fb6 の締め（都度確認＋引き続きピックアップ）の1行をブレインの材料に（書き手の側 unavailableAckClose も同じスイッチ）
  // ── 下流: 返信の書き手
  COMPOSE_PHRASE_CATALOG: "writer", // #195
  COMPOSE_PHRASE_CATALOG_V2: "writer", // #171
  COMPOSE_PLAN_ROWS_V2: "writer", // #271
  CONDITION_SHAPE_KEEP_FIRST_ONLY: "writer", // #179
  REPLY_HINT_RESPECT_SAID: "writer", // #1098
  TSUNAGI_VIEWING_LINE: "writer", // #1227
  REPLY_CONDITION_TIERS: "writer", // #1241
  WRITER_PRORATED_RENT: "writer", // #1208
  PRORATED_TARGET_WIDE: "writer", // #1207
  SIMPLE_REC_TAKEUCHI_FORM: "writer", // #1472
  TIERS_READY_INITIAL_COST_NO_RENT: "writer", // #1101
  SCREENING_STATIC_TEXTS_EXTRA: "writer", // #1104
  CONTRACT_TERMS_SCREENING_GUARANTOR: "writer", // #1161
  CONTRACT_TERMS_ALL_SENT: "writer", // #1162
  CONTRACT_TERMS_PARKING_REQUEST: "writer", // #1573
  COMPANY_FACT_PROACTIVE: "writer", // #1190
  APPEAL_EFFECT_STUCK_LINE: "writer", // #1191
  COST_Q_OTHER_UNSENT: "writer", // #53
  BRAIN_GUARANTOR_WORDING: "writer", // #576 竹内さんの決め No.20（言い方）
  FOCUSED_ESTIMATE_LAST_SEND: "writer", // #1309
  // ── 下流: AIX の書き手
  AIX_SECOND_LEAN: "writer_aix", // #38
  AIX_SECOND_KNOWLEDGE: "writer_aix", // #51
  SECOND_APPEAL_COUNT_BY_SCENE: "writer_aix", // #70
  AIX_SECOND_APPEAL_POINTS: "writer_aix", // #75
  AIX_SECOND_LINK: "writer_aix", // #94
  SECOND_VACATING_ALL_AIX: "writer_aix", // #111
  AIX_SECOND_REREAD: "writer_aix", // #438
  AIX_BRAIN_CONTRACT_TEMPLATE: "writer_aix", // #283
  AIX_CONTRACT_SITUATION: "writer_aix", // #329
  AIX_BRAIN_READ_CARD: "writer_aix", // #827 ボタンを押した時に最新のブレインの読み
  AIX_READ_CARD_AIMS_LIVE: "writer_aix", // #1154
  AIX_READ_CARD_NARROW: "writer_aix", // #1155
  GUARANTOR_TARGET_CURRENT: "writer_aix", // #308 AIX【保証会社について】のどのお部屋の話か
  PROPERTY_UNDERSTAND_CARD: "writer_aix", // #1234
  AIX_PROPERTY_FACTS_LINE: "writer_aix", // #1251
  AIX_PROPERTY_FACTS_IMAGE: "writer_aix", // #1252
  AIX_TIERS_IMAGE_LAYOUTS: "writer_aix", // #1257
  AIX_RECOMMEND_ROOMS_JO: "writer_aix", // #1247
  AIX_PICKUP_AREA_EXTRA_REASON: "writer_aix", // #1248
  AIX_TIER_FIT_LINE: "writer_aix", // #1249
  PICKUP_SPEC_TIERS: "writer_aix", // #1250
  AIX_HEARING_KNOWN_TIERS: "writer_aix", // #1262
  AIX_REC_TIERS_MULTI: "writer_aix", // #1264
  PICKUP_FIT_NOW_LINE: "writer_aix", // #1151
  PREF_MAP_RANK: "writer_aix", // #1231
  PREF_MAP_EQUIP: "writer_aix", // #1233
  PREF_MAP_AIX_ABOUT: "writer_aix", // #1235
  PREF_MAP_AIX_PICKUP: "writer_aix", // #1238
  ESTIMATE_SIP_APPEAL: "writer_aix", // #417
  SENT_SCOPE_EQUIPMENT_AIX: "writer_aix", // #1342
  // ── 下流: 最終チェック
  FC_VERIFY_KEEP_OTHERS: "check", // #1518
  H4_CELL_STRIP: "check", // #1514 本質に無い確認の約束を行ごとに消す（出口）
  // ── 下流: 物差しと試験
  LINE_WATCH_MONEY_SAME: "next", // #1575
  REPLY_MATCH_BURST_ROUTE: "next", // #1436
  SHADOW_SCORE_REPLY_ON: "next", // #1592
  EXAM_STAGE_FROM_PROBLEM: "next", // #1520
  EXAM_QUEUE_USABLE: "next", // #1588
  EXAM_ADD_SKIP_BRAIN_NULL: "next", // #1618
  EXAM_GUARD_SKIP_NEVER_PASSED: "next", // #1619
  EXAM_COMPARE_LINE_EFF: "next", // #1620
  EXAM_NIGHT_BASE_FIRST: "next", // #1621
  EXAM_LEDGER_CHECK_TASKS: "next", // #1655
  EXAM_AUTO_BASELINE: "next", // #1656
  EXAM_NIGHT_PLAN: "next", // #1657
  EXAM_NIGHT_BASE_FOLLOW: "next", // #1658
  EXAM_SELECT_BY_MARK: "next", // #1659
  EXAM_PROBLEM_RAG: "next", // #1660
  CONDUCTOR_LESSONS_FROM_EXAM: "next", // #1661
  // ── 下流: 物件出しと拡張
  STAR_SENT_LIKE: "tool", // #379
  MOVE_IN_SET_AT_HISTORY: "tool", // #1533
  SEARCH_NEXT_STEP: "tool", // #1927
  SECOND_PREF_CHILD: "tool", // #2026
  STATION_MAP_SERVE_STATIONS_ONLY: "tool", // #1445
  // ── 下流: スタッフの画面
  STAFF_TODO_FORMAT_V2: "staff", // #1526
  PICKER_SUGGEST_PROMISE: "staff", // #1664
  STAFF_TODO_OLD_PROMISES: "staff", // #667 やることリストの末尾に14営業日を過ぎた約束（12/30 on→testing で開き直した行）
  // ── 下流: 費用と運用
  BRAIN_BUDGET_AUTO_OPENAI: "ops", // #1144
  LEARN_DB_RETENTION_MODE: "ops", // #1420
  BRAIN_FRESH_VOLATILE_LAST: "ops", // #1182 入力の並び（キャッシュ）
};

/** 表の点検（純）: 知らない手の id・地図の行と二重に置いた名前 */
export function placementProblems(table: Readonly<Record<string, string>>, o: { stepIds: readonly string[]; mapSwitches: ReadonlySet<string> }): string[] {
  const ok = new Set<string>([...o.stepIds, ...DOWNSTREAM_ORDER]);
  const out: string[] = [];
  for (const [n, p] of Object.entries(table)) {
    if (!ok.has(p)) out.push(`${n}: 知らない手 ${p}`);
    if (o.mapSwitches.has(n)) out.push(`${n}: 連携の地図の行にもある（正本が2つ）`);
    if (!/^[A-Z0-9_]+$/.test(n)) out.push(`${n}: スイッチの名の形でない`);
  }
  return out;
}

export type PlacedRow = { id: number; sw: string; stage: string; owner: string | null };
export type PlacementTally = { byPlace: Record<string, PlacedRow[]>; onMap: number; unplaced: PlacedRow[] };

/** 台帳の行を手に分ける（純）: 地図の行に載る物は onMap に数えるだけ・表に無い物は unplaced（置けない物＝新しく足す） */
export function placementTallyOf(ledger: ReadonlyArray<{ id: number; stage: string; owner: string | null; switch_name: string }>, o: { table: Readonly<Record<string, PlaceId>>; mapSwitches: ReadonlySet<string> }): PlacementTally {
  const byPlace: Record<string, PlacedRow[]> = {};
  const unplaced: PlacedRow[] = [];
  let onMap = 0;
  for (const r of ledger) {
    const sw = String(r.switch_name ?? "").trim();
    if (!sw) continue;
    if (o.mapSwitches.has(sw)) { onMap++; continue; }
    const row: PlacedRow = { id: Number(r.id), sw, stage: r.stage, owner: r.owner };
    const p = o.table[sw];
    if (!p) { unplaced.push(row); continue; }
    (byPlace[p] ??= []).push(row);
  }
  for (const k of Object.keys(byPlace)) byPlace[k].sort((a, b) => b.id - a.id);
  return { byPlace, onMap, unplaced: unplaced.sort((a, b) => b.id - a.id) };
}

/** 人が読む形（新しい順の手 → 下流・段ごとの数・新しい行から） */
export function formatPlacementMd(t: PlacementTally, steps: ReadonlyArray<{ id: string; no: string; label: string }>): string {
  const L: string[] = ["## ④ 台帳のスイッチを流れの手に置く（新しい順・253a706b・表 scripts/lib/flow-placement.ts）", ""];
  const stageCount = (rows: PlacedRow[]) => {
    const c: Record<string, number> = {};
    for (const r of rows) c[r.stage] = (c[r.stage] ?? 0) + 1;
    return Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("・");
  };
  L.push("| 手 | 本数 | 段 | 新しい行から |", "|---|---|---|---|");
  for (const s of steps) {
    const rows = t.byPlace[s.id] ?? [];
    L.push(`| ${s.no} ${s.label} | ${rows.length} | ${stageCount(rows) || "-"} | ${rows.slice(0, 8).map((r) => `#${r.id} ${r.sw}`).join("・") || "（作った物が無い）"} |`);
  }
  for (const d of DOWNSTREAM_ORDER) {
    const rows = t.byPlace[d] ?? [];
    L.push(`| 下流 ${DOWNSTREAM_LABEL[d]} | ${rows.length} | ${stageCount(rows) || "-"} | ${rows.slice(0, 6).map((r) => `#${r.id} ${r.sw}`).join("・") || "-"} |`);
  }
  L.push("", `連携の地図の行に載っている物 ${t.onMap}本（そちらが正本）・置けない物（表に無い）${t.unplaced.length}本${t.unplaced.length ? `: ${t.unplaced.slice(0, 12).map((r) => `#${r.id} ${r.sw}`).join("・")}` : ""}`);
  return L.join("\n");
}
