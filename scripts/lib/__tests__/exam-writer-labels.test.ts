// 実行: npx tsx scripts/lib/__tests__/exam-writer-labels.test.ts
// 2026-12-24 夜 作業員W1（台帳 #1649）: 試験の問題の書き手の札（材料が先・決まらない問題だけ messages）・中身の印・作り直しの印・流れの点検の判定。値はすべて合成
import {
  writerFromMaterials, staffSendWindow, writerFromSend, needsLookup, buildWriterLabels, validLabelOf, writerLabelFactsOf, writerLabelVerdict, problemHash,
  answerFromOf, moveIn, isOwnerStandard, UNKNOWN_RECHECK_DAYS, WRITER_LABELS_VERSION, lookupCapOf, lookupReadSecsOf, WRITER_LOOKUP_READ_SECS, type ExamWriterLabelsFile, type ExamSpecLite,
} from "../exam-writer-labels";
import { problemHash as examProblemHash } from "../brain-exam-baseline";
import { nightZeroCostSteps } from "../exam-night-jobs";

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
const row = (x: Partial<ExamWriterLabelsFile["labels"][string]>) => ({ hash: hU, writer: "unknown" as const, how: "msg:none" as const, msg8: null, conflict: null, labeledAt: "2026-12-23T14:00:00Z", checkedAt: "2026-12-23T14:00:00Z", rebuild: "pending", failedSince: null, answerFrom: "unknown" as const, answerKb: [] as string[], ...x });
t("材料で竹内さんと決まる問題は読まない", !needsLookup(P("q11", { tags: ["書き手:竹内さん"] }), "h", null, now));
t("前の札が無い・印が違う・読みの誤りだった＝読む", needsLookup(pU, hU, null, now) && needsLookup(pU, hU, row({ hash: "other" }), now) && needsLookup(pU, hU, row({ how: "lookup_failed" }), now));
t("印が同じで分からないのまま7日たったら読む・それまでは読まない", needsLookup(pU, hU, row({ labeledAt: new Date(now - UNKNOWN_RECHECK_DAYS * 86_400_000).toISOString() }), now) && !needsLookup(pU, hU, row({}), now));
t("印が同じで決まっている札（msg で竹内さん）は読まない", !needsLookup(pU, hU, row({ writer: "takeuchi", how: "msg" }), now));
{
  // 版 2 ⑦: 材料の「従業員」（W2 の札は 竹内さんでない＝従業員と分からないの両方）は messages で分ける。分けた後（msg・msg:unsure・msg:none）は読まない
  const pE = P("q15", { tags: ["書き手:従業員"] }), hE = problemHash(pE);
  t("材料が従業員で、前の札が材料のまま（tag）＝読む・messages で分けた札は読まない", needsLookup(pE, hE, row({ hash: hE, writer: "employee", how: "tag" }), now) && !needsLookup(pE, hE, row({ hash: hE, writer: "employee", how: "msg" }), now) && !needsLookup(pE, hE, row({ hash: hE, how: "msg:unsure", labeledAt: "2026-12-23T14:00:00Z" }), now));
}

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
t("版 2・正解の元（竹内さん 2 は送信・ほかは従業員の送信 1・分からない 3）", WRITER_LABELS_VERSION === 2 && f1.version === 2 && L.q1.answerFrom === "takeuchi_send" && L.q10.answerFrom === "takeuchi_send" && L.q2.answerFrom === "employee_send" && L.q12.answerFrom === "unknown" && f1.counts["from:takeuchi_send"] === 2 && f1.counts["from:employee_send"] === 1 && f1.counts["from:unknown"] === 3, JSON.stringify(f1.counts));

console.log("材料が従業員の問題を messages で分ける（版 2 ⑦）");
{
  const pr = [P("q40", { tags: ["書き手:従業員"] }), P("q41", { tags: ["書き手:従業員"] }), P("q42", { tags: ["書き手:従業員"] }), P("q43", { tags: ["書き手:従業員"], conv: null }), P("q44", { writer: "employee" }), P("q45", { tags: ["書き手:従業員"] })];
  const lk = new Map([["q40", [s("a0a0a0a0-1", "2026-12-01T01:05:00Z", "takeuchi")]], ["q41", [s("a1a1a1a1-1", "2026-12-01T01:05:00Z", "employee", "likely")]], ["q42", null], ["q43", []], ["q44", [s("a4a4a4a4-1", "2026-12-01T01:05:00Z", "employee")]]] as Array<[string, ReturnType<typeof s>[] | null]>);
  const g = buildWriterLabels({ problems: pr, prev: null, lookups: lk, nowIso: "2026-12-24T13:00:00.000Z", problemsPath: "p" }).labels;
  t("sure の竹内さん＝竹内さん（msg）・材料との違いを残す・正解の元は竹内さんの送信・作り直さない", g.q40.writer === "takeuchi" && g.q40.how === "msg" && g.q40.conflict === "tag:employee→msg:takeuchi" && g.q40.answerFrom === "takeuchi_send" && g.q40.rebuild === null, JSON.stringify(g.q40));
  t("sure でない＝分からない（msg:unsure）・作り直し待ち", g.q41.writer === "unknown" && g.q41.how === "msg:unsure" && g.q41.rebuild === "pending");
  t("読みの誤り・会話の無い問題・まだ引いていない問題は材料のまま（従業員・札なしにしない）", g.q42.writer === "employee" && g.q42.how === "tag" && g.q42.failedSince === null && g.q43.writer === "employee" && g.q43.how === "tag" && g.q45.writer === "employee" && g.q45.how === "tag");
  t("writer の欄の従業員も分ける（sure の従業員＝msg）", g.q44.writer === "employee" && g.q44.how === "msg" && g.q44.answerFrom === "employee_send");
}

console.log("正解の元（竹内さんの送信／竹内さんの決め／従業員の送信／分からない・KB 2cea51db）");
{
  const base = { id: "q50", accept: ["2段:check"], mustNot: ["返信"] };
  const fixTags = ["書き手:従業員", "決め:ba80c252", "正解:竹内さんの決め"];
  const a1 = answerFromOf({ p: { ...base, tags: fixTags }, writer: "employee" });
  t("正解を決めに合わせて直した札＝竹内さんの決め（番の書き手が従業員でも）・決めの頭8字", a1.from === "owner_decision" && a1.how === "tag" && a1.kb.join() === "ba80c252", JSON.stringify(a1));
  const a2 = answerFromOf({ p: { ...base, tags: fixTags }, writer: "employee", kbCurrent: (k) => (k === "ba80c252" ? false : undefined) });
  t("直した元の決めが全部退役＝竹内さんの基準に数えない（見直し待ち）", a2.from === "employee_send" && a2.how === "retired");
  t("「竹内さんの決め12/02」「決めで外れ」「正解の出所:竹内さんの決め <8字>」も直した札", answerFromOf({ p: { ...base, tags: ["竹内さんの決め12/02"] }, writer: "unknown" }).from === "owner_decision" && answerFromOf({ p: { ...base, tags: ["決めで外れ（見張りでは合っていた番）"] }, writer: "unknown" }).from === "owner_decision" && answerFromOf({ p: { ...base, tags: ["正解の出所:竹内さんの決め 730c727e"] }, writer: "unknown" }).kb.join() === "730c727e");
  t("札「決め:<8字>」だけ（試す決めの印）は直した札でない", answerFromOf({ p: { ...base, tags: ["決め:a55046e1"] }, writer: "unknown" }).from === "unknown");
  t("書き手が竹内さん＝竹内さんの送信", answerFromOf({ p: base, writer: "takeuchi" }).from === "takeuchi_send");
  const dAllow = [{ kb: "0874801e", move: "2段:check", polarity: "allow", quote: "x" }];
  const a3 = answerFromOf({ p: { ...base, decisions: dAllow }, writer: "unknown" });
  t("決めの欄の許す一手が正解に入る＝竹内さんの決め（decisions）", a3.from === "owner_decision" && a3.how === "decisions" && a3.kb.join() === "0874801e");
  t("決めの欄の禁じる一手が言ってはいけないに入る＝竹内さんの決め", answerFromOf({ p: { ...base, decisions: [{ kb: "11111111", move: "返信", polarity: "forbid" }] }, writer: "employee" }).from === "owner_decision");
  t("決めの欄が正解と食い違う（許す一手が言ってはいけないに入る）＝数えない", answerFromOf({ p: { ...base, decisions: [...dAllow, { kb: "22222222", move: "返信", polarity: "allow" }] }, writer: "employee" }).from === "employee_send");
  t("決めの欄の決めが退役＝数えない（retired）", (() => { const r = answerFromOf({ p: { ...base, decisions: dAllow }, writer: "unknown", kbCurrent: () => false }); return r.from === "unknown" && r.how === "retired"; })());
  t("形の違う欄（頭8字でない・向きが無い）は使わない", answerFromOf({ p: { ...base, decisions: [{ kb: "xyz", move: "2段:check", polarity: "allow" }, { kb: "33333333", move: "2段:check", polarity: "must" }] }, writer: "unknown" }).from === "unknown");
  t("一手の当て方: ピッカーまで書いた符号・物件の家族・2段だけの正解", moveIn(["AIX:property_check_result/mgmt_parking"], "AIX:property_check_result") && moveIn(["AIX:物件"], "AIX:property_send") && moveIn(["2段"], "2段:estimate") && !moveIn(["2段:pickup"], "2段:check") && !moveIn(null, "返信"));
  const sp: ExamSpecLite = { id: "q51", tags: ["正解:竹内さんの決め", "決め:44444444"] };
  t("spec の札・決めの欄も読む（問題の欄に無くても）", answerFromOf({ p: { id: "q51", accept: ["返信"] }, spec: sp, writer: "unknown" }).from === "owner_decision" && answerFromOf({ p: { id: "q52", accept: ["返信"] }, spec: { id: "q52", decisions: [{ kb: "55555555", move: "返信", polarity: "allow" }] }, writer: "employee" }).kb.join() === "55555555");
  const pr = [P("q53", { accept: ["2段:check"] }), P("q54", { accept: ["返信"] })];
  const specs = new Map<string, ExamSpecLite>([["q53", { id: "q53", decisions: dAllow }]]);
  const fx = buildWriterLabels({ problems: pr, prev: null, lookups: new Map([["q53", [s("b3b3b3b3-1", "2026-12-01T01:05:00Z", "employee")]], ["q54", [s("b4b4b4b4-1", "2026-12-01T01:05:00Z", "employee")]]]), nowIso: "2026-12-24T13:00:00.000Z", problemsPath: "p", specs });
  t("札の表: 決めに合う従業員の番は作り直さない（null）・合わない従業員の番は作り直し待ち・数", fx.labels.q53.answerFrom === "owner_decision" && fx.labels.q53.rebuild === null && fx.labels.q53.answerKb.join() === "0874801e" && fx.labels.q54.rebuild === "pending" && fx.counts["from:owner_decision"] === 1 && fx.counts["fromHow:decisions"] === 1 && fx.counts["rebuild:pending"] === 1, JSON.stringify(fx.counts));
  t("竹内さんの基準の札か（送信・決め＝はい・従業員・分からない・札なし＝いいえ）", isOwnerStandard(fx.labels.q53) && !isOwnerStandard(fx.labels.q54) && !isOwnerStandard(null));
}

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

console.log("出所の文だけの竹内さん（12/24 統括役: 端末で分かった sure を材料の文より先に・q176 等の4問の形）");
{
  const pS = P("q60", { source: "竹内さんの実送信（--suggest-sends）" });
  const hS = problemHash(pS);
  const rS = (x: Partial<ExamWriterLabelsFile["labels"][string]>) => ({ ...row({ hash: hS, writer: "takeuchi", how: "source" }), ...x });
  t("出所の文だけの竹内さん: 前の札なし・まだ引いていない（how source）・印が違う＝読む",
    needsLookup(pS, hS, null, now) && needsLookup(pS, hS, rS({}), now) && needsLookup(pS, hS, rS({ hash: "other" }), now) && needsLookup(pS, hS, rS({ how: "lookup_failed" }), now));
  t("出所の文だけの竹内さん: 引いた札（msg）・sure でない／送信なしの注記がある札＝読まない",
    !needsLookup(pS, hS, rS({ how: "msg", writer: "employee" }), now) && !needsLookup(pS, hS, rS({ conflict: "msg:unsure" }), now) && !needsLookup(pS, hS, rS({ conflict: "x・msg:none" }), now));
  t("札・writer の欄の竹内さんは今まで通り読まない", !needsLookup(P("q61", { tags: ["書き手:竹内さん"], source: "竹内さんの実送信" }), "h", null, now) && !needsLookup(P("q62", { writer: "takeuchi" }), "h", null, now));
  const pr = [pS, P("q63", { source: "竹内さんの番" }), P("q64", { source: "竹内さん本人の番" }), P("q65", { source: "竹内さんの返信" }), P("q66", { tags: ["書き手:竹内さん"], source: "竹内さんの番" })];
  const lk = new Map<string, ReturnType<typeof s>[] | null>([
    ["q60", [s("e0e0e0e0-1", "2026-12-01T01:05:00Z", "employee")]],
    ["q63", [s("e3e3e3e3-1", "2026-12-01T01:05:00Z", "takeuchi")]],
    ["q64", [s("e4e4e4e4-1", "2026-12-01T01:05:00Z", "employee", "maybe")]],
    ["q65", null],
    ["q66", [s("e6e6e6e6-1", "2026-12-01T01:05:00Z", "employee")]],
  ]);
  const gf = buildWriterLabels({ problems: pr, prev: null, lookups: lk, nowIso: "2026-12-24T14:30:00.000Z", problemsPath: "p" });
  const g = gf.labels;
  t("食い違いに数えるのは本当の食い違いだけ（sure でない注記は別に数える）", gf.counts.conflict === 1 && gf.counts["source:msg_unsure"] === 1, JSON.stringify(gf.counts));
  t("sure の従業員 → 従業員（msg）・食い違いの注記・正解の元は従業員の送信・作り直し待ち",
    g.q60.writer === "employee" && g.q60.how === "msg" && /source:takeuchi→msg:employee/.test(g.q60.conflict ?? "") && g.q60.answerFrom === "employee_send" && g.q60.rebuild === "pending", JSON.stringify(g.q60));
  t("sure の竹内さん → 竹内さん（msg）・作り直さない", g.q63.writer === "takeuchi" && g.q63.how === "msg" && g.q63.answerFrom === "takeuchi_send" && g.q63.rebuild === null);
  t("sure でない → 材料のまま竹内さん（source）＋注記 msg:unsure", g.q64.writer === "takeuchi" && g.q64.how === "source" && /msg:unsure/.test(g.q64.conflict ?? "") && g.q64.msg8 === "e4e4e4e4");
  t("引けない晩 → 材料のまま竹内さん（注記なし＝次の晩に引く）", g.q65.writer === "takeuchi" && g.q65.how === "source" && !/msg:/.test(g.q65.conflict ?? "") && needsLookup(pr[3], problemHash(pr[3]), g.q65, now));
  t("札の竹内さんは引いた結果があっても札のまま", g.q66.writer === "takeuchi" && g.q66.how === "tag");
  const f = buildWriterLabels({ problems: pr, prev: { _note: "", version: WRITER_LABELS_VERSION, builtAt: "2026-12-24T14:30:00.000Z", problemsPath: "p", problems: pr.length, counts: {}, labels: g } satisfies ExamWriterLabelsFile, lookups: new Map(), nowIso: "2026-12-25T14:30:00.000Z", problemsPath: "p" }).labels;
  t("次の晩に引かなくても、前に引いた従業員の札は残る（材料の竹内さんに戻さない）", f.q60.writer === "employee" && f.q60.how === "msg" && f.q60.answerFrom === "employee_send");
}

{
  console.log("読みの既定（#1677 の 1・上限なし＝時間の枠の中で全部）");
  t("--max-lookups が無い・空 → 上限なし", lookupCapOf(undefined) === Infinity && lookupCapOf("") === Infinity && lookupCapOf(" ") === Infinity);
  t("--max-lookups=700 は 700・0 と負は読まない・字は上限なし", lookupCapOf("700") === 700 && lookupCapOf("0") === 0 && lookupCapOf("-3") === 0 && lookupCapOf("abc") === Infinity && lookupCapOf("12.7") === 12);
  t("上限なしの slice は全部（12/24 夜の 400 で切れた形にならない）", Array.from({ length: 593 }, (_, i) => i).slice(0, lookupCapOf(undefined)).length === 593);
  t("時間の枠: 既定・0 以下と字は既定・正の数はその秒", lookupReadSecsOf(undefined) === WRITER_LOOKUP_READ_SECS && lookupReadSecsOf("0") === WRITER_LOOKUP_READ_SECS && lookupReadSecsOf("x") === WRITER_LOOKUP_READ_SECS && lookupReadSecsOf("120") === 120);
  const step = nightZeroCostSteps("x.json").find((s) => s.args[0] === "scripts/exam-writer-labels.ts");
  t("係の晩の仕事は書き手の札を --write で流し、上限を旗で決め打ちしない", !!step && step.args.includes("--write") && !step.args.some((a) => a.startsWith("--max-lookups")), JSON.stringify(step?.args));
  t("読みの時間の枠（＋読み込みの余り60秒）が係の晩の仕事の時間切れより短い", !!step && WRITER_LOOKUP_READ_SECS + 60 < step.timeoutMin * 60, `${WRITER_LOOKUP_READ_SECS}+60 vs ${step?.timeoutMin}分`);
}

console.log(`\n${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
