// 実行: npx tsx scripts/lib/__tests__/exam-writer-labels.test.ts
// 2026-12-24 夜 作業員W1（台帳 #1649）: 試験の問題の書き手の札（材料が先・決まらない問題だけ messages）・中身の印・作り直しの印・流れの点検の判定。値はすべて合成
import {
  writerFromMaterials, staffSendWindow, writerFromSend, needsLookup, buildWriterLabels, validLabelOf, writerLabelFactsOf, writerLabelVerdict, problemHash,
  UNKNOWN_RECHECK_DAYS, type ExamWriterLabelsFile,
} from "../exam-writer-labels";
import { problemHash as examProblemHash } from "../brain-exam-baseline";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }

const C = "c0000000-0000-4000-8000-000000000001";
const P = (id: string, x: Record<string, unknown> = {}) => ({ id, conv: C, at: "2026-12-01T01:00:00.000Z", staffDelayMin: 20, addedAt: "2026-12-01", tags: [] as string[], source: "作業員X の問題", staffText: "YUMA様、承知いたしました。", ...x });

console.log("元の材料（W2 の札 → writer の欄 → 出所の文）");
t("札「書き手:竹内さん」＝竹内さん（tag）", writerFromMaterials(P("q1", { tags: ["書き手:竹内さん"] })).writer === "takeuchi" && writerFromMaterials(P("q1", { tags: ["書き手:竹内さん"] })).how === "tag");
t("札「書き手:従業員」＝従業員（tag）", writerFromMaterials(P("q2", { tags: ["書き手:従業員"] })).writer === "employee");
t("writer の欄 employee＝従業員（field）", writerFromMaterials(P("q3", { writer: "employee" })).how === "field");
t("出所の文「竹内さんの番」「竹内さん本人の番」「竹内さんの実送信」＝竹内さん（source）", ["竹内さんの番（--suggest-sends）", "内覧後・竹内さん本人の番", "AI の下書きと竹内さんの実送信の差"].every((s) => writerFromMaterials(P("q4", { source: s })).writer === "takeuchi"));
t("出所の文「竹内さんの決め」は書き手ではない（決まらない）", writerFromMaterials(P("q5", { source: "作業員A（竹内さんの決め 12/02・#876）" })).writer === null);
t("出所の文に竹内さんと従業員の両方＝決まらない（source:両方）", (() => { const r = writerFromMaterials(P("q6", { source: "#12 従業員の番 q9 の差し替え（竹内さんの実送信）" })); return r.writer === null && r.conflict === "source:両方"; })());
t("札と出所の文が食い違えば札を先に・食い違いを残す", (() => { const r = writerFromMaterials(P("q7", { tags: ["書き手:従業員"], source: "竹内さんの番" })); return r.writer === "employee" && r.how === "tag" && r.conflict === "tag:employee≠source:takeuchi"; })());
t("writerNote も出所の文として読む", writerFromMaterials(P("q8", { writerNote: "12/03 作業員C: 竹内さんの返信を正解に" })).writer === "takeuchi");

console.log("messages の窓と書き手");
const w = staffSendWindow(P("q9"))!;
t("窓＝お客様の番から返すまでの分＋10分", w.from === "2026-12-01T01:00:00.000Z" && w.to === "2026-12-01T01:30:00.000Z" && w.conv === C);
t("返すまでの分が無ければ48時間・会話か時刻が無ければ窓なし", staffSendWindow(P("q9", { staffDelayMin: null }))!.to === "2026-12-03T01:00:00.000Z" && staffSendWindow(P("q9", { conv: null })) === null && staffSendWindow(P("q9", { at: "x" })) === null);
const s = (id: string, at: string, writer: string | null, conf: string | null = "sure") => ({ id, created_at: at, staff_writer: writer, staff_writer_confidence: conf });
t("窓の中の最初の送信が sure なら書き手（8字の id）", (() => { const r = writerFromSend([s("bbbbbbbb-2", "2026-12-01T01:20:00Z", "employee"), s("aaaaaaaa-1", "2026-12-01T01:10:00Z", "takeuchi")]); return r.writer === "takeuchi" && r.how === "msg" && r.msg8 === "aaaaaaaa"; })());
t("sure でない・書き手が無い＝分からない（msg:unsure）・送信が無い＝msg:none・読みの誤り＝lookup_failed", writerFromSend([s("cccccccc", "2026-12-01T01:10:00Z", null, null)]).how === "msg:unsure" && writerFromSend([]).how === "msg:none" && writerFromSend(null).how === "lookup_failed");

console.log("引き直すか（材料で決まる問題は読まない）");
const now = Date.parse("2026-12-24T14:00:00Z");
const pU = P("q10");
const hU = problemHash(pU);
const row = (x: Partial<ExamWriterLabelsFile["labels"][string]>) => ({ hash: hU, writer: "unknown" as const, how: "msg:none" as const, msg8: null, conflict: null, labeledAt: "2026-12-23T14:00:00Z", checkedAt: "2026-12-23T14:00:00Z", rebuild: "pending", failedSince: null, ...x });
t("材料で決まる問題は読まない", !needsLookup(P("q11", { tags: ["書き手:竹内さん"] }), "h", null, now));
t("前の札が無い・印が違う・読みの誤りだった＝読む", needsLookup(pU, hU, null, now) && needsLookup(pU, hU, row({ hash: "other" }), now) && needsLookup(pU, hU, row({ how: "lookup_failed" }), now));
t("印が同じで分からないのまま7日たったら読む・それまでは読まない", needsLookup(pU, hU, row({ labeledAt: new Date(now - UNKNOWN_RECHECK_DAYS * 86_400_000).toISOString() }), now) && !needsLookup(pU, hU, row({}), now));
t("印が同じで決まっている札（msg で竹内さん）は読まない", !needsLookup(pU, hU, row({ writer: "takeuchi", how: "msg" }), now));

console.log("札の表を作る");
const problems = [P("q1", { tags: ["書き手:竹内さん"] }), P("q2", { tags: ["書き手:従業員"] }), P("q10"), P("q12"), P("q13", { conv: null }), P("q14")];
const lookups = new Map([["q10", [s("dddddddd-1", "2026-12-01T01:05:00Z", "takeuchi")]], ["q12", [s("eeeeeeee-1", "2026-12-01T01:05:00Z", null, null)]], ["q14", null]] as Array<[string, ReturnType<typeof s>[] | null]>);
const f1 = buildWriterLabels({ problems, prev: null, lookups, nowIso: "2026-12-24T13:00:00.000Z", problemsPath: "scripts/brain-exam/problems.json" });
const L = f1.labels;
t("材料・messages で決まる（q1 tag・q2 tag・q10 msg 竹内さん・q12 msg:unsure）", L.q1.writer === "takeuchi" && L.q1.how === "tag" && L.q2.writer === "employee" && L.q10.writer === "takeuchi" && L.q10.how === "msg" && L.q10.msg8 === "dddddddd" && L.q12.how === "msg:unsure", JSON.stringify(L));
t("会話の無い問題は no_turn（分からない）・読みの誤りは lookup_failed（札なし扱い・最初の時刻）", L.q13.how === "no_turn" && L.q14.how === "lookup_failed" && L.q14.failedSince === "2026-12-24T13:00:00.000Z");
t("作り直しの印: 竹内さん null・従業員と分からない pending", L.q1.rebuild === null && L.q10.rebuild === null && L.q2.rebuild === "pending" && L.q12.rebuild === "pending" && L.q13.rebuild === "pending");
t("数（書き手・決め方・作り直し待ち・札なし）", f1.counts["writer:takeuchi"] === 2 && f1.counts["writer:employee"] === 1 && f1.counts["writer:unknown"] === 3 && f1.counts["rebuild:pending"] === 4 && f1.counts.unlabeled === 1 && f1.problems === 6, JSON.stringify(f1.counts));
t("札の行は id の順・中身の印つき", Object.keys(L).join() === "q1,q10,q12,q13,q14,q2" && L.q1.hash === problemHash(problems[0]));

console.log("次の晩（前の札を使う・W2 が問題を変えたら札は無い扱い・作り直した印は残す）");
const prev: ExamWriterLabelsFile = JSON.parse(JSON.stringify(f1));
prev.labels.q2.rebuild = "done:st2-overlay";
const changed = problems.map((p) => (p.id === "q12" ? { ...p, staffText: "YUMA様、確認いたします。" } : p));
const f2 = buildWriterLabels({ problems: changed, prev, lookups: new Map([["q14", [s("ffffffff-1", "2026-12-01T01:05:00Z", "employee")]]]), nowIso: "2026-12-25T13:00:00.000Z", problemsPath: "p" });
t("印が同じ札はそのまま（決めた時刻も）・確かめた時刻は新しく", f2.labels.q10.writer === "takeuchi" && f2.labels.q10.labeledAt === "2026-12-24T13:00:00.000Z" && f2.labels.q10.checkedAt === "2026-12-25T13:00:00.000Z");
t("W2 が変えた問題（印が違う）で読まなかった物は札なし（lookup_failed）＝次の晩に読む", f2.labels.q12.how === "lookup_failed" && f2.labels.q12.hash !== prev.labels.q12.hash);
t("前の晩の読みの誤りを読み直せば札が付く（failedSince は消える）", f2.labels.q14.writer === "employee" && f2.labels.q14.how === "msg" && f2.labels.q14.failedSince === null);
t("作り直した印（done:…）は問題が同じ間は残す", f2.labels.q2.rebuild === "done:st2-overlay");
t("札の読みは問題の今の中身と印が同じ時だけ", validLabelOf(f2, changed[0])?.writer === "takeuchi" && validLabelOf(f2, { ...changed[0], tags: ["書き手:竹内さん", "新しい札"] }) === null && validLabelOf(f2, changed[3]) === null);
const f3 = buildWriterLabels({ problems: changed, prev: f2, lookups: new Map([["q12", null]]), nowIso: "2026-12-26T13:00:00.000Z", problemsPath: "p" });
t("読みの誤りが続けば最初の時刻を持ち越す", f3.labels.q12.failedSince === "2026-12-25T13:00:00.000Z");

console.log("中身の印は試験の鎖と同じ線（brain-exam-baseline.problemHash）");
{
  const withBuilt = P("q20", { builtAt: "2026-12-01T00:00:00.000Z" });
  t("builtAt のある行・無い行とも、試験の鎖の印と同じ値", problemHash(withBuilt) === examProblemHash(withBuilt) && problemHash(P("q21")) === examProblemHash(P("q21")));
  t("作り直し（builtAt・staffDelayMin だけ変わる）では印は変わらない・ほかの欄が変われば変わる",
    problemHash(withBuilt) === problemHash({ ...withBuilt, builtAt: "2026-12-20T00:00:00.000Z", staffDelayMin: 45 }) && problemHash(withBuilt) !== problemHash({ ...withBuilt, staffText: "YUMA様、確認いたします。" }));
}

console.log("流れの点検（札の無い問題の数・2晩続けば赤）");
const N = Date.parse("2026-12-26T23:00:00Z");
t("札の表が無い＝？", writerLabelVerdict(writerLabelFactsOf(null, null) ?? undefined, N).state === "unknown");
t("最後の晩が50時間より前＝赤", writerLabelVerdict(writerLabelFactsOf({ ...f3, builtAt: "2026-12-24T20:00:00.000Z" }, null), N).state === "bad");
t("2晩続けて札の付かない問題＝赤（例の id）", (() => { const v = writerLabelVerdict(writerLabelFactsOf(f3, null), N); return v.state === "bad" && v.why.includes("q12"); })());
const okFile = buildWriterLabels({ problems: changed, prev: f2, lookups: new Map([["q12", [s("gggggggg-1", "2026-12-01T01:05:00Z", "employee")]]]), nowIso: "2026-12-26T13:00:00.000Z", problemsPath: "p" });
t("全部付いた＝緑（札の数・書き手・作り直し待ち）", (() => { const v = writerLabelVerdict(writerLabelFactsOf(okFile, Date.parse("2026-12-26T18:00:00Z")), N); return v.state === "ok" && v.why.startsWith("札 6/6（竹内さん 2・従業員 3・分からない 1）") && v.why.includes("前の晩の後に問題が変わった"); })(), writerLabelVerdict(writerLabelFactsOf(okFile, null), N).why);
t("読みの誤りが1晩だけ＝緑（待つ）", writerLabelVerdict(writerLabelFactsOf(f2, null), Date.parse("2026-12-25T20:00:00Z")).state === "ok");

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
