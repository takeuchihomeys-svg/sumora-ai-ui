// 2026-12-10 作業員C（aya ae321772・統括役の決め: 30日で変わる番を目で読み、誤り0なら all）
//   A ESTIMATE_REQUEST_ITADAKITAI: お客様の文で新しい網だけが当たる番＝見積の依頼になる番（その後のスタッフの実送信に見積の約束があるか並べる）
//   B IMAGE_READ_NOT_FORM: 条件フォームと読んでいた文のうち、on でフォームでなくなる番（画像の読みだけでフォームになっていた番）
//   使い方: npx tsx --env-file=.env.local scripts/audit-entry-misread.ts --days=30 [--json=path]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { ESTIMATE_REQUEST_WISH_RE } from "../app/lib/entry-misread-fix";
import { CUSTOMER_ESTIMATE_REQUEST_RE } from "../app/lib/line-reply-prompts";
import { isConditionFormMessage } from "../app/lib/reply-context";
import { isTestConversation } from "../app/lib/test-conversations";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const days = Number(arg("days") ?? 30);
const since = new Date(Date.now() - days * 864e5).toISOString();
const clip = (s: string, n = 90) => (s ?? "").replace(/\s+/g, " ").slice(0, n);

async function pageAll(build: (from: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>) {
  const out: Array<Record<string, unknown>> = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from);
    if (error) throw error;
    out.push(...((data ?? []) as Array<Record<string, unknown>>));
    if (!data || data.length < 1000) break;
  }
  return out;
}

(async () => {
  const msgs = await pageAll((from) => sb.from("messages").select("conversation_id,sender,text,created_at").eq("sender", "customer").gte("created_at", since).or("text.ilike.%見積%,text.ilike.%[画像]%").order("created_at").range(from, from + 999));
  const A: Array<Record<string, unknown>> = [], B: Array<Record<string, unknown>> = [];
  for (const m of msgs) {
    const conv = String(m.conversation_id), text = String(m.text ?? "");
    if (isTestConversation(conv)) continue;
    if (ESTIMATE_REQUEST_WISH_RE.test(text) && !CUSTOMER_ESTIMATE_REQUEST_RE.test(text)) A.push({ conv: conv.slice(0, 8), at: m.created_at, conv_full: conv, text: clip(text, 120) });
    if (text.includes("[画像]")) {
      delete process.env.IMAGE_READ_NOT_FORM;
      const off = isConditionFormMessage(text);
      process.env.IMAGE_READ_NOT_FORM = "on";
      const on = isConditionFormMessage(text);
      delete process.env.IMAGE_READ_NOT_FORM;
      if (off && !on) B.push({ conv: conv.slice(0, 8), at: m.created_at, head: clip(text, 140) });
    }
  }
  // A: その後 24h のスタッフの文に見積の約束・見積書があるか
  for (const a of A) {
    const { data } = await sb.from("messages").select("text,created_at").eq("conversation_id", a.conv_full as string).eq("sender", "staff").gt("created_at", a.at as string).order("created_at").limit(4);
    const st = (data ?? []).map((r) => String(r.text ?? "")).join(" / ");
    a.staff = clip(st, 160);
    a.staff_estimate = /見積/.test(st);
    a.staff_max = /最大限/.test(st);
    delete a.conv_full;
  }
  console.log(`customer msgs read=${msgs.length} days=${days}`);
  console.log(`\nA 新しい網だけが当たる番: ${A.length}（その後スタッフが見積に触れた ${A.filter((a) => a.staff_estimate).length}・最大限 ${A.filter((a) => a.staff_max).length}）`);
  for (const a of A) console.log(`  ${a.conv} ${a.at} 客「${a.text}」\n     → スタッフ「${a.staff}」`);
  console.log(`\nB on でフォームでなくなる番: ${B.length}`);
  for (const b of B) console.log(`  ${b.conv} ${b.at} 「${b.head}」`);
  const j = arg("json");
  if (j) writeFileSync(j, JSON.stringify({ A, B }, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
