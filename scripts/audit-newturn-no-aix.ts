// scripts/audit-newturn-no-aix.ts — 要対応の自動の閉じ（brain_no_aix）のうち「お客様の新しい発言があった番」で閉じ、
//   その後スタッフが同じ系統の AIX（物件確認した・物件を送る）を押した行を1件ずつ出す（読むだけ・LLM を呼ばない）。
// 2026-12-18 作業員W1（統括役の依頼: 新しい発言＝物件の URL・画像の追加・別の物件の依頼 をブレインが「AIX なし」と読み違えた8件の材料を分ける）
// 実行: npx tsx --env-file=.env.local scripts/audit-newturn-no-aix.ts [--days=30] [--detail=1]
import { createClient } from "@supabase/supabase-js";
import { isTestConversation } from "../app/lib/test-conversations";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const arg = (k: string, d: string) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).split("=")[1];
const DAYS = Number(arg("days", "30"));
const DETAIL = arg("detail", "1") === "1";
const SINCE = new Date(Date.now() - DAYS * 864e5).toISOString();
const ms = (s: string | null | undefined) => (s ? new Date(s).getTime() : NaN);
const jst = (s: string) => new Date(ms(s) + 9 * 3600e3).toISOString().slice(5, 16).replace("T", " ");
const one = (s: unknown, n = 140) => String(s ?? "").replace(/\s+/g, " ").slice(0, n)
  .replace(/0\d{1,4}-?\d{2,4}-?\d{3,4}/g, "<電話>").replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "<メール>");
const FAM: Record<string, string> = { property_send: "prop", property_recommendation: "prop", property_send_new_arrival: "prop", property_send_widen: "prop", property_check: "check", property_check_result: "check" };
const fam = (a: string | null | undefined) => (a ? FAM[a] ?? a : "");

async function main() {
  const { data: items, error } = await sb.from("aix_action_items")
    .select("id, conversation_id, action, check_pattern, status, brain_analyzed_msg_ts, created_at, updated_at, dismissed_reason")
    .eq("dismissed_reason", "brain_no_aix").gte("created_at", SINCE).order("created_at", { ascending: true });
  if (error) throw error;
  const rows = (items ?? []).filter((it) => !isTestConversation(String(it.conversation_id)) && ["prop", "check"].includes(fam(it.action)));
  console.log(`brain_no_aix（物件確認・物件を送る）${rows.length} 件（${DAYS}日）`);
  let n = 0;
  for (const it of rows) {
    const cid = String(it.conversation_id);
    const base = ms(it.brain_analyzed_msg_ts) || ms(it.created_at);
    const closed = ms(it.updated_at);
    const { data: msgs } = await sb.from("messages").select("sender, text, created_at, is_aix_generated")
      .eq("conversation_id", cid).gte("created_at", new Date(base - 3 * 864e5).toISOString()).lte("created_at", new Date(closed + 7 * 864e5).toISOString())
      .order("created_at", { ascending: true });
    const M = msgs ?? [];
    const newCust = M.filter((m) => m.sender === "customer" && ms(m.created_at) > base + 1000 && ms(m.created_at) <= closed + 1000);
    if (!newCust.length) continue;
    const { data: uses } = await sb.from("aix_usage_logs").select("aix_type, created_at, sent_at").eq("conversation_id", cid)
      .gt("created_at", new Date(closed).toISOString()).lte("created_at", new Date(closed + 7 * 864e5).toISOString()).order("created_at", { ascending: true });
    const same = (uses ?? []).filter((u) => fam(u.aix_type) === fam(it.action) || ["prop", "check"].includes(fam(u.aix_type)));
    if (!same.length) continue;
    n++;
    console.log(`\n#${n} ${cid.slice(0, 8)} item=${it.action}(${it.check_pattern ?? "-"}) 作=${jst(it.created_at)} 番=${it.brain_analyzed_msg_ts ? jst(it.brain_analyzed_msg_ts) : "-"} 閉=${jst(it.updated_at)} → 後で押=${same.map((u) => `${u.aix_type}@${jst(u.sent_at ?? u.created_at)}`).join(",")}`);
    if (!DETAIL) continue;
    const { data: logs } = await sb.from("brain_decision_logs")
      .select("created_at, suggested_action, suggested_reply_mode, analyzed_msg_ts, decision_source, analysis_mode, digest")
      .eq("conversation_id", cid).gte("created_at", new Date(base - 60e3).toISOString()).lte("created_at", new Date(closed + 120e3).toISOString())
      .order("created_at", { ascending: true });
    for (const m of M) {
      const t = ms(m.created_at);
      if (t < base - 2 * 3600e3 || t > closed + 3 * 864e5) continue;
      const tag = m.sender === "customer" ? (t > base + 1000 && t <= closed + 1000 ? "客★" : "客 ") : m.is_aix_generated ? "AIX" : "店 ";
      console.log(`   ${jst(m.created_at)} ${tag} ${one(m.text)}`);
    }
    for (const l of logs ?? []) {
      const d = (l.digest ?? {}) as Record<string, unknown>;
      console.log(`   [判断 ${jst(l.created_at)}] ${l.suggested_reply_mode}/${l.suggested_action ?? "-"} src=${l.decision_source ?? "-"} mode=${l.analysis_mode ?? "-"} 番=${l.analyzed_msg_ts ? jst(l.analyzed_msg_ts) : "-"} digest=${one(JSON.stringify(d), 400)}`);
    }
  }
  console.log(`\n新しい発言の番で閉じ・後で物件確認/物件を送るを押した: ${n} 件`);
}
main().catch((e) => { console.error(e); process.exit(1); });
