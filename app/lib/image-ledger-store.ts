// app/lib/image-ledger-store.ts — 画像の読みの台帳を表（image_read_ledgers）に残し、別のリクエスト（押下）から URL で引けるようにする（サーバー専用）
//
// 2026-12-03 作業員A（統括役 OK・AIX_IMAGE_LEDGER_PREFETCH 既定 off）:
//   AIX の画面で画像を選んだ時に読み始め（前倒しの読み）、押下（生成）の時は台帳を引くだけにする。今の台帳は処理の中の覚えと aix_generate_log の中にしか無く、
//   前倒しの読み（別のリクエスト・別のサーバー）の結果を押下の時に引けなかった。aix_generate_log は58か所が読むので足さず、専用の表に置く。
//   表は RLS を有効にして service の鍵だけが読み書き（公開キーでは読めない）。サーバーの窓口（supabase-server）は service の鍵で読む。
//   URL で引く＝押下の時に画像を取りに行って指紋（hash）を作る待ち（最大6秒）も無くなる。
//   ledger が null の行＝読みの途中（前倒しの読みを始めた印・picked_at＝画面で選んだ時刻）。
// サーバーの窓口は使う時に読む（純関数の試験で鍵が無くても読み込める）
const db = async () => (await import("@/app/lib/supabase-server")).supabase;
import { stagedOn, STAGE_OFF } from "@/app/lib/switch-stage";
import type { ImageLedger } from "@/app/lib/image-read-ledger";

type Env = Record<string, string | undefined>;
export const imageLedgerPrefetchOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_IMAGE_LEDGER_PREFETCH", env, STAGE_OFF);
export const PREFETCH_ACTIONS: ReadonlySet<string> = new Set(["property_send", "property_recommendation"]);

export type StoredRow = { ledger: ImageLedger | null; picked_at: string | null; created_at: string | null };

/** URL で表を引く（無い・読めない時は null） */
export async function storedRowByUrl(url: string): Promise<StoredRow | null> {
  try {
    const { data, error } = await (await db()).from("image_read_ledgers").select("ledger, picked_at, created_at").eq("image_url", url).maybeSingle();
    if (error || !data) return null;
    return data as StoredRow;
  } catch { return null; }
}

/**
 * 2027-01-01 作業員W2（#2223・AIX_LEDGER_CANON の時だけ呼ばれる）: 読み終えた行を会話の id つきで引く（URL・指紋）。
 *   指紋は同じ画像が別の URL で上がった時（表の中で 102組 241行）に使い回すため。読みの途中（ledger null）は引かない
 */
export type CanonRow = { ledger: ImageLedger; conversation_id: string | null };
export async function canonRowByUrl(url: string): Promise<CanonRow | null> {
  if (!url) return null;
  try {
    const { data, error } = await (await db()).from("image_read_ledgers").select("ledger, conversation_id").eq("image_url", url).not("ledger", "is", null).maybeSingle();
    if (error || !data) return null;
    return data as CanonRow;
  } catch { return null; }
}
export async function canonRowByHash(hash: string | null): Promise<CanonRow | null> {
  if (!hash) return null;
  try {
    const { data, error } = await (await db()).from("image_read_ledgers").select("ledger, conversation_id").eq("hash", hash).not("ledger", "is", null)
      .order("created_at", { ascending: false }).limit(1);
    if (error || !data?.length) return null;
    return data[0] as CanonRow;
  } catch { return null; }
}

/** 前倒しの読みを始めた印（読みの途中・ledger null）。既に行があれば触らない */
export async function markPrefetchStarted(url: string, conversationId: string, pickedAt: string | null): Promise<void> {
  try {
    await (await db()).from("image_read_ledgers").upsert({ image_url: url, conversation_id: conversationId, picked_at: pickedAt, ledger: null }, { onConflict: "image_url", ignoreDuplicates: true });
  } catch { /* 印が置けなくても読みは続ける */ }
}

/** 読めた台帳を残す（同じ URL は上書き） */
export async function saveLedgerRow(l: ImageLedger, conversationId: string | null): Promise<void> {
  try {
    await (await db()).from("image_read_ledgers").upsert({ image_url: l.url, hash: l.hash, conversation_id: conversationId, ledger: l }, { onConflict: "image_url" });
  } catch { /* 残せなくても今まで通り */ }
}

/** 押下の時のログ用: 選んでから今までの秒（picked_at が無ければ null） */
export function secondsSincePick(row: StoredRow | null, nowMs = Date.now()): number | null {
  const t = row?.picked_at ? Date.parse(row.picked_at) : NaN;
  return Number.isFinite(t) ? Math.round((nowMs - t) / 1000) : null;
}

/** 画像の URL が自分の storage（property-images）の物か（前倒しの読みで外の URL を読まない） */
export function isOwnImageUrl(url: string, base = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""): boolean {
  return !!base && url.startsWith(`${base.replace(/\/$/, "")}/storage/v1/object/public/property-images/`);
}
