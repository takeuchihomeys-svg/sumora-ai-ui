// scripts/audit-pending-check-keep.ts — 物件確認した の要対応を brain_no_aix で閉じた番に、閉じた時の材料
//   (a) 2段の約束の種類（decision_source の two_stage_promise(..)）(b) 行動台帳の「確認の約束済み・未報告」（confirmationPromisedUnfulfilled）
//   を当て、残した場合にスタッフが後で 物件確認した／物件を送る を押したか（効き目）・押さなかったか（誤って残す）を数える（読むだけ・LLM なし）。
// 2026-12-18 作業員W1（AIX_ITEM_KEEP_PENDING_CHECK の線を引く）
// 実行: npx tsx --env-file=.env.local scripts/audit-pending-check-keep.ts [--days=32]
import { createClient } from "@supabase/supabase-js";
import { isTestConversation } from "../app/lib/test-conversations";
import { buildActionLedger } from "../app/lib/action-ledger";
import { keepPendingCheckItem, twoStageKindOfSource } from "../app/lib/action-item-pending-check-keep";
import { isPostApplyStatus } from "../app/lib/llm-alt-provider";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const arg = (k: string, d: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).split("=")[1];
const DAYS = Number(arg("days", "32"));
const SINCE = new Date(Date.now() - DAYS * 864e5).toISOString();
const ms = (s: string | null | undefined) => (s ? new Date(s).getTime() : NaN);
const jst = (s: string) => new Date(ms(s) + 9 * 3600e3).toISOString().slice(5, 16).replace("T", " ");
const PROP = new Set(["property_check_result", "property_check", "property_send", "property_recommendation", "property_send_new_arrival", "property_send_widen"]);

(async () => {
  const { data: items, error } = await sb.from("aix_action_items").select("id, conversation_id, action, created_at, updated_at, brain_analyzed_msg_ts")
    .eq("dismissed_reason", "brain_no_aix").eq("action", "property_check_result").gte("created_at", SINCE).order("created_at");
  if (error) throw error;
  const rows = (items ?? []).filter((x) => !isTestConversation(String(x.conversation_id)));
  const tally: Record<string, { pressed: number; not: number }> = {};
  const add = (k: string, p: boolean) => { (tally[k] ??= { pressed: 0, not: 0 })[p ? "pressed" : "not"]++; };
  for (const it of rows) {
    const cid = String(it.conversation_id), closed = ms(it.updated_at);
    const [{ data: msgs }, { data: aix }, { data: logs }, { data: after }] = await Promise.all([
      sb.from("messages").select("sender, text, created_at, is_aix_generated, line_message_id").eq("conversation_id", cid).lte("created_at", new Date(closed + 1000).toISOString()).order("created_at", { ascending: false }).limit(200),
      sb.from("aix_usage_logs").select("aix_type, check_pattern, created_at, sent_at, line_message_id, property_names, estimate_sent, template_name").eq("conversation_id", cid).lte("created_at", new Date(closed).toISOString()).order("created_at", { ascending: false }).limit(60),
      sb.from("brain_decision_logs").select("created_at, decision_source, suggested_reply_mode, digest").eq("conversation_id", cid).lte("created_at", new Date(closed + 5000).toISOString()).gte("created_at", new Date(closed - 600e3).toISOString()).order("created_at", { ascending: false }).limit(1),
      sb.from("aix_usage_logs").select("aix_type, created_at").eq("conversation_id", cid).gt("created_at", new Date(closed).toISOString()).lte("created_at", new Date(closed + 7 * 864e5).toISOString()),
    ]);
    const M = [...(msgs ?? [])].reverse();
    const ledger = buildActionLedger({
      now: closed,
      messages: M.map((m) => ({ sender: m.sender, text: m.text ?? "", createdAt: m.created_at, isAix: !!m.is_aix_generated, lineMessageId: m.line_message_id })),
      recentAixRows: (aix ?? []).map((l) => ({ ...l, prop_statuses: null, generated_text: null })) as never,
      lineTasks: [],
      lastCustomerAt: [...M].reverse().find((m) => m.sender === "customer")?.created_at ?? null,
    } as never);
    const src = logs?.[0]?.decision_source ?? null;
    // 申込以降は brain-core が pending_check を付けない（ここは今の status で近似）
    const { data: cv } = await sb.from("conversations").select("status").eq("id", cid).maybeSingle();
    const pendingCheck = ledger.facts.confirmationPromisedUnfulfilled && !isPostApplyStatus((cv as { status?: string } | null)?.status ?? null);
    const k = keepPendingCheckItem({ openAction: it.action, openCreatedAt: it.created_at, twoStage: twoStageKindOfSource(src), pendingCheck, brainPurpose: /\|p:([a-z_]+)\|/.exec(String(((logs?.[0]?.digest ?? {}) as { cb?: string }).cb ?? ""))?.[1] ?? null, paused: false, nowMs: closed });
    const pressed = (after ?? []).some((u) => PROP.has(u.aix_type));
    const key = k.keep ? `残す:${k.why}` : `閉じる:${k.why}`;
    add(key, pressed);
    console.log(`${cid.slice(0, 8)} 閉${jst(it.updated_at)} src=${src ?? "-"} 約束未報告=${pendingCheck} → ${key} ／ 後で押=${pressed ? "あり" : "なし"}`);
  }
  console.log("\n集計（後で 物件確認した／物件を送る を押した／押さなかった）");
  for (const [k, v] of Object.entries(tally)) console.log(`  ${k}: 押した ${v.pressed}・押さず ${v.not}`);
})().catch((e) => { console.error(e); process.exit(1); });
