// scripts/lib/__tests__/map-same.test.ts — 毎朝の地図の数に「表が前の朝と同じ（動いていない）」の印（台帳 #2116・#1966 の子・LLM 0・DB 0）
//   構造を見る: 指紋は地図が読む列だけで決まる（並び・ほかの列で変わらない・列は MapRow と同じ）・前の朝の選び方（今日より前で地図の行のある一番新しい日・同じ日は自分と比べない）・
//   比べ方の分かれ道（両方に指紋＝指紋／片方に無い＝表の行の数と駅なし・細かい状態なしの番の数と値／足りない＝ null）・② の読みは印のある朝を数えない（新しい方から3朝）・
//   朝の1行（印が true の朝だけ注・赤でも緑でも・印の無い行は今の字のまま）・朝の点検の配線（書く前・dry でも・前の7日の読みに n と指紋）
//   悪い入力: 番の数と値が同じで中身が違う朝（入れ直し）を「同じ」にしない・前の朝に指紋が無い朝・行が足りない朝・同じ日の2行・文字の数・地図の行の無い日
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mapCheckOf, mapMetricRows, mapTableFpOf, MAP_CHECK_VERSION, MAP_TABLE_FP_COLS, type MapRow } from "../map-check";
import { mapFlowVerdict, mapSameNoteOf, MAP_METRIC } from "../map-red";
import { mapMorningSameOf, mapMorningsOf, mapRead2Of, mapRead2TextOf, mapSameDetailOf, mapSameLineOf, mapSameMarkOf, MAP_SAME_COUNT_METRICS, MAP_SAME_NEED, MAP_SAME_ROWS_METRIC, type MapSameMark, type MapSamePrevRow } from "../map-same";
import { backdataCheckOf, backdataQualityRows, type CheckRow } from "../backdata-check";
import { SHAPE_SCENE, SHAPE_STATION } from "../map-shape-compare";
import type { BackdataMetricRow } from "../backdata-red";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };
const D = 86_400_000;
const T0 = Date.parse("2026-12-01T03:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const cv = (i: number) => `c${String(i).padStart(7, "0")}-0000-0000-0000-000000000000`;
const row = (o: Partial<MapRow> & { source_key: string; turn_at: string }): MapRow => ({ conversation_id: cv(1), route_node: "proposing", route_branch: null, route_substate: null, direction: "前進", direction_detail: null, outcome: null, outcome_stage: "open", episode_no: 1, ...o });
const baseRows = (): MapRow[] => [
  row({ source_key: "msg:1", turn_at: iso(T0), direction_detail: { later: [{ n: "interested", d: 1, br: 0 }] } }),
  row({ source_key: "msg:2", turn_at: iso(T0 + D), route_node: "interested", scene: "price", outcome: { at: iso(T0 + D) } }),
  row({ source_key: "msg:3", turn_at: iso(T0 + 2 * D), conversation_id: cv(2), route_node: null }),
];
const mapName = (k: string) => k.startsWith("backdata:map:");

// 12/29・12/30 の本番の行（quality_daily・2026-12-30 14時台の軽い読み・数と名だけ）。12/30 は版が @2 になり thin・next2 の値だけ変わった（表は同じ）
type Live = Array<[string, number, number]>;
const LIVE_1229: Live = [
  [MAP_SAME_ROWS_METRIC, 1578, 1578],
  [MAP_METRIC.noNode, 7.3, 1288], [MAP_METRIC.noSub, 27.9, 1194], [MAP_METRIC.subMismatch, 45.4, 861], [MAP_METRIC.nodesNoSub, 1, 12], [MAP_METRIC.unknownNames, 0, 1578],
  [MAP_METRIC.thin, 52.9, 119], [MAP_METRIC.goalFront, 16, 25], [MAP_METRIC.next1, 40.4, 945], [MAP_METRIC.next2, 29.1, 598], [MAP_METRIC.reach, 49.7, 953],
  [MAP_METRIC.farMatch, 0, 1578], [MAP_METRIC.unmatched, 0, 1578],
];
const swapLive = (l: Live, m: Record<string, [number, number]>): Live => l.map(([k, v, n]) => (m[k] ? [k, m[k][0], m[k][1]] : [k, v, n]));
const LIVE_1230: Live = swapLive(LIVE_1229, { [MAP_METRIC.thin]: [37, 73], [MAP_METRIC.next2]: [29.9, 598] });
/** 前の朝の行（読みの形・ver と fp は地図の行だけ・fp の無い前の版は null） */
const prevOf = (day: string, l: Live, ver: string, fp: string | null = null): MapSamePrevRow[] => l.map(([metric, value, n]) => ({ day, metric, value, n, ver: mapName(metric) ? ver : null, fp: mapName(metric) ? fp : null }));
/** 今朝の書く前の行（q の形・地図の行の detail に版と数えた表） */
const todayOf = (l: Live, fp: string, ver = MAP_CHECK_VERSION) => l.map(([metric, value, n]) => ({ metric, value, n, detail: mapName(metric) ? { unit: "%", version: ver, table: { rows: 1578, fp } } : { unit: "行" } as Record<string, unknown> }));
const dayMap = (rows: MapSamePrevRow[]) => new Map(rows.map((r) => [r.metric, r] as const));
/** 印を当てた latest（流れの点検が読む形） */
const latestOf = (day: string, today: ReturnType<typeof todayOf>, mark: MapSameMark | null): BackdataMetricRow[] =>
  today.map((r) => ({ day, metric: r.metric, value: r.value, n: r.n, detail: { ...r.detail, ...((mark && mapSameDetailOf(r.metric, mark)) ?? {}) } }));

// ─── 指紋 ─────────────────
t("指紋: 地図が読む列だけで決まる（どの列が変わっても変わる・ほかの列では変わらない）・行の並びに依らない・8字・無い欄と null は同じ", () => {
  const rs = baseRows(), fp = mapTableFpOf(rs);
  assert.match(fp, /^[0-9a-f]{8}$/);
  assert.equal(mapTableFpOf([...rs].reverse()), fp, "並びに依らない");
  assert.equal(mapTableFpOf(rs.map((r) => ({ ...r }))), fp, "同じ中身は同じ指紋");
  const other: Record<string, unknown> = { source_key: "msg:9", conversation_id: cv(9), turn_at: iso(T0 + 9 * D), route_node: "viewed", route_branch: "price_talk", route_substate: "x_sub", direction: "後退", direction_detail: { later: [{ n: "viewed", d: 2, br: 0 }] }, outcome: { at: iso(T0) }, outcome_stage: "won", episode_no: 2, scene: "ack" };
  for (const k of MAP_TABLE_FP_COLS) {
    const changed = rs.map((r, i) => (i === 1 ? ({ ...r, [k]: other[k] } as MapRow) : r));
    assert.notEqual(mapTableFpOf(changed), fp, `${k} が変わると指紋が変わる`);
  }
  const extra = rs.map((r) => ({ ...r, backdata_at: iso(T0 + 5 * D), backdata_src: "fill@9", plan: { a: 1 } }) as unknown as MapRow);
  assert.equal(mapTableFpOf(extra), fp, "地図が読まない列（埋めた時刻・計画）では変わらない");
  assert.equal(mapTableFpOf(rs.map((r) => ({ ...r, scene: null }))), mapTableFpOf(rs.map((r) => { const x = { ...r }; delete (x as { scene?: unknown }).scene; return x; })), "無い欄と null は同じ");
  assert.notEqual(mapTableFpOf(rs.slice(0, 2)), fp, "行が減ると変わる");
  assert.notEqual(mapTableFpOf([...rs, row({ source_key: "msg:4", turn_at: iso(T0 + 3 * D) })]), fp, "行が増えると変わる");
  assert.ok(!fp.includes(cv(1).slice(0, 8)), "会話の id を写さない");
});
t("指紋: 並びの変わらない source_key の付け替え（msg:2→msg:2b）でも変わる（並びのためだけでなく列として入っている）", () => {
  const rs = baseRows(), fp = mapTableFpOf(rs);
  const renamed = rs.map((r) => (r.source_key === "msg:2" ? { ...r, source_key: "msg:2b" } : r));
  assert.deepEqual([...renamed].map((r) => r.source_key).sort(), ["msg:1", "msg:2b", "msg:3"], "並びは同じ（msg:1 < msg:2b < msg:3）");
  assert.notEqual(mapTableFpOf(renamed), fp, "source_key だけが変わると変わる");
});
t("指紋の列は MapRow の列と同じ（地図の数えが読む列を足したら指紋にも入る）", () => {
  const src = readFileSync(join(__dirname, "..", "map-check.ts"), "utf8");
  const m = src.match(/export type MapRow = Pick<CheckRow, ([^>]+)>;/);
  assert.ok(m, "MapRow の型の行");
  const cols = [...m![1].matchAll(/"([a-z_]+)"/g)].map((x) => x[1]).sort();
  assert.deepEqual([...MAP_TABLE_FP_COLS].sort(), cols);
});
t("mapCheckOf の table（行の数・指紋）と、朝の行の全部の detail.table（版は今の MAP_CHECK_VERSION・表の指紋は数え方で変わらない）", () => {
  const rs = baseRows();
  const m = mapCheckOf(rs, null)!;
  assert.deepEqual(m.table, { rows: 3, fp: mapTableFpOf(rs) });
  const q = mapMetricRows(m);
  assert.ok(q.length > 0 && q.every((r) => JSON.stringify(r.detail.table) === JSON.stringify({ rows: 3, fp: m.table.fp }) && r.detail.version === MAP_CHECK_VERSION), "全部の地図の行に同じ数えた表");
  const q2 = mapMetricRows(mapCheckOf([...rs].reverse(), null)!);
  assert.deepEqual(q2.map((r) => [r.metric, r.value, r.n]), q.map((r) => [r.metric, r.value, r.n]), "並びを変えても数は同じ");
});
t("backdata:rows（指紋の無い朝の比べに使う表の行の数）は朝の点検が value も n も表の本線の行の数で書く", () => {
  const rows = [{ ...row({ source_key: "msg:1", turn_at: iso(T0) }), backdata_at: iso(T0 + D), backdata_src: "x" } as CheckRow, { ...row({ source_key: "msg:2", turn_at: iso(T0 + D) }), backdata_at: iso(T0 + D), backdata_src: "x" } as CheckRow];
  const q = backdataQualityRows(backdataCheckOf({ rows, ownerTurns: null, deals: new Map(), nowMs: T0 + 2 * D }), "2026-12-30");
  const r = q.find((x) => x.metric === MAP_SAME_ROWS_METRIC)!;
  assert.deepEqual([r.value, r.n], [2, 2]);
  const nn = q.find((x) => x.metric === MAP_METRIC.noNode)!;
  assert.deepEqual(nn.detail.table, { rows: 2, fp: mapTableFpOf(rows) }, "地図の行の数えた表は同じ行の数");
  assert.deepEqual([...MAP_SAME_COUNT_METRICS], [MAP_METRIC.noNode, MAP_METRIC.noSub]);
  assert.equal(MAP_SAME_NEED, 3);
});

// ─── 比べ方 ─────────────────
t("比べ方: 前の朝が無い＝ null・両方に指紋＝指紋で（同じ＝同じ・違う＝動いた）", () => {
  const a = dayMap(prevOf("2026-12-31", LIVE_1230, "map-check@2", "aaaa1111"));
  assert.deepEqual(mapMorningSameOf(a, null), { same: null, by: null, why: "前の朝の地図の行が無い（初めの朝）" });
  assert.deepEqual(mapMorningSameOf(a, dayMap(prevOf("2026-12-30", LIVE_1230, "map-check@2", "aaaa1111"))), { same: true, by: "fp", why: "地図の列の指紋が同じ（aaaa1111）" });
  assert.deepEqual(mapMorningSameOf(a, dayMap(prevOf("2026-12-30", LIVE_1230, "map-check@2", "bbbb2222"))), { same: false, by: "fp", why: "地図の列の指紋が違う（bbbb2222→aaaa1111）" });
});
t("悪い入力: 番の数と値が全部同じでも指紋が違う朝（入れ直しで中身が変わった）は「同じ」にしない（数だけの比べなら同じと読む）", () => {
  const cur = dayMap(prevOf("2027-01-01", LIVE_1230, "map-check@2", "cccc3333")), prv = dayMap(prevOf("2026-12-31", LIVE_1230, "map-check@2", "bbbb2222"));
  assert.equal(mapMorningSameOf(cur, prv).same, false);
  const curNoFp = dayMap(prevOf("2027-01-01", LIVE_1230, "map-check@2", null));
  assert.equal(mapMorningSameOf(curNoFp, prv).same, true, "指紋が片方に無いと数と値で比べる（だから指紋を書く）");
});
t("比べ方: 前の朝に指紋が無い（この版より前の行）＝表の行の数と駅なし・細かい状態なしの番の数と値で（全部同じ＝同じ・どれか違う＝動いた・名を出す）", () => {
  const cur = (m: Record<string, [number, number]> = {}) => dayMap(prevOf("2026-12-31", swapLive(LIVE_1230, m), "map-check@2", "aaaa1111"));
  const prv = dayMap(prevOf("2026-12-30", LIVE_1230, "map-check@2", null));
  assert.deepEqual(mapMorningSameOf(cur(), prv), { same: true, by: "count", why: "指紋の無い朝・表の行の数と駅なし・細かい状態なしの番の数と値が同じ" });
  assert.deepEqual(mapMorningSameOf(cur({ [MAP_SAME_ROWS_METRIC]: [1590, 1590] }), prv), { same: false, by: "count", why: "指紋の無い朝・番の数か値が違う（表の行）" });
  assert.deepEqual(mapMorningSameOf(cur({ [MAP_METRIC.noNode]: [6.1, 1288] }), prv).why, "指紋の無い朝・番の数か値が違う（駅なし）", "値だけ違う");
  assert.deepEqual(mapMorningSameOf(cur({ [MAP_METRIC.noSub]: [27.9, 1195] }), prv).why, "指紋の無い朝・番の数か値が違う（細かい状態なし）", "番の数だけ違う");
  assert.deepEqual(mapMorningSameOf(cur({ [MAP_METRIC.noNode]: [6.1, 1288], [MAP_METRIC.noSub]: [20, 1194] }), prv).why, "指紋の無い朝・番の数か値が違う（駅なし・細かい状態なし）");
  assert.equal(mapMorningSameOf(cur({ [MAP_METRIC.thin]: [10, 5], [MAP_METRIC.next2]: [1, 598] }), prv).same, true, "ほかの行（数え方の版で変わる thin・next2）は比べに使わない");
  // 前の朝に指紋があり今朝に無い（書き手が古い）も数と値で
  assert.equal(mapMorningSameOf(dayMap(prevOf("2026-12-31", LIVE_1230, "map-check@2", null)), dayMap(prevOf("2026-12-30", LIVE_1230, "map-check@2", "aaaa1111"))).by, "count");
});
t("悪い入力: 指紋の無い朝で比べる行が足りない＝ null（比べられない＝② では数える）・数が文字で来ても数として比べる", () => {
  const prv = dayMap(prevOf("2026-12-30", LIVE_1230, "map-check@2", null).filter((r) => r.metric !== MAP_METRIC.noSub));
  const s = mapMorningSameOf(dayMap(prevOf("2026-12-31", LIVE_1230, "map-check@2", null)), prv);
  assert.deepEqual(s, { same: null, by: null, why: "指紋の無い朝で比べる行（細かい状態なし）が無い（比べられない）" });
  const nulls = dayMap(prevOf("2026-12-30", LIVE_1230, "map-check@2", null).map((r) => (r.metric === MAP_SAME_ROWS_METRIC ? { ...r, n: null } : r)));
  assert.equal(mapMorningSameOf(dayMap(prevOf("2026-12-31", LIVE_1230, "map-check@2", null)), nulls).same, null, "n が null");
  const str = dayMap(prevOf("2026-12-30", LIVE_1230, "map-check@2", null).map((r) => ({ ...r, value: String(r.value), n: String(r.n) })));
  assert.equal(mapMorningSameOf(dayMap(prevOf("2026-12-31", LIVE_1230, "map-check@2", null)), str).same, true, "文字の数");
  const bad = dayMap(prevOf("2026-12-30", LIVE_1230, "map-check@2", null).map((r) => (r.metric === MAP_METRIC.noNode ? { ...r, value: "abc" } : r)));
  assert.equal(mapMorningSameOf(dayMap(prevOf("2026-12-31", LIVE_1230, "map-check@2", null)), bad).same, null, "数でない値");
});
t("朝の並び: 古い順・地図の行の無い日は朝にしない（前の朝にもしない）・同じ日・同じ名の2行目は捨てる", () => {
  const rows: MapSamePrevRow[] = [
    ...prevOf("2026-12-31", LIVE_1230, "map-check@2", "aaaa1111"),
    { day: "2026-12-30", metric: MAP_SAME_ROWS_METRIC, value: 1578, n: 1578 },
    ...prevOf("2026-12-29", LIVE_1229, "map-check@1", null),
    { day: "2026-12-29", metric: MAP_METRIC.noNode, value: 99, n: 99 },
  ];
  const ms = mapMorningsOf(rows);
  assert.deepEqual(ms.map((m) => [m.day, m.prevDay, m.same, m.by]), [["2026-12-29", null, null, null], ["2026-12-31", "2026-12-29", true, "count"]]);
  assert.equal(ms[1].fp, "aaaa1111");
});

// ─── 今朝の印 ─────────────────
t("12/30 の本番の形: 前の朝 12/29（指紋なし・@1）と表の行・駅なし・細かい状態なしが同じ＝同じ（数と値）・値が変わった thin・next2 の前の朝の数と版を残す", () => {
  const mark = mapSameMarkOf(todayOf(LIVE_1230, "aaaa1111"), prevOf("2026-12-29", LIVE_1229, "map-check@1"), "2026-12-30")!;
  assert.deepEqual([mark.day, mark.same, mark.by, mark.prevDay, mark.fp], ["2026-12-30", true, "count", "2026-12-29", "aaaa1111"]);
  assert.deepEqual(mark.prev[MAP_METRIC.thin], { day: "2026-12-29", n: 119, value: 52.9, version: "map-check@1" });
  assert.equal(mark.prev[MAP_SAME_ROWS_METRIC], undefined, "地図の行だけ");
  const nn = mark.read2[MAP_METRIC.noNode];
  assert.deepEqual(nn, { mornings: [{ day: "2026-12-29", value: 7.3, n: 1288 }], skipped: ["2026-12-30"], need: 3, enough: false, down: null });
  assert.equal(mapRead2TextOf(MAP_METRIC.noNode, nn), "駅なし 7.3%（12-29）（1朝・3朝そろわない・除いた朝 12-30）");
  assert.deepEqual(Object.keys(mark.read2).sort(), [MAP_METRIC.noNode, MAP_METRIC.noSub].sort());
});
t("12/31 の朝（入れ直しの後・前の朝はどちらも指紋なし）: 駅なしが減った＝動いた・12/30 は 12/29 と同じ＝② から外す（2朝・3朝そろわない）", () => {
  const prev = [...prevOf("2026-12-29", LIVE_1229, "map-check@1"), ...prevOf("2026-12-30", LIVE_1230, "map-check@2")];
  const mark = mapSameMarkOf(todayOf(swapLive(LIVE_1230, { [MAP_METRIC.noNode]: [6.1, 1288] }), "bbbb2222"), prev, "2026-12-31")!;
  assert.deepEqual([mark.same, mark.by, mark.prevDay], [false, "count", "2026-12-30"]);
  assert.deepEqual(mark.read2[MAP_METRIC.noNode], { mornings: [{ day: "2026-12-29", value: 7.3, n: 1288 }, { day: "2026-12-31", value: 6.1, n: 1288 }], skipped: ["2026-12-30"], need: 3, enough: false, down: true });
  assert.equal(mark.read2[MAP_METRIC.noSub].down, false, "細かい状態なしは減っていない");
});
t("1/1 の朝（前の朝 12/31 に指紋）: 指紋が違えば番の数と値が同じでも動いた＝② に数える（3朝そろう）・指紋が同じなら外す", () => {
  const p1231 = prevOf("2026-12-31", swapLive(LIVE_1230, { [MAP_METRIC.noNode]: [6.1, 1288] }), "map-check@2", "bbbb2222");
  const prev = [...prevOf("2026-12-29", LIVE_1229, "map-check@1"), ...prevOf("2026-12-30", LIVE_1230, "map-check@2"), ...p1231];
  const t0101 = swapLive(LIVE_1230, { [MAP_METRIC.noNode]: [6.1, 1288] });
  const moved = mapSameMarkOf(todayOf(t0101, "cccc3333"), prev, "2027-01-01")!;
  assert.deepEqual([moved.same, moved.by], [false, "fp"]);
  assert.deepEqual(moved.read2[MAP_METRIC.noNode], { mornings: [{ day: "2026-12-29", value: 7.3, n: 1288 }, { day: "2026-12-31", value: 6.1, n: 1288 }, { day: "2027-01-01", value: 6.1, n: 1288 }], skipped: ["2026-12-30"], need: 3, enough: true, down: true });
  const copy = mapSameMarkOf(todayOf(t0101, "bbbb2222"), prev, "2027-01-01")!;
  assert.deepEqual([copy.same, copy.by], [true, "fp"]);
  assert.deepEqual(copy.read2[MAP_METRIC.noNode].mornings.map((m) => m.day), ["2026-12-29", "2026-12-31"], "同じ写しの朝は数えない");
  assert.deepEqual([copy.read2[MAP_METRIC.noNode].enough, copy.read2[MAP_METRIC.noNode].skipped], [false, ["2026-12-30", "2027-01-01"]]);
});
t("② の窓は印のない朝の新しい方から3朝（古い朝は落ちる）・除いた朝は窓の一番古い朝より後だけ・1朝は down が null", () => {
  const rows: MapSamePrevRow[] = [];
  const days = ["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30"];
  // 12/24 a・12/25 b・12/26 b（同じ）・12/27 c・12/28 c（同じ）・12/29 d・12/30 e
  const fps = ["a", "b", "b", "c", "c", "d", "e"];
  const vals = [9, 8, 8, 7, 7, 6, 5];
  days.forEach((d, i) => rows.push(...prevOf(d, swapLive(LIVE_1230, { [MAP_METRIC.noNode]: [vals[i], 1288] }), "map-check@2", `0000000${fps[i]}`)));
  const ms = mapMorningsOf(rows);
  assert.deepEqual(ms.map((m) => m.same), [null, false, true, false, true, false, false]);
  const r = mapRead2Of(rows, ms, MAP_METRIC.noNode);
  assert.deepEqual(r.mornings.map((m) => [m.day, m.value]), [["2026-12-27", 7], ["2026-12-29", 6], ["2026-12-30", 5]]);
  assert.deepEqual(r.skipped, ["2026-12-28"], "窓より前の除いた朝（12/26）は出さない");
  assert.deepEqual([r.enough, r.down], [true, true]);
  const one = mapRead2Of(rows.filter((x) => x.day === "2026-12-24"), mapMorningsOf(rows.filter((x) => x.day === "2026-12-24")), MAP_METRIC.noNode);
  assert.deepEqual([one.mornings.length, one.enough, one.down], [1, false, null]);
  const flat = mapRead2Of(rows, ms.map((m) => ({ ...m, same: m.day === "2026-12-30" ? true : m.same })), MAP_METRIC.noNode);
  assert.deepEqual(flat.mornings.map((m) => m.day), ["2026-12-25", "2026-12-27", "2026-12-29"]);
  assert.equal(flat.down, true);
  const up = mapRead2Of(rows.map((x) => (x.day === "2026-12-30" && x.metric === MAP_METRIC.noNode ? { ...x, value: 7.5 } : x)), ms, MAP_METRIC.noNode);
  assert.equal(up.down, false, "一番新しい朝が一番古い朝より高い＝減っていない");
  const eq = mapRead2Of(rows.map((x) => (x.day === "2026-12-30" && x.metric === MAP_METRIC.noNode ? { ...x, value: 7 } : x)), ms, MAP_METRIC.noNode);
  assert.equal(eq.down, false, "同じは減っていない");
  const allSkip = mapRead2Of(rows, ms.map((m) => ({ ...m, same: true })), MAP_METRIC.noNode);
  assert.deepEqual([allSkip.mornings.length, allSkip.skipped.length], [0, 7], "窓が空なら除いた朝の全部");
});
t("同じ日の書き直しは自分と比べない（今日の行が前の7日の読みに混ざっても前の朝にしない）・今朝の地図の行が無い日は印なし（null）", () => {
  const prev = [...prevOf("2026-12-29", LIVE_1229, "map-check@1"), ...prevOf("2026-12-30", LIVE_1230, "map-check@2", "aaaa1111")];
  const mark = mapSameMarkOf(todayOf(LIVE_1230, "aaaa1111"), prev, "2026-12-30")!;
  assert.deepEqual([mark.prevDay, mark.by], ["2026-12-29", "count"], "12/30 の行（同じ日の前の書き込み）とは比べない");
  assert.equal(mapSameMarkOf(todayOf(LIVE_1230, "aaaa1111").filter((r) => !mapName(r.metric)), prev, "2026-12-31"), null, "表が空＝地図の行が無い");
  const first = mapSameMarkOf(todayOf(LIVE_1230, "aaaa1111"), [], "2026-12-30")!;
  assert.deepEqual([first.same, first.prevDay, first.read2[MAP_METRIC.noNode].mornings.length], [null, null, 1]);
});
t("同じ日の前の書き込みが今朝と違っても今朝の行で比べる（指紋 zzzz9999・駅なし 9.9 の古い書き込みは前の7日の読みから外す）", () => {
  const stale = prevOf("2026-12-30", swapLive(LIVE_1230, { [MAP_METRIC.noNode]: [9.9, 1288] }), "map-check@2", "zzzz9999");
  const prev = [...prevOf("2026-12-29", LIVE_1229, "map-check@1"), ...stale];
  const mark = mapSameMarkOf(todayOf(LIVE_1230, "aaaa1111"), prev, "2026-12-30")!;
  assert.deepEqual([mark.prevDay, mark.same, mark.by, mark.fp], ["2026-12-29", true, "count", "aaaa1111"], "今朝の指紋と値で 12/29 と比べる");
  assert.deepEqual(mark.read2[MAP_METRIC.noNode].mornings.map((m) => m.value), [7.3], "② の読みにも同じ日の古い値（9.9）は入らない");
  assert.deepEqual(mark.read2[MAP_METRIC.noNode].skipped, ["2026-12-30"]);
});
t("行の detail に足す欄: 地図の行だけ・駅なしと細かい状態なしに read2・前の朝にその行が無い時は日と比べ方だけ・初めの朝は prev が null", () => {
  const mark = mapSameMarkOf(todayOf(LIVE_1230, "aaaa1111"), prevOf("2026-12-29", LIVE_1229, "map-check@1").filter((r) => r.metric !== MAP_METRIC.unmatched), "2026-12-30")!;
  assert.equal(mapSameDetailOf(MAP_SAME_ROWS_METRIC, mark), null);
  assert.equal(mapSameDetailOf("backdata:filled", mark), null);
  const th = mapSameDetailOf(MAP_METRIC.thin, mark)!;
  assert.deepEqual(Object.keys(th).sort(), ["prev", "same_as_prev", "same_why"]);
  assert.deepEqual(th.prev, { day: "2026-12-29", n: 119, value: 52.9, version: "map-check@1", by: "count" });
  assert.equal(th.same_as_prev, true);
  const nn = mapSameDetailOf(MAP_METRIC.noNode, mark)!;
  assert.ok("read2" in nn && "read2" in mapSameDetailOf(MAP_METRIC.noSub, mark)!);
  assert.deepEqual(mapSameDetailOf(MAP_METRIC.unmatched, mark)!.prev, { day: "2026-12-29", n: null, value: null, version: null, by: "count" });
  const first = mapSameMarkOf(todayOf(LIVE_1230, "aaaa1111"), [], "2026-12-30")!;
  assert.deepEqual([mapSameDetailOf(MAP_METRIC.thin, first)!.prev, mapSameDetailOf(MAP_METRIC.thin, first)!.same_as_prev], [null, null]);
  const js = JSON.stringify(nn);
  assert.ok(!js.includes(cv(1)) && !js.includes("secret"), "会話の id・鍵を写さない");
});

// ─── 朝の1行 ─────────────────
const R = (metric: string, value: number, n: number, detail: Record<string, unknown> = {}, day = "2026-12-31"): BackdataMetricRow => ({ day, metric, value, n, detail });
const nxD = (naive: number, read: string) => ({ naive, value_level: read, read, naive_level: SHAPE_STATION });
const greenRows = (): BackdataMetricRow[] => [
  R(MAP_METRIC.noNode, 2, 1290, { no_node: 26 }), R(MAP_METRIC.noSub, 20, 1178, { no_sub: 235 }), R(MAP_METRIC.subMismatch, 10, 808, { mismatch: 81 }),
  R(MAP_METRIC.nodesNoSub, 0, 12, { todo: [] }), R(MAP_METRIC.unknownNames, 0, 1578), R(MAP_METRIC.thin, 37, 73, { value_level: SHAPE_SCENE, rows: 1194, thin_rows: 238, thin_rows_pct: 20, thin_n: 5 }),
  R(MAP_METRIC.goalFront, 25, 25, { record: { total: 25, in_table: 25, missing: 0 } }), R(MAP_METRIC.next1, 40.7, 939, nxD(36.2, SHAPE_SCENE)), R(MAP_METRIC.next2, 30.2, 595, nxD(30.1, SHAPE_STATION)),
  R(MAP_METRIC.reach, 50.3, 937), R(MAP_METRIC.farMatch, 0, 1560), R(MAP_METRIC.unmatched, 18, 1578), R(MAP_SAME_ROWS_METRIC, 1578, 1578),
];
const withMark = (rows: BackdataMetricRow[], same: boolean | null, by: "fp" | "count" | null = "fp", prevValue?: (r: BackdataMetricRow) => number) =>
  rows.map((r) => (mapName(r.metric) ? { ...r, detail: { ...r.detail, same_as_prev: same, prev: { day: "2026-12-30", n: r.n, value: prevValue ? prevValue(r) : r.value, version: "map-check@2", by } } } : r));
const fact = (latest: BackdataMetricRow[]) => ({ today: "2026-12-31", latest, prev: [] });
t("朝の1行の注: 印が true の朝だけ・赤でも緑でも・作りも先読みも同じ注・false と null と印の無い行は今の字のまま", () => {
  const note = "（表が前の朝 2026-12-30 と同じ＝動いていない・地図の列の指紋で比べた）";
  for (const grp of ["build", "foresight"] as const) {
    const plain = mapFlowVerdict(fact(greenRows()), grp);
    assert.equal(plain.state, "ok", grp);
    const marked = mapFlowVerdict(fact(withMark(greenRows(), true)), grp);
    assert.deepEqual(marked, { state: "ok", why: plain.why + note }, grp);
    assert.deepEqual(mapFlowVerdict(fact(withMark(greenRows(), false)), grp), plain, `${grp}: 動いた朝は注なし`);
    assert.deepEqual(mapFlowVerdict(fact(withMark(greenRows(), null, null)), grp), plain, `${grp}: 比べられない朝は注なし`);
  }
  const red = greenRows().map((r) => (r.metric === MAP_METRIC.noNode ? { ...r, value: 2.1 } : r));
  const vr = mapFlowVerdict(fact(withMark(red, true)), "build"), vr0 = mapFlowVerdict(fact(red), "build");
  assert.deepEqual([vr.state, vr.why], ["bad", vr0.why + note], "赤でも注（赤の訳の後）");
  assert.equal(mapFlowVerdict(fact([R(MAP_SAME_ROWS_METRIC, 1578, 1578)]), "build").state, "unknown", "地図の行が無い日は ？（注なし）");
  assert.equal(mapSameNoteOf(greenRows()), "", "印の無い前の版の行");
});
t("朝の1行の注: 比べ方の名・値が変わった行の名（3つまで・ほか N）・前の朝の日", () => {
  assert.match(mapSameNoteOf(withMark(greenRows(), true, "count")), /^（表が前の朝 2026-12-30 と同じ＝動いていない・表の行の数と駅なし・細かい状態なしの番の数と値で比べた）$/);
  const two = withMark(greenRows(), true, "count", (r) => (r.metric === MAP_METRIC.thin ? 52.9 : r.metric === MAP_METRIC.next2 ? 29.1 : r.value));
  assert.equal(mapSameNoteOf(two), "（表が前の朝 2026-12-30 と同じ＝動いていない・表の行の数と駅なし・細かい状態なしの番の数と値で比べた・値が変わった行 thin・next2（数え方か記録の違い））");
  const many = withMark(greenRows(), true, "fp", (r) => r.value + 1);
  assert.match(mapSameNoteOf(many), /・値が変わった行 no_node・no_sub・sub_mismatch ほか9（数え方か記録の違い））$/);
  const noPrevVal = greenRows().map((r) => (mapName(r.metric) ? { ...r, detail: { ...r.detail, same_as_prev: true, prev: { day: "2026-12-30", n: null, value: null, version: null, by: "fp" } } } : r));
  assert.equal(mapSameNoteOf(noPrevVal), "（表が前の朝 2026-12-30 と同じ＝動いていない・地図の列の指紋で比べた）", "前の朝にその行が無い（値 null）は変わった行に入れない");
});
t("本番の形の通し: 12/30 の行に印を当てると、流れの点検の作りの1行（赤）の後に 12/29 と同じの注・値が変わった行 thin・next2", () => {
  const today = todayOf(LIVE_1230, "aaaa1111");
  const mark = mapSameMarkOf(today, prevOf("2026-12-29", LIVE_1229, "map-check@1"), "2026-12-30");
  const v = mapFlowVerdict({ today: "2026-12-30", latest: latestOf("2026-12-30", today, mark), prev: [] }, "build");
  assert.equal(v.state, "bad");
  assert.ok(v.why.endsWith("（表が前の朝 2026-12-29 と同じ＝動いていない・表の行の数と駅なし・細かい状態なしの番の数と値で比べた・値が変わった行 thin・next2（数え方か記録の違い））"), v.why);
  const plain = mapFlowVerdict({ today: "2026-12-30", latest: latestOf("2026-12-30", today, null), prev: [] }, "build");
  assert.equal(v.why, plain.why + mapSameNoteOf(latestOf("2026-12-30", today, mark)), "注は今の字の後に足すだけ");
});
t("朝の点検の1行（dry でも出る）: 読めない・地図の行が無い・初めの朝・同じ・動いた・比べられない", () => {
  assert.equal(mapSameLineOf(null, "boom"), "表の動き（#2116）: 前の7日を読めない（boom）＝前の朝と比べない（印なし）");
  assert.equal(mapSameLineOf(null), "表の動き（#2116）: 地図の行が無い（表が空）＝印なし");
  const first = mapSameMarkOf(todayOf(LIVE_1230, "aaaa1111"), [], "2026-12-30");
  assert.equal(mapSameLineOf(first), "表の動き（#2116・地図の列の指紋 aaaa1111）: 前の朝の地図の行が無い（初めの朝＝印なし）／② の減り（表が前の朝と同じ朝を除く3朝）: 駅なし 7.3%（12-30）（1朝・3朝そろわない）・細かい状態なし 27.9%（12-30）（1朝・3朝そろわない）");
  const same = mapSameMarkOf(todayOf(LIVE_1230, "aaaa1111"), prevOf("2026-12-29", LIVE_1229, "map-check@1"), "2026-12-30");
  assert.equal(mapSameLineOf(same), "表の動き（#2116・地図の列の指紋 aaaa1111）: 前の朝 2026-12-29 と同じ（動いていない）（指紋の無い朝・表の行の数と駅なし・細かい状態なしの番の数と値が同じ）／② の減り（表が前の朝と同じ朝を除く3朝）: 駅なし 7.3%（12-29）（1朝・3朝そろわない・除いた朝 12-30）・細かい状態なし 27.9%（12-29）（1朝・3朝そろわない・除いた朝 12-30）");
  const moved = mapSameMarkOf(todayOf(swapLive(LIVE_1230, { [MAP_METRIC.noNode]: [6.1, 1288] }), "bbbb2222"), prevOf("2026-12-30", LIVE_1230, "map-check@2", "aaaa1111"), "2026-12-31");
  assert.match(mapSameLineOf(moved), /: 前の朝 2026-12-30 と違う（動いた）（地図の列の指紋が違う（aaaa1111→bbbb2222））／② の減り（表が前の朝と同じ朝を除く3朝）: 駅なし 7\.3%（12-30）→6\.1%（12-31）（2朝・3朝そろわない・減った）・/);
  const unk = mapSameMarkOf(todayOf(LIVE_1230, "aaaa1111"), prevOf("2026-12-29", LIVE_1229, "map-check@1").filter((r) => r.metric !== MAP_SAME_ROWS_METRIC), "2026-12-30");
  assert.match(mapSameLineOf(unk), /前の朝 2026-12-29 と比べられない（指紋の無い朝で比べる行（表の行）が無い（比べられない））/);
});

// ─── 配線 ─────────────────
t("配線: 朝の点検が前の7日の読みに n と版と指紋を足し、書く前の q に印を足して1行に出す（dry でも）・地図の判定は印を足した q で出す", () => {
  const src = readFileSync(join(__dirname, "..", "..", "audit-backdata-daily.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(src.includes('.select("day, metric, value, n, ver:detail->>version, fp:detail->table->>fp").like("metric", "backdata:%").gte("day", since7).lt("day", day)'), "前の7日の読み（行は同じ・欄だけ足す）");
  const mk = src.indexOf("const sm = pv.error ? null : mapSameMarkOf(q, (pv.data ?? []) as MapSamePrevRow[], day);");
  const ap = src.indexOf("if (sm) for (const r of q) { const d = mapSameDetailOf(r.metric, sm); if (d) r.detail = { ...r.detail, ...d }; }");
  const ln = src.indexOf("console.log(mapSameLineOf(sm, pv.error ? pv.error.message : null));");
  const mf = src.indexOf("const mf = pv.error ? null : { today: day, latest: q,");
  const w = src.indexOf("if (!WRITE)"), up = src.indexOf('.upsert(q, { onConflict: "day,metric,scope" })');
  assert.ok(mk > 0 && ap > mk && ln > ap && mf > ln && w > mf && up > w, JSON.stringify({ mk, ap, ln, mf, w, up }));
  assert.ok(src.indexOf("const pv = await fetchAllRowsResult<PvRow>") < mk, "印は前の7日の読みの後");
  // 地図の赤の線は型だけの import のまま（流れの点検が軽く読む）・印の正本は名前だけ import
  const red = readFileSync(join(__dirname, "..", "map-red.ts"), "utf8");
  assert.deepEqual(red.split(/\r?\n/).filter((l) => /^import /.test(l)).map((l) => /^import type /.test(l)), [true], "map-red は型だけ");
  const same = readFileSync(join(__dirname, "..", "map-same.ts"), "utf8");
  assert.deepEqual(same.split(/\r?\n/).filter((l) => /^import /.test(l)), ['import { MAP_METRIC, MAP_METRIC_PREFIX } from "./map-red";'], "map-same は名前だけ（DB・ファイルを読まない）");
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
