// scripts/lib/precog-rate.ts — 第2の竹内の先回りの率（台帳 #2094・柱7・LLM 0・DB 0 の純関数）
// 2026-12-30 統括役（竹内さん 12/29 23時台「こういったところさ、ちゃんと俺に言われずにもさ、具体的にできることにできてへんから」・
//   12/30 0時台「ちゃんとそれも第二の竹内のブラッシュアップないとできへんから、そこをちゃんとやるように」・KB 36f1b051・74acc18d）:
//   竹内さんの指摘（owner_pointers）1件ごとに、言われる前に同じ型が「台帳の弱い所（found_gap）・弱い所の表（brain_weaknesses）・
//   流れの点検の赤（頭が『改善の流れの詰まり: 』の台帳の行）」のどこかに入っていたかを数える＝先回りの率。
//   理解の書面 v1（決まり8の4点）は台帳 #2094 の next_step。v1 は「見つけていたか」だけ（直すまでは #2093 の線の門で見る）。
// 決め:
//   ・分母は弱い型の種類（PRECOG_WEAK_KINDS）が付いた指摘だけ（会社の事実・言葉の読み・お客様への一手の決めは入れない）
//   ・同じ言葉を設計知見に分けて入れた指摘は1つに束ねる（言葉の頭 PRECOG_GROUP_HEAD 字で束ねる・時刻は一番早い物）
//   ・「先に入っていた」は指摘の PRECOG_MIN_LEAD_MS より前・PRECOG_LOOKBACK_DAYS 日の内に作られた行だけ。指摘から作った台帳の行（work_item_ids）は数えない
//   ・分野: 指摘の分野と行の分野（pointerAreasOf で同じ読み）が両方とも other でなければ重なりが要る
//   ・同じ型の見分けは字の組（2字）の重なり: 指摘の言葉の組のうち行の文に入っている割合（包含）≧ τ。τ は見本を目で読んで決める（PRECOG_TAU は仮）
// テスト: scripts/lib/__tests__/precog-rate.test.ts
import { pointerAreasOf } from "../../app/lib/owner-pointers";

export const PRECOG_METRIC = "owner_model:precog_rate";
export const PRECOG_WEAK_KINDS: ReadonlySet<string> = new Set(["not_subdivided", "no_measure", "link_broken", "not_delivered", "no_grasp", "left_off", "no_foundation", "outage"]);
export const PRECOG_LOOKBACK_DAYS = 30;
export const PRECOG_MIN_LEAD_MS = 60 * 60 * 1000;
export const PRECOG_GROUP_HEAD = 40;
export const PRECOG_MIN_QUOTE = 10;
/** 仮の線（12/30 v1）。見本（当たり・外れ 20本ずつ）を目で読んで決め直す */
export const PRECOG_TAU = 0.3;

export type PrecogPointer = { id: number; said_at: string; quote: string | null; kinds: string[] | null; areas: string[] | null; work_item_ids: number[] | null };
export type PrecogPrior = { src: "found_gap" | "weakness" | "flow_red"; id: number; at: string; text: string };
export type PrecogUnit = { ids: number[]; said_at: string; quote: string; kinds: string[]; areas: string[]; workItemIds: number[] };
export type PrecogBest = { src: PrecogPrior["src"]; id: number; sim: number } | null;
export type PrecogRate = {
  units: number; n: number; hits: number; pct: number | null;
  bySrc: Record<PrecogPrior["src"], number>;
  hitList: Array<{ ids: number[]; said_at: string; best: NonNullable<PrecogBest> }>;
  missList: Array<{ ids: number[]; said_at: string; areas: string[]; kinds: string[]; best: PrecogBest }>;
  tau: number;
};

/** 字の組を作る前の形: NFKC・小文字・空白と記号を外す（漢字・かな・英数字だけ残す） */
export function precogNorm(s: string | null | undefined): string {
  return String(s ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}
export function precogBigrams(s: string | null | undefined): Set<string> {
  const t = [...precogNorm(s)];
  const out = new Set<string>();
  for (let i = 0; i + 1 < t.length; i++) out.add(t[i] + t[i + 1]);
  return out;
}
/** 指摘の言葉の組のうち、行の文に入っている割合（0〜1・組が無ければ 0）。idf を渡すと組ごとの重み（よくある組は軽い）で数える */
export function precogContain(q: ReadonlySet<string>, r: ReadonlySet<string>, idf?: ReadonlyMap<string, number>): number {
  if (!q.size) return 0;
  let k = 0, all = 0;
  for (const x of q) { const w = idf ? (idf.get(x) ?? idf.get("") ?? 1) : 1; all += w; if (r.has(x)) k += w; }
  return all > 0 ? k / all : 0;
}
/** 字の組の重み（12/30 v1.1・見本を読んだ直し）: v1 の線のすぐ上の当たり 12本のうち 10本が「ちゃんと…ようにする」等のよくある組で当たった別の型。
 *  文書の数 N・その組を持つ文書の数 df で log((N+1)/(df+1))。キー "" は見たことの無い組の重み（一番重い＝log(N+1)） */
export function precogIdfOf(texts: ReadonlyArray<string>): Map<string, number> {
  const df = new Map<string, number>();
  for (const t of texts) for (const b of precogBigrams(t)) df.set(b, (df.get(b) ?? 0) + 1);
  const n = texts.length, out = new Map<string, number>();
  for (const [b, d] of df) out.set(b, Math.log((n + 1) / (d + 1)));
  out.set("", Math.log(n + 1));
  return out;
}

/** 同じ言葉の指摘を1つに束ねる（言葉の頭で・時刻は一番早い物・種類と分野と台帳の行は和） */
export function precogUnitsOf(pointers: ReadonlyArray<PrecogPointer>): PrecogUnit[] {
  const by = new Map<string, PrecogUnit>();
  for (const p of pointers) {
    const quote = String(p.quote ?? "").trim();
    const key = precogNorm(quote).slice(0, PRECOG_GROUP_HEAD) || `#${p.id}`;
    const u = by.get(key);
    if (!u) { by.set(key, { ids: [p.id], said_at: p.said_at, quote, kinds: [...(p.kinds ?? [])], areas: [...(p.areas ?? [])], workItemIds: [...(p.work_item_ids ?? [])] }); continue; }
    u.ids.push(p.id);
    if (Date.parse(p.said_at) < Date.parse(u.said_at)) u.said_at = p.said_at;
    if (quote.length > u.quote.length) u.quote = quote;
    for (const k of p.kinds ?? []) if (!u.kinds.includes(k)) u.kinds.push(k);
    for (const a of p.areas ?? []) if (!u.areas.includes(a)) u.areas.push(a);
    for (const w of p.work_item_ids ?? []) if (!u.workItemIds.includes(w)) u.workItemIds.push(w);
  }
  return [...by.values()].map((u) => ({ ...u, ids: [...u.ids].sort((a, b) => a - b) }));
}

/** 選択肢への答え・案の了承（12/30 v1.1）: 「長さで分ける（おすすめ）」「この通り」は決めで、弱い所の指摘ではない＝分母に入れない */
export const PRECOG_ANSWER_RE = /[（(](?:おすすめ|オススメ|推し|推奨)[）)]|この通り|案の通り/;
/** 指摘の言葉（12/30 v1.2・#2094 の手①「分母を指摘に絞る」）: 弱い所・できていない所を指す言い方の物だけを分母にする。
 *  v1.1 の当たりの多くが「ちゃんと…ようにして」だけの頼み（弱い所を名指ししていない）で、先に見つけていたかを問えなかった＝分母から外す。
 *  頼みの言葉でも、なぜ・放置・できていない・弱い・抜け・足りない・忘れ・ボトルネック等の指す言葉があれば入れる。
 *  「〜ていない／〜てない／〜てへん／〜ておらず」（出ていない・渡せていない・なっていない・足りておらず）は、まだ出来ていない所を指す形＝指摘に数える */
export const PRECOG_POINTER_RE = /なぜ|なんで|何で|どうして|放置|弱い|弱かっ|抜け|漏れ|足り(?:ない|へん)|忘れ|ボトルネック|おかしい|おかしな|間違|ずれて|でき(?:ない|へん|ません)|て(?:い)?(?:ない|へん|なかった)|ておらず|気づ(?:か|け)(?:ない|へん)|言われ(?:ずに|る前に)/;
export const precogIsPointer = (u: Pick<PrecogUnit, "quote">): boolean => PRECOG_POINTER_RE.test(u.quote);
/** 分母に入るか: 弱い型の種類が1つ以上・言葉が短すぎない・選択肢への答えでない（v1.2 の pointerOnly で指摘の言葉の物だけ） */
export function precogCounted(u: PrecogUnit, o: { pointerOnly?: boolean } = {}): boolean {
  return u.quote.length >= PRECOG_MIN_QUOTE && !PRECOG_ANSWER_RE.test(u.quote) && u.kinds.some((k) => PRECOG_WEAK_KINDS.has(k)) && (!o.pointerOnly || precogIsPointer(u));
}
/** 埋め込みの近さ（12/30 v1.2・#2094 の手②「字の組でなく近さで」）。長さが違う・空は 0 */
export function precogCosine(a: ReadonlyArray<number> | null | undefined, b: ReadonlyArray<number> | null | undefined): number {
  if (!a || !b || !a.length || a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na > 0 && nb > 0 ? dot / Math.sqrt(na * nb) : 0;
}

const realAreas = (xs: ReadonlyArray<string>) => xs.filter((a) => a !== "other");

/** 似ているかの物差しを差し替える口（v1.2: 埋め込みの近さ）。無ければ字の組の包含（v1・v1.1） */
export type PrecogSimOf = (u: PrecogUnit, r: PrecogPrior) => number;

/** 1つの指摘に、先に入っていた一番近い行（τ に届かなくても一番近い物を返す・届いたかは呼ぶ側） */
export function precogBestOf(u: PrecogUnit, priors: ReadonlyArray<PrecogPrior>, o: { lookbackDays?: number; minLeadMs?: number; idf?: ReadonlyMap<string, number>; simOf?: PrecogSimOf } = {}): PrecogBest {
  const said = Date.parse(u.said_at);
  const from = said - (o.lookbackDays ?? PRECOG_LOOKBACK_DAYS) * 86_400_000, until = said - (o.minLeadMs ?? PRECOG_MIN_LEAD_MS);
  const q = o.simOf ? null : precogBigrams(u.quote);
  const ua = realAreas(u.areas);
  let best: PrecogBest = null;
  for (const r of priors) {
    const at = Date.parse(r.at);
    if (!(at >= from && at < until)) continue;
    if (r.src !== "weakness" && u.workItemIds.includes(r.id)) continue;
    const ra = realAreas(pointerAreasOf(r.text));
    if (ua.length && ra.length && !ua.some((a) => ra.includes(a))) continue;
    const sim = o.simOf ? o.simOf(u, r) : precogContain(q!, precogBigrams(r.text), o.idf);
    if (!best || sim > best.sim || (sim === best.sim && r.id < best.id)) best = { src: r.src, id: r.id, sim };
  }
  return best;
}

export function precogRateOf(pointers: ReadonlyArray<PrecogPointer>, priors: ReadonlyArray<PrecogPrior>, o: { tau?: number; lookbackDays?: number; minLeadMs?: number; weighted?: boolean; pointerOnly?: boolean; simOf?: PrecogSimOf } = {}): PrecogRate {
  const tau = o.tau ?? PRECOG_TAU;
  const units = precogUnitsOf(pointers);
  const counted = units.filter((u) => precogCounted(u, { pointerOnly: o.pointerOnly }));
  // 重み（既定 on・v1.1）: 指摘の言葉と照らす行の文の全部で組の重みを作る
  const idf = o.weighted === false || o.simOf ? undefined : precogIdfOf([...units.map((u) => u.quote), ...priors.map((p) => p.text)]);
  const out: PrecogRate = { units: units.length, n: counted.length, hits: 0, pct: null, bySrc: { found_gap: 0, weakness: 0, flow_red: 0 }, hitList: [], missList: [], tau };
  for (const u of counted) {
    const best = precogBestOf(u, priors, { ...o, idf });
    if (best && best.sim >= tau) { out.hits++; out.bySrc[best.src]++; out.hitList.push({ ids: u.ids, said_at: u.said_at, best }); }
    else out.missList.push({ ids: u.ids, said_at: u.said_at, areas: u.areas, kinds: u.kinds.filter((k) => PRECOG_WEAK_KINDS.has(k)), best });
  }
  out.pct = out.n ? Math.round((out.hits / out.n) * 1000) / 10 : null;
  return out;
}
