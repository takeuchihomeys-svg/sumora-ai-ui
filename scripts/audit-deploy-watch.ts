// scripts/audit-deploy-watch.ts — 出しの見張り（作業員L・2026-12-02・LLM 0・DB 0・晩の費用0の仕事と朝の1枚）
//   本番の一番新しい出し（vercel ls --prod --format=json の先頭）の state と githubCommitSha を origin/main と比べる。純関数は scripts/lib/deploy-watch.ts。
//   書く: <exam-cache>/deploy-watch.json（at・warn・morning）。⚠ の時は朝の1枚の一番上（morning-cache-lines）
//   実行: npx tsx scripts/audit-deploy-watch.ts [--repo=<.vercel のある倉庫の根>] [--write]
import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deployWatchLine, type ProdDeploy } from "./lib/deploy-watch";
import { examCacheRoot } from "./lib/llm-cassette";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
// .vercel（project.json）は倉庫の根にだけある＝作業ツリーから流しても根で vercel を呼ぶ
const REPO = arg("repo", "C:/Users/竹内 悠馬/sumora-ai-ui");
const sh = (cmd: string, args: string[], timeout = 60_000) => execFileSync(cmd, args, { cwd: REPO, encoding: "utf8", timeout, stdio: ["ignore", "pipe", "ignore"], shell: process.platform === "win32" && cmd === "vercel" });

let prod: ProdDeploy | null = null;
try {
  if (!existsSync(join(REPO, ".vercel", "project.json"))) throw new Error("no .vercel");
  const j = JSON.parse(sh("vercel", ["ls", "--prod", "--format=json"], 90_000)) as { deployments?: Array<{ state?: string; createdAt?: number; meta?: { githubCommitSha?: string } }> };
  const d = (j.deployments ?? []).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))[0];
  if (d) prod = { state: String(d.state ?? "?"), sha: d.meta?.githubCommitSha ?? null, createdAt: Number(d.createdAt ?? 0) };
} catch { prod = null; }

let mainSha: string | null = null, behind: number | null = null, oldestUndeployedAt: number | null = null;
try {
  try { sh("git", ["fetch", "origin", "main", "--quiet"], 60_000); } catch { /* 取れなければ手元の origin/main */ }
  mainSha = sh("git", ["rev-parse", "origin/main"]).trim();
  if (prod?.sha) {
    behind = Number(sh("git", ["rev-list", "--count", `${prod.sha}..origin/main`]).trim());
    if (behind > 0) { const ts = sh("git", ["log", "--format=%ct", "--reverse", `${prod.sha}..origin/main`]).split("\n").filter(Boolean)[0]; oldestUndeployedAt = ts ? Number(ts) * 1000 : null; }
  }
} catch { /* git が読めない */ }

const r = deployWatchLine({ prod, mainSha, behind, oldestUndeployedAt, nowMs: Date.now() });
console.log(r.line);
if (process.argv.includes("--write")) writeFileSync(join(examCacheRoot(), "deploy-watch.json"), JSON.stringify({ at: new Date().toISOString(), prod, mainSha, behind, oldestUndeployedAt, warn: r.warn, morning: r.line }, null, 1));
