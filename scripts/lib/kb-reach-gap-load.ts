// scripts/lib/kb-reach-gap-load.ts — 決めがブレインに届く道の点検（app/lib/kb-reach-gap.ts）の材料を集める口
//   DB は設計知見の現行 P1 の行（題・本文・根拠・経緯・適用）と rollout_overrides の1行だけを読む（LLM なし・書かない）。
//   コードにある名前はファイルの一覧（app・scripts・chrome-extension の basename）と env の読み手の名前・段階の名簿から作る。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { kbReachSummary, kbReachMorningLine, kbReachDetailOf, KB_REACH_METRIC, type CodeNames, type ReachRow, type ReachSummary } from "../../app/lib/kb-reach-gap";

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

/** コードにある名前（ファイルの basename・スイッチ名・注記が引く設計知見の id8＝16進8字）。
 *  2026-12-24 W1: 本番で動く所（app・chrome-extension の試験でないファイル）の名前・id8 と、今あるファイルの道も返す（kb-reach-gap の scripts だけの印） */
export async function loadCodeNames(root: string = process.cwd()): Promise<CodeNames> {
  const files = new Set<string>(), switches = new Set<string>(), cited = new Set<string>();
  const liveFiles = new Set<string>(), liveCited = new Set<string>(), liveFileNames = new Set<string>(), paths = new Set<string>(), fileNames = new Set<string>();
  const rootN = root.replace(/\\/g, "/").replace(/\/$/, "");
  for (const f of ["app", "scripts", "chrome-extension"].flatMap((d) => walk(join(root, d)))) {
    const fn = f.replace(/\\/g, "/");
    const rel = fn.startsWith(`${rootN}/`) ? fn.slice(rootN.length + 1) : fn;
    const name = fn.split("/").pop()!;
    const base = name.replace(/\.(tsx?|js)$/, "").replace(/\.test$/, "");
    const live = !rel.startsWith("scripts/") && !/__tests__/.test(rel) && !/\.test\.tsx?$/.test(name);
    paths.add(rel); fileNames.add(name);
    if (live) liveFileNames.add(name);
    if (base.includes("-")) { files.add(base); if (live) liveFiles.add(base); }
    if (/__tests__/.test(f)) continue;
    let src = ""; try { src = readFileSync(f, "utf8"); } catch { continue; }
    for (const m of src.matchAll(/\b[0-9a-f]{8}\b/g)) { cited.add(m[0]); if (live) liveCited.add(m[0]); }
    for (const m of src.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)|process\.env\[["']([A-Z][A-Z0-9_]+)["']\]|stagedOn(?:Global)?\(\s*["']([A-Z][A-Z0-9_]+)["']/g)) switches.add(m[1] ?? m[2] ?? m[3]);
  }
  try { const { STAGED_SWITCHES } = await import("../../app/lib/switch-stage"); for (const r of STAGED_SWITCHES) switches.add(r.name); } catch { /* 名簿が読めなければ読み手だけ */ }
  return { files, switches, cited, liveFiles, liveCited, liveFileNames, paths, fileNames };
}

/** 本番の段が off のスイッチ（2026-12-24 W1・読むだけ）: brain-link-map.prodStageOf と同じ順（段の表 → env の記録 brain_switch_versions → 名簿の既定）。
 *  名簿の外で env の記録も無い名前は決められない＝off に数えない（weakCodeOf が live の側に寄せる） */
export async function loadOffSwitches(sb: SupabaseClient, names: ReadonlySet<string>): Promise<Set<string>> {
  const { STAGED_SWITCHES } = await import("../../app/lib/switch-stage");
  const { SWITCH_PREFIXES } = await import("../../app/lib/switch-fingerprint");
  const { parseSwitchText } = await import("../../app/lib/linkage-watch-server");
  const { prodStageOf } = await import("./brain-link-map");
  const { data: ro, error } = await sb.from("rollout_overrides").select("switch_name, stage").limit(1000);
  if (error) return new Set();
  const { data: bsv } = await sb.from("brain_switch_versions").select("switches, last_seen_at").order("last_seen_at", { ascending: false }).limit(1);
  const env = bsv?.[0] ? new Map(Object.entries(parseSwitchText((bsv[0] as { switches: string }).switches))) : null;
  const src = { table: new Map(((ro ?? []) as Array<{ switch_name: string; stage: string }>).map((r) => [r.switch_name, String(r.stage)])), env, recordedPrefixes: SWITCH_PREFIXES, staged: new Map(STAGED_SWITCHES.map((r) => [r.name, r.defaultStage])), defaults: new Map<string, string>() };
  return new Set([...names].filter((n) => prodStageOf(n, src as never).kind === "off"));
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
  const [rows, names0, sitStage] = await Promise.all([loadReplyP1Decisions(sb), loadCodeNames(root), loadSituationStage(sb)]);
  const names: CodeNames = { ...names0, offSwitches: await loadOffSwitches(sb, names0.switches).catch(() => new Set<string>()) };
  const summary = kbReachSummary(rows, loadSituationIds(root), names, { nowMs: o.nowMs ?? Date.now(), sitStage });
  return { summary, line: kbReachMorningLine(summary) };
}

/** 2027-01-01 統括役（#2243・KB 47a264e1）: 朝の数を quality_daily に残す（流れの点検 brain_decisions_reach が読む）。書けなければ誤りの文 */
export async function writeKbReachGap(sb: SupabaseClient, s: ReachSummary, day: string): Promise<string | null> {
  const { error } = await sb.from("quality_daily").upsert({ day, metric: KB_REACH_METRIC, scope: "all", value: s.none, n: s.n, source: "scripts/self-improve.ts（決めがブレインに届く道・app/lib/kb-reach-gap.ts）", detail: kbReachDetailOf(s) } as never, { onConflict: "day,metric,scope" });
  return error ? error.message : null;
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
