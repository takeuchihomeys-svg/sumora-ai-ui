// scripts/lib/map-same.ts — 毎朝の地図の数（backdata:map:*）に「表が前の朝と同じ（動いていない）」の印を付け、② の減りの読みでは印のある朝を数えない
//   （台帳 #2116・#1966 の子・純関数・LLM 0・DB 0・import は名前だけ＝map-red は型だけの import）
//
// 2026-12-30 作業員W2（W2 の地図の案・統括役 12/30 12時台「良い案です。#2006 の決まりどおり、今日のうちに柱4 の子の行に」・同 13時台「#2116 は #1918 の sha の後です」・KB 9e0ef8e5）:
//   見つけた訳: 12/30 06:32 の行で駅なし 7.3%（1,288番）と細かい状態なし 27.9%（1,194番）が 12/29 と1字も同じだった。表の行も 1,578 のまま・表の最後の番から 1.9→2.9日
//     ＝表に番が足されていない（#1961 の入れ直しは 06:49＝数えの後）。値が変わった thin・next2 は数え方の版（map-check@1→@2）の違いで、表は動いていない。
//     「減らない」を読む前に表が動いたかを見る（見張りの 0 を信じる前に動いているか確かめる・KB 9e0ef8e5・12/23 と同じ考え）。
//   理解の書面 ① 形: 順に行う手（朝の数え → 前の朝の同じ表と比べる → 印を行の detail に足す → 書く）。印は朝ごとに1つ（表は1つ）で、地図の行（12行）に同じ印を写す。
//      ② の減りの読みは分かれ道（印のある朝＝表が前の朝と同じ＝数えない／印の無い朝・比べられない朝＝数える）。どちらの道も「減ったか」の1つの読みに合流する。
//   ② 前提: 入口は書く前の今の行（q）と quality_daily の前の7日の backdata:*（day・metric・value・n と detail の version・table.fp だけ＝軽い読み）。
//      前の朝＝今日より前で地図の行がある一番新しい日（同じ日の書き直しは自分と比べない）。
//      比べ方: 両方の朝に指紋がある＝指紋が同じか（地図が読む列が1字も同じ・map-check.mapTableFpOf）。どちらかに指紋が無い（この版より前の行）＝表の行の数（backdata:rows）と
//      駅なし・細かい状態なしの番の数（n）と値が全部同じか（台帳 #2116 の字の「表の番の数（n）と値が同じか」）。
//      なぜ指紋か: 番の数が同じでも入れ直し（#1961）で中身が変わる朝がある（12/30 06:49 は 389行・値が変わった行 116）。数だけで「同じ」にすると、入れ直しの後の朝を
//      ② の3朝から外し、入れ直しが減らさなかった事を隠す（仕組みが外れを見えなくする）。
//      例外: 前の朝が無い（初めの朝）・指紋の無い朝で比べる行が足りない＝ null（印を付けない＝② では数える）。表が空の日は地図の行が無い＝印も無い。
//   ③ 入れ物: 行の detail（jsonb）に same_as_prev（true・false・null）・prev（前の朝のその行の day・n・value・version と比べ方 by）・same_why（訳の字）、
//      駅なしと細かい状態なしの行に read2（② の減りの読み）。列は足さない。流れの点検は一番新しい日の行の detail を今も読む（map-red.mapSameNoteOf が朝の1行に出す）。
//   ④ 言い直し（私の要約）: 「地図の数が前の朝と同じ時、表が動いていない（同じ写しを数えた）のか、動いたのに数が変わらないのかを分けて印にし、
//      表が動いていない朝は ② の減りの3朝に数えない」。
import { MAP_METRIC, MAP_METRIC_PREFIX } from "./map-red";

/** ② の減りを読む朝の数（印のある朝＝表が前の朝と同じ朝を除く） */
export const MAP_SAME_NEED = 3;
/** 表の行の数の行（backdata-check.backdataQualityRows の backdata:rows＝value も n も表の本線の行の数） */
export const MAP_SAME_ROWS_METRIC = "backdata:rows";
/** 指紋の無い朝の比べ（番の数と値）と ② の減りの読みに使う地図の行 */
export const MAP_SAME_COUNT_METRICS: readonly string[] = [MAP_METRIC.noNode, MAP_METRIC.noSub];
const LABEL: Readonly<Record<string, string>> = { [MAP_METRIC.noNode]: "駅なし", [MAP_METRIC.noSub]: "細かい状態なし", [MAP_SAME_ROWS_METRIC]: "表の行" };

/** 前の朝の行（quality_daily の軽い読み・ver＝detail.version・fp＝detail.table.fp）。数は文字で来ても数にする */
export type MapSamePrevRow = { day: string; metric: string; value: number | string | null; n?: number | string | null; ver?: string | null; fp?: string | null };
export type MapSameBy = "fp" | "count";
export type MapMorning = { day: string; same: boolean | null; by: MapSameBy | null; prevDay: string | null; fp: string | null; why: string };
export type MapRead2 = { mornings: Array<{ day: string; value: number; n: number }>; skipped: string[]; need: number; enough: boolean; down: boolean | null };
export type MapSamePrevOf = { day: string; n: number | null; value: number | null; version: string | null };
export type MapSameMark = { day: string; same: boolean | null; by: MapSameBy | null; prevDay: string | null; fp: string | null; why: string; prev: Record<string, MapSamePrevOf | null>; read2: Record<string, MapRead2> };

const numOf = (x: unknown): number | null => { const v = typeof x === "number" ? x : typeof x === "string" && x.trim() !== "" ? Number(x) : NaN; return Number.isFinite(v) ? v : null; };
const strOf = (x: unknown): string | null => (typeof x === "string" && x ? x : null);
const recOf = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
const isMap = (metric: string) => metric.startsWith(MAP_METRIC_PREFIX);
const labelOf = (metric: string) => LABEL[metric] ?? metric.replace(/^backdata:(map:)?/, "");
type DayRows = Map<string, MapSamePrevRow>;

/** 日ごと・名ごとの行（同じ日・同じ名の2行目は捨てる＝quality_daily は day・metric・scope で1行・読みが scope を見ない時の守り） */
function byDayOf(rows: ReadonlyArray<MapSamePrevRow>): Map<string, DayRows> {
  const out = new Map<string, DayRows>();
  for (const r of rows) {
    if (!r || typeof r.day !== "string" || typeof r.metric !== "string") continue;
    const d = out.get(r.day) ?? new Map<string, MapSamePrevRow>();
    if (!d.has(r.metric)) d.set(r.metric, r);
    out.set(r.day, d);
  }
  return out;
}
/** その朝の地図の列の指紋（地図の行のどれかの table.fp・無ければ null） */
function fpOfDay(d: ReadonlyMap<string, MapSamePrevRow>): string | null {
  for (const [k, r] of d) if (isMap(k) && strOf(r.fp)) return r.fp as string;
  return null;
}
const hasMap = (d: ReadonlyMap<string, MapSamePrevRow>) => [...d.keys()].some(isMap);

/** 2つの朝を比べる（純関数）。両方に指紋＝指紋で・どちらかに無い＝表の行の数と駅なし・細かい状態なしの番の数と値で・前の朝が無い・行が足りない＝ null */
export function mapMorningSameOf(cur: ReadonlyMap<string, MapSamePrevRow>, prev: ReadonlyMap<string, MapSamePrevRow> | null): { same: boolean | null; by: MapSameBy | null; why: string } {
  if (!prev) return { same: null, by: null, why: "前の朝の地図の行が無い（初めの朝）" };
  const a = fpOfDay(cur), b = fpOfDay(prev);
  if (a && b) return a === b ? { same: true, by: "fp", why: `地図の列の指紋が同じ（${a}）` } : { same: false, by: "fp", why: `地図の列の指紋が違う（${b}→${a}）` };
  const diffs: string[] = [];
  for (const k of [MAP_SAME_ROWS_METRIC, ...MAP_SAME_COUNT_METRICS]) {
    const x = cur.get(k), y = prev.get(k);
    const xv = numOf(x?.value), yv = numOf(y?.value), xn = numOf(x?.n), yn = numOf(y?.n);
    if (xv === null || yv === null || xn === null || yn === null) return { same: null, by: null, why: `指紋の無い朝で比べる行（${labelOf(k)}）が無い（比べられない）` };
    if (xv !== yv || xn !== yn) diffs.push(labelOf(k));
  }
  return diffs.length
    ? { same: false, by: "count", why: `指紋の無い朝・番の数か値が違う（${diffs.join("・")}）` }
    : { same: true, by: "count", why: "指紋の無い朝・表の行の数と駅なし・細かい状態なしの番の数と値が同じ" };
}

/** 朝の並び（古い順）と、それぞれの朝が前の朝と同じか（純関数）。地図の行の無い日は朝に入れない（比べる前の朝にもしない） */
export function mapMorningsOf(rows: ReadonlyArray<MapSamePrevRow>): MapMorning[] {
  const list = [...byDayOf(rows).entries()].filter(([, d]) => hasMap(d)).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return list.map(([day, d], i) => {
    const p = i > 0 ? list[i - 1] : null;
    const s = mapMorningSameOf(d, p ? p[1] : null);
    return { day, same: s.same, by: s.by, prevDay: p ? p[0] : null, fp: fpOfDay(d), why: s.why };
  });
}

/** ② の減りの読み（純関数）: 印のある朝（same が true）を除いた朝の、新しい方から MAP_SAME_NEED 朝。down＝その一番新しい朝が一番古い朝より低い（2朝から・1朝は null）。
 *  skipped＝読む窓の一番古い朝より後で除いた朝（窓が空なら除いた朝の全部） */
export function mapRead2Of(rows: ReadonlyArray<MapSamePrevRow>, mornings: ReadonlyArray<MapMorning>, metric: string): MapRead2 {
  const days = byDayOf(rows);
  const counted: Array<{ day: string; value: number; n: number }> = [], skippedAll: string[] = [];
  for (const m of mornings) {
    const r = days.get(m.day)?.get(metric);
    const v = numOf(r?.value), n = numOf(r?.n);
    if (v === null || n === null) continue;
    if (m.same === true) skippedAll.push(m.day); else counted.push({ day: m.day, value: v, n });
  }
  const w = counted.slice(-MAP_SAME_NEED);
  const skipped = w.length ? skippedAll.filter((d) => d > w[0].day) : skippedAll;
  return { mornings: w, skipped, need: MAP_SAME_NEED, enough: w.length >= MAP_SAME_NEED, down: w.length >= 2 ? w[w.length - 1].value < w[0].value : null };
}

/** 今朝の行（書く前の q）に付ける印（純関数）。今朝の地図の行が無い日は null（表が空＝印も無い）。prev は今日より前の行だけを使う（同じ日の書き直しは自分と比べない） */
export function mapSameMarkOf(today: ReadonlyArray<{ metric: string; value: number; n: number; detail?: Record<string, unknown> | null }>, prev: ReadonlyArray<MapSamePrevRow>, day: string): MapSameMark | null {
  const cur: MapSamePrevRow[] = today.map((r) => ({ day, metric: r.metric, value: r.value, n: r.n, ver: strOf(r.detail?.version), fp: strOf(recOf(r.detail?.table)?.fp) }));
  if (!cur.some((r) => isMap(r.metric))) return null;
  const all = [...prev.filter((r) => r && typeof r.day === "string" && r.day < day), ...cur];
  const ms = mapMorningsOf(all);
  const last = ms[ms.length - 1];
  const pd = last.prevDay ? byDayOf(all).get(last.prevDay) ?? null : null;
  const prevOf: Record<string, MapSamePrevOf | null> = {};
  for (const r of cur) {
    if (!isMap(r.metric)) continue;
    const p = pd?.get(r.metric);
    prevOf[r.metric] = last.prevDay && p ? { day: last.prevDay, n: numOf(p.n), value: numOf(p.value), version: strOf(p.ver) } : null;
  }
  const read2: Record<string, MapRead2> = {};
  for (const k of MAP_SAME_COUNT_METRICS) if (cur.some((r) => r.metric === k)) read2[k] = mapRead2Of(all, ms, k);
  return { day, same: last.same, by: last.by, prevDay: last.prevDay, fp: last.fp, why: last.why, prev: prevOf, read2 };
}

/** 行の detail に足す欄（地図の行だけ・ほかの行は null＝足さない）。印は same_as_prev（true＝表が前の朝と同じ・false＝動いた・null＝比べられない） */
export function mapSameDetailOf(metric: string, mark: MapSameMark): Record<string, unknown> | null {
  if (!isMap(metric)) return null;
  const p = mark.prev[metric] ?? null;
  const prev = p ? { ...p, by: mark.by } : mark.prevDay ? { day: mark.prevDay, n: null, value: null, version: null, by: mark.by } : null;
  return { same_as_prev: mark.same, prev, same_why: mark.why, ...(mark.read2[metric] ? { read2: mark.read2[metric] } : {}) };
}

/** ② の減りの読みの字（駅なし 7.3%（12-29）→7.3%（12-31）（2朝・3朝そろわない・除いた朝 12-30）） */
export function mapRead2TextOf(metric: string, r: MapRead2): string {
  const vals = r.mornings.map((x) => `${x.value}%（${x.day.slice(5)}）`).join("→") || "-";
  const tail = [`${r.mornings.length}朝`, r.enough ? "" : `${r.need}朝そろわない`, r.down === true ? "減った" : r.down === false ? "減っていない" : "", r.skipped.length ? `除いた朝 ${r.skipped.map((d) => d.slice(5)).join("・")}` : ""].filter(Boolean).join("・");
  return `${labelOf(metric)} ${vals}（${tail}）`;
}

/** 朝の点検の1行（dry でも出る・数と日と指紋だけ・本文と会話の id なし） */
export function mapSameLineOf(mark: MapSameMark | null, err: string | null = null): string {
  if (err) return `表の動き（#2116）: 前の7日を読めない（${err}）＝前の朝と比べない（印なし）`;
  if (!mark) return "表の動き（#2116）: 地図の行が無い（表が空）＝印なし";
  const head = mark.prevDay === null ? "前の朝の地図の行が無い（初めの朝＝印なし）"
    : `前の朝 ${mark.prevDay} と${mark.same === true ? "同じ（動いていない）" : mark.same === false ? "違う（動いた）" : "比べられない"}（${mark.why}）`;
  const r2 = MAP_SAME_COUNT_METRICS.filter((k) => mark.read2[k]).map((k) => mapRead2TextOf(k, mark.read2[k])).join("・") || "-";
  return `表の動き（#2116・地図の列の指紋 ${mark.fp ?? "-"}）: ${head}／② の減り（表が前の朝と同じ朝を除く${MAP_SAME_NEED}朝）: ${r2}`;
}
