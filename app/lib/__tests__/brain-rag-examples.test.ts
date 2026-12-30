// npx tsx app/lib/__tests__/brain-rag-examples.test.ts — 全体分析の層のお手本を同じ段階の RAG で（BRAIN_RAG_EXAMPLES・#888・2026-12-01 作業員L・純関数）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pickRagExamples, brainRagExamplesOn, markRagExamplesInto } from "../brain-rag-state-filter";

// 既定 off（段階で読む）
assert.equal(brainRagExamplesOn({}), false);
assert.equal(brainRagExamplesOn({ BRAIN_RAG_EXAMPLES: "on" }), true);
// 手打ちの返信だけ・今の会話は除く・空の文は除く
const rows = [
  { id: "a", sent_reply: "かしこまりました。駐車場代は別途でございます。", similarity: 0.6 },
  { id: "b", sent_reply: "【物件確認した】…", similarity: 0.9 },
  { id: "c", sent_reply: "", similarity: 0.95 },
  { id: "d", sent_reply: "同じ会話の文", similarity: 0.99 },
  { id: "e", sent_reply: "印の読めない行", similarity: 0.7 },
];
const conv = [
  { id: "a", conversation_id: "c1", entry_source: "line_reply" },
  { id: "b", conversation_id: "c2", entry_source: "aix_action" },
  { id: "c", conversation_id: "c3", entry_source: "line_reply" },
  { id: "d", conversation_id: "now", entry_source: "line_reply" },
];
assert.deepEqual(pickRagExamples(rows, conv, "now", { EXAMPLE_WRITER_BOOST: "off" }).map((r) => r.id), ["a"], "AIX の文・空・同じ会話・印の読めない行は入れない");
// 書き手の寄せ（竹内さん +0.12）で並ぶ・similarity が無い行があれば元の順
const r2 = [{ id: "x", sent_reply: "了解です", similarity: 0.5 }, { id: "y", sent_reply: "承知致しました。", similarity: 0.55 }];
const c2 = [{ id: "x", conversation_id: "c", entry_source: "line_reply" }, { id: "y", conversation_id: "c", entry_source: "line_reply" }];
assert.equal(pickRagExamples(r2, c2, null, {}).length, 2);
assert.deepEqual(pickRagExamples([{ id: "x", sent_reply: "a", similarity: null }, { id: "y", sent_reply: "b", similarity: 0.9 }], c2, null, {}).map((r) => r.id), ["x", "y"], "近さが無い行があれば並べ替えない");
// 配線: 全体分析の層だけ・取れない番と off は今の並び・印は materialMarks を作った後
const bc = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
assert.ok(bc.includes("if (!isFreshLayer && convStatus && brainRagExamplesOn()) {"));
assert.ok(bc.includes(": [...stateMatched, ...stateOthers].slice(0, 3);"), "取れない番・off は今の並び");
assert.ok(bc.includes('st === "__rag_example" ? "似た場面" : "申込到達"'), "off の時の見出しは今と同じ");
// 2026-12-30 統括役（#1770 (2)）: 印は契約の手本の塊が空でない番だけ（場面の材料が塊を落とした番は付けない）＝条件は brain-rag-state-filter の markRagExamplesInto（brain-core の大きな関数の分かれ道を増やさない）
{ const at = bc.indexOf("markRagExamplesInto(materialMarks, ragExamplesMark, contractExamplesPhaseText);"); assert.ok(at > 0 && bc.indexOf("const materialMarks: Record<string, number> = {};") < at, "印は materialMarks の後・塊が空でない番だけ"); }
{
  const mk = (n: number, block: string) => { const m: Record<string, number> = {}; markRagExamplesInto(m, n, block); return m; };
  assert.deepEqual(mk(2, "\n【成約した会話の実際の返信例】\n- x"), { rag_examples: 2 }, "塊が入った番は数を印に");
  assert.deepEqual(mk(2, ""), {}, "場面の材料が塊を落とした番は付けない（鍵も作らない＝digest.mtk に出ない）");
  assert.deepEqual(mk(0, "x"), {}, "差し替えなかった番は付けない");
}
console.log("brain-rag-examples ok 10");
