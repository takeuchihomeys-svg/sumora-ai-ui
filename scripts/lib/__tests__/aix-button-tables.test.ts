// scripts/lib/aix-button-tables.ts（台帳 #688 a・ボタンごとの7つの表・道の境目・辞書と一覧の点検）と scripts/aix-button-tables.ts の試験。値は作った物だけ
// 実行: npx tsx scripts/lib/__tests__/aix-button-tables.test.ts
import { mkdtempSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  BOUNDARY_MIN_N, MIN_BUTTON_N, ROUTE_MIN_N, SCENE_CELL_MIN, TIME_CELL_MIN, UNKNOWN_PICKER_MIN, REPLY_NEIGHBOR,
  buildTables, buildRoute, tableConflicts, conflictLine, tablesLines, firstAixAfter, signalOf, defaultConflictRefs,
  type ConflictRefs, type FrOut, type FrPick, type FrTurn,
} from "../aix-button-tables";
import { DELAY_BUCKETS } from "../work-aix-timing";
import { cutDbEnv, pickersFileOf } from "../../aix-button-tables";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, extra?: unknown) => { if (cond) pass++; else { fail++; console.error("✕", name, extra !== undefined ? JSON.stringify(extra) : ""); } };
const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// 作り物の番: 会話 id は頭8字の形・時刻は 1時間ずつ
let seq = 0;
const T = (act: string, o: Partial<FrTurn> = {}): FrTurn => { seq++; return { conv: `cv${String(seq).padStart(6, "0")}`, n: 1, at: new Date(Date.UTC(2026, 10, 1) + seq * 3_600_000).toISOString(), scope: "in", act, station: "st1", scene: "ack", branch: null, signal: ["その他"], quietH: 1, ...o }; };
const O = (t: FrTurn, o: Partial<FrOut> = {}): FrOut => ({ conv: t.conv, n: t.n, reply24: true, viewing14: false, apply30: false, stop7: false, noise: [], near72: { next: [], prev: [] }, ...o });
const rep = (n: number, f: () => FrTurn) => Array.from({ length: n }, f);
/** 書いてある物の作り物（cards の無いボタンは一覧に無い） */
const refsOf = (cards: Record<string, { premise?: string; neighbors?: string[]; lines?: string }>, catalog: ConflictRefs["catalog"], block?: (s: string) => string): ConflictRefs => ({
  cardOf: (k) => (cards[k] ? { premise: cards[k].premise ?? "前提あり", neighbors: cards[k].neighbors ?? [], lines: cards[k].lines ?? "" } : null),
  catalog, brainBlock: block, allScenes: ["ack", "question", "cost", "viewing", "other"],
});
const kinds = (cs: ReadonlyArray<{ kind: string }>) => cs.map((c) => c.kind);

// ── 表の形（① 〜 ⑦ が全部ある・ボタンは多い順・範囲の外と aix:unknown を入れない） ──
{
  seq = 0;
  const A = rep(12, () => T("aix:btn_a", { quietH: 0.2 }));
  const B = rep(3, () => T("aix:btn_b", { scene: "cost", quietH: 3 }));
  const out = T("aix:btn_a", { scope: "out" });
  const unk = T("aix:unknown");
  const R1 = T("reply:promise", { quietH: 0.1 }); // 返信が先→2時間後に btn_a
  const R2 = T("reply:promise"); // 最初の AIX が unknown → 数えない
  const R3 = T("reply:answer"); // 80時間後 → 数えない
  const R4 = T("reply:answer"); // h=0（同じ時刻）→ 数えない
  const turns = [...A, ...B, out, unk, R1, R2, R3, R4];
  const outs = [...turns.map((t) => O(t)),];
  const om = new Map(outs.map((o) => [`${o.conv}#${o.n}`, o]));
  om.get(`${R1.conv}#1`)!.near72 = { next: [{ act: "aix:btn_a", h: 2 }], prev: [] };
  om.get(`${R2.conv}#1`)!.near72 = { next: [{ act: "aix:unknown", h: 1 }, { act: "aix:btn_a", h: 3 }], prev: [] };
  om.get(`${R3.conv}#1`)!.near72 = { next: [{ act: "aix:btn_a", h: 80 }], prev: [] };
  om.get(`${R4.conv}#1`)!.near72 = { next: [{ act: "aix:btn_a", h: 0 }], prev: [] };
  om.get(`${A[0].conv}#1`)!.near72 = { next: [{ act: "aix:btn_b", h: 5 }], prev: [{ act: "reply:promise", h: 1 }] };
  const b = buildTables(turns, [...om.values()], null);
  ok("形: 範囲の中だけ（scope out を入れない）", b.turns === turns.length - 1, b.turns);
  ok("形: ボタンは押した番の多い順・aix:unknown はボタンにしない", eq(b.buttons.map((x) => x.button), ["btn_a", "btn_b"]));
  const a = b.buttons[0];
  ok("形: その番で押した番＝範囲の中の aix:btn_a の数", a.n === 12, a.n);
  ok("形: ①〜⑦ の欄が全部ある（⑦ は picks が無い時 null）", !!a.use && !!a.premise && Array.isArray(a.neighbors) && !!a.after && Array.isArray(a.examples) && Array.isArray(a.pick) && a.pickers === null);
  ok("② 返信が先→72時間で押した: h>0 かつ 72時間以内の最初の AIX だけ（unknown が先・80時間・h=0 は数えない）", a.premise.replyFirst === 1 && eq(a.premise.replyFirstTop, [{ k: "reply:promise", n: 1 }]), a.premise);
  ok("② 返す時刻の箱は #1731 C と同じ3つで、その番で押した／返信が先の和が合う", eq(a.premise.byTime.map((x) => x.bucket), [...DELAY_BUCKETS]) && a.premise.byTime.reduce((s, x) => s + x.inTurn, 0) === a.n && a.premise.byTime.reduce((s, x) => s + x.replyFirst, 0) === a.premise.replyFirst);
  ok("② 30分未満の箱: 押した 12（quietH 0.2）・返信が先 1（quietH 0.1）", a.premise.byTime[0].inTurn === 12 && a.premise.byTime[0].replyFirst === 1, a.premise.byTime);
  ok("② 72時間の前の直前の手: 記録が無い番は「72時間の前の手なし」", a.premise.prev72.some((x) => x.k === "72時間の前の手なし" && x.n === 11) && a.premise.prev72.some((x) => x.k === "reply:promise" && x.n === 1));
  ok("④ 押した後: 次の AIX btn_b 1・なし 11・24時間で返事の割合の分母は記録のある番", eq(a.after.nextAix, [{ k: "btn_b", n: 1 }]) && a.after.noNext === 11 && a.after.reply24.n === 12 && a.after.reply24.yes === 12);
  ok("⑤ 手本: 一番多い枠の新しい2番（会話の頭8字＋番＋JST）", a.examples.length === 2 && a.examples.every((x) => /^cv\d{6}#1（2026-\d\d-\d\d \d\d:\d\d）$/.test(x)) && a.examples[1].startsWith(A[11].conv.slice(0, 8)), a.examples);
  ok("⑥ 竹内さんならどれ: 多い枠の中のこのボタンの割合（分母は枠の全部の手）", a.pick[0].cell === "st1:ack" && a.pick[0].v === 12 && a.pick[0].total === 12 + 1 + 4, a.pick);
  ok("合図: 配列は + でつなぐ・空は -", signalOf(["a", "b"]) === "a+b" && signalOf([]) === "-" && signalOf(null) === "-" && signalOf("x") === "x");
  ok("firstAixAfter: unknown もそのまま返す（#1731 C の timingOf と同じ読み）", firstAixAfter(om.get(`${R2.conv}#1`)) === "unknown");
}

// ── 道の境目の表（木・返す時刻の箱・境目・時刻の差・組） ──
{
  seq = 0;
  const q = rep(TIME_CELL_MIN, () => T("reply:promise", { quietH: 0.1, branch: "silent" }));
  const s = rep(TIME_CELL_MIN, () => T("aix:btn_a", { quietH: 5, branch: "silent" }));
  const mid = rep(4, () => T("aix:btn_a", { quietH: 1 }));
  const small = rep(ROUTE_MIN_N - 1, () => T("reply:answer", { station: "st9" }));
  const turns = [...q, ...s, ...mid, ...small];
  const outs = new Map(turns.map((t) => [`${t.conv}#${t.n}`, O(t, { noise: t.act?.startsWith("aix:") && t.quietH === 5 ? ["pair"] : [] })]));
  const route = buildRoute(turns, outs);
  const c2 = route.find((c) => c.cell === "st1:ack"), c3 = route.find((c) => c.cell === "st1:ack:silent");
  ok("道: 駅:場面（段2）と駅:場面:分かれ道（段3）の両方", !!c2 && c2.level === 2 && !!c3 && c3.level === 3);
  ok("道: 番が ROUTE_MIN_N より少ない枠は出さない", !route.some((c) => c.cell.startsWith("st9")));
  ok("道: 番の多い順", route.every((c, i) => i === 0 || route[i - 1].n >= c.n));
  ok("道: 箱の番の和＝枠の番・箱は3つ（DELAY_BUCKETS の順）", route.every((c) => c.byTime.reduce((x, y) => x + y.n, 0) === c.n && eq(c.byTime.map((x) => x.bucket), [...DELAY_BUCKETS])));
  ok("道: AIX の数・返信の型・ボタンの上位・組（noise pair）", c2!.aix === TIME_CELL_MIN + 4 && c2!.pair === TIME_CELL_MIN && eq(c2!.replyTop, [{ k: "promise", n: TIME_CELL_MIN }]) && c2!.aixTop[0].k === "btn_a");
  ok("道: 時刻の差＝30分未満の AIX の割合 − 2時間以上の AIX の割合（0 − 1 = −1）", c2!.timeSplit === -1, c2!.timeSplit);
  ok("道: 境目＝BOUNDARY_MIN_N 以上で AIX 30〜70%（20番・AIX 12＝60%）", c2!.n === 2 * TIME_CELL_MIN + 4 && c2!.n >= BOUNDARY_MIN_N && c2!.boundary === true, c2);
  ok("道: 段3（16番）は BOUNDARY_MIN_N より少ない＝境目にしない", c3!.n < BOUNDARY_MIN_N && c3!.boundary === false);
  const few = buildRoute(rep(ROUTE_MIN_N, () => T("aix:btn_a", { quietH: 0.1 })), new Map());
  ok("道: どちらかの箱が TIME_CELL_MIN より少なければ時刻の差は null", few.every((c) => c.timeSplit === null));
}

// ── 点検: 前提・場面・道の境目・隣・線 ──
{
  seq = 0;
  const A = [...rep(8, () => T("aix:btn_a", { scene: "ack" })), ...rep(5, () => T("aix:btn_a", { scene: "question" })), ...rep(4, () => T("aix:btn_a", { scene: "cost" })), ...rep(6, () => T("aix:btn_a", { scene: null }))];
  const Bn = rep(SCENE_CELL_MIN - 1, () => T("aix:btn_b", { scene: "ack" }));
  const C = rep(MIN_BUTTON_N, () => T("aix:btn_c", { station: "st2", scene: "viewing" }));
  const D = rep(MIN_BUTTON_N - 1, () => T("aix:btn_d", { station: "st3", scene: "viewing" }));
  const R = rep(10, () => T("reply:promise", { scene: "ack" }));
  const turns = [...A, ...Bn, ...C, ...D, ...R];
  const outs = turns.map((t) => O(t));
  const b = buildTables(turns, outs, null);
  const cat: ConflictRefs["catalog"] = [
    { key: "btn_a", aixType: "btn_a", scenes: ["ack"], brainSelectable: true },
    { key: "btn_b", aixType: "btn_b", scenes: [], brainSelectable: true },
    { key: "btn_c", aixType: "btn_c", scenes: ["viewing"], brainSelectable: true },
    { key: "btn_d", aixType: "btn_d", scenes: ["viewing"], brainSelectable: true },
  ];
  const cs = tableConflicts(b, refsOf({ btn_a: { lines: "線の文その1は返信が先の時のこと" }, btn_b: {}, btn_c: { premise: "" }, btn_d: { premise: "" } }, cat, () => ""));
  const sm = cs.filter((c) => c.kind === "scene_missing");
  ok("場面: 押した番の 15% 以上かつ 5番以上の場面が一覧に無い→止まる（question 5/23）", sm.length === 1 && sm[0].button === "btn_a" && sm[0].where === "場面 question" && sm[0].stop, sm);
  ok("場面: 4番（cost）は SCENE_CELL_MIN より少ない＝止めない・場面なし（-）は使わない", !sm.some((c) => /cost|場面 -/.test(c.where)));
  const pm = cs.filter((c) => c.kind === "premise_missing");
  ok("前提: MIN_BUTTON_N 以上で前提が空→止まる（btn_c）・少ないボタン（btn_d 9番）は点検しない", pm.length === 1 && pm[0].button === "btn_c", pm);
  const rb = cs.filter((c) => c.kind === "reply_boundary_missing");
  ok("道の境目: 境目の枠（st1:ack 22番・AIX 12＝55%）の上位のボタンと返信の型がどちらも 20% 以上で、返信との境目が書いていない→止まる", rb.length === 1 && rb[0].button === "btn_a" && rb[0].where.startsWith("st1:ack"), { rb, route: b.route.find((c) => c.cell === "st1:ack") });
  const nm = cs.filter((c) => c.kind === "neighbor_missing");
  ok("隣: 隣のボタン（btn_b 4番）が SCENE_CELL_MIN より少なければ止めない（st1:ack 22番中 4＝18%）", nm.length === 0, nm);
  const ln = cs.filter((c) => c.kind === "line_not_shown");
  ok("線: 書いてある線が塊のどの場面にも出ない→知らせるだけ（止めない）", ln.length === 1 && ln[0].button === "btn_a" && !ln[0].stop, ln);
  ok("並び: 止まる物が先", cs.findIndex((c) => !c.stop) === -1 || cs.slice(cs.findIndex((c) => !c.stop)).every((c) => !c.stop));
  // 自己点検: 書いてあれば止まらない
  const cs2 = tableConflicts(b, refsOf({ btn_a: { neighbors: [REPLY_NEIGHBOR], lines: "線の文その1は返信が先の時のこと" }, btn_b: {}, btn_c: {}, btn_d: {} }, cat.map((e) => (e.key === "btn_a" ? { ...e, scenes: ["ack", "question"] } : e)), (s) => (s === "question" ? "…線の文その1は返信が先の時のこと…" : "")));
  ok("自己点検: 場面を足し・返信の境目を書き・前提を書き・線が塊に出れば 0", cs2.filter((c) => c.kind !== "time_split").length === 0, cs2);
  ok("自己点検: 一覧の場面が空（どの場面でも出る）なら場面の点検をしない", !tableConflicts(b, refsOf({ btn_a: { neighbors: [REPLY_NEIGHBOR] }, btn_c: {}, btn_d: {} }, cat.map((e) => ({ ...e, scenes: [] })))).some((c) => c.kind === "scene_missing"));
  ok("自己点検: 一覧に無いボタンは「一覧に無いボタン」で止まる", tableConflicts(b, refsOf({ btn_c: {}, btn_d: {} }, cat)).some((c) => c.kind === "premise_missing" && c.button === "btn_a" && c.where === "一覧に無いボタン"));
  // 道の境目の相手: 上位の返信の型が枠の 20% より少ない（返信が5つの型に割れた）時は返信との境目を求めない
  {
    seq = 0;
    const tt = [...rep(10, () => T("aix:btn_a", { station: "st5" })), ...["promise", "answer", "wait", "invite_viewing", "ask"].flatMap((k) => rep(2, () => T(`reply:${k}`, { station: "st5" })))];
    const bb = buildTables(tt, tt.map((t) => O(t)), null);
    ok("道の境目: 上位の返信の型が 20% 未満（2/20）なら止めない（境目の枠ではある）", bb.route.find((c) => c.cell === "st5:ack")?.boundary === true && !tableConflicts(bb, refsOf({ btn_a: {} }, cat)).some((c) => c.kind === "reply_boundary_missing"));
  }
  // 隣: 隣のボタンが 20% 以上なら書いてあるかを見る（どちらの側に書いてあってもよい）
  const turns2 = [...turns, ...rep(6, () => T("aix:btn_b", { scene: "ack" }))];
  const b2 = buildTables(turns2, turns2.map((t) => O(t)), null);
  const nb = tableConflicts(b2, refsOf({ btn_a: { neighbors: [REPLY_NEIGHBOR] }, btn_b: {}, btn_c: {}, btn_d: {} }, cat)).filter((c) => c.kind === "neighbor_missing");
  ok("隣: 一番多い枠でほかのボタン（btn_b 10/28＝36%）との境目がどちらにも書いていない→止まる・組は1回だけ（押した番の多い btn_a の側）", nb.length === 1 && nb[0].button === "btn_a" && /btn_b/.test(nb[0].where), nb);
  ok("隣: 向こう側（btn_b）に書いてあれば止まらない", !tableConflicts(b2, refsOf({ btn_a: { neighbors: [REPLY_NEIGHBOR] }, btn_b: { neighbors: ["btn_a"] }, btn_c: {}, btn_d: {} }, cat)).some((c) => c.kind === "neighbor_missing"));
}

// ── 点検: ピッカー（⑦・記録なし・一覧に無い値・場面・ブレインが選べない） ──
{
  seq = 0;
  const A = [...rep(6, () => T("aix:btn_a", { scene: "ack" })), ...rep(6, () => T("aix:btn_a", { scene: "question" })), ...rep(UNKNOWN_PICKER_MIN, () => T("aix:btn_a", { scene: "ack" })), ...rep(3, () => T("aix:btn_a", { scene: "ack" })), ...rep(SCENE_CELL_MIN, () => T("aix:btn_a", { scene: "ack" })), T("aix:btn_a")];
  const picks: FrPick[] = [
    ...A.slice(0, 12).map((t) => ({ conv: t.conv, n: t.n, at: t.at, act: t.act, status: "recorded", key: "btn_a/p1" })),
    ...A.slice(12, 12 + UNKNOWN_PICKER_MIN).map((t) => ({ conv: t.conv, n: t.n, at: t.at, act: t.act, status: "unknown_value", key: "btn_a/(一覧に無い値)" })),
    ...A.slice(17, 20).map((t) => ({ conv: t.conv, n: t.n, at: t.at, act: t.act, status: "none_before", key: null })),
    ...A.slice(20, 20 + SCENE_CELL_MIN).map((t) => ({ conv: t.conv, n: t.n, at: t.at, act: t.act, status: "recorded", key: "btn_a/p2" })),
    { conv: A[25].conv, n: A[25].n, at: "2020-01-01T00:00:00.000Z", act: A[25].act, status: "recorded", key: "btn_a/p1" }, // 時刻が違う＝つながない
  ];
  const b = buildTables(A, A.map((t) => O(t)), picks);
  const pk = b.buttons[0].pickers!;
  ok("⑦: つないだ 25・つながらない 1（会話＋番＋時刻＋手が同じ番だけ）", pk.joined === 25 && pk.unjoined === 1 && b.picks.file && b.picks.joined === 25, pk);
  ok("⑦: 9/27 より前の空は記録なし（外れにしない＝点検しない）", pk.noRecord === 3);
  ok("⑦: 場面ごとのピッカーの上位（分かった番だけ・記録なしと一覧に無い値の鍵の無い番は数えない）", pk.byScene.find((s) => s.scene === "question")?.top[0]?.k === "btn_a/p1" && pk.keyScene["btn_a/p1"].ack === 6 && pk.keyScene["btn_a/p1"].question === 6);
  const cat: ConflictRefs["catalog"] = [
    { key: "btn_a/p1", aixType: "btn_a", scenes: ["ack"], brainSelectable: true },
    { key: "btn_a/p2", aixType: "btn_a", scenes: ["ack"], brainSelectable: false },
  ];
  const cs = tableConflicts(b, refsOf({ btn_a: { neighbors: [REPLY_NEIGHBOR] } }, cat));
  ok("ピッカー: 選ぶ場面（question 6/12）が一覧の場面に無い→止まる・一覧にある場面（ack）は止めない（1つだけ）", cs.filter((c) => c.kind === "picker_scene_missing").length === 1 && cs.some((c) => c.kind === "picker_scene_missing" && c.where === "btn_a/p1 の場面 question" && c.stop), cs);
  ok("ピッカー: 一覧に無い値が UNKNOWN_PICKER_MIN 番以上→止まる", cs.some((c) => c.kind === "picker_unknown" && c.stop));
  ok("ピッカー: ブレインが選べないピッカーを竹内さんが押す→知らせるだけ（選べる p1 は出さない）", cs.filter((c) => c.kind === "picker_not_selectable").length === 1 && cs.some((c) => c.kind === "picker_not_selectable" && c.where === "btn_a/p2" && !c.stop));
  ok("ピッカー: 場面（question）はボタンの一覧の場面にも無い＝ボタンの場面の点検でも止まる（2つの粒）", cs.some((c) => c.kind === "scene_missing" && c.where === "場面 question"));
  const lines = tablesLines(b, cs, { labels: { btn_a: "ボタンA" } });
  ok("文: ⑦ の行に記録なしの数・状態・上位", lines.some((l) => l.startsWith(" ⑦ ピッカー: つないだ 25番（記録なし＝9/27 より前 3・つながらない 1）")), lines.filter((l) => l.includes("⑦")));
  const none = tablesLines(buildTables(A, [], null), [], {});
  ok("文: picks が無い時は「つないでいない（#1736 の後）」", none.some((l) => l === " ⑦ ピッカー: つないでいない（#1736 の後）") && none[0].includes("つないでいない"));
}

// ── 朝の1行・空の入力・本物の口 ──
{
  ok("線: 点検する最少の番は 10・場面とピッカーの線は 5番かつ 15%・境目は 20番で AIX 30〜70%（揺れで止めない線・変える時はここも変える）", MIN_BUTTON_N === 10 && SCENE_CELL_MIN === 5 && BOUNDARY_MIN_N === 20 && ROUTE_MIN_N === 10 && TIME_CELL_MIN === 8 && UNKNOWN_PICKER_MIN === 5);
  ok("朝の1行: 止まる物が無ければ 🟢", conflictLine([{ kind: "time_split", stop: false, button: "x", where: "w", nums: "n" }]).startsWith("🟢") && conflictLine([]).includes("止まる 0"));
  ok("朝の1行: 止まる物があれば 🔴 と種類ごとの数", conflictLine([{ kind: "scene_missing", stop: true, button: "x", where: "w", nums: "n" }, { kind: "scene_missing", stop: true, button: "y", where: "w", nums: "n" }]) === "🔴 辞書・一覧と竹内さんの記録の食い違い: 止まる 2（scene_missing 2）・知らせるだけ 0");
  const e = buildTables([], [], null);
  ok("空の入力: 表も点検も空（止まらない）", e.buttons.length === 0 && e.route.length === 0 && tableConflicts(e, refsOf({}, [])).length === 0);
  cutDbEnv(process.env); // 本物の塊（catalogBlockForBrain）が段を引く時に表を読みに行かない（試験の門の網の外へ出ない・台本と同じ守り）
  const real = defaultConflictRefs({});
  const card = real.cardOf("property_check_result");
  ok("本物の口: 物件確認した の札に前提と返信の境目がある（aixDictCard）", !!card && card.premise.length > 0 && card.neighbors.includes(REPLY_NEIGHBOR));
  ok("本物の口: 一覧の行（AIX_CATALOG）と塊（catalogBlockForBrain）を引ける・場面の全部", real.catalog.length > 10 && (real.brainBlock?.("cost") ?? "").length > 0 && eq([...(real.allScenes ?? [])].sort(), ["ack", "apply", "conditions", "considering", "cost", "other", "property_share", "question", "viewing"]));
  seq = 0;
  const tiny = [...rep(MIN_BUTTON_N, () => T("aix:property_check_result", { scene: "property_share" }))];
  ok("本物の口: 作り物の表で点検が回る（例外を出さない）", Array.isArray(tableConflicts(buildTables(tiny, tiny.map((t) => O(t)), null), real)));
}

// ── 台本: DB 0 の守り・ピッカーの写しの選び方・LLM と DB の口が無い ──
{
  const env: Record<string, string | undefined> = { SUPABASE_SERVICE_ROLE_KEY: "x", NEXT_PUBLIC_SUPABASE_URL: "y", ROLLOUT_STALE_OK: "on", KEEP: "1" };
  cutDbEnv(env);
  ok("台本: cutDbEnv は表の読みの鍵2つを消し、先読みを止める（ほかは残す）", !("SUPABASE_SERVICE_ROLE_KEY" in env) && !("NEXT_PUBLIC_SUPABASE_URL" in env) && env.ROLLOUT_STALE_OK === "off" && env.KEEP === "1");
  const s = src("scripts/aix-button-tables.ts");
  const mainAt = s.indexOf("async function main()"), cutM = /\n[ \t]+cutDbEnv\(\);\r?\n/.exec(s.slice(mainAt)), cutAt = cutM ? mainAt + cutM.index : -1, impAt = s.indexOf("await import(", mainAt);
  ok("台本: main は cutDbEnv の後に部品を動的に読む（静的な import は node の物と型だけ）", mainAt > 0 && cutAt > mainAt && impAt > cutAt && !/^import (?!type )[^\n]*from "\.\.\/app\//m.test(s) && !/^import (?!type )[^\n]*from "\.\/lib\//m.test(s));
  ok("台本: DB と LLM の口が無い（読み込みと呼び出しの形で見る・注の字は見ない）", !/createClient\(|from "@supabase|import\("@supabase|from "[^"]*(?:llm-cassette|provider|anthropic|openai|deepseek)[^"]*"|import\("[^"]*(?:llm-cassette|provider|anthropic|openai|deepseek)/i.test(s));
  const lib = src("scripts/lib/aix-button-tables.ts");
  ok("部品: import は work-aix-timing・aix-catalog・aix-dict-card・reply-scene だけ（DB・LLM なし）", eq((lib.match(/^import [^\n]* from "([^"]+)";/gm) ?? []).map((l) => l.replace(/^.* from "([^"]+)";$/, "$1")), ["./work-aix-timing", "../../app/lib/aix-catalog", "../../app/lib/aix-dict-card", "../../app/lib/reply-scene"]) && !/createClient|fetch\(/.test(lib));
  ok("部品: 返す時刻の箱は work-aix-timing の delayBucketOf（#1731 C と同じ箱）", /delayBucketOf\(t\.quietH\)/.test(lib) && !/quietH\s*<\s*0\.5/.test(lib));
  const d = mkdtempSync(join(tmpdir(), "w1-688-"));
  const dir = join(d, "full-record"), pin = join(d, "full-record-pin");
  mkdirSync(dir, { recursive: true }); mkdirSync(join(pin, "a"), { recursive: true }); mkdirSync(join(pin, "b"), { recursive: true });
  writeFileSync(join(pin, "a", "turn-pickers.jsonl"), "{}\n"); writeFileSync(join(pin, "b", "turn-pickers.jsonl"), "{}\n");
  utimesSync(join(pin, "a", "turn-pickers.jsonl"), new Date(2026, 0, 1), new Date(2026, 0, 1));
  ok("写し: 同じ置き場に無ければ固定の写しの新しい物", pickersFileOf(d, dir, "") === join(pin, "b", "turn-pickers.jsonl"));
  writeFileSync(join(dir, "turn-pickers.jsonl"), "{}\n");
  ok("写し: 同じ置き場にあればそれ", pickersFileOf(d, dir, "") === join(dir, "turn-pickers.jsonl"));
  ok("写し: 明示した物が無ければ null（勝手に別の物を使わない）", pickersFileOf(d, dir, join(d, "nai.jsonl")) === null);
}

console.log(`aix-button-tables: ${pass} ok / ${fail} ng`);
if (fail) process.exit(1);
