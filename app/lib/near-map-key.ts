// app/lib/near-map-key.ts — 入口の意見の近い番を、地図（駅・細かい状態）の重みで並べ直す（#1890 A・純関数・DB/LLM なし）
//
// 2026-12-28 作業員W2（台帳 #1890・統括役の決め 12/28「A と B を1つの正本で作る・C は後の別の行」・竹内さん KB 181aad1b／12f57af9／67392bcb）:
//   ① 形: 順に行う手の1つ（入口の意見の読み→材料の1行）の中の「近い番の並べ方」だけを替える。分かれ道・合流は足さない。
//   ② 前提: 入口の意見は今、状況の文の近さだけで竹内さんの近い番を引き（線 0.2・40件）、多数の一手を材料の1行にする（conductor-near-opinion-server）。
//      今の番の駅は先読み（brain-core の材料の初め・mpf.register）の時にはまだ無い（お客様の段階・台帳・発言の型が揃うのは受け取りの所）＝並べ替えは受け取りの所。
//      表の行の駅（route_node）は scripts/lib/route-locate-at（locateApplyRoute＝resolveRouteNode と同じ鎖）、細かい状態（route_substate）は LLM の札＋網 v2（#1941／#1961・12/27 から・下の 12/30 の注）。
//      今の番も同じ関数で作る（駅＝resolveRouteNode・細かい状態＝表の作りと同じお客様の束に matchSubstateOf(…, { ROUTE_SUBSTATE_NET_V2: "on" })＝env を見ない網 v2・12/30 から）。
//      例外: 駅・細かい状態が無い番はその重みが 0（中立）＝文の近さだけで並ぶ（前回の読みで埋めない・G6）。列が読めない時は今の答えのまま。
//   ③ 入れ物: 先読みは行の駅と細かい状態を軽く読むだけ（引く数 80・線 0.3・列の読み1回）。受け取りは計算だけ（nearOpinionAtTake）。
//      brain-core は受け取りの1行だけ（if・try を足さない・その1行にも ?. ?? を置かない＝brain-core-flow-budget の文と分かれ道の上限・#1888）。列・DDL は足さない。
//   ④ 言い直し: 近い竹内さんの番を「文の近さ＋0.05×同じ駅＋0.1×同じ細かい状態」の点で並べ（絞らない・重みで寄せる＝b3c18415 の柔らかい形）、
//      上位 40件の多数の一手を入口の意見にする（5件以上・割合 0.8 以上の線は今と同じ）。決めるのはブレイン（意見の1行のまま）。
//   測った数（12/28・LLM 0・表の竹内さんの番・手元の台本）: 後の半分で一手の当たり 文だけ 54.3% → 55.6%（良く 27・悪く 19）、
//      意見の出る番 15.2% → 15.5%・出た時の当たり 73.6% → 76.3%。AIX-META の状況の欄（意図・気持ち・買う合図）と前回の読みは鍵に入れない（引く鍵では効かなかった・#1890 の行）。
//   切替（段で読む・既定 off＝今と1字も同じ）:
//     NEAR_MAP_KEY_RECORD＝記録だけ（先読みが 80件・0.3 で引いて列を読み、受け取りが並べ替えの答えをログの1行に・材料は今のまま）
//     NEAR_MAP_KEY＝使う（並べ替えた意見を材料の1行に・記録の1行も出す）。
//     どちらも off の番も、先読みの時間（trace.tookMs）だけはログの1行（brain:near-map）に出す＝on と off の時間の中央と最大を同じ1行で比べる。
//   試験の届きの門の印（統括役の決め 12/28 午後）: 使う段で材料の1行が今の1行と替わった番だけ material_marks.near_map_key＝1（SWITCH_TARGET_MARK.NEAR_MAP_KEY と同じ名）。
//     brain-core は受け取りの1行で materialMarks を渡すだけ（印の1行を足すと文が1つ増え flow-budget の上限を越える＝tsc の TS2563）。trace.mark にも同じ印（nearMapMarksOf で読む）。
//     off・記録だけ・時間切れ・列が読めない・1行が同じ番は届きの印を書かない（下の持つの印は別）。
//   持つの印（2026-12-30 作業員W2・#1890 の次の手・統括役の決め 12/30 9時台「NEAR_MAP_KEY の分母を「状態を持つ番」に締める」・段上げの前に）:
//     使う段で近い番の意見が時間内に来て、今の番に網 v2 の細かい状態がある番だけ material_marks.near_map_sub＝1（1行が替わったかに依らない＝連携の地図 read.substate_near の分母）。
//     列が読めない番・並べ替えの途中で投げた番にも付く（届かない番として分母に見える）。off・記録だけ・時間切れ・map 無し・細かい状態の無い番（駅だけ）は書かない。
//   分からない所（残す）: 線 0.2〜0.3 の返信の番は約束の文の読み（isPromiseText）をしない＝重点は表の focus のまま（返信の種類の多数だけに効く・道と AIX の種類には効かない）。
//     竹内さんの実際の文は、並べ替えた意見の手本が今の意見の手本と同じ番の時だけ添える（先読みの時に今の番の駅が無い＝並べ替えた手本の文を先に読めない）。
// 2026-12-30 作業員W2（台帳 #1890・統括役 12/30 8時台の決め「nearMapQueryOf を v2 固定（{ ROUTE_SUBSTATE_NET_V2: "on" }）に替えて OK です。表（LLM 806・v2 772・v1 0）に一番近いのが v2 なので、そろえます」）:
//   見つけた食い違い: 表の route_substate は 12/27 から LLM の札と網 v2（scripts/lib/turn-substate-src の substateNetV2Of・LLM の札が無い行）＝網 v1 の行は 0（12/30）。
//     今の番だけ網 v1（{}）で作っていた＝「同じ細かい状態 +0.1」を違う網どうしで比べていた（nmk1890s の7問: v1 は状態あり 0/7・v2 は 1/7）。
//   直し: 今の番の網を v2 固定（env を見ない＝ROUTE_SUBSTATE_NET_V2 の段や env では変わらない）。今の番は LLM を呼ばない（受け取りは計算だけ）＝表の LLM の札が無い行と同じ網。
//   NEAR_MAP_KEY・NEAR_MAP_KEY_RECORD が off の番（答えに map が無い）はこの関数を呼ばない＝材料と meta は1字も同じ（試験が止める）。本番は両方 off。
// テスト: app/lib/__tests__/near-map-key.test.ts
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { nearOpinion, nearOpinionLine, nearOpinionReadLine, nearOpinionDigest, nearMoveKeyOf, NEAR_OPINION_BAND, NEAR_OPINION_MIN_SHARE, type NearOpinion, type NearTurnRow } from "./conductor-near-opinion";
import { resolveRouteNode, type ApplyRouteSignals } from "./apply-route-map";
import { matchSubstateOf } from "./turn-aims-after";

type Env = Record<string, string | undefined>;
const ENV0 = (): Env => (typeof process !== "undefined" ? process.env : {});

/** 地図の段で引く線（文の近さの距離）と件数（RPC の match_count） */
export const NEAR_MAP_BAND = 0.3;
export const NEAR_MAP_FETCH = 80;
/** 並べ替えた後に意見を数える件数（今の 40件と同じ） */
export const NEAR_MAP_TOP = 40;
/** 重み（統括役の決め 12/28: 点 = 文の近さ ＋ 0.05×[同じ駅] ＋ 0.1×[同じ細かい状態]） */
export const NEAR_MAP_W_NODE = 0.05;
export const NEAR_MAP_W_SUB = 0.1;
/** 今の形の引き（線 0.2・40件）。地図の段でも文の側（今の意見）はこの数だけ使う（RPC の答えは距離の順＝線 0.2 の内の頭 40件が今の答えと同じ） */
export const NEAR_TEXT_FETCH = 40;
/** お客様の束の通の数（表の作り turn-backdata.burstBefore と同じ 12通まで） */
export const NEAR_MAP_BURST_MAX = 12;
export const NEAR_MAP_LOG_TAG = "brain:near-map";
/** 試験の届きの門の印（material_marks の欄の名・scripts/lib/exam-snapshot-need の SWITCH_TARGET_MARK.NEAR_MAP_KEY と同じ）。使う段で材料の1行が替わった番だけ 1 */
export const NEAR_MAP_MARK = "near_map_key";
/** 持つの印（material_marks の欄の名・連携の地図 read.substate_near の分母 NEAR_SUB_DENOM が読む字と同じ）。使う段で今の番に網 v2 の細かい状態がある番だけ 1 */
export const NEAR_MAP_SUB_MARK = "near_map_sub";

export type NearMapMode = "off" | "record" | "use";
/** 使う（並べ替えた意見を材料に）。既定 off */
export const nearMapKeyOn = (env: Env = ENV0()): boolean => stagedOn("NEAR_MAP_KEY", env, STAGE_OFF);
/** 記録だけ（並べ替えの答えをログに・材料は今のまま）。既定 off */
export const nearMapKeyRecordOn = (env: Env = ENV0()): boolean => stagedOn("NEAR_MAP_KEY_RECORD", env, STAGE_OFF);
/** 先読みが読む段（use が record より強い）。先読みの初めに1回だけ読み、受け取りは答えの map.mode で同じ段を読む */
export function nearMapReadMode(env: Env = ENV0()): NearMapMode {
  return nearMapKeyOn(env) ? "use" : nearMapKeyRecordOn(env) ? "record" : "off";
}

/** 地図の鍵の行（入口の意見の近い番＋表の行の駅と細かい状態） */
export type NearMapHit = NearTurnRow & { node: string | null; sub: string | null };
/** 先読みが受け取りに渡す物（DB の読みは先読みで済ませる・受け取りは計算だけ） */
export type NearMapPack = {
  mode: "record" | "use";
  /** 線 0.3 の内の近い番（今の番より前・返信か AIX・距離の順） */
  hits: NearMapHit[];
  /** 行の駅と細かい状態の列が読めたか（読めない・0行の時は false＝受け取りは今の答えのまま） */
  colsOk: boolean;
  /** 今の意見の手本の番の、伏せ済みの竹内さんの実際の文（並べ替えた手本が同じ番の時だけ使う） */
  exemplarText: { key: string; text: string } | null;
  /** 近い返信の番の型の1行（CONDUCTOR_NEAR_ANATOMY・返信の意見の時だけ足す＝今と同じ） */
  anatomyLine: string;
  minShare: number;
};
/** 先読みの記録の入れ物（brain-core の mpNearTrace と同じ物・mapMode と tookMs は先読みが書く・mark は受け取りが使う段で書く＝試験の届きの門の印） */
export type NearMapTrace = { stage?: string; ms?: Record<string, number>; end?: string; read?: string; mapMode?: NearMapMode; tookMs?: number; mark?: number };
/** 受け取る答えの形（conductor-near-opinion-server の NearOpinionResult） */
export type NearTakeResult = { op: NearOpinion | null; line: string; inBand: number; map?: NearMapPack };
/** 受け取りの所で手元にある物（brain-core の customerState・brainLedger.facts・routeTypeNow・typedMessages）。
 *  brain-core は state に customerState をそのまま渡す（?. ?? を brain-core に置かない）。stage／searching を直に渡した時はそちらが先 */
export type NearMapCtx = {
  state?: { stage?: ApplyRouteSignals["stage"] | null; searching?: ApplyRouteSignals["searching"] } | null;
  stage?: ApplyRouteSignals["stage"] | null;
  searching?: ApplyRouteSignals["searching"];
  ledger?: ApplyRouteSignals["ledger"];
  routeType?: ApplyRouteSignals["routeType"];
  conversationId?: string | null;
  /** 新しい順の会話の通（brain-core の typedMessages） */
  messages?: ReadonlyArray<{ sender: string; text: string | null }> | null;
};
export type NearMapQuery = { node: string | null; sub: string | null };
export type NearMapRanked = NearMapHit & { d0: number; score: number };

/** RPC の答え（距離の順）から今の形の答え（線 0.2・頭 40件）を取り出す */
export function nearTextHitsOf<T extends { distance: number }>(hits: ReadonlyArray<T>): T[] {
  return hits.filter((h) => h.distance <= NEAR_OPINION_BAND).slice(0, NEAR_TEXT_FETCH);
}

/** お客様の束（新しい順の通の頭から続くお客様の通・12通まで・時刻順）。表の作り（turn-backdata.burstBefore）と同じ取り方 */
export function nearMapBurstOf(newestFirst: ReadonlyArray<{ sender: string; text: string | null }> | null | undefined): string[] {
  const out: string[] = [];
  for (const m of newestFirst ?? []) {
    if (out.length >= NEAR_MAP_BURST_MAX || m?.sender !== "customer") break;
    out.unshift(String(m.text ?? ""));
  }
  return out;
}

/** 今の番の鍵（駅・細かい状態）。駅は resolveRouteNode（表の route_node と同じ鎖）・細かい状態は網 v2 固定（表の route_substate の LLM の札が無い行と同じ網・env を見ない・12/30 から）。無ければ null＝重み 0 */
export function nearMapQueryOf(ctx: NearMapCtx): NearMapQuery {
  let node: string | null = null, sub: string | null = null;
  try { node = resolveRouteNode({ stage: ctx.stage ?? ctx.state?.stage ?? null, searching: ctx.searching ?? ctx.state?.searching ?? null, ledger: ctx.ledger ?? null, routeType: ctx.routeType ?? null }).node ?? null; } catch { node = null; }
  try { const b = nearMapBurstOf(ctx.messages); sub = b.length ? matchSubstateOf(b.join("\n"), { ROUTE_SUBSTATE_NET_V2: "on" })?.id ?? null : null; } catch { sub = null; }
  return { node, sub };
}

const r9 = (x: number) => Math.round(x * 1e9) / 1e9;
/** 点 = (1 − 距離) ＋ 0.05×[同じ駅] ＋ 0.1×[同じ細かい状態]（今の番か行のどちらかが null の欄は 0） */
export function nearMapScore(h: Pick<NearMapHit, "distance" | "node" | "sub">, q: NearMapQuery): number {
  return r9(1 - h.distance + (q.node && h.node === q.node ? NEAR_MAP_W_NODE : 0) + (q.sub && h.sub === q.sub ? NEAR_MAP_W_SUB : 0));
}
/** 線 0.3 の内を点の高い順に（同じ点は近い順・鍵の順）上位 40件 */
export function nearMapRank(hits: ReadonlyArray<NearMapHit>, q: NearMapQuery): NearMapRanked[] {
  return hits.filter((h) => Number.isFinite(h.distance) && h.distance <= NEAR_MAP_BAND)
    .map((h) => ({ ...h, d0: h.distance, score: nearMapScore(h, q) }))
    .sort((a, b) => b.score - a.score || a.d0 - b.d0 || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .slice(0, NEAR_MAP_TOP);
}

/** その番が意見の一手の組か（手本の選び直しの確かめ）。上位2つの形は1つ目の一手の鍵・AIX はボタン・返信は種類（種類が無い意見は返信なら何でも） */
export function nearSameGroup(op: NearOpinion, r: NearTurnRow): boolean {
  if (op.top2) return !!op.top2.top[0] && nearMoveKeyOf(r) === op.top2.top[0].key;
  if (op.move === "AIX") return r.route === "aix" && (r.aix ?? "aix_unknown") === op.aix;
  return r.route === "reply" && (!op.replyFocus || r.focus === op.replyFocus);
}

/** 並べ替えた近い番の意見（nearOpinion を順位の通りに使う＝距離の代わりに 1−点・線は付けない・5件以上と割合の線は今と同じ）。
 *  preferKey: その番が同じ一手の組の中にあれば手本にする（竹内さんの文がある番＝今の意見の手本） */
export function nearMapOpinion(ranked: ReadonlyArray<NearMapRanked>, o: { minShare?: number; preferKey?: string | null; top2?: boolean } = {}): NearOpinion | null {
  const rows: NearTurnRow[] = ranked.map((h) => ({ key: h.key, distance: r9(1 - h.score), route: h.route, aix: h.aix, picker: h.picker ?? null, situation: h.situation ?? null, focus: h.focus ?? null }));
  const op = nearOpinion(rows, { band: Infinity, minShare: o.minShare ?? NEAR_OPINION_MIN_SHARE, ...(o.top2 === undefined ? {} : { top2: o.top2 }) });
  if (!op || !o.preferKey) return op;
  const pref = rows.find((x) => x.key === o.preferKey);
  if (!pref || !nearSameGroup(op, pref)) return op;
  if (op.top2) return { ...op, exemplar: pref, top2: { ...op.top2, top: op.top2.top.map((m, i) => (i === 0 ? { ...m, exemplar: pref } : m)) } };
  return { ...op, exemplar: pref };
}

const numOrNull = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? Math.round(x) : null);

/**
 * 受け取りの所（brain-core の mpf.take("nearOpinion") の1行）: 答えをそのまま返すか、地図の重みで並べ直した意見に替える。計算だけ（DB・LLM を呼ばない）。
 *   off（答えに map が無い・時間切れ・空）: r をそのまま（同じ物）返す。ログは先読みの時間の1行だけ（数と id だけ）。
 *   record: r をそのまま返し、並べ替えた意見の符号（was／now）をログに。
 *   use: 並べ替えた意見の1行を材料に（trace.read も同じ意見の読む側の1行に・意見が無ければ消す）。列が読めない時と例外の時は r のまま。
 *   use で今の番に細かい状態がある番は、列の読みと並べ替えの前に持つの印（NEAR_MAP_SUB_MARK）を marks に書く（届いたかは届きの印 NEAR_MAP_MARK）。
 */
export function nearOpinionAtTake<R extends NearTakeResult>(r: R | null, ctx: NearMapCtx, trace?: NearMapTrace | null, o: { log?: (line: string) => void; marks?: Record<string, number> | null } = {}): R | null {
  const log = o.log ?? ((s: string) => console.log(s));
  const base = { tag: NEAR_MAP_LOG_TAG, conversationId: ctx?.conversationId ?? null, tookMs: numOrNull(trace?.tookMs) };
  const pack = r ? r.map : undefined;
  if (!r || !pack) {
    try { log(JSON.stringify({ ...base, mode: trace?.mapMode ?? "off", timeout: r === null, ...(r === null ? { end: trace?.end ?? null } : {}) })); } catch { /* 記録だけ */ }
    return r;
  }
  try {
    const q = nearMapQueryOf(ctx);
    if (pack.mode === "use" && q.sub && o.marks) o.marks[NEAR_MAP_SUB_MARK] = 1; // 持つの印（分母）: 列の読み・並べ替えより前に書く＝届かない番も分母に見える
    const was = nearOpinionDigest(r.op);
    if (!pack.colsOk) {
      log(JSON.stringify({ ...base, mode: pack.mode, timeout: false, why: "cols", hits: pack.hits.length, node: q.node, sub: q.sub, was }));
      return r;
    }
    const ranked = nearMapRank(pack.hits, q);
    const op = nearMapOpinion(ranked, { minShare: pack.minShare, preferKey: pack.exemplarText?.key ?? r.op?.exemplar?.key ?? null });
    const now = nearOpinionDigest(op);
    log(JSON.stringify({
      ...base, mode: pack.mode, timeout: false, hits: pack.hits.length, ranked: ranked.length, node: q.node, sub: q.sub,
      sameNode: q.node ? ranked.filter((h) => h.node === q.node).length : 0, sameSub: q.sub ? ranked.filter((h) => h.sub === q.sub).length : 0,
      was, now, moved: was !== now,
    }));
    if (pack.mode !== "use") return r;
    const tText = pack.exemplarText && op && op.exemplar.key === pack.exemplarText.key ? pack.exemplarText.text : null;
    const line0 = nearOpinionLine(op, tText);
    const line = pack.anatomyLine && op?.move === "返信" && line0 ? `${line0}\n${pack.anatomyLine}` : line0;
    const changed = line !== r.line;
    if (trace) {
      let read = "";
      try { read = line ? nearOpinionReadLine(op) : ""; } catch { read = ""; }
      if (read) trace.read = read; else delete trace.read;
      if (changed) trace.mark = 1; else delete trace.mark; // 試験の届きの門の印（材料の1行が替わった番だけ・nearMapMarksOf が読む）
    }
    if (changed && o.marks) o.marks[NEAR_MAP_MARK] = 1; // brain-core の materialMarks（受け取りの1行が渡す）に同じ印＝試験の届きの門（SWITCH_TARGET_MARK.NEAR_MAP_KEY）
    return { ...r, op, line, inBand: ranked.length };
  } catch {
    return r;
  }
}

/** trace の印を material_marks の欄の形で読む（試験・記録用。brain-core へは受け取りの1行の marks で直に書く）。印の無い番は空の物＝off・記録だけ・時間切れ・1行が今と同じ番 */
export function nearMapMarksOf(trace: NearMapTrace | null | undefined): Record<string, number> {
  const m = trace?.mark;
  return typeof m === "number" && Number.isFinite(m) && m > 0 ? { [NEAR_MAP_MARK]: m } : {};
}
