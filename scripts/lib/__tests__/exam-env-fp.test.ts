// スイッチの指紋（scripts/lib/exam-env-fp.ts）と、使い回し・持ち越し・録音の鍵への入り方（2026-10-21）
// 実行: npx tsx scripts/lib/__tests__/exam-env-fp.test.ts（自己完結・LLM も DB も使わない。全 PASS で exit 0）
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectReaders, envFingerprintOf, defaultEnvOf, parseDotenv, envFpMismatchNote, canonValue, appReaders, isFpName, FP_EXCLUDE_RE } from "../exam-env-fp";
import { readdirSync, statSync, readFileSync } from "node:fs";
import { reuseKey } from "../exam-brain";
import { planBaseline, findCarryOver, type BaselineFile } from "../brain-exam-baseline";
import { makeCassetteFetch, cassetteRunSalt, setCassetteTag, flushCassette, type CassetteStats, type CassetteMode } from "../llm-cassette";

let fail = 0, pass = 0;
function ok(name: string, cond: boolean, detail = "") { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } }

const SRC = [
  `export function on(env = process.env) { return (env.DAY_SUBJECT_READER ?? "").trim().toLowerCase() === "on"; }`,
  `if (process.env.ACK_TOPIC_SCOPE !== "off") x(); if (process.env.ACK_TOPIC_SCOPE === "off") y();`,
  `const pii = (env.SCREENING_PII_CLAUDE ?? "on").trim().toLowerCase() !== "off";`,
  `const v = (env.STAFF_ONLY_AIX_1020 ?? "").trim().toLowerCase(); const k = process.env.ANTHROPIC_API_KEY; const m = process.env.DEEPSEEK_MODEL;`,
];
const readers = collectReaders(SRC);
const dot = parseDotenv(`﻿# Created by Vercel CLI\nLLM_ALT_PROVIDER="deepseek"\nACK_TOPIC_SCOPE=off # 本番は切っている\n`);
const fp = (env: Record<string, string | undefined>) => envFingerprintOf(env, dot, readers);

// ① 読み方
ok("読み方: === \"on\" は bool", readers.get("DAY_SUBJECT_READER")?.kind === "bool");
ok("読み方: 同じ文字の ===/!== は bool", readers.get("ACK_TOPIC_SCOPE")?.kind === "bool");
ok("読み方: 比べの無い読み方は raw", readers.get("STAFF_ONLY_AIX_1020")?.kind === "raw");
ok(".env.local: BOM・コメント・引用符", dot.LLM_ALT_PROVIDER === "deepseek" && dot.ACK_TOPIC_SCOPE === "off");
ok("bool の効く値: 既定 on の !== off", canonValue(undefined, readers.get("SCREENING_PII_CLAUDE")) === canonValue("ON", readers.get("SCREENING_PII_CLAUDE")));

// ② on と off で違う・付けない＝既定の明示と同じ
const base = { LLM_ALT_PROVIDER: "deepseek", ACK_TOPIC_SCOPE: "off", PATH: "/x", ANTHROPIC_API_KEY: "sk", DEEPSEEK_MODEL: "deepseek-flash" };
const off = fp(base), on = fp({ ...base, DAY_SUBJECT_READER: "on" }), offExplicit = fp({ ...base, DAY_SUBJECT_READER: "off" }), offUpper = fp({ ...base, DAY_SUBJECT_READER: " Off " });
ok("付けない回の指紋は空（既定）", off.hash === "" && off.text === "", JSON.stringify(off));
ok("on の指紋は空でない・名前と値が見える", on.hash !== "" && on.text === "DAY_SUBJECT_READER=on", JSON.stringify(on));
ok("付けない == 既定の値を明示（off）", offExplicit.hash === off.hash && offUpper.hash === "");
ok("鍵・秘密・モデルの選びは入らない", !on.text.includes("API_KEY") && !on.text.includes("DEEPSEEK_MODEL") && !on.text.includes("PATH"));
ok(".env.local の値と同じなら入らない（ACK_TOPIC_SCOPE=off）", fp({ ...base }).pairs.length === 0);
ok(".env.local と違えば入る（ACK_TOPIC_SCOPE を消した）", fp({ LLM_ALT_PROVIDER: "deepseek" }).text === "ACK_TOPIC_SCOPE=(unset)");
ok("raw の読み方は値で比べる", fp({ ...base, STAFF_ONLY_AIX_1020: "on" }).hash !== fp({ ...base, STAFF_ONLY_AIX_1020: "mgmt_pending" }).hash);
ok("コードに無くてもスイッチの形は入る", fp({ ...base, LINE_WATCH_NEW_THING: "on" }).text === "LINE_WATCH_NEW_THING=on");
const dEnv = defaultEnvOf({ ...base, DAY_SUBJECT_READER: "on", ACK_TOPIC_SCOPE: "on" }, fp({ ...base, DAY_SUBJECT_READER: "on", ACK_TOPIC_SCOPE: "on" }), dot);
ok("既定の環境: .env.local に無い名前は消す・ある名前は .env.local の値", !("DAY_SUBJECT_READER" in dEnv) && dEnv.ACK_TOPIC_SCOPE === "off" && fp(dEnv).hash === "");
{ // 2026-12-01 作業員L（#670）: 試験だけの相手の切り替えは前（main）の子に渡さない＝前は Claude
  const e2 = { ...base, EXAM_BRAIN_PROVIDER: "openai", EXAM_BRAIN_MODEL: "gpt-6.2-sol", EXAM_WRITER_PROVIDER: "openai", EXAM_WRITER_MODEL: "gpt-x", LLM_TEST_MODE: "deepseek-all" };
  const d2 = defaultEnvOf(e2, fp(e2), dot);
  ok("前の子に試験だけの相手の切り替えを渡さない", !("EXAM_BRAIN_PROVIDER" in d2) && !("EXAM_BRAIN_MODEL" in d2) && !("EXAM_WRITER_PROVIDER" in d2) && !("EXAM_WRITER_MODEL" in d2) && d2.LLM_TEST_MODE === "deepseek-all");
  // 2026-12-29 作業員W1（#2064）: 入口の係の切り替え（EXAM_CONDUCTOR_PROVIDER・EXAM_CONDUCTOR_MODEL）も前の子に渡さない（前は本番の構成）
  const e3 = { ...e2, EXAM_CONDUCTOR_PROVIDER: "openai", EXAM_CONDUCTOR_MODEL: "gpt-6.1-terra" };
  const d3 = defaultEnvOf(e3, fp(e3), dot);
  ok("前の子に入口の係の切り替えも渡さない", !("EXAM_CONDUCTOR_PROVIDER" in d3) && !("EXAM_CONDUCTOR_MODEL" in d3) && !("EXAM_BRAIN_PROVIDER" in d3) && d3.LLM_TEST_MODE === "deepseek-all");
}
ok("比べの注意: 同じなら null・違えば出す", envFpMismatchNote(on, on) === null && !!envFpMismatchNote(on, null)?.includes("DAY_SUBJECT_READER=on") && envFpMismatchNote(null, { hash: "" }) === null);

// ②b 2026-10-21 確かめる人: ?. の読み方・名前を文字で渡す手伝い・書き置きだけの名前も拾う
{
  const r2 = collectReaders([
    `if ((process.env?.PII_MASK_KEEP_OWNER ?? "").toLowerCase() !== "off") a();`,
    `const flag = (name: string, env: E) => (env[name] ?? "").toLowerCase() !== "off"; if (flag("ITSUDEMO_R13", env)) b(); meetingDayWordOn(process.env, "MEETING_DAY_WORD");`,
    `// 戻す OLD_AGE_MODE=off\nconst m = modeOf(process.env?.OLD_AGE_MODE);`,
    `if ((env.UP_SWITCH ?? "").toUpperCase() === "ON") c();`,
  ]);
  ok("読み方: process.env?.X も拾う（bool）", r2.get("PII_MASK_KEEP_OWNER")?.kind === "bool");
  ok("読み方: 手伝いの関数に文字で渡す名前を拾う（raw）", r2.get("ITSUDEMO_R13")?.kind === "raw" && r2.get("MEETING_DAY_WORD")?.kind === "raw");
  ok("読み方: ?. の生の読み方（raw）", r2.get("OLD_AGE_MODE")?.kind === "raw");
  ok("読み方: toUpperCase の比べは raw（安全側）", r2.get("UP_SWITCH")?.kind === "raw");
}
// ②c 本番のコード（app/）で env から読む名前は全部、指紋の対象か外す名前（漏れ＝on/off の比べが混ざる・main の取り置きにも混ざる）
{
  const files: string[] = [];
  const walk = (d: string) => { for (const n of readdirSync(d)) { if (n === "node_modules" || n === "__tests__" || n.startsWith(".")) continue; const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(?:ts|tsx|mts|js|mjs)$/.test(n) && !/\.test\./.test(n)) files.push(p); } };
  walk("app");
  const ar = appReaders(".");
  const pats = [
    /\b\w*[eE]nv\w*\??\.([A-Z][A-Z0-9_]{2,})\b/g,
    /\b\w*[eE]nv\w*(?:\?\.)?\[\s*["'`]([A-Z][A-Z0-9_]{2,})["'`]\s*\]/g,
    /\b\w*\(\s*["'`]([A-Z][A-Z0-9_]{3,})["'`]\s*,\s*[\w.?]*\benv\b/g,
    /\b\w*\(\s*[\w.?]*\benv\s*,\s*["'`]([A-Z][A-Z0-9_]{3,})["'`]/g,
  ];
  const miss = new Set<string>();
  for (const f of files) { const s = readFileSync(f, "utf8"); for (const p of pats) { p.lastIndex = 0; let m: RegExpExecArray | null; while ((m = p.exec(s))) if (!isFpName(m[1], ar) && !FP_EXCLUDE_RE.test(m[1])) miss.add(`${m[1]}（${f}）`); } }
  ok("本番のコードの env の名前は全部指紋の対象", files.length > 50 && miss.size === 0, [...miss].slice(0, 20).join(" / "));
}

// ③ 使い回しの鍵
const rk = { problemHash: "p", stage: "brain" as const, scopeKey: "s", toolKey: "t", cfgHash: "c", model: "m", kbKey: "-", dbKey: "d", convKey: "-" };
ok("使い回しの鍵: 既定（空）は旧の鍵と同じ", reuseKey({ ...rk, envFp: "" }) === reuseKey(rk));
ok("使い回しの鍵: on と off で違う", reuseKey({ ...rk, envFp: on.hash }) !== reuseKey({ ...rk, envFp: off.hash }));

// ④ main の取り置き・持ち越し: 指紋の無い古い物は既定とみる＝既定の回にだけ使う
type R = { rep: number; error?: string };
const now = Date.now();
const bf = (o: Partial<BaselineFile<R>>): BaselineFile<R> => ({ id: "q1", problemHash: "h", commit: "c", config: { args: {}, env: {} }, savedAt: new Date(now).toISOString(), fromLabel: "x", rows: [{ rep: 1 }], ...o });
const plan = (b: BaselineFile<R>, envFp?: string) => planBaseline([{ id: "q1", hash: "h" }], new Map([["q1", b]]), 1, { envFp, now });
ok("取り置き: 古い（指紋なし）は既定の回で使う", plan(bf({}), "").reuse.includes("q1"));
ok("取り置き: 古い（指紋なし）は on の回では使わない", plan(bf({}), on.hash).run.includes("q1"));
ok("取り置き: on の答えは既定の回で使わない", plan(bf({ envFp: on.hash }), "").run.includes("q1"));
ok("取り置き: 同じ指紋なら使う", plan(bf({ envFp: on.hash }), on.hash).reuse.includes("q1"));
const keyOf = () => "k";
ok("持ち越し: 古い（指紋なし）は既定に持ち越す", !!findCarryOver([bf({})], { hash: "h" }, { key: "k", keyOf, envFp: "" }, 1, { now }));
ok("持ち越し: on の答えは既定に持ち越さない", !findCarryOver([bf({ envFp: on.hash })], { hash: "h" }, { key: "k", keyOf, envFp: "" }, 1, { now }));

// ⑤ 録音の鍵: 指紋・回
const A = "api.anthropic.com";
ok("録音の印: 既定・1回目は印なし", cassetteRunSalt({ envFp: "", host: A, action: "brain_full", rep: "1", mode: "replay" }) === "");
ok("録音の印: on は env の印", cassetteRunSalt({ envFp: on.hash, host: A, action: "brain_full", rep: "1", mode: "replay" }) === `\n#env=${on.hash}`);
ok("録音の印: 判定（DeepSeek 直・名札なし）には env の印を足さない", cassetteRunSalt({ envFp: on.hash, host: "api.deepseek.com", action: null, rep: "1", mode: "replay" }) === "");
ok("録音の印: 2回目は rep の印（判定も）", cassetteRunSalt({ envFp: "", host: "api.deepseek.com", action: null, rep: "2", mode: "replay" }) === "\n#rep=2");
ok("録音の印: strict は rep の印を足さない", cassetteRunSalt({ envFp: "", host: A, action: "brain_full", rep: "2", mode: "strict" }) === "");
ok("録音の印: LLM_CASSETTE_REP=off で rep の印を止める", cassetteRunSalt({ envFp: "", host: A, action: "brain_full", rep: "3", mode: "record", env: { LLM_CASSETTE_REP: "off" } }) === "");

(async () => {
  const dir = mkdtempSync(join(tmpdir(), "envfp-cassette-"));
  const stats = (mode: CassetteMode): CassetteStats => ({ mode, dir, total: { real: 0, realUsd: 0, replayed: 0, replayUsd: 0, missed: 0, unrecordable: 0 }, byAction: new Map(), byTag: new Map(), misses: [] });
  let calls = 0;
  const inner = async () => { calls++; return new Response(JSON.stringify({ model: "deepseek-v4-pro", content: [{ type: "text", text: `答え${calls}` }], usage: { input_tokens: 10, output_tokens: 2 } }), { status: 200, headers: { "content-type": "application/json" } }); };
  const req = { method: "POST", headers: { "content-type": "application/json", "x-sumora-llm-action": "brain_full" }, body: JSON.stringify({ messages: [{ role: "user", content: "同じ要求" }] }) };
  const run = async (envFp: string, rep: string, mode: CassetteMode = "replay") => {
    setCassetteTag({ problem: "q192", rep });
    const f = makeCassetteFetch(inner as never, { mode, dir, stats: stats(mode), env: { LLM_TEST_MODE: "deepseek-all" }, envFp, log: () => {} });
    const r = await f("https://api.anthropic.com/v1/messages", req); const t = await r.text(); await flushCassette();
    return { t, replay: r.headers.get("x-llm-cassette") === "replay" };
  };
  const onR = await run(on.hash, "1");
  const offR = await run("", "1");
  ok("録音: on の後の off（既定）は on の答えを再生しない", !offR.replay && offR.t !== onR.t, JSON.stringify({ onR, offR }));
  const offAgain = await run("", "1");
  ok("録音: 同じ off・1回目の別の実行は再生する", offAgain.replay && offAgain.t === offR.t);
  const rep2 = await run("", "2");
  ok("録音: 別の実行の2回目は1回目を再生しない（独立な確かめ）", !rep2.replay && rep2.t !== offR.t);
  const rep2Strict = await run("", "2", "strict");
  ok("録音: strict の2回目は回を足して録った答えを返す（無ければ旧の鍵）", rep2Strict.replay && rep2Strict.t === rep2.t, JSON.stringify({ rep2Strict, rep2 }));
  const rep3Strict = await run("", "3", "strict");
  ok("録音: strict で回の録音が無い時は旧の鍵（1回目の録音）を返す", rep3Strict.replay && rep3Strict.t === offR.t, JSON.stringify(rep3Strict));
  rmSync(dir, { recursive: true, force: true });
  console.log(`exam-env-fp: ${pass} PASS / ${fail} FAIL`);
  if (fail) process.exitCode = 1;
})();
// 2026-11-29 作業員L: 段階で読む口（stageOn("X", null, env)・stageOnNow("X", conv)）も読む名前に入る
{
  const { collectReaders } = require("../exam-env-fp") as typeof import("../exam-env-fp");
  const m = collectReaders(['if (stageOn("AAA_SW", null, env, [])) x();', 'await stageOnNow("BBB_SW", conversationId);']);
  if (!m.has("AAA_SW") || !m.has("BBB_SW")) throw new Error("段階で読む口が拾えない");
  // 2026-12-10 作業員C: stagedOnGlobal("X")（env 無し・property-thread.ts の実物の形）も拾う
  const mg = collectReaders(['const named = stagedOnGlobal("EEE_GLOBAL") ? a : b;']);
  if (!mg.has("EEE_GLOBAL")) throw new Error("stagedOnGlobal の段階の口が拾えない");
  // 2026-12-09 作業員L2代目: 名前を変数に置いてから読む形（app/lib/brain-cond-object-guard.ts の実物の形）
  const m2 = collectReaders([
    'export function g1(env = process.env): boolean {\n  const g = (globalThis as { __switchStagedOn?: StagedFn }).__switchStagedOn;\n  const name = "CCC_GUARD";\n  return g ? g(name, env, { kind: "off" }) : (env[name] ?? "").trim().toLowerCase() === "on";\n}',
    'const name = "DDD_LABEL"; console.log(name);',
  ]);
  if (!m2.has("CCC_GUARD")) throw new Error("名前を変数に置いて読む形が拾えない");
  if (m2.has("DDD_LABEL")) throw new Error("env で読まない const name まで拾った");
  const arNow = appReaders(".");
  for (const nm of ["BRAIN_COND_OBJECT_GUARD", "ACK_OPENER_EITHER", "COMMUTE_COLUMN_PLACE", "NEW_ARRIVAL_SENT_ROOM_ONLY", "REACTION_PASS_WIDE"]) if (!arNow.has(nm)) throw new Error(`app/ の ${nm} が読む名前に入らない`);
  console.log("exam-env-fp の段階の口 ok");
}
// 2026-12-12 作業員C: 名前の表を stagedOn(表[i].name) で読む形（company-facts-staged の COMPANY_FACT_PRORATED_MGMT）
{
  const tbl = collectReaders([`export const STAGED_X_TABLE = [
  { name: "AAA_FACT_ONE" }, // 説明
  { name: "AAA_FACT_TWO" },
] as const;
export function on(env) { return STAGED_X_TABLE.map((_, i) => i).filter((i) => stagedOn(STAGED_X_TABLE[i].name, env, STAGE_OFF)); }`]);
  if (!tbl.has("AAA_FACT_ONE") || !tbl.has("AAA_FACT_TWO")) throw new Error("stagedOn(表[i].name) の表の名前が読む名前に入らない");
  const reg = collectReaders([`export const STAGED_SWITCHES = [
  { name: "BBB_ONLY_IN_TABLE", defaultStage: { kind: "off" } },
];
for (const s of STAGED_SWITCHES) register(s.name);`]);
  if (reg.has("BBB_ONLY_IN_TABLE")) throw new Error("段の表（stagedOn に添字で渡さない名簿）まで読む名前にした");
  if (!appReaders(".").has("COMPANY_FACT_PRORATED_MGMT")) throw new Error("app/ の COMPANY_FACT_PRORATED_MGMT が読む名前に入らない");
  console.log("exam-env-fp の名前の表 ok");
}
// 2026-12-27 作業員W1（#1943・統括役 12/27 23時台の決め）: 名前を定数（const X = "名前"）に置いて読む口に渡す形も読む名前に入る・指紋にも入る。
//   悪い入力: 定義だけで読む口に渡さない定数・名前が2つに割れる export・本当に読まない名前は今まで通り止まる
{
  const { collectReaders, envFingerprintOf, appReaders, FP_SWITCH_RE } = require("../exam-env-fp") as typeof import("../exam-env-fp");
  const { checkEnvNames } = require("../exam-env-check") as typeof import("../exam-env-check");
  const { cassetteRunSalt } = require("../llm-cassette") as typeof import("../llm-cassette");
  const bad = (msg: string): never => { throw new Error(`定数の名前: ${msg}`); };
  const r = collectReaders([
    // 実物の形（aix-catalog-decided.ts・nanisotsu-first-entrance.ts）: 同じファイルの export const を stagedOnGlobal に渡す
    'export const FOO_SW = "FOO_CONST_SWITCH";\nexport function fooOn(env = process.env) { return stagedOnGlobal(FOO_SW, env); }',
    // 手伝いの口 g(X, env, …)（__switchStagedOn）
    'const BAR_SW = "BAR_CONST_SWITCH";\nexport function barOn(env = process.env) { const g = (globalThis as any).__switchStagedOn; return g ? g(BAR_SW, env, { kind: "off" }) : false; }',
    // env[X]
    'const BAZ_ENV = "BAZ_BRACKET_NAME";\nif ((process.env[BAZ_ENV] ?? "").trim() === "on") x();',
    // 他のファイルの export を読む口に渡す
    'export const QUX_SW = "QUX_CROSS_SWITCH";',
    'import { QUX_SW } from "./qux";\nif (stagedOn(QUX_SW, null, env)) y();',
    // 悪い入力: 定義だけ（読む口に渡さない）
    'export const UNUSED_SW = "UNUSED_CONST_SWITCH";\nconsole.log(UNUSED_SW);',
    // 悪い入力: 同じ名前の export が2つの名前に割れる（どちらとも決めない）
    'export const AMB_SW = "AMB_ONE_SWITCH";',
    'export const AMB_SW = "AMB_TWO_SWITCH";',
    'if (stagedOnGlobal(AMB_SW, env)) z();',
    // 同じファイルに同じ名前の定数が2つ: 手前の定義だけを読む（後ろの読まない定義は入れない）
    'function a(env) { const nm = "NEAR_ONE_SWITCH"; return stagedOnGlobal(nm, env); }\nfunction b(env) { const nm = "NEAR_TWO_SWITCH"; console.log(nm); }',
  ]);
  for (const n of ["FOO_CONST_SWITCH", "BAR_CONST_SWITCH", "BAZ_BRACKET_NAME", "QUX_CROSS_SWITCH", "NEAR_ONE_SWITCH"]) if (r.get(n)?.kind !== "raw") bad(`${n} が読む名前に入らない`);
  for (const n of ["UNUSED_CONST_SWITCH", "AMB_ONE_SWITCH", "AMB_TWO_SWITCH", "NEAR_TWO_SWITCH"]) if (r.has(n)) bad(`読む口に渡していない ${n} まで読む名前にした`);
  // 積む時の点検: 定数の形で読む名前は通る・定義だけの名前と本当に読まない名前は今まで通り止まる
  const c = checkEnvNames({ FOO_CONST_SWITCH: "on", UNUSED_CONST_SWITCH: "on", TOTALLY_UNREAD_SWITCH_X: "on" }, r);
  if (!c.ok.includes("FOO_CONST_SWITCH")) bad("積む時の点検が定数の形の名前を止めた");
  if (c.unread.map((u) => u.name).sort().join() !== "TOTALLY_UNREAD_SWITCH_X,UNUSED_CONST_SWITCH") bad(`読まない名前が止まらない（${c.unread.map((u) => u.name).join()}）`);
  // 指紋: 名前の頭の決まり（FP_SWITCH_RE）に当たらない定数の名前でも、on の脚の指紋は off と違う＝録音の鍵も別（off の答えを使わない）
  if (FP_SWITCH_RE.test("FOO_CONST_SWITCH")) bad("試験の前提が崩れた（FOO_ が名前の頭の決まりに入った）");
  const fpOff = envFingerprintOf({}, {}, r), fpOn = envFingerprintOf({ FOO_CONST_SWITCH: "on" }, {}, r);
  if (fpOff.hash !== "" || fpOn.hash === "" || fpOn.text !== "FOO_CONST_SWITCH=on") bad(`on の脚の指紋が off と同じ（${fpOn.text}）`);
  const A = "api.anthropic.com";
  if (cassetteRunSalt({ envFp: fpOn.hash, host: A, action: "brain_fresh", rep: "1", mode: "record" }) === cassetteRunSalt({ envFp: fpOff.hash, host: A, action: "brain_fresh", rep: "1", mode: "record" })) bad("on と off の録音の鍵が同じ");
  // 悪い入力: 読む口に渡さない定数の名前は指紋に入らない（今まで通り）
  if (envFingerprintOf({ UNUSED_CONST_SWITCH: "on" }, {}, r).hash !== "") bad("読まない定数の名前が指紋に入った");
  // 実物（app/）: 12/27 に網が拾えなかった4つ（AIX_CATALOG_DECIDED は #1943 の合流の後にある）が読む名前に入り、積む時の点検を通る
  const ar = appReaders(".");
  const real = ["NANISOTSU_FIRST_ENTRANCE", "AIX_PICKER_MOVE_1219", "BRAIN_AIX_REGISTRY_FACTS", ...(require("node:fs").existsSync("app/lib/aix-catalog-decided.ts") ? ["AIX_CATALOG_DECIDED"] : [])];
  for (const n of real) if (!ar.has(n)) bad(`app/ の ${n} が読む名前に入らない`);
  const cr = checkEnvNames(Object.fromEntries(real.map((n) => [n, "on"])), ar);
  if (cr.unread.length) bad(`積む時の点検が止める（${cr.unread.map((u) => u.name).join()}）`);
  if (envFingerprintOf({ NANISOTSU_FIRST_ENTRANCE: "on" }, {}, ar).hash === "") bad("NANISOTSU_FIRST_ENTRANCE=on の指紋が off と同じ");
  console.log(`exam-env-fp の定数の名前 ok（実物 ${real.length}）`);
}
// 2026-12-29 作業員W2（台帳 #2072 の A・統括役 12/29 14:55「直し A と B は1組で」）: 段で読むスイッチは名前に KEY 等があっても指紋に入る
//   （12/29 の nmk1890-off と nmk1890-on が同じ指紋 c3bc65700c になり、下ごしらえが on の脚を飛ばして 25問全部で鍵が要る読みが欠けた穴）。
//   悪い入力: 本物の鍵の読み方（env.X・env["X"]・手伝いの口・const name・定数を手伝いに渡す）・試験の道具の頭（CRON_）・段の名前を渡さない時（12/29 より前と同じ）は入らない
{
  const M = require("../exam-env-fp") as typeof import("../exam-env-fp");
  const { cassetteRunSalt } = require("../llm-cassette") as typeof import("../llm-cassette");
  const bad = (msg: string): never => { throw new Error(`段の名前（#2072）: ${msg}`); };
  // ① 入れ物: 外す名前の1本は「秘密の形」と「道具」の和で、12/29 より前と同じ文字（段の名前を渡さない時の外し方は1字も変わらない）
  const OLD = "KEY|SECRET|TOKEN|PASSWORD|_URL$|^NEXT_PUBLIC_SUPABASE|^(?:LLM_|EXAM_|BRAIN_EXAM_|REPLAY_|NODE_|VERCEL|CRON_|TEST_CLOCK|DEEPSEEK_MODEL$|CLAUDE_\\w*MODEL|CLAUDE_SONNET55_ACTIONS$|TZ$|CI$|PATH$|HOME$|TEMP$|TMP$|PWD$|SHELL$|USER|LANG$|TERM)";
  if (M.FP_EXCLUDE_RE.source !== OLD) bad(`外す名前の1本が 12/29 より前と違う（${M.FP_EXCLUDE_RE.source}）`);
  for (const n of ["NEAR_MAP_KEY", "ANTHROPIC_API_KEY", "CRON_SECRET", "EXAM_MAX_USD", "CRON_LOG_TRIGGER", "NEXT_PUBLIC_SUPABASE_URL", "BRAIN_FOO", "DAY_SUBJECT_READER", "SUPABASE_URL", "PATH", "LLM_TEST_MODE"])
    if (M.FP_EXCLUDE_RE.test(n) !== (M.FP_SECRET_SHAPE_RE.test(n) || M.FP_TOOL_RE.test(n))) bad(`秘密の形と道具の和になっていない: ${n}`);
  // ② 網（collectReaders の1か所）: 段の口（stagedOn 系の1つ目に文字・定数・表[i].name）に渡す名前と段の表の行だけが段の名前
  const stage = new Set<string>();
  const src = [
    // 実物の形（app/lib/near-map-key.ts・brain-input-key.ts）
    'export const nearMapKeyOn = (env = ENV0()) => stagedOn("NEAR_MAP_KEY", env, STAGE_OFF);',
    'const strict = stagedOnGlobal("BRAIN_INPUT_KEY_STRICT", env);',
    // 定数で渡す形・表[i].name の形
    'export const QQ_SW = "QQ_TOKEN_SWITCH";\nexport function qqOn(env = process.env) { return stagedOnGlobal(QQ_SW, env); }',
    'export const TBL = [\n  { name: "TT_KEY_ONE" },\n] as const;\nexport function tOn(env) { return TBL.map((_, i) => i).filter((i) => stagedOn(TBL[i].name, env, STAGE_OFF)); }',
    // 段の表の行（段の名前だけ・読む名前には入れない）
    'export const STAGED_SWITCHES = [\n  { name: "REG_ONLY_KEY_SW", defaultStage: { kind: "off" } },\n];',
    // 悪い入力: 本物の鍵の読み方
    'const k = process.env.ANTHROPIC_API_KEY; const t = process.env["LINE_CHANNEL_ACCESS_TOKEN"];',
    'const s = readSecret("SUPABASE_SERVICE_ROLE_KEY", env);',
    'function f(env) { const name = "OPENAI_API_KEY"; return env[name]; }',
    'const OAI = "DEEPSEEK_API_KEY"; const w = pick(OAI, env);',
    // 道具の頭の段の名前（段の名前には入るが指紋には入らない）
    'export const cronTriggerOn = (env = process.env) => stagedOnGlobal("CRON_LOG_TRIGGER", env, { kind: "all" });',
  ];
  const r = M.collectReaders(src, { stageNames: stage });
  const r0 = M.collectReaders(src);
  if (JSON.stringify([...r.entries()].sort()) !== JSON.stringify([...r0.entries()].sort())) bad("段の名前を集めると読み方の Map が変わった");
  for (const n of ["NEAR_MAP_KEY", "BRAIN_INPUT_KEY_STRICT", "QQ_TOKEN_SWITCH", "TT_KEY_ONE", "REG_ONLY_KEY_SW", "CRON_LOG_TRIGGER"]) if (!stage.has(n)) bad(`段の名前に入らない: ${n}`);
  for (const n of ["ANTHROPIC_API_KEY", "LINE_CHANNEL_ACCESS_TOKEN", "SUPABASE_SERVICE_ROLE_KEY", "OPENAI_API_KEY", "DEEPSEEK_API_KEY"]) {
    if (stage.has(n)) bad(`本物の鍵の読み方を段の名前にした: ${n}`);
    if (M.isFpName(n, r, stage)) bad(`本物の鍵が指紋の名前になった: ${n}`);
  }
  if (r.has("REG_ONLY_KEY_SW")) bad("段の表の行だけの名前を読む名前にした（コードが読まない名前の関所が止めなくなる）");
  // ③ 指紋: 段の名前を渡すと on と off が別の指紋・使い回しの鍵も録音の鍵も別・前（main）の子は既定に戻す。渡さない時は 12/29 より前と同じ（＝穴の再現）
  const off = M.envFingerprintOf({}, {}, r, stage), on = M.envFingerprintOf({ NEAR_MAP_KEY: "on" }, {}, r, stage);
  if (off.hash !== "" || on.hash === "" || on.text !== "NEAR_MAP_KEY=on") bad(`on の脚の指紋（${on.text}）`);
  const oldOn = M.envFingerprintOf({ NEAR_MAP_KEY: "on" }, {}, r);
  if (oldOn.hash !== off.hash) bad("段の名前を渡さない時の外し方が変わった（12/29 より前は KEY の形で外していた＝on と off が同じ指紋）");
  if (M.envFingerprintOf({ QQ_TOKEN_SWITCH: "on" }, {}, r, stage).text !== "QQ_TOKEN_SWITCH=on" || M.envFingerprintOf({ TT_KEY_ONE: "all" }, {}, r, stage).text !== "TT_KEY_ONE=all") bad("定数・表の形の段の名前が指紋に入らない");
  const withKey = M.envFingerprintOf({ ANTHROPIC_API_KEY: "sk-aaa", OPENAI_API_KEY: "sk-ccc", NEAR_MAP_KEY: "on" }, { ANTHROPIC_API_KEY: "sk-bbb" }, r, stage);
  if (withKey.text !== "NEAR_MAP_KEY=on" || withKey.text.includes("sk-")) bad(`本物の鍵の値が指紋に入った（${withKey.pairs.map(([k]) => k).join(",")}）`);
  if (M.isFpName("CRON_LOG_TRIGGER", r, stage) || M.envFingerprintOf({ CRON_LOG_TRIGGER: "off" }, {}, r, stage).hash !== "") bad("道具の頭（CRON_）の段の名前が指紋に入った");
  if (reuseKey({ ...rk, envFp: on.hash }) === reuseKey({ ...rk, envFp: off.hash })) bad("使い回しの鍵が on と off で同じ");
  const salt = (h: string) => cassetteRunSalt({ envFp: h, host: "api.anthropic.com", action: "brain_fresh", rep: "1", mode: "record" });
  if (salt(on.hash) === salt(off.hash)) bad("録音の鍵が on と off で同じ");
  const mainEnv = M.defaultEnvOf({ NEAR_MAP_KEY: "on", LLM_TEST_MODE: "deepseek-all" }, on, {});
  if ("NEAR_MAP_KEY" in mainEnv || mainEnv.LLM_TEST_MODE !== "deepseek-all") bad("前（main）の子の env に on の段のスイッチが残る");
  if (M.defaultEnvOf({ NEAR_MAP_KEY: "on" }, oldOn, {}).NEAR_MAP_KEY !== "on") bad("試験の前提が崩れた（12/29 より前は前の子に on が残っていた＝その再現）");
  if (M.isSecretEnvName("NEAR_MAP_KEY", stage) || !M.isSecretEnvName("NEAR_MAP_KEY") || !M.isSecretEnvName("ANTHROPIC_API_KEY", stage) || M.isSecretEnvName("DAY_SUBJECT_READER")) bad("秘密の形の決め（isSecretEnvName）");
  // ④ 実物（app/）: 秘密の形の段の名前5つが指紋の名前・道具の頭は外す・秘密の形の段の名前は全部段の表の行にある（本物の鍵が段の口から混ざらない）
  const ar = M.appReaders("."), as = M.appStageNames(".");
  const five = ["NEAR_MAP_KEY", "NEAR_MAP_KEY_RECORD", "BRAIN_INPUT_KEY_STRICT", "DEPOSIT_KEY_FILL", "FC_REVISION_KEEP_BRAIN_KEY"];
  for (const n of five) { if (!as.has(n)) bad(`app/ の ${n} が段の名前に入らない`); if (!M.isFpName(n, ar, as)) bad(`app/ の ${n} が指紋の名前にならない`); if (M.isFpName(n, ar)) bad(`試験の前提が崩れた（段の名前を渡さないのに ${n} が指紋の名前）`); }
  if (!as.has("CRON_LOG_TRIGGER") || M.isFpName("CRON_LOG_TRIGGER", ar, as)) bad("app/ の CRON_LOG_TRIGGER（道具の頭）の扱い");
  const regSrc = readFileSync("app/lib/switch-stage.ts", "utf8");
  const reg = new Set<string>(); { const re = /\{\s*name\s*:\s*["'`]([A-Z][A-Z0-9_]{3,})["'`]\s*,\s*defaultStage\s*:/g; let m: RegExpExecArray | null; while ((m = re.exec(regSrc))) reg.add(m[1]); }
  if (reg.size < 100) bad(`段の表の行が読めない（${reg.size}）`);
  const secretStage = [...as].filter((n) => M.FP_SECRET_SHAPE_RE.test(n) && !M.FP_TOOL_RE.test(n));
  const notInReg = secretStage.filter((n) => !reg.has(n));
  if (notInReg.length) bad(`秘密の形の段の名前が段の表に無い（本物の鍵が段の口から混ざったかもしれない）: ${notInReg.join(",")}`);
  for (const n of five) if (!secretStage.includes(n)) bad(`秘密の形の段の名前に ${n} が無い`);
  const realSecrets = [...ar.keys()].filter((n) => M.FP_SECRET_SHAPE_RE.test(n) && !as.has(n));
  if (realSecrets.length < 3) bad(`試験の前提: app/ が読む本物の鍵が少なすぎる（${realSecrets.length}）`);
  for (const n of realSecrets) if (M.isFpName(n, ar, as)) bad(`app/ の本物の鍵 ${n} が指紋の名前になった`);
  const fpOn = M.examEnvFingerprint({ NEAR_MAP_KEY: "on" }, "."), fpOff = M.examEnvFingerprint({}, ".");
  if (fpOn.hash === fpOff.hash || !fpOn.text.includes("NEAR_MAP_KEY=on")) bad(`examEnvFingerprint の on と off が同じ（${fpOn.text}）`);
  if (!M.examEnvFingerprintVsBase({ NEAR_MAP_KEY: "on" }, ".").text.includes("NEAR_MAP_KEY=on")) bad("examEnvFingerprintVsBase（下ごしらえと brain-exam の印の指紋）に段の名前が入らない");
  // 止める: EXAM_ENV_FP_STAGE_NAMES=off＝12/29 より前の外し方（on と off が同じ指紋）
  if (M.fpStageNamesOf({ EXAM_ENV_FP_STAGE_NAMES: " OFF " }) !== undefined || M.fpStageNamesOf({}) !== as) bad("止めるスイッチ（fpStageNamesOf）");
  if (M.examEnvFingerprint({ NEAR_MAP_KEY: "on", EXAM_ENV_FP_STAGE_NAMES: "off" }, ".").hash !== M.examEnvFingerprint({ EXAM_ENV_FP_STAGE_NAMES: "off" }, ".").hash) bad("EXAM_ENV_FP_STAGE_NAMES=off で 12/29 より前の外し方に戻らない");
  // ⑤ つなぎ: brain-exam の構成のスイッチ（meta.switches）も同じ決め（段の名前は KEY の形でも残す）
  const be = readFileSync("scripts/brain-exam.ts", "utf8");
  if (!be.includes("const metaStageNames = fpStageNamesOf(process.env);") || !be.includes("&& (!/KEY|SECRET|TOKEN/.test(k) || !!metaStageNames?.has(k))).sort())")) bad("brain-exam の meta.switches が段の名前の決めを使っていない");
  if (be.includes("&& !/KEY|SECRET|TOKEN/.test(k)).sort())")) bad("brain-exam の meta.switches に前の外し方が残る");
  console.log(`exam-env-fp の段の名前 ok（秘密の形の段の名前 ${secretStage.length}・本物の鍵 ${realSecrets.length} は外す）`);
}
