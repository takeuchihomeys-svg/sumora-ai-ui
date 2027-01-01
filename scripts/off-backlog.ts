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
import { classifyOff, hasName, recordOnlyFor, shadowStageLine, nightProposal, offHeadline, proposalToNightPlan, worthOrderOff, rollingStageOf, OFF_KIND_JA, type OffKind, type OffRow, type OffVerdict, type NightProposal } from "./lib/off-backlog";
import { loadOffPass } from "./lib/exam-worth";
import { BASELINE_DIR } from "./lib/brain-exam-baseline";
import { examCacheRoot } from "./lib/llm-cassette";
import { targetMarkOf, SWITCH_TARGET_MARK, writerMarkTable } from "./lib/exam-snapshot-need";
import { STAGED_SWITCHES } from "../app/lib/switch-stage";
import { OWN_ROWS } from "../app/lib/conductor-ownership";
import { CONDUCTOR_DUTY } from "./lib/conductor-duty";
import { leafMissOf, leafOfTurn } from "./lib/off-backlog";
import { effectTargetsOf, effectSourceCounts, ledgerProblemIdsOf, touchedTargetsOf, EFFECT_TARGET_SOURCE_JA, EFFECT_TARGET_SOURCES, type EffectTargets } from "./lib/effect-targets";
import { aggregateSwitchEffect } from "./lib/switch-effect";
import { readNightEffects } from "./lib/switch-effect-files";
import { dutyTableOf, type DutyTable } from "./lib/duty-table-of";
import { MARK_EXEMPT } from "./audit-switch-marks";
import { FOUNDATION_N } from "./lib/foundation-table";
import { LINKAGE_MAP } from "../app/lib/linkage-map";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);

function codeFiles(dirs: readonly string[] = ["app", "scripts/lib"]): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      if (f === "node_modules" || f.startsWith(".") || f === "__tests__") continue;
      const p = join(d, f); const st = statSync(p);
      if (st.isDirectory()) walk(p); else if (/\.(ts|tsx|js)$/.test(f)) out.push(readFileSync(p, "utf8"));
    }
  };
  for (const d of dirs) { try { walk(d); } catch { /* 無い */ } }
  return out;
}
/** 既定 on の形（scripts/lib/decisions-reflected.ts の defaultOnInCode と同じ2つ） */
function defaultOn(name: string, code: string): boolean {
  return new RegExp(`${name}\\s*\\?\\?\\s*""\\)[^\\n]{0,60}!==\\s*"off"`).test(code)
    || new RegExp(`${name}\\s*\\?\\?\\s*""\\)[\\s\\S]{0,300}?===\\s*"off"\\s*\\?\\s*"off"\\s*:\\s*"on"`).test(code);
}
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);

export type OffBacklog = {
  verdicts: OffVerdict[]; counts: Record<OffKind, number>; proposal: NightProposal; day: string; leafSrc: { routeProgress: string | null; missLeaves: number };
  /** スイッチ → 効く問題の当て先と出どころ（scripts/lib/effect-targets.ts・#2253 の2歩目） */
  effSrc: Map<string, EffectTargets>;
  /** スイッチ → 受け持ち表の載り方と載っていない訳（scripts/lib/duty-table-of.ts・#2253 の3歩目） */
  duty: Map<string, DutyTable>;
  head: { remaining: number; yesterday: number | null; onLastNight: number; queuedTonight: number };
};

export async function runOffBacklog(sb: SupabaseClient, o: { now?: number; capUsd?: number; maxExams?: number } = {}): Promise<OffBacklog> {
  const now = o.now ?? Date.now();
  const { data: rows, error } = await sb.from("work_items").select("id,title,switch_name,stage,exam_result,blocker,next_step,priority").eq("stage", "built_off").order("id").range(0, 999);
  if (error) throw new Error(`work_items: ${error.message}`);
  const { data: ov } = await sb.from("rollout_overrides").select("switch_name,stage");
  const ovMap = new Map(((ov ?? []) as Array<{ switch_name: string; stage: string }>).map((r) => [r.switch_name, String(r.stage ?? "")]));
  const staged = new Map(STAGED_SWITCHES.map((s) => [s.name, s.defaultStage.kind]));
  const appFiles = codeFiles(["app"]); const files = [...appFiles, ...codeFiles(["scripts/lib"])]; const code = files.join("\n");
  const isOn = (sw: string) => {
    const st = ovMap.get(sw);
    if (st != null) return /^(?:all|on)$/i.test(st);
    if (staged.has(sw)) return (staged.get(sw) !== "off" && staged.get(sw) !== "pct") || defaultOn(sw, code);
    return defaultOn(sw, code);
  };
  // 2026-12-24 W1（統括役の頼み）: 段の表の pct:N（本番で段上げの途中）は off 残りに数えない＝別の分け rolling（名簿の既定が pct の時も）
  const rollingOf = (sw: string) => { const st = ovMap.get(sw); if (st != null) return rollingStageOf(st); return staged.get(sw) === "pct" ? "pct（名簿の既定）" : null; };
  const lines = files.flatMap((f) => f.split(/\r?\n/));
  // 2026-12-24 W1（統括役 12/24）: 名前と「記録だけ」が同じ行にあるだけで数えない＝その「記録だけ」がこのスイッチの効き目の事か（印の注・別のスイッチの事は除く・lib/off-backlog.recordOnlyFor）
  const recordOnlyInCode = (sw: string) => lines.some((l) => l.includes(sw) && recordOnlyFor(l, sw));
  const shadowStageInCode = (sw: string) => lines.some((l) => l.includes(sw) && hasName(l, sw) && shadowStageLine(l));
  const root = examCacheRoot();
  const qdir = join(root, "exam-queue");
  // 2027-01-02 作業員W2（#2253 の2歩目）: 場面の地図は手元の写し（scripts/brain-exam/scene-map.json）と試験の置き場の2つ＝exam-conductor と同じく合わせて置き場が勝つ
  const readMap = (p: string) => { try { return JSON.parse(readFileSync(p, "utf8")) as Record<string, { only?: string[] }>; } catch { return {}; } };
  const sceneMap: Record<string, { only?: string[] }> = { ...readMap(join("scripts", "brain-exam", "scene-map.json")), ...readMap(join(qdir, "scene-map.json")) };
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
  const spec = (() => { try { return JSON.parse(readFileSync("scripts/brain-exam/spec.json", "utf8")) as Array<{ id: string; type?: string; source?: string; conv?: string; at?: string }>; } catch { return []; } })();
  // 2027-01-02 作業員W2（#2253 の2歩目・on にする前の関所①の一番大きい束「効く問題の当て先が無い」88本）: 当て先は手の2つ（場面の地図・前の --only）だけだった。
  //   手の当て先が無い行は、台帳の行に書いた本物の番の問題の番号（試験の表 spec にある物）→ 全部 on の晩の組で印が立った問題 の順で埋める（scripts/lib/effect-targets.ts）。
  //   手の当て先がある行は今まで通り（並び・数・費用を変えない）。夜の試験は積まない（夜の案は統括役が移す）
  const knownIds = new Set(spec.map((p) => p.id));
  const ledgerText = new Map<string, string[]>();
  for (const r of (rows ?? []) as Array<{ switch_name: string | null; title: string | null; next_step: string | null; blocker: string | null }>) {
    const sw = (r.switch_name ?? "").trim(); if (!sw) continue;
    const ids = ledgerProblemIdsOf(`${r.title ?? ""}\n${r.blocker ?? ""}\n${r.next_step ?? ""}`, knownIds);
    if (ids.length) ledgerText.set(sw, [...new Set([...(ledgerText.get(sw) ?? []), ...ids])]);
  }
  const nightTouch = (() => { try { return new Map(aggregateSwitchEffect(readNightEffects(root, now)).rows.map((x) => [x.sw, touchedTargetsOf(x)] as const).filter(([, ids]) => ids.length)); } catch { return new Map<string, string[]>(); } })();
  const effSrc = new Map<string, EffectTargets>();
  const effOf = (sw: string) => { let e = effSrc.get(sw); if (!e) { e = effectTargetsOf(sw, { sceneMap, pastOnly, ledgerText, nightTouch }); effSrc.set(sw, e); } return e.ids; };
  // 2026-12-07 竹内さんの決定（KB b250ded1「改善の循環はブレインと連携させる」P1）: 値打ちをブレインの本番の外れにそろえる
  //   葉＝効く問題の番を、晩の照らし（conductor-marks/route-progress-60d-<日>.json の最新）に結んだ葉。外れ＝L2 の subdivide-leaves.json（晩の費用0の仕事）の line_watch_miss
  const marksDir = join(root, "conductor-marks");
  const rpFile = (() => { try { return readdirSync(marksDir).filter((f) => /^route-progress-60d-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().pop() ?? null; } catch { return null; } })();
  const rp = (() => { try { return rpFile ? (JSON.parse(readFileSync(join(marksDir, rpFile), "utf8")) as Array<{ conv: string; at: string; node?: string | null; branch?: string | null; sub1?: string | null }>).filter((r) => r && r.conv && r.at) : []; } catch { return []; } })();
  const specById = new Map(spec.map((p) => [p.id, p]));
  const leafOfProblem = new Map<string, string | null>();
  const leavesOf = (sw: string) => {
    const out = new Set<string>();
    for (const id of effOf(sw)) {
      if (!leafOfProblem.has(id)) { const p = specById.get(id); leafOfProblem.set(id, p?.conv && p?.at ? leafOfTurn(p.conv, p.at, rp) : null); }
      const l = leafOfProblem.get(id); if (l) out.add(l);
    }
    return [...out];
  };
  const missRaw = (() => { try { return leafMissOf((JSON.parse(readFileSync(join(root, "subdivide-leaves.json"), "utf8")) as { gaps?: Array<{ source?: string; what?: string; count?: number }> }).gaps ?? []); } catch { return new Map<string, number>(); } })();
  // gap の what は 60字で切れる → 切れた鍵は頭の一致で当てる
  const leafMiss = new Map<string, number>();
  for (const l of new Set([...rp].map((r) => [r.node, r.branch, r.sub1].filter(Boolean).join(" > ")))) {
    const n = missRaw.get(l) ?? [...missRaw].find(([k]) => k.length >= 40 && l.startsWith(k))?.[1];
    if (n) leafMiss.set(l, n);
  }
  // 2027-01-02 作業員W2（#2253 の3歩目）: 受け持ち表に載っているかは、段上げの本当の関所（switch-duty-gate.switchDutyOf・audit-night-results と同じ表）で読む＋受け持ち表の部品の名。
  //   前の読みは関所の外（MARK_EXEMPT）を読まず、関所では通る物を「行が無い」に数えていた。載っていない時は、どの表に何が無いかの訳を持つ（scripts/lib/duty-table-of.ts）
  const appCode = appFiles.join("\n");
  const dutyOpts = { targetMark: SWITCH_TARGET_MARK, writerMark: writerMarkTable(), ownRows: OWN_ROWS, duty: CONDUCTOR_DUTY, exempt: MARK_EXEMPT, foundations: FOUNDATION_N, links: LINKAGE_MAP, inApp: (sw: string) => hasName(appCode, sw) };
  const duty = new Map<string, DutyTable>();
  const inTable = (sw: string) => { let d = duty.get(sw); if (!d) { d = dutyTableOf(sw, dutyOpts); duty.set(sw, d); } return d.ok; };
  const off = loadOffPass(BASELINE_DIR, now);
  const verified = (() => { try { const j = JSON.parse(readFileSync("scripts/lib/off-backlog-verified.json", "utf8")) as Record<string, unknown>; delete j._note; return j as Record<string, { kind: "record_only" | "shadow"; why: string }>; } catch { return {}; } })();
  const verdicts = ((rows ?? []) as OffRow[]).map((r) => classifyOff(r, { isOn, rollingOf, recordOnlyInCode, shadowStageInCode, verified, markOf: targetMarkOf, effOf, off, spec, leavesOf, leafMiss, inTable })).sort(worthOrderOff);
  const counts = { stop: 0, record_only: 0, shadow: 0, needs_exam: 0, already_on: 0, no_switch: 0, rolling: 0, unmeasured: 0 } as Record<OffKind, number>;
  for (const v of verdicts) counts[v.kind]++;
  const day = jstDay(now);
  const proposal = nightProposal(verdicts, { capUsd: o.capUsd, maxExams: o.maxExams, day });

  // 先頭の1行の材料（軽い読みだけ）
  const { data: prev } = await sb.from("quality_daily").select("day,value").eq("metric", "core:off_backlog").lt("day", day).order("day", { ascending: false }).limit(1);
  const yesterday = (prev?.[0] as { value?: number } | undefined)?.value ?? null;
  const since = new Date(now - 24 * 3_600_000).toISOString();
  // 2026-12-07 統括役の決め⑥: 「昨夜 on にした数」は段の変化で数える（updated_at は他の欄の書き換えでも動く）。
  //   ① 台帳の段の記録 work_item_events（kind=stage・from≠to・to が on／done・スイッチのある行）② 段の表 rollout_overrides の all／on で updated_at が24時間の内。スイッチの名前で重ねない
  const onSw = new Set<string>();
  const { data: ev } = await sb.from("work_item_events").select("item_id,from_stage,to_stage").eq("kind", "stage").in("to_stage", ["on", "done"]).gte("at", since).limit(2000);
  const evIds = [...new Set(((ev ?? []) as Array<{ item_id: number; from_stage: string | null; to_stage: string }>).filter((e) => e.from_stage !== e.to_stage && e.from_stage !== "on" && e.from_stage !== "done").map((e) => e.item_id))];
  if (evIds.length) {
    const { data: wi } = await sb.from("work_items").select("id,switch_name").in("id", evIds).not("switch_name", "is", null);
    for (const w of (wi ?? []) as Array<{ switch_name: string }>) onSw.add(w.switch_name.trim());
  }
  const { data: ovNew } = await sb.from("rollout_overrides").select("switch_name,stage").in("stage", ["all", "on"]).gte("updated_at", since);
  for (const o of (ovNew ?? []) as Array<{ switch_name: string }>) onSw.add(o.switch_name.trim());
  const onLastNight = onSw.size;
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
  return { verdicts, counts, proposal, day, effSrc, duty, leafSrc: { routeProgress: rpFile, missLeaves: missRaw.size }, head: { remaining: verdicts.length - counts.rolling, yesterday, onLastNight: onLastNight ?? 0, queuedTonight } };
}

export function offBacklogLines(r: OffBacklog, top = 10): string[] {
  const c = r.counts;
  const out = [
    `### 芯: 作り終えて off のまま（台帳 built_off ${r.verdicts.length}・${(["record_only", "shadow", "needs_exam", "stop"] as OffKind[]).map((k) => `${OFF_KIND_JA[k]} ${c[k]}`).join("・")}・${OFF_KIND_JA.already_on} ${c.already_on}・${OFF_KIND_JA.no_switch} ${c.no_switch}・${OFF_KIND_JA.rolling} ${c.rolling}）`,
  ];
  for (const k of ["record_only", "shadow", "needs_exam", "stop", "already_on", "rolling"] as OffKind[]) {
    const vs = r.verdicts.filter((v) => v.kind === k).slice(0, top);
    if (!vs.length) continue;
    out.push(`- ${OFF_KIND_JA[k]}（上位 ${vs.length}）: ${vs.map((v) => `#${v.row.id} ${v.row.switch_name}${v.prodMiss || v.room ? `（${v.prodMiss ? `本番の外れ ${v.prodMiss}・` : ""}余地 ${v.room}）` : ""}${v.inTable ? "" : "［表に無い］"}`).join("・")}`);
  }
  const es = effectSourceCounts(r.verdicts.map((v) => r.effSrc.get((v.row.switch_name ?? "").trim())).filter((x): x is EffectTargets => !!x));
  out.push(`- 効く問題の当て先の出どころ（行ごとの一番目・#2253）: ${EFFECT_TARGET_SOURCES.map((k) => `${EFFECT_TARGET_SOURCE_JA[k]} ${es[k]}`).join("・")}・無い ${es.none}（無い＝本物の番が試験に無い・問題を足すのが先）`);
  const p = r.proposal;
  out.push(`- 値打ちの元: 本番の外れのある葉 ${r.leafSrc.missLeaves}（subdivide-leaves.json${r.leafSrc.missLeaves ? "" : " が無い→試験の余地だけで並べた"}）・照らし ${r.leafSrc.routeProgress ?? "無し"}`);
  if (p.tableFirst.length) out.push(`- 受け持ち表に行が無い（yuma／shadow に上げない・先に表へ＝L2）${p.tableFirst.length}件: ${p.tableFirst.slice(0, 12).map((t) => `#${t.id} ${t.switch}`).join("・")}`);
  out.push(`- 今夜の口の案: yuma/shadow ${p.shadow.length}件・試験 ${p.exams.length}組（見込み $${p.usd} / 上限 $${p.capUsd}）・見送り ${p.skipped.length}（余地0・当て先なし・上限の外）`);
  return out;
}

async function main() {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const r = await runOffBacklog(sb, { capUsd: Number(arg("cap-usd", "8")), maxExams: Number(arg("max-exams", "6")) });
  console.log(offHeadline(r.head));
  console.log(offBacklogLines(r, Number(arg("top", "10"))).join("\n"));
  if (arg("json")) writeFileSync(arg("json"), JSON.stringify({ counts: r.counts, head: r.head, leafSrc: r.leafSrc, proposal: r.proposal, verdicts: r.verdicts.map((v) => ({ id: v.row.id, switch: v.row.switch_name, kind: v.kind, why: v.why, mark: v.mark, eff: v.eff, effFrom: r.effSrc.get((v.row.switch_name ?? "").trim())?.from ?? null, leaves: v.leaves, prodMiss: v.prodMiss, inTable: v.inTable, room: v.room, weight: v.weight, worth: v.worth, title: v.row.title.slice(0, 80) })) }, null, 1));
  if (arg("md")) writeFileSync(arg("md"), [`# 作り終えて off のまま（${r.day}）`, offHeadline(r.head), "", ...offBacklogLines(r, 1000), "", "## 全行", ...r.verdicts.map((v) => `- ${OFF_KIND_JA[v.kind]}｜#${v.row.id} ${v.row.switch_name ?? "（名前なし）"}｜${v.why}${v.mark ? `｜印 ${v.mark}` : ""}${v.eff.length ? `｜問題 ${v.eff.join(",")}・余地 ${v.room}・値打ち ${v.worth}` : ""}`)].join("\n"));
  if (flag("write")) {
    const qdir = join(examCacheRoot(), "exam-queue");
    const f = join(qdir, `night-plan-proposal-${r.day}.json`);
    writeFileSync(f, JSON.stringify({ ...proposalToNightPlan(r.proposal, r.day), shadow: r.proposal.shadow, tableFirst: r.proposal.tableFirst, skipped: r.proposal.skipped }, null, 1));
    const { error } = await sb.from("quality_daily").upsert({ day: r.day, metric: "core:off_backlog", scope: "all", value: r.head.remaining, n: r.verdicts.length, source: "scripts/off-backlog.ts", detail: r.counts }, { onConflict: "day,metric,scope" });
    console.log(`書いた: ${f}${error ? `・quality_daily は書けず: ${error.message}` : "・quality_daily core:off_backlog"}`);
  }
}
if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/off-backlog.ts")) main().catch((e) => { console.error(e); process.exit(1); });
