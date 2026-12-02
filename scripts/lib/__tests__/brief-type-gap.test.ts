// 2026-12-01 作業員D: 型が決まらない番の手がかりの組（数・問題の数・竹内さんの一手の割れ・型の埋めの印）
// 実行: npx tsx scripts/lib/__tests__/brief-type-gap.test.ts
import assert from "node:assert/strict";
import { cueGroupsOf } from "../../audit-brief-type-gap";

const R = (id: string, cues: string[], takeuchi: string, brain: string | null) => ({ id, cues, scene: "other", takeuchi, brain });
const gs = cueGroupsOf([R("q1", ["pendingPromise"], "AIX:property_send", "返信"), R("q2", ["pendingPromise"], "AIX:property_recommendation", "AIX:property_send"), R("q2", ["pendingPromise"], "返信", null), R("q3", ["topic:viewing"], "返信", "返信"), R("q4", [], "返信", "返信")]);
const p = gs.find((g) => g.cues === "pendingPromise")!;
assert.deepEqual([p.n, p.probs, p.top, p.share, p.brainAgree], [3, 2, "AIX:物件", 0.67, 1]);
assert.equal(gs.find((g) => g.cues === "topic:viewing")!.fallback, "T7_viewing");
assert.ok(gs.some((g) => g.cues === "（手がかりなし）" && g.fallback === null));
console.log("brief-type-gap: ok");
