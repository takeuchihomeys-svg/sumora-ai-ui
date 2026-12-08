# Cursor への頼み（12/08）: お客様のエリアを、サーバーが書いた駅の名前と各サイトの路線のまま使う

> 竹内さんへ: 下の「ここから」〜「ここまで」をそのまま Cursor に貼ってください。サーバー側は出来ています（スイッチは段階で上げます）。

---ここから---

Chrome 拡張（chrome-extension/）で、お客様のエリアを「サーバーが書いた駅の名前」と「各サイトの路線」のまま使うようにしてください。サーバー（/api/property-customers）は触らなくて大丈夫です。

## 何が変わったか（サーバー側・12/08）
- `property_customers.desired_area` は、条件を整理した時に**駅の表（station_map）の token を「・」でつないだ列挙**で書くようになりました（スイッチ DESIRED_AREA_STATIONS_STORE）。
  - 例: 「大阪駅、御堂筋線（梅田乗り換えなし）の駅（15分前後まで）」→「梅田・大阪・西梅田・北新地・中津・淀屋橋・本町・西中島南方・新大阪・心斎橋・難波・東三国・大国町・江坂・動物園前・緑地公園・天王寺」
  - 駅の名前は station_map の token と**完全一致**です（なんば→難波 のように、同じ駅の行が2つある時は確かな方にそろえています）。
  - 元の言い方は `other_requests` の先頭の行「エリアの元の言い方: …」に残っています。読めなかった駅は「読めなかった駅: …」の行です（desired_area には入りません）。
  - 駅だけの列挙の時、`area_mode` は `station` です。
- 駅と区（所在地）が混ざる書き方・町の語（堀江・新町 等）・「〇〇周辺」は、今は書き換えていません（竹内さんの決め待ち。検索は所在地か駅のどちらか一方）。町の語は `other_requests` に「エリア要確認（所在地か駅か決め待ち）: 堀江」の行が付きます。
- `GET /api/property-customers?id=<id>` に **`area_plan`** が付きます（スイッチ AREA_PLAN_SITES_API。desired_area が駅の列挙の時だけ。無い時はキー自体がありません）:

```json
"area_plan": {
  "mode": "station",
  "stations": [
    { "station": "梅田", "realpro_lines": ["大阪市高速軌道御堂筋線"], "itandi_lines": ["高速電気軌道第1号線(大阪メトロ御堂筋線)"], "reins_line": "..." }
  ],
  "realpro_lines": ["..."],
  "itandi_lines": ["..."],
  "reins_lines": ["..."],
  "missing": { "itandi": [], "reins": ["高安山"] }
}
```
  - 値は station_map のままです（サーバーで変換・推測はしていません）。`missing` の駅だけは、今まで通り拡張で直してください。

## 直してほしい事
1. **`area_plan` がある時は、駅の検索にその駅の名前と路線をそのまま使う**（言い方を読み直さない・駅の名前の寄せ直しをしない）。
   - リアプロ: `stations[].station` と `realpro_lines`／ITANDI: `itandi_lines`／REINS: `reins_line`。
2. `area_plan` が無い時（生の言い方・区・町・周辺）は、今まで通りの動きのまま。
3. **名前の表の誤り（今わかっている物）**:
   - popup-maps.js と resolution-core.js の STATION_LINE_MAP にある「鴨野」は実在しない駅です（正しくは鴫野）。外して、osaka-transit.js を作り直してください。今は EXT_NAMES が `"鴫野":["鴫野","鴨野"]` になり、12/07 の検索（search_audits 1684）で鴨野まで押しに行っていました。
   - 同じ作りで `"香櫨園":["香花園"]` になっています（正しい名前が誤字に置き換わっている）。リアプロの画面の表記を確かめて直してください。
   - popup-maps.js の LINE_STATION_ORDER の御堂筋線が「江坂・東三国・西中島南方・新大阪・中津」になっています。実際は「江坂・東三国・新大阪・西中島南方・中津」です（サーバーの line_stations と seed-maps は 12/08 に直しました）。直したら `npx tsx scripts/build-osaka-transit-data.ts` で写しを作り直してください。
   - popup-maps.js の LINE_STATION_ORDER に京阪交野線がありません。サーバーの seed-maps には 12/08 に足しました（無いと seed-maps を流した時に DB の line_stations から交野線が消えるため）: `"京阪電気鉄道交野線": ["枚方市","宮之阪","星ヶ丘","村野","郡津","交野市","河内森","私市"]`。同じ物を足すと tests/chrome-extension/notation-copies-sync.test.js の写しの比べが合います（今は鴨野・御堂筋線の並びと合わせて 2 NG）。

## 確かめ方
- YUMA のお客様で条件を整理した後、`/api/property-customers?id=<YUMA の id>` に `area_plan` があり、その駅だけで検索されること。
- `area_plan` の無いお客様（区だけ・堀江 等）の検索が今と変わらないこと。

---ここまで---
