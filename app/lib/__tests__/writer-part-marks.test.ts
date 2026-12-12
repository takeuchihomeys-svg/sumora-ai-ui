// npx tsx app/lib/__tests__/writer-part-marks.test.ts
// 2026-12-12 作業員R1（#884）: 書き手の側の部品の印（記録だけ・器の中だけ数える）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { writerPartMarksOf, noteWriterPartMarks, writerPartMarksOn } from "../writer-part-marks";
import { withWriterMarks, writerMarksNow } from "../writer-mark-server";
import { SWITCH_WRITER_MARK } from "../../../scripts/lib/writer-marks-table";
import { targetMarkOf } from "../../../scripts/lib/exam-snapshot-need";

let n = 0;
const t = async (name: string, f: () => void | Promise<void>) => { await f(); n++; console.log("ok", name); };
const read = (p: string) => readFileSync(join(__dirname, "..", "..", "..", p), "utf8").replace(/\r\n/g, "\n");

(async () => {
  await t("部品が作った物だけ印（空の注記・無い物は印なし）", () => {
    assert.deepEqual(writerPartMarksOf({}), {});
    assert.deepEqual(writerPartMarksOf({ contractTerms: { note: "", routes: [{ route: "material" }] }, composeBlueprint: { note: "  " }, composeSentencePlan: { note: null }, composeConductor: null }), {});
    assert.deepEqual(writerPartMarksOf({ contractTerms: { note: "【資料の契約条件】礼金なし", routes: [{ route: "material" }, { route: "check" }, { route: "material" }] } }), { writer_contract_terms: 2 });
    assert.deepEqual(writerPartMarksOf({ contractTerms: { note: "【資料】", routes: [{ route: "check" }] } }), { writer_contract_terms: 1 });
    assert.deepEqual(writerPartMarksOf({ composeBlueprint: { note: "設計図" }, composeChecks: true, composeConductor: { mf: {} }, composeSentencePlan: { note: "1文ずつ" } }), { compose_blueprint: 1, compose_checks: 1, compose_conductor: 1, compose_sentence_plan: 1 });
  });
  await t("最終チェックの要否（exam-writer-marks と同じ印）", () => {
    assert.deepEqual(writerPartMarksOf({ finalCheckGate: { run: "full" } }), { fc_gate_judged: 1 });
    assert.deepEqual(writerPartMarksOf({ finalCheckGate: { run: "skip", applied: true } }), { fc_gate_judged: 1, fc_gate_skip: 1, fc_gate_applied: 1 });
  });
  await t("器の中だけ数える（器の外＝本番では何も起きない）・WRITER_PART_MARKS=off で止まる", async () => {
    assert.equal(writerPartMarksOn({}), true);
    assert.equal(writerPartMarksOn({ WRITER_PART_MARKS: "off" }), false);
    noteWriterPartMarks({ composeBlueprint: { note: "x" } }); // 器の外: 落ちない
    await withWriterMarks(async () => {
      noteWriterPartMarks({ composeBlueprint: { note: "x" }, finalCheckGate: { run: "skip" } });
      noteWriterPartMarks({ contractTerms: { note: "y", routes: [{ route: "material" }] } });
      noteWriterPartMarks({ composeConductor: {} }, { WRITER_PART_MARKS: "off" });
      assert.deepEqual(writerMarksNow(), { compose_blueprint: 1, fc_gate_judged: 1, fc_gate_skip: 1, writer_contract_terms: 1 });
    });
  });
  await t("表: スイッチ → 印（試験の辞書が読む・targetMarkOf）", () => {
    for (const [sw, mk] of [["BRAIN_COMPOSE_BLUEPRINT", "compose_blueprint"], ["COMPOSE_CHECK_GROUND", "compose_checks"], ["COMPOSE_CONDUCTOR", "compose_conductor"], ["COMPOSE_SENTENCE_PLAN", "compose_sentence_plan"], ["CONTRACT_TERMS_ANSWER", "writer_contract_terms"]] as const) {
      assert.equal(SWITCH_WRITER_MARK[sw]?.mark, mk, sw);
      assert.equal(SWITCH_WRITER_MARK[sw]?.path, "draft", sw);
      assert.equal(targetMarkOf(sw), mk, sw);
    }
    assert.equal(targetMarkOf("FINAL_CHECK_GATE"), "fc_gate_skip"); // 今まで通り（印は row.writerMarks にも出る）
  });
  await t("配線: generate-reply が部品ごとに印を置く（行を足しただけ）", () => {
    const r = read("app/api/generate-reply/route.ts");
    for (const re of [/if \(contractTerms\) noteWriterPartMarks\(\{ contractTerms \}\)/, /if \(composeRun\) noteWriterPartMarks\(\{ composeBlueprint: composeRun \}\)/, /if \(composeConductor\) noteWriterPartMarks\(\{ composeConductor \}\)/,
      /if \(composeSentencePlan\) noteWriterPartMarks\(\{ composeSentencePlan \}\)/, /noteWriterPartMarks\(\{ finalCheckGate: loop\.gate \}\)/, /if \(cc\.digest\) noteWriterPartMarks\(\{ composeChecks: true \}\)/]) assert.ok(re.test(r), re.source);
    assert.equal(/writer-part-marks/.test(read("app/lib/brain-core.ts")), false); // brain-core には足さない
  });
  console.log(`writer-part-marks: ${n} OK`);
})().catch((e) => { console.error(e); process.exit(1); });
