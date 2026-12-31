// npx tsx scripts/lib/__tests__/map-time-cut.test.ts
// 2026-12-31 作業員W1（台帳 #2098・KB b1092e9e・統括役 12/31 10:02「試験は、後の時刻の札が入ったら落ちる形を先に作り、壊す試しもしてください」）:
//   地図の物差しの時刻そろえ（scripts/lib/map-time-cut.ts）と、それを使う3か所（逆算の道の物差し・木の当てはまり・駅の想定の当てはまり）と #646（一手の窓）の試験。
//   作り物の行だけ（お客様の文・会話 id は入れない）・LLM 0・DB 0。構造を見る:
//   ① 切りの時刻＝番より前の一番新しい夜の作り直し（JST 22:25）の日の 01:50（境目・遅れなし）
//   ② 切りの時刻の行＝cut より前に作られた行だけ・札は cut までに分かった物だけ（次の駅は頭から・結末は分かった一番強い節目・申込30日・返事）
//   ③ 後の時刻の札が入ったら落ちる: 同じ行で、札が切りより前に分かれば当たり・後に分かれば当たらない（古い数え＝1つ抜きはどちらも当たる＝甘い）
//   ④ 遅れ: 表の埋め（01:50）の後・数える番の前に分かった札は使わない（遅れなしなら使う）
//   ⑤ 後から分かる札を足しても、時刻をそろえた数えは1字も変わらない（古い数えは変わる）
//   ⑥ #646: 何時間も後に時刻で送った AIX を番の一手にしない（既定の窓 2時間・null で古い数え）
import assert from "node:assert/strict";
import {
  MAP_TIME_CUT_V, MAP_TIME_LAG, mapTimeCutOf, mapTimeGroupsOf, mapTimeLagLabelOf, mapTreeKnownOf, mapTreeRowAtOf, outcomeKnownAtOf, timeBrierOf,
} from "../map-time-cut";
import { buildMapTree, type MapTreeRow } from "../map-tree";
import { mapTreeRoutesCoverOfRows, mapTreeRoutesCoverLinesOf, mapTreeRoutesCoverLooRefOf, mapTreeRoutesCoverQualityRow, MAP_TREE_ROUTES_COVER_V } from "../map-tree-routes-cover";
import { mapTreeRowsOf, MAP_TREE_TABLE_COLS, type MapTreeTableRow } from "../../map-tree-build";
import { brierLooOf, expectFitTimeOf, expectSamplesOf, type ExpectSample } from "../station-expect-table";
import { GUIDE_FIRST_MOVE_H, guideTurnsOf } from "../guide-measure";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log(`ok - ${name}`); };
const D = 86_400_000, H = 3_600_000;
const jst = (s: string) => Date.parse(`${s}+09:00`);
const iso = (ms: number) => new Date(ms).toISOString();

// ① 切りの時刻
t("切りの時刻: 番より前の一番新しい作り直し（22:25）の日の 01:50（JST）・22:24 は前の日・遅れなしは番の時刻", () => {
  assert.equal(iso(mapTimeCutOf(jst("2026-12-10T10:00:00"))), iso(jst("2026-12-09T01:50:00")), "昼の番＝前の晩の作り直し＝前の日の 01:50");
  assert.equal(iso(mapTimeCutOf(jst("2026-12-10T22:25:00"))), iso(jst("2026-12-10T01:50:00")), "22:25 ちょうど＝その晩の作り直し");
  assert.equal(iso(mapTimeCutOf(jst("2026-12-10T22:24:59"))), iso(jst("2026-12-09T01:50:00")), "22:24 はまだ前の晩の木");
  assert.equal(iso(mapTimeCutOf(jst("2026-12-10T23:59:00"))), iso(jst("2026-12-10T01:50:00")));
  assert.equal(iso(mapTimeCutOf(jst("2026-12-11T00:30:00"))), iso(jst("2026-12-10T01:50:00")), "日をまたいだ 0時台＝前の日の晩の作り直し");
  assert.equal(iso(mapTimeCutOf(jst("2026-12-11T01:55:00"))), iso(jst("2026-12-10T01:50:00")), "01:50 の埋めの後でも作り直しの前は前の表");
  const x = jst("2026-12-10T10:00:00");
  assert.equal(mapTimeCutOf(x, null), x, "遅れなし＝番の時刻");
  assert.ok(Number.isNaN(mapTimeCutOf(Number.NaN)));
  for (let h = 0; h < 48; h++) { const a = jst("2026-12-10T00:07:00") + h * H; assert.ok(mapTimeCutOf(a) < a, `切りはいつも番より前 ${h}`); assert.ok(a - mapTimeCutOf(a) <= 45 * H, `遅れは最大 44時間35分 ${h}`); }
  assert.equal(MAP_TIME_LAG.build[0], 22);
  assert.equal(mapTimeLagLabelOf(), "作り直し 22:25・表 01:50（JST）");
  assert.equal(mapTimeLagLabelOf(null), "遅れなし");
  const g = mapTimeGroupsOf([{ a: jst("2026-12-10T10:00:00") }, { a: jst("2026-12-02T10:00:00") }, { a: jst("2026-12-10T12:00:00") }], (x) => x.a);
  assert.deepEqual(g.map((x) => x.items.length), [1, 2], "切りの早い順・同じ切りは同じ束");
});

// ② 切りの時刻の行
const T1 = jst("2026-12-01T12:00:00");
const base = (o: Partial<MapTreeRow> & { conv: string }): MapTreeRow => ({
  atMs: T1, station: "pickup", scene: "cost", ck: "question", nck: "thanks", act: "reply:answer", actOwn: true,
  actKind: "reply", aixType: null, later: [], stage: "open", ap30: false, direction: "前進", linked: true, ...o,
});
t("切りの時刻の行: 次の駅は分かった物まで頭から・結末は分かった一番強い節目・申込30日と返事は分かってから", () => {
  const known = mapTreeKnownOf({
    atMs: T1, laterD: [1, 3], stage: "won", ap30: true, nck: "thanks", nextAtMs: T1 + 3 * H,
    outcome: { at: iso(T1), viewing_held: true, days: { viewing: 5, applied: 8, won: 12, lost: null } },
  });
  const r = base({ conv: "cv-a", later: ["proposing", "estimate"], stage: "won", ap30: true, known });
  const at = (d: number) => mapTreeRowAtOf(r, T1 + d * D)!;
  assert.equal(mapTreeRowAtOf(r, T1), null, "番の時刻ちょうどの切り＝まだ行が無い");
  assert.equal(mapTreeRowAtOf(r, T1 - 1), null);
  assert.deepEqual([at(0.5).later, at(0.5).stage, at(0.5).ap30, at(0.5).nck], [[], "open", null, "thanks"], "半日後: 返事（3時間後）だけ分かる");
  assert.deepEqual([at(1.04).later, at(1.06).later], [[], ["proposing"]], "d=1（丸めの分 0.05日を足して遅い側）");
  assert.deepEqual([at(2).later, at(2).stage], [["proposing"], "open"]);
  assert.deepEqual([at(6).later, at(6).stage, at(6).ap30], [["proposing", "estimate"], "viewed", null], "内覧済み（5日）は分かる・申込（8日）はまだ");
  assert.deepEqual([at(9).stage, at(9).ap30], ["applied", true]);
  assert.equal(at(13).stage, "won");
  assert.equal(r.later.length, 2, "元の行は変えない");
  // known の無い行＝札を1つも使わない（分かった時刻が分からない＝甘くしない側）
  const bare = base({ conv: "cv-b", later: ["proposing"], stage: "won", ap30: true });
  assert.deepEqual([mapTreeRowAtOf(bare, T1 + 100 * D)!.later, mapTreeRowAtOf(bare, T1 + 100 * D)!.stage, mapTreeRowAtOf(bare, T1 + 100 * D)!.ap30, mapTreeRowAtOf(bare, T1 + 100 * D)!.nck], [[], "open", null, null]);
  // d の無い札は使わない（その後ろも使わない＝頭から）
  const k2 = mapTreeKnownOf({ atMs: T1, laterD: [null, 2], stage: "open", ap30: null, nck: null, nextAtMs: null, outcome: null });
  assert.deepEqual(mapTreeRowAtOf(base({ conv: "cv-c", later: ["proposing", "estimate"], known: k2 }), T1 + 50 * D)!.later, []);
  // 止まり: 最後の結末が止まり（7日）・内覧が held でない＝内覧の日程
  const k3 = mapTreeKnownOf({ atMs: T1, laterD: [], stage: "stalled", ap30: false, nck: "silent", nextAtMs: null, outcome: { at: iso(T1), days: {} } });
  const s3 = base({ conv: "cv-d", stage: "stalled", nck: "silent", known: k3 });
  assert.deepEqual([mapTreeRowAtOf(s3, T1 + 6 * D)!.stage, mapTreeRowAtOf(s3, T1 + 8 * D)!.stage], ["open", "stalled"]);
  assert.deepEqual([mapTreeRowAtOf(s3, T1 + 1.5 * D)!.nck, mapTreeRowAtOf(s3, T1 + 2.1 * D)!.nck], [null, "silent"], "silent は48時間たってから");
  assert.deepEqual([mapTreeRowAtOf(s3, T1 + 29 * D)!.ap30, mapTreeRowAtOf(s3, T1 + 31 * D)!.ap30], [null, false], "false は窓の30日の後");
  const k4 = mapTreeKnownOf({ atMs: T1, laterD: [], stage: "viewing_set", ap30: null, nck: null, nextAtMs: null, outcome: { at: iso(T1), viewing_held: false, days: { viewing: 2 } } });
  assert.equal(mapTreeRowAtOf(base({ conv: "cv-e", stage: "viewing_set", known: k4 }), T1 + 3 * D)!.stage, "viewing_set");
  // next_at が7日より後＝7日で止まりが分かる（最後の結末が強くても途中は止まり）
  const k5 = mapTreeKnownOf({ atMs: T1, laterD: [], stage: "won", ap30: true, nck: "thanks", nextAtMs: T1 + 9 * D, outcome: { at: iso(T1), days: { won: 20, applied: 15 } } });
  const s5 = base({ conv: "cv-f", stage: "won", known: k5 });
  assert.deepEqual([4, 8, 16, 21].map((d) => mapTreeRowAtOf(s5, T1 + d * D)!.stage), ["open", "stalled", "applied", "won"]);
  assert.deepEqual([mapTreeRowAtOf(s5, T1 + 8 * D)!.nck, mapTreeRowAtOf(s5, T1 + 10 * D)!.nck], [null, "thanks"], "silent でない返事は next_at（9日）で分かる");
});

// 表の行 → 木の行の known（map-tree-build.mapTreeRowsOf）
t("表の行の札の時刻: later の d・outcome の days・next_at を木の行の known に（列に next_at が入る）", () => {
  assert.ok((MAP_TREE_TABLE_COLS as readonly string[]).includes("next_at"));
  const row: MapTreeTableRow = {
    conv: "cv-t", turn_at: iso(T1), route_node: "pickup", scene: "cost", customer_kind: "question", next_customer_kind: "thanks",
    act_kind: "reply", aix_type: null, outcome_stage: "applied", outcome: { at: iso(T1), win: { apply30: true }, viewing_held: false, days: { viewing: 2, applied: 4 } },
    direction: "前進", later: [{ n: "proposing", d: 0.5 }, null, { n: "estimate", d: 1.5 }], next_at: iso(T1 + 2 * H),
  };
  const [r] = mapTreeRowsOf([row], []).rows;
  assert.deepEqual(r.later, ["proposing", "estimate"]);
  assert.deepEqual(r.known!.laterAt, [T1 + 0.55 * D, T1 + 1.55 * D]);
  assert.deepEqual([r.known!.stageAt.viewing_set, r.known!.stageAt.applied, r.known!.ap30At, r.known!.nckAt], [T1 + 2.05 * D, T1 + 4.05 * D, T1 + 4.05 * D, T1 + 2 * H]);
  // d の無い写しの行（昼の古い写し）＝分かった時刻が無い
  const [r2] = mapTreeRowsOf([{ ...row, later: [{ n: "proposing" }], next_at: undefined }], []).rows;
  assert.deepEqual(r2.known!.laterAt, [null]);
  assert.equal(r2.known!.nckAt, T1 + 2 * D + 0.05 * D, "next_at が無い＝48時間で分かった事にする");
});

// ③④⑤ 逆算の道の物差しと木の当てはまり（後の時刻の札が入ったら落ちる）
//   E: 早い会話 6つ（12/01 12時・ピックアップ→見積）・S: 数える会話 3つ（12/10 12時・同じ駅と場面・答えも見積）
//   S の切り＝12/09 01:50。E の札（見積）が分かった日 d で、S の木に見積の枝が入るかが決まる
const S_AT = jst("2026-12-10T12:00:00");
const known = (atMs: number, d: Array<number | null>, o: { stage?: string; ap30?: boolean | null; applied?: number | null; won?: number | null } = {}) =>
  mapTreeKnownOf({ atMs, laterD: d, stage: o.stage ?? "open", ap30: o.ap30 ?? false, nck: "thanks", nextAtMs: atMs + 2 * H, outcome: { at: iso(atMs), days: { applied: o.applied ?? null, won: o.won ?? null } } });
const world = (eD: number, more: { eLater2?: number | null; eStage?: { stage: string; won: number; applied: number; ap30: boolean } } = {}): MapTreeRow[] => [
  ...Array.from({ length: 6 }, (_, i) => {
    const later = more.eLater2 != null ? ["estimate", "viewing_arrange"] : ["estimate"];
    const d = more.eLater2 != null ? [eD, more.eLater2] : [eD];
    const st = more.eStage;
    return base({ conv: `cv-e${i}`, later, stage: st?.stage ?? "open", ap30: st ? st.ap30 : false, known: known(T1, d, st ? { stage: st.stage, ap30: st.ap30, applied: st.applied, won: st.won } : {}) });
  }),
  ...Array.from({ length: 3 }, (_, i) => base({ conv: `cv-s${i}`, atMs: S_AT, later: ["estimate", "viewing_arrange"], known: known(S_AT, [1, 2]) })),
];
const NOW = jst("2026-12-31T23:00:00");
const k3 = (c: ReturnType<typeof mapTreeRoutesCoverOfRows>) => c.byK.find((x) => x.k === 3)!;

t("逆算の道: E の見積が S の切りより前に分かる（2日）＝S の3番は1手先が入る・E の6番は表が空で道なし", () => {
  const c = mapTreeRoutesCoverOfRows(world(2), { nowMs: NOW });
  assert.deepEqual([c.cut, c.cutV, c.v, c.samples, c.withRoutes, c.noRoutes, c.trees], ["time", MAP_TIME_CUT_V, MAP_TREE_ROUTES_COVER_V, 9, 3, 6, 2]);
  assert.deepEqual([k3(c).hop1.n, k3(c).hop1.hit], [3, 3]);
});
t("後の時刻の札が入ったら落ちる: E の見積が S の切りより後に分かる（20日）＝S は当たらない（古い数え＝1つ抜きは当たる）", () => {
  const c = mapTreeRoutesCoverOfRows(world(20), { nowMs: NOW });
  assert.equal(k3(c).hop1.hit, 0, "後から分かった札（12/21）を 12/10 の番の木に入れていない");
  assert.equal(c.fit[0].inFit.hit, 0, "道の当てはめも同じ");
  const loo = mapTreeRoutesCoverOfRows(world(20), { nowMs: NOW, cut: "loo" });
  assert.deepEqual([loo.cut, loo.samples, loo.withRoutes, k3(loo).hop1.hit], ["loo", 9, 9, 9], "1つ抜きは後の時刻の札も入れて全部当たる（甘い）");
});
t("遅れ: E の見積が分かったのは 12/09 13時（S の切り 12/09 01:50 の後・S の番 12/10 12時の前）＝遅れありでは使わない・遅れなしでは使う", () => {
  assert.equal(k3(mapTreeRoutesCoverOfRows(world(8), { nowMs: NOW })).hop1.hit, 0);
  assert.equal(k3(mapTreeRoutesCoverOfRows(world(8), { nowMs: NOW, lag: null })).hop1.hit, 3);
});
t("後から分かる札を足しても時刻をそろえた数えは1字も変わらない（E の2手先 30日・申込 25日・成約 26日）・古い数えは変わる", () => {
  const won = { stage: "won", won: 26, applied: 25, ap30: true };
  const a = world(2), b = world(2, { eLater2: 30, eStage: won });
  assert.deepEqual(mapTreeRoutesCoverOfRows(b, { nowMs: NOW }), mapTreeRoutesCoverOfRows(a, { nowMs: NOW }), "逆算の道の物差し（E の番は表が空＝E の2手先の答えも使わない）");
  // 木の当てはまりは E の番の答え（2手先）も数えるので、札は E の結末だけ足す（S の切りの後に分かる＝S の番の当てに入らない）
  const b2 = world(2, { eStage: won });
  assert.deepEqual(buildMapTree(b2).fit, buildMapTree(a).fit, "木の当てはまり（時刻をそろえた）も同じ");
  assert.notDeepEqual(buildMapTree(b2).fitLoo, buildMapTree(a).fitLoo, "1つ抜きは後から分かった札（申込30日）で変わる");
});
t("木の当てはまり（時刻をそろえた）: 次の駅は S の3番だけ読める（E は表が空）・後で分かる札では読めない・1つ抜きは全部当たる", () => {
  const f = buildMapTree(world(2)).fit;
  assert.equal(f.cut, MAP_TIME_CUT_V);
  assert.deepEqual(f.next1["駅"], { n: 9, hit: 3, pct: 33.3, noPred: 6 });
  const late = buildMapTree(world(20));
  assert.deepEqual(late.fit.next1["駅"], { n: 9, hit: 0, pct: 0, noPred: 9 });
  assert.deepEqual(late.fitLoo!.next1["駅"], { n: 9, hit: 9, pct: 100, noPred: 0 });
  assert.equal(late.fitLoo!.cut, "loo");
  // 2手先: E の2手先（内覧調整）が 3日で分かる＝S で読める・25日＝読めない（E の6番は表が空で読めない）
  assert.deepEqual(buildMapTree(world(2, { eLater2: 3 })).fit.next2.naive, { n: 9, hit: 3, pct: 33.3, noPred: 6 });
  assert.deepEqual(buildMapTree(world(2, { eLater2: 25 })).fit.next2.naive, { n: 9, hit: 0, pct: 0, noPred: 9 }, "E の2手先は S の当てに使わない（後から分かった）");
  assert.deepEqual(buildMapTree(world(2, { eLater2: 25 })).fitLoo!.next2.naive, { n: 9, hit: 9, pct: 100, noPred: 0 }, "1つ抜きは後から分かった2手先も使う");
  // 申込30日の Brier: E の申込が 3日（S の切りより前）＝S は E の割合で当てる・25日＝読めない
  const ap = (applied: number) => buildMapTree(world(2, { eStage: { stage: "applied", won: 99, applied, ap30: true } })).fit.ap30["駅"];
  assert.deepEqual([ap(3).n, ap(3).brier], [3, 1], "S は false・E の割合 6/6＝1 で当てて外れ（1）");
  assert.deepEqual([ap(25).n, ap(25).brier, ap(25).noPred], [0, null, 9]);
});
t("朝の行と1日1行: 正（時刻をそろえた）と参考（1つ抜き）の差を並べる・会話 id は出ない", () => {
  const c = mapTreeRoutesCoverOfRows(world(20), { nowMs: NOW }), loo = mapTreeRoutesCoverOfRows(world(20), { nowMs: NOW, cut: "loo" });
  const ls = mapTreeRoutesCoverLinesOf(c, null, loo);
  assert.ok(ls[0].includes("時刻をそろえた（その番の時に本番が読めた表だけ・作り直し 22:25・表 01:50（JST）・木 2回・#2098）"), ls[0]);
  const last = ls[ls.length - 1];
  assert.ok(last.startsWith("- 参考 1つ抜き（旧・会話を1つずつ外す・後から分かった札も入る）: 番 9（道あり 9）・k=3 の1手先 100%（正 —・正−旧 —）"), last);
  const q = mapTreeRoutesCoverQualityRow(c, "2026-12-31", iso(NOW), { loo: mapTreeRoutesCoverLooRefOf(loo) });
  assert.equal(q.value, null, "正の道のある番が無い＝値なし（1つ抜きの 100% を出さない）");
  assert.equal((q.detail.loo as { byK: Array<{ k: number; hop1: { pct: number | null } }> }).byK[2].hop1.pct, 100);
  assert.equal(q.detail.cut, "time");
  assert.ok(!JSON.stringify(q).includes("cv-") && !ls.join("\n").includes("cv-"));
});

// 申込30日・内覧14日の札の時刻と、時刻をそろえた Brier（駅の想定 #1964 の当てはまり）
t("札の時刻: true は次の出来事か節目の日の終わりの早い方・false と材料なしは窓の終わり・null は null", () => {
  const a = jst("2026-12-01T12:00:00");
  assert.equal(outcomeKnownAtOf({ atMs: a, y: true, windowDays: 30, nextKind: "申込", nextH: 50, kind: "申込" }), a + 50 * H);
  assert.equal(outcomeKnownAtOf({ atMs: a, y: true, windowDays: 30, kind: "申込", milestoneDay: "2026-12-05" }), jst("2026-12-06T00:00:00"), "日しか分からない＝その日の終わり");
  assert.equal(outcomeKnownAtOf({ atMs: a, y: true, windowDays: 30, nextKind: "申込", nextH: 200, kind: "申込", milestoneDay: "2026-12-03" }), jst("2026-12-04T00:00:00"), "早い方");
  assert.equal(outcomeKnownAtOf({ atMs: a, y: true, windowDays: 14, nextKind: "申込", nextH: 5, kind: "内覧" }), a + 14 * D, "種類が違う出来事は使わない＝窓の終わり");
  assert.equal(outcomeKnownAtOf({ atMs: a, y: false, windowDays: 30, nextKind: "申込", nextH: 5, kind: "申込" }), a + 30 * D);
  assert.equal(outcomeKnownAtOf({ atMs: a, y: null, windowDays: 30, kind: "申込" }), null);
});
const ES = (conv: string, atMs: number, ap: boolean | null, apAt: number | null): ExpectSample => ({ conv, atMs, node: "proposing", sceneKey: null, act: null, own: false, y1: null, ap, vw: null, dA: null, mA: null, apAt, vwAt: null });
t("駅の想定の当てはまり（時刻をそろえた）: E の札が S の切りより前＝S を E の割合で当てる・後＝読めない（1つ抜きは読む）", () => {
  const early = [...Array.from({ length: 6 }, (_, i) => ES(`cv-e${i}`, T1, true, T1 + 3 * D)), ...Array.from({ length: 3 }, (_, i) => ES(`cv-s${i}`, S_AT, false, S_AT + 30 * D))];
  const late = early.map((s) => (s.conv.startsWith("cv-e") ? { ...s, apAt: T1 + 20 * D } : s));
  const fe = expectFitTimeOf(early, "ap"), fl = expectFitTimeOf(late, "ap");
  assert.deepEqual([fe.n, fe.station, fe.noPred, fe.cut], [3, 1, 6, "time"], "S（false）を E の 6/6 で当てて外れ");
  assert.deepEqual([fl.n, fl.station, fl.noPred], [0, null, 9], "後から分かった札（12/21）を 12/10 の番に使わない");
  assert.equal(brierLooOf(late, "ap", (s) => [s.node]).n, 9, "1つ抜きは後の札も使って全部の番を数える（甘い）");
  // timeBrierOf の直: 同じ会話の前の番も使う（本番の表に入る）・遅れなし
  const same = [ES("cv-q", T1, true, T1 + D), ES("cv-q", T1 + 5 * D, true, T1 + 6 * D)];
  const r = timeBrierOf(same, { y: (s) => s.ap, conv: (s) => s.conv, keys: () => [], at: (s) => s.atMs, knownAt: (s) => s.apAt ?? null }, { thinN: 1, lag: null });
  assert.deepEqual(r, { n: 1, convs: 1, brier: 0, noPred: 1 }, "2番目は同じ会話の1番目（2日前に分かった）で当てる");
});
t("全部の記録の番から札の時刻を出す（expectSamplesOf の apAt・vwAt）", () => {
  const at = iso(T1);
  const [s] = expectSamplesOf({ turns: [{ conv: "cv-x", at, scope: "in", station: "proposing", next: { kind: "申込", h: 50 } }], milestones: new Map(), snapshotAt: iso(T1 + 60 * D), nodes: { proposing: { name: "提" } } });
  assert.deepEqual([s.ap, s.apAt, s.vw, s.vwAt], [true, T1 + 50 * H, false, T1 + 14 * D]);
});

// ⑥ #646: 一手の窓の既定（2時間）
t("#646: 何時間も後に時刻で送った AIX（当日のご挨拶）を番の一手にしない（既定 2時間・null で古い数え・全部の記録の番も同じ）", () => {
  const h = (x: number) => new Date(Date.UTC(2026, 11, 1, x)).toISOString();
  const ms = [
    { sender: "customer", text: "よろしくお願いします", created_at: h(0) },
    { sender: "staff", text: "はい！！何卒よろしくお願い致します！！", created_at: h(1), staff_writer: "takeuchi", is_aix_generated: false },
    { sender: "staff", text: "本日よろしくお願い致します", created_at: h(20), staff_writer: "takeuchi", is_aix_generated: true },
    { sender: "customer", text: "はい", created_at: h(21) },
  ];
  const ax = [{ aix_type: "greeting_viewing", sent_at: h(20), created_at: h(20) }];
  const ds = [{ created_at: h(0), stage: "viewing_scheduled", from: "sg" as const }];
  assert.equal(GUIDE_FIRST_MOVE_H, 2);
  const def = guideTurnsOf("cv-g", ms, ax, ds, 72);
  assert.deepEqual([def[0].act.startsWith("reply:"), def[0].laterAix, def[0].laterAixH], [true, "greeting_viewing", 19], "19時間後のご挨拶は番の一手でない（後の時刻の一手が入ったら落ちる）");
  assert.deepEqual(def, guideTurnsOf("cv-g", ms, ax, ds, 72, { firstMoveH: 2 }), "既定＝--first-move と同じ");
  assert.equal(guideTurnsOf("cv-g", ms, ax, ds, 72, { firstMoveH: null })[0].act, "aix:greeting_viewing", "窓なしの古い数え（#646 の誤り）");
  const full = guideTurnsOf("cv-g", ms, ax, ds, 72, { fullTurns: true });
  assert.equal(full[0].act.startsWith("reply:"), true, "全部の記録の番（24時間の切れの内）でも窓の外のご挨拶を一手にしない");
  assert.equal(guideTurnsOf("cv-g", ms, ax, ds, 72, { fullTurns: true, firstMoveH: null })[0].act, "aix:greeting_viewing");
  assert.equal(guideTurnsOf("cv-g", ms, [{ aix_type: "meeting_place", sent_at: h(2), created_at: h(2) }], ds, 72)[0].act, "aix:meeting_place", "窓の中の AIX はそのまま一手");
});

console.log(`map-time-cut: ${n} ok`);
