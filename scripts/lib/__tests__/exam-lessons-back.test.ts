// npx tsx scripts/lib/__tests__/exam-lessons-back.test.ts
// 2027-01-02 作業員W2（台帳 #1661）: 流れの点検の行 exam_lessons_back（試験の外れが毎晩、統括の学びの下書きに返っているか）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EXAM_LESSONS_FILE, EXAM_LESSONS_STALE_H, examLessonsBackVerdict, examLessonsFactOf, type ExamLessonsFileLite } from "../exam-lessons-back";
import { IMPROVE_FLOW_BOTTLENECKS, judgeFlow, type FlowFacts } from "../improve-flow-bottlenecks";

let n = 0;
const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };

const now = Date.parse("2027-01-03T09:00:00+09:00");
const at = (hAgo: number) => new Date(now - hAgo * 3_600_000).toISOString();
const rm = (o: Partial<NonNullable<ExamLessonsFileLite["realmiss"]>> = {}) => ({ nightsNew: ["rt-on-0102"], added: 3, leftover: 0, skipped: {}, owner: true, drafts: 3, window: { nights: 5, entries: 10, worse: 2, bothFail: 8, waiting: 7 }, ledger: { entries: 10, drafted: 3, waiting: 7, gateReady: 1 }, ...o });
const file = (o: Partial<ExamLessonsFileLite> = {}): ExamLessonsFileLite => ({ at: at(10), days: 7, results: 1, worse: 1, fromPairs: 1, skipped: {}, drafts: [{}, {}, {}, {}], realmiss: rm(), ...o });
const V = (x: ExamLessonsFileLite | null, h?: number) => examLessonsBackVerdict(x === null ? null : { file: x }, now + (h ?? 0));

// ─── 読み口 ───
t("読み口: 無い＝null・読めない＝error・読めた＝file", examLessonsFactOf(null, `${EXAM_LESSONS_FILE} が無い`) === null && !!examLessonsFactOf("x", null)?.error && examLessonsFactOf({ at: "a" }, null)?.file?.at === "a");

// ─── 赤 ───
t("赤: 控えが無い（晩の鎖の手が一度も書いていない）", V(null).state === "bad" && V(null).why.includes("一度も書いていない"));
t("赤: 読めない", examLessonsBackVerdict({ file: null, error: "壊れた" }, now).state === "bad");
t("赤: 時刻が読めない", V(file({ at: "x" })).state === "bad");
t(`赤: ${EXAM_LESSONS_STALE_H}時間を過ぎた`, V(file({ at: at(EXAM_LESSONS_STALE_H + 1) })).state === "bad" && V(file({ at: at(EXAM_LESSONS_STALE_H + 1) })).why.includes("時間を過ぎた") && V(file({ at: at(EXAM_LESSONS_STALE_H - 1) })).state === "ok");
const cutExam = V(file({ worse: 2, skipped: { pathOk: 1, accept: 1 }, drafts: [{}, {}, {}], realmiss: rm({ drafts: 3 }) }));
t("赤: 係と対の悪化があるのにその下書き 0（表の下書きで隠さない）・訳を出す", cutExam.state === "bad" && cutExam.why.includes("確かな悪化 2 があるのに下書き 0") && cutExam.why.includes("道は正解（文の外れ） 1") && cutExam.why.includes("正解が分からない 1"));
const cutRm = V(file({ worse: 0, drafts: [], realmiss: rm({ drafts: 0, added: 0, leftover: 4, skipped: { noRows: 2 } }) }));
t("赤: 本物の外れがあるのにその下書き 0・訳と上限で数だけを出す", cutRm.state === "bad" && cutRm.why.includes("本物の外れ 10 があるのに下書き 0") && cutRm.why.includes("答えの行が無い 2") && cutRm.why.includes("上限で数だけ 4"));
t("赤: 両方の入口が切れたら両方を出す", (() => { const v = V(file({ worse: 1, drafts: [], realmiss: rm({ drafts: 0 }) })); return v.state === "bad" && v.why.includes("確かな悪化 1 があるのに") && v.why.includes("本物の外れ 10 があるのに"); })());

// ─── 緑と黄と？ ───
const green = V(file());
t("緑: 両方の入口に下書きがある・数を出す", green.state === "ok" && !green.why.startsWith("黄") && green.why.includes("確かな悪化 1 → 下書き 1") && green.why.includes("本物の外れ 10（悪くなった 2・両脚とも外れ 8）→ 下書き 3") && green.why.includes("3晩以上 1"));
t("緑: 係と対の悪化 0 でも表の下書きがあれば緑", V(file({ worse: 0, drafts: [{}, {}, {}] })).state === "ok" && !V(file({ worse: 0, drafts: [{}, {}, {}] })).why.startsWith("黄"));
const zero = V(file({ worse: 0, drafts: [], realmiss: rm({ drafts: 0, window: { nights: 5, entries: 0, worse: 0, bothFail: 0, waiting: 0 } }) }));
t("黄: 7日で外れの入口が 0（ok の頭に黄・）", zero.state === "ok" && zero.why.startsWith("黄・7日で外れの入口が 0"));
t("黄: 表の入口を止めた（NIGHT_LESSONS_REALMISS=off）", V(file({ realmiss: { off: true }, drafts: [{}] })).why.startsWith("黄・本物の外れの表を入口にしていない"));
t("赤は止めた時も係と対の切れを見る", V(file({ worse: 1, drafts: [], realmiss: { off: true } })).state === "bad");
const old = V({ at: at(5), days: 7, results: 0, drafts: [] });
t("？: 前の版の控え（数の欄が無い）は鮮度だけ見て？", old.state === "unknown" && old.why.includes("前の版の控え"));
t("前の版の控えでも古ければ赤", V({ at: at(40), results: 0, drafts: [] }).state === "bad");
t("読んでいない＝？", examLessonsBackVerdict(undefined, now).state === "unknown");
// 12/31 まで（結果 0・下書き 0・数の欄なし・01/01 の控え）の実物の形
t("実物の形（01/01 の控え）: 前の版＝？", examLessonsBackVerdict(examLessonsFactOf({ at: "2027-01-01T15:12:58.107Z", days: 7, results: 0, drafts: [], back: {} }, null), Date.parse("2027-01-02T13:00:00+09:00")).state === "unknown");

// ─── 流れの点検の行 ───
const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "exam_lessons_back");
t("行がある・台帳 #1661・持ち主 W2・KB 599027c6", !!row && row.ledgerItem === 1661 && row.owner === "作業員W2" && !!row.kb?.includes("599027c6") && row.must.includes(EXAM_LESSONS_FILE));
const ids = IMPROVE_FLOW_BOTTLENECKS.map((r) => r.id);
t("置き場所: 決めを引く形の行のすぐ後", ids.indexOf("exam_lessons_back") === ids.indexOf("gold_cite_forms_held") + 1);
const res = (f: Partial<FlowFacts>) => judgeFlow({ nowMs: now, ...f } as FlowFacts).find((r) => r.id === "exam_lessons_back");
t("行の判定は examLessons を読む（無い＝赤・緑の控え＝緑）", res({ examLessons: null })?.state === "bad" && res({ examLessons: { file: file() } })?.state === "ok" && res({})?.state === "unknown");
const flow = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
const wired = (s: string) => s.includes("examLessons: examLessonsFacts(),") && s.includes("const r = readCacheJson(cache, EXAM_LESSONS_FILE);");
t("つなぎ: 朝の点検が控えを読む", wired(flow));
t("壊す試し: 読まないと落ちる", !wired(flow.replace("examLessons: examLessonsFacts(),", "")));

console.log(`exam-lessons-back ok ${n}`);
