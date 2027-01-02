// npx tsx scripts/lib/__tests__/exam-lessons-shadow.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { routeLineOf, routeOf, missKindOf, shadowLessonsOf, lessonBackOf, lessonsFromExamOn, type ExamResultLite, type RouteSkip } from "../exam-lessons-shadow";
import { CMD_PAIR_LESSONS_SWITCH, cmdPairLessonOf, cmdPairLessonsOn } from "../cmd-pair-lessons";
import { summarizeMisses, type MissRowLite } from "../exam-miss-stage";
import { lessonRowProblems } from "../conductor-lessons-write";
import { nightZeroCostSteps } from "../exam-night-jobs";

const m = { id: "q094", stage: "brain", line: "q094#1: ブレイン（道は正解でブレインの答えの依頼の答え方が外れた）・道 AIX:property_check_result/availability → AIX:property_check_result・原因の下書き: 要確認" };
// 2027-01-02 W2（#1661 B）: 前の期待は「道 A → B」の A（本質＝ブレインの生の答えの道）を正解と読んでいた。q094 の正解（spec の accept）は
//   AIX:estimate_sheet・AIX:property_check_result で、最終の道 AIX:property_check_result は正解＝前の読みの下書き「正解 …/availability を AIX:property_check_result にした」は取り違えだった
const acc094 = ["AIX:estimate_sheet", "AIX:property_check_result"];
assert.deepEqual(routeOf(m, acc094), { skip: "pathOk" }, "最終の道が正解＝道の学びにしない（前の読みは取り違えの下書きを作った）");
assert.deepEqual(routeOf(m), { skip: "accept" }, "正解の表が無ければ書かない");
const accWrong = ["AIX:property_send"];
assert.deepEqual(routeOf(m, accWrong), { expected: "AIX:property_send", got: "AIX:property_check_result" }, "正解＝accept の頭・答え＝最終の道");
assert.equal(missKindOf("返信", "AIX:property_send", m), "reply_vs_aix");
assert.equal(missKindOf("AIX:a", "AIX:b", m), "scene_misread");
const r = { label: "ess-1122n-b-p2", at: "2026-11-22T13:00:00Z", switches: ["BRAIN_X"], worseSure: [{ id: "q094", why: "合格 前 1/1 → 今 0/1" }, { id: "q999" }], missStages: [m] };
const d = shadowLessonsOf(r, () => "question", (id) => (id === "q094" ? accWrong : null));
assert.equal(d.length, 1, "missStages の無い悪化は下書きにしない");
assert.equal(d[0].is_current, false, "shadow＝本番のブレインは読まない");
assert.equal(d[0].source, "exam_shadow");
assert.equal(d[0].dedupe_key, "exam:BRAIN_X:q094:AIX:property_send>AIX:property_check_result");
assert.match(d[0].lesson, /^questionの番で正解 AIX:property_send を AIX:property_check_result にした（q094・BRAIN_X on・確かな悪化）$/);
assert.equal(shadowLessonsOf(r, () => "question", (id) => (id === "q094" ? acc094 : null)).length, 0, "q094 の本当の正解では下書きにしない");
assert.deepEqual(lessonRowProblems(d[0] as never), [], "表の決まり（120字・miss_kind・必須の欄）を満たす");
assert.deepEqual(lessonBackOf([r], new Set([d[0].dedupe_key])), { BRAIN_X: { misses: 2, drafted: 1 } });
assert.equal(lessonsFromExamOn({}), false); assert.equal(lessonsFromExamOn({ CONDUCTOR_LESSONS_FROM_EXAM: "on" }), true);
{ const st = nightZeroCostSteps("x.json"); const i = (f: string) => st.findIndex((s) => s.args[0] === f); assert.ok(i("scripts/exam-lessons-shadow.ts") >= 0 && i("scripts/audit-night-results.ts") < i("scripts/exam-lessons-shadow.ts"), "A の audit-night-results（-exam-lessons.json）の後に下書き（11/29 に後ろへ移した並び・土台の表は次の晩に読む）"); }

let n = 0;
const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };

// ─── B: 道の読み（行の「道 A → B」は 本質 → 最終の道・正解は問題の accept） ───
// 作りの例: 正解は AIX（物件確認した）・ブレインの生の答え（本質）は返信・最終の道は2段の確認の約束
const row: MissRowLite = { id: "q1", rep: 1, essence: { code: "返信", ok: false }, path: { code: "2段:check", ok: false }, score: { pass: false } };
const sm = summarizeMisses([row])!;
t("前提: 行の道は 本質 → 最終の道", routeLineOf({ id: "q1", line: sm.line })?.essence === "返信" && routeLineOf({ id: "q1", line: sm.line })?.fin === "2段:check");
const accept = ["AIX:property_check_result/availability"];
const rt = routeOf({ id: "q1", line: sm.line, to: sm.to, pathOk: sm.pathOk }, accept);
t("正解は accept の頭・答えは最終の道（本質を正解と取り違えない）", "expected" in rt && rt.expected === accept[0] && rt.got === "2段:check");
t("to が無い前の版の結果は行の B を答えに", (() => { const r = routeOf({ id: "q1", line: sm.line }, accept); return "expected" in r && r.got === "2段:check" && r.expected === accept[0]; })());
t("前の読み（A を正解）なら「正解 返信」と書いていた＝直した形と違う（取り違えの再現）", (() => { const r = routeOf({ id: "q1", line: sm.line }, accept); return "expected" in r && r.expected !== routeLineOf({ id: "q1", line: sm.line })!.essence; })());
t("道が正解の回（pathOk）は書かない", (() => { const r = routeOf({ id: "q1", line: sm.line, to: "2段:check", pathOk: true }, accept); return "skip" in r && r.skip === "pathOk"; })());
t("accept に答えがある回も書かない（前の版の結果で pathOk が無い時）", (() => { const r = routeOf({ id: "q1", line: sm.line }, ["2段:check"]); return "skip" in r && r.skip === "pathOk"; })());
t("正解が分からない問題は書かない", (() => { const r = routeOf({ id: "q1", line: sm.line }, null); return "skip" in r && r.skip === "accept"; })());
t("答えの道が読めない行は書かない", (() => { const r = routeOf({ id: "q1", line: "段だけ" }, accept); return "skip" in r && r.skip === "route"; })() && (() => { const r = routeOf({ id: "q1", line: "道 ? → ?" }, accept); return "skip" in r && r.skip === "route"; })());

// ─── 下書き: 正解・答え・訳の数 ───
const res: ExamResultLite = { label: "x-1-pair", switches: ["SW_A"], at: "2027-01-02T10:00:00Z", worseSure: [{ id: "q1" }, { id: "q2" }, { id: "q3" }, { id: "q4" }], missStages: [
  { id: "q1", stage: sm.stage, line: sm.line, to: sm.to, pathOk: sm.pathOk },
  { id: "q2", stage: "text", line: "q2#1: 文の中身（…）・道 返信 → 返信", to: "返信", pathOk: true },
  { id: "q3", stage: "brain", line: "q3#1: ブレイン（…）・道 返信 → AIX:見積", to: "AIX:見積", pathOk: false },
] };
const tally: Partial<Record<RouteSkip, number>> = {};
const ds = shadowLessonsOf(res, () => "返信:質問", (id) => (id === "q1" ? accept : id === "q2" ? ["返信"] : null), tally);
t("下書きは q1 だけ（q2 道は正解・q3 正解が分からない・q4 外れの段の記録が無い）", ds.length === 1 && ds[0].expected_act === accept[0] && ds[0].got_act === "2段:check");
t("下書きの形: 行の鍵は 正解>答え・学びの文に正解と答え・shadow", ds[0].dedupe_key === `exam:SW_A:q1:${accept[0]}>2段:check` && ds[0].lesson.includes(`正解 ${accept[0]} を 2段:check にした`) && ds[0].is_current === false && ds[0].miss_kind === "reply_vs_aix");
t("書かなかった訳を数える（見張りが「下書き 0」の訳を読む）", JSON.stringify(tally) === JSON.stringify({ pathOk: 1, accept: 1, noMiss: 1 }));
t("acceptOf を渡さない呼び方は書かない（正解を推測しない）", shadowLessonsOf(res, () => null).length === 0);

// ─── A: 作業員の対の確かな悪化を lessonsOut の1組に ───
const mask = (s: string | undefined) => (s == null ? s : s.replace(/「[^」]*」/g, "「…」"));
const onRows: MissRowLite[] = [
  { ...row, rep: 1 }, { ...row, rep: 2 },
  { id: "q9", rep: 1, essence: { code: "返信", ok: true }, path: { code: "返信", ok: true }, score: { pass: true } },
];
const pl = cmdPairLessonOf({ label: "x-1-pair", switches: ["SW_A"], at: "2027-01-02T10:00:00Z", verdict: "確かな悪化 1（q1 「本文」）", worseSure: ["q1", "q1", "q8"], onRows, guardsFail: ["q1"], mask, tagsOf: (id, rep) => (id === "q1" && rep >= 1 ? ["scene_net:返信:質問"] : null) });
t("対の組: 確かな悪化の問題ごと（重ねない）", !!pl && pl.worseSure.map((w) => w.id).join() === "q1,q8" && pl.label === "x-1-pair" && pl.switches.join() === "SW_A");
t("対の組: 外れの段は係と同じ部品（最終の道 to・pathOk・本質）", !!pl && pl.missStages.length === 1 && pl.missStages[0].to === "2段:check" && pl.missStages[0].pathOk === false && pl.missStages[0].essence === "返信" && pl.missStages[0].guardFail === true);
t("対の組: 回ごとの記録の印を行に付ける（場面の網の印から場面）", !!pl && pl.missStages[0].scene === "返信:質問");
t("対の組: 本文を伏せる", !!pl && pl.verdict === "確かな悪化 1（q1 「…」）");
t("対の組: on の行が無い問題は外れの段が無い（下書きの側で noMiss）", !!pl && !pl.missStages.some((m) => m.id === "q8"));
t("対の組: 確かな悪化 0 は足さない", cmdPairLessonOf({ label: "y-pair", switches: [], at: "x", verdict: "確かな悪化0", worseSure: [], onRows, mask }) === null);
t("対の組から下書き（同じ口で作れる）", (() => { const d = shadowLessonsOf(pl!, () => null, (id) => (id === "q1" ? accept : null)); return d.length === 1 && d[0].expected_act === accept[0]; })());
t("スイッチ: NIGHT_LESSONS_CMD_PAIRS=off で今まで通り（既定 on）", CMD_PAIR_LESSONS_SWITCH === "NIGHT_LESSONS_CMD_PAIRS" && cmdPairLessonsOn({}) && !cmdPairLessonsOn({ NIGHT_LESSONS_CMD_PAIRS: "off" }));

// ─── つなぎ（置き所）: 組を読む台本が対の組を lessonsOut に足す・下書きの台本が正解の表を読む ───
const audit = readFileSync(join(__dirname, "..", "..", "audit-night-results.ts"), "utf8").replace(/\r\n/g, "\n");
const loop = audit.slice(audit.indexOf("for (const p of cp.pairs) {"), audit.indexOf("for (const s of cp.skipped)"));
const wiredA = (src: string) => src.includes("if (v.worseSure.length && cmdPairLessonsOn()) {") && src.includes("cmdPairLessonOf({") && src.includes("onRows: readLiteRows(onF)") && src.includes("if (l) { lessonsOut.push(l);");
t("つなぎ A: 対の読みの中で確かな悪化のある対を lessonsOut に足す", wiredA(loop));
t("壊す試し A: lessonsOut に足さないと落ちる", !wiredA(loop.replace("if (l) { lessonsOut.push(l);", "if (l) {")));
t("つなぎ B: 係の組の外れの段も to と pathOk を渡す", audit.includes("...(m.to !== undefined ? { to: m.to } : {}), ...(m.pathOk !== undefined ? { pathOk: m.pathOk } : {})"));
const sh = readFileSync(join(__dirname, "..", "..", "exam-lessons-shadow.ts"), "utf8").replace(/\r\n/g, "\n");
const wiredB = (src: string) => src.includes(`join("scripts", "brain-exam", "spec.json")`) && src.includes("(id) => acceptById.get(id) ?? null, skipped)") && src.includes("worse, fromPairs, skipped, specRead: acceptById.size, realmiss: realmiss ? realmiss.summary : { off: true }, drafts");
t("つなぎ B: 下書きの台本は正解の表（spec の accept）で書き、訳と数を控えに残す", wiredB(sh));
t("壊す試し B: 正解の表を渡さないと落ちる", !wiredB(sh.replace("(id) => acceptById.get(id) ?? null, skipped)", "undefined, skipped)")));

console.log(`exam-lessons-shadow ok ${n}`);
