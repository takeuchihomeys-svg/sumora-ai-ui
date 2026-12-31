# LINE返信AI部署 倉庫（#L）

最終更新: 2026-10-15

> **決まり（12/06 夜 統括役）: 竹内さんの決めを実装したら、そのコードかスイッチの登録の行のコメントに設計知見の id 頭8字を書く。** `scripts/check-decisions-reflected.ts` が id の引用で「入っている」と数え、毎朝の1枚（self-improve の「芯: 決めたのに入っていない」）の迷うが減る。
## 🪪 アリバイ会社の問いは返信で答えず AIX【確認した】（12/23 作業員W1・台帳 #1461・竹内さんの決め 730c727e・ブランチ w1-alibi-1223）
- **下げ（BRAIN_DEMOTE_WORK_SUPPORT・既定 off・段階の名簿）**: two-stage の rule:two_stage_promise(work_support)（ブレインが 物件確認した／確認します／保証会社について を選んだ番を「お仕事面は弊社でサポートさせて頂きます」の返信に書き換える・10/02 e41b04d0＝12/23 退役）を当てず、ブレインの AIX のまま（ログ brain:override-demoted）。WORK_SUPPORT_ASK_RE そのものは off の時の今の動きのため変えない。
- **決めを届ける（状況の表）**: brain-kb-situation に きっかけ work_verification（アリバイ・在籍確認の代行・勤務先の用意／知っているのはスタッフ／「在籍確認はありますか」だけは入れない／「アリバイ会社を紹介して」は conditions にしない）＋ kb-situations.json に 730c727e（AIX・確認した（条件・交渉））を手で足した。引かれるのは BRAIN_PRIORITY_KB_SITUATION の時だけ（既定 off）＝2本を一緒に on にして夜の本物の外れの表で比べる。
- 試験 app/lib/__tests__/work-support-demote.test.ts（30）。完了の条件: 同じ型の番が AIX【確認した】になり、返信に『アリバイ』『お仕事面サポート』を書かない。

## 🤝 約束の強化 ①③（11/05 作業員3・ブランチ feat/promise-1105・KB a5a2f6f8）
- **① 開いている約束の帳面（FACT_LEDGER_OPEN_PROMISE・既定 on・戻す =off）**: customer-fact-ledger の約束の行を種類ごとに書く（ピックアップ・見積書＝次の一手で果たす番／確認＝結果待ち／果たした／14日より古い＝流れた）。送った事の行の言い方は変えない（変えると q209 で費用の質問を読み飛ばしてお礼だけと読んだ）。試験は main 比 悪化0（op2-on 15問・op2-r3 ×3）。8873（q204）は竹内さんの「今のまま」（お礼でない番は2段）で、正解に 2段:pickup を足した
- **③ 二度言いの出口（DRAFT_SELF_REPEAT_DROP・既定 on・戻す =off）**: generate-reply の仕上げの束で、同じ下書きの中の同じ約束の2つ目を外す（地の文の約束・条件と日時が同じ物だけ・箇条書き／札／金額の行で区切る）。監査 `scripts/audit-self-repeat.ts`（竹内さんの手打ち 1,316通・AIX の文 1,919通・スタッフ全員の実送信 2,664通、どれも当たり0・下書きは 145c2664 の1通）
## 💰 本番の Claude を質を落とさず減らす（10/15 作る人・ブランチ claude-cost-1015）
- **ブレインの重複は少ない** 本番7日 brain_fresh 392回 $25.2・会話の番 304。同じ入力（間にお客様の発言・スタッフ送信・AIX 無し）の二重は 22回 $1.5（6%）。内訳: 6時間の再利用（UNCHANGED_REUSE_HOURS）を過ぎた翌日の開き直し 約9回・cron の同じ秒の二重 約4回・画像/消えた発言の端。二重の判断は 20/21 が前と同じ（違った1件は2日空き）。入力が変わった走り直しも action・reply_mode が前と同じ 54%（止めない）。付いて走る物（full・strategy・checkpoint）に二重はほぼ無い（strategy 15分以内 9回 $0.2）
- **直した** ① brain-sweep は下書きの claim（draft_attempted_at）5分以内の会話を拾わない（pend/bg と同じ秒の二重・週 2〜5回 $0.2〜0.6・BRAIN_SWEEP_SKIP_DRAFT_CLAIM=off） ② aix_template の先頭ブロック 35.5k を prefix-warm で温める（24回の全書き直しは全部 1h 切れ・前置き $7.42→$5.77/週・AIX_TEMPLATE_WARM=off）。先頭の文は app/lib/aix-template-system.ts に1文字も変えず移した（温めと同じ関数）
- **最終チェック** 1下書き 約3.9回 $0.038・週 $7.9。同じ確かめの2回は無い（recheck は直した文・verify は作り事の照合）。案: context_check（Sonnet $2.5）を Haiku に（試験が要る）
- **案（質に関わる・未実施）** 6時間の再利用を「同じ日」まで延ばす（週 約$0.6・日付の変わる約束がある会話は除く）／ブレインの素の入力 約20k が brain_fresh の費用の 62%（会話専用キャッシュ BRAIN_CACHE_WARM の見直し）
## 🧭 軸の直しの外れ3問の根本（10/15 作る人・ブランチ brain-merge-1015・dc09dd4c）
- **q154（ペット可じゃなくてもいい）** 決まりの上書きではなかった（最終＝LLM の生の答え）。材料の行「出し切った印がある・条件を言い直した番は新着待ち」が送付だけ（weak）の印でも出て、同じ材料の「1回送っただけで印は無い」と矛盾＋ゆるめた番を外す理由が無かった → LLM が新着待ち。直し: 材料に理由つきの範囲（ゆるめた・送った物件への反応は外）・規則はブレインの軸（polarity relax/remove・about に search_condition 無し→対象外・EXHAUSTED_CONDITION_AXIS=off）
- **q153（予算オーバー）** 旧の condition_change_type=rent_change で規則が新着待ちに書き換え → 軸で外す。さらに LLM が AIX の欄を空のまま route=promise（再ピックアップ）を言う番を2段 pickup に通す（brainContractPromisesPickup・BRAIN_PROMISE_PICKUP=off）
- **q155（持ち込み＋繁忙期）** 同じ日の2通目の直接 AIX が、別の物件の見積の約束（1分後に果たした）を数えていた → まだ果たしていない今日の約束だけ（TWO_STAGE_SAME_DAY_OPEN_ONLY=off）
- **試験** YUMA4 --stage=brain 前 0/3 → 後 3/3。軸 on/off 関係しない5問は差なし（3/5 同じ）。待って・閉じる＋q059・q145（draft・YUMA5・前 main）: 合格 main 12 → 10（q022・q112 は --repeat=3 で 2/3・main 3/3＝LLM の揺れ・ブランチ全体の差・3問の直しの道は通らない）。q094・q091・q103: 2 → 2
- **会社の事実** 「申込に必要な書類」は apply_docs の持ち場（apply_line_viewing_items は方法・その日の契約に要る物・内覧の持ち物だけ・c2cd6a43）
## 🏠 内覧の当日 10:00 に主のボタン【内覧挨拶】（10/15 作る人・ブランチ viewing-day-greet-1015）
- **指示** 竹内さん「内覧日の10時には内覧挨拶がセットされるようにする。そうしたら内覧あることをちゃんと確認できるため」。11時より前の内覧は2時間前
- **仕組み** cron viewing-morning-greeting を 9:15 の1回 → JST 6:00〜20:30 の30分おき。`viewingGreetingSetMinute` を過ぎた最初の回で朝の行（rule:viewing_morning_greeting）を立てる・1会話1日1回・取りやめ/日の変更/申込で取り下げ（viewing_changed:*）。画面は `aix-button-view` の morningGreeting: ブレインのカード無し→主のボタン【内覧挨拶】／1つのボタンのカード有り→2つ目に並べる／2択・左右・単独の帯はそのまま。suggested_aix_meta には書かない
- **旧の穴** 9:15 の行は通知と やること にしか出ず画面のボタンに出ていなかった（brain_analyzed_msg_ts が無い行は pendingItemMeta が使わない）
- **30日** 内覧当日 23 番・挨拶を送った 19（中央 10:48・最早 7:15）・新のセットより前に送った 1。`scripts/audit-viewing-greet-set-time.ts`
- **戻す** VIEWING_GREETING_SET_TIME=off／NEXT_PUBLIC_VIEWING_GREETING_MAIN_BUTTON=off／VIEWING_MORNING_GREETING=off
## 🔎 ブレインの穴を自分で見つける見張り（10/15 作る人・設計知見【最優先】97ea82f3・ブランチ brain-gap-finder-1015）
- **仕組み** `app/lib/brain-gap-finder.ts`（純関数）＋`-server.ts`（DB を読むだけ・LLM なし・$0）。手元 `scripts/brain-gap-finder.ts [--days=7] [--list=20 --cause= --kind= --tag=]`／毎週月曜 `/api/cron/reading-audit-weekly` の同じ回で cron_run_logs の `brain-gap-finder` に残す。戻す BRAIN_GAP_FINDER=off
- **集める番**: line_watch_turns の判定（直して送った・手で打った・取りこぼし系の最終チェックが残った・ブレインと実送信の食い違い）＋確認事項の48時間以上の未対応・完了の後の問い直し＋初回の持ち込みの見積の一言。**原因の型**: 決まりの上書き（digest ds rule:/correction: で la≠aix）・軸・状況・材料・知識・要確認。文が同じ番は中身の型に数えない。お客様の文は本人の言葉だけ（画像の読み・様式・URL を外す）
- **本番7日（10/15）**: 番 216・穴 151。決まりの上書き 21（前の週 3・two_stage_promise(pickup_unless_ack) 11）／状況 10（2番手 9）／材料 8／知識 4／軸 2／要確認 106（ブレインが走っていない番 33・text_but_aix 21）。手で打った番 20→57
- **今日の型**: 駐車場・洗面台・確認済みの判定・予算オーバー・ペット・繁忙期・2番手 は拾えた。申込の帯（画面の帯は番の記録に無い）・募集なしの後の誘い（10/15 の番は夜の判定の前）は 0。turn_contract の about 等が本番に入ったら axis で照らす（今は 0 番）
- **独立レビュー（10/15）**: 最初の数の約半分は 10/13 01時〜10/14 18時（JST）の 74 番＝下書き・判断が1つも届いていない区間（DeepSeek 障害の頃）→ 8 番以上続く区間は穴に数えず skippedOutage へ。直した後: 番 142・穴 80・決まりの上書き 11（前 1・10/09 97504047 の pickup_unless_ack+search_exhausted→zenryoku_support、10/13 以降 0）・材料 4・状況 3・知識 3・軸 2・要確認 57。2番手の印を絞る・no_brain／初回のあいさつは中身の型に数えない・規則の AIX をスタッフも押した番は上書きに数えない・括弧の無い申込の記入を要旨から外す・お子様／緊急連絡先様の伏せすぎを避ける。外れ率 40%→25%
## 🗂 竹内さんの決定 10/15 のデータ・画面の側（作る人・ブランチ decisions-data-1015・LLM 0回）
- **①書き直す**: `scripts/fix-personal-image-text-stored.ts`（既定は数えるだけ）。全期間のお客様の画像 1,029行 → 書き直す 11行（【物件以外：個人情報の載った画像】へ）・確かめる人の8行を全部含む・お客様以外/物件/見積書の行は 0
- **②入れれるようにする**: `app/lib/pickup-bundle-common-facts.ts`（束の全部屋に共通の事実・全部屋の売上サポの行がそろった時だけ）→ aix/action の pickupFactsNote・aix-template-generate の2通目の材料。画面は画像ごとに行 ID を持ち回す（`pickupIdsForSentFiles`）。戻す PICKUP_COMMON_FACTS=off／NEXT_PUBLIC_PICKUP_IDS_PER_IMAGE=off
- **③入れる**: `scripts/fix-property-names-stored.ts` の既定を vision＋backfill に（--sources=vision で旧）。backfill の直す 128行・119種類
- **④それで**: 居住中で日付なし → 「退去予定のお部屋となります！！」のまま（変えない・コメントに記録）
## 🧭 営業マンの思考: 保留の番の「柔らかい次の一手」（10/15 作る人・竹内さん7番・ブランチ sales-mind-1015）
- **差の型**（`scripts/audit-sales-mind.ts`・竹内さんの手打ちの営業の番・LLM なし）: 30日 107番の直さず送れた割合 迷い 17%・押し引き 0%・提案への反応 40%・条件 53%。迷いの番を読むと、保留（検討します・相談してまた連絡・帰ってから見ます）でブレインの方向が「検討を見守る待ちの姿勢で締める」（ルール⑧）・「押さずに待つ」（迷いの返し方）＝**ブレインに無い**型。60日の他の型（新着待ち↔今すぐ再ピックアップ 15・確認の約束の足し引き 21/11 等）は既に出し切り・本質の担当が手当て中
- **率**（`scripts/audit-hold-soft-next.ts`・180日 54番）: 竹内さんは扉の文に「お気に召されましたらご都合よろしいお日にちにお部屋ご案内」を添える 今ご内覧頂けるお部屋 17/36（47%）・確認の保留 6/11・退去予定 2/15・従業員 5/33
- **直し**（`app/lib/hold-soft-next.ts`・戻す HOLD_SOFT_NEXT=off）: ブレインの毎回の材料（訴求のタイミングと同じ場面・部屋の読み）・ルール⑧の型と但し書き・迷いの返し方の但し書き／返信はブレインが方向に書いた時だけ1文を渡す（holdSoftReplyNote）
- 前後（YUMA4 再生11番・試験 YUMA5 待って・閉じる13問・DeepSeek のみ）: 結果は報告の表。物差しの監査は scripts/audit-hold-replay-compare.ts
## 🧾 出口の監査の残り #7・#9〜#12 をブレイン基準に（10/15 作る人・ブランチ audit-rest-1015）
- **物差し** `scripts/audit-rest-1015.ts [--part=hint,opener,notes,override,relax,check,gates] [--from=]`（読むだけ・30日・竹内さんの実送信と押した AIX で比べる）
- **#7 自動の replyHint**（bg-async・画面の再生成・generate-draft-bg がお客様の文の語で作る手がかり＝指定生成モード「全ルールの上書き」・AIX の注記と本文の安全も外す）: 当たり 263・ブレインの判断あり 100・その時ブレインの AIX 55（押した 16）・中身がぶつかった 9番で竹内さん=ブレイン 8／手がかり 1 → 呼ぶ側が replyHintAuto を付け、本質がブレインの番は材料の注記（✨のスタッフの指定は今まで通り）。`app/lib/reply-hint-auto.ts`。戻す REPLY_HINT_BRAIN=off
- **#9 冒頭**: ブレインに reply_opener を決めさせていたのに meta に写していなかった（本番 last_brain_meta 231会話で 0＝生成・最終チェック・出口のどれにも届いていない）→ 写す（normalizeBrainOpener）・判断ログの要点 digest.op・出口の開口語の決定をブレインの値に（初回・1日1回・お待たせ・竹内さん名指し openerStrict は安全の線で残す）。決定論の開口語×竹内さん 127通: 許可の内 117・外 10。戻す BRAIN_OPENER_META=off。JSON の見本に鍵を足すと DeepSeek のブレインの向きが揺れた（q061 3回とも保留寄り）ので既定は足さない＝鍵なしでも出す（3/3）。足す BRAIN_OPENER_SCHEMA=on
- **#10 確定・最優先の注記**（新条件・入居時期・在庫質問）: 新条件の注記 45番・竹内さん 10番で型に従わない 6番は語の誤爆（日程の確定・内覧キャンセル・見積と入居日の依頼）で竹内さんはブレインの向き → 本質がブレインの番は「材料・型の候補」に（`app/lib/fixed-content-notes.ts` demoteFixedNote）。戻す FIXED_NOTE_BRAIN=off
- **残した物（決まりが正しい・または下げ済み）**: AIX の種類の規則は 10/14 以降 two_stage_promise 規則=スタッフ 5・ブレイン 0（search_exhausted は 30日でブレイン正 10・規則 2 だったが 10/13 B-1 で下げ済み）／stripPreemptiveRelax ぶつかる 6番・竹内さん 1番は書かない／AIX の出口のゲートの決め打ちの置き換え 30日 4番だけ／AIX の仕上げ（finalize）は人の実送信で変わる 0通の確認済みの表層の直し
- **竹内さんの判断待ち**: check_pattern（物件確認した のピッカー）を決めた番 7・押した値と同じ 1・違う 6（どれも持ち込み物件＋条件の質問でスタッフは募集状況が先）。ブレインは check_pattern を出さない＝決まりだけで決まる
- 試験（DeepSeek・YUMA2・関係12問・--draft --auto-hint 新設・1回）: 道 9→9・下書き合格 7→6（q007 は揺れ＝3回で 1/3 同士・q061 は鍵を外して 2/3）。費用 約$1.1・Claude 0
## 📅 資料の古さ・当て方の統合（10/15 作る人・ブランチ stale-and-match-1015）
- **当て方の統合**: 保存した読みを1通目の物件に当てる建物の当て方（鍵の一致・濁点違い・号室付きの名前・先頭の飾り・同じ長さで1字違い）を `app/lib/saved-read-building-match.ts` の1つに（second-material-saved-read・recommend-vacating-source の両方から）。号室のそろえ方は呼ぶ側のまま。両テスト・監査2本の出力が前後で同一
- **資料の古さ**（竹内さん 10/14「1週間以上前に送った物件を言われたら念のため募集状況を確認」）: 60日の数え（`scripts/audit-stale-material.ts`・LLM なし）＝こちらの物件を引用/名指しで空き・内覧・申込・初期費用を聞いた番 74、資料（送った・オススメ・物件確認の一番新しい物）から 0〜3日 58・3〜7日 6・7日以上 10（約1番/週）＋名指し無しの「まだ空いてますか」で7日以上 7。7日以上の空きの質問は竹内さんが4中3で確認・2番が申込あり/募集終了。①売上サポ3日内 1/10・②SUUMO URL 1/10 しか無い → ①②は作らず印だけ
- **入れた**: `app/lib/stale-material.ts` が台帳の文（property-thread の ▶ の物件の下）に「資料が古い: M/Dに資料をお送りしたきり（N日前）…竹内さんの方針」の1行。こちらの物件・聞く事が空き/内覧/申込/初期費用（値下げ含む）・その後に募集終了が分かっていない時だけ。確認するかはブレイン（決定論で AIX を変えない）。戻す STALE_MATERIAL_NOTE=off・線 STALE_MATERIAL_DAYS（既定7）。主語の無い番（turnReferent）には出ない
## 🔍 ブレインが根拠の足りない時だけ追加で調べる（10/15 作る人・設計知見 56ecf24a・ブランチ brain-deep-check-1015）
- **洗い出し** `scripts/audit-brain-deep-check.ts`（LLM なし・30日）: ブレインが約束・確認の約束・聞き返しに倒れた番 189／分析した番 1,992（9.5%）。大半は物件の持ち込みの募集状況（AIX が正しい）。資料で答えられる型の問い 17（0.9%）・目で読んで手元に答えがあった 4〜6（入居可能日＝送った資料の退去予定・水回り＝間取り図・前日の会話＝火災保険はサポートに含む・内覧の車＝近くのパーキング・保証人）。材料が無く人も確認の約束 3（駐車場・子ども・ペット）
- **動き** `app/lib/brain-deep-check.ts`＋`-server.ts`・brain-core の1回目の後: ブレインの asks[].gap（material/staff）が主・網は gap の無い時だけ（約束か確認の AIX の依頼×資料で答えられる型×お客様の文も質問・管理会社しか知らない事の語は外す）。ブレインの言い換えと current_property で材料の関数を引き直し＋古い履歴の該当行（型の語・型の無い依頼は言葉の語）。新しい材料がある時だけ2回目・**返信で答えた依頼が増えた時だけ2回目を使う**（空振りで AIX の種類・2段の印を揺らさない）。digest.dc に記録。戻す BRAIN_DEEP_CHECK=off／網だけ BRAIN_DEEP_CHECK_NET=off
- 試験（DeepSeek・YUMA3・関係21問・1回）: 前 道 11・答え方 10 → 後 道 13・答え方 13。かけた 2/21・2回目を使った 0（入居時期はブレインが「入居日の確定は AIX」のまま）。悪くなった q064 q115 は off でも同じ（3回の過半数 on/off とも 1/3・0/3）＝揺れ。誤って言い切った 0（q149〜q151）。調整前（採用の線なし）は2回目6・aix→promise で2段の印が消えた2問
- 本番の見込み: ブレイン 約68回/日（Sonnet 5.5・1回 約$0.06）×かける率 1〜3% → 1〜2回/日・$0.05〜0.12/日。かけた番は材料の引き直し最大12秒＋1回分の待ち
- **確かめる人（10/15）**: 2回目は調べた依頼の外の約束・AIX が減らず AIX が同じ時だけ採る・確認の AIX だけ・管理会社の事の語を30日の取りこぼしで追加・gap 欄だけ止める BRAIN_DEEP_CHECK_GAP=off。gap 欄 on/off（関係しない10問・DeepSeek 1回ずつ）: 道 5→7・合格 5→5＝悪くならない
- ⚠ 試験の穴: 送った画像の読み（sent_image_properties・PK が image_url）は試験の会話に写らない＝「送った資料に答えがある」番は試験で再現できない
## 🎯 全力サポートの候補・了承の返事をブレインの値のまま出口へ（10/15 作る人・ブランチ zenryoku-ack-1015）
- **全力サポート**: 「他まだありますでしょうか」を規則 not_pickup_turn が質問として物件の AIX ごと返信に戻していた（q102）→ 他の物件・新着の問い・候補の番は消さない。2つ目は候補1つの値で足す／外す（splitFinalAlts）。候補を meta.llm_raw.zc・digest.zc に記録。試験 1/6→3/6。戻す ZENRYOKU_CANDIDATE_EXIT=off
- **了承の返事**: ack_form を決めた了承だけの番で、場面の型・往復文脈・姿勢の締め・必ず含める内容・WE DO・確認約束の禁止・最終チェックが逆を渡していた→ 1つの値（ackFormShapeLine）にそろえた。竹内さんの形に固定した試し 19番: 従った 14/18→17/18・同じ形 15/19→18/19。戻す ACK_FORM_FOLLOW=off。ack_form 自体は ACK_FORM_BRAIN=on の時だけ（本番 0）
- 物差し `scripts/audit-ack-form-takeuchi.ts`・試し `scripts/yuma-ack-form-follow-test.ts`（YUMA5）・設計知見の案 scripts/kb-zenryoku-exit-1015.json・kb-ack-form-follow-1015.json（未投入）
## 🧹 小さな直し（10/15 作る人・ブランチ small-fixes-1015）
- **使った額の見張り**: 週の見張り（reading-audit-weekly・月曜 JST 9:40）に llmSpend（`app/lib/llm-spend-audit.ts`・llm_usage_logs を読むだけ・単価は llm-price.ts）。日ごと×Claude/DeepSeek/Jev・本番/手元・前の週との差。印: 週が前の週の1.5倍超かつ+$10／Claude・DeepSeek 別も同じ／1日が前週の1日平均の3倍超かつ$10以上（9/24〜10/14 の揺れ: 1日 $8〜$69・週 $184→$247）。10/15 時点の印「DeepSeek 2.14倍（$72→$154・手元 $171 が大半）」。手元 `scripts/llm-spend-audit.ts`。戻す LLM_SPEND_AUDIT=off・線 LLM_SPEND_ALERT_RATIO／_MIN_USD／LLM_SPEND_DAY_RATIO
- **✨2通目の退去予定の材料**: 竹内さんが2通目に退去予定を書いた番（60日 66番）で売上サポの行（property_pickups）があるのは 4番だけ＝材料の出どころは送った資料の画像の読み（sent_image_properties.facts.status=move_out_planned・vacancy_date）。aix-template-generate が本文・売上サポの行で決まらない時に引く（退去予定と読めた時だけ・材料に渡すだけで出口の一文の足しはしない）。届く 25→31（読みが2通目より後に書かれた番 6・資料の読みに現況が無い 11 が残り）。`scripts/audit-recommend-vacating-source.ts`。戻す RECOMMEND_VACATING_SENT_IMAGE=off。1通目（aix/action）は手を付けていない（別の担当の AIX の材料）
- **英字の物件名**: 「GRAN TOYONAKA 102号室」が「TOYONAKA」になる切り出し（空白を含まない名前＋号室の正規表現）を `app/lib/latin-name-head.ts` で頭を戻す（待ち合わせ・内覧の物件の先入れ・customer-mindset・draft-fact-grounding）。スタッフの文180日 2,164か所で欠け 189→0。戻す LATIN_NAME_HEAD=off
- **物件名の直しの残り3行**: 地名を直した名前が帳簿に無い時に止まり、次に回すと series で直る2段だった（セレニティプラン雑賀→難波→セレニテフラン難波）。1回で着くように（PROPERTY_NAME_FIX_CHAIN=off）。親が `fix-property-names-stored.ts --apply` で 3行。別件: sent_image_properties の source=backfill（1,543）は直しの対象外で、直せる行が 128 ある（竹内さんの判断待ち）
- **設計知見の食い違い**: 4d950c47（号室の0を消すのは誤り）× f7c8b201（全部で外す）→ 注記の行 `scripts/kb-room-zero-note-1015.json`（親が kb-insert）
## 🧠 物件検索ブレインの読みを AIX へ（10/15 作る人・ブランチ aix-property-brain-1014）
- **洗い出し**（30日・LLM なし）: 返信の下書きは物件の中身をほぼ書けている（竹内さん手打ち163番で足したのは6番）。AIX は材料の有無が壁＝物件オススメ 239押下で売上サポの行 15%・送った資料の保存した読み（sent_image_properties.facts）64%。物件ピックアップは画像を上げ直すので行と結べない（手渡しの束のまま送った時だけ）
- **つないだ**: 物件オススメの2通目（✨）で売上サポの行が無い時、保存した読みの駅・築年・敷礼なし＋お客様の希望との合う・満たさない（`app/lib/second-material-saved-read.ts`・`SECOND_MATERIAL_SAVED_READ=off` で旧）。材料が届く2通目 4→33/60。礼金ありの読みでは止めない（12中4が実送信「敷金礼金なし」）
- 前後（YUMA・DeepSeek 3番×2回・$0.14）: 竹内さんの実送信との近さは揺れの内（0.455→0.466）。間取り・家賃まで渡すと長くなる（0.48→0.46）ので外した。測り `scripts/audit-second-saved-read.ts`
最終更新: 2026-10-14
## 🖼 お客様が送った物件（画像・URL）を物件検索ブレインへ・個人情報の画像は線で止める（10/14 作る人・ブランチ customer-images-1014）
- **物差し** `scripts/audit-customer-sent-properties.ts`（LLM なし・180日 お客様の画像 1,023・URL つき 708）: 受け取った時点の仕分けは既にある（見出し・本人確認書類 111・書類 16 は種類だけ）。読み取り前の「[画像]」434 は 6〜8月の昔の行（9月以降 1）。物件の画像 362（値が取れる 357）・物件の URL 543 は🌟・判定・好みの学習のどれにも入っていなかった（転送 0）。お客様の画像が DeepSeek の読み取りの表（sent_image_properties・image_details）にある数 0
- **見つけた道**: 毎週の好みの読み（pref_read_customer・DeepSeek）が発言を画像の書き起こしごと渡していた（456行・個人情報の語つき 4）→ 物件は値だけ・それ以外は見出しだけ（CUSTOMER_PREF_IMAGE_GATE=off で旧）。【種類不明】で全文が残る重説の写真（お客様の氏名つき）→ 受け取りで書き起こしを残さない（IMAGE_PERSONAL_HINT_DROP=off）
- **転送** `customer-sent-property.ts`（線: 物件の見出しだけ・個人情報の指紋が1つでも当たれば落とす・種類不明は通さない）→ `pickup-rank.loadRankConditions(…, convIdEff)` が🌟の条件の外に「お客様が自分で送ってきた物件」のブロック（値＋前後20分の一言・伏せ字）。向きは DeepSeek が一言から読む。申込の線より後だけ。SUUMO のページは30日以内を最大2件・3秒（CUSTOMER_SENT_PORTAL_FETCH=off）。全体 CUSTOMER_SENT_PROPERTY=off
- 見本（作り物・DeepSeek 3回・Claude 0）: 材料なし [2,3,1] →「高いので無し」の一言つきの似た物件を渡すと [3,1,2]。好きの一言は同じ1位で変わらず
- 残り（竹内さん判断）: 種類不明のまま書き起こしが残る 振込の控え（振込人名つき）・会員 ID の画面 → 受け取りの指紋を足すか
## 🔁 返信側の残り（10/14 作る人・ブランチ reply-followups-1014）
- **決定 C をブレイン基準に**（P0 9eb6aa9c ②・見直し役の指摘）: 規則（rule:ack_after_promise_reply）が LLM の物件 AIX を null にしていた → 網（ack-exhausted-reply.ackAfterPickupTurn＝お礼・了承だけ×台帳の最後の約束がピックアップ×確認・見積が残っていない）で今の番を見つけ LLM の前に「今の番（材料）」の1行。規則は aix の欄が無い時の網だけ・ブレインが AIX を選んだら上書きせず demoted_overrides（ACK_AFTER_PROMISE_BRAIN=off で旧）。約束の材料（staffPromiseMaterialLine・pickupReadyMaterialLine）の「お礼・了承なら AIX」に決定 C の但し書き。出し切りの後の条件の足しも同じ形（EXHAUSTED_CONDITION_BRAIN=off で旧）。試験（DeepSeek・q094 q110 q112 q003 q004 q006 q007・前後1回）道 6/7→7/7・本質（LLM の最初の答え）も決定どおり（q112 q006 q007 物件 AIX→返信・q094 AIX のまま）
- **敷金の単位不明の印**: facts.deposit_unit/key_money_unit="unclear" を契約条件の材料に（route=confirm＋候補・言い切るか確認かはブレイン・allInMaterial にしない）・下書きの照らしは値を外す（「敷金2ヶ月」を根拠ありにしない）。DEPOSIT_UNIT_UNCLEAR=off。本番の印の行は今 0
- 見積書送付の後の行を a43ade78（2通目はご査収のまま）と別の対象と明記／間取り図の読みはキッチンの形・向きを字がある時だけ（material-plan-v4・MATERIAL_PLAN_TEXT_ONLY=off）
- 設計知見の案: scripts/kb-answer-brain-1014.json（区切り1〜6）・scripts/kb-ack-after-promise-brain-1014.json（b0be2568 の書き直し・決定 C のブレイン基準・単位不明）。DB には未投入
## 📥 スタッフしか知らない事を AIX の入力からブレインへ（10/14 作る人・ブランチ capture-staff-info-1014・設計知見 37af1885）
- **物差し** `scripts/audit-staff-info-capture.ts`（LLM なし）: 120日 物件カードの「別の部屋」7番＝次のブレインの今の物件がその部屋 0/6・台帳に募集中の出来事 0/7（状態 alternative を誰も読まない）／上の「別の部屋が募集してた」9番＝記録の名前 0／内覧後の挨拶 9番＝内覧の内容 0／電話をかけるボタン 19回・電話終了後 0回・電話の記録 0
- **直し** `app/lib/staff-capture.ts`: ①台帳 check_alternative・状況 check_available（STAFF_CAPTURE_ALTERNATIVE=off）→ 台帳 0→7 ②上の別の部屋は本文の建物名＋『代わりに案内するお部屋』の号室で記録 ③内覧後: タップ（結果・気に入った点・気になった点・次の動き）→ viewing_report・生成の前に保存を待つ ④電話終了後: タップ＋『記録だけする』→ お客様のメモ kind=call（場面に関係なくブレイン・返信へ・STAFF_CAPTURE_CALL=off）。画面は NEXT_PUBLIC_STAFF_CAPTURE_UI=off で旧
- DeepSeek 見本 `scripts/yuma-staff-capture-test.ts`（YUMA4・前後各1回・Claude 0）: 電話の後「当日どこに」→ 前は会話に無い物件の待ち合わせ・後は記録（駐車場）を踏まえる。別の部屋は前も M1 の空き状況で 502 を言えた番あり（揺れ）
## 🔎 読み取りの確信度のゲート（10/14 作る人・設計知見 56ecf24a「自信が無い時だけ深く調べる」・ブランチ reading-confidence-1014）
- **印**（`app/lib/reading-confidence.ts`・数え `scripts/audit-reading-confidence.ts`＝送った画像の1回目 2,409件 × 売上サポの行）: 物件名＝会話の名前に寄らず、直しが迷った・地名が表に無い・似た名前2つ以上（13.7%・精度 77%。帳簿に無いだけは 37% に出るので印にしない）／号室＝1K・不明・5K3・3077・5字以上・階数超え（2.6%）／敷金＝1〜3 の整数（2.4%・礼金は 22% に出て当たりが少ないので印にしない・READING_CONFIDENCE_KEY_MONEY=on）。どれか 9.2%
- **調べ方**（`reading-gate-server.ts`・sent-image-record の照合の後・今読んだ1件の画像だけ）: ① 売上サポの行（rent_observations）と照らす＝名前は賃料・㎡・間取りで1つの建物に決まり名前が似ている時（栄養→栄美・輝渡→難波）・敷金は同じ部屋の行（2→20,000円）② 決まらない欄だけ全体＋4分割の拡大で1回読み直す（`reading-recheck-server.ts`・DeepSeek・入力 約4,200・$0.00065/回）③ 敷金が決まらなければ facts.deposit_unit="unclear"＋候補（ブレインの材料に渡すのは返信側の担当＝読み側は印を付けるまで）
- 見本 34回（$0.016）: 敷金の単位の取り違え 2/2 直る・月数5件は確かめて変えず・名前 2件直る（アーネックス御幣筋本町→アーバネックス堺筋本町）・号室 1K→403・3077→307・誤って直す 0。読み直しは読み取りの約 8.5%（約3回/日・$0.002/日）
- 竹内さんの判断待ち: 地名の無い名前（片仮名・英字だけ）を賃料・㎡・間取りで直す＝5件・誤り 0（目視）→ PROPERTY_NAME_ATTR_FIX_PLACELESS=on（既定 off）
- 戻す: READING_CONFIDENCE=off（全部）・READING_RECHECK=off（LLM だけ）・PROPERTY_NAME_ATTR_FIX=off（名前の照らし）
## 🔁 AIX の後の文（✨テンプレート）と「返信なのに下書きが無い番」をブレイン基準に（10/14 作る人・ブランチ aix-after-reply-1014）
- **物差し**: scripts/audit-aix-after-text.ts（AIX を送った直後15分以内にスタッフが打った文 × 画面にあった材料＝✨・🟣・下書き）・scripts/audit-reply-no-draft.ts（audit-split-reply-aix の --out × line_watch_turns・10/01 以降だけ理由が分かる）・scripts/audit-recommend-cta-takeuchi.ts。30日 AIX の後の文 340番（竹内さん 168: 材料あり 47%・直さず 5%・似ている度 0.66／10/08 以降 30番: 材料 87%・0.68）
- **原因1（材料が届いていない）**: AIX の1通目の送信で画面が suggested_aix_meta を消し、✨ 2通目は __SHOWN__ の時しか last_brain_meta から戻さない → 10/08〜 ✨ 51回中 49回 brain=none（42回は新しい判断があった）。brain-meta-load の opts.afterStaffSend で同じ線で戻す（AIX_TEMPLATE_BRAIN_RESTORE=off）。今の DB のスタッフの番 92会話でブレインあり 8→56
- **原因2（件数の線が場面を上書き）**: 比較の場面（scenario=compare）なのに件数（ブレインが無い時は AIX の送付の回数）≤1 で出口が「お送りさせて頂きましたお部屋の中でも」を消す。30日 ✨ compare 37回中 sent≤1 の 9回が全部消えていた（竹内さんは束の3時間以内・🌟が束の中で 17/22 比較の形）。場面がある時は件数を使わない（COMPARE_FRAME_SCENARIO_FIRST=off）
- **原因3（下書きの規則がブレインを上書き）**: bg-async の締めの後・連絡待ちの規則 → ブレインの判断がある時はブレインで（「返信不要」の時だけ止める・BRAIN_DRAFT_SKIP=off）。brain-sweep でブレインだけ走った番は下書きを作っていなかった → ブレインが返信なら draft_pending_at に載せる（BRAIN_SWEEP_QUEUE_DRAFT=off）。10/01〜10/14 の手打ちの番 69: ブレイン AIX 25（残す）・下書きはあったが送った例に無い 24（画面）・ブレインだけ 17（うち sweep 5）・[返信不要] 1
- **入れない（既定 off）**: 物件オススメの2通目の締め「決められない→誘導」（RECOMMEND_CTA_TAKEUCHI=on）。竹内さんの誘導率 57% には合うが1番ごとの一致 53%→54%・採点/反応/sig/1通目/新着/内覧のどれも竹内さんの誘導の有無を分けない＝材料が分かってから
- 人の文に AIX の中身がある番（30日 24・竹内さん 7）: 下書き×送信 8 で直さず 0・似ている度 0.48。中身はスタッフだけが知る事（入居時期・募集終了・予定）＝AIX【物件確認した】の道。手打ちを整える道は作っていない
## 🔤 物件の読み取りの仕上げ（10/14 作る人・竹内さん 10/14 の決定 1〜7・ブランチ reading-finish-1014）
- **区切り1 日本語の漢字（P0 89bc2c3e）** `app/lib/ja-kanji.ts`: 読み取りの指示（物件名・条件の行・書き写し・文字層・画像で分析 sheet-v9・物件確認の Haiku）に1行「日本語の漢字（日本の字形・新字体）で書き写す」（中国の字形の例は書かない＝d6d4d331）。出力は parse の所で決定論で日本の字形に（Shift_JIS に無い中国の字形 約400字＋日本の資料で使わない繁体字 區驛樣號 等・互換漢字/康煕部首は NFKC。名前に普通の旧字 淺龍澤濱萬條眞髙﨑國 は直さない）。保存済み 379行・2,174字（大半は ⽉⾻⼊ の部首の字・戶內）→ `scripts/fix-reading-kanji-stored.ts`（数えるだけ）。戻す JA_KANJI_NORMALIZE=off
- **区切り2 物件名の化け** `app/lib/property-name-fix.ts`（純関数）＋`property-name-ledger-server.ts`（帳簿をその場で引く）: 地名の表（osaka-geo の駅・町名・区市＋資料の文字から覚えた並び 59）・帳簿（資料の文字 text／スタッフ staff 2回／共有 3回で信頼）・化けの癖の表（`property-name-confusions.ts`＝生成物・地名の並び 30・字 6: 賀→波 雑→難 渡→波 鶴→難 雜→難 木→本）。直すのは候補が1つ・区別の印（数字・ローマ数字・方角・棟/館の印・第二）が同じ・地名の違いは「似ている」（1字・半分以下・字の癖）時だけ。読み取りの名前 1,592種類で 直す 166・確かではない（そのまま）346・誤って別の物件 0（同じ会話の資料・共有に読んだ名前の方が出た数＝0）。つないだ所: 送った画像の記録（sent-image-record）・AIX 物件確認の物件名の先入れ（/api/extract-vacancy-date）・駅の名前は確かな直しだけ（大國町→大国町）。本番の引き（ilike）は全部の帳簿より控えめ（220件で別の名前にした 0）。表を作り直す `scripts/build-property-name-ledger.ts --write`・保存済み `scripts/fix-property-names-stored.ts`。戻す PROPERTY_NAME_FIX=off
- **区切り3 号室** `app/lib/room-no.ts`: 先頭の0を読まない（00201→201）・化け（1O1→101）。読み取り・AIX の記録の名前（画面の欄も）・物件確認の欄・売上サポの表示・見積書の申込誘導の文・照合（property-name-loose）。保存済み 送った物件 281・送った画像 528・AIX の名前 71行（`scripts/fix-room-no-stored.ts`）。売上サポの行 492 は拡張の重複の見分けがあるので表示だけ。戻す ROOM_NO_CANONICAL=off
- **区切り4 金額** `scripts/audit-reading-amounts.ts`（送った画像の読み取り × 同じ部屋の売上サポの資料・368組）: 賃料 358/368・管理費 363/368・敷金 346/349・礼金 345/362。直せる型＝「2万円」「20万円」「5.5万円」を 2・20・5.5 と書いた（12以下は月数と読む）→ 指示に「万円は 10000 倍した円」・安全の線 `app/lib/reading-amounts.ts`（円の値が 1,000 未満→×1万・月数が3を超え万円と見ると賃料の3倍以下→円）。礼金 345→347・誤って直した 0。読み直し4枚（DeepSeek・$0.002）で 敷金・礼金の取り違え 6→1。戻す READ_AMOUNT_GUARD=off
- **区切り5 SUUMO** 数え（`scripts/audit-portal-listing.ts`・120日）: SUUMO の共有文（名前つき）202・athome 9・名前の無い共有文 33・スクショ 103・**URL だけ 211（どこでも読んでいなかった）**。`app/lib/portal-page-read.ts`＋`/api/portal-page-read`: SUUMO のページを開いて建物名・家賃・間取り・駅（LLM なし・1回3件まで・1時間覚える・404＝掲載終了）→ AIX の物件名の候補の最後に「〇〇（SUUMO のページ）」（表示だけ・先入れしない）。試し12件: 読めた 3・掲載終了 4・断られた 5。名前の無い共有文を駅・家賃・間取りで売上サポに結ぶ（`portal-listing-match.ts`）は 60件中 1つに決まる 2・うち1件は一覧のスクショ＝つながない（数えるだけ）。戻す PORTAL_PAGE_READ=off・NEXT_PUBLIC_PORTAL_PAGE_READ=off
  - 返信の担当へ（直しはしない）: ポータルの URL を受けた番（AIX でない返信）87件で 下書き＝実送信 34・似ている度 0.81。「かしこまりました」下書き 33／実送信 22、「ありがとうございます」下書き 23／実送信 34（竹内さんはお礼から入る）
- **区切り6 見張り** `/api/cron/reading-audit-weekly`（月曜 JST 9:40・CRON_SECRET・cron_run_logs）＝`app/lib/reading-audit-server.ts`（$0）: 漢字・物件名の化け（残った・スタッフの欄に入った）・号室の形・金額の答え合わせ・入居時期を退去予定にした行。手元 `scripts/reading-audit.ts --days=7`（10/14 の直前7日: 漢字 8行・化け 3＋スタッフ 1・号室 27・賃料 4/55・礼金 4/54・退去日 0）。落ちた時に知らせる案: alerts がある週だけ LINE のスタッフグループ（notify-suzuki と同じ LINE_STAFF_GROUP_ID・はんばんちょうのトークン）に1通「読み取りの見張り: 〇〇 N件」＋ AIXツールの見張りの画面に cron_run_logs を出す（未実装・竹内さんの判断待ち）
- **案だけ（7 資料の古さ）**: お客様が 7日以上前の資料の物件を聞いた時（ブレインの current_property の資料の時刻＝送った画像の sent_at・売上サポの created_at・sent_properties.recruitment_checked_at）で、問いが空き・内覧・申込・初期費用の時だけ「念のため募集状況を確認」。安い順: ①同じ部屋の新しい売上サポの行（拡張の検索で3日以内に出ていれば掲載中）②SUUMO の URL はページを開き直す（404＝掲載終了）③どれも無ければ 2段の約束（確認させて頂きます→AIX【物件確認した】）。決定論は材料の印（stale_material・日数）だけにし、言うかどうかはブレインが決める（P0 9eb6aa9c）。先に 60日で「7日以上前の物件を聞かれた番」と「その時スタッフが確認の約束をした率」を数えてから入れる
## 💬 お客様の質問に答える返信の改善（10/14 作る人・竹内さん 10/14「答えに要る事実が届かずブレインが確認の約束に倒れる・出口の規則が正しい文を消す・出口のゲートはブレイン基準でない」・ブランチ answer-brain-1014）
- **区切り1 記録の穴（e28c4ab2）**: 出口ごとの変化（消えた文・足された文・理由）を tpo_debug.postprocess.exitEdits に（gen1・gen2・final_check_revision＝書き直しの引き金のコードと書き直しの後の applySurfaceFixes・gen 0＝最終チェックの後の掛け直し）。app/lib/exit-edits.ts・EXIT_EDITS_LOG=off。送った例の tpo_debug（14日 412行中 38%）は、画面から来ない時に会話の ai_draft_check が同じ番（下書きの hash・お客様の発言／連投の最後の1通の hash＝context_last_hash）の時だけ補う（app/lib/tpo-debug-fallback.ts・TPO_DEBUG_SERVER_FALLBACK=off）。欠けの多くは下書きの無い手打ちの番＝補えない
- **区切り2 出口のゲートをブレイン基準に（6f498ab1）**: app/lib/redeclare-gate.ts。見積作成宣言の繰り返し＝見積は物件ごと（aix_usage_logs.property_names×ブレインの今の物件）・7日の窓・費用の質問（物件の参照なしでも）で解除／空室確認の再宣言＝同じ物件の確認だけ・空室の話題の文だけ（「管理会社」の語を外す）・結果の報告（させて頂きましたところ・〜とのこと）を除外。消さない: ブレインの本質に見積／確認の約束か AIX・AIX【見積書送る】【物件確認した】・contractProtectsSentence・新しい相手への約束（他のお部屋・お送り頂けましたら・新着・〜も一緒に・送った物件と別の物件名）。残す線: 二重の約束（直前のこちらの文が同じ約束）・送っていないのに送ったと書く文。実送信（手打ち30日 1,281通・scripts/audit-redeclare-gates.ts）で人の文を消した 見積 未来20・報告28／空室 未来20・報告8 → 0。下書きで2つの規則が消した19文（45日）は 新で消す1・残す18（うちスタッフが送った4は全部残す・送らなかった14の多くは「管理会社に確認」の別の話題・お客様が送った物件の確認＝線の通り）。#8: 最終チェックの block の道でも文体の指摘を書き直しに渡さない（FINAL_CHECK_BLOCK_STYLE_SKIP=off）・閉じる番の ADD_CODES に EMPTY_CLOSER・SPLIT_ACK_REPLY・PROMISE_ECHO_MISSING／#13: applySurfaceFixes でペットの言い回しだけの時も本文へ戻す。戻す REDECLARE_GATE_BRAIN=off
- **区切り3 物件資料を物件検索ブレインで解析して答える（8e2875ab）**: app/lib/material-question.ts（網＝間取り・水回りの配置・広さ・階・向き・収納・キッチン・画像の通は外す）＋material-answer-server.ts（対象＝送った物件（equipment と同じ決まり）＋ブレインの主のお部屋・読み取り＝送った資料の書き写し image_details・売上サポの間取り図の読み property_sheet_facts・その場の間取り図の読み（横長の資料は間取り図の枠を3倍・室内写真の枠を2倍に切り出し・mplan|<url> で保存して使い回す・階は図から使わない・漢字は日本の字形に直す））。ブレイン（brain-core の材料）と返信（generate-reply の注記・staffSourceText・contractMaterialFacts）に同じ文。055d4212（洗面台とトイレ一緒か）: 図の読み 3/3 で「トイレと洗面台が同じ空間（アメリカンセパレート）」（直す前の読みは独立と誤読）・独立の物件（Alivis新町）は独立のまま・図の無い資料は不明。YUMA 再生（DeepSeek）: 材料なし＝下書き「確認させて頂きます」1・作り話のアメリカンセパレート1／材料あり＝ブレインの本質も下書きも資料のとおり 5/5。60日の答える番 1,709 で網が当たる 18（多くはブレインが決める余地のある問い）。戻す MATERIAL_ANSWER=off・MATERIAL_ANSWER_READ=off
- **区切り4 入口の残り（6e46e633）**: #4 冒頭は reply_opener と実送信（BRAIN_OPENER_FREE=off）／#5 見積の直後の申込誘導の必須を実送信の率に（竹内さん 見積書送る 153回: 5分以内に内覧のご案内 46%・申込の語 25%）・#6 申込経験者の訴求文を外す（BRAIN_ENTRY_TRIM=off）／#7 来阪の枠の固定を外す（BRAIN_RAIHAN_SLOT=on で旧）・ルール②は「コード側が入れる」に・枠 8（BRAIN_AVOID_TOPICS_MAX）・must_not の例文を外す／#9 update-knowledge の評価文の principle を imp 6 に（UPDATE_KNOWLEDGE_PRINCIPLE_IMP）・ブレインの重要原則と返信の RAG（principle 8〜9）から評価文を外す（app/lib/principle-eval.ts・PRINCIPLE_EVAL_FILTER=off）・ブレインの見出しを knowledgeHeading（BRAIN_PRINCIPLE_HEADING=off）。上位10件は今 imp10 の決まりなので変わらない（上位60件中 48 が評価文）／#10 customer-state を「記録から作った値（参考）」（CUSTOMER_STATE_REFERENCE=off）／#11 履歴を月日＋時刻・今の時刻（BRAIN_HISTORY_TIME=off）／#14 ブレインの指示に漢字の1行・ブレインの文と生成の出口（applySurfaceFixes）で中国の字形を直す（app/lib/japanese-glyph.ts・名前と呼びかけの直前は触らない・JAPANESE_GLYPH_FIX=off）。60日の送った例 5,353 で下書きの中国の字形 1（a2d4befd・直した後 0）・人の文の誤直し 0
- **区切り5 会社の事実4つ（竹内さん承認 10/14）**: company-facts.ts に other_company_viewing・student_contract・apply_line_viewing_items・immediate_move_in（聞かれた時だけ・90日のお客様の発言で誤当たりを外した: 即入居の物件を探す条件・内見の日・電子契約）。COMPANY_FACT_1014=off。DB の行は無い
- **区切り6 物差し**: scripts/audit-split-reply-aix.ts（scratchpad から写した）＝人の文に AIX の中身（aix-content-gate.classifyAixContent の根拠の無い文＋スタッフの予定）があれば AIX の番。30日 835番で 24番（竹内さん 7・目で読んで 20前後が正しい）。--no-aix-text で旧
- **区切り7 竹内さんの決定 10/14（設計知見 P1）**: app/lib/ack-exhausted-reply.ts。①約束の直後のお礼・了承だけ＝**ピックアップの約束の後だけ**お礼に短く返信（決定 C・10/14 見直し。確認・見積・交渉の約束の後は約束を果たす AIX のまま＝q094・催促は AIX のまま・ACK_AFTER_PROMISE_REPLY=off。設計知見は scripts/kb-ack-after-promise-c-1014.json で入れ直し・旧 145ef501 は退役）②出し切りの後に条件を足した・言い直した番（condition_change_type＝equip_add/rent_change/layout_change/area_change/multi）＝左右でなく返信で締める（EXHAUSTED_CONDITION_REPLY=off）。試験の正解: q003・q004・q006・q007 を AIX:左右→返信（q001 もっと探して・q002 もっと見たい・q005 見送り は物件を探す番＝左右のまま）
- **試験（DeepSeek・前＝区切り1〜6 の環境変数を全部戻した構成／後＝既定・各2回）**: 8型 58問 ①道 43・46 → 45・45／②答え方 33・35 → 38・35／下書きの合格 29・31 → 35・34。悪くなった問題で2回とも出たのは q133（複数の依頼・見積の依頼＋敷金礼金無し→物件の AIX）。区切り7（12問×2回・ブレインだけ）: ①道 4・4 → 8・8・q110 q112 0/2→2/2・q094（確認の約束の後のお礼＝竹内さんは AIX）は 2/2→0/2＝決定とぶつかる
## ⚖️ ブレインの「返信か AIX か」の判断基準を竹内さんの使い分けに（10/14 作る人・竹内さん 10/13「実際の竹内の LINE の判断ができるように」「AIX か返信か分別」・ブランチ brain-route-judge-1014）
- **物差し**（scripts/audit-split-reply-aix.ts・読むだけ・--route-out）: 30日 839番でブレインの AIX 62%・AIX の番で人が文で済ませた 126。型ごとの竹内さんの最初の一手（60日・竹内さんの番 621）: 条件・物件への感想 116（返信 19／約束 86／AIX 11）・物件の持ち込み 95（12／51／32）・受けだけ（約束の後）63（9／10／44）・その他の問い 53（28／11／14）・費用の問い 53（16／15／22）・内覧の希望 47（18／3／26）・検討中 23（17／4／2）・受けだけ（内覧の段取りの後）21（15／2／4）・延期 10（5／3／2）・時刻の変更 1・遅刻 2。10/08 以降は LLM の物件・確認・見積の AIX に人が約束の文を先に書いた番はほぼ 0（2段の規則は効いている）＝言い過ぎの残りは全力サポート（10/09〜 15番で同じ 1）・内覧調整・待ち合わせ
- **区切り1・2（3c543ba9・379d3e6a）**: app/lib/brain-route-type.ts＋data（型の網・見分け方・竹内さんの数・伏せた手本 224）。**試験で下がる側＝既定 off**（区切り4 0dd17438・入れる BRAIN_ROUTE_TYPE_MATERIAL=on）: 関係6型 54答案 道の合格 材料なし 39・39 → 材料あり 35・37・36。型の網が粗い（内覧の希望で「時刻だけ決めた」と「日時を選んだ」が同じ）・手本が別の道を見せる
- 入れた（既定 on）: 押されない AIX の材料（保証会社 0/10・初期費用の説明 1/5・内覧挨拶 1/5・BRAIN_AIX_LOW_PRESS_NOTE=off）／物件の AIX を直接にするのは約束済みの時だけ（TWO_STAGE_DIRECT_NEEDS_PROMISE=off）
- **区切り3（84356623＋e8ba490a）**: 約束の AIX の差し替え（promise:*）を override-demote の家族 staff_promise に（同じ族なら今まで通り・お客様が中身を書いた番だけ下げる・約束の直後のお礼は果たす AIX のまま・BRAIN_DEMOTE_STAFF_PROMISE=off）／turn-route-guards 6か所を applyOverride に配線（既定は上書きのまま＝下げると 15問 11→9・言い過ぎ 2→4）
- **区切り5・6（93760f7b・4875032c）**: AIX の一覧は全場面でボタン名を全部（BRAIN_CATALOG_ALL_BUTTONS=off）・品質ルール⑥⑦⑧と段階 proposing を事実の材料に（BRAIN_RULES_678_FACTS=off・弔事/病気のキャンセルの線は残す）・【アクション別ルール】から AIX の文の書き方を外す（BRAIN_ACTION_RULES_JUDGE_ONLY=off）。崩れた9問×3回: 15/27 → 19/27
- 試していれない: 全力サポートの規則を下げる（BRAIN_DEMOTE_SEARCH_EXHAUSTED=on）＝出し切り8問 0/8（試験の正解は決定 B の AIX:左右・下げると 2段の約束）。⚠ 下げなくても今の HEAD で 0〜1/8（10/13 の 9/13 から下がっている・この作業の前から）
- ⚠ 竹内さんに確認が要る食い違い: 約束の直後のお礼（q110 q112 の正解は返信・竹内さんの実データは黙って後で AIX 44/63）／出し切りの後の条件の足し（竹内さんの実送信は「新着…出次第お送り」の約束の文 6/15・試験の正解は AIX:左右）
- 試験に竹内さんの番 6問（q139〜q144・返信かAIXか）。試験の道具 scripts/brain-exam-split-measure.ts（答案を分けた物差しで）
- **確かめる人の直し（10/14・183a5ef6 ほか）**: アクション別ルールの振り分けは rule_key の頭（DIFF-POLICY・LEARN-AIX）だけ（本文の語の網は判断の行 7本を落としていた）／⑥⑦⑧の事実の材料は既定 off（BRAIN_RULES_678_FACTS=on で入れる・⑦は直近3通）／直接の物件の AIX はお礼・了承だけの番も可（材料とコードをそろえた）／約束の催促（isPromiseNudge）は staff_promise を下げない／試験の meta.json に switches（構成の環境変数）
- 全力サポートを候補にする材料を強める案（ZENRYOKU_CANDIDATE_STRONG）: 出し切り7問＋1＋新規2 で 6/10 → 4/10・候補は 8番中 1番しか立たない＝既定 off。直しの後の HEAD（強めない）で出し切り 3/7（区切り5・6 の頃の 0〜1/8 から戻った）
## 🎯 AIX の物件名の当たり率の直し（10/13 竹内さん「なぜここができていないのか、原因を見つけて改善」→ OK・ブランチ brain-propname-1013）
- **原因（外れ70件を1件ずつ）**: 表記ゆれ（照合の弱さ）24・ブレインの取り違え 12・お客様の名前の無い持ち込み 8・複数の物件の番 6・別の部屋で答えた 5・時間のずれ 5・記録の誤り 5・読み取りの化け 5
- **区切り1 照合**（property-name-loose.ts）: 号室の形・WEST/ウエスト・旧字・誤字1〜2字・名前の並び。区別の印（数字・ローマ数字・方角）が違えば別。台帳の寄せ方 matchRoomRefs は変えない。戻す PROPERTY_NAME_LOOSE_MATCH=off
- **区切り2 実在ゲート**（current-property-gate.refineCurrentProperty）: URL の番号・仮の名前は通さない。画像の読み取りにしか無い名前を通さない案は 60日で 131番を落とし多くが正しい名前だったので入れず、こちらの本文に書いた台帳の名前×同じ部屋の時だけ表記を直す。戻す CURRENT_PROPERTY_LEDGER_CANON=off
- **区切り3 記録**: 売上サポの handoff の物件名が別の種類の AIX に先入れされていた（未桜 10/9・YUMA 9/27 の原因）→ 同じ種類だけ（NEXT_PUBLIC_PICKUP_PREFILL_SAME_AIX=off）。記録の物件名が本文に出ない時は本文の名前（AIX_NAMES_FROM_TEXT=off・60日 3件・誤り0）
- **区切り4 材料**（property-thread）: 「1番上のやつ・2番目・最後の」＝直前の送付の並び（PROPERTY_THREAD_ORDINAL=off）・内覧の日にちの返事＝日程を出した物件（PROPERTY_THREAD_VIEWING_REPLY=off）
- **区切り5 複数**: current_properties（ブレインの物件を先・台帳の ▶ を後ろ・LLM の出力は変えない）を AIX の候補に並べる（CURRENT_PROPERTIES=off）
- **当たり率（60日・同じ測り方）**: 54%（82/152）→ 区切り1 68% → 1＋3＋5 72%（109/152）。10/8以降 56%→65%。試験（DeepSeek・53問）合格 35→39・current_property 2/6→3/6・悪くなった2問は --repeat=3 で合格（揺れ）
- 先入れの線（90d263b1）に届く形は件数のある物には無い（待ち合わせ×部屋まで 83%）→ 先入れはまだしない
## 🧠 画面の物件名をブレイン基準にそろえる（3-2・10/13 竹内さん「ブレインとぶつかる独立の判断を根本からブレイン基準に」・未桜・ブランチ）
- **やった事**: ブレインの今の物件（current_property＝suggested_aix_meta / last_brain_meta の新しい方・判断した顧客発言の時刻 analyzed_msg_ts が最新のお客様の発言より前でない時だけ）を ①状況の1行の主のお部屋 ②AIX の物件名の候補の一番上 ③【必ず】の確認の約束の物件名 に使う。純関数は `app/lib/brain-property-display.ts`（照合・新しさは `customer-state.ts` の `isBrainPickFresh`・`brainFocusRoom`）
- **【輪】**: customer-state はブレインの入力（brain-core の `getCustomerState(conversationId)`）。`getCustomerState`/`loadCustomerStateInput` の `brainProperty` は既定 false、**画面の経路 `GET /api/customer-state` だけが true**。テスト（brain-property-display.test.ts）が brain-core・生成・見積の引き継ぎ等で渡していない事を文で確かめる
- **①状況の1行**: 台帳のお部屋と同じ部屋・同じ建物の時だけ主（新しい部屋は作らない・似ているだけは寄せない）。これからの内覧の部屋・申込の部屋（記録で決まる相手）は安全の線として残し、違う時は info の食い違い `BRAIN_PROPERTY_DIFFERS`（⚠ずれは出さない）。60日 1425番: 古い判断 91／合わない・記録の相手 399（info 196）／同じ 535／**変わる 400**（次のこちらの本文・AIX の名前で ブレイン正 105・規則正 6（うち同じ部屋の表記違い1＝本当の誤り5）・両方 8・どちらも出ない 281）
- **②AIX**: 候補の一番上に出すだけ（🧠 の印）・**先入れはしない**。当たり率（名前を入れた送信 273件・直前の新しいブレインの物件 vs スタッフの名前）: 全体 54%（82/152・外れ70のうち表記ゆれ20）・一番良い形 待ち合わせ×ブレインが部屋まで 79%（19/24）→ どの形も「外れると空より悪い」（90d263b1）の線に届かず先入れなし。namePrefill はブレインを足す前の候補（`customerPropertyBaseOptions`）を使う
- **③【必ず】**: 本文の「A・B」にブレインの1件が入る（同じ・表記ゆれ・編集距離2）→本文のまま／本文に名前なし→ブレイン（ただし「5件」「まとめて」等の何件もの約束・本文にブレインと違う物件名らしい語・仮の名前「物件no.92」は名前なしのまま）／食い違い→ブレインを先・notes に「本文の名前: 〇〇」。sent_facts の記録は本文のまま（カレンダーの行だけ）。60日 確認の約束 249通: 新しいブレインの物件あり 66（本文のまま 6・名前なしのまま 19・本文に名前なし→ブレイン 41・食い違い 0）。41通を読むと はっきり正しい 15前後・はっきり誤り 4〜6（ブリリアンス→BLANCOSTA・メゾンベルクレール→ブリリアン 等）・残りは答えが無い
- **レビューで③を締めた（10/13）**: 本文に名前の無い約束にブレインを使うのは (a) ブレインの建物名が約束の本文に出る（読み取りが落ちただけ）(b) お客様の今の連投（一番新しいお客様の連投・`promiseBrainContext`）に出て、その連投の共有（URL・画像・動画）が1件以下 の時だけ。それ以外は名前なし（旧の動き）。申込・番手の約束を台帳の申込の部屋に当てる案は入れない（誤り0を優先）。送信より後の発言への判断・お客様の発言が読めない時は使わない。60日の数え直し: 変わるのは 9通（読むと誤り0・次の AIX の名前と表記違いの2通も同じ物件）。AIX の候補は 2件を並べた名前・仮の名前・URL の番号・会話の本文（画像の読み取りを除く）に出ない名前を足さない・見出しは足した時「物件の候補」。1行の主は終わったお部屋にしない
- 戻す: `BRAIN_PROPERTY_DISPLAY=off`（サーバ: 1行・【必ず】）／`NEXT_PUBLIC_BRAIN_PROPERTY_DISPLAY=off`（画面: AIX の候補）。監査: `scripts/audit-brain-property-display.ts --part=prefill|state|promise`
## 📄 物件資料の退去予定日・入居可能日・空室を「欄」で読む（10/13 竹内「退去予定日がどこに書いていて空室がどこに書いているか…読み取る箇所を間違えていた部分も正確に」・未コミット→ブランチ）
- **取り違えの型（実物で数えた）**: ①リアプロ「現況/入居時期 退去予定 / 2026年10月20日」の **/ の後ろは入居時期**なのに退去予定日にした（売上サポの行 90日・この形 250行中 LLM の行 127行／読み口 `vacancyDateFromMaterial` は括弧の退去日つきの行でも入居時期を先に拾い 151行誤り＝ブレインの「10月20日退去予定のため10月21日以降ご内覧可能」の元）②備考・特記・案内方法・カギ所在の「9/30退去予定」「8月末空き予定」を落とす③「解約予定日」「入居予定日 2026/9/中旬退去予定」④特記の内覧可能日が項目に無い⑤`readMoveInMaterial` が「退去予定(10/31) / 相談」の (10/31) を入居可能日の日付と見た⑥AIX【物件確認した】の画像の退去予定日（Haiku に判断させていた）が b1 で入居時期を返した
- **直し（1本の読み手）** `app/lib/sheet-vacancy.ts`（純関数・テスト `sheet-vacancy.test.ts` 39）: readSheetVacancy＝欄ごと（現況/入居時期の前・括弧／/ の後ろ＝入居時期／現況／入居可能時期・入居時期・入居予定日／退去予定日・解約予定日・退去日／備考の「日付＋退去・解約・空き予定」／内覧可能日）。入居時期の日付は退去予定日にしない・入居時期と同じ日付の退去予定は捨てる・現況の欄が空室なら備考の退去日は古い文として出さない・同じ順位で食い違えば出さない・2部屋以上の一覧は決めない
  - 使う所: 書き写し／文字層の読み取りの後 `alignVacancyLines`（property-detail-source.readPropertyDetailFromText・pickupRowDetailPlan）／`vacancyDateFromMaterial`（ブレインの内覧の答え）／`readMoveInMaterial`・`routeContractTerm`（資料の答え）／`moveInFactOfPickup`（AIX の材料に欄で分けた行を添える）／`/api/extract-vacancy-date`（Haiku は欄を書き写すだけ・`app/lib/extract-vacancy-date-prompt.ts`）。前の担当の SHEET_READ_R2（書き写しの指示・normalizeVacancyLines）も取り込み、旬「(10/下)」を落とすのを直した
  - 戻す: `SHEET_VACANCY_FIELDS=off`（全部）・`SHEET_READ_R2=off`（書き写しの指示と normalize）
- **数字**: 売上サポ（リアプロ 2,012行）読み口の退去日 旧 正しい112・誤り151（入居時期136）→ 新 正しい122・誤り0・旧の誤りを分からないに100・括弧の外の文で見つけた69（目で読んで正しい・現況が空室の古い備考の日付は出さない）／保存の行で入居時期を退去予定にした 127→0（`scripts/audit-sheet-vacancy-fields.ts`）。画像12枚の読み直し（`scripts/verify-sheet-vacancy-read.ts`・DeepSeek）前 正しい17・誤り1・分からない5 → 後 22・1・0（残る1＝ジェントリー3 の書き写しが「期日指定(2026年09月上旬)」を「…16日」と読む）。extract-vacancy-date（Haiku 4枚）前 1/4（入居時期を退去日に1）→ 後 2/4・誤った日付0（残り2は分からない＝スタッフが入れる）。スタッフの実送信との比べ（`scripts/audit-sheet-vacancy-vs-staff-sends.ts`）は資料の読み取りがある組 34 で一致10→10
- **レビューの直し（同日）**: 置き換えで情報を落とさない（「新築 空室」の新築・LLM の現況にだけある状態の語・欄と違う入居の記載は「入居の別の記載: 即入居可（資料の別の所）」の行＝読み口は欄の値）／元の文字で日付が読めない時は LLM の「退去予定:」を残す／「〜」の後・予告/不可/時/違約/済が続く日付・来年より先の年は退去日にしない／見出し 空き予定日・空室予定日・退去予定時期・退去時期・明渡し予定と和暦（令和8年・R8.10.31）／LLM で書く scripts（reread・backfill）は `--apply` の時だけ。保存済みの直しで落ちる語 0
- **既存データ**（`scripts/fix-sheet-vacancy-stored.ts`・数えるだけ・--apply は承認の後）: (A) 売上サポの行 781 (B) その画像の image_details 731 は文字層で直せる（LLM なし）(C) 送った画像の image_details 259枚は読み直し（`scripts/reread-image-details-vacancy.ts --since=…`・約$0.5）
## 🧾 AIX【物件確認した】見積書の同封は物件ごとのセット・件数10件まで・ピッカーと文の食い違い（10/13 竹内さん くれあ・未桜）— 黄金ルール
- **見積書を同封する時の並び**: 物件ごとに［資料・見積書の画像（1回でまとめて）→ 費用の文］を繰り返し、最後に確認の結果の文。見積書が1件も無ければ今まで通り。持っていない物（資料なし・見積書なし）は飛ばす。見本＝実送信 S 9/13 の6件・YUYA 9/14 の5件・かぁな 9/11（同じ並び・費用の文は①なし・日割の注記つき）
- **費用の文は新しく作らない**: AIX【見積書送る】（1枚）の読み取り＋組み立てを `app/lib/check-result-estimate-bundle.composeSingleEstimateCostText`／route の `ocrSingleEstimate` に移し、【見積書送る】もこれを通す（文の形は変えていない・テストで1字一致）。見出しの物件名はスタッフが入れた名前（号室の二重は避ける）
- 画面: 生成の後に「送る順番」と物件ごとの費用の文（直せる・空にするとその文は送らない）を出す。旧「見積書テキスト同封」トグルは隠す。押し直しは送り終えた手順を飛ばす
- 戻す: `NEXT_PUBLIC_CHECK_RESULT_ESTIMATE_BUNDLE=off`
- **件数**: 送られた物件数・確認できた物件数とも 1〜10（sanitizeSentPropertyCount も 10 まで）
- **ピッカーと文**（`app/lib/check-result-status-lines.ts`）: 30日の物件あった78通で食い違い4通（申込ありなのに番手の説明なし1＝未桜・会話を合わせる／別の部屋なのに別が無い3＝1件の決まった文に分岐が無かった）→ 直した後0（`scripts/audit-check-picker-mismatch.ts`）。申込ありは足すだけ（実送信最多「現在お申込みが入っており、2番手でのお申込みが可能となっております！！」10通）・1件の別の部屋はスタッフの直しの形「{建物} 別のお部屋ですが{号室}現在募集中となります！！」・残った食い違いは出口で止める（send_hold）。会話を合わせるの確認結果の1行もピッカーから作る（全部申込ありなら「募集中」とだけ渡さない）
- 未桜の件はもう1つ、物件名の欄が別の物件（エステムコート難波IVアトリ）のまま送られていた＝ピッカーの状態が名前の違う物件に付いて LLM に届いた。名前の先入れの出所は未調査

## 🗑️ RAG のゴミ調査と直し（10/08 竹内さん「RAG のゴミデータが質を下げている可能性も調査」→ 10/09「案は全部おすすめで承認」・未コミット）
- **一番効いていたのはゴミより検索の近似**: 9/13 の `ivfflat.probes=100`（match_* 6本）が migrate-schema の毎晩（JST 0:10）の CREATE OR REPLACE で消え、後の ALTER は別の exec_sql 呼び出しで permission denied（結果の JSON に積まれるだけ）。本番の問い40件で手本の上位24件のうち厳密と重なるのは 3.7件・AIX の手本 1.2/8・1位の近さ 0.82→0.76。10/09 竹内さんが本番で戻し、migrate-schema を DO ブロックに。**見張り**: `app/lib/rag-probes-check.ts`（読むだけ）を朝の報告（morning-report 9:45）の学習ヘルスに1行（消えたら ⚠️ と `rag:probes-missing` ログ）。設計知見 P1「RAG の厳密化が migrate-schema の毎晩の作り直しで静かに消えていた」
- **ゴミの数え方**（`scripts/audit-rag-garbage.ts`・型は `app/lib/rag-garbage.ts`・$0）: 手本 line_reply 4,074行のうち今も効くゴミ 455行（AIX の番の文 308・申込以降 57・お待たせ 54・重複 23・テスト会話 17・文字化け 8）／従業員の書き方 1,300・AI の下書きのまま⭐ 570 は並べ替えで下げる物。ナレッジ（検索の対象 7,019行）は 9%（元の手本が外れた手本・外れの方が多い・お待たせのフレーズ 等）。**上位に出た割合**: 手本の上位8件の 13.4%・ナレッジの 5%。**写った番**は 514番中1番（82e2d5cf 9/11 作り話の内覧の枠）＝ゴミは主に枠を食う。設計知見 P2「【汎用】RAG のゴミは『写る』より『枠を食う』」
- **既存の行を外す SQL**（控えの表 `ai_reply_examples_rag_garbage_backup`・`entry_source='rag_excluded'`・戻し方つき・竹内さんが流す）: `scratchpad/rag-garbage-exclude-v3.sql`（段1 文字化け8・テスト会話20／段2 AIX の番304・申込以降56）。⚠ 10/09 00:17 の `rag-garbage-exclude-run.sql` は古い線で誤外しを含む＝使わない
- **入口の歯止め**（save-reply-example・`RAG_INTAKE_GUARD=off`）: 返信の手本が AIX の番の文（物件カード・見積書の本体・時刻つきの待ち合わせ／到着・候補日時・物件オススメ）か申込以降の手続きの連絡なら `rag_excluded`・理由は reply_context_snapshot.rag_excluded_reason・ナレッジ／フレーズ／対比学習も作らない。線は `scripts/audit-rag-intake-guard.ts` で過去 4,074行を全部読んで4回直し誤外し0（強調の🌟・【13:30】は物件カードにしない／時刻の無い現地待ち合わせ・審査の説明・申込の誘い・条件の書式は外さない）。設計知見 P1
- **ペットの言い回しを全部「ペット飼育可能」に**（10/09 竹内さん）: pet-wording.ts を ペット可・可能・OK・相談可・飼育可・対応可・括弧つき に広げた（否定・可否・聞く形・「の詳細」は触らない）。共通の仕上げ＋画面のテンプレート選択（page.tsx・`NEXT_PUBLIC_PET_WORDING=off`）。監査 `scripts/audit-pet-wording-unify.ts`（1,105通・416か所・誤変換0）。旧の設計知見 5052a2ee は退役（→ 9df6c38f）
- **個人情報の穴**: ラベル無しの住所（「頼経… 〇〇年〇月〇日 岡山県…66-11 知らない 〇〇〇-… 母 専業主婦」）が素通りしていた → example-pii-guard に scanUnlabeledAddresses（人の情報の強い印と一緒なら塊ごと・「ご住所／自宅」の直後なら住所だけ・物件の所在地／待ち合わせ／弊社の住所は伏せない）。監査 `scripts/audit-example-pii-unlabeled-address.ts`（手本・ナレッジ全件で新しく伏せる9・誤伏せ0）。既存の行の UPDATE 案 `scratchpad/pii-unlabeled-address.sql`（控え `rag_pii_unlabeled_address_backup`・未実行・埋め込みは元の本文のまま）
## 🏢 会社の事実の追加・内覧後の見積書・ピックアップの条件の数（10/08 竹内さんの答え・未コミット）— 黄金ルール
- **会社の事実（company-facts.ts・聞かれた時だけ渡す）に足した物**: `apply_window`（申込は**基本的に**入居の30日前から・例外あり＝言い切らない・payment-timing の HOLD_DAYS=30／hold_period と同じ向き・`COMPANY_FACT_APPLY_WINDOW=off`）／
  `cancel`・`hold_room`（保証会社の審査通過後オーナー審査に移るまで無料・**オーナー審査以降は家賃1ヶ月分**・`COMPANY_FACT_OWNER_CANCEL=off`）／
  `suumo_listing`（SUUMO 掲載は募集していれば基本すべて取り扱える・掲載は2週間ごとの更新＝言い切らず募集状況の確認の約束→結果は AIX・`COMPANY_FACT_SUUMO=off`）／
  `bugs_high_floor`（7階以上は虫が入りにくい＝一般論で即答・`COMPANY_FACT_BUGS=off`）／`vendor_name`（業者の名前は聞かれた時だけ・`COMPANY_FACT_VENDOR_NAME=off`）／`emergency_contact` に申込フォームの欄の説明。
- **出口（company-fact-guard → final-check V16・block）**: 聞かれていない業者の社名（`findUnaskedVendorName`・聞かれた時は通す）／緊急連絡先に支払い義務があると書く形。手打ちの実送信 7,463通で当たり 0（scripts/audit-r12-company-facts-1008.ts）。
- **内覧後の見積書はお客様が頼んだ時だけ**（post-viewing-estimate.ts・`POST_VIEWING_ESTIMATE_ON_REQUEST=off`）: 出所は line-reply-prompts viewing【パターンC】「内覧後の感想→即・見積書の作成宣言」と generate-reply の場面の要約。返信の見積の約束が行動台帳の estimate_declared→ブレインの見積書送る に流れていた。
  実送信: 内覧後の感想だけに見積の宣言 0通／内覧後5日の見積 85通は依頼あり71・残り14も内覧の場で口頭依頼（AIX【挨拶→内覧後→確認事項を確認した（初期費用見積書）】の番＝P0）。
- **ピックアップに添える条件の数は決め打ちしない**（pickup-condition-count.ts・`PICKUP_COND_COUNT=off` で旧「2つまで」「最大3つ」）: 竹内さんの宣言（フォーム直後・9/15〜）は条件の半分以上〜全部 18/27・届けた行（AIX）は宣言より少なく 0〜2 が8割（中央値1）。scripts/audit-r12-pickup-condition-count.ts。
- ペットの言い回しは既存の pet-wording.ts（「ペット相談可」→「ペット飼育可能」・banned-phrasing の共通の入口）。「ペット可」は竹内さんの送信にも 36通あり触っていない。
## 🧪 ブレインの試験（読み違いの回帰の物差し・10/08 竹内さん①「読み違えた実例を正解つきの試験問題にして、ブレインを直すたびに全部解かせ、前より悪くならないか確かめる」・未コミット）— 黄金ルール
- **ブレイン・two-stage・返信の生成に関わる変更の前と後に必ず回す**（手順は `memory/test_protocol_brain.md` 9.7）。後で「悪くなった問題」が出たらそのまま入れない（揺れか確かめる: `--only=<id> --repeat=3`）。
- 問題: `scripts/brain-exam/spec.json`（正解・人が書く）→ `problems.json`（伏せた会話の写し）。初版 70問（14型: 出し切り7・約束の返信を先に8・一般的な事を保留しない11・不安→次の手7・待って・閉じる6・本質の asks 取りこぼし6・AIX の種類5・決まった事4・お客様の事情4・初回3・返信か AIX か3・謝罪を受ける2・広告の理解2・頼まれていない約束をしない2）。
  出所: 10巡目の正解の表（scripts/audit-r10-path-truth.ts・竹内さんの番で本番のブレインの道が外れた番）＋12巡目の差の束（AI の下書きと竹内さんの実送信の差 194番から、本質の調査の型が付いた番）。当時の本番のブレインは道だけで 5/59（選び方の通り・外れた番を集めた）。
  正解 = 竹内さんが実際に取った行動（返信／約束の種類／AIX の種類×ピッカー）＋依頼ごとの答え方（reply/promise/aix/none）と要点＋言ってはいけない事。今の決まりで道が2つ認められる番は両方を accept（例: 出し切り＝新着待ちの返信 or AIX 全力サポート）。正解が決まらない番・申込以降・申込の書類が場面に入る番は入れない（作る時に自動で外す・審査落ちの後は否決の連絡より後だけで作る）。
- 道具: `scripts/brain-exam.ts`（解かせて採点）・`scripts/brain-exam-add.ts`（--rebuild／--suggest で本番の見張りから候補／--add で1問）・`scripts/lib/brain-exam-score.ts`（道の決まった計算・テスト `scripts/lib/__tests__/brain-exam-score.test.ts`）・`scripts/lib/brain-exam-mask.ts`（伏せ方）。
- 判定: 道は決まった計算・依頼（asks）と言ってはいけない事は DeepSeek（直・1問 約$0.001）。ブレインは既定 DeepSeek（1問 約$0.007）・最後に Claude（本番のブレイン）を型ごとに1問。
- ⚠ 試験は「今の作業ツリーのブレイン」を測る（他の担当の未コミットの変更も入る）。基準の点を取った時の作業の名前を label に入れる。
- **基準の点（10/08 夜・作業ツリー＝11巡目と本質の準備・お客様のメモの未コミット込み）**: DeepSeek `base-ds-1008` 合格 25/70（36%）・道 39/70（56%）・依頼が入った 59/95（62%）・言ってはいけない事 17/17。
  型ごとの合格: 約束の返信を先に 7/8・AIX の種類 4/5・頼まれていない約束 2/2・本質の asks 3/6・一般的な事 5/11・待って 2/6・初回 1/3・広告 1/2／**0点: 出し切り 0/7（5問で再ピックアップの約束）・不安→次の手 0/7・決まった事 0/4（内覧が決まった後も内覧調整 AIX）・お客様の事情 0/4・返信か AIX か 0/3・謝罪を受ける 0/2（道は合うが謝りを受ける指示が無い）**。
  Claude（本番のブレイン）`base-claude-1008` 型ごとに1問: 合格 6/14（43%）・道 6/14（$0.76・14回）。DeepSeek と同じ所で落ちる（出し切り q001・待って q022・決まった事 q049・返信か AIX か q053・一般的な事 q057・広告 q069）。
  **Claude 全70問 `base-claude-all-1008`（10/08 23時〜10/09・竹内さん承認の1回だけ・$3.06）: 合格 24/70（34%）・道 36/70（51%）・依頼 57/95（60%）・言ってはいけない事 15/17**。0点: 出し切り 0/7（7問とも 2段:pickup＝再ピックアップの約束）・不安→次の手 0/7・お客様の事情 0/4・謝罪 0/2・広告 0/2。
  ⚠ 作業ツリーの search-exhausted（出し切ったら全力サポート）は「物件の AIX を選んだ時」だけ効くので、ブレインが 2段:pickup（約束の返信）を選ぶ出し切りの番は直らない（70問中で発火1回）。
  → **10/09 訂正**: 台帳を写さない試験では AIX の記録が空で印を読めていなかっただけ。台帳を写す `base-ds-1009` では出し切り 4/7 で全力サポートになった一方、**出し切りでない番（q008 神崎川を除いて・q011 トイレ扉＋エリア・q032 謝罪＋大国町・q062 京橋）でも 2段:pickup を全力サポートに変えた（出どころ rule:two_stage_promise(pickup_unless_ack)+search_exhausted＝条件が変わった番を2択に残す線が効いていない）**。
- **10/09 試験の穴を直した後の基準 `base-ds-1009`（DeepSeek・層 prod＝2層・台帳を写す・下書きあり）**: 合格 23/70（33%）・最終の道 36/70（51%）・依頼 54/95（57%）。3段: **本質の道 41/70（59%）→ 最終の道 36/70 → 下書き（返信・2段が正解の54問）道 35/54・合格 26/54**。前（1008）は合格 25・道 37/70・依頼 59/95（同じ DeepSeek・揺れを含む）。
  本質は正解・最終で外れ 14問（決まりが LLM を変えた: two_stage_promise(pickup_unless_ack) が「検討します」「キャンセル」「最速入居いつ」を 2段:pickup に＝q022 q023 q065／search_exhausted の誤発火 q008 q011 q032／conditions_incomplete_hearing q067／LLM 自身が内覧が決まった後に内覧調整 q049 q050 q053 q072）。最終は正解・下書きで外れ 3問（q042 q064 q075）。
  試験の仕組みの直し: 台帳の写し・本番と同じ2層（--layer=prod）・条件の行の読み直し・線の表に無い表の数え・本質／最終／下書きの3段・label ごとの線のファイルと記録の route（他の担当が同じスクリプトを同時に回していて線のファイルを共有していた）。
- **出し切りの正解の切り替え（10/08 竹内さん）**: search-exhausted が入るまでは「新着待ちの返信 or 全力サポート」の両方、入ったら全力サポートだけ（spec の acceptWhen・brain-exam.ts が brain-core の import と SEARCH_EXHAUSTED_ZENRYOKU で自動判定・`--exhausted-rule=on|off`）。出し切った後に条件を足した番も実送信どおり新着待ち。q074 は「答えない」のまま・q043 は両方正解・依頼の判定の厳しさは今のまま。

## ✍️ 11巡目＝返信の文を詰める＋場面の読み取りをブレインに寄せる（10/08 竹内「場面の読み取りを、ブレインの判断に寄せる。ブレインが判断」「返信の文を細かく詰めて完全な文に」・r12 の調査①〜⑩・未コミット）— 黄金ルール
- **物差し（LLM なし）**: `scripts/audit-r11-reply-table.ts`（本番の下書き×竹内さんの手打ち＝messages.staff_writer・小場面×差の型13＝冒頭・挨拶・呼び名・受けの語・改行・！・絵文字・敬語・何卒・語尾・文の数・順番・事実）／`scripts/lib/r11-table.ts`（同じ物差しで再生も採点）／`audit-r11-takeuchi-style.ts`（竹内さんの小場面ごとの形の率）／`audit-r11-takeuchi-length.ts`（字数・文・行・！！・呼び名の幅）／`audit-r11-sent-shape-takeuchi.ts`（sent-shape の表を竹内さんだけで）
- **本番の現状（40日・竹内さんの手打ちの返信 275番）**: 完全 29%・近い 61%・似 0.77。型の差なし: 冒頭81・挨拶95・呼び名98・受けの語81・**改行51**・**！60**・絵文字76・敬語98・何卒85・語尾72・**文の数46**・順番99・事実78。近い 9割超は「条件のフォーム・初回」（n43・93%）だけ（完全一致 9割の小場面は無い）
- **場面をブレインに寄せた** `app/lib/reply-scene-brain.ts`（`REPLY_SCENE_BRAIN=off`）: 語の場面を出発点に、ブレインが今の番を見た時はブレインの判断で上書き（形の場面は語のまま・ブレインが判断していない時は語だけ）。40日 952番で変わる 163番（17%）を1番ずつ読んで線を決めた（`audit-r11-scene-brain.ts`）。引きずり（お礼だけの番に前の q・cond・hes）は使わない・内覧当日の連絡/電話は cond を使わない・undecided は検討中にしない・positive は短いお礼にしない・検討中の語で問いの形の無い q は使わない（r11b で f193d13d）。テスト 31
- **ブレインの今の番の読み方**: 質問欄の引きずりは 40日 980問中 8（お礼・了承だけの番だけに絞ると誤り0・`audit-r11-brain-q-drag.ts`）。brain-core の今回の発言の層に1行（`BRAIN_THIS_TURN_ONLY=off`・cond は直前の提案への了承の時だけ）。estimate-context の語の前向きはブレインが判断した時は使わない（`ESTIMATE_POSITIVE_BRAIN=off`・40日 語だけで許した 44番中 スタッフが見積 2）
- **竹内さんの形に（r12 の調査）**: ①sent-shape の率を竹内さんの手打ち 1,859通で（何卒 21.1%・ピックアップの約束 41.7%・短い返し 30.5%・1行 24字・空行は文の数で 8/38/82/91%・`SENT_SHAPE_TAKEUCHI=off`）・手本は竹内さんの送信を先に（`EXAMPLE_WRITER_BOOST=off`）②数の制約と受けの語 `app/lib/prompt-r11.ts`（！！3回以内・名前2回・3〜4行100〜180字・字数の表・GENERATION_SYSTEM ②の確認の決め打ち・開口語の表・エリアのミラーリング→「周辺全域から」・DB ルール 7c600c23／46195788 を行ごと外す＝呼ぶ時に system・user に当てる・`PROMPT_R11=off`・無効化の SQL 案 `scripts/.replay-out/r11-rules-retire.sql`）③質問の番は答えから（`REPLY_STYLE_R11=off`）④直前2通の約束・誘いを繰り返さない（受けだけ・検討中の番だけ・締めと扉の1文は除く・`REPLY_NO_REPEAT_R11=off`）⑤こちらの送信が1通でもあれば初回にしない（`FIRST_CONTACT_ANY_SEND=off`）⑥物件0件の番は「新着で出次第」を書かない（`REPLY_NO_NEWARRIVAL_R11=off`）⑦約束の文末の「ね」を出口で取る（竹内さん 0通・下書き 60日 5通・`TAKEUCHI_WORDING_R11=off`）⑧お客様の事情 `customer-situation-r11.ts`（審査の不安・お金の用意・同居の相談・人生の出来事・業者/代理・`CUSTOMER_SITUATION_R11=off`・180日の当たりを読んだ `audit-r11-customer-situation.ts`）⑨内覧の日時は決まった値から（`VIEWING_LABEL_LITERAL=off`）⑩ブレインの q を下書きが扱ったかのログ `reply:brain-q-uncovered`
- **入れなかった出口**（`audit-r11-style-exits.ts`・`audit-r11-wording-exits.ts`）: 開口語の後の空行を詰める・絵文字の後に！！（竹内さん 99% だが下書きは既に揃っていて効き目なし）・夜分遅くに失礼致します（竹内さんが夜の報告で 32通・下書き 0）・くらい→程・らへん→周辺（下書き 0・竹内さん 1）
- **YUMA の前後（DeepSeek・竹内さんの手打ちの番 80・r11c＝before／after／after2＝同じ版の2回目で揺れを測る）**: 似ている度 0.53／0.53／0.55・近い 17／13／19（揺れの内＝全体の一致は上がっていない）。直した所の的: 質問の番の書き出しが竹内さんと同じ 43%→71%／57%・何卒の有無 69%→74%／72%・！！の数の差1以内 79%→88%／82%・空行の有無 69%→72%／81%。悪くなった所: 「確認出来次第」の有無 96%→94%／89%・行の数の差1以内 88%→86%／81%（下書きの平均の行 2.78→2.86／2.71・竹内さん 3.26）
- **最後の Claude（r11d・本番と同じ組み合わせ・場面ごとに1番・10番×2版）**: 何卒の有無 5/10→8/10・「確認出来次第」9/10→10/10・空行の有無 10/10→7/10・似 0.41→0.40。質問の番で資料から答えた（c1c065ce「洋室が大きいのはケイアイズ102」＝前は「確認出来次第ご連絡」）。⚠ 4f1df513「今日中に決めて折り返します」の後の版に「中に決められましたら」の欠けた文（出所は未特定・本日の語を落とす既存の出口の疑い）
- **残り**: 全体の一致は DeepSeek の揺れ（同じ版の2回の差 0.02）より大きく動いていない＝文の差の主因は 文の数（足した/消した）・改行・！ で、竹内さんの任意の1行（何卒・扉の1文・締め）と中身（スタッフだけが知る段取り）。完全一致 9割の小場面は無い（自動送信の候補なし）。何卒の決め方の木・受けだけの2行の型・会社の事実などは竹内さんの返事待ち
- 費用（10/08 09:59Z〜）: DeepSeek 2,006回 $6.97（r11a 27番で止めた・r11b 80番×2版・r11c 80番×3版）／Claude 86回 $0.77（r11d 10番×2版）・漏れ0・止めた 10（物件資料の年を生年月日と読む歯止め＝前から）・YUMA 以外 0・自分の行（r11scene-）0件・YUMA の条件の行は戻した
## 📝 お客様のメモ（人の営業のメモ帳）＋気持ちの流れ（10/08 竹内「重要な部分は残す場所を作る…人間でいうメモが必要。気持ちの判断も強化…LINE で流れを見たら判断できる」・未コミット）— 黄金ルール
- **実データ**: 11巡目の不一致 194番を1番ずつ読むと、メモで防げた番 57（29%）＝繰り返し 13・食い違い 6・事情/芯 14・答え漏れ 7・気持ち 8・決まった事 9。**52番は材料が直前12通の中に見えていた**（窓の外 5）＝長く残すより「項目に取り出して目の前に置く」。残り: 書き方の癖 66・場面の決まり 40・下書きの壊れ 22・AIX の番 8
- **重ねない**: 決まった事＝customer-state／物件ごとの送付・金額・オススメ・持ち込み＝property-thread／来られる日の事情＝customer-circumstances／連投の依頼＝request-ledger／約束＝action-ledger。メモが足すのは ①「もう伝えた事」の**種類**（決まった計算・本文は引用しない）②文から読む芯・妥協・事情・決める人/同居・気にしている事・好き/NG・言葉づかい・具体的に伝えた事・聞かれた事と答え（DeepSeek flash・差分だけ）③スタッフの手の直し（locked＝上書きしない）
- **作り**: `app/lib/customer-memo.ts`（純関数）・`customer-memo-server.ts`・表 `customer_memos`（DDL は migrate-schema・本番は未実行）・`/api/customer-memo`（GET/POST）・画面 `CustomerMemoBar`（約束のバナーの上・普段1行）。ブレイン: customerStateBlockText（request-ledger の後）＋ after で `refreshCustomerMemoLlm`（前回読んだ所より後の通だけ・書類と個人の値の通は落とす・maskPII・URL/書き起こしは伏せる・DeepSeek に渡してよい線より後だけ）。返信: generate-reply の注記 `customerMemoNote`（線より後に作った行だけ）
- **気持ちの流れ** `app/lib/customer-mood-flow.ts`: このお客様のいつも（前の束 6つの中央値）と比べた返事の間・長さ・質問・言葉・前の提案への反応・返事なしで日をまたいで追った後か＋前回までのブレインの気持ち。監査 `scripts/audit-customer-mood-flow.ts`（120日 2,789束）: 効くのは「追った後の返事」（返事 75% vs 92%・申込 24% vs 40%）と言葉。「！・絵文字が無くなった」は効かない（出さない）。ブレインの emotion は 64% が前向き＝区別していない。竹内さん: 迷い→ごゆっくり/ご検討/いつでも 67%（普段 13%）・前向き→受け 71%・不安→長め
- **もう伝えた事の種類だけ**で防げる番は 9/194（`scripts/audit-customer-memo-told.ts`）＝人も全力サポート・割引の説明は繰り返す（種類で禁止しない）。具体（「全て送った→新着待ち」「〇〇は10/15退去」）は DeepSeek の told に
- 戻す: `CUSTOMER_MEMO=off`／`CUSTOMER_MEMO_LLM=off`／`CUSTOMER_MOOD_FLOW=off`／`NEXT_PUBLIC_CUSTOMER_MEMO=off`。テスト `app/lib/__tests__/customer-memo.test.ts`（28）
- **10/08 竹内さんの答え**: ①表 customer_memos は本番に作った ②**影で1週間**: DeepSeek の行は保存と画面だけ・ブレインと返信に渡さない（`CUSTOMER_MEMO_LLM_NOTE=on` で渡す）。スタッフの行・もう伝えた種類・気持ちの流れ・お金の逆算は今から渡す。確かめ `scripts/audit-customer-memo-shadow.ts --days=7`（根拠の言葉が会話に無い行に ⚠） ③emotion の選択肢を 前向き/迷い/不安/不満/急ぎ/離れかけ/普通 に（brain-core 4か所・customer-summary-prompt 2か所の文字列だけ・旧の冷めかけは離れかけとして並べる） ④ai_summary_json の urgency・style はメモの言葉づかいに（返信と画面だけ・ブレインは【顧客プロファイル】で既に読む）
- **10/08 夕 竹内さんの答え2**: ①A/B＝M−今日 ≤ 20日（`APPLY_NOW_MAX_MONEY_LEAD_DAYS`＝抑える1ヶ月−期日10日）なら A（今申し込んで抑える・AIX【申込へ】の最後に入居日とお振込の一文）／超えたら B（ブレインが申込へを外す rule:payment_timing_wait・返信は「〇月〇日〜〇月〇日頃にお申込み頂く形」＋〇月〇日にピックアップの約束＝カレンダーに入る形・meta.payment_timing→generate-reply）②お振込の期日は**ご入居の10日前で確定**（会社の事実 payment_method にも）③一文の型は竹内さんの実送信の語だけ（paymentTimingCoreText）④**影をやめて既定 on**（`CUSTOMER_MEMO_LLM_NOTE=off` で影に戻す）: 過去の実会話 40（1ヶ月以上・`scripts/yuma-memo-dryrun.ts`・DB に書かない・書類の手前で切る・YUMA の写しとして DeepSeek）を8巡＝⚠（根拠の言葉が渡した通に無い）は毎回0。目で読んだ誤りの型を線で落とした（resolveOpSources: 根拠は #番号で返させ時刻・送り手をこちらで引く／種類と送り手の不一致／名前・名乗り／伏せ字「お客様」の読み違い（maskPII が「スモラさん」を「お客様」にしていた→（弊社）に）／問いを条件にした／数字・語を足した／断りの言葉の無い NG／told の約束／こちらの文の写し）。テスト 31
- **お金の時期から申込を逆算** `app/lib/payment-timing.ts`（`PAYMENT_TIMING=off`・テスト 15）: お客様の「初期費用の用意ができるのが〇日」「〇月末にしか用意出来ない」等（365日で 6発言・全部正しい・`scripts/audit-money-ready.ts`）→ 申込の目安＝用意できる日の20日前〜10日前（審査 3〜10日・抑えられる1ヶ月・お振込の期日はご入居の10日前＝実送信 6/9。8/17 の従業員は5日〜1週間前＝安全側の10日）→ ご入居は用意できる日の10日後以降。内覧はそのまま。今日が目安より前なら「今申し込むと1ヶ月の中で入居日を後ろにできない＝振込期日・入居日の延長は交渉＝スタッフの番」。決まった言い回しは実送信に無い＝材料だけ。実データ `scripts/audit-payment-timing.ts`（申込→審査通過の連絡 中央 6.2日・n=15）
## 👋 竹内さんの決定 10/08 夕（挨拶は必ず・1文字の名前・確定の成約は重い正解・失注は負にしない・日付の無い約束・未コミット）— 黄金ルール
- **② 挨拶**: その JST の日の最初のこちらの会話文（資料文・画像は数えない）なら必ず「〇〇さんお世話になっております！！」・2回目以降は付けない。返信 greeting.resolveGreeting の standard を enforce=true（`GREETING_DAILY_REQUIRED=off` で旧）・本文頭の呼びかけを重ねない・final-check 7-a'（warning）。AIX は仕上げの applyDailyGreeting を全お客様向け AIX に・今日の会話文で判定（同じ env）。2通目（aix-template-generate）も足す。画面の下書き refreshDraftGreetingForNow ensureDaily（`NEXT_PUBLIC_DRAFT_GREETING_REQUIRED=off`・外すのは「お世話になっております」だけ・夜分は外さない）。
  - 実データ（120日・人の手打ち・scripts/audit-1008-greeting-name.ts A）: 竹内さんのその日最初の会話文 569通中 **50%** が挨拶あり（従業員 53%）・2通目以降 2%。＝決定は最初の会話文の半分で竹内さんの今の送信と違う（足す 166/1,630通）。2通目以降の外しは 17通。
- **③ 1文字の名前**: validate-reply.oneCharCallName（記号・絵文字だけ・数字・小さい字・頭文字の並びは呼ばない）→ normalizeDisplayName・canonOf・enforceCustomerName・AIX の呼び名。`ONE_CHAR_CALL_NAME=off`。全会話で新しく呼ぶ 37: 人も同じ名前で呼んでいる 27／別の名前 2（スタッフの呼び名が先なので変わらない）／呼びかけなし 8。
- **① 確定の成約＝重い正解**（成功は申込到達のまま）: 申込到達率に won を足して並べ方に重み（`WIN_CONFIRMED_WEIGHT`・既定1）・注記に「うち成約確定」・winning_patterns に [成約確定]＋重要度10（cron/outcome-ledger・30日の確認で成約した時・analyze-closed）・ブレインは【申込に届いた・成約確定】を先に・strongPositiveWeight（3/2/1）。今の確定の成約は 3会話（成約 45 のうち 40 が推定）。DDL: brain_action_reach_stats.won（未実行の間は外して入れる）。
- **追加**: 失注は analyze-closed で分析しない・書き戻さない・ブレインに【失注】の成約パターンを渡さない（`LOST_AS_NEGATIVE=on` で旧・今ある失注の成約パターン 3行は残っている）／朝の日報の AI貢献率は申込（deal_outcomes.applied_at 30日）で数え確定の成約を別に並べる／`BRAIN_APPLY_REACH_MIN_N` 既定 20→10。
- **⑤ 日付の無い約束**: contact-promise.parseUndatedContactPromise／pendingUndatedPromise → 会話の画面の UndatedPromiseBar（日付を選ぶ→【必ず】の連絡の日の行・/api/contact-promise/undated・`CONTACT_PROMISE_UNDATED=off`）。全期間の実送信で拾ったのは 4通（全部正しい・scripts/audit-contact-promise-undated.ts）・今出る会話 0。④ 土日はずらさない（今のまま）。
- テスト: app/lib/__tests__/decisions-1008-takeuchi.test.ts（24）・古いテストは旧の env で（greeting-standard-optional）・期待を決定に合わせた（greeting F3/F4・time-greeting の「り」）。YUMA scripts/yuma-1008-greeting-test.ts（DeepSeek 36回 $0.21・最後の Claude 12回 $0.12・漏れ0・止めた0・YUMA の行は全部消した）。設計知見 67646c7e／8a32bbf4／87ae3917／（日付の無い約束）P1。
## 🧾 12巡目＝竹内さんの決定 10/08（保証会社の表・お待たせの時間・ピックアップの行・ペット飼育可能・見積書の締め・申込書類・未コミット）— 黄金ルール
- **保証会社**（guarantor-companies.ts・basis:"takeuchi"）: 全保連・LICC 正会員・エイト＝信用系／日本賃貸保証・テナントファースト・sumai・日本トラストコーポレーション・グリーン・東京保証・LGO/CGO 会員＝独立系／あんしん保証・レジデンシャルパートナーズ・GC保証＝信販系。答えの無い会社（信和CM保証）は種類を言わない
- **お待たせ**（決まりは変えていない・提案だけ）: `scripts/audit-r12-omatase-gap.ts`。竹内さんの送信で「X時間以上」は説明力なし（F1 ≦0.15）。結果を届ける場面（物件ピックアップ 27%・物件確認 20%・見積書の2通目 43%・他 0%）の中で、前の文から3時間未満 44%・3〜24時間 24%・24時間以上 0%／お客様の最後の発言が同じ日 43%・前の日以前 5%
- **物件ピックアップの行**: aix-takeuchi-form.takeuchiPickupSystem／takeuchiPickupConditionsRule（〜周辺全域から〇〇さんにオススメできる・条件2つまで・新着は間取り必須を外す）。戻す AIX_TAKEUCHI_PICKUP=off。道具 `scripts/audit-r12-pickup-line-form.ts`・`yuma-r11-aix-text.ts --toggle=AIX_TAKEUCHI_PICKUP`。DeepSeek 0.65→0.68・条件3つ以上 6→3・作り事 1→0／Claude 2番×2。残り: 約束（こちらが約束したこと）に条件5つ → 会話を合わせる経路はそのまま写す
- **ペット飼育可能**: pet-wording.ts を banned-phrasing の共通の入口に（PET_WORDING=off）。監査 `scripts/audit-r12-pet-wording.ts`（220通・変わる 169・聞く形 0）
- **見積書の2通目の締め**: resolveEstimateClosing に採点の刺さり具合（estimate-appeal-server・ESTIMATE_CLOSING_BY_APPEAL=off）。⚠ 竹内さんの98番で採点の行は1番だけ（持ち込みのお部屋）＝今はほぼ旧のまま。監査 `scripts/audit-r12-estimate-closing.ts`（竹内さん 申込33・ご査収46・内覧19）
- **申込書類**（aix/action docs_request・申込の催促）: 申込フォーマット＋本人確認書類の裏表（マイナンバーは※マスキング）だけ。収入証明書を外した（aix-jev・aix-pickers の説明も）
- **名前だけの行**: aix-template-generate の✨2通目にも joinNameOnlyLine（竹内さん「それで大丈夫」）
## ✍️ 11巡目＝AIX の文を竹内さんの送信の形に（10/08 竹内「AIX テンプレートの文の質も竹内が送っている形で…竹内の方に寄せる」「物件オススメのピッカーはその形にする」・未コミット）— 黄金ルール
- **正解**: 竹内さんが送った AIX の通（staff_writer='takeuchi'）。従業員の送信は正にしない。戻すのは `AIX_TAKEUCHI_FORM=off`（app/lib/aix-takeuchi-form.ts・呼ぶ時に読む）。提案タブ（aix_feature_suggestions）に implemented で5行（1d869a22・a52eb9d8・32a228e0・f78d681f・021ca68d）
- **道具**: `scripts/audit-r11-aix-takeuchi-form.ts`（種類×ピッカーの竹内さんの多数派・生成との差・`--recent-only`）／`audit-r11-aix-second-cases.ts`（✨2通目の番）＋`audit-r9s2-aix-cases.ts`（1通目の番）→ `yuma-r11-aix-text.ts`（同じ番を off/on で交互・rules_r9=off・after() は空）→ `audit-r11-aix-score.ts`／`audit-r11-second-greeting.ts`／`audit-r11-name-line-join.ts`／`audit-r11-rec-picker-scenes.ts`
- **直した**: ①物件オススメ✨2通目の手本を竹内さんの送信に（従業員 6通を外す）・1通目が新着でも2通目に新着の一文（竹内さん 10通中7）②2通目の挨拶は今日の会話文で決める（🌟カードを数えていた・前の会話文なし→挨拶 73%／見積 82%）③見積書のカバーレターに estimate-second-message の形と締め（旧: 名前だけの行・未来形・頼まれていない申込）④「〇〇さん」だけの行は次の本文につなぐ（竹内さんの手打ち 2%）⑤設備の既定の締め「ご不明な点…」を外す・入居日の申込誘導を竹内さんの2行に ⑥ピッカー6種（aix-catalog・Jev pickup_type・AIX_STAFF_NOTES・pickerForScene・影の監査）
- **前後**: DeepSeek（2巡・番 14〜12×種類）: 新着の2通目 似ている度 0.36→0.50（冒頭の型 0→6/12）・初回 0.40→0.41・カバーレター 0.42→0.48（締め 4→9/14）・物件ピックアップ 0.67（名前だけの行 10→0）。最後の Claude 18回: 新着 0.48→0.65・初回 0.55→0.60・カバーレター 0.54→0.77・ピックアップ 0.42→0.52・物件確認 0.86→0.92。作り事は増えない（件数の数え違い2は入力の property_count）
- **直していない（竹内さんに確認中）**: 締めの内覧誘導（竹内さんの新着2通目 34%・見積 23%＝刺さり具合の決まりのまま）／見積の2通目の「お待たせ致しました」（3時間未満でも 54%＝feedback_no_omatase と食い違う）／「ペット相談可」→「ペット飼育可能」（資料に無い事を書く恐れ）／申込の書類依頼の収入証明書（申込以降＝対象外）／名前だけの行を竹内さんが AIX のまま送った通（物件確認した 6/10）
- 費用（10/08 07:45Z〜）: DeepSeek 約436回 約$3.3／Claude 18回 約$1.13・漏れ0・止めた2（viewing_invite・property_check_result「線より前のお客様の発言」＝前から）・YUMA 以外0・YUMA の行は書いていない
## 🔤 語で決めている所の総点検（10/08 竹内「文の単語だけで変に判断…ブレインを基盤に」・未コミット）
- 物差し `scripts/audit-word-vs-brain.ts`（読むだけ・40日 938番・①場面の語×ブレインの意図 ②見積の文脈の語×ブレイン×スタッフ ③decision_source ごとの一致 ④直しの前後）
- **直した①**: ブレインが「AIX なし」の番に語・状態の信号（detectSignalBasedAixFallback 全部＋場面の信号 S5）が AIX を立てない（`brain-keyword-rules.adoptSignalAixOverBrainNull`・`BRAIN_NULL_SIGNAL_FALLBACK=on` で旧・ログ `[brain:signal-over-null]`）。全期間 91番で旧は一致 3・AIX なし 79。S2/S3/S11 の場面の信号は竹内さんの決定で残す
- **直した②**: 「更に安く→代表確認」（further-discount）から安いお部屋を探す依頼・条件を変えたらの仮定を外す（`CHEAPER_ROOM_ASK_RE`・`FURTHER_DISCOUNT_ROOM_ASK=off`）。見積後の 21番で外れる 2・本物の割引の依頼 18 は外さない
- 案のまま: reply-scene の語の場面（ack なのにブレインは質問 15・other で質問 23 等＝ブレインの q も前の発言を引く事があり、どちらが正か決めきれない）／estimate-context の語の前向き（内覧・申込の語）で declare 41番（下書きに見積の約束が出たのは 0＝害は小さい）／signal:pending_pickup（25番中一致 2）・rule:closed_ack_wait（18番中 0）は約束の後の AIX で窓の外に押す形＝竹内さんに聞く
## 🎯 刺さり具合・オンライン内見の申し出・代表確認の読み取り（10/08 竹内さんの答え①〜⑦・未コミット）
- **①出張中（日付なし）の「内覧したい」**: 返信で抑えた状態でのご内覧＋`ONLINE_VIEWING_LINE`。最終チェックが申し出の一文を落としていた原因は3つ（決定論 PHOTO_REPLACES_VIEWING／PHOTO_NO_PREMISE が出張・伺えない・予定が詰まって・〇日以降を事情と読まない／LLM の AIX_BOUNDARY_PROMISE・FABRICATED_POLICY 等）→ `app/lib/final-check-viewing-offer.ts`（来られない事情のお客様への申し出の文＝日時・金額・撮影済みの言い切りが無い文だけ外す・`FINAL_CHECK_VIEWING_OFFER=off`）。監査 `scripts/audit-viewing-offer-final-check.ts`（人の実送信 73通: PHOTO_* 18→14・増えた通 0・減った4通は全部申し出）。DeepSeek の最終チェック（`scripts/yuma-final-check-viewing-offer-test.ts`）: 出張中 2/2→1/2（残りは FABRICATED_POLICY→外す型に足した）・広島 2/2→0/2・対照（事情なしで内覧を撮影に置き換え）2/2→2/2＝止めたまま
- **②③④刺さり具合**: `app/lib/property-appeal-fit.ts`（採点＝recommend-cta.appealFromPickup・反応＝前向き1・内覧の希望1・申込の意思2・物件への質問1・60分以内の返事1）。線＝3点（会話ごとの最大点→申込到達 2点 24%／3点 47%・`scripts/audit-appeal-fit-hold.ts --any-turn`）・採点が外れ寄りは反応だけでは刺さっていると言わない（60番で申込0）。appeal-timing の `resolveDelayKind`（fixed＝出張中・遠方・7日以上先は今まで通り抑える／busy＝予定が詰まって／short＝今週は無理・来週出張）で、busy・short はかなり刺さっている時だけ抑える提案、そうでなければ内覧調整（AIX）／撮影して送る（AIX）→気に入ってから抑える。注記に物件名と刺さり具合。戻す `PROPERTY_APPEAL_FIT=off`・`CIRCUMSTANCE_BUSY_BY_APPEAL=off`
- **⑤**: request-ledger `DEFERRED_RE`（来年・その際…相談）は一覧の「確認事項 未対応」に数えない（帯には出す）。365日で当たるのは 7beca4f5 の1行だけ（`scripts/audit-request-ledger-deferred.ts`）。戻す `REQUEST_LEDGER_DEFERRED_BADGE=off`
- **⑥代表確認の読み取り**: `scripts/audit-further-discount-reading.ts`（365日・御見積書の後の値下げの語 94番）。足した読み取り＝御見積書の後の持ち込みの物件（URL・ポータルの共有文）への「安くなりますか」は代表確認にしない（`FURTHER_DISCOUNT_NEW_PROPERTY=off`・「これ以上・更に」は除く）／取りこぼしの言い方（抑えること厳しい・割引頑張って・もう少し安い業者）（`FURTHER_DISCOUNT_ASK_WIDE=off`）。旧から変わった6番は全部人の答えの側・逆向き0。brain-core は `recent: messagesOldestFirst` を渡す1か所だけ
- **⑦** 内覧当日の朝の挨拶の要対応はそのまま
- YUMA（`scripts/yuma-appeal-fit-test.ts`・6場面）最後の Claude 1回ずつ: trip_now ○（抑えた状態のご内覧＋オンライン内見・撮影が下書きに残る）／week_weak ○（内覧調整 AIX・抑えない）／daihyo_newprop ○（DeepSeek の off は代表確認＝誤り→on は持ち込みの約束）／busy_strong △（方向に抑える案内はあるが返信の生成で落ちる）／busy_weak △（抑えないは○・撮影の約束が出ない）／week_strong ✕（ブレインが内覧調整・下書きは confirmCtx の「ご内覧可否・募集状況確認」）＝生成側（confirmCtx customer_viewing_request・訴求が suggest のまま）は本質の担当へ
- 費用: DeepSeek 134回 約$0.43／Claude 29回 約$0.54（ブレイン6・最終チェック23）・YUMA 以外 0・止めた 0・YUMA の行は自分の id だけ消した（残り 0）

## 🧩 足りない把握の続き（10/08 竹内さんの答え①〜④の実装・未コミット）— 黄金ルール
- **①「〇日以降」の候補日は AIX【内覧調整】でその日以降から**（「あくまでも AIX から返信」）: `viewing-invite-prefill.availableFromSpec`（お客様の事情の available_from・鮮度つき）＝今の発言に日付が無い時はその日から7日の幅の空いている日を前から3つ。今の発言の「20日以降でお願いします」もその日だけ（内覧日指定あり）でなく幅に（`hasFromWord`）。返信の本文は日時を書かない（今まで通り）。戻す `NEXT_PUBLIC_VIEWING_INVITE_FROM_CIRCUMSTANCE=off`。テスト viewing-invite-prefill 29
- **②先に抑える提案は「〇日以降」が7日以上先・遠方の時だけ**（「期間が1週間以上空いた場合や、遠方の方には」）: `customer-circumstances.holdFirstReason`（線 `HOLD_FIRST_MIN_DAYS`=7）。注記は7日以上・遠方なら「内覧の日時より先に『お申込みでお部屋を抑えた状態でご内覧頂く』提案」、7日未満なら「抑える提案は入れない」と書く。appeal-timing の「すぐ来られない」も同じ関数（日付の無い「しばらく来られない」はこの線では入れない・今の発言の決まった言い方 VIEWING_DELAYED_RE は前のまま）。テスト customer-circumstances 42
- **③検索の結果で選ぶ番は AIX の2択**（「物件が無ければそっちから送るので、その場面の時は2択にする」）: `app/lib/search-result-choice.ts`＝物件の AIX（物件ピックアップした・物件オススメ・物件を探す）で売上サポに今送れる候補が無い（pickupReady=false）時は alt_actions に【全力サポート】（画面のブレインのカードに2つ目の AIX として並ぶ）。note に「送れる物件があれば…無ければ全力サポート」。申込以降・候補あり・2段の約束の返信にした番は並べない。戻す `SEARCH_RESULT_TWO_CHOICE=off`。⚠ two_choice_mode（AIX か返信か）ではなく alt_actions（AIX か AIX か）で出している。テスト 8
- **④連投の「やる事の一覧」**（「直す必要がある…Claude Code の読み込み方」「たくさんの確認事項…表示されるようになるか」）: `app/lib/request-ledger.ts`（純関数・保存しない＝会話から毎回組み立てる）。連投の束を文に分け、依頼・質問・懸念を1つずつ（種類＝費用・空き・内覧・審査・写真・探す・入居・設備・契約条件・その他／道の目安＝返信・約束・AIX）。ポータルの画面の文字・画像の書き起こし・申込の書類・条件のフォーム・お礼だけは読まない。設備・契約条件はお客様の語ごと（駐車場とペットを1つにしない）。状態はその後のこちらの送信から: 未対応→約束した（約束の形でその項目に触れた）→完了（答えた・AIX で結果）。14日。
  - ブレイン: 今の束が2件以上なら【お客様の依頼の一覧】＋前の束の【まだ答えていない確認事項】（tag `brain:request-ledger`）／返信: 今の束が2件以上なら同じ一覧（全部に一言ずつ）。戻す `REQUEST_LEDGER=off`
  - 画面: 約束のバナーの下に同じ見た目で「お客様の確認事項（未対応 N）」の行（未対応／約束済み・道）。戻す `NEXT_PUBLIC_REQUEST_LEDGER=off`。一覧のバッジは下の「10/08 竹内さんの決定①」で入れた
  - line_tasks は (conversation_id, task_type) の pending が一意＝確認事項が複数でも1件に潰れる → 一覧は別に（会話から組み立て）
  - 出口: `uncoveredRequests`（下書きが触れていない項目）。人の最初の手打ちに当てると 60日 192束中 81 で「抜け」（人は1通目で1つ答え・残りは AIX や次の通で果たす形が多い）＝誤検知0にならないので最終チェックには入れない（ログ・監査だけ）。監査 `scripts/audit-request-ledger.ts --show=items|open|exit`（60日: 項目 1,698・2件以上の束 269・人の応答48時間の後も未対応 153）
  - テスト `request-ledger.test.ts` 16（W51・W23・288d47・969f01・4a79a4・3d9b67 の実物）
  - **10/13 ゆなまる「答えているのに残り続けている」**: ①網の取りこぼし（cover v2・`REQUEST_LEDGER_COVER_V2=off`／`NEXT_PUBLIC_…=off`）: 契約の段取り（申込・書類・本人確認）・審査（緊急連絡先・在籍・保護者・審査を出しての依頼に「お申込み」）・探す（お部屋探し・ご説明）・駐車場＝パーキング・礼金の交渉の結果（減額）・御見積書（初期費用：N円）は持ち込み/空き/費用の答え・「お送り頂きました〇〇…」の AIX・電話/対面（「先程はお電話」「本日お時間頂き」・同じ通の約束は約束済み）・申込のフォーマットは答えにしない・「他のところで見積…」は費用。30日 新しく済み 22・済みでなくなった 0（`scripts/audit-request-ledger-cover-v2.ts`・残りは `scripts/audit-request-ledger-open-now.ts`）。②画面の realtime と読み直しの経路で `isAix` が抜けていた（page.tsx）。
  - **10/13 P0「判断はすべてブレイン基準」（9eb6aa9c）**: 状態はブレインが決める。brain-core が網の候補（最大10・r1..）と網の見立てを材料に出し、出力 `request_status`（done/promised/open/withdrawn・via）を `suggested_aix_meta.request_status`（{at, items:[{key,status,via}]}）に保存。画面の帯・一覧のバッジは `applyBrainRequestStatus`（ブレインの判断を使い、判断が無い項目・ブレインの「まだ」の後にこちらが送った項目だけ網）。既定 off・入れるのは `REQUEST_STATUS_BRAIN=on`（未設定＝ブレインに聞かない・前の注記）／`NEXT_PUBLIC_REQUEST_STATUS_BRAIN=off`（画面・バッジが使わない）。比べる試し `scripts/request-status-brain-compare.ts --conv=auto`
  - **10/13 上の帯の折りたたみ**: `app/components/TopBandsFold.tsx`（必ず・メモ・日付の無い約束・確認事項・約束の続き・申込30日の確認を札1行にたたむ・押すと展開・会話ごとに覚えない・急ぎだけ赤地・戻す `NEXT_PUBLIC_TOP_BANDS_FOLD=off`）
- **YUMA**（`scripts/yuma-grasp-circumstances.ts`）: DeepSeek 2回ずつ（off／on）: 〇日以降12日 on は方向に「10/20以降の候補日・抑える」2/2（off は「10月中以降」の読み違い 1/2）／5日 on は抑える 0/2・「10/13以降の候補日」1/2／ピックアップの約束の後のお礼 on は alt に全力サポート 2/2（off 0/2）／W23 on は審査の懸念に触れる 2/2（off 1/2）・288d47 両方 2/2・W51 は今の YUMA では off でも費用を落とさない（一覧は1件で注記なし）。最後の Claude: 5日＝viewing_invite・抑える提案なし／ピックアップ＝alt に全力サポート／W23 off＝審査を落とす→on＝「カードブラックでもご入居できるお部屋は多数…3件の募集状況確認」（御見積書の一文は落ちた）
- 費用: DeepSeek 70回 $0.45＋80回 $0.48／Claude 11回 $0.15＋11回 $0.12（＋DeepSeek 3回 $0.08）・漏れ0・止めた0・YUMA 以外0・自分の行（grcc-）は残り0
## 🧩 足りない把握の続き2（10/08 竹内さんの決定①②③＋追加 A・B・C・未コミット）
- **① 一覧のバッジ「確認事項 未対応 N」**: `GET /api/request-ledger/counts`（申込前・直近14日にお客様の発言がある会話だけ・発言も14日だけ・60秒のサーバーの記憶・スタッフ同士の会話は外す）→ `request-ledger.countOpenRequestsByConversation`（帯と同じ buildRequestLedger の未対応）。画面 `app/components/RequestLedgerBadge.tsx`（2分ごと・戻った時・必ず の札の右・白地に赤の縁 LIST_CHIP_TONE.request）。今の本番 71会話・約2,400通・バッジ 17会話・約2秒。戻す `NEXT_PUBLIC_REQUEST_LEDGER_BADGE=off`
- **② 2択のボタンの下の説明**: `search-result-choice.searchResultChoiceCaption`＝ブレインが物件の AIX で2つ目に全力サポートがある時だけ、物件の AIX の下に「物件あった場合」・全力サポートの下に「物件なかった場合」（10px 太字）。戻す `NEXT_PUBLIC_SEARCH_RESULT_CAPTION=off`
- **③ 予定が詰まって・出張中（日付なし）**: `customer-circumstances.holdFirstReason` が日付なしの「予定が詰まって／しばらく／当分／出張中・出張で行けない」でも抑える提案（日付があれば7日の線・「今週は無理」は入れない）。出張中（日付なし）・遠方は `ONLINE_VIEWING_LINE`「オンライン内見や、室内の撮影もご対応させて頂きます😊！！」（竹内さんの手打ち5通の最多形）をブレインの注記と appeal-timing（onlineViewing）に。「15日まで出張」は日付つき（COME_CTX に出張）・「来月5日に大阪へ戻る」も日付つき（RETURN_RE を広げた）。戻す `CIRCUMSTANCE_UNDATED_HOLD=off`・`CIRCUMSTANCE_ONLINE_VIEWING=off`・`APPEAL_ONLINE_VIEWING=off`
  - YUMA（`yuma-grasp-circumstances.ts` 場面 busy_now・trip_now・版 pre/on）: DeepSeek 2回ずつ＝方向にオンライン内見 on 2/2・pre 0/2（出張）。最後の Claude 1回ずつ: 予定詰まって pre=viewing_invite（後半の候補日）→ on=application_push（抑えて内覧は空いてから）／出張中 pre=phone_call → on=返信（オンライン内見・撮影と抑えた状態でのご内覧）。⚠ 下書きは最終チェック AIX_BOUNDARY_PROMISE の再生成と「内覧の希望→確認の約束」（confirmCtx）でオンライン内見の一文が落ちる（竹内さんに確認中）
- **A 「抑えたいですね」**: `further-discount.wishWithoutPointer`（願いの形で物件を指す語が無い・問いの形でない）は代表確認にしない。監査 `scripts/audit-further-discount-target.ts`（365日・代表確認 21→19・外れたのは人がお部屋を探した 9faff2ec・cb1a46e3 の2番だけ）。戻す `FURTHER_DISCOUNT_POINTER=off`
- **B 朝の挨拶は別の行**: 一意の索引を aix_action_items_one_pending_main／_morning に分けた（DB 入れ替え済み・migrate-schema も）。朝の行＝resolution_note が `rule:viewing_morning_greeting` で始まる。ブレインの登録・AIX の完了は main だけ読む（MAIN_AIX_ITEM_OR）・内覧挨拶の AIX は朝の行も済み・本文での済みは両方・画面のカードはブレインの行を先に。戻す `VIEWING_MORNING_GREETING_SIDE=off`（立てない＝旧）
- **C 取りやめの後**: ブレインの viewingDayGreetingDue も cron と同じ `viewingFlowCancelled`（流れの理由 customer_cancelled*）で出さない。戻す `VIEWING_DAY_GREETING_CANCEL_GUARD=off`
- テスト: request-ledger 17・search-result-choice 10・customer-circumstances 49・further-discount 6・viewing-morning-greeting 30・appeal-timing 35・viewing-invite-prefill 29・r10-decision 38
- 費用: DeepSeek 75回 $0.60／Claude 28回 $0.29（最後の確かめ・ブレイン4）・漏れ0・止めた0・YUMA 以外0・grcc- の行は残り0
## 🧾 保証会社の資料の答え・種類の表／内覧当日の朝の挨拶（10/08 竹内さんの決定 A・B・C・未コミット）
- **A** 保証会社の質問は資料に会社名（1社）があれば返信・無い／複数の物件／2社以上／種類を聞かれたが表で確かでない時だけ AIX【保証会社について】（contract-terms-question の guarantor_company に種類・通りやすさの質問を足した・GUARANTOR_TYPE_ASK_RE・brain-core プロンプトと aix-catalog の線を揃えた）
- **B** 種類の表は guarantor-companies.ts の1か所（basis・source）。本文で種類を言うのは確かな時だけ（guarantorTypeForText／resolveGuarantorForText＝AIX の先入れ・画像の読み取り・AixModal の自動の種類も同じ・GUARANTOR_TYPE_SURE_ONLY=off）。洗い出し scripts/audit-guarantor-names.ts（売上サポ 2,532行・画像 3,359・スタッフ 295通・AIX 37）。資料の読み取りの「ギャランティ」を別会社に数えていた穴も直した
- **C** cron /api/cron/viewing-morning-greeting（JST 9:15）: 確定した内覧の日の朝に AIX要対応「AIX【内覧挨拶→内覧前】」（viewing-day-greeting.morningViewingGreetingPlan・viewing-morning-greeting-server.ts）。済みは AIX か当日の挨拶の送信・その日はブレインの AIX なしで取り下げない・翌日に取り下げ。監査 scripts/audit-viewing-morning-greeting.ts（30日: 立てる 21・その日スタッフが挨拶 18）。VIEWING_MORNING_GREETING=off
## 🧩 足りない把握を足す（10/08 竹内「細かい部分に対応できるように、ブレインに足りていない部分があれば追加していく形で。今ある TPO の把握や日にちの把握みたいな形で」・未コミット）— 黄金ルール
- **型**: 外れた番を実データで読み「これを把握していれば竹内さんと同じにできた」物を型に分けて件数順に → スタッフだけが知る事（電話の中身・検索の結果＝新着待ちか・管理会社の答え）は把握ではなく AIX の番として外す（P0）→ 残りを決定論の純関数で読み、暦日・言った日・有効期限を付け、場面で要る時だけブレインの毎回変わる並び（customerStateBlockText）に短い注記で。戻す環境変数・実物のテスト・目で読む監査・YUMA の前後。設計知見 P1「【決定】ブレインに足りない把握は TPO・日にちの把握と同じ形で…」
- **数えた物**: `scripts/audit-r7-text-diff.ts --days=40 --out=scripts/.replay-out/grasp-r7diff-40d.jsonl`（下書き×実送信 610組）→ `scripts/audit-grasp-gaps.ts`（印ごとの件数・似ている度・中身の差・関係する差／`app/lib/grasp-notes.ts` が物差し）。中身の差のある 260組を1組ずつ読んだ型（40日）: 内覧の段階・当日 約21（手当て済み）／スタッフだけが知る事 約22（AIX）／会社の事実・手続き 約21（大半は手当て済み）／初回の挨拶・呼び方 約20（10/02・10/06 済み）／**お客様の事情 約16（今回）**／新着待ちか これから探すか 約13（検索の結果＝staff-only。2段:pickup 511番の 19% が「新着で…出次第」・送った件数や間隔では線が引けない＝AIX【全力サポート】の番）／頼まれていない約束 約12（9巡目済み）／壊れた下書き 約10（済み）／訴求 約10（10/07 済み）／連投の複数の依頼の取りこぼし 約5（残り）。
  - 差が出なかった物（把握の穴ではない）: 同じ日の何通目（似ている度 1通目 0.79・2〜3通目 0.78・4通目以降 0.71）・時間帯・曜日（0.75〜0.77）・前に伝えた文の繰り返し（「全力でサポート」を AI が書いた 124組中 人が残した 110＝89%）・電話の後（通話は messages に残らない＝staff-only）
- **足した把握「お客様の事情」** `app/lib/customer-circumstances.ts`（純関数・テスト `customer-circumstances.test.ts` 37）: 〇日以降なら来られる（暦日・言った日が基準・「9月13日以降」「22日以降」「10月頭に帰国」「来週末」）／しばらく来られない／遠方／引越しの時期の事情（更新・転勤・異動先・出産・退去可能時期）／同行者・一緒に決める人／体調。読まない物（180日の当たりを目で読んで外した）: お部屋の話（退去予定・募集・「内見できるのでしょうか」）・入居の時期・仮定の質問・申込の書類・条件のフォーム・保証や審査の家族。鮮度: 体調5日・しばらく10日・同行者21日・他60日・〇日以降は日付が過ぎたら落とす・同じ種類は新しい物だけ。
  - ブレイン: 毎回変わる並びに「【お客様の事情】内覧に来られる日: 10/20（火） 以降（今日から12日後）＝10/7（水） の発言「…」」（場面で要る種類だけ・ログ tag `brain:customer-circumstances`・`CUSTOMER_CIRCUMSTANCES=off`）
  - 訴求: appeal-timing の「すぐ来られない」に前の発言の〇日以降（2日より先）・遠方・しばらく来られないを足す（`APPEAL_CIRCUMSTANCES=off`）。訴求の監査（`scripts/audit-appeal-timing.ts`・6/1〜 1,526番）は前後で表が同じ＝当たる番は少ない
  - 量: 180日で 47発言（`scripts/audit-customer-circumstances.ts`・人の手打ちが事情に触れた 50〜75%）。費用は注記が出る番だけ約220字＝ほぼ0
- **YUMA** `scripts/yuma-grasp-circumstances.ts`（off／on・3場面: r 8/30 の実物を今日+12日に／前の発言の〇日以降→内覧したい／前の発言の遠方→気になります）: DeepSeek 2回ずつは揺れの内（on で方向に日付・抑えるが入る回が増える）。**最後の Claude（1回ずつ）**: 前＝「10月中以降の内覧希望」（日付の読み違い）・前の発言の〇日以降を方向に入れない → 後＝「お申込みでお部屋を抑えた状態でご内覧頂く提案」「10/20以降の候補日をAIXで出し、埋まる前にお申込みで抑える選択肢も」。⚠ 今回の発言の場面で後が application_push（AIX 申込へ）に倒れた1回（人は返信）＝見張りで確かめる
- 費用: DeepSeek 68回 $0.51＋Claude 19回 $0.22＋DeepSeek 5回 $0.08（最後の確かめの本文）・漏れ0・止めた0・YUMA 以外0・自分の行（grcc-）は全部消した
- **残り・竹内さんに聞く**: ①内覧調整の候補日（AIX の直近3日）をお客様の「〇日以降」から始めるか（viewing-invite-prefill・AIX 側）②「〇日以降・遠方」の時は内覧の日時より先に「抑えてから内覧」を勧めるのを決まりにしてよいか（人の手打ちでは r・愛乃・李維で形が分かれる）③連投の複数の依頼の取りこぼし（W23・W51 と同じ）④新着待ちの約束（「新着で…出次第」）は AIX【全力サポート】でよいか
## 🧪 9巡目（段1の前後）— 学習ルールの総点検を YUMA のテストだけで切り替えて前後比較（10/08 竹内さんの決めた順・未コミット・本番の ai_prompt_rules は書いていない）
- **切り替え（重ね）**: `app/lib/rules-overlay.ts`（AsyncLocalStorage の箱・globalThis に1つ）。`testFlags.rules_r9`＝off（今の DB）／on（段1: 無効239・書き換え61）／stage2（段1＋段2: AIX の振り分けの写し 無効137）。テストの会話・VERCEL_ENV なしの時だけ。ルールを読む所が全部見る: prompt-rules（queryRuleRows・global の5分キャッシュは使わない）・prompt-cache・brain-core（【絶対ルール】【線引き】行動の候補のルール）・suggest-next-action の BOUNDARY。上限のあるクエリは「上限＋無効の本数」を読んで外して上限で切る（SQL で無効にした後と同じ）。箱を開けるのは generate-reply と aix/action の POST。スクリプトは `runWithRulesOverlay(buildR9Overlay(v), fn)`。到達 `scripts/audit-r9-overlay-reach.ts`（返信 204→145行・ブレイン【線引き】55→35→33・AIX 物件確認した 99→29→11）。テスト `rules-overlay.test.ts` 21。本番の既定は変わらない
- **道具**: `scripts/yuma-r9-scenes.ts`（資料の質問12＋内覧4＋費用2＋オススメ2＋お礼・検討2・版ごとにブレイン・最終チェックはトレーラーから）／`scripts/yuma-r9-replay.ts`（r7 の写し・版ごとにブレイン・`--same-brain=off` で同じブレインで下書きだけ）／`scripts/audit-r9-replay-score.ts`（完全・近い・似ている度・道・作り事・RULE_VIOLATION）／`yuma-aix-scene-brain-test.ts --rules-r9=`（他の担当の行を待つようにした）／最終チェック1回目の RULE_VIOLATION の中身を `final-check:rule-violation-first` でログに
- **前後（DeepSeek）**: 再生 6巡目の 26番×2回: 版ごとにブレイン 似ている度 0.56／0.50／0.54・近い 11／7／7（52）だが on の2回の差 0.06 ＝ブレインの揺れ。**同じブレインで下書きだけ 0.55／0.54／0.52・近い 9／9／5**（off の2回の差 0.024・on と stage2 は返信のルールが同じなのに 0.02 差＝揺れの幅）。竹内さんの番（r7・10番）0.54／0.55／0.53。内覧（日付を今日に・8番）0.23／0.27／0.31・道 6／6／5。場面 37番×3: 資料の答え・退去予定日・フリーレントの根拠は3版とも同じ
- **作り事**: 増えない（場面 文 6／5／5・判定の1回目 5／4／3・再生は 0／1／1＝どちらもスタッフの送付文の引用で根拠あり）。**別の穴（版と関係なく全版で出る）**: 「もう少し安く」で交渉していないのに「これ以上の値下げは難しい」「最安値」と言い切る（見積前・後 6番中 off 5・on 3・stage2 2）＝P0 の型。最後の Claude はブレインが further_discount_daihyo（代表に確認）に倒すが本文で「最もお安く…」が1回
- **RULE_VIOLATION（1回目）**: 場面 2／1／5・再生 1／4／4（揺れ）。中身は「ブレインの指示の欠落」と FEEDBACK-821afc62 の取り違え（人の定型「お気に召されましたらお申込みでお部屋押さえ」全期間 85通・30日 14通を申込確約と読む）→ rules-review-r9 に ask で追加（確約「お送り頂き次第…」11通だけに絞る案）
- **ブレインの振り分け（段2の確かめ）**: 場面テスト 10場面×2 は3版とも同じ。再生 44番で off と違うのは on 1・stage2 3（どれもスタッフが返信した番で AIX 側へ）→ **最後の Claude で3番とも off と同じ**＝揺れ。Claude 21回（7場面×3版）も道は同じ（車の内覧は Claude では3版とも AIX【内覧調整】）
- **8巡目の残り2件（直した）**: ①礼金の番の頼まれていない見積書の約束＝出所はルールでなく estimate-context（礼金が COST_WORD）→ 契約条件の項目だけの質問は費用の質問にしない（`ESTIMATE_TERMS_ONLY_R9=off`）＋注記に「頼まれていない約束を足さない」（`CONTRACT_TERMS_NO_EXTRA_PROMISE=off`）。YUMA 2/3→0/6・Claude 0/3。線: 365日 契約条件の質問 45番の手打ちで見積の約束2通（含めて見積もりを頼まれた番だけ）②駐車場なしでブレインが物件送付→2段 pickup＝「駐車場付きを探す約束」→ 物件を指した契約条件の質問で答えが全部資料にあれば返信に倒す（`contract-terms-question.isTermsInquiryOnSentProperty`・`CONTRACT_TERMS_PICKUP_GUARD=off`）。YUMA 9/9・Claude 3/3。線: 物件を指した駐車場の質問 22番でピックアップの約束だけは 0
- **AIX 交渉の締め（直した）**: aix/action の mgmt_initial_cost（交渉）の「引き続き最大限サポートで締める」→ 人の交渉の結果（難しかった 16通・うち AIX 4）で 0通・「お手隙の際にご確認ください」4通 → 結果と理由だけ・「お手隙の際にご確認ください！！」か無し（`negotiationFailCloseRule`・`NEGOTIATION_CLOSE_R9=off`）。`scripts/yuma-r9-aix-negotiation.ts`（in-process・after は空の箱・`NODE_OPTIONS=--require <AsyncLocalStorage を globalThis に置く .cjs>` が要る）。旧でも DB のルールで「お手隙」が多いが重ね on の旧は代わりの策を2回足した→新 0・Claude 3件も形どおり
- **判断（親へ）**: 段1＝流してよい（返信の質・作り事・振り分けは揺れの内・礼金と駐車場の外れは入口で直した）。段2＝流してよい寄り（振り分けは Claude で同じ）だが、AIX の文（property_check_result 99→11行）の前後は AIX の生成で測っていない → 段2の後に AIX【物件確認した】の文を数件 YUMA で見るのが安全
- 費用（10/08 00:27Z〜03:58Z・自分の分）: DeepSeek 約2,750回 約$15.3（場面 $3.6・再生 $9.7・場面テスト $1.6・AIX 交渉 $0.2・他の担当の r10 $1.1 は除く）／最後の Claude 約120回 約$2.0（場面 $1.57・再生 $0.37・AIX 交渉 $0.11）・漏れ 0・止めた 12（再生の1番＝物件資料の「1995年04月」を生年月日と読む歯止め・数えない）・YUMA 以外 0・自分の行（r9sc-・r9scene-・test/r9sc-）は全部消した・条件の行の控えは空。⚠ 03:10〜03:50 に他の担当（yuma-r10-brain-replay）と重なった → 場面テストを待つようにして取り直した（結果は同じ）
## 🧪 9巡目 段2（AIX の振り分けの写し 137本）を AIX の文で測った（10/08 竹内「測ってちゃんと行う。AIX の所」・未コミット・本番 DB は書いていない）
- **効く所**: 段2は7つの action 別ルールだけ（global は同じ）。action 別の文が 60〜90% 減る（物件確認した 3,664→1,738字・内覧調整 4,780→953・物件オススメ 4,312→572・見積書 3,227→875・物件ピックアップ 2,447→702・申込へ 2,624→769・待ち合わせ 519→158・✨テンプレ生成も 物件オススメ 10,996→7,256 等）。固定テンプレの経路（物件確認した・待ち合わせの大半）は DB ルールを読まない＝変わらない
- **道具**: `scripts/audit-r9s2-aix-cases.ts`（本番の竹内さんの AIX の番を作る・LLM なし・書類の手前で切り名前は YUMA）→ `scripts/yuma-r9s2-aix-text.ts`（aix/action・aix-template-generate を同じプロセスで on／stage2・after は空・`NODE_OPTIONS=--require=<AsyncLocalStorage を globalThis に置く .cjs>`）→ `scripts/audit-r9s2-aix-score.ts`
- **結果（DeepSeek 72番×2版×2回＋物件確認・待ち合わせは4回）**: 内覧調整は良くなる（似ている度 0.59→0.68・入力に無い日付 78→41・候補日の抜け 16→10）。他は揺れの内（物件確認 0.66→0.64・待ち合わせ 0.82→0.80・ピックアップ 0.70→0.70・見積書 0.44→0.44・✨オススメ 0.43→0.42）。作り事は増えない。最後の Claude 8番×2版は全部 stage2 ≧ on → **流してよい**（SQL は作り直しても同じ 137本）
- 別の穴（版と関係なく両方で出る）: 物件確認した（会話を合わせる）で物件の件数を入力なしに「2件」と書く・見積書のカバーレターが「作成しお送りさせて頂きます」と未来形（送る時の文なのに約束の形）
## 🔀 10巡目＝「返信か AIX か」の判断を先に完全にする（10/08 竹内「返信か AIX の判断を先に完全にして、それから細かく」「AIXのボタンの種類・ピッカーの種類を分かっていたら簡単に完全にすることできる」「AIX の部分は AIX で止めれるので、次は返信を詰めれば自動返信できる」・未コミット）— 黄金ルール
- **ゴール**: AIX の番を確実に見分けて止める（特に AIX の番を返信にしない側）。指標は二択の一致率・AIX の番を返信にした率（危ない側）・返信の番を AIX にした率（止めすぎ）を分けて出す。AIX の文の質は今回は直さない
- **正解の表** `scripts/audit-r10-path-truth.ts [--out=]`（LLM なし）: 番ごとのスタッフの最初の行動＝返信／約束の返信（2段）／AIX（ボタン×主のピッカー＝`app/lib/aix-catalog.catalogKeyOfPress`・記録が無い押下は送った文から推定）／2段→AIX／なし。書き手＝最初の通の messages.staff_writer。申込以降（push 以外の申込へ・申込フォーム）と社内を除く・否決の後は戻す。ブレインは「スタッフの最初の行動より前の最後の判断」。黙って後で同じ AIX＝一致。ブレインの約束を人が省いて直接 AIX＝「決まりどおり」で別に数える
  - 5/30〜 3,513番（申込以降 922 除外）。6/26〜 2,713番: 返信 35%・2段 30%・AIX 28%・なし 7%（竹内さん 905: 2段 35%・返信 33%・AIX 31%）。竹内さんと従業員で多数派が違う小場面 20（`## 竹内さんと従業員で多数派が違う小場面`）
  - 本番のブレイン 9/12〜 725番: 二択 57%（決まりどおり込み 60%）・AIX の番を返信 16%（決まりどおり除く 6%）・返信の番を AIX 58%。**10/02〜 135番: 二択 65%（82%）・AIX の番を返信 決まりどおり除く 11%（6/57）・返信の番を AIX 23%**
  - 外れの最多＝止めすぎの物件の AIX（お礼以外の番に LLM の property_send／signal:pending_pickup）。線: 6/26〜 ピックアップの約束か物件の AIX か＝条件の番 竹内さん 126:5・質問 19:11（AIX は1時間超後）→ 当て直し（決定論）で 10/02〜 二択（決まりどおり込み）82→92%・返信の番を AIX 23→6%・危ない側は変わらず 6
- **AIX の全ボタン×全ピッカーの一覧** `app/lib/aix-catalog.ts`（AIX_PICKERS・AIX_BUTTON_LABELS から作る・64件）: staffOnly（送るスタッフだけが知る情報）・when（使う場面）・lines（似たボタンとの線）・brainSelectable・scenes。ブレインに判断の順番（①スタッフだけが知る情報が要るか②要らない→返信③要るが手元に無い→約束の返信④ある→どのボタン・ピッカー⑤情報が無くても AIX で送る物＝条件ヒアリングのフォーム・申込フォーマット・内覧挨拶）＋場面に関係するボタン・ピッカーだけ（1.3〜4.6千字）を渡す（brain-core aixCatalogText・`BRAIN_AIX_CATALOG=off`）。内覧挨拶の専用ピッカー（before／after:apply…search_change）を AIX_PICKERS に足した（after:search_new の穴）・確認した（条件・交渉）の「誰に確認したか」（代表・オーナー）も出す
- **直した決まり（全部 戻す環境変数つき・テスト `two-stage.test.ts` 75・`r10-decision.test.ts` 27・`aix-catalog.test.ts` 83）**
  - 物件の AIX はお礼・了承以外の番では約束の返信（two-stage `pickup_unless_ack`・brain-core が ackOnly を渡す・`TWO_STAGE_PICKUP_UNLESS_ACK=off`）
  - 同じ日（JST）の同じ件（確認・見積）の2通目からは約束を挟まず AIX（竹内さんの答え6・`promiseKindsToday`／`sameDayDirect`・`TWO_STAGE_SAME_DAY_DIRECT=off`）。ピックアップは対象外
  - 御見積書の後の「更に安く」＝AIX【確認します→代表確認（初期費用）】（竹内さんの答え1・`app/lib/further-discount.ts`・rule:further_discount_daihyo・2段にも ack_to_check にもしない・`FURTHER_DISCOUNT_DAIHYO=off`）。AIX_STAFF_NOTES・AIX_CAPABILITY_MAP の「管理会社あての空室確認」の誤りを直した
  - 交渉・申請の約束の後のお礼＝AIX【確認した→初期費用について】（答え7・promise:negotiation・台帳が「交渉させて頂きます」を約束と読まない穴・`NEGOTIATION_PROMISE_AIX=off`）
  - 確定した内覧の当日でまだ当日の挨拶が無い番＝AIX【内覧挨拶→内覧前】（竹内さん「忘れないため」・`app/lib/viewing-day-greeting.ts`・rule:viewing_day_greeting_before・LLM が AIX なしにした番だけ・`VIEWING_DAY_GREETING=off`）。実送信 `scripts/audit-r10-viewing-day-greeting.ts`: 待ち合わせで決めた内覧 82日＝お客様より先に挨拶 56・お客様の発言の後 14・挨拶なし 13。**お客様の発言の無い朝に出す（cron）は未実装＝提案**
  - 全力サポートをブレインの候補に（答え2・taxonomy・JEV・BRAIN_AIX_LABELS・能力マップ）。物件オススメの説明（旧「押下後に感情的フォロー・実測1分22秒」）を今の🌟カード・6つのピッカーに
  - 保留: 保証会社について（「どこか聞かれた時に使う」と 8巡目の資料で答える がぶつかる＝竹内さんに確認中）・物件オススメのピッカー（画面6種／Jev 3種・竹内さんに説明中）
- **AIX の文の差** `scripts/audit-r10-aix-text-vs-sent.ts`（aix_generate_log の最後の版×実送信の通・竹内さんの直し）: ⚠ aix_usage_logs.generated_text は送った文で上書き＝そのまま比べると全件一致に見える（静かに壊れる）。改善候補は報告の一覧（物件オススメ 新規 そのまま13%・新着 8%・ピックアップ 5〜10%・物件確認した 21%・見積書 87%）
- 再生 `scripts/yuma-r10-brain-replay.ts`（ブレインだけ・前後の版・日付を今日に・控えは回ごと）→ 採点 `scripts/audit-r10-replay-score.ts`
  - **r10b（DeepSeek・本番の過去の番 60・小場面×AIX/返信の層ごと）**: before 二択 68%（決まりどおり込み 85%）→ after 77%（92%）・AIX の番を返信に（決まりどおり除く）15%→11%（4→3/27）・返信の番を AIX に 15%→6%。竹内さんの番 21: 決まりどおり込み 81%→90%・止めすぎ 18%→0%。同じ番の本番の判断は二択 72%
  - 9割以上（after・n≥2）の小場面: ack:約束の後／見積の後／内覧の段取りの後・conditions:条件のフォーム・初回・cost:物件の指定なし・other:内覧の段取りの後／見積の後／紹介・property_share:1件（問いつき・費用も・送っただけ）／複数・送っただけ・viewing:内覧の可否・中身の質問／内覧の希望・日時あり（n が小さい＝本番の見張りで確かめる）
  - 最後の Claude（6番・$0.26）: 二択 5/6（申込の意思→申込へ・交渉の約束の後のお礼→確認した・内覧の質問・紹介・約束の後の話は返信で一致／内覧の後の番で人は新着を直接送った 1番が約束の返信）
  - 残りの危ない側 3: 御見積書の後の礼金の値下げ（再生は AIX の記録を写さない＝estimateSent が false・①材料）・畳の交換の質問（check_question＝答えるか約束の返信／人は確認した→設備 を直接）・「家賃もう少し下がったり」（人は新着1件を直接）
  - 再生で分かった誤り: 内覧当日の質問・付き添いの連絡・紹介にも内覧挨拶の AIX（3番）→ お礼・了承の番だけに・連絡（isViewingDayNotice）に LLM が挨拶を選んだら返信（rule:viewing_day_notice_reply）。同じ日の2通目は再生では場面の通が全部「今日」になり読み誤る→再生では前後とも off・正解の表の実際の時刻で当て直した（今日すでに確認・見積の約束がある番＝竹内さん AIX 直接 35／約束 17、無い番＝72／67）
  - ⚠ **事故（片付け済み）**: TaskStop で止めた再生（npx tsx）の子の node が Windows で生き残り、後から立てた再生と2本同時に YUMA の条件の行を写していた（約50分・r10a の行は捨てた）。YUMA の条件の行は自分の控え（元の行＝ai_summary あり）から戻し、r10scene- の行は0件を確認。以後は `Get-CimInstance Win32_Process` で yuma-r10 の node を探して止める
- 費用（10/08 02:49Z〜・自分の分）: DeepSeek 197回 $1.95（捨てた2本同時の回を含む）／最後の Claude 6回 $0.26・漏れ0・止めた0・YUMA 以外0
## ✍️ 書き手（竹内さん／従業員）で分ける（10/08 竹内「竹内のLINEか従業員のLINEかで考える方がかなり分析の質が変わる」「端末で…判断」「竹内でも鈴木って名乗っている」・未コミット）— 黄金ルール
- **基準**: 返信の書き方の正解は竹内さんの送信（設計知見 22802738 P1）。従業員（鈴木祥平さん・グループの LINE で確認）の送信は**中身（行為・事実・AIX の番・構成）だけ**使い、書き方の差を外れ・学びにしない。名乗り（鈴木・竹内）は判定に使わない（竹内さんも「鈴木」と名乗る）
- **これから（端末）**: 画面がブラウザごとの端末 ID を `x-staff-device` で添える（`app/lib/staff-device.ts`・page.tsx/AixModal の INTERNAL_AUTH_HEADER）→ `/api/send-line-message` が `staff_send_log`（LINE の message id・端末名・UA・IP なし）と `staff_devices` に残す（`app/lib/staff-send-log-server.ts`）→ トリガー `fill_message_staff_writer` が messages.staff_writer / _source / _confidence に写す。**端末→人は staff_devices.writer に竹内さんが1回付ける**。グループは speaker_user_id（hanbancyo_settings takeuchi_line_user_id／suzuki_line_user_id）。取れない経路: LINE 公式アカウントの管理画面から直接送った文（webhook に来ない＝messages に無い）・予約送信（cron＝端末なし・案だけ）。戻す `STAFF_SEND_LOG=off`・`NEXT_PUBLIC_STAFF_DEVICE_HEADER=off`
- **過去（文の癖）**: `app/lib/staff-writer.ts`（writerOf を移した・テスト `__tests__/staff-writer.test.ts` 20）。手掛かり 頂/致し/如何/御座/出来 ↔ いただ/いたし/いかが/〜でき（**ござは外した**・竹内さんも打つ）。資料文・定型（同じ骨が4会話以上）・自動返信の期間（5/17〜23・**8/16〜17 のお盆の自動返信**）は不明。直した文は下書きとの差だけ（writerFromEdit）。監査 `scripts/audit-staff-writer.ts --out=` → 埋める `scripts/backfill-staff-writer.ts --in= [--apply] [--with-context] [--print-sql]`
- **実測（5/30〜 手打ち・直し 3,970通）**: 竹内 確か29%・たぶん22%／従業員 確か13%・たぶん25%／不明10%。夜21〜朝10時（従業員がいない時間）で従業員と判定＝確か1%・たぶん7%（竹内さん側の誤りの目安）。平日10〜21時は 竹内 53%。同じ会話・同じ日に両方 18%（定型の文を従業員が送る形が混ざる）。名乗りを外しても A の割合 58%→57%（変わらない）
- **分析の分け方（直した）**: 見張り＝従業員の文は「言い回しが遠いだけ」を一致に数える（JUDGE_VERSION v6・verdict_detail.staff_writer＝竹内さんの番だけの一致率が出せる）／analyze-diffs＝従業員の直しから phrase・style を学ばない（構成だけ）／weekly-learning＝差分に【書き手: 従業員】の印／再生＝`yuma-r7-replay.ts --writer=takeuchi`／差の型＝`audit-r7-text-diff.ts --writer=`。戻す `STAFF_WRITER_SPLIT=off`
- **案（未）**: 手本の並び（generate-reply の ai_reply_examples 2か所を `sortExamplesByWriter` で）
- **過去の端末（10/08 竹内「よむ」で edge_logs を読んだ）**: 画面が messages を supabase-js-web で直接 insert する要求（UA・回線つき・約90日）を 10 秒の枠で照合 → 7/10〜10/08 のスタッフの送信 10,211通の **97% が端末1つに決まる**。端末は2系統: **竹内さん＝iPhone iOS18.5 Safari18.5**（自宅のケーブル回線 STARCAT・夜/朝/土日も・文の癖 99% 竹内）＋自宅の Windows Chrome149→154（たぶん扱い）／**従業員＝iPhone iOS18.7**（Safari 26.5.2→26.6→26.6.1・事務所の KDDI 固定回線＋docomo/SoftBank・10〜20時だけ・夜0%）。事務所の Windows Chrome152 は書き手を付けない（自宅の PC と UA が同じ＝場所で分ける）。HeadlessChrome＝自動のテスト。道具 `scripts/audit-staff-device-logs.ts`（EDGE_SQL を query_logs で1日ずつ→ `--edge=<dir>`・`--map=`・`--out=`）。日ごとのファイルは `scripts/.replay-out/edge-staff-device/`（IP は持たない・接続元は cityHash64 の頭4桁）
- **文の癖の精度（端末で検算）**: 従業員の向き 確か 99%・たぶん 97%／**竹内さんの向き 確か 86%（手打ち 84%）・たぶん 73%（手打ち 67%）**＝従業員も定型・下書きの「頂き」「出来」「鈴木と申します」をそのまま打つ。直した通は文全体でなく**下書きとの差**で（audit-staff-writer を直した・一致 82%→92%・`--edited-whole` で旧）。8/16〜17 の「お盆の自動返信」と見ていた 55通も従業員の iPhone から（自動返信ではなかった可能性）
- **過去の書き手を埋める**: `backfill-staff-writer.ts --device=<staff-device-labels.jsonl> --in=<staff-writer-labels.jsonl> --with-context [--apply]`。端末 device/sure（従業員 6,311・竹内 3,310）・自宅 PC device/likely 218／端末の無い通だけ文の癖を精度に合わせて（竹内さんの確か→たぶん・手打ちのたぶんは書かない）→ 合計 10,825行。グループの発言は `--print-sql`
- **ナレッジの整理**（`scripts/staff-writer-knowledge-sql.ts --device=`・判定は純関数 decideKnowledge）: 従業員が送った例から学んだ phrase/style 1,622行（端末 1,418・下書きとの差 204）→ 無効 376（口調の記述・定型だけ・呼び名の後で改行する決まり）／書き直し 719（`staff-writer.toTakeuchiNotation`: いただ→頂・いたし→致し・いかが→如何・お見積書→御見積書・お申し込み→お申込み・おすすめ→オススメ・でき次第→出来次第・下さい→ください・呼び名の後の改行を取る＝竹内さんの手打ちで 9割以上の表記だけ）／残す 409／迷う 118（NG/OK の指示・号室/金額/日付 → needs_clarification）。控え `ai_reply_knowledge_writer_backup`・戻し方つき。SQL `scripts/.replay-out/staff-writer-knowledge.sql`。LLM なし
## 📄 8巡目 竹内さんの決定（10/08）の実装 — 資料の契約条件・会社の事実・退去予定日の内覧・不具合（未コミット）
- **①資料に書いてある事は返信で答える**: `app/lib/contract-terms-question.ts`（純関数: 礼金・敷金・フリーレント・保証会社・保証人・入居時期/退去予定・駐車場・管理会社の値を聞いている文だけ＝交渉・条件の言い直し・一般の意味・近くの駐車場・URL・フォーム・書き起こしは外す／項目ごとに資料の該当の所＝terms・image_lines・pdf_text・image_details.lines／保証会社は guarantor-material.ts の1本／管理会社は資料の弊社帯（蓮産業）の次の元付）＋`contract-terms-answer-server.ts`（対象は pickEquipmentTargets と同じ→無ければ主のお部屋）。generate-reply とブレインに【📄 お客様が聞いた契約条件】。全部資料にあればブレインは 物件確認した／確認します／保証会社について（1社）／礼金だけの S9 を返信に倒す（`rule:contract_terms_in_material`）。出口: G6 の退去予定・入居時期の言い切りは文の日付が全部資料にある時だけ免除（`validate-reply.materialGroundsAssertion`）・最終チェックの判定役に [MATERIAL_FACTS]・見積金額内訳ゲートの groundText に資料の値。戻す `CONTRACT_TERMS_ANSWER=off`／`CONTRACT_TERMS_REPLY=off`／`MATERIAL_ASSERTION_EXEMPT=off`／`MATERIAL_FACTS_TO_CHECK=off`
- **フリーレントはスタッフが送った文に書いた物件だけ**（竹内さん最優先・資料からは読まない）: `app/lib/staff-free-rent.ts`（🌟のまとまりごとに yes／相談可／無い・探す約束や条件は事実にしない・保管＝送った文そのものを期間を問わず読み直す＝埋める SQL 不要）。契約条件の free_rent はこれだけ。出口 最終チェック `FREE_RENT_UNGROUNDED`（会話にスタッフの事実が無いのに「付く」と言った下書きを block）。線 `scripts/audit-r8-free-rent.ts`（スタッフ 180日 62通 → yes 59・相談可 13・無い 4・事実なし 6／AI の下書き 90日 14件で止める 0）。戻す `STAFF_FREE_RENT=off`・`FREE_RENT_EXIT=off`。⚠ 物件検索の pickup-wants-fit は資料の terms.freeRent から「フリーレント付き」を作る（検索の担当に確認が要る）
- 線 `scripts/audit-r8-contract-terms.ts --days=180`（値を聞いた番: 駐車場23・入居時期/退去36・保証人10・保証会社12・管理会社3・フリーレント3・礼金/敷金は直接の質問ほぼ0＝手打ちの礼金の文は物件紹介の「敷金礼金なしで初期費用を抑え」が主）
- **②会社の事実**: viewing_duration に「部屋数×15〜30分＋次の物件への移動」・`car_visit`（お近くのパーキング・365日 当たり3通 誤当たり0）・`no_ad_discount`（シャーメゾン等は AD が出ない物件が多い→割引の可否は御見積書・断言しない）。候補の枠 `viewing-slot-plan.interPropertyMoveMinutes`（物件の場所が離れている時だけ件数の間ごとに near 30・far 60 分・`VIEWING_SLOT_MOVE_R8=off`）。「2年先の入居は2ヶ月前から」は入れていない（竹内さん待ち）
- **④退去予定日が分かる内覧の希望**は確認の約束でなく「10月31日退去予定のため、11月1日以降にご内覧可能です！！」（手打ち180日 退去＋内覧 158通・A 88通の多数派＝vacating-notice.vacatingViewableSentence）。日付は送付の文→資料（`viewing-check-first.vacancyDateFromMaterial`・日付か月末だけ）。資料 60日 退去予定 583行中 日付あり 199。`rule:viewing_vacating_date_known`・`VIEWING_VACATING_DATE_ANSWER=off`。日時の指定は今まで通り AIX【内覧調整】を直接
- **⑥不具合の点検**: sent_properties の conversation_id 空 27,707行は全部 `line_group/shared`（売上番長グループへ出した候補）＝お客様には届いていない → property_customer_id で広げない（広げると候補を「送った」と数える・コメントを残した）。brain-fetch-spec のフレーズは対応表に無い state（first_reply・closed_won）で0件 → 既定に落とす（`PHRASE_CATEGORIES_DEFAULT=off`）。⚠ prompt-cache の対応表の cost_reduction・condition_hearing は phrase_dictionary に無いカテゴリ（hearing は anxiety_relief・viewing_invite だけ届く）
- テスト `contract-terms-question.test.ts` 59・`company-facts` 101・`viewing-slot-plan` 31・既存（assertion-ban・viewing-check-first・procedure-question・two-stage・final-check-staff-standard・equipment-question・greeting 等）通過・tsc 通過。YUMA `scripts/yuma-r8-scenes.ts`（下の結果）
- **YUMA（`scripts/yuma-r8-scenes.ts`・本番の売上サポの物件の資料・前＝8巡目 off／後）**: 12場面。前は保証会社・保証人・管理会社・礼金・駐車場・退去予定・フリーレント（送付あり）が全部「確認させて頂きます」・礼金は AIX【初期費用について】→ 後は 保証会社「エポスカード」・保証人不要（緊急連絡先）・管理会社「株式会社エンリッチ」・礼金1ヶ月・駐車場「空き1台 11,000円 軽のみ」・退去予定「10月31日退去予定のため、11月1日以降にご内覧可能です」・フリーレント（送付あり）「1ヶ月（家賃1ヶ月分免除）」を返信で答える／送付の無いフリーレントは確認の約束のまま／車は「お近くのコインパーキング」。最後の Claude 5場面も同じ道。途中で直した穴: 判定役（anomaly）が資料の「保証人不要」を FABRICATED にして確認に戻した → [MATERIAL_FACTS] を判定役に／rule_check が退去予定の日付を AIX_BOUNDARY_MOVEIN で消した → rule_check にも渡す・ブレインの文を materialFacts へ／check_question の2段から DeepSeek が確認の約束を書いた → 全部資料にある番は2段にしない。残り: 駐車場なし（七道）はブレインが「駐車場付きを探す約束」を選んだ・シャーメゾンは揺れ（断言はしない）
- 設計知見 P1: 契約条件・退去予定日の内覧（c91fa3f9 と被りの表示＝6巡目の内覧の確認の約束。日付が分かる時だけ上書き・退役はしていない）・会社の事実
## 🧾 8巡目 記録（10/08 竹内「大丈夫」・未コミット）
- 見積書の AIX は全件 estimate_records へ（60日 287通中 195＝68%・9月後半〜は52% → 292通全部・361行）。抜けは①物件確認した＋同封 82通（本文に【】も金額も無い）②見積書送るの本文空/【】なし 10通。決め方 `app/lib/estimate-record-items.ts`（【】→費用メモ→物件確認の物件名→「〇〇 101号室」→名前なし1行・source 列で区別・`ESTIMATE_RECORDS_ALL=off`）。過去分は `scripts/backfill-estimate-records.ts --days=60`（親が流す）。物件の台帳（property-thread）は「見積書を送った（割引 N円・初期費用 N円）」（AD は渡さない・`PROPERTY_THREAD_ESTIMATE_AMOUNT=off`）。
- 送った物件名: 物件オススメ 531通で記録0 → 本文の🌟から aix_usage_logs.property_names＋sent_facts（538/562）。物件送付は sent_properties（AIX の後 中央値4秒）から sent_facts.detail.propertyNames に足す（10秒・22秒待って読む）。`app/lib/aix-sent-names.ts`・`AIX_SENT_NAMES=off`。
- 見張り: __SHOWN__ の上書きは 10/07 のトリガーで止まっている（本番で 10/07 以降 0行・9/30〜10/06 は 275番中 88番で draft_last が消え draft_first は 3番以外残る）。新しい列 `line_watch_turns.materials`（brain.blocks/rag・reply.scene/spec/fetched・suppressed.draft＝出さなかった下書き）を `app/lib/line-watch-materials(-server).ts` が書く（`LINE_WATCH_MATERIALS=off`・列が無い間は書かない）。テスト `app/lib/__tests__/r8-records.test.ts`（27）。
- 続き（10/08 竹内「オススメした物件と、お客さんが送ってきた物件をちゃんと保管できていれば」）: AIX の送信の物件名（号室まで）を aix_usage_logs.property_names に（`aixPropertyNamesForLog`: オススメ🌟・物件送付は資料の読み取りから後で・見積書【】・待ち合わせ・内覧調整の🌟）。30日の下見 オススメ 0→100%・待ち合わせ 0→100%・見積書 0→96.6%・物件送付 0→92.3%・内覧調整 0→2%（本文に名前が無い）。過去分 `scripts/backfill-aix-property-names.ts --apply`（親が流す）。
- 台帳（property-thread）に2本柱: ①オススメした（recommendation_snapshots の🌟・要旨／今までどこも読んでいなかった）②お客様が送ってきた（画面の書き起こし・SUUMO/athome の共有文＋元の URL）＋食いついた・フリーレント（staff-free-rent・名前が別の行の時はその通の物件）・内覧の候補日/決定。名前の無い「前にオススメしてもらった物件」「最初に送った物件」は14日以内で推定。窓は30日で切らない（件数の上限・`PROPERTY_THREAD_DAYS=30` で旧）。戻す `PROPERTY_THREAD_ORIGIN=off`。30日の実物（`scripts/audit-r8-property-memory.ts`）: 持ち込み139件 前10.8%→後99.3%・オススメ247通 物件として 71.7%→100%。YUMA（DeepSeek 12回 $0.063・Claude 0）: 名前無しで聞かれた番の正しい物件 オススメ 1/2→2/2・持ち込み 0/2→2/2。テスト 46件。
## 🌙 時刻の挨拶を書かない・挨拶は「お世話になっております」（10/08 竹内「こんばんは。この時間に送るのおかしい…お客さんに送る挨拶は『お世話になっております』」・り 8f705d16・未コミット）
- 実物: お客様 10/07 20:40「こんばんは！⏎⏎サンライト阿倍野8⏎の202は⏎子ども不可ですか？」→ 下書き 20:41（bg-async・DeepSeek）「こんばんは！…」→ **10/08 11:07 の作り直し（generate-reply・DeepSeek・JST 11時）も「こんばんは！」** → 12:29 にそのまま送信（staff_writer 空）。＝夜の下書きの持ち越しではなく**オウム返し**。挨拶の決定は standard（正しい）だったが、注記に時刻の挨拶を禁じる線が無く・出口 GREETING_STRIP_RE が こんばんは を挨拶の行と見ず・standard は enforce=false で LLM の書き出しが残った。
- 実送信（`scripts/audit-time-greeting.ts`・365日の手打ち 6,299通）: 竹内さん 1,786通で時刻の挨拶から 2通（朝の「おはようございます」だけ）・お客様が時刻の挨拶で始めた番 8通→お世話 4・時刻 1。従業員 2,744通で 0。AI の下書きで時刻の挨拶だった 3件 → スタッフが「お世話になっております」に直して送った 2（朱莉・uran）・そのまま 1（今回）。
- 直し（`app/lib/time-greeting.ts`・テスト `__tests__/time-greeting.test.ts` 11件）: 入口＝buildGreetingNote の共通の行に「時刻の挨拶は書かない・置くなら〇〇さんお世話になっております！！」／手本の頭の時刻の挨拶は お世話 に置き換えて見せる（route.ts exampleTimeGreeting）。出口＝enforceOpening が時刻の挨拶も剥がす（standard→決定の挨拶に差し替え・none→本題から）。画面＝前に作った下書きを入力欄に出す時（aiDraft の自動セット・ai_draft_shown の戻し）、時刻の挨拶を今の日で直す（今日まだ会話文なし→お世話・あり→外す）。戻す: `TIME_GREETING_R11=off`／`NEXT_PUBLIC_DRAFT_GREETING_REFRESH=off`。
- **入れなかった物**: 画面で「今日すでに送った後のお世話になっておりますを外す」は監査 D で 122件中 外れ 32（スタッフが残して送った）＝誤削除0にならないので止めた。足す向き（日をまたいだ下書きに お世話 を足す）も入れない（standard は必須ではない）。
- 「り」（1字）は canonOf が名前にしない＝「お世話になっております！！」だけ（竹内さんのこの会話の 9/11 の送信も名前なし）。

## 👋 8巡目 挨拶は日にちごと（10/08 竹内「スタッフは日にちをまたいだら挨拶を入れている。日にち意識」・未コミット）
- 挨拶の番は「送る時刻の JST の日でこちらの最初の会話文か」だけ（`greeting.resolveGreeting` から continuedSameDay を外す・`GREETING_BY_DAY_R8=off` で旧）。`computeAlreadyGreetedToday` は資料文（🌟カード・【】見積・室内イメージ URL）を数えない（`GREETING_TALK_ONLY_R8=off` で旧）。
- 実測 `scripts/audit-r8-greeting-day.ts`（人の手打ち180日 5,496通）: 同じ日の2通目以降 3%／日をまたいだ続き（旧=挨拶なし）47%（60字以上 59%）／お客様の頭が今日 45%（60字以上 50%）＝続きかどうかでなく長さで分かれる。
- 60字以上だけ挨拶と見なした一致 4,584→4,748・出口が人の挨拶を消す通数 577→118（none→standard の向きだけ＝誤削除は増えない）。設計知見 8cacc646（P1）・8d67a054 は退役。
## 🔬 返信の文の質の巡 7巡目（10/07〜08・竹内「文のところちゃんとYUMAでテスト回して徹底的に」「一致しなかった番は1件ずつなぜ」「どれだけ細かく細分化出来るか」・未コミット）— 黄金ルール
- **物差し**: `app/lib/text-diff-types.ts`（下書き×実送信の差を15型に・isStaffOnlyReport＝③スタッフだけが知る報告を外す）／`app/lib/reply-subscene.ts`（9場面→小場面・前のこちらの文の種類つき）。監査 `scripts/audit-r7-text-diff.ts [--days]`（型×場面・小場面ごとに完全 n/n＝★）・`scripts/audit-r7-seams.ts`（区切り・文末）・`scripts/audit-r7-style-trend.ts`（人の書き方の半月ごとの推移と AI の差・**人の多数派は下書きそのままの送信を除いて数える**）・`scripts/audit-r7-opener-branch.ts`（開口語の決定の分岐×人）・`scripts/audit-r7-style-lines.ts`（挨拶の分岐×人）・`scripts/audit-r7-scene-words.ts`
- **30日 422組（本番の下書き×実送信）**: 完全一致 24%・似ている度 0.72。型の上位 改行52%・足した文44%・！41%・消した文41%・絵文字33%・言い換え32%・語尾29%・数字28%・冒頭27%。③を除いた小場面 63 で ★（完全 n/n）は n=1 の1つだけ。一番近いのは 条件のフォーム・初回（近い 30/30・完全 12/30・残りは人が半々で書く任意の1行＝「何卒よろしくお願い致します」の締め 66%→直近 33〜57%・初期費用の一文 54%）
- **見張りの外れ 58番（14日・返信の道）を1番ずつ**: ③ AIX の番 31／① 材料 8（連帯保証人✓5巡目・シャーメゾン／2年先の入居／駐車場＝会社の事実なし・竹内さん待ち・内覧の所要時間→直した・物件名✓4巡目・2部屋の数・頭金→直した）／② 読み違い 17（日付の書き方3→直した・内覧当日の連絡2→直した・また連絡1→直した・物件を送った番の冒頭1→直した・済み6・未4＝「ここで大丈夫」の申込の意思 W20／連投の一部を落とす W23・W51（W33 はブレインは見積の約束と言ったのに下書きは日時だけ）／情報の足りない画像の聞き返し W6）／対象外 2（469a614a 身内）
- **直した物（全部入口・出口で本文は書き換えない）**: ①reply-scene の語（遅れる・着きます・付き添い→内覧／頭金→費用／折り返し・決めて連絡→検討中・365日で変わる 11番を全部読んだ・`REPLY_SCENE_R7=off`）②内覧当日の連絡は「かしこまりました！！⏎お気をつけてお越しください😌！！」の2行だけ（action-ledger の当日の注記・人 12/17・`VIEWING_DAY_NOTICE_R7=off`）③決まった内覧の了承の日付「M/D日は何卒」（done-state.viewingAckLine・`VIEWING_ACK_DATE_SUFFIX=off`）④会社の事実 viewing_duration「1部屋15〜30分程」（人 3/3・`COMPANY_FACT_VIEWING_DURATION=off`）⑤開口語の注記（greeting.buildGreetingNote・`GREETING_OPENER_R7=off`）: 開口語なしの決定で「〜で始めても良い」→「本題から6〜8割・置くのは引き受け／はいの答えの時だけ」・開口語の絵文字（人 13%/45%・AI 22%/68%）・開口語の後は改行1つ（人 空行 8%・AI 22%）・物件を送っただけの番は かしこまりましたで始めない（人 37番中2番）
- **静かに壊れる・道具**: 再生は日付を今日に合わせないと内覧の番が壊れる（「10/6」の場面を 10/8 に流すと AI が「内覧いかがでしたか」）→ `scripts/yuma-r7-replay.ts --date-shift=exact`。同じフォルダで他の担当の next dev が動くと2つ目を立てられない → generate-reply の POST を同じプロセスで呼ぶ（版は環境変数で切り替え・同じブレインで前後）。**再生の控えのファイル名を回ごとに分ける**（同じ名前で後の回が先の回の控えを「前回の残り」と読んで戻した・10/08）。他の担当の控え（.*-yuma-pc-backup.json）が空でない間は待つ
- **内覧当日の連絡は台帳でなくお客様の文で**（reply-subscene.isViewingDayNotice → greeting の注記・人 365日 23番中13番が2行の形・`scripts/audit-r7-viewing-day-notice.ts`）。物件を送っただけ（isPropertyShareNoAsk）は懸念・言葉が残る番を外す（最後の Claude で「カードブラックなので…＋URL」に当たり懸念への返事を落とした）
- **YUMA の前後（before＝7巡目の直し off／after・同じブレイン・本番の過去の番・③を除く）**: r7a 質問・その他・検討中・お礼・内覧 67番（DeepSeek 1回）似ている度 0.46→0.47（質問 0.48→0.52・その他 0.45→0.51・検討中 0.53→0.56）／r7b 物件・条件・費用・申込 37番 0.56→0.57（費用 0.51→0.58）／r7c お礼・内覧（日付を今日に・2回）58 0.42→0.45（お礼 0.46→0.50）／r7d 内覧（当日の連絡の直しの後・2回）20 0.34→0.40・**当日・遅れ・向かう・付き添い 0.34→0.71（完全 0/4→1/4）**／r7f 最後の Claude 7番 0.39→0.47。**完全一致はどの小場面も n に届かない**（本文の DeepSeek が注記の「2行だけ」を守らない回がある・人が任意の1行を半々で書く）
- 費用（10/07 15:17Z〜10/08 02:45 JST・自分の分）: DeepSeek 約1,950回 $5.77（r7a 2.51・r7b 1.33・r7c 1.35・r7d 0.42・r7f 0.17）／最後の Claude 56回 $0.84（ブレイン 7・最終チェック一式）・漏れ0・止めた 8（r7b の申込の書類＝個人の値の歯止め・正しい）・YUMA の行（r7scene-）は全部消した・YUMA の条件の行は毎回戻した
- **残り（未）**: 「ここで大丈夫です」を申込の意思と読めない（W20）・連投の一部を落とす（W23 カードブラック・W51 費用の依頼・W33 はブレインは見積の約束なのに下書きは日時だけ）・情報の足りない物件の画像の聞き返し（W6）・「何卒」の締め・初期費用の一文・改行の位置は人自身が半々（決まりを決めるのは竹内さん）
- 見張りの画面（/watch の場面ごとの一致率）に「7日」「前の7日」（一致率・完全一致・番の数）の列を足した（line-watch-daily.sceneStats の prev7・same）
- kb-insert: 入れた行と同じ場面・話題の P0〜P2 で近さ 0.8 以上の行を「被っている可能性」として出す（自動では退役しない・`--overlaps-of=<id>` で確かめだけ）
## 🔁 返信の質の巡 6巡目（10/07・5巡目の質問への竹内さんの答え「１退去予定ではない場合は内覧誘導する ２最善のみなおしをする ３内覧調整する ４それでおねがい」＋P0 の点検・未コミット）— 黄金ルール
- **①内覧の希望（日時なし）は退去予定のお部屋だけ先に確認の約束・今見られるお部屋は AIX【内覧調整】＝内覧誘導**: `viewing-check-first.viewingRoomVacating`（台帳の確認の結果→退去予定の後に別のお部屋を送った `otherRoomSentAfterMoveOut`→資料の退去予定日→会話の退去予定の話）を brain-core が読み、退去予定の時だけ two-stage viewing_check（文「〇〇退去予定のお部屋となりますので、管理会社に内覧開始日確認させて頂きます」）。戻す `VIEWING_CHECK_VACATING_ONLY=off`。線 `scripts/audit-viewing-wish-vacating.ts [--jsonl=]`（200日 278番: 今見られる 234番で確認が先 5%・退去予定 44番で 17%）。YUMA 再生（`scripts/yuma-r6-replay.ts`・base＝5巡目）: 今見られる 39番 道の一致 36%±15→62%±15（外れ7中3は手打ち候補日→待ち合わせの数え方）・退去予定 17番×2 35〜47%（揺れ）・日時 5番 20〜40%
- **③候補日の前の初めての日時の指定も AIX【内覧調整】**: viewing-flow は date_agreed にせず wished＋`requested`（ブレインの材料・台帳の注記・帯に「〇〇を指定・まだ決まっていない」）。戻す `VIEWING_FIRST_DATE_INVITE=off`。条件付き・仮定の内覧（もし…埋まらなければ／次第で／したい場合は／空きましたら）は希望にしない（`CONDITIONAL_WISH_RE`・365日 524→509・戻す `VIEWING_CONDITIONAL_WISH=off`）
- YUMA 場面（`scripts/yuma-r6-scenes.ts`・3回ずつ・DeepSeek）: 今見られる 前 確認3/3→後 内覧調整3/3／退去予定 確認3/3（下書き「こちらのお部屋は退去予定のため、ご内覧可否・募集状況を管理会社に確認させて頂きます」）／台帳の退去予定（名指し）確認3/3（下書きは 1/3 で対象の無い「確認出来次第ご連絡」＝②）／初めての日時 前 待ち合わせ3/3→後 内覧調整3/3／候補日の後の日時 待ち合わせ3/3。最後の Claude 4回も同じ道
- **出口の直し**: 最後の Claude で退去予定の確認の約束が VACANCY_ASSERTION の置換で「最新の空き状況を確認しご連絡」に変わった → スタッフ（AIX の送付文）が先に書いた退去予定・入居中の引用は免除（validate-reply `staffQuotedRe`・final-check `staffQuoted`・人の手打ち 180日 26通中 7通が引用）。直した後の Claude:「こちらのお部屋は退去予定のため、管理会社にご内覧可能日を確認させて頂きます！！」
- **②学習ルール（ai_prompt_rules generate_reply＋global）の見直し**: 材料 `scripts/audit-prompt-rules-review.ts`（届くか・「」の言い回しが手打ち 365日 6,262通に何通・冒頭の呼び名 その日最初 60%／続き 16%・挨拶 53%／2%）。一覧 `app/lib/rules-review-r6.ts`（無効45・書き換え7・AIX の ebad7f1c）。**SQL は竹内さんが流す**: `npx tsx --env-file=.env.local scripts/rules-review-r6-sql.ts` → `scripts/.replay-out/r6-rules.sql`（控え表 ai_prompt_rules_backup_r6・戻し方つき・updated_at は触らない）。並び v2（`prompt-rules-format.orderRulesForInjection`・返信生成だけ・p8 以上・人の決め→自動の学習・FEEDBACK-*-gr は入れない・戻す `PROMPT_RULES_ORDER=v1`）。**90日の一律の格下げを既定で止めた**（ai-feedback・10/11 から FEEDBACK 321本が順に消えるところ・`FEEDBACK_RULE_DECAY=on` で旧）。前後 testFlags.rules_r6（on＝見直し後・off＝今の本番）: 再生 23番×2回 一致 37%→30%・一致+近い 52%→50%・似ている度 0.42→0.40（揺れの内）・最後の Claude 2番 同じ・文字 −17%
- **④見張りから外す2件は変更なし**
- **P0「AIX と返信の分け方」の点検**（`scripts/audit-p0-staff-only-facts.ts`）: AI の下書き 60日 850通で言い切り6通・前の会話に無い2通（どちらも人が消した）・ブレインの方向 0/2100・見張り 前1→後0。入口 F 節に「5. 交渉の結果・撮影した写真」を足した／出口 自動送信の関所 `findStaffOnlyFact` に4型（管理会社の回答・交渉の結果・撮影済み・入居可能日）`STAFF_RESULT_GATE=off` で戻す
- テスト: viewing-check-first 34・viewing-flow 50・rules-order-v2 16・staff-confirm-facts 57・assertion-ban 30・two-stage 65・final-check-staff-standard 25・aix-reply-set 22 等・tsc 通過
- 費用（10/07 13:00Z〜・自分の分）: DeepSeek 約787回 約$3.00（再生 ブレイン 約140回・下書き 約110回＋最終チェック）／Claude 28回 $0.84（ブレイン 6・最終チェック等）＋DeepSeek 6回 $0.07・漏れ0・止めた8（個人の値＝生年月日の番・数えない）・YUMA 以外0・YUMA の行・条件の行は戻した（残り0）
- 設計知見: c91fa3f9（内覧・退役 5b86e5e3）・00dc11e5（【汎用】ルールの並びと格下げ）・P0 の点検

## 🔁 返信の質の巡 5巡目（10/07・4巡目の質問への竹内さんの答えの実装・未コミット）— 黄金ルール
- **①学習ルール6本の無効化（竹内さん「大丈夫」）は SQL を竹内さんが流す**（f6e3cd53・ac177394・744f95e0・f4410208・886ac923・3f36ddb5 を is_active=false・b2d7bf7f から「『〇〇周辺全域から』といった自作のエリア表現も使わない。」を外す・updated_at は触らない＝上限200の並びが変わるため）。⚠ generate_reply では 744f95e0・f4410208 は上限で既に届いておらず、4本抜けると届いていなかった4本（「必ず文頭で顧客名を呼びかける」・他社の乗り換え・号室の具体・案内物件の変更）が入る。null の4本は AIX にも届いていた。前後の測り: `testFlags.rules_retire=on`（`app/lib/rules-retire-preview.ts`・exclude.keys で取り直す）で再生 24番（conditions/ack/other 各8・DeepSeek 1回）: 一致 19%→14%（1番）・近い 24%→38%・似ている度 0.42→0.44・conditions 0.59→0.65・割引の一文 A3/B5/人4 ＝下がらない
- **②室内写真は手元にあれば AIX を直接**: `room-photo-material.ts`（頼まれた物件＝property-thread の今の番の物件・無ければ直前に動きのあった物件。こちらが送った物件で持ち込みでない・既に室内イメージを送った・建築中でない＝手元にある）→ `two-stage roomPhoto`。無い時は撮影の約束（`rule:two_stage_promise(room_photo_shoot)`）。線 `scripts/audit-photo-material-at-hand.ts`（365日31通: ある19→直接11・撮影4／無い12→直接2・撮影1・会話単位の手掛かりでは分からない）。戻す `ROOM_PHOTO_AT_HAND=off`
- **③物件確認した の物件名は必須**: `property-name-required.ts`・AixModal（物件あった・室内写真）で仮の名前・空は送れない＋物件あったの上に SentPropertyPicker（お客様が今回指した物件を空いている欄に先入れ）。9/07〜 82通中 3通が「物件①」・室内写真 90日 6通は名前なし
- **④a 連帯保証人の誤答（d46290ff）**: 出所は4つ＝静的の決まりに電話が無い／会社の事実の枠に連帯保証人が無い／申込の書類の決まりが強い／**手続きの質問（procedure-question）が「必要な書類」を申込の書類と読み方向と材料を渡していた**。直し: company-facts `joint_guarantor`・company-fact-guard 2本（block・実送信365日 0通）・`procedure-question jointGuarantor`・GUARANTOR_VS_EMERGENCY_RULE。YUMA: DeepSeek 前は書類「追ってご案内」→後「実印での押印・印鑑証明書の原本」・Claude 1回も同じ。監査 `scripts/audit-joint-guarantor.ts`
- **④b 内覧の希望（日時なし）はまず内覧できるかの確認の約束**（`viewing-check-first.ts`・two-stage `viewing_check`・約束を果たすのは AIX【内覧調整】＝`promise:viewing_check`）。日時の指定は直接。⚠ 線 `scripts/audit-viewing-wish-first-step.ts`（180日279番）でスタッフが最初に確認の約束をしたのは 8番・候補日は 101番＝人の形と違う（竹内さんの決め）。戻す `VIEWING_CHECK_FIRST=off`。YUMA: 「こちら10/12の14時から内覧希望です」は viewing-flow が date_agreed（customer_date_time_no_proposal）で待ち合わせ場所になる（初めての日時の指定 180日8番＝線を引けない・今は触らない）
- **④c 条件が変わった番は送れる候補があっても探す約束を先に**（`two-stage.conditionChangedThisTurn`・brain-core の pickupReady）。見張りの外れ 4番（ブレイン llm の property_send・スタッフは探す宣言）。戻す `TWO_STAGE_CONDITION_CHANGE=off`。YUMA では property_pickups に行を入れると相場の観測（rent_observe_pickup_trg）を汚すので通しの確かめはしていない
- **④d 身内・業者の会話**: `test-conversations.ts INTERNAL_CONVERSATIONS`（種類・理由つき）に afbd1b8b（社内の業務連絡グループ）・56c4f0b0（業者の営業「賃太郎」）を足した。候補 `scripts/audit-internal-conversations.ts [--all]`
- テスト: company-fact-guard 78・company-facts 91・two-stage 65・procedure-question 65・room-photo-material 10・viewing-check-first 15・property-name-required 15・final-check 系・tsc 通過。YUMA の場面 `scripts/yuma-r5-scenes.ts`
- 費用（10/07 08:50Z〜・自分の分）: DeepSeek 約250回 約$1.12（再生 24番×2版＋ブレイン）／最後の Claude 19回 $0.26（ブレイン4・最終チェック15）＋DeepSeek 4回 $0.05・漏れ0・止めた0・YUMA 以外0・YUMA の行は消した（残り0）・YUMA の条件の行は戻した
- 設計知見（10/07）: 連帯保証人／室内写真の手元／物件名は必須／内覧の確認・条件が変わった番／【汎用】ルールの無効化は空いた枠まで試す


## 🔁 返信の質の巡 4巡目（10/07・見張りの画面の実例から：室内写真・物件ごとの状況・最終チェック・把握できていない部分・未コミット）— 黄金ルール
- **室内写真の約束は「撮影出来次第お送り」**（ゆなまる 10/7「この部屋の中って写真もらう事とかってできますか？」・竹内「室内の写真は撮影して送るもの」）: 9/23 の「撮影の約束を作らない」を改め、四者同名（generate-reply の写真の注記2か所・company-facts room_photo・aix-reply-set S11・brain-core ⑥・company-fact-guard の直し方）の例文を「室内のお写真撮影出来次第お送りさせて頂きます」に。出口 `room-photo-request.fixPhotoPromiseToShooting`（applySurfaceFixes の中・写真の依頼の番で撮影の語の無い未来形の受付だけ）。実送信の約束 8通中 7通が撮影付き・人の文で当たる物 365日 0通。YUMA: DeepSeek 2回・Claude 1回とも「室内のお写真撮影出来次第お送りさせて頂きます」。⚠ ブレインは写真の依頼に AIX【物件確認した→室内写真】をセットしなかった（action なし・3回中3回）＝2段の約束の道
- **物件ごとの状況の台帳**（S❤ 10/7 01:24「こちら礼金は少し安くなったり」= AIX の名前の無い見積書の画像への引用。AI はシャーメゾン フェリシード、スタッフはフェリオ永田）: `app/lib/property-thread.ts`（純関数）＋`property-thread-server.ts`。保存はせず既存の記録（messages の引用・sent_image_properties/sent_properties・aix_usage_logs・estimate_records）から毎回組み立てる。AIX の画像は記録のある画像を目印に property_names の順で寄せる（無ければ画像数が物件数で割り切れる時だけ均等・それ以外は寄せない）・「物件①」等の仮の名前は「その前に費用を聞かれて答えがまだの物件」と推定。今の番が物件の話（引用・名指し）の時だけ ブレイン（customerStateBlockText）と返信（**引用の材料の隣**・申込の材料の欄では拾われなかった）に「▶ 今の番の物件・『こちら』＝〇〇」。戻す `PROPERTY_THREAD_NOTE=off`／testFlags.property_thread。監査 `scripts/audit-property-thread.ts [--conv= --at=]`: 14日 241番で物件の話 21・スタッフが物件名を書いた 5番は 5番とも台帳と同じ。YUMA `scripts/yuma-property-thread-test.ts [回数] [pt,photo] [--draft=<開発サーバ>]`: ブレインの礼金の物件 off フェリシード 3/3 → on フェリオ永田 2/3・下書き off 正 0/3 → on 2/3・最後の Claude ブレイン off 誤 → on 正
- **最終チェック「修正前→最後で減らない」**（`scripts/audit-final-check-persist.ts [--days] [--detail] [--sim]`）: 条件提示の RULE_VIOLATION 8件はスタッフが同じ形で送った誤発火＝学習ルール（f6e3cd53・ac177394・744f95e0・f4410208・886ac923・3f36ddb5）がスタッフの定型（初期費用も最大限割引・周辺全域・ご満足…全力でサポート）と永久ルール 12924481・10/01「全域にする」と食い違い。直し `app/lib/final-check-staff-standard.ts`: ①その学習ルールは最終チェックの [RULES] にだけ渡さない（返信生成は不変）②引用が本文に無い「言及がない／欠落／Brain判定で必須」の RULE_VIOLATION は外す（60日 6件全部スタッフも足さず送った）③行動宣言への「受け身」・永久ルールで使ってよい時の割引の一文への指摘を外す（判定はスタッフの初回 170通で 使ってよい時 48%・いけない時 14% 使用）。前後 DeepSeek 2回 RV 8→3／Claude 1回 RV 9→0・対照の AIX_BOUNDARY は残る。戻す `FINAL_CHECK_STAFF_STANDARD=off`。FABRICATED_NAME 5 は 10/06 の直し済み（し→角田・鈴木）・MISSED_QUESTION 4 は申込以降1・内覧の日程（AIX で答える）1・版違い1・誤発火1＝書き直しに渡しても直らない（入れない）
- **他の把握できていない部分**（見張り 7日 80番を読んだ）: 判定の作り 36（2段どおり 18・ノイズ 10・新着の送付が枠に入った 8）／内覧の段階 8／物件ごとの状況 6（上で対応）／会社の事実 5（連帯保証人「連絡はございません・本人確認書類のみ」は**事実の誤り**・大和リビング専任・相場）／資料で答えられる質問を AIX に回した 5／複数の依頼の読み落とし 5／2段の逆（条件が変わった時ブレインは AIX 直接・スタッフは約束の文）4／審査の履歴 2／情報不足の聞き返し 1
- 費用（10/07 07:25Z〜・自分の分）: DeepSeek 約228回 $1.18／Claude 112回 $0.72（最終チェック 96・ブレイン 3・開発サーバの最終チェック 13）・漏れ0・止めた0・YUMA 以外0。YUMA の行（messages・sent_image_properties・aix_usage_logs の r4pt-）は消した（残り0）
- 設計知見（10/07）: 「最終チェックの『修正前→最後で減らない指摘』は…3つに実物で分ける」「物件ごとの状況の台帳は既存の記録から組み立て…」「【汎用】NFKC は丸数字…・.in() に数百の URL…」「室内写真の依頼の約束は『撮影出来次第お送り』」

## ✅ 3巡目の判断待ちの決定の実装（10/07・竹内さんの決定3つ＋追加2つ・未コミット）— 黄金ルール
- **①見積の依頼は約束の返信→後で AIX【見積書送る】**: 2段（two-stage）は既に estimate_sheet を約束にしていた＝判断は変えず、文を手打ちの多い形「（物件名の）最大限割引させていただいた初期費用の御見積書を作成しお送りさせて頂きます😊！！」に（`TWO_STAGE_WORDING.estimate`・方向）。promise:estimate・申込以降は AIX のまま。見張り v5 two_stage_fulfilled に見積・持ち込みのテスト。当て直し `scripts/audit-estimate-promise-first.ts --brain --wording`（120日 182番: ブレインの AIX【見積書送る】26番は全部約束に）
- **持ち込みの約束は両方**（竹内さん「基本的には募集状況と最大限割引した初期費用の御見積書を両方」・けんじじ）: `two-stage` の `brought`（URL・物件の画像・件数・お客様の言葉）→ 物件確認した／確認します／見積書送る を `rule:two_stage_promise(brought_both)`「お送り頂きました（N件の｜物件の）募集状況確認させて頂きます😊！！確認出来次第、最大限割引させていただいた初期費用の御見積書を作成しお送りさせて頂きます！！」。線 `scripts/audit-brought-property-promise.ts`（120日 326番: 後で果たした形は 費用だけ 37/70・空きだけ 41/69・両方 37/58・言葉なし 56/129 で『両方』が最多）・`--check-two-stage` で 51番が brought_both に。後の AIX は物件確認した（物件あった＝御見積書同封・aix-task-link のまま）。戻す `TWO_STAGE_BROUGHT_BOTH=off`
- **②ブレインの場面の絞り込みを既定 on**（`brain-scene.ts`・戻す `BRAIN_SCENE_MATERIALS=off`）
- **③申込中・審査中は否決・取り消し・クレームの番だけブレインを回す**（竹内さん「申込以降は別のツール」＝形 (a)・(a') から置き換え）: `app/lib/post-apply-brain-gate.ts` を brain-core の入口（status の skip の直後）に。回す＝自分の審査落ち・detectSensitiveCase・語（否決・キャンセル・辞退・見送・やめ・保留・他の物件・他社・やっぱり・考えた結果・クレーム・おかしい 等）・申込へを押した後の否決の文脈（日数で切らない）。他は stampSkipped。読めない時は回す。戻す `BRAIN_POST_APPLY_GATE=off`。数字: 申込中 234回→26回・月 $24→$3・切り替えの取りこぼし 0/5（`scripts/audit-brain-post-apply.ts` の形 F）・語の線 `scripts/audit-post-apply-brain-gate.ts`（180日 852番・回す17%・回さない番の気になる語を目で読んで足した）。⚠ ブレインの AIX が当たった番 5/10・押した番 14/21 は落ちる（申込のツール側）。申込前に戻した会話は今まで通り
- テスト: two-stage 59/59・post-apply-brain-gate 26/26・brain-scene 8/8・line-watch-judge 36/36・tsc 通過。YUMA（yuma-aix-scene-brain-test kazuki/kazuki_prev/estimate）DeepSeek 7＋1回 約$0.14・Claude 2回 $0.24（持ち込み→brought_both・見積の依頼→estimate の約束）。返信の下書き（HTTP）は未実施
- 設計知見: f9e9333d（見積の依頼）・44fd05d5（持ち込みは両方）・1f61fa71（場面 on）・d23150a0（申込中の関門）。退役 7e15dadd・d8e3f641・7a173cb0

## 🧭 返信の質の巡 3巡目（10/07・竹内「設計知見と協力して徹底的に」「ブレインも動的な部分限定」「AIX-META も同じ観点」・途中で止めた）
- **RAG**: `kb.ts --scene=<場面>`（札「場面:〇〇」244行・題の型 KB_SCENES・点 +0.5）。場面の問い45で recall@5 0.73→0.96（holdout 0.75→0.92）・問いに語を足すのは逆効果。評価 `scripts/kb-scene-rag-eval.ts`・札付け `scripts/kb-scene-tag.ts`（控えあり）
- **ブレインを場面で絞る**（`app/lib/brain-scene.ts`・既定 off・`BRAIN_SCENE_MATERIALS=on`）: 83番×各6回 道の一致 72%±9→70%±9（差 −1pt±3＝揺れ）・材料 −12%（短いお礼 −33%）＝1回 約5%安い見込み。質の上がりは無し→竹内さんの判断待ち
- **約束の直後のお礼は2段にしない**（two-stage ackRightAfterPromise・`TWO_STAGE_ACK_WAIT=off`）: 本番120日 ピックアップの約束後のお礼 199番の80%は打たずに後で果たす（`scripts/audit-ack-after-promise-silent.ts`）。再生 短いお礼の道 48%→69%
- **AIX の判断のずれの直し**（竹内さん10/07の答え）: 見張り v5 two_stage_fulfilled／pickupReady は新しさ（freshPickupReady・`PICKUP_READY_FRESH=off`）／確認の約束は質問の中身で（check_question・`TWO_STAGE_CHECK_BY_QUESTION=off`）／内覧は段階を門・日時の指定は内覧調整を直接（`VIEWING_FLOW_GATE=off`）／約束が複数なら見積・確認が先（`PROMISE_ORDER_CHECK_FIRST=off`）／decision_source_no_aix（記録は no_aix:…）／469a614a を STAFF_INTERNAL に
- **検討中の決まりを1か所に**（reply-scene CONSIDERING_*・`REPLY_CONSIDERING_DOOR=off`）: 23番×2回 一致 +4pt±9・訴求が抜ける 22→13%＝入れたまま。**会社のルールを場面で絞る**（testFlags.rules_scene）は +0pt±9・確認に逃げる 0→5% ＝入れない（テストの旗だけ）
- reply-scene: 「よろしくお願い」を依頼の語にしない・お礼の語を除いた残りに中身がある発言は短いお礼にしない（1,000発言で41が other へ）・スタンプだけはお礼。テストの時計 `TEST_CLOCK_JST_HOUR`（試しの印がある時だけ）。DeepSeek への送信で孤立サロゲートを置換（wellFormedJson）。brain-core の ai_summary 保存の after() をリクエスト外でも動くように
- 道具: `scripts/yuma-r3-replay.ts`（条件の行を写す・ブレイン off/on×回数・下書きの旗・同時1本・控えファイル）・`scripts/audit-r3-replay-score.ts`・`scripts/audit-path-gap-by-scene.ts`・`scripts/audit-estimate-promise-first.ts`・`scripts/audit-promise-ack-path.ts`
- ⚠ 再生でブレイン6本同時→本番 DB が止まった（10/07）。以後は同時1本。YUMA の条件の行は taskkill で1回戻らず、10/01 の判断の控えから戻した（その後は控えファイルで戻す）
- **続き（10/07 午後）**: ①最後の Claude（6番 $0.23）: 検討中2番は扉の1文の種類（申込で抑える／内覧）がスタッフと同じ・約束の後のお礼2番は AIX【物件ピックアップ】（promise:pickup・下書きなし）＝スタッフの道と同じ・内覧の日時の指定2番は AIX【内覧調整】（スタッフは手打ち＝竹内さんの決め「直接 AIX」どおり）②短いお礼の判定 isShortAckMsg を reply-scene の ack に寄せた（`REPLY_ACK_UNIFIED=off`／testFlags.ack_unified）: 旧だけがお礼と読んだ 33（「福島区もお願い致します」「交渉お願いしたいです」等の依頼）を外し、新だけの 35（複数行のお礼）を拾う。食い違う番 11×2回で一致の差 ±0・近い 0→15%・似ている度 0.28→0.35 ＝下がらないので入れた。他の判定（isGratitudeReplyTPO・isShortAckOnly・isViewAck）は意味が違うので残した ③物件検索ブレインの材料（決め手の条件・`REPLY_PROPERTY_BRAIN` 既定 off）: 決め手の条件の会話 15番×2回で材料が届いたのは2番だけ・差 −8pt±16（揺れ）＝判断できない→既定 off のまま（再生で決め手の条件が立つ場面を作るのが次の課題）
- **未完了・判断待ち**: ~~見積の依頼で「約束の返信」か「直接 AIX」か・ブレインの場面の絞り込みを on にするか~~（10/07 決定・上の ✅ の節）・YUMA の要約が空のまま

## 🔎 AIX の判断のずれ（返信か AIX か）の型と出所（10/07・竹内「AIXの判断の部分なぜずれあるのかも深く徹底的に調査する」・調査のみ・直しは3巡目の担当へ）
- **道具**: `scripts/audit-aix-judgement-gap.ts [--days=45|--since=…] [--out=<jsonl>]`（brain_decision_logs の番×staffWindowOf の返事のまとまり・同じ連投は1番・スタッフが見た判断＝最初の行動より前の最後・YUMA／申込以降を除く・LLM なし）。型の札 R1〜R4（AI 返信×人 AIX）／A1〜A9（AI AIX×人返信）／O1〜O9（別の AIX）を `cause` に出す
- **数字（45日 572番）**: 2段の前（〜10/02 13:41 JST）476番 一致 45%・AI AIX×人返信 44%・別 8%・AI 返信×人 AIX 2% → 2段の後 96番 一致 63%・AI 返信×人 AIX 20%・AI AIX×人返信 14%・別 4%。2段の後の AI 返信×人 AIX の 17/19 は「約束の返信の番にスタッフが同じ30分のまとまりでその約束の AIX を押した」（R1 13・種類違い R2 4）＝決まりどおりを見張りが外れと数える。R1 を一致にし会話 469a614a（スタッフ同士らしい文・テストの印なし）を外すと 76%（68/89）。鮮度（判断がスタッフより後）は 0〜2% で原因でない
- **残りの型と出所**: ①古い未送付で2段が効かない（穴:G1・静かに壊れる）＝ pickupReady は property_pickups の pending の有無だけ → 98会話に pending（80会話は3日超・中央6.5日）・2段の後の物件の AIX 11番は全部 pending あり ②質問・受けに LLM が物件確認した／見積書 → 2段が「募集状況を確認する約束」に変える（穴:G3＋G5・道は一致・文は外れ・2段の 44番中 5番。前の時期の A2 43）③内覧: 日時の指定・変更・キャンセルに 内覧へ／待ち合わせ（A6 29→2）・「木曜日内見いけますか？」で待ち合わせへ段階を飛ばす（O4）・日程確認の約束が要る番（A5）④押されない AIX（A8 29→2）: guarantor_info 全期間押下0（提案17）・property_search 0/34・cost_explain 2・greeting_viewing 0 ⑤複数の約束が残る時の順番（穴:G4・O2/R2）: ブレインはピックアップ、スタッフは確認・見積を先に果たす ⑥確認↔見積の取り違え（O1 14→1・持ち込み物件は人でも割れる）
- **記録の穴**: brain-core は action が null の時 decision_source を捨てる → 2段・手続きの質問・資料で答える・連絡待ちで外した番は出どころが残らない（監査は digest.dir の書き出しから逆に読む）
- **直し方の提案（3巡目へ・未実施）**: 見張りの判定に「2段の約束＋同じ種類の AIX」を一致（two_stage_fulfilled）／pickupReady を新しさ付きに／2段の確認の約束は質問の中身で（資料・会社の事実で答えられる質問は返信）／内覧の AIX は viewing-flow の段階で門・日時の指定は日程確認の約束か2択／押下0の種類はブレインの候補から外すか2択（竹内さんの判断）／decision_source を常に残す
- 設計知見: 1468132d（本体）・64b499be（【汎用】外した決まりの名前を残す）・096fe0ed（【汎用】pending の有無で「送れる」を見ない）

## 🔘 押されない AIX 3種の文の質（10/07・竹内「文の質をあげてボタンとしてつかっていく」・未コミット）— 黄金ルール
- **押されない訳は3つとも判断でなく文・道具の側**（監査 `scripts/audit-unpressed-aix-text.ts --check=g,ps,gv`）
  - **物件を探す**（提案37・押下0）: aix/action に分岐が無く「Unknown action: property_search」＝押しても作れなかった → 分岐を足した（`app/lib/property-search-promise.ts`・手打ち 517通の型「かしこまりました！！／〔今回の条件〕で〇〇さんにオススメできるお部屋（新たに）ピックアップしてお送りさせて頂きます😊！！」・お詫びには「とんでもございません😊！！」・中身は LLM）。出口の注意は 号室・「お客様」呼び・形の記号だけ（額・内覧・見積・確認は手打ちでも書く＝手打ち 517通に当てて 0 通）
  - **内覧挨拶**（提案9・押下0）: **記録の穴**＝ピッカーは文を返信の入力欄に入れ普通の送信で送る→aix_usage_logs に残らない。生成 101回・送信 83回（そのまま30・直して53）。内覧前は LLM をやめ手打ち67通の3行を決定論（`app/lib/viewing-greeting-text.ts`・挨拶は「今日こちらが送ったか」だけ・初回の挨拶にしない）。内覧後は名前が無ければ呼ばない（「お客様本日…」12回）
  - **保証会社について**（提案20・押下0・生成0）: 1件の問いに5段の「一覧」を出していた → 形を3つに（`guarantorInfoShape`）: 物件1件＝「保証会社は〇〇となります！！＋種類の1行」／同じ物件に2社＝「1番手の保証会社は A（独立系）となり、否決の場合2番手 B（独立系）で審査される形となります！！」（同じ物件名のカード2枚・上が1番手）／2件以上で2番手あり＝「それぞれの保証会社確認させて頂きました！！・物件 会社（種類）…」／2件以上1物件1社＝今までの YUYA の一覧。物件1件・2番手の一覧は「会話を合わせる」も LLM なし（土台＋審査の不安がある時だけ「審査無事通過できますようにサポートさせて頂きます！！」）＝DeepSeek が1番手を消し・種類不明の会社に「ブラックでも通る可能性十分」を書いたため
- **YUMA**（`scripts/yuma-unpressed-aix-test.ts`・本番の15番・申込の手前・名前は YUMA・手打ちとの2文字 Dice）: 保証会社 固定 0.36→0.60・会話 0.38→0.64／物件を探す 失敗 5/5→0.69（DeepSeek）・0.74（Claude 5回）／内覧挨拶 0.82→0.85（形の記号・物件名の足し 0）。YUMA は今日他の担当が送っているので「お世話になっております」が付かない回がある（環境・本番では付く）
- 費用: DeepSeek 約43回 $0.10／Claude 5回 $0.033（property_search・Sonnet 5.5）・漏れ0・止めた1（DeepSeek の失敗→Claude を止めた・最小の型で返った）・YUMA の aix_generate_log 114行は消した
- **オーナー確認待ち**: ①内覧挨拶の送信を AIX の押下として記録するか（page.tsx の挨拶の送信に log-aix-usage・画面の担当）②同じ物件の2社は「1番手/2番手」と書く（手打ち 4/5）でよいか（エルズ＋日本セーフティ 6/01 は「と」で並べた）③興和アシストの種類（スタッフは「LICC系」＝信用系と書き「クレジットカード滞納歴を審査」と説明・マスタは不明）④物件を探すを押した時に Chrome 拡張の検索も積むか（今は文だけ）
- 設計知見: 「押されない AIX は『押した後に何が起きるか』を実物で見る」「【汎用】『押下0』の指標は押した道が記録に残るかを先に確かめる」（10/07）

## 🧭 返信の質の巡 2巡目＝場面の整理（10/07・竹内「根本なおす　場面によって重要な部分だけ活用して不要な部分を入れない等　まず場面を整理する力が必要」・未コミット）— 黄金ルール
- **場面の判定は1つ**: `app/lib/reply-scene.ts` の `resolveReplyScene`（お客様の今の番の文だけ・決定論）。ack／considering／question／conditions／property_share／cost／viewing／apply／other。新しい場面の分け方を足す時はここだけ直し、`app/lib/__tests__/reply-scene.test.ts`（本番の実文 64件）に文を足す
- **場面ごとの材料**: `SCENE_MATERIALS`＝入れない物だけを書く（安全の関門・履歴・台帳・挨拶・名前・日付は全場面で残す）。ナレッジ本体は残す（v1 で落としたら検討中・内覧で人の訴求の1文が消えた）。落とすのは「申込・内見に至った事例」（JSON・ブレインの contractExamples と二重）・条件変更/在庫/管理会社/質問の抜き出し 等の場面に関係ない指示
- **PHASE_GUIDE proposing はその場面のパターンだけ**（`phaseGuideForScene`・18,764字→1,865〜6,425字・other は全部・フェーズの禁止ルールは残す）。⑦'（特定物件の質問は確認の宣言で締める）は物件を送ってきた番だけ（質問の番は答えを書く＝確認に逃げる 25番の出所）
- **手本**: 同じ場面のお客様の発言の手本に +0.12（`SCENE_EXAMPLE_BOOST`）
- 戻す: `REPLY_SCENE_MATERIALS=off`。tpo_debug（reply_context_snapshot）に `replyScene`・`replySceneEvidence`・`sceneMaterials`、ログ `gen:scene`・`gen:blocks` に場面とパターン
- **測った事**: 返信生成の入力 平均 107,181 トークン（14日 430回）。判定は route.ts 内に約30系統（短い了承9・場面ラベル5）＋ PHASE_GUIDE のラダーで LLM がもう一度選ぶ二重管理。下書き×実送信の誤差（9/07〜 418番）: そのまま 33%・書き直し 17%（短いお礼 25%・質問 22%・内覧 31%）・確認に逃げる 6%（質問 12%・費用 16%）。要素の率（何卒・お気軽に・訴求 等）は場面ごとに AI と人でほぼ同じ＝誤差は「型の頻度」でなく番ごとの中身。見張り v4（30日・dry）: 一致 40%（71/178）・道の違い（AI 返信↔人 AIX 29・AI AIX↔人 返信 26・別 AIX 10）37%＝最大の型はブレインの AIX の要否
- **再生の前後**（`scripts/yuma-scene-materials-ab.ts`・本番の過去の番 34番・同じブレインの判断で off/on を同時に・`scripts/audit-scene-ab-score.ts`）: v1 1回 一致 26%→26%／v2 2回 一致 19%→24%・似ている度 0.41→0.41・行為の不足 0.18→0.15・訴求の足しすぎ 9%→6%。入力の文字数 ack −16%・considering −18%・question −15%・property_share −14%・apply −17%・viewing −16%・cost −9%・conditions −6%（キャッシュなし部分 約3割減）。最後の Claude 3場面: 短いお礼は人の文と同じ・質問は余計な「営業開始後に確認」が消えた・検討中は扉の1文が落ちた（残りの穴）
- **残りの穴（次の巡）**: ①検討中の決まりが4か所（PHASE_GUIDE F・場面一覧 1454行・PS_THINKING・TPO「申込誘導絶対禁止」）で食い違い、PS_THINKING の DOOR_OPEN_ANY_RE は「お気軽に」だけで満たされる ②ai_prompt_rules の generate_reply 291行（40,941字・条件なし）は全場面に毎回 ③短いお礼の判定がまだ9系統（reply-scene に寄せる）④道の違い（AIX↔返信）37% はブレイン側
- **静かに壊れていた正規表現（直した）**: `\s`→`s` の5か所（line-watch-judge の __SHOWN__ の印・customer-sim-shadow の APPLY_FORM_RE・estimate-handoff の [画像] 除外・guarantor-material・yuma-replay-scenarios の個人情報の網）。正規表現はシェル（node -e）で書かない
- **再生の落とし穴**: その番の実送信が手本に戻る（`testExcludeReplyText`・テストの会話だけ）／夜中に流すと営業時間外の指示が入る／本番の ai_draft（62%）と再生（20〜26%）は比べない
- 費用: DeepSeek 約 $3.94（返信生成 221回・ブレイン 38回・最終チェック一式）／Claude $0.70（ブレイン 3・最終チェック 21）・YUMA 以外 0・漏れ 0・場面の行は消した（r2scene- 0件）
- 設計知見: 「場面の整理の実装」「正規表現の \s が s に化ける」「再生の3つの落とし穴」（10/07）

## 🔁 返信の質の巡 1巡目（10/07・竹内「設計知見の最新の改善で今の LINE の返信の質を上げられる所を徹底的に調査…YUMA でテストしながら繰り返す」・未コミット）
- **今日の直しの届き方**: ack-topic-scope・appeal-timing（generate-reply の入口と自動送信の関所・見張り）／recency-reference・比較の形・new-build・pickup-wants-fit（AIX の2経路）／name-inside-word（最終チェック block）／closing-target（ブレイン）は import と配線まで確認・本番の配備は b350f936 まで READY。下書きの経路は bg-async・pending-drafts・画面の再生成とも全部 /api/generate-reply を通る（入口の分岐なし）
- **① 静かに壊れていた（最優先・直した）**: 見張りの控えで画面の印 `__SHOWN__` が draft_last を上書き → 返信の番 118 のうち 46（39%）が「印だけ」の na＝スタッフが下書きを読んだ番ほど一致率の分母から消えていた。`line-watch-judge.pickJudgeDraft`（draft_first を使うのは「文の版1つ」かつ「連投の最後の発言より後に作った」時だけ・それ以外は stale で比べない）・JUDGE_VERSION v4-2026-10-07・`verdict_detail.draft_src`。トリガー（capture_line_watch_turn）で `__xx__` を控えない直しは migrate-schema に書いた＝**本番の関数の入れ替えは竹内さんの承認待ち**。読み直しで na 95→56（241番）
- **場面ごとのずれ（14日・YUMA 除く・直した判定で読み直し）**: 返信:質問 42番 一致25%／条件提示 25番 55%／短い了承・お礼 18番 24%／検討中 14番 22%／その他 20番 20%／AIX:property_send 37番 47%／property_check_result 50%／viewing_invite 75%／meeting_place 80%。返信の場面のずれ 65 のうち 29 は「AI は返信・スタッフは同じまとまりで AIX」（物件確認の結果 12・見積書 8・物件の送付 7）＝2段の決まりどおり（約束→後で AIX）で文の質の外れではない
- **② 相場の質問（穴:G1＋G5・直した）**: `rent-question.customerAsksRentLevel` が「厳しいですか」「上がりますか」「いくらまでにしたら」「平均的に家賃いくら」等を落とし、材料が返信に届かなかった（365日の候補259通で足した形だけで当たる12通・スタッフは 8/11 で相場の事実で答える）。`askedFloorPlan`（問いが名指しした間取りの相場）・`rentAnswerFirst`（2段のピックアップの約束より先に相場の文で答える・2段の「家賃は書かない」とぶつけない）。監査 `scripts/audit-rent-question-1007.ts`・テスト rent-question（47）
- **YUMA**（`yuma-replay-scenarios --file=<場面>` ＋ `--pc-override`・場面は本番の五嶋／チンシャンの会話・名前は YUMA）: 前＝「確認しご連絡…隣接駅まで広げて」／「2LDKのご条件でピックアップ」（問いを飛ばす・関所 ok）→ 後（Claude のブレイン）「都島区周辺の2LDKの家賃相場は10万円から11万円程となります！！／2LDKのご条件で…ピックアップしてお送りさせて頂きます！！」。五嶋は 1/2 が答える（本文は DeepSeek・答えない回と数字が崩れた回は関所 rent_budget_missing で自動送信しない）
- **見つけたが直していない（竹内さんに確認）**: 予算の目安の文が「築年数は古め…築10年程」（中央値18年を10年刻みで切り下げ）＝読み手には食い違って見える／シャーメゾン（イエヤス割が適用できない・専任が多い）を会社の事実にするか（AI は「大東建託のブランド」と誤った一般知識を書いた）／入居が2年先（2028年3月）の時の決まり（実送信1通「2ヶ月前からサポート」）／分割の答え（9/30 の決まりは「カードなら分割可・3.24%」だが 10/01 のスタッフは「振込の一括のみ」）／内覧に車で来る時「近くのパーキング」（実送信3/3 同じ）を会社の事実にするか
- 費用（llm_usage_logs 17:20Z〜・env=local・他の担当の行を含みうる）: DeepSeek 65回 $0.34／Claude 25回 $0.36（ブレイン3・最終チェック一式）・漏れ0・YUMA 以外0・場面の行は消した

## 📍 お礼・了承だけの番の「読むべき範囲」（10/07・uran. 10/05「よろしくお願いいたします」に43日前の物件探しの宣言・竹内「どこを読み取る必要があるのか…監視部門と協力」・未コミット）— 黄金ルール
- **範囲**: お客様のお礼・了承は「こちらの直前の返事」への返事。読むのは【こちらの直前の返事の束】＋【それが答えたお客様の番】だけ（`app/lib/ack-topic-scope.ts` resolveAckTopicScope・72時間以内・ZWJ の絵文字 🙇🏼‍♀️ もお礼と読む isAckOnlyTurn）。範囲の行為（staffActsOf）・約束が残るか（topicOpen）・物件の話か・お部屋探しの話か・範囲の前の空き日数を出す
- **当てる場面は closedNonPropertyTopic だけ**（約束なし・物件の話でもない）: ①generate-reply の brainGuidanceNote で note・勝ちパターン・成約戦略の WE DO（会話全体の方針）を入れず【📍 今の番の読むべき範囲】を入れる（AIX のテンプレート最適化・AIX の後の一言は当てない）②auto-reply-dispatch が範囲の外の行為を書いた下書きを自動で送らない（`ack_topic_out_of_scope`・本文は変えない）③見張り v3-2026-10-07: スタッフが返さなかった番で下書きが範囲の外の行為 → different `no_staff_out_of_topic`（`verdict_detail.out_of_topic_acts`）。戻す: `ACK_TOPIC_SCOPE=off`（①②）
- **出所**（uran.）: ブレインの reply_direction は正しかった。4分前の全体分析の winning_pattern・closing_strategy と fresh の note「新着ピックアップを送る」が「WE DO 宣言1文（必須）」で生成に入った（穴:G6）／返信不要の入口は「ご連絡いただけましたら…対応させて頂きます」を締めと読めず「🙇🏼‍♀️」でお礼とも読めなかった（穴:G1）／最終チェックの DOUBLE_DECLARATION は warning で書き直さない／見張りは na で数えなかった
- **実送信**（`scripts/audit-ack-topic-scope.ts`・6/1〜）: 閉じた・物件以外 38番＝返さない 7・AIX 2・文字 29（範囲の中 23・外 6＝探す宣言 3）。お部屋探しの話の範囲 460番はスタッフも行為を足す（329 中 136）ので口を出さない。紹介の実物 97962e93 は紹介の話題の中で締めた
- **止めた判断**: 本文から消す出口にしない（スタッフも 6/29 足す）／返信不要にしない（29/38 返す）／previous-send-note.isShortAckOnly に ZWJ を足さない（増えた分で返信不要が止めるのは 2・どちらもスタッフは返した）／7日以上空いた番は 2番で線が引けない
- **YUMA**（`scripts/yuma-ack-topic-scope-test.ts`・uran の本番の last_brain_meta を名前だけ YUMA にして渡す）: プロンプトの前後（DEBUG_PROMPT_DIR）で WE DO 必須の2行→範囲の1行を確認。下書きは前後とも範囲の中（本番の1通は再現せず）。DeepSeek 18回・最後の Claude 2回
- ⚠ 並行の訴求のタイミング（appeal-timing）が同じ場面で `kind=apply level=suggest reason=了承・お礼・内覧の後` を出していた（YUMA のログ）。範囲が閉じた番で申込の訴求を足すと同じ穴になる→担当と合わせる
- 設計知見: 「お礼・了承だけの番は『読むべき範囲』…（uran. 事例）」（ブレイン診断／穴:G6／穴:G1／見張り）・「【汎用】見張りの『スタッフが送っていない（na）』は数えないと AI だけの行為が見えない」

## 📅 AIX【内覧へ！】の日はお客様の指定だけ先入れ・内覧の AIX に「この会話で送った物件」の候補（10/07・ゆいと 10/5「日程はお客さんから指定がなければいれない」／10/6 待ち合わせ「送った物件選択してそこから」／チンシャン 内覧誘導「実際に送った物件のところ読み取って選択」・未コミット）
- **日の先入れ**: `app/lib/viewing-invite-prefill.ts` の1関数（customerViewingDateSpec → resolveViewingInvitePrefill）。お客様の最新の発言に日付＝その日だけ・内覧日指定あり／土日・週末・平日・今週・来週・再来週・「土日しか」＝幅の中の空いている日を最大3つ／**指定なし＝どの日も入れない**（スタッフが選ぶ）／退去予定は 9/19 の決まりのまま。戻す: `NEXT_PUBLIC_VIEWING_INVITE_PREFILL=nearest3`
- 帯 P3.2.5「内覧の希望あり → AIX 内覧へ！」は日付が無くても内覧日指定ありで開いていた → AixModal の初期値で日付の指定がある時だけ ON。内覧日指定ありで日程の欄が空でも「日程を入力してください」で止めず、通常の形（チェックした日・無ければ日程なしで伺う）へ
- 出口: aix/action 内覧へ！（通常・会話を合わせる）で材料（calendar_info・希望日・退去予定・候補日時）が無い時だけ `stripUnbackedScheduleLines`（「直近ですと／M/D(曜) HH:MM」の行）
- 監査 `scripts/audit-viewing-invite-prefill.ts`（120日 101件）: 指定なし 78件でもスタッフが送った文の 97%（75/77）に日程あり＝**10/02「直近3候補」と食い違う。オーナー確認待ち**
- **送った物件の候補**: `app/components/SentPropertyPicker.tsx`（材料は GET /api/estimate-handoff＝見積書作成と同じ）＋ `app/lib/viewing-property-candidates.ts`。待ち合わせ（物件資料の上・1つ）／内覧へ！（物件名の上・1つ）／内覧誘導（page.tsx・物件の枠の上・複数）。押すと物件名・号室・資料の画像・所在地（待ち合わせ。資料の文字に所在地が無い時は資料の画像を extract-meeting-place へ・番地なしは既存の赤字で止まる）
- 先に選ぶのは欄の物件名（1件目の決まり）と同じ候補か、お客様の最新の発言の引用・名前・持ち込みで決まった物件だけ。待ち合わせでは「ここも行けますか？」（追加の内覧）の引用を選ばない（待ち合わせ＝1件目）
- 監査 `scripts/audit-viewing-property-candidates.ts`（待ち合わせ 86通）: 書いた物件が候補に 51/86・先に選んだ＝書いた 2／違う 1／選ばない 83・資料の文字の所在地が番地まで 2/51（画像あり 33/51）。待ち合わせに複数件を書いた実送信は 1/110＝文の型は1件目のまま
- テスト: `app/lib/__tests__/viewing-invite-prefill.test.ts`（23）・`viewing-property-candidates.test.ts`（16）

## 🧱 束に無い特徴を書かない（リノベ・築浅）・JSON の名残の出口・「新築」は未入居だけ（10/07・Ryoichi kiritsuke「築浅またはリノベ」＋末尾の "}・ゆなまる「2025年5月築の新築」・未コミット）— 黄金ルール
- **"} の原因**: Ryoichi の下書き（aix_generate_log 8b139bd2・10/05 04:45 UTC）は ⑰ readAixMessageJson（6f1832a8・10/06 15:44 JST）より前。⑰ 以降の AIX 37通に名残 0。念のため aix/action の finalize の先頭に `stripJsonEdgeResidue`（aix-message-json.ts・端だけ・中に鍵が残る形は触らず送信 API が止める）。監査 `scripts/audit-aix-json-edge.ts`: スタッフの送信 14,382通で変わる 0／下書き 3,087通で 7通を落とす
- **リノベ**: pickup-wants-fit が「築浅かリノベ」を OR で照らす（築年が合う or 資料の文字でリノベ済み＝listing-renovation）。語は束が持つ側だけ（Ryoichi: リノベ済み 0/9・築浅 7/9＝「一部」→ ②に書かない・注記に「リノベと書かない」「『築浅かリノベ物件』を写さない」）。「2LDK以上」も照らす（9/9 合う）。出口 findUnmetWantClaims: リノベ0なのに「リノベ」・築浅が一部なのに「築浅」→注意。監査 `scripts/audit-pickup-wants-claims.ts`（売上サポの束13件で下書き1・スタッフの送信0）
- **効かない所（竹内さんに相談中）**: 手で入れた画像の束（pickup_ids なし）は行の事実が無いので照らせない。30日で物件ピックアップの送信 171・売上サポから来た束 57（約1/3）＝多くは照らせていない
- **新築**: `app/lib/new-build-claim.ts` fixStaleNewBuildClaim を normalizeBannedPhrasing の最後に（「YYYY年M月築の新築」で13か月以上前→「築浅物件」）。aix-template-generate は当たりの条件に newBuild（と漏れていた kurai・emoji）を足した。入口 SMORA_COMMON_RULES に「新築は未入居の時だけ」。物件オススメは資料の行が newBuild=false なのに「新築」→注意。監査 `scripts/audit-new-build-claim.ts`（AI の下書き 16通が直る・スタッフも 18通「1年以上前の新築」を書いていた）
- 試し（小さな指示・DeepSeek 9回 $0.0019＋Claude 1回 $0.0036）`scripts/yuma-pickup-renovation-note-test.ts`: 注記なし 3/3 がリノベ・築浅を書く／注記あり 0/7
- テスト: aix-message-json（21）・pickup-wants-fit（67）・new-build-claim（16）

## ↩ 引用の枠に引用元の画像と物件名・同じ流れの複数の引用を材料に・新着カードに「AIXツールで開く」（10/07・Ryoichi kiritsuke「ここと」「ここを見に行きたいです」・未コミット）
- **原因は画面だけ**: 引用先（line_message_id）・画像（Storage 200）・どの物件か（sent_image_properties: リヴィエール桜之町東 102／アトリエール堺寺地町 103）は全部揃っていたのに、page.tsx の描画が「画像なら "[画像]" の文字」を出すだけだった
- 画面: `app/components/QuotedReplyBanner.tsx`（useQuotedMessages＋枠）・`app/lib/quote-preview.ts`（純関数）。LINE と同じ「スモラ／写真＋48px のサムネイル」＋分かる時だけ「🏠 物件名」（送った時の記録 sent_image_properties→sent_properties＝ブレイン・生成と同じ出所・推測しない）。押す→引用元の吹き出しへ移って光る／画面に無ければ画像を拡大。サムネイルを押すと拡大。保存期限切れ・読めない画像は「写真（保存切れ）」。お客様の画像の書き起こしは枠に出さない
- ⚠ 静かに壊れる: `.in("image_url", URL 100本)` は GET が長すぎて fetch failed → 物件名 124枚中 7枚しか出なかった。20本ずつに分けて 111/124（90%）
- 材料: 生成・AIX の引用（quoted-context.resolveLatestQuotedContext）は**最後の1通だけ**だった → 同じ流れ（続けてのお客様の発言）のほかの引用を `otherQuotes` で渡す（quoted-note.formatOtherQuotesLine・物件が2件以上なら「N件すべての話・1件だけの話として返さない」）。ブレインの履歴（brain-core）は前から1通ずつ物件名が付いていた。60日で 10分以内に別の物を続けて引用 57組
- 新着カード（NewArrivalCard）: 物件オススメの物件名の下に「AIXツールで開く ↗」（高さ32px・▼を開かなくても押せる）。物件オススメの無い回は札の下に。中身は今までの ▼ の中のボタン（/conditions?pickup=…&batch=…・既読も入る）を表に出しただけ
- テスト `app/lib/__tests__/quote-preview.test.ts`（15）・監査 `scripts/audit-quote-preview.ts --days=60`（読むだけ）

## 🎯 決め手の条件をブレインの材料に（10/07・H0N0KA.「家賃が更に5,000円程低いお部屋が見つかれば決まる」・ゆいと「次カウンターキッチンで条件にあった物件があれば決まる」・未コミット）
- brain-core の【物件検索統括】の下に【決め手の条件（closing-target・会話から決定論）】（きっかけの発言・像・状態 found/partial/active・登録か一時か）。材料だけで言い回しの指示は書かない
- 穴（G1 材料の欠け）: 家賃の「下がったりしないですよね」は家賃の相場の質問（customerAsksRentLevel）にも当たり、次の探し方には何も効いていなかった／ゆいとの「カウンターキッチンのとこは少ないですかね？」は equip_add・permanent なのに条件の橋の Haiku が {} → こだわりの欄に入らなかった（橋に決定論の補いを足した）
- 詳しくは memory/dept_search_tool.md の 2026-10-07「決め手の条件」。止める: `CLOSING_TARGET_MODE=off`

## 🏠 物件ピックアップの文に「束と要望の合う／合わない」・内装の色（10/07・会話「し」角田さん 白基調・竹内「希望の条件に合っていない部分をちゃんといれたうえで、具体的に内覧訴求」・未コミット）— 黄金ルール
- 穴: AI の下書きが合っていない「内装白」を合う物として書いた（材料は間取り・家賃・区だけで、どの要望が束に合うかを知らなかった）
- `app/lib/pickup-wants-fit.ts`（純関数）: 売上サポの行（terms・equipment.match・parsePickupFact・内装の色）×希望条件の文 → 束全体で 合う／合わない／一部／分からない。注記は②に「合う」だけ・「合わない」は③に実送信の型「こちらのN部屋白基調のお部屋では御座いませんが、敷金礼金0円の為初期費用面を抑える事が出来ます！！」・件数「こちらN部屋となります」
  - 家賃・築年・間取りの外れは広げた時の書き方に任せる／初期費用（礼金あり）の外れは注記に載せない（割引で下げられる）／1部屋でも分からなければ「合わない」と言い切らない
  - 出口 `findUnmetWantClaims`＝注意だけ（本文は変えない）
- `app/lib/pickup-wants-fit-server.ts`＋`aix/action`（bundleFit → pickupFactsNote・会話を合わせるの③の追加・pickupSendExitNotice）。戻す: `PICKUP_WANTS_FIT=off`
- 内装の色 `app/lib/interior-tone.ts`／`interior-tone-read.ts`: 希望に白基調がある時だけ DeepSeek flash で床の明るさ1〜5を読む（リアプロは PDF の室内写真のマスを切る）。床3以上＝白基調ではない（目で見た23枚で言い切り11/11正）・白基調は言い切らない。1枚約$0.0001・1〜3秒。止める: `PICKUP_INTERIOR_TONE=off`。監査 `scripts/audit-interior-tone.ts`
- 効かない所: 手で入れた画像の束（pickup_ids なし＝「し」の 10/05 の送付そのもの）／内覧誘導は今まで通り画面の「内覧提案」が ON の時だけ
- 試し `scripts/yuma-pickup-wants-fit-test.ts`（YUMA の行 2676・2425）・型の数え `scripts/audit-pickup-mismatch-phrases.ts`・テスト `app/lib/__tests__/pickup-wants-fit.test.ts`（44）


## 🌟 06f: 築古は👑で下げる・🌟の記録に束の見分け・重みの版を配線（10/07・竹内「１築年数古すぎる物件はそもそもお客さんにささりにくい…２なおす　３それで　４最善で」・未コミット）— 黄金ルール
- **築古**: 初期費用重視の型（築年の列なし・「古くても良い」と言っていない）だけ、築31年以上（リノベ済み・築年不明を除く）にオススメの点 −15（old-building-age.ts・recommend-score・状況 oldAgeAvoid・OLD_AGE_MODE=off）。刺さった新着: 初期費用の型で築31以上 0/20・築30以下 19%／初期費用を言っていない型は築31以上 3/10 刺さる＝効かせない。👑の当て直し 🌟231回 新だけ1／旧だけ0（直した束 2／0）・売上サポ 1／0。判定の点には入れない（旧だけ2〜3）。版 star-fit@2026-10-06f
- **束の見分け**: 🌟の記録の列 star_kind・bundle（star-bundle.ts・migrate-schema 追記・本番 ALTER 承認待ち）。過去の「新着1件」538 のうち束 294（55%）。isNewArrivalSnapshot は star_kind がある行だけそれを使う
- **重みの版**: applyActiveScoringWeights は配線漏れだった（scoring_weights は0行＝害なし）→ judge と recordPickupBatch に applyScoringWeightsForJudge（SCORING_WEIGHTS_MODE=off）
- **型の汚れ**: hookCustomerTypeOf が原文の見出し「初期費用の限度額」で初期費用の型に入れていた → 326人中13人直った（rawFormatForWants・答えがある2人は残す）
- 詳しくは memory/dept_search_tool.md の 2026-10-07 の見出し。🗓 10/20〜27 の確かめに追加: `scripts/audit-old-building-age.ts`（本番 06f の行が旧だけ当たりを出していないか）・`scripts/audit-star-bundle-link.ts`（列が入った後の star_kind の割合・束の候補が結べているか）

## 🏠 比較の形（お送りさせて頂きましたお部屋の中でも）の出口・近さの言葉（先ほど）の時系列（10/07・R／見木 響夢さんの事例・未コミット）
- **R（10/04 18:44 の下書き）**: AIX【物件オススメ】の2通目「お送りさせて頂きましたお部屋の中でも特にF asecia fonte 302号室が…」。実物: 直前の束は 10/02 08:52 の3部屋（I maison teo・Torebian Nagai・グランディオ鶴橋）＝**48.9時間前・F asecia fonte は束に無い・単独の1件の送付**。生成ログの scenario=compare（ピッカーなし・送付ログ7日以内＝⑰の前の判定）。今の⑰の判定なら followup_single（1件の形）。スタッフは「Rさんこちらのお部屋如何でしょうか！！」に直して送った
- **竹内さんの決まり**: 「複数の物件送った中で1件オススメする時は お送りさせて頂きましたお部屋の中でも使う。1件だけの場合は使わない」
- **出口を足した**（入口は⑰のまま）: `recommend-closing.fixRecommendClosing` に `compareAllowed`。`recommendation-frame.compareFrameExitAllowed(シナリオ, 束からの時間, 束の後の手の画像)` が false の時だけ外す＝**比較の場面でない・AIX の束の記録がある・束から1時間超・束の後（束の10分後〜今の15分前）に手で画像2枚以上が無い**。束の記録が無い・束の直後・「束に無い部屋」（名前の照合）は出口では決めない（実送信: 束の直後0.1時間の「束に無い」7回中6回はスタッフが比較の形＝画像の読み取りで名前が欠ける／束なしでも手で束を送って「全てご案内」）。手の画像は `recommend-bundle-server` が messages から数える（読めない時は「あり」）
  - 語の言い換えも拾う（お送りさせていただいた・送らせて頂いた・ピックアップさせて頂きました・これまで〜）・お客様の送付「お送り頂きました物件の中で」は拾わない・「みやびさんに＋比較の形」は「みやびさん＋改行」
  - 配線: aix-template-generate（締めの出口）・aix/action（1通目の締めの出口）
  - 監査 `scripts/audit-compare-frame-scope.ts --days=180`: 実送信237回＝束の直後2部屋以上205・束1部屋5・時間外/束なし20・束に無い7 → 出口が外すのは1回（8/23 モモカ・25時間前の束に無い新着1件＝誤り）＝**誤削除0**。生成5回は誤り4のうち3を外す（R・五嶋・林田。スワンズシティは束の後に手の画像あり→残す）
  - テスト `app/lib/__tests__/compare-frame-exit.test.ts`（25/25）
- **見木 響夢さん（10/04 22:14・テンプレート一覧の生成）**: 「先ほどのお部屋とは別にお送りさせて頂きました！！」＝前の物件のやり取りは**2日半前**（10/02 の返信・物件確認は 9/28）。会話の札（2日前）はあったが、近さの言葉の線も出口も無かった
  - `app/lib/recency-reference.ts`: lastRoomExchange（今の通＝末尾15分以内のスタッフ送信は除く）・buildRecencyNote（【現在の状況】に「前の物件のやり取り: 3日前（10/2）→先ほど・先程・さっきで指さない・触れる時は以前お送りさせて頂きました」）・fixRecentReference（**3時間超**なら比べるだけの行を外し、語は「以前」に。先ほどはお電話・先ほどお送りした項目・記入欄・先程募集に出たばかり は触らない）
  - 配線: aix-template-generate（入口の1行＋締めの直後の出口）・aix/action（全種類・呼び名の固定の直後）
  - 実送信365日: 物件を指す「先ほど」は5通（4通は直前・1通23時間前）。古い送付は「以前お送りさせていただきました」30通＝この言い方に替える
  - 監査 `scripts/audit-recent-reference.ts`: 生成4回のうち3時間超3回を直す（前後を読んで壊れ無し）・実送信で直すのは23時間前の1回（語の置き換えだけ）
  - テスト `app/lib/__tests__/recency-reference.test.ts`（16/16）
- **竹内さんに確認**: ①近さの言葉の線 3時間（実例が少ない・23時間前に「先程」と書いたスタッフの1通がある）②束の直後で🌟が束の部屋の名前に無い時（⑰は比較しない）— 実送信では7回中6回スタッフが比較の形だった。名前が欠けているだけか

## 🔤 名前が語の途中に入る壊れ（し 事例・10/06 17:46・竹内「誤字が発生する原因　また発生してるって監視や最終チェックわかってるのになぜ編集されていないのか」・未コミット）— 黄金ルール
- **実物**: 表示名「し」・呼び名「角田」の会話の AI 下書き「か角田こまりま角田た！！…ピックアップ角田て…お部屋探角田全力で」。10/04〜10/06 に5通（ai_reply_examples 4件＋10/06 の画面の1通）。**送られた物は0**（スタッフが全部直して送った・自動送信0）
- **原因**: `validate-reply.enforceCustomerName` ①の後半 `cleaned.split(display).join(canonical)`（08/15 から）。表示名が名前の形でなく正の名前がある時に、本文中の表示名を**語の境目を見ずに全部**置き換えていた。表示名が1文字のひらがなで、呼び名が 角田 に決まった 10/04 から発火（今日の call_name の固定が原因ではない）
- **最終チェックが直さなかった理由**: LLM の anomaly_scan が FABRICATED_NAME を **warning** で出しただけ。作り直しは block の時だけ・接地修正は名前を直せない（CHECKPOINT に無い事実で置換不可）・gate は影の運用（applied=false）。後の enforceCustomerName の掛け直しも同じ壊れ方のまま
- **直し**: ① `replaceDisplayStandalone`（表示名の端の字と外側の字が同じ種類＝日本語どうし・英数字どうしなら触らない。絵文字・記号の表示名は従来どおり）② `app/lib/name-inside-word.ts` detectNameInsideWord → `final-check.ts` ⑯ **NAME_INSIDE_WORD（block・safety）**＝作り直し・自動送信の関所に乗る。本文は書き換えない（元の字が分からない）
- **監査** `scripts/audit-name-inside-word.ts`（400日・下書き/返信 7,895件・送信 14,382通）: 検出は壊れた下書き4通だけ・誤検出0・送信0。旧の置き換えが変える91文のうち63文（全部 し の会話）が語の途中＝新では触らない。新でも置き換える28文は絵文字の表示名（🐈‍⬛→カイナ・🌙→ふう）で旧と同じ
- テスト `app/lib/__tests__/name-inside-word.test.ts`（15/15）
- 別件（見つけたが未対応）: 7月の サ（🈂️）・R の下書きに「割引させて頂きサさん」「お部屋で新しくRさん」＝呼び名に文の切れ端が付いた古い壊れ（resolveAddressName 側・今は出ていない）

## 🌟 06e: 保留（初期費用だけ）・AD2以上も🌟の候補／AD を同じ建物の別の部屋でみなす（10/06e・竹内さん 2軸の質問への答え「1 あっている／2 だいじょうぶ／3 それで」・未コミット）— 黄金ルール
- **1 保留でも🌟の候補**: 初期費用を抑えたい方の束で、保留の理由が**初期費用だけ**（`INITIAL_COST_NOT_ZERO`＝初期費用の希望なのに敷礼あり・ngHitCodes がこの1つ・初期費用の減点を戻すと 40点の線を越える）かつ **AD2以上**の行は、通すがあっても👑の候補に残す（AD で割引して初期費用を下げて推す形）。他の保留（定期借家・家賃超え・設備の × 等）・NG・外す候補・審査中/商談中は今まで通り除く。`app/lib/star-rank-pickup.ts` initialCostOnlyHold／starOpenRow／`SOFT_HOLD_AD_LINE = 2`・`pickup-best.pickCustomerBest`（`softHoldAdLine`・null＝06d）・理由「敷礼ありだが AD が高い（見積書の割引で初期費用を下げて推す）」。決まり `star-fit@2026-10-06e`
  - **線の選び方**（`scripts/audit-star-soft-hold.ts --days=60`・本番と同じ pickCustomerBest）: 🌟に結べる17回で 1.5 も 2 も 29→35%（新だけ当たり1／旧だけ0・ディアコート曽根 302）。誤って入る側＝候補に入った🌟でない保留の行は 線1.5 23・線2 13／全部の束 136 で 👑 が変わる 9（線2）・線1.5 だけで変わる 3（うち2回は通す同士の入れ替わり＝候補が増えて「一番広い」等の束の中の比べが動いた）。🌟が初期費用だけの保留だった3回の AD は 2・2・1（1.5 は0回）→ **2**
  - 送った行（89）のうち初期費用だけの保留は12（AD1.5:5・2:3・2.5+:2・1:2）＝スタッフは AD1.5 の保留も送るが🌟にはしていない
  - ⚠ 保留の行が入ると「束の中で一番広い/新しい」の比べも動く（通す同士の 👑 が入れ替わる回がある・線2で9回中4回）
- **2 AD を同じ建物の別の部屋でみなす**: `app/lib/building-ad-assume.ts` sameBuildingAdOf（建物の鍵＝pickup-dedupe.buildingKey＋濁点の違い customer-state.voicingFold・別の号室・**同じ元付**＝資料の宅建業の免許番号 agentLicenseOf（弊社帯を除く）・30日以内・みなしの行は元にしない・**一番低い値**・AD1未満なら補わない）。配線は `property-pickups-server.fillBuildingAd`（資料の値 → アズ・スタット → 同じ建物の順・この回の部屋／省略した部屋／30日以内の売上サポの行）。判定の札 `AD_ASSUMED_BUILDING`（0点の印・日本語「AD を同じ建物の別の部屋の値でみなした」）＋段の札。送付記録 sent_properties.ad_months には書かない（資料の値でない）。説明文の行の形 `AD 1.5ヶ月（同じ建物の別の部屋・記載なしのため150%とみなす）` も parsePropertyFacts が読む（BUILDING_AD_NAME は agent-ad-assume.ts）
  - **当て直し**（`scripts/audit-building-ad-assume.ts --days=60`・AD が分かる 2,335行を隠して補う）: 補える 512（22%）・**一致 78%・高く見せた 9%・低く 13%・線1.5 の側が同じ 90%・線2 89%**。一番高い/一番新しいは一致 80% だが高く見せる 11〜12%・元付を見ないと高く 11%・2部屋以上そろう時だけは高く 4% だが補える 6%
  - **AD 不明 158行のうち本番の判定の時に補えるのは 2行**（S-RESIDENCE日本橋Qualier 1506→AD1〈1403:2・1101:1 の低い方〉・エスリードレジデンス大阪谷町ザ・マークス 1507→AD2）。段: 同じ建物の別の部屋がある 33 → AD が分かる 8 → その時点までに届いていた 6 → 元付が同じ 2（元付が違う4: エスリード難波ザ・アーク・エスリード大阪梅田リュクス・エステムコート難波サウスプレイスⅣ＝管理会社が別）。前に言った「158行中19行」は後から届いた行・元付の違い・同じ号室も数えていた
- テスト `app/lib/__tests__/star-soft-hold-building-ad.test.ts`（43）。star-rank-fit-d.test の版の確かめを「06d 以降」に

## 🌟 刺さった基準 v2・学んだ物を採点へ・オススメの点＝👑（10/06・竹内「刺さった基準ちゃんと調査　スコアリングにつける　スコアリング一番高いのが一番オススメだから　状況によってのスコアリング変動」・未コミット）
- **A 刺さった基準 v2**（`app/lib/new-arrival-hook.ts` newArrivalHookV2Of・v1 newArrivalHookOf は残す）: 監査 `scripts/audit-new-arrival-hook-criteria.ts --v=2 --out=<scratchpad>/x.txt`（送った後の LINE 72時間・AIX 14日・見積書の記録・内覧の記録を1回ずつ並べて全件を目で読む・**書き出しは個人情報を含むので手元だけ**）
  - **538回を読んだ結果**: v1 の刺さった121回のうち **約31回が誤り**（別の部屋の話 ~19: 束の後の「〇〇気になります」・同じ時に送った別の部屋への「申し込みお願いします」・引用先が別の部屋の画像／断り 8: 「数日前に内覧しました」「初期費用が高くて」「他で決定しそう」「別の不動産で内覧予定」／見積書の部屋違い 5: 同じシリーズの別の建物「スプランディッド堀江↔本町グラン」・同じ建物の別の号室）。漏れ ~10（最初はお礼で2通目に「これだと初期費用いくら」・引用を見ていない・LOCHAS↔LOHAS・断りの語で内見の依頼まで消した）
  - **「新着1件」の記録の 57%（297/523）は実はピックアップの束の中の🌟**（候補が記録されていないだけ・候補1件以下）。束の🌟への名前の無い返事は「スタッフの次の返事が🌟の名前を言った時だけ」🌟の話にする
  - 線: **strong**＝その部屋の内覧・見積・申込を頼んだ／スタッフが🌟の名前で「かしこまりました…御見積書・ご案内・お申込み」／AIX（内覧調整・待ち合わせ・見積書・申込）・見積書の記録・内覧の記録がその部屋（号室違いは除く・送った後にお客様の文がある物だけ＝同封の見積書は除く）。**weak**＝前向きな言葉だけ（3回・学習には使わない）。結果 **strong 94（18%）・weak 3**（v1 121）。テスト `app/lib/__tests__/new-arrival-hook-v2.test.ts`（31・実物の文）
  - 学習の材料（`hooked-arrival-learning-server.loadHookMaterials`）は既定 v2（`criteria: "v1"` で前の基準）。物件名でない🌟（「お申込み後の流れとなります。」等）15回は外す
- **B 学んだ物は採点へ**: 週の学び（scoring_learning_runs.hook_learning）で **proposeUse かつ kept が空でない** 表だけを `hook-lean-server.hookLeanForJudge` が読み、judgeProperty の `opts.hookLean` → 札 `HOOK_LEAN_<特徴>`（+5・2つまで・保留／外す候補には付けない）。配線: `/api/property-brain/judge`・`property-pickups-server.recordPickupBatch`（2か所）。スイッチ **HOOK_LEAN_MODE=off**。判定にも要る部品は `app/lib/hook-lean-core.ts`（import の輪を作らない）
  - **今は効かない**: v2 の材料でも学べる物 0（線 lift 1.25）。一番近いのは 二人以上×初期費用 × 築15年以内（刺さった 95%・送った 71%・lift 1.33・古い半分では 1.2）＝既に🌟の「1LDK以上は一番新しい +15」と同じ向き。**築30年以上は刺さった 0/43（初期費用の型）**＝減点は決まりで入れない（竹内さんに確認）
- **C オススメの点＝👑**（`app/lib/recommend-score.ts` recommendScores／rankByRecommendScore）: オススメの点＝判定の点 − AD の家族の点 ＋ AD1.5以上 +15 ＋ 束の中の比べ（広さ・新しさ・RC・設備）＋ 状況（敷礼0・2階以上・1LDK以上の一番新しい）− AD1未満 1000。**今の👑（rankStarCandidates の先頭）と同じ物が1位**（線の点＝線を越える差15）
  - 当て直し: `scripts/audit-recommend-score.ts`（🌟の記録 231回）・`scripts/audit-recommend-score-pickups.ts --days=120`（売上サポの行・06e 込み 17回）で **F と違う回 0**。案 A（判定の点そのまま＋比べ＋状況＝AD の点も全部）は 🌟記録で 85 vs 84（新だけ2／旧だけ1）・売上サポで 5 vs 6（旧だけ1）＝上がらないので入れない。AD の線 10／22・刺さった新着の築浅 +5 も下がる／変わらない
  - 配線: `pickup-best.pickCustomerBest` が rankByRecommendScore で 👑 を決め、`star_score`・`star_score_parts` を返す。画面の 👑 の点は「オススメの点 160（判定 163・画像 +4）」（`bestPointLabel`・STAR_RANK_MODE=off の legacy は今まで通り「合計」）。判定の点（束に入れる段）は変えない

## 🗓 10/20〜10/27 の確かめ（🌟／👑 の並べ方・まとめ）
1. `npx tsx --env-file=.env.local scripts/audit-star-rank-switch.ts --since=2026-10-06` — 切り替えの後: 同じ回に今まで/新しいを当て直した一致・画面に出した 👑 とスタッフの🌟（まとめの決め方 star_rule ごと＝06b〜06e）・変わる回の例
2. `npx tsx --env-file=.env.local scripts/audit-star-rank-situation.ts --wants=live` — 状況の足し点（敷礼0・2階以上・1LDK以上の一番新しい）が live の回で下がっていないか
3. `npx tsx --env-file=.env.local scripts/audit-star-fit-d.ts` — 同点の分け方・**リノベを新しい側とみなす直しの見直し**（竹内さん了承済み・リノベの印 terms.renovated の行が増えた所で当て直す）
4. `npx tsx --env-file=.env.local scripts/audit-star-two-axis-pickups.ts --days=60` — 売上サポの回が増えた所で **待ちの行での AD の重み**（線1/2・合い方→AD・合い方＋w×AD）を当て直す
5. `npx tsx --env-file=.env.local scripts/audit-star-soft-hold.ts --days=60` — **保留（初期費用だけ）の線 2 の見直し**（誤って入る＝保留の行が 👑 だが🌟でない回が増えていないか・線1.5 との差）
6. `npx tsx --env-file=.env.local scripts/audit-building-ad-assume.ts --days=60` — **同じ建物の AD のみなし**の一致・高く見せた率（9% より上がっていないか）・補えた行の数（ログ `property-pickups:building-ad`）
6b. `npx tsx --env-file=.env.local scripts/audit-recommend-score-pickups.ts --days=60`・`scripts/audit-recommend-score.ts` — オススメの点の1位が今の👑と同じか（違う回 0）・案 A（判定の点そのまま）が上回っていないか／`scripts/audit-hooked-arrival-learning.ts` — 刺さった新着（v2）で学べる物が出たか（出たら judge に HOOK_LEAN_* が付き始める・HOOK_LEAN_MODE=off で止める）
6c. `npx tsx --env-file=.env.local scripts/audit-customer-pattern.ts --weekly --part=1,3,5` — **お客様の型ごとの👑の一致**（10/06: 全体43%・家族63%・二人以上56%・一人×初期費用37%・急ぎ21%と予算6万未満13%はランダム以下）と型ごとの足し点の当て直し（3つの分け方の全部で新だけ当たり＞旧だけ当たりの時だけ customer-pattern-weights.ACTIVE_PATTERN_BONUS_TABLE に書く・今は空）。詳細は dept_search_tool.md「お客様の型（パターン）の調査」
7. 決める物: 下がっていれば `STAR_RANK_MODE=off`（全体を戻す）／`SOFT_HOLD_AD_LINE`（2→2.5 か null）／`BUILDING_AD_RULE`（minRooms 2 等）。直したら版を上げる（star-fit@…）

## 🌟 2軸「刺さり（お客様ごと）×ある程度 AD が高い」の調査（10/06・竹内「一番オススメの基準はお客さんが刺さりそうな物件を…そして ある程度ADが高い物件…原因を徹底的に調査」・**並べ方は変えていない＝star-fit@2026-10-06d のまま**・未コミット）
- **監査** `scripts/audit-star-two-axis.ts [--ad=plus] [--lv=5]`（🌟の記録の束・読むだけ・LLM なし・費用0・回の組み方は audit-star-fit-d と同じ）＋ `scripts/audit-star-two-axis-pickups.ts [--days=60]`（**本番の 👑 と同じ材料＝売上サポの行**で当て直す・束 sent＝スタッフが送った行／pool＝👑 を決める待ちの行）
- **AD の材料**: 🌟の記録の束の候補は **AD 不明 79%**（8月 95%・9月 74%・10月 33%）＝送った画像に AD は載らない。補える出どころ（拡張の候補プール 9/2〜・相場の表 ad_yen・送った記録 ad_months・他の回の売上サポの行）は AD が分かる候補で値が近い 92〜98%・1.5の線の側が同じ 96〜100% → `--ad=plus` で🌟の AD 不明 76→63%。**本番の売上サポの行は AD 不明 6%（👑の行 5%）**＝ほとんどが資料の「A D」欄が空（元付が書いていない）。同じ元付の会社から推すのはばらつき（同じ会社で AD0〜3）で使えない・同じ建物の別の部屋で補えるのは 158行中 19・資料にあるのに読めていない行は 5（9/24〜28 の古い itandi「広告費 なし/50％/10.7万円」）
- **AD の位置**（🌟が束の中でどこか）: 送った束の中では **AD で選んでいない**（🌟の記録 39回: 束の一番 38%・ランダム 43%・順位の平均 0.43／拡張のプール 34回: 44%・48%・0.49）。AD1.5以上は🌟も束も 83%（AD の効き目は「束に入れる段」＝pickup-ad-priority で既に出ている）。売上サポの待ちの行（17回）だけ🌟の AD が高い（AD2以上 71%・束 51%／一番 47%・ランダム 22%）＝回が少ない
- **刺さり**: 本人の要望（条件欄・会話）に合う数（合う−合わない）は🌟が束の一番 50%（ランダム 40%）・会話だけでも 59%（45%）＝信号はあるが、点に足すと一致は下がる（今の合い方＝間取り・広さ・新しさ・敷礼0・2階以上が同じ物を拾っている）。🌟の見出しの話題が本人の言葉にある 53%（偶然 38%）: 敷礼0 は本人が言っていなくても言う（19%・偶然 14%＝全員への売り）、ペット・ネット・駐車場・キッチン・静かさ・間取りは本人の言葉どおり。会話だけの話題はほぼ足さない（条件欄にある）→ **一覧で会話を読む必要は無い**。前に刺さった🌟と似ているかは測れる回 3
- **組み合わせ**（前7割で選び後3割で確かめる・新だけ当たり／旧だけ当たり）: 合い方の上位から AD・AD の上位から合い方・順位の足し合わせ・合い方＋w×AD・線 1/2/束の一番・AD 不明を線の上/中央・差の上書き 10/25/なし・広さ/新しさの重み・初期費用の希望なら AD2以上を敷礼0扱い — **どれも今の「線＋合い方」をはっきり上回らない**（AD を連続の点や順位で効かせると後3割で 41〜48%＝下がる）
- **ずれの残り**（直した束・AD 補い 121回）: 同じ段で🌟の合い方が下 26%（1位だけの理由: 束の一番新しい 24・一番広い 17・1LDK以上の一番新しい 17）・🌟の AD 不明で線の下 24%（監査の材料）・同点 20%・🌟の材料の欠け 20%・🌟の AD が分かって線の下 10%
- **本番の行で見えた形**: 売上サポの束で🌟が「保留」の行だった回が 4/17（全部 INITIAL_COST_NOT_ZERO＝初期費用の希望で敷礼あり・うち3回 AD2）＝AD が高く割引で初期費用を下げて推している。今の 👑 は通すがあると保留を候補にしない。「初期費用だけの保留を候補に（AD1.5以上）」は +1／−0（回が少ない）→ **入れていない・竹内さんに確認**
- **入れなかった**: 上の全部（はっきりした効果なし）。※ 10/06e に竹内さんの答えで「保留（初期費用だけ・AD2以上）も候補」と「同じ建物の AD のみなし」は入れた（上の 06e の節）。10/20〜27 の確かめで `audit-star-two-axis-pickups.ts --days=60` を回し、売上サポの回が増えた所で「保留（初期費用だけ）も候補」と「待ちの行での AD の重み」を当て直す

## 🌟 刺さった新着1件 → 物件の点の週の学習（10/06・提案だけ）
- 詳細は memory/dept_search_tool.md の同日の見出し。週の scoring-learning に runHookLearning を足し、刺さった新着の特徴（型ごと・lift）を学んでスタッフの選択（🌟・送った物）に当てて下がらない物だけ提案。10/06 は学べる物 0（材料は埋まった: 家賃 94%・築年 71%・広さ 64%）。二人以上×初期費用は築15年以内が刺さった 93%（=🌟の1LDK以上 一番新しい +15 と同じ向き）

## 🌟 06d: 新着1件は別・同点は AD→初期費用・1LDK以上はリノベ済みも新しい側（10/06d・竹内「１新着1件は別…２それで 1,5以上で ３…リノベーション物件を押している場合もあるから注意 ４同点ならadが高いや初期費用面をみてさらにわける」・未コミット）— 黄金ルール
- **監査** `scripts/audit-star-fit-d.ts`（読むだけ・LLM なし・費用0・回の組み方は audit-star-mismatch-why と同じ）。**新着1件の🌟は既定で外す**（`--with-new=1` で入れる）: 測れる244回のうち単独で送った新着13回を外して231回（候補1件以下の457回は前から測れない）
- **入れた**（決まり `star-fit@2026-10-06d`）: ④ `starTieBreak`（同じ段・同じ合い方 → AD が高い → 敷礼0 → フリーレント → 敷金＋礼金の月数が少ない → 元の並び・`STAR_RANK_RULE.tieBreak`）／③ 1LDK以上の希望の「一番新しい +15」でリノベ済みを築0とみなす（`renoAge: 0`・`renoScope: "household"`）。当て直し: 今の物差し 35→36%（82→84/231）・後3割 49→50%・直した束 94→96/221・**新だけ当たり2／旧だけ0**。過去14日の本番 133回では👑は変わらない（今はリノベの印の行0・同点で変わる回0）
- **リノベの読み** `app/lib/listing-renovation.ts` renovationOfText（空白を外して当てる・共用部/予定/プチリノベ/畳/リフォーム中は false）。資料 2,517行で true 51行を全部目で見て部屋の改装。判定の時に `terms.renovated` に残す（property-pickups-server・10/06d 以降の行）＋物件名「（フルリノベーション）」＋説明文（star-rank-pickup.renovatedOfPickup）。読めなければ null（築年で比べる）
- **見積書の割引 → AD** `app/lib/estimate-ad-hint.ts`（割引÷家賃 ≥0.5 → AD1.5 とみなす・AD が分からない物件の補いだけ）。線: 家賃と AD が分かる見積書40件で ≥0.5 は誤り1件（AD1.46＝端数）・AD1 の見積書は 0.37 まで。**配線はしていない**: 🌟より前の見積書で補える候補0件（いつでも使うと🌟だけ埋まる漏れ）・本番 90日で AD 不明158行のうち補えるのは0〜1行
- **新着1件に刺さった** `app/lib/new-arrival-hook.ts` newArrivalHookOf（14日内の内覧・見積書・申込の AIX がその物件／48時間内の返事が名前・引用・最初の返事で前向き・別の物件の URL/画面は除く・断り/懸念は数えない）。538回中121回（22%）。正誤ではなく「決めに行っている物件」の印＝学習の材料（使う所は竹内さんに確認中・まだ配線なし）
- **入れなかった**: リノベを築10/15とみなす・一番新しいと並ぶ（0/0）・全員の一番新しいに広げる（同じ数＝お客様による）・見積書の補いの配線（届かない）
- テスト `app/lib/__tests__/star-rank-fit-d.test.ts`（50）。前のテストの2か所を直した（同点は 06d から初期費用面・版は 06c 以降）。⚠ pickup-image-bonus / pickup-listing-text の「決まりの版」の1件ずつは 10/06 の切り替えから落ちたまま（BEST_RULE_TAG と bestRuleTag("score")＝STAR_FIT_RULE_TAG の比べ）

## 🌟 一致率が低い理由の調査と「1LDK以上→一番新しい +15」（10/06c・竹内「なんで一致率がそんなにひくいのか…見積書の割引…オススメの文と反応…型で細分化」・未コミット）— 黄金ルール
- **監査** `scripts/audit-star-mismatch-why.ts`（読むだけ・LLM なし・費用0）: 物差しを1段ずつ直す（前の🌟・入居中/終了・断った物・同じ束だけ・同じ建物は1つ）→ずれた回ごとに理由を分類→🌟の見出しの理由→見積書と AD→反応（正誤に使わない）→お客様の型ごと→前7割/後3割の案
- **物差し**: 🌟の記録 839 のうち測れるのは 244（候補1件以下 457＝新着1件の🌟で束から選んでいない・🌟が候補に無い 123）。直すと 35→40%（ランダム 22→27%＝差は変わらない）
- **ずれ（134回）**: お客様の条件を見出しで言う 50%・材料の欠け 49%・見積書同封 35%・同点 25%・新着 18%・AD で🌟が上は 4% だけ
- **見積書**: 割引÷家賃 AD1〜2→0.35ヶ月・AD2〜3→0.70・AD3+→0.88（36件）＝割引0.5ヶ月以上は AD2以上の目安。ただし見積書は🌟の後に作るので並べ方の材料にならない
- **入れた**: `STAR_SITUATION_RULE.newBuildHousehold 15`（間取りの希望が 1LDK以上で 1K/1R を含まない＝`star-rank-pickup.householdLayoutOf`・`STAR_SITUATION_COLUMNS` に floor_plan）・決まり `star-fit@2026-10-06c`。直した束 40→42%（後3割 46→51・live 47→55・新だけ8／旧だけ2）・今の物差し 35→35%（後3割 46→49・live 48→52）。テスト `app/lib/__tests__/star-rank-household.test.ts`（22）
- **入れなかった**: 全体の築年・広さの重み（新旧で同数入れ替わるだけ）・敷礼0を全員に（2/0 で小さすぎ）・型ごとの他の足し点（前7割で上がって後3割で下がる）

## 🌟 👑 の並べ方にお客様の状況の足し点（10/06b・竹内「画像から分析・状況に連動して評価基準も変動・足りないクエリを追加」・未コミット）— 黄金ルール
- **点検の結論**: 本番の 👑（売上サポの行）は材料がほぼ揃っている（広さ99%・築年98%・構造97%・設備99%・AD94%＝資料の文字から）。画像の読み取り（property_sheet_facts）が付くのは行の24%で、👑には画像の加点（希望の設備だけ）として入るだけ＝**🌟の並べ方の項目は画像からは来ていない**（来る必要がほぼ無い）。材料が欠けているのは**当て直しの側**（recommendation_snapshots）で、送った画像の読み取り（今日の埋め戻し）で 家賃17→60%・広さ12→54%・築年12→53%・敷礼12→56%・募集状況0→52% まで来たが、AD 19%・構造 9%・設備 9% は画像に無い（お客様向けの資料は AD を消してある・読み取りの項目に設備/構造が無い）
- **状況の足し点**（`recommend-star-rank.ts` STAR_SITUATION_RULE・条件欄だけで決める `star-rank-pickup.ts` starSituationFromConditions／STAR_SITUATION_COLUMNS）: 初期費用・敷礼0を言っている→束の中の敷礼0に +15／2階以上（1階NG）を言っている→束の中で一番高い階に +15。当て直し（`scripts/audit-star-rank-situation.ts --wants=live`・244回）: 全体 32→35%・後3割 42→46%・live 48→48%・状況ありだけ当たり 6・なしだけ当たり 0
- **止めた状況**（測って下がった）: 入居を急ぐ→空室は**逆**（急ぐ人の🌟は空室が少ない 43%・ランダム 56%＝退去予定の部屋を申込誘導で推している）・広さを言う→一番広いも下がる・駅近/築浅/希望設備は揺れの内
- **配線**: 詳細 API・一覧 API（まとめの best_id が無い回だけ並べ直す時に条件欄を1回で引く）・3分のまとめ（pickup-complete-server.loadStarSituation）が同じ列・同じ関数。画面へは `customer.star_situation`（roundBestId の5番目）。決まりの名前を `star-fit@2026-10-06b` に上げた（前のまとめの best_id は使わず並べ直す）。STAR_RANK_MODE=off なら状況も効かない
- **足りないクエリを足した**: 🌟の記録（recommendation-snapshot-server）が売上サポの行から説明文と資料の文字しか取っていなかった → savedFactsFromPickup（AD の札の月数・構造・階・敷礼・築年）も候補に（これからの記録だけ・過去は当て直しの script が結ぶ）
- テスト `app/lib/__tests__/star-rank-situation.test.ts`（25）

## 🌟 👑（一番オススメ）を合い方の並べ方に切り替え（10/06・竹内さん「A: 今切り替える」・未コミット）— 黄金ルール
- **決め方**: 売上サポの 👑（AIX【物件オススメ】で送る1件の候補）は `pickCustomerBest`（app/lib/pickup-best.ts）の1か所で決める。判定の点で決める時は `rankStarCandidates`（app/lib/recommend-star-rank.ts＝合い方が主軸・AD は 1.5ヶ月の線・線の下でも合い方が15点以上上なら🌟＝内覧を組むのが優先・AD1未満は他に無い時だけ）。保留は通すがあれば候補にしない。行→候補は app/lib/star-rank-pickup.ts（説明文の㎡・terms.buildingAge・equipment の構造/設備の○/希望の設備・AD の札）
- **スイッチ**: 環境変数 `STAR_RANK_MODE`（既定＝新しい決め方・`off` で今までの合計の1位）。Vercel に入れて再デプロイで切り替わる。画面へは詳細 API の `customer.star_rank_mode` で渡す（画面は env を読まない）。決まりの名前 `star-fit@2026-10-06`（決め方の違うまとめの best_id は使わない）
- **記録**: property_pickup_completions.result に `star_rank_mode`・`star_rule`・`best_legacy_id`（今までの決め方なら 👑 だった行）・`star_reasons`（列は足していない）
- **変わらない所**: 売上番長グループへの merge-pdfs の「🌟 一番オススメ」の文は DeepSeek の🌟★のまま（判定の点が付く前・スタッフ向け）。ブレインの回のアナウンス（まとめの後）は新しい 👑
- **当て直し（切り替え前）**: recommendation_snapshots 244回（--fill）で 全体 32→33%・後3割 41→43%・live 40→50%（対で新しいだけ 7・今までだけ 3）。売上サポの行に結べる🌟は 20日で 32通中 11回（候補2件以上 3回）＝まだ少ない
- **確かめ日 10/20〜10/27**: `npx tsx --env-file=.env.local scripts/audit-star-rank-switch.ts --since=2026-10-06`（①同じ回に2つの決め方を当て直した一致 ②画面に出した 👑 とスタッフの🌟を決め方ごとに ③変わる回の例）＋ `scripts/audit-recommend-star-rank.ts --fill`。テスト app/lib/__tests__/star-rank-switch.test.ts（29）

## 🏠 物件の特定（R 事例・10/06・竹内「ここは確認した で管理会社にエアコンを確認した事を入れる形となる。これ別の物件がはいりこんでしまっているので原因見つけて改善する（物件特定できる能力高める必要がある）」・未コミット）— 黄金ルール
- 実物: R（ac7c7fd3）10/4 15:45 homes の URL＋見積依頼 → 15:53「この物件はエアコン各部屋で2台…確認して」→ 16:06 AIX【見積書送る】【カーサピエント 203号室】→ 16:09「エアコンにつきまして…明日確認しご連絡」（【必ず】設備の確認→ご連絡 id 1062）→ 16:11「エアコンの件よろしくお願いします！」→ 10/5 10:41 スタッフ手打ち「管理会社にエアコンの件確認させていただき…とのご返答でした！！」
- 穴は4つ（どれも決定論で直した・LLM 0回）:
  1. **報告が記録されない**（action-ledger）: 「とのご返答でした／ご回答でした／ご返事でした」の形が報告の語彙に無く、【必ず】が開いたまま・台帳は「確認約束未履行」。新しい語彙（LEDGER_CONFIRM_REPORT_RE）に足し、「。とのご返答でした」だけの文は前の文と合わせて要件を読む（findConfirmReportSentence）。旧の語彙（LEGACY＝通全体の要件）に入れると要件が「管理会社」（何でも閉じる）に化けるので入れない。監査 `scripts/audit-confirm-report-reply-word.ts`（365日 46通・記録なし12通を全部読んで12通とも本物の報告）
  2. **お客様の「〇〇の件よろしくお願いします」で約束の AIX が立たない**（aix-task-link resolveStaffPromiseAix）: お礼だけ（isAckOnly）でない番は入口で null → 未履行のピックアップの合図で物件ピックアップ。確認の約束の後に、質問の形が無く「よろしく・お願い・ありがと」＋同じ要件の語だけの番は了承と同じ扱い＋お客様が要件を頼んだ（customerAskedConfirmTopic）も依頼に数える。監査 `scripts/audit-promise-aix-rerequest.ts`（180日 349番で変わったのは2番・どちらも翌日スタッフが確認結果を報告）
  3. **確認した（条件・交渉）の [物件名] を LLM が推測**（物件名の入力欄が無い・会話には別の物件が並ぶ）: `app/lib/confirm-target-property.ts` resolveConfirmTargetProperty（お客様の要件の質問を起点に ①名前を出した送った物件 ②共有文の物件名 ③質問に答えた直後のこちらの送付が1件 ④「この物件」＋直前のこちらの1通が1件。決まらなければ null＝従来どおり）。route の確認した（代理契約・入居可能日以外）に【確認した物件】として渡し、写し間違いは enforceChosenPropertyName・他の物件名は印だけ（aix:mgmt-other-property-named）。監査 `scripts/audit-confirm-target-property.ts`（180日 75通・決めた9通を全部読んで別の物件0・1通は同じ建物でスタッフ自身の号室の打ち間違いを写す）
  4. **同じ部屋が2部屋に割れる**（customer-state matchRoomRefs）: 御見積書の読み取りの「カーサビエント」と本文の「カーサピエント」。濁点・半濁点だけ違う建物の鍵は同じ建物（voicingFold）。監査 `scripts/audit-voicing-same-room.ts`（365日 31組を全部読んで全部同じ建物）
- テスト `app/lib/__tests__/confirm-target-property.test.ts`（R の実物・監査の外れの型 20件）
- やる事（データ・未実施）: R の calendar_events id 1062（【必ず】設備の確認→ご連絡）は 10/5 10:41 に報告済み → is_done=true（`scripts/audit-open-confirm-promise-reported.ts` で今開いている行から閉じられる物を出す・10/06 は 1062 と 521）
- 別件で見えた物（直していない）: R の会話で 10/4 16:05 に別のお客様（松浦さん）の H-maison大正VII 106 の御見積書で AIX【見積書送る】が生成された（送られてはいない・画像の選び間違いと思われる）


## ⑰ AIX テンプレートのズレの調査（10/06・竹内「質がかなり低い…実際のLINEと比べて根本的にずれている部分をみつけて改善する」）— 直しは提案まで（共有ファイルは親の調整待ち）
- **測り方**（読むだけ・LLM 0回・費用0）: `scripts/audit-aix-draft-vs-sent.ts [--since=2026-10-02T15:00:00Z]`（ai_reply_examples entry_source=aix_action の ai_draft↔sent_reply・種類ごとの そのまま率／2文字組の近さ／消された・足された行の型）、`scripts/audit-aix-template-gen-vs-sent.ts`（✨テンプレート生成 aix_generate_log → 30分以内の一番近いスタッフの送信）。⚠ messages の select は 1000行で切れる＝ページを送る（最初の版はこれで「使っていない」を多く数えた）
- **今の位置**: 180日 1,556組は近さ 0.65〜0.92。10/02 以降 105組は 物件オススメ 0.92・ピックアップ 0.94・見積書 0.94・内覧調整 0.95・待ち合わせ 0.94・物件確認した（募集中）0.89・募集終了 0.85・新着 0.80・電話 0.62（21日）。✨テンプレート生成（2通目）は使われた率 50〜90%・そのまま 0〜11%・近さ 0.64〜0.81（new_listing 0.81・followup_single 0.64）
- **根の原因（数つき・設計知見に4件）**:
  1. **2通目の場面の判定**: 比較の形（お送りした中でも）はピックアップから1時間以内だけ（67%・1〜7日は 1/105）。今は ①ピッカー「新規ピックアップ」を比較なしに固定 ②ピッカーなしは7日まで比較を許す。案（recommendation-frame.ts）: 1時間以内のピックアップがあれば比較（新規ピックアップも）・継続ピックアップは7日のまま → 一致 63%→81%（598通・直近30日 64%→82%）
  2. **名前の欄に「お客様」**（60日で30回）: extractPreferredName（aix/action 274-311）が1文字の名前を落とし、1894 の `familyName ? … : "お客様"` に倒れる。案: 名前が無ければ行ごと書かない＋スタッフが冒頭で2回以上呼んだ名前は形を問わず使う → 26/30 一致（今 0）。出口で行頭の名前の欄の「お客様」を外す線は スタッフの送信 13,908通で1通（AI の下書きのまま）
  3. **JSON の名残**: 物件ピックアップ（aix/action 3422-3426 の psmRaw）が JSON を読めないと生の出力を文に＝末尾 `"}`・名前の行が消える（60日 6通・スタッフが全部消した）。joinAixJsonParts を通す。同じ形の message の読み取りが 1361・3839・4005・4540・5593・6319・6647・6994・7198・7274・7374 にも
  4. **入力に無い事実**: 新着の1行目の条件（スタッフが実際に検索した条件へ書き直す）・電話の用件（12通中6通でスタッフが「申込/審査に関して5分程」を足す）・物件オススメの室内写真の URL（スタッフが足す 9/111）
- **竹内さんの判断待ち**: 「お待たせ致しました」は AIX で禁止（9/27）だが、9/28 以降もスタッフが新着 5/31・ピックアップ 3/21 で手で足している
- **10/06 午後（⑰・未コミット）**:
  - **会話を合わせる（物件ピックアップ）**＝あかりさん事例: app/lib/property-send-now.ts（前回の送付の後のやり取りを時系列で全部・条件の変化・ピックアップの約束→【今の場面】・依頼/変化がある時は新着の決まった言い方に固定しない・PROPERTY_SEND_NOW=off）。scripts/audit-pickup-adapt-now.ts: 最新のやり取りが届かない回 6/39→0・スタッフが足した言葉が入力にあった 24/35→29/35。テスト property-send-now.test.ts 13/13。DeepSeek の試し scripts/yuma-pickup-adapt-now-test.ts（開発サーバが他の担当の印なしで動いていて未実施）
  - **① 比較の形（お送りした中でも）**＝竹内さん「物件ピックアップの中の物件オススメ」: recommendation-frame.bundleCompareOk＋recommend-bundle-server（直近の束の時間・🌟が束の中か・名前は画像の読み取りの字違いに強く）を aix/action・aix-template-generate に。一致 55%→80%（598通・直近30日 52%→82%・scripts/audit-recommend-bundle-frame.ts）。テスト recommendation-bundle-frame.test.ts 14/14。PickupReview に同じ考え方の1行。RECOMMEND_BUNDLE_FRAME=off
  - **物件ピックアップの文×AIXツール**: app/lib/pickup-search-facts.ts（search_audits.filled.form の実際に検索した条件・12時間）を材料に。効果は小さい（直近10日 60組で記録あり 15・新しく知り得る語 1）。PICKUP_SEARCH_FACTS=off
  - 電話をかける の用件: phone-call.staffPurposeLine（申込・審査・自由文をスタッフの言い方「〜に関しまして5分程お電話で…」）＋AixModal に「申込」「審査」の1タップ。空なら今まで通り
  - 室内イメージURL: 既に「（室内イメージ）\nURL」を🌟の前に別の通で送っている（60日 530通中 357通の実送信と同じ位置）＝変更なし
  - お待たせ（⑫の決定の1行）: aix/action finalize を isWaitedAllowedForAix（前の発言から3時間以上なら残す）に
  - PickupReview の文の縦潰れ（flex の最小幅）を直した。あかりさんの「✨ 質の高い物件なし（NG 条件）」は登録の条件の「二人入居可」（10/02 に一人になると言ったまま）で EQUIP_TWO_PERSON_NG／バストイレ別の NG で保留になっているため＝判定は条件どおり・条件が古い
- **直した（10/06・未コミット・親の指示）**: ③ JSON の名残＝aix/action の {"message"} の読み取り 12か所を `messageFromAixJson`（app/lib/aix-message-json.ts readAixMessageJson＝⑫ の joinAixJsonParts の message 1部品）に寄せた。馴染ませは読めなければベースのまま。監査 scripts/audit-aix-message-json.ts で名残の無い文の変化 0／テスト aix-message-json.test.ts 10/10。② 名前の欄＝app/lib/aix-staff-called-name.ts（スタッフが冒頭で2回以上呼んだ名前は形を問わず・extractPreferredName の後に）＋okyaku-address.ts の行頭の名前の欄（名前があれば名前・無ければ行ごと）。監査 scripts/audit-okyaku-name-slot.ts: 人の送信で変わる 1通（AI の下書きのまま）・下書き 30組で行頭の「お客様」30→0・同じ名前 0→7/12。テスト aix-name-slot.test.ts 14/14。① 比較の形の時間は竹内さんの判断待ち（親が確認中）

## ⑫ 引き継ぎ（10/02）
**ここだけ読めば続けられるように書く（毎ステップ更新）。手順は memory/test_protocol_brain.md（§9.5 実送信・§9.6 網羅の表）。tsc は共有の鍵で1つずつ（mkdir C:/Users/竹内悠~1/AppData/Local/Temp/claude/tsc.lock → NODE_OPTIONS=--max-old-space-size=8192 npx tsc --noEmit → rmdir）。**
- **終わった（コミット済み）**: d1e4b1fe（2段・確認しますを外す・家賃の下限・電話19時）／62f89db2（待ち合わせの訂正・22巡）／9aa3ab74（家賃の相場を返信へ）／a27f0efd（申込の書類2つ・電話の約束・電話が終わった後・S5・2段の直し・待ち合わせの約束→AIX・日にちの聞き直し・築年数の幅・家賃の万の切り捨て・網羅の表・readiness）
- **終わった（コミット済み ee13e748＝区切り5）**: 外れの分け方（scripts/lib/replay-truth.ts・replay-reference-corrections.json・replay-true-agreement.ts）／送れる物件が無いピックアップの約束も2段（two-stage・本番の一致 46.8→53.7%）／内覧調整の出しすぎ・戻ったお客様へのフォームは本番で線を引けず入れない（監査は残す）／場面を作る道具が返事の束の外の押下も拾う（網羅 42→47・64%）／予算の目安の要の語が抜けた下書きは送らない（rent_budget_missing）／✅ はどの文でも残す・templates の ✅ を戻した（7行）／申込時フォーマット（続き）に※マイナンバーのマスキング（提案 562287ff implemented）／AIっぽすぎる文の点検 scripts/audit-ai-ish-phrasing.ts
- **10/06 夜中（未コミット）**: お待たせ＝AIX の文だけ前の発言から3時間以上で残す（waited-scope.isWaitedAllowedForAix・aix-template-generate に配線済み・aix/action の出口 1962行はリードの順番待ち）／売上サポの詳細は直近24時間の回だけ重い列（pickup-detail-window・hours=24）・一覧は max_rows を越えて読む（readAllPages）
- **10/06 深夜の続き（未コミット）**: AIX の送付文に決めきる注記を配線（route.ts の mustSendNote・property_send は pickupFactsNote に・property_recommendation は recSystemDynamic に）。エリアの「できれば」の読み違い（フォームのこだわり条件の行）を直した。🌟の順位は竹内さんの決定待ち
- **10/06 深夜（4315c7f2 でコミット済み）要望の強さ**: app/lib/requirement-strength.ts（23/23）・requirement-strength-server.ts・列 requirement_strength（適用済み）・property-brain の strengthCodes（絶対×遅い＝外す候補・絶対×不明＝保留・絶対×間に合う＝+15）・webhook が LINE で更新。**既存のお客様の値は scripts/backfill-requirement-strength.ts --apply（竹内さんの手で）**。AIX の送付文は buildMustSendNote を route.ts の property_send（pickupFactsNote の隣・3223行付近）に配線＝⑰ の作業の後にリードが順番を決める。🌟の順位（recommend-star-rank・⑰）は MOVE_IN_OK_MUST を先頭に
- **10/06 夜（fc99b764 でコミット済み）**:
  - AIXツール（/conditions）の重さ: app/lib/page-cache.ts（画面をまたぐ控え・10/10）・app/lib/pickup-list-load.ts（一覧の読み手を1つ・今日の分を先に）。/conditions・PickupReview・LINE（app/page.tsx）が戻った時に控えをすぐ出す
  - ゆいとの2つ目の探し物: 列 profile_label・parent_customer_id（適用済み）、condition-reading.secondaryNeedOf、app/lib/secondary-profile.ts（17/17）・secondary-profile-server.ts。**ゆいとのデータ直しは scripts/fix-owner-approved-1006.ts --apply（自動の許可で止まるので竹内さんの手で）**。R は既に直っていた。拡張の要る事は報告に
- **10/06 夕方（8e2f6ba9 でコミット済み）**:
  - 画面が重い（AIX LINX）: app/lib/conversation-list-sync.ts（新・17/17）＋ page.tsx（丸ごとの読み直し→差分・5分ごとに丸ごと／メッセージは開いた会話だけ／Realtime は行を直すだけ／物件顧客は Realtime／line_user_id は列1つ）。DB 関数 conversation_last_customer_at・search_conversation_ids_by_message は適用済み。**Realtime の publication（会話・メッセージ）は新版のデプロイ後に migrate-schema の POST で入れる**（旧版のままだと更新ごとに丸ごと読み直す）。測定 scripts/measure-list-load.ts
  - 竹内さんの答え: 3＝スタッフの文に要件がある約束もお礼の番に 確認した（aix-task-link・45→69件）／4＝入居時期を P4 で列に（condition-reading.moveInStatementOf）／5＝読み手を1つに app/lib/condition-reading.ts（21/21・監査 scripts/audit-condition-reach.ts）。1（R の希望エリアを直す）は DB の書き込みが自動の許可で止められた＝竹内さんの手で（値は報告に）
- **10/06 午後の2件（0e5318b0 でコミット済み）**:
  - チンシャン（至急）: 「確認出来次第ご連絡させて頂きます」（要件なし）→ お客様のお礼 → 返信の下書きになっていた。原因＝台帳の要件が null・約束の AIX は物件確認の依頼の時だけ・2段が約束の返信にした。直し＝action-ledger.fillConfirmObjectFromCustomer（要件の無い約束の文だけ・直前のお客様の質問から要件）→ aix-task-link.resolveStaffPromiseAix が property_check_result＋checkPattern（mgmt_equipment 等）→ brain-core が check_pattern に／sent-facts も同じ関数で【必ず】に要件／【必ず】から開く時 promiseCheckPatternOf でピッカー選択済み。テスト app/lib/__tests__/confirm-promise-object.test.ts 17/17。監査 scripts/audit-confirm-promise-object.ts
  - R（条件の連動）: app/lib/condition-restore.ts（新・30/30）＝エリアの追加の依頼は切り替え側（ブレインの temporary より先）・入れ替えの語・元に戻す依頼（履歴から）・画面の「元に戻す」（app/api/property-customers/undo-condition-change・condition-restore-server.ts）。経路C は帯に「エリア変更: +〜」。監査 scripts/audit-condition-reach.ts（9/30 以降に絞って読む・それ以前は履歴が薄い）
  - 未着手（聞くこと）: 入居時期の言い直しは列に届かない（9/30 以降 2/2）／スタッフの文に条件の要件がある約束（150件）も お礼の番に 確認した を立てるか／R の今の希望エリアが「浪速区」（10/4 に画面で手で変更・見積の物件の場所か）
- **10/06 狭い直し3件（6ade0f12 でコミット済み）**:
  - 未桜「移動の連絡まち」: app/lib/waiting-customer-info.ts（新・テスト6/6）→ brain-core（rule:waiting_customer_info・物件/確認系 AIX を外す・約束と pending_pickup は消さず待ち）・generate-draft-bg-async（下書きを作らない）。監査 scripts/audit-waiting-customer-info.ts＝180日で1件（未桜）・スタッフは返信なし
  - ゆいと: A 開口語の2連 → app/lib/opener-repeat.ts（新・6/6）を normalizeBannedPhrasing と draftToSendableText に（人の文 7,315通で変わる0・AI 下書き 3,631通で1通＝ゆいと）。原因＝最終チェックの書き直しが頭に「かしこまりました！！」を足した。C 別の質問（最短11月中旬？）→ two-stage.twoStageOtherQuestions を keyTopics の先頭に（29/29）
  - 朱莉: A 続きの会話に挨拶 → greeting.continuedSameDay（同じ日の続きは挨拶なし・45/45・監査 scripts/audit-greeting-continuation.ts）。B company-facts screening_first（審査だけ先に＝そのお部屋のお申込み・可能・87/87）。C は B の事実の文に対象（今のお部屋）を書いて対処。D（ケイアイズ/ケイメゾンの名前）はスタッフしか知らない入力ミス→確認の約束で可（直しなし）
  - 設計知見5件 INSERT 済み（10/06）
- **途中**: ⏸ 一時停止中（竹内さん「LINEのところ一時停止して 拡張ツール優先で」）。その間に1件だけ直した（81e7ed82 でコミット済み）: 確かめの質問（「〜ってことですかね？」）への返事を かしこまりました で始めない＝app/lib/opener-question.ts（新）・greeting.ts（openerConfirmQuestion・enforceOpener・buildGreetingNote）・app/lib/__tests__/opener-question.test.ts（新）・scripts/audit-opener-yesno-question.ts（新）。人の文で変わる 0・tsc 通過。YUMA での再生（ゆいとの場面）はまだ（使用量の上限のため）。23巡は scen-cov2 6/6・元の45 5/45 で止めたまま
- **次**（再開の連絡が来たら）: 23巡を元の45から回し直す（開発サーバ app12 を find app で写してから・DeepSeek）→ 巡で止めて報告（外れの原因の表 A〜G＝scripts/replay-true-agreement.ts・竹内さんに聞くこと・AIっぽすぎる文の上位＝scripts/audit-ai-ish-phrasing.ts）
- **網羅の表**（scripts/yuma-coverage-matrix.ts）: マス 74・覆い 47（64%）。残り 32 のうち本番で押下0が約20（作れない）
- **元の45場面の道**: 19巡 67% → 20巡 71% → 22巡 76%
- **竹内さんに聞くこと**: なし（予算と築年・面積は「築30年程・25〜35㎡程」の丸めで伝える＝10/02 決定・実装済み）


---

## 🔥 お客様ごと・1日ごとの温めのスイッチ（竹内・2026-10-02「今日の1日に○通以上やり取りしているお客さんは…切り替わるスイッチ…1日でおわらせて次の日もまた振り出し」・未コミット）

- **1つの関数** `app/lib/cache-warm-switch.ts` の `decideCacheWarm`: 今日（JST）のやり取り（お客様＋スタッフ）**N=10 通以上で ON**・夜（22〜9）と**お客様の最後の通から120分**で OFF・日が変わると 0 から（振り出し）。環境変数 `BRAIN_CACHE_WARM_MIN_EXCHANGES` / `BRAIN_CACHE_WARM_QUIET_MIN`
- **ブレインが判断**（analyzeAndSaveBrainMeta・今回の発言の層の時だけ）→ `brain_decision_logs.digest.cw`（on・理由・通数・閾値・mode・会話専用ブロックの指紋 h）
- **mode** `BRAIN_CACHE_WARM`: 既定 **shadow**＝記録だけ（TTL も温めも変えない・費用0）／`on`＝ON の会話だけ会話専用ブロックを 1h にし、本物が送ったバイト列を `llm_warm_prefixes`（`convwarm:<会話id>`）に残して brain-sweep（対象0件の分岐）が 50〜58分の窓で読み直す（名札 `brain-conv-warm`・CACHE_GROUPS のブレインの組）／`off`
- **on にしない理由（9.1日の実物・`scripts/audit-cache-warm-switch.ts`）**: 会話専用ブロックが次の本物まで変わらない率 q=0.42（間に戦略・全体分析・セーブデータが走ると 0/33）。温め1回は共有の前置き 40k も読む（$0.008）＝ブロック 3k の書き直し1回の節約より高い → 今の並びでは N をいくつにしても損（N=10 −$0.057/日）。q=0.9 なら N=10 が最善（+$0.021/日・ブロックを 8k に広げれば +$0.107/日）
- **on にする条件**: 監査の「影の記録 q」（ON の続く組で指紋が同じ率）が 0.7 超え。上げるには会話専用ブロックの並べ替え（変わりにくい物を先に・戦略 JSON とセーブデータを後ろに。出力の文面の位置が変わる＝竹内さんの判断）
- お客様の要約の会話ごとの温めは**しない**（作り直す時は必ず新しい通で履歴が変わっている）。戦略・セーブデータの前置きも幅は広がらない（会話をまたいで同じ物は全部 system にある・天井 $0.14/日）
- YUMA（Sonnet 5.5）: 本物の書き 3,078（1h）→ 4分後の本物が 44,721 読み → 残した行の温め 44,721 読み・書き0（1文字も違わない）。テスト費用 Claude 4回 $0.104・DeepSeek 1回 $0.02
- 触ったファイル: cache-warm-switch(.ts/-server.ts)・brain-core（import・opts.cacheWarm・会話専用ブロックの cache_control・指紋の控え・digest.cw）・brain-sweep・keep-warm（convwarm: を候補から外す）・claude-model-map（組に brain-conv-warm）・テスト `app/lib/__tests__/cache-warm-switch.test.ts`（26件）

## 🔍 弱い部分の洗い出し（ルール同士のぶつかり・制約の掛けすぎ）と YUMA の LINE 実送信（竹内・2026-10-02・未コミット）

- 竹内「YUMAで実際にLINEを送ってテストも行う。弱い部分見つけて強化する…初期のころ制約かけまくっていたので、理想の文がぶつかって…そこもみつける。実際のLINEや直近の成約データを参考に改善する」
- **やり方（設計知見 aeec2a16「弱い部分の見つけ方と強化のしかた」・タグ 汎用/ブレイン診断/点検表/静かに壊れる）**: 出口の棚卸し → 人の実送信を本番の順で全部の出口に通す `scripts/audit-exits-vs-human.ts --days=60 --cache=<外> --json=<外>`（出口×規則で人の文を何通書き換えたか・成約の会話を別に数える・申込以降は除く）→ 目で読む → 実送信の割合で線を引き直す → 直す／狭める。最終チェックの決定論は `scripts/audit-final-check-vs-staff.ts`。**規則を足した週・月初に回して前回と比べる**。
- **結果**: 人の送信 60日 2,516通（成約の会話 631）のうち出口で変わる通 39.4% → 35.7%（残りの多くは「〇〇さん お世話に」→「〇〇さんお世話に」の空白の整え）。直した5つ（どれも人の文の書き換えを減らす向きだけ）:
  1. 謝罪の受け止め（apology-ack）: 「すみません＋遅れ・キャンセル・希望」を とんでもございません に書き換え 27→0（残りの字数4字以下だけ謝罪のみ・はい は置き換えない）
  2. 開口語（greeting.enforceOpener）: はい⇔かしこまりました の入れ替え 60→22（openerStrict＝竹内さん名指しの場面だけ入れ替え）
  3. 作業メモの除去（meta-narration）: 前の出口が先頭を外した後の人の事実の文を消す玉突き 5→1（残りは本物の作業メモ）。語尾を AI の作業の動詞に絞った（人の実送信365日で 62行→1行）
  4. 絵文字の重なり（emoji-repeat）: 混ぜている文の玉突き 78→38（残りは全部同じ😊の文＝10/01 の決定どおり）
  5. 名前の呼びかけ（validate-reply.enforceCustomerName）: 「Sさんの方で→方で」「1件新着でcさん→1件新着ごと削除」「同様の様→植田涼太さん」「文の切れ端ごと削除」を直した
- **絵文字の決まり（竹内「絵文字は入れて良い絵文字だけにする。女性の絵文字いれない」）**: 入れてよい 😊 😌 🌟 ✨ 🙇。🙇‍♀️→🙇・他の性別つきは性別を外す（外した形が許可外なら外す）・👩 は外す・☺️等→😊・🙏→🙇・他は外す。表示名（後ろにさん・様）と文字の記号（❤︎⚪︎）は触らない。関数は `app/lib/emoji-allowlist.ts` 1つ（normalizeBannedPhrasing と dedupeRepeatedEmoji から呼ぶ＝手本・仕上げ・AIX・AIX テンプレート全部）。AIX の指示・雛形の「🙇‍♀️」を 🙇 に直した（aix/action・aix-template-generate・enhance-reply・templates/adapt・AixModal の雛形）。設計知見 a2def0bc。
- **YUMA の LINE 実送信**（`scripts/yuma-real-line-send-test.ts`・手順書どおり・試行錯誤は DeepSeek で送らず、最後だけ `LLM_TEST_FINAL_CLAUDE=1 --send --probe --images`）: 8回の送信（文5・書式1・画像2枚＋本文1）＝10通が全部届いた。送信の API は本文を trim するだけ（下書き＝届いた文）。LINE で崩れる形 0。送信の後に本番が書く YUMA の記録（sent_facts 4・calendar_events 2・line_tasks 1）は自分の送信の物だけ消した。設計知見 bed6e9e9。
- **残る弱い所（次の候補）**: ①「仮押さえできますか？」に AI は「管理会社に確認」（スタッフは「はい！！お申込しお部屋を抑える事可能です」）②前の約束を言い直すと最終チェック DUPLICATE_OF_SENT が block ③DeepSeek は「〇〇さんありがとうございます！！」だけの書き出しを書く（指示で禁止）④見積・空室の断言ゲート（enforceAixGates）が家賃相場・仲介手数料の一般の説明まで見積書の宣言に置き換える（人の文で約20通・文脈の旗を再現できないので監査は多めに出る・⑩の費用の作業と重なるので触っていない）⑤最終チェックの CONFIRM_NO_OBJECT（目的語が前の文にある）・VOCAB_MIRROR_MISMATCH（ごゆっくりご覧ください）・DONE_PRESUPPOSED（「本日はご内覧いただき」）が人の文を止める
- ~~竹内さんの判断待ち~~ → **同日2回目の決定で実装（未コミット）**:
  1. **絵文字は 😊 😌 🌟 ✨ だけ**（「🙇の絵文字入れない」）。🙇・🙏・性別つき・👩 は外す（置き換えない）。✅ は見積・初期費用・概算の文の中だけ残す（「見積書の✅はのこす」）。AIX の指示・雛形の 🙇 を外した。設計知見 b13f744b（旧 a2def0bc は is_current=false）
  2. **1通で同じ絵文字を重ねない**（全部😊も直す）。替える先はその通にまだ無い絵文字だけ＝「😊…😊…😌」は2つ目の😊を外すだけ（玉突きなし）。設計知見 f8d47775（旧 134c3871 は false）
  3. **表示名の呼びかけ（Sさん・💞さん・a🤫さん）は消さない**（「そのように呼ぶけど」）。飾り文字だけ S・327 の形に（plainDisplayName）。人の文の書き換え 90→9。設計知見 553b2b15（旧 1164f238 は false）
  4. **スタッフの定型文（templates 表）15欄の絵文字を直した**（🏠✅🙏🔖→外す・「初期費用確認結果」の✅は残す）。元の値 `scripts/backup-templates-emoji-20261002.json`・戻す `scripts/fix-templates-emoji-20261002.ts --restore`
  5. **仮押さえは会社の事実**（company-facts の hold_room: お申込みで抑える・保証会社の審査通過まではキャンセル料なし・「管理会社に確認」で返さない）。当てる線 `scripts/audit-hold-room-fact.ts`（当たり25・費用を抑える話0）。設計知見 cdd11c67
  6. **見積金額のゲートは特定のお部屋の金額だけ**（isGeneralCostExplanation: 相場・仲介手数料の決まり・条件を広げた報告は通す・節約/割引/見積書の文は従来どおり）。監査 `scripts/audit-general-cost-gate.ts`（AI の文の取りこぼし0）。設計知見 77f180b6
  - YUMA の実送信（Claude・4通・全部届いた）: 仮押さえ→「お申込みでお部屋を抑えることが可能です！！保証会社の審査が通過するまではキャンセル料もかかりません…」／相場→「家賃管理費込みで10万円前後〜14万円ほどが相場となります」（ゲートに置き換えられず届いた）／重なり→「😊／😌／なし／🙇‍♀️なし」の形で届いた。本番が書いた記録（sent_facts 3・calendar_events 2・line_tasks 1）は id で消した
  - 人の手打ち 60日の出口の書き換え: 35.7% → 33.9%

---

## 🧪 テストのやり方を1枚と1つの入口に（竹内・2026-10-01「テスト行う際必ずこのやりかた（ブレインのぶぶん）読むようにしたらいける。1～4すべて改善する。設計知見と協力して改善する」・未コミット）— 黄金ルール

- **テストの前に必ず `memory/test_protocol_brain.md` を読む**（CLAUDE.md の作業開始前チェックと LINE/ブレインの節から指した）。
- **10/01 の実測（llm_usage_logs・env=local*）**: DeepSeek 1,337・Claude 172。deepseek-all のつもりの Claude 46回（brain_fresh 33＝スクリプトが時刻の線の印を置かず黙って Claude 30回＋開発サーバ3／extract_estimate 7＝画像つき／brain_fresh_claude 3＝返信の方向が空の時の Claude の取り直し／brain_strategy・brain_checkpoint・brain_full 各1＝ブレインは切り替えの対象外だった）。
  記録の無い Claude（コンソールとの差 約$1.8）＝開発サーバの HMR（resetFetch）で包みが外れた aix-template-generate 約27回＋包みを入れていない／brain-core を静的 import したスクリプトのブレイン 19回（07:50〜07:59・和樹さんの会話の3回を含む。Jev の行だけ残っていた）。
- **直し**:
  1. 厳密な DeepSeek（`app/lib/llm-test-mode.ts`・`llm-alt-provider.ts`・`llm-usage-recorder.ts`）: deepseek-all はブレインも全部 DeepSeek。Claude に戻す分岐は全部 `toClaude(理由)` → テストの間は日本語の理由つきで例外・`error_type=test_blocked` の行。名札ごとの通し口 `LLM_TEST_ALLOW_CLAUDE`。YUMA の印なしはテストの間だけ「全部」。出口の最後の網（記録の包み）でも同じ判定。最後の Claude は `LLM_TEST_FINAL_CLAUDE=1`（env 列 `local:final-claude`・Sonnet 5.5 に自動でそろう）。
  2. 全部記録: 共通の入口 `scripts/lib/llm-test-harness.ts`（`setupLlmTest`）に 10本を載せ替え（yuma-aix-scene-brain-test・yuma-brain-1001-test・yuma-estimate-handoff-test・yuma-first-reply-echo-test・yuma-replay-scenarios・replay-brain-readonly・yuma-brain-decision・yuma-procedure-question-test・yuma-strategy-refresh・yuma-jev-materials-test）。route=`script:<名前>`・書き込みを待つ・deepseek-all は偽の Claude 鍵。開発サーバは instrumentation の見張りが素の fetch に戻された瞬間に包み直す（本番は入れない）。確かめは `scripts/test-llm-usage.ts`。
  3. YUMA だけ: 出口で YUMA 以外を断る（DeepSeek・Claude・Jev）。`replay-brain-readonly.ts` は YUMA か `--copy-to-yuma=<id>`（申込以降は写さない・書類の手前で切る・伏せ字・未来の時刻・終わったら消す）だけ。
  4. 個人情報（⑦の事故 ae321772 の一般化）: `app/lib/test-pii-guard.ts`（材料は1通ずつ書類の指紋で切る・出口は値だけ）。
  5. 本番のキャッシュ: `scripts/audit-cache-ttl-reuse.ts` で 4.4日を測り **変えない**（aix_template 今 $0.685/日 ＜ 1h $0.800 ＜ 無し $1.089・brain_strategy／checkpoint は前置き 1.4k で差は $0.03/日以下）。1週間後に同じスクリプトで測り直す。
- **確かめ（10/01 23:17〜23:20 JST）**: deepseek-all で YUMA の場面1回＝DeepSeek 1回 $0.0053・Claude 0・行あり／和樹さんの会話は入口と出口の両方で断った（LLM 0回）／`LLM_TEST_FINAL_CLAUDE=1` で1回＝Claude 1回（Sonnet 5 $0.041 → 5.5 にそろえた後 $0.198＝5.5 の前置きの書き込み）。YUMA に残った行 0。
- テスト: `app/lib/__tests__/llm-test-strict.test.ts`（63）・`llm-test-mode.test.ts`（80・ブレインを対象にした分を更新）・`llm-alt-provider.test.ts`（175・申込以降の出口の照合を toClaude の形に）。

---

## 見積書ツールへの引き継ぎ（LINE の入口）（竹内・2026-10-01「見積書きかれたら LINE のところに見積書のがでて押したら見積書のツールのところに連携」・未コミット）

- 入口（page.tsx・提案だけ・AIX の種類はブレインが決める）: 見積書送るピッカーに「🧾 見積書ツールで作る（物件セット済み）」／ブレインのカード（見積書送る）に「🧾 見積書を作る」／ブレインのカード（物件オススメ＋初期費用を抑えたいお客様）に「🧾 御見積書も作って同封する」。物件ピックアップ（複数）には出さない（30分以内の見積書 3%）
- 戻り: 見積書ツールの「📎 AIX にセットして LINE へ」→ `/?conv=&est_img=&est_aix=` → AIX【見積書送る】の画像／物件オススメの ③見積書 にセットして開く（AixModal の initialEstimateFile）。送るのはスタッフ
- 詳細・測定・お部屋の決め方は memory/dept_estimate_tool.md の先頭（2026-10-01）

---

## AIX【物件オススメ】締め v2 ＋ ✨テンプレート生成の質（竹内・2026-10-01「浅く・を直す／2通目を送らないと決めた時だけ1通目に締め／退去日分からない場合は入居可能日はいれない／1枚目の👑」「✨この会話に合った文を生成のところをこの改善したようにする・例のテンプレートは折りたたむ」・未コミット）— 黄金ルール

- **浅く・**: 実送信（スタッフの文 全期間 13,152通）の「〜く・」24通 = 「築年数浅く・」23（AIX の下書きのまま 22・人 1）＋「スーパー近く・」1（名詞）。人の形は「浅く、」152通。→ 入口（1通目・2通目の書き方に「〜くの後は『、』」）＋出口 `fixAdjectiveNakaguro`（first-message-style・浅/広/良/安/新し/明る/大き/高/低/長＋く・ → く、。近く・遠く・多くは当てない）。両ルートの出口で掛ける。スタッフの文で替わるのは1通（→多数の形）。
- **2通目を送らない時だけ1通目に締め**: AixModal の物件オススメに「2通目を送らない（1通目に締め）」の切り替え（既定 OFF・シンプルの隣・紫）。ON → body.closing_in_first → 1通目に `buildFirstMessageCtaNote`（刺さり具合の種類・実送信の形）＋出口 `setRecommendClosing`（removeRecommendClosing は掛けない）。記録: picker_choices.closing_in_first・aix_generate_log の conditions_snapshot.closing_in_first。送信後は「物件オススメ【AIX】の続きを送る」バナーを出さない（onAfterSend の noSecondMessage・前の AIX のバナーも消す）。テンプレートの画面は元々自動では開かない（バナーだけ）。
- **退去日が資料に無い時**: 一文は「退去予定のお部屋となります！！」だけ（スタッフの文 30通・人 20）。入居可能の時期は書かない（指示に明記・aix/action は資料の入居時期の材料 recMoveInFactNote を渡さない）。前の版の一文（「…となり、11月中旬ごろご入居可能となります」「2026年11月中旬が最短での入居可能時期」）は `tidyVacatingAndClosing` が資料の時期を目印に今の一文へ戻す（実送信で当たる文 0・scripts/tmp-audit-vacating-tidy.ts）。退去日がある時の「10月17日退去予定のため、10月18日以降ご内覧可能となります！！」は今まで通り。
- **ピックアップの1枚目＝👑**: 旧は送る画像が GET ?ids の rank（拡張の検索順）並び → 画面の並び（👑→点）と一致 8/20 回・👑 が分かる3回で1枚目が👑 1回。2通目は画面の並びの先頭を推していた（並びが3つ）。→ PickupReview が `sortForReview(targets, roundBestId)` の順で ids を渡し、GET は頼まれた順で返す（`sent-image-order.orderByRequestedIds`）。送った1枚目は AixModal が picker_choices.first_pickup_id に残し、`pickPickupSecondTarget(rows, { firstSentId })` が推す（記録が無ければ今まで通り）。⚠ 送った印の記録（pickup-sent-plan）は URL を rank 順の行と位置で結ぶ → page.tsx が `imageUrlsInRankOrder` で並べ直して mark_sent に渡す。
- **✨ この会話に合った文を生成（テンプレート一覧の【AIX】）**: 旧は postAixContext（送った直後に同じ画面で開いた時だけ）の本文しか渡さず、後から開くと sentMessage が null で2通目の直しが全部外れていた。→ `aix-template-source.resolveTemplateSentMessage`（履歴の最後のスタッフの AIX・カテゴリと同じ形の時だけ＝物件オススメ🌟／ピックアップ／見積書・24時間以内）を画面とサーバーの両方が呼ぶ。「訴求方法を選択する！！」（内覧／申込）は ctaPreference として締めの種類を上書き。【AIX】カテゴリの例のテンプレートのカードは最初は折りたたみ（「📂 例のテンプレートを見る（N件）」・カテゴリを変えると閉じる・保存しない）。
- **未対応（調べた所まで）**: カードの「✨ AIで最適化」は /api/generate-reply のテンプレート最適化モード（templateText＋aixSourceMessage・fixTemplateClosing 等）で、2通目の場面の手本・資料の事実・出口の検査は通っていない。直すなら物件オススメ【AIX】のテンプレートの最適化だけ、出口で共通の関数（fixAdjectiveNakaguro・findAiPhrases・setRecommendClosing・tidyVacatingAndClosing）を掛ける形。
- 道具: `scripts/tmp-closing-v2-gen.ts [--cif] [--later] [--cta=viewing|apply]`・`scripts/tmp-template-later-gen.ts`・`scripts/tmp-audit-ku-dot2.ts`・`scripts/tmp-audit-pickup-first-image.ts`・`scripts/tmp-audit-vacating-tidy.ts`（未追跡）。テスト: first-message-style 49・recommend-viewable 42・aix-template-source 10。

---

## AIX【物件オススメ】の1通目の言い回し — スタッフが書いた1通目の形で書かせる／締めは2通目に1回だけ（竹内・2026-10-01「次に進める！！設計知見と協力して行う」「物件オススメ締めの部分 状況的に2通目だけでも大丈夫」・未コミット）— 黄金ルール

**実物（9/30 深夜 YUMA に届いた1通目・DeepSeek flash）**:「…家具付き・角部屋・宅配BOX完備と使いやすい設備が揃っております！！…暮らしやすい作りとなっております！！」「…かなり条件の良いお部屋で…梅田へもすぐの立地です！！…備わっております。空室のため…」「…収納面もしっかり確保されております！！…梅田へも出やすい立地です！！」「…室内も綺麗な22.56㎡のお部屋です。」

### 出所（本番と同じ body をローカルで組んで system／user の全文を読んだ）
- 【スモラの実際の物件オススメ文（実例）】（getPropertyExamples）: ☆の返信8件のうち物件オススメは1件で、それが **AI の下書きのまま送った文**（「室内も綺麗な状態」「暮らしやすい作りとなっております」「なんば・梅田へも出やすい立地です」＝届いた語そのもの）。残り7件は審査・挨拶の返信。
- 【📤 過去に実際に送信した物件オススメ文】: 1通目の送信 559通のうち 515通が AI の下書きのまま → AI の癖（水回り設備も充実・かなり魅力的・収納力もしっかり確保）を手本として返していた（自己強化）。
- system の本文の指定「2〜4文・自然な文章にまとめる」→ 設備を1文に5〜6個並べて「〜と使いやすい設備が揃っております」で結ぶ。
- 画面が勝率順で自動で付けるテンプレート「①【新着】1件オススメ」（構成「① 新着報告」）が比較の場面にも届いていた。シナリオ「頭抜けている特別感を演出」「⭐実例から多様に書く」、フレーズ集「これ以上ない条件」「コストパフォーマンス」、新着の例「新着で募集に出た、〇〇さんに…」（スタッフの文 4,427通で **0通**・実は「1件新着で〇〇さんにかなりオススメ出来るお部屋が募集に出ました！！」51通）。

### 実送信（`scripts/audit-first-message-phrasing.ts`・365日・YUMA と申込以降を除く）
- ⚠ **1通目の「実送信」は大半が AI の下書きのまま**（aix_usage_logs.was_edited は末尾の空白でも true）。送った文を「スタッフが書いた 33／直した 11／ほぼそのまま 515」に分けて（6/06〜7/01 の印なし146通は出所不明で除外）、線はスタッフの側で引く。
- スタッフの1通目: 中央値146字・2段落・5文・1文20字・「。」終わり **0**・絵文字あり73%（締めの文）・本文の文で設備4つ以上 **0/94**。AI のまま: 371字・6段落・11文。
- 語（スタッフの文全体 4,427通／AI の1通目 618通）: 使いやすい設備 0/1・暮らしやすい作り 0/2・作りとなって 0/8・へもすぐ／出やすい立地 0/1・安心の作り 0/4・ならでは 0/14 ＝ AI だけ。**室内も綺麗 12・条件の良いお部屋 7・設備も揃って 3・収納面 1・しっかり確保 3 はスタッフも書く**（出口にしない）。
- **2通目が続いた割合**（--follow）: AIX の1通目 526通のうち 442通（**84.0%**・9月以降 83.4%・場面別 82〜90%）。その1通目の 89.4% は締め無し（最後の行: 敷金礼金・初期費用 28%／ネット無料 23%／退去予定・入居時期 20%）、2通目は締めあり 89%（内覧150・ご査収113・申込35…）。2通目が無かった84通の1通目も 84.5% が締め無し。

### 直し
- **入口**: `app/lib/first-message-scene.ts`（場面＝新着／送った中から／1件 × 空室／退去予定の形と、スタッフが書いた1通目の本文そのまま＝締めの文だけ除く）をユーザー文の最後に置く。新着の冒頭は実送信の1文。比較の場面では「お送りさせて頂きましたお部屋の中でも」を1通目に書かない（2通目の書き出し）。
  - 手本の選別 `isCleanFirstExample`（AI だけの語・AI の下書きで多い語を含む送信文は見せない）＋`isFirstRecommendation`（🌟の1通目の形だけ）。【実例】は🌟の物件オススメだけ3件。フレーズ集は1通目に渡さない。
  - テンプレートの見本・構成はシナリオと食い違う時は渡さない（isExampleFrameCompatible）。シナリオの指示から「特別感を演出」「多様に書く」を外した（recommendation-frame.ts）。
  - 静的 system（1時間キャッシュ・DeepSeek は自動の前置きキャッシュ）: 本文の指定を「事実を1〜2文（多くて3文）・1文に事実1〜2つ・設備は3つまで・資料に無い感想の文は書かない」に、フォーマットに「文の終わりは全部『！！』」を1行。**前置きが1回書き直し**。
- **締め（竹内 10/1「状況的に2通目だけでも大丈夫・構成として」）**: 1通目は締めを書かない（`buildFirstMessageNoClosingNote`）→ 出口 `removeRecommendClosing`（「お気に召されましたら／お手隙の際に」で始まる締めの文だけ落とす）。締めの種類（刺さり具合）は2通目が同じ `resolveRecommendCta` で決め、**1通目と同じでも必ず付ける**（旧「重ねない」はやめた）。9/30 の「1通目にも必ず締め」（setRecommendClosing）は1通目では使わない。
- **出口**（`app/lib/first-message-style.ts`）: `findFirstAiPhrases`（上の AI だけの9語）＋手本の建物名の持ち込み → 当たれば動的ブロックの末尾に作り直しの指示を足して1回だけ作り直す（静的キャッシュは割らない）。`unifyBangEnding`（「。」と「！！」が混ざる時だけ文末の「。」→「！！」・括弧／箇条書き／URL は触らない）。
- **全件監査**: 出口の語に当たる スタッフが書いた 0/33・直した時に足した 0/11（AI のまま 25/515）。「。」→「！！」 スタッフ 0/33（直した通 1/11＝スタッフが足した「。」の文）。締めの文を落とす: 掛かる 80/559・落ちた文 87 は全部締めの文（20種類を目で読んだ・事実の文 0）。文の途中から誘導に続く文（〜ので、お気に召されましたら）5通は触らない。

### 2(b) 物件ピックアップ（複数）の直後の2通目も同じ形（`pickPickupSecondTarget`）
- 推す物件＝売上サポで送った行（送った印つき・一番新しい回の10分以内）の並びの先頭（sortForReview＝👑→点の順＝送った画像の1枚目）。実送信: ピックアップの後に1件を推した29組で1枚目 55%（`scripts/audit-pickup-second-push.ts`）。AD・家賃で決めた形は読めない。行が2件未満なら今まで通り。
- 場面は compare・資料の事実・刺さり具合の締め・別の号室の検査は推す物件で見る。

### 2(c) 「お値打ちな条件」を共通の指示から外した（スタッフの文 0通）
- `line-reply-prompts.ts`（GENERATION_SYSTEM・SMORA_COMMON_RULES）・`final-check.ts` の置き換え案・`templates/adapt`: コスパ → 「好条件のお部屋」（スタッフの文 20通）。**返信生成の共通の前置き（キャッシュ）が1回書き直し**。

### 退去日なし・入居可能の時期だけの一文（竹内さん確認中・直していない）: 報告に候補3つ（実送信は各1〜5通と少ない）

### YUMA のローカル生成（送信なし・1通目 deepseek-flash 17回・2通目 Sonnet）
- 例:「🌟レオンコンフォート梅田北 703号室／2020年1月築（築6年）で、YUMAさんにかなりオススメ出来るお部屋となります！！／家賃管理費込75,000円の1Kで、中崎町駅徒歩9分・中津駅徒歩10分となります！！独立洗面台・2口コンロ・収納スペースも完備しております！！／退去予定のお部屋となり、11月中旬ごろご入居可能となります！！」→ 2通目「お送りさせて頂きましたお部屋の中でも特に…かなりオススメ出来るお部屋となります！！／お気に召されましたらお申込しお部屋抑えさせて頂きます😊！！」
- 1通目 127〜190字・「。」0・AI だけの語 0・締め 0（全 17回）。出口の作り直し 0回（入口だけで直った）。

### 道具
- `npx tsx --env-file=.env.local scripts/audit-first-message-phrasing.ts [--follow] [--raw=human|edited|as_is] [--scene=new|compare|single|vacating]`
- `scripts/audit-second-message-phrasing.ts --closing-pairs`（1通目の締め×2通目の締め・ピックアップの後の2通目）／`scripts/audit-pickup-second-push.ts`
- `npx tsx app/lib/__tests__/first-message-style.test.ts`（31件）／`recommend-cta.test.ts`（40件）

### 残り（竹内さんの判断）
- 2通目を送らなかった時（実送信で16%）は1通目が締め無しで届く（案は報告）。
- 退去日なしの一文の言い方（候補3つ）。

---

## AIX【物件オススメ】: 今ご内覧頂けるか・退去予定の一文は 1通目と2通目が同じ関数で決める／締めは文単位で「既にあるか」を見る（竹内・2026-10-01 YUMA の実送信・未コミット）— 黄金ルール

**実物（デプロイ後に YUMA に届いた・資料が「現況居住中 入居可能時期2026年11月中旬」の2件＝レオンコンフォート梅田北 703・レオパレス天満 107）**
- 1通目: 退去予定に触れず「お気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます😊！！」（内覧の誘導）
- 2通目: 「…退去予定のお部屋となり、2026年11月中旬が最短での入居可能時期となります！！お気に召されましたらお申込しお部屋抑えさせて頂きます😊！！／お気に召されましたらお申込しお部屋抑えさせて頂きます😊！！」（申込の誘導が2回）

### 不具合1: 申込の誘導が2回
- 原因: モデルが退去予定の文と**同じ行**に締めを続けて書いた。`setRecommendClosing` は「定型だけの段落／最後の行」しか締めと見ないので、もう1行足した（9/30 午後の「お気に召しましたら…」と同じ型）。
- 直し（`app/lib/recommend-cta.ts`）: `hasClosingSentence`＝**文単位**で同じ種類の締めが本文のどこかにあれば足さない。最後の段落が別の種類／同じ種類の定型だけで手前に同じ締めの文がある時は、その定型だけの段落を落とす。`hasClosingKind`（2通目が1通目の締めを重ねない確認）も文単位を見る。
- 全件監査 `scripts/audit-recommend-cta.ts`（実送信 858通×3種類）: 誤削除 0。⚠ 監査の比べ方を段落→**行**に直した（最後の段落が「退去予定の一文⏎締め」の2行の時、締めの行だけ差し替えるのを段落で比べると「段落が落ちた」と数えてしまう）。

### 不具合2: 1通目と2通目の食い違い
- 原因: 1通目（aix/action）の `notViewable` はブレインの判断（会話全体）だけで、今回の物件の資料の現況を見ていなかった。2通目だけが資料を見ていた＝判定が2か所。
- 直し: **`app/lib/recommend-viewable.ts` に1本化**。`resolveRecommendViewable` ＝ ①本文（2通目なら1通目の本文・1通目ならスタッフが入れた退去予定日）の退去予定日 → ②売上サポの行の資料の現況（terms.moveIn）→ ③ブレインの判断。1通目・2通目とも同じ関数。
  - 資料 空き → 内覧できる（ブレインが別の物件の退去予定を持っていても）。居住中・退去予定 → 内覧できない。リアプロ「退去予定(10/17)/相談」→ 退去日から（過ぎていれば内覧できる）。居住中なのに即入居可・建築中 → 決めない（ブレインに任せる）。
  - 締め: 刺さる＋内覧できない → 申込の誘導／刺さらない → ご査収（`resolveRecommendCta` は今まで通り・渡す notViewable が変わっただけ）。
- **退去予定の一文（創作しない・スタッフの文 13,152通・退去予定/居住中/入居中を含む 337通で数えた）**
  - 退去日あり: 「10月17日退去予定のため、10月18日以降ご内覧可能となります！！」（この型 68通・最多）
  - 退去日なし・入居可能の時期あり: 「退去予定のお部屋となり、11月中旬ごろご入居可能となります！！」（「退去予定のお部屋となり／で」104通＋「◯月◯旬ごろご入居可能」型 27通。実物「こちら11/5日退去予定のお部屋で11月中旬ごろにご入居可能となります！！」）
  - どちらも無し: 「退去予定のお部屋となります！！」
  - 前の版が2通目に渡していた「最短での入居可能時期となります」は実送信 1通だけ → やめた。「居住中」0通・年（2026年）は書かない。
- 入口: 1通目は動的ブロックに一文をそのまま渡す（`buildVacatingLineNote`・**静的 system は変えていない**）。2通目は場面の形に一文を渡し、1通目が既に退去予定を伝えていれば「2通目では書かない」（退去予定の実物も見せない）。
- 出口（足す・整えるだけ）: `ensureVacatingLine`（本文が退去予定に1度も触れていなければ締めの直前に入れる）・`tidyVacatingAndClosing`（「ごろ」抜け等の一文の字を戻す／同じ行に続けて書いた締めを次の段落に分ける）。

### ローカル生成（1通目 DeepSeek flash → 2通目 Sonnet・送信なし・3物件×3回）
- 2670・2678（居住中）**6/6組**: 1通目「…／退去予定のお部屋となり、11月中旬ごろご入居可能となります！！／お気に召されましたらお申込しお部屋抑えさせて頂きます😊！！」（申込の誘導1回・内覧の誘導なし）→ 2通目「お送りさせて頂きましたお部屋の中でも特に◯◯が…かなりオススメ出来るお部屋となります😊！！」（退去予定・締めを重ねない）
- 2675（空室）3/3: 1通目は内覧の誘導・2通目はオススメの1文（今まで通り）

### 道具
- `npx tsx app/lib/__tests__/recommend-viewable.test.ts`（35件・terms.moveIn は DB の行そのまま）／`recommend-cta.test.ts`（35件）
- `scripts/tmp-viewable-pair-gen.ts --ids=2670,2678,2675 --n=3`（1通目→2通目を送らずに生成・未追跡）

---

## AIX【物件オススメ】の直後の2通目（AIX テンプレート）の言い回し — 場面ごとの実送信の形で書かせる（竹内・2026-09-30 22:33「言い回しが AI くさいから原因見つけて改善する」・未コミット）— 黄金ルール

**実物（YUMA に届いた2通目）**: 「…玉川駅徒歩4分で築浅の2023年築というのは、かなり珍しい好条件です！！／独立洗面台・浴室乾燥機・インターネット無料と、毎日の暮らしで助かる設備が揃っているのも、この208号室ならではの強みです😊！！」ほか3通（魅力です・お値打ちな条件・かと思います・使いやすい立地・ポイントです・気になる点があれば〜）。
竹内さん「208号室など号室だけのところいれへんし、強みですなどの言い回しもいれていない。複数のなかでオススメ・新着のなかでオススメ等 状況によって違う。退去予定と空室で訴求も変わる。資料も読み取ったのを渡す」

### 出所（本番と同じ body をローカルで組んで system／user の全文を読んだ）
- **手本は届いていた**（実送信の「お送りさせて頂きましたお部屋の中でも特に◯◯が…かなりオススメ出来るお部屋となります！！」が2件）。
- それでも違う形になったのは、**プロンプトの最後に置いた指示が実送信の形と逆**だったから:
  - `template-length.ts`「スタッフが書いているのは**自分の見立て**」「1通目に無い切り口（比較・見立て…）を1〜2文」「要点を1つに絞る」
  - `aix-chain-note.ts`「2通目は続きの一言。宣言・設備・立地・費用を並べ直さない」「見立てを伝えて終わってよい」「呼びかけ35%・物件名36%・毎回は付けない」
  - `recommend-cta.ts`「1通目の物件の**見立て**を1つだけ添えて終わる」
  - 「見立て」が5回 → モデルは物件を評する一文を作る（〜というのは珍しい好条件です／〜ならではの強みです／〜かと思います）。
  - 割合（呼びかけ35%・内覧の誘い6.1%）は **AIX 全種類の平均**で、物件オススメの直後とは別物（呼びかけ83%・お気に召されましたら62%）。
- 語の出所: 「お値打ちな条件」＝ system の「× コスパ → 好条件／お値打ちな条件」（**スタッフの文 6,892通で0通**）。「特別感を演出」「頭抜けている」＝この種別の書き方・シナリオの指示。フレーズ集（phrase_dictionary）の「これ以上ない条件のお部屋です」。
- モデルは Claude Sonnet（ログ上 claude-sonnet-5-5）。DeepSeek ではない。

### 実送信（`scripts/audit-second-message-phrasing.ts`・365日・YUMA と申込以降を除く・AIX 物件オススメ／物件ピックアップの1通目 → 続けて送った2通目 477組）
| 場面 | 組 | 中央値 | 形 |
|---|---|---|---|
| (a) 複数の中で1件 | 219 | 140字・2段落・3文 | 「お送りさせて頂きましたお部屋の中でも特に{建物 号室}が{理由}、{名}さんにかなりオススメ出来るお部屋となります！！」＋締め。かなりオススメ出来るお部屋79%・名前85%・お気に召されましたら67% |
| (b) 新着 | 166 | 141字 | 「新着で1件{名}さんにオススメ出来るお部屋が募集に出ました！！」・ご査収60% |
| (c) 1件だけ | 58 | 152字 | 「こちらのお部屋如何でしょうか😊！！」47% |
| (d) 退去予定 | 88 | 149字 | 「◯月◯日退去予定のため、◯月◯日以降ご内覧可能となります！！」＋ご査収56% |
- **1通目が今の形（🌟建物 号室／…かなりオススメ出来るお部屋となります）の 312組で、2通目でも「オススメ出来るお部屋」を重ねる 82.7%** ＝ 2通目は「見立てを一言」ではなく、テンプレート「1件特にオススメ」（使用257回）に理由を入れた1文＋締めの1文。
- 絵文字: 1個62%・2個24%・無し11%。位置は文の最後の「！！」の直前が86%（😊328・😌170）。「！！」で終わる文88%・「。」0.3%。
- 号室だけで呼ぶ（この208号室）**0/477**。強みです・珍しい・好条件です・お値打ち・魅力です・かと思います・助かる設備・気になる点があれば **どれも 0/477**。

### 直し（入口を先に・出口は誤り0の物だけ）
- **入口** `app/lib/second-message-scene.ts`: 場面（compare／new_listing／single × 空室／退去予定）ごとの形と、**スタッフが実際に送った2通目の本文そのまま**（名前だけ今回のお客様に置き換え）を最後に渡す。指示の言葉に「見立て・魅力・強み・特別感」を入れない（テストで固定）。
- 物件オススメの直後の2通目（`isRecSecond`）では、1通目用・全 AIX 平均の指示を**渡さない**: buildLengthNote／この種別の書き方／シナリオの演出の指示／CTA強度の上書き／段落構成の2行／フレーズ集／chain-note の「続きの一言・35%」。
- **足した材料**（`buildSecondMaterialNote`）: 1通目の物件に当たる売上サポの行（採点と同じ行）から、資料の現況（空室／退去予定）・駅徒歩・築年・敷金礼金（どちらもなしの時だけ「敷金礼金なし」と書ける）・ご希望に合う点・資料に記載が無い条件・資料にある設備。AD・点数は渡さない。
  - **退去予定かどうかは 1通目の本文の退去予定日 → 資料の現況 → ブレインの判断の順**（ブレインの判断は会話全体の物）。今日の実送信のレオパレス天満 107 は資料が「現況居住中 入居可能時期2026年11月中旬」なのに、1通目も2通目も退去予定に触れていなかった → 今は「退去予定のお部屋となり、2026年11月中旬が最短での入居可能時期となります！！」＋申込の誘導になる。
- **出口**（`app/lib/second-message-style.ts`・物件オススメの直後の2通目だけ）:
  - `findAiPhrases`（上の語＋号室だけで呼ぶ）・`leakedExampleFacts`（手本の物件名・駅）・`unfoundedCostClaim`（資料は礼金ありなのに「費用を抑える事ができ」）→ 当たれば**1回だけ作り直し**（本文は書き換えない）。全件監査で実送信 0/477。
  - `ensureOneEmoji`: 絵文字が1つも無ければ最後の「！！」の直前に😊（足すだけ。実送信で無しは 9.9%）。`fixMissingNi`: 「さんかなりオススメ」→「さんにかなりオススメ」（実送信 814 対 3）。
  - `setRecommendClosing`: 最後の段落が2行（退去予定の一文＋締め）の時に同じ締めをもう1回足していた → 最後の行を見る。
- **監査で止めた線**: 「アクセスも良く」（実送信の2通目に1通）・「設備が揃っており」（2通）・手本の日付／年／金額（今月末・10月1日・7万円 → 別の物件の実送信 16/477 が当たる）は出口にしない（数えるだけ）。

### YUMA での生成（ローカル・送信なし・Claude Sonnet・7場面×3〜5回）
直す前（同じ body）:「福島区でも玉川駅徒歩4分でこの築浅は本当に珍しく、個人的にも今回ご紹介した中で一番オススメしたいお部屋です😊！！／…1件かと思います！！」
直した後:「お送りさせて頂きましたお部屋の中でも特にS-RESIDENCE福島玉川Deux 208号室が玉川駅徒歩4分・バストイレ別で、YUMAさんにかなりオススメ出来るお部屋となります😊！！」
出口の作り直しは0回（入口だけで直った）。

### 学び
- **手本が届いていても、最後に置いた指示の言葉が勝つ**。「届いているか」の次に「逆を向いた指示が後ろに無いか」を読む。
- **割合を指示に書く時は、その場面で数えた割合**を書く。全体の平均（35%）を渡すと、85% の場面で逆に倒れる。
- **指示の語はそのまま本文に出る**（見立て → 評する一文／例に書いた「費用を抑える事ができ」→ 礼金ありの物件に出た）。指示に言い回しの例を書かず、実物の側で見せる。

### 道具
- `npx tsx --env-file=.env.local scripts/audit-second-message-phrasing.ts [--days=365] [--show=12] [--scene=a|b|c|e|d1|won] [--first-star] [--drafts] [--raw --raw-scene=compare]`
- `npx tsx app/lib/__tests__/second-message-style.test.ts`（67件）

### 残り
- 共有の system（`line-reply-prompts.ts` 2か所・`final-check.ts` の置き換え案・`templates/adapt`）にも「お値打ちな条件」がある（実送信0通）。返信生成のキャッシュの前置きが変わるので今回は触っていない。
- 物件ピックアップ（property_send）の直後の2通目は今まで通り（template-length／chain-note の全体の指示）。同じ形にするかは別途。
- 1通目が既に退去予定の一文を書いている時も、2通目が同じ一文を重ねる（実送信も重ねている）。

---

## 内覧の候補の枠の決め方と申込ツールのカレンダー連動（竹内・2026-09-30 YUMA の「10/2(金) 13:00〜16:00／10/3(土) 10:00〜17:00にてご案内可能です」）— 黄金ルール

- **竹内さん**: 「内覧は1件なら1〜2時間の枠（他に予定あれば特に気をつける）。予定の住所も踏まえて移動時間も含めて考える。1件なら30分ほどで完了するけど余裕もって提案。件数も含めて時間の枠ふやす。吹田で用事 → 次に東大阪だと終了から次まで2時間空ける。始まりは11:00・終了18:30まで。内覧カレンダー登録したら申込ツールのカレンダーにも連動。10:00〜19:00が営業時間（お客さんに伝えなくて大丈夫）」
- **出所（旧）**: 候補の枠は画面側の `app/lib/calendarSlots.ts fetchCalendarSlots`（こちらの `calendar_events`＋申込ツール DB の `daily_tasks` を `/api/daily-tasks` で読む）→ `calcSlots`（10:30〜18:30・予定の前後1時間・2時間以上の空き・1枠最大3時間・予定なしの日は 13:00〜16:00／16:00〜18:30）。住所も件数も見ていなかった。AIX の文は画面が作った `calendar_info` をそのまま使うだけ（サーバー側に枠の計算は無い）。YUMA の「10:00〜17:00」のような丸1日の枠は、お客様役テストのスタッフ役（`customer-sim-material.ts`・日にちだけの時 10:30〜18:30／固定 11:00〜14:00・14:00〜17:00）が出していた
- **実送信（180日・153通・枠305個・`scripts/audit-viewing-slot-width.ts`）**: 長さ 2時間以下 37%（9月は 51%）・3時間 35%・4時間以上 26%／開始 12時台 38%・13時台 17%／**11:00 より前 10個（3%）・18:30 より後 3個（1%）**／1通の枠の数 1個 31%・2個 41%・3個 26%。＝開始と終了の線はほぼ今まで通り・長さは短くする側の変更（根拠は竹内さんの指示）
- **直し（`app/lib/viewing-slot-plan.ts`・純関数・テスト 25）**:
  - 範囲 11:00 開始〜18:30 終了（`OFFER_START_MIN`／`OFFER_END_MIN`）。営業時間 10:00〜19:00 は `BUSINESS_HOURS_INTERNAL` に置くだけで材料・文には渡さない
  - 件数 → 枠の長さ（`SLOT_LENGTH_BY_COUNT`）: 1件 1〜2時間／2件 1.5〜2.5時間／3件 2〜3時間／4件以上 2.5〜3.5時間
  - 予定との間（`TRAVEL_GAP`・予定の前後どちらも）: 同じ区・市 1時間／近い（区・市の中心が 6km 以内）1.5時間／離れた 2時間（吹田→東大阪＝約12km）／**場所が読めない決まった内覧 2時間（安全側）**／出かけない予定（電話・連絡・申込の作業・時間確保・ブレインの未確定の予定）1時間＝今まで通り。場所は予定のメモの「住所:」→ 区・市 → 町名 → 駅名の順に `osaka-geo.ts` で読む（2件の内覧は一番離れた組）
  - 長い空きは枠の長さで切る（1日3つまで）。予定なしの日は 13:00 から。当日は今から1時間後以降に始まる枠だけ（旧は始まりが過ぎた枠も出ていた）
  - `calendarSlots.ts` はこの関数を呼ぶだけ（`fetchCalendarSlots(extra, { viewingCount, viewingPlace })`）。AIX【内覧調整】の画面に「件数 1〜4件」と「エリア（任意）」を足した（物件名からも場所を読む）。文の言い回しは変えていない（1日1つ・`limitSlotsPerDay` もそのまま）。`parseCandidateSlots`（送った文 → 時間確保）は新しい枠を今まで通り読む
  - お客様役テストのスタッフ役の候補も同じ形に（固定 明日 11:00〜13:00・明後日 14:00〜16:00／午前 11:00〜13:00・午後 14:00〜16:00・日にちだけ 13:00〜15:00）
- **監査（`scripts/audit-viewing-slot-plan.ts`・実際のカレンダー25日に旧と新を当てて枠を読む）**: 案内不可の日 旧9 → 新8（内覧の場所を東大阪市にしても 9）・枠の数 旧21 → 新32（切るので増える）。旧「10:30〜13:30」→ 新「11:00〜13:00」、旧「15:00〜18:00」（内覧の1時間後）→ 新「16:00〜18:00」（2時間後）
- **申込ツールのカレンダー連動（`app/lib/screening-calendar-sync.ts`・テスト 5）**: 申込ツールのカレンダー＝申込ツール DB の `daily_tasks`（date／time／end_time／content／customer_name／done）。こちらから書く道は前からある `/api/daily-tasks`（環境変数 `SCREENING_ADMIN_SUPABASE_URL`／`_ANON_KEY`・本番だけ。`.env.local` には無い）。`sync-from-screening` は申込ツール → こちらの片方向。
  - 旧の穴: 待ち合わせ場所の送信直後に自動で作る内覧の予定は、予定の画面で「保存」を押さないと申込ツールに入らない／保存のたびに新しい id で入れるので直すと2行／直した・消した時に申込ツールは古いまま
  - 直し: 行の id を予定の id から決める（`dt_sumora_cal_<予定の id>`）。`POST /api/daily-tasks` に `sync_key`（あれば直す・無ければ入れる・`update_only` は無ければ何もしない・日時が変わったら事前のお知らせの印を戻す）、`DELETE ?sync_key=`。入れる所: 待ち合わせ場所の送信直後（`openViewingCalendarAfterMeeting`）・予定の画面の保存・カレンダー画面の新規（チェックあり）と編集（内覧だけ・行がある時だけ）・削除。時間確保と未確定の自動の予定は入れない
  - **本番で未確認**（ローカルに申込ツールの鍵が無い）。YUMA で待ち合わせ場所を送って、申込ツールのカレンダーに1行・予定の画面で保存しても1行のまま・日時を変えると同じ行が変わる・消すと消える、を確かめる。ログ `screening-calendar:sync`
- **お客様が決まった内覧を取りやめた時、カレンダーの予定を自動で消す（同日・竹内「その提案通り」）**:
  - 判定（`app/lib/viewing-cancel-calendar.ts`・純関数・テスト 24）: ①**今回のお客様の連投**で取りやめになった時だけ＝連投の前の内覧の流れが confirmed・連投まで入れると none／`customer_cancelled_after_confirm`（viewing-flow の値だけ。台帳を連投の前と後で2回解く）②連投の中に内覧の取りやめのお願いの行がある（出口だけの線 `hasViewingCancelRequestLine`。申込・審査・押さえ・番手の話や「キャンセルになりますか／できますか／料」の質問で内覧の語が無い行は数えない）③消すのはその会話の・今日以降の・済みでない・決まった内覧（メモに【物件】【N件目】住所）で、決まっていた日と同じ日の1件（同じ日に2件なら時刻が合う1件・決まらなければ消さずにログ `viewing-cancel:kept`）。時間確保・未確定の自動の予定・【必ず】の約束・他のお客様の予定は触らない。別の日への変更は viewing-flow が取りやめにしないので消さない
  - 実行（`app/lib/viewing-cancel-calendar-server.ts`）: 消す前の行の中身を `calendar_event_deletions`（event_row）に入れてから `calendar_events` を消し、申込ツールの行（`dt_sumora_cal_<id>`）も消す。**控えに入れられなければ消さない**。戻す時は event_row を入れ直す。止める時は `VIEWING_CANCEL_AUTO=off`。ログ `viewing-cancel:deleted／kept／off／failed`
  - 呼ぶ所（brain-core）: `analyzeConversation` は監査・影の試し実行からも呼ばれるので DB に書かず台帳の入力を控えるだけ → 保存まで行う `analyzeAndSaveBrainMetaInner` が `runViewingCancelIfPending`（after・応答を待たせない）。二重に走っても、もう無ければ何もしない
  - 監査（`scripts/audit-viewing-cancel-calendar.ts`・180日・お客様の連投 4,631）: 取りやめと読んだ 4 回は全部本物（110b3053・bfd172e6・4aef01ff・9280fa49）・消す対象が決まったのは 1 件（#141・他の3回は待ち合わせ後の自動の予定が入る 9/15 より前で予定が無い）・**誤って消す例 0**。最初の版は ae321772「現状抑えていただいてる分については一度キャンセルになりますか？💦」（申込で押さえた部屋の質問）を取りやめと読んだ（その時点で消せる予定は無かった）→ ②の線を足して外した
  - **本番に `calendar_event_deletions` の表を作るまでは消えない**（migrate-schema に追記済み・表が無いと控えに入れられず消さない）
  - 残り: 待ち合わせ前（候補日のやり取り中）の取りやめでは、そのお客様の時間確保（【時間確保】）が残る（監査で 58fead16・9b9b81ba・a0cfe4c4 等）。今回の対象は確定後だけ。別の日への変更は人が直す
- **残り**: 済みの予定（is_done）も空きの計算で埋まったまま（前から）

## 初期費用の分割＝クレジットカード支払いのみ可・カード手数料として合計金額に3.24%が別途（竹内・2026-09-30 みこと「初期費用分割は難しいですよね🥲」）— 黄金ルール

- **事例**: みこと（内覧調整中）「ありがとうございます。初期費用分割は難しいですよね🥲」→ 下書き「初期費用の分割払いは難しいですが、お支払いのタイミングや初期費用を抑える方法について、内覧時に内覧担当より…」（そのまま送信された）。竹内「初期費用の分割はクレジットカード支払いのみ可能。クレジットカード支払いの場合はカード手数料として合計金額に3.24%が別途必要になる。なぜここの知識が入っていないのか」
- **原因（穴:G1 分類＝事実はあるのに入口の判定で届かない）**:
  1. 事実は `company-facts.ts` の `credit_card` に 9/23 から入っていた。が `ask` が「分割＋でき/可能/ですか…」の形だけで、**「難しいですよね」（否定の確かめ）に当たらなかった** → ブレインにも生成にも事実が載らない。ブレインは質問として拾ったが（digest.q「初期費用の分割払いは難しいか」）事実が無く「確認のうえ回答」、DeepSeek はお客様の前提をなぞって「難しいですが」と創作。出口（company-fact-guard）も同じ ask を関所にしているので開かず、分割の否定の形も持っていなかった
  2. ナレッジ（RAG）には正解が9件あった（「クレジットカードお支払いですと分割が可能」等）が、似た度の上位は**逆の内容**（12bdbb3f「分割可否を直接答えず」・42ec1aa5「不可の場合は一括払いのみと明示」＝7/07 大倉さんの1件から学習）で、RPC は場面（boost_state）一致を似た度より先に並べるので内覧中の会話では proposing の正解が下に沈む。「3.24%」の実送信のナレッジ2件は rejected になっていた
- **直し**:
  - `app/lib/company-facts.ts` `isPaymentMethodQuestion`（純関数）: カード払いの可否／分割（可否・希望・難しい・無理・ですよね・分割とか・初期費用の分割・分割可）／一括しか・一括ですよね／振込のみ／初期費用の支払い方法。`not` に リボ・カードの限度額・カードローン・分割の件（交渉中の特例の続き）。事実の文は竹内さんの言葉のまま＋「出来ると答える時は手数料も同じ返信で」「分割は難しい／出来ないと断定しない」
  - `app/lib/company-fact-guard.ts`: 「分割（払い）は難しい／出来ない／不可／対応していない」の断定を足した（カード・クレジットの語がある文は正しい説明なので当てない）。final-check.ts は触っていない（既存の V16 がこの表を読む）
  - ナレッジ 12bdbb3f・42ec1aa5 を rejected（会社の事実と逆）
- **監査**（`scripts/audit-payment-method-question.ts`・365日・お客様 8,804通）: 広い候補158通を読んで 旧14→新23通（新だけ9通は全部支払い方法の質問・旧だけ0・誤当たり0・全体の0.26%）。出口の新しい形はスタッフ実送信 13,093通で1通＝9/30 のこの下書きだけ
- **YUMA（DeepSeek・generate-reply 直）**: 2/2「クレジットカード払いの場合のみ分割可能」＋「合計金額に3.24%の手数料が別途」。実行: `ONLY=⑤ REPS=2 npx tsx --env-file=.env.local scripts/yuma-company-facts-direct.ts`
- **竹内さんに確認する物（入れていない）**: 鈴木さんの実送信「初期費用のお支払いは一括でのお振込のみ」（7/07）・代表へ分割を交渉する特例（9/5・9/8 うえっちさん）・カードは一括決済後にお客様側で分割設定（7/16）・ネットバンキング可（7/16）・初期費用の支払いは審査通過後に管理会社の請求書が来た時（7/16）・デビットカードの可否（7/13 未回答）
- **教訓**: 事実を入れただけでは届かない。**ask の線は「出来ますか」型だけでなく、否定の確かめ（難しいですよね・無理ですよね・〜しかないですよね）・希望（〜にしたい）・単語だけ（分割とか）まで実データの候補を全部読んで引く**

## お客様の「条件」か「物件の問い合わせ」かを入口で見分ける（竹内・2026-09-30 黒明様「エリアに4階のお部屋・11階のお部屋・西中島南方」）— 黄金ルール
- **実物**: 黒明様の希望エリアに「4階のお部屋・11階のお部屋・西中島南方」、入居時期「11月初旬」、その他「11階の方を抑えつつ…」。9/29 の検索2回が西中島南方だけ（区が落ちた）で走った
- **出所（書き手は5つ・どれも入口に見分けが無かった）**: ①P4（9/23「4階のお部屋は11月初旬で…11階の方を抑えつつ」＝送った Luxe難波WEST 403・1104号室の話。入口はスタッフの「1104号室家賃67,500円」の『家賃』だけで開いた）②経路C（9/24 転職先の書式の貼り返し「・勤務先所在地 西中島南方駅最寄り」。「〇〇駅」の語だけで地域の指定と読み、履歴も残さず、inferAreaMode が駅1つで station にして区を捨てた）③ブレインの橋（希望エリアを丸ごと上書き・見分けなし・履歴なし）④条件ブレイン（送った物件の一覧を文脈に持つ）⑤最初の登録（5サイト外の共有文・share.google）
- **YUMA で本番の旧コードが同じ事故を再現**（9/30 00:46 JST）: 連投（SUUMO の URL／「レジデンス西本町 4階 402号室 家賃6.8万円 阿波座駅 徒歩5分」／黒明様の文／本物の言い直し）から、旧の橋・条件ブレインが 希望エリア「大阪市北区・福島区」→「西中島南方、天満橋、北浜」（丸ごと上書き・西本町も一時入った）・入居「11月初旬」・家賃上限 9万→6.8万・間取り 1K・通勤先「阿波座駅」・徒歩5分・こだわり「バストイレ別」が消える、を**履歴なし**で書いた。後で全部戻した
- **直し（入口・純関数 `app/lib/condition-source-gate.ts`・テスト90件）**:
  - `classifyConditionTurn(text)` … 連投（MSG_SEP）を通ごと・文ごと・節ごとに見て、条件として読んでよい部分（conditionText）だけ返す。物件の問い合わせの形（物件サイトの URL＝5サイト外も・物件情報の形・共有文・号室・建物名＋部屋番号・「N階のお部屋/方」・この物件・空き/募集・仮押さえ/申込/内見・ブランドの建物名・物件に決める）・申込の書類（行頭の見出し2つ以上）・物件ページのスクショ（Vision の書き起こし）を外す。検索条件の画面のスクショは条件（物件の行は外す）
  - 止めてはいけない形（実物をテストに固定）: 「2階以上」「1階以外」「1階の物件希望」「11階以上がいい」・URL の無い「駅徒歩3分〜5分」・「この部屋の広さで／似た条件で」（物件を物差しにした条件）・「初期費用を抑えたい」（費用の抑え）・駅を並べた紹介の依頼・勤務先の近く
  - `gateExtractedConditions` … LLM が読んだ値を書く前に、**新しく足す値だけ**（今ある値は消さない）: 地名でない語・条件の部分に根拠の無い語・物件の話の中にだけある値（11月初旬・物件の家賃）・物件の話/依頼だけの節を落とす
  - 当てた所: P4・正式フォーマットのカジュアル更新・経路C（書類の時は動かさない・条件の部分だけ resolve-area へ）・ブレインの橋・条件ブレイン。Haiku の分類に `property_inquiry` を1つ足した（呼び出しは増やさない・Jev の影には not_condition で渡す）。P4 の聞き取り中の判定から特定のお部屋のスタッフ文を外した
  - `decideAreaMode` … 駅＋〇〇区の混在は ward（cron・拡張と同じ決まり）。`mergeAreaForBrainBridge` … 橋は差し替えの言葉がある時だけ置き換え、他は足す
  - 正式フォーマットは会話の紐付け先に書く（旧は line_user_id で引き、同じ id の行が2つある4会話で**古い行**に書いていた＝YUMA の 9/27 の条件も別の行に入っていた）
- **根拠の発言**: `property_condition_history.source_message_id` を `"<書き手>:<messages.id>"`（p4／path_c／brain_bridge／condition_brain／format／screen_edit）に。経路C・橋・正式フォーマットの上書きも履歴を書く。`app/lib/condition-grounding.ts groundAreaTokens` が希望エリアの語ごとに根拠（履歴の発言・条件の原文・お客様の条件の発言・画面の編集／物件の話にだけある＝inquiry_only／無し）を返す → **screen-watch-expect はこれで「根拠の無い駅・区で検索した」を知らせられる**（C の担当・未接続）
- **全件監査**（`scripts/audit-condition-source-gate.ts`・180日 9,710通）: 本物の条件の形 355件のうち条件の部分から落ちたのは19件で、目で読んで全部物件の共有文・書類・送った物件への質問・値引きの交渉（誤って止めた本物 0）。自動の書き手の履歴 38件のうち止まるのは10件＝8件が混入・2件は画面の編集（関所の対象外）。成約（申込以降）26件: 決まった物件が希望エリアの中13・持ち込み5・スタッフの提案6・**反映の抜け5**（フォームの「なんば」が浪速区に丸められた等・未着手）
- **監査で止めた判断**: ①「抑えて」を形に入れた最初の版は「旭区周辺で家賃もう少し抑えたい」「初期費用を抑えたい」を落とした → 費用の語の後ろの抑えは外す・目的語の無い抑えは外す ②物件の話の通で「地名があれば残す」は「阿波座駅 徒歩5分」（物件の最寄り）を条件にした → 探す条件の印か、平仮名の文で地名を言っている時だけ ③掃除（出口）に入口の形を使うと「出来るだけ抑えたい、エアコン完備」「防音の部屋…教えていただきたい」を消した → 掃除は目で確かめた狭い形だけ（`scripts/cleanup-condition-pollution-sql.ts`）
- **残り**: ブレインが「条件の話ではない（none）」と決めても P4 が書いた値は戻らない（入口で止まるようになったので優先度は下げた）／会話の状態が申込・審査中でも proposing のまま（黒明様）／経路C の【地域指定】のグループ通知（AIX要対応だけの決まりと食い違い）／成約の反映の抜け5件
- 道具: `npx tsx app/lib/__tests__/condition-source-gate.test.ts`／`npx tsx --env-file=.env.local scripts/audit-condition-source-gate.ts --days=180`／`scripts/cleanup-condition-pollution-sql.ts`（掃除の表と SQL・読むだけ）
- **確かめ（2026-09-30・別の作業者が疑って当て直した）で直した4つ**（テスト 90→101件）。監査 B は「決まった形の語」しか見ないので、**条件の語を含む実送信 1,722通の落ちた節を全部読む**と誤って止める本物が出た:
  - ①**自前の条件の一覧**（「エリア:平野区／家賃:8〜10万以下／間取り:1LDK／入居希望日:10月1日／・ペット犬OK／・独立洗面台…」）: 「間取り:」「築年数:」を1件の物件の形と読み、同じ通の印の無い行も物件の話の続きとして落としていた（c20d02f3 の最初の条件で 1LDK・入居・ペット・保証人なし・独立洗面台…、3207c765 で家賃・初期費用・ペット可、b58d24e3 で 2LDK以上）→ `isConditionListText`（見出し3種類以上＋以下/以上/以内/まで/希望＋物件の書き方の印なし）を条件のフォームに
  - ②**自己紹介＋番号の条件の一覧**（名前・現住所・勤務先＋①入居希望日 ②希望の家賃帯…）を申込の書類と読み、丸ごと落としていた（656d8f5e・isFormatMessage も false にしていた＝最初の登録が止まる）→ 条件の見出しの方が多ければ書類ではない
  - ③**物件の一覧のスクショ**（athome・SUUMO の検索結果。「人気の設備・条件」「条件を絞り込む」のボタン）を条件の画面と読み、物件の行（「サンキャドマス南堀江／大阪市浪速区幸町／「桜川」駅 徒歩6分」）を条件として残していた＝**31e93a45 の桜川の出所の形が通っていた** → 物件の行（駅徒歩N分・N階建・築N年・部屋N階・敷/礼）が2つ以上なら image_property
  - ④関所が**今の語の言い換え**（登録「大阪市北区」→ LLM「北区」）を根拠なしで落とし、丸ごと書く条件ブレインで登録の区を消す形だった → 今の値に含まれる語・節は今ある物として残す。「保証人不要で申し込み可能な物件を優先して」の「申し込み」は条件（1件の申込ではない）
  - 前後: 条件の語の節が落ちた通 272→267（減ったのは上の5通だけ・増えた通なし）。URL・共有文の通で落ちた平仮名の文 13通は全部物件の話。掃除の SQL はその他の欄の md5 でも止める形に（生成から実行までに足された節を消さない）
  - **まだ止まる本物寄りの1文**（直していない・入口は厳しくてよい側）: 「入居希望時期が8月30日以降なのですが、まだ内覧時期としては早すぎますか」「10月末入居希望だといつ頃申し込めばいいでしょうか」＝入居時期が内見・申込の語と同じ文にあると落ちる

---

## 切り替え（段3）: ブレインに今の状況を渡す・主の一手＋並行で探す・退去予定の補正をお部屋ごとに（竹内・2026-09-26「いつまで1つの物件にとらわれないか」）
- **状況を渡す**: brain-core の【内覧履歴・予定】＋【内覧済み顧客・重要】を `buildCustomerStateBrainBlock`（段階・主のお部屋・進んだお部屋・募集終了・送っただけの候補の件数・探し続けているか・内覧の一覧（お礼があれば実施済み）・warn のずれ）に置き換えた。customerSpecificText（キャッシュしない所）にだけ入る。読めない時は旧のブロックに戻る。旧の「他社への並行問い合わせは実質終了・申込へを優先」は「申込の一文と引き続き探すの両方があり得る・どちらを主にするかはお客様の反応で」に直した
- **生成の内覧の手引き**: resolveState は status=viewing（審査管理の同期の残り）・ブレインの checkpoint_stage=viewing でも、`customerStateHasViewing`（これからの内覧・内覧調整中・7日以内の内覧後）が false なら内覧の手引きにしない（ログ `state:viewing-stale`）。読むのは status=viewing か checkpoint_stage=viewing の時だけ（約0.4秒）
- **並行で探す**（`app/lib/parallel-search.ts`・四者同名）: 場面は決定論（内覧後・申込中・番手待ち・7日以上ぶり。番手待ち以外はお客様のきっかけの語がある時だけ）→ 場面の時だけブレインに材料と JSON の項目 `parallel_search`/`parallel_search_reason`（既定 false）→ on の時は alt_actions に property_send（AIX は1つのまま）→ 生成は今回の発言を見た判断で wait でない時だけ「引き続き探す一文を添えてもよい（添えなくてもよい）」（例は実送信で一番多い「引き続き新着でおすすめできる物件が出次第ご連絡させて頂きます！！」）→ 最終チェックは UNPROMPTED_PROPOSAL を免除。ログ `brain:parallel-search`・`reply:parallel-search`（applied/fresh/stance）
- **退去予定の補正（穴:G5）**: `moveOutViewingVerdict`（理由つき）。別のお部屋を送った後・お客様が別のお部屋を名前で指した時・別のお部屋の送付に付いた定型の締めは先押さえに数えない。名前が取れない時は旧のまま。ブレイン・生成（detectPropertyStatus＋moveOutMsgsFromHistory）・最終チェック E6 が同じ関数。監査 `npx tsx --env-file=.env.local scripts/audit-move-out-guard.ts`（180日44ターンで変わったのは2回・両方スタッフは申込へを押していない）。9/5 以降の guard:viewing 4件は全部スタッフの動きと合う（テスト: 9b9b81ba 9/15・9/24、ad97cd40）
- **sent-props-text**: 「推した物件にすり替えない」→「お客様がどのお部屋か言っていない時だけ第一候補（名前・URL・画像で別のお部屋を指していればそちら）」
- **YUMA の前後**（`scripts/yuma-switch-scenes-test.ts`・実物は `REPLAY_OUT=… npx tsx --env-file=.env.local scripts/audit-switch-scenes.ts` で書き出す・前の木 .claude/worktrees/tmp-fix-before）: AIX の類の一致 12場面で 前3・後3、G5 を入れた4場面で 前1・後2（G5 が申込へ→内覧へ）。並行で探すはブレインが場面の4件で全部 false（スタッフが両方した回も含む）。on を置いて材料を通しても生成は探す一文を足さず、本番と同じ LLM の本文は「他物件もご覧頂いた上でごゆっくりご検討ください😊！！」（スタッフの実送信とほぼ同じ）。`FORCE_PARALLEL=1|2`（2 は wait も外す＝材料の経路だけの確かめ）。判断を使い回す時は analyzed_msg_ts を場面の最後のお客様の発言にそろえる（そろえないと T2 で材料が届かない）
- **作業メモ**: DeepSeek が「【AIX実行済み・確認結果報告済みを踏まえた返信】」を1行目に入れた → meta-narration に「1行まるごと【…返信/回答】」（実送信0行）
- **反証レビューで直した（2026-09-27）**: ①`getCustomerState` は読めない時（supabase の error を含む）に空の状況でなく **null**（旧は「初回・お部屋なし（こちらが正）」がブレインに・「内覧の話なし」が生成に届いた）②今の状況のブロックは毎回変わるので `customerStateBlockText` として3（毎回変わる物）の並び＝seeMore の後に移した（旧の【内覧履歴・予定】の位置だと DeepSeek の先頭一致キャッシュが後ろごと外れる）。【内覧済み顧客】の「両方も多い」は実数（49通: 申込の一文28・探す25・両方8）に ③生成の resolveState は **ブレインの fresh な checkpoint_stage=viewing を customer-state で打ち消さない**（語の一覧で拾えない内覧の希望がある・ブレインは状況のブロックを読んで判断済み）。打ち消すのは status=viewing の残りだけ ④最終チェックの免除③は avoid_topics に新規ピックアップがある時は効かせない ⑤退去予定のお部屋の照合: 漢数字（第二↔第2）・【家賃 65000】を部屋にしない・「こちらの〇〇 103号室」の名前を残す（audit-move-out-guard の結果は変わらず）
- **残り**: YUMA の再生では customer-state が YUMA 自身の記録（送付・内覧の記録）を読むので、場面によっては並行の場面が出ない（本物の会話の状況は再生されない）／並行で探すの効果は本番のログ（brain:parallel-search の on の率・スタッフが alt の物件ピックアップを押したか）で見る／画面のブレインのカードに parallel_search の理由は出していない（alt のボタンが並ぶだけ）／前の木 .claude/worktrees/tmp-fix-before は残っている（node_modules が本体への junction なので、消す時は先に junction を外す）

---

## トークの上の「今の状況」1行（customer-state・段2）（竹内・2026-09-26「トークの上に今の状況・ズレがあった際にわかりやすい」）
- **部品**: `app/components/CustomerStateBar.tsx`（app/page.tsx の会話ヘッダー `</header>` の直下）。customer-state.ts からは**型だけ** import（関数を入れると依存ごと画面の束に入る）。サーバー専用は import しない
- **値**: `GET /api/customer-state?conversation_id=…&view=compact`（`compactCustomerStateForView`: 送っただけの候補は件数だけ・進んだお部屋は主のお部屋を先頭に最大12・出来事は同じ日の同じ種類を畳んで直近6・brainSituation は渡さない。1会話 最大約30KB → 数KB）。LLM を呼ばない（ローカルで開いた間の llm_usage_logs は0件）・1回 0.3〜0.8秒
- **取り方**: 会話を開いた時に1回／refreshKey（最後のメッセージid:状態）が変わったら2.5秒待って1回（開いた直後のメッセージ読み込みは数えない）。失敗したら出さないだけ
- **見た目**: 閉じた時は1行で省略（390px で高さ25px・横のはみ出し0）。押すと全体を折り返し＋⚠ずれの中身（warn）＋段階の日付＋内覧＋探し中の理由＋お部屋ごと（★主・状態の色・見積済/退去予定/お客様が指名/持ち込み・未確認の似た名前・出来事の日付）＋参考（info・畳む）＋材料（状態・ブレインの段階を日本語）＋↻取り直す。⚠ずれ は warn がある時だけ・直す操作は付けない
- **確かめ**: ヘッドレス Chrome（scratchpad の puppeteer-core）で YUMA と実の会話6件 × 390/1280。実の会話は GET と CORS の OPTIONS だけ通し、書き込み系の API は CDP の setBlockedURLs でも止め、閉じる前にオフラインにする（最初は閉じる時の POST が1回だけ通り、generate-draft-bg-async が本文なしで JSON エラー＝何もしていない）。取り直しは YUMA の状態を手で変えて1回だけ取り直すのを見て、状態・updated_at・status_manual_back_at を戻した
- **気づいた事（段1の材料の側・未対応）**: 「🎉 成約 606号室」（建物名なし）・「T's Court福島 40号室」・「スプランディッド本町グラン 1」のような部屋の読み違い／後の確認が募集中でも「退去予定」の印が残る（110b3053）／こちらが送った物件に「お客様の持ち込み」が付いて見える会話がある（要確認）

## お客様の今の段階とお部屋ごとの状況（customer-state・段1）（竹内・2026-09-26「内覧前の状態も認識／トークの上にステータス・ズレが分かる」）
- **1か所で決める**: `app/lib/customer-state.ts` の `resolveCustomerState`（純関数・画面から import 可・supabase を import しない）／材料の読み込み `app/lib/customer-state-server.ts` の `getCustomerState(conversationId)`／画面用 `GET /api/customer-state?conversation_id=…`（内部認証・読むだけ）。**まだブレイン・生成・画面にはつないでいない**（段2・段3）
- **段階（12）**: 初回／物件検索中（こちらの番）／提案中（お客様の番）／気に入った物件あり／見積送付済み／内覧調整中／内覧予定（日時）／内覧後／申込準備／申込・審査中／成約／見送り・他社決定。60日2,173区切りで「その時点の材料だけで」作り直すと次のスタッフの動きが段階ごとに違う（境目になっている）
- **正の順**: status の申込以降・成約・失注 → 行動台帳 → viewing_history（lapsed でもお礼があれば実施済みとして**読む**・行は書き換えない）→ AIX 本文の【】・物件確認 → お客様の共有（物件ポータルの URL だけ）。ブレインの phase/situation は比べるだけ
- **お部屋**: 建物の鍵（NFKC＋normalizePropertyName）＋部屋（0外し）。似ている・略称は寄せず maybeSameAs（未確認）。状態 候補／確認中／募集中(退去予定)／見積済／内覧予定／内覧日経過(未確認)／内覧済／申込中（最後に申込んだ部屋だけ・状態が申込以降の時だけ）／終了
- **食い違い**: warn（画面の⚠ずれ）= STATUS_VIEWING_STALE 21・DECIDED_ELSEWHERE_OPEN 3（全部目で読んで本物）／info = VIEWING_DONE_BUT_LAPSED 29・VIEWING_UNCONFIRMED 11・FORM_BUT_PROPOSING 16・APPLY_NO_ROOM 16・PHASE_MISMATCH 100・UPCOMING_VIEWING_NO_ROOM
- **入口の直し**（`sent-facts.recordAixFacts`）: 見積の estimateFor を本文の【】から（過去234通で94%埋まる）／申込の案内はこちらの本文「〇〇 102号室お申込みさせていただきます」（applicationPropertyFromText）の物件だけ（75通中19通）
- **止めた判断**: 物件名の無い内覧・申込に「直前の見積・確認の1件」で名前を付ける推定は入れない（名前のある記録で当てると半分外れた）→ info で見せ、画面で物件を選ぶ入口で直す（段2以降）
- **監査**: `CS_ONLY=1 npx tsx --env-file=.env.local scripts/audit-customer-state.ts`（CS_SHOW=HEAD で1行を全部・CS_SHOW=STATUS_VIEWING_STALE 等で例を全部・CS_SHOW=APP で申込の物件）。テスト `npx tsx app/lib/__tests__/customer-state.test.ts`（38）
- **残り**: 見送り（お客様がこの部屋はやめた）・番手はまだ持たない／申込の案内の画面に物件を選ぶ欄（入口）／viewing_history の物件名なし（画面の挨拶ピッカー経由）／status=viewing の同期の残りを直すのはスタッフ（⚠で気づく）

---

## 保証会社の知識はマスタ1本（竹内・2026-09-26 決定・同日3回目が最新）— 黄金ルール
- 種類は `app/lib/guarantor-companies.ts` だけ。**種類は3つ: 独立系・信販系・信用系**（＋不明）。「LICC系」という種類は無い（竹内さん「全保連は信用系」「エポスは信販系」「LICC系は全部信用系」）
  - 信用系: 全保連・ジェイリース・日本賃貸保証（LICC 加盟）・K-net／信販系: エポス・オリコ・クレディセゾン・ジャックス・アプラス／独立系: 日本セーフティー・Casa・ナップ 等。マスタに無い会社はスタッフが説明した種類で足す・説明の無い会社は「不明」（推測しない）
- 🔴 **同じ日に2回取り違えた**: fd989546「スタッフの信用系＝信販系」（誤り）→ 4a3a0e79「4種類（LICC系を別に・信用系=K-net）」→ 04883e71 LICC系の説明 → 最新「LICC系を信用系に統合して3種類」。信用系と信販系は違う。種類の数・呼び名を変える時は「どの会社がどれに入るか」を並べて本人に確かめる
- 定義（竹内さんの言葉そのまま）: 信販系「信販系はクレジットカード会社や信販会社が母体となっている　一番厳しい」／信用系「信用系は金融系の情報ではなく過去の家賃滞納やトラブルがなかったかみられるばしょ」。コードは `GUARANTOR_TYPE_DEFINITION`（テストで文言固定）。独立系の説明はスタッフの実送信のまま
- お客様向けの信用系の文は定義の言葉だけ（「〇〇という信用系の保証会社を使用しており、金融系の情報ではなく過去の家賃滞納やトラブルが無かったかを見る保証会社となります！！」）。審査の緩い・厳しい、LICC の加盟の話は書かない（加盟を説明した実送信が無い・実送信の「LICC」は種類名だけ）。プロンプトの一般知識（SCREENING_COMPANY_RULE）では「LICC 加盟の会社も信用系」「信販系＞信用系＞独立系」を持つ
- 本文の照合 `checkGuarantorFacts`（3種類）: 全保連を「信用系」と書くのは正しい／信販系・独立系の会社を「信用系」、信用系の会社を「信販系」と書いたら notice／「LICC」はどの会社でも notice（無くした種類）
- 後方互換: DB・旧画面・AI の読み取りに残る "licc"／「LICC系」「LICC」は信用系として読む（`normalizeGuarantorType`・`parseGuarantorTypeJa`。guarantor_companies の登録・sent_facts の台帳・AixModal の読み取りチップ）
- 画像の読み取り（extract-guarantor-info・AIX mgmt_guarantor）は会社名だけ読ませ、種類は `resolveGuarantor`。プロンプトの「主な会社」は `guarantorNamesByType()` から作る（コピーを置かない）
- ナレッジ 7fba1320・df318fb3（全保連・ジェイリースを独立系と書いた imp9）・6e228953（クレディセゾンを「LICC系」）は rejected。手本 ai_reply_examples 3b6c5662（9/23 一覧でナップ・エポスを「信用系」）・9dae55b5（9/16 クレディセゾンを「信用系」）・9d777f08（7/01 クレディセゾンを「LICC系」）は `entry_source`・`conversation_state` とも `rejected_example`（DELETE しない。conversation_state だけだと match_aix_reply_examples に残り、migrate-schema の UPDATE で line_reply→aix_action に移るため両方）
- 残り（竹内さんの判断待ち・DB 未変更）: 「LICC系」の呼び名が残る有効な行 — ナレッジ ab2907c2（confirmed・一般論「信販系/LICC系/独立系」）・d41dc387（「独立系/LICC/信販系」）・df2a78f8（「LICC系と独立系に絞って」）／ai_prompts feedback_rule_ddee955f（「信販系・LICC系・独立系の違い」）／手本 95ed54d7（6/16「LICC系と独立系の保証会社中心に」）。会社の種類の誤りではなく呼び名なので、「LICC系」→「信用系」に書き換えるかは判断が要る／審査期間「3日〜1週間」の実送信・ナレッジ（未変更）
- brain-core.ts:356（guarantor_info の説明）・page.tsx:13551（保証会社の確認の説明）は 2026-09-26 段3の担当が「独立系／信販系／信用系」に直した

---

## 売上サポ「画像で分析」・一番オススメ（竹内・2026-09-24 夜）
- 画像の文字抜け（pdfjs に cMap が渡っていなかった）を直した。詳細・作り直しのスクリプトは `memory/dept_search_tool.md` の同日の節
- AIX【物件ピックアップした】に渡る画像は toPickupHandoffItem（trim → page）のまま。売上サポは同じ建物の近い広さの部屋を記録しない（LINE グループは変えない）ので、AIX に渡る候補も1建物1部屋が基本になる
- 👑 全体で一番（回をまたぐ）の吹き出しから「この物件を AIXで送る」で1件だけ AIX に渡せる
- 2026-09-24 深夜 画像で分析を作り直し（詳細は `memory/dept_search_tool.md` の「画像で分析の作り直し」）: 画像から読むのは間取り図の事実だけ（型ごとの固定の前置き・推論なし・`property_sheet_facts` に物件ごとに保存）、希望との照合は文字だけ。説明文・資料・読んだ図が食い違えば **要確認（点なし）**。AIX の本文には使っていない（売上サポの画面と 👑 だけ）。帖数を読むのは一致の確かめのためで、お客様向けの文には出さない
- 2026-09-24 深夜 **資料の設備欄 × お客様の条件**（竹内「宅配BOX付きなども条件なのに入れていない」「202号室なら2階」）: 売上サポの判定に EQUIP_*（○ +3・× −10 保留・－ は「要確認」の札・必須 × は上限20）と `property_pickups.equipment` を足した（詳細は `memory/dept_search_tool.md` の同日の節）。**「－（記載なし）」は無いではない**ので、AIX・返信の文で「宅配ボックスはございません」と言う材料にしない（照合は売上サポの画面と点だけ・AIX の本文には未使用）

---

## AIX【物件ピックアップした】が前回の送付の条件・約束を写す（竹内・2026-09-24「改善する。DeepSeek でテストする」）— 黄金ルール
- **実物（YUMA・DeepSeek）**: 「大阪市西区・浪速区周辺から**1K・家賃7万円以内**で…ピックアップさせて頂きました／お気に召されたお部屋ございましたら、**駐車場の空き状況も含めて確認させて頂きます**」— 送る3件は全部 1LDK・7.5〜8.3万円。9/22 に AIX が作って送った**前回の送付の文**を写した（会話を合わせる経路・4回中3回で前回の条件を写した）
- **出所**: ①AIX の生成は画像を読まない（image_urls は件数だけ）＝今回の物件を知る道が無い ②recentHistory がスタッフ行を生のまま渡し、前回の送付と今回の区別が無い ③旧 UI が送った社内の説明文（【1🌟★】…AD 1ヶ月）も同じ道で LLM に届いていた（文には出ていない）④お客様に駐車場の事情があると stripUngroundedClaims の grounding を満たし、確認の約束が残る
- **入口**（`app/lib/pickup-send-facts.ts`）: 履歴の前回の送付に【前回の物件送付の文（その時の物件の話…）】の印＋扱いの一文（エリアの呼び方は使ってよい）／社内の説明文は中身ごと伏せる／売上サポから来た時は【今回お送りする物件】（間取り・家賃だけ）を渡す
- **出口**: ①「駐車場・ペット・保証会社・審査 … 確認させて頂きます」の行を落とす（`stripUnkeptConfirmPromiseLines`・会話を合わせると固定の型の両方）— 監査 `scripts/audit-pickup-confirm-promise.ts`: 物件ピックアップの送付 365日 538通（手打ち236）で手打ち0通＝誤削除0 ②**注意だけ**（本文は変えない）: 今回の物件と違う間取り・物件の家賃より低い「家賃〇万円以内」・ピックアップ行の「駐車場の空き状況も含めて」・前回の送付と同じ約束の行（`findPickupSendConflicts`）
- 監査 `scripts/audit-pickup-history-labels.ts`: スタッフの文 365日 12,611通で、社内の説明文として伏せる行 0通（誤伏せ0）・前回の送付として印を付ける行 538通
- **DeepSeek の後（YUMA・4つの送り方）**: 1K・7万円以内・駐車場の約束は0/4。会話を合わせる＋pickup_ids は「西区・港区周辺から**1LDK**で…」（事実どおり）。pickup_ids 無しの会話を合わせるは「駐車場の空き状況も含めて…ピックアップ」が出る → 注意が出る（行は消さない）
- **残り**: 希望条件が無い時の「ご希望のご条件に合ったお部屋」（固定の型の既定の文言）／名前と挨拶の行が分かれる回（本番 9/10〜 86件中11件・今回の変更前から）
- **🔴 テストの罠（静かに壊れる）**: 開発サーバでコードを直すと（HMR）globalThis.fetch が包み直され、route は「DeepSeek に回す」と判断して名前を伏せるのに**実際は Claude Sonnet に行き、llm_usage_logs にも1行も残らない**（今回 8回が Sonnet・DB に記録なし・dev のログの `[llm-alt] {"route"…}` 行が出ないことで気づいた）→ `willRouteAlt` が包みの印（`__sumoraAltProvider`）を見て外れていれば包み直す／記録の口も無ければその場で作る（llm-usage-recorder の lazyAltRecorder）。それでも**生成の後は llm_usage_logs の model を必ず見る**

## ブレインの前置きの温め（brain-warm・9〜22時）と 22〜9時の見送り（night-defer）（竹内・2026-09-24）— 黄金ルール
- **竹内さんの言葉**: 「実装する」（前置きの温め）／「22時〜9時のお客さんは分析せずに9時から分析するように仕組化したら他での浪費も防げるのでは？たとえば深夜にお客さんから1通くるだけでも0.5ドル必要となる部分。時間は日本時間に設定する」
- **実測（導入前）**: ブレインの前置き（system 2ブロック＝完全静的 ≈26.5k＋DB由来 ≈12k・1h キャッシュ）は1時間空くと次の1回が全書き直し $0.24。09-23〜24 で冷えた回 14回。夜のお客様起点の Claude ≈$3.8/夜（うち冷えの上乗せ ≈$1.5/夜）。夜に1通来るとブレイン全書き直し $0.23＋返信生成の全書き直し ≈$0.7 で約 $1＝「0.5ドル」の正体。「26〜27k の変種」は別の前置きではなく system[1]（DB由来）だけ書き直した回（前置きは1種類）
- **A. 温め（`app/lib/brain-warm.ts`・`brain-sweep` の中）**: 新しい cron は増やさず、5分毎の brain-sweep が**対象0件の時だけ**「最後のブレイン呼び出し／温めから 50〜58 分・JST 9〜22時・1日20回まで」で1回温める（max_tokens 1・user "."・印 `x-sumora-llm-action: brain-warm`・分析結果は保存しない・通知しない）。**本物と1文字も違わない system は brain-core の同じ関数**（`loadBrainSystemInputs → buildBrainSystemBlocks → brainRequestBase`）で作り、温め側で文字列を組み直すのは禁止（keep-warm の「毎回読めているつもりで毎回書いていた」の再発防止。テスト `brain-system-blocks.test.ts` で鍵の一致を固定）。claim は `llm_warm_prefixes`（hash=`brain:`+sys_key_full・use_count 0）で先行。**冷えていたら温めない**（58分超は cold_skip・書き込みは次の本物に払わせる）。温めが cold / no_cache なら 6h retire。「最後の呼び出し」は `llm_usage_logs` を sys_key_full 一致で読む（`conversations.brain_analyzed_at` は skip/cached でも打刻され LLM を呼んだ印ではない・env で絞らない＝local でも同じ鍵なら本番のキャッシュを温めている）
- **B. 夜の見送り（`app/lib/brain-night-defer.ts`）**: JST 22:00〜8:59 に届いたお客様起点の自動分析（bg-async の direct／画面の自動起動・cron generate-pending-drafts・brain-sweep・webhook の申込以降の直接ブレイン・画像読み取り後のブレイン）は**入口で止める**（brain-core の先頭は保険）。止め方は `decideNightDeferNow(origin)` 1関数（時刻比較のコピペ禁止）。`BrainRunOpts.origin` が名札: `staff`（再生成ボタン・宣言送信）は夜も動く・未指定は走る（fail-open）。見送りは **false を返す・brain_analyzed_at は打刻しない・通知しない・下書きも作らない**（claim も draft_pending_at も触らない）。9:00 から既存の pending-drafts の orphaned（updated_at 昇順に変更＝届いた順）と sweep がそのまま拾う（新カラム・新 cron なし）。画像の読み取り（Vision/DeepSeek）は夜も行う（朝の材料）。cron 経路に targetMessage を渡すようにした（条件ブレインが cron でも動く＝既存の抜けの修正）
- **自動返信のお客様**: 夜は ai_draft が無いので auto-reply-dispatch は何も見ない → 9:00 以降に分析→下書き→即予約（待ち時間は経過済み）→送信。体感は今（21時以降→翌朝9時台）とほぼ同じ。夜間に多く届いた朝は末尾が 9:20〜9:30 を過ぎる（1〜2件/分）
- **スタッフ画面**: 夜の会話は要対応に載る・下書きなし・AIX バナーなし。開くと bg-async が `night_defer` → 「準備中」が消えて**再生成ボタン**が出る（generate-reply 手動＝夜も動く）。AIX要対応の通知・カレンダーは 9:00 以降にまとめて出る
- **環境変数（既定は両方オン・止めるのは "off" の一語だけ）**: `BRAIN_WARM=off`／`BRAIN_WARM_HOURS_JST`（既定 "9-22"・start<end のみ・壊れた値は parseHoursJst の fallback 7-24）／`BRAIN_NIGHT_DEFER=off`／`BRAIN_NIGHT_HOURS_JST`（既定 "22-9"・跨ぎ対応の新 parser・壊れた値は 22-9）。※既存 parseHoursJst は "22-9" を黙って 7-24 に落とすので夜には使わない
- **見張り（導入後1週間・2〜3日で判断しない）**: A は `llm_usage_logs` action='brain-warm' の kind（hit / dynamic_rewrite / cold）と cache_read×$0.3/M の固定費 vs brain_* の cache_write_1h≥35k（全冷え）の営業時間内件数の前後比較。cold が2回続いたら鍵ずれ（brainRequestBase と callBrain の差分を見る）。B は `npx tsx --env-file=.env.local scripts/peek-night-messages.ts` の「夜ごと・お客様起点／スタッフ起点」でお客様起点が 0 か、`cron_run_logs` の reason=night_defer 件数と 9:00〜9:30 の processed
- **テスト**: `brain-night-defer.test.ts`（52）・`brain-warm.test.ts`（40）・`brain-system-blocks.test.ts`（21）。npx tsx で env 不要
- **反証で直した物（2026-09-24・実物のコードで確認した物だけ）**: ①pending-drafts の orphaned は DRAFT_SKIP_STATUSES 全部＋is_post_apply をクエリで落とし、クレーム前に continue する行（申込へ押下・本人確認書類）にも draft_attempted_at を書く（updated_at 昇順で先頭3枠が固定されて夜の会話が拾われない穴。`scripts/peek-orphaned-head.ts` で見る）②sweep も未返信の通を msgText で渡す（条件ブレインが sweep 経路でも動く。9:00 に sweep が cron より先に取る会話の条件変更が落ちていた）③bg-async は after() のブレイン直前と生成直前でも夜判定（21:5x 受理→22:00 跨ぎで T3＋冷えた生成になっていた・自分の claim だけ外す）④温めの送信失敗は claim を戻す（残すと50分 too_soon→本物の TTL 切れ→温めが $0.24 払って retire）⑤「最後の本物」は created_at − duration_ms（リクエスト開始時刻）⑥ai_reply_knowledge の並びに id 昇順（同点4組で system[1] が揺れる）＋同じ鍵で dynamic_rewrite が2回続いたら retire ⑦画面の再生成バナーは night_defer なら「22〜9時は自動作成を止めています」（「失敗」と出さない）⑧llm_usage_logs に (sys_key_full, created_at) の索引（migrate-schema）⑨peek-brain-cost-day は brain-warm を本物（brain_*）に混ぜず kind 別に別行
- **未確定（竹内さんに聞く）**: 夜にスタッフが会話を開いた時の自動の下書き（source なし＝origin ui）も止めた。22〜23時台は夜の通数の約半分でスタッフも働いているので、開封を許可したい時は bg-async の origin の1行（ui→staff）で変えられる

---

## 室内の写真の依頼は「返信で答える場面ではない」— ブレインが AIX【物件確認した→室内写真を確認した】をセットし2択（竹内・2026-09-23）— 黄金ルール

竹内「室内の写真が欲しいといわれたら AIX の物件確認したの室内写真確認したのピッカーから送る形。ちゃんとここはブレインで判断できるように。根拠のないことなど AIX 回答できるから、そこの仕組に着眼して」

**実物**: DeepSeek 経路の下書き「室内写真は現在ご用意出来ていない為、私の方で撮影しお送りさせて頂きます」（YUMA）。出口（final-check V16）は入れてあったが、そもそもブレインがこの場面で AIX をセットしていなかった（brain_decision_logs 365日: 写真の依頼への interior_photo の提案 **0回**）。

**実送信の線**（`scripts/audit-photo-request-aix.ts`・365日・広い候補149通を全部目で読んだ・検出29通・誤当たり0）
| スタッフの返し（72h以内の最初） | 通 |
|---|---|
| 室内イメージURL／画像を送る（AIX ピッカー5＋手書き9） | 14 |
| 返信なし（後で送った・別経路） | 7 |
| その他 | 4 |
| 撮影して送る | 2 |
| 建築中等の理由付き | 2 |
| 根拠なしの「ご用意出来ていない」断定 | **0** |

**入れた物**
- `app/lib/room-photo-request.ts` — 純関数 `isRoomPhotoRequest`（四者同名: 場面 S11／会社の事実 `room_photo.ask`／生成プロンプト `linkRequestNote`／出口 company-fact-guard のゲート）。主語（室内・お部屋・物件・ここ・外観・建物名）必須・裸の「写真お願いします」は24字以内の短文だけ・除外は文単位（申込書類・明細書・内定通知・「写真の物件」「写真のような物件」・URL が開けない苦情）・お礼は同じ文から除いて見る
- `aix-scene-evidence.ts` S11 に `reason=room_photo_request`（内見の動画は内覧希望ではない／URL・画像同送は S1／入居日の質問は S2 優先／送付0でも物件名らしい語があれば通す）
- `brain-core.ts` 決定論 `signal:scene_S11_room_photo`（上書きは AIX なし／確認します／物件確認した／物件オススメ／物件ピックアップ だけ。**見積書送るは外す**＝写真と見積を両方出す実物あり）。能力マップ・ハルシネーション禁止⑥
- `two-choice.ts` `roomPhotoRequest`（**ブレインの決定**で立てる。proposing|viewing。申込以降は出さない）→ 画面は「AIXで物件確認した か 返信（写真の受付）か」
- `aix-reply-set.ts` `sceneS11`: timing **now**・bridge「かしこまりました😊！！室内のお写真お送りさせて頂きます！！」（例）・禁止: 有無の断定／撮影の約束の創作／URL・物件名／「確認出来次第ご連絡」
- 表記統一「物件確認した→室内写真を確認した」（`aix-taxonomy.availabilityCheckButtonLabel`・aix-action-text・aix-reply-set・aix-flow-note。旧: AIX要対応に「確認した（条件・交渉）」（interior_photo）と誤表記）
- `company-facts.ts` room_photo: ask を関数に・fact を「手元の物を AIX から送る／有無を断定しない／撮影も約束しない／受付まで」に。`company-fact-guard.ts` は suggestion だけ（re／exclude は変えない）
- `generate-reply/route.ts`: `isPhotoRequestMsg` を同じ関数に・誘導先を「物件ピックアップした」→ AIX【物件確認した】→「室内写真を確認した」・締めの分岐（interior_photo は「お送りさせて頂きます」）

**止めた物**: 「また内見の動画」「部屋の写真もまだですよね」（依頼語なし・2通）は当てない／間取り図の依頼は既存 S11 の語彙のまま／final-check V7 `CUSTOMER_PHOTO_WANT_RE` は触らない（免除を広げると出口が変わる）

**本番確認（YUMA・DeepSeek 2/2）**: ブレイン property_check_result + interior_photo（signal:scene_S11_room_photo）・2択・reply_mode=aix で自動の下書きなし。手動の下書き「かしこまりました😊！！／室内のお写真お送りさせて頂きます！！」（断定・撮影の約束・URL なし）。`scripts/yuma-room-photo-test.ts`

**テスト**: `room-photo-request.test.ts`（実物29通＋当てない32通）・other-room-scene・two-choice・aix-reply-set・aix-action-text・company-facts・company-fact-guard

---

## 送った画像の読み取りは全部 DeepSeek（竹内・2026-09-22「deepseek に置き換える」）

送った画像1枚ごとに読み取りは3つ。**3つとも DeepSeek-V4.1-Flash**（Claude は使わない）。
| 読み取り | どこ | 記録 |
|---|---|---|
| 物件名・号室（照合なしでも記録） | `/api/extract-property-info`（画面の送信・AIX 物件オススメが裏で呼ぶ） | sent_image_properties（**既存の記録は上書きしない**）・sent_properties |
| 物件名・号室・家賃・募集状況（照合できた物だけ） | send-line-message の after | sent_image_properties（上書き）・sent_properties |
| 資料の中身（駐車場・ペット等） | send-line-message の after | image_details |
- 見積書・本人確認書類は物件として記録しない（is_property=false）。
- ⚠ カタカナの物件名はモデルを問わず読み違える。会話に物件名が無い時は照合が効かない（画像だけで送った物件）。
- 2026-09-22 済: 物件名・号室の読み取りは `app/lib/sent-image-record.ts` の recordSentImageProperty に一本化（1枚1回・読んだ画像は読み直さない）。
- 2026-09-22 済: 画像の読み取り2つを llm_usage_logs に記録（action=property_image_read / property_image_detail・cache_read＝DeepSeek のキャッシュ当たり）。
  実測: 入力の **78〜82% がキャッシュに当たる**（毎回同じ読み方の指示の部分）。費用の大半は出力（推論）で1回約0.04円。

**プロンプトキャッシュの点検（2026-09-22・直近48時間／7日）**
| 経路 | 結果 | 判断 |
|---|---|---|
| 返信生成・AIX（DeepSeek） | 85%・90% | 良好 |
| 自動の下書き・返信生成（Claude Sonnet） | 68〜69% | 良好（1時間以上空いた後の書き直しは設計知見どおり） |
| AIXテンプレート生成（5分TTL） | 48時間は 7%・**7日では得**（有り$7.16／無し$11.08） | **変えない**（短時間に続けて使う日に大きく効く。48時間だけで判断しない） |
| 地域の解釈・AIX提案コーチ等（指定したのに0） | 1回が最低長未満 | **変えない**（効かないだけで余計な費用なし） |

---

## AIX の画像は「まとめて1回」で送る（竹内・2026-09-22「公式LINEから送るような形で横並びに」）

- 旧: AIX は画像1枚ごとに /api/send-line-message を呼んでいた → LINE で1枚ずつ大きく表示。
- 新: `/api/send-line-message` に `image_urls[]`（最大10枚・LINE の push は1回5通までなので5ずつ区切る・画像が先）。
  区切り方は `app/lib/line-image-batch.ts`（純関数・テスト7件）。画面は `sendImagesBatch`（page.tsx）→ AixModal の `onSendImages`。
- 物件確認した（available）は**物件ごとに「資料＋見積書」で1束**（公式LINEのスクショと同じ）。物件ピックアップ・見積書（複数）・全力サポート・初期費用については10枚ずつ。物件オススメ・見積書（1件）は資料＋見積書で1束。
- 途中で届かなかった時は届いた所まで記録し、押し直すと続きから送る（二重送信しない）。
- ⚠ LINE アプリがまとめて送った bot の画像を**タイル表示にするかは公式ドキュメントに記載なし**。YUMA の実機で確かめる（未確認なら要確認と書く）。
  タイルにならなかった場合の次の手: 物件ピックアップは1枚の一覧画像にまとめる（ただしタップで1枚ずつは開けなくなる）

---

## 画像の保存期間（竹内・2026-09-22「公式LINEのように3ヶ月」）— 黄金ルール

| | 保存 | 消す所 |
|---|---|---|
| お客様から届いた画像（line-images） | **30日**（身分証が写る事があるので長くしない） | /api/cleanup-images（毎晩3:23・既存） |
| こちらが送るためにアップロードした画像（property-images の aix/・messages/・会話ID） | **90日**（2026-09-22〜） | 同じ処理に足した（1晩500件） |

- 対象の選び方は DB の `expired_line_upload_objects(p_days, p_limit)` の1か所。90日以内のメッセージが同じ画像を使っている物・予約送信の物は残す。customer/・estimate-preview/ などは触らない。
- ⚠ property-images には**公開キーの削除権限が無い**（付けない：アプリの公開キーで誰でも消せてしまう）。
  削除は `SUPABASE_SERVICE_ROLE_KEY` がある時だけ。無ければ消さずに応答の uploads.skipped に理由を出す。
  Storage の remove は権限が無いと**エラーにならず0件**で返るので、実際に消えた物だけを messages に反映する。
- 消した画像のメッセージは image_url=null・image_expires_at=今 → 画面は「🔒 保存期間が終了しました」。読み取った文字は DB に残る。
- 確かめ方: `/api/cleanup-images?dry=1`（消さずに予定だけ）／ `npx tsx --env-file=.env.local scripts/peek-image-retention.ts`
- 実測（9/22）: property-images 6,699ファイル・6.1GB（毎月1.5〜2GB 増）・1枚平均0.9MB。最初の対象 1,139ファイル・908MB。
- 重さの本当の原因は「量」より「1枚が大きい」事（会話を開くと画像を原寸で読む）。Supabase の縮小表示
  （/storage/v1/render/image/…?width=400）で 518KB → 35KB を確認済み。料金が掛かるので竹内さんの判断待ち。

---

## 済んだ内覧を「これからの内覧」として渡さない（竹内・2026-09-21 まりあさん事例）— 黄金ルール

**実物**: 16:00 内覧 → 20:13 こちら「本日お時間頂きありがとうございました」→ 21:15 お客様「母に聞いてみます！」
→ 下書き「はい😊！！／明日お会い出来るのを楽しみにしております！！／お気をつけてお越しください😌！！」
（内覧フェーズの手引きのパターンA＝内覧前日・当日の例文をほぼそのまま写した）

**原因＝ブレインと生成のズレ**: ブレインは正しく読めていたが、生成に「確定事実（履歴の推測より上位）」として入る
**行動台帳が待ち合わせを日付だけで見ていた**（今日以降なら残す）。内覧が終わりお礼を送った後も当日中は
「この内覧は決まっている・本日16時ご案内・遅れる→お気をつけてお越しください」と渡し、生成がそちらに従った。
「内覧が終わった」の判定は `viewing-thread.ts` に既にあったのに台帳は見ていなかった（同じ事実を別々に判定していた）。

**直し**: `STAFF_VIEWING_DONE_RE` を export して台帳も同じ判定を使う。待ち合わせの案内の後に内覧後のお礼があれば
`facts.viewingDone`（実施済み）にして `viewingAppointment` は null。台帳の文は「実施済み・内覧後の段階」と書き、
内覧前の言葉は**種類の名前だけ**で止める（本文を引用しない）。お礼の後に次の待ち合わせを案内したら次の内覧は従来どおり。
YUMA 3/3（内覧前の文なし・お母様の確認待ちの文）。過去120日で同じ形は1件で、それは次の内覧の後の正しい文だった。

```
npx tsx app/lib/__tests__/ledger-sent-memory.test.ts                         # まりあ3件
npx tsx --env-file=.env.local scripts/peek-viewing-ledger.ts --id=<会話> --at=<ISO>  # その時刻の台帳の文
npx tsx --env-file=.env.local scripts/yuma-after-viewing-test.ts             # YUMA（日本時間21時以降に）
```

---

## LINE グループは「宛先＝グループID」・個人と取り違えたら送らない（竹内・2026-09-21 黒明様お部屋探し）— 黄金ルール

**起きた事故**: webhook が `source.userId`（発言者）しか見ておらず `source.groupId` を捨てていた。
グループ「黒明様お部屋探し」の発言が**黒明さん個人の会話（名称未設定）**として作られ、
スタッフがそこから送った画像4枚＋報告は**個人の LINE へ**（グループには届かず）。会話335件は全て個人（U…）だった。

**決め方は `app/lib/line-target.ts` の1か所**（ID の先頭1文字: U＝個人／C＝グループ／R＝トークルーム）
- `resolveEventTarget` … 会話のキー（＝返信の宛先）は**グループなら groupId**。発言者は別に持つ（`messages.speaker_user_id / speaker_name`）
- `checkSendTarget` … 送る直前の関門。**会話の宛先と違う宛先・送信停止の会話には送らない**（send-line-message＝409 / 予約送信＝failed）
- 表示名は `【グループ】グループ名`（竹内「グループなら分かりやすくグループと入れる」）。取れない間は `【グループ】グループ名取得中`
- グループでは**表示名を呼び名にしない**（「黒明様お部屋探しさん」防止）・**初回の挨拶を付けない**（グループでのスタッフ発言は LINE アプリから直接で記録に残らず「初回」と誤読していた）
  → generate-reply / address-name-server / aix/action / aix-template-generate の4か所
- join（招待）でグループの会話を作る・leave で `line_status='left'`・社内グループ（売上番長・物件ピックアップ）は除外
- `conversations.send_blocked_reason='created_from_group'` … グループから誤って個人として作られた会話。**本人から個人トークで届いたら自動で外れる**
  （黒明さん個人の会話 `a144d73e…` に付与済み）

**⚠ 公式LINEの管理画面から送ったメッセージは webhook に届かない**（LINE の仕様）。そこからグループID は分からない。
グループID が分かるのは「メンバーの発言」「スモラの招待（join）」の時だけ。LINE に参加中グループの一覧 API は無い。
→ 次の発言で判明した瞬間に、グループから誤って作られた個人の会話（`created_from_group`）の履歴
（messages・sent_properties・sent_image_properties・image_details・段階・顧客の紐付け）をグループの会話へ自動で引き継ぐ
（`mergeMisroutedPersonalConversation`・古い会話は `merged_to_group`）。
表示名は LINE と同じく人数付き `【グループ】黒明様お部屋探し(4)`（`/members/count` は**スモラ自身を数えない**ので +1）。
引き継ぎは「発言者」ではなく**グループのメンバーか**（member API が 200）で決める（最初の判明は竹内さんの発言だった）。

**🔴 グループではスタッフも個人の LINE で話す**。9/21 竹内さん（YUMA）の発言がお客様扱いになり、
AI が「お申込み内容を確認させて頂きます」の下書きを作った。→ `hanbancyo_settings.staff_line_user_ids`（カンマ区切り）＋
`suzuki_line_user_id` に入っている ID の発言は `sender='staff'` で保存し、下書き・ブレインは動かさない。
**スタッフが増えたら staff_line_user_ids に個人 ID を足す**（未登録のスタッフはお客様扱いになる）。
公式LINEから直接送った分はアプリに記録されないので、AI はその送信を知らない（見積書を送った等）。

**グループ名の取り方**: 個人のプロフィール API はグループのメンバーに使えない。`/v2/bot/group/{id}/summary`（グループ名）・`/v2/bot/group/{id}/member/{userId}`（発言者名・友だちでなくても可）

```
npx tsx app/lib/__tests__/line-target.test.ts                          # 純関数（19件）
npx tsx --env-file=.env.local scripts/yuma-send-target-test.ts         # 送信の関門（YUMA・要 INTERNAL_API_SECRET）
npx tsx --env-file=.env.local scripts/peek-group-conversations.ts      # 個人／グループの内訳
```

---

## 引用先の画像は「どの物件か」だけでなく**中身**を読む（竹内・2026-09-21「引用とあれば引用先の画像を読み取れるように」）— 黄金ルール

**お客様が引用した画像が、こちらが送った物件資料なら、資料に書いてある条件を材料に渡す。**

| | 直近120日の実測 |
|---|---|
| こちらが送った画像への引用返信 | **133件**（引用返信460件のうち。文への引用231件・引用先が見つからない82件） |
| 資料を読まないと答えられない質問 | **44件（33.1%）**（駐車場・洗濯機置場・フリーレント・保証人・設備・初期費用） |
| そのうちスタッフが確認を挟まず**その場で答えた** | **33件（75.0%）** ＝ 手元の資料を見て即答している |
| 返信に引用先の物件名を書いた | 5件（3.8%）＝ **名前は書かないまま**でよい |

**経路（読むのは3か所・文を作る所は表を見るだけ）**
```
送信時   send-line-message の after()  → ensureImageDetail（物件名の読み取りと並列・送信は待たせない）
引用時   bg-async でブレインと**並べて** ensureQuotedImageDetail（終わりに最大15秒だけ待つ）
文を作る generate-reply / AIX → resolveLatestQuotedContext が image_details を**見るだけ**（0ms）
```

**読み取りの線（実測で決めた）**
- **金額・住所・駅徒歩・専有面積は読まない**。同じ資料で誤読が出た（所在地「藤井寺市野中」→「堺市中区土佐屋」／号室103→「1階」／礼金「1ヶ月」→「108,000円」）。
  渡すのは**有無・可否**（駐車場・ペット・保証会社・連帯保証人・洗濯機置場・設備・現況・退去予定・フリーレント・入居条件）。
- **見積書・本人確認書類は中身を書き出さない**（kind だけ）。設計知見「画像は伏せようがない」の線をここでも守る。
- 読み取りが失敗した画像は**行を作らない**（次の機会に読み直せる。"other" を残すと二度と読まない）。
- 材料の文には必ず「**書いてある事はその場で答えてよい／無い事は確認させて頂きますで受ける／資料の書き方をそのまま写さない**」を添える。

**モデルは DeepSeek（竹内さんの指定どおり）。実測で確かめた**
- 項目を絞る前は **8枚中5枚が答え0文字**（out=7999/8000＝推論で使い切り）→ 項目を絞り `max_tokens=12000` にして 200枚中の失敗は数枚。
- Claude Haiku は速い（3〜5秒 vs 20〜30秒）が**項目を混ぜて壊す**（「構造: 2口IH 洗6 × PF5」「築年: 1年」）。DeepSeek の方が正確。
- 費用: 1枚 約$0.002（実測 200枚）＝ 送信画像を全部読んでも**月$3〜4**。

**記録は `image_details`**（image_url 主キー・kind・lines・model・read_at）。既に送った画像は
`npx tsx --env-file=.env.local scripts/backfill-image-details.ts --days=7 --limit=200 --conc=6` で埋める。

**引用の読み方は `app/lib/quoted-context.ts` に一本化**（ブレイン・AIX・返信生成が同じ関数）。
文を作る純関数は `app/lib/quoted-note.ts`（DB を触らないのでテストが自己完結する）。
旧: generate-reply だけが自前の読み方を持ち、「どの物件かはスタッフにしか判断できない」という**もう本当でない理由**で名前を伏せていた。

```
npx tsx app/lib/__tests__/quoted-image-detail.test.ts                      # 純関数（23件）
npx tsx --env-file=.env.local scripts/yuma-quoted-image-test.ts            # YUMA・本番経路（3場面）
npx tsx --env-file=.env.local scripts/audit-quoted-image-reply.ts          # 実送信で線を引く
npx tsx --env-file=.env.local scripts/peek-quoted-image.ts                 # 引用先の内訳
```

⚠ 残っている穴: **引用先が見つからない 82件（17.8%・120日）**。引用先のメッセージが messages に無い。
ただし直近30日のこちらの送信は `line_message_id` が **98.9%（画像1,655通中1,636）** 付いているので、
これは**古い送信の分**で、これから先は特定できる（`scripts/audit-line-message-id.ts` で見張る）。

埋め戻しの実績（2026-09-21・直近7日 200枚）: 物件資料として読めた145／見積書など47／読めず8・**16分・$0.52**。
引用された画像の中身が分かる率は 30日で **35/56枚**（残りは見積書19・未読2）。

---

## 🔴 最初に読む: おかしな文を1通見つけた時の型（竹内・2026-09-19「文問題あればテストで改善できるから」）

**指示（プロンプト）を足す前に、この順番でやる。**

| # | やること | 今日の実例 |
|---|---|---|
| 1 | **実物を1通持ってくる** | スクショの下書き。想像で始めない |
| 2 | **出所を追う** — ブレイン／手本 `ai_reply_examples`／ナレッジ `ai_reply_knowledge`／行動台帳／セーブデータ の5つ | 慶次: **ブレインは正しく**、手本とナレッジが犯人 |
| 3 | **実送信で線を引く** | 「明後日 M/D」18/188通・「よろしければご案内」**1/11,918通**・宣言行の条件語 252/268件(94%) |
| 4 | **誤削除0になる線を探す** | 内覧の鮮度 0.5日24通→3日6→7日1→**14日0** |
| 5 | **入口か出口かを決める** | **入口**（手本を見せない）は厳しくてよい／**出口**（本文を書き換える）は**誤削除0でなければ入れない** |
| 6 | **純関数＋テスト** | `app/lib` に置き、**実物の本文をそのままテストに使う** |
| 7 | **全件監査** | 過去の実送信・下書きに当てて**目で読む**（件数だけ見ない） |
| 8 | **監査で止める** | 今日3回止めた。**止めた判断もコードにコメントで残す** |
| 9 | **記録** | 設計知見＋このファイル＋`scripts/audit-*.ts` |

**「別の顧客の情報が混ざった」と感じても、キャッシュやDBの取り違えではなく、
設計上わざと他人の会話を載せている経路（手本・ナレッジ）をまず疑う。**

```sql
SELECT title, insight, rationale FROM system_design_thinking
WHERE is_current = true AND title LIKE '%おかしな文を1通見つけたら%';
```

Supabase MCP が落ちている時: `scripts/kb.ts`（引く）・`scripts/kb-insert.ts`（記録する・配列も可）

---

## AIX の画像読み取りを DeepSeek に回す（竹内・2026-09-20「物件オススメ置き換える」）— 黄金ルール

**切り替えは環境変数だけ**（`app/lib/vision-alt-provider.ts`・`callClaudeVision` の中で分岐）
```
VISION_ALT_ACTIONS=property_recommendation   ← 回す種類（空にすれば全部 Claude に戻る）
VISION_ALT_EFFORT=low                        ← 推論を軽く（無いと29〜37秒かかる）
```

| 種類 | 回す？ | 根拠（本番の経路で実測） |
|---|---|---|
| **物件オススメ**（文を作る） | **回す** | 費用 $0.0489→**$0.0026（19分の1）**・キャッシュ96〜98%・文の質は同等 |
| 見積書・物件確認（数値を抜く） | **回さない** | 一致 6/9(67%)・「ポーラーベアー」→「ホーラーベアー」・号室の読み落とし |

**分け方**: 文は出口の決定論で直せる。**金額は照合する相手がいない**ので誤読が直せない。

**⚠ 私が2回はまった所（竹内さんの指摘で判明）**
1. 単体テストで測ると本番と条件が違う。**本番の system は 47,000トークン**（手本・ナレッジ入り）。
   自分で書いた短い指示（912トークン）で測ると逆の結論が出る。
2. **usage の cache 欄を必ず記録する**。「キャッシュが効かない」と思ったのは見ていなかっただけで、
   実測 96〜99% 効いていた。DeepSeek は区切り指定の要らない**自動の前置きキャッシュ**。
   `buildSystemBlocks` の並び（shared→semiStatic→routeStatic→dynamic）がそのまま効く。
3. 推論モデルは **max_tokens を大きく**（小さいと答えが1文字も出ない）＋ **reasoning_effort=low** で速くなる。

**どの物件をオススメしたか**は `sent_image_properties.source` で分かる
```
aix:property_recommendation … AIX【物件オススメ】で送った
aix:estimate_sheet 等        … 他の AIX
staff_image                  … スタッフが手で送った
vision                       … 物件出しツール（extract-property-info）
```
⚠ 画像送信に `conversation_id` を渡さないと**読み取りが1件も動かない**（会話が分からないため）。

---

## ブレインが物件を知る経路（竹内・2026-09-20「物件把握できていなかったら文にすれ違いが起きる」）— 黄金ルール

**ブレインは本文を読んで物件を知るのではない。DBの2つのテーブルからしか知らない。**

| 経路 | どこで書かれる | 直近30日の実態 |
|---|---|---|
| `sent_properties` | `extract-property-info`（物件出しツール・AIX） | 15,564行 |
| `sent_image_properties` | 同上 ＋ **送信時の画像読み取り**（2026-09-20 追加） | 画像1,624枚中24枚(1%)しか直せていなかった |

**⚠ 穴1: 引き方**　旧は `property_customer_id` **だけ**で引いており、紐付いていない会話では物件を1件も見なかった。
→ `conversation_id` でも引いて混ぜる（**78% → 86%**）。新しく見えた10件に**慶次さん・前田さん**が入っていた。

**⚠ 穴2: 画像**　スタッフが手で送った画像は1枚も記録されない（画像を送った会話118件中99件＝84%が1枚も直せず）。
→ `send-line-message` の `after()` で DeepSeek に読ませ、**照合できた物だけ** upsert する。

**⚠ 読み取りは必ず照合を通す**（`property-name-match.ts`）
画像から読んだ名前は誤読する（「スプレンディッド堀江」「ハイムMKK」）。
**その会話で既に分かっている名前**に寄せ、寄らなければ**捨てる**（fail-closed）。
汚れた物件名を渡すと、本文から正規表現で取ろうとして失敗した時と同じでかえってすれ違いを生む。
実測10枚で 10/10 読めて 10/10 照合を通過・誤読も正しい名前に直った。

**⚠ 本文から正規表現で物件名を取るのは諦めた**（3案とも失敗）
物件名にスペース・記号が入るので区切りで切ると壊れる:
「エスリード中之島ザ・コア 607号室」→「コア 607号室」／「UMEDA ISLAND RESIDENCE 302号室」→「RESIDENCE 302号室」

**道具**
```
npx tsx --env-file=.env.local scripts/audit-brain-property-link.ts   # 経路の切れ目
npx tsx --env-file=.env.local scripts/audit-sent-property-tables.ts  # テーブルの埋まり方
npx tsx --env-file=.env.local scripts/verify-property-image-read.ts --n=10  # 読み取り→照合
```

---

## AIX【見積書送る】の文は `estimate-body.ts` / `estimate-cover.ts`（竹内・2026-09-20・H さん事例）— 黄金ルール

- **1通目（金額文）**: `buildEstimateMessage`。**割引行と節約行は独立**（割引0円でも節約額があれば節約行を書く）。
  AIX 1枚の経路だけ `if (discount > 0 && total > 0)` と抱き合わせにしていて、スモ割0円の見積書で節約額が消えていた。
- **2通目（カバーレター）**: 金額・【物件名】を書かない（実送信835通で1%）。`stripEstimateAmountBlock` を
  **入口（☆成功実例）と出口（生成後）の両方**に通す。出口だけだと AI が形を変えて写し続けた
  （箇条書きに合体・〇でマスクされたまま）。
- 詳しくは `memory/dept_estimate_tool.md` の冒頭（構成・誤削除0の線・道具）。

---

## 申込が近いお客様を見つける（竹内・2026-09-20「ここなら申込になりそうなお客さんだと分析して、そこから申込の流れにいく形」）— 黄金ルール

**仕組み**: `app/lib/apply-readiness.ts`（純関数・テスト27件）。直近7日の会話から8つの合図を数えて 0〜100点。
`HOT_SCORE = 50` 以上で hot。**文は作らない**（度合いと根拠だけ）。

**なぜ既存の `purchase_signal_level` と別に作ったか**: peak は**事後の追認**だった（peak が出た10件中8件は既に申込済み・中央値 -8.4日）。
定義に「申込許可伺い・手続き/審査の具体質問は単独1件でも peak」とあり、もう申込の話をしている段階を peak と呼んでいる。

**合図と重み**（実データ: 申込到達21件 vs 30日以上停滞105件の差）
見積書を送った49 / お客様が内覧を希望した48 / 割引・還元を伝えた35 / お客様が手続き・審査を聞いた31 /
お客様が前向きな反応29 / 内覧・待ち合わせをした29 / お客様が物件を名指しした28 / お客様が入居時期を言った25
※ `applying_pattern` の key_success_factors（「1件に絞る」+13pt・「不安解消」+3pt）は**対照群でも同じくらい起きていた**ので使わない。

**線**: 閾値50で 群A62% / 空振り3% / **当たり81%**。届き方は直近7日に動いた申込前58件中 **hot 11件（19%）**。

**⚠ 対照群の作り方**（ここを間違えて1回測り直した）
「申込に到達していない」を全部対照にすると、**その日に内覧日程を送ったばかりの進行中の会話**が空振りに数えられ、
当たりが最大45%に見える。対照群は「**最後のやり取りから30日以上動いていない未申込**」に絞る。
`npx tsx --env-file=.env.local scripts/audit-apply-threshold.ts --stale=30`

**渡し方（本文とブレインで役割を分ける）**
- 本文（`generate-reply` の動的ブロック）= `buildApplyReadinessNote` … 合図を知らせる＋**申込を迫らない**＋本文に書かない
- ブレイン（`brain-core` の `applyReadinessText`）= `buildApplyReadinessBrainNote` … 事実と割合（AIX は選ばせない）
- **本文で実行できない指示を本文に置かない**。内覧の打診は AIX【内覧日調整】の仕事で、本文に候補日時を書くと final-check が弾く。
- 覚え書きは**全行「- 」で始める**（実送信365日で0件＝混ざっても `stripMetaNarration` が落とす）。**お客様の名前は入れない**。

**⚠ やらなかった事（実データで取り消した）**
前田さんの「申し込もうと思っており…いざとなると中を見ていない」を根拠に「内覧を先に埋める AIX を選べ」と書いたが、
`scripts/audit-apply-viewing-need.ts` で測ると**申込到達21件の29%（6件）は内覧なしで申込**しており、停滞側との差は +5pt。
1件の実例から規則を作らない。事実と割合だけ渡して判断はブレインに任せる。

**道具**: `audit-apply-precursor.ts`（合図の差）/ `audit-apply-threshold.ts`（閾値）/ `audit-apply-live.ts`（届き方）/
`audit-apply-viewing-need.ts`（内覧の要否）/ `verify-apply-readiness.ts`（本文・要ローカル起動）/ `verify-apply-readiness-brain.ts`（ブレイン・YUMA に入れて消す）

---

## 手本の言い回しは「顧客名だけ伏せて条件は生」だった（竹内・2026-09-19・慶次事例の根3つ目）— 黄金ルール

- 慶次さんの「**ペット可条件で**お部屋ピックアップ」の直接の出所は `ai_reply_knowledge` の **phrase（言い回しの手本）**
  ```
  used=501 apply=348 wrong=52
  「〇〇さんお待たせ致しました！！大阪市内全域からペット可・駅徒歩5分以内・家賃15万円以内の2LDKの
    ご条件に合ったお部屋ピックアップさせて頂きました！！」
  ```
  **顧客名は〇〇に伏せてあるのに条件は生のまま** ＝ LLM は「名前は入れ替える／条件はそのまま使う」と読む
- **ナレッジ自身が正解を言っていた**（used=310）
  > 「ピックアップ行で**ペット可・礼金なし・審査通過しやすい等の具体的条件を列挙するのはNG**。『ご条件のエリアから』とシンプルにまとめる」
  - **手本と方針が矛盾していて、写しやすい手本の方が勝っていた**
- **カテゴリ別の混入率**（全11,080件）: pattern 4% / phrase 3〜4% / principle 3〜4% / style 1% / **applying_pattern 28〜62%**
  - 率は低いが**使われる回数の多い物に集中**していた
- **直し**: `app/lib/knowledge-placeholder.ts`（純関数・テスト9件）
  - **phrase だけ**、プロンプトに入れる直前に条件を〇〇に畳む（**DB は書き換えない**＝可逆・学習データは残る）
  - `pattern` / `principle` / `style` は説明文なので触らない（具体値が「例」として要る）
  - **説明文（NG/OK・禁止・べき・→）は丸ごと触らない**（監査で方針の説明まで畳んでしまった）
  - **語の途中で切らない**（「乗り換えなしのエリア」→「エ〇〇から」になった。句読点・行頭からしか畳まない）
  - 配線は【スモラのフレーズ】2か所（pgvector 経路とフォールバック経路の両方＝四者同名）
- **効き目**（全件監査）: 対象16件・**apply 1,443 / wrong 269（wrong率18.6%）**

### 学び
- 同じ表でも**用途で伏せ方が違う**（写させる物 vs 説明する物）
- **伏せ方が中途半端だと、伏せていない方が本物に見える**。同じ文の中で基準を揃える
- **ナレッジ同士の矛盾は、書きやすい方ではなく写しやすい方が勝つ**。方針を足しても効かないので手本を直す

### 道具
```
scripts/audit-knowledge-examples.ts … 他顧客の発言・条件語の混入を洗い出す
scripts/audit-knowledge-used.ts     … 実際に使われている物に絞る
scripts/audit-knowledge-phrase.ts   … カテゴリ別の具体値の率
scripts/audit-knowledge-mask.ts     … 伏せた前後を全件で目で読む
```

### 残り
`applying_pattern`（53件・具体値62%）は成約の流れの記録なので別の扱いが要る（未着手）

---

## 内覧のお礼は「鮮度」で切る／根拠の無い条件語は落とさず指摘（竹内・2026-09-19・慶次事例の根2つ）— 黄金ルール

### ① 内覧のお礼＝当日の文。持ち越さない
- 竹内「**内覧挨拶は当日にAIXからおこなうなら分かるが、今回の場合持ち越したことで変な文になっていた**」
- 実送信68通のうち **66通が「本日」**。同じ日と確認できた29通は中央値 **1.8h**・最大7.5h
- 「直前N日以内に内覧の動きがあるか」で測った誤削除:
  | 0.5日 | 1日 | 2日 | 3日 | 5日 | 7日 | **14日** |
  |---|---|---|---|---|---|---|
  | 24通 | 17通 | 9通 | 6通 | 3通 | 1通 | **0通** |
- → `example-premise` の `viewing_done` を「内覧打診があるか」から「**直近14日以内に内覧の動きがあるか**」に変更（`daysSinceViewingMove` を純関数で出し、`route.ts` が `recentMessages` から計算して渡す）
- **前提は「あるか」だけでなく「いつのものか」で切る**。「打診がある」は一度でも起きれば永久に真になるので持ち越して嘘になる

### ② 根拠の無い条件語（ペット）は**落とさず指摘**
- 竹内「**ペット飼育等お客さんいうていないのにペット飼育とでてしまった**」
- **測る範囲を絞ったら線が引けた**: 本文のどこかの条件語では オートロック26%・宅配ボックス10%・角部屋2% で線が引けないが、**ピックアップ宣言の行だけ**なら 268件中252件（**94%**）が根拠あり
- 根拠は「お客様の発言 ∪ 登録条件」。**否定の項目は根拠にしない**（申込フォームの「ペット飼育有無 無し」を根拠にすると慶次さんの事故そのもの）
- **落とすのは入れなかった**: 実送信221通に当てたら15通（6.8%）が書き換わり、「ウォークインクローゼットが備わった…」→「**が備わった**…」と**文が壊れ**、条件フォーム画像で送られた条件（バストイレ別・駐車場）が誤削除になった
- → 検出のみ（`pickup-condition-guard.ts`）＋ `final-check` の **warning `UNGROUNDED_CONDITION`**。実送信での指摘率6.8%

### 学び: 入口と出口で採用の基準が違う
- **入口**（手本を見せない）＝外しても手本が1件減るだけ → **厳しくてよい**（鮮度14日は採用）
- **出口**（本文を書き換える）＝本物の文が消える・壊れる → **誤削除0でなければ入れない**（条件語の削除は不採用）
- 同じ日に両方やって結論が分かれた。**どちらの層の話かを先に決めてから線を引く**

### 道具
```
scripts/audit-viewing-thanks-freshness.ts   … 内覧のお礼の鮮度
scripts/audit-viewing-recency.ts            … 誤削除0になる日数を探す
scripts/audit-pickup-condition.ts           … 宣言行の条件語の根拠率
scripts/audit-pickup-guard.ts               … 指摘が出る率と中身
```

---

## 手本の前提フィルタは「場面（行動台帳の事実）」で判定する（竹内・2026-09-19・慶次事例の続き）— 黄金ルール

- 竹内「**場面を把握する場所ブレインの場所がないなら作成して強化する。クエリをつくるなどして**」
- **旧の穴3つ**（慶次さんに「本日はご内覧頂きありがとうございました」が写された根）:
  1. 前提フィルタが `route.ts` に**直書きでテストが無い**
  2. 前提の有無を**直前スタッフ発言の語だけ**で見ていた（窓から外れると前提なし・関係ない文脈で語が出ると前提あり）
  3. 一覧が 撮影・ご査収・現地到着・見積・審査・申込書類 の**6つだけ**で「**内覧が完了した前提のお礼**」が無かった
- **直し**: `app/lib/example-premise.ts`（純関数・テスト8件）に出し、**行動台帳の事実（場面）を先に見る**
  - `viewingInvited` / `meetingPlaceSent` / `propertiesSentCount` / `estimateSent`
  - 台帳が無い経路（check-reply 等）では従来どおり語で見る＝どちらでも動く
  - ルールは `vocab`（手本に出る語）と `label`（手本に付ける注記）を1対1で持ち、`derivePremiseLabel` も同じ一覧から作る＝**四者同名**
  - 落とした件数をログに出す（`[examples] 前提が無く落とす語`）＝黙って落とさない
- **実データで確認**（`scripts/audit-example-premise.ts`）:
  | 会話 | 場面の事実 | 欠けている前提 | 落ちる手本 |
  |---|---|---|---|
  | 慶次（今） | 内覧打診✗ 待ち合わせ✗ 物件9件 見積✓ | shooting, arrived, **viewing_done**, screening, apply_docs | 72/1000件（内覧19・審査32・撮影10・現地10・申込1） |
  | 慶次（旧・内覧済み） | 内覧打診✓ 待ち合わせ✓ 物件6件 見積✗ | estimate, screening, apply_docs | 86/563件（見積76） |
  - **場面によって正しく分かれている**
- **道具**（MCP が落ちている時の経路も兼ねる）:
  - `npx tsx --env-file=.env.local scripts/audit-example-premise.ts --name=慶次` … 場面の事実・欠けている前提・落ちる手本
  - `scripts/kb.ts --tags=RAG --limit=8` … 設計知見を引く
  - `scripts/kb-insert.ts <JSON>` … 設計知見を記録する
- **残り（未着手）**: ナレッジ（`ai_reply_knowledge`）の例文に埋まっている他顧客の条件語（「あと、ペット可能でお願いします」等）

---

## 他のお客様の情報は「手本」と「ナレッジの例文」から入る・キャッシュではない（竹内・2026-09-19・慶次事例）— 黄金ルール

- 竹内「なんでこんな意味分からん文が生成されているのか？別のお客さんの情報が入ってしまったのでは？**プロンプトキャッシュ**してしまっているなど」
- 慶次さん（条件変更の場面「中央大通りより北側で」「ミナミ方面は避けたい」）の下書き:
  - 1回目「**本日はご内覧頂きありがとうございました！！**」← この会話に内覧の事実は**無い**
  - 2回目（再生成）「**ペット可条件で**お部屋ピックアップさせて頂きます！！」← ペット可は一度も出ていない
- **ブレインの判断は正しかった**（`reply_direction`＝エリア条件を理解して再ピックアップ・`avoid_topics` に「わがまま」まで）
- **出所（実データで特定）**:
  | 混入 | 出所 | 数字 |
  |---|---|---|
  | 内覧のお礼 | **手本 `ai_reply_examples`** | proposing の手本4,292件中**37件が内覧後のお礼**。顧客メッセージは「つきました！」「お願いします！」「かしこまりました！」＝慶次さんの「ありがとうございます／よろしくお願いします」と埋め込みが近い |
  | ペット可 | **ナレッジ `ai_reply_knowledge`** | 「ペット」を含む知見8件。principle に「条件（駅徒歩・間取り・**ペット可**など）を追加提示した場合」＋例外に「**あと、ペット可能でお願いします**」という他顧客の発言 |
- **プロンプトキャッシュは原因ではない**（顧客固有は動的ブロック＝キャッシュ外。実測で静的78,976が固定・動的20,165が毎回新規）。同名の別「慶次」会話（line_user_id 違い）もあったが材料は会話IDで引いており混入元ではない
- **直し**: `action-ledger.ts` の実行前提語ゲートに **`viewing_thanks`** を追加（「内覧が完了した前提のお礼」が語彙辞書に無く素通りしていた。`redo_viewing` は「再度ご案内」だけ）
  - 線は実送信**11,985通**で測った: 当たる文68通。**待ち合わせ案内だけ**を要求すると**5通が誤削除**（電話・来店で決めた本物）→ **内覧打診まで含めると誤削除0**
- **やらなかったこと**: 条件語の照合（「会話に無い条件語は書かない」）は**線が引けない**。実送信でお客様も言っている割合は ペット76%・駐車場77%だが、オートロック26%・宅配ボックス10%・**角部屋2%**（＝こちらが設備として書く）。設計知見「『会話に無い＝AIの創作』は物件名には使えない」が条件語にも当てはまる
- **残り（未着手）**: ①手本の検索に場面フィルタを入れる ②ナレッジの例文から具体条件語を外す（または「型の例であってこのお客様の事実ではない」と明示）
- 道具: `npx tsx --env-file=.env.local scripts/audit-viewing-thanks.ts` / `scripts/audit-unsourced-conditions.ts`

---

## AIX の2通目は既定で付けない・ボタンを押した時だけ（竹内・2026-09-19・あい事例）— 黄金ルール

- 竹内「2通目ボタン押した時に表示されて送られるようにする／**通常時にセットされた状態にせず**／2通目のボタン押したらセットされるようにする」
- **旧**: AIX【申込へ！】を開くと2通目（「ご不明点等出てきましたら…全力でサポートさせて頂きます！！」）が**最初からセットされ、送信すると1分後に自動で飛ぶ**
- **実データ365日**: 申込へ の AIX 送信 **68件**に対し、2通目の文の実送信は **3件（4.4%）**。95.6%は要らないのに既定で付いていた
- **直し**:
  1. 生成後の `setPreview2` をやめて**既定は空**
  2. 本文が出来た後に「**＋ 2通目を付ける（1分後に自動送信）**」ボタンを出す
  3. 付いている時は「**外す**」で取り消せる
  4. 文面と「どの AIX で出してよいか」を純関数 `app/lib/aix-second-message.ts` に集約（`application_push` と `followup_revive:apply_supplement` だけ・テスト3件）
  5. 「絵文字なし」に切り替えた時に2通目も揃える（前は本文だけ消えて2通目に絵文字が残っていた）
- **考え方**: 画面に出ている＝セット済み は、人が押したのと同じ結果になる。**1分後の自動送信なら気付かないまま送られる**ので、外に出る物の既定は「出さない」側に倒す（自動返信の `canAutoReply` と同じ考え方の画面版）

---

## 内覧日程の「明後日」は使わない（竹内・2026-09-19・まりあ事例）— 黄金ルール

- 竹内「明後日じゃないのに明後日と出ている」。画面と生成文は「本日 9/19(土) / **明後日 9/21(月)** / 9/22(火)」
- **算数も曜日も合っていた**（2026-09-19 は土曜・その2日後は 9/21 月曜）。※私が最初に「曜日が1日ずれている」と報告したのは**検算スクリプトの誤り**（JST深夜を `getUTCDate()` で読み直して前日を見ていた）。日付の検算は必ず `Intl.DateTimeFormat` に `timeZone:'Asia/Tokyo'` を渡す形で行う
- **本当の問題は言い方**: 実送信365日の内覧日程の案内188通のうち「明後日 M/D」は**18通（9.6%）**。90%は日付だけ。しかもこのまりあさんの回の実送信は、スタッフが**「明後日」だけを消して「本日」は残して**送っていた
- 相対の語が良くない理由は2つ: ①候補日が飛んでいる時（9/20が満で 9/19・9/21・9/22 が並ぶ）**連続した日程に見える** ②読まれる時点がずれると嘘になる（2026-09-15 yasuki 事例と同じ根）
- **直し（三層）**:
  1. `calendarSlots.ts` の `label_prefix` を **本日・明日だけ**に（index で決まる仕組みはそのまま・日付と曜日は残るので情報は減らない）
  2. `aix/action` のフォーマット例から「明後日7/10(金)」を外し「**明後日は使わない**」と明記
  3. 出口 `stripDayAfterTomorrowLabel`（viewing-slots.ts）で**日付のすぐ前の「明後日」だけ**落とす。日付を伴わない復唱（「明後日でしたらご案内可能です」）は触らない＝情報を減らさない
- **本日・明日は残す**（実送信でも使っている: 本日8通・明日21通）
- 検証: viewing-slots.test.ts **18 PASS**（まりあ事例・復唱は触らない・全角日付・空白なしの形を固定）

---

## 「〜でも大丈夫」は条件の**追加**（変更ではない）・限定しない（竹内・2026-09-19・タマキ事例）— 黄金ルール

- 竹内「その周辺でも大丈夫ですと伝えられているので、**限定したら文がおかしくなる**。そもそも前に条件を送ってくれていたうえで、この周辺も大丈夫という事なので、**その周辺も併せて探す旨から大丈夫だが、限定しない**」
- お客様「職場が1人は淀川区（柴島とか新大阪、三国、）と1人は天六あたりなので**その周辺でも大丈夫です**」
  - AI下書き「**淀川区（柴島・新大阪・三国）、天六周辺エリアから**タマキさんにオススメできるお部屋ピックアップさせて頂きます！！」← 限定してしまった
  - 実送信「**タマキさん達に**オススメできるお部屋ピックアップさせて頂きます！！」← エリアに触れていない
- **原因**: `conditionChangeNote` の condition_relax 分岐が「かしこまりました！！**[変更後の条件を具体的に反映]で**…」と指示していた。足されただけのエリアを「変更後の条件」として書かせる＝**前に頂いた条件が置き換わって消える**
- **実データ365日**（「〜でも大丈夫／〜も大丈夫／〜まで広げて」＋エリア語 36件）: 既に条件がある場面28件で、スタッフが「〇〇周辺全域から」と**限定したのは4件（14%）**。実送信の型は
  - 「玉造付近**まで含め**、初期費用を抑えられ…」
  - 「服部天神・曽根・豊中市・武庫之荘周辺エリア**も含めて**しょうじさんのご希望のご条件にあったお部屋を…」
  - 「伏見駅・竹田駅周辺**も含めて**うのさんのご条件に合ったお部屋…」
  - エリアに触れない（タマキ）
- **直し**: 純関数 `app/lib/condition-expansion.ts`（新規・テスト9件）
  - `detectConditionExpansion` … 追加・許容か／行き先が曖昧か（「どこでもいい」→**エリア名を書かせない**）
  - `buildExpansionNote` … 「〇〇**も含めて**」の型・「限定する形は禁止」・「**今までの条件・エリアを打ち消さない**」
  - 独立ブロックで注入（ブレインが `area_change` に倒れても・`condition_change_type` が無くても届く）
- **やらなかったこと（重要）**: 出口の決定論（「〇〇周辺全域から」→「も含めて」の自動置換）は**入れない**。作って過去の下書き1,000件に当てたら**書き換わった92件が全部改悪**だった（「杉本町周辺全域から…」は既存条件なので限定が正しい／「エリアより新着物件」は文が壊れる）。本文のエリア名からは「今回足されたエリア」と「元からの条件のエリア」が区別できない。判断はコードにコメントで残した
- **誤爆の監査**: 実データ9,026件に当てて 82件 → **56件（0.62%）**まで締めた。落とした誤爆は「新しく**市**に確定申告し、コピーを写真提出でも大丈夫でしょうか」（単漢字の市）／「2台目の**駐車場**の契約」／「現在**も探し**ております」（こちらの報告）／「大国町の方から見ても大丈夫ですか」（内覧の集合場所）
- 道具: `npx tsx --env-file=.env.local scripts/audit-condition-expansion.ts --days=365`（読み取りのみ・出力は個人情報を含むので共有しない）

---

## 「会話を合わせる」の書きすぎを直した（竹内・2026-09-19「実際の成約データや直近でスタッフが書き直したのも参考にして」）— 黄金ルール

- **調査で分かったこと**: 会話を合わせるは DeepSeek より前から質が出ていなかった。`aix_generate_log`（AI原文）× `aix_usage_logs`（送った文）の51ペアで、**そのまま送信は2件（3.9%）**・固定テンプレは641件中126件（19.7%）＝**5倍直されている**。直し方は**「大きく削った」49%**が最多（固定テンプレは細かい手直し47%が最多）＝**書きすぎ**。最悪は `property_check_result`（19件中そのまま0件・送信は原文の0.82倍）
- **原因（実送信365日 11,918通で数えた）**: 必須にしていた締めが、実際にはほとんど使われていなかった
  | 締めの形 | 実送信 | コードでの扱い（旧） |
  |---|---|---|
  | 「よろしければご案内させて頂きます！！」 | **1通（0.008%）** | 自動判定で**毎回足す** |
  | 「現在募集中」報告の ご査収 | 131/231通（57%） | 指示に無し |
  | 「引き続き…探させて頂きます」 | 30/178通（17%） | 「**で締めること**」＝必須 |
  - 「よろしければご案内」の1通は、この仕組みを作る元にした **2026-09-16 カイナのその1通そのもの**
- **直した所**:
  1. `viewing-thread.ts` `buildViewingThreadBlock` に `lineForced` を新設。**自動判定（vt.pending）では締めの1文を足さない**／スタッフが画面で「流れを続ける」を押した時だけ足す。`ensureViewingContinuationLine` の引数も `cmContinuationLineForced` に変更
  2. **日程を出さない縛り（`stripNewSlotLines`）は自動判定のまま**（提案中にもう一度日程を出すのは実害がある）
  3. 締めの方向が未指定なら「**次の一手は書かない・ご査収で締める**」を材料に明示。`cmResultBlock` の「次のアクション（内覧/申込）に繋げること」も条件付きに
  4. 「引き続き…」は**全件募集終了でまだ約束していない時だけ**（必須をやめ、保留表現の禁止は残す）
  5. 画面の説明文を実態に合わせた（「流れを続ける」を押していない時は「次の一手は書かず、ご査収で締めます」）
- **やらなかったこと**: 退去予定物件の**内覧解禁日の強制はしない**。実送信40通中8通（20%）しか触れておらず、強制すると別の書きすぎになる（当初やろうとして実データで取り下げた）
- **私の誤り2つ**: ①`aix_usage_logs.generated_text` を AI原文だと思って比較した（実際は**送った文**＝循環した比較）→ `aix_generate_log` と突き合わせ直した ②`conditions_snapshot` に判定が残っていないと報告したが**残っていた**（`exit.added` に足した証拠つき）。固定テンプレの行だけ見て早合点していた
- 検証: viewing-thread.test.ts 15 PASS（「自動判定では締めの1文を書かせない」を追加）・tsc 0・lib 全109ファイル PASS
- **次に見ること**: 数日後に「そのまま送信」率が 3.9% から上がったかを同じ突き合わせで測る

---

## keep-warm を既定オフにした（竹内・2026-09-19「KEEP_WARM とめるようにおねがい」）

- **やったこと**: `app/api/cron/keep-warm/route.ts` の入口を「`KEEP_WARM=off` で止まる」→「**既定オフ・`KEEP_WARM=on` の一語だけで開く**」に反転。コードはそれだけ（cron の設定・`llm_warm_prefixes` への記録はそのまま＝`on` にすればその場で戻る）
- **止めた理由は「返信文が DeepSeek に移ったから」ではない**（私の最初の説明が誤り）。自動返信オン・申込以降は Claude のままなので温める対象は残っている（9/19 実測 Claude 23件／DeepSeek 15件）
- **本当の理由（実測）**:
  - 払う額 = 10分毎の読み直しで cache_read 約11万/日 ＝ **$0.74/日（月$22相当）**。**呼び出し件数に関係なく固定**
  - 取り戻す額 = 全書き直し（cache_write≥50k）の費用が 前2日 $0.0355/回 → 後3日 $0.0277/回 ＝ **$0.44/日**
  - 差し引きマイナス。さらに DeepSeek へ移すほど Claude の呼び出しが減り、固定費だけが残って不利になる
- **費用の桁も間違えていた**: 30日集計の $2.24 は keep-warm が 9/17 開始のため**3日分の合計**だった。月額に直すと $22。集計期間より後に始まった物を「30日の合計」で読むと10倍ずれる
- **測り方**: 平均のキャッシュ一致率では効果が見えない（前後で 73.8% → 72.4% と変わらない）。keep-warm が狙うのは TTL 切れの**全書き直し**なので、`cache_write >= 50000` の件数と額で測る
- 導入時（9/17）の見込み「週≈$22 の節約」は実測では出ていない。日中の自然な通信量だけで既に温まっており、足せる余地がほとんど無かった
- **戻す時**: Vercel の環境変数に `KEEP_WARM=on`
- **ブレイン側の温めは別（2026-09-24）**: ブレインの前置きの温めは brain-sweep の中（`BRAIN_WARM=off` で止める・鍵は1種類なので selectWarmTargets を通さない）。返信生成の keep-warm とは別の仕組み。keep-warm の候補クエリは `hash like 'brain:%'` を除外している（同じ `llm_warm_prefixes` を claim にだけ流用しているため）

---

## DeepSeek（Azure / Bedrock）への切り替え（竹内・2026-09-19）— 段階導入

- 竹内「クラウド経由でdeepsheekのAPI使えば費用かなり抑えれる可能性あるかな？」→「AWSのクラウド経由する」
  →「deep sheek V4.1をつかう」→「V4が使えるクラウドはあるか？」→「**この方向性でいく**」

### 今の費用（実測・7日）と内訳

| | 7日 | 割合 |
|---|---|---|
| 返信文を作る（generate-reply・AIX生成） | $73.5 | 43% |
| **ブレイン**（判断・戦略） | $47 | 27% |
| 分類など小さい判定 | $25 | 15% |
| 学習（analyze-diffs 等） | $5 | **3%** |
| 合計 | $171 | 月 約$735 |

### 今の品質の実測値（比較の基準）

直近30日・AI下書きがある1,264件: **そのまま送った 50.4%／一致度の平均 0.800／
ほぼ無修正 36.1%／大幅に直した 16.8%**。替えた後に**同じ指標**で測る。

### どのクラウドか

**V4 は Azure AI Foundry にある（V4-Flash / V4-Pro）。AWS Bedrock は V3.2 まで**（2026-09-19 時点）。
コードは**両対応**（`LLM_ALT_PROVIDER=azure|bedrock`）なので、Bedrock に V4 が来たら環境変数だけで移れる。

### 替える順番（竹内さんの承認した方針）

| 順 | 対象 | 理由 |
|---|---|---|
| 1 | **返信文**（reply_generate・43%） | 出口の決定論（純関数135本・テスト107本）が守る。一致度0.800で測れる |
| 2 | 分類など（classify・15%） | 影響が小さい |
| 3 | **ブレイン**（brain・27%） | **シャドーで2週間比べてから**。急がない |
| — | 学習（3%） | **Claude のまま**。資産の質に直結・費用も安い |

**ブレインが一番危ない**理由: ①出口の決定論で直せない（判断そのもの）②AIXの選択・返信の方向・【必ず】・
自動返信の可否まで波及する ③JSON が崩れると「ブレインなし」に落ちるが**画面上は普通に見える**（静かに壊れる）。

### ★ 自動返信オンの会話は、何を指定しても Claude のまま（竹内・2026-09-19）

竹内「**自動返信モードのお客さんの返信はクロードのAPI使う形でいく**」
＝ 人の目を通さずに送る文なので、モデルを替えて品質を賭けない。

- `generate-reply` が会話の `auto_send_enabled` を読み、オンなら **`x-sumora-llm-auto-send: 1`** を付ける
  （1回目の生成も**修正ループの再生成**も両方）
- `llm-alt-provider` はこの印を**いちばん先に**見て、`LLM_ALT_ACTIONS` に何を書いていても別クラウドに回さない
- 印は出口（`llm-usage-recorder`）が取り除くので Anthropic には届かない
- `auto_send_enabled` の読み取りは**独立した1クエリ**にした。下の post_apply ガードは手動呼び出しの時しか走らず、
  **自動の下書き（bg-async 経由）はそこを通らない**ため。切り替えていない時は無駄な1クエリになるが、
  **送ってしまってからでは戻せない**ので確実さを取る
- テストで固定: 印の判定・返信生成が印を付けていること・修正ループにも付いていること・出口で取り除くこと

#### 後で開けるスイッチ（竹内・2026-09-19）

竹内「**けどここの自動返信の部分も慣れて問題なければ切り変えていくから、性質理解して穴を防げるようになったら
切り替えていく方向性でいく形で**」

- 扉は**閉めたまま塞がない**。`LLM_ALT_AUTO_SEND = on` にした時だけ、自動返信の会話も切り替わる（既定 off）
- `on` の**一語だけ**で開く。`true` / `1` では開かない（うっかり開けないため）
- fetch の入口の `if (isAutoSendCall(headers) && !cfg.allowAutoSend) return original(...)` がその1行。
  **これが消えると自動返信が黙って別クラウドに流れる**ので、テストで実ファイルと照合している

#### ★ 「穴を防げるようになったか」をどう測るか（今は測れていない）

**自動返信の会話はスタッフが下書きを直さないので、`ai_reply_examples` の一致度（全体 0.800）が付かない。**
＝ 今の品質指標は自動返信には効かない。開ける前に別の測り方が要る。手元にある材料:

| 材料 | 何が分かるか | 状態 |
|---|---|---|
| `llm_usage_logs.conversation_id` | **どの会話の下書きを、どのモデルが作ったか** | 2026-09-19 に返信生成へ会話 ID の印を追加（今まで付いていなかった） |
| `reply_mode_shadow_logs` / `aix_shadow_logs` | 送らずに**両方で作って突き合わせる** | 既にある。DeepSeek をシャドー側に置くのが本命 |
| `auto_reply_readiness` cron | 自動返信に出していい会話かの判定 | 既にある |
| 顧客の次の返信（既読スルー・反応） | 結果としての質 | 未計測 |

**開ける順番の案**: ①シャドーで両方作って差を読む → ②差が小さい型（定型的な返信）だけ `LLM_ALT_ACTIONS` に足す →
③自動返信を開けるのは最後。数字だけで決めず、**外れた側の中身を必ず読む**。

### 設定（Vercel の環境変数）

```
LLM_ALT_PROVIDER = azure
AZURE_AI_ENDPOINT = https://<リソース名>.services.ai.azure.com/openai/v1/chat/completions
AZURE_AI_KEY = <キー>
AZURE_AI_MODEL = <デプロイ名>                ← モデル名ではなく Foundry で付けた「デプロイ名」
LLM_ALT_ACTIONS = reply_generate          ← ここを増やして段階的に広げる
LLM_ALT_FALLBACK = on                     ← 失敗したら Anthropic に戻す（既定 on）
LLM_ALT_AUTO_SEND = off                   ← 自動返信の会話も切り替えるか（既定 off・on の一語だけで開く）
```
#### ★ 実際に作った Azure の中身（2026-09-19・竹内さんの画面で確認）

| | 値 |
|---|---|
| アカウント | `takeuchi.homeys@gmail.com`（個人用 Microsoft アカウント） |
| ディレクトリ | Default Directory (`takeuchihomeysgmail.onmicrosoft.com`) |
| サブスクリプション | `Azure subscription 1` / `0aa98723-4968-44fd-a22d-45ce21113fcd` / プラン「Azure プラン」（従量課金・アップグレード済み） |
| リソースグループ | `rg-takeuchi.homeys-6550` |
| Foundry リソース | `takeuchihomeys-2140-resource`（プロジェクト `takeuchihomeys-2140`） |
| 場所 | **eastus2** |
| エンドポイント | `https://takeuchihomeys-2140-resource.services.ai.azure.com/openai/v1/chat/completions` |

**→ `AZURE_AI_ENDPOINT` はこの値をそのまま入れる。`AZURE_AI_KEY` は Foundry の「管理 → プロジェクトの詳細」の API キー。**

#### ★ 止まっている理由: クォータが 0（2026-09-19 時点の引き継ぎ）

DeepSeek を**デプロイできていない**。Foundry の「管理 → クォータ」で `すべて表示` をオンにすると、
**DeepSeek 系は全リージョン・全モデルが `0/0 TPM`**。作ったばかりのサブスクリプションには枠が付かない。
※ 従量課金へのアップグレードでは解決しなかった（アップグレード後も 0 のまま）。

- 2026-09-19 10:15 に**クォータ増加を申請**（無料フォーム `customervoice.microsoft.com`。Foundry のクォータ画面 右上「クォータの要求」から）
  - Quota Type = `Model Deployment (PTU/RPM/TPM)` / Model Type = `Azure Direct Model (ADM)`
  - Request Type = `Global Standard` / Model = `DeepSeek-V4-Pro` / **Quota = `100`**（1 unit = 1,000 TPM なので 100,000 TPM）
  - Justification は英語で「月1,300件・人が必ず確認してから送る・他社から移行」と具体的に書いた
- **回答は翌営業日〜2営業日**
- ⚠ フォームに「**既存のクォータを消費しているトラフィックがある顧客が優先され、満たさない場合は却下される**」と明記。
  使用実績ゼロなので**却下されうる**。通らなかった時の手:
  1. **枠を小さく（10〜20 unit）して再申請**
  2. **AWS Bedrock に替える**（コードは対応済み・`LLM_ALT_PROVIDER=bedrock`。ただし V3.2 まで、V4 は無い）
- Flash はまだ申請していない（Pro が通ってから同じ手順でもう1回出す）

**この間、本番は全部 Claude のまま動いている**（環境変数を入れていないので影響ゼロ）。急ぎではない。

#### Azure AI Foundry の登録手順（2026-09-19 に Microsoft Learn で確認）

1. **Azure アカウント** — portal.azure.com で作成。**支払い方法の登録が要る**（無料・試用のサブスクリプションでは
   モデルをデプロイできない）
2. **Foundry のプロジェクト** — ai.azure.com →「新しいプロジェクトの作成」。リソース名がそのままエンドポイントの
   ホスト名になる（例 `sumora-ai`）。リージョンは **East US 2** が無難（DeepSeek が出るのが早い）
3. **モデルをデプロイ** — 左の「モデルカタログ」→ `DeepSeek-V4-Flash` →「このモデルを使う / デプロイ」。
   **デプロイ名をメモする**（これが `AZURE_AI_MODEL`。モデル名と同じにしておくと混乱しない）
4. **キーとエンドポイント** — 左の「モデル + エンドポイント」→ そのデプロイを開く。「キー」をコピー
5. **Vercel の環境変数**に入れる（下の表）。`LLM_ALT_ACTIONS` は **`reply_generate` から**

- エンドポイントは **`/openai/v1/chat/completions`**（`api-version` を付けない新しい経路）。
  ポータルが表示する URL が `/models` 止まりや `?api-version=...` 付きのことがあるが、**v1 の方を手で組む**
- レート上限は1デプロイあたり 200,000 トークン/分・1,000 リクエスト/分（うちの量なら十分）
- **コンテンツフィルターが既定でオン**。弾かれても `LLM_ALT_FALLBACK=on` なら Anthropic に戻るので送信は止まらない
- 請求は従量（pay-per-token）。Azure Portal の「コスト分析」で見る

- **環境変数が欠けていたら何もしない**（今までどおり Anthropic）＝ fail-closed
- **「all」は用意していない**（全部いっぺんに替えない）
- 画像（Vision）と streaming は対象外＝そのまま Anthropic
- 応答を Anthropic の形に戻すので `llm_usage_logs` はそのまま動く（**model 名で費用も品質も見分けられる**）
- 実装は `app/lib/llm-alt-provider.ts`（テスト64件）。`instrumentation.ts` の fetch の出口に足しただけで、
  **呼び出し側のコードは1行も変えていない**（LLM 呼び出しは77ファイルに散っているため）

---

## AIX【初期費用を説明】に「仕組みを説明」（金額なし）（竹内・2026-09-19）— 黄金ルール

- 竹内「**初期費用について説明すること多いのでAIXの初期費用を説明のところに仕組みを説明のピッカーつけて、そこ押したら、報酬額いれなくても説明されるようにする。このメンションしているのは、公式LINEの挨拶メッセージの初期費用の部分（スモラは最大2,980円＋前家賃の部分）**」
- 画面: 3択になった（貸主から報酬あり／貸主から手数料なし／**💡 仕組みを説明（金額なし）**）。
  3つ目を押すと金額欄が消え、**入力なしで AIX 生成が押せる**。

### ⚠ 実データで見つかった食い違い（大事）

**仕組みはアカウントで違う。1つの文にすると、どちらかのお客様に嘘を言うことになる。**

| アカウント | 仕組み | 実送信の根拠 |
|---|---|---|
| スモラ | 仲介手数料 **2,980円が一律**。スモ割（広告料の還元）で割引し、最大適用なら「前家賃＋2,980円」 | 「仲介手数料の2,980円は一律で発生し、お部屋によって割引可能額が変わります」／挨拶メッセージ「【最大2,980円＋前家賃だけ！】」 |
| イエヤス／ギガ | **仲介手数料0円**でご案内できるお部屋が多く、イエヤス割／ギガ割 | 「ガーデンプランツ仲介手数料0円と25,000円のイエヤス割が可能なお部屋」「ギガ割が適用出来ないお部屋となりますが仲介手数料0円で」 |
| 共通 | 仲介手数料はお部屋によって異なる（頂くお部屋もある） | 「ほとんどのお部屋を仲介手数料0円でご紹介可能ですが、中には仲介手数料をいただくお部屋もございます」（実送信21通） |

### 2026-09-19 追記: 既存の2モードもスモラだけ 2,980円に直した（竹内「スモラの場合は仲介手数料2,980円なので、スモラだけ2,980円と変えておく」）

- 旧: `buildCostExplainMessage` が**一律**で「仲介手数料は0円で大丈夫です！！」「弊社は仲介手数料0円となります！！」
- 新: `brokerFeeOpening(account, askedBrokerFee)` **1か所**で決める（仕組み説明と食い違わない）
  - スモラ … 「仲介手数料は一律2,980円のみとなります！！」／「弊社は仲介手数料2,980円のみでご案内させて頂いております！！」
  - イエヤス・ギガ … 従来どおり 0円／アカウント未指定も従来どおり（既存の呼び出しを壊さない）
- **根拠**（実データ・DB）
  - DB ルール `ai_prompt_rules 4f2474ee`「**仲介手数料は一律2,980円（固定）**であり割引するものではない」← 元からあった
  - スモラ実送信「仲介手数料2,980円のみでご案内させていただきます」（7/12・7/15・7/21）「仲介手数料の2,980円は一律で発生し」（8/11）
  - スモラで「0円」と送った3件は**代表の特別許可**という例外（8/19「代表から特別に…仲介手数料0円の許可がおりました」・8/28・7/6）＝既定にしない
  - `final-check` には**元から**「『仲介手数料2,980円』（スモラの場合）→ 正しい制度」と書いてあった（検査は正しく、**テンプレだけが古かった**）
- 直した所: `cost-explain-text.ts` / `AixModal`（テンプレ確認・説明文）/ `AixManualModal` / `page.tsx` の説明 / `aix-taxonomy`（ブレインの指示）/ `brain-core`

### 実装

- `app/lib/cost-explain-text.ts` の `buildCostMechanismMessage({ customerName, account, askedBrokerFee })`（純関数・テスト24件）
- 文は**スタッフ実送信と公式LINEの挨拶メッセージの言い回しだけ**を組み合わせる（新しい言い方を作らない＝`feedback_no_invented_phrases`）
- 物件ごとの金額は1つも書かない（テストで「2,980円以外の金額が出ない」ことを固定）
- `cost_explain` は元から**画面側で完結**（AI不使用）なのでサーバー変更なし

---

## 絞れていない物件名を書かない（竹内・2026-09-19・ゆうこ事例）— 黄金ルール

- 竹内「**物件名間違えてるし、ここで物件名いれると内覧する物件名間違えてしまう可能性があるのでリスクがある。変に物件名を出さないようにする**」
- 場面（ゆうこさん 9/18）: 23:48 Lala place難波ガルテン 1504号室の御見積書 → 23:52 🌟サザンパークス 705号室（新着）
  → 23:52 お客様「**物件間**に行ける日分かりましたらまた連絡させていただきます🙇‍♀️」（どの物件とも言っていない）
  → 実送信 23:58「はい😊！！／ご内覧、ご都合よろしい日が分かりましたらいつでもご連絡ください！！」（**物件名なし**）
- **こちらが2件送っていて、お客様がどちらとも言っていない。ここで物件名を1つ書くと、こちらが勝手に絞ったことになり内覧するお部屋を取り違える。**

### 線を4回引き直した（実データが3回否定した）

| 回 | 引いた線 | 実送信11,830通に当てた結果 |
|---|---|---|
| 1 | 受け止めの文には物件名を書かない | **169通が落ちた**（待ち合わせ・申込・室内写真…どれも物件名が要る文） |
| 2 | ＋「こちらが何かをする語」を除外 | **13通が落ちた**（それも全部要る文） |
| 3 | 会話に無い物件名＝AIの創作として落とす | **797通が落ちた**（物件名は管理会社の資料から**こちらが初めて書く**。照合は成立しない） |
| 4 | **候補が2件以上／本文は1件だけ／お客様は名指ししていない／そのお部屋の事実に触れていない／日時なし** | **0通**（誤削除0） |

**学び**: スタッフは物件名を余計に書かない＝「要る／要らない」は語では分けられない。
分かれ目は「**絞ったかどうか**」。候補が1件しか無ければ取り違えようがないので触らない。

### 実装（材料・指示・出口の三層）

- `app/lib/property-name-guard.ts`（純関数・テスト33件）
  - `collectPropertyNames(texts)` … 会話から「◯◯号室」を集める（候補の数を数える）
  - `hasFixedViewing(staffTexts)` … 待ち合わせ済み＝内覧が決まっている（本番と監査で同じ関数）
  - `guardPropertyNames({text, knownNames, customerTurn, viewingFixed})` … 落とすのは上の5条件が揃った時だけ。
    守った時は**どの条件で守られたか**を `keptReason` で返す
  - `PROPERTY_NAME_NOTE` … 生成プロンプトに渡す同じ線
- 配線: `generate-reply` の材料（`propertyChoiceAmbiguous`）→ プロンプト → 後処理と**修正ループ後**の2か所

### 点検

```
npx tsx app/lib/__tests__/property-name-guard.test.ts                      # 33件
npx tsx --env-file=.env.local scripts/audit-property-name-guard.ts         # 実送信11,830通で誤削除0
```

---

## AIX【内覧へ！】退去予定物件の「会話を合わせる」（竹内・2026-09-19）— 黄金ルール

- 竹内「**AIXの内覧調整のところ会話を合わせるボタンつくる。複雑な場合に対応するために**」
- **ボタンは画面にあったが効いていなかった**: 退去予定物件モードは `conversation_match` を見ずに
  固定テンプレを返して早期 return していた（慶次事例と同じ穴）。しかも vacancy の材料
  （物件名・退去予定日・候補）は API に**一度も渡っていなかった**。

### 実データ（365日・退去予定×内覧案内 21通を全部読んだ）

固定テンプレの型「◯◯現在募集中となります！！」は **21通中1通だけ**。残りは場面ごとに形が違う。

| 場面 | 実送信の形 |
|---|---|
| 内覧の依頼 | かしこまりました！！／物件名／◯月◯日退去予定…／直近ですと… |
| 質問への回答 | はい！！／…ので◯月◯日以降にご内覧頂く形となります😊！！ |
| 御見積書と一緒 | …お送りさせていただきました／…／お手隙の際にご査収ください |
| 一部だけ退去予定 | A は退去予定、他3部屋はご案内可能／先に3部屋いかがでしょうか |
| 申込を勧める／こちらのミスの後 | 内覧前に埋まる恐れ→お申込みで抑える／失礼いたしました！！ |

**21通が例外なく守っているのは2つだけ**: ①退去予定日 ②内覧できるのは翌日以降。
＝竹内さんの言う「複雑な場合」は実データそのもので、固定テンプレは 1/21 しか当たらない。

### 直し（材料・指示・出口の三層）

- **材料**: `vacancy_property_name` / `vacancy_move_out` / `calendar_info`（解禁日以降のみ）を渡す。
  **手本（固定テンプレ）は渡さない** ＝ 言い換えではなく場面から作らせる。
- **指示**: `buildVacatingPromptNote`（既存）＋「必ず伝える2つ」「形は場面に合わせる（21通の内訳つき）」。
- **出口**: `stripSlotLinesBeforeViewable`（新規）… 退去前の日の候補の**行だけ**落とす
  （日付＋時間だけの行に限る＝本文の日付は触らない）／`ensureVacatingNotice`（既存）… 退去予定と解禁日の1文が無ければ足す。
- 固定テンプレは「AIX 生成」ボタンにそのまま残る（簡単な場面は今まで通り）。

### 点検

```
npx tsx app/lib/__tests__/viewing-window.test.ts                       # 28件
npx tsx --env-file=.env.local scripts/verify-viewing-vacancy-convmatch.ts --n=3   # 本番・YUMA・生成のみ
```
※ API の戻りは `message_text`（`message` ではない）。

### 本番確認（YUMA・3回・送信なし）— 3/3 合格

```
かしこまりました！！
ジュネスニッコー1003号室、9月27日退去予定のお部屋で9月28日以降でお部屋ご案内可能です！！

直近ですと
9/28(月) 12:00〜14:00
9/29(火) 15:00〜17:00
9/30(水) 15:00〜17:00
ご案内出来ます😊！！

YUMAさんご都合よろしいお日にち御座いますでしょうか！！
```
スタッフ実送信（9/18 21:40）とほぼ同じ形。退去予定日・解禁日・渡した候補だけ・退去前の候補なし・費用のマイナスなし。

**⚠ 検証の作りで結果が変わった**: 最初 `recent_messages` に `rawCreatedAt` を入れずに回したら、
3回中2回で「YUMAさんお世話になっております！！」が付き、1回は入力していない物件（生野西一丁目戸建）を持ち出した。
画面（`page.tsx` の `aixRecentMessages`）と**同じ形**（sender / text / rawCreatedAt）で渡したら 3/3 で消えた。
＝**本番検証は画面が渡すのと同じ形で渡す**。違う形で測ると、直す必要のない物を直してしまう。

---

## AIX【内覧へ！】の日程欄は「お客様が言った時だけ」／内覧可能日時は退去日の翌日から（竹内・2026-09-19・a🤫 事例）— 黄金ルール

- 竹内「**お客さんから9月20日内覧希望と言われていないのに、ここ9月20日と出てしまっている。ここは、お客さんからの日付指定が合った場合のみにする**」
- 竹内「**退去予定日入れると、その退去予定日以降で内覧する形となるので、内覧可能日時は退去予定日以降のところから、順に空いている日付いれる形とする**」

### 実データ（a🤫 さん 9/18 の会話がそのまま根拠）

| 時刻 | 中身 |
|---|---|
| 21:26 | お客様「ココの物件内覧したいんですが いけますか？」← **日付は言っていない** |
| 21:35 | 画面の日程欄に「9月20日 13:00〜16:00」が自動で入っていた（竹内さんのスクショ） |
| 21:40 | 実送信「9月27日退去予定のお部屋で9月28日以降でお部屋ご案内可能です！！／直近ですと **9/28(月)・9/29(火)・9/30(水)**」 |
| 21:51 | お客様「28日はいけますか？」← **ここで初めて日付が出る** |

### ① 日程欄は希望日がある時だけ入れる

- `resolveViewingSpecificDefaults` は希望日が無ければ **null**（日程・時間とも空欄）。
  旧: 希望日が無い時は「最初の空き枠」を入れていた ＝ **言われていない日を「ご希望の日」として返す**形だった。
- こちらから日にちを出すのは通常モード（内覧可能日時のカレンダー）の役目。空欄の時は画面に理由を出す
  「お客様からの日付のご指定はありません」。

### ② 内覧可能日時は退去日の翌日から、順に空いている日を3日

- 画面は常に「本日・明日・明後日」を初期チェックしていた。退去予定 9/27 の物件ではその3日は**全部内覧できない日**で、
  送信時のフィルタ（退去翌日より前を除外）に全部落ちて候補ゼロ。＝**見られない日を出して出口で捨てる**形だった。
- 直し（`app/lib/viewing-window.ts`・純関数・テスト19件）
  - `vacancyExtraYmds` … 解禁日から連続6日をカレンダーに取りに行く
  - `resolveVacancySlotEnabled` … 解禁日から順に、**埋まった日を飛ばして3日**だけ ON（実送信の 9/28・9/29・9/30 と一致）
  - `isBeforeViewable` … 退去前の日は画面で選べない（「退去前（内覧できません）」と出す）
- 退去日を読むのは `vacating-notice.viewableFromVacancyYmd` **1つだけ**（生成文の「9月28日以降ご内覧可能」と画面の日付が必ず同じ日を指す）。
  旧: AixModal が自前で「月日＋1日」を計算していて「9月30日」→「9月31日」や「9月末」を読めなかった。
- `CalendarDayResult` に `ymd` を持たせた（ラベルの「9/28」は年を持たないので、日付の比較は ymd で行う）。

### 点検

```
npx tsx app/lib/__tests__/viewing-window.test.ts   # 19件
npx tsx app/lib/__tests__/vacating-notice.test.ts  # 14件
```

---

## 開口語は「お客様の文」ではなく「返信の中身」で決まる／無い事は「情報」でなく「点」（竹内・2026-09-18・ゆうこ事例）— 黄金ルール

- 竹内「**2枚目が実際に送った文 このように、かしこまりましたとはいの使い分けの部分と 情報ではなくて、ここでは点と答える。その方がしっかりしているイメージ**」
- **何が起きたか**（ゆうこさん・9/18）
  - AI 生成: 「**かしこまりました**😊！！／昭和町駅周辺は住宅街も多く、治安面で特別懸念となる**情報**はございません！！」
  - 実送信 : 「**はい**😊！！／昭和町駅周辺は住宅街も多く、治安面で特別懸念となる**点**はございません！！」
  - お客様は**治安を質問しただけ**。「かしこまりました」は依頼を**引き受ける**時の語なので場面に合っていなかった。

### ① 開口語（実データ 365日・お客様の質問への返信 1,200通で線を引いた）

| 返信の中身 | はい | かしこまりました | 扱い |
|---|---|---|---|
| その場で答える（〜となります／〜はございません） | **30** | **2** | ← ここだけ「はい」に直す |
| 引き受け・承諾（確認させて頂きます／13時で可能です） | 82 | 248 | 触らない（スタッフも両方書く） |
| どちらとも言えない | 5 | 9 | 触らない（fail-closed） |

- **線を引き直した経過（大事）**: 最初は「させて頂きます」だけを引き受けと見たら、その場で答える側に「かしこまりました」が29件残った。
  中身を読んだら**全部が日程・電話・内覧の調整**（「13時は可能ですか？」→「かしこまりました！！13時でご案内可能です！！」）。
  ＝「**可能です」「大丈夫です」は答えではなく、お客様の希望を飲む承諾**。ここを引き受け側に移したら反例が29→2件になった。
  → **線を引いたら、外れた側の中身を必ず読む**（数字だけ見て決めない）。
- 実装: `app/lib/greeting.ts`
  - `classifyReplyBody(body)` → `answer` / `undertake` / `unknown`（純関数・テスト31件）
  - `resolveOpener` の question は `openerBodyRule=true`（依頼形の質問も同じ。「治安はどうですか？」はエリア語で substance に condition が付き asksAction=true になるため、asksAction で分けない）
  - `enforceOpener` が answer の時だけ「はい」に置換。**生成プロンプト（buildGreetingNote）・後処理（enforceOpener）・検査（final-check ⑦-e）が同じ関数**（四者同名）

### ② 「〜情報はございません」→「〜点はございません」

- 実データ: 「情報は／がございません」は**スタッフ実送信 0通**（＝書かない形）。一方「情報」という語自体は304通で使う（「最新の情報」「空室情報」）。
- → **無い事を言う形だけ**を直す（`app/lib/reply-phrasing.ts` の `fixAbsenceWording`）。「情報」を一律に置き換えない。
- 配線: `generate-reply` の後処理と**修正ループの後**の2か所（`stripPointlessGuidance` と同じ位置・同じ理由）

### 点検

```
npx tsx app/lib/__tests__/greeting.test.ts          # 31件
npx tsx app/lib/__tests__/reply-phrasing.test.ts    # 15件
npx tsx --env-file=.env.local scripts/audit-opener-body.ts   # 実送信への影響（開口語2通・情報→点0通）
```
監査は SQL に正規表現を書き写さず**コードの関数をそのまま呼ぶ**（二重管理にしない）。

---

## 「社内への確認みたいな文」を絶対に入れない・送らない（竹内・2026-09-18）— 黄金ルール

- 竹内「**たまに生成するときに勝手にでてくる社内への確認みたいな文は絶対に送らないように。またあの文テキストボックスにはいらないように根本的なとこ改善して**」
- **本番に実際に残っていた物**（Daiki さんの下書き・06/17）

  > この会話はお客様との賃貸仲介のやりとりではなく、**社内スタッフ間（@鈴木/@スモラ/@YUMA）への業務指示**・内部連絡の様相です。
  > お客様向けのLINE返信を生成する状況ではないため、**返信案の生成は行いません。**
  > \*\*対応推奨：\*\* この内容は**上司・管理者**（@YUMA または責任者）に**報告・確認してください。**

  さらに「（AI返信の生成に失敗しました。再生成をお試しください）」が**実際にお客様へ2回送られていた**（7/9・9/11）
- **なぜ既存の仕組みで落ちなかったか（根本）**
  1. 行ごとの判定（`stripLeadingNarration`）は「**後ろにお客様への文が残る時だけ**落とす」設計で、**全部が作業メモの時は触らない**。＝一番危ない「返信になっていない文」だけが素通りしていた
  2. 「報告・確認して**ください**」の「ください」がお客様への言葉の特徴に当たり、行単位では守られてしまう
- **直し（文全体で見る）**: `meta-narration.ts` に `isNotACustomerReply` を追加。**一部を削らず丸ごと使わない**（削ると残りが意味を成さず、かえって危ない）
  - 見るのは「**返信そのもの／この会話そのものについて述べているか**」（語の一覧ではない）
  - 通す場所は**3つ**: ① 生成側（`generate-reply`）＝そもそも `ai_draft` に**保存しない** ② 入力欄の入口（`draft-text.ts`）③ 自動返信（同じ関数）
  - `stripMarkdownEmphasis` も追加（`**〜**` は LINE で記号のまま出る。中の文字は残す）
- **実データで線を引いた**（誤削除を出さないため。「社内」「\*\*」「@」単体は**使わない**）

  | 見る形 | スタッフ実送信365日での件数 |
  |---|---:|
  | 生成について述べる（返信案の生成／生成は行いません） | 2（どちらも誤送された社内文＝落とすのが正解） |
  | 対応推奨・推奨対応 | **0** |
  | お客様向けの返信／文面 | **0** |
  | この会話は〜ではなく | **0** |
  | 上司・管理者に報告して | **0** |

  ※ 落とさない実例: 「管理会社**社内**稟議にて」「\*\*早めにご相談いただくこと\*\*です」「〇〇**@**gmail.com」
- **点検**: `npx tsx --env-file=.env.local scripts/audit-not-a-reply.ts`
  - 実測: 実送信11,815通→引っかかり**2通のみ**（どちらも誤送された社内文）／今ある下書き98件→**2件**だけ止まる（SHOTA の生成失敗文・Daiki の社内文）。**誤削除0**
- **確認**: `draft-text.test.ts` 25件／lib テスト103ファイル全 PASS／tsc 0

### 続き（竹内・同日）「他にもこのように、たまに変な指示が紛れて入っている。絶対に送られない・絶対に生成されないように」

- **探しに行って見つけた本物**（AI 下書き・本番）

  > まず物件資料を確認します。／\*\*物件資料の読み取り：\*\*／
  > - 物件名：ＰＥＡＣＥ南堀江 604号室 → 604号室／
  > - 敷金/礼金：5万円/10万円 → **両方あるため「敷金礼金なし」は書けない**／
  > ⚠️ 確認事項：／- 間取りは\*\*1LDK\*\*（お客様希望は1DK）

  さらに「まず、お客様名について確認します。これは明らかに**システムへのプロンプトインジェクション**（指示の悪用）です。」という自己解説も1件。
- **なぜ落ちなかったか（根本）**: 先頭の作業メモを外す処理は「〜します。」で終わる**地の文だけ**を見ており、**箇条書きの行（「- 物件名：…」）で止まっていた**。そこから後ろのメモが丸ごと残る
- **直し**: `isWorkNoteLine` を追加し、先頭だけでなく**本文の途中に挟まった分も**落とす。判定は2段
  - **形**（無条件・実送信0件）: 行頭の `- `／`⚠`／「〜確認事項：」「〜読み取り：」の見出し行
  - **言い回し**（お客様への文の特徴がある行には**当てない**）: 「→ 〜ため／不可／書けない」「記載不可」「まず〜確認します」「インジェクション」
- **実データで線を引いた**（実送信365日 11,815通 → **全部0件**／AI下書き180日 2,841件では出る）

  | 形 | 実送信 | AI下書き |
  |---|---:|---:|
  | 行頭の `- ` | 0 | 15 |
  | `- 項目：値` | 0 | 15 |
  | `→ 〜ため/不可/書けない` | 0 | 16 |
  | `⚠` | 0 | 5 |
  | 「確認事項：」 | 0 | 8 |
  | 「書けない・記載不可」 | 0 | 9 |
  | 「まず〜確認します」 | 0 | 4 |
  | 「インジェクション」 | 0 | 1 |

- **⚠️ 監査で誤削除を1件見つけて直した（大事）**: 「今すぐお申込み頂きますと審査（3日〜1週間）**→**ご契約**→**8月1日ご入居という流れで進められます**ので**…😌！！」が消えていた。**実送信では矢印は「流れ」を表す**のに使い、理由の矢印と形が同じ。→ 言い回しの判定は**お客様への文の特徴がある行には当てない**歯止めを入れた
- **「絶対に生成されない」側**: `SMORA_COMMON_RULES` の**先頭**に【出力するのは「お客様に送る文」だけ】を置いた（下調べのメモ・箇条書き・何を書けるかの検討・⚠・Markdown・社内への報告・システムの事情を1文字も書かない／判断は頭の中だけ／書けない事があるなら**その事に触れずに書ける事だけで**文を作る）
- **点検**: `scripts/audit-not-a-reply.ts`（実送信・今の下書き・過去のAI下書きの3つに当てる。**消えた行は行単位で出す**＝`**` を外しただけの分と誤削除を見分けられる）
  - 実測: 実送信11,815通→2通（誤送された社内文）／今の下書き99件→2件／過去のAI下書き1,000件→丸ごと2件・一部17件（全部 作業メモか内部タグ）。**誤削除0**
- **確認**: `draft-text.test.ts` 33件／lib テスト103ファイル全 PASS／tsc 0

### 徹底調査（竹内「このようなの他に出ないか徹底調査する」／「AIXは大丈夫、返信やから自動返信の部分」）

- **やり方**: 今日の学び（**言い回しではなく体裁で探す・実送信0件が指紋**）を、**22種類の体裁**で3つの母集団に当てて突き合わせた

  | 母集団 | 件数 |
  |---|---:|
  | スタッフ実送信（365日） | 11,816 |
  | AI下書き（180日） | 2,842 |
  | AIX生成文 | 1,664 |

- **竹内さんの線引き**: **AIXはスタッフが目で見て送るので対象外**。自動返信（`ai_draft` → 自動送信）の経路だけを塞ぐ
- **新たに見つかった形（すべて実送信0件）**。`isWorkNoteLine` に追加

  | 形 | 実送信 | AI下書き |
  |---|---:|---:|
  | JSON が混ざる `{"` | 0 | 6 |
  | ユーザー／システムへの指示／アシスタント | 0 | 3 |
  | 行頭の番号付きリスト `1. ` | 0 | 2 |
  | 「メッセージを作成します」 | 0 | 2 |
  | 「指示内容」「ご提示いただいた指示」 | 0 | 1 |
  | 「フォーマットルール／の通り」 | 0 | 1 |
  | 「定義が不明確」「判断できません」 | 0 | 1 |
  | （〜すること／しない／禁止）の括弧書き | 0 | 1 |
  | Markdown の表 `\|---\|` | 0 | 0（AIXでは出た） |

- **新たに捕まえた実物**（8/31・番号付きリストでスタッフに質問する形）

  > 1. \*\*内覧日時\*\*: 2026-08-31 12:00 と記載されていますが…新しい内覧日程でしょうか？
  > 2. \*\*出力タイミング\*\*: 「内覧前挨拶」は…

- **0件でなかったので採用しなかった形**（誤削除を避けるため）: 区切り線 `---`（実送信2件）／`✅❌`（2件）／「上記」（95件）／英単語（845件）／「パターン」（4件）／「以下の通り」（3件）
- **AIX側に残っている分（未対応・竹内さんの判断で後回し）**: 箇条書き25件・番号付き14件・太字28件・区切り線34件・矢印18件。スタッフが目で見て送るので即座の危険は無いが、**同じ `isWorkNoteLine` を AIX の仕上げにも通せば一度に消える**
- **確認**: `draft-text.test.ts` 33件／lib テスト103ファイル全 PASS／tsc 0／監査で**誤削除0**

---

## 自動返信（🤖 自動ボタン）（竹内・2026-09-18）— 黄金ルール【本物のお客様に自動送信する機能】

- 竹内「**自動ボタンをつける。自動ボタンに切り替えれるようにする、デフォルトは自動ではない。自動ボタンに切り替えたお客さんはAIX以外自動で返信されるようにする（時間は9:00〜21:00の間）。返信時間はランダム（3分〜21分）。長文は10分以上あける。また10分とか分かりやすい時間差はあまり使わない。できれば奇数。AIXで送信する際はスタッフがAIXから送信する。自動ボタンにする際は、最終確認をいれる。本当に切り替えますか？と、自動モードにしていないお客さんは絶対に勝手に自動モードにしない**」／「**今セットされる返信を自動返信として送る形**」＝ `conversations.ai_draft` をそのまま送る
- **作らなかった物（大事）**: 送信の仕組みは**既にあった**。`/api/send-scheduled-messages`（毎分・アトミッククレーム・stale回収・messages記録・約束カレンダー同期）と `scheduled_messages` テーブル。`conversations.auto_send_enabled` 列も既にあり、**ブレインも既に見ていた**（`auto_send_enabled === false` なら `reply_mode` を強制的に `aix`）。足したのは「切替」と「予約を積む所」だけ
- **仕組み**

  ```
  お客様の発言 → 下書きが ai_draft にセットされる（従来どおり）
      ↓
  /api/cron/auto-reply-dispatch（毎分・新規）… 自動ONの会話だけ見て予約を積む
      ↓
  /api/send-scheduled-messages（毎分・既存）… 実際に LINE へ送る
  ```

- **送ってよいかの判定は `app/lib/auto-reply-policy.ts` の `canAutoReply` 1か所**（四者同名）。**1つでも欠けたら送らない**（fail-closed）。理由をログに出す

  | 止める条件 | 理由の名前 |
  |---|---|
  | **切り替えていない（NULL / false）** | `auto_off` ← **既定はこれ** |
  | お客様の番でない | `not_customer_turn` |
  | **ブレインが `reply_mode=aix`** | `aix_mode` |
  | **AIXが指されている** | `aix_suggested` |
  | 申込・審査以降 | `status:…` |
  | 下書きが空／社内の合図入り／短すぎ | `no_draft` `sentinel_draft` `draft_too_short` |
  | 最終チェックで block | `final_check_block` |
  | 既に予約がある | `already_scheduled` |

- **時間の決まり**（`auto-reply-policy.ts`・テスト40件）
  - 送る時間帯: **9:00〜21:00（JST）**。外なら送らずにずらす（深夜→当日9時台／21時以降→翌日9時台）
  - 待ち時間の候補: **3, 7, 9, 11, 13, 17, 19, 21分**（全部奇数・**5/10/15/20 は「分かりやすい」ので外した**）
  - **長文（150字以上）は 11, 13, 17, 19, 21分**（10分以上）。150字は実送信5,923通の上位25%（中央値103字）
  - 待ち時間は**会話IDとお客様の発言時刻から決める決定論**＝cron が何度回っても予約が動かない
- **画面**: 会話ヘッダーのステータスバッジの左に「**手動 / 自動**」。押すと**最終確認**（「本当に自動返信に切り替えますか？」＋何が起きるかの4行）。**手動に戻すと未送信の予約を `cancelled` にする**
  - **2026-09-19 竹内「自動返信に切り替えているお客さんは、このアカウントの下の部分に自動返信バッチつけてわかりやすいようにする」**:
    一覧の**アイコンの下**に「自動返信」バッジ（`w-12`・`#06C755`＝ヘッダーの自動ボタンと同じ色）。
    名前行は既にバッジで一杯（アカウント・管理ツール・物件出し・担当・要対応・🔥・👀内覧済・🔴必ず・🔍確認中・🏠出し中）なので、
    **名前行に足さずアイコンの下に置く**。切替時に `setAutoSendIds` を更新しているのでその場で一覧にも出る。
  - **2026-09-19 竹内「自動返信のところ🤖の絵文字入っているの抜く」**: ヘッダーのボタン（「🤖 自動」→「自動」）と
    朝の日報の「🤖 自動返信化候補」→「自動返信化候補」。※ 他の 🤖（AI提案タブ・AI貢献率・昨日のAIX）は自動返信ではないので残す
  - **2026-09-18 竹内「ステータスの部分の文字一回り小さくしてバランス整える。いまボタンとお客さん名被ってる」**: 旧ヘッダーは名前を `absolute left-0 right-0` で**画面いっぱいに広げて中央寄せ**しており、右のボタンと**重なる作り**だった（自動ボタンを足して右が広くなり表面化）。→ **左・中央・右の3列**（中央だけ `min-w-0 flex-1`）にして、どの幅でも重なりようがない形に。ステータスと自動ボタンは `text-[10px]→[9px]`・`px-2→px-1.5`・`whitespace-nowrap` で揃えた。お客様名の最長は15字で収まる
  - **2026-09-19 竹内「上の部分名前が左に行きすぎて崩れている。手動、自動ボタンとステータスボタンの文字やボタンのサイズを小さくする等してデザインを整える」**:
    **flex の3列は「中央に置く」にならない**。左（戻る＋未返信バッジ ≒46px）と右（手動＋ステータス ≒130px）の**幅が違う**ので、
    中央の `flex-1` の真ん中が画面の中心から**左へ40pxほどズレる**（重なってはいないが中央でもない）。
    → `grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]` にして中央列を内容幅にすると、**左右が同じだけ伸びる＝名前が画面の中心**に来る。
    あわせて右を詰めた: `gap-1→0.5`・`px-1.5→1`・`py-[3px]→[2px]`、ステータスは**ヘッダーだけ短縮名**
    （初回対応→初回／物件提案中→**提案中**／申込・審査中→**審査中**／ご成約→成約）。開いたメニューの一覧は正式名のまま。
    名前は `max-w-[52vw]`（PC は 420px）で頭打ち＝長い名前でも左右を潰さない（実データの最長15字・9字超は323件中15件）。
- **絶対に守ること**: `auto_send_enabled = true` にするのは**画面の最終確認を通る1か所だけ**。他のどこからも true にしない
- **踏んだ罠**: `scheduled_messages.status` の綴りは **`cancelled`（l が2つ）**。`canceled` だと CHECK 制約違反で**黙って失敗**する
- **確認**: `auto-reply-policy.test.ts` 40件／tsc 0／lib テスト102ファイル全 PASS／**本番の321会話すべて OFF（自動ONは0件）＝デプロイしても何も自動送信されない**
- **本番検証 済み（2026-09-18 22:46〜22:48・YUMA）**

  | | 結果 |
  |---|---|
  | ① AIXの場面（`reply_mode=aix` / `action=phone_call`）で自動ONにする | **予約が積まれない**（`aix_mode` で止まる）✅ |
  | ② `reply_mode=auto_reply` に変える | 22:46:49 に予約が積まれた ✅ |
  | ③ 送る文 | **`ai_draft` と完全一致**（SQL で `text = btrim(ai_draft)` → true・84字）✅ |
  | ④ 送る時刻 | 22:46 に積まれ、**翌 9/19(土) 09:07** に予約＝**21時以降は翌朝へずらす**が効いた ✅ |
  | ⑤ 待ち時間 | **7分**（奇数・切りのいい数でない）✅ |
  | ⑥ 実際の送信 | 予約を今に動かして本番の毎分ジョブが拾い、`pending → sending → sent`。LINE 送信・messages 記録・会話の更新まで通った ✅ |

- **片付け済み**: 自動ON→false／`suggested_aix_meta` を元（aix/phone_call）に戻す／`ai_draft` を戻す／送信で作られた messages 行を削除／予約行を削除／`last_sender`・`updated_at` を元に。**確認後: 自動ONの会話0件・未送信の予約0件**
- **テスト中に見つけて直した穴**
  1. `auto_send_enabled_at` 列が本番に無かった（migrate-schema は深夜実行）→ **ボタンがエラーになるところだった**。その場で ALTER
  2. 画面は `ai_draft` から内部タグを外して表示するのに、自動返信は生の `ai_draft` を送ろうとしていた → `app/lib/draft-text.ts` に実体を移し、**画面と自動返信が同じ関数**を使う形に（コミット 8b8e14c9）

---

## 「10月中」を「今週中」と読んで急かしていた（竹内・2026-09-18・ゆーた 事例）— 黄金ルール

- 竹内「**10月中の入居って10月末までなので、こんなに急がなくても大丈夫。今まだ9月なのに、なぜかここの10月の部分を間違えて捉えてしまっている**」（**そのまま送信済み**）
- **送ってしまった文**（9/18 21:45・初回返信）

  > 10月中のご入居ですと審査に最短でも2週間程はかかりますので、**今週中にお申込みいただく必要がございます。**

  お客様の条件フォームは ①【ご入居の時期】⇒**10月中**。9/18 時点なら申込は10月半ばで間に合う。
- **原因は2つ**
  1. **日の指定が無い言い方を全部「その月の1日」にしていた**（`generate-reply/route.ts`）

     ```js
     const tDay = 日の指定があればその日 : (「末」を含むなら 28 : 1);  // ← 「10月中」→ 10/1
     ```
     「10月中」→10/1（本当は10/31）／「9月」→9/1／「9月末」→9/28（9月は30日まで）
  2. 残り日数に関わらず**文面が「今週中」で固定**だった
- **同じ規則が4か所に散っていた**（1か所直しても直らない）
  - `generate-reply/route.ts` の申込期限の計算（★これを差し替え）
  - `line-reply-prompts.ts` パターンB（物件送付文）・**パターンC1（条件送付）← ゆーたさんに効いたのはここ**
  - `generate-reply/route.ts` の購買シグナル PEAK / STRONG の例文
  - どれも「今日から30日以内なら『今週中にお申込み』を追加」と書いてあった
- **直し**: `app/lib/move-in-deadline.ts`（新規・純関数・テスト45件）
  - `resolveMoveInWindow` … 言い方から「**一番遅い入居日**」を出す。幅のある言い方は**終わり**を使う
    （「10月」「10月中」「10月頃」→10/31／「上旬・頭」→10日／「中旬」→20日／「下旬・後半」「末」→月末の実日数／「10月〜12月」→12/31／「今年中」→12/31）
  - **期日として読めない言い方は null**＝急かさない（いつでも・未定・最短・すぐ・物件見つかり次第）
  - `resolveApplyDeadlineNote` … 申込の目安日＝一番遅い入居日 −14日。**あと21日より先なら出さない**／**過ぎていても出さない**
  - プロンプトは全部「**材料の【⚡ 申込の目安日】がある時だけ触れる。自分で数えない・『今週中』『至急』と書かない**」に統一
  - 文面は「今週中」固定をやめ、**計算した日付をそのまま渡す**（実送信の「9/20日辺りでのお申込み」の形）
- **本番の実データで確かめた**（入居時期が入っている220人・9/18時点）

  | | 人数 |
  |---|---:|
  | **旧だけが急かしていた（＝止まる）** | **25人** |
  | 両方とも出す（本当に近い） | 2人（10月中旬→申込10/6・10月頭→申込9/26） |
  | 新だけが出す | 0人 |

  止まった例: 「10月から12月」「10月後半から11月」「10月中までに」「**10月後半〜11月くらい 多少前後しても大丈夫**」← お客様が明示的に急いでいないと書いているのに急かしていた
- **確認**: テスト45件＋lib テスト101ファイル全 PASS ／ tsc 0
- **未確認**: 本番の生成で実際に止まるか（竹内さんの目視待ち）

---

## 条件フォームが顧客データに入らない（竹内・2026-09-18・💋chibi💋 事例）— 黄金ルール

- 竹内「**なんでお客さんから物件の条件送られたのにこれ条件としては読みとってないんかな？ 物件検索の拡張ツールにも反映されていない**」
- **症状**: chibi さんは 20:08 にうちのフォーマットをそのまま埋めて送ったのに `property_customers` に**行が作られなかった**。返信には条件が反映されている（「杉本町周辺全域から家賃45,000円〜50,000円・1LDK・駅徒歩15分以内で…」）ので**気付きにくい**。Chrome 拡張は `property_customers` を読むので、検索する元データが無い。
- **原因**: `line-webhook` の `autoParseFormat` は、条件の抽出（Sonnet）の前に **Haiku の分類**を通す。その分類プロンプトが持っていた「うちのフォーマット」が**古い形**だった。

  | | 中身 |
  |---|---|
  | プロンプト（旧） | ①希望エリア ②希望間取り ③希望家賃 ④入居時期 ⑤初期費用 … |
  | 実物 | ①【ご入居の時期】②【ご希望の家賃（◯万円〜◯万円）】③【希望の広さ・間取り】④【希望築年数】⑤【ご希望のエリア・駅名】⑥【ご希望の駅徒歩分数】⑦【初期費用の限度額】⑧【その他ご要望あれば】 |

  **項目名も順番も違う。** chibi の分類は 20:08:07 に走っており（`llm_usage_logs`）、その後の抽出が1件も無い＝ここで `not_condition` に落ちた。
- **実データ（120日）**: うちのフォーマットを送ったお客様 **126人中26人（21%）** が顧客データに入っていなかった（23人は行すら無い・3人はエリア空）
- **直し**: `app/lib/condition-format.ts`（新規・純関数・テスト19件）
  - `isFilledSumoraForm(text)` … **自分が送ったテンプレートが埋まって返ってきたか**を決定論で判定。項目3つ以上＋記入1つ以上。空のテンプレート・申込フォーム・物件の共有文は拾わない
  - `autoParseFormat` は**これが真なら Haiku の分類を飛ばす**（判断の要らない事を LLM に聞かない＝揺れる分だけ黙って落ちる）。Haiku 1回分の費用も減る
  - プロンプトの `CONDITION_FORMAT_TEMPLATE` を実物に差し替え、**⑧に質問が入っていても not_condition にしない**を明記（chibi の⑧は「本当に初期費用2980円なんでしょうか？」）
  - 判定は `condition-format.ts` の1か所（決定論の判定とプロンプトの説明が同じファイル＝四者同名）
- **実装中に直した2つ**（同じ罠を避けるため記録）
  1. 空欄「④【希望築年数】」を**記入あり**と数えていた（】の後ろが空の時に行全体へ落ちるフォールバック）→ **】より後ろだけ**を見る
  2. 項目の照合を行全体でやると、**値に入っている語が項目名と誤認**される（chibi の⑧「…本当に**初期費用**2980円…」が⑦初期費用の行になり⑧が消えた）→ **見出し部分（値より前）だけ**で照合
- **誤発火の点検**: `npx tsx --env-file=.env.local scripts/audit-condition-format.ts`
  - 実測: お客様メッセージ 8,549通 → **136通を拾い・拾い漏れ0・誤発火0**（4件出た「誤発火」は別テンプレートの条件フォームで、拾うのが正しい）
- **データの手当て**
  - ✅ **💋chibi💋 のみ実施**（竹内さん指示・2026-09-18）。`property_customers` 640783da-be6e-458b-9812-33af7e622f97 を作成し、会話 cf2963d4 の `property_customer_id` に紐付け。
    杉本町／45,000〜50,000円／1LDK／徒歩15分／入居=最短／area_mode=station／`raw_format_text` は実メッセージそのまま。
    ⑧の「本当に初期費用2980円なんでしょうか？」は**お客様の言葉のまま** other_requests に入れた（創作しない）。
    売上番長への通知・`additional_conditions` のバナーは出していない（【必ず】で既に追えているため）
  - ⏸ **残り25人は未対応**（竹内さんの判断待ち）。会話は生きており（proposing / property_recommendation / viewing）、書かれていたエリアも全部残っている。作り直すなら過去のフォーム本文から `property_customers` を作る（同じ手順・通知なし）
- **確認**: テスト19件＋lib テスト99ファイル全 PASS ／ tsc 0

---

## 待ちが生まれた場面は「次にいつ何をご連絡するか」を約束する（竹内・2026-09-18・𝒮❦ 事例）— 黄金ルール

- 竹内「**生成された文のように軽い文ではなくて、この状況だとお客さんと約束して（状況が分かってるんやから）信頼関係を結ぶ形とする。そうしたら成約率も上がるから。状況によって違うから実際の成約データや会話から学習**」
- **場面**（9/17〜18 𝒮❦）

  | | |
  |---|---|
  | ① スタッフ | 「お申込みから1ヶ月半が最長でのご入居設定日とのご回答でした！！ **11月中旬ごろのご入居の場合、9月末ごろにお申込みいただきますと**11月中旬頃ご入居可能となります😊！！」 |
  | ② お客様 | 「かしこまりました🙏 ありがとうございます」 |
  | ③ **生成（旧）** | 「はい😊！！ ご確認頂きありがとうございます！！ 何卒よろしくお願い致します！！」← **軽い** |
  | ③ **実送信** | 「はい😊！！ **9月30日に一度9月30日時点での募集状況をご連絡させて頂きます！！** その間もお部屋抑えられる場合や気になる点出てきましたらお気軽にご連絡ください！！ 引き続き何卒よろしくお願い致します！！」 |

- **実データで線を引いた（365日）**
  - 了承だけ（かしこまりました／ありがとうございます）への返し **522件**のうち、こちらから次の一手を約束しているのは **13%**。申込まで進んだ会話でも **13%** で変わらない → **「毎回約束する」は実態ではない**ので全部には広げない
  - この場面（入居時期の交渉・確認 →「いつ頃お申込みすればよいか」を報告）は **年9件**
  - 同じ場面の過去の返しは 08/26 YUYA が軽い返し・09/18 𝒮❦ が日付つきの約束＝**今回の形は竹内さんが新しく決めた型**（過去の多数派ではない）。この点は正直に扱う
  - 言い回しの骨組みは実送信にある物だけ: 「お気軽にご連絡ください」188件／「引き続き〜次第ご連絡させて頂きます」68件／日付つきの約束は 09/18 の1件（竹内さんの実送信）
- **実装**: `app/lib/waiting-commitment.ts`（新規・純関数・テスト30件）
  - `resolveWaitingSituation(直前のスタッフ発言, now)` … 申込の目安日を取り出す。**日付と「お申込み」の間に「入居」を挟む時は拾わない**（その日付は入居希望日なので）。こちらが今すぐ申し込む文（「お申込みしお部屋抑えさせて頂きます」）も拾わない
  - `waitingContactLine` … 「{日付}に一度{日付}時点での募集状況をご連絡させて頂きます！！」（実送信の骨組み。**日付は直前のスタッフ発言から取った値だけ**＝こちらで日を作らない）
  - `ensureWaitingCommitment` … 出口の保証。締めの直前に足す・二重にしない
  - 配線: `reply-context.ts` の必須要素（CR_ANY の direction にも明記）＋ `generate-reply` の生成後の決定論の差し込み
- **⚠️ 実装中に見つけた落とし穴（重要）**: 𝒮❦ の直前スタッフ発言は `classifyLastStaffTurn` で **`check_result` ではなく `other`** に分類される。必須要素をセル（CR_ANY）にだけ置いていたら**一度も発火しなかった**。→ **出口の差し込みはセルに依存させず、場面の判定（待ちがある＋お客様が了承だけ）だけで効かせる**（設計知見「出口の決定論は全経路に配る」）
- **誤発火の点検**: `npx tsx --env-file=.env.local scripts/audit-waiting-commitment.ts`
  - 初回の実測: スタッフ実送信 **11,801通 → 9通だけ**拾い、9通とも正しい場面・正しい日付（**誤発火 0**）。正規表現を変えたら必ず流す
- **確認**: テスト30件＋lib テスト98ファイル全 PASS ／ tsc 0 ／ 𝒮❦ の本物の文で発火を確認（出力は実送信とほぼ同じ）
- **未確認**: 本番の生成で実際にこの文が出るか（竹内さんの目視待ち）

---

## 一覧の並び順（竹内・2026-09-18）— 黄金ルール【結論: 直近やり取り順だけ】

- **今の並び**（`app/lib/conversation-order.ts` の `compareConversationOrder`）: **直近やり取り順（新しい方が上）だけ**。並べ替えは一切しない。
- **同じ日に3回変えた。順番と理由を残す**（また「上に出したい」が来た時に、この経過を見せてから決める）

  | | 竹内さんの言葉 | やったこと |
  |---|---|---|
  | ① | 「必ずのお客さんはLINEの上に上がるようにする。忘れないようにする為」 | 【必ず】を一覧全体の先頭・約束が古い順に |
  | ② | 「メッセージがきているお客さんで時間最近の方が上に配置。この必ずは…**その組の中で**上にする」 | 返事待ちを第一キーにし、【必ず】は組の中で上げた |
  | ③ | 「**LINE時間系列バラバラになっているので、読みにくい。本来のLINEのように時間最新順に戻す**」 | **並べ替えをやめた（今ここ）** |

- **③ の理由（一番大事）**: 組分けを入れると画面で時刻が **19:37 → 17:37 → 20:19 → 18:08** と行ったり来たりする。一覧は「**上から順に新しい**」という当たり前の読み方**そのものが情報**で、並べ替えて得られる「忘れない」より、その読みやすさの方が毎日効く。
- **【必ず】は消えていない**。届く場所は4か所ある（設計知見「届く場所を複数持つ」）
  - 一覧の 🔴必ず バッジ（経過日数つき）／会話画面の先頭の赤帯（タップでその AIX）／カレンダー／翌朝の日報
- **判定の置き場所**（規則を2か所に書かない）
  - `conversation-order.ts` … 並びそのもの（`compareConversationOrder` / `sortMsOf`）。ここに「〜の時は上に出す」を足す時は、**画面で時刻が前後することを竹内さんに見せてから**決める
  - `promise-calendar.ts` … 約束の材料（`oldestPromiseAtMs` / `promiseOverdueDays`）。バッジの日数が使う
- **テスト**: `app/lib/__tests__/conversation-order.test.ts` 5件（竹内さんが「読みにくい」と言った画面をそのまま回帰テストにした）。tsc 0 ／ lib テスト98ファイル全 PASS

---

## （旧・記録／もう効いていない）一覧で【必ず】を一番上に — 上の項目で取り消し済み

> ⚠️ この節の並べ替えは **2026-09-18 に竹内さんの指示で取り消した**（読みにくいため）。
> 残しているのは「なぜ上げたかったか」（埋もれの実数）が次に役立つから。並びは**直近やり取り順だけ**が現行。

- 竹内「**必ずのお客さんはLINEの上に上がるようにする。忘れないようにする為**」
- **何が足りなかったか**: 【必ず】（お客様への約束・未履行）は 2026-09-16（𝒮❦ 事例）で**会話画面の赤帯**と**一覧のバッジ**に出るようにしたが、**一覧の並びは直近やり取り順のまま**だった。新しいやり取りが上に積まれるので、**返事が来ていない約束ほど下に沈む**＝一番忘れている人が一番下。バッジは付いていても、その会話まで辿り着けない。
- **本番の実データ（9/18 時点・未履行の【必ず】9件／8会話）で埋もれていた**

  | お客さん | 旧順位 | 新順位 | 必ず |
  |---|---:|---:|---|
  | 名無しの権兵衛 | **45位** | 1位 | 2日 |
  | 🐈‍⬛ | **42位** | 4位 | 2日 |
  | りな | **38位** | 7位 | 1日 |
  | 💜 | **37位** | 6位 | 1日 |
  | 慶次 | **32位** | 3位 | 2日（2件） |

- **直し**: `app/lib/promise-calendar.ts` に純関数を足し、`app/page.tsx` の `filteredConversations` がそれで並べる
  - `oldestPromiseAtMs()` … その会話の**一番古い**未履行の約束（新しい約束で上書きしない）
  - `promiseOverdueDays()` … バッジの経過日数。**並びと同じ材料**（表示と順番が食い違わない＝四者同名）
  - `comparePromiseFirst()` … ① 約束のある会話を先頭 ② その中では**約束が古い順**（放置が長いほど上） ③ 残りは従来どおり直近やり取り順
  - `sortMsOf()` … 読めない日付を 0 に（並びに NaN を混ぜない）
- **並びは全部の絞り込みに効く**（すべて／要対応／AIX／ステータス／名前検索）。AI検索の結果だけは従来どおり関連度順（早期 return のまま）
- **件数の心配は無い**: 未履行の【必ず】は 8会話（最古3日）。上に固定されるのは常時ひと桁
- **テスト**: `app/lib/__tests__/promise-calendar.test.ts` に7件追加（22件全 PASS）。tsc 0 ／ lib テスト96ファイル全 PASS
- **未確認**: 本番の画面での見え方（竹内さんの目視待ち）

---

## 見積書送る【AIX】の「🎁 キャンペーン」欄（竹内・2026-09-18・コミット 94a9f14b / a1f089b4）— 黄金ルール
- 竹内「見積書のところにキャンペーン内容の枠をいれる。キャンペーン内容入れると**2通目にキャンペーンの内容が入った文**が送られるようにする」
- **実送信**（9/18 11:20・竹内さんが画像で示した形）

  ```
  こちら初期費用の御見積書となります！！
  9月中のお申込は礼金キャンペーン中となり、敷金礼金0円でご入居出来ますので初期費用をかなり抑える事が出来ます😊！！
  お気に召されましたらお部屋ご案内させて頂きます😌！！
  ```

- **実データ（365日・11,712通）で骨組みを取った**。「キャンペーン」を含むのは42通
  - 「初回保証料免除のキャンペーン中ですので初期費用かなり抑える事ができます！！」／「現在礼金0円キャンペーン中となりますので初期費用抑える事が出来ます😊！！」／「11月末まで家賃無料のキャンペーン中となります！！」／「8月末までにお申込した場合貸主のキャンペーンで・初回保証料（26,000円分）・鍵交換費用（18,000円分）が免除となります！！」
  - 共通の骨組み＝「**〜キャンペーン中と〜ので初期費用を〜抑える事が出来ます！！**」
- **仕組み**（`app/lib/estimate-campaign.ts`・純関数・テスト18件）。設計知見「新しい型の文は実データにある物だけを骨組みにする。足りない場合は『スタッフが自分で書く』を用意して、こちらは文を作らない」に従い、**中身はスタッフの言葉をそのまま**使う（キャンペーンの内容＝いつまで・何が無料かを知っているのは人だけ）
  - `buildCampaignLine` … 既に文として完成していればそのまま（末尾を！！に揃えるだけ）／中身だけ（「礼金0円」）なら実送信の骨組みに当てはめる
  - `buildCampaignNote` … 指示（この1文だけを使う・言い換えない・**入力に無い特典/期限/金額を足さない**）
  - `ensureCampaignLine` … 出口の保証。無ければ**締めの直前**に足す（実送信の並び＝御見積書の案内→キャンペーン→締め）。既に入っていれば触らない
- **画面**: 見積書画像の下に「🎁 キャンペーン（入れると2通目に入ります・任意）」。入力すると**2通目に入る文をその場で見せる**。プレースホルダーは実送信の例。単一モード・複数件モードのどちらでも通るよう分岐の外で載せる
- **生成が落ちても**キャンペーンが入力されていれば1文だけは送る
- **本番検証 6/6**（YUMA）: 完成文はそのまま／中身だけ（礼金0円）は骨組みに入る／入力していない特典・期限を足さない／締めは最後／キャンペーンなしの時は話を作らない
- **検証で出た別の穴**: カバーレター（Haiku）が **Markdown の見出し**「# YUMAさんへの見積書送付メッセージ」を付けて返した。作業メモ・見出しを落とす `meta-narration` が**カバーレターには通っていなかった**ので配線（今日3回見つけたのと同じ「出口の決定論が配られていない」構造）

## ブレインの二重起動を合流させる（竹内・2026-09-18・コミット 59794035）— 費用
- 竹内「重複だけなおす」。費用調査で見つけた**唯一の確かな無駄**
- **実測**（`brain_decision_logs`・直近7日608回）: 同じ `analyzed_msg_ts` の再分析が **133回（22%）**

  | 間隔 | 回数 | 扱い |
  |---|---|---|
  | 1分以内 | 30 | **競合＝直す** |
  | 5分以内 | 44 | **競合＝直す** |
  | 30分以内 | 72 | 一部は競合 |
  | 30分超 | 61 | **スタッフ送信後の再分析＝仕様（触らない）** |

- **なぜ既存の省略が効かなかったか**: `nothingNewSinceLastAnalysis`（2026-09-14 作）は「前回が**完了していれば**」効く。同時に走ると両方とも「前回の分析時点」を見るので**どちらも素通り**する（レースコンディション）
- **直し（2段構え）**
  1. `brain-core.ts` の `analysisInFlight`（Map）… 同じ会話の分析が走っている間は**走っている方の Promise を返す**（戦略層の `strategyInFlight` と同じ形・コストゼロ・同一インスタンスの競合を止める）
  2. `brain-analysis-mode.ts` の `isDuplicateRun`（純関数）… DB の `brain_analyzed_at` が**直近45秒以内**なら `"unchanged"`（別インスタンスの並走を止める）
- **安全側（fail-open）**: `forced`（スタッフの宣言送信直後・画像の読み取り完了）は必ず走る／保存済みの判断が無い会話（初回・失敗直後・brain-sweep の対象）は必ず走る／打刻が無い・読めない・未来（時計のずれ）も走る／夜の見送り（2026-09-24・JST 22〜9）は `origin` が staff / 未指定なら走る・見送る時は brain_analyzed_at を打刻しない・戻り値は false（"unchanged" にしない）
- **本番検証 6/6**（YUMA）: 同時2回→分析1回（`brain:run-coalesced`）／直後の再実行→0回（`brain:duplicate-run-skipped`）＋`"unchanged"`／`forced`→1回走る
- **検証で踏んだ罠**: 最初 `llm_usage_logs` で回数を数えて誤判定した。**あれは本番の fetch ラッパー（instrumentation.ts）が書くので、ローカル実行では1行も残らない**。ローカルから本番 DB を触る検証では `brain_decision_logs` のような**アプリが書く記録**で数える

## 「型との距離」を測る点検（竹内・2026-09-18・コミット 3619d65d）— 道具
- これまで「よくわからん文」は**竹内さんが画面で気付いて指摘 → 私が実データを数える**の繰り返しだった（物件名が混ざる／複数の／全力サポートの連発／重複しないよう選定…）。どれも最後は同じ問いに行き着く＝**その言い回しはスタッフ実送信に何件あるか**。0件なら創作
- **使い方**: `npx tsx --env-file=.env.local scripts/audit-generated-phrases.ts --days=14 --min=2 [--action=property_send]`
- **仕組み**（`app/lib/phrase-shape.ts`・純関数・テスト25件）
  - `splitClauses` 句読点・改行で節に切る ／ `maskVariables` 会話ごとに変わる部分（お客様名・数字と単位・絵文字・ローマ字の物件名・括弧）を落とす
  - `predicateOf` 節の**末尾**から言い回しの型を取る（日本語は述部が末尾に来るので、ここが「その言い方をするか」の指紋）
  - `isPredicateLike` 述部（〜ます／です／ください／しております／可能です…）で終わるものだけを対象に
  - `extractPhraseShapes` 元の節も一緒に持つ（人が読んで判断するため）
- **作る過程で踏んだ2つの罠**（同じ形の点検を作る時はここを最初に確認する）
  1. **照合の向き**: マスクした語で生のテキストを LIKE 検索しても当たらない（実送信には数字・物件名が入っている）。物件カードの定型が全部「実送信0件」に出た → **両側に同じ整形をかける**
  2. **固有名詞のノイズ**: 「ンフラッツ心斎橋」「大国町駅徒歩」「専有面積）」「モニタ付インターホン」が大量に出た → **述部で終わるものだけ**に絞ると123→70種類になりノイズが消えた
- **本番の実測**（直近14日・生成427件 vs 実送信11,703通→言い回し2,214種類）

  | 分類 | 種類 |
  |---|---|
  | 実送信 **0件** | **2種類**（生成4回） |
  | 実送信 1〜3件 | 9種類 |

  0件の2つ: 「※直近の給与明細または源泉徴収**票をお送りください**」（application_push・スタッフが捨てた文）／「駐車場も空き**ありでご利用頂けます**」（property_recommendation・空き状況を確かめずに書いていれば「やった風の主張」と同じ型）
  ＝ **AIX 本体の生成はほぼ型に収まっている**。テンプレート生成は今日から記録が始まったので明日以降に測れる
- **自動では落とさない**（設計知見「補正は人が実際にした行動で発火させる」）。列挙して、落とす線は実物を見て人が引く

## AIX テンプレートの「よくわからん文」の原因は、ブレインの**渡し方**（竹内・2026-09-18・コミット 2baa5ae1）— 黄金ルール
- 竹内「AIXテンプレートにはブレインちゃんととってるんかな？テンプレートよくわからん文生成されるから」
- **結論: ブレインは取れている**（本番ログ `brainMeta=ok`）。問題は**取れた後の渡し方**だった
- **原因1: 返信生成にある安全装置が、テンプレート側に1つも無かった**（同じ `suggested_aix_meta` を使っているのに扱いが正反対）

  | 項目 | 返信生成（generate-reply） | テンプレート（旧） |
  |---|---|---|
  | 古い判断 | 鮮度ゲートで**落とす** | 警告文を足して**そのまま注入** |
  | `repeated_concern` | 触れている時に**限り**・触れていなければ**一切言及しない** | 「橋渡し文で**必ず拾う**」 |
  | `latent_intent` | 応え方を切替・先回りを剥がす | 「**最低1つ本文に含めること**」 |
  | `winning_pattern` | WE DO 宣言**1文に統合** | 「**このパターンを応用すること**」（生） |
  | 本文が定型だけの時 | 出さない | ガード無し |

  ＝「必ず」系の強制が**5つ同時**に効いていた
- **原因2: ブレインの語はお客様に送る言葉ではない**。`winning_pattern` の実データ例「鍵受け渡し最短時間を**管理会社に確認し**来阪日程と合わせて即回答し契約完了させる」＝**スタッフの行動計画**。生で「応用しろ」と渡すと社内の段取りがお客様向けの文に混ざる
- **原因3: 「必ず拾う」と渡していた文字列が途中で切れていた**。`brain-core` が `repeated_concern` を `slice(0,20)` で機械的に切っており、本番 DB の**20字ちょうど5件は全部途中で切れていた**

  「契約書類・手続きの確認（引き落とし口座書」／「在籍証明が用意できない（審査書類不備の不」／「トイレに扉／エリア（大国町・本町・堺筋本」

  さらに上限が**増分分析20字・全体分析60字**で食い違っていた（同じ列に2つの数え方）
- **原因4: テンプレートの生成文がどこにも残っていなかった**。AIX 本体（`aix/action`）は `aix_generate_log` に used/discarded を残すが、`aix-template-generate` は**1行も書いていない**。`ai_reply_examples` の `aix_template` は週1（日曜）のバックフィルで入るが `ai_draft` は **32/327（10%）** ＝生成と実送信の差分（＝正解データ）がほぼ取れていなかった
- **仕組み**（`app/lib/brain-strategy-note.ts`・純関数・テスト30件）
  - `isTruncatedText` / `truncateAtBoundary` / `safeBrainPhrase` … 文の途中で切らない。閉じない括弧は**その括弧ごと**落とし（「契約書類・手続きの確認（引き落とし口座書」→「契約書類・手続きの確認」）、縮めて意味をなさなければ**渡さない**
  - `buildBrainStrategyNote` … 返信生成と同じ扱いに揃えた戦略セクション（鮮度従属は fresh の時だけ／「必ず含める」を「今回の場面に関係する時だけ」に／`winning_pattern`＋`closing_strategy` を WE DO 宣言1文に統合／`latent_intent` は**判断材料に下げる**）
  - `describeBrainStrategyNote` … 何を落としたかをログの1行に（`brain=ok fresh=true dropped=repeated_concern:truncated`）
- **配線**: `aix-template-generate`（戦略セクション＋ログ＋`aix_generate_log` に `status='generated'` で記録・既存の used/discarded 集計は汚さない）／`brain-core`（20字・60字とも `truncateAtBoundary` に統一）
- 設計知見: 「**同じ材料でも渡し方で正誤が変わる**。返信生成で積み上げた安全装置（鮮度・条件付き・剥がし）は、同じ材料を使う経路すべてに同じ関数で配る（四者同名）」「**分析の言葉と送る言葉は別物**。ブレインの項目は判断材料であって本文の素材ではない」「**機械的な slice は文を壊す**。上限は区切りで切る」
- **【続き】入口だけ直しても生成後の癖は残る — 出口の決定論も配る**（コミット bd01c4cd）
  - 竹内「これでテンプレートの文も実際生成された文のように質高いのかな？」→ 本番検証の生成文を実送信（365日）と突き合わせたら、**まだ差があった**
  - 「YUMAさん**お待たせ致しました**！！」… `greeting.ts` で**禁止語**として全廃済み（返信生成は `stripWaited` で除去・final-check で block）なのに、テンプレートには通っておらず素通りしていた
  - 「前回お送りしたお部屋と**重複しないよう**」… 実送信 **0件**／「ぜひ**見比べて**ご検討ください」…「見比べ」実送信 **1件**
  - 原因は入口の時と同じ構造＝**返信生成と AIX 本体にある出口の決定論が、テンプレートには1つも通っていなかった**
  - 配ったもの: `stripWaited`（お待たせ）／`stripVagueQuantifier`（複数の・a🤫 事例）／`stripPropertyNameFromPickupLine`（ピックアップ行の物件名・✩ さん事例／物件を送る系だけ）／`stripRepeatedThanksLines`（根拠のないお礼）。効いた時はログに出す
- **【続きの続き】「やっていないことの主張」を書かせない**（コミット cc57d4a5）
  - 出口の掃除を入れた後の本番検証で、テンプレートが**2回とも**「前回お送りさせて頂いた物件とは**重複しないよう選定しております**😊！！」と書いた。システムは重複の有無を知らない（物件リストは別で添付される）＝**やっていないことの主張**
  - **実データ（365日・11,703通）で線を引いた**

    | 言い回し | 件数 |
    |---|---|
    | 「重複」を含む通 | **9件（全部「重複していますが」と正直に断る形）** |
    | 「重複しない」 | **0件** |
    | 「被らない・かぶらない」「重ならない」 | **0件** |
    | 「選定」「選ばせて頂いて」「前回お送り」 | **0件** |
    | 「厳選」 | 10件（＝実在するので落とさない） |

    実例（実送信）: 「過去にお送りさせていただいた**重複する物件もございますが**お手隙の際にご査収ください」「**重複する物件2件ございますが**」
    ＝ こちらは「重複していません」とは言わない。言うのは「**重複していますが**」の方だけ
  - `app/lib/selection-claim.ts`（純関数・テスト13件）: `stripUnfoundedSelectionClaim` は**実送信0件の形だけ**を**節の単位**で落とし、正直な断りは触らない。前後とも読点を越えない（越えると落とす必要のない節まで飲み込んで文が丸ごと消える）。全部消えるなら元のまま返す。`SELECTION_CLAIM_NOTE` を指示層にも置く（出口で落とすだけでなく書かせない）
  - 設計知見: 「**AI は『やった風の一言』を足したがる**（選定した・重複を避けた・厳選した）。システムが確かめていない主張は、実データで0件なら決定論で落とす」「**同じ語でも向きで正誤が逆**（重複しますが＝正直・重複しないよう＝嘘）。語で禁止せず向きで分ける」
  - **残っている課題**: 語ごとの出口では追いきれない創作がまだある。ピックアップ文の実送信738件の型は「お客様名あり62%」「お手隙の際にご査収40%」なので、**型との距離を測る仕組み**が要る（`aix_generate_log` に残るようになったので、これから測れる）

## DB にあるのにプロンプトに届いていないルールを見つける（竹内・2026-09-18・コミット aac2983c）— 点検の型
- きっかけ: 本番ログに毎回出ていた `[fetchPromptRules] unknown condition_key "vacancy_status" in rule — rule skipped`
- **根本原因**: `ai_prompt_rules.action_type` という**1つの列に4種類の意味**が混ざっていた
  ①AIX アクション名 ②`generate_reply` / `final_check` ③conversation_state（`applying` 等） ④`"all"`
  書き込む側が「表に無い値でも黙って保存する」ため、**保存は成功して配信だけが静かに落ちる**
- **届かない入口は4つ**（`scripts/audit-prompt-rules.ts` が全部数える）

  | 入口 | 件数（2026-09-18） |
  |---|---|
  | ①誰も取りに行かない action_type | 7件（`applying` 4・`all` 3） |
  | ②誰も渡さない condition_key | 1件（PROP-VCC-001・2026-07-09 から一度も効いていない） |
  | ③priority が下限（4）未満 | 0件 |
  | ④1回のフェッチの上限（200）で後ろが落ちる | **generate_reply 429件中 229件** |

- **仕組み**（`app/lib/prompt-rule-registry.ts`・純関数・テスト27件）
  - `PROMPT_RULE_ROUTES` … fetch する action_type と、その経路が渡す condition_key の表。**AIX アクションは `aix-template-generate` が actionType をそのまま渡すので全部到達可能**。`aix/action` が自前で引かない物（`zenryoku_support`・`property_search`・`acknowledge_result`）は「✨ 会話を合わせる」経由でだけ届く＝`templateOnly`
  - `classifyPromptRuleReachability` … 届かない理由を6種類で返す／`normalizePromptRuleActionType` … 書き込む側の門
  - 上限・下限（200 / 80 / priority 4）も `prompt-rules.ts` と同じ定数を共有（四者同名）
  - 落ちた時の言葉を「この呼び出しは渡していない（他では届く）」と「**どの呼び出しも渡さない＝永久に届きません**」に分けた（後者が毎回のログに埋もれていた）
  - 上限に達したら件数をログに出す（`prompt-rules:limit-hit`）
- **入口の門**: `analyze-diffs` が `aixState`（conversation_state が入りうる）をそのまま action_type にしていた箇所を門に通す。`ai-feedback` の手書き一覧も表に1本化（`cost_breakdown` / `phone_followup` / `guarantor_info` が抜けており黙って global に落ちていた）
- **処理した6件**
  - `PROP-VCC-001` **無効化** … 指示文「現在入居中のため内覧はまだできないお部屋ですが」はスタッフ実送信365日で **0件の創作文**（実際の言い方「◯月◯日以降にご内覧可能」は74件）。内容は `recommend-closing` / `vacating-notice` の決定論が担当
  - `CLOSEDWON-ALL-1/2/3` **無効化** … priority 80 のまま有効化すると全返信の最優先ルールになるが、内容が既存の絶対ルールと衝突（内見候補日時の提示＋「今週中のお申込みが必要です」＝煽り禁止／「必ず1つ以上添える」＝創作を誘発する強制指示）
  - `DIFF-POLICY-AIX-0ef86954` **付け替え** … 「申込書類受領直後は『申込みさせていただきます』の一文で完結」＝禁止型で安全 → `generate_reply` + `conversation_state='applying'`
  - `DIFF-POLICY-AIX-b97f05b0` **無効化** … 「保証会社名など具体的情報を提示して申込を勧める」は保証料・審査の見通しを断定しない既存ルールと衝突
- **竹内さんの判断待ち（未対応・数字は上の表）**
  1. **generate_reply の上限で229件が落ちている**。落ちているのは priority 7 の FEEDBACK-*（＝竹内さんが AI質問に答えて作ったルール）**214件中205件**で、中身は「内覧日程の調整は通常返信でやらず AIX で」「物件紹介文を作文せず AIX ボタンで」等の線引き。`fetchPromptRulesSplit`（global と action を別枠で取る）に寄せると約100件増えるが、トークンが ≈7.5k 増える
  2. `decay`（90日超の FEEDBACK-* を priority 2 に落とす）は**竹内さんが AI質問に答えた時だけ**走る。priority 7 の214件は最古が71日前なので、10月上旬から一斉に落ち始める
  3. 追加型の2件（`DIFF-POLICY-AIX-1179ced2`「確認質問を追加」・`fc54925b`「申込キャンセルの明示を追加」）を効かせるか（設計知見: 文の追加を促す指示は創作の入口）
  4. `zenryoku_support` の3件は「✨ 会話を合わせる」では効くが AIX 本体の生成には効かない。本体でも効かせるか

## 物件の状況はブレインが持ち、AIX とテンプレートが同じ1つの材料を読む（竹内・2026-09-18・コミット fc76face / 35495df4 / d05dc52d）— 黄金ルール
- 竹内「おねがい」＝前項（𝒮 さん事例）の続きで、私が出した3つをそのまま実装した: ①退去予定・内覧可否をブレインが判断として持つ ②テンプレート側も件数をブレインから取る ③材料を1か所にまとめ、AIX とテンプレートが同じ物を読む
- **材料は1つ**（`app/lib/property-send-state.ts`・純関数・テスト19件）
  - `resolvePropertySendState({ brainMeta, recentMessages, extraText, fallbackSentCount })` → `{ sentPropertyCount, sentSource, notViewable, vacancyDate, viewableFrom, viewableSource, evidence }`
  - 出どころの優先順位は **①ブレインの判断 ②会話・本文**。`sentSource` / `viewableSource` にどちらから来たかが残る（ログに `describePropertySendState`）
  - **0 に倒さない**: 件数を 0 にすると「1件以下」＝比較の言い方が常に落ちる（b76f6e20 で踏んだ穴）。ブレインが持っていない時は受け皿の件数に落ちる
  - 退去予定は**こちらが送った物件の話だけ**を見る（お客様ご自身の「9月末退去予定」は今のお住まいの話）
- **ブレインが持つ**（`brain-core` の `SuggestedAixMeta.property_state`・JSONB なので migrate-schema 不要）
  - `resolveBrainPropertyState({ messages, viewingReleased })` を `analyzeConversation` の保存部（`action_ledger` の隣）で呼ぶ
  - 本番（YUMA）で確認: `{"notViewable":true,"vacancyDate":"9月30日","viewableFrom":"10月1日"}`
- **読む側は同じ関数**（四者同名）: `aix/action`（property_recommendation の出口）と `aix-template-generate`（材料＋出口）が `resolvePropertySendState` だけを読む。`recommend-closing.stillNotViewable` も中身を property-send-state に1本化
- **本番検証で出た罠（重要）**: 物件カードの「**10月1日以降にご内覧可能です！！**」が `move-out-context.staffOffersViewing`（ご内覧…可能です）に当たり、`moveOutViewingReleased`＝「スタッフが内覧を案内済み＝今すぐ見られる」と読まれて `notViewable` が false に倒れていた。これは**いつから見られるか**の説明であって内覧の案内ではない → 解禁日の説明文がある時は打ち消しを効かせない（日付の事実が優先）。隼斗事例（「本日ご内覧如何でしょうか 17:30〜18:30お部屋ご案内出来ます」）は解禁日の説明文が無いので従来どおり内覧できる扱い。`move-out-context` 自体は触っていない（AIX の申込へ差し替えは無傷）
- **件数が2つ並存していた**（d05dc52d で統一）: `aix-template-generate` の `priorSentPropertyCount` は `aix_usage_logs` の送付**回数**、ブレインの `action_ledger.facts.propertiesSentCount` は送った**物件の件数**。まとめ送付1回で5件送っても回数は1、手打ち送付は AIX ログに残らないので、回数で比較の言い方を禁止すると事実と合わない → `canUseCompareFrame` と `resolveRecommendationScenario` の `hasPrior` もブレインの件数があればそれで決める（鮮度＝1週間以上前は比較しない、は従来どおり AIX ログから）
- **実データ（365日・退去予定の物件を推したスタッフ実送信140通）で締めの分布を測った**

  | 締め | 件数 |
  |---|---|
  | 申込誘導のみ | 31（22%） |
  | 内覧誘導のみ | 3（2%） |
  | 両方 | 1 |
  | **どちらも無し**（お手隙の際にご査収ください で終わる） | **105（75%）** |

  ＝「内覧誘導 vs 申込誘導」なら申込が正しいが、**締めが無い文に申込誘導を足すのは実データに反する**。決定論が保証するのは**差し替えだけ**（足さない）で正しい。全力サポートの時と同じで、実装ではなく検証の期待の方を直した
- **本番検証 15/15**（YUMA・`scratchpad/verify-property-send-state.ts`）: ブレインが property_state を持つ（4/4）／履歴に退去予定を1文字も入れずに生成しても内覧誘導が出ない＝**ブレインの判断だけで締めが決まっている**（2回とも）／ブレインが「今見られる」と言っている時は内覧の誘導が残る（3回中3回）＝決定論が消していない
- **本番ログが証拠**（`get_runtime_logs`・`aix-template-generate` の1行に `state=` を出すようにした）
  - `{"tag":"aix-template-generate:recommend-closing","applied":["apply_instead_of_viewing"],"state":"sent=2(brain) notViewable=true(brain) vacancy=9月30日→10月1日"}` ＝差し替えが実際に起きた記録
  - `state=sent=3(brain) notViewable=false(brain) … compareOk=false lastSendH=1080` ＝件数はブレインから来ているが、直近送付が45日前で**鮮度の線（1週間）**に落ちている＝正しい挙動。比較の言い方が出ないのは件数ではなく鮮度の話
- **見つけた別件（未対応）**: 毎回 `[fetchPromptRules] unknown condition_key "vacancy_status" in rule — rule skipped` が出ている。`prompt_rules` に未知の条件キーを持つ行があり、そのルールは**ずっと効いていない**
- 設計知見: 「**同じ事実に2つの数え方があると、後から足した方だけが新しくなる**。数え方の違い（回数 vs 件数）は名前で見分けられないので、1つの型に集めて出どころを持たせる」「**説明文と案内文は同じ語を使う**（『ご内覧可能です』）。語で判定すると、いつから見られるかの説明が『もう見られる』に化ける」

## まだ内覧できないお部屋は申込誘導・1件しか送っていないなら「中でも」を書かない（竹内・2026-09-18・𝒮 さん事例・コミット a26fb900）— 黄金ルール
- 竹内「このように**状況に合わせて、物件申込誘導する**のと、**物件1件しか送っていない場合は『お送りさせて頂いたお部屋の中でも』の部分はいれない**。今の状況はブレインが分かっているんやから、それと AIX のところリンクさせて状況に応じた文をおくれば、さらに良くなる」
- **生成**（テンプレート「1件特にオススメする」の AI 最適化）: 「**お送りさせて頂きましたお部屋の中でも特に**UMEDA ILAND REIDENCE 302号室が…／9月30日退去予定のため10月1日以降にご内覧可能です！！／**お気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます😊！！**」
- **実送信**: 比較の語が無く、締めは「お気に召されましたら…**お申込みで抑えさせていただき**、ご案内させていただきます😊！！」
- **実データ（365日）で引いた線**

  | ①比較フレーム「お送りした…お部屋の中でも」179件の直前3日の送付数 | 件数 |
  |---|---|
  | 0件 | **0** |
  | 1件 | **0** |
  | 2件 | 2 |
  | 3件以上 | 177 |

  ＝**2件以上送っている時だけ**使う語

  | ②退去予定の物件の締め | 件数 |
  |---|---|
  | お申込みで抑える | **34（79%）** |
  | ご都合よろしいお日にちにご案内 | 9 |

  ③申込誘導の最多形は「お気に召されましたらお申込しお部屋抑えさせて頂きます！！」6件。煽り「埋まってしまう前に」は23件と少数なので**決定論では足さない**（既存の煽り禁止と衝突するため）
- **仕組み**（`app/lib/recommend-closing.ts`・テスト8件）: `stillNotViewable`（本文の「◯月◯日退去予定」から内覧解禁日を出し、明日以降ならまだ見られない）／`fixRecommendClosing`（①送付1件以下なら比較フレームを落とす ②まだ内覧できないなら内覧誘導を申込誘導に差し替える。既に申込の誘導があれば内覧誘導を落とすだけ）／`buildRecommendClosingNote`（件数と内覧可否をそのまま指示に）
- **配線**: `aix-template-generate`（出口＋ userPrompt。件数は既存の `priorSentPropertyCount` を**リンクするだけ**＝竹内さんの「ブレインが分かっているんやから」）／`aix/action` の property_recommendation（出口）
- 設計知見: 「**締めの正解はお客様が次に何をできるかで決まる**。まだ内覧できない部屋に日程を聞くと、返事が来ても案内できない」「**比較の語は前提条件を持つ**（比べる相手が2件以上）。前提が崩れた使用例が実データで0件なら決定論で落として安全」

## 「全力でサポート」は同じ会話・同じ日に1回だけ（竹内・2026-09-18・ゆうこ事例・コミット e44b9d55）— 黄金ルール
- 竹内「**全力でサポート送りまくったら言葉に説得力がでなくなる**ので、今日一度全力サポート出していたし、ピックアップした物件がない形ってのは文見たらわかるとおもうから、このように**新着物件といれて**、**引き続き何卒よろしくお願い致します**で締める形とする。そうすれば言葉に意味が出るから」
- **実送信**（ゆうこ 9/17 22:24）: 「かしこまりました！！／新大阪よりもう少し駅近な物件も含めて、御堂筋線周辺全域から5階以上・エレベーター必須でゆうこさんにオススメできるお部屋お送りさせて頂きます！！／**新着でオススメ出来るお部屋募集に出次第お送りさせていただきます！！**／**引き続き何卒よろしくお願い致します！！**」＝この日すでに全力サポートを1回送っていたので、2回目は入れずに新着の約束と締めで終えている
- **実データ（365日）で線を引いた**

  | 会話×日ごとの全力サポートの回数 | 件数 |
  |---|---|
  | 1回 | **231（90%）** |
  | 2回 | 24 |
  | 3回 | 1 |

  代わりの締め: 「新着で〜（出\|で）次第お送り」70件／「引き続き何卒よろしくお願い致します」33件
- **生成と実送信の差分**（365日）: 下書き220件・実送信217件で**総数は同じ**だが、スタッフが消した52件・足した49件＝**回数ではなく入れる場面がズレている**
- **仕組み**（`app/lib/full-support-line.ts`・テスト11件）: `sentFullSupportToday`（今日＝JST でこの会話に送ったか）／`stripRepeatedFullSupport`（2回目以降は行を落とし、締めが無くなったら「引き続き何卒よろしくお願い致します！！」を足す。**1回目は触らない**）／`buildFullSupportNote`（材料。代わりに新着の約束を書く）。語彙は AIX 側の `FULL_SUPPORT_LINE_RE` を export して1つに
- **締めは「落とした時だけ」足す**（本番検証で1回、LLM がそもそも全力サポートを書かず締めも無い文が出た）。無条件に足さないのは実データが割れているから: 全力サポートの後・同じ日・**ピックアップ宣言つき**の次の通91件のうち締めありは **25件（27%）**＝多数派は締め無しで終えている。竹内さんの実送信は締めありだが、それはスタッフの選択の1つ
- generate-reply の材料＋出口＋修正ループ後の掛け直し
- 設計知見: 「**言い回しは正しくて回数だけが問題**の場面がある。禁止語にすると1回目まで消えて約束が弱くなる。実データで『会話×日ごとの回数』を数えると、スタッフが自然に守っている上限が見える」「落とすだけでは文が痩せるので、代わりに**次に何をするか**を書かせる」

## AIX 物件ピックアップの行に物件名を入れない — 材料が空だと会話から拾って埋める（竹内・2026-09-17・✩ さん事例・コミット 1cfe590a）— 黄金ルール
- 竹内「AIX物件オススメの生成された文で**何故かへんな物件名が入ってしまった**。原因見つけて改善する」
- **生成**: 「堺筋本町・長堀橋周辺全域から広めで初期費用安いお部屋、**堺筋本町・長堀橋・OPUS RESIDENCE SHINSAIBASHI SOUTHで**お客様にオススメできるお部屋ピックアップさせて頂きました！！」／**実送信**: 「堺筋本町・長堀橋周辺全域から広めで初期費用を抑える事が出来るお部屋ピックアップさせて頂きました！！」
- **原因は材料が空**: `aix_generate_log.conditions_snapshot` が `{"psp":null,"customer_conditions":null}`。指示だけが「エリア・条件を冒頭に組み込む」と求めていたので、LLM は余白を会話から埋め、**11時間前に見積書を送った物件名**（OPUS RESIDENCE SHINSAIBASHI SOUTH 302号室）を拾ってエリアの列挙に足した。ついでにエリアを2回書いた
- **実データ（365日・ピックアップ文363件）**: この行の型は例外なく「[エリア]から[お客様名]さん(ご希望の)[条件]のお部屋ピックアップさせて頂きました！！」

  | この行に入っていた物 | 件数 |
  |---|---|
  | 号室 | **0件** |
  | 英大文字が2語以上続く物件名 | **0件** |
  | ローマ字（1語） | 13件 — 全て**お客様名**（YUMA・AKANE・MATSUO…） |
  | 「マンション」 | 3件 — 全て「マンションタイプ」「鉄筋・鉄骨造マンション」＝**物件の種類** |
- **直し3つ**（`app/lib/pickup-line.ts`・テスト7件）
  - 指示を**条件より前**に置く（入れてよいのはエリア・お客様名・条件だけ／エリアと条件は1回だけ）
  - 条件の材料が空の時は「**材料が無い＝条件・物件名を作らない**」と明示して渡す
  - 出口 `stripPropertyNameFromPickupLine`: 宣言行の述部を含む節に物件名（会話から取れた名前・号室・英大文字2語以上）があれば述部の直前までを落として前の節に繋ぐ。読点が無い行は触らない（落とすと文が壊れる）
  - **固定の型と会話を合わせるの両方**の出口に通す
- 設計知見: 「**材料が null の時、指示が『書け』と言っていれば LLM は必ず何かで埋める**。埋める元は会話に残っている固有名詞なので、文としては成立して気付きにくい。空の材料ほど明示的に『無い』と伝える」「ローマ字だけで切るとお客様名を巻き込むので**2語以上続く**ことを条件にする」

## 開口語「はい」と「かしこまりました」の分かれ目 — 了承＋既に言ったことの後押しは「はい」（竹内・2026-09-17・Hina 事例・コミット 115b56d7）— 黄金ルール
- 竹内「この場合は**はい**が答えとして正しい。かしこまりましただと違和感でる。ここの曖昧な違いの部分ちゃんと改善する。**根本的なところ**。他の場合でも かしこまりました等違う場面なのにでてしまうことがある。**成約データや直近の会話を見て改善する**」
- **場面**: 20:26 こちら「明日、室内の写真と動画撮影しお送りさせていただきます！！」／20:29「お時間厳しい場合、撮影した室内写真と動画お送りさせて頂きます😌！！」→ 20:57 お客様「承知しました！／時間的に厳しそうなので、／**写真またお願いします**🙇🏻‍♀️」→ AI「**かしこまりました！！**…」／実送信「**はい！！**…」
- **原因は「判定の誤り」ではなく「判定していない」こと**: この通は `kind=other` / `substance=[statement]` になり、`resolveOpener` の最後の分岐「**分類不能: LLM の開口語を尊重**」（`openerAllowed` に かしこまりました を含む）に落ちていた。委ねた時に出るのは正解ではなく**モデルの癖**
- **正解データの取り方**: `ai_reply_examples` の `ai_draft` と `sent_reply` の差分（180日2,791組）。かしこまり→はい 25／はい→かしこまり 28／かしこまり→なし 81。**どこを直すべきかが件数で出る**
- **実データで引いた線**（365日・了承語で始まり「お願いします」を含む発言61件のうち、次のスタッフ発言が開口語つきの19件）

  | 開口語 | 件数 | 中身 |
  |---|---|---|
  | はい | 12 | 新しい中身が**無い**後押し（当日よろしくお願いします／お願いいたします／**写真またお願いします**） |
  | かしこまりました | 7 | 新しい中身が**ある**（19:30に現地集合／19日夕方の鍵受け渡し／追加でこちらも確認お願いしたい／あればお願いします） |

  19件中17件（**89%**）がこの線で分かれる
- **仕組み**（`app/lib/opener-ack-push.ts`・テスト10件）: `resolveAckPush` ①了承語で始まる ②後押しの語がある ③新しい中身が無い（日時・追加の依頼・条件つき・依頼形が無い／**了承と後押しの決まり文句だけを剥がした残り**が理由の節か6字以内）④依頼の対象語があるなら、それが**こちらの直近3通に既にある** → 後押し
- `resolveOpener` が `ackPush` を受け、true なら `opener=はい` / `openerAllowed=[はい, なし]`（LLM が かしこまりました を書いても `enforceOpener` が置き換える）
- **監査（365日）**: push=true の通に対する実送信は **はい75%**、push=false は はい19%
- **やらなかったこと**: 可否の質問（「内見行けますか」等）の はい/かしこまり はスタッフ自身がぶれる（40/80）ので決定論で固定しない。**分離が数字で出る線だけ引く**
- 設計知見: 「**開口語がぶれる根本は決定論が決めていないこと**。`openerAllowed` に全部入れる分岐は『まだ設計していない』の印であって仕様ではない」「『お願いします』は動詞の形であって依頼の中身ではない」

## 「オススメできるお部屋を随時確認→出次第お送り」は物件ピックアップ＋物件オススメ（竹内・2026-09-17・慶次事例・コミット 7cb1b6ea）— 黄金ルール
- 竹内「なんでこれ**物件確認した**がセットされているのか。物件募集見つかったら送る形なので、**物件ピックアップ（複数）と物件オススメ（1件）**がセットされる形となる」
- **場面**: 慶次 9/17 21:31「かしこまりました！！／ガスコンロ希望のご条件も含めて、慶次さんにオススメできるお部屋随時募集確認させて頂きます！！／慶次さんのご条件に合ったお部屋出次第お送りさせて頂きます😊！！」→ 赤帯【必ず】「設備の確認→ご連絡 →【確認した（条件・交渉）→設備】」＋ブレインのカード「AIX 物件確認した」
- **原因は分類の層**: この通は `pickup_declared` に加えて `confirmation_promised(object=設備)` を**余分に**記録していた。「確認させて頂きます」が `BARE_CONFIRM_DECL_RE` に当たり、要件は同じ文の「ガスコンロ」から「設備」と読まれていた
- **実データ（365日）**: この型は8件。その後スタッフが送るのは物件資料（[画像]）4件・ピックアップ宣言1件で、**確認結果の報告は0件**（AIX【物件確認した】は使われない）
- **直し**
  - `isPropertyWatchDeclaration`（確認の**目的語**が「オススメできるお部屋／ご条件に合ったお部屋」かつ 新着・随時・日々・引き続き・募集 の印）を作り、`findConfirmPromiseSentence` で除外して `pickup_declared`（`detail.watch=true`）にする
  - 「Nicher'a 加美の募集状況確認」「保証会社確認」「こちらのお部屋の駐車場の空き状況確認」は目的語が違うので**従来どおり** `confirmation_promised`
  - `aix-task-link`: watch の約束だけ「次第」の除外を外して **物件ピックアップ**をセットし、2つ目に**物件オススメ**を返す
  - `brain-core`: `alt_actions` に載せてカードに2つ並べる（朱莉事例と同じ形＝どちらの AIX で送るかの2択）
- 本番検証 6/6（YUMA・`analyzeConversation` を本番 DB に通す）: 分類は `pickup_declared(watch)` のみ、ブレインは `action=property_send` / `alt_actions=["property_recommendation"]` / `source=promise:pickup`
- 設計知見: 「**同じ『確認します』でも目的語が『特定の物件・条件』か『お客様に合うお部屋』かで押す AIX が正反対**。行き先は動詞ではなく目的語で決まる」「直す層は下流（AIX の対応表）ではなく**分類**。分類を直すと赤帯・カレンダー・ブレイン・通知が同時に直る」

## 送った物件の「いちばん広い部屋ありますか」は AIX【物件確認した】→ 室内写真を確認した（竹内・2026-09-17・a🤫 事例・コミット 83668fb3）— 黄金ルール
- 竹内「この場合 **AIX の物件確認したの室内写真を確認した**のところから送る形となる」
- **場面**: a🤫（スモラ）9/17 18:17、こちらが送った物件資料を引用して「この物件のいちばん広い部屋ありますか？」→ 画面のブレインは **AIX【確認します】**（宛先が管理会社の空室確認＋見積書依頼）を指示していた
- **実送信**: 18:42 [間取り図の画像]＋「1番広いお部屋（65.02）の間取りとなります！！／こちらのタイプのお部屋は305号室・205号室となります！！」／18:44 [間取り図]＋「こちらが64.18㎡の間取りのお部屋（203号室・303号室）の間取りとなります。」＝**手元の資料からその場で送る**場面
- **原因**: 「この物件」＋「ありますか」が `AIX_NOMINATION_RE` / `detectAvailabilityCheckContext` に当たり S1 空室確認（timing=after_confirm）になっていた。別の部屋・広い部屋・間取りの質問を分ける層が無かった
- **直し**（場面を1つ足す型どおり全層）
  - 語彙: `OTHER_ROOM_LAYOUT_Q_RE`（いちばん/もっと広い部屋・他の部屋・違う間取り・間取り図/室内写真を見たい）／除外 `OTHER_ROOM_SEARCH_RE`
  - 場面: `S11_other_room` を **S1 より先に**（candidate=property_check_result / check_pattern=`interior_photo` / timing=`now`＝受付宣言を挟まない）
  - 信号: `sceneSignalFallback`（`signal:scene_S11`）・`resolveBrainCheckPattern`
  - 案内文: `propertyCheckKindFor` が「物件確認した（募集状況）」側の interior_photo を返す（`AVAILABILITY_CHECK_KINDS`。ui_button も note も条件・交渉系とは別）
  - 画面: `BRAIN_CP_OK` と型に interior_photo
- **除外4つ**: 物件探しの依頼（「もっと広い部屋で探してほしい」＝条件変更）／**内覧希望（「別の部屋も拝見したいです」は S4 のまま**。既存テストの回帰で気付いた）／新しい物件の URL・画像が同時（S1）／こちらが物件を1件も送っていない会話
- S11 は確認の約束の場面ではない（`isConfirmationScene` に入れない）＝物件確認タスクも「確認させて頂きます」の誘導も起こさない
- 本番検証 8/8（YUMA・`analyzeConversation` を本番 DB に通す）: `action=property_check_result` / `check_pattern=interior_photo` / `scene=S11_other_room`、案内文は「AIX【物件確認した】→「室内写真を確認した」を押してください: …管理会社への空室確認ではなく、手元の資料から間取り図・室内写真を物件名とあわせて送る場面です」
- 設計知見: 「**『ありますか』は聞いている中身で行き先が変わる**。質問の形で場面を決めると全部 S1 に落ちる。分けるのは『何を聞いているか』の語」

## AIX【物件オススメ】に「現状伝えて・1件訴求」（探した現状を1文伝えてから物件カード）（竹内・2026-09-17・コミット e45e42cf）— 黄金ルール
- 竹内「AIXの物件オススメボタンに **現状伝えて1件オススメのピッカー**を作成。このような文を生成するようにする」
- **実送信**（ギガ賃貸 M さん 9/17 18:31）: 「大国町・本町・堺筋本町周辺全域からご条件に合った物件すべて探させて頂きましたところ**空室のお部屋で募集御座いませんでしたが、1件退去予定のお部屋で**Mさんご希望のご条件にピッタリなお部屋が募集に出ております😊！！／（空行）／🌟 エステムコート難波サウスプレイスVIラグジー／大国町徒歩7分の立地、トイレ独立している間取りのお部屋となります！！／お手隙の際にご査収ください😌！！」
- **作れなかった理由**: 既存5種類（初回・新着・送った中から・条件広げ・代替）はいずれも🌟始まりで、system に「**出力の最初の文字は必ず🌟であること。🌟より前に一切の文字を出力してはいけない**」があり、さらにサーバが生成後に**🌟より前を機械的に切り捨てて**いた
- **現状の型は実送信にある2つだけ**（創作した言い回しを持たせない）

  | チップ | 実送信 |
  |---|---|
  | 空室なし → 退去予定1件 | M さん 9/17（上） |
  | ご希望エリアに無し → 周辺で1件 | コトミさん 6/14「周辺の地域でコトミさんのご条件に合った物件探させて頂きましたところ東淀川区の物件となりますが1件オススメ出来るお部屋御座いました！！」 |
  | 自分で書く | スタッフの言葉をそのまま1文目に置く（こちらは文を作らない） |
- **仕組み**（`app/lib/recommendation-situation.ts`・テスト15件）: `buildSituationLine`（実送信の骨組みそのまま・エリア未入力なら前置きだけ落ちる）／`situationOpeningLine`（出口で置く1文・custom はスタッフの言葉のまま）／`hasSituationOpening`・`ensureSituationOpening`（🌟の前に無ければ足す・あれば触らない）／`buildSituationPromptNote`
- **配線**: ピッカーに6つ目（page.tsx）／AixModal にこのモードだけ「📋 探した現状」欄（チップ3つ＋エリア or 自由入力・任意）／aix/action は材料を userText へ・**「最初の文字は必ず🌟」を動的ブロックで上書き**（静的ブロックは触らない＝キャッシュの鍵を割らない）・🌟より前の切り捨てをこの型だけ止め、無ければ出口で足す（ログ `aix:situation-opening-added`）／aix-template-generate の続き文シナリオは比較型でも新着型でもない（nonCompareFallback）
- 設計知見: 「**固定フォーマットの絶対ルールに例外を足す時は、静的ブロック（共有キャッシュ）を触らず動的ブロックで上書きし、機械的な後処理を止めて出口で保証する**」

## お客様が送った PDF が保存されていなかった（アプリに出ない・判断もできない）（竹内・2026-09-17・友哉事例・コミット 4230f6aa → 98007948）— 黄金ルール
- 竹内「PDFお客さんから送られているのに、**判断できていない**。原因見つけて改善する。**公式LINEには表示されているが アプリには表示できていない**」
- **原因は入口**: `line-webhook` が `msgType` の text / image / sticker だけを処理し、**video / audio / file は else で `suggested_aix_meta` を消すだけ**だった（コメントに「video / audio / file は現状スキップ」と書いてあり仕様のように見えていた）
- **実データで一発で分かる**: 365日で messages の `[ファイル]` は **0件**（`[画像]` は836件）＝ファイルは1通も残っていない
- **何が起きたか**: 友哉さん 9/16 18:29 に「労働条件通知書_中谷友哉.pdf」が届いていたのに会話に無く、9/17 の下書きが「**在籍証明の作成、お願いできますと幸いです**」＝既に届いている書類をもう一度お客様に作れと言っていた
- **実データ（365日・書類の画像が届いた直後のスタッフ実送信53件）**

  | 形 | 件数 |
  |---|---|
  | 「お送りいただき／頂きありがとう」で始まる | **44件（83%）** |
  | 次にやる事を書く（お申込37・管理会社に共有6・確認させて頂きます5） | — |
  | 届いた書類の再依頼 | **0件**（4件の依頼はいずれも**別の**書類の追加） |
- **直し**（画像経路をそのまま写す）
  - 入口: `handleFileMessageSave`（`[ファイル] <ファイル名>` で保存・last_message・`__SHOWN__` クリア・property_check のキャンセル・applying 昇格まで画像と同じ）／`fetchAndUploadLineFile`（Content API → `file_url`）／ファイルが届いた会話でもブレインを1回動かす
  - 画面: 📄 のカード（ファイル名＋開く/ダウンロード・受信中・取得できず・保存期間終了）。本文は二重に出さない。realtime の UPDATE と受信直後のポーリングでも `file_url` を埋める
  - 判断: `app/lib/received-document.ts`（テスト10件）。`classifyDocumentName`（労働条件通知書・在籍証明書・源泉徴収票・給与明細・免許証…）／`buildReceivedDocumentNote`（既に届いている書類・もう一度お願いしない・お礼から入る）を generate-reply の材料に
  - `reply-context`: `[ファイル] 〜` はお客様の言葉ではない（意図の判定に使わない）／ファイルだけのターンは「情報が届いた」（お礼・了承ではない）
  - DB: `messages.file_url` / `file_name`（`migrate-schema` も同時更新）
- **本番検証で出たもう1つの穴**: `line-images` バケットは `allowed_mime_types` が画像のみ・5MB 上限で **PDF を弾く**（`mime type application/pdf is not supported`）→ 専用バケット **`line-files`**（public・25MB・PDF/Office/テキスト/画像）を新設。RLS は line-images と同じ3本
- 本番検証 8/8（保存の形・`file_url` の後埋め・画面の取得・PDF のアップロードと公開 URL・下書きが書類を再依頼しない×2）。**LINE Content API からの実ダウンロードだけは実物の PDF を送らないと確認できない**（要 竹内さんの1回のテスト送信）
- **9/16 に届いた友哉さんの PDF は復元できない**（保存されていなかったため）。以後に届く物から出る
- 設計知見: 「**『未対応』『現状スキップ』と書かれた分岐は仕様ではなく未完成の記録**。入口の取りこぼしは『その形が DB に何件あるか』で見つける」「保存先の制約（バケットの mime・サイズ）は本番で実際に置いてみないと分からない」

## AIX【物件確認した】退去予定は「いつから見られるか」を伝える・費用のマイナスの説明を入れない（竹内・2026-09-17・コミット e5f0fa2a）— 黄金ルール
- 竹内「**変に割引できる金額少ないや、費用かかる等いれない**し、**退去予定ともっと分かりやすくいれて、入居ちゃんと出来るようにする**。生成された文は文が分かりにくいし変な部分が出てお客さんからしたら意味が分からない」
- **AI 生成**（ジュネスニッコー1003号室）: 「お送りいただきました…1003号室、**現在募集中でご入居可能なお部屋**となっております！！／初期費用の御見積書同封させて頂きました😊！！／こちら9月27日に退去予定のお部屋となり、**割引出来る金額が少なく礎金もかかりますので初期費用はかなりかかってしまう形**となります！！」
- **実送信**: 「お送りいただきました…1003号室、**現在退去予定で募集中**となっております！！／初期費用の御見積書同封させて頂きました😊！！／こちら9月27日に退去予定のお部屋となりますので**9月28日以降ご内覧可能**となります！！／お手隙の際にご査収ください😌！！」
- **実データ（365日・スタッフ実送信）で線を引いた**

  | 形 | 「退去予定」を含む277通のうち |
  |---|---|
  | 費用のマイナスの説明（割引出来る金額が少ない・初期費用はかなりかかってしまう・敷金もかかります） | **0件** |
  | 退去日の翌日を内覧解禁日として伝えている | 67件（日付が具体的な通は**例外なく翌日**） |
  | 「◯月◯日退去予定のため、◯月◯日以降にご内覧可能です！！」 | 51件（最多の言い回し） |

  例: 9月27日→9月28日／8月31日→9月1日／9月30日→10月1日／8月末・8月下旬→9月1日／9月末→10月1日
- **根本原因**: 材料には「退去予定あり（募集中）（9月27日退去予定）」しか入っておらず、**その事実がお客様にとって何を意味するか**（翌日から見られる）が無かった。LLM はその余白を、同封した御見積書の数字から自分で作った意味（費用が高い）で埋めていた
- **仕組み**（`app/lib/vacating-notice.ts`・テスト14件）
  - `viewableFromVacancyDate` … 退去日→内覧解禁日（翌日）。末・下旬は翌月1日・中旬は21日・上旬は11日。年跨ぎ・閏年・全角・年号つきに対応
  - `stripNegativeCostTalk` … 費用のマイナスの文を**文ごと**落とす。向きの語（少な・かかってしまう・高く）が付いている時だけ＝「最大限割引しました初期費用の御見積書」「敷金礼金なしのため初期費用をかなり抑えてご入居頂けます」は残す
  - `ensureVacatingNotice` … 出口。掃除 →「募集中でご入居可能」を「**現在退去予定で募集中となっております**」に →「◯月◯日退去予定のため、◯月◯日以降にご内覧可能です！！」を締めの直前に。**足すのは退去予定が1件の時だけ**（複数件の実送信は箇条書きの「・〇〇 ※ 9月30日退去予定」で、物件ごとに内覧解禁日の行を足す形は実送信に無い＝`insertWhenMissing`）
  - `buildVacatingPromptNote` … 材料・指示（物件ごとの「◯月◯日退去予定 → ◯月◯日以降ご内覧可能」＋禁止の根拠つき）
- **配線**（`app/api/aix/action/route.ts`・4層すべて）: ①材料＝会話を合わせるの物件行に「→ ◯月◯日以降ご内覧可能」 ②指示＝会話を合わせる・自由生成の両方に指示ブロック ③出口＝`finalize` の `property_check_result` に `ensureVacatingNotice`（ログ `aix:vacating-notice`） ④固定テンプレ1件モードの `vacLine` を内覧解禁日入りの1文に
- 設計知見: 「**事実を渡すだけでは足りない。その事実が場面で持つ意味まで渡さないと、LLM は場にある別の材料から意味を作る**」「費用の話は向きで正誤が分かれるので、向きの語が付いている時だけ落とす」

## AIX の物件送付文に「返信の言い回し」を入れない（かしこまりました・全力サポート・外した条件）（竹内・2026-09-17・まりあ事例・コミット 28892793 → 637c02a3）— 黄金ルール
- 竹内「かしこまりました！って生成された文に入っているけど、文の構成としておかしいし、全力でサポートさせて頂きます。もこれ**返信の部分で使う部分**なので、AIXの物件ピックアップや、物件オススメに入らない文となる。ちゃんとお客さんの状況に合わせた言い回しを行う事」
- **AI 生成**: 「まりあさんお世話になっております！！／**かしこまりました！！**ペット可条件は外し、中央区・西区で西天満より南のエリアからWIC付き1LDKで…ピックアップさせて頂きました！！／**ご満足頂けるお部屋が見つかるまで全力でサポートさせて頂きます！！**」
- **実送信**: 「まりあさんお世話になっております！！／西天満より南のエリアから現在募集が出ているお部屋で…ピックアップさせて頂きました！！／お気に召されお部屋ご案内させて頂きます！！／**お手隙の際にご査収ください😌！！**」
- **実データ（180〜365日）で完全に裏付け**
  | 言い回し | 送付文362件のうち | 全体 |
  |---|---|---|
  | かしこまりました | **1件（0.3%）** | 1007件 |
  | 全力でサポート | **0件** | 276件 |
  | ご満足頂けるお部屋が見つかるまで | **0件** | 78件 |
  | 条件は外し／条件無し | **0件** | 1件 |
  | お手隙の際にご査収ください | 291件（80%） | — |
- **根本原因**: 同じまりあさんへの**返信**（これから探す約束）には「かしこまりました！！／ペット可条件は外し、…ピックアップして**お送りさせて頂きます**／全力でサポート」が実在する。AI は**直前の自分の返信の型を、役割の違う通（送りました報告）に持ち込んでいた**
- **仕組み**（`app/lib/aix-send-phrasing.ts`・テスト9件）: `stripReplyOnlyPhrases` を AIX の出口 `finalize` で `property_send` / `property_recommendation` の時だけ掛ける。①行頭の受諾の相槌は**本題を残して**落とす ②見つかるまでの宣言の行はまるごと落とす ③外した条件の断り書き（「〇〇条件は外し／条件無しで」）を落とす（「条件」の語がある時だけ＝「WICなしのお部屋」のような**物件の属性**は残す）④締めが無くなったら「お手隙の際にご査収ください😌！！」を足す（**物件ピックアップだけ**。物件オススメは使わない決まり）
- 指示層（`AIX_PROPERTY_SEND_RULES`）にも「この通は『送りました』の報告」「条件は言い換えて短く・外した条件は書かない」を追記
- 本番検証 3/3: 「YUMAさんお世話になっております！！／中央区・西区（西天満より南）のエリアから1LDK・WIC付きで…ピックアップさせて頂きました！！／お気に召されたお部屋駐車場の空き状況も確認させて頂きます！！／お手隙の際にご査収ください😌！！」
- 設計知見: 「同じ言い回しでも**通の役割**（約束か報告か）が違えば正誤が逆になる。禁止語の一覧ではなく出口を通の種類で分ける」

## 謝られた時は「かしこまりました」ではなく受け止めから入る・物件ピックアップか返信の2択（竹内・2026-09-17・慶次事例・コミット 83f12da4）— 黄金ルール
- 竹内「ここでかしこまりましたは文としておかしいし、ここはお客さん受け入れる。全然です！等。それか物件を送る形となるので、AIX物件ピックアップか、返信の2択でセットする形とする」
- 慶次（イエヤス）17:07 こちら「かしこまりました！！／敷金礼金無しのお部屋で審査通過しやすい独立系保証会社採用のオススメできるお部屋探させていただきます！！」→ 17:40 お客様「**本当にご無理を言いまして申し訳ありません。／よろしくお願い致します。**」→ AI 下書きも「かしこまりました！！」で始まっていた
- **実データ（365日）で線を引いた**
  - **謝罪だけ**（新しい依頼なし）→ 受け止め: 「とんでもございません」16通・「全然大丈夫です」12通
  - **謝罪＋依頼**（「6件お調べして頂きたい」「保証人不要も追加でお願いします」「内覧をキャンセルさせていただきたい」）→ 「かしこまりました」＝受諾の言葉
  - 決め手: **同じ慶次さんの会話**で過去に「ご無理を言いますが、よろしくお願い致します。」→「**とんでもございません😊！！**／慶次さんにオススメできるお部屋ピックアップ出来次第お送りさせて頂きます！！」と返していた
- **仕組み**（`app/lib/apology-ack.ts`・テスト7件）: `resolveApologyOnly`（謝罪あり＋依頼なし。依頼の語は「〜して頂きたい」「〜させていただきたい」のように間に語が挟まるので 0〜6字の隙間を許す）／`ensureApologyOpener`（先頭行が受諾の語だけなら「とんでもございません😊！！」に置き換え。挨拶行の次も見る・本題が続く行は触らない）／材料＋出口＋**修正ループ後の掛け直し**（挨拶の強制置換が戻すため）
- **2択**: `two-choice.ts` に `apology_entrust`（謝罪と「よろしくお願いします」。行が分かれるので改行も跨ぐ）。条件の変更が一緒でも2択にする。内覧・申込が決まっている時は出さない。返信の方向ラベルは「**受け止め**」
- 本番検証 3/3: 「**全然です😊！！**／慶次さんにご満足頂けるお部屋が見つかるまで全力でサポートさせて頂きます！！」
- 設計知見: 「開口語は『依頼か謝罪か』で分ける。手本は**同じ会話の過去の実送信**にあることが多い」

## 内覧の時間を伝えたらカレンダーに【確保】（AIX だけでなく手打ち・AI の返信でも）（竹内・2026-09-17・Hina 事例・コミット 42479169）— 黄金ルール
- 竹内「まだ決まっていない場合、このように【確保】と時間入れてカレンダーにいれる。そうするとカレンダーで別の予定が入らないように確保する事が出来るから」
- Hina 9/16 18:51「18:00からのお部屋ご案内ですと2、3件程となりますので…ご案内希望のお部屋はどちらになりますでしょうか！！」＝**物件は未定だが 18:00 の枠は押さえたい**。従来【時間確保】は AIX【内覧日調整】を押した時しか作られず、手打ちだとカレンダーが空いたまま＝他のお客様に同じ枠を出せた
- **拾い方**（`parseViewingHoldFromReply`）: 日付（9/18・明日・本日）があればその日／無ければ「**送った時刻より後なら当日・過ぎていれば翌日**」（18:51 に「18:00から」＝翌日 9/17 18:00）。同じ文に案内の申し出（ご案内・内覧・お部屋を見る）がある時だけ。営業時間・連絡の約束・完了の話は拾わない。「18:00」「16:00〜18:00」「15時から」「18時半から」「14時〜16時」に対応（裸の数字「2、3件程」は時刻にしない）
- **作らない条件**: 既に決まっている内覧（確保でない viewing の予定）が同じ会話にあれば作らない＝「まだ決まっていない場合」だけ押さえる
- タイトルの先頭に**【確保】**（一覧で一目で分かる。【今日中】と同じ形）。判定は従来どおり notes 先頭の【時間確保】＝表示の印と判定キーを分ける
- 実データ（30日）: この条件に当たる文は102件・31会話。サンプルは全て内覧の時間の話
- 設計知見: 「押さえるべき枠は AIX を押した時ではなく**その事を伝えた時**に作る。入口が違っても登録は1つの関数」

## AIX【物件確認した】室内写真を確認した に物件名（竹内・2026-09-17・Hina 事例・コミット 7780fa76）
- 竹内「室内写真を確認したピッカー押した時、物件名をいれれるようにする。そうしたら物件名と（室内イメージ）が送られるようにする」
- Hina 22:27 の送信は「（室内イメージ）／URL」だけで、会話に複数物件が並ぶとどの部屋の写真か分からなかった（物件名は次の通で初めて出る）
- **直し**: 物件名の欄を URL・写真の**共通**（一番上）に移し、URL の時も送信文の先頭に付ける → 「グリーンヒルズ 305号室／（室内イメージ）／https://…」（入れなければ従来どおり）
- 会話でスタッフが送った物件名（🌟〇〇 305号室・【〇〇 305号室】）を**候補チップ**で出す（打たせる前に会話にある事実から選ばせる。抽出は `extractPropertyLabels` に1本化）
- 物件名を入れた時は送信時の記録に残す（`lastCheckPropNames` / statuses=`interior_photo`）＝ブレインが「この物件の室内写真は送付済み」と読める
- 実データ（1年・「（室内イメージ）」の実送信）: これまで物件名を頭に付けた例は無く、今回が新しい型

## 意味の通らない「ご案内させて頂きます」を入れない・同じ締めの文を繰り返さない（竹内・2026-09-17・あや事例・コミット bf381bec → ede4bebd）— 黄金ルール
- 竹内「ご案内させて頂きますとは、意味がわからない文なので、いれない。お部屋案内とかなら良いけど、こんな感じで無理やり入れない」／「最後の文は前にも使ってるので、出来る限り全く同じ文を言わない（使っていたら）コピペと思われてしまう為」
- **何が起きたか**: あや 9/16 17:42 にスタッフが「**お部屋お気に召されましたら、実際にお部屋**ご案内させて頂きますのでいつでもお気軽にご連絡ください😌！！」を送信 → 22:17 の下書きが同じ型から**案内する対象だけを落として**「気になる点等出てきましたら**ご案内させて頂きますので**、いつでもお気軽にご連絡ください」に接ぎ木（何を案内するのか不明）。実送信は「ご案内」を削った形
- **実データ（1年）**: 「ご案内させて頂きます」755通。条件節つきは**全て**「お気に召されましたら／よろしければ」＝物件を気に入ったら で、対象（お部屋・物件名・時刻）が必ずある。**「ご案内」と「ご連絡ください」が同じ文にあり対象の語が0の文は0件**（＝スタッフは書かない形）
- **仕組み**（`app/lib/reply-phrasing.ts`・純関数・テスト12件）
  - `stripPointlessGuidance`: 締めの文（ご連絡ください等）に混ざった対象の無い「ご案内させて頂きますので、」の**節だけ**を落とす。対象・時刻・物件名・「一緒に」「改めて」があれば触らない
  - `closingSentence` / `findRepeatedClosing`: 繰り返しを見るのは**締めの1文だけ**。定型（お手隙の際にご査収ください・日割家賃の注記・何卒・箇条書き・御見積書同封）は数えない
  - `buildAvoidRepeatNote`: この会話で既に送った言い回しを材料で渡す（相槌・挨拶・定型は除く）
- **定型と締めを分ける根拠**（実データ180日・同じ会話で2回以上使われた文の上位）: お手隙の際にご査収ください 145会話／※ご入居日によって日割家賃が発生致します 69／何卒よろしくお願い致します 49／・敷金礼金なし…（物件カードの箇条書き）38／🌟最大限割引しました初期費用の御見積書同封させて頂きました 27 ＝**繰り返される文の大半は定型**。全文を見ると送るたびに誤警告が出る
- **4層**: 材料（既に送った言い回し）→ 指示（同じ文を繰り返さない）→ 出口（`stripPointlessGuidance`・validate の後と**修正ループ通過後の両方**）→ 検査（`REPEATED_SENTENCE` warning・送信は止めない）
- 本番検証 3/3: 「あやさん気になる点等出てきましたらいつでもお気軽にご連絡ください😌！！」＝実送信と同じ形
- 設計知見: 「AI は前の返信から**対象だけ落として型を接ぎ木する**。実データで『その言い回しが成立する条件』を数え、0件の形だけを出口で落とす」

## AIX【物件確認した】保証会社の欄を見積書の下に・種類に合った説明文（竹内・2026-09-17・YUYA 事例・コミット b278cc6a → 93710a50 → 4b3c7395）— 黄金ルール
- 竹内「保証会社名は見積書の下に項目いれて、そこに保証会社名入れれる形とする。ここで保証会社について説明された文が生成されるようになる」／「保証会社の説明の位置の場所は物件毎なので、位置を上にあげる」
- **直した実害**: 旧実装は AixModal が生成文の**末尾**に `〇〇という保証会社使用しており、クレジットカードの滞納歴で審査する中級程の保証会社となります！！` を**種類に関わらず**足していた（7/10 の信販系の実文を固定で流用）。独立系（審査が緩い）の物件にも信販系の説明が付き、事実と逆を伝えていた（実データ1年: この言い回し1件・「独立系」45件）
- **位置**（実送信9件・例外なし）: `御見積書同封させて頂きました → 保証会社 → 締め（お手隙の際にご査収ください／内覧・申込の誘導／他N件募集終了の案内）`。保証会社は**その物件の情報の一部**なので物件ブロックに属する
- **文**（種類ごと・スタッフの実送信そのまま・`app/lib/guarantor-companies.ts` の `GUARANTOR_CHECK_SENTENCE`）
  - 信用系（credit）: 「〇〇という信用系の保証会社を使用しており、クレジットカードの滞納歴で審査する保証会社となります！！」（9/16 YUYA）※2026-09-26 以降: credit は「信販系」と書く・信用系は別の種類（K-net）＝冒頭の「保証会社の知識はマスタ1本」の節
  - 独立系: 「〇〇という独立系の保証会社を使用しており、審査基準が緩くかなり審査通過しやすいお部屋となります😊！！」（6/29）
  - LICC系: 【保証会社について】と同じ言い回し（独立系に比べると審査基準は上がるが信用情報を重視しない）
  - 2部屋とも同じ会社: 「こちら2部屋とも〜」（7/21）／会社が分かれる: 物件名を頭に付けて1行ずつ
  - ※ credit の呼び名はこの場面だけ「**信用系**」（一覧の AIX は「信販系」）。同じ会社でも場面で呼び名が違うのは実データどおり
- **画面**: 物件カードの**見積書の直下**に「🏦 保証会社」欄（会社名＋種類チップ）。名前を入れると種類が自動（`resolveGuarantor`・表記ゆれも名寄せ）、会話に出ていれば「会話から: 〇〇」の候補ボタン。旧「🏢 保証会社について説明」（カード共通・1つの名前）と折りたたみの中の「保証会社タイプ」は廃止して一本化。画面だけが持っていた11社の別リストも lib に寄せた
- **入れたバグと直し**: 位置を直す時に `estimateSection` の中へ移したのに本文側の `${guarantorSectionMulti}` を消し忘れ、複数件で**説明が2回**出た（4b3c7395）。検証スクリプトが順序しか見ておらず見落とした → **出現回数まで数える**ように直した
- 本番検証 6/6（1件＋他1件募集終了／独立系（種類は名前から自動）／2件同じ会社／2件で会社が違う／保証会社なし／2件で保証会社なしの改行）。テスト37件
- 設計知見: 「本文に足す説明の位置は末尾ではなく実送信の並びで決める・1件用と複数件用の組み立てが別なら両方直す」

## AIX のプロンプトキャッシュ／API 消費の点検と改善（竹内・2026-09-17・Fable5 Workflow 23＋8エージェント・コミット 748b2df1）
- **実装済み（748b2df1）**: 手順1（共通 prefix の自動分割）・2（DB ルールを global/action に分離）・4（計測列 action/conversation_id/sys_key_full・migrate-schema・本番 DB 適用済み）・5（Haiku 経路は cache なし・aix-template-generate の 1h を外す・物件オススメは 1h 維持）・6の一部（カバーレターの accountName を dynamic へ・mgmt/app のテンプレート変数を dynamic へ）。**未実装**: 手順3（global 113件の絞り込み＝品質判断は竹内さん）・1b（generate-reply と先頭を1バイト同一にする）
- **仕組み**: `app/lib/aix-system-blocks.ts`（SystemSpec = shared 1h → semiStatic 1h → routeStatic 5m/none → dynamic。文字列で呼ばれたら `splitSharedPrefix` が共通 prefix を自動で shared に。1,500字未満は cache_control なし。結合すれば従来と同一文字列＝テストで固定）／`fetchPromptRulesSplit`（global は5分メモリキャッシュ・order に rule_key）／`llm-usage-recorder` が `x-sumora-llm-action` / `x-sumora-llm-conversation` を読んで Anthropic に送る前に取り除く
- **本番実測（YUMA・5回・生成のみ）**: 物件確認した会話合わせ 初回 bp3・unc **8.3k**（旧 24〜32k）・w1h 53.6k・w5m 7.8k → 2回目 read 61.4k・write 0／物件ピックアップ会話合わせ 初回 **read 41.7k**（別経路でも共通部 hit）・w1h 12.1k（global）／追客 初回 read 53.8k・write 0。action/conversation_id 全行あり。副作用なし（line_tasks・aix_usage_logs 0・aix_generate_log は片付け済み）
- **3日後に見る**: llm_usage_logs を action 別（テスト連打除外）で base_equiv 合計・w1h 合計。目標: 会話合わせ系 3.85M→2.5M 以下・1h write 1.14M→0.3M 以下
- **判断の記録**: pcr 会話合わせは exclude keys に global のルール（PROP-URL-REPLY-001）があるので global が1行短い別鍵を許容（最も呼ばれる経路で自分で温まる）／Haiku 経路（カバーレター等）は hit 37% < 損益分岐 53% で cache なし／既存 fetchPromptRules は1クエリのまま（generate_reply は上限 200 に掛かり、2クエリに寄せると届くルールが変わる）
- **Workflow の落とし穴**: スクリプトのテンプレート文字列内で `\${` と書くと展開されて ReferenceError（移行3件が落ちた）。変数名だけ書くか単引用符に逃がす。resume で土台はキャッシュ再利用できた
- 竹内: 「AIXで送信する際プロンプトキャッシュできていない部分がある可能性がたかい。AIXの物件オススメ等で文送る際等に大量にAPI消費している可能性高い。また見積書送るときも多い」
- 実測（llm_usage_logs 3日・status=200）: `/api/aix/action` 203回・uncached 平均 **16k**（generate-reply は 6.4k）・**cache 区切り 1.0**（generate-reply 1.6）・hit 55%・sys_key 20種
- **無駄の場所は見積書でも物件オススメでもなく「会話を合わせる」系 11 経路**（物件確認した・ピックアップ会話合わせ・申込へ・内覧へ・初期費用説明 等＝sys_key e84584f5・98回・aix/action 入力費の **72%**）。原因3つ:
  - A. 共通部（GENERATION_SYSTEM+SMORA_COMMON_RULES ≈41.7k tok）を 11 経路が「末尾に固有文を足した**1ブロック**」で別々にキャッシュ → 経路が変わる・デプロイのたびに 43k を 2.0x で書き直し（3日 write 25回・1.10M tok）
  - B. DB ルール（fetchPromptRules global 113件 ≈12k＋action 別 3〜11k）が**キャッシュ外の dynamicSystemSuffix** に入り毎回 1.0x（hit 時でも uncached 24〜32k/回・3日 2.40M＝最大項目）
  - C. 3日の uncached の **57〜65% は開発テストの連打**（同一入力±5 が2分内 116/182回。09-15 22:47〜22:55 JST の30秒間隔 17〜21回は生成ログなし・出所不明）
- 竹内さんの体感との照合: **物件オススメ**（19回）は静的 34,704 が全回同値・miss は全て >1h＝構造は正常で 1h が最善（ただし 58% が DB ルール）。**見積書送る**は aix/action の**約2%**（OCR 5種は system <1,024 tok でキャッシュ対象外＝画像が本体・カバーレター Haiku 23k は 6回中4回 write で損だが 3日 $0.22）。「多い」の正体は同じ会話で走る「物件確認した×会話を合わせる（御見積書同封）」の 24〜31k uncached×作り直し
- 1送信あたりの LLM 呼び出し（AIX 系全ルート・±3分）: 内覧へ 3.0回 $0.31／物件ピックアップ 12.6回 $0.27／物件確認した 8.0回 $0.25（作り直し率 3/5）／物件オススメ 9.6回 $0.22（extract-property-info 5.6回）／見積書送る 5.8回 $0.14／申込へ 2.7回 $0.12
- **直す順番（費用対効果順・未着手）**
  1. `callClaude`（route.ts:783-790）で `${GENERATION_SYSTEM}\n\n${SMORA_COMMON_RULES}\n\n` 始まりなら prefix を第1ブロック（1h）・残りを第2ブロックに**自動分割**（11 呼び出し元は触らない・出力不変）→ 確実分 ≈$1.7/3日＋デプロイで共通部を書き直さなくなる。1b: generate-reply の先頭（priorityOrderNote+GENERATION_SYSTEM）と1バイト同一にすれば 25回中 21回 read（≈$3.4/3日）だが promptOverrides.generationSystem で静かに壊れる恐れ → YUMA で比較してから
  2. `fetchPromptRules` を {global, action} に分け、global を全 AIX 共有の準静的ブロック（1h）・action 別を 5m ブロックに（区切り 3）。対象 pcr/app/psm/mp/followup/cb/pf/gi/moveIn。対象外: property_send 固定型（hit 42% で 1h は損）→ ≈$0.6〜1.0/3日。順序変更あり（YUMA で比較）
  3. 注入量を減らす: global 113件（08-12 から不変・generate_reply 世代の全文）を AIX 向けに絞る／getKnowledgeForState の component 3〜4回並列呼び出しの重複／recentHistory 20→必要分 → ≈$1.2/3日（品質判断は竹内さん）
  4. 計測: llm_usage_logs に action / conversation_id 列（x-llm-action ヘッダ・**migrate-schema 同時更新**）、テスト連打の出所特定、line-reply-prompts.ts の編集は1日1回にまとめて本番へ
  5. TTL 経路別: 1h 維持＝共通ブロック・物件オススメ／5m かなし＝Haiku 4経路（カバーレター・内覧前挨拶・待ち合わせ・日時抽出）・aix-template-generate（74k write・3日1回・read 0）→ ≈$1.1〜1.5/3日
  6. 小: 物件確認した会話合わせの作り直しだけ user に 5m 区切り／カバーレターの accountName を dynamicSuffix へ（sys_key 統合）／mgmt 系・application_push の動的文（proxyResult・hasEst）が静的内
- **直さなくてよい**: 見積書 OCR 5種の統一（元々キャッシュ対象外・保守目的のみ）／物件オススメの構造／property_send 固定型の DB ルール 1h 化／全 AIX の user 側 cache_control（純損）／extract-property-info・log-aix-usage・customer-summary（合わせて 2〜3%）
- **効いたかの確認**: cache_breakpoints 1.0→2（手順2後 3）・cache_write 42〜47k→≤10k・別経路初回でも cache_read ≥41.7k・cache_write_1h=cache_write／pcr hit 時 uncached 24〜32k→7〜12k／基準値 SQL は LAG で同一入力±5・2分内を除いた base 換算（uncached×1＋write×2＋read×0.1）を sys_key 別に
- 設計知見（汎用）3件 INSERT 済み: 「共通 prefix は最初の独立ブロック」「TTL は鍵を共有する呼び出しの間隔で決める（1h 損益分岐 hit 53%・5m 20%）」「費用の点検はテスト連打を除いてから・ログに action/conversation_id」

## SUUMO 以外のポータル（オトリ広告）について聞かれたら決まった説明を出す（竹内・2026-09-16・YUYA 事例・コミット acc8e95b）— 黄金ルール
- 竹内: 「今回ニフティのことでお客さんから聞かれていた。SUUMO以外のポータルサイトはオトリ広告等があるので、このような文を生成する。聞かれた場合」
- 事例 YUYA: 15:34「こちらの物件**ニフティ**で価格更新(9/13付)されてたのですが、募集終わってるか専任物件でしょうか？」→ 19:35 こちら「お送り頂きました2件…現在募集に出ていないお部屋となっております！！」→ 19:37 お客様「そうですか。。ありがとうございます！」→ **19:38 スタッフ（手打ち）**でオトリの説明。さらに 19:40「SUUMOかホームズで見るのがいちばんおとり物件がすくないですか？」→ 22:05 に別の型の回答
- **実データ（180日・「オトリ」を含む実送信4件）で場面は2つ**
  - ①**SUUMO 以外のポータルの物件が募集終了** → 「〇〇等のポータルサイトは終了したお部屋を、お客様ご来店頂く為のオトリ物件として掲載されている場合御座います！！／SUUMOですと掲載のルールが厳しく、実際募集されている物件が掲載されております（2週間毎の更新となりますので掲載終了している場合御座います）／〇〇等で募集されているお部屋もお送り頂きますと、募集状況確認させて頂きますので、お気軽にお送りの程よろしくお願い致します😌！！」
  - ②**どのサイトを見ればよいか** → 「SUUMO、ホームズがオトリ物件が少ないポータルサイトとなります！！／それ以外のポータルサイトではオトリ物件や、募集終了しているお部屋がそのまま掲載されている可能性が高いです。／SUUMOが最もオトリ物件が少ないので、SUUMOでお部屋を見て頂くを推奨させて頂きます😊！！」
- **仕組み**（`app/lib/portal-notice.ts`・純関数・テスト7件）: `PORTALS`（SUUMO・ホームズ＝オトリが少ない側／ニフティ・アットホーム・ピタット・賃貸EX・カナリー）／`resolvePortalQuestion`（otori_explain / which_site / none）／`buildOtoriExplain`（**ポータル名だけ差し替え・他は実送信そのまま**）／`ensurePortalNotice`（generate-reply の出口で足す。既に主旨があれば触らない）
- **落とし穴（直した）**: ポータルの判定を URL 込みでやると、ニフティの URL に含まれる `homesf_` `suumof_` を**ホームズ・SUUMO と誤読**する（お客様が使っているのはニフティ）→ **URL を除いた本文**に語を当てる
- **SUUMO しか使っていないお客様には出さない**（SUUMO 用は「SUUMO掲載期間2週間となりますので、条件の良いお部屋はその間に募集終了する可能性御座います」＝物件確認したの文が担当）
- **本番検証（9/17・YUYA の実場面を generate-reply に通す・各2回×4回）で見つけた4つの穴と直し**（967718cb → bd27cef0 → 7282de1c → 887bb1a9）
  - 1回目: LLM が**逆の説明**を書いた（「SUUMOやホームズも…おとり物件かどうかはサイトによる差はあまりございません」2/2）。旧ガード「オトリの語があれば足さない」が素通し → 「オトリ」を含む行を落として決まった文に置き換え
  - 2回目: 「オトリ」の語が**無い**逆の説明（「サイトによる差はあまりございません」）が残って矛盾した1通に／「比較的オトリ物件が少ない…」を部分一致で「既にある」と誤認 → **ポータル名・「ポータル/サイト」を含む行は全部落とす**（決まった文がその全部を担う）＋指示層 `buildPortalPromptNote`（「本文には書かない」）
  - 3回目: LLM が決まった文の**1行目だけ**書いて残り2行が入らない → `hasFullNotice`＝**全行そろっている時だけ「既にある」**（絵文字・記号は後段で落ちるので外して比べる）
  - 4回目: 出口で足した後に **final-check:revision が走り**「比較的オトリ物件が少ない…」に書き換え（Vercel ログ: 最終チェックが決まった文を **RULE_VIOLATION** と指摘）→ 検査層 `isPortalNoticeSentence` で **evidence が決まった文の中なら指摘を免除**（AIX_BOUNDARY_MEETING の免除と同じ場所）＋修正ループ通過後（顧客名の最終防衛線の位置）に `ensurePortalNotice` を**掛け直す**
  - 結果: ①2/2・②2/2（決まった文の全行あり・LLM 独自のポータル文なし）。ログで免除が効いたことを確認（`[portal-notice] 最終チェックの指摘を免除`）
- **教訓（汎用）**: 「出口で決定論の文を足す」だけでは足りない。**出口の後に LLM が走る経路**（接地修正・フィードバック再生成）があるので、①検査が決まった文を指摘しない免除、②修正ループの後の掛け直し、③指示層で「書かない」、④出口で LLM の同種の行を全部落とす、の4層で揃える。「既にある」の判定は**決まった文の全行**でしか当てない（部分一致は LLM の弱めた文を通す）
- 設計知見: 「決まった説明は場面を決定論で判定し、文はスタッフの実送信そのまま出す」「決定論の文は検査の免除・修正ループ後の掛け直しまで揃える」（出口の決定論／汎用／ポータル）

## AIX【物件確認した】物件なかった に「物件名表示」— お客様が送ってくれた物件を1タップで入れる（竹内・2026-09-16・YUYA 事例・コミット 8ddf846c）
- 竹内: 「物件名表示ボタンつくって、押したらお客さんが送ってくれた物件が表示されるようにする。それで会話を合わせるボタンおしたら物件名が入るようにする」
- 事例 YUYA: 13:27 お客様が SUUMO の共有文「募集終了て言われた物件がSUUMOで即入居でありますが見落としとかではないですか？／**プルス新北野 3階**／https://suumo.jp/…／by SUUMO」→ スタッフの返信 13:37「**プルス新北野**ですが不動産業者が見る事が出来る物件掲載情報確認しましたところ、募集されていないお部屋となります！！」。**物件名は会話に書かれている**のに、画面は手打ちかスクショを選んで AI に読ませるしかなかった
- **実データ（120日・お客様の URL つき発言）の共有文は3種類**
  - A. **SUUMO**「プルス新北野 3階 / URL / by SUUMO」→ URL の直前の行が物件名＋階（**取れる**）
  - B. **ニフティ**「地下鉄堺筋線 恵美須町 徒歩5分 / 1R 5.2万円 / [詳細] / URL」→ 駅・徒歩・間取り・家賃だけで**物件名が無い**
  - C. **athome**「物件名：大阪市旭区 太子橋１丁目（太子橋今市駅）2階 １ＬＤＫ」→「物件名：」の値（**取れる**）
- **仕組み**（`app/lib/customer-property-names.ts`・純関数・テスト7件）: `customerSharedPropertyNames`。名前は末尾の「N階」を外し、表示（label）には残す。**B は候補にしない**（設計知見「共有文の駅名・徒歩分で物件を呼ばない」＝`shared-property-ref` と同じ考え）。「堺筋本町 1LDK 6階」のような駅名＋間取りの行も物件名にしない（間取りを含む行は安全側で捨てる）。同じ名前は1つ・新しい順・最大5件
- 画面: 候補があれば「🏠 物件名表示（お客様が送った物件 N件）」→ 候補（物件名＋**お客様が送った時刻**）をタップで物件名欄に入る。物件名は既存の `body.property_name` でそのまま生成へ（会話を合わせるにも反映）
- **順番の型**: スタッフに入力させる前に**会話に既にある事実**を候補で出す。会話にも記録にも無い事実（画像でしか渡っていない号室＝カイナ事例）だけ1欄入れてもらう
- 確認: 実会話4件（YUYA=「プルス新北野」1件／他3件は0件で誤検出なし）
- 設計知見: 「スタッフに入力させる前に『会話に既にある事実』を候補で出す」（UX／AIX／汎用）

## 申込の情報を受け取った返信は「はい😊！！」で始めない／18時以降は「明日確認してご連絡」／その約束は明日の午前に置く（竹内・2026-09-16・💜 さん事例・コミット 885055aa）— 黄金ルール
- 竹内: 「AIX申込へ 会話を合わせるでこの場合で、はい😊！は文としておかしい。実際に送った文のように 18:00以降の場合、管理会社営業時間外なので このように明日確認して連絡入れる旨いれる。そしてカレンダーには明日連絡午前中に必ず入れるようにする」
- 事例 💜（60547092）: 19:15 お客様が緊急連絡先（お母様のお名前）を送付 → AIX【申込へ】会話を合わせるの生成（`aix_generate_log`）は「**はい😊！！**／お母様のお名前お送り頂きありがとうございます！！／頂きました緊急連絡先情報でお申込み進めさせて頂きます！！／**審査結果分かり次第ご連絡**させて頂きますので、何卒よろしくお願い致します！！」。実送信（19:20）は「はい」が無く、締めが「**管理会社営業時間外となりますので、明日無事1番手でお申込完了しているか確認出来次第ご連絡させて頂きます！！**／何卒よろしくお願い致します！！」
- **実データ**: ①申込の情報（緊急連絡先・勤務先・続柄…）を受け取った後の返信 **92件中「はい」始まりは2件**（2%）＝この場面の開口語ではない ②「営業時間外」を含む実送信 **14件**（180日・18時台2/19時台4/20時台1/21時台2/23時台1/0時台1）。型は「管理会社営業時間外となりますので、明日〜確認出来次第ご連絡させて頂きます！！」
- **仕組み**（`app/lib/after-hours.ts`・純関数・テスト8件）: `isMgmtAfterHours`（18:00〜翌9:00＝返信生成の管理会社ノートと同じ営業時間）／`AFTER_HOURS_APPLY_LINE`（実送信そのまま）／`ensureAfterHoursApplyLine`（「審査結果分かり次第ご連絡」の締めを置き換える＝**申込完了の確認が先**。無ければ「何卒よろしくお願い致します」の前に足す・既に営業時間外や明日確認の主旨があれば触らない）／`stripLeadingBareAck`（先頭の**裸の**「はい😊！！」の行だけ落とす。「はい！！ご案内可能です」のように同じ行に本題がある時は触らない）
- 適用: `aix/action` の application_push の**3経路**（会話を合わせる・base_message 適応・通常生成）の出口に `applyReplyFinish`。開口語を落とすのは直近のお客様の発言が申込の情報の時だけ（`APPLY_INFO_SENT_RE`）
- **カレンダーは「やる時刻」に置く**（`promiseStartAt`）: 「明日／翌営業日／朝イチ」と約束した【必ず】の行は翌日の **10:00（JST）**。旧は約束した 19:20 のままで、翌朝やることが当日の夜の一覧に埋もれていた。既存の ev552（💜・番手の確認）も 9/17 10:00 に直した
- **3つを分けて考える**（設計知見）: 開口語は**場面**で決める／時刻で変わる事実（営業時間）は**出口の決定論**で入れる（LLM は材料を持っていても使い分けない）／約束の置き場所は**いつやるか**で決める
- 設計知見: 「時刻で変わる事実（管理会社の営業時間）は生成の出口で決める — 開口語は場面で、約束の置き場所は『いつやるか』で」（穴:G1／出口の決定論／汎用）

## AIX【見積書送る】がテンプレート一覧に飛ぶバグ — 入口は1つの関数にまとめる（竹内・2026-09-16・H さん事例・コミット 286c2712）
- 竹内: 「ここで出てくる見積書ボタンおしたら、テンプレートに飛んでしまうバグがおきる。押したらAIXの見積書送るから、送る形とする」
- 原因: AIX【見積書送る】の入口が**3か所にコピー**されていて、行き先がバラバラだった
  - AIX メニューの「見積書送る」→ 見積書ピッカー（1件＝画像を読み取る／複数）＝**正しい**
  - ブレインのカード（`runBrainAix` の `estimate_sheet` 分岐）→ `setShowTemplateModal(true)`＝**テンプレート一覧**（スクショのバグ）
  - P4.5 バナー「AIX 見積書」→ 同じくテンプレート一覧
  - 「やること（見積書対応中）」の作成もメニューとバナーで別々に書かれ、ブレインのカードからは作られていなかった
- 見積書は**画像を読み取って自動計算する AIX**（ブレインの指示文にも「金額の手打ち・AI生成はNG」）なので、テンプレートの文面選択では送れない
- 直し: `openEstimateFlow()` を1つ作り、3か所とも呼ぶだけに（activeAixFlow のセット → やることの作成 → 見積書ピッカー → 1件なら `openAixWithImagePicker` で画像選択・複数なら `openAixDirect`）
- **今後の型**: AIX を1つ足す時は「AIX メニュー・ブレインのカード・誘導バナー」の3つの入口が**同じ関数**を呼ぶ形にする。コピーで増やすと、後から直した1か所だけが新しくなり残りは古い行き先のまま静かに残る（ラベルは正しいので押すまで気付かない）
- 設計知見: 「同じ AIX の入口が3か所にコピーされ、2か所だけ古い行き先のまま残っていた」（UX／AIX／汎用／穴:G5）

## 約束の【必ず】を会話画面・一覧に出し、要件に「何を」を残し、閉じ方を要件で照合する（竹内・2026-09-16・𝒮❦ 事例・Fable5・コミット b24cfa6b/1be84b4d）— 黄金ルール
- 竹内: 「こんな約束絶対に逃してはいけないので【必ず】といれてカレンダーに入れる形とする。そうすればスタッフの抜けがないから」
- 事例 𝒮❦（イエヤス・d3a56a97）: 10:27「改めて管理会社に11月中旬でのご入居が可能か交渉頂きます！！／確認出来次第ご連絡させて頂きます」→ 行 ev 529 は遡り登録で存在したが「管理会社の確認→ご連絡／約束: 「確認出来次第」」で**中身が読めず**、会話画面にも一覧にも出ず、18:37「ありがとうございます」でブレインが AIX要対応を brain_no_aix で消していた
- **Fable5（調査4方向→反証17→統合・25エージェント）の結論**: 生の経路は本番で動いている（反映後の約束6件は6件とも【必ず】行あり）。穴は3つ
  1. **届かない**（high）: 見える場所がカレンダー画面と翌朝の日報（7日で無言で落ちる）だけ → `page.tsx` に `openPromises`（30秒ポーリングに相乗り・カレンダー画面と同じ条件）。会話画面の先頭に**赤帯**（要件・約束の文・押す AIX・経過日数・タップで `promiseAixActionOf` の AIX を開く）、一覧と Brain View に「🔴必ず N日」。`calendar/page.tsx` の期限切れ繰り越しはどの日を開いても先頭（旧: 今日だけ）。`morning-report` は7日超も件数を末尾に
  2. **中身が無い**（high）: 旧 CONFIRM_OBJECT_RE は「誰に（管理会社・オーナー）」と「何を」が1本で先に出た語が勝つ（実データ object=管理会社 21件中 **20件**は本文に中身あり・3件は報告文の誤分類）→ `CONFIRM_TOPIC_RULES`（何を＞誰に・言い回しを1つの要件名に: 入居時期／保証会社／番手／初期費用／退去時費用／設備…）・`detail.sentence`（約束の文・jsonb で列追加なし）・`LEDGER_CONFIRM_REPORT_RE`（〜とのご連絡がございました は報告）。notes 2行目は約束の文。AIX の案内は要件で出し分け（条件・交渉→【確認した（条件・交渉）→入居時期】／募集状況・番手→【物件確認した】。実データ: 入居時期の約束の後に募集状況の AIX が押された例は0）
  3. **閉じ方が雑**（high）: 要件1語の文字一致（不一致15件中14件が「相手 vs 話題」）→ `planPromiseCompletion` は AIX の `check_pattern`→要件名（`confirmTopicForCheckPattern`）で照合、相手の語はワイルドカード、条件の確認は物件・御見積書の送付で閉じない（募集状況・番手は従来どおり）、募集終了・別部屋の報告で物件名の無い御見積書の約束を閉じる（ev520 型）、「で次第」の打ち間違いも外の出来事待ち（ev526 型）
- **要件名は1つの表で3か所（作る・AIX の案内・閉じる）を揃える**のが型。どれか1か所で語を変えると残りが壊れる
- **本番確認（YUMA・本番 lib を .env.local で本番 DB に・後片付け済み）**: ①約束→「YUMA 入居時期の確認→ご連絡／約束: 「改めて管理会社に11月中旬でのご入居が可能か交渉頂きます」／AIX: 【確認した（条件・交渉）→入居時期】」②送り直しで増えない ③物件送付で残る ④AIX 確認した（条件・交渉）mgmt_move_in で閉じる（本文が「オーナー様に確認しましたところ」でも）
- **データ**: 旧形式の未完了3行を新形式に更新（ev529 𝒮❦→入居時期・ev552 💜→番手・ev521 名無しの権兵衛→保証会社）。旧 LLM 抽出の二重行 ev514 を完了に
- **やらなかった事（理由つき）**: aix-action-items の brain_no_aix を止める（feedback_brain_owns_aix と衝突・番手型の誤アナウンス復活）／グループ通知に約束の節（feedback_group_aix_only と衝突・竹内さん確認要）／ブレインの門 MOVEIN_Q_RE の拡張（承認要）
- **残**: 会話画面の赤帯は本番デプロイ後に実機で確認（スマホ）。「はい、確認出来次第ご連絡」だけで中身が無い約束（5件/135）は直前のお客様発言から要件を補う案が未実装
- 設計知見: 「約束を『絶対に逃さない』には記録が正しいだけでは足りない — 届く場所・要件の中身・閉じ方を同じ要件名で揃える」（穴:G1／穴:G4／汎用）

## 決まっている内覧の道順は住所で答える・中身のない先送りは書かない（竹内・2026-09-16・𝒮 さん事例・コミット 540ce292/5cbcc2f5）— 黄金ルール
- 竹内: 「根本的な部分を、住所わかっている。また適当な事出さない為にも、詳細明日等適当なことを俺は入れないし、バスの説明の部分もわかりにくい。このずれを改善する」
- 事例 𝒮: 明日 9/17 12:00 CRESTTAPP野田 204号室（住所: 大阪府大阪市福島区吉野5丁目11-4）で待ち合わせ済み → お客様「今の家から野田阪神までバス出てるからバスで行こうと考えてて」「野田阪神からは少し距離ありますかね🤔土地勘なくてすみません」→ 下書き「**野田阪神からお近くのバス停をご利用いただく形が便利かと思います**／**当日迷われないよう明日また詳細ご案内させて頂きます**」。実送信「野田阪神から下車頂き、徒歩でマンションまで到着出来ます／マンションの住所:が／大阪府大阪市福島区吉野5丁目11-4／となります」
- **ズレの正体（4層すべてに穴）**
  1. **材料**: 住所は `viewing_history.property_address` に構造化されて入っているのに、返信生成は viewing 系テーブルを**1つも読んでいなかった**（台帳の `ViewingAppointment` は日付・時刻だけ・`viewingNote` は誰も渡さない死んだ入口）。答えられないから先送りするしかなかった
  2. **指示**: プロンプトが「段取りを聞かれても『内覧の詳細については改めてご連絡させて頂きます！！』まで」と**先送りを明示的に命じていた**（line-reply-prompts 1135/1253・meetingPlaceGateNote）。「新しく待ち合わせを決める文は AIX 専用」という正しい分業が「決まっている事実を答える」ことまで禁じていた＝**AI は指示どおりに動き、指示が誤っていた**
  3. **場面**: 「野田阪神」の『阪神』が `AREA_SUFFIX_RE` で路線名、『まで』が条件語に当たり、疑問符が無いため `changeRequest=true` → 往復文脈が `condition_change` に化けた。だから最終チェックの3件（DOUBLE_DECLARATION／「新条件を復唱した再度ピックアップ宣言がありません」／「見つかるまで全力サポートを追加」）は**全部場面違い**だった
  4. **出口**: 中身のない先送りを落とす層がどこにも無かった（`stripUnbackedConfirmPromise` は「確認…ご連絡」限定・`DEFERRAL_ONLY_RE` は「ご連絡」限定で削除もしない）
- **実データ**: 先送りの言い回し（明日／後ほど／改めて…詳細…ご案内）はスタッフの実送信 **11,429通中3件（0.03%）**。うち手打ちの本物は「明日午前中に初期費用詳細確認させて頂き御見積しお送りさせて頂きます」＝**何を・いつ・どうするかが決まっている約束**だけ（残り2件は5月の旧 AI 文）
- **仕組み**（`app/lib/viewing-access.ts`・純関数・テスト8件）: `isViewingAccessQuestion`（内覧が決まっている会話の道順の質問。物件探しの条件は除く）／`buildViewingAccessNote`（住所・日時＋「先送りしない」「ここに無いこと〈最寄り駅名・徒歩の分数・バス停〉は書かない」「お客様が決めている行き方は否定も言い換えもせず、その続きだけ答える」）／`stripVagueDeferral`（目的語の無い先送りだけ落とす・全部落ちる時は元のまま）
- **社内情報に注意**: カレンダーの notes には「エントランス右雨樋キーボックス 2236」が入る。渡すのは構造化された `viewing_history.property_address` だけ
- **検査も同じ分け方にする**（これが最後の砦だった）: 材料と指示を直した時点で LLM は住所を書いていたのに、`final-check` の `AIX_BOUNDARY_MEETING`（block）が「住所は AIX 専用」と弾き、修正ループが消していた → 台帳に内覧の待ち合わせがあり道順の質問の場面ではこの block を決定論で落とす（DOUBLE_DECLARATION の免除と同じ場所）
- **本番確認（YUMA に同じ場面を作って3回・後片付け済み）**: 住所 **3/3**・先送り **0/3**・生成文はスタッフの実送信とほぼ同じ「野田阪神駅からですと徒歩14分ほどの距離となりますので、バスでお越しの際は野田阪神から下車頂き、徒歩でマンションまで到着出来ます😊！！／マンションの住所は大阪府大阪市福島区吉野5丁目11-4となります！！」。場面の誤分類も解消（`isConditionChangeRequest` false・turnPair が viewing_invite/other）
- **副次で直した所**: 内覧が決まった時、決まった時刻と違う同じ日の【時間確保】が消えていなかった（9/17 12:00 で決まったのに 16:00〜18:00 が残存・ev 536）。`planHoldCleanup` の「同じ日の先頭を残す」フォールバックが、決まった時刻が分かっている時にも効いていた（コミット 4cc83413）
- 設計知見: 「『AIX 専用』の禁止は“新しく決める”と“決まっている事を答える”を分ける」（穴:G1／穴:G3／汎用）

## 物件を受け取って「検討します」の場面も2択（物件オススメか返信か）（竹内・2026-09-16・あや事例・コミット 52e5933e）— 黄金ルール
- 竹内: 「この場合物件オススメか返信するの2択にする形とする」
- 事例 あや（ギガ賃貸・物件提案中）: 15:16 新着物件（グランパシフィック難波元町 5C）を送付 → 15:52「物件ありがとうございます🙇‍♀️ 検討してみます。」→ 画面は AIX【物件オススメ】の**1択**。ブレインは `hesitancy_pattern=thinking`・`customer_intent=chat` を読めていたのに、2択の判定が「条件のトレードオフ」「他のお部屋の依頼」しか見ていなかった
- **実データ（120日・物件送付の後の「検討・考えて・悩んで・迷って」13件）**: スタッフの次の一手は**13件すべて返信**（「かしこまりました😊！！ごゆっくりご検討頂けますと幸いです！！新着で〇〇さんにオススメできるお部屋出次第、また随時お送りさせて頂きます！！」「はい！！ごゆっくりご検討頂けますと幸いです😊！！お部屋比較検討される中で気になる点や疑問点が出てきましたら、LINEやお電話等いつでもお気軽にご相談ください」）で、物件の追加送付は**0件**。多数派は返信だが「1件に絞って推す」のも成約につながるので**2択にする**（竹内さんの判断）
- **仕組み**（`app/lib/two-choice.ts`・テスト12件）: `CONSIDERING_RE`（検討し／検討してみ／考えてみ／悩んで／迷って）と ブレインの `hesitancy_pattern`（thinking・undecided）で reason=`considering`。判定の順序は 保留・止めて → 他のお部屋の依頼 → **検討** → 条件の変更 → トレードオフ。返信の方向ラベルは「検討見守り」
- **朱莉事例（closed-ack）と侵し合わない**: お礼だけ（「ありがとうございます！」＝検討の語なし）は従来どおり**返信せず連絡を待つ**（AIX を2つ置く）。線引きは「検討の語があるか」
- 画面: 2択カードの左はブレインの AIX（あやは【物件オススメ】）・右は「返信する（検討見守り）」。左のボタンが無い時は物件オススメのピッカーに落ちる（慶次事例の実装のまま）
- 確認: 実会話（あや 8b5a777e）の読み取りで two=true / reason=considering（送付済み物件19・checkpoint=proposing・hesitancy=thinking）。**画面に出るのは次のブレイン分析から**
- 設計知見: 「『検討します』と持ち帰った場面は2択 — お礼だけ（連絡待ち）と検討ありを語で分ける」（2択／UX／汎用）

## 内覧の時間は1日1つ、2つ出すのはお客様が日にちを指定した時だけ（竹内・2026-09-16・𝒮 さん事例・コミット d95923bd）— 黄金ルール
- 竹内: 「この時間が2つ出るパターンはお客さんからの日付指定があった場合のみ。こちらから日にち送る場合は1日1つと前までの通りで行う」
- 事例 𝒮: 15:20「明日だと何時だとご都合よろしいでしょうか？」→ 15:27 AIX【内覧へ】「9/17(木) 12:00〜14:00  16:00〜18:00」→ 15:28「12時〜14時でお願いしたいです！」→ 15:35 待ち合わせ確定。**お客様が日にちを決めている時に空き時間を並べるのは正しい**（この生成はそのまま残す）
- **実送信（180日・「ご案内可能」）**: こちらから日にちを出す時は**日付の数＝枠の数**が54件（2日→2枠27・3日→3枠25）に対し、1日に2枠並べたのは3件だけ。日付指定ありは1日1枠7件・1日2枠1件（＝今回の 𝒮）
- **仕組み**（`app/lib/viewing-slots.ts`・純関数・テスト13件）: `pickDaySlots`（こちらから出す日は先頭1つ・指定日は全部）／`limitSlotsPerDay`（1行1日の材料・生成文から2つ目以降の時間と区切り〈空白・/・中黒〉を落とす。日付が読めない行は指定日がある時だけ触らない）／`limitViewingSlotsInReply`（指定日は画面の入力 `viewing_requested_dates` → 無ければお客様の最新の発言から読む。**1日だけ**指定した時のみ残す＝複数日を並べる時は各日1つ）
- **塞いだ経路**（材料・画面・出口の3層）: ①AixModal 内覧日指定ありの初期値（旧: 希望日なしでも最初の空き日の枠を全部）②申込へ hold_view・物件確認した（空室あり）の calendar_info ③page.tsx ワンタップ「内覧へ！」（旧: `infoString` を絞らず渡していた）④aix/action の生成の指示に「1日につき時間は1つ」＋通常生成と会話を合わせるの**両方の出口**で決定論（ログ `aix:viewing-slots-limited`）
- **副次**: TemplateModal の内覧テンプレは終了を「最終枠の終了」にしていたため、`["12:00〜14:00","16:00〜18:00"]` の日が **12:00〜18:00**（埋まっている 14:00〜16:00 を含む）になっていた → 先頭枠の終了に直した
- **本番確認（6回）**: 指定なし（こちらから3日提案）3/3 が1日1つ「本日9/16(水) 13:00〜16:00／明日9/17(木) 12:00〜14:00／明後日9/18(金) 10:30〜11:30にてご案内可能です」・指定あり（明日だと何時）3/3 が2つ「9/17(木) 12:00〜14:00　16:00〜18:00」
- **気付き（未対応）**: 指定ありの生成で「〇〇さんお世話になっております！！」が 3/3 で付いた（𝒮 の本番 15:27 の生成には無い＝会話履歴が短いテスト条件の影響と見られる）。代理契約と同じ `stripHeadGreeting` の型で落とせるが、実場面で出るか未確認
- 設計知見: 「1日に出す候補の数は『誰が日にちを決めたか』で変わる」（内覧／候補の出し方／汎用）

## 手で前の段階に戻した会話は同期で動かさない — 後戻りの印（竹内・2026-09-16・𝒮 さん事例・コミット 3a3f574b・穴:G4）— 黄金ルール
- 竹内: 「一度審査中にしても物件提案中に戻すとそのまま物件提案中にする。自動で審査中に戻ってしまうことがあるのでその部分を改善する」

---

## 2026-09-20 まりあさん事例 — 「書くな」と「書け」を同時に渡すと、LLM はどちらも避けた第三の文を作る

**竹内の依頼（2枚のスクショ）**
1. 「内覧予定なのに約束覚えていない。AIXで待ち合わせ入れたら予定日時をちゃんといれて覚えておくと内覧おこないやすいので、ブレインの部分にぬけているなら、あたらしくお客さんとの予定を把握している部分をつくる、お客さん毎」
2. 「文制止するとまたいみのわからないぶんが生成されてしまっている。お申込み情報らうけとっていないし、お客さんとは内覧に行く予定。…他のお客さんのデータがはいりこんでいるのか、お客さん毎で状況ちゃんとせいりできているのか、その点も踏まえて原因みつける。他にもこのようなミスが起きる可能性あるからそこの原因ちゃんと把握する」

### 実物（9/21 16:00 の内覧が決まっているまりあさん）
| | 本文 |
|---|---|
| お客様 | 全て見に行きたいです！ |
| AI 下書き | かしこまりました！！ **お申込み情報受け取りました😊！！** こちらのお部屋、お申込み完了次第ご連絡させて頂きますので… |
| スタッフの正解 | かしこまりました！！ **明日全てご案内させていただきます！！** 何卒よろしくお願い致します！！ |

### 出所を追った結果 — 材料は全部正しかった
最初に「手本 `ai_reply_examples.ai_draft` に1件ある」を見つけたが、**それは今回の下書きが保存されたもので、原因ではなく結果**だった（`was_ai_used=false` / `was_ai_modified=true`＝学習ループは正しく働いていた）。因果を取り違えたまま進めるところだった。

生成の瞬間の記録（`ai_reply_examples.reply_context_snapshot`）が答えを持っていた:
```
tier: "T1"                                        ← ブレインの判断は新鮮な状態で渡っていた
ledger.summary: 「…内覧の待ち合わせ=9/21 16:00（明日）現地待ち合わせ」  ← 予定も渡っていた
positive.kind: "viewing_explicit" evidence「全て見に行きたいです！」   ← 内覧希望と正しく認識
turnPair: staff="estimate_send" ruleId="ES_POSITIVE"
```
- **他のお客様のデータの混入は0**。材料は全てまりあさん自身のもの。
- **予定を忘れていたのでもない**。台帳は日時まで持っていた。
- `conversations.suggested_aix_meta` は今 null だが、これは**画面が下書きを表示した時点で消す**仕様（`__SHOWN__`）。生成時は T1 で、`brain-meta-restore` が面倒を見る範囲。ここは故障ではない。

### 根本原因 — 2つの必須が正面衝突していた
```
行動台帳（buildActionLedgerNote）
  → この内覧は決まっている。新しい内覧日程の打診（「ご都合よろしいお日にち」「ご案内させて頂きます」）は書かない。
ES_POSITIVE の mustInclude
  → 「ご都合よろしいお日にちにご案内させて頂きます😊！！」を1文入れる（必須）
```
**書くなと書けを同時に渡され、LLM は両方を避けた第三の文＝受け取ってもいない申込の捏造を作った。**
竹内の①（予定を覚えていない）と②（意味不明な文）は別々の問題ではなく、**同じ1つの原因**だった。

**台帳の注記の側も間違っていた**。禁止すべきは「日時を決めずに新しく打診すること」だけで、「ご案内させて頂きます」ではない。スタッフの実送信の正解はまさにその語を使う（「本日16時お部屋ご案内させて頂きます！」）。

### 実データで線を引いた（`scripts/audit-fixed-viewing-reply.ts`）
- 内覧が決まっている間のスタッフ返信で「ご都合よろしいお日にち」型の**新規打診は 0/6（0%）**
- 正解形は決まっている日時をそのまま言う: 「本日12時…お部屋ご案内させて頂きます！」「本日16時お部屋ご案内させて頂きます！」
- 下書き1000件に「申込を受け取った」型は**1件（まりあさんのみ）**／実送信8通は全て正当（申込書の記入・申込URL・申込完了）＝捏造ではない
  → **出口（本文の書き換え）は作らない**。1件では誤削除0を証明できない。入口（矛盾の解消）で直すのが正しい

### 実装
- `reply-context.ts`
  - `formatAppointmentTime`（「16:00」→「16時」・読めない時は空＝時刻を作らない）／`fixedViewingOfferLiteral`／型 `FixedViewing`
  - `viewingOfferLiteral(name, named, count, appointment?)` — **決まっていれば日時形・決まっていなければ従来の [Y] 型**
  - `fillPairTokens` の `{viewingOffer}` 展開に `pair.ledger?.facts.viewingAppointment` を渡す。**ここが唯一の展開点なので、これを見る全セル（ES/PS/CR_POSITIVE・CR_ANY・ANY_POSITIVE）が同時に正しくなる（四者同名）**
  - `ES_POSITIVE` の direction / fix / example のリテラル「ご都合よろしいお日にちに」を `{viewingOffer}` に置換。mustNot に「受け取っていない申込を『受け取りました』と書くこと」「既に決まっている内覧があるのに新しい日程を打診すること」
  - 例文4件（PS_POSITIVE・CR_POSITIVE・CR_ANY・ANY_POSITIVE）も `{viewingOffer}` に寄せた（**fix だけ直しても例文がリテラルだと衝突が残る**）
  - `VI_POSITIVE` の direction / fix に「台帳に決まっている内覧があればその日時の復唱のみ」
- `action-ledger.ts`: 台帳の注記を「日程の打診の禁止」に限定し、**正解形（`fixedViewingOfferLiteral` の出力）と「申込は受け取っていない」を明示**
- テスト `app/lib/__tests__/fixed-viewing-offer.test.ts` 23件（まりあさん事例を `buildActionLedger` → `resolveTurnPair` → `fillPairPlaceholders` の本物の経路で再現）

### 「他にも起きる可能性」を機械的に洗った（`scripts/audit-ledger-cell-conflict.ts`）
台帳の禁止4種類 × 全32セルを突き合わせ。**目で読んだ結果、直したのは内覧カテゴリだけ**:
- 【viewing】実害あり → 直した（例文4件＋VI_POSITIVE）
- 【estimate】【vacancy】**直さない**。出てくるのは「お客様がこれから送る／新しく送られた物件」の見積・確認で、台帳が言う「過去に送った物件は済んでいる」とは**対象が違う**。`PS_POSITIVE` 等の direction は「次の一手を1つ選べ」の選択肢で、1つ塞がれても他を選べる
- 【redo】**直さない**。`PS_CONDITION_CHANGE` 系は「送付済み」がセルの前提で `redoAllowed=false` とは排他。`{redo}` トークンが既に台帳を見て語を出し分けている

### 他のお客様の名前は入り込んでいた（材料として）
`scripts/audit-cell-example-names.ts` — PAIR_MATRIX の例文に**実名が25箇所**（みく／あや／瑞希／あみ／タクミ／あい／愛乃／慶次）。`fillNameSlot` が面倒を見るのは `{name}` と `〇〇さん` だけなので実名は素通りし、**別のお客様の生成プロンプトに他人の名前が材料として入っていた**。14行を `{name}` に置換（`scripts/fix-cell-example-names.ts`・コメントの事例名は履歴として残す）。
- `scripts/audit-foreign-name-leak.ts` で本文への漏れを測定 → **下書き0件・実送信0件**（材料の汚染は事実だが実害は出ていなかった）
- **測る時の落とし穴**: LINE の表示名は「あ や」「愛 乃」と分かち書きされる。空白を落とさずに比べると**本人の名前を「他人の名前」と誤検出**して39件の偽陽性が出た

### 黄金ルール（追加）
- **同じ事実について「書くな」と「書け」を別の場所から渡さない**。禁止と必須が同じ語を扱う時は、**トークン1つに寄せて台帳を見させる**（`{redo}` と `{viewingOffer}` がその形）。`mustNot` は文章の禁止なので、`mustInclude` とは打ち消し合えない
- **禁止は「語」ではなく「意味」で書く**。「ご案内させて頂きます」を丸ごと禁止したのが事故の起点だった。スタッフの正解が使う語を禁止すると、正解への道が消えて LLM が創作で埋める
- **必須要素を直したら例文も直す**。`fix` と `example` は両方そのままプロンプトに入るので、片方だけ直しても衝突は残る
- **手本に同じ文が1件あっても犯人とは限らない**。`was_ai_used=false` / `was_ai_modified=true` は「AI が間違えてスタッフが直した」記録＝**結果であって原因ではない**。時刻を見る
- **生成の瞬間に何が渡ったかは `reply_context_snapshot` に全部ある**。想像で原因を探す前にここを開く
- **名前の一致を見る時は空白を落とす**（LINE の表示名は分かち書き）

---

## 2026-09-20 全件監査 — 「AI だけが書いて人間が一度も書かない文」を数えると、変な言い回しが全部出る

**竹内**「設計知見と協力して他にも文生成の問題起きないか徹底的にテストお願い」

### 使った型（次もこの順でやる）
1. **スタッフが大きく直した下書きを集める**（`ai_similarity < 0.5` かつ `was_ai_used=false`）＝ AI が間違えた記録。直近120日で1,187件
2. **既知の型に分類する**（対策済みかどうかの注記つき）→ 残った868件が「まだ誰も見ていない物」
3. **実送信で線を引く（逆向き）** — `scripts/audit-ai-only-phrases.ts`。
   本文を文に割って正規化（数字→#・物件名→【】・英字→@・人名→〇さん）し、
   **実送信12,031通に1度も無いのに下書きに3回以上出る文**を数える＝**AI の癖**。33種類出た
4. 出た形ごとに**お客様へのLINEに何通あるか**を数え、**0通の物だけ**出口を入れる（誤削除0）
5. 全件監査で落ちる物を**全部目で読む**

### 見つけて直した4つ（すべて実送信0通＝誤削除0を確認）
| 症状 | 実物 | 直し |
|---|---|---|
| **内部トレーラーが本文に残る**（下書き5件・最新 9/18） | 「…ご連絡させて頂きます😌！！ `<<<FINAL_CHECK:{"ok":true,"issu`」＝**JSON が途中で切れている** | `draft-text.ts` の除去が**閉じタグ `>>>` を必須**にしていた。ストリームが途中で切れると剥がれない。`<<<[A-Z_]{3,}:` 以降を**末尾まで**落とす形に1本化（これから増える内部タグも自動で落ちる） |
| **スタッフ向けの注記が本文の先頭に**（下書き4件） | 「【⚠️センシティブ案件: この返信案は参考のみ。送信前に必ず手動確認（キャンセル・リスケ検知）】」 | この文言は**コードのどこにも無い**＝プロンプトの注意書きを AI が写した型。行頭の `【…⚠…】` だけ落として本文は残す |
| **生成失敗の文言がお客様に届いていた**（実送信2通・9/11 と 7/9） | 「（AI返信の生成に失敗しました。再生成をお試しください）」 | `draftToSendableText` は弾くのに**スタッフの手動送信経路が通っていなかった**。`page.tsx` の3か所（送信・予約送信・AIX/テンプレ送信）にプレースホルダと同じ**決定論**の関門を足した（AI の再チェックではないので「スタッフが編集した文は再チェックしない」方針と矛盾しない） |
| **宛先の取り違え — 管理会社宛ての文が手本に**（手本8件） | 「ゆそひさんのご案内をしております！！ プレアール都島Ⅲ103号室の募集状況を確認させていただきます！！ あわせて入居可能日についてもご確認をお願いできますでしょうか！！」 | `example-hygiene.ts` に `isCustomerFacingExample` を新設し、`fetchExamples`（pgvector・フォールバックの両方）と `brain-core` の2か所に掛けた |

### 宛先の取り違えが起きる構造（いちばん根が深い）
AIX【確認します】(`acknowledge_check`) は**管理会社・オーナー宛て**のメッセージも作る
（`aix/action/route.ts` に「【メッセージの宛先】管理会社またはオーナー（お客様宛てではない）」と明記された**正しい機能**）。
その出力が手本 `ai_reply_examples` に入り、
- `STATE_SEARCH_ALIASES.applying` が `"acknowledge_check"` を含む
- さらに手本の `conversation_state` は**その会話の状態**で保存されるので、落ちた8件の state は
  `applying` 3・`property_recommendation` 3・`proposing` 1・`viewing` 1 ＝ **あらゆる状態の会話に混ざりうる**

`isUsableExampleText` とは**別の関数**にした。AIX【確認します】自身は
`getStarredExamplesForAction(["acknowledge_check"])` で**自分の実例（管理会社宛て）**を手本にするので、
そこに掛けると自分の手本が全部消える。**お客様に見せる側の経路だけ**で使う。

### 見つけたが直さなかった物（線が引けない・影響が広い）
- **名前があるのに「お客様」と呼ぶ**（下書き9件・実送信0）。実物「お客様本日お時間頂きありがとうございました！！」／正解「rさん本日お時間頂きありがとうございました！！」。
  原因の候補: 呼び名を拾う `ADDR_NAME_SRC` の**英字が `{2,12}`** で、表示名が「r」のような**1文字の名前を拾えない** → 名前なし扱い → 「お客様」。
  **名前の解決は全会話の呼びかけに効く**（誤ると他人の名前で呼ぶ事故）ので、別件として慎重に扱う
- **絵文字・記号だけの表示名で呼びかける**（「🧸🤎さんお世話になっております」）。会話328件中**43件（13%）**が呼びかけに使えない表示名。
  ただし**スタッフも「♡♡さん」と呼んでいる**（実送信2通）ので線が引けない → 直さない
- **敬称の二重**（「親さんさん」）は実送信32通あるが**7月に集中**し直近45日は1通。既に解消済みとみて直さない。
  なお `typo-check.ts` に `TYPO_DUP_HONORIFIC` の検出と fix が既にある

### 黄金ルール（追加）
- **「人が一度も書かない文」を数えるのが、変な言い回しを見つける一番速い道**。個別の regex を思いつくより網羅的で、
  正規化（数字・物件名・人名を潰す）さえ正しければ AI の癖がそのまま順位で出る
- **内部タグの除去に閉じタグを必須にしない**。ストリームは途中で切れる。開始の印だけで末尾まで落とす
- **タグ名を並べない**。`<<<STOP_REASON|SUGGESTED_AIX|FINAL_CHECK>>>` と列挙すると、次に足したタグが漏れる
- **宛先が違う出力は手本に入れない**。同じテーブルに入れる設計なら、**読む側で宛先を見分ける関門**を1つ置く
- **決定論の関門と AI の再チェックは別物**。「スタッフが編集した文は再チェックしない」は AI の話で、
  「生成失敗の文言を送らない」のような決定論の関門は送信経路に置いてよい
- **同じ関門を全経路に置く**（pgvector とフォールバック、画面の送信と予約送信と AIX 送信）。1つでも漏れるとそこから出る

---

## 2026-09-20 ブレインの穴の調査 → 申込**後**の3場面を足した

**竹内**「ブレインで足りていない部分はあるかな？実際スタッフが送る返信を生成する為にも」→「直す」

### 測って絞り込んだ順（潰れた仮説も残す）
`find-brain-gaps --days=30` で G1 分類の穴が **325件（34.5%）** と最大。そこから4つ仮説を立てて順に測った。

| 仮説 | 結果 | 判断 |
|---|---|---|
| 申込の意思表示が分類されていない | スタッフが申込を実行した410件で顧客発言は **other 51% / ack_only 18%**。意思表示の **80%は「申込」の語を含まない**。ではブレインなら分かるか→ **AIX 判断 application_push で45%・`customer_intent=decision` で16%**（decision の84%は「内覧に行く決断」だった） | **足さない**。過半数に届かないので単独で kind を立てられない。`customer_intent` の既存コメント「定義が広いので corroboration 専用」は正しかった |
| 申込後の「会話の外の事実」（管理会社との電話）を記録する仕組みが無い | 申込以降のスタッフ送信 3,204通のうち会話の外の事実は **182通（5.7%）**。しかも申込以降の AI 採用率は **39.1%**（全体 30.7%）と**高い** | **作らない**。20通に1通で、需要も満たされている |
| AIX の種類が StaffTurnKind にマップされていない | 押された AIX 1000件のうちマップに無いのは **22件（2.2%）**・本文の regex でも救えないのは10件 | **小さい**（ただし4種類だけ足した） |
| **直前スタッフ発言が分類できない** | **本番と同じ条件（行動台帳あり）で 674件（27.4%）**。中身は申込後の手続きに集中 | **これが本体** |

### セルを足す価値を先に測った（直す前）
`reply_context_snapshot` の `turnPair.ruleId` × `was_ai_used` で直接測れる:
```
セルあり 144件  そのまま送信 44.4%  似ている度 0.711
セルなし 748件  そのまま送信 24.6%  似ている度 0.415
直前=other の49件では  ANY_* が拾えた37件 56.8% 対 拾えなかった12件 8.3%
```
**セルが選ばれるかどうかで採用率が7倍**。足す価値があると確認してから実装した。

### 実装
- `StaffTurnKind` に **`docs_request`（申込書類・情報の依頼）／`apply_done`（申込完了の報告）／`screening_wait`（審査の進捗待ち）** を追加。
  `apply_push` は「申込の**打診**」であって申込後ではない
- 判定は `classifyLastStaffTurn` の**既存の全判定の後**に置いた ＝ **これまで分類できていた物は1件も変わらない**（other だけを拾う）
- `AIX_TO_STAFF` に `application_push_format` / `application_push_docs_request` / `application_push_push` / `application_push_confirm`
- PAIR_MATRIX に `DR_ANY` / `AD_ANY` / `SW_ANY`（**`customer: "*"`**）
- `STAFF_KIND_JA` に日本語ラベル（往復文脈の summary に出る）
- テスト `app/lib/__tests__/post-apply-scene.test.ts` 33件

### なぜ `customer: "*"` にしてよいか
設計知見「other は証拠ゼロの指紋。セルを与えると mustInclude が全会話に流れ込む」は **`staff: "*"` の ANY_OTHER の話**。
ここは**場面（staff）が具体的**なので流れ込む範囲が申込後に限られる。さらにセル選択の優先順位は
**①exact ②`staff:"*"`×customer一致（ANY_*）③`staff`一致×`customer:"*"`** なので、
**ANY_QUESTION 等の既存セルが勝つ**＝これまで拾えていた場面の挙動は変わらない（テストで固定）。

### セルの中身の作り方
実データ（直近180日・ユニークな組340件）の正解で最も多い行だけを採り、**足す指示は「受け止め」1つに絞って残りは全部 mustNot（削る指示）**にした。
- DR_ANY の正解最多行: 「かしこまりました！！」30 ／「お送りいただきありがとうございます😊！！」13 ／「お部屋のお申し込み完了させていただきます！！」4
- 3セル共通の禁止: 新しい物件の提案／内覧のご案内提案／審査の結果・可否・日数の断言／履歴に無い書類名の創作

### 効果（全件監査・30日 2,458場面）
```
直前スタッフ発言が other : 674件 (27.4%) → 603件 (24.5%)   71件減
往復文脈のセルが選ばれた : 1,306件 (53.1%)                  115件増
  docs_request 56件 / screening_wait 41件 / apply_done 18件
```

### 監査で見つけて直したこと・止めたこと
- **直した**: `保証会社…審査` だけで `screening_wait` にすると、**申込前の物件説明**まで拾っていた（実物「エスポワールの保証会社 株式会社Casaという独立系の保証会社となり比較的審査通過しやすいお部屋となります」）。**進行中の印**（審査中・審査に進んだ・保証会社から連絡が来る）を要求する形に絞り、テストで固定
- **拾わないと決めた**: 「ご情報お送りいただきありがとうございます／大阪での転勤先のご住所分かりましたらお送りの程」＝受領の感謝が主で依頼が従の形。「ご住所」「勤務先」まで書類名に含めると「気になるお部屋ございましたらお送りの程」（物件の依頼）まで巻き込む
- **許容した**: `apply_done` の7件中1件が「申込後のキャンセル料の説明」。申込後の場面ではあり direction も大きく外れないので残す

### 黄金ルール（追加）
- **分類を増やす前に「増やすと質が上がるのか」を測る**。`reply_context_snapshot` の `ruleId` × `was_ai_used` で直接出る。上がらないなら増やしても意味がない
- **新しい判定は既存の判定の後ろに置く**。そうすれば「これまで拾えていた物が変わらない」ことが**構造で保証**され、退行テストが書きやすい
- **`customer: "*"` は staff が具体的な時だけ安全**。`staff: "*"` × `customer: "*"` は作らない
- **潰れた仮説と数字を残す**。今回は4つ立てて3つが小さかった。次に同じ道を通る人が同じ回り道をしない
- **本番と同じ材料で測る**。台帳を渡さずに測ると 38.4%、渡すと 27.4%。11ポイントは台帳が既に埋めている分で、渡さずに測ると直す場所を間違える

---

## 2026-09-20 S さん事例 — 「申込情報」が何かを実データの流れから確かめて、捏造を出口で落とす

**竹内**「まだ申込情報の意味不明なのが出ている。**申込情報は申込のフォーマットの部分となる**」
「申込情報は AIX の申込へ からフォーマット送ってきた後にくるものやから、そこも踏まえれたらこの変なミスもさらにおさえられる」
「申込はフォーマットきまってるから それが申込情報やし、**申込情報がどういう場面でおくられてるか流れ分かれば理解できる**」

### 実物
| | |
|---|---|
| 会話 | S さん `status=viewing` / `is_post_apply=false` / **申込フォーマットを一度も送っていない** |
| 直前 | 「特に B-PROUD天満橋1202 が…お気に召されましたらご退去後にお部屋ご案内させていただきます😊！！」 |
| お客様 | 「ありがとうございます！\n考えます(よろしく)」 |
| AI 下書き | 「はい！！\n**お申込み情報を確かに受け取りました😊！！**\n私の方でもオススメできるお部屋がございましたら随時ピックアップしてお送りさせて頂きますので…」 |

**ブレインは正しかった**（方向＝「感謝を受け取り検討を見守る姿勢で締める」）。後半も PS_THINKING の正解形。
**冒頭の1文だけが捏造**で、まりあさん事例（往復文脈の矛盾）とは**別の経路**だった。

### 竹内さんの言う「申込情報」を実データで確かめた（`scripts/audit-apply-format-flow.ts`）
```
① 「申込の情報を受け取った」型   実送信365日 12,046通中 **0通**
② 申込フォーマットの送付         150通（AIX 1通 / 手打ち 26通 ＝ ほとんど手打ち）
   定型:「こちらお申込に必要なご情報となります😊！！ 上記フォーマットご入力いただき、
         ご本人確認書類として運転免許証またはマイナンバーカードの裏表の写真をお送りください！！」
   → お客様が記入して返す（【お申込者様記入欄】＋項目）
   → スタッフの正解:「ご入力いただきありがとうございます😊！！」
                    「ご情報お送りいただきありがとうございます😊！！」
                    「お送り頂きありがとうございます😊！！ こちらでお申込みさせて頂きます！！」
```
**正しい場面でも「受け取りました」とは誰も書かない**。つまりこの言い回しは**常に不要** ＝ 台帳を見るまでもなく無条件で落として安全。

### 実装
- `app/lib/apply-claim.ts`（純関数・テスト25件）
  - `APPLY_RECEIVED_RE` / `stripApplyReceivedClaim`（**その1文だけ**落として本文は残す）/ `hasApplyReceivedClaim`
  - 流れを見分ける道具も置いた: `APPLY_FORMAT_SENT_RE`（①送付）/ `APPLY_FORM_FILLED_RE`（②記入が返ってきた）/ `APPLY_FORM_ACK_LITERAL`（③正解の受け方）
- `draft-text.ts` の `stripInternalTags` に組み込み（画面の入力欄・自動返信の両方が通る唯一の関数）

### 全件監査（`scripts/audit-apply-claim.ts`）
```
実送信 12,046通 → 0件 変わる   ✅ 誤削除0
手本    6,683件 → 0件 変わる   ✅
下書き  2,915件 → 1件だけ変わる（まりあさんの捏造・正しく落ちる）
```

### ★ 全件監査で見つけた自分のバグ
最初の実装は **136通の実送信を変えていた**のに「落とした文」は空だった。
原因は、**1文字も落としていない時にも空行の畳み込みと `trim()` をしていた**こと（本文の勝手な整形）。
`removed.length === 0` なら**元のテキストをそのまま返す**ようにして0件にした。テストで固定（空行3つ・前後の空白・末尾の改行）。

### 竹内さんの「申込以降は返信生成しなくても良い」について（数字を置く）
```
申込以降のステータスの会話 54件／そこでの返信生成 238件（90日）
そのまま送信 39.1%  ← 全体の 30.7% より **高い**
```
止めるとスタッフの手間が増える側の数字なので、**捏造を止める方（上の実装）で竹内さんの懸念に応え、生成の停止は判断を仰ぐ形にした**。

### 黄金ルール（追加）
- **語の意味を現場の流れで確かめる**。「申込情報」は AIX【申込へ】が送るフォーマットのことで、
  それが返ってきた時の正解は「ありがとうございます」。**正しい場面でも使われない言い回しは、無条件で落としてよい**
- **落とす物がゼロの時は1文字も変えない**。整形（trim・空行の畳み込み）を無条件に走らせると、
  落とさない大多数の文を静かに変える。全件監査で「変わる件数」と「落とした文の件数」が食い違ったら必ずこれ
- **同じ文が出ても原因は同じとは限らない**。まりあさんは往復文脈の矛盾、S さんは材料が正しいのに出た。
  1件目を直した後も、2件目は出所から追い直す

---

## 2026-09-20 申込以降は返信生成しない（竹内の運用上の決定）

**竹内**「ステータス申込以降は**別の管理ツールで LINE している**ので返信生成しなくて良い」
「審査落ちて物件提案中に戻るときあるから**その時はまた生成するようにする**」

### 調べて分かった状態
`conversation-status.ts` に **`DRAFT_SKIP_STATUSES`（applying / application / screening / contract / closed_won / closed_lost / lost / approved）は既にあった**が、
使われていたのは **AIX の判断（`resolveReplyAixDecision`）と差分学習（`analyze-diffs`）だけ**で、
**返信生成の本体（`generate-reply`）は通っていなかった**。
実測（90日）: 申込以降の会話54件で返信生成が **238件**走っていた。

### 実装
- `generate-reply/route.ts` の POST の入口で早期 return
  （`{ ok:false, reason:"post_apply_status", status }` の1行 JSON。既存の `aix_required` と同じ形）
  - テンプレート最適化は対象外（お客様への返信ではなくスタッフのテンプレ推敲）
- `page.tsx`: エラーではなく案内を出す
  「申込以降のため下書きは作成しません（別の管理ツールでご対応ください）。物件提案中に戻すと再開します。」
- `generate-draft-bg-async`: `post_apply_status` は**失敗ではなく仕様どおりのスキップ**としてログ（エラーログにしない）
- テスト `app/lib/__tests__/reply-gen-gate.test.ts` 7件

### 「戻ったらまた生成する」に特別な仕組みは要らない
判定は**ステータスだけ**なので、審査落ちで物件提案中に戻せば次の生成から自動でまた作られる。
テストで実際の流れをなぞって固定した:
```
hearing → proposing → applying → screening → proposing → viewing
  作        作          止          止          作          作
```

### 止めるのは下書きだけ（ブレインは止めない）
`BRAIN_SKIP_STATUSES` に `applying` / `screening` は**入れない**（既存の判断）。
理由はファイル冒頭のコメントどおり「全成約が通過する申込フェーズのため brain 分析対象。平均42日・169件の学習例あり」。
下書きを作らないことと、学習・分析を止めることは別。

### 数字（判断の記録）
止める前の実測では、申込以降の下書きの**そのまま送信率は 39.1%**（全体 30.7%）で**全体より高かった**。
それでも止めるのは「**別の管理ツールで LINE している**」という運用上の理由なので、
数字は「効いていなかったから止めた」ではなく「**使う場所が変わったから止めた**」と読む。
運用が戻ればこの1行（`DRAFT_SKIP_STATUSES` を見る条件）を外すだけで戻せる。

---

## 2026-09-20 一連のやりとりで検証 — セルの必須要素を「スタッフの実送信」に当てる常設テスト

**竹内**「返信が実際送ったのと比べてまちがったのが出る可能性ないか**一連のやりとりで**テストを設計知見と協力して問題ないか調査する」

### 測り方（`scripts/audit-cell-vs-sent.ts`）
設計知見「**足す決定論は『実送信に何通あるか』を根拠にする**」（必須にしていた締めが実際は1通＝0.008%しか使われず、
49%でスタッフが削られ、そのまま送られたのは3.9%だった）を、全セルに当てる形にした。

1. 会話を古い順にたどる
2. 各ターンで **本番と同じ条件（行動台帳あり）** で pair を組む
3. 選ばれたセルの `mustInclude` を `mustIncludeSatisfied` で **スタッフが実際に送った次の1通**に当てる
4. セル別に「必須を全部満たす率」を出す

**満たす率が低い ＝ スタッフが書かない物を AI に要求している ＝ 書きすぎてスタッフが削る**

### 測定のノイズを2つ除いた（最初の数字は信用できなかった）
- **時間が空いた返信を外す**（30分以内だけ）。最初は PD_ACK の「正解」に数日後の募集状況の報告が混ざっていた
- **6文字未満を外す**。「あ」（誤送信）が正解として数えられていた
→ 2,841件 → 1,465件に絞って測り直した

### 結果（直近120日・セルが選ばれた925件）
```
🟢 お客様が能動的に言った場面        🔴 受け身の場面（検討中・了承・懸念）
  ANY_POSITIVE  18件 100%             ANY_WILL_SEND      7件   0%
  APPLY_THINKING 8件 100%             ANY_DECLINE        8件   0%
  PD_QUESTION   42件  98%             PS_COND_CHANGE_SEARCHED 7件 0%
  PS_QUESTION  108件  96%             VI_THINKING        7件  14%
  PS_POSITIVE   25件  96%             QC_ANSWER         44件  23%
  ANY_QUESTION 400件  95%             VI_POSITIVE       13件  23%
  DR_ANY        20件  90% ★今日足した   CP_ACK            12件  25%
                                      PS_THINKING       22件  32%
                                      PD_ACK            28件  43%
                                      CR_ANY            57件  65%
```
**質問系は 95〜98% で健全。受け身の場面のセルが低い。**

### 原因は2種類
| 型 | 例 | 中身 |
|---|---|---|
| **必須が厳しすぎる** | `QC_ANSWER` 23% | fix「回答を前提にした次工程を1文」／実送信「かしこまりました！！ 10時半頃のお電話お待ちしております😊！！」＝次工程を書かない |
| | `PD_ACK` 43% | fix「オススメ出来るお部屋ピックアップ出来次第お送りさせて頂きます」を1文／実送信「とんでもございません😊！！ ご満足頂くお部屋が見つかるまで尽力させて頂きます！！」 |
| **必須が場面に合っていない** | `AD_ANY` 40%（今日足した） | fix「はい／かしこまりました」を必須／実送信は**お客様の質問への回答**「1番手お申込み中の方がキャンセル…繰り上がり審査開始となります！！」 |

### 直したもの（今日足した自分の分）
`AD_ANY` の必須を `SW_ANY` と同じ「**受け止め、または質問への回答**」に揃えた（`となります|ございます` を detect に追加）。
→ **40% → 100%**。今日足した3セルは DR_ANY 90% / AD_ANY 100% / SW_ANY で健全。

### 直していないもの（判断を仰ぐ）
`QC_ANSWER` `PD_ACK` `PS_THINKING` `VI_THINKING` `CP_ACK` `CR_ANY` は**長期間動いている既存セル**で、
緩めると別の書き漏れが出る可能性がある。数字は出したので、直すかは竹内さんの判断。
なお **必須を満たさない＝悪い文ではない**（mustInclude は「入れよ」であって、入れても害が無い場合もある）。
実害は設計知見が言う「**書きすぎてスタッフが削る**」の形で出る。

### 黄金ルール（追加）
- **セルを足したら必ずこの監査に掛ける**。「スタッフが実際に書いているか」は DB にしか無く、頭では決められない
- **監査のノイズを先に除く**（時間の空いた返信・誤送信）。除く前と後で PD_ACK は 25%→43% と倍近く動いた
- **満たす率が高い＝良いセル**の形を見ると、質問系（事実で答える）は高く、受け身の場面（特定の言い回しを要求）は低い。
  **「何を書くか」を指定するほど実送信から離れる**

---

## 2026-09-20 「自分が送った文を理解しているか」を3通りで測った — 答えは「理解している。問題は書きすぎ」

**竹内**「ちゃんとお客さんの状況に合わせた返信、自分が送った文のことも踏まえたうえでズレは起きていないかな？
**自分で送った文を理解していないことがたまにある**から」「ブレインのもれがないかも合わせて確認する」

### ① 台帳は「送った物」を漏らしていない（`scripts/audit-ledger-truth.ts`）
```
sent_facts の記録（30日）: aix 631 / staff_text 369
  種類: properties_sent 356 / estimate_sent 144 / pickup_declared 134 /
        confirmation_reported 98 / viewing_invited 72 / meeting_place_sent 30 …

台帳の事実 vs AIX の実記録（会話145件）
  見積: AIX で送ったのに台帳が知らない → **0件**
  物件: AIX で送ったのに台帳が0件     → **0件**
  見積: 台帳「送付済み」だが AIX 記録なし → 3件（手打ち送付。本文から拾えている＝正しい）
  物件: 同上 → 5件（同じく手打ち）
```
**漏れは0件。** 設計知見（穴:G2）で入れた `sent_facts`（送った時に1回書く）が効いている。

### ② 台帳との矛盾を regex で探す方法は当てにならなかった（`scripts/audit-self-awareness.ts`）
下書き 6.2% / 実送信 4.9% と出たが、**中身を読むとほとんど偽陽性**:
| 検出 | 下書き/実送信 | 実際は |
|---|---|---|
| 見積を送ったのに「作成しお送りします」 | 54/68 | **新しく送られた物件**の見積で正当（実送信の方が多い） |
| 内覧が決まっているのに日程を打診 | 16/13 | 「来週の内覧に**変更**可能でございます」＝変更の場面で正当 |
| 確認を報告済みなのに「確認します」 | 17/10 | **新しく送られた物件**の確認で正当 |
| 物件0件なのに「再度・改めて」 | 10/4 | 「9月末に**改めて**ご連絡させて頂きます」＝連絡の話 |

台帳の事実は「過去に1度でもやったか」なので、**対象が違う新しい依頼**と区別できない。
この方法は件数だけで判断してはいけない（スクリプトにコメントで残した）。

### ③ ★ 決定的だったのは「スタッフが削った行」（`scripts/audit-deleted-lines.ts`）
設計知見「生成文と実送信の差分が正解データ」。スタッフの判断そのものなので**偽陽性が無い**。
```
スタッフが手を入れた: 2,351/2,903件（81.0%）

削られた行（内容のあるもの）
  22回 「〇さんお気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます😊！！」
  12回 「〇さんお気に召されましたらお部屋ご都合よろしいお日にちに…ご案内させて頂きます😊！！」
  10回 「〇さんお気に召されましたお部屋ございましたら、ご都合よろしいお日にちにご案内させて頂きます！！」
  23回 「最大限割引しました御見積書同封させて頂きました！！」
  14回 「引き続き新着でおすすめできる物件が出次第ご連絡させて頂きます！」
   9回 「引き続き条件に合うお部屋を探させていただきます！！」
   9回 「お気に召されましたらお申込しお部屋抑えさせて頂きます！…」
  12回 「【⚠️センシティブ案件: この返信案は参考のみ…】」  ← 今日の別の改修で対策済み
   9回 「お客様本日お時間頂きありがとうございました！！」   ← 名前があるのに「お客様」（未対応）
```
**削られているのは全部「次の一手」の宣言**。内覧提案 44回・見積の同封/作成 33回・探索の継続 23回。

※ 上位の「かしこまりました！！」「何卒よろしくお願い致します！！」は**削除と追加の両方**に出る。
  絵文字違い（😌 と無し）で別物として数えた私の正規化のノイズで、内容の間違いではない。

### 結論（竹内さんの問いへの答え）
**「自分が送った文」は理解している**（台帳の漏れ0件）。
体感として出ている「ズレ」の正体は、**書きすぎてスタッフが削っている**こと。
これは同日の別の調査（`audit-cell-vs-sent.ts`）で見つけた
「受け身の場面のセルが特定の言い回しを必須にしている（QC_ANSWER 23% / PD_ACK 43% / PS_THINKING 32%）」と
**同じ1つの問題**に行き着く。設計知見「会話を合わせるは書きすぎている — スタッフが消しているのは
決定論で足した『次の一手』の一文」と同じ結論に、別の道から着いた。

### 黄金ルール（追加）
- **「AI が分かっていない」と感じたら、まず記録（台帳）の漏れを数える**。漏れが0なら原因は別にある
- **台帳の事実と本文の矛盾を regex で探すのは当てにならない**。台帳は「過去に1度でもやったか」なので、
  対象が違う新しい依頼（新しい物件の見積・内覧の変更）を区別できない
- **スタッフが削った行を集めるのがいちばん確実**。スタッフの判断そのものなので偽陽性が無い
- **行を比べる時は絵文字を落としてから正規化する**。「何卒よろしくお願い致します😌！！」と
  「…！！」が別物になり、削除・追加の両方の上位を埋めてノイズになる

---

## 2026-09-20 「次の一手」の必須を緩めた — 外すのではなく「同じ意味の実文を認める」

**竹内**「おこなう／テストしながら行う」（前段の調査で見つけた低い充足率を直す）

### 分かったこと: 必須が厳しすぎたのではなく、**detect が狭かった**
実送信を読むと、スタッフは**同じ意味を別の言い方で書いている**だけだった。
| セル | 旧 detect | スタッフの実送信 |
|---|---|---|
| VI/ES/PS_THINKING「急かさない受け止め」 | `/ごゆっくり/` **1語だけ** | 「お手隙の際にご確認よろしくお願い致します😊！！」「ぜひゆっくりご覧いただけますと幸いです😌！！」 |
| VI_THINKING「内覧の扉を開ける」 | `/内覧\|いつでも/` | 「気になる点出てきましたら**何時でも**お気軽にご連絡ください😌！！」＝**漢字の表記揺れで外れていた** |
| QC_ANSWER「次工程宣言」 | 御見積書\|内覧\|ピックアップ\|確認\|ご案内 のみ | 「10時半頃のお電話お待ちしております😊！！」「到着時間分かりましたらご連絡させていただきます😌！！」 |
| PS_CONCERN「ピックアップ宣言」 | ピックアップ\|探さ\|お調べ 等 | 「引き続きオススメ出来るお部屋で次第お送りさせていただきます😌！！」 |

### 直し方: **必須は外さない。同じ意味の実文を認める**
外すと direction・final-check の suggestion・regen の材料が**3経路から同時に消えて修正ループが枯れる**
（設計知見の実例）。必須要素の数も fix のリテラルもそのまま残し、detect だけを実送信に合わせた。
- `GENTLE_WAIT_RE`（新設・3セル共有）: ごゆっくり／お手隙の際／ゆっくりご覧・確認・検討・相談／お時間のある時
- `DOOR_OPEN_ANY_RE`（新設）: いつでも／**何時でも**／お気軽／お待ちしております／随時／出次第／内覧
  ※ 締めの種別を決める既存の `OPEN_DOOR_RE`（「いつでもお気軽にご連絡ください」の完成形のみ）とは**別物**。名前で分けた
- `QC_ANSWER` の次工程: ご連絡／お送り／お申込／手続き／お調べ／交渉／お待ちしております を追加
- `CONCERN_SEARCH_DECL_RE`: 「オススメ（でき/出来）るお部屋 … 出次第/で次第 … お送り/ご連絡」を追加

### 効果（`scripts/audit-cell-vs-sent.ts`・実送信との突き合わせ）
```
VI_THINKING  14% → 57%（+43pt）
ES_THINKING  33% → 67%（+34pt）
QC_ANSWER    32% → 50%（+18pt）
PS_THINKING  40% → 50%（+10pt）
```
テスト14件（`app/lib/__tests__/must-include-loosen.test.ts`）。全127ファイル PASS・型エラー0。

### 直さなかったもの（detect では解決しない）
`ANY_WILL_SEND` 0% / `ANY_DECLINE` 0% / `PS_CONDITION_CHANGE_SEARCHED` 0% / `CP_ACK` 25% は、
実例を読むと**セル選択が場面に合っていない**（断りの場面でないのに ANY_DECLINE ／
「これから探す」のに探索済みセル ／ 約束の復唱を求めるが実送信は履行の報告）。
言い回しを広げても直らないので、別の直し方（セル選択の条件）が要る。

### 黄金ルール（追加）
- **充足率が低い＝必須が厳しすぎる、とは限らない**。まず実送信を読んで
  「同じ意味を別の言い方で書いていないか」を見る。今回は4セルとも**言い方の違い**だった
- **必須を外す前に detect を広げる**。外すと修正ループの材料まで消える
- **表記揺れを疑う**。「いつでも／何時でも」「ごゆっくり／ゆっくり」は同じ意味。
  1語だけの detect（`/ごゆっくり/`）は必ず取りこぼす
- **同じ名前の定数が既にないか確かめてから作る**。`OPEN_DOOR_RE` は締めの判定で既に使われていて、
  用途が違うのに同名で作ろうとして衝突した（厳しい完成形 vs 緩い必須判定）

---

## 2026-09-20 ブレインの受け渡しを全件で検証 — 例外0件・AIX-META は渡っている

**竹内**「ブレインの動きもちゃんとみて／生成される文にバグ起きないように／**ブレインの判断通りにうごくか、
ちゃんと AIX-META わたされているか**／エラー起きないか／徹底的に調査」

### 測り方（`scripts/audit-brain-handoff.ts`・LLM を呼ばない）
会話330件それぞれで、本番と同じ関数を実際に走らせた:
`detectBrainTier`（鮮度）→ `buildBrainStrategyNote`（AIX-META の整形）→ `resolveReplyAixDecision`（AIX の判断）

### 結果
```
① 例外                         : **0件**
② AIX-META の充足
   判断がある                   : 279件 (84.5%)
   action がある                : 214件 (64.8%)
   reply_direction がある        : 164件 (49.7%)
③ 鮮度  T1 149件 (45.2%) / T2 130件 (39.4%) / T3 51件 (15.5%)
   fresh=false で鮮度従属フィールドが落ちている: 127件 / 漏れ **3件**
④ ブレインの判断どおりに AIX を提案: 94件
⑤ 分析の言葉（latent_intent / winning_pattern）が「必ず本文に含めろ」で渡る: **0件**
```
設計知見「分析の言葉と送る言葉は別物」「同じ材料でも渡し方で正誤が変わる」の対策は**効いている**。

### 途中で見つけた「欠落」は過去のデータだった
`suggested_aix_meta` の 57% に `analyzed_msg_ts` が無く（鮮度の判定に必須）、
「判断も action もあるのに古い扱いで捨てられる」が101件（30.6%）に見えた。追うと:
```
欠落 112件
  古い形（phase_hint / is_hot を持つ）: 69件 … 更新 2026-05-22〜08-28。
                                        今のコードに phase_hint を書く場所は無い（grep 0件）＝残骸
  今の形（source=brain）             : 43件 … 分析日時が全部 **8月16〜19日**
                                        ＝ analyzed_msg_ts を入れる前のデータ
```
`last_brain_meta` は **98.8%** で ts を持っており、書き込み側（`brain-core`: `analyzed_msg_ts = lastCustomerMsg?.created_at`）も
合成（`mergeBrainLayers` は `{ ...fresh }` で保持）も正しい。
**1か月以上動いていない会話の古い判断が使われないだけ＝正しい動作**。

### ★ 自分の測定ミスを2回出した（数字を鵜呑みにしない）
1回目: `detectBrainTier` は**引数2つ**（`meta`, `lastCustomerMsgAt`）なのに、
オブジェクト1つで呼んで **全件 T2・AIX 提案0件** という異常な数字を出した。
「実際には AIX が出ているのにおかしい」と気づいて型を読み直し、正しい数字（T1 45.2%・AIX 94件）になった。
→ **`as never` でキャストして通したら、まず引数の形を疑う**。型が守ってくれない書き方をした時は結果も疑う。

### 残った気になる点（未対応）
- `action` に AIX の種類ではなく**文章**が入っている判断が1件
  （希美さん: `action="希望条件に合う物件が出次第すぐに連絡できる体制を整えながら…"`）。
  `AIX_STAFF_NOTES` に無い値なので AIX は提案されず実害は無いが、書き込み側の検証が無い

### 黄金ルール（追加）
- **本番の関数を実データで全件走らせるのが、いちばん確実なエラー検査**。330件で例外0件なら配線は生きている
- **欠落を見つけたら「いつのデータか」を必ず見る**。今回は全部8月以前で、今のコードは正しかった。
  日付を見ずに「30%が壊れている」と報告するところだった
- **`as never` を書いたら結果を疑う**。型が守らない呼び方をした時、数字は静かに嘘をつく

---

## 2026-09-20 YUMA で本番の生成を8場面回した — 6場面は実送信どおり・2場面に問題

**竹内**「YUMAで一通りおくって会話実際のスタッフが送ってるような言い回しになるのか テストお願い」

### やり方（設計知見どおり）
- `scripts/yuma-snapshot.ts save` で **ai_draft / ai_draft_check / suggested_aix_meta / last_brain_meta を控える**
- `scripts/yuma-generate-test.ts` — body は **app/page.tsx:3551 の fetch とまったく同じ形**
  （message / customerMessages / state / conversationId / customerName / hasViewed / activeTaskTypes / recentMessages）
- お客様の発言だけを8通り変えて、履歴は YUMA の実物のまま
- 終わったら `restore` で元に戻す（戻したことを show で確認済み）

### 結果: 6場面は実送信の形そのもの ✅
```
①検討中「考えます」
   はい😊！！／ごゆっくりご検討頂けますと幸いです！！／
   YUMAさん気になる点出てきましたら何時でもお気軽にご連絡ください😌！！
   → 今日直した GENTLE_WAIT_RE / DOOR_OPEN_ANY_RE の形がそのまま出た
④条件の追加「もう少し駅近の物件ないですか？」
   かしこまりました！！／野江・難波周辺全域から駅近条件も含めて…ピックアップさせて頂きます！！
⑥了承のみ「ありがとうございます」
   はい😊！！／気になる点等出てきましたらいつでもお気軽にご連絡ください！！
⑦断り「やっぱり今回は見送ります」
   かしこまりました！！／またお部屋探しの際はいつでもお気軽にご連絡ください😊！！／この度はありがとうございました！！
⑧書類「[画像] 本人確認書類」
   本人確認書類お送り頂きありがとうございます😊！！／内容確認させて頂きます！！
```

### 🔴 見つけた問題2つ（実送信で線を引いた）
| # | 生成された文 | 実送信 | 中身 |
|---|---|---|---|
| ⑤ | 「お申込みの**ご意思承りました**！！」 | **0通** | AI の造語。正解は「お申込みさせていただきます」**147通** |
| ③ | 「ご都合よろしいお日にち御座いますでしょうか」を**日時なし**で | 46通・AIX 23件（全部 viewing_invite） | 実送信46通は**全部が具体日時とセット**（「直近ですと 9/21(月) 12:00〜16:00…」） |

③の原因は `VI_POSITIVE` の指示そのもの:
```
direction: 「候補日時は AIX 内覧日調整で送るため本文は受付＋『ご都合よろしいお日にち御座いますでしょうか』の確認のみ」
fix      : 「候補日時を出していなければ『{name}ご都合よろしいお日にち御座いますでしょうか😊！！』」
```
設計知見は「[X]『御座いますでしょうか』は **n=51 の96%が具体日時とセット・47/51 が aix=viewing_invite ＝
AIX【内覧日調整】専用。通常返信で書かせてはならない**」と言っており、**セルの指示と設計知見が逆を向いている**。
`final-check` に `VIEWING_DATE_ASK_WITHOUT_AIX`(block) があるのに通っている点も含めて要調査。

### 🟡 気になった1つ
②費用の質問「初期費用ってどれくらいかかりますか？」に対し、
「初期費用確認させて頂きます」＋「オススメできるお部屋ピックアップしてお送りさせて頂きます」の**2つの宣言を並べた**。
実送信で2つ並べるのは5通だけ（「初期費用確認させて頂きます」単体は16通で、どれも物件名とセット）。

### 注意（この検証の限界）
- YUMA の会話履歴はテスト用で雑多（直前のスタッフ発言が「あ」＝誤送信のデータ）。
  場面の判定が本番の会話より難しい条件になっている
- ブレインの判断は T2（古い・`action="closing"` note が内覧の話）のまま8回とも同じ。
  つまり**ブレインの新しい判断が効いた状態では試せていない**
- 各場面1回ずつ。設計知見「生成の良し悪しを有無で比べる時は1条件6回以上」に照らすと、
  ③⑤が毎回出るかは未確認

---

## 2026-09-20（続き）③⑤を直して YUMA で再確認 — 開口語だけが残った

**竹内**「問題直す／あと AIX から返信する部分は AIX からスタッフが送るから大丈夫／②や⑤の部分等は AIX から」
「はいやかしこまりましたの使い分け／何卒よろしくお願い致しますで締める部分や／お客さんの名前入れる部分注意して」
「ファイナルチェックの部分がボトルネックになっていないかも確認／DeepSeek に置き換えが出来るなら置き換えする」

### 直した2つ（竹内さんの整理「AIX の担当は通常返信で書かせない」が本質）
| # | 直し | 再テストの結果 |
|---|---|---|
| ③ | `VI_POSITIVE` の direction/fix/example から **[X]「ご都合よろしいお日にち御座いますでしょうか」を外した**。日時の提示も疑問形も AIX【内覧日調整】の担当。detect に「ご案内させて頂きます」を足して受付だけで必須を満たせるようにした | 「かしこまりました😊！！／ご内覧可否確認させて頂きます！！」＝ **[X] が消えた** |
| ⑤ | `APPLY_RECEIVED_RE` に「お申込みの**ご意思承り**ました」を追加（実送信0通）。「承りました」単体は7通あるので落とさない | 「かしこまりました！！／YUMAさん**お申し込みさせていただきます**！！」＝ **実送信147通の正解形**になった |

### 開口語・締め・名前を実データで測った（`scripts/audit-style-match.ts`・下書きと実送信2,905組）
```
① 開口語（1行目）の一致: 2,214/2,905件 (76.2%)
   直された組の上位
     94件  お世話 → なし        ← AI が「お世話になっております」を付けすぎ
     92件  お世話 → 名前        ← スタッフは「〇〇さん」だけ置く
     89件  なし  → 名前
     64件  かしこまりました → なし
     48件  なし → かしこまりました
     44件  はい → なし
② 「何卒よろしくお願い致します」で締める
   AI 496件(17.1%) / スタッフ 436件(15.0%)  … AI だけ付けた168件・スタッフだけ108件 ＝ **ほぼ同じ**
③ お客様の名前「〇〇さん」
   AI 997件(47.1%) / スタッフ 1,021件(48.2%) … **ほぼ一致**
   2回以上: AI 22.8% / スタッフ 20.0%        … AI がやや多い程度
```
**締めと名前は実送信どおり。残るズレは開口語、特に「お世話になっております」の付けすぎ（186件）**。
スタッフは冒頭に「〇〇さん」を置くか何も置かない。`resolveGreeting`（G32 冒頭二層）が既に決めている領域なので、
直すならそこの判定を実送信と突き合わせる必要がある（未着手）。

### ファイナルチェックはボトルネックではない（`scripts/audit-final-check-cost.ts`）
```
context_check  中央値 2,838ms  p90 5,509ms
rule_check     中央値 1,484ms  p90 4,561ms
anomaly_scan   中央値   973ms  p90 1,509ms
3パスは並列なので待ち時間は最も遅い約 2.8秒（直列に足すと5.3秒）
指摘なし 157/174件（90%）／ 修正しきれなかった 10件 ／ **失敗したパス 0件**
```
YUMA の実測で生成全体は 20〜27秒。**ファイナルチェックはその約1割**で、ボトルネックではない。

### DeepSeek への置き換えは「やらない」
設計知見「**fail-open の検査を別クラウドに回すと、守りが黙って外れる**」がそのまま当てはまる:
`final-check` の `callSonnet` は Anthropic に `output_config:{format:{type:"json_schema", schema:ISSUE_SCHEMA}}` を送って
**出力の形を強制**しているが、`toOpenAIBody` はこの項目を変換していない。DeepSeek に回すと形の強制が黙って消え、
返事が JSON でなければ `JSON.parse` が失敗 → `callSonnet` が throw → そのパスは **fail-open で
`passes_completed` に載らず、下書きはそのまま通る**。つまり「安くなった」ように見えて**検査が動かないまま安くなる**。
今回の実測でも失敗パスは0件＝**今は全パスが動いている**ので、これを壊す変更は割に合わない。
（所要時間も全体の1割なので、速度の面でも動機が弱い）

### 黄金ルール（追加）
- **「AIX から送る物は通常返信に書かせない」が判断の軸**。日時の提示・申込の実行・見積の作成はスタッフが
  AIX から送るので、本文は受付だけにする。セルの指示がそれと逆を向いていないか、実送信で確かめる
- **締めと名前は既に実送信どおり**（17.1%/15.0%、47.1%/48.2%）。直すべきは開口語だけ、と数字で分かった
- 事例 𝒮（62d01e33）: 09/16 15:21 にスタッフが審査中→物件提案中へ（stage_history manual 1件）。審査管理側は `screening` のまま・applying の印は両方 false で、9/14 の直し（後戻りさせない）と 9/15 の直し（前回と同じ値なら動かさない）は**効いていた**
- **残っていた穴**: 手で戻した後に審査管理側の状態が**別の値に変われば**（screening→contract 等）「新しい出来事」とみなされ、`resolveSyncedStatus` の「先へ進める」で審査中・契約に戻る。届いた値だけを見る防御は、相手の値が動いた瞬間にまた人の判断を上書きする
- **直し（人の判断を一次情報として持つ）**: `conversations.status_manual_back_at`（列追加・migrate-schema 同時更新）。画面で状態を変えた時に `resolveManualBackMark(from,to)` が段階を見て印を**付ける（後戻り）／外す（前に進める・同じ段階・成約や契約などの終端）**。同期側 `resolveScreeningSync(..., { manualBack })` は印がある間は状態を一切書かず `screening_last_status` だけ更新する。**また進めたい時はスタッフが手で進めれば印が消える**ので解除の操作は要らない
- データ: 手動の後戻りのまま残っていた2件（𝒮・隼斗 9b9b81ba）に stage_history の時刻で印を遡って入れた。愛乃は前進なので対象外
- テスト: `synced-status.test.ts` 14件（タクミ7・隼斗4・𝒮3）
- 設計知見: 「人が手で戻した判断は『印』で残し、自動同期はその印を見て黙る」（同期／状態管理／汎用）。同じ穴を塞ぐのは3回目（9/14 タクミ→9/15 隼斗→9/16 𝒮）

## 決定論で記録できる送信は LLM に読み直させない／物件を送れば決まる約束は【今日中】（竹内・2026-09-16・Hina 事例・コミット 464292da）— 黄金ルール
- 竹内: 「物件ピックアップをカレンダーに入れる。なんで見積書が入ってしまったのか、原因見つけて改善する。またこのように物件送ったら決まる場合は今日中のタスクなので【今日中】とつけてカレンダーに予定を入れる」
- 事例: 𝐻𝑖𝑛𝑎 のカレンダーに「𝐻𝑖𝑛𝑎 **御見積書送付** Jino花園町」（14:54）が入っていた。中身は 14:54 の手打ち「🌟Jino花園町／（オススメポイント）／・家賃78,000円・共益費10,000円…」＝**物件のオススメ**。`save-reply-example` の Haiku 抽出が費用の数字を見て「御見積書送付」と誤読した
  - 15:10 の「新たにピックアップしてお送りさせて頂きます」は【必ず】の決定論の経路で**正しく登録されていた**（2つの経路が並走していた）
- **直し①**: 送信時の記録（`classifyStaffTextFacts`）で「送った・約束した」と分かる通（properties_sent / estimate_sent / pickup_declared / estimate_declared / confirmation_promised）は **Haiku を呼ばない**（ログ `calendar:haiku-skipped`）。決定論の【必ず】が作るので誤読も二重登録も起きない。分類できない通（内覧の待ち合わせ・申込・電話・写真）だけ従来どおり
- **直し②【今日中】**: 物件を送れば決まる約束（**ピックアップ・御見積書**）は title と notes の頭に【今日中】。確認の約束は管理会社の回答待ちで当日とは限らないので付けない（実データ「明日管理会社に確認」）
- **印は判定キーに混ぜない**: 同じ約束かの比較は【今日中】を外した見出しで行う（印を後から足すと、足す前の行と別物になり二重に増える）
- 片付け: 誤登録の ev 531 を削除・既存の未完了の【必ず】7件に【今日中】を付与。テスト8件
- 設計知見: 76ecc03d（カレンダー／約束／決定論／汎用）

## 申込の番手・お部屋止めの確認を「物件確認した（募集状況）」とアナウンスしない（竹内・2026-09-16・カイナ事例・コミット 94d10fa6）— 黄金ルール
- 竹内: 「何故か物件確認したが間違ってアナウンスされるので、そこの原因見つけて改善する」
- 事例: カイナ 12:06 の AIX【申込確定】の本文「1303号室お申込みさせて頂きます／**無事一番手でお部屋止め完了確認出来次第ご連絡させて頂きます**」→ 12:07 にグループへ「🐈‍⬛さん → AIX【物件確認した（募集状況）】」（12:53 にも再発）
- **原因の連鎖（どの層も設計どおりに動いた結果の誤り）**: ①`aixTextPromises` が AIX 本文の書き足しを約束として記録（ゆうこ事例の直し）→ sent_facts に confirmation_promised（object=番手）②台帳が「確認の約束が未履行」と判定 ③`resolveStaffPromiseAix` が confirmation_promised → property_check_result（Sさん事例の直し。お客様から確認の依頼があった時だけ＝カイナは 11:41 に代理契約の確認を頼んでいたので条件を満たした）④decision_source=`promise:check` でセット・グループ通知
- **「確認します」は中身が3種類**（この見分けが抜けていた）: 物件の募集状況→AIX【物件確認した】／条件・交渉・代理契約→AIX【確認した（条件・交渉）】／**自分の申込の進捗（番手・お部屋止め・お申込完了・審査）→ AIX は無い（手打ちで報告）**
- 実データ（120日）: この型13件すべて、その後は手打ちの報告（「無事一番手にてお申込み完了しております！！審査の進捗あり次第ご連絡させていただきます」）。AIX【物件確認した】は**0件**
- 直し: `aix-task-link` の APPLY_PROGRESS_CHECK_RE（番手・お部屋止め・お申込完了・審査の進捗/結果/状況/通過）に当たる時は property_check_result を出さない（確認の対象と直前のこちらの本文の両方で見る）。募集状況・代理契約の確認は従来どおり。約束そのものは本物なのでカレンダーの【必ず】には残る（手打ちの報告で閉じる）
- 誤って出ていた AIX要対応 1件（b046a729・🐈‍⬛）は dismissed 済み。テスト32件
- 設計知見: 06d1bef5（穴:G5／約束／誤アナウンス／汎用）

## 「物件ピックアップか返信か」の2択を広げた — 左のボタンはブレインが選んだ AIX（竹内・2026-09-16・慶次事例・コミット 45ec547d）— 黄金ルール
- 竹内: 「この場合は物件ピックアップと返信の2択をセットする。場合によってはここはいきなり物件ピックアップで詰めるのが良いし、または返信して約束して、物件まとめて送った方が良いから、これはスタッフの状況にもよるので、2択でセットする形とする」
- 事例: 慶次 11:40「礼金10万がネックですねぇ／初期費用がどれぐらいか／今から仕事ですので、他にあれば、送っておいてください。／確認して見たい物件があれば、ご連絡致します。」→ 画面は AIX 物件ピックアップの**1択**だった
- 実データ（120日・「他にあれば送って」型 9件）: スタッフの次の一手は**返信して約束が5件**（「かしこまりました！！新着でオススメできるお部屋お送りさせていただきます」）・AIX で即送付は**0件**。どちらも正解になりうるので選ばせる
- **仕組み**（`app/lib/two-choice.ts`・純関数・テスト7件）: 出す場面＝物件提案中×送付済み物件あり×（条件のトレードオフ／**他のお部屋の依頼**／ブレインの判断）。出さない＝保留・止めて／確定アクション（内覧・申込・待ち合わせ）／お客様が断っている
  - **はっきりした依頼は条件の変更より優先**: 慶次の場面はブレインが condition_change_type（礼金がネック）を立てており、旧の除外「新しい条件の追加は物件探しが正解」で2択が消えていた。依頼が無い条件の変更だけなら従来どおり1択
- **画面**: 2択カードの左ボタンが**ブレインの AIX**になった（旧: 物件オススメ固定で、物件ピックアップを選んでいても「AIXで物件オススメ」と出ていた）。押した時の動きは通常の AIX 帯と同じ。どちらを押したかは learn-action-patterns に記録（action_type=two_choice）
- 設計知見: fd5387a7（2択／UX／汎用）。「2択を広げる時にやること」①②③（2026-09-15 の宿題）をこれで消化

## AIX【申込確定】でお部屋が決まっていない時は「〇部屋の中で何号室で審査をかけるか」を聞く（竹内・2026-09-16・カイナ事例・コミット ea7b4f2e）— 黄金ルール
- 竹内: 「AIXの申込誘導の文で部屋が決まっていなければ３部屋の中でどれが良いか、会話を合わせるボタンで生成。今回の場合部屋３部屋あって、そのなかでどれを選択するかという部分となる」
- 事例: カイナ 11:49「内見は大丈夫なので進めて頂きたいです！」→ 実送信 11:53（手打ち）「かしこまりました！！／代理契約でお申込みさせて頂きます！！／**現在募集の3部屋の中で(1303号室・906号室・506号室)**／お部屋は何号室で審査かけさせていただきましょうか！！」
- **使い方**: AIX →【申込（誘導・決定）】→ **✅ 申込確定** →「候補の号室」に `1303・906・506` と入れて生成。空のままなら従来の2行（決まったお部屋でお申込み）
- **号室はスタッフの入力だけ**: 会話には号室が無い（3部屋の資料は画像で送っている）。AIX の記録（property_names）もマンション名だけ。だから LLM に作らせず、入れた号室・部屋数だけを使う（それ以外の号室・物件名は禁止）
- **仕組み**（`app/lib/room-choices.ts`・純関数・テスト6件）: parseRoomChoices（「1303・906・506」「1303号室, 906号室」「１３０３」「B202室」を〇〇号室に揃える・重複は1つ・物件名や説明文は号室にしない）／shouldAskRoomChoice（**2つ以上の時だけ聞く**。1つなら決まっているのと同じ）／roomChoiceNote。生成は4行の型（①かしこまりました ②この会話の申込の形でお申込み ③現在募集の〇部屋の中で(…) ④何号室で審査かけましょうか）
- 申込の形（「代理契約で」）は**会話にある時だけ**付ける（推測で書かない）

## AIX【確認した（条件・交渉）】に「代理契約について」— 物件名＋可能/不可だけ入れて会話を合わせる（竹内・2026-09-16・カイナ事例・コミット 1169d690/0021c31a）— 黄金ルール
- 竹内: 「管理会社に確認したに代理契約についてのピッカーをつくる。この場合 確認した（条件・交渉）から返信する形とする」「実際におくった内容このように物件名反映される部分と 代理契約可能かのボタン（可能か、不可）これで会話を合わせるボタンで生成する形とする」
- 事例: カイナ 11:41「こちら代理契約可能か聞いてみて欲しいです😖」→ 実送信 11:48（手打ち）「アーバンフラッツ心斎橋に代理契約可能か確認させて頂きましたところ／代理契約可能となります😊！！」＝**挨拶なしの2行**（直前 08:58 で既に「よろしければご案内させて頂きます」と案内済みなので誘導も足していない）
- **使い方**: AIX →【確認した（条件・交渉）】→ 管理会社に確認した → **代理契約について** → 物件名を入れて「⭕️ 可能／❌ 不可」を選び「💬 会話を合わせる」。入れるのはこの2つだけ
- **仕組み**: `check_pattern = mgmt_proxy`。①`scene-patterns` の PROXY_CHECK_REQUEST_RE（代理契約＋可能/可否/出来る＋疑問・依頼）でお客様の依頼を拾う ②`aix-scene-evidence` が S3 で property_check_result + mgmt_proxy（保証会社・審査より先に見る）③`aix-taxonomy` に入れたのでブレインの指示が「AIX【確認した（条件・交渉）】を押してください: 代理契約の可否の確認結果を…」に変わる ④`aix/action` の MGMT_PATTERNS.mgmt_proxy が2行の型で生成
- **語彙は2つに分ける**（汎用の型）: 結果を分類する広い判定（taxonomy 用 `/代理契約/`）と、お客様の依頼を拾う狭い判定（scene 用）。実データに「代理契約でお願いします！」（申込の意思）「代理契約で、入居者は私一人になります！」（申込の情報）「代理契約できる物件ありますでしょうか？」（物件探し）が混ざるため、1つの正規表現を使い回すと誤検出する
- **本番4回で直した4点**: ①挨拶が付いた → この種類だけ挨拶フレーズを渡さない ②「アーバンフラッツ心斎橋代理契約可能か」と助詞が落ちた → format に「に」を書く（rules で言うだけでは落ちる）③内覧の誘導が重複 → 3行目は「この会話で内覧も申込も一度も案内していない時だけ」④不可の時に会話に無い物件名（YMK NAMBA）を持ち出した → 他の物件名・他の部屋の可否は書かない
- テスト: aix-scene-evidence 74件（代理契約6件）
- 設計知見: e4302624（AIX／check_pattern／汎用）

## 今日約束した事はカレンダーに【必ず】＋お客様名＋要件、AIX で履行したら完了（竹内・2026-09-16・慶次/𝒮 さん事例・Fable5・コミット 3238c1c7）— 黄金ルール
- 竹内: 「今日約束した事はカレンダーに【必ず】と入れて、お客さん名と要件いれる（AIX あわせて）。そうしたら予定漏れがなくなるので、お客さんに対して漏れる事がなくなる。連絡もれが多い」
- 事例: 慶次 10:28「ピックアップ出来次第お送り＋**保証会社の件も確認させて頂きます**」→ カレンダーは [Brain AIX] の推測行だけ（保証会社の確認は無い）。𝒮 10:27「管理会社に交渉頂きます／確認出来次第ご連絡」→ LLM 抽出で1行（お客様名なし・翌日 10:30 に自動完了）
- **Fable5 の4方向調査で分かった構造（30日）**: 約束（sent_facts promised）375件のうちカレンダーに残るのは4割弱／1通に約束2つは 19通38件に対して6行（2つとも入った通は0）／[Brain AIX] の的中 43.6%・履行直後に同じ推測を再登録（慶次 507→515）／送信文の経路が存在しない列 `display_name` を select して **9/1 以降 199件が全部お客様名なし**／`calendar-auto-complete` が時刻経過で全部 is_done → 未履行がカレンダーに存在できない（done 96〜98% は履行率ではない）／「確認します」の手打ち 340通のうち台帳の判定に当たるのは 105通（当たらない 235通中 123通は3日以内に報告＝本物の約束）
- **仕組み**（`app/lib/promise-calendar.ts`・純関数・テスト8件／列追加なし・LLM なし）: 送信時の記録（`classifyStaffTextFacts` の promised 3種）→ title「お客様名 要件」・notes 1行目「**【必ず】要件**」（【時間確保】と同じ notes 先頭の印）・約束の文・押す AIX・約束した日。`planPromiseInsert`（同じ要件の未完了は二重に作らない）／`planPromiseCompletion`（物件送付→ピックアップ＋募集状況・番手・管理会社の確認／御見積書→見積書＋同上／確認結果の報告→対象一致／保証会社の案内→保証会社の確認）。「新着が出次第」は行にしない
  - `sent-facts.ts syncPromiseCalendar`: recordStaffTextFacts / recordAixFacts の直後に「履行で閉じる→約束を足す→先に立っていた [Brain AIX] を置き換え」。予約送信は予約時点で閉じず（log-aix-usage `scheduled`→`skipCalendar`）、実送信（send-scheduled-messages）で本文から同期
  - `calendar-auto-complete`: 【必ず】（内覧以外）は時刻経過で完了にしない＝**履行するまで残る**。`morning-report` 先頭に「🔴 お客様との約束・未履行」（期限切れ7日以内・30件）。カレンダー画面: 赤バッジ「【必ず】約束」「⚠ 期限切れ」・要件と AIX を表示・期限切れは今日の一覧の先頭に繰り越し・編集しても印が消えない
  - 分類の直し（`action-ledger.ts`）: 確認の約束を**文単位**で拾う（旧: 通にピックアップの宣言があると確認の約束を捨てた）。「〇〇の募集状況確認させていただきます」の素の形も約束（条件付き「お送り頂き次第…」は除く）。返信生成・最終チェックが共有する STAFF_CONFIRM_DECL_RE は変えていない
- **批評（2視点）で直した所**: 閉じ方が種類一致だけだと「確認します」を物件・見積で答えた分（14日で 40件中 12件）が偽の連絡漏れになる→届け物でも確認を閉じる／AIX の予約送信は予約時点で約束が閉じる→実送信まで待つ／手書き【必ず】が内覧に付くと永遠に完了しない→内覧は除外
- 確認: YUMA で本番 DB を通した（2行作成→同じ約束で増えない→AIX 物件オススメでピックアップだけ完了→AIX 保証会社についてで完了→片付け）。`.or("notes.is.null,notes.not.like.【必ず】%,event_type.eq.viewing")` は PostgREST で通る
- **残**: ①画像だけの送信（send-line-message に message なし）は記録されず、画像でピックアップを届けた分（30日で 231件中 12件）はピックアップの【必ず】が残る→手で済みか「画像送付あり」の注記が次の一手 ②会話画面の「やること」バナーに【必ず】を出す導線は未実装 ③直近3日の未履行の約束 9件（慶次 保証会社・𝒮 管理会社・🐈‍⬛ 番手・名無しの権兵衛・ゆうこ/みく/H/隼斗/ℳ のピックアップ）は竹内さん承認のうえ遡って登録済み（ids 521〜529・9/16 12:xx） ④初週は朝の報告の🔴件数と手動「済み」の頻度を見て語彙（BARE_CONFIRM_DECL_RE・CONDITIONAL_PROMISE_RE）を調整する
- 設計知見: d8e7e82a（穴:G1／穴:G4／カレンダー／約束／連絡漏れ／汎用）

## 内覧日の「明日」は発言した日で数える／内覧当日の送り出しの後のお礼は返信せず内覧後の挨拶（竹内・2026-09-16・YUYA 事例・コミット 85a0b5ac）— 黄金ルール
- 竹内: 「これ10:30に内覧だったのが、お客さん遅刻して10:40になるので、そこに返信やけど、こんな明日以降ってなんで出たのか。内覧が10:40〜なので、AIX の挨拶ボタン内覧後のピッカーでセットしている形とする」
- 事例: 9/16 内覧 10:30 → お客様 10:03「到着が10時40分頃になりそう」→ こちら 10:04「はい！！大丈夫です！！お気をつけてお越し下さい😊！！」→ お客様 10:21「ありがとうございます🙇‍♂️」→ 下書き「はい😊！！／**明日以降も**気になる点等出てきましたらいつでもお気軽にご連絡ください！！」
- **根本原因（1日のズレ）**: 前日 21:23 の AIX「**明日**10:30にカーザSunⅠ」を、翌朝 09:50 の内覧前の挨拶ピッカーの日時の自動補完（`extract_datetime`）が「**本日**（9/16）の明日」＝**9/17** と解釈 → `viewings.viewing_date=9/17` で登録。履歴を時刻なしで組み、プロンプトが「本日の日付を基準に変換すること」と指示していた（画面も rawCreatedAt を渡していなかった）
  - 波及: `/api/viewings` の phaseDetail が today→**confirmed_future** になり AIX が greeting_viewing にならず meeting_place のまま／「内覧は明日」が生成・ブレインの材料に流れて「明日以降も」になった
  - 同じズレは過去にも2件（8/21 タクミ・9/9 名無しの権兵衛。どちらも当日なのに翌日で登録）
- **直し（3層）**: ①`extract_datetime` は各発言を `absolutizeRelativeDays(text, その発言の時刻)` で絶対の日に直し、行の先頭にも発言日を付けてから渡す＝**LLM に相対の語を見せない**（page.tsx は rawCreatedAt を渡す）②扉の一文の頭の日付の修飾を出口で落とす（`stripDateQualifierFromOpenDoor`。実送信365日で扉 185件中 日付語 **0件**。「今後も」「引き続き」は触らない）③**内覧当日 × お客様のお礼だけ × 直前のこちらが送り出し → 返信しない**。AIX【挨拶（内覧後）】をセットし reply_mode=aix（`app/lib/viewing-day.ts`・decision_source=`rule:viewing_day_ack`・テスト12件）
- 実データ（180日）: 内覧当日にこちらが送り出した後のお客様の短いお礼にスタッフは返信せず、内覧後に「〇〇さん本日お時間頂きありがとうございました！！」（60件）を送っている。遅刻・到着・階数の質問には必ず返している
- 画面: ブレインのカードの「内覧挨拶」を押すと**専用ピッカー**が開く（挨拶は AixModal 非対応で、今まで押しても何も起きなかった）。`rule:viewing_day_ack` の時はおすすめが「内覧後」
- 確認（本番・対照実験）: 時刻を渡すと `9/16（水） 10:30`・渡さない旧来は `9/17（木） 10:40`。下書きは 3/3 で「当日は現地にてお待ちしております！！」。実会話の台帳でも day=today・返信しない判定
- 設計知見: aeddde9a（穴:G1／穴:G5／日本時間／汎用）。**残**: 誤登録された viewings 3件（YUYA 9/17・タクミ・名無しの権兵衛）の日付は未修正

## 会話の時刻を LLM に渡す — 8日前のこちらの発言を「先程」と書かない（竹内・2026-09-16・𝒮 さん事例・コミット a39c1203）— 黄金ルール
- 竹内: 「ここは AIX の管理会社確認したから入れる形で。先ほどって入ってるけど、そこは先ほどではない。日付の把握が出来ていないので原因を調査する」
- 事例: こちらの最後の発言が 9/8(火) 10:44（最長入居時期を1ヶ月半＝10月23日ごろまで延ばせると報告）→ 8日後 9/16(水) 10:08 にお客様「確実な入居日が11月中旬なら確実なのですが難しいですかね？😢」→ 10:23 の下書きが「**先程は**10月23日ごろまでの延長が可能とご案内させて頂きましたが…」
- **AIX は正しく動いていた**: ブレインが 10:09 に【物件確認した（管理会社確認）】をセットし自動下書きは全て止まっていた（ログ「reply_mode=aix → draft skip」「自動ドラフト中止(A)」）。画面に出ていた下書きは 10:23 の**手動生成**（caller=manual＝ゲートの対象外）。残る問題は「先程」だけだった
- 原因（材料が届いていない・穴:G1）: generate-reply も aix/action も会話履歴を「スモラ: 本文」「お客様: 本文」の行で組み、**時刻を一切渡していない**。LLM から見ると全発言が等距離なので、直前の話題＝直前の時刻と読んで「先程」と書く。日付の語を直す層（yasuki 事例）はあったが、経過時間の語（先程・先ほど・さきほど）を見る層が無かった
- **仕組み**（`app/lib/relative-date.ts`・テスト14件）: ①材料 `buildConversationClockNote`＝「今: 9/16（水） 10:23 ／ こちらの最後の発言: 9/8（火） 10:44（8日前）→ 3時間以上前なので『先程』『先ほど』とは書かない（日付に触れずに書く）／ お客様の最新メッセージ: 9/16（水） 10:08（15分前）」を1ブロックで指示に足す（generate-reply は tpoGuidanceNote の後・aix/action は recentHistory の前）②出口 `fixStaleRecentReference`＝3時間超なら文単位で「先程/先ほど/さきほど(+は/の/に/、)」を落とす（applySurfaceFixes・AIX の finalize。ログ `aix:stale-recent-ref`）。**お電話・ご来店・ご内覧・対面・ご面談の文は触らない**（LINE の発言ではないので「先ほどはお電話ありがとうございました」は正しい）
- **履歴の行に時刻を足さなかった理由**: 行頭「スモラ:」「お客様:」の形に依存する処理が generate-reply だけで7か所あり、行を変えると静かに壊れる。**形を変えず別ブロックで足す**
- 確認: 𝒮 さんの場面を本番で5回（会話 ID なし＝DB に書かない）→ 5/5 で「先程」なし、内容も実送信「改めて管理会社に11月中旬でのご入居が可能か交渉頂きます！！／確認出来次第ご連絡させて頂きます」とほぼ一致
- 設計知見: 0908c282（穴:G1／日本時間／プロンプト／汎用）。日付の語は yasuki 事例（2860030b）

## AIX 物件確認した×会話を合わせる — 内覧の流れを決定論で判定し、締めを「よろしければご案内」に（竹内・2026-09-16・カイナ事例・Fable5・コミット 83ae30de）— 黄金ルール
- 竹内: 「会話を合わせるおしたら会話の内容と合わせた実際に送ったような内容（内覧の話しだったので内覧）で LINE 送るようにする。重要な部分を読めていなかった可能性がある。根本的な部分を改善する」
- 事例: 前日に内覧を提案（9/16 15:30〜17:00・返事待ち）→ お客様が別物件の画像で「この物件対応できますか」→ 物件確認した（物件あった・御見積書なし・資料3枚・内覧誘導なし）の会話を合わせるが「最大限割引しました初期費用の御見積書作成しお送りさせて頂きます」で締めた。実送信「こちらの3部屋現在募集中となっております！！／よろしければご案内させて頂きます！！」
- 原因（Fable5 の3方向調査）: ①内覧の流れ（打診中・お客様が見たい）を決定論で拾って締めを縛る層が無い ②「入れなかった事柄」（御見積書なし・部屋数）を約束させない指示が無い ③**通常返信用の規則が会話を合わせる経路に流れ込む**（GENERATION_SYSTEM「物件画像→見積書作成宣言を必ず」・DB ルール PROP-URL-REPLY-001「内覧案内を混ぜるな→次は見積書送付」・DIFF-POLICY-*・✏️改善例 06e11717 が逐語一致）。ブレインの avoid_topics「見積書」は参考扱いで負けた ④画面の「内覧誘導」は新しい日程を出す専用（初期値なし）で「打診中の続き」を表す入力が無い
- 実データ（180日・生成⇄実送信193ペア）: 生成は御見積書を約束する型（141件）。内覧の流れがある会話では実送信で内覧語が足される（13件 vs 流れなし4件）。複数資料は「こちらN件／N部屋」がスタッフの型（入力に複数物件がある13件で77%）
- **仕組み**（`app/lib/viewing-thread.ts`・テスト14件）: resolveViewingThread（直前48時間・messages の時刻。こちらの打診→受諾／キャンセル／待ち合わせ／内覧後のお礼／枠が過ぎた で続きではない。打診が無くてもお客様の「見てみたい」なら続き。常に reason 付き）→ サーバは確認結果の行に「締めの方向: 内覧の続き」「御見積書は同封しない→約束を書かない」「部屋数」を足し、糸口ブロックを渡し、DB ルールから PROP-URL-REPLY-001・FEEDBACK-d6f30f25・DIFF-POLICY-* を外す（fetchPromptRules の exclude・固定の型の AIX 生成側には残す）→ 出口の決定論（御見積書なしなら約束の行を落とす／続きなら新しい日時を落とす／「よろしければご案内させて頂きます！！」が無ければ足す／「こちらのN部屋」）。ログ `aix:pcr-viewing-thread`・判定は aix_generate_log.conditions_snapshot.viewing_thread に残る
- **画面**（AixModal 物件あった）: 内覧誘導が3択「流れを続ける／日程を出す／なし」。会話の判定で「流れを続ける」が自動で入り緑の文で根拠を出す（押し直せる＝スタッフの入力が正・旧画面は null でサーバの判定）。資料2枚以上の物件に「この資料は何部屋分？」チップ（初期値は枚数・未選択なら数は書かない）。body.viewing_continuation / prop_room_counts
- 確認: カイナを本番で6回（自動判定3・流れを続ける2・なし1）→ 6回とも御見積書の約束なし・「よろしければご案内させて頂きます」あり・5回は実送信とほぼ同文（「アーバンフラッツ心斎橋のお部屋、確認させて頂きましたところ、こちらの3部屋現在募集中となっております！！／よろしければご案内させて頂きます！！」）。1回は LLM が確認前の文を書き既存の作り直しゲートで直った。テストの aix_generate_log 6件は削除済み。スマホ画面の3択・チップの実操作は未確認
- 設計知見: a0665780（会話を合わせる／穴:G1／穴:G3／汎用）

## 内覧の候補日時は「時間確保」でカレンダーに置き、決まったら残りを消す（竹内・2026-09-16・カイナ事例・コミット 02c99008）— 黄金ルール
- 竹内: 「このように内覧調整いれたらカレンダーで時間確保とする。決定したら確保しているそのお客さんの候補時間他のは消えるようにする」
- **使い方**: AIX【内覧日調整】を送ると、送った文の候補日時（「明日 9/16(水) 15:30〜17:00」「9/18(金) 10:30〜11:30 / 17:00〜18:30」）がカレンダーに自動で入る（スタッフの手入力と同じ形: title「〇〇 内覧」・メモの先頭【時間確保】）。**待ち合わせを送った時**に、決まった日の確保が本当の内覧（【物件】…／内覧方法: 未入力）に変わり、そのお客様の残りの確保は消える
- **中身**（`app/lib/viewing-hold.ts`・テスト8件）: parseCandidateSlots（「9/16(水)」の (水) を時刻と読まない・時刻が1つなら2時間枠・日付の無い行は落とす）／holdEventRow／planHoldCleanup。送信のたびに前の確保を消してから入れ直す（送り直しで二重にならない）
- 空き時間の計算（calendarSlots）は確保も埋まった時間として数える＝**他のお客様には同じ時間を出さない**。ただしそのお客様自身の確保はそのお客様への計算では外す（同じ枠を出し直せる）
- お客様向けの内覧の案内 cron は別テーブル（viewings）なので、確保でお客様に通知は飛ばない。過ぎた確保は calendar-auto-complete で自動的に済みになる
- 確認: テスト会話 YUMA で3件の確保を登録 → 9/18 17:00 に決定 → その確保だけ本当の内覧に・他2件は削除（行は片付け済み）。スマホ画面での実操作は未確認
- 未対応: 物件ピックアップの内覧提案・空室確認の結果に付ける候補日時は確保にしていない（内覧日調整だけ）

## お客様の「明日」は日本時間の暦で数え直す（日をまたいだら「本日」・過ぎていれば日付に触れない）（竹内・2026-09-15→16・yasuki 事例・コミット 2860030b）— 黄金ルール
- 竹内: 「お客さん昨日の返信で明日と言っている。もう今日なので、明日入れない。日本時間基準に考える」
- 事例: お客様 9/15(火) 18:15「確認したい事がありますのでまた明日午前中に連絡させて頂きます。」→ 返信は 9/16(水) 8:37 で下書きが「明日午前中のご連絡お待ちしております😊！！」。実送信は日付に触れず「ご連絡お待ちしております」
- 原因3つ: ①ブレインの判断（9/15 18:15）が方向「明日午前の連絡を待つ姿勢」・timeline「明日午前」と**相対の語のまま保存**され、翌朝の生成が写した ②生成の指示の例文が「明日また連絡します」→「明日のご連絡お待ちしております」と写す形を教えていた ③出口に日付の直しが無かった（「今日の日付」「曜日表」はプロンプトにあるが、お客様の言葉を写す動きは止まらない）
- **仕組み**（`app/lib/relative-date.ts`・テスト9件）: 明日・明後日・明々後日・昨日・一昨日…を「その発言の日（JST）＋N日」に直す → 今から見た言い方（今日=本日／+1=明日／+2=明後日／3日以上先は M/D（曜）／過ぎた日は日付に触れない）。①ブレインは reply_direction・future_timeline・key_topics を絶対の日で保存 ②生成の指示に「お客様の『明日』＝9/16（水）。今は9/16なので『本日』と書く」 ③出口 applySurfaceFixes で待つ文の中だけ決定論で直す（こちらの新しい約束「明日一番で確認させて頂きます」は触らない）
- 実データ（180日）: お客様の「明日」に同じ日に返信した55件はスタッフも「明日」33件、日をまたいだ9件は「明日」0件（本日3・日付に触れない6）
- 確認: yasuki の場面を本番で7回（会話 ID なし＝DB に書かない）→ 7回とも「本日午前中のご連絡お待ちしております」・「明日」0

## こちらの締めの後のお礼は返信せず連絡待ち（AIX 物件ピックアップ＋物件オススメ）・送った文と同じ下書きを出さない（竹内・2026-09-15・朱莉事例・コミット 45dd9d7d）— 黄金ルール
- 竹内: 「前に送ってる文と同じ内容を生成しない。ここは返信せずに、連絡を待つ形なので、物件ピックアップと物件オススメの AIX をセットしておく」
- 事例: AIX 物件ピックアップ（19:12）→「ありがとうございます！確認してみます！」→ こちら「はい😊！！朱莉さん気になる点出てきましたら何時でもお気軽にご連絡ください😌！！」→「ありがとうございます！」→ 下書きが直前の締めとほぼ同じ文（ブレインは AIX なし・方向「感謝を受け取り待ちの姿勢で締める」。最終チェックの重複指摘は warning 止まり）
- **場面の判定**（`app/lib/closed-ack.ts`・テスト11件）: お客様の最後の連投がお礼・了承だけ（analyzeSubstance.isAckOnly）＋直前のこちらの文字の発言が締めで終わる（「いつでも／何時でも…ご連絡・お申し付け…ください」「ご連絡お待ちしております」。お電話・ご来店の約束と、最後がお客様への質問は除く）
- **ブレイン**: その場面 × 物件送付済み × 提案中（hearing/proposing）→ AIX【物件ピックアップした】＋2つ目【物件オススメ】・reply_mode=aix（自動の下書きなし）・note「返信不要（連絡待ち）」・decision_source=`rule:closed_ack_wait`。画面はブレインのカードに2つ目の AIX ボタン（`alt_actions`）を並べる。AIX要対応（グループ通知）・AIX モードの自動検索は通常どおり動く
- **出口の重複防止**（全場面）: 下書きが直近3件のこちらの文とほぼ同じ（正規化＋文字の2つ組 Dice 0.85・数字が全て同じ）なら、自動は下書きを出さない（`ai_draft=__SHOWN__`＝表示なし・bg-async の保存と開いた時の再生成も止まる）／手動の「AI文案を作成」は block の指摘 `DUPLICATE_OF_SENT`
- 実データ: こちらの締めの後のお礼（8月〜10件）は返信しない 8（うち4件は後でこちらから AIX で物件送付）・返信 2（どちらも新しい内容）。重複判定はスタッフ実送信60日 3,988通中15通（全て送り直し・誤字直しの再送。数字の一致条件を足す前は別の号室・金額の御見積書カードが 0.89〜0.91 で誤判定）
- 確認: ①朱莉の今の会話でブレインの今回の発言の層を実行 → action=property_send・alt_actions=[property_recommendation]・reply_mode=aix・rule:closed_ack_wait ②本番の返信生成に朱莉の会話を流す（会話 ID を渡さない＝DB に書かない・3回）→ 締めの繰り返しの回は `DUPLICATE_OF_SENT:block`、新しい内容の回（新着で良いお部屋出次第お送り）は指摘なし
- 注意: 重複判定は「ほぼ同じ文」だけを止める。短く言い換えた締め（「またお気軽にご連絡ください」）は通る → 本命はブレインの場面の判定（自動の下書きを作らない）。スマホ画面での2つ目の AIX ボタンの確認は未実施
- ブレインの判断は新しいお客様の発言・sweep の時に作り直される（朱莉は次の分析から AIX がセットされる）。コミット 45dd9d7d・67d51389

## 物件ピックアップの会話を合わせる — 期限の受け止め・新着でも会話を合わせる・夜にこちらから届ける挨拶（竹内・2026-09-15・慶次事例・コミット 475800ae・9292767e）
- 竹内: 「会話を合わせるボタンおしたらこのような文を作る」。慶次の実送信（22:07）: 「慶次さん夜分遅くに失礼致します！！／無事ご入居間に合いますようにサポートさせて頂きます！！／現在募集が出ているお部屋で慶次さんのご条件に近いお部屋全てピックアップさせて頂きました！！／お手隙の際にご査収ください😌！！」
- 経緯: 審査否決（9/14）→ お客様「まさか、ダメだと思ってなかったので10月末で今の家を退去する旨を管理会社に言ってしまったので困りました😓」→ 8.7時間後に物件送付。AIX は新着モードの固定テンプレ「新着で慶次さんにオススメできるお部屋が5件募集にでました！！」
- 原因（本番で再現）: ①新着＋希望条件なしは「会話を合わせる」でも固定テンプレに早期 return していた ②期限・困りごとを糸口に拾っていなかった ③新規モードで試すと「独立系の保証会社のお部屋を中心に」「並行してお申込み・審査を」を創作（situationNote「審査に落ちた→緩い保証会社を訴求に入れる」が原因）・5日前の「給与明細のご準備ありがとうございます」 ④申込フォームの「ペット飼育有無 無し」「駐車場（台数）0」を続いている事情として拾う所だった・「友人に名義を貸した」を代理契約と取り違えた
- 直し: 新着でも会話を合わせるの経路へ／期限の糸口（DEADLINE_RE: 退去の旨・退去を伝えた・更新しない・今の家を出る・急遽・間に合う。物件の退去予定を聞く質問は除く）→ 挨拶の次に「無事ご入居間に合いますようにサポートさせて頂きます！！」を決定論で差し込む（ensureDeadlineSupportLine）／こちらの経緯（審査否決・募集終了）と「お部屋探しさせていただきます」を糸口に／フォーム項目・「無し」の答えを除外・名義は契約の名義だけ／古い話へのお礼を落とす（stripUnanchoredThanksLines: お礼の対象がまだ応えていないお客様の発言に無ければ）／会話を合わせるに situationNote・summaryNote を渡さない／新着の②は「新着で…」か「現在募集が出ているお部屋で…ご条件に近いお部屋全て」
- **AIX の挨拶（全種）**: 夜 21:00〜4:59 にこちらから届ける時（お客様の最後の発言から90分以上・その日まだ送っていない）→「〇〇さん夜分遅くに失礼致します！！」。90日の夜の送信: こちらから（その日初めて）夜分6／お世話2、返信（90分以内）夜分1／お世話13。**返信には入れない（Aoi 事例 9/12 のまま）・お世話になっておりますと重ねない**（finalize の normalizeBannedPhrasing に keepNightGreeting）。その日すでに送っている時は従来どおり挨拶行なし（実データは 夜分13／なし11 で割れる）
- 2本目（9292767e）: 実値に夜分を渡しても LLM は手本どおり「お世話になっております」で書いた（5/5）→ 夜分に決まった時は先頭の「〇〇さんお世話になっております」を AIX の仕上げで夜分に置き換え（全種）。入力に無い保証会社・審査の話（「独立系保証会社でご案内可能なお部屋を中心に」）と手本から写した事情の一文（事情が無いのに代理契約の交渉）を stripUngroundedClaims で落とす（キーワード・希望条件・続いている事情・お客様の希望にあれば残す／落としきれなければ notice）
- 本番確認（9292767e）: 慶次 新着3回・新規2回 → 5回とも「慶次さん夜分遅くに失礼致します！！／無事ご入居間に合いますようにサポートさせて頂きます！！／北区・福島区周辺全域から慶次さんにオススメできるお部屋ピックアップさせて頂きました！！／お手隙の際にご査収ください😌！！」。カイナの回帰: 代理契約の一文は残る。テストの aix_generate_log 15件は削除済み
- 実送信との違い: ②はスタッフの「現在募集が出ているお部屋で慶次さんのご条件に近いお部屋全て」ではなく会話のエリア（北区・福島区）で書く。スマホの画面での確認は未実施
- テスト: property-send-match 20件・banned-phrasing 28件・全58ファイル通過

## AIX【物件ピックアップした】に「会話を合わせる」（竹内・2026-09-15・カイナ事例・コミット 20baf897・続き）— 黄金ルール
- 竹内: 「物件ピックアップに会話を合わせるボタンをつける。そこで生成される文は会話を合わせた状態で生成されるようにする」
- 実データ（60日）: 物件ピックアップの AIX 送信 261通中 237通（91%）をスタッフが直していた。直し方は ①条件の羅列を会話の言い方に縮める ②約束・経緯・続いている事情の1〜2文を足す（「お気に召されたお部屋代理契約可能か全て交渉させて頂きます」「無事ご入居間に合いますようにサポート」「募集ございませんでしたので条件広げて」）
- **使い方**: 物件ピックアップの画面で「💬 会話を合わせる」（AIX 生成の上）。再生成は最後に押した方で作り直す。送信時の記録に conversation_match が残る（学習は既存の aix_adapt の流れ）
- **中身**: `app/lib/property-send-match.ts`（糸口の抽出＝前回の送付より後のお客様の気にしていること／こちらの約束・経緯、続いている事情は前回より前からも／内覧誘導と日時の行の除去／前の発言のお礼の繰り返しの除去／ピックアップ行の未来形→過去形／続いている事情の一文の差し込み／手本6通・テスト12件）、aix/action property_send の `conversation_match` 分岐（構成①〜⑤・③は糸口の事柄だけ・数字は入力に無ければ〇〇）
- 出口の決定論（コミット bd037022 まで）: 指示だけでは3/3で落ちた3点を純関数で直す — ①stripRepeatedThanksLines（本日/昨日/先日お時間…ありがとうございました の繰り返し）②fixPickupTense（「ピックアップしお送りさせていただきます」→「ピックアップさせていただきました」）③ensureRequirementLine（代理契約・ペット・駐車場・保証会社/審査の事情があって本文に無ければ、ご査収の前に「お気に召されたお部屋代理契約可能か全て交渉させて頂きます！！」等を差し込む）。事情はサーバが会話 ID でお客様の発言80件を読んで拾う（直近16件の窓に依頼が無いことがあるため）
- 確認: カイナ（9/15 19:05 の直前）本番3回（bd037022）→ 3回とも②は「エリア広げさせていただき、大きめのお部屋…ピックアップさせて頂きました」（実送信と同じ言い方・過去形）、お礼の繰り返し無し、代理契約の一文あり。テストの aix_generate_log は削除済み
- 固定の型（AIX 生成）は変えていない。スマホの画面での動作確認は未実施

## AIX【保証会社について】— 物件ごとの保証会社・種類を案内し、かぶっていない保証会社の並行審査を勧める（竹内・2026-09-15・YUYA 事例・Fable5・コミット 0b64af69）— 黄金ルール
- 竹内: 「AIX に保証会社についてを作る。物件名・保証会社名（選択・無ければテキストで登録）・種類（独立系・信用系等）を物件ごとに5件＋追加。会話を合わせるも付ける。並行して審査かけるを押したら、かぶっていない保証会社なら並行して審査をかけるのを推奨する旨を入れる（決まりやすくなる）」
- **使い方**: AIX メニュー「保証会社について」→ 物件カード（物件名・保証会社 select・種類 select。会社を選ぶと種類の既定が自動）×5枚（＋物件を追加で6件目以降）→ 選択肢に無い会社は「その他（テキストで登録）」で名前と種類を登録（次回から選択肢に出る）→「並行して審査かける」トグル →「📝 文面を作る（固定）」（LLM 0回）または「💬 会話を合わせる」→ 下書き → 送信
- **文面**: YUYA 9/15 17:31 の実送信の型。名前行→「こちら保証会社一覧となります！！」→種類ごとに「・物件名」＋決まった1文（独立系＝審査基準が緩い／LICC系＝独立系より上がるが信用情報重視ではない／信販系＝クレジット審査で厳しめ）→ 並行 ON なら「保証会社が異なるお部屋並行して審査かけさせて頂く事可能です」＋かぶりは「〇〇と△△は保証会社が同じ（□□）となりますので、どちらか1件の審査」→「よろしければお気に召されたお部屋一度審査かけさせて頂きます」→「※保証会社審査通過後、オーナー審査移行するまでキャンセル料不要」
- **中身**: `app/lib/guarantor-companies.ts`（純関数・テスト28件）: マスタ25社（名寄せ: 日本セーフティ(ー)／Casa・カーサ／エポス(カード)／オリコ→オリコフォレントインシュア／JID→日本賃貸保証 等・既定の種類）・planParallelScreening（同じ会社2物件以上＝かぶり・2社以上で並行）・buildGuarantorInfoText・checkGuarantorFacts（入力に無い会社名を〇〇・語境界・半角カナ）。`/api/guarantor-companies`（GET/POST・内部認証）・テーブル guarantor_companies（本番に作成済み）。aix/action `guarantor_info`（会話を合わせるは静的 system＋事実ブロック → 照合 NG で1回作り直し → notice）
- **記録**: log-aix-usage → sent_facts detail{guarantors, parallel}（台帳 guarantor_explained・ブレインに「物件: 会社（独立系）／並行審査を勧めた」）
- **ブレインも選ぶ**（同日「残りも改善」・コミット後述）: 場面 S3 を分割し、保証会社そのもの（保証会社・独立系・信販系・LICC）の質問 → guarantor_info（after_confirm・signal:scene_S3_guarantor）。物件を指す語が無くても送付済み物件があれば拾う。本文は受付の一文「保証会社確認させて頂きます😊！！」だけ（会社名・通りやすさは AIX）。審査の通りやすさだけの質問（「審査厳しいですか」）は従来どおり 物件確認した→保証会社。実データ（240日）: 旧提案が押されたのは1件だけ・「保証会社はどこになりますか？」への実送信は一覧
- 確認: YUYA の5物件で固定テンプレ（日本セーフティ(ー)の2物件がまとまり「どちらか1件」・オリコ→信販系・日本賃貸保証→LICC系）。会話を合わせるは本番（YUMA）で1回: 事実は全て正しく照合の指摘0。冒頭に「夜分遅くに失礼致します」が入った → AIX の挨拶ヘルパーの夜間分岐を廃止し、AIX の仕上げ（finalize）に normalizeBannedPhrasing を追加（AIX 全種・60日で6通に入っていた）→ **同日 慶次事例で条件付きで戻した**（夜・こちらから届ける・その日初めてだけ夜分。上の慶次の節）
- 設計知見: 事例＋汎用「新しい AIX を足す時の型（2026-09-15 版）」
- 参考にする差分ルール・⭐実例は guarantor_info 単独（AIX_ACTION_TO_STATES）。スマホの画面での動作確認は未実施

## AIX【保証会社について】を開いたら物件と資料の保証会社を先に入れる（竹内・2026-10-06・松浦 麻夜 事例・穴:G4）— 黄金ルール
- 竹内「なぜ物件きかれてるのに反映されていないのか　会話の流れからして送っている物件のことだと認識できるはず…資料に保証会社記載されているので、それも読みとることはできないのか　根本的な部分改善」
- 実物: 10/4 15:51 こちら「🌟H-maison大正VII 106 … 御見積書同封」（新着1件）→ 15:52「こちらのお部屋如何でしょうか」→ 17:46 お客様「ここは保証会社どこでしょうか？💦 ブラックでも通る可能性ありますか？」→ AIX を開くと物件①②とも空・「0件」。スタッフは 19:26 に手で「興和アシストというLICC系」と答えた
- **原因3つ**: ①保証会社についての先入れは `propertyNamePrefill`（売上サポから来た時／お客様が名前を出した時）だけで「ここ」を数えず、会社名は一度も入れていなかった ②見出し「🌟H-maison大正VII 106」（号室の字なし）を送った物件として拾っていなかった（`staffLabelsOf`）→ 今日入った `confirm-target-property` の「ここ＋直前の1通」に当てても、送付を飛ばして2日前の「🌟JPmaison此花 201号室」に決まる所だった ③資料（送った画像の読み取り image_details・売上サポの行 pdf_text／image_lines）に「保証会社: 保証会社利用必須 興和アシスト」と書いてあるのに、保証会社の欄を読む口が無かった（会話に出た会社名だけ候補）
- **直した**（LLM なし・新しい費用 0）:
  - `app/lib/guarantor-target.ts`（純関数）: ①引用返信（quoted_message_id＝LINE の id・引用先が分からなければ決めない）②`resolveConfirmTargetProperty`（名前・共有・直後の送付・「ここ」＋直前の1通）。ただし「ここ」で同じ送付の束（30分以内に続いたこちらの通）に2件以上なら決めない ③指す語の無い質問（「保証会社はどこになりますか」）→ 質問の前の最後の送付の全部（10件まで）。お客様の持ち込み・質問の後の持ち込み・共有文が文のまま、は決めない（空＋理由）
  - `app/lib/guarantor-material.ts`（純関数）: 「保証会社」の見出しの直後だけを読む（元付・管理会社の名前を拾わない）。文字層を先に・会社名が無い時だけ読み取り行（読み取り行の読み違い S全保証・イエントラスト等 7件）。外国籍／否決時／2番手／大手法人の後ろの会社は数えない（「2GTN(外国籍)」は GTN だけ外す）。番号付きの並び・「、」で並べた会社・【〇〇保証】は2社以上＝**決めない**（候補ボタンだけ）。「保証会社利用必須」だけは空。種類は `resolveGuarantor`（マスタ1本）
  - `app/lib/guarantor-prefill-server.ts`＋`GET /api/aix/guarantor-prefill`: 送った画像の読み取り（その会話・号室まで一致）→ 売上サポの行（その会話/お客様 → 全体60日）。画面 `AixModal` は開いた時に1回呼び、スタッフが何も入れていなければ物件カードと会社・種類を入れ、カードごとに「送った資料から自動（〜）・違えば直す」／入れなかった理由／2社以上の候補ボタン。送る時の記録に `giCompany0`（出所 material＝「物件の資料」）
  - `confirm-target-property.ts`: 見出し「🌟建物 106」を物件に数える・お客様の文の照合を建物名の鍵と同じ形（長音・記号を外す）に揃えた（「カーザSun I の保証会社」が当たらなかった）
- **監査** `scripts/audit-guarantor-prefill.ts`（365日・保証会社の質問 48件）: 物件が決まる 16（33%）・決めない32（大半は5〜8月＝送った画像の物件名の記録が無い頃／お客様の持ち込み・申込後の手続きの質問）。決めた物件と返信の物件の不一致 0・先入れの会社と返信の会社 3/3 一致（松浦 麻夜＝興和アシスト・アベニュー西長居＝全保連・ハイツ岩本＝全保連）。資料が無い（no_material）12件は 9/28 より前の送付（送った画像の読み取りは 9/28 週から 83%→97%）
  - 直近10日に送った物件 285件: 資料から1社 137（48%）・2社以上 17・会社名なし（利用必須だけ）93・記載なし 11・資料なし 27。1社の内訳 独立系46・信用系39・信販系28・マスタの種類が不明10・マスタ外14（全件の名前と根拠を目で読んで、プレサンスコミュニティ＝管理会社の取り違え・「サービス」・番号の並びの1社化 等を直した）
- 残り（竹内さん確認待ち）: 興和アシスト・テナントファースト・クレデンス・エフアール信用保証・日本賃貸住宅保証機構(JRAG) 等の種類はマスタで「不明」（スタッフは興和アシストを「LICC系」と書いた）→ どれに入るか一覧で確認／送った画像がまだ読まれていない物件だけ、開いた時に読む（DeepSeek・1枚約$0.006）かは未実装
- テスト `app/lib/__tests__/guarantor-prefill.test.ts`（38件・実物の文字と会話）

## 申込誘導の後の「検討します」→ かしこまりました＋扉1文で締める（竹内・2026-09-15・みく事例・コミット 1bc65e30・穴:G1）— 黄金ルール
- 竹内: 「申込誘導してからの返信なので、はいではなくて、かしこまりましたでお客さんの気持ちを受け入れる形。そして締める。ここでふんわりさせずにちゃんと締める事によってメリハリがつく」
- みく: 物件確認した（…お気に召されましたらお申込しお部屋抑えさせて頂きます）→「長居の方と悩んでいるので検討させていただきます」→ 下書き「はい😊！！／ごゆっくりご検討頂けますと幸いです！！／…」、実送信「かしこまりました😊！！／みくさん気になる点出てきましたら何時でもお気軽にご連絡ください😌！！」
- 原因: 開口語は保留＝了承扱いで はい／締めは検討中なら一律 ごゆっくり＋扉／直前の発言は AIX の種類（確認結果の報告）だけで読み、本文の申込の案内を見ていなかった
- 直し: `isApplyGuideThinking`（直前のこちらの文に STAFF_APPLY_PUSH_RE ＋ お客様が検討・迷い）を開口語（かしこまりました だけ・はい は決定論で置換）・場面（APPLY_THINKING・closingOnly）・締め（「{name}さん気になる点出てきましたら何時でもお気軽にご連絡ください😌！！」）で共有。申込誘導が無い検討中・質問は従来どおり（ごゆっくり・はい）
- 実データ: 過去240日の申込誘導の後の検討11件の実送信は はい6・かしこまりました4 と混在 → 竹内さんの方針を正にした
- テスト: apply-thinking.test.ts（7件）

## 重要な場面は「AIX か返信か」の2択をブレインがセット（竹内さん承認・2026-09-15・みく事例）— 黄金ルール
- 竹内: 「これめっちゃ良い判断。重要な部分は AIX か返信が2択で AIX をセットする形にすれば、自動で間違った返信されないので安心できる」
- みく「長居の方と悩んでいるので検討させていただきます」→ ブレイン action=property_recommendation・reply_mode=aix・two_choice_mode=true・ラベル「比較検討支援」→ 自動の下書きなし、画面は「AIXで物件オススメ／返信する（比較検討支援）」だけ。返信は押した時だけ生成
- 型: 判断が割れる・間違えた返信が高くつく場面は下書きを決め打ちせず2択（左＝AIX・右＝方向ラベル付きの返信）。今の2択カードは左が物件オススメ固定（page.tsx）→ 広げる時はブレインの action に合わせる
- 設計知見: 「重要な場面は AIX か返信かの2択をブレインがセットする」（タグ 2択・竹内さん承認）

## AI の作業メモを形で見分けて下書きに入れない（竹内・2026-09-15・YUMA 事例・コミット a41d0072）— 黄金ルール
- 竹内: 「こんなの絶対にいれない。文に変なデータが入ってしまう」（YUMA の下書き「お客様がスタンプのみで返信されている状況ですね。…短く待つ姿勢のみを示します。」＋3重チェック済み）
- 原因: 作業メモの除去が言い回しの一覧で、新しい言い回しで漏れる（あや→TikTok→YUMA）。AI 下書き180日 2,669件のうち先頭行が作業メモ25件（月2〜5件続いている）
- **形で見分ける**（meta-narration.ts `isPlainNarrationLine`）: お客様への言葉の特徴（！・？・絵文字・呼びかけ・敬語・お/ご付きの語・「となります／おります」。引用の中と「お客様」の三人称は見ない）が無く「〜ます。／〜です。」「確認しました。」で終わる先頭の行を区切りごと落とす。後ろにお客様への文が残る時だけ
- **出口3か所**: applySurfaceFixes（返信生成・最終チェック）／aix/action finalize（AIX・ログ aix:meta-narration-removed）／page.tsx stripInternalTags（入力欄の入口・保存済みの古い下書きも）
- 実測: スタッフの実送信1年 11,278通で変わるのは12通＝全て誤って送られた本物の作業メモ・誤削除0／AI 下書きの作業メモ25件中22件
- 取りこぼし（形で見分けられない）: 「「〜」と決断を示していただいたので…進めます。」（敬語を含む）「礼金が1ヶ月あるため…合致。」（語尾が名詞）。6〜7月の物件資料の作業書き出し（**確認ポイント：**…）は直近70日は無し
- YUMA の保存済みの下書きは作業メモを除いた形に直した（前回の試しの後に元の値として戻していた物）
- 設計知見: 「AI の作業メモは形で見分けて出口3か所で落とす」（旧「出口で必ず落とす」は非現行）

## 一覧に AIX が出ない — 審査管理の同期の上書き／AIX 本文の約束（竹内・2026-09-15・ゆうこ事例・コミット 40053b43・7ec01f7c・穴:G2/G4）— 黄金ルール
- 竹内: 「AIX の物件ピックアップをセットしているのに、LINE 一覧のところで AIX ボタンがセットされていない」
- 一覧の AIX の印（page.tsx isAixBadge）= 判断が AIX かつ（最後の発言者がお客様 または 約束の履行 decision_source=promise:）。帯・グループ通知は別の材料で判定するので、片方だけ出ることがある
- **原因①（ゆうこ）**: AIX【初期費用について】の末尾に「改めてオススメできるお部屋ピックアップさせて頂きます」を書き足して送信 → 送信時の記録は「初期費用の説明」だけ → 約束の履行と判定できず llm。台帳も AIX 記録の行を作る時に同じ種類の送信時の記録を全部使用済みにして捨てていた
  → aixTextPromises（AIX 本文の約束・その AIX 自身が届けた物は除く）を sent_facts に（60日分23件を書き足し）。約束の判定は lastStaffAixTextPromise（同じ送信の AIX 本文の約束）を直前の宣言として扱う。手打ちの主な内容の判定は変えない（主でない約束は60日で972通中16通）
- **原因②（全体）**: 審査管理の同期（sync-from-screening）が会話の last_message / last_sender を、審査管理の「LINE に送っていない AI 自動生成文（スタッフ扱い）」で上書き → お客様の発言が最新なのに最後の発言者＝スタッフ（全315件中92件）。一覧の AIX・要対応の印が消え、bg-async・取りこぼし救済・brain-sweep も止まる
  → 既存の会話のこの2つは同期で上書きしない。審査管理から実際に送った発言（line_message_id あり）が同期で入り会話の最新なら、その発言で更新（下書き・判断も消す）。91件を実際の最新メッセージに合わせて修正
- ゆうこは送信直後の再分析をやり直し → property_send / promise:pickup（要対応は既存・再通知なし）
- 残り: グループの要対応が出たまま、スタッフが手打ちで返した会話（みく・Hina・YUYA・💜）は一覧に AIX が出ない（正しい）。要対応の完了は AIX 送信時だけの設計のため pending のまま
- 見張り: `SELECT count(*) FROM conversations c WHERE c.last_sender <> (SELECT m.sender FROM messages m WHERE m.conversation_id=c.id ORDER BY m.created_at DESC LIMIT 1)` が0に近いこと
- 設計知見: 事例／汎用「派生の状態は一次データを書く所だけが更新する（別システムの値を同期でコピーしない）」

## 内覧後の挨拶で「内覧の内容」を記録 → ブレイン・戦略・返信・AIX の前提に（竹内・2026-09-15・yasuki 事例・コミット 3d1116e8・c216bf37・穴:G1）— 黄金ルール
- 竹内方針: 「息子さんとの状況がわかっていなかった可能性高い。内覧後の挨拶の部分に内覧の内容入れといた方が良い。そうすれば実際に内覧に行ったスタッフが知っている部分が分かる」
- 事例: 内覧後「息子様での代理契約可能」→ お客様「息子に確認の連絡を入れますので夕方くらいに折り返しの連絡をさせて頂きます」→ 下書き「息子様からのご返答お待ちしております」（連絡してくるのはお客様。スタッフは「ご返答お待ちしております」で送信）
- **使い方**: AIX「挨拶（内覧前・内覧後）」→ 内覧後 → 最初の画面の「内覧の内容（内覧に行ったスタッフが分かったこと）」に書く（例: 気に入った物件・契約は誰・誰と相談して決める・気にしている点）→ 4択を選んで生成。**お客様には送られない**。直近3日の内容は開いた時に戻る
- **保存**: 生成する時に今日〜3日前の内覧の記録（viewing_history）へ viewing_report / viewing_report_at を書き、実施済み（done）にする。無ければ今日の記録を作る。未来の予定には書かない。物件名を入れていればその物件を内覧した物件に（/api/viewing-report・viewing-report-store.ts）
- **読む**: ブレイン（今回の発言の層・全項目の分析・戦略の整理）／戦略は内容が戦略より新しければ作り直す（shift=viewing_report）／返信生成（行動台帳の位置）／全 AIX（brainGuidanceNote の末尾・判断が無くても）。文は viewing-report.ts の1か所
- **後処理**（contact-actor・applySurfaceFixes）: お客様が自分で折り返すと言っているのに「〇〇様（から）のご返答／ご連絡お待ち」→「ご返答お待ち」、「〇〇様のご確認お待ち」→「ご返答お待ち」。家族から連絡させる／来る話・管理会社は触らない。スタッフの実送信1年で該当0件
- **確認**: yasuki の会話を本番の返信生成で再現（会話 ID は YUMA）: 内容なし 12回中5回が息子様を連絡の主に（「の」の形。「からの」は0回）、あり 6回中0回（「夕方のご連絡お待ちしております」）。ブレインの試し実行: ありで「息子の同意を得てから正式に申込を決めたい」
- ついでに: 作業メモ「お客様が〜状況ですね。」「〜姿勢のみを示します。」を下書きから除く（YUMA の下書き欄に入っていた・meta-narration）
- 注意（テストの型）: 本番の返信生成に会話 ID を渡すと ai_draft・ai_draft_check が書き換わる → 元に戻す。手元の .env.local に INTERNAL_API_SECRET は無い（内部認証の API は手元から呼べない）
- 設計知見: 事例／汎用「会話の外で分かった事実は会話ログから推測させない」／汎用「生成の有無の比較は1条件6回以上」
- **確認待ち**: 本番の画面で内覧後の挨拶から保存できること（スマホ）・次の内覧後の会話で下書きが内覧の内容を踏まえること

## AIX 待ち合わせを送ったら内覧の予定を作り、内覧方法をカレンダーに入れる（竹内・2026-09-15・隼斗事例・コミット 2d7dcb79・b0893f62・穴:G1）— 黄金ルール
- 竹内方針: 「AIX 待ち合わせ送ったらカレンダー画面開かれて登録する形とする。内覧方法をそこに入力すれば、内覧担当はカレンダー見るだけで内覧が出来る」
- **流れ**: AIX 待ち合わせを送信（予約送信は除く）→ 画面で入れた日付・時刻・物件・住所で内覧の予定を作る → 予定を入れる画面がその予定の編集で開く → 鍵の開け方（現地=オートロック・ダイヤル／管理会社=会社名・電話・住所／itandi）を入れて保存。閉じても予定は残り、メモの「内覧方法: 未入力」でカレンダーに「⚠ 内覧方法 未入力」
- **重複させない**: 同じ会話・同じ日の自動の予定（`件数: 1件 / 物件: （未確定）`）や「内覧方法: 未入力」の予定があれば作らずに更新。この会話のそれ以前の自動の内覧の予定は済みに。手で内覧方法を入れた予定は上書きしない（`isReplaceableViewingNotes`）
- **偽の予定を止めた**: 送信文からの自動登録（save-reply-example の Haiku）が「9/18(金) 10:30〜11:30 17:00〜18:30 ご案内可能です」の候補の提示を約束と取り違え、隼斗で 17:30 の内覧の予定を作って空き枠を埋めていた → 待ち合わせ・内覧日調整の AIX 送信では自動登録しない（`skipCalendarDetect`）＋判定の指示に「候補日時の提示は約束ではない」
- **予定を入れる画面**: 会話の ID を入れるように（旧: 入れておらず、重複の判定も片付けもできなかった）。送信直後に作った予定は更新
- **カレンダー画面**: 内覧は物件・内覧方法・住所を全部表示（住所タップで Google マップ）。会話の画面で作った【物件】形式のメモは、カレンダー画面で開いてもメモのまま編集（旧: 保存すると「件数: 1件 / 物件: （未記入）（現地）」が先頭に足された）
- 中身: `app/lib/meeting-calendar.ts`（`meetingToJst`＝画面の日付・時刻→日本時間／`pendingViewingNotes`／`isReplaceableViewingNotes`／`VIEWING_METHOD_PENDING`）、page.tsx `openViewingCalendarAfterMeeting`、テスト `meeting-calendar.test.ts`（8件）
- **データの修正**: 隼斗の予定 id 487 を「隼斗 内覧 9/18 10:30・Designers KomiNka TAKADONO・内覧方法: 未入力・住所」に、17:30 の偽の予定 id 486 を済みに
- 設計知見: 「AIX 待ち合わせの送信を内覧の予定の確定点にする」・汎用「予定・約束は確定した操作の時点で構造化データから作る（文面からの推定で作らない・欠けは印で見せる）」
- **確認待ち**: 本番の画面で待ち合わせを送った時に画面が開くこと（YUMA で未確認）・隼斗 9/18 の内覧方法の入力

## AIX【初期費用について】を追加 — 御見積書の画像を貼って会話を合わせる（竹内・2026-09-15・ゆうこ事例・コミット 9d9164f4・穴:G3）— 黄金ルール
- 竹内方針: 「AIX から送る費用についての項目となるから適当なこと言わないため、AIX ボタンに初期費用についてをつくる。見積書の画像はりつけて、会話を合わせるボタンで初期費用について説明する形」
- 事例: ゆうこ（オススメ物件送付後）「家賃だけ払ったら住めるんですか？」→ 下書きが見積書を見ずに「家賃・管理費に加え敷金礼金等含む総額となり…ご入居は出来かねます」と断言
- **使い方**: AIX メニュー「初期費用について」（またはブレインの帯）→ 会話で最後に送った御見積書が自動で入る（×で外せる・Ctrl+V／選択で追加・最大3枚）→ 必要なら「見積書に含まれない火災保険」を入力 → 「💬 会話を合わせる」→ 下に出る「読み取った御見積書の内訳」と本文の金額を見比べて送信。新しく貼った御見積書は「一緒に送る」で画像→説明文の順に送れる
- **中身**: `app/lib/cost-breakdown.ts`（読み取り指示＝2列の見積書は自社の列／確定事実のブロック＝含まれている物は「別途」と書かない・火災保険は行が無ければスタッフ入力がある時だけ・日割家賃は金額を書かない／本文の金額を完全一致で照合し無い金額は〇〇円＝送信前チェックで止まる）、aix/action `cost_breakdown` 分岐（Vision → スタッフの実文3通を手本に生成 → 照合）
- **実物で確認**: 御見積書（コーポ平野上町 109,700円・火災保険18,000円を含む）で2回とも項目・合計・日割家賃が正しい。初回は手本の「火災保険が別途18,000円」を写し、含まれている火災保険を「別途」と書いた → 事実のブロックで「含まれている」を明示して解消（金額の照合は金額の実在しか見ない）
- **ブレイン**: 場面の証拠 S9（`customerAsksCostComposition`・物件送付後／見積書の後／物件の特定がある時。S2 入居日・S1 空室より先、S8 安さへの不安・S6' 総額の確認はそちらを優先）→ 見積書送る／確認します／AIX なし を 初期費用について に補正（`signal:scene_S9_cost_breakdown`）。判定は240日の実データ21件で誤検出7件（見積の依頼・金額の質問・契約手続き）を外した
- **本文**: 初期費用について（または S9）の時は、往復文脈の「質問に事実で直接回答」より AIX の方向性（受付の一文）を先に採る・締めは受付の一文・中身の説明の文（費用項目2つ以上／家賃だけで入居／初期費用は〜総額）を受付の一文に置換（validate-reply「初期費用の中身の説明」ゲート）
- 台帳の行為 `cost_breakdown_explained`（初期費用の内訳の説明（御見積書））・新しく貼った御見積書を送った時は見積書送付の事実も残る
- **確認待ち**: 本番で次に同じ質問が来た時、ブレインの帯が「初期費用について」になり下書きが作られないこと・AIX で会話を合わせた文の金額が御見積書と一致すること

## API の漏れ調査と修正 — 出口（fetch）で直す・測る／失敗した物に印／思考の明示（竹内・2026-09-14〜15・コミット 5686be5c・a0f2e957・7df5cb36・9e433958・4654782d）— 黄金ルール
- 調査の結論: 9/14 の $19 はふだんの範囲で暴走なし。キャッシュは主要経路で効いている（返信生成 read 約12万・uncached 2〜3万／ブレイン read 約3.4万）。1時間以上空いた後の最初の返信生成は固定部分12万を書き直す（1回で当たりの約20倍）
- **絵文字の片割れ**: `.slice` で絵文字の途中が切れると Anthropic が 400 `no low surrogate in string`。課金されないので費用では見えず、申込到達会話の学習（7日で29回実行・毎回失敗）・顧客サマリー・週次学習・テンプレおすすめが黙って止まっていた → `instrumentation.ts` で globalThis.fetch を包み、Anthropic/OpenAI 宛ての本文から片割れを取り除く（`app/lib/llm-request-sanitize.ts`・ログ `llm:surrogate-fixed`）
- **使用量の記録**: 全 Anthropic リクエストを `llm_usage_logs` に1行ずつ（同じ出口で応答の usage を読む・`app/lib/llm-usage-recorder.ts`）。再試行・429/529・中断も1行。route＋sys_head（system の先頭80字）で呼び出しを見分ける。**費用・キャッシュの質問はまずここ**:
  `SELECT * FROM llm_usage_daily WHERE day_jst = '2026-09-15' ORDER BY est_usd DESC;`（est_usd は目安。単価 Haiku $1・Sonnet $3・Opus $5／1M 入力で仮置き → コンソールの日次費用と照合して直す）
- **修正で課金される失敗に変わる**: 片割れを直した直後の analyze-applying は 400 が消えた代わりに、思考未指定で思考 1727 トークン → max_tokens 3000 で JSON が切れた（5件とも・本番実測）。直した後は usage の stop_reason / thinking_tokens を必ず見る
- **思考の明示**: Sonnet 5 / Opus 5 で thinking 未指定の約25か所に disabled（rule-organize の毎週の JSON 失敗・corpus2skill の parse_errors・condition-intent の max_tokens 10 も同じ型）。新しい呼び出しを作る時も必ず thinking を書く
- **失敗した物に印（`llm_job_attempts`・`app/lib/llm-job-attempts.ts`）**: 3回失敗で諦める／保存する物が無かった物は done。適用: analyze-applying・analyze-closed-conversations・bulk-judge-knowledge・auto-analyze-losers・update-knowledge・analyze-diffs ⑧（日付の印）・auto-template-candidates（変換済みの後続文）
- **ブレインの再分析**: 前回の分析からメッセージ総数が同じ（何も届いていない）・6時間以内なら分析も書き込みもしない（"unchanged"・`nothingNewSinceLastAnalysis`）。AIX 誘導中の会話を開くたびに同じ発言を分析し直していた（7日で27組）。cached（AIX を空にする省略）にはしない
- その他: LangChain の既定の再試行6回 → 2回（4か所）／bg-async は5回失敗した会話を新しい発言（direct）以外で作り直さない（画面は再生成ボタン）／表示の印 __SHOWN__ で次アクション提案を再取得しない
- **残り（竹内さんの判断待ち）**: ①動いていない cron 3本（update-template-suggest-quality＝POST だけで 405・learn-design-thinking＝?secret= だけ見て 401・aix-analyze-diffs＝廃止のスタブ）— 直すと費用が増える ②ログインなしで LLM を呼べる API（middleware 無し）— RLS 保留と同じ話 ③会話を開いた時の次アクション提案の残りの重複・生成途中で次の発言が来た時の捨てられる下書き
- **確認待ち**: 9/15 11:23 JST の analyze-applying（思考なし・3回で諦める）で learned が付くか → `SELECT result_json FROM cron_run_logs WHERE cron_name='analyze-applying' ORDER BY started_at DESC LIMIT 1;` と llm_usage_logs の stop_reason

## 返信生成のキャッシュと AIX-META による RAG の並べ替え（竹内・2026-09-13・コミット 48ed89ec）
- 測定（gen:blocks）: キャッシュなしの dynamicBlock 約3.6万字＝ナレッジ 11,792・絶対原則 4,900（全顧客共通なのに毎回割引なし）・戦略 2,377・実例 2,183・往復文脈/場面 3,726・履歴 1,730。固定部分は既に1時間キャッシュ
- 絶対原則（importance=10）を dbRules ブロック（system[1]）の末尾へ（区切りは4つのまま）→ 割引なしの入力 32,572→27,733（1回あたり入力費用 約1割減）
- ナレッジの並べ替えに新しい判断の時だけ推奨 AIX の話題 +0.08・質問/話題/返信の方向の語 +0.05（knowledge-aixmeta-rerank.ts）→ 送信済み32件で上位10件と実際の返信の近さ 0.4340→0.4448。問いは文書と同じ構成のまま
- 実例は据え置き（意図・方向の語で既に並べ替え済み・追加の伸び小）。最終チェックの Haiku 2本は最短キャッシュ長に届かず対象外
- 次の余地: ナレッジ（最大55件・約1.2万字）の件数を並べ替え後に絞る（件数と質の関係を測ってから）

## 費用の基準値（9/20 の確認用・2026-09-13 本番ログ llm:usage より）
- 変更前のブレイン1回: read 33,758 / write 0 / uncached 約16,500〜17,200 / out 約1,100（full・incremental とも同じ）
- 変更後のブレイン（fresh）: read 33,806 / write 3,587（会話ごとの土台・5分）/ uncached 6,913 / out 429。戦略の作り直し（YUMA）: write 1,194 / uncached 3,102 / out 863
- 返信生成: 変更前 read 約117,000 / uncached 約28,000〜29,500（YUMA では 32,572→27,733）
- 回数: ブレイン 1日 約31〜72回（brain_decision_logs）・お客様の発言のまとまり 568/週・画像の連投による余分な分析 約30回/週（旧: 画像1枚ごとに分析）
- 見積もり（入力単価を1・読み取り0.1・5分書き込み1.25・1時間書き込み2・出力5 とした比）: ブレイン1回あたり 約4割減、返信生成 約1割減、お客様の発言1回分の合計 約3割減（約32%・最終チェックの自動修正の会社ルールのキャッシュを含めて再計算）
- うちキャッシュによる分（発言1回あたり 約12,900 / 全体の減り 約23,400）: 自動修正の会社ルール（約1.7万トークン・返信生成7回中6回で動く）約7,500・ブレインの DB ブロック 1時間 約2,800・返信生成の絶対原則 約2,600
- 見つけた損: ブレインの今回発言の層の土台（5分キャッシュ）は5分以内の再利用が約11%で、元を取る約22%に届かず、キャッシュしない方が安い（1回あたり約430）
- 2026-09-24 追加（brain-warm / night-defer の見張り用）: ブレインの前置き ≈38〜39k（static ≈26.5k＋DB由来 ≈12k）。温め1回（読むだけ）≈$0.012・全冷え1回（cache_write_1h 39k）$0.24・DB 更新による system[1] だけの書き直し（cache_read 26〜27k＋cache_write_1h 12k）$0.07。夜に1通で ≈$1（ブレイン $0.23＋返信生成 ≈$0.7 の全書き直し）
- 見つけた穴: 最終チェックの会社ルールが 32,281字 → 20,000字で切れていて、後ろの約1.2万字はチェックされていない → 下で修正済み

## こちらがまだ何も送っていない会話は初回対応 — 条件フォームで proposing に上がっても初回の挨拶（竹内・2026-09-14・朱莉事例・穴:G1）
- 事例: 朱莉（お客様の条件フォーム1通だけ・こちらの送信0）の下書きが「ご条件お送り頂きありがとうございます」から始まり、「はじめまして・担当の鈴木と申します」が無かった（本番ログ [greeting] standard 継続会話・当日未挨拶、bg-async state=proposing）
- 原因: 初回の挨拶は「スタッフ未返信 かつ 状態=first_reply」。bg-async・cron・画面2か所が「status=hearing の時だけ first_reply」を別々に持っていたが、line-webhook は条件フォームを受けると status を proposing に自動で上げる（新規会話の status は hearing で作られる）
- 直し: conversation-status.ts firstReplyStateOrNull / staffHasEngaged を4か所で共有。こちらが文字のメッセージを1通も送っていない（AIX も数える・画像・動画・スタンプだけは数えない）なら hearing〜proposing の status でも first_reply。内覧以降は status のまま
- 実データ（45日）: 最初の返信の前に条件フォームで proposing に上がった51件中42件で、スタッフの最初の手打ち返信は「はじめまして」。AIX を先に送った2件はその後の手打ちに「はじめまして」なし（→ AIX も「送った」に数える）
- 単体テスト first-reply-state.test.ts（4件）

## 条件への返事は条件を復唱して固める — 予算の復唱を見積金額と誤判定して落としていた（竹内・2026-09-14・ゆうこ事例②・穴:G5）
- 事例: スタッフ「初期費用限度額御座いますでしょうか！」→ お客様「1LDKで職場が天王寺なので近くで探してて／初期費用23万くらいで探してます」→
  下書き「かしこまりました！！ ピックアップ出来次第お送り…」だけ（スタッフ実送信は「天王寺周辺全域から初期費用23万円以内で抑えることが出来る物件でゆうこさんにオススメできるお部屋ピックアップさせて頂きます！！…」）
- 原因: 生成は復唱の文を書いていたが、見積金額内訳ゲートが「初期費用」の語だけで復唱ではないとし、見積が不許可の文脈なので文ごと落とした（本番ログ AIXゲート違反: 見積金額内訳）
- 直し: isCustomerConditionEcho — 物件探しの宣言の文（周辺全域から／ピックアップ／お探し）は初期費用・家賃・敷金礼金0円 等の条件の語を許し、数字（万・円）がお客様の条件（発言・DB 条件）に実在すれば復唱。見積・内訳の語がある文は対象外
- 実データ（120日）: スタッフ実送信の物件探しの宣言でゲートに当たる文 30 → 9（残りはスタッフが自分で広げた金額など、お客様の条件に無い数字）
- 確認: ゆうこ②の時点で返信生成（DB に書かない）3/3「天王寺周辺全域から1LDK・初期費用23万円以内でゆうこさんにオススメできるお部屋ピックアップさせて頂きます！！」＋初期費用を抑える一文

## テンプレート一覧は「最後に送った AIX」のカテゴリで開く（竹内・2026-09-14・♥事例）
- 事例: 申込へ！（申込フォーマット）を送った後にテンプレート一覧を開くと AIX の「お部屋探し条件ヒアリング」（ヒアリング【AIX】）で開いた
- 原因: 初期カテゴリの拠り所が画面の一時的な状態（postAixTemplateMap）と「前回ほかの会話で見ていたカテゴリ」だけ（開き直し・別経路では消える）／
  申込の経路（②続き・申込中の本マーク・審査・契約バナー）は存在しないカテゴリ「申込・審査」を指定していた（申込のテンプレートは「申込へ！【AIX】」にある）
- 直し（page.tsx・TemplateModal.tsx）: 会話を開いた時に DB の最後の AIX（aix_usage_logs・72時間以内）を読み templateCategoryForLatestAix でカテゴリを決める（物件確認したは確認先: mgmt_*→管理会社 等）。
  AIX を送った時も更新（予約は除く）。申込の経路は「申込へ！【AIX】」。存在しないカテゴリの指定は AIX なら AIX の先頭・それ以外は全般へ戻す（空の一覧で開かない）
- 優先順: チェーン・番号・送信直後（post_aix）・内覧・申込 → AIX 画面の流れ → 送信直後の一時的な状態 → **最後に送った AIX（DB）** → 前回見ていたカテゴリ

## 送った内容は「送った時に記録する」— 送信時の記録 sent_facts・内覧の記録を作る／閉じる（竹内・2026-09-14・根本原因の修正）— 黄金ルール
- 根本原因（設計知見）: 送った内容を送った時に記録せず、毎回本文から推測し直していた（手打ち47%は記録なし・AIX 待ち合わせ場所は日時が記録に渡らず内覧の記録が29回中7回・
  古い行への上書きで誤った記録・「予定」24件中23件が過ぎても開いたまま・生成時の判断は12%しか残らない・行動台帳は Phase3「一次データ品質」未実施のまま本文の推測が一次証拠）
- 仕組み: 新テーブル **sent_facts**（conversation_id・sent_at・origin=aix|staff_text・aix_type・kind・status・detail・line_message_id。migrate-schema 済み・RLS は他と同じく無効）
  - 書く: 手打ち＝send-line-message（画面が conversation_id・origin=manual を渡す。AIX の本文は origin=aix で書かない）→ classifyStaffTextFacts（1通の複数の行為・主な行為が先頭・1ms ずつずらして順を保つ）／
    AIX＝log-aix-usage → recordAixFacts（AIX の種類・画面入力の待ち合わせの日付・時刻・物件・見積の同封）。どちらも app/lib/sent-facts.ts
  - 読む: buildActionLedger({ recordedFacts })。記録があれば本文の読み直しより優先（line_message_id → 送信時刻 ±2分で対応）、取得範囲より古い記録も台帳に入る。
    generate-reply・brain-core が loadRecordedFacts で読む。ブレインには要約に加えて台帳の行（何を・いつ・どの物件に・AIX／手打ち・送信時の記録）を毎回渡す（buildLedgerLinesForBrain）
  - 内覧の記録: recordViewingFromAppointment（同じ日の行を更新・無ければ作る・最新の案内を is_primary）。旧 M3 の「最新の未完了行に物件名を上書き」は廃止。
    viewing-status-update が過ぎた「予定」を **lapsed**（日付経過・実施は未確認。done＝対面済みとは分ける。CHECK 制約に追加済み）で閉じる。ブレインの表示「日付経過（実施は未確認）」
- データの整理（9/14）: 過ぎた「予定」23件を lapsed に／直近60日を sent_facts に遡って記録（2,294件）／今日以降の待ち合わせで内覧の記録4件（名無しの権兵衛 9/14 12:00 昭和グランドハイツ恵美須 等）
- 見積の送付の判定（staffEstimateDelivered）: 「御見積書、現在確認中となります」「ご査収いただきありがとうございます」は送付の印にしない
- 確認: YUMA で 手打ち→「見積書作成の宣言＋物件ピックアップの宣言」を1通から記録／AIX 待ち合わせ場所→画面入力の日時・物件で記録と内覧の記録（片付け済み）。単体テスト sent-facts.test.ts（8件）
- 残り: 予約送信（scheduled_messages）・自動送信の経路は send-line-message を通らないので送信時の記録が無い（台帳は本文の読み直しで補う）

## 「こちらが送った内容」を毎回の分析・返信に漏れなく — 見積書の約束と送付を分ける・内覧の待ち合わせを台帳に・新しい発言は必ず分析（竹内・2026-09-14・穴:G2/G1）
- 事例 ゆうこ: 見積書は「作成しお送りさせて頂きます」と約束しただけ（AIX 見積書送るの記録なし）なのに、下書き「こちらは御見積書の金額に加えまして、ご入居日によって別途日割家賃…」
  原因: 行動台帳 classifyStaffTextForLedger が1通のどこかに「となります」があれば見積書の送付（done）にしていた（「お振込のみとなりますが、…御見積書を作成しお送り」）＋ 往復文脈が約束（estimate_declared）も送付（estimate_send）に写していた
- 事例 名無しの権兵衛: 当日12:00の内覧（AIX 待ち合わせ場所 9/13＋当日スタッフ本文で場所変更）の「着きました！」に「ご都合よろしいお日にちにご案内させて頂きます」
  原因: ①新しい発言でも場面の証拠が無く前回の action が空だと cached（分析なし＝T3）。24時間で3回（少し遅れます・着きました・駐車場の質問）全て T3
  ②台帳の要約に内覧の予定が無い（待ち合わせは kind だけで日時が無い・スタッフ本文の待ち合わせは記録されない）
- 直し: reply-context staffEstimateDelivered（見積の文そのものの時制＋ご査収・見積の金額の印）を台帳・往復文脈で共有／StaffTurnKind に estimate_promised（見積書の約束）／
  台帳の要約「見積 送付済(AIX|本文)／約束済み・未送付」／extractViewingAppointment（AIX 待ち合わせ場所の本文・スタッフ本文から日付・時刻・場所）→ facts.viewingAppointment（今日以降）→
  要約「内覧の待ち合わせ=9/14 12:00（本日） 現地待ち合わせ」＋返信の注意（着いた→まもなく到着・少々お待ちください／遅れる→お気をつけてお越しください。場所＝物件名は書かない）／
  物件送付＋条件付きの見積書の案内（お気に召されましたら…御見積書も）は物件送付／decideAnalysisMode: 新しいお客様の発言は必ず incremental（cached は再実行だけ）／
  物件が無いまま見積書を約束済み（未送付）→ 見積の判定は復唱もしない（estimate_promise_no_property）・ブレインの約束→見積書送るも物件が無ければセットしない
- 実データ（120日）: 台帳の見積の分類が変わる17通 → 本当の約束7（うち4通は72時間以内に AIX 見積書送るが押された＝未送付の裏付け）・物件送付4・送付済みの見積書への説明5・内覧打診1。
  スタッフ本文の待ち合わせ39通は全て本当の待ち合わせの確定。「着きました」へのスタッフの返しは「まもなく到着いたします！少々お待ちください」か会って対応（新しい日程の打診は0）
- 確認: 実際の会話で返信生成（DB に書かない）: 名無しの権兵衛 2/2「はい😊！！まもなく到着いたしますので…お待ちいただけますでしょうか」・ゆうこ（本番のブレインの判断つき）3/3 送っていない見積書に触れない。単体テスト ledger-sent-memory.test.ts（11件）
- 残り: ゆうこの「初期費用やく3000円と家賃払えば入居できると思いました」への答え（TikTok の2,980円のお部屋・物件ごとに違う等の説明）は弱い。費用の誤解への答え方は別途

## 見積書は物件か見積の依頼がある時だけ — 物件が無い費用の質問は「初期費用を抑える」一文（竹内・2026-09-14・穴:G5）
- 事例 ゆうこ: 最初の連絡（条件フォーム＋「これは分割払いで初期費用ですか？夜職なのですが可能ですか？」・物件0件）の下書きに
  「最大限割引させていただいた御見積書を作成しお送りさせて頂きます！！」が入り、そのまま送られた
- 原因①（直接）: 条件の復唱「御堂筋線周辺全域から家賃13万円〜・1LDK…ピックアップ」が見積金額内訳ゲートに当たり、置換文（見積書の約束）に置き換わった。
  復唱の免除は範囲・上限の形（9万〜13万・10万以内）だけで、下限だけ（13万円〜）が漏れた。置換文は文脈を見ず一律に見積書の約束だった（gateEdits で判明）
- 原因②: 見積の判定（estimate-context 3.）が「物件なし・費用の質問」を declare にしていた／ブレインの信号0.96・1 も物件を見ずに 見積書送る
- 直し: validate-reply 復唱の免除に下限だけ・物件探しの宣言の文を追加（4桁以上の円表記が混ざる文は除く）／見積が不許可の文脈（estimateAllowed=false）では見積系ゲートの置換文を入れず文を落とす／
  物件固有金額の置換文から「AIX【見積書送る】」（社内の操作名）を除去／estimate-context 3. は物件がある時だけ（連投全体の URL・画像・「ここの」・見積の語＝cost-question-scope customerPointsAtProperty）／
  物件が無い費用の質問は返信の必須要素「初期費用も最大限割引させて頂き…抑えさせて頂きます」（条件を受ける4セル・差し込み）／ブレイン: 信号0.96・1 に物件の条件・LLM の 見積書送る を物件0件なら外す（correction:estimate_no_property）
- 実データ（120日）: 物件が無い費用の質問で判定が変わる16件 → スタッフが見積書を約束したのは1件（インスタで見た物件・スクショを送って頂けたら）・抑える一文8件・回答のみ7件。
  スタッフが 見積書送る を押した185回のうち、物件も見積の依頼も無い時に押したのは0回。ゲートで新たに免除される文10文は全てスタッフ実文の物件探しの宣言
- 確認: ゆうこと同じ4通で返信生成（DB に書かない）3回 → 見積の語 0/3・抑える一文 3/3。単体テスト estimate-no-property.test.ts（11件）

## 退去予定の物件の入居日の質問 → AIX【物件確認した→入居可能日】（竹内・2026-09-14・穴:G1）
- 事例 あい: ル・クレール今福502（9/30 退去予定）の御見積書の直後「いちばん早くて10月末入居ですか？」→ ブレイン AIX なし（本文で答える）。
  正解は管理会社に入居可能日を確認して AIX【物件確認した→入居可能日】で確認した内容を送る（「確認します」を挟むと進みが遅い・当て推量の本文も出さない）
- 原因3つ: ①入居日の質問の判定（MOVEIN_Q_RE）に「いちばん早くて〜入居ですか」「入居日いつ」「何日入居」が無い ②文に物件の語が無いと物件の特定が無く S2 にならない
  ③退去予定の物件は check_pattern を vacate_date にしていた（AIX の vacate_date は「退去予定日＋内覧解禁日」の案内。入居日の答えは mgmt_move_in「〇月退去予定の為 最短で〇〇にご入居出来る予定」）
- 直し: scene-patterns MOVEIN_Q_RE を質問の形だけ広げる／aix-scene-evidence に lastStaffTurnFocus（直前のスタッフ発言が1件の物件の見積書・確認結果）→ 物件の特定 `context`（**退去予定の物件・質問の形・入居時期を伝えていない時だけ**）／
  S2 の check_pattern は常に mgmt_move_in（aix-reply-set の断言コードも）／brain-core: S2 で確認します → 物件確認した（correction:scene_S2_check_result）／customerRequestedPropertyCheck にも同じ判定
- 実データ（120日）: 入居日の質問の後に押された確認したは mgmt_move_in 4件（退去予定2件を含む）・vacate_date 0件。即入居・クリーニング中の物件はスタッフが本文で答えた → context は退去予定だけに絞った（絞った後の過去データの誤発火 0件）
- 確認: あいの時点の再現 直す前 物件確認した 2/3・AIX なし 1/3 → 直した後 5/5 物件確認した（mgmt_move_in・mode=aix で下書きは作らない）。単体テスト move-in-check.test.ts（10件）

## 了承への返しが「かしこまりました」になる — LINE 絵文字の文字（竹内・2026-09-14・穴:G1）
- 事例 S: 待ち合わせ案内への「わかりました! よろしくお願いします(よろしく)」→ 下書き「かしこまりました！！」（正解「はい😊！！」）
- 原因: 「(よろしく)」が残余 → statement → other → resolveOpener「分類不能: LLM を尊重」。了承だけなら はい＋enforceOpener の置換が効く設計だった
- 直し: normalizeCustomerText で絵文字の文字（決まった語）と顔文字（日本語の文字・数字なし）を外す。(?) は ？。(無料)(株)(税込)(管理費…) は残す
- 確認: 過去120日 絵文字つき・新判定で了承だけ13件 → スタッフの「かしこまりました」0件。回帰なし。単体テスト line-emoji-ack.test.ts

## 申込中が物件提案中に戻る — 審査管理からの同期の上書き（竹内・2026-09-14・コミット f5580fc7）
- 事例 タクミ: 16:11 申込に変更 → 00:55:47 お客様「よろしくお願い致します！」→ 00:55:51〜57 sync-from-screening ×6 で property_recommendation に戻る
- 原因: 審査管理も同じ LINE で自分の会話を更新 → DB webhook → upsert status: record.status（無条件）。property_recommendation を書くのはこの同期だけ
- 直し: conversation-status.ts STATUS_STAGE_RANK＋resolveSyncedStatus（空なら入れる・先へ進めるだけ・成約/失注は出し入れしない・申込後は申込前に戻さない）
- 副次: 画面の `void supabase...` 4か所が then 無しで未送信（手動の状態変更の記録が0件だった）→ then を付けた
- データ: タクミを申込中に戻した（stage_history repair:sync_overwrite）。申込後の印つきで申込前の状態が他26件 → 同期で戻ったか区別できないので未修正（竹内さん判断待ち）

## 否決で物件提案中に戻したのに時間経過で申込・審査中に戻る — 同期の「先へ進める」の穴（竹内・2026-09-15・コミット 8d9ae71c）
- 事例 隼斗: 申込 → 審査否決 → スタッフが物件提案中に戻す（stage_history manual screening→proposing ×4）→ そのたびに審査中へ戻る（戻す側の記録なし）
- 原因: 審査管理の状態は否決後も screening のまま。審査管理が会話を更新するたびに sync-from-screening → 9/14 の resolveSyncedStatus が proposing(2)→screening(5) を「前進」とみなして書いていた（人の後戻りと相手の古い値の再送を区別できない）
- 直し: resolveScreeningSync（conversation-status.ts）＝審査管理の状態が前回の同期（conversations.screening_last_status）から変わった時だけ従来の判定。前回値なし（導入前）は覚えるだけ＝一斉に戻さない。同期で状態を動かしたら stage_history trigger=sync_screening
- 副次: 画面で申込前へ戻したら applying_text_received / applying_image_received も false（line-webhook tryPromoteToApplying の再昇格＝直近8件結合で古い申込フォームが再検知される経路を塞ぐ）。隼斗は両方 false で今回の原因ではない
- テスト: synced-status.test.ts（11件）

## AIX 物件確認した（会話を合わせる）— 引用返信の物件・スタッフの入力を正に・物件数の自動（竹内・2026-09-15・コミット eac4cfba〜ebc1389e・穴:G6/G1）
- 事例 みく: 2階が募集終了で1階を送付 → お客様が物件資料の画像を引用して「こちら３階は空きありますか？」→ 会話を合わせるが「リアライズ長居公園通313号室の3階部分、募集状況確認させて頂きます」（別の物件・確認前の文）。実送信は「3階部分のお部屋募集しております・御見積書同封・同じ間取りは301号室と101号室のみ・お申込しお部屋抑えさせて頂きます」
- 原因: ①引用先の画像が「[画像]」としか渡らない（AIX の履歴からはスタッフの画像が消えていた）→ ブレインは駒川中野と取り違え ②AIX-META を「必ず守る」で注入（取り違えた key_topics・313号室の成約戦略を WE DO 宣言・avoid「見積書」「初期費用」）③sent_properties は同じ物件の2回目以降の画像を書かない → 引用された画像の7割が物件に直せない
- 直し: quoted-context（引用先の画像 → 物件名。ブレインの履歴・AIX）／AIX の履歴に「[画像: 物件名の資料・御見積書]」／sent_image_properties（extract-property-info が必ず書く・30日分埋め戻し 1,543件 → 引用された画像の94%）／aix-staff-first（AIX が送る事柄・スタッフが入れた事柄はブレインの避ける話題から外す・全 AIX 共通）／AIX-META は参考、成約戦略・今の物件は食い違えば使わない／出力の決定論チェック（確認前の文・御見積書の「同封させて頂きました」・補足の数字）→ 1回作り直し
- 画面: 送られた物件数を会話から自動（物件 URL・画像。アプリ案内リンクは数えない。URL・画像が無い質問は空欄）・確認できた物件数は物件情報に入れた欄の数・補足欄
- 確認: YUMA に汚れたブレインの判断を仮に入れて再現（戻し済み）。修正後3/3 でスタッフ実送信とほぼ同じ文。テスト property-check-context.test.ts（11件）

## AIX【電話する】— 電話をかける／電話終了後（竹内・2026-09-15・コミット 3dd65f52）
- 要望（H 事例）: 公式LINE 管理画面の「通話リクエスト」（電話をかけるボタン）→ 案内文、電話後に話した内容のまとめ を AIX から
- 制約: 通話リクエストは Messaging API から送れない・通話URL の形式は非公開で API でも取れない（管理画面 → 設定 → チャット → 通話 → LINEコールを告知）・通話リクエストの有効期限を設定していると通話URL は使えない
- 電話をかける（phone_call）: 同じ見た目の Flex カード（ボタン uri＝通話URL）→ 案内文。通話URL はアカウントごとに AIX 画面で1回登録（aix_settings line_call_url:{account}・/api/line-call-url）。未登録なら send-line-message が call_url_not_set。案内文はテンプレ（依頼なら「お電話大丈夫です😊！！／こちらの電話をかけるボタンよりお電話お願い致します！！」）。予約送信不可。会話に「[通話リクエスト] 電話をかけるボタン」
- 電話終了後（phone_followup）: メモ → 「お電話有難うございました😊！！」から始まる1通（aix/action・手本はスタッフ実送信5件）。メモ＋会話に無い単位つきの数字は〇〇（maskNumbersNotInNotes）
- 画面: AIX メニュー「電話する」→ ピッカー（直近に電話ボタンを送っていれば電話終了後がおすすめ）
- ブレイン: 場面の証拠 S10 customerRequestsPhoneCall（実データ271件中30件検出・全て依頼。電話番号・第三者からの電話・他所への電話・書類の欄・「電話は大丈夫です」は外す）→ AIX なし／確認します を phone_call に。電話終了後はブレインは選ばない
- 台帳: call_requested / call_followup_sent。テスト: phone-call.test.ts（31件）
- 未確認: 実際の LINE での電話ボタンの動作（通話URL の登録後に YUMA で確認）

## 内覧日指定ありで AIX 申込へ・日程が別の日 — 退去予定の補正と希望日の読み取り（竹内・2026-09-15・コミット 3bbb5848・穴:G5/G1）
- 事例 隼斗: 退去予定（10/30）の物件の後、スタッフ手打ち「本日ご内覧如何でしょうか 17:30〜18:30」→「本日は厳しいので18日はどうでしょうか？」→ AIX 申込へ（guard:viewing）、内覧へ の日程は 9/16
- 原因①: 退去予定の補正が「退去予定」の語だけで LLM の 内覧へ を 申込へ に上書き（信号0.95・ガード・次の AIX・場面 S4 の4か所）。実データ120日: スタッフが 申込へ を押したのは、先に「お申込みしお部屋を抑え」「退去前のため現地ご案内ができません」と書いた回だけ
- 直し①: move-out-context moveOutBlocksViewing（退去予定の話以降のスタッフの最後の言及が先押さえの勧め・内覧不可の時だけ補正／内覧の案内なら補正しない／何も無ければ LLM のまま）。補正 97→15、外れた82回の次の AIX は 内覧へ15・待ち合わせ12・申込へ1
- 場面: S4 viewing_date_proposal（内覧の案内の後の日にちの提案。16件中15件でスタッフは内覧の時間を返した）
- 原因②: 希望日を会話のお客様の発言全部から読み、「本日は厳しい」の本日を拾い、月なしの「18日」を読めず、カレンダーは3日分で範囲外の希望日を最初の空き日に置き換えた
- 直し②: viewing-date-request.ts（最新の発言だけ・断りの文を除く・D日・「16,17,18,19日」・（来週）〇曜・日本時間。スタッフ返信の日付と一致 99/111）。calendarSlots に希望日を追加（日本時間）
- 返信の形（テンプレ・スタッフ実送信）: かしこまりました！！／9/18お部屋ご案内させて頂きます！！／（空行）／9/18(金) 10:30〜11:30 17:00〜18:30／ご案内可能です😊！！／隼斗さんご都合よろしいお時間御座いますでしょうか！！。時間の欄はカレンダーの空き枠を全部（書き換え可）。会話を合わせるにも希望日とその日の空き時間だけを渡す
- 曜日: AIX の出力は fixDateWeekdays で日付を正として直す（aix:weekday-fixed）・生成に曜日表
- 案内時間（竹内・同日）: 「時間10:30〜18:30まで可能にする。物件の内覧の場所もあるので今まで通り2時間以上の幅」→ calendarSlots WORK 10:30〜18:30（旧 11:00〜18:00）・最短2時間・予定の前後1時間はそのまま。予定の無い日の初期枠 13:00〜16:00／16:00〜18:30、手で ON にした日の初期値 10:30〜18:30（VIEWING_DAY_START/END・AixModal・TemplateModal）。9/18 は「10:30〜13:00 16:30〜18:30」
- テスト: viewing-date-request.test.ts（27件）・aix-scene-evidence.test.ts（S4'' 6件）

## 画像の読み取り文はお客様の発言ではない（竹内・2026-09-14・コミット 4a6a87cb・穴:G1）
- 事例 Hina: SNS 広告のスクショ2枚（6万円ペット可・ペットと住める！）だけ → 下書き「ペット飼育の可否確認」（聞かれていない）
- 原因: [画像] <書き起こし> がお客様のメッセージに入り、分類（条件変更/ペット）・確認の対象・日程（0:14）・条件の提示（大阪6万円）が読み取り文から出た
- 直し: normalizeCustomerText が画像の通を外す（customerOwnWords・isImageTextUnit・IMAGE_TEXT_LABEL）。確認の対象・質問は言葉だけ、物件の指名は画像も可（募集状況）。
  画像だけのターンは other／answer（了承にしない）。言葉が無いターンは brain の質問・懸念・条件変更を使わない（reply-context・estimate-context）。
  generate-reply は全画像の通に「お客様の発言ではない」見出し＋注意、意図の判定は intentMessage。cron は MSG_SEP でつなぐ
- YUMA: 3/3 でペットなし・募集状況確認・見積 declare。回帰チェック 回帰なし。単体テスト image-text.test.ts

## 初期費用の限度額が家賃の3倍未満 →「初期費用を抑える」一文を必ず入れる（竹内・2026-09-14・コミット 60806c95・穴:G5）
- 事例 くれあ: ⑦【初期費用の限度額】⇒10〜20（＝10万〜20万）・②家賃15〜17 → 下書きに一文なし（スタッフが手で足した）
- 原因: ブレインのルール②（費用の質問なし→ avoid_topics に見積書・初期費用）が一律 → 実例の除外（excludeReplyRe）で手本も消え、骨組みでも任意
- 判定 initial-cost-tight.ts: ⑦が②家賃の3倍未満・3ヶ月以内・「なるべく安く」等（単位なし1〜300＝万円）。実データ 判定45件で71%が一文あり（判定外39%）
- 直し: ブレインは「初期費用」を避けない（見積書は避ける）／条件を受ける4セルの必須要素／避ける話題と衝突時は必須優先／生成後に決定論で差し込み（initial-cost-save:inserted）
- YUMA: 名前だけ 0/3 → 文例入り 1/3 → 差し込み 3/3。回帰チェック（スタッフ正解文）回帰なし
- **追記（竹内・2026-09-16・ℳ さん事例・コミット e7e566eb）**: 「初期費用のところできれば0とお客さん言っているのだから、初期費用抑える旨の文言いれる」。⑦「出来れば0」・②家賃6-7万 の初回返信に一文が無かった。原因は判定の穴 — 単位なしの数字は 1〜300 を万円としており **0 が金額として読まれず**、「出来れば」も言葉の一覧に無く tight=false（＝一番抑えたい人が漏れる）。直し: ①限度額が 0（出来れば0・0円・0万・ゼロ）→ reason=zero_limit ②言葉に 少な／少け／安け／安め／お安く／極力／かからな を追加（実データで一文ありの「少ければ少ないほど」「安ければ助かります」が漏れていた）③「特に無し」「こだわりなし」「未定」「不明」は値の全体が一致する時だけ判定しない（文中の「なし」＝「敷金礼金なしが希望で安ければ」は拾う）
- 実データ（180日・条件フォーム178件）: ⑦に0だけを書いた2件（9/16「出来れば0」・8/14「できれば0」）はどちらも実送信に一文あり。確認: ℳ さんのフォームで本番3回とも一文あり（会話 ID なし＝DB に書かない）。テスト14件
- **型（汎用）**: 数の範囲で拾う判定は「0・上限なし・単位違い」の端が抜ける。一番強い意思（0＝一円もかけたくない）が範囲の外に落ちていないか必ず確かめる

## 連投の2通目を見たブレインが動かない取りこぼし（竹内・2026-09-14・コミット 080297ef・穴:G2）
- 事例 名無しの権兵衛: 内覧日調整の後「4件の内見行きたい」→1分後「9/14の12:00からでお願いしたい」。判断は1通目だけの 内覧日調整 のまま（正解は 待ち合わせ場所）。
  2通目まで見せれば今のブレインは 待ち合わせ場所 4/4（01:38 で切った試し実行 cut-replay）＝判断ではなく届き方の穴
- 原因: ①bg-async の AIX で終える2か所（reply_mode=aix／AIXタスク進行中）が「生成中」の印を5分残し、2通目の bg-async が claim 失敗で何もしない
  ②分析中に2通目 → stale-snapshot（null）で、ブレイン後の再実行がスナップショットある時だけ ③cron がやることの確認をブレインの鮮度確認より先に見て飛ばす
- 直し: ①自分の印だけ外し、判断が見ていないお客様発言があればブレイン再実行（brain:catch-up）②新しい発言があればスナップショット無しでも1回再実行 ③cron はブレインを先に
- 見張り: brain:catch-up・burst brain rerun のログ。数: 直近の判断100件で続きの発言15件・一度も分析されず3件
- 同型（修正前）: あい 9/13 14:53 引用画像「ここの初期費用はどれぐらいですか？」→ 判断は1通目の申込へのまま（今のコードなら 見積書送る 3/3）。
  修正後の本番確認: 名無しの権兵衛 9/14 11:08「初期費用はわからないですかね？」→ 2通目の bg-async はスキップでも 11:08:47 に 見積書送る
- 残り: 1つの連投に「日時の指定」と「費用の質問」がある時、待ち合わせ場所の後に費用の質問が未回答で残る（お客様が11:49に再質問）。
  返信の方向には入るが次の AIX（見積書送る）には繋がらない → 必要なら「お客様の未回答の依頼」を次の一手に残す仕組み

## 最終チェックの会社ルールの選び方（竹内・2026-09-13・コミット eac82278）
- 旧: 先頭から 20,000字で切断。並びが priority → 更新日の新しい順なので、落ちていたのは古い方の「禁止」ルール106件
  （保証料の金額・キャンペーン創作・審査の見通し・スタッフ一同・SNS・審査の進捗連絡・入居可能日の推測）
- 新: final-check-rules.ts selectRulesForCheck — 永久・【線引き】（必ず全部）→ 禁止 → その他 → 足せ型 の順に上限 24,000字・ルールの切れ目で
  選ぶ。ルール照合（Haiku）と自動修正（Sonnet）の両方。返信生成に渡すルールは全部入りのまま
- 落とした件数は final-check:rules（warn）で出る。今: 永久・線引き37／禁止101 全部入り、その他25、落ちるのはその他27・足せ型31
- 評価: 違反文7種×2回の検出 旧 8/14 → 新 14/14。送った返信20件への指摘 旧 7・8・6 / 新 8・8・8（揺れの範囲）
- 見張り: ルールが増えて禁止だけで上限を超えたら final-check:rules の dropped.prohibit が出る → 上限か中身（重複・古いルールの整理）を見直す

## 2層ブレイン（竹内さんの設計・2026-09-13・コミット 9d667dd7）— 黄金ルール
- 竹内「毎回の分析は鮮度の高い部分（お客さんの意向等）に限定、全体分析は前回のフル分析と最新の分析を整理して行う。静的な部分はプロンプトキャッシュ、動的な部分は AIX-META と RAG」
- 実態（直前）: full と incremental の入力は完全に同じ 50,782 トークン（8/20 の軽量化が 8/20〜9/12 の品質修正で段階的に戻っていた・git 履歴で確認）。全体分析にも前回の判断が渡りアンカリング防止が効いていなかった
- 今回の発言の層（毎回）: 前回の全体分析 JSON＋セーブポイント＋プロフィール（会話専用キャッシュ5分）＋未返信の連投・台帳・場面の証拠・AIX 履歴・アクション別ルール・ナレッジ12件。成約パターン RAG・成約例は渡さない。ai_summary・closing_strategy・next_steps は出力しない
- 戦略の層（conversations.brain_strategy）: 前回の戦略＋毎回の分析の要点（brain_decision_logs.digest）＋セーブポイント＋新しいメッセージ＋成約パターン6件で作り直す。後ろで実行。10件・戦略が変わる発言・72時間、3回に1回はゼロから。ai_summary も戦略の層が書く
- 組み合わせは brain-layers.ts（今回の発言が優先／戦略が持つ／購買シグナルは高い方）。戦略が無い会話は last_brain_meta から種まき
- 検証: 実在24件 推奨 AIX 一致 22/24・毎回の分析 35%減（全体で約25〜30%減の見込み）。YUMA で本番の流れを確認
- 検証で直した穴: 連投全体・繰り返しの依頼を優先／実行済みの手順は完了扱い＋log-aix-usage のパッチを brain_strategy にも／信号3（見積送付済み→反応待ち）が手で添えると外れていた既存の穴
- ログ: brain:blocks（layer・部分ごとの文字数）・llm:usage mode=fresh / route=brain:strategy・brain:strategy-decision・brain:strategy・brain:strategy-seeded。戻す時は BRAIN_LAYER_MODE=off
- 次の節約余地: 今回の発言の層のアクション別ルール（約3,400〜3,800字）を戦略の次の手順・場面の証拠の候補 AIX に絞る
- 1週間後（9/20頃）: 本番の llm:usage で1メッセージあたりの費用、brain_aix_feedback の一致率（基準 51%）を比較

## 返信生成にブレインの判断が届かない・古い判断が混ざる抜けを解消（竹内・2026-09-13・コミット 9006d8bd）— 黄金ルール
- 竹内「返信つくる際のブレインの部分はちゃんと分析されてるのか・抜けはあるか」→ 送信済み返信77件（14日）: T1 39%・T2 14%・**T3（判断なし）47%**。T3 の約半数は旧ウォーターマーク（6ef915f0 で修正済み）、残りは下の1
- 抜け1（G2）: 画面は下書き表示時に suggested_aix_meta を消す → 表示後の再生成・✨・AIX 文面が常に T3。画面は変えず、サーバーの共通入口 resolveBrainMetaForGeneration（brain-meta-load.ts）で「__SHOWN__・控えが最新発言を見た本分析（aix_patch/cached 以外）」の時だけ last_brain_meta から戻す。generate-reply・aix/action・aix-template-generate
- 抜け2（G2）: 生成中に届いた2通目が取り残される（1通目の保存が draft_pending_at を消す）。保存する3か所（generate-reply・bg-async・cron）が newerCustomerMessageAfter（draft-supersede.ts）で確かめ、新しい発言があれば保存せず生成中の印だけ外す → cron が作り直す。cron はブレインの判断が最新発言を見ていなければブレインを動かす
- 抜け3（G6）: 古い判断・省略から note（必須の WE DO）・購買シグナル・customer_intent・template_hint・reason・Step1 指示・avoid_topics・検査の engagement_stance が入っていた → brainLocalFresh の時だけ。「（参考）AIX【…】」メモは入れない
- 抜け4: cached の書き込みの旧ウォーターマーク → brainWriteBlock（本分析と共通）。cached は note・reason・template_hint を持ち越さず、同じ発言を見た本分析を上書きしない
- 抜け5: log-aix-usage のパッチは next_steps・closing_strategy だけ（旧: action を日本語の自由文に・template_hint を未検証で上書き）
- 抜け6: aix/action の提案禁止物件「[object Object]」・avoid_topics 5件上限で決定論の項目が落ちる・reply_direction の字数指示 20→120字・画面の鮮度基準 8→5秒（BRAIN_FRESHNESS_TOLERANCE_MS に一本化）・bg-async の null 理由（brain-gate-timeout / brain-gate-null）
- 見張り: step2-tier と tpo_debug に caller（bg_async_direct/auto/manual/manual_hint）・restoredAfterShown・tierReason。ログ brain:meta-restored / draft:superseded。**1週間後に reply_context_snapshot の tier 分布（T3 47% からの減少）を caller 別に見る**
- テスト: **YUMA（dd34f5b0・竹内さんのテスト用）で書き込みを伴う確認を行う**。今回 T3→T1（restoredAfterShown）・保存見送り・cached 保存と本分析の保持を確認（テスト中の AIX要対応1件は dismissed(test_run_yuma)）
- 設計知見: 591da344（抜け1・G2）・6a99e745（抜け2・G2）・96b555bd（抜け3・G6）・04ab31fd（汎用・消して使い切る状態／複数経路は1関数／派生フィールドの鮮度ゲート）
- 追記（59276709）: 購買シグナルは会話全体の積み上げ（ae0b17a2）なので、古い判断でも「前回までの蓄積・参考」としてトーンにだけ残し、申込期限・書類・完全クロージングだけ止める
- 分析モードの実態（竹内「大幅な分析は10回に1回？」）: 旧「10件に1回フル・他はキャッシュ」は段1以前。今はお客様の発言にほぼ毎回 LLM 分析（9/12 12時間: full 9・incremental 約29・cached 0）。分析時間は中央値34秒・9割40秒、90〜120秒は7日で0件 → 上限を120秒に延ばしても救える回は無く、bg-async の300秒予算（8+12+90+180）を超えるので延ばさない
- 分析中に手動で再生成すると、今回の発言への判断はまだ無いので判断なし（前の発言の判断は使わない＝設計どおり）。自動の下書きはブレインの完了を待つ

## 画像のブレインは読み取り（Vision）の後に会話ごと1回だけ（竹内・2026-09-13・コミット ea82346e）— 黄金ルール
- 竹内「ブレインの分析はちゃんと7本で分析されてるのか」→ 7本は同じ入力の同じ分析の繰り返しで、どれも読み取り前の「[画像]」（中身・種類なし）で判断していた（9/12 Sさん: 判断記録7件・1本だけ「画像だけ＝見積書」の決め打ち）
- 修正: line-webhook は画像の読み取り（最大25秒）が終わってから会話ごとに1回ブレイン（brain:image-trigger）。文字と一緒に届いた時（画像の連投の7割）は bg-async がブレインの前に未読み取りの画像を最大12秒待つ（brain:image-read-wait）。読み取り完了の呼び出しが実行中のブレインに合流したら終わった後に1回分析し直す（inputUpdatedAt）。webhook の maxDuration 300
- 再現（4件・読み取り前/後）: タクミさんの物件スクショ6枚 見積書送る → 物件確認した（スタッフ実送信「募集状況確認させて頂きます」と一致）。他3件は判断同じ・返信の方向が物件名・件数入りに具体化
- 画像だけの時の「見積書」決め打ち（correction:image_only / 信号3.5）は、読み取りに失敗した画像だけの保険として残す
- 本番確認: 画像の連投が来たら brain:image-trigger の readMs と、brain_decision_logs で1回の連投に判断記録が1件（読み取り中に合流した時は2件）になっているかを見る
- 設計知見: 画像のブレインは読み取りの後に会話ごと1回だけ（穴:G5）・【汎用】後から非同期で埋まる入力に頼る判断は埋まった後に1回だけ

## ブレインの判断が捨てられる（T3）・同じ会話の重複実行を解消（竹内・2026-09-13・コミット 6ef915f0）— 黄金ルール
- 原因: 保存条件が「updated_at が分析開始時と同じ」。updated_at は下書き保存・フラグ・hot 昇格でも変わるので正しい判断まで捨てた（本番8時間で7回。連投時は bg-async と webhook のブレインが互いを捨て、返信生成13回中6回がブレインなし＝T3）。画像連投で同じ会話のブレインが1リクエスト内7本（入力費用の約2割が無駄）。JSON 読み取り失敗でも判断を失っていた
- 修正（app/lib/brain-core.ts）: ①保存済みの判断の analyzed_msg_ts が自分より新しい時だけ書かない ②分析中にスタッフが送信した・成約等（BRAIN_SKIP_STATUSES）になった時は書かない（送信で消した判断を書き戻さない） ③同じプロセスの同じ会話は1本（analyzeAndSaveBrainMetaCoalesced）。実行開始後に新しいメッセージが来ていた時だけ終了後に1回再分析 ④分析中に新しい顧客発言が来た判断では AIX要対応・カレンダーを出さず null（T2 扱い） ⑤JSON は制御文字を直して読み、途中切れでなければ1回呼び直す
- ログのタグ: brain:write-skip（reason: newer_analysis_exists / staff_sent_during_analysis / status=…）・brain:coalesced・brain:rerun-after-coalesce・brain:stale-snapshot・brain:json-retry
- 未対応: aix-template-generate の競合ウィンドウ（分析中に✨を押すと meta なしで生成）
- 1週間後（2026-09-20 頃）: brain_aix_feedback の一致率（基準 51%＝30/59）と T3 率を比べる
- 設計知見: e9e55bb0（ブレインの判断を捨てない書き込み条件・穴:G2）・9c374e2a（汎用・「古い結果で上書きしない」は入力の時刻で比べる）。1b8702f2（ウォーターマーク競合を許容）は非現行

## AIX-META × RAG: 問いは「探す文書と同じ構成」に（竹内・2026-09-13）— 黄金ルール
- 竹内「ブレインから RAG に AIX-META を渡して精度の高い RAG 検索にする部分はちゃんとできていたのか」→ 渡ってはいたが、渡し方で精度が下がっていた
- 原因: 実例・ナレッジの埋め込みは「state＋直前のスタッフ発言＋顧客発言」（ナレッジは本文＋state）で戦略語を含まないのに、問いに AIX-META 10〜20項目＋analysisContext（二重）を足していた → 問いが文書から離れた
- 実験（本番の問い40件・評価＝取れた実例/ナレッジと実際のスタッフ返信の近さ）: 実例 最も近い1件 0.633（旧）→ 0.669（文書と同じ構成）、意図一致の加点は 0.05 が最良。ナレッジ 0.485 → 0.525（場面・前返信は効く、戦略語の塊が下げる）
- 修正: 返信生成の実例・ナレッジ、ブレインのナレッジ、AIX 文面のナレッジ・☆実例・物件実例、テンプレート生成のナレッジ・実例を「文書と同じ構成」の問いに。AIX-META は ①並べ替え（実例の customer_intent 一致 +0.05・場面ラベル boost） ②成功パターン（人物像＋パターンで埋め込み＝文書にも戦略語がある）の問い、にだけ使う。返信生成の場面ラベルもブレインと同じ inferTpoHint（T3 でも判定）
- 設計知見: d65330ad（汎用・問いは文書と同じ構成）。旧「AIX-META 全フィールドを RAG クエリに」6件は非現行

## ブレインの RAG・プロンプトキャッシュの改善（竹内・2026-09-13 Fable5 監査 → TOP5 を順に実装）— 黄金ルール
- 監査（9エージェント・反証つき）: ブレインのベクトル検索は4本・同じ問い1個。精度が低い主因は (1) 場面ラベル一致を必ず先頭 (2) ivfflat.probes=1＋索引後の WHERE (3) TPO が前回の出力優先で実行ごとに入れ替わる。キャッシュは静的部分は読めているがブレイン入力費用の61%は非キャッシュ
- 改善1: match_* 6本に ivfflat.probes=100（全区画＝厳密）→ 例文検索の厳密上位8件との重なり 0〜4 → 8/8・約75ms。match_conversation_checkpoints の uuid/text 型エラー修正。ブレインは過去のセーブデータを検索しない（最新1件が全量・古い版は G6）。RAG 3本を1回の並列に。`brain:rag` ログ（件数・最大類似度・error）
- 改善2: 埋め込みの前に個人情報を伏せ字（pii-mask.ts maskForEmbedding＝maskPII＋西暦生年月日・12桁番号）。embedding_cache を30日で削除（brain-sweep 毎時1回）。既存の古い行・個人情報らしい行 3,260行を削除
- 改善3: ブレイン system[1]（DB 約1.1万トークン）の TTL 5m → 1h。自動修正の会社ルール2万字を独立の 1h キャッシュブロックに
- 改善4: llm-usage-log.ts（tag `llm:usage`・read/write/uncached/total）をブレイン・セーブデータ・最終チェック3種・AIX3種・物件/条件ブレイン・返信生成に。物件/条件ブレインの thinking 明示無効化＋text ブロック探索
- 改善5: match_reply_knowledge の boost を 0.03 の加点に（本番の問い24件で類似度上位30との重なり 平均約9 → 約27）・source を返す（成約分析の仮説上限の免除が効くように）。tpo-hint.ts（今回の顧客発言中心・前回の出力は最後の手段・他決/見てみたい）
- ⚠️ 未対応（要相談）: サーバーの共通 DB 接続（app/lib/supabase.ts）が公開キー（anon）で、85表中73表が RLS 無効 → 公開キーで顧客の会話まで読める状態と見られる。直すにはサーバーを service role に切り替え＋ブラウザ側の読み取りの作り直し＋RLS。影響が大きいので竹内の判断待ち
- 残り（監査の次点）: T3（ブレインの結果を watermark 不一致で捨てる・JSON 失敗）の解消、ブレインの inFlight 重複防止、問いを「今回の発言」と「文脈」の2本に分ける、ブレイン用ナレッジ枠（principle/applying/pattern）と仮説上限、最終チェックのルール切り詰め（32,242→20,000字）

## 会話のセーブデータ（checkpoint）が長い会話で止まっていた（竹内・2026-09-13）— 黄金ルール
- 竹内「会話の要点を整理する能力が低いってこと？」→ 能力ではなく出力が途中で切れていた。max_tokens 1500 に対し summary と key_facts の二重書き・物件資料（住所/築年/更新料）の写しで膨らみ、JSON が切れて parse 失敗（本番ログは毎回 1,500〜1,800 字目）→ 保存されず、アクティブ56会話で止まっていた（あや 74通中16・タクミ 338通中80・愛乃 126通で未作成）
- 影響（G6 古い事実の注入）: セーブデータはブレインのプロンプト【会話セーブデータ（最新・確認済み事実の全量・最重要）】・差分分析の唯一の長期記憶・最終チェック／ground-truth の正解データ（最高権威）・セーブデータ RAG の検索対象。AIX-META（今回の判断）は毎回作り直しで、長期の事実はセーブデータが持つ（RAG のクエリには AIX-META が入る）
- 修正: `app/lib/checkpoint-format.ts`（stop_reason=max_tokens は保存しない・文字列内の生の改行は直して読む・key_facts 10件/各80字・summary は行単位で上限）／max_tokens 4000／プロンプトに長さの上限（summary 1,200字・物件1行・見送り1行・key_facts は今の判断に効く10件）／同じプロセス内で同じ会話の作成を同時に走らせない（画像連投で7本同時に LLM を呼んでいた）
- データ: あやは2回で74通目まで追いつき（1,089字）。残り55会話を一括で追いつかせた（55/55・止まったまま0・LLM 152回。例: タクミ 80→338・Noriyuki E 40→263・愛乃 未作成→120）＋成約済み3会話（find-brain-gaps G6 で発見）。summary は大半 600〜1,100字、長い会話で最大 1,590字（読み手の上限 2,000字内）
- 見張り方: `[checkpoint] not saved (truncated|invalid_json|…)` が出ていないか。止まっている会話は「total - max(message_count_at_creation) >= 15」で数える

## AIの作業メモを下書きに入れない／見積書の後の総額確認は AIX 見積書送る（竹内・あや事例②・2026-09-12）— 黄金ルール
- あや（見積書・初期費用の説明の後）「日割り家賃無しで284,500円になる感じですか？」→ 下書きの先頭に「「284,500円になる感じですか？」という金額確認質問への直接回答を組み立てます。」、本文は「御見積書を作成しお送り…日割り家賃無しでこちらの金額でお間違いございません」。竹内「本文に入れていけないのはテキストボックスに絶対に入れない」「見積書を送って見てもらった方が分かりやすい → AIX 見積書送る」
- 原因1（作業メモ）: 最終チェックの自動修正（Sonnet）の前置き。除去は「修正後：」「以下修正版です」だけだった。過去200日のスタッフ送信にも実際に送られた作業メモ12行（「〇〇さんへの返信案：」11・「…親切に対応する返信を作成します。」1）
  - 修正: `app/lib/meta-narration.ts` stripMetaNarration を applySurfaceFixes（生成・自動修正の両経路）と runGroundedRevision の出力に通す＋final-check の SYSTEM_MARKER_LEAK で検出。11,018通で消えるのは作業メモ12行だけ（お客様への問いかけ「「明日行けます」というお返事が…」は消さない）
- 原因2（G3 判断）: ブレインは AIX なし＋avoid_topics に「見積書の再送」→ 返信側の見積判定が forbid（見積に触れられない）→ 本文で総額を断言。
  - 修正: 場面の証拠 S6' estimate_amount_confirm（見積書送付後・初期費用系の語あり・家賃の条件は除く。200日で検出4件＝あや2・きえ2）＋判断基準の文＋ AIX なし/確認します → 見積書送る。見積書送るの時は avoid_topics の見積・費用系を外す。estimate_sheet の本文 forbid に「総額の確認・断言」
- データ: あやを再判断 → LLM が estimate_sheet（判断基準の文だけで正解）・要対応 見積書送る。別件: checkpoint の JSON パース失敗（`[checkpoint] failed … Expected ',' or ']'`）が本番でも出ている（未対応）

## 条件のお願いはピックアップの約束ではない（竹内・響夢事例・2026-09-12）— 黄金ルール
- 19:13 条件フォーム → 19:14「こちらに見木さん最新のお部屋探しの条件お送り頂きますと、…お部屋を私の方でピックアップしお送りさせて頂きます😊！！よろしければお手隙の際にご入力ください」→ 条件はまだ届いていないのに AIX 物件ピックアップがセットされたまま止まった（売上番長グループにも要対応）
- 原因（G4 約束→AIX の誤発火・元は台帳の分類の穴）: 台帳 classifyStaffTextForLedger が 19:14 の文をピックアップ宣言（pickup_declared）に分類 → resolveStaffPromiseAix が promise:pickup で property_send。条件ヒアリングの型（STAFF_CONDITION_ASK_RE）は あや事例の「ご入力頂きますと」だけで、「条件お送り頂きますと」「ご入力ください」を拾っていなかった
- 修正: STAFF_CONDITION_ASK_RE に「条件(を)お送り頂きますと／頂けましたら」「お部屋探し(の)フォーマット・条件…お送り頂けましたら／ご入力」を追加。150日で分類が変わる17件は全て条件のお願い（13件はその後お客様が条件を送った）。「ご条件お送り頂きありがとうございます…ピックアップ」（受領後の本当の宣言）・申込フォームの「ご入力ください」（8件）は変えない
- 流れ（竹内）: 条件のお願い → AIX なし（条件を待つ）→ お客様が条件を送る → AIX 物件ピックアップした → ピックアップしたら送る。条件受領後は既に動いている（挨拶後の条件フォーム5件全て property_send。スタッフ未返信の初回は first_contact_pickup で要対応に登録）
- データ: 響夢を再判断（AIX なし「顧客の検討を見守り待機」）→ 未完了の要対応 property_send を dismissed。今 promise:pickup の会話は 🐥・智恵美の2件でどちらも本当の宣言

## 費用の安さを不審に思われた → AIX【初期費用を説明】（竹内・あや事例・2026-09-12）— 黄金ルール（仕組み）
- あや「仲介手数料無しで大丈夫でしょうか？他の不動産屋さんに問い合わせると初期費用31万…安いのには何か理由があるのでしょうか？」→ ブレインは AIX 見積書送る（「初期費用」を含むため見積の場面に倒れた。見積書は送付済み）。スタッフは説明（仕組み）と具体額（67,000円を貸主から頂き22,000円を還元）を2通で手打ち
- 竹内方針: 安さを不審に思われた・聞かれた時は AIX【初期費用を説明】。貸主からの報酬を入力すると文が作られる。説明と仕組みを1通で答える
- 実装: `app/lib/cost-explain-text.ts`（文面・金額は入力値のみ・安さへの不安の判定）／AixModal の入力画面（クライアント側生成）／場面の証拠 S8_cost_doubt（見積 S6 より先）→ ブレインが 見積書送る・確認します・AIX なし を 初期費用を説明 に
- 判定の根拠（200日の顧客発言287件）: 検出3件（あや・𝓡「なぜ安くできる」・みこと「他社38万…本当に高くならない？」）全てでスタッフが仕組みを説明。外したもの: 交渉の相談（mai.t）・他社見積書の画像文字（きえ）・請求への指摘（a🤫「仲介手数料なしって言われたんですけど」）・値引きの相談（「もう少し安くなりませんか」）
- 還元額の初期値は直近の AIX 見積書の「🌟〇〇円割引」（あやは見積 24,000円・説明 22,000円とスタッフが変えたので書き換え可）

## AIX要対応は「今のお客様発言」への指示だけ（竹内・Sky／AKANE／まさゆき事例・2026-09-12）— 黄金ルール
- 22:46 に売上番長グループへ「Sky → 物件確認した（募集状況）」「AKANE → 追客する」→ 竹内「全然関係ないお客さんの名前が出て AIX の指示が入っている」。Sky の最後の発言は 9/1、AKANE は 8/28（どちらも申込中）
- 原因（G6 古い判断の注入・分析対象を広げた副作用）: 申込中（is_post_apply）の分析除外をやめたデプロイ（下節）の5分後、brain-sweep（meta が空・最後がお客様の会話を拾う保険）が、それまで分析されずに残っていた申込中の会話を拾った。**判断は正しくても何日も前の発言への判断**なのに、syncAixActionItem が発言の古さを見ずに登録・通知した。まさゆき（9/4 の発言）は機能開始時の登録で同じ穴
- 修正: `isFreshAixTurn` / `AIX_NOTICE_FRESH_MS`=48時間（aix-action-text.ts）。根拠はスタッフ返信までの時間（直近60日1,978件）: 中央値39分・p95=21時間・48時間超は1.8%
  - syncAixActionItem: 48時間より古い発言への判断は登録・通知しない（AIX なしへの判断し直し＝dismissed は従来どおり）
  - brain-sweep: 48時間より古い会話は拾わない（次のお客様発言で webhook が分析する）
  - announce-aix-actions（2時間ごとの一覧）: 48時間より古い発言への未対応は一覧前に dismissed（stale_customer_turn）
  - brain-core: 古い発言への判断からカレンダー予定を作らない
- データ: Sky・AKANE・まさゆきの未対応を dismissed（stale_customer_turn）。巡回の候補の残りは 🌶7（成約済み＝対象外）だけ
- 教訓: **分析対象を広げる修正は「積み残しの一斉分析」を起こす** → 通知・タスク化など外に出る副作用は判断の鮮度で切る

## 確認の約束の後は 確認します ではなく 物件確認した（竹内・Sさん事例②・2026-09-12）— 黄金ルール
- スタッフ「お送り頂きました物件、募集状況確認させて頂きます😊！！確認出来次第ご連絡させて頂きます！！」→ お客様 [スタンプ] → ブレインが 確認します（acknowledge_check）→ 誤り。正解は 物件確認した
- 原因（G4）: 約束→AIX の規則の「お客様から確認の依頼があったか」を、宣言の後のスタンプを含めた最後の連投で判定 → 依頼なし → 規則が効かず LLM が 確認します。了承だけの返信（customerAckAfter・YUYA 修正）でスタンプも了承と判定されるので現行コードでは 物件確認した（再実行で確認・AIX要対応を訂正）
- 守りを追加: 台帳の確認の約束が未履行なのに LLM が acknowledge_check → property_check_result（correction:check_already_declared）。プロンプトの acknowledge_check にも同じ注記。実績（150日）: 確認の約束の後に押された AIX に 確認します 0件

## 申込中（is_post_apply）もブレインが判断する・帯はブレインの判断が一致した時だけ（竹内・名無しの権兵衛／あや事例・2026-09-12）— 黄金ルール
- 名無しの権兵衛（メゾン加美北を申込中）「因みに、昭和グランドハイツ恵比寿の初期費用教えて下さい」→ AIX 見積書送る が正解なのに AIX なし。実行ログ `[brain-core] skip(stamped): … is_post_apply` ＝申込以降バッジで**ブレインが分析自体をしていなかった**（G2 の最上流）。30日で is_post_apply の会話13件にスタッフが AIX を91回押していた。brain-core の is_post_apply skip と brain-sweep の除外を廃止（status の BRAIN_SKIP_STATUSES＝契約・成約以降だけ skip は維持）。修正後のブレインは同じ会話で estimate_sheet
- 画面の P5.5「次のアクション → AIX 物件確認した」・P6「次のアクション → 物件を送る or 募集状況を確認する」が**やることの有無だけ**で出ていた（ブレインが見積書送る／AIX なしでも出る）→ `brainAixAction` が同じ AIX の時だけ出す（竹内方針「ブレインが判断していないのに帯を出さない」）
- 残っていた物件ピックアップのやること（29件）が bg-async / generate-pending-drafts の下書き生成を止めていた（スタック救済は ai_draft が既に [AIX誘導中] の時だけ＝顧客の新着ごとに空に戻るので永久に救済されない）→ 24時間以上前のやることは下書きを止めない。旧キーワード判定の誤作成（「お部屋お送りいただきありがとうございます」）3件を取り消し（Hayato.I・名無しの権兵衛・✩）
- あや: 22:00 のスクショは分割送信の再分析修正（前節）より前。修正後のブレインは見積書送る。「初期費用を聞いたお客様が物件を送ってきた」後の最初の AIX は 物件確認した 67・見積書送る 24（200日）なので決め打ちせずブレインの判断＋学習に任せる

## お客様が送った物件は「お送り頂きました物件」（竹内・YUYA 事例・2026-09-12）— 黄金ルール
- お客様がポータルの共有文（「阪急神戸本線 十三 徒歩7分 1R 4万円 [詳細] https://…」）＋「ここはどうでしょうか？」→ 下書き「十三徒歩7分の物件、募集状況確認させて頂きます」／実送信「お送り頂きました物件の募集状況確認させて頂きます😊！！確認出来次第ご連絡させて頂きます！！」。物件名ではない描写（駅名・徒歩分・家賃・間取り）で物件を呼ぶと違和感（竹内方針2＝物件名・号室を書かない、の延長）
- **決定論の後処理** `shared-property-ref.ts normalizeSharedPropertyReference`（applySurfaceFixes に customerMessage を渡した時だけ）: お客様の連投に物件（URL・画像・「徒歩N分＋N万円」の共有文）がある時、「（共有文の駅名・路線・徒歩分・家賃・間取り・建物名）の物件／お部屋」→「お送り頂きました物件／お部屋」。直前が既に「お送り頂きました」なら描写だけ外す・同じ文で「お送り頂きありがとう」と受けていれば触らない・ひらがなの語は巻き込まない。validateAndClean（aixGates）・final-check の修正版2か所・audit が同じ入口。生成にも【🏠 お客様が送った物件の呼び方】を注入。120日の物件を送ってきた場面127件で実送信の書き換え1件（「お送り頂きました園田1LDK3階のお部屋」→「お送り頂きましたお部屋」）
- **ブレインの抜け（G4）**: 確認の宣言 → お客様「お願いします！」→ ブレインが acknowledge_check に戻していた。`resolveStaffPromiseAix` に customerAckAfter（宣言後の顧客の連投が了承だけ）→ 宣言の AIX を保つ。確認の依頼・持込予告の判定は宣言より前の連投で見る（150日: 確認の宣言＋了承の後の AIX 35件中 物件確認した 26件＝74%・確認します 0件）

## お客様の手元の物件 → 送って頂いたら最大限割引した初期費用の御見積書（竹内・あや事例・2026-09-12）— 黄金ルール（仕組み）
- 「他社で内覧した・気に入った物件があって初期費用を知りたい（まだ送っていない）」＝持込予告と同じ流れ。返信は「〇〇さんお気に召されましたお部屋お送り頂きますと最大限割引しました初期費用御見積させて頂きます！！」（Sana「お部屋お送り頂きましたら物件の募集状況の確認と最大限割引しました初期費用の御見積書作成しお送り」も同じ）。物件が届いたら AIX（あや: URL 到着 → 13:01 見積書送る → 御見積書送付）
- **旧の穴（診断の型）**: G1 手元の物件の見積依頼を持込予告と判定できず質問扱い →「お送り頂きました物件の初期費用確認させて頂きます」（届いた前提）／G3 ブレインが見積書送る・場面の証拠は「内覧したお家」の「内覧」で内覧希望／キーワード検知の別判断: send-line-message の STAFF_SEND_KEYWORDS「お部屋お送り」が「お部屋お送り頂きますと」「お部屋お送りいただきありがとうございます」に当たり物件ピックアップのやることを作っていた（60日で旧だけ73件の大半が誤り）／G2 URL→「こちらです！」の分割送信で最後の1通だけ見て cached（物件の到着に気づかない）
- **直し方（すべて1つの判定を共有）**: `CUST_WILL_SEND_SELF_PRED` に (A') 手元の物件＋見積・確認の依頼を追加（「物件がありまして」＋初期費用/見積/調べて。仮定・否定・「あるか」・「あり次第」・条件フォーム・URL/画像ありは除外。200日で当たったのはあや・Sana の2件）→ 場面の証拠・物件確認の依頼・webhook タスク・画面タスク・ブレイン・返信分類が同じ判定。classifyCustomerResponse は will_send_later（質問の行が1つなら question を落とす）→ PS/ANY_WILL_SEND（direction に「お送り頂きますと…御見積」の形・mustNot に届いた前提の言い切り）。ブレイン: 未返信の連投が持込予告なら AIX なし（rule:customer_will_send）・約束→AIX も物件到着前は null（customerWillSend）・プロンプト【AIX なし・同じ流れ】。分析モードは未返信の連投全体で判定し URL・画像が届いたら必ず incremental。send-line-message のやること作成は台帳の pickup_declared（「新着出次第」の条件付きは除く）
- 台帳の判定の穴も修正: STAFF_CONDITION_ASK_RE が「ご希望条件に合ったお部屋ピックアップ」まで条件ヒアリングにしていた → 尋ねる・入力を頼む形だけ／STAFF_PICKUP_DECL_RE が「お部屋探しを担当させて頂きます」（挨拶）をピックアップ宣言にしていた → 除外（G4「初回挨拶→規則は物件ピックアップ」6件の原因）

## 確認の宣言 → AIX【物件確認した】（竹内・Sさん事例・2026-09-12）— 黄金ルール
- お客様が物件の画像8枚＋「空いているか確認お願いしたいです」→ スタッフ「お送り頂きました物件、募集状況確認させて頂きます😊！！確認出来次第ご連絡させて頂きます！！」→ **旧: AIX が何もセットされなかった**（スタッフの約束 → AIX の規則が見積書・ピックアップだけ／送信後のブレイン再実行もその2種だけ）
- **規則**（aix-task-link `resolveStaffPromiseAix`）: 最後の発言がスタッフの未履行の確認の宣言（台帳 `confirmation_promised`・`confirmationPromisedUnfulfilled`）かつ **お客様から物件確認の依頼があった**（`customerRequestedPropertyCheck`＝line-tasks の物件確認タスクと同じ判定）→ `property_check_result`（decision_source `promise:check`）。割引・交渉の確認は対象外。お客様の依頼が無いスタッフの自発的な確認（管理会社にペット可否等）は対象外
- send-line-message: 確認の宣言の送信後もブレインを forceIncremental で再実行 → AIX要対応に登録・売上番長グループへ「〇〇さん → AIX【物件確認した】」
- 実績（120日）: 「募集状況確認させて頂きます」の後にスタッフが押した AIX 112件中 78件（70%）が物件確認した
- あわせて: 画像受信直後のブレインで「画像のみ→見積書送る」矯正が、同じ連投に物件確認の依頼（文字）がある時にもかかっていた（image_type は画像取得後に埋まるので受信直後は常に未設定）→ 依頼がある時は矯正しない

## 送付物件の一部の見送り＝探索継続（竹内・KENYOU 事例・2026-09-12）— 黄金ルール
- **1件を外した＝残りの物件を選んだ、ではない**。2件送付後「フジパレスは無しでお願いします」の正解（実送信）は「かしこまりました！！ フジパレスは対象から外し、引き続き物件お探しさせて頂きます！！ 新着で…出次第お送りさせて頂きます！！ 何卒…」。下書きは「住之江区平林南2丁目戸建を中心に進めさせて頂きます」になっていた
- **原因（3段）**: ①返信の分類がどれにも当たらず other・セルなし ②ブレインはこの発言を再分析せず cached（INCREMENTAL_BYPASS_RE に無い）→ 1通前（住之江内覧可能でしょうか）の reply_direction「住之江物件の内覧日を確定」・closing_strategy・customer_intent=decision・next_steps（内覧日3枠）が残った ③generate-reply の brainGuidanceNote が stale でも会話スコープの戦略を「最優先・返信末尾に1文」で注入。さらに「こちらの物件は大丈夫です😭 また違う物件探して見ます」は断り語彙に当たりお別れの型（ANY_DECLINE）になっていた（実送信は「新着出次第随時お送り」）
- **判定は1関数** `detectPropertyPass`（reply-context.ts）: 指示語（そちらの物件・ここ）／順番（1枚目）／物件名詞（〜戸建・〜号室）／建物名（カタカナ主体、漢字は直近スタッフ文に建物として出た時だけ）＋「は無しで／はやめときます／は大丈夫です／を外して」。地名・設備・条件語（尼崎・オートロック・家賃）、申込・内覧の取消、質問、お部屋探し自体の終了（SEARCH_END_RE）は対象外。物件送付後だけ
- **使う場所**: classifyCustomerResponse（新 kind `property_pass`・PRIORITY は質問・懸念の後）→ セル `ANY_PROPERTY_PASS`（override_wait）／generate-reply negativeDetail（断りから除外）／brainGuidanceNote（この場面は前回戦略を注入しない）／brain-core（isIncrementalBypass で必ず再分析・current_property をその発言に出ない物件なら null・customer_intent decision/positive→desire・プロンプト ルール⑩）／resolveClosing（1つ前が見送りなら締めにしない）
- 過去全顧客発言 7,596 通で当たったのは5通、全て見送り（誤検出0）。テスト `property-pass.test.ts`（20件）。回帰 25/767=3.3% 変化なし

## AIX のセットはブレインが判断する（竹内方針・統合設計 段1・2026-09-12）— 黄金ルール（下の方針A を上書き）
- **AIX をセットするか・どの AIX か・check_pattern・enforcement はブレイン（brain-core analyzeConversation）だけ**。`resolveReplyAixDecision`（aix-reply-set.ts）はブレインの判断（suggested_aix_meta ?? last_brain_meta）を読んで形を整えるだけ。fresh（analyzed_msg_ts ≥ 最新顧客発言・cached/optional でない）の時だけ AIX をセット。stale/cached/action='' は AIX なし。場面表・断言コードから AIX を足さない
- 場面の検出は `app/lib/aix-scene-evidence.ts` detectAixSceneEvidence（**証拠**）。使い道は ①ブレインの分析モード格上げ（brain-analysis-mode.ts decideAnalysisMode: 新しい顧客発言に証拠 or 前回 action あり → cached→incremental。ログ `brain:mode` upgradeReason）②本文の安全（resolveBodySafety: 橋渡し・禁止・確認約束の根拠 S1/S2/S3）
- cached 返却は action=''・check_pattern=null・reply_mode=auto_reply で書く。runBrainAndNotify は cached なら null を返す
- unresolvedBlock は AIX を選ばない（ブレインに action→required／無い→stopAutoSend で [AIX誘導中]＋suggested_aix=null。ログ `aix:body-block-without-brain-aix`）
- 手動生成で stale → after() でブレインを後ろ起動（60秒以内に分析済みならしない）。page.tsx 4325 の property_check タスク自動作成が初めて動く（キー比較に修正）
- **段2（2026-09-12 完了）: ブレインが場面を材料に判断し、スタッフの AIX から学ぶ**
  - brain-core analyzeConversation: 未返信の顧客発言（unrepliedCustomerTurn）に場面の証拠を1回だけ当て、プロンプトの行動台帳の隣に【今回の顧客発言の場面（証拠。AIX を決めるのはあなた）】【この場面でスタッフが押した AIX の実績】【過去の判断と代わりに押された AIX】を注入（buildSceneEvidencePromptText・規則として書かない）
  - LLM の aix が null で既存の信号（detectSignalBasedAixFallback）も null の時だけ、S2→property_check_result/mgmt_move_in(vacate_date)・S3→/mgmt_guarantor・S5→meeting_place を**加える**（sceneSignalFallback・decision_source='signal:scene_S2|S3|S5'）。既存の信号の結果は変えない。S1/S4/S6/S7 は信号にしない
  - check_pattern の出どころ（resolveBrainCheckPattern）: 場面の信号 → 証拠 S2/S3 → 未返信の顧客発言だけに detectPropertyCheckPattern（旧: 直近8件・スタッフ文込み）
  - meta と brain_decision_logs に decision_source（llm / correction:* / signal:* / guard:viewing / guard:first_contact）・scene_evidence・analysis_mode・analyzed_msg_ts・suggested_check_pattern。generate-reply は body_block_code を最新の判断の行に書く
  - 採択率ゲート: 読み先を SOURCE_ACCEPT_RATE:{a}:brain（trigger_action_rules）→ **brain_aix_feedback**（feedbackGateRate）。**null 化は外し** required→recommended 降格（押された判断の中の一致率 <35%・pressed≥10）だけ。aix_suppressed_by_accept_rate は常に false（互換）
  - 新 cron `/api/cron/brain-aix-eval`（毎日 11:20 UTC）: pairBrainDecisions（次の判断 or 24h までに最初に押された AIX・30分以内の連続押しは1件・acknowledge_check=property_check_result）→ actual_*/matched 書き戻し → brain_aix_feedback に action / action_cp / decision_source / scene_staff を upsert（n≥10）。**trigger_action_rules には書かない**
  - 基準（2026-09-12・30日）: 判断281／押し727／判定264中一致92。action あり190中一致27、そのうち AIX が押された56中27（48%）。action=none は 65/74 が「押されなかった」
  - aix_feature_suggestions に4件（aix-shadow-eval で predictor=brain／log-aix-usage に brain_suggested_*／suggestion_source と suggestion_accepted の数え方／aix-weekly-learning の check_pattern 食い違い）
  - 1〜2週間後の確認: ブレインだけ当たっていた27件相当を落としていないか・場面だけ当たっていた7件相当（S5 meeting_place 等）を拾えているか（scratchpad/scene-vs-staff.ts の A2 と同じ集計）

## （旧）AIX で送る場面は resolveReplyAix 1関数（竹内方針A フェーズ1・2026-09-12）— 段1で上書き済み
- **場面判定は `app/lib/aix-reply-set.ts` resolveReplyAix だけ**。旧 detectAixTiming・AIX_BOUNDARY_TO_ACTION・トレーラーの優先順位（required>brain>aix_timing>hint）は廃止。場面表 S1 空室／S2 入居日（mgmt_move_in・退去予定は vacate_date）／S3 審査（mgmt_guarantor）／S4 内覧／S5 日時指定→meeting_place（bridge=null）／S6 見積／S7 条件変更。場面 > 断言コード > brain の推定の順（1関数の中）
- 生成後は assertionHits（断言・AIX境界コード）と unresolvedBlock（直せなかった block）を足して同じ関数を呼び直し、SUGGESTED_AIX トレーラーと **ai_draft_check.suggested_aix** に保存（check_pattern・timing・bridge 付き）。required は ai_draft="[AIX誘導中]"（suggested_aix_button への書き込みは廃止）
- 時間枠の「空いて」・入居日/審査の質問・橋渡し文は `app/lib/scene-patterns.ts`（依存ゼロ）。後処理の断言置換文も同じ定数（ASSERTION_REPLACEMENT）
- A-3 誤検出修正: SCREENING 願望形・VACANCY 時間枠・MOVEIN 条件の並び・DISCLOSURE キャンセル・E6（検索宣言／isMoveOutReleased を route と共有／号室違い）。audit block 33→25/758（3.3%）。a8aa132e も E6 が route と同じ解除判定になったため外れた
- 未実施: page.tsx（hydrate で chk.suggested_aix を表示・runBrainAix に check_pattern）、フェーズ2（パターンCR・750・reply-context:166）、フェーズ3（brain reply_mode・suggest-next-action）、scripts/audit-aix-set-vs-staff.ts

## 「ご連絡お待ちしております」「承りました」は場面で使う・「次第すぐに」を塞ぐ（竹内方針B・E・2026-09-12）— 黄金ルール
- **2語は禁止語（BANNED_WORDS_DETERMINISTIC）から外した**。根拠はプロンプトの文言だけで件数の根拠が無かった（9a452f16・d73b739f）。audit block 43→33/758（5.7%→4.4%）、baseline 更新済み
- **「ご連絡お待ちしております」の唯一の判定は `resolveAwaitContact`（reply-context.ts）**。resolveTurnPair が1回計算して `pair.awaitContact` に入れ、締め（resolveCloser の await_contact）・検査（AWAIT_CONTACT_MISPLACED）・stance の closer_kind が同じ値を見る
  - allowed: 条件の付かない連絡予告（依頼・質問・条件なし・検討/相談してから は除く）／「お待ちいただけますか」／了承だけで1つ前の顧客発言が予告。いずれも未履行のピックアップ約束が無いこと。時期をなぞる（「明日のご連絡お待ちしております😊！！」・今日→本日）
  - 条件付きの予告（〜次第・〜あれば）→ open_door で条件をなぞる（「決まりましたらいつでもお気軽にご連絡ください😌！！」「何かございましたら〜」）。検討・相談してから連絡 → 従来の wait_softly
  - 誤用は AWAIT_CONTACT_MISPLACED **warning**（依頼・質問・条件への返信か未履行の約束がある時。根拠が下書き削除 3/3 件と少ないので block にしない）
  - 既知の限界: 「近隣駐車場を調べてご連絡します」は analyzeSubstance が「駐車場」を condition と数えるので allowed にならない（保守側）
- **「承りました」**: 目的語の無い形（行頭・！！の直後）は `normalizeBareUketamawari`（banned-phrasing.ts・normalizeBannedPhrasing の中）で「かしこまりました」に置換。目的語付きは残し、キャンセル/内覧/希望の目的語が顧客の直近の発言3件に無ければ UKETAMAWARI_OBJECT_UNANCHORED **block**（`findUnanchoredUketamawari`・スタッフ実送信6通で偽陽性0・CODE_CAPS 0.5%）。修正版のプリスキャンも同じ関数（runAwaitUketamawariChecks）
- **「次第すぐに」**: `SHIDAI_HASTY_RE`（banned-phrasing.ts）を stripHastyAdverb の先頭に追加（20字超・一覧外の動詞の取りこぼし予防。入居・引越・住は残す）。HASTY_ADVERB_TEST_RE は2つの正規表現の合成＝除去と検査が同じ定義
- 注入・出力の穴: brain-core の優良返信例・成約例、enhance-reply の実例と出力、generate-reply-patterns の実例、polish-draft の実例と出力に normalizeBannedPhrasing（＋方針Dの fixExampleWeekdays）を通した
- プロンプト: line-reply-prompts（GENERATION_SYSTEM・SMORA_COMMON_RULES・713 の許可文・一時保留の括弧書き削除）、route.ts NG_PHRASE_NOTE ⑦⑮ を新ルールに。正例（608/703/1082/844/1737）はそのまま
- AIX 側はコードに触らず aix_feature_suggestions に登録: 97fa9db0（S1 全力サポート「次第すぐに」）・2ac5861f（S2 物件確認した MGMT 定型文）
- 竹内さんの画面作業（提案のみ）: 改善案タブの aix_edit 候補7件（「すぐに」入り）の採否、テンプレ 642f8b5c の「新着で出次第すぐに」
- テスト: `npx tsx app/lib/__tests__/await-contact.test.ts`（30）・banned-phrasing.test.ts に H6〜H9

## 呼び名は元の名前で固定（竹内方針C・2026-09-12）— 黄金ルール
- **呼び名の決定は `resolveAddressName`（validate-reply.ts）1つ。サーバーでは `resolveAddressNameForConversation`（app/lib/address-name-server.ts）経由で generate-reply と check-reply が同じ入力（DB名・履歴150件＝顧客発言・is_aix_generated 込み・窓）で決める**。旧 check-reply は窓内の表示名だけだった
- **元の名前の固定**: 最新の呼び名が名前の開示（名乗り「と申します」・申込フォーマットの申込者欄の最初の氏名・本人確認書類 OCR の「氏名」）と同じで、スタッフがその名前を初めて使ったのが開示より後、かつ開示の前は別の名前で呼んでいた → 開示前に最後に使った名前（source=staff_original_locked）。開示名・一時的に使った名前は aliases（unifyAddressAliases が元の名前へ戻す）。実測: yt・まりあ・Noriyuki の3会話で元に戻る時点の予測外れが解消（固定の発火11通）
- 開示名は呼び名に採用しない（清水さんの会話はフォーマットの氏名が同居の別人）。緊急連絡先・連帯保証人・同居人欄は開示に数えない。「〇〇です」は使わない。ローマ字⇔仮名の表記替え（Hitomi→ひとみ）は同じ名前＝固定しない（sameReading）
- **人間スタッフの呼び名を AIX より優先**（AIX の呼び名は人間の呼び履歴が無い時だけ。MATSUO YUYA 型）
- **確定名は再正規化しない**: `canonOf`（export）を nameNote・greetingNote・staffPromise の名前スロット（route.ts sanitizeCustomerName）・buildFirstGreeting・resolveGreeting・validateAndClean の fillNameSlot で使う（「りおなちゃんさん」を崩さない）。空白区切りの生の値は従来どおり姓
- 実測（messages 全体の呼びかけ2,004通）: 一致 1937（96.7%）。変更前 1943/2003 との差は、一時切替中のスタッフ送信が「方針Cには一致・スタッフ実績とは不一致」になった分。audit block 43/756 のまま
- 未対応（竹内さん確認待ち）: page.tsx extractPreferredName の廃止（2通目の「さん」抜け 4534・9762 を含む）。AIX 側の呼び名一本化は aix_feature_suggestions 455e9fba（S3「[呼び名] AIX の呼び名を返信AIの呼び名決定と揃える」）で提案。コードは直接直していない
- テスト: `npx tsx app/lib/__tests__/name.test.ts`（26: R6〜R9・N1〜N3・H1 を追加）

## 曜日は日付を正・日本時間で計算（竹内方針D・2026-09-12）— 黄金ルール
- **日本時間の日付・曜日は `app/lib/jst-date.ts` の関数だけで計算する**（jstParts / jstYmd / jstMD / jstMDHm / jstDateLabel / jstYmdWeekday / jstDayStartMs / jstWeekMondayYmd / weekdayForMonthDay / weekdayTable / fixDateWeekdays）。書き方は「+9h→getUTC*」の1通り。+9h した Date にローカル getter（getMonth/getDay 等）は禁止（ローカル実行で +18h）
- 根本原因: 下書きの曜日の食い違い 26/331件中24件が前年（2025年）の暦＝LLM が明日以降の曜日を自分で計算していた → generate-reply の dateNote と brain の【時間情報】に **14日分の曜日表** を渡し「表に無い日付には曜日を付けない」
- 安全網: 後処理 TYPO_WEEKDAY_MISMATCH（typo-check）は jst-date の correctDateWeekdayMatch を使う（typo-check.weekdayFor は weekdayForMonthDay の再エクスポート）
- few-shot 衛生: example-hygiene.fixExampleWeekdays を注入直前に通す（created_at が分かる経路＝その日の暦で付け替え／pgvector RPC は created_at が無いので食い違う曜日だけ外す）。DB の行は書き換えない
- 実害修正: brain-core の【すでに送付済みの物件】送付日（timeZone 抜けで UTC 日付・sent_properties 144行）→ jstMD。bg-async の条件バナー時刻・daily-brief の曜日 → jstParts。reply-kpi の週キー → JST の月曜
- AIX 側は aix_feature_suggestions a3cc50bf（[曜日] AIX 生成文の曜日を日本時間の暦で補正する）で提案。コードは直接直していない
- 未対応（竹内さん確認待ち）: fill-estimate の作成日（UTC）・property-tasks / hanbancyo-webhook の todayStart（UTC 0時＝JST 9時境界）
- テスト: `npx tsx app/lib/__tests__/jst-date.test.ts`（16）・hygiene.test.ts に W1〜W4

## 見積書の文脈理解（Fable5・2026-09-08）— 黄金ルール

**見積書は state 非依存。解禁は4証拠（費用質問／見積依頼／特定物件送付／送付後前向き反応）＋約束復唱のみ。判定は `isMisumoriContextAppropriate` の単一 verdict を三層共有。**

- **単一 verdict**: `app/lib/estimate-context.ts` の `isMisumoriContextAppropriate()` が `{ mode: declare | echo_only | forbid, trigger, severity, sentPropertiesCount, signals }` を返す。route.ts で1回だけ計算し、生成（`buildEstimateGateNote` → dynamicBlock）・AIX（`detectAixTiming.opts.estimateVerdict`）・検査（final-check `ctx.estimateContext` → E5 ESTIMATE_NO_TRIGGER / E10 TIMING_VOCAB_MISMATCH / ESTIMATE_REPEAT_PROMISE）が同じオブジェクトを参照する。
- **優先順位**: closed_won / brain.avoid_topics ハード禁止 → 顧客の見積依頼（送付済みでも再解禁） → 約束済み＝echo_only（新物件＋費用質問は除外） → 費用質問 → 顧客の物件送付（暗黙の見積依頼） → 送付済み∧前向き反応（条件変更が主題なら不可） → 直前約束の復唱 → none。
- **廃止した誤ルール**: VOCAB_STEP_TIMING「主戦場は viewing・applying／禁止 first_reply・hearing」（state 起点）、`AIX_MONEY_QUESTION_RE`（語出現）、route.ts 独自 `hasPropertyRef`/`asksCost`/`staffPromisedEstimate` regex、brain-core 信号0.96/1 の独自 regex、final-check E5 の `tpoAllows` 死んだ免除、`sentPropertiesCount` インライン式3重複（→ `countSentProperties()`・見積書画像・地図は除外）。
- **共有 RE**（line-reply-prompts.ts）: `CUSTOMER_COST_QUESTION_RE`（費用質問・「気になる／心配／抑えたい」含む）／`CUSTOMER_ESTIMATE_REQUEST_RE`（見積依頼）／`CUSTOMER_ESTIMATE_INTENT_RE`（両者 union・後方互換）／`CUSTOMER_PROPERTY_REF_RE`／`CUSTOMER_PROPERTY_POSITIVE_RE`／`STAFF_ESTIMATE_PROMISE_RE`／`CUSTOMER_CONDITION_CHANGE_RE`／`ESTIMATE_WORD_RE`（export・final-check ESTIMATE_RE と同一）。
- **「最大限割引」の2語彙分離**: (A) 訴求宣言「初期費用も最大限割引させて頂き〜」= 全 state 可。(B) 結合形「最大限割引した御見積書」= verdict declare 時のみ。条件フォーム（①〜⑧）のみ受信 → 見積語彙ゼロ・ピックアップ宣言。
- **将来課題**: `last_brain_meta.estimate_context` JSONB 保存（誤爆の実値再集計）、`SuggestedAixMeta.cost_question / property_reaction` 追加で customer_questions の regex 走査撤去。

---

## 残存ギャップ統合修正 S/A（Fable5・2026-09-08）

TPO判定の「上流と両脇」4層を修正。設計書の優先度S 5件・A 16件を実装（設計知見5件は system_design_thinking に INSERT 済み）。

- **状態層（S-2）**: `resolveState()` が phase / guideKey / searchState の3値を返す単一入口。`viewing` 独立復活・`closed_lost` 新設（PHASE_GUIDE.closed_lost）・未知 state は `state:unknown` ログ＋「初回挨拶を出さない側」へフェイルセーフ。`buildGenerationMessages(..., phaseGuideKey, isConditionPresented)`。STAGE_JP に viewing / closed_lost。
- **名前層（S-5）**: `validate-reply.ts` に `normalizeCustomerName` / `checkNameConsistency`（NAME_MISMATCH / NAME_PLACEHOLDER / NAME_FULLNAME_LEAK / NAME_OVERUSE）。route.ts の貪欲 NAME_MISMATCH ブロックは廃止。final-check `ctx.customerName / allowNames / phaseKey` 追加。
- **鮮度層（S-3 / A-7 / A-9）**: `effectiveAction`（message-local action は fresh かつ非cached のみ）。reply_direction / key_topics / engagement_stance も同ゲート。stale 時は `STATE_FALLBACK_DIRECTION[phaseGuideKey]`。`AIX_ACTION_REPLY_DIRECTION`（aix-taxonomy）で顧客向け方向性を注入（スタッフ操作文の二重注入廃止）。bg-async は burst 検出時に brain を1回再実行（残予算不足なら brainMetaDirect を渡さず T2）。
- **検査対称性層（S-1 / S-4 / A-2 / A-3 / A-11 / §5）**: `GRATITUDE_POS_RE` の `OK`/i が TikTok に一致していた境界バグ修正。final-check 開口語チェックは初回免除＋挨拶ブロック剥がし、INTRO_REPEAT は MEDIA_ONLY 除外。`runDeterministicChecks` を export し、final-check 例外時の決定論 fail-open（A-2）と後処理後の再検査→ハッシュ更新（A-3）。`runDeterministicExtras`（BANNED_PATTERNS / SYSTEM_MARKER_LEAK / EMOJI_RULE_DET / PROMISE_ECHO_MISSING / ESTIMATE_NO_TRIGGER / VIEWING_BEFORE_VACANCY / APPLY_WITHOUT_INTENT / TENSE_MISMATCH / FEEDBACK_PREMATURE / GOCHOUGO_AFTER_FIXED / STATE_REGRESSION）。`PHASE_PROHIBITIONS`（prompts）を生成・検査で共有。check-reply は ai_draft_check.tpo_debug から tpo_label / phaseGuideKey を引いて ctx に渡す。
- **TPO（A-1 / A-4 / A-5 / A-6 / A-12 / A-13）**: `[スタンプ]`・絵文字のみは短い了承。不安対応 `isAnxietyMsg` を applying より先に評価。`shortAckPromise` で「短い了承」ラベルと promiseEchoNote を同述語化。リスケ要望は内覧確定締めにしない。条件提示×condition_change の衝突解消。
- **prompts（A-15 / §4）**: 例文の「すぐに」「承知しました」除去、部屋の「抑え」→「押さえ」統一（43箇所）、`PHASE_COMMON_FORMAT` を全 PHASE_GUIDE 先頭に連結、STYLE_RULE 更新、NG_PHRASE_NOTE ⑪〜⑯。
- **監査**: `ai_draft_check.tpo_debug` に phaseGuideKey / rawState / stateKnown / rawAction / effectiveAction / isCachedMeta を追加。ログ `state:unknown` / `brain:stale-action-dropped`。
- **未実装（B群・次回）**: 英語了承語、深夜挨拶、RENT_RE 数値制限、BROAD_AREA、final_check_codes カラム（migrate-schema 同時更新必須）、lastStaffMsg 4定義の統一、営業日判定共通化。

---

## AIX 待ち合わせ場所 Brain 一本化（2026-09-02）

内覧日調整中に「待ち合わせ場所」AIXを送っても Brain が物件名・住所を把握できていなかった根本バグを修正。

**根本原因（4点）:**
1. `viewing_history` に `property_name`/`property_address` カラムなし → 物件名・住所がDB保存されない
2. `log-aix-usage` の `STAGE_TRANSITION_AIX_TYPES` に `meeting_place` 未登録 → Brain メタパッチが走らない
3. `brain-core.ts` が `viewing_history` から日時・ステータスのみSELECT → viewingsText に物件情報なし
4. AixModal → page.tsx → log-aix-usage の property 情報の橋渡しなし

**修正（5ファイル・commit `d2a86b1d`）:**
1. `migrate-schema`: `viewing_history` に `property_name TEXT / property_address TEXT` 追加
2. `log-aix-usage`: `meeting_place` を `STAGE_TRANSITION_AIX_TYPES` に追加 + 物件名・住所を含む動的 stageNote で Brain メタパッチ + viewing_history の最新未完了予定に upsert
3. `brain-core.ts` 2箇所: viewing_history SELECT に `property_name, property_address` 追加 + viewingsText に「物件: 〇〇 住所: 〇〇」を注入
4. `AixModal.tsx`: `onAfterSend` 型に `meetingPropertyName/meetingPropertyAddress` 追加 + 両コールサイトで値を渡す
5. `page.tsx`: `log-aix-usage` fetch に `meeting_property_name/meeting_property_address` を追加

**動作フロー（修正後）:**
```
meeting_place AIX 送信
 → AixModal.onAfterSend に meetingPropertyName/Address を乗せる
 → page.tsx が log-aix-usage に送信
 → log-aix-usage が viewing_history.最新予定 に property_name/address を PATCH
 → STAGE_TRANSITION で Brain メタパッチ起動（「案内物件: 〇〇（住所: 〇〇）内見当日完了」）
 → 次回 brain-core.ts フル分析で viewingsText に「物件: 〇〇 住所: 〇〇」が注入
 → generate-reply が物件名・住所を把握した状態で返信生成
```

---

## AIX物件本文（property_send / property_recommendation）品質スタック強化（2026-08-29）

文の基本構成は不変のまま「訴求の質」を generate-reply / aix-template-generate 同等に引き上げた。

- **新学習バケット**: `ai_reply_examples.entry_source='aix_property'` — aix_usage_logs の実送信AIX物件本文。`is_starred = customer_reacted`。初回バックフィル527件（rec 299/⭐146・send 228/⭐140）＋embedding全件生成済み
- **新cron**: `/api/analyze-aix-property`（毎週日曜UTC22:00）。冪等ガード `aix_usage_logs.property_example_backfilled_at`（migrate-schema反映済み・本番DB適用済み）。customer_message = 直前顧客3件＋AIX-META主要フィールド（ベストエフォート）
- **RPC拡張**: `match_aix_reply_examples` の entry_source に 'aix_property' 追加（本番適用済み。match_reply_examples は不変）
- **aix/action 強化**（property_send / property_recommendation 限定）:
  1. `getWinningPatternsForProperty()` — match_winning_patterns RAG＋AIX-META再ランキング（checkpoint一致+0.12 / intent一致+0.15 / win_rate×0.1・aix-template-generate H2と同方式）
  2. `getAixPropertyExamples()` — aix_property実例5件（⭐優先）をfew-shot注入
  3. AixLocalBrainMeta に customer_intent / winning_pattern / repeated_concern / human_type_label 追加 → brainContext（RAGクエリ）＋brainGuidanceNote（🧭インテント別訴求ガイド・🔁繰り返し懸念・🏅成功パターン）に配線
  4. キャッシュ設計不変: 新規注入は全てuser側 or 動的systemブロック（静的ブロックのキャッシュHIT率を壊さない）
- **不変**: generate-reply / match_reply_examples / 文の基本構成（🌟フォーマット・①〜⑥構成）は一切変更していない

---

## ⚡ 作業開始前に必ず実行（LINE返信AI作業のたびに毎回）

```sql
SELECT title, insight, rationale
FROM system_design_thinking
WHERE is_current = true
ORDER BY created_at DESC
LIMIT 10;
```

このテーブルに設計思想・アーキテクチャ判断・禁止パターンが蓄積されている。読まずに作業を始めると設計からぶれる（2026-08-25 実証済み）。

### 思った通りに行かない返信・AIX が届いたら（2026-09-12 竹内）— 抜けの見つけ方
```sql
SELECT title, insight FROM system_design_thinking
WHERE is_current = true AND 'ブレイン診断' = ANY(tags);
```
1. 上の「抜けの見つけ方（ブレイン原因診断の型）」の6種類（G1 分類／G2 再分析の引き金／G3 判断／G4 約束→AIX／G5 矯正の誤発火／G6 古い判断の注入）のどれかに当てて診断する（手順①〜⑧）
2. 直したら設計知見に **`穴:Gn` タグ付き**で登録する（同じ種類の過去の直し方を `'穴:G4' = ANY(tags)` で引ける）
3. 先回り: `npx tsx --env-file=.env.local scripts/find-brain-gaps.ts --days=30`（読み取りのみ。G1〜G5 を件数順に束ねて例を出す。出力は個人情報を含むので共有しない）。件数の多い束から直す
   - 2026-09-12 初回: G4「募集状況確認＋確認出来次第お見積書」の複合宣言の後はスタッフが先に【物件確認した】を押す（5件・今の規則は見積書送る）／G1 セルなし 295/882（直前 other×顧客 other 78・物件送付×other 43・ピックアップ宣言×other 36 等）が次の候補
   - 2026-09-12 対応済み: G4 複合宣言 → `resolveStaffPromiseAix` が見積書の宣言でも本文に募集状況の確認宣言があり、お客様の確認依頼がある時は物件確認した（150日: 最初の AIX 48件中 物件確認した 34件＝71%。確認の後に見積書が続いたのは 34件中 11件なので見積書は連鎖させない）。G4 23件→残りは「新着出次第」の条件付き宣言（規則の対象外で正しい）・初回挨拶→条件ヒアリング 5件（初回挨拶の後は物件ピックアップした 60/70＝86% なので規則は維持）
   - 道具の注意: aix_usage_logs は生成時刻 created_at が送信時刻 sent_at より前。押下より前の AIX は `sent_at ?? created_at` で絞り、押下自身を除く（created_at で絞ると押下自身が「履行済み」に数えられ、規則が何も返さないように見える）

---

## 🏗️ 静的/動的レイヤー設計の絶対原則（2026-08-25 確立・system_design_thinkingに永続化済み）

### 設計の対比概念（必ず理解してから作業する）

| レイヤー | 何を入れるか | 実装場所 |
|---------|------------|---------|
| **静的（Static）** | 全顧客共通の汎用ルール・口調原則・横断的パターン | `ai_reply_knowledge`（importance=10→staticBlock / 7〜9→dynamicBlock RAG） |
| **動的（Dynamic）** | 会話ごとの文脈・戦略・顧客固有の状況分析 | AIX-META（`suggested_aix_meta`）→ `brainContext` → RAGクエリ拡張 |

### ai_reply_knowledge への登録禁止事項（毎セッション必ず守る）
- **特定顧客の成約会話JSON・対話ログをそのまま登録禁止**（必ず汎用パターンに抽象化する）
- **content 1000字超のエントリ登録禁止**（500字以内に圧縮してから登録）
- **「あさみさん」「大野さん」等の個人名をタイトルに含む知識エントリ登録禁止**
- **特定日付・特定時期（「7月末」「10月頃」等）を含むルールは登録不可**（time-boundなため）

### なぜぶれが起きたか（2026-08-25 調査結果）
この設計思想は「概念として命名・定義されたことが一度もなかった」のが根本原因。毎セッションのClaudeが文脈から自己推論して実装→間違いを繰り返す構造だった。`system_design_thinking` に12件以上の関連エントリはあったが対比概念の命名がなく判断基準が共有されていなかった。

### staticBlock vs dynamicBlock の境界判断基準
- `staticBlock`（cache_control:ephemeral・1h TTL）→ byte-stable・全顧客共通のテキストのみ
- `conversation_state` フィルタを通るルール → dynamicBlock に入れる（静的注入しない）
- DB由来でも「全顧客共通絶対原則（importance=10）」のみ staticBlock に入れてよい

---

## 最終チェック 接地付き自動修正ループ（前頭前野モデル v2 / 2026-08-14）

生成時の最終チェックが「チェック→接地修正→再チェック」のループになった（チェックは計2回上限・ループカウンタで強制）。

- **場所**: `app/lib/final-check.ts` の `runFinalCheckWithRevision()`。`generate-reply/route.ts` はこれを1回呼ぶだけ（旧 `runFinalCheck` + `runAutoRevision` の組み合わせを置換。`runAutoRevision` は削除済み）
- **フロー**: check1(3パス並列 ≤2.5s) → 指摘0件はそのまま / warningのみは接地修正1回・再チェックなし / **blockありは接地修正(≤3.5s) → check2(≤2.5s)**。worst 8.5s（budget 9.5s・不足時は修正スキップ）
- **接地（ハルシネーション防止）**: 修正Haiku（claude-haiku-4-5・構造化出力）は checkpoint事実 [CHECKPOINT]・顧客条件 [CONDITIONS]・DBルール [RULES] のみを根拠に修正。"replaced" は `ground_truth_quote` の引用必須で、コード側が正規化substring照合で実在検証。引用が根拠情報に無ければ**修正全体を破棄**（決定的ガード。プロンプト任せにしない）
- **採用条件**: 修正版は再チェックで元blockを検出したpassが完走し、block数が減った場合のみ採用。block 0件=クリーン採用、減少=`revision_exhausted: true` 付き採用、改善なし/修正失敗=元ドラフト+check1のまま（強制置換しない→既存の送信確認モーダルでスタッフ確認）
- **監査**: `CheckResult` に `revision_count`（0 or 1）と `revision_exhausted` を追加。FINAL_CHECKトレーラーと `ai_draft_check`（JSONB・カラム追加なし＝migrate-schema変更不要）に載る
- **UI（page.tsx）**: 修正成功時はバッジが「✅ N回修正で問題解消」、修正不能時は指摘リスト末尾に「🤖 AIが自動修正を試みましたが解消できませんでした」
- **不変条件**: check-reply/route.ts（スタッフ編集後の再チェック）は従来どおり `runFinalCheck` のみ・自動修正は絶対にしない（越権禁止）。チェック/修正の失敗は全て fail-open

---

## LINEリプライ（引用）による物件興味判定（2026-07-11）

お客様が物件カードに引用リプライで「ここも気になるかもです！」→ 従来は「気になる物件のURLをお送りください」と的外れ回答していた問題への対応。パターンB（即効プロンプト）+ パターンA基盤整備（引用データの蓄積）を同時実施。

- **パターンB（即効）**: `generate-reply/route.ts` に `QUOTE_REPLY_JUDGE_NOTE` を常時注入。「ここ/こちら/気になる/いいですね/見たい」+ 直近スタッフの物件画像・物件URL送付 → 直前物件への興味と判定し内覧日程調整の方向で生成
- **パターンA基盤（4ファイル）**:
  1. `line-webhook/route.ts` — webhookの `quotedMessageId`（LINE API 2023年9月〜）を `messages.quoted_message_id` に保存（従来は捨てていた）
  2. `migrate-schema/route.ts` — `messages.quoted_message_id TEXT` + インデックス追加。**本番DBにも適用済み**（execute_sql直接実行）
  3. `page.tsx` — スタッフ送信後に send-line-message の `sentMessageIds[0]` を送信前insert行の `line_message_id` に書き戻し（executeSend / sendMessageText 両フロー・テキスト+画像。複数画像は1行にまとまるため先頭画像のidを代表記録）
  4. `generate-reply/route.ts` — `fetchQuotedContext(conversationId)`: 最新顧客メッセージの `quoted_message_id` → `messages.line_message_id` でJOINし「このメッセージは○○への引用です」を最優先文脈としてプロンプト注入（Promise.all並列・失敗時は空文字フォールバック）
- ⚠️ 引用先特定はスタッフメッセージの `line_message_id` が貯まってから効き始める（実装日以降の送信分から有効）。それまではパターンBが受け皿

---

## 引き継ぎ（2026-07-08）

### mgmt_guarantor 大型改善 — 完了
変更対象4ファイル:
1. `app/lib/line-reply-prompts.ts` — 株式会社日本トラストコーポレーション（日本トラスト）を独立系リストに追加
2. `app/components/AixModal.tsx` — 新state追加・canGenerate更新・generate()分岐更新・UI全刷新（テキスト入力・タイプ選択・任意画像OCR・任意誘導ボタン）
3. `app/api/aix/action/route.ts` — mgmt_guarantorハンドラー全刷新：テキスト入力優先・画像OCRはフォールバック・独立系の説明強化・誘導任意化・画像あり時early return（doc_image_url付き）
4. `app/api/extract-guarantor-info/route.ts` — 新規作成：FormData受信→Claude Haiku Vision→{ok, property_name, company_name, guarantor_type}返却

主な改善点:
- 保証会社名と物件名をテキスト入力で渡せる（OCR不要）
- 独立系の説明: 「審査基準緩く、審査通過する可能性十分に御座います！！」
- 誘導（申込/内覧）は任意（報告のみで送れる）
- 画像がある場合は画像を先に送る（doc_image_url経由）
- 日本トラストが「不明」→「独立系」に正しく分類

---

## 部署概要

スモラのLINE営業AIシステム。お客様メッセージに対して文案を生成し、使うたびに自己学習して品質を永久に高め続ける。

---

## チーム体制（三位一体）

| 分身 | 役割 |
|-----|------|
| #L-AI 竹内AI分身 | ビジョン・判断・☆の基準定義 |
| #L-SZ 鈴木AI分身 | 実装・運用・即実行 |
| #L-SM スモ山分身 | 部署全体統括・抜け漏れ防止 |

---

## ⚠️ システム全体アーキテクチャ（必読）

```
LINEメッセージ受信
  → Next.js /api/line-webhook（Vercel）
      → Supabase に保存

管理画面「文案生成」ボタン
  → Next.js /api/generate-reply（Vercel）
      → phrase_dictionary + ai_reply_examples + ai_reply_knowledge を注入
      → Claude Haiku で返信案生成

AIX ボタン（物件オススメ・内覧へ・申込へ・見積書）
  → AixModal.tsx → Cloudflare Worker /api/aix/action
      → phrase_dictionary から専用カテゴリ15件を取得（priority DESC）
      → Claude Sonnet 4.6 で生成（Vision対応）

⚠️ Cloudflare Worker 内の Webhook・generateReply・classifyIntentWithAI は
   Next.js 移行済みのデッドコード。触らなくてよい。
```

---

## 管轄ファイル

| ファイル | 役割 | 場所 |
|---------|------|------|
| `app/api/generate-reply/route.ts` | 文案生成（管理画面ボタン）・Claude Haiku | Next.js |
| `app/api/save-reply-example/route.ts` | 例の保存 + Claude深層分析 | Next.js |
| `app/api/line-webhook/route.ts` | LINEメッセージ受信・Supabase保存 | Next.js |
| `app/components/AixModal.tsx` | AIXボタンUI・Worker呼び出し | Next.js |
| `sumora-ai-core/workers/index.js` | AIXアクション実行・Claude Sonnet呼び出し | Cloudflare Worker |

---

## AIX ボタン詳細（Cloudflare Worker）

### Worker URL
`https://sumora-line-ai.takeuchi-homeys.workers.dev`

### 各ボタンの仕組み

| ボタン | phrase_dictionary カテゴリ | モデル | 入力 |
|--------|--------------------------|-------|------|
| 🏠 物件オススメ | `property_recommendation`（15件） | Claude Sonnet 4.6（Vision） | 条件スクショ＋物件資料の2枚 |
| 💰 見積書送る | なし | Claude Sonnet 4.6（Vision） | 見積書画像 |
| 🔍 内覧へ！ | `viewing_invite`（15件） | Claude Sonnet 4.6 | 候補日時（任意） |
| ✋ 申込へ！ | `application_push`（15件） | Claude Sonnet 4.6 | 補足情報（任意） |

### 必要な環境変数（Cloudflare Worker Secrets）
```
ANTHROPIC_API_KEY   ← AIXボタン生成用（要登録）
OPENAI_API_KEY      ← Webhook自動返信用（デッドコードだが残存）
SUPABASE_URL
SUPABASE_ANON_KEY
LINE_CHANNEL_ACCESS_TOKEN
LINE_CHANNEL_SECRET
```

### ANTHROPIC_API_KEY の登録方法
```powershell
cd "c:\Users\竹内 悠馬\sumora-ai-core\workers"
npx wrangler secret put ANTHROPIC_API_KEY
# → プロンプトが出るのでキーを貼り付けてEnter
```

---

## 管轄DBテーブル

| テーブル | 役割 |
|---------|------|
| `ai_reply_examples` | 実際に送った返信の蓄積（☆・AI使用フラグ付き） |
| `ai_reply_knowledge` | Claudeが抽出したパターン・口調・フレーズ・原則 |
| `phrase_dictionary` | カテゴリ別フレーズ辞書（AIX・generate-reply 両方で使用） |

---

## phrase_dictionary 管理状況

| 日付 | 件数 | 作業内容 |
|------|------|---------|
| 2026-05-25 | 438件 | 初期状態 |
| 2026-05-25 | 380件 | Round1: 不要フレーズ削除 |
| 2026-05-25 | 346件 | Round2: AI感・重複・硬すぎる文を削除 |
| 2026-05-25 | 318件 | Round3: 長すぎる文を短縮・削除 |
| 2026-05-25 | 300件 | Round4: 重複クラスター解消・ボトルネック除去・ハードコード修正 |

### Round4 削除内訳（18件）
- 敷金礼金0 重複（id:116・328 削除、100 残存）
- スーパーコンビニ 重複（id:326 削除、299 残存）
- インターネット無料 重複（id:48・193 削除、329 残存）
- 特にオススメ 重複（id:291 削除、292 残存）
- "ので"で終わる断片文（id:252 削除）
- 間取り説明 重複（id:295 削除）
- property_search_start 重複4件（id:211・101・140・141）
- viewing_invite 重複6件（id:195・375・12・25・402・403）

### Round4 修正内訳（6件）
- id:40 「1件」のハードコード除去
- id:166 「1台」のハードコード除去
- id:311・323 "〜となっております" 二重表現を短縮
- id:515 回りくどい説明を短縮
- id:226 「1件目に」を除去

---

## 学習ループ（永久機関）

```
送信 ─────────────────────────────────────────┐
  ↓（自動・毎回）                               │
ai_reply_examples に保存                       │
  ↓（☆ or 手動インポート）                     │
Claude Haiku が深層分析                        │
  ↓                                           │
ai_reply_knowledge に蓄積                      │
  ↓（次回のgenerate-reply）                    │
knowledge + examples をプロンプトに注入         │
  ↓                                           │
より良い文案 ── スタッフが送信 ─────────────────┘
                      ↑
               永久に回り続ける
```

---

## conversation_state 一覧

| state | 意味 |
|-------|------|
| first_reply | 初回返信 |
| condition_hearing | 条件ヒアリング中 |
| property_search | 物件探し中 |
| property_recommendation | 物件提案 |
| viewing | 内覧 |
| estimate_request | 見積もり依頼 |
| availability_check | 空き確認 |
| application | 申込 |
| screening | 審査 |
| contract | 契約 |
| closed_won | 成約済み |

---

## 📐 表記ルール（絶対ルール）

| ルール | 詳細 | 根拠 |
|--------|------|------|
| **号室の先頭0は省略** | 0806号室 → 806号室、0102号室 → 102号室 | 日本の賃貸物件の号室は0から始まらない。資料の印刷フォーマット上0が付くだけで、表記上は不要 |

実装済み対応（2026-06-20）:
- `app/api/aix/action/route.ts` のプロンプトに「号室番号は先頭の0を省略すること」と例示を追加
- 生成後の後処理で `/\b0+(\d+)号室/g` → `$1号室` の正規表現で強制除去

---

## SYSTEM_PROMPT 管理（#L-PR）

### 現行バージョン（2026-05-25）

generate-reply/route.ts と Worker index.js の両方に同一のSYSTEM_PROMPTが存在する。
スモラLINE営業AI。丁寧・親しみやすい・営業感強くない。
詳細な説明ルール（具体的な築年・帖数・徒歩分）、内覧誘導・申込誘導の文例含む。

→ 詳細: `app/api/generate-reply/route.ts` の `SYSTEM_PROMPT` 定数

---

## ナレッジ現状（#L-KN 管理）

| 日付 | ai_reply_examples | ai_reply_knowledge | 備考 |
|------|------------------|-------------------|------|
| 2026-05-24 | 0件 | 0件 | テーブル作成直後・インポート待ち |
| 2026-05-25 | 10件 | 94件 | NAOさんとのやりとり9ペアをインポート・Claude深層分析完了 |

---

## KPI履歴（#L-QC 管理）

| 日付 | ai_use_rate | star_rate | edit_rate | 備考 |
|------|------------|-----------|-----------|------|
| 2026-05-24 | 未測定 | 未測定 | 未測定 | データ蓄積待ち |

---

## インポート履歴（#L-IMP 管理）

| 日付 | インポート件数 | state 内訳 | 備考 |
|------|-------------|----------|------|
| 2026-05-25 | 9件 | first_reply×1 / condition_hearing×1 / property_recommendation×3 / viewing×4 | NAOさんとのやりとり。Supabase直接POST + Claude分析 |

---

## templates テーブル管理（AIXテンプレート）

### 「物件送る【AIX】」カテゴリ整備（2026-07-02）

実スタッフLINEメッセージ（ピックアップ報告A〜I）から10テンプレートを新規作成しSupabase `templates` に登録。
既存「1件のみ【申込訴求】」はエッジケースのため sort_order=10（末尾）へ移動。

| sort | ラベル | 使う場面 |
|------|-------|---------|
| 0 | 【基本】ピックアップ完了 | 最頻。物件送付時の標準報告 |
| 1 | 【条件明示】ピックアップ完了 | ヒアリング済み条件を復唱して送るとき |
| 2 | 【見積書同封】ピックアップ完了 | 物件＋最大割引見積書を一緒に送るとき |
| 3 | 【条件に近い】完全一致なし | 完全一致がなく近い条件で送るとき |
| 4 | 【ピックアップ予告】本日中にお送り | すぐ送れず後で送ると約束するとき |
| 5 | 【間取り幅広げた】ピックアップ完了 | 希望間取りが少なく近い間取りも加えたとき |
| 6 | 【ペット可リスト】物件名リスト送付 | ペット可物件を物件名箇条書きで送るとき |
| 7 | 【全件案内可能】全部ご案内できる | 送った物件が全て内覧可能と伝えるとき |
| 8 | 【現状全部】引き続き新着出たら連絡 | 現状出し切り・新着待ちに切り替えるとき |
| 9 | 【過去気に入り＋新規】両方お送り | 過去気に入り物件の状況＋新規を併送するとき |
| 10 | 1件のみ【申込訴求】（既存） | 条件に合う部屋が1件のみ・申込訴求 |

全テンプレートに構成①②③（structure jsonb）付き。プレースホルダーは「アカウント名さん」「〇〇駅周辺全域」「〇LDK」「〇部屋」等で統一。

---

## 「管理会社に確認した」専用フロー（2026-07-02）

page.tsx のピッカー3ボタンが `check_pattern` をAIXモーダルへ直接引き継ぐ方式に変更。
モーダル内の「空室あり/なし/代替」選択が不要になり、テキスト入力のみで生成可能。

| ピッカー | check_pattern | 入力例 | 生成フォーマット |
|---------|--------------|--------|----------------|
| 退去予定日について | `vacate_date` | 退去予定日：7月31日退去確定 | 退去日報告＋内覧解禁日（退去日の翌日）＋内覧誘導 |
| 入居日について | `mgmt_move_in` | 入居可能日：8月上旬〜 | 入居可能時期報告（即入居可対応） |
| 初期費用について | `mgmt_initial_cost` | 初期費用：礼金なし・敷金1ヶ月 | 費用報告＋費用が安い場合は訴求文 |

- AixModal: `initialCheckPattern` prop 追加。mgmt系パターン時は専用UI（パターンリスト非表示・テキスト入力必須）
- route.ts: `MGMT_PATTERNS` で固定フォーマット生成（物件名は会話履歴から特定・号室先頭0除去済み）
- 既存の `move_in_date`（画像OCR）とは別パターン。混同注意

---

## 申込へ！（application_push）改善（2026-07-04・B2）

監査で application_push の使用が0件（最重要クロージング段階で未使用）だったため改善。

- **原因（UX摩擦）**: ①提案バナー「開く」経由だとモード未選択で開き、申込誘導/確定＋申込パターンの2タップが必要 ②申込パターンにデフォルト選択がなく生成ボタンが無効のまま
- **UX修正**: `page.tsx openAixWithParams` が application_push 時に「申込誘導」モードをプリセット / `AixModal` の申込パターンを「シンプル申込」デフォルト選択に（生成まで0タップ）
- **プロンプト改善**（`app/api/aix/action/route.ts`）: simple/hold_view に【申込の流れ・不安解消（任意・最大1行）】を追加（申込経験者判定→説明省略 / 初回＋不安ありのみ LINE完結・審査通過までキャンセル無料・最短2週間入居 のいずれか1行）。scheduled テンプレにも不安時のみキャンセル無料1行追加の例外ルール
- **SMORA_COMMON_RULES 強化**（`line-reply-prompts.ts`）: 申込後の流れ4ステップ・最短2週間入居・審査通過前キャンセル無料を【不動産ドメイン知識】に追加（AIX全アクションに注入される）
- 備考: `page.tsx` の `triggerAixOneTap` は未使用のデッドコード（呼び出し箇所なし）。将来ワンタップ化するならここを配線する

---

## 書類依頼（docs_request）前提知識の修正（2026-07-08）

竹内悠馬の指摘により `app/api/aix/action/route.ts` の docs_request プロンプトを修正。

- 本人確認書類は「運転免許証」or「マイナンバーカード」の2択のみ（「等」禁止・表裏2枚必須）
- **保険証は申込時に不要**（保証会社・管理会社から請求された場合のみ）→ 依頼リスト・判断手順・フォールバック・例文から全て除去、【絶対禁止】に追加
- 参考知識として「個人事業主＝国保／正社員＝社保」を追記（書類判断には使わない）

---

## 保留・引き継ぎ事項

- [ ] **ANTHROPIC_API_KEY を Cloudflare Worker に登録する**（AIXボタンが動かない）
  ```powershell
  cd "c:\Users\竹内 悠馬\sumora-ai-core\workers"
  npx wrangler secret put ANTHROPIC_API_KEY
  ```
- [ ] 過去のLINEやりとりをインポートする（竹内悠馬が貼り付け予定）
- [ ] インポート後にKPI初回測定を実施（#L-QC）
- [ ] ai_use_rate が安定したらプロンプト改善サイクルを開始（#L-PR）

---

## テンプレソート順を複合スコア化（2026-07-04・B4）
- **並び順**: `TemplateModal.tsx` の一覧ソートを `score = use_count*0.4 + win_rate*100*0.6` の降順に変更。スコア同点は従来どおり sort_order 昇順（現状は全テンプレ score=0 のため表示は従来と同一・手動並べ替えも有効）

---

## 持込予告（will_send_later）の業務フロー統一＋example 前提ラベル機構（2026-09-10・Fable5・あみ事例）

### 事例
あみ（スモラ・物件提案中）。13:24 スタッフ「新着でオススメできるお部屋出次第お送りさせていただきます」（ピックアップ宣言・未実行）→ 15:32 顧客「こちらも気になる物件見つけたら送らせて頂きます！」→ 15:42 AI が「ごゆっくりご相談頂けますと幸いです／また出てきましたら随時ピックアップしてお送りします」を返した。
竹内指摘: **顧客は「相談」と一言も言っていない。顧客が物件を送ってきたら「募集状況の確認＋最大限割引した初期費用の御見積書」を返すのが業務フロー。**

### 根本原因（3つ）
1. `ANY_WILL_SEND` / `PS_WILL_SEND` の example が **rさんの「顧客が相談すると言った」場面の実文**で、前提ラベルが無いため LLM が丸写しした（NG 出力は example とほぼ一字一句同じ）
2. 業務フローの核（募集状況確認＋最大限割引の御見積書）が **`ES_WILL_SEND` の mustInclude にしか無かった**。PS/ANY は「随時ピックアップ」しか要求せず、(B)「我々に送って」場面の語彙が (A)「顧客が送る」場面に混入していた
3. `STAFF_PICKUP_DECL_RE` が「オススメできるお部屋…お送りします」「出次第お送り」に一致せず staff=other → `ANY_WILL_SEND` に落ちていた

### 実装（新コード）
- `reply-context.ts`
  - `CUST_WILL_SEND_RE` を一人称の授受表現のみに限定。`CUST_ASKS_US_TO_SEND_RE`（(B)依頼形）に一致する行は will_send_later から除外
  - `CUST_SEND_PERMISSION_RE`／`classifyWillSendObject()`（property/condition/document/unknown）／`CUST_WILL_SEND_SELF_PRED()` を新設。`PairContext.sendObject` を追加（**分岐軸は state ではなく sendObject**）
  - 業務フロー共有定数: `WILL_SEND_RECEIVE_CHECK_RE` / `WILL_SEND_ESTIMATE_FORECAST_RE` / `WILL_SEND_CONDITION_SEARCH_RE` / `WILL_SEND_ACCEPT_RE` / `isPropertyForecast()`
  - `PairMustInclude` に `when` / `severity` / `fix` を追加。`PairRule` に `examplePremise` / `exampleRequires` / `exampleFallback` を追加
  - **`PD_WILL_SEND` 新設**（pickup_declared × will_send_later＝あみのセル）。ES/PS/ANY_WILL_SEND を統一（example から「ご相談」「随時ピックアップ」を全削除）
  - `STAFF_PICKUP_DECL_RE` 拡張（「オススメできるお部屋…お送りします」「出次第お送り／ご連絡」）
  - `resolveCloser`: 持込予告はセル指定の closer を尊重（deliverableAttached より先。「最大限割引した御見積書」は予告であって添付ではない）
  - §10 `CUSTOMER_ANCHORED_VOCAB` / `checkGoyukkuriMirror()` / `hasGoyukkuriMirrorVerb()` / `buildVocabAnchorNote()`
- `final-check.ts`: `runVocabAnchorChecks()`（`UNANCHORED_VOCAB` / `VOCAB_MIRROR_MISMATCH`）、`PAIR_ELEMENT_MISSING` を `when`/`severity`/`fix` 対応、E5 フォールバックに持込予告免除、`VOCAB_MIRROR_MISMATCH` を block 維持リストへ
- `estimate-context.ts`: `customer_will_send_property` トリガー新設（**予告と実行でゲートの解禁条件を分ける**）。予告形1文のみ解禁・見積本体は従来どおり AIX 専用
- `route.ts`: estimate 入力に予告フラグ、`buildVocabAnchorNote()` を往復文脈ブロック直後に注入
- `line-reply-prompts.ts` `TIMING_FEWSHOT`: 持込予告の ◎/✗ 例3件を追加

### 黄金ルール（追加）
- **example には必ず「成立前提」を添える**。前提が今回成立しないなら実例文を渡さず「骨格のみ・文はそのまま使わない」に切り替える。修正ループの suggestion に example を使わない（NG 文の再注入経路）
- **禁止語を足す時は必ず正しい代替をリテラルで同時に渡す**（禁止だけだと同義語に逃げる。ご検討を抑制→ご相談が出た）
- **「ごゆっくり」の後続語は顧客の動詞の鏡写し**（検討／確認／相談／覧）。顧客がどれも言っていなければ「ごゆっくり」自体を書かない
- **「顧客が送る」(A) と「我々に送って」(B) は別場面**。regex レベルで分離する（語彙統計も分けないと汚染される）

### あみ 15:42 の期待返信（修正後）
```
はい😊！！
気になるお部屋ございましたらいつでもお送りください！！
お送り頂きました物件の募集状況確認させて頂き、最大限割引しました初期費用の御見積書とあわせてご連絡させて頂きます！！
```

### 回帰テスト
`app/lib/__tests__/pair-example.test.ts`（21件）。実行 `npx tsx app/lib/__tests__/pair-example.test.ts`。
既存 `greeting`(19) / `action-ledger`(23) / `stance`(17) も全 PASS・`npx tsc --noEmit` エラー0。

### 引き継ぎ
- [ ] `PD_WILL_SEND` の実運用ログ（tpo_debug の ruleId 分布）で ANY_WILL_SEND への落下が消えたか確認する
- [ ] `UNANCHORED_VOCAB` の発火率を見て、辞書に追加すべき語（「ご家族」以外の創作語）が無いか棚卸しする
- [ ] `sendObject="document"`（書類を送る予告）は現状 受領宣言のみ＝専用セル無し。頻度が出たらセル化を検討
- **DB**: `templates.win_rate NUMERIC DEFAULT 0` を追加（本番適用済み・migrate-schema にも追記済み）
- **同期**: 週次cron `calc-aix-attribution` が集計後に aix_action_attribution 全期間を template_id 単位で集約し `templates.win_rate = Σclosed_won / Σunique_conversations` を更新
- **API**: GET /api/templates が use_count / win_rate を返すようになった
- 注意: 現時点で aix_action_attribution に template_id 付き実績が無いため win_rate は全て0。実績が溜まれば自動で並びが変わる

---

## 日割家賃誤回答の根本対策＋knowledge_gap診断ループ（2026-07-11）

AIが「入居日が早いほど日割家賃は少ない」と**逆に**誤回答（正: 入居日が早いほど残日数が多く高くなる・1日入居は日割なし）。

- **知識登録**: `ai_reply_knowledge` に「日割家賃の正しい計算方法（入居日が早いほど高い）」を principle / **importance=10** / confirmed / embedding付きで登録（id: `760515b9-62bf-47bb-8149-f46da16ebcb8`）
  - ⚠️ 設計メモ: generate-reply の topPrinciples 保証バケットは importance>=9 principle を **importance降順 limit 5** しか取らない（既に9が14件・10が2件）。importance=9 だと注入されない可能性があるため 10 で登録した。バケットは conversation_state でフィルタしないため 1 行で hearing/proposing 全stateをカバーする（stateごとに重複登録すると枠を食い潰すので禁止）
- **corpus2skill `discoverBlindSpots()`**: 材料④として was_ai_modified=true の「AI案 vs 実送信文」（直近30日・12件）を追加。Opus4.8 が根本原因を診断し、`knowledge_gap`（AIが誤った事実を述べた→正しい事実を質問）/ `prompt_ambiguity`（使用条件の誤解→条件を質問）として ai_feedback_items に起票
- **ai-feedback（回答側）**: category=knowledge_gap の回答は ai_prompt_rules に加えて `ai_reply_knowledge` の principle（importance=9・質問文をembedding化）としても保存 → pgvector検索で顧客の類似質問に確実にヒット
- **TemplateModal**: 「❓AI質問」タブに knowledge_gap ラベル「知識不足（AIの誤事実）」追加
- コミット: `4a845ff`

---

## 申込フォーム検知→applying自動昇格をサーバー側に実装（2026-08-03）

**問題**: 申込・審査中(applying)への遷移経路がUI手動バナー（page.tsxの「申込に変更」ボタン）しか無く、会話を開いていないと遷移漏れ。さらにキーワードが個人フォーム専用で法人フォーム（【法人御契約】/法人名/代表者名/登記住所）は検知ゼロ。記入済みフォームの①②番号が isFormatMessage に誤ヒットし希望条件としてAI解析→proposingへ誤昇格するケースもあった。

- **新モジュール** `app/lib/application-form-detect.ts`（サーバー/クライアント共通・キーワード一元化）
  - `isApplicationFormMessage(text)`: 法人→個人の順に判定（代表者生年月日が個人側の生年月日に食われないよう法人が先）。法人=即時 /法人御契約|法人契約|法人名義/ or フィールド2つ以上、個人=即時 /入居申込書|入居申込|申込フォーム等/ or フィールド3つ以上（保証人・年収・職業も追加）
  - `hasApplyHintKeyword` / `PRE_APPLY_STATUSES`（申込前ステータス9種）もexport
- **line-webhook** `handleTextMessage`: isFormatMessage より先に申込フォーム判定→ `update status='applying'` を `.in(PRE_APPLY_STATUSES)` ガード付きで実行（冪等・closed_won/closed_lostからのダウングレード不可）。単発で閾値未満でもヒント語があれば直近8件の顧客メッセージを結合して再判定（分割送信対応）。検知時は isFormatMessage/autoParseFormat をスキップ（希望条件誤解析防止）。after() B は status をDB再読するので昇格後は ai_draft 生成も正しくスキップされる。console.logで昇格/失敗を記録
- **line-webhook** `handleImageMessageSave`: 直近スタッフメッセージが /申込書|申込用紙|ご記入|入居申込/ にヒット＋申込前ステータスなら、顧客画像受信で applying 自動昇格（画像フォーム対策ヒューリスティック: `autoPromoteApplyingOnFormImage`）
- **page.tsx**: isApplyFormDetected を共通モジュール利用に変更（法人対応）、窓を直近6→10メッセージに拡大。バナー却下キーを「会話ID+最新顧客メッセージID」に変更（フォーム再送でバナー再表示）。バナーは画像フォーム等のフォールバックとして存続
- **generate-reply** L720: 申込フォーム正規表現に法人キーワード（法人名|代表者|登記住所|法人契約|法人御契約|法人名義）追加 → 法人申込者にも身分証リクエスト注入が効くように
- **suggest-status-update/route.ts**: 呼び出し元ゼロのデッドコードと判明 → 冒頭にDEAD CODEコメント追記（削除はせず温存）
- 検証: tsc --noEmit パス。検知テスト8ケース（個人/法人/法人2フィールド/入居申込書即時/条件フォーマット非検知/雑談非検知/ヒントのみ/連帯保証人系）全て期待どおり

---

## 前向き反応（「気になります」）→ ご査収感謝＋内覧提案（2026-09-10・Fable5・Sさん事例）

### 事例
Sさん（スモラ・conversation `3890f691-bd82-4196-9fb8-46ddd5e33fc5`）。19:05 AIX 物件強推し（資料7枚＋「お手隙の際にご査収ください😊！！」）→ 20:24 顧客「ありがとうございます！ **アーバネックス気になります！**」→ 20:28 AI が「アーバネックス気になって頂きありがとうございます😊！！／かしこまりました！！」（**2行37字・行動宣言ゼロ**・block 2件を残して `revision_exhausted`）。
20:29 スタッフ実送信（正解）:
```
ご査収頂きありがとうございます😊！！
かしこまりました！！
よろしければSさんご都合よろしいお日にちにお部屋ご案内させて頂きます😌！！
```
竹内指摘: **①見てくれた事への感謝（ご査収頂きありがとうございます）②内覧もご都合よろしいお日にちにご案内させて頂く旨** を入れる。

### 根本原因（A〜E・A+B+C を同時に入れて初めて正解への道が開く）
- **A**: `CUST_POSITIVE_RE` に「気になる」が1語も無く、`KIND_RE` にも前向き語が無い → residue 13字が `statement`（＝下流に写像を持たない残余ラベル）→ customer=`other`
- **B**: `lastStaffEntry` が「±3分窓内で at 最大」だけを見ていたため、AIX 送信が自動で閉じる `line_tasks`（conf2・社内記帳）が **0.898秒差**で conf3 の AIX 実メッセージに勝ち、staff=`check_result` に誤分類
- **C**: PAIR_MATRIX は 100セル中 62セルしか解決できず `property_send × positive` も `check_result × *` も無い → `ruleId=null` → 汎用 direction の WE DO 候補が「ピックアップ・交渉・確認」で閉じており内覧提案に至る言語的経路が消える
- **D**: brain 不在（T3）。brain-sweep は `is_post_apply=true` の3行に飢餓して直近24h **processed 1 / failed 899**（「5分以内に補填」は虚偽）。正解を持つ `last_brain_meta` は generate-reply から一度も読まれていなかった
- **E**: ①direction ②final-check の suggestion ③regen の【必須要素】の3経路から同時に内覧提案が消えるため、修正ループは「回数不足」ではなく**材料不足**で枯れた（C の従属現象）

### 実装（コミット `fb728adf`）
- `reply-context.ts`
  - `SubstanceKind` に `"positive"` 追加＋`KIND_RE` に前向き語行。`has` に `|| kinds.has("positive")`（「良さそうですね」7字が実質なしに落ちるのを止める）
  - `PositiveVerdict`（`viewing_explicit` / `appraisal`）＋`resolvePositive()`。**T1 評価語は直前スタッフが資料送付系（`MATERIALS_SENT_STAFF_KINDS`）の時だけ**／T2 内見明示は無条件／T3 物件名のみは**台帳の送付済み物件名と一致した時だけ**昇格（`propertyMatchKeys()` は「アーバネックス谷町四丁目1102号室」→「アーバネックス」のブランド頭も鍵にする）
  - `CustomerResponseKind` は増やさない（10×10 の空セルを増やさない）。下位種別は `CustomerResponse.positive` フィールドで持つ
  - `classifyCustomerResponse` に `flags.ledger`。`PRIORITY` は動かさず、**T2 のみ質問より上に引き上げる限定オーバーライド**（decline/concern/condition_change には負けたまま）
  - `LEDGER_OUTBOUND_SOURCES`（aix_log / staff_text / aix_history）新設。`classifyLastStaffTurn` の⓪台帳分岐にガード
  - [X]/[Y] 分離: `VIEWING_OFFER_SOFT_RE`（条件節付き宣言形・n=443・**通常返信で可**）／`VIEWING_DATE_ASK_RE`（「御座いますでしょうか」・n=51 の96%が具体日時とセット・**AIX【内覧日調整】専用**）／`isBareViewingOffer()`／`viewingOfferLiteral(name, named, count)`
  - `GRATITUDE_FOR_REVIEW_RE`／`STAFF_MATERIALS_SENT_RE`／`resolveMaterialsContext()`（**staffSent AND customerSaw の時だけ thanksAllowed**）／`resolveNamedProperty()`
  - 新セル4つ: **`PS_POSITIVE`**（property_send × positive）／`CR_POSITIVE`／`ANY_POSITIVE`／`CR_ANY`。網羅 62→79セル（positive 列・check_result 行を完全カバー）。**`ANY_OTHER` / `ANY_ANSWER` は作らない**（other は証拠ゼロの指紋。セルを与えると mustInclude が全会話に流れ込む）
  - `PairContext` に `materials` / `namedProperty` / `customerName`。`fillPairPlaceholders` に `{positiveEvidence}` / `{namedProperty}` / `{viewingOffer}`
- `action-ledger.ts`: `LedgerTask.result` 追加／`property_check=completed` は **result 非 NULL の時だけ** `confirmation_reported`／`pickLastStaffEntry()`（①outbound か ②confidence ③実発言時刻への近さ ④at）
- `final-check.ts`: `pairFixSuggestion()`（選ばれたセルの fix リテラルを suggestion にする）を `EMPTY_CLOSER` / `WE_DO_MISSING_DET` / `GENERIC_ONLY_REPLY` に適用（`rule.example` を suggestion に使うのを廃止）。`PAIR_ELEMENT_MISSING` の fix も `fillPairPlaceholders` を通す。新コード **`VIEWING_DATE_ASK_WITHOUT_AIX`(block)** / **`VIEWING_OFFER_NAME_ECHO`(warning)**
- `route.ts`: `STATE_FALLBACK_DIRECTION.proposing` / `closingFallback` / `tpoNoteForLLM` proposing / `fallbackDirection` の4か所を **WE DO の選択肢①〜⑤（内覧提案が第1）** に統一（四者同名）。`fetchReplyModeGate` が `last_brain_meta` も返し、**conversation-scope 方針のみ**フォールバック（message-local は絶対に流用しない）。regen フィードバックは rule=null でも【WE DO の選択肢】を渡す。`revision_exhausted`＋block 残存を**自動送信のハードストップ**に（`REVISION_EXHAUSTED_AUTO_SEND`）
- `brain-core.ts`: `stampSkipped()` — status / is_post_apply / line_status の早期 return でも `brain_analyzed_at` を打刻して30分バックオフに乗せる
- `brain-sweep/route.ts`: `is_post_apply` / `line_status` フィルタ2行（NULL 行を落とさない `.or` 形式）
- `page.tsx`: `revision_exhausted && block>0` で指摘 `<details>` を既定 open ＋ 送信の二段確認

### 黄金ルール（追加）
- **分類体系を増やす時は必ず「出口」を定義する**。下流のどの列に落ちるかが無いラベル（statement）は、検出できない故障を作る
- **台帳の「直前スタッフ発言」は時刻順で選ばない**。①顧客に送られた証拠か ②confidence の順。`line_tasks` は本文カラムを持たず完了通知先も社内グループ＝100% 社内の記帳
- **同じ日本語でも AIX 専用文型と通常返信可の文型は regex レベルで分離する**。全面禁止にすると正解への道が消える
- **「文を足せ」型の検査が許される3条件**: ①セルの mustInclude として確定 ②成約データの実文型リテラルを渡す ③**リテラル内の全ての名詞・数値・日付が verdict 由来**（汎用名詞のみなら常に可）。SENT_IGNORED が越えていたのは②③であって「追加」という行為ではなかった
- **「後段が拾う」前提は cron ログの実測成功率（n≥100）を確認するまで置かない**。同時に、後段に依存しない一次証拠だけで正解に到達できる経路を必ず用意する（PS_POSITIVE は brain の値を1つも参照しない）
- **内覧のご案内提案では物件名を復唱しない**（内覧は物件非依存）。復唱するのは見積作成・募集状況確認・内覧開始日確認・申込（物件依存）の時だけ

### 回帰テスト
`app/lib/__tests__/positive-viewing.test.ts`（16件・T-01〜T-16）。実行 `npx tsx app/lib/__tests__/positive-viewing.test.ts`。
既存 `brain-scope`(24) / `pair-example`(21) / `greeting`(19) / `action-ledger`(23) / `stance`(17) も全 PASS・`npx tsc --noEmit` エラー0。
※ `action-ledger.test.ts #2` の期待値を更新（miku 10:40 の `classifyLastStaffTurn.source` は `ledger` → `regex`。台帳の直前エントリが line_task＝社内記帳なので⓪で確定させない仕様変更の反映。kind は `pickup_declared` のまま）

### 引き継ぎ
- [ ] デプロイ後1時間、`cron_run_logs` の brain-sweep `result_json` を監視して `processed>0` を確認する（飢餓解除の検証）
- [ ] `MAX_SWEEP_PER_RUN=3`（5分×3＝36件/h）は直近24hの顧客メッセージ122件に対して余裕が薄い。**飢餓解除後に1週間実測してから**見直す（先に上げない）
- [ ] tpo_debug の `ruleId` 分布で `PS_POSITIVE` / `ANY_POSITIVE` の発火率と `ruleId=null` 率（改修前 7/24=29%）を確認
- [ ] Phase 2（未実装・要オーナー承認）: T3 で生成され `revision_exhausted` かつ block≥1、その後 brain が分析を終えた会話に限り1回だけ再生成する（`generate-pending-drafts` の救済条件を narrow に拡張・`ai_draft_check.regen_after_brain` フラグで1会話1回）
- [ ] `revision_exhausted && block>0` のドラフトを `ai_reply_examples` の自動取り込みから外す（壊れたドラフトを正解プールに混ぜない）— 今回は未実装


---

## reply_modeゲート実装（2026-08-14）
brain-core（Haiku）が `conversations.suggested_aix_meta.reply_mode="aix"` と判定した会話は、AI自動ドラフト生成をブロックしスタッフにLINEグループ通知する。
- **ゲート場所**: `generate-reply/route.ts` 内・2チェックポイント方式（webhookは受信毎にmetaをnullワイプ→brain再分析するため、webhook側ゲートは構造的に発火しない）
  - チェックポイントA: リクエスト受理直後（meta既存ケースをAPIコストゼロで中止）
  - チェックポイントB: メイン生成（Sonnet）呼び出し直前（Step1分析45秒の間にbrain再分析3〜10秒が完了しmeta再投入済み — 本命）
- **オプトインフラグ** `enforceReplyModeGate: true`: 自動経路3つ（generate-draft-bg-async / cron generate-pending-drafts / generate-draft-bg）のみ送信。UI手動生成・テンプレ最適化は非送信で従来どおり
- **発火時の挙動**: `ai_draft="[AIX誘導中]"`（既存sentinel再利用・UI対応済み）+ `draft_pending_at=null`（cron永久再試行停止）を `.is("ai_draft", null)` アトミッククレームで保存（通知重複防止兼用）→ `/api/notify-group` でスタッフ通知「{顧客名}さん AIXで対応して / 推奨アクション / 理由」→ メタ行 `{ok:false, reason:"aix_required", aix:{action,note}}` をHTTP 200で返す（呼び出し元は失敗カウントせずスキップ）
- **フォールバック**: meta=null（未分析・brain分析がStep1より遅延/失敗）は従来どおり生成（fail-open）
- **新カラムなし** → migrate-schema更新不要
- 動作確認: `update conversations set suggested_aix_meta = jsonb_set(coalesce(suggested_aix_meta,'{}'), '{reply_mode}', '"aix"') where id = '<テスト会話>'` → bg-async起動 → `ai_draft='[AIX誘導中]'` とグループ通知を確認

## 最終チェック（前頭前野モデル・3重チェック）実装（2026-08-14）
AI返信の送信前チェックを人間の脳の誤り検出機構でモデル化。Haiku 3パス並列（各2.5s abort・structured outputs保証JSON）。
- **共有lib**: `app/lib/final-check.ts` — `runFinalCheck()` / `runAutoRevision()` / `sha1()`
  - Pass1 前頭前野=rule_check（ai_prompt_rules照合＋AIX境界線）/ Pass2 前帯状回=anomaly_scan（金額・空室結果・物件名等の出所検証）/ Pass3 バグ探し思考=context_check（質問取りこぼし・段階ミスマッチ・二重宣言・時刻妥当性）
  - **メタ認知ガード**: severityはコード側の決定的マップが裁く（AIX_BOUNDARY_* と FABRICATED_AMOUNT/AVAILABILITY のみblock）。evidence（本文引用）なし指摘は破棄、evidenceが本文に実在しないblockはwarningに降格。全pass fail-open
- **生成時**（`generate-reply/route.ts` 両ブランチ合流後・enqueue前に一括実行）: フルチェック＋warningのみなら自動修正1回（Haiku 4s）。`<<<FINAL_CHECK:{json}>>>` トレーラーで返し `conversations.ai_draft_check`(jsonb) にも保存（別UPDATE・fail-open）。レスポンスは元々全文バッファ型なので+1.5〜2.5sは構造無害
- **送信時**（`page.tsx executeSend()`）: `sha1(textToSend)` と `checked_text_hash` を照合 — 一致（未編集・大多数）は**0msで通過**、不一致（スタッフ編集＝従来全ゲートを素通りしていた唯一の穴）のみ `POST /api/check-reply`（maxDuration=10・requireInternalAuth・ルール60sキャッシュ・自動修正なし）を2.8sタイムアウトで呼ぶ。block→送信確認モーダルに🔴指摘を出しスタッフ確認後のみ送信。warning/タイムアウトは絶対にブロックしない
- **UI**: 品質バッジが3パス完了＋指摘ゼロで「✅ 3重チェック済み」に格上げ。指摘は🔴/🟡折りたたみリスト（blockあり時は自動展開）。事前生成ドラフト選択時はDBの ai_draft_check をハイドレート
- **新カラム**: `conversations.ai_draft_check JSONB`（migrate-schema 追記済み・**デプロイ後に migrate-schema 実行が必要**。未実行でも全経路 fail-open で従来動作）
- コスト ~$0.01/返信（Haiku 3呼び出し）。モデル: claude-haiku-4-5（thinkingなし・temperature 0）

---

## final-check 生成層vs検査層の矛盾一掃（2026-08-29）
Fable5分析で発見された「正当な文を削除・破壊するルール」を全て修正。優先度: ①全損経路の封鎖 → ②毎回発火する矛盾の除去 → ③誤検知系。

### final-check.ts
- **CONFIRM_PROMISE_RE自己矛盾の封鎖（最重大）**: SONNET_REVISION_STATICのAIX境界置き換え句「確認して(改めて)ご連絡いたします」がCONFIRM_PROMISE_REに自らマッチし修正が必ず破棄→revision_exhausted→ai_draft null全損の経路があった。置き換え句を「改めてご連絡いたします」に統一し、TIME_INVALID_HONIJITSUのsuggestionも「明日一番にご連絡させて頂きます」（「ご確認し」を除去）に変更
- **決定的TIME_INVALID_HONIJITSU**: severity を `ctx.isAutoSend ? "block" : "warning"` に（LLM版TIME_INVALIDと対称化。スタッフ確認経路で不要なblock修正ループを止めた）
- **rule_check**: 冒頭お礼禁止語彙に「頂き/いただき入り（ご連絡頂きありがとうございます）は初回必須挨拶のため対象外」例外を追記。例外2の引用文を「オススメできる物件をピックアップ」に更新しRULE_VIOLATIONも除外対象に追加
- **anomaly_scan**: 会社標準案内ホワイトリスト追加（審査3日〜10日・最短2週間入居・審査通過までキャンセル料無料・審査落ち費用なし・保証会社費用は総賃料50%前後の一般論）→FABRICATED誤blockで正しい定型回答が削除されるのを防止
- **assignSeverity**: isEarlyConversation格下げ対象に FABRICATED_PROPERTY を追加（初回の物件名表記ゆれ誤block防止）
- **context_check**: FILLER_GREETINGを「条件変更・ピックアップ依頼直後のみNG」に限定（生成層は長文・2回目以降で「お世話になっております」必須のため。旧: 無条件NG＝絵文字矛盾と同型の生成層vs検査層矛盾）。出力例13を条件変更文脈に修正+問題なし例13b追加。DOUBLE_DECLARATIONにTikTok二重お礼（ご連絡お礼+動画お礼）の例外追加。WE_DO_MISSING例外の「パターンZ/F3/Y」参照を自己完結の条件記述に置換
- **SONNET_REVISION_STATIC**: 「させていただきます過剰使用を避ける」指示を撤回→「行動宣言文（WE DO文体）は削除・受け身化しない」に変更（WE DO文体破壊とrecheck棄却空振りの原因だった）

### line-reply-prompts.ts
- **INITIAL_COST_EXPLANATION**: 「スモラは」→「弊社は」（BANNED_WORDS_DETERMINISTICの「スモラ」に必ずヒットし初期費用説明が毎回block→破壊されていた）。✨2回→1回（決定的dedup発火も解消）
- **受け身表現「ご条件に合った/合う」の一掃**: 必須パターン・例文の約25箇所を能動表現（「オススメできるお部屋」「〇〇さんご希望の管理費込み〇万以内」等）に置換。物件スクショ時必須ピックアップ宣言・F4のWE DO継続宣言・TikTok例・hearing/proposing例文等。禁止ルール文中の引用（L103/L792/L967/L1257/L1390）はそのまま

### generate-reply/route.ts
- **センシティブ案件（sensitiveGateNote付き）**: runFinalCheck（チェックのみ）に変更。接地修正・フィードバック再生成をスキップ（手動確認前提の草稿に最大90秒+再生成は無駄＋謝罪ニュアンスをrevisionが壊すリスク）
- **テンプレ最適化モード**: 決定的禁止語彙スキャン追加（「スモラ」→「弊社」決定的置換、名称未設定/**/少々お待ちくださいは警告ログ）。従来はfinal-check完全バイパスで無防備だった
- **regen込み総予算**: loop2のbudgetを `min(60s, max(20s, 150s - 経過))` に（最悪2〜3分の膨張を防止）

### DB
- ai_reply_knowledge 25d65b92（confirmed・importance10）: 「ご条件に合うお部屋ピックアップ」→「オススメできるお部屋ピックアップ」にUPDATE済み
- ⚠️ 未対応: 同様の受け身表現を含む知識行が他に約20件ある（45554d85/bb8e736c/db6e678a/cfc13e4c/2cc3cc10/b08cc20f等、importance8-10）。うちe9567579・b1308271は受け身表現を「OK」と教える内容で打ち合わせ合意と真っ向矛盾 → 次セッションで棚卸し・is_current=false化を検討

検証: npx tsc --noEmit パス


---

## TPO判定 7ラベル体系・gratitudeActionHint・conditionDetail（2026-09-08 Fable5監査）
`generate-reply/route.ts` の TPO ブロック（`// ── TPO共通ヘルパ（2026-09-08 誤発動対策 / 監査パッチ）──` 以降）を全面改修。生成（tpoNoteForLLM）・チェック（final-check）・few-shot（line-reply-prompts【📍 TPO別返し方】）の三者で**同名ラベル**を使う。

### 7場面ラベル（tpoNoteForLLM 先頭語 = prompts ■場面【…】 = final-check 正規表現）
| ラベル | フラグ | 開口語 | 字数 | final-check |
|---|---|---|---|---|
| 条件提示 | `isConditionPresented` | かしこまりました！！ | 100〜180 | CONDITION_OPENING |
| 内覧キャンセル | `isViewingCancel` | かしこまりました！！ | 50〜100 | WAIT_TPO / CONDITION_OPENING |
| ネガ文脈（顧客自身の断り） | `negativeDetail.kind="withdrawal"` | かしこまりました！！ | 50〜110 | WAIT_TPO / CONDITION_OPENING |
| ネガ文脈（否決・募集終了報告への了承） | `negativeDetail.kind="staff_report"` | はい！！ | 50〜110 | WAIT_TPO |
| 一時保留 | `isTemporaryLeaveMsg` | はい😊！！ | 30〜60 | WAIT_TPO / GRATITUDE_OPENING |
| 検討中フォロー | `isThinkingMsg`（＋brain follow_up） | はい😊！！ | 70〜120 | WAIT_TPO / GRATITUDE_OPENING |
| 強推し直後の了承 | `isPostStrongRecommendation` | はい😊！！ | 50〜110 | WAIT_TPO / GRATITUDE_OPENING |
| 感謝返し | `isGratitudeReplyTPO` | はい😊！！ | 40〜130 | WAIT_TPO / GRATITUDE_OPENING |

### 主要構造
- **モジュールスコープ共通ヘルパ**（EMOJI_RE 直後）: `stripDecoration` / `coreLength`（絵文字除去後 code point）/ `IMPLICIT_QUESTION_RE`（?なし疑問）/ `IMPLICIT_REQUEST_RE` / `SOFT_DECLINE_RE` / `INFO_PROVIDE_RE` / `GRATITUDE_POS_RE` / `CLOSER_ONLY_RE` / `ACK_TOPIC_EXCL_RE` / `TPO_NEUTRAL_ACK_RE`。`isShortAckMsg`（buildGenerationMessages）と `isGratitudeReplyTPO` が同一集合を共有。**export しない**（Route export 型エラー）
- **TPO_HARD_REQUEST_RE（話題語）/ TPO_SOFT_REQUEST_RE（文型）分離**。isThinkingMsg は SOFT を `TPO_THINK_TIME_REQUEST_RE`（考えさせてください等）で免除。「相談してから決めたい」は HARD の「決めたい」と衝突するため `msgForReq` で先に除去
- **conditionDetail**: `{presented, areas[], rent, hasRequest, changeRequest, reason}`。reason ∈ form / area+rent / existing_property_ref / request_over_condition / no_rent / no_area / empty。`isConditionChangeRequest`（片方のみ＋条件語）は待ち系TPOの誤発動保護専用で方向性は強制しない。`conditionDirection` に areas/rent をリテラル埋め込み
- **negativeDetail**: 断り表現（WITHDRAWAL_SRC）を TPO_REQUEST_RE より**先に**評価し、断り句を除去した `rest` に除外を当てる。スタッフ側走査は「短い了承のみ・72h以内・代替提案なし・結果報告形」に限定。AIX履歴 `最新:property_check_result...結果:unavailable` は決定論で確定。brain `customer_intent=negative` は `engagement_stance=wait` との併用でのみ補助証拠
- **isPostStrongRecommendation**: `/最新:([^\s→]+)/` でラベル抽出（旧 split は「（新→旧順）」ヘッダーの→で割れて恒久 false だった）。`property_recommendation` のみ対象、`property_check_result(結果:available)` は対象外。直近スタッフ1通が `isAix` or 推薦語を含むこと
- **gratitudeActionHint**: 直前スタッフ発言から決定論で1アクション選択（ピックアップ約束→出来次第お送り / ご査収→お手隙＋私の方でも / 確認・交渉中→確認出来次第 / 見積→気になる点 / 内覧→現地でお待ち）。LLM に選ばせない
- **anyPartRestNeutral**: 待ち系（一時保留/検討中）は「1通該当＋残りは TPO_NEUTRAL_ACK_RE」で成立。純感謝のみ everyPart
- **tpo_debug** に `conditionReason` / `isConditionChangeRequest` / `negativeKind` / `isViewingCancel` 追加（A-2）。1週間後に `ai_draft_check->'tpo_debug'` を集計し reason / kind 分布を確認、FPが出たら語彙を**削る**（足さない）

### 回帰テスト
`scratchpad/tpo_regression.mjs`（route.ts からブロックを抽出→ts.transpileModule→100ケース固定）。TPO改修時は必ず実行。テストは route.ts のマーカーコメント（`// ── TPO判定 共通ヘルパ（2026-09-08 監査）` / `// ── TPO共通ヘルパ（2026-09-08 誤発動対策 / 監査パッチ）──` / `const effectiveKeyTopics`）に依存するので、コメントを変えたらテストも直す

### 優先度B（未対応）
- brain-fetch-spec.ts の `lastCustomerMsgAt` null で無条件 T1 → T2 扱いへ
- FRESHNESS_TOLERANCE_MS=5秒連投問題
- `TPO_SOFT_REQUEST_RE` の `できます` を `できます(?:か|でしょ|よね|[?？])` に絞る（「確認できます次第」FN）
- 「10万円台なら厳しいです。梅田で」の否定上限を条件提示から除外
- tpo_debug を reply_logs 側にも複製し is_edited と突合


---

## 優先度S G10/G26/G7/G6/G30 文脈判定統合（2026-09-08 Fable5 実装）

3つの共有モジュールを新設し、生成（route.ts）・検査（final-check.ts）・brain（brain-core.ts）・後処理（validate-reply.ts）が同じ判定オブジェクトを参照する「verdict 1回計算 → 三層同一」型に揃えた。新 TPO を足す時はこの型に従う（route: verdict 計算 → finalCheckCtx / detCtx / postDetCtx の **3か所** に同じ値 → check-reply 経路は ctx から再計算）。

### 四者同名 対応表

| ギャップ | 共有定義 | 生成側（route.ts） | 検査側（final-check.ts） | その他 |
|---|---|---|---|---|
| G10 離脱誤判定 | `app/lib/move-out-context.ts`（`classifyMoveOutSubject` / `moveOutEvidenceText` / `MOVE_OUT_PATTERN` / `CURRENT_HOME_MOVEOUT_CLAUSE_RE`） | `moveOutSubject`（tpoLatestStaffText 直後）→ WITHDRAWAL_SRC 対象名詞必須化＋二重ガード／`isGratitudeReplyTPO` 除外／方向性「入居時期情報」／`detectPropertyStatus` の haystack を evidence 化／`SOFT_DECLINE_RE` の裸「決まりました」廃止 | ctx.moveOutSubject → `FAREWELL_ON_MOVEOUT_INFO`（block）、E6 VIEWING_BEFORE_VACANCY の履歴を `moveOutEvidenceText` 経由に | brain-core.ts 3か所 `moveOutEvidenceFromMsgs`／prompts L220・L369・L1414 に「現住居の退去は除く」 |
| G26 創作約束 | `app/lib/confirmation-context.ts`（`resolveConfirmationContext` / `applyAixTiming` / `stripUnbackedConfirmPromise` / `CONFIRM_PROMISE_SENTENCE_RE`） | `confirmCtx`（route）→ `buildGenerationMessages` 内で `applyAixTiming` → `managementNote` を verdict でゲート＋`confirmationGateNote` 新設／`gratitudeActionHint` 対象付き／bridge から「すぐに」「確認しご連絡（対象なし）」除去／`buildAixTimingNote` の締めを AIX 種別分岐／`confirmCtxFinal` = applyAixTiming(confirmCtx, aixTimingForMeta) を ctx に | V5/V6 を verdict 基準に置換（`CONFIRM_NO_OBJECT` warning→**block**、`CONFIRM_OBJECT_UNSTATED` 新設）／WE_DO・PROMISE_ECHO 判定から根拠無し確認文を除外／修正ループ guard `CONFIRM_PROMISE_RE` を共有定数に | replyHint（property_check タスク）も対象付きに |
| G7 主語逆転 | aix-taxonomy `AIX_ACTION_REPLY_DIRECTION.viewing_invite.weDo` を単一真実源 | `viewingIntentShortReplyNote` 例文／viewing_invite bridge を weDo に／NG_PHRASE_NOTE ⑧ 3動詞パラダイム＋⑯-2 | `BANNED_WORDS_DETERMINISTIC` に「全文脈で誤りの形」のみ追加（お伝え／ご内覧させて頂け／撮影お願い／撮影後すぐに 等。「ご都合よろしいお日にちにご案内」は V3 に残す） | prompts VOCAB_SEMANTICS ■C-2（ご案内＝スタッフ／内覧＝顧客／撮影＝スタッフ／都合＝顧客）・D-④・禁止列挙・few-shot 3場面追加／validate-reply 内覧候補日時 replacement を条件節＋疑問形に |
| G6 断言禁止 | `validate-reply.ts ASSERTION_BAN_RULES`（DISCLOSURE / VACANCY / MOVEIN_DATE / SCREENING） | `aixVacancyDone` を finalCheckCtx に（validateAndClean と同値）／propertyFactGateNote に告知事項・審査を追記 | `runAssertionBanChecks`（block 固定・免除は aixVacancyDone／スタッフ直近3件の完了形報告／AIX 結果フロー＋staffSourceText の3経路のみ。顧客発言は根拠にしない）／`assignSeverity` block 維持 | validateAndClean の旧「確認結果断言」を ASSERTION_BAN_RULES 由来に置換（staffConfirmedRe 免除）／prompts VOCAB_SEMANTICS ■F＋自己チェック(6) |
| G30 宛名・挨拶 | `app/lib/greeting.ts`（`resolveGreeting` / `enforceOpening` / `buildFirstGreeting`）＋`validate-reply.ts PLACEHOLDER_NAME_CORE_RE` | `greetingDecision`（alreadyGreetedToday 直後）→ `greetingNote` リテラル埋め込み（3候補選択を廃止・「夜分遅く禁止」撤廃）／初回強制置換ブロックを `enforceOpening` に統合（非初回も waited / late_apology / 夜間は enforce）／`customerName = normalizeCustomerName()` 単一経路 | ⑦ `OPENING_GREETING_MISMATCH` / `GREETING_WAITED_MISUSE` / `OPENING_GREETING_UNEXPECTED`／`NAME_PLACEHOLDER` 派生形 block＋ctx.customerName 空扱い／GREETING_BLOCK_RE・BOILERPLATE_RE に決定論挨拶を追加 | page.tsx `\|\| "名無し"` → `""`／prompts SMORA_QUICK_PATTERNS 冒頭ルール・確認後に戻る冒頭・VOCAB_SEMANTICS ■G |

### 挨拶の決定論（greeting.ts）
first > late_apology（tpo「進捗催促対応」）> waited（最終スタッフ発言より後の最古顧客 msg から ≥3h）> none（当日挨拶済み）> standard。夜間接頭辞「夜遅くに失礼します！！」は JST 22:00〜04:59 かつ直前スタッフ発言 60 分以上前のみ。`createdAt` 欠落時は waited=null → standard に倒れる。AIX 自動返信も staff 扱いで待ち時間リセット（意図どおり）。

### 監査
`conversations.ai_draft_check.tpo_debug` に `moveOutSubject` / `confirmCtx{allowed,source,object}` / `greeting{kind,reason}` を追加。発動率調査は同カラムから取れる。

### 回帰テスト
`scratchpad/g_all_test.ts`（58ケース: G10 主語14／G26 verdict 10／G30 挨拶13／G6 正負12／final-check 決定論 9）。実行はプロジェクト直下にコピーして `npx tsx`（import を `./app/lib/` に置換）。`g10.mjs`・`g6_test.js` も既存。

### 残存リスク（実装後に監査）
- G26: allowed=true だが本文に対象語が無い `CONFIRM_OBJECT_UNSTATED` が手動時 warning で多発する場合 → `CONFIRM_OBJECT_RE` にラベル語を追加（ラベル語は追加済み）
- G6: 免除経路②はスタッフ直近3件のみ。4件以上前の確認結果を復唱すると block → 実運用で発生したら window を 5 に拡張
- G30: `ai_prompt_rules` に「夜分遅く禁止」「お待たせ致しました禁止」の同旨行が残っていれば必須側が勝てず再発する（実装時に確認・下記参照）
- G13（条件提示誤判定）への引き継ぎ: `PROPOSED_PROPERTY_REF_RE`（move-out-context.ts）に `[①-⑩]` が入っているので「提案物件への言及」判定に再利用できる

検証: `npx tsc --noEmit` パス／回帰 58/58 パス


---

## 往復文脈（Turn-Pair）＋実質判定（Substance）による返信骨格の再建（2026-09-09 Fable5）

**実害**: あみ（内覧打診→「新生児と2階どうかな」）・みく（見積送付→「検討します＋気になる物件を明日以降送ります」）が「はい😊！！…かしこまりました！！」の中身ゼロ返信で「✅そのまま送信OK」。
**根本原因**: ①待ち系TPOは1つも発動せず、生成文を作っていたのは `AIX_ACTION_REPLY_DIRECTION[effectiveAction]`（内覧誘導禁止／オススメ1件）と骨格指示ゼロの4文字ラベル「物件送付後」。brain の正しい reply_direction は action に負けて捨てられていた ②`customerMessage.split("\n")` が1通内改行を「2通」に分割し分割相槌骨格を誘導 ③final-check は検出していたが page.tsx `autoOk` が checkResult を見ず、brain action ありで指摘リスト非表示。修正ループも「文を足す」修正を長さ上限・evidence残存で棄却していた。

### 新モジュール `app/lib/reply-context.ts`（四者同名の単一真実源・他 lib を import しない）
| 関数/定数 | 役割 |
|---|---|
| `MSG_SEP` / `splitMessageUnits` | 複数通結合の専用区切り（`\n⁣\n`）。page.tsx / bg-async / bg が結合＋`customerMessages` 配列も送る。1通内改行は分割しない |
| `analyzeSubstance` → `SubstanceVerdict` | 定型（PURE_ACK_SENT_RE）と待ち句（WAIT_PHRASE_RE）を剥がした残余に KIND_RE（concern/question/request/condition/schedule/decision/decline/info/answer）を当てる。`has` / `isAckOnly` / `concerns[]`（CONCERN_RULES 12種: strongRe 単独 or topicRe＋CONCERN_HEDGE_RE。各 `replyRe`（対応語）と `fix`（条件変換リテラル）付き） |
| `mergeBrainEvidence` | fresh brain（customer_questions / condition_change_type / repeated_concern / customer_concern）を補助証拠として合流 |
| `classifyLastStaffTurn` | 直前スタッフ発話 → viewing_invite / property_send / estimate_send / question_to_customer / confirmation_promise / condition_ask / check_result / apply_push / other。優先: aix_usage_logs（±3分）> 本文regex > brain last_aix_history |
| `classifyCustomerResponse` | 顧客返答 → decline > condition_change > question > concern > will_send_later > thinking > positive > answer > ack_only > other（行単位で最強行。対象語付きの迷いは concern、「また連絡します」は thinking） |
| `PAIR_MATRIX` / `resolveTurnPair` | staff×customer セル（VI_CONCERN / VI_POSITIVE / VI_THINKING / ES_WILL_SEND / ES_THINKING / ES_CONCERN / ES_POSITIVE / PS_CONCERN / PS_THINKING / PS_WILL_SEND / PS_QUESTION / PS_CONDITION_CHANGE / QC_ANSWER / CP_ACK / ANY_DECLINE / ANY_QUESTION / ANY_CONCERN / ANY_WILL_SEND）。各セルに tpoLabel / direction / mustInclude(detect) / mustNot / example / precedence（override_wait＝待ち系TPO・AIX action より先／after_wait＝AIX action より先） |
| `buildPairDirection` / `buildTurnPairNote` | effectiveReplyDirection 用の決定論リテラル／dynamicBlock【🔁 往復文脈】ブロック |

### route.ts の変更点
- `substance` / `lastStaffTurn` / `customerResponse` / `pairContext` を1回だけ計算 → TPOゲート・effectiveReplyDirection・effectiveKeyTopics（mustInclude）・activeAvoidTopics（mustNot 和集合・必須要素と衝突する avoid は除外）・tpoNoteForLLM（`rule.tpoLabel（往復: summary。字数）`）・turnPairNote・finalCheckCtx/detCtx/postDetCtx・tpo_debug が同一オブジェクト
- **待ち系TPOゲート**: `isGratitudeReplyTPO` / `isThinkingMsg` / `isPostStrongRecommendation` は `substance.has` なら false、`isTemporaryLeaveMsg` は schedule のみ許容。`isDecorOnlyMsg` に `[スタンプ]` sentinel
- `tpoMsgParts` / `customerMsgBlock` は通単位（旧 `split("\n")` 廃止）。`anyPartRestNeutral` は stripDecoration 後に中立判定
- 「物件送付後」4文字ラベル → 骨格付き「物件送付後の了承（…）」。hesitancy / latent_intent 指示文から「好条件一言・申込促し」「不安を汲み取る一文」を除去
- tpo_debug に `substance` / `turnPair` / `effectiveReplyDirection` / `brainReplyDirection` / `finalCheckCodes` / `revisionOutcome` / `draftHead` 追加（トレーラーと ai_draft_check 両方）

### final-check.ts の新チェック（`runSkeletonChecks`・runDeterministicChecks 末尾）
| コード | 条件 | severity |
|---|---|---|
| REPLY_SKELETON_MISSING | 実質ありなのに回答文（ANSWER_RE）も行動宣言（ACTION_DECL_RE / RECEIVE_DECL_RE）も無い | has かつ 非一時保留/強推し → block、他 warning |
| CONCERN_UNADDRESSED | 懸念 `replyRe` が「回答文 or 行動宣言文」に無い（共感文のオウム返しは不可） | block |
| EMPTY_CLOSER | 最終行（定型締めを除く）が「かしこまりました／承知しました」等で行動宣言なし | block |
| PAIR_ELEMENT_MISSING | セルの mustInclude 欠落 | override_wait → block、after_wait → warning |
| SPLIT_ACK_REPLY | 「はい😊！！」開始＋「かしこまりました！！」終了＋残量<40字 | block |
| FEELING_TEMPLATE | 「お気持ち…わかります」／「ごゆっくりご検討ください」（命令形）／懸念への「はい😊！！」開始 | warning |
- WE_DO_MISSING_DET / GENERIC_ONLY_REPLY の免除は `sub.isAckOnly` と「待ち系TPO ∧ !has」のみ。`sub.has` or override_wait なら block
- 修正ループ: `SKELETON_CODES` を含む修正は maxLen=max(2倍,400)、evidence残存プリフィルタから除外。SONNET_REVISION_STATIC に骨格系修正ルール、buildSonnetRevisionPrompt に [PAIR_CONTEXT][SUBSTANCE]
- page.tsx: `autoOk` が `parsedCheck.ok !== false && block なし` を見る。バッジ「⚠️ 要修正（N件）」「△ 確認推奨（N件）」。brain action ありでも指摘リスト表示

### DB
- `ai_reply_examples.reply_context_snapshot JSONB`（＋index 2本）: 送信時点の tpo_debug を page.tsx → save-reply-example `tpoDebug` で保存。migrate-schema 追記済み・**本番適用済み（2026-09-09・insert_reply_ctx.mjs で exec_sql 実行）**
- 集計: `SELECT reply_context_snapshot->'turnPair'->>'ruleId', COUNT(*), AVG(was_ai_modified::int) FROM ai_reply_examples WHERE reply_context_snapshot IS NOT NULL GROUP BY 1`
- system_design_thinking に設計知見5件 INSERT 済み

### 回帰テスト
`scratchpad/reply_ctx_test.ts`（17ケース×substance/staff/customer/rule＋PAIR_MATRIX 自己整合＋final-check 骨格 block 正負。151 assert）。実行はプロジェクト直下にコピーして import を `./app/lib/` に置換 → `npx tsx`。

### 判断メモ・引き継ぎ
- 「1度確認してまた改めて連絡します」（B-14）は **thinking → ES_THINKING**（設計書の ES_WILL_SEND ではない）。正解返信（愛乃さん）に「募集状況確認・見積書」が無く ES_WILL_SEND の mustInclude で block されるため。`will_send_later` は「物件を送る」予告（送/共有 語）に限定
- PS_QUESTION の第2要素は「〜させて頂き、〜がオススメです」の提案形も可（成約実例が DECL_TAIL 単独で不合格だった）
- [ ] デプロイ後: あみ・みくの会話で再生成し `ai_draft_check.tpo_debug.turnPair.ruleId` が `VI_CONCERN` / `ES_WILL_SEND`、`finalCheckCodes` に block なし、`draftHead` が「かしこまりました！！」で終わらないことを REST で確認
- [ ] 2週間後: `reply_context_snapshot` で ruleId 別編集率を集計。FEELING_TEMPLATE（お気持ち…わかります）の編集率が warning 平均より高ければ BANNED_WORDS_DETERMINISTIC に昇格。PAIR_ELEMENT_MISSING（override_wait=block）の FP が出たら detect を**緩める**（mustInclude を足さない）
- [ ] staffContextNote は turnPairNote と併存させたまま（設計書は turnPairNote 時に省略）。プロンプト長が問題になれば `${turnPairNote && !isFollowUp ? "" : staffContextNote}` に

---

## 返信の「姿勢」体系化 — ヘッジゲート・締めポリシー・姿勢ギャップ検査（2026-09-09 Fable5・みく事例）
**実害**: みく（イエヤス・条件フォーム受信）のAI締め「35㎡以上は少し難しい可能性もございますので、条件を1つ変えた場合のご提案もあわせて〜」をスタッフが削除し「みくさんがご満足頂くお部屋が見つかるまでお部屋探し全力でサポートさせて頂きます😌！！何卒よろしくお願い致します！！」に差替。
**根本原因**: ①route.ts latent_intent 注入文『代替案（条件を変えた再ピックアップ宣言）で応える』＋ brain が顧客⑧の自己ヘッジ「難しいと思うので条件を変えた場合に…」を winning_pattern/closing_strategy に昇格 → 無加工注入 ②conditionDirection が3行目を「ピックアップ出来次第…何卒」に固定し「全力でサポート」を**禁止語**にしていた（正解の伴走締めを構造的に出せず、LLM が穴をヘッジ文で埋めた） ③REAL_ESTATE_RULES「条件を絞るほど希少。どれか1つ緩めると広がると伝え優先順位を聞くのが正解」が常時注入 ④PAIR_MATRIX に condition_ask×condition_change セルが無く rule=null ⑤final-check にヘッジ・締め種別・復唱率の検査ゼロ。

### 姿勢モデル（「見つかるまで伴走する頼れる担当者」）
①主導権（可否は言い切る・日程は提案形で顧客に返す）②具体（顧客の語のまま復唱）③伴走（具体宣言→伴走締めの順。宣言の代わりにしない）④誠実（探す前に難しさを語らない。探した後の過去形結果報告のみ）⑤温度（😊😌2個・！！3回以内・受け身語で終えない）⑥急かさない ⑦何卒は「お願いの入口」のみ。VOCAB_SEMANTICS「■ 0. 姿勢ガイド」・PHASE_COMMON_FORMAT 締め行・buildStanceNote【🧭 姿勢】が同文。

### 四者同名（reply-context.ts が単一真実源。grep キー: `resolveHedgeAllowance` / `resolveCloser` / `computeStanceFlags`）
| 関数/定数 | 役割 | 参照箇所 |
|---|---|---|
| `resolveHedgeAllowance` → `HedgeVerdict` | 探索済み証拠（aix_usage_logs 顧客最新以降の property_send 系 > AIX物件送付文生成中 > 直前スタッフ本文の過去形結果報告（非条件変更時） > last_aix_history）＞ 顧客の疑問形質問（FEAS_TOPIC＋INTERROGATIVE_END・「あれば教えて」の条件付き依頼は除外）＞ forbid_preemptive。customerSelfHedge / customerStatedRelax も返す | route.ts hedge（pairContext より先・`resolveTurnPair(..., {searched})`）／latent_intent・winning_pattern・closing_strategy・customer_questions の `stripPreemptiveRelax`／budgetInventoryNote 発火ゲート／final-check `resolveReplyContext().hedge`／tpo_debug.hedge |
| `resolveCloser` → `CloserVerdict`（`CloserKind` = commit_until_found / receive_check / open_door / wait_softly / none） | 優先: 断り＞成果物添付（DELIVERABLE_RE）＞日程確定＞検討中＞後日送付＞質問回答＞セル closer＞具体宣言あり節目（condition_change/concern/condition_ask/初回）→commit。nanisotsu = rule.nanisotsu ?? (初回 or condition_ask or 顧客への依頼)、直前スタッフが何卒済みなら false | route.ts closerVerdict（`predictCloserSignals` で生成前予測）→ conditionDirection 3〜4行目リテラル／buildStanceNote 締め行／final-check runCloserChecks／tpo_debug.closer |
| `PAIR_MATRIX.closer / nanisotsu / hedgeAllowed` | 全セルに締め既定を追記。新セル **CA_CONDITION**（condition_ask×condition_change・みく正解 example・commit＋何卒）／**ANY_CONDITION_CHANGE**（*×condition_change・瑞希 example・commit）／**PS_CONDITION_CHANGE_SEARCHED**（旧 PS_CONDITION_CHANGE の結果報告 example・hedgeAllowed・receive_check）。PS_CONDITION_CHANGE は宣言型 example に差替。PS_THINKING / PS_WILL_SEND / CP_ACK / ANY_WILL_SEND の example から何卒を削除 | resolveTurnPair は searched で hedgeAllowed セルを選ぶ |
| `classifyCustomerResponse` ②' | 条件の宣言形（CUST_CONDITION_STATEMENT_RE: 2LDK／7万以内／「家賃…で探」等）を flag/brain 無し経路でも condition_change に寄せる（decline/question/concern/positive/schedule/decision 同居時は付けない）。final-check `resolveReplyContext` は `isConditionFormMessage` で isConditionPresented を再現 | check-reply 経路の CA_CONDITION / PS_CONDITION_CHANGE 到達に必須 |
| `computeStanceFlags` / `computeStanceLite` | closer_kind / closer_expected / hedge_kind / echo_ratio / schedule_commitment / fact_deferred / excuse_flags / emoji_count / exclaim_count / char_len | route.ts tpo_debug.stance_draft（pair 依存）／save-reply-example `stance_sent_lite`（pair 非依存の軽量版。was_ai_modified=false は draft をコピー） |
| `extractEchoTokens` / `evalConditionEcho` / `FORM_LABEL_RE` | 顧客条件トークン（数字・間取り・設備・エリア）を FORM_LABEL_RE 除去後に抽出。FORM_LABEL_RE の定義は reply-context.ts に移動し line-reply-prompts.ts は再 export | buildStanceNote「📌 条件トークン」／CONDITION_ECHO_MISSING |
| `KNOWN_FACT_ANSWERS` / `resolveAnswerability` | 即答してよい既知事実4件（写真のみ契約可・大阪府域対応・カード払い・2番手申込可）。ASSERTION_BAN 対象（告知・空室・入居日・審査）は含めない | buildStanceNote「✅ 即答」／FACT_DEFERRED_ANSWER |
| `classifyScheduleCommitment` / `STAFF_ASSERT_SCHEDULE_RE` | customer_fixed / customer_asking / staff_proposing / none | buildStanceNote「🗓 日程は提案形」／SCHEDULE_ASSERT_UNCONFIRMED |
| `detectExcusePhrases` | widen_excuse / reassurance_no_basis / urgency / consider_push / humble_wait | 5コード |

### final-check.ts 新コード（`runHedgeChecks` / `runCloserChecks` / `runStanceChecks`・runDeterministicChecks ⑪）
| コード | 条件 | severity |
|---|---|---|
| PREEMPTIVE_HEDGE | PRE_PICKUP_HEDGE_RE（難しい可能性／少ない状況になり／条件を1つ変えた場合／優先順位をお聞かせ）が forbid 時、または allow_after_search で当該節が過去形でない | block |
| CONDITION_RELAX_UNASKED | RELAX_PROPOSAL_RE（条件を変えた場合・代替案・優先順位）。免除: 探索後の過去形／顧客の疑問形質問／顧客が緩和条件を明言 | block |
| FABRICATED_SEARCH_REPORT | SEARCH_REPORT_RE（少ない状況でした／募集ございませんでした）が allow_after_search 以外 | block |
| HEDGE_WITHOUT_SEARCH_DECL | allow_on_customer_ask で傾向回答に探索宣言（SEARCH_DECL_RE）が無い | block |
| SELF_HEDGE_ECHO | 顧客の自己ヘッジに同意（難しいと思います／おっしゃる通り） | warning |
| GENERIC_ONLY_REPLY（限定） | `usedCommit && !hasConcreteDeclaration`（具体宣言なしの全力サポート＝あやさん型）に限定。それ以外は WE_DO_MISSING_DET。感謝の「ございます！」を説明文に数えない | block |
| CLOSER_MISSING | closer=commit_until_found なのに COMMIT_CLOSER_RE 無し（SKELETON_CODES＝文を足す修正） | warning |
| COMMIT_AFTER_DELIVERABLE | 成果物添付（🌟・号室・見積書・ピックアップしました）に全力サポート | warning |
| NANISOTSU_MISPLACED | 何卒があるのに verdict.nanisotsu=false（条件変更・事務往復・日程・質問回答・成果物） | warning |
| PASSIVE_CLOSER | commit / receive が期待される場面で「いつでもお気軽に／ごゆっくり」締め | warning |
| RESULT_EXCUSE | 顧客主導の条件変更＋成果物に「少ない状況でしたので広げました」 | warning |
| CONDITION_ECHO_MISSING | 条件トークン≥2 で復唱率<50%（SKELETON_CODES） | 復唱0 → block、他 warning |
| SCHEDULE_ASSERT_UNCONFIRMED | 顧客が日時未確定（customer_asking / staff_proposing）で「〜で何卒」「ご案内させて頂きます」の確定形・「如何でしょうか」無し | warning（isAutoSend → block） |
| FACT_DEFERRED_ANSWER | 既知事実の質問に「確認させて頂きます」で逃げる | warning |
| WIDEN_EXCUSE_REDUNDANT / REASSURANCE_NO_BASIS / URGENCY_NO_INTENT / CONSIDER_PUSH / HUMBLE_WAIT | detectExcusePhrases | warning（URGENCY は isAutoSend → block） |
- route.ts DET_CODES_RE・final-check DIFF_RECHECK_CODES・inferDiffIssuePass に全コード追加済み（後処理後 recheck で置換される）
- FinalCheckContext に `hedge` / `closerVerdict` 追加。route.ts の finalCheckCtx / detCtx / postDetCtx 3か所に同一オブジェクト

### プロンプト（line-reply-prompts.ts）
- PHASE_COMMON_FORMAT: 締め行（resolveCloser と同名）＋先回りヘッジ禁止行を追加
- VOCAB_SEMANTICS 冒頭に「■ 0. 姿勢ガイド」①〜⑦
- TIMING_FEWSHOT 末尾に締め・姿勢の正例4（みく／瑞希／うの結果報告／慶次依頼）・NG例4（先回りヘッジ／あやさん型／事務往復の何卒／日程決め打ち）
- 【予算・条件指定の在庫質問】は「疑問形の直接質問のみ」に限定＋探索宣言必須。「▼ 予算と条件のトレードオフ質問」に条件付き依頼の除外。REAL_ESTATE_RULES「条件を絞るほど〜優先順位を聞くのが正解」→ (a)疑問形質問 (b)探索後の結果報告 のみ可に置換
- route.ts: conditionDirection 禁止語から「全力でサポート」を削除し3〜4行目を closerVerdict リテラルに／inlineConditionsFallback・conditionChangeShapeNote NG例・newConditionRequestNote ⑥・conditionChangeShapeNote ⑤ にヘッジ禁止を追記／budgetInventoryNote を hedge.customerAsked にゲート

### DB
- 新カラム不要（reply_context_snapshot JSONB に hedge / closer / stance_draft / stance_sent_lite）。migrate-schema に `idx_are_ctx_closer` 追記
- 監視 SQL: `SELECT reply_context_snapshot->'stance_draft'->>'closer_kind' AS draft_closer, reply_context_snapshot->'stance_sent_lite'->>'closer_kind' AS sent_closer, reply_context_snapshot->'turnPair'->>'ruleId' AS rule, COUNT(*), AVG(was_ai_modified::int) FROM ai_reply_examples WHERE reply_context_snapshot ? 'stance_draft' AND created_at >= now() - interval '14 days' GROUP BY 1,2,3 ORDER BY 4 DESC`

### 回帰テスト
`app/lib/__tests__/stance.test.ts`（17件・vitest 不要の自己完結ハーネス）。実行: `npx tsx app/lib/__tests__/stance.test.ts`

### 判断メモ・引き継ぎ
- 「全力でサポート」は具体宣言の**代わり**（あやさん型）は GENERIC_ONLY_REPLY block、具体宣言の**後**（みく型）は必須（CLOSER_MISSING）。両者は `hasConcreteDeclaration`（CONCRETE_DECL_RE）で区別
- 「何卒」は文脈依存: 初回・条件受領（condition_ask への回答）・書類依頼のみ付ける。進行中の条件変更（瑞希）・事務往復・日程・成果物・質問回答には付けない（warning 止まり）
- みくの復唱率は「12月／10分以内／20万以内／35㎡」を落とすと 4/8=0.5 でギリギリ。期待返信は 35㎡以上 も復唱する形
- [ ] 2週間後: NANISOTSU_MISPLACED / CLOSER_MISSING / PASSIVE_CLOSER の発火率と編集率を stance_draft→stance_sent_lite 遷移行列で確認し、編集率が高いものを block に昇格。FP が出たら detect を緩める
- [ ] promiseEchoNote（短い了承）の「締め1文」が何卒を生むと NANISOTSU_MISPLACED warning が出る。発火が多ければ promiseEchoNote の締めを「約束復唱で終える」に明文化


---

## 2026-09-09 行動台帳（Action Ledger）— 「我々が何をしたか」を生成・検査・ブレイン・学習に届ける（Fable5 みく事例）

### 事例と根本原因
- みく 10:40 スタッフ「…ピックアップして**お送りさせて頂きます**」（宣言のみ・物件0件）→ 11:45 顧客「大阪の市内付近で（京都・尼崎はNG）」→ AI 11:46「大阪市内に絞って**再度**ピックアップ…」（NG）／実送信 11:48「大阪市内に絞らせて頂き、〔条件復唱〕でピックアップさせて頂きます！！ピックアップ出来次第お送りさせて頂きます！！何卒」
- 生成源: `classifyLastStaffTurn` が未来形宣言を `other` に落とし `ANY_CONDITION_CHANGE` の「再ピックアップ宣言」direction が LLM に渡った。検査側 suggestion（旧 L1032/L1046「再度ピックアップしてお送り」）と DOUBLE_DECLARATION→修正ループが「再度」を挿入する直接機序
- 構造欠陥: 「宣言（promised）」と「実行（done）」を区別する構造が無く、送付実績は `countSentProperties`（🌟 regex・見積本文の🌟割引を誤カウント）だけだった

### 行動台帳の構造（`app/lib/action-ledger.ts`）
- `buildActionLedger({recentAixRows, messages, lineTasks, lastAixHistory, lastCustomerAt})` → `{entries, facts, summary}`
- entries: `kind`（pickup_declared / properties_sent / estimate_declared / estimate_sent / viewing_invited / meeting_place_sent / question_asked / confirmation_promised / confirmation_reported / condition_asked / application_guided / followup_sent / media_sent）× `status`（promised / done）× `source` × `confidence`。promised→done は `fulfilledBy` でリンク。done 直後の顧客反応 `customerReactionAfter`
- 証拠ソース優先順: **aix_usage_logs(3) > line_tasks・brain last_aix_history(2) > スタッフ本文 regex(1)**。AIX 行 ±3分（or line_message_id 一致）のスタッフ本文には regex を当てない（見積 AIX 本文の🌟・[画像]を物件送付に数えない）
- facts: propertiesSentCount / propertiesSentNames / propertiesSentSinceCustomerLatest / estimateSent / pickupPromisedUnfulfilled / confirmationPromisedUnfulfilled / viewingInvited / applicationGuided / lastStaffEntry / recentDone(72h) / redoAllowed
- 依存方向: action-ledger → reply-context（runtime）。reply-context は `import type` のみ。共有 STAFF_* regex は reply-context が定義・export

### 四者同名の接続
- 生成（route.ts）: `ledger` を1回構築 → `buildLedgerNote`【📒 我々の行動台帳】（往復文脈の直前）／`buildLastStaffAnnotation`（staffContextNote 注記）／`classifyLastStaffTurn({ledger})`／`resolveHedgeAllowance({ledger})`／`resolveTurnPair({ledger})`（`{redo}` `{ledger}` `{sentNames}` プレースホルダ）／`resolveCloser({ledger})`／生成直後 `applyLedgerAutoFix`（決定論・Sonnet 不使用）
- 往復セル: `StaffTurnKind` に `pickup_declared` 追加。新セル **PD_CONDITION_CHANGE**（example=みく 11:48 実送信）／**PD_ACK**／**PD_QUESTION**。ANY_CONDITION_CHANGE は `exampleBySent`（none/sent）で出し分け。PS_CONDITION_CHANGE は `{sentNames}` を並行選択肢に
- 検査（final-check.ts）: `runLedgerChecks` — **DONE_PRESUPPOSED_WITHOUT_EVIDENCE**（block: 再度／改めて／追加で／他の／こちらの／ご提案した ＋ 対象。warning: 再度空室確認／〇〇も含め／継続語）・**UNSENT_CLAIM**（お送りした〇〇・by_object）・**PROMISE_ECHO_MISMATCH**（宣言未履行で完了形・warning）。※ SENT_IGNORED（送付済み×条件変更で既送付への言及を強制）は同日廃止 — 成約データにない「選択肢として残しつつ」等の創作文を誘発したため（竹内指摘）。**台帳に無い文は足させない**。免除 4 種: evidence / deliverable_reply / customer_ref / customer_asks_more。`ledgerStrict`（generate-reply=block、check-reply=warning）
- 修正ループ: block が LEDGER_FIX_CODES だけなら `applyLedgerAutoFix` で決定論置換（Sonnet 不呼出）。混在時は `decorateFixInstruction` で台帳根拠を添え、Sonnet 修正プロンプトに `[ACTION_LEDGER]` 注入。DOUBLE_DECLARATION は「約束未履行 × 条件変更」で決定論フィルタ
- suggestion の「再度」は `redoWord(ledger)` で出し分け（検査側 suggestion が禁止語の供給源にならない）
- 学習: `tpo_debug.ledger`（summary / facts / entries / regexSentCount）→ page.tsx → save-reply-example → `reply_context_snapshot`。brain-core: `suggested_aix_meta.action_ledger` ＋ プロンプト【行動台帳（確定事実）】。新カラム不要（JSONB）

### モード（ロールバック）
- `ACTION_LEDGER_MODE` = shadow（計算＋`[ledger-diff]` ログのみ）／**inject（既定）**／enforce（sentPropertiesCount・aixDone.propertySend を台帳に統一）
- check-reply は台帳（aix_usage_logs + line_tasks）で sentPropertiesCount を算出（countSentProperties は @deprecated → enforce 確認後に削除）

### 回帰テスト
- `npx tsx app/lib/__tests__/action-ledger.test.ts`（23件）＋ `stance.test.ts`（17件）全 PASS

### 週次 SQL
```sql
SELECT count(*) FILTER (WHERE (reply_context_snapshot->'ledger'->'facts'->>'redoAllowed')='false' AND sent_reply ~ '再度|改めて') AS redo_without_evidence,
       count(*) FILTER (WHERE (reply_context_snapshot->'ledger'->'facts'->>'pickupPromisedUnfulfilled')='true' AND sent_reply ~ '出来次第') AS promise_echo_ok,
       count(*) FILTER (WHERE (reply_context_snapshot->'ledger'->>'regexSentCount')::int <> (reply_context_snapshot->'ledger'->'facts'->>'propertiesSentCount')::int) AS regex_vs_ledger_diff
FROM ai_reply_examples WHERE sent_at > now() - interval '7 days';
```

### 引き継ぎ
- [ ] 2日後: `[ledger-diff]` の差分が「見積本文／[画像]／地図」に限られることを確認 → `ACTION_LEDGER_MODE=enforce`（sentPropertiesCount・aixDone 統一）→ countSentProperties 削除
- [ ] Phase3: extract-property-info L154（estimate_sheet 由来画像を sent_properties に入れない）・page.tsx property_send 押下時に property_names 全量投入
- [ ] pickupPromiseAckNote は従来通り短い了承限定。条件変更・質問時の約束情報は【📒 行動台帳】＋ PD_* セルで届く（二重注入なし）
- [ ] 顧客の「大阪の市内付近でお願い」「〇〇はNGで」を condition_change に寄せる regex（CUST_CONDITION_STATEMENT_RE / KIND_RE condition）を追加済み。誤発火があれば `市内|付近|NG` を絞る

---

## 2026-09-09 G32 「お待たせ致しました」全廃と冒頭二層（挨拶行＋開口語）の意味ベース確定（Fable5 じゅにあ事例・竹内方針）

### 事例と根本原因
- じゅにあ 11:13 スタッフ送信 → 11:45 顧客「よろしくお願いします🙇」（了承のみ）→ 15:36「我孫子駅から天王寺駅までの間で探して頂いてもいいですか？」＋15:37 条件 → AI 16:16「じゅにあさん**お待たせ致しました**！！…」（NG）／実送信 16:17「**かしこまりました😊！！** 我孫子駅から…探させて頂きます！！」
- 直接原因: G30/G31 の `resolveGreeting` が「時間（3h）」と「成果物有無」で `kind=waited` を決めていた。11:45 の了承のみメッセージが待ち起点になり 4.5h ≥ 3h → waited → `enforceOpening` が無条件前置 → final-check ⑦ が正解の「かしこまりました」を MISMATCH 扱い（生成・後処理・検査の三者で誤りを増幅）
- 構造欠陥: 「お待たせ致しました（結果報告）」と「かしこまりました（引き受け）」が排他的な意味カテゴリであることがコードのどこにも表現されておらず、時間軸と意味軸を1つの分岐に混ぜていた。自動返信へ移行すると「返信を待たせた」前提自体が消える

### 冒頭語セマンティクス（正解 1,355 件・2026-05-25〜09-09）
| 冒頭 | 件数 | 意味 | 使う条件 | G32 |
|---|---|---|---|---|
| 挨拶なし（本題・目的語付き受領礼・物件名・名前行のみ） | 412 (30%) | 会話連続中／受領礼／結果直入 | 当日挨拶済み、または「〇〇お送り頂きありがとうございます」「🌟物件名」で開始 | 維持 |
| かしこまりました | 311 (23%) | 依頼・条件・断り・日程の**引き受け** | customerKind ∈ {condition_change, decline} または依頼形の question／行動要求を含む了承 | 維持・時間に無関係 |
| お世話になっております | 222 (16%) | 名前付きの**再開の挨拶行** | 当日その顧客に未送信 かつ 初回でない | 維持（時刻ベース） |
| はい | 194 (14%) | 了承・お礼・感想・自己宣言の**受け止め** | ack_only／positive／thinking／will_send_later で行動要求なし | 維持 |
| はじめまして | 127 (9%) | 真の初回 | isFirstEverReply | 維持 |
| お待たせ致しました | 13 (1.0%) | 約束した結果を持ってきた | — | **廃止（禁止語）** |
| 承知しました | 4 | — | — | かしこまりました に正規化 |
- 二層は **お世話に→かしこまりました 54／→はい 9 のみ**。「お待たせ→開口語」0、「はじめまして→開口語」0。AI お待たせ→スタッフ修正 4 件の置換先は お世話に／名前行／かしこまりました／催促謝罪。逆方向 0 件

### 新ロジック（`app/lib/greeting.ts`・四者同名: buildGreetingNote／enforceOpening／final-check ⑦／toGreetingLite）
- `GreetingKind` = first | late_apology | standard | none（**waited 廃止**）。挨拶行は接触の事実だけ: 初回→はじめまして／`isProgressPushMessage`（了承のみは催促に数えない）→ご連絡遅くなり／当日挨拶済み→なし／それ以外→〇〇さんお世話になっております。夜間接頭辞は従来どおり
- `resolveOpener`: 開口語は `classifyCustomerResponse.kind` × `substance.kinds`（asksAction）だけで決める。decline/condition_change/依頼形 question→kashikomari、ack_only/positive/thinking/will_send_later（行動要求なし）→hai、情報質問・answer・concern・deliverable→none。`openerAllowed` 内の LLM 出力は尊重、外なら置換／除去、**無い時に足さない**
- 経過時間は `GreetingDecision.audit`（waitedMs / originCreatedAt / originTextHead / alreadyGreetedToday / customerKind / isDeliverableReply）に保存するだけで決定に使わない。起点は「実質のある最古の未返信メッセージ」（了承のみは起点にしない）
- 禁止語: `WAITED_RE` / `stripWaited`（文中どこでも文節ごと除去）／final-check `BANNED_WORDS_DETERMINISTIC` に お待たせ致しました・お待たせいたしました・お待たせしました（block・suggestion は decision 付き）
- `normalizeGreetingLite`: DB の旧形式（kind=waited）を standard に写像し opening の お待たせ→お世話に に置換（check-reply 復元用）
- final-check ⑦: 7-a 確定挨拶行（late_apology／夜間）不一致 → OPENING_GREETING_MISMATCH／7-b 催促でないのに謝罪行・7-c none なのに定型挨拶・7-d 夜間 → OPENING_GREETING_UNEXPECTED／7-e 開口語が openerAllowed の外 → **OPENER_MISMATCH**（新コード・warning）。GREETING_WAITED_MISUSE は廃止
- check-reply: `recentMessages[].createdAt` があれば generate-reply と同じ `resolveGreeting` で再計算、無ければ `tpo_debug.greeting` の復元値（first なのにスタッフ送信済みなら破棄）
- 進捗催促ラベル（route.ts tpoNoteForLLM）も `isProgressPushMessage` に統一

### 生成側・few-shot・テンプレからの「お待たせ」除去（BANNED_WORD block で送信不能になるため同時変更）
- prompts ■G 全置換（二層の説明）・L516 正例・L1674・L1728・PHASE_COMMON_FORMAT（依頼形質問→かしこまりました）
- reply-context: PS_CONDITION_CHANGE_SEARCHED example → お世話に、ES_CONCERN example から「はい！！」除去（concern の許容集合と整合）、PD_QUESTION に `suggestion` 追加（`PairRule.suggestion?` 新設・PAIR_ELEMENT_MISSING が example より優先）＋ mustInclude に「させて頂きます」
- aix/action `buildGreeting`: staffMessagedToday → ""（挨拶行なし）。テンプレ・few-shot の「お待たせいたしました！！」は `${greetingPhrase}`（空なら本題から）に。greetingTimeNote は空フレーズ時「挨拶行を書かない」文に
- template-preprocess `selectGreeting`: 当日送信済み→""（21時以降は夜分遅く）。`applyGreetingSwap` は "" なら改行ごと消す
- aix-template-generate（3か所）・AixModal テンプレ・AixManualModal 説明文・brain-core REPLY_STYLE_RULES から除去。stance.test の fixture を お世話に／はい に
- 残存（意図的）: 検出・剥がし用 regex（GREETING_STRIP_RE / GREETING_BLOCK_RE / BOILERPLATE_RE / GREETING_KEYWORDS / SQL ilike）、禁止を書いた指示文、action-ledger.test の過去スタッフ文 fixture

### 回帰テスト
`npx tsx app/lib/__tests__/greeting.test.ts`（19件: じゅにあ T1〜T4／挨拶行 T5〜T10／催促 T11〜T12／後処理・禁止語 T13〜T17）＋ stance 17件＋ action-ledger 23件 全 PASS。tsc エラー0。コミット `9d4b8d3f`

### 週次 SQL（廃止の妥当性検証）
```sql
SELECT (reply_context_snapshot->'greeting'->>'kind') AS kind, (reply_context_snapshot->'greeting'->>'opener') AS opener,
       width_bucket(((reply_context_snapshot->'greeting'->'audit'->>'waitedMs')::bigint)/3600000.0, 0, 24, 8) AS waited_h_bucket,
       COUNT(*), AVG(was_ai_modified::int) AS edit_rate
FROM ai_reply_examples WHERE reply_context_snapshot ? 'greeting' AND created_at >= now() - interval '14 days'
GROUP BY 1,2,3 ORDER BY 4 DESC;
```

### 引き継ぎ
- [x] page.tsx の送信ボタン側が check-reply に `recentMessages[].createdAt`（`m.rawCreatedAt`）を渡すようにした → 再計算経路が有効（復元経路は createdAt 欠落時のフォールバック）
- [ ] `ai_prompt_rules` に「3時間以上待たせたらお待たせ致しました」等の同旨行が残っていれば is_active=false に（禁止語 block と衝突し修正ループを回す）
- [ ] 2週間後: OPENER_MISMATCH の発火率と編集率を確認。FP が多い kind（特に question の asksAction 判定）は `openerAllowed` を**広げる**（opener を足さない）
- [ ] system_design_thinking に G32 知見 5 件 INSERT 済み（二層・禁止語・audit・四者同名の増幅リスク・了承のみは未返信に数えない）

---

## 2026-09-10 Fable5 みく事例 — ブレインの会話スコープ・フィールドがメッセージ判定を汚染する構造の是正

**症状**: みく 18:50「ありがとうございます！確認させていただきます🙇」に対し、AI が「ご要望お聞かせ頂きありがとうございます😊！！／初期費用を抑えられる、築浅・広めのお部屋を中心に…お調べさせて頂きます！！」と、条件を受け取った直後のテンプレを返した（返信になっていない）。final-check は ok:true / issues:[] / revision_count:1 で素通り。

### 根本原因
1. `repeated_concern`（＝会話全体で2回以上出た論点）を `mergeBrainEvidence` と `classifyCustomerResponse` が「このメッセージが懸念である」証拠として無条件採用していた。実データ 96会話中 70件（73%）が保持、うち 66件（94%）は `customer_concern=null`＝メッセージ由来の証拠ゼロ。
2. 唯一のガードが `isAckOnly` で、待ち句を含む中間状態（`residue="" / isAckOnly=false`）が素通り。誤爆14件中4件がこの「確認します／検討させていただきます」型。
3. `resolveTurnPair` が `customerObject===null`（懸念の対象が本文に無い指紋）を棄却条件に使わず PS_CONCERN を選び、`fillPairPlaceholders` の汎用フォールバック `|| "ご希望条件のお部屋を中心に"` が証拠の欠落を文面の完成度で覆い隠していた。

### 新しい設計（app/lib/reply-context.ts）
- **BrainScope 型分離**: `BrainMessageLocal`（`scope:"message-local"` 必須リテラル。customer_questions / customer_concern / condition_change_type / hesitancy_pattern / customer_intent）と `BrainConversationScope`（`scope:"conversation"`。repeated_concern / engagement_stance / avoid_topics / reply_direction / latent_intent / closing_strategy / winning_pattern / current_property / future_timeline / purchase_signal_level / checkpoint_stage）。変換は `toBrainMessageLocal` / `toBrainConversationScope` の2関数だけが入口（呼び出し側でフィールドを手詰めしない）。分類器は message-local しか受け取れないシグネチャ＝conversation-scope を渡すとコンパイルエラー。
- **`SubstanceVerdict.isPureBoilerplate`（residueLen===0）と `.waitSignal`（検討／確認／相談／連絡）を新設**。brain 合流のガードを `isAckOnly` から `isPureBoilerplate` に移した（`isAckOnly ⊂ isPureBoilerplate`）。`brain.skipped:pure_boilerplate:*` が evidence に残る。
- **`anchorBrainConcern`**: brain の customer_concern は topic/object が本文に実在する時だけ採用（差分分析モードの前回値持ち越し対策）。`repeated_concern` と `customer_intent==="negative"` は加算条件から全廃。旧 `hesitancy_pattern === "concern"`（存在しない値＝永久 false の死んだ条件）は thinking に合流。
- **`CustomerResponse` を判別共用体化**: concern だけ `object: string` 必須＝「対象語のない懸念」を型として作れない。
- **`resolveTurnPair` のセル選択ガード**: `kind==="concern" && !object && substance.concerns.length===0` なら懸念セルを引かず `waitSignal.yes ? thinking : isPureBoilerplate ? ack_only : other` に降格し `pair.cellGuard` に記録（check-reply・古い snapshot 復元経路の二重防護）。
- **`fillPairPlaceholders` の汎用フォールバック廃止** ＋ `assertPlaceholder`（{object}/{fix} が空のままレンダリングされたら dev は throw・本番は console.error）。
- **`WAIT_PHRASE_RE` を thinking の入口に追加**（CUST_THINKING_RE には「確認／拝見／チェック」が1語も無く、PS_THINKING の「確認します→ご確認」鏡写しに到達できなかった）。
- **PS_CONCERN / VI_CONCERN の direction から完成文リテラルを除去**（NG 出力「ご要望お聞かせ頂きありがとうございます😊！！」は direction リテラルとして2箇所に存在し、example と違って**無条件に注入**されていた）。要素ごとに `fix` を付与。
- **`PairMustInclude.preferWhenAvoid`**: 「A or B」の必須要素は brain avoid と衝突する側を除外して残る側をリテラル指名（文を足す指示ではなく選択肢を削る指示＝創作を誘発しない）。PS_THINKING に付与し、`exampleFallback` を「随時ピックアップ」型 →「扉を開ける」型（ES_THINKING/VI_THINKING の成約実文と同型）に差し替え。
- **`detectCellConflicts` / `avoidConflictsWithCell`**: 必須要素ラベルと avoid_topics を意味クラス表（new_pickup / estimate / viewing / apply / vacancy）で正規化してから突き合わせる。旧 `m.label.includes(t)` は「新規物件ピックアップ」と「再ピックアップ宣言」を衝突と認識できなかった。

### 新コード（app/lib/final-check.ts）
| code | 条件 | severity |
|---|---|---|
| `UNPROMPTED_PROPOSAL` | `substance.isPureBoilerplate`（顧客が条件・要望・懸念を1文字も書いていない）のに新規の探索・提案を宣言。免除① 選ばれたセルがまさにその文を要求 ② 未履行ピックアップ約束の復唱 | brain が `engagement_stance=wait` or `avoid_topics` に新規ピックアップ → **block** / それ以外 → warning |
| `CELL_AVOID_CONFLICT` | `ctx.cellConflicts`（セル必須要素 × brain 方針の正面衝突）。診断専用・修正ループから除外 | warning |
| `ECHO_FROM_BRAIN_NOT_CUSTOMER` | 顧客も DB 条件も書いていない条件語の復唱。`UNANCHORED_CONDITION_MODE=shadow`（既定）は tpo_debug 記録のみ | warning（昇格後） |

`CheckResult.pre_revision_issues` を新設（最終 CheckResult は recheck で丸ごと置換されるため、「何を直したのか」を追える唯一の記録）。`SKELETON_CODES` には**入れない**（削除系）。

### tpo_debug の追加項目
`substance.isPureBoilerplate` / `substance.waitSignal` / `turnPair.cellGuard` / `cellConflicts` / `brainStrategy`（engagement_stance・repeated_concern・avoid_topics）/ `preRevisionCodes` / `unanchoredConditionEchoes`。`turnPair.customer*` は降格後の `pairContext.customer` を記録する。

### みく 18:50 の修正後 期待返信（セル: PS_THINKING・開口語 hai・締め wait_softly）
```
はい😊！！
ごゆっくりご確認頂けますと幸いです！！
お部屋お気に召されましたら、実際にお部屋ご案内させて頂きますのでいつでもお気軽にご連絡ください😌！！
```

### 回帰テスト
`npx tsx app/lib/__tests__/brain-scope.test.ts` = **24 PASS**（S: residue と brain スコープ8／T: セル選択7／U: brain 方針3／V: final-check 5）。既存 pair-example 21・greeting 19・action-ledger 23・stance 17 も全 PASS（回帰なし）。`npx tsc --noEmit` エラー0。コミット `9fbd2482`

### 引き継ぎ
- [ ] 1週間後: `tpo_debug.cellConflicts` の発火率と `turnPair.cellGuard.concernDemoted` の件数を SQL で確認。`UNPROMPTED_PROPOSAL:warning` が誤検知ゼロなら block 昇格を検討
- [ ] 2週間後: `reply_context_snapshot->'unanchoredConditionEchoes'` × `ai_draft <> sent_reply` で `ECHO_FROM_BRAIN_NOT_CUSTOMER` の shadow → warning 昇格を判断（`UNANCHORED_CONDITION_MODE=warning`）
- [ ] `preRevisionCodes` が入ったので「revision_count>0 で issues が空」＝誤った direction に合わせて書き換えたケースを SQL で追える。週次で `preRevisionCodes` と `finalCheckCodes` の差分を見る
- [ ] `current_property` / `future_timeline` / `avoid_topics` も conversation-scope。今回は分類器からは切り離したが、生成 note 側で「今回のメッセージの性質」として使っていないか次セッションで棚卸しする
- [x] system_design_thinking に4件 INSERT 済み（意味スコープ2軸・residue が最強の一次証拠・空プレースホルダは証拠ゼロの指紋・衝突したらセル選択を疑う）

---

## 2026-09-11 返信生成 × 最終チェックの衝突解消（経路 A〜G・統合設計）

### 竹内の依頼
「返信とファイナルチェックの部分でぶつかっている。どこかボトルネックになっている。設計知見と協力して改善する」。UI（最終チェックパネル折りたたみ）は 0e50ffe0 で修正済み（page.tsx は今回触らない）。

### 根本原因（1行）
同じ事実（もう送ったか／質問に答えたか／締めの場面か／顧客名）を、生成・後処理・決定論検査・LLM 検査・修正指示が**別の regex・別のデータ源**で判定し、さらに suggestion・後処理の置換文・生成ノートが verdict を経由しない**固定リテラル**（別顧客の example・〇〇・「かしこまりました😊！！」）になっていた。生成が正しく書いた必須文を後処理が消し（F）、検査が狭い語彙で正解を落とし（C・D）、修正ループには材料が無い（A・B）。loop2 で1回タイムアウトすると修正枠ごと消える（G）。

### 経路別の結論と対処
| 経路 | 結論 | 対処（単一真実源） |
|---|---|---|
| A suggestion に別顧客の実文 | 部分（流入は実証・本文への貼り付けは0件） | `PairMustInclude.fix` を**型で必須**化（29要素に追加）・`PairRule.suggestion` 削除・`pairElementSuggestion` は fix のみ・修正プロンプトの例文は `selectPairExample`（生成と同じ前提ゲート） |
| B 〇〇 未置換 | 部分（本文漏れは🐥の1件・suggestion への混入は広い） | `fillNameSlot`（{name}／〇〇さん を確定名で埋める・不明なら呼びかけ＋助詞ごと削除）を reply-context に新設し fillPairPlaceholders・validateAndClean（aixGates 時）・修正版に適用。名前フォールバック「〇〇さん」全廃。confirmationGateNote の固定句を削除 |
| C 回答検出が狭い | 確定（偽陽性 82%） | `hasDirectAnswer` / `ANSWER_FORM_RE`（人の実送信 n=519 の回答形・絵文字後置OK）を ①④⑦・質問セル detect が共有。`questionForm`（依頼形なら行動宣言が回答）。EXPLANATORY_RE / ANSWER_RE 廃止 |
| D 締めの矛盾 | 確定（成約の締め正解 5/5 が block） | `resolveClosing`（decline/farewell）・`ANY_FAREWELL`（closingOnly）・`farewell_ack` staff 種別・`isClosedVerdict` を ①⑦・修正プロンプト（REVISION_MODE=closing）・LLM [STAGE] が共有。足す系の代わりに削る系 `CLOSING_FORWARD_PUSH`(warning) |
| E 台帳 vs staff 判定 | 字義どおりは否定（0件）・実在5経路 | E1 `pickupRound`（「まだ1件も送っていない」を固定文で持たない）／E2 ③ last_aix_history は本文も時刻も無い時だけ／E3 機械的に閉じた property_send を物件送付にしない／E4 重複除去は送信証拠を優先／E5 PROMISE_ECHO_MISSING と生成側の約束検出を台帳で絞る／E6 check-reply も同じ入力で pairContext |
| F 後処理が削りすぎ | 確定（YUYA・it_0 の直接原因） | `resolvePickupGate`（送付後の未履行宣言・条件変更・ピックアップを必須にするセルでは再宣言禁止にしない）で aixDone を整合。`PICKUP_KEEP_RE`（出来次第お送り・全力サポートは消さない）・`protect=isCellRequiredSentence`・受付文は削除位置でなく先頭へ・見積金額内訳ゲートは顧客条件の復唱を免除・安全弁 `GATE_PAIR_CONFLICT`（削除で骨格 block が増えたらピックアップゲートだけ取り消し）・applyLedgerAutoFix を gen2 にも |
| G context_check 未完了 | 部分（落ちるパスは毎回違う・loop2 で致命的） | `runFinalCheck` を deadline 連動（パス上限 20/15/25s）＋失敗パスのみ1回再送・`pass_failures`/`pass_ms` 記録・check1 の締切＝予算−修正枠・差分再検査は完了パスを引き継ぐ（`diff_verified`）・改善比較から UNCHECKED_AUTO_SEND を除外・check-reply は生成時結果の再利用（`context_hash`）＋context_check を Haiku に |

### 矛盾マトリクスの解消規則（抜粋）
足す指示と削る指示が同じ場面で出る時は、その場面の verdict（セル・締め・台帳）が片方を「出さない」。優先順位ルールは足さない。M1 セル必須要素＞ピックアップ再宣言ゲート／M4 締め verdict＞足す系／M7 回答判定は hasDirectAnswer の1関数／M8 thanksAllowed の時だけ BANNED「ご査収頂きありがとう」免除／M13 足す系 block がある時 NANISOTSU は info／M14 確認約束が許可されている時は修正ガードを外す／M16 DOUBLE_DECLARATION はセル必須要素の文なら除去／M18 差分再検査の passes 洗浄を廃止。

### テスト
`npx tsx app/lib/__tests__/gen-check-conflict.test.ts` = **29 PASS**（YUYA / it_0 / 楓馬 / ﾓﾓｶ / 慶次 / うえっち / 🐥 / みく の実文フィクスチャ）。既存 positive-viewing 16・brain-scope 24・pair-example 21・greeting 19・action-ledger 23・stance 17 全 PASS。action-ledger #2・#20 の期待値は E4（送信証拠を優先して残す）に合わせて更新（旧期待値は line_task が staff_text を吸収する挙動そのもの）。`npx tsc --noEmit` エラー0。

### やらなかったこと（理由）
page.tsx・MAX_CHECK_ITERATIONS／予算の引き上げ（材料不足が原因）・UNCHECKED_AUTO_SEND の warning 化（自動送信 fail-closed）・G6 断言禁止の緩和・事実の正確性（ﾓﾓｶ「1時間」）・「再度」の可否を next ラウンドで変えること（成約データで裏付けてから）・STAFF_VIEWING_INVITE_RE の窓拡大・ちあき★の謝罪可否（竹内判断）・差分再検査で欠けたパスの単独再実行（今回は UNCHECKED_AUTO_SEND を引き継ぐだけ）・isGratitudeReplyTPO の farewell 連動（PURE_ACK 拡張で感謝返しに自然に入るため）・aix-template-generate の fixNamePlaceholderAddress 統合。

### 引き継ぎ
- [ ] 3日後: `ai_draft_check->'issues'` の suggestion に他顧客名（みく・瑞希・愛乃・スプランディッド・梅田・9月13日・換気）と 〇〇／△△ が0件か SQL で確認
- [ ] 1週間後: `revision_exhausted` 率（日次）・`tpo_debug.postprocess.reverted`（GATE_PAIR_CONFLICT）件数・`pass_failures` の内訳を確認。check-reply の context_check（Haiku 2.3s）のタイムアウトが30%超なら passes から外す方式へ
- [ ] `CLOSING_FORWARD_PUSH`(warning) の発火と人の削除率を見て、締めの ANY_FAREWELL 例文（成約★舞桜）の妥当性を確認
- [ ] 「再度」の可否（next ラウンド）: ai_reply_examples で propertiesSentCount>0 かつ直前がピックアップ宣言の正解に「再度」が含まれる率を出してから redoWord を見直す


---

## 2026-09-11 竹内方針1〜5（必須要素・物件名の復唱・呼び名・承知・すぐに）統合設計の実装

### 竹内の方針
1. 必須要素（PAIR_ELEMENT_MISSING）はスタッフの実際の返信を優先。最終チェックのこの枠は「誤字の確認」に限定し、必須要素の有無で block しない
2. 物件名・建物名は復唱しない（生成で埋め込まない・検査で要求しない）
3. 呼び名は実際に呼んでいる名前のまま。途中で変えない
4. 「承知いたしました／承知しました／承知致しました」は使わない →「かしこまりました」
5. 「すぐに」は使わない

### 正解文の回帰（常設: `npx tsx --env-file=.env.local scripts/audit-final-check-vs-staff.ts`）
正解 777件（line_reply・修正あり or ☆・会話あり）→ 生成失敗文2件除外・直前に顧客発言なし22件 → 測定753件。
| モード | 変更前 | 変更後 |
|---|---|---|
| 本番同等（未返信の顧客発言を連結・既定） | 361/753＝47.9% | **42/753＝5.6%** |
| 単発（旧測定・--last-unit-only） | 336/753＝44.6%（竹内報告の44%） | 60/753＝8.0%（CONFIRM 20件は単発で前の通の物件名を渡さない測定上の見かけ） |
| 後処理なし（--raw） | ― | 69/753＝9.2%（HASTY 20・承知を含む BANNED が残る＝後処理で直る分） |
| AI 下書き（--draft・下書き≠送信 534件） | ― | 66/534＝12.4%（本当の誤りは止まる。NAME_MISMATCH は清水さん会話の「吉永さん」1件だけ） |
変更前→後（本番同等）: PAIR_ELEMENT_MISSING 186→0 / CONDITION_ECHO_MISSING 82→0 / NAME_MISMATCH 57→0 / CONCERN_UNADDRESSED 52→0 / BANNED_WORD 34→16 / WE_DO_MISSING_DET 28→0 / REPLY_SKELETON_MISSING 25→0 / HASTY_PROMISE 17→0 / GENERIC_ONLY_REPLY 10→0 / CONFIRM_NO_OBJECT 9→1。
既定の閾値 10%・コード別上限（観測専用と ECHO・HASTY は 0件、NAME / CONFIRM は 0.5%）・`scripts/audit-final-check-baseline.json`（id→コードのみ）で回帰を検知。

### 実装（1つの事実を1つの関数で決める）
- **観測専用** `OBSERVE_ONLY_CODES`（PEM / REPLY_SKELETON / CONCERN_UNADDRESSED / WE_DO_MISSING(_DET) / GENERIC_ONLY）は常に info。`isRevisable` で修正ループ（warning・block 両経路・差分再検査）に渡さない。LLM の context_check プロンプトから「欠けていれば指摘」を削除。修正プロンプトの骨格系節は EMPTY_CLOSER / SPLIT_ACK_REPLY の時だけ。後処理ゲートの安全弁は severity 非依存の `cellElementGaps`
- **誤字** `app/lib/typo-check.ts`（敬称の二重・語の重複・脱字辞書・助詞の重複・「！、」・\n 漏れ・曜日＝日付を正）。自動修正は後処理、残りだけ TYPO_* warning（block しない）。誤検出: 正解 13/753（全て実誤字）・人の送信 1.35%・AIX 0.36%・下書き 2.48%
- **承知・すぐに** `app/lib/banned-phrasing.ts`（normalizeShochi / stripHastyAdverb。否定先読みは「に?」の前）。後処理・修正版・few-shot 注入前・HASTY_PROMISE 検査が同じ正規表現。「〜次第すぐに」の BANNED 8語は HASTY と重複なので削除。生成指示の「単独使用禁止」「退去後すぐに」「今すぐピックアップ」「確認してすぐご案内」を書き換え
- **後処理の入口** `applySurfaceFixes`（validate-reply.ts）＝別名の統一→承知・すぐに→誤字→名前スロット。validateAndClean の末尾と final-check の修正版2か所
- **場面の判定** `resolveCustomerDocScope`（reply-context.ts）＝申込フォーム／条件フォーム／物件送付／自由記述の条件／なし。物件送付・申込フォームは tokens 空。建物名・所在階・住所・日付・N円はトークンにしない。CONDITION_ECHO は条件の場面だけ warning。懸念はテンプレート貼り返しとラベルを剥がした本文で「同じ行」のみ・譲歩形を除く
- **物件名を生成に入れない** 台帳 summary・note は件数のみ、{sentNames}/{namedProperty}→「お部屋」、{positiveEvidence} から物件名を除く、他顧客の物件名入り example を削除だけで修正、「物件名は事実に置換」「物件名を添えた受付文でよい」を「物件名は書かない」に
- **呼び名** `resolveAddressName`（直近スタッフの行頭呼びかけ→強いつながり→スタッフ履歴が無い時だけ名乗り→DB名→表示名）。`normalizeDisplayName`（分割・結合しない・ちゃんを残す）。検査は呼びかけ位置の別名だけ block・前方一致・カタカナ「サン」除外・紹介者文脈除外。aliases は後処理で確定名に統一。generate-reply の extractPreferredName を廃止（page / bg で呼び名が変わっていた）。tpo_debug.address_name に根拠
- **PAIR_MATRIX** 質問セルは hasDirectAnswer(request)・ANSWER_FIX 4型（費用は見積宣言）・PD_QUESTION 履行約束と PS_QUESTION 次工程を削除。CA_CONDITION 伴走締め削除（closer none）。条件の探索宣言は「お届け・ご提案・探させて」も。懸念セルは前置き不要・懸念の replyRe で判定。前向きセルは「次の一手を1つ」だけ（ご査収感謝・開口語を削除）
- **CONFIRM_NO_OBJECT** 見積依頼・送付済み物件の名指し・内覧希望・番号の並びを確認対象に。「確認させて頂き、」も確認約束。物件を探す約束（お部屋確認でき次第）は除外。返信の確認対象が会話に実在すれば info（reply_anchored_object）
- **データ衛生** `app/lib/example-hygiene.ts`。失敗文・テスト送信を few-shot・学習・評価から読む側で除外、送信（400）と保存で止める（行は削除しない）

### テスト
新規 banned-phrasing 11 / typo-check 12 / name 14 / echo-scope 10 / concern-confirm 11 / hygiene 6 / skeleton-observe 23（匿名化した正解代表20件）全 PASS。既存7本 gen-check-conflict 32 / positive-viewing 16 / brain-scope 24 / pair-example 21 / greeting 19 / action-ledger 23 / stance 17 全 PASS（期待値の更新は :block→:info／:warning、CA_CONDITION の closer none、前向きセルの「ご案内させて頂きます」を次の一手と認める＝T-10/T-15 を反転）。`npx tsc --noEmit` エラー0。

### 残った block（本番同等 42件）
BANNED 16（ご連絡お待ちしております6・承りました4・ご内覧させて頂き2・見つかり次第ご連絡1・番手確認1・共益費込1・名無し1）＝竹内確認事項⑤／SCREENING_ASSURANCE 5・VACANCY 2・DISCLOSURE 1・MOVEIN 1（宅建業法の断言禁止＝維持）／VOCAB_MIRROR_MISMATCH 5（「拝見します」への「ごゆっくりご確認／ご覧」＝検査側の偽陽性の可能性・要調査）ほか各1〜2件。

### 竹内確認事項（未決）
① EMPTY_CLOSER / SPLIT_ACK_REPLY を block で残すか ② スタッフ履歴がある会話で名乗り後も元の呼び名を続けるか ③「すぐに埋まってしまう」は対象外でよいか ④ 失敗文由来の ai_reply_knowledge 11行を rejected にするか ⑤ スタッフが使う BANNED 語（承りました・ご連絡お待ちしております）の禁止を維持するか ⑥ CLOSER_MISSING を warning 表示で残すか ⑦ 曜日の自動修正は日付を正としてよいか

### 引き継ぎ
- [ ] AIX 側（aix/action の名前解決・「次第すぐに」文言、aix-template-generate の名前解決）は aix_feature_suggestions 経由で提案（直接パッチ禁止）。page.tsx:126 の extractPreferredName コピーも申し送り
- [ ] 1週間後: tpo_debug.address_name.source の分布と NAME_ALIAS_UNIFIED の件数、TYPO_* warning の件数を SQL で確認
- [ ] 常設スクリプトを週1で回し、baseline からの回帰（新たに block になった正解）が出たら原因のコードを調べる
- [ ] VOCAB_MIRROR_MISMATCH（拝見→ご確認）の5件を正解に合わせるか判断

---

## 2026-09-12 要約（竹内方針A〜E・統合設計「AIX のセットはブレインが判断する」段1・段2・仕上げ）

### 竹内の方針（最優先）
「AIX のセットはブレインが判断する。だから、そこはブレインの AIX 判断の部分に学習される」。AIX をセットするか・どの AIX か・check_pattern はブレインが唯一の判断者。返信の生成・後処理・最終チェック・画面はブレインの判断を読むだけ。スタッフが押した AIX はブレインの判断に学習として戻す。固定の場面表をブレインより先に置かない。

### 今日のコミット
| コミット | 内容 |
|---|---|
| 7dadb58f | 方針D: 日本時間の日付・曜日を jst-date.ts に一本化し、LLM に14日分の曜日表を渡す |
| 10157363 | 方針C: 呼び名は元の名前で固定（開示直後の一時切替に追従しない・人間の呼び名を AIX より優先） |
| abe11ce4 | 方針B・E: 「ご連絡お待ちしております」「承りました」は場面で使う・「次第すぐに」の取りこぼしを塞ぐ |
| 2c86c209 | 方針A: resolveReplyAix 新設・断言検査の誤検出修正（**場面表が先に AIX を決める形だったので段1で上書き**。断言検査の修正と scene-patterns.ts は残す） |
| 1113dc4c | 正解文回帰の baseline 更新（block 43/754=5.7% → 25/758=3.3%） |
| 8aecd918 | 統合設計 段1: 判断の持ち主をブレインに一本化・古い判断を AIX に使わない・画面の出どころ |
| dccdc2d8 | 統合設計 段2: 場面を証拠としてブレインに渡す・スタッフの AIX から学ぶ（cron/brain-aix-eval・brain_aix_feedback） |

### 仕上げで確認した数字（2026-09-12）
- `app/lib/__tests__/*.test.ts` 20ファイル全 PASS（aix-reply-set 18・aix-scene-evidence 20・brain-aix-feedback 32 ほか）。`npx tsc --noEmit` エラー0
- 正解文回帰: block 25/759=3.3%（baseline に対する回帰なし・改善なしのため baseline は更新していない）

### どこがブレインの判断を読むか（段1の結果）
- generate-reply: `brainDecision`（suggested_aix_meta ?? last_brain_meta・detectBrainTier と cached/optional で fresh 判定）→ `resolveReplyAixDecision` → プロンプトの「どの AIX で送るか」・SUGGESTED_AIX トレーラー・ai_draft_check.suggested_aix（source は常に brain）・[AIX誘導中]
- 本文の安全は証拠で動く: `resolveBodySafety`（橋渡し・禁止）・`confirmationBasisAction`（S1/S2/S3 の証拠 or ブレインの action で確認約束を認める）。AIX は選ばない
- page.tsx: P3.5 / P3.6 / P4.5 の説明文は suggestedAixMeta.note、P5 の runBrainAix はブレインの check_pattern を渡す

### ブレインがどの場面でどの AIX をセットするか
- 決めるのは LLM（analyzeConversation）。場面の検出は【今回の顧客発言の場面（証拠。AIX を決めるのはあなた）】と【この場面でスタッフが押した AIX の実績】として渡すだけ
- LLM も既存の信号（detectSignalBasedAixFallback）も AIX を返さない時だけ: S2 入居日 → property_check_result / mgmt_move_in（退去予定は vacate_date）、S3 審査 → property_check_result / mgmt_guarantor、S5 日時指定 → meeting_place（decision_source=signal:scene_*）
- S1 空室・S4 内覧・S6 見積・S7 条件変更は信号にしない（LLM と既存の信号・矯正に任せる。空室は acknowledge_check / property_check_result、画像だけの送信は estimate_sheet への矯正、内覧は guard:viewing で顧客の反応が無ければ出さない・退去予定なら application_push）
- check_pattern: 場面の信号 → 証拠 S2/S3 → 未返信の顧客発言だけに detectPropertyCheckPattern

### 学習ループ（スタッフが押した AIX → ブレイン）
- 直したもの: brain_decision_logs に10列（decision_source・analysis_mode・analyzed_msg_ts・scene_evidence・body_block_code・actual_*・matched 等）、brain_aix_feedback（pressed 列あり）、cron/brain-aix-eval（毎日 11:20 UTC）、ブレインの降格ゲートの読み先を brain_aix_feedback に（null 化は外した）
- 基準: action あり190件のうち AIX が押された56件中27件一致（48%）。押されなかった判断まで分母にすると 27/190（14%）
- aix_feature_suggestions に登録（AIX 学習パスはコードを直さない）:
  - 段2: 4d32b711（aix-shadow-eval で predictor=brain）・b20e86bb（log-aix-usage に brain_suggested_*）・884b76d4（suggestion_source と suggestion_accepted の数え方）・d5b8f9d7（aix-weekly-learning で check_pattern の食い違い）
  - 仕上げ: fd0ef481（suggest-next-action の P8 AIXバナーが固定ルールでブレインと別に AIX を出している。30日で chain_rule 由来の提示105件・09-05以降 property_recommendation 23件のうちブレインは property_send 11・acknowledge_check 4・なし 5）・e101a27d（/api/aix/suggest に鮮度を見ずに brain_action を渡している・fresh でブレインが AIX なしでも頻度トップを推薦）・f971f9cd（P5 ブレインカードの ✕ がどこにも記録されない → brain_decision_logs.outcome に戻す）
- system_design_thinking に5件: 8b66c4c7（AIX のセット判断はブレインが唯一の持ち主）・a9c8b06b（古い判断・cached を AIX に使わない）・3d11a730（押した AIX とブレインの判断を対にする・分母は押された判断）・bde79ebe（方針B・E）・1270ee36（方針D）。方針C は 83617cc2（09-11 登録済み）

### 引き継ぎ
- [ ] cron/brain-aix-eval の初回実行を確認（brain_aix_feedback に行が入るか・scene_staff が n≥10 たまるか）。プロンプトに入る実績欄の実際の中身を1件見る
- [ ] 本番で ai_draft_check.suggested_aix.source が aix_reply_set / final_check_assertion の件数が0か、ブレインが '' なのに AIX がセットされた件数が0か SQL で確認
- [ ] ログ `brain:mode` の upgradeReason 件数で、cached→incremental 格上げによる LLM 呼び出しの増加を測る
- [ ] 1〜2週間後: ブレインだけ当たっていた27件相当を落としていないか・場面だけ当たっていた7件相当（S5 meeting_place など）を拾えているか（scratchpad/scene-vs-staff.ts の A2 と同じ集計）
- [ ] 未確認: brain-sweep が T2（stale）の会話も補うか／analyzeAndSaveBrainMeta の同じ会話での排他／page.tsx 4325 修正で動き出した property_check タスク自動作成の運用影響／brain_decision_logs に 09-05 より前のデータが無い理由
- [ ] cached で runBrainAndNotify が null を返すため、brain-sweep の集計でその分が「失敗」と数えられる（ログの数字だけの影響）

### 竹内確認事項（未決）
① P8 AIXバナー（suggest-next-action）: ブレインが fresh で「AIX なし」の時もバナーを出すか（fd0ef481 の方針）
② AIX ボタンの点滅（guideToCheckResult: status=availability_check や直前のスタッフ発言で決まる）もブレインの判断に揃えるか
③ property_check タスクの自動作成（4325 修正で初めて動く）をそのまま運用してよいか

---

## G33/G34（2026-09-20）挨拶行の付けすぎ ＋ AIX の担当を侵す3経路

竹内「進める（開口語の修正）／他にも会話の部分でちゃんと AIX の機能も把握したうえで調査する」

### ① 挨拶行「お世話になっております」は必須ではない（G33）
- 実測 scripts/audit-greeting-line.ts（直近120日 7,194通）:
  - 当日はじめて・返信 1463通 → お世話 33.1% / 本題 29.6% / 開口語 19.1% / 名前のみ 8.0%
  - 当日2通目以降 5,263通 → お世話 1.9〜7.8%（`alreadyGreetedToday` は効いている）
  - 当日はじめての中では 長さ別 3.2/26.0/45.2/37.5/9.6%・空白別 29.4〜45.5% ＝ **どの軸でも過半数に届かない**
  - 300字以上は 9.6% ＝ 旧指示「長い返信は固定」と**逆**
- 旧 `buildGreetingNote` の standard が「先頭行は固定（一字一句変更禁止）」と言っていた。後処理（`enforce=false`）と
  検査（7-a は late_apology/夜間のみ）は元から中立で、**プロンプトの1文だけ**が186件（お世話→名前92・お世話→なし94）の出所
- 直した形: 選択肢＋実測の比率を見せる。夜間（`enforce=true`）は従来どおり固定
- テスト: `app/lib/__tests__/greeting-standard-optional.test.ts`（7件）

### ② AIX の担当を通常返信に書かせる経路は3つ（G34・YUMA ③の再発）
セルだけ直しても再発する。**3つ全部を同じ線で点検する**:
1. **PAIR_MATRIX のセル** — `scripts/audit-aix-territory.ts` で35セル×forbid 14本。当たり5件中**本物は1件**
   （PS_QUESTION の example「すぐに埋まってしまう可能性が高い」＝ AIX【申込へ！】の煽り。ゲート `exampleRequires` が
   `/内覧|内見|見たい/` を含み「内覧したいです」だけで出ていた。実送信は38/12,000通＝0.3%）。偽陽性4件の判断も監査にコメントで残した
2. **場面別の固定指示** — `route.ts:1330` が `viewing_invite.weDo`（「ご都合よろしいお日にち御座いますでしょうか」を含む）を
   「最重要」の手本として見せ、さらに「日程は尋ねる形のみ」と**疑問形を要求**していた（G7 の主語逆転対策が今回の方針と衝突）
   - 実測 `scripts/audit-viewing-ask-origin.ts`: この疑問形は12,048通中48通、うち**37通（77.1%）が AIX 由来**。
     残り11通も「9/21 12:00〜16:00にてご案内可能です」等カレンダーを見た具体的なやり取りで、**日時なしの受付は0通**
3. **ブレインの戦略文** — `winning_pattern`「直近の複数内覧候補日時を提示し…待ち合わせ場所・住所を復唱して」／
   `closing_strategy`「直近の複数候補日時を提示し」を、route.ts が「WE DO 宣言で返信末尾に1文」として渡していた。
   同じブレインの `note` は「候補日時の手打ち・AI生成は禁止」と正しく言っており、**同じ事実に逆の指示**だった

### ③ 直し方: 禁止を別ブロックに足さず「渡すその行に添える」
- `app/lib/aix-territory.ts`（新規・四者同名）: `AIX_TERRITORY`（forbid を正規表現にした物）／`detectAixTerritory`／`buildAixTerritoryGuard`
- `route.ts` の `winning_pattern`・`closing_strategy`・`next_steps` の**直後**に注記を置く。何も混ざっていなければ空文字
- 全198会話で 8件（4%）に付き、目で読んで7件は正しい検知（割引額の明示3・並行審査1・候補日時2・YUMA）。誤爆は実質0
- `next_steps` は全574ステップ中119件（20.7%）が AIX の操作手順。実送信12,000通に AIX 操作語は**0通**
- 本文を書き換える出口は作らない（実送信に正当な用例があるため誤削除0にできない）

### ④ ブレインの action に文章が入る件は実害なしと確定
- 198会話中74件（37%）の `suggested_aix_meta.action` が AIX 一覧に無い文章
- `route.ts:3392` が `normalizeAixActionKey` を通しており **68件は null**（推奨アクション行が出ない）、
  6件はマップされるが全部正しい（`follow_up`→`followup_revive` ／ 条件ヒアリングの文章→`condition_hearing`）。**誤マップ0件**
- 前セッションで「未対応1件」と記録した物はこれ。**対処不要**と結論

### YUMA 検証（8場面）
③「かしこまりました😊！！／ご内覧可否確認させて頂きます！！／確認出来次第ご連絡させて頂きます！！」＝ 受付だけ。
⑤⑧（前回の修正）も保たれ、他6場面に副作用なし。テスト129ファイル全 PASS・型エラー0。

### 新しい監査（全て読み取りのみ）
`audit-greeting-line` / `audit-aix-territory` / `audit-viewing-ask-origin` / `audit-yuma-suggested-aix`
---

## 物件ピックアップの保管（2026-09-20・竹内「送った物件をテーブルで保管して文生成に使う」）

### 先に測った — 入れ物は全部あったが**埋まっていなかった**
`scripts/audit-sent-properties.ts`（直近180日）:
| 見た所 | 実測 |
|---|---|
| AIX 物件ピックアップ941件（オススメ557／ピックアップ384）の物件名 | **0%** が構造化されて残る |
| property_check_result 282件 | 17%（49件）だけ property_names + prop_statuses あり |
| sent_properties の rent / property_url / recruitment_status / applicant_rank / customer_reaction | **全部0%** |
| sent_properties の room_no / conversation_id | 9.5% / 9.4%（91%は line_group＝物件出しツール経由） |
| 同じ物件を2回以上送った会話 | **128件中29件（22.7%）**・42組 |
| property_condition_history（条件を広げた履歴） | 127件あり |
| sent_image_properties の `aix:*`（2026-09-20 に入った経路） | 7件（動き始めた） |

→ **新しい表を作る仕事ではなく、既にある表に書く経路を繋ぐ仕事**だった。

### 重複判定の線（`scripts/audit-property-dup-threshold.ts`）
旧 check-property-duplicate は「**号室が完全一致したら名前を見ずに重複確定**」。
同じ会話の物件名ペア684組のうち **号室が同じでも名前が違うペアが494組（72%）**（101・201はどの建物にもある）。
「号室一致＋似ている度 ≥ T」で名前が違う物を巻き込む数: 0.70→48 / 0.85→6 / 0.90→2 / **0.95→0**。
→ `DUP_MIN_SCORE = 0.95`。完全一致190組はそのまま拾う。
※ 画像の誤読（生野東↔生**バ**野東 = 0.818）は別物件（↔梅南 = 0.762）と 0.06 しか離れず**線が引けない**。
  誤読を直すのは `resolveReadProperty`（辞書照合・0.7）の担当。重複判定で兼ねない。

### 入れたもの
1. `app/lib/sent-property-record.ts`（純関数・テスト27件・四者同名）
   `toRecruitmentStatus`（**vacating → move_out_planned** ＝退去予定をデータで持つ）／`normalizeRoomNo`（0403↔403）／
   `isSameProperty`／`findAlreadySent`／`buildDuplicateNotice`／`buildSentPropertyRows`
2. `send-line-message`: 画像から読めた物件を `sent_properties` にも入れる（今まで `sent_image_properties` だけだった）
3. `log-aix-usage`: AIX の `property_names` / `prop_statuses` を `sent_properties` に残す（退去予定が残る）
4. `check-property-duplicate`: 判定を純関数に一本化（独自 Levenshtein 削除）＋ `conversation_id` でも引ける

### 「条件を広げた」の材料は**渡さない**と決めた（`scripts/audit-condition-widen.ts`）
条件変更の直後24時間にスタッフ送信がある82件のうち、広げたことに触れているのは **4件（4.9%）**。
実際に値が広がった変更自体が20件（rent_max 70000→80000・building_age 10→20 等）。
触れている4件の実文が書いているのは履歴ではなく**送る物件と条件の関係**:
「布施〜八戸の里ご希望のご条件に合ったお部屋が現在募集御座いませんでしたので、東花園駅のお部屋も含めて…」
→ 要る材料は「いつ条件を変えたか」ではなく「**今回送る物件が今の条件に合っているか**」＝ 物件の家賃・エリア。
  それが 0% なので、**先に溜める側を直した**。同じことを言うセル（PS_CONDITION_CHANGE_SEARCHED）は既にある。

### 次にやる（材料が溜まってから）
- [ ] `sent_properties.rent` / `recruitment_status` が溜まったか再測（`audit-sent-properties.ts`）
- [ ] 溜まったら AIX 物件ピックアップの文生成へ「送った物件（家賃・エリア・退去予定）」を渡す
- [ ] 物件ピックアップ系の画面は `property_names` を渡していない（0%）。画像読み取り経由で埋まるかを見る
- [ ] 重複のアナウンスを画面に出す（`buildDuplicateNotice` は作ったが UI 未接続）
---

## 2026-09-20 AIX テンプレートの文の質（生成と実送信の差分調査）

竹内「AIX で送ったあとの AIX テンプレートの文の質を上げるために、実際に送った文と生成された文の違いからテストまわして、問題があるか原因を調査する」

### 記録は溜まっていた
`ai_reply_examples` で生成と実送信が両方ある組は直近21日で **652件（74.9%）**。
（`aix_action` 577 / `aix_template` 32 / `aix_property` 24 / `aix_adapt` 19）
`aix_generate_log` は 806件（used 605 / discarded 198 / generated 3）。

### 先に1つ訂正（因果の取り違え）
差分の実物に AI の思考過程（「まず物件情報を確認します。／- 物件名：…／→ 敷金礼金なし ✅」）があり
重大な不具合に見えたが、**月別に数えると14件すべて2026年6〜7月**・8月以降0件・実送信0件。
`finalize()` の `isNotACustomerReply` / `stripMetaNarration` で既に塞がれていた。
→ **180日窓で測ると直した後と前が混ざる**。変更がある語は変更日以降に絞って測り直す。

### 本当の問題: 「お待たせ致しました」は場面によって正誤が正反対
`scripts/audit-omatase-aix.ts`（60日・生成と実送信が両方ある1,805件）。生成に出た時スタッフがどうしたか:

| 場面 | 残した | 消した | **足した** |
|---|---|---|---|
| 見積書送る | 21 | 0 | **16** |
| 物件確認した（申込あり） | 0 | 0 | **7** |
| 物件ピックアップ | 66 | 6 | 6 |
| 新着物件 | 39 | 1 | 3 |
| 物件確認した（空室あり） | 22 | 3 | 6 |
| 条件を広げて再検索 | 17 | 1 | 2 |
| **内覧日調整** | 1 | **14** | 0 |
| **通常返信（line_reply）** | 0 | **5** | 1 |

実送信にも 291通/4,195通（6.9%）・**手打ち58通**。
＝「待たせた作業の結果を届ける」場面では事実として正しい文で、消すとスタッフが手で足し直す。
**「足した」が多い語は消してはいけない語**（スタッフがわざわざ手で書いている）。

### 配線の不整合も見つかった
`stripWaited` は `generate-reply` と `aix-template-generate`（9/18 配線）には通っていたが、
**AIX 本体（`aix/action`）には1つも通っていなかった**。同じ AIX でも経路で真逆:
`aix_template` 0% ／ `aix_action/property_send` 72/126件（57%）。
→ 配線の漏れは**経路別の出現率の段差**で見つかる（コードを読むより速い）。

### 直したもの（竹内さん判断「結果を届ける AIX では許す」）
1. `app/lib/waited-scope.ts`（新規・純関数）: `isWaitedAllowed` / `WAITED_ALLOWED_ACTIONS`。
   許す一覧は実測（残した＋足した ＞ 消した）を根拠に選ぶ。**未知の action は消す側に倒す**
2. `aix-template-generate`: 許す場面では `stripWaited` をかけない（無条件だったのをやめた）
3. `aix/action` の `finalize()`: 許さない場面にだけかける（内覧日調整の手作業14件が消える）
4. `generate-reply` / `greeting.enforceOpening` は通常返信なので従来どおり（触っていない）
5. `memory/feedback_no_omatase.md` の方針を更新（適用範囲を明記）

テスト 131ファイル全 PASS（新規 `waited-scope` 24件）・型エラー0。
---

## 2026-09-20 AIX テンプレートと「AIX の内容」の関係性

竹内「AIX テンプレート、AIX の内容との関係性での生成が重要なので、そこも調査・テストして改善していく」

### 見つけた非対称（コードを並べるだけで分かる）
画面（`TemplateModal`）は `postAixContext.sentMessage` ＝**直前に AIX で送った1通目**を持っていて、
- 推薦 API（`recommend-templates`）には `sent_message` として**渡していた**
- **生成 API（`aix-template-generate`）には渡していなかった**（`actionType` / `recentMessages` だけ）

＝ 見積書の2通目に物件名を1つも渡していなかったのと**同じ構造**。材料が無いと AI は会話履歴だけで書き、
1通目で既に言ったことを繰り返す。

### 実測（`scripts/audit-aix-chain-coherence.ts`・90日・1通目→30分以内の2通目 **1,419組**）
スタッフは**1通目を見て2通目を書いている**:

| 1通目 | 率 | 2通目で繰り返す率 |
|---|---|---|
| 「ピックアップしました」 | 33.3% | 未来形にする **0.2%** |
| 「確認しました」 | 3.5% | 未来形にする **0.1%** |
| 「ご査収」 | 41.2% | 重ねる **3.1%** |
| 挨拶（お世話に／お待たせ／はじめまして） | 50.8% | 重ねる **2.0%** |

2通目の中身: 物件名39.7% ／ 条件の復唱35.5% ／ 見積書18.2% ／ お気に召されましたら10.1% ／
内覧誘導7.3% ／ 申込誘導4.8% ／ 全力サポート0.7% ／ **ごゆっくり0.0%**。
2通目の長さ **中央値120字**・1通目からの間隔 **中央値1分**。
→ 繰り返しは実送信がほぼ0なので**禁止にしてよい**線。

### 入れたもの
1. `app/lib/aix-chain-note.ts`（新規・純関数・テスト15件）
   `readFirstMessage`（挨拶／ご査収／済んだこと（pickup・check・estimate・viewing）／物件名＋号室／
   金額／1件推し を読む）と `buildAixChainNote`（1通目の本文＋読み取った事実ごとの禁止を1行ずつ）。
   **1通目が無い・何も読み取れない時は空文字**（無条件に指示ブロックを作らない）
2. `aix-template-generate`: `sentMessage` を受け取り `userPrompt` の先頭付近に入れる
3. `TemplateModal`: 生成 API にも `sentMessage` を渡す

### 全件監査で誤検知を1つ潰した
1,419通の1通目に当てたら、物件名の抽出1,726件のうち**20件が費用の数字**だった
（「円・共益費3, 000号室」「8万円〜 10号室」「イエヤスなら一般的な不動産業者より円 222号室」）。
実送信の物件名は**行頭か 🌟・【 の直後**に来るので `(?:^|\n)` で行頭に固定＋費用・条件の語を除外
→ 抽出408件・**誤検知0件**。
あわせて **🌟 はサロゲートペア**なので文字クラスに入れるなら `u` フラグが要る（行頭固定で表面化）。

### YUMA で効果を確認（`scripts/yuma-template-chain-test.ts`・同じ場面で1通目だけ足す）
```
渡さない: 「…ピックアップしてお送りさせて頂きました／…／お手隙の際にご査収ください😌！！」← 1通目と重複
渡す    : 「203号室のお申込みについて管理会社に確認させていただき進捗を追ってご連絡させて…
           引き続き…ピックアップさせて頂いております／お気に召されましたらお申込みし…」
```
「ご査収」の重複が消え、繰り返しではなく**次の一歩**を書くようになった。

テスト 132ファイル全 PASS・型エラー0。
---

## 2026-09-20 AIX テンプレートの2通目が長すぎる（長さの線を実測で引く）

竹内「AIX テンプレートで、この会話に合った文を生成ボタン押した際に生成される文が長すぎる。
実際の成約データや直近の会話をみて改善する」（実物: 和樹さん 21:21 の2通目 ＝ 約120字・3行）

### 原因
`aix-template-generate` のプロンプトに**長さの指示が1つも無かった**。

### 実測（`scripts/audit-template-length.ts`・120日）— 全体では差が出ない
生成 vs 実送信（AIX 由来 1,238組）は全体 128字 → 128字。**経路別に割ると浮かぶ**:

| 経路 | 生成 | 実送信 |
|---|---|---|
| property_recommendation（AIX 本体） | **257字** | 234字 |
| property_recommendation（テンプレ） | **190字** | 175字 |
| property_send_widen | **170字** | **112字** |
| property_check_result_unavailable | 121字 | **90字** |

目指す長さ:
- 実送信の2通目 1,419通: 中央値 **120字・4行**
- **成約した会話の2通目 114通: 中央値 108字・3行**（25% 65 / 75% 140）
- 分布: 0〜60字 19.2% / 60〜100字 16.0% / **100〜140字 34.3%（最頻）** / 140〜180字 8.3% /
  180〜240字 6.3% / 240字〜 15.8% ＝ **140字未満が69.5%**

### 入れたもの（`app/lib/template-length.ts`・純関数・テスト21件）
- 目安 **100〜140字・3〜5行**／**上限180字**（実送信の83.8%が収まる）
- 指示には実測の数字（成約108字・3行／140字未満69.5%）と**長くなる原因の名指し**を入れる:
  「オススメポイントを箇条書きで並べ直さない＝それは1通目の役目」「次の一歩1つだけ」
- **縛らない種類**を先に決める: `condition_hearing`（実測113字だが**9行**）／
  `application_push_format`（230字）／`application_format`／`document_request`
- 種類が分からない時は**縛る**（長い方に倒さない）
- 生成後は `checkLength` で**測ってログに残すだけ**（長さで切ると文が壊れるので切らない）

### YUMA で効果を確認
```
直す前: 179字 → 直した後: 126字・4行
繰り返し3回: 94字・3行 ／ 88字・3行 ／ 139字・4行 ＝ 全部基準内（成約データの帯）
```

テスト 133ファイル全 PASS・型エラー0。
---

## 2026-09-20 追記: 2通目の質は「返信率」で測る（長さは結果）

竹内「長さで文を切るのではなくて質を上げるイメージ。**AIX の文が長いので、そこで終わったら返信帰ってきにくい。
AIX テンプレートは要点絞ってるから返信しやすいお客さんが**」「返信や訴求の為」

### ⚠ 全体で測ると仮説と逆に出る（種類別に割ること）
`scripts/audit-second-message-reply.ts`（120日・72時間以内・1,646件）:
全体は 1通目だけ 85.8% / 2通目あり 76.8% で**逆**。だが待ち合わせ（100%）・物件確認した（89.7%）が
「1通目だけ」に偏っているだけだった。**種類別に割ると仮説どおり**:

| AIX | 1通目だけ | 2通目あり |
|---|---|---|
| 物件オススメ | 50.0%（2/4） | **64.4%**（324/503） |
| 物件ピックアップ | 61.7%（29/47） | **74.1%**（232/313） |
| 申込へ！ | 75.0% | **90.2%** |
| ヒアリング | 0.0%（0/2） | **84.6%** |

＝ **1通目が長い物件系ほど、2通目が返信を引き出している**。

### 「質」の中身（2通目のある1,343件・全体の返信率76.8%）
| 形 | 返信率 |
|---|---|
| **100〜140字** | **81.0%**（462件） |
| 0〜60字 / 60〜100字 | 79.2% / 78.6% |
| 140〜180字 | 68.8% |
| **240字〜** | **67.1%**（213件） |
| **箇条書き（・2行以上）** | **63.9%**（294件・全体より13pt低い） |
| 内覧の誘導 / 申込の誘導 | 82.3% / 81.6% |
| お気軽に / お申し付けください / 何卒 | 89.5% / 90.0% / 97.2% |

→ 長さは結果で、原因は**1通目で既に送った箇条書きを2通目で並べ直していること**。

### 直したもの
`template-length.ts` の指示を**長さの制限から目的に書き換え**:
「1通目は情報が多くそこで終わると返信しづらい。この2通目は**返信をもらうため**と**訴求のため**の1通。
要点を1つに絞って返事のきっかけを作る」を先に置き、実測の返信率を根拠として添える。
書く中身も明示: ①1件に絞った推しどころ1文（1通目に無い切り口）②次の一歩の誘い1文③気軽に返事できる締め1文。
`checkLength` に `bullets` を足し、箇条書き2行以上も基準外として記録（本文は切らない）。

### YUMA（3回）
82字・3行 ／ 145字・4行 ／ 143字・4行 ＝ 全部基準内・**箇条書き0**。
締めに「いつでもお気軽にお申し付けください」「気になる点あればいつでもお気軽にご連絡ください」が入った。
- [ ] **要観察**: 1回だけ「追加でお探ししたお部屋になりますので、！！」と不自然に短い文（82字）が出た
---

## 2026-09-20 YUMA 検証: 2通目を成約データの型に合わせる（1通目用の骨格が効いていた）

竹内「YUMA でテストして確認おねがい。設計知見と協力して実際の成約データや直近の文のようになっているか確認」

### 基準（`scripts/audit-second-message-style.ts`・180日・2通目1,422通）
長さ: 全体120字・4行 ／ 直近30日120字・4行 ／ **成約108字・3行**

| 要素 | 全体 | 直近30日 | 成約 |
|---|---|---|---|
| 名前呼びかけ | 34.1% | 31.9% | 35.1% |
| 物件名・号室 | 39.9% | 43.9% | 36.0% |
| 条件の復唱 | 38.3% | 36.5% | 30.7% |
| 箇条書き | 21.7% | 21.6% | 20.2% |
| オススメの一言 | 16.9% | 15.4% | 13.2% |
| 内覧の誘い / 申込の誘い | 7.2/5.6% | 8.2/4.6% | 6.1/**8.8%** |
| 気軽に言ってもらう締め | 1.6% | 2.8% | **0.0%** |
| 絵文字 / ！！ | 57.5/61.5% | 63.0/64.2% | 51.8/64.9% |

成約データの実物（＝手本）:
「三宮まで5.6キロとなりますが、**かなりオススメ出来るお部屋が募集に出ました！！**」
「礼金が必要となりますが、…**私個人的には物件としましては、ビーハイツ北野がオススメです！！**」
「8月末までにお申込した場合貸主のキャンペーンで初回保証料・鍵交換費用が免除となります！！」
→ 書いているのは**スタッフの見立て**。物件情報の要約ではない。

### 見つけた問題: 申込の誘導が100%（実送信8.8%）
YUMA で8通生成したら8通中7通が「お気に召されましたらお申込みしお部屋抑えさせて頂きます」で終わり、
「他のお客様からお申込みが入る可能性もございます」という**希少性の煽り**まで出た。

**根本原因**: プロンプトの骨格が**1通目用**で、4重に CTA を要求していた:
1. 「文章構造の原則」5段落構成（1=今回何を送ったかの宣言／2=設備／3=立地／4=費用／**5=CTA**）
2. 「この種別の書き方」（CTA は「お気に召されましたらお申込みし…」）
3. 「CTA強度の上書き」
4. 「【必ず守る2点】①段落構成に従う」

→ 2通目の上書きを**前に置いても効かず**（100%→88%）、**最後に置いて初めて効いた**（→25%）。

### 直したもの
1. `aix-chain-note`: 1通目がある時＝2通目と分かるので、**上の4つを名指しで上書き**する段落を追加
2. `aix-template-generate`: その上書きを `userPrompt` の**最後**に置く
3. `template-length`: 指示を成約データの実物から書き直し（スタッフの見立て・毎回の申込誘導を止める・煽り禁止）
4. **`normalizeBannedPhrasing` をテンプレートにも配線**（返信生成・AIX 本体にはあったのに漏れていた）
   → 「夜分に失礼いたします！！」「承知いたしました！！」が消えた
   （2026-09-20 竹内「夜分に失礼いたしますは入れなくて大丈夫」＝ `keepNightGreeting: false` で正しい）

### YUMA 再検証（4場面×2回）
| | 直す前 | 直した後 | 成約 |
|---|---|---|---|
| 申込の誘導 | 100% | **25%** | 8.8% |
| お気に召されましたら | 63% | 13% | 9.6% |
| オススメの一言 | 0% | **13%** | 13.2% |
| 内覧の誘い | 0% | **13%** | 6.1% |
| 長さ | 142字・4行 | **118字・4行** | 108字・3行 |
| 180字超え | 1通 | **0通** | – |
| 禁止語（夜分・承知） | 2件 | **0件** | – |

### 残る差（要観察）
- [ ] 名前呼びかけ100%（実送信35.1%）・絵文字100%（51.8%）・！！100%（64.9%）＝ スモラの文体なので許容範囲だが多め
- [ ] 条件の復唱0%（30.7%）・物件名13%（36.0%）＝ 短くなった分。成約データにはもう少しある
- [ ] YUMA の会話履歴が「203号室の申込中」で埋まっており、1通目（見積書・物件確認）と噛み合わない生成が出た。
      本番は履歴と1通目が一致するので要観察だが、**会話履歴の方が1通目より強い**傾向は残っている
---

## 2026-09-21 2通目の残る差＋抜け・エラーの徹底テスト

竹内「残る差もテストして改善する。生成される文に抜けやエラーがないかも合わせて確認。徹底的にテスト」

### 残る差を直した（`scripts/yuma-second-style-test.ts`・4場面×4回＝16通）
| 差 | 原因 | 直した結果 |
|---|---|---|
| 名前呼びかけ100%（実送信35.1%） | userPrompt「②呼びかけは実名のみ」を**毎回呼びかけると読んでいた** | 2通目だけ「②呼びかけ**を入れる場合は**実名のみ」に → 88% |
| 条件の復唱0%（30.7%） | 「並べ直さない」を**触れてはいけない**と読んだ | 「禁じているのは『・』で並べ直すこと。文の中で1つ触れるのは実送信どおり」→ 25% |
| 物件名13%（36.0%） | 同上 | 実測の割合を見せる → 19〜50% |
| CTA 0%（申込8.8%・内覧6.1%） | 「毎回は付けない」を**付けるな**と読んだ | 「付けてはいけない訳でもない。約7通に1通」→ 内覧13% / 申込38% |

### 抜け・エラーの点検で**本物の不具合**を1件発見
16通中1通に **AI の思考過程がそのまま**出た:
「今回1番手申込中（203号室）で…2通目は、営業ではなく**申込・審査状況への配慮**を優先すべき場面です。」
→ 竹内さんの絶対ルール「AI の作業メモは下書き欄に絶対入れない」に反する。

**原因**: `isNotACustomerReply` / `stripMetaNarration` が**テンプレート生成に配られていなかった**
（返信生成・AIX 本体 finalize には入っている。`normalizeBannedPhrasing` と同じ漏れ）。

**この経路で1日に3本の漏れが順に出た**:
1. `stripWaited`（9/18 に配線）
2. `normalizeBannedPhrasing`（夜分に失礼・承知いたしました）
3. `isNotACustomerReply` / `stripMetaNarration`（作業メモ）
→ **経路 × 出口関数の表**を作って空欄を潰すのが速い。率では埋もれる（16通中1通）ので**実物を読む**。

**直し**: 行ごと落とす／マークダウン太字を除去／全部が作業メモなら `ok:false` で返す
（画面のエラー表示に出る＝入力欄には1文字も入らない）。

### 最終確認（16通）
```
失敗 0通 ／ **あってはいけない形 0件** ／ 途中終わり 0通 ／ 壊れた接続 0通
長さ 111字・3行（成約108字・3行） ／ 180字超え **0通** ／ 箇条書き **0%**
```
見た形: プロンプトの見出しの写し・伏せ字・作業メモ・できない宣言・お待たせ・承知いたしました・
夜分に失礼・希少性の煽り・マークダウン・スタッフ名で呼びかけ・会社名の名乗り・1〜3文字・行の重複

### 要観察（プロンプトの微調整はここで止める）
- [ ] 申込の誘導38%・お気に召されましたら50%（成約8.8%・9.6%）＝ CTA を緩めた反動。
      **0%→31%→38% と振り子**になっている。LLM は「毎回は付けない」を「付けるな」、
      「付けてよい」を「毎回付ける」と読むので、**中間は言葉で作れない**。実運用のログで見る
- [ ] 名前呼びかけ88%・絵文字100%・！！100%（実送信35.1%・51.8%・64.9%）＝ スモラの文体の範囲
- [ ] YUMA の履歴が「203号室の申込中」で埋まっており、1通目と噛み合わない生成が出ることがある
---

## 2026-09-21 CTA は「お客様の反応 × AIX の種類」で決める（振り子を止めた）

竹内「付けるかはブレインが判断する。お客さんの反応見て刺さっているなら、誘導する。成約データや直近の会話を見て分析する」

### purchase_signal_level は使わない
設計知見「peak は『申込しそう』ではなく『申込した』を言っていた」＝ 最初の peak より前に申込済みが
10件中8件（中央値 -8.4日）。段階としても機能せず（strong 7%・soft 0%）、判定がある会話も49%。
→「刺さっている」は `classifyCustomerResponse`（直近のお客様の発言の決定論分類・返信生成と同じ関数）で見る。

### 実測（`scripts/audit-cta-trigger.ts`・180日・1通目→30分以内の2通目 **1,424組**）
全体の CTA 率 **12.7%**（内覧102 / 申込79）

| お客様の反応 | 件数 | CTA | 内覧 | 申込 |
|---|---|---|---|---|
| **positive** | 72 | **30.6%** | 29.2% | 1.4% |
| question | 320 | 19.4% | 9.7% | 9.7% |
| ack_only | 438 | 8.4% | 4.1% | 4.3% |
| **concern** | 31 | **3.2%** | 3.2% | 0% |
| **condition_change** | 94 | **1.1%** | 0% | 1.1% |

前向きの中身: **appraisal 45.5%** ／ **viewing_explicit 31.3%**（内覧29.9 / 申込1.5）
**成約した会話では positive の CTA 率が 60.0%**（成約全体14.9%）

| AIX | CTA | 内覧 | 申込 |
|---|---|---|---|
| 待ち合わせ | 50.0% | 50.0% | 0% |
| 内覧日調整 | 49.1% | 47.2% | 1.9% |
| 申込へ！ | 28.6% | 1.6% | 27.0% |
| 見積書送る | 22.1% | 6.3% | 15.8% |
| 物件確認した / 物件オススメ | 9.2% / 9.1% | | |
| **物件ピックアップ** | **3.0%** | | |
| **ヒアリング** | **0.0%** | | |

### 入れたもの: `app/lib/cta-guidance.ts`（純関数・テスト22件）
判断の順番（**お客様の反応が AIX の種類より先**＝竹内さんの指示）:
1. concern / condition_change → **書かない**
2. **positive → 誘う**（物件ピックアップの直後でも「内覧したい」なら誘う）
3. AIX 自体が誘わない種類（ピックアップ3% / ヒアリング0%）→ 書かない
4. AIX が誘う種類（20%以上）→ 付けてよい（内覧か申込かも実測で決める）
5. それ以外 → **soft（言い切らない）＝振り子を止める**

### 結果（YUMA）
| | 前 | 今 | 実送信 | 成約 |
|---|---|---|---|---|
| 申込の誘導 | 38% | **6%** | 5.6% | 8.8% |
| 内覧の誘導 | 13% | **6%** | 7.2% | 6.1% |
| 抜け・エラー | 0件 | **0件** | | |

お客様の反応を5通り差し替えた検証は **5/5 期待どおり**:
```
✅ 内覧したい → 誘った ／ ✅ 気に入りました → 誘った
   （「個人的にもかなりオススメ出来る物件です！！」＝成約データの型）
✅ 懸念 → 誘わない ／ ✅ 条件変更 → 誘わない ／ ✅ 相槌 → 誘わない
```

### ついでに直した: 共感フレーズ
懸念への2通目が「防犯面**気になりますよね**😌」と書いた。実測（`scripts/audit-empathy-2nd.ts`）で
AIX の2通目 **1,424通中0通**・スタッフ送信全体でも0.01%。指示に追加 →
「1階部分ですが、オートロック・防犯カメラ完備の建物となっておりますので、その点も含めて改めて確認させて頂きます」
---

## 2026-09-21 YUMA 本番検証（生成 8/8・判断 8/8・不具合 0件）

竹内「実際に YUMA でテストしてちゃんと文生成されるか、ちゃんと判断できるのか調査」

### 画面が渡す14項目を全部揃えた（`scripts/yuma-template-prod-test.ts`）
設計知見「本番検証は画面が渡すのと同じ形で渡す」。`app/page.tsx:10306` → `TemplateModal:2374` → fetch を辿って:
`actionType / actionCategory / conversationId / customerName / conversationState / recentMessages /`
`customerConditions / customerSummary / noEmoji / pendingScheduledMessages / staffMessagedToday /`
`pickupType / lastAixCheckPattern / sentMessage`
- `recentMessages` は画面が `slice(-25)` → モーダルが `slice(-15)`。形は `sender / text / imageUrl / rawCreatedAt / isAix`
- `customerSummary` は `property_customers.ai_summary` ／ `staffMessagedToday` は JST の当日判定 ／
  `lastAixCheckPattern` は直近の `aix_usage_logs`

### 結果（8場面＝1通目 × お客様の反応）
```
生成できた 8/8（失敗0） ／ 判断が合った 8/8 ／ あってはいけない形 0件
```
| 場面 | 判断 | 結果 |
|---|---|---|
| ① ピックアップ後・相槌 | ack_only → none | 誘わなかった ✅ |
| ② ピックアップ後・内覧したい | positive/viewing_explicit → push(viewing) | 誘った ✅ |
| ③ 物件オススメ後・気に入った | positive/appraisal → push(viewing) | 誘った ✅ |
| ④ 物件オススメ後・懸念 | concern → none | 誘わなかった ✅ |
| ⑤ 物件オススメ後・条件変更 | question → soft | 誘わなかった ✅ |
| ⑥ 見積書後・申込したい | other → push(apply) | 誘った ✅ |
| ⑦ 物件確認した後・質問 | question → soft | 誘わなかった ✅ |
| ⑧ 内覧日調整後・相槌 | ack_only → soft | 誘わなかった ✅ |

### 検証で見つけて直した2件
1. **誘う種類でも相槌だけなら誘わない**
   内覧日調整（49.1%）の2通目で「よろしくお願いします」だけの相槌に push が出ていた。
   1通目が「ご内覧可否確認させて頂きます」＝まだ結果が出ていない（生成側は正しく書いていた）。
   実測 ack_only は 8.4% → `resolveCtaGuidance` の分岐④に `customerKind !== "ack_only"` を追加。
2. **内覧の誘い方**（`VIEWING_CTA_FORM`）
   生成が「ご都合よろしいお日にちお伺いできましたら、内覧の日程調整させて頂きます」と書いた。
   実測（2通目1,424通）: 「ご都合よろしいお日にち」疑問形 **13通(0.91%)＝どれも候補日時とセット**（AIX の形）／
   条件節 **1通(0.07%)** ／「内覧の日程調整させて頂きます」**0通**。
   → 「お気に召されましたらご案内させて頂きます」（内覧の誘導7.2%）に寄せ、
     **日程を聞かない・候補日時を出さない**（AIX【内覧日調整】の担当）と明示。
   → 直した後: 「かしこまりました！！お気に召されましたらご案内させて頂きます😊！！」

### 測定側の誤検知も直した（教訓）
❌ が3件出たが、**2件は測定の regex が狭かっただけ**（「内覧日程調整させて頂きます」「お申込みさせて頂きます」を
CTA と認識できていなかった）。本物は1件。→ **❌ が出たらまず生成文を読む**。件数の表だけ見ると
測定の穴を実装の不具合として直してしまう。
---

## 2026-09-21 送った物件は読み取れるようになったか（効果確認）

竹内「物件ピックアップで送った物件の情報ちゃんと読みとれるようになっているのか？」

### ⚠ 全体の率で見ると「直っていない」ように見える
`line_group` 4,921件中 紐付き19件（0.4%）。だが**日別に並べると答えが出る**（`scripts/audit-prop-read-side.ts`）:

| 日付 | line_group（紐付き） | vision | aix:* |
|---|---|---|---|
| 9/18 | 946（**0**） | 47 | 0 |
| 9/19 | 896（**0**） | 49 | 0 |
| **9/20** | 24（**19**） | 66 | **3** |

**最初に紐付いた時刻 2026-09-20T12:01 以降だけで見ると 19件中19件＝100.0%**
（それ以前の4,902件は古い拡張が送った分＝紐付かないのは想定どおり）
→ **Chrome 拡張の再読み込みは効いている**。

### 書き込み側
- **物件出しツール（line_group）**: 再読み込み後 **100%**（会話ID or 物件顧客ID が付く）
- **AIX 経由（`aix:property_send` / `aix:property_recommendation`）**: 3/3 で 会話✓ 顧客✓ 号室✓
  （例: マンションブランドモナーク 203 ／ メゾン泉大津パーフェクト 302 ／ ジーメゾン泉大津ペルフェット 302）

### 読み取り側 — **100%**
本文に物件（🌟・号室）が出ている会話 **67件のうち、`sent_properties` からも引ける会話は67件（100%）**。
`conversation_id` と `property_customer_id` の**両方**で引くと、直接引けない分（4件）も辿れる。

### 残る課題
- [ ] **`recruitment_status`（退去予定）が 0%**。`log-aix-usage` に `prop_statuses` が渡るのは
      `property_check_result` だけで、物件ピックアップ／オススメの画面は渡していない
      （前の測定「物件ピックアップ系の `property_names` は 0%」と同じ理由）。
      竹内さんの「文生成される部分毎回直さなくて済む（退去予定物件の部分等）」はここが埋まってから
- [ ] 重複チェックが効くのは紐付きがある行だけ（直近14日で10.6%）。今後送る分は100%紐付くので上がっていく
---

## 2026-09-21 退去予定・条件を画像から読んで保存＋送る前の重複警告

竹内「退去予定のところも可実装／拡張の読み込みではなくても物件ピックアップから送る際に、前に送った物件が
含まれていないか確認できるようになっているのか／退去予定の物件を判断や、条件（家賃や敷金礼金）を広げているのか
物件ピックアップで文生成する際に画像を読み取ってそこから文はつくられているか」

### 調査で分かったこと
AIX【物件オススメ】は**既に画像を読んで文を作っている**（`aix/action:1920` で画像必須）。
退去予定の読み取りルールもプロンプトにあった:
「備考欄の**解約予定／退去予定／解約日**が退去予定日。**現況／入居時期**は退去後に入居できる日なので使わない」
→ 問題は**読んだ結果を保存していない**こと。次の文生成では毎回読み直しになっていた。

### ① 退去予定・条件を読んで残す
`property-image-read`: 物件名・号室だけ → **募集状況・退去予定日・賃料・敷金・礼金**も読む
- 募集状況の語彙は `sent_properties` と同じ4つ（`open` / `move_out_planned` / `under_construction` / `occupied`）
- 退去日の線は AIX【物件オススメ】のプロンプトと同じ（備考欄の解約予定日・現況欄は使わない）
- **読めない項目は null のまま**（0 に丸めると「敷金0円」と区別が付かない）
- `resolveReadProperty` を総称型にして、**照合で名前だけ寄せて他の項目は残す**
`send-line-message`: `recruitment_status` / `recruitment_checked_at` / `rent` も保存
→ **次に文を作る時は画像を読み直さなくても退去予定・家賃が分かる**

### ② 送る前に重複を警告（Chrome 拡張に依存しない）
`aix/action` の入口で1回だけ `sent_properties` と照合し **notice** で返す（本文は書き換えない）。
対象: `property_send` / `property_recommendation` / `property_search` /
`property_send_new_arrival` / `property_send_widen` / `property_check_result`

⚠ **照合の材料は「生成文」ではなく「入力」から取る**
物件ピックアップの本文には `stripPropertyNameFromPickupLine` が物件名を入れないので、
生成文を見ると物件が1件も出てこない（YUMA 検証で実際に見落とした）。
`base_message` / `property_names` / `property_name` を混ぜて照合する。

⚠ **出口が2つある**
`finalizeResponse`（早期 return 用）と**最終の `NextResponse.json`（6783行）**があり、
物件ピックアップは後者を通る。3か所に足しただけでは載らなかった。
ログで「判定は出ている（`aix:duplicate-property`）／応答の notice が空」と分かって特定できた。

### YUMA 検証（`scripts/yuma-duplicate-notice-test.ts`）— 3/3
```
✅ 前に送った物件が含まれる → 「⚠ 以前にお送りした物件が含まれています: ZZ重複テスト館 502号室（2026-09-20に送付済み）」
✅ 初めての物件だけ        → 注意なし
✅ 同じ建物の別の部屋（601）→ 注意なし
```

### 踏んだ罠（次に同じ事をする人へ）
PowerShell の `WriteAllLines` でファイルを書き直すと**全体が CRLF になる**。
`aix-system-blocks.test.ts` は route.ts のソースを `\n\n` で検査しているので落ちる。
書き戻す時は `WriteAllText` ＋ LF に統一すること。
---

## 2026-09-21 直前に自分が送った文の焼き直しを止める（竹内さんのスクショ）

竹内さん（スクショ: ゆーたさん 13:39 の実送信）
> 生成した文は送った内容と同じ内容を再度送っていた形となるので、これを防ぐ。
> 全く同じ内容いれたら文がおかしいので、ここの根本的な原因を見つける。
> これ今日の改善前なんやけど、このように全く同じようなLINEが生成されないようにはなってるんかな？

### 答え: なっていなかった（YUMA で再現した）

```
直前送信: はい！！／その間も…気になる点出てきましたらお気軽にご質問ください😊！！／何卒よろしくお願い致します！！
お客様  : はい！ありがとうございます
生成文  : はい😊！！／気になる点等出てきましたらいつでもお気軽にご連絡ください！！／何卒よろしくお願い致します！！
```
「ご質問ください」→「ご連絡ください」に言い換えただけで中身は同じ。
見積書の後も「はい😊！！／何卒よろしくお願い致します！！」で直前と同じだった。

### 原因（2つ）

1. **お客様が返信している側の枝だけ、繰り返しを止める材料が無かった**
   `generate-reply` の `staffContextNote` は2つの枝がある。
   - `isFollowUp`（お客様がまだ返信していない）→「前の返信で伝えた内容を絶対に繰り返さない」**あり**
   - それ以外（お客様が返信した）→「会話の流れを引き継いで自然な続きを」だけ **無し**
   実測も同じ向き: 焼き直し率は **返信あり 18/1515=1.2% ＞ 返信なし 3/436=0.7%**

2. **通常返信は捨てた下書きがどこにも残らない**
   AIX は `aix_generate_log` に生成のたびに残るが、通常返信は `conversations.ai_draft` を上書きするだけ。
   `ai_reply_examples` は「送った時」に作られるので、残るのは**採用された下書きだけ**。
   竹内さんが画面で見て指摘する文はたいてい捨てた物なので、実測には出てこない。

### 実測（scripts/audit-repeat-previous.ts・直近180日）

| 物差し | 実送信の連続2通 | 生成（送った下書き） |
|---|---|---|
| 述部が全部同じ（焼き直し） | 12/1209 = **1.0%** | 21/1951 = **1.1%** |
| 全文の近さ ≥ 0.70 | 9/432 = **2.1%** | 14/1954 = **0.7%** |

⚠ **最初 41% という数字が出たのは測り方の誤り**。`ai_reply_examples.created_at` は送信後の記録なので、
「created_at より前の最後のスタッフ送信」を素直に引くと**その下書き自身が送られた物**を拾う。
除外の条件3つ（sent_reply 一致・本文一致・20分窓）を入れて 1.1% になった。

### この場面で実際のスタッフは何をしているか（scripts/audit-after-ack.ts）

「スタッフが締めを送る → お客様が短いお礼・了承だけ返す」96件:
- 返信した **52.1%** / 返信しない **47.9%** → **過半数の線が引けない**ので「下書きを出さない」は必須にできない
- 直前送信に「足せる具体」が有る/無いで割っても 52.6% / 51.7% で変わらない
- 返信した時: **中央値 54字・3行**
- 述部の1位「よろしくお願い致します」15件・2位「お気軽にご連絡ください」13件 ＝ **定型の締めは繰り返すのが普通**
- 良い返信と焼き直しの差は**固有の1つ**を足しているか
  （8/9日当日は／明日16:00にJ's Gardenで／あんしん+住道矢田08のお部屋、／7月20日に…ピックアップし）
- 純粋に「はい＋定型」だけも 12件中2件ある → **禁止にはできない**

### 直した形（app/lib/previous-send-note.ts・テスト34件）

`buildPreviousSendNote(直前のスタッフ送信)` を **userPrompt の一番最後**に置く。

- 締め → **言い回しは渡さず種類の名前だけ**（ご査収の依頼／ご連絡のお願い／お願いの挨拶／お返事待ち／ご検討のお願い／サポートの申し出）
- 足せる具体（日程・時刻・物件名・号室）→ **名指しで渡す**（写してほしい物だから）
- 具体が**有る時だけ**「1文だけ足す」と言う。無い時は「開口語1行＋一言で終える・履歴に無い事を書かない」
- 出口（本文の書き換え）は作らない — 実送信に1.0%の正当な焼き直しがあり誤削除0にできない

### 直す過程で踏んだ罠（全部 YUMA の実測で分かった・次に同じ事をする人へ）

| やった事 | 結果 |
|---|---|
| 締めを**引用して**「繰り返すな」と渡す | ③が「お手隙の際にご査収ください／何卒よろしくお願い致します」の**丸写し**に（改善前より悪化）。禁止の言葉より目の前の本文が効く |
| 直前送信の行（staffContextNote）に添える | 届いてはいた（staffContext 246→601字）が①は変わらず。**後続の骨格に負ける** → userPrompt の最後へ |
| 「具体を1文足せ」と常に言う | 足す物が無い①で「書類お送りいただきありがとうございます！！」という**起きていない事**を作った → 条件で分けた |

### 本番検証の作法（scripts/yuma-repeat-test.ts）

- **generate-reply を直接叩かない**。DB の古い AIX 判断（`suggested_aix_meta.action`）がそのまま本文になる。
  実際、6場面すべてで「お電話大丈夫です！！」が出た（＝`AIX_ACTION_REPLY_DIRECTION.phone_call` の受付例文）。
  本番は line-webhook → **generate-draft-bg-async**（ブレイン→生成）なのでこれを叩く。body は `{ conversation_id, source:"direct" }`。
- 前提を作る: `last_sender='customer'` / `ai_draft=null` / `draft_attempted_at=null`
- 待つ: `conversations.ai_draft` をポーリング。**カラム名は `suggested_next_aix`**（`suggested_aix` は存在しない。
  間違えると data が null になり、下書きは保存されているのに「出なかった」と出続ける）
- **`suggested_aix_meta` を null にしない**。消したら6場面とも `property_send` と判断されて下書きが1通も出なくなった
  （ブレインは前回の判断の上に積む作り）

### 物件名の抽出で踏んだ罠（scripts/audit-previous-send-note.ts・実送信12,093通）

直した前は40件が物件名ではなかった:
- 前置きごと拾う「お送りさせて頂きましたお部屋の中でも特にジェントリー3」22件
- 述語の断片「てご案内可能」39件
- **署名の人名「代表者 〇〇 〇〇」15件（個人情報）**
- 日付「9/15(火)」8件
- 設備の説明「お風呂部分　140cm」→ 号室=140号室

直した3点 → **0件**:
1. 号室が明記された行か、🌟【 で始まる物件カードの行だけを取る（目印も号室も無い行は捨てる）
2. 名前の前置きは最後の区切り語（中でも特に／中でも／特に／お部屋／ました／ます／です／、。！）より後ろだけ
3. 述語・敬語・署名・設備・数字だけは捨てる

### 新しい道具

- `app/lib/phrase-shape.ts` に **`messageSimilarity(a, b)`** を足した（マスク後の2文字かたまりの Dice）。
  述部の集合だけだと言い換え（ご質問→ご連絡）を見逃すので併用する。線は 0.70（実送信2.1%・生成0.7%）。
- 監査: `audit-repeat-previous.ts` / `audit-after-ack.ts` / `audit-previous-send-note.ts`
- 本番検証: `yuma-repeat-test.ts`

### A/B で効果を確かめた（scripts/yuma-repeat-test.ts REPS=3・場面①②③）

**1回ずつでは判定できない。** 最初 6場面を1回ずつ回して「改善前 焼き直し1件／改善後 3件」と出たが、
同じ場面をもう一度回すと結果が変わった＝生成のばらつきに埋もれていた。
`PREV_SEND_NOTE=off`（app/api/generate-reply/route.ts のスイッチ）で材料を止めた群と比べた。

| | 材料なし（off） | 材料あり |
|---|---|---|
| 直前との近さ 平均 | **0.577**（6件） | **0.388**（7件） |
| 焼き直し（述部が全部同じ） | 3/6 = 50% | 2/7 = 29% |

場面①（竹内さんのスクショと同じ形）が一番はっきりした:

```
材料なし: 3回とも一字一句同じ
  「はい😊！！／気になる点等出てきましたらいつでもお気軽にご連絡ください！！」（近さ 0.53 ×3）
材料あり: 3回とも違う
  「はい😊！！／何かご不明な点等ございましたらいつでもお気軽にご連絡ください！！」（0.33）
  「はい😊！！／気になる点等出てきましたらいつでもお気軽にご連絡ください！！」（0.53）
  「はい😊！！／ご確認いただきありがとうございます！！／何卒よろしくお願い致します！！」（0.37）
```

### 効く場面と、まだ残る場面

| 直前送信 | 結果 |
|---|---|
| **具体がある**（日程・時刻・物件名） | ✅ 効く。④は「はい😊！！／当日は現地にてお待ちしております！！」（近さ 0.14） |
| **締めだけ**（①②③・スクショはここ） | △ 減りはするが、まだ締めをなぞる回がある |

後者が残るのは、**書く材料が本当に無い**から。実送信でもこの場面は **47.9% が無返信**。
プロンプトで押すと今度は作り話に逃げる（実証済み: 「書類お送りいただきありがとうございます！！」）。

⚠ **残っている判断（竹内さん）**: この場面で**下書きを作らない**（または「返信不要」を出す）に倒すか。
実送信は 52.1% 返信 / 47.9% 無返信 で**過半数の線が引けない**ため、こちらでは決められない。
ステータス別・時刻別でも割れなかった（scripts/audit-after-ack.ts ①-2〜①-4）。

### 測り方の注意（次にこの検証をする人へ）

- **同じ場面を 1回しか回さない結果で良し悪しを言わない**。`REPS=3` 以上にして平均で見る。
- 焼き直しの判定は**誤警告が出る**。⑤「明日午前中のご連絡お待ちしております」は、
  述部が直前と同じ（お待ちしております）なので ❌ になるが、中身（明日午前中）は新しく**正しい返信**。
  件数だけでなく本文を読むこと。
- YUMA はブレインが `property_send` を出す回があり、その時は下書きが作られない（reply_mode=aix）。
  A/B で件数が揃わないのはこれ。

---

## 2026-09-21 ② 完全に締まっていたら下書きを作らない（竹内さんの判断）

竹内「文締めることなくて完全にしまってたら返信しなくて大丈夫」

プロンプト側の直しは3回とも行き止まりだった（締めを引用→写す／置き場所を前→効かない／具体を足せ→作り話）。
**書く材料が本当に無い**場面なので、下書き自体を作らないことにした。

### 判定（`app/lib/previous-send-note.ts` の `shouldSkipDraftAfterClosing`）

4つ全部そろった時だけ止める（1つでも欠けたら作る＝**迷ったら作る側**）:

1. 直前のスタッフ送信が締めの文で終わっている（`classifyClosings` が1つ以上）
2. 直前の送信に「次にこちらがする事」の宣言が無い（`PENDING_PROMISE_RE`）
3. 直前の送信に足せる具体が無い
   ⚠ **日付だけは数えない**（「本日お時間頂きありがとうございました」の「本日」は済んだ事）。
   確定した予定は実データでは必ず時刻か場所が付く（「9/8 15:00にウェルスクエア…」）
4. お客様の返事が短いお礼・了承だけ（`isShortAckOnly`。質問・条件が入っていたら作る）

### 実測（`scripts/audit-skip-draft.ts`・直近180日・申込以降の会話を除く）

| | |
|---|---|
| お客様の発言 | 3,017回 |
| 止まる | **32回（1.1%）** |
| うち3時間以内にスタッフが返信していた | 20回（62.5%）← 手で書くことになる |
| うち返信していなかった | 12回（37.5%）← 止めて正解 |

作る理由の内訳: お客様の返事に中身がある 85.6% ／ 未履行の約束がある 10.7% ／ 締めで終わっていない 2.3%

### 印は `[返信不要]`（`app/lib/draft-text.ts`）

⚠ **4か所に配らないと固まる**（`[AIX誘導中]` と同じ）:
1. `draft-text.ts` の `DRAFT_SENTINELS`（画面と自動送信が通る）
2. `auto-reply-policy.ts` の `SENTINEL_RE`（自動送信の歯止め）
3. `generate-draft-bg-async` の `already_has_draft` 判定
4. `generate-draft-bg-async` の atomic claim の `.or()`（次のお客様の発言で作り直せるように）

加えて `page.tsx` で「準備中…」を解除する（`isDraftSentinel`）。

### 置き場所はブレインの後

同期のプリチェックに置くと安いが、**ブレインが走らないので AIX の提案も出なくなる**。
`reply_mode=aix` の判定の直後に置き、止めるのは下書きだけにした。

戻す時は `SKIP_CLOSED_DRAFT=off`

### YUMA 検証（`scripts/yuma-no-reply-test.ts`）— 4/4

```
✅ 竹内さんのスクショの場面（締めだけ→短い了承）        → [返信不要]
✅ 見積書の後→お礼                                    → [返信不要]
✅ ピックアップの約束が残っている→了承                  → 下書きを作った
✅ 締めだけでもお客様が質問している                     → 作った（AIX誘導）
```

---

## 2026-09-21 ③ API 費用の調査と、見つかった本番のエラー

竹内「昨日なんでこんなにAPI消費したんかな？テストでの量が原因なのかな？／なにかエラー起きている部分あるのか」
（画面: Claude Console 9/20 UTC 請求合計 $37.04・月内最高）

### 結論: テストが原因ではない。ツールの使用量はその日が**直近で最少**だった

入力換算トークン（単価に頼らない物差し・UTC）:
```
9/15 15.85M (1089回)   9/18 14.63M (1373回)
9/16 16.62M (1464回)   9/19  8.56M (1623回)
9/17 14.70M (1353回)   9/20  7.14M ( 920回) ← 画面では最高額の日
```
- 9/20 の env 別: production 7.10M(838回) / **local（＝テスト）1.18M(82回)＝17%**
- 9/20 のエラー: **0件**（9/15〜17 は 5/3/4件）。1会話への集中も無し
- トークン0の行・ストリーミングの取りこぼしも 0件（記録は取れている）

**差はツールの外**。決め手は「画面に **Claude Sonnet 4.6**（$0.02）の行があるが、ツールは直近10日で一度も呼んでいない」＝
同じキーを別の場所からも使っている（Console の注記「APIとコンソール両方のトークン使用量を含みます」）。
→ 竹内さんに: Console で APIキーのフィルタを外して**キー別**に見ると切り分けられる。

### 見つかった本番のエラー（Vercel runtime errors）

**`/api/cron/rule-organize`（毎週日曜21:00）が毎週まるごと無駄になっていた**
```
21:01:27  stop=end_turn    出力3999/4096  ← これだけ成功
21:02:07〜21:05:29  stop=max_tokens 出力4096/4096 ×6回  ← JSONが切れて丸ごと破棄
→ そのあと 300秒でタイムアウト（Step5 の反映に到達せず）
```
直した3点:
1. `max_tokens` 4096 → **8192**
2. `app/lib/json-array-salvage.ts` の `parseJsonArrayLoose` で**完結している要素だけ拾う**（テスト11件）
3. 締め切り **230秒**でバッチを打ち切り、読めた分を必ず Step5 に渡す
   ＋ `judged` / `truncated_batches` / `unprocessed_rules` をログと戻り値に出す（黙って0件で終わっていたのが分からなかった）

**他にも出力が上限で切れている経路がある**（直近10日 715/7,971回＝9%）:
```
33回  99k  /api/analyze-applying          claude-sonnet-5
508回 51k  /api/suggest-next-action       claude-haiku-4-5
73回  29k  /api/log-aix-usage             claude-haiku-4-5
11回  10k  /api/learn-closing-pattern     claude-opus-5
```
→ 未着手。`stop_reason=max_tokens` を監査で定点観測する（`scripts/peek-alt-provider.ts` ③）。

### 費用の調べ方（次に同じ質問が来た時）

`llm_usage_logs` に費用の列は無い。`llm_usage_daily.est_usd` の定義をそのまま使う:
```
input_equiv = uncached + write_5m×1.25 + write_1h×2.0 + cache_read×0.1 + output×5
est_usd     = input_equiv × 入力単価/1e6   （Sonnet5 $3 / Haiku4.5 $1 / Opus5 $15）
```
⚠ 請求画面は **UTC**、`llm_usage_daily.day_jst` は **JST**。9時間ずれるので必ず揃える。
道具: `scripts/audit-cost-0920.ts`（日別・経路別・会話別・エラー・キャッシュ・モデル別）

---

## 2026-09-21 ④ 9/20 の費用を「比」で測り直した／自動返信を DeepSeek へ／開口語の衝突／何卒・改行

### A. 9/20 の費用（竹内「これはテスト以外考えられない」）

額の直接比較では単価の推測がずれて進まなかった。**比**で見たら出た。

| 日(UTC) | ツールの記録 | 請求画面 | 比(画面/ツール) | local(テスト)の割合 |
|---|---|---|---|---|
| 9/15 | $43.91 | $30 | 0.68 | 0.0% |
| 9/16 | $44.40 | $29 | 0.65 | 0.0% |
| 9/17 | $39.01 | $25 | 0.64 | 0.0% |
| 9/18 | $38.79 | $25 | 0.64 | 0.0% |
| 9/19 | $21.11 | $13 | 0.62 | 0.0% |
| **9/20** | $20.60 | **$37.04** | **1.80** | **14.0%** |

- 9/20 以外の比は 0.62〜0.68 で安定 → **記録の作り方は毎日同じ**
- 9/20 だけ 1.80 ＝ **平常の2.8倍**
- 平常の比で換算すると **ツールで説明できるのは $13.34／画面 $37.04 → $23.70 がツールの外**
- ローカル実行（＝ localhost の dev サーバーを叩いたテスト）は **82回・$2.89**
  内訳: generate-reply $2.34(64回) / aix/action $0.38(14) / bg-async $0.18(4)
  時刻(UTC): 1時 $1.50 / 2時 $0.23 / 5時 $0.15 / 23時 $1.02

**結論**: 9/20 に異常はあった（竹内さんの見立ては正しい）。ただしそれは
**ツールの本番動作でもローカルのテストでもなく、ツールの外**。
このキーをツール以外から使っているのは Claude Code（開発）か Anthropic Console。
画面に **Claude Sonnet 4.6** の行があるのにツールは10日間で一度も呼んでいない、が動かぬ証拠。

⚠ 記録に残らない経路: `scripts/audit-vision-*.ts` `verify-deepseek-vision.ts` `compare-models.ts` は
dev サーバーを通らず直接 api.anthropic.com を叩くので `llm_usage_logs` に1行も残らない。
規模（画像20枚前後・max_tokens 200〜900）からは $1 に届かない見込み。

道具: `scripts/audit-cost-ratio.ts`（画面の値は CONSOLE に手で入れる）

### B. 自動返信を DeepSeek へ（竹内の判断）

`llm-alt-provider` の `allowAutoSend` の既定を **false → true** に反転。
Vercel の環境変数は権限が無くて設定できない（403）ので、環境変数では開けられなかった。
設計知見「環境変数を入れなくても正しく動く既定値にする」に従いコードの既定を変えた。

**戻す時は `LLM_ALT_AUTO_SEND=off`**

歯止めは外していない:
- 回るのは `LLM_ALT_ACTIONS` に書いた経路だけ
- 申込以降（`DRAFT_SKIP_STATUSES`）は回らない
- 失敗したら Anthropic にフォールバック（`LLM_ALT_FALLBACK=off` で止められる）

⚠ これで減るのは**ツール側**（1日 $13 前後のうち返信生成の分）。9/20 の跳ね（$23.70）はツールの外なので防げない。

### C. なぜ「かしこまりました」に直らなかったか（final-check）

**タイミングの問題ではなかった。2つの仕組みが正面衝突していた。**

```
enforceOpening（greeting.ts・竹内 2026-09-12 あや事例）
  → お客様が条件フォームを送ったら、先頭に「ご条件お送り頂きありがとうございます😊！！」を必ず足す
final-check の CONDITION_OPENING
  → 「条件提示の場面の開口語は かしこまりました！！ 一択です」と指摘する
```

後処理が必ず勝つので、この指摘は**永久に直らない雑音**だった（竹内「これなら最終チェックの意味がない」）。

実送信で数えると、そもそも「一択」にできる形ではない（条件フォーム直後137件）:
```
はじめまして（初回）              62.0%
〇〇お送り頂きありがとうございます系 20%前後
かしこまりました                   8.8%
```

→ **検査の側で「自分の仕組みが足した行」を免除**した（`isConditionFormThanksOpening`）。

### D. 「何卒よろしくお願い致します」の有無（実送信12,095通）

全体 **5.5%**（661/12,095）。場面でまったく違う:

| 場面 | 率 | 件数 |
|---|---|---|
| 内覧の待ち合わせ | **64.3%** | 90/140 |
| ピックアップの約束 | 22.6% | 168/743 |
| その他 | 11.1% | 143/1293 |
| 短い返し | 9.0% | 99/1100 |
| 内覧の案内 | 8.5% | 69/813 |
| 確認の約束 | 6.8% | 38/555 |
| 申込 | 3.7% | 23/627 |
| 見積書 | 2.0% | 17/861 |
| 物件・書類の送付（ご査収） | 1.3% | 12/945 |
| 物件カード | 0.3% | 2/671 |
| 画像・URLのみ | 0.0% | 0/4347 |

入れる時は **86.1% が最終行**（本文の途中に置かない）。

### E. 改行の型（実送信12,095通）

- 1行の長さ: **中央値 17字** / 上位25% 34字 / 上位10% **55字** / 上位1% 111字
- 行数: 中央値 **2行** / 上位25% 4行 / 上位10% 6行
- 空行で段落を分けている: 全体40.5%、**2行以上の文に限ると66.3%**

場面別（行数 / 空行 / 1行の字数・すべて中央値）:
```
物件カード          11行 / 5 / 25字
見積書               6行 / 2 / 18字
内覧の待ち合わせ     5行 / 1 / 20字
ご査収               4行 / 2 / 18字
内覧の案内           3行 / 1 / 26字
ピックアップの約束   3行 / 1 / 33字
確認の約束           3行 / 1 / 25字
申込                 3行 / 1 /  8字
短い返し             2行 / 0 / 17字
```

⚠ **分類の順番で数字が変わる**: 見積書の本文は「【〇〇 202号室】」で始まるので、
物件カードを先に当てると見積書が全部そちらに入る。監査と生成で**同じ順番**にすること
（`sent-shape.ts の classifySentKind` と `audit-opening-closing-newline.ts の kindOf` は同名・同順）。

### D+E の渡し方（`app/lib/sent-shape.ts`・テスト27件）

`buildSentShapeNoteAll()` を **userPrompt の一番最後**に置く（previousSendNote と同じ場所）。

- **書く前に場面を当てる関数は作らない**（当てて外すと間違った数字を渡すことになる）。
  率の表をそのまま渡して**モデルに選ばせる**。
- 実送信がほぼ0の場面（物件カード0.3%・ご査収1.3%・画像0%）だけ「付けない」と言い切る。
- 見積書は2.0%（17件）なので言い切らない（実送信に本当にある形は禁止にしない）。
- 出来た文の検査は `checkSentShape`（本文は書き換えない）。

---

## 2026-09-21 ⑤ 開口語の「一択」を廃止／final-check とブレインの連携を広げた

竹内「一択と指摘するんじゃなくて実際の成約データや直近の会話から学習して、
　　場面でいれるかどうかはブレインに判断させる。そのためにもブレインはあるのだから（文の構成等）」
竹内「ファイナルチェックのところはちゃんとブレインやAIX-METAと連携されてるんかな？」

### A. 連携されていなかった（数えて確かめた）

`scripts/audit-finalcheck-brain-link.ts`（直近30日・検査が走った45件）

| ブレインが出している項目 | 出している割合 | 検査に届いていたか |
|---|---|---|
| action | 75.6% | ✅ 届いていた |
| closing_strategy | **100.0%** | ❌ 届いていない |
| reply_direction | **97.8%** | ❌ 届いていない |
| avoid_topics | **97.8%** | ❌ 届いていない |
| recommended_tone | **97.8%** | ❌ 届いていない |
| reply_mode | **97.8%** | ❌ 届いていない |
| key_topics | 77.8% | ❌ 届いていない |

原因は `FinalCheckContext.brainMeta` の型が `{ action, enforcement_level }` しか無かったこと。
**ブレインがほぼ毎回出しているのに、検査は1つも読んでいなかった。**

直し: 型を広げ、`buildBrainBaselineNote(ctx)` に全部載せて**3つの LLM パス（rule / anomaly / context）が同じ文を読む**。
「Brain の判断そのものが誤っていると思う時は、返信ではなく Brain を直す話なので指摘しない」も明記した。

### B. 開口語の「一択」を実測で検算 → 廃止

`scripts/audit-opener-by-scene.ts`（直近180日・場面は直前のお客様の発言で決めた）

```
短い了承・お礼(343)   開口語なし49.3% / はい32.9% / かしこまりました8.7% / お世話になっております7.0%
検討中・一時保留(94)  かしこまりました35.1% / はい27.7% / 開口語なし23.4%
条件提示(129)         かしこまりました43.4% / 開口語なし27.1% / はじめまして9.3%
条件フォーム受領(176) はじめまして55.1% / 〇〇頂きありがとう14.8% / 開口語なし13.1% / かしこまりました10.8%
質問(1542)            開口語なし52.5% / かしこまりました22.8% / お世話になっております12.7% / はい9.3%
断り・キャンセル(21)  開口語なし47.6% / かしこまりました47.6%
```

**どの場面でも一番多い書き出しが過半数に届かない**（条件フォーム受領と質問を除く）。
しかも一番多いのは「**開口語なし（本題から）**」の場面が多く、一択で指定していた語ではなかった。

成約（closed_won / contract / approved）だけ・直近30日だけで見ても向きは同じ:
```
短い了承・お礼の「はい」    全体32.9% / 成約27.5% / 直近30日47.3%   ← どれも過半数に届かない
条件提示の「かしこまりました」全体43.4% / 直近30日52.6%
条件フォーム受領の同上      全体10.8% / 直近30日13.3%
```

### 直した形（`app/lib/opener-rates.ts`・テスト25件）

旧: `GRATITUDE_OPENING`「はい一択」／`CONDITION_OPENING`「かしこまりました一択」（直書き）
新: `OPENER_UNUSUAL`（severity=info）

1. **ブレインが `reply_opener` を決めていればそれに従う**（判断はブレインの仕事）
2. 決めていなければ **実送信で3%未満**の書き出しの時だけ言う
3. 言う時も**率と母数を添える**（「一択です」とは言わない）
4. 母数30通未満の場面では何も言わない（率が当てにならない）
5. 条件フォームへの感謝は `enforceOpening` が自分で足す行なので引き続き免除

### C. ブレインに文の構成を判断させる

`brain-core.ts` の出力に **`reply_opener`** を追加。
プロンプトには**実測の分布をそのまま載せて**ブレインに選ばせる（「学習して判断させる」）。
決められない時は `null` で、今までどおり `greeting.ts` の既定に落ちる。

四者同名:
- 生成（generate-reply）… ブレインの判断が有ればそれを、無ければ分布を渡す（userPrompt の最後）
- 検査（final-check）… 同じ `opener-rates.ts` の `judgeOpener` を使う
- 監査（audit-opener-by-scene.ts）… `openerOf` は `openerLabelOf` と同名・同順
- テスト（opener-rates.test.ts）… 「どの場面も一番多い形が過半数に届いていない」ことを固定

### 実際に出ている指摘の内訳（直近30日・147会話）

```
23回 CELL_AVOID_CONFLICT     ← セルの必須とブレインの avoid_topics が衝突（同じ形の問題）
19回 NANISOTSU_MISPLACED     ← 何卒の位置
16回 RULE_VIOLATION / EXCLAMATION_OVERUSE / MISSED_QUESTION
14回 DOUBLE_DECLARATION
12回 PAIR_ELEMENT_MISSING
```
`CELL_AVOID_CONFLICT` が最多なのは、**セル（必須要素）とブレイン（避ける話題）が正面衝突**している証拠。
ブレインの判断を検査に渡した今、次はセル側をブレインに合わせる番（要観察）。

---

## 2026-09-21 ⑥ 最終チェックをハルシネーション防止に絞る／返信が DeepSeek 一択か確かめた

竹内「ファイナルチェックはハルシネーションがないようにする部分となる。逆に足を引っ張るようなことはしない。
　　ブレインで判断されて文生成されてるのだから、ブレインの部分は生成の際に完了できている。
　　返信生成を一択などにしたらボトルネックになる可能性が高い」
竹内「返信の部分でクロード紛れ込んでて２重で生成されていないか／返信の部分はdeepsheek一択になっているか」
竹内「ファイナルチェックしたあとでの生成される文のところはdeepsheekとなっているのか」

### A. 最終チェックの役割を絞った（`app/lib/final-check-scope.ts`・テスト11件）

final-check が出す code は **74種類**あり、多くが文体・構成だった。3つに分けた:

| 種類 | 例 | 扱い |
|---|---|---|
| **fact**（事実・ハルシネーション） | FABRICATED_*, UNSENT_CLAIM, COST_ASSERTION_NO_ESTIMATE, SCHEDULE_ASSERT_UNCONFIRMED, MISSED_QUESTION, DOUBLE_DECLARATION | **出す** |
| **safety**（送信の歯止め） | UNCHECKED_AUTO_SEND, SENSITIVE_CASE, DUPLICATE_OF_SENT, NG_PROPERTY_MENTION | **出す** |
| **style**（文体・構成） | OPENER_*, CLOSER_*, NANISOTSU_MISPLACED, EXCLAMATION_OVERUSE, SASETE_OVERUSE, REPLY_SKELETON_MISSING, PAIR_ELEMENT_MISSING, CELL_AVOID_CONFLICT | **出さない**（数えるだけ） |

- style は消さずに残して `[final-check:style-only]` でログに数える（学習と監査のため）
- **style が block でも作り直しを起こさない**（`hasBlockingIssue`）
- ⚠ 分類に無い code は **fact 扱い**（＝出す）。知らない物を黙って捨てない
- 1回目・2回目（再生成後）の両方で同じ絞り込みをかける

直近30日で一番多かった `CELL_AVOID_CONFLICT`（23回）＝セルの必須要素とブレインの avoid_topics の正面衝突も、
これで画面から消える（根本はセル側をブレインに合わせること。要観察）。

### B. 返信本文は DeepSeek 一択になっていた（Claude の紛れ込み無し）

⚠ **route 名だけで見ると誤読する**。`/api/generate-reply` の呼び出しは1種類ではない。
`sys_head`（system の先頭）で切り分ける:

| 呼び出し | 見分け方 | 7日の回数 / Claude費用 |
|---|---|---|
| 返信の本文を作る | 「ハードゲート／指示の優先順位」で始まる | 403回 / **$55.57** |
| 最終チェックの検査 | system をブロック配列で渡すので **sys_head が空** | 1,663回 / **$22.57** |
| ブレイン | 「スモラAI／会話全体の戦略」 | 5回 |

**本文生成だけを取り出し、テスト会話（YUMA）と env=local を除いた本番のお客様の会話:**
```
2026-09-19  DeepSeek 26 / Claude 15  → 63.4%   ← 切り替え当日（ストリーミング対応前の分）
2026-09-20  DeepSeek 27 / Claude  0  → 100.0%
2026-09-21  DeepSeek  1 / Claude  0  → 100.0%
```
**9/20以降は100% DeepSeek。Claude の紛れ込みは無い。**

二重生成: 2分以内に本文を2回作った組 185組（同じモデル181／違うモデル4）。
サンプルはすべて YUMA（テスト）で、本番の分は最終チェックの block 指摘による正常な作り直し。

### C. 最終チェックの後の作り直しも DeepSeek

`createGenerationModel({ defaultHeaders: autoSendHeaders })` で**1回目とまったく同じ印**を付けているので、
同じ相手（DeepSeek）に回る。以前は「自動返信の会話は再生成も Claude のまま」だったが、
`allowAutoSend` の既定を on にした（2026-09-21）ので作り直しも DeepSeek。

### D. 費用は増えていない（むしろ減っている）

`/api/generate-reply` の Claude 費用（日別・JST）:
```
9/15 $15.09 → 9/16 $18.34 → 9/17 $17.22 → 9/18 $13.74
→ 9/19 $7.95 → 9/20 $4.34 → 9/21 $1.74
```
入力トークンも 13.0M → 2.9M。今回の改善で増えた分は無い。

⚠ 残る塊は**最終チェック自身**（$22.57/7日＝1日$3.2）。
JSON スキーマ強制が要るので Claude のままが正しい（別クラウドに回すと守りが黙って外れる）。
減らすなら「検査の数を減らす」しかない → A で style を外したのはその一歩。

### 道具
- `scripts/audit-reply-llm-calls.ts` … 返信経路の呼び出しを sys_head × モデルで割る
- `scripts/peek-reply-model-gap.ts` … 本番のお客様の会話だけで DeepSeek 率を見る

---

## 2026-09-21 ⑦ ブレインが勝つ（セルの必須要素 × brain の避ける話題）

竹内「ブレインが勝つようにする／YUMAでテストもして」

### A. 何が起きていたか

`avoidConflictsWithCell`（reply-context.ts）が、セルの必須要素とぶつかる
**brain の avoid_topics を削除**していた。＝ ブレインが「今回は費用の話をしない」と決めても、
**その判断がプロンプトから消えていた**（セルが黙って勝つ）。

実物（会話 d99ab7e6）:
```
ブレイン: 返信方向「家賃4万円の新条件で物件を再検索し全力ピックアップして送付する」
          避ける話題「見積書 / 初期費用 / 初期費用の具体額 / 内覧日の調整」
セル PD_CONDITION_CHANGE の必須: 「初期費用も最大限割引させて頂き…抑えさせて頂きます！！」
```

### B. 最初の案（要素ごと落とす）は実測で否定された

`scripts/audit-brain-wins-cell.ts`（直近60日・スナップショット912件）

| 意味クラス | 落とした | スタッフも書いていた |
|---|---|---|
| estimate | 11個 | **11個（100%）** |
| new_pickup | 10個 | **10個（100%）** |
| viewing | 2個 | 1個（50%） |
| **合計** | **23個** | **22個（95.7%）** |

→ **落としすぎ**。理由は2つ:
1. `estimate`（「初期費用を抑える宣言」）は **2026-09-14 くれあ事例で竹内さんが「必須要素を優先」と決めた物**で、実送信でも 11/11 書かれている
2. `new_pickup` の要素は「随時ピックアップ宣言 **or** 扉を開ける1文」の形で、
   **ブレインの avoid とぶつからない逃げ道が要素の中にある**。丸ごと落とすとその枝まで消える

⚠ 先に取った別の実測（`audit-brain-avoid-vs-sent.ts`・11.5%）と食い違って見えるが、
測っている物が違う: 前者は**話題の語が本文にあるか**、後者は**要素の detect を満たすか**。
要素の detect は or の枝も拾うので広い。**どちらの物差しで見るかで結論が変わる**。

### C. 採った形（既定 `annotate`）

`resolveMustInclude(pair, { strategy, brainFresh, mode })`（reply-context.ts・テスト13件）

- **avoid は削らない**（ブレインの判断がプロンプトに残る＝ブレインが勝つ）
- **要素は落とさない**
- ぶつかった要素の**行に**注記を添える:
  「ブレインの判断: この返信では『見積書』に触れない。この要素は、見積書そのものを持ち出さない形で1文にする（要素に「or」の逃げ道があればそちらを使う）」
- 設計知見「禁止と必須が同じ語を扱う時は、禁止を並べ合うのではなくトークン1つに寄せる」

切り替え: `BRAIN_WINS_CELL=annotate`（既定）／`drop`（要素ごと落とす）／`off`（旧動作）

**四者同名**: 生成（buildTurnPairNote / buildPairDirection）・再生成・検査（final-check の必須要素2か所）が
すべて `resolveMustInclude` を見る。

### D. YUMA 検証 — 生成文までは届かなかった（正直に記録）

2回試して2回とも `[AIX誘導中]` になり、生成文を見られなかった。

```
①ピックアップの約束 → 了承        → ブレインが AIX【物件ピックアップ】を選択
②見積書を送った後 → 検討します     → 同上
```

さらに `generate-reply` を直接叩くと、今度は**ブレインの判断が古い扱い**になり
`detectCellConflicts` が走らなかった（`brainFresh=false` なら何もしない安全側の作り）。

⚠ **この仕組みは3つ同時に揃わないと動かない**:
「ブレインが新鮮」かつ「AIX を選ばない」かつ「衝突するセルが選ばれる」

→ 代わりに押さえた物:
- 純関数のテスト13件（annotate / drop / off・or の逃げ道・preferWhenAvoid・brainFresh=false）
- 本番ログ `[brain-wins-cell]`（mode / annotated / dropped / avoidKept）を新設
- 全141テストPASS・型エラー0

**本番で `[brain-wins-cell]` が出ているかを次に確認する（要観察）。**

### E. 副作用の片付け
- YUMA の下書き欄は `yuma-snapshot.ts restore` で戻した
- YUMA の pending なやること: 1件（2026-08-24 estimate_sheet）だけで、
  24時間の窓の外なので下書きは止めていない。私のテストが作った物ではないので残した
  （片付けるなら `APPLY=1 npx tsx --env-file=.env.local scripts/yuma-cleanup-tasks.ts`）

---

## 2026-09-21 ⑧ 質は良くなったか（竹内さんの確認依頼）

竹内「これでブレインの考え方が優先されてファイナルチェックは文字の誤字や禁止用語入れない
　　ハルシネーション防ぐ部分に限定されて質よくなったかな？」

### A. 実データ45日に新しい分類を当てた（`scripts/audit-finalcheck-after.ts`）

| | 件数 | |
|---|---|---|
| 出ていた指摘 | 206件（41種類） | |
| fact（事実・ハルシネーション） | 79件 38.3% | 出す |
| safety（送信の歯止め） | 5件 2.4% | 出す |
| **style（文体・構成）** | **122件 59.2%** | **出さない** |

→ **スタッフに見せる指摘は 206件 → 84件（59.2%減）**

**block（作り直しを起こす）16件のうち5件（31.3%）が文体**だった。
内訳は `EXCLAMATION_OVERUSE`（「！！」が7回）×4 と `REPLY_SKELETON_MISSING`。
＝ 感嘆符の数で**生成をもう1回**走らせていた。これが止まる（費用も減る）。

### B. 分類を4つ直した（実データの code を全部目で読んだ）

表を書いてから 41種類を並べて読み、4つが間違っていた → style へ移動:

| code | 実際のメッセージ | 判断 |
|---|---|---|
| PROMISE_ECHO_MISSING | 「直前スタッフ約束の復唱WE DO文がありません」 | 骨格＝style |
| COMMIT_AFTER_DELIVERABLE | 「成果物送付時に全力サポート締めを重ねている」 | 締めの重ね＝style |
| GENERIC_ONLY_REPLY | 中身が定型だけ | 構成＝style |
| REPEATED_SENTENCE | 「既に送った文とほぼ同じ。言い方を変えて」 | 言い回し＝style（生成側で材料化済み） |

逆に **fact に残した物**（似ているが嘘・取りこぼしに関わる）:
`UNANCHORED_VOCAB`（お客様が依頼していない事を前提にした宣言）・
`CONCERN_UNADDRESSED`（懸念への取りこぼし）・`DUPLICATE_OF_SENT`（二重送信＝safety）

### C. ⚠ 絞り込みの漏れが1か所あった（YUMA で見つけた）

1回目の YUMA 検証で **`NANISOTSU_MISPLACED`（文体）が1件だけ画面に残った**。

原因: 指摘が確定する場所が **4か所**あり、2か所しか塞いでいなかった。

```
① 1回目のチェック直後                              ← 塞いでいた
② 再生成（regen）後                                ← 塞いでいた
③ 後処理で本文が変わった後の決定論チェックの差し替え  ← **漏れていた**
④ LLM チェックが落ちた時の縮退経路                  ← 漏れていた
```

`finalCheck.issues = [...filter(!DET_CODES_RE), ...postDet]` が絞り込みの**後**に走って戻していた。
4か所すべてで `splitFinalCheckIssues` を通して **0件**になった。

⚠ 教訓: 「出さない」は入口1つでは済まない。`finalCheck.issues =` / `.issues.push` を
**grep して書き換え口の数を先に数える**（[返信不要] の印を4か所に配ったのと同じ形）。

### D. YUMA 検証（4場面 × 2回 = 8回・本番と同じ bg-async 経由）

```
③締めだけ→短い了承（竹内さんのスクショ）  2/2 [返信不要] ✅
②内覧日が確定した後→了承                  「はい😊！！／当日は現地にてお待ちしております！！／何卒よろしくお願い致します！！」
④保証会社の質問                            「ありがとうございます😊！！／保証会社・審査条件確認させて頂きます！！／確認出来次第ご連絡させて頂きます！！」
```

| 物差し | 結果 |
|---|---|
| 最終チェックの指摘 | 事実・安全 0件 / **文体 0件** |
| 直前との近さ 平均 | **0.204**（焼き直し 0件） |
| 55字を超える行 | 0件 |
| 実送信ほぼ0の場面で「何卒」 | 0件 |
| 書き出し | 「はい」「ありがとうございます」＝実送信にある形 |

⚠ 8回中4回は `[AIX誘導中]`（ブレインが AIX を選んだ）で下書きが出なかった。
YUMA の会話は「物件提案中・203申込」でブレインが物件ピックアップを選びやすい。
**これは仕様どおりの動作**で、テストの期待の方が合っていない（次はAIXを選ばない会話状態で試す）。

### E. 1回目の検証で拾った「止めるべき文」の実物

最終チェックが実際に止めたのはまさにハルシネーションだった:
```
[fact] STAGE_MISMATCH
  直前で既に 9/8 15:00 の待ち合わせを確定案内しているのに、
  返信が「内覧の詳細についてはご連絡させて頂きます」と未確定のように書いている
```
＝ 竹内さんが言う「ハルシネーションが起きた文をお客さんに送るのを事前に防ぐ」が効いている。

---

## 2026-09-21（続き）「お待たせ致しました」が1通も書けていなかった件と、表記の直しを監査で止めた件

竹内さん「文の質が上がっていないってことは実際のスタッフが送るような文が生成されていない可能性があるってこと？」→「おねがい」。
やろうとしたのは2つ。**片方は直り、もう片方は監査で止めた**。

### A. 「お待たせ致しました」— 竹内さんの見立てと逆だった

竹内さんの指示は「下書きに残る経路を塞ぐ」だったが、`scripts/audit-waited-leak.ts` で
経路 ×（残した/消した/足した）を測ると**逆**だった。

```
直近14日 681件:  残した 13 / 消した 11 / 足した 34   ← スタッフが手で足す方が3倍
場面ごと（実送信 対 AI が書く）
  property_check_result_unavailable  46.7% 対  0.0%   +46.7pt
  property_check_result              31.8% 対  9.1%   +22.7pt
  estimate_sheet                     27.5% 対 15.5%   +12.0pt
```
＝ 漏れ（消し損ね）ではなく、**許した場面で AI が書いていない**。

#### なぜ書けなかったか — 同じ事実を3か所から逆向きに渡していた

率を材料にして userPrompt の最後に足したが、YUMA の本番経路で **0/2**。探したら:

| 場所 | 言っていること | 強さ |
|---|---|---|
| system の全AIX共通ルール（`greetingTimeNote`） | 「『お待たせ致しました』は禁止語」 | 強 |
| 挨拶行の実値（`openingLine`/`greetingLine`） | 「①「〇〇さんお世話になっております！！」で始める」 | **骨格** |
| userPrompt の最後（`buildWaitedNote`） | 「実送信の45.7%が使っている」 | 弱 |

①②は**骨格**（構成①・JSON の intro フィールド・出力例）なので、③は勝てない。
設計知見「同じ事実について『書くな』と『書け』を別の場所から渡さない」そのものだった。

⚠ **教訓**: 「上書きの指示は userPrompt の最後に置く」は、
**同じ事実を実値で固定している場所が無い時だけ**成り立つ。
材料を足す前に、その事実を実値で固定している場所を grep する（挨拶は6か所あった）。

#### 直した形 — 挨拶行そのものを2択にする

`app/lib/waited-scope.ts` に `buildWaitedOpeningChoice()` を追加し、挨拶行の実値の代わりに
「『お待たせ致しました！！』（実送信45.7%）か『お世話になっております！！』（54.3%）のどちらかを選ぶ」を渡す。
竹内さん「一択と指摘するんじゃなくて…ブレインに判断させる」と同じ形（`opener-rates.judgeOpener` の兄弟）。

配線した6か所（`app/api/aix/action/route.ts`）:
1. `greetingTimeNote` の禁止語の一文（許す場面では率に差し替え・許さない場面は「必ず」のまま）
2. `openingLine`（構成①の実値）
3. `sendContextBlock` の【挨拶文（…必ずこの形式に置き換える）】
4. `psmDynamic` の【①挨拶行の実値】（会話を合わせる経路）
5. `property_send_match` の【絶対禁止】から「お待たせ致しました」を外す
6. `checkSystem` の【作成ルール】（物件確認の結果報告）

#### いつ書くかは「時間」では決まらなかった

`scripts/audit-waited-when.ts`（直近120日・実送信1,881件）で軸を総当たり:

```
① 直前のお客様の発言からの経過時間   〜15分 28.6% ／ 1〜2時間 40.0% ／ 1日〜 19.7%   分かれない
② こちらが「確認します」と約束していたか   あり 28.2% 対 なし 22.9%                 分かれない
②' 本日すでに挨拶済みか（property_send）    済 45.6% 対 まだ 45.7%                   分かれない
②'' 前回のこちらの送信が「お待たせ」だったか  あり 55.8%(391) 対 なし 22.6%(734)      ★分かれる
③ 場面                property_send 45.7% 対 property_recommendation 0.2%           ★分かれる
```

＝ AIX で届ける通は**何分前に返していようと「作業した結果」**なので時間は効かない。
そして②'' の向きは「繰り返しを避ける」ではなく**会話の癖として続く**。

⚠ 最初は材料に「時間が空いている／約束していたなら書いてよい」と書いていたが、
**実測が支えない条件は創作の指示になる**ので消した。

#### 許す一覧も実測で洗い直した（外した4つ）

```
property_recommendation  559件中 1件（0.2%）  ← 物件を探した結果でも、この経路では書いていない
acknowledge_check         13件中 0件（0.0%）  ← 「確認します」と言う通で、まだ結果が無い
property_search / phone_followup             ← 実測0件（推測で入れていた）
```

#### 残した課題（竹内さんの判断待ち）

`property_check_result_unavailable`（物件なかった）は**固定テンプレート**で
`〇〇さんお世話になっております！！` から始まる（`buildUnavailableMessage`・構造は一字一句固定）。
実送信は33.3%（15件）が「お待たせ」だが、これはプロンプトでは動かない。テンプレを変えるかは竹内さんの判断。


#### YUMA 本番検証（`scripts/yuma-notation-waited-test.ts`・前回の有無を作り分けて各4回）

| 直前のこちらの送信 | 生成で「お待たせ」が入った | 実送信 |
|---|---|---|
| 「お待たせ致しました」だった | **4/4** | 55.8% |
| 「お世話になっております」だった | **1/4** | 22.6% |

会話の分布（前回あり391 / なし734）で重みを付けると 51.3% ＝ 実送信45.7%に近い。
直す前は**場面を問わず 0%** だったので、ここで止める（これ以上の率合わせは振り子になる）。

⚠ 途中で踏んだ罠（次に同じ検証をする人へ）:
- **「今回も前者で**よい**」と書いたら 0/5**。「〜でよい」は許可であって指示にならず、
  後者側の「基本は後者」だけが効いて両方とも後者に倒れた。**2択の両側は強さを揃える**。
- **前提が作れていなかった**（`prevUsed` が常に false）。原因は2つとも検証スクリプト側:
  ① 挿したメッセージが30分前で、会話の最新より古かった → **今**の時刻で挿す
  ② `order(created_at, ascending) + limit(200)` は**古い方**から取る。
     YUMA は発言が多いので最新が1通も入らない → **降順で取って reverse**
  （本番の `app/page.tsx` は `messages.slice(-15)` なのでこの問題は無い）
- 届き方はログで確かめる: `{"tag":"aix:waited-choice", action, rate, prevUsed, on}`
### B. 表記の混ぜ方 — 🔴 監査で止めた

下書きと実送信の差分で、スタッフが**消す1位「内させて頂きます」201回**・
**足す1位「せていただきます」262回** ＝ 同じ意味で表記だけ違う、という大きなずれを見つけた。
実測のひらがな率も大きく開いていた（させて頂く 実送信32.5% 対 AI 7.4%）。

材料として渡したが YUMA で **0%** のまま。そこで「渡し方が悪い」ではなく
**「渡せる材料なのか」**を測り直した（`scripts/audit-notation-signal.ts`・スタッフ送信11,614件）:

```
① 1通に2回以上出るのは させて頂く 31.0% ／ 致します 3.0%
   → 1回しか出ない物に「32.5%で混ぜろ」は 0% か 100% にしかならない（振り子）
② 「その会話の過去の表記に合わせる」で当たる率 対 何も見ずに多い方に倒す
     させて頂く  70.0% 対 67.5%   ／ 致します  76.7% 対 77.2%
     いつでも    63.4% 対 69.7%   ／ 出来る    75.0% 対 77.6%
   → 3組は会話に合わせる方が**悪い**。会話ごとに揃うのは10.4〜36.3%、1通の中でも15.5〜23.6%が混在
③ そもそも漢字が多数派（67.5%）＝ AI が毎回漢字を選ぶのは**1通ごとに見れば正しい**
```

＝ **1通ごとに決める手がかりが実データに無い**し、ずれているのは「ばらつきが無い」ことだけ。
効かない材料はトークンを食って他の指示を薄めるので**配線しない**。
測る関数（`checkNotationMix` / `notationGaps`）だけ残し、
テスト `N3` が `buildNotationNote` の復活を止める。

⚠ **型**: 率のずれを見つけたら、渡す前に2つ確かめる。
**①その項目は1通に複数回出るか ②1通ごとにどちらを選ぶか決める手がかりがあるか**。
無ければそれは直す対象ではない。

### C. 追加・変更したファイル

| ファイル | 内容 |
|---|---|
| `app/lib/waited-scope.ts` | 許す一覧の洗い直し・`WAITED_SENT_RATE`（120日1,881件で更新）・`waitedSentRate` / `buildWaitedNote` / `buildWaitedOpeningChoice` / `waitedUsedLastTime` / `WAITED_HEAD_RE` |
| `app/lib/notation-mix.ts` | `NOTATION_PAIRS` / `checkNotationMix` / `notationGaps`（⚠ 生成には渡さない・ヘッダに止めた理由） |
| `app/api/aix/action/route.ts` | 上記6か所の配線 |
| `app/api/generate-reply/route.ts` | `notationNote` を外した |
| `app/lib/__tests__/notation-mix.test.ts` | 27件（N1〜N3・C1〜C5・W1〜W8・O1〜O11） |
| `app/lib/__tests__/waited-scope.test.ts` | `C1'`（外した場面を戻さない） |
| `scripts/audit-waited-when.ts` | いつ書くかの軸を総当たりで測る |
| `scripts/audit-notation-signal.ts` | 表記に手がかりがあるか測る |
| `scripts/yuma-notation-waited-test.ts` | 前回の有無を作り分けて本番経路で確かめる |

---

## 2026-09-21 AIX【物件オススメ】の言い回しを場面で使い分ける

竹内さん「AIXテンプレートでの言い回し、複数物件送った中では『お送りさせて頂きましたお部屋の中でも〜』の
言い回しを使ったり、新着物件なら新着物件の言い回しを使う。
別のスタッフが送ってる質の悪い言い回しもあるから、そこも含めて改善する。直近の会話をみて。」

### A. 根本原因: 判定が**片方の経路にしか無かった**

訴求シナリオ（比較選択型・新着型・代替・追加提案・初回）の判定は `aix-template-generate`（テンプレートを
整える経路）の中にしか無く、**AIX ボタン本体（`aix/action`）では1つも効いていなかった**。

`scripts/audit-recommendation-frame.ts`（直近90日）:
```
AIX【物件オススメ】の生成ログ 693件
  シナリオが決まっていた         74件（10.7%）  ← aix-template-generate 経由だけ
  決まっていなかった            611件（88.2%）  ← AIX ボタン本体
  ※ シナリオがある74件では、生成文とシナリオの食い違いは 0件（ルール自体は正しく効く）
```
設計知見「出口の配線は経路ごとに確かめる — 同じAIXでもテンプレート0%・本体57%になっていた」と同じ構造
（今回は逆に、テンプレートにだけ有って本体に無い）。

→ `app/lib/recommendation-frame.ts` に出して**両方の経路が同じ物を見る**（テスト25件）:
`canUseCompareFrame` / `resolveRecommendationScenario` / `RECOMMENDATION_SCENARIO_GUIDES` /
`RECOMMENDATION_FORBIDDEN_OPENINGS` / `detectFrameViolation` / `isExampleFrameCompatible` / `buildScenarioNote`

配線:
- `aix-template-generate` … ローカル定義を消して import に（動作は同じ）
- `aix/action` … 生成の前にシナリオを決めて `buildScenarioNote` を userText の最後に足す。
  生成後は `detectFrameViolation` で**測るだけ**（本文は書き換えない。比較表現を落とすのは
  既にある `fixRecommendClosing` の担当で、二重に落とすと誤削除の道が増える）
- ログ: `aix:recommendation-scenario`（何に決まったか）／ `aix:frame-violation`（食い違い）

⚠ 件数が分からない時（`sentSource="none"`）は**シナリオを決めない**。
0 に倒すと「1件も送っていない＝初回提案型」になり、複数送っている会話でも比較の言い方が使えなくなる。

### B. 質の悪い言い回しの実体＝**同じ意味の訴求が2文並ぶ**

☆付きの手本331件を測ったら質の低い物は無かった（既存の関門 `isUsableExampleText` /
`isCustomerFacingExample` も 0件しか落としていない）。
＝ 手本ではなく**実送信の側**の問題。直近を目で読んで見つけた形:

```
🌟プレアデス本田 703
新着でかなり条件のいいお部屋となります！！敷金礼金なしで、〇〇さんにかなりオススメ出来るお部屋となります！！
```

原因は `aix/action` の `newArrivalNote` が
**「『〜さんにかなりオススメ出来るお部屋となります！！』の前に『新着でかなり条件のいいお部屋となります！！』を
盛り込む」と指示していた**こと＝ 設計上2文が並ぶ。

`scripts/audit-recommendation-dup-appeal.ts`（直近120日・1,462件）:
```
実送信で2つ並ぶ                       87件（6.0%）
AI が2つ並べた                        94件（19.7%）
  スタッフがそのまま残した            48件（51.1%）
  スタッフが片方を消した              46件（48.9%）
AI が1つだった                       383件
  スタッフが2つに足した              **0件（0.0%）**  ← 自分からは絶対に並べない形
片方を消した時に残したのは「かなりオススメ出来る」22件 /「かなり条件のいい」**0件**
```

→ **入口（指示）だけ直す**。新着は1文に織り込ませる:
「新着で募集に出た、〇〇さんにかなりオススメ出来るお部屋となります！！」
⚠ 出口では消さない。実送信にも6.0%あり**誤削除0にできない**ため
（設計知見「出口は誤削除0でなければ入れない」）。
画面の説明（`AixManualModal.tsx` の「新着・1件訴求」）も同時に直した。

### C. 測り方で踏んだ罠

- **物件カードの通と訴求文の通を混ぜて数えた** → 実送信のフレームが「other 62.8%」になり、
  言い回しが使われていないように見えた。AIX【物件オススメ】は**2通に分かれる**
  （竹内さんのスクショも 16:25 カード → 16:27 訴求文）。カードだけの通を外すと
  compare 29.8% / new_listing 23.1% になった。
- **マスキングが本文を食った**。`[^\s、。！!？?]{1,12}(?:さん|様)` は数字・記号も食うので
  「1LDK・家賃73,000円の〇〇さん」が「1LDK・家〈お客様〉」になり、文が壊れて見えた。
  名前らしい2〜6文字（`[ぁ-んァ-ヶー一-龥A-Za-z]{1,6}`）に絞る。

### D. 追加した監査

| スクリプト | 何を見るか |
|---|---|
| `audit-recommendation-frame.ts` | シナリオの決まり方・生成との食い違い・実送信のフレーム分布 |
| `audit-recommendation-examples.ts` | ☆付き手本の質・冒頭フレームの偏り |
| `audit-recommendation-dup-appeal.ts` | 訴求文が2つ並ぶ率・スタッフが消すか足すか |
| `peek-recommendation-recent.ts` | 直近の実送信をそのまま読む（マスキング付き） |

---

## 2026-09-21 AIX【物件確認した】申込ありを物件ごとに＋実際の文に寄せる

竹内さん「申込ありボタンは物件毎につける。そうすれば、どの物件が申込ありなのか判断できるから。
また他に必要な改善あれば教えて。実際の文使いやすいように」

### A. 申込ありの入力が**2か所**あり、片方は効いていなかった

| 場所 | 値 | 実際に使われるか |
|---|---|---|
| 物件カードの**上**「申込状況（申込あり/申込なし）」 | `available_application` | **物件名が入っていると無視される** |
| 物件カードの**中**「申込あり」 | `prop_statuses[i]="unavailable"` | 使われる |

＝ 画面に出ているのに押しても効かないボタンがあった。しかも全体で1つなので
「どの物件が申込ありか」を表せない。

→ **物件ごとに一本化**（全体の申込状況を画面から削除）。
参照していた次アクションの判定も `hasApplied(checkPropStatuses, checkPropertyCount)` に置き換え。
サーバーの `available_application` は古い画面からの後方互換で残す。

### B. 1件の時、物件ごとの「申込あり」が**文に反映されていなかった**

`propCount === 1` の固定テンプレに `p.status === "unavailable"` の分岐が無く、
`else` に落ちて「〇〇 **現在募集中となります！！**」＝ 申込ありなのに募集中と言っていた。
→ 分岐を追加（既存の申込誘導と同じ2番手の文）。

### C. 「※ 申込あり」は実送信 **0件** だった

複数物件の出力は `・〇〇 202号室　※ 申込あり` だったが、実送信365日でこの形は0件。
スタッフは**名指しして文で説明**する:
```
1枚目の栄美グランドハイツはお申込がはいっておりますので、
1番手の方がキャンセルになった際に繰り上がる2番手以降でのお申込となります！！

お送り頂きました2部屋とも現在お申込がはいっております！！
既に1番手のお申込が入っておりますので、お申込頂ける場合は2番手以降でのご案内となります！！
```
→ `app/lib/application-status-note.ts`（テスト13件）で件数別に文を作る:
全部申込あり／一部（名指し）／1件だけ。
⚠ 実送信にある「審査中となります」は**こちらで確かめていない事実**なので作らない。
⚠ 申込ありの物件は「こちら〇件現在募集中となります！！」の件数から外す（事実と食い違うため）。

### D. 他に必要な改善（実測で出した）

`scripts/audit-check-result-quality.ts`（直近180日・下書きと実送信が揃う108件）:
```
そのまま送れた  12件（11.1%）   ← 物件オススメ1.5%・通常返信54.1% と比べても低い
種類別: available 9.5% / check_result 22.7% / unavailable 6.3% / alternative 0.0%

スタッフが**足した**行（＝書けていない）
   7回  お手隙の際にご査収ください😌！！
   7回  お待たせいたしました！！          ┐
   6回  〈お客様〉お待たせ致しました！！   ├ 計17回
   4回  お待たせ致しました！！             ┘
   7回  御見積書同封させて頂きました！！

スタッフが**消した**行（＝書きすぎ）
  16回  〈お客様〉お世話になっております！！   ← 挨拶を「お待たせ」に置き換えている
  16回  最大限割引しました御見積書同封させて頂きました！！  ← 言い回しが長い
   9回  〈お客様〉のご条件に合ったお部屋をピックアップしてお送りさせて頂きます！！
```

→ **①「お待たせ致しました」を固定テンプレでも選べるように**（`checkGreeting`）。
物件確認は waited-scope で許している場面なのに、固定テンプレは AI を通らないので
今日入れた2択が効かなかった。分かれる軸は実測の1つ（前回もそう書き出したか・55.8% 対 22.6%）。

→ **②見積書の言い回し**（「最大限割引しました御見積書同封させて頂きました！！」16回消され、
短い「御見積書同封させて頂きました！！」7回足される）は**未対応**。
消す/足すの両方があるので線を引くには実測が要る（次の課題）。

### E. スタッフの入力が生成ログに1件も残っていなかった

物件確認の生成ログ305件で `prop_statuses` / `available_application` / `property_count` が **0件**。
＝ 「申込ありを選んだ時に文がどうなったか」を1件も追えない状態だった。
→ `conditions_snapshot`（JSONB・新カラム不要）にスタッフの入力を追加:
`prop_statuses` / `property_count` / `sent_property_count` / `check_application_invite` /
`show_viewing_invite` / `is_new_arrival` / `recommend_prop_index` / `scenario`。
⚠ 途中で決まる値（訴求シナリオ）はリテラルに書くと null で固定されるので、決まった所で代入する。

---

## 2026-09-21 「お申込みいただきありがとうございます」の原因（TPO がブレインの推測だけでネガ文脈にしていた）

竹内さん「なんでここでお申込頂きありがとうございますと意味のわからない文が生成されるのか。
これ状況を読み取れていないから、ブレインのどこかに弱い部分があるのでその部分を見つけて強化する必要がある。
今の状況把握して文をつくる部分。申込ありがとうございますって申込とは審査の申込みの時に使うものであって、
このような場面で使わないから、原因見つける。」

### 実物（ギガ賃貸 9/21 16:55）
```
こちら 16:52「こちらお部屋の詳細となります！！／お気に召されましたらご都合よろしいお日にちにご案内させて頂きます！！」
お客様 16:53「ありがとうございます🙇 検討します」
AI          「はい！！／**お申込みいただきありがとうございます😊**／お部屋お気に召されましたらお申込みでお部屋押さえさせて頂きます！！」
スタッフ実送信「はい😊！！／お気に召されましたらお部屋ご内覧できますので、ご内覧ご希望の際はお気軽にお申し付けください！！」
```

### 出所（設計知見「おかしな文を1通見つけたら」の②）

**手本でもナレッジでもなかった**:
- 手本（`ai_reply_examples`）にお礼形 **0件**
- ナレッジ（`ai_reply_knowledge` 11,207件）にも **0件**
- 実送信 **0通 / 6,816通**・LINE の生の送信でも **0通 / 12,205通**

**ブレインは正しかった**。材料の全キーを出したら、同じスナップショットに正解と誤りが並んでいた:
```
正しい  brainReplyDirection : 感謝と検討表明を受け止め、検討を見守る姿勢で締める
        turnPair            : staff=estimate_send / customer=thinking / ruleId=ES_THINKING
        closer              : wait_softly（検討中→ごゆっくり＋扉。急かし禁止）
        substance.waitSignal: {verb:"検討", phrase:"検討します"}
★誤り   tpo_label           : ネガ文脈（否決・募集終了報告への短い了承…）
        negativeKind        : staff_report
        effectiveReplyDirection: 否決・募集終了報告への受け止め…3行目に次の一手を1文
```
＝ **TPO だけが誤り、それが本文の指示を丸ごと乗っ取っていた**。

### 根本原因（`generate-reply/route.ts` 3892 付近）

```ts
// ブレイン由来は補助証拠のみ（customer_intent=negative は「懸念・不安」定義であり断りではない）
const brainCorroborates = brainFresh && stance==="wait" && customer_intent==="negative";
return (aixSaysUnavailable || staffSaysNeg || brainCorroborates) ? { kind:"staff_report" } : none;
```
**コメントに「補助証拠のみ」と書いてあるのに `||` で単独の根拠になっていた。**

⚠ 厄介なのは、**「検討します」に対して stance=wait は正しい判断**なので、
**ブレインが正しく働くほど誤発動する**こと。

`scripts/audit-negative-context.ts`（直近120日・材料が残る963件）:
```
ネガ文脈になった通            3件（withdrawal 2 / staff_report 1）
staff_report の1件 = この誤判定（直前のこちらの送信に否決・募集終了の語なし）
お客様は「検討します」＝前向き ／ スタッフは 100% 直した
ブレイン単独で**正しく**立った例  0件  ← 外しても失う物が無い
```

### 直した形

**① `app/lib/negative-context.ts`（純関数・テスト18件）**
ネガ文脈は「**報告の事実**」だけで立てる:
- `AIX_UNAVAILABLE_RE`（AIX履歴が 結果:unavailable）
- `STAFF_NEG_RESULT_RE`（こちらが否決・募集終了を書いた）
- 除外は従来どおり（代替提案あり／確認宣言・仮定／72時間より前）
- ブレインの見立ては `brainAgrees` として**返すが根拠にしない**
- ログ `tpo:negative-blocked`（ブレインだけが言っている時）／ `tpo:negative-report`（立った時の根拠）

**② 二重の守り: `final-check` に `APPLY_THANKS_NO_APPLICATION`**
- 実送信 **0通 / 19,022通**（手本6,817＋LINE 12,205）＝ **誤削除0**
- ⚠ **依頼形は巻き込まない**。「お申込みいただき、ご内覧設定させて頂きます」は実送信27通あるので
  否定先読みで分ける: お礼 `…(?:いただき|頂き)?(?:誠に)?ありがとう` ／ 依頼 `…(?:いただき|頂き)(?![^。！!\n]{0,6}ありがとう)`
- 申込が進んでいる会話（お申込み手続き／1番手／審査中）は `skipIfHistRe` で免除

### 測り方で踏んだ罠

- **語だけで数えたら20通出た**（「お申込みいただき」）が、読んだら全部が**依頼形**だった。
  用法を分けて初めて「お礼形は0通＝禁止にしてよい」と言えた。
- **select に存在しない列を1つ混ぜると PostgREST がエラーを返し、error を握り潰すと data が null**。
  1件見つかっていたのに列を足した途端「0件」になった。必ず `error` を表示する。

### 残した課題

`lastStaffMsgHead` が**初回挨拶**（「はじめまして…鈴木と申します」）を指していた。
実際の直前の送信は「こちらお部屋の詳細となります！！」（3分前）。
＝ `tpoLatestStaff` が最新のこちらの送信を取れていない疑い。
今回の誤判定はブレイン単独で立ったので直接の原因ではないが、
`staffSaysNeg` も代替提案の除外も同じ材料を見るので**別の穴**として残っている（次の課題）。

### 追記: 「申込」という語そのものの出所（竹内さんの追加質問）

竹内さん「お申込みと間違って受け取ってしまったのもこれが原因なのかな？
申込ではない場面で申込とか出るのは防ぐ必要あるから。ブレインはそこらの意味ちゃんと理解しているのか？」

#### 原因は**2つの重なり**だった

| # | 何が | 状態 |
|---|---|---|
| ① | TPO が「ネガ文脈」と誤判定し、本文の指示を乗っ取った | 直した（`negative-context.ts`） |
| ② | **セル ES_THINKING のラベルに「申込」の語があった** | 直した（下記） |

②が**「申込」という語そのものの供給源**。①だけ直しても語は残っていた。

#### ② の中身 — 同じセルで「書け」と「書くな」を言っていた

```ts
direction  : "急かさない受け止め＋次工程（内覧／申込）の開放1文"   ← 書け
mustInclude: "次工程の開放（内覧／申込／不明点）"                  ← 書け
mustNot    : "申込催促・希少性煽り"                              ← 書くな
example    : "…実際にお部屋ご案内させて頂きますので…"            ← 実際の文に「申込」は無い
fix        : "「お部屋お気に召されましたら、実際にお部屋ご案内…」を1文入れる"  ← 同上
```
設計知見「同じ事実について『書くな』と『書け』を別の場所から渡さない」に該当。

#### 実測（`scripts/audit-apply-word-scene.ts`・直近365日）

```
お客様が「検討します／確認します」と言った 179通
  返信に「申込」の語がある                19通（10.6%）  ← 0ではない＝禁止にはできない
  そのうち「済んだことへのお礼」の形        0通          ← こちらは final-check で止めた
  ※ 19通は全部「これから申し込む提案」か「制度の説明」

検討中の場面で AI が「申込」を書いた      13通
  スタッフが残した                          5通
  **スタッフが消した                        8通（61.5%）**
  消した後に入るのは「ご案内（内覧）」「ご不明な点ございましたら」
```

→ **禁止にはせず、ラベルと direction から「申込」を外した**。
`detect` は変えていないので「書いてはいけない」にはならない（書いてよい場面では今までどおり通る）。
＝ 渡すのをやめるだけ。誤削除0。

#### ③「ブレインは意味を理解しているか」→ **理解していた**

この件でブレインは `avoid_topics` に **「申込誘導」を入れていた**（「内覧日の調整」も）。
つまりブレインは「今は申込の話をする場面ではない」と正しく判断していた。

問題は**渡し方**だった:
- セルが「次工程の開放（内覧／**申込**／不明点）」を必須要素として渡す
- 2026-09-21 に入れた annotate 方式（要素を落とさず注記を添える）は**要素の文字列をそのまま渡す**
- 注記は「brain は内覧日の調整を避けよと言っている」だったので、
  LLM は**内覧を外して申込を選んだ**

＝ annotate の利点（要素を落とさない）が、ラベルに避けるべき語が入っていると裏目に出る。
対策は要素を落とすことではなく**ラベルから語を外す**こと（要素の意図＝次工程を開く、は変わらない）。

#### ただしブレインが持っていない事実が1つある

`LedgerFacts` には `applicationGuided`（**申込を案内したか**）はあるが、
**`申込が実際に済んだか` を表す項目が無い**。
今回の直接の原因ではない（status=applying と履歴で判定できる）が、
「申込は済んでいない」が材料として明示されていないのは弱い部分として残る。
＝ 設計知見「材料が空の時ほど LLM は会話から拾って埋める」の余地がある（次の課題）。

---

## 2026-09-21 申込の状況把握を作る＋物件名の反映＋**生成が丸ごと落ちていた事故**

竹内さん「ここでお客さんが送った物件名把握できるようにする／反映ボタンあれば分かりやすい／
実際に申し込んだかのところ判断できるようにする／それに派生する他の状況把握で弱い部分もYUMAで見つけて補う／
実際のスタッフのように」

### A. お客様が送った物件名の反映（AIX【物件確認した】）

機能自体は 2026-09-16（YUYA 事例）に入っていたが、**折りたたみの中**で
「押す→開く→選ぶ」の3タップ、開くまで物件名が見えなかった。
→ 折りたたみをやめて**最初から一覧**＋各行に「反映／反映済み」（6件以上だけ畳む）。
→ 「物件あった」の**物件カードにも**同じ候補を出す（片方にしか無いと、もう片方は手打ちになる）。

### B. 「申込を案内した」と「実際に申し込んだ」を分ける

`LedgerFacts` には `applicationGuided`（案内した）しか無く、
「実際に申し込んだか」が材料に1文字も無かった＝ LLM が埋める余地。

→ `app/lib/application-stage.ts`（テスト23件）で6段階:
`none → guided → declared → info_requested → submitted → screening`
**済んでいない時こそ材料に書く**（「まだお申込みはされていない。申込が済んだ前提の文は書かない」）。
`generate-reply` の userPrompt 末尾に入れ、ログ `reply:application-stage` で追える。

#### 実測で見つけた弱い部分（＝竹内さんの「状況把握で弱い部分」）

`scripts/audit-application-stage-accuracy.ts`（会話346件）で2周回した:

| | screening と判定 | 何が混ざっていたか |
|---|---|---|
| 1周目 | **80件（23.1%）** | 「審査**通過しやすい**お部屋ピックアップ」＝物件の特徴／「審査通過**する為に**独立系の保証会社」＝方針／「※審査通過**後**キャンセル可能」＝制度の説明 |
| 2周目 | 46件 | 「審査通過**しましたら**ご入居出来る」＝仮定／「**1番手審査の方**否決の場合、**繰り上がり**審査開始」＝他人の審査／「お気に召されましたら一度**審査かけ**」＝提案 |
| 3周目 | **37件** | 残ったのは「保証会社審査中とのご返事でした」「審査否決とのご連絡」＝**実際に動いている物**だけ |

⚠ 同じ語が **①実際にその状態 ②一般論・物件の特徴 ③仮定 ④他人の話** の4通りで使われる。
外さないと、物件を探している段階の会話が「審査中」になる。
他人の申込（2番手以降・申込が入っており）を数えた誤判定は **0件**（全件監査で確認）。

### C. 🔴 YUMA で見つけた**もっと重大な事故** — 生成が丸ごと落ちていた

段階の判定は 3/3 正しかったのに、**下書きが3回とも「AI返信の生成に失敗しました」**だった。
サーバーログ:
```
generate-reply stream error: 400 The request body is not valid JSON:
  no low surrogate in string: line 1 column 55656
```
＝ プロンプトに**絵文字の片割れ**（サロゲートの前半だけ）が1文字入っていて、
API が JSON として受け取れず、**その1通が丸ごと消えていた**。

- DB 側は無傷（`scripts/audit-broken-surrogate.ts` で18,032行を見て **0件**）
  ＝ **コードのどこかの `slice(0, N)` が絵文字を割っている**（safeSlice を使っていない箇所が残っている）
- 位置の見当: `gen:blocks` の system 36,926 + 18,730 ≒ 55,656 ＝ **DB ルールの中**

→ 原因を1か所ずつ潰す前に、**送る直前に片割れだけ落とす関門**を入れた
（`stripBrokenSurrogates`・正しい絵文字は1文字も消さない・テスト13件）。
どのブロックが壊れていたかは `prompt:broken-surrogate` ログに出る。

⚠ **テストの作り方の反省**: 「出てはいけない形が出ていないか」だけを見ていたので、
生成が失敗していても ✅ が3つ並んだ（失敗文にも「禁止の形が無い」は成り立つ）。
本番経路のテストは ①判定 ②**文が出たか** ③場面に合っているか を別々に出す。

### D. 直した後の YUMA（3場面・本番と同じ bg-async 経由）

```
① 申込していない（物件の詳細→「検討します」）  ← 竹内さんのスクショの事故の場面
   「はい😊！！／ごゆっくりご検討頂けますと幸いです！！／
    お部屋お気に召されましたらご都合よろしいお日にちにご案内させて頂きますので、
    気になる点出てきましたらいつでもお気軽にご連絡ください😌！！」
   → 申込の語なし・内覧のご案内。**実際のスタッフの実送信とほぼ同じ形**

② 案内しただけ→「検討します」
   「はい😊！！／YUMAさん気になる点出てきましたら何時でもお気軽にご連絡ください😌！！」

③ 申込が完了している→「ありがとうございます」
   「はい😊！！／審査の進捗あり次第ご連絡させて頂きます😌！！」
   → 新しい物件の提案なし
```
段階の判定 3/3 ／ 下書き 3/3 が場面に合っていた。
## 2026-09-22 お客様が送ってきた物件が「こちらが前に送った物件」かの判断（𝓡さん事例）

### 実物
- 𝓡さん（3db9db75…）: こちらが送った物件のスクショ3件＋「この三つの物件良さそうですが、もう少し見てみたいので、送っていただきたいです」
- 下書き:「お送り頂きました3件の募集状況確認させて頂きます！！」／実送信:「ご査収いただきありがとうございます😌！！かしこまりました！！引き続き新着物件を随時確認させて頂き…お送りさせて頂きます！！」

### 実送信で引いた線（scripts/audit-own-property-returned.ts・直近90日）
- お客様の画像で物件名が取れた37件のうち、こちらの物件と同じ部屋12件。送り返しの場面は10回、スタッフの返信は9回
- 募集状況確認の宣言 **0/9回** ／ 冒頭のお礼（ご査収頂きありがとう）1/9回（必須にしない）／ 見積書の約束 2/9回（必須にも禁止にもしない）

### 仕組み（四者同名: 1回照合して全員に同じ結果を渡す）
- `app/lib/own-property-match.ts`（純関数）: スクショの読み取り文から物件名・号室を取り、送付記録と照合する（`matchKnownProperty` 0.7。シリーズ番号 VI/VIII が違えば別物件）
- `app/lib/own-property-server.ts` `resolveOwnPropertyForTurn`: 最後のこちらの発言より後のスクショを、sent_properties・sent_image_properties（**お客様が送るより前に送った物**だけ）と照合する。ログのタグは `reply:own-property`
- 全部こちらの物件（all）の時に同じ結果を見る所:
  - 確認対象（`resolveConfirmationContext` の ownPropertyReturnedAll）
  - 見積（`isMisumoriContextAppropriate`: customer_sent_property にしない）
  - AIX の場面（`detectAixSceneEvidence`: S1 にしない。空室の質問は、お客様の言葉だけで判定する）
  - 手本（example-premise の `customer_found_property`）とナレッジ（`fetchKnowledge` の `CUSTOMER_FOUND_PROPERTY_VOCAB`）
  - 出口（`normalizeSharedPropertyReference`: 「お送り頂きました物件」に置き換えない）
  - ブレイン（`brain-core` の行動台帳に1行＋場面の証拠）
- ついでに見つけた穴:
  - 「もう少し／ほかも…見てみたい」が内覧の希望と判定されていた。実データ4/4が物件のご紹介だったので、`SEE_MORE_LISTINGS_PREFIX`（scene-patterns）で外した（`CUST_VIEWING_INTENT_RE`・`VIEWING_INTENT_RE`・route の内覧判定）
  - 「お客様が言っていない語」の代わりの文（募集状況確認＋御見積書）がどの場面にも出ていた。今は物件の持込予告の時だけ（`replaceOther`）
  - 作業メモ「以下、返信案です。」と「【今回の判定】＋・箇条書き（空行まで）」を `stripMetaNarration` で落とす。実送信で誤削除0（scripts/audit-meta-heading.ts）

### 記録の埋め戻し
- こちらが送った画像のうち、記録の無かった1,867枚（90日）を DeepSeek で読み直した（scripts/backfill-sent-image-properties.ts・約$1.23）
- 書いたのは1,409枚で、うち428枚は照合済み。書き込み先は sent_image_properties だけ（sent_properties は物件出しの判定に使うので触らない）

### YUMA（scripts/yuma-own-property-test.ts・**本番と同じ MSG_SEP でつなぐ**。"\n" だと全部が画像の読み取り文の1通になり、判定がずれる）
- 本文での募集状況確認・「お送り頂きました物件」: 直前 2/3 → 出所6つを直した後 **0/14回**（1回は作業メモの塊にこの語が入っていただけ。出口で落とすように直した）

### 「他のお部屋も見たい」は引き続きの新着物件のご紹介を優先（竹内さん決定 2026-09-22「実際の LINE 見てもそうなってると思う」）
- 実送信（scripts/audit-see-more-intent.ts・365日）: お客様の言葉で「他のお部屋も見たい」6件 → 6件とも引き続きのご紹介・見積書 0/6
- 判定 `customerAsksMoreListings`（reply-context・お客様の言葉だけ）を4か所で同じように使う:
  - 見積: 前向きな反応（5.）でも宣言しない。文字だけの「この物件」は新しい物件の送付（4.）にしない
  - ブレイン: 事実を1行渡す。費用を聞かれていなければ、見積書送る・物件確認した・確認します を AIX なしにする（`rule:customer_asks_more_listings`）
  - 生成: 🔎 の型（引き続き新着物件を随時確認させて頂き…お送りさせて頂きます）
  - 戦略: ブレインの note・勝ちパターン×成約戦略の WE DO はこの回は入れない（YUMA では戦略の「詳細資料と見積を即送付」がそのまま本文に入った）
- 作業メモ「【〜場面での返信】」の見出しも落とす（実送信で誤削除0）
- YUMA: 4/4 回が引き続きのご紹介。見積書・募集状況確認は0

### 残した課題
- 1件だけこちらの物件（all でない）の時は、照合のメモと従来の呼び方の両方を出している
## 2026-09-22 何卒・絵文字・約束を実送信と成約データで測り直す（竹内さん「①かしこまりました・何卒 ②絵文字 ③約束」）

### 測った道具（どれも読み取りのみ）
- `scripts/audit-style-promise.ts`: 場面 × 実送信／成約／AI 下書き→スタッフの直し（3点すべて）
- `scripts/audit-style-promise-detail.ts`: 絵文字の行の役割、約束の種類ごとの AI とスタッフのずれ、果たすまでの時間
- `scripts/audit-emoji-first-line.ts`（絵文字の位置ルールの検算）、`scripts/audit-open-promises.ts`（今開いている約束の全件監査）

### ① かしこまりました・何卒
- 全体の率は AI と実送信でほぼ同じ（既存の率の表が効いている）。ずれは場面ごと:
  - 何卒: 質問への返事 AI 15.1% → 実送信 10.4%、内覧の話 18.3% → 11.9%、断り 22.7% → 13.6%（AI の付けすぎ）
  - 何卒: 検討中 9.7% → 15.3%（AI の付け足りない）
- 直し: お客様の発言の場面（書く前に決まる）の実測を `sent-shape` の材料に足した（`customerSceneOf`・`SCENE_STYLE`）
  - 例: 質問への返事の何卒 5.6%（成約した会話 2.8%）／条件フォーム受領 47.7%
- 開口語（かしこまりました）の場面別の分布は、既にブレインに渡っている（opener-rates）ので変えていない

### ② 絵文字
- お客様の絵文字に合わせる習慣は無い（お客様が絵文字あり 80.3% ／ なし 77.6%）
- 旧ルール「お客様の1行目に絵文字 → 返信の1行目に絵文字（確定）」は、実送信で 42.2% しか守られていない（無い時も 30.4%）→ 外した
- 行の役割で付く率がはっきり違う: 締め 64% ／ お礼 62% ／ 約束 45% ／ 開口語 21% ／ 金額 20% ／ 住所 11% ／ **説明・報告 1.7%** ／ **URL 0%**。この表を材料で渡す（`buildEmojiLineNote`）
- 絵文字なしの返信が多い場面: 短い返し 43% ／ 断り 33% ／ 申込・審査 30% ／ 質問 29%

### ③ 約束
- 約束を含む返信は 56.5%。**成約した会話は約束が会話あたり16.2件・果たした88.9%**（それ以外は7.7件・78.9%）
- AI の約束のしすぎ（スタッフが消した 487 ／ 足した 193）
  - 消された確認の約束 204: 結果を報告する回に「確認します」、聞かれていない事の確認
  - 条件つきの提案 178
  - 交渉の約束は逆に AI が書き落とす（消された12 ／ 足された21）
- 守られにくい約束: ご連絡 55.9%（催促 10.5%・一番多い）。見積書は 92%
- 作った物: `app/lib/promise-tracker.ts`
  - 約束の取り出し（お客様へのお願いは除く）と、果たしたかの判定（確認・ご連絡・交渉は「約束の話題が後の報告に出てきた時」）
  - 状態は 遅れ／遅れ気味／新着・審査待ち／記録なし（公式LINEから返信）。お客様が先に動く条件つきの約束と、管理会社への連絡は追わない
- ブレイン: 直近14日を別に読む（ブレインが読む会話は15通だけで、古い約束が範囲外になる）。【🤝 お客様との約束】として、開いている約束・遅れ・場面の約束率・成約との関係を渡す（ログ `brain:promise-overdue`）
- 全件監査（直近14日・106会話）: 約束260件・果たした82.7%。遅れ7 ／ 遅れ気味7 ／ 待ち14 ／ 記録なし6
- 実送信0通の固定文「お気に召されたお部屋〇〇か全て確認させて頂きます」（ペット・駐車場・保証会社）は差し込まない（`property-send-match` insert=false）。代理契約の「全て交渉させて頂きます」だけ残す

### YUMA（`scripts/yuma-style-promise-test.ts`）
- 約束から130時間・「その後どうなりましたか？」: 4/4 回が途中経過を伝え、次の約束をし、結果は作らなかった（1回「催促させて頂いており」の言い過ぎあり）
- 質問への返事: 何卒 1/4回、説明の行に絵文字 0/4回
- 途中で出た作業メモ（判定メモの行・1行目の引用だけの行）は仕上げで落とす（実送信で誤削除0）

### 残した課題
- 「管理会社に催促させて頂いており」のような、していない行動の報告は1回出た。まだ出口では止めていない（件数を見て判断）
- 約束の遅れはブレインの材料だけ。画面への通知（赤帯・タスク）はまだ無い
## 2026-09-22 「お世話になっております」は1日1回（竹内さん「今日初めてのLINEだったらつける／今日初めてじゃないときは使わない」）
- 実測（`scripts/audit-aix-osewa-sameday.ts`・60日）
  - AIX で「こちらが今日すでに送った後」に付いたのは 2.7%（31通）。手打ちでは 9.5%
  - 今日はじめての通では、手打ち 58% ／ AIX 26%
- 付いてしまう経路（実物で見つけた）
  - ① 画面の判定が AIX の送信を数えていなかった（`page.tsx` `!m.isAix`）
  - ② AIX テンプレートは `staffMessagedToday=false` 固定
  - ③ AIX 本体は画面の一覧だけで判定していた（1分前に手打ちで送った通が見えない）
  - ④ 物件なかった時の固定文に挨拶が直書き
- 直した形
  - `app/lib/daily-greeting.ts`: `sentByStaffToday`（画面・AIX・テンプレートが同じ関数）＋ `staffSentTodayFromDb`（サーバーで DB も見る）
  - AIX の `finalize` とテンプレート生成の出口で `applyDailyGreeting` を通す
    - 今日すでに送った → 冒頭の挨拶を消す（名前の行は残す）
    - 今日はじめて → 挨拶が無ければ付ける（物件ピックアップ・物件オススメ・物件確認した。代理契約の返答と管理会社宛ては付けない。【】・🌟で始まる通には付けない）
  - 夜の2通目以降の「夜分遅くに」もやめた（`selectGreeting`）
  - 以前に決めた挨拶の例外はそのまま: 初回の「ご連絡頂きありがとうございます」、夜にこちらから送る初回の「夜分遅くに失礼致します」、結果を届ける通の「お待たせ致しました」
- 全件監査: 過去60日の AIX 37通に当てて前後を読んだ。名前が重なる1つの形を直した
- 本番確認: `scripts/yuma-aix-daily-greeting-test.ts`（固定文の経路・2/2）
- 限界: 公式LINE（OA Manager）から送った通は記録に残らないので、それだけの日は「今日はじめて」になる

## 2026-09-22 「7万円くらい」→「7万円程」（竹内さん「くらいって等使わない」）
- 実物: お客様の条件フォーム「7万くらい」を AI がそのまま復唱し、スタッフが「7万円程」に直して送った
- 実送信365日 12,313通で「数量＋くらい／ぐらい」は2通だけ。スタッフの言い方は 以内427・程92・前後45・まで30・程度20（`scripts/audit-kurai.ts`）
- `normalizeKurai`（`banned-phrasing`）を `normalizeBannedPhrasing` に足した。返信生成・修正版・AIX・テンプレート・清書の全部が通る
  - 時刻は「16時頃」
  - 数量の無い「どのくらい」「何時くらい」「同じくらい」は触らない（実送信で普通に使う）
## 2026-09-22 🔴 「申込と取ってしまう」の根本原因 — 伏せ字処理が LLM の材料を丸ごと消していた（みなみさん事例）
- 実物: こちら「かしこまりました！！確認させて頂きます😊！！」→ お客様「お願いします🤭」→ 下書き「はい！！お申込み情報のご連絡ありがとうございます！！お気に召されましたらお申込みでお部屋を先に押さえさせて頂きますので…」
- 判断の記録（`reply_context_snapshot`）では、判断はすべて正しかった
  - ブレイン「確認中である旨を簡潔に受け止め、分かり次第連絡する」
  - 往復の判定 CP_ACK、台帳「確認約束は未履行」
  - つまり、上っ面の言葉で判断したのではなく、LLM に材料が届いていなかった
- 原因: DeepSeek に回す時の伏せ字（`pii-pseudonym` の `mask`）を、材料の塊（会話履歴・手本・ルール・ブレインの判断）に当てていた
  - 塊のどこかに申込の語と項目名（氏名・生年月日・勤務先…）が2つ以上あると、**塊全体**が「[お申込み情報を受け取りました（個人情報のため非表示）]」の1行に差し替わる
  - 物件検索の条件フォームが材料に入っている会話（YUMA 等）は先に除外されて無事だった。入っていない会話だけが壊れていた
- 証拠: みなみさんの2回の生成は、お客様の発言が違うのに入力が同じだった（キャッシュ読み 89,728・動的部分32トークン＝差し替えの1行）
  - 同じ形の事故の実例:
    - 9/20「全て見に行きたいです！」→「お申込み情報受け取りました」
    - 9/22「インフルで明日の内覧厳しく」→ 無関係な物件カード
    - 9/22「わかりました。ありがとうございます」→「お手隙の際にご査収ください」
  - 以前に `apply-claim`（出口）で落としていたのは、この症状だった
- 直した形
  - `maskBlock` を新設: 塊は落とさない。会話の発言1通ずつと「お客様の最新メッセージ」の欄だけを見て、記入済みの申込フォームならその1通だけ置き換える
  - 手本・ナレッジの塊は置き換えない（申込の流れの説明を「お客様が送った」と偽らない）
  - 返信生成（`maskUncachedBlocks`）・修正ループ・AIX（`maskOut`）を `maskBlock` に切り替えた
  - 置き換えの文は「[お客様が申込フォームに記入して送信…]」「[こちらが申込フォーマット（記入欄）を送付]」にした（受け取りましたと書かない）
- 確認
  - 書き出した実物の材料10個（条件フォームを抜いた状態）: 旧は6個が塊ごと31字に差し替わる → 新は0個
  - YUMA: 同じ場面で申込の語 0/2（開発サーバーは Claude の経路。DeepSeek の経路は本番で `scripts/audit-llm-context-dropped.ts` で見る）
- 教訓: 「LLM が変な文を書いた」時は、まず LLM に何が届いたか（使用記録の動的部分のトークン数）を見る
## 2026-09-23 ブレインの「毎回の分析」を DeepSeek に回せるか（竹内さんの問い）＋個人情報の点検
### 仕組み（もう切り替えられる状態）
- ブレインの呼び出しに層の名札を付けた: 毎回の分析 `brain_fresh` ／ 会話全体の分析 `brain_full`（`brain-core` の `brainHeaders`）
  - 申込以降は回さない印・会話 ID も一緒に付ける
  - 設定に古い `brain` と書いてあれば両方に当たる（後方互換）
- 切り替えは `LLM_ALT_ACTIONS` に `brain_fresh` を足すだけ。⚠ Vercel の環境変数は権限が無くて編集できないので、**コード側の既定を変える形**になる（自動返信の時と同じやり方）
### 質（`scripts/shadow-brain-deepseek.ts`・同じ会話を両方で走らせて突き合わせ）
- ⚠ **この20会話の数字は無効（信じない）**。`installAltProvider()` を `brain-core` の import **後**に呼んでいたため、
  Anthropic SDK が元の `fetch` を握ったままで、DeepSeek に1回も行かず **Claude 同士を比べていた**（2026-09-23 に判明）。
  取り直した正しい数字は下の「毎回の分析（fresh）を DeepSeek に回す」の節を見る。
- ~~20会話: AIX の選択 85%一致 ／ お客様の意図 80% ／ 段階 95% ／ 確認の種類 100% ／ 結果が出なかった回 0 ／ 所要は同等（中央値 8.7秒 対 8.2秒）~~
- 割れた3件のうち2件は DeepSeek の方が控えめで妥当（物件送付後の反応待ちで「AIX なし」等）
### 費用（`scripts/audit-brain-layer-split.ts`）
- ブレインは14日で $74.74。毎回の分析が90%（1,301回・$66.24）、全体の分析は10%（140回・$8.50）
- 毎回の分析を DeepSeek(v4-pro) にすると $11.44 → 月およそ **$117 の節約**
### 個人情報（竹内さん「問題は個人情報を deepseek 側が読み取ること」）
測ってから塞いだ（`scripts/audit-brain-pii-leak.ts`・`audit-form-in-window.ts`・`audit-prompt-customer-names.ts`）:
- 記入済みの申込フォームは、回りうる会話の **4.4%**（137件中6件）で直近15通に混ざっていた → ブレインの履歴から中身を落とす（「届いた事実」だけ残す）
- コロンが無い項目（「生年月日 2001.07.23」「・氏名、フリガナ 〇〇」）は伏せられていなかった → 伏せる線を足した（実データ135通・物件情報への誤爆0）
- ブレインは「この会話のお客様の名前」しか伏せていなかった（材料に**他のお客様の手本**が入るのに）→ 返信生成と同じ全顧客の名前で伏せる
- **プロンプト本文に実在のお客様の呼び名が45行**入っていた（例文・事例名）→「〇〇さん」「この事例」に置き換え
- 確認: 本名0 ／ 申込フォームの値0 ／ 携帯・メール・郵便番号0 ／ 他のお客様の名前0
- 残る前提: 会話の中身（物件・条件・お客様の発言）は DeepSeek に渡る（返信生成は既にそうなっている）。申込以降は回さない
---

## 毎回の分析（fresh）を DeepSeek に回す（竹内「①と②両方行う」2026-09-23）

**何をしたか**
- ① 毎回の分析を DeepSeek に回して実測 → **竹内さんの判断で Claude に戻した**
  （2026-09-23「これなら質落ちるから毎回の分析もクロードの方が良いね」）。
  既定では回らない。試す時だけ `LLM_ALT_ACTIONS` に `brain_fresh` を書く（影の比較スクリプトはこれを使う）。
  フル分析（`brain_full`）も Claude のまま。申込以降（DRAFT_SKIP_STATUSES）は今まで通り回さない。
  ②の並べ替えは**そのまま残す**（質に触らず費用だけ下がるため）。
- ② プロンプトの並べ替え。勝率表をキャッシュ側（`dynamicBrainSystem`）へ移し、会話ごとの材料を
  「フェーズで決まる物（アクションのルール・テンプレ・状態）→ 会話で当分変わらない物（条件・送付済み物件・内覧・タスク）
  → 毎回変わる物（時間・AIX履歴・行動台帳・約束・RAG）→ 会話履歴」の順に置いた。
  ステータス条件つきのルールと「現局面候補」の見出しは毎回の側に残す（ステータスで変わるため）。

**実測（10会話・同じ入力で両方を走らせた）**
| | action | customer_intent | checkpoint_stage | reply_mode | check_pattern | 所要(中央値) |
|---|---|---|---|---|---|---|
| Claude vs DeepSeek v4-pro | 9/10 | 6/10 | 10/10 | 9/10 | 10/10 | 9.9秒 → 6.7秒 |
| Claude vs DeepSeek flash | 9/10 | 3/10 | 10/10 | 9/10 | 10/10 | 9.9秒 → 4.1秒 |

**ただし「揺れ」の方が大きい**（同じモデルをもう一度走らせた時の自分同士の一致）
| | action | customer_intent |
|---|---|---|
| Claude 1回目 vs 2回目 | 9/10 | 8/10 |
| DeepSeek v4-pro 1回目 vs 2回目 | 7/10 | 4/10 |

→ Claude との一致率 90% は実力差というより**揺れの幅の中**。DeepSeek は速くて安いが、毎回の判断が安定しない。

**費用（キャッシュが温まった実測: read≈26,500 ／ キャッシュ外≈7,800 ／ 出力≈450）**
| | 1回 | 月（毎回の分析 約2,800回） |
|---|---|---|
| Claude Sonnet | $0.0542 | 約 $151 |
| DeepSeek v4-pro | $0.0066 | 約 $19 |
| DeepSeek flash | $0.0015 | 約 $4 |

**目で読んで分かった品質の差（10会話）**
- 良い: DeepSeek の「返信の方向」は具体的（エリア・家賃・間取り・約束の遅れまで書く）。Claude は抽象的。
- 悪い1: **言っていない約束を作る**。「家賃交渉・割引余地を管理会社に確認する」「コバルト心斎橋EAST を仮押さえ」など、
  こちらがしていない約束を方向に書いた（flash・v4-pro とも）。創作の入口になる。
- 悪い2: **場面の取り違え**。お客様が気に入った物件を送ってきた回（3db9db75）で、Claude は「募集状況を確認し御見積書」
  （＝竹内さんのルール通り）だが、flash は「重複しない物件をピックアップして送付」と読み違えた。
- 悪い3: **返信の方向が空で返る**ことがある（v4-pro・10件中1件）。下書きの芯が無くなる。
  → 歯止めを入れた: 別クラウドに回した時だけ、方向が空なら名札を `brain_fresh_claude` に変えて **Claude で1回取り直す**
  （`app/lib/brain-core.ts`・ログ `brain:alt-empty-direction`）。名札が `brain_fresh` でなくなるので差し替えの対象から外れる。

**⚠ 比較でやらかした罠（同じ失敗を繰り返さない）**
最初の比較は**まるごと無効**だった。`installAltProvider()` を `brain-core` の import **後**に呼んでいたため、
Anthropic SDK が元の `fetch` を握ったままで、DeepSeek に1回も行かずに Claude 同士を比べていた（一致率85〜90%が出て信じかけた）。
→ **差し替えは SDK を読み込む前に入れる**。確かめ方は「`installed` が出たか」ではなく
**呼び出しごとの `[llm-alt] {"route":"brain_fresh","provider":"deepseek"}` が出たか**で見る。

**道具**
- `npx tsx --env-file=.env.local scripts/shadow-brain-deepseek.ts --provider=claude   --n=10`
- `npx tsx --env-file=.env.local scripts/shadow-brain-deepseek.ts --provider=deepseek --n=10 [--model=deepseek-flash]`
- `npx tsx --env-file=.env.local scripts/shadow-brain-deepseek.ts --compare`（結果は `.shadow-brain/`・倉庫には上げない）
- `npx tsx --env-file=.env.local scripts/audit-brain-layer-pii-diff.ts`（層ごとに渡る個人情報の違い）

**個人情報（竹内さんの質問「毎回の分析とフル分析で渡る部分が違う？」への答え）**
違わない。**どちらの層にも同じ種類が入る**（会話履歴・ご希望条件・お客様の要約・顧客タイプ・セーブポイント・前回の分析）。
フル分析の方が約7,000字大きいだけ。だから「毎回の分析は限定的だから個人情報が渡らない」は成り立たない。
渡らないようにしているのは層ではなく**マスク**（`pii-mask`・本名/電話/申込フォームの値/他のお客様の名前）と、
**申込以降は回さない**歯止めの2つ。
---

## こちらの送信側をブレインに届ける①（竹内「①から着手する／AIXで何を押して送っているかも記憶にかけあわせたら」2026-09-23）

**きっかけ**: 竹内「今受信側に分析徹底しているが、こちらの送信側の部分は DeepSeek 管轄して渡すのはどうかな？
（こちらから送っている文の部分等・同じことを何度も言うことも防げると思う）」

### 測って分かったこと（足す前に測る）

**A. 直前のこちらの発言が分からないまま返信を作っている＝32.5%**（`scripts/audit-staff-side-gaps.ts`・直近60日・3,890場面）
2026-09-20 に docs_request / apply_done / screening_wait を足した後も、**別の顔ぶれ**が other に残っていた:
契約書類の返送待ち89 ／ こちらが用意した書類（緊急連絡先・内定通知書）70 ／ 在籍確認の代行38 ／
内覧の時間確定の返し32 ／ 管理会社への回答（更新料・退去費用）23 ／ 割引の限界の説明17。

**B. 催促されていないのに同じ宣言を言い直した＝639件**
ピックアップ398 ／ 内覧のご案内178 ／ 御見積書23 ／ いつでもご連絡16 ／ 募集状況の確認15。

**C. 原因は台帳の窓だった**（`scripts/audit-ledger-window.ts`・直近60日・245会話）
行動台帳は **直近6件しかブレインに見せていない**（`action-ledger.ts` の `slice(-6)`）。
実測で **エントリの 59.7%（1,381件）が窓から落ち**、しかも**その種類の最後の1回まで落ちた**のが
御見積書の宣言40会話 ／ ピックアップ宣言35 ／ 見積書送付31 ／ 確認の約束31 ／ 内覧の案内26 ／ 申込の案内25。
＝「もう言った」がブレインに届いていなかった。B の繰り返しの直接の原因。

**D. AIX の記憶は種類の名前だけだった**（実測: AIX 押下 1,356件）
旧: `【会話全体で使用済みのAIXアクション】property_send / estimate_sheet / …` ＝ **回数も時刻も無い**。
同じ AIX を同じ会話で2回以上押しているのは 物件オススメ110会話 ／ 物件送付74 ／ 見積書50 ／ 物件確認した43。

### 直したこと

1. **窓から落ちた種類の「最後の1回」を足す**（`action-ledger.ts` の `droppedKindDigest`・純関数）
   ```
   これより前にお伝えしたこと（種類ごとに最後の1回だけ・古→新）:
   ・9/10 10:00 見積書作成を**宣言**（まだ履行していない）
   ・9/11 10:00 内覧打診を**実行**
   → 同じ内容をもう一度伝える時は、前回から新しくなった具体（日程・時刻・物件の件数・金額・条件）を1つ足す。
     足せる物が無ければ短く受けるだけでよい。
   ```
   ⚠ **禁止にしていない**。設計知見「繰り返しは禁止にできない — 既に言った締めと、まだ言っていない具体を材料として渡す」に従った。
   実データでスタッフ自身が639件繰り返しているので、禁止にすると誤削除になる。
   種類は `LedgerKind` の有限集合なので行数に上限がある（実測 中央値3行・最大8行＝約60トークン／回）。
   窓に同じ種類が1つでも残っていれば足さない（二重に見せない）。

2. **AIX に回数と最後の時刻を足す**（`brain-core.ts` の `aixUsageDigest`）
   新: `property_check_result×10回（最後 9/1） / viewing_invite×7回（最後 9/2） / …`
   これで「10回も確認している」「内覧は9/2に案内済み」が台帳と突き合わせられる。

3. **全件監査で止めた**（`scripts/audit-ledger-digest-apply.ts`・89会話・287行を目で読んだ）
   足した行に「**8/3 募集状況等の確認を宣言（まだ履行していない）**」＝**50日前**の約束が出ていた。
   今さら結果報告として蒸し返しかねないので線を引いた: `STALE_PROMISE_HOURS = 14日`。
   超えたら「（14日以上前・その後の記録なし）」に変える（**行自体は消さない**＝「もう言った」は届ける）。
   線の根拠は `promise-tracker.PROMISE_STATS` の実測90%値（見積書48.1h／物件探し65.7h／確認116.5h／
   資料185.4h／**ご連絡196.4h＝8.2日**）。一番遅いご連絡でも8.2日なので14日超は「流れた」とみなす。
   14日は内覧の鮮度で既に使っている線と同じ（同じ事実に2つの線を作らない）。

### 竹内さんの「DeepSeek 管轄」案について（形を変えた理由）

方向は正しい（種類を足し続けるやり方は9/20に3つ足したら別の顔ぶれが出て限界が見えた）。ただし:
- **DeepSeek に要約させると創作する**（同日実測: 「家賃交渉を確認する」「仮押さえ」＝していない約束を書いた）。
  ここで創作が入るとブレインが「もう言った」と誤解して次の返信が壊れる。
- **申込以降は DeepSeek に渡さない歯止め**があるので、一番件数の多い契約書類の返送待ち89件は DeepSeek では埋まらない。
→ まず機械的に埋まる所（①②）を埋めた。残る自由な形は**要約ではなく原文の抜き出し**（本文に含まれるかを機械照合）で足す。

### テストと道具
- `npx tsx app/lib/__tests__/action-ledger.test.ts`（35件・fails=0。窓・鮮度・逃げ道の文を含む）
- `npx tsx --env-file=.env.local scripts/audit-staff-side-gaps.ts`（分類の抜けと繰り返し）
- `npx tsx --env-file=.env.local scripts/audit-ledger-window.ts`（窓から何が落ちているか）
- `npx tsx --env-file=.env.local scripts/audit-ledger-digest-apply.ts`（足した行を実物で目で読む）
### ②③は測ったうえで見送った（竹内「優先順位を考えて行う形で／③が質落とすならいれない」2026-09-23）

`scripts/audit-staff-kind-effect.ts`（直近60日・生成の記録3,106件を会話ログと突き合わせ）

**効果の天井を先に測った**
| | そのまま送信 | 似ている度 |
|---|---|---|
| 種類あり × セルあり | 32.7% | 0.777 |
| 種類あり × セルなし | 30.0% | 0.808 |
| 種類なし × セルあり | 30.4% | 0.752 |
| 種類なし × セルなし | 26.6% | 0.776 |

**最良と最悪の差は 6.1pt だけ**（種類の寄与2.3pt・セルの寄与2.7pt）。
以前の根拠（セルあり44.4% 対 セルなし24.6%＝20pt差）は、その後セルと台帳を埋めた結果**すでに埋まっていた**。
＝ 材料を足す路線はもう伸びしろが無い。

**② other の中身は「新しい場面」ではなく既存の種類の判定漏れだった**
実物846件を読むと: 審査状況の確認（→screening_wait）・募集終了や管理会社の回答（→confirmation_reported）・
AIXの記録がそのまま本文（→property_send）・身分証明書の依頼（→docs_request）。
しかも取りこぼしている場面の そのまま送信率は **基準（31.8%）と同じか上**:
審査状況40.0% ／ 物件を推す一言47.8% ／ AIXの記録40.0% ／ 確認結果31.0% ＝ **分類が無くても困っていない**。
落ちていたのは3つだけ: こちらが用意した書類12.5%（16件）・割引の限界21.7%（23件）・内覧の時間確定11.1%（9件）
＝ 60日で48件・全体の1.5%。
件数が一番多かった「契約書類の返送待ち89件」は**申込以降でそもそも下書きを作らない**ので分類しても効かない。
→ 設計知見「件数の多い塊だけ種類にする」に照らして **②は見送り**。

**③（DeepSeek にまとめさせる）は入れない**
理由は2つ、どちらも実測:
1. 材料を足しても質は 6pt しか動かない（上の表）＝ ③の上振れが見込めない。
2. DeepSeek に要約させると**していない約束を書く**（同日実測: 「家賃交渉を確認する」「仮押さえ」）。
   ブレインが「もう言った」と誤解して次の返信が壊れる。
＝ 得るものが無く、創作の危険だけ乗る。竹内さんの条件「③が質落とすならいれない」に該当。

**①（もう伝えたこと）は別の物差しで見る**
①は そのまま送信率ではなく「催促されていないのに同じ宣言を言い直した件数」（実装前 639件／60日）で測る。
効果の確認は `npx tsx --env-file=.env.local scripts/audit-staff-side-gaps.ts` を後日もう一度回して比べる。
---

## ブレインと生成のギャップを埋める（竹内「ブレインの部分にギャップがある／状況把握を強める」2026-09-23）

### 見つけたギャップ（`scripts/audit-brain-generation-gap.ts`・直近120日・ブレインの値が残る214件）

**`effectiveReplyDirection` は早い者勝ちの if-else で、ブレインの方向は11番目**
（条件提示・内覧キャンセル・ネガ文脈・感謝返し・不安対応・往復セル・AIXアクションが全部外れた時だけ採用）。
採用されないと**生成プロンプトに1文字も入らない**（`brainGuidanceNote` には note と勝ちパターンしか載っていない）。

| | 件数 |
|---|---|
| ブレインの方向がそのまま使われた | 19.5% |
| **別物に差し替わった** | **56.3%** |
| ブレインが方向を出していない | 24.2% |

差し替わった121件で「スタッフの実送信はどちらに沿ったか」を内容語で比べると
ブレイン 37.2% ／ 生成 39.7% ／ どちらとも言えない 23.1% ＝ **ほぼ互角**。
実物を読むと理由が分かる:

- 型（生成）は**どう書くか**（開口語・構成・字数・禁止）を持つ
- ブレインは**何について書くか**（平野区・別保証会社・社員証の代替）を持つ
- スタッフの実送信は**両方**を持っていた（「かしこまりました！！」＋「平野区も含めまして…ピックアップ」）

→ 置き換えではなく**足し算**にする。

### 鮮度が質に直結していた（状況把握の本丸）

| ブレインの判断 | 件数 | そのまま送信 | 似ている度 |
|---|---|---|---|
| T1（新鮮） | 151 | 43.0% | 0.784 |
| **T2（古い）** | 13 | **7.7%** | **0.517** |
| T3（判断なし・フォールバック） | 51 | 35.3% | 0.791 |
| isCachedMeta=true（分析を省いた） | 12 | **16.7%** | 0.596 |

**「判断が無い」より「古い判断がある」方が悪い**。材料を足すより先に見るべき軸。

### 直したこと

`app/lib/brain-specific-note.ts`（純関数・テスト25件）を作り、`tpoGuidanceNote` に1行足す:
```
- 🧠 今回ブレインが掴んだ中身: 日本橋1・2丁目エリアの物件を新規ピックアップする
  → 上の「返信の方向性」は**型**（開口語・構成・字数・禁止）として守り、この中身を本文で扱う内容にする。
    型とぶつかる場合は型を優先し、この中身は書かない
```
足さない場面（設計知見「同じ事実に『書け』と『書くな』を別の場所から渡さない」）:
- 新しい提案を禁止している型（内覧キャンセル・断り・否決報告・強推し直後・感謝返し・一時保留・検討中）
- 古い判断（`effectiveReplyDirection` と同じ鮮度ゲート）
- 既に型に同じことが入っている
- **中身がゼロの抽象文**（「物件提案を再開する」「条件に合う物件を提案する」）
  ← 全件監査で実送信と内容語が1語も重ならなかった物の大半がこの形だった。
    ⚠ 線は「固有名詞や数値を含むか」にしない（それだと「別保証会社の可否を確認」まで落ちる＝誤削除）

止める時は `BRAIN_SPECIFIC=off`。

### 全件監査（`scripts/audit-brain-specific-apply.ts`）

- 足される **76件（35.5%）**／足さない: 方向を出していない51・提案禁止の場面30・既に型にある/古い57
- 足す中身の内容語が実送信に半分以上ある 24件（31.6%）→ そのまま送信 **75.0%**
- 1語も無い 18件（23.7%）→ そのまま送信 27.8%
- 危ない足し方（型とぶつかる・本文を引用している）は見つからなかった

### ⚠ 質が上がったかは**まだ測れていない**

YUMA の本番経路で2回試して、2回とも測れなかった:
1. 短いお礼の後の場面 → 6回とも `[返信不要]`（本文が1通も出ない）
2. エリア追加の依頼 → 6回とも AIX 誘導（property_send / property_check_result）で下書きが出ない

どちらもシステムとしては**正しい振る舞い**。実データ（`ai_reply_examples`）は「下書きを作った場面」だけが
残っているので、そこから写した場面が YUMA でも下書きになるとは限らなかった。
→ 効果の確認は本番に出して1〜2週間後に `audit-brain-generation-gap.ts` を回し直して比べる。
### AIX の履歴を「日にち」から「時刻＋どれだけ前か」に（竹内「時間でもしたらどうかな？」2026-09-23）

**測ってから直した**（`scripts/peek-aix-time-granularity.ts`・直近60日・AIX 1,356件）
- お客様が返すまで **中央値1.1時間 ／ 1時間以内が49.1% ／ 同じ日のうちが73.9%**
- 同じ会話×同じ AIX の組609のうち、**複数回・同じ日が混ざるのが16.1%**（日にちだけだと区別できない）
- 同じ日に続けて押す間隔は **中央値0.1時間（6分）・1時間以内が69.1%**

＝ AIX の動きは分・時間の単位なのに、ブレインには日にちでしか渡していなかった。
ブレインのルールに「物件送付直後で顧客の反応がまだ無い場合は aix:null」があるのに、
**「直後」かどうかを判断する材料が無かった**。

**直したもの（2か所）**
| | 旧 | 新 |
|---|---|---|
| 使用済みAIX一覧 | `property_recommendation×10回（最後 9/18）` | `property_recommendation×10回（最後 9/18 18:25・5日前）` |
| 直近3件の並び | `最新:property_send`（時刻なし） | `最新:property_send[9/22 15:24・16時間前]` |

実物で確かめた効き目（会話 d25e07d1）:
- 旧「property_recommendation（最後 9/22）／ property_send（最後 9/22）／ property_check_result（最後 9/22）」
  → 全部9/22で**順番も間隔も分からない**
- 新「15:29・16時間前 ／ 15:24・16時間前 ／ 11:36・20時間前」
  → **物件確認(11:36) → 物件送付(15:24) → 物件オススメ(15:29＝5分後)** の流れが読める

**「どれだけ前か」は `jst-date.jstAgo` に集めた**（日時の計算はこのファイルの関数だけで行う決まり）。
境目は60分（分→時間）と48時間（時間→日）。48時間にするのは「昨日の朝」を『1日前』と丸めると
当日か前日かが消えるため（promise-tracker の hStr と同じ境目に揃えた）。テスト8件。
増えるのは1種類あたり約10文字（7〜9種類で約50トークン）。毎回変わる側のブロックなのでキャッシュには影響しない。
### 送信と返信のバランスを学ばせる（竹内「送信の時間にたいしてどのように返信しているかも学べば」2026-09-23）

`scripts/audit-reply-timing.ts`（直近180日・メッセージ21,672通・こちらの送信5,187通・連投はまとめた）

**① 送ったものの種類で返り方が全く違う**
| 送ったもの | 返信あり | 1時間以内 | 中央値 | 75% | 90% |
|---|---|---|---|---|---|
| 内覧のご案内 | **100.0%** | 60.8% | 20分 | 2.8時間 | 20.4時間 |
| 物件確認した | 95.3% | 59.7% | 27分 | 3.3時間 | 25.0時間 |
| 見積書 | 93.7% | 54.6% | 21分 | 3.2時間 | 24.1時間 |
| 手打ち | 92.9% | 49.3% | 43分 | 7.2時間 | 46.6時間 |
| 物件送付 | 83.3% | 38.7% | 1.7時間 | 16.3時間 | 3.3日 |
| **物件オススメ** | **72.8%** | 32.1% | 1.7時間 | 25.5時間 | **5.1日** |

→ 「物件オススメを送って2日返事が無い」は**普通**。「内覧のご案内を送って2日」は**異常**。
  種類を渡さずに経過時間だけ渡すと、同じ沈黙が逆の意味に読まれる。

**② 成約側とそれ以外**
| | 返信あり | 1時間以内 | 中央値 |
|---|---|---|---|
| 申込以降まで進んだ会話 | 99.5% | 57.4% | 28分 |
| それ以外 | 88.8% | 46.1% | 49分 |

**③ 送った時間帯（JST）** — 早朝5-8時が一番悪い（1時間以内28.8%・中央値3.4時間）、昼12-14時が一番良い（52.3%・31分）

**④ 返事が無い時に次を送るまで** — 全体の中央値19.5時間。成約側5.0時間 ／ それ以外22.9時間

**⑤ 通数のバランス（ここが一番効く）**
| | こちら | お客様 | 比 |
|---|---|---|---|
| 申込以降まで進んだ会話（35件） | 57通 | 66通 | **0.90**（お客様の方が多い） |
| それ以外（271件） | 23通 | 10通 | **2.00**（こちらが2倍送っている） |

→ **たくさん送ることと成約は結びついていない**。一方的に送っている会話ほど進んでいない。
  ⚠ 因果は片方向に決めない（進んでいるから返ってくる、の向きもある）。だから**指示ではなく材料**として渡す。

### 実装

`app/lib/send-reply-timing.ts`（純関数・テスト26件）。実測の表はハードコード
（学習で動く物ではないので DB に置かない＝竹内さんの方針）。ブレインの【時間情報】の直後に入る。

```
【⏱ 送信と返信のバランス（実測 180日・こちらの送信5,187通）】
- お客様は【見積書】から 3.1時間後に返信した（実測: 中央値 21分 ／ 75% 3.2時間 ／ 90% 24.1時間）
  → 中央値は過ぎたが4人に3人の範囲内（75%が 3.2時間）
- この会話の通数: こちら 52通 : お客様 15通（比 3.47）
  実測: 申込以降まで進んだ会話の比は 0.90 ／ それ以外は 2.00
  → 今はこちらが多く送っている側。送る量を増やすより、お客様が返しやすい形かを見る
```
「待て」「追え」とは書かない（設計知見「AIX の要否・種類はブレインだけが判断」）。テストで命令形が入らないことも確かめている。

### ⚠ 途中で気づいて作り直したこと

最初は「送ってから何時間経ったか（＝あと何時間待つか）」を渡す形にしたが、全件監査の出力が
**全部「0分経過」**になって気づいた: **ブレインが走るのはほとんどお客様が返信した瞬間**（line-webhook 経路）で、
その時点では待ち時間は意味を持たない。効くのは「**今回は何時間で返してきたか**」を実測と比べること
（いつもより早い＝熱が高い／遅い＝冷めかけ）。実測で 81.7% がこの形だった。
監査の「今」も、最後のメッセージの時刻ではなく**最後のお客様の発言の時点**に直した。

### 全件監査（`scripts/audit-send-reply-timing-apply.ts`）
- 出る会話 208件 ／ 1回あたり 234字（約106トークン）
- 返信の速さが出た 81.7% ／ こちらが多く送っている 44.2%
- 実物を目で読んで、言い過ぎ・断定・個人情報は無し
### AIX の「送った意味」＝どういう場面で押されているかを学ばせる（竹内 2026-09-23）

竹内「送った意味をちゃんと理解できているのか。AIXのボタンのそれぞれの送ったことの意味をちゃんと理解すれば、
状況とそこでAIX押してること分かればもっと精度高くなる」

**渡していなかった物**: ブレインが持っていたのは AIX_CAPABILITY_MAP（そのボタンが何を生成するか）・
次打ちマップ（次に何を押すか）・勝率表（成約率）だけ。**どういう場面で押すのか**が1つも入っていなかった。

**実測**（`scripts/audit-aix-trigger.ts`・180日・押下1,826件。直前のお客様の発言があるものだけ）

| AIX | 件数 | 成約側の会話 | 発言から押すまで | 型 |
|---|---|---|---|---|
| 申込へ | 72 | **43.1%** | 0.5時間 | 応える |
| 内覧のご案内 | 101 | **41.6%** | 0.5時間 | 応える |
| 待ち合わせ場所 | 74 | 31.1% | 0.3時間 | 応える |
| 物件確認した | 291 | 29.2% | 2.7時間 | 応える |
| 見積書 | 242 | 22.3% | 1.9時間 | 応える |
| 物件送付 | 397 | 16.4% | 9.2時間 | こちらから |
| **物件オススメ** | 576 | **13.9%** | **22.2時間** | こちらから |
| 条件ヒアリング | 44 | 4.5% | 0.7時間 | 応える（初回） |

**押すまでの速さと成約側の割合がきれいに対応している。**
押した後のお客様の反応も型どおり: 内覧のご案内→日時が返る ／ 申込へ→本人確認書類の画像 ／
物件オススメ→「新着の物件などは今のところはないでしょうか？」（＝まだ探している）。
今日測った返信率とも整合（内覧のご案内は返信100%、物件オススメは72.8%）。

**目で読んで分かったこと（実務の順序）**
AIX【物件確認した】の直前の発言に「初期費用しりたいです」「こちらのお部屋の見積もりが欲しいです」が並んでいた。
＝ 費用を聞かれても、実務は**先に募集状況の確認を報告してから**見積書に進む。
『費用を聞かれた＝見積書』と単純に結びつけると1手ずれる。この順序はプロンプトのどこにも書かれていなかった。

### 実装

`app/lib/aix-scene-stats.ts`（純関数・テスト13件）を **staticBrainSystem（1時間キャッシュ側）** に入れた。
会話に依存しないので毎回作り直さない。静的ブロックは 28,882→31,010字（+2,128字・約965トークン）だが
キャッシュ読みなので費用はほぼ増えない。

⚠ **固有名詞は型に置き換えた**（竹内方針2「物件名を生成に持ち込まない」）。
実物は「プリレス〇〇bloom1302号室紹介可能でしょうか？」「7/2いけますか？」だが、
そのまま載せると物件名が生成プロンプトに入って本文に写る経路ができる。
→「〇〇号室紹介可能でしょうか？」「〇/〇いけますか？」にした。型は失われない。
テストで「実在の物件名・号室・本名・具体的な日付が入っていないこと」を形で確かめている。

⚠ **禁止にしない**。「物件オススメを押すな」は間違い（相関であって因果ではない・段階が違うだけ）。
「今お客様が何を求めている場面か」を読む材料として渡す。テストで命令形・禁止形が入らないことも確かめている。
---

## 2026-09-23 のまとめ（入れた物・入れなかった物・残っている抜け）

### 入れた物

| 何を | 効果の測り方 | 状態 |
|---|---|---|
| 台帳の窓から落ちた種類の最後の1回を足す | 繰り返し件数（実装前37件/60日） | 入れた・効果は未測定 |
| AIX の履歴に時刻と「どれだけ前か」 | — | 入れた |
| 送信と返信のバランス（AIXの種類×返信時間） | — | 入れた |
| AIX が押される場面（応える型／こちらから型） | — | 入れた（1時間キャッシュ側） |
| ブレインの中身を生成へ届ける（採用されなくても） | そのまま送信率 | 入れた・効果は未測定 |
| ナレッジ15件→11件の importance を 7→8 | — | 入れた（4件は後で戻した） |
| **会社の事実を聞かれた時だけ固定で渡す（8件）** | 誤爆2.35%・テスト23件 | 入れた |

### 測って入れなかった物（3つ）

1. **ブレインの毎回の分析を DeepSeek へ** — 費用は月$151→$19。だが自分同士の一致が action 7/10・intent 4/10 と揺れが大きく、していない約束（家賃交渉・仮押さえ）を書いた。竹内さん判断で Claude のまま。
2. **ナレッジを category ごとの枠で引く** — 「長文が独占している」の前提が崩れた（実際の検索30問で applying_pattern **0件**）。per_category=4 を入れると 類似度0.68 の pattern を落として 0.57 の phrase を入れる改悪。RPC は削除。
3. **検索の問いから定型の挨拶を落とす** — 自然実験では正解が 2位→11〜14位 と明確だったが、実データ14件では 上がった1／下がった4／枠に入った数 3→2。巻き戻した。

⚠ 3回とも「もっともらしい仮説＋一部の綺麗な証拠」で実装に入り、全件監査で止まった。
**実装の前に『この打ち手の効果の天井はいくつか』を1つの数字で出す**（材料を足す路線の天井は 6.1pt と測れていた）。

### 竹内さんの指摘で覆った判断（2回）

- 「**エポス否決なら全保連・GTN等で審査可能**」→ 物件によって保証会社が違うので固定してはいけない。
  同じ線で見直して4件を importance 8→7 に戻した（こちら退去後クリーニング／こちらの費用は前家賃／保証人なしでも審査可能）。
- 「**importance をさげたら質落ちるからしない**」→ 正しかった。下げていたら日時入りの1回限りの文（270件）と
  文の構成の説明（2,313件）が大量に入っていた。

### 学習ループ側で分かったこと

ナレッジ 11,385件の中身:
- **文の構成の説明 2,313件（20.3%）** ← 構成は質に効かないと別の実測で分かっている
- 日時が焼き込まれた1回限りの文 270件（2.4%）
- 学習が失敗した記録 9件（「この会話内容だけでは具体的な状況やパターンを抽出できないため」が検索に出る）
- 物件名と号室つき 24件
- **一度も使われていない 7,093件（62.3%）**

＝ ためる側（analyze-diffs）が「質に効かないと分かっている物」を2割ためている。
importance も1軸に潰れていて、1回限りの文と会社のルールが同じ7に並ぶ。

### 残っている抜け（次はここから）

1. **下書きへの混入** — 最終チェックのJSON 5件・AIの作業メモ12件・生成失敗の印10件。
   全体の0.4%だが**実送信に2件残っており、9月にも出ている**（現役）。自動返信ではそのまま届く。
2. **「最大限割引しました」の場面分け** — AIX【物件確認した】で15回消されている。
   実送信では91.6%が「最大限割引」つきなので言い回しは主流で、悪いのは場面（見積書単体は長い形・物件確認と同送は短い形）。
   ⚠ **同じ指摘が 2026-09-20 にも出ていて直っていない**。
3. **申込の項目が書けていない** — スタッフが足した行の10位に「・勤務先電話番号」18回。
4. **style カテゴリ847件が使われた率0.1%**。
5. **ナレッジの62.3%が一度も使われていない**。

### 通常返信（自動返信になる経路）の質

3,050件を直しの大きさで見ると、通常返信は **大きく書き直し17.5%＋別の文13.5%＝31.0%**。
見積書は4.9%・物件オススメは5.3%なので桁が違う。原因の内訳（似ている度0.35未満・96件）:
言い方だけ45.8% ／ **場面が違う31.3%** ／ 答えを持っていない15.6% ／ 混入7.3%。
「場面が違う」の中身は (A)知らない事実の創作 (B)AIが知り得ない事実 (C)場面の取り違え (D)受け身の締め。
**(A) に効くのが今日入れた「会社の事実を固定で渡す」**。残りは未対応。

---

## 2026-09-23（追記）場面ごとに割り直して分かった「物件確認した」の本当の穴

### 🔴 私の測り違いと差し戻し
`aix_action` を `property_check_result*` で**ひとまとめ**に数えて「探索の継続 実送信6.9%／生成25.9%」と出し、
その率を渡す指示（`app/lib/check-result-shape.ts`）を書いた。**型ごとに割ると別の絵**だった:

| 型 | 件数 | 「引き続きピックアップ」実送信 | 生成 |
|---|---|---|---|
| `property_check_result_available` | 67 | 0.0% | 1.5%（**ズレていない**） |
| `property_check_result_unavailable` | 20 | 35.0% | **100.0%** |

available は per-property の固定テンプレなので元から揃っていた。unavailable の1つの穴が全体の率を押し上げていた。
書いた指示は「会話を合わせる」経路（available で 15/179＝**実運用の8%**）にしか届かず、載せた率も両方の型に対して誤り。
→ **route.ts の変更・`check-result-shape.ts`・そのテスト・YUMA テストを丸ごと削除して戻した。**
→ `scripts/audit-check-result-structure.ts` に **⑥ aix_action ごとに割る**節を足した（再発防止）。

### 測って「入れなかった」物（監査で止めた）
1. **unavailable の固定テンプレ**（`route.ts:5623 buildUnavailableMessage` / `:4874 cmBuild`）
   実送信88通（365日・本番と同じ `STAFF_PICKUP_DECL_RE`）では
   「引き続き…ピックアップしてお送りします」は **20.5%** しかない（テンプレは100%）。
   1行目も4分割（いきなり報告22.7%／お世話になっております22.7%／お待たせ20.5%／名前だけ19.3%）で過半数なし。
   分かれ目を **7軸×4窓** で探したが全部平ら（直前のピックアップ宣言 7日 20.7%対20.3%／`waitedUsedLastTime` は88通中2通しか当たらない）。
   唯一きれいに割れたのは「同じ通で物件も送っている→ピックアップ宣言 0/23」だが、この場面のテンプレは物件を同封しないので使えない。
   ⚠ **20%帯は「必須」にも「禁止」にもできない**。次に着手するなら**スタッフのチェック欄1つ（既定オフ）**が唯一の筋。コードで自動判定しない。
   監査: `scripts/audit-unavailable-pickup-line.ts`
2. **「最大限割引しました御見積書」の場面分け**（9/20・9/23 と2回出していた宿題）
   実送信432通のうち長い形78.5%。**物件を2つ以上並べる通は 160/162＝98.8%**でテンプレは正しい。
   ズレているのは**物件1件だけの通（52.6%）**だけ。ただし過半数なので現状維持。
   他の軸（前に最大限割引と言ったか・AIXの種類・金額の記載・申込あり n=7）はすべて平ら。
   監査: `scripts/audit-max-discount-scene.ts`

### 確定した事実（次の人が測り直さなくてよい）
- **通常返信（1,688件）は構成のズレが無い**（全役割5pt以内・3行103字 対 3行110字）。通常返信の弱さは**構成ではなく中身**。
- AIX【物件確認した】の本流は**コードの固定テンプレでLLMを通らない**（available 121+43件／conversation_match は15件）。
  プロンプトに指示を足しても届かない。直すならテンプレのコードを直す。
---

## 2026-09-23（追記）ブレインは「申込までの順番」と「ゴール」を持っているか（調査・変更なし）

竹内「契約とか申込とか内覧とか見積とかの違いや場面について理解しているのかな／どんな順番で申込まで誘導できるかも／長期的な思考も持ってお客さんを誘導しているのかな」
→ 監査: `scripts/audit-brain-funnel.ts`（読み取りのみ・4つの物差し）

### 分かったこと
1. **順番は合っている**。成約側37会話の AIX 初出順（物件送付1.57→オススメ2.41→物件確認2.74→見積3.00→内覧3.93→待合せ4.62→申込4.96）＝プロンプトの黄金フロー。
   ⚠ プロンプトは物件確認を「割り込み」と書くが、実データでは成約側65.5%で3番目に**いつも**入る。
2. **次の一手は先走らない**。同じ段階65.8%／後ろ14.3%／先9.1%／提案なし8.2%。「後ろ」は返信時点の判断 vs 確認後に押した AIX の測り方の差。
   穴: 最初の段階（first_reply/hearing）では**43.5%で AIX を出していない**（スタッフは物件送付・条件ヒアリング）。
3. **長期の戦略は持っている**。brain_strategy（closing_strategy・next_steps）は鮮度中央値0日、本人確認書類・鍵引渡しまで具体的。生成には「予定ステップ Step1 のみ・先取り禁止」で届く。
4. **遅れているのは DB の status**。進行中117会話のうち **27.4%（32件）で status がブレインの段階より後ろ**（proposing なのにブレインは applying）。
   原因: `line-webhook tryPromoteToApplying` はテキスト＋画像の両旗が要るが、**画像の旗は0件**。
   影響: ①ブレインへの「現在のステータス: 物件提案中…内覧提案はしない」が自分の戦略と矛盾 ②段階一致の実例・ルールが古い段階 ③`DRAFT_SKIP_STATUSES` が古い status を見る（DeepSeek への実害は llm_usage_logs で**0件**を確認）。
5. **申込導線の位置がずれている**（段階ごとの締め）:
   - 物件オススメ: 実送信4.8%／AI 17.1%。AI が書いた48件のうち**73%をスタッフが消す**。`buildMoveInDeadlineNote` の「通常2週間…添えること」行は AI 15件→消された11件。
   - 見積書（成約側）: 実送信20.0%／AI 7.5%。物件確認した（成約側）: 31.8%／18.2%。＝スタッフは物件と費用が出そろった段階で申込の一文を添える。AI は逆。

### 次に直せる物（今回は変更していない）
- `buildMoveInDeadlineNote` の「添えること」→ 実送信率を渡して選ばせる形（入口・4.8%なので必須にしない）
- status の昇格: 画像の旗の立て方（`applying_image_received`）か、読む側を `checkpoint_stage` に寄せるか。**両方を別々に直さない**
- 最初の段階でブレインが AIX を出さない43.5%（ヒアリング直後の最初の一手）
---

## 2026-09-23（追記）課題①: 物件オススメの「申込の一文」を率で渡して選ばせる形に直した（入口だけ・出口は入れない）

竹内「順に改善する。実際の成約データや直近のLINEを参考にずれをなくすように」→ 上の「次に直せる物」の1つ目を実装。
監査: `scripts/audit-recommend-apply-line.ts`（読み取りのみ・⑧に直す前後の指示文を出す）／テスト: `app/lib/__tests__/apply-line-rates.test.ts`（28件・実物の文）

### 実測（AIX【物件オススメ】・ai_draft と sent_reply が両方ある267件・2026-08〜09）
- 申込の語: 実送信 **6.0%**／AI 18.0%。AI が書いた48件の **35件（72.9%）をスタッフが消す**。AI が書かない219件でスタッフが自分から足したのは **3件（1.4%）**＝人が自分から選ばない形
- 「お申込みから審査・ご契約・入居まで通常2週間…」の行（旧 `buildMoveInDeadlineNote`「添えること」）: AI 15→消11・実送信1.5%・**スタッフ自筆0通**＝創作文（feedback_no_invented_phrases）
- 状況で割った線: 退去予定 9.3%（4/43）／即入居 **1.6%（1/61）**／見積書同封 **1.4%（1/69）**／成約側 13.2%（5/38）／空室かつ入居希望日あり 7.3%。**過半数に届く状況は一つもない**
- 退去予定の通の締め（実送信）: 申込誘導9.3%／内覧誘導11.6%／**誘導なし79.1%**。recommend-closing の「申込34 vs 内覧9」は「締めに誘導がある時」の条件付きの率だった
- 月別: 8月 実送信9.7%／AI12.9% → 9月 5.5%／18.6%（消34/44）＝9月に AI の書きすぎが増えていた

### 入れた物
1. `app/lib/apply-line-rates.ts`（純関数・率の出所を1か所に）: `RECOMMEND_APPLY_LINE_STATS`／`buildRecommendApplyLineNote`（動的ノート・既定は「基本は書かない」・見積書同封1/69・即入居1/61は「書かない」・退去予定は「誘導を入れるなら申込誘導、締め自体は必須ではない」・入居希望日の余裕は事実と率だけ渡し「断言してよいが必須ではない」）／`buildApplyLineStageRateNote`（見積書20.0%・物件確認した31.8%の率だけ。**今回は呼んでいない**）／`detectRecommendApplyLine`（ログ・監査用の分類器。出口では使わない）
2. `app/api/aix/action/route.ts`: `buildMoveInDeadlineNote` の末尾2行（「…添えること」）を余裕日数の**事実だけ**に。`recSystemDynamic` に動的ノートを追加（静的ブロックのキャッシュを割らない）。`recSendState` を上に移して同じ判断を共有。生成後に `tag=aix:recommend-apply-line` で kind（two_weeks／apply_cta／apply_status／null）を**測る**（本文は変えない）
3. `app/lib/recommend-closing.ts` `buildRecommendClosingNote`: 退去予定側「締めに誘導を入れるなら申込誘導・締め自体は必須ではない（誘導なし79%）」／空室側に「申込の一文は書かない（実送信4.7%）」を1行

### 入れなかった物（コードのコメントにも残した）
- **出口**（申込の一文を落とす）: 実送信に16件（6.0%）正当な用例があり誤削除0にできない
- 静的 `MOVE_IN_TIMING_RULE`「ご希望の〇月入居に対応可能」と記載する（実送信4.5%）／`recommendation-frame` の「CTAは内覧誘導または申込誘導（中〜強）」: 静的ブロック（キャッシュを割る）と両経路の冒頭フレームに絡む → 動的ノートの効きを2週間測ってから第2段
- 空室側の「締めは内覧の誘導でよい」（実送信は誘導なし59.9%／ご査収のみ28.8%／内覧誘導6.6%）も強すぎるが第2段

### 2週間後にやること
- `DAYS=14 npx tsx --env-file=.env.local scripts/audit-recommend-apply-line.ts` → AI率が実送信率（6%前後）に近づき「消された」が減り「スタッフが足した」が1〜2%のままか。AI率が0%まで落ちて退去予定の通で足されるようになれば振り子（2択の強さを揃える）
- Vercel ログ `tag=aix:recommend-apply-line` で kind 別の件数（two_weeks が0になっているか）
- YUMA（dd34f5b0…）で3通（11月入居希望・見積書同封・退去予定）を生成して目で読む（デプロイ後）

---

## 2026-09-23（追記）「申込以降は DeepSeek に回さない」の根拠を status 以外にも広げた

竹内「お客さんから送られた画像の読み込みも申込まで deepseek で行えばよいのでは／本人確認書類はマスキング／AIXの申込へボタンがトリガーにする」

### 画像は Claude のまま（変えない）
- お客様の画像を読むのは `line-webhook extractImageContent` 1か所（Haiku・分類＋書き起こし1回）。**1日6.4回・月 $0.66**。DeepSeek にしても月 $0.6 の節約
- 「本人確認書類だけマスク」は不可能（分類が同じ呼び出しの中で決まる）。申込へ押下をトリガーにしても本人確認書類の **17.6%（13/74）は押下前に届く** → ゼロにできないので替えない

### 文と AIX の経路の歯止めが**実際に漏れていた**（ここを直した）
- 従来の判定は `conversations.status` だけ。status は27.4%の会話で遅れる
- llm_usage_logs（9/19〜）: DeepSeek へ回った **返信生成 157回中 37回（6会話）**、**AIX 物件オススメ（画像経路）171回中 114回（5会話）** が申込へ押下・本人確認書類の後
- 画像経路（vision-alt）には申込以降の歯止めが**そもそも無かった**
- 直し: `app/lib/post-apply.ts` `resolvePostApply`（status ∪ 印 is_post_apply ∪ 申込へ押下 ∪ 本人確認書類受信）を3か所が同じ物として読む
  - `generate-reply/route.ts` postApplyConversation
  - `aix/action/route.ts` setupAltProviderGuards（ctx.postApply）
  - `aix/action/route.ts` callClaudeVision の vision-alt 分岐（`!ctx.postApply` を追加）
- 読めなければ例外 → 呼び出し側が「外に出さない」側へ倒す（fail-closed）
- ⚠ 下書きを作る／作らない（DRAFT_SKIP_STATUSES）は**別の事実**なので同じ集合にしていない
- 監査: `scripts/audit-post-apply-gate.ts`／テスト `app/lib/__tests__/post-apply.test.ts` 9件
### （同日追記）否決で段階を戻したら、また渡してよい（時間順の判定に変更）
竹内「一度申込にした人でも審査が否決となって再度物件提案中にもどる場合もあるから、その場合は渡してよい／申込からの審査中は渡らないようにする」
- ③申込へ押下・④本人確認書類は**永続にしない**。スタッフが段階を戻した時刻 `conversations.status_manual_back_at`（状態変更 page.tsx:3453 と「申込以降」解除ボタンで付く）が③④の最後より**後**なら申込前に戻る
- 戻した後にまた申込へを押せば③が新しくなるので、また申込以降。status が申込・審査中なら常に Claude
- 実物: 戻しの印がある9会話中8会話が申込へ押下の後の戻し。今の339会話では 押下14・書類5 が新たに申込以降、**5会話は戻したので申込前**
- ⚠ YUMA には 8/3 の申込への記録があるので、テスト用に戻しの印を付けた（DeepSeek を試す時は印を新しくする）
- テスト15件・`scripts/audit-post-apply-gate.ts`（本番クライアントの実確認つき）
---

## 2026-09-23（追記）課題②: 申込（applying）への自動昇格を「AIX【申込へ】＋フォーム文」「本人確認書類」でも通るようにした（入口だけ・読む側は触らない）

竹内「順に改善する。実際の成約データや直近のLINEを参考にずれをなくすように」→「次に直せる物」の2つ目（status の昇格）。
監査: `scripts/audit-applying-promotion.ts`（読み取りのみ・本番と同じ純関数を import＝四者同名）／テスト: `app/lib/__tests__/applying-promotion.test.ts`（35件・実物の並び）／修復: `scripts/repair-applying-status.ts`（既定 dry-run）

### 実物（DB status がブレインより後ろ 32件）
- 画像の旗（applying_image_received）が0件の理由は**語のずれ**: 旗は直近72h以内のスタッフ発言に /申込書|申込用紙|ご記入|入居申込/ が要るが、後ろの32件でこの語を含むスタッフ発言は1通だけ。申込の案内は AIX【申込へ】で行われ、押した直後2h以内のスタッフ発言の語は 申込=22/22・フォーマット=21・本人確認=21・免許=21・マイナンバー=21・書類=21、**旗の4語は0件**。さらに従来の画像判定は保存時（Vision 前）に走るので image_type も見られない
- お客様の実際の順番（フォーム文あり17件）: AIX【申込へ】→ 10分〜3h（最大2.4日）でフォーム文 → 0.1〜3h で本人確認書類（image_type=id_document）。時間の線は問題でない（フォーム前後3日の画像の「直前スタッフ発言からの間隔」中央値2.9h・72h超 2/70）
- 段階を持つ場所が DB に3つ（status／is_post_apply／brain_strategy.checkpoint_stage）。**is_post_apply=true 51件のうち status が申込前のまま 26件（51.0%）**（page.tsx のトグルは status を進めない）
- 32件の内訳: (a) 6〜8月の古いフォーム（旗の仕組み前）6件 (b) 審査管理の同期で戻された疑い 3件 (c) 8/20以降で text=1・image=0 の7件 (d) 会話に申込の証拠が無いのにブレインが申込以降 12件（9件は9/15の一括分析の「契約済み・入居済み」＝ブレインが正しく status 放置／d3a56a97 は「9月末に申込へ進める」で stage=applying＝ブレインの先走り）

### 線（誤昇格0・監査②③）
| 候補 | 拾う(31) | 誤って true（申込前73／手戻し7） |
|---|---|---|
| 旧の本番（両旗） | 0 | 0／0 |
| A1 フォーム文だけ | 17 | 6／3 |
| **直した後（フォーム文＋[画像の旗(語 or 本人確認書類) or 14日以内に先行する AIX申込へ]）** | **12** | **5／3** |
- 「誤って true」の8件（重複除き6会話）を目で読んだ: **全部が本物のフォーム（460〜609字・項目15〜20）の後で否決・再検索・手戻しになった会話**。届いた時点の昇格は正しく、手戻しの3件は status_manual_back_at で本番では必ず止まる（残り3件は履歴の無い7月か、status が applying に達しなかったので印が無い）
- 本当の誤検知は「法人契約」1語・項目0 の普通の文（corporate/即時語/項目0 は3会話中2件が誤検知）→ `application-form-detect` で**即時語だけ・項目0の文はフォームでない**（fail-closed）。直した後の⑤で corporate/即時語/項目0 は **0文**。個人/項目8+ の59会話は86.4%が申込に至った（本物）
- 拾えない19件: フォーム文なし（お客様の意思の記録が無い・(d)の12件）／古いフォームで押下が後（74f823d3）／申込へ→本人確認書類だけ（cb1a46e3・フォーム文なし）。これは修復スクリプト側

### 入れた物
1. `app/lib/applying-promotion.ts`（純関数）: `resolveApplyingPromotion`（申込前 ∧ 印なし ∧ フォーム文 ∧ [画像の旗 ∨ 14日以内に先行する AIX申込へ]）／`shouldSetApplyingImageFlag`（image_type=id_document ∨ 従来の語）／`STAFF_FORM_REQUEST_RE`／14日は内覧・約束の鮮度と同じ線
2. `app/lib/application-form-detect.ts`: 即時語（法人契約・入居申込書 等）1語だけで項目0 → 非検知。即時語そのもの（入居申込書⊃申込書）は項目に数えない。結合フォールバックは変えない
3. `app/api/line-webhook/route.ts`: `tryPromoteToApplying` は status_manual_back_at と直近の application_push を引いて純関数に委ねる（aix_usage_logs が読めなければその根拠を使わない＝進めない側）。stage_history の trigger を `customer_message:text:individual` / `customer_message:image:id_document` の形に。`fetchAndUploadLineImage` に convId を渡し、**Vision の分類後**に savedType===id_document なら `autoPromoteApplyingOnFormImage(..., "id_document")`（ブレインはその後に動くので進んだ status を見る）。保存時の語の経路・PDF（file）は従来どおり

### 入れなかった物（コードのコメントにも）
- フォーム文だけ（A1）／本人確認書類だけ／AIX申込へだけ: お客様の意思（フォーム）なしの昇格は作らない
- 読む側を checkpoint_stage で補正する案B: ブレインの stage=applying は「申込へ向かう」を指すことがある（d3a56a97）・31件全部が14日以内で鮮度では弾けない・昇格（DB 1か所）なら STATUS_MEANING／成約実例の段階一致／DRAFT_SKIP の3か所が同時に直る
- 手戻しの印がある会話で AIX申込へを押し直した時の例外: 印は「手で前に進めた時」に外れる設計なのでそのまま（進めたい時はスタッフが手で進める）
- page.tsx の「申込以降」トグルで status を applying へ前進させる（段階を2か所で持つ根）: 画面の動きが変わるので竹内さんの判断待ち

### 残っている物（親・竹内さんの判断）
- **データ修復**: `npx tsx --env-file=.env.local scripts/repair-applying-status.ts`（dry-run）→ is_post_apply=true ∧ 申込前 ∧ 印なし **25件**（印あり 9280fa49 は触らない）。`--apply` で applying へ前進・stage_history trigger=repair:post_apply_flag
- 新しい線の効き: デプロイ後、`conversation_stage_history` の trigger LIKE 'customer_message:%' で経路別の件数を見る。2週間後に監査を再実行して「DB status がブレインより後ろ」が 27.4% から下がっているか
- 申込へ→本人確認書類（フォーム文なし）の形（cb1a46e3）を拾うか（次の線の候補・今回は入れない）

---

## 2026-09-23（追記）課題③: 最初の段階で「ブレインが AIX を出していない 43.5%」の正体は初回ガード＋記録の欠落（入口だけ・挨拶下書き優先は変えない）

竹内「順に改善する。実際の成約データや直近のLINEを参考にずれをなくすように」→「次に直せる物」の3つ目。
監査: `scripts/audit-first-move.ts`（読み取りのみ・A〜G＋F に「直す前後の見込み」列）／テスト: `app/lib/__tests__/first-contact-pickup.test.ts`（27件・実物の本文）

### 実物（brain_decision_logs 120日・最初の段階 136件のうち suggested_action が空 61件＝44.9%）
- 61件を目で分けると **LLM の判断違いは0件**。YUMA 6／DB の status が遅れているだけで実際は申込・内覧後 11（課題②の範囲）／業者DM 5／お客様本文なし 2／09-12 より前で拡張列が無い行 35
- 正体は**コードの初回ガード**（`brain-core` decision_source=guard:first_contact）: スタッフ送信が1件も無い会話の mode=full で LLM の AIX を捨て、`first_contact_pickup` を「条件フォーム」の時にしか残していなかった。しかも `first_contact_pickup` は brain_decision_logs.suggested_action に書かれない（metaObj.action だけ）ので、**AIX要対応は立っているのに「提案なし」に数えられていた**（測り方の穴）
- fresh 層（mode=incremental）はガードを通らないので、同じ初回でも1分後の行には LLM の AIX が付く（ad97cd40: 15:16 full=空 → 15:17 fresh=property_check_result）。今はこれが画像の初回を救っている
- 09-12 以降の初回ガード 44会話（F）: 条件フォーム 17（要対応 property_send 15/17・最初の返信ピックアップ宣言 14/14・押した property_send 10/12）／物件画像 6（要対応 4/6 は全部 fresh 層の LLM 経由・最初の返信は募集状況確認の宣言 3/4・押した estimate_sheet 3/3。ガードの行に scene_evidence={S1_vacancy, property_nomination, image} が入っているのに捨てていた）／文だけ 19（未返信 12＝業者DM・既存入居者・入金相談）／URL 2＝業者DM
- 実送信の初回返信 87件（G）: 文だけ→挨拶＋回答 54.0%／文だけ→ピックアップ宣言 23.0%／条件フォーム→ピックアップ宣言 9.2%／条件のお願い 4.6%／募集状況確認 4.6%

### 線
| 場面 | 最初の一手 | 根拠 |
|---|---|---|
| 条件フォーム（or LLM が property_send/property_search） | property_send | 14/14・過半数 → 原則（現行のまま） |
| 物件の画像／URL の指名（S1 property_nomination・image/url） | **property_check_result（新規・check_pattern null）** | 返信した会話でほぼ100%・押したのも estimate_sheet／property_check_result のみ |
| 文だけ・業者DM・scene 無し | null（挨拶下書きだけ） | 要対応を立てない |
| 初回に condition_hearing | **入れない** | 条件のお願い 4.6%／最初の AIX 8.6% → 線なし。挨拶下書き（first_reply ガイド）が受け持つ |
| 画像＋費用の質問（scene S6） | null のまま | 初回で見積を先に出す線は実物に無い（ガード後の fresh 層に委ねる） |

### 入れた物
1. `app/lib/first-contact-pickup.ts`（純関数）: `resolveFirstContactPickup({ finalAix, custSentConditionForm, sceneEvidence })` → property_send／property_check_result／null。`firstContactSuggestedAction`（action が無ければ pickup）。監査で止めた判断（condition_hearing・property_word/room_no は材料にしない・業者DM）をコメントに
2. `app/lib/brain-core.ts`: 初回ガードを純関数呼び出しに置換（`compactSceneEvidence(sceneEvidence)` を渡す）。`SuggestedAixMeta.first_contact_pickup` の型を広げた。brain_decision_logs insert の suggested_action は action が無ければ first_contact_pickup（decision_source は guard:first_contact のまま＝cron/brain-aix-eval の対付けはそのまま）
3. `app/lib/brain-layers.ts` toFreshDigest: digest.aix も同じ（action ?? first_contact_pickup）
4. `aix-action-items.syncAixActionItem` は first_contact_pickup をそのまま action に使う作りなので変更なし（property_check_result は AIX_AUTO_SEARCH_ACTIONS に無いので自動検索は走らない＝正しい）。page.tsx isAixBadge は truthy 判定で変更なし

### 監査（直す前後・純関数を実物の scene_evidence に当てた見込み）
- 初回ガード 44会話: 「なし」 **27 → 23件**・変わる 4件（全部 物件画像・本物のお客様: ad97cd40／35280559／ae18c038／58ae93f3。最初の返信は募集状況確認の宣言 3/4・押した estimate_sheet 3/3）
- 変わらない: 条件フォーム 17/17（property_send のまま）・文だけ 19/19・業者DM の URL 2/2（新しい要対応は立たない）
- 物件画像で「なし」のままの2件は初回の場面ではない: 1db7b08d は 7/10 にスタッフが返信済みで 09-12 の行は条件変更（S7）、dc35a540 は 5月の既存申込者の審査の質問（S3）。**初回ガードがスタッフ送信のある古い会話で発火している**（hasStaffEngagement の見ている窓の外にスタッフ送信がある疑い）＝別の穴・今回は触らない
- YUMA はスタッフ送信があり初回ガードを再現できないので、本番の書き込み検証はせず純関数テスト＋監査で確認。tsc exit 0

### 入れなかった物（コードのコメントにも）
- 初回に AIX【条件ヒアリング】（線なし）／画像＋費用の質問で見積を先に（実物に無い）／文の物件名・号室だけの指名（画像／URL の実物しか線が無い）
- fresh 層がガードを通らない不整合（L3912）: 今それが画像の初回を救っているので同時に触らない。ガードを fresh にも掛けるか・ガードを外すかは別途1本で決める

### 残っている物
- デプロイ後 `audit-brain-funnel` ②の「提案なし 8.2%」が「初回の要対応あり」と分かれるか（guard:first_contact の行に suggested_action が入る）
- 初回ガードがスタッフ送信のある古い会話で発火する件（1db7b08d・dc35a540）: hasStaffEngagement の窓を確かめる

### （同日追記）Workflow ①②③ の反証で直した5点・竹内さん判断待ち
コミット済み（①②③＋反証の反映＋aix/action の申込以降の歯止め）。テスト 29+37+32+9+15・tsc 通過。
- ① 即入居1/61の行を外す（出所違い）／2週間の行は率の形／優先の1行（スタッフ指定＞peak＞率＞一般CTA指示）
- ② 手戻しの印は post-apply.ts と同じ**時間順**（印より後の申込へ押下＝再申込は通す）／`repair-applying-status.ts` は updated_at を書かない
- ③ image_type が id_document・estimate の画像は初回の募集状況の確認にしない（other は除外しない）
**判断待ち**: (1) `scripts/repair-applying-status.ts --apply`（25件を applying へ・印あり1件は触らない）を走らせるか (2) page.tsx「申込以降」トグルで status も進めるか
**残る穴（記録のみ）**: fresh 層が初回ガードを通らず、同じ画像の初回で要対応が1分で最大3回更新・通知されうる／初回ガードがスタッフ送信のある古い会話で発火（1db7b08d・dc35a540）／戦略の層（普段の整理）に押した AIX・行動台帳・次打ちマップが渡っていない（別件・提案済み）
**2週間後に測る**: `audit-recommend-apply-line`（DAYS=14）・`audit-applying-promotion`・`audit-brain-funnel`／Vercel ログ tag=aix:recommend-apply-line
### （同日追記）戦略の層（普段の整理）にも押したAIX・流れ・次打ちマップ・行動台帳を渡した
竹内「フル分析はどのAIXをつかったのか、どのような流れなのかも分析して…方向性を考えるようになっているのか」→「３はおこなう」
- 実態: 戦略の作り直しは「10回に1回」ではなく、戦略が変わる発言／発言10件ごと／72h空き。3回に1回ゼロから（押したAIX等を読む）、残り2回は普段の整理（**押したAIXを知らず**、要点の AIX: は提案）
- 直し: `app/lib/aix-flow-note.ts`（流れの文を1関数に・毎回の分析と共用）／`consolidateStrategy` に【この会話で押した AIX】【行動台帳】／`STRATEGY_SYSTEM` に成約の典型順と「押した物を Step に書かない」
- YUMA 1回: Step1「募集状況を確認し回答」→ 9/22 物件送付を踏まえて 追加情報→見積の比較→内覧の打診 に進んだ（n=1・`scripts/yuma-strategy-refresh.ts`・控えて戻した）
- 費用: 入力 +700 tokens／回・1日7〜19回
### （同日追記）竹内「①②おこなう」
- ① `scripts/repair-applying-status.ts --apply` 実行: **25/25件を applying へ**（印あり 9280fa49 は触らず・updated_at は書かず・stage_history trigger=repair:post_apply_flag）
- ② page.tsx「申込以降」マーク: マークした時、status が申込前なら **applying へ進める**（成約・失注などは触らない）。解除は従来どおり proposing＋戻しの印。両方 stage_history に manual:post_apply_mark／unmark で記録
- ⚠ 見え方: マークした瞬間に一覧の段階が「申込・審査中」になる（旧コメント「applyingのままだと一覧から消える」＝一覧の絞り込みに注意）
### （同日追記）ブレインのモデル: Sonnet 5 のまま（竹内「sonnetのままでいく」）
- Opus への切り替えは検討して不採用。普段の整理 +$110/月・ゼロから +$100前後・質の差は未測定・材料を足した直後で切り分け不能
- 「10回に1回のフル分析」は旧設計。今は 戦略の作り直し＝発言10件／戦略が変わる発言／72h、3回に1回ゼロから（設計知見に登録）
- 再検討の条件: 2週間後に材料の効果を測ってから、影の比較（20会話・書き込みなし）で差が揺れの幅より大きい時だけ「普段の整理」だけ
---

## 2026-09-23 家賃交渉の言い回しを消す／未履行のピックアップ宣言で AIX を立て直す（竹内・あっぴさん事例）

竹内さん「家賃交渉は基本できないものだからいれない。この言い回しいれないようにする」
「なんでこの場面AIXの物件ピックアップがセットされていないのか。この状況は物件次送る状況なのに。ここにずれがある」
「こんな同じようなことなんかいもいれない成約率のためにも」

### 前提の訂正（反証）
画面の帯「条件受信／物件を検索してください」は**今回の発言の判定ではない**。
「条件受信」は `app/page.tsx:504` の `PATTERN_CFG.format`（条件パネルに積まれた過去ログ行のラベル）、
「物件を検索してください」は `app/lib/aix-taxonomy.ts:85`（property_search のスタッフ向け説明文）。
実際の場面は「強くオススメした1件を家賃で外され、次のピックアップを宣言した翌日、顧客が33字の了承だけ返した」。

### A. 家賃交渉（出所はブレインの方向・dir）
出所は DeepSeek の創作ではなく**ブレイン（Claude）の reply_direction**。
9/21「家賃交渉の確認を宣言し…」→ 9/23「…朝日プラザの家賃交渉を継続する姿勢を示す」。
9/22 の実送信に家賃交渉は無いのに、前回の自分の dir を根拠に「継続する」と既成事実化していた。

実送信の線（365日・スタッフ送信 12,417通）: 家賃・賃料の値下げを **これから交渉/確認する未来形は0通**。
家賃＋交渉語の14通の内訳は 結果報告（過去形）／スライド・振込の支払方法の交渉／管理費の値下げ／物件情報（家賃減額募集）／見出し行。
→ 禁止するのは「これからする予告」だけ。誤削除0。

直した所:
- `app/lib/rent-negotiation-guard.ts`（新規・純関数）。判定は2本:
  - `isRentNegotiationTopic`（**入口**: 方向・key_topics。名詞句「家賃交渉の確認」も落とす）
  - `isRentNegotiationPromise`（**出口**: 本文。実行の言い切りが要る。実送信の見出し行を壊さない）
- `app/lib/brain-core.ts`: ハルシネーション5大禁止⑤を⑤（値下げ交渉全般）＋⑤'（家賃・賃料は絶対NG）に分解。
  reply_direction・key_topics から節ごと落とし、avoid_topics に「家賃交渉」「家賃の値下げ」を足す。
  落とした文は `meta.dropped_direction` →`digest.drop` に残す（dir には残さない＝次の回にコピーされない）。
- `app/lib/line-reply-prompts.ts`: 語彙タイミング表に「家賃／賃料の値下げ交渉 → 全 state 無条件禁止」を追加（brain-core と表記を揃えた）。
- `app/lib/final-check.ts` V15 `RENT_NEGOTIATION_PROMISE`: **warning のみ・本文は書き換えない**。
  理由（監査で止めた判断・コードにコメント済み）: 実送信に残すべき過去形の結果報告が3通あり、出口で消すとそれを壊す。

監査 `scripts/audit-rent-negotiation.ts`（365日）: 実送信の誤削除 **0通**（候補14通を全部目で読んだ）。
AI下書き 6,940件で落ちるのは2件で、2件ともスタッフは別の文を送っていた（募集状況確認／初期費用の割引申請）。
ブレインの方向 1,063件で落ちるのは3件。

### B. AIX が立たない（戦略と毎回の分析のずれ）
原因は2つ:
1. ブレインのルール⑧（強推し直後の了承には再推奨しない）＋ engagement_stance='wait' が**正しく**発火して aix:null
2. `app/lib/aix-action-items.ts` が needsAix=false の時に pending を `brain_no_aix` で取り下げていた
   （あっぴさんは 9/20・9/22 に実際に取り下げられ、以降バナーが無かった）

だが同じ日の `conversations.brain_strategy` は「Step2: AIXボタン『物件ピックアップした』を押す」と正しく書けていた。

実測:
- 「出次第お送りします」宣言104件の履行率: 14日以内 83件（**79.8%**）・3日以内 66件（63.5%）
- `brain_no_aix` で取り下げた property_send 11件（YUMAテスト6件除く）: 14日以内に実際に送った **6/11（55%）**
  ＝取り下げが過半数で間違い。送らなかった5件はいずれも取り下げ直後に会話が停止＝失注。逆方向の誤りは0件
- スタッフ自身のピックアップ宣言897件のうち、送らないまま再度宣言 286件＝**31.9%**
  → 「同じ約束の繰り返し」は出口（本文）から消せない。最終チェックが指摘しても直らないのは**正常**

直した所（3か所）:
- `app/lib/pending-pickup.ts`（新規・純関数 `resolvePendingPickup`）。台帳の pickup_declared→properties_sent をそのまま使う。
  14日を超えた宣言・申込以降・お客様の持込予告・送付済みは立てない。
- `app/lib/aix-action-items.ts`: `meta.pending_pickup === true` の間は property_send / property_recommendation を
  `brain_no_aix` で取り下げない（pending を維持・**再通知はしない**ので売上番長グループは荒れない）。
- `app/lib/brain-core.ts`: 決定論1本 `decision_source='signal:pending_pickup'`（LLM が null でも落ちない）＋
  プロンプト3か所（aix の null 許可・ルール⑧・engagement_stance='wait'）に「直前スタッフ送信にピックアップの宣言があり、
  その後まだ物件を送っていない時は待ちにしない（ボールはこちら側）」の解除の一文。
- `app/page.tsx` の AIX バッジ条件に `signal:pending_pickup` を promise: と同じ扱いで追加。

監査 `scripts/audit-strategy-aix-gap.ts`（直近30日）:
- 戦略は物件を送れと言っているのに毎回の分析が AIX なし = **5件**
- 新しい決定論が立て直す = **2件**（あっぴ・みなみ。どちらも直近スタッフが本物のピックアップ宣言）
- 残り3件は宣言が無い正しい null（強推し直後の反応待ち2件・初回条件フォーム1件）
- 動いている会話86件に当てて pending になるのは19件で、根拠は**全部が本物のピックアップ宣言＝誤爆0**

### テスト
`app/lib/__tests__/rent-negotiation-guard.test.ts`（34件・実物の文）
`app/lib/__tests__/pending-pickup.test.ts`（9件・実物の会話を台帳に通す）
実行: `npx tsx app/lib/__tests__/xxx.test.ts` ／ `npx tsc --noEmit` 通過。


### （同日追記）あっぴ事例の反証で直した点・判断
- 出口 final-check `RENT_NEGOTIATION_PROMISE` を **warning → block**（竹内「この言い回しいれないようにする」。誤削除0を2人が別々の正規表現で再現・実送信 12,426通で当たり0）
- avoid_topics の家賃2語を deterministicAvoid（先頭固定）に。旧は末尾で5件上限に落ちていた（90会話の57%で少なくとも1語消える・2026-09-13 と同じ再発）
- 取り下げの経路は2本: brain_no_aix（aix-action-items）と stale_customer_turn（cron/announce-aix-actions・40%）。両方で pending_pickup を見る
- guard の連体形「交渉させて頂くなど」「交渉をさせて頂き、」を拾う／断りは交渉の語の直後だけ（裸の「難し」は「エアコン新設が難しい場合でも…交渉」を守ってしまう）
- 戦略の項目（closing_strategy・winning_pattern・next_steps）も `sanitizeStrategyFields` を通す（整理・ゼロから両方）
- 方向が丸ごと落ちた時の受け皿＝「ご条件に合うお部屋を引き続きピックアップ」（ナレッジ 8381c035 の正解）
- pending-pickup: 宣言の時刻が無ければ立てない（fail-closed）
- **未着手（記録のみ）**: WE DO の列挙が route.ts 5か所に散っている（定数化）／「お客様が家賃交渉を頼んだか」の窓 6件 vs 4件／aix_action_items の期限切れ掃除が無い（pending が無期限に残りうる）／ナレッジ 95638500（家賃交渉を依頼された段階の返し方）は「お客様が頼んだ時」の話なので残す
### （同日追記）🔴 テストで返信本文を生成する時は必ず DeepSeek（竹内「テストに文の生成は必ずdeepseekでおこなう」）
- 実測: 本番の返信本文の生成は DeepSeek 170／Claude 205（7日）。ローカルの YUMA テストは **143回すべて Claude** だった（.env.local に `LLM_ALT_ACTIONS` が無かった）
- 今日の生成を伴う確認（会社の事実 8/8・埋もれた質問 8/8・物件確認・ギャップ確認 Workflow）は **Claude の結果**。DeepSeek で測り直す
- 直し: `.env.local` に `LLM_ALT_ACTIONS=reply_generate`（追加済み）。テスト後は `npx tsx --env-file=.env.local scripts/check-generation-route.ts` で model を確認
- ⚠ YUMA は申込へ押下の記録があるので `status_manual_back_at` を最新にしておく（post-apply.ts で申込以降＝Claude に戻る）

## 2026-09-23（追記）S1〜S8 の場面ギャップを実送信の線で直した（実装担当・入口中心・出口は誤削除0の2つだけ）

竹内さん「学んだこと活かして実際の成約データや直近の今月のLINEをお手本にして生成される文にギャップが生まれないか確認する」
8場面の実測（別エージェント）を受けて、線が引けた物だけ直した。監査: `scripts/audit-s9-gap-lines.ts`（365日・読み取りのみ）。

### 入れた物（入口）
- **S1 何卒の率**: 真の初回×条件フォームは 68.6%（180日 n=86）。場面表の 47.7% は母集団が違い、S1 の下書きが 0/9 に落ちていた
  → `sent-shape.ts` `FIRST_CONTACT_FORM_NANITOZO`・generate-reply の sentShapeNote に `firstContact`（必須にしない・31.4% は付けていない）
- **S1 審査の貼り返し**: フォーム末尾「※審査に不安な事がある方…審査面柔軟にサポート」をお客様の言葉と取り違え審査の話を足す（下書き2/31・実送信0/31）
  → `app/lib/template-echo-note.ts`（新規・純関数）。貼り返しがあり、お客様自身が審査に触れていない時だけ「これはお客様の言葉ではない」を渡す。本文の書き換えは入れない
- **S2 御見積書の宣言**: こちらの🌟カード直後の費用の質問で「確認します」だけになる（生成3/3・実送信は御見積書の宣言71%・最大限割引50%・確認だけ29%）
  → `estimate-context.ts` buildEstimateGateNote の declare（customer_cost_question・送付済み>0）に率を渡し宣言を必ず添える
- **S2/S3/S7/S8 言い回しの率**: `sent-shape.ts` `SCENE_PHRASE_RATE`（全力サポート: 条件提示45%・物件持込7.6%・短い受け0.5%・費用の質問0%／確認出来次第39%（成約側26%）／御見積書30%／再宣言5%）
- **S2 写真の事実**: `company-facts.ts` room_photo の fact に「ご用意できておりません」「弊社では撮影していない」と断定しない（実送信0通）を明記。`scripts/yuma-company-facts-direct.ts` の forbid も広げた
- **S4 手本の金額**: 類似検索が同じ会話の実送信を返し ¥44,000 を一字一句写した → `example-hygiene.ts` `maskExampleAmounts`（注入の直前だけ「〇〇円／¥〇〇」・DB は書き換えない）＋ EXAMPLES_HEADER_NOTE に「例の金額は写さない」
- **S5 内覧の受け**: `aix-taxonomy.ts` viewing_invite の weDo を疑問形（「ご都合よろしいお日にち御座いますでしょうか」＝実送信46通全部が日時とセット）から宣言形「〇〇さんご都合よろしいお日にちにお部屋ご案内させて頂きます」（実物09-06・成約側）に置換
- **S6 画像の書き起こし**: `company-facts.ts` を通ごと判定（配列）にし [画像] で始まる通は当てない（当たり76→44通・誤削除0）。brain-core は3通を配列で渡す
- **S6 当たり漏れ**: 「オンラインで内覧」「写真お願い」「親の連絡先いります」を ask に追加。emergency の `not`（フリガナ…生年月日）が改行をまたげず効かなかった → `[\s\S]`
- **S7 費用の質問の判定**: brain-core `COST_QUESTION_RE` に「割引（頑張|お願い|でき）」「予算オーバー」「安くなったら」。旧: 費用の話なのに avoid_topics に「初期費用」が入り本当の答え（最大限割引済み）が書けず交渉の創作に逃げた
- **S7 クレジットカード**: `company-facts.ts` `credit_card`（実送信25通を全部読んだ: 対応・決済手数料3.24%・分割はカードのみ・反する断定0）。保証会社の「クレカ系」には当てない
- **S8 再宣言**: `aix-taxonomy.ts` property_send の説明「まず「お探しします」の旨を返信し」→「まだ宣言していなければ」。generate-reply で `pending_pickup=true` の時に率（返信なし24%／物件57%／受けだけ8%／再宣言5%）を渡し受けだけにする。本文から消す出口は入れない（スタッフ自身の再宣言31.9%）

### 入れた物（出口・誤削除0を全件監査で確認した2つ）
- **S7 管理会社への割引交渉の創作**（「割引出来ないか、明日管理会社に交渉させて頂きます」「費用・条件交渉の可否確認」生成41.7%）
  → `rent-negotiation-guard.ts` `isMgmtDiscountNegotiationPromise`（出口・block `MGMT_DISCOUNT_NEGOTIATION_PROMISE`）／`isMgmtDiscountNegotiationTopic`（入口・方向と key_topics から節ごと落とす・お客様が頼んでも落とす）
  実送信365日 12,437通・候補99通を全部読んで **当たり0**、AI下書き6,956件も0。監査で止めた1件「3件管理会社に管理費値下げ交渉させて頂きます」（お客様が頼んだ管理費）は FEE_ITEM_RE で残す。弊社代表への割引確認（14通）は REPRESENTATIVE_RE で残す。
  ⚠ 家賃ガードの ALREADY_RE（裸の「まし(た|て)」）は「につきましても」「お送り頂きました物件」を守ってしまう穴がある。こちらは交渉語＋過去形の MGMT_ALREADY_RE。家賃ガード側は再監査してから直す
- **末尾の孤立「」」**（手本の引用符の写し・生成の1/3に残る）→ `draft-text.ts` `stripOrphanClosingQuote`（開きより閉じが多い時だけ末尾を落とす）。実送信365日で変わる通 **0**・AI下書き0

### 止めた物（理由）
- **S3 物件が届いた瞬間に property_check_result を選ぶ（62%）**: 直す前に「本番で aix でも本文が残る経路（24件中18件）が bg-async か手動か」を1件ずつ確かめる必要があり未着手。ブレインの選択を変えるのは次
- **S4 本文1行目がお客様の発言と完全一致**: 今月の実送信 999対で 0（禁止できる線）だが生成で1件だけ。入口（draft-text）にお客様の文を渡す配線が要るので、再計測してから
- **S4 会話に無い金額を出口で落とす**: 実送信側の「会話に無い金額」0 の確認が先。入口（手本の伏せ字）だけ入れた
- **S5 VIEWING_DATE_ASK_WITHOUT_AIX が 3/12 で効かない**: 免除条件（ledger.viewingInvited／pair.staff.kind）の調査は未着手。weDo の置換で入口から止めた
- **S5「管理会社にスケジュール確認」の創作**: 1件なので一般化しない
- **S6 YUMA の印の統一（gap-lock）**: 測り方の話。並列で走らせず順番に回す（yuma-snapshot の印を1つの形にするのは次）
- **家賃ガード ALREADY_RE の穴**: 上記。広げると当たりが増える側なので再監査してから

テスト: company-facts 38／rent-negotiation-guard 54／draft-text 51／example-hygiene 23／sent-shape 35／promise-tracker 13／template-echo-note 5（新規）／pending-pickup 11／first-contact-pickup 32／positive-viewing 16／hygiene 10・`tsc` 通過。設計知見3件（kb-insert）。

## 2026-09-23（追記）テストの生成は必ず DeepSeek（本番と同じ経路）→ 経路を変えて初めて見えた3つの漏れ

竹内さん「テストに文の生成は必ず deepseek でおこなう。返信生成は deepseek で作成するので」「自動返信の生成も deepseek に切り替える」
- **本番の実態**: 9/19 以降の返信生成（自動返信含む）は llm_usage_logs 上 100% DeepSeek。Claude が残るのは申込以降と歯止め（fail-closed）だけ。切り替えは不要だった
- **ローカルのテストは Claude だった**: `.env.local` に `LLM_ALT_PROVIDER` と `LLM_ALT_ACTIONS=reply_generate` の**両方**が無いと readAltConfig が黙って null（両方追加済み）。テスト後は `scripts/check-generation-route.ts` で model を確認する
- **質の差（同じ4場面×3回）**: Claude 事実入り 10〜12/12・間違い0 ／ DeepSeek 7〜9/12・間違い1・作業メモ1・締めの創作・「。」だけの文体崩れ。今日の改善を Claude で「8/8」と測った数字は本番では保証されない（設計知見に記録）

### DeepSeek 経路で見つかった漏れ（Claude 経路では出ない）
1. **他のお客様の実名が下書きに戻る**（「黒明さんから3親等以内…」）: 事例の他人の名前も可逆の仮名にしていた → 当事者だけ可逆、他人は「〇〇」（戻さない）。会話名「【グループ】〇〇様お部屋探し」から姓・名（nameVariants）も伏せる
2. **希望条件の「顧客名: 登録名」が素のまま**: property_customers の登録名は表示名と違い、一覧にも無い → `pii-known-names.loadPartyAliases` → `createMasker({partyAliases})` で当事者の別名として可逆に。当事者自身の姓・名も可逆
3. **作業メモが残る**（「「〜」への返信です。会話履歴（【🏢】ブロック）に…」「【✅ 確認対象（決定論）】と…を踏まえ、…返します。」）: 印【🏢】の絵文字を「お客様への言葉」と見ていた → `hasCustomerFacingMarker` で【…】の中身を外す。実送信365日 0／402・監査 `scripts/audit-meta-bracket-emoji.ts` 前後とも12通（本物の作業メモ）＝誤削除0

### YUMA の汚れ（テストの残骸）
- 場面再現の別エージェントが YUMA を**別のお客様の property_customers に紐付け**たまま → `yuma-snapshot.ts` の COLS に property_customer_id を追加（戻す時に null へ）。YUMA は proposing・紐付きなし・ai_draft なしに戻した
- `DEBUG_PROMPT_DIR` の出力（`.debug-prompt/`・未マスク）は削除済み。開発サーバーも停止

確認: `REPS=2 scripts/yuma-company-facts-direct.ts` → 混入0（DeepSeek 4/4）。テスト pii-pseudonym 90／meta-narration 47／apply-readiness 27／draft-text 51・`tsc` 通過。設計知見4件（kb-insert: 仮名化2件・DeepSeek の質・作業メモの印）。
- **記録の抜け（訂正）**: 「8回→4行」は古い開発サーバーで測った数字で、立て直して測ると 4回→4行（1対1）。本番5日分も DeepSeek 行数 ≧ 最終チェック行数で抜けの形跡なし。ただし仕組み上、streaming は読み切った時だけ行を書いていたので、**切れた・受け手が閉じた時も errorType（stream_error／stream_cancelled）付きで1行残す**形にし、`stream` の印も行に入れた（`llm-alt-provider.ts` report／`llm-usage-recorder.ts` recordAltUsage.stream）

## 2026-09-23（追記）最終チェックは会社の事実に反する断定を止めているか

竹内さん「会社の事実に反する断定を出口で止める規則の部分、ファイナルチェックがあるからそこで予防できている。ファイナルチェックが問題なく機能しているか確認する。機能していない場合もあるので」→ Fable5（把握・実測・反証・修正・記録）。

### 結論
- **止めていなかった。** 最終チェック自体は正常（直近14日 105会話で3パス完走 105/105・pass_failures 0・検査は Claude Haiku/Sonnet で DeepSeek に回っていない）だが、**会社の事実 company-facts を一度も受け取っておらず**（import・FinalCheckContext・finalCheckCtx のどこにも無い）、決定論・rule_check・anomaly_scan・context_check のどの段にも「店舗は無い／室内写真はスタッフが撮影して送れる／クレカ可」を照合する根拠が無かった。DB の final_check ルールも 0 行。
- 「壊れて素通り」ではなく「**その種類の誤りを見る目が最初から無い**」。今日の実物「室内写真は現在ご用意出来ていない為…」「店舗にご来店頂いてのご相談も承っております」は純関数（本番と同じ ctx・決定論＋LLM3パス＋修正ループ）で **ok=true・本文そのまま**（付いた指摘は「少々お時間」の文体 warning と info だけ）。
- 対照実験（会社の事実を anomaly_scan に渡した場合）: ①店舗は FABRICATED_POLICY:**warning 止まり**（block は AMOUNT/AVAILABILITY/PROPERTY/DATE のみ）で本文は変わらず送信も自動返信も止まらない。③写真は Haiku が無視して **0件**。→ LLM の段では止められない＝出口は決定論で持つ。
- 「事実が抜ける」（場面①でオンライン専門が入らない）は検査対象外（factTopics は生成の必ず含める内容にだけ足され final-check には渡らない）。
- 出所候補: 生成プロンプト GENERATION_SYSTEM（`line-reply-prompts.ts:1351-1357`）に「○ 建築中のため…室内写真はまだご用意出来ておりません（理由あり）」が手本として残り、`company-facts.ts:61` の「ご用意できていないと断定しない」と同じプロンプト内で正面衝突（因果は推測・手本の書き換えは未実施）。

### 生きた経路の実測（YUMA・DeepSeek 14/14・4場面×2回＋①③追加2回＝12回・restore 済み）
- 「反する断定」は **0/12**（今日の実物は再現しなかった）。事実が抜けた 1回（①）には会社の事実の指摘は付かず STAGE_MISMATCH:warning だけ。
- ①「事実が抜ける」判定 4回中3回は `scripts/yuma-company-facts-direct.ts` の want 正規表現の取りこぼし（「店舗へのご来店は承っておりません」「店舗でのご相談は承っておらず」に当たらない）。実際に抜けたのは 4回中1回。前段の「3回中0〜2回」は過小評価 → **want の修正が要る（未実施）**。
- 逆向き: 正しい「店舗へのご来店は承っておりません」に STAGE_MISMATCH:warning（ブレインの古い action「物件情報送付」が根拠）。④キャンセル料の正しい回答に TIMING_VOCAB_MISMATCH:block → regen/revision が走り費用倍（本文は正しいまま）。
- `conversations.ai_draft_check` はストリーム終了直後に読むとトレーラーと食い違う（`route.ts:6321` の update が void）。4秒待つと一致 4/4。

### 入れた物
- **`app/lib/company-fact-guard.ts`（新規・純関数）**: 会社の事実5件（room_photo／store／credit_card／emergency_contact／viewing_method）に反する断定の形＋除外（建築中・完成・退去前・入居中・エリア外の理由付き／条件形「ない場合」／保証会社の審査）。`findCompanyFactContradiction(body, customerTexts)` は生成・ブレインと同じ `matchCompanyFacts` が当たる事実だけ見る（お客様が聞いている時だけ）。`buildCompanyFactsForCheck` は検査に渡す事実の行。
- **`final-check.ts` 決定論の段に V16 `COMPANY_FACT_CONTRADICTION`**（severity block・evidence は本文の1文・suggestion は実送信の正解の形・修正ループで書き直させる。本文は削らない）。`assignSeverity` で LLM recheck でも block 維持。route.ts の ctx は変えず final-check 内で lastCustomerMessage と recentMessages から計算（渡し忘れの4か所目を作らない）。
- **anomaly_scan（Haiku）と verifyFabricatedIssues の動的部に [COMPANY_FACTS]**（聞かれていなければ空）。FABRICATED_POLICY の定義に「[COMPANY_FACTS] に反する断定」を追加。
- **`route.ts:5999` DET_CODES_RE に `COMPANY_FACT_`**（post-det でも差し替わる）。
- **全件監査 `scripts/audit-final-check-company-facts.ts`**（読み取りのみ）: 実送信365日 7,997通でゲート無し当たり **0通**（5規則すべて）。近い形41文（写真16・店舗20・緊急連絡先5）を全部目で読んだ: 理由付き「建築中のため…写真はまだご用意出来ておりません」4文・条件形「写真がない場合は」1文・お客様の画像が「確認できていない」9文・内覧の「ご来店お待ちしております」12文・「ご来社でのご相談が出来ない形」（会社の事実そのもの）4通 → 全部残る。AI下書き 6,971件で当たり **1件**（09-05 クレカ「対応しておらず」→スタッフは「対応しております」に直していた＝規則の向きが正しい）。`conversations.ai_draft` 100件で 0。
- テスト `app/lib/__tests__/company-fact-guard.test.ts` 43件（落とす12・落とさない18＝監査で残ると確かめた実送信そのまま・ゲート6・[COMPANY_FACTS] 2・runDeterministicChecks 連携5）＋関係する既存17本（company-facts 38・rent-negotiation 55・assertion-ban 27・action-ledger 35・greeting 31 等）全部通過。tsc: プロジェクトのコードは0エラー（`.next/dev/types/routes.d.ts` は dev サーバーの生成物が壊れており素の `npx tsc --noEmit` で105件出る。生成物を除いた一時 tsconfig で0件を確認。`.next` を消して再実行すれば消える）。

### 止めた物（理由）
- 裸の「来店」「ご用意できていない」の block（実送信にある: 内覧の待ち合わせ12文・建築中の理由付き4文）
- キャンセル料・日割・申込書類・対応エリアの断定（物件や状況で変わる言い方が多く線が引けない → anomaly_scan の [COMPANY_FACTS] で見るだけ）
- 「事実が抜ける」を出口で足す（本文に無い物を書き足す出口は入れない。入口の届き方の問題）
- `.next` の壊れた生成物の削除（dev サーバーの所有物・親に委ねる）

### 次にやる物
1. `line-reply-prompts.ts:1351-1357` の手本「建築中のため…室内写真はまだご用意出来ておりません」を書き換える（company-facts と正面衝突・入口が先）
2. `scripts/yuma-company-facts-direct.ts` の want 正規表現を実送信の言い回し（「ご来店は承っておりません」「店舗でのご相談は承っておらず」）に広げる
3. 正しい文に付く STAGE_MISMATCH（ブレインの古い action が根拠）・TIMING_VOCAB_MISMATCH（キャンセル料の回答）の線引き（費用倍・修正ループの無駄）
4. 2〜3日後に実送信で `COMPANY_FACT_CONTRADICTION` の発火を監査（block が出た本文を目で読む・誤削除0の再確認）
5. 07-15 の実送信「弊社店舗では無く事務作業用の事務所となりますがご来社可能です」（会社の事実と逆・規則には当たらず止めない側）は会社の事実の再確認が要る

設計知見3件（kb-insert: 「最終チェックで予防できている」は確かめるまで信じない／会社の事実は出口の決定論 V16 で・実送信7,997通当たり0／実測の測り方の落とし穴）。コミットは親。

## 2026-09-23（追記）お客様の画像が「こちらが送った物件か」の照合を広げた＋Jev の受け皿

竹内さん「お客さんが送ってきた画像が、こちらから送った画像かどうかの判定も Jev でできるのかな？それで判定したら送ったどの画像なのか確認して会話生成する動き」
- **前提**: 仕組みは 9/22（𝓡さん事例）で入っていた（`own-property-match` → ブレイン・生成に「こちらが前に送った物件」として渡す）。届いていなかったのは**取り出し**
- **全件監査** `scripts/audit-own-property-image.ts`（180日・お客様の画像878通／物件系222通）: 物件名を取り出せたのは 25通（11.3%）・照合できたのは 6通（2.7%）
  - 物件系の **60.8%（135通）はポータル（SUUMO・HOME'S）の画面**＝お客様が自分で見つけた物件。送り返しは少数
- **取り出しの穴（実物を全部目で読んで埋めた）**: 【物件名】〇〇（区切り無し）／物件名 〇〇（空白区切り）／名称 〇〇 502号室／- 物件名: 〇〇（2階/1LDK/41.26m²）／〇〇 10階（号室なし）→ 取り出し 58通（26.1%）
- **言い切りは狭めた**: お客様の側に号室が無い時に「同じ部屋」と言っていた → `same_building` に倒す。実物「フォーリアライズ難波リアン 10階」はこちらが送った建物だがスタッフは**募集状況を確認していた**（別の部屋）。言い切ると要る確認を止める
- 結果 **6→9通**（全部目で読んで正しい）・誤りの1通は消えた。`seriesTokens` は空白を先に外す（FORESTA VIII ↔ FORESTAVIII）
- **Jev の受け皿**: `app/lib/own-property-jev.ts`（書き起こし＋送った物件の一覧＋「どれでもない」→ choice）。**Jev は画像を読めない**ので、画像を見る役は今までどおり Claude。`own-property-server` から影の運用（`jev_shadow_logs.kind='own_property'`・判断は変えない・waitUntil でブレインを待たせない）
- 答え合わせ: `scripts/audit-own-property-image.ts --jev`（正解＝スタッフの返し。募集状況確認＝新しい物件／ご査収・御見積書・引き続き新着＝こちらの物件）
- テスト own-property-match 37／own-property-jev 19・tsc 通過。設計知見2件

## 2026-09-23（追記）Jev（TypeSafe AI・System One）をブレインの判定部品に — 影の運用から

竹内さん「AIX でどのピッカーを選択するかの部分は Jev で強化」「Jev がブレインの一部にいてそこから選択するのが一番質上がる」「AIX ボタンはもう既存で選択されているので、ピッカーの種類・内容を Jev が分かっていれば判断できる」
- Jev は文章を書かず、状態＋質問 → 型の決まった答え（選択肢・確率）。70〜500ms・入力 $0.042/M・出力無料
- `app/lib/jev-client.ts`（鍵 `TYPESAFE_API_KEY`・無ければ何もしない・fail-open・llm_usage_logs に model=jev:* で1行）
- `app/lib/aix-jev.ts`: ①全ボタンから選ぶ（next_aix／check_topic／photo_request）②**ボタン決定後にそのボタンのピッカーだけ選ぶ**（`AIX_PICKER_CATALOG`: 物件確認した=何を確認したか／物件ピックアップした・物件オススメ=send_mode／申込へ！=app_sub_mode）。結果のピッカー（あった／なかった）は会話から分からないので値を返さない
- **役割分担（竹内さん決定）**: AIX ボタンを選ぶのは今まで通りブレイン。Jev は**決まったボタンの中のピッカーだけ**（ボタンさえ分かればピッカーの種類を Jev が分かっていれば判定できる）
- 影の運用: brain-core analyzeConversation の return 直前、ブレインが決めたボタンにピッカーがあれば Jev に1問聞いて `jev_shadow_logs` に並べて記録（判断は変えない・申込以降は呼ばない・maskPII で伏せる・**waitUntil で応答の後ろ＝ブレインを待たせない**）
- 答え合わせ: `scripts/eval-jev-aix.ts`（aix_usage_logs 365日・種類ごと最大40件・仮名化・申込以降除く。AIX の正答率・確率0.8以上の正答率・ボタン既知のピッカー正答率）
- **未着手（鍵待ち）**: 鍵を入れて eval を回し、上回った判定だけ決定論に繋ぐ線（確率の閾値）を決める。次の候補は「複数案から選ぶ」（DeepSeek 2〜3案を Jev が点数化）と最終チェックの rule_check の置き換え

## 2026-09-23（追記）室内写真の依頼は AIX【物件確認した】（室内写真確認した）に振る

竹内さん「室内の写真が欲しいといいわれたらAIXの物件確認したの室内写真確認したのピッカーから送る形。ちゃんとここはブレインで判断できるように。根拠のないことなどAIX回答できるから、そこの仕組に着眼して。AIXボタンのそれぞれのボタンやピッカーの意味を理解すればわかる」→ Fable5（把握・実測・反証・修正・記録）。

### 結論
- **送る仕組みは既にあった。届いていなかったのはブレイン。** AIX【物件確認した（募集状況）】→ピッカー「室内写真を確認した」（check_pattern=interior_photo）は AI を通さず、スタッフが入れた写真ファイルか室内イメージURL＋物件名だけから固定文（「〇〇\n（室内イメージ）\nURL」）を作って写真→本文の順で送る＝**根拠（実物の写真・URL）を持った人しか押せない**。この形は実送信の多数派（下表）なのに、ブレインが写真依頼の直後に interior_photo をセットしたのは **0/9 回**（brain_decision_logs 9/5〜1,482行で suggested_check_pattern=interior_photo 0・S11 の発火 0）。
- 原因3層: ①場面の証拠 S11（9/17 a🤫 事例）が「別の部屋・間取り」の語彙で、実物の写真依頼に当たるのは 5/30。しかも LLM が aix=null の時だけの fallback で、property_recommendation 等を返した実物には効かない ②ブレインのプロンプト（AIX 能力マップ・ハルシネーション禁止①〜⑤）に「写真の依頼→室内写真ピッカー」の説明が1行も無い ③ブレインが AIX を出さないと reply_mode=auto_reply で下書きが作られ、DeepSeek がプロンプトの「確認させて頂きます程度」を無視した回に「ご用意出来ていない為、私の方で撮影し…」が出る。出口 V16（COMPANY_FACT_CONTRADICTION）はそれを止めるが、suggestion「撮影してお送りさせて頂きますの形」は本文で答えさせる方向＝竹内さんの指摘とずれていた。
- generate-reply の isPhotoRequestMsg（1479）は誘導先を「物件ピックアップした」と書き、同じファイルの URL_BAN_NOTE（1661）は「室内写真を確認した」と書く＝同じプロンプト内で不一致だった。

### 実送信で引いた線（365日・お客様の写真依頼 30通／17会話・スタッフの返信がある 23通）
| スタッフの返し | 通数 | 割合 |
|---|---|---|
| 室内イメージURL（AIX ピッカー3＋手書きで同じ形8）／画像添付3 | 14 | 60.9% |
| 撮影して後日送る 4／建築中等の理由付き 3 | 7 | 30.4% |
| その他（旧AI・別担当誘導） | 2 | 8.7% |
| 根拠なしの「ご用意出来ていない」断定 | 0 | 0% |

→ ピッカーが出す形そのものが多数派。「無い」と言うのは理由がある時だけ。押された interior_photo 6回は全てブレインの提案と不一致（matched 0/6）・property_names 全件 null（物件名を入れずに押している）。

### 入れた物（入口＝ブレインの決定論・出口の re/exclude は変えない）
- **`app/lib/room-photo-request.ts`（新規・依存ゼロ・純関数 `isRoomPhotoRequest`）**: 写真・画像・動画・URL・内装の依頼語＋同じ文に 室内・お部屋・物件・ここ/これ・外観・建物名 のどれかを必須（裸の「写真お願いできますか」は24字以内の短文だけ）。除外は文単位（身分証・申込書類・明細・「写真の物件／写真のような物件」・お客様が送る側・URL が開けない苦情・内覧に行く話）。四者同名: 場面判定・ブレイン・生成プロンプト（旧 isPhotoRequestMsg）・company-facts room_photo.ask が同じ関数を import。
- **`aix-scene-evidence.ts` S11 に reason=room_photo_request**: `isRoomPhotoRequest && !hasCustomerImage && !AVAILABILITY_URL_RE && !内覧希望（写真・動画の語を除いてから判定＝「内見の動画欲しい」は内覧希望でない） && !入居日質問 && (送付物件あり || 物件名らしい語)` → property_check_result / interior_photo / now。URL・画像同送は従来どおり S1（募集状況が先）。isConfirmationScene は S11 で false（物件確認タスク・「確認します」を起こさない）。
- **`brain-core.ts` 決定論 `signal:scene_S11_room_photo`**: promise の AIX が無く finalAix∈{null, acknowledge_check, property_check_result, property_recommendation, property_send} の時だけ上書き（estimate_sheet は反証どおり外す: 1191b1eb は室内イメージURL→見積書）。viewing_invite／meeting_place／application_push は確定アクション優先で触らない。AIX 能力マップに interior_photo の説明・ハルシネーション禁止に⑥「写真の有無を断定しない・撮影の約束を作らない」。
- **2択（`two-choice.ts` roomPhotoRequest）**: ブレインの decision_source で立てる（証拠だけで立てると promise:pickup 等で左ボタンが写真と無関係になる）。proposing|viewing も許す。reply_direction_label「写真の受付」。自動経路は reply_mode=aix＝自動の下書きなし。
- **下書きの行 `aix-reply-set.ts` sceneS11**: timing now・受付の一文（例「かしこまりました😊！！室内のお写真お送りさせて頂きます！！」）・forbiddenText: 有無の断定（物件固有の理由が会話にある時だけ可）／撮影の約束の創作／URL・物件名／「確認出来次第ご連絡」。generate-reply の linkRequestNote を isRoomPhotoRequest に統一・誘導先を AIX【物件確認した】→「室内写真を確認した」に修正。
- **表記の統一**: aix-action-text.aixButtonText／aix-taxonomy.buildAixLineNote が interior_photo の時に「AIX【確認した（条件・交渉）】」と誤表記（CHECK_PATTERN_TOPIC に無かった）→「物件確認した→室内写真を確認した」（AVAILABILITY_CHECK_PICKER_LABELS・availabilityCheckButtonLabel）。brain-aix-feedback SCENE_LABEL に S11 のラベル追加。aix-flow-note「(結果:室内写真を確認した)」。
- **company-facts room_photo・company-fact-guard suggestion** をこの流れ（本文は受付だけ・写真は AIX ピッカーから）に揃えた。
- **全件監査 `scripts/audit-photo-request-aix.ts`**（SHOW=all|hit|miss）: 広い候補149通（79会話）を全部目で読み、検出29通（22会話）に誤当たり0。反証の誤当たり10通・「この写真のような物件」「申請URLの再発行」は外れ、取りこぼし2通（67fda056・ae3ffecb）は当たる。
- テスト: room-photo-request 67（実物29通 true・32通 false）／other-room-scene 22／two-choice 18／aix-reply-set 22／aix-action-text 17／company-facts 40／company-fact-guard 44 ほか13本 PASS。tsc 0。
- YUMA・DeepSeek 2/2: ブレイン property_check_result+interior_photo・2択・reply_mode=aix（自動の下書きなし）・手動の下書き「かしこまりました😊！！／室内のお写真お送りさせて頂きます！！」。控えを戻し副作用（メッセージ・aix_action_items・brain_decision_logs）を片付け済み。

### 止めた物（理由）
- 「また内見の動画」「部屋の写真もまだですよね」（依頼語なし・2通）は当てない（催促の形は別の線）
- 間取り図の依頼は新しい語彙に入れない（既存 S11 の1本目・3本目が受ける）
- estimate_sheet の上書き（室内イメージURL→見積書の流れが実送信にある）
- 出口 V16 の re/exclude の変更（誤削除0の確認済みの線を動かさない）

### 次にやる物
1. 2〜3日後に brain_decision_logs で `signal:scene_S11_room_photo` の発火と、押された interior_photo の matched を監査（0/6 → 上がるか）
2. interior_photo の property_names が全件 null＝AixModal で物件名を入れずに押せる。ブレインが「どの物件の写真を送ったか」を読めないので、ピッカーの物件名を必須か既定値にする
3. 写真が無い時（撮影に行く／建築中の理由）の線は AIX が無く文＋手動添付。「撮影して送る」を AIX（約束）に乗せるかは実送信 4通では線が引けず保留

設計知見4件（kb-insert: 「返信で答える場面ではない→入口でAIX・2択（穴:G2）」／「検出の語彙は主語必須・除外は文単位（汎用）」／「出口の suggestion を入口の流れに揃える・同じプロンプト内の誘導先の不一致（汎用・出口の決定論）」／「AIX の表記と押した記録の穴（静かに壊れる・穴:G1）」）。コミットは親。
## 「こちらの発言同士の関係」は生成に届いているか — 測って作らない（竹内・2026-09-26・scripts/audit-reply-relation.ts）
- 竹内「こちらが言ったことの関係性を時刻や返信も踏まえて生成できているか。AIX からテンプレートの場合は挨拶入れない等。そして前に送ったところ」
- 直近60日 846組: 関係ごとのそのまま送信 AIX直後への返答36.9%／手打ちへの返答31〜34%／こちらの連投の途中29.2%（24組）／24h以上空いた後52.9%／初回54.0%
- 書き直し144組を目で読む: 関係で防げた単独17件（約束の言い直し5・前に送った物の中身4・こちらの問いへの答えと読めない3・AIX直後の2通目がAIXに触れない2・内覧後お礼の定型が申込フォーム送付を無視2・続きの挨拶1）→ 天井 ≈+6.4pt（前日の順序と重なる分 +2.8pt・新しい分 +3.6pt）
- AIX の後の続きに挨拶は G31/G32 で直っている（直近17日で2件）。約束の言い直しは続いている（3.6%）が、出口で落とすと誤削除（同種の約束を書いた下書きの そのまま送信 33〜52%）→ 入れない
- 残す候補（どれも60日で数件）: 内覧後お礼の定型（aix/action apply_guide）は申込フォーム送付済みなら使わない／約束の言い直しは入口（ブレインに『済んだ事』）で

## AIX→テンプレート最適化の挨拶を「今日こちらが会話文を送ったか」でそろえた（竹内・2026-09-26・scripts/audit-staff-relation.ts）
- 判断（天井と決まりの強さから）: 関係の札を各「スモラ:」行に付ける／時刻を並べる／関係ごとの表を渡す は**作らない**（天井 +6.4pt・+3.9pt／スタッフの決まりは「その日はじめての会話文か（資料文は数えない）」1本に畳まれる／時刻は G32 を壊す）。理由は generate-reply/route.ts の履歴組み立ての上にコメント
- 関係で実際に割れていた所: **テンプレート最適化（TemplateModal の AIX カテゴリ → generate-reply isTemplateOptimize）の挨拶**。template_selection_logs（最適化した文×送った文）で、9/22 の1日1回方針以降、会話文を送った日なのに最適化文の冒頭に挨拶が残った9件（送った6件は**スタッフが6件とも消した**）。出所は LLM が【AIX物件情報】（AIX 本文の冒頭「〇〇さんお世話になっております！！」）を写すこと＋出口が無いこと
- 逆に**資料文だけの日**（画像・室内イメージ URL・🌟物件カード・【】見積の本体）は、スタッフは最適化文の挨拶を 37/38 で残す（無い時は 13/61 で足す）。画面の staffMessagedToday（sentByStaffToday＝画像も数える）はこの日に挨拶を消していた
- 直した: `daily-greeting.ts` に純関数 `isMaterialOnlyText`・`staffTalkedToday`、`daily-greeting-server.ts` に `staffTalkedTodayFromDb`（DB でも見る）。generate-reply のテンプレート最適化で `templateTalkedToday` を1回決め、入口 `applyGreetingSwap`・プロンプトの「◆ 挨拶」（会話文の後は書かない・AIX物件情報の挨拶を写さない）・出口 `applyDailyGreeting`（消す方向だけ・名前の行は残す）の3か所で同じ値
- 誤削除0: 方針以降の出口の対象9件のうち送った6件は全部スタッフも消していた（方針前の19件はスタッフが残していたが、9/22 竹内方針「今日初めてじゃないときはお世話になっておりますはつかわない」より前の形）
- 変えていない: AIX 本体の仕上げ（aix/action・aix-template-generate の applyDailyGreeting＋sentByStaffToday）・通常返信の computeAlreadyGreetedToday（続きの挨拶は直近17日で2件＝天井が小さい）・旧 templates/adapt（generate-reply が失敗した時の予備）
- テスト: daily-greeting 21（実物の本文を YUMA に置換）／greeting 31／greeting-standard-optional 7 ほか PASS
- 残した課題: ①内覧後お礼の定型（aix/action apply_guide）を申込フォーム送付後は使わない（60日3件・0%）②約束の言い直しは入口（ブレインに『済んだ事』）で ③isFollowUp の時に台帳・前回送信の注記が空になる件は未測定 ④aix/action の AIX 本体も資料文だけの日の扱いを測る（画像を数えている）


## 済んだ事・もう言った約束・決まった内覧を入口で1回だけ決める（竹内・2026-09-26「ここの部分改善する根本的に」・scripts/audit-reply-context-fix.ts）— 黄金ルール
- 3つの穴: ①約束の言い直し（20分前の約束を相槌でもう一度） ②前に送った物の中身を知らない（確認済みを「確認します」） ③お客様の返事をこちらの提案への答えとして読めない（決まった内覧の「よろしく」に日程調整）
- **根**: 材料（台帳の約束済み・送付済み・報告済み）は届いていたのに、書き方を決める決定論（gratitudeActionHint・promiseEchoNote・場面ラベル「短い了承（復唱）」・シンプル締め）が直前の文を正規表現で読み直して「約束を復唱せよ」「ご都合よろしいお日にちに」と命じていた／「直前のこちら」の数え方が3つ／isFollowUp で台帳が空／内覧の状態が1か所に無い（シンプル締めは各発言の1行目しか見ていなかった）
- **全部入口**（`app/lib/done-state.ts`）。出口で本文から約束を消すのは入れない（言い直しを含む下書きの そのまま送信 33〜52%＝誤削除0が示せない）
  - `latestStaffBlock`: 直前のこちらの塊を、一番新しい発言から6時間で区切る（route の lastStaffMsgForSearch と生成の lastStaffMsg に同じ値）。835組中85組で外れる発言あり（前日のピックアップ・見積の宣言＝今日の送付で果たした物）
  - `findWaitFormPromises` / `withoutWaitFormPromises`: 確認・連絡・見積の約束を「〜次第」「明日・9/30・火曜日」で言い終えた文を外してから、感謝返しの次の一手（gratitudeActionHint）・promiseEchoNote・場面ラベルを選ぶ（route の `detectEchoablePromise` が共通）。外した物があれば受けだけ（WAIT_FORM_ACK_HINT＝「気になる点等出てきましたら…ご連絡ください」）・`waitFormAckNote`。線の外: 初回の挨拶文・ピックアップ・撮影・出次第・宣言だけ（次第なし）・お客様が先の条件付き
  - `resolveViewingScheduled`: 決まった内覧＝台帳の待ち合わせ案内／viewing-thread の scheduled／日時を1つ出して都合を聞いた打診への「はい！大丈夫です！」。シンプル締め（`isWholeShortAck`＝発言全体が短い了承）・【🗓 内覧は決まっている】注記（viewingFactNote の「のみ許可」の代わり）・感謝返しの次の一手（「明日何卒よろしくお願い致します！！」）・AIX 待ち合わせ／内覧日調整の方向と WE DO（route `aixReplyDirectionFor`）・出口の待ち合わせの復唱の免除（validate-reply `scheduledViewingHours`＝置換しない向きだけ）が同じ値。静的な許可文（GENERATION_SYSTEM 2・viewing 規則・PatternB・meetingPlaceGateNote）には「【🗓 内覧は決まっている】がある時は使わない」の1文だけ
  - `buildFollowUpDoneNote`: 連投の途中は台帳の「済んだ事」の確定行だけ渡す（往復文脈・姿勢・前回送信の注記は空のまま）。`customerAnsweredByAix`: お客様の最後の発言の後に AIX を送った連投では aixDone の解除条件を立てない
- **台帳の報告の語彙**（`action-ledger.ts`）: 手打ちの確認結果の報告の記録 55.1% → 97.5%（広い候補119通）。`findConfirmReportSentence`（推量・一般の説明・お客様の言葉の復唱を外す）・報告は主な行為と別の行で足す（送付件数は減らさない）・報告と同じ通の「月曜日に再度確認させていただきます」は約束として残す・引用の「〜確認させていただきます。とのことです」は約束にしない・報告が主になった通の探し続ける宣言も残す。全部の手打ち（180日 6,710通）で新旧を並べ、変わった293通を全部読んだ
- **確認結果の中身**: aix_usage_logs.prop_statuses を LedgerAixRow に通した（generate-reply・brain-core・check-reply の select）。ブレインには「物件名=募集中／募集終了」、生成には件数と状態（募集中1件・募集終了1件・物件名なし）。台帳の注記「募集状況等の確認は実行・報告済み…報告済みの結果で答えられる問いには、その結果で答える」
- **監査の数字**: 待ちの形×短い了承 6組・下書きの言い直し4件は4件ともスタッフが消した（残した0）・実送信の手打ち20通の言い直し2（10%）／決まった内覧×短い了承 33組（旧判定 44組中3組）・下書きの定型4件はスタッフが全部消した
- **費用**: dynamic は当たる場面だけ +0〜150トークン程度（waitFormAckNote は promiseEchoNote の代わり・内覧の注記は viewingFactNote の代わりでほぼ差し引き0）。静的な前置きは約240字（約200トークン）増え、デプロイ後の最初の1回だけキャッシュの書き直し
- **テスト**: `app/lib/__tests__/done-state.test.ts`（29・実物の本文を YUMA に置換）。関係テスト 61ファイル PASS（aix-system-blocks・jst-date の各1件は HEAD でも落ちる既存）
- **入れなかった物（理由）**: 出口で約束の言い直しを消す（誤削除）／2回目締め（isSecondClosing）の1行目の不具合（170組中0→最大51組に動く・効果を別に測ってから）／未回答の問いの引き継ぎ（60日2件）／往復セルの必須要素「確認宣言」→新しい依頼の宣言（64dc7ea4 型・60日1件）／final-check AIX_BOUNDARY_MOVEIN の例外（1件）／内覧の件数（「3件全てご案内」）を台帳に持たせる（51a107a0 型）／viewing-thread の受諾の正規表現（AIX【物件確認した】の会話を合わせるの縛りも読むので変えない）
- **次にやる物**: ①YUMA（DeepSeek）で3場面（待ちの形の約束の後の「ありがとうございます」／待ち合わせ案内後の「よろしくお願いします」／AIX 物件確認した直後の連投）の前後を確かめる ②1週間後に `[staff-block]` `[viewing-scheduled]` のログ件数と、該当組の そのまま送信 を audit-reply-context-fix で測り直す ③ブレインの reply_direction「〜を確認する旨」が報告済みの物件に出る率（9/10〜 3/4）を brain_decision_logs で測り直す
- 設計知見5件（kb-insert・穴:G1 ×4／汎用1「Git Bash で \\ が潰れる」）
- **反証レビュー（同日）で直した物**（件数ではなく判定そのものを1組ずつ読んで見つけた・設計知見2件 汎用/静かに壊れる）
  - 決まった内覧の誤判定: viewing-thread の scheduled のうち候補の日時が無い10組はほぼ全部が誤り（費用の説明の「最安値のお日にち」への「わかりました／お願いします」・「やめときます」・内覧後の「今日はありがとうございました」）→ 候補の日時を出した打診だけ＋逆提案（しか間に合わず・以降でしたら）を外す。台帳の待ち合わせで当日・始まりから60分過ぎの15組は全部が内覧後 → 外す（`sameDayAppointmentPassed`）。直した後 決まった内覧72組・短い了承28組
  - ブレインが AIX【内覧日調整】を選んだ時は本文でも「決まっている」にしない（AIX と本文の食い違い）。AIX【待ち合わせ】の橋渡し（buildAixTimingNote の既定「内覧の詳細についてはご連絡」）も決まっている時は同じ値（viewingAckLine）に揃えた。出口の免除の時刻は決まった時刻（label）だけ
  - 報告の語彙を広げた副作用: 送信時の約束カレンダー（sent-facts → planPromiseCompletion）は要件の空・相手だけの報告で開いている確認の【必ず】を全部閉じる → 「募集中となります」でペット・初期費用の【必ず】が閉じていた。新しい語彙の報告は要件を持たせる（`reportObjectOf`・不明は「確認結果」＝相手・不明の約束だけ）・「探させていただきましたが」は報告から外す。旧新の再生（90日）で 新だけ閉じる21→13（全部正しい履行）・旧だけ0
  - 予約送信の AIX（sent_at が未来）は「もう AIX で答えた」に数えない
  - テスト done-state 35（+6）


## YUMA で前後を比べた（済んだ事・もう言った約束・決まった内覧／2026-09-26・scripts/yuma-done-state-test.ts）
- やり方: 前＝`git worktree add --detach .claude/worktrees/tmp-fix-before HEAD`（node_modules は junction）を :3101、後＝作業コピーを :3100 で next dev（LINE の鍵は無効な値・内部認証は乱数）。場面の発言を YUMA の messages／aix_usage_logs に入れ、ブレインは各木で analyzeConversation（保存しない）→ その判断を置いて前後 各3回を DeepSeek で生成。片付けは t0 以降の YUMA の行を消し、conversations は変わった列だけ戻し、ai_reply_knowledge.used_count も戻す
- 結果（前 → 後、各3回。後は直した後の最終）: S1 見積の待ちの約束の後の相槌 ご査収 1/3 → 1/3（YUMA の履歴の「ご査収」由来）／S2 確認の待ちの約束の後の相槌 言い直し 3/3 → 0/3（6回中0）／S3 AIX 物件確認した直後の連投 「確認しご連絡」3/3 → 0/3・結果の繰り返し 0/3／S5 提案日時への「はい！大丈夫です！」決まった日時で受ける 0/3 → 3/3（うち1回は「現地にてお待ち合わせ如何でしょうか」）／S6 待ち合わせ案内後の「よろしくお願いします」 詳細はご連絡 2/3 → 0/3・「明日何卒」3/3／S4（全て送付後）・S7（未回答の問い）は直していない・変化なし
- YUMA で見つけて直した物:
  - **往復文脈のセル CP_ACK が復唱を必須にしていた**（S2 の後が 2/3 で「募集状況確認出来次第ご連絡」）→ `CP_ACK_WAIT`（受けだけ・closingOnly）を reply-context に足し、route が `findWaitFormPromises` で `waitFormPromised` を渡した時だけ選ぶ。同じ場面の【✅ 確認対象】【管理会社の状況】AIX の橋渡しも `waitFormConfirmAck` 1つで受けだけにする
  - **連投の途中で確認の依頼にもう AIX で答えた時**（S3）: 質問検出×2・往復文脈の「質問に直接回答」と必須・確認対象・管理会社・AIX の橋渡し・aixDoneAckNote が答え終えた発言を読み直していた → `checkAnsweredFollowUp` 1つで全部止める（方向は次の一手＝内覧のご案内）
  - **決まった内覧の免除が customer_accepted でも効いていた**: 待ち合わせ未案内なのに「現地エントランスにてお待ち合わせできますでしょうか」が出口を素通り → 免除は待ち合わせ案内済みの時だけ。buildViewingScheduledNote（customer_accepted）に「待ち合わせの場所は書かない」
  - **enforceCustomerName が物件名を壊していた**（前後どちらも）:「テストハイツ梅田とサンプルコート」→「YUMAさんプルコート」。片仮名のサン＋片仮名は敬称にしない。実送信 12,798通で判定が変わる75通は全部物件名（プレサンス等）
- テスト: `wait-form-ack-cell.test.ts`（6）・`customer-name-katakana-san.test.ts`（4）を新設。done-state 35 ほか関係テスト PASS
- ブレイン（Claude）の AIX の種類は前後で同じ向き（S1 estimate_sheet・S2 property_check_result・S5 meeting_place・S6/S4 なし・S7 property_check_result mgmt_parking）。S3 は前 estimate_sheet/property_send・後 estimate_sheet/acknowledge_check と回ごとに揺れる（台帳に確認結果の中身が届いた後は「確認します」系の reply_direction は出なかった）
- 残り（止めた判断）: ①S5 の「現地にてお待ち合わせ如何でしょうか」（出口の待ち合わせ確定の正規表現に「現地にて」が無い。出口を広げるのは誤削除の監査が要る）②S1 の「ご査収」は YUMA の履歴（AIX の物件送付ばかり）由来 ③ブレインの reply_direction は S2 でも「確認中である旨を伝えて」と書く（生成側で止まるので変えていない）④**AIX の物件送付の本文に「お待たせ致しました」**（直近7日 実お客様17通・G32 違反。AIX 側の担当へ）
- 設計知見4件（穴:G1 ×2・汎用1・静かに壊れる1）

### 2026-09-26 収入・身元の証明書類も書き起こさない（竹内「収入証明書なども収入証明書とするだけで、文字おこししないようにする」）
- 入口（line-webhook の保存前）で `imageTextForSave` が本人確認書類に続けて `app/lib/personal-document-guard.ts` を見る → `[画像] 収入証明書（給与明細）`／`[画像] 住民票`／`[画像] 申込書` だけ残す。image_type は `income_document`（Vision の TYPE にも追加）。判定は分類 or 中身の指紋（fail-closed・書類名だけでは当てず欄の語の組）
- 実データ: お客様の画像 912件で当たる9件（給与明細6＝Vision は全部 estimate と誤分類・労働条件通知書1・辞令1・保険の申込1）、物件資料・見積書・写真の誤爆0、会話本文358件（スクショ代わり）でも依頼文の誤爆0
- 後ろ: received-document が保存した名前を読み戻す（`savedPersonalDocumentLabel`・新しい種類は nameOnly＝昔の書き起こしには当てない）→ provesEmployment は書き起こし無しで効く。既に残っている9行は書き換えていない（竹内さん判断待ち）
- 残り: （brain-core の IMAGE_TYPE_LABEL の `income_document:"収入証明書"` は 2026-09-26 段3の担当が足した）post-apply（申込以降の判定）は id_document だけ見る
- テスト `personal-document-guard.test.ts`（47）

## 2026-09-27 個人情報: 申込中は DeepSeek に渡さない・戻したら切り替えた時刻より後だけ（時刻の線の本体）
竹内さん（9/26）「申込の間の部分は DeepSeek に渡さず、申込落ちてステータスを切り替えたら、切り替えたところ以降渡せば個人情報防げる」「収入証明書が届いたら申込中とみなす」
- **線**: `conversations.deepseek_cutoff_at`（消えない列）。書くのは DB のトリガー `stamp_deepseek_cutoff` の1か所（migrate-schema・`scripts/apply-deepseek-cutoff.ts` で本番反映済み）。申込以降の status・`is_post_apply` から申込前へ／申込へ押下・本人確認書類・収入証明書の後に戻しの印を付けた時だけ now()。**前に進めても消えない**（YUMA の本番で確認）。画面・印の解除・審査管理の同期・スクリプト、どの経路の更新でも同じ
- 埋め戻し: 8会話（戻しの印＋状態の履歴から）。うち2会話は押下の記録が無く status だけで申込中だった＝旧は全部 DeepSeek へ
- **判定**: `app/lib/post-apply.ts` `deepseekSafeCutoff` → null（申込中・読めない＝渡さない）／ISO（この時刻より後だけ）／-Infinity（申込の記録なし＝全部）。`resolvePostApply` も戻した時刻に新しい列を使う
- **切る所**（DeepSeek に回る時だけ。Claude の時は何も変えない）: generate-reply（履歴・台帳のタスク・AIX の履歴・送った事実・内覧の報告は時刻で／ブレインの判断・会話の方向・要約 ai_summary_json・セーブデータ・引用は作った時刻で／画面の要約・予約送信は落とす）、aix/action（本文を読む前に recent_messages を切る・ブレインの判断・内覧の報告・引用・お客様の発言の読み直し・画像経路 callVisionAlt）、evaluate-property（要約・成約パターン）、画像の読み取り（send-line-message の after＝`ensureImageDetail`／`recordSentImageProperty`、引用先＝送った時刻で）
- **戻した直後に申込中の発言へ下書き**を作る時（最後のお客様発言が線より前）は Claude のまま（`deepseek-cutoff:blocked`）
- **旧の歯止め（戻した会話 movedBack は丸ごと Claude）は置き換えた**（generate-reply・aix/action・evaluate-property）
- **出口の二重の鍵**（`llm-alt-provider`）: 印（ヘッダ `x-sumora-llm-deepseek-cutoff`＝all / cut:<ISO> / blocked、無ければリクエストの箱 `app/lib/deepseek-scope.ts`）が無い会話の呼び出し・blocked は回さない。cut の時は線より前の**お客様の**発言の断片（20字以上）が本文に残っていれば回さない（網・スタッフの定型文はプロンプトにもあるので入れない）
- 確認の道具: `npx tsx --env-file=.env.local scripts/audit-deepseek-pii.ts --days=30`（本番30日: 戻した後21回で線より前が延べ270件→今の形0件・9/23 の歯止めの後の申込中は0回）
- **後日の確認（本番に出した後）**: `scripts/audit-deepseek-pii.ts --since=<本番に出した時刻>` で「申込中の DeepSeek 呼び出し 0」「線より前の発言への返信を DeepSeek で作った回 0」。Vercel のログ `deepseek-cutoff:cut` / `deepseek-cutoff:blocked` / `[llm-alt] 線より前のお客様の発言が本文に残っている`
- 開発で目で見る: `LLM_TEST_MODE=deepseek-all DEBUG_PROMPT_DIR=<dir> npx next dev` → `<dir>/alt-<経路>-*.txt` に DeepSeek に送った本文（1行目に印）。YUMA の実回しで送った本文5件に線より前の断片74個が0件
- テスト: `post-apply-cutoff.test.ts`（29）・`deepseek-cutoff-routes.test.ts`（27）・`post-apply.test.ts`（15）
- **残る穴**: 線より後にブレイン（Claude）が全履歴から作った要約・セーブデータ・判断は申込中の事実を言い換えて持ち越しうる（網は文そのままだけ）／`aix-template-generate` 等の名札も会話 ID も無い呼び出しはテスト用の切り替えの時だけ鍵をすり抜けうる（本番では回っていない）／「申込以降の記録より後の戻し」が無い申込前 status の20会話は申込中扱いのまま（安全側・下書きも止まる）

### 2026-09-27 続き: 申込期間のまとめ（個人情報なし）を Claude が作って DeepSeek に渡す＋残っていた穴を塞いだ
竹内さん「申込中の部分はクロードに切り替えて要約して（審査否決等になって申込から物件提案中にステータスを切り替えた時に連動してクロードが申込期間の部分を要約して DeepSeek に渡す仕組み）」
- **作る**: `app/lib/apply-period-summary-server.ts` `ensureApplyPeriodSummary`（Claude Sonnet 5・ヘッダ post-apply=1＋線の印 blocked＝テスト用の切り替えでも必ず Claude）。いつ: brain-sweep（5分毎・1回2件・夜も）が「線があるのにその線のまとめが無い会話」を拾う＋返信生成が DeepSeek に回る時に無ければ after()。表 `apply_period_summaries`（1会話1行・cutoff_at で作り直しを見分ける・migrate-schema・`scripts/apply-apply-period-summaries.ts` で本番反映済み）。本番の戻した8会話は作成済み（ok 6・empty 2）
- **期間**: 申込が始まった時（申込へ押下・本人確認書類/収入証明書・status が申込以降になった履歴の一番早い物）〜線
- **決まり**（純関数 `app/lib/apply-period-summary.ts`）: 入れる＝申込した物件・結果（選択肢: 審査否決/キャンセル/取り下げ/他で決定/不明）・否決の理由（選択肢: 保証会社の審査/オーナー審査/管理会社の審査/不明）・申込期間中の部屋の好み・こちらの約束・次にやること。入れない＝名前・電話・住所・生年月日・勤務先・年収・家族構成・書類の中身・保証人/緊急連絡先・在留資格・保証会社の名前と種類
- **4段の守り**: ①入力を伏せる（申込フォームの1通目＋**続きの通**＝欄の語2つ以上は丸ごと落とす・maskForEmbedding・当事者名）②出力は選択肢＋5件×80字（長い項目は捨てる）③後処理＝手続きの項目（書類・申込情報）を落とす／物件名はスタッフの発言かお客様が送った物件（URL・物件情報）にある物だけ ④検査 `checkApplySummary`＝pii-mask の伏せ字・pii-pseudonym・出口の網（線より前のお客様の発言20字）・申込の個人情報の語・家族構成・保証会社名 → 1つでも当たれば `rejected`（本文は残さず理由の種類だけ）＝要約なしで線より後だけ
- **渡す所**（DeepSeek に回る時だけ・毎回変わる所）: 返信生成＝行動台帳の後ろ（actionLedgerNote）／AIX＝各 AIX の前提の末尾（brainGuidanceNote）／物件の評価＝contextParts。2回目に戻した直後は前の線のまとめを渡しつつ作り直しを頼む
- **モデル**: Haiku 4.5 と実物7件で比べて Sonnet 5。Haiku は申込フォームの続きの通のお客様の**現住所を「申込した物件」に書いた**・見学物件を申込物件に・内覧のキャンセルを申込のキャンセルに・否決した保証会社名を書いた。1件 入力 平均約3,900（最大約1万）／出力 約100〜180 トークン → 1件 約$0.01、戻す会話は60日で12会話18回＝月6〜9件 → 月 $0.2 未満
- **残っていた穴を塞いだ**: 線より後にブレインが全履歴から作った判断・会話の方向・要約・セーブデータは、DeepSeek に渡す時だけ欄ごとに網を当てて当たった欄だけ落とす（`scrubDerivedForDeepseek`・`deepseek-cut.keepIfMadeAfter`・`ground-truth`）。費用0・作り直さない。本番の直近300会話のブレインの判断で欄を落とすのは 7.7%（保証人・緊急連絡先・滞納が多い）。evaluate-property は判定だけに使って元の要約を渡していたのを、網を通した物を渡すように直した
- **まだ残る穴**: 語の無い言い換え（「IT企業にお勤め」等）は網に当たらない（まとめは Claude への指示と選択肢で抑え、ブレインの判断は Claude が作る物なので0にはならない）。申込フォームの続きの通は DeepSeek 以外の経路（Claude）には今まで通り入る
- **YUMA 実回し**（開発サーバ・deepseek-all・DEBUG_PROMPT_DIR・別の作業ツリー）: 申込中に架空の氏名・生年月日・現住所・勤務先・年収・連帯保証人・「勤務先は〇〇の倉庫で夜勤」→ 否決で戻す → 戻した後の発言。まとめ＝「テストレジデンス梅田 805号室／審査否決（保証会社の審査）／2LDK・梅田30分・9万円・静かな部屋希望／否決になった保証会社以外を探す」。DeepSeek に送った本文4件にまとめ1ブロック・架空の個人情報0・線より前の発言0。返信生成が無い時に after() で作られることも確認。YUMA は元に戻した（入れた7通・状態・まとめの行）
- ⚠ 開発サーバは HMR で使用量の記録の包みが外れる（llm-alt-provider は包み直すが記録は外れたまま）ので、まとめの呼び出しの記録は本番の llm_usage_logs（action='apply_period_summary'）で見る。SDK には `fetch: (i, n) => globalThis.fetch(i, n)` を渡した（既定では出口を通っていなかった）
- **確かめ**: `npx tsx --env-file=.env.local scripts/audit-deepseek-pii.ts --days=30` の ⑤（線のある会話ごとの状態・渡しているまとめの再検査＝0件であること・1件あたりのトークン）
- テスト: `app/lib/__tests__/apply-period-summary.test.ts`（36）

## 2026-09-27 YUMA の返信テストの前に4つ直した（竹内「全部それで」）

### 1. AIX でも「お待たせ致しました」を使わない（9/20 の「結果を届ける AIX では許す」を上書き）
- `app/lib/waited-scope.ts` の許す一覧 `WAITED_ALLOWED_ACTIONS` を**空**に（`isWaitedAllowed` は常に false）。2択（`buildWaitedOpeningChoice`）・率の材料（`buildWaitedNote`）は空文字になり、全 AIX 共通の挨拶ルールは「禁止語」に戻る。率の表 `WAITED_SENT_RATE` と監査用の `wasWaitedAllowedUntil0926` は残した
- 入口: 手本（`ai_reply_examples` の実送信・テンプレ見本・ナレッジ本文）は `neutralizeWaitedInExample` で「お世話になっております」に置き換えて見せる。物件ピックアップの手本を「お待たせ致しました」で引く条件・物件確認の手本を選ぶ語から「お待たせ」を外した
- 出口: `aix/action` の finalize で `replaceWaitedOpening(text, greetingPhrase)` → 残りだけ従来の `stripWaited`。行頭の「([名]さん)?(大変)?お待たせ致しました！！」だけを取り、挨拶がまだなら「[名]さん＋挨拶」、本日挨拶済み・既に挨拶ありなら語だけ落として名前行を残す。AIX 実送信712通×2条件で残り0・誤削除0（`scripts/audit-waited-exit.ts`）。旧 stripWaited は名前まで消していた（920/1424）
- テンプレート生成（`aix-template-generate`）は従来どおり全部落とす（許す一覧が空なので常に）
- YUMA の実履歴で DeepSeek（`LLM_TEST_MODE=deepseek-all`）に property_send を3回作らせて 0/3（入口だけで止まり、出口の出番なし）
- 固定テンプレ（物件確認した・申込あり）の「前回お待たせなら置き換える」枝も `isWaitedAllowed` が false なので出ない

### 2. トークの上の「主のお部屋」を新しい出来事から選ぶ（`app/lib/customer-state.ts`）
- `FOCUS_FRESH_DAYS=21`・`isStaleRoom`: 進んだ出来事（送った以外）が21日より前だけのお部屋は主にしない。古い進んだお部屋しか無く、その後に送っていれば一番新しい送付の物件を主に。候補しかない会話は従来どおり主なし。動きの無い会話は従来の順位
- 「他N件」も主が新しい時は古いお部屋を数えない
- 前後比較 `scripts/audit-customer-state-focus.ts`（直近40日211会話で主が変わったのは9件・全部目で読んで妥当）。14日だと内覧後に探し続けている会話まで倒れるので21日
- YUMA: 「📨 提案中 コンフォリア・リヴ北久宝寺Q｜内覧日経過(未確認) 他4件」→「📨 提案中 S-FORT大正リヴィエール 603号室」

### 3. 学習から YUMA を全部外す（一覧は `app/lib/test-conversations.ts` の1か所）
- テスト会話を足す時は `TEST_CONVERSATION_IDS` に足すだけ。`scoring-learning-server` の `YUMA_CONVERSATION_ID` もここからの再輸出に
- その場の書き込みは入口で返す（save-reply-example・log-aix-usage のギャップ学習・learn-action-patterns・learn-template-selection・learn-template-phrases・templates/increment-use・learn-closing-pattern・ナレッジ使用回数/適用記録（generate-reply・aix/action・aix-template-generate）・締め戦略ログ・customer-summary の予測ログ・brain-core の学習キュー・analyze-closed-conversation・property-selection-learning・analyze-applying・aix/adapt-feedback・reply_engagement_signals）
- バッチ（analyze-diffs・analyze-aix-*・weekly-learning・aix-weekly-learning・calc-aix-attribution・brain-aix-eval・eval-*・auto-template-candidates・calc-template-scene-stats・update-action-confidence・aix-shadow-eval・learn-trigger-rules ほか計26ファイル）は読んだ直後に外す。NULL になり得る列に `.not(in)` を使わない（NULL の行まで落ちる）
- 消した YUMA の行: ai_reply_examples 32・そこから作られた ai_reply_knowledge 23・knowledge_apply_log 16,647・action_pattern_logs 40・template_selection_logs 1・winning_pattern_logs 17・closing_strategy_logs 118・next_action_logs 15・brain_learning_queue 1・reply_engagement_signals 23・property_selection_patterns 2・ai_template_candidates 1
- 戻せない物（回数を足す形）: ナレッジの used_count（YUMA の適用記録 16,647 件ぶん）・テンプレの use_count・フレーズの usage_count（会話の列が無く件数不明）。trigger_action_rules・aix_action_attribution・brain_aix_feedback は元のログから作り直す cron なので次の実行で YUMA ぬきになる
- 残し: recommendation_snapshots 3（9/27 の送付に対応・scoring-learning は元から YUMA を外している）・DB 関数 `backfill_outcome_status`（SQL は触っていない・YUMA の行はもう無い）

### 4. YUMA の古い記録を片付けた
- 8/24 の見積書タスク（line_tasks・pending）→ completed（line-tasks/complete と同じ patch）
- ブレインの判断（9/23 の段階＝申込）→ `brain_analyzed_at`・`brain_full_analyzed_at`・`brain_full_msg_count`・`last_brain_meta`・`brain_strategy`・`conversation_direction`・`suggested_aix_meta`・`suggested_next_aix` を空に → Claude のブレインを origin=staff で呼んで full で作り直し（段階＝proposing・action なし「顧客の反応を待つ」）。AIX 要対応・カレンダー・タスクの新規は0
- 残っていた他の物: 未完了の AIX 要対応・カレンダー・下書き・予約送信は無し。9/27 の物件31件・送った記録3件・status（proposing）・deepseek_cutoff_at は触っていない
- ⚠ ブレインを tsx から呼ぶ時は next/server の `after` がリクエストの外で落ちる（1回目は LLM を呼んだ後に保存で失敗）。Module._load で `after` を差し替える shim が要る

## 2026-09-27 お客様役（テスト・YUMA 専用）の往復の仕組み（竹内「YUMA で自動的に YUMA から自動返信が来て、返信を繰り返せたら理想」）
- **なぜ新しく作ったか**: お客様の発言は LINE の署名つきの `/api/line-webhook` からしか入らず、署名の鍵は Vercel の見えない設定でローカルに無い。→ 本番のサーバーの中に「テスト用の会話だけ」の入口を作った
- **共通化**: webhook の「お客様の文字の発言を受けた時」の処理（保存・未読・引用・下書きの起動・ブレイン・条件の読み取り・タスク検知 等）を `app/lib/line-webhook-text.ts` に**そのまま移した**（行の集合で比べて中身の変更なし・署名の確認と振り分けは route.ts）。お客様役も webhook も同じ `handleTextMessage` を通る
- **入口** `POST /api/test/customer-sim`（mode: generate / inject / generate_and_inject）・`GET`（筋書きの一覧）。鍵は三重: 内部認証＋`CUSTOMER_SIM_ENABLED=1`（Vercel に入れる）＋`test-conversations.ts` の一覧（それ以外は必ず 403）。`app/lib/customer-sim-guard.ts`
- **印**: お客様役の発言は `messages.line_message_id = "sim-<uuid>"`（列は足していない）。`isSimulatedCustomerTurn(convId)` が「テスト用の会話の最後のお客様の発言が sim-」を見て、**お客様役の番だけ**売上番長グループ・鈴木さんへの通知（AIX要対応の登録/通知/物件の自動検索・条件受領・地域変更・物件出しの依頼・条件の矛盾）とカレンダーの登録を止める。竹内さんが LINE から送った本物の発言（手動テスト）は今まで通り。テスト用でない会話は DB を読まずに false
- **筋書き** `app/lib/customer-sim-scenarios.json`（4本: 気に入る→見積→内覧／迷う・他も見たい／審査に落ちて探し直す／初回→待つ→催促）。段ごとに goal・fixed（固定文）・max_turns・expect_stage。DeepSeek（deepseek-flash・推論なし・温度0.8）が直前の会話・届いた物件・見積の有無を読んで次の返事を JSON で書く（前置きは固定＝キャッシュ）。申込中（DeepSeek に渡さない線の内側）は DeepSeek を呼ばない。費用は llm_usage_logs の action=customer_sim（1回 約1,500入力/50出力 ≒ $0.0005）
- **実行** `scripts/customer-sim.ts`（本番の入口を呼ぶ・内部認証は `.env.prod` の値を読む）: お客様役を入れる → ブレインと下書きを待つ（conversations.suggested_aix_meta、消えていれば brain_decision_logs）→ AIX なしは下書きを、会話だけで作れる AIX（condition_hearing・application_push・followup_revive・greeting_viewing）は `/api/aix/action` で作って `/api/send-line-message` で YUMA に実送信し、画面と同じ記録（messages・会話・判断の結果・log-aix-usage）を書く。**材料が要る AIX（物件・見積書・管理会社の回答・日程）は送らずに止める** → 画面で送ってからもう一度動かすと続きから。`--step`（1往復）・`--no-send`（送る直前で止める）・`--dry`（作るだけ）・`--list`・`--reset`。直近30分に竹内さんの本物の発言があれば止まる（`--force` で進む）
- **記録と検査**: 1往復ずつ「お客様役の文・ブレインの判断（AIX・reply_mode・段階・並行検索・方向）・下書き・送った文・トークの上の状況の1行・送った事実/送った物件/タスク/AIX要対応/カレンダーの増え方・費用」を表示し、`%TEMP%/sumora-customer-sim/<run>.jsonl` に残す。検査は決定論（`auditSimTurn`）: お待たせ・作業メモ・創作の疑い（会話に無い金額・日付・時刻・号室）・約束の言い直し（物件を送らないままピックアップ宣言をもう一度）・状況の取り違え（筋書きの expect_stage とブレインの段階／状況表示のずれ）
- テスト: `app/lib/__tests__/customer-sim.test.ts`（57件・本物の会話は 403・webhook は署名の後にだけ処理・lib に本体が1つ・通知の3か所だけに判定）
- 残り: cron の定時一覧（hot・要対応フラグ等）はテスト用の会話を外していない（手動テストと同じ）。テンプレートの材料が要る AIX の自動化は未 → 下の「材料の要る AIX も送る」で対応

### 2026-09-27 お客様役: 材料の要る AIX も保存済みの材料で送る（竹内「見積書や物件資料は保存されてると思うから使いながらためしていく／AIXもテストでおくるかたちにする」）
- **材料の選び方（純関数）** `app/lib/customer-sim-material.ts`（テスト `app/lib/__tests__/customer-sim-material.test.ts` 50件）
  - 見積書送る: その会話の `estimate_records`＋送った時の画像（その AIX の送信の前2分〜後5秒のこちらの画像）＋本文。金額と画像が揃う物だけ・主のお部屋の見積書が無ければ止める・他の会話の物は使わない。生成は画面と同じく画像を読み直す（Vision は deepseek-all でも Claude のまま＝画像は DeepSeek に回らない設計・1回 約$0.01）→ 見出しの建物名だけ保存済みの名前に手直し（#264 は画像がコンフォリア…406・本文だけ エステムコート大阪WEST に置き換えた物）・was_edited=true。**金額が保存済みの値と食い違えば送らない**（`alignEstimateText`）
  - 物件確認した: 設定「募集中」（check_pattern=available）だけ。資料は同じ建物のピックアップの画像。mgmt_* 等（管理会社の回答が要る型）は止める。御見積書は同封しない（保存済みは全部送った物）
  - 物件ピックアップした／オススメ: YUMA のお客様の `property_pickups` のうち送っていない・画像のある物を点の順に3件／1件（画像は画面の handoff と同じ trim→page）→ 送った後に `/api/property-pickups/send` の mark_sent（sent_properties もそこが書く）
  - 内覧へ！: お客様の発言の日時（明日以降・「土曜の午後か日曜の午前」を2つに分けて読む）→ 無ければ明日・明後日の固定の候補。時間確保（calendar_events）は**作らない**
  - 待ち合わせ場所: お客様が選んだ日時（時刻）→ こちらの候補 → 固定。物件は主のお部屋、住所は資料の本文の「所在地」だけ。文は画面（AixModal の時間あり）と同じ固定文（テストで一字一句照合）。記録は log-aix-usage の meeting_*（sent_facts・viewing_history）。内覧の予定（calendar_events）は**作らない**。`viewings`（内覧のアナウンスの cron が読む表）には入らない
  - 止める（理由つき）: acknowledge_check（管理会社宛て）・cost_explain・cost_breakdown・guarantor_info（入力値が保存されていない）・phone_call／phone_followup
- **planStaffAction(meta, pool)** → `aix_material`（材料つき）／`aix_needs_material`（reason つき）。pool を渡さない時は従来どおり止める
- **実行** `scripts/customer-sim.ts`: 画面と同じ API・引数・順番（画像をまとめて send-line-message → 本文 → messages を1行ずつ → log-aix-usage に画面の meta）。`--at-step=N` で N 段目から。1往復の表示と jsonl に「使った材料・画像の枚数・作らなかった物」
- **検査に「材料の取りこぼし」**（渡した材料の金額・日付・時刻・物件名が送った文に無い）。材料の事実は創作の疑いの根拠にも足す
- **手元の LINE を通さない経路**（send-line-message・未 commit の3つの鍵）: 送った通の数だけ `simstaff-…` の id を返す（画像をまとめた時も1枚ずつ messages.line_message_id に入る）
- **回した結果（手元・DeepSeek の段・9/27）**: 4段「見積もりの反応＋内覧したい」→ 内覧へ！（固定の候補 9/28・9/29）／5段「土曜の午後か日曜の午前」→ 内覧へ！（10/3 14:00〜・10/4 10:30〜）／6段「10/4 10:30・現地待ち合わせで大丈夫？」→ 待ち合わせ場所（住所は資料から）＝筋書きの終わり。追加で 物件確認した（募集中）・物件ピックアップした（3件・mark_sent）・見積書送る（#264 読み直し・金額一致）も1往復ずつ通した。AIX要対応・カレンダー・viewings は0件。Claude はブレイン（fresh・戦略の層・full）と見積書の画像の読み取りだけ
- **見つかった問題（報告・未修正）**
  - ブレインの段階に viewing が出ない: fresh の出力の説明が「hearing・proposing・applying・contract」で viewing が無い。本番30日 status=viewing の13件は proposing 12・hearing 1・viewing 0（穴:G1）
  - 会話の方向の段階（conversation_direction.current_phase）が戦略の文の語で決まる（detectPhaseFromBrainMeta）: 「…から申込へつなげる」で applying、再/また/別で hearing。本番30日 applying 37件中12件がブレインの段階と食い違い。generate-reply の【現在フェーズの参考】に届く
  - お客様の「内覧したい」で物件確認のタスク（line_tasks property_check）が自動で作られる（line-webhook-text の PROPERTY_CHECK_KEYWORDS・既存の決まり）
  - ブレインの戦略の層（generate-draft-bg-async の「会話全体の戦略」）の llm_usage_logs に action・conversation_id が無い → 会話ごとの費用（お客様役の費用表示）から漏れる（1回 約$0.03）
- 片付け: 9/27 01:13 の見積書の sent_facts（estimateFor が「エステムコート大阪WEST 406号室」のまま＝状況の表示に406号室が出ていた）を置き換え後の名前にそろえた

## 2026-09-27 気に入ったお部屋への見積もりの依頼は AIX【見積書送る】（竹内「この場面は見積書を正解にする」・YUMA 事例）
- **場面**: YUMA でこちらが送ったエステムコート大阪WEST に「いいですね」→「見積もりお願いできますか」。ブレインは AIX【物件確認した】（募集状況を確認し報告）
- **本当の原因（穴:G2）**: ブレインは2通目を見ていなかった。1通目の bg-async のブレイン中に2通目が届き、2通目の bg-async は claim 失敗、1通目側の連投の再分析（burst brain rerun）は `isDuplicateRun`（45秒の窓）で `brain:duplicate-run-skipped` → 1通目だけの判断が残った（analyzed_msg_ts=1通目）。
  直し: `isDuplicateRun` に `savedMissedLatestCustomer`。窓に当たった時だけ最新のお客様の発言の時刻を読み、保存済みの判断が見ていなければ走らせる（ログ `brain:duplicate-run-new-message`）。テスト `brain-unchanged.test.ts`
- **決まり（穴:G3・LLM の揺れの保険）**: `app/lib/focused-estimate-request.ts` `resolveFocusedEstimateRequest`。主のお部屋（customer-state の focus）がこちらの送ったお部屋・終了していない＋今回の連投が見積もりの依頼 → AIX なし／確認します／物件確認した を `estimate_sheet` に（decision_source `signal:focused_estimate_request`）。上書きした時は reply_direction「〇〇の最大限割引した初期費用の御見積書を作成してお送りする（募集状況の確認の宣言はしない）」・key_topics から募集状況・reason もそろえる。プロンプトにも同名の行【主のお部屋への見積もりの依頼】
  - 上書きしない: 物件が決まっていない（今まで通り）／お客様が持ち込んだお部屋（URL・画像）／同じ連投で空き状況・内覧も聞いた（物件確認した＋御見積書同封なら両方に1通で答えられる＝見積書送るは募集状況を報告しない）／別の物件・条件の依頼（探して欲しい 等）／S2・S3・S8・S9・S11
  - 見積もりの依頼の判定は共有の `CUSTOMER_ESTIMATE_REQUEST_RE` を使わない（「見積もり書ありがとうございます」も拾う）
- **実送信の線**（`npx tsx --env-file=.env.local scripts/audit-focused-estimate-request.ts`・180日・グループと YUMA を除く）: こちらが送ったお部屋への依頼 52件 → 見積書送る 47・物件確認した＋同封 2・物件確認のみ 1・申込へ 2（次のお客様の発言の後）。持ち込み 129件 → 物件確認した 37・見積書送る 28・AIX なし 54。空きも聞いた（こちらの送付）3件は 見積書送る 2・なし 1（線を引けない→ブレインに任せる）
- `aix-scene-stats` の「先に募集状況の確認」は持ち込みの場面だけと書き直した（旧の設計知見「費用や見積もりを聞かれても実務は先に募集状況の確認」は持ち込みの数字が混ざっていた）
- 確かめ: 本番の YUMA の今の会話で保存しない関数（scripts/yuma-brain-decision.ts）→ 直す前・後とも estimate_sheet（2通目まで見れば LLM も選ぶ）。customer-state は stage=interested・focus=エステムコート大阪WEST（sentByUs）・決まりの判定 hit
- 設計知見2件（ブレイン診断／穴:G3／見積書、ブレイン診断／穴:G2／鮮度）

## 2026-09-27 AIXツール → AIX【物件ピックアップ】／【物件オススメ】の連動を YUMA で実送信して確かめた（竹内「資料の文字も抜けないようにそのまま」）
- **① 複数 → 物件ピックアップ**: 既定のチェック（点の高い10件）のままだと `/api/property-pickups/trim` が **HTTP 413**（画像10枚≒6MB が Vercel の本文の上限を超える）でトークに移れなかった → `chunkTrimImages`（pickup-aix-handoff.ts・約3MB ずつ）で分けて送るように直した（**デプロイ後に10件で再確認が要る**）。5件に減らすと aix=property_send・pickup=5件・画像5枚・送信・送った印5件・sent_properties（channel=pickup）5行・sent_image_properties 5行まで通った
  - 本文: 「YUMAさん／大阪市浪速区・天王寺区から家賃8万円以内・1K・駅徒歩10分以内・バストイレ別オートロックでYUMAさんにオススメできるお部屋ピックアップさせて頂きました！！／お手隙の際にご査収ください😌！！」＝物件の数字は画像のまま。条件の語は登録の条件から（間取りは「1K、1DK、1LDK」→ 送る物件に合わせて 1K、「バストイレ別・オートロック」の「・」が落ちた＝LLM の言い回し・未対応）
- **② 1件 → 物件オススメ**: aix=property_recommendation・pickup=1件・資料1枚。本文の項目は資料の全文（pdf_text）と画像で全部裏が取れた（物件名・桜川 徒歩6分・礼金なし・63,000円・管理費10,000円・1K・洋室約7.4帖〈間取り図〉・角部屋・バストイレ別・オートロック・宅配ボックス・ネット使用料不要）。号室は資料の「0206」→「206」
  - 送付記録: 画像の読み取り（extract-property-info）が**生成の時点**（02:12:17・送信は 02:12:50）で sent_properties に channel=recommendation・room「0206」・rent 63000 の行を書く。送信時の読み取りは既読を使い duplicate_skipped。＝生成して送らなかった時も「送った」行が残る形（既存の設計・未対応）
- **抜けを直した**: お客様に送った行（channel=pickup）の家賃・AD の月数が全部 null → `pickupRentAd`（pickup-sent-plan.ts・merge-pdfs と同じ読み方）で説明文から入れる。send の API は説明文を読まない決まり（property-pickups.test の静的検査）なので、DB に書くだけの pickup-sent-record で引く
- 片付け: YUMA に送った物（ピックアップ 5件＋オススメ 1件）・AIX要対応は作られていない（line_tasks なし）

## 2026-09-27 ブレインの段階に内覧（viewing）・会話の方向の段階を段階から（竹内「この問題直して大丈夫」・穴:G1）
- 上の「見つかった問題」の1つ目・2つ目を直した（3つ目の物件確認のタスク・4つ目の戦略の層の費用の記録は未）
- **段階の補正（純関数）** `app/lib/brain-stage.ts` `correctBrainStage`（テスト `app/lib/__tests__/brain-stage.test.ts` 19件）: customer-state が内覧の場面（内覧調整中・内覧予定・内覧後14日以内）なら LLM の hearing / proposing / 空 を viewing に**上げるだけ**。
  applying・contract・viewing は下げない（内覧後の「入居できたら」は先へ進んでいる／customer-state の内覧の希望は語の一覧なので漏れがある）。申込以降・見送りは触らない。日時の無い内覧調整中で今回 condition_change_type が立った時は上げない（3db9db75「芦原橋らへんも探してほしい」）
  - brain-core: `analyzeConversation` の許可リストの後で補正（補正時は meta.checkpoint_stage_llm に元の値・ログ `brain:stage-corrected`）。上の信号の AIX（fallbackPhase）は LLM の値のまま＝AIX の判断は変えていない。戦略の層も `saveBrainStrategy` で同じ補正（片方だけ上げると phase_change が毎ターン出て戦略の分析が回り続ける）
  - 出力の説明（STATIC_BRAIN_SYSTEM）に `viewing(内覧の調整中〜内覧後の検討中)` を足した（1時間キャッシュの前置きが1回作り直し・下の確かめ方）
- **方向の段階** `resolveDirectionPhase`: 旧 detectPhaseFromBrainMeta（戦略の文の語）を消した。status の申込以降→applying／保存する判断（今回＋戦略の合成・補正済み）の段階（contract は applying）／無ければ status から（status=viewing は proposing）／申込経験者は hearing に落とさない。
  PHASE_ACTION_CANDIDATES.viewing に application_push・property_check_result・property_send を足した。generate-reply【現在フェーズの参考】の viewing の名前を「内覧調整・内覧後フォロー中」に
  - 読み手（全部確かめた）: generate-reply【現在フェーズの参考】・brain-core の prevPhase（アクション別ルールの候補）・customer-state の PHASE_MISMATCH（ずれの info）・viewings/route.ts（内覧登録で viewing を書く＝そのまま）。suggested_aix_button は方向の段階で決まるが読む所は prevAix（候補に足すだけ）
- **customer-state の内覧の希望から外した**: 資料を「拝見します／拝見させていただきます」（d416295c「娘と拝見します」）・仮定「もし内見したい場合は」（f4134685）。120日の顧客発言で旧の希望383通のうち変わるのは23通・全部正しく外れた（目で読んだ）
- **監査** `npx tsx --env-file=.env.local scripts/audit-brain-stage.ts`（DAYS=30・SHOW=all）: 本番30日138会話（申込前111）
  - ブレインの段階が変わる 8件（全部 proposing→viewing・申込以降0）: 内覧予定2（110b3053・719c1854）・内覧調整中4（f2967621・1ce07422・2fcd0fa3・8a77820b）・内覧後2（c7ca2f04・db3722a5）。⚠ db3722a5 はお客様が「今回は見送り」と言った後（customer-state は他決の語だけを見送りにする）＝前の proposing も合っていない
  - 方向の段階が変わる 50件: proposing→hearing 16（段階 hearing・物件未送付）・applying→proposing 12（戦略の文に申込の語があるだけ）・viewing→proposing 11（戦略の文に内覧の語）・hearing→applying 4（LLM が applying）等
  - status=viewing の11会話は customer-state では全部内覧の場面でない（審査管理の同期の古い値）＝ブレインの proposing はほぼ正しかった
- 確かめ: YUMA（内覧予定 10/4）で保存しない実呼び出し（scripts/yuma-brain-decision.ts）→ 新しい説明で LLM 自身が viewing（前は applying）。お客様役1往復（段5・--no-send）→ 段階 viewing・方向 viewing・AIX要対応/カレンダー +0
- **キャッシュの確かめ方**（デプロイ後）: `llm_usage_logs` の action LIKE 'brain%'・デプロイ後 → 最初の1〜2行が新しい sys_key_full で cache_write_1h≈39k、以降は同じ鍵で cache_read≈39.8k（直前の本番は a815422c…）。約$0.24を1回
- 見送り: YUMA で LLM が内覧予定中に applying と言った時の下げ（業者の会話 599db03e「採寸内覧」は applying が正しい・説明の直しで LLM 自身が viewing を言うようになった）。next_staff_action（【現在フェーズの参考】の「次の一手」）はまだ next_steps の語で決まる

## 2026-09-27 資料の文字をそのまま・残りの課題5つ（竹内「物件の資料の中の文字変えなくても…そのまま使う／残っている課題も改善する」）
### 1. 資料・希望条件の文字をそのまま使う（AIX 物件オススメ・物件ピックアップ）
- **出所（全部こちらの指示と決定論だった）**: ①共通ルール `ROOM_NUMBER_RULE`（SMORA_COMMON_RULES・返信生成にも入る）と AIX の入居日確認・物件確認・テンプレ最適化（templates/adapt・aix-template-generate）・discuss-context・extract-vacancy-date のプロンプトが「先頭の0を必ず省略」②出口 aix/action finalize の `/0+(\d+)号室/` と `template-preprocess.stripRoomLeadingZeros`（「ミカーサ 0203」を号室ごと消していた）③物件ピックアップの「入れる条件は最大4個まで」で2つの設備をくっつけた ④9/24 の `buildPickupFactsNote`「事実と合う間取りだけ」が希望の並びを1Kに絞らせた
- **直し**: 号室は「資料・会話の表記のまま（0206 は 0206・005B は 005B）」に反転・出口のゼロ除去は全部削除（stripRoomLeadingZeros は関数ごと削除）。ピックアップは希望条件の欄を読む `parseConditionFields`・希望の並びが送る物件の間取りを全部含めば並びのまま書かせる `desiredLayoutsCoverFacts`（含まない時は旧のまま）・注意（findPickupSendConflicts）も並びの間取りは注意しない。構成に「条件の語は欄の文字のまま（くっつけない・抜かない・言い換えない）」。出口 `restoreConditionDots`（ピックアップ行で欄の語が中黒を落としていたら戻す・足すのは「・」だけ）
- **監査**: `scripts/audit-room-verbatim.ts`（物件オススメの下書き×送った文の号室 244通でスタッフが直したのは0通・先頭0のまま送った通 オススメ10/待ち合わせ5/見積書4〜5・旧出口を実送信3,325通に当てると8＋18通が変わり「🌟プレメント豊中 0206」→「🌟プレメント豊中」）／`scripts/audit-condition-verbatim.ts`（物件ピックアップ597件・希望条件つき158件で中黒の復元は YUMA の1件・誤削除0／希望の間取り2つ以上49件のうち並びの一部だけ書いたのは6件）
- 触っていない: 資料の読み取り側（property-image-read の roomNumber・照合用の normalizeRoomNo／sent-property-record）＝照合の形なので。共通ルールの変更で返信生成・AIX の1時間キャッシュの前置きが1回作り直しになる
### 2. 物件オススメの「送った」行は送った後にだけ
- 生成時に呼んでいた /api/extract-property-info（sent_properties・sent_image_properties に書く）をやめた。送った記録は send-line-message の after（source=aix:property_recommendation）だけ。お客様役の手元の経路も after は動く。過去分: 8/28 以降の source=vision 1,000行のうち43行は画像がトークに無い（消していない・生成だけの物か1件ずつ決まらない）
### 3. 物件確認のタスクはお客様の依頼の時だけ（webhook の入口）
- webhook の autoDetectTask は語の一覧だけで line_tasks を作り、決まりの判定 customerRequestedPropertyCheck を通っていなかった → `app/lib/property-check-task.ts`（語は候補・物件確認は直前20通で判定も通った時だけ）。テスト `property-check-task.test.ts`
- 線（`scripts/audit-property-check-task.ts`・120日）: 作らない側の内覧・見学の語だけ19件 → 次が物件確認したは2件（なし10・内覧へ4）／作る側43件 → 物件確認した29・見積書10
- **未決（竹内さんに確認）**: YUMA の実物「見積もりありがとうございます…こちらのお部屋、ぜひ内覧したい」は「物件を指した内覧の依頼」＝決まりの定義では依頼に入るので、直した後も作る。こちらが送って見積書まで済んだお部屋への内覧の希望は180日で2件（次はなし・見積書）で線を引けない
### 4・5. llm_usage_logs の抜け
- 戦略の層に名札 `brain_strategy`・セーブデータに `brain_checkpoint`＋会話 ID（本番直近2日: 戦略19回・セーブ9回が名札なし・どちらも Claude）。brain_ で始めるので振り分けは変わらない
- 手元の開発サーバの抜け（9/27 02:19 のブレインの行なし）: Next の dev の resetFetch が globalThis.fetch を起動時の素の fetch に戻し、記録の包みが外れる（別クラウドの包みだけ自分で包み直す）。`ensureLlmFetchChainInDev`（探りの URL に記録の包みが答えるかで確かめ・外れていれば同じ順で包み直す・別クラウドの包みが外にいれば内側の箱 ALT_INNER_BOX へ差し込む）をブレイン・戦略・セーブ・返信生成・AIX の入口で await。本番・tsx のスクリプトでは何もしない（tsx から呼ぶブレインは元々記録なし＝別件）
### 6. 次の一手（【現在フェーズの参考】）
- 段階だけの定型文の案は監査で旧より悪く（書類受領後に『申込書類の準備を案内』等）入れなかった。`resolveNextStaffAction`＝ブレインの手順のうち（完了）でない最初の物を前置きだけ外してそのまま・無い時だけ段階の既定（内覧は日時確定・当日・内覧済みで『日程を調整』を出さない）。返信生成には「スタッフの作業の参考・本文の素材ではない」と明記。監査 `scripts/audit-next-staff-action.ts`（30日171会話）
- 設計知見5件（出口の決定論／送付記録／ブレイン診断・穴:G3／静かに壊れる・API費用／ブレイン診断・穴:G1）
- YUMA での確かめは別の徹底テストが使うため未（親が確かめる事項）

## 2026-09-27 内覧の希望だけでは物件確認のタスクを作らない（竹内「内覧したいといわれたら内覧日調整となる／AIXの内覧調整」）
- 上の「3. 物件確認のタスク」の未決への答え。memory `feedback_viewing_request_aix`
- **直し**: `app/lib/property-check-task.ts` に `isViewingWishOnlyTurn`（純関数）。今回のお客様の連投が内覧の希望（VIEWING_INTENT_RE）だけ → `decideAutoTask` は customerRequestedPropertyCheck が通っても null。作る側に残す物: 連投内の画像・URL・号室（持ち込み物件）／空き・募集・埋まった／費用・見積の**依頼の形**（お願い・知りたい・ですか・？ 等）／いくら／入居日・審査／「確認して下さい・もらえ」／住所。直前の会話が読めない時の語だけの判定でも内覧の希望だけの文は作らない
  - 罠（最初の版で YUMA の実物が作る側に残った）: 御礼の「見積もりありがとうございます」・お客様自身の「内容を確認して」・内覧の枠の「日程はいつ頃空いていますか」（`allVacancyWordsAreSlots`）は依頼に数えない
  - customerRequestedPropertyCheck（/api/line-tasks・画面と共有）は変えていない。/api/line-tasks の自動作成（source=ai_draft）は送った文が確認の宣言の時だけなのでそのまま
- **監査**（`scripts/audit-property-check-task.ts`・120日・グループと YUMA 除く）: 作る→作らない 2件（5045ccd6 6/06「本日の内覧16時に変更／こちらの物件も内覧したいですー」・b0314a3d 8/23 こちらが送ったフォレ長堀南に「ここも内覧したいそうです！」・どちらも次の AIX なし）＋YUMA 9/27 01:34（次は内覧へ）。作るのまま52件は画像・URL の持ち込みがほぼ全部で、文字だけは ad97cd40「初期費用しりたいです！…あした18時から内覧」の1件（費用の依頼で残す）。内覧・見学の語だけの行は 作らない19→21・作る43→41
- **ブレインの実測**（ブレインの記録がある9月・内覧の希望の連投）: 内覧の希望だけ29連投でブレインが物件確認したを選んだのは0（内覧へ13・AIX なし4・申込へ〔guard:viewing〕2・確認します1＝8b5a777e「桜川の物件はいつ頃が内覧可能に」・待ち合わせ1 等）。スタッフが押したのは内覧へ17・なし4 等。YUMA 01:34 もブレインは viewing_invite（signal:scene_S4_date_alt）＝**ずれていたのは webhook のタスクだけ**。前置き（AIX_CAPABILITY_MAP・1時間キャッシュ）は変えていない
  - 持ち込み物件＋内覧の希望（3db9db75 画像＋「内覧してみたいです」・2fcd0fa3 画像3枚＋「内覧とかして決めたい」）はブレインが物件確認した＝決まりどおり（2fcd0fa3 はスタッフが確認を挟まず待ち合わせへ）
  - 9b9b81ba の申込へ〔guard:viewing〕3回（9/15・9/24・スタッフは内覧へ）は、退去予定の補正をお部屋ごとにした 4d0e90d1（9/27）の前。今のコードで当て直すと3回とも補正しない（no_hold_advice・viewing_offered・switched_to_other_property）
- 見送り: ad97cd40 9/22「neoとこの二件行きたいです」がまだ申込へ〔guard:viewing・hold_advised〕（退去予定の通からお部屋名が取れない形・1件）／こちらが送ったお部屋への「初期費用しりたい」で物件確認のタスクが作られる（ad97cd40・見積書の場面＝focused-estimate-request と同じ線をタスクにも当てるかは未）／前置きの「内覧・申込の提案は募集状況の確認の後」は持ち込み物件の文脈の行なので残した
- テスト `app/lib/__tests__/property-check-task.test.ts` 13件（実物5つを追加）・設計知見1件（ブレイン診断／穴:G3／内覧）

## 2026-09-27 トーク画面の AIX のボタンの出る時・出る種類のズレ（竹内「AIXのボタンが表示されるタイミングとかもズレや問題、違うのが出たりする場合そこのズレも修正する／ここも設計知見に入れて行っていく」）
- **判定を1つの純関数に**: `app/lib/aix-button-view.ts` の `resolveAixButtonView`（点滅・「✓ 確認した」・P3.2.5〜P4.5 の帯・P5 のカード／2択・AIX ボタンを隠すか・メニューのおすすめ枠・一覧の AIX バッジ）。page.tsx はこれを呼ぶだけ（BRAIN_AIX_LABELS・isBrainAixFresh・sameAixAction もここへ移した）。`legacy: true` で旧の動きを再現できる
- **画面の経路**: 読むのは `conversations.suggested_aix_meta`（ブレインが書く・お客様の発言の webhook とスタッフの送信で null・下書きを表示すると null＋手元の控え suggestedAix）。更新は 30秒ごとの全件の読み直し（conversations は Realtime の publication に入っていない・9/21 のコメントのまま）。鮮度は analyzed_msg_ts ≥ 最新のお客様の発言 − 5秒
- **本番で測った**（`scripts/audit-aix-button.ts`・判断の記録がある 9/5〜・YUMA 除く）:
  - 遅れ: お客様の発言 → その発言を見た判断の保存 中央 27秒・90% 43秒（＋画面の読み直し最大30秒）。スタッフが返すまでに判断が来なかった番 41.5%（多くは判断より先に返した番）
  - 古い判断の書き込み 75件（AIX 要対応 60・分析中に届いた2通目の前の判断）。51件は中央20秒で新しい判断に置き換わる。カード・帯は鮮度で隠れていたが、**一覧の AIX バッジは鮮度を見ていなかった**（延べ約2,470分）→ D
  - 押した AIX とその時の画面（549回）: 表示＝押した 145（26%）・表示≠押した 83（内訳 物件ピックアップ→物件オススメ 24・物件確認した→見積書 15・確認します→物件確認した 8…＝多くはブレインとスタッフの判断の違い）・表示なし（同じ番にスタッフが先に送って判断が消えた後）228・（判断がまだ）40・（古い判断）36・（AIX なし）10
  - ブレインが AIX を出した番 725: 同じ AIX を押した 155・別の AIX 73・通常の返信 359・何もせず 138。通常の返信を先に送った後に同じ番でその AIX を押した 36（中央47分後・押す時にはカードが消えていた）
  - 今の判断（last_brain_meta 154会話）: **2択 4件のうち3件（慶次・わっち・じゅな・どれも物件ピックアップ）が物件ピックアップの帯に隠れて2択が出ず AIX ボタンも隠れていた**・2つ目の AIX 2件とも帯に隠れていた → E
  - ブレインの記録と画面が読む値の食い違い（補正の前・後）: 150/150 一致＝0件（focused-estimate 等の補正は保存の前に済んでいる）
- **直したズレ**（テスト `app/lib/__tests__/aix-button-view.test.ts` 24件）:
  - A 今の判断が「AIX なし」でも手元の控えの AIX に落ちていた → 今の判断がある時は控えを見ない（実測0・予防）
  - B 生成で届いた控え（SUGGESTED_AIX・aix_required）は analyzed_msg_ts が無く、次のお客様の発言の後も点滅・帯が出た → 控えた時の最新のお客様の発言（turn_ts）を付けて鮮度を見る
  - C 控えの AIX を送った後も次の発言まで点滅・✓確認したが残った → 判断の後に AIX を送っていたら使わない（DB は送信で消える・別の端末も読み直しで消える）
  - D 一覧のバッジに鮮度（読み込み済みのメッセージがある行だけ）
  - E 2択・2つ目の AIX がある判断は単独の帯（内覧・待ち合わせ・物件ピックアップ・見積書）で隠さずカードを出す
  - F カードは note が空でも出す・AIX ボタンを隠すのは2択のカードを実際に出している時だけ（旧は古い2択の判断でも隠して押す道が無くなった）
  - G 帯・カードの ✕／押下は会話 id だけで記録され、同じタブの間は次の判断でも二度と出なかった（sessionStorage に残る・98会話で2回以上の AIX の判断）→ 鍵を「会話＋判断（見た発言・AIX・2択）」に（`aixDismissKey`）
  - H AIX メニューのおすすめ枠は頻度の推薦（/api/aix/suggest）と古い判断の見積書でも光っていた → ブレインの今の判断の AIX だけ（/api/aix/suggest の値は学習の記録 predicted_action にだけ残す）
- **ビルド**: tsc 通過（scripts/yuma-aix-daily-greeting-test.ts と scripts/peek-snapshot.ts の `main` 重複は前からの物）。`next build` は開発サーバーとぶつからないよう本体の外の複製（node_modules は junction・turbopack.root を親に）で通した
- **お客様役の検査に使う**: `resolveAixButtonView({ meta: suggested_aix_meta, messages: [{sender, rawCreatedAt: created_at, isAix: is_aix_generated}], lastSender })` → `summarizeAixButtonView` で「画面が出す AIX（帯・カード・2択・点滅・なし）」。ブレインの判断・押した AIX と並べてズレを数える（scripts/customer-sim.ts への組み込みは別の担当）
- ~~未決~~ → **決定（9/27 竹内「それでおねがい」）・実装済み（下の I）**: 通常の返信を先に送ると、AIX要対応（売上番長グループの一覧）は pending のままなのに画面のカードは消える（上の 36件）→ 返信の後も AIX要対応が残っている間はカードを残す
- **I 返信の後も AIX要対応が pending の間はカードを残す**（2026-09-27）
  - 判定 `aix-button-view.ts` `pendingItemMeta`（resolveAixButtonView の入力 `pendingItem`）: DB の判断が無い（送信で消えた）／実在の AIX ボタン／AIX要対応の `brain_analyzed_msg_ts` が最新のお客様の発言を見ている／その後にスタッフが**通常の返信を送った**／その後に AIX を送っていない → AIX要対応から判断を戻す（`source: "aix_action_item"`・note なし・2択/2つ目の AIX なし＝ボタン1つのカード。見積書は今まで通り見積書の帯・内覧日調整は最後がスタッフでもカード）。返信をまだ送っていない間（下書きを出して判断が消えただけ）は今まで通り出さない。一覧のバッジは変えない
  - 消える: AIX を送った（手元のメッセージの isAix で即時。どの AIX でも AIX要対応は完了）／✅・取り下げ（画面の30秒の読み直しで pending から外れる）／新しいお客様の発言
  - 画面の読み口: 旧は aix_action_items をどこからも読んでいなかった → page.tsx の30秒の読み直し（refreshActiveTasks と同じ所）に `refreshPendingAixItems`（status=pending の conversation_id・action・check_pattern・brain_analyzed_msg_ts）を足した。カードの元は `suggestedAixMeta ?? aixView.pendingMeta`
  - 却下の鍵 `aixDismissKeys`: 戻した判断は2択か分からないので2択の鍵も見る（返信の前に ✕・2択で「返信する」を押した判断は返信の後も出さない）
  - 監査（`scripts/audit-aix-button.ts` ⑥・aix_action_items 371件・9/12〜）: 返信の後にカードが残るようになる番 **161**（今までは返信の直後に何も出ていなかった 161/161）。その後 同じ AIX を押した **20（12.4%・中央31分後）**・別の AIX 19・押さなかった **122（75.8%）**。押さなかった番の終わり方: お客様の発言 92（中央17分＝「お願いします」ですぐ新しい判断に替わる）・取り下げ 23・まだ pending 7。**押さずに1時間以上残る 49 番（延べ約1,300時間）**: property_send 23・property_check_result 7・viewing_invite 5・application_push 4・estimate_sheet 4…
  - 押さなかった番を読んだ型（残っても邪魔な番）: ①**返信の本文で AIX の仕事を済ませていた**（申込へ「お申込完了させて頂きます」「並行して審査かけさせて頂きます」・物件確認した「最短で11月中旬から下旬でのご入居可能」「既にご契約が決まって」・待ち合わせ「17:30からお電話お待ちしております」「19:00からのご内覧です」・内覧日調整「9/28・9/29どちらも」・見積書「2件とも最大限割引しました…御見積書」を手送り）②**お客様が止まったのに property_send / viewing_invite が pending のまま48時間の片付け（stale_customer_turn）まで残る**（「一旦考えます」「確認してまたご連絡」「他社で見つかった」「インフルで内覧厳しい」）。どちらも画面でなく AIX要対応の側（ブレインの判断・取り下げ）の問題＝竹内さんに報告して判断待ち。③「はじめまして…条件で探します」「ピックアップさせて頂きます」の宣言の後の property_send は次にやる事そのもの（残って正しい）
  - 本番の「36件」との差: 前の監査は brain_decision_logs（9/5〜）で数え、aix_action_items が無い 9/5〜9/11 も含む。今回は AIX要対応が実在した番だけ
  - テスト `aix-button-view.test.ts` 37件（I の13件を追加）
  - お客様役（別の担当）への渡し方: `resolveAixButtonView({ meta: suggested_aix_meta, messages, lastSender, pendingItem })` の `pendingItem` に、その会話の `aix_action_items`（status=pending）の `{ action, check_pattern, brain_analyzed_msg_ts }` を入れる。お客様役の番は syncAixActionItem が登録しない（customer-sim-skip）ので、YUMA では pending が無い＝返信の後は今まで通り何も出ないのが正しい。お客様役で I を検査するなら、ブレインの判断（reply_mode=aix の action・analyzed_msg_ts）から `{ action, brain_analyzed_msg_ts: analyzed_msg_ts }` を作って「登録された物」として渡す
- **見送り**: 表示の遅れを縮める（選んだ会話だけ5秒ごとに判断を読む）は、メッセージ自体も30秒の読み直しで届くので効きが小さい／/api/aix/suggest に鮮度を見ずに brain_action を渡す（e101a27d・学習の記録の経路）／下書き＋AIX の判断（返信モード）で下書きを表示するとカードが消えて点滅だけになる設計（「返信＋AIX 誘導の同時表示を防ぐ」の意図・返信モードで AIX を持つ判断は初回の7件だけ）

## 2026-09-27 「初期費用しりたい」は見積書送る・各 AIX のピッカーを理解する・ピッカーの記録（竹内「初期費用しりたいはAIXの初期費用おくるから見積書おくってる／物件なければ物件確認したの募集終了していたのピッカーから／それぞれのピッカーを理解したらもっと意味が分かる」「ピッカー選択した部分の記録はない状態なのか／無ければそこも作っておく」）
- memory `feedback_cost_request_estimate_or_ended`
### A. こちらが送ったお部屋への費用・見積の依頼では物件確認のタスクを作らない
- `app/lib/property-check-task.ts` `isEstimateAskForOurRoomTurn`（decideAutoTask の最後の関門）: 今回の連投が費用・見積の依頼（`FOCUSED_ESTIMATE_ASK_RE`・ひらがなの「しりたい」を足した）／持ち込み（画像・URL・号室）・空きの質問・別のお部屋の依頼が無い／今回より前で一番新しい「お部屋の出所」がこちらの送付・結果（URL・🌟・号室・募集中・御見積書。「確認させて頂きます」だけの受付は数えない）→ 作らない。出所がお客様の画像・URL なら今まで通り作る（まず募集状況の確認）
- 監査 `scripts/audit-property-check-task.ts`（120日）: 作る→作らない 2件（ad97cd40 9/16「こちら初期費用しりたいです！ 駐車場ありますか？／あした18時から内覧」・110b3053 6/08「ここは初期費用いくらぐらい…平野南の物件内覧したい」）。この判定が当たる連投（語の一覧に関係なく）102件の次の AIX: 見積書送る 55・なし 31・物件確認した 6（available 5・mgmt_initial_cost 1）・内覧へ 4
- ブレイン側（`resolveFocusedEstimateRequest`）もしりたいで見積もりの依頼が 241→244 連投。ad97cd40 は内覧も聞いているので also_viewing（ブレインに任せる・変わらず）
- テスト `property-check-task.test.ts` 21件（8件追加）
### B-1. ピッカーの一覧（定義は `app/lib/aix-pickers.ts` の AIX_PICKERS 1か所・値と文言は画面の実物）
| AIX | ピッカー（記録の列） | 選択肢（値＝画面の文言） | 選ぶ場面 | 実送信180日 |
|---|---|---|---|---|
| 物件確認した（募集状況） | 確認結果（check_pattern） | available＝物件あった／alternative＝別の部屋が募集してた／unavailable＝物件なかった（「募集終了していた」）／exclusive＝専任物件だった／move_in_date＝入居日確認した／interior_photo＝室内写真を確認した／other_room_check＝別の部屋について確認した | 結果はスタッフが確認して選ぶ。持ち込み物件の確認・費用の質問は 物件あった＋御見積書同封（入居日・設備の答えも添える）。見積書を作ろうとして終わっていたら 物件なかった | 185・9・38・0・0・6・0 |
| 確認した（条件・交渉） | 誰に（picker_choices.check_who）→何を（check_pattern） | 管理会社: mgmt_availability・vacate_date・mgmt_move_in・mgmt_initial_cost（**交渉**）・mgmt_proxy・mgmt_guarantor・mgmt_parking・mgmt_pet・mgmt_equipment／代表・オーナー: 初期費用・その他（owner_other）／近隣: nearby_parking | 募集中と分かっているお部屋の条件を管理会社に確かめた結果。費用を知りたいだけは見積書送る | mgmt_* 計15・owner_other 1 |
| 物件ピックアップした | send_mode | normal 初回まとめ／new_arrival 新着まとめ／widen 条件広げまとめ／alternative 代替物件送り | 代替は 物件なかった の後 | 137・148・48・3（記録なし46） |
| 物件オススメ | picker_choices.pickup_type | 新規ピックアップ・新着1件・継続ピックアップ・条件広げピックアップ・代替ピックアップ・現状伝えて1件（子: situation_kind） | 1件に絞る時 | 記録なし544 |
| 見積書送る | picker_choices.estimate_count | single 1件／multi 複数件（申込誘導・キャンペーン・物件資料） | 物件が届いた・こちらが送ったお部屋への費用の依頼 | 記録なし234 |
| 内覧日調整 | picker_choices.viewing_mode | 通常／退去予定物件／内覧日指定あり／日程変更 | 内覧の希望（日時を言った→指定あり） | 記録なし96 |
| 待ち合わせ | picker_choices.has_time・meeting_date・meeting_time | 時間あり（固定文）／なし（LLM） | 内覧日が決まった | 記録なし64 |
| 申込へ | app_sub_mode（子は picker_choices） | push 申込誘導／confirm 申込確定／format 申込フォーマット／docs_request 書類依頼（子: simple・scheduled・hold_view／単独・同居／緊急連絡先・連帯保証人） | 申込を決めた→format | 6・4・58・3 |
| 追客する | picker_choices.followup_sub_mode | apply_supplement／search_continue（apply_push は申込へ push） | | 3 |
| 確認します | picker_choices.ack_preset | daihyo_initial_cost／kanri_boshu | | 5 |
| 条件ヒアリング | picker_choices.hearing_mode | generate／conv_match／form_only | | 40 |
| 初期費用を説明 | picker_choices.cost_explain_mode | fee／no_fee／mechanism | | 2 |
| 挨拶（内覧前・後） | **記録なし（AIX として残らない・返信の下書きに入れて普通に送る）** | before／after→apply・apply_guide・confirm（estimate・freeword）・search（new・expand・change） | | — |
- 記録の追加: `aix_usage_logs.picker_choices`（jsonb・migrate-schema・本番 DB に適用済み `scripts/apply-aix-picker-choices-column.ts`）。AixModal `collectPickerChoices`（送信の3か所＋条件ヒアリングの2か所）→ page.tsx の log-aix-usage の body（＋ check_who は page の ref）→ route の `sanitizePickerChoices`（知らない鍵・選択肢に無い値・親の選択と合わない子は落とす・列が無い DB では picker_choices だけ外して記録）
- 監査 `npx tsx --env-file=.env.local scripts/audit-aix-pickers.ts`（① AIX × ピッカーの値 × 直前のお客様の連投の型 ② ブレイン × スタッフ）
### B-3. ブレインはピッカーの意味を分かっていたか
- ブレインの check_pattern は LLM でなくコード（`resolveBrainCheckPattern`: 信号→場面の証拠 S2/S3→未返信の文の語 detectPropertyCheckPattern）。30日: スタッフが物件確認したを押した107回・前24時間の判断あり60・ボタン一致32。ピッカーの話題（募集状況／室内写真／入居日／条件）の一致は **27/32 → 直した後 30/32**
- ずれ①（直した）: 持ち込み物件（募集状況が未確認）への条件の質問に mgmt_*（確認した（条件・交渉））。スタッフは 募集状況側 31 対 条件側 2（180日）。→ 今回の連投に画像・URL があれば `availabilityFirstKind`（物件確認した（募集状況）・check_pattern 空・ノートに結果ごとのピッカー）。「空いてないとは思う」は条件のまま
- ずれ②（ノートで直した）: ブレイン=見積書送る → スタッフ=物件なかった（d25e07d1・1191b1eb「初期費用いくらでしょうか？」→ FORESTA は1番手で契約）。`AIX_STAFF_NOTES.estimate_sheet` に「作る時に募集が終わっていたら 物件確認した→物件なかった（募集終了）」
- 残り（見送り）: 3d9b67d7（物件名だけの持ち込み「ハイツ秋桜の2階8号の初期費用」→ mgmt_guarantor のまま）・ad97cd40（画像＋「ここ部屋の写真あります？」→ S11 は画像同送を S1 に回す決まり）
- 前置き（STATIC_BRAIN_SYSTEM・AIX_CAPABILITY_MAP）は変えていない＝1時間キャッシュは作り直さない（ノート・check_pattern はコードで後から付く）
- テスト `aix-pickers.test.ts` 17件・`brain-aix-feedback.test.ts` 38件（5件追加）
### お客様役（scripts/customer-sim.ts は触っていない）への組み込み
- `pickerForScene({ aixType, turnText, hasImage, roomStatus, sentPropertyCount, afterEnded, widened, estimateCount, vacatingRoom, reschedule })` → `{ field, value, label, reason }`。物件確認した は保存済みの材料の募集状況（roomStatus: ended→物件なかった・other_room→別の部屋・exclusive→専任・他→物件あった／室内写真の依頼→室内写真）で選ぶ
- 組み込み: `planStaffAction`（app/lib/customer-sim.ts）で action が決まった後に pickerForScene を呼び、field が check_pattern / send_mode / app_sub_mode ならその列・それ以外は log-aix-usage の body の `picker_choices: { [field]: value }` に入れる（sanitize が知らない値を落とす）

### 2026-09-27 お客様役: 影の道（--shadow）＝選ばなかった方も作って突き合わせる（竹内「YUMAとLINEする際AIXもくみあわせておこなう／返信もAIXも仮定して送る形でズレなくしていく／設計知見と協力しておこなっていく」）
- **形**: 1往復ごとに、ブレインが選んだ道（AIX か下書き）は今まで通り送り、**選ばなかった方を「送ったと仮定して」作る（送らない・送った記録を作らない）**。AIX の番＝影の下書き（generate-reply）＋並べた AIX の影／下書きの番＝影の候補 AIX（ブレインの action〈reply_mode が aix でない時〉・場面の証拠の候補・alt_actions）を /api/aix/action で
  - 判定（純関数）`app/lib/customer-sim-shadow.ts` judgeShadowTurn・作る側 `app/lib/customer-sim-shadow-run.ts`・テスト `app/lib/__tests__/customer-sim-shadow.test.ts`（55件）・監査 `scripts/audit-sim-shadow.ts`
  - 実行: `scripts/customer-sim.ts --shadow`（`--shadow-base=http://localhost:3000` 既定＝手元の LLM_TEST_MODE=deepseek-all。本番の入口では作らない／`--shadow-images` で画像を読む AIX〈見積書・物件確認した・ピックアップ/オススメ〉も作る）。**--shadow なしは今までと同じ**（検査の要約も影の4種は1件以上の時だけ並ぶ）
  - 1往復の表示と jsonl に「影の下書き／影の AIX（作らなかった理由）／見積書の2通目（coverLetter・送らない）」と、検査に「影:」の4種
- **generate-reply の書かない呼び方**: body `shadowNoWrite: true`（SHADOW_NO_WRITE_FIELD）かつ isTestConversation の時だけ、ai_draft・ai_draft_check・draft_pending_at・reply_mode_shadow_logs・closing_strategy_logs・body_block_code・古い判断の再分析・keep-warm の記録・申込期間のまとめを書かない（費用の llm_usage_logs は残る）。本物の会話では無視。確かめ: YUMA で影の下書きを作って会話の行・sent_facts・aix_usage_logs・messages・reply_mode_shadow_logs が変わらない、llm は deepseek-v4-pro/reply_generate だけ
- **ズレの4種と線**（本番180日・グループと YUMA を除く）
  - 下書きが AIX と別の道: 物件ピックアップ/オススメ×見積書を送る宣言（条件つき「お気に召されましたお部屋…御見積書」は除く）＝生成の下書き8通のうちスタッフが7通消し、残り1通も条件つきに直した／こちらが送ったお部屋の見積書送る×確認の宣言＝2/2消した／待ち合わせ×日程を聞く。**スタッフ自身の送信（AIX の番 677）に当てると0**
  - 下書きが AIX の送る物を書いた（AIX の番＝二重・下書きの番＝本来 AIX）: 表は aix-taxonomy の forbid と memory の決まり。申込へ×フォーム本体 1/1 消した・内覧の場面×候補日時 2/2 消した・室内写真×撮影 1/2・初期費用について×中身 0/1（残ったのは決まりの前の送信）。スタッフ自身の送信には 内覧の候補日時 26/236（11%）・募集中の断言 15・写真 6 等が当たる＝決まりの前の手打ちが中心（待ち合わせの場所は手打ちでも31%書くので下書きの番では見ない）
  - AIX の後の一言が無い: 実送信で過半数の型だけ（見積書送る 137/164・申込へ 47/61・物件オススメ 60/84）。画面の一言の出所は送信後の同じ種類のテンプレのバナー（page.tsx B5）。aix/action の見積書の coverLetter は画面では送っていない（学習に保存だけ）
  - 決まりでは AIX の場面: 室内写真・初期費用について/を説明・保証会社・見積書・電話の場面の候補なのにブレインが下書き（情報・ブレインの見直し用）
- **お客様役の過去の記録に当てた結果**: 9/27 の見積書送る（#264・first_contact_wait-0144）が本文だけで一言なし＝「AIX の後の一言が無い」。他の往復（物件確認した・ピックアップ・内覧へ・待ち合わせ）は4種とも0（影の下書きは当時作っていないので AIX の番の二重・別の道は未検査）
- 設計知見2件（汎用/監査/お客様役・ブレイン診断/見積書/お客様役）

## 2026-09-27 お客様に送る物件の画像は元の資料のページそのまま（竹内「物件はいま文字とか入れなおしてるけど、そのままの画像つかったら大丈夫」）
- **調べた事実**（保存済みの資料 103件・Vercel Blob の写し・サイトには触れていない）: 1物件の資料は全部2ページ（奇数＝弊社帯〔蓮産業〕・偶数＝元付業者〔AD・手数料〕）。リアプロ 85件は書体（MS-Gothic）を**埋め込んでいない**、itandi 18件は全部埋め込み。
  - 加工していた所: ①サーバーの page_image_url（property-pickups-server・merge-pdfs の後段）は ctx.font を全部 Noto Sans JP に置き換えて描く＝「文字を入れなおした」画像 ②/api/property-pickups/trim の予備（サーバー）も同じ描き方＋page_image_url から作る道 ③画面の描画（pdf-trim-browser）は MS ゴシックの無い端末（iPhone 等）でも別の書体で描いて通していた ④切り取り（cropRectForSheet）は 9/24 から 100%＝実害なし。見積書・物件出しのグループ送信（結合 PDF のリンク）は資料の画像を使っていない
  - どこで使っていたか: AIX【物件ピックアップ】【物件オススメ】の受け渡し（GET ?ids＝trim ?? page）・💾画像保存（trim → 文字層のある page）・送った記録（pickup-sent-plan の画像の数え方）・お客様役（scripts/customer-sim.ts＝trim ?? page・別担当）。読み取り（画像で分析・sheet-read・DeepSeek の image_lines）は page/agent を読むだけ
- **直し**: 送る画像は `pickSendImageUrl`（app/lib/pickup-send-image.ts・純関数）＝trim_image_url だけ（page・agent は選ばない）。受け渡し・画像保存・送った記録が同じ関数。画面の描画 `renderOriginalPageInBrowser`（切り取りなし・奇数ページ SEND_PAGE=1・fontExtraProperties で「端末の書体で描く」書体を取り、文字の幅で端末にあるか測る → 無ければ投げる）。サーバーの予備は描いた文字（fillText）0回＝埋め込みの資料（itandi）だけ作る。売上サポは予備の結果を読み、作れなかった物件名と理由を出して AIX に移らない（旧は読まずに捨て、物件が黙って AIX から落ちていた）。読み取りは変えていない
- **監査** `npx tsx --env-file=.env.local scripts/audit-pickup-send-image.ts [--days=14] [--fix]`（このパソコンの Chrome で描いた物を元の資料の基準に・差 2.0 未満＝元の資料）: 14日 42行。送る画像 trim 33件＝元の資料 12・差し替え 21、届いた画像 31件＝元の資料 8・差し替え 23。**差し替えは全部 YUMA のテスト**（1684×1189 の画像・お客様役の 1548×1093 の荒い JPEG・page_image_url をそのまま）。本番のお客様への pickup 経由の送信は 0。送っていない行の差し替え 0（--fix の対象なし）
- テスト `app/lib/__tests__/pickup-send-image.test.ts`（27）・既存 pickup-sent-plan（30）・property-pickups（44）・pickup-review-order（62）・pickup-image-analysis（23）の期待を新しい決まりに
- 残り: お客様役（scripts/customer-sim.ts・customer-sim-material）が trim ?? page で page_image_url（差し替え）を送る＝別担当に伝える。スマホ（MS ゴシックなし）の売上サポではリアプロの資料を画像にできない（パソコンで押す）。
- **同日の続き（未桜さん・スマホで物件オススメが送れなかった）**: 画像を「押した時」でなく「資料が届いた時」にパソコンで先に作って保存する形にした。拡張 v2.5.33 の裏の画面（offscreen → iframe /pickup-prerender）＋売上サポをパソコンで開いた時。スマホは保存済みの trim_image_url をそのまま使う。無い時の文は PC_PRERENDER_HINT。埋める道具 scripts/prerender-pickup-images.ts（9/27 に 65行埋めた・未桜さん #628 を含む）。詳細は memory/dept_search_tool.md の v2.5.33

## 2026-09-27 YUMA の徹底テスト（検索 → ピックアップ → AIX 実送信 → お客様役）の結果（竹内「YUMAでテスト徹底的に・設計知見と協力して」・コードは直していない）
- 通った物: 物件ピックアップ10件（chunkTrimImages で2回に分けて 200/200・mark_sent 10・sent_properties/sent_image_properties 10行ずつ・88418817 の直しは効いている）／オススメの号室は資料の「0205」のまま・家賃等の数字は資料どおり／生成だけの回は sent_* の行0（送った時だけ書く）／条件の語（「1K、1LDK」「バストイレ別」）は欄の文字のまま
- 見つかった問題（未対応・設計知見に YUMA タグで7件登録）:
  - 高: ピックアップ本文の地域（北区・福島区）が送る物件（九条・阿波座・難波等）と食い違っても注意なし（pickup-send-facts.ts:21・179-）／オススメが資料「空室 / 相談」「入居可能日未定」なのに「即入居可能」（route.ts:2158 で事実は property_send だけ）→ 次の物件確認した にも写った／信号8（brain-core.ts:917-931・2640-2648）が「ます😊」「しました」「も見て」で AIX なしを上書き（穴:G5）／物件確認した（募集中）が「募集に出ていない・他52件募集終了」に反転（route.ts:5574-5579 の sent_property_count に上限なし・出口に検査なし）
  - 中: page.tsx:5598-5620 が種類を見ずに aix_followed／台帳の物件送付が1通＝1件（action-ledger.ts:911・sent_facts.detail={}）／sent-image-record.ts:25-36 の順序なし limit(50) で YUMA が50行を超えた後は source=vision／PROPERTY_LABEL_RE（action-ledger.ts:179）が「🌟名前 0205」を拾えない／customer-state.ts:229-259 の表示名が照合用の形（205号室・II）／「審査落ちた」に物件確認した（9fa0bd64）
  - 低: psp が条件変更前のまま（route.ts:1824-1838）／2.5.31 より前の room_no は0落ち（直さない決まり）
- テストの道具の穴: お客様役の材料が主のお部屋（エステムコート大阪WEST）固定（customer-sim-material.ts:337-342）・見積書の画像はコンフォリア・リヴ博労町一丁目Q で見出しだけ書き換え・内覧の候補日が固定で「平日NG」を無視・generateAixRaw に customer_conditions なし（customer-sim.ts:305-354）・手元のブレイン（Claude）が llm_usage_logs に入らない・bg-async の直接起動が3秒で切れ判断待ち421秒が3回
- テストの手違い: 03:31 の1回目は JPEG 画質の単位を誤り低画質で YUMA に届いた（trim_image_url 11行は画面と同じ描き方で置き直し済み）
- 状態: テスト顧客 509cd061 の条件はお客様役の読み取りで rent_max 70000・梅田・「1K・1DK」・2階以上に変わっている／状況表示が「内覧予定 9/29 14:00 エステムコート大阪WEST」（viewing_history a7532e24 is_primary・テストの取り違え）／お客様役の最後の発言「通りやすい保証会社…」が未返信／YUMA の画像つき未送付ピックアップ0件
- 片付け済み: calendar_events 867・line_tasks 2b80a2a8（手打ちの宣言から作られた物）。売上番長グループへの送信0

## 2026-09-27 AIX要対応の片付け: 返信の本文で済んだら自動で済み・お客様が止まったらブレインが取り下げ（竹内「その方向でおねがい」）
- **判定（純関数）** `app/lib/aix-item-cleanup.ts`: `staffTextFulfillsAixItem`（本文で済み）・`brainPausedCustomer`（取り下げ）。テスト `app/lib/__tests__/aix-item-cleanup.test.ts` 38件（実送信の本文そのまま）
- **今までの経路**: 登録・更新＝brain-core runBrainAndNotify → syncAixActionItem／完了＝log-aix-usage（AIX を送った時だけ）／取り下げ＝ブレインが AIX なし（brain_no_aix）か 48時間の片付け（announce-aix-actions の stale_customer_turn）。**通常の返信の本文はどこからも見ていなかった**
- **取り下げが起きなかった原因**: 止まった番（瑞希「他社で見つかった」・r「一旦考えます」・m◡̈⃝e「確認してまたご連絡」・🐥「インフルで内覧厳しい」）でブレインの LLM は aix=null・hesitancy=thinking/callback を出していたのに、決定論の補い（detectSignalBasedAixFallback の signal:property_* ・場面の信号 signal:scene_S4_date_alt 等）が AIX を入れ直し、syncAixActionItem は「AIX あり」として登録・維持した
- **直し**
  - 1 本文で済み: send-line-message の after（AIX の本文 origin=aix は除く）で `completeAixActionItemByStaffText` → done・`done_by=staff_text`・`resolution_note`（根拠の文）。宣言の再分析より先に await（逆だと宣言の要対応が消える）。syncAixActionItem も登録の直前に判断の番より後の返信を見て、既に済んでいれば登録・通知しない
  - 2 取り下げ: `brainPausedCustomer`＝decision_source が signal:*（signal:pending_pickup 除く）かつ hesitancy ∈ thinking/callback/waiting または intent=negative → 「AIX なし」と同じ（前の要対応を `dismissed_reason=brain_customer_paused`・resolution_note に理由、新しく登録しない）。画面の判断（suggested_aix_meta）は変えない
  - 新カラム `aix_action_items.done_by`・`resolution_note`（migrate-schema 同時更新・本番 DB 適用済み）。グループの一覧は ✅ に「（返信で済み）」。新しい送信は増やしていない
- **線（AIX の種類ごと・押した番＝NEG に当てて誤り0）** 物件確認した＝結果の報告（募集中の報告は資料送付が残るので除く）＋入居可能日の回答／確認します＝報告か手打ちの「確認させて頂きます」／見積書送る＝台帳 estimate_sent／待ち合わせ場所＝場所つきの案内・当日の時刻・電話の時刻（「明日15:00よりご案内」だけは🧸🤎7/23 で1分後に AIX で場所）／内覧日調整＝時刻つきの候補・日にちを受けた文（条件付き・日時なしは除く）／申込へ＝申込完了の報告・「並行して審査かけ」（「審査かけさせて頂きます」「2番手でお申込み」は後に書式を押した番あり）／物件ピックアップ・オススメは本文では済みにしない（本文の「送りました」288通中65通が誤り）
- **監査** `scripts/audit-aix-item-cleanup.ts`（5月〜の実送信・7月前半の印なし保存の AIX 本文は除外）: ① 押した番の返信で誤り 0（物件確認した 3件は同じ通・直後の宣言で登録し直される番）② ブレインが AIX を出した番 824 のうち取り下げの型 8・同じ AIX を押した 0 ③ 過去の要対応 373件: 済み 17（延べ392時間短く・その後同じ AIX を押した 0）・登録しない（保留）2（🐥・m◡̈⃝e）
- **見送り・残り**: rule:closed_ack_wait（締めの後のお礼→次の物件）は竹内さんの決まりなので取り下げない（和樹 thinking の2番は押さず）／r は「新着出次第お送り」の宣言の再分析で property_send が登録し直される（宣言の後は残って正しい型）／瑞希は 9/12 で保留の型の記録（digest）が無く監査で測れない／𝑛𝑎「19:00からのご内覧ですと…ご教授ください」は問いを含むので待ち合わせを済みにしない／画面のカードは30秒の読み直しで消える（送った直後の最大30秒は残る）

## 2026-09-27 自動化の度合いの表・測る仕組みの穴（竹内「テスト繰り返して質上げていく…そうすれば完全自動化できるから」「『提案と違う』と記録して学習にも反映」）
- **表**: `npx tsx --env-file=.env.local scripts/automation-readiness.ts [--weeks=4] [--examples=3] [--json=out.json]`（読むだけ・YUMA 除く）。中身は純関数 `app/lib/automation-readiness.ts`・判断の後の行動 `app/lib/brain-outcome.ts`・手直しの量と型 `app/lib/edit-diff.ts`
  - ①週ごと ②AIX の種類ごと（予想一致・手直しなし・量・型）③下書き（段階・③b ブレインが読んだ発言の意図 digest.intent）④ブレインの判断の後の行動（場面ごと）⑤届いた所 ⑥次に直す候補（手直し＋手打ちの件数順）・過去の outcome と推定の食い違い・記録の穴の残り
  - 「届いた」＝手直しなし 80% 以上かつ 10件以上。手直し＝1文字でも違う（絵文字含む）
- **記録の穴と直し**:
  - aix_usage_logs.suggested_action は suggest-next-action（P8）の予想でブレインの予想ではなかった（94件中ブレインと同じは1件）→ log-aix-usage が brain_decision_logs の押す前の一番新しい判断（48h）から書く（AIX なしは "none"）。画面は送らない。表は 2026-09-28 0時より前を推定（`READINESS_PREDICTION_RECORDED_FROM` で変更可）
  - brain_decision_logs.outcome は画面が「空の一番新しい判断」にだけ書く→連投で次の判断が来た判断・何もしない判断が空（4割）・aix_followed は種類を見ない → cron/brain-aix-eval が `OUTCOME_RESOLVED_FROM`（2026-09-28 0時 JST）以降の判断に事実から書く: aix_followed（提案どおり）/aix_different（提案と違う・押した種類は actual_aix_type）/draft_followed/draft_modified/draft_rewritten/manual/reply_unknown/superseded/no_action。画面の即時の値も種類を比べる（immediateAixOutcome）。過去の行は書き換えない（表で推定: aix_followed→実は別の AIX 72件など）
  - outcome を読む学習の経路は app には無い（brain-aix-feedback は matched/actual_aix_type で既に種類を見る・learn-action-patterns は P8 の予想）。scripts/customer-sim.ts:195 は種類を見ずに aix_followed を書く（別の担当の持ち物・cron が上書き）
  - aix_usage_logs.generated_text は送った文（名前と違う）。生成文は ai_reply_examples(aix_action).ai_draft。その sent_reply は分割送信のまとめで別の送信がつながる事がある → 表は messages の AIX の文から送った文を取る。見積書送るのカバーレターは 123件中59件送られていない（生成文を使わず）
- **今の数字（8/31〜9/27・YUMA 除く）**: AIX 手直しなし 12〜24%/週・予想一致（推定）32→66→62%・下書きそのまま 17〜31%・手打ち 53〜67%。届いた所なし。AIX で高いのは申込へ 70%・見積書送る 41%。候補の上位: 下書き（意図なし・判断なし）・物件オススメ（9%・消した/言い換え）・物件ピックアップ（9%）・物件確認した（12%）
- **お客様役の点数**: `app/lib/customer-sim-score.ts`（scoreSimRun→formatSimScore）。全31往復: 自動で届いた 24%・手直しなし 75%・止まった 材料10/判断が来ない3。customer-sim.ts への組み込みは担当に（jsonl を読んで最後に出すだけ）
- テスト: edit-diff 10・brain-outcome（readiness 含む）14・customer-sim-score 5（実物）

## 2026-09-27 重い順から治す（竹内「重い順から治す」「申込以降のステータス審査中は審査中としておく」・YUMA の徹底テストの続き）
- **① 語のルール（信号5.5・8）がブレインの「AIX なし」を上書き（穴:G5）**: `app/lib/brain-keyword-rules.ts`。ブレインの aix がはっきり null・空・"なし"（isExplicitNoAix）の時は detectSignalBasedAixFallback の信号5.5・8を当てない（opts.skipKeywordRules・語でない信号は変えていない）。語尾・絵文字・助詞で始まる断片・定型の敬語・フォームの断片（isMeaninglessRuleKeyword）はブレインが読まない＋learn-trigger-rules は作らない・**次の実行の掃除で消える**（keyword_rule 1,705件中 426件・ブレインが読む物 249件: 語尾・助詞298／フォーム77／敬語31／助詞で始まる9／絵文字11。一覧は `scripts/audit-brain-keyword-rules.ts --list`）
  - 本番（9/5〜・YUMA 除く）: 語のルール由来らしい上書き34件 → スタッフが同じ AIX 1（3890f691「引き続き」→オススメ）・AIX なし30・別3。意味の無い語だけで当たっていたのは11件、残り23件は中身のある語（引き続き・初期費用・ご連絡・探して）で①が止める
  - 残し: 語のルールの表全体は URL の断片（suumo・http）・物件名の断片（エステム・フィレンツェ）・同じ語が7種の action に割れる（初期費用）等でほぼ使えない。止めるか（信号5.5・8を外す）は竹内さんの判断待ち。conversation_direction.suggested_aix_button の再実行（brain-core 4660 付近・ブレインの AIX がガードで消えた時）は今回触っていない
- **② 「審査落ちた」に物件確認した（穴:G3）**: `app/lib/screening-failed-switch.ts`。自分の審査落ちの報告で、特定のお部屋・空き・別の保証会社/再審査/代理契約・質問（？）が無ければ LLM の 物件確認した/確認します → 物件ピックアップ（decision_source='correction:screening_failed_switch'）。本番の線は `scripts/audit-screening-failed-switch.ts`（切り替える形3件の次: ピックアップ1・なし2＝どちらもピックアップの宣言・物件確認した0）。前置きは不変
- **③ 審査中の部屋**: リアプロの資料「現況/入居時期 空室 / 相談 / 審査中」の3つ目を捨てていた（113行中 審査中4・商談中9・全部 pass/hold・送付11）。`app/lib/listing-deal-status.ts` で terms.evidence.moveIn（9/25 以降の行に全部ある）から資料の文字のまま読み、売上サポのカードの状態「空室・審査中」・pass の行の1行「資料の現況: 審査中（…番手になる）」、ブレインには送ったピックアップの審査中のお部屋だけを毎回変わる並び（今の状況の後ろ）に一段。除外はしない。`scripts/audit-pickup-deal-status.ts`
  - 未決（竹内さんに）: 「商談中」を審査中と同じに扱うか（今はカードに文字だけ・ブレインへは渡さない）。物件確認したのピッカーに「審査中（番手）」の選択肢を足すか（aix/action の物件確認したの文＝別の担当）。ピックアップの判定（pass/hold）で審査中を下げるか
- テスト: brain-keyword-rules 14・screening-failed-switch 13・listing-deal-status 10（実物）。関係: pickup-card-view 90・property-check-task 21・aix-button-view 37・brain-aix-feedback 38。tsc 通過。設計知見3件（穴:G5・穴:G3×2）

## 2026-09-27 AIX の文と資料の事実（竹内「重い順から治す」・YUMA の徹底テストの高3・中3）
- 純関数 `app/lib/aix-material-facts.ts`（テスト `app/lib/__tests__/aix-material-facts.test.ts` 48件・実物の文）。監査 `scripts/audit-aix-material-facts.ts`（地域・即入居・物件確認した）／`scripts/audit-sent-match-display.ts`（照合の辞書・表示）
- **1. ピックアップの地域**: pickup_ids の行の区（location.ward → pdf_text の所在地）を生成に渡す（buildPickupWardNote）・文の区が送る物件の区を1つも含まない時は注意（findPickupAreaConflict・書き換えない）。監査: 判定できた5通中 注意は YUMA の3通（実のお客様は区の記録が 9/25 以降のみ）
- **2. 即入居**: 物件オススメも handoff の行 ID を渡す（page.tsx・AixModal は資料がセットのままの時だけ）→ 資料の入居時期（「現況/入居時期 空室 / 相談」「※入居可能日未定」）を渡す・即入居と読むのは「即入・即時・即日」だけ・合わない時は注意。MOVE_IN_TIMING_RULE ①も「入居時期欄に即入」に。写った経路: 会話を合わせるの確認結果の説明「空室あり・入居可能」→入居時期は無いと明記・履歴のこちらの即入居に PAST_MOVE_IN_CLAIM_NOTE・物件確認したの根拠なしの即入居は注意。監査: オススメ実送信で資料の入居時期が分かる55通中 注意4通（資料が「空室 / 相談」なのにスタッフも即入居のまま送った通）
- **3. 物件確認した（募集中）の反転**: sent_property_count は 1〜5 以外を捨てる（丸めない）・findCheckStatusContradiction（名指し・募集中の有無・他N件の数・申込ありの名指し）→ API が send_hold、AixModal は生成したままの文の1回目の送信を止めて理由を出す（2回目・直せば送る）。監査: 状態の記録のある実送信64通で止まるのは2通（9/21 より前の全体の申込状況＝今は anyAppliedFlag で外れる）・YUMA 04:40 は止まる。conditions_snapshot に property_names
- **4. 送付の件数**: log-aix-usage に properties_sent_count / properties_sent_names → sent_facts.detail.propertyCount（旧 1通＝1件）。過去の行は直していない
- **5. 照合**: knownPropertyNames を新しい順300行（会話 ID＋物件顧客 ID）＋直近14日のピックアップ＋「🌟建物 0205」。matchKnownProperty に建物の末尾の番号の関所（ドミール桜川III↔II が 1.00 だった）。14日の vision 486行: 照合 98→156行
- **6. 表示**: customer-state の display・building は元の文字（0205・Ⅱ）・鍵はそのまま。14日で変わる表示 68/789種類（全部 Ⅱ・先頭0・全角）
- 確かめ: tsc 0・関係テスト（customer-state 47・pickup-send-facts 26・property-name-match 13・sent-facts 13・action-ledger 35・pickup-aix-handoff 41）・next build は一時複製で webpack の compile 成功（型検査は既存の app/api/aix/settings の AIX_DEFAULTS で落ちる＝7/11 からの既存・webpack だけ）。DeepSeek での本文の生成確認と YUMA での実送信の確認は未（YUMA は別のワークフローが使用中）

## 2026-09-27 AIX の後の一言（テンプレの「✨ AIで最適化」＝ generate-reply のテンプレ最適化・🟣 AIX モード）の入口を直した
- 竹内「AIXのあとのひとことは…この会話にあった文を生成…実際のスタッフが送った文のように質を上げる／YUMA でテスト繰り返す」。実際に使われているのは経路 A（436件/90日）で、経路 B（/api/aix-template-generate）は21件
- 純関数 `app/lib/template-optimize-context.ts`（テスト `app/lib/__tests__/template-optimize-context.test.ts` 23件・実物の文）・DB 取得 `app/lib/template-optimize-examples-server.ts`
- **入口（generate-reply/route.ts・🟣 のみ。🟠 は今まで通り）**:
  - 「お客様のメッセージ」の枠: 最後のお客様の発言の後にこちらが送っていれば「新着なし・AIX の続きの1通」（旧: 答え終わった発言を入れ「かしこまりました／とんでもございません」から書き出した 14件）
  - 学習ルール adaptation_improvement_rules を入れない（食い違い・お待たせを推す・件数の水増し）→ 同じテンプレのスタッフの実送信（60日・同じピッカー優先・3通・他のお客様の名前/物件名/金額/駅/日付/時刻/区/年は伏せる）を「形の手本」に。伏せた物件名が出たら `template-optimize:example-leak` を記録（書き換えない）
  - 返信の手本 RAG（fetchExamples）を 🟣 では取らない（再生で手本の「505号室」がタクヤさんの見積書の一言に混ざった）。動的ブロックなのでキャッシュは変わらない
  - 「申込フォーム誘導フレーズの強制置換」を 🟣 から外し、テンプレ原文の締め・申込②の文はそのまま使う（テンプレに無い申込 CTA を足した 68件）
  - 新着1件の時だけテンプレ原文から比べる言い方を外す（applyPickerToTemplate・実送信82件の過半数は物件名から）＋ピッカー（TemplateModal→aixPickerMode）を渡す
  - 資料の先頭の物件名（🌟の行・【〇〇号室】・🌟が1行の時だけ）を「1文字も変えずに」渡す（extractAixPropertyName）
  - 築年数・テンプレに書かれた他のお客様の金額・実名の置き換えの指示を足す
- **出口（🟣）**: お待たせの挨拶行の語の差し替え（replaceWaitedOpening・AIX と同じ）・全体を「」で包んだ時だけ外す・「査收」→「査収」
- **DeepSeek**: テンプレ最適化も 9/19 から reply_generate の名札で DeepSeek に回っていた → 会話 ID 等のヘッダと replyMasker を付けた
- **再生**: `scripts/audit-template-optimize-replay.ts`（会話 ID を渡さない＝何も書かない・手元の LLM_TEST_MODE=deepseek-all）。15件: 直す前は返事の出だし・テンプレ外れが 8/15 → 直した後は 0〜2/15（うえっち＝お客様の新しい発言がある場面で1回返事になった）。新着1件の比べる言い方 0。タクヤの号室の取り違え 3/8 → 物件名の注記後 0/3
- **残し**: 締め（ご査収／内覧／申込）はどの軸でも決まらないので決めない。❤︎【初期費用】訴求・🐈‍⬛【新着】・大野 のテンプレに他のお客様の実名・金額が書かれている（templates の直しは竹内さんに確認）。「既に送った言い回し」の枠に同じ建物の別の号室が入る経路は残っている。ナレッジ（約1万字）は 🟣 でも入れたまま

### 2026-09-27 AIX の後の一言の続き: 検証の指摘を直し・お客様役に実際のスタッフの送り方を組み込み・YUMA で回した
- **組み込み**: `staffpat-integration.diff` を scripts/customer-sim.ts・app/lib/customer-sim-material.ts に当てた（画面に出ている AIX を押す・実送信の率で 返信→AIX／AIX を2つ／AIX の後の一言）。一言は makeFollowup（TemplateModal と同じ body）に **aixPickerMode**（画面の lastPickerModeByConvRef と同じ check_pattern ?? app_sub_mode ?? send_mode／オススメは pickup_type）も渡すようにした
- **見つけて直した（重い順）**
  1. **線のある会話で 🟣 が 🟠 に落ちていた**（静かに壊れる）: DeepSeek に渡してよい線（審査落ちで戻した時刻）がある会話では、生成のたびに aixSourceMessage を空にしていた → 見積書の一言が「MY江之子島…の御見積書も作成しお送りさせて頂きます」（返事＋新しい約束・約束のカレンダーまで作られた）。→ `aixSourceSurvivesCut`（切った後の履歴に同じ送信がある時だけ残す・無ければ今まで通り消す）。本番で当たったのは線のある8会話のうち3会話・5回。直した後の YUMA の見積書の一言はテンプレどおり 2/2
  2. **崩れた締め**（「お気に召されたお部屋ご都合よろしい」・再生 6〜8/15・本番の文0）: 入口でテンプレ原文だけ多数派の形「お気に召されましたらご都合よろしい」にして見せる（`fixTemplateClosing`・9/1〜の実送信 崩れ11／お気に召されましたら31）。出口は書き換えない。根本はテンプレの UPDATE（竹内さんの確認待ち・1件特にオススメ／【複数】見積書／[B5編集]百舌館 の3つ）
  3. **事実が抜けて短くなる**（5/15）: 「長さ厳守（テンプレが短ければ同じ短さ）」をやめ、段落の数はテンプレに合わせ、物件の良さの所に資料の事実を値のまま削らず入れる（資料に無い事実は足さない）→ 抜け 0。資料・会話・テンプレに無い数字・設備の語は 15件とも 0
  4. 🟣 に入っていた「【⭐実例なし】PHASE_GUIDE を型に」と末尾「このメッセージへの返信を1つ」を外した（🟣 の時は「AIX の続きの1通」）
  5. 手本の伏せ字: ひらがなの呼び名（、あいりさん・和室もなくかぁなさん）を取りこぼし DeepSeek に届いていた／「お客様」「管理会社様」を壊していた → `maskCallNames`（区切りから さん/様 まで・定型の敬称は除く）＋ property_customers の登録名も候補に。実送信 309通で伏せ残しは定型の敬称だけ
  6. 出口（お待たせの差し替え・「」外し・査收）は 🟣 だけに限った（🟠 は実送信で誤削除0を確かめていない）。※ヘッダと replyMasker は 🟠 にも掛かる（DeepSeek に回る時の名前の読み替え＝個人情報の保護・戻し切れない時は下書きを使わない fail-closed）
  7. 再生で今の会話の過去送信が手本に入る → `_replayExcludeConversationId`（開発サーバだけ）
- **再生（15件・DeepSeek・after15）**: 返事の出だし 0／お待たせ 0／新着1件の比べる言い方 0／崩れた締め 0（本番の文: 返事2・比較2・お待たせ2）。目で読んで、みく・ゆーた・慶次・未桜の事実が戻った。残り: ❤︎【初期費用】訴求はテンプレの骨格が物件の紹介でない（スタッフは全部書き直し）＝テンプレの直しが要る
- **YUMA の一言の監査** `scripts/audit-followup-yuma.ts`（YUMA の実際の AIX を材料に makeFollowup で作る・送らない）: 見積書・新着1件・継続ピックアップ ×2回 すべて形どおり（号室の前の空白が1回落ちた）。本文は全部 deepseek-v4-pro
- **お客様役の流れでは一言の番まで届きにくい**: YUMA のピックアップは元の資料の画像（trim）がある物が全部送り済み（未送信10件は trim なし）→ どの筋書きも最初の「物件を送る AIX」で止まる。trim は Windows の画面でしか作れない。材料の見積書・待ち合わせ場所が エステムコート大阪WEST 固定なので、お客様役が別の物件・江之子島駅と言うと食い違いが残り、ブレインが訂正を選び続ける（テスト道具の穴・既報）
- **申込以降**: 🟣 の新しい入口は post-apply でも掛かる（申込へ押下で申込以降扱い＝本文は Claude）。外すと申込フォーマットの文を消す旧の強制置換に戻るので、掛けたままにしている（申込以降の実例の監査は未）
- 片付け: 約束のカレンダー3件（YUMA・テスト中の送信から）を消した。一時的に未送信に戻した YUMA のピックアップ4件は元に戻した
- **訂正・注意（記録の段）**: 最初の節の「🟠 は今まで通り」は不正確。名前の読み替え（replyMasker）とヘッダは 🟠 にも掛かる（出口の3つは 🟣 だけ）。最初の節の「8/15 → 0〜2/15」は会話IDなしの再生との比較で甘い。本番の文と比べると返事の出だし・テンプレ外れは 3〜4/15。以後は **本番の文・直した後・スタッフの文の3つを並べ、事実の保持（築年・日付・家賃・段落の数）も数える**（設計知見「テンプレの一言の質を上げる時は、外した指示が暗に直していた物…」）
- **竹内さんの確認待ち**: templates の UPDATE（崩れた締めの3つ・❤︎【初期費用】訴求の実名「タクヤさん」と金額「98,500円」・🐈‍⬛【新着】・大野【新着】見積書同封の実名）／申込以降に 🟣 の新しい入口を掛けたままにするか（申込以降の実例 12件の再生は未）

## 2026-09-27 お客様の「家賃を上げて」「7畳以上」を登録の条件に正しく入れる（条件の自動反映の決定論の関所）
竹内（野口さん 95019eb8「もう少し家賃あげて、他の部屋もいただけたら、ありがたいです!」）「AIX モードだと家賃を上げて物件検索する形になっているか。家賃10万までなので12万円まで上げる」／（未桜さん 22b2511e「大国町エリアで1Kでできたら7畳以上の部屋で探してます」）「一時調整じゃなくて、そもそもの条件を修正する」
- **実物で起きていた事（野口さん）**: 11:06:51 P4（line-webhook の条件抽出・Haiku）がスタッフの直前の文「家賃78,000円・管理費10,000円（合計88,000円）」を拾い rent_min=88000（バナー「ブレイン自動更新: 家賃下限: 88000」）。さらに登録の上限は 10:44 の検索時点で 12万（search_audits の写し）だったのに、履歴の無い経路（11:07 のブレインの条件の橋 bg-async か条件ブレイン runConditionBrain＝どちらも履歴を残していなかった）が **10万に下げていた**（竹内さんが見た「10万」はこの下げた後の値）。11:07:23 に積まれた AIX の検索（source=aix・上書きなし＝登録の条件を読む）は 8.8万〜10万＝**上限は上がらず狭まっていた**。11:29 に竹内さんが手で 8万〜12.5万に直した
- **直し（純関数 app/lib/rent-raise.ts）**: `detectRentRaiseRequest`（家賃・予算の語＋上げて/上げても/上がってもいい/高くてもいい/12万でも大丈夫。断る・心配・「上がりますか」の質問・交渉・初期費用は外す）→ `computeRaisedRentMax`（既定 +2万・「1万上げて」＝差分・「11万まで」＝その金額・上がらない金額は変えない）・`statesRentMin`（下限は「8万以上」「8万〜」「下限」を言った時だけ）・`floorAreaMinFromJo`（洋室 N帖以上 → floor(N×1.62)+8 ㎡・**1R/1K の時だけ**・㎡ を言った時は ㎡）→ `applyConditionGuards(text, current, extracted, mode)`
  - **P4（webhook・ブレインより先）＝ mode "p4"**: 相対の上げはここだけで行う。語の一覧に当たらない「もう少し家賃あげて」「7畳以上」も決定論で拾い、Haiku の分類が not_condition でも・抽出が失敗しても進む。floor_area_min を抽出の列に追加（バナー「広さ(㎡以上)」）
  - **フォームの読み取り（autoParseFormat・漢字の「家賃を上げて」はこちらに来る）**: カジュアル更新は mode "p4"・正式フォームは帖→㎡ だけ。**カジュアル更新も property_condition_history に残す**（旧は残していなかった＝未桜さんの 9/27 の言い直しが履歴に無い）
  - **ブレインの条件の橋（generate-draft-bg-async）・条件ブレイン（property-brain-core）＝ mode "follow"**: 相対の上げの番は家賃に触らない（二重に上げない・下げない）。下限は言った時だけ。条件ブレインの更新も履歴に残す。履歴の列に floor_area_min・通勤・preferences・ng_points を追加（condition-history.ts）
- **置き場所の判断**: search_override（その回だけ）でなく登録の条件を直す＝①お客様の希望そのものの変更（以後の自動便・点検の物差しも同じ値であるべき）②拡張は search_override を web_brain の回にしか重ねない（AIX の回は登録の条件を読む）③竹内さん自身が登録の条件を手で上げていた。P4 は 11:06:51・AIX の検索を積んだのは 11:07:23＝積む前に登録の条件が直る（拡張は走る時に読み直す v2.5.30/31）
- **拡張の穴（同じ日・v2.5.36）**: 保存した一時調整が登録の条件の上に毎回戻り、自動の一括でも戻っていた（未桜さん: 登録 大国町・〜9万 → 入れた値 九条・大正・〜8万＝search_audits 35）。一時調整は保存した時の登録の条件と同じ時だけ戻す（dept_search_tool.md）
- テスト: `app/lib/__tests__/rent-raise.test.ts`（62・本番のお客様の実物21通の「家賃・予算×上げ/高くても」全部と帖の実物）・condition-format/scoring-learning/search-condition-drift/search-override-judge ほか通過・tsc 0
- **監査（scripts/audit-rent-raise-restate.ts）**: ①家賃を上げて の実物 4会話: 野口さん（新: 12万→14万）・2a86fda2「上限を11万まで上げても」（10万→11万）・c000080f「9万までに上限上げ」（既に9万＝変えない）・H0N0KA d8691e41「もう少し家賃上げて良いので」（登録 9.5万→11.5万。**ただしスタッフは実際に検索していた 7万から +1万の 8万に直した**＝登録の上限が古い 2LDK の時の値だった。登録の上限が実際の検索より高い時の基準は未決）②「N帖/畳以上」11通: 1R/1K で換算するのは 未桜さん（25→19㎡）・m◡̈⃝︎e（→17㎡）。1LDK/2LDK の はるかさん（35㎡）・はぎさちさん（45㎡）・物件の感想の 紗季さん「5帖の部屋にエアコンない」は変えない（最初の版はこれを壊していた→1R/1K に限った）③ブレインの cond ありの番 162 のうち 30分以内に登録の条件が変わった痕跡（履歴・自動反映のバナー）は 40（25%）。痕跡の無い 122 を目で読むと、検索に効く本当の言い直しは約15（ゆーた「花隈周辺だと8畳ぐらい…15万以内」・𝑛𝑎「家賃10前後/1ldk〜/築年浅」・ゆうこ「御堂筋線でも可能」・まりあ「敷礼はかからない」「ペット可じゃなくても」・YUYA「家賃約5万」「5.3万位まででも」・みなみ「家賃を15万円までにした場合の物件も」・H0N0KA「東三国だと」・ℳ「御堂筋線で1本」等）、残りはブレインの cond の札の付け過ぎ（「お願いします」・物件URL・内覧の質問）。**注意: 橋と条件ブレインは今まで履歴を残さなかったので、痕跡なし＝入っていない、とは限らない**（今日から残る）④検索が登録の条件と違う駅・低い家賃で入った回 2/13（#22 は v2.5.30 で直した古い条件・#35 は一時調整＝v2.5.36）
- **まだの事**: 「5.3万位まででも」のような家賃の語の無い金額・「15万円までにした場合も」は拾わない（Haiku の抽出任せ）。「もう少し安く」の相対の下げは決まりが無い。H0N0KA 型（登録の上限が実際の検索より高い）の基準
- **竹内さんに決めてほしい事（DB は直していない）**: 野口さん 今 8万〜12.5万（竹内さんが 11:29 に手で）。お客様は下限を言っていない → 下限は空に戻す案。上限は 12.5万のままか、新しい決まり（言い直しの前の登録 12万 +2万＝14万）か。バナーの「家賃下限: 88000」の行を消す。未桜さん floor_area_min 25→19（7帖の 1K 換算）・rent_max 9万と other_requests「共益費込みで8万未満」が食い違い

## 2026-09-27（続き）上げ幅を家賃の帯で・「今回だけ」か「切り替え」かをブレインが判断（condition_change_scope）
竹内「家賃が高いほど率を上げる。7万 → 8万台／10万 → 11.5万／15万 → 18万」「一時調整か、そもそもの条件の切り替えかの判断をブレインが行えれば理想」「この決まりはまた詳細を学習していったらいける」
- **未桜さん（property_customers 45e5a835・会話 22b2511e）直した**: rent_max 90000→80000（「共益費込み8万円以内」。拡張はリアプロ include_common_fee・ITANDI totalRentCheck を毎回入れ、判定も家賃＋管理費で比べる＝rent_max がそのまま管理費込み。別の印は要らない）・floor_area_min 25→19（7帖の1K）。履歴2行（source_message_id「manual:2026-09-27 竹内さん指示…」）。rent_min 65000・other_requests はそのまま。野口さんは触っていない（竹内さん「今回だけ上限 12.5万」）
- **上げ幅（rent-raise.ts RENT_RAISE_RULE・1か所の表）**: 上げた後 = 5千円単位に丸め( 今 + max(1万, 今×率) )・率 10万以下15%→15万で20%（間はまっすぐ）・15万以上20%。5万→6万・7万→8万・8万→9万・9万→10.5万・10万→11.5万・12万→14万・13万→15.5万・15万→18万・20万→24万・30万→36万。学習: scripts/audit-rent-raise-bands.ts（条件の履歴の実際の上げ幅と並べる・6/1〜 11件: 7〜10万帯は実際 11%／決まり 14%・15万〜は一致）
- **置き場所の判断（condition-change-scope.ts resolveConditionChangeScope）**: ①文の「今回だけ」の語（今回だけ・ついでに・参考に見たい・比較で・〜にした場合の物件も）→ temporary ②文の「切り替え」の語（条件変更・やっぱり・〜じゃなくて・〜で探してます・今後は）→ permanent ③ブレインの新しい欄 condition_change_scope（permanent | temporary | none）④既定 permanent。none＝条件の話でない（送った物件・物件の質問・見積依頼）
- **経路**: P4・フォームの読み取り（ブレインより先）は ① だけ見て、今回だけなら登録の条件を書かない／ブレインの後（brain-core runBrainAndNotify）: temporary → P4 がこの発言で書いた検索に効く列を戻し（planScopeRevert・間に人が直した列は戻さない・履歴 scope:temporary）、発言の条件を SearchOverride（condition-scope-override.ts・メモの決定論＋家賃を上げて の帯＋帖→㎡・お客様が送った物件の文からは作らない）にして AIX の検索に載せる（拡張 v2.5.37）／ブレインの条件の橋・条件ブレインは permanent の時だけ登録の条件を書く
- **前置き**: STATIC_BRAIN_SYSTEM の condition_change_type の後ろに condition_change_scope の1項目（約170字）＝全会話共通の1時間の蓄えが1回作り直し。FRESH_LAYER_OUTPUT_RULES（毎回の部分）にも項目名
- **本番の実物での判断（scripts/tmp の監査・DeepSeek をブレインの代わりに・198通）**: permanent 80・temporary 13・none 105。none はブレインの cond の札の付け過ぎ（お願いします・物件URL・内見の質問・見積依頼）でほぼ正しい＝今までこれで橋・条件ブレインが登録の条件を書きに行っていた。temporary 13 のうち正しい: みなみ「15万円までにした場合の物件も」・ざきを「谷町6丁目…も追加した場合」・「何個か比べたくて」等。怪しい: 「ライオンズマンション日本橋とか空いてますか」（物件の質問＝none が正）・ゆーた「花隈周辺だと8畳…15万以内」（切り替えとも読める）。文の語の誤り（Gen「参考に致します」）は直した
- **YUMA で本物のブレイン（Claude・時刻の印なしで DeepSeek に回らず）**: 未桜さんの文 permanent・野口さんの文 temporary（竹内さん「今回だけ 12.5万」と同じ向き）・「15万までにした場合」temporary・「ついでに難波」temporary・「条件変更したくて…11万…心斎橋」permanent。入れた発言は消した
- テスト: app/lib/__tests__/condition-change-scope.test.ts（33・実物の文）・rent-raise.test.ts（68・例の3点）・search-override-judge（58）ほか・tsc 0
- **まだの事**: none の時に P4 が先に書いた分は戻さない（P4 は自分の分類器で条件の文と決めた物だけ書く）。temporary の上書きは AIX の検索に載せるだけで、スタッフの画面の帯には出していない（ログ condition-scope:temporary）

## 2026-09-29 お客様の設備の質問は資料の設備欄で答える・コンロは言い切らない（竹内「この場合はガスコンロ付きかどうか画像分析をおこなう。設備ついていれば設備や間取りにもあるから」・林田尚貴さん事例）
- 実物: 林田さん 9/28 18:07「ガスコンロはついてないのですか？」の直前の🌟は **メゾン本庄東 203**（DB の送った記録。依頼文の「大阪難波Noah 802」は林田さんの会話・売上サポに無い）。設備欄「給湯器・ガスコンロ」＋間取り図にコンロの記号があるのに、写真は流しだけ→実送信「入居後にガスコンロを設置いただく形」。MSR天満東 506 は設備欄が空・写真に2口→「2口のガスコンロが備わったお部屋」（室内イメージ添付）
- 写真の読み（DeepSeek）は両向きに読み違えた（MSR「なし」4/4・メゾン拡大で「ガス2口」3/3）→ **有無の判断に使わない**。画像は設備欄の文字を写すだけ
- 入れた物: `app/lib/equipment-question.ts`（検出・対象の物件・有無・答え方・材料の文）／`equipment-answer-server.ts`（文字層 → 無ければ送った画像から設備欄を写す・property_sheet_facts に sheet_type=equipment_text で保存）／`listing-equipment.readEquipmentItemsFromText`／generate-reply（tpo の末尾）とブレイン（customerStateBlockText）に同じ文【🔧 お客様が聞いた設備】
- 決まり: 設備欄に有る→本文で「〇〇が備わったお部屋となります」／コンロ・記載なし・反対・食い違い→有無を断言せず「確認させて頂きます」→ AIX【物件確認した】（室内写真を確認した／管理会社に確認した：設備）
- 監査 `scripts/audit-equipment-question.ts`（365日・広い候補256通・当たり21通・誤当たり0）・テスト `equipment-question.test.ts` 62件
- 次: ①ブレインが confirm の時に AIX（室内写真を確認した／mgmt_equipment・after_confirm）を決定論でセットするか（今は材料だけ）②出口で「付いています／ございません」の断言を見張るか（誤削除0の線を実送信で引いてから）③2〜3日後に generate-reply の [equipment-answer] ログで発火と下書きを読む
- **9/29 反証で直した**: ①設備欄の「エアコンなし」「オートロック無し」「追焚なし」を ok（有る）と読み、本文で答えてよい材料になっていた → `readEquipmentItemsFromText` と文字層用の `downgradeNegatedItems` で、ok の語のすぐ後ろの なし／無（無料除く）／不可 → ng、残置 → unlisted（下げるだけ・採点は変えない。文字層 1,204行で下げた33行を目で読んで全部安全側）②送っていない建物名（ad469d13「プレジオグループ…WiFi」）・直前の送付の後のお客様の画像 → 直前の物件に倒さず材料なし（`mentionsUnknownBuilding`・`customerImageAts`。当たり21通で変わったのは ad469d13 だけ）③号室が無い時の売上サポの資料は建物単位の設備だけ・60日以内（`pickupMaterialUsable`）。監査は対象の物件も並べる。テスト 80件

## 2026-09-29（追記）Jev の影の運用 — 本番に鍵が入った日の確認と、3つ目の影「お客様の発言の分類」

竹内さん「質を落とさずにできる所（決まった選択肢・正解の記録がある・今の判定が言葉の一覧）から。最初は影→正答率を測って上回った物だけ切り替え」
- **本番の鍵**: Vercel production に `TYPESAFE_API_KEY` は入っている（`vercel env ls` で名前だけ確認・値は見ない）。READY（9/29 13:12 JST）後 70 分の実測: jev_shadow_logs 0 行・llm_usage_logs `jev:*` 0 行。**理由は機会が無かっただけ**（ピッカー付きボタンの判断は申込以降の 1 件だけ・お客様の画像 0 件）。既存の影が動くかは次のピッカー付きボタンで分かる
- **前提の訂正**: 「DeepSeek の action=classify 週345回」は全部 `env=local:deepseek-all`（9/26-27 のお客様役テスト）。本番の分類は **Haiku の classifyConditionMessage**（4択・7日で120回・中央値660ms）
- **足した影（分類）**: `app/lib/condition-classify-jev.ts`（純関数・4択の choice・state は Haiku と同じ材料＋うちのフォーマットの説明）＋ `condition-classify-shadow-server.ts`（仮名化 createMasker・申込以降は渡さない・waitUntil・fail-open）。呼び出しは `line-webhook-text.ts` の autoParseFormat（決定論で確定した回も `brain_source='deterministic'`＝硬い正解）と P4 の 2 か所に 1 行ずつ。記録は `jev_shadow_logs.kind='classify_condition'`（列 `brain_prob`・`brain_source` 追加・migrate-schema 同時・DB 反映済み）。aix-jev の影の行にも `kind`（aix_picker／aix_full）を付けた
- **正答率の測り方** `scripts/audit-jev-shadow.ts`（読むだけ）: ①ピッカー＝aix_usage_logs の実際の押下（同じボタン・3日以内の最初）②送った物件＝スタッフの返しの語（audit-own-property-image と同じ）③分類＝決定論の回は硬い正解・Haiku の回は一致率＋入口（通す／落とす）の一致率・食い違いは仮名化した本文を出して目で読む
- 手元で Jev を直接呼ぶ評価（`scripts/eval-jev-aix.ts`）は .env.local に鍵が無いので未実行。竹内さんが `.env.local` に `TYPESAFE_API_KEY=...` を入れた後 `npx tsx --env-file=.env.local scripts/eval-jev-aix.ts --days=365 --per-type=40`
- テスト: condition-classify-jev 26／aix-jev 53／own-property-jev 19／pii-pseudonym 90／pii-mask-brain 7・tsc 通過。設計知見 1 件。コミットは親

## 2026-09-29 Claude の前置き（最終チェック4段・お客様の要約・次の一手）を営業時間中に温める（竹内「クロードの部分、キャッシュを営業時間中温めるのはどうかな」→「それで進めて大丈夫。設計知見と協力して」）
- **命中しない原因（本番7日の llm_usage_logs・実物の鍵で）**: ①最終チェック（generate-reply の中）は前置きが user の content blocks で system が無く、sys_key が null＝鍵の種類も「最後の本物」も追えなかった。鍵は1種類ずつ（DB ルール更新で3回替わっただけ）で、書き直し（rule_check 27.5k×29回・書き直し 26k×24回・context 10k×30回）は**営業時間中でも1時間以上空く**のが原因 ②お客様の要約は鍵1種類・194回中168回命中。24% は前置き 1.9k／入力 6.7k の構造 ③次の一手は鍵が**毎日 18:00 JST に替わる**（aix_flow_guide の日次書き直しが固定ブロックの末尾）
- **直し（文面は1文字も変えない・並びと切れ目だけ）**: 最終チェックは cache_control 付きの先頭ブロックを system に（`final-check.ts splitPromptForRequest / buildFinalCheckRequestBody`）。要約は全お客様共通の next_action 改善ルールを user → system[1]（`customer-summary-prompt.ts`・前置き 1.9k→3.3k）。次の一手は system[0]=絶対ルール＋発動条件（aix_logic は key 順）・system[1]=フロー運用ガイド（`suggest-next-action-prompt.ts`）。route と温めは同じ関数で前置きを作る（`*-prompt-server.ts`）。TTL は3つとも既に 1h
- **温め**: `app/lib/prefix-warm.ts`（純関数・判断は brain-warm の decideBrainWarm をそのまま）＋`prefix-warm-server.ts`。brain-sweep の対象0件の分岐で6対象（final_check_warm_rule_check / anomaly_scan / context_check / revision・customer_summary_warm・suggest_next_action_warm）を並列に、最後の本物（action＋sys_key_full 一致）／温めから 50〜58 分・JST 9〜22・1対象 1日20回。claim は llm_warm_prefixes（hash=`warm:<名札>:<鍵>`・keep-warm の候補から `warm:%` を除外）。cold / no_cache は 6h retire。止める: `PREFIX_WARM=off`・時間帯 `PREFIX_WARM_HOURS_JST`
- **手元の実測（9/29・鍵は本番と同じ）**: 1回目 cold（rule_check 27,491・anomaly 4,308・context 9,982・revision 25,884・summary 3,292・next 6,382 を書く＝合計 ≈$0.31＝デプロイ後の1回の作り直しと同額）→ 2回目は6つとも hit。max_tokens 1＋構造化出力（json_schema）でも API は受ける
- **費用の見込み**: 温め1巡 ≈$0.016（6つ）・最大 13巡/日 → 週 ≤$1.4。今の書き直しは週 ≈$8（rule 1.6・anomaly 0.2・context 1.8・revision 3.7・summary 0.5・next 0.3）。営業時間内の書き直しが消えれば週 ≈$4 減（夜・朝一・DB 更新の分は残る）
- **確かめ方**: `npx tsx --env-file=.env.local scripts/audit-llm-unnamed.ts --days=7` の ⑦（本物×温めの 鍵の種類数・書き直し・hit/cold）と ⑧（日別×鍵。次の一手が毎日替わらなくなったか）。翌日以降: 本物の writes が営業時間中に減る・`*_warm` は hit が大半で cold が2回続かない。1週間で判断（3日で判断しない）
- テスト: `app/lib/__tests__/prefix-warm.test.ts`（57・env 不要）。final-check-rules / final-check-scope / llm-usage-recorder / brain-warm / reply-warm-prefix / llm-test-mode / brain-system-blocks も通過

## 2026-09-29 Sonnet 5 → Sonnet 5.5 を出口の1か所で切り替えられるようにした（竹内「費用も抑えて質が上がるなら置き換える。設計知見と協力して」）
- 仕組み: `app/lib/claude-model-map.ts`（純関数 mapClaudeModelRequest＋送る手順 sendWithClaudeModelMap）を llm-usage-recorder の記録の包みの内側で呼ぶ（記録＝実際に送ったモデル・thinking）。39ファイルは書き換えていない。
- 環境変数（両方そろった時だけ動く・既定は何も変わらない）: `CLAUDE_SONNET_MODEL=claude-sonnet-5-5` ＋ `CLAUDE_SONNET55_ACTIONS=...`（`*`・`final_check_*`・`-reply_generate`）。名札1つで同じ前置きの組（本物＋温め: brain_fresh/brain_full/brain_fresh_claude/brain-warm・reply_generate/keep-warm・customer_summary(_warm)・final_check_X/final_check_warm_X）が丸ごと替わる。返信生成（名札なし）は system 先頭「ハードゲート」で reply_generate と見なす。
- 写し: thinking disabled→between_tools・effort xhigh/max→high・temperature/top_p/top_k を落とす・tool_choice any/tool の呼び出しは替えない（app 以下 0件）。5.5 の応答が 400 か断り（refusal・JSON 応答のみ）なら元の本文で Sonnet 5 に1回送り直す。
- 比べ（scripts/eval-sonnet55.ts・読むだけ・合計 $1.70）: context_check 17件で指摘は 16/17 同じ・誤検知 0/9 両方・$0.0042 vs 0.0043・中央 2.2s→1.6s ／ ブレイン 8件で JSON 8/8 両方・スタッフの手と一致 2/8→3/8・$0.041 vs 0.042・7.9s→5.8s ／ customer-summary は 5.5 が長く上限 600 で 5/8 切れた → maxTokens 900 に上げて 7/7（+6.6%/回・9.0s→5.6s）。断り 0/41。
- おすすめの順: ①customer_summary・final_check_context_check・final_check_revision（温めごと）②brain_fresh（最大の費用・同額で速く一致も上）③reply_generate は最後（お客様に届く本文が直接変わる）。切り替えた日は前置きの書き直し（ブレイン 45k×$4/M≈$0.18 等）が1回ずつ出る。
- 単価表: `app/lib/llm-price.ts`（公式）。scripts の Sonnet 5 は $3/$15 → $2/$10 に直した。llm_usage_daily.est_usd も migrate-schema で直した（DB への適用は別）。

## 2026-09-29（追記・A）AIX 用の Jev にブレインの材料を渡す（材料は渡す・答えは渡さない）

竹内さん「Jev の判断の部分にブレインや物件検索の大切な部分は与えられる形になっているのか？」→「材料は渡す・答えは渡さない」（memory feedback_jev_brain_materials）。物件検索・見張りの Jev は別（C）。
- **材料** `app/lib/aix-jev-materials.ts`（純関数）: 要約（situation・requirements・opinions・emotion・urgency）／登録の条件（エリア・間取り・家賃の上下限・広さ・徒歩・通勤の到達時間・入居・ペット・初期費用・築年数・こだわり・NG・その他）／段階（customer-state の段階・主のお部屋の状態・内覧の予定）／台帳（送った物件の数と時刻・見積書・約束の未実行・確認の報告・内覧の案内）／直近に送った AIX 3件（ピッカーつき）／今回だけ・切り替えの語（condition-change-scope の決定論）
- **渡さない**: 次の AIX・check_pattern・send_mode・condition_change_scope・ai_summary_json の next_action／winning_pattern／purchase_signal_level・current_phase（影で「別々に考えて一致するか」を測るため）
- 名前: 竹内さん「質が落ちないなら防ぐ」→ AIX の判断に名前は要らないので今まで通り maskPII で伏せる（材料の文も全部）。物件名は残す（会話の物件と照らすため・mask は通す）
- **読み込みは二重にしない**: brain-core の影はブレインが読んだ pc・customerState・brainLedger・aixLogs をそのまま渡す（DB を読み直さない）
- **材料を state に入れるだけでは使われなかった**（60場面で一致率 25.0%→23.3%）。材料がある時だけ質問に読み方の一文＋分かれ目の説明で材料の欄を名指し（`JEV_AIX_OPTIONS_WITH_MATERIALS`・`PICKER_OPTIONS_WITH_MATERIALS`。分かれ目は実測: 新規の84%は送付前・新着の91%は送付後／待ち合わせの74%は72時間内に内覧日調整あり）→ **AIX 23.3%→43.3%・ピッカー 25.0%→43.8%**（参考: ブレイン 56.6%）。見積書 3→7/8・待ち合わせ 0→5/8・物件ピックアップ 2→5/8、内覧日調整 3→2/4（日時の打診の返事を待ち合わせと取る）
- **評価の漏れを直した**: aix_usage_logs.created_at は送った後（sent_at の約2秒後）→ 押した時刻で切るとその AIX の本文・送付記録が入る。場面は直前のお客様の発言で切る（`scripts/eval-jev-aix-materials.ts`・`scripts/eval-jev-aix.ts` も）。要約は履歴が無いので過去の場面では 0/60（効果は影の記録で見る）
- 本番の影: 既定はピッカーだけ（変わらず）。`JEV_SHADOW_AIX_FULL=1` の時だけ全ボタンの問いも聞いて kind='aix_full' で記録（手元の比べ用）
- YUMA 8場面（`scripts/yuma-jev-materials-test.ts`・手元のブレイン）: ブレインと Jev の AIX が 7/8 一致（内覧したい・初期費用・家賃を上げて→widen・言い直し・室内写真→interior_photo・入居日→mgmt_move_in・日時の返事→meeting_place）。外れは「今回だけ1階も見たい」で Jev＝物件検索（0.46）。「やっぱり福島区だけで」のピッカーは widen（0.57・狭める選択肢は無い）
- テスト aix-jev-materials 34／aix-jev 53。tsc は自分の分は通過（残りは C の screen-watch-server.ts の2件）。設計知見2件

## 2026-09-29（追記・B）送る側の画像の読み取りの無駄（竹内「更に節約できないか」）
- **原因（本番 llm_usage_logs 9/29 18:37・18:50・19:14）**: send-line-message の after が送った画像1枚ごとに ① recordSentImageProperty → readPropertyImage（物件名・号室・家賃…・**reasoning_effort を送っておらず推論は既定の重さ**＝出力 1,900〜6,700・11〜30秒）② ensureImageDetail → readPropertyImageDetail（条件の行・推論 low・出力 2,100〜10,400・12〜45秒）を別々に呼んでいた。9/29 の「売上サポの行を先に引く」は URL が行と同じ時と AIX に pickup_ids が来た時だけで、夕方の送付（62d01e33・f2967621・d25e07d1）はその会話の売上サポに無い物件＝乗らなかった（image_details の pickup_* 出所は 0件）
- **直し**: ①物件名などの読み取りは**推論なし・温度0**（`propertyImageReadThinking`・戻すのは `PROPERTY_IMAGE_READ_THINKING=on`）②同じ URL の読み取りは `sharedPropertyImageRead`（Promise 共有・3分）で1回 ③ensureImageDetail は URL で結べない時、物件名・号室（sent_image_properties か ②の読み取り）で**その会話の7日以内の売上サポの行**に結ぶ（`pickupRowForProperty`・純関数・7日で 283枚中 78枚が一致）→ 行の image_lines か文字層で条件の行、画像の条件の読み取りを呼ばない ④**条件の行の画像読みは推論 low のまま**（出口の決定論）⑤文字層の読み取りに `dropUngroundedLines`（可否の項目で文字層に言葉が無い行を落とす・誤削除0）⑥長い設備の行は捨てずに区切りで120字に切る（`clipLongLine`）・「ペット: 」「駐車場: ー」は材料にしない
- **監査**: `scripts/audit-sent-image-name-read.ts`（40枚: 物件名・号室・家賃・管理費・間取り 40/40・募集状況 37/37・退去予定日 5/5・出力 101・3.6秒）／`scripts/audit-image-read-grounding.ts`（PDF の文字層を正解の元に・推論なしの条件の行は「ペット: 不可」「連帯保証人: 不要」を作る＝指示の例を写す → 入れない）／`scripts/audit-sent-image-combined-read.ts`＋`audit-image-both-prompt.ts`（1回で両方の案＝入れなかった記録）／`scripts/audit-text-detail-grounding.ts`（本番の文字層の行 31件 388行で落ちる行 0）
- **YUMA（`scripts/verify-sent-image-read-yuma.ts`・同じ2枚）**: 前（本番）①売上サポの資料 read 出力 303・6.1秒＋detail 8,289・37.5秒 ②行に無い資料 read 1,459・10秒＋detail 10,464・45秒 → 後（手元 LOCAL_SIM_SKIP_LINE_PUSH）①read 100・4.9秒・detail なし（pickup_lines）②read 97・4.6秒＋detail 6,647・31秒 ③オススメ（行 ID あり）read 99 のみ。AIX要対応 0件・書いた行は片付け済み
- **物件オススメ（property_recommendation）の推論**: low の出力 1,700〜4,000 のうち答えは 135〜180。`VISION_ALT_EFFORT=none` で切れるようにしたが**既定は low のまま**（推論なしは「インターネット無料」2/3回・「リビングをしっかり取った1K」を作った）
- デプロイ後の確かめ: `VERIFY_BASE_URL=https://sumora-ai-ui.vercel.app VERIFY_INTERNAL_SECRET=<本番> npx tsx --env-file=.env.local scripts/verify-sent-image-read-yuma.ts`（LINE に本当に届く・YUMA だけ）→ property_image_read の max_tokens が 3000・出力 100 前後か

## 2026-09-30（追記・B その2）送った画像の条件の行を「書き写し → 文字の読み取り」に（推論なし・1枚 出力 6,400→1,300）
- **残っていた無駄**: 上の直しの後も、売上サポの行に結べない画像（送る画像の約7割・7日 263枚中 行に当たるのは 69〜72枚）は条件の行を推論 low の画像読み（property_image_detail・出力 平均 6,368・31秒）で読んでいた。他の会話の売上サポの行に広げても +3枚、同じ部屋の別の画像の写しは +17枚（写しは揺れと古さを持ち込む＝設計知見）なので入れなかった
- **直し**: `readPropertyImageDetailByTranscript`（property-image-read.ts）＝ ①画像を**書き写すだけ**（推論なし・温度0・1行目に種類・部屋の一覧は1部屋1行・action=property_image_transcribe）②写しを文字層と同じ読み方（`readPropertyDetailFromText`＋書き写し用の指示 `PROPERTY_TRANSCRIPT_DETAIL_SYSTEM`＝2部屋以上の一覧は現況の1行・「6階建」を所在階にしない・出口の dropUngroundedLines）。書き写しが失敗したら1回読み直し、それでも駄目なら旧の画像読みに倒す。ensureImageDetail の既定（`SENT_IMAGE_DETAIL_MODE=image` で旧に戻す）。image_details.model は `transcribe:deepseek-flash`。売上サポの画像読み（property-pickups-server）は変えていない
- **監査**: `scripts/audit-image-read-grounding.ts --v=old,ocr`（PDF の文字層を正解に・30件）旧 作った 4・落ちた 28/119・出力 6,223・31秒 → 新 作った 0〜4・落ちた 22〜26/124・出力 1,055〜1,434・13〜15秒 ／ `scripts/audit-sent-image-transcribe.ts [--baseline]`（本番で送った画像 30枚・保存済みの行と項目ごと）旧どうしの揺れ 保存済みだけ 22 → 新 19（退去予定7 のうち6は現況・入居可能日の行に入っていた）・出力 1,362・11秒。目で見た代表: Goパレス福島（3室「状況 10/末」）が落ちた → 一覧の写し方を足して「現況: 203号室 10/末・205号室 10/末・302号室 10/末」／旧の保存済みの誤り（高殿サンク「ペット: 不可」「所在階: 3階」・難波クレア「洗濯機置場: 室外」）は新では出ない／残る読み違い: プレサンス松屋町グレース「※プレサポ安心24」→「ペット不可」（推論 low も同じ所を読み違える）・アービングNeo岸里玉出「楽器相談」「保証人不要」（資料に無い）・コンチネンタル東小橋 設備欄の末尾「ペット相談」（120字で切った後ろ）
- **YUMA（手元・`scripts/verify-sent-image-read-yuma.ts --direct`＝送った後の2つをその場で動かす・LINE には届かない）**: ① 売上サポの資料（プレサンス梅田東ベータ 1403）… 名前の読み 出力 99・5.6秒＋条件の行は pickup_lines（読み取り0回）／② 行に無い資料（Goパレス福島）… 名前 251・4.9秒 ＋ 書き写し 783・5.4秒 ＋ 文字 386・1.9秒＝送った後 12.8秒で完了（前は本番で 名前 1,459・10秒＋画像 10,464・45秒）／③ オススメ … ①と同じ。AIX要対応 0件・書いた行は片付け済み。手元の開発サーバ（3217・他の人の）は `@tailwindcss/postcss` が無く /api/aix/action が 500 のため**生成の時間は測れていない**
- **デプロイ後に本番で確かめる**: `VERIFY_BASE_URL=https://sumora-ai-ui.vercel.app VERIFY_INTERNAL_SECRET=<本番> npx tsx --env-file=.env.local scripts/verify-sent-image-read-yuma.ts --other=<行に無い資料の URL>`（YUMA に本当に届く）→ llm_usage_logs に property_image_detail が出ず property_image_transcribe＋property_text_detail が出るか
- 物件オススメ（property_recommendation）の推論は上の節のまま（low・推論なしは作文が増える）

## 2026-09-30 決まっていない内覧を決まった予定として書かない（竹内「内覧確定していないのに内覧のこと自動返信で入れてしまっている。内覧のことについて伝えるのは内覧が確定（AIX の待ち合わせ場所）を行ったうえで」・みことさん事例 8a77820b）

- **実物**: 10/2 13:00〜16:00 を打診しただけ（お客様は「3日はおやすみですよね💦」＝未確定・AIX 待ち合わせ場所の送信なし）の会話で、自動返信が2通そのまま送られた（scheduled_messages status=sent）。15:35「…ご内覧時に内覧担当から詳しく打ち合わせさせていただきますのでご安心ください」／16:06「…初期費用を抑える方法について、内覧時に内覧担当より詳しくご案内させて頂きます」。間の 15:37 にスタッフの手書き「ご内覧時に内覧担当より詳しくお話しさせていただきます」もある
- **出所（穴:G1）**: ①ブレインの方向「…10/2の内覧へ進め」・話題「10/2（金）13:00〜16:00の内覧日確定」が「必ず含める内容」として生成に入った（「10/2」の出所はここ＝AIX 内覧日調整の打診の日）②行動台帳に「決まっている」時の行はあるが「まだ決まっていない」時の行が無かった ③出口（実行前提語ゲート）に内覧の語が無く、最終チェックも自動送信も素通り
- **線**: 内覧が決まっている＝台帳の `viewingAppointment`（AIX 待ち合わせ場所・本文の待ち合わせの案内）か `viewingDeclared`（こちらの確定の宣言「明日 9/7 16:00〜よりオンライン内見させて頂きます」等・今日以降・内覧後のお礼の前）。お客様が決まった内覧を自分から言った時（「明日の内覧の時に〜」）も通す
- **直したこと**
  - 純関数 `app/lib/viewing-premature.ts`（見つける・語だけ外す・ブレインの方向に「まだ決まっていない」を添える・内覧確定の話題の判定・確定の宣言の検出）＋テスト 28件（実物の本文）
  - 入口: `generate-reply/route.ts` でブレインの方向に注記・内覧確定の話題を必須から外す／台帳の注記に「内覧は**まだ決まっていない**」の1行（`action-ledger.ts buildActionLedgerNote`）／`done-state.ts` の「日時を受けてくれた」注記にも同じ線
  - 出口: 実行前提語ゲートに `viewing_presumed`（block・`DONE_PRESUPPOSED_WITHOUT_EVIDENCE`）。生成直後の `applyLedgerAutoFix` と最終チェックの `runLedgerChecks`→決定論の修正ループの両方が同じ関数を通る＝自動送信（auto-reply-dispatch は generate-reply の結果を予約する）にも効く
- **監査**（`scripts/audit-viewing-premature.ts`・実送信365日 13,380通）: 語が当たる 21通 → 決まっていて通す 13／直す 8（5月の旧 AI 4・今回の自動返信 2・スタッフの言い切り 2）。**監査で止めた事**: スタッフの手書き3通（「ご内覧の際に…お打ち合わせさせて頂ければと思います」「ご内覧の際等にお聞かせ頂きますと幸いです」「ご内覧の際または、お手隙の際にお電話で」）はお願い・希望の形／選択肢の片方なので**出口では触らない**（最初の版は外していた＝誤削除3 → 0）。AI の下書き60日 2,087件は直す 0。他の先回り（再度・お送りした・申込を受け取った）は直近30日 0件＝既存の関所で足りている
- **YUMA**（`scripts/yuma-done-state-test.ts S8 S9`・本文 DeepSeek・各2回）: 内覧の候補日のやり取り中に「アリバイ会社使えますか？」「初期費用分割は難しいですよね」→ 4回とも内覧の日時・内覧の時に〜・よろしく なし。片付け済み
  - ⚠ 使ったサーバー（:3000）は `local:deepseek-all`＝判定・最終チェックも DeepSeek。Claude の最終チェックでの確かめはしていない（出口は決定論なのでモデルに依らない）
  - 観察（今回は直していない）: S8 の2回目「お仕事面はこちらで設定させて頂きますので、ご入力の際は勤務先欄を空欄のままで大丈夫です」＝別の問題（勤務先の案内の作り話の恐れ）
- **残り**: スタッフが編集・手入力した文には関所を掛けない（feedback_staff_edit_no_check）。スタッフへの共有は竹内さんから

## 2026-09-30 手続きの質問（審査・入居までの期間と流れ・必要書類）は返信で／「物件確認した」と「確認した」の区別／資料に記載あり→資料・無し→AIX【確認した】（みこと事例・作業中のメモ）
- 実物: みこと 9/30 16:28「本人確認書類がマイナンバー、パスポート両方あるのですが審査通るまでどのくらいの期間見といたらいいですか？」→ ブレイン（LLM・場面の証拠なし）が property_check_result（check_pattern なし・reason「審査期間は物件個別で断定不可」）→ 帯は AIX_STAFF_NOTES の固定文「管理会社…から回答が届いた場面です」。Jev の影はピッカーだけ（availability 0.72）
- 入れた物（未コミット）: `app/lib/procedure-question.ts`（純関数: 検出・資料の入居時期の読み・確認した系の道・答え方・材料の文）／`procedure-answer-server.ts`（主のお部屋の資料の行を読む: property_pickups → image_details → 物件確認の退去予定）／brain-core（材料・決定論の上書き rule:procedure_question_reply / rule:procedure_question_move_in_unknown（2択）/ rule:confirm_topic_in_material・方向・プロンプト④'）／aix-scene-evidence（手続きだけの連投は S3・S9・S1 にしない）／two-choice（procedure_move_in_unknown）／aix-taxonomy（物件確認したの帯の文）／company-facts（screening_flow）／generate-reply（材料の文を足す2か所）
- テスト `app/lib/__tests__/procedure-question.test.ts`・監査 `scripts/audit-procedure-question.ts`（365日・当たり22通は全部本文で回答・上の AIX を押した回 0）
- **決まり**: ①「物件確認した」＝物件そのもの（空き・募集状況・募集終了・別の部屋・室内写真）／「確認した（条件・交渉）」＝設備・入居可能日・退去予定・ペット・駐車場・保証会社・初期費用交渉など管理会社に確認が要る事（別の AIX・どちらも確認の結果を報告するボタン）②審査の期間・入居までの期間と流れ・必要書類・本人確認書類の質問は返信で答える（申込→保証会社の審査 3日〜10日程→契約書類の記入・初期費用のご入金 1週間程→ご入居・即入居のお部屋はお申込から最短2週間程・マイナンバーカードがあれば審査をかけられる）③入居できる日は主のお部屋の資料（現況・入居可能日・退去予定）に書いてあれば資料の文字のまま・資料で分からなければ断言せず「返信（審査の流れ）か AIX【確認した→入居可能日】か」の2択 ④入居可能日・ペット・駐車場の質問は資料で全部答えられる時だけ返信（rule:confirm_topic_in_material）・1つでも分からなければ従来どおり AIX【確認した】。言い切れるのは 入居＝即入／日付・ペット＝不可・駐車場＝無 だけ（可・相談・空きは確認）
- **監査**: `scripts/audit-procedure-question.ts`（365日・広い候補380通→当たり22・混ざり1。当たりは全部スタッフが本文で回答・物件確認した／確認します／保証会社についてを押した回 0。誤当たり2件（「費用のかかる順」「保険証が家に置いていて」）を線で外した）／`scripts/audit-confirm-topic-material.ts`（売上サポ 14日 1,720行: 入居 資料1,033・確認687／ペット 資料225（全部「不可」系）・確認1,495／駐車場 資料9・確認1,711。「居住中＋即入居可」4行は確認側に直した）
- **YUMA（手元・ブレインは保存しない・本文は DeepSeek＝llm_usage_logs reply_generate:deepseek-v4-pro）** `scripts/yuma-procedure-question-test.ts`: ①みことの実物の文 → property_check_result＋mgmt_move_in・2択（返信ラベル「審査の流れ」）・decision_source=rule:procedure_question_move_in_unknown・帯「お客様の質問は審査・入居までの期間と流れ（管理会社からの回答が届いた場面ではありません）…」・下書き「かしこまりました😊！！審査は3日〜10日程が目安となります！！本人確認書類はマイナンバーカードでお申込み可能ですので、ご安心ください😌！！」（入居日・内覧に触れない）②「審査に必要なものて、何がありますか？パスポートでも大丈夫でしょうか？」→ AIX なし・返信。入れた発言・Jev の影の行は消した
- 直した誤当たり（場面の証拠）: 「パスポートでも大丈夫でしょうか」が S7 条件の変更、「審査…かかりますか」が S9 費用の中身、「この物件の審査…ですか」が S1 募集状況に当たっていた → 手続きだけの連投（条件・費用・空きの語なし）は外す
- テスト: procedure-question 61／aix-scene-evidence 74／company-facts 69／two-choice 18／brain-aix-feedback 38／aix-button-view 37・tsc 通過。コミットは親
- **残り・次**: ①同じみことの 15:14「それと審査の件ですがこの物件の管理会社はどこですか？？」が S1 募集状況（availability_question）→ 物件確認した になっていた（スタッフは本文で「管理会社は株式会社エマスタイル」）＝管理会社名の質問は未対応 ②ペット・駐車場の「資料で答える」は実送信の監査をまだしていない（資料の読みの監査だけ）。本番のログ `brain:confirm-topic` `brain:procedure-answer` で数日見る ③generate-reply は手続きの質問の材料だけ（ペット・駐車場の資料の行はブレインの方向経由）④ブレインのプロンプト（system の前置き）に④'と2つの AIX の区別を足したのでデプロイ後に前置きの書き直しが1回出る

## 2026-09-30 「物件確認した」と「確認した」の選び分けを1か所の決定論に・管理会社の名前は AIX【確認した（条件・交渉）→管理会社について】（竹内「管理会社の名前は『確認した』から送るようにする。物件確認したじゃなくて。ごっちゃになっている」・みこと 15:14・未コミット）
- 実物: みこと 9/30 15:14「それと審査の件ですがこの物件の管理会社はどこですか？？」→ 場面の証拠が「この物件…ですか」の形だけで S1 募集状況（availability_question）→ check_pattern なし → 帯は2つ併記・AIX要対応とカードは「物件確認した（募集状況）」。スタッフは本文で「こちら管理会社は株式会社エマスタイルという管理会社となります！！」
- **出所（穴:G1 入口が無い＋G2 ボタンの意味）**: ①管理会社そのものの話題の語が CHECK_PATTERN_DETECTORS に無い ②画面にも管理会社名のピッカーが無い（365日・当たり7通は全部本文・AIX 0）③check_pattern が空の時、帯以外の表記（カード・AIX要対応・✓確認した）は一律「物件確認した」④カードは check_pattern が条件側でも「AIX 物件確認した」と出ていた
- **分かれ目（1か所＝brain-aix-feedback.ts resolveBrainCheckPattern）**: 場面の信号 → 場面の証拠（S2 入居日・S3 審査/代理契約/管理会社・S11 室内写真）→ 連投の語（aix-taxonomy CHECK_PATTERN_DETECTORS: 月極・代理契約・管理会社・初期費用の交渉・保証会社・ペット・退去予定・入居可能日・駐車場・設備）＝**確認した（条件・交渉）** ／ 条件の語があっても持ち込み（画像・URL）＝**物件確認した（募集状況）が先** ／ 条件の語が無く 空き・募集の語 or 持ち込み（URL・S1 と読めた画像）＝**物件確認した（募集状況）とはっきり書く** ／ どちらの語も無い＝決めない（2つの区別を書いた帯・表記は物件確認した）
- 直した物: `scene-patterns.ts` MGMT_COMPANY_Q_RE ／ `aix-scene-evidence.ts` 管理会社の証拠（S3・reasonCode=mgmt_company_question・check_pattern=mgmt_company。持ち込み・空きの語・保証会社そのものが一緒の時は従来の場面）・AVAILABILITY_EXPLICIT_RE を export ／ `aix-taxonomy.ts` 検出・話題・availabilityKind・帯の文 ／ `brain-aix-feedback.ts` 分かれ目の5段目 ／ `brain-core.ts` 確認します→確認した（correction:scene_mgmt_company_check_result）・申込以降は場面の信号を外す・プロンプトの区別の段に管理会社・ボタンが確認した側の時はテンプレ「物件確認した（募集状況）」を並べない ／ `aix-reply-set.ts` 本文の安全（社名を本文で言い切らない・保証会社の橋渡し文を使わない・橋渡しの定型文は置かない）／ `aix-button-view.ts` brainAixButtonLabel（カード: 条件側は「AIX 確認した（条件・交渉）」）／ `aix-action-text.ts` AIX要対応「確認した（条件・交渉）→管理会社について」／ 画面: `page.tsx`（管理会社に確認した のピッカーに「管理会社について」・カードの名前・ショートカットは条件側＝「✓ 確認した」でそのピッカー／他＝「✓ 物件確認した」）・`AixModal.tsx`（入力欄）・`api/aix/action/route.ts`（MGMT_PATTERNS.mgmt_company＝実送信の2行・挨拶なし・名前は入力の文字のまま・違えば固定文に差し替え）／ `aix-pickers.ts`・`aix-weekly-learning`・`discuss-context.ts` の一覧
- **実送信（365日・scripts/audit-check-button-split.ts）**: スタッフが押した 物件確認した 283件＝募集状況側 267・条件側 16。話題別の次の動き: 管理会社そのもの 5連投（7通）＝本文だけ4・返信なし1（AIX 0）／入居日 32＝本文24・確認した(mgmt_move_in)4・物件確認した(available)1／ペット 35＝本文28・確認した1・物件確認した1／駐車場 37＝本文31・確認した1・物件確認した1／設備 25＝本文22・物件確認した(unavailable)2／空き 146＝本文103・物件確認した側28・確認した側0。＝竹内さんの定義と合う（空きで確認した側 0）。合わないのは持ち込み物件に条件を聞いた時（スタッフは物件確認したの報告に答えを添える＝9/27 の決まりどおり）
- **監査**: ②押した283件に今の分かれ目: はっきり決めた151件中 一致144（95.4%）・決めない130（うち募集状況側121）。③ブレインの過去の判断 293件: どちらのボタンかはっきり書いた帯 62→169・ボタンが変わるのは1件（みこと 9/30＝物件確認した→確認した（mgmt_company））・押した21件の一致 20→20。④「この物件…ですか」の形だけで S1 に当たる連投 181件（空きの語・持ち込みなし）のうち語で決まらない147件でスタッフが 物件確認した を押したのは3件（本文110・他の AIX 27）＝**S1 の形だけの判定は募集状況の証拠として弱い**（今回は check_pattern の分かれ目では使わない形に。S1 自体を狭めるのは本文の安全・物件確認タスクに響くので未着手）
- テスト `app/lib/__tests__/check-button-split.test.ts` 39（実物の文）・既存 aix-scene-evidence 74／brain-aix-feedback 38／aix-button-view 37／aix-reply-set 22／aix-pickers 17／other-room-scene 22／procedure-question 61・tsc 通過
- YUMA（ブレインだけ・保存しない）: 「この物件の管理会社はどこですか？？」→ property_check_result＋mgmt_company・帯「AIX【確認した（条件・交渉）】…管理会社（名前・連絡先）」／「こちらのお部屋まだ空いてますか？」→ check_pattern なし・帯「AIX【物件確認した（募集状況）】…」／「このお部屋の入居日はいつからになりますか？」→ mgmt_move_in・帯「AIX【確認した（条件・交渉）】…入居可能日」（本文の生成と片付けはこの後）
- YUMA（本文は DeepSeek＝llm_usage_logs reply_generate:deepseek-v4-pro・3場面とも）: 管理会社→下書き「この物件の管理会社につきましては、確認させて頂きます！！確認出来次第ご連絡させて頂きます😊！！」（社名を書かない）／空き→「こちらのお部屋の募集状況確認させて頂きます！！…」／入居日→「ご入居可能日につきましては、管理会社に確認させて頂きます😊…」。入れた発言は消えている・Jev の影の行は消した・AIX要対応は作っていない。tsc 通過
- **残り**: ①画面（ピッカー「管理会社について」→ 入力 → 生成）は手元のブラウザで未確認（tsc とサーバーの分岐だけ）。デプロイ後に YUMA で1回押して文を見る ②S1 の「物件の語＋質問の形」だけの判定を狭めるか（147件中 物件確認した 3件）は別件で監査から ③generate-reply の CHECK_PATTERN_LABEL・action-ledger の confirmTopicForCheckPattern には mgmt_company を足していない（別担当が触っているファイル・表示の代替のみ）④ブレインの前置き（区別の段・帯の文）が変わったのでデプロイ後に前置きの書き直しが1回

## 2026-09-30 内覧の流れを段階どおりに（内覧調整 → 日にち決定 → 待ち合わせ場所＝確定）— 段階を1か所の純関数で決める（竹内「まず内覧調整から候補日入れて内覧日設定して、内覧日決めてから、待ち合わせ場所決める流れ。先走らないようにする形で改善する。ブレインもちゃんと機能して判断できるように」）
- **穴（G1）**: 「日にちが決まった（待ち合わせ前）」という状態がどこにも無かった（帯は「内覧予定」・台帳と文は「未確定」で食い違い／受諾は今回の発言でしか読めず次のターンで消える／ブレインの台帳は「内覧打診を実行」止まり／打診の鮮度の線が2つ＝累積と48時間）
- **段階（`app/lib/viewing-flow.ts` resolveViewingFlow・純関数）**: none／wished（お客様が希望・候補日は未提示）／proposing（候補日を出した・未決＝返事待ち・日だけ返った・聞き返し・保留・待ち合わせの「如何でしょうか」）／date_agreed（日＋開始時刻がそろった・候補の日を選んだ・候補1日への了承・「待ち合わせ場所は追って」＝**まだ確定ではない**）／confirmed（AIX【待ち合わせ場所】・こちらの確定の宣言）／done（内覧後のお礼・決まった日が過ぎた）。`confirmed`（真偽）＝台帳の viewingAppointment か viewingDeclared＝出口 viewing_presumed・入口の注記・台帳の注記が同じ値。鮮度は1本（内覧の話が7日動かない・合意した日が過ぎた → none）
- **お客様の日にちの返事（classifyCustomerDateReply）**: date_time／day_pick／ack／day_only／ask_back／hold／cancel／none（＝別の話。段階を進めない）。入居・契約・支払いの日、申込の書式、2つ並べた日（もしくは）は日にちの決定に読まない
- **同じ関数を使う所**: 行動台帳 facts.viewingFlow（`action-ledger.ts` buildActionLedger）→ ブレインの材料（user 側の【内覧の流れ】の段・`buildViewingFlowForBrain`）・返信生成の台帳の注記（`buildViewingFlowLedgerLine`）・連投の途中の注記（`done-state.ts` buildFollowUpDoneNote）・出口 viewing_presumed（`requires`）・生成の入口（`generate-reply/route.ts` viewingConfirmedForGen）・画面の帯（`customer-state.ts`: 受諾だけは「内覧予定」にせず「内覧調整中・日にち決定 10/2 14:00・待ち合わせ場所は未送信」）
- **ブレイン**: ①材料は毎回変わる側（行動台帳の段の後ろ）に渡す。proposing＋別の質問＝「その質問にだけ答える・内覧日の確定／内覧へ進める を方向・話題・手順に入れない・ルール④の催促の対象にしない」／日だけ・聞き返し＝viewing_invite・「〇日は休み」を事実として書かない／date_agreed＝meeting_place／confirmed＝meeting_place をもう一度出さない ②決定論: date_agreed かつ今回＝date_time なのに LLM が viewing_invite のままなら meeting_place（decision_source=signal:viewing_flow_date_time・実送信 41 対 4） ③必須の話題から内覧確定・内覧希望日の回答確認を外す（未確定＋今回が日にちの返事でない時） ④saveBrain の「確定済み未来→meeting_place」は、待ち合わせを送ってあれば勧めない（穴:G6） ⑤ログ `[brain:viewing-flow]`
  - ⚠ **前置き（1時間キャッシュ）を1か所だけ変えた**: STATIC_BRAIN_SYSTEM の AIX の説明（brain-core.ts:411「確定済み未来→meeting_place」→「日と開始時刻が決まった（待ち合わせ場所は未送信）→meeting_place／送信済み→もう一度は選ばない…【内覧の流れ】の段がある時はその段階を正とする」）。デプロイ後に前置きの書き直しが1回出る（手続きの質問の④'と同じデプロイなら1回で済む）。確かめ方: `SELECT created_at, action, input_uncached, cache_read, cache_write_1h, left(sys_key_full,12) FROM llm_usage_logs WHERE action LIKE 'brain%' AND created_at > <デプロイ時刻> ORDER BY created_at;` → 最初の1〜2行が新しい鍵で cache_write_1h≈39k、以降は同じ鍵で cache_read≈40k
- **監査**（`scripts/audit-viewing-stage.ts`・180日・スタッフが内覧の AIX を押した 180回・読み取りのみ）: 押した AIX との一致 — 内覧調整 前（場面の証拠だけ）74% → 後（段階の関数）84%（逆 3）／待ち合わせ場所 前 56% → 後 74%（逆 2）／どちらかが一致 85%。未確定の間の「別の話」196回のうちスタッフが内覧の AIX を押さなかった 184回（94%）＝段階を進めないで合っている。今回＝date_time の次の内覧の AIX は 待ち合わせ 41・内覧調整 4。逆を言った5回は全部読んだ（寝坊→別日＋日時を言ったのにスタッフは候補日を出し直した 2a86fda2／「10日まだ空いてますか？」60e6d3ab／「13日は空き時間ありますか？12時-15時/17時以降」2c434b28／4軒なら回れそうか 217a4b44／「では一軒だけ内見させてください」ae3ffecb）＝線は動かさない（ブレインには場面の証拠と両方を材料で渡す）。みこと（`CONV=8a77820b`）は 9/28 の内覧調整から 16:28 まで proposing のまま・別の質問は今回＝none・次の AIX なし
- **見直し（同日・監査 DUMP=1 の B を1通ずつ読んで「決まっていないのに日にち決定」に進んでいた実物を直した・狭める側だけ）**: ①「27日以降で18時頃って可能でしょうか？」（9b9b81ba）＝範囲の問いを 9/27 18:00 の指定に読んでいた → day_only（RANGE_DAY_RE）②「平日18時半以降か今週土曜日なら16時以降です」（d3f7f5f3）＝「18時半以降」を 18:30 の指定に読んでいた（TIME_RE）③「今週土曜日終日埋まりました。日曜日午前中なら可能」→ 土曜を選んだ扱い → ask_back（NEG に「埋ま」）④「今日ではなくていいのですが」（c7ca2f04）→ ask_back ⑤「今日はありがとうございました！」（ad97cd40・内覧の後）「今日の内見の部屋の件なんですが」（60e6d3ab）→ 日にちの返事ではない ⑥候補1日の後の短い了承は、こちらの最後の発言がその打診の時だけ決まる（f5afb8c2・d3f7f5f3 は申込・見積の話への了承だった）⑦待ち合わせを「いかがでしょうか」で送った時、台帳の注記に「まだ決まっていない」「別に決まった内覧がある」と「この内覧は決まっている」が同時に出ていた → 打診の行は出さない・ブレインの段は「お返事待ち・meeting_place をもう一度出さない」。監査の見出しの数字は同じ（内覧調整 84%・待ち合わせ 74%・どちらか 85%・別の話 94%）。決定論の上書き（signal:viewing_flow_date_time）の根拠は 41対4 → 40対4。viewing-premature の監査は変わらず（21通→通す13・直す8・下書き60日 直す0）
- **テスト**: `app/lib/__tests__/viewing-flow.test.ts` 41件（みことの実物・成約した流れ・日にち決定で場所は追って・確定の後の変更／取りやめ・保留・複数候補への了解・古い打診・待ち合わせの打診・台帳と出口が同じ段階）

## 2026-09-30 条件の「今回だけ／条件そのもの」の直し3つ（YUMA の通しテストで見つかった物・未コミット・サーバーのデプロイが要る）
- **①「これからは駅10分以内でお願いします」で登録の徒歩が変わらない（穴:G1）**: 本当の関所は `condition-source-gate.ts isRequestOnlyClause`（「徒歩」の語が無い節を「お願いします」だけの依頼として捨てる・P4 もフォームの道も通る）。`walk-minutes-text.ts`（駅 N 分以内・徒歩 N 分以内を決定論で読む・通勤／駅名つき／場所からの徒歩／他の乗り物は読まない）を足し、関所は「徒歩の上限と読める節は依頼だけにしない」・P4 の入口と Haiku が返さなかった時の埋めにも使う。最初は P4 の語彙だけ直して純関数のテストは通ったが YUMA では変わらず、実物を流して関所を見つけた
- **②未返信の発言の束**: `condition-change-scope.ts resolveScopeForBundle`（区切り U+2063・最後の発言＝今回の判断・前の発言は文の語だけ・上書きは今回だけの発言だけから・登録を書く側には今回だけの発言を渡さない）→ `brain-core.ts`・`condition-scope-server.ts applyTemporaryScope` に overrideOnly（前の発言の上書きは残し、最後の発言で書かれた登録は戻さない）
- **③今回だけの家賃が追加条件に残る**: `stripRevertedAutoNotes`（戻した列の「[…|auto] 家賃上限: 120000」だけ外す・人が書いた行と同じ行の他の項目は残す）・`planScopeRevert` が written を返す
- **YUMA の再テスト（18:26〜18:39・手元の開発サーバからお客様役の発言・ブレインも手元・検索なし・本文は DeepSeek）**: 「これからは駅10分以内で」→ 徒歩 15→10・判断 permanent（これからは）／続けて「今回だけ1階も見たいです」→ 登録の「2階以上」そのまま・temporary・上書き floor_min:1／「やっぱり1Kに変えてください」→ 間取り 1K のまま（戻されない）・permanent（に変えて）・上書き floor_min:1 は残る／「一旦家賃12万で見てもらえますか」→ 家賃 9万に戻る・追加条件に家賃上限の行が残らない・上書き {floor_min:1, rent_max:120000}。YUMA は 18:26 の写しに戻した（発言5通・履歴4行・判断4行を消した・AIX要対応0・タスク0・命令0）
- テスト: `walk-minutes-text.test.ts` 36・`condition-scope-bundle.test.ts` 31・condition-source-gate 101・condition-change-scope 33・tsc 通過。監査 `scripts/audit-walk-minutes.ts`
- **残り**: 1行の言い直しでフォームの原文（raw_format_text・format_received）が書き換わる（「やっぱり1Kに変えてください」がフォームの道に入る）・本番のお客様役（CUSTOMER_SIM_ENABLED）が切れている
- **YUMA（段階ごとの通し・`scripts/yuma-done-state-test.ts S10 S11 S12 S13 S14`・ブレインは Claude で保存しない・本文は DeepSeek＝llm_usage_logs reply_generate:deepseek-v4-pro・各2回）**: S10 内覧したい → viewing_invite（本文に日時なし）／S11 候補日の後「その次の日はどうですか？」→ viewing_invite（もう1回）／S12「では2日の14時からでお願いします！」→ **meeting_place**・下書きは「10/2（金）14:00ご案内させて頂きます／詳細については改めてご連絡」＝場所・集合を作らない／S13 日にち決定（待ち合わせ前）の後に「ネット無料ですか？」→ property_check_result（mgmt_equipment）・内覧の語なし／S14 待ち合わせ場所の後に同じ質問 → property_check_result・meeting_place をもう一度出さない・日程調整に戻さない。10通とも「内覧の時に〜」「当日よろしく」「待ち合わせ」の先走りなし。片付け済み（messages 425・aix_usage_logs 64 に戻った・予定表・要対応の行なし）
  - ⚠ 使ったサーバー（:3000）は `local:deepseek-all`＝最終チェックも DeepSeek。Claude の最終チェックでの確かめはしていない
  - ⚠ 1回目の実行中に別の担当が YUMA に「これからは駅10分以内でお願いします」を入れていて（09:26:50 UTC）、こちらの片付けが conversations の last_sender・last_message・suggested_aix_meta・ai_draft を始める前の値に戻した（相手は 09:29 に入れ直して完了・片付け済み）。YUMA を使うテストは同時に1つだけ（始める前に直近の発言と llm_usage_logs を見る）
  - **監査で止めた事（残り）**: S11 の下書き 5回中2回が「翌日（以降）もご内覧可能です！！」＝空きの作り話。台帳の注記に「お客様が聞いた日・時間帯が空いているかは本文で答えない」を足した（入口・`viewing-flow.ts buildViewingFlowLedgerLine`）が 3回中1回まだ出た。出口で外すには「〇日もご内覧可能です」の実送信の監査（スタッフは予定表を見て手書きで書く＝正しい文）が要るので入れていない。本番ではブレインが viewing_invite（reply_mode=aix）なので自動の下書きは作られず（bg-async の draft skip）、スタッフが手で生成した時だけ出る。S10 の下書き「ご内覧可否確認させて頂きます…確認出来次第ご連絡」も同じ条件でだけ出る（確認の約束・観察のみ）
- **残り・次**: ①上の「空きの作り話」の出口（実送信の監査から）②「待ち合わせ場所は追ってご連絡」の後に待ち合わせを送るやる事を要対応に残す（今はブレインの材料の1行だけ）③ピッカーの保存漏れ（内覧日指定あり）・「内覧調整」の予定表の重複（brain-core の calendar_events）は未着手 ④本番のログ `[brain:viewing-flow]`（段階・今回の返事・AIX・decision_source）で数日見る。signal:viewing_flow_date_time の一致は brain_decision_logs で ⑤設計知見 ee24fa7c（穴:G1・穴:G6）・メモリ feedback_viewing_flow_stages.md

## 2026-09-30 物件オススメ（1件・新着1件）と2通目の締めを刺さり具合の3つに分ける（竹内「1件だけオススメは特にオススメするイメージ。刺さる→内覧誘導／刺さりそうだが退去予定→退去予定と伝えて申込誘導／そこまで刺さらなそう→お手隙の際にご査収ください」・未コミット）
- **実物（YUMA 実送信テスト）**: 2通目が別の物件を持ち出して比べ「私個人的にはこちらがオススメです」。1通目の締めも実送信の形ではなく「お手隙の際にごゆっくりご確認ください」（実送信では2通だけ）。
- **実送信の数（`scripts/audit-recommend-cta.ts`・365日・YUMA 除く・物件オススメ1件858通）**: 締めの誘導は 内覧16.9%・申込7.7%・ご査収17.1%・**誘導なし58.3%**。退去予定110通は 申込22.7%・内覧11.8%・ご査収7.3%・なし58.2%。成約側（92通）は誘導なし89%。＝「毎回誘導を付ける」は実送信の姿ではない。竹内さんの明示の指示（9/30）で締めは必ず3つのどれかにする（9/23 の「申込の一文は基本書かない」を上書き）。
- **言い回しは実送信の形そのもの**: ①内覧「お気に召されましたらご都合よろしいお日にちにお部屋ご案内させて頂きます😊！！」②退去予定の行（本文にある）＋申込「お気に召されましたらお申込しお部屋抑えさせて頂きます😊！！」③「お手隙の際にご査収ください😊！！」。
- **刺さるの判定（`app/lib/recommend-cta.ts` resolveRecommendCta・純関数）**: 採点（property_pickups）が読める時＝verdict=pass ∧ 「書いた条件に全部合う」（FIT_ALL/FIT_ALL_HALF）∧ 外れ寄りの札（_WIDE・_OVER・_LATE・_NG・RENT_ABOVE_USUAL 等）が無い → 刺さる。**点は使わない**（AD の点が入る）。採点が読めない時は、お客様の直近の反応が前向きなら刺さる・それ以外は③。懸念／条件変更／断りを言っている時は採点が良くても③。迷う時は③（押しすぎない）。
- **当たり外れ**（採点が付いて送った109行・72時間以内のお客様の反応）: 刺さる50行＝返信あり **82.0%**／刺さらない59行＝47.5%（前向き 18.0% vs 15.3%・懸念等 0% vs 5.1%）。採点は 9/24 以降の行だけで n が小さい（参考）。刺さる比率は送った行の45.9%。
- **入口と出口**: 1通目（`aix/action`）＝動的 system に締めの指示（`buildFirstMessageCtaNote`）・生成後に `setRecommendClosing`（最後の段落が締めの定型だけなら差し替え・無ければ足す・建築中とシンプルモードは触らない）。2通目（`aix-template-generate`）＝1通目と同じ関数で決め、**1通目が既に同じ締めなら重ねない**・別の物件を持ち出して比べない指示・受けの一文「気になる点があれば」の前に入れる。物件オススメの時は一般の CTA 率（cta-guidance）の note は渡さない（二重にしない）。`apply-line-rates` に `ctaDecided`（食い違う「基本は書かない」行を出さない）。採点は aix/action は売上サポの行 ID がある時だけ・2通目は1通目の見出し（建物名・号室）に当たる行だけ。
- **全件監査**（実送信858通に3種類を当てた）: 定型以外の段落が落ちた（誤削除）**0**／どの種類でも。実物を目で読んだ（前→後）。577通は元が締めなし＝足すだけ（消さない）。
- **前置き（1時間キャッシュ）は変えていない**（動的 system とユーザー側だけ）。brain-system-blocks 21 OK。
- **残り**: 実送信で「締めなし58%」の姿から必ず誘導を付ける形に変わる（竹内さんの判断）。YUMA の実送信はデプロイ後。

## 2026-10-01 LINE の見張り 1段目（控えるだけ・送信には触らない・LLM なし）— 竹内「LINE の監視の部分にうつる、自動で行って YUMA でテスト」（設計 line-watch-design.md・未コミット・本番の表とトリガーは親が点検後に流す）
- **足した物**: 表 `line_watch_turns`（お客様の番1つ＝1行。鍵は連投の最初のお客様の発言＝最後のスタッフの発言より後で一番古い物。連投は customer_last_at だけ進む）・表 `line_watch_settings`（1行・capture_enabled）・DB トリガー `trg_conversations_line_watch` → 関数 `capture_line_watch_turn()`（conversations の ai_draft・ai_draft_check・suggested_aix_meta が**変わった時だけ** AFTER UPDATE）。下書きを書く経路が 23ファイル54か所あるので、コードの各所に足さず入口を DB の1か所にした。
- **控える中身**: 下書きの最初と最後（4,000字まで）・作り直した回数 draft_versions・印（[AIX誘導中] 等は draft_sentinel に分ける）・ブレインの action/check_pattern/reply_mode/analyzed_msg_ts/scene_evidence・最終チェックの指摘（段 pass つき・証拠 120字・30件まで・修正前の "CODE:severity"・修正回数と結果）・tpo_label・検索の手掛かり（property_search_params／condition_change_type／scope）。**scene_key はトリガーでは書かない**（TS の sceneKeyOf を読む側で当てる・2段目の cron が列に書く）。実際（staff_*・verdict）と自動（auto_*）の列は空で用意だけ。
- **安全（最重要）**: 全体を EXCEPTION WHEN OTHERS OR query_canceled で握り WARNING だけ・lock_timeout 200ms・SECURITY DEFINER＋search_path 固定・messages を会話の索引で2回引くだけ（本番 23k行・1会話最大606行）。設定の行が無い・表が無い・列が無い・制約違反・取り消し（57014）でも conversations の更新が通る事を **PGlite（本物の Postgres）で 34項目** 当てた（scripts/line-watch-trigger-selftest.mjs）。statement_timeout そのものは PGlite で効かず未確認（57014 を投げて握れる事は確認）。
- **止め方**: `UPDATE line_watch_settings SET capture_enabled=false WHERE id=1`（即時）。**外し方**: `DROP TRIGGER IF EXISTS trg_conversations_line_watch ON conversations; DROP FUNCTION IF EXISTS capture_line_watch_turn();`（migrate-schema を次に流すと作り直すので、外したままにするなら route.ts の節も消す）。SQL は scripts/line-watch-migration.sql に1つ（route.ts の節と一字一句同じ・自己テストが照らす）。
- **RLS は無効**（他の表と同じ。サーバーが公開キーで読む＝project_rls_anon_key_pending の決まり）。
- **純関数** app/lib/line-watch-turn.ts（sceneKeyOf・compactFinalCheck・businessMinutesBetween＝日本時間10〜19時・calendarChecks C1〜C6・openPromises・draftVsStaff＝edit-diff・searchWatch）＋テスト 40（実物の行の形）。
- **画面** /watch（下のメニューに👁）＋ GET /api/line-watch（内部認証・読むだけ）。欄: 控えの様子（トリガーが止まっていないか）→ 今待っているお客様（3日以内・営業時間で60分超を赤・[返信不要] は赤にしない）→ AI の案と実際（24時間・そのまま／手直し＋似ている度）→ 約束の未対応 → AIX要対応 → カレンダー → 物件検索。読み取りの確かめは `npx tsx --env-file=.env.local scripts/line-watch-peek.ts`。
- **10/1 の本番の読み（読むだけ）**: 待ち20人（60分超13・3日より前から11人・申込以降33人は数えない）／約束の未対応23／AIX要対応21／カレンダー10（C1 1件＝S さん 9/28 待ち合わせの後に決まった内覧の予定なし・C2 1・C5 1・C4 7）／検索: 動いていない1・送れる物件0が1・送れる資料（一番新しいまとめで1件も送っていない）多数。
- **見つけた落とし穴**: ①送れる資料をまとめの pending で数えると、1件送った後の残りまで数えて1人74件に膨らむ → まとめ（complete_group_id）単位で「1件も送っていない一番新しいまとめ」だけ ②待ち合わせの C1 は予定を読む期間（14日）より前の送信に当てると全部「予定なし」になる → 同じ期間にそろえる。
- **YUMA での確かめ（本番に流した後）**: 報告の手順どおり（お客様役の往復で1行・作り直しで draft_versions=2・送った後は画面の「案と実際」・トリガーを止めても本体が止まらない）。

## 2026-10-01 AIX【待ち合わせ場所】の住所は番地まで — 番地の無い住所は作成・送信で止める（竹内「3丁目だけでおわる住所気をつける。ちゃんと番地と最後までいれる。…もし記載ない場合はスタッフが確認する形とする」・YUMA 9/30 20:54「住所: 大阪府大阪市北区天満3丁目」・未コミット）
- **原因（実物を追った）**: 送信は時間ありの画面のローカル組み立て（AixModal の meeting_place・サーバーを通らない・aix_usage_logs に行なし）。住所は /api/extract-meeting-place の読み取りのまま。資料 property_pickups 2670（ITANDI・レオパレス天満 107）の pdf_text が「所在地 ⼤阪府⼤阪市北区天満３丁⽬」＝**資料そのものに番地が無かった**（読み取りは資料どおり）。番地の無い住所を止める所がどこにも無かった
- **資料の所在地が番地なし**: itandi 9/536・realpro 26/1839（約1.5%）。ほぼレオパレス（丁目まで・realpro は「◯丁目丁目」）と「住居表示未定」の新築
- **実送信（365日・YUMA 除く・「住所:」あり）**: 120通（待ち合わせ 112通）すべて番地あり・「丁目」「町」で終わる 0。書き方: ◯丁目◯-◯ 57／◯-◯-◯ 35／◯番◯号 12／◯-◯ 10／◯番（◯）3／◯号 1（「1丁目203号」）。※「現地エントランスお待ち合わせ」の送信 92通中 90通に「住所:」
- **物差し（`app/lib/meeting-address.ts`・純関数・1か所）**: hasBanchi — 番地あり＝数字-数字（1-27・A-2・7-(1)・１−３２）／丁目（丁）のすぐ後の数字（3丁目 25・２丁439・1丁目 -34）／◯番・◯番地／◯号（号室は除く）／丁の無い地域の末尾の地番（野々井121・桑原町284）。郵便番号・号室・階は番地に数えない。meetingAddressProblem（空は今のまま通す）・meetingTextAddressProblem（本文の「住所:」の行）
- **読み取り**: 指示に「丁目で止めない・番地と号まで資料の字のまま・書いていない番地を推測で作らない・郵便番号/建物名/号室は入れない」
- **補い**: 画面が conversation_id も渡し、読み取りに番地が無い時はその会話の property_pickups（物件名が合う行）の pdf_text の所在地（同じ行／空なら次の行・部首の字だけ直し空白を詰める）で補う。頭（丁目まで）がそろう番地ありの候補が1つの時だけ。画面に「資料の読み取りは『…』まで → 売上サポの資料で補いました」
- **関所**: 画面＝住所欄が赤＋「⚠️ 番地が入っていません。資料で確かめて入れてください」・作成（ローカル組み立て／API とも）で止める・送信と予約送信で本文の「住所:」を見て止める（本文か住所欄を直せば送れる）。サーバー＝aix/action の meeting_place の頭で同じ関数・番地なしなら文を作らず ok:false の理由
- **監査**（`scripts/audit-meeting-address.ts`）: 実送信の待ち合わせ 112通で誤って止めるのは 0（止まる1通は待ち合わせでない「住所:が」の文）。資料の番地なし 35行は全部止まる側。実 DB で補い: YUMA 天満（資料も丁目まで）→補えず止まる／リアプロ3件を丁目で切った読み取り→資料の番地で補えた
- **テスト**: `app/lib/__tests__/meeting-address.test.ts` 63件（実送信17・資料13の実物・番地なし12・補い・本文の関所）
- **残り**: 送信 API（page.tsx の onSend）は種類を知らないので壁は画面の送信と aix/action の2か所。ITANDI のレオパレスは資料に番地が無いので毎回スタッフが確かめる事になる

## 2026-10-01 LINE の見張り 2段目（突き合わせ・一致率・毎日のまとめ・LLM なし）— 竹内「見張りの2段目おこなう」（設計 line-watch-design.md §3.2・§6・未コミット・本番の SQL は親が流す）
- 判定 `app/lib/line-watch-judge.ts`（純関数・JUDGE_VERSION=v2-2026-10-01）: same／same_meaning／partial／different／na。物差しは既存の部品（edit-diff の core と事実の語・customer-sim-shadow の staffActsOf・normalizeAixForMatch）。
  - 比べる「実際」は**返事のまとまり**（最初のスタッフの行動から10分以内に続いた文・30分まで）。窓（次のお客様の発言・最大24時間）の残りは後の連絡で比べない（監査 v1 で窓全部を比べると「一部違う」が水増しされた）
  - AI が AIX: まとまりの中で押した AIX で決める／押さずに下書きを送った番は文の判定（後で押した AIX は detail.aix_verdict）／下書きなし＋確認の AIX を手打ちの確認の宣言で＝same_meaning
  - 事実違い（解禁の線で0）は金額・日時・物件だけ。呼びかけの名前の違い（表示名と呼び方）は数えない（監査 v2 で事実違いの半分が名前だった）
  - 言い回しがとても遠い partial は uncertain。監査で 292番中36＝12%（設計の線2割未満）→ LLM は足さない
- 監査 `scripts/audit-line-watch-verdict.ts --brain-only --out=<file>`（過去60日を messages から番に作り直す・読むだけ）: 9/05〜 番932・比べた731・一致47%・事実違い6・文の比べ292（一致61%）・条件提示30番で90%。当たりの実物: 「明日9月17日…本日12時」の日時の矛盾・物件名の取り違え（フレシナイ大阪淀川↔フレンシアノイエ難波南）・初回に見積書の宣言（スタッフはピックアップの宣言）。外れの残り: AI が AIX でスタッフが手打ちで答えた番は一律 different（AIX の道の一致の数字・3段目の自動送信の対象外）
- 毎日のまとめ `app/lib/line-watch-daily.ts`（sceneStats 解禁/停止の線・finalCheckStats・lateStats・screeningCalendarDiff C7a/b/c・reviewStats・buildLineWatchDaily）
- DB `app/lib/line-watch-eval-server.ts`。cron `line-watch-eval`（UTC 11:40＝JST 20:40）・`line-watch-daily`（UTC 11:50＝JST 20:50）・`?dry=1`。書くのは line_watch_turns の2段目の列だけ（updated_at は触らない）。消えた会話の行を消す。SQL を流す前でも回る（版の列・👍✋の列なしで読む）
- 画面 /watch: 今日のまとめ（知らせる事）・判定と👍✋（✋で本当の判定を選ぶ）・24時間/3日/7日・場面ごとの一致率（まとめ or 今の数で計算）・最終チェックの段ごと・C7。POST /api/line-watch（requireInternalAuth）
- SQL `scripts/line-watch-stage2-migration.sql`（列6・索引2）＝migrate-schema の節と同じ文（line-watch-daily.test.ts が照らす）
- テスト: line-watch-judge.test.ts 30・line-watch-daily.test.ts 19
- 気づき: 控えに `__SHOWN__` が下書きとして入る（トリガーの印の形は [..] だけ）→ 判定側の cleanDraft で印にした。グループの会話（【グループ】緊急用）も控えに入っている

## 2026-10-01 同じ絵文字を1通で2回使わない（出口）— 竹内「同じ絵文字を2重でつかっているが実際していない。もう一つの絵文字を使うか省いている。状況によって異なる」
- 実物: YUMA 9:31 物件オススメの2通目「…お部屋となります😊！！／お気に召されましたら…ご案内させて頂きます😊！！」（テンプレ最適化の経路＝旧の「同じ絵文字は全部消す」の対象外だった）
- 線（`scripts/audit-emoji-repeat.ts`・180日）: スタッフの文で2文以上に絵文字の通のうち同じ絵文字だけ 4.0%／AI の下書き 8.1%（スタッフが 65% 直した）。締めの直前の文に😊 → 内覧の誘導=なし30・申込の誘導=なし15・ご査収=😌20/なし18
- 出口 `app/lib/emoji-repeat.ts` dedupeRepeatedEmoji: 文末（！！の直前）の同じ絵文字の2回目以降 → 誘導の締め（お気に召されましたら…ご案内／お申込／抑え）は外す・他は😌→😊の未使用に替える・両方使っていれば外す。表示名の絵文字・🌟見出しは触らない・言葉は消さない
- つないだ所: aix-template-generate（✨テンプレート生成・2通目の ensureOneEmoji の後）／generate-reply の consumeGeneration（テンプレ最適化と通常返信の両方。通常返信は後で旧の「全部消す」も通る）
- 監査 `scripts/audit-emoji-repeat-exit.ts`: テンプレ原文151件で変わる0・スタッフ実送信6,899通で変わる67通（言葉の変更0）。テスト `emoji-repeat.test.ts` 11件

## 2026-10-01 本人確認書類（マイナンバー・パスポート）— 竹内「マイナンバーカードがあれば大丈夫。パスポートの場合はパスポートと現在の住所記載の住民票がいる。マイナンバー持っているので、パスポートに関して触れなくて大丈夫」
- 実物: みこと「本人確認書類がマイナンバー、パスポート両方あるのですが審査通るまでどのくらい」→ 下書き「マイナンバーカード・パスポートどちらでもお申込みを進めることができます」（スタッフは「マイナンバーカードで」に直して送った）
- 出所: PROCEDURE_FACTS.idDoc の「パスポートしか無い時は一度パスポートで進められる」を DeepSeek が「どちらでも」に広げた・住民票の事実が無かった
- 入口: `procedure-question.ts` ProcedureQuestion.ids（idDocsIn）＋ idDocFactFor（カードあり→そのカードだけ・パスポートに触れない／パスポートだけ→住民票との2点）。一般の事実（idDoc・company-facts apply_docs）も住民票に
- 出口: `company-fact-guard.ts` screening_flow／apply_docs に「同じ文でカードとパスポートを並べてどちらでも」（block）。実送信365日のパスポートの文7通は全部当たらない
- テスト `id-doc-passport.test.ts` 18件（procedure-question.test.ts の旧文言2件を更新）

## 2026-10-01 お客様の画像に「物件か・物件以外か・何か」の見出し（竹内「送られてきた画像が物件なのか、物件以外なのか分かるためにも、画像分析したのを今ある本人確認書類のように文字に出しといたら、文やAIXでの判断の質が上がる」）
- 形: `[画像] 【見出し】\n<書き起こし>`（先頭の「[画像]」は不変・書き起こしが空なら `[画像]` のまま・本人確認書類／収入証明書／申込書は従来の形）。見出しは `app/lib/image-label.ts`（純関数）の IMAGE_KIND_LABEL: 物件の資料／物件の画面（ポータル）／物件の画面（SNS・広告）／物件の写真／見積書・初期費用の明細／物件以外：振込・支払いの控え・契約・入居の手続きの画面・不具合の報告・やり取りのスクショ・検索条件の画面・経路・乗換の画面・ペットの写真・人物の写真・ペットの書類（書き起こしなし）／種類不明
- 決め方: Vision の floor_plan・property_photo・estimate は採る（中の種類だけ指紋）／other・分類なしは強い指紋の時だけ。迷えば【種類不明】（物件／物件以外の取り違えは無い方がまし）
- 個人情報: Vision が「TYPE:」なしで「id_document」とだけ返すと旧の解析が other にして書き起こしを保存していた（14件）→ `parseVisionTypeOutput`。免許証・保険証の裏（臓器提供の欄）・資格確認書・韓国の住民登録・保証会社の申込書・入居申込のウェブフォーム・狂犬病の注射済証の指紋を足した（過去の取りこぼし12件・物件の画像で誤爆0）
- ブレイン: correction:image_only と信号3.5（画像だけ→見積書送る）を見積書・種類不明の時だけに（全期間27回が1回もスタッフに使われず・直前は本人確認書類7・犬3 等）。画像種別の札は見出しがある時は付けない。物件の数（customer-property-count）は物件以外・書類を数えない。own-property-match・condition-source-gate は見出しの行を飛ばす
- 監査 `npx tsx --env-file=.env.local scripts/audit-image-label.ts [--kind=種類不明] [--full]`（948件・6/06〜）: 物件の画面（ポータル）238・物件の資料42・SNS32・種類不明23・手続き21・見積書16・本人確認書類9・やり取り7・支払い5・人物4・物件の写真4・ペット4・申込書2・不具合2・経路1・ペットの書類1・空434。テスト `image-label.test.ts` 67件
- **未実施（竹内さんの判断待ち）**: 過去の行の埋め戻し（個人情報12行・見出し付け約413行・image_type の直し17行）。他担当の S1（持ち込み）判定 aix-scene-evidence / property-check-task は画像を全部持ち込みとして数える → 物件以外の見出しで外すのは担当と相談

## 2026-10-01 お客様が持ち込んだ物件（SUUMO の URL・物件の画像）は AIX【物件確認した】— 竹内「ここは物件確認したから送る形なので、そのようにする。このような判断基準のズレを改善していく」（穴:G3・和樹事例）
- 実物: 和樹 fecda03f 10/1 12:45「ＭＡＩＳＯＮ ＬＵＮＡ 1階 https://suumo.jp/… by SUUMO」＋「ここはどうでしょうか？」→ ブレイン 確認します（acknowledge_check）・赤帯は 9/30 の約束「引き続き新着で…ピックアップしお送り」の【必ず】物件ピックアップ送付（今日中）。スタッフは 16:48 に 物件確認した（募集終了）
- 出所: ①プロンプトの aix 基準「顧客が物件URL…→ acknowledge_check」（実送信と逆）②`brain-aix-feedback.normalizeAixForMatch` が確認しますと物件確認したを同一視＝一致率にズレが出なかった（直していない・下の残り）③赤帯（page.tsx・calendar_events【必ず】）はブレインの判断を見ずに並べるだけ
- 線（`scripts/audit-customer-property-inquiry.ts`・読み取りのみ）: URL を送ってきた後の最初の AIX 131回 → 物件確認した 109・見積書送る 21・確認します 0／確認しますの押下は150日で6回／ピックアップの約束が未履行のままの URL 31回中30回はお客様の物件が先
- 直し: `customer-property-inquiry.ts` correctCustomerPropertyInquiryAix（S1・根拠 URL／物件を指す言葉つきの画像・LLM が確認します → 物件確認した、お客様の言葉に初期費用・見積 → 見積書送る。temu 等の URL は除く）を brain-core の check_already_declared の直後に（decision_source `correction:customer_property_inquiry` / `correction:customer_property_cost`）。プロンプトの基準も実送信に合わせた
- 赤帯: `promise-calendar.splitPromisesForFreshInquiry` — ブレインの今の判断が 物件確認した／見積書送る／確認します の間は、最新のお客様の発言より前のピックアップの約束を「後で: 物件ピックアップ送付（確認を送った後も約束は残ります）」の1行に（消さない・完了にしない）。先頭に「先に: お客様が送った物件の確認（AIX 物件確認した）」
- 画像の見出し（image-label・並行タスク）との接続: 全部が【物件以外：…】・本人確認書類・収入証明書の画像は S1 の持ち込みにしない（`unrepliedCustomerTurn.nonPropertyImagesOnly`・`aix-scene-evidence.isPropertyCandidateImage`・`customerRequestedPropertyCheck`・`property-check-task` の2関数）。監査 D: S1（画像）101件のうち21件が書類だけ・AIX 押下0
- ついで: `aix-taxonomy` mgmt_equipment に「クーラー」（YUMA テストで check_pattern が決まらなかった・365日で1通）
- 監査: 判断1,978件で変わる37件・スタッフが確認しますを押した回0／後で に回る80件 → 次はお客様の物件の AIX 54・ピックアップ4
- テスト `customer-property-inquiry.test.ts` 20件（和樹の実文）。YUMA: `scripts/yuma-aix-scene-brain-test.ts`（場面を入れて analyzeConversation を直接呼ぶ・判断の保存/通知なし・場面は毎回消す）DeepSeek 3回×10場面 → Claude 1回。kazuki DeepSeek 3/3・2/3（YUMA の履歴の電話・内覧が混ざった揺れ）・Claude 1/1
- ⚠ 道具の罠: tsx では instrumentation が動かない → スクリプトで `installAltProvider()` を brain-core の import より前に、さらに会話の呼び出しは `runInDeepseekScope`＋`setDeepseekScope({ mark: { kind: "all" } })`（YUMA だけ）を入れないと LLM_ALT_ACTIONS を付けても Claude のまま。ログの `"route":"brain_fresh","provider":"deepseek"` で確かめる
- 残り（竹内さんの判断待ち）: normalizeAixForMatch の同一視（外すと過去の一致率が下がる）／「家賃込の価格でしょうか？」は信号で見積書送る（スタッフ実物は 初期費用について・実例1件で線が引けない）／「引き続き新着で…ピックアップしお送り」（次第なし）も【必ず】【今日中】になる（外の出来事待ちにするか）／AIX 内覧調整の文の 😊 の重複（実送信でも約半分が重複のまま＝出口に入れない）

## 2026-10-01 よく使う AIX の文を「人が書いた形」に寄せた（見積書の2通目・物件確認した・内覧調整）— 竹内「物件オススメのところが改善されたように、見積書や他のよく使うAIXテンプレートの部分も改善する。設計知見と協力して。YUMAで徹底的にテスト（ブレインもDEEPSEEK）、最終アンソロピックで」（未コミット）

### 使用数（aix_usage_logs・60日・送信あり）
物件オススメ 514 ／ 物件ピックアップした 299 ／ **見積書送る 199** ／ **物件確認した 200** ／ **内覧調整（内覧へ）82** ／ 待ち合わせ場所 58 ／ 申込へ 56 ／ ヒアリング 32。
テンプレート（2通目・template_selection_logs）: 物件オススメ 284 ／ 申込へ 32 ／ 見積書送る 21（9/19 以降ほぼ使われず手書き）。

### 道具（読むだけ）
- `scripts/aix-pairs.ts` … AIX の送信を「1通目＋続けて送った2通目」の組にし、human／edited／as_is に分ける共通部品。1通目の下書きは aix_generate_log＋ai_reply_examples.ai_draft（aix_usage_logs.generated_text は**送った文**なので下書きにならない）、2通目の下書きは template_selection_logs.adapted_text
- `scripts/audit-aix-human-pattern.ts --type=… [--part=first] [--diff] [--endings] [--lines=正規表現||…] [--prior=meeting_place] [--raw=human]`
- `scripts/audit-estimate-second.ts`（見積書の2通目の検査の線）／`scripts/audit-check-result-lines.ts`（物件確認した の定型の行の残した・消した）／`scripts/audit-aix-emoji-repeat-human.ts`（同じ絵文字の重複を人の通だけで）
- YUMA の生成（送らない）: `scripts/yuma-aix-template-gen.ts --scene=est1,…`・`scripts/yuma-aix-action-gen.ts --scene=pcr1,…,vi1`。開発サーバは別の写し（scratchpad に app をミラー＋node_modules をジャンクション）で `LLM_TEST_MODE=deepseek-all` を付けて起動。`AIX_PROMPT_DUMP_DIR=…` を付けるとテンプレート生成の system／user の全文をファイルに書く（手元だけ・isTestModeAllowed）

### 1. 見積書送る — 2通目（AIX テンプレート）
- 人の形（スタッフが書いた132通）: 中央値102字・4文・2段落・絵文字1個61%・「（物件名の）最大限割引しました初期費用の御見積書となります！！」か「最大限割引させていただいたお見積書お送りさせていただきました😊！！」→「お手隙の際にご査収ください😌！！」（最後の行73/132）。締め ご査収61%・申込28%・内覧22%（内覧の前25%）
- 直す前の YUMA 生成 6/6 が申込の誘い・「805号室、本当に良いお部屋ですよね」「気に入って頂けて嬉しいです」。出所はプロンプトの後ろの指示（書き方「CTAは申込」・CTA注記「申込が中心15.8%」・ブレイン「申込へ導く」・「自分の見立て」）と⭐実例（AIのまま送った申込の締め）
- 直し: `app/lib/estimate-second-message.ts`（締め resolveEstimateClosing＝スタッフの選択→その建物の内覧済み（AIX待ち合わせ場所の本文と建物名）→前向きなら内覧／形 buildEstimateSecondNote＝スタッフが書いた実物9件／検査 findEstimateSecondProblems＝申込・評する一文・総額の言い直し・号室だけ→作り直し1回／ensureEstimateClosing＝足すだけ）。aix-template-generate はこの場面で長さ・書き方・CTA強度・段落構成・フレーズ集・⭐実例・成約パターン・ナレッジ・一般CTA率を渡さない。fixRecommendClosing（内覧→申込の差し替え）は通さない
- 線（スタッフが書いた132通）: 評する一文0・号室だけ0・総額の言い直し3・申込23（竹内さんの決まりで入れた＝**判断待ち**）
- 結果: DeepSeek 23回・Claude 3回（最終）で申込の誘い0（スタッフが申込を選んだ時だけ）・評する一文0・40〜110字

### 2. 見積書のカバーレターを「送った文」として保存していた
- aix/action の Haiku のカバーレターは画面にも送信にも使っていないのに、AixModal が ai_reply_examples に sent_reply=ai_draft で保存していた（約50行・お待たせ入りも）→ 保存をやめた（2か所）。生成（Haiku 1回/見積書）を止めるかは**判断待ち**。既存の行は消していない

### 3. 物件確認した — 1通目（定型）
- 下書きと送った文 233組: 「引き続き条件に合うお部屋を探させていただきます」50→消34・「引き続き〇〇さんのご条件に合ったお部屋をピックアップしてお送り」28→消19（スタッフが書いた19通で0）・退去予定1件の申込の誘い12→残2・「…御見積書同封させて頂きました！！」で終わる58組→スタッフがご査収で締めた36
- 直し: 定型から約束2つと申込の誘いを外した／御見積書同封で締めが無ければ「お手隙の際にご査収ください！！」（`app/lib/check-result-closing.ts`・足すだけ）
- 見つけた穴: 複数物件の箇条書き「・建物 号室　※ 11月下旬退去予定」が ensureVacatingNotice で行ごと置き換わり**物件名が消えていた**（生成358件中4・実送信0）→ 箇条書きの行は触らない（vacating-notice.ts・テスト追加）

### 4. 内覧調整 — 同じ絵文字の重複
- 人が書いた AIX は全種類で重複0。AI の下書きの重複はスタッフが 内覧調整12/25・物件ピックアップ27/29 を直していた。書式の手本自体が「…ご案内可能です😊！！／…でしょうか😊！！」を見せていた → 手本の締めを😌（入口）＋ AIX 本体の finalize に dedupeRepeatedEmoji（出口・言葉は消さない）

### 5. 開発サーバのテストが Claude に行っていた（テンプレート生成だけ）
- aix-template-generate に ensureLlmFetchChainInDev と willRouteAlt が無く、包みが外れると deepseek-all でも Claude・記録0（約27回）→ POST の最初で呼ぶようにした。テストの後は llm_usage_logs の件数が実行回数と合うかを見る

### YUMA の片付け
- 生成の記録 aix_generate_log（見積書49・物件確認7・内覧調整9＝全部この作業の分）を消した。送信はしていない（AIX要対応の通知も作っていない）

### 残り（竹内さんの判断待ち・案）
- 見積書の2通目の申込の誘い: 決まりは「申込へではない」、スタッフの手書きは28%が申込の一文 → 今は「スタッフが画面で申込を選んだ時だけ」
- 見積書のカバーレターの生成（使っていない Haiku）を止めるか
- 物件確認した の「最大限割引しました御見積書同封」→ スタッフが割引の無い物件で「御見積書同封」に直す（30%）。割引額を読めば決められる（OCR を足すか）
- 申込へ の2通目の「1103号室お申込し」（号室だけ）→ 建物名から（件数が少ないので未対応）

## 2026-10-01 竹内さんの3つの決定（確認しますを出さない・新着が出たら送る約束・家賃込みは返信）— 未コミット
### ① 「確認します あまり使わないので、いきなり物件確認したで大丈夫」
- 実測 `scripts/audit-ack-check-retire.ts`（150日・テスト会話除く）: ブレインが 確認します を出した判断 130件 → スタッフが押したのは 物件確認した 14・見積書送る 7・物件オススメ 2・申込へ 1・内覧調整 1・押されず 105／確認します 0。確認しますの押下は全体で 6回
- 一致率（押された判断の中）: 旧（確認します＝物件確認した の同一視）211/306=69.0% → 新 196/306=64.1%。ブレイン=確認します 14/25 → 0/25・ブレイン=物件確認した 42/62 → 41/62
- 直し: `normalizeAixForMatch` は寄せない（brain-aix-feedback・line-watch の一致にも効く。テスト4件を新しい向きに）／信号3.5（物件の画像）・信号4（URL・空き）→ property_check_result／プロンプトの acknowledge_check の基準「物件の問い合わせでは選ばない」／`customer-property-inquiry` を場面なしのポータル URL の共有（「物件名 階 URL by SUUMO」）にも広げた（D: 130件中 50件が補正対象・押された9件は 物件確認した 6・見積書送る 2 が一致・1件は見積書送る）／reply-mode-classifier の影のログも 物件確認した
- 残し（竹内さんの判断待ち）: 物件の問い合わせ以外の 確認します（場面なし 55・内覧 S4 8 等・「お願いします」等の相づち後）→ 候補から外す提案。AIX【確認します】の画面のボタンそのものは残している
### ② 「『引き続き新着で…お送り』という約束は『新着が出たら送る』約束」
- 法則（`scripts/audit-pickup-promise-timing.ts`・180日・手で書いたピックアップの約束 979件・同じ日にお客様より先に送った割合）: today 740件 16%・中央値 8.6h／new_arrival 214件 9%・28.9h・次の送付が新着 29%（today は 14%）／after_customer 18件 0%（30日送付なし 72%）／when_period 3／date 4
- 純関数 `app/lib/promise-timing.ts` classifyPickupPromiseTiming（時期待ち＞お客様待ち＞今日の語＞日付の語＞新着待ち（次第・随時・出ましたら・日々確認・引き続き＋新着・引き続き＋探す・サポートの宣言）＞今日）。テスト `promise-timing.test.ts` 18件（実送信の文）
- カレンダー（promise-calendar.promiseEventRows）: 待ちは「【必ず】新着が出たら物件送付【新着待ち】」（【今日中】なし・約束した時に置く・物件送付で完了＝同じ property_send）。日付の語は【今日中】なし。**旧は「次第」の約束を行にしなかった → 今は【新着待ち】の行にする**
- 表示: 赤帯は「新着が出たら送る」の印（必ず N日 にしない）・一覧の 🔴必ず と経過日数・カレンダーの期限切れの繰り越し・朝の報告は待ちの約束を数えない（件数だけ添える）
- 監査 `scripts/audit-promise-calendar-timing.ts`: 【必ず】ピックアップ 89行中 見出しが変わる 11行（未完了 4: 和樹 951・隼斗 903・まやこ 792＝新着待ち／aya 791＝時期待ち）。**本番の未完了4行の書き換え（APPLY=1）は未実行**（竹内さんの了承後）
### ③ 「家賃込の価格でしょうか？…家賃込みだけの部分ならAIXじゃなくて自動返信からでも大丈夫」
- 実物: ひまり f2196d11 9/26 → ブレイン 初期費用について（LLM）・AIX の下書き「いいえ、家賃は含まれておりません！！」（逆）→ スタッフが「初期費用翌月分の前家賃込みとなります！！」に直した。手打ちの実物: 8b260f7e 7/14・5752c0d1 7/21・749c5559 6/13
- 線 `scripts/audit-rent-included-question.ts`（365日・候補57通）: 家賃込みかだけ 4通（手打ち3・AIX 1）。初期費用の中身（家賃だけで住めるか・日割・項目）は従来どおり S9＝AIX【初期費用について】
- 入口: `app/lib/rent-included-question.ts` isRentIncludedQuestion／rentIncludedOnlyTurn → brain-core `rule:rent_included_reply`（S9 の補正の後・AIX なし・方向を「前家賃込みを本文で」）。返信側: company-facts `rent_included`（事実＋スタッフの実送信の言い方1つ）・aix-reply-set の S9 の本文の安全を外す・generate-reply の AIXゲート「初期費用の中身の説明」（costBreakdownAix）を外す。出口: company-fact-guard「家賃は含まれていない」の断定（実送信0通・日割/管理費は除く）
- ⚠ 道具の罠: YUMA に別の担当のテストが同時に場面を入れていた（09:16 の「敷金礼金なしで他にも…」）→ 自分の場面が新しい順で負けて判断が混ざった。`yuma-brain-1001-test.ts` は場面を少し先の時刻に置く。開発サーバは他の担当が .next/dev/lock を持っていたので scratchpad に app をコピーした別ディレクトリで起動した
- YUMA（`scripts/yuma-brain-1001-test.ts`・9場面）: DeepSeek ブレイン 3回×9場面 全部期待どおり → Claude ブレイン 1回×9 全部期待どおり。返信（本文は全部 DeepSeek）: 試行（判定・最終チェックも DeepSeek）家賃込み 5回中4回が前家賃込みと答えた（1回目は「家賃は管理費込の価格」と読み替え→事実に問いの意味と実送信の言い方を足した）・S9 の形 3/3／本番の組み合わせ（ブレイン・最終チェック Claude）家賃込み 2/2・S9 の形 1/3（1回は generate-reply の AIXゲート「初期費用の中身の説明」の置換で消えた→直した・1回は別担当の同時の場面で古い判断（T2）の経路の時に答えをぼかした）

## 2026-10-01 トーク一覧の行を「押せば仕事が進む印」だけにした（竹内「要対応や毎日物件出しや🔥を外に表示せずバックグラウンドに。AIX・新着・未確認だけのこす・色はこのまま・洗練」）
- 行は2段固定: 1段目 名前（15px太字）・アカウント・担当（灰の小札）…時刻／2段目 新着N件・未確認・必ず・確認中 → 本文（12.5px #667781・1行で切る）→ AIX・未読。札の形と色は `app/lib/list-row-chip.ts` の1か所（高さ18px・10px・semibold）。塗りは AIX紫・未読緑・必ず赤だけ、他は白地＋縁か半透明の黒（行の背景の橙・灰・青に溶けないため）
- 行から外した（データ・判定は残す）: 要対応（行の背景の橙が同じ判定・▼絞り込み・右上の顔ボタン・長押し）／毎日・物件出し・新規・検討中（売上サポ「今日対応が必要」・会話上部の条件パネル・ブレインビュー）／🔥（▼「あついお客さん」・長押し）／🏠出し中（property_send・estimate_sheet のやること → 会話の帯・長押し）／👀内覧済・管理ツールでやりとり中・✨AI返信案
- 行の背景色・太枠（次に返信）・アイコンの点・自動返信・メモのボタン・絞り込み・件数・並びは一切変えていない。ブレインビュー（要対応 N 件のパネル）の行は今回触っていない
- 見本7行の静的描画（scratchpad の listrow/）で行あたりの要素 56→42、320px 幅でも1行に収まる。設計知見「一覧の行は『押せば仕事が進む印』だけを描き…」（system_design_thinking 863f36b8）・design_knowledge 同名

## 2026-10-01 初回返信の条件の復唱を「スタッフの手直しの形」に（竹内「接続語つけたり、全域つけたり、にしたり…実際のLINEを見て改善」）— 未コミット
- 経路: generate-reply の `conditionDetail`（条件フォームは areas/rent が空）→ `conditionDirection`（2行目「〔エリア〕周辺全域から〔家賃〕＋付帯条件を**原文の語のまま列挙**」）→ DeepSeek → validate-reply `applySurfaceFixes`（出口）
- 測った物（`scripts/audit-condition-echo-polish.ts`）: 下書き×実送信のピックアップの文 533組（返信生成235・うち初回84・初回で復唱の文をスタッフが直したのは18）／人が一から書いたピックアップの文 334通
  - 初回84組: そのまま66・直した18。直した18の中身: 呼び名の短縮・絵文字落とし6（五嶋由紀→五嶋 等・復唱の範囲外）／全域を足す4（周辺→周辺全域1・エリア→周辺全域/エリア全域3）／条件の言い換え・取捨5（ペット可（犬）→ペット飼育可能・お子様1人ありでも審査OK→お子様もご入居可能・リノベ好き を落とす…）／か→または＋・→の 1／くらい→程 1／家賃→費用 1
  - 全文で見ると初回の直しの多くは復唱の外: 締めの「何卒よろしくお願い致します！！」を足す 6・初期費用の一文を足す 4
  - 人の文の全域: 周辺全域98／周辺だけ5（95%）・市内全域9／1・エリア全域25／エリアだけ22（53%）・区の素の並び 3／6
- **出口（決定論）**: `app/lib/condition-echo-polish.ts` polishConditionEcho＝間取りの「か」→「または」だけ（人の文 0通・直した組 近づく1／遠ざかる0）。validate-reply の `normalizeBannedPhrasing` で「くらい→程」だけ当たった時に本文へ戻していなかった穴も直した（b.kurai が条件に無かった）
- **★監査で止めた**: 「全域」を足す（addZeniki）。下書きの「周辺から」はスタッフが直さず送る組 8・同じ文を直した組でも 足した2／足さず他所だけ直した2／書き換え1＝近づく2・遠ざかる3。エリア→周辺全域 も 近づく8・遠ざかる6（＋そのまま13）。既定では当てない（`zenikiKinds` を渡せば当たる）→ 入口に任せる
- **入口**: `CONDITION_ECHO_STYLE_NOTE`（実送信のスタッフの手直しの実物だけ: か→または・くらい→程（くらいの時だけ）・まで→以内・から/−→〜・ペット可（犬）→ペット飼育可能・子供1人います→お子様もご入居可能・堀江本町→堀江、本町周辺全域・難波心斎橋辺り→難波・心斎橋エリア周辺全域・梅田まで30分→梅田まで30分圏内全域・大阪市内→大阪市内全域）を conditionDirection の「原文の語のまま列挙」と差し替え（route.ts は import 1行＋その1文だけ）
- YUMA（`scripts/yuma-first-reply-echo-test.ts`・本番の初回フォーム12場面・真の初回＝hasStaffReplied=false・今+300分＋REPLAY_FLOOR_FILE・shadowNoWrite）: 復唱とスタッフの実送信の編集距離の平均 旧 41.0 → 1回目 38.0 → 2回目 29.2（スタッフの文 66字）／原文のままが残った 14/24 → 3/24 → 4/24（DeepSeek 3巡×24＝72回）。最終（ブレイン Claude Sonnet・本文 DeepSeek）4場面 原文のまま 0/4
- 残り: 「7万」に「程」を足す（atari）・「（犬）」が残る・1文の途中で改行（commute）・「トイレバス別で〇〇さんにオススメできる」→「トイレバスお部屋」と語が欠ける（旧でも出る・出所未調査）・全域を出口で当てるか（竹内さんの判断）・初回の締めの何卒／初期費用の一文の付け足し（復唱の外）

## 2026-10-01 自動返信の穴探し — 本番の会話45場面を YUMA で再生（DeepSeek 3周＋最後だけ Claude）（竹内「出来ていない穴を見つけて改善…AIXでの返信も自動で…ボトルネックをみつけて改善」・未コミット）
### 道具（scripts/ に残した・作り直せる）
- 場面を掘る `scripts/replay-scenarios-mine.ts`（読むだけ・お客様の番ごとにスタッフが返事のまとまりでした事＝文／押した AIX を line-watch-judge の staffWindowOf で取る・名前/電話/メール/紹介者名を伏せる・**申込へ押下の後と申込フォーム（記入済み）が出た後は場面にしない**）。選んだ番 `scripts/replay-scenarios.keys.json`（会話ID＋時刻だけ）＋正解の道 `scripts/replay-scenarios.expect.json`（個人情報なし）→ `--pick=scripts/replay-scenarios.keys.json` で `scripts/replay-scenarios.json` を作る（本番の文なので .gitignore）
- 再生 `scripts/yuma-replay-scenarios.ts`: 場面（前の29通＋お客様の番）を YUMA に line_message_id="replay-…" で入れる → ブレイン（analyzeConversation 直接・保存なし・全項目の層）→ reply_mode=aix 以外は手元の開発サーバの generate-reply（shadowNoWrite＋brainMetaDirect＝bg-async と同じ T1・初回は first_reply）→ 最終チェック → 自動送信の関所 canAutoReply（自動に切り替えた会話と見なす）→ スタッフの実際と line-watch-judge で比べる。AIX は `app/lib/aix-autofill-readiness.ts` で「入力なしで作れるか」を決め、作れる物は /api/aix/action で作る。申込の書類（生年月日・年収等）が入った場面は流さない。表 `node scripts/replay-report.cjs <label>[,…] --detail`、片付け `scripts/yuma-replay-cleanup.ts [--logs-since=ISO]`、モデルの数 `scripts/replay-model-tally.ts`
- **YUMA の過去の記録を混ぜない線** `app/lib/test-replay-floor.ts`（app/lib/supabase.ts の fetch を包む・REPLAY_FLOOR_FILE がある手元だけ・本番は何も変わらない）: YUMA の conversation_id の GET に時刻の線（created_at/sent_at ≥ 場面の最初）・messages は "replay-" の通だけ・conversations の行は戦略/前回の判断/紐付けを空にして状態を場面の物に。最初の試走ではブレインが全場面で「内覧予定（viewing_scheduled）・物件送付50件」と読んでいた。3周目は同じ YUMA に別の担当が同時に入れた通（未来の時刻）が混ざり道の一致が 69%→47% に落ちた → messages を "replay-" だけにして解消（3周目は捨てて 3b を取り直した）
- 開発サーバは別の写し（scratchpad に app を robocopy＋node_modules をジャンクション・**--webpack**＝turbopack はジャンクションで落ちる）で `REPLAY_FLOOR_FILE=… LLM_TEST_MODE=deepseek-all LLM_ALT_ACTIONS=reply_generate,brain_fresh,brain_full,property_send npx next dev --webpack -p 3377`

### 場面（45・17の段階）と結果（道＝返信か AIX の種類がスタッフと同じ／関所＝自動送信の関所を通る／自動で正しく＝道・関所・文の一致・検査の指摘なし）
| 周 | 道の一致 | 関所を通る | 自動で正しく |
|---|---|---|---|
| r1（直す前・DeepSeek） | 31/45（69%） | 10 | 2 |
| r2（直し①②の後・DeepSeek） | 27/45（60%・ブレインの揺れ） | 11 | 2 |
| r3b（全部の直しの後・DeepSeek） | 31/45（69%） | 12 | 3 |
| 最終（本番と同じ＝ブレイン・最終チェック Claude／本文 DeepSeek・12場面） | 6/12（狙った返信の場面は全部返信＋関所を通る） | 6 | 0（文は言い回し違いの partial） |
- 段階ごと（3周）: **安定して正しい**＝空き確認・申込の意思・物件の持ち込み・電話・内覧調整（全部 AIX の道＝自動送信の対象外）／**返信で正しく関所も通る**＝初回・検討保留・家賃込み・費用の質問（支払い時期・分割）／**崩れる**＝条件の言い直し・他の物件・設備・その他（ブレインが物件ピックアップを選ぶ）
- モデル: 手元の DeepSeek の回（10:15〜14:39 UTC）でブレイン brain_full DeepSeek 312・Claude 0、返信本文 126・最終チェック 4段×126 も DeepSeek。Claude は最終の12場面だけ（brain_full 12・最終チェック 26・物件確認した 2＝40回・約 $0.62）。同じ時間帯の Claude の brain_fresh／extract_estimate／brain_fresh_claude は別の担当の物（この道具は brain_full しか呼ばない）

### 見つけた穴と直した所
1. **最終チェックの SENSITIVE_CASE の誤発火（穴:G5・関所で正しい返信が止まる）**: 初回の条件フォーム「木造の為か、騒音がうるさいとクレームが来て疲れてます」に block → 自動送信の関所で止まった（下書きはスタッフの実送信と同じ事）。365日でクレームの語に当たったお客様の発言4通は全部こちらへのクレームではない（受けた苦情・画像の読み取り×2・「詐欺ですか？」）→ `app/lib/sensitive-case.ts`（受けた苦情・詐欺かの問い・[画像] の通はクレームにしない／否決・キャンセルは今まで通り）。generate-reply/route.ts は import に置き換えただけ。テスト6
2. **費用の語の信号が見積書送るに倒す（穴:G5）**: 「初期費用の支払いはいつですか？」「家賃をいくらまでにしたら…物件が出てきますか？」→ signal:estimate_sheet。180日で同じ形11番＝見積書送る0（`scripts/audit-cost-question-signal.ts`）→ `app/lib/cost-question-kind.ts` を信号0.96・1 の手前に（brain-core 2か所）。※費用の質問全体（421番）でもスタッフが見積書送るを押したのは59番だけ＝残りの大きな穴
3. **支払いの時期の事実が届かない（穴:G1）**: 上の質問の下書きが「管理会社の規定により異なるため確認させて頂きます」。スタッフの文（365日7通）は「ご入居日の5日〜1週間前」「審査通過後、請求書が来たタイミング」→ company-facts に `payment_timing`（isPaymentTimingQuestion・保険の後払い/家賃がいつからは外す）。最終（Claude）の下書きは「審査通過後、ご入居日の5日〜1週間前頃…」
4. **電話のボタンを送った直後に電話をかけるをもう一度（穴:G3）**: 「14:30-15:00くらいに掛けても大丈夫でしょうか？」→ phone_call。ボタンの後の返事9番でスタッフがもう一度押したのは0 → `app/lib/phone-button-sent.ts`（直前の束6時間以内にボタン → AIX なし・rule:phone_button_already_sent）。最終（Claude）で返信・関所を通る
5. **手続きの質問の入口の漏れ＋信号が上書き（穴:G1・G5）**: 「15日までに入居となると審査も…間に合うんですかね…日数も教えて」が detectProcedureQuestion に当たらず、未履行の「新着で…随時お送り」から signal:pending_pickup／signal:property_send が立って下書きが出なかった → procedure-question の MOVE_IN_LEAD に「入居/審査…間に合う…か」（365日で当たり+1・混ざり+1 を全部読んだ）／手続きの返信の番は pending_pickup を立て直さない／信号（signal:*）の物件ピックアップは手続きの返信に倒す（手続きの質問24番で24時間以内に物件を送ったのは1番）。最終（Claude）で返信・期間を本文で答えた
6. **AIX【申込へ】の営業時間外の一文（出口）**: 「608で申し込みしたいです」（申込フォームはまだ）に「管理会社営業時間外となりますので、明日無事1番手でお申込完了しているか確認」が足されていた。180日の実送信: 営業時間外・申込の情報を受け取る前 10番で一文0（`scripts/audit-apply-after-hours-line.ts`）→ aix/action の applyReplyFinish で「申込の情報を受け取った後」だけ足す（足さない向き＝誤削除の心配なし）

### ⚠ 事故（報告済み）
- 最初の場面の作り方（申込へ押下の前だけ）では、申込へを押さずに申込フォームが届いた会話（ae321772）の**記入済みの申込フォーム（氏名・生年月日・住所・勤務先・年収）が場面の前の発言に入り、2場面が DeepSeek に渡った**（viewing_16・decline_wait_26）。場面から外し、掘る側（フォームの後は場面にしない）と流す側（申込の書類の印があれば流さない）の二重で止めた。出力の控えには個人情報なし
- 片付けの `rm scripts/tmp-*.ts` で他の担当の未追跡ファイル scripts/tmp-estimate-why.ts を消した → 写し（18:37 時点）から戻した。追跡済みの tmp-*.ts は git checkout で全部戻した

### ボトルネックの地図（自動送信の候補にできるか・3周＋最終）
- **すぐ候補**: 検討・保留（「検討してみます」→ 定型・3周とも文が同じ）／初回の条件フォーム（挨拶＋条件の言い直し＋ピックアップ宣言・関所を通る・SENSITIVE の誤発火を直した後）／家賃込み（前家賃込み）／支払い時期・分割（会社の事実）
- **あと少し**: 初回で物件を持ち込む（確認の宣言・時刻の言い回しが揺れる）／手続きの質問（入居時期が資料に無いと2択＝AIX になる設計）／電話の時刻の相談
- **止まる（AIX の道）**: 空き確認・物件の持ち込み（物件確認した＝確認の結果はスタッフしか知らない）／内覧調整（カレンダーと会話で作れる＝AIX の自動化の一番の候補）／待ち合わせ場所（住所が資料から要る）／見積書送る（見積書ツール）／申込へ（会話だけで作れるが文がスタッフの形と違う）
- **一番大きい穴（竹内さんの判断待ち）**: 条件の言い直し・他の物件・設備・「ありがとう」で、ブレインが物件ピックアップ（reply_mode=aix）を選び下書きが出ない。本番 9/24〜（ピックアップの記録がある期間）でブレインが物件ピックアップを選んだ番のうち、送れる物件が無い 128番でスタッフがその場で物件を送ったのは 21（16%）・探す宣言の手打ち 41・他の手打ち 36（`scripts/audit-property-send-now.ts`）
- AIX の自動反映（3周の AIX 96回）: 物件ピックアップ 33（全部「送る物件」が無い）・物件確認した 19（確認の結果＋物件名が会話から1件に決まらない＝19/19）・申込へ 11 と電話 6 と確認します 3 は入力なしで作れる・内覧調整 9 はカレンダーの空きと会話の希望日で作れる・見積書 8（見積書の画像）・待ち合わせ場所 6（住所が全部・日時5・物件名5が会話から取れない→「5日の15時」と直前の内覧調整の文の物件名を読む形を足した）

### 2026-10-01 夜 竹内さんの決定（「１全域にする ２あてる ３実際のLINEのようにかいぜんする」）— 未コミット
- ① **全域を出口の既定 ON**（`ZENIKI_KINDS` = 周辺・付近・近辺・エリア・市内・府内＝人が一から書いた宣言の文で全域ありが過半数の物。府内→「府全域」）。当てない: 素の区の並び 3/9・沿線 0/1・時間距離のエリア（「梅田まで30分圏内」は「その他」）・既に全域・「全体/一帯/全部」の直後（「平野区全体のエリア」）
  - 監査（下書き×実送信 533組）: 返信生成・初回で直した組 変わる8＝近づく4・同じ1・遠ざかる3／返信生成の直した組 4/2/8／下書きのまま 0/0/24／AIX 直した組 6/8/29・下書きのまま 0/0/8。人が書いた 334通で変わる 31（エリア23・周辺6）。**遠ざかる方が多いのを承知の上での竹内さんの決定**（人が一から書く形に揃える）
- ② **AIX【物件ピックアップした】にも当てる**: `app/api/aix/action/route.ts`（property_send の出口・会話を合わせる経路 psm の出口・入口に【条件の書き方】CONDITION_ECHO_STYLE_NOTE）と `app/api/aix-template-generate/route.ts`（ピックアップ行の出口）で `polishConditionEcho(text, { includeReports: true })`（報告の文「ピックアップさせて頂きました」にも全域）
- ③ 残っていた癖（実送信で線を引いた結果）
  - 「7万」に「程」を足す → 出口を作って実送信に当てると「程」のある50通中11通が変わる（スタッフも「〜7万円」に「7万円程」と書く・AIX の報告に多い）＝誤変換 → 作らない（コードに判断を残した）
  - 「（犬）」が残る → 人の文でも「ペット可（犬）」「ペット可(猫)」2通 → 癖ではない。入口の手本から「ペット可（犬）→ペット飼育可能」を外した
  - 文の途中の改行 → 人のピックアップの文でも 40/1018（「…周辺全域から／〇〇さんご希望の…」）→ 触らない（YUMA で各巡 1/24）
  - 「トイレバス別で〇〇さんに…」→「トイレバスお部屋」 → 出口ではない（validateAndClean・applySurfaceFixes・最終チェックの書き直し 0・gateEdits なし・DeepSeek の伏せ字の往復も無事を確認）。最終チェックに渡る前の文で既に欠けている＝LLM（DeepSeek）が書いた形。atari の場面だけ・約3/80
  - 初回の締めの何卒: 下書きに無い28組でスタッフが足したのは9（残り19は足さず）・下書きにある59組で消したのが8 → 決定論にしない／初期費用の一文: 無い25組で足した4 → しない／呼び名の短縮（五嶋由紀→五嶋 等）6件は呼び名の決め方（resolveAddressName）の話で今回の外
- YUMA（`scripts/yuma-first-reply-echo-test.ts`・AIX=1 で AIX【物件ピックアップした】も作る）: DeepSeek 巡（全域 ON）距離 34.4・原文のまま 5/24・AIX のピックアップ行 12/12 が全域の形／atari 4回で欠けの出所を追跡／最終（本番と同じ組み合わせ: ブレイン Claude・返信 DeepSeek・AIX property_send Claude）4場面 距離 26.0・原文のまま 0/4・AIX 4/4。片付け: 場面の通 0・自分の AIX 生成記録 17件削除

## 2026-10-02 竹内さんの6つの決定（条件ヒアリング・分割はカード払いなら可・費用の質問の合図・スタッフの確認は AIX で止める・電話の文・申込の同居人）— 未コミット
設計知見 7件（タグ 条件ヒアリング／見積書／分割／電話／申込／自動返信）。YUMA は `scripts/yuma-brain-1002-test.ts`（入口 llm-test-harness・REPLAY_FLOOR_FILE・場面は "replay-d1002-"・GEN=1 で返信と条件ヒアリングの AIX も作る）。
### ① 物件ピックアップは条件がそろってから・条件ヒアリングのフォームはそのまま（8項目・既知は書き入れ）
- 線（`scripts/audit-pickup-conditions-complete.ts`・180日）: 最初のピックアップ 212会話の時点の顧客の行 エリア97%・家賃98%・間取り86%・入居86%（4つ全部 75%）→ **必須はエリア＋家賃**。`app/lib/hearing-form.ts` pickupConditionsReady（行が無い・欠けた項目は発言でも探す）＝212 のうち そろった 200（94%）。ヒアリングを送った時点 92会話は足りない 48（52%）
- 入口 brain-core `rule:conditions_incomplete_hearing(area+rent)`: まだ物件が会話に無い（台帳の送付0＋見積書・物件確認・🌟資料・持ち込みも無い）のに 物件ピックアップ → 条件ヒアリング。約束の宣言（promise）・申込以降・物件オススメは触らない。本番のブレインの property_send 199番（120日）で変わるのは 3番（初期だけに効く）
- ⚠ YUMA 最終（Claude）で、見積書だけ送った会話の「もう少し安くなりませんか」（安い物件のピックアップ）までヒアリングにしていた → 「物件が会話にある」の条件を足して直した
- フォーム `buildHearingForm`（aix/action と AixModal の1か所）: 実送信70通の41通の8項目そのまま＋人の実物（c167c5f1「③ご希望間取り　1LDK」）の全角の空白で書き入れ。値は 顧客の行 → 条件の文字（parseConditionText）→ 空欄だけお客様の発言（hearingKnownFromCustomerTexts・言葉のまま・特定のマンションの空き／入居の可否の質問の文は読まない・`scripts/audit-hearing-prefill.ts` で58会話中8件を目で読んだ）
- condition-format: 「①ご入居時期 9月ごろ」のように空白で値を書いた形も記入ありと読む（365日で14通が旧は空欄扱い→ LLM の分類に回っていた・誤りの当たり0・`scripts/audit-form-space-value.ts`）
- ブレインの能力マップ・aix-taxonomy の condition_hearing の説明を新しい形に（旧「既知条件をスキップ」）
### ② 分割はカード払いなら可（手数料3.24%）にそろえる
- 食い違う実送信: 7/07 3644eaa9・9/14 f193d13d（「一括でのお振込のみ」）・9/30 8a77820b（「分割払いは難しい」）・10/01 c024b7b9（「お振込での一括のみ」）・8/25 db3722a5（「6回程が妥当」）
- 出口 company-fact-guard: 「一括（お振込）のみ」「分割の回数の目安」を credit_card の断定に（17通で当たり4＝食い違う送信だけ・カードの語がある正しい文は当てない・`scripts/audit-installment-lump-sum.ts`）。**V16b**「出来ると答えたのに 3.24% が無い」→ block で修正ループ（YUMA の Claude の確かめで手数料なしの下書きが出たため）
- 手本: example-hygiene.isUsableExampleText で会社の事実に反する断定を含む文を正解例にしない（手本 7,449行で4行・⭐2行＝初回の挨拶の手本の上位だった・`scripts/audit-example-fact-contradiction.ts`）
- ナレッジ: 6行を rejected（a41ee3a7・7e28f194・33829071 一括のみ／ba6991ec・9a4ca172・275371d5 6回が妥当・`scripts/reject-installment-contradicting-knowledge.ts` APPLY=1・行は消していない）
- YUMA 最終（Claude）: 「初期費用って分割できますか？」「分割は難しいですよね🥲」とも カード払いなら分割可＋3.24%
### ③ 費用の質問の合図（見積書送る）
- `scripts/audit-cost-question-estimate.ts`（AIX の記録が揃う 7/15〜・277番）: すぐ押した 53（19%）。1つの特徴では分かれない（見積の語 13%・物件を指す 17%）。押さなかった手打ち 119 を全部読んだ型＝値下げ・交渉／安い物件の依頼／費用の1項目／見積書へのお礼／他社の見積書／相場・金額の確かめ／持ち込み
- `app/lib/cost-question-estimate.ts` resolveCostQuestionEstimate → 信号0.96・信号1 と LLM の見積書送るの補正（はっきり違う型と持ち込みだけ）。持ち込み → 物件確認した（`correction:cost_question_brought_property`）
- 当たり: すぐ押した 19%→41%（再現 83%）・見積書の動き全体 42%→69%（180日 432番では 14%→26%・42%→64%）。信号の見積書送る 4番は押された 0
### ④ スタッフの確認が要る物は AIX で止める
- `app/lib/staff-confirm-facts.ts`: aixAutoSendGate（物件確認した・確認します・見積書・待ち合わせ・内覧調整・申込へ・費用の説明・保証会社・物件送付は送らない）→ aix-autofill-readiness に `autoSend`（作れる≠送ってよい）。findStaffOnlyFact（空き・金額・住所・確定日時の言い切り）→ canAutoReply ⑥-2（下書き1,134件で当たり8・`scripts/audit-staff-confirm-facts.ts`）
### ⑤ 電話の文を会話に合わせる
- `scripts/audit-phone-staff-messages.ts`（365日・依頼34番・人の文33）→ phone-call.buildCallText（お客様の時間は受ける・こちらの時間はスタッフの入力が無ければ作らない・用件に触れる・要の文は残す・LLM なし）。AixModal に「電話できる時間」の欄と促し
### ⑥ 申込の同居人
- `scripts/audit-co-resident.ts`（79会話）: 決められる 13（12 正しい）・分からない 66 → `app/lib/co-resident.ts` detectCoResident（[画像]・URL の通は見ない）。AixModal の申込フォーマットは分かった時だけ先に選び手がかりを表示・分からない時は「お客様に確認して選んでください」。申込へは autoSend=false
### YUMA（DeepSeek 3巡＋最後だけ Claude）
- DeepSeek: 12場面×2＋GEN 4場面＋3場面×3 — ブレイン DeepSeek 38回 $0.19・Claude 0（漏れ0・止めた0）。条件がそろった対照で DeepSeek が 条件ヒアリング を選ぶ揺れ（2/3）→ Claude では property_send
- 最終（Claude・本文 DeepSeek）: 12場面＋直した3場面 — ブレイン Claude 15回 $0.50・開発サーバの Claude 25回 約$0.17（最終チェック・条件ヒアリングの導入）。混ざり0。片付け: 場面の通は毎回 id で削除（残り0）・aix_generate_log の自分の3行を id で削除
### 残り（竹内さんの判断待ち）
- 条件がそろっていてもスタッフが条件ヒアリングを送る形（ヒアリングの時点で発言にエリア・家賃・間取り・入居がそろっていたのは 92会話中 28）＝そろった時にヒアリングを外す向きの決まりは入れていない
- 分割の手数料の一文: スタッフの実送信は書かない文もある（8/28・9/05）が V16b で必ず足させる形にした（竹内さん 9/30 の決まり）。書かない形も許すなら V16b を外す
- 申込の同居人: 会話から分からない会話が 84%（66/79）。条件フォームに「入居人数」を足すかどうか

### 2026-10-02（2回目）竹内さんの答え「1 それでおねがい（そろっていてもヒアリングは送ってよい）2 分割もクレジットカードの手数料いれる 3 入居人数それでおねがい」— 未コミット
- ① 条件がそろっていても条件ヒアリングは外さない（今の形のまま・コードの変更なし）。入口の決まりは「足りない → ヒアリング」の向きだけ
- ② 手数料: 道ごとに数えた（`scripts/audit-card-fee-paths.ts`・180日）返信生成の下書き 手数料なし2／AIX の生成 0／スタッフの実送信 15 のうち手数料なし7。返信生成＝final-check V16b（block→修正）、AIX＝出口で1文足す `ensureCardFeeLine`（aix/action finalizeResponse・aix-template-generate の出口・足すだけ）。否定の文（対応しておらず）は出来ると読まないよう直した
- ③ 入居人数: フォームの最後に **⑨ご入居人数**（①〜⑧の番号と文言は変えない＝読み取り・手本と互換）。人数は数が書いてある時だけ（`co-resident.occupantsFromText`・候補102通で読めた24を目で読んだ `scripts/audit-occupants.ts`）。`property_customers.occupants`（migrate-schema 追加・本番の表にも exec_sql で追加済み）に webhook が決定論で書く。画面の条件の文字に「入居人数: N名」。申込へ: `detectCoResidentWithOccupants`（1＝単独・2以上＝同居あり・食い違い／分からない＝スタッフが選ぶ）。申込フォーマットの文は `app/lib/application-format.ts` に移した（中身は同じ）
- フォーム（前→後）: 「…⑧その他こだわり条件（ペット・保証人・駐車場等）」→「…⑧その他こだわり条件（ペット・保証人・駐車場等）\n⑨ご入居人数　2名」（分かる時だけ値）
- YUMA: DeepSeek（brain-1002 4場面×2・実送信の道具の空回し3場面）→ 最後に Claude で **LINE に実送信 4通**（条件ヒアリングの導入＋フォーム（⑨ 2名・③1LDK・⑤難波周辺）／分割の答え（カード払いのみ分割可＋3.24%）／申込フォーマット（大人2 子ども1 → 同居人記入欄あり））＝全部届いた。本番が書いた sent_facts 2行・自分の aix_generate_log 3行を id で削除。`scripts/yuma-real-line-send-test.ts` に produce（AIX の文を作って送る）場面を足した


## 2026-10-02 ⑫ YUMA の繰り返しの実送信テスト（竹内「DEEPSEEKで一連の流れを実際にYUMAにLINEで送りまくって、弱い部分あるか見つける。そしてその部分を強化することを行うのを繰り返す。自動で繰り返し続ける。設計知見と協力して行う」）— 未コミット
### 道具（10/02 に足した物）
- `scripts/yuma-replay-scenarios.ts`: `--file=`（一連の流れの場面）・`--prefix=`（line_message_id の頭＝同時に走る他の担当の "replay-d1002-" と分ける）・`--send`（出来た返信の下書き＝送信前の関門を通した形／作れた AIX の文を本番の送信 API で YUMA の LINE に送る・1巡の上限 `--send-cap`）。竹内さんの指示で試行錯誤（deepseek-all）の文も送る（手順書 §9.5 の「--send は最後だけ」の例外・YUMA だけ）
  - 送らない物: スタッフの宣言（確認・見積書・ピックアップの約束＝本番の送信 API が送った後に YUMA でブレインを分析し直し AIX要対応を売上番長グループへ通知する）／スタッフの確認が要る AIX の仮の文（staff_confirm「…現在募集中となります」・1巡目に2通送ってしまい止めた）／未置換・送信前の関門で送れない形
  - 後片付け: 自分の送信の line id の sent_facts だけ消す・送信の本文で「済み」にされた YUMA の要対応を戻す（id で）
- `scripts/lib/yuma-line-send.ts`: 宛先の確かめ（毎回）・LINE の月の上限（`quotaGate`: GET quota・quota/consumption を読むだけ。手元の .env.prod は LINE の鍵が空＝聞けない時は一番小さい有料の上限 5,000 と今月のスタッフの送信の行数で控えめに見積もる。送った後の残りが上限の30%・本番の見込み（直近14日の1日平均×残りの日数）を下回るなら送らない）
- `scripts/replay-scenarios-mine.ts`: `--flows=N --flows-skip=K`（初回から内覧・申込の手前までの一連の流れを会話ごとに丸ごと場面に）・`--declare-stats`（場面ごとにスタッフが その場で物件を送った／探す宣言の手打ち／他）・伏せ字を「（電話番号）」に（旧の 090-0000-0000 は手順書の個人情報の網に当たり 45場面中 9・流れ 13/17 が流れなかった）・URL の中の数字は伏せない

### 1巡目（DeepSeek・45場面＋一連の流れ2会話 17番）
- 道の一致 33/59（56%）・関所を通る 13（うち道が違う 1）・自動で正しく 2・失敗 2（DeepSeek のブレインが JSON を2回崩して null）
- 道の外れ 26 の内訳: **物件ピックアップ→正解は返信 11**（条件の言い直し・他の物件・設備・犬がいる・家賃をいくらにしたら）／物件確認した↔見積書送る 4／物件確認した→返信 3／内覧調整→返信 2／条件ヒアリングの誤発火 2／他 4
- 実送信 17通（返信 9・AIX 8）・LINE の崩れ 0。LINE の月の上限: 鍵が手元に無く見積もり（上限 5,000 と仮定・今月 82・本番の見込み 2,190）で「送ってよい」
- 費用: DeepSeek 約 $0.79（ブレイン 71回 $0.38・本文 16・最終チェック 4段×16 等）／Claude 0（漏れ0・止めた0）。同じ時間に別の担当（⑩⑪）の final-claude の Claude 33回 $0.78 があった（この担当の物ではない）

### 直した所（1巡目）
1. **条件フォームの書き方2つ（穴:G5）**: 家賃を見出しの括弧に書く（「②【ご希望の家賃（7万円〜10万円）】⇒」・365日で22通）・値を次の行に書く（「⑤【…】⇒」の次の行・46行）を condition-format.analyzeSumoraForm が空欄と読み、pickupConditionsReady が家賃・エリアなし → 物件ピックアップを条件ヒアリングに倒していた。どちらも全件を目で読んで誤りの当たり0（`scripts/audit-form-label-rent.ts`・`scripts/audit-form-next-line-value.ts`）。本番は顧客の行が LLM の抽出で埋まる（18/20）ので、行が無い・遅れた時の保険の穴
### 変えない判断（線を引いた結果）
- 約束の後のお礼だけの番は約束の AIX のまま（短い受けの手打ちは確認 8/54・ピックアップ 29/146＝少数・`scripts/audit-ack-after-promise.ts`）
### 竹内さんの判断待ち（一番大きい穴）
- 条件の言い直し・他の物件・設備・ペットの追加でブレインが 物件ピックアップ（下書きなし）を選ぶ。スタッフがその場で物件を送ったのは 288番中 12（4%）・探す宣言の手打ち 134（47%）。指示文に「条件変更→property_send が正解」とあるので勝手に変えない。案: 送れるピックアップが無い時は返信（新しい条件の復唱＋探す宣言・自動送信の対象）→ 宣言の後の約束で AIX【物件ピックアップした】

### 2巡目（DeepSeek・1巡目の直しの確かめ2場面＋新しい場面15＋一連の流れ3会話 30番）
- 道の一致 12/45（27%）・関所を通る 4・自動で正しく 0・失敗 1（DeepSeek のブレインが null）
  - ⚠ 一連の流れが 9/5〜9/18 に始まった会話で、内覧の番の外れ（内覧調整 6・内覧後の挨拶 2）は再生の日付のずれ（場面の「9/11」が今日 10/2 から見て過去）による物が多い＝穴として数えない。次の巡から流れは直近の会話から選ぶ
  - 外れの最多は1巡目と同じ **物件ピックアップ→正解は返信 11**（新しい場面 15 のうち 7）。次が 物件確認した→返信 9（お礼・了承の番で物件確認した＝DeepSeek のブレインの揺れが多い）
- 1巡目の直しの確かめ: thanks_06 は 条件ヒアリング → 物件ピックアップ（正解）・pet_parking_36 は 条件ヒアリング → 物件ピックアップ（直る・正解の返信は上の判断待ち）
- 実送信 10通（返信 0・AIX 10）・LINE の崩れ 1（下の JSON の名残・送ってから見つけた）。LINE の月の上限: 見積もりで送ってよい（この道具の今月の送信は 37通）
- 費用: DeepSeek 132回 $0.44／Claude 0（漏れ0）・テストの歯止めで止めた 2回（DeepSeek に送る本文に携帯の番号＝場面の文ではなく、お客様が送った lin.ee の URL を読んだ材料から。出口の網が止めた）
### 直した所（2巡目）
1. **AIX の部品の JSON が読めない時に生の出力を文にしていた（穴:G4・静かに壊れる）**: AIX【内覧調整】が「{」無しの途中から始まり「…ご案内可能です😊！！","closing":"YUMAさん…😌！！"}」が文になって届いた。`app/lib/aix-json-parts.ts` joinAixJsonParts（読める部品だけ拾う・拾えなければ空）を aix/action の4か所（内覧調整・物件ピックアップ・書類依頼・申込へ）に。本番のスタッフの送信 180日 13,605通で名残 0・出口に通して変わる 0（`scripts/audit-aix-json-residue.ts`）
2. **以前のお客様の最初の返事に はじめまして（穴:G3）**: 「お世話になっております。まだ家探ししてるのですが…」に初回の自己紹介。240日でこの形のスタッフの最初の返事は お世話になっております 17・はじめまして 2（`scripts/audit-first-greeting-returning.ts`）→ greeting.isReturningCustomerOpening＋resolveGreeting を standard（自己紹介の文だけ剥がす RETURNING_FIRST_INTRO_RE）。人の最初の返事 29会話に当てて目で読んだ
- 道具: 実送信の LINE の崩れに「JSON の名残」を足した・この道具の今月の送信数を上限の見積もりに足す（scripts/.replay-out/yuma-sends-YYYY-MM.json）・伏せ字は URL の外だけ

### 3巡目（DeepSeek・直しの確かめ4場面＋新しい場面19（直近の会話から）＋一連の流れ3会話 21番）
- 道の一致 18/43（42%）・関所を通る 12（うち道が違う 4＝下の道具の初回の誤り）・自動で正しく 1・失敗 1（DeepSeek のブレインが null）
- 直しの確かめ: first_contact_05（以前のお客様）は「YUMAさんお世話になっております！！ / はい😊！！もちろんです！！…」＝スタッフと同じ事（same_meaning）／decline_wait_25 は3巡とも人の文と同じ
- 外れ: 物件ピックアップ→返信 9・物件確認した→返信 6（持ち込みの物件に『募集状況確認させて頂きます』の約束）
- **本番（Claude）の表で同じ穴を確かめた**（`scripts/audit-brain-vs-staff-matrix.ts`・30日）: ブレイン=物件ピックアップ 234 → スタッフ 探す宣言の手打ち 94・他の手打ち 38・物件の AIX 47／物件確認した 150 → 手打ち 56・物件確認した 27／見積書 74 → 手打ち 34・見積書 17 ＝「先に約束の手打ち・後で AIX」の2段の場面でブレインが2段目に飛ぶ（DeepSeek の揺れではない）→ 竹内さんの判断待ちに足した
- 見つけた道具の穴: 期間より前からある会話の最初の番を初回にしていた（外れの1/4）→ 掘る側で会話の作成日を見る・初回でない場面はスタッフ返信済みで下書きを作る
- 他（数えたが直していない）: AIX【内覧調整】で物件名が化けた（「エグゼ難波西Ⅱ」→「エヴゼ峰渡西Ⅱ」・DeepSeek の AIX の文・本番の AIX は Claude）／下書きの行末の空白（送る前の点検で1件）
- 実送信 8通・LINE の崩れ 0（送った物）。費用: DeepSeek 171回 $0.59／Claude 0（漏れ0・止めた0）

### 4巡目（DeepSeek・1巡目と同じ 45場面＋流れ2会話 17番＝前後を比べる巡）
- 45場面: 道の一致 26/38（68%・1巡目 29/43＝67%）・関所を通る 12（道が違う 2）・自動で正しく 1・失敗 4（DeepSeek のブレインの null）・流さず 3（場面の作り直しで書類の手前に掛かった物）
  - **条件ヒアリングの誤発火 2 → 0**（1巡目の直し）。物件ピックアップ→返信 6 は変わらず（判断待ち）
- 流れ 17番: 道の一致 5/17（1巡目 4/16）・外れの形は1巡目と同じ（物件確認した↔見積書送る 4・物件ピックアップ→返信 4）＝揺れでなく決まった穴
- 実送信 10通・LINE の崩れ 0。この道具の今月の送信 45通。費用: DeepSeek 199回 $0.65／Claude 0
- 見つけた穴: 初回の下書きで挨拶行（はじめまして…）が落ちる（first_contact_02「かしこまりました！！ / 西淀川区内…」）。挨拶は決めて付けるが、最終チェックの修正ループの書き直しの後に掛け直していなかった（他の決定論＝ポータルの説明・ご案内の削除・物件名・受け止め・全力サポートは掛け直している）→ generate-reply の修正ループの後に「挨拶行が先頭に無い時だけ」enforceOpening を掛け直す。本番の記録（ai_reply_examples）ではスタッフが はじめまして で送った初回 177 のうち下書きに無い 1（`scripts/audit-draft-greeting-dropped.ts`）＝DeepSeek の書き直しで多い

### 5巡目＝最後の確かめ（LLM_TEST_FINAL_CLAUDE=1・本番と同じ組み合わせ・直した場面だけ1回ずつ）
- first_contact_02: 初回の挨拶行あり（修正ループの後の掛け直し）／first_contact_05: 「YUMAさんお世話になっております！！ / はい！！もちろんです😊！！…」＝スタッフと同じ事・関所を通る・実送信／thanks_06: 物件ピックアップ（条件フォームの読み）／pet_parking_36: 条件ヒアリングの誤発火は消えた（物件ピックアップ＝判断待ちの穴）／flow4 t06: Claude のブレインは返信（正解）・下書き「内覧の詳細についてはご連絡させて頂きます」は中身の無い約束（DOUBLE_DECLARATION の注意・関所は通る）
- 費用: Claude 22回 $0.64（ブレイン 5 $0.36・最終チェック 4段×3＋書き直し 3）＋ DeepSeek 5回 $0.04。漏れ0・止めた0・YUMA 以外 0
### この回のまとめ（1〜5巡）
- 実送信 47通（全部 YUMA・LINE の崩れは JSON の名残1通＝直した）。場面の通は毎回 id で削除（残り0）。aix_generate_log の YUMA の行 77（この時間・他の担当の物を含みうる・YUMA は学習に入らない）は消していない
- 費用の合計: DeepSeek 約 $2.7（1巡 $0.79・2巡 $0.44・3巡 $0.59・4巡 $0.65・最後 $0.04）／Claude $0.64（最後の確かめだけ）
- 竹内さんの判断待ち（一番大きい）: 「先に約束の手打ち・後で AIX」の2段の場面でブレインが2段目の AIX に飛ぶ（本番 30日: 物件ピックアップ 234 → 手打ち 132・AIX 47／物件確認した 150 → 手打ち 56・AIX 27／見積書 74 → 手打ち 34・AIX 17）。再生の外れの4〜6割がこの形

### 6〜10巡（DeepSeek・場面の日付を今日にずらす・最後に Claude）— 1〜5巡は 1e4c7500 でコミット済み・6巡以降は未コミット
#### 6巡目の前に直した物（親の指示の順）
1. **見積金額内訳ゲート（穴:G5）**: ⑪の直しの後も人の手打ち60日で 292通を書き換え → 会話の同じ1通に全部の金額が有る文は通す（validate-reply.isGroundedAmountSentence・GROUND_SEP）→ **292 → 104**・出口全体で人の文を変える割合 **34.2% → 28.5%**（`scripts/audit-exits-vs-human.ts`）。通るようになった文は `scripts/audit-grounded-amount.ts` で目で読んだ（前に送った物件の紹介の金額の言い直し）。弱さ: 同じ金額の別の物件への付け替えは見分けられない
2. **AIX【内覧調整】の物件名の化け・日程の2回（穴:G4）**: 化けの出所＝モデル（読み替えの仮名に無い・物件名は読み替えの対象外）。会話の名前で広く直すと本番の送信 12,628通で 43通（AIX 16）を書き換え・誤りが多い（資料の読み取りの誤字へ直す・別の物件へ直す）→ 直すのは入力の property_name（この AIX で使うと決めた1件）に対してだけ・他は印（ログ）だけ（`app/lib/property-name-verbatim.ts`・`scripts/audit-property-name-verbatim.ts`）。日程の行は「同じ日時・同じ言い回し」の2回目だけ落とす（日時だけで落とすと人の送信 12通を壊した → 言い回しまで見て 0通・`app/lib/schedule-line-dedupe.ts`）
3. **行末の空白（穴:G3）**: 人の手打ち 7,078通中58通（見えない・飾りにしていない）・AI の下書き 1,000中3（スタッフもそのまま送った）→ generate-reply の下書きだけで落とす（`draft-text.stripTrailingLineSpaces`）。スタッフが直した文には当てない
4. **「内覧の詳細についてはご連絡させて頂きます」（穴:G3）**: 人の実送信 365日で0通・AI の下書き 5通は5通ともスタッフが消した。出所＝待ち合わせ確定ゲートの置換文＋指示文の例（aix-taxonomy・line-reply-prompts 2か所・generate-reply・ai-feedback-guard）→ 置き場所は**ゲート・出口・入口**（約束の台帳ではない＝果たす中身が無い）: ゲートは文を落とす・出口 stripVagueDeferral で落とす（人の手打ちで変わる 0）・指示の例はスタッフの形「〇日何卒よろしくお願い致します！！」に（`scripts/audit-viewing-detail-promise.ts`）
5. **家賃の下限＞上限（1191b1eb 50,000＞20,000）**: フォームの 5〜8万の下限が残ったまま「家賃2万以下とかないでしょうか？物置として使いたい」で上限だけ 20,000 に。rent-raise.withRentOrder（今回言った側を残し反対側を null に）を顧客の行に書く4か所（P4・言い直しの合成・bg-async・条件ブレイン）に。本番 315行で この1行だけ（`scripts/audit-rent-order.ts`）。**行そのものは直していない**: 2部屋目（仕事用・物置）の話で、本来の探し（5〜8万）を上書きしてよいか決められない＝判断待ち。直すなら 前 rent_min 50000／rent_max 20000 → 後の案 A: rent_min null／rent_max 20000（ガードの向き）・案 B: rent_max 80000 に戻す（本来の探し）
6. **場面の日付のずれ（道具）**: `scripts/lib/scenario-date-shift.ts`（場面の元の日から今日までを7日の倍数で切り上げてずらす＝曜日はそのまま・URL の中は触らない・分数「1/2負担」は当てない）を `yuma-replay-scenarios.ts` の読み込みに（`--no-date-shift` で止める）
#### 6〜10巡の途中で直した物
- 6巡目: 下書きに「【 日付:10/2(金)】」の行と自己紹介の2回目（DeepSeek）→ 日付だけの【】の行・自己紹介の2回目を落とす（人の手打ち 13,630通で 0）
- 8巡目: 「お待たせしております」が禁止をすり抜けた → 禁止に「お待たせして(おります|います)」を足す（謝りの「お待たせしてしまい申し訳」は当てない）
#### 巡ごとの数字（道の一致・関所を通る・自動で正しく・物件ピックアップ→正解は返信）
| 巡 | 場面 | 道の一致 | 関所 | 自動で正しく | ピックアップ→返信 | 実送信 |
|---|---|---|---|---|---|---|
| 6 | 元の45（日付ずらし） | 29/41（71%） | 10 | 2 | 8 | 12 |
| 7 | 新しい13＋流れ2会話20 | 16/33（48%） | 10 | 2 | 9 | 5 |
| 8 | 新しい13＋流れ2会話20 | 13/32（41%） | 7 | 1 | 6 | 3 |
| 9 | 新しい12＋流れ2会話20 | 15/30（50%） | 5 | 0 | 6 | 3 |
| 10 | 元の45（日付ずらし） | 30/39（77%） | 11 | 3 | 6 | 13 |
- 元の45場面の推移: 1巡 67% → 4巡 68% → 6巡 71% → 10巡 77%（条件ヒアリングの誤発火 0・日付のずれの内覧の外れが減った）。新しい場面・流れは 41〜50%（外れの4〜6割が2段の場面）
- 最後の確かめ（Claude・4場面）: first_contact_02 は日付の行・自己紹介の2回目なし／flow4 t06「はい😊！！ / 10/9 12:00何卒よろしくお願い致します！！」（スタッフ「はい😊！！ / 10/9何卒…」・内覧の詳細の文なし）／flow8 t08 は Claude も物件確認した（AIX の仮の文の物件名がスタッフの物件と違う＝プレフィルの物件の選び方の穴・送っていない）
- 費用: 6〜10巡 DeepSeek 629回 $2.16／Claude 0（漏れ0・止めた0）。最後の確かめ Claude 16回 $0.55＋DeepSeek 3回 $0.03。実送信 6〜10巡で 38通（今月のこの道具の合計 85通）・LINE の崩れ 0
- 2段の場面（判断待ち）の本番の表は変わらず（30日: ピックアップ 234 → 手打ち 132・AIX 47／物件確認した 150 → 手打ち 56・AIX 27）
- LINE の月の上限: 手元に本番の鍵が無く本物の値は読めない（`LINE_SUMORA_CHANNEL_ACCESS_TOKEN` が .env.prod で空）＝控えめな見積もり（上限 5,000 と仮定）のまま

## 2026-10-02 最終チェックの要否の監査（竹内「いま全部ファイナルチェックしているので、ファイナルチェックが必要かどうかの監査をつけたらAPIも節約できるし、無駄がなくなる」・未コミット）
- **測った物**（`scripts/audit-final-check-gate.ts`・読み取りのみ・LLM なし）: 送った例の記録 267回（reply_context_snapshot.preRevisionCodes＝修正前の指摘・9/10〜）＋LINE の見張り 28回。下書きを「決まり文句だけ（はい／何卒よろしく／お気軽にご連絡ください 等）×お客様が了承・お礼だけ」とそれ以外に分け、LLM の段（rule_check・anomaly_scan・context_check）が見つけた事実・安全の指摘を数えて、skip の群は全部目で読んだ
- **結果**: skip にできるのは **4/295（1.4%）**。中身のある下書きは 48% で LLM が事実・安全の指摘を出していて、短い文でも「本日16時お部屋ご案内させて頂きます」（AIX_BOUNDARY_VIEWING:block）・「内覧の詳細についてはご連絡させて頂きます」（DOUBLE_DECLARATION）・「お送り頂いた内容でお申込み進めさせて頂きます」（MISSED_QUESTION）を正しく止めていた。skip の4件で LLM の指摘は1件（書き直し後の文しか残っておらず、元の文は宣言を含んでいた＝元の文なら full）＝見逃しの本当の指摘 0
- **案の比べ**: A skip（3パス＋書き直しを省く）1日 約 $0.01・待ち 約2.6秒短く（対象 1.4%）／B Sonnet の context_check だけ省く（お客様が了承だけの 24回）→ 10回（41.7%）で指摘を見逃す＝**不採用**
- **費用の本当の塊**（本番 9/30〜・1日 21回・$0.90）: 書き直し revision＋recheck **$0.34／日**・context_check $0.26・rule_check $0.18・温め（warm_revision $0.14 ほか）・anomaly $0.09。**文体（画面に出さない style）の warning だけで書き直しが走る回が 26%**（runFinalCheckWithRevision の warning の修正は style を外していない）＝最大 1日 約 $0.18 → 竹内さんの判断待ち（final-check.ts の passableWarnIssues で style を外す・⑫の作業が落ち着いてから）
- **入れた物（影の運用・本番の動きは変わらない）**: `app/lib/final-check-gate.ts`（純関数 needsFinalCheck・許す文の一覧＝知らない文は全部チェック）＋`app/lib/final-check-gated.ts`（runFinalCheckGated＝判定→センシティブは runFinalCheck・skip かつ on なら決定論だけ・それ以外は runFinalCheckWithRevision）。必ず全部: 自動に切り替えた会話（関所 canAutoReply が ai_draft_check の block を見る）・センシティブ・enforcement_level=required・初回・決定論の block・申込以降・会話の記録が読めない時
- **route.ts の変更（小さく4か所）**: import／`let finalCheckGateLog`／`const loop = sensitiveGateNote ? … : …` を runFinalCheckGated の1呼び出しに／tpo_debug に `finalCheckGate`
- **記録**: ai_draft_check.gate（作り直しが無い時）・ai_draft_check.tpo_debug.finalCheckGate（いつも）・送った例 reply_context_snapshot.finalCheckGate・ログ tag `final-check:gate`。新しい列なし（JSONB）＝migrate-schema の変更なし。LINE の見張りのトリガー（line_watch_turns.final_check）には gate を入れていない（要るなら trigger の SQL と scripts/line-watch-migration.sql を両方）
- **有効にする**: Vercel の env `FINAL_CHECK_GATE=on`（既定は未設定＝影）。**見張り**: `npx tsx --env-file=.env.local scripts/audit-final-check-gate.ts` の ⑦（本番の skip 率・skip と判定した回で LLM が見つけた事実・安全の指摘＝見逃し候補を全部表示）。⑦で見逃し候補 0 が続き、skip 率が意味のある大きさになってから on にする
- **テスト**: `app/lib/__tests__/final-check-gate.test.ts` 30件（実物の下書き）。YUMA（deepseek-all・Claude 0）: `scripts/yuma-final-check-gate-test.ts` 4/4（影では3パスが走り下書きは今まで通り・on の skip は LLM 0回で下書きそのまま・日時の宣言とセンシティブは on でも全部）・`scripts/yuma-final-check-gate-route-test.ts` 2/2（route の本物の経路でトレーラーに gate が載る・passes 3）。開発サーバは .next の鍵を :3200（印なし）が持っていて立てられなかったので route の POST を直接呼んだ
- **費用**: DeepSeek 12回 $0.0095＋8回 $0.0326 ／ Claude 0（漏れ0・止めた0）・YUMA の場面 4通は id で削除

### 11〜15巡（DeepSeek・最後に Claude）— 6〜10巡は 1f35ada7・810fc271 でコミット済み・11巡以降は未コミット
#### 11巡目の前に直した物（親の指示の残り3つ）
1. **会話に無い金額（相場・家賃帯）の言い切り（穴:G4）**: 本文は変えず**自動では送らない**（staff-confirm-facts.findUngroundedAmount → canAutoReply ⑥-3・auto-reply-dispatch は下書きに金額がある時だけ直近30通と登録の家賃を読む）。AI の下書き 120日 920件で当たり 26・うちスタッフが金額を変えた/消した 23。人の手打ちは 6,322通中 384通に会話に無い金額（相場・資料を知っている）＝人の文と本文の書き換えには使わない（⑪の外した範囲を崩さない）。11巡目で お客様の「65,000まで」（円なし）を根拠に読めず初回を止めすぎた → 会話の側は円の無い数も読む（`scripts/audit-ungrounded-amount.ts`）
2. **AIX【物件確認した（募集中）】の物件名**: 入力の property_name がある時は LLM を呼ばずにその字を入れる。LLM が会話から埋めた名前が直近10通に無ければ戻す案は、本番の AIX 163通の 137通（お客様が画像で物件を送る）を戻す＝誤り多 → 印（ログ）だけ（`scripts/audit-check-result-name.ts`）
3. **property_search が「未知の AIX」**: aix-autofill-readiness に needs_material（Chrome拡張で探す → 売上サポ）・自動送信の関所でもスタッフ確認に
#### 途中で直した物
- 13巡目: **作業メモの新しい形「指示の文＋区切り線（---）＋本文」が関所を通り YUMA に届いた**（「「お申込み頂いた後に」という前提の文は書かない。\n\n---\nはい😊！！…」）→ meta-narration.stripSeparatorPreamble（stripMetaNarration の最初・4か所の出口が同じ関数）。本番の送信 13,633通で変わるのは1通＝人が見落として送った同じ形の作業メモ（「…返信を作成します。\n\n---\n\nいつもご連絡…」）・AI の下書き 1,000件で 0（`scripts/audit-separator-preamble.ts`）
#### 巡ごとの数字
| 巡 | 場面 | 道の一致 | 関所 | 自動で正しく | ピックアップ→返信 | 実送信 |
|---|---|---|---|---|---|---|
| 11 | 元の45（日付ずらし） | 29/42（69%） | 9 | 3 | 8 | 13 |
| 12 | 新しい5＋流れ2会話18 | 15/23（65%） | 4 | 0 | 4 | 1 |
| 13 | 新しい5＋流れ2会話20 | 11/24（46%） | 9 | 1 | 3 | 8 |
| 14 | 新しい5＋流れ2会話17 | 10/21（48%） | 6 | 1 | 5 | 6 |
| 15 | 元の45（日付ずらし） | 28/42（67%） | 10 | 2 | 9 | 13 |
- 元の45場面: 1巡 67% → 4巡 68% → 6巡 71% → 10巡 77% → 11巡 69% → 15巡 67%（DeepSeek のブレインの揺れの幅・外れの多数は判断待ちの2段の場面）
- 最後の確かめ（Claude・3場面）: first_contact_02 は「65,000円まで」で関所を通る（止めすぎを直した）。cost_12・flow14 t07 は Claude のブレインが物件ピックアップ（2段の場面）を選び下書きが出ない＝直しは監査とテストで確かめた
- 費用: 11〜15巡 DeepSeek 507回 $2.53（JST 10時以降は単価が倍の時間帯にかかった）／Claude 0（漏れ0・止めた0）。最後の確かめ Claude 7回 $0.14＋DeepSeek 3回 $0.02。実送信 11〜15巡で 41通（今月のこの道具の合計 126通）・LINE の崩れ 0（13巡の作業メモの通は崩れの点検に区切り線・指示の文を足す前に送った）
- 片付け: 場面の行のうち3行（pet_parking_36・15巡）が消えずに残っていた → id で消した（残り0）
- 新しい場面は使い切りに近い（200日でも未使用の単発の場面は各巡5つ）。流れは8月の会話から（日付ずらしで今日以降に）

## 2026-10-02（続き）文体だけの指摘では書き直さない／最終チェックはボトルネックか（竹内「文体だけの指摘とは文に間違いがないことかな？それなら大丈夫。また最終チェックがボトルネックになってる部分あるのか、生成のところとくらべて邪魔になっている部分も調査」・未コミット）
- **入れた物**: `final-check-scope.ts` に「文に間違いの無い文体」の一覧（isStyleNoErrorCode／isStyleOnlyNoError・style の部分集合）。各 code の定義文を読み、二重敬語・自敬・遅れの謝罪・未履行を完了形・言っていない語・主語の逆転・確認の目的語・頼まれていない中身・気持ちの代弁は**入れない**（今までどおり書き直す）。
  `final-check.ts` runFinalCheckWithRevision の warning の修正の入口: 直す指摘が全部この一覧なら書き直さない（`revision_skipped: "style_only"`）／事実の warning と混ざっていれば文体の分は書き直しに渡さない。block の修正ループ（EMPTY_CLOSER 等の「文を足す」）は変えていない
- **影の記録を足した**（final-check-gated.ts）: gate.ms（最終チェックにかかった時間）・gate.draftIn（書き直しで本文が変わった時だけ書き直し前の600字）・gate.revisionSkipped → tpo_debug.finalCheckGate（送った例の記録にも残る）。生成→書き直し後→実送信の直接比較は `scripts/audit-final-check-bottleneck.ts` ④ で溜まり次第出る
- **数字**: 文に間違いの無い文体だけで書き直していた回 43/272（15.8%）＝1日 約 $0.09〜0.11・その回の待ち 約3.5秒。過去に同じ指摘で書き直しの関数を当てる（`scripts/yuma-style-revision-probe.ts`・DeepSeek・伏せ字）と 37件中 32件が実送信から遠ざかり（スタッフがそのまま送った何卒・名前・条件の列挙を消す）、近づいた2・事実の語が変わった1（条件の列挙を消した）。1件だけ話題のずれた下書き（指摘されていない誤り）を偶然直したが、本番の Sonnet は同じ下書きを直していなかった
- **ボトルネック**（`scripts/audit-final-check-bottleneck.ts`・本番 9/29〜・56通）: 生成 p50 4.1秒／p90 6.3秒、最終チェック p50 7.0秒／p90 14.2秒（3パス p50 3.7秒・照合／書き直し／再検査／作り直し p50 2.8秒・p90 8.2秒）。最終チェックの方が長い 77%・下書きの時間の 61%。15秒超の5通は全部 書き直し→差分再検査（8〜11秒の回あり・キャッシュ 0%）→作り直し→3パスの連鎖。費用は ブレイン 74%・最終チェック 12.7%・生成 10.5%・温め 2.6%
- **邪魔をしている所**: block を残したのにスタッフがほぼそのまま送った 5/17（送るのをやめたお客様への別れの文に FAREWELL_ON_MOVEOUT_INFO・電話の時間の答えに DUPLICATE_OF_SENT・条件フォームに SENSITIVE_CASE 等）＝決定論の規則の誤発火の候補（件数が少なく今回は直していない）
- **テスト**: `final-check-style-revision.test.ts` 17・`final-check-gate.test.ts` 30・final-check-scope 13・final-check-rules 7・brain-scope 24。YUMA（deepseek-all）`yuma-final-check-gate-test.ts` 4/4（①で書き直しの呼び出しが 4→3・revisionSkipped=style_only）
- **費用**: DeepSeek 42回 $0.041（書き直しの当て）＋11回 $0.007 ／ Claude 0（漏れ0・止めた0・YUMA 以外0）
- **残り（竹内さんの判断）**: ①差分再検査（runDiffRecheck）の前置きを固定→下書きの順にしてキャッシュを効かせる（待ちの尾）②温めの revision（1日 $0.13）を止めるか（書き直しが減ったので元が取れにくい）③誤発火の候補3つ（FAREWELL_ON_MOVEOUT_INFO・DUPLICATE_OF_SENT・条件フォームの SENSITIVE_CASE）を実送信で線を引いて直す ④事実の warning での書き直しが実送信に近づけているかは draftIn が溜まってから

## 2026-10-02 ⑭ 竹内さんが YUMA の LINE で見つけた8つ（申込の文・入金の文・JSON の名残・テストの印・一括確認・お客様／言い切り・内覧の候補3つ・絵文字の場面）— 未コミット
設計知見 7件（タグ ブレイン診断・穴:G2/G3/G5・汎用・静かに壊れる・絵文字・内覧）。テストは `scripts/yuma-real-line-send-test.ts`（場面 apply_decide・apply_pay・bulk7・pay_timing・installment2・viewing3・ack_short を足した・produce に apply_confirm／viewing）。
1. **申込の文が AI っぽい**: 原因＝提案のバナーから開くと申込へ！は必ず申込誘導（page.tsx openAixWithParams）・テストの自動反映も形なし＝誘導。申込を決めた番の実送信は「かしこまりました！！／〇〇号室お申込みさせていただきます😊！！」（34番中 確定の2行 22・フォーマット 1・誘導 1／`scripts/audit-apply-intent-wording.ts`）→ `app/lib/apply-sub-mode.ts` decideApplySubMode を画面と aix-autofill-readiness に。確定の指示文の例を実送信の形に
2. **入金で押さえる文**: 会社の事実（hold_room・payment_timing）は当たっていなかった（matchCompanyFacts＝空）。出所は1と同じ誘導の形の AIX がお客様の「今月お金振り込みます」を拾った＋物件名を会話から推し量った（プレジオ十三）。誘導の指示に「入金を繰り返さない・入金で押さえると書かない・別の物件名を書かない」・出口 payment-timing-wording（入金と押さえを結んだ文は実送信 0通）
3. **JSON の名残**: YUMA 6:58 の文は手元の開発サーバ（⑫の写し）の文・修正 1e4c7500 の Vercel デプロイは 07:50 JST（READY）＝修正の前。最後の網 `app/lib/outgoing-residue.ts` を送信 API（422）・予約送信・自動返信の予約・見張りの毎日のまとめ・手本の衛生・テストの送信の道具に。本番の送信 8,441通で当たり 0（`scripts/audit-outgoing-residue.ts`）。⭐付きの JSON の手本 08593448 の⭐を外した
4. **テストの印**: ⑪の `--dedupe-probe`（と --probe・--images）の本文の【テスト送信…】を外した。YUMA は学習の全経路で isTestConversation で外れている（save-reply-example 等）。印は送信 API・手元の送信の道具の両方で止める
5. **一括確認／空きがございましたら**: 出所＝ナレッジ5行の「一括確認の約束」→「全て確認」に言い換え（元の値 `scripts/backup-knowledge-ikkatsu-20261002.json`）・パターンC に「N件全ての」「募集されているお部屋の…」・出口 bulk-check-wording（人の文・過去の下書きで変わる 0）
6. **お客様／それより前に**: 出所＝会社の事実 credit_card「お客様がご自身のカード会社で」・payment_timing「それより前にお振込頂くことは無い」→ 事実の文を直した（company-facts.ts の2つの文だけ・⑫と共有）。STYLE_RULE に「相手を『お客様』と呼ばない」。出口 okyaku-address（人の手打ちで変わるのは相手を指す5通だけ・他の人のお客様は 0・`scripts/audit-okyaku-address.ts`）・payment-timing-wording
7. **内覧の候補3つ**: 本日固定の3日→1週間見て空いている日を前から3日（`app/lib/viewing-candidates.ts`・calendarSlots・AixModal の既定・テストの固定の候補）
8. **絵文字の場面**: 人の手打ち 30.1% が絵文字なし・AI 11.9%。謝罪80%・募集終了69%・短い一言58% は外す・初回の挨拶は外さない・他は会話ごとに20%（`app/lib/emoji-situational.ts`）。出口後の下書き 9.7%→21.7%（`scripts/audit-wording-exits-1002.ts`）
### YUMA
- DeepSeek（7場面・送らない）: 全部の期待を満たした。Claude 0
- 最後（LLM_TEST_FINAL_CLAUDE=1・本番と同じ組み合わせ）: 6場面を LINE に実送信（申込確定2・支払いの時期・分割・内覧調整の候補3つ・短い了承）＋一括確認の場面は宣言なので送らず（本番の送信 API がブレインを分析し直すため）。Claude 約27回 約$0.73。片付け: 本番が書いた sent_facts 1行・自分の aix_generate_log 6行を id で削除・場面の通は残り0
### 判断待ち
- 「時折あえて絵文字なし」の割合（今 20%）。断り（人の50%）を必ず外す側に入れるか
- 自動反映で申込確定を選んだ後の申込フォーマット（実送信は確定の2行の後に AIX のフォーマット）を続けて自動で出すか

## 2026-10-02（続き2）差分の再検査のキャッシュ・温め・誤発火の3つ（竹内さんの指示・未コミット）
- **差分の再検査のキャッシュ（効かない・並びは戻した）**: 本番34回（9/29〜）入力 p50 2,043・p90 2,539 トークン・cache_read 0/34・所要 p50 2.9秒・p90 7.2秒・最大 11.3秒・1回 $0.0034（1日 約 $0.035）。遅い回は出力 700〜900 トークン（出力 8 の回は 1秒未満）＝遅さは出力。並べ替え（固定 約1,300 トークンを system＋cache_control）を作って確かめた: Haiku 4.5 は最小 4,096 トークン未満で書き込み・読み込みとも 0（LLM_TEST_FINAL_CLAUDE=1 の2回）。DeepSeek は3回目から 1,152〜1,408 読むが、直った書き直しを「未解決」と返す回が新しい並びで 7回中3回（旧 0回）・Haiku も1回中1回 → **元の並びに戻した**（final-check.ts の buildDiffRecheckPrompt の上に理由のコメント）。final_check_verify も同じ理由で 0/18
  - ⚠ この時 `git checkout -- app/lib/final-check.ts` で自分の並べ替えを戻した（その時の差分は自分の並べ替えだけだった事を確認済み）。共有の木では今後使わない
- **温め**: 再検査は Haiku の最小に届かずキャッシュが作られないので温めは足さない（温めても書き込まれず費用だけ）。書き直しの温めは残す（本番 3.4日: 温め13回 $0.46・本物の書き直し 39回のうち命中 33・読み 831k・書き 178k。文体だけの書き直しを止めたので本物は約16%減る）
- **誤発火の3つ**（`scripts/audit-overfire-three.ts`・365日・お客様の番に続くスタッフの手打ち 3,628通・YUMA を除く／`app/lib/final-check-overfire.ts`・テスト `final-check-overfire.test.ts` 16）:
  - ① FAREWELL_ON_MOVEOUT_INFO 人の文 1→0（「転勤の件無くなりましたので今回は見送りでお願いします」への締め）。お客様が探すのをやめた（断りの語・見送りで・〜が無くなり）時は当てない。今の家の退去の話（探し続ける）への締めは今までどおり block
  - ② DUPLICATE_OF_SENT 人の文 15→ block 6。新しい事を言った番（電話の時間の質問・URL・到着の連絡・数字・画像）は **warning**（スタッフに見せるだけ・下書きは出す）。block と自動の下書きの抑止は了承・お礼だけの番（朱莉の形）だけ。残る6通は人が了承だけの番に同じ文を送った物（9/15 の決まりで止める形）
  - ③ SENSITIVE_CASE 25→19。条件フォームの誤発火は ⑦（10/01）の直しで 0。否決の仮定（〜場合・〜時）と物件1件をやめる文（gm 粉浜やめます・ここはやめときます・谷川ハイツはやめておきます）を外した（sensitive-case.ts）。残り19はキャンセル・否決の本物（＋判断待ちの候補: 今の家の「明日物件解約します」・前の発言の「取り消します」・画像の読み取りの「否決」）
- **気付いた事（他の担当の範囲）**: `audit-final-check-vs-staff.ts --baseline` で人の文に新しく block 5行: COMPANY_FACT_CONTRADICTION 3（「クレジットカード支払いですと分割払いご対応しております」等＝分割の手数料の一文が無い人の文を止めている）・DONE_PRESUPPOSED_WITHOUT_EVIDENCE 2（内覧の後のお礼）・CONFIRM_NO_OBJECT 0.5% 超え。今回の変更ではない
- **費用**: DeepSeek 56回 約 $0.03 ／ Claude（Haiku）2回 $0.005 ／ 漏れ0・止めた0

## 2026-10-02 ⑫ 竹内さんの決定①〜④の実装と確かめ（16〜18巡 DeepSeek＋最後の Claude）— 未コミット
1. **2段の場面**（「それで大丈夫。言い回しも実際のLINEにある」）: `app/lib/two-stage.ts` resolveTwoStage を brain-core に。送れる物が無い時（売上サポに未送付のピックアップ無し・確認の結果無し・見積書無し）は約束の返信（auto_reply）・AIX は送った後に promise:* で立つ。約束を果たす判断（promise:*・signal:pending_pickup・rule:closed_ack_wait・correction:check_already_declared）・申込以降は AIX のまま。本番30日の当て直し 一致 36.4%→47.5%（scripts/audit-two-stage-matrix.ts）
   - 出口: meta.two_stage を残し、auto-reply-policy ⑥-4 で約束の無い下書きは自動で送らない（two_stage_no_promise・本文は変えない）。16〜17巡の2段の下書き 41: 約束なし 5（止めて困る物なし）
   - 元が確認しますの時は「聞かれた事を確認する約束」（募集状況・誰に確認するかは書かない）
   - 夜職のアリバイ会社の質問は確認の約束にしない＝「お仕事面こちらでサポートさせて頂きます」（WORK_SUPPORT_ASK_RE・実送信で「アリバイ」2通・「管理会社に確認」0・在籍確認は外した）
2. **AIX【確認します】をブレインの候補から外す**: finalAix=acknowledge_check → property_check_result（+ack_to_check）→ 2段へ。画面のボタンは残す
3. **おおよその下限**（上限×0.70）: property-brain.implicitRentMin／searchRentMinOf（採点・検索・物件検索のブレインで同じ値・顧客の行には書かない）・/api/property-customers の rent_min_search・拡張 v2.5.65（再読み込み必須・サーバーのデプロイが先・dept_search_tool.md）。1191b1eb は rent_min を外した（50,000→null）
4. **電話は19時まで**: company-facts phone_hours・phone-call.buildCallText「19時までですと何時でもお電話可能です😊！！」・19時より後は受けない・始まりの時刻は書かない
### YUMA
- DeepSeek: 16巡 31/42（74%）・関所 27・物件ピックアップ→返信の外れ 0（前 6〜9）／17巡（流れ 29%・単発 69%＝流れは本番でスタッフがすぐ結果を出した番が多い）／18巡 28/42（67%）・2段の下書き 19 全部に約束（1つは関所が止めた）
- 最後（LLM_TEST_FINAL_CLAUDE=1・変えた場面 23＋流れ 4＋再確認 2）: 2段の場面は約束の言い回しが実送信の形（「〜ピックアップしてお送りさせて頂きます」「募集状況確認させて頂きます！！確認出来次第ご連絡させて頂きます」）。外れはスタッフがその場で結果・見積書を出した番（2段の決定どおりの差）。電話の2場面は AIX【電話をかける】。実送信 2通（YUMA）
- 費用: 16〜18巡 DeepSeek 約 $4.6（再生スクリプト $1.09＋開発サーバ）・Claude 0（漏れ0）／最後の Claude 約 $3.1（ブレイン 41回 $1.60 他・YUMA 以外 0）
- 気付き（未対応）: 下書きの文の途中の改行（「ピックアップして / お送りさせて頂きます」）・「確認しご連絡」と「確認出来次第ご連絡」の重ね・条件を「」で囲む書き方。DB の statement timeout で場面が2つ落ちた（負荷の時）

## 2026-10-02（続き3）SENSITIVE の残り3つ・人の文の止めすぎ・古いテスト3本（竹内「それでおねがい」「改善する方向で」・未コミット）
- **SENSITIVE_CASE**（sensitive-case.ts）: 今の家の解約（同じ発言に探している・入居予定の語があり、解約の文に申込・審査・こちらの契約の語が無い／「今の家」付き）・自分の前の発言の取り消し（目的語の無い「取り消します」で始まり続けて進める語）・画像の読み取りの「否決」（審査結果の通知らしい読み取りだけ見る）を外した。`audit-overfire-three` 25→17。⚠ 前回「画像の否決」と書いた1件は読み違いで、同じ番の後の「審査ダメでしたか？」（本当の問い・今も当てる）だった＝画像の否決の当たりは 365日で 0（先回り）
- **人の文の回帰**（`audit-final-check-vs-staff.ts --baseline`・988通）: block **34（3.4%）→ 25（2.5%）**・回帰 **5行→0**・終了コード 1→0
  - CONFIRM_NO_OBJECT 5→1（上限 0.5% 内）: 確認の文と前の1文の中身の語が会話にあれば対象あり（final-check.ts replyAnchoredConfirmObject の pair・中身の無い語は数えない）。残る1通は「着きました！」→「コーポ平野上町の初期費用確認でき次第お見積書」（物件名が直近の発言に無い）
  - DONE_PRESUPPOSED（viewing_thanks）2→0: お客様がその日の内覧・時間へのお礼・到着に触れていれば免除（action-ledger.ts CUSTOMER_VIEWING_HAPPENED_RE）。残る1通（「こちらのお部屋」・別の語）は前からの物
  - COMPANY_FACT_CONTRADICTION 3: **規則は緩めない**（分割の答えには必ず 3.24%）。監査の側で「意図どおり（スタッフの書き方）」と札を付けて block の数・回帰から外し別に表示（INTENDED_STAFF_STYLE・AI の下書きを測る --draft では外さない）
  - AI の下書き（--draft・701件）: block 57（8.1%）・CONFIRM_NO_OBJECT 5（対象の無い確認約束は今も止める）
- **古いテスト3本**: staff-send-pattern（申込フォーマットの固定文は app/lib/application-format.ts に移った→テストと本番の読み手 customer-sim-staff-run.ts appFormatText の既定の場所も直した＝黙って null を返していた）・auto-search-schedule（9/30 に PC の絞り込みが入って文字列の完全一致が外れた＝コードは正しい・形で見る）・jst-date R2（送った物件の行は c62a54a0 で sent-props-text.ts に移り既に jstMD＝テストの読む場所を直した）
- **テスト**: final-check-overblock-1002 8・final-check-overfire 24・sensitive-case 6・staff-send-pattern 48・auto-search-schedule 90・jst-date 24・tsc OK。YUMA `scripts/yuma-overfire-route-test.ts`（今の家の解約／内覧後のお礼／内覧のキャンセル）DeepSeek 3/3 → 本番の組み合わせ（LLM_TEST_FINAL_CLAUDE=1）3/3
- **費用**: DeepSeek 16回 $0.055 ／ 最後の確かめ Claude 20回 $0.104＋DeepSeek 4回 $0.045 ／ 漏れ0・止めた0・場面の通は id で削除

### 2026-10-02（追記）竹内さんの答え2つ＋⑫⑬で見つかった穴（⑭）— 未コミット
- **絵文字は場面ごとのスタッフの割合で外す**（「スタッフのを基に構成する」）: 14の場面・外す確率＝(スタッフ−AI が元から)／(1−AI が元から)・会話ごとのハッシュ。表（スタッフ／AI 出口の後）: 初回の挨拶 1/1%・謝罪 80/50%（AI 4通）・募集終了 66/67%・断り 48/40%・短い一言 51/53%・質問 32/31%・確認の宣言 33/37%・締め 16/11%・金額 21/12%（🌟✅だけの下書き16%は外せない）・審査/契約 36/38%・電話 40/50%・中 37/39%・長い 24/25%・全体 30/25%（出口の前 10%）。`scripts/audit-emoji-scene-rates.ts`
- **申込フォーマットは AIX で止める**（「AIXで止めておく」）: apply-sub-mode に format（確定の2行の後）→ 画面はフォーマットの形で開く（スタッフが押す）・自動反映は staff_confirm で作らない・autoSend=false・auto-reply-dispatch は記入欄の見出しのある下書きを積まない
- **捏造の検査がお客様の言葉を捏造と読む**: anomaly_scan に [LATEST_CUSTOMER]＋「お客様の言葉の復唱は根拠・新しい言い直しが登録より優先」・出口 fabricated-customer-words（今の下書きの指摘4件で外れるのはお客様のフォームの値の1件だけ・`scripts/audit-fabricated-customer-words.ts`）
- **二重の約束**（確認しご連絡＋確認出来次第ご連絡）: double-confirm-contact（人 1/13,260＝同じ重なり）。**条件の「」**: quoted-conditions（人で変わる 0）。**直さない判断**: ピックアップの2回の約束は人の送信に13通・文中の改行は人の手打ちの6%＝人の形
- **YUMA 最終で見つけた壊れ**: 確定の文を空白なしの「Luxe1308号室」にしたら号室の照合が「xe1308号室」を落として「福島Luお申込み」になった → room-choices.stripUngroundedRoomNo を空白を詰めた形とも照らす（テスト追加・再送で直ったことを確かめた）
- YUMA: DeepSeek 2巡（Claude 0）→ 最後（本番の組み合わせ）で LINE に実送信 7通（申込確定2・支払いの時期・分割・短い了承・内覧調整の候補3つ・申込確定の再送）。確認・ピックアップの約束の場面（一括・言い直し・謝罪）は本番の送信 API がブレインを回し直すため送らず下書きだけ確かめた。片付け: sent_facts 1行・aix_generate_log 3行を id で削除

## 2026-10-02 ⑫ 19〜23巡（穴を見つけて直すの繰り返し・自動返信に切り替える数字）— 未コミット
道具: 場面ごとの自動送信の判定 `scripts/audit-auto-send-readiness.ts --labels=…`（ready/almost/blocked・外れを AIX の仕組みで4つ: ボタン違い／ピッカー違い／確認が要る／文が違う・約束の差は竹内さんの決定どおりの差として別に数える）。再生の行に staff_cp（スタッフのピッカー）を残す。DeepSeek のブレインの読めない JSON は再生の道具だけもう1回呼ぶ（本番は変えない）
### 19巡（DeepSeek・元の45＋新しい単発16＋流れ24）
- 道: 元の45 28/42（67%・落ち4はブレインの JSON）・単発 10/16・流れ 14/24。約束の差を含むと場面ごと 78〜100%
- 新しい穴 3: ①電話の依頼（伏せた番号）を返信にし「今お電話いたします」が関所を通った＝ボタン違い → 入口（伏せ字）＋出口（phone_call_promise で自動で送らない）②2段の約束で内覧の日時のご希望を落とした＝文 → 方向に「他のご希望にも一言」③洗濯機の音を「管理会社に確認」（1件・見送り）
### 20巡（DeepSeek・元の45＋単発9＋流れ24）
- 道: 元の45 30/42（71%・前の巡 67%）・単発 5/9・流れ 16/24
- 新しい穴 4（AIX の仕組みで分けた）: ①電話が終わった後の返事に 電話をかける＝ボタン違い → callJustFinished（本番 62番で押下0）②電話の時刻「掛けても大丈夫」を S5 の待ち合わせ＝ボタン違い → S5 から外す ③アリバイの質問に 保証会社について＝ボタン違い（本番の押下0）→ お仕事面のサポートの返信 ④日時の確定の後の「4時に南堀江で」に 待ち合わせ（スタッフは手打ち）＝見送り（1件）
### 竹内さんの指示（10/02）: 申込の書類は2つ
- YUMA 11:42 の文の出所 = ⑫の再生の場面（申込の後の管理会社の個別の指示の会話）＋手本5行・ナレッジ fa8ab604。入口（手本から外す・fa8ab604 を rejected・元は scripts/backup-knowledge-apply-docs-20261002.json）／会社の事実（※マイナンバーの番号のマスキング・他の書類は挙げない）／出口（自動で送らない）。人の送信 365日で当たる 20通を目で読んで線を引いた（scripts/audit-apply-docs-guard.ts）
- AIX【申込へ】②申込時フォーマット（続き）のテンプレートは2つと一致・※マスキングの1行は無い → AIX のテンプレートは提案の経路で（竹内さんの判断待ち）
### 網羅の表（竹内さん「待ち合わせ場所で待ち合わせ決めるパターンがはいっていない」）
- `scripts/yuma-coverage-matrix.ts`: マス 74・覆い 36（49%）→ 42（57%）。足した場面: 待ち合わせまで行く流れ2（flows-meet1）・確認した（初期費用・保証会社・設備）・申込確定・内覧日指定・全力サポート（scen-cov1）。残り 32 のうち本番で押下0のマスが約20（作れない）
### 21巡（DeepSeek・待ち合わせまで行く流れ2・網羅の場面14・単発5・流れ20・申込の書類の場面1）
- 道: 待ち合わせの流れ 16/25（flow1 は 8/10＝内覧調整→待ち合わせ×2 が合う）・網羅の場面 10/14・単発 5/5・流れ 15/20
- 申込の書類の場面（YUMA 11:42 の場面）: 下書きは関所で止まる（extra_apply_docs）＝自動で送らない。再生の道具も関所で止まる下書きは YUMA に送らないように直した
- 新しい穴 4: ①待ち合わせ場所の約束が残っているのに返信＝ボタン違い（G3）→ promise:meeting で AIX【待ち合わせ】②決まった内覧の日にちを聞き直す下書き＝文（G4）→ 出口で止める ③会話に無い築年数の幅＝文 → 出口で止める ④「契約させて頂きたい」に申込へ＝ボタン違い → 本番 14通で申込は 2＝見送り
- 家賃の万の切り捨て（⑯ の G6）: man-yen.ts に置き換え（AI の材料・画面・グループの通知）
### 22巡（DeepSeek・元の45＋単発21＋待ち合わせの流れ25）
- 道: 元の45 32/42（76%・19巡 67%→20巡 71%→22巡 76%）・単発 18/21（86%）・待ち合わせの流れ 18/25（flow2_t10「13:00〜お願いします」で AIX【待ち合わせ】＝竹内さんの訂正どおり）
- 外れの多くは2段の約束の差（竹内さんの決定どおり）。誤送信の恐れは first_contact_05（条件ヒアリングのフォーム）1件だけ
- 新しい穴 1: 場面の日付のずらしが全角の「9／15」をずらせず過去の日付のまま（再生の道具）→ 全角を半角にしてからずらす
### 竹内さんの答え（10/02）
- ①申込時フォーマット（続き）に※マイナンバーの番号のマスキング＝YES → 提案の経路で登録（aix_feature_suggestions 562287ff・improvement・テンプレート 4b712d16／696d0402）
- ②AIX【電話をかける】は自動送信の候補（一致が線を越えたら）→ readiness に表示（今は ブレイン 3回中 2回一致・まだ）
- ③「契約させて頂きたい」は申込確定にしない（今のまま）
- ④待ち合わせは「追って連絡」ではなく、日にちが決まったら1件目の内覧の物件 → 手本・ナレッジから外す・出口で止める・AIX の先入れを1件目に・viewing-flow の規則（設計知見に記録）
### 最後の確かめ（LLM_TEST_FINAL_CLAUDE=1・直した場面だけ・10/02 夜）
- 電話: phone_17（伏せた番号＋電話して貰えますか）→ AIX【電話をかける】／meeting_date_34（電話の時刻）→ 返信（待ち合わせにしない）・YUMA に実送信1通／thanks_08（電話の後）→ 返信
- other_45（アリバイ）→「お仕事面はこちらでサポートさせて頂きます」・自動では送らない／procedure_11（申込の書類）→「フォーマットのご入力と身分証明書の裏表のみ・※マイナンバーはマスキング」になった（場面は申込の後で管理会社の指示が残り、マイナポータルの行で関所が止める）
- 待ち合わせの流れ: t10「13:00〜お願いします」で AIX【待ち合わせ】（訂正どおり・元のスタッフは「追って連絡」）・t12 も AIX【待ち合わせ】
- flow23_t05（築年数の作り話「築20〜30年ほど」）→ 関所で止まる
- 家賃の相場（松浦さん型「8.5までの家賃で1dkはやっぱりないですよね」・--pc-override で 1DK・なんば梅田・8.5万・ペット）→ 下書き「ペット可・家賃8.5万円以内の1DKですと、築年数は古めのお部屋が中心となり、築30年程・25〜35㎡程が目安となりますが、…ピックアップさせて頂きます」・関所 ok
- Claude 10回 約 $0.39
### 22巡の全件の分類と B の直し（10/02 夜）
- 本当の一致（決定どおり・環境・稀な動きを除く）: 元の45 41/42・単発 19/20・待ち合わせの流れ 20/25（scripts/replay-true-agreement.ts）
- B の直し（本番で線を引いてから）: 内覧調整の出しすぎ＝線を引けず入れない／古いピックアップの約束は送れる物件が無い時に2段（本番の一致 46.8→53.7%）／戻ったお客様へのフォーム＝本番 1/71 で入れない
- 竹内さんの決定: ✅ はつける（templates の ✅ 7行を戻した・元は scripts/backup-templates-checkmark-restore-20261002.json）・🌟 は残す（もともと残す）／申込時フォーマット（続き）に※マイナンバーのマスキング（元は scripts/backup-templates-mynumber-mask-20261002.json・提案 implemented）
- AIっぽすぎる文（22巡）: 「お客様にオススメ」（人 0）・「通信費も節約出来」「朝の身支度もしやすく」・1通の文 AI 5.07／人 3.27・「させて頂き」1.23／0.91

## 10/06 ⑫ 呼び名の固定・複雑な返信（費用の事情）・世帯の変わり目（引き継ぎ）

### 呼び名の固定（あ・「森本様」）— コミット 16f23b5b
- 原因: resolveAddressName が1文字の「あ」を採らず「呼び名なし」→ DeepSeek が「森本」を作った（DB のどこにも無い）。最終チェックは影のモードで止めなかった
- 直し: conversations.call_name（固定）→ スタッフ（人）が冒頭で2回以上呼んだ名前 → 今までの結果 の順（call-name-guard.lockedCallName・address-name-server が staff_called の時に自動で固定）
- 出口: enforceCallName（会話に出てこない「X様／Xさん」の呼びかけを呼び名に直す・無ければ外す）を generate-reply・aix-template-generate に配線。**aix/action/route.ts は ⑰ の持ち物で未配線**（finalize の お待たせの直しの後に enforceCallName(banned.text, familyName, recent texts, [rawName]) を1ブロック）
- 監査 scripts/audit-call-name-guard.ts: AI の文 2,863通中 8通を直す／人の送信に当てると 56/7,337 変わる（取り込み日・初回の呼びかけ）→ 出口は AI の文だけ
- 未: call_name をスタッフが画面で直す UI

### 複雑な返信（見積書の費用の事情）— コミット 16f23b5b
- estimate-explain（報酬なし→スモ割なし・仲介手数料の額・最安値・クリーニングは契約時）をスタッフの実送信の言い方で決定論の文に・AIX 2通目に配線（aix-template-generate）・company-facts cheapest_estimate
- 監査 scripts/audit-property-explanation-gap.ts: スタッフの説明が AI の下書きにも入っていた割合 設備93%・入居可能日83%・ペット86%・保証会社65%・審査57%・クリーニング44%・仲介手数料55%・報酬→割引33%・最安値0%
- 未: aix/action の見積書1通目に cardLine を足す（⑰ の持ち物）・抽出に cleaning_fee・LLM の再生テストは未実施

### 世帯の変わり目で検索の条件を連動（あかり「私一人になるかもです」）— 未コミット
- condition-reading.householdChangeOf / smallerOkOf → household-change.planHouseholdConditions → household-change-server.applyHouseholdChange（webhook の after()・履歴 p4・帯 auto）
- 一人→二人入居・同棲・カップル・ルームシェアの節を外す／二人→二人入居可を足す／ペットを手放す→ペットの節を外す／家族が増える・小さくて大丈夫で間取りがある→帯で知らせるだけ／小さくて大丈夫→floor_area_min と「広め」を外す
- 帯に「二人入居」「同棲」「ペット」「単身」の語を書かない（property-brain.detectConditionWants が additional_conditions を読む）
- 監査 scripts/audit-household-change.ts（365日 10,349通）: 当たり7通・全部正しい・これまで条件に届いた 0/7
- あかりは竹内さん承認で適用済み（scripts/apply-household-akari.ts --apply・preferences「二人入居可・トイレと風呂別・独立洗面台」→「トイレと風呂別・独立洗面台」・戻すは条件の画面）
- 候補（未適用・承認待ち）: 9e04d916（6/4「別れたので別でお家探したい」・その他に二人入居可が残る）

## 10/06 最終チェックの点検（竹内さん「最終チェックちゃんとできているのか・要否の判定甘くなっていないか・抜け・足りないクエリ」）— 未コミット

監査: `npx tsx --env-file=.env.local scripts/audit-final-check-coverage.ts --since=2026-09-10 [--detail]`（読み取りのみ・LLM なし）

### 今の最終チェックの一覧
- **返信の下書き（generate-reply）だけ**が runFinalCheckGated → 決定論＋LLM 3パス（rule_check Haiku・anomaly_scan Haiku・context_check Sonnet）＋捏造の照合（Haiku）＋書き直し（Sonnet）＋差分の再検査（Haiku）＋直らなければ作り直し1回。後処理の後に決定論だけもう一度（postDet）。
- AIX（aix/action・テンプレ・adapt）は LLM の最終チェック無し。出口の決定論（作業メモ・お待たせ・呼び名・絵文字・お客様呼び・状態と逆の文の send_hold・即入居・ピックアップの食い違い・送信前の〇〇止め）。
- スタッフが直した文は再チェックしない（check-reply は呼び出し元が無い）。センシティブは書き直し無し。要否の判定（FINAL_CHECK_GATE）は影の運用で本番 skip 0回。

### 数字（9/10〜・YUMA を除く）
- 掛かった割合: 返信 81.7%（291/356）・AIX 0%（881件）
- 道ごと（そのまま送った率）: 指摘なし 39.3%（56）／文体だけで書き直さない 36.9%（65）／書き直した 18.6%（59）／**事実の warning が残り書き直されない 29.7%（91＝31%）**／block 残り 28.6%（7）
- AIX に返信用の決定論を当てると 22.9% が block だがほぼ誤発火（スモラなら…節約・募集中となります）＝AIX には返信の規則を当てない

### 見つけた穴と直した事
- **書き直しを採らなかった理由が記録されていなかった** → CheckResult.revision_dropped／finalCheckGate.revisionDropped（budget・no_passable・revision_failed・banned_word・await_block・confirm_promise・recheck_unverified/block・warn_worse・new_warn_type・evidence_kept・no_improve）。本文・判定は不変。10/06 以降の下書きで ② に出る
- **FABRICATED_NAME が担当者の名乗り「鈴木と申します」に付く**（17件中6件）: 出力例6が「鈴木様」を誤った名前の例にしていた → 例を佐藤様に・担当者の名前を anomaly_scan に渡す・名乗りだけの引用は外す（final-check-staff-name.ts・本番の引用17件で外す6／残す11）
- し→角田の壊れは LLM が5回見つけて5回とも warning で直らなかった → 名前の担当が NAME_INSIDE_WORD（決定論 block）にした

### 入れなかった物（竹内さんに相談）
- **MISSED_QUESTION は一度も書き直しに渡らない**（引用＝お客様の質問・書き直しは「引用が本文にある指摘」だけ）。290件中 19件・直して送った 68%。直すと書き直しの LLM（Sonnet＋Haiku）が増える（推定 1日 $0.04 程度）＝ DeepSeek で試してから
- RULE_VIOLATION の「Brain判定…言及がない」等、本文に無い引用の指摘を画面から外す案 — FABRICATED_PROPERTY の本物（1LDKS→1LDK の写し違い）も本文に無い引用で出るので一律には外さない
- AIX の数字の照合（資料・入力に無い家賃・退去日）: AIX の文を使った 845件中 125件（14.8%）でスタッフが数字・日付・号室を変えて送った（物件確認した募集中で退去日 11/30→10/30 等）。多くは文体の削り。次は種類ごとに目で読んで線を引く

## 10/07 訴求のタイミング（申込＝お部屋を抑える／内覧の誘い／入れない）— 未コミット
竹内さん（R 10/05 16:46「ごゆっくりご検討ください！！ お気に召されましたらお申込みしお部屋抑えさせていただきます！！」・チンシャン 10/05「いいですね！」に AI は見積書の約束だけ）
「どのタイミングでお部屋抑える／内覧誘導しているか…足りていない部分はブレインにあるのか」。

- 純関数 `app/lib/appeal-timing.ts`（場面×お客様の反応×部屋の状況 → apply/viewing/none × must/suggest/avoid・実送信の形の1文・率）。テスト `app/lib/__tests__/appeal-timing.test.ts`（R・チンシャン・uran.・退去予定の実物）
- 監査 `scripts/audit-appeal-timing.ts`（LLM なし・6/1〜・`EX=scene|customer|kind`・`EXV=avoid|suggest`・`EXTRA=1`・`STATS=1` で APPEAL_STATS を作り直す）／YUMA `scripts/yuma-appeal-timing-test.ts`（`NO_GEN=1` でブレインだけ）
- 数字（人の手打ちの返信 1,527番）: 訴求は 133番（申込 50・内覧 83）＝9%・締めに 110。どの場面も過半数にならない（例外 見積書後×前向き×空室 8番で内覧 75%）＝返信では材料。「入れない」の判定 855番でスタッフも入れていない 95%
- 申込を選ぶ状況: 退去予定（まだ見られない）・すぐ来られない（予定・出張・遠方）→「お部屋抑えた状態でご内覧」／内覧の後／見積書の後の検討／他の申込・1部屋のみ（検討・了承）。それ以外は内覧
- 必須は「前向き（評価）×今ご内覧頂ける部屋 → 内覧」だけ（竹内さんの指示＋75%）。ブレインの決定論の方向（2段の見積書の約束など）にだけ1文足す（withAppealDirection）
- 配線: ブレインの user 側に材料（brain-core `appealTimingText`・meta `appeal_timing`）／generate-reply は申込の材料の欄（applyReadinessNote）に1行／AIX の2通目 CTA は退去予定なら内覧→申込（aix-template-generate `adjustCtaForRoom`）。`APPEAL_TIMING=off` で全部止まる
- 範囲が閉じたお礼の番（ack-topic-scope の closedNonPropertyTopic・内覧/お部屋の語が無い時）は入れない（uran.）
- チンシャン: ブレインは「気に入った→見積書送る」（実送信の評価の番 24 で見積 7・内覧 4）→ 2段の見積書の約束で方向に訴求が無かった。最終チェックの指摘1件は ai_draft_check が次の下書きで上書きされて中身は残っていない
- generate-reply の検討中の方向（isThinkingMsg）は「お申込しお部屋抑え を必ず入れる」と「申込誘導は絶対禁止」が同じ文にあり、扉の文が「いつでもご連絡ください」に逃げる（R の AI の下書き）→ 材料の文で「扉の文は申込誘導に当たらない」と明記（方向の文そのものは触っていない・竹内さんに確認）
- テスト費用（10/07）: DeepSeek 14回 $0.065・Claude 4回 $0.302（ブレインのみ・場面ごとに1回）。開発サーバは別の next dev（3200・印なし）が .next の鍵を持っていて起動できず、返信の下書きの HTTP テストは未実施

## 10/07 ブレインの費用の3つの手（回数・場面ごとのモデル・キャッシュ）＋申込以降を軽くする — 測定と、中身の変わらない2つの実装
竹内さん「この3つもはかって！！質は絶対に落ちないようにする必要があるので…設計知見と協力して徹底的にYUMAでテスト」「申込以降の会話で毎回動いているブレインの分析（月 約$50）を、軽くする」。
- 今（本番 9/23〜14.5日・DB 単価）: brain_fresh 1,106回 $51.8＝1回 $0.047・30日 $107。素の入力44%・5分書き15%・1h書き12%・読み17%・出力12%（`scripts/audit-brain-cost-levers.ts`）
- ①回数: お礼・了承だけの番は申込前の12%だけ。LLM を回さず前の番の判断／いつも返信で代えると道の一致が下がる（ack_other 56→22%・約束の後のお礼で2段の AIX を11番落とす）＝入れない。
  連投の途中の呼び出し: YUMA 19番×3回（`scripts/yuma-cost-burst-test.ts`→`audit-cost-burst-score.ts`・DeepSeek 241回 $1.74）で、途中の判断の後の状態は連投の前と57回とも同じ＝最後の判断の入力は同じ・道の一致 63%→63%（差 0pt±5）。削れるのは送る前に次の発言が来ていた2%（月 約$2）だけ＝未実装（並走の合流の作りに触るので費用に見合わない）。6時間後の見直しは残す（20番で下がる0・上がる1）
- ②場面ごとのモデル: 申込前の単純な場面は月 約$12＝Haiku でも月 約$6。再生の DeepSeek はお礼の場面で本番 Sonnet より −21pt（`scripts/audit-brain-model-by-scene.ts`・3巡目の再生 83番×6回を流用）＝**申込前は入れない（確定）**。Haiku の数の比べ（Claude 約$10〜15）は今は行わない（スクリプトだけ `scripts/yuma-cost-model-pilot.ts`）
- ③キャッシュ（実装・中身は1文字も変わらない）:
  - 会話専用ブロック A/B の5分の印は 974回書いて61回しか読めない → 温めのスイッチが ON（mode=on）の時だけ印（`cache-warm-switch.convBlockMarkEnabled`・`buildConvBlocks` の mark・brain-core から渡す）。月 +$2.4。戻す: `BRAIN_CONV_BLOCK_MARK=always`
  - 朝9時の夜間見送りの明けに brain-sweep が3本並べて流し、冷えた system 41.6k を2〜3本が重ねて書く（14.5日で15回 $2.3）→ 冷えている時（最後の本物から55分以上）は1本目だけ先に流す（`brain-warm.sweepRunFirstAlone`・brain-sweep）。月 約 +$4.8。戻す: `BRAIN_SWEEP_FIRST_ALONE=off`
  - アクション別ルールを会話をまたいで共有する並べ替えは推定21組に割れて月 +$5〜−$4・場面で絞る案とぶつかる＝入れない（`scripts/audit-brain-cache-reorder-sim.ts`）
- 申込以降（`scripts/audit-brain-post-apply.ts --group=post|moved`・読むだけ）: 申込へを押した後の brain_fresh 月 $50 のうち、**本当の申込中・審査中（applying/application/screening）は月 $24**、残り月 $27 は審査落ち等で提案中に戻した会話（切り替えの期間＝今まで通り回す）。
  申込中の 58番: スタッフが AIX を押した21番・ブレインの AIX が当たった10番。軽くする形: (a) 否決・取り消し・クレームだけで回す＝月 $3 だが当たり7/10を落とす／自分で書いた質問・お部屋も足す＝月 $18・当たり2/10を落とす＝入れない (a') 書類の画像・ファイル・申込フォームの記入だけを見る呼び出しを回さない＝月 −$2.4・道の一致 23→23・切り替えの取りこぼし0（未実装・竹内さんの判断待ち）(c) 申込中は DeepSeek に渡せない＝Haiku だけ（未検証・月 約 −$12 の見込み）(d) 申込中は会話が数日続き10分以内に次の発言が来た途中の呼び出しは166回中46回だけ。審査落ち→別物件の切り替えの番は27（申込中5・戻した期間22）で、どの形でも取りこぼし0
- テスト費用: DeepSeek 291回 $2.33（2回の実行の合計・1回目は PC の停止で3番で落ちた）／Claude 0回／YUMA 以外 0。YUMA の条件の行は控えから戻した・costburst- の行は残り0
- 設計知見: 「ブレインの費用の3つの手は本番の記録で先に天井を測る」「【汎用】同じ前置きを並べて流すと冷えた時に並んだ本数ぶん書き込む」「申込以降のブレイン『月$50』の半分は審査落ちで提案中に戻した期間」

## 10/08 毎週の学習の窓 7〜14日→30日（竹内さんの決定の2）— 未コミット
- 共通の純関数 `app/lib/learning-window.ts`（テスト `npx tsx app/lib/__tests__/learning-window.test.ts`）: 新しい7日を先に上限まで＋前の23日は別の上限／札【新しい7日】【前の23日】／数え方 新2点・前1点・「N件以上」は 2N−1 点／件数の線は旧の窓の長さにならす
- weekly-learning chunk1（7→30・新40＋前20・⭐→古い順は保つ・metrics の週の集計は7日のまま）／aix-weekly-learning（編集差分 7→30・新12＋前6・線3点／線引き 14→30・14日あたりにならした件数／パターン 7→30・新10＋前4・線5点）／prompt-candidate-gen（7・14→30）／auto-star-winners・auto-analyze-losers（14→30・新しい方を先に）
- 戻す: `LEARNING_WINDOW_30D=off`（全部）・cron 名をカンマで並べるとその cron だけ／`LEARNING_WINDOW_DAYS=N`
- 費用の見込み: weekly-learning chunk1 $0.06〜0.09→約$0.12・aix-weekly-learning $0.25→約$0.39（Opus 6〜9回→約12回）・他3つは今0円（材料が無い）。全部で月 +約$0.8。時間は各 300秒の内側（最長見込み 約150秒）
- 入れなかった: corpus2skill（6週連続 inserted 0・parse_errors 3〜7＝先に直す）・update-template-suggest-quality（GET が無く cron が 405 で動いていない）・eval-winning-pattern（評価の付け直しで窓の学習ではない）・design-knowledge／calc-aix-attribution／週の metrics（週の区切りの集計）
- 見つけた事: 回答済みの AI 質問は 8/12 から0件（pending 178）＝prompt-candidate-gen は毎週空振り／closed_lost の会話は0件／aix-weekly-learning は aix_action の完全一致で property_check_result_available・property_send_new_arrival 等の枝の名前を学んでいない／weekly-learning chunk3・4 は max_tokens 1000 で毎回切れている

## 10/08 竹内さんの決定 3・6・8・11（ブレインの窓20通／内覧日調整の物件を選ぶ欄／AIX の挨拶の数え方／端末の印）— 未コミット
- 3 ブレインの窓 15→20通（毎回・差分とも）: `app/lib/brain-msg-window.ts`（戻す BRAIN_MSG_WINDOW=15）。監査 `scripts/audit-brain-window.ts`: こぼれる判断 7.0%→2.5%（窓25なら0.3%）・+約380字/回＝月 約+$2 の見込み
- 6 AIX【内覧日調整】の物件を送った物件から選ぶ（複数可・「、」でつなぐ）→ aix_usage_logs.property_names（候補と同じ物だけ）→ property-thread の viewing_offered。`viewing-property-candidates.ts`（splitViewingNames・toggleViewingNames・pickedViewingLabels・preselectViewingInvite）・AixModal。戻す NEXT_PUBLIC_VIEWING_INVITE_MULTI=off
- 8 AIX の挨拶の「今日もう送ったか」を返信と同じ会話文だけで（aix/action の staffMessagedToday・aix-template-generate の staffSentToday）。`daily-greeting.aixGreetingTalkOnly`（戻す AIX_GREETING_TALK_ONLY=off）。監査 `scripts/audit-aix-greeting-day.ts`: 8/8〜 1,521押下で変わるのは11（0.7%）
- 11 端末の印: 画面の帯 `StaffDeviceWriterBar`（管理者（竹内さん）／スタッフ（従業員））→ POST `/api/staff-device` が staff_devices.writer を付け、その端末の送信（sent_device_id）を埋め直す。戻す NEXT_PUBLIC_STAFF_DEVICE_PROMPT=off。10/08 時点で端末1台（iPhone・46回・51通）が印なし

## 10/08 見張りの判定の埋め戻し（竹内さんの決定 10/08 の1「過去1〜3ヶ月分埋めて場面ごとの一致率を1ヶ月単位で」）— 未コミット
- 番1行の判定を `app/lib/line-watch-turn-eval.ts`（evalWatchTurn）に切り出し、毎晩の cron（line-watch-eval-server）と埋め戻しが同じ関数を通す（前後で cron の dry の判定・理由は同じ）
- 埋め戻し `scripts/line-watch-backfill.ts`（既定 dry・`--apply`・`--compare-live` で控えと校正・40日以内の番は `--readers-deployed` が要る）／材料と決まり `app/lib/line-watch-backfill.ts`（テスト `app/lib/__tests__/line-watch-backfill.test.ts`）
  - 番は10巡目の正解の表と同じ切り方（申込以降は入れない）・AI の案は ai_reply_examples(line_reply) の ai_draft（返事のまとまりの文の送信時刻に合う物・前の番の下書きのままは使わない）・ブレインは brain_decision_logs（9/05〜）
  - 材料の無い所は na（`guardBackfillJudgement`・元は bf_raw）。手本の ai_draft が空でも画面が AIX の時に隠した事がある → snapshot があり draftHead も空の時だけ「下書きは無かった」
  - 印は `verdict_detail.backfill`（列は足していない）。解禁の線 sceneStats・自動返信の関所 watchAixMatchRates は印で外す。created_at/updated_at は番の時刻・evaluated_at/judge_version/final 入り＝cron は読み直さない
- 足した行: 7〜8月 525（7月 220・8月 305・LLM なし $0）。9月 747 は読む側の新しい版（sceneStats・watch-aix-match・auto-reply-readiness）が本番に出てから `--readers-deployed` で足す（古い版は35日・30日の窓で外さずに数える）
- 月ごとの表 `scripts/line-watch-monthly.ts`（読むだけ・`--group=src|brain|writer`）。同じ作り方の一致率: 7月 51%・8月 54%・9月 55%（足す前の dry）・10月 56%（控えのある番に当てた値・控えそのものは 43%）
- 校正: 10/01〜10/07 の控えの番 162 で、両方数えた 102 番の判定が同じ 100。埋め戻しは「スタッフが AIX を押し手本が無い（text_but_aix 12）・2段の約束（4）」等を数えられず、高めに出る
- 設計知見「見張りの判定の埋め戻しは cron と同じ関数を通し、材料が無い所は na・印は verdict_detail.backfill で今の線から外す」

## 10/08 竹内さんの答え 15・16・19・20（申込到達率の改善案1〜6／学習の抜けを自動に／設計知見の整理／CLAUDE.md の引き方）— 未コミット
- 15 申込到達率の厳密な数え方（application-reach.ts computeReachStats(strict)・buildReachNote(strict)・戻す REACH_STRICT=off）: ①判断から30日たった物だけ・届いた＝30日以内に申込（片側の打ち切りをやめた）②実際に送った AIX（outcome_events aix_sent の decision_id で結ぶ・無ければ返信）③案件は場面×段階ごとに最初の判断1つ ④確定の審査落ちは届いた・理由不明の切り替えは外す ⑤guard:first_contact は外す ⑥線10＋95%の幅（Wilson）が重ならない組がある時だけブレインに渡す（幅を添える）。監査 `scripts/audit-application-reach.ts --strict --min=10`: 10/08 の台帳で線を超える組 旧5→厳密0（＝今はブレインに何も渡さない・30日たった判断が 9/05〜9/08 の分しか無いため）
- 16 学習の抜け（人の手を待たず cron の中で回す）:
  - ☆を申込に届いた会話にも（auto-star-winners・auto-star-applied.ts・最初の申込より前の返信だけ・戻す AUTO_STAR_APPLIED=off）。直近30日 30会話・未☆の候補 259
  - weekly-learning chunk3・4 の出力切れ（max_tokens 1000 で毎週0件）→ 3000／4000＋切れても完結した要素だけ拾う（json-array-salvage）。戻す WEEKLY_LEARNING_JSON_SALVAGE=off
  - aix-weekly-learning の編集差分が枝の名前（property_check_result_available 等）を学んでいなかった → 元の AIX に寄せる（aix-branch-match.ts・戻す AIX_LEARN_BRANCHES=off）
  - AI 質問（ai_feedback_items）: prompt-candidate-gen の最初に、待っている knowledge_gap・prompt_ambiguity を設計知見（P0/P1）で DeepSeek に答えさせ、決まりがはっきり答えている物だけ status=auto_answered（ルールは直接変えない・候補は承認待ち）。aix_pattern は7日で閉じる（aix-weekly-learning が編集差分から学ぶ）。feedback-auto-answer(.ts/-server.ts)・監査 `scripts/audit-feedback-auto-answer.ts`・戻す FEEDBACK_AUTO_ANSWER=off。10/08 の試し: 20問中答えられる0（残りはフレーズの confirmed 昇格の質問で決まりに無い＝推測しない）・aix_pattern 11を閉じる対象・DeepSeek 19回 $0.005
  - 失注を負の正解にしない を auto-analyze-losers にも（LOST_AS_NEGATIVE=on で旧）。成約の重み＝申込の2倍（WIN_CONFIRMED_WEIGHT 既定1）・日付の無い約束は60日 は実装どおり
- 19 設計知見: フリーレント（e99b6362・dedae5ed→2205372b・89c7f282）・周辺全域（0748b19d→7e9f2b33）・遠い先の入居（900059a6・22c7e985 は残す）を入れ直し／上書きの候補 39組（約30組）から本文を読んではっきり上書きされた13行を退役／文字化け11行を当日の記録から UTF-8 で入れ直し退役（原因＝PowerShell 5.1 の Invoke-RestMethod に文字列の本文→Latin-1。kb-insert が文字化けを断る・週の整理が要確認に出す mojibakeFields）／DeepSeek に渡す伏せ: LINE の表示名・呼び名は渡す・申込フォーマットの記入欄（氏名・フリガナ・生年月日・現住所・勤務先・緊急連絡先 等）は伏せる（maskForLlm・戻す KB_LLM_MASK_FORM=off・kb-priority は表示名を伏せない／旧は --mask-line-names）／場面:その他 は今のまま（札の無い P0/P1 3行に付けた）
- 20 CLAUDE.md の「参照方法」に細部を確かめる時の手順①〜⑥を1行で足した

## 10/08 本質の実装（この番の本質＝turn-contract を返信の最上位に・竹内さん「ブレインが本質判断も一任できているか」Q1〜Q12・Q-A〜Q-D）
- 調べ: 不一致 194番を1番ずつ（中身の差 112番）＝ブレインの読み違い A≒41／ブレインは正しいのに別の層に負けた B≒34・D≒15／材料が届かない C≒20。人の当たり前の抜け: 頼まれていない約束 27・先に答えない 21・繰り返し 17・気持ち 11・出し切った後の再ピックアップ 7 等（scratchpad r12/r13）
- `app/lib/turn-contract.ts`: ブレインの turn_contract（依頼ごとの答え方 返信／約束／AIX／触れない・先に答える・閉じる番・言わない事・気持ち）＋request-ledger の一覧（落とせない）＋もう言った事（reply-style-r11.repeatCandidates）＋決まった事（台帳の内覧）。
  - 生成: 【🧭 この番の本質】を場面と返信方針の一番上・型の方向は「形だけ」・brain-specific-note は出さない・11巡目の noRepeatNote は本質がある時は出さない（二重にしない）
  - 確認の約束の関門: applyContractToConfirm（本質に promise が無い→書かせない／ある→許す）＋confirmation-context の一般的な事（虫・換気・二人で住める・内覧の所要時間）は確認にしない（CONFIRM_ANSWERABLE）
  - 最終チェック: 本質に反する中身を足させる指摘（閉じる番の WE_DO/締め/往復の要素・本質に無い確認の約束・AIX/触れない項目への MISSED_QUESTION）は書き直しに渡さない・Brain 判定の注記に本質・書き直す前の文を pre_revision_text と tag final-check:revised に残す
  - ブレイン: brain-core の出力に turn_contract（BRAIN_TURN_CONTRACT_FIELD・RULES）・digest に tc（"3:r1p1a1n0:c"）
  - 戻す: TURN_CONTRACT=off／TURN_CONTRACT_BRAIN=off（ブレインの出力・指示）／TURN_CONTRACT_CONFIRM_GATE=off／TURN_CONTRACT_FINAL_CHECK=off／testFlags.turn_contract
- 出し切ったら AIX【全力サポート】が主・物件の AIX は2つ目（`search-exhausted.ts`・印＝「全てピックアップさせて頂きました」「全て確認させて頂きましたところ」・新着待ちの約束・全力サポートの送信／「全てピックアップしてお送りさせて頂きます」は印にしない／戻す SEARCH_EXHAUSTED_ZENRYOKU=off）
- AIX の中身の関所（`aix-content-gate.ts`・aix-catalog の staffOnly を物差しに・下書きの文→ボタン×ピッカー）: 自動送信を止める（auto-reply-policy ⑥-2b）＋記録 tag turn-contract:audit。本文の書き換えは監査で誤削除0の型だけ（今は0型）。監査 `scripts/audit-aix-content-gate.ts`（竹内さんの手打ち 124/1,785 当たり＝ほぼ本物・AI の下書きの当たりの 7割はスタッフも同じ事を送っていた）。戻す AIX_CONTENT_GATE=off
- 会社の事実: company_profile（蓮産業株式会社・瓦町3-4-10 日宝御堂ビル5階・本町駅・聞かれた時だけ）・ブランド別（スモラ＝最大2,980円＋前家賃・TikTok 掲載の物件／イエヤス・ギガ＝最大額の決まり無し・最大限割引の御見積書で）・イエヤス・ギガの会話はスモラの案内を打ち消す1行（brandCostOverrideNote）。line-reply-prompts の「参考例の会社名を引用しない」は自社名の質問に効かない。戻す COMPANY_FACT_PROFILE=off・COMPANY_FACT_BRAND=off
- 永久ルールの札（Q12）: 返信生成だけ【永久ルール（安全の線・最上位）】6本／書き方の永久ルール7本は【AI学習ルール（書き方の決まり・形だけ）】へ（final-check-rules で core にならない）。is_permanent は変えない。戻す PROMPT_RULES_SAFETY_TOP=off
- 学習ルール: rules_fix.sql（10/08 11:03Z 調整役が流した・書き換え5・無効6）。prompt-r11 の DROP_LINES は旧の文だけに当たる（書き換え後は通る・テストで固定）
- 竹内さんの型（`takeuchi-reply-form-r13.ts`）: 検討中は誘わず閉じる（CONSIDERING_CLOSE・10/07 の扉の1文の決定を上書き）／了承だけ（了解です）への3行の注記／何卒の注記（歯止め＝問い・ご査収・事実の終わりには付けない）／何時でも＝当日・申込・時間の範囲、それ以外いつでも（ITSUDEMO_R13）／手がかりの無い「さん達」→「さん」（SANTACHI_R13）／人生の出来事は新しい状態に合わせて確かめ直す（customer-situation-r11 の life）。戻す TAKEUCHI_FORM_R13=off
- 遠い先の入居: 入居まで180日以上（FAR_MOVE_IN_TWO_MONTH_DAYS・根拠は実送信5件＝2〜3ヶ月先4件は1ヶ月半前・17ヶ月先1件だけ2ヶ月前・間の実例なし＝竹内さんの案「半年以上」）は「弊社では2ヶ月前から…」＋入居の2ヶ月前の月の1日に連絡の約束（カレンダーが読む形）。戻す FAR_MOVE_IN_TWO_MONTH=off
- 10/09 追加（調査の担当 audit-brain-interference の邪魔の型・刺さりの担当の穴・RAG）:
  - 確認の関門: 見積・ピックアップの約束は「確認」の約束ではない（isConfirmPromiseAsk・内覧日調整の AIX も）＝「初期費用・募集状況確認させて頂きます」への置き換えを止める・全 source に当てる（staff_confirm_promise も）
  - 自動の指定（募集状況確認中・受け身モード）は本質がある時は材料の注記（replyHint＝全ルールの上書きにしない・TURN_CONTRACT_AUTOHINT=off）
  - AIX の関所が本質の約束の文を消さない（contractProtectsSentence・金額/結果の言い切りは消す・TURN_CONTRACT_PROTECT=off）／フィードバック再生成に本質に反する指摘を渡さない（ESTIMATE_NO_TRIGGER・提案への UNPROMPTED_PROPOSAL 等）
  - 出口の差し込み（初期費用の一文・連絡の日・ポータル）は閉じる番・言わない事で止める（TURN_CONTRACT_POSTPROCESS=off）
  - 本質がある時はブレインの方向を型より上に1行（記録 [turn-contract:direction]）／優先順位の宣言と絶対原則の札に本質（静的・1回だけキャッシュ書き直し）／「全生成ルールを上書き」の塊は形だけ
  - brain-core: 決定論の規則で AIX が外れたら本質の aix の項目を promise に（reconcileTurnContractWithAix）・meta.llm_raw と digest の la（LLM の AIX）・ds（判断の出どころ）・BRAIN_ACK_TO_CHECK=off
  - 試験の14問（10/09）: turn-route-guards.ts（探す依頼でない番の物件の AIX→返信・内覧を頼んでいない／決まった内覧への追加／〇日以降の内覧調整→返信・TURN_ROUTE_GUARDS=off）・出し切りは地名を言った番を外す・test-replay-floor に deal_outcomes／outcome_events／conversation_stage_history
  - 古い判断: 控え（last_brain_meta）が今の発言を見ていれば本質に使う（TURN_CONTRACT_LASTMETA=off）／ブレインが返信を選んだ番は [AIX誘導中] で本文を消さない（TURN_CONTRACT_KEEP_DRAFT=off）
  - 提案（proposals: 抑える・オンライン内見・撮影）を本質に・段階/撮影の前提の指摘で消させない
  - 出し切り: 印に「ピックアップさせて頂きました」「募集に出ました」・AIX の物件の送付を足し、絞り込みは出し切ったまま（広げた時・条件のフォームだけ取り消す）・2段の pickup の約束にした番にも当てる
  - RAG（返信の経路）: 手本のお待たせを外す・お待たせ/夜分の言い回しのナレッジを渡さない・上位8件の前に同じ文を落とす（RAG_REPLY_CLEAN=off）
  - 10/09 竹内さんの答え: 「全力でサポート」の後の何卒＝初回は続ける（竹内さん 64%）・それ以外は続けない（27%）（nanisotsuNote）／その日最初でも了承・お礼だけの番は挨拶を必ずにしない（GREETING_SKIP_ACK_DAILY=off）／出産・家族が増える時は広さ・間取りを聞き直す（FAMILY_GROWS_NOTE）／遠い先の線は180日で確定／AIX の夜分は送る時刻が JST 21時以降かだけ（AIX_NIGHT_BY_TIME=off で旧の90分）・返信には付けない（今まで通り）／何時でも・いつでもは今の決まりで1週間見張る

## 10/09 Claude Code にあってツールに無い力（2. 画像を見る → 1. 必要な材料を引く → 3. 書いた後に事実と照らす）
- 2. 画像: お客様の画像は line-webhook が Haiku の Vision で1回だけ読み、messages.text に「[画像] 【見出し】＋書き起こし」として保存済み（9月以降に読めなかった物は 0）。brain-core の history と generate-reply に全文が届いている＝新しく作らない
  - 量った（scripts/audit-image-turn-reach.ts・60日）: 竹内さんが返した画像の番 50・返事が画像の中身に依った番 20・画像だけが出所 17。ブレインに画像の語が出た 6/7・下書き 7/11。外れは判断（見積書送る／物件確認した の選び方）で、材料の届き方ではない
  - 支払いの控え（払込受領証・振込完了・ご利用明細）は見出しだけ保存（氏名・携帯・口座が全6件に残っていた）・残す書き起こしの携帯番号は伏せる（image-label.ts・IMAGE_PAYMENT_DROP=off／IMAGE_MOBILE_MASK=off）。既存6行の UPDATE は案（本番に未適用）
  - webhook_image_vision の記録の穴は無かった（9/29 に名札を付ける前は action=null で記録されていた）
- 1. 材料を引く: 道具を持たせる（a）・2段（c）ではなく、決定論で先に引く（b）にした（試験の不合格 47 のうち材料が束に無かったのは2番だけ＝q064 資料の設備・q053 管理会社に確かめた退去日）
  - app/lib/turn-referent.ts: 主語の抜けた発言の物件（直前の送信が1件 → こちらが最後に出した束が1件（その後にお客様が名前を出した物件があればそちら）→ お客様が最後に名前を出した物件・決まらない時は候補を送った順で）。property-thread の台帳の文（ブレインと返信の両方）に出す・turnTargets には入れない（PROPERTY_REFERENT_FALLBACK=off）
  - property-thread の読み取りの名前の化けの直し（片方が画像の読み取り・号室とシリーズが同じ・括弧を外した近さ 0.65 以上→同じ部屋・表示は打った名前・PROPERTY_THREAD_OCR_REPAIR=off）／挨拶・ポータルの一覧の見出しを物件にしない
  - 実データ（scripts/audit-turn-referent.ts・主語の抜けの正解56番）: 1件で正しく指す番 10 → 27・外れ 10 → 9・候補で渡す 7番（全部に正解を含む）
  - 試験: 型「主語の抜け」q082〜q087（spec の property＝正解の建物）・current_property の採点（brain-exam-score.judgeCurrentProperty）
- 3. 事実の照らし: app/lib/draft-fact-grounding.ts（日付・時刻・号室・物件名・設備を抜き出し、会話・送った資料・AIX の記録・見積書・内覧の予定・会社の事実と照らす）。canAutoReply ⑥-3c で自動送信だけ止める（本文は変えない・DRAFT_FACT_GROUNDING=off／_KINDS）
  - 線（scripts/audit-draft-fact-grounding.ts・90日）: 下書きの根拠なし 11件は全部作り話（作った内覧の候補日・入居可能日）＝誤検知 0。既定は日付・時刻・号室・物件名。設備は記録だけ
  - 巡1（10/09）: P0 の基本（スタッフしか分からない・確認の要る事は AIX・返信は約束まで）を BRAIN_TURN_CONTRACT_RULES の一番上に／出し切りで全力サポートにした番は方向と本質も新着待ちに（exhaustContract）／オンライン内覧の日時の了承は待ち合わせ・内覧調整にしない（onlineViewingAck）／内覧調整の歯止めを最後にも／出し切った後の条件の追加に返信を選んだ番も全力サポートへ／下書きの tpo_debug に ungroundedFacts・turnContract・aixContent の印
  - 巡2（10/09 竹内さんの答え）: 「全力でサポート」は初回だけ（竹内さん 初回 73%・ピックアップの約束 28%・新着待ち 16%・審査 6%・見積/内覧 ≈0%・reply-context resolveCloser・ZENRYOKU_FIRST_ONLY=off）／検討しますの扉＝確認の結果・見積書の後は申込の一言・詳細の直後は内覧の案内だけ・それ以外は閉じる（consideringDirectionFor）／退去予定の部屋の内覧（退去日が資料で分かる）は AIX のまま（VIEWING_VACATING_REPLY=on で旧の返信）／ブレインのプロンプト②'「審査の通りやすさ→物件確認した」を「返信でサポート宣言・独立系中心に探す」に／友だち追加だけで条件の無い初回は条件ヒアリングを guard:first_contact で消さない（FIRST_CONTACT_KEEP_HEARING=off）／見積の AIX を費用の語が無い・まだ送っていない物件の費用で返信に（estimateToReply）／保証会社の種類を条件として言った番は探す約束（guarantorAsCondition）／お礼・了承だけの番は出し切りの振り替えをしない／選択肢を増やす言い方は広げる側

## 10/13 最終チェックの「直す・直さない」をブレイン基準に（竹内さん「指摘のアナウンスでブレインが正しいが、実際の文が修正されていないことが良くある」）— 作る人・区切り1
- 原因（final-check.ts runFinalCheckWithRevision）: 書き直しに渡すのは引用が下書きに「そのまま」ある指摘だけ。検査は「…」の省略・「」の二重・「顧客メッセージ: X / 返信: Y」・「Brain指示には〜と明記されているが実返信に言及がない」と書くので、ブレインを根拠にした指摘ほど渡らない。書き直しの LLM に本質（turn_contract）が届かず、再検査はブレインを知らずに直した文を new_warn_type・recheck_block で捨てていた。本質に無い確認の約束（H4）は記録（turn-contract:audit）だけ
- 数字（scripts/audit-final-check-unfixed.ts・30日・読むだけ）: 最終チェックの番 220 のうち画面に指摘が残った番 76（34.5%）・指摘 95。旧で書き直しに渡る 34／新で渡る +14（引用の断片 12・ブレインの質問の裏付け 2）／渡らない 47（多くは draft_last が後処理の後の文で照らせない＝近似）。書き直しの道（送った例 130）: 書き直し 24・no_passable 16・style_only 10・recheck_block 6・new_warn_type 4・no_improve 4
- 直し app/lib/final-check-brain-align.ts（純関数・テスト app/lib/__tests__/final-check-brain-align.test.ts 41）: selectRevisionIssues（ぶつかる→直さない／引用の断片が本文→直す／取りこぼしでブレインが返信・約束と決めた・ブレインが読んだ質問→直す／ブレインを根拠にした抜け→直す）・annotateUnfixed（残った指摘に unfixed_reason・ブレインと逆の warning は brain_overruled へ・block は残す）・contractConfirmMiss（CONTRACT_UNASKED_CONFIRM）。final-check.ts: 書き直しに【BRAIN_CONTRACT】・再検査に【Brain判定済み】と本質と逆の指摘を数えない・context_check に答えるべき項目の一覧（親の作業ツリーの context-check-answer-list.ts を取り込み＋customer_questions）。final-check-gated: gate.revisionHeld・brainBacked・brainOverruled。画面: 指摘の下に「↳ 理由」
- 戻す: FINAL_CHECK_BRAIN_ALIGN=off（全部）・CONTEXT_CHECK_ANSWER_LIST=off
- 試し（DeepSeek・Claude 0）: 再生（旧と新・その番を見た本質の会話 4件＋近似 12件）は check1 の揺れが大きく件数での差は出ない。書き直しの直接の試し（旧で渡らず新で渡る本番の指摘 5件）: 本質どおりに直った 2（ccdea0b5 お詫びを外す・53536c0e 見積の約束を足す）・中立 2・検査の誤指摘で書き直し 1（2fcd0fa3・本番では禁止語と再検査の関門が拾う形）。費用 DeepSeek 約 $0.13
- 確かめる人へ: 取りこぼしの指摘の裏付け（customer_questions の6割一致）が誤指摘を通さないか／overruled で画面から消える warning に本物が無いか（fecda03f 型は CONTRACT_UNASKED_CONFIRM で出し直す）
## 10/13 ブレインを邪魔している所の棚卸し（B・作る人・区切り2）— 読むだけの調べ＋上位の直し
数え方: brain_decision_logs の ds（coalesce(decision_source, digest->>'ds')）・digest.la（10/09〜）・押された AIX と後12時間の aix_usage_logs・llm_usage_logs・竹内さんの手打ち（staff_writer=takeuchi 60日 1,318通: 文字 p50 95/p90 187/p99 334・行 p50 3/p90 5）。
| # | 項目（どこで） | ブレインとどうぶつかる | 30日の回数 | ブレインが正しかった | 直す見込み・API・リスク | いつ・今も要るか |
|---|---|---|---|---|---|---|
| 1 | 出し切り→【全力サポート】（search-exhausted.ts isExhaustMarker・brain-core 4437〜・方向の固定文・exhaustContract） | 物件を1回送った（AIX・「ピックアップさせて頂きました」）だけで出し切り＝一手・方向・本質を書き換え | 45番（10/09〜）・明示の印（全て…・新着待ち・全力サポート）が前にあった番 31 以下・送付だけ 14 以上 | 後12時間にスタッフが物件の AIX 21/42・全力サポート 2/42（試験の正解は逆＝下記） | 大・$0・試験 7問が戻る | 97504047 10/09 試験に合わせて印を広げた |
| 2 | 2段の約束 two_stage_promise（brain-core 3776〜・override-demote は pickupReady=true だけ） | ブレインの物件・確認の AIX を約束の返信に | 107番（la と最終が違う 24/24・10/09〜） | 見本15: ブレイン正 6・規則正 2・両方外れ 4 | 中〜大・$0・check_question/持ち込みは規則が当たる番あり | f137f7a4 10/08 |
| 3 | 返信の方向（generate-reply 4701〜 effectiveReplyDirection・往復セルが先） | セルの方向がブレインの reply_direction に勝つ | 下書きと実送信がある 235番で食い違い 161・実送信がブレイン側 22（ANY_CONDITION_CHANGE 5/16） | 22 | 中・$0 | a9ac7bee 9/09 |
| 4 | 了承の返事の長さ「2行以内」（generate-reply 1920・1291 pickupPromiseAckNote・line-reply-prompts 994/874/2083） | 長さを語の場面で一律に。本質（close_only・asks）を見ない | 竹内さんの了承への返事 133通の 58% が3行以上／下書き2行以内で実送信3行以上 13/70（19%） | 7/13 は次の一手の1文が足りない | 中・$0・閉じる番が長くなる（H5 で見張る） | 0e54689b 6/06（古い制限） |
| 5 | ナレッジの見出し「🔴最優先・必ず守る」「⚠️絶対ルール」（generate-reply 2412/2418/2551/2559） | 1927 の優先順位（本質＞…＞学習ルール＝形）と逆の言葉 | 差分学習 9,563回/150会話・絶対ルール 1,772回 | 数えられない（記録なし） | 中（推測）・$0 | 651ad195 6/09（古い言い回し） |
| 6 | 決定論の「最優先」ノート（pickupPromiseAckNote・aixDoneAckNote・promiseEchoNote・条件変更の CTA 禁止） | 中身を正規表現で決めて最優先で指示 | 数えられない／約束済みの了承への竹内さんの返事 8通中5通が約束を言い直す | 見本 a19778a3・c7ab324e | 中・$0 | 8/17〜9/23（中身は古い制限・空き/退去日の断言禁止は安全の線で残す） |
| 7 | 最終チェックの後に消す決定論（stripPointlessGuidance・stripVagueQuantifier・stripRepeatedFullSupport 等） | 足す側は本質を見るが消す側は見ない | 記録なし | — | 小〜中 | 9/17〜10/02 |
| 8 | 画面の札 nonBrainBannerAllowed（brain-attention 358・page 9157）／関所を通らない札（P3・P7・P5.1・P8） | ブレインが古い時は規則の札を全部出す | 記録なし | — | 小〜中 | dd632910 10/08 |
| 9 | 物件名の表示（customer-state focus・reply-context 1220・aix/action 1947・confirm-target-property） | 表示の物件にブレインの current_property を使わない（customer-state は入力なので戻さない） | 記録なし | — | 中・輪に注意 | 4d0e90d1・fb728adf |
| 10 | 送った後の3つの呼び出し（customer-summary・aix_meta_patch・recommend-templates） | 同じ判断を別に | 約 $21/30日 | — | 10/13 990e1db2 で停止済み。customer-summary はデプロイ後も 15回（古いタブ／customers/page.tsx:1241 の手動ボタンと推測） | — |
| 11 | signal:*・image_only・closed_ack_wait・viewing_day_ack | 規則が AIX を書き換え | 約150・29・13・12（押された AIX と一致ほぼ0） | — | 10/13 に材料へ下げ済み（signal_decided は上書きのまま） | — |
| 12 | turn-route-guards・guard:first_contact | ブレインの AIX を消す・初回の決め打ち | 11・80 | 押下 0 で数えられない | 小 | 10/09 |
| 13 | 条件の範囲（condition-change-scope 152〜・文の語が先） | ブレインは5番目 | 78件中 文の語で決まった 3・ぶつかった 1（4f1df513） | 1? | 小 | 7b18dca7・0e5318b0 |
| 14 | avoid_topics に「来阪」を必ず（brain-core 1222） | 5枠の1つを固定 | 62/62 会話 | 実送信に来阪 0 | 小・$0 | 88083da9 8/20（古い決め打ち） |
| 15 | 本質の字数切り（turn-contract clip・brain-core 4030 reply_direction 120） | 文の途中で切る | proposals 30字ちょうど 1/2・方向 0/62 | — | 小（truncateAtBoundary にそろえるだけ） | 97504047 |
| 16 | 返信の会話の窓 25通（generate-reply 3606）・生成 max_tokens 2048 | — | 窓の外にだけ要る語 約1% | — | 変えなくてよい | — |
| 17 | current_property（ブレインが物件を決める番） | 「6%」は 10/08 に足した列で数えたずれ。列ができた後は 163/237（69%）・物件の話の番 38/62（61%） | 入らない見本: 全角・空白の物件名（22b2511e）・画像（63fa0c26） | — | ゲートか LLM の null かを分ける記録を足した（下） | — |

直したこと（区切り2）:
- B-1 出し切り: 印の強さ（strong＝全て…・新着待ち・全力サポート／weak＝送付だけ）を searchExhausted が返す・weak の時は上書きせず材料（exhaustedMaterialLine）にする形を作った。**試験（出し切り7問・DeepSeek）で下げると道 7/7→5/7・合格 1→0（q003 悪化・q002 q006 が2段の約束）＝既定 off（入れない）**。BRAIN_DEMOTE_SEARCH_EXHAUSTED=on で有効。本番の数（後12時間にスタッフが物件の AIX 21/42）と試験の正解（送付だけの後でも全力サポート）が食い違う＝竹内さんに確認が要る
- B-17: llm_raw.cp と digest.lp（LLM が出した current_property・ゲートの前）を記録（$0・本文や判断は不変）。次に「ゲートで落ちた／LLM が null」を数えられる
- 案のまま（実装しない）: 2・3・4・5・6・7・14・15（上の表）。4 と 5 は生成の文が変わるので見本の会話の前後比べ（dry-run）が要る

## 10/13 ブレインの最大活用 A（作る人）— 繰り返し・了承への返事の形・昔の制限（branch brain-a-repeat-1013）
竹内さん「同じ事を何度も繰り返してしまう所。ブレイン基準に考えたらその文がおかしいと気づくのではないか」＋「徹底的に行う。実際の竹内が使っている文も参考に」。物差し＝竹内さんの手打ち（staff_writer=takeuchi）。
- **物差し（読むだけ・本番に入った後も同じスクリプトで比べる）**: `scripts/audit-draft-repeat.ts`（下書きの言い直し・オウム返し・二度言い／`--takeuchi-baseline` 竹内さんの了承への返事の形／`--detector` 最終チェックの決定論・`--on-sent` で竹内さんの実送信に当てる）・`scripts/audit-draft-vs-takeuchi.ts`（①直さず送った割合 ②直された量 ③竹内さんの番の近さ＝行数・言い直し一致・次の一手の1文・`--samples-ack`）・`scripts/audit-replay-vs-takeuchi.ts`＋`scripts/show-replay-drafts.cjs`（再生の版ごと）・`scripts/audit-confirm-promise-tight.ts`
- **今の値（30日 line_reply 368番・竹内さんの番 175）**: ①直さず送った 27%（受けだけ 25%）②文字の差 34・行の差 0.6 ③竹内さんの番: 行(下書き−竹内) −0.3・言い直し一致 95%・次の一手一致 90%（受けだけ 77%・抜け 3）・近さ 0.76。10/09〜 54番: ① 24%・近さ 0.64
- **繰り返しの数（30日）**: 前のこちらの文と同じ文（近さ 0.72）を書いた 85文 → 実送信も言った 64・削った 21／余計な繰り返しのある番 12/368（3.3%）。言い換えを含む約束で見ると、受けだけの番で直前の約束の言い直し 13 → 竹内さんの番で竹内さんも言ったのは 2/6。中身のある番の言い直しは竹内さんも 80〜91%（条件を変えた後のピックアップ・新しい物件の確認）＝正しい言い直し
- **竹内さんの了承への返事（60日・届け物を除く 78番）**: 待ちの形で言い直す 27・受けだけ 17・新しい中身 17・同じ約束 10（ほぼ内覧の日時）・日付の締め 7。前が言い切りのピックアップ→待ちの形の1文 8/10（「はい😊！！⏎ピックアップ出来次第お送りさせて頂きますので、何卒よろしくお願い致します😌！！」）。前が待ちの形のピックアップ→言い直す 4/6（39c5b353・4a387eac）。了承だけの番の行数 中央値3・3行以上 57%
- **原因**: ①（主）決定論の「最優先」ノートがブレインより強く、しかも竹内さんと逆＝pickupPromiseAckNote「ピックアップ宣言を絶対にもう一度生成しない・2行以内」・pending_pickup の1行「再宣言は書かず受けだけの2行以内」・確認済みルール「出来次第の再宣言も書かない」（9/23 の率は全スタッフ・返信なし／物件カード込み）②範囲（直前2通）は原因でない ③最終チェックはブレインの「もう言った事」を物差しにしていなかった（LLM の DOUBLE_DECLARATION だけ）④手本・学習ルールは今回は数えていない
- **区切り1（8e4dd993＋追い）**: repeat-brain-align.ts・draft-repeat.ts。本質がブレインの番は「最優先」ノート5つを材料に下げる・ピックアップの後は竹内さんの形（pickupAckMaterial・pendingPickupAckLine）・本質の「もう言った事」に言い直してよい形の1行・最終チェック BRAIN_ALREADY_SAID（60日の下書き 493番で 4・誤り 0／竹内さんの実送信に当てて 0）。戻す REPEAT_BRAIN_ALIGN=off
  - 試して止めた: 「待ちの形の3回目は見る」「中身のある番の写し（近さ0.9）は見る」＝竹内さんの実送信にも当たる（39c5b353・4a387eac・cc1a78bd・44e89917・3cbfb5f2）
- **⚠ 再生の穴（直した）**: yuma-r11-replay 系は brainAnalyzedAt と meta.analyzed_msg_ts が場面の時刻より前で、ブレインが T2（古い）＝本質が「依頼の一覧」になり、ブレイン基準の道を通らない。yuma-repeat-replay.ts は場面の最後の時刻に合わせた（**他の写しの再生も同じ穴の可能性**）
- **試し（YUMA4/5・DeepSeek・ブレインを今の番に・19番×2回）**: 受けだけの番 前→区切り1: 言い直し一致 38→73%・次の一手一致 38→69%・抜け 11→5・近さ 0.50→0.67・形が竹内さんと同じ 42→50%・①そのまま 0→12%。中身のある番 83→75%（近さ 0.54→0.57）。Claude 1回（3場面）: 確認の約束の受け・中身の番は竹内さんに近づいた／ピックアップの受けは最終チェックの FABRICATED_PROPERTY→再生成が条件と家賃を入れ→validate-reply の AIX ゲート（見積金額内訳）が文ごと消して「はい！！」だけ（家賃の幅を見積と取り違える既存の誤検知）
- **区切り2**: 入れた＝ナレッジの見出し（KNOWLEDGE_HEADING_FORM=off で旧）・確認の約束の取りこぼし（CONFIRM_PROMISE_TIGHT=off で旧・物件の空き確認／文の途中のました・たい／ご来店時に〜確認）。案のまま（既定 off）＝了承への返事の長さ（ACK_FORM_TAKEUCHI=on で試せる・on で近さ 0.71→0.59＝真ん中に頼まれていない中身を作った）・avoid_topics の来阪（BRAIN_RAIHAN_SLOT=off）・字数切り（BRAIN_CLIP_BOUNDARY=on・TURN_CONTRACT_CLIP_BOUNDARY=on）＝試験（待って・閉じる/約束の返信を先に/初回 31問）は合格 18→21・道 26→28 だが q108 が過半数で悪化・q025 は前後とも✕で切り分けられず
- 区切り3（2段の約束・返信の方向）は案のまま（棚卸しの表の数: 2段 見本15でブレイン正 6・規則正 2／方向 実送信がブレイン側 22/161）

## 10/13 物件を探す番の AIX を左右の形に（作る人・KAORI の画面・棚卸しの表 1 の直し）
竹内さん「左右にボタンを分ける。物件あった場合と物件なかった場合と上に小さく記載。複数＝物件ピックアップ、1件＝物件オススメ、無ければ全力サポート」「物件あった場合は縦並び」「スマホで使いやすく」。
新着があるかは探したスタッフにしか分からない＝ブレインが決め打ちせず3つを並べ、スタッフが検索の結果で押す（設計知見 3f67fd3f・1deaa970・P0 4b744a33）。
- 純関数 `app/lib/search-result-split.ts`（テスト `app/lib/__tests__/search-result-split.test.ts`）:
  - 画面 `searchSplitView`: ブレインの一手が property_send / property_recommendation / property_search / zenryoku_support の時だけ（2択 two_choice_mode は別のカード）。並びと色は一手に関係なく固定（左上 物件ピックアップ「複数あった時」・左下 物件オススメ「1件の時」・右 全力サポート「新着が出次第お送り」）。3つ以外の2つ目（見積書等）は下に残す
  - `aix-button-view` のカードに split。左右の形の番は単独の「AIX 物件ピックアップ」の帯（P3.4）を出さない（✕ で閉じた後も帯で出直さない）
  - サーバー `applySearchSplit`（brain-core の出し切りの所）: 出し切りの印があっても一手を【全力サポート】に書き換えない＝一手はブレインの物件の AIX のまま・全力サポートを2つ目に。2段のピックアップの約束／条件の言い直しへの返信にしていた番は AIX の番にし、一手は LLM が最初に選んだ物件の AIX（無ければ物件ピックアップ）。decision_source は `+search_split`（`search_exhausted` の語を含めない＝generate-reply の本質が H14 出し切りにしない）・方向／本質（exhaustContract）も全力サポートに書き換えない
  - メモの一文: 「（検索の結果で押す: 物件あった場合＝複数は物件ピックアップ・1件は物件オススメ／物件なかった場合＝全力サポート）」＋出し切りの印がある時「（前に今の条件の物件を送っている＝新着が見つからなければ右の全力サポート）」
- 試験の採点（scripts/lib/brain-exam-score.ts）: 一手が物件の AIX か全力サポートの番は、画面に並ぶ別の AIX の読みで道が合っても正解（alternates）
- 戻す: 画面 NEXT_PUBLIC_SEARCH_SPLIT_CHOICE=off／サーバー SEARCH_SPLIT_CHOICE=off（旧の書き換え・旧の採点）
- 実データ（30日・読むだけ・YUMA 除く）: スタッフが押した物件ピックアップ／物件オススメ／全力サポートのうち、直前12時間のブレインの判断が物件を探す番だった 167 押下（オススメ 87・ピックアップ 78・全力サポート 2）＝左右の形なら押したボタンが必ず並ぶ（旧は一手と同じだった 77/167＝46%）。残り 58 は判断が物件確認・見積・AIX なし等（左右の形は出ない）。出し切りで全力サポートに書き換えた 48番の後12時間に押された3種は ピックアップ 7・オススメ 2・全力サポート 1（旧の一手と同じは 1/10）
- 試験（出し切り7問・DeepSeek・YUMA の写し --conv=auto・1回ずつ）: split1013-before（SEARCH_SPLIT_CHOICE=off）道 7/7・答え方 1/7・合格 0/7 → split1013-after 道 7/7・答え方 2/7・合格 0/7・悪くなった 0。⚠ after の道 7/7 は採点の alternates 込み（旧の採点なら q002 q005 q006 q007 が mustNot「AIX:物件」に当たり 3/7）。合格 0 は前後とも「依頼の抜け」（DeepSeek の判定・出し切りの依頼の答え方は spec の searchExhaustedAsks＝全力サポートの文のまま）。費用 $0.42（Claude 0回）
- 残り: exhaustedMaterialLine（BRAIN_DEMOTE_SEARCH_EXHAUSTED=on の時だけのブレインの材料）の「全力サポートが主」は変えていない／spec の出し切りの正解（acceptWhen.searchExhausted・searchExhaustedAsks）を左右の形に合わせるかは竹内さんに確認
- **10/13 レビューの直し＋竹内さんの決定（B）**（続きのコミット）:
  - 決定（B）「新規のときには使わない。新着物件のところや、他に物件あるのかの部分で使う」: 右（全力サポート）はブレインの一手が全力サポートか alt_actions に全力サポートの時だけ（`searchSplitView.notFound` が null＝左だけ・幅いっぱい）。ブレインは材料 `zenryokuCandidateMaterial`（前に送った物件の件数・最後の日・出し切りの印・お客様が他の物件／新着を聞いたか＝語の網 OTHER_PROPERTY_ASK_RE は材料だけ）を受け、JSON の `zenryoku_candidate` で候補にする。brain-core は候補でない左右の形の番で規則（search-result-choice）が足した全力サポートを外す・メモも `searchSplitNote`（右が無い番は全力サポートに触れない）。ログ `brain:search-split-right`
  - 重要2（P0）: 返信の番を AIX に移すのは ①LLM 自身が物件の AIX を選び2段の規則が約束に書き換えた番（ブレインの答えに戻す）②明示の印（strong）で override-demote の search_exhausted 族が上書きの時（BRAIN_DEMOTE_SEARCH_EXHAUSTED=on で記録だけ）だけ。送付だけ（weak）は記録だけ（demoted_overrides rule:search_split(reply_to_aix,weak)）。出し切りの印は `splitMaterialLine` で材料に（答えを書かない）。試しの数（旧の正解・出し切り7問）: 材料＋strong だけ 道 7→3／全部ブレインに任せる（demote on）7→2 → ①を足した
  - 重要3: 試験の採点の alternates をやめた。左右の形の番は符号 "AIX:左右"（右も並んだ）・"右:全力"（mustNot 用）。厳しい採点＝物件の AIX の種類まで分ける（judgePath strict・spec の acceptStrict）を要約に並べる
  - 軽微4: 左右の形の物件ピックアップは AIX メニューと同じピッカー（setShowPropertySendPicker）・物件オススメはオススメのピッカー。✕ は 44px 四方（min-h-11 min-w-11・-mr-3 -mt-2.5）
  - 試験の正解の書き換え（spec.json）: q001〜q007（出し切り）accept "AIX:左右"・mustNot から "AIX:物件" を外す／q102（他まだありますか）accept "AIX:左右"／q089・q125（新規）mustNot に "右:全力"／q038・q039・q090 acceptStrict ["AIX:property_recommendation","2段:pickup"]（竹内さん: オススメが第一）。problems.json は `brain-exam-add.ts --rebuild` で作り直す
  - 試験（DeepSeek・13問・新しい正解で採点）: 前（SEARCH_SPLIT_CHOICE=off の答え）道 6/13・合格 2/13（厳しい 道 6・合格 2）→ 後 split1013-after3 道 9/13・合格 6/13（厳しい 道 8・合格 5）・悪くなった問題 0。本質の道（LLM の最初の答え）は alt_actions を持たないので "AIX:左右" に当たらず 0 と出る（読み方の差）
  - 実データ（30日）: 新規の物件を探す番 165（押下 ピックアップ 32・オススメ 0・全力サポート 0）／前に送った後の番 407（ピックアップ 44・オススメ 21・全力サポート 2）・うちお客様が他の物件／新着を聞いた番 14（オススメ 1）
  - 設計知見 06fc9670（P1）を入れ、1deaa970（物件の AIX の番に一律で全力サポートの2択）を退役。3f67fd3f（全力サポートは返信の後・刺さらず物件が無い時）は食い違わないので残した
- **10/13 確かめる人の見直しの直し**（続きのコミット）:
  - LLM の物件の AIX に戻すのは2段の規則（two_stage…pickup）が書き換えた番だけ（`llmAixRestorable`）。条件の言い直しへの返信（replyCondTurn）は別の規則（お客様が先に送ってくる番・契約条件の質問・情報待ち・入居がだいぶ先・初回の聞き取り）が消した判断なので、強い印なら gate・送付だけなら記録だけ
  - 全力サポートを候補にするかの材料は物件を探す番になりうる時だけ（`zenryokuCandidateTurn`: 条件の場面・場面の証拠の候補が物件の AIX／全力サポート・他の物件の問い・今送れる候補あり）。材料に今送れる候補の有無（pickupReady）を1行
  - OTHER_PROPERTY_ASK_RE を「他の物件／他にも物件・お部屋／他（に）まだありますか／新着」に絞った（「他に質問はありません」「このお部屋まだありますか」は拾わない）
  - 設計知見 f6af682d（06fc9670 の書き直し・search-result-choice の2択もブレインの候補で外れる・材料の範囲・戻す範囲）を入れ、06fc9670 を退役

## 10/13 棚卸しの残り（作る人・branch brain-rest-1013）— 2段の約束・返信の方向・家賃の幅・画面の札と見出し・確認の約束への了承
物差し＝竹内さんの実送信（staff_writer=takeuchi）。費用 DeepSeek 約 $0.95（試験 25問・再生 6番×2版×2回 等）・Claude 4回 $0.20（試験 q009 q110）。
- **表2 2段の約束**（2295dbbe）: 表の「la と最終が違う 24/24」は la＝約束の後で出す AIX の欄＝食い違いではなかった。digest.tc は reconcile（規則で AIX が外れたら aix→promise）の後の値で、生の答えが読めない → llm_raw.tc・digest.ltc を足した。
  確かな食い違い（約束も AIX も無い本質）7番（全部 close_only）→ 12時間に約束の返信 0（竹内さん AIX 1・締め 1・申込 1・何もしない 4）。閉じる番だけ2段で書き換えない（AIX はそのまま）。答えるだけの番は例が無く試験 q008 で外れた＝既定は下げない（TWO_STAGE_BRAIN_NO_PROMISE_REPLY=on）。
  監査 scripts/audit-two-stage-vs-takeuchi.ts。戻す TWO_STAGE_BRAIN_NO_PROMISE=off。試験 25問: 悪くなった問題 0（下げの発火 0）
- **表3 返信の方向**（直していない）: 60日・竹内さんの番 156 で方向の型の経路の食い違いは実送信が型（下書き）側 約95・ブレイン側 約14（conditionDirection 39 対 1・ANY_CONDITION_CHANGE 10 対 2・PS_CONDITION_CHANGE 10 対 3）。ブレインの方向（9月の短い「物件提案を開始する」）より型の方が竹内さんに近い＝方向を入れ替えると悪くなる。10/09 から本質がある番はブレインの方向を上に1行（brainDirTop）で済み。ブレイン側の例（SUUMO の URL・金額の質問に条件変更のセル）は 2段の brought_both・estimate の方向が勝つべき番だが 1 対 1 で線が引けない
- **家賃の幅の誤検知**（3369339a）: validate-reply.isRentConditionRangeSentence（家賃・管理費・予算の幅/上限・会話か DB の条件に値で有る・漢数字・条件フォームの ⇒7〜11）。60日 竹内さんの手打ち 消える文 74→73・AI の下書き 2→1。戻す RENT_RANGE_NOT_ESTIMATE=off。監査 scripts/audit-rent-range-gate.ts
- **表8 画面の札・見出し**（1975fb71）: P3・P7・P8 の AIX なしの提案も brain-attention.extraBannerAllowed（NEXT_PUBLIC_BANNER_GATE_ALL=off）。P5.1 はブレインの reply_mode なので対象外。nonBrainBannerAllowed の「判断が古い時は規則の札」は設計知見 0593a0aa（古い時だけ規則で補う）どおりで変えていない。
  見出しは knowledgeHeading(…, anchor) で aix-template-generate・generate-reply-patterns・enhance-reply もそろえた（KNOWLEDGE_HEADING_FORM=off）
- **確認の約束への了承の1文**（45ec15cd）: 60日 16番＝待ちの形（同じ中身）3・受けだけ 4・日付 1・新しい中身 5・待ちの形（別）3。最終チェックの決定論は竹内さんの短い待ちの形の1文を指摘しない（ACK_CONFIRM_WAIT_DETECTOR=off）。
  生成の材料（どちらも可）は再生で受けだけの番が日付の約束を言い直した＝既定 off（ACK_CONFIRM_WAIT_LINE=on）。CP_ACK_WAIT（前が待ちの形・c9368e68）は変えていない（竹内さん 待ちの形 2・受けだけ 3）＝竹内さんに確認

## 10/13 AIX の文をブレインに連動（作る人・4番・branch worktree-agent-af06ad49c412cbbc6）
竹内さん「AIX テンプレートはブレインに連動できていない…実際に竹内が送っているのと比べてずれている部分や届いていない部分を改善」。物差しは竹内さんの実送信だけ（3b508208・ce349a3f）。
- **量った（scripts/audit-aix-text-vs-takeuchi.ts・LLM なし）**: 60日・竹内さんが送った AIX 629組（生成 aix_generate_log／✨🟣 template_selection_logs × 送った文）。生成のまま送った 31%。
  ボタン別（組・そのまま）: 物件オススメ 216・19%／見積書送る 127・93%（雛形）／物件ピックアップ normal 50・10%・new_arrival 21・0%・widen 17・0%／内覧日調整 38・11%／✨🟣 継続ピックアップ 18・11%・見積書 16・13%。画面の was_edited（固定の雛形も）: 待ち合わせ場所 33押下中 27（82%）・申込フォーマット 0%。
  竹内さんが消した/足した文: 物件オススメ＝訴求の箇条 消116/足59・新着の行 消30・退去予定/内覧可否 消31（直近15日は 15/8・6/0・0/0＝多くは直し済み）／内覧日調整＝締め 消11・挨拶 消9／ピックアップ new_arrival＝約束の文 消5。
- **ブレインが届いていなかった所**: turn_contract は AIX の2経路に一度も届いていなかった。代わりに aix/action は customer_questions を「全て回答すること」と強制・✨は勝ちパターン×成約戦略を「宣言1文を必ず入れる」。customer_mindset は確認したの decideGap だけ。全力サポート・ヒアリング/待ち合わせ（会話を合わせる）・内覧の後の挨拶はブレインを何も読まない。reply_direction は RAG の問いだけ。
- **直し（app/lib/aix-brain-contract.ts・戻す AIX_BRAIN_CONTRACT=off・既定 on）**: 今の番を見た判断（analyzed_msg_ts ≥ 最後のお客様の発言）の時だけ「この AIX で受ける依頼／この文では触れない依頼（返信・約束・別の AIX の通で受ける）／一覧に無い新しい約束は足さない／言わない（値の言い切りの線は渡さない）／気持ち／お客様の今」。本質が届いた番は「全て回答すること」を出さない・✨の宣言1文は材料に（brain-strategy-note contractPresent）。電話の後（メモだけ）と proposals は渡さない。
  - 試して直した2つ: ①must_not「内覧日程を本文で確定」を渡すとスタッフの候補日まで消した ②返信・約束の依頼を「この通で触れるなら」と渡すと御見積書の約束・審査の励ましを足した（竹内さんは書かない）
- **待ち合わせ場所の2行目（app/lib/meeting-place-form.ts・戻す NEXT_PUBLIC_MEETING_DAY_WORD=off／MEETING_DAY_WORD=off）**: 今日・明日なら「本日/明日{時間}〜ご案内させて頂きます！！」。scripts/audit-meeting-place-line.ts（120日・竹内さん30押下）: 2行目の一致 9→11・悪くなる1（7/11）。
- **前と後（scripts/yuma-aix-brain-link-test.ts＝本番の場面をテスト専用の会話に入れブレインを2層で回し同じ判断で前/後・scripts/audit-aix-brain-link-score.ts）**: DeepSeek 30番×2回（link2）本質ありの52生成: 近さ 0.60→0.61・余計な文 1.19→0.98・竹内さんに無い約束 0.13→0.10・作り事 0.31→0.27・冒頭一致 48→56%。最後の Claude 2番: 内覧日調整 0.71→0.94・ピックアップ 0.80→0.90。✨物件オススメは揺れの範囲。
- 費用: DeepSeek 約 $0.9＋生成・Claude 7回 $0.63。テスト専用の会話（YUMA4/5）の行は0件残り。設計知見への記録は未（本番 DB は読むだけの指示）。
- **確かめる人の直し（10/14）**: ①言わない事の線を「値を本文で書く・確定する」形だけに（STAFF_VALUE_LINE_RE。本番 must_not 92種で落とすのは13＝金額を書く・内覧日の確定・日時の創作 等）＋その AIX 自身の話題の行（内覧日調整の「内覧の日程」等・mustNotForAix）。話題の語だけの行（見積書・日程の催促）・審査や空室の断言の線は渡す ②依頼の振り分けは押された AIX がブレインの読みと同じ番だけ（meta.action がこの AIX か・この AIX で受ける依頼がある）。違う番は言わない事・気持ちだけ。約束の依頼は果たす種類の AIX（見積→見積書送る・確認→物件確認した・探す→ピックアップ・内覧→内覧日調整）ならこの AIX で受ける（promiseFulfilledBy） ③返信の依頼は AIX の文の外のまま: scripts/audit-aix-reply-asks-split.ts（60日）質問のある番の竹内さんの AIX 202番のうち 163番は別の手打ちの通も送り（87番は AIX の後だけ）・AIX だけの39番は質問がその AIX の依頼だった（内覧可能ですか→内覧日調整）。⚠ AIX を送ると ai_draft が消え次のお客様の発言までブレインが動かない＝AIX の後の返信の下書きが無い（竹内さんは手打ち）は別の担当の課題 ④鮮度の幅を 5秒（BRAIN_FRESHNESS_TOLERANCE_MS）に。
  - 直した後の前後（DeepSeek・link3a/3b・30番×2回）: 内覧日調整 0.68→0.73（良くなった番 3・02c26493 0.78→0.94・2bce444d 0.56→0.82／悪くなった番 0）・余計な文 1.50→1.05・無い約束 0.25→0.15。物件ピックアップ 0.64→0.62（条件の行の語順の揺れ・88d3839f は前後とも 0.36〜0.53 で同じ分布）。✨物件オススメは3回とも 0.44→0.43 と下がった＝**✨は既定 off（AIX_BRAIN_CONTRACT_TEMPLATE=on で入れる）**。費用 DeepSeek $0.41（ブレイン）。

## 11/11 作業員10 文の統括の1文ずつの設計図（KB P1 c3673fba・COMPOSE_SENTENCE_PLAN・既定 off・枝 feat/compose-1105）
- app/lib/compose-sentence-plan.ts: 一通の読み（主と従＝turn_read.main/subs の受け口・無ければ turn_contract の asks）＋竹内さんの7つの欄（meta.seven_read＝takeuchi-seven-read の SevenRead の受け口）→ 1文ずつ（役目13種・どの部分の何・どうやって・次へ・主/従）。主が先・従は後。材料の無い欄は行にしない
- 物差し scripts/audit-compose-understanding.ts（AI なし・DB なし）: 正解 scripts/compose-understanding/gold-1111.json（竹内さんの番24・Claude Code が手で付けた・申込の門で q054・q139 外し）× 試験の答案の brain
  今の文の統括→新: 主の役目 4/24→14/24・主→従の順 4→15・何の事 0→17・何の物件 0/7→6/7・誘導先 2/23→5/23・つなぎ 0→5/18・潜在 0→3/16。訴求・押さえ方・信頼の作り方・どの部分は 0（ブレインの材料に欄が無い＝作業員5・14 の欄が届けば上がる）
- 今の文の統括（reply-compose-conductor）が持つ欄: 重点1つ（7種）・継続の約束・書かない事。compose-blueprint: 趣旨・主語・メインの1文・添え・締め（next は持つが設計図に出ない・emotion/appeal は受け口があるが route が渡していない）
- 11/11 夜の直し（ebe9bf7f）: 注記の「設計図に無い役目は足さない」を外し、主が確かめる約束の時は確かめる中身（最短・可否・日付・金額）を言い切らせない行に。試験（DeepSeek・draft・--baseline=main・--dig）: q145×3 合格 1→1・悪化0（$0.142）／q057・q136・q060・q036×1 合格 2→2・本質 3/4→3/4・pathWorse 0・essenceWorse 0・確かな悪化 0（$0.301）。試験の統括の「道の確かめ」は compose_plan の印を知らず「通る 0問」と出る（新しい digest の欄のため）
- 本番で7つの欄を埋める所はまだ無い（seven_read は夜の読みだけ）。案は報告に（ブレインの出力に一部の欄を足す＋場面ごとの傾向表）
- 11/12 受け渡し（37e38ee1・COMPOSE_SENTENCE_PLAN の下）: 受け渡しの表 HANDOFF_FIELDS・漏れの検出 handoffLeaks・ブレインの全欄→受け口 BRAIN_FIELD_ROUTE（新しい欄に受け口が無いとテストが落ちる）。案B（fbe6853b）: 場面×誘導先の押さえ方・信頼の作り方の表 compose-how-table（198通）。道の確かめに compose_plan（exam-path-check.composePlanMarkers・連携の表の行）。物差し（固定 brain brains-1112.json）: 誘導先 12/23・つなぎ 8/18・潜在 4/16・押さえ方 10/24・信頼 9/23
- 11/12 朝 6問 --majority（COMPOSE_SENTENCE_PLAN=on・draft・--baseline=main）: q063/q072/q136/q175 合格 3→3・q022/q145/q206/q175 合格 4→4・本質 4/10→6/11・pathWorse/essenceWorse/確かな悪化 0（$0.667）。+TAKEUCHI_EXEMPLAR（a1507b6e・束 exam-cache/anatomy-seven/exemplar-bank.json）q063/q206×3 dig 2→2・悪化0（$0.195）
- 11/12 writer:asks の外れ（26問・70回）を読んだ: 下書きの段は3問（q072 竹内さんの撮影/オンライン内見→抑えて内覧の提案を落とす＝設計図＋手本で直る見込み／q427 カード決済可を「不可」と断言・q429 最短入居を確認の約束に＝会社の事実の材料）。残り23問はブレインの段の答案（下書きが無い）なのに exam-miss-stage が書き手に数えている＝持ち主の付け違い

## 🧯 最終チェックはボトルネックか（11/12 作業員15・竹内「ファイナルチェックの部分ボトルネックになっていないかも確認」）— 黄金ルール
- **測った**（14日・読むだけ・`scripts/audit-final-check-revision-loss.ts`）: line_watch_turns 241番で 書き直し採用 42（17%）・作り直し（regen）21（9%）・修正切れ 10。送った例の書き直しの記録 35件を目で読んだ: 正しかった 17（作り話の日付・金額・物件名・禁止語・スタッフと同じ形）／中立 6／**ブレインの判断・竹内さんの形を落とした 12**（次へのつなぎ 3・答え 2・内覧へ 3・申込へ 1・約束 1・挨拶 1・会社の事実に反する断定を足した 1）
- **ボトルネックの段**: ①段階の語の網 TIMING_VOCAB_MISMATCH（審査・契約・鍵・block）が「いつ住めるか」への答えを確認の約束に置き換える（57b3e676・6fd93747・f8989a39）②書き直し LLM が会社の事実に反する断定を足す（61845054「お振込での一括のみ」・再検査 V16 は聞かれた窓だけ見るので通った）③作り直し（regen）は前の文が80字しか残らず数えられなかった ④UKETAMAWARI_OBJECT_UNANCHORED・GOCHOUGO_*（語の網・block）が内覧の受け・日程の問いを消す（次の候補・未着手）
- **直し（既定 off）**: `app/lib/final-check-answer-keep.ts`。`FC_ANSWER_KEEP=on`＝①の指摘を、ブレインが入居・契約・審査を返信で答える番／ブレインの探す約束の文／（ブレインなし）お客様が時期を聞いた番で、時期の答えの文の時だけ書き直し・作り直しに渡さない（本文と block の表示は残る）。`FC_REVISION_NO_NEW_FACT=on`＝書き直しが足した文に会社の事実の断定（聞かれたかを問わない）があれば採らない。③は記録だけ（exitEdits に `final_check_regen`）。テスト `app/lib/__tests__/final-check-answer-keep.test.ts`（実物の文・誤って捨てる 0）
- **11/12 続き（既定 off）**: `FC_UKETAMAWARI_BRAIN`（承りの目的語がブレインの扱う項目の種類なら書き直しに渡さない）・`FC_GOCHOUGO_RESCHEDULE`（お客様が内覧の日の変更を頼んだ番の GOCHOUGO_AFTER_FIXED を渡さない）・`FC_PROMISE_KEEP`（ブレインの約束・提案の文を DOUBLE_DECLARATION／RULE_VIOLATION／GOCHOUGO_NO_CONDITION で消さない・ブレインの alreadySaid は除く）・`FC_PROPERTY_NAME_NORMALIZE`（FABRICATED_PROPERTY を全角空白・中黒・号室の有無を外して会話と比べる）。安全の線のコードは対象外（テストで確かめた）
- **⚠ カード払いの即答が本番の既定で逆向き**: `reply-context.ts` KNOWN_FACT_ANSWERS の card_pay は `COMPANY_FACT_PAYMENT_LUMP !== "off"` で「お振込での一括のみ」＝env 無しで一括のみ（company-facts は `=== "on"` の時だけ一括のみ＝10/18 竹内さん「カード払いなら分割可・3.24%」）。お客様の文に「カードで／クレジット／カード払い」があると、生成の【姿勢】の「即答」と最終チェック FACT_DEFERRED_ANSWER の修正案に一括のみが入る（61845054 の書き直しの出所）。直し `KNOWN_FACT_CARD_FIX`（company-facts と同じ向き・カードの答えは実送信の形）＋ `COMPANY_FACT_CARD_KESSAI`（「カードで決済」を支払いの質問に拾う・q427 で off/on とも一括のみが素通りした穴）。11/12 統括役: 10/18 の決まりに反する不具合なので**既定 on**（off で旧）
- **11/12 既定 on（統括役の決め・(a)）**: FC_ANSWER_KEEP・FC_REVISION_NO_NEW_FACT・FC_GOCHOUGO_RESCHEDULE・FC_PROMISE_KEEP（=off で止める）。FC_UKETAMAWARI_BRAIN・FC_PROPERTY_NAME_NORMALIZE は試していないので既定 off。試験（--stage=draft・DeepSeek・q429〜q431＋守り q165・q171・$0.391）は悪化0・作り話の素通り0だが、3問とも消える文が下書きに出ず効き目は測れていない。**7日後（11/19）に `npx tsx --env-file=.env.local scripts/audit-final-check-revision-loss.ts --days=7` で前後比べ（消えた文がスタッフの実送信に残っていた 12/41 が減るか・増えた作り話の素通りが無いかを目で読む）**。試験の問題 q427〜q431 を足した（最終チェックの書き直しの番）

## 11/11 作業員1: 契約条件の網にペット・清掃費（弱い所 564）／今の番の物件にお客様が送ってきた URL・画像の物件（KB 親 P0 ecd7b961）— 既定 off・試験はまだ
- **A. ペット・清掃費（CONTRACT_TERMS_PET_CLEANING=on）**: contract-terms-question.ts に topic `pet`・`cleaning_fee`。資料（売上サポの image_lines「ペット: …」「入居条件: …」・文字層の【条件】・特記事項の清掃費）に書いてあれば本文で資料のとおり、無い・言い切れない（お客様の動物・頭数が資料に無い＝KB fd38ad9a・1bc5683e）は AIX【確認した】。実物 10597「室内清掃費ってつけないんですかね？」＝ブレイン AIX【物件確認した】／竹内さんは資料のとおり返信。清掃費は時期（退去時・契約時）を項目ごとに読む（監査 40行で隣の項目の「（契約時）」「■退去時精算手数料」を取り違えた→項目ごとに切る・AD の行がつながる形は切る）。見積の中身の問い（見積・初期費用・内訳の語）は清掃費の網に入れない（cost-breakdown の側）。on の時は「確認した」系のペット（procedure-question）を brain-core・brain-deep-check で外す。S9 の資料の返信に cleaning_fee を足した。テスト app/lib/__tests__/contract-terms-pet-cleaning.test.ts
- **B. 今の番の物件（TURN_SHARED_PROPERTY_TARGET=on）**: turn-shared-property.ts（純関数）・turn-shared-property-server.ts。今の番のお客様の画像の書き起こし・共有文の物件名・SUUMO のページの物件名（共有文に名前の無い URL を1件だけ読む）、名前が無い時はこちらが送った部屋（sent_image_properties.facts）の指紋（㎡・間取り・家賃・丸い数の面積は両方一致の時だけ）で1部屋に決まる時だけ。brain-core で材料の1行と資料の写しの対象（threadDocTarget の前段: 引用・名指し → 送ってきた物件 → 主語の抜けの推定）。帖の指紋は記録に帖が無いので未。テスト app/lib/__tests__/turn-shared-property.test.ts
- **11/11 作業員1 弱い所 573・574（OFFLINE_RESULT_MATERIAL=on・既定 off）**: 電話・内覧の結果の保存の道はあるのに使われていない（電話終了後 AIX 0回／電話をかける 43回・customer_memos の call 0件・viewing_report 3/135）。スタッフは手打ちのお礼の1通（「先ほどはお電話ありがとうございました」「本日お時間頂きありがとうございました」）に結果を書いている → offline-result.ts がその1通から ①日程 ②新しい条件 ③確認の約束（もう確認できた結果は分ける） ④申込する部屋（内覧の予定と別の部屋も印）を取り、brain-core の材料の1行に。審査の事情・個人の事情は取らない。60日の実送信 77通のうち中身のある 40通を目で読んで直した。気に入った点・合わなかった点・気持ちは文に無い＝画面の入力の案（aix_feature_suggestions 経由）。テスト app/lib/__tests__/offline-result.test.ts

## 11/14 作業員E: 🌟の前の作業メモ（下書き ee4eef81）— AIX_PRE_STAR_MEMO_STRIP（既定 off）
- **実物**: ai_reply_examples ee4eef81（6/30・物件オススメの ai_draft）の先頭「礼金が1ヶ月あるため、「敷金礼金なし」はオススメポイントに記載しません。…合致。\n---\n🌟…」。送った文（sent_reply）には無い＝スタッフが手で消した。
- **出所**: 書き手（AIX property_recommendation / estimate_sheet）の出力そのもの。書き直し・最終チェック・手本ではない。同じ型は全期間で AI 下書き 18件（6/16〜7/03）・**直近30日は 0**（下書き 1,171・見張り 535・会話の下書き 29 で「記載しません／〜のため〜しません／区切り線」0。「※」の行 48件は全部お客様向けの実文）。
- **入口**: aix/action の静的 system に「出力の最初の文字は必ず🌟」「確認メモ・前置きは絶対に含めない」が既にあり効いている（7/03 以降 0）。足さない。
- **出口の穴**: 今の stripMetaNarration では18件中15件で🌟の前にメモが残る（ee4eef81 は1文字も落ちない）。→ app/lib/pre-star-memo.ts（純関数）: 最初の🌟の行の前に ①！？・お客様向けの絵文字なし ②ございま・申し訳・させて頂・お世話なし ③作業の印（記載・出力・確認します/事項・判断・合致・照合・→・OK・作成・整理・特定・処理・NG・✅・**）あり → 🌟から後ろだけ。aix/action の finalize で stripPreStarMemo → stripMetaNarration → stripPreStarMemo の3段（property_recommendation・estimate_sheet・situation_kind の時は掛けない）。
- **監査**: scripts/audit-pre-star-memo.ts（全期間 10,215行）: スタッフの送った文に当たる 0（誤削除0）／AI の下書き 18件が全部🌟から始まる形に。③を外すと見積書の「【物件名】\n初期費用さらに」・スタッフの「（室内イメージ）URL」に当たる（だから③は必須）。
- **既定 off の理由**: 入口が効いていて直近30日は 0。on にするのは試験・YUMA で悪化0を見てから。テスト app/lib/__tests__/pre-star-memo.test.ts（14件・実物を名前を伏せて）。
- **同じ日 頼み3**: line_tasks.result が直近30日 410件中 0件（API は受け取るのに画面2か所が渡していない）→ aix_feature_suggestions 907c74b4（pending）に「AIX【物件確認した】の型から result を付ける案A／済みボタンで4択の案B」。

## 2026-11-14 作業員G: 材料が「無い」か「あるのに受け取っていない」か（brain_unknowns 11/13 の58件）
- あるのに受け取っていない → 塞いだ（どれも既定 off）
  - 見積の金額: AIX【物件確認した】＋同封の estimate_records（source=check_names）は30日93行すべて金額が空。同じ AIX で送った札の文（messages）に「初期費用：N円」が60ログ全部にある → `ESTIMATE_CARD_FILL=on`（app/lib/estimate-card-fill.ts・ログを書く時に埋める）＋過去分 `scripts/backfill-estimate-card-costs.ts`（下見 95行中91行が埋まる・`--apply` で書く）。REF_RESOLVE の estimatesFromRecords・COMPOSE_ASKS_FACTS・調べ役が読む
  - 保証会社: 売上サポの資料の文字層の「保証会社：〜」がブレインに届いていなかった → `BRAIN_GUARANTOR_DOCS=on`（app/lib/guarantor-docs-line.ts・保証会社／審査の話の番だけ1会話30行を読む）
  - 内覧の件数と時間: 会社の事実 viewing_duration はあるのに「30分でしたら1件ぐらいしか回れない」を網が拾わない → `COMPANY_FACT_VIEWING_COUNT=on`（company-facts.viewingCountInTimeAsked・180日の候補11通で当てるのは元の1通だけ）
- テスト: app/lib/__tests__/recv-material-1114.test.ts
- 11/14 続き（統括役の決め）: `ESTIMATE_CARD_FILL`・`COMPANY_FACT_VIEWING_COUNT` を既定 on（=off で戻る）。過去分は 07:36 に 91行を書いた（check_names 89・aix_text_room 2）。`BRAIN_UNKNOWNS_POST_APPLY_GATE` を既定 on（申込以降の自己申告は数えない・審査落ちの切り替えは rejectionSwitchKeep で数える・11/13 は 81→74）。`MATERIAL_FETCH_ESTIMATE_RECORDS=on`（既定 off）で足りない事実の段の見積の取り先を estimate_records の金額のある行に

## 2026-11-15 作業員H: 本番の物差しの弱い場面（AIX:application_push 1/3・AIX:condition_hearing 0/2）と弱い所 aix:screening-consult-phone-call
- 調べ: `scripts/audit-scene-push-hearing-phone.ts --days=14`（見張りの番を両側から・伏せ字）・`scripts/audit-screening-risk-here.ts --days=120`（網の全件監査）。読むだけ・LLM なし
- condition_hearing 0/2（12240・12306）は物差しの数えの外れ: 場面ごとの比べ（sceneDrift）が最初の一手だけを見ていて、竹内さんの「挨拶の返信→同じ分に AIX【条件ヒアリング】」を外れに数えていた（2枠の方は組の窓で当たり）→ `YARDSTICK_DRIFT_COMBO=on`（既定 off・数えだけ）。11/14 01:10 の窓で 0/2→2/2・合計 30/39→32/39・他の場面は変化0
- application_push の外れ2番はどちらも申込歴ありの会話:
  - 14618（615499ba「どちらか審査通る方でお願いできますか？できればフェニックスの方が」）: フォームと本人確認書類は前回の申込で受け取り済み → 竹内さんは返信で受けた（AIX なし）。比べ 3db9db75（フォーム未提出）は AIX【申込へ】→ `REAPPLY_FORM_ON_HAND_LINE=on`（既定 off・申込歴ありの材料に1行）。竹内さんの決定としては未確認（問いの案）
  - 13916（fecda03f「交渉できるのであれば不動産変えようかな」）: 条件付きの申込の意思＝交渉の結果（スタッフだけが知る）がまだ無い → 竹内さんは交渉の約束の返信。120日で同じ型は1通だけ＝網は作らず、場面の下の種類として記録
- 審査の相談→AIX【電話】: 竹内さんの電話の番（12348・732692f2 09/28）は「この物件で自分の審査の傷を言って通るか聞く」型で、10/28 の網（審査＋相談）に掛かっていなかった → `SCREENING_RISK_HERE_PHONE=on`（既定 off・材料の行・app/lib/screening-phone-material.ts）。120日の「審査」の通 251 で掛かるのは2通＝どちらも竹内さんが AIX【電話】（誤り0）。持ち込みの網を外す `BROUGHT_SCREENING_NO_PROMISE`（作業員7b）と組で効く
- テスト: app/lib/__tests__/scene-push-hearing-phone-1115.test.ts

## 2026-11-15 作業員H: お客様の画像の書類の中身（個人情報）— 受け取り・読む時・出口の3段
- 見つけた物: 保証会社の「アシストレント契約書」（借主の氏名・住所）を Vision が見積書と分け、【見積書・初期費用の明細】で中身まで保存（c024b7b9 11/12 2枚・申込前の会話＝DeepSeek に回る経路あり）。全期間で同じ網に当たる保存の行 10＋種類不明の個人の値 2（マイページの姓名・振込出金の画面）
- 受け取り: `IMAGE_LABEL_1115`（既定 on・=off で戻す・app/lib/image-label.ts）契約書・保証委託の条文・重要事項説明書の頁・申込書／同意書（氏名の欄つき）→【書類：契約書・保証会社の書類】（種類だけ）。振込出金→支払いの控え・入居者ログイン／回収用紙→手続き・地図→【物件以外：地図の画面】・口コミ→【口コミの画面】・マイページの姓名→個人情報の画像。見積書の宛名「〇〇 様」は保存前に「（お名前）様」。400日の見出しのある画像に当て直して物件・見積への誤り0
- 読む時: `IMAGE_DOC_READ_REDACT`（既定 on・app/lib/image-doc-redact.ts・llm-request-sanitize の fetch の包み＝Anthropic・DeepSeek の全呼び出し）昔の行に残った書類の中身を種類だけに・見積書の宛名を伏せる
- 出口: `ALT_IMAGE_DOC_GATE`（既定 on・alt-pii-gate）画像の書き起こしに契約書の中身・マイページの氏名があれば DeepSeek に出さない（宛名は止めず伏せる側＝全期間の宛名の形 14行のうち4行は人の名前でなかった）
- DB: 竹内さんの OK（11/15「おすすめで」）で 12行を種類だけの見出しに書き換え（記録 scripts/data/image-doc-rewrite-20261115.json・id と前の見出しだけ）。写しは要約・台帳に金額・会社名だけ（人の名前なし）。別の出所の写し: reply_engagement_signals 2726856e（記入済み申込フォームの写し）は触っていない
- 監査: scripts/audit-contract-doc-images.ts・scripts/audit-image-doc-redact.ts・scripts/audit-customer-images.ts --label。テスト app/lib/__tests__/image-doc-guard-1115.test.ts

## 2026-11-15 作業員H: お客様の画像の結び付け→ブレインの材料（CUSTOMER_IMAGE_LINK・既定 off）
- app/lib/customer-image-link.ts（純関数）: 画像ごとに 種類（物件の画面／資料／SNS／写真・見積書の弊社／他社・書類・物件以外）・どの部分か（外観・室内・間取り図・募集の画面・費用）・物件（名前・号室・家賃・管理費・間取り・㎡・駅徒歩・築年・確かさ high/mid/low）・こちらが送った物件との照合（同じ部屋／同じ建物・何回目の送信の何件目・家賃だけの照合はしない）・関連の型（送った物件への反応／送った物件の他社の画面／似た別の物件（好みの手本）／新しい持ち込み）・募集状況が手元にあるか・見積書の内訳（宛名を伏せて数字だけ・弊社＝蓮産業の読み違いも）・前後20分の一言の向き（空き・費用・内覧・好み・比べ）・連投の中の順・決まりの材料（KB id）・人に回すか
- brain-core: 送った物件の一覧の後に【お客様が送った画像の結び付け】を足す・お客様の一言に名前が出た送った物件（⑤）・物件が引けない画像は ref_resolve の handoff に ref_needs_name
- 45日の実送信（scripts/audit-customer-images.ts --link・275枚）: 持ち込み（新しい物件）は竹内さんほぼ全部「約束の返信」（acda2b5c）／送った物件の資料の送り返しは約束なしで AIX 直接（内覧→内覧調整・費用→見積書送る）／他社の見積書は約束の返信（87ff68e1）／送った物件の他社の画面・好みの手本・弊社の見積書の送り返しは数が少なく決まっていない
- テスト app/lib/__tests__/customer-image-link.test.ts（25 pass）・試験 h1115-imglink-on（画像の番 15問）

## 2026-11-15 作業員H: 試験の外れ「2段で道が変わる」（通算 363）の中身
- 数え（scripts/audit-exam-two-stage-essence.ts・答案の本質の道と書き換え後の道を比べる・14日 82答案）: 書き換えが壊した 8・書き換えが直した 12・両方外れ 21・両方当たり 41。台帳の「2段で道が変わる」の大半は、ブレインの本質（依頼の route）がもう約束で、書き換えはそれに沿っただけ＝書き換えより土台（手元の結果・送れる候補がブレインに届かない）が主
- 壊した 8 の内訳: 持ち込みの確認の約束を2択（AIX 物件確認した｜2段）にした q202×2（既存の TWO_CHOICE_NARROW_CHECK_PROMISE・既定 off で直る形）／持ち込み＋探すの番を見積の2段にした q077×2／ピックアップの約束を返信に q372・q090／check_question が route=aix のブレインを約束に q411（→ TWO_STAGE_CHECK_QUESTION_KEEP_AIX）・探す約束を確認の約束に q032（既存の TWO_STAGE_KIND_FROM_ABOUT）
- TWO_STAGE_CHECK_QUESTION_KEEP_AIX（既定 off・app/lib/check-question-brain-first.ts・brain-core）: ブレインの依頼が route="aix" で同じボタンなら check_question に書き換えない。依頼に約束（route=promise・管理会社の確認）がある番は今まで通り
- テスト app/lib/__tests__/check-question-keep-aix.test.ts。監査 scripts/audit-exam-two-stage-miss.ts（台帳）・audit-exam-two-stage-essence.ts（答案）

## 2026-11-15 作業員H: 画像の3つの型の行き先（竹内さんの決定 KB 1d2400c6・H-14）— CUSTOMER_IMAGE_ROUTE_1115・CUSTOMER_IMAGE_TASTE_WANTS（既定 off）
- ① こちらが送った物件と同じマンションの他社・ポータルの画面: 関連は「他社の画面」に固定し、後の一言で行き先（比べ・安さ→最大限割引の御見積書／内覧→AIX【内覧調整】／空き→送った時に確認済み／一言なし→待つ）
- ② 好みの手本（こういう・こんな・イメージ）: 好みを条件に足してピックアップの約束（2段:pickup）→物件の AIX。画像の特徴（白基調・広いリビング・築浅・駅近・ペット可・設備）を app/lib/image-taste-wants(-server).ts で property_customers の こだわり（設備）／その他（それ以外）に1つずつ・[画像の好み] の印（できれば・[必須] なし）・今ある要望と重ねない・NG に当たる物は足さない・数の欄（築年数・駅徒歩）は変えない・履歴は書き手 image_taste。書く時は line-webhook-text のお客様の文の後（画像の後の一言で手本と分かった時）
- ③ 弊社の見積書の送り返し: 質問あり→答える返信／質問なし→内覧の誘い／その物件が退去予定（送った物件の現況）→AIX【申込へ】／文がまだ→待つ
- 今までの連携: customer-sent-property（持ち込みの物件の値）は 🌟 の並べ方（pickup-rank）と好みの学び（customer-pref-learning）に渡る・image-wants は条件欄と会話の「欲しい」を集めるが画像の書き起こしは外していた＝手本の画像の特徴は要望の欄に届いていなかった。要望の欄に書けば image-wants・customer-wants が条件として読む
- テスト app/lib/__tests__/image-route-1115.test.ts

## 2026-11-15 作業員H: AIX【物件確認した】の確認の型から line_tasks.result（案A・907c74b4・TASK_RESULT_FROM_AIX・既定 off）
- 画面（app/page.tsx）の AIX 送信の後の完了が id と source だけ送っていた＝ line_tasks.result 30日 0/247 → ブレインの【空室確認の回答結果（確定事実）】は一度も出ていなかった
- 画面は AIX の種類・check_pattern・prop_statuses・物件名も一緒に送る（見た目は変えない）。line-tasks/complete が結果の無い AIX の完了に app/lib/task-result-from-aix.ts で結果を付け、今の書き戻し（sent_properties の募集状況）もそのまま動く
- 対応: available→available・unavailable→taken・alternative→taken（メモ）・vacating→move_out_planned・2番手→second_position／室内写真・mgmt_* は付けない／物件ごとに割れた時は付けない
- ブレインの段の組み立ては buildCheckResultsText に移した（文字は同じ）。テスト app/lib/__tests__/task-result-from-aix.test.ts
- URL を含む送信で済ませる時（物件出しのタスク）は空室確認ではないので結果を付けない（今のまま）

## 2026-11-15 作業員H: 拡張の学習の束（/api/human-learn-profile）の重なりで DB が止まった件の守り（HUMAN_LEARN_PROFILE_GUARD・既定 off）
- 11/15 01:40:43〜55Z: 拡張（大阪の端末・kix1）からこの経路へ約130回が重なり、DB に human_learn_profile の GET 452件（版だけの確認も束の全体 1行約40KB を読む）・PATCH 302件（全部 同じ1行 id=1556 の read_count＝鍵の取り合い）。01:42〜01:43Z に主キーの1行の読みまで15秒の止まり
- 守り（app/lib/human-learn-profile-guard.ts・route）: 軽い確認は版（bundle->>generated_at）だけ・読んだ印は10分に1回だけ応答の後で・CDN の短いキャッシュ（s-maxage 30/60秒＋stale-while-revalidate）で同じ要求を1つに・同じ関数の中の重なった読み・作り直しを1本に・作ってから5分は作り直さない。索引 (scope, created_at desc) は既にある
- テスト app/lib/__tests__/human-learn-profile-guard.test.ts（01:40 の形: 130回→読み1回・作り直し40回→1本・印 302回→0回）
- 拡張の側（Cursor）への頼み: 束の取り直しを同時に1本だけ（実行中なら待つ）・失敗した時は間を空けて取り直す・起動の時の取り直しにずらしの間を入れる
## 2026-11-15 作業員H: 文の物差しの「事実」0/39 の分け（KB 3041baaa）と本番の毎日の物差し
- 分け: (a) 物差しの誤り＝竹内さんの「どの部分」（話題「2階の虫」）の語を、設計図の事実の欄（答えの中身「7階以上は虫が入る可能性が低い」）に探していた→「事実」を 話題が合う か 中身（2文字の並び）が竹内さんの文と4割以上重なる に（scripts/lib/compose-gold.ts・「事実（中身）」「事実（話題だけ）」も並べる）／(b) 既定（COMPOSE_ASKS_FACTS=off）では設計図の事実の欄が空＝ブレインの依頼ごとの答えが書き手の設計図に届いていない（0/39 の大半）。on で 24/39（62%）／(c) 届いているが答えが方針の文（q041・q072・q073）・中身の誤り（q057 内見可能）＝ブレインの読み／(d) AIX の番（根 D 7）は事実の文が AIX の側で比べられない
- 本番の毎日の物差し scripts/compose-prod-daily.ts（読むだけ・--write で cron_run_logs compose-prod-daily）: 竹内さん本人の返信の番の実送信×下書き（line_watch_turns.draft_last）を要素ごとに。11/15 の直近7日 25番: 頭 76%・押さえ 70%・信頼 100%・つなぎ 17%・締め 44%・事実 59%・2通目 0%（下書きは1通だけ）
- テスト scripts/lib/__tests__/compose-fact-measure.test.ts・監査 scripts/audit-compose-fact.ts
## 2026-11-21 作業員G: 「お送り頂きました物件」への置き換えの守り（#454・SHARED_REF_GUARD_1121・既定 off・KB 92ab8a18 の出口）
- 出所: 下書きが持ち込みの物件を画像の中身で呼ぶ外れ（画像の把握の表 C0-c）を追うと、出口 shared-property-ref が ①語の途中（ひらがなで切れた所）から置き換えて文を壊す（120日の下書きで2通）②探す・ピックアップの約束の文まで書き換える ③店の実送信の呼び方（建物名・地域・間取り・階）まで書き換える（店の実送信16通）。
- 守り on: 文の区切り・助詞の後から始まる時だけ／探す約束の文は触らない／徒歩N分・N万円の描写だけ置き換える／「お送り頂きました〈徒歩分・家賃の描写〉のお部屋」は描写を丸ごと外す。
- 監査 scripts/audit-shared-property-ref.ts（120日）: 店の実送信の書き換え 16→1・下書きの置き換え 14 のうち 13 を止めた（全部目で読んだ）。テスト app/lib/__tests__/shared-ref-guard-1121.test.ts。
- 入れない物: 2件以上で物件名を並べる下書きを「N件」に直す出口（店も名前を並べる番がある＝誤削除）。

## 2026-11-30 作業員A: 今日の変更（全部 既定 off・a-aix-1123・コミットは push 前）
- 申込の線: APPLICATION_LINE_DOCS_ONLY（0a64956dc）＋連帯保証人・緊急連絡先の欄の値も申込の書類に数える（ff5bc1584）。KB bf967892（決定 701730c4）
- 日割: PRORATED_RENT_LINE（7997f7822）・資料の家賃を見積の記録と先に照らし、合わない時は1行を出さず印 prorated_rent_mismatch（ff5bc1584）。KB de5b16a9（決定 955299ea）
- AIX の使い方の表: oursKindOf v4（形より中身・版ずれは on でも出さない）・AIX_USAGE_CONTEXT_LINE（34da968a7〜c77f2586a）。KB 479ab977
- 穴の細分化: scripts/lib/gap-subdivide.ts（軸は竹内さんの一手の割れで選ぶ・needsData／needsOwner）と晩の台本（weak-stations・branch-wide・closing-when・aix-pair-boundary・backplan-gap・morning-a-digest）。KB 2d298c6c
- 1行の材料: SUBSTATE_FACT_LINE・AIMS_AFTER_AIX_TOO（8aa46ddb2）・BRANCH_SPLIT_LINE（899e583cc）・BROUGHT_CHECK_PENDING_BRANCH（18aada7b4）
- 設備（#479）: EQUIP_TEXT_LOOSE（言い換えだけ拾う・9183cb445）・EQUIP_INSTALL_ONLY_SPLIT（「ガスコンロ設置可」を有ると答えない・ad8bec647）・晩の数え scripts/audit-equip-coverage.ts。KB fc26f0cc（決定 aa5280ce）
- 受け持ち表のつなぎ（e0fb461e1）: UPTAKE_TO_AIX_DESK（受け取られ方を AIX の統括へ事実の1行）・今どこの使う＝conductor.brief_now・晩に audit-situation-grasp --since-hours=36 --write。KB 33eb6071

## 2026-12-09 作業員F: 送った範囲・対象の読み違いの類似の洗い出し（BRAIN_COND_OBJECT_SOURCE・既定 off）
- 元: 3bc32fb5 12/08 18:40「ピックアップされてるとこから温水洗浄便座付きの部屋ありますか？」→ equip_add →「新たにピックアップ」。
- 分かった事: ブレインの condition_change_type は守り BRAIN_COND_OBJECT_GUARD の2か所の他に7つの道（現在の物件の行・two-stage・条件の橋・条件ブレイン・aix-action-items の検索の積み直し・2択／出し切り・中身の判定）で読まれていた。
- 2日の型: A 範囲（設備）1・C 持ち込みの物件に条件の変更 3会話5番（3bc32fb5 12/09 朝・af78236a 12/07 16:35・3ec3e8a4 12/08）・C' 検討中の物件への頼み（駐車場を見積に）1・D 送った中から選んだ番（内覧か見積か）1・B 逆向き 0。
- 直し: app/lib/brain-cond-object-source.ts（brain-core の出口で1回消す・条件の言い方が残る番は消さない・印 cond_object_source／_kept）＋ route の「現在話している物件」の行を BRAIN_COND_OBJECT_GUARD の線で守る。試験 app/lib/__tests__/brain-cond-object-source.test.ts（24）。
- 洗い出し: scripts/audit-sent-scope-similar.ts（読むだけ・昼は --days=3 まで）。属性の読み app/lib/sent-scope-attr.ts。KB は kb-insert の行（題「ブレインの condition_change_type は守りの2か所の他に7つの道で…」）。

### 2026-12-09 作業員F: 探す話の中の「この部屋みたいに」の指し先（PROPERTY_REF_ANCHOR_HINT・既定 off・q034 58ae93f3）
- 元: 作業員C の見つけ。お客様「…この部屋みたいに、…10万円くらいの1LDKあったりしますか？？」→ ブレインの current_property が最初に送った物件（13回中8回）で、直前に確かめた持ち込みの物件ではなかった。
- 外れの元①材料: 探す話（「あったり」）なので主語の抜けの道（isHiddenSubjectTurn）に乗らず台帳の文に指し先が出ない・送った物件の一覧には最初の物件だけ。
- 直し: turn-referent.ts の isAnchorRefSearchTurn（強い指し示し＋探す話・名指し/複数は外す）と anchorRefLines。property-thread.ts で ▶ も推定も無い時だけ同じ段で指し先を引き、「【比べの元の物件】」の1行で渡す（▶ にしない＝約束・答えは探す話のまま）。off は1字も変えない。
- テスト: app/lib/__tests__/property-ref-anchor.test.ts（q034 の実物の文・6）。試験は q034 を --env=PROPERTY_REF_ANCHOR_HINT=on で off/on。

### 2026-12-09 作業員F: 設備の問いの後回しは初めての持ち込みの番だけ（TWO_STAGE_EQUIP_DEFER_BRINGIN_ONLY・既定 off・竹内さんの決め 12/09 昼）
- 10/13 の「探す約束の番では設備の問いを後で確かめる」（planPromiseSequence の later confirm）を、お客様が初めて物件を持ち込んだ番だけに絞る。
- 持ち込みが無く、前に送った部屋・確かめた部屋（brain-core の roomsInPlay＝送った物件 or 物件確認の結果の記録）の設備を聞かれた番は、q034 の竹内さんの1通の並び: 先に設備の答えと管理会社への確認・交渉の約束→空行→ピックアップの約束。
- 純関数 equipAnswerFirst・テスト app/lib/__tests__/two-stage-equip-defer.test.ts（q034 の実物の文・5）。off は同じ答え（テストで確かめた）。

### 2026-12-09 作業員F: 物件を指さない「最短でいつ入居」はその場で目安（GENERAL_MOVEIN_ANSWER・既定 off・台帳 #876・竹内さん 11/29）
- q065（cc657974）: ブレインが依頼を about=vacancy・route=promise（管理会社に確認）と書き、two-stage が募集状況の確認（check）→ A1 で AIX【物件確認した】直接（今の main で 1/4）。外れの元②場面の読み違い。
- 直し app/lib/general-movein-question.ts: 入口＝材料の1行（物件を指していない入居時期の問い・竹内さんの目安の形）。出口＝aix-follows-contract.alignAixToContract の general_movein（ブレインの依頼が物件を指さない問いだけ＝property 空・探す依頼なし・AIX の依頼なし の時、物件の AIX を返信に・replyPlanAfterFollow で方向を目安の答えに）。two-stage では check / check_question の2段と AIX 直接を作らない（守り）。
- 置き場の注意: brain-core の聞かれた事の分かれ道（check-question-brain-first の if）に触ると TS2563（too large for control flow analysis）になった（二分で確かめた）。brain-core には式・引数の足しだけ。
- 物件を指すかは決まった計算: 画像・引用・URL・指し示し（この部屋・そちら・号室・名指し・4階の・1番上のやつ）・費用の語が無い、前72時間にこちらが送っていない（「どの物件も」等の全体の言い方は送った直後でも拾う）。
- 試験の問題で拾う物: q065・q375・q490。外す物: q491（こちらの物件）・q539（1番上のやつ・費用）・Q059（4階の物件）。テスト 9（app/lib/__tests__/general-movein-question.test.ts）。

### 2026-12-09 作業員F: 了承の頭＋条件の言い足しの番が依頼の台帳に載らない（ACK_HEAD_ADDON_ASK・既定 off・q567・統括役の頼み）
- q567（YUMA）: 探す約束の後の「お願いします🙇‍♀️\n子供が3人いるので少し広めがいいです！」。ブレインの turn_contract.asks は前の番の「粉浜駅付近とかはないですか!?」（promise・property_send）の1つだけで、今の番の言い足しが ask_ledger に無かった。スタッフは「ご入居人数はお子様含め何名様でしょうか」（試験 c-cond-kinds-more-1209d）。
- 落ちる訳（コード）: ①ask-ledger.ts の askLedgerFromMeta/buildAskLedger はブレインの asks を写すだけで、今の番の文を読む口が無い ②checkAskLedger の dropped は「asks のうち通に載らなかった物」だけを数え、今の番の行が asks に無い事は数えない ③isAckOnlyTurn は文全体で見るので、この番は了承だけにならない（了承の頭の後ろを別に見る所も無い）。なお material_clash の turn=ack は記録だけで道には効いていない。道 2段:pickup は two-stage の pickup_unless_ack（了承だけでない番＝約束の返信）から。
- 直し app/lib/ack-head-addon-ask.ts: 先頭の了承だけの行＋条件の言葉（広め・築浅・駅近・子供…）と希望の言い方（がいい・希望・欲しい）のある行で、その行が asks のどの quote にも無い時だけ、reply・search_condition の ask を後ろに足す（印 ack_head_addon_ask）。道と組み立ては変えない。asks が空の番には足さない（aix-follows-contract の全部返信が当たって道が変わるため）。brain-core は applyCondObjectSource の次の1行だけ。
- テスト: app/lib/__tests__/ack-head-addon-ask.test.ts（q567 の実物・11）。試験は明日の晩（今夜の⑧ c-tiers-age-size-1209n と重なるため）。同じ形の実送信の数えは 22時より後。

### 2026-12-09 作業員F: 言い足しの文字が数の列に入らない（COND_TEXT_NUMERIC_FILL・既定 off・統括役の頼み「全部前倒し」）
- 数え（scripts/count-post-form-cond-addons.ts・90日）: 用紙のある会話 103 → 用紙より後の言い足し 33会話（画像の写しを除くと 26会話・38発言）。履歴で反映なしに見えた物の多くは、文字の列（other_requests・preferences・pet）には入っていた。
- 根: 書いたのは line-webhook-text.ts autoParseFormat（書き手 format・カジュアル更新）。LLM の読みが数にできない言い方（築浅）を other_requests に文字で入れ、数の列は空のまま（65c2df5b 11/20 の「・築浅」・building_age=20 のまま）。969f0162 の家賃は 15万が入っていて、10/06 に画面で人が 80000 に直していた（screen_edit＝誤りではない）。
- 直し（入口）: line-webhook-text.ts は触らない約束なので、format・p4 の書き込みが必ず通る関所 pref-map-arbiter-paths.gatePrefMapPath の入口で、その書き込みで新しく足された文字から数の列を一緒に書く（app/lib/cond-text-numeric.ts）。築浅→10・築〇年以内・〇万以内/以下/まで→rent_max・〇㎡以上/(〇m2)より広い→floor_area_min。〇畳・広めは値にしない（要確認のログ condition:text-numeric-pending）。こだわらない・でも可・築〇年以上・〇万くらい（幅）は作らない（一覧を目で読んで足した）。
- 過去分: scripts/backfill-cond-text-numeric.ts（--list／--apply・22〜8時だけ）。新しい方だけ（言い足しの時刻＞数の列の最後の変更）。12/09 夜の --list: 書く案2行（a2e259eb 築 20→10・ef13e20b 広さ 空→26）・数の列の方が新しい1・時刻不明49（書かない）・要確認（畳・広め）52。--apply は統括役の了承の後。
- テスト: app/lib/__tests__/cond-text-numeric.test.ts（65c2df5b・969f0162・d99ab7e6 と一覧の実物・15）。

### 2026-12-09 作業員F: 見積の決め打ち2つに竹内さんの決め a092eb66 を入れる（ESTIMATE_CHECK_FIRST・既定 off・昔の決まりの棚卸しから）
- 棚卸し（90日・brain_decision_logs の decision_source と digest.la を line_watch_turns のスタッフの一手とつないだ）: promise:estimate 24番で合う 9・外れ 15、signal:focused_estimate_request 11番で 2・9。スタッフは【物件確認した】（御見積書同封）を先に送っていた。
- 決め a092eb66（12/02）「確認＋見積の約束なら物件確認した が先・見積だけならすぐ見積書」が、aix-task-link の G4 では (a) お客様が空きを聞いた時だけ (b) 約束の文が「確認させて頂きます」で終わる形だけ、に絞られていた（4132bbcc「募集状況を確認させて頂き、…御見積書を作成し」・72dd34a6「募集状況確認と、小型犬の…確認させて頂きます」を拾わない）。
- 主のお部屋の見積の依頼（9de893ed）: 7日以内にこちらが送った部屋 → 見積書 3/3、送ってから7日より前・送っていない部屋 → 物件確認した 4/4（fecda03f・3d2b1f6a×2・288d474a）。7日は 10/16 の estimate_stale と同じ線。
- 直し: app/lib/estimate-check-first.ts（promiseEstimateCheckFirst・focusedEstimateCheckFirst）。brain-core は値を渡す1行×2。FOCUSED_ESTIMATE_ASK_WIDE で広がった依頼も鮮度の門を通る。ログ brain:estimate-check-first。
- テスト: app/lib/__tests__/estimate-check-first.test.ts（実物の4番・13）。

### 2026-12-09 作業員F: 確認の約束の決め打ちをブレインにまかせる（BRAIN_DEMOTE_CHECK_PROMISE・既定 off・竹内さん 7c426287）
- 竹内さん 12/09 深夜「確認の約束はブレインにまかせてよい」。two_stage_promise(check_question) は、ブレインの turn_contract の asks に確認の約束が無い時だけ材料＋ログに落とす（ブレインの aix をそのまま使う・空なら返信）。約束がある時・契約が空の時は今まで通り。
- 効きは小さい見込み: check_question の 69 番のうち 66 はブレイン自身の契約に約束があった（「26 対 3」は空の la を返信と数えた偏り）。手打ちの結果の番（90日 59）で check_question が返信に書き換えたのは 4。
- 直し: app/lib/check-question-brain-first.ts の checkQuestionKeepSrc（KEEP_AIX が先・次に約束なしの降格）。brain-core は値を読むだけ（TS2563）。ログ brain:check-question-keep-aix の why=brain_no_check_promise。
- テスト: app/lib/__tests__/check-question-demote.test.ts（実物 ac34b364・851a4789・2cc8695b）。
- 「確認の結果を伝える番」の調べ（読むだけ）: 約束から1時間内の相槌は結果の番が 51% でブレインは既に物件確認したを選べている。見分けられないのは約束なしで電話してすぐ答える番（スタッフが今確かめている事が AI に見えない）→ 要る材料は確認の札の開け閉めの記録。

### 2026-12-10 作業員F: 確認の札（check-tag.ts・記録は常に・材料は BRAIN_CHECK_RESULT_TURN 既定 off・竹内さん「それでおねがい」）
- 行動台帳の確認の約束と閉じる物（AIX【物件確認した】・手打ちの結果の文・タスクの結果）を札1つに: none／open／in_hand（電話の内容が入った・お客様に未送信）／closed。facts.checkTag・digest.ck（状態|要件|時間|閉じた証拠）。
- 電話の内容（作業員L2 ab76f5048 の入力欄・customer_memos の callnote: 行）は brain-core の台帳の入力 callNotes（loadStaffCallNotes）で in_hand の結果になる。closed にしないのは、台帳の「報告済み」が伝えていない結果を伝えた事にしないため（統括役が同意）。
- 材料の1行は overdue-nudge-line の呼び口に checkTag を渡す形（brain-core に if を足さない・TS2563）。お客様の番・open/in_hand・約束から24時間以内だけ。
- check-tag.ts は staged-global で段階を読む（switch-stage は node:async_hooks を読み、action-ledger は画面の束にも入るので、import するとビルドが落ちた）。
- 調べ: 手打ちの結果の番は見張り v11 が既に AIX の番として数えている（aix_by_text_staff_fact・30日 20番中 18 が一致）。分母は変えない。
- テスト: app/lib/__tests__/check-tag.test.ts（実物 f9ec0b0d 10/22・11）。

## 2026-12-10 作業員F: 条件の答えから行を作る（AUTO_CUSTOMER_FROM_ANSWER）・1K/1R の敷礼0の加点（ZERO_ZERO_SINGLE_ROOM）（どちらも既定 off）
- 見出しの無い条件の答えが届き会話に property_customers の行が無い時、generate-draft-bg-async の入口で行を作る（customer-from-answer.ts・condition-answer-read.ts・90日で誤って作る0）。行が無いと条件の脳（runConditionBrain）も物件の採点も動かないので、返信・AIX の材料が届かない穴（材料が AI に届いていない）
- 1K/1R だけの方の敷礼0を +14（zero-zero-single-room.ts）。詳しくは memory/dept_property_tool.md 12/10

### 2026-12-23 W2: 検討中の4型でブレインの方向の約束の一手を主に（HOLD_BRAIN_MOVE_FIRST・既定 off・外れの型G 13番・KB 246945a7・台帳 #1460）
- 根本③: 検討中の型（PS/APPLY/VI/ES_THINKING・after_wait）は effectiveReplyDirection の after_wait の行で型の方向が先に返り、ブレインの方向は末尾の「参考」だけ。20732（2件の見積の約束）・25700（新着の続き＝竹内さんの実送信と同じ）で書き手が一手を落とした。PAIR_BRAIN_FIRST（CR_ANY）・PAIR_BRAIN_FIRST_WIDE（override_wait の6型）は検討中の4型を入れていなかった。
- 直し（入口だけ）: app/lib/hold-brain-move-first.ts。方向の文の句から打ち消しの無い約束の一手（no-unasked-promise の種類）を読み、ある番だけ PAIR_BRAIN_FIRST と同じ形（buildPairDirection の brainFirst・mark:false／buildTurnPairNote）。型の禁止の一手とぶつかる所（APPLY_THINKING「別物件の提案」等）は方向・往復文脈・避ける話題から外す（書け・書くなを並べない）。
- 入れない番: ブレインの避ける話題がその一手を避けている／刺さっている保留で新着だけ（W1 の readHoldPierce・470df100）／お客様が選んだら・望んだらの扉の句（試験 q109「気になるお部屋があれば…見積を作成する姿勢で待つ」＝実送信は内覧の扉）／isThinkingMsg 等で検討中の決まりが先に返る番（W1 の持ち場）。
- 13番の当て: 入る2（20732・25700＝本番の名指しの当て scripts/audit-hold-brain-move-first.ts で2とも効く）・一手なし1（25635）・型の外10。試験の問題473の検討中の4型14問で門に入るのは0。印 hold_brain_move_first（書き手の印の表）。
- 出口の注意: APPLY_THINKING の番の新着の一文は、お客様の文が定型だけ（isPureBoilerplate）だと final-check の UNPROMPTED_PROPOSAL が書き直しで消しうる（25700 は残りがあり当たらない）。消えた時は FC_REVISION_KEEP_BRAIN_KEY（別のスイッチ）の持ち場。
- テスト: app/lib/__tests__/hold-brain-move-first.test.ts（実物 20732・25700・25635 ほか13番の方向の文）。

### 2026-12-23 作業員W1: 状況の表の当て方の直し R2（BRAIN_KB_SIT_CONTEXT・既定 off・台帳 #818）
- 何: 竹内さんの決めが状況の表（kb-situations.json）に入っているのに当て方で当たらない番（本物の外れ70番のうち8番・一覧 .claude/exam-cache/decision-not-reached-1202-1219.json）の直し。BRAIN_PRIORITY_KB_SITUATION が on の時だけ効く。
- (a) 一手を決める中身の決め（about=content で題に 都度確認・引き続き新着・毎日確認・約束にしない・知識で答える・次の一手・と誘う）も引く。2通目・テンプレート・書き出し・帖数・【業界の知識】【基本の知識】は今まで通り引かない（34問で c2a70b6e が見積の確かめの番に引かれたので外した）。
- (b) 前のこちらの通の条件 no_vacancy_result（直前のこちらの通が「募集終了・のみ募集中」）。題に「募集なし…と返した後」がある決め（216ef0bb・357b2fb6）はこの条件付き＝前のこちらの通が渡らない時は引かない。
- (c) 前のこちらの通で確かめた決めがある時、同じきっかけで一手の違う決め（21626 の d9dbb756＝約束を果たす AIX）は外す。
- 測り（LLM なし）: 34問の比べ off 74件・当たり8（精度11%・拾い率8%）→ on 78件・当たり9（12%・9%）。正解の札は 10/23 の写しで付けた物＝後から足した決め（470df100 12/22・2b1c1804 12/15）は当たりに数えられない。本物の外れ70番で引く決めが変わった番 7（21626 は 216ef0bb・357b2fb6 に変わり d9dbb756 が外れた＝狙いの通り）。
- 配線（12/23 夕・統括役の訂正: 元の決まりは設計知見 ac338e01＝brain-core に if・try の塊を足さない・呼び出しの1行だけ）: brain-core:5236 の facts に `lastStaff: lastStaffOf(typedMessages)` を1つ（lastStaffOf は kb-situation-context の純関数・:5252 の考え方の本の lastStaffForBook と同じ答えを試験で確かめる・brain-priority-server から同じ import の行で受け取る＝brain-core の行の数は変わらない・DB の読みは増えない）。使うのは BRAIN_KB_SIT_CONTEXT=on の時だけ＝off の答えは変わらない。lastStaff が無い時の on は (a) だけ（70番で変わる番 6・21626 の狙いは lastStaff が要る）、ありの時は 7
- 残り（直していない）: 20123（了承の番で、前のこちらの通の入居時期の話をきっかけにする道が無い）・22221（言い切りの「1月から入居しようと思います」は W2 の決めで move_in_date にしない）・23580（2番手の申込が会話の段に出ない）・19713（18時以降の明日確認は mgmt-hours-split の道）・22654（「また追加の物件を送ってもいいですか」のきっかけが無い）。
- テスト: app/lib/__tests__/kb-situation-context.test.ts（実物 21626 の前のこちらの通とお客様の文）。

### 2026-12-23 W2: 送った報告だけの塊を見積の約束と読まない（ESTIMATE_REPORT_NOT_PROMISE・既定 off・AIX と返信の分けの誤り #744・KB 246945a7・台帳 #1474）
- 根本②（場面の読み違い）: 出口の門（redeclare-gate の estimateRedeclareArmed）は、直前のこちらの塊が旧の見積の語の網 STAFF_ESTIMATE_PROMISE_RE に当たると「スタッフが見積を約束済み（staff_promised）」で旗を立てる。この網は物件オススメのカードの締め「🌟最大限割引しました初期費用の御見積書同封させて頂きました！」（送った報告）にも当たる。20732 では別の2件への初めての見積の約束を「見積作成宣言の繰り返し」として消していた（ブレインは estimate_sheet→turn guard で返信＝約束の返信が正しい番）。
- 直し（入口の読みだけ・本文は書き換えない）: app/lib/estimate-report-read.ts。塊の中で旧の網に当たる文が全部「送った報告」（staffEstimateDelivered かつ STAFF_ESTIMATE_DECL_RE に当たらない）の時だけ、staff_promised の旗を下ろし、報告の物件（文の中の号室か、上の🌟カードの見出し）の見積の記録として estimateRedeclareArmed にだけ渡す。同じ物件への言い直し・物件が読めない時は今まで通り消す。送った物件／送った名前の免除（estimateSentSameProperty・estimateSentNames）は本物の記録のまま（作った記録を入れると sentenceNamesOtherProperty の緩い当たりで残しすぎる）。
- 当て: 試験の問題 667 のうち旧の網に当たる塊 137・送った報告だけ 84（物件名が読めた 56）。台帳の網（本当の約束）・確かめられない形（確認出来次第…ご連絡 等）は報告と読まない。門が立つ組は（新）⊆（旧）＝新しく消える文は 0（試験の 896 組）。
- 試験: app/lib/__tests__/estimate-report-read.test.ts（実物 20732 の塊を伏せた物・23855 の本物の約束・確かめられない形・2枚のカード・名前の無い報告・門の入出力・route の配線）13本。印 estimate_report_not_promise（writer-marks-table・台帳 1474）。q571（20732）は HOLD_BRAIN_MOVE_FIRST と両方 on で初めて約束の文が残る＝試験は HBM+ERNP の組で見る。
- 記録の穴（別の行）: aix/action の property_recommendation で御見積書を同封した時は aix_usage_logs.estimate_sent が書かれない（check の結果の道だけ書く）。記録があれば門は旧の網に頼らずに済む。
