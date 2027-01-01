# 指示書：沿線名（〜線）を手順書の「値」として外した（Claude Code 向け・通知）

日付: 2027-01-01
依頼: 竹内さん「ああ沿線や駅把握できていないのはサーバー側学習して強化されるようになっているのではないのか」
Cursor 側が `app/lib/action-playbook.ts` を直した（`app/` は本来 Claude Code の担当だが、竹内さんの依頼で Cursor が実施・main に push 済み `3a50b0afc`）。**拡張のコード（chrome-extension/）は触っていない。**

---

## 何を変えたか（`app/lib/action-playbook.ts`）

1. **`isPlaybookValue`（手順から外す値の判定）** に「〜線で終わる物は値」を追加。
   - 例: `大阪市高速軌道中央線`／`大阪環状線`／`大阪モノレール彩都線` など `label.one_line` の沿線名。
   - ただし「駅の設定へ進む」「沿線・駅絞り込み＋」など欄の語（＋・検索・設定・リスト・絞り込み・一覧・へ進む・へ戻る）を含む物は当てない。
2. **`buildPlaybook` の `cleanPoints`**: `label.one_line`／`one_station`／`one_city` は「値」でも残す（`isAggSource`）。
   - 理由: `route_id[]`／`station_id[]`／`city_code[]` は押す位置（aim）を label から集約している。値として落とすと aim が消える。
3. **`PLAYBOOK_BUILD_V` 45 → 46**。

## なぜか

- 手順書の点検（gap 監査）で沿線名が「欄の名前が分からないもの（未分類）・地名か欄かを人が確かめる」と警告されていた。
- 沿線名は「このお客様が探す沿線」＝検索の中身（値）であって、押す手順（欄）ではない。未分類は誤検知（値の漏れ）だった。
- 沿線・駅の「手順」（沿線を選ぶ→駅まで選ぶ などの押す流れ）は従来どおり `route_id[]`／`station_id[]` の欄として学習される。今回外したのは「沿線名（値）」だけ。

## Claude Code 側に効く所（お願い）

- `PLAYBOOK_BUILD_V=46` の反映で、`refreshPlaybookIfStale` が次回の束の読みで playbook を作り直す（自動・Vercel のデプロイ後）。**手で束を作り直す必要は無い**が、手元の束の `build_v` が 46 未満のままであれば読み直しで上がる事を確認してほしい。
- 手順書の gap 監査（`unknown`／「未分類」を見る所）で、沿線名（`label.one_line` の「〜線」）が「未分類」に出なくなっている事を確認してほしい。
- 沿線名の集約元（`label.one_line` など）は `cleanPoints` に残す設計（`isAggSource`）にしたので、将来 `app/lib/action-playbook.ts` を直す時はこの意図を崩さないでほしい（aim が消えると `route_id[]` の押す位置が無くなる）。

## 確かめ方

```bash
# 手順書の同期（build_v・rules_v・見え方）を読むだけ
npx tsx --env-file=.env.local scripts/check-playbook-sync.ts
```

⚠ 営業時間（JST 9〜22時）は全件読み・重い集計をしない。
