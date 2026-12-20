// app/lib/search-update-days-server.ts（サーバー専用・DB を読むだけ）
// 「前回の検索（そのお客様×サイトで最後に終わった回）」を search_audits から引き、更新日の計画（search-update-days.planUpdateDays）を作る。
// 決まりは純関数の search-update-days.ts。ここは読むだけ（書かない）。
//
// 前回の検索＝search_audits の status=finished・error なし・error_kind なし・時間切れの印なし（batch_timed_out／fill_timed_out）。
//   search_audits はブレインの PC の回だけ（スタッフの手の検索・ブレインでない PC の回は無い）→ 前回が実際より古く見えるだけ＝広い側（漏れない）。
//   読めない時は「記録なし」＝今までの決まりのまま（検索は止めない）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { dropGhostSingles } from "@/app/lib/search-audit-ghost";
import { planUpdateDays, stopLinesBySite, type UpdateDaysPlan } from "./search-update-days";
import { siteKeyOf } from "./site-key";
import { COND_CHANGE_UPDATE_DAYS, condChangeBaseDays, conditionChangedSinceTouch, isSearchConditionField, type RpUpdateDaysCustomer } from "./rp-update-days";

/** 見る範囲（これより前の回は無い物として扱う＝指定なしまで広がる前に今までの決まりに任せる） */
const LOOKBACK_DAYS = 30;

type AuditLite = { property_customer_id: string | null; site: string | null; created_at: string; error: string | null; error_kind: string | null; result: Record<string, unknown> | null; trigger?: string | null; command_id?: string | null };

// 2026-11-26: 呼び名の変換は app/lib/site-key.ts（唯一の正本）。
export function siteOfCommand(s: string | null | undefined): string | null {
  return siteKeyOf(s);
}

function completed(r: AuditLite): boolean {
  if (r.error || r.error_kind) return false;
  const res = r.result ?? {};
  return !res.batch_timed_out && !res.fill_timed_out;
}

/** お客様ごと×サイトごとの前回の検索（最後に終わった回の開始時刻）。beforeIso より前だけ */
export async function lastCompleteSearches(
  sb: SupabaseClient, customerIds: ReadonlyArray<string>, opts: { beforeIso?: string | null; nowMs?: number } = {},
): Promise<Map<string, Record<string, string>>> {
  const out = new Map<string, Record<string, string>>();
  const ids = [...new Set(customerIds.map(String).filter(Boolean))];
  if (!ids.length) return out;
  const nowMs = opts.nowMs ?? Date.now();
  const since = new Date(nowMs - LOOKBACK_DAYS * 86400_000).toISOString();
  for (let i = 0; i < ids.length; i += 50) {
    let q = sb.from("search_audits").select("property_customer_id, site, created_at, error, error_kind, result, trigger, command_id")
      .in("property_customer_id", ids.slice(i, i + 50)).eq("status", "finished").gte("created_at", since)
      .order("created_at", { ascending: false }).limit(2000);
    if (opts.beforeIso) q = q.lt("created_at", opts.beforeIso);
    const { data, error } = await q;
    if (error) { console.warn("[update-days] 前回の検索を読めない（今までの決まりのまま）:", error.message); continue; }
    // 2026-09-30 v2.5.48 幽霊の行（一括の行の直後に同じお客様・同じサイトで出た trigger=single＝同じ自動入力の2本目）は「前回の検索」に数えない
    for (const r of dropGhostSingles((data ?? []) as AuditLite[])) {
      const id = String(r.property_customer_id ?? "");
      const site = siteOfCommand(r.site);
      if (!id || !site || !completed(r)) continue;
      const m = out.get(id) ?? {};
      if (!m[site] || m[site] < r.created_at) m[site] = r.created_at;
      out.set(id, m);
    }
  }
  return out;
}

/**
 * これから検索するサイトのうち、記録のあるサイトの一番古い「前回」（1つの更新日で全部のサイトを覆う）。どのサイトも記録が無ければ null
 */
export function oldestLast(last: Record<string, string> | undefined, sites: ReadonlyArray<string>): string | null {
  if (!last) return null;
  let oldest: string | null = null;
  for (const s of sites) {
    const k = siteOfCommand(s);
    const v = k ? last[k] : undefined;
    if (v && (!oldest || v < oldest)) oldest = v;
  }
  return oldest;
}

/**
 * 2026-12-20 COND_CHANGE_UPDATE_14（KB 300dd028）: 計画の1人分。cond があれば「条件が変わった後の最初の検索は 14」を当てる材料
 *   （customer＝最後に物件を出した日の2列・manualDays＝手で決めた値。午後の便の 1 より手の値を、手の値が無ければ 14 を使う）
 */
export type PlanUpdateDaysEntry = {
  id: string;
  baseDays: number | null;
  cond?: { customer: Pick<RpUpdateDaysCustomer, "last_property_sent_at" | "property_viewed_at">; manualDays: number | null } | null;
};

/** お客様ごとの計画（base＝今までの決まりの値）。opts.condChange14 の時は cond のある人に「条件が変わった後は 14」を当てる */
export async function planUpdateDaysFor(
  sb: SupabaseClient, entries: ReadonlyArray<PlanUpdateDaysEntry>, sites: ReadonlyArray<string>, nowMs: number = Date.now(),
  opts: { condChange14?: boolean } = {},
): Promise<Array<{ id: string; plan: UpdateDaysPlan; condChanged?: boolean }>> {
  // 条件の変更（検索の欄だけ）。読めない時は今までの決まり（14 にしない）
  let searchChanges: Map<string, string> | null = null;
  if (opts.condChange14 && entries.some((e) => e.cond)) {
    try { searchChanges = await lastSearchConditionChanges(sb, entries.filter((e) => e.cond).map((e) => e.id), nowMs); } catch (e) { searchChanges = null; console.warn("[update-days] 条件の変更（14日）を読めない:", e instanceof Error ? e.message : String(e)); }
  }
  let last = new Map<string, Record<string, string>>();
  try { last = await lastCompleteSearches(sb, entries.map((e) => e.id), { nowMs }); } catch (e) { console.warn("[update-days] 計画を作れない（今までの決まりのまま）:", e instanceof Error ? e.message : String(e)); }
  // 2026-09-30 v2.5.43 サイトごとの止める線（条件が前回の検索の後に変わったサイトは作らない・条件の変更が読めない時は誰にも作らない）
  let changes: Map<string, string> | null = null;
  try { changes = last.size ? await lastConditionChanges(sb, [...last.keys()], nowMs) : new Map(); } catch (e) { changes = null; console.warn("[update-days] 条件の変更を読めない:", e instanceof Error ? e.message : String(e)); }
  return entries.map((e) => {
    const id = String(e.id);
    const cc = searchChanges && e.cond
      ? condChangeBaseDays({ baseDays: e.baseDays, manualDays: e.cond.manualDays, customer: e.cond.customer, conditionChangedAt: searchChanges.get(id) ?? null })
      : null;
    const changedSinceTouch = !!(searchChanges && e.cond && conditionChangedSinceTouch(e.cond.customer, searchChanges.get(id) ?? null));
    // 条件が変わった後の最初の検索は止める線を作らない（前回の検索は新しい条件でも狭い更新日で見ただけかもしれない）
    const lastBySite = changedSinceTouch ? null : changes ? stopLinesBySite(last.get(id), sites, changes.get(id) ?? null) : null;
    const plan = planUpdateDays({ baseDays: cc ? cc.days : e.baseDays, lastSearchAt: oldestLast(last.get(id), sites), nowMs, lastBySite });
    if (cc?.applied) { plan.cond_change_14 = true; plan.reason = `条件が変わった後の最初の検索（14日以内・KB 300dd028）／${plan.reason}`; }
    // condChanged＝条件が最後に物件を出した日より後に変わった（ITANDI の元の値も同じ決まりで 14 にする・呼ぶ側の itandiBaseAfterCondChange）
    return changedSinceTouch ? { id, plan, condChanged: true } : { id, plan };
  });
}

/**
 * 2026-09-30 v2.5.43 お客様ごとの条件の最後の変更（property_condition_history・見る範囲の中だけ）。
 *   更新日順の一覧で「前回の検索より古い行」で止める線を、条件が変わった後の検索に使わないため。読めない時は null（＝止める線を作らない）
 */
export async function lastConditionChanges(
  sb: SupabaseClient, customerIds: ReadonlyArray<string>, nowMs: number = Date.now(),
): Promise<Map<string, string> | null> {
  const out = new Map<string, string>();
  const ids = [...new Set(customerIds.map(String).filter(Boolean))];
  if (!ids.length) return out;
  const since = new Date(nowMs - LOOKBACK_DAYS * 86400_000).toISOString();
  for (let i = 0; i < ids.length; i += 50) {
    const { data, error } = await sb.from("property_condition_history").select("property_customer_id, created_at")
      .in("property_customer_id", ids.slice(i, i + 50)).gte("created_at", since).order("created_at", { ascending: false }).limit(2000);
    if (error) { console.warn("[update-days] 条件の変更を読めない（止める線は作らない）:", error.message); return null; }
    for (const r of (data ?? []) as Array<{ property_customer_id: string | null; created_at: string | null }>) {
      const id = String(r.property_customer_id ?? "");
      if (!id || !r.created_at) continue;
      const prev = out.get(id);
      if (!prev || prev < r.created_at) out.set(id, r.created_at);
    }
  }
  return out;
}

/** ITANDI の元の値: 条件が変わった後なら ITANDI の手の値 → 無ければ 14。変わっていなければ元の値のまま */
export function itandiBaseAfterCondChange(condChanged: boolean | undefined, itandiBase: number | null, itandiManual: number | null | undefined): number | null {
  if (!condChanged) return itandiBase;
  return typeof itandiManual === "number" && Number.isFinite(itandiManual) && itandiManual > 0 ? itandiManual : COND_CHANGE_UPDATE_DAYS;
}

/**
 * 2026-12-20 COND_CHANGE_UPDATE_14: お客様ごとの「検索の条件」の最後の変更（status・入居時期・初期費用の上限は数えない＝isSearchConditionField）。
 *   見る範囲は LOOKBACK_DAYS（30日）。それより前の変更は、物件を出していなければ自動の値がもう 14 以上。読めない時は throw（呼ぶ側で今までの決まり）
 */
export async function lastSearchConditionChanges(
  sb: SupabaseClient, customerIds: ReadonlyArray<string> | null, nowMs: number = Date.now(),
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const since = new Date(nowMs - LOOKBACK_DAYS * 86400_000).toISOString();
  type H = { property_customer_id: string | null; changed_field: string | null; created_at: string | null };
  const take = (rows: ReadonlyArray<H>) => {
    for (const r of rows) {
      const id = String(r.property_customer_id ?? "");
      if (!id || !r.created_at || !isSearchConditionField(r.changed_field)) continue;
      const prev = out.get(id);
      if (!prev || prev < r.created_at) out.set(id, r.created_at);
    }
  };
  // customerIds=null: 全員分（一覧の全件）。30日の履歴は 2026-12 で約650行＝1回で読む（人ごとに分けて何十回も読まない）
  if (customerIds == null) {
    const { data, error } = await sb.from("property_condition_history").select("property_customer_id, changed_field, created_at")
      .gte("created_at", since).order("created_at", { ascending: false }).limit(10000);
    if (error) throw new Error(error.message);
    take((data ?? []) as H[]);
    return out;
  }
  const ids = [...new Set(customerIds.map(String).filter(Boolean))];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await sb.from("property_condition_history").select("property_customer_id, changed_field, created_at")
      .in("property_customer_id", ids.slice(i, i + 100)).gte("created_at", since).order("created_at", { ascending: false }).limit(5000);
    if (error) throw new Error(error.message);
    take((data ?? []) as H[]);
  }
  return out;
}

/** 点検（C1・C3）用: その回の命令の payload と、同じお客様×サイトの前回の検索 */
export async function auditUpdateContext(
  sb: SupabaseClient, row: { command_id?: string | null; property_customer_id?: string | null; site?: string | null; created_at?: string | null },
): Promise<{ command_payload: Record<string, unknown> | null; last_search_at: string | null }> {
  let command_payload: Record<string, unknown> | null = null;
  let last_search_at: string | null = null;
  try {
    if (row.command_id) {
      const c = await sb.from("automation_commands").select("payload").eq("id", row.command_id).maybeSingle();
      if (!c.error) command_payload = ((c.data as { payload?: Record<string, unknown> } | null)?.payload) ?? null;
    }
    const site = siteOfCommand(row.site);
    if (row.property_customer_id && site && row.created_at) {
      const m = await lastCompleteSearches(sb, [row.property_customer_id], { beforeIso: row.created_at, nowMs: Date.parse(row.created_at) || Date.now() });
      last_search_at = m.get(String(row.property_customer_id))?.[site] ?? null;
    }
  } catch (e) {
    console.warn("[update-days] 点検の材料を読めない:", e instanceof Error ? e.message : String(e));
  }
  return { command_payload, last_search_at };
}
