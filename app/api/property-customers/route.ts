import { NextRequest, NextResponse } from "next/server";
import { loadConditionTiers, switchStageCtxForCustomer } from "@/app/lib/condition-tiers-server";
import { enterSwitchStage, loadSwitchStageCtx, stagedOn } from "@/app/lib/switch-stage";
import { ngPointsForSearch, type NgRow } from "@/app/lib/ng-points-grounding-server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/app/lib/supabase-server";
import { recordConditionHistory, conditionSourceTag } from "@/app/lib/condition-history";
import { itemizeWants, type WantsCustomerLike } from "@/app/lib/customer-wants";
import { searchRentMinOf, type CustomerLike } from "@/app/lib/property-brain";
import { CLEAR_MANUAL_UPDATE_DAYS } from "@/app/lib/search-update-days";
import { lastSearchConditionChanges } from "@/app/lib/search-update-days-server";
import { FOCUS_TTL_MS } from "@/app/lib/search-focus";
import { areaModeForApi } from "@/app/lib/area-note-fresh";
import { listStoredTiersOf } from "@/app/lib/condition-tiers-store";
import { secondPrefCustomerOnlyOn } from "@/app/lib/condition-tiers";
import { parseListPage, lastActivityMs, parentConvIdsToFetch, loadListPage, type ActivityRow } from "@/app/lib/customer-list-page";
import { storeDesiredAreaStationsFor, desiredAreaStationsOnFor, storeFloorPlanColumnFor } from "@/app/lib/desired-area-stations-server";

// 条件変更履歴の追跡対象フィールド（condition-history.ts の TRACKED と同一）
const CONDITION_TRACKED_FIELDS = [
  "desired_area", "floor_plan", "rent_max", "rent_min",
  "walk_minutes", "move_in_time", "building_age", "initial_cost_limit", "other_requests",
  "floor_area_min", "floor_area_max", "pet", "commute_station", "commute_minutes",
  "area_mode", "preferences", "ng_points",
];

// 今日まだ未対応かどうか判定
function needsActionToday(c: { status: string; last_property_sent_at: string | null; hot_confirmed_at?: string | null; property_viewed_at?: string | null }): boolean {
  if (c.status === "new_inquiry") return true;
  const now = new Date();
  // JSTでの「今日の0時」をUTC基準で正しく計算（サーバーがUTCでも9時間ズレない）
  const jstNow = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const jstDateStr = jstNow.toISOString().slice(0, 10); // 例: "2026-07-05"（JSTの今日）
  const todayStart = new Date(`${jstDateStr}T00:00:00+09:00`);
  if (c.status === "hot") {
    const sent     = c.last_property_sent_at && new Date(c.last_property_sent_at) >= todayStart;
    const confirmed = c.hot_confirmed_at      && new Date(c.hot_confirmed_at)      >= todayStart;
    const viewed   = c.property_viewed_at     && new Date(c.property_viewed_at)    >= todayStart;
    return !sent && !confirmed && !viewed;
  }
  if (c.status === "property_search") {
    if (!c.last_property_sent_at) return true;
    return (now.getTime() - new Date(c.last_property_sent_at).getTime()) / 86400000 >= 3;
  }
  return false;
}

// 全員完了したときだけ🎉を売上番長グループに送る
async function checkAllDone(): Promise<void> {
  try {
    const token = process.env.LINE_HANBANCYO_CHANNEL_ACCESS_TOKEN ?? process.env.LINE_SUMORA_CHANNEL_ACCESS_TOKEN;
    if (!token) return;
    let groupId: string | null = process.env.LINE_STAFF_GROUP_ID ?? null;
    if (!groupId) {
      const { data: grp } = await supabase.from("hanbancyo_settings").select("value").eq("key", "group_id").maybeSingle();
      groupId = (grp?.value as string) ?? null;
    }
    if (!groupId) return;

    const { data } = await supabase
      .from("property_customers")
      .select("status, last_property_sent_at, hot_confirmed_at, property_viewed_at")
      .in("status", ["new_inquiry", "hot", "property_search"]);
    if (!data || data.length === 0) return;

    const remaining = (data as Array<{ status: string; last_property_sent_at: string | null; hot_confirmed_at: string | null; property_viewed_at: string | null }>)
      .filter(needsActionToday).length;
    if (remaining > 0) return;

    await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ to: groupId, messages: [{ type: "text", text: "🎉 本日の物件出し全員完了！\nお疲れ様でした！" }] }),
    });
  } catch { /* 失敗は無視 */ }
}

// 2026-10-06 v2.5.80（⑯）竹内「物件検索する際の拡張ツールを開く際も重すぎる」: 拡張の一覧は ?view=list で軽い形を受ける。
//   実測（本番 325人）: 既定の形は 1.69MB（br 圧縮で 324KB）・3.0秒。重い所は 要望の項目（want_items 250KB・行ごとに計算）・
//   会話の最後の発言（linked_conversation 132KB）・ai_summary_json 106KB・ai_summary 93KB・raw_format_text 38KB。
//   一覧に要らない物（会話の要約・人物像・申込フォームの原文・条件の要約・要望の項目の計算・会話の最後の発言と画像）を外す。
//   お客様を開いた時は今まで通り ?id= で全部を受ける（拡張の fetchFreshCustomer）。既定（view なし）の形は変えない（⑫ の /conditions・アプリが使う）
const LIST_DROP = ["ai_summary", "ai_summary_json", "personality_profile", "raw_format_text", "condition_summary", "condition_summary_hash"] as const;

// 2026-10-07 v2.5.87 竹内「拡張ツールのお客さん一覧が表示されるときかなり重い」:
//   ① ?view=list は DB から重い列を読まない（旧は select("*") で 781KB を読んでから外していた＝DB 0.4〜1.0秒 → 列を選ぶと 459KB・0.24〜0.41秒）。
//      列の名前は書き並べない（新しい列を足した時に一覧から漏れる）＝1行だけ select("*") で今の列を知り、LIST_DROP を外した列で読む（関数の中で覚える・失敗は "*"）。
//   ② ?view=list&limit=N は「最新 N 人（updated_at 順）＋会話から物件検索の印の人」だけ（拡張の前回の一覧が無い時に先に出す・全員はその後に届く）。
//      会話もその人たちの分だけ読む
let _listColumns: string | null = null;
async function listColumns(): Promise<string> {
  if (_listColumns) return _listColumns;
  try {
    const { data, error } = await supabase.from("property_customers").select("*").limit(1);
    if (error || !data || !data[0]) return "*";
    const drop = new Set<string>(LIST_DROP);
    _listColumns = Object.keys(data[0]).filter((k) => !drop.has(k)).join(",");
    return _listColumns;
  } catch { return "*"; }
}
const LIST_HEAD_MAX = 200;

type PcRow = Record<string, unknown> & { id: string; parent_customer_id?: string | null };
type ConvRow = { id: string; property_customer_id: string; last_sender: string | null; updated_at: string | null; account: string | null; status: string | null; is_hot: boolean | null; is_flagged: boolean | null; [k: string]: unknown };
type FocusRow = { property_customer_id: string; requested_at: string; requested_by: string | null; device: string | null };
// 一覧（?view=list）が会話から使う列だけ（会話の最後の発言・画像・名前は一覧で使わない＝142KB → 62KB）
const LIST_CONV_COLS = "id, property_customer_id, last_sender, updated_at, account, status, is_hot, is_flagged";

// 2026-10-06 会話画面の「🔍 物件検索」の印（property_search_focus・24時間以内）を各行の search_focus に載せる。
//   拡張（search-focus.js）が「押した後に検索・送付していない」物を一覧の一番上に出す。表が無い（本番未作成）・失敗は印なしで続ける
async function loadFocusRows(ids: string[] | null): Promise<FocusRow[]> {
  try {
    let q = supabase.from("property_search_focus").select("property_customer_id, requested_at, requested_by, device")
      .gte("requested_at", new Date(Date.now() - FOCUS_TTL_MS).toISOString());
    if (ids) q = q.in("property_customer_id", ids);
    const { data: f, error: fe } = await q;
    return fe ? [] : ((f ?? []) as FocusRow[]);
  } catch { return []; }
}
function toFocusMap(rows: FocusRow[]) {
  return new Map(rows.map((f) => [f.property_customer_id, { at: f.requested_at, by: f.requested_by ?? null, device: f.device ?? null }]));
}
// 2026-10-20 竹内さんの決定 B（209b9a92）: 拡張でお客様カードを選ぶ所にアカウント（スモラ・イエヤス・ギガ賃貸）を出す。
//   カードの account 列は空や会話と違う物が多い（実測 2026-10-20: 結んだ 257枚のうち 221枚が会話のアカウントと違う）ので、結んだ会話のアカウントを全部返す。
//   1枚のカードに別のアカウントの会話が2つ以上結ばれている事がある（14枚）＝ convMap（1会話だけ）では片方が消えるので、全部を並べる
function toAccountsMap(rows: ReadonlyArray<ConvRow>): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const r of rows) {
    if (!r.property_customer_id || !r.account) continue;
    const a = m.get(r.property_customer_id) ?? [];
    if (!a.includes(r.account)) a.push(r.account);
    m.set(r.property_customer_id, a);
  }
  return m;
}
function linkedAccountsOf(c: PcRow, acctMap: Map<string, string[]>): string[] {
  return acctMap.get(c.id) ?? (c.parent_customer_id ? acctMap.get(c.parent_customer_id) ?? [] : []);
}
function toListRow(c: PcRow, convMap: Map<string, ConvRow>, focusMap: ReturnType<typeof toFocusMap>, acctMap: Map<string, string[]> = new Map()): Record<string, unknown> {
  const o: Record<string, unknown> = { ...c };
  for (const k of LIST_DROP) delete o[k];
  const conv = convMap.get(c.id) ?? (c.parent_customer_id ? convMap.get(c.parent_customer_id) ?? null : null);
  o.rent_min_search = searchRentMinOf(c as unknown as CustomerLike)?.yen ?? null;
  o.is_linked = convMap.has(c.id) || (!!c.parent_customer_id && convMap.has(c.parent_customer_id));
  o.linked_conversation = conv ? { id: conv.id, property_customer_id: conv.property_customer_id, last_sender: conv.last_sender, updated_at: conv.updated_at, account: conv.account, status: conv.status, is_hot: conv.is_hot, is_flagged: conv.is_flagged } : null;
  o.linked_accounts = linkedAccountsOf(c, acctMap);
  o.search_focus = focusMap.get(c.id) ?? null;
  o.list_view = true; // 一覧の軽い形の印（拡張はお客様を開く時に ?id= で全部を取り直す）
  // 2026-12-05 作業員L 2代目（FORM_AREA_NOTE）: 範囲を書いた後に desired_area が変わった行は area_mode を返さない（拡張の自動の補正に任せる・area-note-fresh）
  if ("area_mode" in o) o.area_mode = areaModeForApi(c as never);
  // 2026-12-27 統括役（SECOND_PREF_CUSTOMER_ONLY・既定 off）: 保存した段が古い作り方（推測の第二を含みうる）の時は一覧でも第二の段を見せない（?id= と同じ考え・listStoredTiersOf）
  if (o.condition_tiers) o.condition_tiers = listStoredTiersOf(o.condition_tiers, secondPrefCustomerOnlyOn());
  return o;
}
/**
 * 2026-12-20 COND_CHANGE_UPDATE_14（KB 300dd028・既定 off）: 各行に condition_changed_at（検索の条件の最後の変更・30日以内・status/入居時期/初期費用の上限は数えない）。
 *   スイッチが off の時は付けない（＝拡張は今まで通り）。拡張は「condition_changed_at が 送信と確認の新しい方 より後（または送信・確認が無い）なら、手の値が無い時の更新日を 14」にする
 *   （rp-update-days.effectiveRpUpdateDaysWithCondChange と同じ線）。読めない時も付けない
 */
async function withConditionChangedAt<T extends object>(rows: T[], ids: string[] | null): Promise<T[]> {
  if (!rows.length || !stagedOn("COND_CHANGE_UPDATE_14")) return rows;
  try {
    const m = await lastSearchConditionChanges(supabase as unknown as SupabaseClient, ids);
    for (const r of rows) (r as Record<string, unknown>).condition_changed_at = m.get(String((r as { id?: unknown }).id ?? "")) ?? null;
  } catch (e) { console.warn("[property-customers] condition_changed_at skipped:", e instanceof Error ? e.message : String(e)); }
  return rows;
}

/**
 * 2026-12-27 統括役（SECOND_PREF_CHILD・既定 off・竹内さん 12/27「○○さん（第一希望）　○○さん（第二希望）のように」KB 05e032a2）:
 *   一覧と1人の行に第一希望・第二希望の印（pref_label・display_name・second_pref_child_id・second_pref_parent_id・second_pref_hold・second_pref_parent_status）。
 *   第二希望の行の status は第一希望の行が止まっている状態（申込中・検討中 等）ならその状態。off は行をそのまま返す（second-pref-child-server）
 */
async function withSecondPref<T extends object>(rows: T[]): Promise<T[]> {
  const sp = await import("@/app/lib/second-pref-child-server");
  return (await sp.withSecondPrefFieldsFor(supabase as unknown as SupabaseClient, rows as never)) as unknown as T[];
}

// ?view=list&limit=N: 最新 N 人（updated_at 順）＋会話から物件検索の印の人（N 人の外でも）。各行に list_head=true（拡張は全員が届くまでの仮の表示に使う）
async function listHead(n: number) {
  const cols = await listColumns();
  const focusRows = await loadFocusRows(null);
  const [{ data: top, error }, { data: pinned }] = await Promise.all([
    supabase.from("property_customers").select(cols).or("status.is.null,status.neq.merged").order("updated_at", { ascending: false }).limit(n), // 2026-12-09 作業員D（竹内さんの決め 12/09）: 写しの行（status merged・customer-merged.ts）は外す
    focusRows.length
      ? supabase.from("property_customers").select(cols).in("id", focusRows.map((f) => f.property_customer_id))
      : Promise.resolve({ data: [] as unknown[] }),
  ]);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const rows: PcRow[] = [];
  const seen = new Set<string>();
  for (const r of [...((top ?? []) as unknown as PcRow[]), ...((pinned ?? []) as unknown as PcRow[])]) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    rows.push(r);
  }
  const convIds = [...new Set(rows.flatMap((r) => [r.id, r.parent_customer_id].filter((x): x is string => !!x)))];
  const { data: convData } = convIds.length
    ? await supabase.from("conversations").select(LIST_CONV_COLS).in("property_customer_id", convIds)
    : { data: [] as unknown[] };
  const convMap = new Map(((convData ?? []) as unknown as ConvRow[]).map((c) => [c.property_customer_id, c]));
  const acctMap = toAccountsMap((convData ?? []) as unknown as ConvRow[]);
  const focusMap = toFocusMap(focusRows);
  const out = await withSecondPref(await withConditionChangedAt(rows.map((c) => ({ ...toListRow(c, convMap, focusMap, acctMap), list_head: true })), rows.map((r) => r.id)));
  return NextResponse.json(out, { headers: { "Cache-Control": "no-store, must-revalidate" } });
}

// 2026-12-20 作業員W2: ?view=list&limit=50&offset=N — 最後に動きのあった順の N〜N+limit 人だけ（行の形は今の一覧と同じ toListRow）。
//   並べるために読むのは id・updated_at・parent_customer_id と会話の property_customer_id・updated_at だけ（軽い）。重い列はそのページの人だけ読む
async function listPage(page: { limit: number; offset: number }) {
  // 2026-12-23 作業員W2（台帳 #1481・LIST_PAGE_PARALLEL 既定 off）: 読みの並べ方だけを customer-list-page.loadListPage に移した（off＝今までと同じ順番の5回・on＝同時に2回）。返す中身は変えない
  const t0 = Date.now();
  // 2026-12-23 作業員W2（台帳 #1481・統括役「入れ物の外で読んでいる」・station-map bdeab349c と同じ型）: 入れ物の外の stagedOn は、その実体が5分以内に
  //   段の表を読めていた時だけ表の段が効く（冷えた実体・間の空いた実体は env だけ＝off）。表で all にした LIST_PAGE_PARALLEL と、
  //   この番で読む名前（本番ログ 12/23 21:44 で入れ物の外: COND_CHANGE_UPDATE_14・AREA_MODE_DIST_MORE ほか）が、どの実体でも暖かい実体と同じ答えになるよう、表を読んで入れ物に入ってから段を読む。
  //   会話 id は渡さない（null）＝入れ物の外の表の読み（SWITCH_NO_CTX_TABLE・all）と同じ答え。pct・yuma の段は今と同じく効かない（新しい状態を作らない）。
  //   待ちを増やさない: 一番目の読み（物件検索の印）を先に始めてから表を待つ（off は最初の1回・on は同時の4本の1本＝順も中身も同じ）。
  //   loadFocusRows は失敗を [] で返す（reject しない）ので、待つ間に落ちる事は無い
  const focusP = loadFocusRows(null);
  enterSwitchStage(await loadSwitchStageCtx(null));
  const parallel = stagedOn("LIST_PAGE_PARALLEL");
  const loaded = await loadListPage<PcRow, ConvRow, FocusRow>({
    focus: () => focusP,
    index: async () => {
      const { data, error } = await supabase.from("property_customers").select("id, updated_at, parent_customer_id").or("status.is.null,status.neq.merged");
      return { data: (data ?? null) as unknown as ActivityRow[] | null, error };
    },
    convIndex: async () => {
      const { data } = await supabase.from("conversations").select("property_customer_id, updated_at").not("property_customer_id", "is", null);
      return { data: (data ?? null) as unknown as Array<{ property_customer_id?: string | null; updated_at?: string | null }> | null };
    },
    columns: () => listColumns(),
    full: async (cols, ids) => {
      const { data, error } = await supabase.from("property_customers").select(cols).in("id", ids);
      return { data: (data ?? null) as unknown as PcRow[] | null, error };
    },
    conv: async (customerIds) => {
      const { data } = await supabase.from("conversations").select(LIST_CONV_COLS).in("property_customer_id", customerIds);
      return { data: (data ?? null) as unknown as ConvRow[] | null };
    },
  }, page, parallel);
  if (!loaded.ok) return NextResponse.json({ error: loaded.error }, { status: 500 });
  const { rows, convData, convAt, focusAt, cut } = loaded;
  const convMap = new Map(convData.map((c) => [c.property_customer_id, c]));
  const acctMap = toAccountsMap(convData);
  const focusMap = toFocusMap(loaded.focusRows);
  const condRound = rows.length && stagedOn("COND_CHANGE_UPDATE_14") ? 1 : 0;
  const out = await withSecondPref(await withConditionChangedAt(rows.map((c) => ({ ...toListRow(c, convMap, focusMap, acctMap), last_activity_at: new Date(lastActivityMs(c as unknown as ActivityRow, convAt, focusAt) || 0).toISOString() })), rows.map((r) => r.id)));
  try { console.log(JSON.stringify({ tag: "property-customers:list-page", ms: Date.now() - t0, rounds: loaded.rounds + condRound, parallel, rows: rows.length, reread: loaded.reread })); } catch { /* 記録だけ */ }
  return NextResponse.json({
    rows: out, total: cut.total, offset: page.offset, limit: page.limit,
    next_offset: cut.next_offset, has_more: cut.has_more, order: "last_activity",
  }, { headers: { "Cache-Control": "no-store, must-revalidate" } });
}

export async function GET(req: NextRequest) {
  const sp = new URL(req.url).searchParams;
  const singleId = sp.get("id");
  const listView = !singleId && sp.get("view") === "list";
  // 2026-12-20 作業員W2（竹内さん「通常５０人でそこから押すごとにてんかい」）: offset を付けた時だけページの形（最新順・total・has_more）。付けない時は今まで通り
  const page = listView ? parseListPage(sp) : null;
  if (page) return listPage(page);
  const headN = listView ? Math.min(LIST_HEAD_MAX, Math.max(0, Math.floor(Number(sp.get("limit")) || 0))) : 0;
  if (listView && headN > 0) return listHead(headN);
  // 2026-12-03 作業員D: 1人の時だけ段階の入れ物に入る（rollout_overrides の all／yuma を condition_tiers 等に届ける・API_SWITCH_STAGE_ENTRY 既定 off）
  if (singleId) {
    const ctx = await switchStageCtxForCustomer(supabase as unknown as SupabaseClient, singleId);
    if (ctx) enterSwitchStage(ctx);
  }
  const pcQuery = singleId
    ? supabase.from("property_customers").select("*").eq("id", singleId)
    : supabase.from("property_customers").select(listView ? await listColumns() : "*").or("status.is.null,status.neq.merged").order("updated_at", { ascending: false }); // 2026-12-09 作業員D（竹内さんの決め 12/09）: 写しの行（status merged・customer-merged.ts）は外す
  // 2026-12-20 作業員W2（CUSTOMER_ID_CONV_NARROW 既定 off）: ?id= の1人の時、結んだ会話を全部（2.4〜4.8秒）読まずに本人と親の分だけ読む（応答の形は同じ）
  const narrowConv = !!singleId && stagedOn("CUSTOMER_ID_CONV_NARROW");
  const convCols = listView ? LIST_CONV_COLS : "id, property_customer_id, last_message, last_sender, updated_at, account, status, profile_image_url, customer_name, is_hot, is_flagged";
  const [{ data: rawData, error }, { data: convData0 }, focusRows] = await Promise.all([
    pcQuery,
    narrowConv
      ? supabase.from("conversations").select(convCols).eq("property_customer_id", singleId as string)
      : supabase.from("conversations").select(convCols).not("property_customer_id", "is", null),
    loadFocusRows(singleId ? [singleId] : null),
  ]);
  const focusMap = toFocusMap(focusRows);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const data = (rawData ?? []) as unknown as PcRow[];
  let convData = convData0;
  if (narrowConv) {
    const parents = parentConvIdsToFetch(data, [singleId as string]);
    if (parents.length) {
      const { data: pConv } = await supabase.from("conversations").select(convCols).in("property_customer_id", parents);
      convData = [...((convData0 ?? []) as unknown[]), ...((pConv ?? []) as unknown[])] as typeof convData0;
    }
  }
  const convMap = new Map(((convData ?? []) as unknown as ConvRow[]).map((c) => [c.property_customer_id, c]));
  const acctMap = toAccountsMap((convData ?? []) as unknown as ConvRow[]);
  if (listView) {
    const rows = await withSecondPref(await withConditionChangedAt(data.map((c) => toListRow(c, convMap, focusMap, acctMap)), null));
    return NextResponse.json(rows, { headers: { "Cache-Control": "no-store, must-revalidate" } });
  }
  const result = data.map((c) => ({
    ...c,
    // 2026-12-05 作業員L 2代目（FORM_AREA_NOTE）: 範囲を書いた後に desired_area が変わった行は area_mode を返さない（area-note-fresh）
    area_mode: areaModeForApi(c as never),
    // 2026-09-29 要望の項目（設備／NG／その他・純関数 customer-wants.itemizeWants）。拡張の popup の条件の表示が読む（検索には入れない）
    want_items: itemizeWants(c as WantsCustomerLike),
    // 2026-10-02 ⑫ 竹内さんの決定: 検索に入れる家賃の下限（書いた下限・無ければ おおよその下限 × 保留の線＝採点で保留になる所より下は探さない）。
    //   顧客の行には書かない（使う時に property-brain.searchRentMinOf の1か所で出す）。拡張は rent_min_search を rent_min より先に読む
    rent_min_search: searchRentMinOf(c as CustomerLike)?.yen ?? null,
    // 2026-10-06 ⑫（ゆいと）: 2つ目の探し物の行（子・「ゆいと（物置）」）は会話の紐付けが親にある → 親の会話を出す（拡張・一覧で送る先・LINE が分かる）
    is_linked: convMap.has(c.id) || (!!c.parent_customer_id && convMap.has(c.parent_customer_id)),
    linked_conversation: convMap.get(c.id) ?? (c.parent_customer_id ? convMap.get(c.parent_customer_id) ?? null : null),
    linked_accounts: linkedAccountsOf(c, acctMap),
    search_focus: focusMap.get(c.id) ?? null,
  }));
  await withConditionChangedAt(result, singleId ? [singleId] : null);
  // 2026-12-02 作業員D（竹内さん 12/02 昼・物件出しの条件の段）: 1人の時だけ condition_tiers（第一・第二の段＋エリアの駅の一覧）を足す。
  //   スイッチ PROPERTY_CONDITION_TIERS（既定 off）・今の列は変えない＝古い拡張はこの欄を読まないだけ。一覧（?view=list）では作らない（会話を読むため）
  // 2026-12-08 作業員L 2代目（竹内さんの依頼 12/08・CONDITION_TIERS_STORE）: 列 condition_tiers（保存した段）は1人の時だけ返す（一覧・複数では今まで通り返さない）
  if (!(singleId && result.length === 1)) for (const r of result as Array<Record<string, unknown>>) delete r.condition_tiers;
  if (singleId && result.length === 1) {
    // 2026-12-15 作業員W3（CUSTOMER_TIERS_ON_READ・既定 off・案A）: 地図がまだ無く今の列から作れる客だけ、書いた後の1か所を1回通す（line-webhook の新規登録の客の合流）
    const onRead = await (await import("@/app/lib/customer-created-tiers")).ensureTiersOnRead(supabase as unknown as SupabaseClient, singleId, "get_customer", { row: result[0] as Record<string, unknown> });
    if (onRead.done) (result[0] as Record<string, unknown>).condition_tiers = onRead.conditionTiers ?? null;
    const storedTiers = (result[0] as Record<string, unknown>).condition_tiers ?? null;
    delete (result[0] as Record<string, unknown>).condition_tiers;
    const ct = await loadConditionTiers(supabase as unknown as SupabaseClient, result[0] as unknown as Parameters<typeof loadConditionTiers>[1]);
    // 2026-12-05 作業員L 2代目: エリアにサイトごとの駅・区の表記（CONDITION_TIERS_SITES・既定 off＝今と同じ）
    const liveTiers = ct ? await (await import("@/app/lib/condition-tiers-sites")).withTiersSites(supabase as unknown as SupabaseClient, ct) : null;
    // 2026-12-08 作業員L 2代目: 保存した段があれば tiers・retry はそれ（条件を書いた後に作った段＝読みの1か所）。無い・off の時は今まで通りその場の段
    const cst = await import("@/app/lib/condition-tiers-store");
    // 2026-12-27 統括役（SECOND_PREF_CUSTOMER_ONLY・既定 off）: on の時、古い作り方で保存した段（推測の第二を含みうる）は重ねない（condition-tiers-store.tiersForResponse）
    const outTiers0 = cst.tiersForResponse(liveTiers as unknown as Record<string, unknown> | null, storedTiers, cst.conditionTiersStoreOn(), { customerOnly: (await import("@/app/lib/condition-tiers")).secondPrefCustomerOnlyOn() });
    // 2026-12-08 夜 作業員D（竹内さんの決め 12/08 夕・AREA_SECOND_TIER・既定 off）: 返す段（保存した段を重ねた後）に段ごとのエリア（tiers[].area）を付ける
    const outTiers = outTiers0 ? await (await import("@/app/lib/area-second-tier")).withAreaSecondTier(supabase as unknown as SupabaseClient, outTiers0 as unknown as import("@/app/lib/condition-tiers").ConditionTiers) : null;
    // 2026-12-09 作業員D（PREF_MAP_TIERS・PREF_MAP_RELAX_ORDER・既定 off）: こだわりの地図（保存した condition_tiers.pref_map）で第二の段を決め、ゆるめる順を付ける。地図なし・off は今のまま
    const outTiersPref = outTiers ? (await import("@/app/lib/pref-map-tiers")).withPrefMapTiers(outTiers as unknown as import("@/app/lib/condition-tiers").ConditionTiers, storedTiers) : null;
    // 2026-12-09 作業員E ⑨（PREF_MAP_AREA_UNREAD・既定 off）: エリアの読めない語の「要確認」の行に地図の強さ（地図なし・off は今のまま）
    const outTiersUnread = outTiersPref ? (await import("@/app/lib/pref-map-area-unread")).withAreaUnreadPrefMap(outTiersPref, storedTiers) : null;
    // 2026-12-27 統括役（SECOND_PREF_CHILD・SECOND_PREF_CUSTOMER_ONLY 既定 off）: 第二希望の行がある第一希望の行は第二の段を外す（同じ人の中で第二へ進まない）・
    //   第二希望の行は第二の段なし（second_state self）・項目ごとの状態と根拠（second_pref）。off は今まで通り
    const spSrv = await import("@/app/lib/second-pref-child-server");
    const outTiersSp = outTiersUnread ? await spSrv.secondPrefTiersForApi(supabase as unknown as SupabaseClient, result[0] as never, outTiersUnread as unknown as Record<string, unknown>) : null;
    if (outTiersSp) (result[0] as Record<string, unknown>).condition_tiers = outTiersSp;
    if ((await import("@/app/lib/second-pref-child")).secondPrefChildOn()) {
      const spm = spSrv.secondPrefForApi(storedTiers);
      if (spm) (result[0] as Record<string, unknown>).second_pref = spm;
    }
    // 2026-12-08 作業員L 2代目（竹内さん 12/08 検索の形）: ブレインが決めた検索の形（所在地／駅／段分け・根拠・確かさ・要確認）を保存がある時だけ返す
    const searchMode = cst.storedSearchModeOf(storedTiers);
    if (searchMode) (result[0] as Record<string, unknown>).search_mode = searchMode;
    // 2026-12-02 夜 作業員D: NG の欄は芯のある節だけを返す（NG_POINTS_GROUNDED・既定 off・元は ng_points_raw）
    Object.assign(result[0] as Record<string, unknown>, await ngPointsForSearch(supabase as unknown as SupabaseClient, result[0] as unknown as NgRow));
    // 2026-12-08 作業員D（竹内さんの依頼 12/08・物件検索の条件整理）: desired_area が駅の列挙の時、駅ごとの各サイトの路線（station_map のまま）を area_plan に（AREA_PLAN_SITES_API・段・既定 off）
    try {
      const aps = await import("@/app/lib/area-plan-sites");
      const names = aps.areaPlanSitesOn() ? aps.areaPlanStationNames((result[0] as { desired_area?: string | null }).desired_area) : null;
      if (names) {
        const { data: smRows } = await supabase.from("station_map").select("token, realpro_lines, itandi_lines, reins_line").in("token", names);
        const plan = aps.areaPlanSitesOf((result[0] as { desired_area?: string | null }).desired_area, (smRows ?? []) as import("@/app/lib/area-plan-sites").AreaPlanSiteRow[]);
        if (plan) (result[0] as Record<string, unknown>).area_plan = plan;
      }
    } catch (e) { console.warn("[property-customers] area_plan skipped:", e instanceof Error ? e.message : String(e)); }
    // 2026-12-11 作業員D（統括役・Cursor 渡し書きの 5・竹内さん 12/05「読みはサーバーの1か所に」・MOVE_IN_RANGE_API 既定 off）:
    //   入居時期の文を日付の範囲（from/to）と急ぎ／未定に（move-in-range.ts）。年の無い月は入居時期を最後に直した日（条件の履歴→作った日）から読む。読めない文は from/to null・kind unread・raw
    if (stagedOn("MOVE_IN_RANGE_API")) {
      try {
        const row = result[0] as { id: string; move_in_time?: string | null; created_at?: string | null };
        let setAtIso: string | null = row.created_at ?? null;
        const { data: h } = await supabase.from("property_condition_history").select("created_at").eq("property_customer_id", row.id).eq("changed_field", "move_in_time").order("created_at", { ascending: false }).limit(1).maybeSingle();
        if ((h as { created_at?: string } | null)?.created_at) setAtIso = (h as { created_at: string }).created_at;
        const { moveInRangeOf } = await import("@/app/lib/move-in-range");
        (result[0] as Record<string, unknown>).move_in_range = moveInRangeOf(row.move_in_time ?? null, { nowIso: new Date().toISOString(), setAtIso });
      } catch (e) { console.warn("[property-customers] move_in_range skipped:", e instanceof Error ? e.message : String(e)); }
    }
  }
  return NextResponse.json(await withSecondPref(result), {
    headers: { "Cache-Control": "no-store, must-revalidate" },
  });
}

export async function POST(req: NextRequest) {
  let body = await req.json();
  // 2026-12-08 作業員D（竹内さんの依頼 12/08・DESIRED_AREA_STATIONS_STORE 既定 off）: エリアを駅の表（station_map）の token の列挙で書く（元の言い方は other_requests の先頭・desired-area-stations.ts）
  if (body && typeof body === "object" && !Array.isArray(body)) body = (await storeDesiredAreaStationsFor(supabase as unknown as SupabaseClient, "screen_new", body as Record<string, unknown>, null)).updates;
  const { error, data } = await supabase
    .from("property_customers")
    .insert(body)
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  // 2026-12-15 作業員W3（CUSTOMER_CREATED_TIERS・既定 off）: 画面で作った直後に条件の段と地図を作る（書いた後の1か所に合流）
  await (await import("@/app/lib/customer-created-tiers")).afterCustomerCreated(supabase as unknown as SupabaseClient, (data as { id?: string } | null)?.id, "screen_new");
  return NextResponse.json(data, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const body = await req.json();
  const { id, ...fields } = body;

  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }

  // 2026-10-06 送った・確認した印（前回が動く）→ 手で選んだ更新日は自動に戻す（同じ PATCH で明示した時は除く・search-update-days.ts）
  if ((fields.last_property_sent_at || fields.property_viewed_at) && !("rp_update_days" in fields) && !("itandi_update_days" in fields)) {
    Object.assign(fields, CLEAR_MANUAL_UPDATE_DAYS);
  }

  // 物件送信（last_property_sent_at 更新）時の自動ステータス処理
  if ("last_property_sent_at" in fields && !("status" in fields)) {
    const { data: current } = await supabase
      .from("property_customers")
      .select("id, status, property_send_count")
      .eq("id", id)
      .maybeSingle();

    if (current?.status === "new_inquiry") {
      // 新規問い合わせ → 毎日物件出しに自動昇格
      fields.status = "hot";
      fields.property_send_count = 1;
    } else if (current?.status === "hot") {
      // 毎日物件出しの場合: 返信状況を確認してカウント管理
      const newCount = ((current.property_send_count as number) ?? 0) + 1;

      // 紐付き会話の最終送信者を確認（返信があればカウントリセット）
      // GETと同じく property_customer_id で直接紐付け（line_user_id が null でも判定できる）
      const { data: conv } = await supabase
        .from("conversations")
        .select("last_sender")
        .eq("property_customer_id", id)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const lastSender: string | null = conv?.last_sender ?? null;

      const hasCustomerReply = lastSender === "customer";
      if (hasCustomerReply) {
        // お客さんから返信あり → カウントリセット
        fields.property_send_count = 1;
      } else if (newCount >= 2) {
        // 返信なしで2回送信 → 物件出しにダウングレード
        fields.status = "property_search";
        fields.property_send_count = 0;
      } else {
        fields.property_send_count = newCount;
      }
    }
  }

  // 2026-12-08 作業員D（竹内さんの依頼 12/08・DESIRED_AREA_STATIONS_STORE 既定 off）: エリアを駅の表（station_map）の token の列挙で書く（元の言い方は other_requests の先頭・desired-area-stations.ts）
  //   12/08 夕: 段は会話の入れ物の中で読む（desiredAreaStationsOnFor・外で読むと表の段が効かない）
  const areaStage = typeof fields.desired_area === "string" ? await desiredAreaStationsOnFor(supabase as unknown as SupabaseClient, { customerId: id }) : null;
  if (typeof fields.desired_area === "string" && areaStage?.on) {
    const { data: areaCur } = await supabase.from("property_customers").select("other_requests, commute_station").eq("id", id).maybeSingle();
    const ds = await storeDesiredAreaStationsFor(supabase as unknown as SupabaseClient, "screen_edit", fields, (areaCur ?? null) as { other_requests?: unknown; commute_station?: unknown } | null, { ctx: areaStage.ctx });
    if (ds.changed) Object.assign(fields, ds.updates);
  }
  // 2026-12-11 作業員D（統括役・FLOOR_PLAN_COLUMN_SYMBOLS 既定 off）: 画面の保存でも間取りの欄を記号にそろえる（文の部分は other_requests の先頭・否定の言い方は書き換えない）
  if (typeof fields.floor_plan === "string") await storeFloorPlanColumnFor(supabase as unknown as SupabaseClient, "screen_edit", fields, null, { customerId: id });
  // 条件フィールドが含まれる場合、UPDATE前に旧値を取得（変更履歴の diff 用）
  const trackedInPatch = CONDITION_TRACKED_FIELDS.filter((f) => f in fields);
  let oldConditionRow: Record<string, unknown> | null = null;
  if (trackedInPatch.length > 0) {
    const { data: oldRow } = await supabase
      .from("property_customers")
      .select(trackedInPatch.join(","))
      .eq("id", id)
      .maybeSingle();
    oldConditionRow = (oldRow as Record<string, unknown> | null) ?? null;
  }

  const { error, data } = await supabase
    .from("property_customers")
    .update(fields)
    .eq("id", id)
    .select()
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // 条件変更を履歴化（fire-and-forget・UPDATE成功後のみ）
  if (trackedInPatch.length > 0) {
    void recordConditionHistory(supabase, String(id), oldConditionRow, fields, conditionSourceTag("screen_edit"))
      .catch((e) => console.warn("[condition-history] PATCH:", e));
  }

  // 物件送った or 確認済みのとき: 全員完了チェック（fire-and-forget）
  if ("last_property_sent_at" in body || "property_viewed_at" in body) {
    void checkAllDone();
  }

  return NextResponse.json(data);
}

export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");

  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }

  const { error } = await supabase
    .from("property_customers")
    .delete()
    .eq("id", id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
