// app/lib/condition-tiers-server.ts — 物件出しの条件の段（condition-tiers）を、お客様の会話のヒアリングの答えから作る（サーバー側・軽い読みだけ）
//
// 2026-12-02 作業員D（竹内さん 12/02 昼・統括役の頼み）: 列（desired_area・floor_plan）は LLM が要約した文で「なども」「1k5」が落ちる。
//   紐付いた会話の、お客様が送った一番新しい「埋まったフォーム」（condition-format.analyzeSumoraForm）を元の言葉のまま読む。
//   無ければ列から作る。スイッチ PROPERTY_CONDITION_TIERS（既定 off）。off の間は null（API は condition_tiers を返さない）。
//   読み: 会話1つ（property_customer_id）＋その会話のお客様の発言 最新40通（列は text と created_at だけ）。一覧（?view=list）では呼ばない。
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOn, STAGE_OFF, STAGE_ALL } from "./switch-stage";
import { analyzeSumoraForm } from "./condition-format";
import { DRAFT_SKIP_STATUSES } from "./conversation-status";
import { buildConditionTiers, conditionTiersSummary, formValuesForTiers, REFERENCE_IMAGE_HEAD_RE, type ConditionTiers, type TierInput } from "./condition-tiers";
import { turnAgeSizeLine } from "./tiers-turn-age-size";

type Env = Record<string, string | undefined>;
export const conditionTiersOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("PROPERTY_CONDITION_TIERS", env, STAGE_OFF);

/**
 * 2026-12-03 作業員D（C の測り・51bdf318 の段の area.plan が null）: 拡張に返す API（property-customers ?id=・search-params・search-audits）は
 *   番の入口で段階の入れ物（enterSwitchStage）を通っていなかった＝rollout_overrides の all／yuma が届かず、env だけで off と読まれていた
 *   （本番 12/03 昼: PROPERTY_CONDITION_TIERS は表で all なのに ?id= に condition_tiers が無く、search-params の area_plan も null）。
 *   お客様の紐付いた会話を1つ引いて、その会話の id で入れ物を作る（yuma 段も効く）。呼ぶ側が `ss.enterSwitchStage(ctx)` を自分の関数の中で呼ぶ
 *   （async の関数の中の enterWith は await の後だと呼んだ側に届かないため・switch-stage の説明と同じ）。失敗は null＝今まで通り env だけ。
 *   スイッチ API_SWITCH_STAGE_ENTRY（env・既定 off）。off の間は今まで通り
 */
export async function switchStageCtxForCustomer(sb: SupabaseClient, customerId: string | null | undefined, env: Env = typeof process !== "undefined" ? process.env : {}) {
  if (String(env.API_SWITCH_STAGE_ENTRY ?? "").trim().toLowerCase() !== "on" || !customerId) return null;
  try {
    // 2026-12-05 作業員D: この読みにも同じ時間切れ（CONDITION_TIERS_TIMEOUT・過ぎたら会話なし＝表の段だけで読む）
    const got = await withCondTiersTimeout(Promise.resolve(sb.from("conversations").select("id").eq("property_customer_id", customerId).limit(1)).then((r) => r.data ?? []), [] as unknown[], "switchStageCtxForCustomer", COND_TIERS_TIMEOUT_MS, env);
    const convId = ((got ?? []) as Array<{ id: string }>)[0]?.id ?? null;
    const ss = await import("./switch-stage");
    return await ss.loadSwitchStageCtx(convId);
  } catch { return null; }
}

export const FORM_LOOKBACK_MESSAGES = 40;
/**
 * 申込の間（以降）の会話か（純関数）。状態の一覧は自分で持たず conversation-status.DRAFT_SKIP_STATUSES（8つ）を使う
 *   （作業員A の確かめ 12/02: 旧の5つは closed_won・closed_lost・lost が抜けていた。llm-alt-provider.isPostApplyStatus と同じ物）。
 *   APPLICATION_IMAGE_CLASSIFY_ONLY は既定 off で申込中の書き起こしが messages.text に残っているので、ここが守りの本体
 */
export function skipCustomerImages(statuses: ReadonlyArray<string | null | undefined>): boolean {
  return statuses.some((st) => DRAFT_SKIP_STATUSES.has(String(st ?? "")));
}
/** 場面A・B（お客様の画像の書き起こしを条件の段に使う）。既定 off（2026-12-02 午後 作業員D） */
export const conditionImageReadOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("CONDITION_TIERS_IMAGE", env, STAGE_OFF);

/** お客様の一番新しい埋まったフォームの答え（項目ごと）。無ければ null */
export async function latestFormValues(sb: SupabaseClient, customerId: string, parentId?: string | null): Promise<Record<string, string> | null> {
  return (await latestCustomerMaterial(sb, customerId, parentId)).form;
}
/** フォームの答えと、フォームでない最近の発言（はっきりした通勤の言い方を拾う・condition-tiers TEXT_PHRASE_KINDS） */
export async function latestCustomerMaterial(sb: SupabaseClient, customerId: string, parentId?: string | null): Promise<{ form: Record<string, string> | null; texts: string[]; imageTexts: string[]; formAt?: string | null; newerTexts?: string[] }> {
  const ids = [customerId, parentId].filter((x): x is string => !!x);
  const { data: convs } = await sb.from("conversations").select("id, status").in("property_customer_id", ids).limit(3);
  const convIds = ((convs ?? []) as Array<{ id: string }>).map((c) => c.id);
  if (!convIds.length) return { form: null, texts: [], imageTexts: [] };
  // 2026-12-02 午後 作業員D（竹内さんの決め 18・38）: 申込の間の会話は、お客様の画像の書き起こしを読まない（場面A・B とも）。
  //   画像の書き起こしの保存そのものは A の APPLICATION_IMAGE_CLASSIFY_ONLY が止める。ここは読む側の守り（会話の状態で外す）
  const inApplication = skipCustomerImages(((convs ?? []) as Array<{ status?: string | null }>).map((c) => c.status));
  const { data: msgs } = await sb.from("messages").select("text, created_at").in("conversation_id", convIds).eq("sender", "customer")
    .not("text", "is", null).order("created_at", { ascending: false }).limit(FORM_LOOKBACK_MESSAGES);
  let form: Record<string, string> | null = null;
  let formAt: string | null = null;
  const texts: string[] = [];
  const imageTexts: string[] = [];
  // 2026-12-09 作業員D（CONDITION_TIERS_TURN_AGE_SIZE）: 一番新しいフォームより後（新しい順）の発言。フォームが無ければ新しい順の全部（使う側が数通に絞る）
  const newerTexts: string[] = [];
  for (const m of (msgs ?? []) as Array<{ text: string | null; created_at?: string | null }>) {
    const isImage = /^\[画像\]/.test(String(m.text ?? ""));
    if (isImage && (inApplication || !conditionImageReadOn())) continue;
    // 場面A: ヒアリングの答えを画像（スクショ）で送ってきた時も、書き起こしを文と同じ読み方に通す（費用0・もう読んだ書き起こし）
    const v = analyzeSumoraForm(m.text);
    const fv = formValuesForTiers(v);
    if (fv) { if (!form) { form = fv; formAt = m.created_at ?? null; } }
    else if (isImage) { if (REFERENCE_IMAGE_HEAD_RE.test(String(m.text)) && imageTexts.length < 3) imageTexts.push(String(m.text)); }
    else if (m.text && texts.length < 20) { texts.push(m.text); if (!form) newerTexts.push(m.text); }
  }
  return { form, texts, imageTexts, formAt, newerTexts };
}

/** 2026-12-05 作業員D: フォームより後に LINE で変わった項目は列から段を作る（CONDITION_TIERS_NEWER_COLUMNS・既定 off・段階で読む・condition-tiers-newer.ts） */
export const tiersNewerColumnsOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("CONDITION_TIERS_NEWER_COLUMNS", env, STAGE_OFF);

/**
 * 2026-12-09 作業員D（統括役の頼み・q566・q567・CONDITION_TIERS_TURN_AGE_SIZE・既定 off・段の表で読む）:
 *   フォームより後の発言で足した築年数（築N年以内・築浅）と数の無い広さ（広め）を、段の1行（turn_line）に添える。検索の値（parts・tiers）は変えない。
 */
export const tiersTurnAgeSizeOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("CONDITION_TIERS_TURN_AGE_SIZE", env, STAGE_OFF);
export function withTurnAgeSize(t: ConditionTiers | null, newerTexts: ReadonlyArray<string>, env?: Env): ConditionTiers | null {
  if (!t || !tiersTurnAgeSizeOn(env)) return t;
  const line = turnAgeSizeLine(newerTexts);
  return line ? { ...t, turn_line: line } : t;
}

/** 1人のお客様の段（スイッチ off・失敗は null） */
/**
 * 2026-12-05 作業員D（作業員A の調べ・試験が止まった元＝条件の段の読みの DB の select が戻らない・統括役の頼み）:
 *   段の読み（会話・発言・条件の履歴の select）に時間切れが無く、遅い時はブレイン・拡張の API がそこで待っていた（PROPERTY_CONDITION_TIERS は本番 all）。
 *   COND_TIERS_TIMEOUT_MS（既定 8秒）を過ぎたら段なし（null）で続け、ログの印 cond_tiers_timeout を1行出す。
 *   スイッチ CONDITION_TIERS_TIMEOUT（段階で読む・既定 all＝on・止める時は off＝今まで通り待つ）
 */
export const COND_TIERS_TIMEOUT_MS = 8_000;
let condTiersTimeouts = 0;
/** この実体で時間切れが起きた回数（数え用） */
export function condTiersTimeoutCount(): number { return condTiersTimeouts; }
export const condTiersTimeoutOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("CONDITION_TIERS_TIMEOUT", env, STAGE_ALL);
/** 時間切れ付きで待つ（過ぎたら fallback・印を出す）。純粋に近い形（試験で ms を渡す） */
export async function withCondTiersTimeout<T>(p: Promise<T>, fallback: T, what: string, ms = COND_TIERS_TIMEOUT_MS, env?: Env): Promise<T> {
  if (!condTiersTimeoutOn(env)) return p;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const to = new Promise<T>((res) => { timer = setTimeout(() => { condTiersTimeouts++; console.warn(JSON.stringify({ tag: "cond_tiers_timeout", what, ms, n: condTiersTimeouts })); res(fallback); }, ms); });
  try { return await Promise.race([p, to]); } finally { if (timer) clearTimeout(timer); }
}

export async function loadConditionTiers(sb: SupabaseClient, row: { id: string; parent_customer_id?: string | null; profile_label?: string | null } & NonNullable<TierInput["columns"]>, env?: Env): Promise<ConditionTiers | null> {
  if (!conditionTiersOn(env)) return null;
  return withCondTiersTimeout(loadConditionTiersInner(sb, row, env).catch(() => null), null, "loadConditionTiers", COND_TIERS_TIMEOUT_MS, env);
}
async function loadConditionTiersInner(sb: SupabaseClient, row: { id: string; parent_customer_id?: string | null; profile_label?: string | null } & NonNullable<TierInput["columns"]>, env?: Env): Promise<ConditionTiers | null> {
  try {
    // 2026-12-27 統括役（SECOND_PREF_CHILD・既定 off・竹内さん 12/27「第二希望はちゃんと拡張ツール独立したことにする」KB 05e032a2）:
    //   第二希望の行（profile_label 第二希望）は自分の欄だけで段を作る。親の会話のフォーム・発言は読まない
    //   （読むと親のフォームの「第一希望」の条件が第二希望の行の段に入る）。第二希望の行の中に第二の段は作らない（secondPrefChildTiersOf）。
    //   列を選んで呼ぶ所（profile_label を読まない）は、子の行の時だけ印を1回読む。off は今まで通り
    if (row.parent_customer_id) {
      const sp = await import("./second-pref-child");
      if (sp.secondPrefChildOn(env)) {
        let label = row.profile_label;
        if (label === undefined) { const { data: pl } = await sb.from("property_customers").select("profile_label").eq("id", row.id).maybeSingle(); label = (pl as { profile_label?: string | null } | null)?.profile_label ?? null; }
        // 2026-12-28 #2024 ③: 第三希望の行も同じ（自分の欄だけ・段は第一だけ）
        if (label === sp.SECOND_PREF_LABEL || label === sp.THIRD_PREF_LABEL) return sp.secondPrefChildTiersOf(buildConditionTiers({ columns: row, env }), row.parent_customer_id);
      }
    }
    const { form, texts, imageTexts, formAt, newerTexts } = await latestCustomerMaterial(sb, row.id, row.parent_customer_id ?? null);
    const done = (t: ConditionTiers | null) => withTurnAgeSize(t, newerTexts ?? [], env);
    // 2026-12-05 作業員D（竹内さん「最新の希望の条件に塗り替え・昔の条件は退役」）: フォームより後に変わった項目は列から（スイッチ on の時だけ・読み1回）
    if (form && formAt && tiersNewerColumnsOn(env)) {
      const nw = await import("./condition-tiers-newer");
      const ids = [row.id, row.parent_customer_id].filter((x): x is string => !!x);
      const { data: hist } = await sb.from("property_condition_history").select("changed_field, new_value, old_value, created_at, source_message_id")
        .in("property_customer_id", ids).in("changed_field", ["desired_area", "floor_plan", "rent_max", "rent_min"]).gt("created_at", formAt).limit(200);
      const m = nw.newerColumnsOverForm({ form, formAt, columns: row, history: (hist ?? []) as never });
      const t = buildConditionTiers({ form: m.form, columns: row, env, texts, imageTexts });
      if (!t || (!m.retired.length && !m.added.length)) return done(t);
      return done({ ...t, parts: nw.annotateRetired(t.parts, m.retired), formRetired: m.retired });
    }
    return done(buildConditionTiers({ form, columns: row, env, texts, imageTexts }));
  } catch (e) {
    console.warn("[condition-tiers] 読めなかった（段なしで続ける）:", e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * 2026-12-02 午後 作業員D（統括役の決め＝条件の連携の地図の段3〜5 の届いた印）: 拡張の検索の回（search_audits の started）に、
 *   サーバーが作った条件の段の要約（conditionTiersSummary）を intended.condition_tiers として並べる。DB の列は足さない（intended JSONB の中）。
 *   スイッチ PROPERTY_CONDITION_TIERS（既定 off）。読み: お客様の行1つ＋会話の発言（loadConditionTiers と同じ）・書き: その回の行1つ。失敗は飛ばす。
 */
export async function recordTiersOnAudit(sb: SupabaseClient, runId: string, customerId: string, env?: Env): Promise<{ ok: boolean; skipped?: string; error?: string }> {
  if (!conditionTiersOn(env)) return { ok: true, skipped: "off" };
  try {
    const { data: row } = await sb.from("property_customers")
      .select("id, parent_customer_id, desired_area, floor_plan, rent_max, rent_min, building_age, walk_minutes, initial_cost_limit, move_in_time, preferences, ng_points, floor_area_min")
      .eq("id", customerId).maybeSingle();
    if (!row) return { ok: true, skipped: "no_customer" };
    const summary = conditionTiersSummary(await loadConditionTiers(sb, row as Parameters<typeof loadConditionTiers>[1], env));
    if (!summary) return { ok: true, skipped: "no_tiers" };
    const { data: au } = await sb.from("search_audits").select("intended").eq("run_id", runId).maybeSingle();
    const intended = (au?.intended && typeof au.intended === "object" ? au.intended : {}) as Record<string, unknown>;
    const { error } = await sb.from("search_audits").update({ intended: { ...intended, condition_tiers: summary } }).eq("run_id", runId);
    return error ? { ok: false, error: error.message } : { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
