# 物件出しツール（AIX ツールの物件出し・ブレイン）部署の倉庫

## 2026-12-23 **サーバー 押せなかった駅・直せなかった言葉を自分で学ぶ形（拡張のコードは変えていない・W2・KB 1c8fe0f8）**
- 竹内さん（12/23）「駅とかを拡張ツール側が押せへんかったところってこっちに記憶されてるんかな。理解できてなかったところ。もしそれあるんやったら、そこもちゃんと理解できるように、自己学習できる方法にしたい。」
- **本番を読んだ（読むだけ）**: 原因の行（search_audit_causes）の駅・路線・言葉は 162種 364回で**全部 open・閉じた行0**＝覚えているが学んでいない。根の分け（台本の決まり）: 今の版で読める 52／場所の言葉（路線名など）37／大阪の外 18／場所でない言葉 21／路線を開いていない 23／何も押していない 2（19回）／こちらの誤字 2／路線の表の誤り 4／読み替えが要る 3。
- **根の根**: station_map の 113行（否定の控え unknown 106・town: 3・not_station 3・typo: 1）を GET /api/station-map が全部「学んだ駅」として配り、resolveStation が完全一致で駅にしていた（特に決めてません・入居時期・急ぎ・柏里・堀江・新町… が駅として押される）。12/08 の印はどの読み手も見ていなかった。
- **スタッフが手で押した駅は記録に無い**: 人の検索の回は `form: null`（page-script.js:10193）・動きの記録は中身を持たない。
- 足した物（枝 w2-ext-station-learn-1223）: 根の分けの純関数 `app/lib/station-miss-learn.ts`（試験 88）・台本 `scripts/station-miss-learn.ts`（読むだけ・`--apply-close` で後で押せた行を閉じる・まだ流していない）・スイッチ `STATION_MAP_SERVE_STATIONS_ONLY`（既定 off・on で配る口が駅でない行を外す・外す行はコードの駅の表 657駅に無い＝seedMapsIfEmpty は書き直さない）・点検の1行 `station_learn_closing`（check-improve-flow・12/23 本番は赤: 113行を配っている・7日に開いた12種・14日で閉じた0）。
- Cursor への頼み: `chrome-extension/AUTO_MODE_HANDOFF.md` の 14（読み替えを DB から・人の検索の読み戻し・押せなかった駅の記録に路線と出どころ・intended を area_plan の後に）。
- 竹内さんの OK 待ち: 新しい表 site_station_aliases・確かな学びは毎回聞かずに入れてよいか・`--apply-close`・町の語（柏里・野里・花川）の駅・大阪の外の扱い・station_map の路線の直し（公園東口・小路・東寝屋川）と誤字の行。

## 2026-12-08 作業員D: desired_area を駅の表（station_map）の token の列挙で書く（スイッチ DESIRED_AREA_STATIONS_STORE・既定 off・枝 d-area-stations-1208）

竹内さんの依頼（12/08・最優先）は、客の desired_area が生の「大阪駅、御堂筋線（梅田乗り換えなし）の駅（15分前後まで）」のまま残り、拡張が読み直してずれる件。
条件を書く口で、書く直前に desired_area を駅の表の token の列挙に直す。
- 純関数（`app/lib/desired-area-stations.ts`）:
  - 通勤型は `customerAreaPlan` の駅を使う。分の短い順で、上限は AREA_PLAN_MAX_STATIONS。
  - 具体の駅だけの書き方は `parseAreaWant` の駅を使う。路線・地名・方角が混ざる物は今は触らない。
  - 駅と区（所在地）が混ざる結果は書かない。竹内さん 12/08 の訂正で、検索は所在地か駅のどちらか一方になったため。町の語（堀江・新町・〇〇周辺）も決め待ちで触らない。
- 寄せ方の正本は `app/lib/station-token-index.ts`:
  - 確かな行だけを使う（conf≥90 かつ realpro_lines あり）。
  - 同じ駅の行が2つあれば、conf → hardcoded の順で選ぶ（なんば(80)→難波(100)）。
  - 表と完全一致の語はそのまま使う（大阪梅田は梅田にしない）。
- 表に無い駅は desired_area に入れない。other_requests に「読めなかった駅: 〇〇」を書く。
- 竹内さんの決め 12/08:
  - other_requests の先頭に「エリアの元の言い方: <元の文>」を1行足す（重複させない）。
  - 履歴は各口の recordConditionHistory が old→new を残す。
  - 新しい列は作らない。
- 二度処理しない: 列挙をもう一度通しても同じになる形だけ書く。
- 駅だけの列挙は area_mode=station。
- 当てた口:
  - 受信のフォーマット／カジュアル／P4
  - brain_bridge（調停の後）
  - condition_brain
  - 画面 POST/PATCH
  - backfill-conditions
  - secondary-profile 作成・更新
  - sync-from-screening の新規作成
- 当てない口:
  - path_c: もう token 名を混ぜる。
  - restore/undo・scope: 元の値に戻す口。
- 12/08 続き（全件監査・実物402件を目で読んだ）: 具体の駅の書き方は、元の文の区切りごとの語が全部「出した駅」か「読めなかった駅」に当たる時だけ書く。
  - 監査で、黙って駅を落とす物があったため（「蒲生4丁目、鴫野、京橋」・「JR難波…なんば」・「梅田、新大阪まで車で10分」・「大阪堺市宿院駅」）。
  - 次の書き方も書き換えない: 「周辺・付近・あたり・ら辺・まで・分」、「阪神尼崎」など会社の前置き、「住之江」、駅名に「・」がある駅。
- 町か駅か決め待ちの語（`app/lib/area-town-words.ts`: 堀江・新町・島之内・南船場・江戸堀・東高麗橋・本庄西・喜連西）:
  - desired_area は書き換えない。
  - other_requests の末尾に「エリア要確認（所在地か駅か決め待ち）: 〇〇」を1行足す（条件の変更としては数えない）。
- 駅の表の穴埋め（`scripts/station-map-fill-1208.ts`・前後は scripts/data/station-map-fill-1208*.json）:
  - JR 11駅の reins_line＝東海道本線。
  - 阪堺・泉北・京阪・近鉄の33駅を足した（line_stations:1208・90）。
  - 我孫子道・住吉の路線を埋めた。
  - 大阪府・長田区・茨城を not_station に。鴨野を typo:鴫野 に。堀江・新町を town:大阪市西区 に。
  - line_stations で確かめた48行を confidence 90 に（同じ駅の別の書き方は上げない）。
  - line_stations の京阪交野線に JR 片町線の駅が混ざっている（津田 等）ので、その駅は足さない。
- 12/08 続き2:
  - 沿線区間（「御堂筋線（中津〜本町）」「御堂筋線の中津から本町」）は、line_stations の並びで両端の間の駅を全部書く。両端が同じ路線に無ければ書かない。
  - line_stations の京阪交野線を直した（JR 4駅を外し河内森を足す）。御堂筋線の新大阪・西中島南方の順も直した（前後は scripts/data/line-stations-fix-1208.json）。
  - ブレインのエリアの1行（`app/lib/area-plan-line.ts`・AREA_PLAN_LINE・段・既定 off・印 area_plan_line・持ち主の表 作業員D）。
  - GET ?id= の area_plan（`app/lib/area-plan-sites.ts`・AREA_PLAN_SITES_API・段・既定 off）。駅ごとの realpro_lines・itandi_lines・reins_line を station_map のまま返す。
  - Cursor への頼みは memory/cursor_request_1208_area_plan.md。
- 読めなかった駅の台帳（#994・12/08 午後）: `scripts/station-map-unread-candidates-1208.ts`（読むだけ・`--plan=` で案）。
  - 候補 66語のうち、駅として確かめられたのは、コードの駅→路線の表（seed-maps・拡張と同じ）にあるのに DB の行の路線が空の駅だけ。元は seed-maps を回し直していない事（deepseek_nearby・unknown の 80 の行が残っている）。
  - 案は 23駅（scripts/data/station-map-unread-1208.plan.json・.sql・前の値つき・まだ当てていない）。見送り: 高槻市（市と同じ字）・神戸三宮（「三宮」が JR 三ノ宮を落とす）・能勢電平野・妙見線平野（別名）。
  - seed-maps は回さない: 全部を上書きし、12/08 の印・確かさの直しを戻すうえ、コードの表の 難波（南海本線だけ）・桜井・橋本（同じ名前の別の駅）・岸里玉出 等で DB と違う 39駅がある。
  - 残りの語は市・区（神戸・名古屋）・町名・物件名・東京の駅などで、駅の表に足す物ではない。
  - 統括役が 23駅を当て済み（seed_maps:1208）。
- コードの表（seed-maps）と DB の食い違い（12/08 午後・`scripts/station-map-seed-drift-1208.ts`・読むだけ）: 23駅を当てた後で 20駅。
  - 駅ごとに コード／DB／line_stations／拡張の実際の検索（search_audits のリアプロ 90日）を並べた（scripts/data/station-map-seed-drift-1208.json）。
  - 案（scripts/data/station-map-seed-drift-1208.sql・.plan.json・まだ当てていない）: 11駅は DB をコードの値に直す（drift_fix:1208）・6駅は値を変えず印だけ（drift_hold:1208・竹内さんの決め待ち）。
  - seed-maps の守り（`app/lib/station-map-seed-guard.ts`・既定で守る・止める SEED_MAPS_KEEP_MARKS=off）: 印のある行（source に「:」・not_station）は書かない。コードの表が DB の路線を減らす行も書かない。空の欄で DB の値を消さない。
  - seed-maps の LINE_STATION_ORDER に京阪交野線を足した（無いと「表に無い路線を消す」で DB から消えていた）。
- 竹内さんの決め（12/08 午後）:
  - 町の語と「〇〇周辺」は近くの駅で探す。町→駅の表は app/lib/area-town-words.ts の AREA_TOWN_STATIONS（根拠は scripts/area-town-stations-1208.ts＝実際の物件の最寄り駅・検索で押した駅・地図の近さ）。口は townWordStations(word)（C の通勤の欄も使う）。スイッチ AREA_TOWN_STATIONS（段・既定 off・竹内さんに表を見せてから yuma）。
  - お客様の「難波」は南海の難波と地下鉄のなんばの両方（desired-area-stations の STATION_TOGETHER・なんばの行を確かな行に上げる SQL は station-map-seed-drift-1208.sql）。
  - 桜井・橋本は別の駅（今の大阪側の行のまま）・塚口は沿線の指定が無ければ両方・REINS はしばらく使わない。
  - 見つけた本番の誤り: 難波・淡路に印が付いた途端、「なんば」が JR難波・「淡路」が JR淡路 に寄った（寄せ方が hardcoded だけを採っていた）。会社の前置きの無い token を先に採るよう直した（station-token-index.ts）。
  - 監査 scripts/audit-desired-area-towns-1208.ts（全件・前後・黙って落ちる駅 0・二度処理 0）。駅＋周辺の案は scripts/area-station-around-1208.ts（まだ入れない）。
- 1人の書き戻しは `scripts/desired-area-stations-backfill.ts --dry|--write`（f216afb9 だけ・本番に出た後に統括役が回す）。
- 試験は `app/lib/__tests__/desired-area-stations.test.ts`（作り物の駅の表で22項目）。
- 残り:
  - 沿線区間の駅（line_stations）
  - 読めなかった駅の台帳
  - GET の area_plan に駅ごとの各サイトの線
  - station_map の穴埋め
  - ブレインの1行（area_plan_line）

## 2026-12-02 作業員D: 物件出しの条件の段（第一・第二・必須・NG・要確認）とエリアの読み方（サーバーのみ・拡張の変更なし・スイッチは既定 off・枝 d-relation-1201）

竹内さん（12/02 昼）「これ優先でここの部分細かく把握できるように強化していく。第２希望の部分も強化。お客さんによってちゃんと把握できるように」。
実例（ギガ賃貸のお客様・名前は伏せる）のヒアリングの答え: ③「1dkあれば嬉しいが1k5など、8畳あれば助かる」⑤「京橋行きやすいエリア、東淀川なども」。
拡張に届いていたのは「所在地: 京橋行きやすいエリア・東淀川」「1DK希望（1Kでも8畳あれば可）」だけで、次の2つが起きていた。
- 京橋に行きやすい駅が入らなかった。10/02 の area_plan が、区（東淀川）があるため作られなかった（area-want の isConcreteArea）。
- 1DK と 1K を1回で検索し、1K の広さの条件が無かった。

### 竹内さんの決め（memory fact_owner_decisions_1202_night.md の 25〜32）
- 25: 第一 1DK／第二 1K で洋室5帖以上。第一で物件が少なければ第二で検索し直す（件数の線 5件）。
- 26: 「行きやすい」は電車15分・乗り換え無し。「〜も・なども・や」は和集合。
- 27: どのお客様の書き方でも、項目ごとに第一・第二・必須・NG・要確認を読み分ける（土台→細分化→物差し→弱い所→ブレイン・AIX・ツールが同じ条件）。
- 28: 家賃・築・徒歩の小さな差は広げて検索で埋まる＝第二にしない。第二は広げて検索で埋まらない物だけ。
- 29〜32: ①「〇〇まで電車1本」＝乗り換え無しなら時間は問わない／② 周辺＝前後1駅／③ 線沿い＝府内の全駅／④ 最大で1LDK＝1K〜1LDK／⑤ ミナミ＝なんば・心斎橋／⑥ 自転車15分＝約3km／⑦ 車30〜40分＝区・市の一覧／⑧ N駅以内＝乗り換え無しで前後N駅／⑨ エリアの指定なし＝要確認／⑩「〜も検討可」＝エリアの第二／⑪ 古すぎなければ＝築は問わずリノベ優先／⑫「条件を1つ変えた物も」＝第二として別に探す／キタ＝梅田のまとまり。

### 拡張の「広げて検索」が広げる物（拡張を読んだだけ・段に分けない物の線）
| 項目 | 広げて検索 | 段 |
|---|---|---|
| 家賃の上限 | 10万以下 +5,000円・10万超 +10,000円（家賃が必須の人は上げない・wide-rent.js） | 分けない |
| 築年数 | +5年 | 分けない |
| 駅 | 前後1駅（4路線以上の同じ会社のハブ駅は足さない） | 分けない |
| 区（地域モード） | 難波・心斎橋のまとまりだけ | エリアは和集合 |
| 間取り | LDK→同じ部屋数の DK | 1LDK→1DK は分けない・1DK→1K は分ける |
| 広さの下限 | 自動では変えない | 分ける |
| 徒歩 | 変えない | 小さな差は分けない |

### 作った物
- `app/lib/condition-tiers.ts`（純関数）
  - 希望の強さの言葉の表（STRENGTH_WORDS）と、逆接の後の節の見分け。
  - 項目ごとの部分（parts）と、段（tiers・変わるのは間取り・広さ・エリアの検討可・条件を1つ変えた物も）。
  - 広げて検索で拾う項目（WIDE_ABSORBS＝家賃・築・徒歩）は第一に寄せる。
  - エリアの要確認の線: 指定なし・どの線か読めない「〜路線」・区の括弧の中の駅が別の区・読めない言葉。
- `app/lib/area-phrases.ts`
  - 言い方ごとの駅・区（1本・周辺・線沿い・ミナミ／キタ・N駅以内は L2 の `app/lib/station-direct.ts`）。
  - 自転車 1分0.2km・車 1分0.4km（区役所・市役所の座標）・「〇〇まで電車でN分」。
  - 駅名の揺れの寄せ（stationNameVariants・L2 の stationKeyOf に替える予定）。
- `app/lib/area-want.ts`: 「〜も・なども・や」の和集合（additiveConcrete・withAreaExtras）。物件の照合も同じ線。
- `app/lib/condition-tiers-server.ts`: お客様の一番新しい埋まったフォームの元の言葉＋フォームでない発言のはっきりした通勤の言い方（会話1つ・最新40通）。
- API: `/api/property-customers?id=` と `/api/property-brain/search-params` に `condition_tiers`。今のキーは変えない（古い拡張は読まないだけ）。
- `app/lib/form-area-raw.ts`: 埋まったフォームの⑤エリアを元の言葉のまま desired_area に（受信の line-webhook-text は1行）。
- スイッチ（どちらも既定 off・STAGED_SWITCHES の名簿）:
  - `PROPERTY_CONDITION_TIERS`: condition_tiers・エリアの和集合・自転車の分。
  - `FORM_AREA_RAW_KEEP`: フォームの⑤を元の言葉で列に。拡張の語の分解の直し（手順書 12章の5）が入るまで off。
- condition_tiers の形（例）:
  - tiers[0] = { rank: 1, floor_plans: ["1DK"], room_jo_min: null, rent_max: 63000 }
  - tiers[1] = { rank: 2, floor_plans: ["1K"], room_jo_min: 5, floor_area_min: 16, changed: ["floor_plan","floor_area"] }
  - area = { raw, plan（京橋15分・乗り換え無し＋extra 東淀川区）, phrases, stations, wards }
  - retry = { minResults: 5 }、parts・unsure・unread・renovated_first・relax

### Cursor に頼む所（`chrome-extension/AUTO_MODE_HANDOFF.md` 12章・未）
1. 段での検索し直し（第一で5件より少なければ第二の間取り・広さで）
2. 駅の一覧の入れ方（condition_tiers.area.stations・wards を使う）
3. 「行きやすい」を拡張で二重に読まない
4. 広げて検索の前後1駅も環状線を輪で数える
5. 語の分解で1文字の助詞（も・や・の・か）を捨てる

### 物差し
- `scripts/audit-condition-read.ts`: C の束 `.claude/exam-cache/condition-read-set.json`（39件）に当てる。晩の仕事として quality_daily の `condition_read:*` に書き、読み違いは gap-intake に流す。
- 輪の表の「条件の読み取りの地図」・DOMAIN_CLOSE_METRICS_NEW の `condition_read:all`・持ち主は D。
- 今（12/02 夕）: 全体 95.5%（321/336）・エリア 96%・間取り 97%・家賃・築・初期費用 100%。
- 残る外れ: cr032「天王寺区又はその周辺」（正解の起点が保育園の寺田町＝文からは読めない・L2 の wardHubStations で区の代表駅を起点に読む予定）。

### 試験
- `app/lib/__tests__/condition-tiers.test.ts`（60）
- `app/lib/__tests__/form-area-raw.test.ts`
- `scripts/lib/__tests__/condition-read.test.ts`
- L2 の `station-direct.test.ts`（106）・`station-direct-ways.test.ts`

### 確かめる手順（スイッチを on にする時）
1. Vercel の env に PROPERTY_CONDITION_TIERS（段階で）を入れる。
2. 実例のお客様で `?id=` を1回開き、tiers が2つ・area.plan.extra に東淀川区が出るのを見る。
3. 拡張の版を上げたら、1回だけ自動で検索して点検の記録の段（rank）を見る。

### 明日
- A のブレインの1行（material_marks.condition_tiers・A の枝で配線済み）。
- L2 の stationKeyOf・wardHubStations につなぎ替える。
- judge に段の札を付けるかは A が答案を見て決める。

---


## 2026-11-15 作業員K: 条件の読み取りと採点の当たりを数で測る・条件の書き手の取り合いを止める（既定 off）

竹内さん 11/15「AIX ツール（物件出し）との連携を細かく具体的に…お客さんの条件をちゃんと読み取る部分と正確なスコアリングの部分で、今の返信のブレインの質と比べて」。

### 測り方（読むだけ・費用0）
- 採点: `scripts/audit-prop-brain-score.ts --days=30 --fill`（正解＝スタッフの🌟。書き手は messages.staff_writer。ずれた項目は `app/lib/prop-brain-score-category.ts`）
- 条件の届き: `scripts/audit-condition-reach.ts --days=30`（既存）
- 条件の自動の書き込みの当たりと取り合い: `scripts/audit-condition-write-arbiter.ts --days=30`

### 30日の数（2026-11-15 時点）
- 採点（🌟の回 95・竹内さん 48・従業員 46）: 今の点の1位＝スタッフの🌟 40%（ランダム 23%）・竹内さん 40%（ラ 18%）・従業員 38%（ラ 29%）。
  本番の売上サポの🌟が束に残る回で、ツールの🌟＝スタッフの🌟 57%（竹内さん 59%・従業員 52%）。拡張の順位で🌟が上位3 91%・上位10 100%。売上サポで送った行のまとめの順位 10位以内 411/413。
  外れ 61回のずれた項目: AD 19・初期費用（敷礼0）13・合い方 8・同点 8・駅 6・家賃帯 5・築年 2（竹内さんの外れは初期費用 9・AD 8 が上）
- 条件の自動の書き込み 206行（format・p4・brain_bridge・condition_brain・path_c）・14日以内に画面で直された 0。
  取り合い・読み直し 8行（brain_bridge の同じ発言の読み直し 6・brain_bridge↔condition_brain の戻し 2）。根拠が物件の問い合わせ・書類だけの書き込み 9/118
- 物件顧客の行: 同じ LINE のお客様の重複 6人（sync-from-screening が 5ms 差で2行作る・片方は会話に結ばれない new_inquiry）・10倍の家賃 4行（全部その重複の行）・requirement_strength が入っている行 37/135

### 入れた物（2026-11-15 統括役の決め: CONDITION_WRITE_ARBITER は既定 shadow・SYNC_SCREENING_PC_GUARD は既定 on）
- `app/lib/condition-write-arbiter.ts`（純関数）＋`-server.ts`: `CONDITION_WRITE_ARBITER=shadow（既定）|on|off`。brain_bridge（generate-draft-bg-async）と condition_brain（property-brain-core）の書く前に通す。
  止めるのは ①同じ書き手が同じ発言からその欄を既に書いた（読み直し）②別の自動の書き手が6時間以内に書いた値を同じ発言から前の値に戻す（足した語が残りに含まれる片付けは止めない）③画面の直しより古い発言からの上書き。
  30日に当てると 8行止まり・人の直しと決まった戻しは 0行。8行は目で読んで全部止めるのが正しい側（ただし件数が少ない＝まず shadow）
- `app/lib/rent-units.ts`＋sync-from-screening: `SYNC_SCREENING_PC_GUARD`（既定 on・=off で戻す）で家賃の単位の直しと、同じ LINE のお客様の行が既にあれば作らずに結ぶ
- テスト: `app/lib/__tests__/condition-write-arbiter.test.ts`（実物の履歴の値で 23件）
- 画面の案: aix_feature_suggestions f1045de3（「条件の更新の案」の欄）

## 2026-11-15 続き（統括役の決めを入れる・次の3つ）
- 既定の切り替え: `CONDITION_WRITE_ARBITER` 既定 shadow（ログ condition-arbiter:shadow を1週間見て誤り0なら on）・`SYNC_SCREENING_PC_GUARD` 既定 on
- ① 書式の通の取りこぼし（家賃6）を確かめた: 6通とも行を作った時に値が入っていた（作る時は履歴を書かないので監査が「届いていない」と数えていた＝数え方の誤り・本当の取りこぼし 0）。
  代わりに見つけた読み違い: 「ちなみに同じ条件で間取りが3DKのものはございますか」で間取り「2LDK以上」を「3DK」に置き換えた（足すのが正しい）。
  「同じ条件で〜」は120日で7通あり、足す／場所の差し替え／他の物件の質問が混ざる＝決定論の線は引かない（迷う物＝案に回す）
- ② 物件の問い合わせから書く線: `CONDITION_INQUIRY_SHAPES_1115`（既定 on＝統括役の決め・=off で戻す）で condition-source-gate に2つの形（部屋の札「（3階/304/1LDK/30.58m²）」・
  「〇〇の初期費用を知りたい」「過去気になっていた物件」）。30日のお客様の発言 2,250通で種類が変わるのは4通（全部物件の質問）・
  audit-condition-source-gate の B（誤って止める）は 12→12 で増えない・D で止まるのは 88f68b の2行（その他に物件名・質問を書いた誤り）だけ。
  「根拠が物件の問い合わせだけ」の9行は、通の前後を読むと7行は正しい条件（根拠の id がその番の最後の通なだけ）で、本当の誤りは88f68bの2行
  ＋読み違い1（「出来れば35㎡超え…なければ小さくても」を floor_area_min=35 の必須にした＝できればの読み）
- ③ 送ってきた物件・刺さった物件の像: `app/lib/sent-like-fit.ts`（純関数）・`sent-like-server.ts`。`STAR_SENT_LIKE=on`（既定 off）で
  🌟の並べ方（StarSituation.like・合い方に上限10点）と judgeProperty（opts.sentLike → SENT_LIKE_HIGH +6／_LOW +3・加点だけ）に入る。
  当て直し `scripts/audit-star-sent-like.ts --fill`: 60日 211回（像のある回 82）で🌟の並べ方の1位 37→38%・後だけ当たり3／前だけ当たり1、竹内さんの番 43→44%（前だけ 0）・従業員は変わらない。30日は後だけ1／前だけ0。
  悪化が1回あるので既定 off のまま（竹内さんの番では悪化0）

### 2026-12-08 夜 作業員D: 第二希望の家賃（RENT_SECOND_TIER 既定 off・竹内さんの決め 12/08 20時）
- 決まり: 2つの額を書いた人（実物5人: 9d5c3c23・83391dda・235f6589・7beca4f5・f568a14b）は第一＝理想の額（小さい方）・第二＝上限の額。1つだけの人は第二＝第一＋1万（スタッフが件数の少ない時に上げた額で一番多い形 3/4: 37677382・206da1fa・00a98cde・10万超も +1万）。家賃が必須の人は作らない
- 形: condition-tiers `rentTiersOf`・`tiersOf` の t2.rent_max（changed に rent）。読みの1か所なので、ブレイン・カルテ・保存した段（CONDITION_TIERS_STORE）にも同じ段が入る
- 注意: CONDITION_TIERS_STORE が all＝GET ?id= は保存した段を返す。スイッチを上げても、条件を書き直すまで保存した段は古いまま（上げる時は保存した段を作り直すか、書き直しを待つ）
- 試験 `rent-second-tier.test.ts`（実物の言葉・1つの額は第一が off と1字も同じ）・監査 `scripts/audit-rent-second-tier-1208.ts`（重い読み＝22時以降）

### 2026-12-08 夜 作業員D: エリアの第一／第二（AREA_SECOND_TIER 既定 off・竹内さんの決め 12/08 夕・案B）
- 決まり: お客様が順を書いた時はその通り（第二希望・なければ・〜も検討可／でも可・〜でなくても可〈代わりが無ければ前後1駅〉）／駅だけで書いた人は同じ路線の前後1駅（stationAroundStations と同じ部品・同じ名前の駅は両方の路線）／第二から第一を外す／区・市・沿線・区間（〜）・車や電車の行き先・「どこでも」は作らない。「優先」「できれば」「尚良い」は残りがもう第一＝足す物なし
- 形: `app/lib/area-second-tier.ts`。condition_tiers.tiers[].area＝{stations, wards, added, from(first|order|adjacent), why, sites}。第一の段は今の area のまま。エリアだけの第二の段は stations＝added、間取り等も替えた第二の段は stations＝第一∪added
- 付ける所: API の出口だけ（property-customers ?id= は保存した段を重ねた後・search-params）。ブレイン・カルテ・保存した段は変わらない。sites は `condition-tiers-sites.sitesForAreas`
- 監査 `scripts/audit-area-second-tier-1208.ts`: 403件で第一が変わらない 403・第二あり 114（前後1駅 111・順 3）・順を書いた会話 6件の発言も当てた。目で読んで直した所: 車で/〜/線は作らない・「阪急 神崎川」の阪急は前置き・堺市（駅と書かない）は作らない・蒲生4丁目＝蒲生四丁目・「でも」だけの節は順にしない・「天王寺じゃなくても御堂筋線」の天王寺は外す
- 注意: 拡張が tiers[].area を読むまで off（今の拡張は rank 2 の間取り・広さだけ差し替える＝エリアだけの第二の段は同じ条件で探し直してしまう）

### 2026-12-08 夕 作業員D: 段を会話の入れ物の中で読む・「〇〇駅周辺」→隣の駅（STATION_AROUND_ADJ 既定 off）
- 竹内さんの決め（12/08 夕）: ①町→近くの駅の表 OK ②「〇〇駅周辺」は隣の駅まで広げてよい ③市の名前・「大阪市内」は所在地（大阪市内＝全区・会話で駅が分かる時は駅）
- 入れ物（ALS）: desired_area を書く口は全部入れ物の外だった（外で stagedOnGlobal を読むと会話 id も rollout_overrides も無い＝env の =on だけ・yuma/pct/all の表の段が効かない）。
  `storeDesiredAreaStationsFor` が自分で入れ物を作る（会話 id: 今の入れ物 → opts.conversationId → お客様の id（current.id・updates.id）に紐付いた会話）。画面の保存・条件ブレインは `desiredAreaStationsOnFor`。
  bg-async・同期・2つ目の探し物は会話 id を渡す。**line-webhook-text の p4・format_casual は current に id が無い→ all だけ届く（yuma で確かめるには A/C が `{ conversationId: convId }` を渡す）**
- 周辺: `stationAroundStations`（駅＋周辺／付近／あたり／辺り／近辺／近く／界隈・方面や沿いは入れない）→その駅と line_stations の前後1駅。
  路線ごとに「その token の realpro_lines にその路線がある」時だけ（JR難波の隣の今宮・近鉄の今里＝表の今里は地下鉄 を入れない）。1つの駅に読めない隣（河内永和）は入れない。「堺市周辺」等の市・区（駅と書いていない）と路線は駅にしない。
  監査 `scripts/audit-station-around-1208.ts`: 403件・周辺の区切り 68行・変わる 23行（目で読んで誤り0）・黙って落ちる0・二度処理0

## 毎朝の物件検索の3つの数（作業員D・2026-12-08 夜・統括役の頼み）
- 台本 `scripts/search-morning-counts.ts`（前の日 JST・`--write` で quality_daily へ）・決まり `app/lib/search-morning-counts.ts`・試験 `app/lib/__tests__/search-morning-counts.test.ts`。毎朝の1枚（scripts/self-improve.ts）が呼んで1行を出す
- metric は `morning_search:few_results`／`zero_results`／`staff_area_widen`／`ext_sent_overlap`（scope all）。`search:` にしない（統括Pro の1行が `like search_%` で読み、`_` が1字に当たって「最新の日」がずれるため）
- 分かった事（12/02〜07）: 終わった検索の多くで result が null（件数が読めない）・property_count 0 でも count_number/count_text/zero_reason が無い「件数の字が無い0」がある→別に数えて出す。送った物件の大半は画像から読んだ物（vision）で pickup_id が無く、拡張の物件と名前でも重ならない（30日: AIX で送った 130 のうち pickup_id 57・名前 58／画像 302 のうち 0）

## 12/08 夜 作業員D の追加（統括役の頼み）
- RENT_SECOND_TIER: 額が30万を超える時は第二を作らない（RENT_SECOND_MAX_FIRST_YEN・2つの額の一方が30万超でも第一を下げない）。全件監査の変な値5人のうち4人は 11/15 より前の sync-from-screening の10倍の家賃の行（会話に結ばれていない重複の行・本物の行は正しい額）。読む穴は 11/15 の SYNC_SCREENING_PC_GUARD（normalizeRentUnits）で塞がっている
- AREA_TOWN_UNKNOWN_PENDING（既定 off）: 町の表に無い「〇〇町（周辺）」も other_requests に「エリア要確認（所在地か駅か決め待ち）: 瓦屋町」の1行（area-town-words unknownTownWords・駅の表にある町＝大国町・弁天町は拾わない）
- 補充 scripts/backfill-desired-area-stations-1208.ts（既定は書かない・--apply --out= で前後を残して書く・history に backfill_area_stations_1208）。12/08 夜の数え: 402行のうち駅の列挙に変わる 100
- 瓦屋町の駅の案（area-town-stations-1208.ts --word=瓦屋町 --pat=中央区瓦屋町）: 松屋町・長堀橋・谷町九丁目・日本橋（表に入れるのは竹内さんに見せてから）
- 12/09 0時すぎ 竹内さんの決め2つ: ①瓦屋町を町の表に（松屋町・長堀橋・谷町九丁目・日本橋・谷町六丁目は入れない）→ 95d81930 に補充で当てた（前後は scratchpad backfill-kawaramachi-1209.json）②2つの額のうち安い方が駐車場代込みの時は第一を下げない（c2c15bbe／会話 235f6589 は 12万のまま・第二は第一＋1万＝13万・RENT_WITH_PARKING_RE）
- 12/09 未明 作業員D（統括役の頼み）: 「画像から読んで送った物件（source vision）が拡張の物件と0件重なる」の訳 → scripts/audit-vision-sent-vs-ext-1209.ts。vision は「会話に出た物件名（拡張の物件を含む）と照合できなかった行」の印なので、重なり0は定義でそうなる所がある（照合できた物は aix:property_send＋pickup_id 側に入る）。301件の訳: 送る前14日に検索なし 100・検索が終わっていない 61・区で検索 57・送った駅が検索の駅の外 42・お客様の行に結ばれていない 31・条件の内 7。30日の検索 607回のうち abandoned 428（stalled:realpro:none 352・うち 325 は steps も filled も空＝入力の前で止まった）
- 12/10 未明 作業員F（統括役の頼み 1・2・物件検索最優先）:
  - ① 条件の行が作られない穴（実物 effba46a: 最初の通が見出しの無い条件の答え「すぐにでも／4〜8／ワンケー／特に 桜川…／5／20…／トイレ風呂別 2階以上」で isFormatMessage に当たらず property_customers の行が無かった）。line-webhook-text は触らず webhook の外で埋めた: `condition-answer-read.ts`（決定論の読み・行の種類ごと・位置の数字は 家賃→徒歩→初期費用・URL/物件名/所在地/番号付きの書式/4行未満は読まない・間取り＋家賃上限＋エリアが揃う時だけ）→ `customer-from-answer.ts`（AUTO_CUSTOMER_FROM_ANSWER 既定 off）→ `ensureCustomerForSent` に fields/source を渡して作る（同じ LINE の行があれば結ぶだけ）。呼ぶ所は generate-draft-bg-async の入口（お客様の番・行が無い時・夜も動く）。90日の監査（お客様の3行以上の通 1,176）: 当たり10通は全部本物の条件の答え・行が無かったのは effba46a の1通だけ・誤って作る0
  - ② 敷礼0の加点（竹内さんの決め 12/10「点数を高くする・AIX ツールで判断・拡張は今まで通り」）: `zero-zero-single-room.ts`（ZERO_ZERO_SINGLE_ROOM 既定 off）。1K/1R だけの方で初期費用を書いていない方の敷礼0を +8 → +14（札 ZERO_ZERO_SINGLE_ROOM・加点だけ・敷礼0でない物件の減点・保留はしない）。90日の🌟の敷礼0の割合: 1K/1R だけ 書いた 42.1%・書いていない 50.9%／それ以外 書いた 31.1%・書いていない 24.6%。effba46a（「安ければ安いほど」・上限20万）は今の読みで「抑えたい」に当たらないので on でこの札が付く
- 12/10 未明 作業員F（統括役の頼み 案1・案2・竹内さんの決め）: 候補の敷礼が空（リアプロ 100%・itandi 37.6%）の穴を `deposit-key-fill.ts`（DEPOSIT_KEY_FILL 既定 off）で埋める。①リアプロの「敷金礼金」の列のセル（「なし なし」「0 1ヶ月」「なし 100,000円」）を見出しの位置で読む・「保証金償却・敷引」に 0 でない金額がある時は敷金を 0 にしない ②円だけの敷礼を家賃で月数に（0.5 月で丸め・0.5〜12）。enrichCandidate（新しい候補）と scoring-learning-episodes.judgeCandidate（過去の候補の読み直し・DB に書かない）の2か所。90日の当て直し: リアプロ 敷礼が分かる 0→12,636（敷礼0 7,597）・itandi 1,200→1,762・目で 80件照らして誤り0（scripts/audit-deposit-key-fill.ts）
  - 画像の読み（竹内さんの決め 12/10「itandi 型の物件概要の資料で敷金・礼金の欄が空白なら、なし（0）」）: property-image-read の指示に1行（IMAGE_READ_BLANK_DK_ZERO 既定 off）。実物9枚の off/on: 空白を 0 にできたのは 3枚・取りこぼし 2枚（LLM の揺れ）・空白でない値を変えたのは 0（タカシハイツの敷金1は備考のペット飼育時の敷金を読んでいた→ on で空白＝0 が正しい）
