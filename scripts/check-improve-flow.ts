// scripts/check-improve-flow.ts — 改善を回す流れの詰まりの点検（事実を集めて scripts/lib/improve-flow-bottlenecks.ts で判定・LLM なし・軽い読みだけ＝昼も可）
//
// 2026-12-23 統括役（竹内さんの決め KB 9e0ef8e5）: 毎朝の自己改善（scripts/self-improve.ts の「芯: 改善の流れの詰まり」）と 3時間ごとの見回りから呼ぶ。
//   読む物: quality_daily（watch:rollout・core:off_backlog）・rollout_overrides・exam_runs（名前と時刻だけ）・line_watch_turns（YUMA の会話の数だけ）・
//           手元の試験の列（results/*.json の名前・係の鍵・conductor.log の末尾）・名簿 app/lib/switch-stage.ts の文字・朝の報告の置き場の名前と時刻・
//           owner_questions（未回答の時刻と dedupe_key）・work_log の waiting_owner の数・owner_pointers と設計知見の決定の数（頭の数だけ）・晩の口の控え・
//           晩の費用0の仕事の出力（night-out の最後の晩・終わりの番号と誤りの型）・.env.local の鍵の行の有無（値は読み出さない）。本文は読まない。
//           search_audit_causes（原因の鍵・状態・時刻だけ・260行ほど）・本番の GET /api/station-map（配っている行の source だけ数える・W2 12/23・KB 1c8fe0f8）
// 実行: npx tsx --env-file=.env.local scripts/check-improve-flow.ts [--json]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readdirSync, statSync, readFileSync, openSync, readSync, closeSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { YUMA_CONVERSATION_ID } from "../app/lib/test-conversations";
import { judgeFlow, flowMorningLines, recordOnlyOffFromSource, unreadSkippedTalking, nightOutTally, stationLearnFromCauses, type FlowFacts, type FlowResult, type FlowRunner } from "./lib/improve-flow-bottlenecks";
import { stationMapServable } from "../app/lib/station-miss-learn";

const H = 3_600_000, D = 24 * H;
const RUNNER_LOCKS = ["run.lock", "run-remote-1.lock", "run-remote-2.lock"] as const;
/** 毎朝の自己改善の報告の置き場（scripts/self-improve.ts の MEMORY_DIR と同じ） */
export const SELF_IMPROVE_DAILY_DIR = "C:/Users/竹内 悠馬/sumora-ai-ui/memory/self_improve_daily";

/** 朝の報告（YYYY-MM-DD.md）を書いた日（JST・書いた時刻で数える＝名前の日は前の日の分のため）。置き場が無ければ null */
export function morningRunDays(dir = SELF_IMPROVE_DAILY_DIR): string[] | null {
  if (!existsSync(dir)) return null;
  try {
    const days = readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).map((f) => new Date(statSync(join(dir, f)).mtimeMs + 9 * H).toISOString().slice(0, 10));
    return [...new Set(days)].sort().reverse();
  } catch { return null; }
}

/** 名簿のファイル（app/lib/switch-stage.ts）を読む。台本は倉庫の根で動かす前提（無ければ null＝？） */
function switchStageSource(): string | null {
  const p = join(process.cwd(), "app", "lib", "switch-stage.ts");
  try { return existsSync(p) ? readFileSync(p, "utf8") : null; } catch { return null; }
}

/** 係が晩の初めに流す費用0の仕事の、最後の晩の出力を数える（night-out/<晩>/<台本>.txt・先頭の終わりの番号と誤りの型だけ見る）。置き場が無ければ null */
export function nightJobFacts(root = join(examCacheRoot(), "night-out")): FlowFacts["nightJobs"] {
  if (!existsSync(root)) return null;
  try {
    const night = readdirSync(root).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().pop() ?? null;
    if (!night) return { night: null, ...nightOutTally([]) };
    const dir = join(root, night);
    const files = readdirSync(dir).filter((f) => f.endsWith(".txt")).map((f) => ({ name: f.slice(0, -".txt".length), body: readFileSync(join(dir, f), "utf8") }));
    return { night, ...nightOutTally(files) };
  } catch { return null; }
}

/** 係と台本が読む .env.local に DB の鍵の行があるか（行の頭に「SUPABASE_SERVICE_ROLE_KEY=」と値があるかだけ見る・値は読み出さない・出さない）。
 *  置き場: exam-cache（<倉庫>/.claude/exam-cache）から倉庫の根を出す */
export function envKeyFacts(cacheRoot = examCacheRoot()): FlowFacts["envKeys"] {
  const repo = join(cacheRoot, "..", "..");
  const spots = [
    { where: "exam-night（係・晩の台本）", path: join(repo, ".claude", "worktrees", "exam-night", ".env.local") },
    { where: "元の場所（手で回す台本）", path: join(repo, ".env.local") },
  ];
  try {
    return spots.map(({ where, path }) => {
      if (!existsSync(path)) return { where, exists: false, hasKey: false };
      return { where, exists: true, hasKey: /^SUPABASE_SERVICE_ROLE_KEY=\S/m.test(readFileSync(path, "utf8")) };
    });
  } catch { return null; }
}

/** ファイルの末尾 bytes だけ読む（conductor.log は数十MB になるので全部は読まない） */
function tailText(path: string, bytes = 2_000_000): string {
  try {
    const size = statSync(path).size;
    const start = Math.max(0, size - bytes);
    const fd = openSync(path, "r");
    try { const buf = Buffer.alloc(size - start); readSync(fd, buf, 0, buf.length, start); return buf.toString("utf8"); } finally { closeSync(fd); }
  } catch { return ""; }
}

/** 手元の試験の列の事実（係の鍵・48時間の結果の名前・24時間の「DBには残せません」の行） */
export function localExamFacts(nowMs: number, root = join(examCacheRoot(), "exam-queue")): { runners: FlowRunner[]; fileLabels: string[]; noKeyLines: number } {
  const started: number[] = [];
  if (!existsSync(root)) return { runners: [], fileLabels: [], noKeyLines: 0 };
  const runners: FlowRunner[] = RUNNER_LOCKS.map((name) => {
    const p = join(root, name);
    if (!existsSync(p)) return { name, exists: false, beatAgeMin: null };
    try {
      const j = JSON.parse(readFileSync(p, "utf8")) as { beatAt?: string; at?: string; startedAt?: string };
      const beat = Date.parse(j.beatAt ?? j.at ?? "");
      const st = Date.parse(j.startedAt ?? "");
      if (Number.isFinite(st)) started.push(st);
      return { name, exists: true, beatAgeMin: Number.isFinite(beat) ? Math.round((nowMs - beat) / 60_000) : null };
    } catch { return { name, exists: true, beatAgeMin: null }; }
  });
  const resDir = join(root, "results");
  const fileLabels = existsSync(resDir)
    // .underlay は夜の土台の固まりの印（exam_runs には入れない・W2 12/23）
    ? readdirSync(resDir).filter((f) => f.endsWith(".json") && !f.includes(".underlay")).filter((f) => { try { return nowMs - statSync(join(resDir, f)).mtimeMs <= 48 * H; } catch { return false; } }).map((f) => f.slice(0, -".json".length))
    : [];
  // 「DBには残せません」は、今の係の中で一番古い起動より後の行だけ数える（起動し直す前の古い係の行で、直した後も24時間赤が続かないように）
  const since = new Date(Math.max(nowMs - 24 * H, ...(started.length === RUNNER_LOCKS.length ? [Math.min(...started)] : []))).toISOString();
  const noKeyLines = tailText(join(root, "conductor.log")).split("\n").filter((l) => l.slice(0, 24) >= since && l.includes("no_service_key")).length;
  return { runners, fileLabels, noKeyLines };
}

/** ブレインが見送る状態（unfollowed／blocked）で、7日以内のお客様の発言をブレインが読んでいない会話（見送る会話は数十なので軽い読み2本）。
 *  話した後にブロックした正しい会話（ブレインはその発言を読んだ＝brain_full_analyzed_at が発言より後）は数えない（12/23 の a27f2d0a: 12:15 に話し 12:16 にブレイン・その後ブロック） */
export async function talkingWhileSkipped(sb: SupabaseClient, nowMs: number): Promise<Array<{ id8: string; status: string; lastAt: string }> | null> {
  const { data: convs, error } = await sb.from("conversations").select("id, line_status, brain_full_analyzed_at").in("line_status", ["unfollowed", "blocked"]).limit(1000);
  if (error) return null;
  const rows = ((convs ?? []) as Array<{ id: string; line_status: string; brain_full_analyzed_at: string | null }>).map((r) => ({ id: String(r.id), status: r.line_status, brainFullAt: r.brain_full_analyzed_at }));
  if (!rows.length) return [];
  const last = new Map<string, string>();
  const ids = rows.map((r) => r.id);
  for (let i = 0; i < ids.length; i += 100) {
    const { data: ms, error: me } = await sb.from("messages").select("conversation_id, created_at").in("conversation_id", ids.slice(i, i + 100)).eq("sender", "customer").gte("created_at", new Date(nowMs - 7 * D).toISOString()).limit(2000);
    if (me) return null;
    for (const m of (ms ?? []) as Array<{ conversation_id: string; created_at: string }>) if (!last.has(m.conversation_id) || m.created_at > last.get(m.conversation_id)!) last.set(m.conversation_id, m.created_at);
  }
  return unreadSkippedTalking(rows, last); // ブレインがその発言を読んでいない物だけ
}

/** 竹内さんへの確認事項の台帳（小さい表・数百行）・答え待ちの作業の数（頭の数だけ）・晩の口の控えのうち台帳に無い行（KB e7d32d21） */
export async function ownerQuestionFacts(sb: SupabaseClient, nowMs: number, pendingFile = join(examCacheRoot(), "owner-questions-pending.json")): Promise<FlowFacts["ownerQuestions"]> {
  const [openQ, lastQ, waitQ, keysQ] = await Promise.all([
    sb.from("owner_questions").select("id, created_at, updated_at").eq("status", "open").limit(2000),
    sb.from("owner_questions").select("created_at").order("created_at", { ascending: false }).limit(1),
    sb.from("work_log").select("id", { count: "exact", head: true }).eq("status", "waiting_owner").gte("created_at", new Date(nowMs - 3 * D).toISOString()),
    sb.from("owner_questions").select("dedupe_key").not("dedupe_key", "is", null).limit(5000),
  ]);
  if (openQ.error || lastQ.error || waitQ.error || keysQ.error) return null;
  const have = new Set(((keysQ.data ?? []) as Array<{ dedupe_key: string }>).map((r) => r.dedupe_key));
  let pending: { rows: number; at: string | null } | null = null;
  if (existsSync(pendingFile)) {
    try {
      const j = JSON.parse(readFileSync(pendingFile, "utf8")) as { at?: string; rows?: Array<{ dedupe_key?: string | null }> };
      // 晩の口は表と照らさずに控えを書く日もある＝台帳にもう入った行（dedupe_key が同じ）は数えない
      pending = { rows: (j.rows ?? []).filter((r) => !r.dedupe_key || !have.has(r.dedupe_key)).length, at: typeof j.at === "string" ? j.at : null };
    } catch { pending = { rows: 0, at: null }; }
  }
  return {
    open: ((openQ.data ?? []) as Array<{ id: string; created_at: string; updated_at: string | null }>).map((r) => ({ id8: String(r.id).slice(0, 8), touchedAt: r.updated_at ?? r.created_at })),
    lastCreatedAt: ((lastQ.data ?? []) as Array<{ created_at: string }>)[0]?.created_at ?? null,
    waitingOwner3d: waitQ.count ?? 0,
    pending,
  };
}

/** 竹内さんの指摘の帳面と、7日で設計知見に入れた竹内さんの決定（頭の数だけ・軽い読み・KB 6b99087e）。
 *  決定の数は題【決定】と札「竹内さんの決定」の大きい方（重なりがあるので足さない＝少なめに数える。0 か 0 でないかだけを使う） */
export async function ownerPointerFacts(sb: SupabaseClient, nowMs: number): Promise<FlowFacts["ownerPointers"]> {
  const cut3 = new Date(nowMs - 3 * D).toISOString(), cut7 = new Date(nowMs - 7 * D).toISOString();
  const [oldQ, oldestQ, newQ, kbTitleQ, kbTagQ] = await Promise.all([
    sb.from("owner_pointers").select("id", { count: "exact", head: true }).eq("state", "received").lt("said_at", cut3),
    sb.from("owner_pointers").select("said_at").eq("state", "received").not("said_at", "is", null).order("said_at", { ascending: true }).limit(1),
    sb.from("owner_pointers").select("id", { count: "exact", head: true }).gte("created_at", cut7),
    sb.from("system_design_thinking").select("id", { count: "exact", head: true }).eq("is_current", true).gte("created_at", cut7).like("title", "【決定】%"),
    sb.from("system_design_thinking").select("id", { count: "exact", head: true }).eq("is_current", true).gte("created_at", cut7).contains("tags", ["竹内さんの決定"]),
  ]);
  if (oldQ.error || oldestQ.error || newQ.error || kbTitleQ.error || kbTagQ.error) return null;
  return {
    receivedOld: oldQ.count ?? 0,
    oldestReceivedAt: ((oldestQ.data ?? []) as Array<{ said_at: string }>)[0]?.said_at ?? null,
    created7d: newQ.count ?? 0,
    kbDecisions7d: Math.max(kbTitleQ.count ?? 0, kbTagQ.count ?? 0),
  };
}

/** 本番の配る口（GET /api/station-map・拡張が起動の時に読む物）が今配っている駅でない行（unknown・town:・typo:・not_station）の数。読めなければ null（8秒で切る） */
export async function servedNonStationRows(base = process.env.AUDIT_BASE || "https://sumora-ai-ui.vercel.app", timeoutMs = 8000): Promise<number | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(`${base}/api/station-map`, { cache: "no-store", signal: ctrl.signal });
    if (!r.ok) return null;
    const j = (await r.json()) as { stations?: Array<{ source?: string | null }> };
    return Array.isArray(j.stations) ? j.stations.filter((row) => !stationMapServable(row)).length : null;
  } catch { return null; } finally { clearTimeout(timer); }
}

export async function collectFlowFacts(sb: SupabaseClient, nowMs = Date.now()): Promise<FlowFacts> {
  const local = localExamFacts(nowMs);
  const [watchQ, overQ, yumaQ, backlogQ, brainQ, dbLabelsQ, causesQ, servedBad] = await Promise.all([
    sb.from("quality_daily").select("day,value,n,detail").eq("metric", "watch:rollout").eq("scope", "all").order("day", { ascending: false }).limit(1),
    sb.from("rollout_overrides").select("switch_name,stage,updated_at"),
    sb.from("line_watch_turns").select("conversation_id", { count: "exact", head: true }).eq("conversation_id", YUMA_CONVERSATION_ID).gte("customer_turn_at", new Date(nowMs - 7 * D).toISOString()),
    sb.from("quality_daily").select("day,value").eq("metric", "core:off_backlog").eq("scope", "all").order("day", { ascending: false }).limit(14),
    // 実際に回った時刻（ran_at）で並べる（created_at は取り込みの時刻＝12/23 の入れ直しで全部新しくなる）
    sb.from("exam_runs").select("label,ran_at,created_at").not("label", "ilike", "%tsc%").not("ran_at", "is", null).order("ran_at", { ascending: false }).limit(1),
    local.fileLabels.length ? sb.from("exam_runs").select("label").in("label", local.fileLabels.slice(0, 300)) : Promise.resolve({ data: [] as Array<{ label: string }>, error: null }),
    sb.from("search_audit_causes").select("cause_key,status,last_seen,fixed_at").limit(5000),
    servedNonStationRows(),
  ]);
  const w = ((watchQ.data ?? []) as Array<{ day: string; value: number | null; n: number | null; detail: { mode?: string } | null }>)[0];
  const over = (overQ.data ?? []) as Array<{ switch_name: string; stage: string; updated_at: string | null }>;
  const age = (r: { updated_at: string | null }) => (r.updated_at ? nowMs - Date.parse(r.updated_at) : 0);
  const backlog = (backlogQ.data ?? []) as Array<{ day: string; value: number | null }>;
  const latest = backlog[0];
  const weekAgo = latest ? backlog.find((r) => Date.parse(`${latest.day}T00:00:00Z`) - Date.parse(`${r.day}T00:00:00Z`) >= 7 * D) : undefined;
  const brain = ((brainQ.data ?? []) as Array<{ label: string; ran_at: string | null; created_at: string }>)[0];
  const src = switchStageSource();
  // 表を読めなかった時（overQ.error）は、表に行がある物まで「off のまま」に見えるので？にする
  const recordOnlyOff = src && !overQ.error ? recordOnlyOffFromSource(src, new Set(over.map((r) => r.switch_name))) : null;
  const [talking, ownerQuestions, ownerPointers] = await Promise.all([
    talkingWhileSkipped(sb, nowMs).catch(() => null),
    ownerQuestionFacts(sb, nowMs).catch(() => null),
    ownerPointerFacts(sb, nowMs).catch(() => null),
  ]);
  return {
    nowMs,
    watch: { day: w?.day ?? null, mode: w?.detail?.mode ?? null, names: w?.n ?? null, judged: w?.value ?? null },
    tablePct: over.filter((r) => /^pct:\d+$/.test(String(r.stage).trim())).length,
    exam: { fileLabels: local.fileLabels, dbLabels: ((dbLabelsQ.data ?? []) as Array<{ label: string }>).map((r) => r.label), noKeyLines: local.noKeyLines },
    yuma: { names: over.filter((r) => String(r.stage).trim() === "yuma").map((r) => r.switch_name).sort(), turns7d: yumaQ.count ?? 0 },
    pctLong: {
      pct10: over.filter((r) => String(r.stage).trim() === "pct:10" && age(r) > 10 * D).map((r) => r.switch_name).sort(),
      pct50: over.filter((r) => String(r.stage).trim() === "pct:50" && age(r) > 7 * D).map((r) => r.switch_name).sort(),
    },
    runners: local.runners,
    offBacklog: { now: latest?.value ?? null, weekAgo: weekAgo?.value ?? null },
    lastBrainExamAt: brain ? brain.ran_at ?? brain.created_at : null,
    recordOnlyOff,
    morningRuns: morningRunDays(),
    talkingWhileSkipped: talking,
    ownerQuestions,
    ownerPointers,
    nightJobs: nightJobFacts(),
    envKeys: envKeyFacts(),
    stationLearn: causesQ.error ? null : { servedBad, ...stationLearnFromCauses((causesQ.data ?? []) as Array<{ cause_key: string; status: string | null; last_seen: string | null; fixed_at: string | null }>, nowMs) },
  };
}

export async function checkImproveFlow(sb: SupabaseClient, nowMs = Date.now()): Promise<{ facts: FlowFacts; results: FlowResult[] }> {
  const facts = await collectFlowFacts(sb, nowMs);
  return { facts, results: judgeFlow(facts) };
}

if (process.argv[1]?.endsWith("check-improve-flow.ts")) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL・SUPABASE_SERVICE_ROLE_KEY が無い（--env-file=.env.local）"); process.exit(1); }
  const sb = createClient(url, key, { auth: { persistSession: false } });
  checkImproveFlow(sb).then(({ facts, results }) => {
    if (process.argv.includes("--json")) console.log(JSON.stringify({ facts, results }, null, 2));
    else console.log(flowMorningLines(results).join("\n"));
  }).catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
}
