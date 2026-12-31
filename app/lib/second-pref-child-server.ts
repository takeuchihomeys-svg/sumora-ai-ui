// app/lib/second-pref-child-server.ts — お客様が言った第二希望を別の行「○○（第二希望）」に書く・合わせる・API に印を付ける（DB・SECOND_PREF_CHILD 既定 off・2026-12-27 統括役）
//   決め方（純関数）は second-pref-child.ts／並び・名前は second-pref-view.ts。前例は物置の行（secondary-profile-server.ts・KB 621bb098）。
//   竹内さんの決め 12/27: a4fa6861（言った時だけ）・05e032a2（独立した項目）・493462d9（第一と同じ項目を全部埋める）・0d3f4fd4（AIX（選択）／AIX（自動））
//   ⚠ 子の行は消さない（第一希望の読みから第二希望が消えても残す＝消すのは竹内さんの判断）。手で作った第二希望の行（印 second_pref の無い行）は触らない
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildConditionTiers, type ConditionTiers } from "./condition-tiers";
import { storedConditionTiersOf } from "./condition-tiers-store";
import { readRowsUpTo } from "./read-all-rows";
import { keepExtrasOf } from "./pref-map";
import {
  SECOND_PREF_LABEL, SECOND_PREF_COLUMNS, secondPrefChildOn, customerTierOf, planPrefChild, secondPrefMetaOf, syncSecondPrefChild,
  secondPrefChildTiersOf, secondPrefNoteLine, parentTiersWithoutSecond, secondStateOf, type SecondPrefParent, type SecondPrefMeta, type SecondPrefSkip,
} from "./second-pref-child";
import { secondPrefCustomerOnlyOn } from "./condition-tiers";
import { withPrefFields, effectiveSecondPrefStatus, FIRST_PREF_LABEL, THIRD_PREF_LABEL, PREF_CHILD_LABELS, type PrefChildLink, type PrefRowLike } from "./second-pref-view";
// 2026-12-28 作業員W1（#2024 ②③・KB 442c1650／b85c5702）: 第三希望の行（profile_label 第三希望）も第二希望の行と同じ形で作る・合わせる・印を付ける。
//   ② 印 customer_only の段はエリアがあれば必ず駅の表を読む（沿線の駅の第二＝withAreaSecondTier が作る・12/09 の決め）
//   ⑤ 索引（1人の第一希望に段ごとに行は1つ・#2023）が当たった時（23505）は作らない（同じ段の行がもう有る）

type Env = Record<string, string | undefined>;
const envOf = (env?: Env): Env => env ?? (typeof process !== "undefined" ? process.env : {});
const jstStamp = () => {
  const j = new Date(Date.now() + 9 * 3600_000);
  return `${j.getUTCMonth() + 1}/${j.getUTCDate()} ${String(j.getUTCHours()).padStart(2, "0")}:${String(j.getUTCMinutes()).padStart(2, "0")}`;
};
// 2026-12-28: SECOND_PREF_COLUMNS に追加条件が入った＝同じ列を2回書かない（Set で1つに）
const PARENT_COLS = [...new Set(["id", "customer_name", "status", "account", "assignee", "parent_customer_id", "profile_label", "additional_conditions", ...SECOND_PREF_COLUMNS])].join(",");
const CHILD_COLS = ["id", "customer_name", "status", "parent_customer_id", "profile_label", "condition_tiers", ...SECOND_PREF_COLUMNS].join(",");
type Row = Record<string, unknown> & { id: string };

export type SecondPrefRoute = { handled: boolean; action: "off" | "skip" | "created" | "synced" | "same" | "error"; why: string; childId?: string | null; saved?: boolean };

/** 鍵の並びによらない JSON（比べる用） */
const stableJson = (x: unknown): string => JSON.stringify(x, (_k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v));
/** 第二希望の行の列 condition_tiers が同じか（純関数・作った時刻 at は見ない） */
export function sameChildTiers(cur: unknown, next: Record<string, unknown>): boolean {
  if (!cur || typeof cur !== "object" || Array.isArray(cur)) return false;
  return stableJson({ ...(cur as Record<string, unknown>), at: "" }) === stableJson({ ...next, at: "" });
}

/** 第二希望の行の段と印（純関数）: 段は欄だけで作る（第二の段なし）・保存の形に・印と地図（pref_map・search_mode）は残す */
export function childConditionTiersOf(columns: Record<string, unknown>, parentId: string, meta: SecondPrefMeta | null, cur: unknown, nowIso: string, env?: Env): Record<string, unknown> {
  const tiers = secondPrefChildTiersOf(buildConditionTiers({ columns: columns as never, env: envOf(env) }), parentId);
  const stored = storedConditionTiersOf(tiers, nowIso);
  return { ...(stored ?? {}), ...keepExtrasOf(cur), ...(meta ? { second_pref: meta } : {}) };
}

/**
 * 条件を書いた後（condition-tiers-store.saveConditionTiersAfterWrite の中）:
 *   第一希望の行＝お客様が言った第二希望があれば第二希望の行を作る・あれば合わせる（handled=false＝呼ぶ側は第一希望の段の保存を続ける）
 *   第二希望の行＝スタッフの直しを印に・第一と同じの欄を第一の今の値に・段を欄だけで作って保存（handled=true＝呼ぶ側は保存しない）
 *   失敗は飛ばす（条件の書き込みは止めない）
 */
export async function routeSecondPrefAfterWrite(db: SupabaseClient, row: { id: string; parent_customer_id?: string | null; profile_label?: string | null }, t: ConditionTiers | null, env?: Env): Promise<SecondPrefRoute> {
  try {
    if (!secondPrefChildOn(envOf(env))) return { handled: false, action: "off", why: "off" };
    if (row.parent_customer_id) {
      if (!PREF_CHILD_LABELS.includes(String(row.profile_label ?? ""))) return { handled: false, action: "skip", why: "第二希望・第三希望の行でない子（物置 等）" };
      return await saveSecondPrefChildAfterWrite(db, row.id, env);
    }
    return { ...(await routeSecondPrefChild(db, row.id, t, env)), handled: false };
  } catch (e) {
    return { handled: false, action: "error", why: e instanceof Error ? e.message : String(e) };
  }
}

/** 2つの段の結果を1つに（作った＞合わせた＞失敗＞同じ＞飛ばした・純関数） */
export function mergePrefRoutes(a: Omit<SecondPrefRoute, "handled">, b: Omit<SecondPrefRoute, "handled"> | null): Omit<SecondPrefRoute, "handled"> {
  if (!b) return a;
  const order: SecondPrefRoute["action"][] = ["created", "synced", "error", "same", "skip", "off"];
  const action = order.find((x) => a.action === x || b.action === x) ?? a.action;
  return { action, why: `${a.why}／第三希望: ${b.why}`, childId: a.childId ?? b.childId ?? null };
}

/** 第一希望の行を書いた後: 第二希望・第三希望の行を作る（無ければ）・合わせる（あれば）。消さない */
export async function routeSecondPrefChild(db: SupabaseClient, parentId: string, t: ConditionTiers | null, env?: Env): Promise<Omit<SecondPrefRoute, "handled">> {
  const { data: parent } = await db.from("property_customers").select(PARENT_COLS).eq("id", parentId).maybeSingle();
  if (!parent) return { action: "skip", why: "行が無い" };
  const p = parent as unknown as SecondPrefParent & { additional_conditions?: string | null };
  if (p.parent_customer_id) return { action: "skip", why: "親でない" };
  const { data: kids } = await db.from("property_customers").select(CHILD_COLS).eq("parent_customer_id", parentId).in("profile_label", [...PREF_CHILD_LABELS]).limit(4);
  const kidRows = (kids ?? []) as unknown as Row[];
  // 段ごとのエリア（第二希望の場所が駅・区の表で読めない時の hold・沿線の駅の第二 12/09）は、印 customer_only の段でエリアがある時に読む（駅の表の読み1回）
  //   2026-12-28 #2024 ②: 沿線の駅の第二は駅の表を読んで初めてできる＝「お客様が言った第二の段がある時だけ」読むと沿線の人の行ができない
  let tt = t;
  if (t && t.second_rule === "customer_only" && (t.area || customerTierOf(t, 2) || customerTierOf(t, 3))) {
    try { tt = await (await import("./area-second-tier")).withAreaSecondTier(db, t, envOf(env)) as ConditionTiers; } catch { tt = t; }
  }
  const nowIso = new Date().toISOString();
  const second = await routePrefChildRank(db, p, parentId, kidRows.find((k) => k.profile_label === SECOND_PREF_LABEL) ?? null, tt, nowIso, 2, env);
  // 第三希望の行は、段3がある時か、もう第三希望の行がある時だけ見る（無い人は今まで通り＝何もしない）
  const thirdChild = kidRows.find((k) => k.profile_label === THIRD_PREF_LABEL) ?? null;
  const third = thirdChild || customerTierOf(tt, 3) ? await routePrefChildRank(db, p, parentId, thirdChild, tt, nowIso, 3, env) : null;
  return mergePrefRoutes(second, third);
}

/** 段 rank の子の行を作る・合わせる（消さない） */
async function routePrefChildRank(db: SupabaseClient, p: SecondPrefParent & { additional_conditions?: string | null }, parentId: string, child: Row | null, tt: ConditionTiers | null, nowIso: string, rank: 2 | 3, env?: Env): Promise<Omit<SecondPrefRoute, "handled">> {
  const got = planPrefChild(p, tt, nowIso, rank);
  const plan = "fields" in got ? got : null;
  const label = rank === 3 ? THIRD_PREF_LABEL : SECOND_PREF_LABEL;
  if (!child) {
    if (!plan) return { action: "skip", why: (got as SecondPrefSkip).skip };
    // ⚠ エリアはお客様の第二希望の言葉のまま（駅の表の token に書き換えない＝第一希望の行と同じ「読みはサーバーの1か所」で段が駅にする）
    const ct = childConditionTiersOf(plan.fields, parentId, plan.meta, null, nowIso, env);
    const { data: ins, error } = await db.from("property_customers").insert({ ...plan.fields, condition_tiers: ct }).select("id").single();
    // ⑤ 索引（uq_property_customers_pref_child）に当たった＝同じ段の行がもう有る（同時に2回書いた等）＝作らない
    if (error && (error as { code?: string }).code === "23505") return { action: "same", why: `${label}の行はもう有る（索引）` };
    if (error || !ins) return { action: "error", why: error?.message ?? "insert" };
    const childId = String((ins as { id: string }).id);
    const name = String(plan.fields.customer_name ?? "");
    const prev = String(p.additional_conditions ?? "");
    if (!prev.includes(`${label}を「${name}」として分けました`)) {
      const line = secondPrefNoteLine(jstStamp(), name, plan.meta);
      const next = prev ? `${prev}\n${line}` : line;
      await db.from("property_customers").update({ additional_conditions: next }).eq("id", parentId);
      p.additional_conditions = next; // 同じ回で第三希望の1行も足す時に第二希望の1行を消さない
    }
    console.log(JSON.stringify({ tag: "second-pref-child", rank, parent: parentId.slice(0, 8), child: childId.slice(0, 8), action: "created", stated: Object.entries(plan.meta.items).filter(([, v]) => v?.state === "stated").map(([k]) => k), hold: !!plan.meta.hold }));
    return { action: "created", why: "作った", childId };
  }
  const meta = secondPrefMetaOf(child.condition_tiers);
  if (!meta) return { action: "skip", why: `${label}の印の無い行（手で作った）は触らない`, childId: child.id };
  const s = syncSecondPrefChild(child as never, meta, p, plan, nowIso);
  if (!s) return { action: "same", why: "同じ", childId: child.id };
  const merged = { ...child, ...s.update };
  const ct = childConditionTiersOf(merged, parentId, s.meta, child.condition_tiers, nowIso, env);
  const { error } = await db.from("property_customers").update({ ...s.update, condition_tiers: ct, updated_at: nowIso }).eq("id", child.id);
  if (error) return { action: "error", why: error.message, childId: child.id };
  console.log(JSON.stringify({ tag: "second-pref-child", rank, parent: parentId.slice(0, 8), child: child.id.slice(0, 8), action: "synced", update: Object.keys(s.update), hold: !!s.meta.hold }));
  return { action: "synced", why: Object.keys(s.update).length ? `合わせた（${Object.keys(s.update).join("・")}）` : "印だけ", childId: child.id };
}

/** 第二希望の行を書いた後（スタッフが条件一覧で直した等）: 直した欄は manual に・第一と同じの欄は第一の今の値に・段を欄だけで保存 */
export async function saveSecondPrefChildAfterWrite(db: SupabaseClient, childId: string, env?: Env): Promise<SecondPrefRoute> {
  const { data } = await db.from("property_customers").select(CHILD_COLS).eq("id", childId).maybeSingle();
  if (!data) return { handled: true, action: "skip", why: "行が無い", saved: false };
  const child = data as unknown as Row & { parent_customer_id?: string | null };
  const parentId = String(child.parent_customer_id ?? "");
  const meta = secondPrefMetaOf(child.condition_tiers);
  const nowIso = new Date().toISOString();
  let parent: SecondPrefParent | null = null;
  if (meta && parentId) {
    const { data: pr } = await db.from("property_customers").select(PARENT_COLS).eq("id", parentId).maybeSingle();
    parent = (pr ?? null) as unknown as SecondPrefParent | null;
  }
  const s = meta ? syncSecondPrefChild(child as never, meta, parent, null, nowIso) : null;
  const merged = { ...child, ...(s?.update ?? {}) };
  const ct = childConditionTiersOf(merged, parentId, s?.meta ?? meta, child.condition_tiers, nowIso, env);
  const cur = child.condition_tiers;
  // 中身が同じなら書かない（作った時刻 at だけ違う物は同じ）。⚠ sameStoredTiers は印 second_pref・地図を持つ列と比べると毎回「違う」になる（12/27 試験で見つけた）＝列の形のまま比べる
  if (!s && sameChildTiers(cur, ct)) {
    return { handled: true, action: "same", why: "同じ", saved: false, childId };
  }
  const { error } = await db.from("property_customers").update({ ...(s?.update ?? {}), condition_tiers: ct }).eq("id", childId);
  if (error) return { handled: true, action: "error", why: error.message, saved: false, childId };
  return { handled: true, action: "synced", why: s ? (Object.keys(s.update).length ? `直しを印に・第一希望に合わせた（${Object.keys(s.update).join("・")}）` : "直しを印に") : "段を保存した", saved: true, childId };
}

/** API の行に付ける第二希望の行の一覧（第二希望の行は少ない＝全部を軽く1回）・親の状態 */
export async function secondPrefLinksFor(db: SupabaseClient, rows: ReadonlyArray<PrefRowLike & { status?: string | null }>): Promise<{ links: PrefChildLink[]; parentStatus: Map<string, string | null> }> {
  // 1000行で静かに切れないよう 1000行ずつ読む（第二希望の行は少ないが、増えても切れない・supabase-limit-guard）
  // 2026-12-28 #2024 ③: 第三希望の行も同じ一覧に（label で第二・第三を分ける）
  const { data } = await readRowsUpTo<{ id: string; parent_customer_id: string; profile_label?: string | null; hold?: string | null }>((from, to, paged) => {
    const q = db.from("property_customers").select("id, parent_customer_id, profile_label, hold:condition_tiers->second_pref->>hold").in("profile_label", [...PREF_CHILD_LABELS]).not("parent_customer_id", "is", null);
    return (paged ? q.order("id") : q).range(from, to) as never;
  }, 20_000);
  const links = ((data ?? []) as Array<{ id: string; parent_customer_id: string; profile_label?: string | null; hold?: string | null }>).map((x) => ({ id: String(x.id), parent_customer_id: String(x.parent_customer_id), hold: x.hold ?? null, label: x.profile_label ?? SECOND_PREF_LABEL }));
  const parentStatus = new Map<string, string | null>();
  for (const r of rows) if (!r.parent_customer_id) parentStatus.set(String(r.id), (r.status ?? null) as string | null);
  const childIds = new Set(rows.filter((r) => PREF_CHILD_LABELS.includes(String(r.profile_label ?? "")) && r.parent_customer_id).map((r) => String(r.id)));
  const need = [...new Set(links.filter((l) => childIds.has(l.id) && !parentStatus.has(l.parent_customer_id)).map((l) => l.parent_customer_id))];
  if (need.length) {
    const { data: ps } = await db.from("property_customers").select("id, status").in("id", need);
    for (const x of (ps ?? []) as Array<{ id: string; status: string | null }>) parentStatus.set(String(x.id), x.status ?? null);
  }
  return { links, parentStatus };
}

/**
 * API の行に第一希望・第二希望の印を付ける（スイッチ SECOND_PREF_CHILD の時だけ・off は行をそのまま返す）:
 *   pref_label・display_name・second_pref_child_id・second_pref_parent_id・second_pref_hold・second_pref_parent_status。
 *   第二希望の行の status は、第一希望の行が動いていない状態（申込・成約・失注 等）ならその状態にする（申込した人の第二希望を探さない）
 */
export async function withSecondPrefFieldsFor<T extends PrefRowLike & { status?: string | null }>(db: SupabaseClient, rows: T[], env?: Env): Promise<T[]> {
  if (!rows.length || !secondPrefChildOn(envOf(env))) return rows;
  try {
    const { links, parentStatus } = await secondPrefLinksFor(db, rows);
    return withPrefFields(rows, links).map((r) => {
      // 第一希望の行（第二希望・第三希望の行がある人）: 一覧の行の保存した段からも第二・第三の段を外す（?id= と同じ・同じ人の中で第二・第三へ進まない）
      const ct = (r as { condition_tiers?: unknown }).condition_tiers;
      if (r.pref_label === FIRST_PREF_LABEL && (r.second_pref_child_id || r.third_pref_child_id) && ct && typeof ct === "object" && Array.isArray((ct as { tiers?: unknown }).tiers)) {
        return { ...r, condition_tiers: parentTiersWithoutSecond(ct as { tiers?: unknown }, r.second_pref_child_id, r.third_pref_child_id) };
      }
      if ((r.pref_label !== SECOND_PREF_LABEL && r.pref_label !== THIRD_PREF_LABEL) || !r.second_pref_parent_id) return r;
      const ps = parentStatus.get(r.second_pref_parent_id) ?? null;
      return { ...r, second_pref_parent_status: ps, status: effectiveSecondPrefStatus(r.status ?? null, ps) };
    }) as unknown as T[];
  } catch (e) {
    console.warn("[second-pref] 印を付けられない（そのまま返す）:", e instanceof Error ? e.message : String(e));
    return rows;
  }
}

/** search-params に出す印の名前（一覧・?id= と同じ名前・Cursor の指示書 第6版 ■5 の表） */
const PREF_API_FIELDS = ["pref_rank", "pref_label", "display_name", "second_pref_child_id", "third_pref_child_id", "second_pref_parent_id", "second_pref_hold", "second_pref_parent_status"] as const;
/**
 * 2026-12-28 作業員W1（#2024・第6版 ■5「一覧と ?id=、search-params」）: search-params の1人の印。一覧と同じ作り方（withSecondPrefFieldsFor）で、名前だけ選んで返す。
 *   SECOND_PREF_CHILD off・読めない時は null（＝欄を出さない・今まで通り）
 */
export async function prefFieldsForApi(db: SupabaseClient, row: PrefRowLike & { status?: string | null }, env?: Env): Promise<Record<string, unknown> | null> {
  if (!row?.id || !secondPrefChildOn(envOf(env))) return null;
  const [r] = await withSecondPrefFieldsFor(db, [row], env);
  const x = (r ?? {}) as Record<string, unknown>;
  if (!("pref_label" in x)) return null;
  const out: Record<string, unknown> = {};
  for (const k of PREF_API_FIELDS) if (k in x) out[k] = x[k];
  return out;
}

/**
 * API の1人の段（?id= と search-params）: 第一希望の行で第二希望の行がある時は第二の段を外す（同じ人の中で第二へ進まない＝第二希望は第二希望の行で探す）。
 *   第二希望の行は第二の段なし（second_state self）。スイッチ SECOND_PREF_CUSTOMER_ONLY だけの時（子の行を作らない間）は second_state を付ける
 */
export async function secondPrefTiersForApi(db: SupabaseClient, row: { id: string; parent_customer_id?: string | null; profile_label?: string | null }, tiers: Record<string, unknown> | null, env?: Env): Promise<Record<string, unknown> | null> {
  const e = envOf(env);
  if (!tiers) return tiers;
  const childOn = secondPrefChildOn(e);
  try {
    // 2026-12-28 #2024 ③: 第三希望の行も段は第一だけ（second_state self）・第一希望の行は第二・第三の段を外して third_pref_child_id を付ける
    if (childOn && row.parent_customer_id && PREF_CHILD_LABELS.includes(String(row.profile_label ?? ""))) {
      return { ...tiers, tiers: Array.isArray(tiers.tiers) ? (tiers.tiers as Array<{ rank?: number }>).filter((x) => x.rank === 1) : tiers.tiers, second_state: "self", second_of: row.parent_customer_id };
    }
    if (childOn && !row.parent_customer_id) {
      const { data } = await db.from("property_customers").select("id, profile_label").eq("parent_customer_id", row.id).in("profile_label", [...PREF_CHILD_LABELS]).limit(4);
      const kids = (data ?? []) as Array<{ id: string; profile_label?: string | null }>;
      const childId = kids.find((k) => (k.profile_label ?? SECOND_PREF_LABEL) === SECOND_PREF_LABEL)?.id ?? null;
      const thirdId = kids.find((k) => k.profile_label === THIRD_PREF_LABEL)?.id ?? null;
      if (childId || thirdId) return parentTiersWithoutSecond(tiers, childId ? String(childId) : null, thirdId ? String(thirdId) : null);
    }
    const st = secondStateOf(tiers as never, { on: secondPrefCustomerOnlyOn(e) });
    return st ? { ...tiers, second_state: st } : tiers;
  } catch {
    return tiers;
  }
}

/**
 * 送付済みを見る行の id（検索の除外・送付履歴）: 第一希望と第二希望は同じ人・同じ会話＝片方で送った物件はもう片方でも送付済み（送り直さない）。
 *   第二希望の行＝自分＋第一希望の行・第二希望の行がある第一希望の行＝自分＋第二希望の行・それ以外（物置の行を含む）は自分だけ＝今まで通り。
 *   off・読めない時は自分だけ（customer-family.familyIdsFor は物置の子にも親を足すので、今までの検索の除外を変えないよう別にした）
 */
export async function secondPrefSentIdsFor(db: SupabaseClient, customerId: string, env?: Env): Promise<string[]> {
  if (!customerId) return [];
  if (!secondPrefChildOn(envOf(env))) return [customerId];
  try {
    const { data } = await db.from("property_customers").select("id, parent_customer_id, profile_label").eq("id", customerId).maybeSingle();
    const r = data as { id: string; parent_customer_id?: string | null; profile_label?: string | null } | null;
    if (!r) return [customerId];
    // 2026-12-28 #2024 ③: 第一・第二・第三は同じ人＝家族全部（子の行は親＋兄弟の行も）
    const kidsOf = async (pid: string) => {
      const { data: kids } = await db.from("property_customers").select("id").eq("parent_customer_id", pid).in("profile_label", [...PREF_CHILD_LABELS]).limit(5);
      return ((kids ?? []) as Array<{ id: string }>).map((k) => String(k.id));
    };
    if (r.parent_customer_id) {
      const pid = String(r.parent_customer_id);
      if (!PREF_CHILD_LABELS.includes(String(r.profile_label ?? "")) || pid === customerId) return [customerId];
      return [...new Set([customerId, pid, ...(await kidsOf(pid))])];
    }
    return [customerId, ...(await kidsOf(customerId)).filter((id) => id !== customerId)];
  } catch {
    return [customerId];
  }
}

/** API の1人（第二希望の行）に付ける印の中身（値は欄にある＝状態と根拠だけ） */
export function secondPrefForApi(ct: unknown): { hold: string | null; evidence: string[]; items: Record<string, { state: string; quote: string | null; src: string }> } | null {
  const m = secondPrefMetaOf(ct);
  if (!m) return null;
  const items: Record<string, { state: string; quote: string | null; src: string }> = {};
  for (const [k, v] of Object.entries(m.items)) if (v) items[k] = { state: v.state, quote: v.quote, src: v.src };
  return { hold: m.hold, evidence: m.evidence, items };
}
