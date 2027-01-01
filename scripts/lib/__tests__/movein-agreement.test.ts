// scripts/lib/__tests__/movein-agreement.test.ts — 入居日の読み手の一致の数え（#2168 ①②・作った行だけ・本番の本文は使わない）
import assert from "node:assert/strict";
import {
  handOfSceneEvidence, handOfRaw, handOfExamExit, handOfProdExit, expectOfMark, rowFromExamResult, moveInAgreementOf, moveInAgreementLines, routeOfHand, examRowKey,
  prodExcludeReason, prodWriterRank, staffHandOf, prodOrder, prodTurnLines, prodDedupe, prodTurnGapMin, PROD_TURN_GAP_MAX_MIN, type ProdTurn,
} from "../movein-agreement";
import { MOVEIN_CASE_ROUTE, MOVEIN_CASES } from "../../../app/lib/movein-doc-route";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; } catch (e) { fail++; console.log(`✗ ${name}\n  ${(e as Error).message.split("\n").slice(0, 6).join("\n  ")}`); } };

// 作った答案（trace.scene_evidence・raw・path・brain.material_marks の形だけ本物に合わせる）
const ans = (o: { id?: string; label?: string; rep?: number; cp?: string | null; raw?: Record<string, unknown> | null; code: string; mark?: number; ok?: boolean; scene?: string }) => ({
  id: o.id ?? "q900", label: o.label ?? "x-on", rep: o.rep ?? 1,
  trace: { scene_evidence: { scene: o.scene ?? "S2_move_in", candidate: "property_check_result", ...(o.cp ? { check_pattern: o.cp } : {}) } },
  raw: o.raw === undefined ? { reply_mode: "aix", aix: "property_check_result", check_pattern: "mgmt_move_in" } : o.raw,
  path: { code: o.code, ok: o.ok ?? true },
  brain: { material_marks: o.mark === undefined ? { other_mark: 3 } : { movein_doc_route: o.mark, other_mark: 3 } },
});

t("R1: 場面の証拠の check_pattern を手にする", () => {
  assert.equal(handOfSceneEvidence({ scene: "S2_move_in", candidate: "property_check_result", check_pattern: "about_move_in" }), "about");
  assert.equal(handOfSceneEvidence({ scene: "S2_move_in", candidate: "property_check_result", check_pattern: "mgmt_move_in" }), "mgmt_aix");
  assert.equal(handOfSceneEvidence({ scene: "S2_move_in", candidate: "property_check_result" }), "pcr_nocp");
  assert.equal(handOfSceneEvidence(null), "none");
});

t("R2: 返信・AIX・鍵でない字（近い鍵に寄せて loose）", () => {
  assert.deepEqual(handOfRaw({ reply_mode: "auto_reply", aix: "property_check_result", check_pattern: "mgmt_equipment" }), { hand: "reply", loose: false });
  assert.deepEqual(handOfRaw({ reply_mode: "aix", aix: "property_check_result", check_pattern: "about_move_in" }), { hand: "about", loose: false });
  assert.deepEqual(handOfRaw({ reply_mode: "aix", aix: "property_check_result", check_pattern: "確認した（条件・交渉）の細目: mgmt_move_in" }), { hand: "mgmt_aix", loose: true });
  assert.equal(handOfRaw({ reply_mode: "aix", aix: "物件の確認をする" }).hand, "other_aix");
  assert.equal(handOfRaw({ reply_mode: "aix", aix: "estimate_sheet" }).hand, "other_aix");
  assert.equal(handOfRaw({ reply_mode: "aix", aix: "property_check_result", check_pattern: "room_vacancies" }).hand, "other_aix");
  assert.equal(handOfRaw({ reply_mode: "aix", aix: "property_check_result" }).hand, "pcr_nocp");
  assert.equal(handOfRaw(null).hand, "none");
  assert.equal(handOfRaw({ aix: "property_check_result", check_pattern: "mgmt_move_in" }).hand, "mgmt_aix", "reply_mode が空で aix がある答えは AIX と読む");
  assert.equal(handOfRaw({ reply_mode: "aix" }).hand, "other_aix", "aix でも種類が空");
  assert.equal(handOfRaw({}).hand, "none");
});

t("R4（試験）: path.code の形（2段:check＝約束・2択は1つ目）", () => {
  assert.deepEqual(handOfExamExit({ code: "2段:check" }), { hand: "promise", choice: false });
  assert.deepEqual(handOfExamExit({ code: "2段:estimate" }), { hand: "other_promise", choice: false });
  assert.deepEqual(handOfExamExit({ code: "AIX:property_check_result/about_move_in" }), { hand: "about", choice: false });
  assert.deepEqual(handOfExamExit({ code: "2択（AIX:property_check_result/mgmt_move_in｜返信）" }), { hand: "mgmt_aix", choice: true });
  assert.deepEqual(handOfExamExit({ code: "AIX:estimate_sheet" }), { hand: "other_aix", choice: false });
  assert.deepEqual(handOfExamExit({ code: "返信" }), { hand: "reply", choice: false });
  assert.deepEqual(handOfExamExit({}), { hand: "none", choice: false });
  assert.deepEqual(handOfExamExit({ code: "2択（AIX｜2段:check）" }), { hand: "other_aix", choice: true }, "種類の無い AIX");
});

t("R4（本番）: 2段の約束は decision_source から・AIX は細目で", () => {
  assert.equal(handOfProdExit({ suggested_reply_mode: "auto_reply", decision_source: "no_aix:rule:two_stage_promise(check_question)" }), "promise");
  assert.equal(handOfProdExit({ suggested_reply_mode: "auto_reply", decision_source: "no_aix:rule:contract_terms_in_material" }), "reply");
  assert.equal(handOfProdExit({ suggested_reply_mode: "aix", suggested_action: "property_check_result", suggested_check_pattern: "mgmt_move_in" }), "mgmt_aix");
  assert.equal(handOfProdExit({ suggested_reply_mode: "aix", suggested_action: "property_check_result", suggested_check_pattern: null }), "pcr_nocp");
  assert.equal(handOfProdExit({ suggested_reply_mode: "aix", suggested_action: "meeting_place" }), "other_aix");
});

t("期待の手: 印 1〜7 は表の道・9 は資料なし・無いは印なし（表の行を替えると期待も動く）", () => {
  for (const c of MOVEIN_CASES) assert.equal(expectOfMark({ movein_doc_route: c }).route, MOVEIN_CASE_ROUTE[c].route, `(${c})`);
  assert.equal(expectOfMark({ movein_doc_route: 4 }).route, "about", "(4) 空室だけは ①（820275ca）");
  assert.equal(expectOfMark({ movein_doc_route: 5 }).route, "mgmt");
  assert.deepEqual(expectOfMark({ movein_doc_route: 9 }), { key: "9", case: 9, route: null });
  assert.deepEqual(expectOfMark({}), { key: "none", case: null, route: null });
  assert.deepEqual(expectOfMark({ movein_doc_route: 8 }), { key: "none", case: null, route: null }, "表に無い数は印なし");
});

t("道: ②は AIX 管理会社に確認した も 確認の約束の返信 も同じ道（3b053f2f）", () => {
  assert.equal(routeOfHand("mgmt_aix"), "mgmt");
  assert.equal(routeOfHand("promise"), "mgmt");
  assert.equal(routeOfHand("about"), "about");
  assert.equal(routeOfHand("pcr_nocp"), "other");
  assert.equal(routeOfHand("other_promise"), "other");
});

t("答案の行: 場面が入居日でない行は数えない・重なりの鍵", () => {
  assert.equal(rowFromExamResult(ans({ code: "返信", scene: "S1_vacancy" })), null);
  assert.equal(rowFromExamResult({}), null);
  const r = rowFromExamResult(ans({ cp: "about_move_in", code: "AIX:property_check_result/about_move_in", mark: 2 }))!;
  assert.deepEqual(r.hands, { R1: "about", R2: "mgmt_aix", R4: "about" });
  assert.equal(r.expect.key, "2");
  assert.equal(rowFromExamResult(ans({ raw: null, code: "返信" }))!.hands.R2, null, "raw が無い答案の R2 は記録なし");
  assert.equal(examRowKey({ label: "a", id: "q1", rep: 2 }), "a|q1|2");
});

t("数え: 分かれ道ごとに一致と食い違い・全部が期待どおり・R1 と出口の違い", () => {
  const rows = [
    ans({ cp: "about_move_in", raw: { reply_mode: "aix", aix: "property_check_result", check_pattern: "about_move_in" }, code: "AIX:property_check_result/about_move_in", mark: 1 }), // 全部 ①
    ans({ cp: "about_move_in", raw: { reply_mode: "auto_reply" }, code: "AIX:property_check_result/mgmt_move_in", mark: 1, ok: false }), // R2 返信・出口 ②
    ans({ cp: "mgmt_move_in", code: "2段:check", mark: 5 }), // ② の道で全部一致（約束と AIX ②）
    ans({ cp: "about_move_in", code: "AIX:property_check_result/mgmt_move_in" }), // 印なし・R1 ① と出口 ② が違う
    ans({ cp: "mgmt_move_in", code: "AIX:estimate_sheet", mark: 9 }),
  ].map((x) => rowFromExamResult(x)!);
  const a = moveInAgreementOf(rows);
  assert.equal(a.total, 5);
  assert.equal(a.withExpect, 3);
  assert.equal(a.mismatchWithExpect, 1);
  assert.deepEqual(a.cases.map((c) => c.key), ["1", "5", "9", "none"], "表の順 → 9 → 印なし");
  const c1 = a.cases[0];
  assert.equal(c1.n, 2);
  assert.deepEqual([c1.readers.R1.agree, c1.readers.R1.mismatch], [2, 0]);
  assert.deepEqual([c1.readers.R2.agree, c1.readers.R2.mismatch], [1, 1]);
  assert.deepEqual([c1.readers.R4.agree, c1.readers.R4.mismatch], [1, 1]);
  assert.equal(c1.allAgree, 1);
  assert.equal(c1.r1VsExit, 1);
  assert.equal(c1.ok, 1);
  assert.equal(a.cases[1].allAgree, 1, "(5) は約束も AIX ② も ② の道");
  const none = a.cases[3];
  assert.equal(none.r1VsExit, 1, "印なしでも R1 と出口の違いは数える");
  assert.deepEqual(none.pairs, { "about→mgmt_aix": 1 });
  assert.deepEqual(a.cases[1].pairs, { "mgmt_aix→promise": 1 }, "道が同じでも手の組は残す");
  assert.equal(none.readers.R1.agree + none.readers.R1.mismatch, 0, "印なしは一致・食い違いを数えない");
});

t("壊す試し: 期待の道と逆の手は食い違いに数える（全部が期待どおり 0）", () => {
  const rows = [ans({ cp: "mgmt_move_in", raw: { reply_mode: "aix", aix: "property_check_result", check_pattern: "mgmt_move_in" }, code: "2段:check", mark: 4 })].map((x) => rowFromExamResult(x)!);
  const a = moveInAgreementOf(rows);
  assert.equal(a.cases[0].allAgree, 0);
  assert.equal(a.cases[0].readers.R4.mismatch, 1);
  assert.equal(a.mismatchWithExpect, 1);
});

t("行: 見出し・分かれ道の名・読み手の3行・本文を出さない", () => {
  const rows = [ans({ cp: "about_move_in", code: "AIX:property_check_result/about_move_in", mark: 2, raw: { reply_mode: "aix", aix: "家賃の話をする文" } })].map((x) => rowFromExamResult(x)!);
  const ls = moveInAgreementLines(moveInAgreementOf(rows));
  assert.match(ls[0], /番 1/);
  assert.ok(ls.some((l) => /■ \(2\) 空室で入居の時期の記載.*①物件について/.test(l)), ls.join("\n"));
  assert.equal(ls.filter((l) => /^ {2}- R[124] /.test(l)).length, 3);
  assert.ok(!ls.join("\n").includes("家賃の話をする文"), "鍵でない字は出さない");
  assert.ok(ls.some((l) => /鍵でない字 1/.test(l)));
});

// ─── ② 本番の番 ───
const pt = (o: Partial<ProdTurn>): ProdTurn => ({ decision8: "d0000000", conv8: "c0000000", turnAt: "2026-12-01T00:00:00.000Z", writers: ["takeuchi"], first: false, test: false, gate: null, examId: null, specId: null, r1: "mgmt_aix", exit: "mgmt_aix", staff: null, ...o });

t("②外す訳の順: テスト → 申込の後 → 初回 → 今の5問", () => {
  assert.equal(prodExcludeReason(pt({ test: true, gate: "申込の記録の後" })), "テスト用の会話");
  assert.equal(prodExcludeReason(pt({ gate: "申込の記録の後", first: true })), "申込の後");
  assert.equal(prodExcludeReason(pt({ first: true, examId: "q059" })), "初回");
  assert.equal(prodExcludeReason(pt({ examId: "q059" })), "今の5問（q059）");
  assert.equal(prodExcludeReason(pt({ specId: "q001" })), null, "ほかの問題と同じ番は外さない（印だけ）");
});

t("②番から離れすぎた判断は外す（番の取り違え・01/02 の 57a28d91 は6日後）・境目と時刻なし", () => {
  const at = "2026-12-01T00:00:00.000Z";
  const plus = (min: number) => new Date(Date.parse(at) + min * 60_000).toISOString();
  assert.equal(prodTurnGapMin({ turnAt: at, decisionAt: plus(30) }), 30);
  assert.equal(prodTurnGapMin({ turnAt: at, decisionAt: null }), null);
  assert.equal(prodExcludeReason(pt({ turnAt: at, decisionAt: plus(PROD_TURN_GAP_MAX_MIN) })), null, "ちょうどの境目は残す");
  assert.equal(prodExcludeReason(pt({ turnAt: at, decisionAt: plus(6 * 24 * 60) })), "判断が番から離れている（144時間）");
  assert.equal(prodExcludeReason(pt({ turnAt: at })), null, "判断の時刻が無い古い形は外さない");
  assert.equal(prodExcludeReason(pt({ first: true, turnAt: at, decisionAt: plus(9999) })), "初回", "前の訳が先");
  const ls = prodTurnLines([pt({ decision8: "d1", turnAt: at, decisionAt: plus(10) }), pt({ decision8: "d2", conv8: "c2", turnAt: at, decisionAt: plus(6 * 24 * 60) })]);
  assert.match(ls[0], /外す 1（判断が番から離れている 1）・残す 1/, ls[0]);
});

t("②並べ: 竹内さんだけ → 竹内さんと従業員 → 従業員だけ → 書き手なし・同じ順は古い順", () => {
  assert.equal(prodWriterRank(["takeuchi"]), 0);
  assert.equal(prodWriterRank(["takeuchi", "employee"]), 1);
  assert.equal(prodWriterRank(["employee"]), 2);
  assert.equal(prodWriterRank([]), 3);
  const ord = prodOrder([pt({ decision8: "a", writers: [] }), pt({ decision8: "b", writers: ["employee"] }), pt({ decision8: "c", turnAt: "2026-12-02T00:00:00.000Z" }), pt({ decision8: "d" })]);
  assert.deepEqual(ord.map((x) => x.decision8), ["d", "c", "b", "a"]);
});

t("②押した AIX の手・行の数え", () => {
  assert.equal(staffHandOf(null, null), null);
  assert.equal(staffHandOf("property_check_result", "available"), "other_aix");
  assert.equal(staffHandOf("property_check_result", "mgmt_move_in"), "mgmt_aix");
  assert.equal(staffHandOf("property_recommendation", null), "other_aix");
  const at = (d: number) => `2026-12-0${d}T00:00:00.000Z`;
  const ls = prodTurnLines([pt({ turnAt: at(1) }), pt({ test: true, turnAt: at(2) }), pt({ gate: "x", turnAt: at(3) }), pt({ r1: "about", exit: "promise", writers: ["employee"], turnAt: at(4) })]);
  assert.match(ls[0], /判断 4・同じ番をまとめて 番 4・外す 2（テスト用の会話 1・申込の後 1）・残す 2/);
  assert.match(ls[1], /竹内さんだけ 1・竹内さんと従業員 0・従業員だけ 1・書き手なし 0/);
  assert.ok(ls.some((l) => /R1 と出口の道が違う 1・R1 が ①（about_move_in）1/.test(l)), ls.join("\n"));
});

t("②同じ番の判断をまとめる（最初の判断の手・押した AIX は後の判断の物も拾う）", () => {
  const d = prodDedupe([pt({ decision8: "x1" }), pt({ decision8: "x2", staff: "mgmt_aix" }), pt({ decision8: "y1", turnAt: "2026-12-05T00:00:00.000Z" })]);
  assert.deepEqual(d.map((x) => [x.decision8, x.decisions, x.staff]), [["x1", 2, "mgmt_aix"], ["y1", 1, null]]);
  assert.match(prodTurnLines([pt({ decision8: "x1" }), pt({ decision8: "x2" })])[0], /判断 2・同じ番をまとめて 番 1/);
});

console.log(`movein-agreement: ${pass} 件 OK${fail ? `・${fail} 件 NG` : ""}`);
if (fail) process.exit(1);
