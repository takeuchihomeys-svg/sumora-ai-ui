// 2026-12-27 作業員W2（台帳 #1624）: scripts/lib/thought-exam.ts（渡す計画・採点の控え・予想の行）と scripts/thought-exam.ts の形の試験
// 実行: npx tsx scripts/lib/__tests__/thought-exam.test.ts（LLM も DB も使わない・文は作った文）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  examPredictionRows, examRunRowsOf, injectFileOf, keepHumanVerdicts, manifestOf, planThoughtRuns, scorePairOf, sureListOf, thoughtColumnsToWrite, thoughtInjectText,
  totalScoresOf, withPairScores, THOUGHT_EXAM_PREDICTED_BY_PREFIX, type ExamLine, type ExamProblemLite, type ThoughtPlan, type ThoughtRow,
} from "../thought-exam";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, detail?: unknown) => { if (ok) pass++; else { fail++; console.error(`✗ ${name}${detail === undefined ? "" : ` → ${JSON.stringify(detail).slice(0, 400)}`}`); } };
const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");

const TH: ThoughtRow[] = [
  { id: "ax:estimate_first", kind: "axis", name: "見積は先", statement: "見積の頼みには先に約束を返す", when_yes: "見積と言われた時", when_no: "", version: 2, status: "hypothesis" },
  { id: "pr:viewing_invite", kind: "principle", name: "内覧の誘い", statement: "前向きなら内覧に誘う", when_yes: null, when_no: "物件を指さない時", version: 1, status: "hypothesis" },
  { id: "st:old_one", kind: "style", name: "古い", statement: "古い", version: 1, status: "retired" },
];
const PROBLEMS = ["q001", "q002", "q003", "q004", "q005", "q006", "q007", "q008"];
const LINKS = new Map<string, string[]>([
  ["q001", ["ax:estimate_first"]], ["q002", ["ax:estimate_first", "pr:viewing_invite"]], ["q003", ["pr:viewing_invite"]],
  ["q004", ["ax:unknown_one"]], ["q005", ["st:old_one"]], ["seed:1", ["ax:estimate_first"]],
]);
const shapeOk = (p: ThoughtPlan) => p.runs.every((r) => new Set(r.pairs.map((x) => x.problem)).size === r.pairs.length);

console.log("① 渡す計画（1つの回に1つの問題は考え1本・結んだ問題と結んでいない問題）");
{
  const p = planThoughtRuns({ problems: PROBLEMS, links: LINKS, thoughts: TH, reps: 3, minShows: 5, harmPerThought: 2 });
  t("どの回も1つの問題に考えは1本だけ", shapeOk(p), p.runs);
  const linkedOk = p.runs.every((r) => r.pairs.every((x) => x.side !== "linked" || (p.links[x.problem] ?? []).includes(x.thought)));
  const harmOk = p.runs.every((r) => r.pairs.every((x) => x.side !== "harm" || !(p.links[x.problem] ?? []).includes(x.thought)));
  t("結びの組は結んだ問題だけ・当てすぎの組は結んでいない問題だけ", linkedOk && harmOk);
  t("5回に届く数（3回なら2問）まで結んだ問題を選ぶ", p.perThought["ax:estimate_first"]?.linked === 2 && p.perThought["pr:viewing_invite"]?.linked === 2, p.perThought);
  t("当てすぎを見る問題は考えごとに2つ", p.perThought["ax:estimate_first"]?.harm === 2 && p.perThought["pr:viewing_invite"]?.harm === 2);
  t("知らない考え・退役した考え・試験の外（seed）の結びは外して数える", p.skipped.unknownThought === 2 && p.skipped.notInExam === 1 && !("ax:unknown_one" in p.perThought) && !("st:old_one" in p.perThought), p.skipped);
  t("q002 は2本に結ばれている＝別々の回に入る", p.runs.filter((r) => r.pairs.some((x) => x.problem === "q002")).length >= 1 && shapeOk(p));
  const p2 = planThoughtRuns({ problems: [...PROBLEMS].reverse(), links: new Map([...LINKS].reverse()), thoughts: [...TH].reverse(), reps: 3, minShows: 5, harmPerThought: 2 });
  t("入力の並びに依らず同じ計画", JSON.stringify(p2.runs) === JSON.stringify(p.runs) && JSON.stringify(p2.perThought) === JSON.stringify(p.perThought));
  const p3 = planThoughtRuns({ problems: PROBLEMS, links: LINKS, thoughts: TH, reps: 1, minShows: 5, harmPerThought: 0 });
  t("1回なら結んだ問題を全部（足りなければ届かない印）・当てすぎ 0 なら組なし", p3.perThought["ax:estimate_first"].linked === 2 && p3.perThought["ax:estimate_first"].short && p3.runs.every((r) => r.pairs.every((x) => x.side === "linked")), p3.perThought);
  const p4 = planThoughtRuns({ problems: ["q001"], links: new Map([["q001", ["ax:estimate_first"]]]), thoughts: TH, reps: 3, minShows: 5, harmPerThought: 2 });
  t("結んでいない問題が無い考えは印（当てすぎを見られない）", p4.skipped.noHarmPool === 1 && p4.perThought["ax:estimate_first"].harm === 0);
  const p5 = planThoughtRuns({ problems: PROBLEMS, links: new Map(), thoughts: TH });
  t("悪い入力: 結びが空なら回は0", p5.runs.length === 0 && Object.keys(p5.perThought).length === 0);
}

console.log("① 渡す文と控え（試験の時だけ・問題 id ごと・名前は伏せる）");
{
  const p = planThoughtRuns({ problems: PROBLEMS, links: LINKS, thoughts: TH, reps: 3, minShows: 5, harmPerThought: 2 });
  const byId = new Map(TH.map((x) => [x.id, x]));
  const r = p.runs[0];
  const inj = injectFileOf(r, byId, []);
  t("渡す文の鍵はその回の問題 id だけ（全問の「*」は作らない）", !("*" in inj) && Object.keys(inj).sort().join(",") === [...new Set(r.pairs.map((x) => x.problem))].sort().join(","), Object.keys(inj));
  t("1つの問題に1本（考えの文が入る）", Object.entries(inj).every(([q, s]) => { const id = r.pairs.find((x) => x.problem === q)!.thought; return s.includes(byId.get(id)!.statement) && (s.match(/【第2の竹内の考え/g) ?? []).length === 1; }));
  const named = thoughtInjectText({ id: "ax:x_y", kind: "axis", name: "山田さんの見積", statement: "山田さんには 090-1234-5678 へ電話", version: 1 }, ["山田"]);
  t("名簿の名前・電話の番号は伏せる", !named.includes("山田") && !named.includes("090-1234-5678"), named);
  t("空の使う時・使わない時の行は出さない", !thoughtInjectText(TH[0], []).includes("使わない時"));
  const m = manifestOf("thx0101", r, p, byId, "2026-12-27T00:00:00.000Z");
  t("控えに渡した考え・組の種類・計画の時の結び", Object.keys(m.give).length === Object.keys(inj).length && Object.values(m.side).every((x) => x === "linked" || x === "harm") && (m.links.q001 ?? []).includes("ax:estimate_first") && m.reps === 3 && m.run === r.n, m);
  const rEst = p.runs.find((x) => x.pairs.some((y) => y.thought === "ax:estimate_first"))!;
  const mEst = manifestOf("thx0101", rEst, p, byId, "2026-12-27T00:00:00.000Z");
  t("控えに渡した考えの版（表の version）", mEst.versions["ax:estimate_first"] === 2, mEst.versions);
  t("控えの結びは計画の写し（後で計画を変えても控えは変わらない）", (() => { const before = JSON.stringify(mEst.links); p.links.q001?.push("pr:viewing_invite"); const same = JSON.stringify(mEst.links) === before; p.links.q001?.pop(); return same; })());
}

console.log("② 採点（scoreThoughts に渡す行・控えの置き換え・確か）");
{
  const L = (id: string, rep: number, pass: boolean, extra: Partial<ExamLine> = {}): ExamLine => ({ id, rep, score: { pass }, path: { ok: pass, code: pass ? "返信" : "AIX:物件確認" }, essence: { ok: pass }, at: "2026-12-27T01:00:00.000Z", model: "gpt-x", ...extra });
  const rows = examRunRowsOf([L("q001", 1, true), { id: "q002", rep: 1, error: "失敗" }, { id: "bad" }, null, L("q003", 0, false)], { q001: "ax:estimate_first" });
  t("失敗の行・問題 id の無い行は数えない・rep が読めなければ 1・渡した考えを付ける", rows.rows.length === 2 && rows.skipped === 3 && rows.rows[0].thoughts?.[0] === "ax:estimate_first" && rows.rows[1].rep === 1 && (rows.rows[1].thoughts ?? []).length === 0, rows);
  const man = { give: { q001: "ax:estimate_first", q004: "ax:estimate_first" }, links: { q001: ["ax:estimate_first"] } };
  const on = [L("q001", 1, true), L("q001", 2, true), L("q001", 3, false), L("q004", 1, false)];
  const off = [L("q001", 1, false), L("q001", 2, true), L("q001", 3, true), L("q004", 1, true)];
  const s = scorePairOf(on, off, man).scores.find((x) => x.id === "ax:estimate_first")!;
  t("結んだ問題: 当たり2・外れ1・直った1／結んでいない問題: off 合格で on 不合格＝当てすぎ1", s.hit === 2 && s.miss === 1 && s.gain === 1 && s.harm === 1 && s.shown === 4, s);
  const e = (hit: number, miss: number, harm: number) => ({ off: "main", plan: "thx", run: 1, at: "2026-12-27T00:00:00Z", scores: [{ id: "ax:estimate_first", shown: hit + miss + harm, hit, miss, harm, neutral: 0, gain: 0, noOff: 0 }] });
  let led = withPairScores(null, "thx-r1", e(3, 1, 0));
  led = withPairScores(led, "thx-r1", e(3, 1, 0));
  t("同じ回の名は置き換え（2度数えない）", totalScoresOf(led)[0].hit === 3 && Object.keys(led.pairs).length === 1);
  led = withPairScores(led, "thx-r2", e(2, 0, 0));
  const tot = totalScoresOf(led);
  t("別の回は足す（当たり 5・外れ 1）", tot[0].hit === 5 && tot[0].miss === 1, tot);
  t("確か＝5回以上・7割・当てすぎ0", sureListOf(tot).map((x) => x.id).join(",") === "ax:estimate_first");
  t("当てすぎが1つでもあれば確かにしない", sureListOf(totalScoresOf(withPairScores(led, "thx-r3", e(0, 0, 1)))).length === 0);
  const cols = thoughtColumnsToWrite([...tot, { id: "ax:not_in_table", shown: 1, hit: 1, miss: 0, harm: 0, neutral: 0, gain: 0, noOff: 0 }], new Set(["ax:estimate_first"]));
  t("表に書くのは知っている考えの3つの数だけ（status・confirmed は書かない）", cols.rows.length === 1 && JSON.stringify(Object.keys(cols.rows[0]).sort()) === JSON.stringify(["hit_n", "id", "miss_n", "outside_n"]) && cols.unknown.join(",") === "ax:not_in_table", cols);
}

console.log("④ 予想の行（回×問・target_kind send・made_before false・人の採点は残す）");
{
  const L = (id: string, rep: number, ok: boolean, extra: Partial<ExamLine> = {}): ExamLine => ({ id, rep, score: { pass: ok }, path: { ok, code: ok ? "返信" : "AIX:物件確認" }, essence: { ok }, at: `2026-12-27T01:0${rep}:00.000Z`, model: "gpt-x", ...extra });
  const P = new Map<string, ExamProblemLite>([
    ["q001", { id: "q001", at: "2026-11-01T03:00:00Z", conv: "c1", watch: 19254, accept: ["返信"] }],
    ["q002", { id: "q002", at: "2026-11-02T03:00:00Z", conv: "c2", watch: null, accept: ["返信:山田さんに確認"] }],
    ["q003", { id: "q003", at: null, conv: "c3", accept: ["返信"] }],
    ["q004", { id: "q004", at: "2026-11-04T03:00:00Z", conv: "c4", accept: ["返信"], writer: "employee" }],
    ["q005", { id: "q005", at: "2026-11-05T03:00:00Z", conv: "c5", watch: 19254, accept: ["返信"] }],
    ["q006", { id: "q006", at: "2026-11-06T03:00:00Z", conv: "c6", accept: ["返信"] }],
  ]);
  const thoughts = new Map(TH.map((x) => [x.id, x]));
  const lines: ExamLine[] = [
    L("q001", 1, true), L("q001", 2, true), L("q001", 3, false),
    L("q002", 1, false), L("q002", 2, true),
    L("q003", 1, true), L("q004", 1, true),
    L("q005", 1, false, { matGap: 2 }),
    L("q006", 1, false), L("q006", 2, false),
    { id: "q007", rep: 1, error: "失敗" }, L("q009", 1, true),
  ];
  const man = { give: { q001: "ax:estimate_first", q002: "ax:gone_one", q006: "pr:viewing_invite" }, links: { q001: ["ax:estimate_first"], q006: ["pr:viewing_invite"] }, versions: { "ax:estimate_first": 2 } };
  const r = examPredictionRows({ label: "thx-r1", side: "on", lines, problems: P, manifest: man, thoughts, names: ["山田"], problemsVersion: "abc123", nowIso: "2026-12-27T02:00:00.000Z" });
  const by = (q: string) => r.rows.find((x) => (x.elements as { problem?: string } | null)?.problem === q);
  t("見張りの番があれば turn:<id>・無ければ q:<問題 id>", by("q001")?.target_ref === "turn:19254" && by("q002")?.target_ref === "q:q002", r.rows.map((x) => x.target_ref));
  t("同じ見張りの番の2つ目は q:<問題 id>（一意の鍵がぶつからない）", by("q005")?.target_ref === "q:q005" && r.skipped.dupTurn === 1);
  t("当たり＝道の合った回が多い・同じ数は外れ", by("q001")?.verdict === "当たり" && by("q002")?.verdict === "外れ" && by("q006")?.verdict === "外れ");
  t("番の無い問題・竹内さん本人でない問題・失敗の回だけ・正解の表に無い問題は作らない", !by("q003") && !by("q004") && r.skipped.noTurn === 1 && r.skipped.notTakeuchi === 1 && r.skipped.errorOnly === 1 && r.skipped.noProblem === 1, r.skipped);
  t("on の回は渡した考え（表にある物だけ）・知らない考えは外して数える", JSON.stringify(by("q001")?.thought_ids) === JSON.stringify(["ax:estimate_first"]) && (by("q002")?.thought_ids ?? ["x"]).length === 0 && r.skipped.unknownThought === 1);
  t("外れの層: 材料の欠け → material／結んだ考えを渡して本質も外れ → その考えの種類と id", by("q005")?.miss_layer === "material" && by("q006")?.miss_layer === "principle" && by("q006")?.miss_thought_id === "pr:viewing_invite" && by("q001")?.miss_layer === null, r.rows.map((x) => [x.target_ref, x.miss_layer, x.miss_thought_id]));
  t("名前の入った文は伏せる（竹内さんの一手の欄）", !(by("q002")?.actual ?? "").includes("山田") && (by("q002")?.actual ?? "").length > 0, by("q002")?.actual);
  const x = by("q001")!;
  t("決まった欄: send・後から作った印 false・exam:<回の名>・費用 0・rule:exam_path・note に on と問題集の版", x.target_kind === "send" && x.made_before === false && x.predicted_by === `${THOUGHT_EXAM_PREDICTED_BY_PREFIX}thx-r1` && x.cost_usd === 0 && x.verdict_by === "rule:exam_path" && x.note === "on・問題集 abc123" && x.basis_at === "2026-11-01T03:00:00.000Z" && x.predicted_at === "2026-12-27T01:01:00.000Z", x);
  const keys = new Set(r.rows.map((y) => JSON.stringify(Object.keys(y).sort())));
  t("全部の行に同じ列（束の upsert は列の和で書く）", keys.size === 1);
  const off = examPredictionRows({ label: "main-x", side: "off", lines, problems: P, manifest: man, thoughts, names: [], problemsVersion: "abc123", nowIso: "2026-12-27T02:00:00.000Z" });
  t("off の回は考えを付けない・外れた考えも付けない", off.rows.every((y) => y.thought_ids.length === 0 && y.miss_thought_id === null && y.note?.startsWith("off")));
  const kept = keepHumanVerdicts(r.rows, [
    { target_ref: "turn:19254", predicted_by: "exam:thx-r1", verdict: "外れ", verdict_by: "統括役", verdict_at: "2026-12-27T03:00:00Z", miss_layer: "axis", miss_thought_id: "ax:estimate_first", new_axis: null, note: "人が見た" },
    { target_ref: "q:q002", predicted_by: "exam:thx-r1", verdict: "当たり", verdict_by: "rule:exam_path", verdict_at: null, miss_layer: null, miss_thought_id: null, new_axis: "新しい軸", note: null },
  ]);
  const k1 = kept.rows.find((y) => y.target_ref === "turn:19254")!, k2 = kept.rows.find((y) => y.target_ref === "q:q002")!;
  t("人の当たり外れは上書きしない・rule: の採点は書き直す（new_axis は残す）", kept.kept === 1 && k1.verdict === "外れ" && k1.verdict_by === "統括役" && k1.note === "人が見た" && k2.verdict === "外れ" && k2.verdict_by === "rule:exam_path" && k2.new_axis === "新しい軸", { k1, k2 });
}

console.log("台本の形（書くのは --write だけ・2度書きを止める・頁で読む・型を広げた）");
{
  const s = src("scripts/thought-exam.ts");
  const iW1 = s.indexOf("if (!WRITE) { console.log(\"\\n（書かない: --write で takeuchi_thoughts"), iU = s.indexOf('.from("takeuchi_thoughts").update(');
  const iW2 = s.indexOf("if (!WRITE) { console.log(\"\\n（書かない: --write で takeuchi_predictions"), iDup = s.indexOf("同じ回（${by}）の行が既に"), iUp = s.indexOf('.from("takeuchi_predictions").upsert(');
  t("②の書き込みは --write の後だけ", iW1 > 0 && iU > iW1, { iW1, iU });
  t("④の書き込みは --write の後・2度書きの止めの後だけ", iW2 > 0 && iDup > iW2 && iUp > iDup, { iW2, iDup, iUp });
  t("②は3つの数と last_scored_at だけを書く（status・confirmed_by を書かない）", /update\(\{ hit_n: c\.hit_n, miss_n: c\.miss_n, outside_n: c\.outside_n, last_scored_at: now \}\)/.test(s) && !/confirmed_by:/.test(s) && !/status: "confirmed"/.test(s));
  t("④は一意の鍵で upsert・--replace の時だけ書き直す", s.includes('onConflict: "target_kind,target_ref,predicted_by"') && s.includes('existing.length && !has("replace")'));
  t("読みは頁で（.limit を使わない）", !/\.limit\(/.test(s) && (s.match(/\.range\(a, b\)/g) ?? []).length >= 3);
  t("お客様の番の考えだけ・退役した考えは読まない", s.includes('.neq("status", "retired").not("scenes", "cs", ST2_NOT_WORK_CS)'));
  t("LLM を呼ばない（試験の回は係が流す）", !/llm-test-harness|callLLM|fetch\(/.test(s));
  const rec = src("app/lib/second-takeuchi-records.ts");
  t("St2Prediction の target_kind を send まで広げた（owner_question は今まで通り）", /target_kind: "owner_question" \| "send";/.test(rec) && rec.includes('target_kind: "owner_question", target_ref: `oq:${q.id}`'));
  const ddl = src("app/api/migrate-schema/route.ts");
  t("DB の CHECK は send を既に持つ（DDL なし）", ddl.includes("target_kind TEXT NOT NULL CHECK (target_kind IN ('owner_question','send','decision'))"));
}

console.log(`\nthought-exam: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
