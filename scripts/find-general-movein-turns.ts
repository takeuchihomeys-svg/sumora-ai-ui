// scripts/find-general-movein-turns.ts — 物件を指さない「最短でいつ入居」の実送信の番を探す（読むだけ・LLM なし・DB に書かない）
// 2026-12-09 作業員F（台帳 #876・GENERAL_MOVEIN_ANSWER の試験の問題の候補）。
//   お客様の発言（文に「入居」）→ general-movein-question.isGeneralMoveInTurn で絞る → 次のスタッフの手（返信の本文・AIX）と、
//   その番のブレインの判断（brain_decision_logs の一番近い行）を並べる。会話 id は頭8字だけ・本文は伏せた先頭だけ。
//   昼（9〜22時 JST）は --days=3 まで（--daytime-ok で越える）。
// 使い方: npx tsx --env-file=.env.local scripts/find-general-movein-turns.ts [--days=120] [--json=<out>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { isGeneralMoveInTurn } from "../app/lib/general-movein-question";
import { isTestConversation } from "../app/lib/test-conversations";
import { maskExamText } from "./lib/brain-exam-mask";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const days = Number(arg("days", "120"));
const hourJst = (new Date().getUTCHours() + 9) % 24;
if (hourJst >= 9 && hourJst < 22 && days > 3 && !process.argv.includes("--daytime-ok")) {
  console.error(`昼（JST ${hourJst}時）は --days=3 まで（重い読みは22時以降）`); process.exit(1);
}
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
type Msg = { conversation_id: string; sender: string; text: string | null; created_at: string; quoted_message_id: string | null; is_aix_generated: boolean | null };

async function main() {
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  const cands: Msg[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("messages").select("conversation_id, sender, text, created_at, quoted_message_id, is_aix_generated")
      .eq("sender", "customer").gte("created_at", since).ilike("text", "%入居%").order("created_at", { ascending: true }).range(from, from + 999);
    if (error) throw error;
    cands.push(...(data as Msg[]));
    if (!data || data.length < 1000) break;
  }
  const out: Array<Record<string, unknown>> = [];
  for (const c of cands) {
    if (isTestConversation(c.conversation_id)) continue;
    if (!isGeneralMoveInTurn({ text: c.text, hasImage: false, quoted: !!c.quoted_message_id, turnStartAt: c.created_at, lastPropertySentAt: null })) continue;
    // 前72時間の送付と今の番の画像
    const t0 = Date.parse(c.created_at);
    const [{ data: sent }, { data: around }, { data: brain }] = await Promise.all([
      sb.from("sent_properties").select("sent_at").eq("conversation_id", c.conversation_id).lt("sent_at", c.created_at).order("sent_at", { ascending: false }).limit(1),
      sb.from("messages").select("sender, text, created_at, is_aix_generated").eq("conversation_id", c.conversation_id)
        .gte("created_at", new Date(t0 - 30 * 60_000).toISOString()).lte("created_at", new Date(t0 + 6 * 3600_000).toISOString()).order("created_at", { ascending: true }).limit(40),
      sb.from("brain_decision_logs").select("created_at, suggested_action, suggested_reply_mode, decision_source").eq("conversation_id", c.conversation_id)
        .gte("created_at", c.created_at).lte("created_at", new Date(t0 + 3 * 3600_000).toISOString()).order("created_at", { ascending: true }).limit(1),
    ]);
    const lastSent = (sent as Array<{ sent_at: string }> | null)?.[0]?.sent_at ?? null;
    const ms = (around ?? []) as Array<{ sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null }>;
    const turnImgs = ms.filter((m) => m.sender === "customer" && Math.abs(Date.parse(m.created_at) - t0) < 10 * 60_000 && /^\s*\[画像\]/.test(m.text ?? "")).length;
    if (!isGeneralMoveInTurn({ text: c.text, hasImage: turnImgs > 0, quoted: !!c.quoted_message_id, turnStartAt: c.created_at, lastPropertySentAt: lastSent })) continue;
    const staff = ms.filter((m) => m.sender !== "customer" && Date.parse(m.created_at) > t0).slice(0, 3);
    const b = (brain as Array<{ suggested_action: string | null; suggested_reply_mode: string | null; decision_source: string | null }> | null)?.[0] ?? null;
    out.push({
      conv: c.conversation_id.slice(0, 8), conversation_id: c.conversation_id, at: c.created_at,
      customer: maskExamText(String(c.text ?? ""), null).slice(0, 120),
      staff: staff.map((m) => `${m.is_aix_generated ? "【AIX】" : ""}${maskExamText(String(m.text ?? ""), null).slice(0, 100)}`),
      brain: b ? `${b.suggested_reply_mode ?? "?"}/${b.suggested_action ?? "-"}（${b.decision_source ?? "-"}）` : null,
    });
  }
  for (const r of out) console.log(`${r.conv} ${r.at} brain=${r.brain}\n  客: ${String(r.customer).replace(/\s+/g, " ")}\n  ${(r.staff as string[]).map((s) => s.replace(/\s+/g, " ")).join("\n  ")}`);
  console.log(`\n候補 ${cands.length} → 物件を指さない入居時期の問い ${out.length}`);
  const j = arg("json"); if (j) writeFileSync(j, JSON.stringify(out, null, 1));
}
main().catch((e) => { console.error(e); process.exit(1); });
