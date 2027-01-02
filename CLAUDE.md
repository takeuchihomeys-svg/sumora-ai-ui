## 🚨 絶対ルール（最優先・常時適用）

1. **screening-adminのコードは一切触れない**（DBのみ操作可・コードは禁止）
2. **Supabaseは必ず別プロジェクト**（sumora-ai-ui: `wfwsmwxakhyxobytszoq`）
3. **認証情報はハードコード禁止**（必ず環境変数）
4. **新カラム追加時は `migrate-schema/route.ts` も同時更新**（後回し厳禁）
5. **コミット前に `npx tsc --noEmit` 必須**（型エラーのある状態でコミット禁止）
6. **統括（learn-supervisor）が矛盾していたら、統括の言葉をそのまま見せて矛盾を指摘する**（2026-11-14 竹内さん「絶対ルールでおこなうようにする」）
   - **私が「統括として」話してはいけない**。統括の生の言葉を出し、私の解釈を混ぜない。
   - 統括の判断に矛盾があれば（例: 「渡してよい」と「材料7%」が同時に出る）、**矛盾をそのまま竹内さんに見せる**。
   - 要約・言い換えをする時は「**私の要約**」と明示する。
   - 点検の道具: `npx tsx --env-file=.env.local scripts/supervisor-talk.ts`（生の言葉）／`--history=10`（推移）

### 🚨 6. **原因を判断する前に、必ず本番DBの実データを読む**（2026-11-14 竹内さん「DBをまだ確認するように絶対条件にする」）
- 画面のエラー文だけで原因を決めない。**DBの数字（枚数・間隔・列の有無・件数）を見てから**判断する。
- 実例：スクショの `capture_error` を見て「写真が0枚」と報告したが、**DBには392枚が連続保存されていた**。
  入っていなかったのは**写真に付く操作の記録（`shot_ops`）**だった。DBを見ずに誤った結論を出した。
- 「**連続で保存できていた**」という事実は**設計の正しさの証拠**。設定を変える前に必ず確認する。
- 点検の道具: `npx tsx --env-file=.env.local scripts/check-db-columns.ts`、`/api/human-motion?summary=1`、`/api/human-learn-profile?history=1`

### 🚨 7. **打ち合わせの決定は、その場で設計知見（DB）に1本ずつ残す**（2026-11-14 竹内さん「今打合せしてもにけていたりすることが多い」）
- 決定が出たら**すぐ** `scripts/kb-insert.ts` で1行（話題ごとに分ける・1本にまとめない）。
- `title` は【絶対・最優先】か【決定】で始め、`context` に**竹内さんの言葉をそのまま**入れる。
- 古い決定は `scripts/kb-retire.ts --id=<旧> --by=<新> --reason=<理由>` で退役（消さない）。
- **「会話の記憶から読み取る」を前提にしない**。読める形でDBに置くのが唯一の確実な方法。
- 作業前に引く: `npx tsx --env-file=.env.local scripts/kb.ts --q="自然文"`／`--max-p=1` で今の決まりだけ。



### 🚨 8. **直す前に「前提と流れ」を理解してから書く**（2026-11-27 竹内さん「なんで改善する際に前提や流れを理解せずに変更したのか。根本的な部分を理解すれば④の分かれ目だと理解できる。今後改善する際、根本的な部分を理解して改善できるように仕組みをつくる」）
- **実例**: 「全部送付済み／次頁も／0件でもリセットして次のお客さんへ」を手順書に足す時、入れ物（文字の一列・`next` が1つ）の形に合わせて ⑤⑥⑦⑧ と通し番号で書き足した。中身は「④で押す物が無い時の**分かれ道**」で、順に行う手ではない。入れ物が分かれ道を表せないのに、形を確かめずに一列へ入れた。試験も自分の書いた文言の有無しか見ず、紛らわしくても通った。
- **直す前に必ず**: `npx tsx --env-file=.env.local scripts/change-premise.ts --area=list|reset|all`（流れの地図・コードの場所・その場面の決まり・理解の書面の雛形・⑥深く考える）を出して読む。
- **理解の書面（4点）を書く**: ①形＝順に行う手／分かれ道（どの手の？）／繰り返し／合流のどれか ②前提＝前と後・入口と出口・例外（最初の客・最後の客・失敗） ③入れ物（手順書・パネル・点検）がその形を表せるか（表せないなら入れ物を先に直す） ④竹内さんの言葉を自分の言葉で言い直して合っているか（ずれたら**1つだけ**聞く。推測で書き足さない）。
- **流れの正本は `app/lib/loop-flow-map.ts`**（step＝順に行う手／branch＝場合分け／join＝合流）。流れを変える時は**コードや手順書の文より先に地図を直す**。手順書の一覧の手（④から先）は地図から作られる（手で書き足さない）。どの分かれ道も 客完了→リセット に合流すること、目印・点検の印がコードに実在することは試験 `loop-flow-map.test.ts` が止める。
- **試験は文言の有無だけにしない**: 順番・分かれ道・合流・数字の付き方といった**構造**を見る。悪い入力（分かれ道が一列・合流しない）を止める自己点検も書く。

### 🚨 8b. **深く考えてから直す**（2026-12-07 竹内さん「なんで改善した際にここまできづかなかったのか／本質を見つけられるように深く考える／影響がわかる／原因が見つけられる仕組み」）
- **取りこぼしの型**: 「本質→連鎖→全部連動」だけを、すでに選んだ層（例: 押したあとの秒）に適用すると、押す最中の時計・空誤読の見送り・枠の待ち id 欠落に気づかない（同日 #1688/#1690）。**本線1本だけ直して、枠の「いま」を潰す経路を列挙しない**のも同型（2026-12-08）。
- **直す前の順（正本 `app/lib/deep-cause-checklist.ts`・change-premise ⑥）**:
  1. 画面の「いま」の**層**を1つ決める（押す前／押す最中／押したあと／空確認／次客）
  2. **本番DB**の印・見送り文言・秒を読む（画面の文だけで決めない）
  3. **時計を全部列挙**（壁時計 vs 見える時間・soft/hard・settle・empty_check・枠の⏳）
  4. **見送り・誤読の門**（空とみなす／URL・hidden／押さない）
  5. **枠＝WAIT id＝手順書**（待ち id が無いのに経過だけ伸びていないか）
  6. **タイムアウト後の把握**が手順書と矛盾しないか
  7. それから正本から**本質→連鎖→全部連動**（18fdbece）
  8. **いまの書き手・潰し手を全部列挙**して閉じる（wait／press／empty／軟保険／grasp merge と playbookAction／actionFromMove）。関所: `checkPanelNowClosure`（`app/lib/panel-now-closure.ts`・change-premise ⑧・improve-best ①b）
  9. **ボトルネックとなる前までの層**を洗う（症状層だけ直さない。押す前→…→症状層の bn／待ち／症状ウォッチャー）。関所: `planUpstreamSweep`／`checkUpstreamBottlenecksInCode`（`app/lib/layer-upstream-sweep.ts`・change-premise ⑨・improve-best ①c／②b）。bn を足したら `BOTTLENECK_LAYER` にも層を書く
- 層を決めずに別層の秒・文言だけ直すのは禁止。本線1か所で完了にしない。前段を洗わず症状層だけ直すのも禁止。知見: `scripts/kb.ts --q="深く考える 前段 ボトルネック 層" --max-p=1`
- **直しのあとは必ず試験で閉じる**: `npx tsx --env-file=.env.local scripts/ext-verify-latest-improve.ts`（正本 `app/lib/ext-latest-improve-verify.ts`・軟保険契約 `now-wait-sync-rules.ts`）。構造点検だけでは足りない。improve-best ③b が回す。F58 スイートにも最新ゲートを載せてある。

### 🚨 8c. **改善したら拡張が最新になるまで鎖を閉じる**（2026-12-07 竹内さん「更新したら最新になるように／昔のボトルネックが残っていないかも確認」）
- **なぜ今まで足りなかったか**: 再読込はディスクだけ／push・手順書 attach・main取り込みが抜けても「更新した」つもりになれた／監査の `ext_version` とボトルネック残存を見なかった。
- **順**: `ext-release.ts`（①〜⑥）→ ⑥ NG なら `git merge origin/main` → OK 後 `--all` → chrome 再読込＋自動2客 → `ext-reflect-ready.ts --fix=<版> --audit-hours=2` と `check-playbook-sync` → **`ext-improve-best.ts`（監査から抜け／再発を見つける）**。
- **再読込＝このPCの最新コード**。他PC・本番手順書は push／attach 必須。反映済みと言う前に監査の版＝手元版・C（ボトルネック）が緑であること。
- **抜けを見つけたら正本へ**: `app/lib/ext-reflect-bottlenecks.ts` に must＋`auditBad` を1行（雛形は `ext-improve-best --scaffold=`）。足さないと次から仕組みが見ない。発見の正本は `app/lib/ext-gap-discover.ts`。

### 🚨 8d. **原因の報告で止めない。改善まで細かく閉じる**（2026-12-23 竹内さん「なんで改善までしていないのか」「これちゃんと改善まで細かくできるように土台整えておくこんごも」）
- **なぜ足りなかったか**: 原因を書いたところで止め、同じ回で直さなかった。依頼文が途中で切れても、会話の依頼は連携して検索できるようにすることだった。
- **形**: 順に行う手。原因発見は途中。竹内さんが「原因だけ」と明示した時だけ、原因の報告で止めてよい。
- **順（正本 `app/lib/improve-until-done.ts`）**: 本番DB → 前提と流れ → 層 → 書き手・潰し手 → 原因 → **直す** → 構造と連携の試験 → 最新ゲート → 正本へ積む → 反映の鎖。
- **細かく見る欄**: 把握・いま・つぎ・行動・個別・一括・鎖（第1希望完了→第2希望→第2希望完了→次客→その客の第2希望）。1つでも欠けたら改善したと言わない。欄の名前だけでは足りない。`bulk-tier-link-v28389` が個別・一括の誤認・次の客の第2希望を模擬し、`--check` がその印を見る。
- **道具**: `npx tsx --env-file=.env.local scripts/improve-until-done.ts`／`--check`。change-premise ⑧・improve-best ③a・最新ゲートが見る。
- 反映済みは、再読込と自動2客の前に言わない（8c のまま）。

### 🚨 9. **外れから学ぶ。外れたら根本の原因を見つけて、本番で効くまで直す**（2027-01-02 竹内さん「外れから学んで改善していく、根本的に見つけて改善するっていうところ、これ絶対事項として」「試験とかでもさ、絶対やらなあかんこと絶対読むようにせえへんと、忘れてまう」）
- **外れは一番の勉強の材料**（試験の✕・本番の返信の一致の外れ・AIX の外れ）。1件の上辺を直して終わらない。
- **形**: 順に行う手の輪。①根本の原因を分ける（返信＝外れの層 `scripts/audit-miss-layer.ts`／AIX＝5つ `scripts/audit-aix-miss-causes.ts`）→ ②多い型から台帳の行と持ち主に結ぶ（行の無い型を残さない）→ ③直す（8・8b・8d の順）→ ④本物の外れの番で off/on を比べる → ⑤on の関所（#2253）→ ⑥朝の段上げ → ⑦本番の一致（reply_match_28d・影の比べ）で効きを数える。
- **なぜ足りなかったか**（01/02 の点検）: 外れの層が一度も DB に書けていなかった・一番多い型に台帳の行が無かった・本物の外れの晩の試験が流れていなかった・試験の外れ→統括の学びが off のまま・段上げ後の影の比べが本番と同じ OpenAI で0行。決まりがあっても、読む所に無いと忘れる。
- **必ず読む所**: この絶対ルール・`memory/test_protocol_brain.md` の一番上・試験の結果の要約「## 外れから学ぶ」・作業員への指示文（頼む時は必ず書く）。試験の結果を読んだら、✕の根をこの手で進める。
- **見張り**: 輪の手ごとに「前の晩に本当に書いた・流れた・測った」を毎朝数え、切れた手は赤にする（台帳 #2283・流れの点検）。新しい事より先に直す。
- 知見: `npx tsx --env-file=.env.local scripts/kb.ts --id=599027c6`（P0「根本的に考えて強化する」75e7121d の子）


## 🧭 絶対的な考え方（最優先・LINE 返信／AIX／ブレインの全作業に適用・2026-10-07 竹内さん）

- **AIX の役目**: スタッフだけが知る情報は AIX で送る。だから AIX がある。
  例：管理会社に確認して分かった事・募集状況・交渉の結果・撮影した写真・見積の金額・内覧の日程の確定
- **返信の役目**: 会話・資料・会社の事実・物件の記録など、AI が知り得る材料だけで書ける番。**スタッフの文と100%一致できる対象。目標は100%**。
- **外れの見方**: 返信がスタッフと違う時に「人の揺れ」「AI が知り得ないから」で片付けない。原因は必ず次の3つのどれか:
  1. 材料が AI に届いていない
  2. 場面や決まりを読み違えている
  3. 本来 AIX で送るべき番を返信にしている（返信か AIX かの判断の誤り）
- **回し方**: 見張りのズレ → 設計知見を場面ごとに RAG（`scripts/kb.ts --scene=.. --q=..`）→ 実際の LINE・成約データで原因を確かめる → 直す → YUMA でテスト、を回し続ける。原因が分からない部分も捨てずに分析する。
- 設計知見: `npx tsx --env-file=.env.local scripts/kb.ts --q="AIX と返信の分け方の意味"`

---

## 📁 管轄ファイル早見表

| ツール | 主要ファイル | 倉庫 |
|--------|------------|------|
| Chrome拡張（物件検索） | `chrome-extension/popup.js`, `popup-maps.js`, `reins-bulk-dl.js`, `background.js` | `memory/dept_search_tool.md` |
| 物件出しツール | `app/api/property-customers/`, `app/api/property-conditions/` | `memory/dept_property_tool.md` |
| 見積書ツール | `app/api/fill-estimate/`, `app/estimate/page.tsx` | `memory/dept_estimate_tool.md` |
| LINE返信AI | `app/api/generate-reply/`, `app/api/save-reply-example/` | `memory/dept_line_reply.md` |

---

## 📋 作業開始前チェック

- Chrome拡張作業 → `memory/dept_search_tool.md` を必ず読む
- 見積書作業 → `memory/dept_estimate_tool.md` を必ず読む
- LINE返信AI作業 → `memory/dept_line_reply.md` を必ず読む
- **🧪 テスト（YUMA・ブレイン・返信・AIX）を行う前に必ず `memory/test_protocol_brain.md` を読む**（YUMA だけ・試行錯誤は `LLM_TEST_MODE=deepseek-all`／最後の Claude は `LLM_TEST_FINAL_CLAUDE=1` で場面ごとに1〜2回・スクリプトは `scripts/lib/llm-test-harness.ts` を通す・報告に model/回数/費用。2026-10-01 竹内さん指示）
- 🧪 ブレイン・two-stage・返信の生成・最終チェックを変える時は、変える前と後に `scripts/brain-exam.ts` を回し、`--baseline` で「悪くなった問題」が0か確かめる（`memory/test_protocol_brain.md` 9.7・2026-10-08 竹内さん承認）
- 部署詳細・チーム構成が必要な場合 → `AGENTS.md` を読む（常時ロードしない）
- **📒 作業の途中経過は DB の `work_log` に残す**（2026-10-24 竹内さん承認）。開いた時は hook が続きのある作業を出す（無ければ `npx tsx --env-file=.env.local scripts/work-log.ts --latest`）。作業を始めた時・区切り（コミット・試験の結果）・止まる前・竹内さんの答え待ちになった時に `scripts/work-log.ts --add "<作業名>" --status=.. --summary=.. --next=..` で1行足す。作業員（サブエージェント）に頼む時も指示文に書く。決定は設計知見・質問は owner_questions・弱い所は brain_weaknesses（今まで通り）

---

## ⏰ セッション開始時：Cronを1つ設定する

**新しいセッションが始まったら必ず以下をCronCreateで設定する。**

### ① Git自動保存（3時間ごと）
```
CronCreate ツールを使って以下を設定：
- cron: "17 */3 * * *"
- recurring: true
- durable: true
- prompt: "sumora-ai-ui プロジェクトの自動保存を実行してください。手順：1. `cd \"c:\\Users\\竹内 悠馬\\sumora-ai-ui\" && git status --short` で変更があるか確認 2. 変更がある場合のみ `git add -A && git commit -m \"auto: 3時間自動保存\" && git push` 3. 変更がなければスキップ"
```

※ 差分自動学習（analyze-diffs）はVercel cronで毎日JST 3:23に本番実行済み。CronCreateは不要。

竹内悠馬が「保存して」「GitHubに上げて」と言った場合も即座に `git add -A && git commit && git push` を実行する。

---

## 🎨 LP・デザイン作業開始時：design_knowledge を必ず引く

LP新規作成・リデザイン・Fable5実行の前に**必ず**以下を実行する：

```sql
SELECT title, principle, pattern FROM design_knowledge
WHERE impact = 'high'
  AND is_current = true
ORDER BY created_at DESC
LIMIT 20;
```

取得した知見を「**守るべき原則・禁止パターン**」としてFable5プロンプトの冒頭に含める。
knowledge がない場合はスキップしてよい。

### 知識の更新ルール
- **新しいパターンで古いものが上書きされたら** → 古い行を `UPDATE design_knowledge SET is_current = false WHERE id = '...'` で非現行に設定する
- **セッション終了時の INSERT** → `is_current` を省略（DEFAULT true が自動適用される）
- `is_current = false` の行は参照しない（履歴として残すだけ）

---

## 🧠 設計思考・アーキテクチャ知識の蓄積（セッション終了時）

アーキテクチャの改善・設計判断・新しいパターンが生まれたセッション終了時に**必ず**以下をINSERTする：

```sql
INSERT INTO system_design_thinking (title, category, insight, rationale, context, applied_to, tags, priority)
VALUES (
  '短いタイトル',
  'architecture',  -- architecture | prompt_engineering | data_model | ux | performance | ai_design
  '知見の内容（何をどうしたか）',
  'なぜそうするか（根拠）',
  'どういう状況で生まれたか（日付含む）',
  '適用したファイル・機能',
  ARRAY['タグ1', 'タグ2'],
  2                -- 段（下の表）。scripts/kb-insert.ts は無ければ目印から推定して付ける
);
```

### 段（優先順位・2026-10-07 竹内「設計知見もちゃんと整理して優先順位あげれる環境もつくる　そうすれば質が良くなるから」）
| 段 | 中身 | 付け方 |
|---|---|---|
| **P0 絶対・最優先** | 竹内さんの絶対的な考え方（上の「絶対的な考え方」） | **竹内さんが決める**。札「絶対・最優先」と一緒の時だけ（kb-insert は札が無い P0 を断る・kb-retire は `--force-p0` が無いと退役しない・週の整理も自動で退役しない） |
| **P1 今の決まり** | 今有効な竹内さんの決定・決まり・原則 | 「竹内さんの決定／承認／指示／訂正」・札「分析強化の原則」・整理が見張る決定の行は自動で P1 |
| **P2 実装の知見** | 実装・プロンプト・DB の型、汎用の点検表、診断（既定） | 迷ったら P2。札「汎用」「点検表」の行は P3 に下げない |
| **P3 事例・経緯** | 1件の事例・1回の調査・実測の記録 | 参考。ダイジェストには入れない（kb.ts では出る・点は下げない） |
- 付ける: `scripts/kb-insert.ts` の JSON に `"priority": 0〜3`（無ければ推定して画面に出す）。全体の付け直しは `scripts/kb-priority.ts`（決定論→迷う行だけ DeepSeek・`--llm --out=` で計画と SQL・`--apply --plan=` で当てる・`--review` で迷う物を `memory/rules_digest_review.md` へ）
- 効き方: kb.ts の並びに P0/P1 +0.05（P3 は下げない）。**P0 は返信の場面（`--scene`）では必ず、場面なしは関係する問い（近さ 0.40 以上）で、上位 k の外の別枠「★」で先頭に出す**。`--max-p=1` で今の決まりだけ。ダイジェストは P0 → 整理の決定 → P1 → P2 の順（P3 は入れない）
- 毎週の整理が見張る: P0 が 5行・P1 が 3割を超えたら要確認／札「絶対・最優先」と段の食い違いを直す／段が空の行に確かな推定を書く

### 更新ルール
- 古い知見が上書きされたら → `UPDATE system_design_thinking SET is_current = false WHERE id = '...'`
- `is_current = false` の行は参照しない（履歴として残すだけ）
- **前の決まりを変える決定を記録したら、同じ手順で古い行を退役する**（理由＋新しい行の id を残す・消さない。2026-10-06 竹内さん承認）
  `npx tsx --env-file=.env.local scripts/kb-retire.ts --id=<古い id> --by=<新しい id> --reason=<理由>`
- 毎週の整理（`/api/cron/design-knowledge`・手元は `scripts/kb-curate.ts`）が重複と決定で古くなった行を退役し、迷う物は `memory/rules_digest_review.md` に出す
  - 2026-10-07 から: ①同じ場面の P0/P1 の決まり同士（近さ 0.72 以上）も DeepSeek に「上書き・食い違い」を聞き、**新しい決定（段が上・新しい方）を残す案と kb-retire のコマンド付きで要確認へ**（自動では退役しない）②DeepSeek が same かつ近さ 0.95 以上の確かな重複だけ自動で退役 ③札の表記ゆれを直す（下の「タグの書き方」・aix→AIX・audit→監査 等）・札が 8個を超える行は要確認 ④段の見張り ⑤P0 の行は自動で退役しない
  - DB に書かずに要確認だけ見る: `npx tsx --env-file=.env.local scripts/kb-curate.ts --llm --write-review`

### 参照方法（次セッション冒頭・設計作業前）
- **まず `npx tsx --env-file=.env.local scripts/kb.ts --q="自然文の問い"` で引く（RAG・近さ＋語＋札＋新しさ＋段・退役した行は出ない）、次に分野の rules_digest**（2026-10-06 竹内さん）
  - 「★ 絶対・最優先」の別枠が出たら、それが一番上の決まり（下の行と食い違ったら P0 → P1 の順で従う）。決まりだけ欲しい時は `--max-p=1`
  - **細部を確かめる時の手順**（2026-10-08 竹内さん承認・`kb.ts --help` と同じ）: ① 言い方を変えて2〜3回引く（症状で・決まりの言葉で・ボタン名やコード名で）② 返信・AIX の作業なら `--scene=..` ③ 題で判断せず `--id=<id8>` か `--full` で本文まで読む（「本文の一節で当たった行」も読む）④ 行どうしが食い違えば ★P0 → 新しい P1 の決定 → 古い行 の順に従い、「⚠ 要確認」の上書きの候補が出たら新しい方を読んで報告に書く ⑤ 見つからない・決まらない時は「設計知見に無い／決まっていない」と報告し、推測で埋めずに竹内さんに聞く ⑥ 決定を記録したら `scripts/kb-eval-set.ts` にも問いを2〜3個足す
- **その分野の「今の決まり」を先に読む**: `memory/rules_digest_<reply|aix|brain|search|extension|estimate|viewing|cost>.md`（最新にするのは `npx tsx --env-file=.env.local scripts/kb-digest.ts --write`）
```sql
SELECT title, insight, rationale FROM system_design_thinking
WHERE is_current = true
ORDER BY created_at DESC LIMIT 10;
```

### 🧪 テスト（YUMA・ブレイン・返信・AIX）を行う前に必ず `memory/test_protocol_brain.md` を読む（2026-10-01 竹内さん指示）
「テスト行う際必ずこのやりかた（ブレインのぶぶん）読むようにしたらいける」。YUMA だけ／試行錯誤は全部 DeepSeek（`LLM_TEST_MODE=deepseek-all`・Claude に行く物は止まる）／
最後の Claude は `LLM_TEST_FINAL_CLAUDE=1` で場面ごとに1〜2回／スクリプトは `scripts/lib/llm-test-harness.ts` の `setupLlmTest()` を最初に／
本番の会話の材料は申込の書類の手前で切って伏せる／ワイルドカードで消さない／報告に model・回数・費用（`scripts/test-llm-usage.ts`）。
テストを他のエージェント・Workflow に頼む時も、指示文に「memory/test_protocol_brain.md を読んでから」と書く。

### 分析（ブレイン）を強化・変更する時：最初に「分析強化の原則」を引く（重要）
ブレイン・返信生成・AIX の判断を直す前に**必ず**読む。材料やルールを足す前に、届き方・鮮度・費用を測って構造を直す順番（2026-09-13 竹内さん指示）。
```sql
SELECT title, insight, rationale FROM system_design_thinking
WHERE is_current = true AND '分析強化の原則' = ANY(tags);
```
- 書き込みを伴う本番の確認はテスト用の会話「YUMA」（`dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7`・竹内さん本人）で行い、AIX要対応の通知などの副作用は片付ける
- 仕組み: 2層ブレイン（`app/lib/brain-layers.ts`）。戻す時は `BRAIN_LAYER_MODE=off`

### 🔴 おかしな文を1通見つけた時（最初にこれを読む・2026-09-19 竹内さん指示）
「文に問題があればテストで改善できるように」型にした。**指示を足す前にこの順番でやる**。

1. **実物を1通持ってくる**（想像で始めない）
1.5 **根本の3つを先に点検する**（2026-12-10 竹内さん「根本的な部分に原因があると思考する考えを仕組みに」・KB P1）
   ①決めたのに届いていない（竹内さんの決めの KB があるのにスイッチが off／段が上がっていない／env に無い）
   ②材料が届いていない（行が作られない・資料の読みが材料に無い・ブレインの時間切れ T3・電話の結果が見えない）
   ③古い決まり・指示がブレインの判断を上書きする（決め打ち・ヒントの「全部上書き」・最終の点検が文を消す・提案禁止の名簿が聞かれた物件を消す）
   どれかが当たれば、その1通でなく同じ型を全件で数えて仕組みごと直す
2. **出所を追う** — 候補は5つ: ブレインの判断／手本 `ai_reply_examples`／ナレッジ `ai_reply_knowledge`／行動台帳／セーブデータ
   ※「別の顧客の情報が混ざった」と感じてもキャッシュやDBの取り違えではなく、**設計上わざと他人の会話を載せている経路**をまず疑う
3. **実送信で線を引く** — その言い回し・条件が実送信に何通あるか（必須にしてよいのは過半数が守っている形だけ）
4. **誤削除0になる線を探す** — 段階を並べて0になる所を採る
5. **入口か出口かを決める** — **入口**（手本を見せない）は厳しくてよい／**出口**（本文を書き換える）は**誤削除0でなければ入れない**
6. **純関数＋テスト**（`app/lib` に置き、実物の本文をそのままテストに使う）
7. **全件監査**（過去の実送信・下書きに当てて、変換の前後を**目で読む**。件数だけ見ない）
8. **監査で止める**。止めた判断もコードにコメントで残す
9. **記録**（設計知見＋`memory/dept_line_reply.md`＋監査スクリプトを `scripts/` に）

```sql
SELECT title, insight, rationale FROM system_design_thinking
WHERE is_current = true AND title LIKE '%おかしな文を1通見つけたら%';
```

### 思った通りに行かない返信・AIX の原因を探す時（抜けの見つけ方）
直近10件に埋もれないよう、診断の型はタグで引く。直したら `穴:G1`〜`穴:G6` のタグ付きで登録する（詳細は `memory/dept_line_reply.md`）。
```sql
SELECT title, insight FROM system_design_thinking
WHERE is_current = true AND 'ブレイン診断' = ANY(tags);
```
先回りの道具: `npx tsx --env-file=.env.local scripts/find-brain-gaps.ts --days=30`

### Supabase MCP が落ちている時（設計知見の読み書き）
MCP が接続できなくても scripts 経由で全部できる。
```
npx tsx --env-file=.env.local scripts/kb.ts --tags=汎用 --limit=10     # 引く
npx tsx --env-file=.env.local scripts/kb-insert.ts <JSONファイル>       # 記録する
```

### RAG・プロンプトキャッシュ・LLM 呼び出しを作る／直す時（汎用の点検表）
どの機能でも使える型は `汎用` タグで引く（RAG の精度の監査手順・キャッシュの設計と点検・静かに壊れる箇所の見つけ方・pgvector/Supabase の落とし穴・LLM 呼び出しの出口の型）。新しい汎用の型を覚えたら `汎用` タグ付きで登録する。
```sql
SELECT title, insight FROM system_design_thinking
WHERE is_current = true AND '汎用' = ANY(tags);
```
※ 設計知見の embedding は 2026-10-06 から全現行行に付いている（題＋本文＋根拠＋札・kb-insert と週の整理が埋める）。自然文は `scripts/kb.ts --q=`、型・機能はこの SQL とタグ

### 直す機能で引く（型のタグが無い過去の知見に届く道）
600件のうち軸タグ（汎用・ブレイン診断・穴:Gn）が付いているのは1/5で、残りは**機能タグ**でしか引けない。
直す機能が決まっている時は、型のタグと併せて機能でも引く（直近順・20件）。
```sql
SELECT title, insight FROM system_design_thinking
WHERE is_current = true AND tags && ARRAY['AIX']   -- ← 直す機能のタグ
ORDER BY created_at DESC LIMIT 20;
```
機能タグの主な物（2026-09-17 の正規化後の件数）:
`AIX` 140 ／ `ブレイン` 64 ／ `line-reply` 56（返信AI全体）／ `RAG` 55 ／ `TPO` 33 ／ `final-check` 32 ／
`プロンプトキャッシュ` 29 ／ `generate-reply` 26 ／ `Chrome拡張` 18 ／ `見積書` 16 ／ `内覧` 14 ／ `AIX-META` 14

### タグの書き方（2026-09-17 に 1,471→1,174 種類へ正規化。増やす時はこの形に合わせる）
- **軸タグ**（引く入口・日本語）: `汎用` `点検表` `ブレイン診断` `分析強化の原則` `穴:G1`〜`穴:G6` `出口の決定論` `静かに壊れる` `鮮度` `プロンプトキャッシュ` `API費用`
- **略語・モデル名は大文字**: `AIX` `RAG` `TPO` `OCR` `AIX-META` `Haiku` `Sonnet` `Vision`（`aix` `rag` `tpo` と書かない）
- **概念は日本語**: `ブレイン` `内覧` `見積書` `物件確認` `約束` `画像` `監査` `費用`（英語と日本語で割れると引き漏らす）
- **コード名・テーブル名は実名のまま**: `generate-reply` `final-check` `brain-core` `winning_patterns` `action-ledger`
- 1行のタグは **軸1〜2＋機能1〜2＋事例1** の5個前後（8個を超えない）

---

## ノウハウ参照

- `memory/dept_knowhow.md` — 実装パターン・技術ノウハウ（sumora-screening-adminで学んだこと）
- `memory/brain_kt.md` — 設計判断軸・最初にやること・避けるべきバグパターン

---

## 🔧 セッション開始時：部署記録の読み込み

**Chrome拡張ツール（物件検索）に関する作業をする場合は必ず読む：**

```
memory/dept_search_tool.md
```

このツールはプロジェクト最重要ツールの一つ。前回セッションからの変更・保留事項・引き継ぎを把握してから作業開始すること。

**Chrome拡張への変更後は必ず `dept_search_tool.md` を即座に更新する（後回し厳禁）。**
