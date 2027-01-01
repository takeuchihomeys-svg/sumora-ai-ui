// scripts/exam-sip-coverage.ts — 試験の問題の写しの「送った資料の読み」（sent_image_properties）を、本番のその時点と組ごとに並べて数える（書かない・LLM 0）
//
// 2027-01-02 作業員W1（台帳 #2256・#2254 の子・統括役 01/02 02時台・KB f1083025）:
//   組（scripts/exam-time-shift.ts と同じ置き場を読む・読むだけ）:
//     problems 試験の問題集（<exam-dir>/scripts/brain-exam/problems.json・既定は exam-night の作業ツリー）
//       └ rt  本物の外れの表（<exam-dir>/scripts/brain-exam/realmiss-table.json の行の id）
//     thought  考えの試験（<exam-cache>/thought-exam/*/problems.json）
//     frs      全部の記録の解き直し（<exam-cache>/full-record-solve*/run-*.json の items と問題・id で重ねない・正解の時刻は items の at）
//   本番: sent_image_properties を会話ごとに読む（時刻と読みの有無だけ・中身は読まない）。DB は夜だけ（昼は --no-db＝写しの状態だけ）
//   決め方は scripts/lib/exam-sip-coverage.ts（純関数）
// 使い方: npx tsx --env-file=.env.local scripts/exam-sip-coverage.ts [--exam-dir=<作業ツリー>] [--cache=<exam-cache>] [--no-db] [--json=<書き出すファイル>]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import {
  copyStateOf, goldAtOf, prodStateOf, sceneOf, builderOf, builtMonthOf, tallySip, gapCausesOf, sipCoverageLines, rebuildPlanOf, isSipGap,
  type SipProblemLite, type SipRow, type SipRowLite,
} from "./lib/exam-sip-coverage";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => argv.includes(`--${k}`);
const readJson = <T,>(f: string): T | null => { try { return JSON.parse(readFileSync(f, "utf8")) as T; } catch { return null; } };
const DEFAULT_EXAM_DIR = resolve(__dirname, "../../exam-night");

type Prob = SipProblemLite & Record<string, unknown>;
type RunItem = { id: string; at: string };
type Entry = { set: string; p: Prob; goldAt: number };

async function pool<T, R>(items: ReadonlyArray<T>, n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { for (;;) { const i = next++; if (i >= items.length) return; out[i] = await fn(items[i]); } }));
  return out;
}

async function sipRowsOf(sb: SupabaseClient, conv: string): Promise<SipRowLite[]> {
  const { fetchAllRowsResult } = await import("./lib/fetch-all-rows");
  const { data, error } = await fetchAllRowsResult<{ created_at: string; facts_read_at: string | null; fsrc: string | null; fmodel: string | null }>((a, b) =>
    sb.from("sent_image_properties").select("created_at, facts_read_at, fsrc:facts->>src, fmodel:facts->>model").eq("conversation_id", conv).order("created_at").order("image_url").range(a, b), { max: 5000 });
  if (error) throw new Error(`sent_image_properties: ${error.message}`);
  return (data ?? []).map((r) => ({ created_at: r.created_at, facts_read_at: r.facts_read_at, has_facts: !!(r.fsrc || r.fmodel) }));
}

async function main() {
  const examDir = resolve(arg("exam-dir", DEFAULT_EXAM_DIR));
  const cache = resolve(arg("cache", examCacheRoot()));
  const noDb = flag("no-db");
  const h = new Date(Date.now() + 9 * 3_600_000).getUTCHours();
  if (!noDb && h >= 9 && h < 22) throw new Error("昼（JST 9〜22時）は --no-db だけ（会話ごとに本番の表を読むので夜に）");

  const entries: Entry[] = [];
  const problems = readJson<Prob[]>(join(examDir, "scripts/brain-exam/problems.json")) ?? [];
  for (const p of problems) entries.push({ set: "problems（試験の問題集）", p, goldAt: goldAtOf(p) });
  const table = readJson<{ windows?: Record<string, { rows?: Array<{ id?: string }> }> }>(join(examDir, "scripts/brain-exam/realmiss-table.json"));
  const rtIds = new Set(Object.values(table?.windows ?? {}).flatMap((w) => (w.rows ?? []).map((r) => String(r.id ?? ""))).filter(Boolean));
  for (const p of problems) if (rtIds.has(p.id)) entries.push({ set: "└ rt（本物の外れの表）", p, goldAt: goldAtOf(p) });
  const thoughtDir = join(cache, "thought-exam");
  for (const d of existsSync(thoughtDir) ? readdirSync(thoughtDir).sort() : []) {
    for (const p of readJson<Prob[]>(join(thoughtDir, d, "problems.json")) ?? []) entries.push({ set: `thought（考えの試験 ${d}）`, p, goldAt: goldAtOf(p) });
  }
  const frsSeen = new Set<string>();
  for (const dir of ["full-record-solve", "full-record-solve-openai"]) {
    const dd = join(cache, dir);
    if (!existsSync(dd)) continue;
    for (const f of readdirSync(dd).filter((x) => /^run-.*\.json$/.test(x)).sort()) {
      const run = readJson<{ items?: RunItem[]; problemsFile?: string }>(join(dd, f));
      const pf = run?.problemsFile && existsSync(run.problemsFile) ? run.problemsFile : join(dd, f.replace(/^run-/, "problems-"));
      const byId = new Map((readJson<Prob[]>(pf) ?? []).map((p) => [p.id, p]));
      for (const it of run?.items ?? []) {
        const p = byId.get(it.id);
        if (!p || frsSeen.has(it.id)) continue;
        frsSeen.add(it.id);
        entries.push({ set: "frs（解き直し・id で重ねない）", p, goldAt: goldAtOf(p, it.at) });
      }
    }
  }

  const convs = [...new Set(entries.map((e) => String(e.p.conv ?? "")).filter(Boolean))];
  const rowsByConv = new Map<string, SipRowLite[]>();
  if (!noDb) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
    const sb = createClient(url, key, { auth: { persistSession: false } });
    await pool(convs, 4, async (c) => { rowsByConv.set(c, await sipRowsOf(sb, c)); });
  }
  const rows: SipRow[] = entries.map((e) => ({
    set: e.set, id: e.p.id, copy: copyStateOf(e.p),
    prod: noDb ? "none" : prodStateOf(rowsByConv.get(String(e.p.conv ?? "")) ?? [], e.goldAt, Date.parse(String(e.p.at ?? ""))),
    scene: sceneOf(e.p), builder: builderOf(e.p), month: builtMonthOf(e.p),
  }));
  const t = tallySip(rows);
  // 訳は組を重ねずに（rt は問題集の一部・考えの試験の写しは問題集と同じ id＝id で1回・frs は別の問題）
  const causes = gapCausesOf(rows.filter((r) => !r.set.startsWith("└")));
  for (const l of sipCoverageLines(t, causes)) console.log(l);
  const plan = rebuildPlanOf(t.filter((s) => !s.set.startsWith("└")));
  console.log(`■ 作り直しの見込み（抜けの問題だけ・LLM 0・組で重なる id ${plan.dupIds} は1回）: ${plan.problems}問・DB の読み 約 ${plan.dbReads}回・約 ${plan.minutes}分（1問 8秒の見込み）${noDb ? "（--no-db＝本番を読んでいない）" : ""}`);
  console.log(`  会話 ${convs.length}・組 ${t.length}（読んだ置き場: ${examDir} と ${cache}）`);
  const out = arg("json");
  if (out) {
    writeFileSync(out, JSON.stringify({ builtAt: new Date().toISOString(), examDir, cache, noDb, tally: t, causes, plan,
      gaps: rows.filter((r) => isSipGap(r.copy, r.prod) && !r.set.startsWith("└")).map((r) => ({ set: r.set, id: r.id, scene: r.scene, builder: r.builder, month: r.month, copy: r.copy })) }, null, 1));
    console.log(`書いた: ${out}`);
  }
}

if (require.main === module) main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
