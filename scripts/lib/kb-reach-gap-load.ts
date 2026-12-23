// scripts/lib/kb-reach-gap-load.ts — 決めがブレインに届く道の点検（app/lib/kb-reach-gap.ts）の材料を集める口
//   DB は設計知見の現行 P1 の行（題・本文・根拠・経緯・適用）と rollout_overrides の1行だけを読む（LLM なし・書かない）。
//   コードにある名前はファイルの一覧（app・scripts・chrome-extension の basename）と env の読み手の名前・段階の名簿から作る。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { kbReachSummary, kbReachMorningLine, type CodeNames, type ReachRow, type ReachSummary } from "../../app/lib/kb-reach-gap";

function walk(dir: string, out: string[] = []): string[] {
  let names: string[] = [];
  try { names = readdirSync(dir); } catch { return out; }
  for (const n of names) {
    if (n === "node_modules" || n.startsWith(".")) continue;
    const p = join(dir, n);
    let st: ReturnType<typeof statSync>; try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) walk(p, out); else if (/\.(tsx?|js)$/.test(n)) out.push(p);
  }
  return out;
}

/** コードにある名前（ファイルの basename・スイッチ名・注記が引く設計知見の id8＝16進8字） */
export async function loadCodeNames(root: string = process.cwd()): Promise<CodeNames> {
  const files = new Set<string>(), switches = new Set<string>(), cited = new Set<string>();
  for (const f of ["app", "scripts", "chrome-extension"].flatMap((d) => walk(join(root, d)))) {
    const base = f.replace(/\\/g, "/").split("/").pop()!.replace(/\.(tsx?|js)$/, "").replace(/\.test$/, "");
    if (base.includes("-")) files.add(base);
    if (/__tests__/.test(f)) continue;
    let src = ""; try { src = readFileSync(f, "utf8"); } catch { continue; }
    for (const m of src.matchAll(/\b[0-9a-f]{8}\b/g)) cited.add(m[0]);
    for (const m of src.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)|process\.env\[["']([A-Z][A-Z0-9_]+)["']\]|stagedOn(?:Global)?\(\s*["']([A-Z][A-Z0-9_]+)["']/g)) switches.add(m[1] ?? m[2] ?? m[3]);
  }
  try { const { STAGED_SWITCHES } = await import("../../app/lib/switch-stage"); for (const r of STAGED_SWITCHES) switches.add(r.name); } catch { /* 名簿が読めなければ読み手だけ */ }
  return { files, switches, cited };
}

/** 状況の表の id（app/lib/kb-situations.json） */
export function loadSituationIds(root: string = process.cwd()): Set<string> {
  try {
    const j = JSON.parse(readFileSync(join(root, "app", "lib", "kb-situations.json"), "utf8")) as { items?: Array<{ id: string }> };
    return new Set((j.items ?? []).map((x) => x.id));
  } catch { return new Set(); }
}

/** 現行の返信の P1 の決め（brain-priority-server.isReplyP1Decision と同じ線） */
export async function loadReplyP1Decisions(sb: SupabaseClient): Promise<ReachRow[]> {
  const { isReplyP1Decision } = await import("../../app/lib/brain-priority-server");
  const all: Array<ReachRow & { tags: string[] | null; priority: number | null; is_current: boolean }> = [];
  for (let from = 0; from < 20_000; from += 1000) {
    const { data, error } = await sb.from("system_design_thinking").select("id, title, insight, rationale, context, applied_to, tags, priority, is_current, created_at")
      .eq("is_current", true).eq("priority", 1).order("id").range(from, from + 999);
    if (error) throw new Error(`system_design_thinking: ${error.message}`);
    all.push(...((data ?? []) as never[]));
    if ((data ?? []).length < 1000) break;
  }
  return all.filter((r) => isReplyP1Decision(r as never));
}

/** 状況で引くスイッチの段（本番の段の表 → 無ければ名簿の既定・読めなければ null） */
export async function loadSituationStage(sb: SupabaseClient): Promise<string | null> {
  const name = "BRAIN_PRIORITY_KB_SITUATION";
  const { data, error } = await sb.from("rollout_overrides").select("stage").eq("switch_name", name).limit(1);
  if (error) return null;
  const s = (data as Array<{ stage: string }> | null)?.[0]?.stage;
  if (s) return String(s);
  try { const { STAGED_SWITCHES } = await import("../../app/lib/switch-stage"); const r = STAGED_SWITCHES.find((x) => x.name === name); return r ? (r.defaultStage.kind === "pct" ? `pct:${(r.defaultStage as { pct: number }).pct}` : r.defaultStage.kind) : null; } catch { return null; }
}

export async function runKbReachGap(sb: SupabaseClient, o: { root?: string; nowMs?: number } = {}): Promise<{ summary: ReachSummary; line: string }> {
  const root = o.root ?? process.cwd();
  const [rows, names, sitStage] = await Promise.all([loadReplyP1Decisions(sb), loadCodeNames(root), loadSituationStage(sb)]);
  const summary = kbReachSummary(rows, loadSituationIds(root), names, { nowMs: o.nowMs ?? Date.now(), sitStage });
  return { summary, line: kbReachMorningLine(summary) };
}

// 手で回す: npx tsx --env-file=.env.local scripts/lib/kb-reach-gap-load.ts [--json]
if (/kb-reach-gap-load\.ts$/.test(process.argv[1] ?? "")) {
  (async () => {
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "", { auth: { persistSession: false } });
    const r = await runKbReachGap(sb as never);
    console.log(r.line);
    if (process.argv.includes("--json")) console.log(JSON.stringify(r.summary, null, 1));
  })().catch((e) => { console.error(e); process.exit(1); });
}
