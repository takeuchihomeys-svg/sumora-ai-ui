// scripts/lib/__tests__/llm-test-harness-unreadable.test.ts — #2123: 試験の入口の回の数えが DB を読めない時に「この回 0行」と出ない
// 2026-12-30 統括役（作業員W2 が #1721 で見つけた・12/30 04:45 の DB の切れで llm_usage_logs に 111行ある回を 0行と出した）
// 実行: npx tsx scripts/lib/__tests__/llm-test-harness-unreadable.test.ts（倉庫の根から・LLM も DB も使わない・作り物の読み手だけ）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readOnceMore, usageHeadOf } from "../llm-test-harness";

let ok = 0;
const t = async (name: string, fn: () => void | Promise<void>) => { await fn(); ok++; void name; };
type R = { data: number[] | null; error: { message?: string } | null };
const reader = (answers: Array<R | "throw">) => { let i = 0; const f = () => { const a = answers[Math.min(i, answers.length - 1)]; i++; return a === "throw" ? Promise.reject(new Error("TypeError: fetch failed")) : Promise.resolve(a); }; return { f, calls: () => i }; };

void (async () => {
  await t("1回目で読めたら読み直さない・error は null", async () => {
    const r = reader([{ data: [1, 2], error: null }]);
    const got = await readOnceMore(r.f, 0);
    assert.deepEqual(got, { data: [1, 2], error: null }); assert.equal(r.calls(), 1);
  });
  await t("1回目が error → 1回だけ読み直して読めた（12/30 04:45 のような一瞬の切れ）", async () => {
    const r = reader([{ data: null, error: { message: "TypeError: fetch failed" } }, { data: [7], error: null }]);
    const got = await readOnceMore(r.f, 0);
    assert.deepEqual(got, { data: [7], error: null }); assert.equal(r.calls(), 2);
  });
  await t("2回とも読めない → error に訳（data は null）・3回目は読まない", async () => {
    const r = reader([{ data: null, error: { message: "fetch failed" } }]);
    const got = await readOnceMore(r.f, 0);
    assert.equal(got.data, null); assert.equal(got.error, "fetch failed"); assert.equal(r.calls(), 2);
  });
  await t("投げた時も error として返す（終わりの点検で落ちない）・message の無い error は「読めない」", async () => {
    const a = await readOnceMore(reader(["throw"]).f, 0);
    assert.equal(a.data, null); assert.match(a.error ?? "", /fetch failed/);
    const b = await readOnceMore(reader([{ data: null, error: {} }]).f, 0);
    assert.equal(b.error, "読めない");
  });
  await t("頭の行: 読める時は今までと同じ「N行」・読めない時は 0行と出さず「読めない」・読み手の区切り（=== llm_usage_logs（route=…・この回）:）は同じ", () => {
    assert.equal(usageHeadOf("script:brain-exam-x", { rows: 137 }), "=== llm_usage_logs（route=script:brain-exam-x・この回）: 137行 ===");
    assert.equal(usageHeadOf("script:brain-exam-x", { rows: 0, unreadable: null }), "=== llm_usage_logs（route=script:brain-exam-x・この回）: 0行 ===");
    const bad = usageHeadOf("script:brain-exam-x", { rows: 0, unreadable: "TypeError: fetch failed" });
    assert.ok(bad.startsWith("=== llm_usage_logs（route=script:brain-exam-x・この回）: ") && bad.endsWith(" ==="), bad);
    assert.ok(bad.includes("読めない（TypeError: fetch failed）") && !/: 0行/.test(bad), bad);
    assert.ok(usageHeadOf("r", { rows: 0, unreadable: "x".repeat(300) }).length < 200, "訳は 120字で切る");
  });
  await t("つなぎ（字で確かめる）: 回の数えは readOnceMore を通り unreadable を返す・終わりの頭は usageHeadOf・読めない子は静かに数えない・deepseek-all は確かめられないと出す・終わりの番号は変えない", () => {
    const src = readFileSync(join(__dirname, "..", "llm-test-harness.ts"), "utf8");
    const body = src.slice(src.indexOf("const usageOf = async"), src.indexOf("const summary = async"));
    assert.ok(/const \{ data, error: unreadable \} = await readOnceMore\(\(\) => sb\(\)\.from\("llm_usage_logs"\)/.test(body), "回の数えが readOnceMore を通らない");
    assert.ok(!/const \{ data \} = await sb\(\)\.from\("llm_usage_logs"\)/.test(body), "回の数えに error を見ない読みが残っている");
    assert.ok(/, unreadable \};/.test(body), "回の数えが unreadable を返さない");
    assert.ok(/console\.log\(`\\n\$\{usageHeadOf\(routeLabel, s\)\}`\)/.test(src) && !/この回）: \$\{s\.rows\}行 ===/.test(src), "終わりの頭が usageHeadOf を通らない");
    const kid = src.indexOf("if (u.unreadable) {"), quiet = src.indexOf("if (!u.rows) { quiet++; continue; }");
    assert.ok(kid > 0 && quiet > kid, "読めない子を静か（quiet）に数える前に分けていない");
    const ds = src.indexOf('if (run === "deepseek-all") {');
    const warn = src.indexOf("if (s.unreadable) console.error(`\\n⚠ deepseek-all の漏れの点検ができない");
    assert.ok(ds > 0 && warn > ds && warn - ds < 400, "deepseek-all の点検で読めない時に確かめられないと出していない");
    assert.ok(!/if \(s\.unreadable\)[^\n]*process\.exitCode/.test(src), "読めない時に終わりの番号を変えない（済んだ試験を壊れたにしない）");
  });
  console.log(`llm-test-harness-unreadable ok ${ok}`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
