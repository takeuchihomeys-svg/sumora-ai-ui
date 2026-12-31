// scripts/lib/near-key-replay.ts — ⓪ の鍵の当てはめ（#2064・純関数・LLM 0・DB 0・本文なし・会話 id は頭8字だけ）
//
// 2026-12-29 作業員W1（統括役 12/29 14時台「今夜は LLM なしの当てはめ」「並べる形: A・B1・B2・C・把握＋地図。これに B3・G を足して」
//   「物差しは f4b294af と #1966・数える物は 一手の一致・AIX の拾い・返信が正解の番の返信の型の上位3（最後の物は必ず）」「返信の番の悪化0 を選ぶ条件にします」
//   「前の番の読みは、当てはめでは読む時に結んでください（書かない）」・竹内さんの頼みの記録 KB 804474b2・b3d3abd6）:
//   理解の書面 ① 形＝分かれ道（同じ番に ⓪ の引き方を並べて比べる・順に行う手ではない）。ENTRY_ORDER の ⓪（aixmeta_rag）の「近い番の引き方」だけを替えた時の数。
//   ② 前提: 本番の ⓪＝入口の意見（conductor-near-opinion-server）: 今の番の状況の文 v2 の埋め込みで match_conductor_focus（別の会話・別のお客様・
//      その番より前・竹内さんの番・focus のある行・距離 0.2 の内の頭 40件）→ 上位2つの一手（nearOpinion の top2・5件以上・数の多い順・同数は近い方）。
//      返信の行の頭 30件は竹内さんの実際の文が約束の形なら重点を promise_make に替える（本番と同じ・文は持たず真偽だけ）。
//      ここでは表の行の embedding_v2（その番の時点の文の埋め込み）を問いにし、本番と同じ関数（nearOpinion・nearMapRank・nearMapOpinion）で数える。
//      候補の表は毎晩 01:50 に作る（その日の送信の行はまだ無い）＝lag nightly を既定（none＝送信の時刻だけ）。
//      前の番の読み（gPrev）＝その番のお客様の通より前に作られ、読んだ通がその番の 2分より前の判断の digest（14日の内の一番新しい物）＝⓪ の時に手元にある読み。
//      今の番の読み（gNow＝表の grasp）は ⓪ より後に作られる＝上の限り（K3now）としてだけ出す。お客様の型は digest に無い＝鍵に入れられない（穴として出す）。
//   ③ 入れ物: 正解は全部の記録の番の一手（full-record turns の act・GRAIN_OF の粒）・番と行の結びは turn-backdata.tableTurnLinksOf（送信 ±2分・呼ぶのは台本）。
//      表の行の一手（actual）と重点（focus）は本番の票の札（nearMoveKeyOf）にだけ使う。返信の型は記録の act（返信の型の上位3 の粒）。
//      候補の行の集まりと重みを方法ごとに作り、粒（ボタン・返信の型・組の型）の票は同じ関数 rankBy で数える。意見の出ない番は A0（引かない）で埋める。
//   ④ 言い直し: 「今の文だけで引く（A）」と「前の番の段階・温度感を足して引く（B1〜B3）」「地図の駅で寄せる（M・C）」「把握＋地図の鍵で引く（K3）」を
//      同じ番・同じ物差しで並べ、返信の番の悪化0 で一手の一致と AIX の拾いが上がる鍵を選ぶ材料にする（選ぶのは統括役）。
// テスト: scripts/lib/__tests__/near-key-replay.test.ts
import { GRAIN_OF, seededRandom } from "./rag-map-compare";
import { dot } from "./rag-vector-compare";
import { groupOfConv } from "./fit-loop";
import { nearMoveKeyOf, nearOpinion, NEAR_OPINION_BAND, NEAR_OPINION_MIN_N, type NearOpinion, type NearTurnRow } from "../../app/lib/conductor-near-opinion";
import { nearMapOpinion, nearMapRank, NEAR_MAP_BAND, NEAR_MAP_FETCH, NEAR_MAP_TOP, NEAR_MAP_W_NODE, NEAR_MAP_W_SUB, NEAR_TEXT_FETCH, type NearMapHit, type NearMapRanked } from "../../app/lib/near-map-key";

export const NEAR_KEY_REPLAY_VERSION = "near-key-replay@1";
const H = 3_600_000, D = 86_400_000;

// ─── 前の番の読み（digest の欄・札だけ）─────────────────────────────────
/** digest の鍵 → 表の grasp.f の名前（grasp-dictionary の DIGEST_FIELDS と同じ） */
export const GRASP_LITE_FIELDS = { cp: "checkpoint_stage", sig: "purchase_signal", emo: "emotion", intent: "customer_intent" } as const;
export type GraspKey = keyof typeof GRASP_LITE_FIELDS;
export const GRASP_KEYS: readonly GraspKey[] = ["cp", "sig", "emo", "intent"];
export type GraspLite = Partial<Record<GraspKey, string>>;
/** 段階・温度感（B1・B2・B3 の前の番の読み）。意図はその番の物＝入れない */
export const SLOW_KEYS: readonly GraspKey[] = ["cp", "sig", "emo"];
const GRASP_JA: Readonly<Record<GraspKey, string>> = { cp: "段の点検", sig: "買う気", emo: "気持ち", intent: "意図" };

/** grasp.f（名前の形）→ GraspLite。字でない・空は入れない。欄が1つも無ければ null */
export function graspLiteOfNames(f: Readonly<Record<string, unknown>> | null | undefined): GraspLite | null {
  if (!f) return null;
  const out: GraspLite = {};
  for (const k of GRASP_KEYS) { const v = f[GRASP_LITE_FIELDS[k]]; if (typeof v === "string" && v.trim()) out[k] = v.trim(); }
  return Object.keys(out).length ? out : null;
}

export type DigestEvent = { createdMs: number; msgMs: number | null; g: GraspLite | null };
export const PREV_GAP_MS = 2 * 60_000;
export const PREV_MAX_DAYS = 14;
/**
 * 前の番の読み（純関数）: その番のお客様の通（atMs）より前に作られ、読んだ通（無ければ作った時刻）が atMs−2分より前の判断のうち一番新しい物（14日の内）。
 * 一番新しい判断に欄が無ければ null（⓪ の時に手元にあるのはその判断＝古い物で埋めない）
 */
export function prevGraspOf(ds: ReadonlyArray<DigestEvent>, atMs: number, o: { gapMs?: number; maxDays?: number } = {}): { g: GraspLite; ageH: number } | null {
  const gap = o.gapMs ?? PREV_GAP_MS, maxMs = (o.maxDays ?? PREV_MAX_DAYS) * D;
  const keyOf = (d: DigestEvent) => (d.msgMs !== null && Number.isFinite(d.msgMs) ? d.msgMs : d.createdMs);
  let best: DigestEvent | null = null;
  for (const d of ds) {
    if (!Number.isFinite(d.createdMs) || d.createdMs >= atMs || atMs - d.createdMs > maxMs) continue;
    if (keyOf(d) >= atMs - gap) continue;
    if (!best || keyOf(d) > keyOf(best) || (keyOf(d) === keyOf(best) && d.createdMs > best.createdMs)) best = d;
  }
  if (!best || !best.g || !Object.keys(best.g).length) return null;
  return { g: best.g, ageH: Math.round(((atMs - best.createdMs) / H) * 10) / 10 };
}
/** B2 の文に足す1行（札だけ・本文なし）。段階・温度感の欄だけ。無ければ空 */
export function graspLineOf(g: GraspLite | null | undefined): string {
  const parts = SLOW_KEYS.filter((k) => !!g?.[k]).map((k) => `${GRASP_JA[k]}=${g?.[k]}`);
  return parts.length ? `前の番の読み: ${parts.join("・")}` : "";
}
/** B2 の埋め込みの文: 状況の文 v2 の後に前の番の読みの1行（無ければ v2 のまま） */
export function b2TextOf(situationV2: string, g: GraspLite | null | undefined): string {
  const line = graspLineOf(g);
  return line ? `${situationV2}\n${line}` : situationV2;
}
/** 前の番の読みの一致の数（両方にある欄だけ） */
export function agreeOf(a: GraspLite | null | undefined, b: GraspLite | null | undefined, keys: readonly GraspKey[] = SLOW_KEYS): number {
  if (!a || !b) return 0;
  let n = 0;
  for (const k of keys) if (a[k] && b[k] && a[k] === b[k]) n++;
  return n;
}
/** B3 の遅い鍵の段（細かい→粗い）: 段の点検|買う気|気持ち → 段の点検|買う気 → 買う気 */
export const SLOW_LEVELS: ReadonlyArray<(g: GraspLite) => string | null> = [
  (g) => (g.cp && g.sig && g.emo ? `${g.cp}|${g.sig}|${g.emo}` : null),
  (g) => (g.cp && g.sig ? `${g.cp}|${g.sig}` : null),
  (g) => (g.sig ? g.sig : null),
];
/** f4b294af の K3 の鍵（把握 段の点検|意図|買う気 ＋ 地図 駅|細かい状態）。把握か駅が無ければ null */
export function k3KeyOf(g: GraspLite | null | undefined, node: string | null, sub: string | null): string | null {
  if (!g || !node) return null;
  return `${g.cp ?? "-"}|${g.intent ?? "-"}|${g.sig ?? "-"}|${node}|${sub ?? "-"}`;
}

// ─── 行・候補 ───────────────────────────────────────────────────────
export type ReplayRow = {
  conv: string; pc: string | null; atMs: number; sendMs: number;
  focus: string | null; promise: boolean;
  route: "aix" | "reply" | null; aix: string | null; picker: string | null; shape: string | null;
  /** turn-row-kind の型（reply＝本線） */ turn: string;
  node: string | null; sub: string | null;
  gNow: GraspLite | null; gPrev: GraspLite | null; gPrevAgeH: number | null;
  /** 本番がその番に書いた入口の意見の digest（grasp.f.near_opinion・"…|束の数"）。当てはめの束の数と比べる確かめだけ */ prodNop?: string | null;
};
/** 記録の番と結んだ行（frAct＝記録の一手・frScope＝in/post_apply…・frWriter＝sure/other/missing） */
export type ReplayTurn = ReplayRow & { frAct: string | null; frScope: string | null; frWriter: string | null };
export type VecList = ReadonlyArray<Float32Array | null>;
export type Lag = "nightly" | "none";
/** 01:50 JST＝16:50 UTC */
export const BUILD_UTC_MS = (16 * 60 + 50) * 60_000;
/** 表の行が引けるようになる時刻: nightly＝送信の後の最初の 01:50（JST）・none＝送信の時刻（無ければお客様の通の時刻） */
export function visibleFromMs(r: Pick<ReplayRow, "atMs" | "sendMs">, lag: Lag): number {
  const t = Number.isFinite(r.sendMs) ? r.sendMs : r.atMs;
  if (lag === "none") return t;
  return Math.ceil((t - BUILD_UTC_MS) / D) * D + BUILD_UTC_MS;
}
/** 本番の RPC と同じ候補の条件（別の会話・別のお客様・その番より前・表にもう入っている）。埋め込み・focus・道は poolOk で見る */
export function eligible(rows: ReadonlyArray<ReplayRow>, i: number, j: number, lag: Lag): boolean {
  const a = rows[i], b = rows[j];
  return j !== i && b.conv !== a.conv && !(a.pc && b.pc === a.pc) && b.atMs < a.atMs && visibleFromMs(b, lag) <= a.atMs;
}
/** 票に入る行（RPC: embedding_v2 と focus がある・nearOpinionRows: 道が aix か reply） */
export const poolOk = (r: ReplayRow): boolean => !!r.focus && (r.route === "aix" || r.route === "reply");

export type NearHit = { j: number; d: number };
/** 近い番（距離＝1−cos の近い順・同じ距離は行の順）。線 maxD の内だけ */
export function nearList(q: Float32Array, cands: ReadonlyArray<number>, vecs: VecList, maxD: number): NearHit[] {
  const out: NearHit[] = [];
  for (const j of cands) { const v = vecs[j]; if (!v) continue; const d = 1 - dot(q, v); if (d <= maxD) out.push({ j, d }); }
  return out.sort((x, y) => x.d - y.d || x.j - y.j);
}

/** 重み付きの多数の並び（同じ重みは先に出た方）。null の札は数えない */
export function rankBy(set: ReadonlyArray<{ j: number; w: number }>, labelOf: (j: number) => string | null): string[] {
  const m = new Map<string, { w: number; first: number }>();
  set.forEach(({ j, w }, idx) => {
    const l = labelOf(j);
    if (!l) return;
    const e = m.get(l);
    if (e) e.w += w; else m.set(l, { w, first: idx });
  });
  // 重みの和の小数の揺れ（0.5/30×30 と 0.5/20×20）で同数の順が替わらないように 1e-9 の内は同じ重み
  return [...m.entries()].sort((a, b) => (Math.abs(b[1].w - a[1].w) > 1e-9 ? b[1].w - a[1].w : a[1].first - b[1].first)).map(([k]) => k);
}
/** 票の鍵（"AIX:ボタン[/ピッカー]" ／ "返信:重点"）→ ボタンの粒（"aix:ボタン" ／ "reply"） */
export function buttonOfKey(key: string | null | undefined): string | null {
  if (!key) return null;
  if (key.startsWith("AIX:")) { const body = key.slice(4); const s = body.indexOf("/"); return `aix:${s >= 0 ? body.slice(0, s) : body}`; }
  if (key.startsWith("返信:")) return "reply";
  return null;
}
const keyOfOp = (op: NearOpinion | null): string | null => op?.top2?.top[0]?.key ?? null;
const r9 = (x: number) => Math.round(x * 1e9) / 1e9;

// ─── 方法 ───────────────────────────────────────────────────────────
export type MethodOut = { covered: boolean; key: string | null; set: Array<{ j: number; w: number }>; vote?: { node: string | null; sub: string | null } };
export const B1_W = [0.02, 0.05, 0.1] as const;
export const MB_W = [0.02, 0.05, 0.1] as const;
export const B3_BETA = [0.2, 0.3, 0.5] as const;
export const DEFAULT_PARAM = { b1: 0.05, mb: 0.05, b3: 0.3 } as const;
export type MethodId = string;
/** 表の順と短い名前（朝の表の頭）。パラメータの付く物は "B1@0.05" の形 */
export const METHOD_NOTE: Readonly<Record<string, string>> = {
  always_reply: "いつも返信",
  A0: "引かない（その番より前の竹内さんの番の多さ）",
  A: "今の本番（文の近さ・線 0.2・40件・上位2つ）",
  W0: "文だけ・線 0.3 の 80件→40件（B1・MB の対照）",
  B1: "文＋前の番の読みの一致（段の点検・買う気・気持ち）× w",
  Are: "文の埋め込みを作り直しただけ（B2 の対照）",
  B2: "文＋前の番の読みの1行を1つの埋め込みに",
  B3: "文の票と前の番の段階・温度感の票を混ぜる（β）",
  M: "地図の駅・細かい状態で寄せる（今の番の駅・NEAR_MAP_KEY・#1890 A）",
  C: "近い番から駅・細かい状態を決めて寄せる（今の番の駅を使わない）",
  MB: "M＋前の番の読みの一致（把握＋地図の柔らかい形）× w",
  K3prev: "把握（前の番）＋駅＋細かい状態の完全一致（足りない番は A）",
  K3now: "把握（今の番）＋駅＋細かい状態の完全一致＝上の限り（⓪ の時には無い）",
};

type Ctx = {
  rows: ReadonlyArray<ReplayTurn>;
  i: number;
  /** v2 の近い番（線 0.3 の内・候補の条件を通った物） */ near: NearHit[];
  nearRe: NearHit[] | null; nearB2: NearHit[] | null;
  /** 候補の条件を通った行（新しい順） */ past: number[];
  minN: number;
};

/** 本番の入口の意見の行（線 0.2・頭 40件・返信の行の頭 30件は約束の形なら promise_make）と、重点の上書きの表 */
export function prodRowsOf(rows: ReadonlyArray<ReplayRow>, near: ReadonlyArray<NearHit>): { rows: NearTurnRow[]; focusOf: Map<number, string | null> } {
  const inside = near.filter((h) => h.d <= NEAR_OPINION_BAND).slice(0, NEAR_TEXT_FETCH);
  let replySeen = 0;
  const focusOf = new Map<number, string | null>();
  const out: NearTurnRow[] = inside.map((h) => {
    const r = rows[h.j];
    let focus = r.focus;
    if (r.route === "reply" && replySeen < 30) { replySeen++; if (r.promise) focus = "promise_make"; }
    focusOf.set(h.j, focus);
    return { key: String(h.j), distance: h.d, route: r.route === "aix" ? "aix" : "reply", aix: r.aix, picker: r.picker, focus };
  });
  return { rows: out, focusOf };
}
const setOfRows = (xs: ReadonlyArray<{ key: string }>) => xs.map((x) => ({ j: Number(x.key), w: 1 }));
/** A（今の本番）・Are・B2（同じ形で別の埋め込み） */
function methodProd(rows: ReadonlyArray<ReplayRow>, near: ReadonlyArray<NearHit> | null, minN: number): MethodOut & { focusOf: Map<number, string | null> } {
  if (!near) return { covered: false, key: null, set: [], focusOf: new Map() };
  const p = prodRowsOf(rows, near);
  const op = nearOpinion(p.rows, { top2: true, minN });
  return { covered: !!op, key: keyOfOp(op), set: setOfRows(p.rows), focusOf: p.focusOf };
}
/** 地図の段の行（線 0.3・頭 80件・線 0.2 の行は本番の重点の上書きの後） */
export function mapHitsOf(rows: ReadonlyArray<ReplayRow>, near: ReadonlyArray<NearHit>, focusOf: ReadonlyMap<number, string | null>): NearMapHit[] {
  return near.filter((h) => h.d <= NEAR_MAP_BAND).slice(0, NEAR_MAP_FETCH).map((h): NearMapHit => {
    const r = rows[h.j];
    return { key: String(h.j), distance: h.d, route: r.route === "aix" ? "aix" : "reply", aix: r.aix, picker: r.picker, situation: null, focus: focusOf.has(h.j) ? focusOf.get(h.j) ?? null : r.focus, node: r.node, sub: r.sub };
  });
}
/** 点で並べて上位 40件（nearMapRank と同じ並べ方・同じ点は近い順・鍵の順） */
export function softRank(hits: ReadonlyArray<NearMapHit>, score: (h: NearMapHit) => number): NearMapRanked[] {
  return hits.map((h) => ({ ...h, d0: h.distance, score: r9(score(h)) }))
    .sort((a, b) => b.score - a.score || a.d0 - b.d0 || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .slice(0, NEAR_MAP_TOP);
}
function opinionOfRanked(ranked: ReadonlyArray<NearMapRanked>, minN: number): MethodOut {
  // nearMapOpinion は5件の線を本番の既定（NEAR_OPINION_MIN_N）で見る＝minN が既定の時はそのまま・違う時は同じ形で nearOpinion を呼ぶ
  const op = minN === NEAR_OPINION_MIN_N
    ? nearMapOpinion(ranked, { top2: true })
    : nearOpinion(ranked.map((h) => ({ key: h.key, distance: r9(1 - h.score), route: h.route, aix: h.aix, picker: h.picker ?? null, situation: null, focus: h.focus ?? null })), { band: Infinity, top2: true, minN });
  return { covered: !!op, key: keyOfOp(op), set: setOfRows(ranked) };
}
/** 近い番の頭 40件（渡した順）の多数の駅・細かい状態（⓪ が言える地図の位置・C はこれで寄せる） */
export function votedMapOf(rows: ReadonlyArray<ReplayRow>, set: ReadonlyArray<{ j: number }>): { node: string | null; sub: string | null } {
  const top = set.slice(0, NEAR_MAP_TOP).map((x) => ({ j: x.j, w: 1 }));
  return { node: rankBy(top, (j) => rows[j].node)[0] ?? null, sub: rankBy(top, (j) => rows[j].sub)[0] ?? null };
}
/** 遅い鍵（前の番の段階・温度感）が同じ候補（段を粗くして minN 件まで・無ければ null） */
export function slowSetOf(rows: ReadonlyArray<ReplayRow>, i: number, past: ReadonlyArray<number>, minN: number): number[] | null {
  const g = rows[i].gPrev;
  if (!g) return null;
  for (const lv of SLOW_LEVELS) {
    const k = lv(g);
    if (!k) continue;
    const m = past.filter((j) => { const gj = rows[j].gPrev; return !!gj && lv(gj) === k; });
    if (m.length >= minN) return m;
  }
  return null;
}

export type MethodRun = Record<MethodId, MethodOut>;
/** 1つの番の全部の方法（純関数）。A0・always_reply は粒ごとの多さで別に作る（predsOf） */
export function methodsForTurn(c: Ctx): MethodRun {
  const { rows, i, minN } = c;
  const me = rows[i];
  const A = methodProd(rows, c.near, minN);
  const out: MethodRun = { A: { covered: A.covered, key: A.key, set: A.set, vote: votedMapOf(rows, A.set) } };
  const re = methodProd(rows, c.nearRe, minN), b2 = methodProd(rows, c.nearB2, minN);
  if (c.nearRe) out.Are = re;
  if (c.nearB2) out.B2 = b2;
  const hits = mapHitsOf(rows, c.near, A.focusOf);
  const gI = me.gPrev;
  out.W0 = opinionOfRanked(softRank(hits, (h) => 1 - h.distance), minN);
  for (const w of B1_W) out[`B1@${w}`] = opinionOfRanked(softRank(hits, (h) => 1 - h.distance + w * agreeOf(gI, rows[Number(h.key)].gPrev)), minN);
  // M は今の番の駅を材料に使う（⓪ が言う駅ではない＝⓪ の駅の数は出さない）・C は近い番の多数で決めた駅（⓪ の駅として数える）
  const qM = { node: me.node, sub: me.sub };
  out.M = opinionOfRanked(minN === NEAR_OPINION_MIN_N ? nearMapRank(hits, qM) : softRank(hits, (h) => mapScore(h, qM)), minN);
  const qC = votedMapOf(rows, setOfRows(hits));
  out.C = { ...opinionOfRanked(softRank(hits, (h) => mapScore(h, qC)), minN), vote: qC };
  for (const w of MB_W) out[`MB@${w}`] = opinionOfRanked(softRank(hits, (h) => mapScore(h, qM) + w * agreeOf(gI, rows[Number(h.key)].gPrev)), minN);
  // B3: 文の票（A の行）と遅い鍵の票を β で混ぜる（片方しか無ければその方だけ）
  const slow = slowSetOf(rows, i, c.past, minN);
  for (const beta of B3_BETA) {
    const set: Array<{ j: number; w: number }> = [];
    const aOn = A.covered && A.set.length > 0, sOn = !!slow && slow.length > 0;
    const wa = aOn && sOn ? 1 - beta : 1, ws = aOn && sOn ? beta : 1;
    if (aOn) for (const x of A.set) set.push({ j: x.j, w: wa / A.set.length });
    if (sOn) for (const j of slow!) set.push({ j, w: ws / slow!.length });
    const labelOf = (j: number) => keyLabelOf(rows[j], A.focusOf.has(j) ? A.focusOf.get(j) ?? null : rows[j].focus);
    out[`B3@${beta}`] = { covered: aOn || sOn, key: aOn || sOn ? rankBy(set, labelOf)[0] ?? null : null, set };
  }
  // K3（完全一致の鍵・5件以上・数の多い順・同数は新しい方）。足りない番は A
  for (const [id, gOf] of [["K3prev", (r: ReplayRow) => r.gPrev], ["K3now", (r: ReplayRow) => r.gNow]] as const) {
    const k = k3KeyOf(gOf(me), me.node, me.sub);
    const m = k ? c.past.filter((j) => k3KeyOf(gOf(rows[j]), rows[j].node, rows[j].sub) === k) : [];
    if (m.length >= minN) {
      const set = m.map((j) => ({ j, w: 1 }));
      out[id] = { covered: true, key: rankBy(set, (j) => keyLabelOf(rows[j], rows[j].focus))[0] ?? null, set };
    } else out[id] = { covered: false, key: null, set: [] };
  }
  return out;
}
const mapScore = (h: Pick<NearMapHit, "distance" | "node" | "sub">, q: { node: string | null; sub: string | null }) =>
  1 - h.distance + (q.node && h.node === q.node ? NEAR_MAP_W_NODE : 0) + (q.sub && h.sub === q.sub ? NEAR_MAP_W_SUB : 0);
/** 本番の票の札（nearMoveKeyOf と同じ・重点は渡した物） */
export function keyLabelOf(r: ReplayRow, focus: string | null): string | null {
  if (r.route !== "aix" && r.route !== "reply") return null;
  return nearMoveKeyOf({ key: "", distance: 0, route: r.route, aix: r.aix, picker: r.picker, focus });
}
/** 返信の型の粒の札（記録の act・記録に無い AIX の行はボタン・記録に無い返信の行は数えない） */
export function kindLabelOf(r: ReplayTurn): string | null {
  if (r.frAct) return r.frAct;
  return r.route === "aix" && r.aix && r.aix !== "aix_unknown" ? `aix:${r.aix}` : null;
}
/** ボタンの粒の札（記録の act・記録に無い行は表の一手） */
export function buttonLabelOf(r: ReplayTurn): string | null {
  if (r.frAct) return GRAIN_OF.button(r.frAct);
  if (r.route === "reply") return "reply";
  return r.route === "aix" && r.aix && r.aix !== "aix_unknown" ? `aix:${r.aix}` : null;
}

// ─── 番ごとの予測と正解 ───────────────────────────────────────────────
/** node: ⓪ が言う駅（言わない方法は undefined＝⓪ の駅の数に入れない） */
export type Pred = { covered: boolean; button: string; path: string; kind3: string[]; shape: string | null; node?: string | null };
export type TurnScore = {
  conv: string; group: "fit" | "hold"; atMs: number;
  /** A の束の数（線 0.2 の内・頭 40件）＝本番の digest の「|束の数」と比べる */ aIn?: number;
  truth: { button: string; path: string; kind: string; shape: string | null; node: string | null };
  pred: Record<MethodId, Pred>;
};
const pathOf = (button: string) => (button.startsWith("aix:") ? "aix" : "reply");
/** 本番の digest の「|束の数」（読めなければ null） */
export function prodInBandOf(nop: string | null | undefined): number | null {
  const m = /\|(\d+)\s*$/.exec(String(nop ?? ""));
  return m ? Number(m[1]) : null;
}
/** 本番の束の数と当てはめの A の束の数の比べ（同じ数・当てはめが多い・少ない・差の中央）。本番の digest のある番だけ */
export function inBandFidelityOf(pairs: ReadonlyArray<{ prod: number; replay: number }>): { n: number; same: number; more: number; less: number; medianDiff: number | null } {
  const ds = pairs.map((p) => p.replay - p.prod).sort((a, b) => a - b);
  return { n: ds.length, same: ds.filter((d) => d === 0).length, more: ds.filter((d) => d > 0).length, less: ds.filter((d) => d < 0).length, medianDiff: ds.length ? ds[Math.floor(ds.length / 2)] : null };
}
/** 粒の並びに足りない枠を fill の順で埋める（重ならない・k まで） */
export function fillTo(xs: ReadonlyArray<string>, fill: ReadonlyArray<string>, k: number): string[] {
  const out = xs.slice(0, k);
  for (const f of fill) { if (out.length >= k) break; if (!out.includes(f)) out.push(f); }
  return out;
}
/** A0（引かない）: 候補の全部の番の多さ（ボタン・返信の型・組の型・駅） */
export function priorOf(rows: ReadonlyArray<ReplayTurn>, past: ReadonlyArray<number>): { button: string; kindRank: string[]; shape: string | null; node: string | null } {
  const set = past.map((j) => ({ j, w: 1 }));
  return {
    button: rankBy(set, (j) => buttonLabelOf(rows[j]))[0] ?? "reply",
    kindRank: rankBy(set, (j) => kindLabelOf(rows[j])),
    shape: rankBy(set, (j) => rows[j].shape)[0] ?? null,
    node: rankBy(set, (j) => rows[j].node)[0] ?? null,
  };
}
/** 方法の出力 → 粒の予測（意見の出ない番は fallback の予測） */
export function predOf(rows: ReadonlyArray<ReplayTurn>, m: MethodOut, fallback: Pred): Pred {
  const node = m.vote ? m.vote.node ?? fallback.node ?? null : undefined;
  if (!m.covered || !m.key) return { ...fallback, covered: false, node };
  const button = buttonOfKey(m.key) ?? fallback.button;
  return {
    covered: true, button, path: pathOf(button),
    kind3: fillTo(rankBy(m.set, (j) => kindLabelOf(rows[j])), fallback.kind3, 3),
    shape: rankBy(m.set, (j) => rows[j].shape)[0] ?? fallback.shape,
    node,
  };
}

export type ReplayOpts = { lag: Lag; minN: number; boot: number; seed: number };
export const REPLAY_DEFAULT: ReplayOpts = { lag: "nightly", minN: NEAR_OPINION_MIN_N, boot: 1000, seed: 1229 };
export type EvalPick = { n: number; skipped: Record<string, number> };
/** 比べる番（本線の行・v2 の埋め込みがある・記録の竹内さんの番（scope in・書き手 sure）に結んだ・一手がある） */
export function evalIndexOf(rows: ReadonlyArray<ReplayTurn>, v2: VecList): { idx: number[]; pick: EvalPick } {
  const skipped: Record<string, number> = { notMain: 0, noV2: 0, noLink: 0, outScope: 0, notSure: 0 };
  const idx: number[] = [];
  rows.forEach((r, i) => {
    if (r.turn !== "reply") { skipped.notMain++; return; }
    if (!v2[i]) { skipped.noV2++; return; }
    if (!r.frAct) { skipped.noLink++; return; }
    if (r.frScope !== "in") { skipped.outScope++; return; }
    if (r.frWriter !== "sure") { skipped.notSure++; return; }
    idx.push(i);
  });
  return { idx, pick: { n: idx.length, skipped } };
}

/** 全部の番の当てはめ（純関数）。vecs は行の順・長さ1に直した物 */
export function replayAll(rows: ReadonlyArray<ReplayTurn>, vecs: { v2: VecList; re?: VecList | null; b2?: VecList | null }, o: ReplayOpts = REPLAY_DEFAULT): { scores: TurnScore[]; pick: EvalPick; methods: MethodId[] } {
  const { idx, pick } = evalIndexOf(rows, vecs.v2);
  const pool = rows.map((r) => poolOk(r));
  const order = rows.map((_, j) => j).sort((a, b) => rows[b].atMs - rows[a].atMs || a - b); // 新しい順
  const scores: TurnScore[] = [];
  let methods: MethodId[] = [];
  for (const i of idx) {
    const past = order.filter((j) => pool[j] && eligible(rows, i, j, o.lag));
    const q = vecs.v2[i]!;
    const near = nearList(q, past, vecs.v2, NEAR_MAP_BAND);
    const qRe = vecs.re?.[i] ?? null, qB2 = vecs.b2?.[i] ?? null;
    const nearRe = vecs.re ? (qRe ? nearList(qRe, past, vecs.re, NEAR_MAP_BAND) : []) : null;
    const nearB2 = vecs.b2 ? (qB2 ? nearList(qB2, past, vecs.b2, NEAR_MAP_BAND) : []) : null;
    const run = methodsForTurn({ rows, i, near, nearRe, nearB2, past, minN: o.minN });
    const prior = priorOf(rows, past);
    const fb: Pred = { covered: false, button: prior.button, path: pathOf(prior.button), kind3: prior.kindRank.slice(0, 3), shape: prior.shape, node: prior.node };
    const replyKinds = prior.kindRank.filter((k) => k.startsWith("reply:"));
    const pred: Record<MethodId, Pred> = {
      always_reply: { covered: true, button: "reply", path: "reply", kind3: replyKinds.slice(0, 3), shape: "R" },
      A0: { ...fb, covered: true },
    };
    const predA = predOf(rows, run.A, fb);
    for (const [id, m] of Object.entries(run)) pred[id] = id.startsWith("K3") && !m.covered ? { ...predA, covered: false, node: undefined } : predOf(rows, m, fb);
    if (!methods.length) methods = Object.keys(pred);
    const me = rows[i];
    const truthAct = me.frAct!;
    scores.push({
      conv: me.conv, group: groupOfConv(me.conv), atMs: me.atMs, aIn: run.A.set.length,
      truth: { button: GRAIN_OF.button(truthAct), path: GRAIN_OF.path(truthAct), kind: truthAct, shape: me.shape, node: me.node },
      pred,
    });
  }
  return { scores, pick, methods };
}

// ─── 数える ─────────────────────────────────────────────────────────
export type MethodStats = {
  n: number; cov: number | null;
  /** 一手の一致（ボタンの粒の1位） */ m1: number | null; m1cov: number | null;
  aixN: number; /** AIX の拾い（AIX の番で道が AIX） */ m2: number | null; /** AIX の番の当たり（ボタンまで） */ m2x: number | null;
  replyN: number; /** 返信の番で道が返信 */ replyPath: number | null; /** 返信が正解の番の返信の型の上位3 */ m3: number | null;
  /** 組の型の1位 */ m4: number | null; comboN: number; /** 組（2つ以上）の番の組の当たり */ m4combo: number | null;
  /** ⓪ が言う駅が今の番の駅と同じ（駅のある番） */ m5: number | null; m5n: number;
};
const pct = (a: number, b: number): number | null => (b ? Math.round((a / b) * 1000) / 10 : null);
export function statsOf(xs: ReadonlyArray<TurnScore>, id: MethodId): MethodStats {
  let cov = 0, m1 = 0, m1c = 0, aixN = 0, m2 = 0, m2x = 0, replyN = 0, rp = 0, m3 = 0, m4 = 0, shN = 0, comboN = 0, m4c = 0, m5 = 0, m5n = 0;
  for (const s of xs) {
    const p = s.pred[id];
    if (!p) continue;
    if (p.covered) cov++;
    const ok1 = p.button === s.truth.button;
    if (ok1) m1++;
    if (ok1 && p.covered) m1c++;
    if (s.truth.path === "aix") { aixN++; if (p.path === "aix") m2++; if (ok1) m2x++; }
    else { replyN++; if (p.path === "reply") rp++; if (p.kind3.includes(s.truth.kind)) m3++; }
    if (s.truth.shape) { shN++; if (p.shape === s.truth.shape) m4++; if (s.truth.shape.length >= 2) { comboN++; if (p.shape === s.truth.shape) m4c++; } }
    if (s.truth.node && p.node !== undefined) { m5n++; if (p.node === s.truth.node) m5++; }
  }
  const n = xs.filter((s) => !!s.pred[id]).length;
  return { n, cov: pct(cov, n), m1: pct(m1, n), m1cov: pct(m1c, cov), aixN, m2: pct(m2, aixN), m2x: pct(m2x, aixN), replyN, replyPath: pct(rp, replyN), m3: pct(m3, replyN), m4: pct(m4, shN), comboN, m4combo: pct(m4c, comboN), m5: pct(m5, m5n), m5n };
}
type Metric = "m1" | "m2" | "m3";
const hitOf = (s: TurnScore, id: MethodId, m: Metric): number | null => {
  const p = s.pred[id];
  if (!p) return null;
  if (m === "m1") return p.button === s.truth.button ? 1 : 0;
  if (m === "m2") return s.truth.path === "aix" ? (p.path === "aix" ? 1 : 0) : null;
  return s.truth.path === "reply" ? (p.kind3.includes(s.truth.kind) ? 1 : 0) : null;
};
/** 方法 − A の差（ポイント）と会話で束ねたブートストラップの 95% の幅 */
export function diffCI(xs: ReadonlyArray<TurnScore>, id: MethodId, base: MethodId, m: Metric, B = 1000, seed = 1229): { diff: number | null; lo: number | null; hi: number | null; better: number; worse: number } {
  const byConv = new Map<string, Array<[number, number]>>();
  let better = 0, worse = 0;
  for (const s of xs) {
    const a = hitOf(s, id, m), b = hitOf(s, base, m);
    if (a === null || b === null) continue;
    if (a > b) better++; else if (a < b) worse++;
    const l = byConv.get(s.conv); if (l) l.push([a, b]); else byConv.set(s.conv, [[a, b]]);
  }
  const convs = [...byConv.values()];
  const meanDiff = (cs: ReadonlyArray<Array<[number, number]>>) => { let sa = 0, sb = 0, k = 0; for (const c of cs) for (const [a, b] of c) { sa += a; sb += b; k++; } return k ? ((sa - sb) / k) * 100 : null; };
  const diff = meanDiff(convs);
  if (diff === null || convs.length < 2) return { diff: diff === null ? null : Math.round(diff * 10) / 10, lo: null, hi: null, better, worse };
  const rnd = seededRandom(seed);
  const ds: number[] = [];
  for (let b = 0; b < B; b++) { const pick: Array<Array<[number, number]>> = []; for (let k = 0; k < convs.length; k++) pick.push(convs[Math.floor(rnd() * convs.length)]); const d = meanDiff(pick); if (d !== null) ds.push(d); }
  ds.sort((a, b) => a - b);
  const q = (p: number) => Math.round(ds[Math.min(ds.length - 1, Math.max(0, Math.floor(p * ds.length)))] * 10) / 10;
  return { diff: Math.round(diff * 10) / 10, lo: q(0.025), hi: q(0.975), better, worse };
}
/** 当てはめる組（fit）でパラメータを選ぶ: 返信の型の上位3 が A 以上（悪化0）→ 一手の一致 → AIX の拾いの順。どれも A 以上でなければ上位3 の一番良い物 */
export function chooseOnFit(xs: ReadonlyArray<TurnScore>, family: ReadonlyArray<MethodId>, base: MethodId = "A"): { id: MethodId | null; why: string } {
  const fit = xs.filter((s) => s.group === "fit");
  const b = statsOf(fit, base);
  const st = family.map((id) => ({ id, s: statsOf(fit, id) })).filter((x) => x.s.n > 0);
  if (!st.length) return { id: null, why: "比べる番が無い" };
  const ok = st.filter((x) => (x.s.m3 ?? -1) >= (b.m3 ?? -1));
  const by = (a: { s: MethodStats }, c: { s: MethodStats }) => (c.s.m1 ?? -1) - (a.s.m1 ?? -1) || (c.s.m2 ?? -1) - (a.s.m2 ?? -1);
  if (ok.length) return { id: ok.sort(by)[0].id, why: "返信の型の上位3 が A 以上の中で一手の一致が一番" };
  return { id: st.sort((a, c) => (c.s.m3 ?? -1) - (a.s.m3 ?? -1))[0].id, why: "どれも返信の型の上位3 が A より下＝一番下がらない物" };
}
export const FAMILIES: Readonly<Record<string, MethodId[]>> = {
  B1: B1_W.map((w) => `B1@${w}`), MB: MB_W.map((w) => `MB@${w}`), B3: B3_BETA.map((b) => `B3@${b}`),
};
/** 朝の表に出す順（既定のパラメータ） */
export const TABLE_ORDER: readonly MethodId[] = ["always_reply", "A0", "A", "W0", `B1@${DEFAULT_PARAM.b1}`, "Are", "B2", `B3@${DEFAULT_PARAM.b3}`, "M", "C", `MB@${DEFAULT_PARAM.mb}`, "K3prev", "K3now"];

const f1 = (x: number | null) => (x === null ? "—" : x.toFixed(1));
const sgn = (x: number | null) => (x === null ? "—" : `${x > 0 ? "+" : ""}${x.toFixed(1)}`);
const noteOf = (id: MethodId) => METHOD_NOTE[id.split("@")[0]] ?? id;
/** 表（markdown・数と方法の名前だけ・会話 id は出さない） */
export function tableMd(xs: ReadonlyArray<TurnScore>, ids: ReadonlyArray<MethodId>, o: { title: string; base?: MethodId; boot?: number; seed?: number }): string {
  const base = o.base ?? "A";
  const head = `| 方法 | 番 | 意見の出た番 | 一手の一致 | 出た番の一致 | AIX の拾い | AIX の当たり | 返信の番 | 返信の型の上位3 | 組の型 | 組の番の組 | ⓪ の駅 | 一手 Δ（95%） | 拾い Δ | 上位3 Δ |`;
  const sep = `|${"---|".repeat(15)}`;
  const lines = [`### ${o.title}`, "", head, sep];
  for (const id of ids) {
    const s = statsOf(xs, id);
    if (!s.n) continue;
    const dd = (m: Metric) => { if (id === base) return "（基）"; const c = diffCI(xs, id, base, m, o.boot ?? 1000, o.seed ?? 1229); return c.diff === null ? "—" : `${sgn(c.diff)}（${f1(c.lo)}〜${f1(c.hi)}）`; };
    lines.push(`| ${id}：${noteOf(id)} | ${s.n} | ${f1(s.cov)} | ${f1(s.m1)} | ${f1(s.m1cov)} | ${f1(s.m2)}（${s.aixN}） | ${f1(s.m2x)} | ${f1(s.replyPath)}（${s.replyN}） | ${f1(s.m3)} | ${f1(s.m4)} | ${f1(s.m4combo)}（${s.comboN}） | ${f1(s.m5)}（${s.m5n}） | ${dd("m1")} | ${dd("m2")} | ${dd("m3")} |`);
  }
  return lines.join("\n");
}
/** パラメータの選びの表（当てはめる組で選び、取っておいた組で A と比べる） */
export function chosenMd(xs: ReadonlyArray<TurnScore>): string {
  const hold = xs.filter((s) => s.group === "hold");
  const a = statsOf(hold, "A");
  const lines = ["### 当てはめる組（fit）で選んで取っておいた組（hold）で測る", "", `| 組 | 選んだ物 | 訳 | hold の番 | 一手の一致（A） | AIX の拾い（A） | 返信の型の上位3（A） |`, `|${"---|".repeat(7)}`];
  for (const [fam, ids] of Object.entries(FAMILIES)) {
    const c = chooseOnFit(xs, ids);
    if (!c.id) { lines.push(`| ${fam} | — | ${c.why} | — | — | — | — |`); continue; }
    const s = statsOf(hold, c.id);
    lines.push(`| ${fam} | ${c.id} | ${c.why} | ${s.n} | ${f1(s.m1)}（${f1(a.m1)}） | ${f1(s.m2)}（${f1(a.m2)}） | ${f1(s.m3)}（${f1(a.m3)}） |`);
  }
  return lines.join("\n");
}
