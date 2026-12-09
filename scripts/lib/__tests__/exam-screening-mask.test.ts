// npx tsx scripts/lib/__tests__/exam-screening-mask.test.ts
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { maskProblemScreening, SCREENING_MASK_PROBLEMS } from "../exam-screening-mask";
import { screeningSensitiveSignal, maskScreeningSensitive } from "../../../app/lib/screening-sensitive";

assert.equal(screeningSensitiveSignal(maskScreeningSensitive("夜のお仕事をしていて審査が不安です")), null, "伏せた後は網に当たらない");
const p = { id: "q005", context: [{ s: "customer", t: "夜の仕事なんですが大丈夫ですか" }], pc: { other_requests: "水商売" }, staffText: "夜の仕事でも大丈夫です", asks: [{ q: "夜の仕事" }] };
const m = maskProblemScreening(p, {});
assert.equal(screeningSensitiveSignal(m.context[0].t), null);
assert.equal(screeningSensitiveSignal(m.pc.other_requests), null);
assert.equal(m.staffText, p.staffText, "竹内さんの実送信は伏せない");
assert.deepEqual(m.asks, p.asks, "正解は変えない");
assert.equal(maskProblemScreening({ ...p, id: "q999" }, {}).context[0].t, p.context[0].t, "名前の無い問題はそのまま");
assert.equal(maskProblemScreening(p, { EXAM_SCREENING_MASK: "off" }).context[0].t, p.context[0].t, "off でそのまま");
// 2026-12-09 作業員D: 足した5問（手元に problems.json がある時だけ・git には載せない写し）。伏せた後は網に当たらない・正解は変わらない
{
  const ids = ["q072", "q097", "q113", "q137", "q150"];
  for (const id of ids) assert.ok(SCREENING_MASK_PROBLEMS.has(id), `${id} が表に無い`);
  assert.ok(!SCREENING_MASK_PROBLEMS.has("q116"), "q116 は伏せずに外す");
  const f = "scripts/brain-exam/problems.json";
  if (existsSync(f)) {
    const all = JSON.parse(readFileSync(f, "utf8")) as Array<Record<string, unknown> & { id: string }>;
    const SKIP = new Set(["staffText"]);
    const hits = (v: unknown, k: string | null = null): number => k && SKIP.has(k) ? 0
      : typeof v === "string" ? (screeningSensitiveSignal(v) ? 1 : 0)
      : Array.isArray(v) ? v.reduce((n: number, x) => n + hits(x), 0)
      : v && typeof v === "object" ? Object.entries(v as Record<string, unknown>).reduce((n: number, [kk, x]) => n + hits(x, kk), 0) : 0;
    for (const id of ids) {
      const p0 = all.find((x) => x.id === id);
      if (!p0) continue;
      assert.ok(hits(p0) > 0, `${id}: 伏せる前は当たる`);
      const m = maskProblemScreening(p0, {});
      assert.equal(hits(m), 0, `${id}: 伏せた後も網に当たる`);
      for (const k of ["accept", "mustNot", "asks", "why", "staffText"]) assert.deepEqual(m[k], p0[k], `${id}: ${k} を変えた`);
    }
  }
}
console.log("exam-screening-mask ok 8");
