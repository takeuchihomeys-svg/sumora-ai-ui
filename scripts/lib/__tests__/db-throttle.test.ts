// scripts/lib/__tests__/db-throttle.test.ts — 手元の DB の読みの毎秒の上限・数え・同じ読みの繰り返し（2026-12-24 作業員W2・台帳 #1631）
// 実行: npx tsx scripts/lib/__tests__/db-throttle.test.ts（LLM も DB も使わない・fetch は差し替え）
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tableOfUrl, rpsOf, createGcra, shareOf, jstHourKey, jstMinKey, nightKeyOf, sumRecent, requestShapeOf, machineRecent, paceMachine, installDbThrottle, preloadEnvOf, DEFAULT_RPS, PACE_WINDOW_MS, PACE_HOUR_WINDOW_MS, PACE_HOUR_LINE, KEEP_MIN, hourCapOf, expectedReadsOf, paceWhyOf } from "../db-throttle.cjs";
import { readFileSync } from "node:fs";
import { lastNightKeyOf, nightWindowHours, nightDbReadsOf, nightDbReadsLine, nightDbReadsRow, nightDbReadsVerdict, readDbReadLines, DB_READS_HOUR_LINE } from "../db-reads-night";
import type { DbReadLine } from "../db-throttle.cjs";

let n = 0;
const t = (name: string, ok: boolean, detail = "") => { assert.ok(ok, `${name}${detail ? `\n   ${detail}` : ""}`); n++; };
const MARK = Symbol.for("sumora.dbThrottle");
const H = "abc.supabase.co";

// ─── 宛先と上限 ───
t("表: /rest/v1/<表>", tableOfUrl(`https://${H}/rest/v1/messages?select=id`, H) === "messages");
t("表: RPC は rpc/<関数>", tableOfUrl(`https://${H}/rest/v1/rpc/match_conductor_focus`, H) === "rpc/match_conductor_focus");
t("表: auth は auth", tableOfUrl(`https://${H}/auth/v1/token`, H) === "auth");
t("表: ほかの宛先（LLM）は数えない", tableOfUrl("https://api.deepseek.com/chat/completions", H) === null);
t("表: 壊れた URL は数えない", tableOfUrl("not a url", H) === null);
t("上限: 既定は区切りで 6／秒・1本ごとには待たせない", JSON.stringify(rpsOf({})) === JSON.stringify({ rps: DEFAULT_RPS, reqRps: 0, burst: 0 }) && DEFAULT_RPS === 6 && PACE_WINDOW_MS === 300_000);
// 2026-12-26 統括役（#1821）: 区切りで直近1時間も見る
t("1時間: 窓は60分・分ごとの数も60分残す・線は db-reads-night の DB_READS_HOUR_LINE と同じ", PACE_HOUR_WINDOW_MS === 3_600_000 && KEEP_MIN === 60 && PACE_HOUR_LINE === DB_READS_HOUR_LINE);
t("1時間の上限: 既定 6／秒は min(21,600, 22,000)−1,800＝19,800（線の内に区切りの間の分を残す）", hourCapOf({}, 6) === 19_800);
t("1時間の上限: 速い rps でも線 22,000 で頭打ち（10／秒→22,000−3,000）・1／秒は 3,300", hourCapOf({}, 10) === 19_000 && hourCapOf({}, 1) === 3_300);
t("1時間の上限: EXAM_DB_HOUR_PACE=off と rps 0 は見ない（0）", hourCapOf({ EXAM_DB_HOUR_PACE: "off" }, 6) === 0 && hourCapOf({ EXAM_DB_HOUR_PACE: " OFF " }, 6) === 0 && hourCapOf({}, 0) === 0);
t("訳の文: 5分の窓", paceWhyOf({ waitedMs: 15_000, before: 1900, cap: 1800, capped: false, by: "min5" }) === "手元の全部の直近5分 1900本 ≧ 1800本");
t("訳の文: 直近1時間・打ち切り", paceWhyOf({ waitedMs: 600_000, before: 10, cap: 1800, capped: true, hourBefore: 18000, hourCap: 19800, reserve: 2237, by: "hour" }) === "手元の全部の直近1時間 18000本＋次の見込み 2237本 ≧ 19800本・最長10分で打ち切り");
t("上限: EXAM_DB_REQ_RPS=2 は1本ごとに 2／秒（まとめて最低 5本）", JSON.stringify(rpsOf({ EXAM_DB_REQ_RPS: "2" })) === JSON.stringify({ rps: 6, reqRps: 2, burst: 5 }));
t("上限: EXAM_DB_RPS=0／off は区切りで待たせない（数えるだけ）", rpsOf({ EXAM_DB_RPS: "0" })?.rps === 0 && rpsOf({ EXAM_DB_RPS: "off" })?.rps === 0 && rpsOf({ EXAM_DB_RPS: "x" })?.rps === 0);
t("上限: EXAM_DB_THROTTLE=off は包まない", rpsOf({ EXAM_DB_THROTTLE: "off" }) === null);
t("上限: EXAM_DB_BURST で続けて通す本数", rpsOf({ EXAM_DB_REQ_RPS: "4", EXAM_DB_BURST: "3" })?.burst === 3);
{
  const g = createGcra(3);
  const w = [0, 0, 0, 0, 0].map(() => g.take(1000, 2));
  t("待ち: まとめて3本は待たず、その後は 0.5秒ずつ", JSON.stringify(w) === JSON.stringify([0, 0, 0, 500, 1000]), JSON.stringify(w));
  t("待ち: 時間が空けばまた通る", g.take(10_000, 2) === 0);
  t("待ち: rps 0 は待たない", createGcra(1).take(0, 0) === 0);
}
t("割る: 3つの処理で読めば 1つは 2／秒", shareOf(6, 3) === 2 && shareOf(6, 0) === 6 && shareOf(0, 3) === 0);
t("時の鍵: JST の時（UTC 14:30 は 23時）", jstHourKey(Date.parse("2026-12-23T14:30:00Z")) === "2026-12-23T23");
t("分の鍵: JST の分", jstMinKey(Date.parse("2026-12-23T14:05:59Z")) === "2026-12-23T23:05");
t("直近の数: 窓の頭の分から入れる・古い分と壊れた値は入れない", sumRecent({ "2026-12-24T23:00": 5, "2026-12-24T23:04": 7, "2026-12-24T22:58": 100, "2026-12-24T23:03": Number.NaN }, Date.parse("2026-12-24T14:05:30Z"), 300_000) === 12 && sumRecent(null, 0, 1) === 0);
t("晩の日: 翌 2時は前の日の晩", nightKeyOf(Date.parse("2026-12-24T17:00:00Z")) === "2026-12-24" && nightKeyOf(Date.parse("2026-12-24T02:00:00Z")) === "2026-12-23");

// ─── 要求の形 ───
{
  const get = requestShapeOf(`https://${H}/rest/v1/conversations?id=eq.1`, { method: "GET", headers: { Accept: "application/json" } }, H);
  t("形: GET は読み・控えの鍵あり", !!get && !get.write && !!get.memoKey);
  const rpcRead = requestShapeOf(`https://${H}/rest/v1/rpc/match_templates`, { method: "POST", body: "{}" }, H);
  t("形: match_ の RPC は読み（控えを捨てない）", !!rpcRead && !rpcRead.write && !rpcRead.flush && rpcRead.memoKey === null);
  const log = requestShapeOf(`https://${H}/rest/v1/llm_usage_logs`, { method: "POST" }, H);
  t("形: 記録だけの表への書きは控えを捨てない", !!log && log.write && !log.flush);
  const patch = requestShapeOf(`https://${H}/rest/v1/conversations?id=eq.1`, { method: "PATCH" }, H);
  t("形: 会話の書きは控えを全部捨てる", !!patch && patch.write && patch.flush);
  const rpcOther = requestShapeOf(`https://${H}/rest/v1/rpc/exam_reset`, { method: "POST" }, H);
  t("形: ほかの RPC は書きとして控えを捨てる", !!rpcOther && rpcOther.write && rpcOther.flush);
  const h1 = requestShapeOf(`https://${H}/rest/v1/messages`, { method: "GET", headers: { Prefer: "count=exact" } }, H)!.memoKey;
  const h2 = requestShapeOf(`https://${H}/rest/v1/messages`, { method: "GET", headers: { Accept: "application/vnd.pgrst.object+json" } }, H)!.memoKey;
  t("形: 読み方の頭（Prefer・Accept）が違えば別の読み", h1 !== h2);
}

// ─── 係が子に渡す env ───
{
  const f = "C:/Users/竹内 悠馬/x/db-throttle.cjs";
  const e = preloadEnvOf({ NODE_OPTIONS: "--max-old-space-size=4096" }, f, "D:/cache/db-reads", () => true);
  t("子の env: NODE_OPTIONS に引用符つきで足す（空白のある道）", e.NODE_OPTIONS === `--max-old-space-size=4096 --require "${f}"` && e.EXAM_DB_THROTTLE_AUTO === "1" && e.EXAM_DB_THROTTLE_DIR === "D:/cache/db-reads", JSON.stringify(e));
  const again = preloadEnvOf({ NODE_OPTIONS: e.NODE_OPTIONS }, f, "D:/cache/db-reads", () => true);
  t("子の env: 既に入っていれば足さない", again.NODE_OPTIONS === undefined && again.EXAM_DB_THROTTLE_AUTO === "1");
  t("子の env: EXAM_DB_THROTTLE=off は何も渡さない", Object.keys(preloadEnvOf({ EXAM_DB_THROTTLE: "off" }, f, "d", () => true)).length === 0);
  t("子の env: file が無ければ何も渡さない", Object.keys(preloadEnvOf({}, f, "d", () => false)).length === 0);
  t("子の env: \\ の道は / に", preloadEnvOf({}, "C:\\a b\\db-throttle.cjs", "d", () => true).NODE_OPTIONS === `--require "C:/a b/db-throttle.cjs"`);
}

// ─── 包み（fetch を差し替えて数える） ───
async function withStub(env: Record<string, string>, body: (o: { calls: string[]; slept: number[]; clock: { t: number }; api: ReturnType<typeof installDbThrottle> }) => Promise<void>) {
  const g = globalThis as unknown as Record<string | symbol, unknown>;
  const realFetch = globalThis.fetch;
  delete g[MARK];
  const calls: string[] = [], slept: number[] = [], clock = { t: Date.parse("2026-12-24T14:00:00Z") };
  globalThis.fetch = (async (input: unknown, init?: { method?: string }) => { calls.push(`${init?.method ?? "GET"} ${String(input)}`); return new Response(JSON.stringify({ n: calls.length }), { status: 200, headers: { "content-type": "application/json" } }); }) as typeof fetch;
  try {
    const api = installDbThrottle({ env: { NEXT_PUBLIC_SUPABASE_URL: `https://${H}`, ...env }, now: () => clock.t, sleep: async (ms) => { slept.push(ms); clock.t += ms; } });
    await body({ calls, slept, clock, api });
  } finally { globalThis.fetch = realFetch; delete g[MARK]; }
}
const U = `https://${H}/rest/v1/conversations?id=eq.x`;
(async () => {
  await withStub({ EXAM_DB_REQ_RPS: "2", EXAM_DB_BURST: "2" }, async ({ calls, slept, clock, api }) => {
    t("包み: 包んだ", !!api);
    for (let i = 0; i < 4; i++) await fetch(U);
    t("包み: 2／秒・まとめて2本 → 3本目から 0.5秒ずつ待つ", JSON.stringify(slept) === JSON.stringify([500, 500]), JSON.stringify(slept));
    t("包み: 既定（数えるだけ）は毎回本当に読む", calls.length === 4);
    t("包み: 30秒以内の同じ読みを数える（4本のうち3本）", api!.stats().dup === 3, JSON.stringify(api!.stats()));
    await fetch(`https://${H}/rest/v1/llm_usage_logs`, { method: "POST", body: "{}" });
    await fetch(U);
    t("包み: 記録だけの表への書きの後も同じ読みと数える", api!.stats().dup === 4);
    await fetch(U, { method: "PATCH", body: "{}" });
    await fetch(U);
    t("包み: 会話の書きの後は同じ読みと数えない", api!.stats().dup === 4);
    clock.t += 31_000;
    await fetch(U);
    t("包み: 30秒より後は同じ読みと数えない", api!.stats().dup === 4);
    await fetch("https://api.deepseek.com/chat/completions", { method: "POST" });
    const s = api!.stats();
    t("包み: LLM は数えない・待たせない", s.total === 9 && calls.length === 10, JSON.stringify(s));
    t("包み: 書きの数・表ごとの数", s.writes === 2 && s.byTable.conversations === 8 && s.byTable.llm_usage_logs === 1, JSON.stringify(s));
    t("包み: 1時間ごとの数（JST 23時）", s.byHour["2026-12-24T23"] === 9, JSON.stringify(s.byHour));
    const again = installDbThrottle({ env: { NEXT_PUBLIC_SUPABASE_URL: `https://${H}` } });
    t("包み: 2回目は同じ口を返す（二重に包まない）", again === api);
    const l = api!.line();
    t("数えの行: 本文・問い合わせを持たない（数だけ）", !JSON.stringify(l).includes("id=eq.x") && l.total === 9 && l.night === "2026-12-24");
  });
  await withStub({ EXAM_DB_RPS: "0", EXAM_DB_READ_MEMO: "on" }, async ({ calls, slept, api }) => {
    const a = await (await fetch(U)).json() as { n: number };
    const b = await (await fetch(U)).json() as { n: number };
    t("控え on: 2本目は控えから返す（本当に読むのは1回）", calls.length === 1 && a.n === 1 && b.n === 1 && api!.stats().memoHit === 1, JSON.stringify({ calls: calls.length, a, b }));
    await fetch(U, { method: "PATCH", body: "{}" });
    const c = await (await fetch(U)).json() as { n: number };
    t("控え on: 書きの後は読み直す", c.n === 3 && calls.length === 3);
    t("控え on: rps 0 は待たない", slept.length === 0);
  });
  await withStub({ EXAM_DB_THROTTLE: "off" }, async ({ api }) => { t("止める: EXAM_DB_THROTTLE=off は包まない", api === null); });
  await withStub({}, async ({ calls, slept, api }) => {
    for (let i = 0; i < 40; i++) await fetch(`${U}${i}`);
    t("既定: 1本ごとには待たせない（40本続けても待ちなし）", slept.length === 0 && calls.length === 40 && api!.stats().byMin["2026-12-24T23:00"] === 40, JSON.stringify(slept));
  });
  await withStub({ EXAM_DB_REQ_RPS: "1", EXAM_DB_BURST: "1" }, async ({ slept, api }) => {
    api!.noRequestWaits();
    for (let i = 0; i < 5; i++) await fetch(U);
    t("noRequestWaits: EXAM_DB_REQ_RPS があっても待たせない（brain-exam）", slept.length === 0 && api!.line().reqRps === 0);
  });

  // ─── 区切りの待ち ───
  {
    const dir = mkdtempSync(join(tmpdir(), "w2-pace-"));
    try {
      const { writeFileSync, mkdirSync, existsSync } = await import("node:fs");
      const now = Date.parse("2026-12-24T14:05:00Z"); // JST 23:05
      mkdirSync(join(dir, "active"), { recursive: true });
      writeFileSync(join(dir, "active", "77.json"), JSON.stringify({ pid: 77, at: new Date(now - 10_000).toISOString(), byMin: { "2026-12-24T23:04": 100, "2026-12-24T22:50": 999 } }));
      writeFileSync(join(dir, "active", "78.json"), JSON.stringify({ pid: 78, at: new Date(now - 7 * 3600_000).toISOString(), byMin: { "2026-12-24T23:04": 5000 } }));
      writeFileSync(join(dir, "active", "79.json"), "{書きかけ");
      const old = { v: 1, pid: 50, end: new Date(now - 20 * 60_000).toISOString(), byMin: { "2026-12-24T23:04": 7000 } };
      const recent = { v: 1, pid: 51, end: new Date(now - 60_000).toISOString(), byMin: { "2026-12-24T23:01": 40, "2026-12-24T22:40": 500 } };
      writeFileSync(join(dir, "2026-12-24.jsonl"), [old, recent].map((x) => JSON.stringify(x)).join("\n") + "\n");
      const got = machineRecent(dir, now, 300_000, { pid: 9, byMin: { "2026-12-24T23:05": 3 } });
      t("手元の全部: 今の印＋窓の内に終わった行＋自分（古い分・古い行・6時間より古い印は入れない）", got === 143, String(got));
      t("手元の全部: 6時間より古い印は消す", !existsSync(join(dir, "active", "78.json")));
      t("手元の全部: 置き場が無ければ自分だけ", machineRecent(join(dir, "none"), now, 300_000, { pid: 9, byMin: { "2026-12-24T23:05": 3 } }) === 3 && machineRecent(null, now, 300_000, null) === 0);
      // 係の区切り（自分の数なし）: 直近5分 140本・1／秒なら 300本未満＝待たない
      const clock = { t: now }, slept: number[] = [];
      const sl = async (ms: number) => { slept.push(ms); clock.t += ms; };
      const r0 = await paceMachine({ dir, rps: 1, now: () => clock.t, sleep: sl });
      t("区切り: 線の内は待たない", r0.waitedMs === 0 && r0.cap === 300 && r0.before === 140 && slept.length === 0, JSON.stringify(r0));
      const r1 = await paceMachine({ dir, rps: 0.4, now: () => clock.t, sleep: sl });
      t("区切り: 線（0.4／秒＝120本）以上なら、窓から外れるまで15秒ずつ待つ", r1.waitedMs > 0 && r1.waitedMs % 15_000 === 0 && !r1.capped && r1.before === 140, JSON.stringify(r1));
      clock.t = now; slept.length = 0;
      const r2 = await paceMachine({ dir, rps: 0.1, now: () => clock.t, sleep: sl, maxWaitMs: 30_000 });
      t("区切り: 最長で打ち切る（capped）", r2.capped && r2.waitedMs === 30_000 && slept.length === 2, JSON.stringify(r2));
      // 2026-12-26 統括役（#1821）: 直近1時間（22:05〜）＝今の印 1,099＋窓の内に終わった行 540＋7,000＝8,639（5分の窓は 140 のまま）
      t("1時間: 手元の全部の直近60分を足す（終わった行も60分の内なら入れる）", machineRecent(dir, now, 3_600_000, null) === 8639, String(machineRecent(dir, now, 3_600_000, null)));
      clock.t = now; slept.length = 0;
      const h0 = await paceMachine({ dir, rps: 1, now: () => clock.t, sleep: sl, hourCap: 9000 });
      t("1時間: 直近1時間＋見込みが上限の内なら待たない（by は null）", h0.waitedMs === 0 && h0.hourBefore === 8639 && h0.hourCap === 9000 && h0.by === null && slept.length === 0, JSON.stringify(h0));
      const h1 = await paceMachine({ dir, rps: 1, now: () => clock.t, sleep: sl, hourCap: 9000, hourReserve: 500, maxWaitMs: 3_600_000 });
      // 8,639＋500 ≧ 9,000 → 22:40 の 500本が60分の窓から外れる 23:41 まで待つ（36分＝15秒×144）
      t("1時間: 直近1時間＋次の見込みが上限以上なら、窓から外れるまで待つ（5分の窓は線の内でも）", h1.waitedMs === 36 * 60_000 && !h1.capped && h1.by === "hour" && h1.reserve === 500 && h1.before === 140, JSON.stringify(h1));
      clock.t = now; slept.length = 0;
      const h2 = await paceMachine({ dir, rps: 1, now: () => clock.t, sleep: sl, hourCap: 9000, hourReserve: 99_999, maxWaitMs: 30_000 });
      t("1時間: 見込みは上限の半分まで（大きな台本が窓の空くまで待ち続けない）・最長で打ち切る", h2.reserve === 4500 && h2.capped && h2.waitedMs === 30_000 && h2.by === "hour", JSON.stringify(h2));
      clock.t = now; slept.length = 0;
      const h3 = await paceMachine({ dir, rps: 1, now: () => clock.t, sleep: sl, hourReserve: 99_999 });
      t("1時間: hourCap を渡さなければ今まで通り（5分の窓だけ・見込みも足さない）", h3.waitedMs === 0 && h3.hourCap === 0 && h3.reserve === 0 && h3.hourBefore === 0, JSON.stringify(h3));
      t("区切り: rps 0 は見ない", (await paceMachine({ dir, rps: 0 })).cap === 0);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  {
    const dir = mkdtempSync(join(tmpdir(), "w2-pace2-"));
    try {
      await withStub({ EXAM_DB_RPS: "1", EXAM_DB_THROTTLE_DIR: dir }, async ({ slept, clock, api }) => {
        for (let i = 0; i < 301; i++) await fetch(`${U}${i}`);
        const r = await api!.pace();
        // 23:00 の 301本は、窓の頭が 23:01 になる 23:06 まで数える＝360秒待つ（15秒×24）・その後 3秒あけて次を通す
        t("回の頭: 自分の直近5分が 300本以上 → 下がるまで待つ・待った後は3秒あける", r.waitedMs === 360_000 && slept.at(-1) === 3000 && api!.stats().paceWaited === 1 && api!.stats().paceWaitedMs === 360_000, JSON.stringify({ r, n: slept.length, last: slept.at(-1) }));
        const r2 = await api!.pace();
        t("回の頭: 下がった後は待たない", r2.waitedMs === 0 && api!.stats().paces === 2);
        t("回の頭: 1本ごとには待たせていない", api!.stats().waitedMs === 0);
        void clock;
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
      // 包みの終わりの1行（exit）が置き場を作り直す＝その後に消す（exit の手は足した順に動く）
      process.on("exit", () => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* */ } });
    }
  }

  // ─── 2026-12-26 統括役（#1821）: 回の頭も直近1時間を見る・分ごとの数は60分残す・次の仕事の見込み・係の配線 ───
  {
    const dir = mkdtempSync(join(tmpdir(), "c1821-pace-"));
    try {
      const { writeFileSync, mkdirSync } = await import("node:fs");
      mkdirSync(join(dir, "active"), { recursive: true });
      // ほかの処理（brain-exam の別のレーン）: 22:01〜22:30 に毎分 120本＝3,600本・直近5分は 0本（withStub の時計は JST 23:00）
      const byMin: Record<string, number> = {};
      for (let m = 1; m <= 30; m++) byMin[`2026-12-24T22:${String(m).padStart(2, "0")}`] = 120;
      writeFileSync(join(dir, "active", "4242.json"), JSON.stringify({ pid: 4242, at: new Date(Date.parse("2026-12-24T14:00:00Z") - 10_000).toISOString(), byMin }));
      await withStub({ EXAM_DB_RPS: "1", EXAM_DB_THROTTLE_DIR: dir }, async ({ slept, api }) => {
        const r = await api!.pace();
        // 1／秒の1時間の上限 3,300・直近1時間 3,600 → 22:01〜22:03 が外れる 23:04 まで（4分）待つ・その後 3秒あける
        t("回の頭: 直近5分が線の内でも、直近1時間が上限以上なら待つ（見込みは足さない）", r.by === "hour" && r.waitedMs === 240_000 && !r.capped && r.hourCap === 3300 && r.reserve === 0 && slept.at(-1) === 3000, JSON.stringify(r));
      });
      await withStub({ EXAM_DB_RPS: "1", EXAM_DB_THROTTLE_DIR: dir, EXAM_DB_HOUR_PACE: "off" }, async ({ slept, api }) => {
        const r = await api!.pace();
        t("回の頭: EXAM_DB_HOUR_PACE=off なら今まで通り（直近1時間は見ない）", r.waitedMs === 0 && r.hourCap === 0 && slept.length === 0, JSON.stringify(r));
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
      process.on("exit", () => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* */ } });
    }
  }
  await withStub({}, async ({ clock, api }) => {
    await fetch(U); clock.t += 30 * 60_000; await fetch(`${U}2`);
    const bm = api!.line().byMin ?? {};
    t("分ごとの数: 30分前の分も行に残る（60分・12/26 までは10分で消えた）", bm["2026-12-24T23:00"] === 1 && bm["2026-12-24T23:30"] === 1, JSON.stringify(bm));
    clock.t += 61 * 60_000; await fetch(`${U}3`);
    const bm2 = api!.line().byMin ?? {};
    t("分ごとの数: 60分より古い分は捨てる", !("2026-12-24T23:00" in bm2) && !("2026-12-24T23:30" in bm2) && bm2["2026-12-25T00:31"] === 1, JSON.stringify(bm2));
  });
  {
    const dir = mkdtempSync(join(tmpdir(), "c1821-exp-"));
    try {
      const { writeFileSync } = await import("node:fs");
      const now = Date.parse("2026-12-26T13:30:00Z"); // JST 12/26 22:30＝晩 2026-12-26
      const L = (o: Record<string, unknown>) => JSON.stringify({ v: 1, pid: 1, ...o });
      writeFileSync(join(dir, "2026-12-26.jsonl"), [L({ script: "fit-loop.ts", total: 628 }), "{書きかけ"].join("\n") + "\n");
      writeFileSync(join(dir, "2026-12-25.jsonl"), [L({ script: "full-record-turns.ts", total: 8662 }), L({ script: "full-record-turns.ts", total: 99_999, partial: true }), L({ script: "audit-route-progress-takeuchi.ts", total: 6014 })].join("\n") + "\n");
      writeFileSync(join(dir, "2026-12-24.jsonl"), L({ script: "full-record-turns.ts", total: 7000 }) + "\n");
      writeFileSync(join(dir, "2026-12-22.jsonl"), L({ script: "full-record-turns.ts", total: 50_000 }) + "\n");
      t("見込み: 今の晩と前の2晩の同じ台本の一番多い数（途中の行・書きかけは入れない・道筋は名前で）", expectedReadsOf(dir, "scripts/full-record-turns.ts", now) === 8662, String(expectedReadsOf(dir, "scripts/full-record-turns.ts", now)));
      t("見込み: 晩の数を広げれば古い晩も見る", expectedReadsOf(dir, "scripts/full-record-turns.ts", now, 5) === 50_000);
      t("見込み: 今の晩の行も入る・名前の一部だけ同じ物は別", expectedReadsOf(dir, "scripts/fit-loop.ts", now) === 628 && expectedReadsOf(dir, "scripts/loop.ts", now) === 0);
      t("見込み: 知らない台本・置き場なしは 0", expectedReadsOf(dir, "scripts/new-one.ts", now) === 0 && expectedReadsOf(null, "scripts/full-record-turns.ts", now) === 0 && expectedReadsOf(join(dir, "none"), "x.ts", now) === 0);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  {
    const cond = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
    t("係の配線: 晩の仕事の区切りに次の台本を渡す・1時間の上限と見込みを足す・訳の文を出す",
      cond.includes("await paceNightDb(st.args[0])") && cond.includes("dbHourCapOf(env, c.rps)") && cond.includes("expectedReadsOf(dir, script, Date.now())") && cond.includes("paceMachine({ dir, rps: c.rps, hourCap, hourReserve })") && cond.includes("paceWhyOf(w)"));
    const lib = readFileSync(join(__dirname, "..", "db-throttle.cjs"), "utf8");
    t("回の頭の配線: brain-exam の pace も直近1時間を見る", /const hourCap = hourCapOf\(env, cfg\.rps\)/.test(lib) && lib.includes("self: { pid, byMin: st.byMin }, hourCap })"));
  }

  // ─── 晩の数え ───
  {
    const at = (iso: string) => Date.parse(iso);
    t("終わった晩: 朝6時半・昼16時・夜23時（JST 12/25）はどれも 12/24 の晩＝nightKeyOf(今−12時間)", ["2026-12-24T21:30:00Z", "2026-12-25T07:00:00Z", "2026-12-25T14:00:00Z"].every((x) => lastNightKeyOf(at(x)) === "2026-12-24" && nightKeyOf(at(x) - 12 * 3_600_000) === "2026-12-24"));
  }
  t("晩の窓: 22時〜翌 8時台の 11時間", JSON.stringify(nightWindowHours("2026-12-24")) === JSON.stringify(["2026-12-24T22", "2026-12-24T23", "2026-12-25T00", "2026-12-25T01", "2026-12-25T02", "2026-12-25T03", "2026-12-25T04", "2026-12-25T05", "2026-12-25T06", "2026-12-25T07", "2026-12-25T08"]));
  const base = { v: 1, wt: "exam-night", rps: 6, waitedMs: 0, maxWaitMs: 0, memoHit: 0, memo: false };
  const lines: DbReadLine[] = [
    { ...base, pid: 1, night: "2026-12-24", script: "brain-exam.ts", start: "2026-12-24T14:00:00Z", end: "2026-12-24T15:00:00Z", total: 30000, writes: 4000, waitedMs: 120_000, dup: 9000, byHour: { "2026-12-24T23": 21000, "2026-12-25T00": 9000 }, byTable: { messages: 12000, conversations: 5000 } },
    { ...base, pid: 2, night: "2026-12-24", script: "audit-route-progress-takeuchi.ts", start: "2026-12-24T13:00:00Z", end: "2026-12-24T13:10:00Z", total: 5000, writes: 0, dup: 100, byHour: { "2026-12-24T21": 1000, "2026-12-24T22": 4000 }, byTable: { messages: 5000 } },
    { ...base, pid: 3, night: "2026-12-24", script: "brain-exam.ts", start: "2026-12-24T15:00:00Z", end: "2026-12-24T15:30:00Z", total: 2000, writes: 10, dup: 0, byHour: { "2026-12-25T00": 2000 }, byTable: { messages: 2000 }, partial: true },
    { ...base, pid: 3, night: "2026-12-24", script: "brain-exam.ts", start: "2026-12-24T15:00:00Z", end: "2026-12-24T15:40:00Z", total: 2500, writes: 12, dup: 0, byHour: { "2026-12-25T00": 2500 }, byTable: { messages: 2500 } },
    { ...base, pid: 9, night: "2026-12-23", script: "x.ts", start: "2026-12-23T14:00:00Z", end: "2026-12-23T15:00:00Z", total: 99999, writes: 0, dup: 0, byHour: { "2026-12-23T23": 99999 }, byTable: {} },
  ];
  const r = nightDbReadsOf(lines, "2026-12-24");
  t("晩の数え: 途中の行は終わりの行があれば捨てる・別の晩は入れない", r.processes === 3 && r.byHour["2026-12-25T00"] === 11500, JSON.stringify(r.byHour));
  t("晩の数え: 一番多い1時間（窓の外の 21時は入れない）", r.maxHour === "2026-12-24T23" && r.maxHourN === 21000 && r.total === 36500 && r.allTotal === 37500, JSON.stringify(r));
  t("晩の数え: 台本の上位・表の上位", r.topScripts[0][0] === "brain-exam.ts" && r.topScripts[0][1] === 32500 && r.topTables[0][0] === "messages");
  t("晩の数え: 線は手元 2万2千本", r.line === DB_READS_HOUR_LINE && DB_READS_HOUR_LINE === 22000);
  const ln = nightDbReadsLine(r, "2026-12-24");
  t("朝の1行: 線を越えない時は赤くしない", !ln.includes("🔴") && ln.includes("21,000本（23時") && ln.includes("待った 120秒"), ln);
  t("朝の1行: 越えたら赤", nightDbReadsLine(nightDbReadsOf(lines, "2026-12-24", 20000), "2026-12-24").includes("🔴"));
  t("朝の1行: 数えが無い晩は理由つき", nightDbReadsLine(null, "2026-12-24").includes("数えの行が無い"));
  const row = nightDbReadsRow(r, "2026-12-25");
  t("quality_daily の行: value は一番多い1時間・n は合計", row.metric === "db_reads:night" && row.value === 21000 && row.n === 36500 && row.detail.night === "2026-12-24");
  t("判定: 数えが無ければ ？", nightDbReadsVerdict(null, "2026-12-24").state === "unknown");
  t("判定: 3日より古ければ ？", nightDbReadsVerdict({ ...r }, "2026-12-28").state === "unknown");
  t("判定: 線の内は緑", nightDbReadsVerdict({ ...r }, "2026-12-25").state === "ok");
  t("判定: 越えたら赤（12/23 の 23時台の 51,966本の形）", nightDbReadsVerdict({ night: "2026-12-23", maxHourN: 51966, maxHour: "2026-12-23T23", total: 90000, line: 22000 }, "2026-12-24").state === "bad");
  // 置き場の読み
  const dir = mkdtempSync(join(tmpdir(), "w2-dbreads-"));
  try {
    const { writeFileSync, mkdirSync } = await import("node:fs");
    writeFileSync(join(dir, "2026-12-24.jsonl"), JSON.stringify(lines[0]) + "\n" + "{書きかけ\n" + JSON.stringify(lines[3]) + "\n");
    mkdirSync(join(dir, "live"), { recursive: true });
    writeFileSync(join(dir, "live", "3.json"), JSON.stringify({ ...lines[2], partial: undefined }));
    writeFileSync(join(dir, "live", "7.json"), JSON.stringify({ ...lines[4] }));
    const got = readDbReadLines(dir, "2026-12-24");
    t("置き場: 晩の file と途中の数（別の晩の途中は読まない）・書きかけの行は飛ばす", got.length === 3 && got.filter((x) => x.partial).length === 1, JSON.stringify(got.map((x) => [x.pid, !!x.partial])));
    t("置き場: 読んだ行を合わせると終わりの行が勝つ", nightDbReadsOf(got, "2026-12-24").byHour["2026-12-25T00"] === 11500);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  console.log(`db-throttle ok ${n}`);
})().catch((e) => { console.error(e); process.exit(1); });
