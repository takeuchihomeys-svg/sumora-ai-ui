// scripts/lib/child-timeout.ts — 子の実行を上限の時間で切る（Windows は木ごと taskkill）・2026-12-05 作業員A
//
// 2026-12-04 夜の見積の組（a-estmulti-1204-p2・p2-r）: brain-exam の「前（main）」の子（下見＝AI を呼ばない・EXAM_INPUT_DIFF=plan）を
//   spawnSync（上限なし）で待っていた＝子が戻らないと、親が試験の係の1本の上限（40分）まで止まり、他の組も巻き込んだ。
//   子は上限で木ごと切り、失敗（取れた問題だけ取り置く）として返す。上限: 下見 EXAM_MAIN_PLAN_TIMEOUT_MIN（既定 10分）・回す EXAM_MAIN_RUN_TIMEOUT_MIN（既定 30分）
import { spawn, execFileSync } from "node:child_process";

export type ChildResult = { status: number | null; timedOut: boolean; ms: number };

/** 上限（分）を env から（空・不正は既定・0 は上限なし） */
export function childTimeoutMs(mode: "plan" | "run", env: Record<string, string | undefined> = process.env): number | null {
  const raw = String((mode === "plan" ? env.EXAM_MAIN_PLAN_TIMEOUT_MIN : env.EXAM_MAIN_RUN_TIMEOUT_MIN) ?? "").trim();
  const def = mode === "plan" ? 10 : 30;
  const n = raw === "" ? def : Number(raw);
  if (!Number.isFinite(n) || n < 0) return def * 60_000;
  return n === 0 ? null : n * 60_000;
}

function killTree(pid: number | undefined): void {
  if (!pid) return;
  try {
    if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-pid, "SIGKILL");
  } catch { /* もう終わった */ }
}

/** 子を回して終わりを待つ。上限を過ぎたら木ごと切って timedOut=true で返す（投げない） */
export function runChildWithTimeout(command: string, args: string[], opts: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number | null; shell?: boolean }): Promise<ChildResult> {
  const t0 = Date.now();
  return new Promise((resolve) => {
    let timedOut = false;
    const child = spawn(command, args, { cwd: opts.cwd, env: opts.env, stdio: "inherit", shell: opts.shell ?? false, detached: process.platform !== "win32" });
    const timer = opts.timeoutMs != null ? setTimeout(() => { timedOut = true; killTree(child.pid); }, opts.timeoutMs) : null;
    const done = (status: number | null) => { if (timer) clearTimeout(timer); resolve({ status, timedOut, ms: Date.now() - t0 }); };
    child.on("close", (code) => done(code));
    child.on("error", () => done(null));
  });
}
