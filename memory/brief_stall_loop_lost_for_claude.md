# 指示書：一括の「止まり」の数え方と、裏が落ちる原因の追い方（Claude Code 向け）

日付: 2026-12-20  
依頼: 竹内さん【追加：リアプロで検索が止まる原因（本番の監査を1回ずつ読んだ結果）】「サーバー側（app/）は触らないでください。判定の秒はこちらで縮めます。」  
Cursor 側（拡張）は 2.8.379 まで済み・main に反映済み（0830a6b1c）。**app/ の直しは本指示書の担当。拡張のコードは触らない。**

---

## 本番の事実（search_audits を読むだけで確認・12/13〜20 の止まり24回）

- 見回り `sweepSearchAudits` は **作成から75分**（`STALL_MINUTES = 75`・`created_at` 起点）で abandoned にする。
- 24回とも **最後の段は作成から5〜15分**（例外: 54分・56分・25分の3回）。閉じられたのは76〜89分。
  → 「正しく待っている間（送信待ち・リセット待ち）を見回りの時計が数えて止めた」形ではない。**終わりの合図（finished）が届かなかっただけ**。
- 最後の段から次の回の作成までの間:
  - 前の回より先に次の回が始まっていた（重なり）5回／0〜5分 7回／7.7〜19.4分 8回（本当に空いていた）／何時間も無い4回（一括がそこで終わり）。
- 次の回の頭に見張りが続けた印: `再開:sw_restart`・`batch_done_sw_watchdog`・`batch_done_no_loop`・`page_watch`。
  → **多くは裏（Service Worker）が落ちて一括ループが消え、その客の回が閉じられないまま次の客から続いていた**。
- 12/14〜16 は一括の最中の拡張の再読み込み（次の回の頁の版が上がっていた5か所）も混ざる。
- 送り（`dl:one_send_ms` の「送りXs」）に 27.9秒・40.5秒の回がある（merge-pdfs まで含む）。

## 拡張側で済んだ事

- **2.8.379**:
  - 途切れたループの開いたままの一括の回を、続ける時・全員済み・古い一括の時に `status=finished`・**`error_kind=loop_lost`**・`error="loop_lost: …"` で閉じる（段 `bulk_loop_lost`「最後の動き <段> から N分」）。
  - 再読み込みで戻せなかった回は、**steps と ext_version を付けずに** finished を送る（`rowFromBody` は無い欄を上書きしない＝DB の段と元の版はそのまま）。
  - 起き直した時、戻した回へ `sw_lost_inflight`「最後の心拍 N秒前・待っていた物 <名前> Ns以上・段=…・版 a→b（再読み込み）」。名前は `judge`・`sent_rooms`・`pending`・`customers`・`customer_id`・`learn_head`・`learn_body`・`learn_all`・`pdf_up`（資料の取り込み）・`merge_send`（merge-pdfs）。
  - 起き直し後の見張りが前客の鍵・送付の印で待つ間 `sw_wd_wait`。
- 物差し `scripts/ext-heavy-baseline.ts` に「途切れ合計（abandoned＋loop_lost）」と「裏が落ちた時に待っていた物」を足した。**2.8.378 までと比べる時は abandoned でなく途切れ合計**（abandoned だけだと loop_lost に移った分だけ減って見える）。

---

## お願い（app/）

1. **loop_lost を abandoned と分けて数える**
   - 統括（learn-supervisor）・監査の点検（cause_key）・見張りで、`error_kind=loop_lost` の finished を「完走」に数えない。「止まり」とも混ぜない（別の種類＝裏が落ちた）。
   - `recordFinished` の決定論の点検と DeepSeek の見立て（needsAi）が、loop_lost の回を普通の失敗として見立てないか確認する。必要なら cause_key を `loop_lost:<site>:<最後の動きの段>` の形に（段は `bulk_loop_lost` の d にある）。
   - steps 無しで来る finished（再読み込みで戻せなかった回）でも、DB の steps から最後の段を読めること。
2. **見回りの判定の秒を縮める時は、作成からではなく最後の進みから数える**
   - 本番の止まりは最後の段が作成から5〜15分。一方で正しく長い回（第2希望・多い一覧）は作成から54〜56分まで続いた。
   - 作成から数えたまま秒を縮めると、正しく長い回を切る。`steps` の最後の `at`（または progress を受けた時刻）から数える方が安全。
   - 2.8.379 から途切れた回は拡張が閉じるので、見回りに残るのは「本当に止まった回」と「再読み込みで閉じる合図も送れなかった回」になる。
3. **merge-pdfs（送付）の秒を測る**
   - 1件の送りが30秒を超える回がある。拡張の裏は返事を待つ間に Chrome に止められる恐れがある（**推測・未確認**。1週間の `sw_lost_inflight` で `merge_send` が上位に出るかで確かめる）。
   - サーバー側で merge-pdfs の中の時間（資料の取得・結合・LINE 送信）の内訳を記録しておいてほしい。上位に出たら、返事を先に返す形などを一緒に決める（拡張の応答 `line_sent` の意味が変わるので、先に竹内さんの OK）。
4. **前からの引き継ぎ（2.8.377／2.8.378）**
   - 一覧 API の頁分け（`?view=list&limit=50&offset=N` → `{rows,total,next_offset,has_more}`）。拡張は新旧どちらの返りでも動く。
   - 裏のバッチ（`automation_commands` の取り込み）は既定の一覧から絞るので、既定の一覧は絞らない。
   - `?id=` も会話を全件読むので2.4〜4.8秒かかる（1人だけ読む形に）。

## 確かめ方

```bash
npx tsx --env-file=.env.local scripts/ext-heavy-baseline.ts --from=2026-12-13 --to=2026-12-20   # 直す前
npx tsx --env-file=.env.local scripts/ext-heavy-baseline.ts --from=<入れた日> --to=<1週間後>     # 直した後（途切れ合計・待っていた物を見る）
```

⚠ 営業時間（JST 9〜22時）は search_audits の全件読み・重い集計をしない（7日分程度まで）。
