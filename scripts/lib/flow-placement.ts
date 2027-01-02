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
  BRAIN_RAG_KNOWLEDGE_FETCH60: "aixmeta_rag", // #2092 ② ナレッジの引く数（段階の絞り on の今の発言の層 30→60・既定 off・2026-12-31 7時台 作業員W1）
  BRAIN_MATERIAL_PARALLEL: "aixmeta_rag", // #1831 近い番の意見を含む材料の読みを番の頭で先に走らせる（⓪ を一番早く）
  // 2027-01-02 統括役（#2253・KB 180ef0ef）: 置き場が無く受け持ち表に載らなかった物（試験に通っても自動で on にできなかった）
  BRAIN_KB_SIT_CONTEXT: "aixmeta_rag", // #818 状況の表の当て方（前の通の条件・確かめた決めを先に）
  BRAIN_KB_SIT_TURN_QUAL: "aixmeta_rag", // 状況の表の番の側の条件（出し切り・退去予定・確認の結果）
  RAG_KNOWLEDGE_SKIP_SCREENING: "aixmeta_rag", // 審査の事情の無い番は関連ナレッジの審査の行を外す
  JUDGE_EXAMPLES_ACK_LABEL: "aixmeta_rag", // 判断の手本の呼び名の直し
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
  // 2027-01-02 統括役（#2253・KB 180ef0ef）: 置き場が無く受け持ち表に載らなかった物（試験に通っても自動で on にできなかった）
  PENDING_CHECK_ANSWERED_GUARD: "situation", // #829 文で答えた確認は確認中から外す
  LEDGER_SAGASU_PROMISE: "situation", // #1488 手で打った探す約束も約束の台帳へ
  CUSTOMER_FACT_LEDGER: "situation", // お客様ごとの事実の帳面
  TIME_MAP_NEXT_DATE: "situation", // #808 次の一手を何日までに（時間の地図）
  SUMMARY_REQ_GROUNDED: "situation", // 要約の要望をお客様の発言の根で分ける
  BRAIN_LAST_TURN_REVIEW: "situation", // 前回の提案の後のメモ（書いた後どうなったか）
  CHECKPOINT_SKIP_APP_FORM: "situation", // 会話の要点の控えから申込の用紙の中身を省く
  MIXED_PROMISE_RESULT_SPLIT: "situation", // 1通に約束と結果が混ざった時、物件ごとに済みを分ける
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
  // 2027-01-02 統括役（#2253・KB 180ef0ef）: 置き場が無く受け持ち表に載らなかった物（試験に通っても自動で on にできなかった）
  BRAIN_COND_ORIGINAL_SIDE: "brain_read", // 条件の列の横に元の言い方
  BRAIN_COND_SCOPE_FIRST: "brain_read", // 条件の効く範囲を先に読む
  COND_MERGE_ADD_KEEP: "brain_read", // 条件の足し（前の条件を残す）
  SCOPE_ADD_REPAIR: "brain_read", // 条件の足しと入れ替えの読み直し
  SENT_IMAGE_SHEET_URLS: "brain_read", // 画像だけで送った資料の現況・入居可能日
  VIEWING_REF_ACCEPT: "brain_read", // 「その時間帯で」を候補の日を選んだ返事に読む
  BRAIN_FOCUS_DOC_DIGEST: "brain_read", // 主のお部屋の資料の要点
  BRAIN_RESEARCHER: "brain_read", // 記録を読んで行のまま渡す係
  APPEAL_POSITIVE_GUARD: "brain_read", // #1903 前向きの読みの読み直し（訴求の入口）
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
  NEAR_MAP_COLS_LATER_READ: "tree", // #2003 L2 の3段目の戻すスイッチ（既定 on・判断する道の似た番の行を運ぶ列の読みの形・2026-12-31 2時台 作業員W1。BRAIN_ROUTE_FIT と一緒に置き直す）
  BRAIN_ROUTE_FIT: "tree", // #2003 L2 手5 のブレインが道ごとに判断する道の名前（道の当てはめの1行の後ろ・2026-12-30 作業員W1。手5 が正本の並びに入ったら MAP_TREE_ROUTES_FIT と一緒に置き直す）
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
  AIX_FLOW_OLD_MAP_DROP: "goal", // #1727 案④ (0) 古い表【成約実績・次打ちマップ】を外す（on で分析と戦略の層の2か所から消える＝次の一手の候補の材料）
  // 2027-01-02 統括役（#2253・KB 180ef0ef）: 置き場が無く受け持ち表に載らなかった物（試験に通っても自動で on にできなかった）
  NEXT_SEND_LINK: "goal", // 前のどの通を受けて次を送るか（つながり）
  // ── ⑥ 確かめの順（先に確かめる）
  APPLY_INTENT_CHECK_FIRST: "check_order", // #1388 申込の意思の番は先に確かめる
  ESTIMATE_CHECK_FIRST_WIDE: "check_order", // #1523 確認＋見積の約束は物件確認を先に
  VIEWING_CHECK_OTHER_APPLICATION: "check_order", // #1432 他の方の申込が入っている部屋は案内の前に確認
  // ── 一手（返信か AIX か・組と順番・決め打ちの上書きを下げる＝ブレインに戻す）
  RESULT_NOW_READY_LINE: "act", // #2142 竹内さんの決め e97d7467（12/16）すぐ結果 AIX か約束の返信かを管理会社の営業時間でも分ける（2026-12-31 統括役・#2066 の置けない6本）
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
  AIX_CATALOG_ABOUT_SIBLINGS: "act", // #2125 案5（12/31 W1）ブレインの一覧に【物件について→設備について】（sent_equipment）と確認した→設備について の境目の線
  AIX_MOVEIN_DOC_ROUTE: "act", // #2168（12/31 W1・7b576a28）入居日の問いを資料で分ける表を4つの読み手で使う（物件について／管理会社に確認した）
  AIX_DICTIONARY_FULL: "act", // #1266 AIX の辞書（使う時）
  BRAIN_AIX_FOLLOWS_PROMISE_ONLY: "act", // #1490
  AIX_DESK_PROMISE_RECHECK: "act", // #1500
  AIX_CHECK_DIRECT_NOW: "act", // #1188 資料に無い事はすぐ AIX【確認した】
  BRAIN_CP_FLOOR_COLOR_READ: "act", // #2125 案1（12/30 W1）部品 brain-check-pattern の名簿: ブレインの細目 床の色について（mgmt_floor_color）を出口で捨てずに読む（入口の catalog は見せていた）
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
  // 2027-01-02 統括役（#2253・KB 180ef0ef）: 置き場が無く受け持ち表に載らなかった物（試験に通っても自動で on にできなかった）
  BRAIN_AIX_REGISTRY_FACTS: "act", // #1771 AIX の表の事実（竹内さんの番・違った時の判断）を一覧の行の下に
  AIX_CATALOG_BOUNDARY_NOTES: "act", // #688 隣の AIX との境目の1行
  AIX_DICT_CARD: "act", // #688 次の一手の候補の AIX の札
  BRAIN_DEMOTE_CUSTOMER_WILL_SEND_VIEWING: "act", // 決め打ちを下げる（持ち込みの予告と内覧）
  BRAIN_DEMOTE_SIGNAL_GUARANTOR: "act", // 決め打ちを下げる（保証会社の問い）
  BRAIN_DEMOTE_SIGNAL_ROOM_PHOTO: "act", // 決め打ちを下げる（室内写真）
  ESTIMATE_NEXT_BY_STAGE: "act", // 見積の後のお礼の番を申込か内覧かへ（竹内さんの決め 14b7d9af）
  TWO_STAGE_KEEP_AIX_NO_CUSTOMER_TURN: "act", // お客様の発言の無い番はブレインの AIX を書き換えない
  TWO_STAGE_KEEP_BRAIN_AIX: "act", // ブレインの AIX を2段の約束に書き換えない
  VIEWING_ADD_SENT_DIRECT: "act", // 決まった内覧に送った物件を足す番は即答（竹内さんの決め）
  // ── 下流: 返信の書き手
  APPEAL_POSITIVE_VIEWING_OPTIONAL: "writer", // #2008 竹内さんの決め 0a30aab7（12/28）前向きな返事の内覧の1文を必須から外す（appeal-timing の必須の1文＝書き手・最終チェックの内覧の点検も同じスイッチで外す）（2026-12-31 統括役）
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
  // 2027-01-02 統括役（#2253・KB 180ef0ef）: 置き場が無く受け持ち表に載らなかった物（試験に通っても自動で on にできなかった）
  NANISOTSU_BY_END_ROLE: "writer", // 2回目以降の何卒を通の終わり方で（竹内さんの決め 8ab7558d）
  NANISOTSU_END_ROLE_PS_COND: "writer", // #2058 条件の言い直しの番だけ（竹内さんの決め 8a0894d7）
  NANISOTSU_FIRST_ENTRANCE: "writer", // #1833 初回の何卒
  VIEWING_INVITE_AFTER_RESOLVED: "writer", // 答えで問題が無いと分かった時だけ最後に内覧へ（竹内さんの決め cf7f0c86）
  REPLY_NO_UNASKED_PROMISE_DIRECTION: "writer", // 頼まれていない約束の句を方向の文から外す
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
  // 2027-01-02 統括役（#2253・KB 180ef0ef）: 置き場が無く受け持ち表に載らなかった物（試験に通っても自動で on にできなかった）
  ADAPT_NO_PICKUP_PROMISE: "writer_aix", // 物件確認した の言い直しに探す約束を足させない
  AIX_READ_CARD_FIRST_AIMS_LIVE: "writer_aix", // #827 1通目の札の目的・中期を連投から
  AIX_READ_CARD_FIRST_RESULT_AIMS: "writer_aix", // #827 1通目の札の目的・中期を確認の結果から
  AIX_SECOND_DECLARE_SPLIT: "writer_aix", // 2通目の1行目は宣言だけ
  AIX_SECOND_THIRD_LINE: "writer_aix", // 2通目の3行目（広さ・希望の言葉・唯一の事実）
  AIX_SECOND_WISH_GAP_FIRST: "writer_aix", // 2通目で希望とのずれを先に（竹内さん 12/16）
  AIX_TOOL_FACTS_TO_REC: "writer_aix", // AIX ツールの物件の事実を物件オススメの文へ
  // ── 下流: 最終チェック
  FC_VERIFY_KEEP_OTHERS: "check", // #1518
  H4_CELL_STRIP: "check", // #1514 本質に無い確認の約束を行ごとに消す（出口）
  // ── 下流: 物差しと試験
  CONDUCTOR_INTAKE_DS_COMPARE: "next", // #2143 竹内さんの決め 75da346a（11/04）入口の統括の最初の読みを記録だけの間 5番に1番 DeepSeek でも読んで比べる＝比べの記録（入口の手そのものは CONDUCTOR_INTAKE の地図の行）（2026-12-31 統括役）
  LINE_WATCH_MONEY_SAME: "next", // #1575
  LINE_WATCH_MISS_CAUSE_FACT_ROOT: "next", // #2221 外れの原因の事実の根
  REPLY_MATCH_BURST_ROUTE: "next", // #1436
  SHADOW_SCORE_REPLY_ON: "next", // #1592
  BRAIN_SHADOW_OPENAI_STAGE_UP: "next", // #2185 竹内さんの決め 1986c79e: 段上げの候補だけ影の比べを本番と同じ OpenAI で off と on（影の送り先だけ・本番の答え・材料は変えない・2027-01-01 作業員W1）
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
  EXAM_FIT_LOOP_AUTO: "next", // #1721 (3) 当てはめの輪を係が晩の初めに積む（12/30 W2・既定 on・止める off）
  // 2027-01-02 統括役（#2253・KB 180ef0ef）: 置き場が無く受け持ち表に載らなかった物（試験に通っても自動で on にできなかった）
  AIX_DIFF_LEARN_SKIP_APPLY: "next", // 差分の学びから申込の期間を外す
  AIX_WEEKLY_LEARN_SKIP_APPLY: "next", // 週の学びから申込の期間を外す
  APPLYING_CUT_AT_APPLY: "next", // 申込の学びを申込の前で切る
  CLOSING_PATTERN_CUT_AT_APPLY: "next", // 成約の学びを申込の前で切る
  LATENT_INTENT_CUT_AT_APPLY: "next", // 潜在の読みの埋め戻しを申込の前で切る
  DIFF_DELETION_SKIP_RAG_EXCLUDED: "next", // 差分の学びから手本の外の行を外す
  EXAM_FOUNDATION_WIDE: "next", // #1587 効く問題の集まりを広げる
  EXAM_NIGHT_CAP_ACTUAL: "next", // #1625 晩の上限を実際の額で見る
  EXAM_ORDER_BY_MAP: "next", // 伸びしろの大きい葉の問題を先に
  NEAR_MAP_KEY_RECORD: "next", // #1890 近い番の並べ替えの答えを記録だけ
  REPLY_MATCH_AIX_BY_TEXT: "next", // 一致の物差し（AIX の中身を手打ちの番）
  REPLY_MATCH_AIX_ESTIMATE_BY_TEXT: "next", // 一致の物差し（見積書を手で送った番）
  REPLY_MATCH_LATER_AIX: "next", // 一致の物差し（同じ文の後に AIX の番）
  SHADOW_MARKS_FROM_OFF: "next", // 影の比べの印
  SHADOW_MASK_APPLY_DOCS: "next", // 影の比べの申込の書類の伏せ
  SHADOW_MASK_KEEP_DATES: "next", // 影の比べの伏せで日付を残す
  SHADOW_STAGE_ON_NOW: "next", // 影の比べの上書きを段の読みに
  SHADOW_STARVED_SLOT: "next", // 影の比べの回っていない対象を足す
  // ── 下流: 物件出しと拡張
  // 2026-12-31 統括役（#2066 の置けない6本のうち3本・どれも #1923 の直しで見えた作ったまま off の竹内さんの決め）
  RENT_MAX_MGMT_FLAG_STORE: "tool", // #2139 決め 8f6b32df（12/11）家賃の上限が管理費込みかの列に書く（読む側は RENT_MAX_MGMT_FLAG_READ）
  INITIAL_COST_TOTAL: "tool", // #2140 決め e7e50939（12/11）初期費用の上限は全部足した合計で比べ AD の割引も引く
  COND_CHANGE_UPDATE_14: "tool", // #2141 決め 300dd028（12/20）条件が変わったお客さんは更新日14日以内で検索する
  STAR_SENT_LIKE: "tool", // #379
  MOVE_IN_SET_AT_HISTORY: "tool", // #1533
  SEARCH_NEXT_STEP: "tool", // #1927
  SECOND_PREF_CHILD: "tool", // #2026
  STATION_MAP_SERVE_STATIONS_ONLY: "tool", // #1445
  // 2027-01-02 統括役（#2253・KB 180ef0ef）: 置き場が無く受け持ち表に載らなかった物（試験に通っても自動で on にできなかった）
  CUSTOMER_CREATED_TIERS: "tool", // お客様の行を作った直後に希望の地図
  CUSTOMER_TIERS_ON_READ: "tool", // 条件を読む口で希望の地図を作る
  MOVE_IN_RANGE_API: "tool", // 入居時期の文→期間（拡張が読む口）
  PREF_MAP_AREA_UNREAD: "tool", // 希望の地図の読めないエリア
  PREF_MAP_MOVE_IN: "tool", // 希望の地図の入居時期
  PROPERTY_BRAIN_DROP: "tool", // 物件の判定で外す
  SITE_STATION_ALIAS_LEARN: "tool", // #2022 駅の読み替えの学び
  // ── 下流: スタッフの画面
  STAFF_TODO_FORMAT_V2: "staff", // #1526
  PICKER_SUGGEST_PROMISE: "staff", // #1664
  STAFF_TODO_OLD_PROMISES: "staff", // #667 やることリストの末尾に14営業日を過ぎた約束（12/30 on→testing で開き直した行）
  // 2027-01-02 統括役（#2253・KB 180ef0ef）: 置き場が無く受け持ち表に載らなかった物（試験に通っても自動で on にできなかった）
  AIX_BROUGHT_TURN_FIRST: "staff", // #1662 物件確認した の物件名の先入れ
  AIX_ITEM_KEEP_PENDING_CHECK: "staff", // 物件確認の要対応を閉じない（約束の番）
  AIX_ITEM_KEEP_SAME_TURN: "staff", // 同じ番の読み直しで要対応を閉じない
  FIRST_CONTACT_PAIR: "staff", // 初回の2枚の AIX（竹内さんの決め 12/16）
  NEXT_PUBLIC_STAFF_REASON_TAP: "staff", // スタッフの理由のワンタップ
  // ── 下流: 費用と運用
  BRAIN_BUDGET_AUTO_OPENAI: "ops", // #1144
  LEARN_DB_RETENTION_MODE: "ops", // #1420
  BRAIN_FRESH_VOLATILE_LAST: "ops", // #1182 入力の並び（キャッシュ）
  // ══ 2026-12-30 統括役（台帳 #1770・#2066「今ある部品を全部どこかの手に置き」）: ブレインの材料の部品（app/lib/part-reach.ts の PART_ROWS）の名前のスイッチで、
  //   連携の地図にもこの表にも無かった 87本（台帳の行の無いスイッチ・12/29 の棚卸しは台帳の行だけを数えていた＝部品 161 のうち手に置けたのは 56）。
  //   置き方の線は上と同じ（名前と段の名簿 switch-stage.ts の注を読んで統括役が決めた）。部品の手は scripts/lib/part-place.ts がこの表と地図の行から引く
  // ─ ⓪ 番の頭の RAG
  BRAIN_OWNER_BOOK: "aixmeta_rag", // 部品 owner_book_cards
  // ─ ① 状況（入口の統括へ渡す物・約束の帳面・時間）
  CONDUCTOR_INTAKE_ROUTE: "situation", // 部品 intake_route
  CONDUCTOR_INTAKE_ESTIMATE: "situation", // 部品 intake_estimate
  CONDUCTOR_DEAL_FLOW_LINE: "situation", // 部品 deal_flow_intake
  CONDUCTOR_INTAKE_STAFF_REFRESH: "situation", // 部品 intake_staff_refresh
  CONDUCTOR_FOCUS_GUARD: "situation", // 部品 focus_guard
  CONDUCTOR_EXCHANGE_LEDGER: "situation", // 部品 exchange_intake
  CONDUCTOR_TODOS: "situation", // 部品 conductor_todos
  PROMISE_CALL_VIEW_FULFIL: "situation", // 部品 overdue_call_view
  PROMISE_CHECK_NO_SENT_CLOSE: "situation", // 部品 overdue_check_strict
  PROMISE_PICKUP_NO_CHECK_CLOSE: "situation", // 部品 overdue_pickup_strict
  PROMISE_ESTIMATE_KEEP_ALT: "situation", // 部品 estimate_keep_alt
  OUR_PARTS_PROMISE_WIDE: "situation", // 部品 our_parts_wide
  LEDGER_ESTIMATE_DECL_WIDE: "situation", // 部品 estimate_decl_wide
  BRAIN_RULE6_OPEN_PROMISE: "situation", // 部品 rule6_open・rule6_open_turn
  SENT_CONFIRMED_NOTE: "situation", // 部品 sent_confirmed
  UNANSWERED_ASKS_LINE: "situation", // 部品 unanswered
  MOVE_IN_LINE: "situation", // 部品 move_in_line
  BRAIN_FULFIL_TURN: "situation", // 部品 fulfil_turn
  CHECK_RESULT_STATE: "situation", // 部品 check_result_state
  APPLICATION_LINE_DOCS_ONLY: "situation", // 部品 application_line_docs_only
  BRIEF_READ_EXTRA: "situation", // 部品 brief_read_extra
  // ─ ② 今の番の読み（物件の話・反応・設備・材料の読み）
  PICKUP_WHY_TO_BRAIN: "brain_read", // 部品 pickup_why
  PICKUP_WHY_PENDING_MATCH: "brain_read", // 部品 pickup_why_pending
  SIP_JUDGE: "brain_read", // 部品 pickup_why_sip
  SIP_WHY_TO_BRAIN: "brain_read", // 部品 pickup_why_sip（2027-01-02 統括役・#2266 を昼の束に入れた時・SIP_JUDGE と同じ塊を段で開く＝同じ手）
  BRAIN_ESTIMATE_REACTION: "brain_read", // 部品 estimate_reaction
  REACTION_PASS_WIDE: "brain_read", // 部品 pass_wide
  EQUIPMENT_WISH_LOOKUP: "brain_read", // 部品 equip_wish
  EQUIP_INSTALL_ONLY_SPLIT: "brain_read", // 部品 equip_install_only
  EQUIP_TEXT_LOOSE: "brain_read", // 部品 equip_text_loose
  CURRENT_PROPERTY_NAME_REPAIR: "brain_read", // 部品 current_property_name_repair
  ESTIMATE_MULTI_PROPS: "brain_read", // 部品 estimate_multi_props
  MOVE_IN_GENERAL_QUESTION_LINE: "brain_read", // 部品 move_in_general
  BRAIN_MATERIAL_MISS_NOTE: "brain_read", // 部品 material_miss_note
  BRAIN_MATERIAL_FETCH: "brain_read", // 部品 material_fetch_got
  BRAIN_ROUTE_TYPE_MATERIAL: "brain_read", // 部品 route_type_material
  BRAIN_FAST_SLOW: "brain_read", // 部品 fast_slow
  PROPERTY_CONDITION_TIERS: "brain_read", // 部品 condition_tiers
  CONDITION_MAP_LINE: "brain_read", // 部品 condition_map
  // ─ ③ 地図の位置（駅の状態・分かれ道・細かい状態）
  STATION_STATE_LINE: "map_pos", // 部品 station_state
  ROUTE_MINDSET_LINE: "map_pos", // 部品 mindset_station
  STATION_OURS_SPLIT_LINE: "map_pos", // 部品 station_ours_split
  BRANCH_SPLIT_LINE: "map_pos", // 部品 branch_split
  VIEWED_STATE_LINE: "map_pos", // 部品 viewed_state
  VIEWING_LAPSED_BRANCH: "map_pos", // 部品 route_lapsed_viewing
  ROUTE_SUBSTATE_ALSO_AT: "map_pos", // 部品 substate_also_at
  SUBSTATE_MATCH_ADD: "map_pos", // #2175 ③-3 (a) 部品 substate_also_at（判断書の合うに足す行・ROUTE_SUBSTATE_ALSO_AT の入れ子・記録だけ）
  SUBSTATE_CONTEXT: "map_pos", // 部品 substate_context
  SUBSTATE_MULTI_STATION: "map_pos", // 部品 substate_multi_station
  ROUTE_ARMS_LINE: "map_pos", // 部品 route_arm
  // ─ ④ 木
  SCENE_TREE_LINE: "tree", // 部品 scene_tree
  // ─ ⑤ その先とゴール（次の一手の候補・逆算）
  ROUTE_NEXT_STONE_LINE: "goal", // 部品 next_stone
  BACKPLAN_NEXT_STONE: "goal", // 部品 backplan_next_stone
  STRATEGY_TABLE_LINE: "goal", // 部品 route_strategy
  DEAL_FLOW_PRE_APPLY_LINE: "goal", // 部品 deal_flow_pre_apply
  ACK_SOFT_NEXT: "goal", // 部品 ack_soft_next
  VACATE_VIEWING_HOLD_FIRST: "goal", // 部品 vacate_viewing_hold
  APPLY_ROUTE_PATH_LINE: "goal", // 部品 route_path_line
  ROUTE_MOVE_IN_LATER_SPLIT: "goal", // 部品 route_move_in_later_split
  // ─ ⑥ 確かめの順
  CHECK_ORDER_GUIDE: "check_order", // 部品 check_order_guide
  CHECK_NOW_POSSIBLE_LINE: "check_order", // 部品 check_now_possible
  // ─ 一手（返信か AIX か・AIX の道・決め打ちの下げ）
  AIX_DICTIONARY_LINE: "act", // 部品 aix_dictionary
  AIX_STATE_CARD: "act", // 部品 aix_state_card
  ACK_PICKUP_AIX_PATH: "act", // 部品 ack_pickup_path
  ACK_PICKUP_SEARCH_NOW: "act", // 部品 ack_pickup_search_now
  ACK_FORM_COUNT_WITH_AIX: "act", // 部品 ack_form_count_aix
  BRAIN_DEMOTE_ANSWERABLE_DIRECT: "act", // 部品 answerable_direct_fired・demote_answerable_direct
  SEARCH_CHOICE_TWO_MODE_SPLIT: "act", // 部品 search_choice_two_mode
  SEND_COMBO_TABLE: "act", // 部品 send_combo
  FIRST_CONTACT_AREA_ASK: "act", // 部品 first_contact_area_ask・first_contact_area_ask_two_stage
  BRAIN_MESSAGE_PLAN: "act", // 部品 message_plan
  COMPANY_FACT_CHECK_DIRECT: "act", // 部品 company_fact_check_direct
  BRAIN_TIERS_KEEP_PICKUP_AIX: "act", // 部品 tiers_keep_pickup_aix
  AIX_SET_ACK_TURN: "act", // 部品 aix_set_ack（#2307・返信か AIX か＝お礼だけの番は約束を果たす AIX）
  ALL_REPLY_KEEP_SEARCH_NOW: "act", // 部品 search_now_keep_aix（#598 ③・12/30 W1・出口の all_reply から探す今の番の物件の AIX を守る＝tiers_keep_pickup_aix と同じ手）
  AIX_CATALOG_LEARNED: "act", // 部品 aix_catalog_learned
  AIX_DESK_REVIEW_REPLY: "act", // 部品 aix_desk_review
  VIEWING_CONFIRMED_ACK_WAIT: "act", // 部品 viewing_confirmed_ack
  COND_PICKUP_SENT_FIRST: "act", // 部品 cond_pickup_sent_first
  // ─ 下流: 返信の書き手（会社の事実・契約条件の網・書き出し）
  PRORATED_RENT_LINE: "writer", // 部品 prorated_rent_line
  COMPANY_FACT_BROKERAGE_FEE: "writer", // 部品 brokerage_fee_sumora・brokerage_fee_ieyasu_giga
  COMPANY_FACT_SWITCH_AGENCY: "writer", // 部品 switch_from_other_agency
  COMPANY_FACT_RESIDENTIAL_ONLY: "writer", // 部品 residential_only
  COMPANY_FACT_WHERE_AGENCY: "writer", // 部品 where_agency
  COMPANY_FACT_VIEWING_AREA: "writer", // 部品 viewing_area
  COMPANY_FACT_PAYMENT_TRANSFER_FIRST: "writer", // 部品 payment_transfer_first
  CONTRACT_TERMS_PET_CLEANING: "writer", // 部品 contract_pet_cleaning
  BRAIN_OPENER_SCHEMA: "writer", // 部品 opener_schema
  BACKPLAN_TO_WRITER: "writer", // 部品 backplan_to_writer
  // ─ 下流: 費用と運用
  BRAIN_FRESH_STABLE_ORDER: "ops", // 部品 fresh_stable_order
  // 2027-01-02 統括役（#2253・KB 180ef0ef）: 置き場が無く受け持ち表に載らなかった物（試験に通っても自動で on にできなかった）
  AUTOMATION_PENDING_LIGHT: "ops", // 待ちの候補の読みを軽く
  LOCAL_STALL_WATCH: "ops", // 手元の止まりの見張り
  SUPERVISOR_PRO_PROMPT_ORDER: "ops", // 統括 Pro の材料の並び（当たり）
  SUPERVISOR_PRO_REUSE_SAME: "ops", // 統括 Pro の同じ材料は前の答え
  BRAIN_PROVIDER_OPENAI_AUTO_SEND: "ops", // 自動返信の番の呼び先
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
