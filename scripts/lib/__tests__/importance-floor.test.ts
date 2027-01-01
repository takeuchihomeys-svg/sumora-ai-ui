// scripts/lib/__tests__/importance-floor.test.ts — 重要度の床（台帳 #2242・KB 47a264e1）
// 実行: npx tsx scripts/lib/__tests__/importance-floor.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BUILT_HEAD_IDLE_DAYS, BUILT_IDLE_DAYS, builtHits, FLOOR_SIZE, FLOOR_TOP, floorHits, floorLedgerLine, floorMoves, floorVerdict, importanceHits, inFloorBand, refIdsOf, type AnsweredQ, type FloorRow } from "../importance-floor";
import { currentKid, mustDoStalls, type MustDoFact, type PillarKid } from "../must-do-pillars";
import { STAGED_SWITCHES } from "../../../app/lib/switch-stage";

let n = 0;
const t = (name: string, fn: () => void) => { try { fn(); n++; } catch (e) { console.error(`NG ${name}`); throw e; } };
const NOW = Date.parse("2027-01-01T12:00:00Z"); // JST 01/01 21:00
const d = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const P = (id: number): FloorRow => ({ id, parent_id: null, pillar_order: null, stage: "building", title: `【絶対・柱${id}】柱`, owner: "統括役" });
const R = (id: number, parent: number | null, order: number | null, stage = "todo", extra: Partial<FloorRow> = {}): FloorRow => ({ id, parent_id: parent, pillar_order: order, stage, title: `行 ${id}`, owner: "作業員W1", progress_at: d(10), ...extra });
const Q = (id: string, days: number, ref: string): AnsweredQ => ({ id, answered_at: d(days), source_ref: ref });
/** 動きを当てた後の行 */
const apply = (rows: FloorRow[], moves: ReturnType<typeof floorMoves>) => rows.map((r) => { const m = moves.find((x) => x.id === r.id); return m ? { ...r, pillar_order: m.to } : r; });
const kidOf = (r: FloorRow): PillarKid => ({ id: r.id, title: String(r.title), stage: r.stage, owner: r.owner ?? null, created_at: d(20), progress_at: r.progress_at ?? null, parent_id: r.parent_id, pillar_order: r.pillar_order });

t("refIdsOf: #番号を重ねずに拾う・6桁は拾わない", () => {
  assert.deepEqual(refIdsOf("台帳 #2236 と #22360・#12 ほか #2236"), [2236, 22360, 12]);
  assert.deepEqual(refIdsOf("#123456 と # 77"), []);
  assert.deepEqual(refIdsOf(null), []);
});
t("帯: -40〜-11 が床・-41 と -10 は外", () => {
  assert.ok(inFloorBand(FLOOR_TOP) && inFloorBand(FLOOR_TOP + FLOOR_SIZE - 1));
  assert.ok(!inFloorBand(FLOOR_TOP - 1) && !inFloorBand(FLOOR_TOP + FLOOR_SIZE) && !inFloorBand(null));
});

const rows0: FloorRow[] = [
  P(1), P(2),
  R(10, 1, 3, "building", { owner: "作業員W2" }), // 柱1 の今（作り中）
  R(11, 1, 135), // 12/28 に答え（#996 型）
  R(12, 1, 280), // 12/27 に答え（#666 型）
  R(13, 1, 5, "done"), // 済み＝入れない
  R(14, 1, 120, "todo", { next_step: "並べ: 後でよい（01/04 から）" }),
  R(15, 1, 7, "testing"), // 試験中だが今ではない
  R(20, 2, 1, "testing"), // 柱2 の今（試験中）
  R(21, 2, 50, "waiting_owner"), // 答えが来たのに竹内さん待ち
  R(22, 2, 9, "todo"), // 作り中の孫を持つ子
  R(23, 22, null, "building", { owner: "作業員W1" }),
  R(24, 22, null, "todo"), // 柱の子の下（孫）に答え
  R(30, null, null, "todo"), // 柱の外に答え
];
const ans0: AnsweredQ[] = [
  Q("aaaaaaaa-1", 4, "台帳 #11（季節の入居時期）"),
  Q("bbbbbbbb-1", 5, "#12"),
  Q("cccccccc-1", 50, "#11 古い答え＝45日の外"),
  Q("dddddddd-1", 3, "#13 #14 #21"),
  Q("eeeeeeee-1", 2, "#24 #30 #1 #10"),
  Q("ffffffff-1", 1, "#12 の続き"), // #12 は一番新しい答えを使う
];

t("floorHits: 45日の外・済み・柱の行そのものは入れない／同じ行は新しい答え／場所（柱の子・その下・柱の外）", () => {
  const h = floorHits(ans0, rows0, NOW);
  assert.deepEqual(h.map((x) => x.id).sort((a, b) => a - b), [10, 11, 12, 14, 21, 24, 30]);
  assert.equal(h.find((x) => x.id === 12)!.qid, "ffffffff");
  assert.equal(h.find((x) => x.id === 11)!.qid, "aaaaaaaa");
  assert.equal(h.find((x) => x.id === 24)!.place, "deeper");
  assert.equal(h.find((x) => x.id === 24)!.via, 22);
  assert.equal(h.find((x) => x.id === 30)!.place, "off_pillar");
  assert.equal(h.find((x) => x.id === 14)!.later, true);
  // 動いた時（10日前）が答え（4日前）より前＝答えの時から数える
  assert.equal(h.find((x) => x.id === 11)!.idleDays, 4);
});

t("floorMoves: 柱の今（作り中・作り中の孫を持つ子・試験中の今）を床の前へ・答えの行を答えの古い順に -40 から・後でよい／試験中／孫／柱の外は動かさない", () => {
  const h = floorHits(ans0, rows0, NOW);
  const m = floorMoves(h, rows0);
  const of = (id: number) => m.find((x) => x.id === id);
  // 柱1: 今 #10（作り中）を前へ。#15 は試験中だが今ではない＝そのまま（床の後ろ）
  assert.deepEqual(of(10), { id: 10, pillar: 1, from: 3, to: FLOOR_TOP - 1, kind: "guard", qid: null, enterBand: false });
  assert.equal(of(15), undefined);
  // 答えの古い順: #12（答え 5日前・ただし一番新しい答えは 1日前）→ 並びは answeredAt＝新しい答えで数える
  assert.equal(of(11)!.to, FLOOR_TOP);
  assert.equal(of(12)!.to, FLOOR_TOP + 1);
  assert.ok(of(11)!.enterBand && of(12)!.enterBand);
  assert.equal(of(14), undefined);
  // 柱2: 今 #20（試験中の今）と #22（作り中の孫 #23 を持つ）を床の前へ・並びの順
  assert.deepEqual([of(20)!.to, of(22)!.to], [FLOOR_TOP - 2, FLOOR_TOP - 1]);
  assert.equal(of(21)!.to, FLOOR_TOP);
  assert.equal(of(23), undefined);
  assert.equal(of(24), undefined);
  assert.equal(of(30), undefined);
});

t("当てた後: 柱の今は変わらない・今と違う作り中の赤（now_mismatch）が出ない・床の行が今の次", () => {
  const h = floorHits(ans0, rows0, NOW);
  const after = apply(rows0, floorMoves(h, rows0));
  const kids = after.filter((r) => r.parent_id === 1 || r.parent_id === 2).filter((r) => !["done", "dropped", "on"].includes(r.stage)).map(kidOf);
  assert.equal(currentKid(kids, 1)!.id, 10);
  assert.equal(currentKid(kids, 2)!.id, 20);
  const second = (p: number) => kids.filter((k) => k.parent_id === p).sort((a, b) => (a.pillar_order ?? 1e9) - (b.pillar_order ?? 1e9))[1].id;
  assert.equal(second(1), 11);
  const fact: MustDoFact = {
    pillars: [1, 2].map((id) => ({ id, title: `【絶対・柱${id}】柱`, owner: "統括役" })),
    kids,
    wip: after.filter((r) => ["building", "testing"].includes(r.stage)).map((r) => ({ id: r.id, title: String(r.title), stage: r.stage, owner: r.owner ?? null, parent_id: r.parent_id, created_at: d(20), progress_at: d(0) })),
    ancestors: [],
  };
  assert.deepEqual(mustDoStalls(fact, NOW).filter((x) => x.kind === "now_mismatch"), []);
});

t("当てた後にもう一度回すと動きは 0（並びが揃っていれば書かない）", () => {
  const h = floorHits(ans0, rows0, NOW);
  const after = apply(rows0, floorMoves(h, rows0));
  assert.deepEqual(floorMoves(floorHits(ans0, after, NOW), after), []);
});

t("手で -41 より前に置いた今は崩さない・床の中の並び替えは帯に入る1行を足さない", () => {
  const rows = [P(1), R(10, 1, -45, "building"), R(11, 1, FLOOR_TOP + 3), R(12, 1, 200)];
  const m = floorMoves(floorHits([Q("a1", 5, "#11"), Q("b1", 4, "#12")], rows, NOW), rows);
  assert.equal(m.find((x) => x.id === 10), undefined);
  assert.deepEqual(m.find((x) => x.id === 11), { id: 11, pillar: 1, from: FLOOR_TOP + 3, to: FLOOR_TOP, kind: "floor", qid: "a1", enterBand: false, source: "answer", idleDays: 5 });
  assert.equal(m.find((x) => x.id === 12)!.enterBand, true);
});

t("帯の中は今の並びの順（手で前に置いた物を崩さない）・同じ並びは答えの古い順・新しく入る物は帯の後ろ", () => {
  const rows = [P(1), R(11, 1, 1), R(12, 1, 150), R(13, 1, 1), R(14, 1, FLOOR_TOP)];
  const m = floorMoves(floorHits([Q("a1", 2, "#11"), Q("b1", 20, "#12"), Q("c1", 9, "#13"), Q("d1", 1, "#14")], rows, NOW), rows);
  const to = (id: number) => m.find((x) => x.id === id)?.to ?? rows.find((r) => r.id === id)!.pillar_order;
  assert.deepEqual([14, 13, 11, 12].map(to), [FLOOR_TOP, FLOOR_TOP + 1, FLOOR_TOP + 2, FLOOR_TOP + 3]);
});

t("帯からあふれた物は帯の最後に置く（FLOOR_SIZE を越えても帯の外に出さない）", () => {
  const rows: FloorRow[] = [P(1)];
  const ans: AnsweredQ[] = [];
  for (let i = 0; i < FLOOR_SIZE + 3; i++) { rows.push(R(100 + i, 1, 500 + i)); ans.push(Q(`q${i}`, 40 - i, `#${100 + i}`)); }
  const m = floorMoves(floorHits(ans, rows, NOW), rows);
  assert.equal(m.length, FLOOR_SIZE + 3);
  assert.ok(m.every((x) => inFloorBand(x.to)));
  assert.equal(Math.max(...m.map((x) => x.to)), FLOOR_TOP + FLOOR_SIZE - 1);
});

t("floorVerdict: 読めない＝？・行なし＝緑", () => {
  assert.equal(floorVerdict(null).state, "unknown");
  assert.equal(floorVerdict([]).state, "ok");
});

t("floorVerdict（当てる前の実物の形）: 竹内さん待ち・孫・柱の外・帯の外が沈み・後でよいは数えない", () => {
  const v = floorVerdict(floorHits(ans0, rows0, NOW));
  assert.equal(v.state, "bad");
  assert.deepEqual(v.sunk.map((x) => x.id).sort((a, b) => a - b), [11, 12, 21, 24, 30]);
  assert.match(v.why, /#21（waiting_owner・作業員W1・答え dddddddd から 3日・答えが来たのに竹内さん待ち）/);
  assert.match(v.why, /柱の子 #22 の下＝床に置けない/);
  assert.doesNotMatch(v.why, /#14/);
});

t("floorVerdict（当てた後）: 柱の床の先頭だけが日数で赤になる・先頭でない行は待ちとして数えない", () => {
  const rows = [P(1), R(10, 1, -41, "building"), R(11, 1, FLOOR_TOP), R(12, 1, FLOOR_TOP + 1)];
  const fresh = floorVerdict(floorHits([Q("a1", 2, "#11"), Q("b1", 9, "#12")], rows, NOW));
  assert.equal(fresh.state, "ok", fresh.why);
  const stale = floorVerdict(floorHits([Q("a1", 3, "#11"), Q("b1", 9, "#12")], rows, NOW));
  assert.equal(stale.state, "bad");
  assert.deepEqual(stale.sunk.map((x) => x.id), [11]);
  assert.match(stale.why, /柱の床の先頭が 3日動かない/);
  // 先頭が答えの後に動いた（進みが答えより新しい）＝その日から数える
  const moved = [P(1), R(11, 1, FLOOR_TOP, "todo", { progress_at: d(1) })];
  assert.equal(floorVerdict(floorHits([Q("a1", 5, "#11")], moved, NOW)).state, "ok");
});

t("台帳の1行: 問い・柱・並びの前後・KB を書く", () => {
  const line = floorLedgerLine({ id: 996, pillar: 1783, from: 135, to: FLOOR_TOP, kind: "floor", qid: "57602ba9", enterBand: true }, "01/01 21:30");
  assert.equal(line, `[01/01 21:30 並べの床] 竹内さんが答えた問い 57602ba9 が指す行＝柱 #1783 の床の帯へ（並び 135 → ${FLOOR_TOP}・柱の今のすぐ後ろ）。答えを本番に届けるまで前に置く（KB 47a264e1）`);
});

// ── 2つ目の組＝作って止まった行（#2246・KB d9a37376）──
const C = { commits: ["abc1234"] };
const rowsB: FloorRow[] = [
  P(1), P(2),
  R(10, 1, 3, "building"), // 柱1 の今
  R(11, 1, 135), // 竹内さんが答えた行
  R(40, 1, 60, "built_off", { ...C, progress_at: d(5) }), // 作って5日動かない
  R(41, 1, 20, "built_off", { ...C, progress_at: d(8) }), // 作って8日・並びが前
  R(42, 1, 70, "built_off", { commits: [], progress_at: d(9) }), // コミットなし＝作った証拠なし
  R(43, 1, 80, "built_off", { ...C, progress_at: d(2) }), // 2日＝まだ床に入れない
  R(44, 1, 90, "built_off", { ...C, progress_at: d(5), next_step: "並べ: 後でよい（01/10 の試験の後）" }),
  R(45, 1, 95, "testing", { ...C, progress_at: d(9) }), // 試験中＝係が進める
  R(46, 1, 100, "built_off", { ...C, progress_at: d(9) }), // 竹内さんの答えも指す＝答えの組だけ
  R(47, 10, null, "built_off", { ...C, progress_at: d(9) }), // 柱の子の下
  R(48, null, null, "built_off", { ...C, progress_at: d(9) }), // 柱の外
  R(49, 1, 30, "built_off", { ...C, progress_at: null, updated_at: d(4) }), // 進みが無い行は updated_at
  R(50, 2, 1, "testing"), // 柱2 の今（試験中）
  R(51, 2, 40, "built_off", { commits: ["x1", " ", "x2"], progress_at: d(4) }),
];
const ansB = [Q("a1", 4, "#11"), Q("b1", 3, "#46")];

t("builtHits: built_off・コミットあり・3日以上だけ／答えた行と重なれば答えの組だけ／場所と日数とコミットの数", () => {
  const h = importanceHits(ansB, rowsB, NOW);
  assert.deepEqual(h.filter((x) => x.source === "answer").map((x) => x.id), [11, 46]);
  const b = h.filter((x) => x.source === "built");
  assert.deepEqual(b.map((x) => x.id), [41, 49, 40, 44, 47, 51, 48]); // 柱→並び→番号（柱の外は最後）
  assert.ok(b.every((x) => x.qid === null && x.answeredAt === null));
  assert.equal(b.find((x) => x.id === 49)!.idleDays, 4);
  assert.equal(b.find((x) => x.id === 51)!.commits, 2);
  assert.equal(b.find((x) => x.id === 47)!.place, "deeper");
  assert.equal(b.find((x) => x.id === 47)!.via, 10);
  assert.equal(b.find((x) => x.id === 48)!.place, "off_pillar");
  assert.equal(b.find((x) => x.id === 44)!.later, true);
  assert.ok(builtHits(rowsB, NOW).some((x) => x.id === 46), "skip が無ければ答えた行も拾う");
  assert.equal(BUILT_HEAD_IDLE_DAYS, BUILT_IDLE_DAYS + 3);
});

t("floorMoves（2つの組）: 今を前へ→答えた行→作って止まった行（組の中は並びの順）・後でよい／試験中／孫／柱の外は動かさない", () => {
  const m = floorMoves(importanceHits(ansB, rowsB, NOW), rowsB);
  const to = (id: number) => m.find((x) => x.id === id)?.to;
  assert.equal(to(10), FLOOR_TOP - 1);
  assert.deepEqual([46, 11, 41, 49, 40].map(to), [FLOOR_TOP, FLOOR_TOP + 1, FLOOR_TOP + 2, FLOOR_TOP + 3, FLOOR_TOP + 4]);
  assert.deepEqual([50, 51].map(to), [FLOOR_TOP - 1, FLOOR_TOP]);
  for (const id of [42, 43, 44, 45, 47, 48]) assert.equal(to(id), undefined, `#${id} は動かさない`);
  const b = m.find((x) => x.id === 41)!;
  assert.deepEqual({ source: b.source, idleDays: b.idleDays, commits: b.commits, enterBand: b.enterBand, qid: b.qid }, { source: "built", idleDays: 8, commits: 1, enterBand: true, qid: null });
});

t("当てた後（2つの組）: 柱の今は変わらない・now_mismatch が出ない・もう一度回すと動き 0", () => {
  const after = apply(rowsB, floorMoves(importanceHits(ansB, rowsB, NOW), rowsB));
  const kids = after.filter((r) => r.parent_id === 1 || r.parent_id === 2).filter((r) => !["done", "dropped", "on"].includes(r.stage)).map(kidOf);
  assert.equal(currentKid(kids, 1)!.id, 10);
  assert.equal(currentKid(kids, 2)!.id, 50);
  const fact: MustDoFact = {
    pillars: [1, 2].map((id) => ({ id, title: `【絶対・柱${id}】柱`, owner: "統括役" })),
    kids,
    wip: after.filter((r) => ["building", "testing"].includes(r.stage)).map((r) => ({ id: r.id, title: String(r.title), stage: r.stage, owner: r.owner ?? null, parent_id: r.parent_id, created_at: d(20), progress_at: d(0) })),
    ancestors: [],
  };
  assert.deepEqual(mustDoStalls(fact, NOW).filter((x) => x.kind === "now_mismatch"), []);
  assert.deepEqual(floorMoves(importanceHits(ansB, after, NOW), after), []);
});

t("floorVerdict（2つの組・当てる前）: 帯の外・孫・柱の外の作って止まった行も沈み・後でよいは数えない・数を文に出す", () => {
  const v = floorVerdict(importanceHits(ansB, rowsB, NOW));
  assert.equal(v.state, "bad");
  for (const id of [40, 41, 47, 48, 49, 51]) assert.ok(v.sunk.some((x) => x.id === id), `#${id} は沈み`);
  assert.ok(!v.sunk.some((x) => x.id === 44));
  assert.match(v.why, /作って止まった行 6本（作ったまま off・コミットあり・3日以上動かない・柱の子 4）/);
  assert.match(v.why, /#47（built_off・作業員W1・作って 9日動かない・柱の子 #10 の下＝床に置けない）/);
});

t("floorVerdict（2つの組・当てた後）: 作って止まった行が先頭の柱は床に入って3日（6日）で赤・答えた行の後ろの作って止まった行は先頭でない", () => {
  const only = (days: number) => [P(2), R(50, 2, FLOOR_TOP - 1, "testing"), R(51, 2, FLOOR_TOP, "built_off", { ...C, progress_at: d(days) })];
  assert.equal(floorVerdict(importanceHits([], only(5), NOW)).state, "ok");
  const stale = floorVerdict(importanceHits([], only(6), NOW));
  assert.equal(stale.state, "bad");
  assert.match(stale.why, /#51（built_off・作業員W1・作って 6日動かない・柱の床の先頭が 6日動かない）/);
  const behind = [P(1), R(11, 1, FLOOR_TOP, "todo", { progress_at: d(1) }), R(40, 1, FLOOR_TOP + 1, "built_off", { ...C, progress_at: d(20) })];
  assert.equal(floorVerdict(importanceHits([Q("a1", 1, "#11")], behind, NOW)).state, "ok");
  assert.equal(floorVerdict([]).why, "竹内さんが答えた問いが指す開いた行も、作って止まった行も無い");
});

t("台帳の1行（作って止まった行）: 日数・コミット・柱・並びの前後・KB d9a37376", () => {
  const line = floorLedgerLine({ id: 1221, pillar: 1777, from: 60, to: FLOOR_TOP + 2, kind: "floor", qid: null, enterBand: true, source: "built", idleDays: 8, commits: 3 }, "01/02 00:13");
  assert.equal(line, `[01/02 00:13 並べの床] 作ったまま off で 8日動かない行（コミット 3）＝柱 #1777 の床の帯へ（並び 60 → ${FLOOR_TOP + 2}・柱の今と竹内さんが答えた行の後ろ）。本番で使われて効くまで前に置く（KB d9a37376）`);
});

t("つなぎ: 並べの台本が2つの組（importanceHits）で床を作り、台帳の commits と updated_at を読む", () => {
  const src = readFileSync(join(__dirname, "..", "pillar-rank-run.ts"), "utf8");
  assert.match(src, /floorMoves\(importanceHits\(a, inp\.rows, now\), inp\.rows\)/);
  assert.match(src, /return a \? importanceHits\(a, inp\.rows, nowMs\) : null;/);
  assert.match(src, /select\("id,title,origin,stage,parent_id,pillar_order,created_at,next_step,kb_ids,owner,progress_at,updated_at,commits"\)/);
});

t("スイッチ IMPORTANCE_FLOOR は段の名簿に既定 all で載っている", () => {
  const s = STAGED_SWITCHES.find((x) => x.name === "IMPORTANCE_FLOOR");
  assert.ok(s);
  assert.deepEqual(s!.defaultStage, { kind: "all" });
});

console.log(`ok ${n}`);
