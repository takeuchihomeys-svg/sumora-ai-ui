【Claude Code → Cursor：第二・第三希望を独立した項目にする ＋ AIX の検索の順 ＋ 駅名の読み替え・第6版（12/28 15時台・12/28 18時台に追記）】

この文は、12/27 に渡した2つの文を1つにまとめ、12/28 の竹内さんの決めを入れた物です。前の2つと入れ替えてください。
12/28 18時台の追記: サーバーの直しが main に入りました（■3・■22）。■23 の 1 と 3 は竹内さんが決めました（■1 の 9・10）。どちらも今の作りのままなので、拡張の作り方は変わりません。
- 「第二希望を独立した項目にする ― AIX（選択）と AIX（自動）」第5版（memory/cursor_handoff_second_pref_1227.md）
- 「AIX の検索の順の連携」第3版（12/27 15時台）
押せなかった駅の頼み（chrome-extension/AUTO_MODE_HANDOFF.md 14章）は、■17 に今の形で入れました。

■0 最初に（必ず守る）
- 実顧客への検索・送信、本番デプロイ、スイッチの変更はしないでください。合成データで確かめてください。
- 拡張（chrome-extension/）の変更は Cursor 側だけです。サーバー（app/api・app/lib）で足りない物・おかしな物を見つけたら、直さずにこちらへ返してください（■24）。
- 個人情報（顧客名・住所・電話・家賃の額）を、コード・試験・ログ・コミット文に書かないでください。試験の名前は合成の物だけにしてください。
- 新しい列は足さないでください（サーバーも足していません）。screening-admin のコードは触らないでください。認証情報は書かない・出さないでください。

■1 前の版から変わった所（12/28 の竹内さんの決め・設計知見の id）
| # | 前の版 | 第6版 | 決め |
|---|---|---|---|
| 1 | 第三希望は行を作らず「要確認」 | 第三希望も独立した行「○○（第三希望）」。一覧でも別の項目に出す | b85c5702 |
| 2 | 幅の言葉（〜も検討可・〜でも大丈夫）だけの人は行を作らない | 幅の言葉の人も第二希望の行を作る（「第二希望」と書いた2人と合わせて、今は11人） | 442c1650 |
| 3 | 駅と沿線を書いた人の沿線の駅は第二にしない（統括役の案） | 12/09 の決めのまま、沿線の駅を第二のエリアにする（サーバーの直しは 12/28 夜〜12/29 昼に本番へ） | c5783a7b |
| 4 | 要確認の第二希望は飛ばす（統括役の案） | 決め: AIX（自動）では探さずに次のお客さんへ。一覧に「第二希望 要確認」の印。人が直せば次から探す | fefdb910 |
| 5 | 一意の索引は竹内さんの OK 待ち | サーバーが足す（1人の第一希望に、段（第二・第三）ごとに行は1つ）。拡張の変更は要らない | 5e44b01f |
| 6 | 既にいる人の行は2人 | 拡張の直しが出て確かめた後に、11人＋第三希望の1人の行を作る | ffefe6d2 |
| 7 | 押せなかった駅の読み替え（14章 ①）は表の OK 待ち | 表 site_station_aliases を作る。今ある GET /api/station-map の返りに aliases を足す（■17） | d58ff188 |
| 8 | 第5版 3.4（第二希望へ進むかを拡張が自分で決める） | 作らない。AIX（自動）の次の手は、全部サーバーの次の手の API（■10）に従う。第5版 3.4 の 9（第二希望の回と第一の広げての順）は、決め e21c3fdc で「第一の広げてが先」 | e21c3fdc |
| 9 | 第三希望へ進む線は統括役の読み（■23 の 1） | 決め: AIX（自動）で、第一＋第二の送れる物件が5件未満の時だけ第三へ進む（今の作りのまま） | d95ead4e |
| 10 | 第二希望の行が要確認の時に第三希望を探すかは確かめ中（■23 の 3） | 決め: 第三へ進まず次のお客さんへ（今の作りのまま。人が第二を直した後の回で、第二→第三の順に探す） | 3ead658a |

■2 竹内さんの決め（全部・設計知見の id）
12/27:
- 05e032a2: お客さん一覧で、第一希望と第二希望を独立した項目にする
- 493462d9: 第二希望の行は、第一と同じ項目を全部持って埋める（言っていない項目は第一と同じ）
- a4fa6861: 第二希望は、お客様にちゃんとある時だけ入れる。前後1駅・家賃+1万は「広げて検索」で補う（第二希望にしない）
- 0d3f4fd4: AIX（選択）と AIX（自動）に分ける
- 2f6fa4bb: 「第一希望が5件未満なら第二へ」は AIX（自動）だけ。選択は選んだ項目だけ
- e21c3fdc: AIX（自動）の順は、第一希望・絞り込み → 第一希望・広げて →〔第一希望の送れる物件が5件未満の時だけ〕第二希望・絞り込み → 第二希望・広げて → 次のお客さん
- a6670b45: 自動の広げても、人が拡張の「広げて」を押してから検索した時と同じ仕組みで回す（リアプロも itandi も同じ）
- e31fe3b1: AIX（選択）はチェックした項目だけ。自動で広げない。広げて検索は、スタッフが「広げて」を押してから検索した時だけ
- 4f87ad43: 判定待ちは、同じ PC で最大10分
- 66603d39: AIX（自動）はまだ動かさない（質を上げてから）
- itandi は、竹内さんがまだ詰めている途中（作り込まない）
12/28:
- ffefe6d2・442c1650・b85c5702・fefdb910・c5783a7b・5e44b01f・d58ff188（■1 の表）
- d95ead4e・3ead658a（■1 の表の 9・10・12/28 17時台）

竹内さんの言葉（そのまま）:
- 12/27「拡張ツールのお客さん一覧のところどくりつさせる　○○さん（第一希望）　○○さん（第二希望）のように」
- 12/27「AIX(選択）　AIX(自動）　でもモード分ければよいのでは拡張ツール側　AIX(選択）はせんたくしたので　AIX(自動)は自動モードで」
- 12/27「家賃+1万、前後1駅は広げて検索で検索できるので　ここはいれないようにする　第一希望で５件未満の場合のはAIX(自動）のうごきで選択の場合はちゃんと選択した場合にする」
- 12/28（選択式の答え）: 第二希望の行は「はい」／第三希望は「第三希望の行も作る」／要確認の第二希望は「はい」／沿線の駅は「12/09 の決めのまま」／幅の言葉は「第二希望の行を作る」／DB の守りは「足す」／駅の読み替えの表は「作る」
- 12/28 17時台（選択式の答え）: 第三へ進む線は「第一＋第二で5件未満の時だけ」／第二希望が要確認の時は「第三へ進まず次のお客さんへ」

■3 版と置き場所・今の本番
- サーバーの直しが入った main: 071fc2196 以降（12/28 16:57・拡張は 2.8.390 のまま）。chrome-extension/ のファイルは、12/27 の 13e584a3c から1つも変わっていません。この上で作ってください。
- 本番のスイッチ（12/28 18時の時点）:
  - SECOND_PREF_CUSTOMER_ONLY … on（12/27 07:38 から全員）。第二の段は、お客様の言葉がある人だけ。12/28 16:57 から、沿線の駅の第二と第三希望の段（rank 3）も作られる。今の拡張 2.8.390 は段1・2しか読まないので、検索は変わらない（12/28 の時点で付いたお客様は0人）
  - SECOND_PREF_CHILD … off（第二・第三希望の独立した行は、まだ作っていない）
  - SEARCH_NEXT_STEP … off（本番は {"ok":true,"enabled":false,"version":1} を返す）
- サーバーの今日の直し（第三希望の行・幅の言葉の人の行・沿線の駅・要確認の扱い・一意の索引・読み替えの表）は main に入りました（071fc2196・12/28 16:57・本番 READY）。SECOND_PREF_CHILD と SEARCH_NEXT_STEP は off のままなので、本物の API は第二・第三希望の欄を返さず、次の手は enabled:false を返します。■5・■10 は偽の API を作って試してください。駅の読み替えの表（■17）は本番の表に8行あるので、本物の GET /api/station-map は今 aliases を返します（形は ■17 の通り）。
- サーバーのコードの読み方: git fetch origin → git show origin/main:app/lib/second-pref-view.ts（ほかに search-next-step.ts・second-pref-child.ts）

■4 分担
- サーバーが決める: 第二・第三希望の行を作るか・中身・要確認か／次の手（どの行・絞り込みか広げてか・どのサイト）・広げるか・第二／第三へ進むか・数え方・判定待ちの長さ／読み替えの表の中身
- 拡張がやる: 一覧の表示・チェック・モード／聞く → 返った手を回す → 点検に印を書く → また聞く／条件の取得と入力・検索・結果・送付・リセット・いま／つぎ・手順書
- 拡張は、第二・第三希望を自分で足さない。第一の値を写して作らない。広げるかを自分で決めない。

■5 第二・第三希望の行（サーバーが作る・拡張は読むだけ）
- 第二・第三希望の行は別の行（別の顧客ID）です。
  - customer_name は「○○（第二希望）」「○○（第三希望）」
  - profile_label は「第二希望」「第三希望」
  - parent_customer_id は第一希望の行
  - status・account・assignee は第一希望の行から写す
- 作るのは、お客様が言った時だけです。
  - 「第二希望」「第三希望」と書いた
  - 幅の言葉（〜も検討可・〜でも大丈夫・〜でも可・代わりの場所を言った〜でなくても可）
  - 駅と沿線の両方を書いた人の、沿線の他の駅（12/09）
  - 「〜線が繋がってれば他の駅でも」と書いた人の、線の駅（12/12）
  - 家賃を2つの額で書いた（理想の額＝第一・上限の額＝第二）
  - 前後1駅・家賃+1万は作らない（第一の広げて検索で補う）
- 行の中身は、第一と同じ項目を全部持ちます（言っていない項目は第一と同じ・印 same_as_first）。欄に入れられない物だけ unknown＋hold です。
- 欄ごとの印は condition_tiers.second_pref に入ります（第三の行も同じ形）: {v, src, parent_id, made_at, synced_at, evidence[], items{列:{state, quote, src, value}}, hold}
  - state は3つ: stated（お客様が言った）／same_as_first（言っていない＝第一と同じ・quote に根拠）／unknown（言ったが欄に入れられない）
  - hold はその行を探さない理由（例: 第二希望の場所が読めない）。null なら探してよい
- 第一の欄が変わると、same_as_first の欄だけ第一に合わせます。スタッフが直した欄は src: manual になり、上書きしません。
- 子の行は消しません。second_pref の印の無い行（手で作った行）と物置の行は触りません。
- 同じ人・同じ段の行は1つだけです（DB の一意の索引）。拡張が重なりを心配する必要はありません。

API の項目（GET /api/property-customers の一覧と ?id=、GET /api/property-brain/search-params。SECOND_PREF_CHILD が on の時だけ付きます）:
| 項目 | 付く行 | 意味 |
|---|---|---|
| pref_rank | 全部 | 1（子のある第一希望の行）／2（第二希望の行）／3（第三希望の行）／null（子の無い人・今まで通り）… 12/28 に足す |
| pref_label | 全部 | "第一希望"／"第二希望"／"第三希望"／null |
| display_name | 全部 | 一覧に出す名前。「○○（第一希望）」「○○（第二希望）」「○○（第三希望）」。子の無い人は今の名前のまま |
| second_pref_child_id | 第一希望の行 | 第二希望の行の id |
| third_pref_child_id | 第一希望の行 | 第三希望の行の id … 12/28 に足す |
| second_pref_parent_id | 第二・第三希望の行 | 第一希望の行の id（子の行の共通の印として、第三の行にも同じ名前で付く） |
| second_pref_hold | 第二・第三希望の行 | 探さない理由。null＝探してよい |
| second_pref_parent_status | 第二・第三希望の行 | 第一希望の行の状態 |
| status | 第二・第三希望の行 | 実効の状態。第一希望の行が動いていない状態（申込・成約・失注 等）ならその状態になる＝申込した人の子の行は探さない |
| condition_tiers.second_state | 段のある行 | child（子のある第一希望の行）／self（第二・第三希望の行）／has・hold・none・empty・unknown（子の行を作らない人の第二の段の状態） |
| condition_tiers.tiers | 子のある第一希望の行 | rank 2・3 を外してある＝同じ人の中で第二・第三へ進まない |
| condition_tiers.tiers | 第二・第三希望の行 | rank 1 だけ（子の行の中で次の段へ進まない） |
| second_pref | 第二・第三希望の行（?id=・search-params） | {hold, evidence[], items{列:{state, quote, src}}}。値そのものは普通の欄にある |
| linked_conversation | 第二・第三希望の行 | 第一希望の行の会話（今の物置の行と同じ） |
- 拡張は、子の行の条件を普通のお客さんと同じ欄から読んでください（?id=<その行の id>）。第一の値を自分で写したり、推測したりしないでください。
- 子のある第一希望の行には rank 2 が無いので、condition-tiers-ext.js の hasRetry（hasRank2）は false になり、今の b_tier2 は自然に走りません。

- 12/28 夕方の追記（サーバーの作りが main に入りました・統括役が確かめた事実）:
  - 追加条件（additional_conditions）も第一希望と同じに写します。ただし、親の行に書き添えた「第二希望（第三希望）を「…」として分けました」の1行は写しません（app/lib/second-pref-child.ts の withoutPrefNoteLines）。
  - search-params の印（pref_rank など）は、一覧と同じ作り方で出ます。SECOND_PREF_CHILD が off の時は、欄そのものがありません。

■6 一覧（popup）
1. _axMarkAutoDuplicate（popup.js 6954）: profile_label が「第二希望」か「第三希望」で、parent_customer_id のある行は重複にしない。物置ほか、ほかの子の行は今まで通り重複。
2. 名前は display_name（無ければ customer_name）。
3. チェックは第一・第二・第三のそれぞれに独立して出す（selectedCustomerIds にそれぞれの id）。
4. 並び: 第一 → 第二 → 第三 の順に、第一のすぐ後ろ。サーバーの一覧はこの並びにしていないので、サーバーの純関数 groupSecondPrefRows（app/lib/second-pref-view.ts・第三もこの順に直す）と同じ形を JS で作る。第一の行が一覧に無い時は、子の行は今の場所のまま（隠さない）。
5. second_pref_hold がある行は選べない。チェックを出さず、「第二希望 要確認」（第三の行は「第三希望 要確認」）と理由を出す。実効の status が動いていない行（new_inquiry・hot・property_search 以外）も選べない（理由を title に出す）。
6. todayOnly・needs_action の表示では、子の行は第一の行が出る時だけ、そのすぐ後ろに出す。

■7 モードの名前
| 新しい名前 | いまのモード | 動き |
|---|---|---|
| AIX（選択） | ai（AIX＝選んだお客さんを自動で検索） | 選んだ項目だけ探す |
| AIX（自動） | aix（AIX連動＝AIX の指示・11時/17時の自動便を claim） | 自動の動き |
- 中の値（ai・aix）は変えない。画面の名前だけ変える。
- この対応はこちらの受け取りです。mode-core.js で確かめて、違えば返してください。

■8 AIX（選択）（決め e31fe3b1・2f6fa4bb）
1. チェックした項目だけを、一覧の並び（第一 → 第二 → 第三 → 次の人）で1つずつ探す。選んでいない項目は足さない。
2. 項目ごとに新しい cycle を作り、mode=select と press（そのとき押していたモード pinpoint／wide）で次の手の API に聞く（customer_id＝その項目の行の id）。返る手は1つだけ: press=pinpoint → その項目の *_narrow → done／press=wide → その項目の *_widen → done。
3. 5件の決まりで飛ばさない・足さない。物件が少なくても広げてを足さない。
4. 子の行も普通のお客さんと同じ: ?id= で条件を読み直し、結果・送付・点検はその行の id に結ぶ。
5. 同じ人の中の第2の段（b_tier2）へ進まない。今は次の2か所で、第一が5件未満だと同じ人の第2の段へ進んでいる（2.8.390 で読んだ）:
   - チェックの一括: popup.js executeBulkSearch（7088）→ axlx-manual-bulk-search（background.js 5237）→ _decBulk（background.js 8180 付近）
   - お客さんを選んだ時の自動の検索（trigger aix_customer・popup.js 508）→ 個別の第2の段（background.js 9120〜9160 付近）
   - 選択の回ではここで進めず、点検の段に「選択の回なので第2の段へ進まない」を残す。子の行が無い人（第二の段だけある人）を選んでも、第一の条件だけ探す。
   - 手動など AIX 以外のモードでもこの2か所を通るなら、変える前に返してください（どう扱うかは竹内さんに聞く）。
6. hold・実効の状態が止まっている行が選ばれていたら、飛ばして理由を点検の段に出し、次の項目へ進む。
7. 5 と 6 は、API が enabled:false・404・失敗の時も守る（2f6fa4bb は API と関係ない決め）。

■9 AIX（自動）（決め e21c3fdc・a6670b45・66603d39）
1. 命令の一覧に入るのは第一希望の行だけです（自動便も、AIX の一手の enqueueAixPropertySearch も）。子の行は line_user_id を持たないので、同じ LINE の人の補いでも選ばれません。
   - 子の行の id が単独で来るのは、広げて検索の続き（search-widen-chain-server）と見張りの再検索（screen-watch-server.reSearchTemp）だけです。その時は普通のお客さんと同じに回してください（5件の決まりは当てない）。
2. API が enabled:true の時は、全部サーバーの次の手に従ってください（■10・■11）。順は次のとおりです。
   - first_narrow → first_widen →〔第一が5件未満〕second_narrow → second_widen →〔第一＋第二が5件未満〕third_narrow → third_widen → done（次のお客さん）
   - 第二・第三の無い人は first だけ。第三の無い人は second まで。
   - 第三へ進む線（第一＋第二で5件未満）は竹内さんが決めました（d95ead4e・12/28 17時台）。拡張は返った手を回すだけなので、線が変わっても拡張の変更は要りません。
3. 要確認: サーバーが hold（reason_code second_hold／third_hold）を返したら、その行を探さずに次のお客さんへ進み、いま／つぎ と要確認を出してください（決め fefdb910）。
4. 返った手の回し方・印の書き方・wait・done・守りは、■11 のとおりです。
5. enabled:true の間は、拡張の中の第二希望の道を全部通らないでください。
   - あなたの 2.8.391 の ~12237（第一希望が5件未満なら第二希望を後ろに足す）は消す
   - background.js（2.8.390）の第2希望の道: 12022 `if (_decLane.needTier2) _ranksQueue.push(2)`（サイトごとの第2段）、8193・8242（一括の tier_retry）、9154・9241（個別の第2希望）
6. enabled:false・404 の時は、今の 2.8.390 の動きのまま（印も書かない）。子の行が無い人の b_tier2（_ranksQueue）も消さない。
   - SECOND_PREF_CHILD が on で SEARCH_NEXT_STEP が off の間は、AIX（自動）で子の行は回りません。今は AIX（自動）を動かしていないので害はありません（66603d39）。
7. 進み具合（axlx_bulk_grasp）は「つぎ=第二希望（○○（第二希望））」のように、子の行を1人として出す（サーバーの now_label／next_label をそのまま出してよい）。

■10 次の手の API
GET {APIの元}/api/property-search-next
- 認証: 今の /api/search-audits と同じ（Authorization: Bearer <INTERNAL_API_SECRET> か x-automation-key）。読むだけで、DB に書きません。
- 引数:
  - customer_id … いま回している行の id（第一・第二・第三のどの行でもよい。サーバーが同じ人の行を引く）
  - cycle … 回のまとまりの id。AIX（自動）＝命令（automation_commands）の id。AIX（選択）＝拡張が選択の項目ごとに作る id（英数字と _ . : - で6〜80字。例 sel-1766800000000-k3f9）。同じ人の同じ回の間は同じ値を使い続ける
  - mode … auto（AIX（自動））／select（AIX（選択））
  - sites … その回のリアプロ・itandi（例 realpro,itandi。realnetpro の呼び名も可）。レインズは入れない（■12）
  - command_id … 自動の時の命令の id（省くと cycle を使う）
  - press … 選択の時だけ: pinpoint（既定）／wide。それ以外の値は 400。自動では見ない
- 応答（enabled:false）: {"ok":true,"enabled":false,"version":1} → 今まで通り
- 応答（enabled:true）の項目:
  - step … first_narrow／first_widen／second_narrow／second_widen／third_narrow／third_widen／wait／done／hold（third_* は 12/28 に足す）
  - side … first／second／third／null
  - target_id … その手を回す行の id（聞いた customer_id と違うことがある。第二・第三の番は、その行の id）
  - target_label … 「第一希望」「第二希望」「第三希望」（子の無い人は null）
  - sites … その手を回すサイト（要るサイトだけ）
  - is_wide … 広げての手なら true
  - widen_by_site … 広げての時のサイトごとの条件。今の広げての命令の payload と同じ形: is_wide・rp_update_days・sort（ad／updated）・max_pages・chain・update_days_plan（{v:1, by_customer:{<行の id>:{days, base_days, …}}}）・reason・early。選択で「広げて」を押した時は空（{}）＝押した「広げて」の今の広げ方のまま
  - reason_code／reason … 理由（下の一覧・reason は日本語の説明）
  - now_label／next_label … そのまま画面の「いま／つぎ」に出す文
  - retry_after_sec … wait の時、聞き直すまでの秒（最大30）
  - wait_left_sec … 判定待ちの残りの秒（上限は絞り込みの終わりから10分）
  - needs_check … 要確認の理由の配列。空でなければ画面に「要確認」と reason を出す
  - counts … {first, second, third, min_results:5}（次の段へ進むかの数。lower・upper・exact・unknown）
  - write … 点検に書く印 {next_step, next_cycle}（null の時は書かない）
  - cycle … {id, first_id, second_id, third_id, command_id}
  - need … サーバーの中で使う物（拡張は見なくてよい）
  - ok:false の時は error（HTTP 500）
  - 第三希望の無い人の応答は、今と同じ形のまま（third は null）
- reason_code の一覧:
  - first_narrow／first_widen／second_narrow／second_widen／third_narrow／third_widen … その手を回す
  - judging … 広げるかの判定待ち（送った物件をサーバーが1件ずつ判定するのを待つ・自動だけ）
  - narrow_running／widen_running … その手の点検がまだ終わっていない（finish の前に聞いた時）
  - material_missing … サーバーの読み直し（retry_after_sec 1 で聞き直す）
  - first_enough … 第一希望が5件以上＝第二希望へ進まない
  - first_count_unknown／first_count_missing … 第一希望の数が分からない＝0件と数えない・第二希望へ進まない（要確認）
  - second_enough … 第一＋第二が5件以上＝第三希望へ進まない（12/28 に足す）
  - second_count_unknown … 第一＋第二の数が分からない＝第三へ進まない（要確認・12/28 に足す）
  - second_hold／second_inactive／third_hold／third_inactive … 止めている（要確認）／動いていない状態
  - first_done／second_done／third_done … 済み
  - no_delivery_site … リアプロも itandi も無い回
  - target_missing … 選択の行が無い
- 名前（step・reason_code・項目）は、12/28 夕方の追記（下）で確定しました。変えたい名前があれば返してください。

- 12/28 夕方の追記（名前の確定・app/lib/search-next-step.ts で確かめた事実）:
  - step・reason_code・項目の名前は、この版で確定です（サーバーの作りが main に入りました）。
  - reason_code に second_count_missing（第二希望の行はあるが、第二希望の数が無い＝第三希望へ進まない）を足しました。
  - 自動で第三希望へ進むかは、この順で決まります。
    ① 第三希望の行が止めている／動いていない → third_hold／third_inactive
    ② 第一希望の数が無い → first_count_missing
    ③ 第二希望の行があり、その数が無い → second_count_missing
    ④ 第一＋第二の送れる物件（同じ部屋は1つ）が5件以上 → second_enough
    ⑤ 数が分からない → second_count_unknown（要確認）
  - 第二希望の行が無く、第三希望だけの人は、④⑤が first_enough／first_count_unknown になります（数えるのは第一だけ）。
  - 第二希望の行が止めている（second_hold）時は、第三希望を探さずに次のお客さんへ進みます。返りは step: done・next_label「つぎ：次のお客さん」で、needs_check に second_hold:<理由> が入ります。竹内さんが決めました（3ead658a・12/28 17時台）。
  - どの場合も、拡張は返った手をそのまま回すだけです（拡張が自分で数えたり、決めたりしないでください）。

■11 返った手の回し方（enabled:true の時）
AIX（自動）（1人ずつ）
1. cycle＝命令の id、customer_id＝第一希望の行で聞く
2. 返った手を回す
   - *_narrow: target_id の行の条件を今の読み直し（_refreshCustomerBeforeSearch）で読んで入れ、sites だけ検索・送付
   - *_widen: sites の各サイトを、人が「広げて」を押してから検索した時と同じ今の道で検索・送付（決め a6670b45）。新しい広げ方は作らない
     - リアプロ: background の _batchAutofill が axlx-switch-customer に is_wide:true を載せ、popup が客の切り替えのたびに広げてのボタン（.mode-btn[data-mode="wide"]）を押す（今の道のまま）
     - itandi: background の _resolveLocalFirst が resolution-core（popup と同じ決まり）を isWide で回す（今の道のまま）。itandi は竹内さんが詰めている途中なので、新しく作り込まない
     - その上に widen_by_site[サイト] の更新日・並び・ページ数を載せる（今の広げての命令を受けた時と同じ。点検の is_wide も true）
   - どちらも、その手の点検（search_audits）の intended に write.next_step と write.next_cycle を書く（サイトごとの点検の全部に）
   - sites の全部の点検の finish（結果）を送ってから聞き直す（先に聞くと narrow_running が返る）
3. 客完了 → リセット（空の確認まで）→ 聞き直す。新しい動きを作らない（広げても第二・第三希望も、次のお客さんへ移る時と同じ鎖＝リセット → 読み直し → 入れる）
4. wait: いま／つぎを出し、retry_after_sec 後に聞き直す（リセットは要らない）。判定待ち（judging）は絞り込みの終わりから最大10分
5. done／hold: いま／つぎを出し（needs_check があれば要確認）、次のお客さんへ
AIX（選択）: ■8 の 2 のとおり（返る手は1つだけ）。選択では judging は返りません。narrow_running／widen_running は、finish の前に聞いた時に返ることがあります。
守り
- 回したのと同じ手（step・target_id・sites が同じ）が直後にまた返ったら、印が届いていない（■13 の INTENDED_FIELDS 等）。繰り返さず、要確認にして次のお客さんへ
- 1人に聞く回数・時間の上限（目安 80回か2時間）を超えたら、要確認にして次のお客さんへ
- 失敗した手も済みとして数えます（サーバーは同じ手を2度返しません）。失敗の回は今まで通り error／error_kind を入れて finish してください

■12 API が失敗した時・レインズ
- その人の最初の問いで失敗（通信・500・404）→ その人は今まで通りの動き（enabled:false と同じ）
- 途中で失敗 → 30秒おきに3回まで聞き直し、だめなら要確認にして次のお客さんへ（自分で決めない・今までの動きと混ぜない）
- サーバーはリアプロと itandi の手だけを決めます。レインズの回は今まで通り拡張が回してください（sites にレインズを入れても無視します）。リアプロも itandi も無い回は聞かずに今まで通りでよいです

■13 拡張で足す物（2つ）
1. search-audit.js の INTENDED_FIELDS（37行目の一覧）に "next_step" と "next_cycle" を足す（足さないと pickIntended が落とし、サーバーがその回を見られない）
2. 点検の result に sent_room_keys を足す: その回で送った部屋の鍵の配列
   - 鍵＝ AxlxSentSkip.normName(建物名) + "|" + AxlxSentSkip.roomKey(号室)（sent-skip.js と同じ作り方）
   - AxlxSentSkip.usableName(建物名) が true の部屋だけ・重複なし・最大150・1つ200字まで。sent_count は今まで通り

■14 数え方（混ぜない・二重に数えない）
- 第二希望へ進むか: この回の第一希望の絞り込み＋広げての、リアプロ＋itandi の送った部屋（同じ部屋は1つ）が5件未満
- 第三希望へ進むか: この回の第一＋第二の絞り込み＋広げての送った部屋（同じ部屋は1つ）が5件未満（竹内さんの決め d95ead4e）
- 新規の広げて: 今まで通り（通す物件が10件未満）。送った後のお客さんの広げて: 今まで通り（累計の線）
- 数が分からない（失敗・途中で止まった・sent_count が無い・鍵が足りず5をまたぐ）は0件と数えない → 次の段へ進まない → 要確認

■15 止まって再開・複数の PC
- 状態は毎回 DB の点検から作り直すので、止まっても同じ cycle で聞き直せば続きからになります（同じ手を繰り返さない）
- 印（next_step）の付いた回には、今までの「別の命令で広げる」仕組みが命令を積みません。1人の最後まで同じ PC で回してください
- 分かっている弱い所: PC が落ちて cycle が捨てられると、その回の広げては行われません（次の命令は新しい cycle で絞り込みからやり直し）

■16 送付と結果
1. property_customer_id は子の行の id にする。会話は第一希望の行の会話（linked_conversation）。_writeCurrentCustomerStorage（popup.js）が物置の行で既にそうしているので、それを使う。
2. 名前の照合（AxlxBatchGuard.nameDrift）: LINE の見出しは第一の名前なので、末尾の（第二希望）（第三希望）を外して比べる。外し方は baseNameOf と同じ（末尾の「（…）」を外す）。物置の行で同じずれが起きていないかも確かめて返してください。
3. 送付済みは、第一・第二・第三の全部の id で見る（同じ人・同じ会話。サーバーの検索の除外と家族の id は、もう全部の id を見ています）。拡張が自分で送付済みの見分けを持っている所があれば、同じくしてください。

■17 駅名の読み替えの表（決め d58ff188・14章の続き）
① サイトの札の読み替えを DB から読む（14章 ① の形のまま。新しい口は作らない）
   - サーバーは、今ある GET /api/station-map の返りに aliases（[{site, name, label, line}]）を足します（表 site_station_aliases。main に入りました・本番の表に8行）。
   - 拡張は、起動の時に読んでいる _getLearnedMapsCached（background.js 6224・2.8.390）で返りの aliases を読み、ページに渡してください。aliases が無い・空の時は今まで通りです。
   - リアプロ: _stationNameMatch（page-script.js）の ALIAS に足す（今は window.AxlxRealproGuidePlan.STATION_NAME_ALIASES（realpro-guide-plan.js）だけ）。案内の matchStations も同じ表を使う。
   - ITANDI: ITANDI_STATION_ALIAS_MAP（itandi-guide-plan.js・今は 難波⇔なんば・北浜⇔大阪北浜 の2つ）に足す。
   - 同じサイト×札は、表の方を使ってください。
② 人の検索の回に、押した駅を読み戻す（page-script.js の人の検索の回・今は form: null）
   - スタッフが検索を押した時に、チェックの入った駅と路線の札を form.stations・form.lines に入れる（駅名と路線名だけ・お客様の情報は入れない）。
   - 同じお客様の直前の自動の回の run_id を prev_run_id に添える。これで「自動で押せなかった駅を、スタッフが何と押したか」がつながり、表を自分で学べます（これが無いと、表は人が書くしかありません）。
③ 押せなかった駅の記録に、その時の路線と出どころを足す（selectStationsByName・_audit.stations_missing.push）
   - 今は {name, line: null, label_count, sample}。line（その時開いていた路線の札）・via（area_plan／ローカルの読み）・budget_left_ms（駅の3分の予算の残り）を入れる。
④ intended を area_plan を当てた後に送る（_auditPostIntended）。今は当てる前に送るので、駅を押せた回でも「場所が無い」の誤報になる。
⑤ 組み込みの駅→路線の表の誤り2つ（popup-maps.js の 小路＝今里筋線 → 正しくは大阪市高速軌道千日前線／公園東口＝大阪モノレール本線 → 正しくは大阪モノレール彩都線）。サーバーの写し app/api/seed-maps/route.ts も同時に直す（試験 seed-maps-ext-copies-sync が写しの一致を見る）。
- 行番号は 14章を書いた時（2.8.380）の物があるので、関数名で探してください。14章の今の数字と確かめ方は、そのまま生きています。

- 12/28 夕方の追記（サーバーの直しが main に入りました・app/api/station-map/route.ts と app/lib/site-station-aliases.ts で確かめた事実）:
  - aliases の鍵は、配る行がある時だけ付きます。表が無い・空・読めない時は、今の返りのまま（鍵なし）です。
  - 守り（STATION_MAP_SERVE_STATIONS_ONLY）で外した行がある時だけ、aliases_held_back（外した行の数）が付きます。拡張はこの数を見なくてよいです。
  - 配るのは最大 500 行です。
  - 表の種は、今の拡張の2つの表と同じ8組です（リアプロ 6・itandi 2）。表と種は 12/28 に DB に入れました（本番の GET /api/station-map は今 aliases を返します）。

■18 サーバーで直した静かな壊れ（拡張の変更は不要）
- 止まった回（error／error_kind があり、読んだ行も送った物件も0）は「探せていない」と数えます（d785e7d8e）。拡張は error と error_kind を今まで通り入れてください。

■19 見本の応答（合成のデータ・お客さんの情報なし。偽の API にそのまま使えます）
第一希望の行 f1f1f1f1-0000-4000-8000-000000000001・第二希望の行 5e5e5e5e-0000-4000-8000-000000000002・第三希望の行 7d7d7d7d-0000-4000-8000-000000000003・cycle c0ffee00-0000-4000-8000-000000000001
・第一希望の絞り込みの後（全部の項目・第三希望の無い人）:
{"ok":true,"enabled":true,"version":1,"step":"first_widen","side":"first","target_id":"f1f1f1f1-0000-4000-8000-000000000001","target_label":"第一希望","sites":["realpro","itandi"],"is_wide":true,"widen_by_site":{"realpro":{"is_wide":true,"rp_update_days":null,"sort":"ad","max_pages":5,"chain":{"from":"pinpoint","kind":"new","pass_count":1,"threshold":10,"pinpoint_run_ids":["sa_1"],"pinpoint_started_at":"2026-12-27T02:30:00.000Z","site":"realpro","rp_update_days":null,"sort":"ad","max_pages":5,"cumulative":null},"early":false,"reason":"new_under_threshold","update_days_plan":{"v":1,"by_customer":{"f1f1f1f1-0000-4000-8000-000000000001":{"days":null,"base_days":null,"gap_hours":null,"last_search_at":null,"widened":false}}}},"itandi":{"is_wide":true,"rp_update_days":null,"sort":"ad","max_pages":5,"chain":{"from":"pinpoint","kind":"new","pass_count":0,"threshold":10,"pinpoint_run_ids":["sa_2"],"pinpoint_started_at":"2026-12-27T02:32:00.000Z","site":"itandi","rp_update_days":null,"sort":"ad","max_pages":5,"cumulative":null},"early":false,"reason":"new_under_threshold","update_days_plan":{"v":1,"by_customer":{"f1f1f1f1-0000-4000-8000-000000000001":{"days":null,"base_days":null,"gap_hours":null,"last_search_at":null,"widened":false}}}}},"reason_code":"first_widen","reason":"第一希望の広げてが要るサイト（realpro:new_under_threshold・itandi:new_under_threshold）","now_label":"いま：第一希望の絞り込み検索完了","next_label":"つぎ：第一希望の広げて検索","retry_after_sec":null,"wait_left_sec":null,"needs_check":[],"counts":{"first":null,"second":null,"third":null,"min_results":5},"need":[],"write":{"next_step":"first_widen","next_cycle":"c0ffee00-0000-4000-8000-000000000001"},"cycle":{"id":"c0ffee00-0000-4000-8000-000000000001","first_id":"f1f1f1f1-0000-4000-8000-000000000001","second_id":"5e5e5e5e-0000-4000-8000-000000000002","third_id":null,"command_id":"c0ffee00-0000-4000-8000-000000000001"}}
・ほかの場面（主な項目だけ。省いた項目は上と同じ形）:
何もしていない → {"step":"first_narrow","target_id":"f1f1f1f1-…01","target_label":"第一希望","sites":["realpro","itandi"],"is_wide":false,"reason_code":"first_narrow","now_label":"","next_label":"つぎ：第一希望の絞り込み検索","write":{"next_step":"first_narrow","next_cycle":"c0ffee00-…01"}}
第一希望の広げての後・第一希望が3件 → {"step":"second_narrow","target_id":"5e5e5e5e-…02","target_label":"第二希望","sites":["realpro","itandi"],"reason_code":"second_narrow","now_label":"いま：第一希望の広げて検索完了","next_label":"つぎ：第二希望の絞り込み検索","counts":{"first":{"lower":3,"upper":3,"exact":true,"unknown":[],"runs":4,"keyed_runs":4}},"write":{"next_step":"second_narrow","next_cycle":"c0ffee00-…01"}}
第三希望のある人・第二希望の広げての後・第一＋第二が4件 → {"step":"third_narrow","side":"third","target_id":"7d7d7d7d-…03","target_label":"第三希望","sites":["realpro","itandi"],"reason_code":"third_narrow","now_label":"いま：第二希望の広げて検索完了","next_label":"つぎ：第三希望の絞り込み検索","counts":{"first":{"lower":1,"upper":1,"exact":true,"unknown":[],"runs":4,"keyed_runs":4},"second":{"lower":3,"upper":3,"exact":true,"unknown":[],"runs":4,"keyed_runs":4}},"write":{"next_step":"third_narrow","next_cycle":"c0ffee00-…01"}}（名前は ■10 の 12/28 夕方の追記で確定。細かい形は origin/main の app/lib/search-next-step.ts で確かめてください）
第三希望のある人・第一＋第二が6件 → {"step":"done","reason_code":"second_enough","now_label":"いま：第二希望の広げて検索完了","next_label":"つぎ：次のお客さん","write":null}
第二希望が要確認（場所が読めない）→ {"step":"hold","side":"second","target_id":"5e5e5e5e-…02","reason_code":"second_hold","reason":"第二希望は止めている（第二希望の場所が読めない（要確認・第一の場所で代わりに探さない））＝選んでいても探さない","next_label":"つぎ：次のお客さん","needs_check":["second_hold:第二希望の場所が読めない（要確認・第一の場所で代わりに探さない）"],"write":null}
判定待ち（第二希望の無い人・リアプロだけの回）→ {"step":"wait","target_id":"f1f1f1f1-…01","target_label":null,"sites":["realpro"],"reason_code":"judging","now_label":"いま：絞り込み検索完了","next_label":"つぎ：判定待ち（広げて検索をするか）","retry_after_sec":30,"wait_left_sec":540,"write":null}
第一希望が6件 → {"step":"done","target_id":null,"sites":[],"reason_code":"first_enough","now_label":"いま：第一希望の広げて検索完了","next_label":"つぎ：次のお客さん","needs_check":[],"write":null}
itandi の絞り込みが止まった（数が分からない）→ {"step":"done","reason_code":"first_count_unknown","now_label":"いま：第一希望の広げて検索完了","next_label":"つぎ：次のお客さん","needs_check":["first_count_unknown:itandi_narrow_failed"],"counts":{"first":{"lower":3,"upper":null,"exact":false,"unknown":["itandi_narrow_failed"],"runs":3,"keyed_runs":2}},"write":null}
・AIX（選択）（mode=select・押したモードの1手だけ・自動で広げない）:
選択でピンポイント・第一希望の絞り込みの後（送れた1件でも広げない）→ {"step":"done","side":null,"target_id":null,"target_label":null,"sites":[],"is_wide":false,"widen_by_site":{},"reason_code":"first_done","reason":"第一希望は済み（realpro:select_no_auto_widen・itandi:select_no_auto_widen）","now_label":"いま：第一希望の絞り込み検索完了","next_label":"つぎ：次のお客さん","needs_check":[],"write":null}
選択で「広げて」を押した・何もしていない（絞り込みを先に足さない）→ {"step":"first_widen","side":"first","target_id":"f1f1f1f1-0000-4000-8000-000000000001","target_label":"第一希望","sites":["realpro","itandi"],"is_wide":true,"widen_by_site":{},"reason_code":"first_widen","now_label":"","next_label":"つぎ：第一希望の広げて検索","needs_check":[],"write":{"next_step":"first_widen","next_cycle":"c0ffee00-0000-4000-8000-000000000001"}}
・一覧の行（SECOND_PREF_CHILD on・主な項目だけ）:
第一希望の行 → {"id":"f1f1f1f1-…01","pref_rank":1,"pref_label":"第一希望","display_name":"テスト太郎（第一希望）","second_pref_child_id":"5e5e5e5e-…02","third_pref_child_id":"7d7d7d7d-…03"}
第二希望の行 → {"id":"5e5e5e5e-…02","pref_rank":2,"pref_label":"第二希望","display_name":"テスト太郎（第二希望）","profile_label":"第二希望","parent_customer_id":"f1f1f1f1-…01","second_pref_parent_id":"f1f1f1f1-…01","second_pref_hold":null,"second_pref_parent_status":"property_search","status":"property_search"}
第三希望の行（要確認）→ {"id":"7d7d7d7d-…03","pref_rank":3,"pref_label":"第三希望","display_name":"テスト太郎（第三希望）","profile_label":"第三希望","parent_customer_id":"f1f1f1f1-…01","second_pref_parent_id":"f1f1f1f1-…01","second_pref_hold":"第三希望の場所が読めない（要確認）","status":"property_search"}

■20 手順書（流れの地図 app/lib/loop-flow-map.ts）— コードや手順書の文より先に地図を直す（CLAUDE.md の決まり 8・台帳 #1932 は Cursor の担当）
今の状態: 地図にあるのは、ピンポイントの流れ（リセット → 条件の読み直し → 入れる → 検索 → 並べ替え → 物件取得 → 客完了 → リセット）と、第2希望の分かれ道（b_tier2・拡張が自分で「第1希望で送れた件数が5未満」と決める）だけです。「ピンポイントの次に広げてをもう1回」の手もありません。
足してほしい手（拡張の変更と同じ commit で。目印（evidence）は拡張のコードに実在が要ります＝loop-flow-map.test.ts が見ます。名前は例です）:
1. AIX（選択）の入口に「選んだ項目を確かめる」の段（未選択は探さない・hold と止まった行は飛ばす）
2. b_next_ask（分かれ道・親 api_reload）: API が enabled:true で、その手の点検の finish を送り、客完了 → リセット（空の確認まで）が済んだ時、サーバーに次の手を聞く。行き先は b_next_widen／b_next_second／b_next_third／b_next_wait／api_reload（done・hold の時は次のお客さん）。目印の例: background.js の "property-search-next"。点検の印の例: next_step_ask（search-audit.js の KEEP_STEP に足す）
3. b_next_widen（分かれ道・親 api_reload）: 返った手が first_widen／second_widen／third_widen。次のお客さんへ移らず、リセットで空にしたあと、拡張の「広げて」を押してから、同じお客さんの条件を API から読み直して入れる → 検索 → 送付。行き先は api_reload
4. b_next_second（分かれ道・親 api_reload）: 返った手が second_narrow（第一の絞り込み＋広げてで送れた部屋が5件未満・第二希望あり・AIX（自動）だけ）。今の b_tier2 と同じ流れで、決める所がサーバーになるだけ
5. b_next_third（分かれ道・親 api_reload）: 返った手が third_narrow（第一＋第二で5件未満・第三希望あり・AIX（自動）だけ）。b_next_second と同じ流れ
6. b_next_wait（分かれ道・親 api_reload）: 返った手が wait。次のお客さんへ進まず、いま／つぎをそのまま出し、retry_after_sec ごとに聞き直す（最大10分・待っている間にもう一度リセットしない）。行き先は b_next_ask
7. b_tier2 の when に「API が enabled:true でない時だけ」「AIX（自動）の回の時だけ」「子の行が無い時だけ（second_state が child でない）」を足す
8. 客完了（customer_done）の文: 「第1希望で送れた件数が5未満で第2希望があれば同じ客でもう1回」の所に、「API が enabled:true の時はサーバーに次の手を聞く（b_next_ask）」を足す
9. どの分かれ道も 客完了 → リセット に合流すること（地図の約束3）。新しい段・分かれ道の印（audit）は search-audit.js の KEEP_STEP に実在させる。手順書の文（PANEL_PHASE_WORDS・learn-flow-steps の④から先）は地図から作る（手で書き足さない）
- パネルの言葉: 判定待ちなどは、サーバーの now_label／next_label をそのまま出す（パネルの段は増やさなくてよい）

■21 合成試験（合成データだけ）
| 試験 | 確かめる事 |
|---|---|
| S-a 一覧 | 第二・第三希望の行は重複にならずチェックが出る・display_name・第一 → 第二 → 第三 の順で第一のすぐ後ろ。物置は今まで通り重複。hold（「第二希望 要確認」「第三希望 要確認」）と申込中は選べない |
| S-b AIX（選択） | 第一・第二・第三を選ぶと 第一 → 第二 → 第三 → 次。第一が5件以上でも、選んだ第二・第三を探す。第三だけ選ぶと第三だけ。未選択は探さない。ピンポイントで物件が少なくても広げてを足さない。「広げて」を押すと広げてだけ。子の行が無い人を選んで第一が5件未満でも、同じ人の第2の段へ進まない（チェックの一括・お客さんを選んだ時の自動の検索の両方・API が off の時も） |
| S-c AIX（自動） | 偽の API で ■19 の順（first_narrow → first_widen → second_narrow → second_widen → third_narrow → third_widen → done）を回し、各回の点検に印（next_step・next_cycle）と sent_room_keys が入る。second_enough → 第三を回さず次へ。命令に子の行の id だけが来た（広げて検索の続き等）→ 普通に回す・5件の決まりは当てない |
| S-d 飛ばす | second_hold／third_hold・実効の状態が申込中 → 回さない・要確認と理由の印 |
| S-e 広げて | AIX（自動）の広げての回が、人が「広げて」を押した時と同じ条件で入る（リアプロ: 広げてのボタンが押されている／itandi: 今の広げてと同じ） |
| S-f 失敗・待ち | wait → retry_after_sec 後に聞き直す・判定待ちは最大10分／同じ手が2度返る → 要確認で次へ／enabled:false・404・通信の失敗 → 今の 2.8.390 と同じ動き（ただし選択の回は第2の段へ進まない） |
| S-g 送付 | property_customer_id は子の行・会話は第一の会話・名前の照合で止まらない（（第二希望）（第三希望）を外して比べる） |
| S-h 子の行が無い | AIX（自動）の b_tier2 の試験はそのまま緑。選択の回の b_tier2 の試験は「進まない」に期待を変える（変えた試験と理由を返す） |
| S-i 駅の読み替え | station-map の返りの aliases がリアプロ・ITANDI の読み替えに入る・aliases が無い／空の時は今まで通り・同じ札は表の方 |
| S-j 地図 | 新しい分かれ道が 客完了 → リセット に合流・印が KEEP_STEP に実在・b_tier2 の when に3つの条件・loop-flow-map.test.ts が通る |
既存の回帰は、第4版 12.6 の一覧をそのまま通してください。

■22 入れる順（全部、竹内さんの OK の後）
1. Cursor: 拡張と地図を作って、合成データで試す（■21）
2. サーバーの今日の直しを main に入れる → 済み（071fc2196・12/28 16:57。スイッチは off のまま。沿線の駅の第二と第三希望の段は、本番の SECOND_PREF_CUSTOMER_ONLY の中なので入れた時から作られる。12/28 の時点で付いたお客様は0人）
3. 拡張を出す（ext-release の手順で、反映を確かめるまで。enabled:false の間は今まで通り）
4. SECOND_PREF_CHILD を on にして、既にいる人の第二・第三希望の行を作る（11人＋第三希望の1人・決め ffefe6d2。行を作る前に一意の索引を当てる）
5. テスト用のお客さん（竹内さん本人）だけを回す時間に SEARCH_NEXT_STEP を上げ、AIX（選択）で試す（ピンポイント・広げて）
6. 点検の並び（search_audits の next_step）を数えて、順の崩れ0を確かめてから段を上げる
7. AIX（自動）は、竹内さんが質を見て決めてから（66603d39）

■23 まだ決まっていない事（竹内さんに聞く）— 12/28 18時台: 残りは 2 だけ
1. 第三希望へ進む線 → 決まりました（d95ead4e・12/28 17時台）: AIX（自動）で、第一＋第二の送れる物件が5件未満の時だけ第三へ進む（今の作りのまま）。拡張は返った手を回すだけなので、拡張の変更は要りません。
2. ■8 の 5 の最後: 手動など AIX 以外のモードでも同じ2か所を通るか（返してもらってから竹内さんに聞く）。
3. 第二希望の行が要確認（止めている）時に第三希望を探すか → 決まりました（3ead658a・12/28 17時台）: 探さずに次のお客さんへ（今の作りのまま・■10 の 12/28 の追記）。拡張の変更は要りません。

■24 返してほしい物
1. 拡張の版と commit・変えたファイルと理由
2. 確かめた事実（ファイル・行番号）と、推測（まだ確かめていない事）を分けて
3. 合成の試験の結果（■21 の各項目・緑／赤の数・期待値を変えた既存の試験とその理由）
4. API の項目で足りない物・名前を変えたい物（サーバーはこちらで直します）
5. sent_room_keys を付けられない場面（建物名が読めない等）があれば、その場面
6. 地図（■20）の差分と loop-flow-map.test.ts の結果
7. 残る限界と、竹内さんの判断が要る点（■23 のどれが残っているか）
