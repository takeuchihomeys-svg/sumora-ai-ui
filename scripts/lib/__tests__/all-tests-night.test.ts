// scripts/lib/__tests__/all-tests-night.test.ts — 全部の試験の晩の回し（台帳 #1709 ②・統括役 12/25 05:05・KB 02bcc683）
//   実行: npx tsx scripts/lib/__tests__/all-tests-night.test.ts（網に出ない: 門の確かめは 192.0.2.1（例の置き場・届かない）と .invalid（引けない名）だけ）
//   止める物: 回す順（まだ → 古い → 小さい）／落ちた日（落ち続けの初め・OK で消える）／門の訳（DB の偽の宛先・LLM・子の env・本物の env・網）／
//     要約と朝の1行（落ちている・門で止めた・7日で回っていない）／外す名簿の点検と、名簿そのもの／
//     門そのもの（本物の子で: fetch・http・net・dns・倉庫の .env.local・--env-file の子・env を渡した孫は止まる・手元と一時の置き場は通る）／
//     1本の回し（OK・落ち・時間切れで木ごと切る）／2つの回し方（偽の DB あり → 落ちたらなし）の表と本物の子での6つの形／
//     子の env（鍵の形と env のファイルの名を外す）／既知の赤は数えるが赤の線に入れない／回している間に増えた変更／書くかの決め
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  orderForNight, nextTestState, guardReasonOf, summarizeAll, morningOf, excludedListProblems, isFailingMark, DUMMY_DB_HOST, DUMMY_DB_ENV, EXCLUDED_LIST_PATH, EXCLUDE_REASONS,
  combineRuns, shouldRetryPlain, newDirtyOf, writePlanOf,
  type StateFile, type TestState, type ExcludedRow, type OneRun,
} from "../all-tests-night";
import { compareVersion, resolveTsxCli, runTestFile, runTestGuarded, envFileNamesOf, testBaseEnvOf, knownRedTestsOf, readGuardLog, foreignTsconfigOf } from "../run-test-file";
import { isTestPath, outcomeOf, childEnvOf } from "../changed-tests";

let ok = 0;
const results: Array<Promise<void>> = [];
const t = (name: string, fn: () => void | Promise<void>) => {
  results.push((async () => {
    try { await fn(); ok++; console.log(`  OK  ${name}`); } catch (e) { console.log(`  NG  ${name}: ${e instanceof Error ? e.message : String(e)}`); process.exitCode = 1; }
  })());
};
const ROOT = join(__dirname, "..", "..", "..");
const st = (at: string, mark: TestState["mark"], extra: Partial<TestState> = {}): TestState => ({ at, mark, sec: 1, last: "", since: null, okAt: null, sha: "x", ...extra });

t("回す順: まだ回していない物（小さい順）→ 前に回したのが古い順 → 同じ時刻なら小さい順", () => {
  const size: Record<string, number> = { a: 300, b: 100, c: 200, d: 50, e: 10 };
  const state = { a: st("2026-12-20T00:00:00Z", "OK"), d: st("2026-12-24T00:00:00Z", "OK"), e: st("2026-12-24T00:00:00Z", "NG") };
  assert.deepEqual(orderForNight(["a", "b", "c", "d", "e"], state, (x) => size[x]), ["b", "c", "a", "e", "d"]);
});

t("落ちた日: 落ち続けの初めの晩を残す・OK で消えて okAt が付く・門の記録は重ねず5つまで", () => {
  const s1 = nextTestState(undefined, { mark: "NG", sec: 1.23, last: "1 failed" }, "2026-12-24T14:00:00Z", "2026-12-24", "aaa");
  assert.equal(s1.since, "2026-12-24"); assert.equal(s1.okAt, null); assert.equal(s1.sec, 1.2);
  const s2 = nextTestState(s1, { mark: "TO", sec: 120, last: "" }, "2026-12-25T14:00:00Z", "2026-12-25", "bbb");
  assert.equal(s2.since, "2026-12-24", "時間切れも落ち続け");
  const s3 = nextTestState(s2, { mark: "OK", sec: 2, last: "ok" }, "2026-12-26T14:00:00Z", "2026-12-26", "ccc");
  assert.equal(s3.since, null); assert.equal(s3.okAt, "2026-12-26T14:00:00Z");
  const s4 = nextTestState(s3, { mark: "NG", sec: 2, last: "x" }, "2026-12-27T14:00:00Z", "2026-12-27", "ddd");
  assert.equal(s4.since, "2026-12-27", "OK の後の落ちは新しい晩から"); assert.equal(s4.okAt, "2026-12-26T14:00:00Z");
  const g = nextTestState(undefined, { mark: "GUARD", sec: 1, last: "", guard: Array.from({ length: 8 }, (_, i) => ({ kind: "網（fetch）", detail: i < 4 ? "x.invalid" : `h${i}` })) }, "2026-12-24T14:00:00Z", "2026-12-24", "a");
  assert.deepEqual(g.guard, ["網（fetch）: x.invalid", "網（fetch）: h4", "網（fetch）: h5", "網（fetch）: h6", "網（fetch）: h7"]);
  assert.equal(isFailingMark("GUARD"), true); assert.equal(isFailingMark("OK"), false);
});

t("門の訳: 偽の DB の宛先＝DB・LLM の宛先＝LLM・--env-file の子＝子の env・倉庫の .env＝本物の env・ほかの網＝網", () => {
  assert.equal(guardReasonOf([{ kind: "網（fetch）", detail: DUMMY_DB_HOST }]), "db");
  assert.equal(guardReasonOf([{ kind: "網（dns）", detail: "api.anthropic.com" }]), "llm");
  assert.equal(guardReasonOf([{ kind: "子が本物の env を読む", detail: "spawnSync npx tsx --env-file=.env.local x.ts" }]), "child_env");
  assert.equal(guardReasonOf([{ kind: "本物の env（読み）", detail: ".env.local" }]), "env");
  assert.equal(guardReasonOf([{ kind: "網（接続）", detail: "192.0.2.1" }]), "net");
  assert.equal(guardReasonOf([{ kind: "網（接続）", detail: "192.0.2.1" }, { kind: "網（fetch）", detail: DUMMY_DB_HOST }]), "db", "DB が一番強い");
  assert.equal(guardReasonOf([]), null);
  assert.equal(DUMMY_DB_ENV.NEXT_PUBLIC_SUPABASE_URL, `https://${DUMMY_DB_HOST}`); assert.match(DUMMY_DB_HOST, /\.invalid$/, "偽の宛先は名前の引けない .invalid");
});

const NOW = Date.parse("2026-12-25T21:00:00Z");
const baseState = (firstAt: string): StateFile => ({ v: 1, firstAt, tests: {
  "app/lib/__tests__/a.test.ts": st("2026-12-25T14:00:00Z", "OK"),
  "app/lib/__tests__/b.test.ts": st("2026-12-25T14:01:00Z", "NG", { since: "2026-12-23", last: "2 failed" }),
  "scripts/lib/__tests__/c.test.ts": st("2026-12-25T14:02:00Z", "GUARD", { since: "2026-12-25", guard: [`網（fetch）: ${DUMMY_DB_HOST}`] }),
  "tests/chrome-extension/d-v1.test.js": st("2026-12-10T14:00:00Z", "NG", { since: "2026-12-01" }),
} });
const ALL = ["app/lib/__tests__/a.test.ts", "app/lib/__tests__/b.test.ts", "scripts/lib/__tests__/c.test.ts", "tests/chrome-extension/d-v1.test.js", "app/lib/__tests__/e.test.ts", "app/lib/__tests__/x.test.ts"];
const EXCL: ExcludedRow[] = [{ test: "app/lib/__tests__/x.test.ts", reason: "db", detail: "rls を本番で読む", at: "2026-12-25" }];

t("要約: 落ちている（既知の赤も数える・古い晩の順）・門で止めた（訳つき）・まだ回していない・7日で回っていない（初めから7日を過ぎた後だけ）", () => {
  const early = summarizeAll({ all: ALL, excluded: EXCL, state: baseState("2026-12-24T13:00:00Z"), nowMs: NOW, night: "2026-12-25", sha: "abc", ranNow: [{ test: "app/lib/__tests__/a.test.ts", mark: "OK" }, { test: "app/lib/__tests__/b.test.ts", mark: "NG" }], leftNow: 3, budgetHit: true, knownRed: new Set(["tests/chrome-extension/d-v1.test.js"]) });
  assert.equal(early.total, 6); assert.equal(early.excluded, 1); assert.equal(early.considered, 5);
  assert.deepEqual(early.failing.map((f) => `${f.test}|${f.since}|${f.knownRed}`), ["tests/chrome-extension/d-v1.test.js|2026-12-01|true", "app/lib/__tests__/b.test.ts|2026-12-23|false"]);
  assert.deepEqual(early.guarded.map((g) => `${g.test}|${g.reason}`), ["scripts/lib/__tests__/c.test.ts|db"]);
  assert.equal(early.neverRun, 1, "e は名簿の外でまだ"); assert.equal(early.notRun7d, 1, "初めから7日の内: 回していない e は数えない・d は 12/10 から回っていない");
  const late = summarizeAll({ all: ALL, excluded: EXCL, state: baseState("2026-12-01T00:00:00Z"), nowMs: NOW, night: "2026-12-25", sha: "abc", ranNow: [], leftNow: 0, budgetHit: false, knownRed: new Set() });
  assert.equal(late.notRun7d, 2, "初めから7日を過ぎたら、まだの e も数える");
});

t("朝の1行: 落ちている名と落ちた日・門で止めた訳・この晩の数と上限・warn（どれかが 1 以上で一番上）", () => {
  const s = summarizeAll({ all: ALL, excluded: EXCL, state: baseState("2026-12-24T13:00:00Z"), nowMs: NOW, night: "2026-12-25", sha: "abc", ranNow: [{ test: "app/lib/__tests__/a.test.ts", mark: "OK" }, { test: "app/lib/__tests__/b.test.ts", mark: "NG" }], leftNow: 3, budgetHit: true, knownRed: new Set(["tests/chrome-extension/d-v1.test.js"]) });
  s.failing[1].lastTouch = "ea8e6adb5 12/15";
  const m = morningOf(s);
  assert.equal(m.line, "- ⚠ 全部の試験（晩の回し・#1709）: main で落ちている 1（b（12/23 から・最後の変え ea8e6adb5 12/15））・既知の赤 1・門で止めた 1（外す名簿に足す: c＝DB に触る）・この晩 2本（OK 1・時間の上限で残り 3本は次の晩）・まだ回していない 1・7日で回っていない 1・外す名簿 1／6本");
  assert.equal(m.warn, true);
  const green = morningOf({ ...s, failing: [], guarded: [], notRun7d: 0, budgetHit: false });
  assert.equal(green.warn, false); assert.match(green.line, /^- 全部の試験（晩の回し・#1709）: main で落ちている 0・門で止めた 0・この晩 2本（OK 1）/);
  // 既知の赤だけなら warn にしない（数は出す）・回している間に作業の写しが変わったら warn
  const known = morningOf({ ...s, failing: s.failing.filter((x) => x.knownRed), guarded: [], notRun7d: 0, budgetHit: false });
  assert.equal(known.warn, false); assert.match(known.line, /^- 全部の試験（晩の回し・#1709）: main で落ちている 0・既知の赤 1・門で止めた 0・/);
  const dirty = morningOf({ ...s, failing: [], guarded: [], notRun7d: 0, budgetHit: false, dirtied: [" M app/lib/x.ts", "?? tmp-out.json"] });
  assert.equal(dirty.warn, true); assert.match(dirty.line, /・回している間に作業の写しが変わった 2（ M app\/lib\/x\.ts・\?\? tmp-out\.json）・この晩/);
});

t("要約の数: 偽の DB なしでだけ通った・門の記録つきで通った・回している間に増えた変更（20まで）", () => {
  const state: StateFile = { v: 1, firstAt: "2026-12-24T13:00:00Z", tests: {
    "app/lib/__tests__/p.test.ts": st("2026-12-25T14:00:00Z", "OK", { plainOnly: true }),
    "app/lib/__tests__/q.test.ts": st("2026-12-25T14:00:00Z", "OK", { guard: [`網（fetch）: ${DUMMY_DB_HOST}`] }),
    "app/lib/__tests__/r.test.ts": st("2026-12-25T14:00:00Z", "NG", { since: "2026-12-25", plainOnly: true }),
  } };
  const s = summarizeAll({ all: Object.keys(state.tests), excluded: [], state, nowMs: NOW, night: "2026-12-25", sha: "a", ranNow: [], leftNow: 0, budgetHit: false, knownRed: new Set(), dirtied: Array.from({ length: 25 }, (_, i) => `?? f${i}`) });
  assert.equal(s.plainOnly, 1, "OK の時だけ数える"); assert.equal(s.touchedOk, 1); assert.equal(s.dirtied.length, 20);
  assert.equal(summarizeAll({ all: [], excluded: [], state, nowMs: NOW, night: "x", sha: "a", ranNow: [], leftNow: 0, budgetHit: false, knownRed: new Set() }).dirtied.length, 0, "渡さなければ空");
  // state に plainOnly を残すのは OK の時だけ
  assert.equal(nextTestState(undefined, { mark: "OK", sec: 1, last: "", plainOnly: true }, "t", "n", "s").plainOnly, true);
  assert.equal("plainOnly" in nextTestState(undefined, { mark: "NG", sec: 1, last: "", plainOnly: true }, "t", "n", "s"), false);
  assert.equal("plainOnly" in nextTestState(undefined, { mark: "OK", sec: 1, last: "" }, "t", "n", "s"), false);
});

t("2つの回し方の表: どちらかで通れば OK（なしでだけ＝plainOnly）・2回目が門の記録なしで落ちた（URL の無い落ちでない）＝NG・門の記録あり＝GUARD・時間切れは回し直さない", () => {
  const run = (mark: OneRun["mark"], hits: OneRun["hits"] = [], out = ""): OneRun => ({ mark, hits, out });
  const db = [{ kind: "網（fetch）", detail: DUMMY_DB_HOST }], net = [{ kind: "網（接続）", detail: "192.0.2.1" }];
  assert.deepEqual(combineRuns(run("OK", db), null), { mark: "OK", plainOnly: false, hits: db, from: "first" }, "ありで通る（DB に触っても門が止めて通る）");
  assert.deepEqual(combineRuns(run("NG"), run("OK")), { mark: "OK", plainOnly: true, hits: [], from: "plain" }, "なしでだけ通る（fetch の差し替えが DB の読みも受ける形）");
  assert.equal(combineRuns(run("NG"), run("NG", [], "0 passed, 1 failed")).mark, "NG", "どちらの形でも落ちる＝main で落ちている");
  assert.equal(combineRuns(run("NG", db), run("NG", [], "  ✗ 本物の落ち")).mark, "NG", "DB に触る試験が本物の理由で落ちた＝門のせいでない（2回目に記録なし）");
  assert.equal(combineRuns(run("NG", db), run("NG", [], "Error: supabaseUrl is required.")).mark, "GUARD", "DB が要る試験（2回目は URL が無くて読み込みで落ちた）");
  assert.equal(combineRuns(run("NG", net), run("NG", net)).mark, "GUARD", "網に出る試験");
  assert.equal(combineRuns(run("TO"), null).mark, "TO"); assert.equal(combineRuns(run("TO", net), null).mark, "GUARD");
  assert.equal(combineRuns(run("NG", db), null).mark, "GUARD", "1回だけ（偽の DB なし）で門の記録あり");
  assert.equal(shouldRetryPlain("NG", true), true); assert.equal(shouldRetryPlain("TO", true), false, "時間切れは回し直さない（2倍の時間を食う）");
  assert.equal(shouldRetryPlain("OK", true), false); assert.equal(shouldRetryPlain("NG", false), false, "1回目から偽の DB なしなら回し直さない");
});

t("子の env: 鍵の形の名と env のファイルに書いてある名を外す（値は読まない）・ほかは残す", () => {
  assert.deepEqual(envFileNamesOf("# 注\nA=1\nexport B = x\n  C=\n=bad\nD\n9X=1\nA=2\r\nE_F=\"q\"\n"), ["A", "B", "C", "E_F"]);
  const env = { PATH: "p", LLM_ALT_PROVIDER: "x", AUTO_STAGE_ON_FROM_EXAM: "1", OPENAI_API_KEY: "k", SUPABASE_URL: "u", HOME: "h" };
  assert.deepEqual(testBaseEnvOf(env, ["LLM_ALT_PROVIDER", "AUTO_STAGE_ON_FROM_EXAM", "NAI"]), { PATH: "p", HOME: "h" });
  assert.deepEqual(testBaseEnvOf(env, []), { PATH: "p", LLM_ALT_PROVIDER: "x", AUTO_STAGE_ON_FROM_EXAM: "1", HOME: "h" }, "名のファイルが無ければ鍵の形だけ外す");
});

// 2026-12-28 統括役（台帳 #2033・KB 7fdbc657）: 親の tsx --tsconfig が写しの外を指す時は子に渡さない（@/ が別の写しのコードを読むのを防ぐ）
t("子の env: 写しの外の tsconfig を指す TSX_TSCONFIG_PATH は外す・写しの中と値なしは今まで通り・呼び手2つが写しを渡す", () => {
  const root = join(tmpdir(), "wt-2033", "boss");
  const other = join(tmpdir(), "wt-2033", "exam-night", "tsconfig.json");
  const twin = join(tmpdir(), "wt-2033", "boss-x", "tsconfig.json");
  assert.equal(foreignTsconfigOf({}, root), null, "値なし");
  assert.equal(foreignTsconfigOf({ TSX_TSCONFIG_PATH: "  " }, root), null, "空白だけ");
  assert.equal(foreignTsconfigOf({ TSX_TSCONFIG_PATH: join(root, "tsconfig.json") }, root), null, "写しの中");
  assert.equal(foreignTsconfigOf({ TSX_TSCONFIG_PATH: "tsconfig.json" }, root), null, "相対は写しの中として読む");
  assert.equal(foreignTsconfigOf({ TSX_TSCONFIG_PATH: other }, root), other, "別の写し（exam-night）");
  assert.equal(foreignTsconfigOf({ TSX_TSCONFIG_PATH: twin }, root), twin, "名前の頭が同じ隣の写しも外");
  assert.equal(foreignTsconfigOf({ TSX_TSCONFIG_PATH: join(root, "..foo", "tsconfig.json") }, root), null, "写しの中の ..foo は中");
  assert.deepEqual(testBaseEnvOf({ PATH: "p", TSX_TSCONFIG_PATH: other }, [], root), { PATH: "p" }, "外を指す値は子に渡さない");
  assert.deepEqual(testBaseEnvOf({ PATH: "p", TSX_TSCONFIG_PATH: join(root, "tsconfig.json") }, [], root), { PATH: "p", TSX_TSCONFIG_PATH: join(root, "tsconfig.json") }, "中を指す値は残す");
  assert.deepEqual(testBaseEnvOf({ PATH: "p", TSX_TSCONFIG_PATH: other }, []), { PATH: "p", TSX_TSCONFIG_PATH: other }, "写しを渡さない呼び方は今まで通り");
  for (const f of ["scripts/changed-tests.ts", "scripts/all-tests-night.ts"]) {
    const src = readFileSync(join(ROOT, f), "utf8");
    assert.ok(/testBaseEnvOf\(process\.env, .+?, ROOT\)/.test(src), `${f}: 子の env に写しを渡す`);
    assert.ok(src.includes("foreignTsconfigOf(process.env, ROOT)"), `${f}: 外を指す時に1行の警告`);
  }
});

t("既知の赤の名簿・門の記録の読み・増えた変更・書くかの決め", () => {
  const r = mkdtempSync(join(tmpdir(), "w1-kr-"));
  try {
    mkdirSync(join(r, "tests", "chrome-extension"), { recursive: true }); mkdirSync(join(r, "scripts", "hooks"), { recursive: true });
    writeFileSync(join(r, "tests", "chrome-extension", "_known-red.json"), JSON.stringify({ red: ["x-v1.test.js"] }));
    writeFileSync(join(r, "scripts", "hooks", "lib-tests-known.json"), JSON.stringify({ knownFail: [{ file: "y.test.ts" }, {}] }));
    assert.deepEqual([...knownRedTestsOf(r)].sort(), ["app/lib/__tests__/y.test.ts", "tests/chrome-extension/x-v1.test.js"]);
    assert.equal(knownRedTestsOf(join(r, "nai")).size, 0, "名簿が無ければ空");
    writeFileSync(join(r, "g.jsonl"), `{"kind":"網（fetch）","detail":"a"}\n壊れた\n{"detail":"kind なし"}\n\n{"kind":"本物の env（読み）"}\n`);
    assert.deepEqual(readGuardLog(join(r, "g.jsonl")), [{ kind: "網（fetch）", detail: "a" }, { kind: "本物の env（読み）", detail: "" }]);
    assert.deepEqual(readGuardLog(join(r, "nai.jsonl")), []);
  } finally { rmSync(r, { recursive: true, force: true }); }
  assert.deepEqual(newDirtyOf([" M a.ts", "?? b"], [" M a.ts", "?? b", " M c.ts", "?? d/  "]), [" M c.ts", "?? d/"], "前からある変更は数えない");
  assert.deepEqual(newDirtyOf([], []), []);
  assert.deepEqual(writePlanOf({ noWrite: false, only: false, hasNodeModules: true, onMain: true }), { state: true, summary: true, why: null });
  assert.equal(writePlanOf({ noWrite: false, only: false, hasNodeModules: false, onMain: true }).state, false, "node_modules の無い写しは state も書かない（pdf の2本が落ちる）");
  assert.equal(writePlanOf({ noWrite: true, only: false, hasNodeModules: true, onMain: true }).summary, false);
  assert.deepEqual(writePlanOf({ noWrite: false, only: true, hasNodeModules: true, onMain: true }).summary, false, "--only は要約を書かない");
  assert.equal(writePlanOf({ noWrite: false, only: true, hasNodeModules: true, onMain: true }).state, true, "--only は state を書く（直した後の回し直し）");
  for (const only of [false, true]) {
    const p = writePlanOf({ noWrite: false, only, hasNodeModules: true, onMain: false });
    assert.deepEqual([p.state, p.summary], [false, false], `作業の枝（HEAD が origin/main に無い）は main の state も要約も書かない（--only=${only}）`);
    assert.match(p.why ?? "", /origin\/main/);
  }
});

t("外す名簿の点検: 無い試験・知らない訳・中身の空・重なり・名の空（自己点検: 悪い行を止める）", () => {
  const exists = (p: string) => p === "a.test.ts" || p === "b.test.ts";
  assert.deepEqual(excludedListProblems([{ test: "a.test.ts", reason: "db", detail: "x", at: "d" }], exists), []);
  const bad = excludedListProblems([{ test: "a.test.ts", reason: "db", detail: "x" }, { test: "a.test.ts", reason: "db", detail: "x" }, { test: "z.test.ts", reason: "db", detail: "x" }, { test: "b.test.ts", reason: "nope" as never, detail: "x" }, { test: "b.test.ts", reason: "net", detail: " " }, { reason: "db", detail: "x" }], exists);
  assert.deepEqual(bad, ["重なり: a.test.ts", "無い試験: z.test.ts", "知らない訳: b.test.ts（nope）", "重なり: b.test.ts", "訳の中身が空: b.test.ts", "試験の名が空の行"]);
});

t("外す名簿そのもの（scripts/lib/all-tests-excluded.json）: 点検が空・行は全部試験のファイル・訳は決まった6つ・数えた日と数え方の注がある", () => {
  const j = JSON.parse(readFileSync(join(ROOT, EXCLUDED_LIST_PATH), "utf8")) as { rows: ExcludedRow[]; note?: string; counted?: Record<string, unknown> };
  assert.deepEqual(excludedListProblems(j.rows, (p) => existsSync(join(ROOT, p))), []);
  assert.ok(j.rows.every((r) => isTestPath(r.test)), "試験のファイルだけ");
  assert.ok(j.rows.every((r) => r.reason in EXCLUDE_REASONS));
  assert.match(String(j.note ?? ""), /費用0/); assert.ok(j.counted && typeof j.counted === "object", "数えた数（候補・回した・外した）を残す");
  // 自己点検: 数と行が食い違わない・touched と modes の試験は在る試験のファイル・外す行と touched は重ならない
  const k = j as unknown as { counted: { excluded: number; guardHitButPassed: number }; touched: Array<{ test: string; kind: string; detail: string }>; modes: Record<string, { why: string; tests: string[] }> };
  assert.equal(k.counted.excluded, j.rows.length, "counted.excluded と rows の数");
  assert.equal(k.counted.guardHitButPassed, k.touched.length, "counted.guardHitButPassed と touched の数");
  const rowSet = new Set(j.rows.map((r) => r.test));
  for (const x of k.touched) {
    assert.ok(isTestPath(x.test) && existsSync(join(ROOT, x.test)), `touched の試験が無い: ${x.test}`);
    assert.ok(x.kind in EXCLUDE_REASONS && x.detail.trim(), `touched の訳: ${x.test}`);
    assert.ok(!rowSet.has(x.test), `外す行と touched が重なる: ${x.test}`);
  }
  for (const [name, m] of Object.entries(k.modes)) {
    assert.ok(m.why.trim() && m.tests.length, `modes.${name} の訳と試験`);
    for (const x of m.tests) assert.ok(isTestPath(x) && existsSync(join(ROOT, x)), `modes.${name} の試験が無い: ${x}`);
  }
});

// ── 本物の子で: 門そのもの ──
const GUARD = join(ROOT, "scripts", "lib", "test-net-guard.cjs");
const tmp = mkdtempSync(join(tmpdir(), "w1-guard-"));
const fwd = (p: string) => p.replace(/\\/g, "/");
const PROBE = `import { request } from "node:http";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import net from "node:net";
import dns from "node:dns";
const [root, tmpd] = process.argv.slice(2);
const res = {};
const t = async (k, fn) => { try { await fn(); res[k] = "通った"; } catch (e) { res[k] = (e && e.code) || "err"; } };
await t("fetch", () => fetch("http://192.0.2.1:9/x"));
await t("fetchLoop", () => fetch("http://127.0.0.1:9/x"));
await t("httpEsm", () => new Promise((ok, ng) => { const r = request({ host: "192.0.2.1", port: 9 }); r.on("error", ng); r.end(); setTimeout(ok, 300); }));
await t("net", () => new Promise((ok, ng) => { const s = net.connect(9, "192.0.2.1"); s.on("error", ng); setTimeout(() => { s.destroy(); ok(); }, 300); }));
await t("dns", () => new Promise((ok, ng) => dns.lookup("guard-check.invalid", (e) => (e ? ng(e) : ok()))));
await t("envRepo", () => readFileSync(root + "/.env.local", "utf8"));
await t("envTmp", () => readFileSync(tmpd + "/.env.local", "utf8"));
await t("childEnvFile", () => { const r = spawnSync(process.execPath, ["--env-file=.env.local", "-e", "1"]); if (r.error) throw r.error; });
await t("grandchild", () => { const r = spawnSync(process.execPath, ["-e", "fetch('http://192.0.2.1:9/').then(()=>process.exit(0),(e)=>{console.log(e.code);process.exit(3)})"], { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot }, encoding: "utf8" }); if (r.status === 3 && /TEST_GUARD_BLOCKED/.test(r.stdout)) { const e = new Error("g"); e.code = "TEST_GUARD_BLOCKED"; throw e; } if (r.status !== 0) throw new Error("孫 " + r.status); });
await t("nestedOwnLog", () => { const r = spawnSync(process.execPath, ["-e", "fetch('http://192.0.2.2:9/').then(()=>process.exit(0),(e)=>{console.log(e.code);process.exit(3)})"], { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEST_GUARD_LOG: tmpd + "/nested.jsonl", TEST_GUARD_TEST: "nested" }, encoding: "utf8" }); if (r.status === 3 && /TEST_GUARD_BLOCKED/.test(r.stdout)) { const e = new Error("g"); e.code = "TEST_GUARD_BLOCKED"; throw e; } if (r.status !== 0) throw new Error("孫 " + r.status); });
console.log("RES " + JSON.stringify(res));
`;
t("門: 網（fetch・ESM の http・net・dns）と倉庫の .env.local と --env-file の子と env を渡した孫は止まり、手元（127.0.0.1）と一時の置き場の .env.local は通る・記録に訳が残る", async () => {
  writeFileSync(join(tmp, "probe.mjs"), PROBE);
  mkdirSync(join(tmp, "envdir"), { recursive: true }); writeFileSync(join(tmp, "envdir", ".env.local"), "X=1\n");
  const log = join(tmp, "guard.jsonl");
  const env = { ...childEnvOf(process.env), NODE_OPTIONS: `--require "${fwd(GUARD)}"`, TEST_GUARD_LOG: log, TEST_GUARD_TEST: "probe", TEST_GUARD_ROOTS: ROOT } as unknown as NodeJS.ProcessEnv;
  const r2 = await new Promise<string>((resolve) => {
    const c = spawn(process.execPath, [join(tmp, "probe.mjs"), fwd(ROOT), fwd(join(tmp, "envdir"))], { env, windowsHide: true });
    let out = ""; c.stdout.on("data", (d: Buffer) => { out += String(d); }); c.stderr.on("data", (d: Buffer) => { out += String(d); });
    c.on("close", () => resolve(out));
  });
  const res = JSON.parse((r2.match(/RES (\{.*\})/) ?? [])[1] ?? "{}") as Record<string, string>;
  for (const k of ["fetch", "httpEsm", "net", "dns", "envRepo", "childEnvFile", "grandchild", "nestedOwnLog"]) assert.equal(res[k], "TEST_GUARD_BLOCKED", `${k} は止まる（${res[k]}）`);
  assert.notEqual(res.fetchLoop, "TEST_GUARD_BLOCKED", "手元の 127.0.0.1 は通す（つながらないだけ）");
  assert.equal(res.envTmp, "通った", "倉庫の外（一時の置き場）の .env.local は読める");
  const kinds = new Set(readFileSync(log, "utf8").split(/\r?\n/).filter(Boolean).map((l) => (JSON.parse(l) as { kind: string }).kind));
  for (const k of ["網（fetch）", "網（接続）", "網（dns）", "本物の env（読み）", "子が本物の env を読む"]) assert.ok(kinds.has(k), `記録に ${k}`);
  // 門の中で回す試験（この試験そのもの・晩の回しと changed-tests）が自分の孫に記録の置き場を渡したら、その置き場に書く（外の記録に入れない）
  const outerLog = readFileSync(log, "utf8"), nestedLog = readFileSync(join(tmp, "envdir", "nested.jsonl"), "utf8");
  assert.ok(!outerLog.includes("192.0.2.2"), "孫が渡した記録の置き場を外の門が上書きしない（12/25 この試験そのものが changed-tests で GUARD になった）");
  assert.ok(/"test":"nested"/.test(nestedLog) && nestedLog.includes("192.0.2.2"), "孫の止めは孫の記録の置き場に（試験の名も孫の物）");
});

// ── 1本の回し（OK・落ち・時間切れ）と門の記録の訳 ──
t("1本の回し: OK は 0・落ちは番号・時間切れは木ごと切って timedOut・門で止めた試験は記録から訳が出る", async () => {
  writeFileSync(join(tmp, "ok.mjs"), "console.log('all ok 1');\n");
  writeFileSync(join(tmp, "ng.mjs"), "console.log('  NG  x'); process.exitCode = 1;\n");
  writeFileSync(join(tmp, "hang.mjs"), "setInterval(() => {}, 1000);\n");
  writeFileSync(join(tmp, "db.mjs"), `await fetch("https://${DUMMY_DB_HOST}/rest/v1/x").catch((e) => { console.log("  NG  db: " + e.message); process.exitCode = 1; });\n`);
  const log = join(tmp, "run.jsonl");
  const env = { ...childEnvOf(process.env), ...DUMMY_DB_ENV, NODE_OPTIONS: `--require "${fwd(GUARD)}"`, TEST_GUARD_LOG: log, TEST_GUARD_TEST: "db", TEST_GUARD_ROOTS: ROOT } as unknown as NodeJS.ProcessEnv;
  const cli = resolveTsxCli();
  const nodeRun = (f: string, ms: number) => runTestFile(join(tmp, f), { cwd: tmp, env, timeoutMs: ms, tsxCli: cli });
  const a = await nodeRun("ok.mjs", 30_000);
  assert.equal(outcomeOf(a.code, a.out, a.timedOut).mark, "OK");
  const b = await nodeRun("ng.mjs", 30_000);
  assert.equal(outcomeOf(b.code, b.out, b.timedOut).mark, "NG");
  const c = await nodeRun("hang.mjs", 1_500);
  assert.equal(c.timedOut, true); assert.equal(outcomeOf(c.code, c.out, c.timedOut).mark, "TO"); assert.ok(c.sec < 20, `切るのが遅い ${c.sec}秒`);
  const d = await nodeRun("db.mjs", 30_000);
  assert.equal(outcomeOf(d.code, d.out, d.timedOut).mark, "NG");
  const hits = readFileSync(log, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as { kind: string; detail: string });
  assert.equal(guardReasonOf(hits), "db", "偽の DB の宛先に読みに行った＝DB に触る");
});

t("門つきの回し（本物の子で6つの形）: URL が要る＝1回で OK・fetch の差し替え＝なしでだけ OK・本物の落ち＝NG・網＝GUARD・DB に触る本物の落ち＝NG・DB が要る＝GUARD・時間切れは1回", async () => {
  const d = join(tmp, "two");
  mkdirSync(d, { recursive: true });
  const files: Record<string, string> = {
    "needs-url.mjs": `if (!process.env.SUPABASE_URL) { console.error("Error: supabaseUrl is required."); process.exit(1); }\nconsole.log("all ok 1");\n`,
    "mock-fetch.mjs": `globalThis.fetch = async () => ({ ok: true, json: async () => ({ choices: [] }) });\nlet fail = 0;\nif (process.env.SUPABASE_URL) { const r = await fetch(process.env.SUPABASE_URL + "/rest/v1/x"); const rows = await r.json(); try { rows.find(() => true); } catch (e) { console.log("  ✗ " + e.message); fail++; } }\nconsole.log((1 - fail) + " passed, " + fail + " failed"); if (fail) process.exitCode = 1;\n`,
    "broken.mjs": `console.log("0 passed, 1 failed"); process.exitCode = 1;\n`,
    "realnet.mjs": `await fetch("http://192.0.2.1:9/").catch((e) => { console.log("  NG  net: " + e.code); process.exitCode = 1; });\n`,
    "db-broken.mjs": `if (process.env.SUPABASE_URL) await fetch(process.env.SUPABASE_URL + "/rest/v1/x").catch(() => {});\nconsole.log("  ✗ 本物の落ち"); console.log("0 passed, 1 failed"); process.exitCode = 1;\n`,
    "db-need.mjs": `if (!process.env.SUPABASE_URL) { console.error("Error: supabaseUrl is required."); process.exit(1); }\nconst r = await fetch(process.env.SUPABASE_URL + "/rest/v1/x").catch(() => null);\nif (!r) { console.log("  NG  DB に届かない"); process.exitCode = 1; }\n`,
    "hang.mjs": "setInterval(() => {}, 1000);\n",
  };
  for (const [f, src] of Object.entries(files)) writeFileSync(join(d, f), src);
  const o = { cwd: d, baseEnv: testBaseEnvOf(process.env, []), guardPath: GUARD, logPath: join(d, "g.jsonl"), roots: ROOT, heapMb: 512, timeoutMs: 30_000, tsxCli: resolveTsxCli(), dummyDb: true };
  const g = (f: string, extra: Partial<typeof o> = {}) => runTestGuarded(join(d, f), { ...o, ...extra });
  const a = await g("needs-url.mjs");
  assert.deepEqual([a.mark, a.runs, a.plainOnly], ["OK", 1, false], "URL が要る試験は1回目（偽の DB あり）で通る");
  const b = await g("mock-fetch.mjs");
  assert.deepEqual([b.mark, b.runs, b.plainOnly], ["OK", 2, true], `fetch の差し替えはなしでだけ通る（${b.last}）`);
  assert.equal(b.hits.length, 0, "差し替えた fetch は門を通らない（記録なし）");
  assert.match(b.last, /1 passed, 0 failed/, "見せる終わりの行は通った2回目の物（1回目の落ちを見せない）");
  assert.ok(/1 passed, 0 failed/.test(b.out) && !/✗/.test(b.out), "残す出力も2回目の物");
  assert.ok(b.sec > 0, "かかった秒は2回の合計");
  const c = await g("broken.mjs");
  assert.deepEqual([c.mark, c.runs], ["NG", 2]); assert.match(c.why ?? "", /exitCode|終わりの番号/);
  const n = await g("realnet.mjs");
  assert.equal(n.mark, "GUARD"); assert.match(n.why ?? "", /^門で止めた（網（fetch） 192\.0\.2\.1/); assert.equal(guardReasonOf(n.hits), "net");
  const e = await g("db-broken.mjs");
  assert.equal(e.mark, "NG", "DB に触る試験の本物の落ちは門のせいにしない"); assert.equal(guardReasonOf(e.hits), "db");
  const f = await g("db-need.mjs");
  assert.equal(f.mark, "GUARD", "DB が要る試験は門で止めた"); assert.equal(guardReasonOf(f.hits), "db");
  const off = await g("mock-fetch.mjs", { dummyDb: false });
  assert.deepEqual([off.mark, off.runs, off.plainOnly], ["OK", 1, false], "1回目から偽の DB なし");
  const h = await g("hang.mjs", { timeoutMs: 1_500 });
  assert.deepEqual([h.mark, h.runs, h.timedOut], ["TO", 1, true], "時間切れは回し直さない");
});

t("tsx の cli: 版の比べ・決めて渡した道筋が無ければ null・見つけた物は在る", () => {
  assert.ok(compareVersion("4.23.16", "4.21.0") > 0); assert.ok(compareVersion("4.9.0", "4.10.0") < 0); assert.equal(compareVersion("1.2", "1.2.0"), 0);
  assert.equal(resolveTsxCli({ ALL_TESTS_TSX_CLI: join(tmp, "nai.mjs") }), null);
  const found = resolveTsxCli();
  assert.ok(found === null || existsSync(found));
});

void Promise.all(results).then(() => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* 消せなくても */ } console.log(`all-tests-night ok ${ok}`); });
