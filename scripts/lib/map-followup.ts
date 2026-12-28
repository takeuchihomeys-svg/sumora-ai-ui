// scripts/lib/map-followup.ts — 地図の木の追客の枝（お客様が黙った時）を全部の記録の番から組む
//   （台帳 #2002 (a)・純関数・LLM 0・DB 0・本文なし・会話 id は節に入れない）。鍵と節の型の正本は app/lib/map-tree-key.ts（W1）。
//
// 2026-12-28 作業員W2（台帳 #2002 (a)・統括役 12/28 13時台「(a) の置き場の形と ③ の毎晩残る直しは、どちらも OK です」「追客の枝の節も同じ表に入る形にしてください」
//   「数え台本は scripts/ に純関数＋試験（構造・悪い入力・変異）で」・14時台「(a) の鍵:「駅:（黙った時） > 黙って<段> > 一手」を W1 の mapTreeKeysOf で作る案で OK」
//   ・W1 と1通で合わせた形（W1 01990bbc8 の MAP_TREE_FOLLOWUP_SCENE・mapTreeBranchOf・mapTreeFollowupOf・mapTreeNodeOk））:
//   理解の書面 ① 形: 分かれ道。本線の木（W1・お客様の通に答える番）の駅の根の下に、もう1本の枝（お客様が黙っていて竹内さんが続けて送った番）がぶら下がる。
//     段は 駅（本線の根・ここでは作らない）→ 駅:（黙った時）→ 黙った段 → 竹内さんの一手。どの節からも、実際に変わった次の駅（laterStationsOf の1つ目）か
//     終わり（申込・失注・止まり・まだ）へ枝（本線と同じ mapTreeNextOf＝次の駅の木の根につながる＝合流・後退は本線の網と同じ読み）。
//   ② 前提: 入口＝全部の記録の番（scripts/full-record-turns.ts の turns.jsonl）のうち追客の番（joined=followup＝こちらの通の後 24時間以上お客様の返事が無く、
//     竹内さんが続けて送った番・turn-segments の FOLLOWUP_GAP_MS）で、当てはまる番（scope in＝申込以降・時刻で送った挨拶を外す）かつ書き手が確か
//     （SURE_WRITER_SOURCES＝表 conductor_turn_vectors の作る側の門と同じ・文の癖の推定は数えて外す）。追客の番は表に1行も無い（12/28 の写し 1,578行と結ぶと
//     追客の番 163/163 が表なし）＝本線の木と同じ番を2度数えない。
//     黙った段＝お客様の最後の通から追客の通まで（quietH）。こちらの前の通からの時間（silentH）ではない（2回目・3回目の追客も、お客様が黙っている長さで段に入る）。
//     例外: 最初の追客＝前の追客が無いだけで同じ／続けて何度も追った番＝その時の黙った長さの段（30日を超えた後の追客は 30日超）／最後の番＝次の駅が無い→終わり。
//     結末: 記録の節目（会話の最初の内覧・申込・成約・失注の日・convs.jsonl）と番の後の最初の節目（next・時刻つき）。同じ日の節目は時刻が分からないので、
//     next が言う物だけ数える（turn-outcomes の dayAfterWithin と同じ）。止まり＝7日の内にお客様の発言が無く、7日たった（表の STALL_MS と同じ）。
//     申込30日＝turn-outcomes の apply30（窓が閉じていない番は分からない）。申込の時刻は next が申込ならその時刻、ほかは節目の日の終わり
//     （同じ日の申込の前の番の駅は数える・申込の後の番は申込以降の番として applying になる）。
//   ③ 入れ物: 節＝MapTreeNode（本線と同じ形＝表 map_tree_nodes の1行）。2〜4段目の場面の所は MAP_TREE_FOLLOWUP_SCENE（表の branch=followup は W1 の mapTreeBranchOf で決まる）。
//     一手の後の返事（nextReply）は2〜4段目に: 返した（48時間内）／返さない（48時間内）／（窓が開いている）。48時間＝「返事が止まった」の線 QUIET_SIGNAL_H
//     （追客しても同じ線の内に返事が無ければ、また黙った）。読む節は枝の中で戻す（2段目の 駅:（黙った時） まで・本線の駅の根へは戻さない＝本線の番の数を混ぜない）。
//     表に書くのは W1 の map-tree-build の1か所（この枝の晩の json <exam-cache>/map-tree/followup.json を同じ晩に読む）。この台本が書くのは json と quality_daily の1行だけ。
//   ④ 言い直し: お客様が黙った時に、竹内さんが何日目にどの一手で追い、その後お客様が返したか・どの駅へ進んだか・申込まで行ったかを、駅ごと・黙った段ごとに数える。
//     統括役 12/28 の地図の案「黙った段ごとの返った割合を『待つか物件オススメか』の材料に」の数の元（読む所はまだ作らない）。
//   2026-12-28 14時台（W1 #2012 ① の map-tree@2 に合わせて）: 4段目の札は本線の木と同じ mapTreeActOf（返信＋AIX＝both:<種類>）。種類は記録の番の moves を
//     turn-backdata.actKindOf で読む（本線の表の act_kind と同じ線）。置いた番のうち返信＋AIX の数は fill.both。
import { ROUTE_NODES } from "../../app/lib/apply-route-map";
import {
  isMapNodeIn, mapTreeActOf, mapTreeKeysOf, mapTreeMoveOf, mapTreeThick, MAP_TREE_ACT_NOISE, MAP_TREE_END_JA, MAP_TREE_FOLLOWUP_SCENE, MAP_TREE_REPLY_OPEN, MAP_TREE_THIN_CONVS,
  MAP_TREE_THIN_N, MAP_TREE_V,
  type MapTreeNode,
} from "../../app/lib/map-tree-key";
import { QUIET_SIGNAL_H } from "../../app/lib/turn-situation";
import { mapTreeAdvancedOf, mapTreeNextOf, type MapTreeDepthFill } from "./map-tree";
import { MAP_FINISHED, MAP_REACHED } from "./map-check";
import { mapDistTop, type MapDist } from "./map-dist";
import { labelNoiseOf, turnOutcomeOf, type Milestones, type OutcomeTurn } from "./turn-outcomes";
import { laterStationsOf } from "./turn-backplan";
import { actKindOf, STALL_MS } from "./turn-backdata";
import { SURE_WRITER_SOURCES } from "./backdata-check";

/** 全部の記録の番の joined の追客の名（scripts/lib/full-record-turns.ts の FTurn.joined） */
export const FOLLOWUP_JOINED = "followup";
/** 毎朝の物差しの名（quality_daily・頭は route＝地図・本線の route:map_tree と並ぶ1行） */
export const FOLLOWUP_METRIC = "route:map_followup";
/** 晩の json の置き場の名（<exam-cache>/map-tree/ の下・W1 の map-tree-build が同じ晩に読む） */
export const FOLLOWUP_JSON = "followup.json";
/** 黙った段（お客様の最後の通からの時間・時間）。段の名＝3段目の値（鍵の字・W1 と合わせた「黙って<段>」） */
export const FOLLOWUP_STEPS: ReadonlyArray<readonly [string, number]> = [
  ["黙って3日まで", 72], ["黙って3〜7日", 168], ["黙って7〜14日", 336], ["黙って14〜30日", 720], ["黙って30日超", Infinity],
];
/** 一手の後の返事の窓（時間）＝「返事が止まった」の線 */
export const FOLLOWUP_REPLY_H = QUIET_SIGNAL_H;
export const FOLLOWUP_REPLY_YES = `返した（${FOLLOWUP_REPLY_H}時間内）`;
export const FOLLOWUP_REPLY_NO = `返さない（${FOLLOWUP_REPLY_H}時間内）`;

/** 追客の枝に入れる番（全部の記録の turns.jsonl の1行の要る欄だけ・本文は無い） */
export type FollowupTurn = OutcomeTurn & { scope?: string | null; station?: string | null; branch?: string | null; quietH?: number | null };
/** 結末（表の outcome_stage と同じ名・内覧は記録の節目で「した」と「決めた」を分けないので viewed にまとめる＝木の数ではどちらも まだ） */
export type FollowupStage = "won" | "applied" | "viewed" | "lost" | "stalled" | "open";
/** 枝に入れる1行（会話は頭8字のまま持つが、節には入れない） */
export type FollowupRow = {
  conv: string; atMs: number; station: string; step: string; act: string | null; actOwn: boolean;
  later: string[]; stage: FollowupStage; ap30: boolean | null; reply: string;
};
/** 追客の番の数と穴（分母は追客の番） */
export type FollowupFill = {
  turns: number; followup: number; outScope: number; writerNotSure: number; badAt: number;
  noStation: number; unknownStation: number; noQuiet: number; placed: number;
  noAct: number; actNoise: number; noMilestones: number;
  /** 置いた番のうち4段目の札が返信＋AIX（both:<種類>・W1 の mapTreeActOf） */
  both: number;
};
/** 黙った段ごとのまとめ（駅をまたいで・数だけ）。acts＝本人と確かめた一手の多い順3つ（返した＝窓の閉じた番のうち） */
export type FollowupStepSum = {
  step: string; n: number; convs: number; replied: number; noReply: number; open: number; reached: number; ap30: number; ap30N: number;
  next: Array<[string, number]>; acts: Array<{ act: string; n: number; replied: number; closed: number }>;
};
export type FollowupBuild = {
  v: string; mapFp: string | null; thinN: number; thinConvs: number; mapVersion: string | null;
  record: { from: string | null; to: string | null; turns: number; convs: number; snapshot: string };
  fill: FollowupFill; depth: MapTreeDepthFill[]; steps: FollowupStepSum[]; nodes: MapTreeNode[];
};
type Nodes = Readonly<Record<string, unknown>>;

const H = 3_600_000, D = 86_400_000;
const pct = (a: number, b: number): number | null => (b ? Math.round((a / b) * 1000) / 10 : null);
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
const jstDayOf = (ms: number) => new Date(ms + 9 * H).toISOString().slice(0, 10);
const jstDayStartMs = (day: string | null | undefined): number => (day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00+09:00`) : NaN);
/** 節目の日が番の日より後（同じ日は時刻が分からないので数えない＝turn-outcomes の dayAfterWithin と同じ） */
const dayAfter = (atMs: number, day: string | null | undefined): boolean => {
  const d0 = jstDayStartMs(day);
  return Number.isFinite(d0) && Number.isFinite(atMs) && d0 > jstDayStartMs(jstDayOf(atMs));
};
/** 番の後の最初の節目（時刻つき）の種類（内覧・申込・成約）。時間が読めない時は null */
const nextKindOf = (t: Pick<FollowupTurn, "next">): string | null => (t.next && num(t.next.h) !== null ? t.next.kind : null);

/** 黙った段（お客様の最後の通からの時間）。読めない・負の時は null（数えて外す） */
export function followupStepOf(quietH: unknown): string | null {
  const h = num(quietH);
  if (h === null || h < 0) return null;
  for (const [name, maxH] of FOLLOWUP_STEPS) if (h < maxH) return name;
  return null;
}
/** 結末（表の outcomeOf と同じ順: 成約 > 申込 > 内覧 > 失注 > 止まり > まだ）。snapshotMs＝記録を作った時刻 */
export function followupStageOf(t: FollowupTurn, ms: Milestones | null | undefined, snapshotMs: number): FollowupStage {
  const atMs = Date.parse(t.at);
  const m = ms ?? {};
  const nk = nextKindOf(t);
  const after = (kind: string, day: string | null | undefined) => nk === kind || dayAfter(atMs, day);
  if (after("成約", m.won)) return "won";
  if (after("申込", m.applied)) return "applied";
  if (after("内覧", m.viewing)) return "viewed";
  if (dayAfter(atMs, m.lost)) return "lost";
  const h = num(t.nextCustH);
  return (h === null || h * H > STALL_MS) && Number.isFinite(atMs) && snapshotMs - atMs >= STALL_MS ? "stalled" : "open";
}
/** 申込の時刻（laterStationsOf の appliedAtMs）: next が申込ならその時刻・ほかは節目の申込の日（番の日より後）の終わり・無ければ null */
export function followupAppliedAtOf(t: FollowupTurn, ms: Milestones | null | undefined): number | null {
  const atMs = Date.parse(t.at);
  if (!Number.isFinite(atMs)) return null;
  if (nextKindOf(t) === "申込") return atMs + (t.next!.h * H);
  return dayAfter(atMs, ms?.applied) ? jstDayStartMs(ms?.applied) + D - 1 : null;
}
/** 一手の後のお客様の返事（窓 FOLLOWUP_REPLY_H）: 返した／返さない／（窓が開いている） */
export function followupReplyOf(t: Pick<FollowupTurn, "at" | "nextCustH">, snapshotMs: number): string {
  const h = num(t.nextCustH);
  if (h !== null && h >= 0 && h <= FOLLOWUP_REPLY_H) return FOLLOWUP_REPLY_YES;
  const atMs = Date.parse(t.at);
  return Number.isFinite(atMs) && Number.isFinite(snapshotMs) && snapshotMs - atMs >= FOLLOWUP_REPLY_H * H ? FOLLOWUP_REPLY_NO : MAP_TREE_REPLY_OPEN;
}
/** convs.jsonl の行 → 会話（頭8字）ごとの節目 */
export function followupMilestonesOf(convs: ReadonlyArray<{ conv?: unknown; milestones?: Milestones | null }>): Map<string, Milestones> {
  const out = new Map<string, Milestones>();
  for (const c of convs) if (typeof c.conv === "string" && c.conv && c.milestones && typeof c.milestones === "object") out.set(c.conv, c.milestones);
  return out;
}

/** 追客の番 → 枝の行（純関数）と数。sameConv（同じ会話の全部の番・申込以降の番も）で次の駅を読む */
export function followupRowsOf(turns: readonly FollowupTurn[], o: { milestones: ReadonlyMap<string, Milestones>; snapshotMs: number; nodes?: Nodes }): { rows: FollowupRow[]; fill: FollowupFill } {
  const nodes = o.nodes ?? ROUTE_NODES;
  const fill: FollowupFill = { turns: turns.length, followup: 0, outScope: 0, writerNotSure: 0, badAt: 0, noStation: 0, unknownStation: 0, noQuiet: 0, placed: 0, noAct: 0, actNoise: 0, noMilestones: 0, both: 0 };
  const byConv = new Map<string, FollowupTurn[]>();
  for (const t of turns) { const xs = byConv.get(t.conv) ?? []; xs.push(t); byConv.set(t.conv, xs); }
  const rows: FollowupRow[] = [];
  for (const t of turns) {
    if (t.joined !== FOLLOWUP_JOINED) continue;
    fill.followup++;
    if (t.scope !== "in") { fill.outScope++; continue; }
    if (!t.writerSrc || !SURE_WRITER_SOURCES.has(t.writerSrc)) { fill.writerNotSure++; continue; }
    const atMs = Date.parse(t.at);
    if (!Number.isFinite(atMs)) { fill.badAt++; continue; }
    if (!t.station) { fill.noStation++; continue; }
    if (!isMapNodeIn(nodes, t.station)) { fill.unknownStation++; continue; }
    const step = followupStepOf(t.quietH);
    if (!step) { fill.noQuiet++; continue; }
    fill.placed++;
    const ms = o.milestones.get(t.conv);
    if (!ms) fill.noMilestones++;
    // 2026-12-28 W1 #2012 ①（map-tree@2・W1「同じ札にそろえる時は、act を mapTreeActOf(act, actKind) に通してください」）: 4段目の札は本線の木と同じ
    //   mapTreeActOf で、返信＋AIX（同じ番に手の文か直した下書きと押した AIX＝turn-backdata.actKindOf の both で一手が aix:<種類>）を both:<種類> に分ける。
    //   本線の木は表の act_kind（同じ actKindOf を写しの番で読んだ物）・追客の番は表に無いので記録の番の moves で同じ actKindOf を読む＝線は1つ。
    //   鍵・節の一手・ゴールへの一手・段ごとの一手が同じ札（12/28 の記録で置いた 141番のうち 107番が返信＋AIX）
    const act = mapTreeActOf(t.act ? String(t.act) : null, actKindOf(t));
    const actOwn = !!act && !labelNoiseOf(t).some((x) => MAP_TREE_ACT_NOISE.includes(x));
    if (!act) fill.noAct++;
    else if (!actOwn) fill.actNoise++;
    if (mapTreeMoveOf(act) === "both") fill.both++;
    rows.push({
      conv: t.conv, atMs, station: t.station, step, act, actOwn,
      later: laterStationsOf(t, byConv.get(t.conv) ?? [], { appliedAtMs: followupAppliedAtOf(t, ms) }).map((x) => x.n),
      stage: followupStageOf(t, ms, o.snapshotMs), ap30: turnOutcomeOf(t, ms, o.snapshotMs).apply30, reply: followupReplyOf(t, o.snapshotMs),
    });
  }
  return { rows, fill };
}

type Acc = MapTreeNode & { convSet: Set<string>; goal: MapDist; nextConv: Map<string, Set<string>> };

/** 追客の枝を組む（純関数）。snapshotMs＝記録を作った時刻（読めない時は投げる＝窓の閉じた番が分からない）・mapFp＝地図の駅の指紋（書き手が今の地図から入れる） */
export function buildFollowupBranch(turns: readonly FollowupTurn[], o: { milestones: ReadonlyMap<string, Milestones>; snapshotMs: number; mapVersion?: string | null; mapFp?: string | null; nodes?: Nodes; thinN?: number; thinConvs?: number }): FollowupBuild {
  if (!Number.isFinite(o.snapshotMs)) throw new Error("追客の枝: 記録を作った時刻（summary.json の at）が読めない＝窓の閉じた番が分からない");
  const thinN = o.thinN ?? MAP_TREE_THIN_N, thinConvs = o.thinConvs ?? MAP_TREE_THIN_CONVS;
  const nodesIn = o.nodes ?? ROUTE_NODES;
  const { rows, fill } = followupRowsOf(turns, { milestones: o.milestones, snapshotMs: o.snapshotMs, nodes: nodesIn });
  const acc = new Map<string, Acc>();
  for (const r of rows) {
    const keys = mapTreeKeysOf({ station: r.station, scene: MAP_TREE_FOLLOWUP_SCENE, ck: r.step, act: r.act, actOwn: r.actOwn }, nodesIn);
    if (!keys) continue;
    const next = mapTreeNextOf(r);
    const reached = MAP_REACHED.includes(r.stage), finished = MAP_FINISHED.includes(r.stage);
    const adv = mapTreeAdvancedOf(keys[0], next);
    // 1段目（駅の根）は本線の木の物＝作らない。2段目の親は本線の根の鍵（駅）
    for (let i = 1; i < 4; i++) {
      const k = keys[i];
      if (!k) continue;
      const depth = (i + 1) as 2 | 3 | 4;
      let a = acc.get(k);
      if (!a) {
        a = {
          key: k, origin: "takeuchi", depth, station: keys[0], scene: MAP_TREE_FOLLOWUP_SCENE, ck: depth >= 3 ? r.step : null, act: depth === 4 ? r.act : null,
          parent: keys[i - 1], n: 0, convs: 0, advanced: 0, reached: 0, finished: 0, ap30: 0, ap30N: 0, next: {}, nextReply: {}, goalAct: null, readKey: k,
          convSet: new Set<string>(), goal: new Map<string, number>(), nextConv: new Map<string, Set<string>>(),
        };
        acc.set(k, a);
      }
      a.n++; a.convSet.add(r.conv);
      if (adv) a.advanced++;
      if (reached) a.reached++;
      if (finished) a.finished++;
      if (r.ap30 !== null) { a.ap30N++; if (r.ap30) a.ap30++; }
      const nx = a.next[next] ?? (a.next[next] = [0, 0, 0]);
      nx[0]++; if (reached) nx[1]++;
      const nc = a.nextConv.get(next) ?? new Set<string>(); nc.add(r.conv); a.nextConv.set(next, nc);
      a.nextReply[r.reply] = (a.nextReply[r.reply] ?? 0) + 1;
      if (depth < 4 && reached && r.act && r.actOwn) a.goal.set(r.act, (a.goal.get(r.act) ?? 0) + 1);
    }
  }
  for (const a of acc.values()) {
    a.convs = a.convSet.size;
    for (const [k, s] of a.nextConv) { const x = a.next[k]; if (x) x[2] = s.size; }
    a.goalAct = a.depth < 4 ? mapDistTop(a.goal).top : null;
  }
  // 読む節: 番も会話も足りる一番細かい上の段（枝の中だけ・2段目の 駅:（黙った時） も足りなければ 2段目のまま）
  for (const a of acc.values()) {
    let cur: Acc = a;
    while (cur.depth > 2 && !mapTreeThick(cur.n, cur.convs, thinN, thinConvs)) {
      const up = cur.parent ? acc.get(cur.parent) : undefined;
      if (!up) break;
      cur = up;
    }
    a.readKey = cur.key;
  }
  const nodes: MapTreeNode[] = [...acc.values()]
    .map(({ convSet: _c, goal: _g, nextConv: _n, ...x }) => x)
    .sort((p, q) => p.depth - q.depth || q.n - p.n || cmp(p.key, q.key));
  const depth: MapTreeDepthFill[] = ([2, 3, 4] as const).map((d) => {
    const xs = nodes.filter((x) => x.depth === d);
    const thick = xs.filter((x) => mapTreeThick(x.n, x.convs, thinN, thinConvs));
    return {
      depth: d, nodes: xs.length, thick: thick.length, turns: xs.reduce((s, x) => s + x.n, 0), thickTurns: thick.reduce((s, x) => s + x.n, 0),
      backoff: xs.filter((x) => x.readKey !== x.key).length, thinByConvs: xs.filter((x) => x.n >= thinN && x.convs < thinConvs).length,
    };
  });
  const ats = rows.map((r) => r.atMs);
  return {
    v: MAP_TREE_V, mapFp: o.mapFp ?? null, thinN, thinConvs, mapVersion: o.mapVersion ?? null,
    record: { from: ats.length ? jstDayOf(Math.min(...ats)) : null, to: ats.length ? jstDayOf(Math.max(...ats)) : null, turns: rows.length, convs: new Set(rows.map((r) => r.conv)).size, snapshot: new Date(o.snapshotMs).toISOString() },
    fill, depth, steps: followupStepsOf(rows), nodes,
  };
}

/** 黙った段ごとのまとめ（駅をまたいで・段の並びは FOLLOWUP_STEPS の順・番の無い段も 0 で出す） */
export function followupStepsOf(rows: readonly FollowupRow[]): FollowupStepSum[] {
  return FOLLOWUP_STEPS.map(([step]) => {
    const xs = rows.filter((r) => r.step === step);
    const next = new Map<string, number>();
    const acts = new Map<string, { act: string; n: number; replied: number; closed: number }>();
    for (const r of xs) {
      const nx = mapTreeNextOf(r);
      next.set(nx, (next.get(nx) ?? 0) + 1);
      if (r.act && r.actOwn) {
        const a = acts.get(r.act) ?? { act: r.act, n: 0, replied: 0, closed: 0 };
        a.n++;
        if (r.reply !== MAP_TREE_REPLY_OPEN) a.closed++;
        if (r.reply === FOLLOWUP_REPLY_YES) a.replied++;
        acts.set(r.act, a);
      }
    }
    return {
      step, n: xs.length, convs: new Set(xs.map((r) => r.conv)).size,
      replied: xs.filter((r) => r.reply === FOLLOWUP_REPLY_YES).length, noReply: xs.filter((r) => r.reply === FOLLOWUP_REPLY_NO).length, open: xs.filter((r) => r.reply === MAP_TREE_REPLY_OPEN).length,
      reached: xs.filter((r) => MAP_REACHED.includes(r.stage)).length, ap30: xs.filter((r) => r.ap30 === true).length, ap30N: xs.filter((r) => r.ap30 !== null).length,
      next: [...next].sort((a, b) => b[1] - a[1] || cmp(a[0], b[0])).slice(0, 3),
      acts: [...acts.values()].sort((a, b) => b.n - a.n || cmp(a.act, b.act)).slice(0, 3),
    };
  });
}

/** 本線の木（W1 の tree.json）の駅の根の鍵（1段目・竹内さん本人）。読めない時は null */
export function followupRootsOf(treeJson: string | null | undefined): Set<string> | null {
  if (!treeJson) return null;
  try {
    const d = JSON.parse(treeJson) as { nodes?: unknown };
    if (!Array.isArray(d.nodes)) return null;
    return new Set((d.nodes as Array<{ key?: unknown; depth?: unknown; origin?: unknown }>).filter((x) => x && x.depth === 1 && x.origin === "takeuchi" && typeof x.key === "string").map((x) => String(x.key)));
  } catch { return null; }
}
/** ぶら下がる所の無い節（2段目の親＝駅の根が本線の木に無い）。根が分からない時は null */
export function followupOrphansOf(nodes: readonly MapTreeNode[], roots: ReadonlySet<string> | null): number | null {
  return roots ? nodes.filter((x) => x.depth === 2 && (x.parent === null || !roots.has(x.parent))).length : null;
}

/** 晩の json（頭は tree.json と同じ v・built_at・mapFp・thinN・thinConvs、その後に nodes＝MapTreeNode の配列・W1 の mapTreeFollowupOf が読む形）。本文も会話 id も入らない */
export function followupJsonOf(b: FollowupBuild, builtAt: string, src: Record<string, unknown>): string {
  return JSON.stringify({
    v: b.v, built_at: builtAt, mapFp: b.mapFp, thinN: b.thinN, thinConvs: b.thinConvs, nodes: b.nodes,
    mapVersion: b.mapVersion, record: b.record, fill: b.fill, depth: b.depth, steps: b.steps, src,
  });
}
/** quality_daily の1行（value＝厚い節の割合・n＝枝に入った番・detail＝数と厚い節だけ）。表 map_tree_nodes へは W1 の書き手が json から入れる */
export function followupQualityRow(b: FollowupBuild, day: string, builtAt: string): { day: string; metric: string; scope: string; value: number | null; n: number; source: string; detail: Record<string, unknown> } {
  const all = b.depth.reduce((s, x) => s + x.nodes, 0), thick = b.depth.reduce((s, x) => s + x.thick, 0);
  return {
    day, metric: FOLLOWUP_METRIC, scope: "all", value: pct(thick, all), n: b.fill.placed, source: "map-followup-build",
    detail: {
      v: b.v, built_at: builtAt, mapFp: b.mapFp, thinN: b.thinN, thinConvs: b.thinConvs, mapVersion: b.mapVersion, record: b.record, fill: b.fill, depth: b.depth, steps: b.steps,
      nodes: b.nodes.filter((x) => mapTreeThick(x.n, x.convs, b.thinN, b.thinConvs)),
    },
  };
}

/** 朝の1枚の行（数だけ・本文も会話 id も出さない） */
export function followupLinesOf(b: FollowupBuild, o: { orphans?: number | null } = {}): string[] {
  const f = b.fill;
  const LV: Record<number, string> = { 2: `駅:${MAP_TREE_FOLLOWUP_SCENE}`, 3: "黙った段", 4: "一手" };
  const d = b.depth.map((x) => `${LV[x.depth]} ${x.nodes}節（厚い ${x.thick}・番の ${pct(x.thickTurns, x.turns) ?? "—"}%・上の段へ戻す ${x.backoff}・会話が足りない ${x.thinByConvs}）`).join("・");
  const endJa = (s: string) => MAP_TREE_END_JA[s] ?? s;
  const st = b.steps.map((s) => `${s.step} ${s.n}番 返した ${pct(s.replied, s.replied + s.noReply) ?? "—"}%（窓が開いている ${s.open}）・申込まで ${pct(s.reached, s.n) ?? "—"}%・次は ${s.next.map(([k, n]) => `${endJa(k)} ${n}`).join("・") || "—"}`).join(" ／ ");
  const acts = b.steps.filter((s) => s.acts.length).map((s) => `${s.step} ${s.acts.map((a) => `${a.act} ${a.n}番 返した ${pct(a.replied, a.closed) ?? "—"}%`).join("・")}`).join(" ／ ");
  return [
    `### 地図の追客の枝（#2002 (a)・${b.v}・記録 ${b.record.from ?? "—"}〜${b.record.to ?? "—"}・薄い＝${b.thinN}番未満か${b.thinConvs}会話未満・黙った段＝お客様の最後の通から）`,
    `- 追客の番 ${f.followup}（記録の番 ${f.turns} のうち）・当てはまらない ${f.outScope}・書き手が確かでない ${f.writerNotSure}・時刻が読めない ${f.badAt}・駅なし ${f.noStation}・地図に無い駅 ${f.unknownStation}・黙った長さなし ${f.noQuiet}・枝に入った番 ${f.placed}（${pct(f.placed, f.followup) ?? "—"}%・${b.record.convs}会話）`,
    `- 枝に入った番の穴: 一手なし ${f.noAct}・本人と確かめていない一手 ${f.actNoise}（4段目に入れない）・節目の分からない会話の番 ${f.noMilestones}／返信＋AIX の札（both:<種類>） ${f.both}`,
    `- 節の埋まり: ${d}${o.orphans === undefined ? "" : `・本線の木に駅の根が無い 駅:${MAP_TREE_FOLLOWUP_SCENE} ${o.orphans ?? "—（tree.json なし）"}`}`,
    `- 黙った段ごと（返した＝${FOLLOWUP_REPLY_H}時間内・窓の閉じた番のうち）: ${st || "—"}`,
    `- 段ごとの一手（本人と確かめた一手の多い順）: ${acts || "—"}`,
  ];
}
