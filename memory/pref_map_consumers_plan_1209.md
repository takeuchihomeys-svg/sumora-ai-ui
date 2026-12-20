# こだわりの地図を「使う側」の11スイッチ — 試験の段取り表（2026-12-09 作業員C・統括役の頼み）

12/11〜12 に1つずつ上げるための表。試験は流していない。スイッチも上げていない。
読んだもの:
- コード: `app/lib/pref-map-*.ts`・`pickup-rank.ts`・`brain-core.ts`・各 route
- 試験の材料: `scripts/brain-exam/problems.json`・`brain-exam.ts` の `PC_FIELDS`
- 本番 DB: `property_customers` の地図の数
- off の合格: `.claude/exam-cache/brain-exam-baseline`

## 0. 先に大事な事（材料が空）

- **本番の地図は 0人**（12/09 05時台・`property_customers` 431行のうち `condition_tiers ? 'pref_map'` が 0。段 `tiers` があるのは 260行）。
  - 埋め戻し（`scripts/pref-map-backfill.ts --apply`）はまだ流れていない。
  - 地図を読む使う側は、今 on にしても本番では何も変わらない。例外は PREF_MAP_BRAIN（地図を作る側）と、PREF_MAP_WRITE_ARBITER の決まり3（地図が無くても効く）だけ。
- **試験の材料にも地図は入らない**。
  - `problems.json` の `pc` に `condition_tiers` が無い（424問のうち pc あり 343問・condition_tiers あり 0問）。
  - `brain-exam.ts` が試験用の会話の条件の行に写す列（`PC_FIELDS`）にも入っていない。
  - 試験用の会話の行（YUMA・YUMA2〜4）の `condition_tiers` に地図は無い。YUMA と YUMA2 は鍵1つの段だけ、YUMA3・YUMA4 は null。
  - なので、ブレインの道の試験（`--stage=brain`）で使う側を on にしても、材料は空のまま。悪化0 は出るが、効き目は測れない。
- **埋め戻しで分かる事・分からない事**: 埋め戻しの地図は登録の列だけから作る（`src=columns`・強く言った=false・ゆるめる順なし）。
  - 列の決め打ちで決まる強さ（必須・NG・第一・第二）は入る。
  - 「強く言った」「ゆるめる順」「入居の月の幅」「エリアの読めない語の強さ」は、ブレインの地図（PREF_MAP_BRAIN）が書くまで入らない。
  - そのため EQUIP・AIX_ABOUT・MOVE_IN・AREA_UNREAD・RELAX_ORDER は、埋め戻しだけではほぼ効かない（下の表の「前提」）。

### 試験の時に地図を入れる案（埋め戻しと同じ作り）

1. **試験の道具の旗**: `EXAM_PREF_MAP_SEED=columns`（EXAM_ 始まり＝スイッチではない・既定 off）を作る。
   - brain-exam の `writePc` で問題の `pc` を写す時に、`scripts/lib/pref-map-backfill-core.ts` の `backfillOf({ ...pc, status: null, condition_tiers: null }, 問題の番の時刻)` を呼ぶ。
   - その `.next` を `condition_tiers = { pref_map: next }` として試験用の会話の行に書く（埋め戻しの本番の作りと同じ純関数）。
2. **戻し**: 今の控え（`pcRestore`）は `PC_FIELDS` だけ。`condition_tiers` も控えて、問題の終わりと実行の終わりに戻す（ほかの担当の試験に地図を残さない）。
3. **前と今の両方に同じ地図**: 違いがスイッチの env だけになるよう、`EXAM_PREF_MAP_SEED` は前（main）の子にも渡す。
   - 今の依頼の env は「今の回だけ」に入る。なので、依頼の欄（`stage` と同じ扱い）として係が両方に渡す必要がある。
   - 作る時は、指紋（`envFp`）に入ったかを結果の記録で確かめる。
4. **印**: 地図を入れた番は `material_marks.pref_map_seed = 項目の数`。届いた・届かないを数える。
5. **代わりの安い案**: problems.json に `pc.condition_tiers` を足す（問題を作り直す `brain-exam-add` で列を足す）。
   - 埋め戻しと同じ作りなら 1 の方が新しい決まりに追いつく。なので 1 を勧める。

## 1. 表（11スイッチ）

費用は、ブレインの道の試験が `--repeat=3` で1問 約$0.13（前と今の2つ分・夜の実績 $1.17／9問から）。

| スイッチ | 読む所 | 分け | 前提 | SWITCH_PREREQ に足すか |
|---|---|---|---|---|
| PREF_MAP_TIERS ② | API の出口（search-params・property-customers）で段に重ねる | **(a)** 出口の決定論（LLM なし・ブレインの試験に届かない） | 埋め戻し | 足さない（親スイッチなし） |
| PREF_MAP_RELAX_ORDER ③ | `condition_tiers.relax_order` を API で返す | **(a)**。ただし読む側（拡張）がまだ無い（chrome-extension に `relax_order` を読む所なし・Cursor の頼み H） | ブレインの地図（ゆるめる順は埋め戻しに無い）＋拡張の対応 | 足さない |
| PREF_MAP_JUDGE ⑤ | 送る物件の判定（judge route・property-pickups-server） | **(a)** 決定論（保留→外す候補／保留にしない） | 埋め戻し | 足さない |
| PREF_MAP_RANK ⑤' | 🌟を選ぶ DeepSeek の条件の文 | **(b)**。LLM なのでブレインの試験ではなく `scripts/yuma-star-rank-test.ts` で | 埋め戻し | 足さない |
| SEARCH_RESULT_PREF_LINE ⑥ | ブレインの材料（brain-core 3999行・送れる候補のうち必須を満たす数） | **(b)** ブレインの試験 | 地図（試験では 0 の案が要る） | 足さない（親はデータ） |
| PREF_MAP_EQUIP ⑦ | 設備の希望の強さ（pickup-equipment・judge） | **(a)** 決定論 | ブレインの地図（強く言ったは埋め戻しに無い） | 足さない |
| PREF_MAP_AIX_ABOUT ⑦ | AIX【物件について】の設備の先入れ（aix/pref-equipment） | **(a)** 決定論（先入れの語を選ぶだけ・送るのはスタッフ） | ブレインの地図（強く言った・必須の設備） | 足さない |
| PREF_MAP_AIX_PICKUP | AIX の物件ピックアップの材料の1行（pickup-tiers-reason → aix/action） | **(b)**。AIX の下書きの LLM なので `exam-aix-pickup-snap`／AIX の文の試験で | 埋め戻し | 足さない |
| PREF_MAP_MOVE_IN ⑧ | ①ブレインへの頼みの1行（PREF_MAP_BRAIN も on の時だけ）②物件ピックアップの入居の照合（決定論） | ①は **(b)**、②は **(a)** | ①は PREF_MAP_BRAIN。②は地図の月の幅（ブレインの地図だけが書く） | **足す**: `PREF_MAP_MOVE_IN → PREF_MAP_BRAIN=on`（`pref-map-move-in-brain.ts:16`。ブレインの試験で効くのは①だけ） |
| PREF_MAP_AREA_UNREAD ⑨ | ①ブレインへの材料の1行（PREF_MAP_BRAIN も on の時だけ）②API の出口で要確認の行に強さ | ①は **(b)**、②は **(a)** | ①は PREF_MAP_BRAIN。②はブレインの地図の area の quote | **足す**: `PREF_MAP_AREA_UNREAD → PREF_MAP_BRAIN=on`（`pref-map-move-in-brain.ts:27`） |
| PREF_MAP_WRITE_ARBITER ⑩ | 条件の書き込みの取り合い（condition-write-arbiter-server） | **(a)** 出口の決定論（書き込みを止めるだけ・LLM なし） | 決まり3（根拠の発言に項目の言葉が無い狭め）は地図なしで効く。決まり2は地図 | 足さない |

### (a) の物の確かめ方（試験の代わり・どれも費用 $0・夜の重い読み）

試験なしで on にしてよいのは、出口の決定論だから。ただし、どれもお客様の検索・送る物件・条件の行を変える。なので、本番の実物で前後を比べる監査を on の前の関所にする（誤りが0になる線）。

- **TIERS**: 埋め戻しの後、地図のある全員の段を、off と on で作って比べる。
  - 見る数: 第二の段が変わった人・第二が無くなった人・家賃の第二＝第一＋1万になった人。
  - 「必須・NG を第二でゆるめていた」人だけが変わっているかを目で読む。
- **RELAX_ORDER**: 拡張が読むまで効かない。on にしても害は無いが、試験・監査の意味も無い。拡張の対応の後に回す。
- **JUDGE**: `scripts/count-pref-map-judge.ts`（30日・保留なのにスタッフが送った 24行・9会話）を on で数え直す。
  - 見る数: 「保留にしない」になった行のうちスタッフが送った割合（多いほど良い）。「外す候補」に上がった行のうちスタッフが送っていた行（0 が条件＝誤って外す）。
- **EQUIP**: `pickup-rejudge-equipment` の前後（strong/soft が変わった行）。埋め戻しだけでは「強く言った」が無いので、変わる行はほぼ0の見込み。ブレインの地図が溜まってから。
- **AIX_ABOUT**: 過去の AIX【物件について】で、問いに設備の語が無かった番の先入れの語を前後で並べて目で読む。ブレインの地図が溜まってから。
- **WRITE_ARBITER**: `property_condition_history` 30日（3日以内に元の値へ戻った書き込み 7行・お客様5人の調べ）を on で再生する。
  - 見る数: 止めた書き込み（人の直し・決まった戻しは止めない）。止めた書き込みのうち、後でスタッフ・お客様が同じ値を書き直していた物（0 が条件）。

### (b) の物の --only／--eff の案

`--repeat=3`・`--stage=brain`。余地＝今の off で外れている問題。

1. **SEARCH_RESULT_PREF_LINE**（地図を入れる案 0 ができてから・`--env=SEARCH_RESULT_PREF_LINE=on`＋`EXAM_PREF_MAP_SEED=columns`）
   - 余地（送った物件があり、2択・送る番で外れ）: q077（0/4）・q116（0/3）・q170（0/3）・q393（0/2）・q428（0/1）・q455（0/2）
   - 守り（同じ場面で合格）: q008（3/3）・q009（4/4）・q090（3/4）・q372（4/4）・q418（3/3）・q546・q547
   - 案: `--only=q077,q116,q170,q393,q428,q455,q008,q009,q090,q372,q418,q546,q547 --eff=q077,q116,q170,q393,q428,q455`
   - 13問で ≒ **$1.7**
2. **PREF_MAP_MOVE_IN と PREF_MAP_AREA_UNREAD**（ブレインへの1行・PREF_MAP_BRAIN の子）
   - env: `--env=PREF_MAP_BRAIN=on,PREF_MAP_MOVE_IN=on`（AREA_UNREAD も同じ形）
   - 前は「PREF_MAP_BRAIN だけ on」と比べたいが、今の試験の前は main の既定。なので、PREF_MAP_BRAIN の試験（c-prefmap-brain-1209-on3・12/09 晩）で悪化0 を確かめた後に積む。
   - ブレインの試験で見えるのは「頼みの1行が増えても道がずれない」事だけ。月の幅・エリアの強さが正しく書けたかは、出力の `pref_map` 欄を読む監査で見る（地図の印 `pref_map_material` が立った番の出力の move_in・area）。
   - MOVE_IN:
     - 余地（入居時期が by・asap で読めない問題）: q071（after・0/2）・q089（past・0/4）・q039（past・0/2）・q050（0/1）
     - 守り: q072・q097・q109・q113・q091・q137・q150
     - 案: `--only=q071,q089,q039,q050,q072,q097,q109,q113,q091,q137,q150 --eff=q071,q089,q039,q050`
     - 11問で ≒ **$1.4**
   - AREA_UNREAD:
     - 余地（希望エリアに「〜あたり・周辺・行きやすい」等）: q005（0/2）・q065（0/1）・q116（0/3）・q204（0/3）・q336（0/3）
     - 守り: q003・q008・q091・q110・q156・q326
     - 案: `--only=q005,q065,q116,q204,q336,q003,q008,q091,q110,q156,q326 --eff=q005,q065,q116,q204,q336`
     - 11問で ≒ **$1.4**
3. **PREF_MAP_RANK**: `PREF_MAP_RANK=on npx tsx --env-file=.env.local scripts/yuma-star-rank-test.ts --batches=3`
   - 前に、試験に使う売上サポの客に地図を入れる（埋め戻しの `--id=` で1人ずつ・本番の行＝統括役が決める）か、地図をその場で作って渡す小さい直しが要る。
   - DeepSeek だけで ≒ **$0.05**。
4. **PREF_MAP_AIX_PICKUP**: AIX の下書きの試験（`scripts/exam-aix-pickup-snap.ts`）で、物件を送る番を回す。
   - 問題: q546・q547・q089・q447・q448・q472・q479
   - 地図は 0 の案と同じ形で入れる必要がある（`pickup-tiers-reason` は本番の `condition_tiers` を読む）。
   - ≒ **$1**（AIX の文の試験の1問 約$0.12×2×4）

## 2. 12/11〜12 の順の案（統括役が決める）

| 日 | やる事 | 費用 |
|---|---|---|
| 12/10 晩（22時より後） | 埋め戻し `pref-map-backfill.ts`（dry-run → `--apply`）。統括役が決める。前後の JSON は exam-cache に残る | $0 |
| 12/10 昼 | 案 0（`EXAM_PREF_MAP_SEED`）を作る。brain-exam・戻し・前の子へ渡す所＋純関数の試験＋tsc-remote。作業員C ができる | $0 |
| 12/11 | (a) の監査を夜に流す。WRITE_ARBITER → JUDGE → TIERS の順（地図が無くても効く物・データの多い物から）。どれも誤り0 なら on | $0 |
| 12/11 晩 | SEARCH_RESULT_PREF_LINE の試験（案 0 付き・≒$1.7）。PREF_MAP_BRAIN の on3 が悪化0 なら MOVE_IN（≒$1.4） | ≒$3.1 |
| 12/12 晩 | AREA_UNREAD（≒$1.4）・RANK（≒$0.05）・AIX_PICKUP（≒$1） | ≒$2.5 |
| 後 | EQUIP・AIX_ABOUT・RELAX_ORDER | — |

- EQUIP・AIX_ABOUT・RELAX_ORDER は、ブレインの地図（強く言った・ゆるめる順）が本番に溜まってから（PREF_MAP_BRAIN を on にして数日後）監査する。RELAX_ORDER は拡張の対応も待つ。
- `SWITCH_PREREQ` に足す2行（MOVE_IN・AREA_UNREAD → PREF_MAP_BRAIN=on）は、試験の `--add` の関所に入れるべき。小さい直しなので、統括役の了承があれば作業員C が足す。
