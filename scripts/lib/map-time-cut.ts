// scripts/lib/map-time-cut.ts — 地図の物差しの時刻そろえ（台帳 #2098・純関数・LLM 0・DB 0・本文なし・会話 id は出さない）
//
// 2026-12-31 作業員W1（台帳 #2098・統括役 12/31 10:02 の見回り「9か所のコードを新しい条件（数える番より前に作られた行だけ・札も数える番より前に
//   分かった物だけ・夜の表の作り直しの遅れ）にそろえる」・KB b1092e9e の決め: 3つを満たす数を正とし、古い数えは参考として並べる）。
//   理解の書面（CLAUDE.md 8）:
//   ① 形: 順に行う手（数える番ごとに「その番の時に本番が読めた表」を作る → その表だけで当てる → 当たりを数える）。分かれ道は1つ
//      （行と札が、その番の時に分かっていたか）。古い数え（会話を1つずつ外す＝1つ抜き）は同じ番を別の表で当てる参考の道（合流しない）。
//   ② 前提: 入口＝竹内さん本人の番の表（conductor_turn_vectors）の行と、全部の記録の番。数える番の時刻 T に本番が読んでいた木は、
//      T より前の一番新しい夜の作り直し（晩の鎖の map-tree-build・DB の quality_daily route:map_tree の built_at は JST 22:24〜22:26）の物で、
//      その作り直しが読む表は同じ日の JST 01:50 の埋め（Vercel の cron が conductor_turn_vectors を埋める）までの物＝切りの時刻 cut(T)。
//      使うのは cut より前に作られた行（turn_at < cut）だけで、その行の札も cut までに分かった物だけ:
//        次の駅＝行の時刻＋direction_detail.later の d 日（d は 0.1日に丸めてある＝丸めの分 0.05日を足して遅い側に寄せる）／
//        結末＝outcome.days（won・applied・内覧＝viewing_held なら viewed・無ければ viewing_set・lost）と止まり（7日・最後の結末が stalled か、次の通が7日より後）／
//        申込30日＝true は申込の日（days.applied が30日の内）か窓の30日・false は窓の30日／一手の後の返事＝next_at（silent は48時間）。
//      例外: 最初の晩（表が空）＝道も当てはまりも作れない番として数える／d の無い札・分かった時刻の読めない札＝使わない（甘くしない側）／
//        同じ会話の前の番も cut より前なら使う（本番の木にも入っている）／数える番の答え（実際の次の駅）は今分かっている物（答え合わせの正解・木には入れない）。
//      本番の表の札は毎晩埋め直してはいない（backdata_at は 12/28 02時・04時、12/30 06時のまとめ埋め）＝ここの cut は本番が知り得た上限（これより甘くはならない）。
//   ③ 入れ物: 木の行（MapTreeRow）に札の分かった時刻（known）を足した（入れ物が無いと②を表せない＝入れ物を先に直す）。
//      全部の記録の番から作る数（駅の想定 #1964）は番の時刻と節目から同じ時刻を出す（outcomeKnownAtOf）。
//   ④ 言い直し: 本番のブレインがその番の時に持っていた表だけで当て、後から分かった答えを混ぜない。古い数えは参考として並べる。
//   試験: scripts/lib/__tests__/map-time-cut.test.ts（後の時刻の札が入ったら落ちる形）
import { NEXT_REPLY_WINDOW_MS, STALL_MS } from "./turn-backdata";

/** 版（数えの形の印・quality_daily の detail に入れる） */
export const MAP_TIME_CUT_V = "time-cut@1";
const H = 3_600_000;
const D = 86_400_000;
const JST = 9 * H;
/** d（0.1日に丸めた日数）の丸めの分＝遅い側に寄せる（札を早く分かった事にしない） */
export const MAP_TIME_D_PAD_DAYS = 0.05;
/** 夜の作り直しの遅れ（JST の時・分）。build＝晩の鎖の map-tree-build（DB の route:map_tree の built_at 22:24〜22:26）・data＝表の埋め（Vercel の cron 01:50） */
export type MapTimeLag = { build: readonly [number, number]; data: readonly [number, number] } | null;
export const MAP_TIME_LAG: Exclude<MapTimeLag, null> = { build: [22, 25], data: [1, 50] };

/**
 * 数える番の時刻 → 本番がその番の時に読んでいた表の切りの時刻（ms）。番より前の一番新しい作り直し（JST 22:25）の日の JST 01:50。
 * lag が null の時は番の時刻そのもの（遅れなし・試験と比べの道）
 */
export function mapTimeCutOf(atMs: number, lag: MapTimeLag = MAP_TIME_LAG): number {
  if (!Number.isFinite(atMs)) return Number.NaN;
  if (lag === null) return atMs;
  const j = atMs + JST;
  const day0 = Math.floor(j / D) * D;
  const buildMs = (lag.build[0] * 60 + lag.build[1]) * 60_000;
  const buildDay = j - day0 >= buildMs ? day0 : day0 - D;
  return buildDay + (lag.data[0] * 60 + lag.data[1]) * 60_000 - JST;
}
/** 遅れの読み（行の字・quality_daily の detail） */
export const mapTimeLagLabelOf = (lag: MapTimeLag = MAP_TIME_LAG): string =>
  lag === null ? "遅れなし" : `作り直し ${String(lag.build[0]).padStart(2, "0")}:${String(lag.build[1]).padStart(2, "0")}・表 ${String(lag.data[0]).padStart(2, "0")}:${String(lag.data[1]).padStart(2, "0")}（JST）`;

/** 結末の節目（強い順＝表の outcome_stage の決め won > applied > viewed > viewing_set > lost > stalled > open と同じ） */
export const MAP_TIME_STAGE_ORDER = ["won", "applied", "viewed", "viewing_set", "lost", "stalled"] as const;
export type MapTimeStage = (typeof MAP_TIME_STAGE_ORDER)[number];

/** 木の行の札が分かった時刻（ms・null＝分からない＝時刻をそろえた数えでは使わない） */
export type MapTreeKnown = {
  /** later[i] が分かった時刻（木の行の later と同じ並び） */
  laterAt: ReadonlyArray<number | null>;
  /** 結末の節目が分かった時刻（無い節目は入れない） */
  stageAt: Readonly<Partial<Record<MapTimeStage, number>>>;
  /** 申込30日の札が分かった時刻 */
  ap30At: number | null;
  /** 一手の後のお客様の返事の種類が分かった時刻 */
  nckAt: number | null;
};

const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const dAt = (base: number, d: unknown): number | null => (num(d) && d >= 0 && Number.isFinite(base) ? base + (d + MAP_TIME_D_PAD_DAYS) * D : null);
/**
 * 後の駅（direction_detail.later[i]・turn-backplan.laterStationsOf の1つ）が分かった時刻（ms・純関数）＝番の時刻＋（d＋丸めの分）日。
 * d が読めない・負・番の時刻が無い時は null（時刻をそろえた数えでは表に入れない＝甘くしない側）。
 * 2027-01-01 作業員W2（#2098 ⑧・map-check の次の駅の当たり）: mapTreeKnownOf の laterAt と同じ式を1つの口にした（式を2つに書かない）
 */
export const mapTimeLaterAtOf = (atMs: number, d: unknown): number | null => dAt(atMs, d);

/** 表の行の outcome（使う欄だけ） */
export type MapTimeOutcome = {
  at?: string | null; viewing_held?: boolean | null;
  days?: { viewing?: number | null; applied?: number | null; won?: number | null; lost?: number | null } | null;
} | null | undefined;

/**
 * 表の行 → 札が分かった時刻（純関数・scripts/map-tree-build.mapTreeRowsOf が木の行に付ける）。
 * laterD＝木の行の later と同じ並びの d（日）・nextAtMs＝表の next_at（お客様の次の通の時刻）
 */
export function mapTreeKnownOf(i: {
  atMs: number; laterD: ReadonlyArray<number | null | undefined>; stage: string | null; ap30: boolean | null; nck: string | null;
  nextAtMs: number | null; outcome: MapTimeOutcome;
}): MapTreeKnown {
  const atMs = i.atMs;
  const o = i.outcome ?? null;
  const base0 = Date.parse(String(o?.at ?? ""));
  const base = Number.isFinite(base0) ? base0 : atMs;
  const days = o?.days ?? null;
  const stageAt: Partial<Record<MapTimeStage, number>> = {};
  const put = (s: MapTimeStage, v: number | null) => { if (v !== null) stageAt[s] = v; };
  put("won", dAt(base, days?.won));
  put("applied", dAt(base, days?.applied));
  put(o?.viewing_held ? "viewed" : "viewing_set", dAt(base, days?.viewing));
  put("lost", dAt(base, days?.lost));
  // 止まり＝7日の内にお客様の通が無い（最後の結末が止まりか、次の通が7日より後と表に出ている時だけ・next_at が無いだけでは決めない＝埋めた時が7日より前かもしれない）
  const nx = num(i.nextAtMs) ? i.nextAtMs : null;
  if (Number.isFinite(atMs) && (i.stage === "stalled" || (nx !== null && nx - atMs > STALL_MS))) put("stalled", atMs + STALL_MS + MAP_TIME_D_PAD_DAYS * D);
  const ap = days?.applied;
  const ap30At = i.ap30 === null || !Number.isFinite(atMs) ? null
    : i.ap30 && num(ap) && ap >= 0 && ap <= 30 + MAP_TIME_D_PAD_DAYS ? base + (ap + MAP_TIME_D_PAD_DAYS) * D
      : atMs + (30 + MAP_TIME_D_PAD_DAYS) * D;
  const nckAt = i.nck === null || !Number.isFinite(atMs) ? null
    : i.nck !== "silent" && nx !== null && nx >= atMs ? nx
      : atMs + NEXT_REPLY_WINDOW_MS + MAP_TIME_D_PAD_DAYS * D;
  return { laterAt: i.laterD.map((d) => dAt(atMs, d)), stageAt, ap30At, nckAt };
}

/** 時刻をそろえる木の行の形（scripts/lib/map-tree.MapTreeRow の要る欄・輪を作らないため型は形で受ける） */
export type MapTimeRow = { atMs: number; later: readonly string[]; stage: string | null; ap30: boolean | null; nck: string | null; known?: MapTreeKnown | null };

/**
 * 切りの時刻の行（純関数）: cut より前に作られていない行は null。札は cut までに分かった物だけ（later は頭から分かった物まで・結末は分かった一番強い節目・
 * 申込30日と返事は分かっていなければ null）。known の無い行は札を1つも使わない（分かった時刻が分からない＝甘くしない側）
 */
export function mapTreeRowAtOf<R extends MapTimeRow>(r: R, cutMs: number): R | null {
  if (!(Number.isFinite(r.atMs) && Number.isFinite(cutMs) && r.atMs < cutMs)) return null;
  const k = r.known ?? null;
  const open = r.stage === null ? null : "open";
  if (!k) return { ...r, later: [], stage: open, ap30: null, nck: null };
  const later: string[] = [];
  for (let i = 0; i < r.later.length; i++) {
    const at = k.laterAt[i];
    if (!num(at) || at > cutMs) break;
    later.push(r.later[i]);
  }
  let stage: string | null = open;
  for (const s of MAP_TIME_STAGE_ORDER) { const at = k.stageAt[s]; if (num(at) && at <= cutMs) { stage = s; break; } }
  return {
    ...r, later, stage,
    ap30: num(k.ap30At) && k.ap30At <= cutMs ? r.ap30 : null,
    nck: num(k.nckAt) && k.nckAt <= cutMs ? r.nck : null,
  };
}

/** 数える番を切りの時刻ごとに束ねる（切りの早い順・同じ切りの中は元の並び）＝同じ切りの番は同じ表で当てる（木を作る回は晩の数だけ） */
export function mapTimeGroupsOf<T>(items: readonly T[], atOf: (x: T) => number, lag: MapTimeLag = MAP_TIME_LAG): Array<{ cut: number; items: T[] }> {
  const m = new Map<number, T[]>();
  for (const x of items) {
    const c = mapTimeCutOf(atOf(x), lag);
    if (!Number.isFinite(c)) continue;
    const a = m.get(c); if (a) a.push(x); else m.set(c, [x]);
  }
  return [...m.keys()].sort((a, b) => a - b).map((cut) => ({ cut, items: m.get(cut)! }));
}

/**
 * 時刻をそろえた Brier（純関数・looBrierOf の時刻をそろえた形）: 番ごとに、切りの時刻までに札が分かった番（分かった時刻 ≦ cut かつ 行の時刻 < cut）だけで
 * keys の細かい段から割合を読む（thinN 番以上・thinConvs 会話以上の一番細かい段・最後に全部 "*"）。同じ会話の前の番も使う（本番の表と同じ）。
 * 読めない番（表が空・どの段も薄い）は数えずに noPred に数える。y が null の番は数えない
 */
export function timeBrierOf<T>(samples: readonly T[], f: {
  y: (s: T) => boolean | null; conv: (s: T) => string; keys: (s: T) => ReadonlyArray<string | null>;
  at: (s: T) => number; knownAt: (s: T) => number | null;
}, o: { thinN?: number; thinConvs?: number; lag?: MapTimeLag } = {}): { n: number; convs: number; brier: number | null; noPred: number } {
  const thinN = o.thinN ?? 5, thinConvs = o.thinConvs ?? 0, lag = o.lag === undefined ? MAP_TIME_LAG : o.lag;
  const rs = samples.filter((s) => f.y(s) !== null && Number.isFinite(f.at(s)));
  const events = rs.map((s) => { const k = f.knownAt(s); return { s, at: num(k) ? Math.max(k, f.at(s) + 1) : Number.NaN }; })
    .filter((e) => Number.isFinite(e.at)).sort((a, b) => a.at - b.at);
  type Cell = { n: number; p: number; cs: Set<string> };
  const cells = new Map<string, Cell>();
  const add = (s: T) => {
    const y = !!f.y(s), c = f.conv(s);
    for (const k of [...f.keys(s), "*"]) {
      if (!k) continue;
      const x = cells.get(k) ?? { n: 0, p: 0, cs: new Set<string>() };
      x.n++; if (y) x.p++; x.cs.add(c); cells.set(k, x);
    }
  };
  let ei = 0, sum = 0, n = 0, noPred = 0;
  for (const g of mapTimeGroupsOf(rs, f.at, lag)) {
    while (ei < events.length && events[ei].at <= g.cut) add(events[ei++].s);
    for (const s of g.items) {
      let p: number | null = null;
      for (const k of [...f.keys(s), "*"]) {
        if (!k) continue;
        const c = cells.get(k);
        if (c && c.n >= thinN && c.cs.size >= thinConvs) { p = c.p / c.n; break; }
      }
      if (p === null) { noPred++; continue; }
      sum += (p - (f.y(s) ? 1 : 0)) ** 2; n++;
    }
  }
  return { n, convs: new Set(rs.map(f.conv)).size, brier: n ? Math.round((sum / n) * 10000) / 10000 : null, noPred };
}

/**
 * 全部の記録の番の申込30日・内覧14日の札が分かった時刻（純関数・turn-outcomes.turnOutcomeOf と同じ材料）:
 *   true＝次の出来事（next の 申込／内覧）の時刻か節目の日（JST の日の終わり＝日しか分からない）の早い方・どちらも読めなければ窓の終わり。
 *   false＝窓の終わり（番の時刻＋窓）。null の札は null
 */
export function outcomeKnownAtOf(i: { atMs: number; y: boolean | null; windowDays: number; nextKind?: string | null; nextH?: number | null; kind: string; milestoneDay?: string | null }): number | null {
  if (i.y === null || !Number.isFinite(i.atMs)) return null;
  const close = i.atMs + i.windowDays * D;
  if (!i.y) return close;
  const c: number[] = [];
  if (i.nextKind === i.kind && num(i.nextH) && i.nextH >= 0 && i.nextH <= i.windowDays * 24) c.push(i.atMs + i.nextH * H);
  const day = i.milestoneDay && /^\d{4}-\d{2}-\d{2}$/.test(i.milestoneDay) ? Date.parse(`${i.milestoneDay}T00:00:00+09:00`) + D : Number.NaN;
  if (Number.isFinite(day) && day > i.atMs && day <= close + D) c.push(day);
  return c.length ? Math.min(...c) : close;
}
