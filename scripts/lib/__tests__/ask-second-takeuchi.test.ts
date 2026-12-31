// scripts/lib/ask-second-takeuchi.ts の試験（LLM も DB も使わない）
// 実行: npx tsx scripts/lib/__tests__/ask-second-takeuchi.test.ts
import { askKeywordsOf, overlapScore, rankByOverlap, rankThoughts, ilikeOrOf, oneLine, BEST_WAY_HEADINGS } from "../ask-second-takeuchi";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.log(`  NG  ${name}`); } };

// 12/26 11時の竹内さんの言葉（そのまま）
const q1 = "竹内の送信の記録って、今月全然ないけど、今まで送ったやつとか見たら全部わかると思うから、そこの部分もちゃんと強化、土台整えたらいいと思うから、あとそこで第2の竹内で連携して、そこの部分ちゃんと読み取って、で、当てはめていくっていう形でやったら、もうほぼ竹内と同じような分できるから、そんな感じでお願い。で、AIX のボタンのところに関しては、その時まだ作ってないのとかもあるから";
const k1 = askKeywordsOf(q1);
ok("語: AIX・ボタン・送信・記録・土台 を取る", ["AIX", "ボタン", "送信", "記録", "土台"].every((w) => k1.includes(w)));
ok("語: どこにでも出る語（竹内・第2・部分・連携）は取らない", !k1.includes("竹内") && !k1.includes("第2") && !k1.includes("部分") && !k1.includes("連携"));
ok("語: 最大 10 個・出た順", k1.length <= 10 && askKeywordsOf(q1, 3).length === 3 && k1.indexOf("送信") < k1.indexOf("AIX"));
ok("語: 漢字の続きは2字ずつ（内覧挨拶→内覧・挨拶）・同じ語は1つ", askKeywordsOf("内覧挨拶 挨拶").join() === "内覧,挨拶");
ok("語: 送り仮名の前で切れた漢字も2字で取る（土台整えたら→土台）", askKeywordsOf("土台整えたら").join() === "土台");
ok("語: 全角の英数字もそろえる（ＡＩＸ→AIX）", askKeywordsOf("ＡＩＸのボタン").includes("AIX"));
ok("語: 空の言葉は空", askKeywordsOf("").length === 0 && askKeywordsOf("ちゃんとしてね").length === 0);

const s = overlapScore("AIX のボタンができる前の手打ちの送信", ["AIX", "ボタン", "送信", "内覧"]);
ok("重なり: 入っている語だけ・3字以上は 1.5", s.hit.join() === "AIX,ボタン,送信" && s.score === 1.5 + 1.5 + 1);
ok("重なり: 英字は大小を問わない", overlapScore("aix の件", ["AIX"]).score === 1.5);

const rows = [
  { t: "AIX のボタン", at: "2026-12-01T00:00:00Z" },
  { t: "関係ない話", at: "2026-12-25T00:00:00Z" },
  { t: "AIX のボタンと送信", at: "2026-11-01T00:00:00Z" },
  { t: "AIX のボタン", at: "2026-12-20T00:00:00Z" },
];
const r = rankByOverlap(rows, (x) => x.t, (x) => x.at, ["AIX", "ボタン", "送信"], 3);
ok("並べ: 0 は落とす・点の高い順・同点は新しい順", r.length === 3 && r[0].row.t === "AIX のボタンと送信" && r[1].row.at === "2026-12-20T00:00:00Z" && r[2].row.at === "2026-12-01T00:00:00Z");

ok("or=: 列ごとに ilike（* で囲む）", ilikeOrOf(["title", "next_step"], ["AIX", "送信"]) === "title.ilike.*AIX*,next_step.ilike.*AIX*,title.ilike.*送信*,next_step.ilike.*送信*");
ok("or=: , ( ) % を含む語は入れない・最大の数", ilikeOrOf("quote", ["a,b", "(x)", "ok", "50%", "ボタン"], 1) === "quote.ilike.*ok*");
ok("1行: 改行を空白に・頭 n 字", oneLine("あ\nい  う", 3) === "あ い…" && oneLine(null) === "");
ok("見出し: 7つ（重なり・足す所・順・やらない事・食い違い・見込み・聞く1つ）", BEST_WAY_HEADINGS.length === 7 && BEST_WAY_HEADINGS[0].startsWith("今ある物と重なり") && BEST_WAY_HEADINGS[6].startsWith("聞く1つ"));

// 2026-12-26 統括役（#1827）: 考えの並べ方（仕事の進め方とお客様の番に分ける・近さと語の重なりを混ぜない）
{
  const dot = (a: number[], b: number[]) => a.reduce((x, v, i) => x + v * b[i], 0);
  const th = [
    { id: "em:root_first", scenes: ["work"], text: "根本から直す 土台 連携", vec: [1, 0] },
    { id: "em:db_first", scenes: ["work"], text: "本番の DB を読んでから", vec: [0.6, 0.8] },
    { id: "ax:stage", scenes: [] as string[], text: "お客様の段 内覧", vec: [0, 1] },
    { id: "pr:simple", scenes: null, text: "単純に 今のまま", vec: [0.8, 0.6] },
  ];
  const e = rankThoughts(th, [1, 0], ["土台"], { work: 2, other: 1 }, dot);
  ok("考え: 全部に埋め込みがあれば近さで並べる・仕事の進め方とお客様の番に分ける", e.by === "embedding" && e.work.map((x) => x.row.id).join() === "em:root_first,em:db_first" && e.other.map((x) => x.row.id).join() === "pr:simple" && e.work[0].sim === 1);
  ok("考え: 近さで並べる時は語の重なりが0でも落とさない", e.work.length === 2 && e.work[1].overlap === 0);
  const holes = th.map((x, i) => (i === 1 ? { ...x, vec: null } : x));
  const o = rankThoughts(holes, [1, 0], ["土台", "内覧"], { work: 3, other: 3 }, dot);
  ok("考え: 1本でも埋め込みが無ければ全部を語の重なりで（近さと混ぜない）・重なり0は落とす", o.by === "overlap" && o.work.map((x) => x.row.id).join() === "em:root_first" && o.other.map((x) => x.row.id).join() === "ax:stage" && o.work[0].sim === null);
  ok("考え: 問いの埋め込みが無い時も語の重なり", rankThoughts(th, null, ["今の"], { work: 1, other: 1 }, dot).by === "overlap");
  ok("考え: 長さの違う埋め込みは近さに使わない", rankThoughts(th, [1, 0, 0], ["土台"], { work: 1, other: 1 }, dot).by === "overlap");
  ok("考え: 表が空でも投げない", rankThoughts([], [1, 0], ["土台"], { work: 2, other: 2 }, dot).work.length === 0);
  const tie = rankThoughts([{ id: "em:b", scenes: ["work"], text: "土台", vec: null }, { id: "em:a", scenes: ["work"], text: "土台", vec: null }], null, ["土台"], { work: 2, other: 0 }, dot);
  ok("考え: 同点は id の順・k=0 の側は出さない", tie.work.map((x) => x.row.id).join() === "em:a,em:b" && tie.other.length === 0);
}

console.log(`ask-second-takeuchi: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
