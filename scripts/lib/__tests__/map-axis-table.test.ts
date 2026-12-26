// npx tsx scripts/lib/__tests__/map-axis-table.test.ts
// 2026-12-27 作業員W1（台帳 #1762・柱4）: 地図を軸の点検の1枚の表（値は全部作り物・名前と本文なし）
import assert from "node:assert/strict";
import {
  conductorCellsOf, coverFromTurns, foundationOf, graspCellsOf, holesByType, holesOf, keyNameOf, keyOfAr, leavesOfKey, ledgerHoleKeyOf, linkCellsOf,
  mapAxisKeys, mapAxisMarkdown, mapAxisQualityRow, mapAxisRows, marksOfMtk, MAP_AXIS_LINES, MAP_AXIS_METRIC, MAP_STATION_MARKS, MAP_INTAKE_MARKS,
  markWhyGroups, markWhyOf, writeMapAxisDaily, mapAxisNightWindowOk, MAP_AXIS_UPSERT_ON,
} from "../map-axis-table";
import { leafFirstActs } from "../../../app/lib/strategy-table";

let ok = 0;
const t = (name: string, f: () => void) => { f(); ok++; void name; };

t("鍵: 駅 12・分かれ道 17（地図の順・分かれ道は「分:」）", () => {
  const ks = mapAxisKeys();
  assert.equal(ks[0], "inquiry");
  assert.equal(ks.filter((k) => !k.startsWith("分:")).length, 12);
  assert.ok(ks.includes("分:silent") && ks.includes("分:brought_property"));
  assert.equal(keyNameOf("estimate"), "見積");
  assert.equal(keyNameOf("分:brought_property"), "他社物件の持ち込み");
});

t("digest の読み: ar は node|branch|sub|v1・mtk はカンマ", () => {
  assert.equal(keyOfAr("pickup|condition_change||v1"), "分:condition_change");
  assert.equal(keyOfAr("proposing|||v1"), "proposing");
  assert.equal(keyOfAr(""), null);
  assert.equal(keyOfAr(null), null);
  assert.deepEqual(marksOfMtk("a, b,,c"), ["a", "b", "c"]);
  assert.deepEqual(marksOfMtk(null), []);
});

t("土台: 覆い＝竹内さんの一手（記録の番で重み）のうち、その駅の葉の最初の手にある割合", () => {
  const ls = leavesOfKey("estimate");
  assert.ok(ls.length > 0, "見積の駅には葉がある");
  const inLeaf = leafFirstActs(ls[0])[0];
  const rec = { estimate: { n: 30, viewing: 0, viewingN: 0, apply: 0, applyN: 0, acts: [[inLeaf, 15, 0, 0], ["aix:zz_not_in_table", 15, 0, 0]] as const } };
  const f = foundationOf("estimate", rec as never);
  assert.equal(f.recordN, 30);
  assert.equal(f.cover, 50);
  assert.equal(f.coverN, 30);
  assert.deepEqual(f.uncovered, [["aix:zz_not_in_table", 15]]);
  assert.ok(f.push + f.wait === ls.length);
  const none = foundationOf("estimate", {} as never);
  assert.equal(none.recordN, 0);
  assert.equal(none.cover, null, "記録が無い駅は覆いを決めない");
  assert.equal(f.coverSrc, "snapshot");
  // 全部の記録の番ごと: 駅の葉の最初の手（合図 * の葉）は入る・表に無い手は入らない・一手の読めない番は数えない
  const star = ls.find((l) => l.signals.includes("*"))!;
  const act = leafFirstActs(star)[0];
  const cv = coverFromTurns([
    { station: "estimate", branch: null, signals: ["その他"], act },
    { station: "estimate", branch: null, signals: ["その他"], act: "aix:zz_not_in_table" },
    { station: "estimate", branch: null, signals: [], act: null },
  ]);
  const ce = cv.get("estimate")!;
  assert.equal(ce.coverN, 2);
  assert.equal(ce.covered, 1);
  assert.equal(ce.holes.move_not_in_table, 1);
  assert.deepEqual(ce.uncovered, [["aix:zz_not_in_table", 1]]);
  const f2 = foundationOf("estimate", rec as never, undefined, undefined, ce);
  assert.equal(f2.cover, 50);
  assert.equal(f2.coverSrc, "turns");
});

t("連携: 駅の部品の印が1つでも付いた番の割合・表に無い印は数えない", () => {
  const m = linkCellsOf([
    { key: "estimate", marks: ["condition_tiers", "route_estimate_next"], conv: "c1" },
    { key: "estimate", marks: ["condition_tiers"], conv: "c1" },
    { key: "estimate", marks: ["route_estimate_next", "chain_insight"] },
    { key: "pickup", marks: ["condition_tiers"] },
    { key: "pickup", marks: ["deal_flow_intake"] },
  ]);
  assert.equal(MAP_STATION_MARKS.includes("condition_tiers"), false, "条件の段は駅の部品ではない（毎番に近い）");
  const e = m.get("estimate")!;
  assert.equal(e.n, 3);
  assert.equal(e.withPart, 2);
  assert.equal(e.share, 66.7);
  assert.deepEqual(e.top[0], ["route_estimate_next", 2]);
  assert.equal(e.withBrain, 2);
  assert.equal(e.convs, 1, "会話の数は id のある番だけ");
  const pk = m.get("pickup")!;
  assert.equal(pk.withPart, 1, "入口の統括へ渡す行は部品に数える");
  assert.equal(pk.withBrain, 0, "ブレインの材料からは除く");
  assert.ok(MAP_INTAKE_MARKS.includes("deal_flow_intake"));
});

t("把握: 一番新しい日の値・分かれ道の鍵も読める", () => {
  const g = graspCellsOf([
    { day: "2026-12-25", metric: "route:station:estimate:here", value: 60, n: 20 },
    { day: "2026-12-26", metric: "route:station:estimate:here", value: 65, n: 21 },
    { day: "2026-12-26", metric: "route:station:estimate:next", value: 40, n: 21 },
    { day: "2026-12-26", metric: "route:station:分:brought_property:progress", value: 30, n: 12 },
    { day: "2026-12-26", metric: "route:station_misread", value: 6, n: 30 },
  ]);
  assert.equal(g.get("estimate")!.here, 65);
  assert.equal(g.get("estimate")!.hereN, 21);
  assert.equal(g.get("estimate")!.next, 40);
  assert.equal(g.get("分:brought_property")!.progress, 30);
  assert.equal(g.size, 2, "駅ごとでない物差しは読まない");
});

t("統括: 判断書の候補に入る・選んだ手と合う・候補の数", () => {
  const cdv = (p: string, c: string[]) => ({ v: "v1", p, c, n: "estimate", b: null });
  const m = conductorCellsOf([
    { key: "estimate", writer: "takeuchi", actual: { m: "reply", src: "stored" }, cdv: cdv("reply", ["reply", "aix:estimate_sheet"]) },
    { key: "estimate", writer: "takeuchi", actual: { m: "aix:estimate_sheet", src: "stored" }, cdv: cdv("reply", ["reply", "aix:estimate_sheet"]) },
    { key: "estimate", writer: "employee", actual: { m: "aix:viewing_invite", src: "computed" }, cdv: cdv("reply", ["reply", "aix:estimate_sheet", "aix:property_send", "aix:x"]) },
    { key: "estimate", writer: "employee", actual: { m: null, src: "computed" }, cdv: cdv("reply", ["reply"]) },
  ]);
  const e = m.get("estimate")!;
  assert.equal(e.n, 3, "何もしていない番は数えない");
  assert.equal(e.cands, 66.7);
  assert.equal(e.pick, 33.3);
  assert.equal(e.candsAvg, 2.3);
  assert.equal(e.tkN, 2);
  assert.equal(e.tkCands, 100);
});

t("台帳の地図の穴の題 → 鍵", () => {
  assert.equal(ledgerHoleKeyOf("地図の穴: route:progress_60d/station=分:brought_property"), "分:brought_property");
  assert.equal(ledgerHoleKeyOf("地図の穴: route:progress_60d/station=hearing/miss=left"), "hearing");
  assert.equal(ledgerHoleKeyOf("地図の穴: pickup:understand/kind=equip/scene=counter_kitchen/miss=field_none"), null);
});

t("穴の線: 薄い・覆い・部品0・候補外・今どこ・次の一手（n の足りない駅は穴にしない）", () => {
  const base = { foundation: { recordN: 50, push: 2, wait: 2, kb: ["aaaa1111"], cover: 80, coverN: 50, coverSrc: "turns" as const, coverHoles: {}, uncovered: [] as Array<[string, number]> }, link: null, conductor: null, grasp: null };
  assert.deepEqual(holesOf(base), []);
  assert.deepEqual(holesOf({ ...base, foundation: { ...base.foundation, recordN: 3, coverN: 3, cover: 10 } }), ["foundation_thin"], "薄い駅は覆いの穴にしない");
  assert.deepEqual(holesOf({ ...base, foundation: { ...base.foundation, cover: 40 } }), ["foundation_cover"]);
  assert.deepEqual(holesOf({ ...base, foundation: { ...base.foundation, push: 0, wait: 0, kb: [] } }), ["foundation_no_leaf"]);
  assert.deepEqual(holesOf({ ...base, foundation: { ...base.foundation, kb: [] } }), ["foundation_no_rule"]);
  assert.deepEqual(holesOf({ ...base, link: { n: 9, convs: 3, withPart: 9, share: 100, withBrain: 0, shareBrain: 0, top: [] } }), ["link_base_only"], "入口の行だけの駅は穴");
  assert.deepEqual(holesOf({ ...base, link: { n: 4, convs: 1, withPart: 0, share: 0, withBrain: 0, shareBrain: 0, top: [] } }), [], "番が少ない駅は見ない");
  assert.deepEqual(holesOf({ key: "won", ...base, foundation: { recordN: 0, push: 0, wait: 0, kb: [], cover: null, coverN: 0, coverSrc: "snapshot", coverHoles: {}, uncovered: [] } }), [], "申込以降は土台の穴にしない");
  assert.deepEqual(holesOf({ ...base, conductor: { n: 6, cands: 40, pick: 20, candsAvg: 3, tkN: 2, tkCands: 50 } }), ["conductor_cands"]);
  assert.deepEqual(holesOf({ ...base, grasp: { here: 60, hereN: 12, next: 40, nextN: 12, progress: 10, progressN: 12, day: "2026-12-26" } }), ["grasp_here", "grasp_next"]);
  assert.deepEqual(holesOf({ ...base, grasp: { here: 60, hereN: 9, next: 40, nextN: 9, progress: 10, progressN: 9, day: "2026-12-26" } }), []);
  assert.equal(MAP_AXIS_LINES.hereMin, 70);
});

t("表の行: 地図の鍵の全部＋データにだけある鍵・台帳の穴の行をつなぐ・markdown と quality_daily の1行", () => {
  const rows = mapAxisRows({
    link: linkCellsOf([{ key: "estimate", marks: [] }, { key: "estimate", marks: [] }, { key: "estimate", marks: [] }, { key: "estimate", marks: [] }, { key: "estimate", marks: [] }, { key: "?", marks: [] }]),
    conductor: new Map(),
    grasp: new Map(),
    ledger: [{ id: 1008, title: "地図の穴: route:progress_60d/station=estimate" }, { id: 701, title: "地図の穴: pickup:understand/kind=equip" }],
  });
  assert.equal(rows.length, 30, "29の鍵＋データにだけある ?");
  const e = rows.find((r) => r.key === "estimate")!;
  assert.deepEqual(e.ledger, [1008]);
  assert.ok(e.holes.includes("link_base_only"));
  const by = holesByType(rows);
  assert.equal(by.link_base_only[0], "estimate");
  const md = mapAxisMarkdown(rows, { at: "2026-12-27 05:00", linkDays: 7, linkTurns: 6, handFrom: "2026-12-25", handTurns: 0, graspDay: null });
  assert.ok(md.includes("| 見積（estimate） |") && md.includes("#1008") && md.includes("連携・部品0"));
  assert.ok(md.includes("成約（won）（申込以降は対象外）"));
  assert.deepEqual(rows.find((r) => r.key === "won")!.holes, []);
  assert.ok(!md.includes("undefined") && !md.includes("NaN"));
  const q = mapAxisQualityRow(rows, "2026-12-27");
  assert.equal(q.metric, MAP_AXIS_METRIC);
  assert.equal(q.scope, "all");
  assert.equal(q.value, rows.reduce((s, r) => s + r.holes.length, 0));
  assert.ok(Array.isArray((q.detail as { keys: unknown[] }).keys));
});

t("連携の訳: 出ている／段は上がっているのに 0／作ったまま off／名簿の外／スイッチ無し", () => {
  assert.equal(markWhyOf({ mark: "a", n: 3, switches: [] }), "seen", "出ていればスイッチを問わない");
  assert.equal(markWhyOf({ mark: "a", n: 0, switches: [] }), "no_switch");
  assert.equal(markWhyOf({ mark: "a", n: 0, switches: [{ name: "A_LINE", def: "off", table: "all" }] }), "up_but_zero", "段の表の all が先");
  assert.equal(markWhyOf({ mark: "a", n: 0, switches: [{ name: "A_LINE", def: "all", table: null }] }), "up_but_zero", "表に行が無ければコードの既定");
  assert.equal(markWhyOf({ mark: "a", n: 0, switches: [{ name: "A_LINE", def: "all", table: "off" }] }), "built_off", "表の off はコードの既定より先");
  assert.equal(markWhyOf({ mark: "a", n: 0, switches: [{ name: "A_LINE", def: "off", table: null }] }), "built_off");
  assert.equal(markWhyOf({ mark: "a", n: 0, switches: [{ name: "A_ENV", def: null, table: null }] }), "env_only");
  assert.equal(markWhyOf({ mark: "a", n: 0, switches: [{ name: "A_ENV", def: null, table: null }, { name: "A_LINE", def: "off", table: null }] }), "built_off", "名簿の中のスイッチが1つでもあれば作ったまま off");
  const g = markWhyGroups([{ mark: "x", n: 1, switches: [] }, { mark: "y", n: 9, switches: [] }, { mark: "z", n: 0, switches: [{ name: "Z_LINE", def: "off", table: null }] }]);
  assert.deepEqual(g.seen.map((x) => x.mark), ["y", "x"], "出ている物は番の多い順");
  assert.equal(g.built_off.length, 1);
  const md = mapAxisMarkdown([], { at: "2026-01-01 00:00", linkDays: 7, linkTurns: 0, handFrom: "2026-01-01", handTurns: 0, graspDay: null, markWhy: [{ mark: "z", n: 0, switches: [{ name: "Z_LINE", def: "off", table: null }] }] });
  assert.ok(md.includes("## 連携の訳") && md.includes("Z_LINE（既定 off）"));
});

t("書いてよい時: JST 22時〜翌8時の前だけ（条件③）", () => {
  const at = (s: string) => Date.parse(`${s}+09:00`);
  assert.ok(mapAxisNightWindowOk(at("2026-12-27T22:05:00")) && mapAxisNightWindowOk(at("2026-12-28T00:30:00")) && mapAxisNightWindowOk(at("2026-12-28T07:59:00")));
  assert.ok(!mapAxisNightWindowOk(at("2026-12-28T08:00:00")) && !mapAxisNightWindowOk(at("2026-12-27T13:00:00")) && !mapAxisNightWindowOk(at("2026-12-27T21:59:00")));
});

// 統括役 12/27 の条件⑤: 同じ日に2回書いても1行（quality_daily_uniq＝day・metric・scope で上書き）
(async () => {
  const store = new Map<string, Record<string, unknown>>();
  const calls: string[] = [];
  const fake = { from: (t: string) => ({ upsert: async (rows: unknown[], o: { onConflict: string }) => {
    calls.push(`${t}|${o.onConflict}`);
    for (const r of rows as Array<Record<string, unknown>>) store.set(o.onConflict.split(",").map((k) => String(r[k])).join("|"), r);
    return { error: null };
  } }) };
  const rows1 = mapAxisRows({ link: new Map(), conductor: new Map(), grasp: new Map(), ledger: [] });
  const r1 = mapAxisQualityRow(rows1, "2026-12-27");
  await writeMapAxisDaily(fake, r1);
  await writeMapAxisDaily(fake, { ...r1, value: r1.value + 1 });
  assert.equal(store.size, 1, "同じ日に2回書いても1行");
  assert.equal(store.values().next().value?.value, r1.value + 1, "2回目の値で上書き");
  await writeMapAxisDaily(fake, mapAxisQualityRow(rows1, "2026-12-28"));
  assert.equal(store.size, 2, "次の日は別の行");
  assert.ok(calls.every((c) => c === "quality_daily|day,metric,scope"), "quality_daily の一意の鍵（day・metric・scope）で当てる");
  assert.equal(MAP_AXIS_UPSERT_ON, "day,metric,scope");
  const bad = { from: () => ({ upsert: async () => ({ error: { message: "x" } }) }) };
  await assert.rejects(() => writeMapAxisDaily(bad, r1), /quality_daily map_axis:holes/, "書けない時は投げる（黙って0にしない）");
  ok++;
  console.log(`map-axis-table: ${ok} ok`);
})().catch((e) => { console.error(e); process.exit(1); });

