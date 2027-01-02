// scripts/lib/__tests__/miss-cover.test.ts — 外れ1番ごとの今の場所（2027-01-02 統括役・#2233）。LLM 0・DB 0
import { COVER_ACT_ORDER, COVER_JA, COVER_NEXT, COVER_STATES, coverGapsOf, coverRowsOf, coverSummaryOf, examStateOf, workStateOf, type CoverItem, type NightCell } from "../miss-cover";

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

// 構造: どの場所にも名と次の手がある・順に全部ある
ok("場所の名・次の手・順がそろう", COVER_STATES.every((x) => COVER_JA[x] && COVER_NEXT[x] && COVER_ACT_ORDER.includes(x)) && COVER_ACT_ORDER.length === COVER_STATES.length);
console.log(bad ? `NG ${bad}/${n}` : `OK ${n}`);
if (bad) process.exit(1);
