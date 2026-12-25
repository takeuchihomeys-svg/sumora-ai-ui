// scripts/lib/db-throttle.d.cts — db-throttle.cjs の型（2026-12-24 作業員W2・台帳 #1631）。中身の説明は db-throttle.cjs の頭
export declare const DEFAULT_RPS: number;
export declare const MEMO_TTL_MS: number;
export declare const PACE_WINDOW_MS: number;
export declare const NO_FLUSH_TABLES: ReadonlySet<string>;
export declare function tableOfUrl(url: unknown, host: string): string | null;
export declare function rpsOf(env: Record<string, string | undefined>): { rps: number; reqRps: number; burst: number } | null;
export declare function createGcra(burst: number): { take(nowMs: number, rps: number): number };
export declare function shareOf(rps: number, active: number): number;
export declare function jstHourKey(ms: number): string;
export declare function jstMinKey(ms: number): string;
export declare function nightKeyOf(ms: number): string;
export declare function sumRecent(byMin: Record<string, number> | null | undefined, nowMs: number, windowMs: number): number;
export declare function requestShapeOf(input: unknown, init: unknown, host: string): { table: string; method: string; write: boolean; flush: boolean; memoKey: string | null } | null;
export declare function machineRecent(dir: string | null | undefined, nowMs: number, windowMs: number, self?: { pid: number; byMin: Record<string, number> } | null): number;
export type PaceResult = { waitedMs: number; before: number; cap: number; capped: boolean };
export declare function paceMachine(o: { dir?: string | null; rps: number; windowMs?: number; maxWaitMs?: number; stepMs?: number; now?: () => number; sleep?: (ms: number) => Promise<void>; self?: { pid: number; byMin: Record<string, number> } | null }): Promise<PaceResult>;
export type DbThrottleStats = {
  total: number; writes: number; waitedMs: number; maxWaitMs: number; dup: number; memoHit: number; paces: number; paceWaited: number; paceWaitedMs: number; paceCapped: number;
  byHour: Record<string, number>; byMin: Record<string, number>; byTable: Record<string, number>;
};
export type DbReadLine = {
  v: number; pid: number; night: string; script: string; wt: string; start: string; end: string; rps: number; reqRps?: number; total: number; writes: number;
  waitedMs: number; maxWaitMs: number; dup: number; memoHit: number; memo: boolean; paces?: number; paceWaited?: number; paceWaitedMs?: number; paceCapped?: number;
  byHour: Record<string, number>; byMin?: Record<string, number>; byTable: Record<string, number>; partial?: boolean;
};
export type DbThrottleApi = {
  cfg: { rps: number; reqRps: number; burst: number }; host: string; dir: string | null; memoOn: boolean;
  stats(): DbThrottleStats; line(): DbReadLine; setActive(n: number): void;
  /** 区切りで待つ（回の頭）: 手元の全部の直近5分が rps×300本 以上なら下がるまで（最長10分） */
  pace(): Promise<PaceResult>;
  /** この処理は1本ごとに待たせない（brain-exam: 材料の 4〜8秒の競争を変えない） */
  noRequestWaits(): void;
};
export declare function installDbThrottle(o?: { env?: Record<string, string | undefined>; dir?: string | null; now?: () => number; sleep?: (ms: number) => Promise<void>; label?: string }): DbThrottleApi | null;
export declare function preloadEnvOf(env: Record<string, string | undefined>, file: string, dir: string, exists?: (p: string) => boolean): Record<string, string>;
