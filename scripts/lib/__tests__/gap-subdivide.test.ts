// 実行: npx tsx scripts/lib/__tests__/gap-subdivide.test.ts（穴の細分化の案・作業員A・11/30）
import assert from "node:assert/strict";
import { scoreAxes, subdivideGap, dutyDraftOf, examBundleOf, handoffDraftOf, type GapTurn } from "../gap-subdivide";
import { gapKeyOf, type Gap } from "../gap-types";

const T = (act: string, ours: string, cust: string, id: string): GapTurn => ({ conv: id, act, examId: id, axes: { ours, cust } });
// こちらの前の通の種類で分けると一手が決まる（確認の約束→物件確認した・物件を送った→返信）・お客様の通では決まらない
const turns: GapTurn[] = [
  ...["a1", "a2", "a3", "a4", "a5", "a6"].map((id) => T("AIX:property_check_result", "確認の約束", id.endsWith("1") || id.endsWith("2") ? "お礼・了承" : "費用", id)),
  ...["b1", "b2", "b3", "b4", "b5"].map((id) => T("返信", "物件を送った", id.endsWith("1") || id.endsWith("2") ? "お礼・了承" : "費用", id)),
  T("返信", "確認の約束", "費用", "c1"),
];
const sc = scoreAxes(turns);
assert.equal(sc[0].axis, "ours"); assert.ok(sc[0].gain > 0.3, JSON.stringify(sc[0]));
assert.ok(sc.find((s) => s.axis === "cust")!.gain < sc[0].gain);
// 小さい組は「その他」にまとめる
assert.ok(scoreAxes([...turns, T("AIX:x", "初回の挨拶", "条件", "d1")])[0].groups.some((g) => g.value === "その他"));

const g0 = { source: "route_misread" as const, foundation: "route.now", scene: null, station: "分:brought_property", cause: "misread" as const, what: "駅と竹内さんの一手が合わない", count: 6, convs: [], examIds: [], firstSeen: "2026-11-30", lastSeen: "2026-11-30" };
const g: Gap = { ...g0, key: gapKeyOf(g0) };
const p = subdivideGap(g, turns, { duty: { have: "済", use: "欠け", reflect: "未確認" } });
assert.deepEqual(p.leaf.missingStages, ["使う", "反映"]);
assert.equal(p.axis?.axis, "ours");
assert.deepEqual(p.decidedGroups.map((x) => [x.value, x.top]), [["確認の約束", "AIX:property_check_result"], ["物件を送った", "返信"]]);
assert.equal(p.needsOwner, false); assert.equal(p.question, null);
assert.equal(p.names.switch, "BROUGHT_PROPERTY_SPLIT_OURS"); assert.equal(p.names.mark, "branch_brought_property_split");
assert.equal(p.measure.closeBy, "count_down");
// 決まらない穴は竹内さんの決めが要る（質問の下書き）
const mixed: GapTurn[] = ["x1", "x2", "x3", "x4", "x5", "x6"].map((id, i) => T(i % 2 ? "返信" : "AIX:estimate_sheet", "その他", "費用", id));
const q = subdivideGap({ ...g, station: "estimate" }, mixed);
assert.equal(q.needsOwner, true); assert.ok(q.question!.startsWith("【竹内さんへの確認・駅 estimate】"), q.question!);
// 統括・ブレインにつなぐ下書き
assert.ok(dutyDraftOf(p, "作業員A").ownRow.includes('key: "branch_brought_property_split"'));
const b = examBundleOf(p, turns, ["a1", "g1", "g2"]);
assert.deepEqual(b.guard, ["g1", "g2"]); assert.ok(b.eff.includes("a1"));
const h = handoffDraftOf(p, "作業員A", b);
assert.ok(h.includes("分ける軸: こちらの前の通の種類（v4）") && h.includes("竹内さんの決め: 要らない"), h);
// 番が少ない穴は質問を出さず数を集める
const few = subdivideGap({ ...g, station: "分:negotiation" }, mixed.slice(0, 3));
assert.equal(few.needsData, true); assert.equal(few.needsOwner, false); assert.equal(few.question, null);
assert.ok(handoffDraftOf(few, "作業員A", { eff: [], guard: [] }).includes("まだ聞かない"));
console.log("gap-subdivide: PASS");
