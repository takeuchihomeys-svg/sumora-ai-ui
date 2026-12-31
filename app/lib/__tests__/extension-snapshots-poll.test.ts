// app/lib/__tests__/extension-snapshots-poll.test.ts
// 拡張の心拍（GET /api/extension-snapshots?poll=1 → heartbeatAndPoll）の DB の締め切り（EXT_SNAP_POLL_ABORT・既定 all・6秒）の試験。
// 実行: npx tsx app/lib/__tests__/extension-snapshots-poll.test.ts
//
// 2026-12-24 作業員W2（竹内さん「シンガポールにしてたやつ…エラー起きてるはず」・KB 14097f34）:
//   12/23 23:13〜23:57 JST の60秒の時間切れ6回は Supabase 全体の詰まり（移した事ではない）で、心拍の upsert が返らず関数を60秒掴んでいた。
//   本物の supabase-js に作り物の fetch を渡し、締め切りが3本の問い合わせ全部に1つで掛かる事・off は今と同じ事を確かめる（DB に触らない・LLM 0回）。
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import {
  snapPollAbortOn, snapPollBudgetMs, isAbortLikeError, snapPollErrorText, SNAP_POLL_DB_BUDGET_MS,
} from "../extension-snapshots";
import { heartbeatAndPoll, __setSnapAdminForTest } from "../extension-snapshots-server";

let n = 0;
const ok = (cond: unknown, msg: string) => { assert.ok(cond, msg); n++; };
const ID = "3f2b9c1e-8a7d-4c21-9f00-1234567890ab";
const NOW = Date.UTC(2026, 11, 23, 14, 12, 7);

// ── 純関数 ──
ok(SNAP_POLL_DB_BUDGET_MS === 6000 && SNAP_POLL_DB_BUDGET_MS < 8000, "締め切りは 6秒＝拡張の fetch の 8秒より前（その後の答えは誰も受け取らない）");
ok(snapPollAbortOn({}) === true, "既定 all（口が無い所は env の =off だけで止まる）");
ok(snapPollAbortOn({ EXT_SNAP_POLL_ABORT: "off" }) === false, "=off で今の形");
ok(snapPollAbortOn({ EXT_SNAP_POLL_ABORT: " OFF " }) === false, "=off は前後の空白・大文字も同じ");
ok(snapPollBudgetMs(true) === 6000, "on は 6秒");
ok(snapPollBudgetMs(false) === null, "off は締め切りなし");
ok(snapPollBudgetMs(true, 0) === null && snapPollBudgetMs(true, Number.NaN) === null && snapPollBudgetMs(true, -5) === null, "変な値は締め切りなし（0秒で全部切らない）");
ok(snapPollBudgetMs(true, 250) === 250, "値を渡せる");
ok(isAbortLikeError({ message: "TimeoutError: The operation was aborted due to timeout" }), "AbortSignal.timeout の形");
ok(isAbortLikeError({ message: "AbortError: This operation was aborted" }), "abort() の形");
ok(isAbortLikeError({ message: "x", hint: "Request was aborted (timeout or manual cancellation)" }), "postgrest-js の hint の形");
ok(!isAbortLikeError({ message: "TypeError: fetch failed" }), "つながらない（fetch failed）は時間切れにしない");
ok(!isAbortLikeError({ message: "duplicate key value violates unique constraint" }), "DB の誤りは時間切れにしない");
ok(!isAbortLikeError(null) && !isAbortLikeError(undefined) && !isAbortLikeError({}), "空は false");
ok(snapPollErrorText("心拍", { message: "TimeoutError: The operation was aborted due to timeout" }, 6000) === "心拍: 時間切れ（6秒・DB が混んでいる）", "時間切れの文");
ok(snapPollErrorText("答え", { message: "AbortError: x" }, 1500) === "答え: 時間切れ（1.5秒・DB が混んでいる）", "秒は小数1桁");
ok(snapPollErrorText("心拍", { message: "AbortError: x" }, null) === "心拍: AbortError: x", "締め切りなし（off）は今と同じ文");
ok(snapPollErrorText("頼まれ", { message: "boom" }, 6000) === "頼まれ: boom", "時間切れでない誤りは今と同じ文");

// ── 本物の supabase-js に作り物の fetch ──
type Plan = { upsert: Array<"ok" | "hang" | "missing" | number>; requests: "empty" | "one" | "hang" | number; answers: "empty" | "hang" };
type Seen = { method: string; path: string; signal: boolean };
function fakeClient(plan: Plan) {
  const seen: Seen[] = [];
  let upsertCalls = 0;
  const wait = (ms: number, init: RequestInit | undefined, res: () => Response) => new Promise<Response>((resolve, reject) => {
    const s = init?.signal ?? null;
    if (s?.aborted) return reject(s.reason);
    const t = setTimeout(() => resolve(res()), ms);
    s?.addEventListener("abort", () => { clearTimeout(t); reject(s.reason); }, { once: true });
  });
  const hang = (init: RequestInit | undefined) => wait(60_000, init, () => new Response(null, { status: 201 }));
  const json = (v: unknown) => () => new Response(JSON.stringify(v), { status: 200, headers: { "content-type": "application/json" } });
  const f = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? "GET").toUpperCase();
    seen.push({ method, path: url.pathname + url.search, signal: !!init?.signal });
    if (url.pathname.endsWith("/extension_devices") && method === "POST") {
      const step = plan.upsert[Math.min(upsertCalls++, plan.upsert.length - 1)];
      if (step === "hang") return hang(init);
      if (step === "missing") return new Response(JSON.stringify({ code: "PGRST204", message: "Could not find the 'last_search_at' column of 'extension_devices' in the schema cache" }), { status: 400, headers: { "content-type": "application/json" } });
      if (typeof step === "number") return wait(step, init, () => new Response(null, { status: 201 }));
      return new Response(null, { status: 201 });
    }
    if (url.pathname.endsWith("/extension_snapshots") && url.search.includes("kind=eq.request")) {
      const p = plan.requests;
      if (p === "hang") return hang(init);
      if (typeof p === "number") return wait(p, init, json([]));
      return json(p === "one" ? [{ id: 5, created_at: new Date(NOW - 60_000).toISOString(), install_id: null }] : [])();
    }
    if (url.pathname.endsWith("/extension_snapshots") && url.search.includes("kind=eq.result")) {
      if (plan.answers === "hang") return hang(init);
      return json([])();
    }
    return new Response("not found", { status: 404 });
  };
  const sb = createClient("https://example.supabase.co", "service-role-test", { auth: { persistSession: false }, global: { fetch: f as typeof fetch } });
  return { sb, seen };
}
async function run(plan: Plan, opts: { budgetMs?: number | null }, state: Record<string, unknown> = {}) {
  const { sb, seen } = fakeClient(plan);
  __setSnapAdminForTest(sb);
  const t0 = Date.now();
  const guard = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("試験の見張り: 5秒を越えた（締め切りが掛かっていない）")), 5000).unref());
  const r = await Promise.race([heartbeatAndPoll(ID, state, NOW, opts), guard]);
  return { r, seen, ms: Date.now() - t0 };
}

(async () => {
  // 1. 速い時は今と同じ（頼まれ無し）
  {
    const { r, seen } = await run({ upsert: ["ok"], requests: "empty", answers: "empty" }, { budgetMs: 200 });
    ok(r.ok === true && r.requests.length === 0 && !r.error, "速い時は ok・頼まれ無し");
    ok(seen.length === 2 && seen.every((s) => s.signal), "締め切りの合図が2本とも付く");
  }
  // 2. 頼まれ有り→答え無し＝頼まれの id を返す（今と同じ）
  {
    const { r, seen } = await run({ upsert: ["ok"], requests: "one", answers: "empty" }, { budgetMs: 200 });
    ok(r.ok === true && r.requests.join() === "5", "頼まれの id を返す");
    ok(seen.length === 3 && seen.every((s) => s.signal), "3本とも合図が付く");
  }
  // 3. 心拍の upsert が返らない（12/23 夜の形）→ 締め切りで 200 用の error
  {
    const { r, ms } = await run({ upsert: ["hang"], requests: "empty", answers: "empty" }, { budgetMs: 150 });
    ok(r.ok === false && r.error === "心拍: 時間切れ（0.2秒・DB が混んでいる）", `心拍の時間切れの文（${r.error}）`);
    ok(ms < 2000, `締め切りで戻る（${ms}ms）`);
  }
  // 4. 締め切りは3本で1つ（1本ずつだと 120+120 が 180 に収まって通ってしまう）
  {
    const { r } = await run({ upsert: [120], requests: 120, answers: "empty" }, { budgetMs: 180 });
    ok(r.ok === false && (r.error ?? "").startsWith("頼まれ: 時間切れ"), `締め切りは3本で1つ（${r.error}）`);
  }
  // 5. 答えの読みが返らない
  {
    const { r, ms } = await run({ upsert: ["ok"], requests: "one", answers: "hang" }, { budgetMs: 150 });
    ok(r.ok === false && (r.error ?? "").startsWith("答え: 時間切れ") && ms < 2000, `答えの時間切れ（${r.error}）`);
  }
  // 6. 列が無い時の入れ直し（slim）にも締め切りが掛かる
  {
    const { r, seen } = await run({ upsert: ["missing", "hang"], requests: "empty", answers: "empty" }, { budgetMs: 150 }, { lastSearchAt: NOW - 1000 });
    ok(r.ok === false && (r.error ?? "").startsWith("心拍: 時間切れ"), `入れ直しの時間切れ（${r.error}）`);
    ok(seen.filter((s) => s.method === "POST").length === 2 && seen.every((s) => s.signal), "入れ直しにも合図");
  }
  // 7. off（締め切りなし）は今と同じ: 遅くても待つ・合図を付けない
  {
    const { r, seen, ms } = await run({ upsert: [250], requests: "empty", answers: "empty" }, { budgetMs: null });
    ok(r.ok === true && ms >= 200, `off は遅くても待って ok（${ms}ms）`);
    ok(seen.every((s) => !s.signal), "off は合図を付けない（今と同じ問い合わせ）");
  }
  // 8. off の時の DB の誤りの文は今と同じ
  {
    const { r } = await run({ upsert: ["missing"], requests: "empty", answers: "empty" }, { budgetMs: null });
    ok(r.ok === false && (r.error ?? "").startsWith("心拍: Could not find"), `今と同じ誤りの文（${r.error}）`);
  }
  // 9. 呼ぶ側の既定（opts 無し）は段の名簿の読み: 既定 all＝合図あり・env=off＝合図なし
  {
    const prev = process.env.EXT_SNAP_POLL_ABORT;
    delete process.env.EXT_SNAP_POLL_ABORT;
    const a = await run({ upsert: ["ok"], requests: "empty", answers: "empty" }, {});
    ok(a.r.ok === true && a.seen.every((s) => s.signal), "既定（all）は合図あり");
    process.env.EXT_SNAP_POLL_ABORT = "off";
    const b = await run({ upsert: ["ok"], requests: "empty", answers: "empty" }, {});
    ok(b.r.ok === true && b.seen.every((s) => !s.signal), "env=off は合図なし（今と同じ）");
    if (prev === undefined) delete process.env.EXT_SNAP_POLL_ABORT; else process.env.EXT_SNAP_POLL_ABORT = prev;
  }
  // 10. 段の表（switch-stage の口が置かれた後）: 入れ物の外は SWITCH_NO_CTX_TABLE が all の時だけ表の off が効く（本番は 12/08 から all）
  {
    const ss = await import("../switch-stage");
    const ro = await import("../rollout");
    ro.__setRolloutCacheForTest({ at: Date.now(), rows: [{ switch_name: "EXT_SNAP_POLL_ABORT", stage: "off", reason: null, updated_at: null } as never] });
    ok(snapPollAbortOn({}) === true, "SWITCH_NO_CTX_TABLE が無ければ入れ物の外は env だけ（既定 all）");
    ro.__setRolloutCacheForTest({ at: Date.now(), rows: [{ switch_name: "EXT_SNAP_POLL_ABORT", stage: "off", reason: null, updated_at: null }, { switch_name: "SWITCH_NO_CTX_TABLE", stage: "all", reason: null, updated_at: null }] as never });
    ok(snapPollAbortOn({}) === false, "表の off で止まる（夜の見張り・手で戻せる）");
    ok(ss.runWithSwitchStage({ conversationId: null, overrides: [{ switch_name: "EXT_SNAP_POLL_ABORT", stage: "off" } as never], loadedAt: 0, fellBack: false }, () => snapPollAbortOn({})) === false, "入れ物の中でも表の off が効く");
    ok(ss.STAGED_SWITCHES.some((s) => s.name === "EXT_SNAP_POLL_ABORT" && s.defaultStage.kind === "all"), "段の名簿に既定 all で載っている");
    ro.__setRolloutCacheForTest(null);
  }
  __setSnapAdminForTest(null);
  console.log(`extension-snapshots-poll ok ${n}`);
})().catch((e) => { console.error(e); process.exit(1); });
