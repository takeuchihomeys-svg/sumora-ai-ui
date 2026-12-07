// scripts/audit-property-pass-wide.ts — REACTION_PASS_WIDE（見送りの取りこぼし2つ）を過去のお客様の通に当て、off と on で読みが変わる行を出す（作業員L・2026-11-30・読むだけ・LLM なし）
//   おかしな文の手順の⑦: 全件に当てて変換の前後を目で読む。出すのは手元の画面だけ（--show の時だけ本文の頭80字）・報告には数と会話の頭8字だけ。
//   実行: npx tsx --env-file=.env.local scripts/audit-property-pass-wide.ts [--since=2026-09-01] [--show]
import { createClient } from "@supabase/supabase-js";
import { detectPropertyPass } from "../app/lib/reply-context";
import { isTestConversation } from "../app/lib/test-conversations";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;

(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const since = arg("since", "2026-09-01"), show = process.argv.includes("--show");
  type M = { id: number | string; conversation_id: string; sender: string; text: string | null; created_at: string };
  let from = 0, total = 0, cust = 0;
  const changed: Array<{ conv: string; at: string; text: string; obj: string }> = [];
  const lastStaff = new Map<string, string>();
  for (;;) {
    const { data, error } = await sb.from("messages").select("id, conversation_id, sender, text, created_at").gte("created_at", since).order("created_at", { ascending: true }).order("id", { ascending: true }).range(from, from + 999);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as M[];
    for (const m of rows) {
      total++;
      if (isTestConversation(m.conversation_id)) continue;
      const t = (m.text ?? "").trim();
      if (m.sender !== "customer") { if (t && !/^\[(?:画像|動画|スタンプ|ファイル)\]$/.test(t)) lastStaff.set(m.conversation_id, t); continue; }
      if (!t) continue;
      cust++;
      const staff = lastStaff.get(m.conversation_id) ?? "";
      const off = detectPropertyPass(t, { recentStaffText: staff, wide: false });
      const on = detectPropertyPass(t, { recentStaffText: staff, wide: true });
      if (!off && on) changed.push({ conv: m.conversation_id.slice(0, 8), at: m.created_at.slice(0, 16), text: t.replace(/\s+/g, " ").slice(0, 80), obj: on.object });
    }
    if (rows.length < 1000) break;
    from += 1000;
  }
  console.log(`通 ${total}・お客様の通 ${cust}・off→on で見送りに変わった ${changed.length}`);
  for (const c of changed) console.log(`- ${c.conv} ${c.at} 対象=${show ? c.obj : "（伏せ）"}${show ? ` ｜ ${c.text}` : ""}`);
  process.exitCode = 0;
})().catch((e) => { console.error(e); process.exitCode = 1; });
