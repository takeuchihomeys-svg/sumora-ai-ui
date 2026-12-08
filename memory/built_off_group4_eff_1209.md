# built_off 組4（62本）の効く問題の案 — 2026-12-09 作業員E

作り方（重い DB 読みなし・手元の物だけ）: 試験の辞書（exam-dictionary.json の型・場面・材料）＋spec.json の問題の文（型・正解・asks・why）＋前の試験の --only（exam-queue/done）を、各スイッチの役目（ファイルの頭の説明）から決めた型・場面・語で点を付けて並べた。
「効く」＝今の off の基準（brain-exam-baseline）で過半数合格していない問題（余地あり・値打ちの関所を通る）。「守り」＝今 off で合格している近い問題（悪化を見る）。
確からしさ: 高＝前の試験か材料の印で当たっている／中＝語・正解・場面で当たる／低＝型だけ（積む前にコードを読んで差し替える）。積む時は --switch=<名> --env=<名>=on --only=<効く＋守り> --eff=<効く>。
同じ組を持つスイッチ（例: 統括の指示書の4本）は一緒に積むか、1本ずつ同じ問題で比べる。

数（12/09 昼のコード読みの後）: 高 12・中 44・低 1・効く問題を作れない／親が無い 5

| # | スイッチ | 効く（余地あり） | 守り | 確からしさ | 注 |
|---|---|---|---|---|---|
| 15 | TURN_ELAPSED_TWO_CHOICE | q441(揺れ),q446,q497 | q442,q443 | 中 |  |
| 16 | COMPOSE_DROP_DUPLICATES | — | — | — | 12/09 コード読み: 親 BRAIN_COMPOSE_BLUEPRINT が on の時だけ動く（compose-blueprint.ts 342行）。親は #28 で取り下げ（退役）＝単独では何も変わらない → (c) 取り下げの案 |
| 37 | PICKUP_DIRECTION_BRAIN_ASK | q169,q521,q034 | q197,q009 | 中 |  |
| 50 | COMPOSE_REWRITE | — | — | — | 12/09 コード読み: 親 BRAIN_COMPOSE_BLUEPRINT=on の時だけ（compose-blueprint-server.ts 94行）。親は #28 で退役 → (c) 取り下げの案 |
| 53 | COST_Q_OTHER_UNSENT | q195,q198,q497 | q014,q016 | 中 |  |
| 73 | CONDUCTOR_FOCUS_GUARD | q032,q118,q004 | q009 | 中 | 12/09 コード読み: 入口の統括に「触れない話題」と「条件の繰り返しの範囲（言い直しの番は変わった点だけ）」を足す（CONDUCTOR_FOCUS は既定 shadow で動いている）。効く＝条件の言い直しの番 |
| 96 | CONDUCTOR_INTAKE_STAFF_REFRESH | q177,q415,q454 | q088,q105 | 中 | 同じ組: #136 #829 |
| 117 | SCENE_SKILLS | q140,q149,q351 | q150,q163 | 中 |  |
| 119 | NEGOTIATION_PROMISE_SKIP_CONDITIONAL | q157,q415,q519 | q419,q136 | 中 |  |
| 136 | OUR_SIDE_CHECKED | q177,q415,q454 | q088,q105 | 中 | 同じ組: #96 #829 |
| 137 | BRAIN_FLOW_SIGNALS | q524,q320,q054 | q021 | 中 | 12/09 コード読み: 同じ質問の繰り返し・送った物件の無視／反応・返信が遅く／短く・相談相手の気配を材料の1行に。段階で読む（yuma から出せる）。効く＝送った後の反応・相談の気配の番 |
| 150 | BRAIN_JUDGE_BASIS_NEXT | q065,q062,q490 | q326 | 中 | 12/09 コード読み: BRAIN_JUDGE_BASIS=on（#257・既定 off）の時だけ動く＝#257 と組で積む（--env=BRAIN_JUDGE_BASIS=on,BRAIN_JUDGE_BASIS_NEXT=on）。欄「答えられるのに約束にした問い」→効く＝一般的な事を保留しない型 |
| 155 | BRAIN_ROUTE_TYPE_MATERIAL | q157,q169,q198 | q009,q010 | 中 |  |
| 170 | TASK_RESULT_TO_LEDGER | q082,q177,q211 | q013,q088 | 中 |  |
| 183 | BRAIN_OUTCOME_LEARN | q303,q382,q383 | q106,q344 | 中 | 同じ組: #728 |
| 197 | COMPOSE_HOW_BY_TYPE | q057(揺れ),q064(揺れ),q061 | q063,q166 | 高 | 同じ組: #275 |
| 200 | CONDUCTOR_EXCHANGE_LEDGER | q079(揺れ),q157,q170 | q084,q153 | 中 |  |
| 202 | PROMISE_DEADLINE_WORDS | q211,q200,q430 | q136,q137 | 中 |  |
| 204 | SENTENCE_PATTERN_CATALOG | q340,q342,q401 | q400,q094 | 高 | 12/09 コード読み: カタログの置き場 SENTENCE_PATTERN_CATALOG_FILE が無いと何もしない（12/05 の取り下げた依頼 d-b2-…-1205 は FILE 無し＝off 同士だった）。試験は --env=SENTENCE_PATTERN_CATALOG=on,SENTENCE_PATTERN_CATALOG_FILE=<exam-cache/anatomy-seven/pattern-catalog.json>。⚠ 本番はファイルが倉庫の外＝on にしても届かない（上げる前に置き場を倉庫か DB に） |
| 206 | CLOSER_COMMIT_RULE_FIRST_ONLY | q081,q169 | q174,q010 | 高 |  |
| 209 | BRAIN_MATERIAL_MISS_NOTE | — | — | — | 12/09: 影の比べでは見られない（下の「試験で測れない物」）。本番の数は meta.material_read_misses（off でも記録）で数える |
| 211 | BRAIN_RELATIVE_DATES | q161(揺れ),q446,q441(揺れ) | q444,q206 | 中 |  |
| 223 | NO_VIEWING_HESITATION_ONLY | q451,q455,q542 | q023,q044 | 中 |  |
| 229 | TWO_STAGE_ACK_NO_CHECK | q203,q544,q015(揺れ) | q013,q180 | 中 |  |
| 247 | COMPOSE_HEAD_SPLIT | q170,q446 | q165,q172 | 中 |  |
| 248 | FIRST_CONTACT_SELF_SEND_REPLY | q432 | q018,q019,q482 | 高 | 12/09 コード読み: 初回にお客様が「物件をお送りしても」と申し出た番だけ、AIX【条件ヒアリング】を残さず返信（コメントに竹内さん q432）。守りは他の初回 |
| 257 | BRAIN_JUDGE_BASIS | q065,q062,q490 | q326,q051 | 中 | 12/09: #150 の親。前の試験で q051 が悪化した記録（brain-judge-basis.ts 24行）＝q051 を守りに。#150 と組で積む案（下の「組」） |
| 270 | ASK_PARTS_MIXED_NEEDS_CHECK | q429(揺れ),q323,q320(揺れ) | q133,q134 | 中 |  |
| 274 | NEXT_MOVE_CONCRETE | q446,q441,q429 | q442 | 中 | 12/09 コード読み: 統括の指示書の次の一手に「後に回した依頼・開いている約束・お客様の言った時期」を足す。指示書が書き手に届くのは COMPOSE_PLAN_ROWS_V2=on（#271）の時だけ（briefRolesNote）＝#271 の結果の後に |
| 275 | COMPOSE_ELEMENT_TYPES | q057(揺れ),q064(揺れ),q061 | q063,q166 | 高 | 同じ組: #197 |
| 276 | TIME_FACTS | q211,q430,q451 | q192,q136 | 中 |  |
| 281 | BRAIN_REACTION_PREDICT | q034,q116,q170 | q025,q029 | 中 | 同じ組: #795 |
| 303 | FEELING_CONDUCTOR_TABLE | q035(揺れ),q041(揺れ),q034 | q021,q044 | 中 |  |
| 305 | CONDUCTOR_NEAR_ANATOMY | q140,q149,q423 | q107,q139 | 中 |  |
| 307 | BRAIN_OWNER_BOOK_ONLY_BASE | — | — | — | 12/09 コード読み: 親 BRAIN_OWNER_BOOK=on の時だけ（owner-thinking-book.ts 169行・既定 off・台帳に行なし）＝単独では何も変わらない。親を上げるかを先に決める（(d) 人の決め） |
| 332 | AIX_DESK_COMMAND | q102,q157,q195 | q017,q094 | 高 |  |
| 367 | AIX_CATALOG_LEARNED | q098,q335,q342 | q094,q017 | 中 | 12/09 コード読み: ブレインの AIX の一覧のピッカーの行に、竹内さんの送信から学んだ意味を1行添える＝効く＝ピッカーの選び（待ち合わせ・当日の挨拶・見積書） |
| 427 | IMAGE_READ_ROOMS | q082 | q119,q120 | 高 |  |
| 465 | BRIEF_FILL_FROM_TYPE | q057,q041 | q326,q158 | 中 | 12/09 コード読み: 指示書のまだ空の要点・中期を型の表から埋める。書き手に届くのは #271 COMPOSE_PLAN_ROWS_V2=on の時だけ＝#271 の後。問題は #271 の前の試験と同じ組 |
| 468 | BRAIN_SCREENSHOT_SPEAKER | q161(揺れ) | q119,q120 | 中 |  |
| 511 | PICKUP_WHY_TO_BRAIN | q441(揺れ),q038(揺れ),q079(揺れ) | q090,q371 | 高 | 同じ組: #791 |
| 573 | BRAIN_CLOSED_THANKS_NO_REPLY | q472,q474,q475 | q025,q026 | 中 |  |
| 575 | BRAIN_FAR_OTHER_FIRST | q006(揺れ) | q174 | 中 |  |
| 576 | BRAIN_GUARANTOR_WORDING | q200,q036(揺れ) | q044,q135 | 中 |  |
| 577 | BRAIN_RECHECK | q157,q053(揺れ),q140 | q139,q144 | 高 |  |
| 578 | SITUATION_TIMELINE_WIDE | q446,q477,q482 | q442 | 中 | 12/09 コード読み: 時系列の帳面の「時の言葉」を窓の外のお客様の発言40通からも（入居の時期など）。親 BRAIN_SITUATION_TIMELINE は既定 on。効く＝入居が先の番 |
| 589 | VIEWING_CONFIRMED_ONLY | q049,q052,q098(揺れ) | q132,q085 | 高 |  |
| 590 | TIMELINE_VIEWING_HOLD | q430,q049,q451 | q023,q142 | 高 |  |
| 595 | BRIEF_CARRY_TO_WRITER | q077,q446,q441 | q442 | 中 | 12/09 コード読み: 前の番の答えていない要件・結果待ちの約束を書き手へ（頭・つなぎの役目）。#271 COMPOSE_PLAN_ROWS_V2=on の時だけ届く＝#271 の後 |
| 614 | BRAIN_AIX_CATALOG_MAP | q102,q195,q335 | q042,q044 | 中 |  |
| 621 | VIEWING_LAPSED_BRANCH | q486 | q072 | 中 |  |
| 625 | ACK_FORM_COUNT_WITH_AIX | q351,q355,q448 | q091,q094 | 中 |  |
| 673 | COMPOSE_PLAN_REUSE | — | — | — | 12/09: 影の比べ（ブレインだけ）では見られない。既定が既に shadow（作って印 compose_plan_reuse_shadow だけ）＝その印で数える（下の「試験で測れない物」） |
| 674 | BRIEF_READ_EXTRA | q057,q041 | q158 | 低 | 12/09 コード読み: 統括の中だけで読む材料を足す（書き手には渡さない）。変わるのは指示書の確かさ（sure）＝最後の確かめの記録だけに近い。#271 の後に、効かなければ「記録だけ」として試験なしの候補 |
| 681 | TURN_READ | q089,q456,q474 | q094,q458 | 中 | 12/09 コード読みで直した: 記録だけなのは既定の log。on はブレインに欄と【直前のこちらの誘導】を渡し、お礼・了承だけの番で前の気持ちを持ち越さない（customer-memo-server 198行）＝判断が変わる → 試験が要る。効く＝約束の後のお礼・了承の番 |
| 728 | CONDUCTOR_DEAL_FLOW_LINE | q303,q382,q383 | q106,q344 | 中 | 同じ組: #183 |
| 747 | MATERIAL_PRIORITY | q195,q337,q338 | q017 | 中 | 12/09 コード読み: 入口の統括が選んだ「まず見る」材料の行を前に並べ替える（AIX の状態の札・見積の行など）。効く＝見積書の AIX の番 |
| 791 | PICKUP_WHY_PENDING_MATCH | q441(揺れ),q038(揺れ),q079(揺れ) | q090,q371 | 高 | 同じ組: #511 |
| 795 | ROUTE_MINDSET_LINE | q034,q116,q170 | q025,q029 | 中 | 同じ組: #281 |
| 829 | PENDING_CHECK_ANSWERED_GUARD | q177,q415,q454 | q088,q105 | 中 | 同じ組: #96 #136 |
| 830 | VACATE_VIEWING_HOLD_FIRST | q455,q057(揺れ),q053(揺れ) | q185,q343 | 中 |  |
| 855 | SITUATION_WRITER_TIMELINE_PROMISES | q446,q441(揺れ),q204 | q442,q443 | 中 |  |


## 12/09 昼の追記（作業員E・統括役の頼み）

### 試験で測れない物
- **#681 TURN_READ**: 試験なしで上げる候補には**ならない**。記録だけなのは既定の log で、on はブレインの指示文（欄と【直前のこちらの誘導】）とお客様の気持ちの持ち越しを変える。上の表の問題で on の試験を積む。
- **#209 BRAIN_MATERIAL_MISS_NOTE**: 影の比べ（BRAIN_SHADOW_COMPARE）では見られない。理由: ①スイッチが env だけで読む形（brainMaterialMissEnabled）で段階の名簿に無い＝影が段を on にしても動かない ②影は判断を作り直すので、本番の番の「読めなかった」が影の中で起きるとは限らない（時間切れは一時的）。代わり: ⓐ本番の数を先に見る＝meta.material_read_misses（digest.mx・off でも書く）を 22時以降に軽く数える ⓑ数があれば、試験で読めなさを起こす口（例: 試験だけの EXAM_FORCE_MATERIAL_MISS=sent_props）を足して q005・q089 など送った物件が決め手の問題で off/on を比べる（コードの直しが要る・統括役の了承の後）。数がほぼ0なら、本文の決まりは「言い切らない」の安全側の1行だけなので、記録の数を見て決める。
- **#673 COMPOSE_PLAN_REUSE**: 影の比べはブレインの判断（action）だけを比べるので見られない。既定が既に shadow（使い回しの番で設計図を作り、書き手には渡さず印 compose_plan_reuse_shadow だけ残す）＝届きの数はもう取れている。手順: ⓐ見張りの材料の compose_plan_reuse_shadow の数（reused=cached／stale・built・rows）を 22時以降に7日分数える ⓑcached の番が十分あれば COMPOSE_PLAN_REUSE=cached を yuma で（env で読む形なので段階の名簿に足す直しが要る）ⓒ文の差は YUMA の数通を目で読む。試験は判断を毎回作るので効かない（compose-plan-reuse.ts 11行）。

### 同じ問題になった組の積み方の案
- **統括の指示書まわり（#465 BRIEF_FILL_FROM_TYPE・#595 BRIEF_CARRY_TO_WRITER・#674 BRIEF_READ_EXTRA・#274 NEXT_MOVE_CONCRETE）**: どれも指示書の別々の欄で、書き手に届くのは #271 COMPOSE_PLAN_ROWS_V2=on の時だけ。→ 12/10 晩の #271 の結果を待つ。#271 が上がれば**1本ずつ**（欄が違い、悪化した時にどれか分かるように）同じ問題（q057,q041＋各自の効く問題）で積む。#271 が上がらなければ、この4本は積んでも書き手に届かない＝待つ。
- **#257 BRAIN_JUDGE_BASIS と #150 BRAIN_JUDGE_BASIS_NEXT**: #150 は #257 が on の時だけ動く＝**組で1本**（--env=BRAIN_JUDGE_BASIS=on,BRAIN_JUDGE_BASIS_NEXT=on・--switch に2つ）。悪化が出たら #257 だけで1本積んで切り分ける。q051（前の悪化）を守りに入れる。
- **#367 AIX_CATALOG_LEARNED と #747 MATERIAL_PRIORITY**: 役目が違う（ピッカーの意味／材料の並び）ので問題を分けた（上の表）→**1本ずつ**。
- **#511 PICKUP_WHY_TO_BRAIN と #791 PICKUP_WHY_PENDING_MATCH**: #791 は #511 の材料の行（送った物件の選んだ理由）に、送った印が付かず pending のままの行を足す口（#511 の読みの中・brain-core 4144行）→ #511 を先に1本、その後 #791 を #511=on の上で（--env に両方）。
- **#96 CONDUCTOR_INTAKE_STAFF_REFRESH・#136 OUR_SIDE_CHECKED・#829 PENDING_CHECK_ANSWERED_GUARD**（同じ「確認済み」の語で同じ問題）: どれも「こちら側の確認の状態」を入口に渡す。#829 は確認中のタスクを答え済みに直す決まった計算なので先に1本、その後 #136・#96 を1本ずつ。
- **#575 #576 #573 など 11/22 の束（bundle-1122n）**: 前の束で悪化が混ざった＝束をやめて1本ずつ。
- **#16 COMPOSE_DROP_DUPLICATES・#50 COMPOSE_REWRITE**: 親 BRAIN_COMPOSE_BLUEPRINT が退役（#28）＝積まずに取り下げの案。**#307** は親 BRAIN_OWNER_BOOK を決めてから。
