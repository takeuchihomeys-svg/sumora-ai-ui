// 段の表の読みの fetch failed の元（error.cause）と写しの印を1回だけ残す（統括役の決め E・台帳 #1473 の続き・2026-12-23 作業員W1・記録だけ）
//   実行: npx tsx app/lib/__tests__/rollout-read-cause.test.ts
import assert from "node:assert/strict";
import { fetchFailedCause, readCauseLine, readTableRetryOnFetchFailed, ROLLOUT_COPY_ID } from "../rollout";

let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };

// 元の読み取り: 投げられた TypeError の cause（undici）
const thrown = Object.assign(new TypeError("fetch failed"), { cause: { name: "SocketError", message: "other side closed", code: "UND_ERR_SOCKET" } });
ok(fetchFailedCause(thrown) === "SocketError: other side closed (UND_ERR_SOCKET)", "投げられた誤りの cause を読む");
// postgrest の返りの error（details に「Caused by:」）
const returned = { message: "TypeError: fetch failed", details: "TypeError: fetch failed\n\nCaused by: Error: connect ECONNRESET 1.2.3.4:443 (ECONNRESET)\nError: connect ECONNRESET\n    at x", hint: "", code: "" };
ok(fetchFailedCause(returned) === "Error: connect ECONNRESET 1.2.3.4:443 (ECONNRESET)", "返りの details の Caused by を読む");
ok(fetchFailedCause({ message: "TypeError: fetch failed", details: "TypeError: fetch failed\n    at y" }) === "", "元が無ければ空");
ok(fetchFailedCause(null) === "" && fetchFailedCause("fetch failed") === "", "物でない誤りは空");
ok(fetchFailedCause({ cause: "  socket\nhang up " }) === "socket hang up", "文の cause は空白を詰める");
ok(fetchFailedCause({ cause: { name: "E", message: "x".repeat(400) } }).length === 160, "長い元は160字で切る");

// 1行の形
ok(/^[0-9a-z]{1,4}$/.test(ROLLOUT_COPY_ID), "写しの印は4字まで");
const line = readCauseLine(returned, 2, Date.now() + 1234);
ok(line.startsWith(`[switch-stage:no-ctx] read-cause copy=${ROLLOUT_COPY_ID} up_ms=`) && line.includes(" try=2 ") && line.endsWith("cause=Error: connect ECONNRESET 1.2.3.4:443 (ECONNRESET)"), "read-cause の1行の形");
ok(readCauseLine({ message: "TypeError: fetch failed" }, 1).endsWith("cause=unknown"), "元が分からない時は unknown");

async function main() {
  // 動きは今と同じ（読み直しの答え）＋本番だけ1つの写しで1回目・2回目を最初の1回だけ出す
  const warns: string[] = [];
  const orig = console.warn;
  console.warn = (...a: unknown[]) => { warns.push(a.map(String).join(" ")); };
  const prevVercel = process.env.VERCEL;
  try {
    process.env.VERCEL = "1";
    const failTwice = async () => { throw thrown; };
    const r1 = await readTableRetryOnFetchFailed(failTwice, 0, async () => undefined);
    ok(r1.rows === null && r1.retried && r1.thrown, "2回とも落ちた時の答えは今と同じ");
    const causes1 = warns.filter((w) => w.includes("read-cause"));
    ok(causes1.length === 2 && causes1[0].includes("try=1") && causes1[1].includes("try=2") && causes1[0].includes("UND_ERR_SOCKET"), "1回目・2回目の元を1行ずつ出す");
    ok(warns.some((w) => w.includes("read-retry ok=") && w.endsWith(`copy=${ROLLOUT_COPY_ID}`)), "read-retry の行の末尾に写しの印");
    let k = 0;
    const failOnce = async () => (k++ === 0 ? { data: null, error: returned } : { data: [{ switch_name: "X", stage: "all" }], error: null });
    const r2 = await readTableRetryOnFetchFailed(failOnce, 0, async () => undefined);
    ok(!!r2.rows && r2.rows.length === 1 && r2.retried, "2回目で読めた時の答えは今と同じ");
    ok(warns.filter((w) => w.includes("read-cause")).length === 2, "同じ写しでは2度目から出さない（1回だけ）");
    // ほかの誤り（権限など）は元を出さない・読み直さない（今と同じ）
    const before = warns.length;
    const perm = await readTableRetryOnFetchFailed(async () => ({ data: null, error: { message: "permission denied" } }), 0, async () => undefined);
    ok(perm.rows === null && !perm.retried && warns.slice(before).every((w) => !w.includes("read-cause")), "fetch failed でない誤りは今と同じ（元は出さない）");
  } finally {
    console.warn = orig;
    if (prevVercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = prevVercel;
  }
  console.log(`rollout-read-cause: ${n} OK`);
}
main().catch((e) => { console.error(e); process.exit(1); });
