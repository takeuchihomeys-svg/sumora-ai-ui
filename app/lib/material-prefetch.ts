// app/lib/material-prefetch.ts — ブレインの材料の読みを先に始めて並べて待つ（BRAIN_MATERIAL_PARALLEL・既定 off）
// 入り切りは段階で読む（rollout.stageOnNow("BRAIN_MATERIAL_PARALLEL")・既定 off・竹内さんの決め 11/27「部品は段階で読む」）
// 2026-11-27 作業員L（統括役の頼み「材料の区間の約15の読みを1つずつ待っている所を並べる」・下書き1回 約75秒のうち材料 19〜24秒）:
//   ・読みの中身は変えない: 置き場（take）で使う関数と、先に始める関数は同じ物（register に1回だけ書く）。off の時は今まで通り置き場で初めて呼ぶ
//   ・答えの使い方も変えない: 置き場で await して、今までと同じ順に材料へ足す＝ブレインに渡す文字の並びは同じ（並べるのは待ちだけ）
//   ・失敗も同じ: 先に始めた読みが失敗したら、置き場で同じ例外を投げる（置き場の try/catch がそのまま効く）
//   ・同時に走らせる数に上限（既定 4・BRAIN_MATERIAL_PARALLEL_MAX）＝昼の DB の重さを増やさない
//   ・先に始めるのは、入力が会話の id・今の通の並び・状態だけで決まる読み（前の部品の答えに依らない物）だけ（依る物は今まで通り置き場で）
type Env = Record<string, string | undefined>;
export const materialParallelMax = (env: Env = typeof process !== "undefined" ? process.env : {}) => {
  const n = Number(String(env.BRAIN_MATERIAL_PARALLEL_MAX ?? "").trim());
  return Number.isFinite(n) && n >= 1 ? Math.min(8, Math.floor(n)) : 4;
};

/** 同時に走らせる数の上限（純粋な道具） */
export function makeLimiter(max: number): <T>(fn: () => Promise<T>) => Promise<T> {
  const limit = makePromotableLimiter(max);
  return <T>(fn: () => Promise<T>) => limit(fn).p;
}
/**
 * 2026-12-26 作業員W1（台帳 #1831 ②「DB の同時の読み（上限4）と時間切れの守り」）: 上限の待ち行列に「今すぐ始める」を足した形。
 *   なぜ: 登録の順（brain-core 2378〜2403）と受け取りの順（3773〜4685）は違う。上限4の待ち行列のままだと、後で要る読み（customerMemo 等）が枠を先に取り、
 *   先に要る読み（pendNow 等）が枠の空きを待つ＝受け取りの時にまだ始まっていなければ off（受け取りの所で呼ぶ）より遅くなる。今の順と上限4ではぎりぎり間に合うが、
 *   上限を 1〜3 にする・pendNow の前に読みを1つ足すと崩れる。受け取り（take）で promote すれば、まだ始まっていない読みはその場で始まる＝off と同じ時に始まる（遅くならない）。
 *   上限は「先に始める」数の上限のまま（promote した読みは受け取りで要る分だけ＝off がその時に呼ぶのと同じ重さ）
 */
export type LimitedRun<T> = { p: Promise<T>; promote: () => void; started: () => boolean };
export function makePromotableLimiter(max: number): <T>(fn: () => Promise<T>) => LimitedRun<T> {
  let running = 0; const q: Array<{ go: () => void }> = [];
  const next = () => { while (running < max && q.length) q.shift()!.go(); };
  return <T>(fn: () => Promise<T>): LimitedRun<T> => {
    let began = false;
    let ok!: (v: T) => void, ng!: (e: unknown) => void;
    const p = new Promise<T>((res, rej) => { ok = res; ng = rej; });
    const job = { go: () => { if (began) return; began = true; running++; Promise.resolve().then(fn).then(ok, ng).finally(() => { running--; next(); }); } };
    q.push(job);
    next();
    return { p, promote: () => { if (began) return; const i = q.indexOf(job); if (i >= 0) q.splice(i, 1); job.go(); }, started: () => began };
  };
}

type Settled = { ok: true; v: unknown } | { ok: false; e: unknown };
export type MaterialPrefetch = {
  /** 読みを登録する（on の時だけ、ここで上限の中で先に始める）。guard が false の読みは始めない（置き場で今まで通り） */
  register<T>(key: string, fn: () => Promise<T>, guard?: boolean): void;
  /** 置き場で答えを受け取る。先に始めていればその答え（失敗は同じ例外）・始めていなければ今まで通りここで呼ぶ */
  take<T>(key: string): Promise<T>;
  /** 先に始めた読みの名前（印・ログ用） */
  started(): string[];
};
export function createMaterialPrefetch(on: boolean, max = 4, adopted: ReadonlyMap<string, Promise<Settled>> | null = null): MaterialPrefetch {
  const fns = new Map<string, () => Promise<unknown>>();
  const runs = new Map<string, { p: Promise<Settled>; promote?: () => void }>();
  const limit = makePromotableLimiter(max);
  const startedKeys: string[] = [];
  return {
    register(key, fn, guard = true) {
      fns.set(key, fn);
      if (!on || !guard || runs.has(key)) return;
      startedKeys.push(key);
      // 8秒の待ちの間に先に始めた読み（同じ関数・同じ最新の通の時だけ渡される）があればそれを使う
      const early = adopted?.get(key);
      if (early) { runs.set(key, { p: early }); return; }
      const h = limit(fn);
      runs.set(key, { p: h.p.then((v): Settled => ({ ok: true, v }), (e): Settled => ({ ok: false, e })), promote: h.promote });
    },
    async take<T>(key: string): Promise<T> {
      const r = runs.get(key);
      if (r) { runs.delete(key); r.promote?.(); const s = await r.p; if (s.ok) return s.v as T; throw s.e; } // まだ待ち行列なら今始める（off より遅くしない）
      const fn = fns.get(key);
      if (!fn) throw new Error(`material-prefetch: 登録されていない読み ${key}`);
      return (await fn()) as T;
    },
    started() { return [...startedKeys]; },
  };
}

// ─── 2026-11-27 作業員L（統括役の案 2）: 8秒の待ち（続けての送信を待つ・長さも後の判断も変えない）の間に、新しい発言に依らない読みを先に始める ─────
//   入口（generate-draft-bg-async）が待ちの前に earlyStart（その時の一番新しい通の時刻を控える）・ブレインが材料の初めに adoptEarly で受け取る。
//   待ちの間に新しい通が来た（一番新しい通の時刻が違う）・古い（60秒より前）時は、先に始めた答えを捨てて、ブレインが今まで通り読み直す。
//   受け取りは1回だけ（受け取ったら消す）・同じ関数で作った読みだけ（material-prefetch-server.materialEarlyJobs）・同じ箱（関数の実体）の中だけ
export const EARLY_MAX_AGE_MS = 60_000;
/** 控えの数の上限（2026-12-26 作業員W1・#1831 ②: 受け取られなかった控えが箱に残り続けない。古い順に捨てる＝捨てた会話はブレインが今まで通り読む） */
export const EARLY_STORE_MAX = 100;
type EarlyEntry = { at: number; latestAt: string | null; runs: Map<string, Promise<Settled>> };
const earlyStore = new Map<string, EarlyEntry>();
/** 控えの数（試験と印のため） */
export const earlyStoreSize = (): number => earlyStore.size;
/** 60秒より古い控え（adoptEarly が受け取らずに捨てる物）を消し、上限を超えた分を古い順に消す。消した数を返す */
export function pruneEarlyStore(nowMs = Date.now(), maxEntries = EARLY_STORE_MAX): number {
  let n = 0;
  for (const [k, e] of earlyStore) if (nowMs - e.at > EARLY_MAX_AGE_MS) { earlyStore.delete(k); n++; }
  if (earlyStore.size > maxEntries) {
    const old = [...earlyStore.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, earlyStore.size - maxEntries);
    for (const [k] of old) { earlyStore.delete(k); n++; }
  }
  return n;
}
export function earlyStart(conversationId: string, latestAt: string | null, jobs: Record<string, () => Promise<unknown>>, max = 4, nowMs = Date.now()): string[] {
  pruneEarlyStore(nowMs, EARLY_STORE_MAX - 1); // 足す前に古い控えを消す（足した後も上限を超えない）
  const limit = makeLimiter(max);
  const runs = new Map<string, Promise<Settled>>();
  for (const [k, fn] of Object.entries(jobs)) runs.set(k, limit(fn).then((v): Settled => ({ ok: true, v }), (e): Settled => ({ ok: false, e })));
  earlyStore.set(conversationId, { at: nowMs, latestAt, runs });
  return [...runs.keys()];
}
/** 受け取る（純粋に近い: 控えの中だけ）。一番新しい通の時刻が同じで新しい時だけ。受け取ったら消す */
export function adoptEarly(conversationId: string | null | undefined, latestAt: string | null, nowMs = Date.now()): Map<string, Promise<Settled>> | null {
  if (!conversationId) return null;
  const e = earlyStore.get(conversationId);
  if (!e) return null;
  earlyStore.delete(conversationId);
  if (nowMs - e.at > EARLY_MAX_AGE_MS) return null;
  if ((e.latestAt ?? "") !== (latestAt ?? "") || !latestAt) return null; // 待ちの間に新しい通が来た＝捨てて読み直す
  return e.runs;
}
