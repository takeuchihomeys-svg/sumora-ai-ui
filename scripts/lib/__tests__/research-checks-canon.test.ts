// scripts/lib/__tests__/research-checks-canon.test.ts — 研究の型の点検表の正本（#1648・2026-12-24 作業員W2）
//   構造を見る: 6つ・番号の順・数を作る作業の行が点検ごとに1つ・行の名に数が無い・線と今・数の元がまだ無い点検は赤で台帳の行に結ぶ・
//   ⑥ は原則1 の事実を読み W1 の行があれば出さない・数の元が出来た時に線をまたぐと赤と緑が変わる・壊した正本を自己点検が止める。
//   実行: npx tsx scripts/lib/__tests__/research-checks-canon.test.ts
import assert from "node:assert/strict";
import { RESEARCH_CHECKS, researchFlowRows, researchFlowId, researchFactOf, researchCanonProblems, type ResearchCheck } from "../research-checks-canon";
import { principleVerdict, type PrincipleFact } from "../exam-thinking-canon";
import { nightZeroCostSteps } from "../exam-night-jobs";
import type { FlowFacts } from "../improve-flow-bottlenecks";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const NOW = Date.parse("2026-12-24T22:00:00Z");
const night = new Set(nightZeroCostSteps("x.json", { env: {} }).map((s) => s.args[0]));

t("正本の自己点検は今の正本で空（6つ・番号の順・鍵と台帳の行が重ならない・名に数字が無い・今と KB・書き手）", () => {
  assert.deepEqual(researchCanonProblems(RESEARCH_CHECKS, night), []);
  assert.deepEqual(RESEARCH_CHECKS.map((c) => c.ledgerItem), [1588, 1647, 1645, 1646, 1651, 1650], "統括役の割り当て（①#1588 ②#1647 ③#1645 ④#1646 ⑤#1651 ⑥#1650）");
});

t("流れの点検の行: 6行・id と名の形・must に線・next に数を作る作業の台帳の行・赤の時に結ぶ行・⑥ だけ sameAs", () => {
  const rows = researchFlowRows();
  assert.equal(rows.length, 6);
  assert.deepEqual(rows.map((r) => r.id), RESEARCH_CHECKS.map((c) => `research_${c.no}_${c.key}`));
  rows.forEach((r, i) => {
    const c = RESEARCH_CHECKS[i];
    assert.ok(r.label.startsWith(`研究の型 ${"①②③④⑤⑥"[i]} `), r.label);
    assert.ok(!/\d/.test(r.label), `名に数字（台帳の題が変わる）: ${r.label}`);
    assert.ok(r.must.includes("線（"), r.must);
    assert.ok(r.next.includes(`台帳 #${c.ledgerItem}`), r.next);
    assert.equal(r.ledgerItem, c.ledgerItem);
    assert.ok(r.kb?.includes("eeccf8e4"));
  });
  assert.deepEqual(rows.filter((r) => r.deferTo).map((r) => [r.id, r.deferTo]), [["research_6_forecast_checked", "forecast_judgeable"]]);
  assert.ok(rows[0].must.includes("≦5%"), rows[0].must);
});

const fakeFacts = (o: Partial<FlowFacts>): FlowFacts => ({ nowMs: NOW, ...o } as FlowFacts);
t("数の元がまだ無い点検は、事実がそろっても赤（見られていない）・止まった扱い", () => {
  for (const r of researchFlowRows().filter((_, i) => RESEARCH_CHECKS[i].sources.some((s) => s.kind === "none"))) {
    const j = r.judge(fakeFacts({ research: {} }));
    assert.equal(j.state, "bad"); assert.equal(j.stopped, true); assert.ok(j.why.includes("点検の元がまだ無い"), j.why);
    assert.ok(/｜線 [≧≦]/.test(j.why) && j.why.includes("12/24 の今 "), `線と今の数を添える: ${j.why}`);
  }
  assert.equal(RESEARCH_CHECKS.filter((c) => c.sources.some((s) => s.kind === "none")).length, 5, "12/24 は ①〜⑤ が数を作る作業の待ち");
});

t("⑥ は試験の考え方の原則1 の事実を読む（集めていない＝？・読めない＝？・線をまたぐと赤と緑が変わる）", () => {
  const six = RESEARCH_CHECKS[5];
  const fact = (value: number): PrincipleFact => ({ value, n: 210, sources: [{}] });
  assert.equal(researchFactOf(six, { examThinking: undefined, research: undefined }), undefined);
  assert.equal(researchFactOf(six, { examThinking: null, research: undefined }), null);
  assert.equal(researchFactOf(six, { examThinking: { purpose_production: fact(0.3) }, research: { forecast_checked: fact(0.01) } })?.value, 0.3, "research の側は読まない");
  const row = researchFlowRows()[5];
  assert.equal(row.judge(fakeFacts({ examThinking: { purpose_production: fact(0.3) } })).state, "ok");
  assert.equal(row.judge(fakeFacts({ examThinking: { purpose_production: fact(0.08) } })).state, "bad");
  assert.equal(row.judge(fakeFacts({})).state, "unknown");
});

t("数の元が出来た時（db に変えた写し）: ① 揺れは線（5点）を越えると赤・内は緑・② 当たりは線（80%）を下回ると赤", () => {
  const asDb = (c: ResearchCheck): ResearchCheck => ({ ...c, sources: [{ kind: "db", table: "quality_daily（写し）" }] });
  const w = asDb(RESEARCH_CHECKS[0]), j = asDb(RESEARCH_CHECKS[1]);
  const f = (v: number): PrincipleFact => ({ value: v, n: 96, sources: [{}] });
  assert.equal(principleVerdict(w, f(0.04), NOW).state, "ok");
  assert.equal(principleVerdict(w, f(0.06), NOW).state, "bad");
  assert.equal(principleVerdict(j, f(0.85), NOW).state, "ok");
  assert.equal(principleVerdict(j, f(0.7), NOW).state, "bad");
  assert.equal(researchFactOf(w, { examThinking: undefined, research: { exam_wobble: f(0.04) } })?.value, 0.04);
});

t("壊した正本を止める（5つ・番号の順・鍵／台帳の行の重なり・名に数字・割合の線・KB の形・持ち主・書き手・鮮度・sameAs・factFrom）", () => {
  const base = RESEARCH_CHECKS.map((c) => ({ ...c }));
  const has = (xs: ResearchCheck[], word: string) => researchCanonProblems(xs, night).some((p) => p.includes(word));
  assert.ok(has(base.slice(0, 5), "6つ"));
  assert.ok(has([base[1], base[0], ...base.slice(2)], "番号の順"));
  assert.ok(has(base.map((c, i) => (i === 1 ? { ...c, key: base[0].key } : c)), "鍵が重なる"));
  assert.ok(has(base.map((c, i) => (i === 1 ? { ...c, ledgerItem: base[0].ledgerItem } : c)), "台帳の行が重なる"));
  assert.ok(has(base.map((c, i) => (i === 2 ? { ...c, title: "上がりの差 5点" } : c)), "数字"));
  assert.ok(has(base.map((c, i) => (i === 3 ? { ...c, check: { ...c.check, line: 8 } } : c)), "0〜1"));
  assert.ok(has(base.map((c, i) => (i === 4 ? { ...c, check: { ...c.check, now: { ...c.check.now, kb: ["eeccf8e"] } } } : c)), "KB"));
  assert.ok(has(base.map((c, i) => (i === 0 ? { ...c, owner: " " } : c)), "持ち主"));
  assert.ok(has(base.map((c, i) => (i === 0 ? { ...c, ledgerItem: 0 } : c)), "ledgerItem"));
  assert.ok(has(base.map((c, i) => (i === 0 ? { ...c, sources: [{ kind: "file" as const, name: "x.json", writer: "scripts/no-such.ts", staleHours: 36 }] } : c)), "晩の費用0の仕事に無い"));
  assert.ok(has(base.map((c, i) => (i === 0 ? { ...c, sources: [{ kind: "night" as const, writer: "scripts/audit-rule-vs-brain.ts", staleHours: 0 }] } : c)), "鮮度"));
  assert.ok(has(base.map((c, i) => (i === 5 ? { ...c, sameAs: researchFlowId(c) } : c)), "sameAs"));
  assert.ok(has(base.map((c, i) => (i === 5 ? { ...c, sameAs: undefined } : c)), "sameAs も要る"), "別の正本の事実を読む点検に sameAs が無い");
});

console.log(`research-checks-canon ok ${ok}`);
