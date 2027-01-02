// scripts/lib/__tests__/miss-cover.test.ts — 外れ1番ごとの今の場所（2027-01-02 統括役・#2233）。LLM 0・DB 0
import { ASK_MIN_NIGHTS, COVER_ACT_ORDER, COVER_JA, COVER_NEXT, COVER_STATES, RETEST_JA, WORK_JA, coverAsksOf, coverGapsOf, coverReopenOf, coverRowsOf, coverSummaryOf, examStateOf, retestOf, workStateOf, type CoverItem, type NightCell } from "../miss-cover";

let n = 0, bad = 0;
const ok = (name: string, c: boolean, extra = "") => { n++; if (!c) { bad++; console.error(`✗ ${name} ${extra}`); } };
const cells = (main: string, on: string, from = 20): NightCell[] => [...main].map((m, i) => ({ night: `2026-12-${from + i}`, main: m === "-" ? null : m === "o", on: on[i] === "-" || on[i] === undefined ? null : on[i] === "o" }));
const st = (m: string, o: string) => examStateOf(cells(m, o)).state;

// 01/02 に本番の控えで見た形
ok("今の形で外れ・全部 on で毎晩当たり＝作ってある", st("xxoxx", "oooo-") === "fixed_off");
ok("今の形で毎晩当たり＝直っている見込み", st("ooooo", "oooo-") === "fixed_main");
ok("5晩中4晩当たり＝直っている見込み", st("oooxo", "ooooo") === "fixed_main");
ok("どちらも外れ続け＝直す物が無い", st("xxxxx", "x-xx-") === "no_fix");
ok("当たったり外れたり＝揺れ", st("xoxoo", "x-xo-") === "flaky");
ok("答えが1つも無い＝まだ流していない", st("-----", "-----") === "not_run" && examStateOf([]).state === "not_run");
ok("今の形の答えが無く on だけある＝まだ流していない（直ったにしない）", st("---", "ooo") === "not_run");
ok("今の形で外れ・on の答えが無い＝on が足りない", st("xxx", "---") === "need_on");
ok("今の形で外れ・on は1晩だけ外れ＝もう1晩見る（作る物が無いと決めない）", st("xxx", "--x") === "need_on");
ok("今の形で外れ・on は1晩だけ当たり＝作ってある（1晩だけと書く）", examStateOf(cells("xxx", "--o")).state === "fixed_off" && examStateOf(cells("xxx", "--o")).why.includes("1晩だけ"));
ok("1晩だけの当たりで直ったにしない", st("----o", "-----") !== "fixed_main");
ok("揺れる番が全部 on で3晩とも当たる＝作ってある", st("xoxoo", "ooo--") === "fixed_off");
ok("見るのは新しい6晩だけ（古い外れで決めない）", st("xxxxxoooooo", "-----------") === "fixed_main");
ok("升の並びが逆でも同じ", examStateOf([...cells("xxoxx", "oooo-")].reverse()).state === "fixed_off");
ok("升の字は新しい6晩の並び", examStateOf(cells("xxoxx", "oooo-")).main === "✕✕○✕✕");

// 仕事の側: 行があるだけでは動いていると数えない
const now = Date.parse("2027-01-02T08:00:00Z");
const it = (p: Partial<CoverItem>): CoverItem => ({ id: 1, stage: "todo", title: "t", progress_at: null, root_keys: ["turn:20613"], ...p });
ok("結んだ行が無い", workStateOf(20613, [it({ root_keys: ["root:tree:x"] })], now).work === "none");
ok("層だけの結びは数えない", workStateOf(20613, [it({ root_keys: ["root:tree:branch", "turn:99999"] })], now).work === "none");
ok("行はあるが進みの記録が無い＝止まり", workStateOf(20613, [it({})], now).work === "stuck");
ok("進みが3日より古い＝止まり", workStateOf(20613, [it({ stage: "building", progress_at: "2026-12-29T00:00:00Z" })], now).work === "stuck");
ok("進みが新しい＝動いている", workStateOf(20613, [it({ stage: "building", progress_at: "2027-01-02T00:00:00Z" })], now).work === "moving");
ok("詰まり（blocked）は新しくても動いていない", workStateOf(20613, [it({ stage: "blocked", progress_at: "2027-01-02T00:00:00Z" })], now).work === "stuck");
ok("竹内さんの答え待ち", workStateOf(20613, [it({ stage: "waiting_owner" })], now).work === "waiting");
ok("閉じた行しか無い＝行なし（閉じたのにまだ外れ）", (() => { const w = workStateOf(20613, [it({ stage: "done" }), it({ id: 2, stage: "on" })], now); return w.work === "none" && w.why.includes("まだ外れている"); })());
ok("止まりと動きが両方あれば動いている", workStateOf(20613, [it({}), it({ id: 2, stage: "testing", progress_at: "2027-01-01T20:00:00Z" })], now).work === "moving");

// まとめ
const probs: Record<number, string[]> = { 1: ["q1"], 2: ["q2"], 3: [], 4: ["q4"], 5: ["q5", "q6"], 6: [] };
const cs: Record<string, NightCell[]> = { q1: cells("xxxx", "oooo"), q2: cells("xxxx", "xxxx"), q4: cells("oooo", "oooo"), q5: cells("oooo", "oooo"), q6: cells("xxxx", "xxxx") };
const rows = coverRowsOf({ misses: [{ id: 1, layer: "tree" }, { id: 2, layer: "tree" }, { id: 3, layer: "station" }, { id: 4, layer: "tree" }, { id: 5, layer: "tree" }, { id: 6, layer: "set_aside" }], problemsOf: (t) => probs[t] ?? [], cellsOf: (p) => cs[p] ?? [], items: [it({ id: 9, root_keys: ["turn:2"], stage: "building", progress_at: "2027-01-02T00:00:00Z" })], nowMs: now });
const by = new Map(rows.map((r) => [r.turn, r]));
ok("番ごとの場所", by.get(1)?.state === "fixed_off" && by.get(2)?.state === "no_fix" && by.get(3)?.state === "no_exam" && by.get(4)?.state === "fixed_main" && by.get(6)?.state === "ask", JSON.stringify(rows.map((r) => [r.turn, r.state])));
ok("1番に問題が2つ: 直っていない方を採る", by.get(5)?.state === "no_fix");
ok("並びは先に手を打つ順（作ってある物が一番先・直っている物が最後）", rows[0].turn === 1 && rows[rows.length - 1].turn === 4);
const s = coverSummaryOf(rows);
ok("数は全部の番を1回ずつ数える", Object.values(s.byState).reduce((a, b) => a + b, 0) === rows.length && Object.values(s.byWork).reduce((a, b) => a + b, 0) === rows.length);
ok("手が止まっている番＝行なしの no_fix・no_exam・聞く番（自動で試す番と動いている番は入れない）", JSON.stringify([...s.idle].sort()) === JSON.stringify([3, 5, 6]) && s.covered === 3, JSON.stringify(s));
ok("1行に場所ごとの数と止まっている番", s.line.includes("外れ 6番") && s.line.includes("手が止まっている 3番") && s.line.includes("#5"));
ok("外れ0でも落ちない", coverSummaryOf([]).n === 0 && coverSummaryOf([]).line.includes("なし"));

// 行の無い外れに行を立てる
const g = coverGapsOf(rows, (l) => (l === "tree" ? "作業員W1" : "統括役"), (t) => (t === 5 ? "探す約束の文を足す" : null));
ok("行を立てるのは 行なしの no_fix と no_exam だけ（聞く番・自動で試す番・行のある番には立てない）", JSON.stringify(g.map((x) => x.turn).sort()) === JSON.stringify([3, 5]));
ok("鍵は turn:<番>・持ち主は層から・線が先頭", g.every((x) => x.rootKeys[0] === `turn:${x.turn}` && x.next.startsWith("【線】")) && g.find((x) => x.turn === 5)?.owner === "作業員W1" && g.find((x) => x.turn === 3)?.owner === "統括役");
ok("試験のブレインの案があれば次の手に入る", g.find((x) => x.turn === 5)!.next.includes("探す約束の文を足す") && !g.find((x) => x.turn === 3)!.next.includes("案:"));

// 反映した後の試し直し（竹内さん 01/02「反映した後にももう一回試す」）: 本番に入った時刻より後の晩の「今の形」だけを見る
const night = (d: number, main: boolean | null, on: boolean | null = null): NightCell => ({ night: `2027-01-${String(d).padStart(2, "0")}`, main, on, at: `2027-01-${String(d).padStart(2, "0")}T16:45:00Z` });
const shippedAt = "2027-01-03T14:20:00Z";
ok("反映する前の晩の外れでは決めない＝待つ", retestOf(9, shippedAt, [night(1, false), night(2, false)]).verdict === "wait");
ok("反映した後1晩だけ＝当たっても待つ", retestOf(9, shippedAt, [night(2, false), night(3, true)]).verdict === "wait");
ok("反映した後2晩続けて当たり＝直った", retestOf(9, shippedAt, [night(1, false), night(2, false), night(3, true), night(4, true)]).verdict === "passed");
ok("反映した後の2晩に外れがある＝まだ直っていない", retestOf(9, shippedAt, [night(3, true), night(4, false)]).verdict === "again" && retestOf(9, shippedAt, [night(3, false), night(4, false)]).verdict === "again");
ok("同じ日でも、反映した時刻より前に流した晩は数えない", retestOf(9, "2027-01-03T17:00:00Z", [night(3, false), night(4, true)]).verdict === "wait");
ok("答えの無い晩は数えない", retestOf(9, shippedAt, [night(3, true), night(4, null), night(5, true)]).verdict === "passed");
const rc = (c: NightCell[], o: { stage?: string; extra?: CoverItem[]; asked?: boolean; textOnly?: boolean; layer?: string; link?: string | null } = {}) => coverRowsOf({ misses: [{ id: 20613, layer: o.layer ?? "tree", link: o.link, asked: o.asked, textOnly: o.textOnly }], problemsOf: () => ["q580"], cellsOf: () => c, items: [it({ id: 9, stage: o.stage ?? "on" }), ...(o.extra ?? [])], nowMs: now, onAtOf: (id) => (id === 9 ? shippedAt : null) })[0];
ok("反映した後に当たった番は、前の晩の外れを引きずらず直ったに入る", (() => { const r = rc([night(1, false), night(2, false), night(3, true), night(4, true)]); return r.state === "fixed_main" && r.retest?.verdict === "passed"; })());
ok("試し直し待ちは手が止まっている番に入れない", (() => { const r = rc([night(1, false, false), night(2, false, false)]); return r.work === "retest" && coverSummaryOf([r]).idle.length === 0; })());
const ag = rc([night(1, false, false), night(2, false, false), night(3, false, false), night(4, false, false)]);
ok("反映した後も外れ＝その行を開け直す（同じ題の行を別に立てない）", ag.retest?.verdict === "again" && ag.work === "none" && coverReopenOf([ag]).length === 1 && coverReopenOf([ag])[0].itemId === 9 && coverReopenOf([ag])[0].note.includes("20613") && coverGapsOf([ag], () => "統括役").length === 0);
ok("1本の行が2番に結ばれていても、開け直すのは1回", coverReopenOf([ag, { ...ag, turn: 20967 }]).length === 1 && coverReopenOf([ag, { ...ag, turn: 20967 }])[0].turns.length === 2);
ok("まだ動いている行がある番は、試し直しより先にその仕事を出す", rc([night(3, false)], { extra: [it({ id: 10, stage: "building", progress_at: "2027-01-02T00:00:00Z" })] }).work === "moving");
ok("結んだ行が閉じた（done・dropped）だけなら試し直しの対象にしない", rc([night(3, false), night(4, false)], { stage: "done" }).retest === null);

// 道は同じで文の中身だけの外れ: 道の試験に当たっても直ったにしない
ok("文の中身だけの外れは、道が当たっても文の試験の側", rc([night(1, true), night(2, true), night(3, true), night(4, true)], { stage: "todo", textOnly: true }).state === "text_only");
ok("問題の無い文の中身だけの外れ", coverRowsOf({ misses: [{ id: 22003, layer: "exit_writer", textOnly: true }], problemsOf: () => [], cellsOf: () => [], items: [], nowMs: now })[0].state === "text_only");

// 根が分からない番は竹内さんに聞く（竹内さん 01/02「根本的な部分で分からへんところとかあったら俺に聞く」）
const nf = [night(1, false, false), night(2, false, false), night(3, false, false)];
ok("全部 on でも3晩外れ・切れ目の印なし・層も分からない＝聞く", (() => { const a = coverAsksOf([rc(nf, { stage: "todo", layer: "unknown" })]); return a.length === 1 && a[0].kind === "root"; })());
ok("切れ目の印がある番は聞かない（直す所が分かっている）", coverAsksOf([rc(nf, { stage: "todo", layer: "unknown", link: "木×届く" })]).length === 0 && coverAsksOf([rc(nf, { stage: "todo", layer: "tree" })]).length === 0);
ok(`${ASK_MIN_NIGHTS}晩に足りない番は聞かない`, coverAsksOf([rc(nf.slice(0, 2), { stage: "todo", layer: "unknown" })]).length === 0);
ok("正解が揺れる番は聞く・もう聞いた番は重ねて聞かない", coverAsksOf(rows).some((x) => x.turn === 6 && x.kind === "gold") && coverAsksOf([rc(nf, { stage: "todo", layer: "set_aside", asked: true })]).length === 0);
ok("聞いた番は答え待ち＝手が止まっている番に入れない", (() => { const r = coverRowsOf({ misses: [{ id: 6, layer: "set_aside", asked: true }], problemsOf: () => [], cellsOf: () => [], items: [], nowMs: now })[0]; return r.work === "waiting" && coverSummaryOf([r]).idle.length === 0; })());

// 連携の切れ目: 1番ずつに付いて、切れ目ごとに数える（竹内さん 01/02「連携の部分…試験のところで見つけられるように」）
const lk = coverSummaryOf([rc(nf, { link: "今果たせる約束×使う" }), { ...rc(nf, { link: "今果たせる約束×使う" }), turn: 2 }, { ...rc(nf, { link: "木×届く" }), turn: 3 }, { ...rc(nf), turn: 4 }]);
ok("切れ目ごとの数は多い順・印の無い番は数えない", JSON.stringify(lk.byLink) === JSON.stringify([{ link: "今果たせる約束×使う", n: 2 }, { link: "木×届く", n: 1 }]) && lk.line.includes("今果たせる約束×使う 2"));
ok("行を立てる時に切れ目も書く", coverGapsOf([rc(nf, { stage: "done", link: "木×届く" })], () => "統括役")[0].next.includes("木×届く"));

// 試験の対象の外（申込の後・人の返事が無く挨拶の AIX だけの番）: 問題を作れない番に「作れ」と言わない・手が止まっている番に数えない
const outRows = coverRowsOf({ misses: [{ id: 8, layer: "station", outside: "申込の後の番" }], problemsOf: () => [], cellsOf: () => [], items: [], nowMs: now });
ok("対象の外の番は outside・訳が付く", outRows[0]?.state === "outside" && outRows[0]?.why.includes("申込の後"), JSON.stringify(outRows[0]));
ok("対象の外の番は行を立てない・聞かない・止まりに数えない", coverGapsOf(outRows, () => "統括役").length === 0 && coverAsksOf(outRows).length === 0 && coverSummaryOf(outRows).idle.length === 0);
ok("対象の外でも数には入る（消えない）", coverSummaryOf(outRows).n === 1 && coverSummaryOf(outRows).byState.outside === 1);

// 構造: どの場所にも名と次の手がある・順に全部ある
ok("仕事の側と試し直しの名がそろう", (["none", "waiting", "stuck", "moving", "retest"] as const).every((x) => WORK_JA[x]) && (["wait", "passed", "again"] as const).every((x) => RETEST_JA[x]));
ok("場所の名・次の手・順がそろう", COVER_STATES.every((x) => COVER_JA[x] && COVER_NEXT[x] && COVER_ACT_ORDER.includes(x)) && COVER_ACT_ORDER.length === COVER_STATES.length);
console.log(bad ? `NG ${bad}/${n}` : `OK ${n}`);
if (bad) process.exit(1);
