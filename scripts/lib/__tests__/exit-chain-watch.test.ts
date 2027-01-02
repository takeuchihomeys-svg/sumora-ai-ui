// scripts/lib/__tests__/exit-chain-watch.test.ts — 出口の数の行（作ったまま off → 積む → 判定 → on の、どの手が切れたか・台帳 #2253・KB 180ef0ef）
//   実行: npx tsx scripts/lib/__tests__/exit-chain-watch.test.ts
//   2027-01-02 統括役: 手が1つ切れた形ごとに赤になるか・切れた手の名が先頭に出るか・緑でも数が出るか・始める前と読めない時は赤にしないか・控えのファイルの読みを見る。
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT_CHAIN_FROM_NIGHT, exitChainFlowRows, exitChainLine, exitChainPlanOf, exitChainVerdict, offOf, readExitChainFiles, type ExitChainFacts, type ExitChainPlan } from "../exit-chain-watch";
import { EXAM_BRAIN_FROM_NIGHT, EXAM_BRAIN_ID, examBrainBreak, examBrainLine, examBrainVerdict, readExamBrainFiles, type ExamBrainFacts, type ExamBrainNight } from "../exit-chain-watch";
import { MISS_COVER_ID, missCoverBreak, missCoverLine, missCoverVerdict, readMissCoverFiles, type MissCoverNight } from "../exit-chain-watch";
import { oneLabelOf } from "../one-only";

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
    assert.deepEqual(readExitChainFiles(join(root, "none"), MORNING), { plan: null, offWeekAgo: null, hold: null, ones: { last36h: 0, waiting: 0 }, brain: { nights: [], broken: [], blocked: [], score: null }, cover: [] });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

ok("流れの点検の行: 出口の数と仲間の2行（試験のブレイン・外れの問題集）・台帳と設計知見に結ばれ、読んでいない時は ？", () => {
  const rows = exitChainFlowRows();
  assert.deepEqual([rows.length, rows[0].id, rows[0].ledgerItem, rows[0].kb?.[0]], [3, "exit_chain", 2253, "180ef0ef"]);
  assert.deepEqual([rows[2].id, rows[2].ledgerItem, rows[2].kb?.[0]], [MISS_COVER_ID, 2233, "b3532808"]);
  assert.equal(rows[2].judge({ nowMs: MORNING } as never).state, "unknown");
  assert.deepEqual([rows[1].id, rows[1].ledgerItem, rows[1].kb?.[0]], [EXAM_BRAIN_ID, 2233, "cb9a0410"]);
  assert.equal(rows[0].judge({ nowMs: MORNING } as never).state, "unknown");
  assert.equal(rows[0].judge({ nowMs: MORNING, exitChain: facts() } as never).state, "ok");
  assert.equal(rows[1].judge({ nowMs: MORNING } as never).state, "unknown");
  assert.equal(rows[1].judge({ nowMs: MORNING, exitChain: facts() } as never).state, "unknown", "試験のブレインの控えを読んでいない事実は緑にしない");
});

// ─── 2027-01-02 作業員W2（台帳 #2233・統括役 01/02 17時の頼み）: 試験のブレインが使われた（赤 ①〜④・止まりは数だけ・出口の数の行に届く） ───
const L = (sw: string) => oneLabelOf(sw, "0104");
const bn = (night: string, x: Partial<ExamBrainNight> = {}): ExamBrainNight => ({ night, mode: "on", misses: 20, carried: 2, failed: 1, rank: ["A_SW", "B_SW"], headChars: 5000, ...x });
const brain = (x: Partial<ExamBrainFacts> = {}): ExamBrainFacts => ({ nights: [bn("2027-01-03"), bn("2027-01-04")], broken: [], blocked: [], score: { night: "2027-01-03", n: 4, hit: 1 }, ...x });
const bf = (x: Partial<ExamBrainFacts> = {}, p: Partial<ExitChainPlan> = {}): ExitChainFacts => facts({ brain: brain(x), plan: plan({ queuedLabels: [L("A_SW"), L("X_SW")], ...p }) });

ok("試験のブレイン: 全部の手が動いた朝は緑・数（読んだ外れ・並び・並びから積んだ数・答え合わせ）が出る・出口の数の行にも短く出る", () => {
  const r = examBrainVerdict(bf(), MORNING);
  assert.equal(r.state, "ok");
  assert.match(r.why, /^試験のブレイン 01-04: 外れ 20番を読んだ（引き継ぎ 2・読めない 1）・並び 2本・必ず読む物 5000字・01-04 の晩に積んだ 2本のうち並びから 1本・答え合わせ 01-03: 比べた 4組・直った 1組$/);
  assert.equal(exitChainVerdict(bf(), MORNING).state, "ok");
  assert.match(exitChainLine(bf(), MORNING), /｜試験のブレイン 01-04 外れ 20番・並びから積んだ 1\/2本$/);
});

ok("① 計画の晩に積んだのに控えが無い（読めない）＝赤・出口の数の行は「切れた手: 試験のブレイン」", () => {
  const none = bf({ nights: [bn("2027-01-03")] });
  assert.match(examBrainVerdict(none, MORNING).why, /^控え exam-brain\/pick-2027-01-04\.json が無い（01-04 の晩に積んだ 6本は試験のブレインの予想なしで並んだ）/);
  assert.match(exitChainVerdict(none, MORNING).why, /^切れた手: 試験のブレイン（控え exam-brain\/pick-2027-01-04\.json が無い/);
  assert.match(examBrainBreak(bf({ nights: [bn("2027-01-03")], broken: ["2027-01-04"] }), MORNING) ?? "", /が読めない（書きかけか形が違う）/);
  assert.equal(examBrainBreak(bf({ nights: [bn("2027-01-03")] }, { queued: 0, queuedLabels: [] }), MORNING), null, "積まなかった晩は控えが無くても①にしない");
  assert.equal(examBrainBreak(bf({ nights: [bn("2027-01-03")] }, { atMs: MORNING - 40 * 3_600_000 }), MORNING), null, "古い計画は出口の数の行が「計画」で赤にする（ここでは見ない）");
  // 計画が前の晩の控えで並べた晩（今夜の控えが無い時の3晩以内の控え）: 赤のまま・訳の字で分ける
  assert.match(examBrainBreak(bf({ nights: [bn("2027-01-03")] }, { brainNight: "2027-01-03" }), MORNING) ?? "", /（01-04 の晩に積んだ 6本は 01-03 の控えの古い予想で並んだ＝その晩の外れを読んでいない）$/);
  assert.match(examBrainBreak(bf({ nights: [bn("2027-01-03")] }, { brainNight: null }), MORNING) ?? "", /は試験のブレインの予想なしで並んだ）$/);
});

ok("④ 控えは on なのに、積んだ回が控え無しで並べた（計画の runs[].brain.night が空）＝赤・前の形の控え（brain が無い）と shadow は見ない", () => {
  assert.match(examBrainBreak(bf({}, { brainNight: null }), MORNING) ?? "", /^01-04 の控えはあるのに、出口の計画が並べに使っていない（積んだ 6本の回の runs\[\]\.brain\.night が空/);
  assert.match(exitChainVerdict(bf({}, { brainNight: null }), MORNING).why, /^切れた手: 試験のブレイン（01-04 の控えはあるのに/);
  assert.equal(examBrainBreak(bf({}, { brainNight: "2027-01-04" }), MORNING), null, "その晩の控えで並べた");
  assert.equal(examBrainBreak(bf(), MORNING), null, "前の形の控え（runs[].brain が無い）は見ない");
  assert.equal(examBrainBreak(bf({ nights: [bn("2027-01-03"), bn("2027-01-04", { mode: "shadow" })] }, { brainNight: null, queuedLabels: [L("A_SW")] }), MORNING), null, "shadow は並べに使わない作り");
  assert.equal(examBrainBreak(bf({}, { brainNight: null, queued: 0, queuedLabels: [] }), MORNING), null, "積まなかった晩は見ない");
});

ok("③ 外れを1番も読まない晩が2晩続く（控えの無い晩も0番）＝赤・1晩だけ・始めた晩より前は数えない", () => {
  assert.match(examBrainBreak(bf({ nights: [bn("2027-01-04", { misses: 0 })] }), MORNING) ?? "", /^2晩続けて外れを1番も読んでいない（01-04 外れ 0番・01-03 控えなし）/);
  assert.equal(examBrainBreak(bf({ nights: [bn("2027-01-03"), bn("2027-01-04", { misses: 0 })] }), MORNING), null, "1晩だけは赤にしない");
  assert.equal(examBrainBreak({ ...bf({ nights: [bn("2027-01-04", { misses: 0 })] }), brainFrom: "2027-01-04" }, MORNING), null, "始めた晩より前の晩は数えない（まだ1晩）");
  assert.match(examBrainBreak(bf({ nights: [bn("2027-01-04", { misses: 0 })], broken: ["2027-01-03"] }), MORNING) ?? "", /01-03 控えが読めない/);
});

ok("② 控えは on なのに積んだ組が1本も並びに無い＝赤（並びが空なら空と言う）・shadow の晩は見ない", () => {
  assert.match(examBrainBreak(bf({}, { queuedLabels: [L("X_SW"), L("Y_SW")] }), MORNING) ?? "", /^01-04 の晩に積んだ 2本のどれも試験のブレインの並びに無い（並び 2本・頭 A_SW,B_SW）/);
  assert.match(examBrainBreak(bf({ nights: [bn("2027-01-03"), bn("2027-01-04", { rank: [] })] }, { queuedLabels: [L("X_SW")] }), MORNING) ?? "", /（並び 0本＝予想が空）/);
  assert.equal(examBrainBreak(bf({ nights: [bn("2027-01-03"), bn("2027-01-04", { mode: "shadow" })] }, { queuedLabels: [L("X_SW")] }), MORNING), null);
  assert.match(examBrainLine(bf({ nights: [bn("2027-01-03"), bn("2027-01-04", { mode: "shadow" })] })), /並び 2本（shadow＝並べに使わない）/);
});

ok("止まり（直ると読んだのに後の関所で止まる）は3本から名を出す・赤にしない・2本までは出さない", () => {
  const three = bf({ blocked: [{ sw: "G1_SW", score: 2 }, { sw: "G2_SW", score: 1 }, { sw: "G3_SW", score: 0.5 }] });
  assert.equal(exitChainVerdict(three, MORNING).state, "ok");
  assert.match(exitChainLine(three, MORNING), /・止まりを外せば効く 3本（G1_SW,G2_SW,G3_SW）$/);
  assert.equal(examBrainVerdict(three, MORNING).state, "ok");
  assert.doesNotMatch(exitChainLine(bf({ blocked: [{ sw: "G1_SW", score: 2 }, { sw: "G2_SW", score: 1 }] }), MORNING), /止まりを外せば/);
});

ok("試験のブレイン: 始めた晩の次の朝9時までは ？（赤にしない）・控えを読んでいない時は出口の数の行に出さない", () => {
  const early = bf({ nights: [] });
  assert.equal(EXAM_BRAIN_FROM_NIGHT, "2027-01-02");
  assert.equal(examBrainVerdict({ ...early, brainFrom: "2027-01-05" }, MORNING).state, "unknown");
  assert.match(examBrainVerdict({ ...early, brainFrom: "2027-01-05" }, MORNING).why, /^01-05 の晩から読む（最初の判定は次の朝9時から）/);
  assert.equal(examBrainBreak({ ...early, brainFrom: "2027-01-05" }, MORNING), null);
  assert.doesNotMatch(exitChainLine(facts(), MORNING), /試験のブレイン/);
  assert.equal(examBrainVerdict(null, MORNING).state, "unknown");
});

ok("控えの読み: 計画の行の gate を止まりに・積んだ名を残す／試験のブレインの控え（壊れた物・答え合わせ・7晩まで）", () => {
  const p = exitChainPlanOf("2027-01-04", { runs: [{ at: "2027-01-04T18:00:00Z", mainReady: true, queued: [L("A_SW")] }, { at: "2027-01-04T19:00:00Z", mainReady: true, queued: [L("A_SW"), L("B_SW")] }], rows: [{ code: "gate", sw: "G_SW" }, { code: "stack", sw: "A_SW" }, { code: "gate" }] });
  assert.deepEqual([p?.queuedLabels, p?.gates], [[L("A_SW"), L("B_SW")], ["G_SW"]]);
  assert.equal(p && "brainNight" in p, false, "前の形の控え（runs[].brain が無い）は brainNight を置かない");
  // 積んだ回（queued のある一番新しい回）の runs[].brain.night: 晩の字だけ・null は控え無し・積まなかった後の回は見ない
  const pb = (runs: unknown[]) => exitChainPlanOf("2027-01-04", { runs: runs as never, rows: [] })?.brainNight;
  assert.equal(pb([{ at: "2027-01-04T18:00:00Z", queued: [L("A_SW")], brain: { night: "2027-01-03" } }, { at: "2027-01-04T22:00:00Z", queued: [], brain: { night: "2027-01-04" } }]), "2027-01-03");
  assert.equal(pb([{ at: "2027-01-04T18:00:00Z", queued: [L("A_SW")], brain: { night: null } }]), null);
  assert.equal(pb([{ at: "2027-01-04T18:00:00Z", queued: [L("A_SW")], brain: { night: "壊れた字" } }]), null);
  assert.equal(pb([{ at: "2027-01-04T18:00:00Z", queued: [], brain: { night: "2027-01-04" } }]), undefined, "積んだ回が無ければ置かない");
  const root = mkdtempSync(join(tmpdir(), "exam-brain-"));
  try {
    mkdirSync(join(root, "exam-brain"));
    const w = (f: string, j: unknown) => writeFileSync(join(root, "exam-brain", f), typeof j === "string" ? j : JSON.stringify(j));
    const pick = (night: string, rank: Array<{ sw: string; score: number }>) => ({ v: 1, night, at: `${night}T14:00:00Z`, basedOn: "rt-main-x", mode: "on", head: { chars: 900, hash: "h", sections: [] },
      misses: [{ id: "q1", turn: null, weight: 3, state: "no_fix", why: "w", layer: "読み違い", think: "t", picks: [{ sw: "G_SW", p: 0.6, how: "h" }], refs: [], build: null, carried: "2027-01-01" }, { id: "q2", turn: null, weight: 1, state: "no_fix", why: "w", layer: "", think: "", picks: [], refs: [], build: null }],
      failed: [{ id: "q3", why: "読めない" }], rank: rank.map((r) => ({ ...r, ids: ["q1"] })), usage: { calls: 2, usd: 0.02, hit: 0.5 } });
    for (const d of ["2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"]) w(`pick-${d}.json`, pick(d, []));
    w("pick-2027-01-02.json", "{書きかけ"); w("pick-2027-01-03.json", pick("2027-01-03", [{ sw: "A_SW", score: 1 }]));
    w("pick-2027-01-04.json", pick("2027-01-04", [{ sw: "G_SW", score: 1.8 }, { sw: "A_SW", score: 0.9 }, { sw: "LOW_SW", score: 0.1 }]));
    w("score-2027-01-02.json", { v: 1, night: "2027-01-02", n: 9, hit: 9, lines: [] }); w("score-2027-01-03.json", { v: 1, night: "2027-01-03", n: 5, hit: 2, lines: [] });
    const b = readExamBrainFiles(root, p);
    assert.deepEqual(b.nights.map((x) => x.night), ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-03", "2027-01-04"], "新しい7晩まで（壊れた晩は nights に入れず broken へ）");
    assert.deepEqual([b.broken, b.blocked, b.score], [["2027-01-02"], [{ sw: "G_SW", score: 1.8 }], { night: "2027-01-03", n: 5, hit: 2 }]);
    assert.deepEqual(b.nights[b.nights.length - 1], { night: "2027-01-04", mode: "on", misses: 2, carried: 1, failed: 1, rank: ["G_SW", "A_SW", "LOW_SW"], headChars: 900 });
    assert.deepEqual(readExamBrainFiles(root, null).blocked, [], "計画が無ければ止まりは数えない");
    assert.deepEqual(readExitChainFiles(root, MORNING).brain, { nights: b.nights, broken: b.broken, blocked: [], score: b.score }, "置き場の読みにも入る（計画の控えが無い置き場＝止まりは数えない）");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

// ─── 外れの問題集（2027-01-02 統括役・KB b3532808・竹内さん「反映した後にももう一回試す」） ───
ok("外れの問題集: 控えが無い晩と、2晩続けて手が止まっている番だけが赤", () => {
  const at = (s: string) => Date.parse(s), c = (night: string, idle: number[], over: Partial<MissCoverNight> = {}): MissCoverNight => ({ night, n: 18, fixed: 2, trying: 9, idle, asks: 1, reopened: 0, ...over });
  const f = (cover: MissCoverNight[] | null, over: Partial<ExitChainFacts> = {}): ExitChainFacts => ({ plan: null, offWeekAgo: null, hold: null, ones: { last36h: 0, waiting: 0 }, judge: null, autoOn: null, cover, coverFrom: "2027-01-02", ...over });
  assert.equal(missCoverBreak(f([]), at("2027-01-03T08:00:00+09:00")), null, "始めた晩の次の朝9時までは見ない");
  assert.match(String(missCoverBreak(f([]), at("2027-01-03T09:30:00+09:00"))), /01-02 の晩の控え .*が無い/);
  assert.equal(missCoverBreak(f([c("2027-01-02", [20613])]), at("2027-01-03T09:30:00+09:00")), null, "1晩だけの止まりは赤にしない（その晩に行が立つ）");
  assert.match(String(missCoverBreak(f([c("2027-01-02", [20613, 22221]), c("2027-01-03", [20613])]), at("2027-01-04T09:30:00+09:00"))), /2晩続けて.*#20613/);
  assert.ok(!String(missCoverBreak(f([c("2027-01-02", [20613, 22221]), c("2027-01-03", [20613])]), at("2027-01-04T09:30:00+09:00"))).includes("22221"), "動き出した番の名は出さない");
  assert.equal(missCoverBreak(f([c("2027-01-02", [20613]), c("2027-01-03", [25700])]), at("2027-01-04T09:30:00+09:00")), null, "止まっている番が入れ替わった＝続いていない");
  assert.match(String(missCoverBreak(f([c("2027-01-02", [])]), at("2027-01-04T09:30:00+09:00"))), /01-03 の晩の控え/, "昨日の控えが無ければ赤（おとといの控えで緑にしない）");
  assert.equal(missCoverVerdict(f(null), at("2027-01-04T09:30:00+09:00")).state, "unknown");
  assert.equal(missCoverVerdict(f([c("2027-01-03", [])]), at("2027-01-04T09:30:00+09:00")).state, "ok");
  assert.match(missCoverLine([c("2027-01-03", [1, 2, 3, 4, 5, 6, 7])]), /手が止まっている 7＝#1・#2・#3・#4・#5 ほか2/);
  // 出口の数の行（いつも出る must-see の行）の中で見える
  const row = exitChainFlowRows().find((r) => r.id === MISS_COVER_ID);
  assert.ok(row && row.kb?.includes("b3532808"), "流れの点検に行がある");
  const root = mkdtempSync(join(tmpdir(), "miss-cover-"));
  try {
    mkdirSync(join(root, "exam-brain"));
    writeFileSync(join(root, "exam-brain", "cover-2027-01-02.json"), JSON.stringify({ v: 1, night: "2027-01-02", n: 3, byState: { fixed_main: 1, flaky: 1, no_fix: 1 }, idle: [7], asks: [{ turn: 9 }], reopened: [501] }));
    writeFileSync(join(root, "exam-brain", "cover-2027-01-03.json"), "{書きかけ");
    assert.deepEqual(readMissCoverFiles(root), [{ night: "2027-01-02", n: 3, fixed: 1, trying: 1, idle: [7], asks: 1, reopened: 1 }], "壊れた控えは飛ばす");
    assert.equal(readExitChainFiles(root, at("2027-01-04T09:30:00+09:00")).cover?.length, 1, "置き場の読みに入る");
    assert.deepEqual(readMissCoverFiles(join(root, "無い")), []);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

console.log(`exit-chain-watch: ${n} ok`);
