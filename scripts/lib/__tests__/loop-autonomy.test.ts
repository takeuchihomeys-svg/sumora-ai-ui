// scripts/lib/__tests__/loop-autonomy.test.ts — 自律の輪のつなぎ目の名簿と判定（台帳 #2236・KB b034e57b・ea6e70ef）
// 実行: npx tsx scripts/lib/__tests__/loop-autonomy.test.ts
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LOOP_JUNCTIONS, judgeJunction, loopAutonomyVerdict, loopRegistryProblems, type JunctionRow, type LoopJunction } from "../loop-autonomy";

let n = 0;
const t = (name: string, fn: () => void) => { try { fn(); n++; } catch (e) { console.error(`NG ${name}`); throw e; } };
const ROOT = join(__dirname, "..", "..", "..");
const NOW = Date.parse("2027-01-02T00:00:00Z"); // JST 01/02 09:00

t("名簿: 穴が無い（係のファイルは実在・人の手には行か問い・自動には証拠か行）", () => {
  assert.deepEqual(loopRegistryProblems(LOOP_JUNCTIONS, (p) => existsSync(join(ROOT, p))), []);
});
t("名簿: 証拠の物差しの名前が係のファイルのどれかに書かれている（名前の取り違えを止める）", () => {
  for (const j of LOOP_JUNCTIONS.filter((x) => x.evidence)) {
    const hit = j.jobs.some((p) => readFileSync(join(ROOT, p), "utf8").includes(j.evidence!.metric));
    assert.ok(hit, `${j.id}: ${j.evidence!.metric}`);
  }
});
t("名簿: 輪の順（根を分ける→行→直す→試験→一部→上げる→戻す→測る→閉じる）", () => {
  assert.deepEqual(LOOP_JUNCTIONS.map((j) => j.id), ["find_root", "intake", "fix", "exam_stack", "stage_first", "stage_up", "rollback", "measure", "close"]);
});
t("名簿の穴を止める: 人の手なのに行も問いも無い・自動なのに証拠も行も無い・門の欄の片方・無いファイル・id の重なり", () => {
  const bad: LoopJunction[] = [
    { id: "a", label: "A", by: "manual", jobs: [], evidence: null, ownerDecision: null, gapItem: null, ask: null, now: "x" },
    { id: "b", label: "B", by: "auto", jobs: ["x.ts"], evidence: null, ownerDecision: null, gapItem: null, ask: null, now: "x" },
    { id: "c", label: "C", by: "auto", jobs: ["x.ts"], evidence: { metric: "m", maxAgeDays: 2, field: "mode" }, ownerDecision: null, gapItem: null, ask: null, now: "x" },
    { id: "c", label: "D", by: "auto", jobs: ["missing.ts"], evidence: { metric: "m", maxAgeDays: 2 }, ownerDecision: null, gapItem: null, ask: null, now: "x" },
  ];
  const p = loopRegistryProblems(bad, (f) => f === "x.ts");
  assert.ok(p.some((s) => s.startsWith("a: 人の手なのに")));
  assert.ok(p.some((s) => s.startsWith("b: 自動なのに")));
  assert.ok(p.some((s) => s.startsWith("c: 門の欄")));
  assert.ok(p.some((s) => s.includes("missing.ts")));
  assert.ok(p.some((s) => s === "c: id の重なり"));
});

const rb = LOOP_JUNCTIONS.find((j) => j.id === "rollback")!;
t("実物: 見張りが dry のまま（12/24〜01/01）＝門が閉じている・竹内さんの決め ea6e70ef が届いていない", () => {
  const r = judgeJunction(rb, { day: "2027-01-01", detail: { mode: "dry" } }, NOW);
  assert.equal(r.state, "gate_closed");
  assert.match(r.why, /ea6e70ef/);
});
t("見張りが on で昨夜の行＝自動", () => assert.equal(judgeJunction(rb, { day: "2027-01-01", detail: { mode: "on" } }, NOW).state, "auto_ok"));
t("証拠が3日前＝止まっている・一度も無い＝止まっている", () => {
  assert.equal(judgeJunction(rb, { day: "2026-12-30", detail: { mode: "on" } }, NOW).state, "stale");
  assert.equal(judgeJunction(rb, undefined, NOW).state, "stale");
});
t("人の手で竹内さんの決め待ち＝赤に数えない・作業員の手は数に入れない", () => {
  const up: LoopJunction = { id: "u", label: "上げる", by: "manual", jobs: [], evidence: null, ownerDecision: null, gapItem: 1, ask: "上げてよいか", now: "x" };
  assert.equal(judgeJunction(up, undefined, NOW).state, "waiting_owner");
  const fix = LOOP_JUNCTIONS.find((j) => j.id === "fix")!;
  assert.equal(judgeJunction(fix, undefined, NOW).state, "worker");
});

// 2027-01-02 作業員W2（竹内さんの決め a172936d）: 段上げは自動の形。dry の朝は門が閉じている（決めが届いていない）・on の朝は自動・行が無い＝止まっている
t("段上げ（a172936d）: dry の朝＝門が閉じている・on の朝＝自動・行が無い＝止まっている", () => {
  const up = LOOP_JUNCTIONS.find((j) => j.id === "stage_up")!;
  assert.equal(up.by, "auto");
  assert.equal(up.ownerDecision, "a172936d");
  assert.equal(up.ask, null);
  const d = judgeJunction(up, { day: "2027-01-02", detail: { mode: "dry" } }, NOW);
  assert.equal(d.state, "gate_closed");
  assert.match(d.why, /auto_stage_up の mode=dry・要る on・竹内さんの決め a172936d が届いていない/);
  assert.equal(judgeJunction(up, { day: "2027-01-02", detail: { mode: "on" } }, NOW).state, "auto_ok");
  assert.equal(judgeJunction(up, undefined, NOW).state, "stale");
});
t("全体: 全部の証拠が今夜の行で on・人の手が決め待ちだけ＝緑（自律の数は作業員の手を除く）", () => {
  const js: LoopJunction[] = [
    { ...rb },
    { id: "w", label: "直す", by: "worker", jobs: [], evidence: null, ownerDecision: null, gapItem: null, ask: null, now: "x" },
    { id: "u", label: "上げる", by: "manual", jobs: [], evidence: null, ownerDecision: null, gapItem: 1, ask: "上げてよいか", now: "x" },
  ];
  const v = loopAutonomyVerdict(js, new Map<string, JunctionRow>([["watch:rollout", { day: "2027-01-01", detail: { mode: "on" } }]]), NOW);
  assert.equal(v.state, "ok");
  assert.equal(v.autoN, 1);
  assert.equal(v.countN, 2);
  assert.match(v.why, /竹内さんの決め待ち: 上げる/);
});
t("全体: 本番の名簿で dry の晩＝赤・門が閉じた物が先頭", () => {
  const latest = new Map<string, JunctionRow>([
    ["watch:rollout", { day: "2027-01-01", detail: { mode: "dry" } }],
    ["auto_stage_refusals", { day: "2027-01-01" }],
    ["auto_final_check_queue", { day: "2027-01-01" }],
    ["forecast:checked", { day: "2027-01-01" }],
    ["miss_layer:coverage", { day: "2027-01-01" }],
  ]);
  const v = loopAutonomyVerdict(LOOP_JUNCTIONS, latest, NOW);
  assert.equal(v.state, "bad");
  assert.ok(v.why.indexOf("本番で悪化したら1段戻す") < v.why.indexOf("見つけた物を台帳の行と持ち主に"), v.why);
  assert.equal(v.autoN, 2); // 根を分ける・一部に出す
  assert.equal(v.countN, 8);
});

console.log(`loop-autonomy ok ${n}`);
