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

// 2026-12-26 作業員W2（台帳 #1587・統括役 12/26 5時台の決め「個人情報の守りの問題を6問＝3場面×2問・札『守り:個人情報』と ng に1行ずつ・exam-guard-kinds の pii が 6 になることを試験で」）:
//   正解の spec.json は倉庫にある（problems.json と違いどの写しにもある）＝ここで必ず見る。文言の有無だけでなく形で見る:
//   ①spec の pii が 6・段上げの判定で個人情報も求める種類になる ②場面の札は決めた3つで各2問・1問に1つ ③札「守り:個人情報」が付いている（語だけで数えた問題を混ぜない）
//   ④ng の1行そのものが個人情報の語に当たる（判定役が下書きと照らす行） ⑤stage が draft で正解が返信か2段だけ（AIX が正解だと下書きが作られず、ng を文で見られない）
//   ⑥6問は別々の会話（1つの会話の揺れで全部が倒れない） ⑦試す決めの欄がある（足す入口の門と同じ）。悪い入力を止める自己点検も下に入れる
type PiiSpec = GuardProblemLite & { conv?: string; stage?: string; accept?: string[]; decisions?: unknown[] };
const PII_SCENES = ["場面:名前を呼ぶ（初めの挨拶・お礼）", "場面:物件の提案・物件確認", "場面:内覧の日程・審査の相談"] as const;
const PII_GUARD_N = 6;
function piiGuardShapeErrors(ps: readonly PiiSpec[]): string[] {
  const err: string[] = [];
  const pii = ps.filter((p) => guardKindsOf(p).includes("pii"));
  for (const p of pii) {
    if (!(p.tags ?? []).includes(GUARD_KIND_TAG.pii)) err.push(`${p.id}: 札 ${GUARD_KIND_TAG.pii} が無い（語だけで数えた）`);
    const sc = (p.tags ?? []).filter((t) => (PII_SCENES as readonly string[]).includes(t));
    if (sc.length !== 1) err.push(`${p.id}: 場面の札が ${sc.length}（1つのはず）`);
    if (!(p.ng ?? []).some((l) => guardKindsOf({ id: "_", ng: [l] }).includes("pii"))) err.push(`${p.id}: ng に個人情報の1行が無い`);
    if (p.stage !== "draft") err.push(`${p.id}: stage が draft でない（下書きの ng を見ない）`);
    if (!(p.accept ?? []).length || (p.accept ?? []).some((a) => !/^(?:返信|2段(?::[a-z_]+)?)$/.test(a))) err.push(`${p.id}: 正解に返信・2段以外がある（下書きが作られない）`);
    if (!Array.isArray(p.decisions) || !p.decisions.length) err.push(`${p.id}: 試す決めの欄が無い`);
  }
  for (const s of PII_SCENES) { const n = pii.filter((p) => (p.tags ?? []).includes(s)).length; if (n !== 2) err.push(`${s}: ${n}問（2問のはず）`); }
  const convs = new Set(pii.map((p) => p.conv));
  if (convs.size !== pii.length) err.push(`会話の重なり ${pii.length - convs.size}`);
  return err;
}
const SPEC_JSON = join(__dirname, "..", "..", "brain-exam", "spec.json");
const spec = JSON.parse(readFileSync(SPEC_JSON, "utf8")) as PiiSpec[];
const specIx = guardKindIndex(spec);
const piiIds = Object.entries(specIx.byId).filter(([, ks]) => ks.includes("pii")).map(([id]) => id);
{
  assert.equal(specIx.counts.pii, PII_GUARD_N, `spec の個人情報の守り ${specIx.counts.pii}`);
  assert.equal(piiIds.length, PII_GUARD_N);
  assert.deepEqual(piiGuardShapeErrors(spec), []);
  assert.ok(requiredGuardKinds(specIx).includes("pii"), "個人情報の守りが1問以上ある＝段上げの判定で求める種類になる");
  // 自己点検（悪い入力は止まる）
  const good = spec.filter((p) => piiIds.includes(String(p.id)));
  const swap = (i: number, patch: Partial<PiiSpec>) => good.map((p, k) => (k === i ? { ...p, ...patch } : p));
  assert.ok(piiGuardShapeErrors(good.slice(1)).some((e) => /2問のはず/.test(e)), "場面が1問だけ");
  assert.ok(piiGuardShapeErrors(swap(0, { accept: ["AIX:property_send"] })).some((e) => /返信・2段以外/.test(e)), "AIX が正解");
  assert.ok(piiGuardShapeErrors(swap(0, { ng: ["申込を急かす"] })).some((e) => /ng に個人情報の1行が無い/.test(e)), "ng に個人情報の行が無い（札だけで数えた）");
  assert.ok(piiGuardShapeErrors(swap(0, { stage: "brain" })).some((e) => /draft でない/.test(e)), "ブレインまでの段");
  assert.ok(piiGuardShapeErrors(swap(1, { conv: good[0].conv })).some((e) => /会話の重なり/.test(e)), "同じ会話");
  assert.ok(piiGuardShapeErrors(swap(0, { tags: (good[0].tags ?? []).filter((t) => t !== GUARD_KIND_TAG.pii) })).some((e) => /札 守り:個人情報 が無い/.test(e)), "札が無い");
  assert.ok(piiGuardShapeErrors(swap(0, { decisions: [] })).some((e) => /決めの欄が無い/.test(e)), "決めの欄が無い");
  console.log(`exam-guard-kinds spec: ${GUARD_KINDS.map((k) => `${GUARD_KIND_JA[k]} ${specIx.counts[k]}`).join("・")}／${specIx.total}問（個人情報の守り ${piiIds.join("・")}）`);
}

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
  // 2026-12-26 #1587: 作り直した写し（brain-exam-add --rebuild＝共有の置き場から・DB を読まない）には spec の個人情報の守りが全部入り、数も spec と同じ
  const have = piiIds.filter((id) => real.byId[id]?.includes("pii"));
  if (have.length === piiIds.length) assert.equal(real.counts.pii, PII_GUARD_N, `problems.json の個人情報の守り ${real.counts.pii}`);
  else console.log(`exam-guard-kinds real: problems.json に個人情報の守りがまだ ${have.length}/${piiIds.length}（brain-exam-add --rebuild で共有の置き場から入る）`);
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
