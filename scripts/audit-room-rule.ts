// scripts/audit-room-rule.ts — #684 の余地の関所を、前の晩までの組になぞる（読むだけ・LLM なし・2026-11-25 作業員L）
//   係の済んだ依頼（exam-queue/done の env の on・積んだ時刻）ごとに、その時刻の前14日の本番の照らしで余地を出し（scripts/lib/exam-room.ts）、
//   係の結果（exam-queue/results/<label>.json の better・worseSure・usd）と並べる。
//   on にしてよい線: 「余地0（積まない）なのに良くなった組」が0件。あわせて「余地0なのに確かな悪化を見つけた組」（止めると見落とす悪化）も数える。
// 実行: npx tsx --env-file=.env.local scripts/audit-room-rule.ts [--days=7] [--queue=<exam-queue>]
import { createClient } from "@supabase/supabase-js";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { roomOfWindows, effScenesOf, roomEffSceneOn, ROOM_WINDOW_DAYS } from "./lib/exam-room";
import { writeFileSync } from "node:fs";
import { readRoomTurns } from "./lib/exam-room-db";
// 2026-11-30 作業員L（#684）: 関所（exam-conductor --add）と同じ表で読む。旧は表を渡さず SWITCH_REACH だけで読み、学んだ届き・試験の辞書の行が入らず 79本全部「決めない」だった
import { rowOfWith, tableOf } from "./lib/exam-reach-rows";
import { examCacheRoot } from "./lib/llm-cassette";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const Q = arg("queue", "C:/Users/竹内 悠馬/sumora-ai-ui/.claude/exam-cache/exam-queue");
const days = Number(arg("days", "7")) || 7;

(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const since = Date.now() - days * 86_400_000;
  const jobs: Array<{ label: string; at: number; on: string[] }> = [];
  for (const f of readdirSync(join(Q, "done"))) {
    if (!f.endsWith(".json")) continue;
    try {
      const j = JSON.parse(readFileSync(join(Q, "done", f), "utf8")) as { label?: string; runner?: string; createdAt?: string; env?: Record<string, string> };
      const at = Date.parse(j.createdAt ?? "");
      if (!j.label || at < since || (j.runner && j.runner !== "brain-exam")) continue;
      const on = Object.entries(j.env ?? {}).filter(([k, v]) => !k.startsWith("EXAM_") && String(v).toLowerCase() === "on").map(([k]) => k);
      if (on.length) jobs.push({ label: j.label, at, on });
    } catch { /* */ }
  }
  const turns = await readRoomTurns(sb as never, new Date(since - ROOM_WINDOW_DAYS * 86_400_000).toISOString());
  const rowOf = rowOfWith({ cacheRoot: examCacheRoot() });
  // --eff-scene: 表に無いスイッチは試験の土台の効く問題の場面で効く番を見る（関所の EXAM_ROOM_EFF_SCENE=on と同じ）
  const effScenes = (argv.includes("--eff-scene") || (roomEffSceneOn() && !argv.includes("--no-eff-scene"))) ? (() => { try { return effScenesOf((JSON.parse(readFileSync(join(examCacheRoot(), "exam-foundation.json"), "utf8")) as { rows?: Array<{ sw: string; effN?: number; scene?: string | null }> }).rows ?? []); } catch { return {}; } })() : undefined;
  const whyUnknown: Record<string, number> = {}, unknownSw: Record<string, number> = {};
  const out = { jobs: jobs.length, byDecision: {} as Record<string, number>, withResult: 0, blockedUsd: 0, blockedBetter: [] as string[], blockedSure: [] as string[], deferBetter: [] as string[], okBetter: 0, okJobs: 0, rows: [] as string[] };
  for (const j of jobs) {
    const rr = roomOfWindows({ onSwitches: j.on, table: tableOf(j.on, rowOf), effScenes, turns }, j.at);
    out.byDecision[rr.decision] = (out.byDecision[rr.decision] ?? 0) + 1;
    if (rr.decision === "unknown") { const k = rr.why.replace(/（[^）]*）/g, "").slice(0, 40); whyUnknown[k] = (whyUnknown[k] ?? 0) + 1; for (const m of rr.why.matchAll(/（([A-Z0-9_,]+)）/g)) for (const sw of m[1].split(",")) unknownSw[sw] = (unknownSw[sw] ?? 0) + 1; }
    const rf = join(Q, "results", `${j.label}.json`);
    if (!existsSync(rf)) continue;
    let r: { better?: number; worseSure?: unknown[]; usd?: string | number } = {};
    try { r = JSON.parse(readFileSync(rf, "utf8")); } catch { continue; }
    out.withResult++;
    const better = (r.better ?? 0) > 0, sure = (r.worseSure ?? []).length > 0, usd = Number(String(r.usd ?? 0).replace(/[^0-9.]/g, "")) || 0;
    if (rr.decision === "block") { out.blockedUsd += usd; if (better) out.blockedBetter.push(j.label); if (sure) out.blockedSure.push(j.label); }
    if (rr.decision === "defer" && better) out.deferBetter.push(j.label);
    if (rr.decision === "ok") { out.okJobs++; if (better) out.okBetter++; }
    if (rr.decision !== "unknown") out.rows.push(`${j.label}: ${rr.decision}（${rr.why}）・良くなった ${r.better ?? 0}・確かな悪化 ${(r.worseSure ?? []).length}・$${usd.toFixed(3)}`);
  }
  const final = { at: new Date().toISOString(), days, effScene: !!effScenes, ...out, blockedUsd: +out.blockedUsd.toFixed(3), turns: turns.length, whyUnknown, unknownSwitches: Object.entries(unknownSw).sort((a, b) => b[1] - a[1]).slice(0, 20) };
  // --write-json: 晩の仕事（exam-night-jobs）が書く・朝の1枚が読む置き場（<exam-cache>/room-rule.json）
  const jsonOut = arg("json") || (argv.includes("--write-json") ? join(examCacheRoot(), "room-rule.json") : "");
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify(final, null, 1));
  console.log(JSON.stringify({ ...out, blockedUsd: +out.blockedUsd.toFixed(3), turns: turns.length, whyUnknown, unknownSwitches: Object.entries(unknownSw).sort((a, b) => b[1] - a[1]).slice(0, 20) }, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
