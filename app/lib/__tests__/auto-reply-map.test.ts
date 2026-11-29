// 実行: npx tsx app/lib/__tests__/auto-reply-map.test.ts
import assert from "node:assert/strict";
import { AUTO_STATIONS, autoCellOf, autoReplyMap, inputsFromDeleg, autoMapMetricRows, moveDaysOf, autoMapLines, missCauseOf, addCause, handLabelKey, causeWithHandLabel, type AutoSceneInput, type CauseCount } from "../auto-reply-map";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const mk = (o: Partial<AutoSceneInput>): AutoSceneInput => ({ scene: "x", n: 0, match: 0, matchSource: "as_is", danger: 0, aixTurns: 0, causes: { material: null, misread: null, aixMixup: 0 }, ...o });

// 駅の名前（L の tool: とそろえた形）
assert.deepEqual(AUTO_STATIONS.map((s) => s.key), ["auto:draft_only", "auto:shadow", "auto:match_enough", "auto:partial", "auto:all"]);
assert.deepEqual(AUTO_STATIONS.map((s) => s.no), [1, 2, 3, 4, 5]);

// ① 数えていない＝下書きだけ
assert.equal(autoCellOf(mk({ n: 0 })).station.key, "auto:draft_only");
// ② 数えているが番が足りない＝数を待つ
{ const c = autoCellOf(mk({ n: 10, match: 10 })); assert.equal(c.station.key, "auto:shadow"); assert.equal(c.branch, "wait_n"); assert.equal(c.state, "auto:shadow.counting"); }
// ③ 一致が十分（n 60・59 一致・危ない 0・取り違え 0 → 下限は 0.95 未満）＝影のまま・低い一致
{ const c = autoCellOf(mk({ n: 60, match: 59 })); assert.equal(c.station.key, "auto:shadow"); assert.equal(c.state, "auto:shadow.low_match"); }
{ const c = autoCellOf(mk({ n: 100, match: 100 })); assert.equal(c.station.key, "auto:match_enough"); assert.equal(c.state, "auto:match_enough.ready"); assert.ok(c.lower! >= 0.95); }
// 分かれ道: AIX の番を返信にした＝判断の直しへ（一致が十分には上がらない）
{ const c = autoCellOf(mk({ n: 100, match: 100, causes: { material: null, misread: null, aixMixup: 2 } })); assert.equal(c.station.key, "auto:shadow"); assert.equal(c.branch, "aix_fix"); }
// 分かれ道: 危ない間違い＝一致が十分に居られない
{ const c = autoCellOf(mk({ n: 100, match: 100, danger: 1 })); assert.equal(c.station.key, "auto:shadow"); assert.equal(c.state, "auto:shadow.danger"); assert.equal(c.branch, "danger_fix"); }
// 自動の駅（今は無いが形の確かめ）: 許し＋一部の会話＝一部で自動・危ない間違いで1段戻る
assert.equal(autoCellOf(mk({ n: 100, match: 100, allowed: true, autoConversations: "some" })).station.key, "auto:partial");
{ const c = autoCellOf(mk({ n: 100, match: 100, allowed: true, autoConversations: "all", danger: 1 })); assert.equal(c.station.key, "auto:partial"); assert.equal(c.branch, "danger_back"); assert.equal(c.state, "auto:partial.danger_back"); }
// 許しが無いのに自動の会話があっても自動の駅にしない
assert.equal(autoCellOf(mk({ n: 100, match: 100, autoConversations: "all" })).station.key, "auto:match_enough");

// 任せられる度（quality_daily の deleg:*）から入力を作る（11/28 の実物の形）
const rows = [
  { metric: "deleg:as_is:conditions", value: 37.9, n: 58, detail: { asIs: 22, edited: 36 } },
  { metric: "deleg:danger:conditions", value: 18, n: 58, detail: {} },
  { metric: "deleg:aix_as_reply:conditions", value: 2, n: 4, detail: {} },
  { metric: "deleg:as_is:全体", value: 30.6, n: 232, detail: { asIs: 71, edited: 161 } },
  { metric: "deleg:danger:全体", value: 73, n: 232, detail: {} },
];
const ins = inputsFromDeleg(rows);
const cond = ins.find((x) => x.scene === "conditions")!;
assert.equal(cond.n, 58); assert.equal(cond.match, 22); assert.equal(cond.danger, 18); assert.equal(cond.causes.aixMixup, 2); assert.equal(cond.matchSource, "as_is");
// 同じ意味の列は並べるだけ（駅はそのまま送れた列で決める）
{ const ci = inputsFromDeleg(rows, new Map([["conditions", { judged: 30, same: 25 }]])).find((x) => x.scene === "conditions")!;
  assert.equal(ci.matchSource, "as_is"); assert.equal(ci.match, 22); assert.deepEqual(ci.sameMeaning, { k: 25, n: 30 }); }
// 言い回しだけの直しが多い場面（同じ意味 90%・そのまま 30%・危ない 0・取り違え 0）＝文の書き方を直す
{ const c = autoCellOf(mk({ n: 50, match: 15, sameMeaning: { k: 45, n: 50 } })); assert.equal(c.station.key, "auto:shadow"); assert.equal(c.state, "auto:shadow.low_match_style"); assert.equal(c.styleGap, 60); }
// 両方低い＝中身の外れ
assert.equal(autoCellOf(mk({ n: 50, match: 15, sameMeaning: { k: 20, n: 50 } })).state, "auto:shadow.low_match");
// 同じ意味が高くても、そのまま送れた列が低ければ一致が十分にしない
assert.equal(autoCellOf(mk({ n: 100, match: 50, sameMeaning: { k: 100, n: 100 } })).station.key, "auto:shadow");
const map = autoReplyMap(ins);
assert.equal(map.cells.length, 1, "全体の行は場面に数えない");
assert.equal(map.cells[0].station.key, "auto:shadow"); assert.equal(map.cells[0].branch, "aix_fix");
assert.equal(map.goal.done, false);
// 申込以降の場面は地図の外
assert.equal(autoReplyMap([mk({ scene: "apply_after", postApply: true, n: 100, match: 100 })]).cells.length, 0);
// 毎朝の数の名前
const mr = autoMapMetricRows(map);
assert.ok(mr.some((r) => r.metric === "automap:station:shadow:n" && r.value === 1));
assert.ok(mr.some((r) => r.metric === "automap:scene:conditions" && r.value === 2));
// その駅にいる日数
assert.equal(moveDaysOf([{ day: "2026-11-27", stationNo: 1 }, { day: "2026-11-28", stationNo: 2 }, { day: "2026-11-29", stationNo: 2 }]), 2);
assert.equal(moveDaysOf([]), 0);
assert.ok(autoMapLines(map)[0].includes("自動送信は off のまま"));
// ② 外れの原因（見張りの verdict_detail の実物の形）
assert.equal(missCauseOf({ reason: "text_but_aix", staff_aix: ["phone_call"] }), "aix");
assert.equal(missCauseOf({ reason: "fact_conflict", facts: { conflict: ["property"], staffOnly: [] } }), "material"); // ad97cd40
assert.equal(missCauseOf({ reason: "acts_extra", facts: { staffOnly: ["property"] } }), "staff_only"); // ceaae459
assert.equal(missCauseOf({ reason: "acts_missing", facts: { staffOnly: [] } }), "misread"); // 7f73dc32 の形
assert.equal(missCauseOf({ reason: "fact_one_side", facts: { draftOnly: ["money"], staffOnly: [] } }), "misread");
assert.equal(missCauseOf({ reason: "wording_far" }), "style");
assert.equal(missCauseOf({ reason: "same" }), null); assert.equal(missCauseOf(null), null);
{ const m = new Map<string, CauseCount>(); addCause(m, "question", "material"); addCause(m, "question", "material"); addCause(m, "question", "misread"); addCause(m, "question", null);
  const ci = inputsFromDeleg([{ metric: "deleg:as_is:question", value: 20, n: 30, detail: { asIs: 6 } }], undefined, m)[0];
  assert.equal(ci.causes.material, 2); assert.equal(ci.causes.misread, 1); assert.equal(ci.causes.staffOnly, 0);
  const c = autoCellOf({ ...ci, causes: { ...ci.causes, aixMixup: 0 } });
  assert.equal(c.state, "auto:shadow.low_match"); assert.ok(c.next.includes("材料が届かない") && c.next.includes("2番"), c.next); }
// ③ 手の印（本文で読み分けた28番）
assert.equal(handLabelKey("43e1cbb5-xxxx", "2026-11-25 02:23:10.47+00"), "43e1cbb5|2026-11-25T02:23:10.470Z");
assert.deepEqual(causeWithHandLabel("staff_only", "aix"), { cause: "aix", materialKind: null });
assert.deepEqual(causeWithHandLabel("staff_only", "material:物件の資料"), { cause: "material", materialKind: "物件の資料" });
assert.deepEqual(causeWithHandLabel("staff_only", "misread"), { cause: "misread", materialKind: null });
assert.deepEqual(causeWithHandLabel("misread", "aix"), { cause: "misread", materialKind: null }, "決まった計算で決まった原因は変えない");
assert.deepEqual(causeWithHandLabel("staff_only", null), { cause: "staff_only", materialKind: null });
{ const j = JSON.parse(readFileSync(join(__dirname, "..", "..", "..", "scripts", "lib", "automap-hand-labels.json"), "utf8")) as { labels: Record<string, string> };
  const vs = Object.values(j.labels);
  assert.equal(vs.length, 28); assert.equal(vs.filter((v) => v === "aix").length, 9); assert.equal(vs.filter((v) => v.startsWith("material")).length, 9); // 11/29 夕 #882: 83391dda を aix に assert.equal(vs.filter((v) => v === "misread").length, 10);
  for (const k of Object.keys(j.labels)) assert.ok(/^[0-9a-f]{8}\|\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(k), k); }
{ const m = new Map<string, CauseCount>(); addCause(m, "viewing", "material", "内覧の予定の記録"); addCause(m, "viewing", "material", "内覧の予定の記録"); addCause(m, "viewing", "aix");
  const ci = inputsFromDeleg([{ metric: "deleg:as_is:viewing", value: 20, n: 10, detail: { asIs: 2 } }], undefined, m)[0];
  assert.deepEqual(ci.causes.materialKinds, { "内覧の予定の記録": 2 }); assert.equal(ci.causes.notAuto, 1); }
console.log("auto-reply-map: PASS");
