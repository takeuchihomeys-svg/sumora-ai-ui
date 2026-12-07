// 2026-11-29 晩 作業員L（台帳 #884）: 書き手の側の印（最終チェックの要否）は試験の写しの時だけ箱に置く＝本番・本文は変わらない
// 実行: npx tsx app/lib/__tests__/exam-writer-marks.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { writerMarksOf, putExamWriterMarks, takeExamWriterMarks } from "../exam-writer-marks";
import { rowMarksOf, SWITCH_TARGET_MARK, writerMarkTable, targetMarkOf, reachGateOf } from "../../../scripts/lib/exam-snapshot-need";

// ① 印の作り方
assert.deepEqual(writerMarksOf({ gate: null }), {});
assert.deepEqual(writerMarksOf({ gate: { run: "full", applied: false } }), { fc_gate_judged: 1 });
assert.deepEqual(writerMarksOf({ gate: { run: "skip", applied: false } }), { fc_gate_judged: 1, fc_gate_skip: 1 });
assert.deepEqual(writerMarksOf({ gate: { run: "skip", applied: true } }), { fc_gate_judged: 1, fc_gate_skip: 1, fc_gate_applied: 1 });

// ② 箱: キーが無い・空の印は置かない／受け取ったら消える
putExamWriterMarks(null, { a: 1 });
putExamWriterMarks("k1", {});
assert.equal(takeExamWriterMarks("k1"), null);
putExamWriterMarks("k2", { fc_gate_skip: 1 });
assert.deepEqual(takeExamWriterMarks("k2"), { fc_gate_skip: 1 });
assert.equal(takeExamWriterMarks("k2"), null);

// ③ route: 試験の写し（shadowNoWrite）でキーがある時だけ置く・本文に触らない1行
const route = readFileSync(join(__dirname, "../../api/generate-reply/route.ts"), "utf8").replace(/\r\n/g, "\n");
assert.ok(route.includes("if (shadowNoWrite) { const k = (body as Record<string, unknown>).examWriterMarksKey;"), "キーは shadowNoWrite の時だけ読む");
const put = route.split("\n").filter((l) => l.includes("putExamWriterMarks("));
assert.equal(put.length, 1);
assert.equal(put[0].trim(), "if (shadowNoWrite && examWriterMarksKey) putExamWriterMarks(examWriterMarksKey, writerMarksOf({ gate: finalCheckGateLog }));");

// ④ 試験の係: 箱の名前を本文に付け、受け取った印を draft.marks に
const exam = readFileSync(join(__dirname, "../../../scripts/brain-exam.ts"), "utf8");
assert.ok(exam.includes("examWriterMarksKey: wmKey,"), "本文に箱の名前");
assert.ok(exam.includes("takeExamWriterMarks(wmKey)"), "受け取る");
assert.ok(exam.includes("...(writerMarks ? { marks: writerMarks } : {})"), "draft.marks に");

// ⑤ 辞書の読み: brain の印と合わせる
assert.equal(rowMarksOf({}), null);
assert.deepEqual(rowMarksOf({ brain: { material_marks: { a: 1 } } }), { a: 1 });
assert.deepEqual(rowMarksOf({ brain: { material_marks: { a: 1 } }, draft: { marks: { fc_gate_skip: 1 } } }), { a: 1, fc_gate_skip: 1 });
assert.deepEqual(rowMarksOf({ brain: null, draft: { marks: { fc_gate_skip: 1 } } }), { fc_gate_skip: 1 });
// 2026-11-30 作業員L（A の #152）: 答案の row.writerMarks（promise_read_unified）も合わせる
assert.deepEqual(rowMarksOf({ brain: { material_marks: { a: 1 } }, writerMarks: { promise_read_unified: 2, promise_read_sites: 1 } }), { a: 1, promise_read_unified: 2, promise_read_sites: 1 });
assert.deepEqual(rowMarksOf({ writerMarks: { promise_read_unified: 1 } }), { promise_read_unified: 1 });
assert.equal(SWITCH_TARGET_MARK.PROMISE_READ_UNIFIED, "promise_read_unified");
assert.equal(SWITCH_TARGET_MARK.FINAL_CHECK_GATE, "fc_gate_skip");
// 2026-12-01 作業員L: A の書き手の印の表（無い枝では空＝落ちない・入った後は書き手の段のスイッチも目当ての印を持つ）
{ const wm = writerMarkTable(); assert.equal(typeof wm, "object"); assert.equal(targetMarkOf("FINAL_CHECK_GATE"), "fc_gate_skip", "ブレインの段の表が先");
  for (const [sw, mk] of Object.entries(wm)) { assert.equal(targetMarkOf(sw), SWITCH_TARGET_MARK[sw] ?? mk); }
  const sw = Object.keys(wm).find((k) => !SWITCH_TARGET_MARK[k]);
  if (sw) assert.equal(reachGateOf(sw, [{ id: "q1", marks: rowMarksOf({ writerMarks: { [wm[sw]]: 1 } }) }], ["q1"], 1).verdict, "比べる", "答案の writerMarks から届いた問題を拾う"); }
console.log("exam-writer-marks ok 7");
