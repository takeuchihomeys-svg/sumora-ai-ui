# つなぎのブレイン 設計の案（2026-10-20・読むだけの調べ・コミットしない）

調べた所: worktree stale-draft（origin/main 相当）・DB は SELECT だけ（件数と列名のみ）。
※ 細部の調べ（2通目の材料の比較・AIX ツールの条件の入口・試験の型の中身）は途中で、未確認の所は「未確認」と書いた。

## 0. 設計知見（場面→言葉→id→決めた事）
| 場面 | 引いた言葉 | id | 決めた事 |
|---|---|---|---|
| 全体 | つなぎを太くする | 98bca000 | 申込までの地図と約束の台帳を共通の芯に。弱いつなぎ①〜⑤を一覧にし1本ずつ足す。試験はつなぎごとに問題を持つ |
| 全体 | つなぎのブレイン | e07a8b73 | 芯を配る・渡るべき物を見張る・切れを次の一手かスタッフへ・毎晩型で数える。多くは計算（0円）、迷う所だけ flash（約0.1円/回） |
| 今どこ | 申込までの地図 | 55bf37b6 | 本線＋分かれ道（意味・次の一手・本線への戻り方）。戻る時の約束を台帳に残す |
| 他ブレイン | AIX・AIX ツール・試験にも地図 | 1e145118 | 今は「一覧」だけ。いつ・何の後・どこへつなぐかの地図にする |
| 約束→ピッカー | 約束の続きにピッカーをセット | 408cf7bb / 95d3831d / ec545624 | 猫→管理会社に確認した→ペット飼育、駐車場→駐車場について（下にバイク置き場を新設）、何人待ち→申込状況について（新設） |
| 2通目 | 2通目は返信と同じ材料 | ef272b2d | ブレインの判断・文の設計図・竹内さんの手本・最後の確かめを渡す。返信と同じ入口に寄せる |
| 物件 | AIX ツールはメモと反応で判断を変える | 1a57c6db | メモ・反応で条件と点の重みを変える。2通目に台帳の未完を渡す |
| 結果を送る | 約束の結果が揃ったら AIX で送る | efe46361 | 未完の約束＋結果に当たる物（確認済み・新着カード）＋受けだけの一言 → 受けで閉じず AIX |
| 約束の種類 | 新着とピックアップは別の約束 | 81f0727b | ピックアップ＝新しい条件で探す（AIX【物件ピックアップ】）／新着＝出し切り後の監視（新着通知→AIX【物件オススメ】）。地域の意見はメモと検索条件へ |
| 流れ | ピックアップの約束が残る | 29807264 | 台帳の未完＋会話の流れで次の一手に AIX【物件ピックアップ】 |
| 会話の続き | 続いている番 | e0e83baa | 受け＋約束の1〜2文、約束の続きに AIX【物件確認した】 |

## 1. 共通の芯の今
- 今どこ: `app/lib/customer-state.ts`（12段階・一次事実から毎回決め直す）→ `brain-stage.ts`（hearing/proposing/viewing/applying/contract に補正・読むのは brain-core だけ）。`conversation-status.ts` は status の定数の1か所。customer-state は brain-core・generate-reply・aix-jev-materials ほか約20か所が読む。**申込までの地図（本線・分かれ道・戻り方）はまだ無い**（段階を知っているだけ）。
- 何を約束したか: 台帳が5つに分かれている。
  - `action-ledger.ts`（行動台帳・done/promised・最多の読み手 約25ファイル）→ 書き出し先 `sent_facts`
  - `promise-tracker.ts`（約束の文の種類・果たしたか・読むのは brain-core だけ）
  - `promise-queue.ts`／`-server.ts`（約束ごとに「どの AIX で果たすか」・画面『約束の続き』PromiseQueueBar・AIX/手打ち送信の後に次の要対応を立てる）
  - `request-ledger.ts`（お客様の連投の依頼・generate-reply・two-stage・flash-writer 等）
  - `contact-promise.ts`（連絡の日の約束）
- どのピッカーで返すか: `action-ledger.checkPatternForConfirmTopic`（入居時期・初期費用・保証会社・ペット・退去・駐車場・設備・代理契約・二人入居・ライフライン → mgmt_*）と `promise-queue.confirmStep`。**表はあるが、ブレインの材料に「各ピッカーの役割」として渡っているかは未確認**。

### 数（DB）
- sent_facts 4,530 行: properties_sent 1,639・pickup_declared 662・estimate_sent 510・confirmation_reported 484・viewing_invited 342・**confirmation_promised 269**・estimate_declared 128 …
- confirmation_promised の detail 列: object 265・sentence 131・propertyName 5。**checkPattern（ピッカーの鍵）の列は無い**（結果側 confirmation_reported には checkPattern 325）。
- 確認の約束 269 の中身: 募集状況 143（→物件確認した）・ピッカーの鍵に当たる語 31（初期費用15・駐車場5・設備3・ペット3・退去2・保証会社2・代理契約1）・**自由語やなし 95（約35%・ピッカーに結べない）**。
- pickup_declared 662 のうち **新着の印（watch）は 12**、文に「新着」を含むのは 47。文そのものが残っているのは 255 だけ。→ 新着とピックアップの区別が記録にほぼ残っていない（promise-queue は読む時に文から推し直している）。
- スタッフが確認の結果の AIX（property_check_result）を送った見張りの番 171: ブレインも同じボタン 34（約2割）・ボタン無し/空 105・別のボタン 32（acknowledge_check 15・estimate_sheet 7 など）。
- property_check_result の細目（60日）: available 171・unavailable 40・interior_photo 7・mgmt_* は合計 14（parking 2・pet 1 …）。
- AIX のピッカー一覧（aix-pickers.ts）に **バイク置き場・申込状況について は無い**。
- property_brain_judgments 8,967 の profile_snapshot の項目: rent_max・walk_max・building_age_max・floor_plan_want・wants_low_initial_cost・image_wants・notes・sent_count 等。**外す地域・リビングの広さ・送った物件への反応の項目は無い**。customer_memos は 56 会話分。
- exam_problem_index 163 問の型: AIXの種類・返信かAIXか・待って・閉じる・約束の返信を先に・出し切り 等。**ピッカーの選び・2通目・物件の判断・新着とピックアップの区別の型は無い**。

## 2. つなぎ1本ずつ
| # | 作る所 → 渡し方 → 読む所 | 読んでいない所（切れ） |
|---|---|---|
| L1 | LINE ブレイン → conversations.suggested_aix_meta（次の一手・check_pattern）→ 画面のボタン・line_watch_turns | 確認の結果の番でブレインが同じボタンを出すのは約2割。細目（check_pattern）はほぼ空 |
| L2 | 台帳（sent_facts.confirmation_promised.object）→ checkPatternForConfirmTopic → promise-queue → 画面『約束の続き』・log-aix-usage 後の要対応 | 鍵に当たるのは 12%。約束の通に複数の確認があると同じ種類は1つしか残らない（promise-queue の push）。ブレインの次の一手の決め方とは別の道 |
| L3 | AIX ツール（property_pickups の確認済み・新着カード・recommendation_snapshots）→ LINE ブレイン | 「約束の結果が手元に揃った」と判断する材料の道が無い（12階の例で受けだけで閉じた・efe46361 の原因の候補と一致）。詳細は未確認 |
| L4 | LINE の会話（反応・メモ・地域の意見）→ AIX ツールの条件と点付け（property_brain_judgments.profile_snapshot） | 外す地域・広さ・反応の項目が無い（肥後橋・リビング10帖） |
| L5 | LINE ブレイン → AIX の2通目の生成（テンプレート一覧の『この会話に合った文を生成』と『AI生成（見積書送る）』は同じ /api/aix-template-generate・TemplateModal.handleAixContextGenerate。見積書送るボタン本体の2通目は aix/action の Haiku） | template-generate: 名前・直近15通・条件・ブレインの戦略文（buildBrainStrategyNote）は渡る。**この番の本質（turn_contract）は既定 off（AIX_BRAIN_CONTRACT_TEMPLATE）・約束の台帳は参照0・最終チェック（runFinalCheck）無し・設計図（cell/skeleton）無し**。見積書送るの2通目（aix/action L3330〜・Haiku）はブレインの判断も contract も渡らない。返信（generate-reply）にだけある物: contract を最上位の材料・行動台帳・約束の復唱・最終チェックと書き直し・竹内さんの言い回しの出口 |
| L6 | 新着とピックアップの区別 | 記録の印は 12/662。読む時の正規表現（promise-queue）頼み。ブレインの約束の種類としては持っていない |
| L7 | 試験（scripts/brain-exam.ts・採点 scripts/lib/brain-exam-score.ts・163問 spec.json） → 4つ | 測る: 返信か AIX か・AIX の種類・物件確認の細目・下書きの道・asks・言ってはいけない事・主語。spec に `AIX:x/ピッカー` の正解は0件。**ピッカー（管理会社に確認した の中）・2通目・物件の判断・約束の台帳・L2〜L6 のつなぎは正解つきでは測っていない**（監査 audit-aix-template-gen-vs-sent・audit-property-brain・audit-pickup-promise-vs-shared があるだけ） |

## 3. 切れた線と今日の外れ
| 外れ | 切れ | 直し方の案 | 大きさ |
|---|---|---|---|
| 駐車場・猫の確認の後に別の AIX（物件オススメ等） | L1・L2 | 台帳の約束に picker 鍵を書き込む（sent_facts.detail.checkPattern）＋ブレインの材料に「未完の約束→結果のピッカー」とピッカーの役割の一覧。決まった計算で次の一手に載せる | 中 |
| 12階の確認の後に受けだけで閉じる | L3 | つなぎのブレインが「未完の約束」と「同じ建物の確認済み・新着カード」を突き合わせ、揃ったら受けの番でも AIX を次の一手にする | 中 |
| 肥後橋は外す・リビング10帖以上が物件に戻らない | L4 | 反応を条件の差分（外す地域・最低の広さ等）に flash で振り分け→検索条件と点の重みに入れる。迷う所だけ flash | 大 |
| 2通目が薄い | L5 | 2通目の生成に返信と同じ材料の組み（ブレインの判断・台帳の未完・名前・反応）と最後の確かめを通す | 中〜大 |
| 新着とピックアップの取り違え | L6 | 約束を記録する時に種類（pickup / new_arrival_watch）を必ず書く。出し切りの印（property_pickups の complete 系）から決まった計算で決める | 小〜中 |
| ピッカー無し | — | 駐車場の下にバイク置き場、管理会社に確認した に申込状況について を作る | 小 |
| 一つの通に複数の確認 | L2 | promise-queue の「同じ種類は1つ」を対象（object）ごとに分ける | 小 |

## 4. つなぎのブレインの案
- 芯（1つのオブジェクト）: 今どこ（customer-state＋地図の位置）・約束の一覧（種類・対象・picker 鍵・新着/ピックアップ・済み/未完・結果の有無）・次の一手の候補。返信・AIX・2通目・AIX ツール・試験に同じ物を渡す。
- 決まった計算（0円）: 台帳の統合・picker 鍵の付与・新着/ピックアップの区別・「結果が揃った」の突き合わせ・切れの検出。
- flash（迷う所だけ・約0.1円/回）: 自由語の確認の対象→ピッカー（35% の自由語）・お客様の反応→条件の差分。
- 毎晩の点検（数十円）: line-watch-daily / morning-report に相乗り。数える型の例: 約束あり・鍵なし／結果ありで未送信／反応ありで条件に未反映／2通目に約束の文なし／新着の約束を「ピックアップ」と言った／ブレインのボタンとスタッフの AIX の食い違い。
- 作る順（小さく）:
  1. 読むだけの芯（約束の統合ビュー）と毎晩の点検の数え（型ごとの件数だけ）
  2. 約束の記録に picker 鍵と新着/ピックアップの種類を書く・ピッカー2つ新設
  3. ブレインの材料に芯を渡し、次の一手に約束の続きのピッカーを載せる（L1/L2）
  4. 結果が揃った判断（L3）
  5. 2通目の材料を返信に寄せる（L5）
  6. 反応→条件と点（L4）
  7. 試験に型を足す（ピッカーの選び・結果を送る番・新着/ピックアップ・2通目の約束の文）

## 5. 竹内さんに決めてもらう事
1. 台帳を1つにまとめるか（5つを残して上に統合ビューを置くのが小さい案）
2. 約束の結果が揃った時、自動で AIX を次の一手にするか、スタッフに知らせるだけから始めるか
3. お客様の反応で物件の条件を自動で変えてよいか（例: 外す地域はすぐ反映、広さは確認してから 等）
4. 新設ピッカー（バイク置き場・申込状況について）の中身の項目
5. 作る順（上の 1→7 で良いか。外れの多い L1/L2 を先にする案）
