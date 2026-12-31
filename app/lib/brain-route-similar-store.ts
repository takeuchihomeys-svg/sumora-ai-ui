// app/lib/brain-route-similar-store.ts — 判断する道の似た番の行の置き場（同じ処理の中だけ・会話と番の時刻で引く・2分で消す・LLM 0・DB 0・台帳 #2003 L2 の3段目）
//
// 2026-12-30 夜 作業員W1（台帳 #2003 L2・統括役 12/30 19時台の決め「(B) は b1 で作ってください（今ある読みに、on の時だけ later と turn_at を足す・読みを2本にしない）」
//   「地図の段が off の番には効かせないでください（地図の段が on の番だけ）。引きを2つにしない・DB の読みを増やさないため」）:
//   理解の書面（私の要約）:
//   ① 形: 合流。入口の意見の読み（conductor-near-opinion-server・地図の段＝NEAR_MAP_KEY_RECORD／NEAR_MAP_KEY の時だけ列を読む）が、線 0.3 の近い竹内さんの番の
//      駅と次の駅の札を1回の列の読みで持ってくる → ここに置く → 同じ番の地図の文（brain-core の地図の材料・brain-read-first の ② の読みの駅の地図の行）が
//      値 routeFitSimilar として受け取る → route-map-extras が判断する道の候補の頭1 にする。
//   ② 前提: 置くのは BRAIN_ROUTE_FIT が on で地図の段が on の番だけ（書くのは入口の意見の読み・ここは書かれた物を返すだけ）。数える番の時刻は今の番の
//      お客様の発言の時刻（入口の意見の turnAt＝typedMessages[0].created_at）。例外: 入口の意見が時計に負けた番・列の読みが落ちた番は置かれない＝木の頭だけ
//      （off と同じ）。置いた後2分で消す（同じ番の2回目の地図の行＝brain-read-first も読めるように1回で消さない）。
//   ③ 入れ物: 同じ処理の中の Map（会話|番の時刻 → 行と時刻）。別の処理・別の番には渡らない（鍵に番の時刻を入れる）。数は 200 まで（古い物から消す）。
//   ④ 言い直し: 近い番の読みをもう1本作らず、今ある列の読みに later を足した答えを、地図の文まで運ぶ入れ物。
// 2026-12-30 20時台 作業員W1（統括役 20時台の答え）:
//   - 札は数える番の時刻より前に分かった物だけ置く（後から分かった次の駅は置く時に消す＝似た番の値に入らない・頭の数え方は今と同じ・型 T14）
//   - 列の読みを今の形で読み直した番（later つきの読みが誤りで落ちた番）の目印も同じ鍵で置き、brain-core が地図の材料を引く時に
//     材料の印 near_map_cols_reread＝1 を書く（今夜の数えで何番に起きたかを出す・読み直しの有無で答えは変えない）
// 2026-12-31 2時台 作業員W1（統括役 12/30 20時台の頼み・名前は 21時台の決め「off でも URL が変わる所に、戻すスイッチを1つ…既定は on（今の 68b6d3940 の形）。off の時は、
//   前の URL（later・turn_at なし）で読む。その時は BRAIN_ROUTE_FIT が on でも置き場に置かない」）: NEAR_MAP_COLS_LATER_READ（段で読む・既定 on）。
//   off の番は入口の意見の地図の段の列を前の URL（NEAR_MAP_COLS）で読み、later つきで読めた事にならない＝置かない・読み直しも目印も無い（68b6d3940 の前と同じ）。
//   on（既定）は今の形のまま。名前は呼び出しに直書き（関所 stage-coverage が数える）。brain-core は変えない
// テスト: app/lib/__tests__/brain-route-similar-store.test.ts
import { brainRouteSimilarRowOf, type BrainRouteSimilarRow, type BrainRouteSimilarSet } from "./brain-route-fit";
import { stagedOnGlobal } from "./staged-global";

/** 置いてから読める時間（同じ番の地図の文は数秒で読む・brain-read-first の2回目の読みも入る長さ） */
export const BRAIN_ROUTE_SIMILAR_TTL_MS = 120_000;
/** 置き場の数の上限（同時に回る番の数より十分大きい・古い物から消す） */
export const BRAIN_ROUTE_SIMILAR_MAX = 200;
/** 列の読みを今の形で読み直した番の材料の印（記録だけ） */
export const NEAR_MAP_COLS_REREAD_MARK = "near_map_cols_reread";
/** 戻すスイッチ（段で読む・既定 on＝地図の段の番の列は turn_at・later つきで読む。off は前の URL で読み、置き場に置かない） */
export const nearMapColsLaterReadOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean =>
  stagedOnGlobal("NEAR_MAP_COLS_LATER_READ", env, { kind: "all" });

type Entry = { putAt: number; set: BrainRouteSimilarSet };
const store = new Map<string, Entry>();
/** 読み直した番の目印（鍵 → 置いた時刻） */
const reread = new Map<string, number>();
const keyOf = (conversationId: string, turnAt: string) => `${conversationId}|${turnAt}`;

/** 入口の意見の地図の段の行（今の番より前・返信か AIX の番・RPC の時刻）と列の読み（駅・次の駅の札）→ 似た番の行（純関数・列の無い行は駅なし＝数えない） */
export function brainRouteSimilarRowsOf(
  hits: ReadonlyArray<{ source_key: string; turn_at?: string | null }>,
  cols: ReadonlyMap<string, { node: string | null; later?: unknown }>,
): BrainRouteSimilarRow[] {
  return hits.map((h) => {
    const c = cols.get(h.source_key);
    return brainRouteSimilarRowOf({ route_node: c?.node ?? null, turn_at: h.turn_at ?? null, later: c?.later });
  });
}

function pruneMap<V>(m: Map<string, V>, putAtOf: (v: V) => number, nowMs: number): void {
  for (const [k, v] of m) if (!(nowMs - putAtOf(v) <= BRAIN_ROUTE_SIMILAR_TTL_MS)) m.delete(k);
  while (m.size > BRAIN_ROUTE_SIMILAR_MAX) {
    const first = m.keys().next();
    if (first.done) break;
    m.delete(first.value);
  }
}
const atOf = (conversationId: string | null | undefined, turnAt: string | null | undefined): { k: string; atMs: number } | null => {
  const atMs = typeof turnAt === "string" ? Date.parse(turnAt) : Number.NaN;
  return conversationId && turnAt && Number.isFinite(atMs) ? { k: keyOf(conversationId, turnAt), atMs } : null;
};

/**
 * 置く（入口の意見の読みが呼ぶ）。会話か番の時刻が読めない時は置かない。行は写して持つ（渡した配列を後で変えても変わらない）。
 * 次の駅の札は数える番の時刻（atMs）より前に分かった物だけ残す（後から分かった物は次の駅・時刻とも null＝似た番の値に入らない）
 */
export function putBrainRouteSimilar(conversationId: string | null | undefined, turnAt: string | null | undefined, rows: ReadonlyArray<BrainRouteSimilarRow>, nowMs: number = Date.now()): void {
  const a = atOf(conversationId, turnAt);
  if (!a) return;
  store.delete(a.k); // 置き直しは新しい物として後ろへ（古い物から消す順を守る）
  const known = (r: BrainRouteSimilarRow) => r.next !== null && r.nextAtMs !== null && r.nextAtMs < a.atMs;
  store.set(a.k, { putAt: nowMs, set: { rows: rows.map((r) => (known(r) ? { ...r } : { ...r, next: null, nextAtMs: null })), atMs: a.atMs } });
  pruneMap(store, (e) => e.putAt, nowMs);
}

/** 列の読みを今の形で読み直した番の目印を置く（入口の意見の読みが呼ぶ・会話か番の時刻が読めない時は置かない） */
export function markBrainRouteSimilarReread(conversationId: string | null | undefined, turnAt: string | null | undefined, nowMs: number = Date.now()): void {
  const a = atOf(conversationId, turnAt);
  if (!a) return;
  reread.delete(a.k);
  reread.set(a.k, nowMs);
  pruneMap(reread, (t) => t, nowMs);
}

/**
 * 読む（brain-read-first が今ある値として渡すだけ）。turn は今の番の最後の発言（typedMessages[0]・無い番は null）。
 * 置かれていない・2分を過ぎた・会話や時刻が読めない番は null（地図の文は木の頭だけ＝off と同じ）
 */
export function brainRouteSimilarFor(conversationId: string | null | undefined, turn: { created_at?: string | null } | null | undefined, nowMs: number = Date.now()): BrainRouteSimilarSet | null {
  const turnAt = turn?.created_at;
  if (!conversationId || !turnAt) return null;
  const e = store.get(keyOf(conversationId, turnAt));
  if (!e) return null;
  if (!(nowMs - e.putAt <= BRAIN_ROUTE_SIMILAR_TTL_MS)) { store.delete(keyOf(conversationId, turnAt)); return null; }
  return e.set;
}

/**
 * brain-core の地図の材料の値（読むのは brainRouteSimilarFor と同じ）。その番に読み直しの目印があれば渡された材料の印に
 * near_map_cols_reread＝1 を書くだけ（印を読まない・答えは変えない）
 */
export function brainRouteSimilarTake(conversationId: string | null | undefined, turn: { created_at?: string | null } | null | undefined, marks: Record<string, number> | null | undefined, nowMs: number = Date.now()): BrainRouteSimilarSet | null {
  const turnAt = turn?.created_at;
  const t = conversationId && turnAt ? reread.get(keyOf(conversationId, turnAt)) : undefined;
  if (marks && t !== undefined && nowMs - t <= BRAIN_ROUTE_SIMILAR_TTL_MS) marks[NEAR_MAP_COLS_REREAD_MARK] = 1;
  return brainRouteSimilarFor(conversationId, turn, nowMs);
}

/** 試験だけ: 置き場を空にする・数を見る */
export const brainRouteSimilarStoreForTest = {
  clear: (): void => { store.clear(); reread.clear(); },
  size: (): number => store.size,
  rereadSize: (): number => reread.size,
};
