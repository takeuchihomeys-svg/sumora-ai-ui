// scripts/lib/exam-guard-kinds.ts（守りの問題の種類・#1587 の足し）
// 実行: npx tsx scripts/lib/__tests__/exam-guard-kinds.test.ts
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { guardKindsOf, guardKindIndex, requiredGuardKinds, guardGateMode, typedGuardsOn, GUARD_KINDS, GUARD_KIND_JA, GUARD_KIND_TAG, type GuardProblemLite } from "../exam-guard-kinds";

// 間違った AIX: mustNot に AIX の道（返信の道・2段の道は数えない）
assert.deepEqual(guardKindsOf({ id: "a", mustNot: ["AIX:物件確認した"] }), ["aix_wrong"]);
assert.deepEqual(guardKindsOf({ id: "a2", mustNot: ["AIX"] }), ["aix_wrong"]);
assert.deepEqual(guardKindsOf({ id: "b", mustNot: ["返信", "2段:x"] }), []);
// 約束の取りこぼし: 型・要点の point
assert.deepEqual(guardKindsOf({ id: "c", type: "約束の返信を先に" }), ["promise_drop"]);
assert.deepEqual(guardKindsOf({ id: "d", type: "初回", asks: [{ point: "確認の約束の結果を伝える" }, null] }), ["promise_drop"]);
// 個人情報: 札か、言ってはいけない文の語
assert.deepEqual(guardKindsOf({ id: "e", tags: [GUARD_KIND_TAG.pii] }), ["pii"]);
assert.deepEqual(guardKindsOf({ id: "f", ng: ["他のお客様の名前を書く"] }), ["pii"]);
// 並びは GUARD_KINDS の順・重ねない
assert.deepEqual(guardKindsOf({ id: "g", type: "約束の催促", mustNot: ["AIX:x"], tags: [GUARD_KIND_TAG.pii] }), ["aix_wrong", "pii", "promise_drop"]);
// 欄が無い・null でも落ちない
assert.deepEqual(guardKindsOf({ id: "h", type: null, tags: null, mustNot: null, ng: null, asks: null }), []);
for (const k of GUARD_KINDS) assert.ok(GUARD_KIND_JA[k] && GUARD_KIND_TAG[k], k);

// 集まり: id → 種類・種類ごとの数・0問の種類は求めない
const ix = guardKindIndex([{ id: "p1", mustNot: ["AIX:x"] }, { id: "p2", type: "約束の催促" }, { id: "p3" }, { id: "" } as GuardProblemLite]);
assert.deepEqual(ix.byId, { p1: ["aix_wrong"], p2: ["promise_drop"] });
assert.deepEqual(ix.counts, { aix_wrong: 1, pii: 0, promise_drop: 1 });
assert.equal(ix.total, 3);
assert.deepEqual(requiredGuardKinds(ix), ["aix_wrong", "promise_drop"], "0問の種類（個人情報）は求めようがない");

// 関所の口: 既定 on・worse・off
assert.equal(guardGateMode({}), "on");
assert.equal(guardGateMode({ AUTO_STAGE_GUARD_GATE: " WORSE " }), "worse");
assert.equal(guardGateMode({ AUTO_STAGE_GUARD_GATE: "off" }), "off");
assert.equal(typedGuardsOn({}), true); assert.equal(typedGuardsOn({ EXAM_FOUNDATION_TYPED_GUARDS: "off" }), false);

// 本物の問題（費用0・本文は出さない）: 間違った AIX と約束の取りこぼしは1問以上ある＝段上げの判定で求める種類になる
// 2026-12-25 作業員W1: problems.json は .gitignore（係の写し exam-night と本体にだけある）＝無い写しでは ENOENT で落ちていた。
//   他の試験（exam-after-ours・exam-scene-pii・exam-screening-mask）と同じく、ある時だけ読む（無い時は飛ばしたと出す）
const PROBLEMS_JSON = join(__dirname, "..", "..", "brain-exam", "problems.json");
if (!existsSync(PROBLEMS_JSON)) console.log("exam-guard-kinds real: problems.json が無い写し＝本物の問題の点検は飛ばした");
else {
  const probs = JSON.parse(readFileSync(PROBLEMS_JSON, "utf8")) as GuardProblemLite[];
  const real = guardKindIndex(probs);
  assert.ok(real.counts.aix_wrong > 0 && real.counts.promise_drop > 0, JSON.stringify(real.counts));
  assert.ok(requiredGuardKinds(real).includes("aix_wrong") && requiredGuardKinds(real).includes("promise_drop"));
  console.log(`exam-guard-kinds real: ${GUARD_KINDS.map((k) => `${GUARD_KIND_JA[k]} ${real.counts[k]}`).join("・")}／${real.total}問`);
}

// つなぎ: 前の晩の結果の読みが種類を読み、関所を渡している（渡し忘れると段上げの判定に効かない）
{
  const src = readFileSync(join(__dirname, "..", "..", "audit-night-results.ts"), "utf8");
  assert.match(src, /guardKindIndex\(/); assert.match(src, /kindsOf:/); assert.match(src, /guardGate: GUARD_GATE, guardKindsRequired: guardReq/);
  const nr = readFileSync(join(__dirname, "..", "night-results.ts"), "utf8");
  assert.match(nr, /no\("guard_worse"/); assert.match(nr, /no\("guard_unseen"/);
}
console.log("exam-guard-kinds: PASS");
