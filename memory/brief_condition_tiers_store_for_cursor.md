# 拡張（Cursor）向け仕様 1枚: 条件の段 condition_tiers の保存と返し（2026-12-08 作業員L 2代目・竹内さんの依頼）

## 何が変わるか
- サーバーが、お客様の第一希望・第二希望（間取り・広さ・帖・家賃の上限）を **条件を書いた後に作り直して** `property_customers.condition_tiers`（jsonb）に保存する。
- `GET /api/property-customers?id=<id>`（1人の取得）は、保存した段があれば **その tiers・retry を返す**。無い時は今まで通りその場で作った段を返す。
- 一覧（`?view=list`・複数）は今まで通り `condition_tiers` を返さない。
- スイッチ `CONDITION_TIERS_STORE`（段階で読む・既定 off）。off の間は何も変わらない。

## 拡張が読む形（今の `chrome-extension/condition-tiers-ext.js` のままで読める・拡張の変更は要らない）
```json
{
  "v": 1,
  "tiers": [
    { "rank": 1, "floor_plans": ["1DK"], "floor_area_min": null, "room_jo_min": null, "rent_max": 63000, "changed": [], "line": "…" },
    { "rank": 2, "floor_plans": ["1K"],  "floor_area_min": null, "room_jo_min": 5,    "rent_max": 63000, "changed": ["floor_plan"], "line": "…" }
  ],
  "retry": { "minResults": 5 },
  "stored_at": "2026-12-08T03:00:00.000Z"
}
```
- その場の段も作れた時は、今までの欄（`area`・`parts`・`unsure` など）もそのまま付く。`tiers`・`retry` だけが保存した物に替わる。
- その場の段が作れなかった時（時間切れ等）は、保存した段だけが返る。その時は `"stored": true` が付き、`area` は無い。
- **エリアの駅は tiers に入らない。** 駅は `desired_area` 側（作業員D・駅名で書く）。

## 拡張の動き（今の動きと同じ）
- `apply(customer, 1)` で第1希望の間取り・広さを載せて検索する。件数が `retry.minResults`（既定5）未満なら `apply(customer, 2)` で第2希望を検索し直す（`shouldRetry`）。
- 段が1つだけ（第二が無い）の時は、検索し直さない。

## 確かめ方
- サーバーの試験: `app/lib/__tests__/condition-tiers-store.test.ts`（保存の形を `condition-tiers-ext.js` の `apply` でそのまま読む試験を含む）。
- 本番では YUMA の会話の客で `?id=` を開き、`condition_tiers.stored_at` があるかを見る（スイッチを yuma 段にした後）。
