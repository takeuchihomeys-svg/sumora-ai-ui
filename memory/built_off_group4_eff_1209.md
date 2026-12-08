# built_off 組4（62本）の効く問題の案 — 2026-12-09 作業員E

作り方（重い DB 読みなし・手元の物だけ）: 試験の辞書（exam-dictionary.json の型・場面・材料）＋spec.json の問題の文（型・正解・asks・why）＋前の試験の --only（exam-queue/done）を、各スイッチの役目（ファイルの頭の説明）から決めた型・場面・語で点を付けて並べた。
「効く」＝今の off の基準（brain-exam-baseline）で過半数合格していない問題（余地あり・値打ちの関所を通る）。「守り」＝今 off で合格している近い問題（悪化を見る）。
確からしさ: 高＝前の試験か材料の印で当たっている／中＝語・正解・場面で当たる／低＝型だけ（積む前にコードを読んで差し替える）。積む時は --switch=<名> --env=<名>=on --only=<効く＋守り> --eff=<効く>。
同じ組を持つスイッチ（例: 統括の指示書の4本）は一緒に積むか、1本ずつ同じ問題で比べる。

数: 高 11・中 33・低 15・効く問題を作れない／余地なし 3

| # | スイッチ | 効く（余地あり） | 守り | 確からしさ | 注 |
|---|---|---|---|---|---|
| 15 | TURN_ELAPSED_TWO_CHOICE | q441(揺れ),q446,q497 | q442,q443 | 中 |  |
| 16 | COMPOSE_DROP_DUPLICATES | q169,q177,q198 | q009,q010 | 低 |  |
| 37 | PICKUP_DIRECTION_BRAIN_ASK | q169,q521,q034 | q197,q009 | 中 |  |
| 50 | COMPOSE_REWRITE | q061,q062,q082 | q060,q063 | 低 | 同じ組: #204 |
| 53 | COST_Q_OTHER_UNSENT | q195,q198,q497 | q014,q016 | 中 |  |
| 73 | CONDUCTOR_FOCUS_GUARD | q077,q078,q323 | q047,q048 | 低 |  |
| 96 | CONDUCTOR_INTAKE_STAFF_REFRESH | q177,q415,q454 | q088,q105 | 中 | 同じ組: #136 #829 |
| 117 | SCENE_SKILLS | q140,q149,q351 | q150,q163 | 中 |  |
| 119 | NEGOTIATION_PROMISE_SKIP_CONDITIONAL | q157,q415,q519 | q419,q136 | 中 |  |
| 136 | OUR_SIDE_CHECKED | q177,q415,q454 | q088,q105 | 中 | 同じ組: #96 #829 |
| 137 | BRAIN_FLOW_SIGNALS | q034,q071,q073 | q021,q072 | 低 |  |
| 150 | BRAIN_JUDGE_BASIS_NEXT | q140,q149,q157 | q106,q107 | 低 |  |
| 155 | BRAIN_ROUTE_TYPE_MATERIAL | q157,q169,q198 | q009,q010 | 中 |  |
| 170 | TASK_RESULT_TO_LEDGER | q082,q177,q211 | q013,q088 | 中 |  |
| 183 | BRAIN_OUTCOME_LEARN | q303,q382,q383 | q106,q344 | 中 | 同じ組: #728 |
| 197 | COMPOSE_HOW_BY_TYPE | q057(揺れ),q064(揺れ),q061 | q063,q166 | 高 | 同じ組: #275 |
| 200 | CONDUCTOR_EXCHANGE_LEDGER | q079(揺れ),q157,q170 | q084,q153 | 中 |  |
| 202 | PROMISE_DEADLINE_WORDS | q211,q200,q430 | q136,q137 | 中 |  |
| 204 | SENTENCE_PATTERN_CATALOG | q061,q062,q082 | q060,q063 | 低 | 同じ組: #50 |
| 206 | CLOSER_COMMIT_RULE_FIRST_ONLY | q081,q169 | q174,q010 | 高 |  |
| 209 | BRAIN_MATERIAL_MISS_NOTE | — | — | — | 材料が DB から読めない時だけ効く（試験の写しでは起きない）＝効く問題は作れない。影か単体の試験で |
| 211 | BRAIN_RELATIVE_DATES | q161(揺れ),q446,q441(揺れ) | q444,q206 | 中 |  |
| 223 | NO_VIEWING_HESITATION_ONLY | q451,q455,q542 | q023,q044 | 中 |  |
| 229 | TWO_STAGE_ACK_NO_CHECK | q203,q544,q015(揺れ) | q013,q180 | 中 |  |
| 247 | COMPOSE_HEAD_SPLIT | q170,q446 | q165,q172 | 中 |  |
| 248 | FIRST_CONTACT_SELF_SEND_REPLY | q482 | q018,q019 | 低 |  |
| 257 | BRAIN_JUDGE_BASIS | q140,q149,q157 | q055,q072 | 高 |  |
| 270 | ASK_PARTS_MIXED_NEEDS_CHECK | q429(揺れ),q323,q320(揺れ) | q133,q134 | 中 |  |
| 274 | NEXT_MOVE_CONCRETE | q034,q116,q170 | q021,q333 | 低 |  |
| 275 | COMPOSE_ELEMENT_TYPES | q057(揺れ),q064(揺れ),q061 | q063,q166 | 高 | 同じ組: #197 |
| 276 | TIME_FACTS | q211,q430,q451 | q192,q136 | 中 |  |
| 281 | BRAIN_REACTION_PREDICT | q034,q116,q170 | q025,q029 | 中 | 同じ組: #795 |
| 303 | FEELING_CONDUCTOR_TABLE | q035(揺れ),q041(揺れ),q034 | q021,q044 | 中 |  |
| 305 | CONDUCTOR_NEAR_ANATOMY | q140,q149,q423 | q107,q139 | 中 |  |
| 307 | BRAIN_OWNER_BOOK_ONLY_BASE | q049,q050,q052 | q051,q106 | 低 |  |
| 332 | AIX_DESK_COMMAND | q102,q157,q195 | q017,q094 | 高 |  |
| 367 | AIX_CATALOG_LEARNED | q102,q195,q335 | q017,q042 | 低 | 同じ組: #747 |
| 427 | IMAGE_READ_ROOMS | q082 | q119,q120 | 高 |  |
| 465 | BRIEF_FILL_FROM_TYPE | q077,q078,q204 | q047,q048 | 低 | 同じ組: #595 #674 |
| 468 | BRAIN_SCREENSHOT_SPEAKER | q161(揺れ) | q119,q120 | 中 |  |
| 511 | PICKUP_WHY_TO_BRAIN | q441(揺れ),q038(揺れ),q079(揺れ) | q090,q371 | 高 | 同じ組: #791 |
| 573 | BRAIN_CLOSED_THANKS_NO_REPLY | q472,q474,q475 | q025,q026 | 中 |  |
| 575 | BRAIN_FAR_OTHER_FIRST | q006(揺れ) | q174 | 中 |  |
| 576 | BRAIN_GUARANTOR_WORDING | q200,q036(揺れ) | q044,q135 | 中 |  |
| 577 | BRAIN_RECHECK | q157,q053(揺れ),q140 | q139,q144 | 高 |  |
| 578 | SITUATION_TIMELINE_WIDE | q204,q210,q446 | q206,q207 | 低 |  |
| 589 | VIEWING_CONFIRMED_ONLY | q049,q052,q098(揺れ) | q132,q085 | 高 |  |
| 590 | TIMELINE_VIEWING_HOLD | q430,q049,q451 | q023,q142 | 高 |  |
| 595 | BRIEF_CARRY_TO_WRITER | q077,q078,q204 | q047,q048 | 低 | 同じ組: #465 #674 |
| 614 | BRAIN_AIX_CATALOG_MAP | q102,q195,q335 | q042,q044 | 中 |  |
| 621 | VIEWING_LAPSED_BRANCH | q486 | q072 | 中 |  |
| 625 | ACK_FORM_COUNT_WITH_AIX | q351,q355,q448 | q091,q094 | 中 |  |
| 673 | COMPOSE_PLAN_REUSE | — | — | — | 判断を使い回した番だけ効く（試験は毎回判断する）＝試験の効く問題は作れない。影の比べで |
| 674 | BRIEF_READ_EXTRA | q077,q078,q204 | q047,q048 | 低 | 同じ組: #465 #595 |
| 681 | TURN_READ | — | — | — | brain_decision_logs に項目を足すだけ（記録だけ）＝試験しない |
| 728 | CONDUCTOR_DEAL_FLOW_LINE | q303,q382,q383 | q106,q344 | 中 | 同じ組: #183 |
| 747 | MATERIAL_PRIORITY | q102,q195,q335 | q017,q042 | 低 | 同じ組: #367 |
| 791 | PICKUP_WHY_PENDING_MATCH | q441(揺れ),q038(揺れ),q079(揺れ) | q090,q371 | 高 | 同じ組: #511 |
| 795 | ROUTE_MINDSET_LINE | q034,q116,q170 | q025,q029 | 中 | 同じ組: #281 |
| 829 | PENDING_CHECK_ANSWERED_GUARD | q177,q415,q454 | q088,q105 | 中 | 同じ組: #96 #136 |
| 830 | VACATE_VIEWING_HOLD_FIRST | q455,q057(揺れ),q053(揺れ) | q185,q343 | 中 |  |
| 855 | SITUATION_WRITER_TIMELINE_PROMISES | q446,q441(揺れ),q204 | q442,q443 | 中 |  |
