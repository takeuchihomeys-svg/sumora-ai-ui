# 自動モードの引き継ぎ書（Claude Code → Cursor）

2026-11-10 物件検索の作業員C が作成（コードを読み、本番の DB は読むだけ・何も書き換えていない）。
竹内さんの方針（11/10）: 拡張に3つのモード「通常モード／スタッフモード（今の人が押す案内）／自動モード（もともとの自動検索）」を並べ、自動モードを Cursor 側で完成させる。

---

## 0. 竹内さんの自動の決まり（全部守る）
| 決まり | 出どころ | 今のコードでの場所 |
|---|---|---|
| 1台の PC で回す | 11/10 竹内さん | 拾う PC の指定は `payload.target_install`（`app/lib/automation-sources.ts` notForThisInstall・`app/api/automation/pending/route.ts` 118〜120行）。**全体を1台に絞る口は無い** |
| お客様1人ずつ、リアプロ → ITANDI を終えてから次へ | 09/30 | `chrome-extension/auto-run.js` orderSites（278行〜）・planSites（225行）・background.js v2.5.42 |
| 開始は毎日ランダム（10:15〜11:15・16:15〜17:15） | 09/27 | cron は 10:00/16:00 JST に積むだけ（`vercel.json` `0 1 * * *`・`0 7 * * *`）・`payload.not_before` を窓の中で日ごとに（`app/lib/auto-search-schedule.ts` autoStartAtMs / notBeforeSchedule）・pending が not_before より前は渡さない |
| ページ上限 5 | 09/30 | `auto-run.js` 204行 `DEFAULT_MAX_PAGES = 5`・サーバーも 5 |
| 人の速さで待つ | 09/27 | `chrome-extension/human-wait.js`（humanDelay・settleDelay・pollDelay）・`auto-run.js` siteGapMs（251行・8〜28秒、時々40〜95秒）・customerGapMs（261行・15〜60秒、時々90〜200秒）・nextCommandGapMs（273行） |
| 送付済みは選ばず DL せず再送しない | 09/29〜30 | `chrome-extension/sent-skip.js`（建物名＋号室の完全一致・迷ったら飛ばさない）＋サーバー merge-pdfs の除外＋見張り（sent_selected） |
| まず YUMA と数人で試し、`search_audits` で確かめてから広げる | 11/10 | **お客様を絞る口は無い**（下の 5） |
| 大量の自動の試し（何百回）をしない | 09/27 | 人が1回ずつ押した形で、点検の記録（search_audits・操作ごとの時刻）を読む |
| 状態での分け方（新規＝未送付→AD 順・更新日14／送った後→更新順・前回以降だけ／要対応は毎日・それ以外の止まった人は週2） | 09/30 | `app/lib/auto-search-plan.ts`（戻すのは `AUTO_SEARCH_PLAN=legacy`） |

YUMA（テスト用の会話）: `dd34f5b0-03bf-4dfb-a598-a4d18ebb8df7`（竹内さん本人）。

---

## 1. 今の版
- `chrome-extension/manifest.json` は **2.5.91**（index に入っているが未コミット・HEAD は 2.5.88）。2.5.89〜91 の中身: 同じ名前のお客様カードにアカウントの札（popup.js）／検索中はミニボタンで起動・開いた時に白くなるのを直す（underbar.js・styles.css）。**memory/dept_search_tool.md には 2.5.89〜91 の記録がまだ無い**（最新の記録は v2.5.88）。
- 本番の PC（extension_devices・11/10 10:58 時点）: 直近は 2.5.91 が4台（brain_normal×2・normal・brain_staff）。**古い版が残っている**: 2.5.88（11/04 まで2台）・**2.5.51（8a13886e・brain_normal・11/04 17:09 まで）**・2.5.48（74a7a6fa・**brain_aix**・10/01 まで）。
- 直近の拡張のコミット（`git log -- chrome-extension`）: v2.5.88 AIX【物件を探す】→📌・v2.5.87 一覧の重さ・v2.5.86 会話から物件検索・v2.5.80〜85 案内の駅・誰の検索か（search-stamp）・**v2.5.77 光って選択するモードだけ（GUIDE_ONLY）**・v2.5.69 一時停止中は trigger 409・pending が待ちを取り消す。

## 2. 自動の便の流れ（ファイル:行）
```
① 積む（サーバー）
   cron  app/api/cron/auto-property-search/route.ts  … 10:00/16:00 JST。対象は auto-search-schedule.ts（MAX_TARGETS_PER_RUN=60・64行／sites=realnetpro,itandi・275行）
         ・auto-search-plan.ts。insert は 175行（まとめ）・206行（1人1命令）。?dry_run=1 で積まずに誰を・何時からを返す。?limit= あり
   AIX   app/lib/aix-action-items.ts 197〜249行 enqueueAixPropertySearch … 物件ピックアップ・オススメ・物件を探す の AIX で source="aix" を1人1件
   広げて app/lib/search-widen-chain-server.ts 106行 … ピンポイントで足りない時 source="web_brain"・is_wide・payload.chain
   見張り app/lib/screen-watch-server.ts 804行／手の一括 app/api/automation/trigger/route.ts 110行
② 受け取る口（サーバー） app/api/automation/pending/route.ts
   29〜44行 paused なら pending を全部 cancelled にして command:null
   46〜58行 running のまま30分 → pending に戻す
   72〜108行 aix/auto_schedule・web_brain は拾い手が3時間いなければ error で閉じる（not_before から数える）
   110〜125行 ?aix=1 / ?brain=1 / ?rp=0 で出どころを絞り、pickClaimable で1件 claim（版と PC を行に残す）
③ 拡張（background.js）
   3700〜3760行 _pollAndRunBatch（30秒おき）: スタッフなら取りに行かない → mode-core の effectiveBehavior で claimCommands/claimAix/claimBrainCommands
                → 前のお客様からの間（batchNextNotBefore）→ /api/automation/pending を fetch
   3776行 auto_schedule は runAutoSchedule=false なら見送り
   3856〜3862行 _runBatchSearch: GUIDE_ONLY なら stop_all 以外は cancelled で返す（二重の歯止め）
   batch-guard.js（タブの確かめ・地域が空なら検索しない・失敗の知らせ）→ 各サイトの自動入力（page-script.js・itandi-page-script.js）
   → bulk-dl.js / itandi-bulk-dl.js（並べ替え・ページ上限・sent-skip で送付済みを選ばない・auto-run.js forCustomer で便の指定を読む）
④ 送る（サーバー） app/api/merge-pdfs/route.ts → 売上番長グループ・property_pickups（ブレインなら判定・記録）→ 足りなければ ① の広げて
```

## 3. 止めている所（2重）
| 止め | 場所 | 効き方 |
|---|---|---|
| サーバーの一時停止 `automation_settings.paused=true`（id=1・10/01 から・note「いっかい今はとめておく」） | pending 29〜44行／cron 50〜55行（積まない）／trigger 131〜137行（409） | **aix-action-items・widen-chain・screen-watch は paused を見ずに積む**（だから 16件たまる）。pending を誰かが呼ぶと全部 cancelled |
| 拡張の `GUIDE_ONLY = true`（**コードに固定**・v2.5.77） | `chrome-extension/mode-core.js` 210〜243行（effectiveState・effectiveBehavior・guideOnlyMigration）／background.js 356〜368行（起動・更新で aixMode=false・guideMode=true に書き直す）・1673行（手の一括検索）・2352行（Realtime の scrape_command）・3725行・3858行／popup.js 4600・5617・6108行／bulk-dl.js 243〜246行・itandi-bulk-dl.js 46〜49行（`_GUIDE_ONLY = true`） | 2.5.77 以上の拡張は **pending を取りに行かない**・自動送信・自動便・AIX連動・web_brain を全部 false |

→ paused を外すだけでは 2.5.77 以上の PC は何も動かない。自動モードを作るには GUIDE_ONLY を「モードで決まる」形に変える必要がある。

## 4. モードの切り替えの場所
- モードの表: `mode-core.js` 27行 `MODES = ["normal","staff","aix"]`・39〜48行（storage の staffMode/aixMode との対応）・66〜100行 `behavior(mode, brain)`（claimCommands・claimAix・autoSend・excludeSent・runAutoSchedule・claimBrainCommands 等）。ブレイン（brainMode）はモードと別の切り替え。
- 書き込みは popup.js の2か所だけ: `_applyMode`（6104行〜・今は 6108行で "aix" を "normal" に落とす）／`_applyBrain`（直後）。6040行に「モードとブレインは別々に書く」の注意。
- 表示: mode-core.js 113行（バッジ「AIX」「脳」）・125〜139行（説明の文・一時停止中の文 PAUSED_TEXT）。
- 「案内モード」（guideMode）は別の値で、今は常に ON（guideOnlyMigration）。
- 竹内さんの3モードとの対応の案: 通常＝normal／スタッフ＝staff（人が押す・光らせる）／自動＝aix（＝もともとの AIX連動・自動便）。※今の「スタッフモード」は「スタッフが選んだ物を減らさない（sent-skip・merge-pdfs の除外をしない）」意味も持つ（behavior の excludeSent・sent-skip.js）。案内（光らせる）は今は全モード共通。名前の付け替えで意味が混ざらないよう注意。

## 5. お客様・PC を絞る口
| 口 | 有無 |
|---|---|
| お客様を絞る（YUMA だけ・数人だけ） | **無い**。cron は全員から状態で選ぶ・AIX は AIX を出したお客様・広げては続き。`?limit=` は数だけ（Vercel の cron の path は固定） |
| 1台に絞る | 命令ごとの `payload.target_install` だけ（cron・AIX は付けない）。拡張側でも「この PC だけ自動」の値は無い（モードは PC ごとなので、自動モードを1台だけで選べば実質1台） |
| 古い版を拾わせない | **無い**（pending は x-ext-version を記録するだけ） |
→ 作る時は既定 off で: 例 `automation_settings` に許可するお客様の列／拾ってよい最小の版（2.5.77 未満の PC は GUIDE_ONLY を持たず昔の自動で動く）。新しい列は `app/api/migrate-schema/route.ts` も同時に・DDL は竹内さんの OK の後（Claude Code 側が作る）。

## 6. たまっている指示 16件（11/10 10:58 の読み取り・status=pending）
| 出どころ | 件数 | 中身 | 作られた日時（JST） |
|---|---|---|---|
| aix（`aix_action=property_send`・1人1件・sites=realnetpro+itandi・not_before なし・is_wide=false） | 14 | AIX【物件ピックアップ】を出したお客様の検索（aix-action-items） | 11/04 19:18 〜 11/10 10:47（11/04×2・11/05×4・11/06・11/07×2・11/08×3・11/09・11/10） |
| web_brain（広げての続き・is_wide=true・sort=ad・max_pages=5・payload.chain） | 2 | 11/08 のピンポイントの後の広げて（リアプロ1・ITANDI 1） | 11/08 15:19・15:32 |
- **YUMA は16件に入っていない**。全部本物のお客様（お客様の名前はここに書かない・DB の id で見る）。
- 11/04 16:37 までは消えていた（cancelled の aix 138件）＝ 2.5.51 の古い PC（8a13886e）が pending を呼び、paused なので全部取り消していた。その PC が 11/04 17:09 以降来ていないので、11/04 19:18 からたまっている。
- **戻した時に流れる恐れ**:
  1. paused=false にして自動モードの PC が拾うと、まず 3時間を過ぎた aix・web_brain は error で閉じる（pending 72〜108行・not_before が無いので作られた時刻から）。**3時間以内の物（例 11/10 10:47 の1件）はそのまま本物のお客様で検索して売上番長グループに送る**。
  2. **paused=false のまま古い版の PC（2.5.48 brain_aix・2.5.51 brain_normal）が起動すると、GUIDE_ONLY が無いので昔の自動の動き（自動入力・自動送信）で拾う**。
  3. paused=true のままでも、古い PC が起動すれば 16件は全部 cancelled になる（勝手に消える事がある）。
  4. 自動モードを試す前に、16件をどうするか（消す／残す）を竹内さん・統括役に決めてもらう。**勝手に消さない**。

## 7. 確かめる物（試す時）
- `search_audits`（1回の検索＝1行・site・trigger・command_id・steps＝操作ごとの時刻・result・ext_version・checks・watch）で: 開始時刻が窓の中か／お客様ごとにリアプロ→ITANDI の順か／ページ数 ≤5（cut_by_pages）／間の時間がばらついているか／送付済みの選択0（sent_selected）。
- `automation_commands` の picked_ext_version・picked_install_id（どの版・どの PC が拾ったか）。
- 送った物は property_pickups・sent_properties（再送0）。
- 営業時間（JST 9〜22時）は DB の全件読みをしない。サイトへの連続アクセス・繰り返し検索をしない。

## 8. 関連
- 記録: `memory/dept_search_tool.md`（v2.5.42 お客様ごと・v2.5.43 古い行で止める・v2.5.44 状態で分ける・v2.5.69 一時停止・v2.5.77 GUIDE_ONLY）・`chrome-extension/DB_STRUCTURE.md`
- 並んで作業中（読むだけにする所）: 作業員A＝一括検索の ITANDI の更新日（cron と background.js・DB_STRUCTURE.md の「混ざっている所 2」）、作業員B＝station-map・token-resolve
- 規約の背景（10/01 に止めた理由）: 拡張は欄に直接書き込み・一覧の吸い上げ・資料のまとめて取得をしていた／「規約上問題の方が多そう」。自動モードでも人の速さ・少ない回数を崩さない。

## 9. サーバーでした事（2026-11-10 作業員C・竹内さんの答え「古い版をサーバーで断る＋16件は残す」）
拡張の中は変えていない（Cursor の担当）。関所は `app/lib/automation-pause-gate.ts` の1か所・テスト `app/lib/__tests__/automation-pause-gate.test.ts`（31件・配線の順も見る）。
| 何を | 場所 | 既定 | 戻す・変える |
|---|---|---|---|
| 拾いに来た拡張の版が最小の版より古い・版の見出し（x-ext-version）が無い時は指示を渡さない。指示は pending のまま（取り消さない・30分の戻しもしない）。返す JSON は `{ command: null, refused: "ext_version_too_old" \| "ext_version_missing", min_ext_version, ext_version, message }`・ログ tag `automation-pending:ext-refused` | `app/api/automation/pending/route.ts` の最初（止めの印より前） | on・最小の版 **2.5.77**（GUIDE_ONLY の入った版） | env `AUTOMATION_MIN_EXT_VERSION=2.6.0` 等で上げる・`off` で版を見ない |
| 止めの印（paused=true）の間に pending を呼ばれても**取り消さない**（`{ command: null, paused: true, cancelled_while_paused: 0 }`） | 同じ所 | on（残す） | `AUTOMATION_PAUSE_CANCEL_PENDING=on` で昔の動き（全部取り消す） |
| 止めの印の間は新しい指示を積まない（積もうとした物はログ tag `automation-paused-skip` に by・お客様の id の頭8字・sites だけ残す） | `app/lib/aix-action-items.ts`（AIX の物件ピックアップ等）・`app/lib/search-widen-chain-server.ts`（広げての続き・decision は skip/paused）・`app/lib/screen-watch-server.ts` reSearchTemp（見張りの再検索のボタン・「一時停止中です」を返す） | on | `AUTOMATION_PAUSE_BLOCK_ENQUEUE=off` で昔の動き（積む） |
- cron（auto-property-search）と trigger（手の一括・409）は前から止めの印を見ている（作業員A の持ち場なので触っていない）。
- たまっていた16件はそのまま（消していない）。止めの印を外した時の扱い（3時間を過ぎた物は pending が error で閉じる・3時間以内は流れる）は 6. のとおり。
- **Cursor に頼む事**: 自動モードの拡張は必ず `x-ext-version` を付けて pending を呼ぶ（今の background.js は付けている）。自動モードを入れた版を出したら、最小の版をその版に上げる（env）と、それより前の PC は拾えなくなる。

## 10. Cursor に頼む所 — ITANDI の更新日を payload の itandi_update_days で読む（作業員A・2026-11-10・DB_STRUCTURE.md の混ざっている所 2）

### サーバー側（済み・main に入った）
- 一括検索・自動便の命令（automation_commands.payload）に **`itandi_update_days`**（ITANDI の更新日）が入る。
  - 中身: ITANDI の手の指定（property_customers.itandi_update_days）→ 無ければ自動（前回物件を出した日から・リアプロと同じ）。**リアプロの手の指定 rp_update_days は使わない**（popup の site-update-days.js manualFor と同じ線）。
  - 計画（前回の検索から空いた時間で広げる）がある命令は、`update_days_plan.by_customer[id].itandi_days` にも ITANDI の計画の値が入る（`days` はリアプロのまま）。広げ方・前回の検索・止める線はリアプロと同じ。
  - 出す所: `app/lib/web-brain-search.ts` buildWebBrainCommands（AIXツールの一括・リアプロだけの命令にも載せる＝後から itandi を足す fold のため）／`app/api/automation/trigger/route.ts`（計画の後）／`app/api/cron/auto-property-search/route.ts`（計画のある人だけ・計画が作れない時は載せない）。純関数は `app/lib/rp-update-days.ts` effectiveItandiUpdateDays・`app/lib/search-update-days.ts` itandiPlanFrom・planPayload（テスト `app/lib/__tests__/itandi-update-days-payload.test.ts`）。
  - **キーが無い命令（古い・手の一括の今の形）は今まで通り rp_update_days に落とす**。

### 拡張側（未・Cursor の自動モードで入れる）— 今のコードで ITANDI がリアプロの値を使っている所（origin/main 65c1c120 の行）
1. `chrome-extension/auto-run.js` 129〜148 `payloadForCustomer`: `update_days_plan.by_customer[id].days` を `rp_update_days`・`_update_days` に写すだけ。`itandi_days` を読まない。
2. `chrome-extension/background.js` 4330 `_batchAutofill(customer, site, …, opts)` → 4367 `_buildBatchConditions(customer, isWide, opts)`（4641〜・4643 `_rpDays = opts.rp_update_days`）と 4374 `_autoRunMsg = optsFromPayload(opts)`: site を見ずに `opts.rp_update_days` を使う。ITANDI の直接入力（cond.rp_update_days）にも、popup の ITANDI の回の autoRun（4533）にもリアプロの値が行く。
3. `chrome-extension/background.js` 1712〜1714（手の一括検索）: `effectiveRpUpdateDays(_bc)`（リアプロの手の指定）を ITANDI の回にも渡す。
4. 読む側（変えなくてよい・cond.rp_update_days を読む）: `chrome-extension/itandi-page-script.js` 165・`chrome-extension/itandi-guide-plan.js` 277・`chrome-extension/itandi-update-days.js`。

### 最小の直しの案（作業員Aが書いて、コミットしなかった差分）
- `_batchAutofill` の最初で `if (site === "itandi" && self.AxlxAutoRun && self.AxlxAutoRun.optsForSite) opts = self.AxlxAutoRun.optsForSite(opts, site);`（下の関数・auto-run.js の返す物に `optsForSite` を足す）。手の一括（1712〜1714）は `{ rp_update_days: _bulkRpDays, itandi_update_days: effectiveRpUpdateDays(Object.assign({}, _bc, { rp_update_days: _bc.itandi_update_days }), Date.now()) }` を渡す。
- 版は manifest の決まりどおり上げる（今 2.5.91 → 次の版）・dept_search_tool.md に記録。
- **点検（`app/lib/search-audit-check.ts` 401 expectedUpdateDays）は今は rp の値で決まりを出す。拡張が ITANDI の値（itandi_update_days）を使い始めたら、その時サーバーで直す（ITANDI の回は itandi_days／itandi_update_days で見る・Claude Code 側）。**
- 2026-11-10 追記（サーバー済み）: 条件が変わった時（正式フォーマット・言い直し・世帯の変更）に rp_update_days だけ null に戻していたのを、itandi_update_days も戻すようにした（`app/lib/search-update-days.ts` RESET_ON_CONDITION_CHANGE・line-webhook-text／generate-draft-bg-async／household-change-server）。拡張の変更は要らない。

```diff
--- a/chrome-extension/auto-run.js
+++ b/chrome-extension/auto-run.js
@@ payloadForCustomer の return out; の前
+    // 2026-11-10 ITANDI の計画（サーバーの itandi_days）。今の時刻で数え直すのはリアプロと同じ。
+    //   itandi_days の無い計画（古いサーバー）は上の itandi_update_days を消す（計画の前の値＝広げていない・ITANDI だけ狭くならないように）
+    if ("itandi_days" in e) {
+      var ni = e.itandi_days == null ? null : Number(e.itandi_days);
+      var wi = widenForNow(ni != null && isFinite(ni) && ni > 0 ? Math.floor(ni) : null, e.last_search_at || null, nowMs != null ? nowMs : Date.now());
+      out.itandi_update_days = wi.days;
+      out._update_days_itandi = { days: wi.days, widened: wi.widened || (wi.days !== out._update_days.days), gap_hours: out._update_days.gap_hours };
+    } else {
+      delete out.itandi_update_days;
+      delete out._update_days_itandi;
+    }
     return out;
   }
+
+  // ITANDI の検索の時だけ、payload の itandi_update_days（と _update_days_itandi）を rp_update_days（と _update_days）の位置に写した写しを返す。
+  //   リアプロ・レインズ、itandi_update_days の無い payload は元のまま（今まで通りリアプロの値に落とす）
+  function optsForSite(payload, site) {
+    if (!payload || typeof payload !== "object" || String(site || "") !== "itandi") return payload;
+    if (!Object.prototype.hasOwnProperty.call(payload, "itandi_update_days")) return payload;
+    var out = Object.assign({}, payload);
+    var n = payload.itandi_update_days == null ? null : Number(payload.itandi_update_days);
+    out.rp_update_days = n != null && isFinite(n) && n > 0 ? Math.floor(n) : null;
+    if (payload._update_days_itandi && typeof payload._update_days_itandi === "object") out._update_days = payload._update_days_itandi;
+    out._site_update_days = "itandi";
+    return out;
+  }
```

## 11. Cursor に頼む所 — 検索の裏データを DB で追えるように（拡張の DB 係・2026-11-10・竹内さん OK）

### DB・サーバー側（済み）
- migration `ext_db_site_runs_views_1110` を本番に当てた（11/10）。中身は `chrome-extension/DB_STRUCTURE.md` の「表の一覧」と「読みやすい view」に書いた。
  - 足した列: `automation_commands.site_keys`（生成列）・`extension_devices.current_site_key`（生成列）・`property_pickups.search_run_id`／`search_command_id`・`property_candidate_pools.search_run_id`・`sent_properties.site`
  - 揃える仕組み: DB の関数 `ext_site_key()` と、site の列がある10表の trigger `trg_site_norm`。入る時に `realnetpro`／`リアプロ` を `realpro` に直す（拒まない）。**拡張が受け取る指示の `sites`（`realnetpro`）は今のままでよい。**
  - view: `v_search_runs`・`v_search_runs_realpro`・`v_search_runs_itandi`・`v_search_candidates`
- サーバー（main に入れる・ブランチ ext-db-1110）:
  - `app/api/merge-pdfs/route.ts`: 拡張が送る `batch_owner.run_id`／`search_command_id` を property_pickups に残す（`app/lib/pickup-search-ref.ts`）。共有の行（line_group）には site を入れる
  - AIX で送った行（`app/lib/pickup-sent-plan.ts`）にピックアップの site を入れる

### 拡張側（未・Cursor にお願いする事）
今の拡張のままでも壊れない。送ってくれた所から DB でつながる。上から順に効き目が大きい。

1. **案内モードでも「実際に画面に入った値」を送る**（一番大きい穴）
   - 本番: `search_audits.filled.form` が 9/28 の週は 293件 → 10/05 の週から両サイトでほぼ 0件（案内モードに変わった時期と同じ）。残っているのはリアプロの `filled.guide_stations` だけで、ITANDI は 0件。
   - 所: `realpro-guide.js` 457 付近・`itandi-guide.js` 504 付近（検索を押した時に1回記録する所）→ `background.js` 1375〜1390（filled に足す所）
   - 送ってほしい形: 一括の fill-done の audit と同じ形で、検索を押した直前のフォームの読み戻しを `filled.form` に入れる（guide_stations と一緒に。上書きで消さない）。サーバーの `app/lib/pickup-search-facts.ts` がこの形を読む。
2. **個別の検索の回でも run_id を merge-pdfs に送る**
   - 今は一括の回の `batch_owner.run_id` だけが届いている。サーバーは本文の `search_run_id` → `batch_owner.run_id` → `search_stamp.run_id` の順で読む。どれか1つに入れてくれればよい。
   - 所: popup の `conditions._audit_run_id`（popup.js 430 付近・`_auditTag`）を送信まで持ち、`background.js` 702 付近の `callMergeApi` の body に `search_run_id` で載せる。一番簡単なのは `search-stamp.js` の forSend の戻り値に `run_id` を足す事（`bulk-dl.js` 1386・`itandi-bulk-dl.js` 816 が既に search_stamp を送っている）。
   - 形の決まり: 英数字と `_ - : .` だけ・80字まで（search_audits の run_id `sa_xxxx_yyyy` はそのまま通る）。
3. **候補の一覧（log-property-candidates）に run_id を足す**
   - 所: `background.js` 1186〜1195 の body に `search_run_id`。サーバーの受け口（`app/api/log-property-candidates/route.ts`）はこちらで足す（列はもうある）。
   - **合わせて確かめてほしい事**: 候補が 10/05 から1行あたり約2件（9月は約8件）で、ピックアップの数とほぼ同じ。全候補ではなく送る物だけを `property_pool` に入れていないか。本来は一覧の全候補を残したい（学習とオススメの比べに使う）。
4. **ITANDI の案内の駅（filled.guide_stations）が 14日で 0件**
   - `itandi-guide.js` 504 の記録が background まで届いているかを見てほしい（リアプロは 52件ある）。
5. **新しく DB に送るサイトの名前は `realpro`**（`search-audit.js` 254 の siteKey と同じ）。指示の `sites` の `realnetpro` は今のままでよい。DB の trigger が揃えるので、間違えても行は落ちない。

- ITANDI の 1件ごとの判定（`/api/property-brain/judge`）は今はリアプロ（bulk-dl.js 760）だけが呼んでいて、`property_brain_judgments` の ITANDI は 0件。拡張の動きが変わるので、入れるかは竹内さんに確認中。今は頼まない。

---

## 12. Cursor に頼む所 — 物件出しの条件の段（第一・第二）と「X に行きやすい」の駅の一覧（作業員D・2026-12-02・竹内さんの決め）

竹内さん（12/02 昼）「これ優先でここの部分細かく把握できるように強化していく。第２希望の部分も強化」。
実例（ギガ賃貸のお客様・名前は伏せる）のヒアリングの答え: ③「1dkあれば嬉しいが1k5など、8畳あれば助かる」⑤「京橋行きやすいエリア、東淀川なども」。
拡張に届いていたのは「所在地: 京橋行きやすいエリア・東淀川」「1DK希望（1Kでも8畳あれば可）」だけでした。そのため次の2つが起きていました。
- 京橋に行きやすい駅が入らなかった（10/02 の area_plan が「東淀川（区）」があるため作られなかった）
- 1DK と 1K を1回で検索し、1K の広さの条件が入っていなかった

竹内さんの決め: 第一 1DK／第二 1K で洋室5帖以上。「京橋に行きやすい」は電車15分・乗り換えなし（10/02 と同じ）。東淀川なども＝和集合。
家賃・築・徒歩の小さな差は広げて検索で拾うので、段に分けません。

### サーバー側（済み・ブランチ d-relation-1201・スイッチ PROPERTY_CONDITION_TIERS は既定 off）
- `GET /api/property-customers?id=` の1行と、`GET /api/property-brain/search-params` の応答に `condition_tiers` を足しました。
  - スイッチ off の間は、property-customers には欄が無く、search-params は null です。
  - 今のキー（desired_area・floor_plan・realpro・itandi・area_plan 等）は変えていません。古い拡張はこの欄を読まないだけで、今まで通り動きます。
- 作り方: app/lib/condition-tiers.ts（純関数）と condition-tiers-server.ts。お客様が送った一番新しい「埋まったヒアリングのフォーム」を元の言葉のまま読み、無ければ列から作ります。
- 形の例（上の実例）:
```json
{
  "v": 1,
  "tiers": [
    { "rank": 1, "floor_plans": ["1DK"], "room_jo_min": null, "floor_area_min": null, "rent_max": 63000, "changed": [], "line": "第一: 1DK・家賃〜6.3万" },
    { "rank": 2, "floor_plans": ["1K"], "room_jo_min": 5, "floor_area_min": 16, "rent_max": 63000, "changed": ["floor_plan", "floor_area"], "line": "第二: 1K・洋室5帖以上・家賃〜6.3万" }
  ],
  "area": {
    "raw": "京橋行きやすいエリア、東淀川なども",
    "plan": {
      "mode": "stations",
      "rule": { "minutes": 15, "maxTransfers": 0 },
      "stations": [{ "station": "京橋", "ward": "大阪市都島区", "reach": [{ "anchor": "京橋", "minutes": 0 }] }, "… 61駅"],
      "extra": { "stations": ["東淀川"], "wards": ["大阪市東淀川区"] },
      "summary": "京橋に電車15分以内・乗り換えなしで出られる駅 52駅｜…｜足す: 東淀川区（9駅）"
    }
  },
  "retry": { "minResults": 5 },
  "parts": ["項目ごとの強さ（first/second/must/ng/unsure）・お客様の言葉・理由"],
  "unsure": [],
  "unread": [],
  "source": "form"
}
```

### 拡張側（未・Cursor にお願いする事）
1. **段での検索し直し**: `condition_tiers.tiers` が2つある時の流れ。
   - まず rank 1 の間取り（floor_plans）と広さ（floor_area_min）で検索する。
   - 結果が `retry.minResults`（5件）より少なければ、同じお客様・同じ回で rank 2 の間取り・広さに替えて検索し直す。
   - ピンポイント／広げて検索の区別は今のまま（rank ごとに同じ検索の種類）。
   - 点検の記録・検索の種類の覚え書き（mode-core の pinpoint/widen）に、どの段で検索したか（rank）を残す。
   - 段が1つ・欄が無い時は今まで通り。
2. **駅の一覧の入れ方**: `condition_tiers.area.stations`（駅の名前の和集合）と `condition_tiers.area.wards`（区・市）を使う。stations には、基準の駅へ15分・乗り換えなしの駅、足した区の駅、言い方ごとの駅が入る（1本＝乗り換え無しの全駅・周辺＝前後1駅・線沿い＝府内の全駅・N駅以内・ミナミ／キタ・自転車＝約3km）。wards は車の圏内の区・市。言い方ごとの理由は `area.phrases[].why`。今の apiData.area_plan と同じ扱いで、駅モード・区は外す。
   - 足した区（extra.wards）の駅も stations に入っているので、区の検索を別に混ぜる必要はありません。
   - 各サイトの名前（リアプロ・ITANDI の表記）はまだ付けていません。今の resolve-area の area_plan.sites と同じ形が要るなら言ってください。サーバーで付けます。
3. **「行きやすい」を拡張で二重に読まない**: popup の resolveDirectCommute（「X まで1本」の路線の全駅）・hasCommuteExpression の正規表現に「行きやすい」を足さない。サーバーの condition_tiers.area.plan／area_plan を正にする。
4. **広げて検索の前後1駅（getAdjacentStations）も、大阪環状線を輪として数える**（端の駅の大阪の前後は福島と天満の両方）。サーバーの stationsAround／maxStops（L2 の station-direct）は環状線を輪で数えるので、拡張が輪にしていないと端の駅で前後1駅が片側だけになり、サーバーと1駅ずれる（作業員L2・2026-12-02）。
5. **エリアの語の分解（popup.js・resolution-core.js の parseAreaTokens）で、1文字の助詞だけの語（も・や・の・か）を捨てる**。サーバーの FORM_AREA_RAW_KEEP（既定 off）を on にすると、埋まったフォームの⑤が元の言葉のまま desired_area に入る（「京橋行きやすいエリア、東淀川なども」）。今の分解は「など」で切るので「も」が余計な語として残る（京橋・東淀川は今と同じに読める）。この直しか、拡張が condition_tiers を読むようになるまで、サーバーは off のまま（作業員D・2026-12-02）。
   - **5 の依頼文（Cursor にそのまま渡す・作業員D・2026-12-03 統括役の頼み）**
     12/03 昼に resolution-core.js の parseAreaTokens を node で今の main のまま動かしました。その結果、「も」だけでなく「行きやすい」も壊れていました。しかも**今のサーバーの要約（FORM_AREA_RAW_KEEP off）でも起きています**。
     | 入る文字 | 今の語 | 直した後に欲しい語 |
     |---|---|---|
     | 京橋行きやすいエリア、東淀川なども（スイッチ on の元の言葉） | 京橋行き・すい・東淀川・も | 京橋・東淀川 |
     | 京橋行きやすいエリア・東淀川（今のサーバーの要約） | 京橋行き・すい・東淀川 | 京橋・東淀川 |
     | 天満橋か北浜も | 天満橋・北浜も | 天満橋・北浜 |
     | 東淀川あたりも | 東淀川も | 東淀川 |
     | 西区も、北区も | 西区も・北区も | 西区・北区 |
     | 梅田や本町／難波の方 | 梅田・本町／難波 | 変えない |
     直す所（popup.js と resolution-core.js の両方の parseAreaTokens・同じ形で）:
     1. 「AかB」「AやB」で分ける置き換え（`[かや]` の行）の**前に**、「（に|へ）?（行き|出|通い）やすい（エリア|所|ところ|場所）?」を消して、基準の地名だけを残す（「京橋行きやすいエリア」→「京橋」）。今は「やすい」の「や」で切れて「京橋行き」と「すい」になる。
        どの駅にどれだけ近いか（15分・乗り換えなし）は、拡張では読まない（3 のとおり。サーバーの condition_tiers.area・area_plan が正）。
     2. 語の終わりの「も」を外す（`.replace(/[かや]$/, "")` の行に「も」を足す。「北浜も」→「北浜」）。
     3. 外した後に1文字の助詞だけの語（も・や・の・か・と・へ・に・で）が残ったら捨てる。
     4. 駅名・地名そのものは変えない（「も」で終わる大阪の駅名は今の名簿に無い・名簿に完全一致する語は外さない守りも付けると安全）。
     確かめ: 上の表の7つを拡張の試験に入れる。直しが入ったらサーバーの FORM_AREA_RAW_KEEP を on にする（作業員D が段の読みと突き合わせる）。
6. **第二の段で検索し直した回は、search_audits の点検の記録（/api/search-audits の started）の pass に段の番号を入れる**（例 pass: "tier2"・第一の回は "tier1"）。サーバーは同じ回の intended.condition_tiers に条件の段の要約を並べる（PROPERTY_CONDITION_TIERS・既定 off）ので、拡張がどの段で検索したかと、サーバーの段が突き合わせられる（条件の連携の地図の段6〜7 の印・作業員D・2026-12-02 統括役の決め）。

### 確かめる時
- Vercel の env に PROPERTY_CONDITION_TIERS（段階で on）を入れる。
- 実例のお客様で `?id=` を1回開き、condition_tiers の tiers が2つ・area.plan.extra に東淀川区が出るのを見る。
- 拡張の版を上げたら、1回だけ自動で検索して点検の記録の rank を見る。

## 13. Cursor に頼む所 — 拡張を軽く・詰まりを測る（作業員W2・2026-12-20・竹内さん「拡張ツールかなりおもい／今もかなり重くて詰まることも結構ある」）

調べの全文: `.claude/exam-cache/ext-heavy-1220.md`。行番号は main の拡張（manifest 2.8.341）。本番の拡張は 2.8.375 なので、ずれている時は関数名で探す。

### 今の数字（本番の search_audits・12/13〜12/20 の7日・`scripts/ext-heavy-baseline.ts`）
- 詰まり: 検索 52回のうち止まり（abandoned）25回＝48%。止まった所の上位は dl:panel_text 7・sw_restart_restored 4・dl:send_bar_show 4。時間切れの手 94。
- 重さ: 1回の検索 p50 約440秒。**1件の判定（/api/property-brain/judge）p50 8.7秒・p95 21秒・8秒以上が 69/117件**。1件の送り p50 4.8秒・p95 51秒。リアプロの頁の読み込み 全体 p50 5.5秒・p95 73秒（リアプロ側の返事待ちは p50 1.4秒）。頁の止まり（60秒あたり）p50 0.6秒・p95 2.2秒。
- 学びの束の読み直し（page-script の task_api_refresh_res）: 5回全部 8秒で時間切れ。
- サーバーの見立て: 判定はサーバーの中だけで 4.4〜8.9秒（Vercel のログ 29件・画像を読まない回でも 4〜7秒）＝お客様ごとの材料を10本ほど順番に読んでいる所が重い。これはサーバー側で直す（拡張の直しではない）。

### サーバー側（済み・枝 w2-ext-light-1220・全部スイッチ既定 off）
- `LEARN_BUNDLE_REBUILD_ONLY_NEW`: 学びの束は、前の束の後に動きの記録・監査が無ければ作り直さない（夜 30分ごとの作り直し→版が毎回変わる→拡張が束を丸ごと取り直す、を止める）。
- `LEARN_SUPERVISOR_THINK_NO_FRESH`: 22:50 の cron が広い束を狭い束で上書きしていたのを止める。
- `AUTOMATION_PENDING_LIGHT`: /api/automation/pending の中を軽く（返す1件の中身は今まで通り）。
- お客様一覧のページ: `GET /api/property-customers?view=list&limit=50&offset=0` → `{ rows, total, offset, limit, next_offset, has_more, order: "last_activity" }`。
  rows の1行は今の一覧と同じ形（list_view=true）＋ `last_activity_at`。並びは最後に動きのあった順（行の更新・結んだ会話・物件検索の印の一番新しい時刻）。
  **今の呼び方（引数なし＝全員の配列／`limit` だけ＝最新 N 人の配列 list_head）は変えていない**。

### 拡張側（未・Cursor にお願いする事）
① **お客様一覧を「最新50人＋さらに見る（＋50人）」に**（竹内さん「通常５０人でそこから押すごとにてんかいされていく」）
   - popup.js:2635 `_fetchCustomerList` を `?view=list&limit=50&offset=0` に。返りは配列ではなく `{ rows, has_more, next_offset, total }`。
   - 一覧の一番下に「さらに見る（＋50人）」のボタン（has_more の時だけ・「残り {total−表示数}人」を添える）。押すたびに `offset=next_offset` で取って下に足す（重なりは id で外す）。
   - 検索欄で名前を探した時に表示中に居ない人は、今まで通り全員の形（引数なし）を1回だけ取るか `?id=` で取る（まずは全員の形で可）。
   - 📌（物件検索の印）の人は最新順の上の方に来る（印の時刻も「動き」に入れている）。
   - `_storeCustomerList`（popup.js:2624）に入れるのは表示中の分だけ（全員を入れない）。
② **大きな物は中身が変わった時だけ storage に書く**
   - popup.js:2683 `_storeCustomerList(data)` を `sig !== _customerListSig` の時だけにする（今は比べる前に毎回書いている・sig は :2645/:2658）。
   - background.js:3541 の束の書き込み: `axlx_learn_by_site`（両サイト丸ごと）と、そこから分けた約30キー（`_LEARN_KEYS` :2807 ほか）の重ね書きをやめ、`axlx_learn__<site>` の1キーにまとめる。読む側は要る部分だけ取り出す。版（generated_at／bundle_v）が前と同じなら書かない。
③ **`_trimShots` を全部読みから索引だけに**（background.js:2296・全部読みは :2298。呼び出しは :2778 の撮影ごと・:4247・:4303）
   - 写真のキーの索引 `axlx_shot_index`（[{k, at, bytes}]・最大215件）を `_keepShotMeta`（:2264）・`_keepShotLocal`（:2274）で更新し、片付けはそれだけを読む。
   - 毎回ではなく「10枚に1回」か「30秒に1回」。`axlx-human-shots-list`（:4428・:4430 も `get(null)`）も索引を使う。
④ **変化の知らせは版の印だけ配る・bulk-dl.js の受け口を1つに**
   - 束と一覧は `axlx_learn_ver__<site>`・`axlx_customer_list_at`（小さな印）だけを onChanged で見て、中身は要る時に `get([key])`。Chrome は大きなキーを書くたびに新旧の中身を全タブ・全小窓へ配っている。
   - bulk-dl.js の `chrome.storage.onChanged.addListener` 9か所（:72・:226・:244・:1659・:1769・:4949・:6081・:7903・:9087）を1つの受け口にまとめ、キーごとに振り分ける。
⑤ **心拍に storage の大きさ**: 1分ごとの `sumora-snap-poll`（background.js:8099-8103）に `chrome.storage.local.getBytesInUse(null)` の合計と、大きいキーの上位5つ（キー名と bytes）を足して送る。
   - 受ける側: `/api/extension-snapshots?poll=1` の本文に `storage_bytes`・`storage_top`（[{k,bytes}]）を足すだけ。サーバーはまず console に1行出す（DB の列を足すのは竹内さんの OK の後・案: extension_snapshots に jsonb `storage` 1列）。
⑥ **`tempAdj_<お客様id>` に期限**（popup.js:4576-4580・localStorage）: 中に `last_used` を持ち、キーが100を超えたら古い順に消す。

### 計測を足す（詰まりと重さを分けて見るため）
⑦-1 **記録の字数を 80→160字**: bulk-dl.js:626・682・694・699・732・740 の `.slice(0, 80)`。今は perf_loaf の3位・4位（拡張のファイルが入っているか）が切れて見えない。
⑦-2 **詰まった時に「どの手順で・どの API を・何秒待ったか」を残す**: fetch を包む1つの関数（例 `_timedFetch(name, url, opts)`）を作り、拡張が呼ぶ API（/api/property-brain/judge・/api/automation/sent-rooms・/api/automation/pending・/api/human-learn-profile・/api/property-customers）の名前・秒・結果（ok／http_xxx／timeout）を輪（最新30件）に持つ。監査の `stalled:*` を書く時と心拍の時に、輪の「2秒以上かかった物・失敗した物」を1行（例 `dl:api_wait judge 8.7s ok | learn 8.0s timeout`）で steps に足す。サーバーの列は要らない（search_audits の steps に入る）。
   - 判定の秒（`dl:one_send_ms` bulk-dl.js:4324）はもうある。ここに judge の応答の `ms`（サーバーの中の時間）も並べる＝拡張の待ちとサーバーの処理を分けて見られる。
   - 学びの束の読み直し（page-script.js:4920-4927 `task_api_refresh_res`）は 8秒で全部時間切れ。版の確認（?touch=0・軽い）と束の本体（1〜2MB）の秒を分けて残す。
⑦-3 **帯と重ね表示を切った A/B を1回**: 同じお客様・同じ条件で、(A) いつも通り (B) 下の帯の小窓（underbar.js）・score-overlay・pointer-ui を切った状態、で1回ずつ検索し、`dl:perf_loaf` の「描画・配置」の ms と止まりの回数を比べる（「描画・配置」が拡張の重ね表示から来ているかを決める）。

### 確かめる時（前と後を同じ物差しで）
- 直す前: `npx tsx --env-file=.env.local scripts/ext-heavy-baseline.ts --from=2026-12-13 --to=2026-12-20`
- 直した後（1週間後）: `--from=<入れた日> --to=<1週間後>`。見る数字: 止まりの率・1件の判定と送りの p50/p95・task_api_refresh の時間切れ・夜の束の作り直しの回数・統括 Pro の回数と当たり。

---

## 14. Cursor に頼む所 — 押せなかった駅・直せなかった言葉を自分で学ぶ（作業員W2・2026-12-23・竹内さん「駅とかを拡張ツール側が押せへんかったところってこっちに記憶されてるんかな。理解できてなかったところ。もしそれあるんやったら、そこもちゃんと理解できるように、自己学習できる方法にしたい。」・KB 1c8fe0f8）

調べの台本: `scripts/station-miss-learn.ts`（読むだけ・LLM なし）。根の分けの純関数: `app/lib/station-miss-learn.ts`（試験 `app/lib/__tests__/station-miss-learn.test.ts`）。行番号は origin/main f5e6ea229 の拡張（manifest 2.8.380）。ずれている時は関数名で探す。

### 今の数字（本番 12/23 昼・search_audit_causes と search_audits 30日）
- 押せなかった駅・路線・直せなかった言葉の原因の行は 162種 364回。**全部 open のまま・閉じた行は0**（覚えているが、学んでいない）。
- 根の内訳（台本の決まりで分けた物）:

| 根 | 種類／回数 | 直す場所 |
|---|---|---|
| 今の版で読める（後の版で直った） | 52／132 | 後で押せた回があれば閉じる（7行は今すぐ閉じられる） |
| 路線の名前など場所の言葉（駅ではない） | 37／97 | 路線・町の読み（サーバー） |
| 大阪の外（京都・神戸・名古屋の駅や区） | 18／39 | 対象外の扱い（竹内さんの決め待ち） |
| 場所でない言葉（特に決めてません・入居時期 など） | 21／31 | 押しに行かない（サーバーの配る口） |
| 路線の駅並びを開いていない・3分の予算切れ | 23／27 | 拡張の開き方（12/16 の回に集中） |
| 何も押していない回の「場所が無い」 | 2／22 | ④ の送る時の直し（誤報 2回を含む） |
| こちらの表の誤字（香花園→香櫨園・鴨野→鴫野） | 2／6 | station_map の直し |
| 路線の表の誤り（小路・公園東口・東寝屋川） | 4／5 | station_map の直し |
| サイトの札の字の読み替えが要る | 3／5 | ① の読み替えの表 |

- **学びの表が毒になっていた**: station_map の 113行（否定の控え unknown 106・町 town: 3・駅でない語 not_station 3・誤字 typo: 1）を GET /api/station-map が全部「学んだ駅」として配り、`resolveStation`（resolution-core.js:1745）が完全一致で駅にしていた。本番の表を写して確かめた: 特に決めてません・入居時期・急ぎ・ら1・柏里・堀江・新町 などが駅として押しに行かれる。12/08 の印（town:・typo:・not_station）は、どの読み手も見ていなかった。
- **スタッフが手で押した駅は取り戻せない**: 人の検索の回（run_id human_…）13回は全部 `form: null`（page-script.js:10193）。動きの記録（human_motion_learn）は欄の名前と時刻だけで中身は持たない（竹内さんの決めどおり）。押せた駅の読み戻しがあるのは 151回のうち 27回だけ。

### サーバー側（済み・枝 w2-ext-station-learn-1223・スイッチ既定 off）
- `STATION_MAP_SERVE_STATIONS_ONLY`: GET /api/station-map が否定の控え・町・誤字・駅でない語を配らない（返りに `held_back`＝外した数）。外す行はコードの駅の表（STATION_LINE_MAP 657駅）に1つも無い＝popup の `seedMapsIfEmpty` が書き直しに行かない。**拡張は何も変えずに効く**（6時間の控えが切れた後から）。否定の控えの7日（resolve-search-conditions）はサーバーが表を直接読むので変わらない。
- 点検の1行 `station_learn_closing`（scripts/check-improve-flow.ts・毎朝と3時間ごと）: 配る口が駅でない行を配っている／7日に開いた行があるのに14日で1行も閉じていない、のどちらかで赤。
- 閉じる口: `scripts/station-miss-learn.ts --apply-close`（後で同じサイトで押せた行を status=fixed・fixed_in_version で閉じる・まだ流していない）。

### 拡張側（未・Cursor にお願いする事）
① **サイトごとの読み替えを DB から読む**（竹内さんの OK の後・新しい表 site_station_aliases。サーバーが GET /api/station-map の返りに `aliases` を足す）
   - `_getLearnedMapsCached`（background.js:5865）で返りの `aliases`（[{site, name, label, line}]）を読み、ページに渡す。**`aliases` が無い・空の時は今まで通り**。
   - リアプロ: `_stationNameMatch`（page-script.js:11134）の ALIAS に足す（今は `window.AxlxRealproGuidePlan.STATION_NAME_ALIASES`（realpro-guide-plan.js:272）だけ）。案内の `matchStations` も同じ表を使う。
   - ITANDI: `ITANDI_STATION_ALIAS_MAP`（itandi-guide-plan.js:67・今は 難波⇔なんば・北浜⇔大阪北浜 の2つ）に足す。
② **人の検索の回に、押した駅を読み戻す**（page-script.js:10170〜10215・今は `form: null`）
   - スタッフが検索を押した時に、チェックの入った駅（`label.one_station` の checked）と路線の札を `form.stations`・`form.lines` に入れる（駅名と路線名だけ・お客様の情報は入れない）。
   - 同じお客様の直前の自動の回の run_id を `prev_run_id` に添える＝「自動で押せなかった駅を、スタッフが何と押したか」がつながり、読み替えを自分で学べる（これが無いと ① の表は人が書くしかない）。
③ **押せなかった駅の記録に、その時の路線と出どころを足す**（`selectStationsByName` page-script.js:14105〜・`_audit.stations_missing.push` :14320）
   - 今は `{name, line: null, label_count, sample}`。`line`（その時開いていた路線の札）・`via`（area_plan／ローカルの読み）・`budget_left_ms`（駅の3分の予算の残り）を入れる。
   - 今は原因の鍵が `station_missing:realpro:-:<駅>` で路線が無く、「路線を開いていない」と「札の字が違う」を分けられない（23種が分けられずに残る）。
④ **intended を area_plan を当てた後に送る**（`_auditPostIntended` background.js:6242・area_plan を当てる所 :11554）
   - 今は started の時（当てる前）に送るので、駅を 8〜15 押した回でも「場所が無い」（area_unresolved:realpro:all）の誤報になる（30日 9回のうち 2回）。
⑤ 否定の控え・町・誤字の行はサーバーが配らなくなる（スイッチ on の後）。拡張の側で source を見て弾く直しは要らない。
⑥ **組み込みの駅→路線の表の誤り2つ**（popup-maps.js:494 小路＝今里筋線 → 正しくは大阪市高速軌道千日前線・:640 公園東口＝大阪モノレール本線 → 正しくは大阪モノレール彩都線）
   - 路線→駅の並び（:1173 千日前線・:1299 彩都線）は正しく、駅→路線の表だけが違う。
   - リアプロは `_stationLines`（resolution-core.js:1805）が組み込みの表を学んだ表より先に見るので、DB の行を直しても（12/23 済み・前の値は exam-cache/station-map-fix-1223.before.json）area_plan の無い回は誤った路線で押しに行く。
   - サーバーの写し app/api/seed-maps/route.ts（:267・:413）も同時に直す（試験 seed-maps-ext-copies-sync が写しの一致を見る）。

### 確かめる時（前と後を同じ物差しで）
- 前: `npx tsx --env-file=.env.local scripts/station-miss-learn.ts`（根の表・閉じる案・学ぶ物の案・迷う物）
- 後（1週間）: 同じ台本で「7日に開いた行」が減ったか・閉じた行が出たか・「何も押していない回の場所が無い」の誤報が0か。点検 `npx tsx --env-file=.env.local scripts/check-improve-flow.ts` の station_learn_closing が緑か。
