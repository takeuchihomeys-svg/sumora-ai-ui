# Cursor 向け: 検索の形（search_mode）を GET ?id= で受け取る（2026-12-08・作業員L 2代目）

## 何が増えるか
竹内さん 12/08 の依頼で、お客様が「所在地（区・町）で探す人」「駅で探す人」「第一希望→第二希望と分けて探す人」のどれかを、ブレインが会話と条件から決めます。
決めた結果は `GET /api/property-customers?id=<id>` の1人の答えに `search_mode` として載ります（保存がある時だけ。無い時は欄そのものが無い）。
スイッチは `SEARCH_MODE_BRAIN`（サーバー側・既定 off）。off の間は何も載りません。

## 形
```json
"search_mode": {
  "mode": "location" | "station" | "tiered",
  "place": "location" | "station" | null,
  "basis": [{ "kind": "quote" | "field", "text": "寝屋川あたりで", "ref": "12-08 10:15" }],
  "certainty": "high" | "low",
  "needs_check": true | false,
  "decided_by": "brain",
  "at": "2026-12-08T...Z",
  "conv": "abcdef12"
}
```
- `mode=location` → 所在地（区・町）で検索。町は `town_names`、区は今の欄どおり
- `mode=station` → 駅で検索（`desired_area` の駅の並び）
- `mode=tiered` → 段分け。`condition_tiers.tiers` の rank 1 を先に、rank 2 を後に。第一希望を所在地と駅のどちらで探すかは `place`
- 1回の検索は所在地か駅のどちらか一方（今と同じ）

## 拡張でしてほしい事（案）
1. `needs_check=false` の時だけ、`place`（tiered 以外は mode と同じ）で所在地／駅の切り替えを選ぶ。今の `area_mode` より先に見る
2. `needs_check=true`・欄が無い時は今まで通り `area_mode` を使う（推測で切り替えない）
3. 検索の記録（search_audits）に、使った形と `search_mode.mode`・`needs_check` を残す（毎朝の一致率をサーバーで数えるため）

## 試し方
YUMA の会話（テスト用）でスイッチを yuma に上げた後、`GET ?id=` に `search_mode` が載ることを確かめます。サーバー側は統括役が上げます。
