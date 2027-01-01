// 実行: npx tsx scripts/lib/__tests__/st2-llm-openai.test.ts
// 2027-01-01 作業員W2（台帳 #1639 ③・統括役 01/01「次の順（--dry の数え → ③ OpenAI の道）はそのままでお願いします」）:
//   第2の竹内の OpenAI の道（scripts/lib/st2-llm.ts の st2OpenaiCall）を、差し替えた fetch で見る（LLM 0・DB 0・値はすべて合成）。
//   見る物: ①使い方の表（係 conductor）どおりの要求 ②llm_usage_logs の1行（1回ずつ・action は台本の名札）
//   ③読み直し（つながらない・429・5xx・空・読めない答えは1回・ほかの 4xx は読み直さない）④上限の額 ⑤呼ぶ前に止める（鍵・表・単価）
//   ⑥共通の口 st2Send を通る（OpenAI 行きは審査の事情を外さない・個人の値は止まる）⑦部品と台本の形
//   ③b（統括役 01/01 4時台）: ⑧この回の上限＝--max-usd と係の EXAM_MAX_USD の小さい方 ⑨DeepSeek の道も同じ上限で数える（attempts の使用量・記録の行と同じ式）
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { st2CapUsdOf, st2DeepseekCall, st2OpenaiCall, st2Send, ST2_BUDGET, ST2_MAX_USD, ST2_OPENAI_ROUTE, ST2_REAL_TRANSPORTS, type St2Budget, type St2DeepseekDeps, type St2OpenaiDeps, type St2SendReq } from "../st2-llm";
import { ST2_GATE_WHY } from "../st2-send-gate";
import { moveSystemPrompt, moveUserPrompt, parseMoveAnswer, type St2Answer, type St2Problem } from "../st2-move-predict";
import { openaiRequestOf, profileFor } from "../../../app/lib/provider-profile";
import { altPriceOf, altUsageUsd } from "../../../app/lib/llm-price";
import { maskPII } from "../../../app/lib/pii-mask";
import type { AltUsageInput } from "../../../app/lib/llm-usage-recorder";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${note}`); } }
async function rejectsMsg(f: () => Promise<unknown>): Promise<string | null> { try { await f(); return null; } catch (e) { return e instanceof Error ? e.message : String(e); } }

const ENDPOINT = "https://openai.example.test/v1/chat/completions";
const KEY = "test-key-0000";
const ANSWER = '{"code":"返信","second":"","sure":60,"kb":[],"why":"合成"}';
const okReply = (content: string | null = ANSWER) => ({ status: 200, json: { choices: [{ message: { content } }], usage: { prompt_tokens: 1000, completion_tokens: 120, prompt_tokens_details: { cached_tokens: 600 } } } });
type Reply = { status: number; json?: unknown } | "throw";
type Call = { url: string; headers: Record<string, string>; body: Record<string, unknown> };

function harness(replies: Reply[], over: Partial<St2OpenaiDeps> = {}, budget: St2Budget = { maxUsd: 1, spentUsd: 0, calls: 0, over: 0 }) {
  const calls: Call[] = [], rows: AltUsageInput[] = [], sleeps: number[] = [];
  const queue = [...replies];
  const deps: St2OpenaiDeps = {
    target: { endpoint: ENDPOINT, apiKey: KEY },
    profile: profileFor("openai", ST2_OPENAI_ROUTE, {}),
    requestOf: (p, o) => openaiRequestOf(p, { ...o, env: {} }),
    priced: (m) => !!altPriceOf(m),
    usdOf: (m, u) => altUsageUsd({ model: m, input_uncached: u.inUncached, cache_read: u.cached, output_tokens: u.out }),
    record: (x) => { rows.push(x); },
    fetch: async (url, init) => {
      calls.push({ url, headers: init.headers, body: JSON.parse(init.body) as Record<string, unknown> });
      const r = queue.shift() ?? { status: 500 };
      if (r === "throw") throw new TypeError("fetch failed");
      return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.json ?? {} };
    },
    sleep: async (ms) => { sleeps.push(ms); },
    ...over,
  };
  return { deps, calls, rows, sleeps, budget };
}
const req = (over: Partial<St2SendReq<St2Answer>> = {}): St2SendReq<St2Answer> => ({ system: "SYS", user: "USER", model: "gpt-6-luna", maxTokens: 200, timeoutMs: 45_000, action: "script:st2-move-predict", parse: parseMoveAnswer, ...over });
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const msgsOf = (c: Call | undefined) => (c?.body.messages ?? []) as Array<{ role?: string; content?: string }>;

async function main() {
  console.log("① 使い方の表（係 conductor）どおりの要求");
  t("名札は表の係 conductor（openai-conductor-v1）", profileFor("openai", ST2_OPENAI_ROUTE, {})?.version === "openai-conductor-v1");
  const a = harness([okReply()]);
  const v = await st2OpenaiCall(req(), a.deps, a.budget);
  const b = a.calls[0]?.body ?? {};
  t("1回で読めた答えを返す", !!v && v.code === "返信" && a.calls.length === 1);
  t("行き先と鍵（Bearer）", a.calls[0]?.url === ENDPOINT && a.calls[0]?.headers.Authorization === `Bearer ${KEY}` && a.calls[0]?.headers["Content-Type"] === "application/json");
  t("送るのは関所を通った system と user だけ・モデルは台本の名前", b.model === "gpt-6-luna" && same(b.messages, [{ role: "system", content: "SYS" }, { role: "user", content: "USER" }]));
  t("上限の欄は表の物（max_completion_tokens＝max(200, 4096)×2）", b.max_completion_tokens === 8192 && !("max_tokens" in b), JSON.stringify(b));
  t("考えの深さ low・前置きのキャッシュの鍵・温度は送らない・JSON の型は付けない", b.reasoning_effort === "low" && b.prompt_cache_key === `sumora-${ST2_OPENAI_ROUTE}` && !("temperature" in b) && !("response_format" in b));

  console.log("② llm_usage_logs の1行（1回ずつ）");
  const r0 = a.rows[0];
  t("1回で1行", a.rows.length === 1);
  t("モデル・名札は台本の物・会話なし", !!r0 && r0.model === "gpt-6-luna" && r0.action === "script:st2-move-predict" && r0.conversationId === null);
  t("入力はキャッシュの当たりを引いた数・当たりと出力も入れる", !!r0 && same(r0.usage, { input_tokens: 400, output_tokens: 120, cache_read_input_tokens: 600 }), JSON.stringify(r0?.usage));
  t("状態 200・誤りなし・上限の欄・前置きの頭", !!r0 && r0.status === 200 && r0.errorType === null && r0.maxTokens === 8192 && r0.sysHead === "SYS");
  t("費用を数える（Luna の単価で 400×0.1＋600×0.01＋120×0.5 ＝ $0.000106）", Math.abs(a.budget.spentUsd - 106 / 1e6) < 1e-12 && a.budget.calls === 1, String(a.budget.spentUsd));

  console.log("③ 読み直し（1回だけ）");
  const b429 = harness([{ status: 429 }, okReply()]);
  const v429 = await st2OpenaiCall(req(), b429.deps, b429.budget);
  t("429 → 5秒待って1回読み直す・2行とも記録", !!v429 && b429.calls.length === 2 && same(b429.sleeps, [5000]) && b429.rows.length === 2 && b429.rows[0].errorType === "http_429" && b429.rows[0].status === 429);
  const b5 = harness([{ status: 503 }, { status: 503 }]);
  t("5xx が続く → 1回だけ読み直して null（待つのも1回）", (await st2OpenaiCall(req(), b5.deps, b5.budget)) === null && b5.calls.length === 2 && same(b5.sleeps, [5000]));
  const b400 = harness([{ status: 400 }, okReply()]);
  t("ほかの 4xx（400）→ 読み直さない", (await st2OpenaiCall(req(), b400.deps, b400.budget)) === null && b400.calls.length === 1 && b400.sleeps.length === 0 && b400.rows[0]?.errorType === "http_400");
  const bt = harness(["throw", okReply()]);
  const vt = await st2OpenaiCall(req(), bt.deps, bt.budget);
  t("つながらない（例外）→ 状態 0 で記録して読み直す", !!vt && bt.calls.length === 2 && same(bt.sleeps, [5000]) && bt.rows[0]?.status === 0 && bt.rows[0]?.errorType === "TypeError");
  const bu = harness([okReply("読めない文"), okReply()]);
  t("読めない答え → 待たずに1回読み直す", !!(await st2OpenaiCall(req(), bu.deps, bu.budget)) && bu.calls.length === 2 && bu.sleeps.length === 0);
  const be = harness([okReply(""), okReply()]);
  t("空の答え → empty で記録して読み直す", !!(await st2OpenaiCall(req(), be.deps, be.budget)) && be.calls.length === 2 && be.rows[0]?.errorType === "empty" && be.sleeps.length === 0);
  const bu2 = harness([okReply("読めない文"), okReply("まだ読めない"), okReply()]);
  t("2回とも読めない → null（3回目は呼ばない）", (await st2OpenaiCall(req(), bu2.deps, bu2.budget)) === null && bu2.calls.length === 2);

  console.log("④ 上限の額");
  const bb = harness([okReply()], {}, { maxUsd: 1, spentUsd: 1, calls: 0, over: 0 });
  t("上限に届いていたら呼ばない（null・数える）", (await st2OpenaiCall(req(), bb.deps, bb.budget)) === null && bb.calls.length === 0 && bb.budget.over === 1);
  const bs = harness([okReply(), okReply()], {}, { maxUsd: 0.0001, spentUsd: 0, calls: 0, over: 0 });
  const v1 = await st2OpenaiCall(req(), bs.deps, bs.budget);
  const v2 = await st2OpenaiCall(req(), bs.deps, bs.budget);
  t("上限を越えた後の番は呼ばない（それまでの答えは残る）", !!v1 && v2 === null && bs.calls.length === 1 && bs.budget.over === 1 && bs.budget.spentUsd >= bs.budget.maxUsd);
  const bm = harness([okReply("読めない文"), okReply()], {}, { maxUsd: 0.0001, spentUsd: 0, calls: 0, over: 0 });
  t("読み直しの前にも上限を見る", (await st2OpenaiCall(req(), bm.deps, bm.budget)) === null && bm.calls.length === 1 && bm.budget.over === 1);

  console.log("⑤ 呼ぶ前に止める（黙って送らない）");
  const n1 = harness([okReply()], { target: null });
  const m1 = await rejectsMsg(() => st2OpenaiCall(req(), n1.deps, n1.budget));
  t("鍵が無い → 投げる・呼ばない", !!m1 && m1.includes("OPENAI_API_KEY") && n1.calls.length === 0);
  const n2 = harness([okReply()], { profile: null });
  const m2 = await rejectsMsg(() => st2OpenaiCall(req(), n2.deps, n2.budget));
  t("使い方の表に無い版 → 投げる・呼ばない", !!m2 && m2.includes("使い方の表") && n2.calls.length === 0);
  const n3 = harness([okReply()]);
  const m3 = await rejectsMsg(() => st2OpenaiCall(req({ model: "gpt-unknown-x" }), n3.deps, n3.budget));
  t("単価の分からないモデル → 投げる・呼ばない", !!m3 && m3.includes("単価") && n3.calls.length === 0);
  const n4 = harness([okReply()], { target: { endpoint: ENDPOINT, apiKey: `﻿${KEY}` } });
  await st2OpenaiCall(req(), n4.deps, n4.budget);
  t("鍵の頭の BOM は外して送る", n4.calls[0]?.headers.Authorization === `Bearer ${KEY}`);

  console.log("⑥ 共通の口 st2Send を通る");
  const mask = (s: string) => maskPII(s, [], { keepDates: true });
  const P = (id: string, at: string, customer: string): St2Problem => ({ id, conv: `c-${id}`, at, sub: "question:その他", hourJst: 14, customer, context: [{ s: "staff", t: "お問い合わせありがとうございます" }, { s: "customer", t: customer }], accept: ["返信"] });
  const target = P("q-target", "2026-12-20T05:00:00.000Z", "駅から近い1Kを探しています");
  const exClean = P("q-ex1", "2026-12-01T05:00:00.000Z", "ペット可で南向きの部屋はありますか");
  const exScreen = P("q-ex2", "2026-12-02T05:00:00.000Z", "実は借金があって審査が通るか心配です");
  const exBirth = P("q-ex3", "2026-12-03T05:00:00.000Z", "1995年3月4日生まれです");
  const sys = moveSystemPrompt();
  const render = (p: St2Problem, ex: ReadonlyArray<St2Problem>) => moveUserPrompt(p, ex, [], mask);
  const base = { system: sys, render, mask, parse: parseMoveAnswer, maxTokens: 200, timeoutMs: 45_000, action: "script:st2-move-predict" };
  const s1 = harness([okReply()]);
  const tr = { openai: <T,>(r: St2SendReq<T>) => st2OpenaiCall(r, s1.deps, s1.budget) };
  const o1 = await st2Send({ p: target, ex: [exClean, exScreen, exBirth] }, { ...base, model: "gpt-6-luna" }, tr);
  const sentUser = String(msgsOf(s1.calls[0])[1]?.content ?? "");
  t("OpenAI 行きは審査の事情の手本を残し、個人の値の手本は抜いて送る", o1.status === "sent" && s1.calls.length === 1 && sentUser.includes("借金") && !sentUser.includes("1995年3月4日") && o1.ex.length === 2);
  t("送った文は関所を通った物そのまま（system と user）", msgsOf(s1.calls[0])[0]?.content === sys && sentUser === moveUserPrompt(target, [exClean, exScreen], [], mask));
  const o2 = await st2Send({ p: P("q-bd", "2026-12-20T05:00:00.000Z", "1995年3月4日生まれです"), ex: [exClean] }, { ...base, model: "gpt-6-luna" }, tr);
  t("個人の値の番は OpenAI でも呼ばない", o2.status === "blocked" && o2.why.startsWith(ST2_GATE_WHY.pii) && s1.calls.length === 1);
  const m4 = await rejectsMsg(() => st2Send({ p: target, ex: [exClean] }, { ...base, model: "deepseek-flash" }, tr));
  t("DeepSeek の道を渡していない時は止める（OpenAI の道に回さない）", !!m4 && m4.includes("道が無い") && s1.calls.length === 1);

  console.log("⑦ 部品と台本の形");
  t("本物の道は DeepSeek と OpenAI の2つ（どちらも呼ぶ時まで読み込まない関数）", typeof ST2_REAL_TRANSPORTS.openai === "function" && typeof ST2_REAL_TRANSPORTS.deepseek === "function");
  t("本物の上限は既定 $1 のまま（台本が決める前・送り先によらず1つ）", ST2_MAX_USD === 1 && ST2_BUDGET.maxUsd === ST2_MAX_USD && ST2_BUDGET.spentUsd === 0 && ST2_BUDGET.calls === 0 && ST2_BUDGET.over === 0);
  const root = join(__dirname, "..", "..");
  const llm = readFileSync(join(root, "lib", "st2-llm.ts"), "utf8");
  // 行ごとでなく文ごとに見る（「import type …; import { … } from …」と1行に2つ並べても、複数行の import でも見逃さない・壊す試しで1度すり抜けた）
  const HEAVY = /llm-alt-provider|provider-profile|llm-usage-recorder|llm-price|vision-alt-provider/;
  const code = llm.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  const staticHeavy: string[] = [];
  const reFrom = /(?:^|;)\s*(import|export)\s+(type\s+)?([^;]*?)\sfrom\s*["']([^"']+)["']/gm;
  for (let m = reFrom.exec(code); m; m = reFrom.exec(code)) if (!m[2] && HEAVY.test(m[4])) staticHeavy.push(`${m[1]} ${m[4]}`);
  const reBare = /(?:^|;)\s*import\s*["']([^"']+)["']/gm;
  for (let m = reBare.exec(code); m; m = reBare.exec(code)) if (HEAVY.test(m[1])) staticHeavy.push(`import ${m[1]}`);
  const reReq = /require\(\s*["']([^"']+)["']/g;
  for (let m = reReq.exec(code); m; m = reReq.exec(code)) if (HEAVY.test(m[1])) staticHeavy.push(`require ${m[1]}`);
  t("重い部品は頭で読まない（型だけ・呼ぶ時に読み込む）", staticHeavy.length === 0 && llm.includes('await import("../../app/lib/llm-alt-provider")') && llm.includes('await import("../../app/lib/llm-usage-recorder")') && llm.includes('await import("../../app/lib/vision-alt-provider")') && llm.includes('await import("../../app/lib/llm-price")'), staticHeavy.join(" "));
  const probe = (s: string) => { const hits: string[] = []; const r = /(?:^|;)\s*(import|export)\s+(type\s+)?([^;]*?)\sfrom\s*["']([^"']+)["']/gm; for (let m = r.exec(s); m; m = r.exec(s)) if (!m[2] && HEAVY.test(m[4])) hits.push(m[4]); return hits.length; };
  t("見張りの自己点検: 1行に2つ・複数行・型だけの3つを正しく分ける", probe('import type { A } from "../../app/lib/llm-usage-recorder"; import { b } from "../../app/lib/llm-price";') === 1 && probe('import {\n  a,\n  b,\n} from "../../app/lib/provider-profile";') === 1 && probe('import type { A } from "../../app/lib/provider-profile";\nimport type { B } from "../../app/lib/llm-usage-recorder";') === 0);
  t("行き先は readProviderTarget・使い方は表の名札（字で書いた行き先なし）", llm.includes('readProviderTarget(process.env, "openai")') && llm.includes('profileFor("openai", ST2_OPENAI_ROUTE)') && !llm.includes("api.openai.com"));
  t("DeepSeek の本物の額は今の時刻で数える（混雑の時間は2倍＝記録の行と同じ）・値段は llm-price の altUsageUsd", /usdOf: \(m, x\) => altUsageUsd\(\{ model: m, input_uncached: x\.inUncached, cache_read: x\.cached, output_tokens: x\.out, created_at: new Date\(\)\.toISOString\(\) \}\)/.test(llm));
  t("本物の道は2つとも共通の上限 ST2_BUDGET を使う（③b）", llm.includes("st2OpenaiCall(r, await st2OpenaiRealDeps(), ST2_BUDGET)") && llm.includes("st2DeepseekCall(r, await st2DeepseekRealDeps(), ST2_BUDGET)"));
  const runner = readFileSync(join(root, "st2-move-predict.ts"), "utf8");
  t("台本は呼ぶ前に上限を決め（--max-usd と係の EXAM_MAX_USD の小さい方）、送り先によらず費用の1行を出す", runner.includes("ST2_BUDGET.maxUsd = maxUsd;") && runner.indexOf("ST2_BUDGET.maxUsd = maxUsd;") < runner.indexOf("await st2Send(") && runner.includes('const maxUsd = st2CapUsdOf(arg("max-usd"), process.env.EXAM_MAX_USD);') && runner.includes("console.log(`この回の費用（手元の数え・") && !/if \(to === "openai"\) console\.log\(`この回の費用/.test(runner) && runner.indexOf("console.log(`この回の費用") > runner.indexOf("await st2Send("));

  t("台本の記録の route は送り先ごと（晩に2本を同時に流しても額が混ざらない・③c）", runner.includes("const h = await setupLlmTest(`st2-move-predict-${to}`);") && !runner.includes('setupLlmTest("st2-move-predict")') && runner.indexOf("setupLlmTest(`st2-move-predict-${to}`)") > runner.indexOf("if (!ST2_REAL_TRANSPORTS[to])"));

  console.log("⑧ この回の上限（--max-usd と係の EXAM_MAX_USD の小さい方・③b）");
  t("何も無ければ既定 $1", st2CapUsdOf(undefined, undefined) === 1);
  t("--max-usd の読みは前と同じ（0.5・3 で抑える・0.05 で抑える・数でない＝既定・0＝既定・負＝0.05）", st2CapUsdOf("0.5", undefined) === 0.5 && st2CapUsdOf("5", undefined) === 3 && st2CapUsdOf("0.01", undefined) === 0.05 && st2CapUsdOf("abc", undefined) === 1 && st2CapUsdOf("0", undefined) === 1 && st2CapUsdOf("-1", undefined) === 0.05);
  t("係の上限が小さければ係の上限（数える額＝止める額）", st2CapUsdOf("1", "0.4") === 0.4 && st2CapUsdOf(undefined, "0.5") === 0.5 && st2CapUsdOf("1", "0.01") === 0.01);
  t("--max-usd が小さければ --max-usd（二重の守り）", st2CapUsdOf("0.3", "0.5") === 0.3);
  t("係の上限は上げない（3 と --max-usd を越えない）", st2CapUsdOf(undefined, "2") === 1 && st2CapUsdOf("10", "5") === 3);
  t("係の上限が空・空白・0・負・数でない時は見ない", ["", " ", "0", "-2", "x"].every((e) => st2CapUsdOf("1", e) === 1));

  console.log("⑨ DeepSeek の道も同じ上限で数える（③b）");
  type DsAttempt = { res: { usage: { input: number; output: number; cacheHit: number; cacheMiss: number }; model: string } | null };
  const dsHarness = (attempts: DsAttempt[], value: unknown, budget: St2Budget = { maxUsd: 1, spentUsd: 0, calls: 0, over: 0 }) => {
    const reads: Array<{ system: string; user: string; o: Record<string, unknown> }> = [], priced: Array<{ m: string; inUncached: number; cached: number; out: number }> = [];
    const deps: St2DeepseekDeps = {
      read: async (system, user, o, parse) => { reads.push({ system, user, o: { ...o } }); return { value: value === "parse" ? parse(ANSWER) : value, attempts }; },
      usdOf: (m, u) => { priced.push({ m, ...u }); return 0.001; },
    };
    return { deps, reads, priced, budget };
  };
  const dsReq: St2SendReq<St2Answer> = { system: "S", user: "U", model: "deepseek-flash", maxTokens: 200, timeoutMs: 45_000, action: "script:st2-move-predict", parse: parseMoveAnswer };
  const use1 = { input: 1000, output: 50, cacheHit: 600, cacheMiss: 400 };
  const d1 = dsHarness([{ res: { usage: use1, model: "deepseek-flash" } }], "parse");
  const dsv1 = await st2DeepseekCall(dsReq, d1.deps, d1.budget);
  t("読めた値を返し、1回を数える", !!dsv1 && dsv1.code === "返信" && d1.budget.calls === 1 && d1.reads.length === 1);
  t("送るのは関所を通った system と user・設定は台本の物", d1.reads[0]?.system === "S" && d1.reads[0]?.user === "U" && d1.reads[0]?.o.model === "deepseek-flash" && d1.reads[0]?.o.maxTokens === 200 && d1.reads[0]?.o.timeoutMs === 45_000 && d1.reads[0]?.o.action === "script:st2-move-predict");
  t("額は記録の行と同じ式（不一致＝cacheMiss・一致＝cacheHit・出力）", d1.priced.length === 1 && d1.priced[0].m === "deepseek-flash" && d1.priced[0].inUncached === 400 && d1.priced[0].cached === 600 && d1.priced[0].out === 50 && Math.abs(d1.budget.spentUsd - 0.001) < 1e-12);
  const d2 = dsHarness([{ res: { usage: { input: 1000, output: 10, cacheHit: 300, cacheMiss: 0 }, model: "" } }], null);
  const dsv2 = await st2DeepseekCall(dsReq, d2.deps, d2.budget);
  t("cacheMiss が 0 の時は input−cacheHit・答えのモデルが空なら台本のモデル・読めなくても額は数える", dsv2 === null && d2.priced[0]?.inUncached === 700 && d2.priced[0]?.cached === 300 && d2.priced[0]?.m === "deepseek-flash" && d2.budget.calls === 1 && d2.budget.spentUsd > 0);
  const d3 = dsHarness([{ res: null }, { res: { usage: use1, model: "deepseek-v4-pro" } }], "parse");
  await st2DeepseekCall(dsReq, d3.deps, d3.budget);
  t("読み直しも1回と数え、答えの無い回（つながらない）は額 0・答えのモデルで値段を引く", d3.budget.calls === 2 && d3.priced.length === 1 && d3.priced[0].m === "deepseek-v4-pro");
  const d4 = dsHarness([{ res: { usage: use1, model: "deepseek-flash" } }], "parse", { maxUsd: 0.5, spentUsd: 0.5, calls: 3, over: 0 });
  const dsv4 = await st2DeepseekCall(dsReq, d4.deps, d4.budget);
  t("上限に届いていたら呼ばない（null・呼ばなかった数を数える・額は増えない）", dsv4 === null && d4.reads.length === 0 && d4.budget.over === 1 && d4.budget.calls === 3 && d4.budget.spentUsd === 0.5);
  const d5 = dsHarness([{ res: { usage: use1, model: "deepseek-flash" } }], "parse", { maxUsd: 0.0015, spentUsd: 0, calls: 0, over: 0 });
  const dsa5 = await st2DeepseekCall(dsReq, d5.deps, d5.budget), dsb5 = await st2DeepseekCall(dsReq, d5.deps, d5.budget), dsc5 = await st2DeepseekCall(dsReq, d5.deps, d5.budget);
  t("額が上限を越えた後の番は呼ばない（2つ呼んで $0.002 ≥ $0.0015 → 3つ目は呼ばない）", !!dsa5 && !!dsb5 && dsc5 === null && d5.reads.length === 2 && d5.budget.over === 1);
  const dsTarget = P("q-ds", "2026-12-20T05:00:00.000Z", "来週の土曜に内覧できますか");
  const d6 = dsHarness([{ res: { usage: use1, model: "deepseek-flash" } }], "parse");
  const dsTr = { deepseek: <T,>(r: St2SendReq<T>) => st2DeepseekCall(r, d6.deps, d6.budget) };
  const o6 = await st2Send({ p: dsTarget, ex: [exClean, exScreen] }, { ...base, model: "deepseek-flash" }, dsTr);
  t("共通の口を通ると DeepSeek 行きは審査の事情の手本を外して送る（関所の後でだけ呼ぶ）", o6.status === "sent" && d6.reads.length === 1 && d6.reads[0].user === moveUserPrompt(dsTarget, [exClean], [], mask) && d6.budget.calls === 1);
  const o7 = await st2Send({ p: P("q-ds2", "2026-12-20T05:00:00.000Z", "1995年3月4日生まれです"), ex: [exClean] }, { ...base, model: "deepseek-flash" }, dsTr);
  t("個人の値の番は DeepSeek でも呼ばない（数えない）", o7.status === "blocked" && d6.reads.length === 1 && d6.budget.calls === 1);

  console.log(`\n${pass} pass / ${fail} fail`);
  if (fail) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
