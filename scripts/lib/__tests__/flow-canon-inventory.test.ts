// scripts/lib/__tests__/flow-canon-inventory.test.ts — 流れの正本の棚卸し（台帳 #2066）
//   実行: npx tsx scripts/lib/__tests__/flow-canon-inventory.test.ts
import assert from "node:assert/strict";
import { flowCanonInventoryOf, familyOfFile, untestedOf, formatFlowCanonMd, type LedgerSwitchRow } from "../flow-canon-inventory";
import { DUAL_CANONS, dualCanonProblems, formatDualCanonMd, type DualCanon } from "../flow-canon-inventory"; // 12/30 統括役（#2066 の線「正本が2つの物 0」）
import { LINKAGE_MAP, STAGES } from "../../../app/lib/linkage-map";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; void name; };
const stages = [{ id: "read", label: "② ブレインの読み" }, { id: "writer", label: "⑤ 書き手" }];
const mapRows = [
  { id: "read.route_map", stage: "read", switches: ["APPLY_ROUTE_MAP"], readerSwitches: [] },
  { id: "read.tree", stage: "read", switches: ["TREE_LINE"], readerSwitches: ["BRAIN_TREE_READ"] },
  { id: "writer.tsunagi", stage: "writer", switches: [], readerSwitches: ["TSUNAGI_ONE_PLACE"] },
];
const L = (id: number, sw: string, stage = "built_off", hasExam = false): LedgerSwitchRow => ({ id, stage, owner: "統括役", switch_name: sw, hasExam });

t("段ごとの行と見張りの状態（見張りが無ければ全部 測れない）", () => {
  const inv = flowCanonInventoryOf({ stages, mapRows, watch: [{ id: "read.route_map", status: "connected" }, { id: "read.tree", status: "parent_off" }], ledger: [], codeFiles: new Map() });
  assert.deepEqual(inv.stages[0].byStatus, { connected: 1, parent_off: 1 });
  assert.equal(inv.stages[1].rows, 1); assert.deepEqual(inv.stages[1].byStatus, { unknown: 1 }, "見張りに無い行は測れない");
  const none = flowCanonInventoryOf({ stages, mapRows, watch: null, ledger: [], codeFiles: new Map() });
  assert.deepEqual(none.stages[0].byStatus, { unknown: 2 });
});
t("台帳のスイッチ: 作る側も読む側の親も正本に載っている物＝載っている（段に数える）・他は載っていない", () => {
  const inv = flowCanonInventoryOf({ stages, mapRows, watch: null, ledger: [L(1, "APPLY_ROUTE_MAP", "testing", true), L(2, "BRAIN_TREE_READ"), L(3, "TSUNAGI_ONE_PLACE"), L(4, "NEAR_MAP_KEY"), L(5, "NOWHERE_X", "todo")], codeFiles: new Map([["NEAR_MAP_KEY", ["app/lib/near-map-key.ts", "app/lib/brain-core.ts"]]]) });
  assert.equal(inv.ledger.placed, 3); assert.equal(inv.ledger.unplaced, 2);
  assert.deepEqual(inv.placedByStage, { read: 2, writer: 1 });
  assert.equal(inv.ledger.unplacedUntested, 2, "built_off と todo で結果なし＝試験がまだ");
  assert.equal(inv.ledger.noCode, 1); assert.deepEqual(inv.noCodeNames, ["NOWHERE_X"]);
  assert.deepEqual(new Set(inv.unplacedFamilies.map((f) => f.family)), new Set(["near", "（コードに名前が無い）"]), "読む部品のファイルで束ねる（brain-core より前の物）・コードに無い名前は別の束");
  assert.ok(inv.unplacedFamilies.some((f) => f.family === "near" && f.ids[0] === 4), JSON.stringify(inv.unplacedFamilies));
});
t("束は多い順・同じ束に例は8つまで・名前は4つまで", () => {
  const ledger = Array.from({ length: 10 }, (_, i) => L(100 + i, `ROUTE_X${i}`));
  const codeFiles = new Map<string, readonly string[]>(ledger.map((r): [string, readonly string[]] => [r.switch_name, ["app/lib/route-next-stone.ts"]]));
  const inv = flowCanonInventoryOf({ stages, mapRows, watch: null, ledger: [...ledger, L(1, "ONE_Y")], codeFiles: new Map<string, readonly string[]>([...codeFiles, ["ONE_Y", ["app/lib/final-check.ts"]]]) });
  assert.equal(inv.unplacedFamilies[0].family, "route"); assert.equal(inv.unplacedFamilies[0].n, 10);
  assert.equal(inv.unplacedFamilies[0].ids.length, 8); assert.equal(inv.unplacedFamilies[0].names.length, 4);
  assert.equal(inv.unplacedFamilies[1].family, "final");
});
t("ファイルの束ね名・試験がまだの決め", () => {
  assert.equal(familyOfFile("app/lib/route-next-stone.ts"), "route");
  assert.equal(familyOfFile("app/api/generate-reply/route.ts"), "api:generate-reply");
  assert.equal(familyOfFile("app\\lib\\brain-core.ts"), "brain-core");
  assert.equal(familyOfFile(""), "?");
  assert.ok(untestedOf(L(1, "A")) && untestedOf(L(1, "A", "todo")) && !untestedOf(L(1, "A", "built_off", true)) && !untestedOf(L(1, "A", "testing")));
});
t("人が読む形: 段の順の表・数・束の表", () => {
  const inv = flowCanonInventoryOf({ stages, mapRows, watch: null, ledger: [L(4, "NEAR_MAP_KEY")], codeFiles: new Map([["NEAR_MAP_KEY", ["app/lib/near-map-key.ts"]]]) });
  const md = formatFlowCanonMd(inv, { at: "12/29 14:00", watchNote: "見張り: x" });
  assert.ok(md.indexOf("② ブレインの読み") < md.indexOf("⑤ 書き手"), "段の順");
  assert.ok(md.includes("載っていない 1") && md.includes("| near | 1 | 1 | #4 | NEAR_MAP_KEY |"), md);
});
t("本物の正本（linkage-map）の行はどれも段に属す（段の無い行は棚卸しから落ちる＝試験が止める）", () => {
  const ids = new Set(STAGES.map((s) => s.id as string));
  const bad = LINKAGE_MAP.filter((r) => !ids.has(r.stage));
  assert.deepEqual(bad.map((r) => r.id), []);
  const inv = flowCanonInventoryOf({ stages: STAGES, mapRows: LINKAGE_MAP, watch: null, ledger: [], codeFiles: new Map() });
  assert.equal(inv.stages.reduce((a, s) => a + s.rows, 0), LINKAGE_MAP.length);
});
t("off の理由の棚卸しがあれば not_tested で数える（束の試験で結果の欄が埋まっても試験がまだ）・forgot は別に数える", () => {
  const withReason = (id: number, reason: string | null, hasExam = true): LedgerSwitchRow => ({ ...L(id, `R${id}`, "built_off", hasExam), reason });
  assert.ok(untestedOf(withReason(1, "not_tested", true)), "結果の欄があっても not_tested");
  assert.ok(!untestedOf(withReason(2, "forgot", false)), "forgot は試験がまだでない");
  assert.ok(!untestedOf(withReason(3, null, false)), "棚卸しに無い行（null）は試験がまだに数えない");
  const inv = flowCanonInventoryOf({ stages, mapRows, watch: null, ledger: [withReason(1, "not_tested"), withReason(2, "forgot"), withReason(3, "material")], codeFiles: new Map() });
  assert.equal(inv.ledger.unplacedUntested, 1); assert.equal(inv.ledger.unplacedForgot, 1); assert.equal(inv.ledger.reasonSource, "off-inventory");
  assert.equal(flowCanonInventoryOf({ stages, mapRows, watch: null, ledger: [L(9, "X")], codeFiles: new Map() }).ledger.reasonSource, "exam_result");
});
// 2026-12-30 統括役（#2066 の【線】「正本が2つの物 0」）: 見つけた人が1行ずつ足す帳面・棚卸しが「まだ2つ」の数を出す
t("正本が2つの物の帳面: 本物の帳面に問題が無い・網 v1 と v2 はまだ2つ・人が読む形（まだ2つが先）・悪い行を止める", () => {
  assert.deepEqual(dualCanonProblems(DUAL_CANONS), []);
  assert.ok(DUAL_CANONS.some((x) => x.id === "substate_net" && x.state === "open" && x.ledger === 2108), "12/30 の網 v1 と v2 はまだ2つ（W2 #2108 の数えの後に直す）");
  assert.ok(DUAL_CANONS.some((x) => x.id === "gate_tests" && x.state === "one"), "関所の名簿は 12/30 に1つにした（GATE_TESTS が正本・yml は写し）");
  const md = formatDualCanonMd(DUAL_CANONS);
  const open = DUAL_CANONS.filter((x) => x.state === "open").length;
  assert.ok(md.startsWith(`## ⑤ 正本が2つの物（帳面 DUAL_CANONS・#2066 の線）: まだ2つ ${open}・1つにした ${DUAL_CANONS.length - open}`), md.split("\n")[0]);
  assert.ok(md.indexOf("🔴 まだ2つ") < md.indexOf("✅ 1つにした"), "まだ2つの物が先");
  assert.ok(formatDualCanonMd([]).includes("（帳面が空）"));
  const bad: DualCanon[] = [
    { id: "Bad-Id", what: "", a: "x", b: "x", ledger: 0, state: "one" },
    { id: "dup", what: "w", a: "a", b: "b", ledger: 1, state: "open" },
    { id: "dup", what: "w", a: "a", b: "c", ledger: 1, state: "open" },
  ];
  const p = dualCanonProblems(bad);
  for (const s of ["Bad-Id: 名前の形でない", "Bad-Id: 何か・2つの場所が空", "Bad-Id: 2つの場所が同じ", "Bad-Id: 台帳の行が無い", "Bad-Id: 1つにしたのに", "dup: 重なり"]) assert.ok(p.some((x) => x.startsWith(s)), `${s} を止めない: ${p.join(" / ")}`);
  assert.equal(p.filter((x) => x.startsWith("dup:")).length, 1, "良い行は止めない（重なりの1つだけ）");
});
console.log(`flow-canon-inventory ok ${n}`);
