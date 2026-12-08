# 作ったが off のまま（work_items stage=built_off）の振り分け — 2026-12-09 作業員E

統括役の頼み（竹内さん 12/09「作業をもっとよりよく回す」）。コードは書いていない。DB は 12/09 04〜05時 JST に読んだ（work_items・rollout_overrides）。
材料: 台帳の行 187（スイッチあり 154・無し 33）／main（ed5f5d84a）のコードの読み手のファイル／switch-stage の名簿の既定／rollout_overrides（この中の名前は3件だけ）／本番の env の写し（exam-queue/prod-env.json・この中の名前で on は無し）／試験の辞書（exam-dictionary.json の hit・marked）／試験の結果（exam-queue/results）。

## 数

| 種類 | 件数 |
|---|---|
| (a) 試験なしで on にできる | 12 |
| (b) brain-exam（か AIX の文の試験）が要る | 125 |
| (c) 取り下げ・まとめる・台帳の段の直しだけ | 20 |
| (d) 人の決めが要る（竹内さん／統括役） | 30 |

見方: 「段」は switch-stage の名簿にあれば「段 既定 off」、無ければ env の既定（台帳の switch_default）。rollout_overrides がある物は「表 all」等を足した。

## (a) 試験なしで on にできる — 上げる順の案（影響の小さい順）

竹内さんの決め 12/05「記録だけ／出口の決定論は Claude 確認不要」による。上げる前に、各スイッチの読み手が「根拠」のとおりかを1回だけ目で確かめてください（特に 6）。11・12 は統括役の 11/30 の決め（notExam）で、試験でなく監査の数で上げる物。

| 順 | # | スイッチ | 段 | 根拠 |
|---|---|---|---|---|
| 1 | 886 | EXAM_FROZEN_CLOCK_ALL | env 既定 off | 試験の係だけ（本番の道に無い） |
| 2 | 619 | ROUTE_SUBSTATE_ALSO_AT | env 既定 off | meta.apply_route の記録の欄だけ（route-record） |
| 3 | 669 | PROMISE_CALL_VIEW_FULFIL | 段 既定 off | 約束の取りこぼしの見張り（promise-drop-watch）だけ |
| 4 | 665 | PROMISE_KIND_WIDE | env 既定 off | 見張りの網を広げるだけ（promise-drop-watch）・試験 1→2 |
| 5 | 856 | PROMISE_CHECK_NO_SENT_CLOSE | 段 既定 off | 見張りの閉じ方（promise-drop-watch）だけ・試験 0→0 |
| 6 | 442 | PROMISE_RESTATE_MARK | env 既定 off | 下書きの言い直しの印だけ（文は変えない）。上げる前に印だけか1行確かめる |
| 7 | 207 | CHECK_FORM_VACATING_HOLD | env 既定 off | AIX【物件確認した】の画面の初期値だけ（スタッフが直せる） |
| 8 | 447 | PROPERTY_AGE_FROM_YEAR | 段 既定 off | 物件資料の築年の取り出し（出口の決定論） |
| 9 | 115 | BRAIN_INPUT_KEY_STRICT | env 既定 off | ブレインの入力の鍵（同じ入力の2回目を省く）＝判断は同じ・費用だけ |
| 10 | 118 | UNSEND_REFRESH | env 既定 off | 送信取り消しの後の片付け・作り直し（出口の決定論） |
| 11 | 152 | PROMISE_READ_UNIFIED | env 既定 off | 統括役の決め 11/30 notExam（ブレインの試験で測らない）＝約束の読み口を1つに。監査の数で上げる（影響は中） |
| 12 | 224 | VIEWING_SAME_DAY_ADD_ON | env 既定 off | 統括役の決め 11/30 notExam＝内覧当日の追加の流れ。監査の数で上げる（影響は中・#975 の網の広げと一緒に） |

## (b) 試験が要る — 並べ方の案（1晩 $10 のうち、この台帳に $6、残り $4 を他の作業員の試験に残す前提）

見込みの費用: 1問 約 $0.12（on 2回＋前を作る分・12/09 の on1a/on1b の係の見込みから）。悪化ありの組は ×1.5（--repeat=3）。効く問題は試験の辞書の hit/marked の多い方（上限12）。辞書に当たりが無い物は8問と置いた（先に効く問題を決める）。AIX の文の試験は1本 約 $0.3 と置いた（前例が少なく粗い）。

| 組 | 中身 | 件数 | 見込み |
|---|---|---|---|
| 1 | 試験済み（悪化0）→今の main で確かめ直して上げる | 6 | $3.12 |
| 2 | 効く問題あり・前の試験で悪化なし | 20 | $19.56 |
| 3 | 前の試験で悪化あり→ --repeat=3 で揺れか確かめる | 24 | $24.30 |
| 4 | 試験の辞書に効く問題が無い→先に効く問題を決める（--eff を示さないと関所で止まる） | 62 | $59.52 |
| 5 | AIX の文（exam-aix-text） | 13 | $3.90 |

合計 $110.40・**約 20 晩**（$6/晩）。組1→2 は一晩で数本ずつ上げられる。組4（62件）は効く問題が分からないまま積むと「余地0」で止まる（12/09 の e-scope-first-re3 と同じ）ので、先に効く問題を決める作業（コードの読み・試験の辞書の印の足し）が要る＝晩の数より昼の手間が大きい。

| 晩 | 組 | # | スイッチ | 段 | 効く問題 | 見込み | メモ |
|---|---|---|---|---|---|---|---|
| 1 | 1 | 304 | COMPANY_FACT_SCREENING_DAYS_UNIFY | env 既定 off | 1 | $0.12 | brain-exam・前の試験 fc-days-dig 1→1 |
| 1 | 1 | 173 | BRAIN_DEPTH_V2 | env 既定 off | 2 | $0.24 | brain-exam・前の試験 je-pair-rc-dv2 3→3・悪化 q094（組で） |
| 1 | 1 | 175 | BRAIN_READ_CANDIDATES | env 既定 off | 5 | $0.60 | brain-exam・前の試験 je-pair-rc-dv2 3→3・悪化 q094（組で） |
| 1 | 1 | 179 | CONDITION_SHAPE_KEEP_FIRST_ONLY | env 既定 off | 6 | $0.72 | brain-exam・前の試験 shape-first-on 2→2 |
| 1 | 1 | 195 | COMPOSE_PHRASE_CATALOG | env 既定 off | 6 | $0.72 | brain-exam・前の試験 compose-bundle-on4 1→1 |
| 1 | 1 | 271 | COMPOSE_PLAN_ROWS_V2 | env 既定 off | 6 | $0.72 | brain-exam・前の試験 i1115-brief-rowsv2b 2→2 |
| 1 | 2 | 374 | CONTRACT_TERMS_PET_CLEANING | env 既定 off | 1 | $0.12 | brain-exam・前の試験 w1-pc-on2 0→1 |
| 1 | 2 | 40 | BRAIN_DEMOTE_SEARCH_EXHAUSTED | env 既定 off | 2 | $0.24 | brain-exam・前の試験 d-b2-brain-demote-search-exhauste-1205 4→4 |
| 1 | 2 | 72 | COND_PICKUP_SENT_FIRST | env 既定 off | 2 | $0.24 | brain-exam・前の試験 h1118-csf-q439 1→1 |
| 1 | 2 | 56 | OUR_PARTS_PROMISE_WIDE | 段 既定 off | 3 | $0.36 | brain-exam・前の試験 d-b2-our-parts-promise-wide-1205 1→1 |
| 1 | 2 | 141 | ACK_CONFIRM_WAIT_LINE | 段 既定 off | 5 | $0.60 | brain-exam・前の試験 d-b2-ack-confirm-wait-line-1205 3→3 |
| 1 | 2 | 737 | ROUTE_MOVE_IN_LATER_SPLIT | 段 既定 off | 5 | $0.60 | brain-exam・前の試験 l2-cl-milsplit-1205b 0→0 |
| 2 | 2 | 279 | BRAIN_MESSAGE_PLAN | env 既定 off | 7 | $0.84 | brain-exam・前の試験 l2-cl-msgplan-1205 0→0 |
| 2 | 2 | 739 | VIEWED_STATE_LINE | 段 既定 off | 7 | $0.84 | brain-exam・前の試験 l2-cl-viewed-1205b 0→0 |
| 2 | 2 | 246 | LATENT_FIVE | env 既定 off | 8 | $0.96 | brain-exam・前の試験 l2-cl-lat5-uncertain-1205 1→1 |
| 2 | 2 | 873 | APPLY_ROUTE_BACKPLAN | 段 既定 off | 8 | $0.96 | brain-exam・前の試験 l2-cl-backplan-uncertain-1205 0→0 |
| 2 | 2 | 87 | BRAIN_DEEP_RECHECK | env 既定 off | 10 | $1.20 | brain-exam・前の試験 c-deeprecheck-1205 1→1 |
| 2 | 2 | 235 | TSUNAGI_ONE_PLACE | env 既定 off | 10 | $1.20 | brain-exam・前の試験 c-tsunagi-1205 2→2 |
| 3 | 2 | 815 | ACK_SOFT_NEXT | env 既定 off | 11 | $1.32 | brain-exam・前の試験 l2-cl-asn-1205 5→5 |
| 3 | 2 | 151 | CHECK_ORDER_GUIDE | 段 既定 off | 12 | $1.44 | brain-exam・前の試験 a-bo-cog-1201-p2 4→5 |
| 3 | 2 | 612 | ACK_PICKUP_AIX_PATH | 段 既定 off | 12 | $1.44 | brain-exam・前の試験 l2-cl-ackpick-1205b 0→0 |
| 3 | 2 | 626 | BRAIN_RULE6_OPEN_PROMISE | 段 既定 off | 12 | $1.44 | brain-exam・前の試験 c-rule6-1205 2→3 |
| 4 | 2 | 800 | CHAIN_INSIGHT_LINE | 段 既定 off | 12 | $1.44 | brain-exam・前の試験 a-chain-1129-p4 1→1 |
| 4 | 2 | 814 | UNANSWERED_ASKS_LINE | env 既定 off | 12 | $1.44 | brain-exam・前の試験 a-c-unanswered-1201-p3 3→3 |
| 4 | 2 | 821 | CHECK_NOW_POSSIBLE_LINE | 段 既定 off | 12 | $1.44 | brain-exam・前の試験 l2-cl-cnp-1205 0→0 |
| 4 | 2 | 874 | BRAIN_DEMOTE_ANSWERABLE_DIRECT | 段 既定 off | 12 | $1.44 | brain-exam・前の試験 n-bdad-re-1202 3→3 |
| 5 | 3 | 127 | COMPOSE_ORDER_TABLE | env 既定 off | 2 | $0.36 | brain-exam・前の試験 w10-order-on1 4→4・悪化 q064 |
| 5 | 3 | 167 | BRAIN_RULES_678_FACTS | env 既定 off | 2 | $0.36 | brain-exam・前の試験 w19-rules678-on 2→1・悪化 q024 |
| 5 | 3 | 97 | TWO_STAGE_STAMP_ACK | env 既定 off | 3 | $0.54 | brain-exam・前の試験 d-b2-two-stage-stamp-ack-1205 3→2・悪化 12/06 w1 |
| 5 | 3 | 113 | BROUGHT_SCREENING_NO_PROMISE | env 既定 off | 3 | $0.54 | brain-exam・前の試験 d-b2-brought-screening-no-promise-1205 1→1・悪化 12/06 w1 |
| 5 | 3 | 124 | BRAIN_MATERIAL_FETCH | env 既定 off | 3 | $0.54 | brain-exam・前の試験 j1115b-fetchB 2→2・悪化 q186 |
| 5 | 3 | 306 | BRAIN_SEVEN_FIELDS | 段 既定 off | 3 | $0.54 | brain-exam・前の試験 bundle-1121-p4-bAB 1→0・悪化 q450（組で） |
| 5 | 3 | 239 | COMPOSE_ELEMENTS | env 既定 off | 4 | $0.72 | brain-exam・前の試験 w23-ce-on3 4→4・悪化 q073 |
| 5 | 3 | 871 | APPLY_ROUTE_ACK_SETUP_NOT_TODAY | 段 既定 off | 5 | $0.90 | brain-exam・前の試験 a-rn-ack-setup-not-today-1129 5→3・悪化 11/29 w2 |
| 5 | 3 | 872 | APPLY_ROUTE_GREETING_SENT_SKIP | 段 既定 off | 5 | $0.90 | brain-exam・前の試験 a-rn-greeting-sent-skip-1129 5→4・悪化 11/29 w1 |
| 6 | 3 | 69 | SENT_CONFIRMED_NOTE | env 既定 off | 6 | $1.08 | brain-exam・前の試験 off-g1-vcafix-p5 4→4・悪化 q015 4/4→2/4（11/05・3本共通＝揺れの疑い） |
| 6 | 3 | 88 | VIEWING_CONFIRMED_ACK_WAIT | env 既定 off | 6 | $1.08 | brain-exam・前の試験 off-g1-vcafix-p5 4→4・悪化 q015（同上） |
| 6 | 3 | 131 | PROMISE_DUE_NOTE | env 既定 off | 6 | $1.08 | brain-exam・前の試験 off-g1-vcafix-p5 4→4・悪化 q015（同上） |
| 6 | 3 | 145 | MATERIAL_FETCH_ESTIMATE_RECORDS | env 既定 off | 6 | $1.08 | brain-exam・前の試験 j1115b-fetchB 2→2・悪化 q186 |
| 6 | 3 | 176 | CONDUCTOR_OUR_SIDE_BRAIN | env 既定 off | 6 | $1.08 | brain-exam・前の試験 w7-q057-noOurSide 1→0・悪化 q057 |
| 7 | 3 | 198 | COMPOSE_LEAD_JUDGE_FIRST | 段 既定 off | 6 | $1.08 | brain-exam・前の試験 bundle-1121-p4-bAB 1→0・悪化 q450（組で） |
| 7 | 3 | 199 | COMPOSE_DEST_FROM_BRAIN | 段 既定 off | 6 | $1.08 | brain-exam・前の試験 bundle-1121-p4-bAB 1→0・悪化 q450（組で） |
| 7 | 3 | 218 | CONDITION_MOVE_IN_UNIFIED | env 既定 off | 6 | $1.08 | brain-exam・前の試験 grpb-rest-r-p3 1→0・悪化 q035 |
| 7 | 3 | 347 | COMPOSE_CLOSING_TABLE | 段 既定 off | 6 | $1.08 | brain-exam・前の試験 bundle-1121-p4-bAB 1→0・悪化 q450（組で） |
| 7 | 3 | 439 | INFO_FILL_MAP | 段 既定 off | 6 | $1.08 | brain-exam・前の試験 bundle-1121-p4-bB 1→0・悪化 11/21 組で w1 |
| 8 | 3 | 876 | MOVE_IN_GENERAL_QUESTION_LINE | 段 既定 off | 6 | $1.08 | brain-exam・前の試験 a-c-mig876-1201 3→2・悪化 q090 |
| 8 | 3 | 875 | BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3 | 段 既定 off | 7 | $1.26 | brain-exam・前の試験 a-dws3-1129-p2 3→2・悪化 q045 |
| 8 | 3 | 132 | EQUIPMENT_WISH_LOOKUP | 段 既定 off | 9 | $1.62 | brain-exam・前の試験 l2-cl-eqwish-uncertain-1205 3→3・悪化 道 q439 |
| 8 | 3 | 617 | APPLY_ROUTE_NEXT_BY_TURN | 段 既定 off | 11 | $1.98 | brain-exam・前の試験 a-rn-next-only-1130 4→3・悪化 q353（時計の揺れ・EXAM_FROZEN_CLOCK で直る型） |
| 9 | 3 | 35 | CONDUCTOR_EXCHANGE_LEDGER_BRAIN | env 既定 off | 12 | $2.16 | brain-exam・前の試験 a-c-exchange-1201-p3 5→4・悪化 12/01 w2 |
| 9 | 4 | 15 | TURN_ELAPSED_TWO_CHOICE | 段 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 9 | 4 | 16 | COMPOSE_DROP_DUPLICATES | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 9 | 4 | 37 | PICKUP_DIRECTION_BRAIN_ASK | env 既定 off | 8 | $0.96 | brain-exam・前の試験 on2-bb-p2 0→0 |
| 9 | 4 | 50 | COMPOSE_REWRITE | env 既定 off | 8 | $0.96 | brain-exam・前の試験 grp-reply 5→5 |
| 10 | 4 | 53 | COST_Q_OTHER_UNSENT | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 10 | 4 | 73 | CONDUCTOR_FOCUS_GUARD | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 10 | 4 | 96 | CONDUCTOR_INTAKE_STAFF_REFRESH | env 既定 off | 8 | $0.96 | brain-exam・前の試験 sr-on undefined |
| 10 | 4 | 117 | SCENE_SKILLS | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 10 | 4 | 119 | NEGOTIATION_PROMISE_SKIP_CONDITIONAL | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 10 | 4 | 136 | OUR_SIDE_CHECKED | env 既定 off | 8 | $0.96 | brain-exam・前の試験 chk-on undefined |
| 11 | 4 | 137 | BRAIN_FLOW_SIGNALS | 段 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 11 | 4 | 150 | BRAIN_JUDGE_BASIS_NEXT | env 既定 off | 8 | $0.96 | brain-exam・前の試験 d-b2-brain-judge-basis-next-1205 0→0 |
| 11 | 4 | 155 | BRAIN_ROUTE_TYPE_MATERIAL | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 11 | 4 | 170 | TASK_RESULT_TO_LEDGER | 段 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 11 | 4 | 183 | BRAIN_OUTCOME_LEARN | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 11 | 4 | 197 | COMPOSE_HOW_BY_TYPE | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 12 | 4 | 200 | CONDUCTOR_EXCHANGE_LEDGER | env 既定 off | 8 | $0.96 | brain-exam・前の試験 el-on undefined |
| 12 | 4 | 202 | PROMISE_DEADLINE_WORDS | 段 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 12 | 4 | 204 | SENTENCE_PATTERN_CATALOG | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 12 | 4 | 206 | CLOSER_COMMIT_RULE_FIRST_ONLY | env 既定 off | 8 | $0.96 | brain-exam・前の試験 on2-bb-p2 0→0 |
| 12 | 4 | 209 | BRAIN_MATERIAL_MISS_NOTE | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 12 | 4 | 211 | BRAIN_RELATIVE_DATES | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 13 | 4 | 223 | NO_VIEWING_HESITATION_ONLY | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 13 | 4 | 229 | TWO_STAGE_ACK_NO_CHECK | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 13 | 4 | 247 | COMPOSE_HEAD_SPLIT | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 13 | 4 | 248 | FIRST_CONTACT_SELF_SEND_REPLY | env 既定 off | 8 | $0.96 | brain-exam・前の試験 ss-on undefined |
| 13 | 4 | 257 | BRAIN_JUDGE_BASIS | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 13 | 4 | 270 | ASK_PARTS_MIXED_NEEDS_CHECK | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 14 | 4 | 274 | NEXT_MOVE_CONCRETE | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 14 | 4 | 275 | COMPOSE_ELEMENT_TYPES | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 14 | 4 | 276 | TIME_FACTS | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 14 | 4 | 281 | BRAIN_REACTION_PREDICT | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 14 | 4 | 303 | FEELING_CONDUCTOR_TABLE | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 14 | 4 | 305 | CONDUCTOR_NEAR_ANATOMY | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 15 | 4 | 307 | BRAIN_OWNER_BOOK_ONLY_BASE | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 15 | 4 | 332 | AIX_DESK_COMMAND | env 既定 shadow | 8 | $0.96 | brain-exam・前の試験 desk-agreement-1110 undefined |
| 15 | 4 | 367 | AIX_CATALOG_LEARNED | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 15 | 4 | 427 | IMAGE_READ_ROOMS | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 15 | 4 | 465 | BRIEF_FILL_FROM_TYPE | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 15 | 4 | 468 | BRAIN_SCREENSHOT_SPEAKER | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 16 | 4 | 511 | PICKUP_WHY_TO_BRAIN | 段 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 16 | 4 | 573 | BRAIN_CLOSED_THANKS_NO_REPLY | 段 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 16 | 4 | 575 | BRAIN_FAR_OTHER_FIRST | 段 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 16 | 4 | 576 | BRAIN_GUARANTOR_WORDING | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 16 | 4 | 577 | BRAIN_RECHECK | env 既定 shadow | 8 | $0.96 | brain-exam・試験なし |
| 16 | 4 | 578 | SITUATION_TIMELINE_WIDE | 段 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 17 | 4 | 589 | VIEWING_CONFIRMED_ONLY | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 17 | 4 | 590 | TIMELINE_VIEWING_HOLD | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 17 | 4 | 595 | BRIEF_CARRY_TO_WRITER | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 17 | 4 | 614 | BRAIN_AIX_CATALOG_MAP | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 17 | 4 | 621 | VIEWING_LAPSED_BRANCH | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 17 | 4 | 625 | ACK_FORM_COUNT_WITH_AIX | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 18 | 4 | 673 | COMPOSE_PLAN_REUSE | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 18 | 4 | 674 | BRIEF_READ_EXTRA | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 18 | 4 | 681 | TURN_READ | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 18 | 4 | 728 | CONDUCTOR_DEAL_FLOW_LINE | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 18 | 4 | 747 | MATERIAL_PRIORITY | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 18 | 4 | 791 | PICKUP_WHY_PENDING_MATCH | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 19 | 4 | 795 | ROUTE_MINDSET_LINE | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 19 | 4 | 829 | PENDING_CHECK_ANSWERED_GUARD | 段 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 19 | 4 | 830 | VACATE_VIEWING_HOLD_FIRST | 段 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 19 | 4 | 855 | SITUATION_WRITER_TIMELINE_PROMISES | env 既定 off | 8 | $0.96 | brain-exam・試験なし |
| 19 | 5 | 38 | AIX_SECOND_LEAN | env 既定 off | — | $0.30 | AIX の文の試験（exam-aix-text）・試験なし |
| 19 | 5 | 51 | AIX_SECOND_KNOWLEDGE | env 既定 off | — | $0.30 | AIX の文の試験（exam-aix-text）・試験なし |
| 19 | 5 | 75 | AIX_SECOND_APPEAL_POINTS | env 既定 off | — | $0.30 | AIX の文の試験（exam-aix-text）・試験なし |
| 19 | 5 | 94 | AIX_SECOND_LINK | env 既定 off | — | $0.30 | AIX の文の試験（exam-aix-text）・試験なし |
| 19 | 5 | 135 | AIX_CHECK_VALUE_PREFILL | env 既定 off | — | $0.30 | AIX の文の試験（exam-aix-text）・前の試験 w1-prefill-on undefined |
| 19 | 5 | 138 | RECOMMEND_SECOND_WISH_NG | env 既定 off | — | $0.30 | AIX の文の試験（exam-aix-text）・試験なし |
| 19 | 5 | 140 | RECOMMEND_APPEAL_POINTS | env 既定 off | — | $0.30 | AIX の文の試験（exam-aix-text）・試験なし |
| 20 | 5 | 283 | AIX_BRAIN_CONTRACT_TEMPLATE | env 既定 off | — | $0.30 | AIX の文の試験（exam-aix-text）・試験なし |
| 20 | 5 | 329 | AIX_CONTRACT_SITUATION | env 既定 off | — | $0.30 | AIX の文の試験（exam-aix-text）・試験なし |
| 20 | 5 | 330 | PICKUP_FOCUS_ONE | env 既定 off | — | $0.30 | AIX の文の試験（exam-aix-text）・試験なし |
| 20 | 5 | 421 | TWO_MESSAGE_SEND_TEMPLATE | env 既定 off | — | $0.30 | AIX の文の試験（exam-aix-text）・試験なし |
| 20 | 5 | 438 | AIX_SECOND_REREAD | env 既定 off | — | $0.30 | AIX の文の試験（exam-aix-text）・前の試験 w25-reread-exam-p2 undefined |
| 20 | 5 | 827 | AIX_BRAIN_READ_CARD | 段 既定 off | — | $0.30 | AIX の文の試験（exam-aix-text）・前の試験 a-card827-1129 undefined |

## (c) 取り下げ・まとめる・台帳の段の直しだけ（理由つき）

| # | スイッチ | 理由 | 題 |
|---|---|---|---|
| 2 | （無し） | v2 は #82（書き手が自分で分ける）に置き換え（next_step） | 送る物の並びの分け方 v2・2段の書き換え check_question（作 |
| 31 | （無し） | 台帳の案 D（もう要らない・済みの疑い） | 統括の重点・場面ごとの正解の札（作業員5・vector-1105） |
| 63 | （無し） | 台帳の案 D（もう要らない・済みの疑い） | 弱い所 351: 送った物件への「気になります」を返信で内覧に誘う |
| 84 | （無し） | 台帳の案 D（もう要らない・済みの疑い） | 統括の棚卸しと深く読む第2段（作業員4・11/05） |
| 133 | BRAIN_OPENER_SCHEMA | LATENT_FIVE（#246）を brain-core に配線するだけの組＝#246 にまとめる | BRAIN_OPENER_SCHEMA（既定 off）: feat(作業員1 |
| 272 | COMPOSE_ROWS_V2_SUB_BRIDGE | COMPOSE_PLAN_ROWS_V2（#271）の中の小スイッチ＝#271 にまとめる | COMPOSE_ROWS_V2_SUB_BRIDGE（既定 off）: 役目 |
| 284 | ACK_FORM_TAKEUCHI | 本文に「既定 off（入れない）: YUMA4/5 の試しで外した」＝試して入れないと決めた物 | ACK_FORM_TAKEUCHI（既定 off）: ⚠ 既定 off（入れ |
| 313 | （無し） | スイッチの無いコードの直し＝built_off の段が合わない（done か in_progress に） | 11/13 竹内さんの指示: AIX の種類などの記録も、土台を作って細かい |
| 331 | TODO_TWO_LINE | rollout_overrides で既に all（12/08）＝台帳の段が古いだけ。rolled_out 等に直す | TODO_TWO_LINE（既定 off）:  2行目: 次にする事。決まっ |
| 357 | BRAIN_OPENER_USE | 台帳の案 D（もう要らない・説明に置き換え・旧の印） | BRAIN_OPENER_USE（既定 off）:  meta への写し・d |
| 407 | SEND_COMBO_TABLE | 11/30 統括役の決め「台帳は on だったが本番は off が正しい」＝off のまま閉じる | SEND_COMBO_TABLE（既定 off）: 返信と AIX の組の表 |
| 471 | CHECK_NAME_FILL | rollout_overrides で既に yuma（12/08）＝台帳の段を yuma に直す（次は all の判断） | 物件確認した の物件を必ず把握（お客様が送ってきた物件の読み→確認の物件名を |
| 479 | （無し） | 親の土台（子の #511・PROPERTY_UNDERSTAND_CARD は別に進む）＝in_progress に | AIX ツールが物件をちゃんと理解する土台（ピックアップで送る物件ごとの事実 |
| 642 | （無し） | スイッチの無いコードの直し＝built_off の段が合わない（done か in_progress に） | 地図の穴: AIX の番（端末）› 物件 › 物件を送る場面（外れ3/19・ |
| 649 | （無し） | スイッチの無いコードの直し＝built_off の段が合わない（done か in_progress に） | 時系列の帳面（situation_now.timeline.promises |
| 661 | （無し） | スイッチの無いコードの直し＝built_off の段が合わない（done か in_progress に） | 約束の地図の場面が粗い: B1 の場面（sceneOfPromise）が少な |
| 958 | TARGET_SUMOWARI | rollout_overrides で既に all（12/08）＝台帳の段が古いだけ | 画面の指摘の残り: TARGET_SUMOWARI（#377 から分けた） |
| 959 | （無し） | 親の束（中のスイッチは別の行 #53・#131・#69 等）＝重複 | 自信が低い番の残り: SCHEDULE_ASSERT_UNCONFIRMED |
| 960 | （無し） | 親の束（中のスイッチは別の行 #53・#131・#69 等）＝重複 | owner-fb の残りのスイッチ: COST_Q_OTHER_UNSENT |
| 975 | （無し） | #224 VIEWING_SAME_DAY_ADD_ON の網の広げ＝#224 にまとめる | VIEWING_SAME_DAY_ADD_ON の網を広げる: 内覧当日の「 |

## (d) 人の決めが要る

| # | スイッチ | 何を決めるか | 題 |
|---|---|---|---|
| 12 | （無し） | 答え待ち（統括役）: （前の持ち主 作業員M・11/26 分野で決め直し）統括役: 物差しの push | 送る物の並びの物差し・弱い所 q367（BRAIN_PROMISE_PICK |
| 30 | （無し） | 答え待ち（統括役）: question-first の直し（既定 off）・q014 等の正解の見直し | こちら側の状態を文の側だけへ・問いが先の条件ヒアリング・q013（作業員4・ |
| 45 | （無し） | 答え待ち（統括役）: SCREENING_CONSULT_NO_CHECK は off のまま（q33 | q332 原因2: 審査の相談に確認の約束を付ける |
| 64 | （無し） | 答え待ち（統括役）: 既定 on にしない（確認の約束が減らない）。次の段: 場面の信号 signal | 弱い所 349 (b): S3 の check_question の書き換え |
| 77 | （無し） | スイッチ名が無い・次の手: ①の後 | 統括の土台 ②: 材料どうしの食い違いの見張り（q091 の型） |
| 80 | （無し） | 答え待ち（統括役）: 統括役: push・CONDUCTOR_INTAKE_STAFF_REFRESH | こちら側の状態を文の側だけへ（載せ直し）・入口のキャッシュの穴（作業員4・1 |
| 82 | （無し） | 答え待ち（竹内さんか統括役）: （前の持ち主 作業員M・11/26 分野で決め直し）書き手の1行でも分かれない＝ | 送る物の並び・書き手が自分で分ける（REPLY_SPLIT_WRITER_S |
| 104 | （無し） | 答え待ち（統括役）: （前の持ち主 作業員K・11/26 分野で決め直し）push は統括役。575  | こちら側の状態をブレイン本体と AIX の統括に・AIX の訴求の型（作業員 |
| 128 | （無し） | 答え待ち（統括役）: 試験は 575 の型の問題（結果を伝えた後のお客様の問い）を作ってから。統括役の | 弱い所 575 確かめ済みの事実の欄（作業員4・11/11） |
| 192 | （無し） | 答え待ち（竹内さんか統括役）: （前の持ち主 作業員H・11/26 分野で決め直し）答え待ちの間は他の切れ（⑤新 | つなぎの切れ ×7 |
| 208 | （無し） | スイッチ名が無い・次の手: （前の持ち主 作業員M・11/26 分野で決め直し）Vercel READY を | AIX の統括と担当の札（03d2bdd2・ad20192b） |
| 219 | （無し） | 答え待ち（竹内さんか統括役）: 11/04 頃 brain:material-miss の件数を数えて on の | ブレインの材料が DB の時間切れで黙って空になる件 |
| 241 | （無し） | 答え待ち（竹内さんか統括役）: （前の持ち主 作業員M・11/26 分野で決め直し）どちらも既定 off のまま | 弱い所 596 入口の読みをブレインへ（作業員4・11/12） |
| 254 | BRAIN_FAST_SLOW | 慣れた番は安い道に（品質と費用の引き換え） | BRAIN_FAST_SLOW（既定 off）: ブレイン D案4つ目「慣れ |
| 268 | （無し） | 答え待ち（竹内さんか統括役）: 既定にするか（推奨: --reuse-fixture を試験の司令塔の既定に）・ | 試験の書き込みを減らす（作業員1の案③A・B） |
| 269 | （無し） | 答え待ち（竹内さんか統括役）: main へのマージと竹内さんの on。YUMA の確かめ: 前日に明日入りの下 | 日付をまたいだ古い下書き（#4）・試験の時刻の秒の切り捨て点検 |
| 286 | FINAL_CHECK_GATE | 最終チェックを省く番を決める（品質と費用の引き換え） | FINAL_CHECK_GATE（既定 off）: feat(最終チェックの |
| 294 | （無し） | 答え待ち（竹内さんか統括役）: （前の持ち主 作業員H・11/26 分野で決め直し）ef6700ae の pus | 作業員14 一通の読み（対象×意図×気持ち×こちら側×誘導） |
| 300 | CONDUCTOR_STAFF_CHECK | 自信が無い番を人に回す段（スタッフの動きが変わる・shadow のまま）＝回す線を竹内さんに | CONDUCTOR_STAFF_CHECK（既定 shadow）:  |
| 315 | （無し） | 答え待ち（統括役）: tsc-remote 0 を読んで統括役の OK で push・夜に on で確 | 申込以降の番を分からない事に入れない門（11/13 朝の穴） |
| 317 | （無し） | 答え待ち（統括役）: （前の持ち主 作業員M・11/26 分野で決め直し）統括役: push・AIX_ | 弱い所 594・595 の配線（作業員4・11/12） |
| 352 | （無し） | 答え待ち（統括役）: 統括役の判断待ち | こちら側の状態を入口の統括に（弱い所 565・568・作業員4・11/11） |
| 363 | REAPPLY_FORM_ON_HAND_LINE | 12/06 竹内さんへの確認事項に入れた（a 渡す／b 今のまま／c 捨てる）の答え待ち | REAPPLY_FORM_ON_HAND_LINE（既定 off）:  →  |
| 375 | （無し） | 答え待ち（統括役）: 統括役の OK で push→READY 確認→翌朝の line-watch-e | E1〜E3 影の関所と自信の当たり |
| 376 | （無し） | 答え待ち（竹内さんか統括役）: 今夜 20:40 の line-watch-eval の後に、新しい番の aut | 525 見張りの場面が付かない番 |
| 379 | STAR_SENT_LIKE | 物件出しの🌟の順位（LINE のブレインでなく brain-exam で測れない）＝物差しを決める | STAR_SENT_LIKE（既定 off）: feat(物件出し・作業員K |
| 440 | OFFLINE_RESULT_MATERIAL | 竹内さんの採否（スタッフが1タップで結果を残す画面）の後 | 電話・内覧・管理会社・申込の結果をスタッフが1タップの選択肢で残し、こちら側 |
| 574 | BRAIN_LAYOUT_ASK_TEMPORARY | 竹内さんの決定 No.17「間取りを聞いただけはその回だけ」と、12/09 の30日の実データ（広げる問いはスタッフが全部「〜も含めて」で登録に足した・今回だけが正しかった番 0）が食い違う＝決め直しが要る | 竹内さんの決定 No.17: 間取りを聞いただけはその回だけの検索（BRAI |
| 615 | CHECK_RESULT_STATE | 試験できない（写しに line_tasks が無い）＋台帳はスイッチ無しの直し＝写しを足すか影で測るか | 確認の結果がブレインに届く道が無い（line_tasks.result 60 |
| 648 | SIP_JUDGE | 写しに材料（sent_image_properties）がある問題 1・試験で効かない＝影で測るか決める | スイッチが試験で一度も効かなかった組を見つける点検が無い: 昨夜の ess- |

## 気付き

- **#574 BRAIN_LAYOUT_ASK_TEMPORARY（竹内さんの決定 No.17）は、12/09 の ④ の調べと食い違う**。30日の condition_scope_decisions で、ブレインが今回だけにした30番のうち、スタッフの動きで答えが付いた10番は全部 permanent だった。3日以内に戻った書き込み7行のうち6行は、広げる問い（「〜ならどうですか」等）を今回だけで戻した物で、スタッフは全部「〜も含めて」で登録に足していた。on にする前に、竹内さんに決め直しを聞くのがよい。
- 組1の6本（#173 #175 #179 #195 #271 #304）は台帳に「既定 on のコミット（悪化0 済み）」とあるが、試験は 11/13〜11/29 で main がその後大きく進んだ。#173・#175 の最後の組（je-pair-rc-dv2）は q094 で w1。上げる前に1晩で確かめ直すのがよい。
- q015（前 4/4→今 2/4）の悪化は 11/05 の同じ組（off-g1）で3本（#69 #88 #131）にそろって出ている＝揺れの疑い。3本まとめて --repeat=3 で1回確かめれば足りる。
- #959・#960 は束の行で、中のスイッチは別の行にある。台帳の数が重複で多く見えている。
- rollout_overrides にある3本（#331 #958 は all、#471 は yuma）は、台帳だけ built_off のまま。台帳の段を直せば built_off は184件になる。
