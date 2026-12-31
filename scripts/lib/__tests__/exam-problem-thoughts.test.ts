// 2026-12-26 作業員W2（台帳 #1835・KB 70417c22 の (3)）: 問題集の thoughts 欄の写し（scripts/lib/exam-problem-thoughts.ts・毎晩の台本 scripts/exam-problem-fields.ts（#1887 でまとめた）・brain-exam-add の作り直し）の試験
// 実行: npx tsx scripts/lib/__tests__/exam-problem-thoughts.test.ts（LLM も DB も使わない・表の読みは偽の口）
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PROBLEM_THOUGHTS_FIELD, THOUGHT_ID_RE, THOUGHT_LINK_STATUS, THOUGHT_LINK_TABLE,
  carryThoughts, normThoughts, problemThoughtLinks, problemThoughtsOn, readThoughtLinks, thoughtLinksOf, thoughtsFillLine, withProblemThoughts, withoutThoughts,
} from "../exam-problem-thoughts";
import { problemHash as baselineHash } from "../brain-exam-baseline";
import { problemHash as writerLabelHash } from "../exam-writer-labels";
import { SPEC_KEYS, specHashOf } from "../exam-problems-store";
import { scoreThoughts, type ExamRunRow } from "../thought-score";
import { nightZeroCostSteps } from "../exam-night-jobs";
import { llmReachOf, LLM_REACH_SAFE } from "../llm-reach";
import type { SupabaseClient } from "@supabase/supabase-js";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, detail?: unknown) => { if (ok) pass++; else { fail++; console.error(`✗ ${name}${detail === undefined ? "" : ` → ${JSON.stringify(detail)}`}`); } };
const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");

console.log("欄の名と考えの id の形（W1 の採点が読む名・第2の竹内の id と同じ形）");
t("欄の名は thoughts（W1 の #1832 ② が読む・変えない）", PROBLEM_THOUGHTS_FIELD === "thoughts");
t("表は takeuchi_thought_problems・写すのは in_exam だけ", THOUGHT_LINK_TABLE === "takeuchi_thought_problems" && THOUGHT_LINK_STATUS === "in_exam");
{
  const m = src("app/lib/second-takeuchi-records.ts").match(/export const ST2_THOUGHT_ID_RE = \/(.+)\/;\n/);
  t("考えの id の形は ST2_THOUGHT_ID_RE と同じ（写した式がずれたら止まる）", !!m && m[1] === THOUGHT_ID_RE.source, m?.[1]);
}
t("止める env は off だけ（大文字・空白でも）", problemThoughtsOn({}) && problemThoughtsOn({ EXAM_PROBLEM_THOUGHTS: "on" }) && !problemThoughtsOn({ EXAM_PROBLEM_THOUGHTS: " OFF " }));

console.log("表の行 → 問題ごとの考え");
{
  const rows = [
    { thought_id: "pr:no_push", problem_id: "q10", status: "in_exam" },
    { thought_id: "ax:timing", problem_id: "q10", status: "in_exam" },
    { thought_id: "ax:timing", problem_id: "q10", status: "in_exam" }, // 重なり
    { thought_id: "or:check_before_estimate", problem_id: "q2", status: " in_exam " },
    { thought_id: "pr:no_push", problem_id: "seed:12", status: "in_exam" }, // 種は問題集の外
    { thought_id: "pr:simple", problem_id: "q3", status: "seed" },
    { thought_id: "pr:simple", problem_id: "q4", status: "retired" },
    { thought_id: "timing", problem_id: "q5", status: "in_exam" }, // 形の違う考え
    null, undefined,
  ];
  const r = thoughtLinksOf(rows);
  t("in_exam だけ・q### だけ・並びは問題の番号の順（q2 が q10 の前）", JSON.stringify([...r.links.entries()]) === JSON.stringify([["q2", ["or:check_before_estimate"]], ["q10", ["ax:timing", "pr:no_push"]]]), [...r.links.entries()]);
  t("数: 行 3・考え 3・写さない行の内訳", r.rows === 3 && r.thoughts === 3 && r.skipped.status === 2 && r.skipped.badProblem === 1 && r.skipped.badThought === 1 && r.skipped.dup === 1 && r.skipped.badRow === 2, r);
  t("悪い入力: null・undefined・空は空の束", thoughtLinksOf(null).links.size === 0 && thoughtLinksOf(undefined).rows === 0 && thoughtLinksOf([]).thoughts === 0);
  t("normThoughts: 重なり・空白・形の違う物・配列でない物", JSON.stringify(normThoughts([" pr:bb ", "pr:aa", "pr:aa", "", null, "x"])) === JSON.stringify(["pr:aa", "pr:bb"]) && normThoughts("pr:aa").length === 0 && normThoughts(undefined).length === 0);
}

console.log("問題集に写す");
const P = (id: string, extra: Record<string, unknown> = {}) => ({ id, type: "x", conv: "c", at: "2026-12-01T00:00:00Z", accept: ["返信"], builtAt: "2026-12-20T00:00:00Z", context: [{ s: "customer", t: "…" }], ...extra });
{
  const links = new Map([["q1", ["pr:no_push", "ax:timing"]], ["q3", ["or:bb"]], ["q9", ["pr:zz"]], ["q8", ["bad"]]]);
  const same = P("q3", { thoughts: ["or:bb"] });
  const stale = P("q4", { thoughts: ["pr:old"] });
  const input = [P("q1"), P("q2"), same, stale, null as unknown as ReturnType<typeof P>];
  const before = JSON.stringify(input);
  const f = withProblemThoughts(input, links);
  t("結びのある問題に並びの決まった欄", JSON.stringify((f.problems[0] as { thoughts?: unknown }).thoughts) === JSON.stringify(["ax:timing", "pr:no_push"]), f.problems[0]);
  t("結びの無い問題は欄を持たない", !(PROBLEM_THOUGHTS_FIELD in f.problems[1]));
  t("同じ欄の問題は同じ物（書き直さない）", f.problems[2] === same);
  t("結びの無くなった問題は欄を消す（古い結びを残さない）", !(PROBLEM_THOUGHTS_FIELD in f.problems[3]) && f.cleared === 1);
  t("問題でない物はそのまま", f.problems[4] === null);
  t("数: 欄のある問題 2・書き直し 1・外した 1・問題集に無い結び q9（形の違う q8 は数えない）", f.linked === 2 && f.changed === 1 && f.cleared === 1 && JSON.stringify(f.notInProblems) === JSON.stringify(["q9"]), f);
  t("入れた物を書き換えない", JSON.stringify(input) === before);
  const again = withProblemThoughts(f.problems, links);
  t("2回目は変わりなし（毎晩回しても書き直さない）", again.changed === 0 && again.cleared === 0 && again.problems.every((p, i) => p === f.problems[i]));
  t("空の結び（表が空）＝全部の欄を消す", withProblemThoughts([P("q1", { thoughts: ["pr:aa"] })], new Map()).cleared === 1);
}

console.log("表が読めない時は前の欄を持ち越す");
{
  const prev = new Map<string, Record<string, unknown>>([["q1", P("q1", { thoughts: ["pr:aa"] })], ["q2", P("q2", { thoughts: ["bad", ""] })]]);
  const kept = P("q3", { thoughts: ["or:keep"] });
  const c = carryThoughts([P("q1"), P("q2"), kept, P("q4")], prev);
  t("前に欄があった問題だけ持ち越す・形の違う欄は持ち越さない・今ある欄はそのまま", JSON.stringify((c.problems[0] as { thoughts?: unknown }).thoughts) === JSON.stringify(["pr:aa"]) && !(PROBLEM_THOUGHTS_FIELD in c.problems[1]) && c.problems[2] === kept && !(PROBLEM_THOUGHTS_FIELD in c.problems[3]) && c.carried === 1, c);
  t("悪い入力: 空の前", carryThoughts([P("q1")], new Map()).carried === 0);
}

console.log("共有の置き場には置かない・問題の中身の印に入れない");
{
  const p = P("q7"), withT = { ...p, thoughts: ["pr:no_push"] };
  t("withoutThoughts: 欄を外す・元は変えない・欄が無ければ同じ物", !(PROBLEM_THOUGHTS_FIELD in withoutThoughts(withT)) && "thoughts" in withT && withoutThoughts(p) === p);
  t("前の取り置き・揺れの記録の印（brain-exam-baseline.problemHash）は欄で変わらない", baselineHash(withT) === baselineHash(p));
  t("書き手の札の印（exam-writer-labels.problemHash）も変わらない", writerLabelHash(withT) === writerLabelHash(p));
  t("正解の hash（specHashOf）も変わらない・SPEC_KEYS に欄の名が無い", specHashOf(withT) === specHashOf(p) && !(SPEC_KEYS as readonly string[]).includes(PROBLEM_THOUGHTS_FIELD));
  t("自己点検: ほかの欄が変われば印は変わる（印が目隠しでない）", baselineHash({ ...p, accept: ["AIX:x"] }) !== baselineHash(p) && writerLabelHash({ ...p, accept: ["AIX:x"] }) !== writerLabelHash(p));
  for (const f of ["scripts/lib/brain-exam-baseline.ts", "scripts/lib/exam-writer-labels.ts"]) t(`${f} は欄の名で外す（delete rest.thoughts）`, /delete rest\.thoughts;/.test(src(f)));
}

console.log("読む側の形（W1 の scoreThoughts の links）");
{
  const ps = [P("q1", { thoughts: ["pr:aa", "pr:aa", " or:bb "] }), P("q2", { thoughts: "pr:aa" }), P("x9", { thoughts: ["pr:aa"] }), P("q3")];
  const links = problemThoughtLinks(ps);
  t("Map<問題 id, Set<考えの id>>・形の違う欄と q### でない問題は入れない", links.size === 1 && JSON.stringify([...links.get("q1")!].sort()) === JSON.stringify(["or:bb", "pr:aa"]), [...links.entries()].map(([k, v]) => [k, [...v]]));
  t("悪い入力: null・undefined・問題でない物", problemThoughtLinks(null).size === 0 && problemThoughtLinks([null, undefined, P("q5", { thoughts: [] })]).size === 0);
  const on: ExamRunRow[] = [{ problemId: "q1", rep: 1, pass: true, thoughts: ["pr:aa"] }, { problemId: "q3", rep: 1, pass: false, thoughts: ["pr:aa"] }];
  const off: ExamRunRow[] = [{ problemId: "q1", rep: 1, pass: false }, { problemId: "q3", rep: 1, pass: true }];
  const s = scoreThoughts(on, off, links).find((x) => x.id === "pr:aa");
  t("つなぎ: 問題集の欄から作った links で W1 の採点が当たりと当てすぎを数える", !!s && s.hit === 1 && s.gain === 1 && s.harm === 1, s);
}

console.log("表の読み（偽の口）");
type Call = { table?: string; cols?: string; eq?: [string, unknown]; order: string[]; range?: [number, number] };
const fakeSb = (res: { data: unknown[] | null; error: { message: string } | null } | Error, calls: Call[]) => ({
  from(table: string) {
    const c: Call = { table, order: [] }; calls.push(c);
    const q = {
      select(cols: string) { c.cols = cols; return q; },
      eq(k: string, v: unknown) { c.eq = [k, v]; return q; },
      order(k: string) { c.order.push(k); return q; },
      range(a: number, b: number) { c.range = [a, b]; return res instanceof Error ? Promise.reject(res) : Promise.resolve(res); },
    };
    return q;
  },
}) as unknown as SupabaseClient;
(async () => {
  {
    const calls: Call[] = [];
    const r = await readThoughtLinks(fakeSb({ data: [{ thought_id: "pr:aa", problem_id: "q1", status: "in_exam" }], error: null }, calls), {});
    t("1回の読み: 表・3列・status=in_exam・主キーの順・0〜999（.limit なし）", calls.length === 1 && calls[0].table === "takeuchi_thought_problems" && calls[0].cols === "thought_id, problem_id, status" && JSON.stringify(calls[0].eq) === JSON.stringify(["status", "in_exam"]) && JSON.stringify(calls[0].order) === JSON.stringify(["thought_id", "problem_id"]) && JSON.stringify(calls[0].range) === JSON.stringify([0, 999]), calls);
    t("読めた行が束になる", !!r.links && r.links.rows === 1 && r.why === "");
  }
  {
    const calls: Call[] = [];
    const r = await readThoughtLinks(fakeSb({ data: null, error: { message: "boom" } }, calls), {});
    t("読めない＝links なしと理由（呼ぶ側が前の写しを残す）", r.links === null && r.why.includes("boom"));
    const r2 = await readThoughtLinks(fakeSb(new Error("net down"), []), {});
    t("投げた＝links なしと理由（落ちない）", r2.links === null && r2.why.includes("net down"));
    const calls3: Call[] = [];
    const r3 = await readThoughtLinks(fakeSb({ data: [], error: null }, calls3), { EXAM_PROBLEM_THOUGHTS: "off" });
    t("止めた＝表を読まない", r3.links === null && r3.why.includes("off") && calls3.length === 0);
  }

  console.log("画面と晩の記録の1行");
  {
    const tl = thoughtLinksOf([{ thought_id: "pr:aa", problem_id: "q1", status: "in_exam" }, { thought_id: "pr:bb", problem_id: "q9", status: "seed" }]);
    const f = withProblemThoughts([P("q1")], tl.links);
    const line = thoughtsFillLine(tl, f, 1, true);
    t("数と番号だけ（表の結び・欄のある問題・書いた）", line.startsWith("考えの欄（#1835）: 表の結び 1本（考え 1・問題 1）→ 問題集 1問のうち 欄のある問題 1（書き直し 1・外した 0）") && line.includes("状態の違う行 1") && line.endsWith("書いた"), line);
    t("下見で変わる物がある＝書いていない（下見）", thoughtsFillLine(tl, f, 1, false).endsWith("書いていない（下見）"));
    t("問題集に無い結びは番号を5つまで", thoughtsFillLine(tl, { linked: 0, changed: 0, cleared: 0, notInProblems: ["q1", "q2", "q3", "q4", "q5", "q6"] }, 0, false).includes("問題集に無い結び 6問（q1,q2,q3,q4,q5…）"));
  }

  console.log("晩の費用0の仕事と作り直しのつなぎ（形）");
  {
    const xs = nightZeroCostSteps("x.json", { env: {} });
    // 2026-12-26 W2（#1887）: 考えの欄だけの台本は spec の欄の写しと1本にまとめた（scripts/exam-problem-fields.ts・台本の形の試験は problem-field-reach.test.ts）
    const i = xs.findIndex((s) => s.args[0] === "scripts/exam-problem-fields.ts"), w = xs.findIndex((s) => s.args[0] === "scripts/exam-writer-labels.ts");
    t("毎晩1本・旗なし（書くのは変わった時だけ）・5分以下・書き手の札より前・考えだけの古い台本は無い", i >= 0 && xs.filter((s) => s.args[0] === "scripts/exam-problem-fields.ts").length === 1 && xs[i].args.length === 1 && xs[i].timeoutMin > 0 && xs[i].timeoutMin <= 5 && w > i
      && !xs.some((s) => s.args[0] === "scripts/exam-problem-thoughts.ts") && !existsSync(join(ROOT, "scripts/exam-problem-thoughts.ts")), { i, w });
    const read = (p: string) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } };
    const has = (p: string) => existsSync(join(ROOT, p));
    const r = llmReachOf("scripts/exam-problem-fields.ts", read, has, LLM_REACH_SAFE);
    t("LLM 0（入口から import をたどって LLM の呼び出しの印に届かない）", r.files >= 3 && r.hits.length === 0, r);
    t("自己点検: 同じたどり方で LLM の口を持つ台本には印が出る", llmReachOf("scripts/root-cause-diff.ts", read, has).hits.length > 0);
    const cli = src("scripts/exam-problem-fields.ts"), lib = src("scripts/lib/exam-problem-thoughts.ts");
    t("DB に書かない（台本と部品に insert・upsert・update・delete・rpc が無い）", ![cli, lib].some((s) => /\.(insert|upsert|update|delete|rpc)\s*\(/.test(s)));
    t("台本: 表が読めた時だけ考えの欄を写す・読めない時は 1 で終わる（考えの欄は前のまま）", /if \(linkMap\) \{\n\s+const t = withProblemThoughts\(final, linkMap\);/.test(cli) && /if \(!thOff && !th\.links\) \{[^\n]*process\.exitCode = 1; \}/.test(cli));
    const add = src("scripts/brain-exam-add.ts");
    const reb = add.slice(add.indexOf("async function rebuild("), add.indexOf("async function exactCustomerAt("));
    t("作り直し: 表を読んでから problems.json を書く・読めない時は前の欄を持ち越す", reb.indexOf("readThoughtLinks(sb)") > 0 && reb.indexOf("readThoughtLinks(sb)") < reb.indexOf("writeFileSync(PROBLEMS_FILE") && reb.includes("withProblemThoughts(out, th.links.links)") && reb.includes("carryThoughts(out, prev"));
    t("共有の置き場に置く時は欄を外す", /publishProblems\(ps\.map\(\(p\) => withoutThoughts\(/.test(add));
  }

  console.log(`\n${pass} pass / ${fail} fail`);
  if (fail) process.exit(1);
})();
