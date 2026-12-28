// 2026-12-01 作業員D: 確認事項のページの md（番号・推奨・○× で答えられる形・答え済みは下へ・個人の情報を出さない）
// 実行: npx tsx scripts/lib/__tests__/owner-questions-page.test.ts
import assert from "node:assert/strict";
import { mergeForPage, ownerQuestionsPageMd, optionText, lettered } from "../owner-questions-page";

const table = [
  { id: "11111111-aaaa", topic: "A", question: "古い・優先2", status: "open", priority: 2, created_at: "2026-11-01T00:00:00Z", dedupe_key: "k1", recommended: "はい", options: ["○（推奨でよい）", "×（推奨と違う・ひとこと）"] },
  { id: "22222222-aaaa", topic: "B", question: "新しい・優先1 電話 090-1234-5678", status: "open", priority: 1, created_at: "2026-11-20T00:00:00Z", dedupe_key: "k2", options: ["A: する", "B: しない"] },
  { id: "33333333-aaaa", topic: "C", question: "答え済み", status: "answered", answer: "○", answered_at: "2026-11-30T00:00:00Z", dedupe_key: "k3" },
  { id: "44444444-aaaa", topic: "D", question: "古い答え", status: "answered", answer: "×", answered_at: "2026-10-01T00:00:00Z" },
  { id: "55555555-aaaa", topic: "E", question: "廃止", status: "obsolete" },
];
const pending = [{ topic: "F", question: "晩の新しい問い", dedupe_key: "k9" }, { topic: "G", question: "表と同じ", dedupe_key: "k1" }];
const rows = mergeForPage(table, pending);
assert.equal(rows.length, 5); // 廃止を外し・表と同じ晩の行を外す
const md = ownerQuestionsPageMd(rows, { today: "2026-12-01", answeredDays: 14 });
const pos = (s: string) => md.indexOf(s);
assert.ok(pos("### 1. 【B】") >= 0 && pos("### 2. 【A】") > pos("### 1. 【B】"), md); // 優先の高い順
assert.ok(md.includes("### 3. 🆕 【F】晩の新しい問い"));
assert.ok(md.includes("- 選択肢: A: する／B: しない"));
assert.ok(!md.includes("- 選択肢: ○")); // ○×だけの時は選択肢に並べない
assert.ok(md.includes("- 推奨: はい") && md.includes("（推奨なし＝選んでください）"));
assert.ok(md.includes("- 答え: ＿＿（記号かひとこと）") && md.includes("- 答え: ＿＿（ひとこと）"));
assert.ok(!md.includes("090-1234-5678") && md.includes("（電話）"));
assert.ok(pos("## 答え済み") > pos("### 3."));
assert.ok(md.includes("4. 【C】答え済み → **○**（2026-11-30）"));
assert.ok(!md.includes("古い答え") && !md.includes("廃止") && !md.includes("表と同じ"));
assert.ok(md.includes("番号の控え: 22222222"));
// 2026-12-28 統括役（#2005）: {label, description} の選択肢を「[object Object]」にしない・記号の無い選択肢に A・B… を付ける
{
  const md2 = ownerQuestionsPageMd(mergeForPage([
    { id: "66666666-aaaa", topic: "H", question: "形の問い", status: "open", priority: 1, created_at: "2026-12-28T00:00:00Z", dedupe_key: "k6", recommended: "分ける", options: [{ label: "分ける（おすすめ）", description: "内覧まだ→内覧へ" }, { label: "誘わない" }, "その他"] },
    { id: "77777777-aaaa", topic: "I", question: "丸数字の問い", status: "open", priority: 2, created_at: "2026-12-28T00:00:00Z", dedupe_key: "k7", options: ["① 今のまま", "② 変える"] },
  ], []), { today: "2026-12-28", answeredDays: 14 });
  assert.ok(!md2.includes("[object Object]"), md2);
  assert.ok(md2.includes("- 選択肢: A: 分ける（おすすめ）（内覧まだ→内覧へ）／B: 誘わない／C: その他"), md2);
  assert.ok(md2.includes("- 選択肢: ① 今のまま／② 変える"), md2); // 記号がある時は触らない
  assert.equal(optionText({ description: "説明だけ" }), "説明だけ");
  assert.equal(optionText(null), "");
  assert.equal(optionText(3), "3");
  assert.deepEqual(lettered(["A: する", "しない"]), ["A: する", "しない"]); // どれか1つに記号があれば触らない
  assert.deepEqual(lettered(["する", "しない"]), ["A: する", "B: しない"]);
}
console.log("owner-questions-page: ok");
