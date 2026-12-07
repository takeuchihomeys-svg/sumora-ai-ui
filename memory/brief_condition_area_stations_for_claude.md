# 指示書：条件整理 → 駅名だけの desired_area をDBへ（Claude Code 向け）

日付: 2026-12-07  
依頼: 竹内さん「お客さんから条件送られて整理するところで、駅一覧をまとめてDBに載せ、拡張はその整理済みから検索する（ずれ最少）」  
Cursor側（拡張）は読み取り・押す誤爆・resolve-area の括弧形までは直済み（2.8.332）。**書き込み側は本指示書の担当。**

---

## ゴール

1. LINE／条件整理で `desired_area` に載せる時、通勤・乗り換えなし・分圏の言い方は **駅名の列挙**（例: `梅田・大阪・中津・淀屋橋・本町・…`）に直して保存する。
2. 拡張は整理済みの駅名をそのまま検索に使う（生の「大阪駅、御堂筋線（梅田乗り換えなし）の駅（15分前後まで）」を拡張が解釈し直さない）。
3. 第1／第2希望の間取り・広さは `condition_tiers`（計画済み）で返す。エリア駅一覧は **rank 共通の desired_area** に載せる（拡張はエリアを触らない）。

---

## 本番の事実（DBで確認済み・推測禁止）

- 客例 `f216afb9-eaf7-4085-b9e2-828d068986f1`（🎀）  
  `desired_area` = `大阪駅、御堂筋線（梅田乗り換えなし）の駅（15分前後まで）`  
  → **まだ生文言**。駅一覧には書き戻されていない。
- `property_customers.condition_tiers` 列は **本番に無い**（PostgREST 42703）。DDL は竹内さんの OK 後に当て、同時に `app/api/migrate-schema/route.ts` も直す。

---

## 使ってよい既存の読み取り（再発明しない）

正本はすでに Cursor 側で括弧形対応済み（デプロイ後に本番APIへ）:

- `app/lib/osaka-area-profile.ts`  
  - `readRideAsks`（`LINE_HUB_PAREN_RE`・「15分前後まで」・先頭「大阪駅、」を梅田ハブ span に含める）  
  - `buildAreaPlan` → `mode:"stations"` の駅一覧
- `app/lib/area-want.ts` → `customerAreaPlan(desired_area, freeText)`
- `/api/resolve-area` は検索時のフォールバック。**本指示の本丸は条件整理の書き込み。**

確認コマンド（手元）:

```bash
npx tsx --env-file=.env.local -e "import { customerAreaPlan } from './app/lib/area-want.ts'; const p=customerAreaPlan('大阪駅、御堂筋線（梅田乗り換えなし）の駅（15分前後まで）'); console.log(p?.stations.map(s=>s.station).join('・'));"
```

期待: `梅田・大阪・西梅田・北新地・中津・淀屋橋・本町…`（`大阪狭山市`・`大阪上本町` は入らない）。

---

## やること（実装）

### A. 条件整理の出口で駅一覧に正規化

条件ブレイン／path_c／正式フォーマット取り込みなど、`desired_area` を **書く直前** に:

1. `customerAreaPlan(desired_area, other_requests 等)` が取れたら  
   `desired_area = plan.stations.map(s => s.station).join("・")`（上限は既存の resolve-area／拡張の駅上限に合わせる。目安 40〜80。多すぎる時は分の短い順で切る＝`buildAreaPlan` と同じ）。
2. plan が null（具体の住む駅・区が既にある等）なら **書き換えない**（既存の `isConcreteArea` の守りを崩さない）。
3. 元の言い方は消さず残すなら別カラム or `other_requests`／履歴に「元エリア文」を残す（竹内さんに1つ確認可）。最低限 `condition_change` 履歴に old→new が残ること。

### B. condition_tiers（任意・段スイッチ）

- スキーマ案（既存拡張コメントと揃える）:  
  `{ tiers: [{ rank:1|2, floor_plans, floor_area_min, room_jo_min? }], retry: { minResults } }`
- **エリア駅は tiers に入れない**（拡張 `condition-tiers-ext.js` は間取り・広さだけ差し替え）。
- DDL・migrate-schema は竹内さん OK 後。スイッチ off の客は今まで通り。

### C. API

- `GET /api/property-customers?id=` が正規化後の `desired_area`（と tiers があればそれ）を返す。
- 一覧 API に tiers を載せないなら、今の拡張どおり `?id=` 1人読み直しでよい。

### D. 試験

- 実例文 `大阪駅、御堂筋線（梅田乗り換えなし）の駅（15分前後まで）` → 書き込み後の desired_area に `中津`・`本町` があり `大阪狭山市` が無い。
- 具体駅のみの客（例: `弁天町駅、森ノ宮駅…`）は広げない。
- `npx tsc --noEmit` 0。

---

## 触らない／守る

- **screening-admin のコードは触らない**
- Supabase は sumora-ai-ui（`wfwsmwxakhyxobytszoq`）だけ
- 鍵をハードコードしない
- DDL は竹内さん OK 前に当てない
- 拡張の `_stationNameMatch` 完全一致・括弧形 resolve-area は Cursor 担当済み（巻き戻さない）

---

## 完了の見方

1. 🎀 相当の客を再整理（またはバックフィル1件）→ DB の `desired_area` が駅名列挙になっている  
2. 拡張 2.8.332 再読込 → 当該客の自動入力で駅モードの intended が駅名一覧で、大阪上本町を押さない  
3. `dept_property_tool.md` または条件整理側の倉庫に1行残す  

---

## Cursor 側の現状（参照）

- 拡張: 駅名完全一致・`hasCommutePattern` に N分前後・area_plan 優先  
- サーバー読取: `LINE_HUB_PAREN_RE`・leftover 空・`customerAreaPlan` OK  
- 未完: **本指示書の書き込み正規化**（と本番 `condition_tiers` DDL）
