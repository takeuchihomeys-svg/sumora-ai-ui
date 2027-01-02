// app/lib/__tests__/metric-map-idle-hole.test.ts — 地図の穴: 動いていない todo の行は「作業がある」に数えない（穴のまま・行だけ）
//   2027-01-02 作業員W1（統括役の頼み・#2235 の続き）。偽の DB も LLM も使わない（純関数と配線の字だけ）。
//   実行: npx tsx app/lib/__tests__/metric-map-idle-hole.test.ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { rankLeaves, holesOf, mapHoleSplitOf, idleHoleLineOf, idleItemOf, IDLE_TODO_DAYS, HOLE_MISSES, type MapNode, type ForecastItem } from "../metric-map";

let pass = 0, fail = 0;
const t = (name: string, ok: boolean, info?: unknown) => { if (ok) { pass++; console.log(`  OK  ${name}`); } else { fail++; console.log(`  NG  ${name}${info === undefined ? "" : ` … ${JSON.stringify(info).slice(0, 300)}`}`); } };
const NOW = Date.parse("2027-01-02T12:00:00+09:00");
const R = "pickup:understand";
const node = (key: string, depth: number, dim: MapNode["dim"], n: number, misses: number): MapNode =>
  ({ key, parent: depth ? key.split("/").slice(0, -1).join("/") : null, depth, dim, val: depth ? key.split("/").pop()!.split("=")[1] : null, label: key, n, ok: n - misses, misses, value: n ? Math.round(((n - misses) / n) * 1000) / 10 : null });
const it = (o: Partial<ForecastItem> & { id: number }): ForecastItem => ({
  title: `地図の穴: ${o.forecast_leaf ?? R}`, stage: "todo", owner: "統括役", priority: null, switch_name: null, switch_default: null, next_step: "外れの番を実物で読む", blocker: null,
  forecast_metric: null, forecast_leaf: R, forecast_writer_select: null, forecast_before: null, forecast_low: null, forecast_high: null, progress_at: null, created_at: "2026-11-25T10:00:00+09:00", ...o,
});

// 実物の形を小さくした木（12/25 の物件の条件の読み: 設備の欄が無い 64番・19番・事実の欄）
const CK = `${R}/kind=equip/scene=counter_kitchen/miss=field_none`, ST = `${R}/kind=equip/scene=stove/miss=field_none`, RENT = `${R}/kind=facts/scene=rent/miss=field_none`;
const nodes: MapNode[] = [
  node(R, 0, null, 200, 100),
  node(`${R}/kind=equip`, 1, "kind", 120, 83),
  node(`${R}/kind=equip/scene=counter_kitchen`, 2, "scene", 80, 64), node(`${R}/kind=equip/scene=counter_kitchen/miss=ok`, 3, "miss", 16, 0), node(CK, 3, "miss", 64, 64),
  node(`${R}/kind=equip/scene=stove`, 2, "scene", 40, 19), node(`${R}/kind=equip/scene=stove/miss=ok`, 3, "miss", 21, 0), node(ST, 3, "miss", 19, 19),
  node(`${R}/kind=facts`, 1, "kind", 80, 17),
  node(`${R}/kind=facts/scene=rent`, 2, "scene", 50, 15), node(`${R}/kind=facts/scene=rent/miss=ok`, 3, "miss", 35, 0), node(RENT, 3, "miss", 15, 15),
  node(`${R}/kind=facts/scene=vacancy`, 2, "scene", 30, 2), node(`${R}/kind=facts/scene=vacancy/miss=ok`, 3, "miss", 28, 0), node(`${R}/kind=facts/scene=vacancy/miss=field_none`, 3, "miss", 2, 2),
];
const items: ForecastItem[] = [
  it({ id: 701, forecast_leaf: CK }), it({ id: 702, forecast_leaf: ST }), it({ id: 711, forecast_leaf: `${R}/kind=facts` }),
  it({ id: 710, forecast_leaf: `${R}/kind=facts/scene=vacancy/miss=field_none`, stage: "dropped" }),
  // 動いている行（building）は progress_at が古くても今まで通り覆う
  it({ id: 1966, title: "地図の枝を DB の正本でそろえる", forecast_leaf: `${R}/kind=facts/scene=rent`, stage: "building", progress_at: "2026-12-01T10:00:00+09:00" }),
];

// ── 1. 前の数え方（nowMs なし）は今まで通り: 行が1本あれば覆う ──
{
  const old = rankLeaves(nodes, items);
  const ck = old.find((r) => r.key === CK)!;
  t("前の数え方: 一番多い葉 64番は穴でない（#701 が覆う）・印は付かない", !ck.hole && ck.items.includes(701) && ck.idleOnly === undefined && ck.nextStep.startsWith("#701（todo）"), ck);
  t("前の数え方: 穴 0", holesOf(old, nodes).filter((h) => !h.hold).length === 0);
}
// ── 2. 動いていない todo の行は作業に数えない（穴のまま・行だけ N日）──
const rk = rankLeaves(nodes, items, { nowMs: NOW });
{
  const ck = rk.find((r) => r.key === CK)!;
  t("64番の葉は穴・行だけ（#701・38日）", ck.hole && ck.idleOnly === true && ck.holeKey === CK && ck.idleItems?.[0].id === 701 && ck.idleItems?.[0].days === 38, ck);
  t("次の手の字: 穴のまま・行だけ #701（38日）・新しい行は作らない", ck.nextStep.startsWith("穴のまま・行だけ #701（38日）") && ck.nextStep.includes("新しい行は作らない") && ck.nextStep.includes("外れ 64"), ck.nextStep);
  t("行の番号は今まで通り items に残る（誰の行かが見える）", ck.items.includes(701));
  const rent = rk.find((r) => r.key === RENT)!;
  t("building の行は今まで通り覆う（#711 が動いていなくても #1966 があれば穴でない）", !rent.hole && rent.idleOnly === false && rent.nextStep.startsWith("#1966（building）"), rent);
  t("順位の並びは前の数え方と同じ（点は変えない）", JSON.stringify(rk.map((r) => [r.key, r.score])) === JSON.stringify(rankLeaves(nodes, items).map((r) => [r.key, r.score])));
}
// ── 3. 動いていないの定め（統括役: stage が todo で、progress_at が空か14日より古い）──
{
  t("14日以内に進んだ todo は動いている", idleItemOf(it({ id: 1, progress_at: "2026-12-25T10:00:00+09:00" }), NOW) === null);
  t("14日より前に進んだ todo は動いていない（日数は進んだ時刻から）", JSON.stringify(idleItemOf(it({ id: 2, progress_at: "2026-12-10T10:00:00+09:00" }), NOW)) === JSON.stringify({ id: 2, days: 23 }));
  t("作って9日の todo でも progress_at が空なら動いていない（統括役の定めのまま・日数は作った日から）", JSON.stringify(idleItemOf(it({ id: 1511, created_at: "2026-12-24T10:00:00+09:00" }), NOW)) === JSON.stringify({ id: 1511, days: 9 }));
  t("building・testing・竹内さん待ちは動いていないに数えない", ["building", "testing", "waiting_owner", "built_off", "blocked"].every((s) => idleItemOf(it({ id: 3, stage: s }), NOW) === null));
  t("悪い入力: 読めない progress_at は空と同じ・作った時刻も無ければ日数は null（字は ?日）", JSON.stringify(idleItemOf(it({ id: 4, progress_at: "いつか", created_at: null }), NOW)) === JSON.stringify({ id: 4, days: null }));
  t("線はちょうど14日まで動いている（IDLE_TODO_DAYS）", IDLE_TODO_DAYS === 14 && idleItemOf(it({ id: 5, progress_at: new Date(NOW - 14 * 86_400_000).toISOString() }), NOW) === null && idleItemOf(it({ id: 6, progress_at: new Date(NOW - 14 * 86_400_000 - 1).toISOString() }), NOW)?.days === 14);
  const moved = rankLeaves(nodes, items.map((x) => (x.id === 702 ? { ...x, progress_at: "2026-12-28T10:00:00+09:00" } : x)), { nowMs: NOW }).find((r) => r.key === ST)!;
  t("葉の行が14日以内に進めば穴でない（次の手はその行）", !moved.hole && moved.nextStep.startsWith("#702（todo）"), moved);
}
// ── 4. 穴の一覧・2つの数え方（新しい行が増えない）──
{
  const sp = mapHoleSplitOf(nodes, items, { nowMs: NOW });
  // 事実の欄: 葉ごとの外れは 2 でも種類の段で 17（線 3 の上）＝種類の鍵の穴（#711 が動いていない）。やめると次の朝に同じ鍵の行が立つ形
  t("見せる穴: 64番・19番の葉と事実の欄の種類（全部が行だけ）", sp.holes.map((h) => h.key).sort().join("|") === [CK, ST, `${R}/kind=facts`].sort().join("|") && sp.holes.every((h) => h.idleOnly), sp.holes);
  t("行を作る側の穴（cover）は前の数え方と同じ 0＝新しい行が増えない", sp.coverHoles.length === 0 && holesOf(rankLeaves(nodes, items), nodes).filter((h) => !h.hold).length === 0);
  t("行だけの行の一覧（古い順・重ねない）", JSON.stringify(sp.idleRows) === JSON.stringify([{ id: 701, days: 38 }, { id: 702, days: 38 }, { id: 711, days: 38 }]), sp.idleRows);
  const line = idleHoleLineOf(sp.idleHoles, (k) => k.split("/").slice(1).join(" › "));
  t("朝の1枚の1行: 穴のまま・行だけ 3・#701（38日）・新しい行は作らない", !!line && line.startsWith("- 穴のまま・行だけ 3（動いていない todo の行 3本") && line.includes("#701（38日）") && line.includes("新しい行は作らない") && line.includes("外れ 64"), line);
  t("行だけの穴が無ければ1行も出さない", idleHoleLineOf([]) === null);
  // 混ざった穴: 同じ場面の鍵に、行だけの葉と行の無い葉がある → idleOnly でない（新しい行の元は行の無い葉の方＝前の数え方でも穴）
  const mixNodes: MapNode[] = [node(R, 0, null, 40, 6), node(`${R}/kind=equip`, 1, "kind", 40, 6), node(`${R}/kind=equip/scene=x`, 2, "scene", 40, 6),
    node(`${R}/kind=equip/scene=x/miss=a`, 3, "miss", 2, 2), node(`${R}/kind=equip/scene=x/miss=b`, 3, "miss", 2, 2), node(`${R}/kind=equip/scene=x/miss=ok`, 3, "miss", 36, 0)];
  const mixItems = [it({ id: 801, forecast_leaf: `${R}/kind=equip/scene=x/miss=a` })];
  const mix = mapHoleSplitOf(mixNodes, mixItems, { nowMs: NOW });
  const h = mix.holes.find((x) => x.key === `${R}/kind=equip/scene=x`);
  t("混ざった穴は idleOnly でなく、行だけの葉の数と行を持つ", !!h && !h.idleOnly && h.leaves === 2 && h.idleLeaves === 1 && h.idle.map((x) => x.id).join() === "801" && h.misses === 4 && h.idleMisses === 2, h);
  t("混ざった穴の cover（行を作る側）は前の数え方と同じ（行の無い葉の外れ 2 だけ）", JSON.stringify(mix.coverHoles.map((x) => [x.key, x.misses, x.leaves])) === JSON.stringify([[`${R}/kind=equip/scene=x`, 2, 1]]), mix.coverHoles);
}
// ── 5. 19本の形（本番 12/25 の地図の穴の行・17本が todo で progress_at が空・#710 は dropped・#720 は done）──
{
  const ids = [701, 702, 704, 707, 708, 709, 711, 712, 717, 718, 719, 721, 751, 810, 910, 980, 1008];
  const created = (id: number) => (id === 751 ? "2026-11-26" : id === 810 ? "2026-11-27" : id === 910 ? "2026-12-02" : id === 980 ? "2026-12-07" : id === 1008 ? "2026-12-08" : "2026-11-25");
  const Q = "route:progress_60d";
  const big: MapNode[] = [node(Q, 0, null, 17 * 20 + 40, 17 * 5 + 5)];
  const rows: ForecastItem[] = [];
  ids.forEach((id, i) => {
    const s = `${Q}/station=s${i}`;
    big.push(node(s, 1, "station", 20, 5), node(`${s}/miss=ok`, 2, "miss", 15, 0), node(`${s}/miss=stuck`, 2, "miss", 5, 5));
    rows.push(it({ id, forecast_leaf: `${s}/miss=stuck`, created_at: `${created(id)}T10:00:00+09:00` }));
  });
  // 1511 は作って9日（progress_at は空）・710 は dropped・720 は done（葉が無い＝閉じる手が閉じた）
  big.push(node(`${Q}/station=po`, 1, "station", 40, 5), node(`${Q}/station=po/miss=ok`, 2, "miss", 35, 0), node(`${Q}/station=po/miss=stuck`, 2, "miss", 5, 5));
  rows.push(it({ id: 1511, forecast_leaf: `${Q}/station=po/miss=stuck`, created_at: "2026-12-24T10:00:00+09:00" }), it({ id: 710, forecast_leaf: `${Q}/station=gone`, stage: "dropped" }), it({ id: 720, forecast_leaf: `${Q}/station=gone2`, stage: "done" }));
  const sp = mapHoleSplitOf(big, rows, { nowMs: NOW });
  t("19本の形: 前の数え方では穴 0（行が全部を隠していた）", sp.coverHoles.length === 0 && holesOf(rankLeaves(big, rows), big).filter((x) => !x.hold).length === 0);
  t("19本の形: 動いていない18本の葉が全部見える（穴 18・全部が行だけ）", sp.holes.length === 18 && sp.idleHoles.length === 18 && sp.idleRows.length === 18, sp.holes.length);
  t("19本の形: 閉じた2本（dropped・done）は数えない", !sp.idleRows.some((x) => x.id === 710 || x.id === 720));
  t("19本の形: 一番古い行の日数は 38日（11/25）・#1511 は 9日", sp.idleRows[0].days === 38 && sp.idleRows.find((x) => x.id === 1511)?.days === 9);
  t("19本の形: 穴の線（外れ 3）は前と同じ", HOLE_MISSES === 3 && sp.holes.every((x) => x.misses >= HOLE_MISSES));
  // 1本が building に進めば、その葉だけ穴でなくなる（ほかは行だけのまま）
  const sp2 = mapHoleSplitOf(big, rows.map((x) => (x.id === 704 ? { ...x, stage: "building" } : x)), { nowMs: NOW });
  t("19本の形: #704 を building にするとその葉だけ穴から外れる（17）", sp2.holes.length === 17 && !sp2.idleRows.some((x) => x.id === 704));
}
// ── 6. 配線（行の頭が // の注記は見ない）──
{
  const strip = (f: string) => readFileSync(join(__dirname, ...f.split("/")), "utf8").split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join("\n");
  const mms = strip("../../../scripts/lib/metric-map-server.ts"), wi = strip("../../../scripts/work-items.ts"), el = strip("../../../scripts/exam-leaf.ts");
  t("配線: 朝の1枚は mapHoleSplitOf に今の時刻を渡す", mms.includes("mapHoleSplitOf(nodes, its, { examByLeaf, writerSelect: def.writerSelect, nowMs: now })"));
  t("配線: 台帳に足す地図の穴は cover の穴（hsCover）から＝新しい行が増えない", mms.includes("holesAll ? hsCover.filter((x) => x.misses >= 3) : hsCover.slice(0, 3)") && !mms.includes("holesAll ? hs.filter("));
  t("配線: 弱い葉の台帳の候補も cover の順位（rankedCover）から", mms.includes("for (const r of rankedCover) if (r.hole || !r.items.length) weakLeaves.push"));
  t("配線: 穴の行を閉じる手の材料（r0）も cover の順位のまま", mms.includes("const r0 = noHoleRows.length === its.length ? rankedCover : rankLeaves(nodes, noHoleRows, { examByLeaf, writerSelect: def.writerSelect })"));
  t("配線: 穴の数は見せる側（hs）・detail に行だけの穴と前の数え方の数", mms.includes("value: hs.length, n: ranked.length, detail: { idle_only: split.idleHoles.length") && mms.includes("cover_holes: hsCover.length"));
  t("配線: 台帳の読みに progress_at と created_at", /ITEM_COLS = "[^"]*,progress_at,created_at"/.test(mms));
  t("配線: 朝の1枚に行だけの1行と次の手の字", mms.includes("...(idleLine ? [idleLine] : [])") && mms.includes("r.idleOnly ? `穴のまま・行だけ"));
  t("配線: work-items の地図（見る・--map-build）も今の時刻を渡す", (wi.match(/writerSelect: def\.writerSelect, nowMs: Date\.now\(\) \}\)/g) ?? []).length === 2);
  t("配線: 試験の順番（exam-leaf）は今まで通り（nowMs を渡さない）", el.includes('rankLeaves(nodesFromRows(tree.rows), await loadForecastItems(sb), { writerSelect: "style" })'));
}

console.log(`\nmetric-map-idle-hole: ${pass} OK / ${fail} NG`);
if (fail) process.exit(1);
