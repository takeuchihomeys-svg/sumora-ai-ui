// 2026-12-24 作業員W2（台帳 #1622）: 試験の問題の「試す決め」の欄（exam-problem-decisions.ts）・足す入口の門・decision-exam-align の欄での数え直しの試験。
//   決めの本文・問題の番号はすべて作った物（実物の会話・設計知見の本文は使わない）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  parseDecisionArg, checkProblemDecisions, explicitKbIdsOf, deriveDecisions, planProblem, namedProblemsOf, countPlan, alignByField, toField,
  decisionsGateOn, goldHas, NEAR_MIN_SIM, type ProblemDecision, type DecisionGold,
  retiredReviews, retiredAutoLinks, retiredMorningLine, planRetiredLedger, retiredLedgerTitle, RETIRED_LEDGER_PREFIX,
  retiredCitations, reviewedPairsOf, reviewedRetiredCount,
  retiredDatedQuotes, goldTextsOf, DATED_WINDOW, DATED_MIN_LEN,
} from "../exam-problem-decisions";
import { polarityAt, type KbDecision } from "../decision-exam-align";
import { problemHash } from "../brain-exam-baseline";

let ok = 0, ng = 0;
const t = (name: string, f: () => unknown) => { try { const r = f(); if (r === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } };
const D = (id: string, title: string, insight = "", priority = 1, tags: string[] = []): KbDecision => ({ id: `${id}-0000-4000-8000-000000000000`, title, insight, priority, tags });

// ── 形（--decision= の値） ──
t("--decision の値を読む", () => { const r = parseDecisionArg("ABCDEF12|AIX:property_check_result|allow|物件確認した で送る"); return typeof r !== "string" && r.kb === "abcdef12" && r.move === "AIX:property_check_result" && r.polarity === "allow" && r.quote === "物件確認した で送る"; });
t("決めの言葉の中の | はそのまま", () => { const r = parseDecisionArg("abcdef12|返信|allow|A|B"); return typeof r !== "string" && r.quote === "A|B"; });
t("形の違う値は理由の文字列", () => [
  parseDecisionArg("abc|返信|allow|x"), parseDecisionArg("abcdef12|返事|allow|x"), parseDecisionArg("abcdef12|返信|yes|x"), parseDecisionArg("abcdef12|返信|allow|"),
].every((r) => typeof r === "string"));

// ── 門（足す入口） ──
const gold = { id: "q900", accept: ["AIX:property_check_result/mgmt_parking"], mustNot: ["返信", "2段:check"] };
const ent = (kb: string, move: string, polarity: "allow" | "forbid"): ProblemDecision => ({ kb, move, polarity, quote: "作った決めの言葉" });
const cur = new Set(["aaaaaaaa", "bbbbbbbb"]), ret = new Set(["cccccccc"]);
t("門は既定 on・EXAM_ADD_DECISIONS=off で止まる", () => decisionsGateOn({}) && !decisionsGateOn({ EXAM_ADD_DECISIONS: "off" }));
t("欄が無い問題は断る（書き方の言い添えつき）", () => { const r = checkProblemDecisions(gold); return !r.ok && /試す決めの欄/.test(r.why[0]) && /--decision=/.test(r.why[0]); });
t("ピッカーの無い一手でもピッカーつきの正解に当たる", () => goldHas(gold.accept, "AIX:property_check_result") && checkProblemDecisions({ ...gold, decisions: [ent("aaaaaaaa", "AIX:property_check_result", "allow")] }, { current: cur }).ok);
t("禁じる一手が言ってはいけないに入る＝通す", () => checkProblemDecisions({ ...gold, decisions: [ent("aaaaaaaa", "2段:check", "forbid")] }, { current: cur }).ok);
t("許す一手を言ってはいけないに持つ＝正解と食い違う", () => { const r = checkProblemDecisions({ ...gold, decisions: [ent("aaaaaaaa", "返信", "allow")] }, { current: cur }); return !r.ok && /食い違う/.test(r.why.join()); });
t("禁じる一手を正解に持つ＝食い違う", () => { const r = checkProblemDecisions({ ...gold, decisions: [ent("aaaaaaaa", "AIX:property_check_result", "forbid")] }, { current: cur }); return !r.ok && /食い違う/.test(r.why.join()); });
t("その一手を試していない（正解にも言ってはいけないにも無い）", () => { const r = checkProblemDecisions({ ...gold, decisions: [ent("aaaaaaaa", "AIX:estimate_sheet", "allow")] }, { current: cur }); return !r.ok && /試していない/.test(r.why.join()); });
t("退役した決め・現行の決めに無い決めは断る", () => {
  const a = checkProblemDecisions({ ...gold, decisions: [ent("cccccccc", "2段:check", "forbid")] }, { current: cur, retired: ret });
  const b = checkProblemDecisions({ ...gold, decisions: [ent("dddddddd", "2段:check", "forbid")] }, { current: cur, retired: ret });
  return !a.ok && /退役/.test(a.why.join()) && !b.ok && /現行の決め/.test(b.why.join());
});
t("同じ行が2つは断る", () => !checkProblemDecisions({ ...gold, decisions: [ent("aaaaaaaa", "2段:check", "forbid"), ent("aaaaaaaa", "2段:check", "forbid")] }, { current: cur }).ok);

// ── 問題の中の決めの id ──
t("欄 kb・札「決め:」・訳の中の頭8字を拾い、9桁の hash は拾わない", () => {
  const ids = explicitKbIdsOf({ kb: ["aaaaaaaa"], tags: ["決め:bbbbbbbb", "型:x"], why: "決め cccccccc で正解・commit 4ccbd1fdb は違う", writerNote: "dddddddd の注" });
  return ["aaaaaaaa", "bbbbbbbb", "cccccccc", "dddddddd"].every((x) => ids.includes(x)) && !ids.some((x) => x.startsWith("4ccbd1fd"));
});

// ── 決めの一手を正解に当てる ──
t("「返信ではなく AIX【物件ピックアップした】にする」は物件の AIX を許す（前の打ち消しは前の一手の物）", () => {
  const s = "返信ではなく AIX【物件ピックアップした】にする";
  const i = s.indexOf("AIX");
  return polarityAt(s, i, "AIX【物件ピックアップした】".length) === "allow";
});
t("「AIX【物件確認した】は送らない」は禁じる（今まで通り）", () => { const s = "この番は AIX【物件確認した】は送らない"; const i = s.indexOf("AIX"); return polarityAt(s, i, "AIX【物件確認した】".length) === "forbid"; });
t("決めの一手が正解に当たれば欄の行・逆なら食い違い", () => {
  const d = D("aaaaaaaa", "【決定】空室の確認は AIX【物件確認した】で送る");
  const a = deriveDecisions({ id: "q900", accept: ["AIX:property_check_result"], mustNot: [] }, d);
  const b = deriveDecisions({ id: "q901", accept: ["返信"], mustNot: ["AIX:property_check_result"] }, d);
  return a.entries.length === 1 && a.entries[0].polarity === "allow" && !a.conflicts.length && b.conflicts.length === 1 && !b.entries.length;
});
t("別の問題を名指しした一手は当てない", () => {
  const d = D("aaaaaaaa", "【決定】q123 は AIX【物件確認した】で送る");
  return deriveDecisions({ id: "q900", accept: ["AIX:property_check_result"] }, d).entries.length === 0 && deriveDecisions({ id: "q123", accept: ["AIX:property_check_result"] }, d).entries.length === 1;
});

// ── 計画（費用0の付け方） ──
const decs = [
  D("aaaaaaaa", "【決定】空室の確認は AIX【物件確認した】で送る"),
  D("bbbbbbbb", "【決定】一晩空いた続きの番は挨拶を付ける", "書き方の決め"),
  D("eeeeeeee", "【決定】内覧の日の指定は AIX【内覧日調整】で送る", "", 1, ["内覧"]),
];
const byId8 = new Map(decs.map((d) => [d.id.slice(0, 8), d]));
const inp = { decisions: decs, retired: new Map([["cccccccc", "aaaaaaaa"]]), otherCurrent: new Set(["ffffffff"]) };
t("問題が名指しした決め: 一手の決めは正解に当てて付ける・文の決めは正解の先頭の一手で付ける（text の印）", () => {
  const r = planProblem({ id: "q900", accept: ["AIX:property_check_result", "返信"], tags: ["決め:aaaaaaaa"], why: "bbbbbbbb の決め" }, inp, byId8, new Map());
  const a = r.entries.find((e) => e.kb === "aaaaaaaa"), b = r.entries.find((e) => e.kb === "bbbbbbbb");
  return !!a && a.move === "AIX:property_check_result" && !a.text && !!b && b.move === "AIX:property_check_result" && b.text === true && b.polarity === "allow";
});
t("退役した決めを持つ問題は見直し待ち（上書き先つき）・決めでない設計知見は別に数える", () => {
  const r = planProblem({ id: "q900", accept: ["返信"], why: "cccccccc と ffffffff" }, inp, byId8, new Map());
  return r.retired.length === 1 && r.retired[0].by === "aaaaaaaa" && r.notDecision.includes("ffffffff") && !r.entries.length;
});
t("本文の問題番号でつながる", () => {
  const named = namedProblemsOf([D("aaaaaaaa", "【決定】q777 は AIX【物件確認した】で送る")]);
  const r = planProblem({ id: "q777", accept: ["AIX:property_check_result"] }, { ...inp, decisions: [D("aaaaaaaa", "【決定】q777 は AIX【物件確認した】で送る")] }, new Map([["aaaaaaaa", D("aaaaaaaa", "【決定】q777 は AIX【物件確認した】で送る")]]), named);
  return r.entries.length === 1 && r.entries[0].via === "本文の問題番号";
});
t("近さ: 線より上・一手が当たり・場面が同じ物だけ付ける。場面が違えば迷う・線より下は見ない", () => {
  const near = new Map([["q901", [{ kb: "eeeeeeee", sim: 0.7 }]], ["q902", [{ kb: "eeeeeeee", sim: 0.7 }]], ["q903", [{ kb: "eeeeeeee", sim: NEAR_MIN_SIM - 0.05 }]]]);
  const sceneOf = new Map([["q901", "viewing"], ["q902", "estimate"], ["q903", "viewing"]]);
  const p = (id: string) => planProblem({ id, accept: ["AIX:viewing_invite"] }, { ...inp, near, sceneOf }, byId8, new Map());
  const a = p("q901"), b = p("q902"), c = p("q903");
  return a.entries.length === 1 && a.entries[0].via === "近さ" && !b.entries.length && b.ambiguous.length === 1 && /場面/.test(b.ambiguous[0].why) && !c.entries.length && !c.ambiguous.length;
});
t("今の欄は先頭に残す・数え", () => {
  const r = planProblem({ id: "q900", accept: ["返信"], decisions: [ent("bbbbbbbb", "返信", "allow")] }, inp, byId8, new Map());
  const c = countPlan([r, planProblem({ id: "q901", accept: ["返信"] }, inp, byId8, new Map())]);
  return r.entries[0].via === "欄" && c.withEntries === 1 && c.byVia.欄 === 1 && c.none === 1 && toField(r.entries).every((e) => Object.keys(e).sort().join() === "kb,move,polarity,quote");
});

// ── decision-exam-align の欄での数え直し ──
t("欄でつなぐ・食い違い・退役（見直し待ち）・設計知見に無い", () => {
  const fa = alignByField([
    { id: "q900", accept: ["AIX:property_check_result"], mustNot: ["返信"], decisions: [ent("aaaaaaaa", "AIX:property_check_result", "allow"), ent("aaaaaaaa", "返信", "allow")] },
    { id: "q901", accept: ["返信"], decisions: [ent("cccccccc", "返信", "allow"), ent("99999999", "返信", "allow")] },
    { id: "q902", accept: ["返信"] },
  ], new Set(["aaaaaaaa"]), new Map([["cccccccc", "aaaaaaaa"]]));
  return fa.withField === 2 && fa.problems === 3 && (fa.linked.get("aaaaaaaa") ?? []).length === 2 && fa.conflicts.length === 1 && fa.conflicts[0].kind === "試験が禁じる"
    && fa.retired.length === 1 && fa.retired[0].by === "aaaaaaaa" && fa.unknown.length === 1;
});

// ── 問題の中身の hash に欄を入れない（前の取り置きを作り直さない） ──
t("problemHash は欄の有る無しで変わらない・欄の無い問題の hash は今まで通り", () => {
  const p = { id: "q900", builtAt: "2026-12-24T00:00:00Z", accept: ["返信"], context: [] };
  return problemHash(p) === problemHash({ ...p, decisions: [ent("aaaaaaaa", "返信", "allow")] }) && problemHash(p) === problemHash({ ...p, builtAt: "2026-12-25T00:00:00Z" });
});

// ── つなぎ（足す入口・数え直し） ──
const rd = (f: string) => readFileSync(join(__dirname, "..", "..", f), "utf8");
t("足す入口3つが門を通す・表は門を通さず数だけ出す・数え直しが欄を読む", () => {
  const add = rd("brain-exam-add.ts"), watch = rd("realmiss-add-watch.ts"), table = rd("realmiss-table-build.ts"), audit = rd("audit-decision-exam-align.ts");
  return (add.match(/decisionGateRefusal\(sb, /g) ?? []).length === 2 && add.includes('argAll("decision")') && add.includes("decisions?: ProblemDecision[];")
    && watch.includes("decisionGateRefusal(sb, it.spec)") && watch.includes("deriveDecisions(it.spec, d)")
    && table.includes("試す決めの欄の無い新しい問題") && !table.includes("decisionGateRefusal")
    && audit.includes("alignByField(") && audit.includes('strength: "欄"');
});

// ── 退役の見張り（2026-12-24 W2 #1623・試験の考え方 ③）──
{
  const retired = new Map<string, string | null>([["aaaaaaaa", "bbbbbbbb"], ["cccccccc", null]]);
  const current = new Set(["bbbbbbbb", "dddddddd"]);
  const rows = [{ id: "q2", retired: [{ kb: "aaaaaaaa", by: "bbbbbbbb" }] }, { id: "q1", retired: [{ kb: "aaaaaaaa", by: "bbbbbbbb" }] }, { id: "q3", retired: [] }];
  const field = { retired: [{ kb: "aaaaaaaa", problem: "q1", by: "bbbbbbbb" }, { kb: "cccccccc", problem: "q4", by: null }] };
  const links = new Map([["q5", [{ kb: "cccccccc", kind: "fixed" }, { kb: "aaaaaaaa", kind: "auto" }]], ["q6", [{ kb: "aaaaaaaa", kind: "auto" }, { kb: "dddddddd", kind: "auto" }]]]);
  const rv = retiredReviews(rows, field, links, retired, current);
  t("退役の見張り: 決めごとにまとめ、持ち方（文の id・欄・結んだつなぎ）を残す・近さのつなぎは見直しに入れない", () =>
    rv.length === 2 && rv[0].kb === "aaaaaaaa" && rv[0].by === "bbbbbbbb" && rv[0].problems.map((x) => x.id).join(",") === "q1,q2"
    && rv[0].problems[0].via.join("・") === "文の id・欄" && rv[1].kb === "cccccccc" && rv[1].problems.map((x) => `${x.id}:${x.via.join("・")}`).join(",") === "q4:欄,q5:結んだつなぎ");
  t("退役の見張り: 近さのつなぎの退役は本数だけ（現行の決めへのつなぎは数えない）", () => retiredAutoLinks(links, retired, current) === 2);
  t("退役の見張り: 朝の1行に問題の数・決めごとの上書き先・見た範囲", () => { const l = retiredMorningLine(rv, { problems: 656, retiredRead: 189, autoLinks: 2 }); return l.includes(": 4問") && l.includes("aaaaaaaa→bbbbbbbb 2問") && l.includes("cccccccc→上書き先なし 2問") && l.includes("問題 656 を見た・退役の行 189 を読んだ") && l.includes("近さのつなぎの退役 2本"); });
  t("退役の見張り: 0 の時も見た範囲を出す（見せかけの 0 と分ける）", () => retiredMorningLine([], { problems: 656, retiredRead: 189, autoLinks: 0 }).includes("0問（問題 656 を見た・退役の行 189 を読んだ）"));
  const open = [
    { id: 10, title: `${RETIRED_LEDGER_PREFIX}aaaaaaaa（→ bbbbbbbb）`, stage: "todo", next_step: "古い" },
    { id: 11, title: `${RETIRED_LEDGER_PREFIX}eeeeeeee（→ ffffffff）`, stage: "todo", next_step: "x" },
    { id: 12, title: `${RETIRED_LEDGER_PREFIX}cccccccc（→ 上書き先なし）`, stage: "done", next_step: "x" },
    { id: 13, title: "関係ない行", stage: "todo", next_step: "x" },
  ];
  const plan = planRetiredLedger(rv, open);
  t("台帳の計画: 開いた行が無い決め→作る（閉じた行はやり直しで作る）・ある→次の一手を更新・もう無い決め→見直し済みで閉じる・関係ない行は触らない", () =>
    plan.create.map((c) => c.kb).join(",") === "cccccccc" && plan.create[0].title === retiredLedgerTitle(rv[1]) && plan.create[0].kbIds.includes("e6d3fb79")
    && plan.update.map((u) => u.id).join(",") === "10" && plan.close.map((c) => c.id).join(",") === "11");
  t("台帳の計画: 次の一手が同じなら更新しない（毎晩の書き込みを増やさない）", () => planRetiredLedger(rv, [{ ...open[0], next_step: planRetiredLedger(rv, []).create[0].next }]).update.length === 0);
  t("晩の費用0の仕事が退役の見張りを台帳つきで流し、朝の1行が拾う", () => {
    const jobs = readFileSync(join(__dirname, "..", "exam-night-jobs.ts"), "utf8"), morning = readFileSync(join(__dirname, "..", "morning-cache-lines.ts"), "utf8");
    return /"scripts\/exam-problem-decisions\.ts", "--retired-watch", "--write-ledger"/.test(jobs) && morning.includes('"problem-decisions-retired.json"');
  });
}

// ── 4つ目の持ち方「決めが名指し」と見直した組の印（2026-12-24 W2・統括役 12/24 q777＝#1623 の見直し待ちの最初の実物）──
//   退役した決めの本文・会話の頭8字・問題の番号は作った物。形だけ実物（b1aa3683 の根拠「実送信がこの形（<会話> 12/09）」・q777 は文に id も欄もつなぎも無かった）
{
  const retired = new Map<string, string | null>([["aaaaaaaa", "bbbbbbbb"], ["cccccccc", null], ["eeeeeeee", "ffffffff"]]);
  const current = new Set(["bbbbbbbb", "ffffffff"]);
  const probs = [
    { id: "q901", conv: "11112222-aaaa-bbbb-cccc-000000000001", at: "2026-12-09T05:42:41Z" }, // JST 12/9
    { id: "q902", conv: "11112222-aaaa-bbbb-cccc-000000000001", at: "2026-12-14T03:01:00Z" }, // 同じ会話の別の日
    { id: "q903", conv: "33334444-aaaa-bbbb-cccc-000000000002", at: "2026-12-01T16:30:00Z" }, // JST 12/2
    { id: "q904", conv: "55556666-aaaa-bbbb-cccc-000000000003", at: "2026-11-20T01:00:00Z" },
    { id: "q905", conv: "55556666-aaaa-bbbb-cccc-000000000003", at: "2026-11-25T01:00:00Z" },
  ];
  const texts = new Map<string, string>([
    ["aaaaaaaa", "【決定】作った決め。根拠: 実送信がこの形（11112222 12/09）"],
    ["cccccccc", "作った決め。12/2 の会話 33334444 で外れた・問題 q904 も同じ"],
    ["eeeeeeee", "作った決め。会話 55556666 の流れ（日付なし）"],
    ["bbbbbbbb", "現行の決め q901 11112222 12/09"],
  ]);
  const c = retiredCitations(texts, probs, current);
  const pairs = c.pairs.map((x) => `${x.kb}:${x.problem}`).sort().join(",");
  t("決めが名指し: 会話＋後ろの日付はその日の問題だけ・前の日付も読む・問題番号・現行の決めは見ない", () => pairs === "aaaaaaaa:q901,cccccccc:q903,cccccccc:q904");
  t("決めが名指し: 日付の無い会話の名指しは見直しに入れず数だけ（会話の問題全部に広げない）", () => c.convOnly.length === 1 && c.convOnly[0].kb === "eeeeeeee" && c.convOnly[0].problems === 2 && !c.pairs.some((x) => x.kb === "eeeeeeee"));
  const rows = [{ id: "q906", retired: [{ kb: "cccccccc", by: null }] }];
  const field = { retired: [] as Array<{ kb: string; problem: string; by: string | null }> };
  const all = retiredReviews(rows, field, null, retired, current, { cited: c.pairs });
  t("決めが名指しは4つ目の持ち方として見直し待ちに入る", () => all.find((r) => r.kb === "aaaaaaaa")?.problems.map((p) => `${p.id}:${p.via.join("・")}`).join() === "q901:決めが名指し"
    && all.find((r) => r.kb === "cccccccc")?.problems.map((p) => `${p.id}:${p.via.join("・")}`).join() === "q903:決めが名指し,q904:決めが名指し,q906:文の id");
  const reviewed = reviewedPairsOf([{ id: "q901", retiredReviewed: [{ kb: "aaaaaaaa", at: "2026-12-24", note: "正解を新しい決めに直した" }] }, { id: "q903", retiredReviewed: [{ kb: "cccccccc", at: "2026-12-24", note: "" }] }, { id: "q904", retiredReviewed: [{ kb: "zz", note: "x" }] }]);
  t("見直した組の印: 理由（note）の無い印・頭8字でない印は使わない", () => reviewed.size === 1 && !!reviewed.get("q901")?.has("aaaaaaaa"));
  const rv = retiredReviews(rows, field, null, retired, current, { cited: c.pairs, reviewed });
  t("見直した組は見直し待ちから外れ、全部見直した決めは消える（台帳の行が閉じる）", () => !rv.some((r) => r.kb === "aaaaaaaa") && rv.find((r) => r.kb === "cccccccc")?.problems.length === 3
    && planRetiredLedger(rv, [{ id: 20, title: `${RETIRED_LEDGER_PREFIX}aaaaaaaa（→ bbbbbbbb）`, stage: "todo", next_step: "x" }]).close.map((x) => x.id).join() === "20");
  t("見直し済みの数は退役した決めの組だけ・朝の1行に出す", () => reviewedRetiredCount(reviewed, retired, current) === 1 && reviewedRetiredCount(new Map([["q1", new Set(["bbbbbbbb"])]]), retired, current) === 0
    && retiredMorningLine(rv, { problems: 5, retiredRead: 3, autoLinks: 0, reviewed: 1 }).includes("見直し済み 1組"));
}
// 実物: q777 の正解は竹内さんの決め ba80c252（12/24・統括役の決め）・同じ型（決まった内覧に部屋を足す番）の q049・q050 は決めの「その日に空きが分かる部屋」の側で返信のまま
{
  const spec = JSON.parse(readFileSync(join(__dirname, "..", "..", "brain-exam", "spec.json"), "utf8")) as Array<{ id: string; accept: string[]; mustNot?: string[]; tags?: string[]; why?: string; source?: string; addedBy?: string; decisions?: ProblemDecision[]; retiredReviewed?: Array<{ kb: string; note: string }> }>;
  const q = spec.find((x) => x.id === "q777")!;
  t("q777: 正解は確かめる約束（2段:check）・すぐ一緒にご案内の返信は言ってはいけない・欄は ba80c252・正解の訳に決め", () => q.accept.join() === "2段:check" && (q.mustNot ?? []).join() === "返信"
    && (q.decisions ?? []).some((d) => d.kb === "ba80c252" && d.move === "2段:check" && d.polarity === "allow") && (q.decisions ?? []).some((d) => d.kb === "ba80c252" && d.move === "返信" && d.polarity === "forbid")
    && /ba80c252/.test(q.why ?? "") && checkProblemDecisions(q as never, { current: new Set(["ba80c252"]), retired: new Set(["b1aa3683"]) }).ok);
  t("q777: 表の問題ではない（作り直しで消えない・戻らない）・退役した b1aa3683 は見直した印つき", () => !(q.tags ?? []).includes("realmiss-1202-1219") && q.addedBy !== "W2 realmiss-table-build"
    && (q.retiredReviewed ?? []).some((r) => r.kb === "b1aa3683" && r.note.length > 10));
  for (const id of ["q049", "q050"]) { const p = spec.find((x) => x.id === id)!; t(`${id}: 決めの「その日に空きが分かる部屋」の側＝返信のまま・欄に ba80c252`, () => p.accept.includes("返信") && (p.decisions ?? []).some((d) => d.kb === "ba80c252" && d.move === "返信" && d.polarity === "allow")); }
}
// 2026-12-25 W2（台帳 #1689）: 退役した決めを持つ問題の見直し。新しい決めで読み直して正解を変えない 29組（22問）に印（retiredReviewed）を書いた。
//   正解の直しが要る5組（q014・q120・q133 の 5aa28356＝AIX 直接の前の形が正解に残る／q039 の d5c33e6e＝acceptStrict が 11/05 の前の形／
//   q666 の 95a09d19＝返信が正解で f9df2089「返信だけで済ませない」と逆）は印を付けない＝見直し待ちに残す（統括役の OK と brain-exam の前後の後）
{
  type Mark = { kb: string; at?: string; note: string };
  const spec = JSON.parse(readFileSync(join(__dirname, "..", "..", "brain-exam", "spec.json"), "utf8")) as Array<{ id: string; accept?: string[]; acceptStrict?: string[]; mustNot?: string[]; retiredReviewed?: Mark[] }>;
  const raw = spec.reduce((a, p) => a + (Array.isArray(p.retiredReviewed) ? p.retiredReviewed.length : 0), 0);
  const pairs = reviewedPairsOf(spec);
  t("spec.json の見直しの印は全部使える形（頭8字・理由つき・同じ組の二重なし）＝黙って捨てられる印が無い", () => raw >= 30 && raw === [...pairs.values()].reduce((a, s) => a + s.size, 0));
  const want = "q013:5aa28356 q016:5aa28356 q074:5aa28356 q099:5aa28356 q130:4ecf3d3e q380:4ecf3d3e q381:4ecf3d3e q383:4ecf3d3e q094:aca164df q110:aca164df q112:aca164df q204:aca164df q094:2b1e0044 q110:2b1e0044 q112:2b1e0044 q110:145ef501 q112:145ef501 q585:944f1baa q586:944f1baa q406:d4da3919 q503:d4da3919 q038:d5c33e6e q565:11a2c493 q163:4696868e q163:df2c22ab q163:585f3b97 q059:4bde71a3 q034:9cc96432 q439:e199984b".split(" ");
  t("12/25 の見直しの 29組がそろう・理由に #1689 と見直しの中身", () => want.length === 29 && want.every((x) => { const [id, kb] = x.split(":"); const p = spec.find((q) => q.id === id); return !!pairs.get(id)?.has(kb) && (p?.retiredReviewed ?? []).some((r) => r.kb === kb && r.at === "2026-12-25" && r.note.includes("#1689") && r.note.length > 30); }));
  // 印を付けてよいのは正解を直した後だけ（付けたら前の形が残っていないこと）
  const g = (id: string) => spec.find((q) => q.id === id)!;
  const fixedOr = (id: string, kb: string, fixed: (p: ReturnType<typeof g>) => boolean) => !pairs.get(id)?.has(kb) || fixed(g(id));
  t("q014・q120・q133: 印は AIX 直接（前の 5aa28356 の形）を正解から外した後だけ", () => ["q014", "q120", "q133"].every((id) => fixedOr(id, "5aa28356", (p) => !(p.accept ?? []).some((a) => a === "AIX:estimate_sheet" || a === "AIX:property_check_result"))));
  t("q039: 印は acceptStrict を前の形（別の物件）から直した後だけ", () => fixedOr("q039", "d5c33e6e", (p) => !(p.acceptStrict ?? []).some((a) => a === "AIX:property_recommendation" || a === "2段:pickup")));
  t("q666: 印は返信だけの正解を外した後だけ（f9df2089 返信だけで済ませない）", () => fixedOr("q666", "95a09d19", (p) => !(p.accept ?? []).includes("返信")));
}

// ── 5つ目の持ち方「日付と言葉」（2026-12-29 W2 #2060・#1623 の子・統括役 12/29「拾っていなければ見張りの穴なので…拾えるようにしてください」）──
//   退役した決めの題・問題の文・番号は作った物。形だけ実物（q195 は 12/28 に退役した決めを「10/20 P1: 物件資料への『…』」で引き、文の id・欄・結んだつなぎ・名指しのどれも無かった）
{
  const current = new Set(["bbbbbbbb"]);
  const rowsR = [
    { kb: "aaaaaaaa", title: "【決定】物件資料への『初期費用お願いします』は確認の旨と御見積書", createdAt: "2026-10-20T00:42:35Z" }, // JST 10/20
    { kb: "bbbbbbbb", title: "【決定】現行の決め『初期費用お願いします』", createdAt: "2026-10-20T03:00:00Z" }, // 現行＝見ない
    { kb: "cccccccc", title: "【決定】作った決め「内覧の日を先に聞く」（竹内さん 11/03 夜）", createdAt: "2026-11-04T01:00:00Z" }, // 作った日 11/4・題の日付 11/3
    { kb: "dddddddd", title: "【決定】日付の境目『夜中に作った決め』", createdAt: "2026-10-19T16:30:00Z" }, // JST 10/20 01:30（UTC では 10/19）
    { kb: "eeeeeeee", title: "【決定】別の日の決め『同じ日でない決め』", createdAt: "2026-10-21T03:00:00Z" }, // JST 10/21
    { kb: "ffffffff", title: "【決定】『四字の決』と『五字の決め』", createdAt: "2026-10-20T05:00:00Z" },
    { kb: "zz", title: "【決定】頭8字でない『初期費用お願いします』", createdAt: "2026-10-20T05:00:00Z" },
  ];
  const P = (id: string, why: string, more: Partial<DecisionGold> = {}) => ({ id, accept: ["返信"], why, ...more });
  const probs = [
    P("q901", "10/20 P1: 物件資料への『初期費用お願いします』は物件名を挙げて確認の旨"),
    P("q902", "竹内さんの決め『初期費用お願いします』（10/20）に合わせる"),
    P("q903", "10/21 の『初期費用お願いします』"),
    P("q904", "10/20 の決めで『初期費用のご案内』"),
    P("q905", "11/3 の決め「内覧の日を先に聞く」"),
    P("q906", "11/4 の決め「内覧の日を先に聞く」"),
    P("q907", "", { asks: [{ point: "10/20『夜中に作った決め』の形" }] }),
    P("q908", `10/20${"x".repeat(DATED_WINDOW)}『初期費用お願いします』`),
    P("q909", `10/20${"x".repeat(DATED_WINDOW + 1)}『初期費用お願いします』`),
    P("q910", "10/20『四字の決』"),
    P("q911", "10/20『五字の決め』"),
    P("q912", "10/20 の『物件資料への初期費用お願いしますという言葉』"),
    P("q913", "10月20日の『初期費用お願いします』"),
    P("q914", "１０/２０『初期費用お願いします』"),
    P("q915", "110/20『初期費用お願いします』・10/200『初期費用お願いします』"),
    P("q916", "10/20『初期費用お願いします』", { ng: ["10/20『初期費用お願いします』"] }),
    P("q917", "", { writerNote: "10/20『初期費用お願いします』" }),
    P("q918", "", { acceptWhen: { note: "10/20『初期費用お願いします』" } }),
    P("q919", "10/20 P1 の決め（言葉なし）・別の所に『初期費用お願いします』だけ".replace("別の所に", "x".repeat(60))),
  ];
  const got = retiredDatedQuotes(rowsR, probs, current);
  const has = (kb: string, id: string) => got.some((x) => x.kb === kb && x.problem === id);
  t("日付と言葉: 日付の後の言葉・前の言葉（q195 の形）", () => has("aaaaaaaa", "q901") && has("aaaaaaaa", "q902"));
  t("日付と言葉: 日付が違う・言葉が題に無い・日付だけ・言葉だけは組にしない", () => !got.some((x) => ["q903", "q904", "q919"].includes(x.problem)));
  t("日付と言葉: 題に書いた日付と作った日（JST）の両方で引く・JST の日付の境目", () => has("cccccccc", "q905") && has("cccccccc", "q906") && has("dddddddd", "q907"));
  t("日付と言葉: 幅は DATED_WINDOW 字ちょうどまで（1字超えたら組にしない）", () => has("aaaaaaaa", "q908") && !got.some((x) => x.problem === "q909"));
  t("日付と言葉: 言葉は DATED_MIN_LEN 字以上（4字は組にしない・5字は組にする）", () => DATED_MIN_LEN === 5 && !got.some((x) => x.problem === "q910") && has("ffffffff", "q911"));
  t("日付と言葉: 問題の言葉が題の言葉を含む時も組にする", () => has("aaaaaaaa", "q912"));
  t("日付と言葉: 10月20日・全角の数字も読む・110/20 と 10/200 は日付にしない", () => has("aaaaaaaa", "q913") && has("aaaaaaaa", "q914") && !got.some((x) => x.problem === "q915"));
  t("日付と言葉: 正解の訳・言ってはいけない・要点・書き手の注・acceptWhen の注を読む・同じ組は1つ", () => got.filter((x) => x.problem === "q916").length === 1 && has("aaaaaaaa", "q917") && has("aaaaaaaa", "q918") && has("dddddddd", "q907"));
  t("日付と言葉: 現行の決め・頭8字でない行は見ない", () => !got.some((x) => x.kb === "bbbbbbbb" || x.kb === "zz"));
  t("日付と言葉: 退役した行が無ければ組は 0（空の入力で落ちない）", () => retiredDatedQuotes([], probs, current).length === 0 && retiredDatedQuotes([{ kb: "aaaaaaaa", title: "", createdAt: null }], probs, current).length === 0);
  t("問題の文の欄は1か所（goldTextsOf）・決めの頭8字も同じ欄を読む", () => goldTextsOf({ why: "w", writerNote: "n", kbCheck: "k", acceptWhen: { note: "a" }, ng: ["g1", "g2"], asks: [{ point: "p" }] }).join() === "w,n,k,a,g1,g2,p"
    && explicitKbIdsOf({ acceptWhen: { note: "決め 1234abcd" }, asks: [{ point: "9876fedc の形" }] }).sort().join() === "1234abcd,9876fedc");
  // 見直し待ちに入れた時の持ち方と並び・見直した組は外す
  const retired = new Map<string, string | null>([["aaaaaaaa", "bbbbbbbb"], ["cccccccc", null], ["dddddddd", null], ["ffffffff", null]]);
  const field = { retired: [] as Array<{ kb: string; problem: string; by: string | null }> };
  const rv = retiredReviews([{ id: "q901", retired: [] }], field, null, retired, current, { cited: [{ kb: "aaaaaaaa", problem: "q902" }], dated: got });
  const a = rv.find((r) => r.kb === "aaaaaaaa");
  t("日付と言葉は5つ目の持ち方として見直し待ちに入る・名指しと重なれば並びは 決めが名指し→日付と言葉", () => a?.by === "bbbbbbbb" && a.problems.find((p) => p.id === "q901")?.via.join("・") === "日付と言葉"
    && a.problems.find((p) => p.id === "q902")?.via.join("・") === "決めが名指し・日付と言葉");
  const rv2 = retiredReviews([], field, null, retired, current, { dated: got, reviewed: new Map([["q901", new Set(["aaaaaaaa"])]]) });
  t("日付と言葉: 見直した組（retiredReviewed）は外す・退役の集合に無い決めは入れない", () => !rv2.find((r) => r.kb === "aaaaaaaa")?.problems.some((p) => p.id === "q901")
    && !retiredReviews([], field, null, new Map([["cccccccc", null]]), current, { dated: got }).some((r) => r.kb === "aaaaaaaa"));
  t("朝の1行: 見直し待ちに入れる前は日付と言葉の候補の数を出す（0 の時は出さない）", () => retiredMorningLine([], { problems: 5, retiredRead: 3, autoLinks: 0, datedHeld: 3 }).includes("日付と言葉の候補 3組")
    && retiredMorningLine(rv, { problems: 5, retiredRead: 3, autoLinks: 0, datedHeld: 2 }).includes("日付と言葉の候補 2組") && !retiredMorningLine([], { problems: 5, retiredRead: 3, autoLinks: 0, datedHeld: 0 }).includes("日付と言葉"));
  // 晩の見張りの線: 毎晩数える・見直し待ちに入れるのは --dated-quotes の時だけ・退役した行は1回だけ読む（作った日も）
  const cli = rd("exam-problem-decisions.ts"), server = rd("lib/exam-problem-decisions-server.ts");
  t("晩の見張り: 日付と言葉を毎晩数えて記録に残し、見直し待ちには --dated-quotes の時だけ入れる", () => cli.includes('const datedOn = flag("dated-quotes");') && cli.includes("retiredDatedQuotes(retiredRows, spec, kb.current)")
    && cli.includes("dated: datedOn ? dated : []") && cli.includes("datedCandidates: dated") && cli.includes("datedHeld: datedOn ? 0 : dated.length"));
  t("退役した行は1回だけ読み（作った日の列つき）本文と題の両方に使う", () => server.includes('select("id, title, insight, rationale, context, created_at")') && server.includes("return retiredTextsOf(await loadRetiredRows(sb));")
    && cli.includes("retiredTextsOf(retiredRows)") && !cli.includes("loadRetiredTexts("));
}
// 実物: q195 の文は退役した 359c8c60（10/20 JST に作った・題の言葉『初期費用お願いします』）を日付と言葉で引く。題は作った物（本物の題は使わない）。
//   見直した印（retiredReviewed）を付けるか、文を新しい決めに直すまで、5つ目の持ち方が拾う
{
  const spec = JSON.parse(readFileSync(join(__dirname, "..", "..", "brain-exam", "spec.json"), "utf8")) as Array<{ id: string; accept: string[]; why?: string; retiredReviewed?: unknown }>;
  const got = retiredDatedQuotes([{ kb: "359c8c60", title: "【決定】物件資料への『初期費用お願いします』", createdAt: "2026-10-20T00:42:35Z" }], spec, new Set());
  t("q195: 5つ目の持ち方が退役した 359c8c60 を拾う（見直した印があれば外れてよい）", () => got.some((x) => x.kb === "359c8c60" && x.problem === "q195") || !!reviewedPairsOf(spec).get("q195")?.has("359c8c60"));
}

console.log(`exam-problem-decisions: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
