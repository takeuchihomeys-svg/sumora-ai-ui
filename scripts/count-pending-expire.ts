// scripts/count-pending-expire.ts — 拾われない検索の指示（automation_commands の pending）を閉じる見込みを数えるだけ（書かない）
//   npx tsx --env-file=.env.local scripts/count-pending-expire.ts
//   決まりは cron と pending の口と同じ（app/lib/automation-expire.ts closeExpiredPending の dry）。
//   2026-12-05 統括役「最初の1回は閉じる件数の見込みを先に数えてから」
import { closeExpiredPending } from "../app/lib/automation-expire";
import { supabase } from "../app/lib/supabase-server";

async function main() {
  const data: Array<{ source?: string | null }> = [];
  for (let off = 0; off < 10000; off += 1000) {
    const { data: page, error } = await supabase.from("automation_commands").select("id, source:payload->>source").eq("status", "pending").order("created_at").range(off, off + 999);
    if (error) throw new Error(error.message);
    data.push(...((page ?? []) as Array<{ source?: string | null }>));
    if ((page ?? []).length < 1000) break;
  }
  const bySource: Record<string, number> = {};
  for (const r of data) {
    const k = r.source ?? "(なし)";
    bySource[k] = (bySource[k] ?? 0) + 1;
  }
  console.log("今の pending（出どころごと）:", bySource);
  const rep = await closeExpiredPending(supabase, { dry: true, logTag: "automation-expire:dry" });
  console.log("閉じる見込み（書いていない）:", { 三時間_AIXと自動便: rep.aix, 三時間_web_brain: rep.brain, 前の日の自動便: rep.previous_day, ok: rep.ok, errors: rep.errors });
  console.log("閉じ方: 行は消さず status を error（3時間）／cancelled（前の日の自動便）にするだけ");
}
main().catch((e) => { console.error(e); process.exit(1); });
