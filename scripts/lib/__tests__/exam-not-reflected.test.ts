// scripts/lib/__tests__/exam-not-reflected.test.ts — 試験で良い・直ったと分かったのに本番に出ていない物の、理由ごとの次の手とスイッチごとの行（#2236・KB b034e57b）
// 実行: npx tsx scripts/lib/__tests__/exam-not-reflected.test.ts
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { REFUSAL_NEXT, EXAM_REFLECT_GAP_ITEMS, refusalNextProblems, refusalGaps, examNotReflectedRows, type NextMove } from "../exam-not-reflected";
import { AUTO_ON_CODES } from "../night-results";
import { BACKLOG_QUEUES, itemsOf, queueSnapshot } from "../backlog-queues";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const ROOT = join(__dirname, "..", "..", "..");
const exists = (p: string) => existsSync(join(ROOT, p));

t("次の手の表: 断りの理由の全部に次の手があり、自動の係は実在し、係の無い理由は係を作る台帳の行に結ばれている", () => {
  assert.deepEqual(refusalNextProblems(REFUSAL_NEXT, exists), []);
  for (const c of AUTO_ON_CODES) assert.ok(REFUSAL_NEXT[c], c);
});

t("次の手の表の点検: 理由の抜け・係の無い自動・実在しない係・番号の無い行を止める", () => {
  const bad: Record<string, NextMove> = { ...REFUSAL_NEXT };
  delete bad.no_claude;
  bad.ok = { by: "auto", who: "x", how: "y" };
  bad.not_staged = { by: "auto", who: "x", how: "y", job: "scripts/無い係.ts" };
  bad.duty = { by: "worker", who: "x", how: "y", gapItem: 0 };
  bad.pending = { by: "owner", who: "", how: "y" };
  const ps = refusalNextProblems(bad, exists);
  for (const k of ["no_claude", "ok", "not_staged", "duty", "pending"]) assert.ok(ps.some((p) => p.startsWith(k)), `${k}（${ps.join(" / ")}）`);
});

t("係がまだ無い理由: 組の積みは #2240・悪化と効き無しは #2241（01/01 の実物: 束の組だけ・守りが悪くなった・Claude で悪化0でない）", () => {
  const g = new Map(refusalGaps().map((x) => [x.code, x.gapItem]));
  for (const c of ["bundle_only", "no_deepseek", "guard_unseen", "claude_bundle_only"]) assert.equal(g.get(c as never), EXAM_REFLECT_GAP_ITEMS.autoStack, c);
  for (const c of ["worse", "guard_worse", "no_ok", "no_effect", "claude_not_ok"]) assert.equal(g.get(c as never), EXAM_REFLECT_GAP_ITEMS.findingToRow, c);
  assert.equal(g.has("no_claude"), false, "最後の確かめがまだ＝final-check-auto が朝に積む");
  assert.equal(g.has("ok"), false, "そろった＝audit-night-results --apply");
  assert.ok(EXAM_REFLECT_GAP_ITEMS.autoStack > 0 && EXAM_REFLECT_GAP_ITEMS.findingToRow > 0);
});

t("名簿の行列 exam_not_reflected の状態の組＝断りの理由の全部＋ no_row（理由が増えたら名簿も直す）", () => {
  const q = BACKLOG_QUEUES.find((x) => x.id === "exam_not_reflected")!;
  const states = new Set([...(q.openStates ?? []), ...(q.waitStates ?? [])]);
  assert.deepEqual([...states].sort(), [...AUTO_ON_CODES, "no_row"].sort());
  assert.deepEqual(q.waitStates, ["pending", "aix"], "竹内さん待ちは止まりに数えない");
  assert.equal(BACKLOG_QUEUES[0].id, "exam_not_reflected", "質への効き目が一番近い＝名簿の先頭");
});

t("スイッチごとの行: 一番新しい日の理由・本番で off 以外＝反映・台帳が dropped＝やめた・台帳の行が無い＝no_row・作った＝初めて断られた日", () => {
  const days = [
    { day: "2026-12-30", names: { guard_unseen: ["A_SW", "B_SW"] } },
    { day: "2026-12-31", names: { no_claude: ["A_SW", "B_SW", "C_SW"], aix: ["AIX_X"] } },
    { day: "2027-01-01", names: { ok: ["A_SW"], no_claude: ["B_SW"], guard_worse: ["D_SW"], bundle_only: ["E_SW"] } },
  ];
  const ledger = new Map([
    ["A_SW", { id: 1, stage: "testing", progress_at: "2027-01-01T01:00:00Z" }],
    ["B_SW", { id: 2, stage: "testing", progress_at: "2026-12-28T01:00:00Z" }],
    ["C_SW", { id: 3, stage: "dropped", progress_at: "2027-01-01T02:00:00Z" }],
    ["D_SW", { id: 4, stage: "built_off", progress_at: null }],
    ["AIX_X", { id: 5, stage: "built_off", progress_at: null }],
  ]);
  const rows = examNotReflectedRows(days, { onNow: new Set(["A_SW"]), ledger });
  const by = new Map(rows.map((r, i) => [["A_SW", "B_SW", "C_SW", "AIX_X", "D_SW", "E_SW"][i], r]));
  assert.equal(rows.length, 6);
  assert.equal(by.get("A_SW")!.state, "on");
  assert.equal(by.get("A_SW")!.created_at, "2026-12-30T00:00:00+09:00");
  assert.equal(by.get("B_SW")!.state, "no_claude");
  assert.equal(by.get("C_SW")!.state, "dropped");
  assert.equal(by.get("AIX_X")!.state, "aix");
  assert.equal(by.get("D_SW")!.state, "guard_worse");
  assert.equal(by.get("E_SW")!.state, "no_row", "台帳の行が無い＝持ち主がいない");
  // 名簿の組で数える: 反映 1（A）・やめた 1（C）・開いた 4（B・D・E と待ちの AIX）。止まり（3日）: B は 12/28 から動かない＝止まり／D・E は 01/01 に初めて断られた＝まだ／AIX は竹内さん待ち
  const q = BACKLOG_QUEUES.find((x) => x.id === "exam_not_reflected")!;
  const { items, unknownStates } = itemsOf(q, rows);
  assert.deepEqual(unknownStates, {});
  const s = queueSnapshot(q.id, "rows", items, Date.parse("2027-01-01T11:00:00Z"), q.stalledDays);
  assert.equal(s.open, 4);
  assert.equal(s.stalled, 1, "B だけ");
  assert.equal(s.reflected, 0, "A の反映は今日（昨日までの7日に入れない）");
});

console.log(`ok ${ok}`);
