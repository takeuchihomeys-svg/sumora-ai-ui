/**
 * 変えたファイルの試験を見つけて回す（対の試験・名前で読む試験・import する側の試験）。LLM 0・DB 0
 *
 * 2026-12-25 作業員W1（台帳 #1709・統括役 12/25 04:30・KB 02bcc683）:
 *   関所の6本と limit-guard だけで緑と言わない。作業員は sha を報告する前に、統括役は合流の後に回して、1行ずつの結果を報告に貼る。
 *   選び方の正本は scripts/lib/changed-tests.ts（試験 scripts/lib/__tests__/changed-tests.test.ts）。
 *   試験は1本ずつ順に回す（PC の重さ・同時に回さない）。DB と LLM の鍵は子に渡さない（env から外す）＝試験が DB や LLM に届かない。
 *
 *   npx tsx scripts/changed-tests.ts                        origin/main との分かれ目から今の作業中まで（コミット済み＋未コミット）
 *   npx tsx scripts/changed-tests.ts --base=<sha>           <sha> から今の作業中まで（作業員: 枝の元の sha・統括役: 合流の前の sha）
 *   npx tsx scripts/changed-tests.ts --base=<a> --head=<b>  a と b の間（作業中は見ない）
 *   npx tsx scripts/changed-tests.ts --files=a.ts,b.ts      変えたファイルを手で渡す
 *   --list（選ぶだけ・回さない）・--max=<本>（既定 80・0 で全部）・--timeout=<秒>（1本ごと・既定 300）・--untracked（git に無い新しいファイルも）
 *   終わりの番号: NG か時間切れが1本でもあれば 1
 */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildRepoIndex, selectTests, untestedChanged, outcomeOf, resultLine, summaryLine, childEnvOf, type TestPick } from "./lib/changed-tests";

const ROOT = join(__dirname, "..");
const argv = process.argv.slice(2);
const val = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const has = (k: string) => argv.includes(`--${k}`);
const git = (args: string[]) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 }).trim();
const lines = (s: string) => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);


function changedFiles(): { files: string[]; label: string } {
  const list = val("files");
  if (list) return { files: list.split(",").map((x) => x.trim().replace(/\\/g, "/")).filter(Boolean), label: "--files" };
  const base = val("base") ?? git(["merge-base", "HEAD", "origin/main"]);
  const head = val("head");
  const diff = lines(git(["diff", "--name-only", "--diff-filter=ACMRD", base, ...(head ? [head] : [])]));
  const extra = has("untracked") && !head ? lines(git(["ls-files", "--others", "--exclude-standard"])) : [];
  const short = (rev: string) => { try { return git(["rev-parse", "--short", rev]); } catch { return rev.slice(0, 9); } };
  return { files: [...new Set([...diff, ...extra])], label: `${short(base)}${head ? `..${short(head)}` : "..作業中"}` };
}

function knownRedOf(): Set<string> {
  try {
    const j = JSON.parse(readFileSync(join(ROOT, "tests", "chrome-extension", "_known-red.json"), "utf8")) as { red?: string[] };
    return new Set((j.red ?? []).map((x) => `tests/chrome-extension/${x}`));
  } catch { return new Set(); }
}

/** 1本を回す（子の木ごと時間で切る＝Windows は taskkill /T・shell の下の node を残さない） */
function runOne(test: string, env: NodeJS.ProcessEnv, timeoutMs: number): Promise<{ code: number | null; out: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const child = spawn(`npx tsx "${test}"`, { cwd: ROOT, env, shell: true, detached: process.platform !== "win32" });
    let out = "";
    const take = (d: Buffer | string) => { if (out.length < 2_000_000) out += String(d); };
    child.stdout?.setEncoding("utf8"); child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", take); child.stderr?.on("data", take);
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; killTree(child.pid); }, timeoutMs);
    child.on("error", (e) => { take(`\n${e.message}`); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code: timedOut ? null : code, out, timedOut }); });
  });
}
function killTree(pid: number | undefined): void {
  if (!pid) return;
  if (process.platform === "win32") { spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" }); return; }
  try { process.kill(-pid, "SIGKILL"); } catch { try { process.kill(pid, "SIGKILL"); } catch { /* もう無い */ } }
}

async function main(): Promise<void> {
  const t0 = Date.now();
  const { files: changed, label } = changedFiles();
  if (!changed.length) { console.log(`変えたファイル 0（${label}）＝回す試験なし`); return; }
  const tracked = lines(git(["ls-files"]));
  const idx = buildRepoIndex(tracked, (p) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } }, changed.filter((c) => !existsSync(join(ROOT, c)) || !tracked.includes(c)));
  const picks = selectTests(changed, idx);
  const untested = untestedChanged(changed, picks);
  const maxArg = Number(val("max") ?? "80");
  const max = Number.isFinite(maxArg) && maxArg > 0 ? Math.floor(maxArg) : Infinity;
  const run = picks.filter((p) => existsSync(join(ROOT, p.test))).slice(0, max);
  const missing = picks.filter((p) => !existsSync(join(ROOT, p.test)));
  console.log(`# 変えたファイルの試験（${label}・変えたファイル ${changed.length}・選んだ試験 ${picks.length}・索引 ${((Date.now() - t0) / 1000).toFixed(1)}秒）`);
  // 作業中を見る時、git に無い新しいファイルは数えない（--untracked で入れる）＝黙って抜けないように数だけ出す
  const left = !has("untracked") && !val("head") && !val("files") ? lines(git(["ls-files", "--others", "--exclude-standard"])).filter((p) => /\.(tsx?|jsx?|mjs|cjs|json)$/.test(p)).length : 0;
  if (left) console.log(`  git に無い新しいファイル ${left}（数えていない・--untracked で入れる）`);
  if (has("list")) {
    for (const p of picks) console.log(`  ${p.why === "import" ? `import ${p.depth}段` : p.why}\t${p.test}\t← ${p.via}${p.reasons > 1 ? `（ほか ${p.reasons - 1}）` : ""}`);
    if (untested.length) console.log(`  試験の無い変えたファイル: ${untested.join("・")}`);
    return;
  }
  const knownRed = knownRedOf();
  const env = childEnvOf(process.env) as NodeJS.ProcessEnv;
  const timeoutMs = Math.max(10, Number(val("timeout") ?? "300")) * 1000;
  const ran: Array<{ pick: TestPick; mark: string }> = [];
  for (const p of run) {
    const s = Date.now();
    const r = await runOne(p.test, env, timeoutMs);
    const o = outcomeOf(r.code, r.out, r.timedOut);
    const kr = o.mark !== "OK" && knownRed.has(p.test);
    console.log(resultLine(p, o, (Date.now() - s) / 1000, kr));
    ran.push({ pick: p, mark: kr ? "既知の赤" : o.mark });
  }
  for (const p of missing) console.log(`無い  ${p.test}（${p.via} の試験として選んだが置き場に無い＝消した試験）`);
  if (untested.length) console.log(`試験の無い変えたファイル: ${untested.join("・")}`);
  console.log(summaryLine(changed.length, picks, ran, Math.max(0, picks.length - missing.length - run.length), untested.length) + `・${((Date.now() - t0) / 1000).toFixed(0)}秒`);
  if (ran.some((r) => r.mark === "NG" || r.mark === "TO")) process.exitCode = 1;
}

main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exitCode = 1; });
