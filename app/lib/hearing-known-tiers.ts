// app/lib/hearing-known-tiers.ts — 条件ヒアリングの AIX に「もう聞いた」項目を事実の1行で渡す（純関数＋読み・2026-12-05 作業員A）
//
// 竹内さん 12/05 未明「AIX ツールの部分もちゃんと連携・ちゃんと把握できるように」（統括役・L2 の挙げた 4「ほかの AIX が段を読まない」）。
//   条件ヒアリングの前置き（aix/action の condition_hearing の AI の導入文）は、お客様の条件の段（condition-tiers）を読んでいなかった＝
//   もう答えてもらった項目（エリア・家賃・間取り 等）が分からないまま、導入文を書いていた。
//   ここは段の部品（決まった読み・LLM なし）から「お客様がもう言った項目の名前」だけを1行で渡す。値・数字は渡さない（聞き直さない目安だけ）。
//   ヒアリングの型（9項目）は変えない・言い回しの指示は書かない（言い回しは提案タブ）。読みの関数は condition-tiers（L2 の画面の第一・第二と同じ）
// スイッチ AIX_HEARING_KNOWN_TIERS（段で読む・既定 off）
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { ITEM_JA, type ConditionTiers, type CondItem } from "./condition-tiers";
import { noteWriterMark } from "./writer-mark"; // 2026-12-10 作業員C（#1074）: ログだけだった印を AIX の送った記録（conditions_snapshot.writer_marks）に残す

type Env = Record<string, string | undefined>;
export const hearingKnownTiersOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AIX_HEARING_KNOWN_TIERS", env, STAGE_OFF);

const ORDER: CondItem[] = ["move_in", "area", "rent", "floor_plan", "floor_area", "walk", "building_age", "floor_level", "equipment", "initial_cost"];
/** 段の部品のうち、要確認でない（強さが unsure でない）項目の名前（決まった順・重なりなし） */
export function knownItemsOf(tiers: ConditionTiers | null | undefined): CondItem[] {
  if (!tiers || !Array.isArray(tiers.parts)) return [];
  const have = new Set(tiers.parts.filter((p) => p && p.strength !== "unsure").map((p) => p.item));
  return ORDER.filter((k) => have.has(k));
}
/** 材料の1行（項目が無ければ ""） */
export function hearingKnownLine(tiers: ConditionTiers | null | undefined): string {
  const ks = knownItemsOf(tiers);
  if (!ks.length) return "";
  return `\n\n【お客様がもう伝えてくれた条件の項目（事実・値は書かない・聞き直さない目安）】${ks.map((k) => ITEM_JA[k]).join("・")}`;
}
/** 読んで1行（スイッチ off・お客様が無い・段が無い・失敗は ""） */
export async function hearingKnownNote(db: SupabaseClient, customerId: string | null | undefined, deps?: { loadTiers?: (sb: SupabaseClient, id: string) => Promise<ConditionTiers | null>; env?: Env }): Promise<string> {
  if (!hearingKnownTiersOn(deps?.env) || !customerId) return "";
  try {
    const loadTiers = deps?.loadTiers ?? (await import("./pickup-tiers-reason")).loadTiersForCustomer;
    const tiers = await loadTiers(db, String(customerId));
    const line = hearingKnownLine(tiers);
    if (line) console.log(JSON.stringify({ tag: "aix:hearing-known-tiers", items: knownItemsOf(tiers).length }));
    if (line) noteWriterMark("hearing_known_tiers"); // 2026-12-10 作業員C（#1074）
    return line;
  } catch (e) {
    console.warn("[hearing-known-tiers] 段を読めなかった（無しで続ける）:", e instanceof Error ? e.message : String(e));
    return "";
  }
}
