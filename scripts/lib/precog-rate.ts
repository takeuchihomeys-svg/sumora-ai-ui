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

/** 照らしてよい行か（時間の門: 指摘の minLeadMs より前・lookbackDays 日の内／指摘から作った台帳の行は外す／分野: 両方とも other でなければ重なりが要る） */
function precogEligible(u: PrecogUnit, priors: ReadonlyArray<PrecogPrior>, o: { lookbackDays?: number; minLeadMs?: number }): PrecogPrior[] {
  const said = Date.parse(u.said_at);
  const from = said - (o.lookbackDays ?? PRECOG_LOOKBACK_DAYS) * 86_400_000, until = said - (o.minLeadMs ?? PRECOG_MIN_LEAD_MS);
  const ua = realAreas(u.areas);
  return priors.filter((r) => {
    const at = Date.parse(r.at);
    if (!(at >= from && at < until)) return false;
    if (r.src !== "weakness" && u.workItemIds.includes(r.id)) return false;
    const ra = realAreas(pointerAreasOf(r.text));
    return !(ua.length && ra.length && !ua.some((a) => ra.includes(a)));
  });
}

/** 1つの指摘に、先に入っていた一番近い行（τ に届かなくても一番近い物を返す・届いたかは呼ぶ側） */
export function precogBestOf(u: PrecogUnit, priors: ReadonlyArray<PrecogPrior>, o: { lookbackDays?: number; minLeadMs?: number; idf?: ReadonlyMap<string, number>; simOf?: PrecogSimOf } = {}): PrecogBest {
  const q = o.simOf ? null : precogBigrams(u.quote);
  let best: PrecogBest = null;
  for (const r of precogEligible(u, priors, o)) {
    const sim = o.simOf ? o.simOf(u, r) : precogContain(q!, precogBigrams(r.text), o.idf);
    if (!best || sim > best.sim || (sim === best.sim && r.id < best.id)) best = { src: r.src, id: r.id, sim };
  }
  return best;
}

// ── v1.3（12/30 統括役・#2094）: 近さで候補を絞り、同じ弱い所かを LLM に判定させる ──
//   v1.2 の見本で、近さの線1本では同じ型かを分けられなかった（線の上に別の型・線の下に同じ型）。
//   近さは候補を絞る所だけに使い（上位 k 本・floor より下は渡さない）、同じかは判定に任せる。判定に渡すのは指摘の言葉と行の題だけ（個人の値の網は呼ぶ側）。
//   名指しの無い広い指摘（「連携が弱い」「土台を整えて」だけ）は先に見つけていたかを問えない＝判定が broad と言った物は分母の外（数は別に出す）。
//   候補が1つも無い指摘は外れのまま分母に残す（広いかは聞いていない・12/30 の dry で 10/105）
export const PRECOG_JUDGE_K = 3;
export const PRECOG_JUDGE_FLOOR = 0.4;
export const PRECOG_JUDGE_QUOTE_CHARS = 220;
export const PRECOG_JUDGE_TEXT_CHARS = 140;
export type PrecogCandidate = { src: PrecogPrior["src"]; id: number; sim: number; text: string };
/** 判定に渡す候補（門を通った行の近い順 k 本・floor より下は外す・同じ近さは id の小さい方） */
export function precogCandidatesOf(u: PrecogUnit, priors: ReadonlyArray<PrecogPrior>, o: { simOf: PrecogSimOf; k?: number; floor?: number; lookbackDays?: number; minLeadMs?: number }): PrecogCandidate[] {
  const k = o.k ?? PRECOG_JUDGE_K, floor = o.floor ?? PRECOG_JUDGE_FLOOR;
  return precogEligible(u, priors, o).map((r) => ({ src: r.src, id: r.id, sim: o.simOf(u, r), text: r.text }))
    .filter((c) => c.sim >= floor).sort((a, b) => b.sim - a.sim || a.id - b.id).slice(0, k);
}
const clip = (s: string, n: number) => { const t = [...String(s ?? "").replace(/\s+/g, " ").trim()]; return t.length > n ? t.slice(0, n).join("") + "…" : t.join(""); };
/** 判定の問い（system は固定＝前置きのキャッシュが効く・user に指摘と候補）。
 *  広い指摘（どの欠けかを名指ししていない）は先に見つけていたかを問えない＝broad で分母の外へ（v1.2 の見本の線の下の外れの多くがこの形）。
 *  名前は入れない（責任者・候補の行とだけ書く）
 *  2026-12-30 統括役（v1.4・#2094）: v1.3 の夜の1回（96回）を目で読むと偏りが2つ（率の上と下に逆に効く）:
 *    ① 広いが強すぎる: 広いと言った頭10本のうち 2〜3本は部品を名指ししていた（最終チェック・影の比べ・日付の把握）
 *    ② 同じが甘い: 目の組と別の候補を同じと言った5本のうち 3本は同じ分野の別の穴か、指摘の一部だけの細い穴だった
 *  → 広い＝部品・機能・道具・場面の名が1つも無い時だけ／同じ＝候補が指摘の主な欠けを覆っている時だけ。
 *    例は目で読んだ組（--labels の物）から取らない（問いを見本に合わせると一致が見かけだけ上がる） */
export const PRECOG_JUDGE_VERSION = 1.4;
export const PRECOG_JUDGE_SYSTEM = [
  "あなたは改善の記録を読む係です。責任者の指摘1つと、それより前に書かれていた改善の行（候補）を読みます。",
  "1. 指摘が、どの機能・仕組みの何の欠けかを名指ししているかを見る。部品・機能・道具・場面の名が1つも無い広い話（「弱い所を強化して」「土台を整えて」「連携が弱い」だけ）の時だけ broad を true にする。名が1つでもあれば（例: 見積書・RAG・内覧の日程）broad にしない。",
  "2. 名指しがあれば、同じ欠けを先に書いていた候補の番号を same に入れる。同じ＝同じ機能・同じ仕組みの同じ欠けで、候補が指摘の主な欠けを覆っている（言い方が違ってもよい）。同じ分野の別の欠けや、指摘の一部だけの細い欠けは違う。無ければ null。",
  "答えは JSON だけ: {\"broad\": true か false, \"same\": 候補の番号（1から）か null, \"why\": \"20字まで\"}",
].join("\n");
export function precogJudgeUser(quote: string, cands: ReadonlyArray<Pick<PrecogCandidate, "text">>): string {
  return [`指摘: 「${clip(quote, PRECOG_JUDGE_QUOTE_CHARS)}」`, "候補:", ...cands.map((c, i) => `${i + 1}. ${clip(c.text, PRECOG_JUDGE_TEXT_CHARS)}`)].join("\n");
}
/** 判定の答えを読む（broad が true なら same は null・same が 1..k の整数なら番号・null・読めない時は undefined） */
export function parsePrecogJudge(text: string | null | undefined, k: number): { same: number | null; broad: boolean; why: string } | undefined {
  const m = String(text ?? "").match(/\{[\s\S]*\}/);
  if (!m) return undefined;
  try {
    const j = JSON.parse(m[0]) as { same?: unknown; broad?: unknown; why?: unknown };
    const why = typeof j.why === "string" ? j.why.slice(0, 40) : "";
    if (j.broad === true) return { same: null, broad: true, why };
    if (j.same === null) return { same: null, broad: false, why };
    const n = typeof j.same === "number" ? j.same : typeof j.same === "string" && /^\d+$/.test(j.same.trim()) ? Number(j.same.trim()) : NaN;
    return Number.isInteger(n) && n >= 1 && n <= k ? { same: n, broad: false, why } : undefined;
  } catch { return undefined; }
}
export type PrecogJudged = { ids: number[]; said_at: string; kinds: string[]; cands: PrecogCandidate[]; same: number | null | undefined; broad?: boolean; why: string };
/** 判定の結果から率（読めなかった答え・広い指摘は分母から外して数を別に出す・候補が無い指摘は外れ） */
export function precogJudgedRateOf(rows: ReadonlyArray<PrecogJudged>): { n: number; hits: number; unread: number; broad: number; noCand: number; pct: number | null; bySrc: Record<PrecogPrior["src"], number> } {
  const bySrc: Record<PrecogPrior["src"], number> = { found_gap: 0, weakness: 0, flow_red: 0 };
  let hits = 0, unread = 0, broad = 0, noCand = 0;
  for (const r of rows) {
    if (!r.cands.length) { noCand++; continue; }
    if (r.same === undefined) { unread++; continue; }
    if (r.broad) { broad++; continue; }
    if (r.same !== null) { hits++; bySrc[r.cands[r.same - 1].src]++; }
  }
  const n = rows.length - unread - broad;
  return { n, hits, unread, broad, noCand, pct: n ? Math.round((hits / n) * 1000) / 10 : null, bySrc };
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
