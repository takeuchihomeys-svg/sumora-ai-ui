// app/lib/customer-from-freetext.ts — 物件を送る前、お客様の自由文だけで条件が揃ったのに、会話にお客様の行（property_customers）が無い時に作る
//   2026-12-10 作業員L2（統括役の頼み・竹内さん「KAWASAKI は今から物件検索する」）
//   実物 516631e4: 1通目が自由文の条件（「浪速区、天王寺区エリアで1LDK初期費用ゼロの物件ありますでしょうか？」）。
//     行を作る入口は ①条件の書式（webhook）②物件を送った時（AUTO_CUSTOMER_FROM_SENT）③見出しの無い条件の答え（AUTO_CUSTOMER_FROM_ANSWER）だけで、
//     自由文の条件はどれにも当たらず行が無いまま＝条件の段・物件検索の紐付け・AIX の物件ピックアップが効かなかった。
//   決まり（統括役 12/10）:
//     ・作るのは、お客様の言葉で「エリアか駅」と「間取りか家賃」の両方が読めた時だけ（こちらの文は読まない＝sender customer だけ）
//     ・二重に作らない（会話に行がある・同じ LINE の行がある時は ensureCustomerForSent が作らずに結ぶ／アカウントまたぎは結ばない）
//     ・読み: hearing-form.hearingKnownFromCustomerTexts（AIX の画面と AUTO_CUSTOMER_FROM_SENT が使う今ある読み・決定論）
//     ・言い切りの「初期費用ゼロ」があれば、その節を other_requests に（ZERO_INITIAL_COST_COND が on なら preferences に「敷金礼金なし（初期費用ゼロ）」）
//   スイッチ AUTO_CUSTOMER_FROM_FREETEXT（既定 off）
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOnGlobal } from "./staged-global";
import { ensureCustomerForSent, minimalCustomerFields, type EnsureResult } from "./auto-customer-from-sent";
import { zeroInitialPhrase, zeroInitialCostOn, ZERO_INIT_SHIKIREI_TEXT } from "./zero-initial-cost";

type Env = Record<string, string | undefined>;
export const AUTO_CUSTOMER_FROM_FREETEXT = "AUTO_CUSTOMER_FROM_FREETEXT";
export const autoCustomerFromFreetextOn = (env?: Env) => stagedOnGlobal("AUTO_CUSTOMER_FROM_FREETEXT", env); // 名前は文字列で直書き（stage-coverage の点検が読める形）
/** 作った行の印（property_condition_history.source_message_id） */
export const AUTO_CUSTOMER_FREETEXT_SOURCE = "auto_customer_from_freetext";
/** 読むお客様の通（新しい順） */
export const FREETEXT_LOOK_BACK_MSGS = 20;

/** 「浪速区、天王寺区エリア」の並び（区・市・駅を2つ以上）。読みは最後の1つ（天王寺区エリア）だけを取るので、並びに読みの語が含まれる時だけ並びに直す（純関数） */
const AREA_LIST_RE = /((?:[一-龠ァ-ヶー]{1,6}(?:区|市|駅)\s*[、・,，/／と]\s*)+[一-龠ァ-ヶー]{1,6}(?:区|市|駅))\s*(?:エリア|周辺|付近|近辺|あたり|辺り)?/;
export function areaListOf(customerTexts: ReadonlyArray<string | null | undefined>, read: string): string | null {
  const base = read.replace(/(?:駅)?(?:周辺|付近|近辺|エリア|あたり|辺り|沿線|市内)$/, "");
  if (!base) return null;
  for (const t of [...customerTexts].reverse()) {
    const m = AREA_LIST_RE.exec(String(t ?? "").normalize("NFKC"));
    if (!m) continue;
    const parts = m[1].split(/\s*[、・,，/／と]\s*/).filter(Boolean);
    if (parts.length >= 2 && parts.includes(base)) return parts.join("・");
  }
  return null;
}

/** お客様の通（古い順）から作る欄（純関数）。エリアと、間取りか家賃が揃わなければ null */
export function freetextCustomerFields(customerTexts: ReadonlyArray<string | null | undefined>, env?: Env): Record<string, unknown> | null {
  const f = minimalCustomerFields(customerTexts);
  if (!f.desired_area) return null;
  if (!f.floor_plan && !(typeof f.rent_max === "number" && f.rent_max > 0)) return null;
  const list = areaListOf(customerTexts, String(f.desired_area));
  if (list) f.desired_area = list;
  let quote: string | null = null;
  for (const t of [...customerTexts].reverse()) { quote = zeroInitialPhrase(t); if (quote) break; }
  if (quote) {
    f.other_requests = quote;
    if (zeroInitialCostOn(env)) f.preferences = ZERO_INIT_SHIKIREI_TEXT;
  }
  return f;
}

/** 会話に行が無く、お客様の自由文で条件が揃っていれば行を作る（off は何もしない・失敗しても投げない） */
export async function ensureCustomerFromFreetext(db: SupabaseClient, conversationId: string, opts: { dryRun?: boolean; force?: boolean } = {}): Promise<EnsureResult> {
  // 呼ぶ所（generate-draft-bg-async の入口）は段の入れ物の外なので、この会話の段の表を読んでから決める（冷えた実体で表の all が効かず、ZERO_INITIAL_COST_COND の preferences が抜けるのを防ぐ）
  const ss = await import("./switch-stage");
  const ctx = await ss.loadSwitchStageCtx(conversationId);
  return ss.runWithSwitchStage(ctx, () => ensureInCtx(db, conversationId, opts));
}

async function ensureInCtx(db: SupabaseClient, conversationId: string, opts: { dryRun?: boolean; force?: boolean }): Promise<EnsureResult> {
  if (!opts.force && !autoCustomerFromFreetextOn()) return { action: "none", reason: "off" };
  try {
    const { data: conv } = await db.from("conversations").select("property_customer_id").eq("id", conversationId).maybeSingle();
    if ((conv as { property_customer_id?: string | null } | null)?.property_customer_id) return { action: "none", reason: "already_linked" };
    const { data: msgs } = await db.from("messages").select("text").eq("conversation_id", conversationId).eq("sender", "customer").order("created_at", { ascending: false }).limit(FREETEXT_LOOK_BACK_MSGS);
    const texts = ((msgs ?? []) as Array<{ text: string | null }>).map((m) => m.text).reverse();
    const fields = freetextCustomerFields(texts);
    if (!fields) return { action: "none", reason: "not_enough" };
    const r = await ensureCustomerForSent(db, conversationId, { force: true, dryRun: opts.dryRun, fields, source: AUTO_CUSTOMER_FREETEXT_SOURCE });
    console.log(JSON.stringify({ tag: "customer-from-freetext", conversationId, action: r.action, reason: r.reason ?? null, fields: Object.keys(fields) }));
    return r;
  } catch (e) {
    return { action: "none", reason: `error:${e instanceof Error ? e.message : String(e)}` };
  }
}
