/**
 * 全部の試験を晩に1回ずつ回す（台帳 #1709 ②・統括役 12/25 05:05・KB 02bcc683）。LLM 0・DB 0
 *   子の env は手で npx tsx <試験> を回した時と同じ形（鍵の形の名と .env・.env.local に書いてある名を外す）＋偽の DB の宛先（.invalid）＋門
 *   （scripts/lib/test-net-guard.cjs＝網・本物の env・--env-file の子を止めて記録）。落ちたら偽の DB なしでもう1回（2つの回し方・combineRuns）。
 *   晩の費用0の仕事の一番後（scripts/lib/exam-night-jobs.ts・止める ALL_TESTS_NIGHT=off）。手でも: npx tsx scripts/all-tests-night.ts
 *   --budget-min=<分>（既定 40）・--timeout=<秒>（1本・既定 120）・--heap=<MB>（子の上限・既定 1536）
 *   --only=a,b／--only-file=<一覧>（その試験だけ・名簿の外す物も回す＝下見・state だけ書く）・--list（順だけ）・--no-write（下見の置き場へ）・--dummy-db=off（1回目から偽の DB なし）
 *   書く物（<exam-cache>）: all-tests/state.json（試験ごとの最後の回）・all-tests-night.json（要約・朝の1行）・all-tests/out/<名>.txt（落ちた試験の終わりの80行）・
 *     all-tests/guard-<晩>.jsonl（門の記録）。node_modules の無い作業の写しでは書かない（pdf の試験2本が cwd の node_modules を読む＝下見の置き場へ）。
 *   回す前と後の git status を比べ、増えた変更を要約に残す（試験が作業の写しを書き換えると、晩の早送りが止まる）。決まりと数え方の正本は scripts/lib/all-tests-night.ts
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { nightKeyOf } from "./lib/exam-night-jobs";
import { isTestPath, importSpecsOf, resolveSpec } from "./lib/changed-tests";
import { resolveTsxCli, runTestGuarded, testBaseEnvOf, repoEnvNamesOf, knownRedTestsOf, foreignTsconfigOf } from "./lib/run-test-file";
import {
  ALL_TESTS_DIR, ALL_TESTS_SUMMARY_FILE, EXCLUDED_LIST_PATH, orderForNight, nextTestState, summarizeAll, morningOf, excludedListProblems, writePlanOf, newDirtyOf,
  type StateFile, type ExcludedRow, type RunMark,
} from "./lib/all-tests-night";

const ROOT = join(__dirname, "..");
const argv = process.argv.slice(2);
const val = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const has = (k: string) => argv.includes(`--${k}`);
const num = (k: string, d: number) => { const n = Number(val(k) ?? d); return Number.isFinite(n) && n > 0 ? n : d; };
const git = (args: string[]) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 }).trim();
const lines = (s: string) => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
const readJson = <T,>(p: string, d: T): T => { try { return JSON.parse(readFileSync(p, "utf8")) as T; } catch { return d; } };
const writeJsonAtomic = (p: string, v: unknown) => { const tmp = `${p}.tmp`; writeFileSync(tmp, JSON.stringify(v, null, 1)); renameSync(tmp, p); };
const safeName = (t: string) => t.replace(/[\\/:]/g, "__").slice(-150);
const statusLines = (): string[] => { try { return execFileSync("git", ["status", "--porcelain"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 }).split(/\r?\n/).filter(Boolean); } catch { return []; } };

/** 落ちた試験の「最後の変え」（試験と、試験が直に import するファイルのうち一番新しいコミット・sha と月日） */
function lastTouchOf(test: string): string | undefined {
  try {
    const src = readFileSync(join(ROOT, test), "utf8");
    const deps = importSpecsOf(src).map((s) => resolveSpec(test, s, (p) => existsSync(join(ROOT, p)))).filter((x): x is string => !!x);
    const out = git(["log", "-1", "--format=%h %ad", "--date=format:%m/%d", "--", test, ...new Set(deps)]);
    return out || undefined;
  } catch { return undefined; }
}

async function main(): Promise<void> {
  const t0 = Date.now();
  const budgetMs = num("budget-min", 40) * 60_000, timeoutMs = num("timeout", 120) * 1000, heap = Math.floor(num("heap", 1536));
  const all = lines(git(["ls-files"])).filter(isTestPath);
  const exList = readJson<{ rows?: ExcludedRow[] }>(join(ROOT, EXCLUDED_LIST_PATH), {}).rows ?? [];
  const probs = excludedListProblems(exList, (p) => existsSync(join(ROOT, p)));
  if (probs.length) console.log(`  ⚠ 外す名簿の点検 ${probs.length}: ${probs.slice(0, 5).join("・")}`);
  const ex = new Set(exList.map((r) => r.test));
  const onlyRaw = val("only") ?? (val("only-file") ? readFileSync(val("only-file")!, "utf8") : null);
  const only = onlyRaw ? [...new Set(onlyRaw.split(/[,\r\n]+/).map((x) => x.trim().replace(/\\/g, "/")).filter(Boolean))] : null;
  const onMain = (() => { try { execFileSync("git", ["merge-base", "--is-ancestor", "HEAD", "origin/main"], { cwd: ROOT, stdio: "ignore" }); return true; } catch { return false; } })();
  const plan = writePlanOf({ noWrite: has("no-write"), only: !!only, hasNodeModules: existsSync(join(ROOT, "node_modules")), onMain });
  const pool = only ? only.filter((t) => existsSync(join(ROOT, t))) : all.filter((t) => !ex.has(t));
  const C = plan.state ? join(examCacheRoot(), ALL_TESTS_DIR) : join(examCacheRoot(), ALL_TESTS_DIR, "probe"); // 下見の出力と門の記録は別の置き場
  mkdirSync(join(C, "out"), { recursive: true });
  const statePath = join(C, "state.json");
  const state = readJson<StateFile>(statePath, { v: 1, firstAt: new Date().toISOString(), tests: {} });
  const size = (t: string) => { try { return statSync(join(ROOT, t)).size; } catch { return 0; } };
  const order = only ? pool : orderForNight(pool, state.tests, size);
  console.log(`# 全部の試験の晩の回し（試験 ${all.length}・外す名簿 ${ex.size}・回す候補 ${pool.length}・上限 ${budgetMs / 60_000}分・1本 ${timeoutMs / 1000}秒）`);
  if (plan.why) console.log(`  書く所: ${plan.why}`);
  if (has("list")) { for (const t of order.slice(0, 40)) console.log(`  ${state.tests[t]?.at?.slice(0, 16) ?? "まだ"}\t${size(t)}\t${t}`); return; }
  const night = nightKeyOf(Date.now());
  const sha = git(["rev-parse", "--short", "HEAD"]);
  const cli = resolveTsxCli();
  const guardPath = join(ROOT, "scripts", "lib", "test-net-guard.cjs");
  const roots = [ROOT, dirname(git(["rev-parse", "--path-format=absolute", "--git-common-dir"]))].join(";");
  const curLog = join(C, "guard-current.jsonl"), nightLog = join(C, `guard-${night}.jsonl`);
  const dropNames = repoEnvNamesOf(ROOT);
  // 2026-12-28 統括役（台帳 #2033・KB 7fdbc657）: 親の --tsconfig が写しの外なら子の試験に渡さない（@/ が別の写しのコードを読むのを防ぐ）
  { const ft = foreignTsconfigOf(process.env, ROOT); if (ft) console.log(`  ⚠ 親の --tsconfig が写しの外（${ft}）＝子の試験には渡さない（@/ が別の写しのコードを読むのを防ぐ・#2033）`); }
  const baseEnv = { ...testBaseEnvOf(process.env, dropNames, ROOT), npm_config_prefer_offline: "true", NO_COLOR: "1" };
  const dummyDb = val("dummy-db") !== "off";
  console.log(`  tsx: ${cli ? "cli.mjs を直に" : "npx tsx（cli.mjs が見つからない）"}・門: ${existsSync(guardPath) ? "あり" : "⚠ 無い"}・偽の DB: ${dummyDb ? "あり（落ちたらなしでもう1回）" : "なし"}・env のファイルの名 ${dropNames.length} を子から外す・晩 ${night}・${sha}${plan.why ? `・書き: ${plan.why}` : ""}`);
  const before = statusLines();
  const ran: Array<{ test: string; mark: RunMark }> = [];
  const runStates: StateFile["tests"] = {}; // この回の分（state を書かない下見でも要約に plainOnly と門の記録を出す）
  let budgetHit = false, leftNow = 0, plainNow = 0, twice = 0;
  for (const [i, t] of order.entries()) {
    const prev = state.tests[t];
    if (Date.now() - t0 + Math.min((prev?.sec ?? 5) * 1000, timeoutMs) > budgetMs) { budgetHit = true; leftNow = order.length - i; break; }
    const r = await runTestGuarded(t, { cwd: ROOT, baseEnv, guardPath, logPath: curLog, roots, heapMb: heap, timeoutMs, tsxCli: cli, dummyDb });
    if (r.hits.length) try { appendFileSync(nightLog, r.hits.map((h) => JSON.stringify({ test: t, ...h })).join("\n") + "\n"); } catch { /* 記録できなくても続ける */ }
    if (r.runs > 1) twice++;
    if (r.plainOnly) plainNow++;
    const outFile = join(C, "out", `${safeName(t)}.txt`);
    if (r.mark === "OK") rmSync(outFile, { force: true }); else writeFileSync(outFile, r.out.split(/\r?\n/).slice(-80).join("\n"));
    runStates[t] = nextTestState(prev, { mark: r.mark, sec: r.sec, last: r.last, guard: r.hits, plainOnly: r.plainOnly }, new Date().toISOString(), night, sha);
    if (plan.state) { state.tests[t] = runStates[t]; if (ran.length % 20 === 19) writeJsonAtomic(statePath, state); }
    ran.push({ test: t, mark: r.mark });
    if (has("probe") || r.mark !== "OK") console.log(`${r.mark.padEnd(5)} ${t} ${r.sec.toFixed(1)}秒${r.plainOnly ? "（偽の DB なしで通った）" : ""}｜${r.last.slice(0, 100)}${r.why && r.mark !== "OK" ? `（${r.why}）` : ""}${r.hits.length ? `｜門: ${[...new Set(r.hits.map((h) => `${h.kind} ${h.detail}`.slice(0, 70)))].slice(0, 3).join("・")}` : ""}`);
  }
  if (plan.state) writeJsonAtomic(statePath, state);
  const dirtied = newDirtyOf(before, statusLines());
  const viewState: StateFile = plan.state ? state : { ...state, tests: runStates };
  const s = summarizeAll({ all: only ?? all, excluded: only ? [] : exList, state: viewState, nowMs: Date.now(), night, sha, ranNow: ran, leftNow, budgetHit, knownRed: knownRedTestsOf(ROOT), dirtied });
  for (const f of s.failing.slice(0, 10)) f.lastTouch = lastTouchOf(f.test);
  const m = morningOf(s);
  if (plan.summary) writeJsonAtomic(join(examCacheRoot(), ALL_TESTS_SUMMARY_FILE), { ...s, morning: m.line, warn: m.warn });
  console.log(`  2回回した ${twice}・偽の DB なしでだけ通った ${plainNow}（全部の最後の回で ${s.plainOnly}）・門の記録つきで通った ${s.touchedOk}${dirtied.length ? `・回している間に増えた変更 ${dirtied.length}: ${dirtied.slice(0, 5).join("・")}` : ""}`);
  console.log(m.line + `・${Math.round((Date.now() - t0) / 1000)}秒`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exitCode = 1; });
