// npx tsx scripts/lib/__tests__/turn-row-kind.test.ts
// 2026-12-28 作業員W2（台帳 #1963 A3・統括役 12/28 18時台「#1963 の作りの案 ④（a）（b）（c）に OK」「本線（お客様の発言への一手）の率には混ぜず、
//   turn=followup／after_other の別の欄で並べてください。鍵が無い行の数は1字も変わらないこと（試験で止める）」）:
//   番の型（actual.turn）の正本 scripts/lib/turn-row-kind と、表（conductor_turn_vectors）を直に読む夜の台本の分け（純関数・作り物の行だけ・本番の DB は読まない）
//   見る物（構造）: 型の読み（鍵なし＝本線・決まった2つの字だけ A3・ほかは読めない）／分けは並びと元の配列を変えない・1行は1つの枝だけ／
//   鍵の欄を外した写しは今の行と JSON の字まで同じ／名簿の A3 の欄（鍵ごと・本線で 0 の鍵・鍵なし・上限）／作った行の守り（悪い入力ごとに理由）／
//   鍵が無い行の数は1字も変わらない（毎朝の点検・読み違いの全部の記録・名簿の行と毎朝の1行: A3 の行を混ぜて分けても本線だけの数と同じ・分けないと変わる＝試験が効く）／
//   A3 の数え（型ごと・記録の番との結び・型の食い違い・記録の対象の番）／状況の空の字は状況なしと同じ文（本番の解剖の下読み）／
//   本番の道（app/）は正本を読まない・本番で表を引く所は match_conductor_focus の2か所だけ・関数は embedding_v2 と focus が空でない行だけ・
//   v2 の作り直しの的は situation_v2 が NULL の行だけ／表を直に読む台本は全部「分けた」「外してよい訳がある」のどれか（新しい読み手は名簿に足すまで落ちる・12/28 19時台に W1 の4本も分けた）
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  A3_KINDS, A3_KIND_JA, A3_V2_FIELDS, TURN_ROW_JSON_PATH, TURN_ROW_KEY, TURN_ROW_SELECT,
  a3ActualOf, a3CountsOf, a3KeyCountsOf, a3NoteOf, a3RowGuardOf, a3TotalOf, splitTurnRows, turnRowKindOf, turnRowKindOfActual, withoutTurn,
} from "../turn-row-kind";
import { SURE_WRITER_SOURCES, a3CheckOf, a3QualityRow, backdataCheckOf, backdataQualityRows, type CheckRow, type OwnerTurn } from "../backdata-check";
import { BACKDATA_VERSION } from "../turn-backdata";
import { misreadRowsOfTurns, type TurnVectorRow } from "../../../app/lib/route-station-misread";
import { buildPressWhys, buildRegistryRows, registryQualityRow, type OwnerTurn as RegOwnerTurn } from "../aix-registry";
import { ROUTE_ALL_TURN_COLS, routeAllTurnsOf } from "../route-misread-all";
import { MAP_TREE_READ_COLS, MAP_TREE_TABLE_COLS, mapTreeRowsOf, mapTreeTableSplitOf, type MapTreeTableRow } from "../../map-tree-build";
import { BOTH_HIT_TABLE_COLS } from "../../map-tree-both-hit";
import { buildMapTree } from "../map-tree";
import { A3_READER_APP_KNOWN, A3_READER_EXEMPT } from "../turn-a3-rows";
import { anatomyPrompt } from "../../../app/lib/takeuchi-anatomy";
import { rolesPrompt } from "../../../app/lib/takeuchi-anatomy-roles";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log(`ok ${n} ${name}`); };
const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const H = 3_600_000, D = 86_400_000;
const T0 = Date.parse("2026-11-01T03:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const same = (a: unknown, b: unknown, msg: string) => assert.equal(JSON.stringify(a), JSON.stringify(b), msg);
const differs = (a: unknown, b: unknown, msg: string) => assert.notEqual(JSON.stringify(a), JSON.stringify(b), msg);

// ── 型の読み ─────────────────────────────────────────
t("型の読み: 鍵なし（null・undefined）＝本線・followup／after_other だけ A3・ほか（空の字・大文字・reply・数・物）は読めない", () => {
  assert.equal(turnRowKindOf(null), "reply");
  assert.equal(turnRowKindOf(undefined), "reply");
  assert.equal(turnRowKindOf("followup"), "followup");
  assert.equal(turnRowKindOf("after_other"), "after_other");
  for (const bad of ["", " ", "FOLLOWUP", "followup ", "reply", "first", 1, 0, true, {}, []]) assert.equal(turnRowKindOf(bad), "unknown", JSON.stringify(bad));
  assert.deepEqual([...A3_KINDS], ["followup", "after_other"]);
  assert.deepEqual(Object.keys(A3_KIND_JA).sort(), [...A3_KINDS].sort());
});

t("actual からの読み: 物でない・配列・鍵が無い＝本線（今までの行は全部本線）・鍵が JSON の null＝本線（actual->>turn も NULL）・決まった字だけ A3", () => {
  for (const a of [null, undefined, "x", 3, [], [{ turn: "followup" }], {}, { shape: "RAT" }, { turn: null }]) assert.equal(turnRowKindOfActual(a), "reply", JSON.stringify(a));
  assert.equal(turnRowKindOfActual({ shape: "AT", turn: "followup" }), "followup");
  assert.equal(turnRowKindOfActual({ turn: "after_other" }), "after_other");
  assert.equal(turnRowKindOfActual({ turn: "" }), "unknown");
  assert.equal(TURN_ROW_KEY, "turn");
  assert.equal(TURN_ROW_SELECT, `${TURN_ROW_KEY}:${TURN_ROW_JSON_PATH}`, "読む列の名と道は同じ鍵");
  assert.equal(TURN_ROW_JSON_PATH, "actual->>turn");
});

t("分け: 並びは元のまま・元の配列を変えない・1行は1つの枝だけ・数は a3CountsOf と同じ", () => {
  const rows = [{ id: 1, turn: null }, { id: 2, turn: "followup" }, { id: 3 }, { id: 4, turn: "after_other" }, { id: 5, turn: "" }, { id: 6, turn: "followup" }, { id: 7, turn: null }];
  const before = JSON.stringify(rows);
  const s = splitTurnRows(rows, (r) => (r as { turn?: unknown }).turn);
  assert.equal(JSON.stringify(rows), before, "元の配列を変えない");
  assert.deepEqual(s.main.map((r) => r.id), [1, 3, 7]);
  assert.deepEqual(s.followup.map((r) => r.id), [2, 6]);
  assert.deepEqual(s.after_other.map((r) => r.id), [4]);
  assert.deepEqual(s.unknown.map((r) => r.id), [5]);
  assert.equal(s.main.length + s.followup.length + s.after_other.length + s.unknown.length, rows.length, "どの行も1つの枝だけ");
  assert.deepEqual(a3CountsOf(s), { followup: 2, after_other: 1, unknown: 1 });
  assert.equal(a3TotalOf(a3CountsOf(s)), 4);
  const none = splitTurnRows([{ id: 1, turn: null }], (r) => r.turn);
  assert.equal(a3TotalOf(a3CountsOf(none)), 0);
});

t("鍵の欄を外した写し: 今の行（鍵を読む前）と JSON の字まで同じ（select の最後に足した列＝鍵の並びも同じ）・元は変えない", () => {
  const old = { source_key: "msg:x", conversation_id: "c", turn_at: iso(T0), route_node: "proposing" };
  const readNow = { ...old, turn: null };
  same(withoutTurn(readNow), old, "外すと今の行と同じ");
  assert.ok("turn" in readNow, "元は変えない");
  same(withoutTurn({ ...old } as typeof old & { turn?: unknown }), old, "鍵の欄が無い行もそのまま"); // 2026-12-28 統括役（束の tsc TS2559・型だけ）: 弱い型 { turn?: unknown } と共通の欄が無いと止まるので型だけ合わせる（中身は turn の無い行のまま）
});

t("出力の字: A3 の行が無ければ空（今の出力と1字も同じ）・あれば型ごとの数・読めない行は 0 なら出さない", () => {
  assert.equal(a3NoteOf({ followup: 0, after_other: 0, unknown: 0 }), "");
  const s = a3NoteOf({ followup: 3, after_other: 1, unknown: 0 });
  assert.ok(s.includes("追客 3") && s.includes("ほかの後 1") && s.includes("#1963") && !s.includes("読めない"), s);
  assert.ok(a3NoteOf({ followup: 0, after_other: 0, unknown: 2 }).includes("読めない 2"));
});

// ── 名簿の A3 の欄 ─────────────────────────────────────────
t("名簿の A3 の欄: 鍵ごとの [追客, ほかの後]（多い順・同じ数は鍵の順）・本線で 0 の鍵・鍵なし・読めない行は鍵に入れない・上限", () => {
  type R = { k: string | null; turn: string | null };
  const rows: R[] = [
    { k: "estimate_sheet", turn: "followup" }, { k: "estimate_sheet", turn: "after_other" }, { k: "estimate_sheet", turn: "followup" },
    { k: "viewing_schedule", turn: "followup" }, { k: " zz_only_a3 ", turn: "after_other" }, { k: "zz_only_a3", turn: "followup" },
    { k: null, turn: "followup" }, { k: "  ", turn: "after_other" }, { k: "estimate_sheet", turn: "" }, { k: "estimate_sheet", turn: null },
  ];
  const s = splitTurnRows(rows, (r) => r.turn);
  const c = a3KeyCountsOf(s, (r) => r.k, new Set(["estimate_sheet", "viewing_schedule"]));
  assert.deepEqual({ followup: c.followup, after_other: c.after_other, unknown: c.unknown }, { followup: 5, after_other: 3, unknown: 1 });
  assert.deepEqual(Object.entries(c.byKey), [["estimate_sheet", [2, 1]], ["zz_only_a3", [1, 1]], ["viewing_schedule", [1, 0]]], "多い順・同じ数は鍵の順・字の前後の空白は外す");
  assert.equal(c.keys, 3);
  assert.equal(c.noKey, 2, "鍵の無い番は鍵に入れず数える");
  assert.deepEqual(c.onlyA3, ["zz_only_a3"], "本線で竹内さんが押していない鍵だけ");
  const capped = a3KeyCountsOf(s, (r) => r.k, new Set<string>(), 2);
  assert.equal(Object.keys(capped.byKey).length, 2);
  assert.equal(capped.keys, 3, "上限でも鍵の種類は全部数える");
  assert.equal(capped.onlyA3.length, 2);
  const empty = a3KeyCountsOf(splitTurnRows(rows.filter((r) => r.turn === null), (r) => r.turn), (r) => r.k, new Set());
  assert.equal(a3TotalOf(empty), 0);
  assert.deepEqual(empty.byKey, {});
});

// ── 作った行の守り ─────────────────────────────────────────
t("作った A3 の行の守り: 守りの形は null・悪い入力（鍵・v2 の欄・focus・embedding_v2・書き手・source_key・v1 の埋め込み）ごとに理由", () => {
  const good = {
    source_key: "msg:0f1e2d3c-4b5a-4968-8776-655443322110", writer: "takeuchi", embedding: [0.1, 0.2],
    actual: a3ActualOf({ shape: "RA" }, "followup"), ...A3_V2_FIELDS,
  };
  assert.equal(a3RowGuardOf(good), null);
  assert.equal(a3RowGuardOf({ ...good, actual: a3ActualOf({}, "after_other") }), null);
  assert.equal(a3RowGuardOf({ ...good, embedding_v2: null }), null, "embedding_v2 は NULL ならよい");
  const bad: Array<[string, Record<string, unknown>]> = [
    ["鍵なし", { ...good, actual: { shape: "RA" } }],
    ["鍵が読めない", { ...good, actual: { turn: "first" } }],
    ["situation_v2 が NULL（v2 の作り直しの的に入る）", { ...good, situation_v2: null }],
    ["situation_v2 に字", { ...good, situation_v2: "状況" }],
    ["focus に字（本番の引きに入る）", { ...good, focus: "重点" }],
    ["embedding_v2 を書く（本番の引きに入る）", { ...good, embedding_v2: [0.3] }],
    ["従業員の番（#2002）", { ...good, writer: "employee" }],
    ["source_key が送信の id でない", { ...good, source_key: "msg:123" }],
    ["source_key が無い", { ...good, source_key: undefined }],
    ["v1 の埋め込みが無い", { ...good, embedding: null }],
  ];
  for (const [name, row] of bad) assert.equal(typeof a3RowGuardOf(row), "string", name);
  const a = { shape: "AT" };
  const b = a3ActualOf(a, "after_other");
  assert.deepEqual(a, { shape: "AT" }, "元の actual は変えない");
  assert.deepEqual(b, { shape: "AT", turn: "after_other" });
  assert.deepEqual(A3_V2_FIELDS, { situation_v2: "", focus: null });
  assert.ok(!("embedding_v2" in A3_V2_FIELDS), "embedding_v2 は書かない");
});

// ── 鍵が無い行の数は1字も変わらない ─────────────────────────────────────────
const SRC = `${BACKDATA_VERSION}|pin:mtest-20261228|sub:v1`;
const convA = "a3aaaa01-0000-0000-0000-000000000001", convB = "a3bbbb02-0000-0000-0000-000000000002";
const crow = (o: Partial<CheckRow> & { source_key: string; turn_at: string }): CheckRow => ({ conversation_id: convA, backdata_at: iso(T0 + 10 * D), backdata_src: SRC, outcome_stage: "open", route_node: "proposing", ...o });
const sure = [...SURE_WRITER_SOURCES][0];
const mainRows = (): CheckRow[] => [
  crow({ source_key: "msg:m1", turn_at: iso(T0), outcome: { at: iso(T0 + 5 * 60_000) } }),
  crow({ source_key: "msg:m2", turn_at: iso(T0 + D), outcome: { at: iso(T0 + D + 5 * 60_000) }, route_node: "interested" }),
  crow({ source_key: "msg:m3", turn_at: iso(T0 + 3 * D), outcome: { at: iso(T0 + 3 * D + 5 * 60_000) }, outcome_stage: "viewing_set" }),
];
type ReadRow = CheckRow & { turn?: string | null };
const a3Rows = (): ReadRow[] => [
  { ...crow({ source_key: "msg:f1", conversation_id: convB, turn_at: iso(T0 + 2 * D), outcome: { at: iso(T0 + 2 * D) }, backdata_src: null, backdata_at: null }), turn: "followup" },
  { ...crow({ source_key: "msg:o1", turn_at: iso(T0 + D + 6 * H), outcome: { at: iso(T0 + D + 6 * H) }, route_node: "pickup" }), turn: "after_other" },
  { ...crow({ source_key: "msg:u1", turn_at: iso(T0 + 4 * D), outcome: { at: iso(T0 + 4 * D) } }), turn: "" },
];
const recTurns = (): OwnerTurn[] => [
  { conv: convA.slice(0, 8), at: iso(T0 + 5 * 60_000 + 30_000), scope: "in", joined: "first", writerSrc: sure, end: "止まった" },
  { conv: convA.slice(0, 8), at: iso(T0 + D + 5 * 60_000), scope: "in", joined: "first", writerSrc: sure, end: "止まった" },
  { conv: convA.slice(0, 8), at: iso(T0 + 3 * D + 5 * 60_000), scope: "in", joined: "first", writerSrc: sure, end: "止まった" },
  { conv: convB.slice(0, 8), at: iso(T0 + 2 * D + 30_000), scope: "in", joined: "followup", writerSrc: sure, end: "止まった" },
  { conv: convA.slice(0, 8), at: iso(T0 + D + 6 * H + 20_000), scope: "in", joined: "after_other", writerSrc: sure, end: "止まった" },
  { conv: convB.slice(0, 8), at: iso(T0 + 6 * D), scope: "in", joined: "followup", writerSrc: sure, end: "止まった" },
  { conv: convB.slice(0, 8), at: iso(T0 + 7 * D), scope: "in", joined: "followup", writerSrc: "guess", end: "止まった" },
];
/** PostgREST の読み: 鍵の無い行も turn は null で付く・A3 の行を間に混ぜる */
const mixedRead = (): ReadRow[] => { const m = mainRows().map((r) => ({ ...r, turn: null })); const a = a3Rows(); return [m[0], a[0], m[1], a[1], m[2], a[2]]; };

t("毎朝の点検: A3 の行を混ぜて読んで分けても、本線の数（backdataCheckOf・backdata:* の行）は本線だけの時と JSON の字まで同じ・分けないと変わる", () => {
  const nowMs = T0 + 11 * D;
  const base = backdataCheckOf({ rows: mainRows(), ownerTurns: recTurns(), deals: new Map(), nowMs });
  const split = splitTurnRows(mixedRead(), (r) => r.turn);
  const got = backdataCheckOf({ rows: split.main.map(withoutTurn), ownerTurns: recTurns(), deals: new Map(), nowMs });
  same(got, base, "本線の数は1字も同じ");
  same(backdataQualityRows(got, "2026-12-28"), backdataQualityRows(base, "2026-12-28"), "毎朝の行も1字も同じ");
  const mutant = backdataCheckOf({ rows: mixedRead().map(withoutTurn), ownerTurns: recTurns(), deals: new Map(), nowMs });
  differs(mutant, base, "分けずに混ぜると数が変わる（この試験が混ぜを止める）");
});

t("A3 の数え: 型ごとの行・記録の番との結び（A3 の行だけで結ぶ）・結んだ番の型が同じか・記録の対象の番（書き手が確かな番だけ）のうち行のある番", () => {
  const a = a3CheckOf(mixedRead(), recTurns());
  assert.deepEqual(a.rows, { followup: 1, after_other: 1, unknown: 1 }, "鍵の無い行は数えない");
  assert.equal(a.linked, 2, "追客とほかの後の行が送信の時刻 ±2分の番に結ぶ（読めない行は近い番が無い）");
  assert.equal(a.sameKind, 2);
  assert.equal(a.otherKind, 0);
  assert.deepEqual(a.turns, { followup: [2, 1], after_other: [1, 1] }, "書き手が確かでない番は数えない");
  const swapped = a3CheckOf(mixedRead().map((r) => (r.turn === "followup" ? { ...r, turn: "after_other" } : r)), recTurns());
  assert.equal(swapped.otherKind, 1, "行の型と番の型が違う＝作りの誤りの印");
  assert.equal(a3CheckOf(mixedRead(), null).turns, null, "記録の無い日は番の数を出さない");
  const q = a3QualityRow(a, "2026-12-28", { filled: 1, fill: { route_node: 2 } });
  assert.ok(q && q.metric === "backdata:a3:rows" && q.value === 3 && q.n === 3 && q.scope === "all");
  assert.equal(a3QualityRow(a3CheckOf(mainRows(), recTurns()), "2026-12-28", null), null, "A3 の行が無い日は書かない（今と1字も同じ）");
});

t("読み違いの全部の記録（台本 route-misread-all の分け routeAllTurnsOf）: A3 の番を混ぜて読んで分けても turns と読み違いの行は本線だけと同じ・A3 は数だけ・分けないと変わる", () => {
  const tv = (conv: string, h: number, o: Partial<TurnVectorRow> = {}): TurnVectorRow => ({ conversation_id: conv, turn_at: iso(T0 + h * H), route_node: "proposing", route_branch: null, act_kind: "reply", aix_type: null, ...o });
  const main = [tv(convA, 1), tv(convA, 5, { act_kind: "aix", aix_type: "estimate_sheet" }), tv(convB, 9, { route_branch: "condition_change" })];
  const readRows = [{ ...main[0], turn: null }, { ...tv(convB, 2, { act_kind: "aix", aix_type: "viewing_schedule" }), turn: "followup" }, { ...main[1], turn: null }, { ...tv(convA, 7), turn: "after_other" }, { ...main[2], turn: null }];
  const sp = splitTurnRows(readRows, (x) => x.turn);
  const r = { turns: sp.main.map(withoutTurn), a3: a3CountsOf(sp) };
  same(r.turns, main, "本線の番は今の読みと1字も同じ（鍵の欄は外す）");
  assert.deepEqual(r.a3, { followup: 1, after_other: 1, unknown: 0 });
  same(misreadRowsOfTurns(r.turns, [], []), misreadRowsOfTurns(main, [], []), "読み違いの行は1字も同じ");
  differs(misreadRowsOfTurns(readRows.map(withoutTurn), [], []), misreadRowsOfTurns(main, [], []), "分けずに混ぜると行が増える");
  // 台本の分け（routeAllTurnsOf）は正本の分けと同じ・読む列は今の6列の後ろに型の列だけ
  same(routeAllTurnsOf(readRows), r, "台本の分けは正本の分けと1字も同じ");
  same(routeAllTurnsOf(main.map((x) => ({ ...x, turn: null }))), { turns: main, a3: { followup: 0, after_other: 0, unknown: 0 } }, "A3 の番が無い晩は今の turns と同じ");
  assert.deepEqual(ROUTE_ALL_TURN_COLS, ["conversation_id", "turn_at", "route_node", "route_branch", "act_kind", "aix_type", TURN_ROW_SELECT]);
});

t("名簿（台本 aix-registry-build の分け）: A3 の番を混ぜて読んで分けても、名簿の行・なぜ・毎朝の1行は本線だけと同じ・分けないと変わる・A3 は鍵ごとの別の欄", () => {
  type V = Omit<RegOwnerTurn, "key" | "sent_at"> & { k: string | null; aix_type: string | null; turn?: string | null };
  const v = (id: string, conv: string, h: number, aix: string, o: Partial<V> = {}): V => ({
    source_key: `msg:${id}`, conversation_id: conv, turn_at: iso(T0 + h * H), k: null, aix_type: aix, route_node: "proposing", route_branch: null, route_substate: null,
    next_customer_kind: null, next_at: null, outcome_stage: "open", ...o,
  });
  // 台本と同じ写し方（aix-registry-build の owner の作り）
  const ownerOf = (vs: ReadonlyArray<V>): RegOwnerTurn[] => vs.map((x) => ({
    source_key: x.source_key, conversation_id: x.conversation_id, turn_at: x.turn_at, sent_at: null, key: x.k ?? x.aix_type,
    route_node: x.route_node, route_branch: x.route_branch, route_substate: x.route_substate, next_customer_kind: x.next_customer_kind, next_at: x.next_at, outcome_stage: x.outcome_stage,
  }));
  const main = [v("r1", convA, 1, "estimate_sheet"), v("r2", convA, 30, "viewing_schedule"), v("r3", convB, 50, "estimate_sheet", { outcome_stage: "applied" })];
  const a3 = [v("a1", convB, 20, "estimate_sheet", { turn: "followup" }), v("a2", convA, 40, "zz_only_a3", { turn: "after_other" }), v("a3", convA, 60, "estimate_sheet", { turn: "" })];
  const mixed = [{ ...main[0], turn: null }, a3[0], { ...main[1], turn: null }, a3[1], { ...main[2], turn: null }, a3[2]];
  const nowMs = T0 + 40 * D;
  const build = (owner: RegOwnerTurn[]) => { const whys = buildPressWhys(owner, new Map(), new Map()); const rows = buildRegistryRows({ staff: [], owner, whys, nowMs }); return { whys, rows, q: registryQualityRow(rows, whys, "2026-12-28") }; };
  const base = build(ownerOf(main));
  const split = splitTurnRows(mixed, (x) => x.turn);
  const got = build(ownerOf(split.main));
  same(got.rows, base.rows, "名簿の行は1字も同じ");
  same(got.whys, base.whys, "なぜの行は1字も同じ");
  same(got.q, base.q, "毎朝の1行は1字も同じ");
  differs(build(ownerOf(mixed)).rows, base.rows, "分けずに混ぜると名簿の数が変わる");
  const c = a3KeyCountsOf(split, (x) => x.k ?? x.aix_type, new Set(ownerOf(split.main).flatMap((o) => (o.key ? [o.key] : []))));
  assert.deepEqual(Object.entries(c.byKey), [["estimate_sheet", [1, 0]], ["zz_only_a3", [0, 1]]]);
  assert.deepEqual(c.onlyA3, ["zz_only_a3"]);
  assert.equal(c.unknown, 1);
});

t("地図の木と逆算の道（台本 map-tree-build・map-tree-routes-cover の分け mapTreeTableSplitOf）: A3 の行を混ぜて読んで分けても、木の行・木は本線だけと同じ・分けないと変わる・読む列は木の列の後ろに型の列だけ", () => {
  const tr = (conv: string, h: number, o: Partial<MapTreeTableRow> = {}): MapTreeTableRow => ({
    conversation_id: conv, turn_at: iso(T0 + h * H), map_version: "m1", route_node: "proposing", scene: "pickup", customer_kind: "question", next_customer_kind: "reply",
    act_kind: "reply", aix_type: null, outcome_stage: "open", outcome: null, direction: null, later: null, ...o,
  });
  const main = [tr(convA, 1), tr(convA, 5, { route_node: "viewing", act_kind: "aix", aix_type: "viewing_schedule" }), tr(convB, 9, { route_node: "applying" })];
  const readRows = [{ ...main[0], turn: null }, { ...tr(convB, 2, { route_node: "searching" }), turn: "followup" }, { ...main[1], turn: null }, { ...tr(convA, 7, { route_node: "viewing" }), turn: "after_other" }, { ...main[2], turn: null }, { ...tr(convA, 8), turn: "x" }];
  const sp = mapTreeTableSplitOf(readRows);
  same(sp.table, main, "木に入れる行は今の読みと1字も同じ（鍵の欄は外す・並びも同じ）");
  assert.deepEqual(sp.a3, { followup: 1, after_other: 1, unknown: 1 });
  const opts = { thinN: 1, thinConvs: 1, mapVersion: "m1", mapFp: "fp" };
  same(buildMapTree(mapTreeRowsOf(sp.table, []).rows, opts), buildMapTree(mapTreeRowsOf(main, []).rows, opts), "木は1字も同じ");
  differs(buildMapTree(mapTreeRowsOf(readRows.map(withoutTurn), []).rows, opts), buildMapTree(mapTreeRowsOf(main, []).rows, opts), "分けずに混ぜると木が変わる＝試験が効く");
  same(mapTreeTableSplitOf(main.map((x) => ({ ...x, turn: null }))), { table: main, a3: { followup: 0, after_other: 0, unknown: 0 } }, "A3 の行が無い晩は今と同じ");
  same(mapTreeTableSplitOf(main.map((x) => ({ ...x }) as typeof x & { turn?: unknown })).table, main, "写しの行（型の欄が無い・昼の --rows）は全部本線");
  assert.deepEqual([...MAP_TREE_READ_COLS], [...MAP_TREE_TABLE_COLS, TURN_ROW_SELECT], "読む列＝木の列＋型の列");
  assert.equal(BOTH_HIT_TABLE_COLS.filter((x) => x === TURN_ROW_SELECT).length, 1, "返信＋AIX の当たりの列に型の列は1回だけ（木の列に足していない）");
});

t("状況の空の字（A3 の行の situation_v2）は、本番の解剖の下読みで状況なしと同じ文", () => {
  const o = { maskedCustomer: "（作り物）お客様の文", maskedBody: "（作り物）こちらの文", scene: "pickup" };
  assert.equal(anatomyPrompt({ ...o, situation: A3_V2_FIELDS.situation_v2 }), anatomyPrompt({ ...o }));
  assert.equal(anatomyPrompt({ ...o, situation: A3_V2_FIELDS.situation_v2 }), anatomyPrompt({ ...o, situation: null }));
  assert.notEqual(anatomyPrompt({ ...o, situation: "（作り物）状況" }), anatomyPrompt({ ...o }), "字があれば文に入る＝試験が効く");
  const r = { maskedCustomer: "（作り物）お客様の文", sentences: ["（作り物）一文目"], scene: "pickup" };
  assert.equal(rolesPrompt({ ...r, situation: A3_V2_FIELDS.situation_v2 }), rolesPrompt({ ...r }));
});

// ── 台本の分けと本番の道（構造） ─────────────────────────────────────────
const SPLIT: Readonly<Record<string, { why: string; marks: string[] }>> = {
  "scripts/map-tree-both-hit.ts": { why: "返信＋AIX の当たり（本線だけ・A3 は数だけ json の a3 へ）", marks: ["TURN_ROW_SELECT] as const", "const table: BothTableRow[] = split.main.map(withoutTurn);", "...(a3TotalOf(a3) ? { a3 } : {})"] },
  "scripts/audit-backdata-daily.ts": { why: "毎朝の点検（本線だけ・A3 は backdata:a3:rows）", marks: ["TURN_ROW_SELECT", "const rows: CheckRow[] = split.main.map(stripTurn);", "backdataCheckOf({ rows, ownerTurns: owner, recordAt, deals, nowMs })", "if (a3Row) q.push(a3Row);"] },
  "scripts/fill-turn-backdata.ts": { why: "バックデータの埋め（既定は本線だけ・--a3 で A3 だけ・読めない行は埋めない）", marks: ["TURN_ROW_SELECT", "(A3 ? [...rowSplit.followup, ...rowSplit.after_other] : rowSplit.main).map(withoutTurn)"] },
  "scripts/rag-vector-compare.ts": { why: "RAG の比べ（本線だけ）", marks: ["${TURN_ROW_SELECT}", "if (turnRowKindOf(x.turn) !== \"reply\") { a3Skip++; continue; }"] },
  // 2026-12-29 作業員W1（#1889・この名簿に落ちたので足した）: RAG ごとの質の晩の読み（本線だけ・A3 は数だけ頭の行に）
  "scripts/audit-rag-quality.ts": { why: "RAG ごとの質の晩の読み（本線だけ・A3 は数だけ頭の行に）", marks: ["${TURN_ROW_SELECT}", "const turnSplit = splitTurnRows(read, (r) => r.turn);", "const all: TurnRow[] = turnSplit.main.map(withoutTurn);", "${a3NoteOf(a3)}"] },
  // W1 の4本（統括役 12/28 19時台「この頭（3dd8a9ea2）から W1 の4本…を分けてください。控えておいた2本の差分も、この頭に当て直してください」）
  "scripts/aix-registry-build.ts": { why: "名簿（本線だけ・A3 は鍵ごとに quality_daily の detail.a3）", marks: ["${TURN_ROW_SELECT}", "const vs2 = vsSplit.main;", "const q = registryQualityRow(rows, whys, day);", "const qOut = a3TotalOf(a3) ? { ...q, detail: { ...q.detail, a3 } } : q;", "writeAixRegistry(sb as unknown as RegistryWriteClient, rows, whys, qOut, builtAt)"] },
  "scripts/lib/route-misread-all.ts": { why: "読み違いと物件ごとの段（本線だけ・A3 は数だけ a3）", marks: ["const sel: string = ROUTE_ALL_TURN_COLS.join(\", \");", "const { turns, a3 } = routeAllTurnsOf(read);"] },
  "scripts/map-tree-build.ts": { why: "地図の木・1行・表 map_tree_nodes（本線だけ・A3 は数だけ出力と json の src）", marks: ["const sel: string = MAP_TREE_READ_COLS.join(\", \");", "const { table, a3 } = mapTreeTableSplitOf(read);", "link, ...(a3TotalOf(a3) ? { a3 } : {}) };"] },
  // A3 の作りの台本（#1963 (b)・2026-12-28）: 本線の下見は本線の行だけで数える・A3 の作りは本線も A3 も表の鍵にする（同じ番を2回入れない）
  "scripts/fill-turn-table-gaps.ts": { why: "表の作り（本線の下見は本線の行だけ・A3 の作りは本線も A3 も鍵にする）", marks: ["`source_key, conversation_id, turn_at, ${TURN_ROW_SELECT}`", "const table: TableRow[] = rowSplit.main.map(withoutTurn);", "const tableKeys = await tableKeysOf(sb, tableAll); // 本線も A3 も（同じ番を2回入れない）", "const grew = count == null ? null : count - tableAll.length;"] },
  "scripts/map-tree-routes-cover.ts": { why: "逆算の道の物差し（木と同じ分け・A3 は数だけ出力と src）", marks: ["const sel: string = MAP_TREE_READ_COLS.join(\", \");", "const { table, a3 } = mapTreeTableSplitOf(read);", "thinConvs, ...(a3TotalOf(a3) ? { a3 } : {}) }"] },
  // 2026-12-29 作業員W1（#2038）: 条件の地図の行の機会の大きさの晩の読み（本線だけ・A3 は数だけ頭の行に）
  "scripts/audit-condition-map-chance.ts": { why: "条件の地図の行の機会の大きさの晩の読み（本線だけ・A3 は数だけ頭の行に）", marks: ["${TURN_ROW_SELECT}", "const turnSplit = splitTurnRows(read, (r) => r.turn);", "turnSplit.main.map(withoutTurn)", "${a3NoteOf(a3)}"] },
  // 2026-12-29 統括役（夕方の束で落ちた所・作業員W1 の ⓪ の鍵の当てはめ ccf9c2011）: 行ごとに型の札 turn を付け、正解の番は本線だけ（scripts/lib/near-key-replay.ts で turn が reply 以外は notMain で外す）・近い番の池は embedding_v2 のある行だけ（A3 の行は v2 を持たない）
  "scripts/near-key-replay.ts": { why: "⓪ の鍵の当てはめ（夜だけ読む・行ごとに型の札 turn・正解の番は本線だけ・A3 は notMain で外す）", marks: ["turn: turnRowKindOfActual(x.actual)", "x.writer !== \"takeuchi\""] },
  // 2026-12-30 作業員W2（#2081 (d)）: 読みの無い古い番の読み直しの確かめの番を選ぶ（夜だけ・本線だけ・A3 は外す・回す時は選んだ本線の番の行だけを読み直す）
  "scripts/grasp-reread.ts": { why: "読み直しの確かめの番の選び（夜だけ・本線だけ・A3 は外す・回す時は選んだ本線の番の行だけを1行ずつ読み直す）", marks: ["TURN_ROW_SELECT].join(\", \")", "splitTurnRows(all, (r) => r.turn).main"] },
  // 2026-12-31 作業員W1（#2003 L2 4段目の晩の数え 307d8f082・この名簿に落ちた・名簿は統括役の物なので統括役が足した）: 元の番の近い行は本線だけ・A3 と読めない型は外す・書くのは手元のファイルだけ
  "scripts/route-fit-night.ts": { why: "#2003 4段目の答えの晩の数え（元の番の近い行は本線だけ・A3 と読めない型は外す・書くのは手元のファイルだけ）", marks: ["${TURN_ROW_SELECT}", "return routeFitTurnOf(data as unknown as RouteFitTurnRow[], t);"] },
  // 2026-12-30 作業員W2（#1965 ① grasp:hit 575579349・be60f0b58・この名簿に落ちた・名簿は統括役の物なので 12/31 に統括役が足した）: 把握の欄ごとの当たり（--hit の時だけ・本線だけ・本線の外は数だけ）
  "scripts/grasp-hit-daily.ts": { why: "把握の欄ごとの当たり（--hit の時だけ・竹内さんの本線の番だけ・本線の外の行は数だけ出す）", marks: ["${TURN_ROW_SELECT}", "const split = splitTurnRows(tv, (r) => r.turn);", "const tally = graspHitTallyOf(split.main.map(graspTurnInOfRow), nowMs);"] },
  // 2027-01-01 作業員W2（#1639 ②・統括役 01/01 03:0x「ほかの読み手と同じ形にしてください…名簿の SPLIT の1行（why と marks）も同じコミットに」）: 取っておく竹内さんの番の選び
  "scripts/st2-holdout-build.ts": { why: "第2の竹内の取っておく番の選び（夜だけ・本線の行だけ・試験の問題のマスの当ても本線の行で・A3 は数だけ出力と置き場の counts.a3 に）", marks: ["select(`${VEC_COLS}, ${TURN_ROW_SELECT}`)", "const vecSplit = splitTurnRows(read, (r) => r.turn);"] },
  // 2027-01-01 統括役（今夜の束で落ちた所・作業員W1 の #2217 外れの層 2ebf67dd4・名簿は統括役の物）: 外れの層の晩の読み（本線の行だけ・A3 は外す）
  // 2027-01-02 統括役（昼の束で落ちた所・作業員W2 の #2247 ② e4f0ccaca・名簿は統括役の物）: 全部の記録の解き直しに竹内さんの組を結ぶ写し（本線の行だけ・A3 は外す）
  "scripts/full-record-solve-shapes.ts": { why: "全部の記録の解き直しの竹内さんの組の写し（--collect の後・本線の行だけ・A3 と読めない型は外す）", marks: ["select(SOLVE_GOLD_TABLE_COLS)", "solveGoldShapesOf(splitTurnRows(rows, (r) => r.turn).main)"] },
  // 2027-01-02 統括役（夜の束で落ちた所・作業員W1 の #2235 ブレイン v2 3caffd9b6）: 場面の割合に番の行を全部使っていたので、訳を書いて外すのではなく本線だけに分けた
  "scripts/lib/st2-brain-load.ts": { why: "第2の竹内のブレイン v2 の材料（場面の割合・その番の行・送信の時刻は本線の行だけ・A3 は数だけ材料の1行の後ろに）", marks: ["next_customer_kind, next_at, ${TURN_ROW_SELECT}`", "const turnSplit = splitTurnRows(tr.data, (r) => r.turn);", "const rows: TurnRow[] = turnSplit.main.map(withoutTurn);"] },
  "scripts/lib/miss-layer-read.ts": { why: "外れの層と連携の切れ目の晩の読み（本線の行だけ・A3 は外す）", marks: ["export const MISS_LAYER_TABLE_SELECT = `conversation_id, turn_at, route_node, scene, customer_kind, act_kind, aix_type, direction, writer, ${TURN_ROW_SELECT}`;", "const sp = splitTurnRows(own, (r) => r.turn);"] },
};
// 外してよい訳と本番の既知は turn-a3-rows の名簿（A3 の行を書く前の守り a3UnsplitReadersOf と同じ1つ・2026-12-28 #1963 (b)）
const EXEMPT: Readonly<Record<string, string>> = A3_READER_EXEMPT;
const APP_KNOWN: Readonly<Record<string, string>> = A3_READER_APP_KNOWN;
const walk = (dir: string, out: string[] = []): string[] => {
  for (const name of readdirSync(join(ROOT, dir))) {
    if (name === "node_modules" || name === "__tests__" || name.startsWith(".")) continue;
    const rel = `${dir}/${name}`;
    const st = statSync(join(ROOT, rel));
    if (st.isDirectory()) walk(rel, out);
    else if (/\.(ts|tsx|mjs|cjs|js)$/.test(name)) out.push(rel);
  }
  return out;
};
const FROM_TABLE = /from\(\s*["'`]conductor_turn_vectors["'`]\s*\)/;

t("表を直に読む所は全部、分けた・外してよい訳がある・本番の既知のどれか（新しい読み手は名簿に足すまで落ちる・W1 の4本も分けた）", () => {
  const readers = [...walk("scripts"), ...walk("app")].filter((f) => FROM_TABLE.test(read(f))).sort();
  const known = new Set([...Object.keys(SPLIT), ...Object.keys(EXEMPT), ...Object.keys(APP_KNOWN)]);
  for (const f of readers) assert.ok(known.has(f), `名簿に無い読み手 ${f}（分けるか、外してよい訳を EXEMPT に書く）`);
  for (const f of [...Object.keys(SPLIT), ...Object.keys(EXEMPT), ...Object.keys(APP_KNOWN)]) assert.ok(readers.includes(f), `名簿の古い行（もう読んでいない）${f}`);
  for (const f of readers) if (f.startsWith("scripts/")) assert.ok(Object.prototype.hasOwnProperty.call(SPLIT, f) || Object.prototype.hasOwnProperty.call(EXEMPT, f), `台本の読み手は分けたか外してよい訳がある ${f}`);
  for (const [f, w] of Object.entries({ ...EXEMPT, ...APP_KNOWN })) assert.ok(w.length > 8, `訳が無い ${f}`);
});

t("分けた台本: 正本の列と分けを使い、本線の数えの呼び出しは今のまま（目印の字が全部ある）", () => {
  for (const [f, { why, marks }] of Object.entries(SPLIT)) {
    const src = read(f);
    assert.ok(why.length > 8, f);
    assert.ok(/from "\.\.?\/(lib\/)?turn-row-kind"/.test(src), `${f} は正本を import する`);
    for (const m of marks) assert.ok(src.includes(m), `${f} に目印が無い: ${m}`);
  }
  const fill = read("scripts/fill-turn-backdata.ts");
  assert.ok(!/rowSplit\.unknown[^;]*\.map\(withoutTurn\)/.test(fill), "読めない行は埋めない");
});

/** app/ の全部のファイルから相対と @/ の import をたどって届くファイル（本番の道で読み込まれ得る物） */
const reachFromApp = (): Set<string> => {
  const exts = [".ts", ".tsx", ".js", ".mjs", "/index.ts", "/index.tsx"];
  const res = (from: string, spec: string): string | null => {
    const base = spec.startsWith("@/") ? join(ROOT, spec.slice(2)) : spec.startsWith(".") ? join(dirname(from), spec) : null;
    if (!base) return null;
    if (existsSync(base) && statSync(base).isFile()) return base;
    for (const e of exts) if (existsSync(base + e)) return base + e;
    return null;
  };
  const q = walk("app").map((f) => join(ROOT, f));
  const seen = new Set<string>(q);
  const re = /(?:import|export)\s[^;]*?from\s+["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|import\s+["']([^"']+)["']/g;
  while (q.length) {
    const f = q.shift()!;
    const s = readFileSync(f, "utf8");
    re.lastIndex = 0;
    for (let m = re.exec(s); m; m = re.exec(s)) {
      const r = res(f, m[1] ?? m[2] ?? m[3]);
      if (r && !seen.has(r)) { seen.add(r); q.push(r); }
    }
  }
  return seen;
};

t("本番の道: app/ から import をたどっても正本と分けた台本の部品に届かない（試験の版の鍵と本番のコードは動かない）・表を引く RPC は match_conductor_focus の2か所だけ・match_conductor_turns の呼び手は 0", () => {
  const app = walk("app");
  for (const f of app) assert.ok(!read(f).includes("turn-row-kind") && !read(f).includes("turn-a3-rows"), `app/ が正本か A3 の作りを読む ${f}`);
  const reach = reachFromApp();
  assert.ok([...reach].some((f) => f.startsWith(join(ROOT, "scripts"))), "たどりが効いている（app/ の cron が読む scripts/lib の部品には届く）");
  for (const f of ["scripts/lib/turn-row-kind.ts", "scripts/lib/backdata-check.ts", "scripts/lib/route-misread-all.ts", "scripts/lib/aix-registry.ts", "scripts/lib/turn-a3-rows.ts"]) assert.ok(!reach.has(join(ROOT, f)), `本番の道から届く ${f}`);
  const focus = app.filter((f) => /rpc\(\s*["'`]match_conductor_focus["'`]/.test(read(f))).sort();
  assert.deepEqual(focus, ["app/lib/conductor-focus-server.ts", "app/lib/conductor-near-opinion-server.ts"]);
  assert.deepEqual(app.filter((f) => /rpc\(\s*["'`]match_conductor_turns["'`]/.test(read(f))), []);
  const near = read("app/lib/conductor-near-opinion-server.ts");
  const nearFrom = near.split("\n").filter((l) => FROM_TABLE.test(l));
  assert.ok(nearFrom.length >= 1 && nearFrom.every((l) => l.includes(".in(\"source_key\", [...keys])")), "近い番の意見は当たりの鍵だけで表を読む");
  const ana = read("app/lib/takeuchi-anatomy-server.ts").split("\n").filter((l) => FROM_TABLE.test(l));
  assert.ok(ana.length >= 1 && ana.every((l) => l.includes(".in(\"source_key\"")), "解剖は送信の鍵だけで表を読む");
});

t("本番の引きの関数は embedding_v2 と focus が空でない行だけ・v2 の作り直しの的は situation_v2 が NULL の行だけ＝A3 の行（v2 なし・focus なし・空の字）は入らない", () => {
  const mig = read("app/api/migrate-schema/route.ts");
  const defs = mig.split("CREATE OR REPLACE FUNCTION match_conductor_focus(").slice(1).map((s) => s.slice(0, s.indexOf("$$;")));
  assert.ok(defs.length >= 1, "関数の定義がある");
  for (const d of defs) assert.ok(/WHERE embedding_v2 IS NOT NULL AND focus IS NOT NULL/.test(d), "本番の引きは v2 と focus のある行だけ");
  const srv = read("app/lib/conductor-turn-vectors-server.ts");
  const fn = srv.slice(srv.indexOf("export async function v2BackfillSendIds"), srv.indexOf("export async function v2BackfillSendIds") + 400);
  assert.ok(fn.includes(".is(\"embedding_v2\", null).is(\"situation_v2\", null)"), "作り直しの的は situation_v2 が NULL の行だけ");
  assert.notEqual(A3_V2_FIELDS.situation_v2, null, "A3 の行の situation_v2 は NULL でない（空の字）");
  assert.equal(A3_V2_FIELDS.focus, null);
});

console.log(`turn-row-kind: ${n} 件 OK`);
