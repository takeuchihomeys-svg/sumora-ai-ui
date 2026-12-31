// 2026-12-27 作業員W2（台帳 #1624）: scripts/lib/thought-exam.ts（渡す計画・採点の控え・予想の行）と scripts/thought-exam.ts の形の試験
// 実行: npx tsx scripts/lib/__tests__/thought-exam.test.ts（LLM も DB も使わない・文は作った文）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  examPredictionRows, examRunRowsOf, harmCheckOf, injectFileOf, keepHumanVerdicts, legRecordOf, legsCheckOf, manifestOf, offProblemsOf, planThoughtRuns, scorePairOf, sureListOf, thoughtColumnsToWrite, thoughtExamAddLine, thoughtInjectText,
  totalScoresOf, withPairScores, THOUGHT_EXAM_HARM_VERDICT_BY, THOUGHT_EXAM_PREDICTED_BY_PREFIX, THOUGHT_EXAM_RUN_ENV, THOUGHT_EXAM_SNAP_DAY_RE, type ExamLine, type ExamProblemLite, type ThoughtPlan, type ThoughtRow,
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
  // off の回（渡さない）は考えに依らない＝全部の回の問題の和で1本（係の前（main）は off にならない・2026-12-27 統括役へ訂正）
  const offIds = offProblemsOf(p);
  const all = new Set(p.runs.flatMap((r) => r.pairs.map((x) => x.problem)));
  t("off の問題＝全部の回の問題の和（重ねない・問題の順）", offIds.length === all.size && offIds.every((q) => all.has(q)) && offIds.join(",") === [...offIds].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))).join(","), offIds);
  const two = offProblemsOf({ runs: [
    { n: 1, pairs: [{ problem: "q010", thought: "ax:estimate_first", side: "harm" }, { problem: "q002", thought: "ax:estimate_first", side: "linked" }] },
    { n: 2, pairs: [{ problem: "q002", thought: "pr:viewing_invite", side: "linked" }] },
  ] });
  t("2つの回に入る問題も off では1つ・問題の番号の順（q2 が q10 より先）", two.join(",") === "q002,q010", two);
  t("悪い入力: 回が無ければ off も空", offProblemsOf(p5).length === 0);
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
  // 当てすぎ（統括役 12/27 ③「崩した＝害あり、変わらない・同じ数＝害なし」・当たりに混ぜない）: 回を組にせず数で比べる
  const hs = (onP: boolean[], offP: boolean[]) => scorePairOf(onP.map((x, i) => L("q004", i + 1, x)), offP.map((x, i) => L("q004", i + 1, x)), { give: { q004: "ax:estimate_first" }, links: { q001: ["ax:estimate_first"] } }).scores[0];
  const same = hs([false, true, true], [true, false, true]);
  t("同じ数なら害なし（回を組にすると 1回目で当てすぎに見える組）", same.harm === 0 && same.neutral === 1 && same.hit === 0 && same.miss === 0, same);
  const broke = hs([false, false, true], [true, true, true]);
  t("on の合格が off より少ない＝崩した＝当てすぎ（問題ごとに1つ・回の数ではない）・当たりに混ぜない", broke.harm === 1 && broke.neutral === 0 && broke.hit === 0 && broke.miss === 0, broke);
  const up = hs([true, true, true], [false, false, true]);
  t("on の方が多い＝害なし（当たりには数えない）", up.harm === 0 && up.neutral === 1 && up.hit === 0 && up.gain === 0, up);
  const noOff = scorePairOf([L("q004", 1, false)], [L("q001", 1, true)], { give: { q004: "ax:estimate_first" }, links: {} }).scores[0];
  t("off にその問題が無い＝決めない（当てすぎにも害なしにもしない）", noOff.noOff === 1 && noOff.harm === 0 && noOff.neutral === 0, noOff);
  t("harmCheckOf: 割合で比べる（回の数が違っても）・同じ割合は崩していない・無い時は決めない",
    harmCheckOf(1, 2, 2, 3).broke === true && harmCheckOf(2, 3, 1, 2).broke === false && harmCheckOf(1, 2, 2, 4).broke === false && harmCheckOf(0, 0, 1, 1).broke === null && harmCheckOf(1, 1, 0, 0).broke === null);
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
    ["q010", { id: "q010", at: "2026-11-10T03:00:00Z", conv: "c10", accept: ["返信"] }],
    ["q011", { id: "q011", at: "2026-11-11T03:00:00Z", conv: "c11", accept: ["返信"] }],
    ["q012", { id: "q012", at: "2026-11-12T03:00:00Z", conv: "c12", accept: ["返信"] }],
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
  const man = {
    give: { q001: "ax:estimate_first", q002: "ax:gone_one", q006: "pr:viewing_invite" }, side: { q001: "linked", q002: "linked", q006: "linked" } as Record<string, "linked" | "harm">,
    links: { q001: ["ax:estimate_first"], q006: ["pr:viewing_invite"] }, versions: { "ax:estimate_first": 2 },
  };
  const r = examPredictionRows({ label: "thx-r1", side: "on", lines, problems: P, manifest: man, thoughts, names: ["山田"], problemsVersion: "abc123", nowIso: "2026-12-27T02:00:00.000Z", offLines: [] });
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
  // 当てすぎを見る問題（統括役 12/27 ③）: off と道の合った数で比べ、崩した時だけ はみ出し・崩していない／off なしは当たり外れを付けない（当たりに混ぜない）
  const manH = {
    give: { q001: "ax:estimate_first", q010: "ax:estimate_first", q011: "pr:viewing_invite", q012: "pr:viewing_invite" },
    side: { q001: "linked", q010: "harm", q011: "harm", q012: "harm" } as Record<string, "linked" | "harm">,
    links: { q001: ["ax:estimate_first"] }, versions: { "ax:estimate_first": 2, "pr:viewing_invite": 1 },
  };
  const onH: ExamLine[] = [L("q001", 1, true), L("q010", 1, false), L("q010", 2, false), L("q010", 3, true), L("q011", 1, true), L("q011", 2, false), L("q012", 1, false)];
  const offH: ExamLine[] = [L("q001", 1, false), L("q010", 1, true), L("q010", 2, true), L("q010", 3, true), L("q011", 1, false), L("q011", 2, true), { id: "q012", rep: 1, error: "失敗" }];
  const h = examPredictionRows({ label: "thx-r2", side: "on", lines: onH, problems: P, manifest: manH, thoughts, names: [], problemsVersion: "abc123", nowIso: "2026-12-27T02:00:00.000Z", offLines: offH });
  const hb = (q: string) => h.rows.find((x) => (x.elements as { problem?: string } | null)?.problem === q)!;
  t("崩した（off 3/3→on 1/3）＝はみ出し・rule:exam_harm・その考えの種類と id", hb("q010").verdict === "はみ出し" && hb("q010").verdict_by === THOUGHT_EXAM_HARM_VERDICT_BY && hb("q010").miss_layer === "axis" && hb("q010").miss_thought_id === "ax:estimate_first" && (hb("q010").note ?? "").includes("害あり"), hb("q010"));
  t("同じ数（off 1/2・on 1/2）＝害なし＝当たり外れを付けない（verdict・verdict_by・resolved_at が空）", hb("q011").verdict === null && hb("q011").verdict_by === null && hb("q011").resolved_at === null && hb("q011").verdict_at === null && (hb("q011").note ?? "").includes("害なし"), hb("q011"));
  t("off がその問題で失敗だけ＝決めない（当たり外れを付けない・off なし）", hb("q012").verdict === null && (hb("q012").note ?? "").includes("off なし"), hb("q012"));
  t("結んだ問題は今まで通り 当たり／外れ（off と比べない）", hb("q001").verdict === "当たり" && hb("q001").verdict_by === "rule:exam_path" && (hb("q001").elements as { harm_check?: unknown }).harm_check === null);
  t("当てすぎの数は別に出す（崩した 1・害なし 1・off なし 1）", h.harm.broke === 1 && h.harm.fine === 1 && h.harm.noOff === 1, h.harm);
  t("当てすぎの行は害の数を elements に持つ", JSON.stringify((hb("q010").elements as { harm_check?: unknown }).harm_check) === JSON.stringify({ off_ok: 3, off_n: 3, on_ok: 1, on_n: 3, broke: true }));
  t("当てすぎの行も同じ列（束の upsert）", new Set(h.rows.map((y) => JSON.stringify(Object.keys(y).sort()))).size === 1);
  const hOff = examPredictionRows({ label: "thx-off", side: "off", lines: offH, problems: P, manifest: manH, thoughts, names: [], problemsVersion: "abc123", nowIso: "2026-12-27T02:00:00.000Z" });
  t("off の回は当てすぎを見ない（全部 当たり／外れ・害の数 0）", hOff.rows.every((y) => y.verdict === "当たり" || y.verdict === "外れ") && hOff.harm.broke + hOff.harm.fine + hOff.harm.noOff === 0);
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
  // 2026-12-27 01時台（統括役へ訂正）: 係の前（main）は off にならない＝積む口は runner=cmd の off と on・どちらも --baseline なし・同じ写しの問題
  //   12時台（統括役 #1624）: 積む行は thoughtExamAddLine（純関数・下の「脚を2つの作業ツリーで流す」で行の中身を見る）。台本は off を今の作業ツリー・on を --on-cwd で呼ぶ
  t("積む口は thoughtExamAddLine だけ・台本に別の積む行の組み立てが無い・係の前の比べ（--switch）に頼らない", s.includes("thoughtExamAddLine({ label, ids, envs, cwd: at, problemsFile: snapF, reps: p.reps, capUsd: capOf(ids.length), snapDay })") && !s.includes("exam-conductor.ts --add") && !/--baseline=/.test(s) && !s.includes("--switch=BRAIN_EXAM_INJECT_FILE"));
  t("off は全部の回の問題の和で1本（今の作業ツリー）・on は回ごと（--on-cwd・考えの文は on だけ）", s.includes("addLine(offLabel, offIds, [], cwd)") && /\[`BRAIN_EXAM_INJECT_FILE=\$\{injF\.replace\(\/\\\\\/g, "\/"\)\}`\], onCwd\)/.test(s) && THOUGHT_EXAM_RUN_ENV.includes("EXAM_BRAIN_PROVIDER=openai") && !THOUGHT_EXAM_RUN_ENV.some((x) => x.startsWith("BRAIN_EXAM_INJECT_FILE")));
  t("on と off と予想の行は同じ問題の写しを読む（--problems=<計画の置き場の problems.json>）", s.includes('const snapF = join(dir, "problems.json")') && (s.match(/--problems=\$\{q\(snapF\)\}/g) ?? []).length >= 2);
  t("門の外の問題は計画に入れない（brain-exam が回す前に外す物と同じ）", s.includes("readGateExcluded(process.cwd())") && s.includes("!gate.has(id)"));
  t("悪い入力: on の予想の行は off の回の名が無ければ止める・on と off が同じ回も止める", s.includes("--side=on は --off=<渡さない回の名> が要る") && s.includes('if (side === "on" && offLabel === label) fail('));
  const rec = src("app/lib/second-takeuchi-records.ts");
  t("St2Prediction の target_kind を send まで広げた（owner_question は今まで通り）", /target_kind: "owner_question" \| "send";/.test(rec) && rec.includes('target_kind: "owner_question", target_ref: `oq:${q.id}`'));
  const ddl = src("app/api/migrate-schema/route.ts");
  t("DB の CHECK は send を既に持つ（DDL なし）", ddl.includes("target_kind TEXT NOT NULL CHECK (target_kind IN ('owner_question','send','decision'))"));
}

// 2026-12-27 12時台 統括役（#1624）「off の脚と on の脚は、同じ sha の写しで流してください」「EXAM_DB_SNAPSHOT_DAY は、両方の脚とも 2026-12-27 に揃えて」
//   「両方の脚で、流した時の HEAD を記録に残してください」「止めるのは、採点と予想の行の --write の側だけ」
console.log("脚を2つの作業ツリーで流す（積む行の cwd と写しの日・脚の照らし）");
{
  const PF = "C:\\cache\\thought-exam\\thx1227-2210\\problems.json";
  const INJ1 = "BRAIN_EXAM_INJECT_FILE=C:/cache/thought-exam/thx1227-2210/run-1.inject.json";
  const offL = thoughtExamAddLine({ label: "thx1227-2210-off", ids: ["q001", "q002", "q003"], envs: [], cwd: "C:\\wt\\exam-night", problemsFile: PF, reps: 3, capUsd: "0.9", snapDay: "2026-12-27" });
  const onL = thoughtExamAddLine({ label: "thx1227-2210-r1", ids: ["q001", "q003"], envs: [INJ1], cwd: "C:\\wt\\exam-pin-1624", problemsFile: PF, reps: 3, capUsd: "0.6", snapDay: "2026-12-27" });
  const envOf = (l: string) => (l.match(/ --env="([^"]*)"/)?.[1] ?? "").split(",").filter(Boolean);
  const cwdOf = (l: string) => l.match(/ --cwd="([^"]*)"/)?.[1] ?? null;
  const cmdOf = (l: string) => l.match(/ --cmd="(.*)"$/)?.[1] ?? "";
  t("off の行は off の作業ツリー・on の行は on の作業ツリー（\\ は / に）", cwdOf(offL) === "C:/wt/exam-night" && cwdOf(onL) === "C:/wt/exam-pin-1624", { off: cwdOf(offL), on: cwdOf(onL) });
  const days = (l: string) => envOf(l).filter((x) => x.startsWith("EXAM_DB_SNAPSHOT_DAY="));
  t("写しの日は両方の脚に1つずつ・同じ日", days(offL).length === 1 && days(onL).length === 1 && days(offL)[0] === "EXAM_DB_SNAPSHOT_DAY=2026-12-27" && days(onL)[0] === days(offL)[0], { off: days(offL), on: days(onL) });
  t("脚の違いは渡す文だけ（on の env から BRAIN_EXAM_INJECT_FILE を除くと off の env と同じ並び）", JSON.stringify(envOf(onL).filter((x) => !x.startsWith("BRAIN_EXAM_INJECT_FILE="))) === JSON.stringify(envOf(offL)) && envOf(onL).filter((x) => x.startsWith("BRAIN_EXAM_INJECT_FILE=")).length === 1 && !envOf(offL).some((x) => x.startsWith("BRAIN_EXAM_INJECT_FILE=")), { off: envOf(offL), on: envOf(onL) });
  t("どちらの脚も OpenAI の送り先と余りの網なし（THOUGHT_EXAM_RUN_ENV）", THOUGHT_EXAM_RUN_ENV.every((x) => envOf(offL).includes(x) && envOf(onL).includes(x)));
  t("どちらの脚も runner=cmd・夜だけ・--baseline なし", [offL, onL].every((l) => l.includes(" --runner=cmd ") && l.includes(" --night ") && !l.includes("--baseline")));
  t("--cmd の中は同じ回の名・同じ問題の写し・その回の問題だけ・回数", cmdOf(offL) === `scripts/brain-exam.ts --label=thx1227-2210-off --problems=\\"C:/cache/thought-exam/thx1227-2210/problems.json\\" --only=q001,q002,q003 --stage=brain --repeat=3 --no-judge --conv=auto` && cmdOf(onL).includes("--label=thx1227-2210-r1 ") && cmdOf(onL).includes(" --only=q001,q003 ") && offL.includes(" --label=thx1227-2210-off "), cmdOf(offL));
  const same = thoughtExamAddLine({ label: "thx-off", ids: ["q001"], envs: [], cwd: "C:/wt/exam-night", problemsFile: PF, reps: 1, capUsd: "0.5" });
  t("写しの日を渡さない時は env に入れない（同じ晩・同じ作業ツリーの時は今まで通り）", !envOf(same).some((x) => x.startsWith("EXAM_DB_SNAPSHOT_DAY=")) && envOf(same).join(",") === THOUGHT_EXAM_RUN_ENV.join(","));
  const throws = (f: () => unknown) => { try { f(); return false; } catch { return true; } };
  const base = { label: "x", ids: ["q001"], envs: [] as string[], cwd: "C:/wt", problemsFile: PF, reps: 3, capUsd: "0.5" };
  t("悪い入力: 写しの日の形が違う（月・日・区切り・空）・cwd が空・問題の無い回は積む行を作らない",
    throws(() => thoughtExamAddLine({ ...base, snapDay: "2026-13-01" })) && throws(() => thoughtExamAddLine({ ...base, snapDay: "2026-12-32" })) && throws(() => thoughtExamAddLine({ ...base, snapDay: "2026/12/27" })) &&
    throws(() => thoughtExamAddLine({ ...base, snapDay: "" })) && throws(() => thoughtExamAddLine({ ...base, cwd: "  " })) && throws(() => thoughtExamAddLine({ ...base, ids: [] })) && !throws(() => thoughtExamAddLine({ ...base, snapDay: null })));
  t("写しの日の形の自己点検", THOUGHT_EXAM_SNAP_DAY_RE.test("2026-12-27") && !THOUGHT_EXAM_SNAP_DAY_RE.test("2026-12-27T22") && !THOUGHT_EXAM_SNAP_DAY_RE.test("26-12-27"));

  // 脚の記録（brain-exam の meta.json の head・startedAt・inject と matmiss.json の day）と照らし
  const meta = (head: unknown, inject: unknown = null) => ({ startedAt: "2026-12-27T13:05:00.000Z", head, inject, envFp: { hash: "" } });
  const mm = (day: unknown) => ({ at: "2026-12-27T15:00:00.000Z", day, skip: 0 });
  const MAN = { plan: "thx1227-2210", run: 1 };
  const offR = legRecordOf(meta("e05e51799"), mm("2026-12-27"));
  const onR = legRecordOf(meta("E05E517990abc", "C:\\cache\\thought-exam\\thx1227-2210\\run-1.inject.json"), mm("2026-12-27"));
  t("記録を読む（HEAD は小文字に・inject と写しの日と流し始め）", offR.head === "e05e51799" && onR.head === "e05e517990abc" && offR.inject === null && onR.inject !== null && offR.snapDay === "2026-12-27" && offR.startedAt === "2026-12-27T13:05:00.000Z", { offR, onR });
  const ok = legsCheckOf(onR, offR, MAN);
  t("同じ版（短い sha の長さ違いは頭で比べる）・同じ写しの日・off に考えなし・on に控えの回の文＝通す", ok.ok && ok.problems.length === 0 && ok.line.includes("同じ版・同じ写しの日"), ok);
  t("照らしの1行に両方の脚の HEAD と写しの日と流し始めを出す（流した時の HEAD を残す）", ok.line.includes("on HEAD e05e51799") && ok.line.includes("off HEAD e05e51799") && (ok.line.match(/写しの日 2026-12-27/g) ?? []).length === 2 && ok.line.includes("流し始め 2026-12-27T13:05:00.000Z"), ok.line);
  const bad = (on: Parameters<typeof legsCheckOf>[0], off: Parameters<typeof legsCheckOf>[1], m: Parameters<typeof legsCheckOf>[2], want: string) => { const c = legsCheckOf(on, off, m); return !c.ok && c.problems.some((x) => x.includes(want)) && c.line.includes("合わない"); };
  t("脚の間に版が進んだ（W1 の epf の型）を止める", bad(legRecordOf(meta("1a2b49994", onR.inject), mm("2026-12-27")), offR, MAN, "脚の間に版が違う（on 1a2b49994・off e05e51799）"));
  t("写しの日が違うのを止める", bad(legRecordOf(meta("e05e51799", onR.inject), mm("2026-12-28")), offR, MAN, "脚の間に写しの日が違う（on 2026-12-28・off 2026-12-27）"));
  t("off に考えが渡った・on に渡っていないを止める", bad(onR, legRecordOf(meta("e05e51799", "C:/x/run-1.inject.json"), mm("2026-12-27")), MAN, "off の脚に考えが渡っている") && bad(legRecordOf(meta("e05e51799"), mm("2026-12-27")), offR, MAN, "on の脚に考えが渡っていない"));
  t("on の渡す文が別の回・別の計画（run-11 も run-1 と取り違えない）を止める",
    bad(legRecordOf(meta("e05e51799", "C:/cache/thought-exam/thx1227-2210/run-2.inject.json"), mm("2026-12-27")), offR, MAN, "控えの回（thx1227-2210 の回1）の物でない") &&
    bad(legRecordOf(meta("e05e51799", "C:/cache/thought-exam/thx1227-2210/run-11.inject.json"), mm("2026-12-27")), offR, MAN, "控えの回") &&
    bad(legRecordOf(meta("e05e51799", "C:/cache/thought-exam/thx1226-0100/run-1.inject.json"), mm("2026-12-27")), offR, MAN, "控えの回"));
  t("記録が無い（meta.json・matmiss.json が無い）を止める", bad(legRecordOf(null, mm("2026-12-27")), offR, MAN, "on の脚の流した時の HEAD の記録が無い") && bad(onR, legRecordOf(meta("e05e51799"), null), MAN, "off の脚の写しの日の記録が無い") && bad(onR, legRecordOf(null, null), MAN, "off の脚の流した時の HEAD の記録が無い"));
  const odd = legRecordOf(meta("zzzz51799"), mm("2026-12-32"));
  t("悪い入力: 形の違う HEAD（16進でない・短い）・日・配列・文字でない値は記録なし", odd.head === null && odd.snapDay === null && legRecordOf(meta("abc"), mm(20261227)).head === null && legRecordOf(meta("abc"), mm(20261227)).snapDay === null && legRecordOf([1, 2], ["x"]).head === null && legRecordOf(meta(51799), mm(null)).head === null && legRecordOf(meta(""), mm(" ")).snapDay === null, odd);
  const offOnly = legsCheckOf(null, offR, null);
  t("off の脚だけ（予想の行 off）: 記録があり考えが渡っていなければ通す・渡っていれば止める", offOnly.ok && offOnly.line.includes("off の脚の記録あり") && !offOnly.line.includes("on HEAD") && !legsCheckOf(null, legRecordOf(meta("e05e51799", "C:/x/run-1.inject.json"), mm("2026-12-27")), null).ok);
  t("控えが無い時は回の取り違えを見ない（版と写しの日と渡りだけ）", legsCheckOf(legRecordOf(meta("e05e51799", "C:/elsewhere/run-9.inject.json"), mm("2026-12-27")), offR, null).ok);

  // 台本の形: off の結果は --off-results から・照らしは書く前・止めるのは --write の時だけ・脚を分ける時は写しの日が要る（DB を読む前に止める）
  const s = src("scripts/thought-exam.ts");
  t("採点: on は RESULTS・off は OFF_RESULTS から読む・照らしは同じ置き場で", s.includes("readJsonl(join(RESULTS, `${on}.jsonl`)), b = readJsonl(join(OFF_RESULTS, `${off}.jsonl`))") && s.includes("legsGate({ dir: RESULTS, label: on }, { dir: OFF_RESULTS, label: off }, man)") && s.includes('const OFF_RESULTS = arg("off-results", RESULTS)'));
  t("予想の行: on は off の脚と照らす・off は off の脚だけ（自分の置き場）", s.includes("readJsonl(join(OFF_RESULTS, `${offLabel}.jsonl`))") && s.includes('if (side === "on") legsGate({ dir: RESULTS, label }, { dir: OFF_RESULTS, label: offLabel }, man);') && s.includes("else legsGate(null, { dir: RESULTS, label }, null);"));
  const iG1 = s.indexOf("legsGate({ dir: RESULTS, label: on }"), iW1 = s.indexOf("if (!WRITE) { console.log(\"\\n（書かない: --write で takeuchi_thoughts"), iU1 = s.indexOf('.from("takeuchi_thoughts").update(');
  const iG2 = s.indexOf('if (side === "on") legsGate('), iW2 = s.indexOf("if (!WRITE) { console.log(\"\\n（書かない: --write で takeuchi_predictions"), iU2 = s.indexOf('.from("takeuchi_predictions").upsert(');
  t("照らしは書き込みの前（採点・予想の行とも）", iG1 > 0 && iW1 > iG1 && iU1 > iW1 && iG2 > 0 && iW2 > iG2 && iU2 > iW2, { iG1, iW1, iU1, iG2, iW2, iU2 });
  t("照らしが合わない時に止めるのは --write の時だけ（dry は数えて出す・越えるのは --allow-legs-diff）", /if \(!c\.ok && WRITE && !has\("allow-legs-diff"\)\) fail\(/.test(s) && (s.match(/legsGate\(/g) ?? []).length === 4);
  const iSplit = s.indexOf("if (split && !snapDay) fail("), iDb = s.indexOf("await readThoughtLinks(sb)");
  t("--on-cwd で脚を分ける時は --snap-day が要る・形も見る（DB を読む前に止める）", iSplit > 0 && iDb > iSplit && s.indexOf("if (snapDay && !THOUGHT_EXAM_SNAP_DAY_RE.test(snapDay)) fail(") > 0 && s.indexOf("if (snapDay && !THOUGHT_EXAM_SNAP_DAY_RE.test(snapDay)) fail(") < iDb);
  t("脚を分けた時の採点と予想の行に --off-results（off の作業ツリーの results）を付ける", s.includes('const offRes = split ? ` --off-results=${q(join(cwd, "scripts", "brain-exam", "results"))}` : ""') && (s.match(/\$\{offRes\}/g) ?? []).length === 2);
  // 連携: 照らしが読む記録は brain-exam が流し始めに書く物（brain-exam の書き方が変わったらここで気づく）。書けない時も試験は止めない（統括役 12/27 12時台）
  const be = src("scripts/brain-exam.ts");
  t("brain-exam は流した時の HEAD を読み（読めなくても続ける・警告1行）meta.json に head・startedAt・inject を書く（書けなくても続ける・警告1行）",
    be.includes('let head = ""; try { head = execSync("git rev-parse --short HEAD").toString().trim(); } catch { /* */ }') && be.includes('if (!head) console.warn("⚠ 流した時の HEAD を読めない（git）') &&
    be.includes("try { writeFileSync(`${RESULTS_DIR}/${LABEL}.meta.json`") && be.includes("startedAt: new Date().toISOString(), head,") && be.includes("inject: process.env.BRAIN_EXAM_INJECT_FILE ?? null") &&
    /\}, null, 1\)\); \} catch \(e\) \{ console\.warn\(`⚠ \$\{LABEL\}\.meta\.json を書けない/.test(be));
  t("brain-exam は matmiss.json に読んだ写しの日（EXAM_DB_SNAPSHOT_DAY か その晩）を書く", be.includes('matmiss.json`, JSON.stringify({ at: new Date().toISOString(), day: (process.env.EXAM_DB_SNAPSHOT_DAY ?? "").trim() || snapshotDay(Date.now()),'));
}

console.log(`\nthought-exam: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
