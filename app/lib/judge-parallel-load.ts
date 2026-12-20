// app/lib/judge-parallel-load.ts — /api/property-brain/judge の材料の読みを並べる＋同じお客様の材料を短く持つ（JUDGE_PARALLEL_LOAD・既定 off）
//
// 2026-12-20 作業員W2（統括役の頼み・竹内さん「今もかなり重くて詰まることも結構ある」）:
//   実測（Vercel のログ 29件）: judge はサーバーの中だけで 4.4〜8.9秒（画像を読まない回でも）。拡張の 1件の判定 p50 8.7秒・p95 21秒。
//   原因: お客様ごとの材料（見積の利益・割引・こだわりの倍率・新着の学び・重みの版・決め手・提案の範囲・反応・送った物件の像・地図）を
//   1本ずつ順番に await していた（合計＝足し算）。互いに関係しない物は同時に読む（合計＝一番遅い物）。
//   依存のある物だけ順に: 利益→(無ければ)見積の本文の割引／決め手→提案の範囲／地図を作る→地図を読む。
//   同じお客様・同じ条件の行・同じ会話なら、60秒は手元の控えを使う（送った物件 sent_properties と条件の行は毎回読む＝送付済みの照合は遅れない）。
//   結果（点・判定）は変えない: 同じ材料を同じ関数に渡すだけ（テスト judge-parallel-load.test.ts で順番版と同じ答えを確かめる）。

export type ProfitLike = { discountMedianYen: number | null };
export type JudgeLoaders<Ctx, P extends ProfitLike> = {
  profit: () => Promise<P>;
  estimateText: () => Promise<number | null>;
  prefW: () => Promise<unknown>;
  hookLean: () => Promise<unknown>;
  scoringWeights: () => Promise<unknown>;
  closing: () => Promise<Ctx | null>;
  proposalRange: (closing: Ctx | null) => Promise<unknown>;
  reactions: () => Promise<unknown>;
  sentLike: () => Promise<unknown>;
  ensureTiers: () => Promise<unknown>;
  prefMaps: () => Promise<unknown>;
};

export type JudgeLoaded<Ctx, P extends ProfitLike> = {
  profit: P;
  discountYen: number | null;
  discountSource: "estimate_records" | "estimate_sheet_text" | "default";
  prefW: unknown;
  hookLean: unknown;
  closing: Ctx | null;
  proposalRange: unknown;
  reactions: unknown;
  sentLike: unknown;
  prefMaps: unknown;
};

async function discountOf<Ctx, P extends ProfitLike>(L: JudgeLoaders<Ctx, P>, profit: P): Promise<Pick<JudgeLoaded<Ctx, P>, "discountYen" | "discountSource">> {
  if (profit.discountMedianYen != null) return { discountYen: profit.discountMedianYen, discountSource: "estimate_records" };
  const v = await L.estimateText();
  return v != null ? { discountYen: v, discountSource: "estimate_sheet_text" } : { discountYen: null, discountSource: "default" };
}

/** 今までの順番（route.ts の off の道と同じ順）。テストの基準 */
export async function loadJudgeSequential<Ctx, P extends ProfitLike>(L: JudgeLoaders<Ctx, P>): Promise<JudgeLoaded<Ctx, P>> {
  const profit = await L.profit();
  const d = await discountOf(L, profit);
  const prefW = await L.prefW();
  const hookLean = await L.hookLean();
  await L.scoringWeights();
  const closing = await L.closing();
  const proposalRange = await L.proposalRange(closing);
  const reactions = await L.reactions();
  const sentLike = await L.sentLike();
  await L.ensureTiers();
  const prefMaps = await L.prefMaps();
  return { profit, ...d, prefW, hookLean, closing, proposalRange, reactions, sentLike, prefMaps };
}

/** 並べた読み（依存のある物だけ順に） */
export async function loadJudgeParallel<Ctx, P extends ProfitLike>(L: JudgeLoaders<Ctx, P>): Promise<JudgeLoaded<Ctx, P>> {
  const [pd, prefW, hookLean, , cp, reactions, sentLike, prefMaps] = await Promise.all([
    L.profit().then(async (profit) => ({ profit, d: await discountOf(L, profit) })),
    L.prefW(),
    L.hookLean(),
    L.scoringWeights(),
    L.closing().then(async (closing) => ({ closing, proposalRange: await L.proposalRange(closing) })),
    L.reactions(),
    L.sentLike(),
    L.ensureTiers().then(() => L.prefMaps()),
  ]);
  return { profit: pd.profit, ...pd.d, prefW, hookLean, closing: cp.closing, proposalRange: cp.proposalRange, reactions, sentLike, prefMaps };
}

/** 控えの鍵（お客様・会話・条件の行の中身）。条件が変われば鍵が変わる＝古い材料は使わない */
export function judgeCacheKey(customerId: string, conversationId: string | null | undefined, customerRow: unknown, extra: unknown = null): string {
  return customerId + "|" + String(conversationId ?? "") + "|" + JSON.stringify(customerRow ?? null) + "|" + JSON.stringify(extra);
}

export const JUDGE_CACHE_TTL_MS = 60_000;
const KEY = "__sumoraJudgeLoadCache";
type Entry = { at: number; v: unknown };
function store(): Map<string, Entry> {
  const g = globalThis as unknown as Record<string, Map<string, Entry> | undefined>;
  return (g[KEY] ??= new Map());
}
export function judgeCacheGet<T>(key: string, nowMs: number = Date.now()): T | null {
  const e = store().get(key);
  if (!e) return null;
  if (nowMs - e.at > JUDGE_CACHE_TTL_MS || nowMs < e.at) { store().delete(key); return null; }
  return e.v as T;
}
export function judgeCachePut<T>(key: string, v: T, nowMs: number = Date.now()): void {
  const m = store();
  if (m.size >= 50) { const first = m.keys().next().value; if (first !== undefined) m.delete(first); }
  m.set(key, { at: nowMs, v });
}
export function __judgeCacheClearForTest(): void { store().clear(); }
