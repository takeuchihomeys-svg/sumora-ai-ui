// scripts/lib/run-test-file.ts — 試験のファイルを1本、子で回す（変えたファイルの試験 scripts/changed-tests.ts と全部の試験の晩の回し scripts/all-tests-night.ts が使う）
//
// 2026-12-25 作業員W1（台帳 #1709）: npx tsx は1本ごとに 3〜5秒かかる（npx が tsx を探す）。tsx の cli.mjs を直に node で回すと 0.6秒。
//   2,400本の晩の回しでは 2時間と 25分の違い。cli.mjs は npx の置き場（_npx/<札>/node_modules/tsx）で一番新しい版を使う（npx tsx と同じ版）。
//   見つからなければ npx tsx（今まで通り）。ALL_TESTS_TSX_CLI=<cli.mjs の道筋> で決めて渡せる。
//   時間で切る時は子の木ごと（Windows は taskkill /T・shell の下の node を残さない）。
// 門つきの回し（runTestGuarded）: 子の env は「手で npx tsx <試験> を回した時と同じ形」＝鍵の形の名と、倉庫の env のファイル（.env・.env.local）に書いてある名を外す。
//   その上に偽の DB の宛先（.invalid）と門（scripts/lib/test-net-guard.cjs＝網・本物の env・--env-file の子を止めて記録）とメモリの上限。
//   2つの回し方（偽の DB あり → 落ちたらなし）と1つの印への当て方は scripts/lib/all-tests-night.ts の combineRuns（純関数・試験あり）。
//   12/25: 晩の仕事は --env-file=.env.local で動くので、鍵でない3つの名（LLM の行き先の切り替えほか）が子の試験に届いていた＝手の回しと違う結果になり得た。
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { childEnvOf, outcomeOf } from "./changed-tests";
import { DUMMY_DB_ENV, combineRuns, shouldRetryPlain, type GuardHit, type OneRun, type RunMark } from "./all-tests-night";

/** 版の文字（"4.23.16"）を比べる。純関数 */
export function compareVersion(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((x) => Number.parseInt(x, 10) || 0), pb = b.split(/[.-]/).map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] ?? 0) - (pb[i] ?? 0); if (d) return d; }
  return 0;
}
/** npx の置き場の中から一番新しい tsx の cli.mjs（無ければ null） */
export function resolveTsxCli(env: Record<string, string | undefined> = process.env): string | null {
  const fixed = (env.ALL_TESTS_TSX_CLI ?? "").trim();
  if (fixed) return existsSync(fixed) ? fixed : null;
  const caches = [join(env.LOCALAPPDATA ?? "", "npm-cache", "_npx"), join(homedir(), ".npm", "_npx")];
  let best: { v: string; p: string } | null = null;
  for (const c of caches) {
    let dirs: string[] = [];
    try { dirs = readdirSync(c); } catch { continue; }
    for (const d of dirs) {
      const p = join(c, d, "node_modules", "tsx", "dist", "cli.mjs");
      if (!existsSync(p)) continue;
      let v = "0";
      try { v = String((JSON.parse(readFileSync(join(c, d, "node_modules", "tsx", "package.json"), "utf8")) as { version?: string }).version ?? "0"); } catch { /* 版が読めない */ }
      if (!best || compareVersion(v, best.v) > 0) best = { v, p };
    }
  }
  return best?.p ?? null;
}

export function killTree(pid: number | undefined): void {
  if (!pid) return;
  if (process.platform === "win32") { spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" }); return; }
  try { process.kill(-pid, "SIGKILL"); } catch { try { process.kill(pid, "SIGKILL"); } catch { /* もう無い */ } }
}

export type TestRun = { code: number | null; out: string; timedOut: boolean; sec: number };
/** 1本を回す（出力は 2MB まで・時間で切る時は木ごと） */
export function runTestFile(test: string, o: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number; tsxCli: string | null }): Promise<TestRun> {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const detached = process.platform !== "win32";
    const child = o.tsxCli
      ? spawn(process.execPath, [o.tsxCli, test], { cwd: o.cwd, env: o.env, windowsHide: true, detached })
      : spawn(`npx tsx "${test}"`, { cwd: o.cwd, env: o.env, shell: true, windowsHide: true, detached });
    let out = "";
    const take = (d: Buffer | string) => { if (out.length < 2_000_000) out += String(d); };
    child.stdout?.setEncoding("utf8"); child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", take); child.stderr?.on("data", take);
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; killTree(child.pid); }, o.timeoutMs);
    child.on("error", (e) => { take(`\n${e.message}`); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code: timedOut ? null : code, out, timedOut, sec: (Date.now() - t0) / 1000 }); });
  });
}

/** env のファイルに書いてある名だけ（値は返さない・見ない）。純関数 */
export function envFileNamesOf(text: string): string[] {
  const out = new Set<string>();
  for (const raw of text.split(/\r?\n/)) { const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(raw); if (m) out.add(m[1]); }
  return [...out];
}
/** 倉庫の env のファイル（.env・.env.local）の名（無ければ空） */
export function repoEnvNamesOf(root: string): string[] {
  const out = new Set<string>();
  for (const f of [".env", ".env.local"]) { try { for (const n of envFileNamesOf(readFileSync(join(root, f), "utf8"))) out.add(n); } catch { /* 無い */ } }
  return [...out];
}
/** 試験の子に渡す env の元（鍵の形の名を外す＋env のファイルに書いてある名を外す）。純関数
 *  2026-12-28 統括役（台帳 #2033・KB 7fdbc657）: root を渡すと、写しの外の tsconfig を指す TSX_TSCONFIG_PATH（親の tsx --tsconfig）も外す（foreignTsconfigOf） */
export function testBaseEnvOf(env: Readonly<Record<string, string | undefined>>, dropNames: Iterable<string>, root?: string): Record<string, string | undefined> {
  const out = childEnvOf(env);
  for (const n of dropNames) delete out[n];
  if (root && foreignTsconfigOf(env, root)) delete out.TSX_TSCONFIG_PATH;
  return out;
}
/** 2026-12-28 統括役（台帳 #2033・KB 7fdbc657）: 親の tsx --tsconfig は env の TSX_TSCONFIG_PATH で子に渡る（tsx の cli）。写しの外（例: exam-night）の
 *  tsconfig を指したまま子の試験に渡すと、@/ の import がその別の写しのコードを読み、相対の ../x だけ自分の写しを読む混ざった形で回る
 *  （12/28 の束の関所: brain-pet-wording の再輸出の確かめが落ち、統括役が2回「揺れ」と見誤った）。写しの外を指す時はその値を返す
 *  （子の env から外す・呼び手は1行の警告を出す）。写しの中・値なしは null（今まで通り渡す）。純関数 */
export function foreignTsconfigOf(env: Readonly<Record<string, string | undefined>>, root: string): string | null {
  const p = env.TSX_TSCONFIG_PATH?.trim();
  if (!p) return null;
  const rel = relative(resolve(root), resolve(root, p));
  return isAbsolute(rel) || rel.split(/[\\/]/)[0] === ".." ? p : null;
}
/** 既知の赤（拡張の tests/chrome-extension/_known-red.json・前の pre-commit の scripts/hooks/lib-tests-known.json の knownFail＝持ち主と台帳つき） */
export function knownRedTestsOf(root: string): Set<string> {
  const out = new Set<string>();
  const rd = <T,>(p: string): T | null => { try { return JSON.parse(readFileSync(join(root, p), "utf8")) as T; } catch { return null; } };
  for (const x of rd<{ red?: string[] }>("tests/chrome-extension/_known-red.json")?.red ?? []) out.add(`tests/chrome-extension/${x}`);
  for (const x of rd<{ knownFail?: Array<{ file?: string }> }>("scripts/hooks/lib-tests-known.json")?.knownFail ?? []) if (x.file) out.add(`app/lib/__tests__/${x.file}`);
  return out;
}
/** 門の記録（JSONL・読めない行は飛ばす） */
export function readGuardLog(p: string): GuardHit[] {
  let text = "";
  try { text = readFileSync(p, "utf8"); } catch { return []; }
  const out: GuardHit[] = [];
  for (const l of text.split(/\r?\n/)) { if (!l.trim()) continue; try { const j = JSON.parse(l) as { kind?: unknown; detail?: unknown }; if (j.kind) out.push({ kind: String(j.kind), detail: String(j.detail ?? "") }); } catch { /* 壊れた行 */ } }
  return out;
}
export type GuardedRun = { mark: RunMark; plainOnly: boolean; hits: GuardHit[]; out: string; last: string; why: string | null; sec: number; runs: number; timedOut: boolean };
/** 1本を門つきで回す（偽の DB の宛先あり → 落ちたらなしでもう1回・1つの印は combineRuns）。logPath は1本ごとに空にして読む */
export async function runTestGuarded(test: string, o: {
  cwd: string; baseEnv: Readonly<Record<string, string | undefined>>; guardPath: string; logPath: string; roots: string; heapMb: number; timeoutMs: number; tsxCli: string | null; dummyDb: boolean;
}): Promise<GuardedRun> {
  const envOf = (dummy: boolean): NodeJS.ProcessEnv => ({
    ...o.baseEnv, ...(dummy ? DUMMY_DB_ENV : {}),
    NODE_OPTIONS: `--max-old-space-size=${o.heapMb} --require "${o.guardPath.replace(/\\/g, "/")}"`, TEST_GUARD_LOG: o.logPath, TEST_GUARD_TEST: test, TEST_GUARD_ROOTS: o.roots,
  }) as unknown as NodeJS.ProcessEnv; // 2026-12-25 統括役（tsc-merge-1225r TS2352）: Next の型で NODE_ENV が要る＝unknown を通す（中身は同じ）
  const once = async (dummy: boolean) => {
    writeFileSync(o.logPath, "");
    const r = await runTestFile(test, { cwd: o.cwd, env: envOf(dummy), timeoutMs: o.timeoutMs, tsxCli: o.tsxCli });
    const oc = outcomeOf(r.code, r.out, r.timedOut);
    return { r, oc, run: { mark: oc.mark, hits: readGuardLog(o.logPath), out: r.out } as OneRun };
  };
  const a = await once(o.dummyDb);
  const b = shouldRetryPlain(a.run.mark, o.dummyDb) ? await once(false) : null;
  const c = combineRuns(a.run, b?.run ?? null);
  const shown = c.from === "plain" && b ? b : a;
  const kinds = [...new Set(c.hits.map((h) => `${h.kind} ${h.detail}`.slice(0, 80)))];
  const why = c.mark === "GUARD" ? `門で止めた（${kinds.slice(0, 2).join("・")}）` : c.mark === "OK" ? null : shown.oc.why;
  return { mark: c.mark, plainOnly: c.plainOnly, hits: c.hits, out: shown.r.out, last: shown.oc.last, why, sec: a.r.sec + (b?.r.sec ?? 0), runs: b ? 2 : 1, timedOut: shown.r.timedOut };
}
