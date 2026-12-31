// 実行: npx tsx scripts/lib/__tests__/st2-holdout.test.ts
// 2027-01-01 作業員W2（台帳 #1639 ②）: 取っておいた竹内さんの番の選び（外す訳・会話ごと別・試験の問題の前後24時間）・正解の符号（staffCodesOf と同じ組）・
//   軽い形（第2の竹内の問いが1字も変わらない・竹内さんの文と当時のブレインを持たない）・地図のマス（#2002 の薄い16マス）・作る台本の守り。値はすべて合成
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  cellOf, inThin16, THIN16_CELLS_1229, convKeyOf, examIndexOf, nearExamOf, holdoutCandidatesOf, firstPartMatchesRoute, goldCodesOf, holdoutWindowOf, slimHoldoutProblem,
  examCellsOf, holdoutSceneCounts, holdoutCellCounts, holdoutCountLine, HOLDOUT_DROP, ST2_HOLDOUT_NEAR_MS, ST2_HOLDOUT_CTX, STAFF_TEXT_JOIN,
  ST2_HOLDOUT_VERSION, holdoutFileVersionReason, holdoutGateOf, holdoutGateLine,
  type HoldoutVecRow, type ExamTurnLite, type HoldoutProblem, type HoldoutCand,
} from "../st2-holdout";
import { moveUserPrompt, inputOfProblem, stateOf, type St2Problem } from "../st2-move-predict";
import { gateSt2Job, ST2_GATE_WHY, type St2Provider } from "../st2-send-gate";
import { maskPII } from "../../../app/lib/pii-mask";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }

const A = "aaaaaaaa-0000-4000-8000-000000000001", B = "bbbbbbbb-0000-4000-8000-000000000002", C = "cccccccc-0000-4000-8000-000000000003", TEST = "eeeeeeee-0000-4000-8000-00000000000e";
const isTest = (c: string) => c === TEST;
const V = (key: string, conv: string, turnAt: string, route: "reply" | "aix" | null, extra: Partial<HoldoutVecRow> = {}): HoldoutVecRow => ({
  source_key: key, conversation_id: conv, scene: "question", turn_at: turnAt, writer: "takeuchi",
  actual: route ? { route, aix: route === "aix" ? "property_check_result" : null, picker: route === "aix" ? "vacancy" : null } : null,
  route_node: "pickup", route_substate: "cost_over_budget", ...extra,
});
const EXAM: ExamTurnLite[] = [{ id: "q1", conv: B, at: "2026-12-10T05:00:00.000Z" }];

console.log("地図のマス（駅|細かい状態・#2002 の薄い16マス）");
t("マスは「駅|細かい状態」（前後の空白は外す）", cellOf("pickup", "cost_over_budget") === "pickup|cost_over_budget" && cellOf(" pickup ", " x ") === "pickup|x");
t("どちらかが無い番はマスにしない", cellOf(null, "x") === null && cellOf("pickup", "") === null && cellOf(undefined, undefined) === null);
t("薄い16マスは16で重なりなし・形は全部「駅|細かい状態」", THIN16_CELLS_1229.length === 16 && new Set(THIN16_CELLS_1229).size === 16 && THIN16_CELLS_1229.every((c) => /^[a-z_]+\|[a-z_]+$/.test(c)));
t("薄い16マスに入るか（従業員の番が入らない薄いマス・厚いマス・無いマスは入らない）", inThin16("pickup|cost_over_budget") && inThin16("inquiry|cost_over_budget") && !inThin16("pickup|pickup_waiting") && !inThin16("pickup|null") && !inThin16(null));

console.log("\n試験の問題の番の前後24時間（同じ会話だけ）");
const idx = examIndexOf([...EXAM, { id: "q2", conv: C, at: "読めない" }]);
const T0 = Date.parse(EXAM[0].at);
t("試験の会話だけ数える（鍵は頭8字・時刻の読めない問題は入れない）", idx.size === 1 && idx.has(convKeyOf(B)) && !idx.has(convKeyOf(C)));
t("ちょうど24時間前・後は外す側", nearExamOf(idx, B, T0 + ST2_HOLDOUT_NEAR_MS) && nearExamOf(idx, B, T0 - ST2_HOLDOUT_NEAR_MS));
t("24時間と1ミリ秒は残す側", !nearExamOf(idx, B, T0 + ST2_HOLDOUT_NEAR_MS + 1) && !nearExamOf(idx, B, T0 - ST2_HOLDOUT_NEAR_MS - 1));
t("別の会話は同じ時刻でも残す", !nearExamOf(idx, A, T0));
t("時刻が読めない番は、試験の会話なら外す側・試験の無い会話なら残す側", nearExamOf(idx, B, NaN) && !nearExamOf(idx, A, NaN));

console.log("\n取っておく番の候補（外す訳ごと・会話ごと別）");
const rows: HoldoutVecRow[] = [
  V("msg:s1", A, "2026-12-01T00:00:00.000Z", "reply"),
  V("msg:s2", B, "2026-12-08T05:00:00.000Z", "aix", { route_substate: null }),
  V("msg:s3", B, "2026-12-09T06:00:00.000Z", "reply"),
  V("msg:s4", A, "2026-12-02T00:00:00.000Z", "reply", { writer: "employee" }),
  V("vec:s5", A, "2026-12-03T00:00:00.000Z", "reply"),
  V("msg:", A, "2026-12-03T01:00:00.000Z", "reply"),
  V("msg:s6", A, "読めない", "reply"),
  V("msg:s7", A, "2026-07-10T14:59:59.999Z", "reply"),
  V("msg:s7b", A, "2026-07-10T15:00:00.000Z", "reply"),
  V("msg:s8", TEST, "2026-12-04T00:00:00.000Z", "reply"),
  V("msg:s9", A, "2026-12-05T00:00:00.000Z", null),
  V("msg:s10", A, "2026-12-06T00:00:00.000Z", "aix", { actual: { route: "aix", aix: "aix_unknown", picker: null } }),
  V("msg:s10b", A, "2026-12-06T01:00:00.000Z", "aix", { actual: { route: "aix", aix: null, picker: null } }),
  V("msg:s11", A, "2026-12-01T00:00:00.000Z", "reply"),
];
const { cands, dropped } = holdoutCandidatesOf(rows, EXAM, { isTest });
const ids = cands.map((c) => c.key);
t("残るのは s1・s2・s7b だけ（入力の順）", JSON.stringify(ids) === JSON.stringify(["msg:s1", "msg:s2", "msg:s7b"]), JSON.stringify(ids));
const want: Record<string, number> = {
  [HOLDOUT_DROP.nearExam]: 1, [HOLDOUT_DROP.notTakeuchi]: 1, [HOLDOUT_DROP.notSend]: 2, [HOLDOUT_DROP.badTime]: 1, [HOLDOUT_DROP.beforeAix]: 1,
  [HOLDOUT_DROP.test]: 1, [HOLDOUT_DROP.noRoute]: 1, [HOLDOUT_DROP.aixUnknown]: 2, [HOLDOUT_DROP.dup]: 1,
};
t("外した訳ごとの数（試験の前後・本人でない・送信でない・時刻・7/11 より前・テスト・道・AIX の種類・重なり）", JSON.stringify(Object.entries(dropped).sort()) === JSON.stringify(Object.entries(want).sort()), JSON.stringify(dropped));
const s1 = cands.find((c) => c.key === "msg:s1"), s2 = cands.find((c) => c.key === "msg:s2");
t("会話ごと別＝試験の問題の無い会話だけ（試験の会話の中の遠い番は strict=false で残す）", !!s1 && s1.strict && !!s2 && !s2.strict);
t("送信の id・時刻の形・場面・マス（細かい状態の無い番はマスなし）", !!s1 && s1.sendId === "s1" && s1.turnAt === "2026-12-01T00:00:00.000Z" && s1.vecScene === "question" && s1.cell === "pickup|cost_over_budget" && !!s2 && s2.cell === null && s2.node === "pickup");
t("AIX の番だけ種類とピッカー・返信の番は null", !!s2 && s2.route === "aix" && s2.aix === "property_check_result" && s2.picker === "vacancy" && !!s1 && s1.route === "reply" && s1.aix === null && s1.picker === null);
t("7/11 0時（JST）ちょうどの番は残す", ids.includes("msg:s7b"));
t("空の入力は空（訳も無い）", (() => { const r = holdoutCandidatesOf([], EXAM, { isTest }); return r.cands.length === 0 && Object.keys(r.dropped).length === 0; })());

console.log("\n作った問題の最初の通の形（近さの表の道と同じか）");
const J = STAFF_TEXT_JOIN;
t("AIX の番は最初の通が【AIX】", firstPartMatchesRoute("aix", `【AIX】物件確認の結果です${J}よろしくお願い致します`) && !firstPartMatchesRoute("aix", `確認いたします${J}【AIX】結果`));
t("返信の番は最初の通が【AIX】でない（画像だけの通が先でも返信）", firstPartMatchesRoute("reply", `確認いたします${J}【AIX】結果`) && !firstPartMatchesRoute("reply", "【AIX】結果") && firstPartMatchesRoute("reply", `${J}確認いたします`));
t("送信が写しに無い時はどちらも false", !firstPartMatchesRoute("reply", "") && !firstPartMatchesRoute("aix", "  ") && !firstPartMatchesRoute("reply", null));

console.log("\n正解の符号（試験の accept と同じ語彙・staffCodesOf と同じ組）");
const eq = (a: ReadonlyArray<string>, b: ReadonlyArray<string>) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const g1 = goldCodesOf({ route: "aix", aix: "property_check_result" }, "【AIX】結果です");
t("物件確認した → AIX:property_check_result と 2段:check", eq(g1.codes, ["AIX:property_check_result", "2段:check"]) && !g1.burstAix, JSON.stringify(g1));
t("物件の4種は族 AIX:物件 と 2段:pickup", eq(goldCodesOf({ route: "aix", aix: "property_send" }, "【AIX】x").codes, ["AIX:物件", "2段:pickup"]));
t("見積書 → AIX:estimate_sheet と 2段:estimate／約束の無い AIX は符号だけ", eq(goldCodesOf({ route: "aix", aix: "estimate_sheet" }, "【AIX】x").codes, ["AIX:estimate_sheet", "2段:estimate"]) && eq(goldCodesOf({ route: "aix", aix: "condition_hearing" }, "【AIX】x").codes, ["AIX:condition_hearing"]));
const g2 = goldCodesOf({ route: "aix", aix: "property_check_result" }, "【AIX】x", ["property_check_result", "estimate_sheet", null]);
t("AIX の番: 窓の中のほかの AIX とその約束も正解（重ねない）", eq(g2.codes, ["AIX:property_check_result", "2段:check", "AIX:estimate_sheet", "2段:estimate"]), JSON.stringify(g2.codes));
t("AIX の番で種類が無ければ符号を作らない", goldCodesOf({ route: "aix", aix: null }, "【AIX】x").codes.length === 0);
t("返信: 確認の約束 → 2段:check", eq(goldCodesOf({ route: "reply", aix: null }, "空室状況を確認いたします").codes, ["2段:check"]));
t("返信: 約束の無い文 → 返信", eq(goldCodesOf({ route: "reply", aix: null }, "ありがとうございます").codes, ["返信"]));
t("返信: 見積の約束・探す約束", eq(goldCodesOf({ route: "reply", aix: null }, "お見積書を作成しお送りさせて頂きます").codes, ["2段:estimate"]) && eq(goldCodesOf({ route: "reply", aix: null }, "お部屋をピックアップさせて頂きます").codes, ["2段:pickup"]));
const g3 = goldCodesOf({ route: "reply", aix: null }, `ありがとうございます${J}【AIX】結果です`, ["property_check_result"]);
t("返信の後に約束を果たす AIX（穴2）→ 返信 と 2段:check・印 burstAix", eq(g3.codes, ["返信", "2段:check"]) && g3.burstAix, JSON.stringify(g3));
const g4 = goldCodesOf({ route: "reply", aix: null }, `ありがとうございます${J}【AIX】お見積書を作成しお送りさせて頂きます`);
t("返信の番の言った事に AIX の通の文は入れない（印は付ける）", eq(g4.codes, ["返信"]) && g4.burstAix, JSON.stringify(g4));
t("送信が写しに無い番は符号なし", goldCodesOf({ route: "reply", aix: null }, "").codes.length === 0 && goldCodesOf({ route: "reply", aix: null }, J).codes.length === 0);

console.log("\nAIX の押しを読む窓");
const w1 = holdoutWindowOf("2026-12-01T10:00:00.000Z", "2026-12-01T10:01:00.000Z", null);
t("頭はお客様の最後の通より前に戻さない・尻は送信から30分", !!w1 && w1.from === "2026-12-01T10:00:00.000Z" && w1.to === "2026-12-01T10:31:00.000Z", JSON.stringify(w1));
const w2 = holdoutWindowOf("2026-12-01T09:00:00.000Z", "2026-12-01T10:00:00.000Z", "2026-12-01T10:10:00.000Z");
t("頭は送信の2分前・尻は次のお客様の通の手前（30分より早い時）", !!w2 && w2.from === "2026-12-01T09:58:00.000Z" && w2.to === "2026-12-01T10:09:59.999Z", JSON.stringify(w2));
t("送信がお客様の通より前・時刻が読めない時は窓なし", holdoutWindowOf("2026-12-01T10:00:00Z", "2026-12-01T09:00:00Z", null) === null && holdoutWindowOf("x", "2026-12-01T09:00:00Z", null) === null);
t("次のお客様の通が送信より前（あり得ない形）は無視して30分", (() => { const w = holdoutWindowOf("2026-12-01T09:00:00.000Z", "2026-12-01T10:00:00.000Z", "2026-12-01T09:30:00.000Z"); return !!w && w.to === "2026-12-01T10:30:00.000Z"; })());

console.log("\n軽い形（第2の竹内の問いは1字も変わらない・竹内さんの文と当時のブレインを持たない）");
const ctx = Array.from({ length: 25 }, (_, i) => ({ s: i % 3 === 2 ? "customer" : "staff", t: `通${i}`, aix: i % 5 === 0, ago: (25 - i) * 10, q: "引用の印", lm: "線の印", img: "https://example.invalid/画像の道.png", ...(i === 24 ? { it: "間取り図" } : {}) }));
ctx[24].s = "customer";
const full = {
  id: "h-s1", conv: A, at: "2026-12-01T00:00:00.000Z", sub: "question:その他", hourJst: 14, customer: "サンプルハイツ北堀江の初期費用は",
  context: ctx, pc: { desired_area: "北堀江", rent_max: 90000, floor_plan: "1K" },
  ledger: {
    sent_properties: [{ ago: 300, row: { title: "サンプルハイツ北堀江", rent: 85000, recruitment_checked_at: "2026-11-30T00:00:00Z" } }, { ago: 200, row: { title: "サンプル荘", rent: 70000 } }],
    estimate_records: [{ ago: 100, row: { total: 300000 } }],
    aix_usage_logs: [{ ago: 50, row: { aix_type: "property_check_result", check_pattern: "vacancy", text: "答えの印L" } }],
    other_table: [{ ago: 10, row: { secret: "答えの印O" } }],
  },
  staffText: "答えの印S", prodBrain: { action: "答えの印B", mode: "aix", cp: null, src: null, dir: "" }, why: "答えの印W", type: "st2-holdout", accept: [] as string[],
} as St2Problem & Record<string, unknown>;
const cand: HoldoutCand = { key: "msg:s1", sendId: "s1", conv: A, turnAt: "2026-11-30T23:00:00.000Z", strict: true, node: "pickup", substate: "cost_over_budget", cell: "pickup|cost_over_budget", vecScene: "cost", route: "reply", aix: null, picker: null };
const gold = { codes: ["2段:check"], burstAix: false };
const slim = slimHoldoutProblem(full, cand, gold, "2026-12-01T00:05:00.000Z");
const js = JSON.stringify(slim);
t("id は h-<送信>・正解は符号の写し・してはいけない物は空", slim.id === "h-s1" && JSON.stringify(slim.accept) === '["2段:check"]' && slim.accept !== gold.codes && JSON.stringify(slim.mustNot) === "[]");
t("竹内さんの文・当時のブレイン・型の札・画像の道・引用の印・ほかの表を持たない", !js.includes("答えの印") && !("staffText" in slim) && !("prodBrain" in slim) && !("type" in slim) && !js.includes("example.invalid") && !js.includes("引用の印") && !js.includes("線の印"), js.slice(0, 200));
t(`会話は最後の${ST2_HOLDOUT_CTX}通（順はそのまま・画像の種類の名前は残す）`, (slim.context ?? []).length === ST2_HOLDOUT_CTX && slim.context?.[0]?.t === "通5" && slim.context?.[ST2_HOLDOUT_CTX - 1]?.t === "通24" && slim.context?.[ST2_HOLDOUT_CTX - 1]?.it === "間取り図");
t("台帳は問いが読む欄だけ（物件名・家賃・金額・文は落とす）", JSON.stringify(slim.ledger?.sent_properties) === JSON.stringify([{ ago: 300, row: { recruitment_checked_at: "2026-11-30T00:00:00Z" } }, { ago: 200, row: {} }]) && JSON.stringify(slim.ledger?.aix_usage_logs) === JSON.stringify([{ ago: 50, row: { aix_type: "property_check_result", check_pattern: "vacancy" } }]) && !("other_table" in (slim.ledger ?? {})));
t("台帳の読み（stateOf）は元と同じ", JSON.stringify(stateOf(slim.ledger)) === JSON.stringify(stateOf(full.ledger)) && stateOf(slim.ledger).length >= 3, JSON.stringify(stateOf(slim.ledger)));
t("問いの材料（inputOfProblem）は元と1字も同じ", JSON.stringify(inputOfProblem(slim)) === JSON.stringify(inputOfProblem(full)));
const ex = { id: "q7", conv: C, at: "2026-11-20T00:00:00.000Z", sub: "question:その他", hourJst: 10, customer: "まだ空いてますか", accept: ["2段:check"], mustNot: [], context: [{ s: "staff", t: "こちらいかがでしょうか", aix: false, ago: 60 }, { s: "customer", t: "まだ空いてますか", aix: false, ago: 0 }] } as St2Problem;
t("この番としての問いは元と1字も同じ", moveUserPrompt(slim, [ex]) === moveUserPrompt(full, [ex]));
const tgt2 = { ...ex, id: "q8", at: "2026-12-20T00:00:00.000Z" } as St2Problem;
t("手本としての問いも元（正解を同じにした物）と1字も同じ", moveUserPrompt(tgt2, [slim]) === moveUserPrompt(tgt2, [{ ...full, accept: gold.codes, mustNot: [] }]));
t("印: 会話ごと別・マス・薄い16マス・道・送信の時刻・版", slim.holdout.strict && slim.holdout.cell === "pickup|cost_over_budget" && slim.holdout.thin16 && slim.holdout.route === "reply" && slim.holdout.sendAt === "2026-12-01T00:05:00.000Z" && slim.holdout.version === "st2-holdout@2" && slim.holdout.key === "msg:s1");
t("薄い16マスでないマスは thin16=false", !slimHoldoutProblem(full, { ...cand, cell: "pickup|pickup_waiting" }, gold, "2026-12-01T00:05:00.000Z").holdout.thin16);

console.log("\n試験の問題の地図のマス（#2002 ② を金の回でも数える）");
const er = (key: string, conv: string, turn: string, send: string | null, sub: string | null) => ({ ...V(key, conv, turn, "reply", { route_substate: sub }), sendAt: send });
const EX4: ExamTurnLite[] = [{ id: "q1", conv: B, at: "2026-12-10T05:00:00.000Z" }, { id: "q2", conv: B, at: "2026-12-11T05:00:00.000Z" }, { id: "q3", conv: C, at: "2026-12-10T05:00:00.000Z" }, { id: "q4", conv: B, at: "読めない" }];
const ER6 = [
  er("msg:x1", B, "2026-12-10T04:00:00.000Z", "2026-12-10T05:10:00.000Z", "cost_over_budget"),
  er("msg:x2", B, "2026-12-10T04:30:00.000Z", "2026-12-10T05:05:00.000Z", "proposing_liked_one"),
  er("msg:x3", B, "2026-12-10T05:30:00.000Z", "2026-12-10T06:00:00.000Z", "apply_intent"),
  er("msg:x4", B, "2026-12-11T04:00:00.000Z", "2026-12-11T05:00:00.000Z", "apply_intent"),
  er("msg:x5", C, "2026-12-10T04:00:00.000Z", null, "apply_intent"),
  er("vec:x6", C, "2026-12-10T04:00:00.000Z", "2026-12-10T05:10:00.000Z", "apply_intent"),
];
const cells = examCellsOf(EX4, ER6);
t("turn_at ≤ at ＜ 送信 の一番早い送信の行（後で始まった番は当てない）", cells.q1?.key === "msg:x2" && cells.q1?.cell === "pickup|proposing_liked_one", JSON.stringify(cells.q1));
t("送信がちょうど at の行は当てない（at の前の送信＝前の番）", !("q2" in cells));
t("送信の時刻の無い行・送信の番でない行は使わない／時刻の読めない問題は入れない", !("q3" in cells) && !("q4" in cells));

console.log("\n会話の照らし合わせは頭8字（全部の記録の写しは頭8字・spec.json と近さの表は全部の id・統括役 01/01 2時台の頼み）");
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const p8 = <X extends { conv: string }>(x: X): X => ({ ...x, conv: x.conv.slice(0, 8) });
t("鍵は会話 id の頭8字の小文字（前後の空白は外す・無ければ空）", convKeyOf(A) === "aaaaaaaa" && convKeyOf(" AAAAAAAA-0000 ") === "aaaaaaaa" && convKeyOf(null) === "" && convKeyOf("bbbb") === "bbbb");
const cFull = holdoutCandidatesOf(rows, EXAM, { isTest });
const cMix = [
  holdoutCandidatesOf(rows, EXAM.map(p8), { isTest }),
  holdoutCandidatesOf(rows, EXAM.map((e) => ({ ...e, conv: e.conv.slice(0, 8).toUpperCase() })), { isTest }),
  holdoutCandidatesOf(rows, [...EXAM.map(p8), ...EXAM], { isTest }),
];
t("頭8字と全部の id が混ざっても同じ数（候補・外した訳・会話ごと別・試験の前後）", cMix.every((r) => same(r, cFull)) && cFull.dropped[HOLDOUT_DROP.nearExam] === 1 && cFull.cands.filter((c) => !c.strict).length === 1, JSON.stringify(cMix.map((r) => r.dropped)));
const c8 = holdoutCandidatesOf(rows.map((r) => (r.conversation_id === B ? { ...r, conversation_id: B.slice(0, 8) } : r)), EXAM, { isTest });
t("近さの表の側が頭8字でも数は同じ（候補の鍵・会話ごと別・外した訳）", same(c8.dropped, cFull.dropped) && same(c8.cands.map((c) => [c.key, c.strict]), cFull.cands.map((c) => [c.key, c.strict])));
t("試験の問題のマスの当ても頭8字と全部の id で同じ（試験の側・近さの表の側・混ぜても）", same(examCellsOf(EX4.map(p8), ER6), cells) && same(examCellsOf(EX4, ER6.map((r) => ({ ...r, conversation_id: r.conversation_id.slice(0, 8) }))), cells) && same(examCellsOf([...EX4.slice(0, 2).map(p8), ...EX4.slice(2)], ER6), cells) && Object.keys(cells).length === 1);

console.log("\n数え（場面×会話ごと別・マス）");
const mk = (id: string, sub: string, strict: boolean, route: "reply" | "aix", cell: string | null, burst = false): HoldoutProblem => ({
  id, conv: A, at: "2026-12-01T00:00:00.000Z", sub, accept: ["返信"], mustNot: [],
  holdout: { key: `msg:${id}`, strict, node: null, substate: null, cell, thin16: inThin16(cell), vecScene: "-", route, aix: null, picker: null, burstAix: burst, sendAt: "2026-12-01T00:01:00.000Z", version: "st2-holdout@2" },
});
const ps = [mk("a", "cost:x", true, "reply", "pickup|cost_over_budget"), mk("b", "cost:y", false, "aix", null), mk("c", "ack:z", true, "reply", "pickup|cost_over_budget", true), mk("d", "", false, "reply", null)];
const sc = holdoutSceneCounts(ps);
t("場面は sub の頭・多い順（同じ数は名前の順）・無い sub は -", JSON.stringify(sc.map((c) => [c.key, c.all])) === JSON.stringify([["cost", 2], ["-", 1], ["ack", 1]]), JSON.stringify(sc.map((c) => [c.key, c.all])));
const cost = sc.find((c) => c.key === "cost");
t("会話ごと別・返信・AIX の数", !!cost && cost.strict === 1 && cost.reply === 1 && cost.aix === 1 && cost.burstAix === 0);
const cc = holdoutCellCounts(ps);
t("マスごと（マスの無い番は「マスなし」）", JSON.stringify(cc.map((c) => [c.key, c.all])) === JSON.stringify([["pickup|cost_over_budget", 2], ["マスなし", 2]]));

// 2027-01-01 W2（統括役 01/01 3時台 イ「作る所では数えるだけにして、DeepSeek 行きは送る時の関所で外してください」）: 作る所の見込みは送る時の関所と同じ数（合成の文）
console.log("\n送る時の関所で外れる見込み（作る所では外さない・数えるだけ）");
const gateMask = (s: string) => maskPII(s, [], { keepDates: true });
const withText = (p: HoldoutProblem, text: string): HoldoutProblem => ({ ...p, customer: text, context: [{ s: "staff", t: "お問い合わせありがとうございます" }, { s: "customer", t: text }] });
const gps = [
  withText(mk("g1", "question:x", true, "reply", null), "駅から近い1Kを探しています"),
  withText(mk("g2", "question:x", true, "reply", null), "実は借金があって審査が通るか心配です"),
  withText(mk("g3", "question:x", false, "aix", null), "1995年3月4日生まれです"),
];
const gate = holdoutGateOf(gps, gateMask);
t("DeepSeek 行き＝審査の事情 1・個人の値 1（出た順）", JSON.stringify(gate.deepseek) === JSON.stringify([[ST2_GATE_WHY.screen, 1], [ST2_GATE_WHY.pii, 1]]), JSON.stringify(gate.deepseek));
t("OpenAI 行き＝個人の値 1 だけ（審査の事情は外さない・竹内さんの答え 2415b490）", JSON.stringify(gate.openai) === JSON.stringify([[ST2_GATE_WHY.pii, 1]]), JSON.stringify(gate.openai));
t("数えるだけ（問題は減らさない・審査の事情の番も置き場に残る）", gps.length === 3 && gps[1].customer === "実は借金があって審査が通るか心配です");
const sendBlocked = (to: St2Provider) => gps.filter((p) => !gateSt2Job({ p, ex: [] }, to, gateMask).send).length;
const sumOf = (xs: Array<[string, number]>) => xs.reduce((a, [, v]) => a + v, 0);
t("見込みは送る時の関所（gateSt2Job）が止める数と同じ（送り先ごと）", sumOf(gate.deepseek) === sendBlocked("deepseek") && sumOf(gate.openai) === sendBlocked("openai") && sendBlocked("deepseek") === 2 && sendBlocked("openai") === 1);
t("1行は送り先ごと・訳の頭ごと", holdoutGateLine(gate) === "送る時の関所で外れる見込み（作る所では外さない・数えるだけ）: DeepSeek 行き 2（審査の事情 1・個人の値 1）｜OpenAI 行き 1（個人の値 1）", holdoutGateLine(gate));
t("0 の時も出す（黙って外さない）", holdoutGateLine(holdoutGateOf([gps[0]], gateMask)) === "送る時の関所で外れる見込み（作る所では外さない・数えるだけ）: DeepSeek 行き 0｜OpenAI 行き 0");
t("1行は数と名前だけ（混ざった印は有る時だけ）", holdoutCountLine(cc[0]) === "- pickup|cost_over_budget: 2（会話ごと別 2・返信 2・AIX 0・返信の番に AIX も混ざった 1）" && holdoutCountLine(cc[1]) === "- マスなし: 2（会話ごと別 0・返信 1・AIX 1）", holdoutCountLine(cc[0]));

console.log("\n作る台本の守り（scripts/st2-holdout-build.ts）");
const src = readFileSync(join(__dirname, "..", "..", "st2-holdout-build.ts"), "utf8");
const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/.*$/gm, "");
t("近さの表から状況の文・的の文・判断書の中身を読まない", !/situation|focus|digest/.test(code) && /const VEC_COLS = "source_key, conversation_id, scene, turn_at, writer, actual, route_node, route_substate";/.test(src));
// 2027-01-01 W2（統括役 01/01 03:0x）: 近さの表は本線の行だけで候補とマスの当てを作る（A3 の行は数だけ・turn-row-kind の分け）
t("近さの表は本線の行だけ（A3 は数だけ1行目に出す）", code.includes("const rows: HoldoutVecRow[] = vecSplit.main.map(withoutTurn);") && code.includes("${a3NoteOf(a3)}") && code.indexOf("holdoutCandidatesOf(rows,") > code.indexOf("vecSplit.main.map(withoutTurn)"));
t("夜だけ: 時刻の門は DB に触る前", code.indexOf("nightOk(new Date())") > 0 && code.indexOf("nightOk(new Date())") < code.indexOf("createClient(url"));
t("問題は試験と同じ作り（brain-exam-add の buildProblem）", /await import\("\.\/brain-exam-add"\)/.test(code) && code.includes("await buildProblem("));
const iSlim = code.indexOf("return slimHoldoutProblem(");
t("個人の値・最初の通の形・正解の符号の確かめは軽い形にする前", iSlim > 0 && [code.indexOf("problemPiiLeft(b"), code.indexOf("firstPartMatchesRoute(c.route"), code.indexOf("if (!gold.codes.length)")].every((i) => i > 0 && i < iSlim));
// 2027-01-01 W2（統括役 01/01 3時台 イ）: 審査の事情は作る所では外さず数えるだけ（DeepSeek 行きは送る時の関所で外す）・版を上げて前の置き場と混ぜない
const runnerSrc = readFileSync(join(__dirname, "..", "..", "st2-move-predict.ts"), "utf8");
t("審査の事情は作る所で外さない（送る時と同じ関所・同じ伏せで見込みを数えて置き場の gate に書く）", !/solveScreeningSkipOf|screeningSignalOfMaterial|st2TurnBlockReason|gateSt2Job|st2PoolFor/.test(code) && code.includes("const gate = holdoutGateOf(built, gateMask);") && code.includes("console.log(`  ${holdoutGateLine(gate)}`);") && code.includes("const gateMask = (s: string) => maskPII(s, [], { keepDates: true });") && runnerSrc.includes("const mask = (s: string) => maskPII(s, [], { keepDates: true });") && code.includes("dropped, skipped, gate, examCells, problems: built,"));
t("置き場の版は @2・前の版と版の無い置き場は読まない", ST2_HOLDOUT_VERSION === "st2-holdout@2" && holdoutFileVersionReason({ version: ST2_HOLDOUT_VERSION }) === null && !!holdoutFileVersionReason({ version: "st2-holdout@1" }) && !!holdoutFileVersionReason(null) && !!holdoutFileVersionReason({}));
t("試験の問題の前後24時間はお客様の最後の通の時刻でも確かめ直す", code.indexOf("nearExamOf(idx, c.conv, Date.parse(custIso)") > 0);
t("LLM を呼ばない・書くのは1か所だけ・--max の試しは --out と一緒", !/callDeepSeek|openai|anthropic|setupLlmTest/i.test(code) && (code.match(/writeFileSync\(/g) ?? []).length === 1 && code.includes("if (max && write && !outArg) throw"));

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
