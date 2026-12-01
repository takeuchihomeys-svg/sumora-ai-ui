// 2026-12-01 作業員D: 効いた直しの型を広げる案（型の当て方・使用済みの駅×軸・効きの見込み・穴・朝の1行）
// 実行: npx tsx scripts/lib/__tests__/fix-pattern-spread.test.ts
import assert from "node:assert/strict";
import { axisOfText, layerOfText, patternOfClosed, usedStationAxes, spreadCandidates, spreadGaps, spreadMorningLine, SEED_PATTERNS } from "../fix-pattern-spread";
import type { GapTurn } from "../gap-subdivide";

assert.equal(axisOfText("BRANCH_SPLIT_LINE 分かれ道×前の通の種類"), "ours");
assert.equal(axisOfText("PROPOSING_SPLIT_DEEP"), "deep");
assert.equal(axisOfText("ほか"), null);
assert.equal(layerOfText("CONDUCTOR_DEAL_FLOW_LINE", false), "統括の入口");
assert.equal(layerOfText("SUBSTATE_FACT_LINE", true), "ブレインの材料");
const p = patternOfClosed({ itemId: 752, metric: "m", before: [50, 56], after: [80, 84], switchName: "BRANCH_SPLIT_LINE", title: "分:持ち込み × 前の通の種類" },
  [{ key: "branch_split", name: "分かれ道×前の通の種類（BRANCH_SPLIT_LINE）", mark: "branch_split" }], [{ id: "route.path", partKeys: ["branch_split"] }]);
assert.deepEqual([p.axis, p.foundation, p.layer, p.delivery, p.gain?.before, p.gain?.after], ["ours", "route.path", "ブレインの材料", "事実の1行", 53, 82]);
const used = usedStationAxes(["PROPOSING_SPLIT_DEEP", "OTHER_LINE"]);
assert.ok(used.has("proposing|deep") && used.has("分:brought_property|ours"));
// 駅 A は前の通で一手が分かれる・駅 B は分かれない・使用済みの駅は外す
const T = (ours: string, act: string): GapTurn => ({ act, axes: { ours } } as unknown as GapTurn);
const A = [...Array(5)].map(() => T("約束", "返信")).concat([...Array(5)].map(() => T("物件", "AIX:viewing_invite")));
const B = [...Array(10)].map((_, i) => T("約束", i % 2 ? "返信" : "AIX:x"));
const by = new Map<string, GapTurn[]>([["hearing", A], ["estimate", B], ["分:brought_property", A]]);
const cs = spreadCandidates(SEED_PATTERNS, by, used, { minN: 8 });
assert.deepEqual(cs.map((c) => c.station), ["hearing"]);
assert.equal(cs[0].split, 1);
const g = spreadGaps(cs, "2026-12-01");
assert.equal(g[0].station, "hearing"); assert.equal(g[0].cause, "unknown");
assert.ok(spreadMorningLine(SEED_PATTERNS, cs).includes("hearingに「こちらの前の通の種類（v4）」"));
console.log("fix-pattern-spread: ok");
