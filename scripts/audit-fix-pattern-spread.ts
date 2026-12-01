// scripts/audit-fix-pattern-spread.ts — 効いた直しの型を、まだ使っていない地図の葉へ広げる案（作業員D・2026-12-01・統括役の頼み・読むだけ・LLM なし・晩の仕事）
//   数え方は scripts/lib/fix-pattern-spread.ts（純関数・KB 0f38f47f の実装）。
//   読む物: <exam-cache>/domain-close.json（閉じた直し）・台帳 work_items（閉じた直しの題とスイッチ名だけ・id で絞った1回・--no-db で読まない）・
//           試験の写し scripts/brain-exam/problems.json と結果（駅ごとの竹内さんの一手）・スイッチの名簿（使用済みの「駅×軸」）
//   書く物: <exam-cache>/fix-pattern-spread.json（gaps は gap-intake・morning は朝の1枚が読む）。DB には書かない。
//   実行: npx tsx --env-file=.env.local scripts/audit-fix-pattern-spread.ts [--days=30] [--min=8] [--no-db] [--write]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { latestRoutes } from "./audit-exam-route-misread";
import { gapTurnOfProblem } from "./gap-subdivide-stations";
import type { GapTurn } from "./lib/gap-subdivide";
import { patternOfClosed, SEED_PATTERNS, usedStationAxes, spreadCandidates, spreadGaps, spreadMorningLine, type FixPattern } from "./lib/fix-pattern-spread";
import { OWN_ROWS } from "../app/lib/conductor-ownership";
import { CONDUCTOR_DUTY } from "./lib/conductor-duty";
import { STAGED_SWITCHES } from "../app/lib/switch-stage";
import { SWITCH_TARGET_MARK } from "./lib/exam-snapshot-need";
import { AXIS_JA } from "./lib/gap-subdivide";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const rd = <T>(f: string): T | null => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return null; } };

(async () => {
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  const C = examCacheRoot();
  // ① 閉じた直しの型
  const dc = rd<{ rows?: Array<{ itemId: number; metric: string; before: number[]; after: number[]; verdict: string }> }>(join(C, "domain-close.json"));
  const closed = (dc?.rows ?? []).filter((r) => r.verdict === "closed");
  const meta = new Map<number, { switch_name: string | null; title: string }>();
  if (closed.length && !flag("no-db")) {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
    const { data } = await sb.from("work_items").select("id, switch_name, title").in("id", closed.map((r) => r.itemId));
    for (const r of (data ?? []) as Array<{ id: number; switch_name: string | null; title: string }>) meta.set(r.id, { switch_name: r.switch_name, title: r.title ?? "" });
  }
  const patterns: FixPattern[] = [
    ...closed.map((r) => patternOfClosed({ ...r, switchName: meta.get(r.itemId)?.switch_name ?? null, title: meta.get(r.itemId)?.title ?? "" }, OWN_ROWS, CONDUCTOR_DUTY)),
    ...SEED_PATTERNS,
  ];
  // ② 地図の葉（試験の写しの駅ごとの竹内さんの一手）
  const cwd = arg("cwd", process.cwd()), days = Number(arg("days", "30")) || 30;
  const raw = rd<unknown>(join(cwd, "scripts", "brain-exam", "problems.json"));
  const probs = (Array.isArray(raw) ? raw : (raw as { problems?: unknown[] } | null)?.problems ?? Object.values((raw ?? {}) as object)) as Array<Parameters<typeof gapTurnOfProblem>[0]>;
  const routes = latestRoutes(join(cwd, "scripts", "brain-exam", "results"), Date.now() - days * 864e5);
  const byStation = new Map<string, GapTurn[]>();
  for (const p of probs) {
    const r = routes.get(p.id); if (!r) continue; const t0 = gapTurnOfProblem(p); if (!t0) continue;
    const st = r.branch ? `分:${r.branch}` : r.node ?? "不明";
    byStation.set(st, [...(byStation.get(st) ?? []), { ...t0, axes: { ...t0.axes, station: st } }]);
  }
  const used = usedStationAxes([...STAGED_SWITCHES.map((s) => s.name), ...Object.keys(SWITCH_TARGET_MARK)]);
  // ③ 効きの見込みつきの案
  const cs = spreadCandidates(patterns, byStation, used, { minN: Number(arg("min", "8")) || 8 });
  const morning = spreadMorningLine(patterns, cs);
  console.log(`型 ${patterns.length}（閉じた直し ${closed.length}・手の種 ${SEED_PATTERNS.length}）・地図の葉 ${byStation.size}（問題 ${[...byStation.values()].reduce((a, t) => a + t.length, 0)}）・使用済みの駅×軸 ${used.size}`);
  for (const p of patterns) console.log(`- 型 ${p.id}: 層 ${p.layer}・軸 ${p.axis ? AXIS_JA[p.axis] : "—"}・土台 ${p.foundation ?? "—"}・渡し方 ${p.delivery}${p.gain ? `・${p.gain.metric} ${p.gain.before ?? "—"}→${p.gain.after ?? "—"}` : ""}（${p.source}）`);
  console.log(`案 ${cs.length}:`);
  for (const c of cs.slice(0, 15)) console.log(`- ${c.station} に「${AXIS_JA[c.axis]}」（型 ${c.pattern}）: ${Math.round(c.base * 100)}%→${Math.round(c.split * 100)}%（+${Math.round(c.gain * 100)}pt・${c.n}問）${c.topGroups ? `・7割の組 ${c.topGroups}` : ""}`);
  console.log(morning);
  if (flag("write")) {
    const f = join(C, "fix-pattern-spread.json");
    writeFileSync(f, JSON.stringify({ at: new Date().toISOString(), day, patterns, candidates: cs, gaps: spreadGaps(cs, day), morning }, null, 1));
    console.log(`書いた: ${f}`);
  }
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
