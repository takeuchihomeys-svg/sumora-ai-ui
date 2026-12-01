// 2026-12-01 作業員D: 新しい仕組みの候補の貯め口（4つの元・決め済みを二度出さない・1行の形・朝の上位3）
// 実行: npx tsx scripts/lib/__tests__/mechanism-candidates.test.ts
import assert from "node:assert/strict";
import { candidatesOf, openCandidates, mechLine, mechMorningLine, mechKeyOf } from "../mechanism-candidates";

const cs = candidatesOf({
  spread: { patterns: [{ id: "seed:x", layer: "ブレインの材料" }], candidates: [{ pattern: "seed:x", axis: "ours", station: "hearing", n: 11, base: 0.55, split: 0.82, gain: 0.27 }] },
  loop: { cells: [{ domain: "費用", stage: "link", state: "無い", scripts: [] }, { domain: "返信", stage: "find", state: "自動", scripts: ["a"] }] },
  intake: { unplaced: { items: [{ name: "駅 X の葉", n: 9, top: "返信", share: 0.8, needsOwner: true }] } },
  scoutMd: "# 外の調べ\n- 返信の前に事実の照らしを足す｜層: 書き手｜効き: 一致 +5pt｜費用: $1/日｜決め: 要る\n本文の行は拾わない",
  axisJa: { ours: "こちらの前の通の種類（v4）" },
});
assert.deepEqual(cs.map((c) => c.from), ["横展開", "輪の表", "新しい土台・地図", "外の調べ"]);
const scout = cs.find((c) => c.from === "外の調べ")!;
assert.equal(scout.what, "返信の前に事実の照らしを足す"); assert.equal(scout.needsOwner, true); assert.equal(scout.cost, "$1/日"); assert.equal(scout.layer, "書き手");
assert.ok(mechLine(cs[0]).includes("見込み: 試験の写しの一致 55→82%（11問）") && mechLine(cs[0]).includes("竹内さんの決め: 要らない"));
const decided = { [mechKeyOf("輪の表", cs[1].what)]: { decision: "採らない" as const, reason: "x", at: "", by: "統括役" } };
const open = openCandidates([...cs, cs[0]], decided);
assert.equal(open.length, 3); // 決め済みと重なりを外す
assert.equal(open[0].from, "横展開"); // 点の高い順
assert.ok(mechMorningLine(open, 1).startsWith("- 新しい仕組みの候補（貯め 3・決め済み 1）: 1) hearing"));
console.log("mechanism-candidates: ok");
