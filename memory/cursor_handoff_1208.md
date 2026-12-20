# Cursor への引き継ぎ（12/08 物件検索・まとめて1回）

> 竹内さんへ: 下の「ここから」〜「ここまで」をそのまま Cursor に貼ってください。サーバー側は全部 main に入っています。
> 元の細かい文書: memory/cursor_request_1208_area_plan.md・memory/cursor_station_match_1208.md・memory/brief_condition_tiers_store_for_cursor.md・memory/brief_search_mode_for_cursor.md

---ここから---

Chrome 拡張（chrome-extension/）の物件検索を、サーバーが決めた「エリア（駅）」「第一／第二希望」「検索の形」のまま使うように直してください。サーバー（app/ 以下）は触らないでください。下の A〜F を、上から順に入れてください。

## 0. サーバー側の今のスイッチ（12/08 夜）
| スイッチ | 段 | 拡張に届く物 |
|---|---|---|
| DESIRED_AREA_STATIONS_STORE | all | `desired_area` が駅の表（station_map）の token を「・」でつないだ列挙になる |
| AREA_PLAN_SITES_API | all | `GET /api/property-customers?id=` に `area_plan`（駅ごとの各サイトの路線） |
| AREA_TOWN_STATIONS・STATION_AROUND_ADJ | all | 町の語（堀江 等）と「〇〇駅周辺」は、サーバーが近くの駅・隣の駅に直して `desired_area` に入れる |
| CONDITION_TIERS_STORE | all | `condition_tiers`（第一・第二希望の段）を保存して `?id=` で返す |
| SEARCH_MODE_BRAIN | pct:10 | `?id=` に `search_mode`（所在地／駅／段分け） |
| AREA_SECOND_TIER | off | `tiers[].area`（第二のエリア）。**拡張の B が入ったら上げる** |
| RENT_SECOND_TIER | off | 第二の段の `rent_max` が第二の家賃になる。**拡張の C が入ったら上げる** |

欄が無い時は、今まで通りの動きのままにしてください（どの欄も、無ければ何もしない）。

## A. エリアはサーバーが書いた駅の名前と各サイトの路線のまま使う
- `area_plan` の形:
```json
"area_plan": {
  "mode": "station",
  "stations": [{ "station": "梅田", "realpro_lines": ["大阪市高速軌道御堂筋線"], "itandi_lines": ["高速電気軌道第1号線(大阪メトロ御堂筋線)"], "reins_line": "..." }],
  "realpro_lines": ["..."], "itandi_lines": ["..."], "reins_lines": ["..."],
  "missing": { "itandi": [], "reins": ["高安山"] }
}
```
- `area_plan` がある時は、駅の検索にその駅名と路線をそのまま使う（言い方を読み直さない・駅名を寄せ直さない・`isKnownStation` で絞らない）。リアプロは `stations[].station` と `realpro_lines`、ITANDI は `itandi_lines` を使う。`missing` の駅だけ今まで通り拡張で直す。
- resolution-core の `_stationLines` もサーバーの `itandi_lines` を静的表より先に使う（今は realpro_lines しか読まず、一括と popup で名前が変わる）。
- 元の言い方は `other_requests` の「エリアの元の言い方: …」の行、読めなかった駅は「読めなかった駅: …」の行にある。
- 竹内さんの決め:
  - 検索は所在地か駅のどちらか一方。市の名前（八尾市 等）と「大阪市内」は所在地（「大阪市内」は大阪市の全区）。
  - 「難波」は、サーバーが「なんば・難波」の両方を書く。そのまま押し、拡張の言い換え（`"難波": ["なんば","難波","桜川"]`）を重ねない。
  - 桜井＝箕面（阪急箕面線）、橋本＝和歌山（南海高野線）。STATION_LINE_MAP の `"桜井": [..., "近鉄大阪線"]`・`"橋本": [..., "京阪電気鉄道京阪線"]` は別の駅が混ざっているので外す。
  - 塚口は、線の指定が無ければ阪急・JR の両方。会話で線が分かる時はその線だけ。
  - REINS はしばらく使わない（REINS の直しは後回しでよい）。
- 名前の表の誤り:
  - 「鴨野」は実在しない（正しくは鴫野）。popup-maps.js と resolution-core.js の STATION_LINE_MAP から外し、osaka-transit.js を作り直す。
  - `"香櫨園":["香花園"]` も誤字への置き換え。リアプロの画面の表記を確かめて直す。
  - popup-maps.js の LINE_STATION_ORDER の御堂筋線は「江坂・東三国・新大阪・西中島南方・中津」の順に直す。
  - 同じ表に京阪交野線を足す: `"京阪電気鉄道交野線": ["枚方市","宮之阪","星ヶ丘","村野","郡津","交野市","河内森","私市"]`。
  - 直したら `npx tsx scripts/build-osaka-transit-data.ts` で写しを作り直し、tests/chrome-extension/notation-copies-sync.test.js が通ることを確かめる。

## B. エリアの第一／第二（AREA_SECOND_TIER・拡張が入ったらサーバーを上げる）
- `condition_tiers.tiers[]` の各段に `area` が付く:
```json
"area": { "stations": ["..."], "wards": ["..."], "added": { "stations": ["..."], "wards": [] }, "from": "first" | "order" | "adjacent" | "line", "why": "…", "sites": { … } }
```
- 第一の段は今のエリアのまま（`from: "first"`）。第二の段は「お客様が書いた順」（`order`）か「駅で書いた人の同じ路線の前後1駅（第一の駅は外す）」（`adjacent`）。区・市・沿線で書いた人と「どこでも」の人には第二は無い。
- 12/09 追記（竹内さんの決め）: 駅と沿線の両方を書いた人（「〇〇駅周辺（〇〇線沿線付近）」「〇〇線沿いの〇〇駅あたり」）は、第二の段がその沿線の駅になる（`from: "line"`）。書いた駅から8駅まで、書いた駅を通る路線だけ（直通の別の線・乗り換えの先は入れない）、第一の駅は外す。拡張は `adjacent` と同じ扱いで、`stations` で探し直せばよい。
- エリアだけ替えた第二の段は `stations`＝第二の分だけ（第一はもう探した）。間取り等も替えた段は第一∪第二。
- 頼み: 件数が `retry.minResults`（既定5）未満で `apply(customer, 2)` する時、段に `area` があればその駅・区（サイトごとは `sites`）で探し直す。`area` が無ければ今まで通りエリアは触らない。

## C. 第二希望で探し直す時は家賃の上限も替える（RENT_SECOND_TIER・拡張が入ったらサーバーを上げる）
- 今の condition-tiers-ext.js の `apply(customer, rank)` は間取り・広さだけを替える。**その段の `rent_max` が数の時は、検索に使う家賃の上限をその値に替える**。null なら触らない。
- サーバーを上げた後の値（竹内さんの決め 12/08 20時）:
  - 家賃を2つの額で書いた人＝第一が理想の額、第二が上限の額。
  - 1つだけの人＝第二＝第一＋1万。
  - 家賃が必須の人と、家賃の記入が無い人には作らない。
  - 家賃を替えた段は `changed` に `"rent"` が入る。エリアも替えた時は1つの段にまとまる（`changed: ["rent","area"]`）。
- 広げて検索（+5千・10万超は +1万）は、今まで通り各段の `rent_max` に対して行う。

## D. 検索の形（search_mode）
```json
"search_mode": { "mode": "location" | "station" | "tiered", "place": "location" | "station" | null, "certainty": "high" | "low", "needs_check": true | false, "basis": [...], "decided_by": "brain", "at": "...", "conv": "abcdef12" }
```
- `needs_check=false` の時だけ、`place`（tiered 以外は mode と同じ）で所在地／駅の切り替えを選び、今の `area_mode` より先に見る。`mode=tiered` は rank 1 → rank 2 の順。
- `needs_check=true` か、欄が無い時は今まで通り `area_mode`。

## E. 画面で駅を押す所の誤爆を止める（作業員A の調べ・search_audits 60日）
1. ITANDI（itandi-page-script.js `tryClickStation` 689・701）:
   - 「8字以内・含む・1字差」でも押すので、天満→天満橋、梅田→東梅田 等に当たる。stationKeyIt で読み替えた完全一致だけにする。
   - 探す範囲は駅の小窓の中に限る。
   - 別の駅へ飛ぶ別名（天王寺→大阪阿部野橋、大阪難波→難波・なんば）を外す。
   - JR の一括押し（820-827）をやめる。
   - `_selectedSt`（835）で、先の路線で押したら次を試さないのをやめる。
   - 案内モードの keyHit（itandi-guide-plan.js 347）も同じように直す。
2. リアプロ（page-script.js `selectStationsByName` 884-893）:
   - 両向きの前方一致をページ全体に当てているので、天満→天満橋、大阪→大阪上本町 等に当たる。
   - realpro-guide-plan.js の stationKey（200-218）で読み替えた完全一致にし、探す範囲を駅の小窓の station_id[] だけにする。
   - 前の人の選択を消す所（1985-1998）と押せたかの確かめ（2006-2025）も同じに直す。
   - 「9丁目／九丁目」「ヶ／ケ」は読み替えで吸収する。

## F. 記録（search_audits）
- 全部の回で、頼んだ名前と押した label を対にして残す: `{asked, clicked_label, how: "exact"|"alias"|"prefix"}`。押せなかった名前は、どの段でも `stations_missing` に残す。
  - 今は押した名前がほぼ入っていない（リアプロ 331回中28回、ITANDI 93回中2回）。
  - 黙って落ちた例: 1696（本庄西）、1704（難波）。
- 段で探し直した時は、`intended` に `tier: 2` と、使った `rent_max`・`area` を残す。
- 使った検索の形（所在地／駅）と `search_mode.mode`・`needs_check` を残す（サーバーで毎朝の一致率を数えるため）。
- 終わった検索には必ず件数を残す（12/08 夜 作業員D・毎朝の1枚の「物件検索の数」で分かった足りなさ）。
  - 今は `status: finished` なのに `result` が null の回が多い（12/07 は終わった6回のうち5回）。件数が読めないので、5件未満・0件の数に入らない。
  - `property_count: 0` なのに `count_number`・`count_text`・`zero_reason` が全部 null の回がある（例: 1698・1703）。本当に0件だったのか、件数の字を読めなかったのかが分からない。
  - 頼みたい形: 終わった回は `result` を null にしない。`count_text`（画面の件数の字のまま）と `count_number` を入れる。0件の時は `zero_reason` を入れる。読めなかった時は `property_count` に 0 を入れず null にし、`zero_reason: "count_unread"` のように読めなかった事を残す。
  - サーバーの数え（`scripts/search-morning-counts.ts`・quality_daily の `morning_search:*`）は、件数の読めない検索と「件数の字が無い0」を別に数えて毎朝出している。記録が入れば、その数が減ったかで確かめられる。

## G. 検索が最後まで回らない（12/09 未明 作業員D の調べ・`scripts/audit-vision-sent-vs-ext-1209.ts`）
- 30日の `search_audits` は607回で、そのうち428回（70%）が `abandoned`。
  - 一番多いのは `cause_key: stalled:realpro:none` の352回。そのうち325回は `steps` も `filled` も空で、条件の欄を入れる前に止まっている。
  - どこで止まったかが記録に残っていない。
- スタッフが画像で送った物件（30日・301件）のうち、送る前に拡張の検索が無かった・終わっていなかった会話の物件は161件。
  - そのうち63件は、別のお客様の拡張の物件に名前が出ていた。サイトにある物件なので、検索が最後まで回れば拾えた物。
- 頼みたい形:
  1. 検索を始めた直後から、段ごとに `steps` に1行ずつ残す（開く・ログイン確認・条件の画面・入力・検索）。止まった時に、最後の段が `cause_key` に入るようにする。
  2. 始めの段で止まった時は、同じお客様をもう1回だけ自動でやり直す。
  3. 止まった回は `abandoned` のままにせず、`error_kind` に「入れる前に止まった」と分かる値を入れる。
- サーバー側は毎朝の1枚で、`abandoned` の割合と止まった段（`cause_key`）の多い順を出す（`morning_search:abandoned`）。減ったかはそれで確かめる。

## H. 件数（count_number）を必ず残す・0件／少ない時のゆるめる順（relax_order）（12/09 未明 作業員D）
件数の穴の調べ（30日・realpro 561回・`app/lib/search-audit-count.ts` の頭の注に数）:
- 件数が読めた回は27回だけ（`result.property_count`）。`result.count_number` は鍵がある26回とも null で、画面の件数の字が result に1回も入っていない。
- どの回で落ちるか:
  1. 止まった回 390 のうち 352 は `steps` が1つも無い（G の1と同じ・検索まで行っていない）。
  2. 終わった回 171 のうち 136 は `finish` まで届いたのに `result` が空。手順の `result` の印は `rows=undefined sent=undefined` で、result を作る所で行の数・送った数が入っていない。
  3. 見張り（screen_watch_events）の `results` の写しも、件数が入っていたのは 281 のうち 52（`count_text` を読めていない）。12/07 の3回は全部 null。
- 頼みたい形:
  1. 一覧の画面に着いたら、画面の件数の字（「該当 N 件」「N棟」等）をそのまま `count_text` に、数を `count_number` に入れ、`finish` の `result` に必ず載せる（`snapshot-core.js` の `countNumberOf` と同じ読み）。0件の画面なら `count_number: 0` と `zero_reason`。
  2. `finish` の `result` に `property_count`（読んだ行）・`read_rows`・`pages` を入れる。`rows=undefined` のまま送らない。
  3. 件数の字が読めなかった時は `count_text: null` のままにして、`count_unread: true` を足す（読めなかった事を残す）。
- サーバー側: 件数の無い回は、手順の印（`dl:flow_atom_ok/gap_after_search_rows` の rows=N・`dl:list_flow_grasp` の 行N・`dl:pager_read` の 番号[..]）を `result.count_from_steps` に残す（`SEARCH_AUDIT_COUNT_FROM_STEPS`・記録だけ）。ただし30日で拾えるのは11回だけなので、拡張の側で入れる直しが本筋。
- 0件・少ない時のゆるめる順（`PREF_MAP_RELAX_ORDER`・サーバーの既定 off・作業員C の「お客様のこだわりの地図」の relax_rank の順・`app/lib/pref-map-tiers.ts`）:
  - `GET /api/property-customers?id=..` と `property-brain/search-params` の `condition_tiers.relax_order` に、ゆるめる順の配列が入る。形は `{ item, to, why }`:
    - `rent` → `to` は家賃の上限の円（例 90000）
    - `walk` → 徒歩の分（例 15）
    - `building_age` → 築年数の年（例 30）
    - `floor_plan` → 間取りの配列（第二の段の間取り）
    - `floor_area` → 専有の㎡の下限
    - `area` → `"second"`（第二の段の `tiers[1].area` を使う）
  - 例: `[{ "item": "walk", "to": 15, "why": "…" }, { "item": "rent", "to": 90000, "why": "…" }, { "item": "area", "to": "second", "why": "…" }]`。
  - 拡張は件数（上の `count_number`）が0か5未満の時、この順に1つずつゆるめて検索し直す（前の手はゆるめたまま重ねる）。1手ごとに `steps` に `relax:<item>` を1行残し、`search_audits.result.relaxed` に何をゆるめたかの配列を入れる。
  - 知らない `item` は飛ばす。サイトに無い値（徒歩15分が無い 等）は、その値より広い一番近い選べる値にする。
  - `relax_order` が無い・空の時は今まで通り（B・C の第二の段だけ）。
- 第二の段の作り方（`PREF_MAP_TIERS`・既定 off）: 地図で必須・NG の項目は第二の段で替えない（替える物が無くなれば第二の段は無い）。一番先にゆるめてよいのが家賃なら第二の家賃は+1万。理由は `tiers[].pref` に1行ずつ。拡張の読み方は今の `tiers` のまま（変える所なし）。

## 確かめ方
- YUMA のお客様で `GET /api/property-customers?id=<YUMA の id>` を開き、`area_plan`・`condition_tiers`・（あれば）`search_mode` を見て、その駅・段で検索されること。
- 欄の無いお客様（区だけ 等）の検索が今と変わらないこと。
- 件数が5未満のお客様で第二の段に進み、search_audits の tier2 の行の家賃の上限・エリアが第二の値になっていること（B・C はサーバーのスイッチを上げた後）。
- 拡張の試験（tests/chrome-extension/）が今より赤くならないこと。

---ここまで---
