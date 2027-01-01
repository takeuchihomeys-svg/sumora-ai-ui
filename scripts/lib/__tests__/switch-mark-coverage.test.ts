// npx tsx scripts/lib/__tests__/switch-mark-coverage.test.ts
// 2026-11-27 作業員L（統括役の決め③）: 新しく既定 off の部品を作る時は、材料に入った番に material_marks の印を付け、SWITCH_TARGET_MARK（scripts/lib/exam-snapshot-need.ts）にも足す。
//   今ある印の無いスイッチ（switch-mark-allowlist.json）は警告だけ・一覧に無い新しいスイッチはこのテストで止める（一覧に足して逃がさない）
// 2027-01-02 作業員W2（#2253 の4歩目・統括役の決め 問1＝ア）: 段で読む既定 off（app/lib/switch-stage.ts の STAGED_SWITCHES）も点検に入れた。
//   今ある段で読む印なしは2枚目の許し（switch-mark-allowlist-staged.json・名→理由）で警告だけ・新しく段で読むスイッチを足したら印が要る
//   本物の点検（audit-switch-marks の main）とこの試験は同じ関数（markCheckSwitchesNow・loadAllAllowlists）を読む
import assert from "node:assert/strict";
import { join } from "node:path";
import { offSwitchesInCode, offSwitchesInDir, markCoverage, stagedOffNames, markCheckSwitches, stagedAllowReason, unregisteredMarksOf } from "../switch-mark-coverage";
import { readdirSync, readFileSync } from "node:fs";
import { SWITCH_TARGET_MARK, targetMarkOf } from "../exam-snapshot-need";
import { coveredSwitches, loadAllowlist, loadStagedAllowlist, loadAllAllowlists, markCheckSwitchesNow } from "../../audit-switch-marks";
import { STAGED_SWITCHES } from "../../../app/lib/switch-stage";

// 拾う形
assert.deepEqual(offSwitchesInCode('const a = (env.FOO_BAR ?? "").trim().toLowerCase() === "on"; const b = process.env.BAZ_QUX === "on"; const c = (env.KEEP_ON ?? "").trim().toLowerCase() !== "off";'), ["BAZ_QUX", "FOO_BAR"], "既定 off の形だけ（!== off は既定 on）");
assert.deepEqual(markCoverage(["A_X", "B_X", "C_X"], new Set(["A_X"]), new Set(["B_X"])), { covered: ["A_X"], allowed: ["B_X"], fresh: ["C_X"] });
// 段で読む既定 off の拾い方（既定が off の物だけ・重なりは1つ）
const fakeStaged = [{ name: "S_OFF_A", defaultStage: { kind: "off" } }, { name: "S_ALL_B", defaultStage: { kind: "all" } }, { name: "S_OFF_A", defaultStage: { kind: "off" } }, { name: "S_OFF_C", defaultStage: { kind: "off" } }];
assert.deepEqual(stagedOffNames(fakeStaged), ["S_OFF_A", "S_OFF_C"], "既定 on（all）の段は点検に入れない");
assert.deepEqual(markCheckSwitches(["E_X", "S_OFF_A"], ["S_OFF_A", "S_OFF_C"]), ["E_X", "S_OFF_A", "S_OFF_C"], "env で読む形 ∪ 段で読む既定 off");
assert.match(stagedAllowReason({ inAppOutsideStage: false }), /段で読む既定 off・印なし.*app の段の名簿の外に読む所が無い/);
assert.match(stagedAllowReason({ loadTimeOnly: true, inAppOutsideStage: true }), /読み込み時の定数/);
// 悪い形を止める自己点検: 段で読むスイッチを足したのに印も許しも無い → fresh に出る（段で読む物を点検の外に逃がさない）
{
  const sOff = stagedOffNames([...fakeStaged, { name: "NEW_STAGED_NO_MARK", defaultStage: { kind: "off" } }]);
  const c = markCoverage(markCheckSwitches(["E_X"], sOff), new Set(["E_X", "S_OFF_A"]), new Set(["S_OFF_C"]));
  assert.deepEqual(c.fresh, ["NEW_STAGED_NO_MARK"], "段で読む新しいスイッチに印も許しも無いのに止まらない");
}

// 本物の点検
const off = offSwitchesInDir(join(__dirname, "..", "..", "..", "app", "lib"));
assert.ok(off.length > 100, "既定 off のスイッチ（env で読む形）を読めている");
const sOffReal = stagedOffNames(STAGED_SWITCHES);
const all = markCheckSwitchesNow();
const envSet = new Set(off);
const stagedOnly = all.filter((n) => !envSet.has(n));
// 点検が env で読む形だけに戻っていない（01/02 の時点で段で読むだけの既定 off は 489）
assert.ok(stagedOnly.length > 100, `段で読むだけの既定 off が点検に入っていない（${stagedOnly.length}）`);
assert.ok(sOffReal.every((n) => all.includes(n)), "段で読む既定 off が全部点検に入っている");
const cov = markCoverage(all, coveredSwitches(), loadAllAllowlists());
if (cov.allowed.length) console.log(`  ⚠ 印の無い既定 off のスイッチ（今ある物・警告だけ）${cov.allowed.length}（env で読む形 ${off.length}・段で読む既定 off ${sOffReal.length}・合わせて ${all.length}）`);
assert.deepEqual(cov.fresh, [], `新しい既定 off のスイッチに材料の印が無い: ${cov.fresh.join(",")}（材料に入った番に material_marks の印を付け、scripts/lib/exam-snapshot-need.ts の SWITCH_TARGET_MARK に足す・許しの一覧には足さない）`);
// 2枚目の許しの一覧の自己点検: 理由がある・段で読む既定 off の名前・数は書いた時の数より増えない（足して逃がさない）
{
  const j = loadStagedAllowlist();
  const first = loadAllowlist();
  const raw = require("../switch-mark-allowlist-staged.json") as { n: number };
  assert.ok(j.size > 0, "2枚目の許しの一覧を読めている");
  assert.ok(j.size <= raw.n, `2枚目の許しの一覧が書いた時の数 ${raw.n} より増えた（${j.size}）: 新しいスイッチは一覧に足さず印を付ける`);
  for (const [name, why] of j) {
    assert.ok(/^段で読む既定 off・印なし/.test(why), `2枚目の許しの ${name} に理由（段で読む既定 off・印なし…）が無い`);
    assert.ok(!first.has(name), `${name} が1枚目と2枚目の両方にある`);
  }
  const stale = [...j.keys()].filter((n) => !sOffReal.includes(n));
  if (stale.length) console.log(`  ⚠ 2枚目の許しの一覧に、もう段で読む既定 off でない名前 ${stale.length}（${stale.slice(0, 5).join(",")}）: 一覧から外してよい`);
  const coveredNow = [...j.keys()].filter((n) => coveredSwitches().has(n));
  if (coveredNow.length) console.log(`  ⚠ 2枚目の許しの一覧に、もう印のある名前 ${coveredNow.length}（${coveredNow.slice(0, 5).join(",")}）: 一覧から外してよい`);
}
// 2027-01-02 作業員W2（#2253 の5歩目）: 部品が印を書いているのに許し（印なし）に入ったスイッチを止める（4歩目に 9本をこの形で許しに入れた）
{
  const fake = [{ name: "p.ts", text: 'const on = () => stagedOnGlobal("P_SW", env); export function f(markSink) { if (on()) markSink.p_mark = 1; }' }];
  assert.deepEqual(unregisteredMarksOf(fake, new Set(["P_SW"]), new Set(), () => false), [{ file: "p.ts", marks: ["p_mark"], switches: ["P_SW"] }], "印を書く部品のスイッチが許しにあるのに止まらない");
  assert.deepEqual(unregisteredMarksOf(fake, new Set(["P_SW"]), new Set(["p_mark"]), () => false), [], "表にある印は止めない");
  assert.deepEqual(unregisteredMarksOf(fake, new Set(), new Set(), () => false), [], "許しに無いスイッチは止めない");
  const libDir = join(__dirname, "..", "..", "..", "app", "lib");
  const files = readdirSync(libDir).filter((x) => x.endsWith(".ts") && x !== "brain-core.ts").map((x) => ({ name: x, text: readFileSync(join(libDir, x), "utf8") }));
  const bad = unregisteredMarksOf(files, loadAllAllowlists(), new Set(Object.values(SWITCH_TARGET_MARK)), (sw) => !!targetMarkOf(sw));
  assert.deepEqual(bad, [], `部品が印を書いているのに許し（印なし）にあるスイッチ: ${bad.map((b) => `${b.file}（${b.marks.join(",")}）→${b.switches.join(",")}`).join("／")}（SWITCH_TARGET_MARK に足して許しから外す）`);
}
console.log("switch-mark-coverage ok 12");
