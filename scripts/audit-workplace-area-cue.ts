// scripts/audit-workplace-area-cue.ts — 地域の手がかり（workplace-area-cue）を直近のお客様の通に当て、当たった通と案を目で読む（読むだけ・LLM なし）
// 実行: npx tsx --env-file=.env.local scripts/audit-workplace-area-cue.ts [--days=90]
import { createClient } from "@supabase/supabase-js";
import { readWorkplaceAreaCue, workplaceCueStaffLine } from "../app/lib/workplace-area-cue";
import { loadStationTokenIndex } from "../app/lib/desired-area-stations-server";
const days = Number(process.argv.find((a) => a.startsWith("--days="))?.slice(7) ?? 90);
(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const rows: Array<{ conversation_id: string; text: string | null; created_at: string }> = [];
  for (let f = 0; ; f += 1000) {
    const { data, error } = await sb.from("messages").select("conversation_id, text, created_at").eq("sender", "customer").gte("created_at", since)
      .or("text.ilike.%職場%,text.ilike.%勤務先%,text.ilike.%会社%,text.ilike.%学校%,text.ilike.%保育園%,text.ilike.%幼稚園%,text.ilike.%実家%,text.ilike.%寄り%,text.ilike.%視野%,text.ilike.%沿線も%,text.ilike.%線も%")
      .order("created_at").range(f, f + 999);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const idx = await loadStationTokenIndex(sb as never);
  if (!idx) throw new Error("駅の表が読めない");
  let hit = 0;
  for (const r of rows) {
    const c = readWorkplaceAreaCue(r.text, idx);
    if (!c) continue;
    hit++;
    console.log(`■ ${r.conversation_id.slice(0, 8)} ${r.created_at.slice(0, 10)} ${workplaceCueStaffLine(c)}\n   根拠: ${c.evidence.slice(0, 100)}`);
  }
  console.log(`\n候補の通 ${rows.length}・当たり ${hit}（${days}日）`);
})().catch((e) => { console.error(e); process.exit(1); });
