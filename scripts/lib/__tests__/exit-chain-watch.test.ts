// scripts/lib/__tests__/exit-chain-watch.test.ts — 出口の数の行（作ったまま off → 積む → 判定 → on の、どの手が切れたか・台帳 #2253・KB 180ef0ef）
//   実行: npx tsx scripts/lib/__tests__/exit-chain-watch.test.ts
//   2027-01-02 統括役: 手が1つ切れた形ごとに赤になるか・切れた手の名が先頭に出るか・緑でも数が出るか・始める前と読めない時は赤にしないか・控えのファイルの読みを見る。
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT_CHAIN_FROM_NIGHT, exitChainFlowRows, exitChainLine, exitChainPlanOf, exitChainVerdict, offOf, readExitChainFiles, type ExitChainFacts, type ExitChainPlan } from "../exit-chain-watch";

let n = 0;
const ok = (name: string, fn: () => void) => { try { fn(); n++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const at = (s: string) => Date.parse(`2027-${s}:00+09:00`);
const MORNING = at("01-05T10:00"); // 01/04 の晩の翌朝10時
const plan = (x: Partial<ExitChainPlan> = {}): ExitChainPlan => ({ night: "2027-01-04", atMs: at("01-05T03:30"), runs: 3, mainReady: true, queued: 6, capRefused: 2, refused: [], counts: { live: 16, stack: 100, wait_final: 4, gate: 190, quit: 3, fix_worse: 2, reach_fix: 23 }, total: 385, ...x });
const facts = (x: Partial<ExitChainFacts> = {}): ExitChainFacts => ({ plan: plan(), offWeekAgo: null, hold: null, ones: { last36h: 6, waiting: 0 }, judge: { day: "2027-01-05", read: 6, dropped: 0 }, autoOn: [{ day: "2027-01-05", sw: "A_SW" }, { day: "2027-01-02", sw: "B_SW" }, { day: "2026-12-25", sw: "C_SW" }], ...x });
const v = (x: Partial<ExitChainFacts> = {}, now = MORNING) => exitChainVerdict(facts(x), now);

ok("全部の手が動いた朝は緑・数（自動で on・off の残り・積んだ・結果・次の手）が訳に出る", () => {
  const r = v({ offWeekAgo: { night: "2026-12-28", off: 380 } });
  assert.equal(r.state, "ok");
  assert.match(r.why, /^自動で on: 今日と昨日 1本・7日 2本・14日 3本（A_SW,B_SW）｜作ったまま off 369本（7日前 380）｜01-04 の晩に積んだ 6本・上限で断られた 2・結果 6本｜次の手: 試す 100・最後の確かめ待ち 4・直す 25・やめる候補 3・後の関所で止まる 190$/);
});

ok("始めた晩の次の朝9時までは ？（赤にしない）・数は出す", () => {
  const r = v({ plan: null, autoOn: [] }, at("01-03T08:59"));
  assert.equal(r.state, "unknown");
  assert.match(r.why, new RegExp(`^${EXIT_CHAIN_FROM_NIGHT.slice(5)} の晩から流す.*自動で on: 今日と昨日 0本`));
});

ok("計画が一度も流れない・36時間より古い＝切れた手: 計画（係の印の訳があればその訳）", () => {
  assert.deepEqual([v({ plan: null }).state, v({ plan: null }).why.startsWith("切れた手: 計画が流れていない（一番新しい控え なし")], ["bad", true]);
  assert.match(v({ plan: plan({ night: "2027-01-02", atMs: at("01-03T04:00") }) }).why, /^切れた手: 計画が流れていない（一番新しい控え 2027-01-02/);
  assert.match(v({ plan: null, hold: "今夜の main の組が落ちた" }).why, /^切れた手: 計画（今夜の main の組が落ちた）/);
});

ok("試せる物があるのに1本も積めていない晩＝切れた手: 積む（main の組・晩の上限・断られた訳を分けて言う）", () => {
  assert.match(v({ plan: plan({ queued: 0, mainReady: false }) }).why, /^切れた手: 積む（今夜の main の組の答えがそろわなかった/);
  assert.match(v({ plan: plan({ queued: 0, capRefused: 5 }) }).why, /^切れた手: 積む（晩の上限に1本も入らなかった）/);
  assert.match(v({ plan: plan({ queued: 0, capRefused: 0, refused: [{ sw: "X_SW", why: "段の表に off の行" }] }) }).why, /^切れた手: 積む（試せる物があるのに1本も積めていない・X_SW: 段の表に off の行）/);
});

ok("夜の途中（まだ積む時間）と、試す物が無い晩は赤にしない", () => {
  assert.equal(v({ plan: plan({ queued: 0, mainReady: false, atMs: at("01-05T00:30") }) }, at("01-05T02:00")).state, "ok");
  assert.equal(v({ plan: plan({ queued: 0, counts: { live: 380, wait_final: 2, gate: 3 } }) }).state, "ok");
});

ok("使える控えが残っているのに朝の判定が1本も読まない＝切れた手: 朝の判定（使わない数だけでも読んだ扱い）", () => {
  assert.match(v({ ones: { last36h: 6, waiting: 3 }, judge: { day: "2027-01-05", read: 0, dropped: 0 } }).why, /^切れた手: 朝の判定（使える控え 3本を 2027-01-05 の判定が1本も読んでいない）/);
  assert.equal(v({ ones: { last36h: 6, waiting: 3 }, judge: { day: "2027-01-05", read: 0, dropped: 3 } }).state, "ok");
});

ok("7日たって自動で on が0本＝切れた手: on にする（7日たつ前は赤にしない・積む物も確かめ待ちも無ければ赤にしない）", () => {
  const late = at("01-11T10:00"), p = plan({ night: "2027-01-10", atMs: at("01-11T03:30") }), none = { plan: p, autoOn: [{ day: "2027-01-02", sw: "B_SW" }], judge: { day: "2027-01-11", read: 2, dropped: 0 } };
  assert.match(v(none, late).why, /^切れた手: on にする（7日で自動で on が0本）/);
  assert.equal(v({ autoOn: [] }).state, "ok", "始めて3日目");
  assert.equal(v({ ...none, plan: plan({ night: "2027-01-10", atMs: at("01-11T03:30"), queued: 0, counts: { live: 380, gate: 5 } }) }, late).state, "ok");
});

ok("試験の3つがそろったのにコードの既定で on 待ちの物がある＝切れた手: on にする（名と直す所を言う）", () => {
  assert.match(v({ judge: { day: "2027-01-05", read: 2, dropped: 0, codeDefault: ["M_SW"] } }).why, /^切れた手: on にする（試験の3つがそろった M_SW がコードの既定で on 待ち＝app\/lib\/switch-stage\.ts/);
  assert.equal(v({ judge: { day: "2027-01-05", read: 2, dropped: 0, codeDefault: [] } }).state, "ok");
});

ok("読めない側は ？（緑にしない）・事実が無ければ ？", () => {
  assert.equal(v({ autoOn: null }).state, "unknown");
  assert.equal(v({ judge: null }).state, "unknown");
  assert.equal(exitChainVerdict(null, MORNING).state, "unknown");
  assert.match(exitChainLine(facts({ autoOn: null }), MORNING), /自動で on: 今日と昨日 ？本/);
});

ok("控えの読み: 同じ晩の何回分かを1つに（積んだ名は重ねない・断りは上限とほかに分ける）・壊れた控えは null", () => {
  const p = exitChainPlanOf("2027-01-04", { runs: [
    { at: "2027-01-04T17:00:00Z", mainReady: false, queued: [], refused: [] },
    { at: "2027-01-04T18:00:00Z", mainReady: true, queued: ["A_SW", "B_SW"], refused: [{ sw: "C_SW", why: "晩の上限 $10 を超える" }, { sw: "D_SW", why: "段の表に off の行" }] },
    { at: "2027-01-04T18:40:00Z", mainReady: true, queued: ["B_SW"], refused: [{ sw: "C_SW", why: "晩の上限 $10 を超える" }] },
  ], rows: [{ code: "live" }, { code: "stack" }, { code: "stack" }] });
  assert.ok(p);
  assert.deepEqual([p.runs, p.mainReady, p.queued, p.capRefused, p.refused.map((r) => r.sw), p.counts.stack, offOf(p), p.atMs], [3, true, 2, 1, ["D_SW"], 2, 2, Date.parse("2027-01-04T18:40:00Z")]);
  assert.equal(exitChainPlanOf("2027-01-04", { runs: [] }), null);
  assert.equal(exitChainPlanOf("2027-01-04", null), null);
});

ok("置き場の読み: 一番新しい晩・7日前の off・係の印の訳・使える控えだけ（見るだけの控えは数えない）", () => {
  const root = mkdtempSync(join(tmpdir(), "exit-chain-"));
  try {
    mkdirSync(join(root, "exit-plan")); mkdirSync(join(root, "one-only"));
    const w = (f: string, j: unknown) => writeFileSync(join(root, f), typeof j === "string" ? j : JSON.stringify(j));
    w("exit-plan/2026-12-28.json", { runs: [{ at: "2026-12-28T18:00:00Z" }], rows: [{ code: "stack" }, { code: "live" }] });
    w("exit-plan/2027-01-04.json", { runs: [{ at: "2027-01-04T18:00:00Z", mainReady: true, queued: ["A_SW"] }], rows: [{ code: "stack" }] });
    w("exit-plan/view-1231.json", { runs: [{ at: "2027-01-05T00:00:00Z" }], rows: [] });
    w("exit-plan/auto-2027-01-04.json", { v: 1, hold: "晩の上限" });
    const one = (label: string, t: string, good: boolean) => ({ v: 1, label, switch: label, at: t, ok: good, problems: [] });
    w("one-only/a.json", one("a", "2027-01-04T19:00:00Z", true)); w("one-only/b.json", one("b", "2027-01-03T20:00:00Z", true)); w("one-only/c.json", one("c", "2027-01-04T19:00:00Z", false)); w("one-only/d.json", "{書きかけ");
    const f = readExitChainFiles(root, MORNING);
    assert.deepEqual([f.plan?.night, f.plan?.queued, f.offWeekAgo, f.hold, f.ones], ["2027-01-04", 1, { night: "2026-12-28", off: 1 }, "晩の上限", { last36h: 2, waiting: 1 }]);
    assert.deepEqual(readExitChainFiles(join(root, "none"), MORNING), { plan: null, offWeekAgo: null, hold: null, ones: { last36h: 0, waiting: 0 } });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

ok("流れの点検の行: 1行・台帳と設計知見に結ばれ、読んでいない時は ？", () => {
  const rows = exitChainFlowRows();
  assert.deepEqual([rows.length, rows[0].id, rows[0].ledgerItem, rows[0].kb?.[0]], [1, "exit_chain", 2253, "180ef0ef"]);
  assert.equal(rows[0].judge({ nowMs: MORNING } as never).state, "unknown");
  assert.equal(rows[0].judge({ nowMs: MORNING, exitChain: facts() } as never).state, "ok");
});

console.log(`exit-chain-watch: ${n} ok`);
