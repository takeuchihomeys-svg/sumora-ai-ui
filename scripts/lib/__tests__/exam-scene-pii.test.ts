// scripts/lib/__tests__/exam-scene-pii.test.ts — 試験の場面に申込の書類・個人の値の通を入れない（q729・W2 12/24）
// 実行: npx tsx scripts/lib/__tests__/exam-scene-pii.test.ts
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dropApplicationMaterial, lateSceneCutReason, problemSceneMaterial, scenePiiGateOn, stripSceneMaterial } from "../exam-scene-pii";

// 作り物の本文だけ（本物の会話の文は使わない）
const FORM = "お申込みの際は下記をご記入ください\n申込者様記入欄\nお名前\nご住所";
const INCOME = "年収 350万円です";
const PLAIN = "こちらの物件の資料をお送りします";
const ASK_ID = "お申込みには本人確認書類が必要です";

// 足す通の切り（q729 の形: 古い引用の写しにこちらの申込フォームの欄）
{
  const r = dropApplicationMaterial([{ text: FORM, id: 1 }, { text: PLAIN, id: 2 }, { text: null, id: 3 }]);
  assert.deepEqual(r.kept.map((m) => m.id), [2, 3]);
  assert.equal(r.dropped, 1);
  assert.deepEqual(r.reasons, ["申込フォームの欄"]);
  assert.equal(dropApplicationMaterial([]).dropped, 0);
  assert.equal(dropApplicationMaterial([{ text: INCOME }]).reasons[0], "年収の値");
}

// 組み終えた後の切り
{
  assert.equal(lateSceneCutReason([{ text: PLAIN }, { text: "はい" }]), null);
  const why = lateSceneCutReason([{ text: FORM }, { text: PLAIN }]);
  assert.ok(why && why.includes("申込フォームの欄") && why.includes("組み終えた後"), String(why));
  assert.ok(lateSceneCutReason([{ text: PLAIN }, { text: ASK_ID }])?.includes("本人確認書類"), "書類の語も今の切りと同じに当てる（作る時の切りと同じ物差し）");
}

// 作った問題の場面の点検（位置と理由だけ）
{
  const p = { context: [{ t: FORM }, { t: PLAIN }, { t: INCOME }] };
  assert.deepEqual(problemSceneMaterial(p), [{ index: 0, reason: "申込フォームの欄" }, { index: 2, reason: "年収の値" }]);
  assert.deepEqual(problemSceneMaterial({ context: [{ t: PLAIN }] }), []);
  assert.deepEqual(problemSceneMaterial({}), []);
  assert.deepEqual(problemSceneMaterial({ context: null }), []);
}

// 門の旗（既定 on）
{
  assert.equal(scenePiiGateOn({}), true);
  assert.equal(scenePiiGateOn({ EXAM_SCENE_PII_GATE: "on" }), true);
  assert.equal(scenePiiGateOn({ EXAM_SCENE_PII_GATE: " OFF " }), false);
}

// データの直し: 外した通と引用の印（作る時と同じ決まり）
{
  // 頭の古い引用（lm=L1・img）を後ろの通が引用（q=L1）→ 外すと q も消える。別の引用（L2）は残る
  const p = {
    id: "qX",
    context: [
      { s: "staff", t: FORM, lm: "L1", img: "u1", ago: 70000 },
      { s: "staff", t: PLAIN, lm: "L2", ago: 100 },
      { s: "customer", t: "これは？", q: "L1", ago: 50 },
      { s: "customer", t: "こちらも", q: "L2", ago: 40 },
    ],
  };
  const r = stripSceneMaterial(p);
  assert.deepEqual(r.removed, [0]);
  assert.equal(r.problem.context!.length, 3);
  assert.deepEqual(r.problem.context![0], { s: "staff", t: PLAIN, lm: "L2", ago: 100 });
  assert.deepEqual(r.problem.context![1], { s: "customer", t: "これは？", ago: 50 }, "引用の先が無くなった q は外す");
  assert.deepEqual(r.problem.context![2], { s: "customer", t: "こちらも", q: "L2", ago: 40 });
  assert.equal((r.problem as { id: string }).id, "qX");
  assert.equal(p.context.length, 4, "元の問題は書き換えない");
  // 外した通が引用していた先の lm は、ほかに引用する通が無ければ外す（img も）
  const p2 = { context: [{ t: PLAIN, lm: "L9", img: "u9" }, { t: FORM, q: "L9" }, { t: "はい" }] };
  const r2 = stripSceneMaterial(p2);
  assert.deepEqual(r2.removed, [1]);
  assert.deepEqual(r2.problem.context, [{ t: PLAIN }, { t: "はい" }]);
  // 当たりが無ければそのまま（同じ物）
  const p3 = { context: [{ t: PLAIN }] };
  assert.equal(stripSceneMaterial(p3).problem, p3);
  assert.deepEqual(stripSceneMaterial(p3).removed, []);
}

// 作る所と係の門の配線（ソースの確かめ）
{
  const add = readFileSync("scripts/brain-exam-add.ts", "utf8");
  assert.ok(/dropApplicationMaterial\(/.test(add), "古い引用の写しに切りを当てる");
  assert.ok(/lateSceneCutReason\(sceneMsgs\)/.test(add), "組み終えた場面にもう一度切りを当てる");
  const ix = add.indexOf("lateSceneCutReason(sceneMsgs)"), olds = add.indexOf("if (safeOlds.length) ctx = ");
  assert.ok(olds > 0 && ix > olds, "最後の切りは古い引用を足した後");
  assert.ok(!/if \(olds\.length\) ctx = /.test(add), "切りを通らない古い引用をそのまま足す行は残さない");
  const run = readFileSync("scripts/brain-exam.ts", "utf8");
  assert.ok(/problemSceneMaterial\(/.test(run) && /scenePiiGateOn\(\)/.test(run), "係が問題を読む時の門");
  assert.ok(/!piiHit\.has\(p\.id\)/.test(run), "印の残る問題は回す問題から外す");
}

// 手元の problems.json（あれば）: 場面に印の残る問題は 0（q729 を直した後の見張り・本文は出さない）
{
  const f = "scripts/brain-exam/problems.json";
  if (existsSync(f)) {
    const ps = JSON.parse(readFileSync(f, "utf8")) as Array<{ id: string; context?: Array<{ t?: string }> }>;
    const bad = ps.filter((p) => problemSceneMaterial(p).length).map((p) => p.id);
    assert.deepEqual(bad, [], `場面に申込の書類・個人の値の印が残る問題: ${bad.join(",")}（作り直す: brain-exam-add.ts --rebuild --only=… --fresh）`);
    console.log(`  手元の問題 ${ps.length}問: 場面に印の残る問題 0`);
  }
}

console.log("exam-scene-pii: PASS");
