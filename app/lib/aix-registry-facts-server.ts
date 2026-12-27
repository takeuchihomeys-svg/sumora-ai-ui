// app/lib/aix-registry-facts-server.ts — aix_registry（AIX をデータベースで管理する表）をサーバーで読み、aix-registry-facts の置き場に入れる（BRAIN_AIX_REGISTRY_FACTS・既定 off）
//
// 2026-12-27 作業員W1（台帳 #1771・統括役 12/27「表が使えない時にも落ちない形」）:
//   ・スイッチが off の時は何も読まない（DB の読み 0）
//   ・on の時: 一覧を作る呼び出し（catalogBlockWithPickerMap）が kick するだけで待たない。読み終わるまでの番は一覧のまま（足す行なし）
//   ・6時間ごとに読み直す。読めない時（表が無い＝竹内さんの答えが「消す」の時・権限・時間切れ）は前の事実のまま（初めてなら無し）・1時間あけて読み直す
//   ・同時に1回だけ読む（読み中の約束を使い回す）
import { registryFactRowsFrom, registryFactsCache, setRegistryFactsCache, aixRegistryFactsOn, type RegistryFactRow } from "./aix-registry-facts";

type Env = Record<string, string | undefined>;
export const REGISTRY_FACTS_TTL_MS = 6 * 3_600_000;
export const REGISTRY_FACTS_RETRY_MS = 3_600_000;
/** 表の行の上限（86行ほど・1000行の1頁で足りる） */
export const REGISTRY_FACTS_MAX_ROWS = 2_000;

export type RegistryFactsLoader = () => Promise<RegistryFactRow[]>;

/** 既定の読み: aix_registry の今の行（is_current）だけ。読めない時は投げる（呼ぶ側が前の事実のままにする） */
export const loadRegistryFactsFromDb: RegistryFactsLoader = async () => {
  const { supabase } = await import("./supabase-server");
  const { readRowsUpTo } = await import("./read-all-rows");
  const r = await readRowsUpTo<Record<string, unknown>>((from, to) =>
    supabase.from("aix_registry").select("key, aix_type, button, owner_n, brain_n, brain_type_hit, miss_brain_top").eq("is_current", true).order("key").range(from, to) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { message: string } | null }>,
  REGISTRY_FACTS_MAX_ROWS);
  if (r.error) throw new Error(r.error.message);
  return registryFactRowsFrom(r.data);
};

let inflight: Promise<void> | null = null;

/** 古い時だけ読み直す（読み中ならその約束を返す）。投げない */
export function refreshRegistryFacts(nowMs: number = Date.now(), load: RegistryFactsLoader = loadRegistryFactsFromDb): Promise<void> {
  if (inflight) return inflight;
  const c = registryFactsCache();
  if (c && nowMs - (c.failedAt ?? c.at) < (c.failedAt ? REGISTRY_FACTS_RETRY_MS : REGISTRY_FACTS_TTL_MS)) return Promise.resolve();
  inflight = (async () => {
    try {
      const rows = await load();
      setRegistryFactsCache({ at: nowMs, rows });
    } catch (e) {
      setRegistryFactsCache({ at: c?.at ?? nowMs, rows: c?.rows ?? [], failedAt: nowMs });
      console.warn("[aix-registry-facts] aix_registry read failed (fail-open):", e instanceof Error ? e.message : e);
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** 一覧を作る所から呼ぶ（待たない）。off の時は何もしない */
export function kickRegistryFacts(env?: Env, nowMs: number = Date.now(), load: RegistryFactsLoader = loadRegistryFactsFromDb): void {
  if (!aixRegistryFactsOn(env)) return;
  void refreshRegistryFacts(nowMs, load).catch(() => undefined);
}
