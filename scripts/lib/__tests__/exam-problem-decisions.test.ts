// 2026-12-24 作業員W2（台帳 #1622）: 試験の問題の「試す決め」の欄（exam-problem-decisions.ts）・足す入口の門・decision-exam-align の欄での数え直しの試験。
//   決めの本文・問題の番号はすべて作った物（実物の会話・設計知見の本文は使わない）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  parseDecisionArg, checkProblemDecisions, explicitKbIdsOf, deriveDecisions, planProblem, namedProblemsOf, countPlan, alignByField, toField,
  decisionsGateOn, goldHas, NEAR_MIN_SIM, type ProblemDecision,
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

console.log(`exam-problem-decisions: ${ok} OK / ${ng} NG`);
if (ng) process.exit(1);
