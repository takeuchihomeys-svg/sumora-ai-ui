// 2026-12-01 作業員D: 新しい仕組みの候補の貯め口（4つの元・決め済みを二度出さない・1行の形・朝の上位3）
// 実行: npx tsx scripts/lib/__tests__/mechanism-candidates.test.ts
import assert from "node:assert/strict";
import { candidatesOf, openCandidates, mechLine, mechMorningLine, mechKeyOf, stateOf, decisionsOf, decisionLine, waitingOwner, seenUpdate } from "../mechanism-candidates";
import { readFileSync } from "node:fs";
import { join } from "node:path";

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
assert.equal(stateOf(decided[mechKeyOf("輪の表", cs[1].what)]), "作らない"); // 前の形（採らない）を読み替える
// 12/02: 扱いの4つ・表の手の行・竹内さん待ち・毎晩の出直し・朝は未定と待ちだけ
const d2 = decisionsOf([{ from: "手で", what: "env の枠", state: "竹内さん待ち", note: "了承待ち", at: "", by: "統括役" }, { from: "横展開", what: cs[0].what, state: "作った", where: "brain-core", switchName: "X_LINE", at: "", by: "A" }], {});
const open2 = openCandidates(cs, d2);
assert.ok(!open2.some((c) => c.key === cs[0].key)); // 作った物は朝に出さない
assert.deepEqual(waitingOwner(d2, cs), ["env の枠（了承待ち）"]);
assert.equal(decisionLine("x", d2[mechKeyOf("横展開", cs[0].what)]), "作った（brain-core・X_LINE）｜x");
assert.equal(decisionLine("y", undefined), "未定｜y");
const s1 = seenUpdate({}, open2, "2026-12-02"); assert.equal(s1.fresh, open2.length);
assert.equal(seenUpdate(s1.seen, open2, "2026-12-03").fresh, 0); // 次の晩は出直しでない
const ml = mechMorningLine(open2, 1, waitingOwner(d2, cs), 1);
assert.ok(ml.includes("未定 ") && ml.includes("竹内さん待ち 1: env の枠") && !ml.includes("作った（"));
// repo の表は扱いが4つのどれか・作ったには where・作らないには reason
const seed = JSON.parse(readFileSync(join(__dirname, "..", "mechanism-decisions.json"), "utf8")).items as Array<Record<string, string>>;
for (const it of seed) { assert.ok(["作った", "作らない", "竹内さん待ち", "未定"].includes(it.state), it.what); if (it.state === "作った") assert.ok(it.where, it.what); if (it.state === "作らない") assert.ok(it.reason, it.what); }
console.log("mechanism-candidates: ok");
