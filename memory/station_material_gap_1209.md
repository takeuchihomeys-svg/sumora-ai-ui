# 台帳 #739 駅の中の状態を材料に持たない駅（2026-12-09 作業員D）

## 何を数えたか
- 「17駅」は 11/25 の audit-route-foundation の最初の版（材料＝SUBSTATES の数だけ）で 0 だった駅。
  - 主の道の6駅: inquiry・pickup・viewing_scheduled・viewed・applying・won
  - 分かれ道の11: other_agent_viewing・competing_estimate・negotiation・cannot_come_soon・move_in_later・rank_offered・rank_waiting・new_arrival_wait・silent・postponed・viewing_lapsed
- applying と won は範囲の外（申込の書類の手前で切る・#738）なので、下の表は15駅。
- 今の版の数え（STATION_NEEDS と約束の流れも材料に数える）では、空きは分かれ道の12駅。
  - ただし STATION_NEEDS は「要る物の表」で、ブレインに届くのはスイッチが on の時だけ（STATION_STATE_LINE は env だけで読み、既定 off）。
- 使った物:
  - 竹内さんの番の照らし: `.claude/exam-cache/conductor-marks/route-progress-60d-2026-11-29.json`（60日・220番・地図の次の一手と合うか）
  - spec.json（会話の頭8字と時刻 ±6時間で駅に重なる問題）
  - brain-exam-baseline の最新の path.ok
  - DB は読んでいない。
- 外れ＝竹内さんの番で、地図の次の一手と合わない番（agree が aix_match・promise_match・reply_match・reply_invite の外）。

## 表（15駅）
| 駅 | 照らしの番／外れ | 外れの中身・試験で落ちる問題 | 要る状態 | 代わりになる今の札・材料 | 決定論で作れるか |
|---|---|---|---|---|---|
| inquiry | 14／1 | 確認の約束の AIX が1。q351・q394・q432・q475 ✕（どれも pickup と重なる番） | 初めての通か・初回に条件まであるか | customer-state の first・番の型 condition_feedback（STATION_NEEDS に出所あり） | 済み（足さない） |
| pickup | 27／9 | 答える返信 4（push_missed）・約束の後のお礼 3。q472（候補4件揃い→物件の AIX）✕・q475・q062・q336・q395・q524 ✕ | 探す約束の後か・送れる候補の数・約束の後のお客様の通の種類 | BRAIN_PICKUP_PROMISE_FLOW（pickup-promise-flow・既定 off）が候補の有無と竹内さんの決めの1行を入れる・b3476f983 の送れる候補の材料・札 candidates | 作れる。ただし既存の BRAIN_PICKUP_PROMISE_FLOW を先に試験する（重ねない） |
| viewing_scheduled | 18／15（一番多い） | 日時・待ち合わせが決まった後の了承の番に、竹内さんは返信で答える（地図は AIX）13。q335（当日の挨拶の AIX）✕・q205 ✕ | 内覧まで何日・待ち合わせの案内を送ったか・今日の挨拶を送ったか・案内の後のお客様の通 | 札 aix-state-card の viewing（daysTo・meetingSent・greetingToday）はあるが、AIX_STATE_CARD は shadow＝ブレインの入力に入らない | **作った（VIEWING_SCHEDULED_STATE_LINE）** |
| viewed | 1／1 | q488（申込のフォーマット待ちのお礼→返信）は結果なし | 内覧から何日・その後の感想・申込の意思・申込のご案内の有無 | VIEWED_STATE_LINE（9bada34b4・既定 off・試験待ち） | 済み（試験待ち） |
| 分:other_agent_viewing | 2／1 | 内覧に誘う返信 1（地図の外） | 他社で内覧した物件か・その結果 | なし（物件名と他社の語） | 作りにくい（例が2番） |
| 分:competing_estimate | 1／1 | 申込の意思の番に確認の AIX 1 | 他社の見積の金額・こちらの見積との差 | 札 estimate（こちらの見積だけ） | 一部（例が1番） |
| 分:negotiation | 0／0 | — | 交渉の中身・結果 | なし。交渉の結果は AIX の番（人だけが知る） | 足さない（AIX の番） |
| 分:cannot_come_soon | 0／0 | — | 来られる時期 | 入居時期・内覧の札 | 例が無い |
| 分:move_in_later | 6／6（全部外れ） | 竹内さんは約束の返信 5・見積へ 1。q482（入居まで約108日の初回→今から探す約束）✕ | 入居の希望まで何日・約110日の線の内か外か | 線の外（111日〜）は FAR_MOVE_IN_FACT（既定 on）。ROUTE_MOVE_IN_LATER_SPLIT（#737・既定 off）が次の一手を替える。**線の内の事実の1行は無い** | **作った（MOVE_IN_LATER_STATE_LINE）** |
| 分:rank_offered | 3／0 | — | 番手・前の申込の結果待ちか | 物件確認の札 | 外れ無し（足さない） |
| 分:rank_waiting | 0／0 | — | 番手の結果がいつ出るか | なし（管理会社に聞いて分かる＝AIX の番） | 足さない（AIX の番） |
| 分:new_arrival_wait | 1／0 | q521（新着待ちの中で家賃の上限を言い直した→絞ってピックアップの約束）✕ | 新着待ちに入った時・その後に条件の言い直しがあったか | 条件変更の分かれ道（condition_change）・meta.property_search_params | 作った（NEW_ARRIVAL_WAIT_STATE_LINE・既定 off・a1540228f・約束から何日＋約束の後の条件の言い直し・印 new_arrival_wait_state）。試験は q521＋竹内さんの番から足す問題で |
| 分:silent | 0／0 | — | 最後のこちらの通からの時間 | SILENT_SINCE_OURS_LINE（#805） | 済み |
| 分:postponed | 2／0 | q023 ○ | 延期の理由・次の時期 | 番の型 postpone_cancel | 外れ無し |
| 分:viewing_lapsed | 0／0 | q023・q487（customer-state の「実施は未確認」） | 内覧できたか | customer-state stageDetail「実施は未確認」（VIEWING_LAPSED_BRANCH・23a0758d4 で段の表で読む） | 済み（#621・試験待ち） |

## 作った2つ（既定 off・段の表で読む・app/lib/station-gap-lines.ts）
1. **VIEWING_SCHEDULED_STATE_LINE**
   - 地図の駅が viewing_scheduled の番だけ、事実の1行を入れる。中身は次の4つ。
     - 内覧は 今日／明日／N日後
     - 待ち合わせの案内を送ったか
     - 当日だけ、今日の挨拶を送ったか
     - 案内の後のお客様の通の数
   - 計算は札と同じ（buildAixStateCard）。何をするかは書かない。印は viewing_scheduled_state。
   - 効く問題の案: q335（当日・挨拶まだ）・q205、viewing_scheduled の ○ の問題（q044・q108・q357〜q361・q461〜q464 ほか）を悪化の見張りに。
2. **MOVE_IN_LATER_STATE_LINE**
   - 入居の希望まで約110日の線の内の時だけ、日数と「線の内」の1行を入れる。竹内さんの決め 11/28・12/07（線の内は時期の約束にせず今から探す）の一句を添える。
   - 出す範囲は、分かれ道 move_in_later の番は 0日から、ほかの駅は 45日から。
   - 線の外は FAR_MOVE_IN_FACT が既にあるので重ねない。印は move_in_later_state。
   - 効く問題の案: q482、move_in_later に重なる q175・q320・q396・q459・q507・q512。

## 次の候補（作っていない）
- pickup: BRAIN_PICKUP_PROMISE_FLOW の試験が先（q472・q475 がそのまま効く問題）。
- new_arrival_wait: 新着待ちの後の条件の言い直しの事実（q521）。例が1問なので、竹内さんの番から問題を足してから。
