// scripts/lib/ds-balance-read.ts — DeepSeek の残高の口（GET /user/balance）を読む作りの置き場（1つだけ・台帳 #2199・2027-01-01 作業員W2）
//
// 統括役 01/01 7時台の決め（#2199 の印の出所は「ウ」）:「残高の口を読む作りは lib に1つだけ置き、係と cost-record-watch の両方がそれを使う。その lib を DS_GATE_ALLOW に
//   理由つきで足す（「残高の口だけ・トークンも会話の材料も送らない」）。係の本体（exam-conductor.ts）に〔DeepSeek の宛先〕を書かない」「残高の口は10分に1回まで」。
//   （〔〕は私の言い換え: 見張り deepseek-direct-record は字の宛先をそのまま読む＝この lib の宛先は残高の口の1つだけにしておく）
//   - 宛先は残高の口だけ（LLM の呼び出しではない・トークンを使わない・会話も個人情報も送らない）。鍵は env の DEEPSEEK_API_KEY（画面にも控えにも出さない）。
//   - 10分に1回まで: 最後に口を叩いた時刻と答え（attempt）・最後に読めた答え（readable）を <exam-cache>/cost-watch/ds-balance-last.json に置き、
//     PC の中の呼び手（係の関所・cost-record-watch）が同じ1つの時計を使う。読めない時（鍵が無い・通信の失敗・200 以外）も1回に数える（10分は叩き直さない）。
//     読めた答えは次に読めるまで残す（読めない回で消さない＝係は「一番新しい印」の1つに使う）。
//   - 費用の記録の見張りの控え（ds-balance.jsonl）には書かない（#2037 の窓は晩の初めと朝の回の2つ＝10分ごとの係の読みを混ぜると窓が細かくなり比べられない）。
//     控えに足すのは cost-record-watch（自分の回の読みだけ）。
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { balanceReadingOf, type BalanceReading } from "./cost-record-watch";

type Env = Record<string, string | undefined>;
export const DS_BALANCE_URL = "https://api.deepseek.com/user/balance";
/** 残高の口は10分に1回まで（統括役 01/01） */
export const DS_BALANCE_MIN_GAP_MS = 10 * 60_000;
export const DS_BALANCE_TIMEOUT_MS = 15_000;
/** <exam-cache>/cost-watch/ の中の控え（最後に叩いた時と最後に読めた答え） */
export const DS_BALANCE_LAST_FILE = "ds-balance-last.json";

export type DsBalanceLast = { attempt: BalanceReading; readable: BalanceReading | null };
/** 口の答え（fetch の答えのうち使う所だけ・試験は偽の口を渡す） */
export type DsBalanceFetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ status: number; json: () => Promise<unknown> }>;

const readingOf = (x: unknown): BalanceReading | null => {
  const o = x as { at?: unknown; status?: unknown; usd?: unknown } | null;
  if (!o || typeof o !== "object" || typeof o.at !== "string" || !Number.isFinite(Date.parse(o.at))) return null;
  const usd = typeof o.usd === "number" && Number.isFinite(o.usd) ? o.usd : null;
  return { at: o.at, status: Number(o.status ?? 0) || 0, usd };
};

/** 控えの中身 → 形（読めない・形が違う → null）。readable は usd のある物だけ */
export function dsBalanceLastOf(text: string | null | undefined): DsBalanceLast | null {
  if (!text) return null;
  let j: { attempt?: unknown; readable?: unknown };
  try { j = JSON.parse(text) as typeof j; } catch { return null; }
  const attempt = readingOf(j?.attempt);
  if (!attempt) return null;
  const r = readingOf(j?.readable);
  return { attempt, readable: r && r.usd != null ? r : null };
}

/** 口を叩いてよいか（最後に叩いて gapMs 以上たった・控えが無い・叩いた時刻が今より1分以上先＝時計のずれは叩く） */
export function dsBalanceDue(last: DsBalanceLast | null, nowMs: number, gapMs: number = DS_BALANCE_MIN_GAP_MS): boolean {
  if (!last) return true;
  const t = Date.parse(last.attempt.at);
  if (!Number.isFinite(t) || t > nowMs + 60_000) return true;
  return nowMs - t >= gapMs;
}

/** 口を1回叩く（鍵が無い時は叩かずに status 0・通信の失敗も status 0）。答えの形は cost-record-watch の balanceReadingOf（USD の total_balance） */
export async function fetchDsBalanceOnce(key: string, at: string, fetchImpl: DsBalanceFetch, timeoutMs: number = DS_BALANCE_TIMEOUT_MS): Promise<BalanceReading> {
  if (!key) return { at, status: 0, usd: null };
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetchImpl(DS_BALANCE_URL, { headers: { Authorization: `Bearer ${key}`, Accept: "application/json" }, signal: ac.signal });
    let body: unknown = null;
    try { body = await res.json(); } catch { body = null; }
    return balanceReadingOf(at, res.status, body);
  } catch { return { at, status: 0, usd: null }; } finally { clearTimeout(timer); }
}

const writeLast = (file: string, v: DsBalanceLast) => {
  const tmp = `${file}.tmp-${process.pid}`;
  try { writeFileSync(tmp, JSON.stringify(v)); renameSync(tmp, file); } catch { try { writeFileSync(file, JSON.stringify(v)); } catch { /* 置けなくても読みは返す */ } }
};

/**
 * 10分に1回までで残高を読む（係の関所と cost-record-watch の両方の口）。叩いた時は控えを置き直す（読めない回は attempt だけ変え、readable は前の読めた答えのまま）。
 *   fresh＝この呼び出しで口を叩いた。dir は <exam-cache>/cost-watch（無ければ作る）
 */
export async function readDsBalance(o: { dir: string; nowMs?: number; env?: Env; fetchImpl?: DsBalanceFetch; gapMs?: number }): Promise<DsBalanceLast & { fresh: boolean }> {
  const nowMs = o.nowMs ?? Date.now();
  const file = join(o.dir, DS_BALANCE_LAST_FILE);
  let last: DsBalanceLast | null = null;
  try { last = existsSync(file) ? dsBalanceLastOf(readFileSync(file, "utf8")) : null; } catch { last = null; }
  if (last && !dsBalanceDue(last, nowMs, o.gapMs ?? DS_BALANCE_MIN_GAP_MS)) return { ...last, fresh: false };
  const key = String((o.env ?? process.env).DEEPSEEK_API_KEY ?? "").trim();
  const fetchImpl: DsBalanceFetch = o.fetchImpl ?? ((url, init) => fetch(url, init));
  const attempt = await fetchDsBalanceOnce(key, new Date(nowMs).toISOString(), fetchImpl);
  const next: DsBalanceLast = { attempt, readable: attempt.usd != null ? attempt : last?.readable ?? null };
  try { mkdirSync(o.dir, { recursive: true }); } catch { /* 作れなければ置かない */ }
  writeLast(file, next);
  return { ...next, fresh: true };
}
