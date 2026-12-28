# どの地図がブレインに届いているかの1枚の表（台帳 #1759 の最初の一手・柱4）

- 2026-12-27 2時台 作業員W1（統括役の頼み 12/27 2時）。読んだ物はコードと本番の印だけ（LLM 0・試験なし）。
- 本番の窓: `brain_decision_logs` の直近7日 **252番**（12/20 2時〜12/27 2時 JST）。
  - 材料の印は `digest.mtk`（material_marks の鍵の並び）。上限30に届いた番は0（一番多い番で25）なので、切れは無い。
  - 駅などの欄は `digest.ar`・`bpn`・`msm`・`rst`。
- ほかに読んだ物:
  - `quality_daily` の own:*（12/26 の晩・n 253・窓のずれで上の数と ±1）と、地図の物差しの族の直近7日の行の数
  - AIX の文の記録 `aix_generate_log` の7日 212件（conditions_snapshot.writer_marks）
  - 段の表 `rollout_overrides`
- 読み手の木: 静的 import と `await import("…")` を app/ と scripts/ で全部たどった（試験のファイルは除く・手元の台本は使い捨て）。たどった根は brain-core.ts、two-stage.ts、AIX のブレイン aix-brain*.ts、入口の統括 conductor-intake*.ts、第2の竹内 second-takeuchi-*.ts、AIX の統括 aix-desk-*.ts、AIX の文 api/aix-template-generate、書き手 api/generate-reply。
- 「届く」とは、ブレインの材料にその1行が入った番に印がある、という意味。印の無い部品は「数えられない」と書いた（推測で届いたことにしない）。
- 本文・お客様の名前・ブレインの考えの文は読んでいない（数と鍵の名前だけ）。

## 1. 要点（私の要約）

- **毎番ブレインに届いている地図は「申込までの地図」1つだけ**:
  - 駅の位置（digest.ar）は 252/252。
  - 統括の指示書の route（route_brief）も 252/252。
- 地図の部品で届いている物:
  - 条件の段（condition_tiers）248
  - 成約データの駅の1行（入口の統括・deal_flow_intake）181
  - 時間の地図の部品の入居の1行（move_in_line）169
  - 頼み事の土台（unanswered）95
  - 連鎖の型（chain_insight）51
  - 気持ち×駅（mindset_station）39
  - 関係の地図（10% の段）19・16・8・4
  - こだわりの地図（10% の段）14・11
- **ブレインに届いていない地図**（理由は4つの型に分かれる）:
  - 物が無い: 管理会社の地図（#807）
  - 作ったが配線なし: 条件の地図の1行（conditionMapLine はどこからも呼ばれない）
  - 配線済みで off: AIX の地図（子のピッカー）・AIX のボタンの表・時間の地図の予定表の1行・逆算・情報の土台・カルテ・AIX の連携の入口・申込までの地図の子の大半
  - ブレインから呼ばれず、毎晩数えるだけ: 大きな地図の木・自動返信の地図・作戦の表（腕も）
  - どこにも無い: 失注の兆しの地図（#805）は晩にも入っていない
- **two-stage と AIX のブレイン（aix-brain*）は、地図の部品を1つも import しない。** どちらも brain-core の判断か統括の指示書を受けるだけ。
- **第2の竹内も地図を読む口は無い。**
  - import の木では AIX のボタンの表（aix-catalog-map）に届くが、これは AIX の一覧の辞書 aix-catalog の `catalogKeyOfPress`（押した AIX の鍵）を使っているだけ（second-takeuchi-data-server:14）。
  - AIX の統括（aix-desk-cards-build:10）と AIX の文（aix-template-generate:1368）も、同じ辞書の鍵・意味の関数を使うだけ。
- **AIX の文に地図は届いていない**:
  - AIX の文が地図を読む口は2つある（指示書の駅と目的の1塊・2通目の締めの誘い）。
  - 7日 212件のうち、駅と目的の1塊は 0件（駅の中の状態が使える番だけに出す口・その状態の部品が off）。
  - 締めの誘いは段の表に行が無い（off）。
- 届いている申込までの地図も、次の一手は竹内さんと違う駅が大きい（apply-route-map.ts:55 の注・全部の記録・分かれ道なしの番）:
  - 内覧予定 53/75
  - 内覧後 12/18
  - 見積 93/150
  - 作戦の表の「腕」（内覧予定・内覧後の 待つ／進める）は、この違いを直すために作ったデータ。今はブレインが読まない（段3待ち・apply-route-map.ts:61）。

## 2. 表（地図ごとに1行）

| 地図 | 正本 | ブレインが読む口（コードの行） | スイッチ（本番の段） | 本番の印（7日・252番） | 毎晩の数え（quality_daily 7日の行） | 判定 |
|---|---|---|---|---|---|---|
| 申込までの地図 | app/lib/apply-route-map.ts | brain-core:4819 `applyRouteBrainTextIfEnabled` → 材料 `applyRoute`（:5064）・統括の指示書の route（:1922）・入口の統括の駅の1行（:4477） | APPLY_ROUTE_MAP 既定 on（10/22〜）・APPLY_ROUTE_RECORD 既定 on | digest.ar 252・route_brief 252（駅: pickup 68・proposing 49・applying 39・interested 32・viewing_arrange 27・estimate 20・viewing_scheduled 9・inquiry 4・hearing 3・apply_prep 1） | route:* 402行・107種（audit-route-station-daily ほか） | **届いている** |
| 大きな地図の木（#804） | app/lib/scene-map-tree.ts（晩は scripts/lib/scene-tree-nightly.ts） | 無い（app の import 0・ファイルの注「ブレインから呼ばれない・q065 を避ける置き方（C）が決まるまで記録だけ」） | 無い | 印なし（当たる番 252） | tree:* 20行・5種（nightly-scene-tree・audit-scene-branches） | 毎晩数えるだけ |
| AIX の地図（子のピッカー） | app/lib/aix-map.ts → app/lib/aix-picker-map-brain.ts | brain-core:3042 `catalogBlockWithPickerMap`（AIX の一覧の呼び出し・off は1字も変わらない） | BRAIN_AIX_PICKER_MAP（段の表に行なし＝off） | aix_picker_map 0（当たる番＝AIX の一覧が入る番・上限 252） | 晩の数えは無い（夜の試験の switch_effect 0.15・n55・12/26） | 配線済み・off |
| AIX のボタンの表（情報の種類） | app/lib/aix-catalog-map.ts | aix-catalog.ts:29 経由の `catalogBlockForBrain`（brain-core:3042）・印 brain-core:4012。AIX の統括・AIX の文・第2の竹内は aix-catalog の鍵と意味の関数だけを使う（表の行は読まない） | BRAIN_AIX_CATALOG_MAP（行なし＝off） | aix_catalog_map 0 | 無い | 配線済み・off |
| 自動返信の地図 | app/lib/auto-reply-map.ts | 無い（app の import 0・注「地図は記録だけ・送る送らないは変えない」） | 無い | 印なし（当たる番＝返信の番 185） | automap:* 96行・24種（audit-auto-reply-map） | 毎晩数えるだけ（設計どおり） |
| 時間の地図（#808 予定表） | app/lib/time-map.ts・time-map-record(-server).ts | brain-core:4554 `noteTimeMapTurn`（予定表の1行は TIME_MAP_LINE の時だけ）・部品の入居の1行 brain-core:3525／3542 | TIME_MAP_LINE（行なし＝off）・TIME_MAP_RECORD all 12/09（見張りの印だけ）・MOVE_IN_LINE all 12/11・TIME_MAP_MGMT_CLOSED_LINE all 12/11 | time_map 0・move_in_line 169・mgmt_closed_line 5・time_map_viewing_conflict 0 | time_map:* 24行・6種（audit-time-map） | 部品だけ届く・予定表は off |
| 拡張の流れの地図 | app/lib/loop-flow-map.ts | LINE のブレインは読まない。拡張の手順書と画面が読む（action-playbook:23・auto-procedure-rules:1・bulk-panel-grasp:10・panel-now-closure:17・layer-upstream-sweep:20） | 無い | LINE の記録には無い | 晩の数え無し（試験 loop-flow-map.test が形を止める） | 別のブレイン（拡張）向け |
| 条件の地図 | app/lib/condition-map.ts | 統括へ渡す1行 `conditionMapLine` はどこからも呼ばれない（search-mode.ts:15 は葉の鍵 `conditionLeafKey` だけ） | CONDITION_MAP_LINE（行なし） | 印なし（当たる番＝条件の段がある番 249） | condition:* 66行・21種（audit-condition-map） | 作ったが配線なし |
| 条件の連携の地図 | scripts/lib/condition-link-map.ts（土台 app/lib/condition-tiers.ts） | brain-core:4011 `brainPickupTiersMaterial` | 既定 on | condition_tiers 248・search_mode 248 | condition_link:* 60行（audit-condition-link） | **届いている**（土台の段） |
| こだわりの地図 | app/lib/pref-map.ts | brain-core:1791（pref-map-brain）・:4013 `prefMapMarkInto`・:4014 `prefMustFitMaterial` | PREF_MAP_BRAIN pct:10（12/23）・ほかの PREF_MAP_* は all | pref_map 11・pref_map_material 14 | 朝の1行 PREF_MAP_REACH_MORNING | 一部（10%）届く |
| 関係の地図（#878） | app/lib/relation-wire.ts・relation-meters(-more).ts | brain-core:4454〜4460 `relationWireOf` | RELATION_EFFECT_LINE off（12/26）・REPLY_SPEED／PROMISE／MORE／DEEP は pct:10 | relation_effect 19・relation_reply_speed 16・relation_more 8・relation_promise 4 | relation:* 24行（audit-relation-*） | 一部届く |
| 頼み事の地図 | scripts/lib/asks-map.ts（土台 app/lib/unanswered-asks.ts） | brain-core:3496・4262〜4267 `unansweredAsks` | UNANSWERED_ASKS_LINE all（12/12） | unanswered 95 | audit-asks-map は json だけ（DB の数なし）・own:asks_map:hold は値なし（目印なし） | 土台は届く・地図の段は数えるだけ |
| 物件の地図 | scripts/lib/property-map.ts（土台 app/lib/property-thread.ts） | brain-core:3836〜3839 物件ごとの記録の1塊（この塊の印は無い）・送った物件の塊 core_sent_props | 無い | core_sent_props 236 | audit-property-map は json だけ | 土台は届く・地図の段は数えるだけ |
| 返信の組み立ての地図 | scripts/lib/reply-assembly-map.ts（土台 app/lib/compose-blueprint.ts） | ブレインではない。書き手 generate-reply:366・AIX の文 aix-template-generate:138・入口の統括 conductor-focus:14 | 無い | ブレインの印は無い（書き手の側） | audit-reply-assembly は json だけ | 書き手の側 |
| AIX の連携の地図 | scripts/lib/aix-linkage.ts（入口の1行 app/lib/aix-link-intake.ts） | brain-core:4486 `aixLinkIntakeLine`（入口の統括へ） | AIX_LINK_INTAKE（行なし＝off） | aix_link_intake 0 | audit-aix-linkage は json だけ | 配線済み・off |
| 作戦の表（#1681・一手の意図） | app/lib/strategy-table.ts（駅の腕は apply-route-map の arms・2駅） | 無い（app の import 0・腕は「ブレインは読まない・段3待ち」apply-route-map.ts:61） | 無い | 印なし（当たる番 252・腕のある駅 内覧予定 9／内覧後 0） | strategy-table-readout（exam-cache の json・DB なし）・試験の台本 exam-problem-strategy ほか | 試験と晩の読み出しだけ |
| 失注の兆しの地図（#805・台帳は on） | scripts/lib/loss-signs.ts | 無い | 無い | 印なし | 晩の仕事に入っていない（audit-loss-signs は手で回すだけ・DB の数なし） | どこにも届かない |
| 管理会社の地図（#807） | 無い（作っていない・台帳 todo） | 無い | 無い | 近い部品だけ: 管理会社の休みの1行 mgmt_closed_line 5・夜の管理会社の1行（mgmt-hours-split） | 無い | 物が無い |
| お客様のカルテ（#806・台帳は done） | app/lib/customer-karte.ts | brain-core:3569 `karteBlock` | CUSTOMER_KARTE（行なし＝off） | customer_karte 0（当たる番＝申込の前 213） | 晩の audit-customer-karte | 配線済み・off |
| 成約データの流れ（#728） | app/lib/deal-flow-line.ts | 入口の統括 brain-core:4482・ブレインの地図の材料 brain-core:4926〜4927 | CONDUCTOR_DEAL_FLOW_LINE all（12/11）・DEAL_FLOW_PRE_APPLY_LINE（行なし＝off） | deal_flow_intake 181・deal_flow_pre_apply 0（当たる番＝関心あり 32＋申込準備 1） | own:deal_flow_intake:hold 181（12/26 の晩） | 入口は届く・ブレインの材料は off |
| 気持ち×駅の表 | app/lib/mindset-station-move.ts | brain-core:4931 | ROUTE_MINDSET_LINE all（12/11） | mindset_station 39・digest.msm 39 | mindset:* 4行 | **届いている** |
| 連鎖の型 | app/lib/chain-patterns.ts | brain-core:4914〜4916（地図の駅で引く） | CHAIN_INSIGHT_LINE all（12/11） | chain_insight 51 | chain:* 12行（audit-chain-patterns） | **届いている** |
| 情報の土台（駅ごとの要る情報） | app/lib/info-fill-map.ts | brain-core:4780〜4796 `infoFillMaterialLine` | INFO_FILL_MAP（行なし＝off） | info_fill 0（当たる番 252） | 夜の試験の switch_effect 0.06（n41・12/26） | 配線済み・off |
| AIX の流れ（押した AIX と遷移の数） | app/lib/aix-flow-note.ts | brain-core:3188〜3191 `buildAixFlowNote` → core_aix_history | 既定（スイッチ無し） | core_aix_history 232 | 無い | **届いている** |

### 2-1. 申込までの地図の子（同じ地図の部品・ブレインの口は全部 brain-core の地図の塊）

| 部品 | 口 | スイッチ（本番の段） | 印（7日） | 当たる番（7日） |
|---|---|---|---|---|
| 駅の中の細かい状態 | brain-core:4847 `substateBrainTextIfEnabled` | APPLY_ROUTE_SUBSTATE 既定 off（11/12 凍結・q065／q425／q406） | route_substate 0 | 252 |
| 駅の中の状態の事実の1行 | brain-core:4850 | SUBSTATE_FACT_LINE（行なし） | substate_fact 0 | 252 |
| 駅にいた日数の1行 | brain-core:4857〜4863（route-station-state） | STATION_STATE_LINE（env だけ・行なし） | station_state 0 | 252 |
| 内覧後の状態 | brain-core:4868 | VIEWED_STATE_LINE all（12/11） | viewed_state 0（内覧後の駅の番が7日に 0） | 0 |
| 駅の中の状態の1行（入居先・新着待ち・内覧予定） | brain-core:4880〜4882（station-gap-lines） | MOVE_IN_LATER_STATE_LINE・NEW_ARRIVAL_WAIT_STATE_LINE・VIEWING_SCHEDULED_STATE_LINE（行なし） | 0 | 内覧予定 9 |
| 逆算（この先の駅） | brain-core:4886〜4901（route-backplan） | APPLY_ROUTE_BACKPLAN（行なし） | route_backplan 0・digest.bpn 0 | 252 |
| 次の石 | brain-core:4899（route-next-stone） | 逆算の後ろ | backplan_next_stone 0（digest.rst 123 は下書きの向きの記録 reply-direction で材料ではない） | 252 |
| 逆算を書き手へ | generate-reply:415・brain-core:4808 | BACKPLAN_TO_WRITER（行なし） | backplan_to_writer 0 | 252 |
| 道筋の1行 | brain-core:4844 | APPLY_ROUTE_PATH_LINE（行なし） | route_path_line 0 | 252 |
| 見積の駅の次の一手 | brain-core:4839 | ROUTE_ESTIMATE_NEXT_REPLY（行なし） | route_estimate_next 0 | 見積 20 |
| 持ち込みの確認待ちの分かれ道 | brain-core:4837 | BROUGHT_CHECK_PENDING_BRANCH（行なし） | brought_check_pending 0 | 数えていない |
| 入居時期が先の2分け | brain-core:4841 | ROUTE_MOVE_IN_LATER_SPLIT（行なし） | route_move_in_later_split 0 | 数えていない |
| 関心の葉・番で選び直し | interest-leaf（brain-core:350） | APPLY_ROUTE_INTEREST_LEAF・APPLY_ROUTE_NEXT_BY_TURN（行なし）・影の印 APPLY_ROUTE_NEXT_SHADOW_MARK all | interest_leaf 0・route_next_by_turn 0・影 8 | 関心あり 32 |
| 分かれ道の分け | brain-core:4852 | BRANCH_SPLIT_LINE all（12/11） | branch_split 2 | 分かれ道の番 |
| 駅のこちらの通の分け | brain-core:4854 | STATION_OURS_SPLIT_LINE all（12/11） | station_ours_split 6 | — |
| 2つ目の駅の状態（指示書） | brain-core:1930 | ROUTE_SUBSTATE_ALSO_AT all（12/12） | substate_also_at 6 | — |
| 入口の統括へ駅の1行 | brain-core:4477 | CONDUCTOR_INTAKE_ROUTE（env だけ・段の表で読まない） | **印なし**（console の brain:intake-route だけ）＝届いたか数えられない | 252 |
| 作戦の表の腕（内覧予定・内覧後） | apply-route-map.ts:130〜166 arms | 段3待ち（ブレインは読まない） | — | 内覧予定 9・内覧後 0 |
| AIX の文への駅と目的の1塊 | aix-template-generate:1527 `routeAimNoteForWriter` | 駅の中の状態が使える番だけ | aix_text_got_brief 0／212（AIX の文の7日） | 212 |
| AIX の2通目の締めの誘い | aix-template-generate:2856〜 `aix-aim-nudge` | AIX_BRAIN_AIM_NUDGE（行なし＝off） | **印なし**（console の aim-nudge だけ） | 212 |

### 2-2. ブレインに渡す物でない地図（作業の側・物差し）

ブレインへは渡らない。毎晩か朝に数えるだけで、それで設計どおり。

| 地図 | 正本 | 数え |
|---|---|---|
| 数ごとの地図（#610） | app/lib/metric-map.ts | map:* 377行・98種（7日） |
| 連携の地図 | app/lib/linkage-map.ts | linkage-watch（晩） |
| 地図の型の表 | scripts/lib/map-type-table.ts | audit-map-types（晩） |
| 道具の地図 | scripts/lib/tool-route-map.ts | toolmap:* 72行 |
| 本番までの道の地図 | scripts/lib/road-to-prod.ts | compound-road-daily |
| 連携の地図（ブレイン） | scripts/lib/brain-link-map.ts | brain-link-map（晩） |
| 物件を理解する土台の地図 | app/lib/pickup-understand-map.ts | metric-map-server |
| 気持ち・訴求の地図 | app/lib/feeling-appeal-map.ts | appeal:* 71行・feeling:* 3行 |
| 約束の地図 | scripts/lib/promise-map.ts | 晩に入っていない（手で回す） |
| 時間の地図の葉 | scripts/lib/time-map-leaves.ts | audit-time-map |
| 傾向の地図 | scripts/lib/takeuchi-hist.ts | 手で回す scripts/takeuchi-hist.ts だけ |

## 3. 届いていない地図（当たる番の多い順・柱4 の「次」の候補）

当たる番は、本番7日 252番のうちその地図が当たるはずの番（駅は digest.ar で数えた）。

1. 大きな地図の木
   - 252。ブレインから呼ばれない。晩の tree:* だけ。
2. 作戦の表（一手の意図）
   - 252。ブレインから呼ばれない。腕は段3待ち。
3. AIX の地図（子のピッカー）
   - 上限 252。配線済み・off。
4. 逆算と次の石
   - 252。配線済み・off。
5. 情報の土台
   - 252。配線済み・off。
6. 条件の地図の1行
   - 249。作ったが配線なし。
7. カルテ
   - 213。配線済み・off。
8. 自動返信の地図
   - 返信の番 185。記録だけの設計。
9. 時間の地図の予定表の1行
   - 入居か管理会社の部品がある番 170。配線済み・off。
10. 成約データの申込準備の手前の1行
    - 33。配線済み・off。
11. 見積の駅の次の一手
    - 20。配線済み・off。
12. 失注の兆しの地図
    - どこにも無い。当たる番は数えていない。
13. 管理会社の地図
    - 物が無い。

止めていた理由がある物（入れる前に読む）:

- 駅の中の細かい状態: 11/12 に凍結した（どの番でも前へ進めた: q065・q425・q406）。
- 大きな地図の木: 置き方（C）が決まるまで記録だけ。
- 自動返信の地図: 送る送らないを変えない記録だけの地図。

## 4. この表で分かった、数えられない所

- **入口の統括へ駅の1行（CONDUCTOR_INTAKE_ROUTE）には印が無い。**
  - console にしか残らず、本番で届いたかを DB から数えられない。
  - own:intake_route:hold も値なし。
- **物件ごとの記録の1塊（property-thread）には自分の印が無い。**
  - 送った物件の塊の印 core_sent_props で代わりに見ている。
- **頼み事の地図（own:asks_map）は目印が無い**（hold の値なし）。
- **物件・頼み事・返信の組み立て・AIX の連携の4つの地図は、晩に数えても json に出すだけ。**
  - quality_daily に行が1本も無い（全期間で aix_linkage: ／property_map: ／asks_map: ／reply_assembly: の行 0）。
  - 地図の型の表（map-type-table）の「③物差し」は台本に名前があるかで見ているので「ある」になるが、DB の数は無い。
- **AIX のボタンの表・子のピッカー・時間の地図の予定表・こだわりの地図は、own:*（持つ→届く→使う→反映）の表に行が無い。**
  - 届いた時の4つの数が毎朝出ない。

## 5. off の地図7つを試験の証拠で分けた（12/27 2時台・LLM 0・試験は積んでいない）

読んだ物:

- exam_runs と exam-queue/results の単独の試験
- 全部 on の組（rt-on-1223／1224r／1225）の switch-effect
- quality_daily の switch_effect（12/26）
- 台帳と work_log

| 地図（スイッチ） | 分け | 証拠 | 足りない物 |
|---|---|---|---|
| 時間の地図の予定表（TIME_MAP_LINE） | (a) 段上げの候補 | 単独 c-time-map-trio-1209n-p3（12/10）: 確かな悪化0・合格 3→4（狙い3問を全部比べた）。p2 は 2→4、p1 は 1→1 で、どちらも比べた問題が少ない（既定 on の判断に使わない）。全部 on の2晩: 良 6・悪 1（触れた 23問） | 基準が 12/09 の main（090207e）。Claude の最後の確かめなし。off のままなのは、12/16 の #808「夜の試験の組を統括役が決める」が決まっていないから |
| AIX の地図の子のピッカー（BRAIN_AIX_PICKER_MAP） | (b) | 単独の試験 0本。全部 on: 比べた問題の 100% に印があり、単独に分けられない（良 9・悪 6・触れた 55） | 単独の off/on |
| 情報の土台（INFO_FILL_MAP） | (b) | 単独 0本。全部 on: 良 6・悪 5（41） | 単独の off/on。台帳 #439 は #1724（W2）の材料の1つとして段を決める（12/25 統括役） |
| 逆算と次の石（APPLY_ROUTE_BACKPLAN＋BACKPLAN_NEXT_STONE） | (b) 古い main だけ | 単独 a-backplan-1126/1127 の4本（a907fcb）: 確かな悪化0・効き 0（1→0・4→4・1→2・3→3）。全部 on: 良 7・悪 6（41）。12/27 00:47 の shd1226-bp は終わりの番号 1 で、審査の事情の網の歯止めで止まった（判定なし） | 今の main での試験。次の石は、逆算が on の時だけブレインに出る（brain-core 4899〜4901）。BACKPLAN_TO_WRITER は書き手に効く（generate-reply 5877）＝下書きの段でないと見えない |
| 見積の駅の次の一手（ROUTE_ESTIMATE_NEXT_REPLY） | (b) | 単独 0本。全部 on: 良 2・悪 1（6） | 単独の off/on（本番は7日で見積の駅 20番） |
| 成約データの申込準備の手前の1行（DEAL_FLOW_PRE_APPLY_LINE） | (b) 組では測れない | 単独 0本。全部 on の組で触れた 0。訳: deal-flow-line.ts:35 の preNoteOn は、APPLY_ROUTE_NO_VIEWING_PATH が on の時は出さない（11/26 の決め）。全部 on の組では NO_VIEWING_PATH も on | NO_VIEWING_PATH を off のままにした単独の組。本番で NO_VIEWING_PATH が on なら、on にしても出ない（本番の env は見ていない）＝閉じる案もある。台帳の行が無い |
| カルテ（CUSTOMER_KARTE） | (c) 悪化 | l2-karte-on-1203-p1（12/03・f6d358a）: 確かな悪化 1（q549 合格 2/2→0/1）。道も悪化（AIX の property_send の番が返信に）。早めの打ち切りで on は1回だけ。p2 は 5→5 で悪化0。12/13 は値打ちの関所（余地0）で積めなかった。全部 on: 97% に印があり分けられない | 訳（私の要約）: カルテを材料に入れると、物件を送る AIX の番を返信に倒した（1問1回・古い main）。確かめ直すなら q549 を off/on で |

### 呼ばれない3つ: つなぐ場所と材料の印の案（brain-core に if・try を足さない）

1. **大きな地図の木（scene-map-tree.ts）**
   - つなぐ場所: apply-route-map.ts の applyRouteBrainTextIfEnabled（包み）。brain-core 4819 の呼び出しはそのまま。
     - 既定 off の新しいスイッチの時だけ、readWithBackoff（駅→細かい状態・n 10 未満は1段上）の節を読む。
     - その節の「ゴールへ一番多くつながった一手」と、n・進んだ割合を1行にする。
   - 材料: 木は夜の数え直しで作る（buildSceneTree）。
     - ブレインが読めるように、節ごとの n・進んだ・一番多い一手を夜に DB へ置く。
     - 新しい列は作らない（quality_daily の tree:* の行に置く）。
   - 印: scene_tree（読んだ節の深さ）。
   - 前提: ファイルの頭に「置き方（C）が決まるまで記録だけ」とある。
     - c5fd146d: 判断の材料に「進める」類を足すと、道が引っ張られる（q065・q425・q406・q057）。
     - 試験の守りにこの4問を入れる。
2. **作戦の表（strategy-table.ts）**
   - 99ffcdbf（P1）: 作戦の表は候補を2〜4に絞る物＝判断の前の材料。
   - つなぐ場所: 同じ applyRouteBrainTextIfEnabled の中。
     - 既定 off のスイッチの時だけ、leavesAt／matchStrategyLeaf → leafFirstActs で「この型の候補の手」を1行。
     - 地図の腕（内覧予定・内覧後・段3待ち）も同じ所に置く。route-arms.test が見ているのは buildApplyRouteBrainText が腕を読まない事なので、包みに置いても壊れない。
   - 印: route_strategy（葉 id）。腕は route_arm。
   - 守り: q065・q425・q406・q057・q353。
3. **条件の地図の1行（condition-map.ts:105 conditionMapLine）**
   - 正本の注は「既定 off の CONDITION_MAP_LINE の時だけ呼ぶ側が足す」。
   - つなぐ場所: search-mode-brain.ts の searchModeCondSuffix の後ろ。brain-core 167 で import 済みで、本番では 248/252 番に search_mode の印がある。
   - 材料: その客の直近の search_audits 1行（site・area_mode・customer_snapshot・intended・created_at）。
     - これを condition-map-measure の auditObs に通し、match が false の葉を conditionMapLine に渡す。
     - DB の読みは包みの async の関数の中で1回だけ。brain-core は1行の呼び出しだけ。
   - 印: condition_map（切れている葉の数）。
   - CONDITION_MAP_LINE の台帳の行は無い。

### 呼ばれない3つをつないだ（12/27 3〜4時・既定 off・印付き・brain-core は今の呼び出しのまま・LLM 0・試験は積んでいない）

統括役 12/27 2時台の 5) のとおり。どれも off は今と1字も同じ（試験で確かめた）。

| つないだ物（スイッチ・既定 off） | つないだ場所 | 材料 | 印 |
|---|---|---|---|
| 条件の地図の1行（CONDITION_MAP_LINE） | brain-pickup-tiers.ts の brainPickupTiersMaterial の後ろ（brain-core 4011 の呼び出しはそのまま）・app/lib/condition-map-brain.ts | その客の直近14日の search_audits（12行まで）→ サイトごとの最新1行 → auditObs → 食い違いの欄。検索の後に条件を変えた欄は外す。金額は出さず欄の名と「狭い」だけ | condition_map（食い違いの欄の数） |
| 作戦の表の候補（STRATEGY_TABLE_LINE） | apply-route-map.ts の applyRouteBrainTextIfEnabled の包み（app/lib/route-map-extras.ts の withRouteMapExtras）。※ の行の前に足す（足す行は 620字まで・超えたら行ごとに丸ごと落として印 <印>_dropped＝#1994・残す順は 物件の段→腕→作戦の表→木＝#1759 ① 12/28） | 今の位置の葉（leavesAt）を、その駅の竹内さんの一手の数で並べて 進める2・待つ2。最初の手を使い終えた葉と数 0 の葉は飛ばす | route_strategy（候補の数） |
| 駅の中の腕（ROUTE_ARMS_LINE） | 同じ包み | routeArmOf（今の番の腕）と routeTimedArmsOf（時刻で送る手）。腕の名が地図の次の一手と同じ時は出さない | route_arm |
| 大きな地図の木（SCENE_TREE_LINE） | 同じ包み | 写し app/lib/route-record-snapshot.ts（竹内さんの全部の記録 5/30〜12/20・1632番・25の駅と分かれ道・会話の id と文は入れない）。readWithBackoff で駅→分かれ道（n 10 未満は1段上）・一手は n 5 以上 | scene_tree（読んだ節の深さ） |

案から変えた所（私の要約）:

- 条件の地図は searchModeCondSuffix の後ろでなく、brain-pickup-tiers の後ろにした。
  - searchModeCondSuffix は DB を読めない同期の関数。brain-pickup-tiers は客の id・今の条件・印の入れ物・会話の id を受ける async の包みで、物件出しの条件の段のすぐ後ろに出る。
- 大きな地図の木は、夜に quality_daily に置くのでなく、コードの写しにした。
  - 番ごとに DB を読まない（費用 0・待ち 0）。静的なデータはコードに置く決まり（feedback_static_vs_dynamic_db）。
  - 作り直しは `scripts/build-route-record-snapshot.ts --write`（指紋 dfef14df265d）。
- 条件の地図は試験の回では出さない。
  - 試験の写し（LEDGER_TABLES）に search_audits が無い。そのまま読むと、YUMA の本物の検索の記録を問題の条件と比べてしまう。
  - SNAPSHOT_NEED に search_audits を入れた＝試験の辞書は「試験できない・先に写し」と出す。試験するには、写しに search_audits を入れて読み止めを外すのが先。

根本（物差しの偏り）を先に直した:

- condition-map-measure の auditObs が、拡張のわざとの広げを食い違いに数えていた。
  - 家賃 +5000／+10000（wide-rent.js）・築年 +5（resolution-core.js ⑧）・間取りの書き方（「1LDK以上」等）を、字の一致で比べていた。
  - 30日の証拠: 家賃の食い違い 12/12 が広げ、築年 5/5 が広げ、間取り 11/13 が書き方の違い。
- 直し: 判定を search-condition-drift.conditionDrift に任せた（狭い向きだけが悪い）。リアプロは選べる値に切り上げてから比べる。
- 直した後（本番の読みだけ）: 客×サイトの最新の検索 14日 30組のうち「切れている」16組 → 3組（エリア・駅 1・間取り 2）。30日 8組（エリア・駅 6・間取り 2）・60日 12組。家賃と築年の切れ 0。
- 夜の物差し condition:match:*:search:realpro（12/23 まで5日・平均 50〜70%）は偏っていた。物差しの版 `2026-12-27-w1` を detail.v に付けた。

on にした時の字数（合成の番・3つとも on）:

- 物件検索中 249 → 617字・見積を送った後 210 → 570字・内覧予定 217 → 638字（足す行は 2026-12-28 から 620字まで・行の途中で切らず行ごとに落とす＝#1994・#1759 ①。問題集の駅のある 386問で4本の計は最大 608字＝今の表では落ちる行 0）。

名簿: STAGED_SWITCHES 4・SWITCH_TARGET_MARK 4・SNAPSHOT_NEED 1（CONDITION_MAP_LINE）・受け持ち表 OWN_ROWS 4・土台 PART_KEYS_1227（道筋 route.path）。

on の前に要る物:

- 作戦の表・腕・木: OpenAI の off/on（runner=cmd・--report=on --baseline=off）に守り c5fd146d の q065・q425・q406・q057・q353 を入れる。
  - c5fd146d: 判断の材料に「進める」類を足すと道が引っ張られる。候補の行は進めると待つを両方出し、木の行は「数だけ・決めるのはあなた」と書いたが、効くかは試験で見る。
- 条件の地図: 写しに search_audits を入れるのが先。本番で当たるのは、14日で食い違いのある 3組の客だけ。

### (b) を積む案（OpenAI・今夜は積まない）

今夜の関所（12/27 01:54〜02:32 に読んだ）:

- 晩の上限（Claude・DeepSeek）: $9.95／$10.00。rt-main-1226 と rt-on-1226 が $1.85 ずつ。
- OpenAI の余り: 余り $177.03・今夜の上限 $12.64・01:54 の残り $7.04。
  - W2 の r1（上限 $5.9）と r2（$5.7）は、07d4d82a の許しで EXAM_PROVIDER_AUTO=off にしてある。
- 列: rt-main-1226 が流れている。待ちは rt-on-1226・frs-oa r1・r2・night-oa・night-base・mpar・nlc1226-p1〜p3。
- ＝今夜は空きが無い。

比べの形:

- 係は brain-exam に必ず --baseline=main を付ける（exam-conductor.ts 1930）。前（main）は送り先を外して作る（exam-env-fp.ts の defaultEnvOf）。
- そのため、名指しの OpenAI の回を main と比べると、OpenAI の on と DeepSeek の前を比べることになる。exam-openai-spare.ts の planExamProvider にも「前（main）と比べる回…今だけ OpenAI にすると比べが壊れる」とある。
- → runner=cmd で off と on を両方 OpenAI で流し、--report=<on> --baseline=<off> で比べる（W2 1a2b49994 と同じ形）。

1回の額:

- OpenAI のブレインの段で、1問1回の実額は $0.12〜0.21（night-oa 12/20 9問 $1.045・12/21 3問 $0.516・12/23 2問 $0.428）。
- 関所の見込みは、1回 5呼び出し×$0.045＝$0.225。

組1（本番 252/252 番に当たる3つ・同じ問題で off を1本）:

- 問題 8: q671・q597・q666・q580・q587・q553・q554・q565。
  - 3つとも全部 on で印があり、動いた問題。古くない・門の内。
  - 逆算だけは守り q065・q425 を足して 10問。
- w1map-off: 10問×2回・見込み $4.5・上限 $5
- w1map-pick（BRAIN_AIX_PICKER_MAP=on）: 8問×2回・$3.6・上限 $4
- w1map-info（INFO_FILL_MAP=on）: 8問×2回・$3.6・上限 $4
- w1map-bp（APPLY_ROUTE_BACKPLAN=on・BACKPLAN_NEXT_STONE=on）: 10問×2回・$4.5・上限 $5
- 計: 見込み $16.2（実 $8.6〜15.4）

組2（当たる番の少ない2つ）:

- 見積の駅: q597・q580・q167・q793・q630・q799・q801・q720（全部 on で印のある全部）
- 申込準備の手前: 内覧後 q023・q063・q064・q111、気になる q077・q121・q130・q783
- w1map-off2: 14問×2回（組1 と重なる2問を除く）・$6.3・上限 $7
- w1map-est（ROUTE_ESTIMATE_NEXT_REPLY=on）: 8問×2回・$3.6・上限 $4
- w1map-dfpa（DEAL_FLOW_PRE_APPLY_LINE=on）: 8問×2回・$3.6・上限 $4。NO_VIEWING_PATH は .env.local に無いので off のまま。
- 計: $13.5

いつ流すか:

- 12/27 の晩は、epf1227-oa（38問×3回＝関所の見込み $25.7）と nfe（28問×1回・下書き＝$8.8）だけで、残り（約 $11.6＋足し $20）を越える見込み。
- 案: 組1 は 12/28 の晩、組2 は 12/29 の晩。または 612ac823 の昼（1本ずつ）。昼は関所が数えないので、余りから引かれる。
- 決めは統括役。

### 駅の想定の1行をつないだ（#1964・12/28 昼・STATION_EXPECT_LINE 既定 off・作業員W1・LLM 0・試験は積んでいない）

統括役 12/28 10〜11時台の決めのとおり（私の要約）。off は DB も読まず、地図の文は1字も同じ（試験で確かめた）。

| 所 | 中身 |
|---|---|
| 表を作る | scripts/station-expect-build.ts（純関数は scripts/lib/station-expect-table.ts）。竹内さん本人の全部の記録（full-record の turns・convs・summary）から、駅ごとの次の駅・駅×場面のマス・一手ごとの次の駅・申込30日／内覧14日・申込までの日と手（中央）。夜の鎖 nightZeroCostSteps に `--write`（JST 22〜8時だけ書く）＝quality_daily `route:station_expect`（scope all・1日1行・DDL なし） |
| 薄い所 | 番が 5（MAP_THIN_N と同じ）に届かない駅・マス・一手は表に入れない。読む側が上の段（駅）へ戻し、戻した事を文に書く |
| 一手の数 | 本人と確かめた一手だけ（labelNoiseOf の style_writer・aix_no_press・aix_unknown を除く・584dd29b） |
| 読む | app/lib/station-expect-server.ts（on の時だけ・1.5秒まで・使える答え 30分／読めない答え 5分置く・拒まない）。材料の先読み（material-prefetch-server）で読みを始め、地図の文の所（brain-core の呼び出しの引数に値を1つ）は待つだけ。試験の回は写し app/lib/station-expect-snapshot.ts（問題集の 195会話を除いた表） |
| 1行 | app/lib/station-expect.ts の stationExpectLineOf（地図の包み route-map-extras）。次の駅＋一手ごとの次の駅（本人の太い一手の多い順に3つ＋待つ一手）＋申込の見込み（駅の段だけ）。一手を勧めない・一手ごとの申込は出さない・300字まで。出た番は木の1行を出さない |
| 印 | material_marks `station_expect`（1 本人・2 磨いた従業員・3 上の段へ戻した）・`station_expect_timeout`・落とした時は `station_expect_dropped`・digest `sxt`（読みの ms か c と、使える表か） |
| 時計・朝の数 | brain-clocks `mat_station_expect`（1.5秒・物差しは on にする時に足す）・ext-speed-daily `brain:material_timeout:station_expect`（sxt のある日だけ） |

12/28 昼の表の数（全部の記録 5/18〜12/27・1722番/358会話）: 駅の行 9・駅×場面のマス 45・一手 47。
申込30日の Brier（その会話を除く）: 全部 0.2057・駅 0.1978・駅×場面 0.2007・駅×一手 0.202＝申込の見込みは駅の段が一番（W2 #1890 と同じ向き）。
試験の写し（問題の会話を除く）: 614番/193会話・駅の行 9・マス 25・一手 11＝薄い（本番の表の約3分の1）。

### 地図の木の節の1行をつないだ（#2004 ④・12/28 昼・MAP_TREE_LINE 既定 off・作業員W1・LLM 0・試験は積んでいない）

統括役 12/28 13時台の OK のとおり（私の要約）。#1964 と同じ形。off は DB も読まず、地図の文も digest も1字も同じ（試験で確かめた）。

| 所 | 中身 |
|---|---|
| 木を作る | scripts/map-tree-build.ts（純関数は scripts/lib/map-tree.ts・鍵と節の型は app/lib/map-tree-key.ts）。竹内さん本人の番の表から 駅 → 駅:場面 → お客様の通 → 一手 の木と次の駅の網。夜の鎖 nightZeroCostSteps に `--write`（JST 22〜8時だけ）→ exam-cache/map-tree/tree.json と quality_daily `route:map_tree` の1行（厚い節だけ）。木に駅の名前（今の地図から・指紋 mapFp で守る） |
| 読む | app/lib/map-tree-server.ts（on の時だけ・1.5秒まで・使える答え 30分／読めない答え 5分置く・拒まない）。材料の先読み（material-prefetch-server）で読みを始め、brain-core は今の呼び出しの引数に値を1つ（mapTree）入れるだけ。試験の回は写し app/lib/map-tree-snapshot.ts（問題集の 168会話を除く・`--snapshot` で作る） |
| 1行 | app/lib/map-tree-read.ts の mapTreeLineOf（地図の包み route-map-extras）。今の節（薄い段は上の段へ戻し、戻した事を書く）＋その節の本人の一手（番の多い順・3つまで・一手の後のお客様の返事と次の駅）。一手を勧めない・300字まで。① 駅の想定の1行が同じ番に出る時は次の駅を外す ② 申込への一番太い道は出さない（#2003）③ 出た番は古い木（SCENE_TREE_LINE）を出さない。お客様の通は包みが今の通の文から決める（classifyCustomerBurst＝木を組んだ表と同じ） |
| 印 | material_marks `map_tree`（読んだ段 1 駅・2 駅:場面・3 お客様の通）・`map_tree_timeout`・落とした時は `map_tree_dropped`・digest `mtt`（読みの ms か c と、使える木か）＝届いたかを番ごとに数える |
| 時計・朝の数 | brain-clocks `mat_map_tree`（1.5秒・物差しは on にする時に足す）・ext-speed-daily `brain:material_timeout:map_tree`（mtt のある日だけ） |
| 名簿 | switch-stage `MAP_TREE_LINE`（既定 off）・conductor-ownership と part-reach（move）の `map_tree`・conductor-duty（route.now の下）・map-axis-table・exam-snapshot-need・flow-read-writers（2行・統括役の OK） |

12/28 昼の数: 本番の木（1578行）は厚い節 161。試験の写し（問題の会話を除く・443行/150会話）は厚い節 47（駅 7・駅:場面 19・通 14・一手 7）＝薄い（本番の約3分の1）。
作り物の記録で読むと、置いた番 1194 のうち 1193 番に1行が出る（読めた段 3段目 953・2段目 163・1段目 77・長さの中央 220字・最長 290字）。

### 逆算の道の1行をつないだ（#2003・12/28 夕・MAP_TREE_ROUTES_LINE 既定 off・作業員W1・LLM 0・試験は積んでいない）

統括役 12/28 16時台の答えのとおり（私の要約）: スイッチ名は MAP_TREE_ROUTES_LINE（既定 off）・つなぐのは route-map-extras の1行だけ・brain-core は触らない・
物差しは quality_daily `route:map_tree_routes` で晩の鎖の地図の木の後・map_tree_nodes の列は竹内さんの答え待ち（それまで会話ごとの数は晩の json と quality_daily の detail に置く）。

**12/28 18時台の追記（竹内さんの OK 問い 5a11a98c「足す（オススメ）」・KB 008d55cd）**: 列 `by_conv JSONB` を migrate-schema に1行（当てるのは統括役）。書き手は表を quality_daily より先に書き、列に今晩の組を書けた晩だけ detail の節から `byConv` を外して印 `byConvIn: "map_tree_nodes"` を置く。読み手（map-tree-server）は印のある晩だけ同じ組（その日・本人・厚い節・作った時刻が同じ）の列を、木の読みの残りの時間（1.5秒の内）で読んで節に付ける。列がまだ無い・表に書けない・読めない晩は今まで通り（detail の節の物か、番の数に戻る）。逆算の道の1行は置き場が変わっても同じ（試験で確かめた）。晩の json と試験の写しは木を丸ごと持つ写しなので節に入れたまま。

| 所 | 中身 |
|---|---|
| 道を並べる | app/lib/map-tree-routes.ts の mapTreeRoutesAt。今の番から1手先の駅を k=3 通り（木の今の節の一番多い次の駅＝木の1つ目〔駅より細かい節の時だけ〕＋駅の段の次の駅で埋める・同じ駅は1つ・終わり〔失注・止まり・まだ〕は道にしない・申込は1手の道）。その先は網の一番太い道（mapTreeBestFrom）で申込まで |
| 1行 | mapTreeRoutesLineOf。道ごとに 1手先の割合・番と会話・その会話が実際に申込まで行った数、網の道と網の割合の積、最後に今の駅の実際の申込の割合（道の積を高い見込みと読み違えない）。どの道で進めるかはブレインが会話を読んで決める（数だけ・勧めない）・300字まで（後ろの道から網の道を外す→後ろの道を落とす）。駅の想定の1行が同じ番に出る時は1手先の割合を外す。木の1行の後に足す（17時台の案1・2 で 350字まで・下の表） |
| 会話で数えた申込 | 木の節に byConv（reached＝節の会話のうち申込まで行った会話・next＝次の駅ごと）。版は map-tree@2 のまま（無い古い木は「番」で書く）。表 map_tree_nodes の列 by_conv は ADD COLUMN の1行だけで書き始める形（書き手が列の有無を毎晩確かめる・当てるのは竹内さんの OK の後） |
| 読む | 木の読み（map-tree-server）は MAP_TREE_LINE か MAP_TREE_ROUTES_LINE のどちらかが on の時（mapTreeUsed）。読みの根拠「木の節の読み:」は1つ |
| 印 | material_marks `map_tree_routes`（出した道の数 1〜5）・落とした時は `map_tree_routes_dropped`・読みの時間は木と同じ digest `mtt` |
| 物差し | scripts/map-tree-routes-cover.ts（純関数 scripts/lib/map-tree-routes-cover.ts）。会話を1つずつ外して木を作り直し、竹内さん本人の番ごとに道を k=1〜5 通り出して、実際の1手先・2手先が道に入るか。駅の段だけの道と、木の当てはまり（fit.next2・1つだけ予想）を並べる。晩の鎖の地図の木のすぐ後に `--write` |
| 名簿 | switch-stage `MAP_TREE_ROUTES_LINE`（既定 off）・conductor-ownership と part-reach（fact）の `map_tree_routes`・conductor-duty（route.path の下）・map-axis-table・exam-snapshot-need・interest-leaf の ROUTE_EXTRA_MARKS |

12/28 夕の数（手元の写し 1578行・会話 198・当てはまる番 945・道あり 944）: 1手先が道に入る k=1 40.9%（駅の段だけ 36%）・k=3 77.6%（76.5%）・k=5 95.2%（95.2%）。
2手先（1手先が当たった道の網の2手目）k=3 12.1%・2手先の駅（どれかの道の2手目）21.1%。木の当てはまりの2手先（1つだけ予想）は 素朴 29.9%・木で直接 26.1%・木で1手先から 24.4%（598番）。
＝網の道は「申込への一番太い道」で、実際の2手先の予想ではない（2手目は1つだけの予想より当たらない）。木の1つ目が効くのは k=1（+4.9）で、k=3 では +1.1。

#### 地図の案1・2 を足した（#2003・12/28 17時台・統括役の決め・k=3 のまま・作業員W1・LLM 0・DB 0）

統括役 12/28 17時前の決め（私の要約）: 案1＝駅に申込への枝がある時は、申込への1手の道を k の外でも必ず並べる。案2＝2手目に、実際に多い2手先も並べる。案3（戻りの枝を別に1つ）は #2003 の次の手（台帳）。

| 所 | 中身 |
|---|---|
| 案1 | mapTreeRoutesAt の `apply`（既定 true）。駅の節に申込の枝があり、k 本に申込が無い時だけ、申込への1手（src `apply`・駅の段の枝の数）を最後に1つ足す（道は k＋1 まで）。1行を縮める時も最後まで残す（落とすのは1つ目しか残らない時） |
| 案2 | 道ごとの `then`（既定 true）＝1手先の駅の節の次に一番多い駅（終わりは除く・申込の道と節の無い駅は無し・どこから来たかは問わない駅の段）。1行は1手先の括弧の中に「その次 <駅> <割合>」。網の道の2手目と同じ駅なら書かない。縮める時は一番先に外す |
| 1行の上限 | 300→350字（写しの 944番で 中央 270・9割 335・最大 341字＝縮めない）。300 のままだと 432番で「その次」を外し、1行に出る2手先の駅が 52.8%→39.5%・道のまま 34.2%→25.8%。駅の想定と同じ番（1手先の割合なし）は最大 308字 |
| 根拠と印 | 根拠 `逆算の道:<道の数>:<木の1つ目>:<申込まで道>:<k の外の申込>:<その次を書いた数>`（前の3つの形も読む）・印 map_tree_routes は 1〜6 |
| 物差し | map-tree-routes-cover@2。k ごとに道を作る（k の外の申込は k で変わる）。案の前（9ef1c3ace の道）も同じ記録に `hop1K`・`hop2PathNet`・`hop2AnyNet`、足した数 `applyAvg`・`thenAvg` |
| 戻す | `mapTreeRoutesAt(t, at, { apply: false, then: false })` で 9ef1c3ace の道と1字も同じ（試験で確かめた）・上限は定数1つ |

前後の数（手元の写し 1578行・会話を1つずつ外す・会話 198・道あり 944番・2手先の分かる 597番）:

| k | 1手先 前→後 | 2手先 道のまま 前→後 | 2手先の駅 前→後 | 道の数（k の外の申込・その次） |
|---|---|---|---|---|
| 1 | 40.9%→53.4% | 7.9%→21.8% | 16.1%→35.3% | 1.82（0.82・0.82） |
| 2 | 56.3%→65.6% | 10.2%→28.6% | 20.8%→46.6% | 2.66（0.66・1.66） |
| 3（今の既定） | 77.6%→82.8% | 12.1%→34.2% | 21.1%→52.8% | 3.44（0.46・2.44） |
| 4 | 87%→87.3% | 12.7%→36.9% | 21.1%→56.6% | 4.03（0.06・3.03） |
| 5 | 95.2%→95.6% | 13.9%→40.7% | 21.1%→67.2% | 5.01（0.06・4.01） |

- k=3 の1手先の当たりが増えた番は 49（統括役の見込み 41＝提案 28・ピックアップ 13 と、ほかの駅で次が申込だった外れ 8）。944番の全部の駅に申込の枝がある（足したのは k 本に申込が無い 432番）。
- 2手先の駅 52.8% は、木の当てはまりの素朴な1つの予想（29.9%）を超えた。駅の段だけの道でも 51.4%（木の1つ目の差は小さいまま）。
- 下見で測った別の作り方: 「今の駅→1手先」で割った2手先の一番（木に無い2手の表が要る）は 道のまま 38.5%・駅 58.3%（その次＝1手先の駅の段の 34.2%・52.8% より +4〜6）。木に2手の表を足すかは統括役の決め（地図の案）。
