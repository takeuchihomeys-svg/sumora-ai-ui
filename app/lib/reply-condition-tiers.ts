// app/lib/reply-condition-tiers.ts — LINE の返信の下書きの材料に、条件の段（第一希望・第二希望）の1行を足す（REPLY_CONDITION_TIERS・既定 off）
//
// 2026-12-05 作業員L 2代目（竹内さん「LINE のお客さんの条件のところもこれ理解できるようになる必要がある」・統括役の頼み③）:
//   返信の下書き（generate-reply）は段を読む所が無く、「〜の条件でお探しします」のように条件を言い直す時に登録の列の字を使っていた＝第一・第二の区別が文に出ない。
//   ブレイン（brain-pickup-tiers）と同じ段（condition-tiers・PROPERTY_CONDITION_TIERS の段の中）の1行を、返信のお客様の概要の後ろに事実だけで足す。
//   帖数・㎡は文に書かない決まり（竹内さんの決め 12/03・作業員A 0fd7dd27d）＝1行の「洋室N帖以上」は「洋室の広さの条件あり」に替えて渡す。
//   申込以降の会話・お客様の行が無い・段が作れない・読みが 1.5秒を越えた時は何も足さない（今までと同じ）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { conditionTiersLine, type ConditionTiers } from "./condition-tiers";
import { DRAFT_SKIP_STATUSES } from "./conversation-status";
import { noteWriterMark } from "./writer-mark"; // 2027-01-02 作業員W2（#2253 Q4・統括役の決め: 印なしだけが欠けの部品の印・今夜の形（ア）＝部品の中の口）

type Env = Record<string, string | undefined>;
export const replyConditionTiersOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("REPLY_CONDITION_TIERS", env, STAGE_OFF);
export const REPLY_TIERS_TIMEOUT_MS = 1500;
export const REPLY_TIERS_HEAD = "【物件出しの条件の段（お客様の答えから・事実だけ。第一希望で探し、少ない時は第二希望の段で広げる。帖数・㎡は文に書かない）】";

/** 段の1行を返信の材料の形に（純関数）。段が無い・空は "" */
export function replyTiersNoteOf(t: ConditionTiers | null | undefined): string {
  const line = conditionTiersLine(t ?? null).replace(/洋室\d+(?:\.\d+)?帖以上/g, "洋室の広さの条件あり").replace(/\d+(?:\.\d+)?\s*(?:㎡|平米)以上/g, "広さの条件あり").replace(/第一:/g, "第一希望:").replace(/第二:/g, "第二希望:");
  return line.trim() ? `\n${REPLY_TIERS_HEAD}\n${line.trim()}` : "";
}

/** 1会話分を読んで返信の材料の行を返す（スイッチ off・会話にお客様の行が無い・申込以降・失敗・時間切れは ""） */
export async function replyConditionTiersNote(sb: SupabaseClient, conversationId: string, env?: Env): Promise<string> {
  if (!replyConditionTiersOn(env)) return "";
  const work = (async () => {
    const { data: cv } = await sb.from("conversations").select("property_customer_id, status").eq("id", conversationId).maybeSingle();
    const c = cv as { property_customer_id?: string | null; status?: string | null } | null;
    if (!c?.property_customer_id || DRAFT_SKIP_STATUSES.has(String(c.status ?? ""))) return "";
    const { data: row } = await sb.from("property_customers")
      .select("id, parent_customer_id, desired_area, floor_plan, rent_max, rent_min, building_age, walk_minutes, initial_cost_limit, move_in_time, preferences, ng_points, floor_area_min")
      .eq("id", c.property_customer_id).maybeSingle();
    if (!row) return "";
    const { loadConditionTiers } = await import("./condition-tiers-server");
    const t = await loadConditionTiers(sb, row as never, env);
    const note = replyTiersNoteOf(t);
    if (note) { console.log(JSON.stringify({ tag: "reply:condition-tiers", conversationId, chars: note.length })); noteWriterMark("reply_condition_tiers"); } // 書き手の印（on の時だけここに来る）
    return note;
  })().catch(() => "");
  return Promise.race([work, new Promise<string>((r) => setTimeout(() => r(""), REPLY_TIERS_TIMEOUT_MS))]);
}
