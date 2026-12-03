// app/lib/rollout.ts — スイッチを段階で広げる（YUMA → 一部 → 全部）・悪化で1段戻す（2026-11-03 作業員1・作業員2の設計 §5）
//
// 段: off ＜ yuma ＜ pct:N（会話 id の指紋の剰余 0〜99 が N 未満の会話）＜ all
//   ・env `<NAME>_STAGE=off|yuma|pct:10|pct:50|all` で決める（統括役が Vercel で入れる）
//   ・今の `<NAME>=on`（_STAGE が無い）は all とみなす（互換）。`<NAME>=off`・無しは off
//   ・YUMA と YUMA2〜5 などテスト用の会話は yuma 以上で on
//   ・表 rollout_overrides（RLS・サーバーの鍵だけ）に行があれば env より優先（1分の控え）。夜の見張りが悪化を見た時に1段下を書く＝env は書き換えない（統括役の決定は残る）
// 使い方: const on = await stageOnNow("BRAIN_X", conversationId)（新しいスイッチから順に使う・古いスイッチは今まで通り process.env を読む）
// 止める: ROLLOUT_OVERRIDES=off（表を読まない＝env だけ）
import { isTestConversation } from "./test-conversations";
import { fnv1a } from "./switch-fingerprint";

export type Stage = { kind: "off" } | { kind: "yuma" } | { kind: "pct"; pct: number } | { kind: "all" };
export type RolloutOverride = { switch_name: string; stage: string; reason?: string | null; updated_at?: string };

export function parseStage(v: string | null | undefined): Stage | null {
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return null;
  if (s === "off") return { kind: "off" };
  if (s === "yuma") return { kind: "yuma" };
  if (s === "all" || s === "on") return { kind: "all" };
  const m = /^pct:(\d{1,3})$/.exec(s);
  if (m) { const p = Math.min(100, Number(m[1])); return p >= 100 ? { kind: "all" } : p <= 0 ? { kind: "yuma" } : { kind: "pct", pct: p }; }
  return null;
}
export function stageText(s: Stage): string { return s.kind === "pct" ? `pct:${s.pct}` : s.kind; }
/** 会話 id → 0〜99（同じ会話はいつも同じ組） */
export function bucketOf(conversationId: string, name: string): number { return parseInt(fnv1a(`${name}:${conversationId}`), 16) % 100; }

/** env と表からスイッチの段を決める（表が優先・_STAGE・互換の =on の順） */
/** defaultStage: env にも表にも無い時のコードの既定（11/03 指揮役: 本番の env は書き換えられない＝段階はコードの既定で上げる）。=off と書けば止まる */
export function stageOf(name: string, env: Record<string, string | undefined>, overrides: ReadonlyArray<RolloutOverride> = [], defaultStage: Stage = { kind: "off" }): Stage {
  const o = overrides.find((x) => x.switch_name === name);
  const fromTable = o ? parseStage(o.stage) : null;
  if (fromTable) return fromTable;
  const st = parseStage(env[`${name}_STAGE`]);
  if (st) return st;
  const v = String(env[name] ?? "").trim().toLowerCase();
  return v === "on" ? { kind: "all" } : v === "off" ? { kind: "off" } : defaultStage;
}
export function stageOn(name: string, conversationId: string | null | undefined, env: Record<string, string | undefined>, overrides: ReadonlyArray<RolloutOverride> = [], defaultStage: Stage = { kind: "off" }): boolean {
  const s = stageOf(name, env, overrides, defaultStage);
  if (s.kind === "off") return false;
  if (s.kind === "all") return true;
  const cid = String(conversationId ?? "");
  if (isTestConversation(cid)) return true;
  return s.kind === "pct" && !!cid && bucketOf(cid, name) < s.pct;
}
/** 1段下（悪化で戻す時）: all → pct:50 → pct:10 → yuma → off */
export function stepDown(s: Stage): Stage {
  if (s.kind === "all") return { kind: "pct", pct: 50 };
  if (s.kind === "pct") return s.pct > 10 ? { kind: "pct", pct: 10 } : { kind: "yuma" };
  return { kind: "off" };
}

// ─── サーバーで表を読む（1分の控え） ─────────────────────────────────────
let cache: { at: number; rows: RolloutOverride[] } | null = null;
/** サーバーだけ（表は RLS・REVOKE＝サーバーの鍵 SUPABASE_SERVICE_ROLE_KEY の client で読む。共通の supabase（公開キー）では読めない）。
 *  画面から呼ばれた時・鍵が無い時は表を読まずに env だけ（その事は1回だけログに出す） */
/**
 * 2026-12-03 作業員D（統括役の頼み・17時の確かめ）: 拡張向けの API の1回目で段が抜ける（search-params の condition_tiers が null）。
 *   原因は2つ: ①冷えた起動で表の読み（supabase-js の読み込み＋問い合わせ）が PREPARE_TIMEOUT_MS（300ms）を越える
 *   ②1分の控えが切れた後の読み直しも 300ms を越えると、前に読めた行があっても「表が空」に戻る（控えの古い行を捨てていた）。
 *   ROLLOUT_STALE_OK=on（env・既定 off）の時: 控えが切れていても前の行をすぐ返し、裏で1回だけ読み直す（stale-while-revalidate）。
 *   段を1段下げた（悪化で戻した）事が効くのは、最長でその次の番から（1回分の遅れ）。待ちは増えない。
 */
export const rolloutStaleOk = (): boolean => String(process.env.ROLLOUT_STALE_OK ?? "").trim().toLowerCase() === "on";
let refreshing: Promise<RolloutOverride[]> | null = null;
/** 前に読めた表（無ければ null）。時間切れの時の落とし所に使う */
export function lastKnownOverrides(): RolloutOverride[] | null { return cache ? cache.rows : null; }
/** 試験用: 控えを消す・置く */
export function __setRolloutCacheForTest(c: { at: number; rows: RolloutOverride[] } | null): void { cache = c; refreshing = null; }

export async function loadRolloutOverrides(nowMs = Date.now()): Promise<RolloutOverride[]> {
  if (typeof window !== "undefined") return [];
  if (String(process.env.ROLLOUT_OVERRIDES ?? "").trim().toLowerCase() === "off") return [];
  if (cache && nowMs - cache.at < 60_000) return cache.rows;
  if (rolloutStaleOk()) {
    // 読み直しは1本だけ（先読みと番の読みを重ねない）。前の行は読み直しを始める前に控える（読み直しの同期の部分が控えを書き換えるため）
    const prevRows = cache ? cache.rows : null;
    if (!refreshing) refreshing = fetchRolloutOverrides(nowMs).finally(() => { refreshing = null; });
    return prevRows ?? refreshing;
  }
  return fetchRolloutOverrides(nowMs);
}
async function fetchRolloutOverrides(nowMs: number): Promise<RolloutOverride[]> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { if (!cache) console.warn("[rollout] SUPABASE_SERVICE_ROLE_KEY が無い → rollout_overrides を読まず env だけで段を決める"); cache = { at: nowMs, rows: [] }; return []; }
  try {
    const { createClient } = await import("@supabase/supabase-js");
    const { data, error } = await createClient(url, key, { auth: { persistSession: false } }).from("rollout_overrides").select("switch_name, stage, reason, updated_at");
    if (error) console.warn("[rollout] rollout_overrides を読めない:", error.message);
    cache = { at: nowMs, rows: error ? cache?.rows ?? [] : ((data ?? []) as RolloutOverride[]) };
  } catch { cache = { at: nowMs, rows: cache?.rows ?? [] }; }
  return cache.rows;
}
export async function stageOnNow(name: string, conversationId: string | null | undefined, defaultStage: Stage = { kind: "off" }): Promise<boolean> {
  return stageOn(name, conversationId, process.env, await loadRolloutOverrides(), defaultStage);
}
