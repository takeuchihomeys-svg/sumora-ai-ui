// scripts/lib/__tests__/exam-unusable.test.ts — 判断に使えなかった試験の訳の振り分け（verdict は 12/08 の晩の実物）
import assert from "node:assert/strict";
import { classifyRun, classifyRefusal, summarizeNight, repeatedReasons, requeuePlan, morningLine, savingHitsOf, parseUsd, realmissGroupOf, type RunLite } from "../exam-unusable";
import { cmdFactsOf, realmissOnOf } from "../exam-cmd-result";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log("  OK  " + name); } catch (e) { fail++; console.log("  NG  " + name + "\n      " + (e as Error).message); } };
const REQ = { switch: "X_SW", env: { X_SW: "on" }, runner: "brain-exam", only: "q001,q002", repeat: 2, cwd: "C:/w", owner: "作業員D" };
const run = (verdict: string, o: Partial<RunLite> = {}): RunLite => ({ label: "lab", verdict, usd: 0.3, at: "2026-12-08T15:00:00Z", req: REQ, ...o });

const NO_BASE = "比べられない（基準の回が無い・両方で解いた 0/5問・既定 on の判断に使わない・基準 main-10e6ff0-ec948c3dad）・使い回し: LLM 3/3回は録音";
const FEW = "比べた問題が少ない（両方で解いた 2/3問・悪化0とは言わない・既定 on の判断に使わない）・使い回し: LLM 4/30回は録音";
const OK0 = "確かな悪化0（比べた 4/4問）・使い回し: LLM 9/34回は録音・入力が main と同じ回 0/4";
const W_SINGLE = "確かな悪化 1（q106 合格 前 1/1 → 今 0/1（前も今も1回ずつ＝--repeat=3 で確かめる））・使い回し: LLM 10/58回は録音";
const W_MIX = "確かな悪化 2（q434 合格 前 2/2 → 今 1/2／q547 合格 前 1/1 → 今 0/1（前も今も1回ずつ＝--repeat=3 で確かめる））・使い回し: LLM 16/50回は録音";
const W_EARLY = "確かな悪化 1（q545 合格 前 4/4 → 今 2/4）（早めの打ち切り）・使い回し: LLM 0/0回は録音";

console.log("■ 回の振り分け");
t("使えた回・tsc・流し終えたは null", () => { assert.equal(classifyRun(run(OK0)), null); assert.equal(classifyRun(run("tsc 0（リモート）")), null); assert.equal(classifyRun(run("流し終えた（採点は依頼者）")), null); assert.equal(classifyRun(run(W_EARLY)), null); assert.equal(classifyRun(run(W_MIX)), null); });
t("基準の回が無い・比べた問題が少ない・ビルド失敗", () => { assert.equal(classifyRun(run(NO_BASE)), "no_base"); assert.equal(classifyRun(run(FEW)), "few_compared"); assert.equal(classifyRun(run("ビルド失敗（リモート・型以外の可能性・終わりの番号 1）")), "build_fail"); });
t("悪化が1回ずつだけ＝揺れ", () => assert.equal(classifyRun(run(W_SINGLE)), "flaky_single"));
t("env にスイッチが無い＝入れ忘れ（verdict より先）", () => assert.equal(classifyRun(run(OK0, { req: { ...REQ, env: {} } })), "env_missing"));
t("env に無くても印が出ていれば入れ忘れにしない", () => assert.equal(classifyRun(run(OK0, { req: { ...REQ, env: {} }, reachMarked: 3, reachRows: 5 })), null));
t("印が0＝届いていない", () => assert.equal(classifyRun(run(OK0, { reachMarked: 0, reachRows: 5 })), "no_reach"));
t("スイッチ名でない switch（二分の印）は env を見ない・複数は全部 on", () => {
  assert.equal(classifyRun(run(OK0, { req: { ...REQ, switch: "?", env: {} } })), null);
  assert.equal(classifyRun(run(OK0, { req: { ...REQ, switch: "A_SW,B_SW", env: { A_SW: "on" } } })), "env_missing");
});

console.log("■ 断りの振り分け");
t("kind と why から", () => {
  const f = (kind: string, why: string) => classifyRefusal({ at: "", label: "x", kind, why });
  assert.equal(f("作業ツリーが古い", ""), "stale_tree"); assert.equal(f("晩の上限", ""), "night_cap"); assert.equal(f("重なり", ""), "overlap"); assert.equal(f("前が作れない", ""), "no_prev"); assert.equal(f("点検", ""), "check");
  assert.equal(f("その他", "積まない: --env=PREF_MAP_BRAIN=on が無い（off 同士の比べになる）。わざと off だけを回す時は --env-off-ok"), "env_missing");
  assert.equal(f("その他", "積まない: 前提のスイッチが無い: APPLY_ROUTE_ACK_SETUP_NOT_TODAY は APPLY_ROUTE_NEXT_BY_TURN=on が要る"), "parent_missing");
  assert.equal(f("その他", "何か"), "other_refused");
});

console.log("■ 積み直しの案");
t("入れ忘れは --env に足す・基準なしは同じ晩の注記・揺れは悪化の問題だけ3回", () => {
  assert.ok(requeuePlan(run(OK0, { req: { ...REQ, env: {} } }), "env_missing")!.includes("--env=X_SW=on"));
  assert.ok(requeuePlan(run(NO_BASE), "no_base")!.includes("night-base"));
  const fl = requeuePlan(run(W_SINGLE), "flaky_single")!;
  assert.ok(fl.includes("--only=q106") && fl.includes("--repeat=3"), fl);
});
t("少ないは replan の案を使う・作業ツリーの訳は案なし", () => {
  assert.equal(requeuePlan(run(FEW, { replanCmd: "npx tsx ... --label=lab-rp" }), "few_compared"), "npx tsx ... --label=lab-rp");
  assert.equal(requeuePlan(run(NO_BASE), "stale_tree"), null);
});

console.log("■ 晩の数え");
const night = summarizeNight("2026-12-08", [run(OK0, { usd: 0.2 }), run(NO_BASE, { usd: 0.3, label: "a" }), run(FEW, { usd: 0.4, label: "b" }), run(FEW, { usd: 0.1, label: "c" })],
  [{ at: "", label: "r1", kind: "作業ツリーが古い", why: "w" }, { at: "", label: "r1", kind: "作業ツリーが古い", why: "w" }, { at: "", label: "r2", kind: "晩の上限", why: "u" }]);
t("使えた回・使えなかった額・同じ断りは1つ", () => { assert.equal(night.usable, 1); assert.equal(night.usdUnusable, 0.8); assert.equal(night.usdAll, 1); assert.equal(night.refused, 2); });
t("一番多い訳と直しの候補", () => { assert.equal(night.top?.reason, "few_compared"); assert.ok(night.top!.fix.includes("夜の基準")); });
t("積み直しの案が回の数だけ", () => assert.equal(night.requeue.length, 3));
t("朝の1行", () => { const l = morningLine(night); assert.ok(l.includes("回 3/4") && l.includes("$0.8/$1") && l.includes("断り 2") && l.includes("積み直しの案 3本"), l); });
t("節約の台帳の行は unusable:<訳>・open（safe）", () => { const h = savingHitsOf(night, "2026-12-08T15:00:00Z"); assert.ok(h.every((x) => /^unusable:[a-z_]+$/.test(x.key) && x.safe && x.kind === "other")); });
t("2晩続いた訳（上位3つの重なり）", () => {
  const prev = summarizeNight("2026-12-07", [run(FEW, { label: "p" })], []);
  assert.deepEqual(repeatedReasons(prev, night), ["few_compared"]);
  assert.deepEqual(repeatedReasons(null, night), []);
});
t("$ の字を読む", () => { assert.equal(parseUsd("$0.113"), 0.113); assert.equal(parseUsd(undefined), 0); });

t("断り: 問題の置き場の食い違い", () => assert.equal(classifyRefusal({ at: "2026-12-09T03:00:00Z", label: "x", kind: "問題の置き場", why: "問題の置き場の食い違い: …" }), "store_mismatch"));
console.log("■ 係の cmd の試験（2026-12-24 W2 #1669 追記・12/23 の rt-main-1223・rt-on-1223 の実物の形）");
{
  const MAIN_CMD = "scripts/realmiss-table-run.ts --group=main --label=rt-main-1223 --plan-cap-usd=10 --groups=2 --repeat-miss=1 --repeat-added=1 --repeat-guard=1";
  const ON_CMD = "scripts/realmiss-table-run.ts --group=on --label=rt-on-1223 --main=rt-main-1223 --plan-cap-usd=10 --groups=2 --repeat-miss=1 --repeat-added=1 --repeat-guard=1";
  const jMain = { label: "rt-main-1223", owner: "W2", switch: "", runner: "cmd", cmds: [MAIN_CMD], codes: [1], usd: "$2.290", verdict: "失敗あり（終わりの番号 1）", at: "2026-12-23T14:35:59.710Z" };
  const jOn = { label: "rt-on-1223", owner: "W2", switch: "", runner: "cmd", cmds: [ON_CMD], codes: [1], usd: "$4.499", verdict: "失敗あり（終わりの番号 1）", at: "2026-12-23T15:28:22.442Z" };
  const onOf = realmissOnOf([jMain, jOn]);
  t("本物の外れの表の引数を読む・main の組の対の全部 on", () => { assert.deepEqual(realmissGroupOf([ON_CMD]), { group: "on", label: "rt-on-1223", main: "rt-main-1223" }); assert.equal(realmissGroupOf(["scripts/other.ts --group=main"]), null); assert.equal(onOf.get("rt-main-1223"), "rt-on-1223"); });
  // 12/23 の比べのファイル（全部 on の組が書いた・2つの組の点検で使えない）
  const cmp1223 = JSON.stringify({ main: "rt-main-1223", on: "rt-on-1223", groupsOk: false, all: { compared: 61 } });
  const readOf = (body: string | null) => (p: string) => { if (body == null || !p.endsWith("rt-on-1223.realmiss-compare.json")) throw new Error("ENOENT"); return body; };
  const REQC = { runner: "cmd", cwd: "C:/night", owner: "W2" };
  const lite = (j: typeof jMain, read: (p: string) => string): RunLite => ({ label: j.label, verdict: j.verdict, usd: parseUsd(j.usd), at: j.at, req: REQC, cmd: cmdFactsOf(j, REQC.cwd, onOf, read) });
  const m1223 = lite(jMain, readOf(cmp1223)), o1223 = lite(jOn, readOf(cmp1223));
  t("12/23 の形: 2本とも結果の付かない回（終わりの番号 1）", () => { assert.equal(classifyRun(m1223), "no_result"); assert.equal(classifyRun(o1223), "no_result"); });
  t("12/23 の形: 使えなかった額＝$6.789・一番多い訳は結果の付かない回（今までは cmd を数えず $0）", () => { const s = summarizeNight("2026-12-23", [m1223, o1223, run(OK0)], []); assert.equal(s.usdUnusable, 6.789); assert.equal(s.usable, 1); assert.equal(s.top?.reason, "no_result"); });
  const okCmp = JSON.stringify({ main: "rt-main-1225", on: "rt-on-1223", groupsOk: true, all: { compared: 61 } });
  const DONE_V = "流し終えた（採点は依頼者）"; // 係が cmd の終わりの番号が全部 0 の時に書く verdict（exam-conductor）
  t("完走（終わりの番号 0）で比べが使える＝使えた回（main も on も）", () => { const jm = { ...jMain, codes: [0], verdict: DONE_V }; const jo = { ...jOn, codes: [0], verdict: DONE_V }; assert.equal(classifyRun(lite(jm, readOf(okCmp))), null); assert.equal(classifyRun(lite(jo, readOf(okCmp))), null); });
  t("「流し終えた」でも比べが使えない本物の外れの表の組は結果の付かない回（verdict の早い返しより先に見る）", () => { const jo = { ...jOn, codes: [0], verdict: DONE_V }; assert.equal(classifyRun(lite(jo, readOf(cmp1223))), "no_result"); });
  t("終わりの番号 0 でも比べが2つの組の点検で使えない・比べた問題 0・比べのファイルが無い＝結果の付かない回", () => {
    const jo = { ...jOn, codes: [0], verdict: "終わりの番号 0" };
    assert.equal(classifyRun(lite(jo, readOf(cmp1223))), "no_result");
    assert.equal(classifyRun(lite(jo, readOf(JSON.stringify({ groupsOk: true, all: { compared: 0 } })))), "no_result");
    assert.equal(classifyRun(lite(jo, readOf(null))), "no_result");
  });
  t("main の組の対の全部 on が無い（関所で止まった・積まれていない）＝main の費用も結果が付かない", () => { const jm = { ...jMain, codes: [0], verdict: "終わりの番号 0" }; assert.equal(classifyRun({ label: jm.label, verdict: jm.verdict, usd: 2.29, at: jm.at, req: REQC, cmd: cmdFactsOf(jm, REQC.cwd, new Map(), readOf(okCmp)) }), "no_result"); });
  t("本物の外れの表でない cmd は終わりの番号だけで決める・事実が無い時は verdict の「失敗あり」", () => {
    const jx = { label: "x", runner: "cmd", cmds: ["scripts/other.ts --write"], codes: [0], usd: "$0.20", verdict: "終わりの番号 0", at: "2026-12-23T15:00:00Z" };
    assert.equal(classifyRun({ label: "x", verdict: jx.verdict, usd: 0.2, at: jx.at, req: REQC, cmd: cmdFactsOf(jx, REQC.cwd, new Map(), readOf(null)) }), null);
    assert.equal(classifyRun({ label: "x", verdict: jx.verdict, usd: 0.2, at: jx.at, req: REQC, cmd: cmdFactsOf({ ...jx, codes: [2] }, REQC.cwd, new Map(), readOf(null)) }), "no_result");
    assert.equal(classifyRun({ label: "x", verdict: "失敗あり（終わりの番号 1）", usd: 0.2, at: jx.at, req: REQC }), "no_result");
  });
  // 2026-12-31 統括役（台帳 #2173）: brain-exam が1問も回さなかった cmd の回（12/31 の shd1231 の4本の形）は結果の付かない回・一部 0問は今まで通り
  t("係の cmd の「0問（…）」は結果の付かない回", () => {
    const Z = "0問（brain-exam が1問も回さなかった＝問題が全部外れた・採点なし）";
    const jz = { label: "shd-off", runner: "cmd", cmds: ["scripts/brain-exam.ts --only=q501 --label=shd-off"], codes: [0], usd: "$0.00", verdict: Z, at: "2026-12-31T05:00:00Z" };
    assert.equal(classifyRun({ label: jz.label, verdict: Z, usd: 0, at: jz.at, req: REQC, cmd: cmdFactsOf(jz, REQC.cwd, new Map(), readOf(null)) }), "no_result");
    assert.equal(classifyRun({ label: jz.label, verdict: Z, usd: 0, at: jz.at, req: REQC }), "no_result");
    const PART = "流し終えた（採点は依頼者）・うち brain-exam の 0問の回 1/2本";
    assert.equal(classifyRun({ label: "x", verdict: PART, usd: 0.2, at: jz.at, req: REQC, cmd: cmdFactsOf({ ...jz, verdict: PART }, REQC.cwd, new Map(), readOf(null)) }), null);
  });
}
console.log(`\nexam-unusable: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
