// scripts/lib/__tests__/exam-switch-turns.test.ts — off のスイッチの直したい外れの型の番を探す決まり（scripts/lib/exam-switch-turns.ts）と台本の形（scripts/exam-switch-turns.ts）
//   実行: npx tsx scripts/lib/__tests__/exam-switch-turns.test.ts（全部通れば exit 0）
// 2027-01-02 作業員W2（台帳 #2253 の5歩目）。お客様の文・会話の id・時刻は作った物（本番の値は使わない）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  SWITCH_EXAM_KIND, SWITCH_TURN_ADDED_BY, SWITCH_TURN_SKIP, SWITCH_TURN_TYPES, existingIdsOf, switchTurnConflictOf, switchTurnSkipOf, switchTurnSpecOf, turnOfHit, type SwitchTurn,
} from "../exam-switch-turns";
import { groupOfConv } from "../fit-loop";
import { PICK_DEFAULT_DECISION, PICK_TYPE, specProblemOf } from "../exam-pick-turns";
import { checkProblemDecisions, type DecisionGold } from "../exam-problem-decisions";
import { targetMarkOf } from "../exam-snapshot-need";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; } catch (e) { fail++; console.error(`FAIL ${name}: ${e instanceof Error ? e.message : String(e)}`); } };
const convOfGroup = (g: "fit" | "hold"): string => {
  for (let i = 1; i < 100_000; i++) { const c = (0xa0000000 + i).toString(16).padStart(8, "0"); if (groupOfConv(c) === g) return c; }
  throw new Error("組の会話が作れない");
};
const F1 = convOfGroup("fit"), H1 = convOfGroup("hold");
const full = (c8: string) => `${c8}-0000-4000-8000-000000000001`;
const typeOf = (k: string) => { const x = SWITCH_TURN_TYPES.find((y) => y.key === k); if (!x) throw new Error(`型が無い ${k}`); return x; };
const base: SwitchTurn = { conv: F1, n: 4, at: "2026-09-01T03:00:00.000Z", scope: "in", status: "作り直せる（材料そろう）", scene: "question", act: "reply:answer", writerLabel: "sure", docsGate: false, joined: "first" };

t("分け: 種類は3つだけ・どの行にも訳がある・型の網のスイッチは brain", () => {
  for (const [sw, v] of Object.entries(SWITCH_EXAM_KIND)) {
    assert.ok(["brain", "writer", "tool"].includes(v.kind), sw);
    assert.ok(v.why.length > 3, `${sw} の訳`);
  }
  for (const ty of SWITCH_TURN_TYPES) assert.equal(SWITCH_EXAM_KIND[ty.sw]?.kind, "brain", `${ty.key} の ${ty.sw} は一手の試験で測れる部品`);
});
t("型の網: 鍵は重ならない・語か合図のどちらかを持つ・語の網は判定も持つ", () => {
  const keys = SWITCH_TURN_TYPES.map((x) => x.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const ty of SWITCH_TURN_TYPES) {
    assert.ok(!!ty.signal !== !!ty.ilike?.length, `${ty.key}: 語か合図の一方`);
    if (ty.ilike?.length) assert.equal(typeof ty.test, "function", ty.key);
    if (ty.decision) assert.match(ty.decision.kb, /^[0-9a-f]{8}$/);
  }
});
t("型の網: 作った文で当たる／当たらない（部品の判定をそのまま使う）", () => {
  const gm = typeOf("general_movein").test!;
  assert.equal(gm("最短でいつから入居できますか？"), true);
  assert.equal(gm("この部屋はいつから入居できますか？"), false, "物件を指す問いは当てない");
  const pr = typeOf("prorated_ask").test!;
  assert.equal(pr("日割りの家賃はいくらになりますか？"), true);
  const ws = typeOf("work_support").test!;
  assert.equal(ws("アリバイ会社って使えますか？"), true);
  assert.equal(ws("駅から近い部屋がいいです"), false);
  const co = typeOf("cost_other_unsent").test!;
  assert.equal(co("他にも気になっている物件があるので初期費用を教えてください"), true);
  assert.equal(co("他にも気になっている物件があるので初期費用を教えてください https://example.com/x"), false, "URL がある番は持ち込み");
  assert.equal(co("初期費用を教えてください"), false, "他の物件でない費用の問いは当てない");
});
t("番に当てる: その通の後の最初の送信・後が無ければ null", () => {
  const a = { at: "2026-09-01T01:00:00.000Z" }, b = { at: "2026-09-01T03:00:00.000Z" };
  assert.equal(turnOfHit([a, b], "2026-09-01T02:00:00.000Z"), b);
  assert.equal(turnOfHit([a, b], "2026-09-01T00:00:00.000Z"), a);
  assert.equal(turnOfHit([a, b], "2026-09-01T04:00:00.000Z"), null);
  assert.equal(turnOfHit([a, b], b.at), null, "同じ時刻は後でない");
});
t("今ある問題: その通より後〜送信まで（ちょうど送信の時刻は入る・通より前は入らない）", () => {
  const sp = [{ id: "q001", at: "2026-09-01T01:59:00.000Z" }, { id: "q002", at: "2026-09-01T02:30:00.000Z" }, { id: "q003", at: "2026-09-01T03:00:00.000Z" }, { id: "q004", at: "2026-09-01T03:10:00.000Z" }];
  assert.deepEqual(existingIdsOf(sp, Date.parse("2026-09-01T02:00:00.000Z"), Date.parse("2026-09-01T03:00:00.000Z")), ["q002", "q003"]);
  assert.deepEqual(existingIdsOf([], 0, Date.now()), []);
});
t("外す門: 順（YUMA → 申込の後 → 初回 → 書類の門 → 作り直せない → 続けて → 一手 → 取っておいた組）", () => {
  assert.equal(switchTurnSkipOf(base), null);
  assert.equal(switchTurnSkipOf({ ...base, conv: "dd34f5b0", scope: "after" }), SWITCH_TURN_SKIP.yuma);
  assert.equal(switchTurnSkipOf({ ...base, scope: "after", n: 1 }), SWITCH_TURN_SKIP.scope);
  assert.equal(switchTurnSkipOf({ ...base, n: 1 }), SWITCH_TURN_SKIP.first);
  assert.equal(switchTurnSkipOf({ ...base, docsGate: true }), SWITCH_TURN_SKIP.docs);
  assert.equal(switchTurnSkipOf({ ...base, status: "材料が無い" }), SWITCH_TURN_SKIP.status);
  assert.equal(switchTurnSkipOf({ ...base, joined: "after_ours" }), SWITCH_TURN_SKIP.joined);
  assert.equal(switchTurnSkipOf({ ...base, act: "aix:unknown" }), SWITCH_TURN_SKIP.act);
  assert.equal(switchTurnSkipOf({ ...base, conv: H1 }), SWITCH_TURN_SKIP.hold);
});
t("足す元: 正解＝竹内さんの一手・決めは網の決めが正解の1つ目と合う時だけ（違えば既定）・形の点検を通る", () => {
  const gm = typeOf("general_movein");
  const s = switchTurnSpecOf(gm, { conv: full(F1), custAt: "2026-09-01T02:00:00.000Z", act: "reply:answer", scene: "question" });
  assert.equal(s.type, PICK_TYPE);
  assert.deepEqual(s.accept, ["返信"]);
  assert.equal(s.decisions?.[0].kb, gm.decision!.kb);
  assert.equal(s.decisions?.[0].move, "返信");
  assert.ok(s.tags?.includes(`当て先:${gm.sw}`));
  assert.equal(s.addedBy, SWITCH_TURN_ADDED_BY);
  assert.equal(specProblemOf(s, "2026-09-01T03:00:00.000Z"), null);
  assert.equal(checkProblemDecisions(s as unknown as DecisionGold).ok, true);
  const s2 = switchTurnSpecOf(gm, { conv: full(F1), custAt: "2026-09-01T02:00:00.000Z", act: "aix:estimate_sheet", scene: "question" });
  assert.equal(s2.decisions?.[0].kb, PICK_DEFAULT_DECISION.kb, "決めと違う一手には既定の決め");
  assert.notEqual(s2.accept[0], "返信");
  assert.notEqual(specProblemOf(s, "2026-09-01T01:00:00.000Z"), null, "お客様の時刻が送信より後は止める");
});
t("食い違い: 網の決めと違う一手・符号にならない一手は作らない／決めの無い網は一手があれば作る", () => {
  const gm = typeOf("general_movein"), pr = typeOf("prorated_ask");
  assert.equal(switchTurnConflictOf(gm, "reply:answer"), null);
  assert.match(String(switchTurnConflictOf(gm, "aix:application_push")), /食い違う/);
  assert.match(String(switchTurnConflictOf(gm, "aix:unknown")), /符号/);
  assert.equal(switchTurnConflictOf(pr, "aix:estimate_sheet"), null);
});
t("印: 問題を結んだ型のスイッチは試験の目当ての印を持つ（無いと off/on の比べで効きを分けられない＝on-ready ①「印なし」）・brain-core は入れ物の式で拾う", () => {
  for (const sw of ["GENERAL_MOVEIN_ANSWER", "PRORATED_TARGET_WIDE", "COST_Q_OTHER_UNSENT"]) assert.ok(targetMarkOf(sw), `${sw} の印`);
  assert.equal(targetMarkOf("GENERAL_MOVEIN_ANSWER"), "general_movein_material");
  const core = readFileSync(join(__dirname, "..", "..", "..", "app", "lib", "brain-core.ts"), "utf8");
  assert.ok(core.includes("...generalMoveInMaterial(generalMoveInFrom(typedMessages, unrepliedTurn, sentProps)).marks"), "部品の印を捨てない");
});
t("台本の形: 夜だけ・LLM を呼ばない・共有に書かない（足すのは brain-exam-add）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "exam-switch-turns.ts"), "utf8");
  assert.match(src, /h >= 9 && h < 22/);
  assert.doesNotMatch(src, /openai|deepseek|anthropic|callLlm|llm-test-harness/i);
  assert.doesNotMatch(src, /--add-batch=.*writeFileSync|addBatch\(|shared-problems/);
  assert.doesNotMatch(src, /text:\s*m\.text|\.text\)\s*}/, "字を書き出さない");
  assert.match(src, /switchTurnConflictOf\(ty, r\.act\)/, "食い違う番を作らない");
});

console.log(`exam-switch-turns: PASS ${pass} / FAIL ${fail}`);
if (fail) process.exit(1);
