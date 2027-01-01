// scripts/audit-completeness.ts — 完成度の1行を晩に数える（作業員L・2026-11-30・LLM なし・費用0）
//   読む物: <exam-cache>/loop-table.json（輪の表）・gap-intake.json（直っていない穴）・--db の時だけ quality_daily の最新（found:full・found:scene_rule_gap・
//   core:conductor_duty:reflect・分野の物差し DOMAIN_CLOSE_METRICS）と work_items の built_off／waiting_owner の数（数えるだけ・夜だけ）。
//   書く物: <exam-cache>/completeness.json（朝の1枚の一番上の1行・止まった段の穴＝gap-intake が読む）。--write の時だけ completeness-history.json に足す。
//   実行: npx tsx --env-file=.env.local scripts/audit-completeness.ts [--db] [--write]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { completenessLine, appendCompleteness, stalledStageGaps, domainReached, type StageVal, type CompletenessHistory } from "./lib/completeness";
import { DOMAIN_CLOSE_METRICS } from "./lib/domain-close";
import { mapTypeStageOf } from "./lib/map-type-table";

const C = examCacheRoot();
const rd = <T>(f: string): T | null => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return null; } };

(async () => {
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  const loop = rd<{ counts?: Record<string, number> }>(join(C, "loop-table.json"));
  const gi = rd<{ notFixed?: number; found?: number }>(join(C, "gap-intake.json"));
  const q: Record<string, { value: number | null; n: number | null }> = {};
  const dom: Record<string, number | null> = {};
  let builtOff: number | null = null, waitingOwner: number | null = null; let mapLeaf: { filled: number; total: number } | null = null;
  if (process.argv.includes("--db")) {
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
    for (const m of ["found:full", "found:scene_rule_gap", "core:conductor_duty:reflect"]) {
      const { data } = await sb.from("quality_daily").select("value, n").eq("metric", m).order("day", { ascending: false }).limit(1);
      const r = (data ?? [])[0] as { value: number | null; n: number | null } | undefined;
      q[m] = { value: r?.value == null ? null : Number(r.value), n: r?.n == null ? null : Number(r.n) };
    }
    for (const [d, m] of Object.entries(DOMAIN_CLOSE_METRICS)) {
      const { data } = await sb.from("quality_daily").select("value").eq("metric", m.metric).eq("scope", m.scope).order("day", { ascending: false }).limit(1);
      const v = (data ?? [])[0] as { value: number | null } | undefined;
      dom[d] = v?.value == null ? null : Number(v.value);
    }
    const cnt = async (stage: string) => { const { count } = await sb.from("work_items").select("id", { count: "exact", head: true }).eq("stage", stage); return count ?? null; };
    builtOff = await cnt("built_off"); waitingOwner = await cnt("waiting_owner");
    // 2026-12-01 作業員L（竹内さん「地図の部分ちゃんと強化していくように徹底する」）: 地図の葉の埋まり＝土台の葉（found:<土台>:<場面>:<欄>）のうち地図の土台（route.*）の最新の日の埋まった数／全部
    try {
      const { data: d0 } = await sb.from("quality_daily").select("day").like("metric", "found:route.%").order("day", { ascending: false }).limit(1);
      const last = ((d0 ?? []) as Array<{ day: string }>)[0]?.day;
      if (last) { const { data: lv } = await sb.from("quality_daily").select("value").eq("day", last).like("metric", "found:route.%").limit(2000); const vs = ((lv ?? []) as Array<{ value: number | null }>).map((r) => Number(r.value ?? 0)); mapLeaf = { filled: vs.filter((v) => v >= 1).length, total: vs.length }; }
    } catch { /* 読めなければ「-」 */ }
  }
  const lc = loop?.counts ?? null;
  const loopTotal = lc ? Object.values(lc).reduce((a, b) => a + b, 0) : null;
  const dr = domainReached(dom);
  const domTotal = dr.reached.length + dr.notReached.length;
  const stages: StageVal[] = [
    { id: "loop_auto", ja: "輪の自動", value: lc ? lc["自動"] ?? 0 : null, total: loopTotal, better: "up", goal: "全部の段が自動" },
    { id: "map_leaf", ja: "地図の葉の埋まり", value: mapLeaf ? mapLeaf.filled : null, total: mapLeaf ? mapLeaf.total : null, better: "up", goal: "地図の土台の葉が全部埋まる" },
    // 2026-12-02 作業員L 2代目（統括役の頼み・地図の型をそろえる）: 地図9×段5（土台→細分化→物差し→自動で弱い所→統括につなぐ）の「ある」の数・4つの LINE の地図は地図ごとに
    (() => { const m = mapTypeStageOf(rd(join(C, "map-types.json"))); return { id: "map_type" as const, ja: "地図の型の段", value: m.value, total: m.total, better: "up" as const, goal: "全部の地図が5段そろう", extra: m.extra }; })(),
    { id: "foundation_full", ja: "土台の欄", value: q["found:full"]?.value ?? null, total: q["found:full"]?.n ?? null, better: "up", goal: "全部の土台の欄がそろう" },
    { id: "duty_reflect", ja: "受け持ちの反映", value: q["core:conductor_duty:reflect"]?.value ?? null, total: q["core:conductor_duty:reflect"]?.n ?? null, better: "up", goal: "全部の土台が反映まで" },
    { id: "scene_rule_gap", ja: "場面の決まりの空き", value: q["found:scene_rule_gap"]?.value ?? null, total: null, better: "down", goal: "0", extra: q["found:scene_rule_gap"]?.n != null ? `（欄 ${q["found:scene_rule_gap"].n}${waitingOwner != null ? `・竹内さんの決め待ちの台帳 ${waitingOwner}` : ""}）` : undefined },
    // built_off の正本は scripts/work-items.ts（台帳の段 built_off の行の数・2027-01-02 #2252）
    { id: "built_off", ja: "作り終えて off", value: builtOff, total: null, better: "down", goal: "試験待ちだけ" },
    { id: "gaps_not_fixed", ja: "直っていない穴", value: gi?.notFixed ?? null, total: null, better: "down", goal: "0" },
    { id: "domain_reached", ja: "分野の目標（仮）", value: domTotal ? dr.reached.length : null, total: domTotal || null, better: "up", goal: "全分野が目標の線", extra: dr.notReached.length ? `（遠い順: ${dr.notReached.slice(0, 3).map((x) => x.domain).join("・")}）` : undefined },
  ];
  const histFile = join(C, "completeness-history.json");
  const hist = rd<CompletenessHistory>(histFile) ?? [];
  const line = completenessLine(stages, hist, day);
  const gaps = stalledStageGaps(stages, hist, day);
  console.log(line);
  if (gaps.length) console.log(`  7日止まった段 ${gaps.length}: ${gaps.map((g) => g.what).join("・")}`);
  writeFileSync(join(C, "completeness.json"), JSON.stringify({ at: new Date().toISOString(), day, stages, domain: dr, gaps, morning: line }, null, 1));
  if (process.argv.includes("--write")) writeFileSync(histFile, JSON.stringify(appendCompleteness(hist, stages, day)));
  process.exitCode = 0;
})().catch((e) => { console.error(e); process.exitCode = 1; });
