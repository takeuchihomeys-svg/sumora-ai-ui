/**
 * 変えたファイルの試験を見つけて回す（対の試験・名前で読む試験・import する側の試験）。LLM 0・DB 0
 *
 * 2026-12-25 作業員W1（台帳 #1709・統括役 12/25 04:30・KB 02bcc683）:
 *   関所の6本と limit-guard だけで緑と言わない。作業員は sha を報告する前に、統括役は合流の後に回して、1行ずつの結果を報告に貼る。
 *   選び方の正本は scripts/lib/changed-tests.ts（試験 scripts/lib/__tests__/changed-tests.test.ts）。
 *   試験は1本ずつ順に回す（PC の重さ・同時に回さない）。DB と LLM の鍵は子に渡さない（env から外す）＝試験が DB や LLM に届かない。
 *   12/25 #1709 ②から: 1本の回し方は全部の試験の晩の回しと同じ（scripts/lib/run-test-file.ts の runTestGuarded）＝.env・.env.local に書いてある名も外し、
 *   偽の DB の宛先と門（網・本物の env・--env-file の子を止める）つきで回し、落ちたら偽の DB なしでもう1回。門で止めて落ちた物は NG（訳に「門で止めた」）。
 *
 *   npx tsx scripts/changed-tests.ts                        origin/main との分かれ目から今の作業中まで（コミット済み＋未コミット）
 *   npx tsx scripts/changed-tests.ts --base=<sha>           <sha> から今の作業中まで（作業員: 枝の元の sha・統括役: 合流の前の sha）
 *   npx tsx scripts/changed-tests.ts --base=<a> --head=<b>  a と b の間（作業中は見ない）
 *   npx tsx scripts/changed-tests.ts --files=a.ts,b.ts      変えたファイルを手で渡す
 *   --part=1/2（選んだ試験を2組に分けた1組目だけ。長い差の試験は 1/2 と 2/2 を同時に回す＝全部の組がそろって1回分と数える）
 *   --list（選ぶだけ・回さない）・--max=<本>（既定 80・0 で全部）・--timeout=<秒>（1本ごと・既定 300）・--untracked（git に無い新しいファイルも）
 *   関所: 変えたファイルが1つでもあれば、関所の5本（scripts/lib/changed-tests.ts の GATE_TESTS＝gate-tests.yml と同じ）と倉庫の全部を見る5本（TREE_TESTS・01/02 から）を毎回先に回す（--no-gate で外す）。
 *     回の記録に gate（回した関所の数）・gateNg（そのうち NG・時間切れ）＝流れの点検 gate_tests_before_merge が main の頭の記録で見る
 *   --heap=<MB>（子の上限・既定 1536）・--dummy-db=off（1回目から偽の DB なし）
 *   回の記録: --list でない回は <exam-cache>/changed-tests/runs.jsonl に1行（時刻・base・head・回した数・OK・NG・時間切れ・上限で回していない数・止める CHANGED_TESTS_RECORD=off）
 *     ＝流れの点検の行 changed_tests_main_head（台帳 #1709）が「main の頭（合流の sha）に記録があり NG 0」を見る
 *   終わりの番号: NG か時間切れが1本でもあれば 1
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { buildRepoIndex, selectTests, withGateTests, untestedChanged, resultLine, summaryLine, changedTestsRecordOf, changedTestsRecordOn, copyOnlyWhyOf, partOf, pickPart, CHANGED_TESTS_RUNS_FILE, type TestPick } from "./lib/changed-tests";
import { resolveTsxCli, runTestGuarded, testBaseEnvOf, repoEnvNamesOf, knownRedTestsOf, foreignTsconfigOf } from "./lib/run-test-file";
import { examCacheRoot } from "./lib/llm-cassette";

const ROOT = join(__dirname, "..");
const argv = process.argv.slice(2);
const val = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const has = (k: string) => argv.includes(`--${k}`);
const git = (args: string[]) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 }).trim();
const lines = (s: string) => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);


/** 変えたファイルと、回の記録に書く base・head・作業中か。試験はいつも今の写しで回る＝記録の head は --head の値でなく今の HEAD（full の sha）、
 *  dirty は git が追うファイルに未コミットの変更がある（その版そのものを回していない）。--head=<b> が HEAD と違っても、回したのは HEAD の写し */
function changedFiles(): { files: string[]; label: string; base: string | null; head: string; dirty: boolean } {
  const full = (rev: string) => { try { return git(["rev-parse", rev]); } catch { return rev; } };
  const tracked = () => { try { return lines(git(["status", "--porcelain", "--untracked-files=no"])).length > 0; } catch { return true; } };
  const list = val("files");
  if (list) return { files: list.split(",").map((x) => x.trim().replace(/\\/g, "/")).filter(Boolean), label: "--files", base: null, head: full("HEAD"), dirty: tracked() };
  const base = val("base") ?? git(["merge-base", "HEAD", "origin/main"]);
  const head = val("head");
  const diff = lines(git(["diff", "--name-only", "--diff-filter=ACMRD", base, ...(head ? [head] : [])]));
  const extra = has("untracked") && !head ? lines(git(["ls-files", "--others", "--exclude-standard"])) : [];
  const short = (rev: string) => { try { return git(["rev-parse", "--short", rev]); } catch { return rev.slice(0, 9); } };
  return { files: [...new Set([...diff, ...extra])], label: `${short(base)}${head ? `..${short(head)}` : "..作業中"}`, base: full(base), head: full("HEAD"), dirty: tracked() };
}
/** 回の記録を1行（書けなくても回しは止めない） */
function writeRunRecord(r: Parameters<typeof changedTestsRecordOf>[0]): void {
  if (!changedTestsRecordOn(process.env)) return;
  try {
    const p = join(examCacheRoot(), ...CHANGED_TESTS_RUNS_FILE.split("/"));
    mkdirSync(dirname(p), { recursive: true });
    appendFileSync(p, JSON.stringify(changedTestsRecordOf(r)) + "\n");
  } catch (e) { console.log(`  ⚠ 回の記録を書けない: ${e instanceof Error ? e.message : String(e)}`); }
}

async function main(): Promise<void> {
  const t0 = Date.now();
  const { files: changed, label, base, head, dirty } = changedFiles(), part = partOf(val("part"));
  const rec = (picks: number, ran: ReadonlyArray<{ mark: string; gate?: boolean }>, skipped: number, untested: number) =>
    writeRunRecord({ part: part ? `${part.i}/${part.n}` : null, at: new Date().toISOString(), base, head, dirty, label, changed: changed.length, picks, ran, skipped, untested, sec: (Date.now() - t0) / 1000 });
  if (!changed.length) { console.log(`変えたファイル 0（${label}）＝回す試験なし`); if (!has("list")) rec(0, [], 0, 0); return; }
  const tracked = lines(git(["ls-files"]));
  const idx = buildRepoIndex(tracked, (p) => { try { return readFileSync(join(ROOT, p), "utf8"); } catch { return null; } }, changed.filter((c) => !existsSync(join(ROOT, c)) || !tracked.includes(c)));
  // 2026-12-30 統括役（台帳 #2113）: 関所の5本（GATE_TESTS）を毎回先に回す＝GitHub の関所が main への push の後にしか回らない穴を合流の前で埋める（--no-gate で外す）
  const picks = pickPart(has("no-gate") ? selectTests(changed, idx) : withGateTests(selectTests(changed, idx), idx), part);
  const untested = untestedChanged(changed, picks);
  const maxArg = Number(val("max") ?? "80");
  const max = Number.isFinite(maxArg) && maxArg > 0 ? Math.floor(maxArg) : Infinity;
  const run = picks.filter((p) => existsSync(join(ROOT, p.test))).slice(0, max);
  const missing = picks.filter((p) => !existsSync(join(ROOT, p.test)));
  console.log(`# 変えたファイルの試験（${label}・変えたファイル ${changed.length}・選んだ試験 ${picks.length}${part ? `（${part.n}組の ${part.i}組目）` : ""}・索引 ${((Date.now() - t0) / 1000).toFixed(1)}秒）`);
  // 作業中を見る時、git に無い新しいファイルは数えない（--untracked で入れる）＝黙って抜けないように数だけ出す
  const left = !has("untracked") && !val("head") && !val("files") ? lines(git(["ls-files", "--others", "--exclude-standard"])).filter((p) => /\.(tsx?|jsx?|mjs|cjs|json)$/.test(p)).length : 0;
  if (left) console.log(`  git に無い新しいファイル ${left}（数えていない・--untracked で入れる）`);
  if (has("list")) {
    for (const p of picks) console.log(`  ${p.why === "import" ? `import ${p.depth}段` : p.why}\t${p.test}\t← ${p.via}${p.reasons > 1 ? `（ほか ${p.reasons - 1}）` : ""}`);
    if (untested.length) console.log(`  試験の無い変えたファイル: ${untested.join("・")}`);
    return;
  }
  const knownRed = knownRedTestsOf(ROOT);
  // 2026-12-25 統括役: node_modules の無い写しでは、cwd の node_modules を直に見る試験の落ちを「写しの都合」と分ける（lib の COPY_ONLY_SIGNS）
  const hasNm = existsSync(join(ROOT, "node_modules"));
  if (!hasNm) console.log("  この写しに node_modules が無い（上の階の物を使う）＝cwd の node_modules を直に見る試験の落ちは「写し」と分けて出す");
  const timeoutMs = Math.max(10, Number(val("timeout") ?? "300")) * 1000;
  const heapArg = Number(val("heap") ?? "1536");
  const ran: Array<{ pick: TestPick; mark: string }> = [];
  // 1本の回し方は scripts/lib/run-test-file.ts の runTestGuarded（tsx の cli.mjs を直に・env は手の回しと同じ形・偽の DB の宛先と門・落ちたら偽の DB なしでもう1回）＝全部の試験の晩の回しと同じ
  const tsxCli = resolveTsxCli();
  const logDir = join(examCacheRoot(), "changed-tests");
  mkdirSync(logDir, { recursive: true });
  // 2026-12-28 統括役（台帳 #2033・KB 7fdbc657）: 親の --tsconfig が写しの外なら子の試験に渡さない（@/ が別の写しのコードを読むのを防ぐ）
  { const ft = foreignTsconfigOf(process.env, ROOT); if (ft) console.log(`  ⚠ 親の --tsconfig が写しの外（${ft}）＝子の試験には渡さない（@/ が別の写しのコードを読むのを防ぐ・#2033）`); }
  const guard = {
    cwd: ROOT, baseEnv: { ...testBaseEnvOf(process.env, repoEnvNamesOf(ROOT), ROOT), npm_config_prefer_offline: "true", NO_COLOR: "1" },
    guardPath: join(ROOT, "scripts", "lib", "test-net-guard.cjs"), logPath: join(logDir, part ? `guard-part-${part.i}-${part.n}-${process.pid}.jsonl` : "guard-current.jsonl"),
    roots: [ROOT, dirname(git(["rev-parse", "--path-format=absolute", "--git-common-dir"]))].join(";"),
    heapMb: Number.isFinite(heapArg) && heapArg >= 256 ? Math.floor(heapArg) : 1536, timeoutMs, tsxCli, dummyDb: val("dummy-db") !== "off",
  };
  for (const p of run) {
    const r = await runTestGuarded(p.test, guard);
    const o = { mark: r.mark === "GUARD" ? "NG" as const : r.mark, last: r.last, why: r.why };
    const kr = o.mark !== "OK" && knownRed.has(p.test);
    const cw = o.mark === "NG" && !kr ? copyOnlyWhyOf(hasNm, r.out) : null;
    console.log(resultLine(p, o, r.sec, kr, cw) + (r.plainOnly ? "（偽の DB なしで通った）" : ""));
    ran.push({ pick: p, mark: kr ? "既知の赤" : cw ? "写し" : o.mark });
  }
  for (const p of missing) console.log(`無い  ${p.test}（${p.via} の試験として選んだが置き場に無い＝消した試験）`);
  if (untested.length) console.log(`試験の無い変えたファイル: ${untested.join("・")}`);
  const skipped = Math.max(0, picks.length - missing.length - run.length);
  console.log(summaryLine(changed.length, picks, ran, skipped, untested.length) + `・${((Date.now() - t0) / 1000).toFixed(0)}秒`);
  rec(picks.length, ran.map((r) => ({ mark: r.mark, gate: r.pick.why === "gate" })), skipped, untested.length);
  if (ran.some((r) => r.mark === "NG" || r.mark === "TO")) process.exitCode = 1;
}

main().catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exitCode = 1; });
