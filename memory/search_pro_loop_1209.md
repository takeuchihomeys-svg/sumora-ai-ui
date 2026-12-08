# 台帳 #474 統括Pro の質 → 試験と自己改善のサイクル（2026-12-09 作業員L2）

統括役の頼み（12/09 朝）: 今の物差しが「どこで数えられ、どこにつながっていないか」を表にする。
物件検索の外れ（0件・条件違い・こだわりの地図との食い違い）を毎日数えて一番弱い所を出す口が無ければ、最小の純関数と台本（記録だけ・既定 off）を作る。

## 1. 今の物差しの表（ファイル:行）

| 物差し | 数える所 | 書く先 | 読む所（つながっている） | つながっていない所 |
|---|---|---|---|---|
| 土台 F の ✓数（ok_n／total・missing_n） | `app/lib/learn-foundation-audit.ts:315` auditLearnFoundations（ok_n は :2589） | 統括Pro の meeting.evidence（learn_supervisor_log） | 呼ぶ: `app/api/human-learn-profile/route.ts:496`・`app/lib/learn-bundle-scene-meta.ts:192`／統括: `app/lib/learn-supervisor.ts:1441`・:3561・:4459／数: `app/lib/search-pro-exam.ts:44` parseFoundationScore → :222 searchQualityRows → `app/lib/search-quality-daily.ts:25` → quality_daily `search_found_ok:<site>`・`search_found_critical:<site>`（`app/api/cron/supervisor-think/route.ts:138` 毎晩） | 統括Pro 自身の土台の状態だけ。検索の答えの良し悪し（0件・条件違い）は入らない。試験（brain-exam）には入らない |
| pro-cause-relearn（原因→直し→再学習） | `app/lib/pro-cause-relearn.ts:94` buildCauseRelearn | 統括Pro の答え（foundation_gaps）・evidence | `app/lib/learn-supervisor-pro.ts:25`・:588-603／原因の型の数: `app/lib/search-pro-exam.ts:73`・:234 → quality_daily `search_cause_layer:<層>:<site>` | 原因の型の数は出るが、直した後に外れが減ったかを見る数が無い（前後の比べが無い） |
| learn-supervisor（統括）の audits | `app/lib/learn-audit-summary.ts:250` summarizeAudits（search_audits の完走・止まり・原因） | 統括の材料（`app/lib/learn-supervisor.ts:416` audits） | `app/api/human-learn-profile/route.ts:161`・`app/lib/human-learn-brain.ts:956` | 「機械が最後まで動いたか」だけ。結果が条件に合っていたかは見ない。quality_daily には書かない |
| 自動モード完成度 | `app/lib/search-pro-exam.ts:56` parseCompletion | quality_daily `search_pro_completion:<site>` | 毎朝の1枚 `scripts/self-improve.ts:819` → `scripts/lib/supervise-pro-line.ts:8`（前の日・前の週と比べ、下がれば直しの候補） | 同上（統括Pro の自己申告の数） |
| 段A の判定の外れ（凍結10件の再生） | `scripts/search-pro-exam.ts:98`・`app/lib/search-pro-exam.ts:147` replayCase／:169 judgeCase | quality_daily `search_pro_misjudge` | supervise-pro-line（入り始めたら）・`app/lib/metric-map.ts:186` | 手で回す台本だけ（毎晩の cron・試験の統括 exam-conductor には無い） |
| 検索の毎日のまとめ（失敗・重い札） | `app/lib/search-audit-daily.ts:68` buildDailyDigest | cron_run_logs（`app/api/cron/search-audit-daily/route.ts`・JST 19:40） | 画面 `app/components/SearchAuditPanel.tsx`・`app/api/search-audits/route.ts:14` | quality_daily に無い＝毎朝の1枚・統括Pro に届かない。札（ZERO_*・RENT_MISMATCH 等）は回数だけで、項目ごと・地図との比べは無い |
| 回ごとの点検の札（0件・条件違い） | `app/lib/search-audit-check.ts:440` runSearchAuditChecks（:573 RENT_MISMATCH・:587 FLOOR_PLAN_DROPPED・:676 CONDITION_STALE・:689 CONDITION_MISREAD・:713 ZERO_*） | search_audits.checks | 週のまとめ `app/lib/search-audit-server.ts:537`・上の毎日のまとめ | 毎日の数・一番弱い所の口が無い |
| 毎朝の物件検索の3つの数（作業員D・12/08） | `app/lib/search-morning-counts.ts:25` fewResultsOf（result の件数で 0件・5件未満）ほか | quality_daily `morning_search:*` | `scripts/self-improve.ts:832` | 0件は数える。条件違い・地図との食い違いは見ない |
| こだわりの地図 pref_map | `app/lib/pref-map.ts:80` readPrefMap | condition_tiers.pref_map | 判定・AIX（`app/lib/pref-map-use.ts`）・送る判定の物差し `scripts/count-pref-map-judge.ts` | 検索の回（search_audits.intended）とは誰も比べていない |
| 件数の手がかり count_from_steps | `app/lib/search-audit-count.ts:28` countFromSteps（SEARCH_AUDIT_COUNT_FROM_STEPS・既定 off） | search_audits.result.count_from_steps | `app/lib/search-audit-server.ts:17` | 0件の数えに使われていない |

まとめ: 今の毎日の数は「統括Pro 自身の状態」（土台 F・完成度・原因の型）と「検索の機械が動いたか」（失敗・止まり）だけ。
**「検索の答えがお客様に合っていたか」を毎日数えて一番弱い所を出す口は無かった**（0件だけは D の morning_search が数える）。

## 2. 作った物（最初の一歩・記録だけ・既定 off）

- 純関数 `app/lib/search-miss-daily.ts`（テスト `app/lib/__tests__/search-miss-daily.test.ts` 23 OK）
  - 外れの型: `zero`（札 ZERO_*・result.property_count=0・手順の印 rows=0。「前回の後に新しい物件なし」は外れでない）／`cond`（RENT_MISMATCH bad・FLOOR_PLAN_DROPPED・CONDITION_STALE bad・CONDITION_DRIFT bad・CONDITION_MISREAD を項目に寄せる）／`pref_must`（地図の必須・第一の項目が入れようとした条件に無い）／`pref_soft_zero`（0件の回で、地図の第二・要確認＝ゆるめてよい項目を入れたまま）
  - 数えない回: 人が止めた・2本目（幽霊）・終わっていない（止まりは search-audit-daily と統括の audits が見ている）
  - 一番弱い所 = 型×項目×サイトで回数が一番多い物（同数は型の順）
- 台本 `scripts/search-miss-daily.ts`（1日分＝数十回の軽い読み）
  - 既定: 画面に出す＋`<exam-cache>/search-miss-daily/<日>.json`（run は頭8字・名前なし）
  - `--write` かつ `SEARCH_MISS_DAILY=on` の時だけ quality_daily に `pro_search_miss:<型>:<site>`・`pro_search_miss_weakest:<site>`（頭を `search_` にしないのは self-improve の `search_%` の読みに混ざらないため）
- 12/08 の実測（07:32 JST に dry）: 検索 22回・判定 9回（終わっていない 13）・0件 2・条件違い 2（エリア1・家賃/間取り/築年数が同じ1回）・地図あり 0（埋め戻し --apply 前なので ③ はまだ 0）。一番弱い所 = 0件 2回

## 3. 次の段（案・統括役が決める）

1. 埋め戻し（pref-map-backfill --apply・12/10 以降）の後に、地図ありの回で ③ が数えられるか dry で確かめる
2. 7日分 dry を並べ、一番弱い所が日ごとにぶれないか見る（ぶれるなら7日の窓にする）
3. SEARCH_MISS_DAILY=on で毎朝の1枚（self-improve）から呼び、`pro_search_miss_weakest` を前の日と比べて直しの候補へ（supervise-pro-line と同じ形）
4. 統括Pro の材料へ: 一番弱い所の1行を learn-supervisor の audits の横に（「機械が動いたか」＋「答えが合っていたか」）
5. 試験へ: 一番弱い所の回（run の頭8字）を段A の凍結問題（scripts/search-pro-exam/truth.json）に足す候補にする

## 4. 毎日の cron へ（12/09 昼・統括役の頼み）

- スイッチ `SEARCH_MISS_DAILY`（`app/lib/switch-stage.ts`・既定 off・段の表で読む）
- `/api/cron/search-audit-daily`（毎日 JST 19:40）の終わりで、段の入れ物（loadSwitchStageCtx(null)）の中で読み、on の時だけ前の日（JST）の分を数えて quality_daily に書く（`app/lib/search-miss-daily-server.ts` runMissDailyForCron・20秒の上限・失敗しても例外を投げない＝cron の他の仕事は止めない・結果は cron_run_logs の search_miss_daily）。?dry=1 の時は呼ばない
- 毎朝の1枚（`scripts/self-improve.ts` の統括Pro の1行の下）: `pro_search_miss_weakest:*` の最新の日を前の日と比べる1行（missWeakestMorningLine）。行は on の時しか書かれない＝off の間は出ない。増えた日は直しの候補（作業員L2・#474）

## 5. 統括Pro と段A へ（案3・案4・12/09 昼）

- 案3 スイッチ `PRO_SEARCH_MISS_CAUSE`（既定 off）: `learn-supervisor-pro.enrichSupervisorWithPro` が原因の再学習の前に `search-miss-daily-server.withSearchMissEvidence` を呼び、quality_daily の最新の一番弱い外れを根拠の先頭に1行「物件検索の外れ（一番弱い所）」（型=… 項目=… サイト=… 回=… 判定=… 日=…）。3秒の上限・読めなければ何もしない
  - `causeRelearnFromEvidence` がその行を読み直し（parseMissEvidence）、`pro-cause-relearn` が原子 `c_search_miss_<型>` を足す（zero・cond＝自動の層／pref_must・pref_soft_zero＝連携の層）。**並びは変えない**（今の先頭の原子のまま・外れは後ろに並ぶ）。凍結した問題集の再生でも同じ行から同じ原子が出る
- 案4 台本 `scripts/search-miss-exam-candidates.ts`（dry が既定）: 一番弱い外れに当たった回（search_audits の id）と、同じ外れの行を根拠に持つ統括Pro の行（log_id）を、段A の候補の形（atoms_all: c_search_miss_<型>）で出す。`--write` で exam-cache/search-pro-exam/miss-candidates-<日>.json。truth.json には人が選んで足す
- 順番: SEARCH_MISS_DAILY（all・12/09）で行が入る → PRO_SEARCH_MISS_CAUSE を on → 統括Pro の行に外れの行が入る → 候補の log_id が埋まる → truth.json へ
