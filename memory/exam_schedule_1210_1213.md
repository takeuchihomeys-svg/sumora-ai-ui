# 晩の試験の予定表 12/10〜12/13（2026-12-09 作業員C・統括役の頼み）

予約の台本は作っていない（統括役が見てから積む）。1晩の上限は $10（12:00 から数える）。

## 費用の数え方

- 見込みは係の関所と同じ数え方: **問題×回×$0.03**（ブレインの段）・$0.035（下書きの段）。
  - 係の晩の上限は、この見込みで数える。済んだ依頼は実費に置き換わる（`exam-cost-gate.budgetUsdOf`）。
  - 12/09 の実費は見込みより安い（2問の依頼で $0.05〜0.30）。
- 係が狙いの近くに守りを1問・1回だけ自動で足す（`EXAM_AUTO_GUARDS`）。1本あたり +$0.03 ほど。
- 最後の Claude の確かめは別に数える（1問1回 ≒ $0.19・`CLAUDE_BRAIN_USD_PER_REP`）。

## 予定表

| 晩 | 並び（上から積む） | 前提（親・地図の種） | 見込み |
|---|---|---|---|
| **12/10** | ① 作業員E の組1・6本（22:05 予約済み・`queue-night-1210-e.sh`） | なし（1スイッチ1本・`--env=<名>=on`） | $1.8 |
| | ② #873 APPLY_ROUTE_BACKPLAN（9問×3） | なし | $0.81 |
| | ③ #617 APPLY_ROUTE_NEXT_BY_TURN（12問×3） | なし | $1.08 |
| | ④ #739 VIEWING_SCHEDULED_STATE_LINE＋MOVE_IN_LATER_STATE_LINE を1本に（3問×3） | なし（2つとも親なし） | $0.27 |
| | ⑤ #1024 APPLY_READINESS_WIDE（26問×3）（統括役の決め 12/09: 12/10 に入れる） | なし | $2.34 |
| | ⑥ 作業員L2 l2-aim-nudge-exam-1210（AIX_BRAIN_AIM_NUDGE off/on×3・2通目 最大60問＝物件オススメ 30問＋物件ピックアップした・物件確認した 最大30問・会話 YUMA4・係の cmd・22:30 JST より後・`--cap-usd=2`）（統括役の決め 12/09・上限を $1→$2）。ブレインの試験とぶつかる時は L2 の方を後ろにずらす | なし（一言は LLM の後の決まった処理） | $0〜1（上限 $2） |
| | 計（②〜⑤ は予約済み `queue-night-1210-c.sh`・13:15Z。⑥ は作業員L2 が積む） | | **≒ $6.8〜8.3** |
| **12/11** | ① SEARCH_RESULT_PREF_LINE（13問×2・台本は用意済み `queue-search-result-pref-line-1211.sh`） | `EXAM_PREF_MAP_SEED=columns` | $0.78 |
| | ② PREF_MAP_MOVE_IN（11問×2） | 親 `PREF_MAP_BRAIN=on`（関所 SWITCH_PREREQ）・`EXAM_PREF_MAP_SEED=columns` | $0.66 |
| | ③ PREF_MAP_AREA_UNREAD（11問×2） | 親 `PREF_MAP_BRAIN=on`・`EXAM_PREF_MAP_SEED=columns` | $0.66 |
| | ④ #617＋#871＋#872 の組（6問×3） | 親 `APPLY_ROUTE_NEXT_BY_TURN=on`（関所 SWITCH_PREREQ）。12/10 の ③ が悪化0 の時だけ | $0.54 |
| | ⑤ #621 VIEWING_LAPSED_BRANCH（作業員D が問題を足した後・今は2問） | なし（`withLapsedViewing` は `withRefinedNext` の外で効く） | $0.18〜0.6 |
| | ⑥ MOVE_IN_LINE（入居の時期と期限の1行・12問×3）（2026-12-09 追加: 上げ忘れ） | なし | $1.08 |
| | ⑦ COMPANY_FACT_PRORATED_MGMT（日割は管理費込み・6問×3・下書きの段）（2026-12-09 作業員L2 の頼み） | なし | $0.63 |
| | ⑧ 作業員D の手元の台本（係の外・DeepSeek の安い時間に合わせる・DB に書かない）: `LLM_TEST_MODE=deepseek-all npx tsx --env-file=.env.local scripts/compare-image-read-rooms.ts --n=40 --out=.claude/exam-cache/d-compare-image-read-rooms-1211.json`（IMAGE_READ_ROOMS の off/off/on の読み比べ）（2026-12-10 統括役の頼み） | なし | $0.12 |
| | ⑨ SCREENING_STATIC_TEXTS_EXTRA（網に通す前に取り除くこちらの決まった文の足し）: 12/10 22:00 に手元で6問（q083・q039・q065・q405・q393・q568）を1回ずつ流して当たった文を集めた（$0.2・12/10 の晩）→ 12/11 昼に表へ入れて tsc-remote → 12/11 晩に off/on（同じ6問＋守り・下書きでなくブレインの段）（2026-12-10 統括役の決め） | なし | $0.5 |
| | 計 | | **≒ $5.1〜5.6** |
| **12/12** | ① 12/10〜11 で効いた物の最後の Claude（場面ごとに1〜2回・PRORATED は q160 を1回） | 前の晩の DeepSeek で悪化0・効きあり | $1〜2 |
| | ② 12/10〜11 で揺れて決まらなかった問題の積み直し | — | $0.5〜1 |
| | 計 | | **≒ $1.5〜3** |
| **12/13** | 空き（12/12 から押し出された物・足された問題の積み直し） | — | — |

- どの晩も $10 より下に置いた。他の作業員が積む分と、揺れの積み直しのための空きを残してある。
- #1024 は統括役の決め（12/09）で 12/10 に入れた。#1024 の26問のうち、他と重なるのは5問だけ（q161・q326＝E の組1、q414＝617、q090＝SEARCH_RESULT、q003＝AREA_UNREAD）。12/10 は E の組1・617 と同じ晩なので、q161・q326・q414 の off を共有できる。

## 各本の中身

| 本 | --switch / --env | --only | --eff | 回 | 出典 |
|---|---|---|---|---|---|
| #873 | `APPLY_ROUTE_BACKPLAN` / `APPLY_ROUTE_BACKPLAN=on` | q425,q476,q065,q057,q335,q400,q406,q341,q123 | q425,q476,q065,q057,q335 | 3 | built_off_apply_route_1209.md |
| #617 | `APPLY_ROUTE_NEXT_BY_TURN` / `APPLY_ROUTE_NEXT_BY_TURN=on` | q335,q053,q425,q065,q057,q461,q463,q108,q414,q353,q344,q406 | q335,q053,q425,q065,q057 | 3 | 同上 |
| #617＋871＋872 | `APPLY_ROUTE_ACK_SETUP_NOT_TODAY` / `APPLY_ROUTE_NEXT_BY_TURN=on,APPLY_ROUTE_ACK_SETUP_NOT_TODAY=on,APPLY_ROUTE_GREETING_SENT_SKIP=on` | q108,q461,q462,q463,q459,q464 | q464（守りだけだと値打ちの関所で止まる） | 3 | 同上 |
| #739 | `VIEWING_SCHEDULED_STATE_LINE` / `VIEWING_SCHEDULED_STATE_LINE=on,MOVE_IN_LATER_STATE_LINE=on` | q335,q205,q482 | q335,q205,q482 | 3 | 統括役の頼み |
| SEARCH_RESULT_PREF_LINE | `SEARCH_RESULT_PREF_LINE` / `SEARCH_RESULT_PREF_LINE=on,EXAM_PREF_MAP_SEED=columns` | q077,q116,q170,q393,q428,q455,q008,q009,q090,q372,q418,q546,q547 | q077,q116,q170,q393,q428,q455 | 2 | pref_map_consumers_plan_1209.md |
| PREF_MAP_MOVE_IN | `PREF_MAP_MOVE_IN` / `PREF_MAP_BRAIN=on,PREF_MAP_MOVE_IN=on,EXAM_PREF_MAP_SEED=columns` | q071,q089,q039,q050,q072,q097,q109,q113,q091,q137,q150 | q071,q089,q039,q050 | 2 | 同上 |
| PREF_MAP_AREA_UNREAD | `PREF_MAP_AREA_UNREAD` / `PREF_MAP_BRAIN=on,PREF_MAP_AREA_UNREAD=on,EXAM_PREF_MAP_SEED=columns` | q005,q065,q116,q204,q336,q003,q008,q091,q110,q156,q326 | q005,q065,q116,q204,q336 | 2 | 同上 |
| #621 | `VIEWING_LAPSED_BRANCH` / `VIEWING_LAPSED_BRANCH=on` | q023,q487（＋作業員D が足す問題） | 同じ | 3 | 台帳 #621 |
| #1024 | `APPLY_READINESS_WIDE` / `APPLY_READINESS_WIDE=on` | 台帳 #1024 の26問 | 同じ（守りは要らない: 他の419問は入力が同じ） | 3 | 台帳 #1024 |
| MOVE_IN_LINE | `MOVE_IN_LINE` / `MOVE_IN_LINE=on` | q446,q477,q449,q490,q425,q468,q494,q481,q484,q489,q445,q418 | q446,q477,q449,q490,q425,q468,q494 | 3 | 下の「MOVE_IN_LINE の問題」 |
| COMPANY_FACT_PRORATED_MGMT | `COMPANY_FACT_PRORATED_MGMT` / `COMPANY_FACT_PRORATED_MGMT=on`（`--stage=draft`） | q043,q060,q159,q160,q301,q513 | q060,q160,q301 | 3 | 作業員L2 の頼み（12/09） |

### MOVE_IN_LINE の問題（2026-12-09 作業員C）

- 1行が出る問題は 376問のうち 226問（入居の日が、登録の条件か会話で日にちに読める番）。広く効くので、入居の時期が判断に関わる番だけを選んだ。
- 余地（off の基準で外れ）:
  - q446（入居が先・あと78日・0/1）
  - q477（地図の駅: 入居時期が先・あと57日・0/1）
  - q449（検討中・期日・あと23日・2/4）
  - q490（入居時期の一般の問い #876・1/2）
  - q425（地図の状態・あと122日・1/4）
  - q468（確認の約束の流れ・あと124日・2/4）
  - q494（契約条件 #882・あと10日・0/2）
- 守り（off で合格）: q481（3/4）・q484（2/2）・q489（2/2）・q445（3/3）・q418（3/3）。どれも入居時期が先（#737）の番か、入居まで日のある番。
- 12/11 の他の本と重なるのは q418（SEARCH_RESULT）だけ。SEARCH は種ありなので、off は共有されない。

### COMPANY_FACT_PRORATED_MGMT（作業員L2 の頼み 12/09）

- 中身: 会社の事実 prorated_rent_mgmt（日割家賃は管理費込み・495627c56）。日割・前家賃・初月・月末入居の語の番だけ、材料に1行入る。
- 効きを見る: q060・q160・q301（正解は返信）。悪化を見る: q043・q159・q513（正解は AIX・2段）。
- 日割の言い方は下書きにだけ出るので `--stage=draft`。最後の Claude は 12/12 に q160 を1回。
- 今の6問は「日割がかかる」「1日入居は日割なし」の向きで、1日あたりの額を出す問いは無い。なので、この試験は悪化0 の確かめで、管理費込みの計算の効き目は測れない（作業員L2 の注記）。

## 前提（親のスイッチ・地図の種）

- **親が要る物**（`SWITCH_PREREQ` の関所が、親の抜けを積む前に止める）
  - 871・872 → `APPLY_ROUTE_NEXT_BY_TURN=on`
  - PREF_MAP_MOVE_IN・PREF_MAP_AREA_UNREAD → `PREF_MAP_BRAIN=on`
- **親の結果を待つ物**
  - 617＋871＋872: 12/10 の #617 単独が悪化0 の時だけ 12/11 に積む。悪化があれば外し、617 を直してから。
  - MOVE_IN・AREA_UNREAD: 12/09 晩の `c-prefmap-brain-1209-on3`（PREF_MAP_BRAIN 単独）が悪化0 の時だけ。悪化があれば 12/13 以降に回す。
- **地図の種** `EXAM_PREF_MAP_SEED=columns`
  - SEARCH_RESULT_PREF_LINE: 必須（地図の必須を満たす数の1行なので、地図が無いと何も出ない）。
  - MOVE_IN・AREA_UNREAD: 入れる。PREF_MAP_BRAIN の地図は、その回のブレインが書く物だけでは空のことがある。
    - 入れると、SEARCH_RESULT と off の回を共有できる（下）。
  - 種を入れた回は、種なしの前とは比べない（brain-exam が構成を分ける）。だから、種ありの本どうしでしか off を共有できない。
- **#621 の #617 との関係**: 親ではない。`withLapsedViewing` は `withRefinedNext` の外で効く（apply-route-map.ts 379行）。

## 同じ問題を使う物のまとめ方

係は「前（main の既定）」の答えを、構成（main・問題・回・下敷きの env・種）ごとに置き場で使い回す（exam-conductor.ts 1379行）。
だから、重なる問題は**同じ晩に続けて積めば、off の回は自動で共有される**。1本にまとめる必要はない。
共有が効くには、その晩の間 main に push しないこと（main が動くと構成が変わる）。

1本にまとめる（スイッチを同時に on にする）と、どちらの効きか分けられない。まとめてよいのは、効く場面が重ならない物だけ:
- **#739 の2本は1本にまとめる**。VIEWING_SCHEDULED は駅 viewing_scheduled の番だけ、MOVE_IN_LATER は入居が先の番だけに効く。q335・q205 と q482 は場面が別なので、効きを問題ごとに分けて読める（印は station-gap-lines の行で確かめる）。
- **873 と 617 はまとめない**。どちらも `applyRouteText`（地図の次の一手の文）を変え、q425・q065・q057・q335・q400・q406 が重なる。
  - 873 は単独の確かめ直し（前の悪化0 は古い main）が目的。同じ 12/10 に続けて積み、重なる6問の off を共有させる。
- **SEARCH_RESULT・MOVE_IN・AREA_UNREAD はまとめない**。どれもブレインへの1行を足すので、同じ問題で効きが混ざる。
  - 12/11 に3本とも種ありで続けて積み、重なる q116・q008（SEARCH と AREA）・q091（MOVE_IN と AREA）・q065 の off を共有させる。

晩ごとの重なり（off が共有される問題）:
- **12/10**
  - q065: E の days・depthv2 ／ 873 ／ 617
  - q057: E の phrase・rowsv2 ／ 873 ／ 617
  - q425・q335・q400・q406: 873 ／ 617
  - q335: 739
  - E の draft の段の本（days・shape1st・phrase・rowsv2）は段が違うので、ブレインの段の本とは共有されないかもしれない。brain の段の depthv2・readcand は共有される。
- **12/11**
  - q116・q008: SEARCH ／ AREA
  - q091: MOVE_IN ／ AREA
  - q065: AREA（種あり）。12/10 の種なしの q065 とは共有されない。

## 予約済みの物との重なり

- **作業員E の組1（12/10 22:05）**: 問題は q374,q065,q490,q094,q103,q106,q055,q161,q195,q002,q009,q010,q032,q081,q118,q057,q041,q326,q158。
  - 873・617 と重なるのは q065・q057 だけ（上のとおり、off を共有できる）。
  - #1024 の q161・q326 とも重なる。同じ 12/10 なので off を共有できる。
  - SEARCH_RESULT の q009 とも重なるが、12/11 の種ありとは構成が違う。
- **12/09 晩の作業員C の予約**（on3 と env 付きの積み直し3本）は 12/09 の晩で、この期間の外。on3 の q482 は 12/10 の #739 でも使うが、晩が違うので共有されない。
- **作業員E の `queue-night-1209-e.sh`（12/09 晩）**も期間の外。
- 他の予約の台本は scratchpad に見当たらない（12/09 時点）。

## 朝の決まり（竹内さんの指示 12/09「少しでも良くなれば本番にいれていけるように。とにかく本番にあげていけるようにくりかえしていく」）

- 朝に結果を読んだら、**悪化0 で効きが1問でもある物は、その朝に YUMA→pct:10 へ上げる案を出す**（上げるのは統括役）。
- **判断に使えない結果**は、原因を直して**翌晩に必ず積み直す**。「決められない」のまま置かない。
  - 判断に使えない結果とは: 基準なし／比べた問題が少ない／指紋が既定（env が届いていない）。
- 最後の Claude は pct:10 の後でもよい。待つために上げを止めない。外れが出たら、その場で off に戻す。

## 上げるまでの道（試験→YUMA→pct:10→all）

予定の日付は、全部が通った時の最短の日付。悪化が出たら、そこで止める。
「all」の日は pct:10 の見張りで落ち・誤りが0だった時。

| スイッチ | 試験の晩 | 朝の案（YUMA→pct:10） | all の目安 | 見張り |
|---|---|---|---|---|
| 作業員E の組1・6本 | 12/10 | 12/11 朝 | 12/12 朝 | 作業員E |
| APPLY_ROUTE_BACKPLAN（#873） | 12/10 | 12/11 朝 | 12/12 朝 | 作業員C |
| APPLY_ROUTE_NEXT_BY_TURN（#617） | 12/10 | 12/11 朝 | 12/12 朝 | 作業員C |
| VIEWING_SCHEDULED_STATE_LINE・MOVE_IN_LATER_STATE_LINE（#739） | 12/10 | 12/11 朝 | 12/12 朝 | 作業員C |
| APPLY_READINESS_WIDE（#1024） | 12/10 | 12/11 朝 | 12/12 朝 | 作業員C |
| SEARCH_RESULT_PREF_LINE | 12/11 | 12/12 朝 | 12/13 朝 | 作業員C |
| PREF_MAP_MOVE_IN・PREF_MAP_AREA_UNREAD | 12/11 | 12/12 朝。ただし親 PREF_MAP_BRAIN が pct 以上の時だけ | 12/13 朝 | 作業員C |
| APPLY_ROUTE_ACK_SETUP_NOT_TODAY・GREETING_SENT_SKIP（#871・872） | 12/11（12/10 の #617 が悪化0 の時） | 12/12 朝。ただし親 #617 が pct 以上の時だけ | 12/13 朝 | 作業員C |
| VIEWING_LAPSED_BRANCH（#621） | 12/11。問題が足りなければ 12/12 | 試験の翌朝 | その翌朝 | 作業員C |
| MOVE_IN_LINE | 12/11 | 12/12 朝 | 12/13 朝 | 作業員C |
| COMPANY_FACT_PRORATED_MGMT | 12/11 | 12/12 朝（q160 の Claude は 12/12 晩で、上げを止めない） | 12/13 朝 | 作業員L2 |
| PREF_MAP_ARBITER_PATHS（Webhook の条件の書き込みを関所に・再生で止める行 0） | なし（再生 12/09） | main に入ったら YUMA。12/10 朝に watch-pref-map-a で誤り0 なら pct:10 | 12/11 朝 | 作業員C |
| TIME_MAP_RECORD（記録だけ・試験なし） | — | — | 統括役が入れた時に all | 作業員C |

## 作業員C の持ちかけ（竹内さんの決め 12/09・KB 00a691b7 P1「１つ見つかればそこの改善に徹底する」）

各件を、細分化→直す→試験を予約→上げる、まで持ち切る。下の日時に動く。

| 件 | 直す日時（昼・試験の要らない作業） | 試験の晩 | 上げる目安 |
|---|---|---|---|
| #808 の次の段: TIME_MAP_LINE（ブレインへの1行）と、期限前の約束を本番で作るか | 12/10 10:00〜。1行の純関数＋既定 off。約束を作るかは、TIME_MAP_RECORD の all 後の記録で数える | 12/12 | 12/13 朝 |
| 内覧の日が2か所（状態の upcomingViewing・暦の内覧）から別々に届き、重なりをそろえていない | 12/10 14:00〜。日で突き合わせてそろえる純関数＋印 | 12/12（TIME_MAP_LINE と1本に） | 12/13 朝 |
| 「今日は管理会社が休み」がブレインに届かない | 12/11 10:00〜。出所を追い、届く道を作る（既定 off） | 12/12 か 12/13 | 試験の翌朝 |
| format・p4・path_c が関所を通っていない | **12/09 に前倒しで済み**（統括役の頼み 10:11・8882ec603・PREF_MAP_ARBITER_PATHS 既定 off）。30日の 129行の再生で止める行 0 | 晩の試験なし（ブレインの試験の道に Webhook は無い＝再生と見張りで見る） | 下の「上げるまでの道」 |

## 統括役の決め（12/09）

- #1024 は 12/10 に入れる（予約済み）。
- 617＋871＋872 の `--eff=q464` でよい。872 の効きは本番の影の比べで見る。悪化0 の確かめを優先する。
- #621 は、作業員D の問題の追加が 12/11 の昼までに無ければ、12/12 か 12/13 に回す。
- 12/11 の台本は、12/10 の朝の結果を見てから作る。

## built_off (b) の束の晩（2026-12-10 作業員D 経由の統括役の決め・作業員C が入れた）

- 束①〜⑦と⑨を、12/11 から順に入れる。⑧（#829・#379・#468）は、確かめ方が決まるまで入れない。
- 1晩の上限は $10。この束には1晩 ≒$6 まで使う（他の作業員と揺れの積み直しの空きを残す）。`--force` は使わない。
- 見込みは built_off_triage_1209.md の額（1問 ≒$0.12・悪化ありは ×1.5）。
- すでに予定にある物は二重に積まない。
  - #617・#873・#1024: 12/10。
  - #871・#872（#617 と組）: 12/11 ④。
  - #621: 12/11 ⑤。
  - #573: 統括役が pct:50 にしたので外した。
- **効く問題が台帳の辞書に無い物（triage の組4）**: 積む前の日の昼に、効く問題（`--eff`）を決める。決めないと、関所で「余地0」で止まる。
  - 該当: #625・#614・#747・#229・#578・#855・#590・#589・#595・#465・#674・#681・#211・#15・#307・#367。
  - #575 は D の q045・q174・q418・q435 を使う。#576 は D の18問を使う。
- 名簿に無かった27本は、10105a177（D）で段の名簿に足した。積むのは、それが main に入ってから（env の =on で積める）。

| 晩 | 並び（上から・係の上限に入る物から） | 見込み |
|---|---|---|
| 12/11（既存 ≒$5.1〜5.6 の後ろ） | ⑥ #304 COMPANY_FACT_SCREENING_DAYS_UNIFY（道の悪化あり・repeat 3）→ #175 BRAIN_READ_CANDIDATES（loadTimeOnly）→ #179 CONDITION_SHAPE_KEEP_FIRST_ONLY | +$1.5 ≒ 計 $7.1 |
| 12/12（既存 ≒$1.5〜3 の後ろ） | ① #612 ACK_PICKUP_AIX_PATH＋#625 ACK_FORM_COUNT_WITH_AIX（組・効く8／守り11）→ #626 BRAIN_RULE6_OPEN_PROMISE（loadTimeOnly・q559 込み）→ #737 ROUTE_MOVE_IN_LATER_SPLIT → #167 BRAIN_RULES_678_FACTS（q024・loadTimeOnly）→ #113 BROUGHT_SCREENING_NO_PROMISE | +$4.5 ≒ 計 $6〜7.5 |
| 12/13 | ③ #40 BRAIN_DEMOTE_SEARCH_EXHAUSTED（出し切り7問）→ #97 TWO_STAGE_STAMP_ACK → #229 TWO_STAGE_ACK_NO_CHECK → #574 BRAIN_LAYOUT_ASK_TEMPORARY（q077）→ #575 BRAIN_FAR_OTHER_FIRST → #576 BRAIN_GUARANTOR_WORDING（18問）／① #614 BRAIN_AIX_CATALOG_MAP → #439 INFO_FILL_MAP | ≒ $6.4 |
| 12/14 | ② #875 BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3（q045・repeat 3）／① #747 MATERIAL_PRIORITY／⑥ #246 LATENT_FIVE（loadTimeOnly）→ #195 COMPOSE_PHRASE_CATALOG → #271 COMPOSE_PLAN_ROWS_V2／⑦ #69 SENT_CONFIRMED_NOTE・#88 VIEWING_CONFIRMED_ACK_WAIT（`--flaky=q015`） | ≒ $7.1 |
| 12/15 | ④ #578 SITUATION_TIMELINE_WIDE＋#855 SITUATION_WRITER_TIMELINE_PROMISES（組）→ #590 TIMELINE_VIEWING_HOLD → #589 VIEWING_CONFIRMED_ONLY → #595 BRIEF_CARRY_TO_WRITER → #465 BRIEF_FILL_FROM_TYPE → #674 BRIEF_READ_EXTRA | ≒ $5.8 |
| 12/16 | ④ #681 TURN_READ → #211 BRAIN_RELATIVE_DATES（束で試験してから all）／⑨ #15 TURN_ELAPSED_TWO_CHOICE → #307 BRAIN_OWNER_BOOK_ONLY_BASE → #815 ACK_SOFT_NEXT | ≒ $5.1 |
| 12/17 | ⑤ AIX の文（exam-aix-text・1本 ≒$0.30）: #421 → #438 → #38 → #51 → #75 → #94 → #283 → #329 → #135 → #367（≒$0.96）。⑨ #330 PICKUP_FOCUS_ONE（AIX の文）。#827 AIX_BRAIN_READ_CARD は d-card-first-1210 の結果次第 | ≒ $4.3 |

- 悪化が出た物は、次の空いた晩に `--repeat=3` で1回だけ積み直す。
- 12/12 の Claude の確かめが膨らんだ時は、12/12 の① の後ろ2本（#167・#113）を 12/13 に回す。
- ⑤ の文が変わる物は、試験の後に提案タブを通す。
- 2026-12-10 統括役の決め: #53 COST_Q_OTHER_UNSENT は予定表から外した。本番30日でお客様の通の当たりが0（同じ正規表現で数えた）。判断に効く物なので、番が出るまで built_off に置く。
- 組4のうち、#578 SITUATION_TIMELINE_WIDE（18問）と #595 BRIEF_CARRY_TO_WRITER（13問）は、exam-switch-reach に効く問題の名簿がある。#625 は #612 の組の問題で積む。

## 印を足して試験をし直す5本（2026-12-10 作業員D 経由の統括役の決め・作業員C が入れた）

- 対象: #175 BRAIN_READ_CANDIDATES／#304 COMPANY_FACT_SCREENING_DAYS_UNIFY／#195 COMPOSE_PHRASE_CATALOG／#271 COMPOSE_PLAN_ROWS_V2／#179 CONDITION_SHAPE_KEEP_FIRST_ONLY。
- なぜやり直すか:
  - 台帳には「既定 on のコミット（悪化0 済み）」とあるが、その根拠は 11/03〜11/17 の古い試験。
  - 11/29 に「印が無い＝届いたか判定できない」で段が下がった。
  - stage は built_off のまま。
- 順番:
  1. 積む前の日の昼に、届いたかが分かる印（facts の印・`noteWriterMark` か marks）を足す。印の名前は `conductor-ownership.ts` の名簿にも足す。
  2. tsc-remote 0 を確かめる。
  3. off/on の試験をやり直す。
  4. 印の無い本は積まない（関所が「届きを判定できない」で止めるため）。
- 晩の割り振り（上の built_off の表の晩を使う・二重に積まない）:
  - 12/11 昼: #304・#175・#179 に印を足す → 12/11 晩に積む（表の ⑥ の3本・+$1.5）。
  - 12/12 昼: #195・#271 に印を足す → 12/14 晩に積む（表の ⑥ の後ろ2本）。
- 1晩の上限 $10 の内に収める。

## 日付の土台 PROMPT_TIME_WORDS_LEDGER × FC_REVISION_NOW（2026-12-10 作業員L2 経由の統括役の決め・作業員C が入れた）

- 中身:
  - PROMPT_TIME_WORDS_LEDGER（L2・2d09da0b2・既定 off）: 前の日の時の語を含む発言を、発言日と何日前を付けて生成・AIX の文に渡す。最終チェックの formatHistory に月日と曜日を付ける。
  - FC_REVISION_NOW（C・f2900573f・既定 off）: 書き直しに【現在時刻】と日付つきの履歴を渡す。
- 重なり: どちらも final-check の履歴に日付を足す。FC_REVISION_NOW の formatHistoryDated と、L2 の formatHistory の日付を、取り込みの時に1つにまとめる（どちらが先に main に入るかで C が直す）。
- 12/11 晩に積む。下書きの段・--repeat=2・≒$1.5。
  - 両方 off（baseline）／両方 on（env PROMPT_TIME_WORDS_LEDGER=on,FC_REVISION_NOW=on）。2d09da0b2 は main にある（L2 12/10 夜）。12/11 昼に formatHistoryDated を L2 の jstTime に1つにまとめてから積む。
  - 悪化が出たら、片方ずつの on を 12/13 の空きに積み直す。
- 問題:
  - ① aya の型: L2 の数え直し（audit-draft-time-words.ts --exam・1f20fa718・60日）で使える番は aya 以外に無し（3d2b1f6a は申込・7ec16043/c40e1625 はずれでない・ae321772 は申込の門）。効きの問題は作らない。効きは本番の影の比べか、段を上げる前後の30日の数え（audit-draft-time-words.ts）で見る（L2 と C の合意 12/10 夜）。12/11 晩の束は守りだけの悪化0の確かめ。
  - ② 守り（今日の話だけで、前の日の時の語が無い番）: 今夜の c-fc-revnow-1210 の守り 10問から選ぶ。
- 前の晩（12/10）の c-fc-revnow-1210（FC_REVISION_NOW 単独・守りだけ）が悪化0 であることを前提にする。

## 書き出しの「かしこまりました」（2026-12-10 統括役の決め・竹内さん 19:00「変な部分でかしこまりました等入る・古いルールが原因」）

- D の書き出しの決まり O01〜O34（scripts/lib/opener-adders.ts）のうち、最有力の O19（了承のセルの手本の1行目）と O01（行動要求ありの既定の枝）を材料に下げる案。D の30日の数え（opener-*.log）で O02・O20 の方が多ければ、そちらに切り替える。
- 12/11 晩に積む。下書きの段・--repeat=2。
  - 効き: q600（516631e4 初回の問い）・q585（effba46a 送り返し4件）。加えて、12/11 朝に D から受け取る O19・O01 に当たる番（スタッフは「かしこまりました」を使っていない・申込の書類の前）を2〜3問。
  - 守り: q597（54f412ce「1月から入居」）・q571（f462a566 2件を選ぶ）。スタッフが「かしこまりました」を使った番。
- 問題のコミットは 550c1dbcb。統括役の了承済み。

## 12/11 晩 H4_CELL_STRIP（F・枝 f-root-cause・統括役の決め 12/10）
- 束 c-h4strip-f-1211: H4_CELL_STRIP=on。F のコミット f5ebd5196（f-root-cause・tsc-remote 0）を 12/11 昼に台本へ足す（走っている queue-night-1211-c.sh は書き換えず、別の台本で足す）
- 効き: q597（CR_ANY 54f412ce・確認の約束を ng に含む）・q601（ANY_QUESTION fd241181）・q602（PS_QUESTION 9faff2ec）・q603（ANY_FAREWELL a8dd6ec6）
- 守り: q604（ANY_QUESTION af1911b6・本質に確認あり）・q605（PD_QUESTION 110b3053）・q606（PS_POSITIVE fff5b6a3）・q607（型なし 54f412ce No.113）
- 4つの型で「スタッフも確認を送った」H4 の番は30日に無い → 守りは同じ型の本質に確認がある番1つ＋近い型3つ（F の指定どおり）

## 12/11 晩 BRAIN_DIR_FULL（D・W18・枝 d-w18-1211 67121e2ef・統括役 12/11 01:11）
- 束 c-dirfull-d-1211: BRAIN_DIR_FULL=on・下書きの段・--repeat=2。67121e2ef が main に無ければ D の写しで回す
- 効き: q556（fd241181 11/19・消えた手＝内覧・既存）・q608（54f412ce 11/15・消えた手＝申込）
- 守り: q609（4e5daff0 12/10・方向の後ろに「頼まれていない内覧・申込の一文は足さない」・スタッフは内覧・申込なし）

## 12/11 晩 TWO_STAGE_KEEP_BRAIN_AIX（F・B21・枝 f-root-cause・統括役の決め）
- 束 c-b21-keepaix-f-1211: TWO_STAGE_KEEP_BRAIN_AIX=on・ブレインの段・--repeat=2。F のコミット 319f17b8d（f-root-cause・tsc-remote 0）。main に無ければ f-root-cause の写しで回す
- 効き: q610（043502cc check_question→viewing_invite）・q611（af78236a pickup→property_send）・q612（110b3053 check_question→property_check_result）
- 守り: q613（2cb0feb7 名簿の外 pickup_unless_ack・約束の返信）・q614（8739fa57 初回の挨拶 brought_both）
- 30日の当て（F）: 名簿 check_question・pickup だけなら直る3・悪くなる0。brought_estimate を足すと直る+5・悪くなる+1

## 12/11 晩 TWO_STAGE_KEEP_AIX_AFTER_PROMISE（F f619556d2・枝 f-root-cause・統括役 12/11 朝）
- 束 c-b21-afterpromise-f-1211: TWO_STAGE_KEEP_AIX_AFTER_PROMISE=on・ブレインの段・--repeat=2。main に無ければ f-root-cause の写しで回す
- 効き: q615（2cb0feb7 11/15 約束の直後「いつ頂けますか」→property_send）・q616（fc32c8f3 12/08 こちらの通の後 afterOurs→property_send）
- 守り: q617（3623ee42 11/15 約束の後に条件を足した）・q618（8739fa57 11/15 ピックアップの一文の後に条件）
- spec は main を先に（c-aya の昼の合流）・写しへの同期は合流の後

## 12/11 晩 CURRENT_PROPERTY_CARRY（F・枝 f-root-cause）→ 積まない（統括役の決め 12/11 朝・30日で効き1番・害の恐れ3番）。問題 q619〜q624 は spec に残す
- 束 c-propcarry-f-1211（F dace139b0・f-root-cause・tsc-remote f-carry-tsc2 0）: CURRENT_PROPERTY_CARRY=on・ブレインの段・--repeat=2。物差しは spec の property（current_property）と道
- 効き: q620（7f73dc32 こちらの通の後→セリーニオルニス・30日で効く番はこの1番だけ・F の数え直し 12/11）。q619（dbe2cf9c）は問いの番で持ち越さない＝守りに回す（q621 は F の線で持ち越さない番なので束に入れない・F 12/11）
- 守り: q619・q622（51bdf318 ポリアフを聞いた→今の物件はポリアフ）・q623（51bdf318 似た物件を探す）・q624（3623ee42 新しいエリア）
- 注: 「null のまま」は spec の property では測れない（期待が空は採点しない）。守りは道と、別の建物の名前（q622）で見る。2cc8695b（こちらの探す約束の後）は正解の手が決まらないので外した
