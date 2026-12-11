// 2026-11-30 作業員L（穴の集め口）
// 実行: npx tsx scripts/lib/__tests__/gap-intake.test.ts
import assert from "node:assert/strict";
import { gapsFromExamLessons, gapsFromChain, gapsFromSceneTree, gapsFromAixAsReply, existingWorkOf, intakeOf, appendHistory, intakeMorningLine, closeOf } from "../gap-intake";
import { gapKeyOf } from "../gap-types";

const D = "2026-11-30";
// 見つけ口ごとの読み
const ex = gapsFromExamLessons({ drafts: [{ scene: "ack", expected_act: "AIX:a", got_act: "返信", miss_kind: "scene_misread", dedupe_key: "exam:FOO_BAR:q094:x" }] }, D);
assert.deepEqual([ex[0].source, ex[0].cause, ex[0].examIds, ex[0].fixSwitch], ["exam_miss", "misread", ["q094"], "FOO_BAR"]);
assert.equal(gapsFromChain({ added: [{ key: "pickup+急ぎ", move: "reply:promise", n: 5 }] }, D)[0].count, 5);
assert.deepEqual(gapsFromSceneTree({ deadEnds: { unknown: ["分:move_in_later（6）", "interested"] } }, D).map((x) => [x.station, x.count]), [["分:move_in_later", 6], ["interested", 1]]);
const ar = gapsFromAixAsReply([{ conv: "36bb96d9-xx", at: "2026-11-26T04:33:11Z", scene: "返信:条件提示", staff_aix: [{ aix_type: "viewing_invite" }] }], D);
assert.deepEqual([ar[0].cause, ar[0].convs, ar[0].samples], ["aix_turn_as_reply", ["36bb96d9"], [{ conv: "36bb96d9", at: "2026-11-26T04:33:11Z" }]]);
// 重ねない: スイッチ名・題・コミット名
const gap = { ...ex[0], key: gapKeyOf(ex[0]) };
assert.deepEqual(existingWorkOf(gap, [{ id: 9, title: "x", stage: "built_off", switch_name: "FOO_BAR" }], []), { ledgerId: 9, commit: null });
assert.deepEqual(existingWorkOf(gap, [{ id: 9, title: "x", stage: "done", switch_name: "FOO_BAR" }], []), { ledgerId: null, commit: null }, "済んだ行には重ねない");
const ch = { ...gapsFromChain({ added: [{ key: "pickup+急ぎ", move: "reply:promise", n: 5 }] }, D)[0] }; const chG = { ...ch, key: gapKeyOf(ch) };
assert.equal(existingWorkOf(chG, [], ["feat(作業員A): 連鎖の型 pickup+急ぎ→reply:promise を足す"]).commit !== null, true);
// 閉じる: on の日の前後の履歴
const hist = { [gap.key]: [{ day: "2026-11-20", count: 10 }, { day: "2026-11-21", count: 10 }, ...[23, 24, 25, 26, 27, 28, 29].map((d) => ({ day: `2026-11-${d}`, count: 2 }))] };
assert.equal(closeOf({ ...gap }, hist, new Map([["FOO_BAR", "2026-11-22T10:00:00Z"]])), "closed");
assert.equal(closeOf({ ...gap }, hist, new Map()), "wait");
// 1晩: 同じ穴はまとめる・候補は問題の無い穴の実物の番
const r = intakeOf({ parts: [...ex, ...ex, ...ar], ledger: [{ id: 9, title: "x", stage: "on", switch_name: "FOO_BAR" }], commits: [], hist: {}, onAt: new Map() });
assert.deepEqual([r.found, r.stacked, r.examCandidates.length], [2, 1, 1]);
assert.equal(r.gaps.find((x) => x.source === "exam_miss")!.count, 2);
assert.equal(intakeMorningLine(r), "- 穴の集め口（gap-intake）: 見つけた 2・重ねた（台帳か枝に同じ仕事）1・閉じた 0・直っていない 0・試験の問題の候補 1");
const h2 = appendHistory({}, r.gaps, D); assert.equal(Object.values(h2)[0].length, 1);
assert.equal(appendHistory(h2, r.gaps, D)[r.gaps[0].key].length, 1, "同じ日は上書き");
console.log("gap-intake ok 6");
// 2026-11-30 残りの口
import { gapsFromFoundGapRows, gapsFromPromiseLife, gapsFromSceneGrid, gapsFromDutyCoverage } from "../gap-intake";
{
  const fg = gapsFromFoundGapRows([{ id: 5, title: "穴の題", stage: "todo" }, { id: 6, title: "済んだ", stage: "done" }], D);
  assert.deepEqual(fg.map((x) => [x.ledgerId, x.source]), [[5, "found_gap"]]);
  const pl = gapsFromPromiseLife([{ metric: "promise_life:kept_in_time", value: 68.3, n: 126 }, { metric: "promise_life:find_miss", value: 8.2, n: 195 }, { metric: "promise_life:record_fact", value: 96, n: 141 }, { metric: "promise_life:conductor_reach", value: 50, n: 0 }], D);
  assert.deepEqual(pl.map((x) => [x.what, x.count]), [["約束の一生 ⑤期限内に果たしたが線に届かない", 17], ["約束の一生 ①見つけるの外れが線に届かない", 3]], "線に届かない段だけ・n 0 は数えない");
  const sg = gapsFromSceneGrid([{ id: "n.chrono", cells: { ack: 0, cost: 2 }, all: 3 }], D);
  assert.deepEqual(sg.map((x) => [x.foundation, x.scene, x.cause]), [["n.chrono", "ack", "misread"]]);
  const dc = gapsFromDutyCoverage({ noDuty: ["l.x"], unlistedMarks: ["m1"] }, D);
  assert.deepEqual(dc.map((x) => x.what), ["受け持ち表に行が無い土台", "部品の表に無い材料の印 m1"]);
  console.log("gap-intake 残りの口 ok 4");
}
// 2026-11-30 作業員L: 付く先の無い穴→A の gap-unplaced の案（番の実物は会話の頭8字で付ける）
import { unplacedOf, unplacedMorningLine } from "../gap-intake";
{
  const base = { source: "scene_grid" as const, cause: "counting" as const, what: "x", count: 1, examIds: [], firstSeen: "d", lastSeen: "d", scene: "ack", station: null };
  const gaps = [
    { ...base, key: "a", foundation: null, convs: ["aaaaaaaa"] },
    { ...base, key: "b", foundation: "n.promise", convs: ["bbbbbbbb"] },
    { ...base, key: "c", foundation: "n.unknown", convs: ["cccccccc"] },
  ];
  const known = { foundations: new Set(["n.promise"]), stations: new Set<string>() };
  const turns = (c: string) => c === "aaaaaaaa" || c === "cccccccc" ? Array.from({ length: 3 }, (_, i) => ({ conv: `${c}${i}`, act: "返信", axes: { cust: "お礼" } })) : [];
  const u = unplacedOf(gaps, known, turns);
  assert.equal(u.unplaced, 2, "土台が空と表に無いの2つ（n.promise は付く）");
  assert.deepEqual(u.byKind, { foundation: 2, map: 0 });
  assert.equal(u.proposals.length, 1, "同じ場面×同じ軸の値で 6番＝n≥5 の案1つ");
  assert.equal(u.proposals[0].needsOwner, false);
  assert.match(unplacedMorningLine(u), /案 1（土台 1・地図 0・竹内さんの決めが要る 0）・付く先の無い穴 2/);
  assert.equal(unplacedOf(gaps, known, () => []).proposals.length, 0, "番の実物が無ければ案にしない（数だけ）");
  console.log("gap-intake 付く先の無い穴 ok 6");
}
// 2026-11-30 作業員L: 並べ順「弱さ×数」・朝の上位3
import { gapDomainOf, rankByWeakness, weakOfCompleteness, weakTopLine } from "../gap-intake";
{
  const mk = (key: string, o: Record<string, unknown>) => ({ key, source: "found_gap", foundation: null, scene: null, station: null, cause: "unknown", what: "x", count: 1, convs: [], examIds: [], firstSeen: "d", lastSeen: "d", ...o }) as never;
  assert.equal(gapDomainOf(mk("a", { what: "輪の段が無い: 費用④つなぎ" })), "費用");
  assert.equal(gapDomainOf(mk("b", { source: "conductor_miss" })), "統括");
  assert.equal(gapDomainOf(mk("c", { source: "exam_miss", scene: "ack" })), "返信");
  assert.equal(gapDomainOf(mk("d", {})), null);
  // 2026-12-12 作業員R1（GAP_DOMAIN_COST_SPLIT・既定 off）: お客様の費用の問いの穴は「見積」・API の費用の穴は「費用」のまま
  const ON = { GAP_DOMAIN_COST_SPLIT: "on" };
  assert.equal(gapDomainOf(mk("e", { what: "頼み事の聞き返し: 費用・金額を聞く（初期費用・見積）" }), { GAP_DOMAIN_COST_SPLIT: "off" }), "費用", "=off で止めると今まで通り");
  assert.equal(gapDomainOf(mk("e", { what: "頼み事の聞き返し: 費用・金額を聞く（初期費用・見積）" }), {}), "見積", "既定 on（12/12 統括役の決め）");
  assert.equal(gapDomainOf(mk("e", { what: "頼み事の聞き返し: 費用・金額を聞く（初期費用・見積）" }), ON), "見積");
  assert.equal(gapDomainOf(mk("f", { what: "11/14 朝の穴: 費用の問い1つで見積の向きにする（細分" }), ON), "見積");
  assert.equal(gapDomainOf(mk("g", { what: "ブレインの健康: 費用: Claude の月" }), ON), "費用");
  assert.equal(gapDomainOf(mk("h", { what: "費用の記録の穴: DeepSeek を直に呼んで llm_u" }), ON), "費用");
  assert.equal(gapDomainOf(mk("i", { what: "付け忘れ: 試験の費用を抑える4つ" }), ON), "費用");
  assert.equal(gapDomainOf(mk("a", { what: "輪の段が無い: 費用④つなぎ" }), ON), "費用");
  assert.equal(gapDomainOf(mk("j", { what: "ブレインの健康: 費用: 試験の確かな悪化" }), ON), "費用");
  const weak = weakOfCompleteness({ reached: ["返信"], notReached: [{ domain: "統括", gap: 0.3 }, { domain: "AIX", gap: 0.1 }] });
  assert.deepEqual(weak, { 返信: 0, 統括: 0.3, AIX: 0.1 });
  const gs = [mk("r", { source: "exam_miss", scene: "ack", count: 9 }), mk("c1", { source: "conductor_miss", count: 2 }), mk("c2", { source: "conductor_miss", count: 5 }), mk("n", { count: 50 })];
  const rk = rankByWeakness(gs, weak);
  assert.deepEqual(rk.map((x) => (x.gap as { key: string }).key), ["c2", "c1", "n", "r"], "弱い分野が上・同じなら数の多い方・分野なしは 0.1・届いた分野は下");
  assert.match(weakTopLine(rk, new Set(["c1"])), /^- 今日いちばん弱い所 上位3.*1\. 統括（差 0\.3）・x（5）・細分化の案 なし｜2\. 統括（差 0\.3）・x（2）・細分化の案 あり｜3\. 分野なし/);
  console.log("gap-intake 弱さ×数 ok 7");
}
// 2026-11-30 作業員L: 渡し済みの頼み（handoffs.jsonl）
import { handoffTitlesOf } from "../gap-intake";
{
  const now = Date.parse("2026-12-01T12:00:00+09:00");
  const txt = ['{"at":"2026-11-30T10:00:00+09:00","to":"作業員L","title":"現状把握の物差しを毎晩1行"}', "壊れた行", '{"at":"2026-11-20T10:00:00+09:00","to":"作業員A","title":"古い頼み"}', ""].join("\n");
  assert.deepEqual(handoffTitlesOf(txt, now), ["頼み（作業員L）: 現状把握の物差しを毎晩1行"], "7日の内だけ・壊れた行は飛ばす");
  console.log("gap-intake 渡し済みの頼み ok 1");
}
