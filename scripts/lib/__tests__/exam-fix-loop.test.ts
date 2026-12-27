// npx tsx scripts/lib/__tests__/exam-fix-loop.test.ts — 試験を直しの輪にする（台帳 #1786・2026-12-26 作業員W1・純関数）
//   構造（4つ・柱・束ねる先の親）と分かれ道（束ねる｜新しい子・反映が出た｜出ない）と悪い入力（4つに入らない・柱が無い・型が表に無い）を見る
import assert from "node:assert/strict";
import {
  LOOP_KINDS, LOOP_TYPES, PILLAR_ROW, KNOWN_CHILD_PARENT, loopTypeOfMiss, missBundlesOf, decisionBundleOf, goldConflictBundleOf, partBundlesOf,
  placeBundle, loopNoteOf, appendLoopNote, fixDoneVerdict, mayCloseFix, partSwitchesOf, loopMetrics, loopMorningLine, loopFlowCheck, loopQualityRows,
  loopNotesOf, loopTypeOfRow, doneChecksOf, pctl, itmStatsOf, intakeCaveatOf, intakeReachPhrase, intakeReachCounts, intakeReachCountsPhrase, primaryRouteOf,
  LOOP_KIND_THOUGHTS, LOOP_TYPE_THOUGHTS, MAP_AXIS_THOUGHT, loopThoughtsOf, loopThoughtProblems, mapBundlesOf,
  type LoopType, type LoopTypeKey, type MissItem, type PartRowLite, type LedgerRowLite, type LoopPlacement, type DoneCheck, type LoopBundle,
} from "../exam-fix-loop";
import { workThoughts } from "../second-takeuchi-thoughts";

let n = 0;
const ok = (name: string, fn: () => void): void => { fn(); n++; void name; };

// ── 表の構造: どの型も4つのどれか・柱の行がある・束ねる先の子はその柱の子（台帳 12/26）・新しい子の題の頭は重ね防止に使える長さ
ok("表の構造", () => {
  const keys = Object.keys(LOOP_TYPES) as LoopTypeKey[];
  for (const k of keys) {
    const t: LoopType = LOOP_TYPES[k];
    assert.ok(LOOP_KINDS.includes(t.kind), `${k}: 4つのどれか`);
    assert.ok(PILLAR_ROW[t.pillar] != null, `${k}: 柱 ${t.pillar} の行がある`);
    if (t.row != null) assert.equal(KNOWN_CHILD_PARENT[t.row], PILLAR_ROW[t.pillar], `${k}: 束ねる先 #${t.row} は柱 ${t.pillar} の子`);
    assert.ok(t.head.length >= 12, `${k}: 題の頭が12字以上（ledger-dedup の重ね防止）`);
    assert.ok(!t.head.includes("（"), `${k}: 題の頭に（ を入れない（titleHeadOf で切れる）`);
  }
  const kinds = new Set(keys.map((k) => LOOP_TYPES[k].kind));
  assert.deepEqual([...kinds].sort(), [...LOOP_KINDS].sort(), "4つとも型がある");
  assert.equal(new Set(keys.map((k) => LOOP_TYPES[k].head)).size, keys.length, "題の頭は型ごとに別");
});

// ── ① 外れた1回 → 型（道で分ける・層だけで決めない）
ok("型の分かれ道", () => {
  assert.equal(loopTypeOfMiss({ layer: "writer", got: "AIX:estimate_sheet", accept: ["AIX:estimate_sheet"] }), "q.aix_text", "道は合っている AIX＝AIX の文");
  assert.equal(loopTypeOfMiss({ layer: "writer", got: "返信", accept: ["返信"] }), "q.reply_text", "道は合っている返信＝返信の文");
  assert.equal(loopTypeOfMiss({ layer: "writer", got: "2段:check", accept: ["2段:check"] }), "q.reply_text", "2段の文も返信の文");
  assert.equal(loopTypeOfMiss({ layer: "conductor", got: "AIX:x", accept: ["返信"] }), "q.conductor");
  assert.equal(loopTypeOfMiss({ layer: "linkage", got: "AIX:property_check_result", accept: ["返信", "2段:check"] }), "l.material_said_missing", "返信で答えられる番に不足＝連携");
  assert.equal(loopTypeOfMiss({ layer: "linkage", got: "2段:check", accept: ["返信"], held: null }), "l.material_said_missing", "確かめるまでは連携");
  assert.equal(loopTypeOfMiss({ layer: "linkage", got: "2段:check", accept: ["返信"], held: false }), "f.material_absent", "無いと確かめた＝土台");
  assert.equal(loopTypeOfMiss({ layer: "linkage", got: "2段:check", accept: ["返信"], held: true }), "l.material_said_missing", "持っているのに不足＝連携");
  assert.equal(loopTypeOfMiss({ layer: "linkage", got: "AIX:estimate_sheet", accept: ["AIX:property_check_result"] }), "q.aix_kind", "AIX を選んだ訳の不足＝AIX のボタンの判断（質）");
  assert.equal(loopTypeOfMiss({ layer: "brain", got: "返信", accept: ["AIX:estimate_sheet"] }), "q.reply_aix", "AIX の番を返信にした");
  assert.equal(loopTypeOfMiss({ layer: "brain", got: "AIX:estimate_sheet", accept: ["返信"] }), "q.reply_aix", "返信の番を AIX にした");
  assert.equal(loopTypeOfMiss({ layer: "brain", got: "2段:pickup", accept: ["返信"] }), "q.promise_mix", "2段にした");
  assert.equal(loopTypeOfMiss({ layer: "brain", got: "返信", accept: ["2段:estimate"] }), "q.promise_mix", "2段の番を返信にした");
  assert.equal(loopTypeOfMiss({ layer: "brain", got: "2段:check", accept: ["2段:pickup"] }), "q.promise_mix", "2段の中の取り違え");
});
ok("悪い入力: 4つに入らない", () => {
  assert.equal(loopTypeOfMiss({ layer: "brain", got: null, accept: ["返信"] }), null, "道が読めない");
  assert.equal(loopTypeOfMiss({ layer: "brain", got: "返信", accept: [] }), null, "正解の道が無い");
  assert.equal(loopTypeOfMiss({ layer: "brain", got: "なし", accept: ["返信"] }), null, "知らない道の名");
  assert.equal(loopTypeOfMiss({ layer: "writer", got: null, accept: ["返信"] }), null, "書き手でも道が読めなければ入れない");
});

// ── 束: 同じ型は1つ・回の数で数える・問題は重ねない・4つに入らない物も数える
ok("束", () => {
  const it = (id: string, got: string | null, accept: string[], layer: MissItem["layer"] = "brain"): MissItem => ({ id, layer, got, accept, foundation: "n.asks", scene: "T1_x" });
  const r = missBundlesOf([it("q1", "返信", ["AIX:a"]), it("q1", "返信", ["AIX:a"]), it("q2", "AIX:b", ["返信"]), it("q3", "AIX:a", ["AIX:b"]), it("q9", null, ["返信"])]);
  const ra = r.bundles.find((b) => b.type === "q.reply_aix");
  assert.ok(ra);
  assert.equal(ra.n, 3, "回の数");
  assert.deepEqual(ra.ids, ["q1", "q2"], "問題は重ねない");
  assert.deepEqual(ra.cells, [{ foundation: "n.asks", scene: "T1_x", n: 3 }]);
  assert.equal(r.bundles.find((b) => b.type === "q.aix_kind")?.n, 1);
  assert.deepEqual(r.unplaced.map((u) => [u.n, u.ids.join(",")]), [[1, "q9"]], "4つに入らない物も捨てない");
  assert.equal(r.bundles[0].type, "q.reply_aix", "多い順");
});
ok("決めの届き・正解の食い違い・部品の束", () => {
  const d = decisionBundleOf([{ what: "決め0874801eがブレインに届いていない", count: 1, examIds: ["q818"] }, { what: "決め1b45d5c6がブレインに届いていない", count: 1, examIds: ["q821", "q818"] }, { what: "別の穴", count: 3, examIds: ["q1"] }]);
  assert.ok(d);
  assert.deepEqual([d.type, d.n, d.ids.join(",")], ["l.decision_reach", 2, "q818,q821"]);
  assert.match(d.why, /決め 2本・頭 0874801e,1b45d5c6/);
  assert.equal(decisionBundleOf([{ what: "別の穴" }]), null, "当たらなければ束を作らない");
  assert.equal(goldConflictBundleOf({ conflicts: 0, retired: 0 }), null);
  assert.equal(goldConflictBundleOf({ conflicts: 2, retired: 1 })?.n, 3);
  const pr = (key: string, o: Partial<PartRowLite>): PartRowLite => ({ key, name: key.toUpperCase(), hold: 3, delivered: { ok: 1, of: 1 }, used: { ok: 1, of: 1 }, reflected: { ok: 0, of: 0 }, pair: null, lift: { verdict: "—" }, gaps: [], ...o });
  // 欠けの文は app/lib/part-reach.ts の partReachOf の文そのもの（型の決まらない部品と仕組みの印）
  const UNT = "型: (a)(b)(c) が決まらない（表に無く・1行の目印も作れない）", MECH = "型: 仕組みの印（材料の並べ方・読み方を変える（1行を渡さない））＝使うは数えない・反映は lift";
  const rowsP = [pr("a", { gaps: [UNT] }), pr("b", { gaps: ["使う: 1行の目印が作れない（1行の文が記録に無い）"] }), pr("c", { delivered: { ok: 0, of: 4 } }), pr("d", { hold: 0, gaps: [UNT] }), pr("e", {}), pr("m", { gaps: [MECH] })];
  const ps = partBundlesOf(rowsP);
  assert.deepEqual(ps.map((b) => [b.type, b.ids.join(",")]), [["t.part_untyped", "a"], ["l.part_uncounted", "b"], ["l.part_unreached", "c"]], "持つの無い部品（d）・欠けの無い部品（e）・仕組みの印（m＝表で型が決まっている）は入れない");
  const ps2 = partBundlesOf(rowsP, ["e", "d"]);
  assert.deepEqual(ps2.map((b) => [b.type, b.ids.join(",")]), [["t.part_untyped", "e"], ["l.part_uncounted", "b"], ["l.part_unreached", "c"]], "表に無い一覧がある時はそれで決める（試験で型が読めた e も表に無ければ数える・持つの無い d は入れない・a は表にある＝数えない）");
  assert.equal(partBundlesOf(rowsP, []).some((b) => b.type === "t.part_untyped"), false, "一覧が空＝全部表にある");
});

// ── ② 束ねる先（分かれ道: 表の行｜同じ頭の行｜新しい子｜聞く候補）と悪い入力（柱の食い違い・柱が無い・型が表に無い）
ok("束ねる先", () => {
  const rows: LedgerRowLite[] = [
    { id: 598, title: "AIX の番の判断（…）", stage: "todo", parent_id: 1781 },
    { id: 1727, title: "AIX の判断が弱い根本", stage: "done", parent_id: 1781 },
    { id: 1900, title: "試験の輪: AIX のボタンの取り違え（#1786 試験の輪が足した）", stage: "todo", parent_id: 1781 },
    { id: 1720, title: "統括の判断書", stage: "todo", parent_id: 1783 },
  ];
  const a: LoopPlacement = placeBundle({ type: "q.reply_aix" }, rows);
  assert.deepEqual([a.action, a.rowId, a.parentId, a.problem], ["bundle", 598, 1781, undefined], "表の行が開いていればそこ");
  const b: LoopPlacement = placeBundle({ type: "q.aix_kind" }, rows);
  assert.deepEqual([b.action, b.rowId], ["bundle", 1900], "表の行が閉じていれば題の頭が同じ開いた行");
  const c: LoopPlacement = placeBundle({ type: "q.aix_text" }, rows);
  assert.equal(c.action, "new_child");
  assert.equal(c.parentId, 1781);
  assert.ok(c.title?.startsWith("試験の輪: 道は合っているのに AIX の文が外れ（"), "新しい子の題は頭＋（");
  const d: LoopPlacement = placeBundle({ type: "q.conductor" }, rows);
  assert.equal(d.problem, "pillar_mismatch", "表の柱（2）と台帳の親（1783）が食い違う");
  const e: LoopPlacement = placeBundle({ type: "f.rule_absent" }, rows);
  assert.equal(e.action, "ask", "決めが無い＝聞く候補（台帳に足さない）");
  // 12/26 統括役: 型が表に無い部品は柱3 の子 #1828 に束ねる（新しい子を作らない）
  const t: LoopPlacement = placeBundle({ type: "t.part_untyped" }, [...rows, { id: 1828, title: "部品の型が表に無い部品を PART_SPEC に入れる", stage: "todo", parent_id: 1778 }]);
  assert.deepEqual([t.action, t.rowId, t.parentId], ["bundle", 1828, 1778], "型が表に無い部品は #1828 へ");
  const bad: Record<string, LoopType> = { "q.reply_aix": { kind: "quality", pillar: 42, row: null, head: "試験の輪: 柱の無い型の見本", ja: "柱の無い型" } };
  assert.equal(placeBundle({ type: "q.reply_aix" }, rows, bad).problem, "no_pillar", "柱が無い");
  assert.equal(placeBundle({ type: "q.reply_text" }, rows, bad).problem, "unknown_type", "型が表に無い");
});
ok("一言と足し方（前の文は消さない・同じ日の同じ型は1回）", () => {
  const bd: LoopBundle = { type: "q.reply_aix", source: "exam_miss", n: 3, ids: ["q1", "q2"], cells: [{ foundation: "n.asks", scene: "T1_x", n: 3 }], why: LOOP_TYPES["q.reply_aix"].ja };
  const note = loopNoteOf(bd, "12/26");
  assert.match(note, /^\[12\/26 試験の輪 #1786 q\.reply_aix\] 質・返信か AIX かの取り違え.*: 3回（q1,q2）・土台×場面の上位 n\.asks×T1_x 3・考え em:root_first,em:cause_by_numbers$/);
  const old = "前の文\n[12/25 試験の輪 #1786 q.reply_aix] 質・前の日";
  const merged = appendLoopNote(old, note);
  assert.equal(merged, `${old}\n${note}`, "後ろに足す（切らない）");
  assert.equal(appendLoopNote(merged, note.replace("3回", "4回")), null, "同じ日の同じ型はもう足さない");
  assert.equal(appendLoopNote(null, note), note);
  assert.equal(appendLoopNote("x", "頭の無い一言"), null, "頭の無い一言は書かない");
  const long = "あ".repeat(5000);
  assert.equal(appendLoopNote(long, note)?.length, 5000 + 1 + note.length, "長い次の一手も切らない");
});

// ── ③ 済みの関所（反映が出た｜出ない・数えられない）
ok("済みの関所", () => {
  const pr = (o: Partial<PartRowLite>): PartRowLite => ({ key: "k", name: "部品A（SW_A・未配線）", hold: 4, delivered: { ok: 4, of: 4 }, used: { ok: 2, of: 4 }, reflected: { ok: 0, of: 0 }, pair: null, lift: { verdict: "—" }, gaps: [], ...o });
  assert.equal(fixDoneVerdict(null, [pr({})]).verdict, "no_part", "スイッチ名なし");
  assert.equal(fixDoneVerdict("SW_B", [pr({})]).verdict, "no_part", "部品の表に無い");
  assert.equal(fixDoneVerdict("SW_A", [pr({ hold: 0 })]).verdict, "not_held");
  assert.equal(fixDoneVerdict("SW_A", [pr({ reflected: { ok: 1, of: 3 } })]).verdict, "reflected", "番で反映");
  assert.equal(fixDoneVerdict("SW_A", [pr({ pair: { of: 3, toward: 1 } })]).verdict, "reflected", "試験の対で勧めへ動いた");
  assert.equal(fixDoneVerdict("SW_A", [pr({ lift: { verdict: "近づいた" } })]).verdict, "reflected", "lift で近づいた");
  assert.equal(fixDoneVerdict("SW_A", [pr({ reflected: { ok: 0, of: 3 } })]).verdict, "not_reflected");
  assert.equal(fixDoneVerdict("SW_A", [pr({ lift: { verdict: "遠のいた" } })]).verdict, "not_reflected");
  assert.equal(fixDoneVerdict("SW_A", [pr({})]).verdict, "unmeasured");
  assert.equal(fixDoneVerdict("SW_A", [pr({ reflected: { ok: 1, of: 3 } })], { before: 4, after: 4 }).verdict, "reflected_no_drop", "同じ問題の外れが減らない");
  assert.equal(fixDoneVerdict("SW_A", [pr({ reflected: { ok: 1, of: 3 } })], { before: 4, after: 1 }).verdict, "reflected");
  assert.equal(fixDoneVerdict("SW_X, SW_A", [pr({ reflected: { ok: 1, of: 3 } })]).verdict, "reflected", "名の並び");
  // 部品の表の名は「日本語の名（スイッチ名）」の形（本番の PART_ROWS）。下線の無い AIX・RAG だけの語ではつながない
  assert.deepEqual(partSwitchesOf("逆算の計画（APPLY_ROUTE_BACKPLAN）"), ["APPLY_ROUTE_BACKPLAN"]);
  assert.deepEqual(partSwitchesOf("AIX の辞書の1行（AIX_DICTIONARY_LINE）"), ["AIX_DICTIONARY_LINE"]);
  assert.deepEqual(partSwitchesOf("入居が先の今から探す（#737）"), []);
  assert.equal(fixDoneVerdict("AIX", [pr({ name: "AIX の辞書の1行（AIX_DICTIONARY_LINE）", reflected: { ok: 1, of: 3 } })]).verdict, "no_part", "AIX だけの語ではつながない");
  assert.equal(fixDoneVerdict("k", [pr({ name: "入居が先の今から探す（#737）", reflected: { ok: 1, of: 3 } })]).verdict, "reflected", "スイッチ名の無い部品は鍵でつなぐ");
  assert.equal(fixDoneVerdict("SW_AB", [pr({})]).verdict, "no_part", "名の一部の一致ではつながない");
  assert.equal(mayCloseFix("reflected"), true);
  for (const v of ["reflected_no_drop", "not_reflected", "unmeasured", "not_held", "no_part"] as const) assert.equal(mayCloseFix(v), false, `${v} は済みにしない`);
});

// ── ④⑤ 朝の数・流れの点検（止まった＝4つに入らない＋柱の食い違い＋反映が出ないのに済み）
ok("朝の数と流れの点検", () => {
  const pl = (o: Partial<LoopPlacement>): LoopPlacement => ({ type: "q.reply_aix", kind: "quality", pillar: 6, parentId: 1781, action: "bundle", rowId: 598, title: null, why: "", ...o });
  const done: DoneCheck[] = [{ rowId: 1, stage: "done", verdict: "reflected" }, { rowId: 2, stage: "done", verdict: "unmeasured" }, { rowId: 3, stage: "on", verdict: "not_reflected" }];
  const m = loopMetrics([pl({}), pl({ action: "new_child", rowId: null }), pl({ action: "ask", rowId: null }), pl({ problem: "pillar_mismatch" })], [{ source: "exam_miss", why: "x", n: 2, ids: [] }], done);
  assert.deepEqual([m.found, m.placed, m.bundled, m.newChild, m.ask, m.unplaced, m.problems], [5, 3, 1, 1, 1, 1, 1]);
  assert.deepEqual([m.reflected, m.doneChecked, m.doneNoReflect, m.stalled], [1, 3, 1, 3], "済みで反映が出ない行だけを止まったに数える（on の行は数えない）");
  assert.match(loopMorningLine(m, { quality: 4, linkage: 1 }), /見つけた型 5（質 4・土台 0・整理 0・連携 1）・柱へ入れた 3（束ねた 1・新しい子 1・聞く候補 1）・反映まで出た 1\/3・止まった 3/);
  const f = loopFlowCheck(m);
  assert.deepEqual([f.key, f.ok], ["exam_loop_closed", false]);
  assert.equal(loopFlowCheck(loopMetrics([pl({})], [], [{ rowId: 1, stage: "done", verdict: "reflected" }])).ok, true, "全部柱へ・済みは全部反映＝緑");
  const q = loopQualityRows(m, { quality: 4 }, "2026-12-26", "test");
  assert.deepEqual(q.map((r) => r.metric), ["exam_loop:found", "exam_loop:placed", "exam_loop:bundled", "exam_loop:reflected", "exam_loop:stalled"]);
  assert.ok(q.every((r) => r.scope === "all" && r.day === "2026-12-26"));
});

ok("一言の読み戻し・輪の行の型・済みの関所（on と done の行だけ）", () => {
  const b: LoopBundle = { type: "q.aix_kind", source: "exam_miss", n: 7, ids: ["q1", "q2"], cells: [], why: LOOP_TYPES["q.aix_kind"].ja };
  const note = loopNoteOf(b, "12/26");
  assert.deepEqual(loopNotesOf(`前の文\n${note}\n[12/26 10:00 W1] 別の一言: 3回`), [{ day: "12/26", type: "q.aix_kind", n: 7 }], "輪の一言だけを読み戻す（作業員の一言は読まない）");
  assert.deepEqual(loopNotesOf("[12/26 試験の輪 #1786 x.unknown] 質・何か: 3回"), [], "表に無い型は読まない");
  assert.deepEqual(loopNotesOf(loopNoteOf({ type: "l.decision_reach", source: "decision_reach", n: 70, ids: [], cells: [], why: "決めが届いていない（決め 70本・頭 a1b2c3d4）" }, "12/27")), [{ day: "12/27", type: "l.decision_reach", n: 70 }], "件で数える束も読める");
  assert.equal(loopTypeOfRow({ title: "何かの行", next_step: note }), "q.aix_kind", "一言の型");
  assert.equal(loopTypeOfRow({ title: `${LOOP_TYPES["t.part_untyped"].head}（#1786 試験の輪が足した・整理・柱3）`, next_step: null }), "t.part_untyped", "輪が足した子は題の頭で");
  assert.equal(loopTypeOfRow({ title: "関係の無い行", next_step: "[12/26 10:00 W1] 済み" }), null, "触っていない行は null");
  const part: PartRowLite = { key: "k", name: "部品（SW_A）", hold: 3, delivered: { ok: 3, of: 3 }, used: { ok: 1, of: 3 }, reflected: { ok: 1, of: 3 }, pair: null, lift: { verdict: "—" }, gaps: [] };
  const rows: LedgerRowLite[] = [
    { id: 1, title: "a", stage: "done", switch_name: "SW_A", next_step: note },
    { id: 2, title: "b", stage: "done", switch_name: null, next_step: loopNoteOf({ ...b, type: "t.gold_conflict" }, "12/26") },
    { id: 3, title: "c", stage: "on", switch_name: "SW_ZZ", next_step: note },
    { id: 4, title: "d", stage: "building", switch_name: "SW_A", next_step: note },
    { id: 5, title: "e", stage: "done", switch_name: "SW_A", next_step: "[12/26 10:00 W1] 済み" },
  ];
  const d = doneChecksOf(rows, [part], { "q.aix_kind": 3 });
  assert.deepEqual(d.map((x) => [x.rowId, x.verdict]), [[1, "reflected"], [2, "reflected"], [3, "no_part"]], "作り中と輪の触っていない行は見ない・スイッチの無い直しは同じ型の外れが減れば（7→0）反映");
  assert.equal(doneChecksOf([rows[0]], [part], { "q.aix_kind": 9 })[0].verdict, "reflected_no_drop", "同じ型の外れが減らない（7→9）");
  assert.equal(doneChecksOf([rows[1]], [part], { "t.gold_conflict": 7 })[0].verdict, "not_reflected", "スイッチの無い直しで減らない");
  const m = loopMetrics([], [], d);
  assert.deepEqual([m.reflected, m.doneChecked, m.doneNoReflect], [2, 3, 0], "on の行は済みでないので止まったに数えない");
  assert.equal(fixDoneVerdict(null, [], { before: 5, after: 2 }).verdict, "reflected");
  assert.equal(fixDoneVerdict(null, [], { before: 5, after: 5 }).verdict, "not_reflected");
  assert.equal(fixDoneVerdict("SW_NONE", [], { before: 5, after: 0 }).verdict, "no_part", "スイッチのある直しは部品の数が要る（外れの数だけでは済みにしない）");
});
ok("試験の正解の食い違いは数でも一覧でも・本番の段ごとの遅れ", () => {
  assert.equal(goldConflictBundleOf({ conflicts: 0, retired: ["a", "b"] })?.n, 2, "退役は一覧（decision-exam-align.json の形）");
  assert.equal(goldConflictBundleOf({ conflicts: 0, retired: [] }), null);
  assert.equal(pctl([1, 2, 3, 4], 0.5), 2.5, "中央値は間を取る（SQL の percentile_cont と同じ）");
  assert.equal(pctl([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9), 9.1);
  assert.equal(pctl([], 0.5), null);
  const st = itmStatsOf(["10.0|12.0|0", "20.0|23.0|1", "-|15.0|0", "bad", null, "1.0||0"]);
  assert.equal(st.n, 3, "材料の組み終わりの秒が読める番だけ");
  assert.deepEqual(st.ready, { ok: 1, of: 3 });
  assert.deepEqual(st.start, { p50: 15, p90: 19 }, "始まりの秒が - の番は始まりと間に入れない");
  assert.deepEqual(st.gap, { p50: 2.5, p90: 2.9 });
  const ip = (key: string, via: string | null, hold = 2): PartRowLite => ({ key, name: key, hold, delivered: { ok: hold, of: hold }, used: { ok: 0, of: 0 }, reflected: { ok: 0, of: 0 }, pair: null, lift: { verdict: "—" }, gaps: [], via });
  const c = intakeCaveatOf([ip("a", "intake"), ip("b", "desk"), ip("c", "intake", 0)], itmStatsOf(["10|12|0", "11|13|0", "12|14|0"]));
  assert.deepEqual(c?.keys, ["a"], "入口へ渡す部品で持つのある物だけ");
  assert.match(c?.line ?? "", /ブレインの材料に間に合った 0\/3/);
  assert.doesNotMatch(c?.line ?? "", /記録には届く \d+\/\d+/, "ci を渡さない時は記録の数を出さない（0 と読ませない）");
  // 2026-12-26 作業員W1（#1830）: ready（材料に間に合った）と recorded（digest.ci＝記録に入った）は別の数。同じ並びで数え、読めない番は両方から外す
  const st2 = itmStatsOf(["10|12|0", "bad", "11|13|0", "12|14|1"], [true, true, true, false]);
  assert.deepEqual(st2.ready, { ok: 1, of: 3 }, "材料の組み終わりの秒が読めない番（bad）は外す");
  assert.deepEqual(st2.recorded, { ok: 2, of: 3 }, "bad の番の ci は数えない＝分母は ready と同じ番");
  assert.equal(itmStatsOf(["10|12|0", "11|13|0"], [true]).recorded, null, "悪い入力: 並びの長さが違えば数えない（ずれた番の ci を足さない）");
  assert.equal(itmStatsOf(["10|12|0"]).recorded, null, "ci を渡さなければ数えない");
  const c2 = intakeCaveatOf([ip("a", "intake")], itmStatsOf(["10|12|0", "11|13|0", "12|14|0"], [true, true, false]));
  assert.match(c2?.line ?? "", /ブレインの材料に間に合った 0\/3（記録には届く 2\/3）/, "材料と記録を並べて出す（記録の数を『間に合った』と読まない）");
  assert.match(intakeReachPhrase(itmStatsOf(["10|12|1"], [true])), /^ブレインの材料に間に合った 1\/1（記録には届く 1\/1）$/);
  assert.equal(intakeCaveatOf([ip("a", "intake")], itmStatsOf(["10|12|1", "11|13|1", "12|14|0"])), null, "半分以上間に合えば出さない");
  assert.equal(intakeCaveatOf([ip("b", "desk")], itmStatsOf(["10|12|0"])), null, "入口の部品が無ければ出さない");
  assert.equal(intakeCaveatOf([ip("a", "intake")], itmStatsOf([])), null, "本番の番が無ければ出さない");
});
ok("2択の道はブレインが先に挙げた道で分ける（4つに入らないを減らす）", () => {
  assert.equal(primaryRouteOf("2択（AIX:estimate_sheet｜2段:check）"), "AIX:estimate_sheet");
  assert.equal(primaryRouteOf("2択(2段:check|AIX:x)"), "2段:check", "半角の括弧と縦線");
  assert.equal(primaryRouteOf("返信"), "返信");
  assert.equal(primaryRouteOf(""), null);
  assert.equal(loopTypeOfMiss({ layer: "brain", got: "2択（AIX:estimate_sheet｜2段:check）", accept: ["返信"] }), "q.reply_aix", "返信の番に AIX を先に挙げた");
  assert.equal(loopTypeOfMiss({ layer: "brain", got: "2択（AIX:estimate_sheet｜2段:check）", accept: ["AIX:property_check_result"] }), "q.aix_kind", "AIX の番で別のボタンを先に");
  assert.equal(loopTypeOfMiss({ layer: "linkage", got: "2択（AIX:estimate_sheet｜2段:check）", accept: ["返信"] }), "l.material_said_missing", "返信で答えられる番に材料の不足");
  assert.equal(loopTypeOfMiss({ layer: "brain", got: "2択（）", accept: ["返信"] }), null, "中の読めない2択は4つに入らない（捨てずに数える）");
});
// ── 2026-12-26 作業員W1（#1763 (c)）: 束の型 → 第2の竹内の仕事の進め方の考え（構造）と悪い入力
ok("束の考え（4つの考え＋型の考え・知らない id が無い・柱4 は地図の点検）", () => {
  const known = workThoughts().map((t) => t.id);
  assert.deepEqual(loopThoughtProblems(known), [], "本物の表は自己点検が空");
  for (const k of Object.keys(LOOP_TYPES) as LoopTypeKey[]) {
    const th = loopThoughtsOf(k);
    assert.ok(th.length >= 1, `${k}: 考えが1つ以上`);
    for (const base of LOOP_KIND_THOUGHTS[LOOP_TYPES[k].kind]) assert.ok(th.includes(base), `${k}: 4つの考え ${base} を持つ`);
    assert.equal(new Set(th).size, th.length, `${k}: 重ねない`);
  }
  assert.deepEqual(loopThoughtsOf("q.reply_aix"), ["em:root_first", "em:cause_by_numbers"], "質＝根本から＋原因は数で確かめる（12/27 ecfbebff）");
  assert.deepEqual(loopThoughtsOf("l.decision_reach"), ["em:connect_first", "em:exam_linkage"], "連携＝つなぐ・試験は連携を数える");
  assert.deepEqual(loopThoughtsOf("f.material_absent"), ["em:foundation_subdivide"], "土台＝土台→細分化");
  assert.deepEqual(loopThoughtsOf("f.map_hole"), ["em:foundation_subdivide", MAP_AXIS_THOUGHT], "地図の穴＝土台＋地図を軸の点検");
  assert.deepEqual(loopThoughtsOf("t.gold_conflict"), ["em:near_takeuchi"], "正解の食い違い＝竹内さんならどうするか");
  assert.deepEqual(loopThoughtsOf("x.unknown"), [], "型が表に無ければ空");
  for (const [k, t] of Object.entries(LOOP_TYPES)) if (t.pillar === 4) assert.ok(loopThoughtsOf(k).includes(MAP_AXIS_THOUGHT), `${k}: 柱4 は地図の点検`);
  // 悪い入力: 考えの無い整理の型・知らない考え・柱4 なのに地図の点検が無い・表に無い型に付けた考え
  const types: Record<string, LoopType> = {
    "t.x": { kind: "tidy", pillar: 9, row: null, head: "試験の輪: 考えの無い型の見本", ja: "x" },
    "q.y": { kind: "quality", pillar: 4, row: null, head: "試験の輪: 柱4 の型の見本", ja: "y" },
  };
  const probs = loopThoughtProblems(known, types, LOOP_KIND_THOUGHTS, { "q.y": ["em:no_such"], "z.none": ["em:root_first"] });
  assert.ok(probs.some((p) => p === "t.x: 考えが無い"), "考えの無い型を止める");
  assert.ok(probs.some((p) => p === "q.y: 知らない考え em:no_such"), "知らない考えを止める");
  assert.ok(probs.some((p) => p.startsWith("q.y: 柱4（地図の土台）なのに")), "柱4 の地図の点検の抜けを止める");
  assert.ok(probs.some((p) => p === "z.none: 型の表に無い型に考えを付けた"), "表に無い型への考えを止める");
  assert.ok(Object.keys(LOOP_TYPE_THOUGHTS).every((k) => k in LOOP_TYPES), "型ごとの考えは表の型だけ");
});
ok("地図の点検の束（穴は1束に合流・葉は別の束・合流の葉は数えない）", () => {
  const holes = { "no_act（一手が読めない）": 17, "move_not_in_table（その駅・分かれ道で竹内さんの一手が表に無い）": 10, "no_station（駅が分からない（地図の穴））": 2, "signal_mismatch（一手の葉はあるが入る合図が合わない）": 1, "bad": 0 };
  const top = [
    { kind: "no_act", station: "proposing", branch: "silent", act: "aix:unknown", n: 7 },
    { kind: "move_not_in_table", station: "interested", branch: "condition_change", act: "aix:zenryoku_support", n: 1 },
    { kind: "no_station", station: null, branch: null, act: "reply:x", n: 2 },
  ];
  const bs = mapBundlesOf({ holes, top, unused: ["va_lapsed", "join_apply"], ruleless: ["cr_phone", "va_wait_day", "cr_phone"], joins: ["join_apply"] });
  assert.deepEqual(bs.map((b) => [b.type, b.source, b.n]), [["f.map_hole", "map_check", 30], ["f.map_leaf_bare", "map_check", 3]], "穴は番の数で1束・葉は葉の数で1束");
  const h = bs[0];
  assert.match(h.why, /（no_act 17・move_not_in_table 10・no_station 2・signal_mismatch 1）$/, "穴の種類ごとの数（多い順）");
  assert.deepEqual(h.cells.map((c) => [c.foundation, c.scene, c.n]), [["no_act", "proposing|silent", 7], ["no_station", "-|-|reply:x", 2], ["move_not_in_table", "interested|condition_change|aix:zenryoku_support", 1]], "上位の穴: 種類×駅|分かれ道（読めない一手 aix:unknown は書かない）");
  assert.deepEqual(bs[1].ids, ["cr_phone", "va_wait_day", "va_lapsed"], "決まりの無い葉と使われない葉（重ねない・合流の葉 join_apply は数えない）");
  assert.match(bs[1].why, /決まりの無い葉 2・使われない葉 1/);
  const place = placeBundle(h, Object.entries(KNOWN_CHILD_PARENT).map(([id, p]) => ({ id: Number(id), title: "", stage: "todo", parent_id: p })));
  assert.deepEqual([place.action, place.rowId, place.parentId, place.problem], ["bundle", 1762, PILLAR_ROW[4], undefined], "柱4 の子 #1762（地図を軸の点検）に束ねる");
  const note = loopNoteOf(h, "12/26");
  assert.match(note, /: 30件・穴×駅\|分かれ道の上位 no_act×proposing\|silent 7／.*・考え em:foundation_subdivide,em:map_axis_check$/, "一言は穴の上位と考え");
  assert.deepEqual(loopNotesOf(note), [{ day: "12/26", type: "f.map_hole", n: 30 }], "考えを付けても数の読み戻しは同じ");
  // 悪い入力: 元が無い・0 だけ・種類の読めない鍵
  assert.deepEqual(mapBundlesOf({}), [], "元が無ければ束を作らない");
  assert.deepEqual(mapBundlesOf({ holes: { "no_act（x）": 0, "（頭の無い鍵）": 5 }, unused: ["join_apply"], joins: ["join_apply"] }), [], "0 と種類の読めない鍵と合流の葉だけなら束なし");
});
// 2026-12-26 作業員W1（#1830 ③）: 朝の core:intake_reach:in_time は itm の ready（ブレインの材料に間に合った）・recorded は ci（記録に入った）。分母は渡した番の全部
ok("朝の入口の届き: in_time は itm の ready・recorded は ci・時刻の記録が無い番は間に合っていない側", () => {
  const c = intakeReachCounts([
    { itm: "1.2|3.4|1", ci: "x" }, { itm: "1.0|3.0|0", ci: "x" }, { itm: "-|2.0|0", ci: "x" },
    { ci: "x" }, { itm: "bad", ci: "" }, { itm: "1.0||1" }, { itm: 5 as unknown, ci: 7 as unknown },
  ]);
  assert.deepEqual(c, { n: 7, inTime: 1, recorded: 4, noItm: 4 }, "ready は1番だけ・記録は ci の文字のある4番・時刻の記録が読めない4番（無い・形違い・秒が空・文字でない）");
  assert.ok(c.inTime <= c.n && c.recorded <= c.n);
  assert.deepEqual(intakeReachCounts([]), { n: 0, inTime: 0, recorded: 0, noItm: 0 });
  assert.equal(intakeReachCountsPhrase(c), "入口の読みがブレインの材料に間に合った 14%（1/7）・記録には届く 57%（4/7）・時刻の記録なし 4");
  assert.equal(intakeReachCountsPhrase(intakeReachCounts([])), "入口の読みがブレインの材料に間に合った —（0/0）・記録には届く —（0/0）", "番が無い日は割合を出さない");
  // 悪い入力: 記録に入っただけの番（ci だけ・itm の ready が 0）を「間に合った」に数えない（11/28 #749 を閉じた数え方に戻らない）
  const onlyRec = intakeReachCounts(Array.from({ length: 10 }, () => ({ itm: "1|9|0", ci: "x" })));
  assert.equal(onlyRec.inTime, 0); assert.equal(onlyRec.recorded, 10);
  assert.match(intakeReachCountsPhrase(onlyRec), /間に合った 0%（0\/10）・記録には届く 100%（10\/10）/);
});
console.log(`exam-fix-loop ok ${n}`);
