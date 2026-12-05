// npx tsx scripts/lib/__tests__/child-timeout.test.ts
// 2026-12-05 作業員A: brain-exam の「前（main）」の子を上限で切る（12/04 夜の40分の止まり）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runChildWithTimeout, childTimeoutMs } from "../child-timeout";

let ok = 0, ng = 0;
async function t(name: string, f: () => unknown | Promise<unknown>) { try { if ((await f()) === false) throw new Error("false"); ok++; } catch (e) { ng++; console.log("NG", name, e instanceof Error ? e.message : e); } }
(async () => {
  await t("上限: 下見 10分・回す 30分・env で替える・0 は上限なし・不正は既定", () => childTimeoutMs("plan", {}) === 600_000 && childTimeoutMs("run", {}) === 1_800_000 && childTimeoutMs("plan", { EXAM_MAIN_PLAN_TIMEOUT_MIN: "2" }) === 120_000 && childTimeoutMs("run", { EXAM_MAIN_RUN_TIMEOUT_MIN: "0" }) === null && childTimeoutMs("plan", { EXAM_MAIN_PLAN_TIMEOUT_MIN: "x" }) === 600_000);
  await t("戻らない子は上限で切って timedOut（投げない）", async () => { const r = await runChildWithTimeout(process.execPath, ["-e", "setTimeout(()=>{},60000)"], { cwd: process.cwd(), env: process.env, timeoutMs: 800 }); return r.timedOut && r.ms < 10_000; });
  await t("終わる子は終わりの番号のまま", async () => { const r = await runChildWithTimeout(process.execPath, ["-e", "process.exit(3)"], { cwd: process.cwd(), env: process.env, timeoutMs: 10_000 }); return !r.timedOut && r.status === 3; });
  const src = readFileSync(join(__dirname, "..", "..", "brain-exam.ts"), "utf8");
  await t("配線: 前（main）の子は上限つきで回す", () => src.includes("ct.runChildWithTimeout(\"npx\"") && src.includes("timeoutMs: ct.childTimeoutMs(mode)"));
  console.log(`child-timeout: ${ok} OK / ${ng} NG`);
  if (ng) process.exit(1);
})();
