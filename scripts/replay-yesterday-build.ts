// scripts/replay-yesterday-build.ts — 昨日までの本番の番を、今日のコードで解き直すための問題の写しを作る（作業員L・2026-12-02・LLM 0・DB は読むだけ・小さい）
//   統括役の並び（12/01）の 1 番目「replay」の①（問題を作る台本）。流す口（②・brain-exam に別の置き場の問題を渡す）は統括役が流す先・上限を決めてから。
//   選び方は scripts/lib/replay-turns.ts（既定: 直近7日の竹内さん本人の番・1会話1番・新しい順に --n=10 まで）。
//   写しは brain-exam-add の buildProblem をそのまま使う＝申込の門（書類の手前で切る・申込以降は外す）・テストの会話を外す・名前と番号を伏せる、が同じ。
//   置き場は exam-cache/replay/<日>/（リポジトリの外・コミットしない）。7日より古い日の置き場は --write の時に消す。画面には会話の id8 と一手の符号だけ。
//   実行: npx tsx --env-file=.env.local scripts/replay-yesterday-build.ts [--days=7] [--n=10] [--writers=takeuchi] [--write]
import { createClient } from "@supabase/supabase-js";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { replaySpecsOf, type WatchTurn } from "./lib/replay-turns";
import { isTestConversation } from "../app/lib/test-conversations";
import { examCacheRoot } from "./lib/llm-cassette";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const DAYS = Math.max(1, Number(arg("days", "7")));
const N = Math.max(1, Number(arg("n", "10")));
const WRITERS = arg("writers", "takeuchi").split(",").map((x) => x.trim()).filter(Boolean);
const WRITE = process.argv.includes("--write");
const KEEP_DAYS = 7;

(async () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase の接続先が無い（--env-file）");
  const sb = createClient(url, key);
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const { data, error } = await sb.from("line_watch_turns").select("conversation_id, customer_turn_at, verdict_detail").gte("customer_turn_at", since).order("customer_turn_at", { ascending: false }).limit(2000);
  if (error) throw new Error(error.message);
  const specs = replaySpecsOf((data ?? []) as WatchTurn[], { day, writers: WRITERS, n: N, isTest: isTestConversation });
  const { buildProblem } = await import("./brain-exam-add");
  const problems: unknown[] = [], kept: typeof specs = [], dropped: Array<{ conv8: string; why: string }> = [];
  for (const s of specs) {
    const { writer: w, ...rest } = s;
    const spec = { ...rest, why: `本番の解き直し（${s.source}）`, addedAt: new Date().toISOString(), addedBy: "replay-yesterday-build", ...(w === "employee" ? { writer: "employee" as const } : {}) };
    const p = await buildProblem(spec);
    if (typeof p === "string") { dropped.push({ conv8: s.conv.slice(0, 8), why: p }); continue; }
    problems.push(p); kept.push(s);
  }
  console.log(`本番の解き直しの番: 選んだ ${specs.length}（直近${DAYS}日・${WRITERS.join("+")}）→ 写せた ${kept.length}・外した ${dropped.length}`);
  for (const s of kept) console.log(`  ${s.id} ${s.conv.slice(0, 8)} ${s.at.slice(0, 16)} 正解 ${s.accept.join("|")}`);
  for (const d of dropped) console.log(`  外した ${d.conv8}: ${d.why}`);
  if (WRITE) {
    const root = join(examCacheRoot(), "replay");
    const dir = join(root, day);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "spec.json"), JSON.stringify(kept.map((s) => ({ ...s, why: `本番の解き直し（${s.source}）` })), null, 1));
    writeFileSync(join(dir, "problems.json"), JSON.stringify(problems, null, 1));
    writeFileSync(join(dir, "summary.json"), JSON.stringify({ at: new Date().toISOString(), days: DAYS, writers: WRITERS, picked: specs.length, kept: kept.map((s) => ({ id: s.id, conv8: s.conv.slice(0, 8), accept: s.accept })), dropped }, null, 1));
    // 7日より古い日の置き場を消す（写しは7日だけ持つ）
    if (existsSync(root)) for (const d of readdirSync(root)) if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Date.parse(day) - Date.parse(d) > KEEP_DAYS * 86_400_000) rmSync(join(root, d), { recursive: true, force: true });
    console.log(`書いた: ${dir}`);
  }
})().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
