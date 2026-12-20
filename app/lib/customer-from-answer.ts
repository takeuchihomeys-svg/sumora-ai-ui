// app/lib/customer-from-answer.ts — 見出しの無い条件の答えが届いたのに、会話にお客様の行（property_customers）が無い時に作る
//   2026-12-10 作業員F（竹内さん 12/10 01:26・統括役の頼み 1「条件の行が作られない穴」・line-webhook-text.ts は触らない約束のまま webhook の外で埋める）
//   実物 effba46a: 最初の通が見出しの無い条件の答え（ワンケー・トイレ風呂別・数字だけの行）で、webhook の isFormatMessage に当たらず行が作られなかった。
//   読み: condition-answer-read.readConditionAnswer（決定論・90日の監査で当たった 10通は全部本物の条件の答え・行が無かったのは effba46a の1通だけ）
//   作り方: auto-customer-from-sent.ensureCustomerForSent（同じ LINE の行があれば結ぶだけ・アカウントまたぎは結ばない・作る直前にもう一度確かめる）に読めた欄を渡す
//   呼ぶ所: generate-draft-bg-async の入口（お客様の番・会話に行が無い時だけ）。スイッチ AUTO_CUSTOMER_FROM_ANSWER（既定 off）
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOnGlobal } from "./staged-global";
import { ensureCustomerForSent, type EnsureResult } from "./auto-customer-from-sent";
import { readConditionAnswer, conditionAnswerFields } from "./condition-answer-read";

type Env = Record<string, string | undefined>;
export const AUTO_CUSTOMER_FROM_ANSWER = "AUTO_CUSTOMER_FROM_ANSWER";
export const autoCustomerFromAnswerOn = (env?: Env) => stagedOnGlobal("AUTO_CUSTOMER_FROM_ANSWER", env); // 名前は文字列で直書き（stage-coverage の点検が読める形・12/10 作業員F）
/** 作った行の印（property_condition_history.source_message_id） */
export const AUTO_CUSTOMER_ANSWER_SOURCE = "auto_customer_from_answer";
/** 条件の答えを探す範囲（今の番のお客様の通・新しい順） */
const LOOK_BACK_MSGS = 5;
const LOOK_BACK_MS = 6 * 3600 * 1000;

/** 今の番のお客様の通（新しい順）から、条件の答えとして読める最初の1通の欄（純関数） */
export function answerFieldsFromRecent(msgs: ReadonlyArray<{ text: string | null; created_at: string }>, nowMs: number): Record<string, unknown> | null {
  for (const m of msgs.slice(0, LOOK_BACK_MSGS)) {
    if (nowMs - Date.parse(m.created_at) > LOOK_BACK_MS) break;
    const a = readConditionAnswer(m.text);
    if (a) return conditionAnswerFields(a);
  }
  return null;
}

/** 会話に行が無く、今の番に条件の答えがあれば行を作る（off は何もしない・失敗しても投げない） */
export async function ensureCustomerFromAnswer(db: SupabaseClient, conversationId: string, opts: { dryRun?: boolean; force?: boolean; nowMs?: number } = {}): Promise<EnsureResult> {
  if (!opts.force && !autoCustomerFromAnswerOn()) return { action: "none", reason: "off" };
  try {
    const { data: conv } = await db.from("conversations").select("property_customer_id").eq("id", conversationId).maybeSingle();
    if ((conv as { property_customer_id?: string | null } | null)?.property_customer_id) return { action: "none", reason: "already_linked" };
    const { data: msgs } = await db.from("messages").select("text, created_at").eq("conversation_id", conversationId).eq("sender", "customer").order("created_at", { ascending: false }).limit(LOOK_BACK_MSGS);
    const fields = answerFieldsFromRecent((msgs ?? []) as Array<{ text: string | null; created_at: string }>, opts.nowMs ?? Date.now());
    if (!fields) return { action: "none", reason: "no_answer" };
    const r = await ensureCustomerForSent(db, conversationId, { force: true, dryRun: opts.dryRun, fields, source: AUTO_CUSTOMER_ANSWER_SOURCE });
    console.log(JSON.stringify({ tag: "customer-from-answer", conversationId, action: r.action, reason: r.reason ?? null, fields: Object.keys(fields) }));
    return r;
  } catch (e) {
    return { action: "none", reason: `error:${e instanceof Error ? e.message : String(e)}` };
  }
}
