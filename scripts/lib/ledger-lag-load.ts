// scripts/lib/ledger-lag-load.ts — 台帳だけ遅れ（app/lib/ledger-lag.ts）の材料を集める口（DB は rollout_overrides と work_items の軽い読みだけ・LLM なし）
//   コードの既定 on: switch-stage の名簿の defaultStage=all ＋ app/lib・app/api の読み手の `!== "off"` の形（codeDefaultOnNamesFromSource）
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./fetch-all-rows";
import { codeDefaultOnNamesFromSource, ledgerLagRows, prodStageMap, LAG_STAGES, type LagItem, type LagRow } from "../../app/lib/ledger-lag";

function tsFiles(dir: string, out: string[] = []): string[] {
  let names: string[] = [];
  try { names = readdirSync(dir); } catch { return out; }
  for (const n of names) {
    if (n === "__tests__" || n === "node_modules" || n.startsWith(".")) continue;
    const p = join(dir, n);
    let st: ReturnType<typeof statSync>; try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) tsFiles(p, out); else if (/\.tsx?$/.test(n)) out.push(p);
  }
  return out;
}

/** コードの既定 on の名前（名簿の all ＋ 読み手の `!== "off"`） */
export async function loadCodeOnSet(root: string = process.cwd()): Promise<Set<string>> {
  const s = new Set<string>();
  try { const { STAGED_SWITCHES } = await import("../../app/lib/switch-stage"); for (const r of STAGED_SWITCHES) if (r.defaultStage.kind === "all") s.add(r.name); } catch { /* 名簿が読めなければ読み手だけ */ }
  const staged = new Set<string>();
  try { const { STAGED_SWITCHES } = await import("../../app/lib/switch-stage"); for (const r of STAGED_SWITCHES) staged.add(r.name); } catch { /* */ }
  for (const f of [...tsFiles(join(root, "app", "lib")), ...tsFiles(join(root, "app", "api"))]) {
    let src = ""; try { src = readFileSync(f, "utf8"); } catch { continue; }
    for (const n of codeDefaultOnNamesFromSource(src)) if (!staged.has(n)) s.add(n); // 名簿にある名前は名簿の既定が正
  }
  return s;
}

export async function runLedgerLag(sb: SupabaseClient, root?: string): Promise<LagRow[]> {
  const [{ data: items, error: e1 }, { data: ro, error: e2 }] = await Promise.all([
    // 2026-12-24 作業員W1（KB 4dfe36db・統括役の頼み「見張りが読む所を先に」）: .limit(N>1000) は1回 1,000行で静かに切れる＝.range で全部読む
    fetchAllRowsResult<LagItem>((a, b) => sb.from("work_items").select("id,title,stage,switch_name,next_step").in("stage", [...LAG_STAGES]).order("id").range(a, b), { label: "ledger-lag work_items", enabled: true }),
    sb.from("rollout_overrides").select("switch_name,stage").limit(2000),
  ]);
  if (e1) throw new Error(e1.message);
  if (e2) throw new Error(e2.message);
  return ledgerLagRows((items ?? []) as LagItem[], prodStageMap((ro ?? []) as Array<{ switch_name: string; stage: string }>), await loadCodeOnSet(root));
}
