// app/lib/portal-read-store.ts — お客様が送ってきたポータルの URL を受け取った時に1回読み、物件の値を customer_portal_reads に残す（サーバー専用・LLM なし）
//   2026-12-08 作業員A（竹内さん OK・案1-b・統括役の決め）。監査（scripts/audit-sent-property-station.ts・60日）: URL だけの共有 187 のうち
//   SUUMO 160。🌟 の順位付けは会話ごとに新しい2件・3秒までしかページを読まないので、枠の外の 104件は駅が「?」のまま。ページは試しに10件で8件が駅あり。
//   → 受け取った時に後で回して（webhook の返事は待たせない・afterConv）読み、URL ごとに1行。🌟・案 C はこの行を先に使い、無い URL だけ今まで通り開く。
//   残すのは物件の値だけ（名前・駅・徒歩・家賃・管理費・間取り・広さ・階）。ページの本文・所在地は残さない。
//   主キーは (conversation_id, url)・索引 (conversation_id, read_at DESC) と (url)（統括役が当てた・12/08）。
//   スイッチ PORTAL_READ_STORE（段階で読む・既定 off）。表はサーバーの鍵だけで読み書き（RLS は入れたまま）
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { portalSiteOf, portalUrlsIn, readPortalPage, type PortalPage } from "./portal-page-read";

type Env = Record<string, string | undefined>;
export const portalReadStoreOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("PORTAL_READ_STORE", env, STAGE_OFF);

/** 1通で読む URL の数（SUUMO は続けて開くと断られる・監査の形）と1件の待ち */
export const STORE_MAX_PER_MESSAGE = 3;
const READ_TIMEOUT_MS = 6000;

export type PortalReadRow = {
  url: string; conversation_id: string; message_id: string | null; site: string; status: string;
  property_name: string | null; station: string | null; walk_min: number | null; rent_yen: number | null; admin_yen: number | null;
  madori: string | null; area_sqm: number | null; floor: number | null;
};

/** ページの読み → 表の1行（純関数・所在地は入れない） */
export function portalReadRow(p: PortalPage, conversationId: string, messageId: string | null): PortalReadRow {
  return {
    url: p.url, conversation_id: conversationId, message_id: messageId, site: p.site, status: p.status,
    property_name: p.name, station: p.station, walk_min: p.walk, rent_yen: p.rentYen, admin_yen: p.adminYen,
    madori: p.madori, area_sqm: p.areaSqm, floor: p.floor,
  };
}

/** 表の1行 → ページの読みの形（純関数・customer-sent-property の pages にそのまま入れる） */
export function pageFromReadRow(r: PortalReadRow): PortalPage {
  return {
    url: r.url, site: r.site === "suumo" ? "suumo" : "other", status: (["ok", "expired", "failed", "unsupported"].includes(r.status) ? r.status : "failed") as PortalPage["status"],
    name: r.property_name, floor: r.floor, rentYen: r.rent_yen, adminYen: r.admin_yen, madori: r.madori, areaSqm: r.area_sqm,
    station: r.station, walk: r.walk_min, address: null,
  };
}

/** 1通の SUUMO の URL（読む物だけ・重ねない・最大 STORE_MAX_PER_MESSAGE）（純関数） */
export function storeTargets(text: string | null | undefined): string[] {
  return [...new Set(portalUrlsIn(text))].filter((u) => portalSiteOf(u) === "suumo").slice(0, STORE_MAX_PER_MESSAGE);
}

/** 受け取った時に呼ぶ（afterConv の中）。既に読んだ URL は読まない（failed は読み直す）。書いた行の数を返す・失敗しても投げない */
export async function storePortalReads(db: SupabaseClient, conversationId: string, messageId: string | null, text: string | null | undefined): Promise<number> {
  try {
    if (!portalReadStoreOn()) return 0;
    const urls = storeTargets(text);
    if (!urls.length) return 0;
    // 主キーは (conversation_id, url)（統括役 12/08: 同じ URL を別のお客様が送っても上書きしない）。この会話で読めている URL は読まない。
    //   別の会話で読めている URL はページを開かずその値を写す（url の索引・SUUMO に続けて開かない）。failed は読み直す
    const { data: have } = await db.from("customer_portal_reads")
      .select("url, conversation_id, message_id, site, status, property_name, station, walk_min, rent_yen, admin_yen, madori, area_sqm, floor")
      .in("url", urls).neq("status", "failed").order("read_at", { ascending: false }).limit(50);
    const haveRows = (have ?? []) as PortalReadRow[];
    const mine = new Set(haveRows.filter((r) => r.conversation_id === conversationId).map((r) => r.url));
    const rows: PortalReadRow[] = [];
    for (const u of urls.filter((x) => !mine.has(x))) {
      const other = haveRows.find((r) => r.url === u);
      rows.push(other ? { ...other, conversation_id: conversationId, message_id: messageId } : portalReadRow(await readPortalPage(u, { timeoutMs: READ_TIMEOUT_MS }), conversationId, messageId));
    }
    if (!rows.length) return 0;
    const { error } = await db.from("customer_portal_reads").upsert(rows.map((r) => ({ ...r, read_at: new Date().toISOString() })), { onConflict: "conversation_id,url" });
    if (error) { console.warn("[portal-read-store] upsert:", error.message); return 0; }
    console.log(JSON.stringify({ tag: "portal-read-store", conversationId, messageId, rows: rows.length, withStation: rows.filter((r) => !!r.station).length, status: rows.map((r) => r.status) }));
    return rows.length;
  } catch (e) {
    console.warn("[portal-read-store]", e instanceof Error ? e.message : String(e));
    return 0;
  }
}

/** 保存した読みを URL ごとに（🌟・案 C の読み込みが使う・表が無い／読めない時は空） */
export async function loadPortalReads(db: SupabaseClient, conversationId: string, urls: readonly string[]): Promise<Map<string, PortalPage>> {
  const out = new Map<string, PortalPage>();
  if (!urls.length) return out;
  try {
    for (let i = 0; i < urls.length; i += 100) {
      const { data, error } = await db.from("customer_portal_reads")
        .select("url, conversation_id, message_id, site, status, property_name, station, walk_min, rent_yen, admin_yen, madori, area_sqm, floor")
        .eq("conversation_id", conversationId).in("url", urls.slice(i, i + 100));
      if (error) return out;
      for (const r of (data ?? []) as PortalReadRow[]) if (r.status !== "failed") out.set(r.url, pageFromReadRow(r));
    }
  } catch { /* 表が無い時は今まで通り */ }
  return out;
}
