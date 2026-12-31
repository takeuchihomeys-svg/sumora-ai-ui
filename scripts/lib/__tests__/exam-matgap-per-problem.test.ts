// 2026-12-27 統括役（W1 の見つけ・q474 の録音を分けた時）: 結果の行の matGap（材料の差の見分けの印）と markNearRan の keyedMiss を、
//   全体の欠けの数（skipKeyed の合計）の前後の差でなく、その問題の数（skipKeyedByProblem）の前後の差で数える。
//   brain-exam は問題を並べて流す（EXAM_CONCURRENCY 既定4）ので、全体の差には同じ時に流れた別の問題の欠けが混ざり、
//   12/27 の off 6本では印のある39問のうち18問が本当は欠けていなかった（悪化を「材料の差」へ逃がす・exam-conductor-core の materialDiffOf）。
// 実行: npx tsx scripts/lib/__tests__/exam-matgap-per-problem.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { keyedMissOf, type SnapshotStats } from "../exam-frozen-input";

let n = 0;
const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };

// ① 純関数
t("その問題の数を読む", keyedMissOf({ skipKeyedByProblem: { q1: 3, q2: 5 } }, "q1") === 3);
t("その問題の行が無い＝0", keyedMissOf({ skipKeyedByProblem: { q2: 5 } }, "q1") === 0);
t("数えが無い・null＝0", keyedMissOf(null, "q1") === 0 && keyedMissOf(undefined, "q1") === 0 && keyedMissOf({}, "q1") === 0);
t("読めない数・負の数＝0", keyedMissOf({ skipKeyedByProblem: { q1: Number.NaN, q2: -2 } } as Pick<SnapshotStats, "skipKeyedByProblem">, "q1") === 0 && keyedMissOf({ skipKeyedByProblem: { q2: -2 } }, "q2") === 0);

// ② 並べて流した時: q1 の回の間に q2 だけが2回欠けた
{
  const st: SnapshotStats = { hit: 0, miss: 0, skip: 0, skipKeyed: { near: 1 }, skipKeyedByProblem: { q9: 1 } };
  const globalBefore = Object.values(st.skipKeyed ?? {}).reduce((a, b) => a + b, 0);
  const before = keyedMissOf(st, "q1");
  st.skipKeyed!.near += 2; st.skipKeyedByProblem!.q2 = 2; // 別のレーンの q2 の欠け
  const globalGap = Object.values(st.skipKeyed ?? {}).reduce((a, b) => a + b, 0) - globalBefore;
  t("前の数え方（全体の差）は q2 の欠けを q1 に数えてしまう＝直す前の形が誤る事を確かめる", globalGap === 2);
  t("問題ごとの差なら q1 は欠けていない", keyedMissOf(st, "q1") - before === 0);
  st.skipKeyedByProblem!.q1 = 1; // q1 自身の欠け
  t("q1 自身の欠けは数える", keyedMissOf(st, "q1") - before === 1);
}

// ③ brain-exam.ts の3か所が問題ごとの数を使う（全体の合計の差で印を付けない）
const OLD_GLOBAL = /(matGap\s*=|keyedMiss:|const keyedBefore\s*=)\s*Object\.values\(dbSnap\??\.skipKeyed\b/;
const violations = (src: string) => src.split(/\r?\n/).filter((l) => OLD_GLOBAL.test(l));
const brainExam = readFileSync(join(__dirname, "..", "..", "brain-exam.ts"), "utf8");
t("自己点検: 直す前の3行は見つかる", violations([
  "    const keyedBefore = Object.values(dbSnap?.skipKeyed ?? {}).reduce((x, y) => x + y, 0);",
  "    markNearRan(dir, day, p.id, { label: LABEL, keyedMiss: Object.values(dbSnap.skipKeyed ?? {}).reduce((x, y) => x + y, 0) - keyedBefore });",
  "    if (dbSnap) (row as ResultRow & { matGap?: number }).matGap = Object.values(dbSnap.skipKeyed ?? {}).reduce((x, y) => x + y, 0) - keyedBefore;",
].join("\n")).length === 3);
t("自己点検: 問題ごとの形は見つけない", violations("    const keyedBefore = keyedMissOf(dbSnap, p.id);\n    x.matGap = keyedMissOf(dbSnap, p.id) - keyedBefore;").length === 0);
t("brain-exam.ts に全体の差で印を付ける行が無い", violations(brainExam).length === 0);
t("回の始めの数＝この問題の数", brainExam.includes("const keyedBefore = keyedMissOf(dbSnap, p.id);"));
t("材料の差の印 matGap＝この問題の差", brainExam.includes("matGap = keyedMissOf(dbSnap, p.id) - keyedBefore;"));
t("近い番の流れた印 keyedMiss＝この問題の差", brainExam.includes("keyedMiss: keyedMissOf(dbSnap, p.id) - keyedBefore"));
t("数えの鍵はレーンごとの今の問題（keyHint）", brainExam.includes("keyHint: () => S().currentProblemId || null"));

console.log(`exam-matgap-per-problem: ${n} pass / 0 fail`);
