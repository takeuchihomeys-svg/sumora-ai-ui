// app/lib/writer-part-marks.ts — 書き手の側（generate-reply）で動く部品が「この番の文に効いたか」の印（台帳 #884・記録だけ・純関数）
// 2026-12-12 作業員R1（統括役の頼み）
//   今の試験の辞書（EXAM_SELECT_BY_MARK・build-exam-dictionary）は、ブレインの材料の印（brain.material_marks）と書き手の印（row.writerMarks）で
//   「スイッチが効いた問題」を選ぶ。書き手の側の既定 off の部品のうち、印の無い物は効く問題を選べず、試験が全部の問題に当たって無駄撃ちになっていた。
//     印が無かった物: BRAIN_COMPOSE_BLUEPRINT（文の設計図）・COMPOSE_CHECK_COVERAGE／GROUND／READER（設計図の確かめ）・COMPOSE_CONDUCTOR（文の統括）・
//       COMPOSE_SENTENCE_PLAN（1文ずつの設計図）・CONTRACT_TERMS_ANSWER の書き手の側（資料の契約条件の注記）。
//     FINAL_CHECK_GATE は exam-writer-marks の箱（row.draft.marks）だけだった＝同じ印を row.writerMarks にも置く（読む所を1つに）。
//     WRITER_PRORATED_RENT（writer_prorated_rent）は既にある。CUSTOMER_KARTE・CONTRACT_TERMS_ALL_SENT／SCREENING_GUARANTOR はブレインの材料の印（material_marks）。
//   印は「部品がこの番で文の入力（書き手に渡す注記）を作った／確かめを回した」時だけ。数える器（writer-mark-server）は試験（brain-exam --stage=draft）の中だけに
//   あるので、本番の generate-reply では何も起きない（本文・プロンプト・保存する物は1字も変わらない）＝記録だけなので既定 on。止める: WRITER_PART_MARKS=off
// テスト: app/lib/__tests__/writer-part-marks.test.ts ／ 表: scripts/lib/writer-marks-table.ts（スイッチ → 印）
import { noteWriterMark } from "./writer-mark";
import { stagedOnGlobal } from "./staged-global"; // 2026-12-16 W1（stage-coverage）
import { nearOpinionLineInWriterNote } from "./near-opinion-line"; // 2026-12-26 W1（#1793・統括役の頼み）: 近い番の意見の1行が設計図の注記に載った番の印

type Env = Record<string, string | undefined>;

export function writerPartMarksOn(env: Env = typeof process !== "undefined" ? process.env : {}): boolean {
  return stagedOnGlobal("WRITER_PART_MARKS", env, { kind: "all" }); // 2026-12-16 W1: 段で読む（既定 all＝今まで通り on・=off で止まる・stage-coverage）
}

/** 書き手の側の部品が作った物（どれも省いてよい。無い・空は印なし） */
export type WriterPartInput = {
  /** 資料の契約条件の注記（loadContractTermsAnswerWithin の結果） */
  contractTerms?: { note?: string | null; routes?: ReadonlyArray<{ route?: string | null }> | null } | null;
  /** 文の設計図（runComposeBlueprint の結果・note が書き手に渡る） */
  composeBlueprint?: { note?: string | null } | null;
  /** 設計図の確かめ（runComposeChecks の digest が付いた） */
  composeChecks?: boolean;
  /** 文の統括（buildComposeConductor の結果） */
  composeConductor?: unknown;
  /** 1文ずつの設計図（composePlanForWriter の結果・note が書き手に渡る） */
  composeSentencePlan?: { note?: string | null } | null;
  /** 最終チェックの要否の判定（runFinalCheckGated の gate） */
  finalCheckGate?: { run?: string | null; applied?: boolean | null } | null;
};

const has = (s: string | null | undefined) => !!String(s ?? "").trim();

/** 印（純関数）。キーは scripts/lib/writer-marks-table.ts の印と同じ。
 *  2026-12-26 W1（#1793）: near_opinion_line だけ NEAR_OPINION_LINE_TO_COMPOSE の段を読む（env を渡せばそれで・渡さなければ今の段）＝on で1行が書き手の注記に載った番だけ */
export function writerPartMarksOf(i: WriterPartInput, env?: Env): Record<string, number> {
  const m: Record<string, number> = {};
  if (i.contractTerms && has(i.contractTerms.note)) m.writer_contract_terms = Math.max(1, (i.contractTerms.routes ?? []).filter((r) => r?.route === "material").length);
  if (i.composeBlueprint && has(i.composeBlueprint.note)) m.compose_blueprint = 1;
  if (i.composeChecks) m.compose_checks = 1;
  if (i.composeConductor) m.compose_conductor = 1;
  if (i.composeSentencePlan && has(i.composeSentencePlan.note)) m.compose_sentence_plan = 1;
  if (i.composeSentencePlan && nearOpinionLineInWriterNote(i.composeSentencePlan.note, env)) m.near_opinion_line = 1;
  if (i.finalCheckGate) {
    m.fc_gate_judged = 1;
    if (i.finalCheckGate.run === "skip") m.fc_gate_skip = 1;
    if (i.finalCheckGate.applied) m.fc_gate_applied = 1;
  }
  return m;
}

/** 印を器に置く（器が無い所＝本番・画面では何もしない）。印の名前は表と配線の試験が文字で探すので1つずつ書く */
export function noteWriterPartMarks(i: WriterPartInput, env?: Env): Record<string, number> {
  if (!writerPartMarksOn(env)) return {};
  const m = writerPartMarksOf(i, env);
  if (m.writer_contract_terms) noteWriterMark("writer_contract_terms", m.writer_contract_terms);
  if (m.compose_blueprint) noteWriterMark("compose_blueprint");
  if (m.compose_checks) noteWriterMark("compose_checks");
  if (m.compose_conductor) noteWriterMark("compose_conductor");
  if (m.compose_sentence_plan) noteWriterMark("compose_sentence_plan");
  if (m.near_opinion_line) noteWriterMark("near_opinion_line"); // #1793: 表 NEAR_OPINION_LINE_TO_COMPOSE の印
  if (m.fc_gate_judged) noteWriterMark("fc_gate_judged");
  if (m.fc_gate_skip) noteWriterMark("fc_gate_skip");
  if (m.fc_gate_applied) noteWriterMark("fc_gate_applied");
  return m;
}
