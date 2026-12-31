// app/lib/rag-situation-key.ts — RAG の文書の側の欄（駅・細かい状態）と今の番の鍵を突き合わせ、加点で並べ直す（#2092 (b)・純関数・DB/LLM なし）
//
// 2026-12-30 作業員W1（台帳 #2092 (b)・統括役の OK 12/30 08時台・竹内さんの決め KB 5ba55a96 ④・03c47434）:
//   竹内さん（12/29 23時台・KB 5ba55a96 の context）「AIXMETA はさ、もっと具体的にさ、何が何で何でどういう状況でどういうことかっていうのを具体的にさ、ちゃんと渡すことできてるんかな」
//   ① 形: 順に行う手（問いを作る → 引く → 段階で絞る → 並べ直す → 使う）の「並べ直す」の中の加点だけ。
//      分かれ道は足さない・行を落とさない（b3c18415 の柔らかい形）・合流は今のまま。
//   ② 前提:
//      今の番の鍵＝駅と細かい状態。呼ぶ所が #1890 の nearMapQueryOf（同じ鎖: 駅＝resolveRouteNode・細かい状態＝網 v1＝表の route_node／route_substate と同じ語）で作って q に渡す。
//        このファイルは near-map-key を取り込まない（near-map-key の試験が「取り込むのは入口の2か所だけ」を見ている＝W2 の決まり）。
//      鍵が手元にある所: ブレイン＝地図の駅を求めた後（RAG の後・文を使う前）／書き手・AIX の文の作り＝ブレインの判断の後。前の番の読みで埋めない（G6）。
//      文書の鍵＝その文書が生まれた番の conductor_turn_vectors の route_node・route_substate
//        （返信の手本・AIX の文の手本＝その行の番・ナレッジ＝source_example_id の手本の番）。
//      行と番の結び方: 同じ会話で、送った時刻（sent_at・無ければ created_at）以前の一番新しい番（turn_at）。結べない行は鍵なし＝加点 0。
//        その番のお客様の次の通（next_at）が読めれば、文書の時刻がそれより前の時だけ結ぶ（次の通の後の文書は、表に無い別の番の文書）。
//        next_at の無い・読めない番だけ窓 48時間（仮・ちょうど窓の端を含む）。
//        訳（本番の DB 12/30 08時）: 表は竹内さんの番だけ（1578行・318会話・writer は全部 takeuchi）＝従業員が答えた番の文書は表に無い。
//        窓だけだと、その文書を前の竹内さんの番に結んでしまう。next_at は 1489/1578 行にあり、turn_at より前の物は 0。
//      例外: 鍵の無い番・行は加点 0（今の並び）。呼ばない所は今と1字も同じ。
//   ③ 入れ物: このファイルだけ。呼ぶ所（brain-core・generate-reply・aix-template-generate）とスイッチは、晩の数の後に統括役が決める。
//      重み（同じ駅 +0.05・同じ細かい状態 +0.1）は仮（#1890 の near-map-key と同じ値から）。
//      今の点が今の並びの順に下がっていない行（バケット・重要度などで並べた行）でも、加点の無い行どうしの順は変えない
//      （今の点を「ここまでの一番小さい点」の線に直してから足す）。
//   ④ 言い直し: 文書にも、その文書が生まれた番の駅と細かい状態を持たせ、今の番と同じ駅・同じ細かい状態の文書を少し上へ寄せる（落とさない）。
// テスト: app/lib/__tests__/rag-situation-key.test.ts（実行: npx tsx app/lib/__tests__/rag-situation-key.test.ts）

/** 番・文書の鍵（駅・細かい状態）。無い欄は null（重み 0）。#1890 の NearMapQuery と同じ形 */
export type RagSituationKey = { node: string | null; sub: string | null };
export type RagSituationWeights = Readonly<{ node: number; sub: number }>;
/** 重み（仮・統括役の決め待ち）。#1890 の NEAR_MAP_W_NODE／NEAR_MAP_W_SUB と同じ値から始める */
export const RAG_SITUATION_W: RagSituationWeights = { node: 0.05, sub: 0.1 };
/** 文書と番を結ぶ窓（文書の時刻から前へ・仮） */
export const RAG_DOC_TURN_WINDOW_MS = 48 * 3_600_000;

const clean = (v: unknown): string | null => {
  const s = typeof v === "string" ? v.trim() : "";
  return s ? s : null;
};
const r9 = (x: number) => Math.round(x * 1e9) / 1e9;

/** 表の行（conductor_turn_vectors）の鍵 */
export function ragDocKeyOf(row: { route_node?: string | null; route_substate?: string | null } | null | undefined): RagSituationKey {
  return { node: clean(row?.route_node), sub: clean(row?.route_substate) };
}

/** 鍵に重みの欄が1つでもあるか */
export function ragKeyHasAny(k: RagSituationKey | null | undefined): boolean {
  return !!(k && (k.node || k.sub));
}

export type RagDocRef = { conversation_id?: string | null; sent_at?: string | null; created_at?: string | null };
export type RagTurnRef = { conversation_id?: string | null; turn_at?: string | null; next_at?: string | null };

/** 文書の時刻（送った時刻・無ければ作った時刻）。どちらも読めなければ null */
export function ragDocAtMs(doc: RagDocRef | null | undefined): number | null {
  for (const v of [doc?.sent_at, doc?.created_at]) {
    if (!v) continue;
    const t = Date.parse(String(v));
    if (Number.isFinite(t)) return t;
  }
  return null;
}

/** 文書が生まれた番: 同じ会話で、文書の時刻以前（同じ時刻を含む）の一番新しい番。同じ時刻の番が2つあれば先に渡した方。
 *  その番の next_at（お客様の次の通）が読めれば、文書の時刻がそれより前の時だけ。読めなければ窓の内だけ（ちょうど窓の端を含む）。
 *  一番新しい番が外れたら、それより古い番にはさかのぼらない（古い番の文書ではない）。無ければ null */
export function ragDocTurnOf<T extends RagTurnRef>(doc: RagDocRef | null | undefined, turns: ReadonlyArray<T>, windowMs: number = RAG_DOC_TURN_WINDOW_MS): T | null {
  const conv = clean(doc?.conversation_id);
  const at = ragDocAtMs(doc);
  if (!conv || at === null) return null;
  let best: T | null = null;
  let bestMs = -Infinity;
  for (const t of turns) {
    if (clean(t?.conversation_id) !== conv) continue;
    const ms = Date.parse(String(t?.turn_at ?? ""));
    if (!Number.isFinite(ms) || ms > at) continue;
    if (ms > bestMs) {
      best = t;
      bestMs = ms;
    }
  }
  if (!best) return null;
  const nextMs = Date.parse(String(best.next_at ?? ""));
  if (Number.isFinite(nextMs)) return at < nextMs ? best : null;
  return at - bestMs <= windowMs ? best : null;
}

/** 文書の鍵（結べた番の表の行から）。結べなければ null */
export function ragDocKeyFor<T extends RagTurnRef & { route_node?: string | null; route_substate?: string | null }>(
  doc: RagDocRef | null | undefined, turns: ReadonlyArray<T>, windowMs: number = RAG_DOC_TURN_WINDOW_MS,
): RagSituationKey | null {
  const t = ragDocTurnOf(doc, turns, windowMs);
  return t ? ragDocKeyOf(t) : null;
}

export type RagSituationCredit = { credit: number; node: boolean; sub: boolean };
/** 加点: 同じ駅 +w.node・同じ細かい状態 +w.sub（どちらかの側が null の欄は 0） */
export function ragSituationCredit(doc: RagSituationKey | null | undefined, q: RagSituationKey | null | undefined, w: RagSituationWeights = RAG_SITUATION_W): RagSituationCredit {
  const node = !!(q?.node && doc?.node && doc.node === q.node);
  const sub = !!(q?.sub && doc?.sub && doc.sub === q.sub);
  return { credit: r9((node ? w.node : 0) + (sub ? w.sub : 0)), node, sub };
}

export type RagRerankOpts<T> = {
  /** 今の点（大きいほど前）。今の並びの順に下がっていなくてもよい（ここまでの一番小さい点の線に直してから足す） */
  scoreOf: (r: T, i: number) => number;
  /** 文書の鍵（結べない行は null） */
  keyOf: (r: T, i: number) => RagSituationKey | null | undefined;
  /** 今の番の鍵（null か欄が無ければ今の並びのまま） */
  q: RagSituationKey | null | undefined;
  /** 上位いくつで切るか（無ければ全部） */
  k?: number;
  w?: RagSituationWeights;
};
export type RagRerankResult<T> = {
  rows: T[];
  /** 加点のあった行の数（全部の行で） */
  credited: number;
  /** 上位 k の中で、今の並びと位置が替わった数 */
  moved: number;
  /** 上位 k に外から入った行の数 */
  entered: number;
};

/** 今の点＋加点で並べ直す。加点の無い行どうしは今の順のまま・同じ点は今の順・上位 k で切る。今の番の鍵が無ければ今の並びのまま */
export function rerankBySituation<T>(rows: ReadonlyArray<T>, o: RagRerankOpts<T>): RagRerankResult<T> {
  const k = o.k === undefined ? rows.length : Math.max(0, Math.floor(o.k));
  if (!ragKeyHasAny(o.q)) return { rows: rows.slice(0, k), credited: 0, moved: 0, entered: 0 };
  const raw = rows.map((r, i) => o.scoreOf(r, i));
  // 頭の点が読めない行は、最初に読める点と同じ線に置く（今の順で前のまま）。読める点が1つも無ければ 0
  let floor = raw.find((s) => Number.isFinite(s)) ?? 0;
  let credited = 0;
  const items = rows.map((r, i) => {
    if (Number.isFinite(raw[i])) floor = Math.min(floor, raw[i]);
    const c = ragSituationCredit(o.keyOf(r, i) ?? null, o.q, o.w).credit;
    if (c > 0) credited++;
    return { r, i, s: r9(floor + c) };
  });
  items.sort((a, b) => b.s - a.s || a.i - b.i);
  const top = items.slice(0, k);
  return {
    rows: top.map((x) => x.r),
    credited,
    moved: top.filter((x, p) => x.i !== p).length,
    entered: top.filter((x) => x.i >= k).length,
  };
}
