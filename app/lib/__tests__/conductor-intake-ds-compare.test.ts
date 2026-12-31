// 2026-12-24 作業員W1（統括役の決め 12/24 11:10・KB 75da346a の「記録だけの1週間」は 11/11 で終わり）:
//   入口の統括の5番に1番の DeepSeek との比べは CONDUCTOR_INTAKE_DS_COMPARE が on の時だけ（既定 off＝比べない）。
//   off の時は Sonnet に送る本文・答えが1字も変わらず、DeepSeek には1回も出ない。値は全部作り物
// 実行: npx tsx app/lib/__tests__/conductor-intake-ds-compare.test.ts（自己完結ハーネス。全 PASS で exit 0）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runConductorIntake, intakeDsCompareOn } from "../conductor-intake-server";
import { intakeCompareTurn } from "../conductor-intake";
import { STAGED_SWITCHES, runWithSwitchStage, type SwitchStageCtx } from "../switch-stage";

let passed = 0, failed = 0; const failures: string[] = [];
async function it(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
function ok(cond: unknown, msg: string) { if (!cond) throw new Error(msg); }
function eq<T>(a: T, b: T, msg = "") { if (a !== b) throw new Error(`${msg} expected ${JSON.stringify(b)} but got ${JSON.stringify(a)}`); }

const CONV = "conv-test-0000";
/** 比べに選ばれる番・選ばれない番（ハッシュは今のまま） */
const turns = Array.from({ length: 60 }, (_, i) => `2026-12-24T01:${String(i).padStart(2, "0")}:00.000Z`);
const PICKED = turns.find((t) => intakeCompareTurn(CONV, t)) as string;
const NOT_PICKED = turns.find((t) => !intakeCompareTurn(CONV, t)) as string;
const ANSWER = '{"scene":"question","roles":["writer"],"need":[],"confidence":"high"}';

type Calls = { anthropic: string[]; deepseek: string[] };
async function run(turnAt: string, env: Record<string, string>, ctx?: SwitchStageCtx): Promise<{ calls: Calls; r: Awaited<ReturnType<typeof runConductorIntake>> }> {
  const g = globalThis as unknown as { fetch: typeof fetch };
  const realFetch = g.fetch;
  const keep: Record<string, string | undefined> = {};
  const set = { ANTHROPIC_API_KEY: "test-key-not-real", DEEPSEEK_API_KEY: "test-key-not-real", CONDUCTOR_INTAKE_DS_COMPARE: "", CONDUCTOR_INTAKE_DS_MASK: "", ...env };
  for (const [k, v] of Object.entries(set)) { keep[k] = process.env[k]; if (v === "") delete process.env[k]; else process.env[k] = v; }
  const calls: Calls = { anthropic: [], deepseek: [] };
  g.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof URL ? input.href : typeof input === "string" ? input : (input as Request).url);
    const body = String(init?.body ?? "");
    if (url.includes("api.anthropic.com")) { calls.anthropic.push(body); return new Response(JSON.stringify({ content: [{ type: "text", text: ANSWER }], usage: { cache_read_input_tokens: 7 } }), { status: 200 }); }
    if (url.includes("api.deepseek.com")) { calls.deepseek.push(body); return new Response(JSON.stringify({ choices: [{ message: { content: ANSWER } }], usage: {} }), { status: 200 }); }
    throw new Error(`想定外の宛先: ${url}`);
  }) as unknown as typeof fetch;
  try {
    const go = () => runConductorIntake({ conversationId: CONV, turnAt, customerTurn: "内覧の日程を相談したいです", lastStaff: "ご連絡ありがとうございます", ledgerBlock: "（台帳なし）", carryLine: "", ruleMeta: "" });
    const r = ctx ? await runWithSwitchStage(ctx, go) : await go();
    return { calls, r };
  } finally {
    g.fetch = realFetch;
    for (const [k, v] of Object.entries(keep)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

async function main() {
  ok(PICKED && NOT_PICKED, "比べに選ばれる番と選ばれない番が見つかる");

  await it("既定（スイッチ無し）は off: 選ばれる番でも DeepSeek に1回も出ない・ds も skippedDs も null", async () => {
    eq(intakeDsCompareOn({}), false);
    const { calls, r } = await run(PICKED, {});
    eq(calls.deepseek.length, 0, "DeepSeek の呼び出し");
    eq(calls.anthropic.length, 1, "Sonnet の呼び出し");
    eq(r?.ds ?? null, null); eq(r?.skippedDs ?? null, null); eq(r?.agree ?? null, null);
    eq(r?.answer?.scene, "question");
  });
  await it("off と on で Sonnet に送る本文・答え・作り置きの読みは1字も変わらない", async () => {
    const off = await run(PICKED, {});
    const on = await run(PICKED, { CONDUCTOR_INTAKE_DS_COMPARE: "on", CONDUCTOR_INTAKE_DS_MASK: "off" });
    eq(on.calls.deepseek.length, 1, "on は DeepSeek に1回（今までの比べ）");
    eq(off.calls.anthropic[0], on.calls.anthropic[0], "Sonnet に送る本文");
    eq(JSON.stringify(off.r?.answer), JSON.stringify(on.r?.answer), "Sonnet の答え");
    eq(off.r?.cacheRead, on.r?.cacheRead, "作り置きの読み");
  });
  await it("on でも選ばれない番は比べない（5番に1番のまま）", async () => {
    const { calls } = await run(NOT_PICKED, { CONDUCTOR_INTAKE_DS_COMPARE: "on" });
    eq(calls.deepseek.length, 0);
  });
  await it("段の表（rollout_overrides）の all で on・env の =on が無ければ off のまま", async () => {
    const box = (overrides: SwitchStageCtx["overrides"]): SwitchStageCtx => ({ conversationId: CONV, overrides, loadedAt: 0, fellBack: false });
    eq(runWithSwitchStage(box([{ switch_name: "CONDUCTOR_INTAKE_DS_COMPARE", stage: "all" }]), () => intakeDsCompareOn({})), true, "表の all");
    eq(runWithSwitchStage(box([]), () => intakeDsCompareOn({})), false, "表に行が無い");
    const viaTable = await run(PICKED, { CONDUCTOR_INTAKE_DS_MASK: "off" }, box([{ switch_name: "CONDUCTOR_INTAKE_DS_COMPARE", stage: "all" }]));
    eq(viaTable.calls.deepseek.length, 1, "表の all で比べる");
  });
  await it("段の名簿に既定 off で入る・伏せ（CONDUCTOR_INTAKE_DS_MASK）は既定 all のまま残る", () => {
    ok(STAGED_SWITCHES.some((s) => s.name === "CONDUCTOR_INTAKE_DS_COMPARE" && s.defaultStage.kind === "off"), "名簿");
    ok(STAGED_SWITCHES.some((s) => s.name === "CONDUCTOR_INTAKE_DS_MASK" && s.defaultStage.kind === "all"), "伏せ");
  });
  await it("配線: 比べの番はスイッチとハッシュの両方で決める（ハッシュだけの形が残らない）", () => {
    const src = readFileSync(join(__dirname, "..", "conductor-intake-server.ts"), "utf8");
    ok(/const compare = intakeDsCompareOn\(\) && intakeCompareTurn\(o\.conversationId, o\.turnAt\);/.test(src), "スイッチで絞る");
    ok(!/const compare = intakeCompareTurn\(/.test(src), "ハッシュだけの形");
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) { for (const f of failures) console.log(`  - ${f}`); process.exit(1); }
}
main();
