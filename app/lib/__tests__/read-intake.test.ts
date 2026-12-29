// npx tsx app/lib/__tests__/read-intake.test.ts
// 2026-12-29 作業員W1（台帳 #2064 案1・BRAIN_READ_INTAKE 既定 off）: 入口の統括に ② の読み（今の駅・訳・読みの1行）を頼む部品と、入口の先頭の文・答えの読み・呼び出しの形。
//   構造を見る: off は先頭の文・送る本文・字数の上限・打ち切りが今と1字も同じ／on は先頭の文の版に +ri1・【書き方】の直前に1段・JSON に欄 read だけが増える（ほかは同じ）／
//   答えの read の読み（形が違う・空・長すぎる）／呼び出しは on の時だけ上限 +250・打ち切り 12秒（DeepSeek の比べの道も同じ）・渡した timeoutMs はそのまま。値は全部作り物（お客様の文は入れない）
import assert from "node:assert/strict";
import { intakePrefix, intakePrefixVersion, intakeMaxTokens, intakeCompareTurn, parseIntake, parseIntakeRead } from "../conductor-intake";
import { runConductorIntake } from "../conductor-intake-server";
import { conductorFocusMode } from "../conductor-focus";
import { READ_INTAKE_EXTRA_TOKENS, READ_INTAKE_FIELD, READ_INTAKE_SWITCH, READ_INTAKE_TIMEOUT_MS, READ_INTAKE_VERSION, READ_INTAKE_WAIT_MS, readIntakeBlock, readIntakeOn, readIntakePrefixPart, readStationListText } from "../read-intake";
import { ROUTE_NODES } from "../apply-route-map";
import { STAGED_SWITCHES } from "../switch-stage";

let n = 0;
const ok = (name: string, f: () => void | Promise<void>) => Promise.resolve(f()).then(() => { n++; }, (e) => { console.error(`✗ ${name}`); throw e; });

const MANUALS = [{ brain: "judge", short: "判断の短い形（作り文）" }, { brain: "aix", short: "AIX の短い形（作り文）" }];
const CONV = "conv-test-0000";
const ANSWER = '{"scene":"question","roles":["writer"],"need":[],"confidence":"high","read":{"read_station":"viewing_arrange","read_station_why":"内覧の日を相談中","read_note":"内覧の日を決めたい・前向き"}}';

type Seen = { anthropic: Array<Record<string, unknown>>; deepseek: Array<Record<string, unknown>>; timeouts: number[] };
async function run(env: Record<string, string>, o: { turnAt?: string; timeoutMs?: number } = {}): Promise<{ seen: Seen; r: Awaited<ReturnType<typeof runConductorIntake>> }> {
  const g = globalThis as unknown as { fetch: typeof fetch };
  const realFetch = g.fetch;
  const realTimeout = AbortSignal.timeout;
  const keep: Record<string, string | undefined> = {};
  const set = { ANTHROPIC_API_KEY: "test-key-not-real", DEEPSEEK_API_KEY: "test-key-not-real", BRAIN_READ_INTAKE: "", CONDUCTOR_INTAKE_DS_COMPARE: "", CONDUCTOR_INTAKE_DS_MASK: "", CONDUCTOR_MANUALS_FILE: "", ...env };
  for (const [k, v] of Object.entries(set)) { keep[k] = process.env[k]; if (v === "") delete process.env[k]; else process.env[k] = v; }
  const seen: Seen = { anthropic: [], deepseek: [], timeouts: [] };
  AbortSignal.timeout = ((ms: number) => { seen.timeouts.push(ms); return realTimeout.call(AbortSignal, ms); }) as typeof AbortSignal.timeout;
  g.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof URL ? input.href : typeof input === "string" ? input : (input as Request).url);
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    if (url.includes("api.anthropic.com")) { seen.anthropic.push(body); return new Response(JSON.stringify({ content: [{ type: "text", text: ANSWER }], usage: { cache_read_input_tokens: 7 } }), { status: 200 }); }
    if (url.includes("api.deepseek.com")) { seen.deepseek.push(body); return new Response(JSON.stringify({ choices: [{ message: { content: ANSWER } }], usage: {} }), { status: 200 }); }
    throw new Error(`想定外の宛先: ${url}`);
  }) as unknown as typeof fetch;
  try {
    const r = await runConductorIntake({ conversationId: CONV, turnAt: o.turnAt ?? "2026-12-29T01:00:00.000Z", customerTurn: "内覧の日程を相談したいです（作り文）", lastStaff: "ご連絡ありがとうございます（作り文）", ledgerBlock: "（台帳なし）", carryLine: "", ruleMeta: "", ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}) });
    return { seen, r };
  } finally {
    g.fetch = realFetch;
    AbortSignal.timeout = realTimeout;
    for (const [k, v] of Object.entries(keep)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}
const sysOf = (b: Record<string, unknown>) => ((b.system as Array<{ text: string }>)[0]).text;

async function main() {
  await ok("スイッチは既定 off・段の名簿に既定 off・名前に KEY・SECRET・TOKEN を使わない", () => {
    assert.equal(readIntakeOn({}), false);
    assert.equal(readIntakeOn({ BRAIN_READ_INTAKE: "on" }), true);
    assert.equal(readIntakeOn({ BRAIN_READ_INTAKE: "off" }), false);
    assert.ok(STAGED_SWITCHES.some((s) => s.name === READ_INTAKE_SWITCH && s.defaultStage.kind === "off"));
    for (const k of ["KEY", "SECRET", "TOKEN"]) assert.ok(!READ_INTAKE_SWITCH.includes(k));
    assert.equal(READ_INTAKE_VERSION, "ri1");
    assert.ok(READ_INTAKE_WAIT_MS < READ_INTAKE_TIMEOUT_MS, "ブレインが待つ上限は入口の打ち切りより短い（待ちの上限で今の1回に戻る）");
    assert.ok(READ_INTAKE_TIMEOUT_MS > 8_000 && READ_INTAKE_EXTRA_TOKENS > 0);
  });

  await ok("駅の一覧は地図の正本 ROUTE_NODES から（全部の駅の id（名前）・同じ物を何度出しても同じ＝作り置きが崩れない）", () => {
    const t = readStationListText();
    for (const node of Object.values(ROUTE_NODES)) assert.ok(t.includes(`${node.id}（${node.name}）`), node.id);
    assert.equal(t.split("／").length, Object.keys(ROUTE_NODES).length);
    assert.equal(readIntakeBlock(), readIntakeBlock());
    assert.ok(readIntakeBlock().includes(t));
    assert.ok(!/\d{4}-\d{2}-\d{2}|\d+件/.test(readIntakeBlock()), "日時や件数を入れない");
    for (const k of ["read_station", "read_station_why", "read_note"]) { assert.ok(READ_INTAKE_FIELD.includes(`"${k}"`), k); assert.ok(readIntakeBlock().includes(`${k}:`), k); }
    assert.ok(READ_INTAKE_FIELD.startsWith('"read": {'));
    assert.deepEqual(readIntakePrefixPart(), { block: readIntakeBlock(), field: READ_INTAKE_FIELD, v: READ_INTAKE_VERSION });
  });

  await ok("入口の先頭の文: 第3引数が無い・null は1字も同じ（off）／on は版に +ri1・【書き方】の直前に1段・JSON に欄 read だけが増える", () => {
    for (const env of [{}, { CONDUCTOR_FOCUS: "off" }, { CONDUCTOR_FOCUS: "shadow" }] as Array<Record<string, string>>) {
      const off = intakePrefix(MANUALS, env);
      assert.equal(intakePrefix(MANUALS, env, null), off);
      assert.ok(!off.includes("【② 今の番の読み") && !off.includes(`+${READ_INTAKE_VERSION}`) && !off.includes('"read": {'), "off に案1 の字が無い");
      const part = readIntakePrefixPart();
      const on = intakePrefix(MANUALS, env, part);
      assert.ok(on.includes(`（版 ${intakePrefixVersion(env)}+${READ_INTAKE_VERSION}）`), "版に +ri1（作り置きの鍵が off と分かれる）");
      const bi = on.indexOf(part.block), wi = on.indexOf("【書き方】");
      assert.ok(bi > 0 && wi > bi, "1段は【書き方】より前");
      assert.equal(on.slice(bi + part.block.length, wi), "\n\n", "1段は【書き方】の直前");
      const w = on.slice(wi);
      assert.ok(w.includes(`, ${READ_INTAKE_FIELD}}。`), "欄 read は JSON の最後の欄");
      // 構造: 増えた3つを外すと off と1字も同じ（ほかの段・順は変わらない）
      const back = on.replace(`+${READ_INTAKE_VERSION}）`, "）").replace(`${part.block}\n\n`, "").replace(`, ${READ_INTAKE_FIELD}}`, "}");
      assert.equal(back, off);
    }
  });

  await ok("答えの欄 read の読み: 形が違う・3つとも空は null・空の駅は null・前後の空白を外す・長すぎる字は切る", () => {
    assert.equal(parseIntakeRead(undefined), null);
    assert.equal(parseIntakeRead(null), null);
    assert.equal(parseIntakeRead("viewing_arrange"), null);
    assert.equal(parseIntakeRead(["viewing_arrange"]), null);
    assert.equal(parseIntakeRead({}), null);
    assert.equal(parseIntakeRead({ read_station: " ", read_station_why: "", read_note: 3 }), null);
    assert.deepEqual(parseIntakeRead({ read_station: " pickup ", read_station_why: " 訳 ", read_note: " 読み " }), { station: "pickup", why: "訳", note: "読み" });
    assert.deepEqual(parseIntakeRead({ read_station: null, read_note: "読みだけ" }), { station: null, why: "", note: "読みだけ" });
    const long = parseIntakeRead({ read_station: "x".repeat(99), read_station_why: "あ".repeat(99), read_note: "い".repeat(199) })!;
    assert.equal(long.station!.length, 40); assert.equal(long.why.length, 40); assert.equal(long.note.length, 80);
    assert.equal(parseIntakeRead({ read_station: "地図に無い駅" })!.station, "地図に無い駅", "駅かどうかは読む側（brain-read-first.readStationOf）が確かめる");
  });

  await ok("parseIntake: 欄 read がある答えだけ read を持つ（off の答えは今と同じ形）・壊れた read は null", () => {
    const a = parseIntake(ANSWER)!;
    assert.deepEqual(a.read, { station: "viewing_arrange", why: "内覧の日を相談中", note: "内覧の日を決めたい・前向き" });
    const plain = parseIntake('{"scene":"question","roles":["writer"],"need":[],"confidence":"high"}')!;
    assert.equal("read" in plain, false, "read の無い答えに欄を足さない");
    assert.equal(parseIntake('{"scene":"question","roles":["writer"],"need":[],"confidence":"high","read":"壊れ"}')!.read, null);
  });

  await ok("呼び出し off: 先頭の文は第3引数なし・上限は今の式・打ち切り 8秒・欄 read を頼まない", async () => {
    const { seen, r } = await run({});
    assert.equal(seen.anthropic.length, 1);
    const b = seen.anthropic[0];
    assert.equal(sysOf(b), intakePrefix([], process.env), "先頭の文（取扱説明書なし）");
    assert.equal(b.max_tokens, intakeMaxTokens(conductorFocusMode() !== "off"));
    assert.deepEqual(seen.timeouts, [8_000]);
    assert.ok(!sysOf(b).includes('"read": {'));
    assert.equal(r?.answer?.scene, "question");
    const off2 = await run({ BRAIN_READ_INTAKE: "off" });
    assert.deepEqual(off2.seen.anthropic[0], b, "=off も同じ本文");
  });

  await ok("呼び出し on: 先頭の文に1段と欄・上限 +250・打ち切り 12秒・送るお客様の番の本文は off と同じ・答えの read を読む", async () => {
    const off = (await run({})).seen.anthropic[0];
    const { seen, r } = await run({ BRAIN_READ_INTAKE: "on" });
    const b = seen.anthropic[0];
    assert.equal(sysOf(b), intakePrefix([], process.env, readIntakePrefixPart()));
    assert.equal(b.max_tokens, (off.max_tokens as number) + READ_INTAKE_EXTRA_TOKENS);
    assert.deepEqual(seen.timeouts, [READ_INTAKE_TIMEOUT_MS]);
    assert.deepEqual(b.messages, off.messages, "お客様の番の本文（user）は off と同じ");
    assert.equal(b.model, off.model);
    assert.deepEqual(r?.answer?.read, { station: "viewing_arrange", why: "内覧の日を相談中", note: "内覧の日を決めたい・前向き" });
  });

  await ok("呼び出し: 渡した timeoutMs は on でも off でもそのまま・DeepSeek の比べの道も同じ上限と打ち切り", async () => {
    assert.deepEqual((await run({ BRAIN_READ_INTAKE: "on" }, { timeoutMs: 5_000 })).seen.timeouts, [5_000]);
    assert.deepEqual((await run({}, { timeoutMs: 5_000 })).seen.timeouts, [5_000]);
    const turns = Array.from({ length: 60 }, (_, i) => `2026-12-29T01:${String(i).padStart(2, "0")}:00.000Z`);
    const picked = turns.find((t) => intakeCompareTurn(CONV, t));
    assert.ok(picked, "比べに選ばれる番が見つかる");
    for (const [env, ms, extra] of [[{}, 8_000, 0], [{ BRAIN_READ_INTAKE: "on" }, READ_INTAKE_TIMEOUT_MS, READ_INTAKE_EXTRA_TOKENS]] as Array<[Record<string, string>, number, number]>) {
      const { seen } = await run({ ...env, CONDUCTOR_INTAKE_DS_COMPARE: "on", CONDUCTOR_INTAKE_DS_MASK: "off" }, { turnAt: picked });
      assert.equal(seen.deepseek.length, 1, "比べの道を通る");
      assert.deepEqual([...seen.timeouts].sort(), [ms, ms], "Sonnet と DeepSeek の打ち切り");
      assert.equal(seen.deepseek[0].max_tokens, seen.anthropic[0].max_tokens, "上限は同じ値");
      assert.equal(seen.anthropic[0].max_tokens, intakeMaxTokens(conductorFocusMode() !== "off") + extra);
      const dsSys = (seen.deepseek[0].messages as Array<{ role: string; content: string }>).find((m) => m.role === "system")?.content;
      assert.equal(dsSys, sysOf(seen.anthropic[0]), "DeepSeek にも同じ先頭の文");
    }
  });

  console.log(`read-intake: ${n} 件 OK`);
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
