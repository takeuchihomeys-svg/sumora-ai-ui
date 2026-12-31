// scripts/lib/station-expect-table.ts — 駅の想定の表（app/lib/station-expect.ts の StationExpectTable）を竹内さん本人の全部の記録から作る
//   （純関数・LLM 0・DB 0・本文なし・会話 id は表に入れない）
//
// 2026-12-28 作業員W1（台帳 #1964・統括役 12/28 10〜11時台の決め）:
//   入力は W2 の全部の記録（exam-cache/full-record の turns.jsonl・convs.jsonl の節目・summary.at）。数えるのは scope=in の番で、駅が地図の駅の物だけ。
//   次の駅＝turn-backplan.laterStationsOf（本線の駅が変わった先の1つ目・申込以降の番は applying・申込に入った時＝申込以降の番か節目の申込の日の正午の早い方も渡す）。申込30日・内覧14日＝turn-outcomes.turnOutcomeOf（窓が閉じていない番は数えない）。
//   一手ごとの数は本人と確かめた一手だけ（turn-outcomes.labelNoiseOf の style_writer・aix_no_press・aix_unknown を除く・KB 584dd29b の決め）。
//   薄い所: 駅の行・場面のマス・一手は、数える番が thinN（MAP_THIN_N と同じ 5）に届く物だけ表に入れる（届かないマスは読む側が上の段＝駅へ戻す）。
//   当てはまり（fit）: 申込30日・内覧14日の Brier を、その会話の番を除いて数える（段＝全部／駅／駅×場面／駅×一手・thinN に届かない段は上の段へ）。
//     次の駅の当たりは W2 の map-check の朝の数（backdata:map:next1）が正本＝ここでは数えない（表の段 level1 はその数から読む・station-expect-build.ts）。
// 2026-12-29 作業員W1（#1964・fb3df722 ②）: 素朴な基準の門の数（gate1）も同じ朝の数の1行から写す（next1GateOf・数えるのは W2 の正本のまま・ここは写すだけ）。
// 2026-12-31 作業員W1（台帳 #2098・KB b1092e9e）: 当てはまり（fit）の正を時刻をそろえた数えにした（番ごとに、本番がその番の時に読めた表＝切りの時刻
//   scripts/lib/map-time-cut.mapTimeCutOf より前の番で、申込30日・内覧14日の札もそこまでに分かった物だけ＝outcomeKnownAtOf・timeBrierOf）。
//   その会話を除く古い数え（brierLooOf＝後の時刻の番と後から分かった札も入る）は参考として fitLoo に並べる。表の行（rows・cells）は今まで通り（本番が読む表＝全部の記録）
import { laterStationsOf } from "./turn-backplan";
import { outcomeKnownAtOf, timeBrierOf } from "./map-time-cut";
import { labelNoiseOf, turnOutcomeOf, type LabelNoise, type Milestones, type OutcomeTurn } from "./turn-outcomes";
import {
  EXPECT_KEY_JOIN, expectSceneKeyOf, STATION_EXPECT_MAX_AGE_DAYS, STATION_EXPECT_V,
  type ExpectCell, type ExpectFit, type ExpectMove, type ExpectNext, type ExpectNextGate, type ExpectRow, type ExpectSrc, type StationExpectTable,
} from "../../app/lib/station-expect";

/** 薄い所の線（scripts/lib/map-check.MAP_THIN_N と同じ 5） */
export const STATION_EXPECT_THIN_N = 5;
/** 表に入れる駅ごとの一手の数（本人の番の多い順） */
export const STATION_EXPECT_MOVES_STORE = 8;
/** 表に入れる次の駅の数（多い順） */
export const STATION_EXPECT_NEXT_STORE = 6;
/** 一手の数から除く揺れ（本人と確かめていない一手） */
export const EXPECT_MOVE_NOISE: readonly LabelNoise[] = ["style_writer", "aix_no_press", "aix_unknown"];

export type ExpectTurn = OutcomeTurn & { scope?: string | null; station?: string | null; branch?: string | null; scene?: string | null };
export type ExpectBuildInput = {
  /** 全部の記録の番（scope を問わない＝同じ会話の後の駅・申込に入った時を数えるのに申込以降の番も要る） */
  turns: readonly ExpectTurn[];
  milestones: ReadonlyMap<string, Milestones>;
  /** 記録を作った時刻（summary.at）。窓が閉じていない番の結果は数えない */
  snapshotAt: string;
  /** 地図の駅（ROUTE_NODES）。名前は表に写す */
  nodes: Readonly<Record<string, { name: string }>>;
  /** 一手の読み方（route-map-extras.actJa） */
  actName: (act: string) => string;
  mapFp: string;
  mapV: string | null;
  level1: "駅" | "駅×場面";
  level1From: string;
  /** 2026-12-29 #1964: 素朴な基準の門の数（next1GateOf・無い時は表に入れない＝読む側は次の駅の割合を出さない） */
  gate1?: ExpectNextGate | null;
  builtAt: string;
  /** 除く会話（頭8字・試験の写しは問題の会話を除く） */
  excludeConvs?: ReadonlySet<string>;
  thinN?: number;
};

const D = 86_400_000;
const msOf = (iso: string | null | undefined) => { const v = Date.parse(String(iso ?? "")); return Number.isFinite(v) ? v : null; };
const jstNoonMs = (day: string | null | undefined) => (day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T12:00:00+09:00`) : null);
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const r1 = (x: number) => Math.round(x * 10) / 10;
const topNext = (m: Map<string, number>): ExpectNext => [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, STATION_EXPECT_NEXT_STORE).map(([k, v]) => [k, v] as const);
const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

/** 1番の数え（表と当てはまりが同じ物を使う） */
export type ExpectSample = {
  conv: string; atMs: number; node: string; sceneKey: string | null; act: string | null; own: boolean;
  y1: string | null; ap: boolean | null; vw: boolean | null; dA: number | null; mA: number | null;
  /** 2026-12-31 #2098: 申込30日・内覧14日の札が分かった時刻（ms・null＝札なし）＝時刻をそろえた当てはまりが使う（無い番はその数えに入らない） */
  apAt?: number | null; vwAt?: number | null;
};

/** 全部の記録の番 → 数える番（scope=in・地図の駅・除く会話でない・時刻が読める） */
export function expectSamplesOf(i: Pick<ExpectBuildInput, "turns" | "milestones" | "snapshotAt" | "nodes" | "excludeConvs">): ExpectSample[] {
  const ex = i.excludeConvs ?? new Set<string>();
  const snapMs = msOf(i.snapshotAt) ?? Date.now();
  const byConv = new Map<string, ExpectTurn[]>();
  for (const t of i.turns) {
    if (!t?.conv || ex.has(t.conv)) continue;
    const xs = byConv.get(t.conv);
    if (xs) xs.push(t); else byConv.set(t.conv, [t]);
  }
  const out: ExpectSample[] = [];
  for (const [conv, xs] of byConv) {
    const ms = i.milestones.get(conv) ?? {};
    // 申込に入った時（申込以降の番の最初か、節目の申込の日の正午の早い方・番より後の物だけ）
    const postApply = xs.filter((u) => u.scope === "post_apply").map((u) => msOf(u.at)).filter((v): v is number => v !== null).sort((a, b) => a - b);
    const appliedNoon = jstNoonMs(ms.applied ?? null);
    const inTurns = xs.filter((u) => u.scope === "in").map((u) => msOf(u.at)).filter((v): v is number => v !== null).sort((a, b) => a - b);
    for (const t of xs) {
      const atMs = msOf(t.at);
      if (t.scope !== "in" || !t.station || !(t.station in i.nodes) || atMs === null) continue;
      const cands = [postApply.find((v) => v > atMs) ?? null, appliedNoon !== null && appliedNoon > atMs ? appliedNoon : null].filter((v): v is number => v !== null);
      const applyMs = cands.length ? Math.min(...cands) : null;
      // 次の駅は申込に入った時（節目の申込の日も）を渡して読む＝申込以降の番が記録に無い会話も、先に申込が来れば次は applying
      const later = laterStationsOf(t, xs, { max: 1, appliedAtMs: applyMs });
      const oc = turnOutcomeOf(t, ms, snapMs);
      const noise = labelNoiseOf(t);
      out.push({
        conv, atMs, node: t.station, sceneKey: expectSceneKeyOf(t.station, t.scene ?? null), act: t.act ? String(t.act) : null,
        own: !!t.act && !noise.some((x) => EXPECT_MOVE_NOISE.includes(x)),
        y1: later[0]?.n ?? null, ap: oc.apply30, vw: oc.viewing14,
        dA: applyMs !== null ? r1((applyMs - atMs) / D) : null,
        mA: applyMs !== null ? inTurns.filter((v) => v >= atMs && v < applyMs).length : null,
        // 2026-12-31 #2098: 札が分かった時刻（turnOutcomeOf と同じ材料＝次の出来事 next と節目の日・false は窓の終わり）
        apAt: outcomeKnownAtOf({ atMs, y: oc.apply30, windowDays: 30, nextKind: t.next?.kind ?? null, nextH: t.next?.h ?? null, kind: "申込", milestoneDay: ms.applied ?? null }),
        vwAt: outcomeKnownAtOf({ atMs, y: oc.viewing14, windowDays: 14, nextKind: t.next?.kind ?? null, nextH: t.next?.h ?? null, kind: "内覧", milestoneDay: ms.viewing ?? null }),
      });
    }
  }
  return out.sort((a, b) => a.atMs - b.atMs || (a.conv < b.conv ? -1 : a.conv > b.conv ? 1 : 0));
}

/**
 * Brier（その会話の番を除いて数える・純関数）。keysOf は細かい段から順の鍵（null は飛ばす）・最後に全部（"*"）。
 * 除いた後に thinN 番以上ある一番細かい段の割合で当てる。base＝鍵なし（全部の番の割合）。y が null の番は数えない。
 * 2026-12-28 作業員W1（#2004）: 地図の木（scripts/lib/map-tree.ts）も同じ数え方で読むので、番の形を問わない形にした（中身は brierLooOf と同じ・数え方を2つに書かない）。
 *   thinConvs＝除いた後に残る会話の数の線（地図の木は 3・統括役 12/28「薄い節は会話の数も見る」）。既定 0＝#1964 の表の数え方は今と同じ。
 */
export function looBrierOf<T>(samples: readonly T[], yOf: (s: T) => boolean | null, convOf: (s: T) => string, keysOf: (s: T) => ReadonlyArray<string | null>, thinN = STATION_EXPECT_THIN_N, thinConvs = 0): { n: number; convs: number; brier: number | null } {
  const rs = samples.filter((s) => yOf(s) !== null);
  type Cell = { n: number; p: number; cs: Set<string> };
  const all = new Map<string, Cell>(), per = new Map<string, Cell>();
  const add = (m: Map<string, Cell>, k: string, y: boolean, c: string) => { const x = m.get(k) ?? { n: 0, p: 0, cs: new Set<string>() }; x.n++; if (y) x.p++; x.cs.add(c); m.set(k, x); };
  for (const s of rs) {
    const y = !!yOf(s), c = convOf(s);
    add(all, "*", y, c); add(per, `${c}\u0000*`, y, c);
    for (const k of keysOf(s)) if (k) { add(all, k, y, c); add(per, `${c}\u0000${k}`, y, c); }
  }
  let sum = 0, n = 0;
  for (const s of rs) {
    const y = yOf(s) ? 1 : 0, c = convOf(s);
    let p: number | null = null;
    for (const k of [...keysOf(s), "*"]) {
      if (!k) continue;
      const a = all.get(k), b = per.get(`${c}\u0000${k}`);
      if (!a) continue;
      const nn = a.n - (b?.n ?? 0);
      if (nn >= thinN && a.cs.size - (b ? 1 : 0) >= thinConvs) { p = (a.p - (b?.p ?? 0)) / nn; break; }
    }
    if (p === null) continue;
    sum += (p - y) ** 2; n++;
  }
  return { n, convs: new Set(rs.map(convOf)).size, brier: n ? Math.round((sum / n) * 10000) / 10000 : null };
}
/** 駅の想定の表の番（ExpectSample）の Brier（looBrierOf の入口・lab＝申込30日 ap／内覧14日 vw） */
export function brierLooOf(samples: readonly ExpectSample[], lab: "ap" | "vw", keysOf: (s: ExpectSample) => ReadonlyArray<string | null>, thinN = STATION_EXPECT_THIN_N): { n: number; convs: number; brier: number | null } {
  return looBrierOf(samples, (s) => s[lab], (s) => s.conv, keysOf, thinN);
}

/** 段ごとの Brier（全部／駅／駅×場面／駅×一手）。2026-12-31 #2098: その会話を除く古い数え＝参考（fitLoo）。正は expectFitTimeOf */
export function expectFitOf(samples: readonly ExpectSample[], lab: "ap" | "vw", thinN = STATION_EXPECT_THIN_N): ExpectFit {
  const base = brierLooOf(samples, lab, () => [], thinN);
  const st = brierLooOf(samples, lab, (s) => [s.node], thinN);
  const sc = brierLooOf(samples, lab, (s) => [s.sceneKey, s.node], thinN);
  const mv = brierLooOf(samples, lab, (s) => [s.act ? `${s.node}|${s.act}` : null, s.node], thinN);
  return { n: st.n, convs: st.convs, base: base.brier, station: st.brier, stationScene: sc.brier, stationMove: mv.brier };
}
/**
 * 2026-12-31 作業員W1（#2098・KB b1092e9e）: 段ごとの Brier の時刻をそろえた数え（正・純関数）。番ごとに、切りの時刻（scripts/lib/map-time-cut.mapTimeCutOf）
 * までに札が分かった番だけで段の割合を読む（同じ会話の前の番も使う＝本番の表にも入る）。段の読みと線は expectFitOf と同じ。読めない番は noPred
 */
export function expectFitTimeOf(samples: readonly ExpectSample[], lab: "ap" | "vw", thinN = STATION_EXPECT_THIN_N): ExpectFit {
  const one = (keys: (s: ExpectSample) => ReadonlyArray<string | null>) => timeBrierOf(samples, {
    y: (s) => s[lab], conv: (s) => s.conv, keys, at: (s) => s.atMs, knownAt: (s) => (lab === "ap" ? s.apAt : s.vwAt) ?? null,
  }, { thinN });
  const base = one(() => []);
  const st = one((s) => [s.node]);
  const sc = one((s) => [s.sceneKey, s.node]);
  const mv = one((s) => [s.act ? `${s.node}|${s.act}` : null, s.node]);
  return { n: st.n, convs: st.convs, base: base.brier, station: st.brier, stationScene: sc.brier, stationMove: mv.brier, noPred: st.noPred, cut: "time" };
}

/** 表を作る（純関数） */
export function buildStationExpectTable(i: ExpectBuildInput): StationExpectTable {
  const thinN = i.thinN ?? STATION_EXPECT_THIN_N;
  const ss = expectSamplesOf(i);
  type RowAcc = { n: number; convs: Set<string>; nx: Map<string, number>; nxN: number; ap: number; apN: number; vw: number; vwN: number; dA: number[]; mA: number[]; mv: Map<string, { n: number; nx: Map<string, number>; nxN: number }> };
  type CellAcc = { n: number; nx: Map<string, number>; nxN: number };
  const rows = new Map<string, RowAcc>(), cells = new Map<string, CellAcc>();
  for (const s of ss) {
    const r: RowAcc = rows.get(s.node) ?? { n: 0, convs: new Set<string>(), nx: new Map(), nxN: 0, ap: 0, apN: 0, vw: 0, vwN: 0, dA: [], mA: [], mv: new Map() };
    r.n++; r.convs.add(s.conv);
    if (s.y1) { bump(r.nx, s.y1); r.nxN++; }
    if (s.ap !== null) { r.apN++; if (s.ap) r.ap++; }
    if (s.vw !== null) { r.vwN++; if (s.vw) r.vw++; }
    if (s.dA !== null) r.dA.push(s.dA);
    if (s.mA !== null) r.mA.push(s.mA);
    if (s.own && s.act) {
      const m = r.mv.get(s.act) ?? { n: 0, nx: new Map<string, number>(), nxN: 0 };
      m.n++;
      if (s.y1) { bump(m.nx, s.y1); m.nxN++; }
      r.mv.set(s.act, m);
    }
    rows.set(s.node, r);
    if (s.sceneKey) {
      const c = cells.get(s.sceneKey) ?? { n: 0, nx: new Map(), nxN: 0 };
      c.n++;
      if (s.y1) { bump(c.nx, s.y1); c.nxN++; }
      cells.set(s.sceneKey, c);
    }
  }
  const src: ExpectSrc = "takeuchi";
  const outRows: Record<string, ExpectRow> = {};
  const usedIds = new Set<string>(), usedActs = new Set<string>();
  const srcCounts: Record<ExpectSrc, number> = { takeuchi: 0, staff_polished: 0, backoff: 0 };
  for (const [node, r] of [...rows].sort((a, b) => b[1].n - a[1].n || (a[0] < b[0] ? -1 : 1))) {
    if (r.n < thinN) continue;
    const mv: ExpectMove[] = [...r.mv].filter(([, m]) => m.nxN >= thinN).sort((a, b) => b[1].n - a[1].n || (a[0] < b[0] ? -1 : 1)).slice(0, STATION_EXPECT_MOVES_STORE)
      .map(([act, m]) => ({ act, n: m.n, nx: topNext(m.nx), nxN: m.nxN, src }));
    const dA = median(r.dA), mA = median(r.mA);
    outRows[node] = { n: r.n, c: r.convs.size, nx: topNext(r.nx), nxN: r.nxN, ap: [r.ap, r.apN] as const, vw: [r.vw, r.vwN] as const, dA: dA === null ? null : r1(dA), mA: mA === null ? null : Math.round(mA), mv, src };
    usedIds.add(node);
    for (const [k] of outRows[node].nx) usedIds.add(k);
    for (const m of mv) { usedActs.add(m.act); for (const [k] of m.nx) usedIds.add(k); srcCounts[m.src]++; }
    srcCounts[src]++;
  }
  const scene: Record<string, ExpectCell> = {};
  for (const [k, c] of [...cells].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    const node = k.split(EXPECT_KEY_JOIN)[0];
    if (c.nxN < thinN || !outRows[node]) continue;
    scene[k] = { n: c.n, nx: topNext(c.nx), nxN: c.nxN, src };
    for (const [id] of scene[k].nx) usedIds.add(id);
    srcCounts[src]++;
  }
  const names: Record<string, string> = {};
  for (const id of [...usedIds].sort()) names[id] = i.nodes[id]?.name ?? id;
  const acts: Record<string, string> = {};
  for (const a of [...usedActs].sort()) acts[a] = i.actName(a);
  const times = ss.map((s) => s.atMs);
  return {
    v: STATION_EXPECT_V, builtAt: i.builtAt, mapFp: i.mapFp, mapV: i.mapV,
    record: { from: times.length ? jstDay(Math.min(...times)) : "", to: times.length ? jstDay(Math.max(...times)) : "", at: i.snapshotAt, turns: ss.length, convs: new Set(ss.map((s) => s.conv)).size },
    level1: i.level1, level1From: i.level1From, ...(i.gate1 ? { gate1: i.gate1 } : {}), thinN, names, acts, rows: outRows, cells: { "駅×場面": scene },
    // 2026-12-31 #2098: 正＝時刻をそろえた当てはまり・参考＝その会話を除く古い数え
    fit: { apply30: expectFitTimeOf(ss, "ap", thinN), viewing14: expectFitTimeOf(ss, "vw", thinN) },
    fitLoo: { apply30: expectFitOf(ss, "ap", thinN), viewing14: expectFitOf(ss, "vw", thinN) },
    excludedConvs: i.excludeConvs?.size ?? 0, srcCounts,
  };
}

/** W2 の朝の数（quality_daily backdata:map:next1 の detail）から1手先の段を読む。shape_record（記録の線）→ shape の順に use_line・無ければ ⓪-2 の決めの駅×場面 */
export function level1FromYardstick(detail: unknown): { level1: "駅" | "駅×場面"; from: string } {
  const d = detail && typeof detail === "object" ? (detail as Record<string, unknown>) : null;
  const pick = (k: string) => { const x = d?.[k]; return x && typeof x === "object" ? (x as { use_line?: unknown }).use_line : undefined; };
  const rec = pick("shape_record"), sh = pick("shape");
  if (typeof rec === "boolean") return { level1: rec ? "駅×場面" : "駅", from: `朝の数 backdata:map:next1 の shape_record.use_line=${rec}` };
  if (typeof sh === "boolean") return { level1: sh ? "駅×場面" : "駅", from: `朝の数 backdata:map:next1 の shape.use_line=${sh}` };
  return { level1: "駅×場面", from: "既定（統括役 12/28 5時台の ⓪-2 の決め＝1手先は駅×場面・朝の数に use_line が無い）" };
}

/**
 * 2026-12-29 作業員W1（#1964・竹内さんの決め fb3df722 ②「素朴な基準を上回らない指標は使わない」・b7f033b5）: 素朴な基準の門の数（表の gate1）を
 *   W2 の朝の数（backdata:map:next1 の1行・day と detail）から写す（純関数）。写す欄は level1FromYardstick と同じ順（shape_record → shape）:
 *   駅×場面＝one.split（分けて測った当たり・その会話を除く）と station（駅だけ＝素朴な基準）。駅の段は station を当たりと素朴の両方に置く
 *   （素朴な基準そのもの＝門は開かない・数は見えるように残す）。朝の数の日（JST）が今日より先・STATION_EXPECT_MAX_AGE_DAYS 日より古い・読めない時は null
 *   （＝測っていない＝読む側は次の駅の割合を出さない・朝の数が止まったら2日で門が閉じる）。
 */
export function next1GateOf(detail: unknown, level1: "駅" | "駅×場面", day: unknown, nowMs: number): ExpectNextGate | null {
  const d = detail && typeof detail === "object" ? (detail as Record<string, unknown>) : null;
  const dd = typeof day === "string" ? day.slice(0, 10) : "";
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(dd)) return null;
  const age = (Date.parse(`${jstDay(nowMs)}T00:00:00Z`) - Date.parse(`${dd}T00:00:00Z`)) / D;
  if (!(age >= 0 && age <= STATION_EXPECT_MAX_AGE_DAYS)) return null;
  const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
  for (const k of ["shape_record", "shape"] as const) {
    const s = d[k] && typeof d[k] === "object" ? (d[k] as { level?: unknown; station?: unknown; one?: unknown }) : null;
    if (!s || !num(s.station)) continue;
    if (level1 === "駅") return { level: "駅", hit: s.station, naive: s.station, from: `${k}.station`, day: dd };
    const split = s.one && typeof s.one === "object" ? (s.one as { split?: unknown }).split : undefined;
    if (s.level === "駅×場面" && num(split)) return { level: "駅×場面", hit: split, naive: s.station, from: `${k}.one.split／${k}.station`, day: dd };
  }
  return null;
}

/** 問題集（problems.json の本文）から会話の頭8字を拾う（"conv":"<uuid>" だけ・本文は読まない＝正規表現で id の形だけ） */
export function examConvsOf(problemsText: string): Set<string> {
  const out = new Set<string>();
  for (const m of String(problemsText ?? "").matchAll(/"conv"\s*:\s*"([0-9a-f]{8})[0-9a-f-]{0,28}"/g)) out.add(m[1]);
  return out;
}
