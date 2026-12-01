// npx tsx app/lib/__tests__/brain-fresh-order.test.ts — 今回の層の並べ替え（BRAIN_FRESH_STABLE_ORDER・2026-12-01 作業員L・純関数）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { freshStableOrder, brainFreshStableOrderOn } from "../brain-fresh-order";

const A = { type: "text" as const, text: "A:プロファイル", cache_control: { type: "ephemeral" as const, ttl: "1h" as const } };
const B = { type: "text" as const, text: "B:前回の全体分析＋出力の指定", cache_control: { type: "ephemeral" as const } };
const M = { type: "text" as const, text: "材料＋会話履歴" };
// off は今と同じ（並び・区切りとも）
assert.deepEqual(freshStableOrder([A, B], [M], { on: false, isFreshLayer: true, hasA: true }), { blocks: [A, B, M], moved: false });
assert.deepEqual(freshStableOrder([A, B], [M], { on: true, isFreshLayer: false, hasA: true }).moved, false, "全体分析の層は動かさない");
// on: B を最後へ・B の区切りは外す・中身は1字も変えない
const on = freshStableOrder([A, B], [M], { on: true, isFreshLayer: true, hasA: true });
assert.deepEqual(on, { blocks: [A, M, { type: "text", text: B.text }], moved: true });
assert.equal(on.blocks.map((b) => b.text).sort().join("|"), [A, B, M].map((b) => b.text).sort().join("|"), "文字の集まりは同じ");
// A が無い時は [B] → [M, B]
assert.deepEqual(freshStableOrder([B], [M], { on: true, isFreshLayer: true, hasA: false }).blocks.map((b) => b.text), [M.text, B.text]);
// 形が違う時は動かさない
assert.equal(freshStableOrder([A], [M], { on: true, isFreshLayer: true, hasA: true }).moved, false);
assert.equal(freshStableOrder([A, B], [], { on: true, isFreshLayer: true, hasA: true }).moved, false);
// 既定 off（段階で読む）
assert.equal(brainFreshStableOrderOn({}), false);
assert.equal(brainFreshStableOrderOn({ BRAIN_FRESH_STABLE_ORDER: "on" }), true);
// 配線: off の時は今の並び（convBlocks → 材料）・on の時だけ印
const bc = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
assert.ok(bc.includes("freshStableOrder(convBlocks, rest, { on: freshOrderOn, isFreshLayer, hasA: !!freshStableA.trim() })"));
assert.ok(bc.includes("if (r.moved) materialMarks.fresh_stable_order = 1;"));
console.log("brain-fresh-order ok 11");
