// 2026-12-30 統括役（#2079・竹内さん 12/29「試験のたびの振り返りを作ってよいで」KB 8c118a18）: 振り返りの1枚の拾い・5つの訳・決める順・悪い入力
// 実行: npx tsx scripts/lib/__tests__/exam-review.test.ts
import assert from "node:assert/strict";
import {
  baselineLabelOf, bundleNoteOf, classifyPick, codesOfPathLabel, crossTypesOf, testedSwitchesOf, envDiffNamesOf, envWithJobOf, examReviewOf, goldDriftOf, jobEnvDiffOf, kindOverrideOf, maskName, MATERIAL_KINDS, materialKindsOf, matGapMismatchOf, matMissDoubtOf, measureDoubtOf, mergeDoubts, newMarksOf, overrideOf, overrideRuleOf, pairSideOf, pathMixed, rawAixCodeOf, rawRouteClassOf, reachedSwitches, repeatedTypes, REVIEW_REASONS, reviewLines, reviewPairsOf,
  sheetMeasureOf, switchBaseNames, type PickCtx, type ReviewRow,
} from "../exam-review";
import { REVIEW_TYPE_DAYS, REVIEW_TYPE_MIN_N, REVIEW_TYPE_SELF_ITEM, reviewTypeFamiliesOf, reviewTypeHit, reviewTypeLinksOf, reviewTypesSeenOf } from "../exam-review"; // 2026-12-30 統括役（#2079 の線③）
import { REVIEW_TRIED_SKIP_RUNNERS, reviewTypeTriedOf } from "../exam-review"; // 2026-12-30 統括役（#2079 の線④）
import { acceptMapOf, doneLabelOf, goldMapOf, isExamToolFile, ownerRefDoubtOf, realmissNoteFileOf, realmissOnOf, reviewGapsOf, reviewSheetsOf, rowsOfJsonl, switchDiffOf } from "../../exam-review";
import { writerLabelHash } from "../exam-owner-standard";
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
const MARKS: Record<string, string> = { SW_A: "mark_a", SW_B: "mark_b", SW_C: "mark_c", SW_D: "mark_d", SW_E: "mark_e" };
const markOf = (sw: string) => MARKS[sw] ?? null;
const row = (o: Partial<ReviewRow> & { id: string }): ReviewRow => ({ rep: 1, path: { code: "返信", ok: true }, score: { pass: true }, raw: { reply_mode: "auto_reply" }, brain: {}, ...o });
const fail = (id: string, code: string, o: Partial<ReviewRow> = {}): ReviewRow => row({ id, path: { code, ok: false }, score: { pass: false }, ...o });

// ─── 生の答えの種類・上書き ───
t("生の答え: aix → aix・auto_reply → reply・two_stage があれば promise・読めない → null",
  rawRouteClassOf({ reply_mode: "aix" }) === "aix" && rawRouteClassOf({ reply_mode: "auto_reply" }) === "reply" && rawRouteClassOf({ reply_mode: "aix", two_stage: { kind: "check" } }) === "promise"
  && rawRouteClassOf({ reply_mode: "auto_reply", two_stage: "null" }) === "reply" && rawRouteClassOf(null) === null && rawRouteClassOf({}) === null);
t("上書き: 生が正解の種類で最後が外れ → harm・正解が最後の種類なら harm でない・生が読めなければ上書きでない",
  overrideOf(fail("q1", "2段:check", { raw: { reply_mode: "aix" } }), ["AIX:物件確認した"]).harm
  && !overrideOf(fail("q1", "2段:check", { raw: { reply_mode: "aix" } }), ["2段:check"]).harm
  && overrideOf(fail("q1", "2段:check", { raw: { reply_mode: "aix" } }), ["2段:check"]).overridden
  && !overrideOf(fail("q1", "2段:check", { raw: null }), ["AIX:x"]).overridden);

// ─── 印 ───
t("新しく出た印: on で >0 かつ off のどの回にも無い・失敗の行と数でない値は見ない",
  [...newMarksOf([row({ id: "q", brain: { material_marks: { mark_a: 1, mark_b: 1, mark_x: "文字" } } }), row({ id: "q", error: "x", brain: { material_marks: { mark_c: 1 } } })], [row({ id: "q", brain: { material_marks: { mark_b: 2 } } })])].join() === "mark_a");
t("新しく出た印: 書き手の印（draft.marks・writerMarks）も合わせる", newMarksOf([row({ id: "q", draft: { marks: { mark_d: 1 } }, writerMarks: { mark_e: 1 } })], [row({ id: "q" })]).size === 2);
t("スイッチの名前: _STAGE は本体へ・重ねない・並べる", switchBaseNames(["SW_B_STAGE", "SW_A", "SW_B", " ", "SW_A_STAGE"]).join() === "SW_A,SW_B");
t("スイッチの名前: 名前そのものが _STAGE で終わる本物は外さない（並びで・印の名簿で）・段だけ違う時は本体（12/28 の 330→332 の形）",
  switchBaseNames(["E_NEXT_BY_STAGE", "E_NEXT_BY_STAGE_STAGE", "SW_A", "SW_A_STAGE"]).join() === "E_NEXT_BY_STAGE,SW_A"
  && switchBaseNames(["F_TWO_STAGE"], (n) => n === "F_TWO_STAGE").join() === "F_TWO_STAGE"
  && switchBaseNames(["G_STAGE"]).join() === "G" && switchBaseNames(["G_STAGE"], () => false).join() === "G"
  && examReviewOf({ on: { label: "a", rows: [] }, off: { label: "b", rows: [] }, accept: new Map(), switches: ["E_NEXT_BY_STAGE", "E_NEXT_BY_STAGE_STAGE"] }).switches.n === 1);
t("届いた試すスイッチ: 目当ての印が新しく出た物だけ（印の無いスイッチは数えない）", reachedSwitches(["SW_A", "SW_B", "NO_MARK"], new Set(["mark_a"]), markOf).join() === "SW_A");
t("道の揺れ: 2回以上で ○ と ✕ が混ざる時だけ（失敗の行は見ない）", pathMixed([row({ id: "q" }), fail("q", "返信")]) && !pathMixed([row({ id: "q" })]) && !pathMixed([row({ id: "q" }), fail("q", "返信", { error: "x" })]));

// ─── 対の全体の物差し ───
const envSame = { verdict: "same" as const, tested: ["SW_A"], others: [], run: [], hidden: 0 };
t("版が違っても試験が読む中身と道具が同じなら止めない（注だけ）", (() => { const m = sheetMeasureOf(envSame, { off: "aaa", on: "bbb" }, { off: "k1", on: "k1", toolChanged: 0 }); return m.stop === null && m.warn.some((w) => /中身と試験の道具は同じ/.test(w)); })());
t("版が違い中身の鍵も違う → 止める・道具が変わった → 止める・鍵を読めない → 止める（安全側）",
  /中身も違う/.test(sheetMeasureOf(envSame, { off: "a", on: "b" }, { off: "k1", on: "k2", toolChanged: 0 }).stop ?? "")
  && /道具が 2 本/.test(sheetMeasureOf(envSame, { off: "a", on: "b" }, { off: "k1", on: "k1", toolChanged: 2 }).stop ?? "")
  && /確かめられない/.test(sheetMeasureOf(envSame, { off: "a", on: "b" }, null).stop ?? "")
  && /道具の変わりを確かめられない/.test(sheetMeasureOf(envSame, { off: "a", on: "b" }, { off: "k1", on: "k1", toolChanged: null }).stop ?? ""));
t("env がスイッチの外で違う → 止める（名前だけ）・鍵の形の名前は数だけ",
  (() => { const s = sheetMeasureOf({ verdict: "differ", tested: ["SW_A"], others: ["MODEL_X"], run: ["model"], hidden: 1 }, { off: "a", on: "a" }).stop ?? ""; return /MODEL_X/.test(s) && /鍵の形の名前 1/.test(s) && /回の設定 model/.test(s); })());
t("試すスイッチが同じ: 違う名前が 0 本なら止める・一部だけ違うなら注・数が読めなければ止める",
  sheetMeasureOf({ ...envSame, verdict: "switch_same" }, { off: "a", on: "a" }, null, 0).stop !== null
  && sheetMeasureOf({ ...envSame, verdict: "switch_same" }, { off: "a", on: "a" }, null, 449).stop === null
  && sheetMeasureOf({ ...envSame, verdict: "switch_same" }, { off: "a", on: "a" }).stop !== null);
t("見ていない・読めない は注だけ（止めない）", (() => { const a = sheetMeasureOf(undefined, undefined), b = sheetMeasureOf(null, { off: null, on: null }); return a.stop === null && a.warn.includes("env を見ていない") && a.warn.includes("版を見ていない") && b.stop === null && b.warn.some((w) => /読めない/.test(w)); })());
t("env の違う名前: envFp.pairs と switches の両方・読めない時は null",
  [...(envDiffNamesOf({ pairs: { A: "on", B: "off" }, switches: { C: "on" }, run: {} }, { pairs: { A: "off", B: "off" }, switches: { C: "off", D: "on" }, run: {} }) ?? [])].sort().join() === "A,C,D"
  && envDiffNamesOf({ pairs: null, switches: null, run: null }, { pairs: {}, switches: {}, run: {} }) === null);

// ─── 1問を分ける（決める順） ───
const ctx = (o: Partial<PickCtx>): PickCtx => ({ id: "q1", kind: "worse", on: [fail("q1", "返信")], off: [row({ id: "q1" })], accept: ["返信"], switches: ["SW_A", "SW_B"], reached: [], reachedMarks: [], markOf, ...o });
const R = (o: Partial<PickCtx>) => classifyPick(ctx(o));
t("物差し: 対で止める訳があれば、ほかの訳より先", R({ sheetStop: "版が違う", on: [fail("q1", "2段:x", { raw: { reply_mode: "aix" } })], accept: ["AIX:x"] }).type === "物差しの誤り:対");
t("物差し: 片方の答案が失敗だけ・off が揺れる・前に揺れた・正解に疑い",
  R({ on: [fail("q1", "返信", { error: "boom" })] }).type === "物差しの誤り:答案なし"
  && R({ off: [row({ id: "q1" }), fail("q1", "返信")] }).type === "物差しの誤り:揺れ"
  && R({ flaky: true }).type === "物差しの誤り:揺れ" && R({ goldDoubt: true }).type === "物差しの誤り:正解");
t("届かず: 目当ての印が on に出ない → 届いていない:印なし（印の名前を出す）", (() => { const p = R({ kind: "notReached", on: [row({ id: "q1" })] }); return p.type === "届いていない:印なし" && /mark_a/.test(p.why); })());
t("順番: 後の手が正しい生の答えを書き換えた番は、材料の不足を書いていても順番（12/30 の q554・q662 の形）",
  R({ on: [fail("q1", "2段:check", { raw: { reply_mode: "aix" }, brain: { material_missing: ["空き状況"] } })], accept: ["AIX:property_check_result"] }).type === "順番:上書き:aix→promise"
  && R({ kind: "stuck", on: [fail("q1", "2段:check", { raw: { reply_mode: "auto_reply" }, brain: { material_missing: ["退去予定日"] } })], accept: ["返信"], reached: ["SW_A"], reachedMarks: ["mark_a"] }).type === "順番:上書き:reply→promise");
t("土台:種類: 道の種類は合う・AIX の種類が違う（材料の不足より先）", R({ on: [fail("q1", "AIX:meeting_place", { raw: { reply_mode: "aix" }, brain: { material_missing: ["14時の案内可否"] } })], accept: ["AIX:viewing_invite"] }).type === "土台が足りない:種類");
t("土台:不足→人へ: 材料の不足を書いたのに返信・正解は AIX か確認の約束（人だけが知る事は AIX・P0）",
  R({ on: [fail("q1", "返信", { raw: { reply_mode: "auto_reply" }, brain: { material_missing: ["クリーニング代の明細"] } })], accept: ["AIX:property_check_result"] }).type === "土台が足りない:不足→人へ:見積書"
  && R({ on: [fail("q1", "返信", { raw: { reply_mode: "auto_reply" }, brain: { material_missing: ["募集状況"] } })], accept: ["2段:check"] }).type === "土台が足りない:不足→人へ:募集状況・空き");
t("届いていない:材料: 材料の不足を書き、人に頼む道が正解でない（または生が返信でない）", R({ kind: "stuck", on: [fail("q1", "AIX:condition_hearing", { raw: { reply_mode: "aix" }, brain: { material_missing: ["エリア", "家賃"] } })], accept: ["返信", "2段:pickup"], reached: ["SW_A"], reachedMarks: ["mark_a"] }).type === "届いていない:材料:お客様の条件");
t("順番:統括: 統括の重点が外れの道を指した", R({ on: [fail("q1", "AIX:x", { raw: { reply_mode: "aix" }, brain: { conductor_focus: { focus: "propose" } } })], accept: ["返信"], reached: ["SW_A"], reachedMarks: ["mark_a"] }).type === "順番:統括");
t("組み合わせ: 悪くなった問題で印 2〜3 種 → ぶつかり（名前）・4 種以上 → 分けられない:絞れない",
  R({ on: [fail("q1", "AIX:x", { raw: { reply_mode: "aix" } })], reached: ["SW_A", "SW_B"], reachedMarks: ["mark_a", "mark_b"] }).type === "組み合わせのぶつかり:SW_A+SW_B"
  && R({ on: [fail("q1", "AIX:x", { raw: { reply_mode: "aix" } })], reached: ["SW_A", "SW_B", "SW_C", "SW_D"], reachedMarks: ["mark_a", "mark_b", "mark_c", "mark_d"] }).type === "分けられない:絞れない");
t("同じ印を2本が持つ時は1種と数える（ぶつかりにしない）", R({ on: [fail("q1", "AIX:x", { raw: { reply_mode: "aix" } })], reached: ["SW_A", "SW_A2"], reachedMarks: ["mark_a"] }).type === "土台が足りない:判断");
t("悪くなったのに印が届いていない: 試すスイッチ1本で印あり → 物差し:印の抜け・2本以上 → 分けられない:印なし",
  R({ on: [fail("q1", "AIX:x", { raw: { reply_mode: "aix" } })], switches: ["SW_A"] }).type === "物差しの誤り:印の抜け"
  && R({ on: [fail("q1", "AIX:x", { raw: { reply_mode: "aix" } })] }).type === "分けられない:印なし");
t("土台:判断・文: 届いていて上書きも無いのに外れ（道の外れ＝判断・道は合う＝文）",
  R({ kind: "stuck", on: [fail("q1", "AIX:x", { raw: { reply_mode: "aix" } })], reached: ["SW_A"], reachedMarks: ["mark_a"] }).type === "土台が足りない:判断"
  && R({ kind: "stuck", on: [row({ id: "q1", path: { code: "返信", ok: true }, score: { pass: false, path: true } })], reached: ["SW_A"], reachedMarks: ["mark_a"] }).type === "土台が足りない:文");
t("分けられない:?: 不合格の行が無い・層が読めない", R({ kind: "stuck", on: [row({ id: "q1", brain: null })], reached: ["SW_A"], reachedMarks: ["mark_a"] }).reason === "分けられない");

// ─── 1枚 ───
const on: ReviewRow[] = [
  fail("q1", "2段:check", { raw: { reply_mode: "aix" }, brain: { material_marks: { mark_a: 1 } } }),                 // 悪くなった・上書き
  fail("q2", "AIX:x", { raw: { reply_mode: "aix" }, brain: { material_marks: { mark_a: 1 } } }),                     // 効くはずで変わらない・判断
  row({ id: "q3" }),                                                                                                  // 届かず（targets）
  row({ id: "q4" }),                                                                                                  // 良くなった
  row({ id: "q5", brain: { material_marks: { mark_a: 1 } } }),                                                        // 同じ・合格（拾わない）
  fail("q7", "AIX:y", { raw: { reply_mode: "aix" }, brain: { material_marks: { mark_b: 1 }, material_missing: ["秘密の物件名の空き"] } }), // 効くはずで変わらない・材料
  fail("q8", "AIX:x", { raw: { reply_mode: "aix" } }),                                                               // 同じ外れ・印なし（拾わない）
];
const off: ReviewRow[] = [row({ id: "q1" }), fail("q2", "AIX:x", { raw: { reply_mode: "aix" } }), row({ id: "q3" }), fail("q4", "返信"), row({ id: "q5" }), row({ id: "q6" }), fail("q7", "AIX:y", { raw: { reply_mode: "aix" } }), fail("q8", "AIX:x", { raw: { reply_mode: "aix" } })];
const accept = new Map<string, string[]>([["q1", ["AIX:z"]], ["q2", ["返信"]], ["q3", ["返信"]], ["q4", ["返信"]], ["q5", ["返信"]], ["q7", ["返信"]], ["q8", ["返信"]]]);
const sheet = examReviewOf({ on: { label: "x-on", rows: on }, off: { label: "x-off", rows: off }, accept, switches: ["SW_A", "SW_A_STAGE", "SW_B"], targets: ["q3"], env: envSame, heads: { off: "h", on: "h" }, markOf });
t("1枚: 比べた・比べられない（片方だけの q6）・良くなった", sheet.problems.compared === 7 && sheet.problems.uncomparable === 1 && sheet.uncomparable.join() === "q6" && sheet.better.join() === "q4");
t("1枚: 拾いは 悪くなった 1・効くはずで変わらない 2・届かず 1（同じ外れで印の無い q8・合格の q5 は拾わない）",
  sheet.byKind.worse === 1 && sheet.byKind.stuck === 2 && sheet.byKind.notReached === 1 && !sheet.picks.some((p) => p.id === "q8" || p.id === "q5"));
const ty = new Map(sheet.picks.map((p) => [p.id, p.type]));
t("1枚: 訳は q1 順番:上書き・q2 土台:判断・q3 届いていない:印なし・q7 届いていない:材料:募集状況・空き（材料の種類の名前だけ）",
  ty.get("q1") === "順番:上書き:aix→promise" && ty.get("q2") === "土台が足りない:判断" && ty.get("q3") === "届いていない:印なし" && ty.get("q7") === "届いていない:材料:募集状況・空き");
t("構造: どの拾いも訳は5つ＋分けられないのどれか1つ・訳の数の合計＝拾いの数", sheet.picks.every((p) => (REVIEW_REASONS as readonly string[]).includes(p.reason)) && Object.values(sheet.byReason).reduce((a, b) => a + b, 0) === sheet.picks.length);
t("構造: 型は多い順・同じ型2回以上だけが柱の子の候補", sheet.types.every((x, i, a) => i === 0 || a[i - 1].n >= x.n) && repeatedTypes(sheet).every((x) => x.n >= 2) && repeatedTypes(sheet).length === sheet.types.filter((x) => x.n >= 2).length);
t("伏せ: 材料の不足の文（物件名など）は1枚に残さない（件数だけ）", !JSON.stringify(sheet).includes("秘密の物件名"));
t("材料の種類（materialKindsOf）: 8日の答案の多い書き方が決まった名前に分かれる・出た順・同じ名前は1回・当たらない文は その他・配列でない／空は数えない・名前は表の物だけ",
  (() => {
    const got = materialKindsOf(["送れる物件の候補", "御見積書", "持ち込み物件の募集状況", "希望エリア", "内覧候補日時", "家賃上限", "初期費用の見積書", "管理費減額の可否", "駐車場の空き状況", "〇〇号室の御見積書", "保証会社の審査結果", "なにか別の事", "", "  ", { k: "退去予定日" }]);
    const names = new Set(MATERIAL_KINDS.map(([k]) => k));
    return got.join("|") === "送れる物件の候補|見積書|募集状況・空き|お客様の条件|内覧の日時|交渉の結果|駐車場|審査|その他"
      && materialKindsOf("見積書").length === 0 && materialKindsOf(null).length === 0 && materialKindsOf([]).length === 0
      && materialKindsOf(["クリーニング代の明細"]).join() === "見積書" && materialKindsOf(["フリーレントの可否"]).join() === "交渉の結果"
      && materialKindsOf(["入居可能日", "入居時期"]).join("|") === "募集状況・空き|お客様の条件"
      && materialKindsOf(["402号室の床色", "物件名と号室", "管理会社の回答", "西成区の治安"]).join("|") === "物件の資料|物件の特定|確認の結果|周辺の情報"
      && R({ kind: "stuck", on: [fail("q1", "AIX:x", { raw: { reply_mode: "aix" }, brain: { material_missing: ["なにか別の事", "御見積書"] } })], accept: ["返信"], reached: ["SW_A"], reachedMarks: ["mark_a"] }).type === "届いていない:材料:見積書"
      && got.every((k) => names.has(k) || k === "その他");
  })());
t("試すスイッチ: _STAGE を本体にそろえて数える・印ありの数", sheet.switches.n === 2 && sheet.switches.marked === 2);
const lines = reviewLines(sheet).join("\n");
t("短い形: 数・訳・同じ型の行が出る", /比べた 7 問/.test(lines) && /訳: 届いていない 2・順番 1/.test(lines) && /同じ型2回以上/.test(lines));

// ─── 悪い入力 ───
const bad = examReviewOf({ on: { label: "same", rows: [row({ id: "q1" }), row({ id: "q1" }), { ...row({ id: "" }) }] }, off: { label: "same", rows: [row({ id: "q1" })] }, accept: new Map(), switches: [], markOf });
t("悪い入力: 同じ名札・重なる行・id の無い行・試すスイッチが無い を注に出す",
  bad.warnings.some((w) => /同じ名札/.test(w)) && bad.warnings.some((w) => /重なる 1/.test(w)) && bad.warnings.some((w) => /id の無い行 1/.test(w)) && bad.warnings.some((w) => /試すスイッチが無い/.test(w)));
const noMark = examReviewOf({ on: { label: "a", rows: [row({ id: "q3" })] }, off: { label: "b", rows: [row({ id: "q3" })] }, accept: new Map(), switches: ["NO_MARK"], targets: ["q3"], markOf });
t("悪い入力: 試すスイッチに目当ての印が無い時は「届かず」を拾わない（全部が届かずになるのを止める）・注に出す", noMark.byKind.notReached === 0 && noMark.warnings.some((w) => /目当ての印が1つも無い/.test(w)));
const stopped = examReviewOf({ on: { label: "a", rows: on }, off: { label: "b", rows: off }, accept, switches: ["SW_A"], env: { verdict: "differ", tested: ["SW_A"], others: ["SNAP"], run: [], hidden: 0 }, heads: { off: "h", on: "h" }, markOf });
t("悪い入力: 対の env が違う時は拾いが全部 物差しの誤り:対", stopped.picks.length > 0 && stopped.picks.every((p) => p.type === "物差しの誤り:対"));

// ─── 束の注・伏せ ───
t("束の注: 頼みが1本で実際は3本違う → 注（ほかの名前）・同じなら null・頼みが無ければ null",
  /束で比べた/.test(bundleNoteOf(["AIX_CATALOG_DECIDED"], ["AIX_CATALOG_DECIDED", "CHECK_SOURCE_AXIS", "DOC_FACT_AIX", "AIX_CATALOG_DECIDED_STAGE"]) ?? "")
  && /3 本/.test(bundleNoteOf(["AIX_CATALOG_DECIDED"], ["AIX_CATALOG_DECIDED", "CHECK_SOURCE_AXIS", "DOC_FACT_AIX"]) ?? "")
  && bundleNoteOf(["SW_A"], ["SW_A", "SW_A_STAGE"]) === null && bundleNoteOf([], ["SW_A", "SW_B"]) === null);
t("伏せ: 鍵の形の名前は1枚に出さない（拾いのスイッチ・ぶつかりの名前・束の注）",
  maskName("NEAR_MAP_KEY") === "鍵の形の名前" && maskName("SW_A") === "SW_A"
  && (() => { const p = classifyPick(ctx({ on: [fail("q1", "AIX:x", { raw: { reply_mode: "aix" } })], reached: ["NEAR_MAP_KEY", "SW_B"], reachedMarks: ["mark_k", "mark_b"] })); return !JSON.stringify(p).includes("NEAR_MAP_KEY") && p.reason === "組み合わせのぶつかり"; })()
  && !(bundleNoteOf(["SW_A"], ["SW_A", "OTHER_TOKEN_X"]) ?? "").includes("OTHER_TOKEN_X"));

t("書き換えた手の名前: 決まりの名前はそのまま型に・LLM の番は llm・ほかの形は ?・文は型に残さない・無ければ今まで通り",
  (() => {
    const R2 = (trace: unknown) => classifyPick(ctx({ on: [fail("q1", "2段:check", { raw: { reply_mode: "aix" }, trace } as Partial<ReviewRow>)], accept: ["AIX:property_check_result"] }));
    const a = R2({ decision_source_no_aix: "rule:two_stage_promise(check_question)" }), b = R2({ decision_source_no_aix: "llm：返信で確かめる約束" }), c = R2({ decision_source_no_aix: "ほかの文" }), d = R2(null);
    const e = classifyPick(ctx({ on: [fail("q2", "2段:check", { raw: { reply_mode: "auto_reply" }, trace: { decision_source_no_aix: "rule:two_stage_promise(check_question)" } } as Partial<ReviewRow>)], accept: ["返信"] }));
    return a.type === "順番:上書き:rule:two_stage_promise(check_question)" && /aix/.test(a.why ?? "") && /two_stage_promise\(check_question\)/.test(a.why ?? "")
      && e.type === a.type // 元と先が違っても同じ決まりなら同じ型（12/28 の q554 reply→promise と q662 aix→promise）
      && b.type === "順番:上書き:llm" && c.type === "順番:上書き:?" && d.type === "順番:上書き:aix→promise"
      && !JSON.stringify([a, b, c]).includes("返信で確かめる") && !JSON.stringify(c).includes("ほかの文")
      && overrideRuleOf({ id: "q", rep: 1, trace: { decision_source_no_aix: "brain:aix_follows_contract(reply)" } }) === "brain:aix_follows_contract(reply)";
  })());

t("比べに使えない問題: どちらかの回の網の止まり（ブレインの null より先）→ 物差しの誤り・語は残さない・材料より先・1枚の頭に「うち比べに使わない」",
  (() => {
    const nr = (id: string, o: { screenStop?: boolean; brainNull?: boolean }) => ({ id, pass: false, brainNull: !!o.brainNull, screenStop: !!o.screenStop, words: ["審査の語"], reason: null });
    const m = measureDoubtOf([nr("q1", { screenStop: true }), nr("q2", { brainNull: true })], [nr("q1", { brainNull: true }), nr("q3", {}), nr("q4", { screenStop: true })]);
    const p = classifyPick(ctx({ on: [fail("q1", "返信", { brain: { material_missing: ["空き"] } })], accept: ["AIX:x"], measureDoubt: m.get("q1") }));
    const q = classifyPick(ctx({ on: [fail("q2", "返信")], accept: ["AIX:x"], measureDoubt: m.get("q2") }));
    return m.get("q1") === "網の止まり" && m.get("q2") === "ブレインが null" && !m.has("q3") && m.get("q4") === "網の止まり" && measureDoubtOf(null, undefined).size === 0
      && (() => { const sh = examReviewOf({ on: { label: "a", rows: [fail("q1", "返信")] }, off: { label: "b", rows: [row({ id: "q1" })] }, accept: new Map([["q1", ["AIX:x"]]]), switches: [], measureDoubt: m }); return sh.problems.doubt === 1 && /うち比べに使わない 1/.test(reviewLines(sh)[0]) && sh.picks[0]?.type === "物差しの誤り:網の止まり"; })()
      && p.type === "物差しの誤り:網の止まり" && q.type === "物差しの誤り:ブレインが null" && !JSON.stringify([p, q]).includes("審査の語");
  })());

t("片方だけ材料の欠け（matmiss）: 欠けの数が off と on で違う問題だけ・同じ数は入れない・0 と無いは同じ・控えが片方でも無い／byProblem が無い・配列・数でない値は空・型は 物差しの誤り:片方だけ材料の欠け（材料より先）",
  (() => {
    const mm = (bp: unknown) => ({ at: "x", day: "2026-12-29", skip: 0, keyed: { match_conductor_focus: 3 }, byProblem: bp });
    const m = matMissDoubtOf(mm({ q1: 2, q2: 1, q3: 0, q5: "x" }), mm({ q2: 1, q4: 3, q6: 0 }));
    const p = classifyPick(ctx({ on: [fail("q1", "返信", { brain: { material_missing: ["空き"] } })], accept: ["AIX:x"], measureDoubt: m.get("q1") }));
    const sh = examReviewOf({ on: { label: "a", rows: [fail("q1", "返信")] }, off: { label: "b", rows: [row({ id: "q1" })] }, accept: new Map([["q1", ["AIX:x"]]]), switches: [], measureDoubt: m });
    return m.get("q1") === "片方だけ材料の欠け" && !m.has("q2") && !m.has("q3") && m.get("q4") === "片方だけ材料の欠け" && !m.has("q5") && !m.has("q6") && m.size === 2
      && matMissDoubtOf(mm({ q1: 2 }), null).size === 0 && matMissDoubtOf(undefined, mm({ q1: 2 })).size === 0
      && matMissDoubtOf({ at: "x" }, mm({ q1: 2 })).size === 0 && matMissDoubtOf(mm([1, 2]), mm({ q1: 2 })).size === 0
      && matMissDoubtOf(mm({ q1: 2 }), mm({ q1: 2 })).size === 0 && matMissDoubtOf(mm({ "": 2 }), mm({})).size === 0
      && p.type === "物差しの誤り:片方だけ材料の欠け" && /片方の脚だけ材料が無い/.test(p.why)
      && sh.problems.doubt === 1 && sh.picks[0]?.type === "物差しの誤り:片方だけ材料の欠け";
  })());
t("材料の差の印と控えの食い違い（#1938 の見張り）: matGap>0 で byProblem に欠けの無い行だけ数える・欠けのある問題・印 0・失敗の行・id の無い行は数えない・控えが無い／byProblem が無い・配列は null",
  (() => {
    const mm = (bp: unknown) => ({ at: "x", byProblem: bp });
    const rs: ReviewRow[] = [
      row({ id: "q1", matGap: 2 }), row({ id: "q1", rep: 2, matGap: 1 }), // 控えに欠けあり＝合っている
      row({ id: "q2", matGap: 1 }), row({ id: "q2", rep: 2, matGap: 3 }), // 控えに無い＝食い違い 2行・1問
      row({ id: "q3", matGap: 0 }), row({ id: "q4" }), // 印 0・印なし
      row({ id: "q5", matGap: 1, error: "timeout" }), // 失敗の行
      row({ id: "", matGap: 1 }), // id なし
      row({ id: "q6", matGap: 1 }), // 控えの値が 0
      row({ id: "q7", matGap: 1 }), // 控えの値が数でない
    ];
    const x = matGapMismatchOf(rs, mm({ q1: 2, q5: 0, q6: 0, q7: "x" }));
    return x?.rows === 4 && x.ids.join() === "q2,q6,q7"
      && matGapMismatchOf(rs, mm({ q1: 1, q2: 1, q6: 1, q7: 1 }))?.rows === 0
      && matGapMismatchOf(rs, null) === null && matGapMismatchOf(rs, { at: "x" }) === null && matGapMismatchOf(rs, mm([1])) === null && matGapMismatchOf(rs, "壊れ") === null
      && matGapMismatchOf([], mm({}))?.rows === 0;
  })());

// ─── 流れの点検の事実（#2079 の線「試験が終わるたびに1枚が出る」）: 追いつきと同じ組み方で、1枚が無い・答案より古い対だけ ───
t("1枚の無い対（reviewGapsOf）: 係が両方終えた対で1枚が無い・答案より古い対だけ・新しい1枚は数えない・流れ中と相手の無い名札は数だけ・日の外と「.」の控えは見ない",
  (() => {
    const root = mkdtempSync(join(tmpdir(), "exam-review-gaps-"));
    try {
      const res = join(root, "results"), cache = join(root, "cache"), q = join(cache, "exam-queue", "results"), rv = join(cache, "exam-review");
      for (const d of [res, q, rv]) mkdirSync(d, { recursive: true });
      const NOW = Date.parse("2026-12-30T12:00:00Z");
      const put = (f: string, minsAgo: number) => { writeFileSync(f, "{}\n"); const s = (NOW - minsAgo * 60_000) / 1000; utimesSync(f, s, s); };
      const pair = (x: string, on: number, off: number, jobOn: number | null, jobOff: number | null, sheet: number | null) => {
        put(join(res, `${x}-on-1230.jsonl`), on); put(join(res, `${x}-off-1230.jsonl`), off);
        if (jobOn !== null) put(join(q, `${x}-on-1230.json`), jobOn);
        if (jobOff !== null) put(join(q, `${x}-off-1230.json`), jobOff);
        if (sheet !== null) put(join(rv, `${x}-on-1230.json`), sheet);
      };
      pair("aa", 60, 90, 59, 89, 120); // 1枚が答案より古い＝無いに数える（古い）
      pair("bb", 60, 90, 59, 89, 10); // 1枚が新しい＝数えない
      pair("cc", 60, 5, 59, null, null); // off の頼みが流れ中＝数だけ
      pair("dd", 30, 40, 29, 39, null); // 1枚が無い
      put(join(res, "ee-off-1230.jsonl"), 30); // 相手の無い名札＝数だけ
      put(join(res, "aa-on-1230.base-snap.jsonl"), 1); // 控えの名札は答案でない
      for (const s of ["on", "off"]) { put(join(res, `ff-${s}-1227.jsonl`), 3 * 1440); put(join(q, `ff-${s}-1227.json`), 3 * 1440); } // 2日の外
      const g = reviewGapsOf(res, cache, 2, NOW);
      const by = (on: string) => g.gaps.find((x) => x.on === on);
      return g.pairs === 4 && g.running === 1 && g.lone === 1 && g.days === 2 && g.at === new Date(NOW).toISOString()
        && g.gaps.map((x) => x.on).sort().join() === "aa-on-1230,dd-on-1230"
        && by("aa-on-1230")?.sheetAt === new Date(NOW - 120 * 60_000).toISOString() && by("aa-on-1230")?.newestAt === new Date(NOW - 59 * 60_000).toISOString()
        && by("dd-on-1230")?.sheetAt === null && by("dd-on-1230")?.newestAt === new Date(NOW - 29 * 60_000).toISOString()
        && reviewGapsOf(res, cache, 4, NOW).pairs === 5;
    } finally { rmSync(root, { recursive: true, force: true }); }
  })());

// ─── 流れの点検の事実（#2079 の線③「同じ型が2回以上の物は柱の子の台帳の行になる」）: 型の字と家・最後に出た時刻・覆う行 ───
t("型の家（reviewTypeFamiliesOf）: 「<頭>:*」の頭だけ・前の句読点と・で切る・家の無い字と空は空",
  reviewTypeFamiliesOf("（届いていない:材料:*・31問）").join() === "届いていない:材料"
  && reviewTypeFamiliesOf("振り返りの型: 土台が足りない:不足→人へ:*（20問）").join() === "土台が足りない:不足→人へ"
  && reviewTypeFamiliesOf("31問・届いていない:材料:* と 順番:* の2つ").join("|") === "届いていない:材料|順番"
  && reviewTypeFamiliesOf("土台が足りない:判断 18").length === 0 && reviewTypeFamiliesOf(null).length === 0 && reviewTypeFamiliesOf("").length === 0);
t("型の字（reviewTypeHit）: 字そのもの（終わり・後ろが型の続きでない）か家・長い型の頭だけ（後ろが「:」「(」）は名指さない・空は外れ",
  reviewTypeHit("振り返りの型: 土台が足りない:判断 18（q701）", "土台が足りない:判断") && reviewTypeHit("物差しの誤り:揺れ", "物差しの誤り:揺れ")
  && !reviewTypeHit("順番:上書き:rule:two_stage_promise(x)", "順番:上書き") && !reviewTypeHit("順番:上書き:rule:two_stage_promise(pickup_unless_ack)", "順番:上書き:rule:two_stage_promise")
  && reviewTypeHit("順番:上書き:rule:two_stage_promise(pickup_unless_ack) が探す約束", "順番:上書き:rule:two_stage_promise(pickup_unless_ack)")
  && reviewTypeHit("（届いていない:材料:*・31問）", "届いていない:材料:見積書") && !reviewTypeHit("（届いていない:材料:*・31問）", "届いていない:材料") && reviewTypeHit("届いていない:*", "届いていない:材料:見積書")
  && !reviewTypeHit("", "x") && !reviewTypeHit("x", "") && !reviewTypeHit(null, "x"));
t("最後に出た時刻と初めて出た時刻（reviewTypesSeenOf）: 型ごとに対の一番新しい時刻の最大と最小・数は束ねと同じ・時刻の無い対は時刻に使わない",
  (() => {
    const T1 = Date.parse("2026-12-29T10:00:00Z"), T2 = Date.parse("2026-12-30T10:00:00Z");
    const ty = (type: string, n: number) => ({ type, reason: "順番" as const, n, ids: ["q1"] });
    const s = reviewTypesSeenOf([{ at: T1, sheet: { types: [ty("順番:統括", 2), ty("順番:a", 1)] } }, { at: T2, sheet: { types: [ty("順番:統括", 3)] } }, { at: 0, sheet: { types: [ty("順番:b", 4)] } }]);
    const by = (k: string) => s.find((x) => x.type === k);
    return by("順番:統括")?.n === 5 && by("順番:統括")?.pairs === 2 && by("順番:統括")?.lastAt === new Date(T2).toISOString()
      && by("順番:a")?.lastAt === new Date(T1).toISOString() && by("順番:b")?.lastAt === null && by("順番:b")?.n === 4 && s[0].type === "順番:統括"
      && by("順番:統括")?.firstAt === new Date(T1).toISOString() && by("順番:a")?.firstAt === new Date(T1).toISOString() && by("順番:b")?.firstAt === null; // 初めて出た時刻＝型の出た対の一番早い時刻（線④の基準）
  })());
t("覆う行（reviewTypeLinksOf）: 開いた行の字か家＝行あり・#2079 の字は覆わない・済み／on は閉じた時刻が最後に出た後だけ・dropped は覆わない・入れないの1行は数だけ（その1行は覆いに数えない）・線の下は数えない",
  (() => {
    const LAST = "2026-12-30T10:00:00.000Z", BEFORE = "2026-12-29T10:00:00.000Z", AFTER = "2026-12-30T12:00:00.000Z";
    const s = (type: string, n: number, lastAt: string | null = LAST) => ({ type, reason: "順番" as const, n, pairs: 2, ids: ["q1"], lastAt });
    const seen = [
      s("土台が足りない:判断", 18), s("届いていない:材料:見積書", 2), s("順番:統括", 5), s("物差しの誤り:揺れ", 3), s("物差しの誤り:正解が変わった", 2),
      s("順番:上書き:brain:aix_follows_contract(reply)", 5), s("分けられない:絞れない", 8), s("土台が足りない:文", 1), s("土台が足りない:不足→人へ:見積書", 2), s("順番:上書き:rule:x", 2),
    ];
    const rows = [
      { id: 1649, stage: "testing", title: "書き手の札", next_step: "振り返りの型: 土台が足りない:判断 18（q701）" },
      { id: 2124, stage: "todo", title: "振り返りの1枚の同じ型（8日）: （届いていない:材料:*・31問）", next_step: null },
      { id: 2079, stage: "building", title: "振り返り", next_step: "順番:統括 5\n振り返りの型: 物差しの誤り:揺れ は入れない（揺れは --reps で見る）\n土台が足りない:文 1" },
      { id: 900, stage: "done", title: "正解の照らし直し", next_step: "物差しの誤り:正解が変わった", done_at: AFTER },
      { id: 901, stage: "done", title: "aix_follows_contract", next_step: "順番:上書き:brain:aix_follows_contract(reply) を直した", done_at: BEFORE },
      { id: 902, stage: "dropped", title: "分けられない:絞れない の二分", next_step: null },
      { id: 903, stage: "todo", title: "内覧の材料", next_step: "振り返りの型: 土台が足りない:不足→人へ:見積書 は見送り（会話に無い）" },
      { id: 904, stage: "on", title: "上書きの決まり", next_step: "順番:上書き:rule:x", done_at: null, progress_at: AFTER },
    ];
    const r = reviewTypeLinksOf(seen, rows);
    const names = (xs: Array<{ type: string }>) => xs.map((x) => x.type).sort().join("|");
    const rowsOf = (k: string) => [...r.linked, ...r.decided].find((x) => x.type === k)?.rows.join();
    return r.types === 9
      && names(r.linked) === ["土台が足りない:判断", "届いていない:材料:見積書", "物差しの誤り:正解が変わった", "順番:上書き:rule:x"].sort().join("|")
      && names(r.decided) === ["物差しの誤り:揺れ", "土台が足りない:不足→人へ:見積書"].sort().join("|")
      && names(r.unlinked) === ["順番:統括", "順番:上書き:brain:aix_follows_contract(reply)", "分けられない:絞れない"].sort().join("|")
      && rowsOf("土台が足りない:判断") === "1649" && rowsOf("届いていない:材料:見積書") === "2124" && rowsOf("物差しの誤り:揺れ") === "2079" && rowsOf("土台が足りない:不足→人へ:見積書") === "903"
      && r.unlinked.every((x) => x.rows.length === 0) && r.linked.find((x) => x.type === "土台が足りない:判断")?.lastAt === LAST
      && reviewTypeLinksOf(seen, rows, { minN: 1 }).types === 10 && reviewTypeLinksOf(seen, rows, { selfId: 0 }).linked.some((x) => x.type === "順番:統括")
      && reviewTypeLinksOf([s("順番:上書き:brain:aix_follows_contract(reply)", 5, null)], rows).unlinked.length === 1 // 最後に出た時刻が読めない型は、済みの行で覆わない
      && reviewTypeLinksOf([], rows).types === 0 && reviewTypeLinksOf(seen, []).unlinked.length === 9
      && REVIEW_TYPE_MIN_N === 2 && REVIEW_TYPE_SELF_ITEM === 2079 && REVIEW_TYPE_DAYS === 7;
  })());
t("7日の対の1枚（reviewSheetsOf）: 係が両方終えた対の1枚だけ・時刻は対の答案と頼みの一番新しい物・1枚の無い対と流れ中は入れない・読めない1枚は数えない・名札は全部の対",
  (() => {
    const root = mkdtempSync(join(tmpdir(), "exam-review-sheets-"));
    try {
      const res = join(root, "results"), cache = join(root, "cache"), q = join(cache, "exam-queue", "results"), rv = join(cache, "exam-review");
      for (const d of [res, q, rv]) mkdirSync(d, { recursive: true });
      const NOW = Date.parse("2026-12-30T12:00:00Z");
      const put = (f: string, minsAgo: number, body = "{}\n") => { writeFileSync(f, body); const x = (NOW - minsAgo * 60_000) / 1000; utimesSync(f, x, x); };
      const sheet = (types: Array<{ type: string; n: number }>) => JSON.stringify({ on: "x", off: "y", types: types.map((t) => ({ ...t, reason: "順番", ids: ["q1"] })) });
      const pair = (x: string, on: number, off: number, jobOn: number | null, jobOff: number | null, body: string | null) => {
        put(join(res, `${x}-on-1230.jsonl`), on); put(join(res, `${x}-off-1230.jsonl`), off);
        if (jobOn !== null) put(join(q, `${x}-on-1230.json`), jobOn);
        if (jobOff !== null) put(join(q, `${x}-off-1230.json`), jobOff);
        if (body !== null) put(join(rv, `${x}-on-1230.json`), 1, body);
      };
      pair("aa", 60, 90, 59, 89, sheet([{ type: "順番:統括", n: 2 }])); // 1枚あり
      pair("bb", 30, 40, 29, 39, null); // 1枚が無い＝入れない
      pair("cc", 60, 5, 59, null, sheet([{ type: "順番:統括", n: 9 }])); // off の頼みが流れ中＝入れない
      pair("dd", 20, 25, 19, 24, "{壊れ"); // 読めない1枚＝数えない
      const g = reviewSheetsOf(res, cache, 7, NOW);
      return g.pairs.slice().sort().join() === "aa-on-1230,bb-on-1230,cc-on-1230,dd-on-1230" && g.sheets.length === 1 && g.sheets[0].on === "aa-on-1230"
        && g.sheets[0].at === NOW - 59 * 60_000 && g.sheets[0].sheet.types?.[0]?.type === "順番:統括";
    } finally { rmSync(root, { recursive: true, force: true }); }
  })());
// 2026-12-30 統括役（#2079 の線④「その行から既定 off の案が次の試験で比べられる（7日で1本以上）」）
t("比べられた案（reviewTypeTriedOf）: 型の行と子の行（parent_id）の名札・型が初めて出た対より後の試験だけ（行の型の一番早い時刻・子は親の型も）・初めての時刻の読めない行は数えない・tsc／merge の名札と係の runner は数えない・窓の外と先の時刻と終わりの読めない名札は数えない・行ごとに一番新しい1つ・新しい順・型の行が無ければ 0",
  (() => {
    const NOW = Date.parse("2026-12-30T12:00:00Z"), H = 3_600_000, D = 86_400_000;
    const done: Record<string, { at: number; runner?: string | null }> = {
      "aa-on-1229": { at: NOW - 2 * D, runner: "cmd" }, "tsc-bundle-1230a": { at: NOW - 30 * 60_000 }, "merge-1230": { at: NOW - H }, // 係の runner が無くても、名札の頭が tsc・merge なら数えない
      "bb-on-1230": { at: NOW - H, runner: "tsc-remote" }, // 名札の頭が普通でも、係の runner が型の点検なら数えない
      "cc-on-1228": { at: NOW - 3 * D, runner: "cmd" }, "cc-on-1230": { at: NOW - H, runner: null },
      "dd-on-1230": { at: NOW - H }, "ee-on-1230": { at: NOW - H },
      "ff-old": { at: NOW - 8 * D }, "ff-future": { at: NOW + 2 * H }, "ff-nan": { at: Number.NaN },
      "gg-skew": { at: NOW + 30_000, runner: "cmd" }, // 時計の揺れ（1分の内）は数える
      "hh-on-1227": { at: NOW - 3 * D, runner: "cmd" }, "kk-eq": { at: NOW - 2.5 * D, runner: "cmd" }, // 型 A が初めて出た時刻より前と同じ時刻＝次の試験でない
      "jj-on-1226": { at: NOW - 3.5 * D, runner: "cmd" }, // 型 B（行 11 の一番早い型）の後・型 A の前＝行 11 では数える
      "ii-on-1230": { at: NOW - H, runner: "cmd" },
    };
    const finished = (l: string) => done[l] ?? null;
    const iso = (ms: number) => new Date(ms).toISOString();
    const ty = (type: string, rows: number[], firstAt: string | null) => ({ type, reason: "順番" as const, n: 2, pairs: 1, ids: ["q1"], lastAt: null, firstAt, rows });
    const links = { linked: [ty("A", [10, 11], iso(NOW - 2.5 * D)), ty("B", [11], iso(NOW - 4 * D)), ty("C", [19], null)] };
    const rows = [
      { id: 10, exam_labels: ["aa-on-1229", "tsc-bundle-1230a"] },
      { id: 11, exam_labels: ["merge-1230", "bb-on-1230", "jj-on-1226"] },
      { id: 12, parent_id: 10, exam_labels: ["cc-on-1228", "cc-on-1230"] },
      { id: 13, parent_id: 99, exam_labels: ["dd-on-1230"] }, // 型の行の子でない
      { id: 14, exam_labels: ["ee-on-1230"] }, // 型の行でない
      { id: 15, parent_id: 11, exam_labels: ["ff-old", "ff-future", "ff-nan", "ff-none", " "] },
      { id: 16, parent_id: 11, exam_labels: ["gg-skew"] },
      { id: 17, parent_id: 10, exam_labels: null },
      { id: 18, parent_id: 10, exam_labels: ["hh-on-1227", "kk-eq"] },
      { id: 19, exam_labels: ["ii-on-1230"] }, // 型 C は初めて出た時刻が読めない
    ];
    const r = reviewTypeTriedOf(links, rows, finished, NOW);
    const d1 = reviewTypeTriedOf(links, rows, finished, NOW, 1);
    const noFirst = reviewTypeTriedOf({ linked: links.linked.map((x) => ({ ...x, firstAt: undefined })) }, rows, finished, NOW);
    return r.rows === 8 && r.tried.map((x) => `${x.id}:${x.label}`).join() === "16:gg-skew,12:cc-on-1230,10:aa-on-1229,11:jj-on-1226"
      && r.tried[1].at === iso(NOW - H)
      && d1.tried.map((x) => x.id).join() === "16,12" // 1日の窓なら 2日前の名札は外
      && noFirst.rows === 8 && noFirst.tried.length === 0 // 初めての時刻の無い古い事実は甘くしない
      && reviewTypeTriedOf({ linked: [] }, rows, finished, NOW).rows === 0 && reviewTypeTriedOf({ linked: [] }, rows, finished, NOW).tried.length === 0
      && reviewTypeTriedOf(links, rows, () => null, NOW).tried.length === 0 && reviewTypeTriedOf(links, [], finished, NOW).rows === 0
      && REVIEW_TRIED_SKIP_RUNNERS.has("tsc-remote") && REVIEW_TRIED_SKIP_RUNNERS.has("merge") && !REVIEW_TRIED_SKIP_RUNNERS.has("cmd");
  })());

// ─── 追いつき: 名札→対・型の束ね ───
t("対の名札: rt は部分ごと（係の頼みは部分を外す）・X-on-Y と X-off-Y・部分の無い rt と on/off の無い名札と字が2つの名札は対にしない",
  JSON.stringify(pairSideOf("rt-on-1228-m")) === JSON.stringify({ side: "on", partner: "rt-main-1228-m", job: "rt-on-1228", partnerJob: "rt-main-1228" })
  && pairSideOf("rt-main-1224r-a")?.partner === "rt-on-1224r-a" && pairSideOf("rt-main-1224r-a")?.job === "rt-main-1224r"
  && pairSideOf("nmk1890s-on-1230")?.partner === "nmk1890s-off-1230" && pairSideOf("cat1943e-off")?.side === "off"
  && pairSideOf("rt-on-1228") === null && pairSideOf("frs-2026-12-27") === null && pairSideOf("x-on-off") === null && pairSideOf("n1933-offb-1227") === null);
t("対: 係が両方終えた対だけ流れ済み・片方の答案が無くても係が終えていれば対（注付きで書く）・相手の無い名札は lone",
  (() => {
    const fin = new Set(["rt-on-1229", "rt-main-1229", "cat1943e-on", "cat1943e-off", "nmk1890s-off-1230", "solo-on-1"]);
    const r = reviewPairsOf(["rt-main-1229-m", "rt-main-1229-a", "cat1943e-on", "cat1943e-off", "nmk1890s-off-1230", "nmk1890s-on-1230", "solo-on-1", "frs-x"], fin);
    const by = new Map(r.pairs.map((p) => [p.on, p]));
    return r.pairs.length === 4 && by.get("rt-on-1229-m")?.off === "rt-main-1229-m" && by.get("rt-on-1229-m")?.running === false
      && by.get("rt-on-1229-a")?.onJob === "rt-on-1229" && by.get("cat1943e-on")?.running === false && by.get("nmk1890s-on-1230")?.running === true
      && r.lone.join() === "solo-on-1";
  })());
t("対: 係がまだ終えていない片側（待ち）は running・相手の答案も係の結果も無ければ lone・悪い名札（空・null）は無視",
  (() => { const r = reviewPairsOf(["a-on", "b-off", "", null as unknown as string], new Set(["a-on"])); return r.pairs.length === 0 && r.lone.join() === "a-on,b-off"; })()
  && reviewPairsOf(["a-on", "a-off"], new Set(["a-on"])).pairs[0]?.running === true);
t("比べの元の名札: {commit, cfg} → main-<版の7字>-<設定>（係の baseLabelOf と同じ）・欠け・空・字でない物は null",
  baselineLabelOf({ commit: "bb2c6b5f00d1", cfg: "ec948c3dad" }) === "main-bb2c6b5-ec948c3dad"
  && baselineLabelOf({ commit: "bb2c6b5" }) === null && baselineLabelOf({ commit: " ", cfg: "x" }) === null
  && baselineLabelOf({ commit: 12, cfg: "x" }) === null && baselineLabelOf(null) === null && baselineLabelOf("main-x") === null);
t("対: 名前の相手の無い on は係の比べの元（呼ぶ側が答案のある元を返す・写しが先）と組む・元が無ければ lone・off は元と組まない・名前の相手が先・元は何本の on とも組める",
  (() => {
    // 呼ぶ側の baseOf は答案のある元だけを返す（x-on は元の答案が無い＝null）
    const base: Record<string, string> = { "srdc-on-1223b": "srdc-on-1223b.base-snap", "voa-on-1223b": "main-bb2c6b5-ec948c3dad", "tml-off-1227b": "main-bb2c6b5-ec948c3dad", "cat-on": "main-bb2c6b5-ec948c3dad" };
    const baseOf = (l: string) => base[l] ?? null;
    const r = reviewPairsOf(["srdc-on-1223b", "voa-on-1223b", "main-bb2c6b5-ec948c3dad", "x-on", "tml-off-1227b", "cat-on", "cat-off"], new Set(["srdc-on-1223b", "cat-on", "cat-off"]), baseOf);
    const by = new Map(r.pairs.map((p) => [p.on, p]));
    return by.get("srdc-on-1223b")?.off === "srdc-on-1223b.base-snap" && by.get("srdc-on-1223b")?.running === false
      && by.get("voa-on-1223b")?.off === "main-bb2c6b5-ec948c3dad" && by.get("voa-on-1223b")?.running === true
      && by.get("cat-on")?.off === "cat-off" && r.pairs.length === 3
      && r.lone.join() === "tml-off-1227b,x-on";
  })());
t("試すスイッチの決める順: --switch → 晩の組の控え → 頼みの env の違い → 写しの env の違い → 片方の写しが無い時だけ頼みの switch → meta の違い",
  (() => {
    const base = { given: [] as string[], noteOn: null as string[] | null, jobSw: [] as string[], actualSw: null as string[] | null, declared: ["SW_A"], metaMissing: false, metaDiff: () => ["M1", "M2"] };
    const a = testedSwitchesOf({ ...base, given: ["SW_G"] }), b = testedSwitchesOf({ ...base, noteOn: ["SW_N"] }), c = testedSwitchesOf({ ...base, jobSw: ["SW_J"] });
    const d = testedSwitchesOf({ ...base, actualSw: ["SW_X"] }), e = testedSwitchesOf({ ...base, metaMissing: true }), f = testedSwitchesOf(base), g = testedSwitchesOf({ ...base, metaMissing: true, declared: [] });
    return a.from === "--switch" && a.tested.join() === "SW_G,SW_G_STAGE" && b.from === "晩の組の控え" && b.tested.join() === "SW_N,SW_N_STAGE"
      && c.from === "係の頼みの env の違い" && c.tested.join() === "SW_J,SW_J_STAGE" && d.from === "off と on の写しの env の違い" && d.tested.join() === "SW_X"
      && e.from.startsWith("係の頼みの switch") && e.tested.join() === "SW_A,SW_A_STAGE"
      && f.from === "meta.switches の違い" && f.tested.join() === "M1,M2" && g.from === "meta.switches の違い";
  })());
t("試すスイッチの決める順: 晩の組の控えが空の一覧でも控えを使う（今までと同じ）・先の段があれば meta の違いは読まない",
  (() => { let read = 0; const r = testedSwitchesOf({ given: [], noteOn: [], jobSw: ["SW_J"], actualSw: null, declared: [], metaMissing: true, metaDiff: () => { read++; return []; } }); return r.from === "晩の組の控え" && r.tested.length === 0 && read === 0; })());
t("試すスイッチの決める順: 全部の段がある時は上の段が勝つ（1段ずつ外すと次の段に下りる）",
  (() => {
    const all = { given: ["G"], noteOn: ["N"] as string[] | null, jobSw: ["J"], actualSw: ["X"] as string[] | null, declared: ["D"], metaMissing: true, metaDiff: () => ["M"] };
    const seq = [
      testedSwitchesOf(all).tested[0], testedSwitchesOf({ ...all, given: [] }).tested[0], testedSwitchesOf({ ...all, given: [], noteOn: null }).tested[0],
      testedSwitchesOf({ ...all, given: [], noteOn: null, jobSw: [] }).tested[0], testedSwitchesOf({ ...all, given: [], noteOn: null, jobSw: [], actualSw: null }).tested[0],
      testedSwitchesOf({ ...all, given: [], noteOn: null, jobSw: [], actualSw: [], declared: [] }).tested[0],
    ];
    return seq.join() === "G,N,J,X,D,M";
  })());
t("対: 「.」の入った名札（.base-snap などの控え）は数えない・元と同じ名札の on は組まない",
  (() => { const r = reviewPairsOf(["srdc-on-1223b.base-snap", "a-on"], new Set(["a-on"]), () => "a-on"); return r.pairs.length === 0 && r.lone.join() === "a-on"; })());
t("型の束ね: 対をまたいで同じ型の数と対の数を足す・id は重ねず8つまで・多い順・型の無い1枚と壊れた型は飛ばす",
  (() => {
    const c = crossTypesOf([
      { types: [{ type: "土台が足りない:判断", reason: "土台が足りない", n: 12, ids: ["q1", "q2"] }, { type: "順番:上書き:aix→promise", reason: "順番", n: 2, ids: ["q3", "q4"] }] },
      { types: [{ type: "土台が足りない:判断", reason: "土台が足りない", n: 3, ids: ["q2", "q5"] }, { type: "", reason: "順番", n: 9, ids: [] }] },
      { types: null }, {},
    ]);
    return c.length === 2 && c[0].type === "土台が足りない:判断" && c[0].n === 15 && c[0].pairs === 2 && c[0].ids.join() === "q1,q2,q5" && c[1].pairs === 1;
  })());

t("係の頼みの env の違い: スイッチの形の名前と回の設定に分ける・頼みごとの止めのファイルは見ない・片側が無い時は null",
  JSON.stringify(jobEnvDiffOf({ LLM_TEST_MODE: "deepseek-all", EXAM_STOP_FILE: "a" }, { LLM_TEST_MODE: "deepseek-all", EXAM_STOP_FILE: "b", NEAR_MAP_KEY: "on" })) === JSON.stringify({ switches: ["NEAR_MAP_KEY"], run: [] })
  && JSON.stringify(jobEnvDiffOf({ EXAM_BRAIN_PROVIDER: "openai", SW_A: "on" }, { EXAM_BRAIN_PROVIDER: "deepseek", SW_A: "on", lower_x: "1" })) === JSON.stringify({ switches: [], run: ["EXAM_BRAIN_PROVIDER"] })
  && jobEnvDiffOf(null, {}) === null && jobEnvDiffOf({}, undefined) === null);

t("写しに無いスイッチ: 頼みの env で違う → same（止めない）・頼みでも違わない → 止める・頼みが読めない → unknown・写しにある時と switch_same 以外は今まで通り",
  (() => {
    const side = { pairs: { SCREENING_STATIC_TEXTS_EXTRA: "x" }, switches: { PICKUP_ORDER_ANALYZED_FIRST: "on" }, run: { model: "m" } };
    const ss = { verdict: "switch_same" as const, tested: ["NEAR_MAP_KEY"], others: [], run: [], hidden: 0 };
    const t2 = ["NEAR_MAP_KEY", "NEAR_MAP_KEY_STAGE"];
    const a = envWithJobOf(ss, side, side, t2, { switches: ["NEAR_MAP_KEY"] });
    const b = envWithJobOf(ss, side, side, t2, { switches: [] });
    const c = envWithJobOf(ss, side, side, t2, null);
    const d = envWithJobOf(ss, side, side, ["PICKUP_ORDER_ANALYZED_FIRST"], { switches: ["PICKUP_ORDER_ANALYZED_FIRST"] });
    const e = envWithJobOf({ ...ss, verdict: "differ" }, side, side, t2, { switches: ["NEAR_MAP_KEY"] });
    return a.env?.verdict === "same" && a.testedDiff === 1 && !String(a.note).includes("NEAR_MAP_KEY")
      && b.env?.verdict === "switch_same" && b.testedDiff === 0
      && c.env?.verdict === "unknown" && /確かめられない/.test(String(c.note))
      && d.env?.verdict === "switch_same" && d.note === null && e.env?.verdict === "differ" && e.note === null
      && !sheetMeasureOf(a.env, { off: "h", on: "h" }).stop && !!sheetMeasureOf(b.env, { off: "h", on: "h" }, null, b.testedDiff).stop && !sheetMeasureOf(c.env, { off: "h", on: "h" }).stop;
  })());

// ─── 竹内さんの基準（参考の問題・12/30 16時台: 8日の「土台が足りない:判断」56 のうち 36 が正解の元の参考の問題だった） ───
t("疑いのまとめ: 先に渡した訳が勝つ・空の id と空の訳は入れない",
  (() => {
    const m = mergeDoubts(new Map([["q1", "網の止まり"]]), new Map([["q1", "参考の問題"], ["q2", "参考の問題"], ["", "参考の問題"]]), new Map([["q2", "片方だけ材料の欠け"], ["q3", "片方だけ材料の欠け"], ["q4", ""]]));
    return m.get("q1") === "網の止まり" && m.get("q2") === "参考の問題" && m.get("q3") === "片方だけ材料の欠け" && !m.has("") && !m.has("q4") && m.size === 3;
  })());
t("竹内さんの基準: 正解の元が従業員の送信・分からない＝参考・竹内さんの送信と決め・札なし・印違い・正解の元なしは入れない・off と表の読めない時は空で訳を出す",
  (() => {
    const P = ["q1", "q2", "q3", "q4", "q5", "q6", "q7"].map((id) => ({ id, accept: ["返信"] }));
    const L = (p: { id: string }, answerFrom: string | null, hash = writerLabelHash(p)) => ({ hash, how: "staff_writer", writer: "x", ...(answerFrom ? { answerFrom } : {}) });
    const labels = { version: 2, builtAt: "2026-12-29T13:27:00Z", labels: { q1: L(P[0], "employee_send"), q2: L(P[1], "unknown"), q3: L(P[2], "takeuchi_send"), q4: L(P[3], "owner_decision"), q5: L(P[4], "employee_send", "deadbeef0000"), q7: L(P[6], null) } };
    const r = ownerRefDoubtOf(JSON.stringify(P), JSON.stringify(labels), {});
    const off = ownerRefDoubtOf(JSON.stringify(P), JSON.stringify(labels), { AUTO_STAGE_OWNER_STANDARD: "off" });
    const broken = ownerRefDoubtOf(JSON.stringify(P), "{壊れ", {});
    const wrap = ownerRefDoubtOf(JSON.stringify({ problems: P }), JSON.stringify(labels), {});
    return r.ref.get("q1") === "参考の問題" && r.ref.get("q2") === "参考の問題" && !r.ref.has("q3") && !r.ref.has("q4") && !r.ref.has("q5") && !r.ref.has("q6") && !r.ref.has("q7") && r.ref.size === 2
      && /数える 2・参考 2・今まで通り 3（札なし 1・印が違う 1・正解の元なし 1）/.test(r.note) && /札 2026-12-29T13:27/.test(r.note)
      && off.ref.size === 0 && /AUTO_STAGE_OWNER_STANDARD=off/.test(off.note) && broken.ref.size === 0 && /読めない/.test(broken.note) && wrap.ref.size === 2
      && ownerRefDoubtOf(null, JSON.stringify(labels), {}).ref.size === 0 && ownerRefDoubtOf("{壊れ", JSON.stringify(labels), {}).ref.size === 0;
  })());
t("参考の問題の1枚: 物差しの誤り:参考の問題・訳に c6366918・比べに使わない数と頭の字に入る",
  (() => {
    const p = classifyPick({ id: "q1", kind: "stuck", on: [fail("q1", "返信")], off: [fail("q1", "返信")], accept: ["AIX:x"], switches: ["SW_A"], reached: ["SW_A"], reachedMarks: ["mark_a"], measureDoubt: "参考の問題", markOf });
    const sh = examReviewOf({ on: { label: "a-on", rows: [fail("q1", "AIX:x")] }, off: { label: "a-off", rows: [row({ id: "q1" })] }, accept: new Map([["q1", ["返信"]]]), switches: ["SW_A"], measureDoubt: new Map([["q1", "参考の問題"]]), markOf });
    return p.type === "物差しの誤り:参考の問題" && /c6366918/.test(p.why) && sh.problems.doubt === 1 && /参考の問題/.test(reviewLines(sh)[0]) && sh.picks[0]?.type === "物差しの誤り:参考の問題";
  })());

// ─── (C) AIX の種類の上書き・(F) 採点の後に正解が変わった（12/30 夕・W1 #2125 の (C)(F)） ───
const rawAix = (aix: unknown, cp: unknown = null) => ({ reply_mode: "aix", aix, check_pattern: cp } as ReviewRow["raw"]);
t("(C) 生の答えの AIX の符号: aix の欄の鍵とピッカーを採点と同じ形に・鍵の形でない文・AIX でない番は照らさない・ピッカーが文なら種類だけ",
  rawAixCodeOf(rawAix("property_check_result", "floor_color"))?.label === "AIX:property_check_result/floor_color"
  && rawAixCodeOf(rawAix("viewing_invite"))?.label === "AIX:viewing_invite"
  && rawAixCodeOf(rawAix("物件の確認をお願いします")) === null && rawAixCodeOf(rawAix("")) === null && rawAixCodeOf({ reply_mode: "auto_reply", aix: "viewing_invite" }) === null && rawAixCodeOf(null) === null
  && rawAixCodeOf(rawAix("property_check_result", "床の色"))?.label === "AIX:property_check_result");
t("(C) 種類の上書き: 生は今の正解に当たり・最後は AIX で ✕ の時だけ {生・最後}（最後が ○・最後が AIX でない・生が AIX でない・言ってはいけない道・正解が空は null）",
  (() => {
    const acc = ["AIX:property_check_result/availability"];
    const r = fail("q1", "AIX:property_check_result", { raw: rawAix("property_check_result", "availability") });
    const k = kindOverrideOf(r, acc);
    return k?.raw === "property_check_result/availability" && k.final === "property_check_result"
      && kindOverrideOf({ ...r, path: { code: "AIX:property_check_result", ok: true } }, acc) === null
      && kindOverrideOf(fail("q1", "2段:check", { raw: rawAix("property_check_result", "availability") }), acc) === null
      && kindOverrideOf(fail("q1", "AIX:property_check_result", { raw: { reply_mode: "auto_reply" } }), acc) === null
      && kindOverrideOf(r, acc, ["AIX:property_check_result"]) === null && kindOverrideOf(r, []) === null
      && kindOverrideOf(fail("q1", "AIX:viewing_invite", { raw: rawAix("meeting_place") }), ["AIX:viewing_invite"]) === null;
  })());
t("(C) 1問を分ける: 道は AIX のまま後の手が種類かピッカーを変えた → 順番:上書き:種類:生→最後（材料の不足・土台:種類より先）・生のピッカーが文なら今まで通り 土台:種類",
  R({ on: [fail("q1", "AIX:property_check_result", { raw: rawAix("property_check_result", "availability"), brain: { material_missing: ["募集状況"] } })], accept: ["AIX:property_check_result/availability"] }).type === "順番:上書き:種類:property_check_result/availability→property_check_result"
  && R({ on: [fail("q1", "AIX:viewing_invite", { raw: rawAix("meeting_place") })], accept: ["AIX:meeting_place"] }).type === "順番:上書き:種類:meeting_place→viewing_invite"
  && R({ on: [fail("q1", "AIX:property_check_result", { raw: rawAix("property_check_result", "床の色") })], accept: ["AIX:property_check_result/availability"] }).type === "土台が足りない:種類");
t("(F) 道の名前 → 採点の符号: 2段・返信・初回はそのまま・AIX は採点と同じ（物件確認した 以外のピッカーは符号に入らない）・戻せない名前は null",
  codesOfPathLabel("2段:check")?.join() === "2段:check,2段" && codesOfPathLabel("返信")?.join() === "返信" && codesOfPathLabel("2段:pickup（初回）")?.join() === "2段:pickup,2段"
  && !!codesOfPathLabel("AIX:property_send（左だけ）")?.includes("AIX:property_send") && !codesOfPathLabel("AIX:estimate_sheet/single")?.includes("AIX:estimate_sheet/single") && !!codesOfPathLabel("AIX:estimate_sheet/single")?.includes("AIX:estimate_sheet")
  && [ "2択（AIX:x｜返信）", "2択の先の側（返信）", "返信（分からない事は確認の約束）", "2段:photo", "AIX:zenryoku_support", "AIX:property_send（左右）", "ブレインが null", "", null ].every((x) => codesOfPathLabel(x) === null));
t("(F) 正解が変わった行: q638 の形（後から 2段:check を足した＝✕ のままの 2段:check 3行）・○ を作った正解が消えた行・どの正解の候補でも食い違う時だけ・失敗の行と戻せない名前と正解なしは数えない",
  (() => {
    const g = { accept: ["返信", "2段:check"], mustNot: ["2段:pickup", "AIX:application_push"] };
    const rows = [fail("q638", "2段:check"), fail("q638", "2段:check"), fail("q638", "2段:check"), row({ id: "q638" }), fail("q638", "AIX:application_push"), fail("q638", "2段:check", { error: "boom" }), fail("q638", "返信（分からない事は確認の約束）")];
    return goldDriftOf(rows, g) === 3
      && goldDriftOf([row({ id: "q9", path: { code: "2段:estimate", ok: true } })], { accept: ["2段:check"] }) === 1
      && goldDriftOf([fail("q638", "2段:check")], { ...g, alt: ["返信"] }) === 0
      && goldDriftOf(rows, null) === 0 && goldDriftOf(rows, { accept: [] }) === 0;
  })());
t("(F) 1問を分ける: 正解に疑い → 正解が変わった → 比べに使えない の順・1枚では比べに使わない数と注と頭の字に入る（良くなった問題も数える）",
  (() => {
    const a = R({ goldDrift: 3 }), b = R({ goldDrift: 2, measureDoubt: "参考の問題" }), c = R({ goldDoubt: true, goldDrift: 1 });
    const gold = new Map([["q638", { accept: ["返信", "2段:check"], mustNot: ["2段:pickup"] }], ["q2", { accept: ["返信", "2段:check"] }]]);
    const sh = examReviewOf({ on: { label: "x-on", rows: [fail("q638", "2段:check"), row({ id: "q2" })] }, off: { label: "x-off", rows: [row({ id: "q638" }), fail("q2", "2段:check")] }, accept: new Map([["q638", ["返信", "2段:check"]], ["q2", ["返信", "2段:check"]]]), gold, switches: ["SW_A"], markOf });
    return a.type === "物差しの誤り:正解が変わった" && /3 行/.test(a.why) && b.type === "物差しの誤り:正解が変わった" && c.type === "物差しの誤り:正解"
      && sh.picks.length === 1 && sh.picks[0].type === "物差しの誤り:正解が変わった" && sh.better.join() === "q2" && sh.problems.doubt === 2
      && sh.warnings.some((w) => /正解が今の正解と違う問題 2（q2・q638）/.test(w)) && /正解が変わった/.test(reviewLines(sh)[0]);
  })());

// ─── 台本の小さな関数 ───
t("係の頼みの控えの名札: 時刻のあとの全部（- を含む名札も）・形の違うファイル名は null",
  doneLabelOf("2026-12-29T02-56-16-295Z-cat1943e-on.json") === "cat1943e-on" && doneLabelOf("2026-12-30T03-00-00-000Z-nmk1890s-on-1230.json") === "nmk1890s-on-1230"
  && doneLabelOf("cat1943e-on.json") === null && doneLabelOf("2026-12-29T02-56-16-295Z-x.json.claimed") === null);
t("控えの置き場: 部分の名札 -m/-a/-g を外す", realmissNoteFileOf("R", "rt-on-1228-m").replace(/\\/g, "/") === "R/rt-on-1228.realmiss.json" && realmissNoteFileOf("R", "rt-on-1228").replace(/\\/g, "/") === "R/rt-on-1228.realmiss.json");
t("控えの on の一覧: 全部 on の組で名札か部分の名札が合う時だけ・main の組・読めない・合わない名札は null",
  realmissOnOf(JSON.stringify({ label: "rt-on-1228", group: "on", on: ["A", "B"], parts: [{ label: "rt-on-1228-m" }] }), "rt-on-1228-m")?.join() === "A,B"
  && realmissOnOf(JSON.stringify({ label: "rt-main-1228", group: "main", on: [], parts: [{ label: "rt-main-1228-m" }] }), "rt-main-1228-m") === null
  && realmissOnOf("{壊れ", "x") === null && realmissOnOf(JSON.stringify({ label: "rt-on-1227", group: "on", on: ["A"] }), "rt-on-1228-m") === null);
t("meta.switches の違い: 値の違う名前だけ・片方だけの名前も・鍵の形の名前は入れない",
  switchDiffOf(JSON.stringify({ switches: { A: "on", B: "off", API_KEY_X: "1" } }), JSON.stringify({ switches: { A: "off", B: "off", C: "on", API_KEY_X: "2" } })).join() === "A,C"
  && switchDiffOf(null, "{壊れ").length === 0);
t("jsonl: 読めない行と配列の行は数える・空行は飛ばす", (() => { const r = rowsOfJsonl('{"id":"q1","rep":1}\n\n{壊れ\n[1]\r\n{"id":"q2","rep":1}'); return r.rows.length === 2 && r.bad === 2; })());
t("問題集: 並びの形と { problems } の形・id と accept だけ・読めない時は空",
  acceptMapOf(JSON.stringify([{ id: "q1", accept: ["返信"], context: "伏せた会話" }])).get("q1")?.join() === "返信" && acceptMapOf(JSON.stringify({ problems: [{ id: "q2", accept: ["AIX:x"] }] })).get("q2")?.join() === "AIX:x" && acceptMapOf("{壊れ").size === 0 && acceptMapOf(null).size === 0);
t("問題集の正解: accept・mustNot・出し切りの acceptWhen・accept の無い問題は入れない・並びと { problems } の形・読めない時は空",
  (() => {
    const m = goldMapOf(JSON.stringify([{ id: "q1", accept: ["返信"], mustNot: ["AIX:x"], acceptWhen: { searchExhausted: ["AIX:zenryoku_support"] }, context: "伏せた会話" }, { id: "q2", accept: [] }, { id: "q3" }, { id: "q4", accept: ["2段:check"] }]));
    const g1 = m.get("q1"), g4 = m.get("q4");
    return g1?.accept.join() === "返信" && g1.mustNot?.join() === "AIX:x" && g1.alt?.join() === "AIX:zenryoku_support" && !m.has("q2") && !m.has("q3")
      && g4?.alt === null && g4.mustNot?.length === 0
      && goldMapOf(JSON.stringify({ problems: [{ id: "q5", accept: ["返信"] }] })).has("q5") && goldMapOf("{壊れ").size === 0 && goldMapOf(null).size === 0;
  })());
t("試験の道具のファイル: scripts/brain-exam*.ts・scripts/lib の .ts・正解の表は道具・試験と app は道具でない",
  isExamToolFile("scripts/brain-exam.ts") && isExamToolFile("scripts/lib/exam-review.ts") && isExamToolFile("scripts/brain-exam/spec.json")
  && !isExamToolFile("scripts/lib/__tests__/exam-review.test.ts") && !isExamToolFile("app/lib/brain-core.ts") && !isExamToolFile("scripts/exam-review.ts"));

console.log(`exam-review ok ${n}`);
