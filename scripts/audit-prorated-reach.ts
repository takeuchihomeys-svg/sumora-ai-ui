// scripts/audit-prorated-reach.ts — 本番の日割の問いに、日割の1行（PRORATED_RENT_LINE）が作れるかを PRORATED_TARGET_WIDE の off／on で数える
//   （読むだけ・LLM なし・2026-12-06 作業員A・統括役の頼み「18通のうち1行が作れたのが0」を直す前と後で数える）。重い読み＝夜（22時〜）に流す
//   問いの時刻で切って読む（その後の送付・資料は見ない）。画面には件数と、作れた番の会話の頭8字・時刻・広げた所だけ（名前・本文・額は出さない）
//   実行: npx tsx --env-file=.env.local scripts/audit-prorated-reach.ts [--days=120]
process.env.PRORATED_RENT_LINE = "on";
import { createClient } from "@supabase/supabase-js";
import { isProratedAsk } from "../app/lib/prorated-rent";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
(async () => {
  const { loadProratedRentLine } = await import("../app/lib/prorated-rent-server");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
  const since = new Date(Date.now() - Number(arg("days", "120")) * 86400_000).toISOString();
  const { data, error } = await sb.from("messages").select("conversation_id, text, created_at").eq("sender", "customer").gte("created_at", since).like("text", "%日割%").order("created_at", { ascending: true }).limit(500);
  if (error) { console.error(error.message); process.exit(1); }
  const asks = ((data ?? []) as Array<{ conversation_id: string; text: string | null; created_at: string }>).filter((m) => isProratedAsk(m.text));
  // skip の理由はサーバーの1行（prorated-rent:skip）から拾う
  const orig = console.log;
  let lastSkip = "";
  console.log = (...a: unknown[]) => { const s = String(a[0] ?? ""); const m = /"tag":"prorated-rent:skip".*"why":"([^"]+)"/.exec(s); if (m) { lastSkip = m[1]; return; } if (s.includes("prorated-rent:")) return; orig(...a); };
  const tally = { off: {} as Record<string, number>, on: {} as Record<string, number> };
  const made: string[] = [];
  for (const q of asks) {
    const { data: prev } = await sb.from("messages").select("text, created_at").eq("conversation_id", q.conversation_id).eq("sender", "customer").lt("created_at", q.created_at).order("created_at", { ascending: false }).limit(30);
    const recentCustomer = ((prev ?? []) as Array<{ text: string | null; created_at: string }>).map((m) => ({ text: m.text, at: m.created_at }));
    for (const wide of [false, true]) {
      lastSkip = "";
      let r: Awaited<ReturnType<typeof loadProratedRentLine>> = null;
      try { r = await loadProratedRentLine({ conversationId: q.conversation_id, customerText: q.text ?? "", nowIso: q.created_at, recentCustomer, wide }); } catch { lastSkip = "error"; }
      const k = r ? (r.mismatch ? "mismatch" : "made") : (lastSkip || "unknown");
      const t = wide ? tally.on : tally.off;
      t[k] = (t[k] ?? 0) + 1;
      if (wide && r && !r.mismatch) made.push(`  ${q.conversation_id.slice(0, 8)} ${q.created_at.slice(0, 16)} 広げた所: 月=${r.wide?.month ? "登録" : "発言"} 部屋=${r.wide?.target ?? "元の決め方"}`);
    }
  }
  console.log = orig;
  console.log(`日割の問い ${asks.length}通（${arg("days", "120")}日・お客様の「日割」${(data ?? []).length}通のうち問いの形）`);
  console.log(`  off（今）: ${Object.entries(tally.off).map(([k, v]) => `${k} ${v}`).join("・")}`);
  console.log(`  on（PRORATED_TARGET_WIDE）: ${Object.entries(tally.on).map(([k, v]) => `${k} ${v}`).join("・")}`);
  if (made.length) console.log(`── on で1行が作れた番\n${made.join("\n")}`);
})().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
