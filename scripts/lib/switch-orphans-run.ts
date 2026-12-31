/**
 * 宙に浮いたスイッチの数え（読むだけ・LLM 0・DB は名前と台帳の文）。純関数は ./switch-orphans.ts。
 * 2026-12-31 統括役（台帳 #1608 ①）: 朝の self-improve の夜の回から呼ぶ（quality_daily core:switch_off_orphan・流れの点検 switch_off_orphan が見る）。
 *   本番の env の記録・段の表・台帳のどれかが読めない日は null（数えない＝流れの点検は「止まっている」で気づく）
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { envRecordOf, registryOffEntries, switchOrphans, type LedgerLite, type SwitchOrphanResult } from "./switch-orphans";

export async function switchOrphansNow(sb: SupabaseClient, root: string = process.cwd()): Promise<SwitchOrphanResult | null> {
  const src = readFileSync(join(root, "app/lib/switch-stage.ts"), "utf8");
  const { data: ov, error: e1 } = await sb.from("rollout_overrides").select("switch_name");
  if (e1) return null;
  const { data: bv, error: e2 } = await sb.from("brain_switch_versions").select("switches").order("last_seen_at", { ascending: false }).range(0, 0);
  if (e2 || !bv?.length) return null;
  const ledger: LedgerLite[] = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await sb.from("work_items").select("id,stage,switch_name,kb_ids,title,next_step,exam_result,blocker,done_definition").order("id", { ascending: true }).range(off, off + 999);
    if (error) return null;
    const rows = (data ?? []) as Array<{ id: number; stage: string; switch_name: string | null; kb_ids: string[] | null; title: string | null; next_step: string | null; exam_result: string | null; blocker: string | null; done_definition: string | null }>;
    for (const w of rows) ledger.push({ id: w.id, stage: w.stage, switch_name: w.switch_name, kb_ids: w.kb_ids, text: [w.title, w.next_step, w.exam_result, w.blocker, w.done_definition].filter(Boolean).join("\n") });
    if (rows.length < 1000) break;
  }
  const tableNames = new Set(((ov ?? []) as Array<{ switch_name: string }>).map((r) => r.switch_name));
  return switchOrphans({ registryOff: registryOffEntries(src), tableNames, env: envRecordOf((bv[0] as { switches: string | null }).switches), ledger });
}
