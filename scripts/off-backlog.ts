// scripts/off-backlog.ts — 作り終えて off のまま（台帳 built_off）の棚卸しと毎晩の口の案（読むだけ・LLM なし）
//
// 2026-12-07 作業員C（竹内さんの決定 12/07「改善の循環を仕組みとして強化し速くする」P1・統括役の頼み）。分け方と値打ちは scripts/lib/off-backlog.ts。
//   読む物: 台帳 work_items の built_off（200行ほど・軽い）／rollout_overrides（上書き）／コード（app・scripts/lib）／試験の置き場（off の基準の答え・scene-map・
//   前に流した組の --only）／spec.json。書く物（--write の時だけ）: <exam-cache>/night-plan-proposal-<晩の日>.json（夜の計画の形の案・係はこれを自分では積まない＝
//   統括役が見て night-plan-<日>.json に移す）と quality_daily の core:off_backlog。--force は付けない・値打ちの関所（余地0は積まない）を前もって当てる。
// 実行: npx tsx --env-file=.env.local scripts/off-backlog.ts [--md=<出力>] [--json=<出力>] [--cap-usd=8] [--max-exams=6] [--write]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { classifyOff, hasName, recordOnlyLine, shadowStageLine, nightProposal, offHeadline, proposalToNightPlan, worthOrderOff, OFF_KIND_JA, type OffKind, type OffRow, type OffVerdict, type NightProposal } from "./lib/off-backlog";
import { loadOffPass } from "./lib/exam-worth";
import { BASELINE_DIR } from "./lib/brain-exam-baseline";
import { examCacheRoot } from "./lib/llm-cassette";
import { targetMarkOf } from "./lib/exam-snapshot-need";
import { STAGED_SWITCHES } from "../app/lib/switch-stage";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);

function codeFiles(): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      if (f === "node_modules" || f.startsWith(".") || f === "__tests__") continue;
      const p = join(d, f); const st = statSync(p);
      if (st.isDirectory()) walk(p); else if (/\.(ts|tsx|js)$/.test(f)) out.push(readFileSync(p, "utf8"));
    }
  };
  for (const d of ["app", "scripts/lib"]) { try { walk(d); } catch { /* 無い */ } }
  return out;
}
/** 既定 on の形（scripts/lib/decisions-reflected.ts の defaultOnInCode と同じ2つ） */
function defaultOn(name: string, code: string): boolean {
  return new RegExp(`${name}\\s*\\?\\?\\s*""\\)[^\\n]{0,60}!==\\s*"off"`).test(code)
    || new RegExp(`${name}\\s*\\?\\?\\s*""\\)[\\s\\S]{0,300}?===\\s*"off"\\s*\\?\\s*"off"\\s*:\\s*"on"`).test(code);
}
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);

export type OffBacklog = {
  verdicts: OffVerdict[]; counts: Record<OffKind, number>; proposal: NightProposal; day: string;
  head: { remaining: number; yesterday: number | null; onLastNight: number; queuedTonight: number };
};

export async function runOffBacklog(sb: SupabaseClient, o: { now?: number; capUsd?: number; maxExams?: number } = {}): Promise<OffBacklog> {
  const now = o.now ?? Date.now();
  const { data: rows, error } = await sb.from("work_items").select("id,title,switch_name,stage,exam_result,blocker,next_step,priority").eq("stage", "built_off").order("id").range(0, 999);
  if (error) throw new Error(`work_items: ${error.message}`);
  const { data: ov } = await sb.from("rollout_overrides").select("switch_name,stage");
  const ovMap = new Map(((ov ?? []) as Array<{ switch_name: string; stage: string }>).map((r) => [r.switch_name, String(r.stage ?? "")]));
  const staged = new Map(STAGED_SWITCHES.map((s) => [s.name, s.defaultStage.kind]));
  const files = codeFiles(); const code = files.join("\n");
  const isOn = (sw: string) => {
    const st = ovMap.get(sw);
    if (st != null) return /^(?:all|on)$/i.test(st);
    if (staged.has(sw)) return staged.get(sw) !== "off" || defaultOn(sw, code);
    return defaultOn(sw, code);
  };
  const lines = files.flatMap((f) => f.split(/\r?\n/));
  const recordOnlyInCode = (sw: string) => lines.some((l) => l.includes(sw) && hasName(l, sw) && recordOnlyLine(l));
  const shadowStageInCode = (sw: string) => lines.some((l) => l.includes(sw) && hasName(l, sw) && shadowStageLine(l));
  const root = examCacheRoot();
  const qdir = join(root, "exam-queue");
  const sceneMap = (() => { try { return JSON.parse(readFileSync(join(qdir, "scene-map.json"), "utf8")) as Record<string, { only?: string[] }>; } catch { return {}; } })();
  const pastOnly = new Map<string, Set<string>>();
  for (const sub of ["done", "."]) {
    let fs: string[] = []; try { fs = readdirSync(join(qdir, sub)).filter((f) => f.endsWith(".json")); } catch { continue; }
    for (const f of fs) {
      try {
        const j = JSON.parse(readFileSync(join(qdir, sub, f), "utf8")) as { switch?: string; only?: string; runner?: string };
        if (!j.switch || j.runner === "tsc-remote" || !j.only) continue;
        const set = pastOnly.get(j.switch) ?? new Set<string>();
        for (const id of String(j.only).split(",").map((x) => x.trim()).filter((x) => /^q\d+$/.test(x))) set.add(id);
        pastOnly.set(j.switch, set);
      } catch { /* 読めない */ }
    }
  }
  const effOf = (sw: string) => [...new Set([...(sceneMap[sw]?.only ?? []), ...(pastOnly.get(sw) ?? [])])].slice(0, 8);
  const spec = (() => { try { return JSON.parse(readFileSync("scripts/brain-exam/spec.json", "utf8")) as Array<{ id: string; type?: string; source?: string }>; } catch { return []; } })();
  const off = loadOffPass(BASELINE_DIR, now);
  const verdicts = ((rows ?? []) as OffRow[]).map((r) => classifyOff(r, { isOn, recordOnlyInCode, shadowStageInCode, markOf: targetMarkOf, effOf, off, spec })).sort(worthOrderOff);
  const counts = { stop: 0, record_only: 0, shadow: 0, needs_exam: 0, already_on: 0, no_switch: 0 } as Record<OffKind, number>;
  for (const v of verdicts) counts[v.kind]++;
  const day = jstDay(now);
  const proposal = nightProposal(verdicts, { capUsd: o.capUsd, maxExams: o.maxExams, day });

  // 先頭の1行の材料（軽い読みだけ）
  const { data: prev } = await sb.from("quality_daily").select("day,value").eq("metric", "core:off_backlog").lt("day", day).order("day", { ascending: false }).limit(1);
  const yesterday = (prev?.[0] as { value?: number } | undefined)?.value ?? null;
  const since = new Date(now - 24 * 3_600_000).toISOString();
  const { count: onLastNight } = await sb.from("work_items").select("id", { count: "exact", head: true }).in("stage", ["on", "done"]).not("switch_name", "is", null).gte("updated_at", since);
  let queuedTonight = 0;
  for (const sub of ["done", "."]) {
    let fs: string[] = []; try { fs = readdirSync(join(qdir, sub)).filter((f) => /\.json(?:\.claimed)?$/.test(f)); } catch { continue; }
    for (const f of fs) {
      try {
        const j = JSON.parse(readFileSync(join(qdir, sub, f), "utf8")) as { createdAt?: string; runner?: string; switch?: string };
        if (j.runner === "tsc-remote" || !j.switch) continue;
        const t = Date.parse(j.createdAt ?? ""); if (t >= now - 24 * 3_600_000 && t <= now) queuedTonight++;
      } catch { /* 読めない */ }
    }
  }
  return { verdicts, counts, proposal, day, head: { remaining: verdicts.length, yesterday, onLastNight: onLastNight ?? 0, queuedTonight } };
}

export function offBacklogLines(r: OffBacklog, top = 10): string[] {
  const c = r.counts;
  const out = [
    `### 芯: 作り終えて off のまま（台帳 built_off ${r.verdicts.length}・${(["record_only", "shadow", "needs_exam", "stop"] as OffKind[]).map((k) => `${OFF_KIND_JA[k]} ${c[k]}`).join("・")}・${OFF_KIND_JA.already_on} ${c.already_on}・${OFF_KIND_JA.no_switch} ${c.no_switch}）`,
  ];
  for (const k of ["record_only", "shadow", "needs_exam", "stop", "already_on"] as OffKind[]) {
    const vs = r.verdicts.filter((v) => v.kind === k).slice(0, top);
    if (!vs.length) continue;
    out.push(`- ${OFF_KIND_JA[k]}（上位 ${vs.length}）: ${vs.map((v) => `#${v.row.id} ${v.row.switch_name}${v.room ? `（余地 ${v.room}）` : ""}`).join("・")}`);
  }
  const p = r.proposal;
  out.push(`- 今夜の口の案: yuma/shadow ${p.shadow.length}件・試験 ${p.exams.length}組（見込み $${p.usd} / 上限 $${p.capUsd}）・見送り ${p.skipped.length}（余地0・当て先なし・上限の外）`);
  return out;
}

async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const r = await runOffBacklog(sb, { capUsd: Number(arg("cap-usd", "8")), maxExams: Number(arg("max-exams", "6")) });
  console.log(offHeadline(r.head));
  console.log(offBacklogLines(r, Number(arg("top", "10"))).join("\n"));
  if (arg("json")) writeFileSync(arg("json"), JSON.stringify({ counts: r.counts, head: r.head, proposal: r.proposal, verdicts: r.verdicts.map((v) => ({ id: v.row.id, switch: v.row.switch_name, kind: v.kind, why: v.why, mark: v.mark, eff: v.eff, room: v.room, weight: v.weight, worth: v.worth, title: v.row.title.slice(0, 80) })) }, null, 1));
  if (arg("md")) writeFileSync(arg("md"), [`# 作り終えて off のまま（${r.day}）`, offHeadline(r.head), "", ...offBacklogLines(r, 1000), "", "## 全行", ...r.verdicts.map((v) => `- ${OFF_KIND_JA[v.kind]}｜#${v.row.id} ${v.row.switch_name ?? "（名前なし）"}｜${v.why}${v.mark ? `｜印 ${v.mark}` : ""}${v.eff.length ? `｜問題 ${v.eff.join(",")}・余地 ${v.room}・値打ち ${v.worth}` : ""}`)].join("\n"));
  if (flag("write")) {
    const qdir = join(examCacheRoot(), "exam-queue");
    const f = join(qdir, `night-plan-proposal-${r.day}.json`);
    writeFileSync(f, JSON.stringify({ ...proposalToNightPlan(r.proposal, r.day), shadow: r.proposal.shadow, skipped: r.proposal.skipped }, null, 1));
    const { error } = await sb.from("quality_daily").upsert({ day: r.day, metric: "core:off_backlog", scope: "all", value: r.head.remaining, n: r.verdicts.length, source: "scripts/off-backlog.ts", detail: r.counts }, { onConflict: "day,metric,scope" });
    console.log(`書いた: ${f}${error ? `・quality_daily は書けず: ${error.message}` : "・quality_daily core:off_backlog"}`);
  }
}
if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/off-backlog.ts")) main().catch((e) => { console.error(e); process.exit(1); });
