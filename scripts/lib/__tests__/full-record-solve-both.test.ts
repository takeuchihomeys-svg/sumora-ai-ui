// npx tsx scripts/lib/__tests__/full-record-solve-both.test.ts
// 2027-01-02 作業員W2（台帳 #2247 ②④・統括役 01/01 22時台）: 解き直しの返信＋AIX の組の当たり（純関数・作り物の番だけ・本番の DB は読まない）
//   見る物（構造）: 竹内さんの組は表の本線の行（writer=takeuchi・鍵 turn なし）を 頭8字｜turn_at の ms で結ぶ（map-tree-both-hit の鍵・型の読みと同じ）／
//   解き直しの番は送信の前の通を遡った お客様の束の最初の通 で結ぶ（表の作り手 conductor-turn-vectors-server と同じ決まり・作り手の手順を作り物の通で並べて同じ時刻になる）／
//   時刻の書き方が違っても同じ ms なら結ぶ／数えない訳は番ごとに1つで、足すと行の数になる（訳ごとに1つずつ当たる作り物）／
//   外れの段は1つ（判断→AIX は後→種類→役目）・段の数と当たりを足すと数えた番／役目の鍵は map-tree-both-hit の関数そのもの（写していない）／
//   2段の約束で果たす番は判断が合い AIX は後（見張りの two_stage_fulfilled と同じ組＝realmiss-table の fulfilCodeOf）／
//   no_plan を3つ（記録なし・組なし・読めない字）に分ける／エ・迷うは外れにせず数える・イ・ウは組の中の場所が分からない訳で数える／
//   追客の切れ（同じ表の行＝gold.shapeKey に2つ）は先の番だけ／1行に会話 id と本文が出ない／入力を書き換えない／
//   同じ問題の DeepSeek と OpenAI の並び: 両方が解いた番だけ・送り先の札で分ける・種類ごとの 答えの一致と組の当たりが solveBothOf と同じ数え
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { bothRoleKeyOf, bothRolesOf, bothRowKeyOf, bothShapeOf } from "../map-tree-both-hit";
import { bothShapesOf } from "../../map-tree-both-hit";
import { APPLY_DOCS_PREV, applyDocsPrevOf } from "../../../app/lib/conductor-turn-vectors";
import {
  SOLVE_BOTH_RULE, SOLVE_BOTH_SKIPS, SOLVE_BOTH_SKIP_JA, solveBothLineOf, solveBothOf, solveBothRowKeyOf, solveGoldShapeOf, solveGoldShapesOf,
  SOLVE_GOLD_TABLE_COLS, SOLVE_SHAPES_VERSION, parseSolveShapesFile, solveGoldShapeLineOf, solveShapesFileBodyOf, solveShapesFileOf,
  SOLVE_BURST_PREV, solveBurstFirstOf, solveItemShapeOf, solveBothPairOf, solveBothPairLinesOf, solvePairKindOf,
  solveTmOfTrace, solveTmTrackedOf, type SolveBothRow, type SolveBothSkip, type SolveGoldShape, type SolveTableRow,
} from "../full-record-solve-both";
import type { SolveRow } from "../full-record-solve";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };

const C1 = "aaaa1111-0000-4000-8000-000000000001", C2 = "bbbb2222-0000-4000-8000-000000000002";
const AT1 = "2026-12-01T01:00:00.000Z", AT2 = "2026-12-02T03:00:00.000Z";

t("表の行 → 鍵ごとの組: 竹内さん本人の本線の行だけ・同じ鍵は先の行・空の型は null・一手は3つだけ", () => {
  const rows: SolveTableRow[] = [
    { conversation_id: C1, turn_at: AT1, act_kind: "both", writer: "takeuchi", shape: "RA", turn: null },
    { conversation_id: C1, turn_at: AT1, act_kind: "aix", writer: "takeuchi", shape: "A", turn: null },
    { conversation_id: C1, turn_at: AT2, act_kind: "both", writer: "employee", shape: "RA" },
    { conversation_id: C2, turn_at: AT1, act_kind: "both", writer: "takeuchi", shape: "AR", turn: "followup" },
    { conversation_id: C2, turn_at: AT2, act_kind: "zzz", writer: "takeuchi", shape: "  ", turn: undefined },
  ];
  const m = solveGoldShapesOf(rows);
  assert.equal(m.size, 2);
  assert.deepEqual(m.get(bothRowKeyOf(C1.slice(0, 8), Date.parse(AT1))), { shape: "RA", move: "both" });
  assert.deepEqual(m.get(bothRowKeyOf(C2.slice(0, 8), Date.parse(AT2))), { shape: null, move: null });
  // 本線の行だけなら map-tree-both-hit の bothShapesOf と同じ鍵・同じ型（A3 の行は向こうでは splitTurnRows で先に外す）
  const main = rows.filter((r) => r.turn == null);
  const mb = bothShapesOf(main.map((r) => ({ ...r, conv: undefined } as never)));
  for (const [k, v] of m) assert.equal(bothShapeOf(mb.get(k)), bothShapeOf(v.shape), k);
  assert.equal(solveBothRowKeyOf(C1, AT1), bothRowKeyOf(C1.slice(0, 8), Date.parse(AT1)));
  assert.equal(solveBothRowKeyOf(C1, "読めない"), null);
});

t("お客様の束の最初の通: 送信の前の通（新しい順）の先頭から続くお客様の通の一番古い物・先頭がこちら・空は null・遡るのは表の作り手と同じ12通", () => {
  const m = (sender: string, min: number) => ({ sender, created_at: new Date(Date.parse("2026-12-01T00:00:00Z") + min * 60_000).toISOString() });
  assert.equal(SOLVE_BURST_PREV, APPLY_DOCS_PREV);
  assert.equal(solveBurstFirstOf([m("customer", 30), m("customer", 20), m("staff", 10), m("customer", 5)]), m("customer", 20).created_at);
  assert.equal(solveBurstFirstOf([m("customer", 30)]), m("customer", 30).created_at);
  assert.equal(solveBurstFirstOf([m("staff", 30), m("customer", 20)]), null, "追客・他の人の後の切れ＝表の本線の行が無い");
  assert.equal(solveBurstFirstOf([]), null);
  const many = Array.from({ length: 15 }, (_, i) => m("customer", 100 - i));
  assert.equal(solveBurstFirstOf(many), many[SOLVE_BURST_PREV - 1].created_at, "12通より前は遡らない（作り手と同じ）");
});

t("表の作り手の手順（applyDocsPrevOf→新しい順→先頭から続くお客様の通の最後）と同じ時刻になる（作り物の通の並び 200通り）", () => {
  let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let c = 0; c < 200; c++) {
    const asc = Array.from({ length: 1 + Math.floor(rnd() * 20) }, (_, i) => ({ sender: rnd() < 0.6 ? "customer" : "staff", created_at: new Date(Date.parse("2026-12-01T00:00:00Z") + i * 60_000).toISOString() }));
    const sendAt = new Date(Date.parse("2026-12-01T00:00:00Z") + asc.length * 60_000).toISOString();
    const pv = applyDocsPrevOf(asc, sendAt).reverse();
    const turn: typeof asc = []; for (const x of pv) { if (x.sender !== "customer") break; turn.push(x); }
    const server = pv.length && pv[0].sender === "customer" ? turn[turn.length - 1].created_at : null; // conductor-turn-vectors-server の turnAt（作らない番は null）
    const newestFirst = [...asc].filter((x) => x.created_at < sendAt).reverse().slice(0, SOLVE_BURST_PREV); // 写しの台本の読み（lt(at)・新しい順・12通）
    assert.equal(solveBurstFirstOf(newestFirst), server, String(c));
  }
});

t("番 → 表の組: 束の最初の通で表の鍵に結ぶ（書き方が違っても同じ ms）・結んだ表の鍵を持つ・結べない番は null の組と鍵 null／写しは番の鍵で引く", () => {
  const m = solveGoldShapesOf([{ conversation_id: C1, turn_at: "2026-12-01T01:00:00+00:00", act_kind: "both", writer: "takeuchi", shape: "RAT" }]);
  assert.deepEqual(solveItemShapeOf({ conv: C1.slice(0, 8) }, AT1, m), { shape: "RAT", move: "both", key: bothRowKeyOf(C1.slice(0, 8), Date.parse(AT1)) });
  assert.deepEqual(solveItemShapeOf({ conv: C1.slice(0, 8) }, "2026-12-01T01:00:00.001Z", m), { shape: null, move: null, key: null });
  assert.deepEqual(solveItemShapeOf({ conv: C2.slice(0, 8) }, AT1, m), { shape: null, move: null, key: null });
  assert.deepEqual(solveItemShapeOf({ conv: C1.slice(0, 8) }, null, m), { shape: null, move: null, key: null, why: "no_burst" }, "送信の直前がお客様の通でない番は訳つき");
  const by = new Map<string, SolveGoldShape>([["aaaa1111|x", { shape: "RA", move: "both", key: "aaaa1111|1" }]]);
  assert.deepEqual(solveGoldShapeOf({ key: "aaaa1111|x" }, by), { shape: "RA", move: "both", key: "aaaa1111|1" });
  assert.deepEqual(solveGoldShapeOf({ key: "aaaa1111|y" }, by), { shape: null, move: null, key: null });
});

t("答案の trace の組の字: 字だけ・空は null／回が組を記録しているか（1行でもあれば記録あり）", () => {
  assert.equal(solveTmOfTrace({ two_message_plan_digest: " reply_first:R>A " }), "reply_first:R>A");
  assert.equal(solveTmOfTrace({ two_message_plan_digest: "" }), null);
  assert.equal(solveTmOfTrace({ two_message_plan_digest: 3 }), null);
  assert.equal(solveTmOfTrace(null), null);
  assert.equal(solveTmTrackedOf([{ trace: {} }, { trace: { two_message_plan_digest: "single:A" } }]), true);
  assert.equal(solveTmTrackedOf([{ trace: { zc: 1 } }, {}]), false);
});

// 作り物の行（会話の頭8字・番の時刻・正解・答案）
let seq = 0;
const row = (o: { gold?: Partial<SolveBothRow["gold"]> | null; brain?: SolveBothRow["brain"]; blocked?: string[] | null; conv?: string; key?: string }): SolveBothRow => {
  seq++;
  const conv = o.conv ?? `c${String(seq).padStart(7, "0")}`;
  const at = new Date(Date.parse("2026-12-10T00:00:00Z") + seq * 60_000).toISOString();
  const gold = o.gold === null ? { route: "aix" as const, kind: "property_check_result" } : { route: "aix" as const, kind: "property_check_result", shape: "RA", move: "both" as const, shapeKey: `${conv}|${Date.parse(at)}`, ...(o.gold ?? {}) };
  return { key: o.key ?? `${conv}|${at}`, conv, gold, brain: o.brain === undefined ? { codes: ["AIX:property_check_result"], tm: "reply_first:R>A" } : o.brain, blocked: o.blocked ?? null };
};

t("外れの段は1つ・順は 判断→AIX は後→種類→役目（2段の約束で果たす番は判断が合い AIX は後）", () => {
  const hit = row({});
  const role = row({ brain: { codes: ["AIX:property_check_result"], tm: "aix_first:A>R" } });
  const kind = row({ brain: { codes: ["AIX:estimate_sheet"], tm: "reply_first:R>A" } });
  const two = row({ brain: { codes: ["2段:check"], tm: "single:R" } });
  const judge = row({ brain: { codes: ["返信"], tm: "single:R" } });
  const judgeOther = row({ gold: { kind: "viewing_invite" }, brain: { codes: ["2段:check"], tm: "single:R" } }); // 内覧の AIX は2段の約束で果たさない＝判断の外れ
  const s = solveBothOf([hit, role, kind, two, judge, judgeOther]);
  const by = new Map(s.turns.map((x) => [x.key, x]));
  assert.equal(by.get(hit.key)!.hit, true);
  assert.equal(by.get(role.key)!.stage, "role");
  assert.equal(by.get(kind.key)!.stage, "kind");
  assert.equal(by.get(kind.key)!.role, null, "種類で外れた番は役目を数えない");
  assert.equal(by.get(two.key)!.stage, "two_stage");
  assert.equal(by.get(two.key)!.judge, true);
  assert.equal(by.get(judge.key)!.stage, "judge");
  assert.equal(by.get(judgeOther.key)!.stage, "judge");
  assert.equal(s.measured, 6);
  assert.equal(s.hit + s.stage.judge + s.stage.two_stage + s.stage.kind + s.stage.role, s.measured);
  assert.deepEqual(s.pairs, { "pre→post": 1 });
  assert.equal(Object.keys(s.kindMiss).length, 1);
  assert.deepEqual(s.tk.pre, [6, 1]);
});

t("物件の族は同じ扱い（codeMatches）・種類の分からない AIX（kind null）は種類の外れにしない", () => {
  const fam = row({ gold: { kind: "property_send" }, brain: { codes: ["AIX:property_recommendation", "AIX:物件", "AIX"], tm: "reply_first:R>A" } }); // brainPathCode の形（種類・族・AIX）
  const unk = row({ gold: { kind: null }, brain: { codes: ["AIX:estimate_sheet"], tm: "reply_first:R>A" } });
  const rep = row({ gold: { route: "reply", kind: "invite_viewing" }, brain: { codes: ["AIX:viewing_invite"], tm: "reply_first:R>A" } });
  const s = solveBothOf([fam, unk, rep]);
  assert.deepEqual(s.turns.map((x) => [x.kind, x.hit]), [[true, true], [null, true], [null, true]]);
});

t("役目の鍵は map-tree-both-hit の関数そのもの（竹内さんの型とブレインの tm を同じ関数で）・AIX だけの組は none", () => {
  for (const [shape, tm] of [["RAT", "three:R>A>T"], ["AT", "single:A>T"], ["AR", "aix_first:A>R"], ["A", "single:A"], ["RAR", "three:R>A>R"]] as const) {
    const s = solveBothOf([row({ gold: { shape }, brain: { codes: ["AIX:property_check_result"], tm } })]);
    assert.equal(s.turns[0].tk, bothRoleKeyOf(bothRolesOf(bothShapeOf(shape))), shape);
    assert.equal(s.turns[0].br, bothRoleKeyOf(bothRolesOf(bothShapeOf(tm))), tm);
    assert.equal(s.turns[0].hit, true, shape);
  }
  assert.equal(solveBothOf([row({ gold: { shape: "A" }, brain: { codes: ["AIX:property_check_result"], tm: "single:A" } })]).turns[0].tk, "none");
  const src = readFileSync(join(__dirname, "..", "full-record-solve-both.ts"), "utf8");
  assert.ok(/from "\.\/map-tree-both-hit"/.test(src) && !/"pre"\s*\|\s*"tpl"/.test(src), "役目の分け方を写さない");
  assert.ok(/fulfilCodeOf/.test(src) && /from "\.\/realmiss-table"/.test(src), "2段の約束の組は見張りと同じ正本から");
});

t("数えない訳: 訳ごとに1つずつ当たり、足すと行の数（番ごとに1つ・見る順のとおり）", () => {
  const want = new Map<SolveBothSkip, SolveBothRow>();
  const labels = new Map<string, string>();
  want.set("no_lookup", row({ gold: null }));
  const first = row({ conv: "dup00001", gold: { shapeKey: "dup00001|1" }, key: "dup00001|2026-12-20T00:05:00.000Z" });
  want.set("same_turn", row({ conv: "dup00001", gold: { shapeKey: "dup00001|1" }, key: "dup00001|2026-12-20T05:00:00.000Z" }));
  want.set("no_cust_turn", row({ gold: { shape: null, move: null, shapeKey: null, shapeWhy: "no_burst" } }));
  want.set("no_row", row({ gold: { shape: null, move: null } }));
  want.set("not_both", row({ gold: { move: "aix", shape: "A" } }));
  want.set("no_shape", row({ gold: { shape: null } }));
  want.set("shape_no_aix", row({ gold: { shape: "R" } }));
  const e = row({}); labels.set(e.key, "エ"); want.set("now_unmapped", e);
  const torn = row({}); labels.set(torn.key, "迷う");
  const i = row({}); labels.set(i.key, "イ"); want.set("now_shape_unmapped", i);
  want.set("no_answer", row({ brain: null }));
  want.set("blocked", row({ blocked: ["brain_core"] }));
  want.set("no_tm_record", row({ brain: { codes: ["AIX:property_check_result"] } }));
  want.set("no_tm", row({ brain: { codes: ["AIX:property_check_result"], tm: null } }));
  want.set("tm_bad", row({ brain: { codes: ["AIX:property_check_result"], tm: "x:R>A" } }));
  want.set("plan_route_mismatch", row({ brain: { codes: ["返信"], tm: "reply_first:R>A" } }));
  assert.deepEqual([...want.keys()].sort(), [...SOLVE_BOTH_SKIPS].sort(), "訳ごとに作り物が1つ");
  const okBlock = row({ blocked: ["aix_desk"] }); // AIX の相談だけ止めた番は数える（ブレインの段は出ている）
  const rows = [first, ...want.values(), torn, okBlock];
  const s = solveBothOf(rows, labels);
  for (const k of SOLVE_BOTH_SKIPS) assert.equal(s.skipped[k], k === "now_unmapped" ? 2 : 1, k);
  assert.equal(s.measured, 2);
  assert.equal(Object.values(s.skipped).reduce((a, b) => a + (b ?? 0), 0) + s.measured, rows.length);
  for (const [k, r] of want) assert.deepEqual(solveBothOf([r], labels).skipped, k === "same_turn" ? {} : { [k]: 1 }, k); // 1行だけなら同じ番は起きない
  assert.deepEqual(Object.keys(SOLVE_BOTH_SKIP_JA).sort(), [...SOLVE_BOTH_SKIPS].sort());
});

t("今のボタンの印: ア と印なしは数える（印ごとに数が出る）・2択の番を数える", () => {
  const a = row({}), none = row({}), two = row({ brain: { codes: ["AIX:property_check_result", "返信"], twoChoice: true, tm: "reply_first:R>A" } });
  const s = solveBothOf([a, none, two], new Map([[a.key, "ア"]]));
  assert.deepEqual(s.labels, { ア: 1, 印なし: 2 });
  assert.equal(s.twoChoice, 1);
  assert.equal(s.measured, 3);
});

t("追客の切れ: 同じ表の行（gold.shapeKey）に2つの解き直しが結ぶ時は番の時刻が先の物だけ（並びに依らない）・鍵の無い行は重ねて数えない", () => {
  const a = row({ conv: "fol00001", gold: { shapeKey: "fol00001|9" }, key: "fol00001|2026-12-21T00:10:00.000Z", brain: { codes: ["返信"], tm: "single:R" } });
  const b = row({ conv: "fol00001", gold: { shapeKey: "fol00001|9" }, key: "fol00001|2026-12-21T06:00:00.000Z" });
  for (const xs of [[a, b], [b, a]]) {
    const s = solveBothOf(xs);
    assert.equal(s.skipped.same_turn, 1);
    assert.equal(s.turns[0].key, a.key);
  }
  const c = row({ conv: "fol00002", gold: { shapeKey: "fol00002|9" } }), d = row({ conv: "fol00002", gold: { shapeKey: "fol00002|10" } });
  assert.equal(solveBothOf([c, d]).skipped.same_turn, undefined, "表の行が違えば別の番");
});

t("1行: 会話 id・鍵・本文を出さない・0件でも数えない訳を出す・版を出す・入力を書き換えない", () => {
  const rows = [row({ conv: "secret01" }), row({ conv: "secret02", gold: { shape: "R" } }), row({ conv: "secret03", brain: { codes: ["AIX:property_check_result"], tm: "aix_first:A>R" } })];
  const before = JSON.stringify(rows);
  const s = solveBothOf(rows);
  const line = solveBothLineOf(s);
  assert.equal(JSON.stringify(rows), before);
  assert.ok(!/secret0/.test(line) && !/2026-12/.test(line), line);
  assert.ok(line.includes(SOLVE_BOTH_RULE) && line.includes("当たり 50%（1/2）") && line.includes(SOLVE_BOTH_SKIP_JA.shape_no_aix), line);
  const z = solveBothLineOf(solveBothOf([row({ gold: null })]));
  assert.ok(z.includes("当たり —（0/0）") && z.includes(SOLVE_BOTH_SKIP_JA.no_lookup), z);
});

t("表の写し: 番の表の隣の名・書いて読むと同じ組と表の鍵・版と番の表の印が違う写しと崩れた行は使わない・本文と full の id を持たない", () => {
  assert.equal(solveShapesFileOf("C:/x/full-record-solve-openai/run-2027-01-01-both1.json"), "C:/x/full-record-solve-openai/shapes-2027-01-01-both1.json");
  assert.equal(solveShapesFileOf("C:\\x\\run-2027-01-01.json"), "C:\\x\\shapes-2027-01-01.json");
  const m = solveGoldShapesOf([{ conversation_id: C1, turn_at: AT1, act_kind: "both", writer: "takeuchi", shape: "RA" }, { conversation_id: C2, turn_at: AT2, act_kind: "aix", writer: "takeuchi", shape: null }]);
  const by = new Map<string, SolveGoldShape>([
    [`${C1.slice(0, 8)}|2026-12-01T01:05:00.000+00:00`, solveItemShapeOf({ conv: C1.slice(0, 8) }, AT1, m)],
    [`${C2.slice(0, 8)}|2026-12-02T03:05:00.000+00:00`, solveItemShapeOf({ conv: C2.slice(0, 8) }, AT2, m)],
    ["zzzz0000|2026-12-03T00:00:00.000Z", solveItemShapeOf({ conv: "zzzz0000" }, null, m)],
  ]);
  const body = solveShapesFileBodyOf("frs-oa-x", "2027-01-02T00:00:00.000Z", 2, 2, by);
  const js = JSON.stringify(body);
  assert.ok(!js.includes(C1) && !js.includes(C2), "full の id を持たない（頭8字の鍵だけ）");
  const back = parseSolveShapesFile(JSON.parse(js), "frs-oa-x");
  assert.deepEqual([...back.shapes!], [...by]);
  assert.equal(back.shapes!.get(`${C1.slice(0, 8)}|2026-12-01T01:05:00.000+00:00`)!.key, bothRowKeyOf(C1.slice(0, 8), Date.parse(AT1)));
  assert.equal(back.shapes!.get("zzzz0000|2026-12-03T00:00:00.000Z")!.why, "no_burst", "結べない訳も写しに残る");
  assert.equal(parseSolveShapesFile({ ...body, rows: [{ id: "aaaa1111|x", k: null, shape: null, move: null, w: "other" }] }, "frs-oa-x").shapes, null, "知らない訳は崩れた行");
  assert.equal(parseSolveShapesFile(JSON.parse(js), "frs-oa-y").shapes, null);
  assert.equal(parseSolveShapesFile({ ...body, v: "solve-shapes@1" }, "frs-oa-x").shapes, null, "custAt で結んだ前の版の写しは使わない");
  assert.equal(parseSolveShapesFile({ ...body, rows: [{ id: `${C1}|x`, k: null, shape: "RA", move: "both" }] }, "frs-oa-x").shapes, null, "full の id の鍵は崩れた行");
  assert.equal(parseSolveShapesFile({ ...body, rows: [{ id: "aaaa1111|x", k: "aaaa1111|x", shape: "RA", move: "both" }] }, "frs-oa-x").shapes, null, "表の鍵は ms");
  assert.equal(parseSolveShapesFile({ ...body, rows: [{ id: "aaaa1111|x", k: null, shape: 3, move: "both" }] }, "frs-oa-x").shapes, null);
  assert.equal(SOLVE_SHAPES_VERSION, body.v);
});
t("--collect の1行: 結べた数と表の一手ごとの数・同じ表の行に先の番がある数（会話 id を出さない）", () => {
  const m = solveGoldShapesOf([{ conversation_id: C1, turn_at: AT1, act_kind: "both", writer: "takeuchi", shape: "RA" }, { conversation_id: C2, turn_at: AT2, act_kind: "reply", writer: "takeuchi", shape: null }]);
  const items = [{ key: "k1" }, { key: "k2" }, { key: "k3" }, { key: "k4" }, { key: "k5" }];
  const by = new Map<string, SolveGoldShape>([["k1", solveItemShapeOf({ conv: C1.slice(0, 8) }, AT1, m)], ["k2", solveItemShapeOf({ conv: C2.slice(0, 8) }, AT2, m)], ["k4", solveItemShapeOf({ conv: C1.slice(0, 8) }, AT1, m)], ["k5", solveItemShapeOf({ conv: C1.slice(0, 8) }, null, m)]]);
  const line = solveGoldShapeLineOf(items, by);
  assert.ok(line.includes("結べた 3/5") && line.includes("返信＋AIX 2") && line.includes("返信 1") && line.includes("型なし 1") && line.includes("同じ表の行に先の番がある 1") && line.includes("結べない 2（うち送信の直前がお客様の通でない＝表に本線の行が作られない番 1）"), line);
  assert.ok(!line.includes(C1.slice(0, 8)), line);
});

// 同じ問題の DeepSeek と OpenAI の並び（作り物の行）
const srow = (key: string, provider: "deepseek" | "openai" | null, o: { kind?: string | null; route?: "aix" | "reply"; codes?: string[]; tm?: string | null; shape?: boolean; blocked?: string[] | null; at?: string } = {}): SolveRow => ({
  v: "x", key, conv: key.slice(0, 8), night: "2027-01-01", at: o.at ?? "2027-01-02T00:00:00.000Z", ref: "r",
  gold: { route: o.route ?? "aix", kind: o.kind === undefined ? "property_check_result" : o.kind, aims: [], accept: [], ...(o.shape === false ? {} : { shape: "RA", move: "both" as const, shapeKey: `${key}|1` }) },
  brain: { codes: o.codes ?? ["AIX:property_check_result"], label: "", twoChoice: false, ...(o.tm === undefined ? { tm: "reply_first:R>A" } : { tm: o.tm }) },
  ...(provider ? { provider } : {}), blocked: o.blocked ?? null,
});
t("並び: 両方が解いた番だけ・送り先の札で分ける（札の無い行は DeepSeek）・種類ごとに 竹内さんとの一致・答えが同じ・組の当たり（solveBothOf と同じ数え）", () => {
  const ds = [
    srow("p0000001", null), // 札なし＝DeepSeek
    srow("p0000002", "deepseek", { codes: ["返信"], tm: "single:R" }),
    srow("p0000003", "deepseek", { kind: "estimate_sheet", codes: ["AIX:estimate_sheet"] }),
    srow("p0000004", "deepseek", { route: "reply", kind: "invite_viewing", codes: ["返信"], tm: "single:R", shape: false }),
    srow("p0000005", "deepseek"), // OpenAI に無い番
    srow("p0000006", "openai"), // 札の違う行は DeepSeek の側に入れない
  ];
  const oa = [
    srow("p0000001", "openai"),
    srow("p0000002", "openai"),
    srow("p0000003", "openai", { kind: "estimate_sheet", codes: ["AIX:estimate_sheet"], tm: "aix_first:A>R" }),
    srow("p0000004", "openai", { route: "reply", kind: "invite_viewing", codes: ["返信"], tm: "single:R", shape: false }),
    srow("p0000006", "openai"),
  ];
  const p = solveBothPairOf(ds, oa);
  assert.equal(p.n, 4, "両方が解いた番だけ（p0000005 は OpenAI に無い・p0000006 は DeepSeek の札でない）");
  const k = new Map(p.byKind.map((x) => [x.kind, x]));
  assert.deepEqual([...k.keys()], ["property_check_result", "estimate_sheet", "返信"], "番の多い順・同じ数は名の順");
  const pc = k.get("property_check_result")!;
  assert.equal(pc.n, 2);
  assert.deepEqual([pc.dsRoute.k, pc.dsRoute.n, pc.oaRoute.k, pc.oaRoute.n], [1, 2, 2, 2]);
  assert.deepEqual([pc.same.k, pc.same.n], [1, 2]);
  assert.deepEqual([pc.dsHit, pc.oaHit], [[2, 1], [2, 2]], "DeepSeek の返信だけの答えは判断の外れ");
  const es = k.get("estimate_sheet")!;
  assert.deepEqual([es.same.k, es.same.n, es.dsHit, es.oaHit], [1, 1, [1, 1], [1, 0]], "道と種類が同じなら答えは同じ・組は役目で外れ");
  assert.deepEqual([k.get("返信")!.dsHit, k.get("返信")!.dsRoute.k], [[0, 0], 1], "表と結べない返信の番は組を数えない（竹内さんの組が無い）");
  // solveBothOf と同じ数え（並びの番の集まりで）
  const dsOnly = solveBothOf(ds.filter((r) => ["p0000001", "p0000002", "p0000003", "p0000004"].includes(r.key)));
  assert.deepEqual([p.ds.measured, p.ds.hit], [dsOnly.measured, dsOnly.hit]);
  assert.deepEqual([p.sameTm.k, p.sameTm.n], [2, 4]);
  assert.equal(solvePairKindOf({ route: "aix", kind: null }), "AIX（種類なし）");
});
t("並び: 竹内さんの組はどちらかの置き場で結んでいれば両方に使う・止めた名札で道を数えない番は答えの一致に入れない・新しい解けた行を使う", () => {
  const ds = [srow("q0000001", "deepseek", { shape: false }), srow("q0000002", "deepseek", { blocked: ["brain_core"] })];
  const oa = [srow("q0000001", "openai"), srow("q0000002", "openai"), srow("q0000001", "openai", { codes: ["返信"], tm: "single:R", at: "2027-01-03T00:00:00.000Z" })];
  const before = JSON.stringify([ds, oa]);
  const p = solveBothPairOf(ds, oa);
  assert.equal(JSON.stringify([ds, oa]), before, "入力を書き換えない");
  assert.equal(p.ds.skipped.no_lookup, undefined, "DeepSeek の写しの回に表の写しが無くても OpenAI の行の組で数える");
  assert.equal(p.ds.measured, 1); assert.equal(p.ds.skipped.blocked, 1);
  assert.deepEqual([p.same.k, p.same.n], [0, 1], "止めた番は入れない・新しい OpenAI の行（返信）と比べる");
});
t("並びの行: 会話 id・鍵・本文を出さない・両方の番が無ければ出さない・種類は上限まで・残りの数", () => {
  assert.equal(solveBothPairLinesOf(solveBothPairOf([srow("r0000001", "deepseek")], [])), null);
  const ks = Array.from({ length: 10 }, (_, i) => `r000000${i}`);
  const lines = solveBothPairLinesOf(solveBothPairOf(ks.map((k, i) => srow(k, "deepseek", { kind: `kind_${i}`, codes: [`AIX:kind_${i}`] })), ks.map((k, i) => srow(k, "openai", { kind: `kind_${i}`, codes: [`AIX:kind_${i}`] }))), 3)!;
  assert.equal(lines.length, 5);
  assert.ok(lines[0].includes("同じ番 10") && lines[0].includes("2つの答えが同じ 100%（10/10）") && lines[4].includes("ほかの種類 7"), lines.join("\n"));
  assert.ok(lines.every((l) => !/r000000/.test(l) && !/2027-01/.test(l)), lines.join("\n"));
  // 種類は番の多い順（鍵の並びでなく）・道が同じでも AIX の種類が違えば答えは違う
  const o = solveBothPairOf([srow("s0000001", "deepseek", { kind: "zz_kind", codes: ["AIX:zz_kind"] }), srow("s0000002", "deepseek", { kind: "aa_kind", codes: ["AIX:aa_kind"] }), srow("s0000003", "deepseek", { kind: "aa_kind", codes: ["AIX:estimate_sheet"] })],
    [srow("s0000001", "openai", { kind: "zz_kind", codes: ["AIX:zz_kind"] }), srow("s0000002", "openai", { kind: "aa_kind", codes: ["AIX:aa_kind"] }), srow("s0000003", "openai", { kind: "aa_kind", codes: ["AIX:aa_kind"] })]);
  assert.deepEqual(o.byKind.map((x) => [x.kind, x.n]), [["aa_kind", 2], ["zz_kind", 1]]);
  assert.deepEqual([o.byKind[0].same.k, o.byKind[0].same.n], [1, 2], "道は AIX 同士でも種類の札が違う番は同じでない");
});
t("台本の配線（構造）: --collect は DB を読まず写しで結ぶ・写しの台本は問題の会話だけ・竹内さん本人の行だけ・読み込んだだけでは動かない・--summarize は ④ の1行を出す", () => {
  const S = readFileSync(join(__dirname, "..", "..", "full-record-solve.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(!/from "@supabase|createClient\(/.test(S), "--collect は DB の口を持たない");
  assert.ok(/solveShapesFileOf\(rf\)/.test(S) && S.includes("goldShapeOf: gsr.shapes ? (it) => solveGoldShapeOf(it, gsr.shapes!) : null"), "写しを番の表の隣から読み、番の鍵で引く");
  assert.ok(S.includes(`solveBothPairLinesOf(solveBothPairOf(readSolveRows(root, "deepseek").rows, readSolveRows(root, "openai").rows, nbLabels))`), "--summarize に同じ問題の並び（両方の置き場を札で分けて）");
  assert.ok(S.includes(`PROVIDER === "deepseek" ? solveBothPairOf(out.rows, otherRows, nbL) : solveBothPairOf(otherRows, out.rows, nbL)`) && S.includes("readSolveRows(root, otherP).rows.filter((r) => runKeys.has(r.key))"), "--collect にこの回の番の並び（DeepSeek を左に）");
  assert.ok(/solveBothLineOf\(solveBothOf\(\[\.\.\.latestSolvedOf\(rows\)\.values\(\)\], nbLabels\)\)/.test(S), "番ごとの一番新しい解けた行と今のボタンの印で数える");
  assert.ok(!/^import \{[^}]*\} from "\.\/lib\/full-record-solve-both"/m.test(S), "--plan の読み込みを増やさない（使う所で読む）");
  const H = readFileSync(join(__dirname, "..", "..", "full-record-solve-shapes.ts"), "utf8");
  assert.ok(H.includes(`.select(SOLVE_GOLD_TABLE_COLS).eq("writer", "takeuchi").in("conversation_id", part)`), "問題の会話の竹内さん本人の行だけ");
  assert.ok(/fetchAllRows<SolveTableRow>/.test(H), "1000行で切れない読み");
  assert.ok(H.includes(`.from("messages").select("sender, created_at").eq("conversation_id", full).lt("created_at", new Date(Date.parse(it.at)).toISOString()).order("created_at", { ascending: false }).limit(SOLVE_BURST_PREV)`), "番の送信の前の通を送り手と時刻だけ・12通（本文は読まない）");
  assert.ok(H.includes("solveItemShapeOf(it, first, shapes)") && H.includes("solveBurstFirstOf("), "束の最初の通で結ぶ");
  assert.ok(!/custAt/.test(H.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n")), "custAt では結ばない");
  assert.ok(/process\.argv\[1\] && \/full-record-solve-shapes\\\.ts\$\//.test(H), "読み込んだだけでは動かない");
  assert.ok(/if \(flag\("write"\)\) \{ writeFileSync/.test(H), "書くのは --write の時だけ");
  assert.ok(SOLVE_GOLD_TABLE_COLS.includes("shape:actual->>shape") && SOLVE_GOLD_TABLE_COLS.includes("turn:actual->>turn") && SOLVE_GOLD_TABLE_COLS.includes("act_kind"));
});

console.log(`full-record-solve-both: ${n} 件 OK`);
