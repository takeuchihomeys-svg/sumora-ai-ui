// scripts/lib/__tests__/night-side-lane.test.ts — 晩の鎖の後ろの2段を試験と並べて流す道（2027-01-02 作業員W2・統括役 01/02 15時台の頼み）
//   実行: npx tsx scripts/lib/__tests__/night-side-lane.test.ts（LLM 0・DB 0・網 0・子は偽の spawn・置き場は一時の置き場・git は一時の倉庫だけ）
//   止める物: 分け方（off＝今まで通り・一覧の名が名簿に無い・名簿の後ろの段）／始め方（線・合間の下限・試験を止めて待つ・最長で止めるのをやめる・締めで諦める）／
//     悪い入力（名が一覧に無い段・2つの係で2回流れる・途中で落ちた・起動に失敗・朝までに終わらない・上限を越えた子）／朝に読む物（night-out の1枚・log の頭・
//     流れの点検の名簿の並び）／早送りを待つ印（一時の倉庫で本物の git）／見張りの線（night_chain_minutes）／係への配線（訳した字の順で）
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, writeSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import {
  splitNightSteps, sideAfterChain, sideCutMs, decideSideStart, orphanRunOf, sideLockDecision, sideDoneLine, createNightSideLane, nightSideHoldMin,
  NIGHT_SIDE_SPECS, NIGHT_SIDE_STATE_FILE, NIGHT_SIDE_LOCK_FILE, SPAWN_FAIL_STATUS, NIGHT_SIDE_MAX_TRIES, readChainTimes, appendChainTimes, sideNamesIn,
  type SideDeps, type SideState, type NightStep,
} from "../night-side-lane";
import { nightChainVerdict, chainTimesRowOf, rosterInRunOrder, NIGHT_CHAIN_LINE_MIN, type ChainTimesRow } from "../night-chain-times";
import { syncHoldWhy, syncHoldNow, setSyncHold, clearSyncHold } from "../exam-worktree-sync";
import { nightZeroCostSteps, COST_RECORD_WATCH_STEP } from "../exam-night-jobs";
import { nightOutBodyOf, nightOutNameOf, saveNightOut } from "../night-out";
import { IMPROVE_FLOW_BOTTLENECKS, nightChainFactOf, type FlowFacts } from "../improve-flow-bottlenecks";
import { nightJobFacts } from "../../check-improve-flow";

let ok = 0;
const results: Array<Promise<void>> = [];
const t = (name: string, fn: () => void | Promise<void>) => {
  results.push((async () => {
    try { await fn(); ok++; } catch (e) { console.log(`  NG  ${name}: ${e instanceof Error ? e.message : String(e)}`); process.exitCode = 1; }
  })());
};
const tmps: string[] = [];
const tmp = (p: string) => { const d = mkdtempSync(join(tmpdir(), p)); tmps.push(d); return d; };
const flush = async (n = 4) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };
const JST = (s: string) => Date.parse(`${s}+09:00`);
const MIN = 60_000;

// 偽の晩の名簿（鎖の段の間に並べる段・名簿の順は今の本物と同じ形: RAG → 費用の記録の見張り → 全部の試験）
const ROSTER: NightStep[] = [
  { name: "問題集の欄", args: ["scripts/exam-problem-fields.ts", "--write"], timeoutMin: 5 },
  { name: "RAG の効きの数", args: ["scripts/audit-rag-quality.ts", "--write", "--cap-usd=0.1"], timeoutMin: 75 },
  { name: "費用の記録の見張り", args: ["scripts/cost-record-watch.ts"], timeoutMin: 3 },
  { name: "全部の試験を1回", args: ["scripts/all-tests-night.ts", "--budget-min=40"], timeoutMin: 48 },
];

// ─── 分け方 ─────────────────────────────────────────────
t("分け方: 既定は後ろの2段を並べる・名簿の順のまま・ほかは鎖（止める NIGHT_SIDE_LANE=off＝今まで通り全部が鎖）", () => {
  const sp = splitNightSteps(ROSTER, {});
  assert.deepEqual(sp.chain.map((x) => x.name), ["問題集の欄", "費用の記録の見張り"]);
  assert.deepEqual(sp.side.map((x) => x.name), ["RAG の効きの数", "全部の試験を1回"]);
  assert.deepEqual(sp.side.map((x) => x.spec.lineMb), [1500, 1800]);
  assert.deepEqual(sp.missing, []);
  const off = splitNightSteps(ROSTER, { NIGHT_SIDE_LANE: "off" });
  assert.deepEqual(off.chain.map((x) => x.name), ROSTER.map((x) => x.name));
  assert.deepEqual(off.side, []);
  assert.deepEqual(splitNightSteps(ROSTER, { NIGHT_SIDE_LANE: " OFF " }).side, [], "大文字・空白でも止まる");
});
t("悪い入力: 一覧の台本が名簿に無い（名を変えた・外した）＝missing に出して並べない・名簿に無い段を作らない／\\ の道も同じ台本", () => {
  const sp = splitNightSteps(ROSTER.filter((x) => !x.args[0].includes("all-tests")), {});
  assert.deepEqual(sp.missing, ["scripts/all-tests-night.ts"]);
  assert.deepEqual(sp.side.map((x) => x.name), ["RAG の効きの数"]);
  const bs = splitNightSteps([{ name: "R", args: ["scripts\\audit-rag-quality.ts"], timeoutMin: 75 }], {});
  assert.equal(bs.side.length, 1);
  const none = splitNightSteps([{ name: "x", args: ["scripts/x.ts"], timeoutMin: 1 }], {});
  assert.deepEqual(none.side, []); assert.equal(none.missing.length, NIGHT_SIDE_SPECS.length);
});
t("本物の名簿: 一覧の2つの台本が今の晩の名簿にあり、後ろは費用の記録の見張りだけ（並べる段の出力を読む段が後ろに足されたら止める）", () => {
  const real = nightZeroCostSteps("x.json", { nowMs: JST("2027-01-02T22:00:00"), env: {} });
  const sp = splitNightSteps(real, {});
  assert.deepEqual(sp.missing, [], "一覧の台本が名簿に無い");
  assert.deepEqual(sp.side.map((x) => x.args[0]), NIGHT_SIDE_SPECS.map((s) => s.script));
  assert.deepEqual(sideAfterChain(real), [COST_RECORD_WATCH_STEP.name], "並べる段より後ろの鎖の段が増えた＝並べる段の出力を読まないか確かめて、この試験の名を足す");
  assert.deepEqual(sideAfterChain([...ROSTER, { name: "後ろに足した段", args: ["scripts/new.ts"], timeoutMin: 1 }]), ["費用の記録の見張り", "後ろに足した段"], "自己点検: 後ろに足した段を見つける");
  assert.ok(real.length - sp.chain.length === 2 && sp.chain.length > 100, "鎖の段は並べる2段の外は全部残る");
});

// ─── 始め方（純） ──────────────────────────────────────────
const RAG = splitNightSteps(ROSTER, {}).side[0], ALL = splitNightSteps(ROSTER, {}).side[1];
const CUT = sideCutMs("2027-01-02");
t("締め: 晩の鍵の翌日 06:00 JST・読めない鍵は NaN・env で時刻を変えられる", () => {
  assert.equal(CUT, JST("2027-01-03T06:00:00"));
  assert.ok(Number.isNaN(sideCutMs("x")));
  assert.equal(sideCutMs("2027-01-02", { NIGHT_SIDE_CUT_HOUR: "5" }), JST("2027-01-03T05:00:00"));
});
t("始め方: 線以上は並べて始める・線未満は合間の下限で始める・合間でなければ待つ", () => {
  const base = { waitFrom: new Date(JST("2027-01-03T00:00:00")).toISOString() };
  const o = { nowMs: JST("2027-01-03T00:05:00"), cutMs: CUT, holdAfterMin: 20, idle: false };
  assert.equal(decideSideStart({ ...RAG, ...base }, { ...o, freeMb: 1500 }).act, "start");
  assert.equal(decideSideStart({ ...RAG, ...base }, { ...o, freeMb: 1499 }).act, "wait");
  assert.equal(decideSideStart({ ...RAG, ...base }, { ...o, freeMb: 600, idle: true }).act, "start");
  assert.equal(decideSideStart({ ...ALL, ...base }, { ...o, freeMb: 900, idle: true }).act, "wait", "全部の試験の下限は 1000MB");
  assert.match(decideSideStart({ ...ALL, ...base }, { ...o, freeMb: 1000, idle: true }).why, /下限 1000MB 以上/);
});
t("始め方: 20分届かなければ試験を止めて待つ・止めて30分で止めるのをやめる・やめた後は止めない・NIGHT_SIDE_HOLD=off は止めない", () => {
  const w0 = JST("2027-01-03T00:00:00"), iso = (ms: number) => new Date(ms).toISOString();
  const o = { cutMs: CUT, holdAfterMin: 20, idle: false, freeMb: 900 };
  assert.equal(decideSideStart({ ...ALL, waitFrom: iso(w0) }, { ...o, nowMs: w0 + 19 * MIN }).act, "wait");
  assert.equal(decideSideStart({ ...ALL, waitFrom: iso(w0) }, { ...o, nowMs: w0 + 20 * MIN }).act, "hold");
  assert.equal(decideSideStart({ ...ALL, waitFrom: iso(w0), holdSince: iso(w0 + 20 * MIN) }, { ...o, nowMs: w0 + 49 * MIN }).act, "hold");
  const rel = decideSideStart({ ...ALL, waitFrom: iso(w0), holdSince: iso(w0 + 20 * MIN) }, { ...o, nowMs: w0 + 50 * MIN });
  assert.equal(rel.act, "release"); assert.match(rel.why, /試験を止めるのをやめる/);
  assert.equal(decideSideStart({ ...ALL, waitFrom: iso(w0), holdDoneAt: iso(w0 + 50 * MIN) }, { ...o, nowMs: w0 + 90 * MIN }).act, "wait", "止めるのをやめた後は、また止めない");
  assert.equal(decideSideStart({ ...ALL, waitFrom: iso(w0), holdSince: "壊れた" }, { ...o, nowMs: w0 + 21 * MIN }).act, "release", "読めない印は切れた扱い");
  assert.equal(nightSideHoldMin({ NIGHT_SIDE_HOLD: "off" }), null);
  assert.equal(decideSideStart({ ...ALL, waitFrom: iso(w0) }, { ...o, holdAfterMin: nightSideHoldMin({ NIGHT_SIDE_HOLD: "off" }), nowMs: w0 + 300 * MIN }).act, "wait");
});
t("悪い入力: 朝までに終わらない段は始めない（上限で締めを越える）・空きが十分でも諦める・訳に締めと上限", () => {
  const o = { freeMb: 4000, cutMs: CUT, holdAfterMin: 20, idle: true, nowMs: JST("2027-01-03T04:46:00") };
  const g = decideSideStart({ ...RAG, waitFrom: new Date(o.nowMs).toISOString() }, o);
  assert.equal(g.act, "give-up"); assert.match(g.why, /朝までに終わらない（段の上限 75分で締め 06:00 を越える/);
  assert.equal(decideSideStart({ ...RAG, waitFrom: new Date(o.nowMs).toISOString() }, { ...o, nowMs: JST("2027-01-03T04:45:00") }).act, "start", "ちょうど締めに終わる段は始める");
  assert.equal(decideSideStart({ ...ALL, waitFrom: new Date(o.nowMs).toISOString() }, { ...o, cutMs: NaN }).act, "give-up", "締めが読めない晩は始めない");
});
t("前の係の子・鍵のファイル（純）", () => {
  const st = { startedAt: new Date(JST("2027-01-03T00:00:00")).toISOString(), timeoutMin: 48 };
  assert.equal(orphanRunOf(st, { nowMs: JST("2027-01-03T00:10:00"), alive: false }), "dead");
  assert.equal(orphanRunOf(st, { nowMs: JST("2027-01-03T00:10:00"), alive: true }), "keep");
  assert.equal(orphanRunOf(st, { nowMs: JST("2027-01-03T01:04:00"), alive: true }), "overdue", "上限 48分＋猶予 15分を過ぎた");
  const alive = (p: number) => p === 7;
  assert.equal(sideLockDecision(null, 5, alive), "take");
  assert.equal(sideLockDecision({ pid: 5 }, 5, alive), "mine");
  assert.equal(sideLockDecision({ pid: 7, at: new Date(JST("2027-01-03T00:00:00")).toISOString() }, 5, alive, { nowMs: JST("2027-01-03T01:00:00") }), "other");
  assert.equal(sideLockDecision({ pid: 8 }, 5, alive), "take", "持ち主が死んだ");
  assert.equal(sideLockDecision({ pid: 7, at: new Date(JST("2027-01-03T00:00:00")).toISOString() }, 5, alive, { nowMs: JST("2027-01-03T01:31:00") }), "take", "鼓動が90分より古い（pid の使い回し）");
});
t("終わりの1行: 鎖の行と同じ頭（晩の費用0の仕事・<段>: 済み・N秒・）＝係の記録を数える読み手がそのまま読める", () => {
  const l = sideDoneLine({ stepName: "RAG の効きの数" }, { status: 0, sec: 1800, tail: "書いた 12行", waitedMin: 3 });
  assert.match(l, /^晩の費用0の仕事・RAG の効きの数: 済み・1800秒・書いた 12行（並べて・待ち 3分）$/);
  assert.match(sideDoneLine({ stepName: "x" }, { status: 1, sec: 2, tail: "", waitedMin: 0, note: "時間切れ" }), /^晩の費用0の仕事・x: 落ちた（終わりの番号 1・時間切れ）・2秒・/);
  assert.match(l, /・(\d+)秒・/, "chain-hist と同じ秒の拾い方");
});

// ─── 見張りの線・控え ───────────────────────────────────────
const row = (key: string, min: number, mode: "side" | "chain" = "side"): ChainTimesRow => chainTimesRowOf({ key, startMs: JST(`${key}T22:10:00`), endMs: JST(`${key}T22:10:00`) + min * MIN, steps: 165, side: mode === "side" ? ["RAG", "全部"] : [], on: mode === "side" });
t("見張り: 線 150分（12/28〜01/01 の並べた後の分 99〜123分）・同じ晩は後の行・控えが無ければ unknown・推移を出す", () => {
  assert.equal(NIGHT_CHAIN_LINE_MIN, 150);
  assert.equal(nightChainVerdict([]).state, "unknown");
  const v = nightChainVerdict([row("2026-12-31", 109), row("2027-01-01", 123)]);
  assert.equal(v.state, "ok"); assert.match(v.why, /01-01 の晩の鎖（試験を待たせる部分）は 123分（22:10〜00:13・線 150分・並べた段 2本）（12-31 109分→01-01 123分）/);
  assert.equal(nightChainVerdict([row("2027-01-01", 150)]).state, "bad");
  assert.equal(nightChainVerdict([row("2027-01-01", 192, "chain"), row("2027-01-01", 120)]).state, "ok", "起動の失敗で流し直した晩は後の行");
  assert.match(nightChainVerdict([row("2027-01-01", 192, "chain")]).why, /並べる道は off/);
  assert.equal(nightChainVerdict([null, undefined, { ...row("2027-01-01", 10), key: "壊れた" }]).state, "unknown", "壊れた行は数えない");
});
t("控え: 1晩1行で足す・壊れた行は飛ばす・無い置き場は空", () => {
  const d = tmp("chain-times-");
  assert.deepEqual(readChainTimes(join(d, "none")), []);
  appendChainTimes(d, row("2027-01-01", 123)); writeFileSync(join(d, "night-chain-times.jsonl"), "{壊れた\n", { flag: "a" }); appendChainTimes(d, row("2027-01-02", 90));
  assert.deepEqual(readChainTimes(d).map((r) => [r.key, r.min]), [["2027-01-01", 123], ["2027-01-02", 90]]);
});
t("流れの点検の行 night_chain_minutes: 控えの線で赤・前の形の事実（undefined）は緑・読めない（null）は ？", () => {
  const rowDef = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "night_chain_minutes");
  assert.ok(rowDef, "行が無い");
  const f = (x: Partial<FlowFacts>) => rowDef!.judge({ nowMs: JST("2027-01-03T08:00:00"), ...x } as FlowFacts);
  assert.equal(f({ nightChainTimes: [row("2027-01-02", 151)] }).state, "bad");
  assert.equal(f({ nightChainTimes: [row("2027-01-02", 120)] }).state, "ok");
  assert.equal(f({}).state, "ok");
  assert.equal(f({ nightChainTimes: null }).state, "unknown");
  assert.equal(f({ nightChainTimes: [] }).state, "unknown");
});
t("流れの点検の名簿の並び: 並べた晩は鎖 → 並べた段（並べた段が途中の抜けに見えて止まりの判定から外れない）", () => {
  assert.deepEqual(rosterInRunOrder(["a", "rag", "cost", "all"], ["rag", "all"]), ["a", "cost", "rag", "all"]);
  assert.deepEqual(rosterInRunOrder(["a", "b"], []), ["a", "b"]);
  const names = ["a", "rag", "cost", "all"], body = (iso: string) => `# x\n# 引数: x\n# 終わりの番号: 0・1秒・${iso}\n`;
  const files = [{ name: "a", body: body("2027-01-02T14:00:00.000Z") }, { name: "cost", body: body("2027-01-02T14:01:00.000Z") }];
  assert.deepEqual(nightChainFactOf(names, files).tail, ["all"], "前の並び: rag は途中の抜け（黙って緑）");
  assert.deepEqual(nightChainFactOf(rosterInRunOrder(names, ["rag", "all"]), files).tail, ["rag", "all"], "並べた並び: 2つとも止まりの判定に入る");
});
t("流れの点検の事実（nightJobFacts）: 置き場の side-lane.json を読んで並びをそろえる（本物の名簿の名で）", () => {
  const root = tmp("night-out-"), key = "2027-01-02", dir = join(root, key);
  mkdirSync(dir, { recursive: true });
  const real = nightZeroCostSteps("x.json", { nowMs: Date.parse(`${key}T13:30:00Z`), env: process.env });
  const used = new Set<string>(), names = real.map((s) => nightOutNameOf(s.args, used));
  const sideNames = splitNightSteps(real, {}).side.map((s) => names[real.indexOf(real.find((r) => r.name === s.name)!)]);
  assert.equal(sideNames.length, 2);
  names.filter((n) => !sideNames.includes(n)).forEach((n, i) => saveNightOut(dir, n, `# ${n}\n# 引数: x\n# 終わりの番号: 0・1秒・${new Date(Date.parse(`${key}T13:10:00Z`) + i * 1000).toISOString()}\n`));
  const before = nightJobFacts(root)!;
  assert.ok(before.chain && (before.chain.tail ?? []).length === 1 && before.chain.missing.length === 2, "控えが無い晩は前の並び（RAG は途中の抜け）");
  writeFileSync(join(dir, NIGHT_SIDE_STATE_FILE), JSON.stringify({ v: 1, key, runnerPid: 1, createdAt: "x", runs: sideNames.map((name) => ({ name })) }));
  assert.deepEqual(sideNamesIn(dir), sideNames);
  const after = nightJobFacts(root)!;
  assert.deepEqual(after.chain?.tail, sideNames, "並べた2段が止まりの判定に入る");
  assert.equal(after.total, names.length - 2, ".json・.lock・.log は数えない");
});

// ─── 係の中の役（偽の子） ───────────────────────────────────
type Kid = { argv: string[]; pid: number; close: (code: number | null) => void };
function world(o: { nowMs: number; freeMb?: number; pid?: number; root?: string; alive?: Set<number> }) {
  const root = o.root ?? tmp("side-lane-");
  const w = { now: o.nowMs, free: o.freeMb ?? 2500, logs: [] as string[], kids: [] as Kid[], kills: [] as number[], holds: [] as Array<{ on: boolean; pid: number }>, paced: [] as string[], alive: o.alive ?? new Set<number>() };
  let nextPid = (o.pid ?? 100) * 100;
  const deps: SideDeps = {
    cacheRoot: root, cwd: root, env: {}, pid: o.pid ?? 100, log: (l) => w.logs.push(l), now: () => w.now, freeMb: () => w.free,
    pace: async (s) => { w.paced.push(s); return { waitedMs: 0 }; },
    spawn: (argv, so) => {
      const pid = nextPid++; w.alive.add(pid);
      let cb: ((c: number | null) => void) | null = null;
      writeSync(so.outFd, `始めた\n終わりの1行 ${pid}\n`);
      w.kids.push({ argv, pid, close: (c) => { w.alive.delete(pid); cb?.(c); } });
      return { pid, onClose: (f) => { cb = f; } };
    },
    killTree: (pid) => { if (pid) w.kills.push(pid); },
    alive: (pid) => w.alive.has(pid),
    saveOut: (dir, name, body) => { saveNightOut(dir, name, body); },
    bodyOf: nightOutBodyOf,
    hold: (on, h) => { w.holds.push({ on, pid: h.pid }); },
    timerMs: 0,
  };
  return { root, w, deps, lane: createNightSideLane(deps) };
}
const KEY = "2027-01-02", NIGHT = JST("2027-01-02T23:40:00");
const sideOf = () => { const sp = splitNightSteps(ROSTER, {}); return sp; };
const stateOf = (root: string): SideState => JSON.parse(readFileSync(join(root, "night-out", KEY, NIGHT_SIDE_STATE_FILE), "utf8"));
const outOf = (root: string, name: string) => readFileSync(join(root, "night-out", KEY, `${name}.txt`), "utf8");

t("流れ: 鎖の後に RAG を始め（DB の区切りを見る・早送りを待つ印）、終われば全部の試験・2本は同時に流さない・朝に読む1枚と log の頭は鎖と同じ", async () => {
  const { root, w, lane } = world({ nowMs: NIGHT });
  const sp = sideOf(); const used = new Set<string>(sp.chain.map((x) => nightOutNameOf(x.args, new Set())));
  await lane.begin(KEY, sp.side, used, sp.missing);
  assert.equal(w.kids.length, 1);
  assert.deepEqual(w.kids[0].argv.slice(0, 3), ["tsx", "--env-file=.env.local", "scripts/audit-rag-quality.ts"]);
  assert.deepEqual(w.paced, ["scripts/audit-rag-quality.ts"]);
  assert.deepEqual(w.holds, [{ on: true, pid: w.kids[0].pid }]);
  await lane.tick(); assert.equal(w.kids.length, 1, "RAG が流れている間は全部の試験を始めない");
  w.now += 30 * MIN; w.kids[0].close(0); await flush();
  assert.equal(w.kids.length, 2); assert.equal(w.kids[1].argv[2], "scripts/all-tests-night.ts");
  assert.deepEqual(w.paced, ["scripts/audit-rag-quality.ts"], "全部の試験は DB を見ない");
  const rag = outOf(root, "audit-rag-quality");
  assert.match(rag, /^# RAG の効きの数（並べて）\n# 引数: scripts\/audit-rag-quality.ts --write --cap-usd=0.1\n# 終わりの番号: 0・1800秒・/);
  assert.match(rag, /終わりの1行/);
  assert.ok(w.logs.some((l) => /^晩の費用0の仕事・RAG の効きの数: 済み・1800秒・終わりの1行 \d+（並べて・待ち 0分）$/.test(l)), w.logs.join("\n"));
  w.now += 40 * MIN; w.kids[1].close(0); await flush();
  assert.deepEqual(stateOf(root).runs.map((r) => r.state), ["done", "done"]);
  assert.deepEqual(w.holds.map((h) => h.on), [true, false, true, false], "印は子ごとに置いて外す");
  assert.ok(existsSync(join(root, "night-out", KEY, "all-tests-night.txt")));
  assert.equal(await lane.beforePick(), null);
});
t("悪い入力: 2つの係で2回流れない（鍵のファイル）・持ち主が死ねば取るが、流れている子は見届ける", async () => {
  const shared = tmp("side-two-");
  const alive = new Set<number>([100, 200]);
  const A = world({ nowMs: NIGHT, pid: 100, root: shared, alive });
  const B = world({ nowMs: NIGHT, pid: 200, root: shared, alive });
  const sp = sideOf();
  await A.lane.begin(KEY, sp.side, new Set(), []);
  await B.lane.begin(KEY, sp.side, new Set(), []);
  await B.lane.tick({ idle: true });
  assert.equal(A.w.kids.length + B.w.kids.length, 1, "1本だけ");
  assert.ok(B.w.logs.some((l) => /別の係（pid 100）が持っている/.test(l)));
  assert.equal(JSON.parse(readFileSync(join(shared, "night-out", KEY, NIGHT_SIDE_LOCK_FILE), "utf8")).pid, 100);
  alive.delete(100); // A の係が落ちた（子の RAG は生きている）
  B.w.now = A.w.now = NIGHT + 5 * MIN;
  await B.lane.tick();
  assert.equal(B.w.kids.length, 0, "前の係の子が生きている＝流し直さない");
  assert.ok(B.w.logs.some((l) => /前の係の子（RAG の効きの数・pid \d+）が流れている＝見届ける/.test(l)));
  alive.delete(A.w.kids[0].pid); // 子が最後まで流れて終わった
  B.w.now = NIGHT + 35 * MIN;
  await B.lane.tick();
  const s = stateOf(shared);
  assert.equal(s.runs[0].state, "failed"); assert.match(String(s.runs[0].why), /前の係の子が終わった（終わりの番号は取れない/);
  assert.equal(B.w.kids.length, 1, "次の段（全部の試験）だけを B が始める＝RAG は2回流れない"); assert.equal(B.w.kids[0].argv[2], "scripts/all-tests-night.ts");
});
t("悪い入力: 途中で落ちた（係の起動し直しで子も一緒に落ちた）＝1回だけ流し直す・2回目も落ちたら流し直さない", async () => {
  const shared = tmp("side-crash-");
  const A = world({ nowMs: NIGHT, pid: 100, root: shared, alive: new Set([100]) });
  const sp = sideOf();
  await A.lane.begin(KEY, sp.side, new Set(), []);
  assert.equal(A.w.kids.length, 1);
  const B = world({ nowMs: NIGHT + 10 * MIN, pid: 200, root: shared, alive: new Set([200]) }); // 係が起動し直した（前の係と子は死んでいる）
  await B.lane.tick();
  assert.equal(B.w.kids.length, 1, "流し直した"); assert.equal(B.w.kids[0].argv[2], "scripts/audit-rag-quality.ts");
  assert.equal(stateOf(shared).runs[0].tries, 2);
  assert.ok(B.w.logs.some((l) => /途中で落ちた（pid \d+・1回目）＝もう1回だけ流す/.test(l)));
  const C = world({ nowMs: NIGHT + 20 * MIN, pid: 300, root: shared, alive: new Set([300]) }); // もう1回落ちた
  await C.lane.tick();
  const s = stateOf(shared);
  assert.equal(s.runs[0].state, "failed"); assert.match(String(s.runs[0].why), /流し直さない/);
  assert.equal(C.w.kids.length, 1, "RAG は3回目を流さず、次の段へ"); assert.equal(C.w.kids[0].argv[2], "scripts/all-tests-night.ts");
  assert.equal(NIGHT_SIDE_MAX_TRIES, 2);
  assert.ok(readFileSync(join(shared, "night-out", KEY, "audit-rag-quality.txt"), "utf8").includes("終わりの番号: null"), "落ちた段も朝に読む1枚を書く");
});
t("悪い入力: 起動に失敗（0xC0000142）は1回だけ流し直す・上限を越えた子は止めて時間切れで書く", async () => {
  const { root, w, lane } = world({ nowMs: NIGHT });
  const sp = sideOf();
  await lane.begin(KEY, sp.side, new Set(), []);
  w.kids[0].close(SPAWN_FAIL_STATUS); await flush();
  assert.equal(w.kids.length, 2, "起動の失敗はもう1回"); assert.equal(w.kids[1].argv[2], "scripts/audit-rag-quality.ts");
  w.now += 76 * MIN; await lane.tick();
  assert.deepEqual(w.kills, [w.kids[1].pid], "上限 75分を越えた子を木ごと止める");
  w.kids[1].close(1); await flush();
  const s = stateOf(root);
  assert.equal(s.runs[0].state, "failed"); assert.match(String(s.runs[0].why), /時間切れ（上限 75分で止めた）/);
  assert.match(outOf(root, "audit-rag-quality"), /終わりの番号: null/);
});
t("空きが足りない: 線まで待つ → 20分で試験を止めて待つ（輪の合間は下限で始める）→ 止めて30分でやめる → 締めで諦めて訳を残す", async () => {
  const { root, w, lane } = world({ nowMs: JST("2027-01-03T02:00:00"), freeMb: 700 });
  const sp = sideOf();
  await lane.begin(KEY, sp.side, new Set(), []);
  assert.equal(w.kids.length, 1, "鎖の直後（合間）は RAG の下限 500MB で始める");
  w.now += 30 * MIN; w.kids[0].close(0); await flush();
  assert.equal(w.kids.length, 1, "試験が流れている間（合間でない）は全部の試験の線 1800MB を待つ");
  w.now += 10 * MIN; await lane.tick();
  assert.equal(await lane.beforePick(), null, "20分までは試験を止めない");
  w.now += 11 * MIN; await lane.tick();
  const why = await lane.beforePick();
  assert.match(String(why), /空きメモリ待ち＝新しい試験を始めずに待つ/);
  assert.ok(w.logs.some((l) => /^待つ: 並べる段/.test(l)));
  w.free = 1100; assert.equal(await lane.beforePick(), null, "合間で下限 1000MB に届いた＝始めて、試験を取ってよい");
  assert.equal(w.kids.length, 2);
  // 別の晩: 下限にも届かない
  const x = world({ nowMs: JST("2027-01-03T02:00:00"), freeMb: 700 });
  const onlyAll = splitNightSteps(ROSTER.filter((r) => r.args[0].includes("all-tests")), {});
  await x.lane.begin(KEY, onlyAll.side, new Set(), []);
  assert.equal(x.w.kids.length, 0);
  x.w.now += 21 * MIN; assert.ok(await x.lane.beforePick(), "止めて待つ");
  x.w.now += 31 * MIN; assert.equal(await x.lane.beforePick(), null, "止めて30分でやめる（一晩じゅう試験を止めない）");
  assert.ok(x.w.logs.some((l) => /試験を止めるのをやめる/.test(l)));
  x.w.now = JST("2027-01-03T05:13:00"); await x.lane.tick();
  const s = JSON.parse(readFileSync(join(x.root, "night-out", KEY, NIGHT_SIDE_STATE_FILE), "utf8")) as SideState;
  assert.equal(s.runs[0].state, "skipped");
  const body = readFileSync(join(x.root, "night-out", KEY, "all-tests-night.txt"), "utf8");
  assert.match(body, /# 終わりの番号: null・0秒・/); assert.match(body, /飛ばした: 朝までに終わらない（段の上限 48分で締め 06:00 を越える/);
  assert.ok(x.w.logs.some((l) => /^晩の費用0の仕事・全部の試験を1回: 落ちた（飛ばした: 朝までに終わらない/.test(l)));
  assert.ok(existsSync(join(root, "night-out", KEY, "audit-rag-quality.txt")));
});
t("悪い入力: 朝までに終わらない晩（鎖の後が 05:30）＝2段とも始めずに諦めて訳を残す・一覧の名が名簿に無い時は知らせる", async () => {
  const { root, w, lane } = world({ nowMs: JST("2027-01-03T05:30:00") });
  const sp = sideOf();
  await lane.begin(KEY, sp.side, new Set(), ["scripts/renamed.ts"]);
  assert.equal(w.kids.length, 0);
  assert.deepEqual(stateOf(root).runs.map((r) => r.state), ["skipped", "skipped"]);
  assert.ok(w.logs.some((l) => /NIGHT_SIDE_SPECS）の scripts\/renamed.ts が鎖の名簿に無い/.test(l)));
  const none = world({ nowMs: NIGHT });
  await none.lane.begin(KEY, [], new Set(), []);
  assert.ok(!existsSync(join(none.root, "night-out", KEY, NIGHT_SIDE_STATE_FILE)), "並べる段が無い（off）晩は控えを作らない");
  assert.equal(await none.lane.beforePick(), null);
});
t("同じ晩に2回 begin しても控えを作り直さない（流し直しの回の後）・控えが無い晩の tick は何もしない", async () => {
  const { root, w, lane } = world({ nowMs: NIGHT });
  const sp = sideOf();
  await lane.begin(KEY, sp.side, new Set(), []);
  await lane.begin(KEY, sp.side, new Set(), []);
  assert.equal(w.kids.length, 1);
  assert.ok(w.logs.some((l) => /控えがもうある/.test(l)));
  assert.equal(stateOf(root).runs.length, 2);
  const e = world({ nowMs: NIGHT }); await e.lane.tick(); assert.equal(e.w.kids.length, 0);
});

// ─── 早送りを待つ印（本物の git・一時の倉庫） ─────────────────────────
t("印: 持ち主の子が生きていて期限の前だけ効く（純）", () => {
  const now = JST("2027-01-03T00:00:00"), until = new Date(now + 10 * MIN).toISOString();
  assert.equal(syncHoldWhy(null, now, () => true), null);
  assert.equal(syncHoldWhy({ pid: 9, untilAt: until, why: "並べる段" }, now, () => true), "並べる段");
  assert.equal(syncHoldWhy({ pid: 9, untilAt: until, why: "x" }, now, () => false), null, "子が死んだ");
  assert.equal(syncHoldWhy({ pid: 9, untilAt: until, why: "x" }, now + 11 * MIN, () => true), null, "期限を過ぎた（pid の使い回し）");
  assert.equal(syncHoldWhy({ pid: 0, untilAt: until, why: "x" }, now, () => true), null);
  assert.equal(syncHoldWhy({ pid: 9, untilAt: "壊れた", why: "x" }, now, () => true), null);
});
t("印: 作業ツリーの git の置き場に置く（git status に出ない）・別の pid の印は外さない・止める EXAM_SYNC_SIDE_HOLD=off", () => {
  const repo = tmp("sync-hold-");
  const g = (...a: string[]) => execFileSync("git", ["-C", repo, ...a], { stdio: ["ignore", "pipe", "pipe"] }).toString();
  g("init", "-q");
  assert.equal(syncHoldNow(repo), null);
  assert.ok(setSyncHold(repo, { pid: process.pid, untilMs: Date.now() + 10 * MIN, why: "晩の並べる段が流れている" }));
  assert.equal(g("status", "--porcelain").trim(), "", "印は git status に出ない（全部の試験の前と後の写しの比べを汚さない）");
  assert.equal(syncHoldNow(repo), "晩の並べる段が流れている");
  assert.equal(syncHoldNow(repo, { EXAM_SYNC_SIDE_HOLD: "off" }), null);
  clearSyncHold(repo, process.pid + 1); assert.ok(syncHoldNow(repo), "別の子の印は残す");
  clearSyncHold(repo, process.pid); assert.equal(syncHoldNow(repo), null);
  assert.equal(syncHoldNow(join(repo, "無い")), null, "git でない置き場は null");
});

// ─── 係への配線（訳した字＝注で消えた文・順を見る） ─────────────────────
const S = join(__dirname, "..", "..");
const codeOf = (src: string) => ts.transpileModule(src, { reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, removeComments: true } });
const FILES = ["exam-conductor.ts", "check-improve-flow.ts", "lib/night-side-lane.ts", "lib/night-chain-times.ts", "lib/exam-worktree-sync.ts", "lib/improve-flow-bottlenecks.ts"];
const code = new Map(FILES.map((f) => [f, codeOf(readFileSync(join(S, f), "utf8"))]));
const js = (f: string) => code.get(f)!.outputText.replace(/\s+/g, " "); // 改行と字下げを1つの空白に（出し直しの形に頼らない）
const before = (src: string, a: string, b: string, from = 0) => { const i = src.indexOf(a, from), j = src.indexOf(b, i < 0 ? from : i); assert.ok(i >= 0, `無い: ${a}`); assert.ok(j > i, `順が逆か無い: ${a} → ${b}`); return j; };
t("変えた台本は全部、文として読める（行の途中の注で後ろの文が消えた形を、字を見る試験は見逃す）", () => {
  for (const f of FILES) assert.deepEqual((code.get(f)!.diagnostics ?? []).map((d) => ts.flattenDiagnosticMessageText(d.messageText, " ")), [], f);
  assert.ok((codeOf("const a = (1 + ;").diagnostics ?? []).length > 0, "自己点検: 壊れた文は止まる");
});
t("配線: 鎖は同期の段だけを回し、後に分の1行 → 起動の失敗で鍵を戻した回でなければ並べる段を始める → 輪ごとの時計 → 試験を取る前に止める訳を見る", () => {
  const c = js("exam-conductor.ts");
  const a = before(c, "splitNightSteps(nightZeroCostSteps(", "for (const st of nzSplit.chain)");
  const b = before(c, "if (spawnFails >= 3)", "appendChainTimes(MARKS, chainTimesRowOf(", a);
  const d = before(c, "appendChainTimes(MARKS", "?.key === nz.key) await sideLane.begin(nz.key, nzSplit.side, outUsed, nzSplit.missing)", b);
  const e = before(c, "sideLane.begin(", "void sideLane.tick();", d);
  before(c, "void sideLane.tick();", "if (await sideLane.beforePick())", e);
  before(c, "if (await sideLane.beforePick())", "const isRemoteJob = ", e);
  assert.ok(!/for \(const st of nightZeroCostSteps\(/.test(c), "鎖が名簿を直に回す形が残っている（並べる段を2回流す）");
  assert.equal(c.split("nightSideLaneOnce(").length - 1, 1, "道は1か所で作る");
  assert.match(c, /hold: \(on, h\) => \{\s*if \(on\) setSyncHold\(process\.cwd\(\), h\);\s*else clearSyncHold\(process\.cwd\(\), h\.pid\);/);
});
t("配線: 早送りは止める決め（未コミット）の後・merge の前に印を見る／流れの点検は並びをそろえ、鎖の分の控えを集める", () => {
  const s = js("lib/exam-worktree-sync.ts");
  const i = before(s, 'if (d.action === "stop")', "syncHoldNow(cwd, env)");
  before(s, "syncHoldNow(cwd, env)", '"--ff-only"', i);
  const f = js("check-improve-flow.ts");
  assert.match(f, /nightChainFactOf\(rosterInRunOrder\(nightZeroCostSteps\("x\.json"[^\n]*sideNamesIn\(dir\)\), files\)/);
  assert.match(f, /nightChainTimes: \(\(\) => \{\s*try \{\s*return readChainTimes\(join\(examCacheRoot\(\), "conductor-marks"\)\);/);
});

void Promise.all(results).then(() => {
  for (const d of tmps) { try { rmSync(d, { recursive: true, force: true }); } catch { /* 消せなくても */ } }
  console.log(`night-side-lane ok ${ok}${process.exitCode ? "（落ちあり）" : ""}`);
});
