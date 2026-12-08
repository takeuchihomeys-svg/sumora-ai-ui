// npx tsx app/lib/__tests__/condition-map.test.ts
// 2026-12-08 作業員L 2代目: 条件→物件検索→AIX ツールの地図の正本（欄・段・葉の鍵・最初の葉・物差し・統括の1行）
import assert from "node:assert/strict";
import { CONDITION_FIELDS, CONDITION_STAGES, CONDITION_MAP_SEED_LEAVES, conditionLeafKey, parseConditionLeafKey, stageMatch, conditionLeafCounts, conditionMapLine } from "../condition-map";
import { covers } from "../metric-map";

// 欄の名前は重ならない・段は6つで順番どおり
assert.equal(new Set(CONDITION_FIELDS.map((f) => f.name)).size, CONDITION_FIELDS.length);
assert.deepEqual(CONDITION_STAGES.map((s) => s.name), ["words", "read", "summary", "search", "aix", "staff"]);
// エリアは駅と町に分ける（竹内さん 12/08: 堀江・新町は西区の町）
assert.ok(CONDITION_FIELDS.some((f) => f.name === "area_station") && CONDITION_FIELDS.some((f) => f.name === "area_town"));
assert.match(CONDITION_FIELDS.find((f) => f.name === "area_town")!.shape, /区＋町名/);

// 葉の鍵は地図の葉の形（弱い葉の台帳・covers がそのまま使える）
const k = conditionLeafKey("area_station", "search", "reins");
assert.equal(k, "condition:match/field=area_station/stage=search/site=reins");
// scripts/lib/weak-leaf-ledger の葉の鍵の形（同じ正規表現・その枝が main に入ったら isLeafKey を使う）
assert.match(k, /^[a-z_]+(?::[a-z0-9_]+)+(?:\/[a-z_]+=[^/\s]+)*$/);
assert.equal(covers(conditionLeafKey("area_station", "search"), k), true);
assert.deepEqual(parseConditionLeafKey(k), { field: "area_station", stage: "search", site: "reins" });
assert.deepEqual(parseConditionLeafKey(conditionLeafKey("commute", "read")), { field: "commute", stage: "read", site: null });
assert.equal(parseConditionLeafKey("condition:match/field=nope/stage=read"), null);
assert.equal(parseConditionLeafKey("condition:match/field=rent/stage=search/site=suumo"), null);

// 最初の葉（作業員A の報告の切れ目）: 鍵として読める・拡張の中の切れ目は Cursor
for (const s of CONDITION_MAP_SEED_LEAVES) assert.ok(parseConditionLeafKey(s.key), s.key);
assert.equal(CONDITION_MAP_SEED_LEAVES.find((s) => s.key.endsWith("site=realpro"))!.owner, "Cursor");
assert.ok(CONDITION_MAP_SEED_LEAVES.some((s) => /堀江/.test(s.why) && s.key.includes("field=area_town")));
assert.ok(CONDITION_MAP_SEED_LEAVES.some((s) => /職場/.test(s.why) && s.key === conditionLeafKey("commute", "read")));

// 段の間の一致
assert.equal(stageMatch(["京橋", "天満"], "天満、京橋"), true);
assert.equal(stageMatch("１ＤＫ", ["1dk"]), true);
assert.equal(stageMatch(["北堀江"], ["西長堀"]), false);
assert.equal(stageMatch(null, ["京橋"]), null);
assert.equal(stageMatch("", "京橋"), null);

// 物差し: 葉ごとの n と外れ（数えない観測は外す）
const c = conditionLeafCounts([
  { field: "area_town", stage: "search", match: false },
  { field: "area_town", stage: "search", match: false },
  { field: "area_town", stage: "search", match: true },
  { field: "rent", stage: "read", match: true },
  { field: "rent", stage: "read", match: null },
]);
assert.deepEqual(c[0], { key: conditionLeafKey("area_town", "search"), n: 3, misses: 2, rate: 33.3 });
assert.deepEqual(c[1], { key: conditionLeafKey("rent", "read"), n: 1, misses: 0, rate: 100 });

// 統括の1行
assert.equal(conditionMapLine([]), "");
assert.match(conditionMapLine([{ field: "area_town", stage: "search", site: "realpro" }, { field: "commute", stage: "read" }]), /^条件の地図で切れている所: エリア（町）が「拡張が検索に使った値」で（realpro）・通勤（職場）が「読んだ値」で/);
console.log("condition-map ok");
