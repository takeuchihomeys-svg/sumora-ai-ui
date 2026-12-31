// scripts/lib/tsc-gh.ts — 型の点検を GitHub Actions で流す係（tsc-gh）の部品
//
// 2026-12-11 作業員G（竹内さん承認「全部進めて良い」「お金ちゃんと使う必要あるからこんなこと起きないようにしなければいけない」）:
//   11/11〜12/11 の Vercel の請求 $393 のうち $337 が組み立て（Build CPU）。原因は型の点検の係 tsc-remote が
//   `vercel deploy --yes` でお試しの場所への組み立て（1回 平均4.3分）を1日100回前後流していた事。
//   → 型の点検は GitHub Actions（公開の倉庫＝標準の機械は無料）で `npx tsc --noEmit` だけを流す。
//   流れ: 作業ツリーの HEAD の上に「点検用の1コミット」（workflow と vercel.json の git.deploymentEnabled を足しただけ・HEAD は動かさない）を作り
//         refs/heads/tsc/<key> へ push → Actions が tsc を流して refs/heads/tsc-result/<key> に result.txt だけの1コミットを push
//         → 係は ls-remote で待ち、fetch で result.txt を読み、2つの枝を名前を指定して1つずつ消す。
//   ⚠ Vercel は GitHub につないであり、どの枝の push でもお試しの組み立てを流す（cursor-ext の枝でも組み立てていた・12/11 に確かめた）。
//     だから点検用のコミットの vercel.json に tsc/** と tsc-result/** を組み立てない印を必ず入れる（入れないと費用が戻る）。
//     結果のコミットにも vercel.json（deploymentEnabled: false）を入れる。
//   秘密の値は workflow にも係にも入れない（tsc は env が無くても通る。GITHUB_TOKEN は GitHub が Actions の中で自動で渡す物）。
//   戻す: EXAM_TSC_RUNNER=vercel（今までの Vercel の道）。
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// ───────────────────────── 純な部品（試験: scripts/lib/__tests__/tsc-gh.test.ts）─────────────────────────

/** 型の点検をどこで流すか。既定は GitHub（gh）・EXAM_TSC_RUNNER=vercel で今までの Vercel の道 */
export function tscRunnerChoice(env: Record<string, string | undefined>): "gh" | "vercel" {
  return (env.EXAM_TSC_RUNNER ?? "").trim().toLowerCase() === "vercel" ? "vercel" : "gh";
}
/** 結果の待ちの上限（分）。EXAM_TSC_GH_WAIT_MIN・既定20 */
export function ghWaitMinutes(env: Record<string, string | undefined>): number {
  const n = Number(env.EXAM_TSC_GH_WAIT_MIN);
  return Number.isFinite(n) && n > 0 ? n : 20;
}
/** 1日（JST）の点検の回数の上限。EXAM_TSC_DAILY_CAP・既定30（0以下や読めない値は既定） */
export function tscDailyCap(env: Record<string, string | undefined>): number {
  const n = Math.floor(Number(env.EXAM_TSC_DAILY_CAP));
  return Number.isFinite(n) && n > 0 ? n : 30;
}

/** 枝の名前に使う鍵（label＋依頼の id の末尾6字・git の枝に使えない字は _） */
export function tscKeyOf(label: string, id: string): string {
  const safe = (label || "tsc").replace(/[^A-Za-z0-9._-]/g, "_").replace(/\.{2,}/g, "_").replace(/^[._-]+|[._-]+$/g, "").slice(0, 60) || "tsc";
  const tail = String(id || "").replace(/[^A-Za-z0-9]/g, "").slice(-6);
  return tail ? `${safe}-${tail}` : safe;
}
export function tscRefsOf(key: string): { check: string; result: string } {
  return { check: `refs/heads/tsc/${key}`, result: `refs/heads/tsc-result/${key}` };
}

/** result.txt を読む。1行目 ok か ng、ng なら2行目からが型エラー（先頭20行） */
export type TscGhResult = { kind: "ok" | "type" | "other" | "unreadable"; errors: string[]; lines: string[]; total?: number; files?: number };
export function parseTscResult(text: string | null | undefined): TscGhResult {
  const lines = String(text ?? "").replace(/\r/g, "").split("\n").map((l) => l.trimEnd());
  const head = (lines[0] ?? "").trim().toLowerCase();
  const rest = lines.slice(1).filter((l) => l.trim()).slice(0, 20);
  if (head === "ok") return { kind: "ok", errors: [], lines: [] };
  if (head !== "ng") return { kind: "unreadable", errors: [], lines: rest };
  const total = rest.map((l) => l.match(/^# 型エラー (\d+)件・(\d+)ファイル/)).find(Boolean);
  const errors = rest.filter((l) => /error TS\d+/.test(l)).map((l) => l.trim().replace(/\s+/g, " ").slice(0, 200));
  return { kind: errors.length ? "type" : "other", errors, lines: rest.filter((l) => !/^# 型エラー/.test(l)), ...(total ? { total: Number(total[1]), files: Number(total[2]) } : {}) };
}
/** 今の tsc-remote と同じ形の判定の文（「tsc 0（GitHub）」／「tsc 型エラー（GitHub）: …」） */
export function tscGhVerdict(r: TscGhResult): string {
  if (r.kind === "ok") return "tsc 0（GitHub）";
  if (r.kind === "type") { const shown = Math.min(3, r.errors.length), rest = (r.total ?? r.errors.length) - shown; return `tsc 型エラー（GitHub）${r.total ? `${r.total}件・${r.files}ファイル` : ""}: ${r.errors.slice(0, 3).join(" ／ ")}${rest > 0 ? ` ほか${rest}件` : ""}`; }
  if (r.kind === "other" && r.lines.some((l) => /heap out of memory/i.test(l))) return "点検の失敗（GitHub・tsc のメモリ不足 heap out of memory・型の結果は出ていない）";
  if (r.kind === "other") return `点検の失敗（GitHub・型以外の可能性）: ${r.lines.slice(0, 2).join(" ／ ").slice(0, 200) || "理由の行なし"}`;
  return `結果が読めない（GitHub）: ${r.lines.slice(0, 1).join("").slice(0, 120)}`;
}

// ── main の型エラーの一覧と比べる（12/11 統括役の案(b)・竹内さん承認「すすめてよい」）──
//   main には tsc --noEmit で 76件・19ファイルの型エラーが元からある（next build は通していた）。
//   だから判定は「main（merge-base）の一覧より増えた分」だけで決める。比べる鍵＝ファイル＋エラーコード＋文（行・列・空白の揺れは外す）。
//   同じ鍵が何件あるかも数える（main に1件・枝に2件なら1件増えた）。
export function tscErrorKey(line: string): string | null {
  const m = String(line ?? "").trim().match(/^(.+?)\(\d+,\d+\): error (TS\d+): (.*)$/);
  if (!m) return null;
  return `${m[1].replace(/\\/g, "/")}|${m[2]}|${m[3].replace(/\s+/g, " ").trim()}`;
}
export function tscErrorLines(text: string | null | undefined): string[] {
  return String(text ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter((l) => /error TS\d+/.test(l));
}
/** 枝の行のうち、main の一覧より増えた行（同じ鍵の数の差の分だけ・枝の後ろの方の行を増えた分とする） */
export function newTscErrors(headLines: readonly string[], baseLines: readonly string[]): string[] {
  const left = new Map<string, number>();
  for (const l of baseLines) { const k = tscErrorKey(l) ?? l; left.set(k, (left.get(k) ?? 0) + 1); }
  const out: string[] = [];
  for (const l of headLines) {
    const k = tscErrorKey(l) ?? l;
    const n = left.get(k) ?? 0;
    if (n > 0) left.set(k, n - 1); else out.push(l);
  }
  return out;
}
/** 増えた分だけの判定の文（0なら「tsc 0（GitHub・…）」で始める＝今までの「tsc 0」を見る所はそのまま通る） */
export function tscBaselineVerdict(headLines: readonly string[], baseLines: readonly string[], baseSha: string): { added: string[]; verdict: string } {
  const added = newTscErrors(headLines, baseLines);
  const b = baseSha.slice(0, 9);
  if (!added.length) return { added, verdict: `tsc 0（GitHub・main ${b} と比べて新しい型エラー 0・元からある ${baseLines.length}件は除く）` };
  const files = new Set(added.map((l) => (tscErrorKey(l) ?? l).split("|")[0])).size;
  return { added, verdict: `tsc 型エラー（GitHub・main ${b} より増えた ${added.length}件・${files}ファイル）: ${added.slice(0, 3).map((l) => l.replace(/\s+/g, " ").slice(0, 200)).join(" ／ ")}${added.length > 3 ? ` ほか${added.length - 3}件` : ""}` };
}

/** git status --porcelain -uall から「未コミットの変更」を拾う（tsc が読む未追跡の .ts/.tsx も含める・tsconfig の exclude と同じ所は外す） */
export function dirtyFromPorcelain(text: string): { tracked: string[]; untrackedTs: string[] } {
  const tracked: string[] = [], untrackedTs: string[] = [];
  for (const raw of String(text ?? "").replace(/\r/g, "").split("\n")) {
    if (!raw.trim()) continue;
    const xy = raw.slice(0, 2), p = raw.slice(3).replace(/^"|"$/g, "").replace(/\\/g, "/");
    if (xy === "??") {
      if (/\.(ts|tsx|mts)$/.test(p) && !/(^|\/)(node_modules|scratchpad|tmp|\.claude|\.next)\//.test(p) && !/^scripts\/tmp-[^/]*\.ts$/.test(p) && !/^scripts\/_[^/]*\//.test(p)) untrackedTs.push(p);
      continue;
    }
    if (xy === "!!") continue;
    tracked.push(p);
  }
  return { tracked, untrackedTs };
}

/** 点検用のコミットの vercel.json: tsc/** と tsc-result/** を組み立てない印を足す（他の設定はそのまま） */
export const TSC_NO_DEPLOY_BRANCHES = ["tsc/**", "tsc-result/**"] as const;
export function patchVercelJsonForTsc(text: string | null): string {
  let j: Record<string, unknown> = {};
  if (text && text.trim()) j = JSON.parse(text) as Record<string, unknown>;
  const git = (j.git && typeof j.git === "object" ? { ...(j.git as Record<string, unknown>) } : {}) as Record<string, unknown>;
  if (git.deploymentEnabled === false) return JSON.stringify(j, null, 2) + "\n"; // もう全部止めている
  const de = git.deploymentEnabled && typeof git.deploymentEnabled === "object" ? { ...(git.deploymentEnabled as Record<string, boolean>) } : {};
  for (const b of TSC_NO_DEPLOY_BRANCHES) de[b] = false;
  git.deploymentEnabled = de;
  return JSON.stringify({ ...j, git }, null, 2) + "\n";
}
/**
 * 2026-12-11 作業員G（統括役・竹内さん承認「すすめてよい」）: 倉庫の vercel.json は git.deploymentEnabled を {"main": true, "**": false, "tsc/**": false, "tsc-result/**": false} にした。
 *   Vercel の決まり: 枝が複数の型に当たり1つでも true があれば組み立てる → main だけ組み立て、他の枝（作業員の枝・cursor-ext・tsc/・tsc-result/）は組み立てない。
 *   "**" は minimatch でスラッシュを含む名前（feat/x・tsc/x）にも当たる（"*" は当たらない）。
 *   ⚠ git.deploymentEnabled は GitHub の push で始まる組み立てだけを止める。CLI の `vercel deploy`（古い tsc-remote の道・EXAM_TSC_RUNNER=vercel）は止まらない
 *     （Vercel の説明「Git integration も繋がっている時に push ごとの組み立てを止める・外の仕組みが全部の組み立てを作る時に使う」＝外の仕組み＝CLI は今まで通り組み立てる）。
 *     だから Vercel の道に戻した時は 1日の上限（EXAM_TSC_DAILY_CAP）だけが費用の守り。
 */
export function vercelJsonMainOnly(text: string | null): boolean {
  try {
    const de = (JSON.parse(text ?? "") as { git?: { deploymentEnabled?: unknown } }).git?.deploymentEnabled;
    if (!de || typeof de !== "object") return false;
    const m = de as Record<string, unknown>;
    return m.main === true && m["**"] === false && Object.entries(m).filter(([, v]) => v === true).every(([k]) => k === "main");
  } catch { return false; }
}
/** vercel.json が tsc の枝を組み立てない印を持っているか */
export function vercelJsonBlocksTsc(text: string | null): boolean {
  try {
    const j = JSON.parse(text ?? "") as { git?: { deploymentEnabled?: unknown } };
    const de = j.git?.deploymentEnabled;
    if (de === false) return true;
    if (!de || typeof de !== "object") return false;
    // 1つでも true に当たる型があると組み立てる（Vercel の決まり）
    const m = de as Record<string, unknown>;
    if (Object.entries(m).some(([k, v]) => v === true && /^(tsc|\*)/.test(k))) return false;
    return TSC_NO_DEPLOY_BRANCHES.every((b) => m[b] === false);
  } catch { return false; }
}

// ── 1日の上限（JST の日で数える・Vercel でも GitHub でも同じ数） ──
export type TscDailyState = { day: string; n: number; byRunner?: Record<string, number>; notifiedDay?: string };
export const jstDayOf = (ms: number) => new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);
/** JST の次の 0時（ISO） */
export function nextJstMidnightIso(ms: number): string {
  const d = jstDayOf(ms);
  return new Date(Date.parse(`${d}T00:00:00+09:00`) + 86_400_000).toISOString();
}
export function tscCapCheck(state: TscDailyState | null | undefined, nowMs: number, cap: number): { ok: boolean; day: string; n: number; why: string } {
  const day = jstDayOf(nowMs);
  const n = state && state.day === day ? Number(state.n) || 0 : 0;
  if (n >= cap) return { ok: false, day, n, why: `型の点検の1日の上限 ${cap}回に達した（JST ${day} に ${n}回・EXAM_TSC_DAILY_CAP）→ JST の翌0時まで待つ` };
  return { ok: true, day, n, why: `型の点検 今日 ${n}/${cap}回` };
}
export function tscCapBump(state: TscDailyState | null | undefined, nowMs: number, runner: string): TscDailyState {
  const day = jstDayOf(nowMs);
  const same = state && state.day === day;
  const by = { ...(same ? state!.byRunner ?? {} : {}) };
  by[runner] = (by[runner] ?? 0) + 1;
  return { day, n: (same ? Number(state!.n) || 0 : 0) + 1, byRunner: by, ...(same && state!.notifiedDay ? { notifiedDay: state!.notifiedDay } : {}) };
}

// ── workflow（正本はこの文字列・.github/workflows/tsc-check.yml と同じ中身であることを試験が見る） ──
export const TSC_WORKFLOW_PATH = ".github/workflows/tsc-check.yml";
export const TSC_WORKFLOW_YML = `# 型の点検（tsc --noEmit）だけを流す。scripts/lib/tsc-gh.ts の TSC_WORKFLOW_YML が正本（試験で同じ中身か見る）
# 2026-12-11 作業員G: Vercel のお試しの組み立てで型を確かめていた（Build CPU $337/月）のを GitHub Actions に移した。
# 秘密の値は使わない（GITHUB_TOKEN は GitHub が自動で渡す物・結果の枝を push するだけ）。
name: tsc-check
on:
  push:
    branches: ['tsc/**']
permissions:
  contents: write
concurrency:
  group: tsc-check-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  tsc:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: npm
      - name: npm ci
        id: install
        run: npm ci --no-audit --no-fund
      - name: tsc
        id: tsc
        env:
          # 12/11 初回は既定（約4GB）で heap out of memory。手元の係も 8GB（EXAM_TSC_HEAP_MB）。公開の倉庫の標準の機械は 16GB
          NODE_OPTIONS: --max-old-space-size=12288
        run: |
          set +e
          npx tsc --noEmit > "$RUNNER_TEMP/tsc.out" 2>&1
          code=$?
          echo "code=$code" >> "$GITHUB_OUTPUT"
          tail -n 40 "$RUNNER_TEMP/tsc.out"
          exit 0
      - name: result
        if: always()
        env:
          PUSH_TOKEN: \${{ github.token }}
          INSTALL: \${{ steps.install.outcome }}
          CODE: \${{ steps.tsc.outputs.code }}
        run: |
          set -e
          KEY="\${GITHUB_REF_NAME#tsc/}"
          D="$RUNNER_TEMP/result"
          mkdir -p "$D"
          if [ "$CODE" = "0" ]; then
            echo ok > "$D/result.txt"
          elif [ -f "$RUNNER_TEMP/tsc.out" ]; then
            { echo ng; if grep -qE 'error TS[0-9]+' "$RUNNER_TEMP/tsc.out"; then echo "# 型エラー $(grep -cE 'error TS[0-9]+' "$RUNNER_TEMP/tsc.out")件・$(grep -E 'error TS[0-9]+' "$RUNNER_TEMP/tsc.out" | sed -E 's/[(].*//' | sort -u | wc -l)ファイル"; grep -E 'error TS[0-9]+' "$RUNNER_TEMP/tsc.out" | head -n 20; else grep -E 'FATAL ERROR|heap out of memory' "$RUNNER_TEMP/tsc.out" | head -n 3; tail -n 17 "$RUNNER_TEMP/tsc.out"; fi; } > "$D/result.txt"
          else
            printf 'ng\\n準備で落ちた（npm ci: %s）\\n' "$INSTALL" > "$D/result.txt"
          fi
          # 型エラーの全部の行（main の一覧と比べて増えた分だけを判定にするため・係の baselineCompare）
          grep -E 'error TS[0-9]+' "$RUNNER_TEMP/tsc.out" > "$D/errors.txt" 2>/dev/null || true
          printf '{"git":{"deploymentEnabled":false}}\\n' > "$D/vercel.json"
          cd "$D"
          git init -q
          git config user.name "tsc-check"
          git config user.email "tsc-check@users.noreply.github.com"
          git add result.txt errors.txt vercel.json
          git commit -q -m "tsc $GITHUB_SHA"
          git push -q --force "https://x-access-token:\${PUSH_TOKEN}@github.com/\${GITHUB_REPOSITORY}.git" "HEAD:refs/heads/tsc-result/\${KEY}"
          cat result.txt
`;

// ───────────────────────── git を使う部品（係から呼ぶ） ─────────────────────────

const git = (cwd: string, args: string[], env?: NodeJS.ProcessEnv): string =>
  execFileSync("git", args, { cwd, env: env ?? process.env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 180_000, maxBuffer: 64 * 1024 * 1024 });
const gitTry = (cwd: string, args: string[]): { ok: boolean; out: string } => {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 180_000 });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
};

export function worktreeDirty(cwd: string): { tracked: string[]; untrackedTs: string[] } {
  return dirtyFromPorcelain(git(cwd, ["status", "--porcelain", "-uall"]));
}

/** HEAD の上に点検用の1コミットを作る（作業ツリーと HEAD・index は触らない・一時の index で木を作る） */
export function makeTscCheckCommit(cwd: string, label: string, rev = "HEAD"): { sha: string; head: string } {
  const head = git(cwd, ["rev-parse", `${rev}^{commit}`]).trim();
  let vj: string | null = null;
  try { vj = git(cwd, ["show", `${head}:vercel.json`]); } catch { vj = null; }
  const dir = mkdtempSync(join(tmpdir(), "tsc-gh-"));
  try {
    const env = { ...process.env, GIT_INDEX_FILE: join(dir, "index") };
    git(cwd, ["read-tree", head], env);
    const blob = (name: string, text: string) => { const f = join(dir, name); writeFileSync(f, text); return git(cwd, ["hash-object", "-w", f]).trim(); };
    git(cwd, ["update-index", "--add", "--cacheinfo", `100644,${blob("vercel.json", patchVercelJsonForTsc(vj))},vercel.json`], env);
    git(cwd, ["update-index", "--add", "--cacheinfo", `100644,${blob("tsc-check.yml", TSC_WORKFLOW_YML)},${TSC_WORKFLOW_PATH}`], env);
    const tree = git(cwd, ["write-tree"], env).trim();
    const sha = git(cwd, ["-c", "user.name=tsc-gh", "-c", "user.email=tsc-gh@localhost", "commit-tree", tree, "-p", head, "-m", `tsc-gh: ${label}（点検用・main には入れない）`], env).trim();
    return { sha, head };
  } finally { try { rmSync(dir, { recursive: true, force: true }); } catch { /* */ } }
}

export function pushCheck(cwd: string, sha: string, key: string): { ok: boolean; out: string } {
  // 12/11 確かめ: 同じ倉庫から2本を同時に push すると片方が「remote rejected」になった → 10秒あけて3回まで
  let r = { ok: false, out: "" };
  for (let i = 0; i < 3; i++) {
    r = gitTry(cwd, ["push", "--force", "origin", `${sha}:${tscRefsOf(key).check}`]);
    if (r.ok) return r;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10_000);
  }
  return r;
}
export function remoteRefExists(cwd: string, ref: string): boolean {
  const r = gitTry(cwd, ["ls-remote", "origin", ref]);
  return r.ok && r.out.split("\n").some((l) => l.trim().endsWith(ref));
}
/** 結果の枝を手元の一時の ref に取り、result.txt とコミットの題を読む（読んだら一時の ref は消す） */
export function readRemoteResult(cwd: string, key: string): { ok: boolean; text: string | null; errorsText: string | null; subject: string; why: string } {
  const tmp = `refs/tsc-gh-tmp/${key}`;
  const f = gitTry(cwd, ["fetch", "-q", "origin", `+${tscRefsOf(key).result}:${tmp}`]);
  if (!f.ok) return { ok: false, text: null, errorsText: null, subject: "", why: `fetch できない: ${f.out.slice(0, 160)}` };
  try {
    const text = git(cwd, ["show", `${tmp}:result.txt`]);
    let errorsText: string | null = null;
    try { errorsText = git(cwd, ["show", `${tmp}:errors.txt`]); } catch { errorsText = null; } // 古い workflow の結果には無い
    const subject = git(cwd, ["log", "-1", "--format=%s", tmp]).trim();
    return { ok: true, text, errorsText, subject, why: "" };
  } catch (e) { return { ok: false, text: null, errorsText: null, subject: "", why: `result.txt が読めない: ${String(e).slice(0, 160)}` }; }
  finally { gitTry(cwd, ["update-ref", "-d", tmp]); }
}
/** 2つの枝を名前を指定して1つずつ消す（ワイルドカードは使わない）。無い枝は飛ばす */
export function deleteTscBranches(cwd: string, key: string): string[] {
  const done: string[] = [];
  for (const ref of [tscRefsOf(key).check, tscRefsOf(key).result]) {
    if (!remoteRefExists(cwd, ref)) continue;
    const r = gitTry(cwd, ["push", "origin", "--delete", ref]);
    done.push(`${ref.replace("refs/heads/", "")}: ${r.ok ? "消した" : `消せない（${r.out.trim().slice(0, 100)}）`}`);
  }
  return done;
}

/** 1つのコミット（rev）を GitHub で1回点検する: 点検用のコミット → push → 結果を待つ → 2つの枝を消す */
export type GhCheck = { head: string; sha: string; key: string; res: ReturnType<typeof readRemoteResult> | null; pushErr?: string };
export async function ghCheckOnce(cwd: string, rev: string, label: string, key: string, waitMin: number, note: (s: string) => void = () => {}): Promise<GhCheck> {
  const { sha, head } = makeTscCheckCommit(cwd, label, rev);
  note(`${rev} = ${head}・点検用のコミット ${sha}・枝 tsc/${key}`);
  deleteTscBranches(cwd, key).forEach((x) => note(`前の残り: ${x}`));
  const p = pushCheck(cwd, sha, key);
  if (!p.ok) { note(`push できない: ${p.out.trim().slice(-300)}`); return { head, sha, key, res: null, pushErr: p.out.trim().slice(-160) }; }
  const until = Date.now() + waitMin * 60_000;
  let res: GhCheck["res"] = null;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 20_000));
    if (!remoteRefExists(cwd, tscRefsOf(key).result)) continue;
    const r = readRemoteResult(cwd, key);
    if (r.ok && r.subject.includes(sha)) { res = r; break; }
    note(`結果の枝はあるが読めない／別のコミットの結果（${r.why || r.subject}）→ 待つ`);
  }
  deleteTscBranches(cwd, key).forEach((x) => note(`後片付け: ${x}`));
  return { head, sha, key, res };
}

/** main（merge-base）の型エラーの一覧の置き場（<dir>/<sha>.txt・中身は errors.txt と同じ・0件なら空） */
export function readBaseList(dir: string, sha: string): string[] | null {
  try { const f = join(dir, `${sha}.txt`); return existsSync(f) ? tscErrorLines(readFileSync(f, "utf8")) : null; } catch { return null; }
}
export function writeBaseList(dir: string, sha: string, lines: readonly string[]): void {
  mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, `${sha}.txt`), lines.join("\n") + (lines.length ? "\n" : ""));
}
/**
 * 2026-12-24 統括役（型の点検の1日の上限 50回を JST 07:40 に使い切った・KB 9e0ef8e5）: 点検した物（rev）の一覧を、その sha の一覧として覚える。
 *   統括役は点検した sha をそのまま main に上げる（早送り・merge のコミットも点検した物を push）ので、次の点検の merge-base はその sha になる。
 *   今までは main の一覧が無い＝main 側も同じ時に点検し直し、上限を2回ずつ使っていた。
 *   点検用のコミット（makeTscCheckCommit）は vercel.json と点検の手順の yml しか変えない＝型エラーの一覧は rev と同じ。
 *   覚えるのは結果が読めた時（ok は 0件・type は一覧）だけ。前に覚えた一覧は上書きしない。書いたら true
 */
export function rememberCheckedList(dir: string, sha: string | null | undefined, res: GhCheck["res"]): boolean {
  if (!sha || !/^[0-9a-f]{40}$/.test(sha)) return false;
  const l = listOfResult(res);
  if (!l || readBaseList(dir, sha)) return false;
  writeBaseList(dir, sha, l);
  return true;
}
export function revSha(cwd: string, rev: string): string | null {
  const r = gitTry(cwd, ["rev-parse", `${rev}^{commit}`]);
  const s = r.out.trim().split("\n")[0];
  return r.ok && /^[0-9a-f]{40}$/.test(s) ? s : null;
}
/** 比べる main のコミット: origin/main を取り直して merge-base。取れなければ null（比べずに今まで通りの判定） */
export function mainBaseOf(cwd: string, rev = "HEAD"): string | null {
  gitTry(cwd, ["fetch", "-q", "origin", "main"]);
  const r = gitTry(cwd, ["merge-base", rev, "origin/main"]);
  const s = r.out.trim().split("\n")[0];
  return r.ok && /^[0-9a-f]{40}$/.test(s) ? s : null;
}
/** 点検の結果（kind ok/type）から一覧を作る。他（落ちた・読めない）は null＝比べられない */
export function listOfResult(res: GhCheck["res"]): string[] | null {
  if (!res?.text) return null;
  const pr = parseTscResult(res.text);
  if (pr.kind === "ok") return [];
  if (pr.kind === "type" && res.errorsText != null) return tscErrorLines(res.errorsText);
  return null;
}
