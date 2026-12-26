// scripts/lib/__tests__/thought-score.test.ts — 第2の竹内の考えを試験の off/on の効き目で採点する（台帳 #1832 ②・2026-12-26 作業員W1）
// 実行: npx tsx scripts/lib/__tests__/thought-score.test.ts（リポジトリの根から）・値は全部作り物（問題の id・考えの id も）
import assert from "node:assert/strict";
import { THOUGHT_SURE_MIN_N, THOUGHT_SURE_MIN_RATE, scoreThoughts, thoughtScoreColumns, thoughtSure, type ExamRunRow } from "../thought-score";

let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };
const links = new Map<string, Set<string>>([["q001", new Set(["pr:a"])], ["q002", new Set(["pr:a", "or:b"])], ["q003", new Set(["or:b"])]]);

// ① 分かれ道: 行のある問題（on の合否）／行の無い問題（off と on）
{
  const on: ExamRunRow[] = [
    { problemId: "q001", rep: 1, pass: true, thoughts: ["pr:a"] }, // 当たり（off 不合格＝直った）
    { problemId: "q002", rep: 1, pass: false, thoughts: ["pr:a", "or:b"] }, // 両方 外れ
    { problemId: "q009", rep: 1, pass: false, thoughts: ["pr:a"] }, // 行が無い: off 合格・on 不合格＝当てすぎ
    { problemId: "q010", rep: 1, pass: true, thoughts: ["pr:a"] }, // 行が無い: 害なし
    { problemId: "q011", rep: 1, pass: false, thoughts: ["or:b"] }, // 行が無い: off も不合格＝害なし
    { problemId: "q012", rep: 1, pass: false, thoughts: ["or:b"] }, // 行が無い: off が無い＝決めない
    { problemId: "q003", rep: 1, pass: true, thoughts: [] }, // 渡っていない回は数えない
  ];
  const off: ExamRunRow[] = [
    { problemId: "q001", rep: 1, pass: false }, { problemId: "q002", rep: 1, pass: true }, { problemId: "q009", rep: 1, pass: true },
    { problemId: "q010", rep: 1, pass: true }, { problemId: "q011", rep: 1, pass: false }, { problemId: "q003", rep: 1, pass: false },
  ];
  const sc = scoreThoughts(on, off, links);
  const a = sc.find((x) => x.id === "pr:a")!, b = sc.find((x) => x.id === "or:b")!;
  ok(sc.length === 2 && sc[0].id === "or:b" && sc[1].id === "pr:a", "渡った考えだけ・id の順");
  ok(a.shown === 4 && a.hit === 1 && a.miss === 1 && a.harm === 1 && a.neutral === 1 && a.gain === 1 && a.noOff === 0, `pr:a: 渡った4・当たり1（直った1）・外れ1・当てすぎ1・害なし1（${JSON.stringify(a)}）`);
  ok(b.shown === 3 && b.hit === 0 && b.miss === 1 && b.harm === 0 && b.neutral === 1 && b.noOff === 1, `or:b: 渡った3・外れ1・害なし1・off 無し1（${JSON.stringify(b)}）`);
  ok(a.shown === a.hit + a.miss + a.harm + a.neutral + a.noOff && b.shown === b.hit + b.miss + b.harm + b.neutral + b.noOff, "渡った回は分かれ道のどれか1つ");
  ok(!sc.some((x) => x.shown === 0), "渡っていない回（考えが空）は数えない");
}

// ② 回（rep）で組む・同じ問題×回を二重に数えない・同じ回の off が無ければその問題の off の1つ目
{
  const on: ExamRunRow[] = [{ problemId: "q020", rep: 2, pass: false, thoughts: ["pr:z"] }, { problemId: "q020", rep: 2, pass: false, thoughts: ["pr:z"] }, { problemId: "q021", rep: 3, pass: false, thoughts: ["pr:z"] }];
  const off: ExamRunRow[] = [{ problemId: "q020", rep: 1, pass: false }, { problemId: "q020", rep: 2, pass: true }, { problemId: "q021", rep: 1, pass: true }];
  const z = scoreThoughts(on, off, new Map())[0];
  ok(z.shown === 2 && z.harm === 2, `同じ回の off（rep 2 は合格）と組む・二重に数えない・回が合わない時はその問題の off の1つ目（${JSON.stringify(z)}）`);
}

// ③ 確かの線（5回以上・70%以上・当てすぎ 0）
ok(THOUGHT_SURE_MIN_N === 5 && THOUGHT_SURE_MIN_RATE === 0.7, "線は 5回・70%（ai_reply_knowledge の仮説の線と同じ）");
ok(thoughtSure({ hit: 4, miss: 1, harm: 0 }) && thoughtSure({ hit: 7, miss: 3, harm: 0 }), "5回で4当たり（80%）・10回で7当たり（70%）は確か");
ok(!thoughtSure({ hit: 4, miss: 0, harm: 0 }), "4回では決めない（数が足りない）");
ok(!thoughtSure({ hit: 6, miss: 3, harm: 0 }), "9回で6当たり（67%）は確かでない");
ok(!thoughtSure({ hit: 10, miss: 0, harm: 1 }), "当てすぎが1つでもあれば確かでない");

// ④ 列へ書く値（今ある列だけ・outside_n＝当てすぎ）
{
  const cols = thoughtScoreColumns([{ id: "pr:a", shown: 6, hit: 5, miss: 0, harm: 0, neutral: 1, gain: 2, noOff: 0 }, { id: "or:b", shown: 0, hit: 0, miss: 0, harm: 0, neutral: 0, gain: 0, noOff: 0 }, { id: "or:c", shown: 3, hit: 1, miss: 1, harm: 1, neutral: 0, gain: 0, noOff: 0 }]);
  ok(cols.length === 2 && cols[0].id === "pr:a" && cols[0].hit_n === 5 && cols[0].miss_n === 0 && cols[0].outside_n === 0 && cols[0].sure, "当たり5・外れ0・当てすぎ0＝確か");
  ok(cols[1].id === "or:c" && cols[1].outside_n === 1 && !cols[1].sure, "当てすぎは outside_n に・確かでない");
  ok(Object.keys(cols[0]).sort().join(",") === "hit_n,id,miss_n,outside_n,sure", "書く値は今ある列（hit_n・miss_n・outside_n）と確かの印だけ");
}

// ⑤ 悪い入力
{
  const bad = [null, { problemId: "", rep: 1, pass: true, thoughts: ["pr:a"] }, { problemId: "q001", rep: 1, pass: true, thoughts: [null, "", " pr:a ", "pr:a"] }] as unknown as ExamRunRow[];
  const sc = scoreThoughts(bad, [null as unknown as ExamRunRow], links);
  ok(sc.length === 1 && sc[0].id === "pr:a" && sc[0].shown === 1 && sc[0].hit === 1, "空の行・id の無い問題・空の考えは数えない・同じ考えは1回（前後の空白は外す）");
  ok(scoreThoughts([], [], links).length === 0, "回が無ければ何も返さない");
}
console.log(`thought-score: ${n} ok`);
