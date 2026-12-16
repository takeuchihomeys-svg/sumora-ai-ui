# 統括の土台の地図（2026-12-16 夜・作業員W1）

> 竹内さん「ちゃんと今ある土台や作っている土台は整理されているのか 統括の部分がちゃんと整理できるのは必須となる」「特に土台の整理はかなり質高く細かくおこなうように」（KB 1c850ca2）。
> 足すのではなく整理です。コードは変えていません。数は本番 DB を読んで数えました（読むだけ）。
> 顧客名は出さず、会話 id の頭8字だけを書きます。分からない所は「未確認」と書き、推測で埋めていません。

## 0. 読み方と数の出所

- **行の元**:
  - 受け持ち表 `app/lib/conductor-ownership.ts` の OWN_ROWS（147行）。
  - 土台（どの土台の部品か）は `scripts/lib/conductor-duty.ts` の CONDUCTOR_DUTY の partKeys と PART_KEYS_1130・PART_KEYS_RELATION_1201・PART_KEYS_1207。
  - 連携の一覧 `app/lib/linkage-gap-matrix.ts`＋`linkage-gap-reply-rows.ts` のスイッチのうち、受け持ち表に無い24本。
  - スイッチの名簿は `app/lib/switch-stage.ts` の STAGED_SWITCHES（454本）。
- **読み方**: 行ごとに、スイッチ名を読むコードの行を開いて確かめました。名簿のコメントでは決めていません。
  - 「段」は stagedOn／stagedOnGlobal／rollout.stageOn で読む物です。rollout_overrides と名簿の既定で決まります。
  - 「env」は process.env だけで読む物です（`=== "on"` なら既定 off、`!== "off"` なら既定 on）。
  - 自動で見つからなかった20本は手で grep して書きました（会社の事実の名簿 `company-facts-staged.ts`、`relation-wire.ts` の表、変数で名前を持つ `action-ledger.ts:825`・`reply-context.ts:751` など）。
- **本番の段**: rollout_overrides（12/16 夜に読んだ値）。上書きが無い物は名簿の既定です。
  - **本番の env の値は読んでいません**（.env.prod は触らない約束）。env で読む物の「本番の段」は「未確認」です。
  - 例外: 印が本番に出ていれば、その時は on だったと分かります。例えば OVERDUE_NUDGE_RULE_LINE は名簿では off ですが、12/11 から15番出ています。
- **本番7日の番**: brain_decision_logs の digest.mtk（material_marks のキーの並び・brain-layers.ts:246）を、12/09〜12/16 の340番（42会話）で数えました。
  - mtk の無い番は0、1番の鍵の数は最大23（切り捨て30に届かない）なので、数え漏れはありません。
  - 30日（1,387番）も数えました。「届いていない」は30日でも0の物です。
- **竹内さんの決め**: 2つを合わせて書きました。
  - コードのコメントにある「KB xxxxxxxx／決め xxxxxxxx」。
  - system_design_thinking の現行の P0/P1 で、本文か題にスイッチ名がある行（竹内さんの言葉の入った行だけ）。
  - **名前で結ばれた KB が無い行が大半です**（161本中31本だけ結ばれている）。これ自体が整理の穴です（§2-E）。
- **場面ごとの効き（§3）**: brain_decision_logs.matched（竹内さんの一手と合ったか）を、印のある番と無い番で比べました。
  - 印は難しい番に付きやすいので、**相関であって因果ではありません**。効いていないと言い切るには影の比べ（shadow_brain_runs）が要ります。

## 1. 数の要約

| 区分 | 行 |
|---|---|
| 受け持ち表の行 | 147（土台 14 に全部入っている） |
| うち 本番で on（all・pct・既定 on・env で on と見られる）で、7日に印が出た | 30 |
| うち on なのに7日・30日とも印が0 | 19 |
| うち yuma（竹内さんの YUMA だけ）で印0 | 7 |
| うち off（名簿の既定 off・env 既定 off）で印0 | 86 |
| うち off なのに印が出た（記録の印・shadow・env で on と見られる） | 3 |
| スイッチも印も無い（入口の読み・晩の数え） | 2 |
| 連携の一覧だけにあるスイッチ（受け持ち表に無い） | 24 |
| 本番に出ているのに受け持ち表に無い印 | 31種（core_* ・route_brief ・search_mode ・deep_recheck_due ・company_fact:* ほか・§1-付） |
| 名前で結ばれた竹内さんの決め（KB）がある | 161本中31本 |

**一番大きい重なり**は「約束の後のお礼・了承だけの番に何をするか」です（§2-A の O1）。8本の行が同じ番に入ります。今 on で届いているのは ACK_FORM_BRAIN（印 ack_confirm 42番）と ACK_PICKUP_SEARCH_NOW（7番）で、その2本の言う事が食い違います（§2-B の C1）。

**届いていない決めの上位**（§2-C）:
1. BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3（KB 5c170a5c「決め打ちをやめブレインに任せる」）は off のままです。S3 の信号が動いた23番で、竹内さんと合ったのは0番でした。
2. BRAIN_CHECK_PROMISE_FLOW（竹内さんの4つの決め 11/25）は off で、30日で0番です。今夜の試験に積んであります。
3. APPLICATION_LINE_DOCS_ONLY（KB 701730c4）は今日 yuma にしたところで、印0です。
4. 会社の事実4本（仲介手数料 12/02・内覧の対象エリア a70e61e9・住居だけ e2c104bf・他社からの乗り換え 12/02）は all ですが、30日で0番です。場面が来ていないのか網が狭いのかは未確認です。
5. 6d457f12「足りていない部分を持つ」の実装4本（CONDUCTOR_EXCHANGE_LEDGER・_BRAIN・CONDUCTOR_INTAKE_STAFF_REFRESH・INFO_FILL_MAP）は全部 env 既定 off で、0番です。


## 2. 名指し（重なり・食い違い・決めたのに届いていない・届いているのに効いていない）

### 2-A. 重なり（同じ目的の行が2つ以上）

各項目に、どの行とどの行か、重なる場所（関数・行）、残す案を書きます。残す案は**私の案**で、決めは統括役です。

**O1（一番大きい）約束の後のお礼・了承だけの番に何をするか**: 8本

| 行 | 本番 | 7日 | 重なる場所 |
|---|---|---|---|
| ACK_FORM_BRAIN（印 ack_confirm） | env 既定 on | 42番／22会話 | brain-core.ts:4075-4080 → repeat-brain-align.ts:320 `ackFormMaterialLine`（receive_only か wait_line を決めさせる） |
| ACK_PICKUP_SEARCH_NOW | all | 7番／7会話 | brain-core.ts:3923・ack-pickup-search-now.ts:14 |
| BRAIN_PICKUP_PROMISE_FLOW | 段 off | 0 | pickup-promise-flow.ts:13・36（ackNet） |
| BRAIN_CHECK_PROMISE_FLOW（①④が了承だけの番） | 段 off | 0 | check-promise-flow.ts:32・56（scene ack_wait） |
| BRAIN_FULFIL_TURN | env 既定 off | 0 | fulfil-turn.ts:16・48 |
| BRAIN_RULE6_OPEN_PROMISE（KB d9dbb756） | env 既定 off | 0 | brain-core.ts:4072-4073 |
| ACK_PICKUP_AIX_PATH・ACK_CONFIRM_AIX_PATH | env | 印 ack_pickup_path は7日0 | brain-core.ts:4080 の後半 |
| BRAIN_DEMOTE_CHECK_PROMISE・FC_KEEP_CHECK_PROMISE | all | 印は別（出口の守り） | 出口側 |

- 残す案: 決めの新しい順に1本へまとめます。
  - 探す約束は KB 1f03674d（12/02「条件が揃っていれば【物件ピックアップした】」）＝ACK_PICKUP_SEARCH_NOW。
  - 確認の約束は竹内さんの4つの決め 11/25＝BRAIN_CHECK_PROMISE_FLOW（今夜の試験の結果を見る）。
  - ACK_FORM_BRAIN の「待ちの形」は、上の2本が当たらない番（条件が揃っていない・確認の結果が無い）だけにします。
  - BRAIN_PICKUP_PROMISE_FLOW（11/26・揃っていない時は返信）と BRAIN_FULFIL_TURN は、上の2本と同じ事を言っているので退役の候補です。
- 竹内さんに聞かないと決まらない所は §6 の問い1です。

**O2 確認の約束と「今確かめられるか」**: 4本

- CHECK_NOW_POSSIBLE_LINE（all・111番）は「今確かめられるか」の事実です（check-now-possible.ts:15）。
- BRAIN_CHECK_PROMISE_FLOW ③（off）は「物件を送ってきた・まだ約束していない」番の決まりです。
- OVERDUE_NUDGE_RULE_LINE（名簿は off、本番で15番＝env で on と見られる・overdue-nudge-line.ts:24）は催促の番の決まりです。
- BRAIN_DEMOTE_CHECK_PROMISE（all）は出口の守りです。
- 同じ「確認の約束」を、事実・決まり・出口の3か所で持っています。中身は逆ではありませんが、3つが同じ番に入るかは未確認です。
- 残す案: 事実（CHECK_NOW_POSSIBLE）と決まり（CHECK_PROMISE_FLOW＋OVERDUE_NUDGE）は役目が違うので、残して「確認の約束」の土台（n.promise）に並べ直します。

**O3 駅・道筋の行**: 16本。今 all で届いているのは route_brief（常に）・chain_insight 50・branch_split 19・station_ours_split 7・viewed_state 1・substate_also_at 1 です。

- off の行: STATION_STATE_LINE・ROUTE_NEXT_STONE_LINE・APPLY_ROUTE_BACKPLAN・BACKPLAN_NEXT_STONE・APPLY_ROUTE_PATH_LINE・APPLY_ROUTE_SUBSTATE・SUBSTATE_CONTEXT・SUBSTATE_MULTI_STATION・VIEWING_SCHEDULED_STATE_LINE・MOVE_IN_LATER_STATE_LINE・NEW_ARRIVAL_WAIT_STATE_LINE。
- 連携の一覧（linkage-gap-matrix.ts:39-43 のコメント）にもう書いてあります。逆算の「この先」の1手目と次の石は9駅中9駅で同じ向きで、別の行にすると重なります。そのため BACKPLAN_NEXT_STONE で束ねる形が作ってあります（off）。
- 残す案:
  - 逆算（APPLY_ROUTE_BACKPLAN＋BACKPLAN_NEXT_STONE）を残し、単独の ROUTE_NEXT_STONE_LINE は退役の候補にします。
  - 状態の3行（VIEWING_SCHEDULED・MOVE_IN_LATER・NEW_ARRIVAL_WAIT）は station-gap-lines.ts:104-125 で1つの口にまとまっているので、まとめたまま試します（W4 の #1293 の組）。

**O4 入居時期の行**: 7本

- MOVE_IN_LINE（all・174番）
- MOVE_IN_GENERAL_QUESTION_LINE（all・30日0・KB a9f6477a）
- MOVE_IN_PAST_LINE（off・12/08 竹内さんの決定）
- MOVE_IN_LATER_STATE_LINE（off）
- ROUTE_MOVE_IN_LATER_SPLIT（off・KB 442426b2 110日）
- MOVE_IN_LATER_BRANCH_110（all・出口の決定論）
- far_move_in_search_now（off）

110日の線が少なくとも3か所（ROUTE_MOVE_IN_LATER_SPLIT・MOVE_IN_LATER_BRANCH_110・MOVE_IN_LATER_STATE_LINE）にあります。同じ数（110）を使っているかは未確認です。

- 残す案: 110日の数を1か所（time-map か route-backplan）から読むようにそろえます。行は「事実（MOVE_IN_LINE）」と「決まり（110日・過ぎた・一般の質問）」の2本に整理します。

**O5 今回の層の並べ替え**: 2本とも off で、目的は同じ（brain_fresh のキャッシュ）です。

- BRAIN_FRESH_STABLE_ORDER（brain-core.ts:5268-5275 `freshOrdered`）
- BRAIN_FRESH_VOLATILE_LAST（brain-core.ts:5276-5281）。分けた番は STABLE_ORDER の道を通りません。
- 残す案: VOLATILE_LAST の試験の後に STABLE_ORDER を退役します（今日の振り分けの (c)）。

**O6 「足りていない部分を持つ」（KB 6d457f12）の実装**: 4本とも env 既定 off で0番です。

- CONDUCTOR_EXCHANGE_LEDGER（入口・exchange-ledger.ts:19）
- CONDUCTOR_EXCHANGE_LEDGER_BRAIN（ブレイン・exchange-ledger.ts:20）
- CONDUCTOR_INTAKE_STAFF_REFRESH（conductor-our-side.ts:173）
- INFO_FILL_MAP

同じ帳面を入口とブレインの2か所に渡す作りです。残す案: どちらに渡すかを1つに決めてから試します（§6 の問い3）。

**O7 AIX の意味をブレインに伝える行**: 6か所

- catalogBlockForBrain（常に・aix-catalog.ts:460）
- AIX_DICTIONARY_LINE（env off・aix-dictionary.ts:14）
- AIX_DICTIONARY_FULL（辞書の中の足し・off）
- AIX_USAGE_CONTEXT_LINE（off）
- AIX_CATALOG_LEARNED（env）
- AIX_STATE_CARD（既定 shadow＝記録だけ・aix-state-card.ts:46）

呼び名もそろっていません（§4）。残す案: 常に入る catalogBlockForBrain を正本にし、辞書（前提・手本）はその中の足しにします。別の行は作りません。

**O8 成約データの1行**: 2本

- CONDUCTOR_DEAL_FLOW_LINE（all・入口・186番）
- DEAL_FLOW_PRE_APPLY_LINE（env off・ブレインの材料）

同じ deal-flow-line.ts の2つの口です。残す案: 入口に届いているので、ブレイン側を on にするかは影の比べで決めます。

**O9 見積の行**: 6本

- core_estimate_records（常に・239番）
- CONDUCTOR_INTAKE_ESTIMATE（env off）
- BRAIN_ESTIMATE_REACTION（env off）
- PROMISE_ESTIMATE_KEEP_ALT（all・14番）
- ESTIMATE_MULTI_PROPS（all・5番）
- ROUTE_ESTIMATE_NEXT_REPLY（off）

役目はそれぞれ違うように見えますが、入口の見積と core_estimate_records の中身が同じかは未確認です。

### 2-B. 食い違い（古い指示が新しい決めと逆）

**C1** 探す約束の後のお礼だけの番

- **新しい決め**: 竹内さんの決定（12/02 19時台・KB 1f03674d）「送れる候補の記録が無くても条件が揃っていれば【物件ピックアップした】の AIX」。KB d9dbb756 も「お礼・了承だけの番は約束を果たす AIX」です。
- **古い物1**: ACK_FORM_BRAIN の材料の1行（repeat-brain-align.ts:320〜、on・42番）は「竹内さんの実送信（75日）: 探すの約束が言い切り→待ちの形の1文 7・受けだけ 0」と書きます。待ちの形の返信（`OPEN_SEARCH_WAIT_SHAPE`「引き続き新着で…出次第お送りさせて頂きます」・10/16 の事例 f）へ寄せる書き方です。
- **古い物2**: BRAIN_PICKUP_PROMISE_FLOW（11/26・off）は「揃っていなければ受けの短い返信」です。
- 本番の ack の場面で ack_confirm の付いた番の一致は 0.70、付いていない番は 0.80 でした（相関）。
- 両方の行が同じ番に入った時にどちらが勝つかはブレインが決めるので、未確認です。

**C2** 日時の希望の S3 の信号

- 決め: KB 5c170a5c「すぐ AIX の決め打ちをやめ、確かめが要る問いへの返しはブレインに任せる（11/27 竹内さん『ブレインに任せる（推奨）』）」。
- 内覧の日の希望の信号（S3）は、BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3 が off のままです（brain-core.ts:6030）。今も信号が決める（signal_decided）形です。
- 本番7日で信号が動いた23番（3会話）で、竹内さんと合ったのは **0番** でした。印 date_wish_s3_fired はスイッチと別に付く記録です（brain-core.ts:5755）。

**C3** AIX【物件確認した】と【確認した（条件・交渉）】の呼び名

- 竹内さんの決め KB ab62e2cd（12/16 夜）「この2つは別のボタン」。
- コードの3か所が2つを1つの名前で呼びます。
  - aix-taxonomy.ts:53 `PROPERTY_CHECK_RESULT_LABEL = "物件確認した／確認した（条件・交渉）"`
  - aix-taxonomy.ts:67 `property_check_result: "物件確認した（募集状況）"`
  - aix-pickers.ts:106 `button: "物件確認した（募集状況）／確認した（条件・交渉）"`
- ブレインに見せる判断の手本（brain-judge-examples-data.ts）にも食い違う名前があります。
  - 3か所が「AIX【物件確認した／mgmt_move_in】」です。mgmt_move_in は【確認した（条件・交渉）】のピッカーです。
  - 2か所が「AIX【確認した（acknowledge_check）】」です。acknowledge_check の画面の名前は【確認します】です。
- 詳しくは §4 です。

**C4** 審査の相談

- KB 633b5aa4「審査の相談（こちらがまだ何も送っていない番）はその場で答える返信」。
- ピッカー mgmt_screening の使い所は「事情の審査の相談に確認を約束した後」です（aix-catalog）。両方とも「約束の後か前か」で分けていて、逆ではありません。食い違いではないと見ています。ただし「事情（名義・保証人なし・職業・国籍）がある相談は、その場で答えるのか確認の約束か」は §6 の問い4 にしました。

### 2-C. 決めたのに届いていない

元の KB・竹内さんの言葉・止まっている所を並べます。言葉は KB の題の写しで、全文は `scripts/kb.ts --id=` で読めます。

| # | 決め（KB） | 竹内さんの言葉（KB の題） | スイッチ・本番の段 | 止まっている所 | 本番の数 |
|---|---|---|---|---|---|
| 1 | 5c170a5c P1 | 「すぐ AIX の決め打ちをやめ…ブレインに任せる（推奨）」 | BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3・名簿の既定 off・上書き無し | brain-core.ts:6030（off は今と同じ signal_decided） | 信号23番・一致0 |
| 2 | 竹内さんの4つの決め 11/25（check-promise-flow.ts の頭・#688・KB の id は名前で結べず未確認） | 「確認の約束の後、お客様がお礼・了承だけ→返信は送らず…【物件確認した】」ほか3つ | BRAIN_CHECK_PROMISE_FLOW・段 off | check-promise-flow.ts:32 `g("BRAIN_CHECK_PROMISE_FLOW", env, {kind:"off"})` | 30日0（今夜 w1-cpf-on2 で試験） |
| 3 | 701730c4 P1 | 「申込の線は…書類が届いた時」 | APPLICATION_LINE_DOCS_ONLY・yuma（12/16〜） | post-apply.ts:122 | 0（yuma にしたばかり） |
| 4 | 1f03674d P1（＋d9dbb756） | 「探す約束へのお礼だけの番は…【物件ピックアップした】」 | ACK_PICKUP_SEARCH_NOW は all で届いている（7番）。同じ決めの BRAIN_PICKUP_PROMISE_FLOW・BRAIN_RULE6_OPEN_PROMISE は off | pickup-promise-flow.ts:13・brain-core.ts:4072 | 一部だけ届いている |
| 5 | 6d457f12・9613ffaa・ab26c92f P1 | 「統括は…足りていない部分として持つ」「統括の指示書」 | CONDUCTOR_EXCHANGE_LEDGER(_BRAIN)・CONDUCTOR_INTAKE_STAFF_REFRESH・INFO_FILL_MAP・env 既定 off | exchange-ledger.ts:19-20・conductor-our-side.ts:173 | 0 |
| 6 | 885e25fd P1 | 「文の生成にも統括する指示役を置く」 | BRAIN_MESSAGE_PLAN・env 既定 off | message-plan.ts:20 | 0 |
| 7 | 84d91ad7 P1 | 「統括を早く本番に…AIX の統括は名札が足されたらすぐ YUMA で」 | AIX_DESK_COMMAND・env 既定 off | aix-commander.ts:18 | 0（ただし aix_desk_review は all で22番） |
| 8 | 442426b2 P1 | 「入居まで約110日以内なら今から探す」 | ROUTE_MOVE_IN_LATER_SPLIT・off（MOVE_IN_LATER_BRANCH_110 は all＝出口だけ） | 未確認（読む所の行は表の通り） | 0 |
| 9 | 12/08 竹内さんの決定（名簿のコメント・KB の id は未確認） | 入居時期の欄が過ぎた時／設備の鍵に当たらない希望 | MOVE_IN_PAST_LINE・UNSCORED_WISH_LINE・段 off | brain-core.ts:3543・3556（putMarkIfAny 4040-4041） | 0 |
| 10 | a70e61e9・e2c104bf・12/02 昼（仲介手数料・乗り換え）・11/29（日割） | 内覧は大阪府内／住居だけ／スモラ 2,980円／他社申込中の乗り換え可／日割は管理費込み | COMPANY_FACT_VIEWING_AREA・RESIDENTIAL_ONLY・BROKERAGE_FEE・SWITCH_AGENCY・PRORATED_RENT_LINE は **all** | 段は on。当てる網（company-facts.ts:302・312・637・645）に30日で1回も当たっていない | 30日0 |
| 11 | a9f6477a P1 | 「物件を指さない『最短でいつ入居』はその場で目安を答える」 | MOVE_IN_GENERAL_QUESTION_LINE・all | 段は on・印0 | 30日0 |
| 12 | fdb7da4b P1 | 「入居が先でエリアの指定が無い初回は時期の説明だけ」 | FIRST_CONTACT_AREA_ASK・all | 段は on・印0 | 30日0 |

#10〜#12 は段では on ですが、印が1回も出ていません。

- 他の会社の事実（company_profile 19・credit_card 18 ほか）は出ているので、会社の事実の仕組み自体は動いています。
- 「その質問が30日に来ていない」のか「網が言い方を拾えていない」のかは**未確認**です。
- 確かめ方: 晩に、お客様の30日の通から「仲介手数料」「内覧 府外」「店舗」「他社 申込」「最短 入居」の通を数え、網に当てる（読むだけ）。

### 2-D. 届いているのに効いていない（候補・相関）

印のある番の一致と、無い番の一致を比べました（7日・判定済みの番）。難しい番に付く印は低く出るので、**候補**として並べます。因果は影の比べで確かめる案です。

| 印 | 届いた番 | 印あり一致 | 印なし一致 | 見立て（私の見立て） |
|---|---|---|---|---|
| deep_recheck_due | 65番／18会話 | 6/62＝0.10 | 0.76 | 読み直す理由がある番の記録だけ（brain-core.ts:1968）。読み直し本体（BRAIN_DEEP_RECHECK・env 既定 off・brain-depth.ts:91・本番 env は未確認）が off なら、外れる番を当てているだけ＝**読み直しを on にする値打ちが一番大きい所**かもしれない（未確認） |
| date_wish_s3_fired | 23番／3会話 | 0/23 | 0.68 | C2 の通り。信号が決めている番で全部外れ |
| station_ours_split | 7番／6会話 | 0/7 | 0.65 | all・印ありの7番が全部外れ（条件提示6・内覧1） |
| check_now_possible | 111番／23会話 | 40/109＝0.37 | 0.77 | 見積書の場面 12/46・内覧の場面 2/16 と低い |
| check_order_guide（P0 7d6fe3eb の道） | 155番／27会話 | 74/146＝0.51 | 0.74 | 内覧 2/11・見積書 9/39 |
| answerable_direct_fired | 31番 | 14/30＝0.47 | 0.65 | 決め 5c170a5c で下げる（demote）物と対。下げた番は8（demote_answerable_direct・8/8 一致） |
| branch_split | 19番／3会話 | 9/19 | 0.65 | 見積書の場面 2/12 |
| tiers_keep_pickup_aix | 14番 | 7/14 | 0.64 | お礼の場面だけ |

見積書の場面（cost）は68番中、会話の数が少なく1会話に偏った印があります（company_fact の10番は1会話）。場面ごとの数は §3 にあります。

### 2-E. 整理そのものの穴

1. **名前で KB と結ばれていない**: 161本中130本は、スイッチ名で引ける竹内さんの決めがありません。決めの KB に、それを果たすスイッチ名を書く欄が無いのが元です。
2. **受け持ち表に無い本番の印**: 31種あります（§1-付）。core_promise・core_ledger・route_brief・core_cond・search_mode・core_sent_props・core_aix_history・core_estimate_records は全部の番に入る土台なのに、受け持ち表の行がありません。土台の地図から外れています。
3. **本番の env が読めない**: 名簿の既定 off の行が本番で出ています（OVERDUE_NUDGE_RULE_LINE）。rollout_overrides だけでは本番の段が分かりません。env の名前と値の一覧（値は on/off だけ）を、統括役が読める所に置く必要があります。
4. **AIX のボタンの名前の正本が3つ**: aix-taxonomy・aix-pickers・aix-catalog（§4）。


## 3. 場面ごとに判断に効いている土台（本番7日・scene_key）

- 全部の番に入る印（route_brief・core_promise・core_ledger・send_combo・conductor_todos）は、差が測れないので外しました。
- 「あり」は印のある番の一致、「なし」は同じ場面で印の無い番の一致です。番が5未満の印は外しました。

| 場面（scene_key） | 番 | 場面の一致 | 届いて差が出ている土台（印 番：あり／なし） |
|---|---|---|---|
| 質問（question） | 38 | 0.86（30/35） | 上: unanswered 11：10/10／0.80・chain_insight 6：6/6／0.83<br>下: check_order_guide 17：10/15／1.00・deal_flow_intake 21：14/19／1.00・brief_read_extra 9：3/6／0.93・answerable_direct_fired 7：3/6／0.93・deep_recheck_due 8：1/6／1.00 |
| 条件提示（conditions） | 36 | 0.64（23/36） | 上: now_fulfillable 33：22/33／0.33・unanswered 11：10/11／0.52・core_aix_history 17：14/17／0.47<br>下: station_ours_split 6：0/6／0.77・check_now_possible 13：4/13／0.83・check_order_guide 16：7/16／0.80・core_sent_props 28：16/28／0.88・deal_flow_intake 18：9/18／0.78・chain_insight 10：4/10／0.73 |
| 見積書（cost） | 68 | 0.34（23/68） | 上: deal_flow_intake 24：13/24／0.23・topic_state 9：7/9／0.27<br>下: deep_recheck_due 44：3/44／0.83・date_wish_s3_fired 21：0/21／0.49・check_now_possible 46：12/46／0.50・check_order_guide 39：9/39／0.48・branch_split 12：2/12／0.38・company_fact:*（1〜2会話に偏り）10〜11：0〜1／0.4 |
| 内覧の誘い（viewing） | 32 | 0.41（12/29） | 上: deal_flow_intake 21：10/19／0.20・topic_state 5：4/5／0.33<br>下: check_now_possible 17：2/16／0.77・check_order_guide 14：2/11／0.56・brief_read_extra 13：2/10／0.53・search_mode_area_reading 13：2/12／0.59・unanswered 12：3/11／0.50・company_fact:room_photo 7：0/6／0.52 |
| 短い了承・お礼（ack） | 52 | 0.74（37/50） | 上: check_tag_line 9：8/8／0.69・overdue_nudge_rule 9：8/8／0.69・ack_pickup_search_now 7：6/7／0.72<br>下: check_order_guide 35：22/33／0.88・unanswered 25：15/24／0.85・tiers_keep_pickup_aix 14：7/14／0.83・ack_confirm 31：21/30／0.80・d1103_n15 10：5/9／0.78・estimate_keep_alt 7：3/7／0.79 |
| 物件確認（property_share） | 26 | 0.50（13/26） | 下: core_estimate_records 19：7/19／0.86・core_aix_history 19：7/19／0.86・check_now_possible 18：8/18／0.63・check_order_guide 9：4/9／0.53 |

**場面をまたいで見える事（私の要約）**

- **deal_flow_intake**（成約データの1行・入口・all）は、見積書と内覧の誘いで「あり」が上です（0.54 対 0.23・0.53 対 0.20）。質問と条件提示では下です。場面で効き方が逆なので、場面で絞る値打ちがあります（未確認）。
- **check_order_guide**（確認の順・P0 7d6fe3eb の道）と **check_now_possible** は、6場面のうち5場面で「あり」が下です。難しい番に付く偏りの可能性が高いですが、2本とも all のまま差の確かめが無いので、影の比べの対象の先頭に置く案です。
- **ack_confirm**（了承の材料・C1）は、お礼の場面で「あり」0.70 対「なし」0.80 です。

## 4. AIX のボタンとピッカーの地図（竹内さんの決め KB ab62e2cd・12/16 夜）

竹内さんの言葉:「AIX確認した（条件・交渉）の管理会社に確認したのピッカーとなる ここのAIX確認したと物件確認したは違うのでそこちゃんと把握する ちゃんとAIXのボタンのこと把握する」

### 4-1. 画面のボタンとコードの型（正本の場所）

- 画面のボタン名: `app/lib/aix-taxonomy.ts` の AIX_BUTTON_LABELS（:64〜）と AIX_BUTTON_TAXONOMY（:18〜）。
- ピッカー: `app/lib/aix-pickers.ts` の AIX_PICKERS（:103〜）。
- 中身・使う時・線: `app/lib/aix-catalog.ts` の AIX_CATALOG（75行）。ブレインには catalogBlockForBrain（:460）で渡します。
- 辞書（前提・手本）: `app/lib/aix-dictionary.ts`（AIX_DICTIONARY_LINE・env off）。

**大事な構造**: 画面の【物件確認した（募集状況）】【確認した（条件・交渉）】【物件について】の3つのボタンは、API では1つの型 `property_check_result` です。どれかは check_pattern（と check_who）で分かれます（aix-taxonomy.ts:1-11 のコメント）。ブレインが check_pattern を出さないと、3つのボタンの区別がつきません。

- 本番30日でブレインが property_check_result を出した番の check_pattern（brain_decision_logs.suggested_check_pattern）:
  - 無し 137番
  - 物件確認した系 11番（interior_photo 9・room_vacancies 2）
  - 確認した系 21番（mgmt_guarantor 7・mgmt_initial_cost 3・mgmt_contract_terms 3・mgmt_lifeline 2・mgmt_equipment 2・mgmt_parking 2・mgmt_company 1・mgmt_move_in 1・vacate_date 1）
- **8割はどちらのボタンか決めていません**。check_pattern を出す口は BRAIN_CHECK_PATTERN（env 既定 on・brain-check-pattern.ts:21）で、口は開いています。

### 4-2. ボタンごとの表

| ボタン（画面） | 型／ピッカー | 中身（スタッフだけが知る事） | 使う時（catalog の when） | ブレインの呼び名（コードの出現数） | 取り違えの恐れ |
|---|---|---|---|---|---|
| **物件確認した（募集状況）** | property_check_result／check_pattern: available・unavailable・alternative・exclusive・move_in_date・interior_photo・other_room_check | 管理会社に確認した募集中・終了・別の部屋・専任・入居可能日（退去日から計算）・室内写真 | 確認の約束の後に結果が出た／室内写真を頼まれ手元にある | 「AIX【物件確認した】」258・「【物件確認した】」58・「AIX【物件確認した（募集状況）】」19 | **大**: 型の名前 property_check_result の画面の名前（AIX_BUTTON_LABELS:67）がこのボタンだけを指す。ブレインが「管理会社に確かめた結果」を全部ここに入れる（KB ab62e2cd の実例: 従業員は7番とも文で返していた） |
| **確認した（条件・交渉）** | property_check_result／check_who: **mgmt＝管理会社に確認した**・daihyo＝代表に確認した・owner＝オーナーに確認した・nearby_parking＝近隣の月極駐車場を確認した（aix-pickers.ts:110-115）／check_pattern: mgmt_* 18種＋vacate_date・nearby_parking・owner_other | 管理会社・代表・オーナーに聞いた条件（保証会社・初期費用の交渉・駐車場・ペット・設備・入居日・退去日・代理契約・二人入居・入居者の条件・ライフライン・審査・申込状況・契約の条件・家賃交渉・周辺・管理会社の名前・お部屋止め・床の色） | 確認の約束の後に管理会社などの答えが出た | 「AIX【確認した】」38・「AIX【確認した→入居可能日】」15・「AIX【確認した→設備】」2 | **大**: ①コード（PROPERTY_CHECK_RESULT_LABEL:53・aix-pickers.ts:106）が【物件確認した】と1つの名前で束ねる ②判断の手本 brain-judge-examples-data.ts に「AIX【物件確認した／mgmt_move_in】」が3か所（mgmt_move_in はこのボタンのピッカー） ③mgmt_availability（募集状況について）は【物件確認した】の 物件あった／なかった と中身が同じ（catalog の lines） |
| **物件について** | property_check_result／check_pattern: room_vacancies・sent_equipment | 建物の募集中の号室・送った物件の中で設備がある部屋（12/08 KB 379f3ca0） | 建物の何部屋が空いているか／送った物件の設備 | 決まった呼び名なし（未確認） | 中: **catalog に sent_equipment の行が無い**（aix-pickers.ts:100 にはある）＝ブレインの一覧に出ていない（AIX_CATALOG の75行を出して確かめた。ブレインが別の道で知っているかは未確認） |
| 確認します | acknowledge_check／ack_preset: daihyo_initial_cost・kanri_boshu | 代表に初期費用の更なる割引を確認する約束 | 御見積書の後の「更に安く」 | 判断の手本に「AIX【確認した（acknowledge_check）】」2か所 | **中**: 「確認した」と「確認します」の取り違え。手本の名前が画面と違う |
| 物件ピックアップした | property_send／send_mode: normal・new_arrival・widen・alternative | スタッフが探して選んだ物件 | 初回・新着・条件広げ・代わり | AIX【物件ピックアップした】 | 小（物件オススメとの線は catalog にある） |
| 物件オススメ | property_recommendation／pickup_type 6種 | 1件と推しどころ | 束の直後・新着1件・代わり ほか | AIX【物件オススメ】 | 小 |
| 全力サポート | zenryoku_support | 探したが今は無い結果 | 送れる物件が無い時 | — | 中: 【物件ピックアップした】の約束の返信との線は catalog にある |
| 見積書送る | estimate_sheet／estimate_count | 御見積書の金額 | 初期費用・見積の質問 | — | 中: 管理会社との初期費用の**交渉**の結果は【確認した（条件・交渉）】→初期費用について |
| 初期費用について／初期費用を説明 | cost_breakdown／cost_explain | 見積の内訳／AD と還元 | 中身の質問／安さを不審に | — | 小 |
| 保証会社について | guarantor_info | 物件ごとの保証会社 | 保証会社そのものの質問 | — | 中: 審査の条件は【確認した（条件・交渉）】→保証会社について（審査面）（mgmt_guarantor）と線が近い |
| 内覧日調整／待ち合わせ／挨拶 | viewing_invite／meeting_place／greeting_viewing | 空き日時・場所・内覧の後の事 | 内覧の段ごと | — | 小 |
| 申込へ！ | application_push／app_sub_mode 4種 | 手続き | 申込の段 | — | 小 |
| 条件ヒアリング／追客する／電話 | condition_hearing／followup_revive／phone_* | フォーム・催促・電話 | — | — | 小 |
| 物件を探す | property_search（文なし・人が押す） | — | 拡張で探す | — | — |

### 4-3. 取り違えの元（コードの場所）

1. aix-taxonomy.ts:53 `PROPERTY_CHECK_RESULT_LABEL = "物件確認した／確認した（条件・交渉）"` と :56 の説明文は、2つのボタンを1つの名前で書いています。全部のラベルの表で使う正本です（:8-11 のコメント）。
2. aix-taxonomy.ts:67 `property_check_result: "物件確認した（募集状況）"` は、型の名前を1つのボタンに当てています。ブレインが型だけ出した番は、全部【物件確認した】と読まれます。
3. brain-judge-examples-data.ts（判断の手本）に、名前の食い違いがあります。
   - 「AIX【物件確認した／mgmt_move_in】」が3か所（会話 c024b7b9 ほか）。
   - 「AIX【確認した（acknowledge_check）】」が2か所（会話 37677382 ほか）。
4. aix-catalog に sent_equipment（物件について→設備について）の行がありません（AIX_CATALOG を出して確かめた）。

### 4-4. 使い所が分からない所（推測で埋めない・竹内さんへの問いは §6）

- 「管理会社に確認した」ピッカーの中で、どの check_pattern を選ぶかは決まっています（18種）。ただし、お客様の短い質問（例: 安心コールは必須？・敷礼0の募集は？）が18種のどれにも当たらない時に何を選ぶかは、コードに書いてありません。
- mgmt_availability（確認した→募集状況について）と available／unavailable（物件確認した→物件あった／なかった）の使い分けは、catalog に「確認した（条件・交渉）側から送る時」とだけあります。どういう番でこちらから送るのかは未確認です。
- 入居日の2つ（物件確認した→入居日確認した と 確認した→入居日について）は catalog に線があります。ただし「管理会社に聞いたが資料にも退去日がある」番はどちらか、未確認です。


## 5. 全部の行（受け持ち表 147行・土台ごと）

列の意味:

- 読み方: コードを開いて確かめた読み方です。
- 本番の段: rollout_overrides、無ければ名簿の既定です。env の物は本番 env 未確認です。
- 7日: 12/09〜12/16 の340番の digest.mtk です。
- コードの場所: 1つ目がスイッチを読む行、2つ目が印を書く行です。
- 竹内さんの決め: コードのコメントの KB と、名前で引けた P0/P1 の KB です。「名前で結ぶ KB 無し」は、決めの元が KB で引けないという意味です。決めが無いという意味ではありません。

#### 土台 l.dealflow 成約データの流れ（申込までの実際の道）（1行）

| # | 部品の鍵 | 何を持つか | スイッチ | 読み方（コードで確かめた） | 本番の段 | 本番7日の番／会話 | コードの場所（読む所・印を書く所） | 竹内さんの決め・台帳 |
|---|---|---|---|---|---|---|---|---|
| 1 | deal_flow_intake | 成約データの1行・入口 | CONDUCTOR_DEAL_FLOW_LINE | 段（全体・stagedOnGlobal） | all | 186番/37会話 | app/lib/deal-flow-line.ts:31<br>app/lib/brain-core.ts:4475 | 名前で結ぶ KB 無し #728 |

#### 土台 l.intake_reach 統括の入口がブレインに届く（2行）

| # | 部品の鍵 | 何を持つか | スイッチ | 読み方（コードで確かめた） | 本番の段 | 本番7日の番／会話 | コードの場所（読む所・印を書く所） | 竹内さんの決め・台帳 |
|---|---|---|---|---|---|---|---|---|
| 2 | intake_staff_refresh | 入口の読みにスタッフの手の後を足す | CONDUCTOR_INTAKE_STAFF_REFRESH | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/conductor-our-side.ts:173<br>app/lib/brain-core.ts:4476 | 6d457f12 |
| 3 | material_parallel | 材料の読みを並べる | BRAIN_MATERIAL_PARALLEL | 段（rollout.stageOnNow・既定 off） | off（名簿の既定） | 0（届いていない） | app/lib/brain-core.ts:5132 | 名前で結ぶ KB 無し |

#### 土台 n.appeal 訴求（10行）

| # | 部品の鍵 | 何を持つか | スイッチ | 読み方（コードで確かめた） | 本番の段 | 本番7日の番／会話 | コードの場所（読む所・印を書く所） | 竹内さんの決め・台帳 |
|---|---|---|---|---|---|---|---|---|
| 4 | aix_dictionary | AIX の辞書 | AIX_DICTIONARY_LINE | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/aix-dictionary.ts:14<br>app/lib/brain-core.ts:4915 | 名前で結ぶ KB 無し #1366 |
| 5 | pickup_why | 物件を選んだ理由 | PICKUP_WHY_TO_BRAIN | 段 | all | 3番/2会話 | app/lib/pickup-why-line.ts:18<br>app/lib/brain-core.ts:4190 | 名前で結ぶ KB 無し #511 #870 |
| 6 | aix_usage_context | 同じ状況の竹内さんの一手 | AIX_USAGE_CONTEXT_LINE | 段 | off（名簿の既定） | 0（届いていない） | app/lib/aix-usage-context-server.ts:10<br>app/lib/brain-core.ts:4045 | 名前で結ぶ KB 無し #688 #882 |
| 7 | aix_catalog_learned | ブレインの一覧のピッカーの行に学んだ1行を添えた番 | AIX_CATALOG_LEARNED | 段（全体・stagedOnGlobal） | off（名簿の既定） | 0（届いていない） | app/lib/aix-catalog.ts:425<br>app/lib/brain-core.ts:4053 | 名前で結ぶ KB 無し #367 #36 |
| 8 | aix_link_intake | 入口の統括に AIX の連携の地図の1行を渡した番 | AIX_LINK_TO_INTAKE | 段 | off（名簿の既定） | 0（届いていない） | app/lib/aix-link-intake.ts:8<br>app/lib/brain-core.ts:4479 | 名前で結ぶ KB 無し |
| 9 | aix_desk_review | AIX の統括の見直し | AIX_DESK_REVIEW_REPLY | 段 | all | 22番/11会話 | app/lib/aix-commander.ts:150<br>app/lib/brain-core.ts:7684 | 名前で結ぶ KB 無し |
| 10 | uptake_desk | 受け取られ方を AIX の統括へ | UPTAKE_TO_AIX_DESK | 段 | off（名簿の既定） | 0（届いていない） | app/lib/uptake-desk.ts:12<br>app/lib/brain-core.ts:7655 | 名前で結ぶ KB 無し |
| 11 | pickup_why_pending | PICKUP_WHY_PENDING_MATCH | PICKUP_WHY_PENDING_MATCH | 段 | all | 1番/1会話 | app/lib/pickup-link-stages.ts:24<br>app/lib/brain-core.ts:4170 | 名前で結ぶ KB 無し #791 |
| 12 | pickup_why_sip | SIP_JUDGE | SIP_JUDGE | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認）（12/12 に1番出ている＝その時 on だった可能性・未確認） | 1番/1会話 | app/lib/sip-judge.ts:14<br>app/lib/brain-core.ts:4193 | 名前で結ぶ KB 無し |
| 13 | relation_effect | 関係の数・打った手と効き | RELATION_EFFECT_LINE | 段（relation-wire.ts の表） | yuma | 0（届いていない） | app/lib/relation-wire.ts:25 | 名前で結ぶ KB 無し |

#### 土台 n.asks 要件（33行）

| # | 部品の鍵 | 何を持つか | スイッチ | 読み方（コードで確かめた） | 本番の段 | 本番7日の番／会話 | コードの場所（読む所・印を書く所） | 竹内さんの決め・台帳 |
|---|---|---|---|---|---|---|---|---|
| 14 | prorated_rent_line | 日割の家賃の1行 | PRORATED_RENT_LINE | 段 | all | 0（届いていない） | app/lib/prorated-rent-server.ts:17<br>app/lib/brain-core.ts:4050 | 955299ea #882 |
| 15 | answerable_direct_fired | BRAIN_DEMOTE_ANSWERABLE_DIRECT | BRAIN_DEMOTE_ANSWERABLE_DIRECT | 段 | all | 31番/12会話 | app/lib/override-demote.ts:66<br>app/lib/brain-core.ts:6747 | 31314d83 5c170a5c #870 #821 |
| 16 | demote_answerable_direct | BRAIN_DEMOTE_ANSWERABLE_DIRECT（決め打ちを下げた番） | BRAIN_DEMOTE_ANSWERABLE_DIRECT | 段 | all | 8番/4会話 | app/lib/override-demote.ts:66<br>app/lib/brain-core.ts:6752 | 31314d83 5c170a5c #870 #821 |
| 17 | contract_all_sent | CONTRACT_TERMS_ALL_SENT | CONTRACT_TERMS_ALL_SENT | 段 | off（名簿の既定） | 0（届いていない） | app/lib/contract-terms-answer-server.ts:167<br>app/lib/brain-core.ts:4063 | 311b379e #882 |
| 18 | contract_screening_guarantor | CONTRACT_TERMS_SCREENING_GUARANTOR | CONTRACT_TERMS_SCREENING_GUARANTOR | 段 | off（名簿の既定） | 0（届いていない） | app/lib/contract-terms-answer-server.ts:125<br>app/lib/brain-core.ts:4052 | 名前で結ぶ KB 無し #882 |
| 19 | equip_wish | EQUIPMENT_WISH_LOOKUP | EQUIPMENT_WISH_LOOKUP | 段 | all | 0（届いていない） | app/lib/equipment-question.ts:118<br>app/lib/brain-core.ts:4070 | 107e2f8b #132 #870 |
| 20 | material_fetch_got | ブレインが無いと書いた材料を取りに行って取れた数 | BRAIN_MATERIAL_FETCH | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/material-fetch.ts:15 | 名前で結ぶ KB 無し #124 |
| 21 | contract_pet_cleaning | 契約条件の網がペット・クリーニング代を受け持った番 | CONTRACT_TERMS_PET_CLEANING | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/contract-terms-question.ts:38<br>app/lib/brain-core.ts:4059 | 名前で結ぶ KB 無し #374 |
| 22 | first_contact_self_send | 初回にお客様が物件を送ると言った番を返信にした | FIRST_CONTACT_SELF_SEND_REPLY | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/first-contact-pickup.ts:104<br>app/lib/brain-core.ts:6947 | 名前で結ぶ KB 無し #248 |
| 23 | screenshot_speaker | スクショの話し手の札を付けた行の数 | BRAIN_SCREENSHOT_SPEAKER | 段（全体・stagedOnGlobal） | off（名簿の既定） | 0（届いていない） | app/lib/chat-screenshot-speaker.ts:91<br>app/lib/brain-core.ts:4061 | 名前で結ぶ KB 無し #468 |
| 24 | brokerage_fee_sumora | スモラの仲介手数料 2,980円の事実が材料に出た番 | COMPANY_FACT_BROKERAGE_FEE | 段（company-facts-staged の名簿→cfStaged） | all | 0（届いていない） | app/lib/brain-core.ts:4057 | 89182cde |
| 25 | brokerage_fee_ieyasu_giga | イエヤス・ギガの仲介手数料（基本 0円・AD が出ない物件は手数料あり）の事実が材料に出た番 | COMPANY_FACT_BROKERAGE_FEE | 段（company-facts-staged の名簿→cfStaged） | all | 0（届いていない） | app/lib/brain-core.ts:4057 | 89182cde |
| 26 | switch_from_other_agency | 他社で申込中の乗り換えの事実が材料に出た番 | COMPANY_FACT_SWITCH_AGENCY | 段（company-facts-staged の名簿→cfStaged） | all | 0（届いていない） | app/lib/brain-core.ts:4057 | 名前で結ぶ KB 無し |
| 27 | company_fact_check_direct | 二人入居・ライフラインの事実を 資料にあれば即答・無ければ AIX 直接 の文で渡した番 | COMPANY_FACT_CHECK_DIRECT | 段 | all | 0（届いていない） | app/lib/company-facts.ts:249<br>app/lib/brain-core.ts:4057 | 名前で結ぶ KB 無し |
| 28 | current_property_name_repair | 今の番の物件名の読み違いを台帳の表記に寄せた番 | CURRENT_PROPERTY_NAME_REPAIR | 段 | yuma | 0（届いていない） | app/lib/current-property-name-repair.ts:13 | 名前で結ぶ KB 無し |
| 29 | estimate_multi_props | 複数の物件の見積を頼まれた番に頼まれたまとまりを今の番の物件の先頭に並べた番 | ESTIMATE_MULTI_PROPS | 段 | all | 5番/4会話 | app/lib/estimate-multi-props.ts:13 | ffd6a7c2 |
| 30 | company_fact_proactive | 先回りの会社の事実 | COMPANY_FACT_PROACTIVE | 段 | off（名簿の既定） | 0（届いていない） | app/lib/company-fact-proactive.ts:17<br>app/lib/brain-core.ts:4054 | 名前で結ぶ KB 無し |
| 31 | equip_install_only | 設置可の書き方だけの設備を言い分ける | EQUIP_INSTALL_ONLY_SPLIT | 段 | pct:50 | 0（届いていない） | app/lib/listing-equipment-loose.ts:168<br>app/lib/brain-core.ts:4066 | 名前で結ぶ KB 無し #479 |
| 32 | equip_text_loose | 資料の設備欄の言い換えを読む | EQUIP_TEXT_LOOSE | 段 | yuma | 0（届いていない） | app/lib/listing-equipment-loose.ts:17<br>app/lib/brain-core.ts:4067 | ecc7507c #479 |
| 33 | move_in_general | MOVE_IN_GENERAL_QUESTION_LINE | MOVE_IN_GENERAL_QUESTION_LINE | 段 | all | 0（届いていない） | app/lib/move-in-general-question.ts:21<br>app/lib/brain-core.ts:4051 | a9f6477a #876 |
| 34 | move_in_line | MOVE_IN_LINE | MOVE_IN_LINE | 段 | all | 174番/24会話 | app/lib/move-in-line.ts:13<br>app/lib/brain-core.ts:4038 | 名前で結ぶ KB 無し #808 |
| 35 | move_in_past_line | MOVE_IN_PAST_LINE | MOVE_IN_PAST_LINE | 段 | off（名簿の既定） | 0（届いていない） | app/lib/move-in-line.ts:46 | 名前で結ぶ KB 無し |
| 36 | pickup_fit_now | PICKUP_FIT_NOW_LINE | PICKUP_FIT_NOW_LINE | 段 | off（名簿の既定） | 0（届いていない） | app/lib/pickup-fit-now.ts:12<br>app/lib/brain-core.ts:4011 | 名前で結ぶ KB 無し #821 |
| 37 | residential_only | COMPANY_FACT_RESIDENTIAL_ONLY | COMPANY_FACT_RESIDENTIAL_ONLY | 段（company-facts-staged の名簿→cfStaged） | all | 0（届いていない） | app/lib/brain-core.ts:4065 | e2c104bf #881 |
| 38 | where_agency | COMPANY_FACT_WHERE_AGENCY（どこの不動産に行けば・どこで申込すればの網） | COMPANY_FACT_WHERE_AGENCY | 段（company-facts-staged の名簿→cfStaged） | all | 1番/1会話 | app/lib/brain-core.ts:4057 | ffd6a7c2 |
| 39 | viewing_area | COMPANY_FACT_VIEWING_AREA（会社の事実 内覧の対象エリア） | COMPANY_FACT_VIEWING_AREA | 段（company-facts-staged の名簿→cfStaged） | all | 0（届いていない） | app/lib/brain-core.ts:4057 | a70e61e9 ffd6a7c2 |
| 40 | screening_no_rewrite_turn | TWO_STAGE_SCREENING_NO_REWRITE | TWO_STAGE_SCREENING_NO_REWRITE | 段 | off（名簿の既定） | 0（届いていない） | app/lib/two-stage.ts:99<br>app/lib/brain-core.ts:5125 | 名前で結ぶ KB 無し #98 |
| 41 | screening_signal_brain_first | SCREENING_SIGNAL_BRAIN_FIRST | SCREENING_SIGNAL_BRAIN_FIRST | 段 | off（名簿の既定） | 0（届いていない） | app/lib/screening-signal-brain-first.ts:14<br>app/lib/brain-core.ts:5750 | 名前で結ぶ KB 無し #169 #870 |
| 42 | unanswered | UNANSWERED_ASKS_LINE | UNANSWERED_ASKS_LINE | 段（全体・stagedOnGlobal） | all | 83番/23会話 | app/lib/unanswered-asks.ts:15<br>app/lib/brain-core.ts:4265 | 名前で結ぶ KB 無し #814 |
| 43 | area_plan_line | エリアの1行 | AREA_PLAN_LINE | 段（全体・stagedOnGlobal） | off（名簿の既定） | 0（届いていない） | app/lib/area-plan-line.ts:17 | 名前で結ぶ KB 無し |
| 44 | asks_map | お客様の頼み事の地図（scripts/audit-asks-map.ts・晩の数え・材料にはまだ渡さない） | （スイッチなし） | スイッチなし | スイッチなし | 印なし | 未確認 | 名前で結ぶ KB 無し |
| 45 | d1103_n20 | 保証会社の言い方の1行 | BRAIN_GUARANTOR_WORDING | 段 | off（名簿の既定） | 0（届いていない） | app/lib/decisions-1103.ts:20<br>app/lib/brain-core.ts:4363 | b250ded1 |
| 46 | payment_transfer_first | 会社の事実・お振込での一括が基本 | COMPANY_FACT_PAYMENT_TRANSFER_FIRST | 段 | all | 18番/2会話 | app/lib/company-facts.ts:233<br>app/lib/brain-core.ts:4033 | 380bc8eb |

#### 土台 n.chrono 時系列（5行）

| # | 部品の鍵 | 何を持つか | スイッチ | 読み方（コードで確かめた） | 本番の段 | 本番7日の番／会話 | コードの場所（読む所・印を書く所） | 竹内さんの決め・台帳 |
|---|---|---|---|---|---|---|---|---|
| 47 | msg_window_units | BRAIN_MSG_WINDOW_UNITS | BRAIN_MSG_WINDOW_UNITS | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/brain-msg-window.ts:26<br>app/lib/brain-core.ts:4034 | 名前で結ぶ KB 無し |
| 48 | silent_since_ours | SILENT_SINCE_OURS_LINE | SILENT_SINCE_OURS_LINE | 段 | off（名簿の既定） | 0（届いていない） | app/lib/silent-since-ours.ts:11<br>app/lib/brain-core.ts:4275 | 名前で結ぶ KB 無し #805 |
| 49 | fresh_stable_order | 材料の並びを鮮度で安定させる | BRAIN_FRESH_STABLE_ORDER | 段 | off（名簿の既定） | 0（届いていない） | app/lib/brain-fresh-order.ts:11<br>app/lib/brain-core.ts:5273 | 名前で結ぶ KB 無し |
| 50 | sent_confirmed | 送った事を確かめた1行 | SENT_CONFIRMED_NOTE | 段（全体・stagedOnGlobal） | off（名簿の既定） | 0（届いていない） | app/lib/sent-confirmed.ts:14<br>app/lib/brain-core.ts:4021 | 58dbef05 |
| 51 | timeline_wide | 時系列の窓を広げる | SITUATION_TIMELINE_WIDE | 段 | off（名簿の既定） | 0（届いていない） | app/lib/situation-timeline.ts:30<br>app/lib/brain-core.ts:4535 | 名前で結ぶ KB 無し #578 |

#### 土台 n.closing 決めに行く（3行）

| # | 部品の鍵 | 何を持つか | スイッチ | 読み方（コードで確かめた） | 本番の段 | 本番7日の番／会話 | コードの場所（読む所・印を書く所） | 竹内さんの決め・台帳 |
|---|---|---|---|---|---|---|---|---|
| 52 | deal_flow_pre_apply | 成約データの1行 | DEAL_FLOW_PRE_APPLY_LINE | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/deal-flow-line.ts:32<br>app/lib/brain-core.ts:4920 | 名前で結ぶ KB 無し |
| 53 | intake_estimate | 入口の見積の1行 | CONDUCTOR_INTAKE_ESTIMATE | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/estimate-records-block.ts:77<br>app/lib/brain-core.ts:4474 | 名前で結ぶ KB 無し |
| 54 | vacate_viewing_hold | VACATE_VIEWING_HOLD_FIRST | VACATE_VIEWING_HOLD_FIRST | 段 | all | 0（届いていない） | app/lib/week-scene-materials.ts:14<br>app/lib/brain-core.ts:4110 | 名前で結ぶ KB 無し #830 |

#### 土台 n.feeling 気持ち（3行）

| # | 部品の鍵 | 何を持つか | スイッチ | 読み方（コードで確かめた） | 本番の段 | 本番7日の番／会話 | コードの場所（読む所・印を書く所） | 竹内さんの決め・台帳 |
|---|---|---|---|---|---|---|---|---|
| 55 | mindset_station | 地図が気持ちを読む1行 | ROUTE_MINDSET_LINE | 段（全体・stagedOnGlobal） | all | 36番/16会話 | app/lib/mindset-station-move.ts:11<br>app/lib/brain-core.ts:4925 | 名前で結ぶ KB 無し #795 |
| 56 | mindset_fresh | 気持ちの読み直し | MINDSET_FRESH_READ | 段 | off（名簿の既定） | 0（届いていない） | app/lib/mindset-fresh-read.ts:28<br>app/lib/brain-core.ts:4058 | 名前で結ぶ KB 無し |
| 57 | pass_wide | お見送りの反応を広く拾う | REACTION_PASS_WIDE | 段（reply-context.ts:751 で名前を変数に） | all | 0（届いていない） | app/lib/brain-core.ts:4026 | f86ec2de |

#### 土台 n.flex 臨機応変（12行）

| # | 部品の鍵 | 何を持つか | スイッチ | 読み方（コードで確かめた） | 本番の段 | 本番7日の番／会話 | コードの場所（読む所・印を書く所） | 竹内さんの決め・台帳 |
|---|---|---|---|---|---|---|---|---|
| 58 | material_miss_note | 読めなかった材料の1行 | BRAIN_MATERIAL_MISS_NOTE | 段（全体・stagedOnGlobal） | all | 0（届いていない） | app/lib/brain-material-miss.ts:14<br>app/lib/brain-core.ts:4017 | f181f5c3 #209 |
| 59 | search_choice_two_mode | 探した結果の2択の分け | SEARCH_CHOICE_TWO_MODE_SPLIT | 段（rollout.stageOnNow・既定 off） | off（名簿の既定） | 0（届いていない） | app/lib/brain-core.ts:7576 | 名前で結ぶ KB 無し |
| 60 | check_order_guide | CHECK_ORDER_GUIDE | CHECK_ORDER_GUIDE | 段 | all | 155番/27会話 | app/lib/check-order-guide.ts:19<br>app/lib/brain-core.ts:4249 | 7d6fe3eb 7d6fe3eb(P0) #151 #870 |
| 61 | date_wish_s3_fired | BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3 | BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3 | 段 | off（名簿の既定）（印 date_wish_s3_fired はスイッチと別に信号が動いた番に付く記録） | 23番/3会話 | app/lib/override-demote.ts:67<br>app/lib/brain-core.ts:5755 | 5c170a5c #870 #821 |
| 62 | demote_date_wish_s3 | BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3（決め打ちを下げた番） | BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3 | 段 | off（名簿の既定）（印 date_wish_s3_fired はスイッチと別に信号が動いた番に付く記録） | 0（届いていない） | app/lib/override-demote.ts:67<br>app/lib/brain-core.ts:5756 | 5c170a5c #870 #821 |
| 63 | focus_guard | 触れない話題の決まりが入口の統括の指示文に入った番 | CONDUCTOR_FOCUS_GUARD | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/conductor-focus.ts:414<br>app/lib/brain-core.ts:4441 | 名前で結ぶ KB 無し #73 |
| 64 | fast_slow | 速く（1）・じっくり（2）に分けた番 | BRAIN_FAST_SLOW | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/brain-fast-slow.ts:33<br>app/lib/brain-core.ts:5465 | 名前で結ぶ KB 無し #254 |
| 65 | fresh_volatile_last | 今回の層の材料を変わりにくい物と毎回変わる物に分けた番 | BRAIN_FRESH_VOLATILE_LAST | 段 | off（名簿の既定） | 0（届いていない） | app/lib/brain-fresh-volatile.ts:15 | 名前で結ぶ KB 無し |
| 66 | focus_brain_wide | 入口の統括の重点の1行を広げた場面でブレインに渡した番 | CONDUCTOR_FOCUS_TO_BRAIN_WIDE | 段 | off（名簿の既定） | 0（届いていない） | app/lib/conductor-focus.ts:56<br>app/lib/brain-core.ts:4505 | 名前で結ぶ KB 無し |
| 67 | focus_ack_keep | 了承だけの番で確認の約束が開いている時の重点を promise_keep に読み直した番 | CONDUCTOR_ACK_KEEP_FOCUS | 段 | off（名簿の既定） | 0（届いていない） | app/lib/conductor-focus.ts:67<br>app/lib/brain-core.ts:4502 | 名前で結ぶ KB 無し |
| 68 | kb_situation | 設計知見を状況で選ぶ | BRAIN_PRIORITY_KB_SITUATION | 段 | off（名簿の既定） | 0（届いていない） | app/lib/brain-kb-situation.ts:20<br>app/lib/brain-core.ts:5240 | 名前で結ぶ KB 無し #902 #888 |
| 69 | rag_examples | お手本を RAG の行に差し替える | BRAIN_RAG_EXAMPLES | 段 | off（名簿の既定） | 0（届いていない） | app/lib/brain-rag-state-filter.ts:35<br>app/lib/brain-core.ts:4010 | 名前で結ぶ KB 無し |

#### 土台 n.lessons 統括の学び（1行）

| # | 部品の鍵 | 何を持つか | スイッチ | 読み方（コードで確かめた） | 本番の段 | 本番7日の番／会話 | コードの場所（読む所・印を書く所） | 竹内さんの決め・台帳 |
|---|---|---|---|---|---|---|---|---|
| 70 | owner_book_cards | 竹内さんの考え方の本で引いたカードがブレインの材料に入った番 | BRAIN_OWNER_BOOK | env（既定 off・owner-thinking-book.ts:170） | env 既定 off（本番 env は未確認） | 0（届いていない） | app/lib/brain-core.ts:5261 | 名前で結ぶ KB 無し |

#### 土台 n.link つなぎ（6行）

| # | 部品の鍵 | 何を持つか | スイッチ | 読み方（コードで確かめた） | 本番の段 | 本番7日の番／会話 | コードの場所（読む所・印を書く所） | 竹内さんの決め・台帳 |
|---|---|---|---|---|---|---|---|---|
| 71 | ack_soft_next | お礼の番の柔らかい次の一手の候補 | ACK_SOFT_NEXT | 段（rollout.stageOn・既定 off） | off（名簿の既定） | 0（届いていない） | app/lib/brain-core.ts:4015 | 名前で結ぶ KB 無し #662 #815 |
| 72 | estimate_reaction | 見積の後の反応の型 | BRAIN_ESTIMATE_REACTION | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/estimate-records-block.ts:28<br>app/lib/brain-core.ts:4042 | 名前で結ぶ KB 無し |
| 73 | send_combo | 返信と AIX の組を記録した番 | SEND_COMBO_TABLE | env（既定 shadow＝記録だけ・send-combo-table.ts:96） | shadow（記録だけ・本番 env は未確認） | 340番/42会話 | app/lib/brain-core.ts:1835 | 9caa48ea #407 |
| 74 | brief_read_extra | 指示書に入った読む口の数 | BRIEF_READ_EXTRA | 段（全体・stagedOnGlobal） | all | 51番/13会話 | app/lib/conductor-brief.ts:140 | 名前で結ぶ KB 無し #674 |
| 75 | aix_desk_recheck | AIX の統括が on で読み直しの口へ回した番 | AIX_DESK_COMMAND | env（既定 off・aix-commander.ts:18） | env 既定 off（本番 env は未確認） | 0（届いていない） | app/lib/brain-core.ts:7665 | 84d91ad7 #332 |
| 76 | message_plan | BRAIN_MESSAGE_PLAN | BRAIN_MESSAGE_PLAN | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/message-plan.ts:20<br>app/lib/brain-core.ts:7848 | 885e25fd |

#### 土台 n.promise 約束（22行）

| # | 部品の鍵 | 何を持つか | スイッチ | 読み方（コードで確かめた） | 本番の段 | 本番7日の番／会話 | コードの場所（読む所・印を書く所） | 竹内さんの決め・台帳 |
|---|---|---|---|---|---|---|---|---|
| 77 | check_promise_flow | 確認の約束の流れ | BRAIN_CHECK_PROMISE_FLOW | 段 | off（名簿の既定） | 0（届いていない） | app/lib/check-promise-flow.ts:32<br>app/lib/brain-core.ts:4037 | 名前で結ぶ KB 無し |
| 78 | pickup_promise_flow | 探す約束の後のお礼 | BRAIN_PICKUP_PROMISE_FLOW | 段 | off（名簿の既定） | 0（届いていない） | app/lib/pickup-promise-flow.ts:13<br>app/lib/brain-core.ts:4047 | 名前で結ぶ KB 無し |
| 79 | now_fulfillable | 今果たせる約束 | SITUATION_NOW_FULFILLABLE | env（既定 on・off で止める） | env 既定 on・off で止める（本番 env は未確認） | 302番/39会話 | app/lib/situation-summary.ts:18<br>app/lib/brain-core.ts:4224 | 名前で結ぶ KB 無し |
| 80 | overdue_call_view | 期日超えの電話・内覧の調整の約束 | PROMISE_CALL_VIEW_FULFIL | 段 | all | 0（届いていない） | app/lib/promise-drop-watch.ts:274<br>app/lib/brain-core.ts:4482 | 名前で結ぶ KB 無し |
| 81 | overdue_check_strict | 期日超えの確認の約束 | PROMISE_CHECK_NO_SENT_CLOSE | 段 | all | 0（届いていない） | app/lib/promise-drop-watch.ts:129<br>app/lib/brain-core.ts:4482 | 名前で結ぶ KB 無し #856 |
| 82 | overdue_pickup_strict | 期日超えの探す約束・確認の結果で閉じない | PROMISE_PICKUP_NO_CHECK_CLOSE | 段 | all | 0（届いていない） | app/lib/promise-drop-watch.ts:133<br>app/lib/brain-core.ts:4482 | 名前で結ぶ KB 無し #78 |
| 83 | estimate_keep_alt | 見積の約束を募集終了で閉じず別のお部屋として残す | PROMISE_ESTIMATE_KEEP_ALT | 段 | all | 14番/7会話 | app/lib/promise-calendar.ts:345<br>app/lib/brain-core.ts:4005 | 79a4695d #69 |
| 84 | ack_confirm | ACK_FORM_BRAIN・ACK_CONFIRM_AIX_PATH | ACK_FORM_BRAIN＋ACK_CONFIRM_AIX_PATH | env（既定 on・off で止める） | env 既定 on・off で止める（本番 env は未確認） | 42番/22会話 | app/lib/repeat-brain-align.ts:188<br>app/lib/brain-core.ts:4080 | 名前で結ぶ KB 無し #662 |
| 85 | conductor_todos | CONDUCTOR_TODOS | CONDUCTOR_TODOS | env（既定 on・off で止める） | env 既定 on・off で止める（本番 env は未確認） | 340番/42会話 | app/lib/conductor-todos.ts:8<br>app/lib/brain-core.ts:7900 | 6f53ace4 184f7f89 |
| 86 | ack_pickup_path | ACK_PICKUP_AIX_PATH | ACK_PICKUP_AIX_PATH | 段 | off（名簿の既定） | 0（届いていない） | app/lib/repeat-brain-align.ts:272<br>app/lib/brain-core.ts:4080 | 名前で結ぶ KB 無し #612 #870 |
| 87 | check_now_possible | CHECK_NOW_POSSIBLE_LINE | CHECK_NOW_POSSIBLE_LINE | 段 | all | 111番/23会話 | app/lib/check-now-possible.ts:15<br>app/lib/brain-core.ts:4237 | 名前で結ぶ KB 無し #821 |
| 88 | check_result_state | 確認の結果の状態の行を足した番 | CHECK_RESULT_STATE | 段（全体・stagedOnGlobal） | off（名簿の既定） | 0（届いていない） | app/lib/check-result-state.ts:20<br>app/lib/brain-core.ts:4060 | 名前で結ぶ KB 無し #615 |
| 89 | ack_form_count_aix | 了承の番の数の1行が材料に入った番 | ACK_FORM_COUNT_WITH_AIX | 段（全体・stagedOnGlobal） | off（名簿の既定） | 0（届いていない） | app/lib/repeat-brain-align.ts:313<br>app/lib/brain-core.ts:4079 | 名前で結ぶ KB 無し #625 |
| 90 | overdue_nudge_rule | 確認の約束の後の催促の番に竹内さんの決めの1行を渡した番 | OVERDUE_NUDGE_RULE_LINE | 段 | off（名簿の既定）だが本番で15番出ている＝本番 env で on と見られる（未確認） | 15番/8会話 | app/lib/overdue-nudge-line.ts:12<br>app/lib/brain-core.ts:4056 | 名前で結ぶ KB 無し #64 |
| 91 | ack_pickup_search_now | 探す約束の後のお礼だけ・条件そろいで【物件ピックアップした】と読んだ番 | ACK_PICKUP_SEARCH_NOW | 段 | all | 7番/7会話 | app/lib/ack-pickup-search-now.ts:14<br>app/lib/brain-core.ts:4014 | 9397fa5a ffd6a7c2 |
| 92 | fulfil_turn | BRAIN_FULFIL_TURN | BRAIN_FULFIL_TURN | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/fulfil-turn.ts:16<br>app/lib/brain-core.ts:4048 | 名前で結ぶ KB 無し |
| 93 | rule6_open | BRAIN_RULE6_OPEN_PROMISE | BRAIN_RULE6_OPEN_PROMISE | 段 | off（名簿の既定） | 0（届いていない） | app/lib/brain-prompt-rules-1112.ts:128<br>app/lib/brain-core.ts:4073 | d9dbb756 |
| 94 | rule6_open_turn | BRAIN_RULE6_OPEN_PROMISE（お礼だけの番） | BRAIN_RULE6_OPEN_PROMISE | 段 | off（名簿の既定） | 0（届いていない） | app/lib/brain-prompt-rules-1112.ts:128<br>app/lib/brain-core.ts:4072 | d9dbb756 |
| 95 | relation_promise | 関係の数・約束 | RELATION_PROMISE_LINE | 段（relation-wire.ts の表） | yuma | 0（届いていない） | app/lib/relation-wire.ts:22 | 名前で結ぶ KB 無し #878 |
| 96 | estimate_decl_wide | 見積の約束の言い方を広く拾う | LEDGER_ESTIMATE_DECL_WIDE | 段（action-ledger.ts:825 で名前を変数に） | all | 0（届いていない） | app/lib/brain-core.ts:4030 | 30deb9fb |
| 97 | overdue_business_days | 期日超えの約束・営業日で数える | PROMISE_DUE_BUSINESS_DAYS | 段 | off（名簿の既定） | 0（届いていない） | app/lib/promise-deadline.ts:29<br>app/lib/brain-core.ts:4482 | 名前で結ぶ KB 無し |
| 98 | overdue_week_words | 期日超えの約束・週末まで／来週中の期限 | PROMISE_DUE_WEEK_WORDS | 段 | off（名簿の既定） | 0（届いていない） | app/lib/promise-due.ts:35<br>app/lib/brain-core.ts:4482 | 名前で結ぶ KB 無し #952 |

#### 土台 n.trust 信頼（7行）

| # | 部品の鍵 | 何を持つか | スイッチ | 読み方（コードで確かめた） | 本番の段 | 本番7日の番／会話 | コードの場所（読む所・印を書く所） | 竹内さんの決め・台帳 |
|---|---|---|---|---|---|---|---|---|
| 99 | customer_karte | お客様のカルテ | CUSTOMER_KARTE | 段 | off（名簿の既定） | 0（届いていない） | app/lib/customer-karte.ts:16<br>app/lib/brain-core.ts:4043 | 名前で結ぶ KB 無し #806 |
| 100 | opener_schema | ブレインが書き出しの欄に答えた番 | BRAIN_OPENER_SCHEMA | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/brain-core.ts:1590<br>app/lib/brain-core.ts:7761 | 名前で結ぶ KB 無し #133 |
| 101 | exchange | CONDUCTOR_EXCHANGE_LEDGER_BRAIN | CONDUCTOR_EXCHANGE_LEDGER_BRAIN | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/exchange-ledger.ts:20<br>app/lib/brain-core.ts:4074 | 名前で結ぶ KB 無し |
| 102 | exchange_intake | CONDUCTOR_EXCHANGE_LEDGER | CONDUCTOR_EXCHANGE_LEDGER | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/exchange-ledger.ts:19<br>app/lib/brain-core.ts:4480 | 6d457f12 |
| 103 | our_parts_wide | OUR_PARTS_PROMISE_WIDE | OUR_PARTS_PROMISE_WIDE | 段（全体・stagedOnGlobal） | all | 10番/1会話 | app/lib/our-part-types.ts:91<br>app/lib/brain-core.ts:5312 | 名前で結ぶ KB 無し |
| 104 | relation_reply_speed | 関係の数・返事の速さ | RELATION_REPLY_SPEED_LINE | 段（relation-wire.ts の表） | yuma | 0（届いていない） | app/lib/relation-wire.ts:23 | 名前で結ぶ KB 無し |
| 105 | relation_deep | 関係の数・深い質問＋催促 | RELATION_DEEP_LINE | 段（relation-wire.ts の表） | yuma | 0（届いていない） | app/lib/relation-wire.ts:24 | 名前で結ぶ KB 無し |

#### 土台 route.now 今どこ（18行）

| # | 部品の鍵 | 何を持つか | スイッチ | 読み方（コードで確かめた） | 本番の段 | 本番7日の番／会話 | コードの場所（読む所・印を書く所） | 竹内さんの決め・台帳 |
|---|---|---|---|---|---|---|---|---|
| 106 | station_state | 駅の今の状態 | STATION_STATE_LINE | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/route-station-state.ts:35<br>app/lib/brain-core.ts:4856 | 名前で結ぶ KB 無し |
| 107 | aix_state_card | AIX の札 | AIX_STATE_CARD | env（既定 shadow＝記録だけ・aix-state-card.ts:46） | shadow（記録だけ・本番 env は未確認） | 0（届いていない） | app/lib/brain-core.ts:4036 | 名前で結ぶ KB 無し |
| 108 | topic_state | CONDUCTOR_TOPIC_STATE | CONDUCTOR_TOPIC_STATE | env（既定 on・off で止める） | env 既定 on・off で止める（本番 env は未確認） | 41番/14会話 | app/lib/conductor-focus.ts:397<br>app/lib/brain-core.ts:4408 | 名前で結ぶ KB 無し |
| 109 | application_line_docs_only | APPLICATION_LINE_DOCS_ONLY | APPLICATION_LINE_DOCS_ONLY | 段 | yuma | 0（届いていない） | app/lib/post-apply.ts:122<br>app/lib/brain-core.ts:4064 | 701730c4 #882 |
| 110 | route_type_material | 番の型の材料を足した番 | BRAIN_ROUTE_TYPE_MATERIAL | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/brain-route-type.ts:124<br>app/lib/brain-core.ts:4062 | 名前で結ぶ KB 無し #155 |
| 111 | substate_also_at | 駅の中の状態を隣の駅として合わせた番 | ROUTE_SUBSTATE_ALSO_AT | 段 | all | 1番/1会話 | app/lib/route-record.ts:121 | 名前で結ぶ KB 無し #619 #1019 |
| 112 | station_ours_split | 駅×前の通の種類の分け | STATION_OURS_SPLIT_LINE | 段 | all | 7番/6会話 | app/lib/route-station-ours-split.ts:12<br>app/lib/brain-core.ts:4847 | 233150cd |
| 113 | info_fill | INFO_FILL_MAP | INFO_FILL_MAP | 段 | off（名簿の既定） | 0（届いていない） | app/lib/info-fill-map.ts:17<br>app/lib/brain-core.ts:4790 | 9613ffaa 6d457f12 ab26c92f #439 |
| 114 | route_substate | APPLY_ROUTE_SUBSTATE | APPLY_ROUTE_SUBSTATE | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/apply-route-substate.ts:20<br>app/lib/brain-core.ts:4841 | 名前で結ぶ KB 無し |
| 115 | substate_context | SUBSTATE_CONTEXT | SUBSTATE_CONTEXT | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/substate-context.ts:10<br>app/lib/brain-core.ts:4934 | 名前で結ぶ KB 無し |
| 116 | substate_multi_station | SUBSTATE_MULTI_STATION | SUBSTATE_MULTI_STATION | 段（rollout.stageOn・既定 off） | off（名簿の既定） | 0（届いていない） | app/lib/brain-core.ts:4848 | 名前で結ぶ KB 無し |
| 117 | viewed_state | VIEWED_STATE_LINE | VIEWED_STATE_LINE | 段 | all | 1番/1会話 | app/lib/viewed-state-line.ts:10<br>app/lib/brain-core.ts:4865 | 名前で結ぶ KB 無し #739 |
| 118 | viewing_scheduled_state | VIEWING_SCHEDULED_STATE_LINE | VIEWING_SCHEDULED_STATE_LINE | 段 | off（名簿の既定） | 0（届いていない） | app/lib/station-gap-lines.ts:16 | 名前で結ぶ KB 無し #739 |
| 119 | move_in_later_state | MOVE_IN_LATER_STATE_LINE | MOVE_IN_LATER_STATE_LINE | 段 | off（名簿の既定） | 0（届いていない） | app/lib/station-gap-lines.ts:17 | 名前で結ぶ KB 無し #739 |
| 120 | new_arrival_wait_state | NEW_ARRIVAL_WAIT_STATE_LINE | NEW_ARRIVAL_WAIT_STATE_LINE | 段 | off（名簿の既定） | 0（届いていない） | app/lib/station-gap-lines.ts:19 | 名前で結ぶ KB 無し #739 |
| 121 | brought_check_pending | 持ち込みの確認の約束が開いた番の分かれ道 | BROUGHT_CHECK_PENDING_BRANCH | 段 | off（名簿の既定） | 0（届いていない） | app/lib/route-brought-check.ts:19<br>app/lib/brain-core.ts:4830 | 名前で結ぶ KB 無し #657 |
| 122 | seven_fields | ブレインの7つの欄 | BRAIN_SEVEN_FIELDS | 段 | off（名簿の既定） | 0（届いていない） | app/lib/brain-seven-fields.ts:15<br>app/lib/brain-core.ts:4019 | 名前で結ぶ KB 無し #306 |
| 123 | viewing_confirmed_ack | 内覧が決まった後の了承だけの1行 | VIEWING_CONFIRMED_ACK_WAIT | 段（全体・stagedOnGlobal） | off（名簿の既定） | 0（届いていない） | app/lib/viewing-confirmed-ack.ts:12<br>app/lib/brain-core.ts:4100 | 名前で結ぶ KB 無し |

#### 土台 route.path 道筋（申込までの地図）（24行）

| # | 部品の鍵 | 何を持つか | スイッチ | 読み方（コードで確かめた） | 本番の段 | 本番7日の番／会話 | コードの場所（読む所・印を書く所） | 竹内さんの決め・台帳 |
|---|---|---|---|---|---|---|---|---|
| 124 | intake_route | 入口の駅 | CONDUCTOR_INTAKE_ROUTE | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 印なし | app/lib/apply-route-map.ts:76 | 名前で結ぶ KB 無し |
| 125 | next_stone | 次の石 | ROUTE_NEXT_STONE_LINE | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/route-next-stone.ts:71 | 名前で結ぶ KB 無し |
| 126 | chain_insight | 連鎖の見立て | CHAIN_INSIGHT_LINE | 段 | all | 50番/21会話 | app/lib/chain-patterns.ts:74<br>app/lib/brain-core.ts:4909 | 93d7e978 #800 #870 |
| 127 | route_backplan | 逆算の計画 | APPLY_ROUTE_BACKPLAN | 段 | off（名簿の既定） | 0（届いていない） | app/lib/route-backplan.ts:14<br>app/lib/brain-core.ts:4894 | 名前で結ぶ KB 無し #870 #745 |
| 128 | backplan_next_stone | BACKPLAN_NEXT_STONE | BACKPLAN_NEXT_STONE | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/route-backplan.ts:136<br>app/lib/brain-core.ts:4892 | 名前で結ぶ KB 無し |
| 129 | backplan_to_writer | BACKPLAN_TO_WRITER | BACKPLAN_TO_WRITER | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/route-backplan.ts:117<br>app/lib/brain-core.ts:4895 | 名前で結ぶ KB 無し |
| 130 | cond_pickup_sent_first | COND_PICKUP_SENT_FIRST | COND_PICKUP_SENT_FIRST | env（既定 off・on で動く） | env 既定 off・on で動く（本番 env は未確認） | 0（届いていない） | app/lib/cond-pickup-promise.ts:34<br>app/lib/brain-core.ts:5124 | 名前で結ぶ KB 無し |
| 131 | route_ack_setup_not_today | 段取りの後のお礼で次の一手を選び直した番 | APPLY_ROUTE_ACK_SETUP_NOT_TODAY | 段 | off（名簿の既定） | 0（届いていない） | app/lib/apply-route-next.ts:63<br>app/lib/brain-core.ts:4839 | 名前で結ぶ KB 無し #871 #870 |
| 132 | route_greeting_sent_skip | 今日ご挨拶を送った番で次の一手を選び直した番 | APPLY_ROUTE_GREETING_SENT_SKIP | 段 | off（名簿の既定） | 0（届いていない） | app/lib/apply-route-next.ts:68<br>app/lib/brain-core.ts:4839 | 名前で結ぶ KB 無し #872 #870 |
| 133 | route_lapsed_viewing | 内覧が流れた分かれ道を開いた番 | VIEWING_LAPSED_BRANCH | 段 | off（名簿の既定） | 0（届いていない） | app/lib/apply-route-next.ts:130<br>app/lib/brain-core.ts:4839 | 名前で結ぶ KB 無し #621 |
| 134 | condition_tiers | 物件出しの条件の段（第一・第二・エリアの駅・要確認）の1行をブレインに渡した番 | PROPERTY_CONDITION_TIERS | 段／env（既定 off・on で動く） | all | 316番/37会話 | app/lib/area-want.ts:687<br>app/lib/brain-pickup-tiers.ts:72 | 名前で結ぶ KB 無し |
| 135 | tiers_keep_pickup_aix | 条件の段で探せる条件が揃った了承だけの番にブレインの物件の AIX を守った番 | BRAIN_TIERS_KEEP_PICKUP_AIX | 段 | all | 14番/9会話 | app/lib/brain-pickup-tiers.ts:31<br>app/lib/brain-pickup-tiers.ts:56 | 1f03674d |
| 136 | first_contact_area_ask | 初回のエリアの指定なしで物件ピックアップの道を出さず聞き直しにした番 | FIRST_CONTACT_AREA_ASK | 段 | all | 0（届いていない） | app/lib/first-contact-area-wire.ts:15<br>app/lib/first-contact-area-wire.ts:93 | fdb7da4b |
| 137 | first_contact_area_ask_two_stage | 初回のエリアの指定なしでブレインの2段（ピックアップの約束）を外した番 | FIRST_CONTACT_AREA_ASK | 段 | all | 0（届いていない） | app/lib/first-contact-area-wire.ts:15<br>app/lib/first-contact-area-wire.ts:62 | fdb7da4b |
| 138 | far_move_in_search_now | 入居が先の今から探す（#737） | （スイッチなし） | スイッチなし | スイッチなし | 0（届いていない） | app/lib/brain-core.ts:4700 | 名前で結ぶ KB 無し #737 |
| 139 | first_contact_two_stage | FIRST_CONTACT_READY_TWO_STAGE | FIRST_CONTACT_READY_TWO_STAGE | 段 | off（名簿の既定） | 0（届いていない） | app/lib/two-stage.ts:839<br>app/lib/brain-core.ts:6936 | 名前で結ぶ KB 無し #36 #870 |
| 140 | unscored_wish_line | UNSCORED_WISH_LINE | UNSCORED_WISH_LINE | 段 | off（名簿の既定） | 0（届いていない） | app/lib/unscored-wish-line.ts:15 | 名前で結ぶ KB 無し #790 |
| 141 | route_estimate_next | ROUTE_ESTIMATE_NEXT_REPLY | ROUTE_ESTIMATE_NEXT_REPLY | 段 | off（名簿の既定） | 0（届いていない） | app/lib/route-estimate-next.ts:13<br>app/lib/brain-core.ts:4832 | 名前で結ぶ KB 無し #804 |
| 142 | route_move_in_later_split | ROUTE_MOVE_IN_LATER_SPLIT | ROUTE_MOVE_IN_LATER_SPLIT | 段 | off（名簿の既定） | 0（届いていない） | app/lib/route-move-in-later-split.ts:12<br>app/lib/brain-core.ts:4834 | 442426b2 #737 |
| 143 | route_next_by_turn | APPLY_ROUTE_NEXT_BY_TURN | APPLY_ROUTE_NEXT_BY_TURN | 段 | off（名簿の既定） | 0（届いていない） | app/lib/apply-route-next.ts:26<br>app/lib/interest-leaf.ts:129 | 名前で結ぶ KB 無し #617 #870 |
| 144 | route_path_line | APPLY_ROUTE_PATH_LINE | APPLY_ROUTE_PATH_LINE | env（route-path.ts:13 の on()） | env 既定 off（本番 env は未確認） | 0（届いていない） | app/lib/brain-core.ts:4837 | 名前で結ぶ KB 無し |
| 145 | branch_split | 分かれ道×前の通の種類で決まる組の記録の1行 | BRANCH_SPLIT_LINE | 段 | all | 19番/3会話 | app/lib/route-branch-split.ts:11<br>app/lib/brain-core.ts:4845 | 633b5aa4 #752 |
| 146 | substate_fact | 駅の中の状態を事実の1行だけ | SUBSTATE_FACT_LINE | 段 | off（名簿の既定） | 0（届いていない） | app/lib/substate-fact.ts:14<br>app/lib/brain-core.ts:4843 | 名前で結ぶ KB 無し #687 |
| 147 | aims_after_aix | AIX の番でも状態の狙いを統括へ | AIMS_AFTER_AIX_TOO | 段 | off（名簿の既定） | 0（届いていない） | app/lib/substate-fact.ts:15<br>app/lib/brain-core.ts:7871 | 名前で結ぶ KB 無し #687 |

### 5-付1. 連携の一覧（linkage-gap-matrix）だけにあるスイッチ（受け持ち表に無い24本）

| 出す側 | 受け取る側 | 升の状態（一覧の記述） | スイッチ | 読み方 | 本番の段 | 読む所 |
|---|---|---|---|---|---|---|
| 確認の順（check-order） | brain | on | CHECK_ORDER_TABLE | 読む所が見つからない | 上書きなし | app/lib/conductor-field-links.ts:72 |
| 気持ち（customer-mindset） | brain | on | CUSTOMER_MINDSET | 読む所が見つからない | 上書きなし | app/lib/linkage-gap-matrix.ts:18 |
| 地図の駅（apply-route-map） | brain | on | ROUTE_DIGEST | env（既定 on・off で止める） | 上書きなし | app/lib/apply-route-next.ts:167 |
| 判断の後の欄（turn-aims-after） | brain | on | TURN_AIMS_AFTER | env（既定 on・off で止める） | 上書きなし | app/lib/turn-aims-after.ts:15 |
| 入口の重点（conductor focus） | brain | on | CONDUCTOR_FOCUS | env（既定 on・off で止める） | 上書きなし | app/lib/conductor-focus.ts:25 |
| 竹内さんの書き方の手本の検索（takeuchi_exemplars） | compose | on | TAKEUCHI_EXEMPLAR | env（既定 on・off で止める） | 上書きなし | app/lib/takeuchi-exemplar.ts:114 |
| 竹内さんの書き方の手本の検索（takeuchi_exemplars） | writer | on | TAKEUCHI_EXEMPLAR | env（既定 on・off で止める） | 上書きなし | app/lib/takeuchi-exemplar.ts:114 |
| 返信の知識（ai_reply_knowledge） | aix2 | off | AIX_SECOND_KNOWLEDGE | 段（全体・stagedOnGlobal） | 上書きなし | app/lib/second-appeal-judge.ts:214 |
| 書き方の型（決まった欄の型・言い回しの目録） | compose | off | COMPOSE_FORM_SLOTS | env（既定 off・on で動く） | 上書きなし | app/lib/compose-phrase-catalog.ts:93 |
| 書き方の型（決まった欄の型・言い回しの目録） | writer | off | COMPOSE_PHRASE_CATALOG | 段（全体・stagedOnGlobal） | 上書きなし | app/lib/compose-phrase-catalog.ts:22 |
| つなぎ（前の話と今の話をつなぐ一文） | writer | off | TSUNAGI_ONE_PLACE | env（既定 off・on で動く） | 上書きなし | app/lib/tsunagi-one-place.ts:15 |
| 時系列の帳面（お客様の時の言葉・内覧・約束と連絡の日） | brain | on | BRAIN_SITUATION_TIMELINE | env（既定 on・off で止める） | 上書きなし | app/lib/situation-timeline.ts:31 |
| 時系列の帳面（お客様の時の言葉・内覧・約束と連絡の日） | writer | on | SITUATION_WRITER_NOTE | env（既定 on・off で止める） | 上書きなし | app/lib/situation-now.ts:123 |
| 時系列の帳面（お客様の時の言葉・内覧・約束と連絡の日） | aix2 | off | SITUATION_WRITER_NOTE_AIX | env（既定 off・on で動く） | 上書きなし | app/lib/situation-writer-aix.ts:13 |
| ブレインの決め（目的と中期・こちら側の状態ほか10欄） | aix2 | off | AIX_BRAIN_READ_CARD | 段 | 上書きなし | app/lib/aix-brain-read-card.ts:17 |
| ブレインの決め（こちら側の状態＝もう送った・約束した・確かめ済み） | writer | on | OUR_SIDE_TO_COMPOSE | env（既定 on・off で止める） | 上書きなし | app/lib/conductor-our-side.ts:158 |
| ブレインの決め（こちら側の状態＝もう送った・約束した・確かめ済み） | aix2 | off | AIX_SECOND_DECIDED | 読む所が見つからない | 上書きなし | app/lib/linkage-gap-matrix.ts:36 |
| 見積書ツール（金額・割引・内訳） | brain | on | BRAIN_ESTIMATE_RECORDS | env（既定 on・off で止める） | 上書きなし | app/lib/estimate-records-block.ts:12 |
| 見積書ツール（金額・割引・内訳） | writer | on | COMPOSE_ASKS_FACTS | env（既定 on・off で止める） | 上書きなし | app/lib/compose-asks-facts.ts:14 |
| 気持ちの読み・反応の予想 | brain | off | BRAIN_REACTION_PREDICT | env（既定 off・on で動く） | 上書きなし | app/lib/customer-reaction-predict.ts:187 |
| 約束の台帳 | intake | on | CONDUCTOR_OVERDUE_PROMISES | env（既定 on・off で止める） | 上書きなし | app/lib/conductor-overdue-promises.ts:13 |
| 約束の台帳 | writer | on | SITUATION_WRITER_NOTE | env（既定 on・off で止める） | 上書きなし | app/lib/situation-now.ts:123 |
| 約束の台帳 | aix2 | off | SITUATION_WRITER_NOTE_AIX | env（既定 off・on で動く） | 上書きなし | app/lib/situation-writer-aix.ts:13 |
| 統括の学び | intake | off | CONDUCTOR_LESSONS | 読む所が見つからない | 上書きなし | app/lib/linkage-gap-matrix.ts:61 |

### 5-付2. 本番に出ているのに受け持ち表に無い印（7日・番／会話）

| 印 | 7日 |
|---|---|
| core_promise | 340番／42会話 |
| route_brief | 340番／42会話 |
| core_ledger | 340番／42会話 |
| core_cond | 327番／40会話 |
| search_mode | 316番／37会話 |
| core_sent_props | 308番／37会話 |
| core_aix_history | 281番／34会話 |
| core_estimate_records | 239番／26会話 |
| search_mode_area_reading | 173番／30会話 |
| deep_recheck_due | 65番／18会話 |
| company_fact:company_profile | 19番／1会話 |
| company_fact:credit_card | 18番／2会話 |
| check_tag_line | 15番／8会話 |
| company_fact:room_photo | 12番／3会話 |
| company_fact:utilities_procedure | 10番／1会話 |
| company_fact:key_handover | 10番／1会話 |
| company_fact:contract_juminhyo | 10番／1会話 |
| d1103_n15 | 10番／7会話 |
| mgmt_closed_line | 9番／6会話 |
| company_fact:payment_timing | 6番／2会話 |
| company_fact:emergency_contact | 6番／1会話 |
| core_viewings | 3番／1会話 |
| company_fact:screening_two_stage | 3番／2会話 |
| tiers_ready_no_rent | 2番／1会話 |
| company_fact:second_place_apply | 2番／1会話 |
| company_fact:prorated_rent_mgmt | 1番／1会話 |
| company_fact:prorated_rent | 1番／1会話 |
| company_fact:other_company_viewing_plan | 1番／1会話 |
| company_fact:no_ad_discount | 1番／1会話 |
| route_next_by_turn_shadow | 1番／1会話 |
| company_fact:new_listing_timing | 1番／1会話 |

## 6. 竹内さんに聞かないと決まらない所（問いの形）

統括役から竹内さんに聞いてもらう問いです。どれも「どちらが正しいか」がコードと KB だけでは決まりません。

1. **探す約束の後、お客様が「ありがとうございます」だけ返した番で、条件が揃っていない時**はどうしますか。
   - 12/02 の決め（1f03674d）は「条件が揃っていれば【物件ピックアップした】」です。揃っていない時は書いてありません。
   - 古い行は2本あります。ACK_FORM_BRAIN は「引き続き新着で…出次第お送りさせて頂きます」の待ちの返信、PICKUP_PROMISE_FLOW（11/26）は受けの短い返信です。
   - 案: (a) 待ちの形の返信 (b) 返信しない (c) 条件ヒアリングの AIX
2. **内覧の日の希望を言われた番**（S3 の信号）は、信号で決め打ちせず、ブレインに任せてよいですか。
   - 11/27 の決め（5c170a5c）は、すぐ AIX の決め打ちについてでした。日時の希望の信号にも当てるかは書いてありません。
   - 本番7日で信号が決めた23番は、竹内さんの一手と0番合っていました。
3. **統括の「足りていない部分」（まだ答えてもらっていない事・果たしていない約束・答えていない問い）**を、どこに渡しますか（6d457f12）。
   - (a) 入口の統括（重点を決める所）だけ (b) ブレインの材料だけ (c) 両方
   - 今は両方の口が作ってあって、両方 off です。
4. **審査の相談で、お客様に事情（名義・保証人なし・職業・国籍）がある時**、こちらがまだ何も送っていない番はどうしますか。
   - その場で答える返信（633b5aa4）ですか。それとも「確認させて頂きます」の約束→【確認した（条件・交渉）】→審査について（ご相談）ですか。
5. **管理会社に確かめた結果が、18種のピッカーのどれにも当たらない短い質問**（例: 安心コールは必須？・敷礼0の募集は？）の時、【確認した（条件・交渉）】→管理会社に確認した の中で何を選びますか。
   - (a) 一番近い種類（例: 契約の条件について） (b) 「その他」を足す
   - オーナーには owner_other がありますが、管理会社には「その他」がありません。
6. **【確認した（条件・交渉）】→募集状況について（mgmt_availability）**は、どういう番で使いますか。
   - 【物件確認した】→物件あった／なかった と中身が同じと書いてあります。こちらから送る時の違い（例: 管理会社に電話で聞いた時はこちら）を教えてください。
7. **入居日を管理会社に聞いたが、資料にも退去予定日がある番**は、どちらで送りますか。
   - 【物件確認した】→入居日確認した（退去日から計算）か、【確認した（条件・交渉）】→入居日について（管理会社の回答）か。
8. **【物件について】→設備について（sent_equipment）**を、ブレインが選んでよいボタンにしますか。
   - 今はブレインの一覧（catalog）に行がありません。

## 7. 未確認の一覧（推測で埋めていない所）

- 本番の env の値（env だけで読むスイッチ 30本ほど）。印が出ていない env の行が、本番で off なのか、on で場面が来ていないのかは分かりません。
- 会社の事実4本・入居の一般の質問・初回のエリアの、30日で印0の理由（場面が来ていないか・網が狭いか）。
- 印のある番の一致の差（§2-D・§3）が因果か偏りか。影の比べ（shadow_brain_runs）で確かめる必要があります。
- 竹内さんの4つの決め 11/25（BRAIN_CHECK_PROMISE_FLOW）と 12/08 の決定（MOVE_IN_PAST_LINE・UNSCORED_WISH_LINE）の KB の id。コードのコメントに id が無く、名前で引けませんでした。
- 110日の数が3か所で同じ値か（O4）。
- 入口の見積の1行と core_estimate_records の中身が同じか（O9）。
- ACK_FORM_BRAIN と ACK_PICKUP_SEARCH_NOW が同じ番に入った時、ブレインがどちらに従うか（C1）。

## 8. 使った物（読むだけ）

- 本番 DB の読み（supabase-line・SELECT だけ）: brain_decision_logs（7日・30日の digest.mtk・scene_key・matched・suggested_check_pattern・actual_check_pattern）、rollout_overrides（全行）、system_design_thinking（現行の P0/P1 でスイッチ名を含む行・KB の題）。
- コード: 枝 w1-conductor-map-1216（origin/main ca964baa9 から）の app/lib・app/api・scripts/lib。集める台本は scratchpad だけで、リポジトリには足していません。
- LLM 0回・費用 $0。
