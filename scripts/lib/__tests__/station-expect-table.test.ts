// npx tsx scripts/lib/__tests__/station-expect-table.test.ts
// 2026-12-28 作業員W1（台帳 #1964）: 駅の想定の表の作り（作り物の番だけ・お客様の文も会話の本物の id も入れない）
//   構造を見る: 数える番（scope in・地図の駅・除く会話）／次の駅（申込に入った時は applying）／本人と確かめた一手だけ／薄いマス（thinN）は表に入れない／
//   申込までの日と手／その会話を除いた Brier（戻し方も）／W2 の朝の数から段を読む／問題集から会話の頭8字を拾う／書く時刻の門
//   2026-12-29 #1964（fb3df722 ②）: 素朴な基準の門の数（gate1）を朝の数の1行から写す（欄の順・駅の段・古さ・形）・表に入れる／入れない
import assert from "node:assert/strict";
import { brierLooOf, buildStationExpectTable, examConvsOf, expectSamplesOf, level1FromYardstick, next1GateOf, STATION_EXPECT_THIN_N, type ExpectSample, type ExpectTurn } from "../station-expect-table";
import { stationExpectTableOf, stationExpectLineOf, stationExpectNextOpenOf, type ExpectNextGate } from "../../../app/lib/station-expect";
import type { Milestones } from "../turn-outcomes";
import { nightWriteOk } from "../../station-expect-build";

const NODES = { hearing: { name: "ヒアリング" }, pickup: { name: "物件出し" }, proposing: { name: "提案" }, estimate: { name: "見積" } };
const FP = "ftest";
const H = 3_600_000, D = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();
const BASE = Date.parse("2026-10-01T01:00:00.000Z"); // JST 10:00
/** 1つの会話: ヒアリング → 物件出し → 提案 → 見積 → 申込以降（apply=true の時）。会話ごとに1時間ずつずらす */
function conv(k: number, o: { apply?: boolean; noisePick?: boolean; scene?: string } = {}): ExpectTurn[] {
  const c = `c${String(k).padStart(7, "0")}`, t0 = BASE + k * H;
  const at = (d: number) => iso(t0 + d * D);
  const xs: ExpectTurn[] = [
    { conv: c, at: at(0), scope: "in", station: "hearing", act: "reply:promise", writerSrc: "device", scene: o.scene ?? "cost" },
    { conv: c, at: at(1), scope: "in", station: "pickup", act: "aix:property_send", writerSrc: "device", moves: { pressed_aix: 1 }, scene: "property_share" },
    { conv: c, at: at(2), scope: "in", station: "proposing", act: "reply:answer", writerSrc: "device", scene: "question" },
    { conv: c, at: at(3), scope: "in", station: "estimate", act: "aix:estimate_sheet", writerSrc: "device", moves: { pressed_aix: 1 }, scene: "cost" },
  ];
  // 揺れの番（書き手が文の癖からの推定）: 駅の番には数えるが、一手の数には入れない
  if (o.noisePick) xs.push({ conv: c, at: at(1.5), scope: "in", station: "pickup", act: "reply:promise", writerSrc: "style", scene: "other" });
  // 数えない番: 対象の外
  xs.push({ conv: c, at: at(0.5), scope: "out", station: "hearing", act: "reply:promise", writerSrc: "device" });
  if (o.apply) xs.push({ conv: c, at: at(5), scope: "post_apply", station: "applying", act: "reply:answer", writerSrc: "device" });
  return xs;
}
const convIds = (n: number) => Array.from({ length: n }, (_, k) => `c${String(k + 1).padStart(7, "0")}`);

// 6会話（3つが申込以降の番あり＋節目の申込の日・1つは節目の申込の日だけ・2つは申込なし）。申込30日は節目の日で読む（turn-outcomes.turnOutcomeOf）
const turns: ExpectTurn[] = [1, 2, 3, 4, 5, 6].flatMap((k) => conv(k, { apply: k <= 3, noisePick: k === 1, scene: k === 6 ? "other" : "cost" }));
const milestones = new Map<string, Milestones>([
  ["c0000001", { applied: "2026-10-06" }], ["c0000002", { applied: "2026-10-06" }], ["c0000003", { applied: "2026-10-06" }], ["c0000004", { applied: "2026-10-12" }],
]);
const snapshotAt = "2026-12-27T17:00:00.000Z";
const actName = (a: string) => `読み:${a}`;
/** 素朴な基準の門が開く朝の数（12/29 の本番の朝の数と同じ形） */
const GATE: ExpectNextGate = { level: "駅×場面", hit: 43.9, naive: 40.1, from: "shape_record.one.split／shape_record.station", day: "2026-12-27" };
const input = { turns, milestones, snapshotAt, nodes: NODES, actName, mapFp: FP, mapV: "m1", level1: "駅×場面" as const, level1From: "試験", gate1: GATE, builtAt: snapshotAt };

// 数える番
{
  const ss = expectSamplesOf(input);
  assert.equal(ss.length, 6 * 4 + 1, "scope in・地図の駅の番だけ（対象の外・申込以降の番は数えない）");
  assert.ok(ss.every((s) => s.node in NODES));
  const est = ss.filter((s) => s.node === "estimate");
  assert.deepEqual(est.map((s) => s.y1), ["applying", "applying", "applying", "applying", null, null], "見積の次: 申込以降の番（3つ）と節目の申込の日（1つ）は applying");
  assert.deepEqual(est.map((s) => s.ap), [true, true, true, true, false, false], "申込30日（窓は閉じている）");
  assert.deepEqual(est.slice(0, 3).map((s) => [s.dA, s.mA]), [[2, 1], [2, 1], [2, 1]], "申込までの日・手（今の番を含む）");
  const hr = ss.find((s) => s.conv === "c0000001" && s.node === "hearing")!;
  assert.deepEqual([hr.y1, hr.dA, hr.mA], ["pickup", 5, 5], "ヒアリングの次は物件出し・申込まで5日・5手（揺れの番も手に入る）");
  const noise = ss.find((s) => s.conv === "c0000001" && s.node === "pickup" && s.act === "reply:promise")!;
  assert.equal(noise.own, false, "書き手が推定の番は本人の一手でない");
  assert.equal(ss.find((s) => s.conv === "c0000006" && s.node === "hearing")!.sceneKey, null, "other の場面はマスなし");
  const ex = expectSamplesOf({ ...input, excludeConvs: new Set(["c0000001", "c0000002"]) });
  assert.equal(ex.length, 4 * 4, "除く会話の番は数えない");
}

// 表
{
  const t = buildStationExpectTable(input);
  assert.ok(stationExpectTableOf(t, { mapFp: FP, nowMs: Date.parse(snapshotAt) + H }), "作った表は読みの門を通る");
  assert.equal(t.thinN, STATION_EXPECT_THIN_N);
  assert.deepEqual(Object.keys(t.rows).sort(), ["estimate", "hearing", "pickup", "proposing"]);
  const hr = t.rows.hearing;
  assert.deepEqual([hr.n, hr.c, hr.nxN, hr.nx], [6, 6, 6, [["pickup", 6]]]);
  assert.deepEqual(hr.ap, [4, 6], "申込30日: 6番のうち4番");
  assert.deepEqual(hr.mv.map((m) => [m.act, m.n, m.nxN, m.src]), [["reply:promise", 6, 6, "takeuchi"]]);
  const pk = t.rows.pickup;
  assert.equal(pk.n, 7, "揺れの番も駅の番には入る");
  assert.deepEqual(pk.mv.map((m) => [m.act, m.n]), [["aix:property_send", 6]], "揺れの番の一手は入れない");
  assert.deepEqual(t.rows.estimate.nx, [["applying", 4]]);
  assert.equal(t.rows.estimate.nxN, 4);
  assert.deepEqual(t.rows.estimate.mv, [], "次の駅が分かる番が thinN に届かない一手は入れない");
  assert.equal(t.rows.estimate.dA, 2);
  // 場面のマス: 太い物だけ（ヒアリング×cost は 5番＝入る・other は鍵なし・見積×cost は次が分かる番 4＝入らない）
  assert.deepEqual(Object.keys(t.cells["駅×場面"] ?? {}).sort(), ["hearing > cost", "pickup > property_share", "proposing > question"]);
  assert.equal(t.cells["駅×場面"]!["hearing > cost"].nxN, 5);
  // 名前・一手の読み・記録・元の数
  assert.equal(t.names.applying, "applying", "地図に無い id はそのまま");
  assert.equal(t.names.pickup, "物件出し");
  assert.equal(t.acts["aix:property_send"], "読み:aix:property_send");
  assert.deepEqual([t.record.from, t.record.to, t.record.turns, t.record.convs], ["2026-10-01", "2026-10-04", 25, 6]);
  assert.ok(t.srcCounts && t.srcCounts.takeuchi > 0 && t.srcCounts.staff_polished === 0 && t.srcCounts.backoff === 0, "今は本人のマスだけ（#2002 が磨いた従業員を埋める）");
  assert.equal(t.excludedConvs, 0);
  // 2026-12-31 #2098（KB b1092e9e）: 正は時刻をそろえた数え（fit・その番の時に札が分かった番だけ）。ここの記録は4日だけ＝申込30日の札はどの番の時にもまだ分からない
  //   （窓の30日が閉じていない）＝全部読めない。その会話を除く古い数えは参考（fitLoo）。時刻をそろえた数えの中身は map-time-cut.test.ts
  assert.ok(t.fit && t.fit.apply30.cut === "time" && t.fit.apply30.n === 0 && t.fit.apply30.base === null && (t.fit.apply30.noPred ?? 0) > 0, JSON.stringify(t.fit?.apply30));
  assert.ok(t.fitLoo && t.fitLoo.apply30.n > 0 && t.fitLoo.apply30.base !== null && t.fitLoo.apply30.cut === undefined);
  const text = JSON.stringify(t);
  for (const c of convIds(6)) assert.ok(!text.includes(c), "表に会話の id を入れない");
  // 1行まで: ヒアリング×cost のマス
  const l = stationExpectLineOf(t, { node: "hearing" }, "cost")!;
  assert.ok(l && l.src === "takeuchi" && l.line.includes("次の駅（この駅でこの場面の本人 5番）: 物件出し 100%"), l?.line);
  // 薄い線を上げると行が減る
  const thick = buildStationExpectTable({ ...input, thinN: 7 });
  assert.deepEqual(Object.keys(thick.rows), ["pickup"], "thinN 7 に届くのは物件出し（7番）だけ");
  assert.deepEqual(thick.rows.pickup.mv, [], "一手は 6番で届かない");
  // 除く会話（試験の写し）
  const ex = buildStationExpectTable({ ...input, excludeConvs: new Set(["c0000001"]) });
  assert.equal(ex.excludedConvs, 1);
  assert.equal(ex.rows.hearing.n, 5);
}

// その会話を除いた Brier
{
  const s = (conv: string, ap: boolean | null, node = "hearing"): ExpectSample => ({ conv, atMs: 0, node, sceneKey: null, act: null, own: false, y1: null, ap, vw: null, dA: null, mA: null });
  const four = [s("a", true), s("b", true), s("c", false), s("d", false)];
  assert.deepEqual(brierLooOf(four, "ap", () => [], 3), { n: 4, convs: 4, brier: 0.4444 }, "除いた3番の割合で当てる（2/3・1/3）");
  assert.deepEqual(brierLooOf([s("a", true), s("b", true), s("c", true)], "ap", () => [], 2), { n: 3, convs: 3, brier: 0 });
  assert.deepEqual(brierLooOf([s("a", true), s("a", false)], "ap", () => [], 1), { n: 0, convs: 1, brier: null }, "同じ会話の番は互いに使わない（残りが無い）");
  assert.equal(brierLooOf([s("a", null), s("b", null)], "ap", () => []).n, 0, "結果の分からない番は数えない");
  // 細かい鍵が薄い番は上の段（全部）へ戻す
  const mixed = [s("a", true, "x"), s("b", true, "x"), s("c", true, "x"), s("d", false, "y")];
  const byNode = brierLooOf(mixed, "ap", (z) => [z.node], 2);
  assert.equal(byNode.n, 4);
  // x の3番は x の残り2番（どちらも申込）で p=1 → 0・y の1番は y が薄いので全部の残り3番（3/3）で p=1 → 1
  assert.equal(byNode.brier, 0.25);
}

// W2 の朝の数から1手先の段
{
  assert.equal(level1FromYardstick(null).level1, "駅×場面", "数が無い日は ⓪-2 の決め");
  assert.equal(level1FromYardstick({ shape_record: { use_line: false } }).level1, "駅");
  assert.equal(level1FromYardstick({ shape: { use_line: true } }).level1, "駅×場面");
  assert.equal(level1FromYardstick({ shape_record: { use_line: false }, shape: { use_line: true } }).level1, "駅", "記録の線が先");
  assert.equal(level1FromYardstick({ shape: { use_line: "yes" } }).level1, "駅×場面", "真偽でない値は読まない");
  assert.ok(level1FromYardstick({ shape_record: { use_line: true } }).from.includes("shape_record"));
}

// 2026-12-29 #1964（fb3df722 ②）: 素朴な基準の門の数を W2 の朝の数（backdata:map:next1 の1行）から写す
{
  const NOW = Date.parse("2026-12-29T13:30:00Z"); // JST 12/29 22:30（夜の鎖で表を作る時）
  const det = { shape: { level: "駅×場面", station: 36, one: { split: 40.4 } }, shape_record: { level: "駅×場面", station: 40.1, one: { split: 43.9 } } };
  assert.deepEqual(next1GateOf(det, "駅×場面", "2026-12-29", NOW), { level: "駅×場面", hit: 43.9, naive: 40.1, from: "shape_record.one.split／shape_record.station", day: "2026-12-29" }, "記録の欄が先（level1FromYardstick と同じ順）");
  assert.deepEqual(next1GateOf({ shape: det.shape }, "駅×場面", "2026-12-29", NOW), { level: "駅×場面", hit: 40.4, naive: 36, from: "shape.one.split／shape.station", day: "2026-12-29" }, "記録の欄が無ければ表の欄");
  assert.deepEqual(next1GateOf({ shape_record: { level: "駅×札", station: 1, one: { split: 2 } }, shape: det.shape }, "駅×場面", "2026-12-29", NOW)?.from, "shape.one.split／shape.station", "段の違う欄は飛ばす");
  assert.deepEqual(next1GateOf(det, "駅", "2026-12-29", NOW), { level: "駅", hit: 40.1, naive: 40.1, from: "shape_record.station", day: "2026-12-29" }, "駅の段は素朴な基準そのもの");
  assert.equal(stationExpectNextOpenOf({ level1: "駅", gate1: next1GateOf(det, "駅", "2026-12-29", NOW)! }), false);
  assert.equal(stationExpectNextOpenOf({ level1: "駅×場面", gate1: next1GateOf(det, "駅×場面", "2026-12-29", NOW)! }), true);
  assert.equal(stationExpectNextOpenOf({ level1: "駅×場面", gate1: next1GateOf({ shape_record: { level: "駅×場面", station: 31.6, one: { split: 31 } } }, "駅×場面", "2026-12-29", NOW)! }), false, "12/29 の2手先の形（31.0 対 31.6）は閉じる");
  // 古さ: 2日前まで写す・3日前・今日より先・読めない日は写さない（JST の日で数える）
  assert.ok(next1GateOf(det, "駅×場面", "2026-12-27", NOW), "2日前まで");
  assert.equal(next1GateOf(det, "駅×場面", "2026-12-26", NOW), null, "3日前");
  assert.equal(next1GateOf(det, "駅×場面", "2026-12-30", NOW), null, "今日より先");
  assert.ok(next1GateOf(det, "駅×場面", "2026-12-30", Date.parse("2026-12-29T15:00:00Z")), "JST 12/30 0時は 12/30 の朝の数を写す");
  assert.equal(next1GateOf(det, "駅×場面", "2026-12-29", Date.parse("2026-12-28T14:59:00Z")), null, "JST 12/28 23:59 から見た 12/29 は先");
  for (const bad of ["x", null, 20261229, ""]) assert.equal(next1GateOf(det, "駅×場面", bad, NOW), null, String(bad));
  // 形: 数でない・欄が無い・detail が無い
  assert.equal(next1GateOf({ shape: { level: "駅×場面", station: "36", one: { split: 40 } } }, "駅×場面", "2026-12-29", NOW), null);
  assert.equal(next1GateOf({ shape: { level: "駅×場面", station: 36, one: { split: null } } }, "駅×場面", "2026-12-29", NOW), null);
  assert.equal(next1GateOf({ shape: { level: "駅×場面", station: 36 } }, "駅×場面", "2026-12-29", NOW), null);
  assert.equal(next1GateOf(null, "駅×場面", "2026-12-29", NOW), null);
  assert.equal(next1GateOf({}, "駅", "2026-12-29", NOW), null);
  // 表に入れる: 数がある時だけ欄を作る（無い時は欄が無い＝読む側は次の駅の割合を出さない）
  const withGate = buildStationExpectTable(input), noGate = buildStationExpectTable({ ...input, gate1: null });
  assert.deepEqual(withGate.gate1, GATE);
  assert.ok(!("gate1" in noGate), "欄を作らない");
  assert.ok(stationExpectTableOf(noGate, { mapFp: FP, nowMs: Date.parse(snapshotAt) }), "欄の無い表も読む");
  assert.ok(stationExpectLineOf(withGate, { node: "hearing" }, "cost")!.line.includes("次の駅（"));
  const ln = stationExpectLineOf(noGate, { node: "hearing" }, "cost");
  assert.ok(!ln || !ln.line.includes("次の駅（") && !ln.line.includes("次の駅〔"), ln?.line);
}

// 問題集から会話の頭8字（id の形だけ）
{
  const txt = JSON.stringify([{ id: "q1", conv: "abcdef12-0000-4000-8000-000000000000" }, { id: "q2", conv: "0123abcd" }, { id: "q3", conv: "not-an-id" }, { id: "q4", note: "abcdef99-0000" }]);
  assert.deepEqual([...examConvsOf(txt)].sort(), ["0123abcd", "abcdef12"]);
  assert.equal(examConvsOf("").size, 0);
}

// 書く時刻の門（JST 22〜8時だけ）
{
  const jst = (s: string) => Date.parse(`${s}+09:00`);
  assert.equal(nightWriteOk(jst("2026-12-28T22:00:00")), true);
  assert.equal(nightWriteOk(jst("2026-12-29T03:00:00")), true);
  assert.equal(nightWriteOk(jst("2026-12-29T08:59:00")), true);
  assert.equal(nightWriteOk(jst("2026-12-29T09:00:00")), false);
  assert.equal(nightWriteOk(jst("2026-12-28T13:00:00")), false);
  assert.equal(nightWriteOk(jst("2026-12-28T21:59:00")), false);
}
console.log("station-expect-table: ok");
