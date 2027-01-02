// 2026-12-25 作業員W2（台帳 #1707）: 毎晩の本物の外れの表を係が自分で積む・積まれなかった晩と壊れた晩を数える（realmiss-auto）
// 実行: npx tsx scripts/lib/__tests__/realmiss-auto.test.ts（env 不要・一時の置き場だけ・全 OK で exit 0）
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addRefusalLineOf, claimRealmissAuto, realmissReserveUsd, humanStackedLabels, inRealmissWindow, judgedNight, nightLabelsOf, nightRunState, nightRunsOf, partialNightsOf, readRealmissMark, realmissAutoDue, realmissAutoMode,
  realmissAutoWindow, realmissFlowVerdict, realmissMorningLine, realmissNightFacts, realmissTally, writeRealmissMark, REALMISS_AUTO_MAX_TRIES, REALMISS_SINCE_NIGHT,
  realmissPairCapsOf, autoJobFitOf, tableJobLiteOfArgv, withCapArgv, queuedFileOfLabel, pairLeftOf, PAIR_UNDO_SUFFIX, REALMISS_PAIR_MIN_USD, REALMISS_AUTO_JOB_MIN_USD,
  type GroupRun, type NightRun, type RealmissAutoMark, type RealmissNightsFact,
  REALMISS_TABLE_PRIORITY, tablePriorityArg,
} from "../realmiss-auto";
import { compareJobs } from "../exam-conductor-core"; // 2027-01-02 作業員W2（#2253）: 表の2組の並び
import { decidePairPin, pairPartnerLabels } from "../exam-worktree-sync"; // 2027-01-02 作業員W2（#2253）: 対の守り
import { cmdJobPlanUsd, isOpenaiNightJob, nightBudgetGate, type NightJob } from "../exam-cost-gate";
import { BRAIN_USD_PER_REP, DRAFT_USD_PER_REP } from "../exam-plan";
import { morningCacheLines } from "../morning-cache-lines";
import { UNCOMPARABLE_FILE } from "../realmiss-compare";
import { realmissNightRecordOf, writeRealmissNight, REALMISS_PARTIAL_RED, type NightRowIn, type PartRunLite, type RealmissNightRecord } from "../realmiss-night";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`NG ${name}`); throw e; } };
const jst = (s: string) => Date.parse(`${s}+09:00`);

t("スイッチと窓: 既定 on・22時〜翌2時（2時ちょうどは外）・時の上書き", () => {
  assert.equal(realmissAutoMode({}), "on"); assert.equal(realmissAutoMode({ EXAM_REALMISS_AUTO: "shadow" }), "shadow"); assert.equal(realmissAutoMode({ EXAM_REALMISS_AUTO: " OFF " }), "off");
  const w = realmissAutoWindow({});
  assert.deepEqual(w, { start: 22, end: 2 });
  assert.ok(inRealmissWindow(jst("2026-12-25T22:00:00"), w) && inRealmissWindow(jst("2026-12-26T01:59:00"), w));
  assert.ok(!inRealmissWindow(jst("2026-12-26T02:00:00"), w) && !inRealmissWindow(jst("2026-12-25T21:59:00"), w));
  assert.deepEqual(realmissAutoWindow({ EXAM_REALMISS_AUTO_HOUR: "23", EXAM_REALMISS_AUTO_LAST_HOUR: "x" }), { start: 23, end: 2 }, "読めない値は既定");
  assert.ok(inRealmissWindow(jst("2026-12-25T13:00:00"), { start: 9, end: 17 }), "日をまたがない窓");
});

t("積む時か: 窓の内で印が無ければ積む・決まった印は同じ晩に試さない・積めなかった回は20分空けて3回まで・前の晩の印は見ない", () => {
  const at = jst("2026-12-25T22:30:00");
  const d0 = realmissAutoDue(null, at, {});
  assert.equal(d0.due, true); assert.equal(d0.key, "2026-12-25");
  assert.equal(realmissAutoDue(null, jst("2026-12-26T01:00:00"), {}).key, "2026-12-25", "0時を過ぎても同じ晩");
  const m = (status: RealmissAutoMark["status"], o: Partial<RealmissAutoMark> = {}): RealmissAutoMark => ({ key: "2026-12-25", at: new Date(at - 10 * 60_000).toISOString(), status, ...o });
  for (const s of ["stacked", "human", "held", "shadow"] as const) {
    assert.equal(realmissAutoDue(m(s), at, {}).due, false, s);
    // 2026-12-30 W2（#1721 (3) の壊しの点検で見つけた同じ型）: 10分前の印だけだと「間を空ける」でも due=false になり、決まった印を見なくても通っていた
    assert.deepEqual(realmissAutoDue(m(s, { at: new Date(at - 3 * 3_600_000).toISOString() }), at, {}), { due: false, key: "2026-12-25", why: `この晩は済み（${s}）` }, `${s}（3時間前）`);
  }
  assert.equal(realmissAutoDue(m("failed", { tries: 1 }), at, {}).due, false, "間を空ける");
  assert.equal(realmissAutoDue(m("failed", { tries: 1 }), at + 11 * 60_000, {}).due, true, "20分たてばもう一度");
  assert.equal(realmissAutoDue(m("failed", { tries: REALMISS_AUTO_MAX_TRIES }), at + 60 * 60_000, {}).due, false, "3回で止める");
  assert.equal(realmissAutoDue({ ...m("stacked"), key: "2026-12-24" }, at, {}).due, true, "前の晩の印は見ない");
  assert.equal(realmissAutoDue(null, at, { EXAM_REALMISS_AUTO: "off" }).due, false);
  assert.equal(realmissAutoDue(null, jst("2026-12-26T03:00:00"), {}).due, false, "窓の外");
  assert.equal(realmissAutoDue(null, at, { EXAM_REALMISS_AUTO: "shadow" }).due, true, "shadow も数える（積まないのは係の側）");
});

t("人が積んだか: 列・結果の名前のその晩の2組（後ろに1字まで）だけ・別の組（-sit）と別の晩は数えない（12/24 の実物の名前）", () => {
  const names = [
    "2026-12-24T16-49-39-115Z-rt-main-1224.json", "2026-12-24T18-02-15-144Z-rt-on-1224r.json", "2026-12-24T18-01-58-486Z-rt-main-1224r.json.claimed",
    "rt-main-1224.out.log", "2026-12-24T16-50-10-670Z-rt-main-1224-sit.json.held-matmiss", "2026-12-24T16-50-24-669Z-rt-sit-1224.json.held-matmiss", "rt-main-1223.json",
  ];
  assert.deepEqual(humanStackedLabels(names, "1224"), ["rt-main-1224", "rt-main-1224r", "rt-on-1224r"]);
  assert.deepEqual(humanStackedLabels(names, "1225"), []);
  assert.deepEqual(nightLabelsOf("2026-12-25"), { mmdd: "1225", main: "rt-main-1225", on: "rt-on-1225" });
});

t("札: 同じ回は1つの係だけ・次の回は取れる", () => {
  const dir = mkdtempSync(join(tmpdir(), "ra-lock-"));
  try {
    assert.equal(claimRealmissAuto(dir, "2026-12-25", 1, "a"), true);
    assert.equal(claimRealmissAuto(dir, "2026-12-25", 1, "b"), false);
    assert.equal(claimRealmissAuto(dir, "2026-12-25", 2, "a"), true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── 晩ごとの状態（12/23・12/24 の実物の形） ──
const gr = (label: string, codes: number[], at: string, verdict = codes.every((c) => c === 0) ? "流し終えた（採点は依頼者）" : `失敗あり（終わりの番号 ${codes[0]}）`): GroupRun => ({ label, codes, verdict, at });
const runOf = (key: string, o: { results?: GroupRun[]; queue?: string[]; mark?: RealmissAutoMark | null; compare?: NightRun["compare"] } = {}): NightRun =>
  nightRunsOf({ keys: [key], marks: new Map(o.mark ? [[key, o.mark]] : []), results: o.results ?? [], queueNames: o.queue ?? [], compare: o.compare ?? null })[0];

t("12/23 の晩（2組とも終わりの番号 1）は壊れた・12/24 の晩は main が2回（後の回を使う）・全部 on は流れている途中", () => {
  const morning = jst("2026-12-24T08:00:00");
  const r23 = runOf("2026-12-23", { results: [gr("rt-main-1223", [1], "2026-12-23T14:35:59.710Z"), gr("rt-on-1223", [1], "2026-12-23T15:28:22.442Z")] });
  const s23 = nightRunState(r23, morning);
  assert.equal(s23.state, "broken"); assert.match(s23.why, /main の組 rt-main-1223 が終わりの番号 1/);
  const q24 = ["2026-12-24T16-49-48-274Z-rt-on-1224.json.skipped-superseded", "2026-12-24T18-02-15-144Z-rt-on-1224r.json", "2026-12-24T18-01-58-486Z-rt-main-1224r.json.claimed"];
  const r24 = runOf("2026-12-24", { results: [gr("rt-main-1224", [0], "2026-12-24T18:11:09.476Z")], queue: q24 });
  assert.equal(r24.main?.label, "rt-main-1224"); assert.deepEqual(r24.running, ["rt-main-1224r"]); assert.deepEqual(r24.queued, ["rt-on-1224r"]);
  assert.equal(nightRunState(r24, jst("2026-12-25T04:30:00")).state, "running");
  // 流れ終わった形: 後の main（r）と全部 on（r）・比べはその main の名
  const done = runOf("2026-12-24", { results: [gr("rt-main-1224", [0], "2026-12-24T18:11:09.476Z"), gr("rt-main-1224r", [0], "2026-12-24T19:20:00.000Z"), gr("rt-on-1224r", [0], "2026-12-24T21:00:00.000Z")], queue: ["2026-12-24T16-49-48-274Z-rt-on-1224.json.skipped-superseded"], compare: { main: "rt-main-1224r", on: "rt-on-1224r", total: 94, compared: 80, at: "2026-12-24T21:00:00Z" } });
  assert.equal(done.main?.label, "rt-main-1224r", "同じ晩の main は新しい回");
  const sd = nightRunState(done, jst("2026-12-25T07:00:00"));
  assert.equal(sd.state, "ok"); assert.match(sd.why, /比べた 80\/94/);
  const empty = runOf("2026-12-24", { results: done.main && done.on ? [done.main, done.on] : [], compare: { main: "rt-main-1224r", on: "rt-on-1224r", total: 94, compared: 0, at: null } });
  assert.equal(nightRunState(empty, jst("2026-12-25T07:00:00")).state, "broken", "比べが空は壊れた");
  const other = runOf("2026-12-24", { results: done.main && done.on ? [done.main, done.on] : [], compare: { main: "rt-main-1223", on: "rt-on-1223", total: 50, compared: 0, at: null } });
  assert.equal(nightRunState(other, jst("2026-12-25T07:00:00")).state, "ok", "前の晩の比べは見ない");
});

t("積まれなかった晩: 関所で止めた・shadow・積めなかった・印も結果も無い／まだ晩の前・窓の間は待つ", () => {
  const key = "2026-12-25";
  const mk = (status: RealmissAutoMark["status"], why = "x", tries = 1): RealmissAutoMark => ({ key, at: "2026-12-25T13:05:00Z", status, why, tries });
  const morning = jst("2026-12-26T07:00:00");
  assert.match(nightRunState(runOf(key, { mark: mk("held", "測れる 3/40") }), morning).why, /積む前の関所で止めた（測れる 3\/40）/);
  assert.equal(nightRunState(runOf(key, { mark: mk("shadow") }), morning).state, "not_stacked");
  assert.equal(nightRunState(runOf(key, { mark: mk("failed") }), jst("2026-12-25T22:30:00")).state, "waiting", "窓の内はもう一度試す");
  assert.equal(nightRunState(runOf(key, { mark: mk("failed") }), morning).state, "not_stacked", "窓を過ぎたら積まれなかった");
  assert.match(nightRunState(runOf(key), morning).why, /係の印も結果も無い/);
  assert.equal(nightRunState(runOf(key), jst("2026-12-25T23:00:00")).state, "waiting", "窓の間");
  assert.equal(nightRunState(runOf(key), jst("2026-12-25T15:00:00")).state, "waiting", "晩の前");
  assert.equal(nightRunState(runOf(key, { mark: mk("stacked") }), jst("2026-12-26T10:00:00")).state, "broken", "積んだのに結果が無いまま朝を過ぎた");
  assert.equal(nightRunState(runOf(key, { queue: ["2026-12-25T13-05-00-000Z-rt-main-1225.json"] }), jst("2026-12-26T07:00:00")).state, "running", "朝の窓の内は列で待つ");
  assert.equal(nightRunState(runOf(key, { queue: ["2026-12-25T13-05-00-000Z-rt-main-1225.json"] }), jst("2026-12-26T10:00:00")).state, "broken", "朝を過ぎても待ったまま");
  const mainOnly = runOf(key, { results: [gr("rt-main-1225", [0], "2026-12-25T15:00:00Z")] });
  assert.equal(nightRunState(mainOnly, jst("2026-12-26T03:00:00")).state, "running", "main だけ・朝の前");
  assert.match(nightRunState(mainOnly, jst("2026-12-26T10:00:00")).why, /全部 on の組が流れていない/);
  assert.match(nightRunState(runOf(key, { results: [gr("rt-main-1225", [0], "2026-12-25T15:00:00Z")], queue: ["2026-12-25T13-05-01-000Z-rt-on-1225.json.held-matmiss"] }), jst("2026-12-26T07:00:00")).why, /全部 on が列から外された（rt-on-1225（held-matmiss））/);
});

const fact = (runs: NightRun[], since = REALMISS_SINCE_NIGHT): RealmissNightsFact => ({ since, runs });

t("朝の1行: 昨晩が積まれなかった・壊れた・朝に終わっていない時だけ（流れた晩は出さない）・直近の晩の数を付ける・始まる前の晩は数えない", () => {
  const morning = jst("2026-12-26T07:00:00");
  const ok24 = runOf("2026-12-24", { results: [gr("rt-main-1224r", [0], "2026-12-24T19:20:00Z"), gr("rt-on-1224r", [0], "2026-12-24T21:00:00Z")] });
  const br23 = runOf("2026-12-23", { results: [gr("rt-main-1223", [1], "2026-12-23T14:35:59Z"), gr("rt-on-1223", [1], "2026-12-23T15:28:22Z")] });
  const none25 = runOf("2026-12-25", { mark: { key: "2026-12-25", at: "2026-12-25T13:05:00Z", status: "held", why: "測れる 3/40" } });
  const line = realmissMorningLine(fact([none25, ok24, br23]), morning)!;
  assert.match(line, /^- ⚠ 昨晩（12\/25）の本物の外れの表は積まれなかった（積む前の関所で止めた（測れる 3\/40））・直近3晩: 流れた 1・積まれなかった 1・壊れた 1（#1707）$/);
  const ok25 = runOf("2026-12-25", { results: [gr("rt-main-1225", [0], "2026-12-25T15:00:00Z"), gr("rt-on-1225", [0], "2026-12-25T18:00:00Z")] });
  assert.equal(realmissMorningLine(fact([ok25, ok24, br23]), morning), null, "流れた晩は出さない");
  const run25 = runOf("2026-12-25", { results: [gr("rt-main-1225", [0], "2026-12-25T15:00:00Z")], queue: ["2026-12-25T13-05-01-000Z-rt-on-1225.json.claimed"] });
  assert.match(realmissMorningLine(fact([run25, ok24]), morning)!, /まだ終わっていない（流れている（rt-on-1225））/);
  assert.equal(realmissMorningLine(fact([run25, ok24]), jst("2026-12-26T01:00:00")), null, "夜中の途中は出さない");
  assert.equal(realmissMorningLine(null, morning), null);
  const t1 = realmissTally(fact([runOf("2026-12-26"), ok25, ok24]), jst("2026-12-26T15:00:00"));
  assert.equal(t1.nights, 2, "まだ始まっていない晩（12/26 の晩の前）は数えない");
  assert.equal(realmissTally(fact([ok24, br23, runOf("2026-12-22")]), morning).nights, 2, "決めた晩より前は数えない");
});

t("流れの点検: 一番新しい晩が途中ならその前の晩で判定・積まれなかった／壊れたは赤・判定できる晩が無ければ ？", () => {
  const ok24 = runOf("2026-12-24", { results: [gr("rt-main-1224r", [0], "2026-12-24T19:20:00Z"), gr("rt-on-1224r", [0], "2026-12-24T21:00:00Z")] });
  const br24 = runOf("2026-12-24", { results: [gr("rt-main-1224", [0], "2026-12-24T18:11:09Z")] });
  const run25 = runOf("2026-12-25", { queue: ["2026-12-25T13-05-00-000Z-rt-main-1225.json.claimed"] });
  const night = jst("2026-12-25T23:30:00");
  const v1 = realmissFlowVerdict(fact([run25, ok24]), night);
  assert.equal(v1.state, "ok"); assert.match(v1.why, /^12\/24 の晩: 流れた/); assert.match(v1.why, /12\/25 は途中/);
  const v2 = realmissFlowVerdict(fact([run25, br24]), night);
  assert.equal(v2.state, "bad"); assert.match(v2.why, /12\/24 の晩: 壊れた（全部 on の組が流れていない/);
  assert.equal(realmissFlowVerdict(fact([runOf("2026-12-25")]), jst("2026-12-26T07:00:00")).state, "bad", "印も結果も無い朝＝積まれなかった");
  assert.equal(realmissFlowVerdict(null, night).state, "unknown");
  assert.equal(realmissFlowVerdict(undefined, night).state, "unknown");
  assert.equal(realmissFlowVerdict(fact([runOf("2026-12-22")]), night).state, "unknown", "決めた晩より前だけ＝？");
  assert.equal(judgedNight(fact([run25, ok24]), night)?.run.key, "2026-12-24");
});

t("置き場からの読み: 係の結果（rt-*-MMDD.json だけ）・印・列・取り下げ・比べ（main の名が合う晩だけ）／exam-queue が無ければ null", () => {
  const root = mkdtempSync(join(tmpdir(), "ra-facts-"));
  try {
    assert.equal(realmissNightFacts(root, jst("2026-12-26T07:00:00")), null);
    const q = join(root, "exam-queue"); mkdirSync(join(q, "results"), { recursive: true }); mkdirSync(join(q, "withdrawn"), { recursive: true });
    const w = (p: string, j: unknown) => writeFileSync(p, JSON.stringify(j));
    w(join(q, "results", "rt-main-1225.json"), { label: "rt-main-1225", codes: [0], verdict: "流し終えた（採点は依頼者）", at: "2026-12-25T15:00:00Z" });
    w(join(q, "results", "rt-main-1225.underlay.json"), { at: "x" });
    w(join(q, "results", "rt-main-1225-sit.json"), { label: "rt-main-1225-sit", codes: [1] });
    writeFileSync(join(q, "results", "rt-on-1225.json"), "{書きかけ");
    writeFileSync(join(q, "withdrawn", "2026-12-24T13-00-00-000Z-rt-main-1224.json.claimed"), "{}");
    writeRealmissMark(root, { key: "2026-12-25", at: "2026-12-25T13:05:00Z", status: "stacked", why: "測れる 40/44" });
    w(join(root, UNCOMPARABLE_FILE), { at: "2026-12-25T18:00:00Z", main: "rt-main-1225", on: "rt-on-1225", total: 44, compared: 40, morning: "- ⚠ 夜の比べ" });
    const f = realmissNightFacts(root, jst("2026-12-26T07:00:00"), 3)!;
    assert.deepEqual(f.runs.map((r) => r.key), ["2026-12-25", "2026-12-24", "2026-12-23"]);
    const r25 = f.runs[0];
    assert.equal(r25.main?.label, "rt-main-1225"); assert.equal(r25.on, null, "書きかけの結果は読まない"); assert.equal(r25.mark?.status, "stacked"); assert.equal(r25.compare?.compared, 40);
    assert.deepEqual(f.runs[1].held, ["rt-main-1224（skipped-withdrawn）"], "取り下げは列から外された扱い");
    assert.equal(readRealmissMark(root, "2026-12-24"), null);
    assert.equal(JSON.parse(readFileSync(join(root, "realmiss-auto", "2026-12-25.json"), "utf8")).status, "stacked");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

t("朝の報告の並び: 昨晩が積まれなかった行は返信の一致の下（比べの数の行より先）・前の晩の比べの数は昨晩の物として出さない・置き場が無ければ今まで通り", () => {
  const root = mkdtempSync(join(tmpdir(), "ra-mcl-"));
  try {
    const now = jst("2026-12-26T07:00:00");
    const at = new Date(now - 6 * 3_600_000).toISOString();
    const w = (f: string, j: unknown) => writeFileSync(join(root, f), JSON.stringify(j));
    w("reply-match.json", { at, morning: "- 返信の一致 M" });
    w(UNCOMPARABLE_FILE, { at: new Date(now - 20 * 3_600_000).toISOString(), main: "rt-main-1224r", on: "rt-on-1224r", total: 94, compared: 80, morning: "- ⚠ 夜の比べ 前の晩" });
    assert.deepEqual(morningCacheLines(root, now).top, ["- 返信の一致 M", "- ⚠ 夜の比べ 前の晩"], "置き場（exam-queue）が無い時は今まで通り");
    mkdirSync(join(root, "exam-queue", "results"), { recursive: true });
    const top = morningCacheLines(root, now).top;
    assert.equal(top[0], "- 返信の一致 M");
    assert.match(top[1], /^- ⚠ 昨晩（12\/25）の本物の外れの表は積まれなかった（係の印も結果も無い/);
    assert.ok(!top.some((x) => x.includes("夜の比べ 前の晩")), "前の晩（12/24）の比べの数を昨晩の物として出さない");
    w(UNCOMPARABLE_FILE, { at, main: "rt-main-1225", on: "rt-on-1225", total: 44, compared: 40, morning: "- ⚠ 夜の比べ 昨晩" });
    writeFileSync(join(root, "exam-queue", "results", "rt-main-1225.json"), JSON.stringify({ label: "rt-main-1225", codes: [0], verdict: "流し終えた", at }));
    writeFileSync(join(root, "exam-queue", "results", "rt-on-1225.json"), JSON.stringify({ label: "rt-on-1225", codes: [0], verdict: "流し終えた", at }));
    assert.deepEqual(morningCacheLines(root, now).top, ["- 返信の一致 M", "- ⚠ 夜の比べ 昨晩"], "流れた晩は比べの数の行だけ");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

t("係の中の順（文言でなく並び）: 1つの係だけ・晩の費用0の仕事より先・人の積み→手の止め→鍵→札→早送り→関所→積む", () => {
  const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8").replace(/\r\n/g, "\n");
  const call = src.indexOf("await realmissAutoHook();");
  assert.ok(call > 0 && src.indexOf("await realmissAutoHook();", call + 1) < 0, "呼ぶ所は1か所");
  const block = src.lastIndexOf("if (!REMOTE_ONLY) {", call);
  assert.ok(block > 0 && src.indexOf("\n      }\n", block) > call, "REMOTE_ONLY でない係（試験と晩の仕事を流す1つ）の中");
  assert.ok(src.indexOf('const nzFile = join(MARKS, "night-zero-cost-last.json");', call) > call, "晩の費用0の仕事より先（22時に列へ入れる）");
  const body = src.slice(src.indexOf("async function realmissAutoHook()"), src.indexOf("async function runJob("));
  const at = (x: string) => { const i = body.indexOf(x); assert.ok(i > 0, `無い: ${x}`); return i; };
  const order = ["RA.realmissAutoDue(", "RA.humanStackedLabels(", "RA.realmissSkipFile(", "serviceKeyPresentOrNotify(", "RA.claimRealmissAuto(", "syncExamWorktree(process.cwd()", "...gateArgs.map(q)", "RA.REALMISS_GATE_HOLD_CODE", "g.add.main"].map(at);
  assert.deepEqual([...order].sort((a, b) => a - b), order, "順が入れ替わっていない");
  assert.ok(/^\s*\} catch \(e\) \{ log\(`本物の外れの表（#1707）を飛ばした/m.test(body), "失敗しても試験の列は止めない（外側の catch）");
});

// 12/26 の晩（rt-main-1226）: このPCの tsx で捕まえない例外を投げた時の stderr の形（元の行の写し・^・Error: の行・at の行・Node.js の行）＋実の断りの文（exam-refusals.jsonl の rt-main-1226）
t("--add が断った理由: Error: の行を取る（元の行の写しと終わりの at／Node.js の行は取らない）", () => {
  const msg = "積まない（晩の上限）: この晩（12-26 12時から）に積んだ依頼の上限の合計 $8.05＋この依頼 $3.50 ＞ 晩の上限 $10.00（全員で）（cmd・上限で数えた行あり）。統括役に知らせる・急ぎなら --force";
  const stderr = [
    "C:\\Users\\x\\scripts\\exam-conductor.ts:665",
    "      if (!nb.go && !flag(\"force\")) throw new Error(`積まない（晩の上限）: ${nb.why}（cmd・${how}）。統括役に知らせる・急ぎなら --force`);",
    "                                          ^",
    "",
    `Error: ${msg}`,
    "    at addJob (C:\\Users\\x\\scripts\\exam-conductor.ts:665:43)",
    "    at Module._compile (node:internal/modules/cjs/loader:1829:14)",
    "    at loadCJSModuleWithModuleLoad (node:internal/modules/esm/translators:325:3)",
    "",
    "Node.js v25.8.1",
  ].join("\r\n");
  assert.equal(addRefusalLineOf(stderr), msg);
  assert.equal(stderr.trim().split(/\r?\n/).filter(Boolean).slice(-2).join("／"), "    at loadCJSModuleWithModuleLoad (node:internal/modules/esm/translators:325:3)／Node.js v25.8.1", "前の取り方（終わりの2行）では理由が消えていた");
  assert.equal(addRefusalLineOf("問題が多い\n見込み $2.0\n    at x (y:1:1)\n\nNode.js v25.8.1\n"), "問題が多い／見込み $2.0", "Error の行が無い時は at と Node.js を除いた終わりの2行");
  assert.equal(addRefusalLineOf(""), "");
  assert.ok(addRefusalLineOf(`Error: ${"あ".repeat(300)}`).length === 240, "240字まで");
});

// 12/26 の晩（#1707）: 昼に積んだ他の依頼が先に $8.05 を数え、22時の表の2組が晩の上限 $10 で断られた。取り分を先に引けば、昼の依頼は $3 を越えた所で断られる
t("晩の上限の取り分: 表が積まれる前は $7 を先に引く・表の依頼そのもの・1組だけ・印・窓・スイッチ", () => {
  const key = "2026-12-26", day = jst("2026-12-26T11:22:00");
  const base = { nightKey: key, env: {}, names: [] as string[], mark: null, nowMs: day };
  const mk = (status: RealmissAutoMark["status"], tries = 1) => ({ key, labels: { main: "rt-main-1226", on: "rt-on-1226" }, at: "2026-12-26T13:04:17.315Z", status, why: "", tries }) as RealmissAutoMark;
  assert.equal(realmissReserveUsd({ ...base, label: "fair-1226-b-claude" }).usd, 7, "昼に積む他の依頼");
  assert.equal(realmissReserveUsd({ ...base, label: "rt-main-1226" }).usd, 0, "表の依頼そのもの");
  assert.equal(realmissReserveUsd({ ...base, label: "rt-on-1226r" }).usd, 0, "後ろに1字まで");
  assert.equal(realmissReserveUsd({ ...base, label: "rt-main-1226-sit" }).usd, 7, "別の組は引く");
  assert.equal(realmissReserveUsd({ ...base, label: "x", names: ["2026-12-26T13-59-14-454Z-rt-main-1226.json"] }).usd, 3.5, "1組だけ積まれた");
  assert.equal(realmissReserveUsd({ ...base, label: "x", names: ["2026-12-26T13-59-14-454Z-rt-main-1226.json.claimed", "rt-on-1226.out.log"] }).usd, 0, "2組とも");
  assert.equal(realmissReserveUsd({ ...base, label: "x", names: ["2026-12-25T13-03-22-099Z-rt-main-1225.json"] }).usd, 7, "前の晩の表は数えない");
  assert.equal(realmissReserveUsd({ ...base, label: "x", mark: mk("held") }).usd, 0);
  assert.equal(realmissReserveUsd({ ...base, label: "x", mark: mk("human") }).usd, 0);
  assert.equal(realmissReserveUsd({ ...base, label: "x", mark: mk("failed", 1) }).usd, 7, "積めなかった回が残る間は取っておく");
  assert.equal(realmissReserveUsd({ ...base, label: "x", mark: mk("failed", REALMISS_AUTO_MAX_TRIES) }).usd, 0);
  assert.equal(realmissReserveUsd({ ...base, label: "x", mark: { ...mk("held"), key: "2026-12-25" } }).usd, 7, "別の晩の印は読まない");
  assert.equal(realmissReserveUsd({ ...base, label: "x", nowMs: jst("2026-12-27T01:59:00") }).usd, 7);
  assert.equal(realmissReserveUsd({ ...base, label: "x", nowMs: jst("2026-12-27T02:00:00") }).usd, 0, "窓（翌2時）の後は返す");
  assert.equal(realmissReserveUsd({ ...base, label: "x", env: { EXAM_REALMISS_AUTO_LAST_HOUR: "23" }, nowMs: jst("2026-12-26T23:00:00") }).usd, 0, "日をまたがない窓");
  assert.equal(realmissReserveUsd({ ...base, label: "x", env: { EXAM_REALMISS_RESERVE: "off" } }).usd, 0);
  assert.equal(realmissReserveUsd({ ...base, label: "x", env: { EXAM_REALMISS_AUTO: "off" } }).usd, 0);
  assert.equal(realmissReserveUsd({ ...base, label: "x", env: { EXAM_REALMISS_AUTO: "shadow" } }).usd, 7, "shadow の晩も表の関所は流れる");
  assert.equal(realmissReserveUsd({ ...base, label: "x", env: { EXAM_REALMISS_AUTO_CAP_USD: "5" } }).usd, 5);
  assert.equal(realmissReserveUsd({ ...base, label: "x", env: { EXAM_REALMISS_AUTO_CAP_USD: "x" } }).usd, 7, "読めない値は既定");
});

t("係の積む前の関所が取り分を通る（cmd と brain-exam の2か所・$0 の依頼は引かない・実際の比の関所も同じ上限）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8").replace(/\r\n/g, "\n");
  const add = src.slice(src.indexOf("async function addJob()"), src.indexOf("function bisectJob("));
  assert.equal((add.match(/await realmissReserveFor\(job\)/g) ?? []).length, 2, "2か所");
  assert.ok(add.includes("p.usd > 0 ? await realmissReserveFor(job) : NO_RESERVE") && add.includes("nightUsd > 0 ? await realmissReserveFor(job) : NO_RESERVE"), "$0 の依頼は引かない（OpenAI の目・--read-only）");
  assert.equal((add.match(/capAfterReserve\(rr\)/g) ?? []).length, 3, "cmd・brain-exam・実際の比");
  assert.equal((add.match(/nightCapUsd\(\)/g) ?? []).length, 0, "積む前の関所に取り分を通らない上限が残っていない");
  assert.ok(src.includes("RA.realmissReserveUsd({"), "純関数を通す");
});

// ── 2026-12-30 W2（#1918 (c)・統括役 12/30 13時台）: 晩の控えの3つの状態（比べた 0＝赤・一部落ち＝黄・7晩で3回以上は赤・流れた＝緑・読めない） ──
const NR = (id: string, main: boolean, on: boolean, kind = "miss", scene = "返信:条件提示", comparable = main && on): NightRowIn => ({ id, kind, scene, main, on, comparable });
const mmddOfKey = (key: string) => `${key.slice(5, 7)}${key.slice(8, 10)}`;
const recOf = (key: string, rows: NightRowIn[], o: { main?: string; on?: string; unreadable?: string; mainUsd?: number; onParts?: PartRunLite[] } = {}): RealmissNightRecord => realmissNightRecordOf({
  key, at: `${key}T15:00:00.000Z`, from: "run", labels: { main: o.main ?? `rt-main-${mmddOfKey(key)}`, on: o.on ?? `rt-on-${mmddOfKey(key)}` }, rows,
  parts: { main: [{ key: "m", label: `rt-main-${mmddOfKey(key)}-m`, ids: ["x"], exit: 1, spentUsd: o.mainUsd ?? 2, capUsd: 3, completed: true, done: 50 }], on: o.onParts ?? [] },
  unitBrainUsd: 0.037, unreadable: o.unreadable,
});
// 2組の結果（終わりの番号は 12/26〜12/28 の実物の形＝main 0・on 1）と、その晩の控え
const runRec = (key: string, rec: RealmissNightRecord | null, o: { codes?: [number[], number[]]; main?: string; on?: string | null; compare?: NightRun["compare"] } = {}): NightRun => {
  const mm = mmddOfKey(key), codes = o.codes ?? [[0], [1]];
  const results = [gr(o.main ?? `rt-main-${mm}`, codes[0], `${key}T14:00:00Z`), ...(o.on === null ? [] : [gr(o.on ?? `rt-on-${mm}`, codes[1], `${key}T16:00:00Z`)])];
  return nightRunsOf({ keys: [key], marks: new Map(), results, queueNames: [], compare: o.compare ?? null, nights: new Map(rec ? [[key, rec]] : []) })[0];
};
const flowedRows = [NR("q1", true, true), NR("q2", true, true)];
// 2027-01-02 統括役（#2296・KB a8d62af4）: 比べられた割合が 80% 未満の晩は黄・50% 未満は赤になったので、一部落ちの例は「比べた 12/15＝80%・片方だけ 3問」にした（前は 2/5＝40%＝今の決まりでは赤）
const partialRows = [...Array.from({ length: 12 }, (_, i) => NR(`q${i + 1}`, true, true)), NR("g1", false, true, "guard", "AIX:property_send"), NR("g2", false, false, "guard", "AIX:property_send"), NR("a1", true, false, "added", "足す:保留の締め")];

t("晩の控えの3つの状態: 2組の結果があり控えの組の名が合えば控えで見る（終わりの番号 1 でも流れた・比べた 0 は壊れた・一部落ちは黄・読めない）／名が違う・全部 on が無い晩は今まで通り", () => {
  const key = "2026-12-28", morning = jst("2026-12-29T07:00:00");
  const fl = nightRunState(runRec(key, recOf(key, flowedRows)), morning);
  assert.equal(fl.state, "ok", "歯止めだけの終わりの番号 1（on）でも両脚がそろえば流れた");
  assert.equal(fl.why, "main rt-main-1228・全部 on rt-on-1228・比べた 2/2（歯止めだけの終わりの番号 1 は流れたに数える）");
  assert.equal(nightRunState(runRec(key, recOf(key, flowedRows), { codes: [[1], [1]] }), morning).state, "ok", "12/23 の形（2組とも 1）も控えで見る");
  const z = nightRunState(runRec(key, recOf(key, [NR("q1", true, false), NR("q2", true, false)])), morning);
  assert.equal(z.state, "broken"); assert.match(z.why, /^main rt-main-1228・全部 on rt-on-1228・比べた 0\/2（全部 on の結果の行が無い/);
  const p = nightRunState(runRec(key, recOf(key, partialRows)), morning);
  assert.equal(p.state, "partial");
  assert.match(p.why, /一部落ち（両脚がそろわない 3\/15＝守り 2・足した 1・落ちた問題の場面 AIX:property_send 2・足す:保留の締め 1）・比べた 12\/15$/);
  const u = nightRunState(runRec(key, recOf(key, flowedRows, { unreadable: "比べの行が rt-on-1228.out.log に無い（比べは別の時に回した＝その晩の流れの数ではない）" })), morning);
  assert.equal(u.state, "unreadable"); assert.match(u.why, /比べの行が rt-on-1228\.out\.log に無い/);
  // 控えの組の名が今の2組と違う（後で別の組を流した）→ 今まで通り（終わりの番号 1 は壊れた）
  const other = nightRunState(runRec(key, recOf(key, flowedRows), { on: "rt-on-1228r" }), morning);
  assert.equal(other.state, "broken"); assert.match(other.why, /全部 on の組 rt-on-1228r が終わりの番号 1/);
  assert.equal(nightRunState(runRec(key, recOf(key, flowedRows, { main: "rt-main-1228r" })), morning).state, "broken", "main の名が違う");
  // 全部 on の結果が無い晩は控えがあっても今まで通り（朝を過ぎたら壊れた）
  assert.match(nightRunState(runRec(key, recOf(key, flowedRows), { on: null }), jst("2026-12-29T10:00:00")).why, /全部 on の組が流れていない/);
  assert.equal(nightRunState(runRec(key, null), morning).state, "broken", "控えの無い晩は今まで通り（終わりの番号 1）");
});

t("比べたは両脚がそろった問題だけ（12/28 の守りの形: 全部 on だけ流れた 1/5 は比べたに入れない・比べの数は控えから）", () => {
  const key = "2026-12-28";
  const rows = [...Array.from({ length: 51 }, (_, i) => NR(`m${i}`, true, true)), ...Array.from({ length: 23 }, (_, i) => NR(`a${i}`, true, true, "added", "足す:保留の締め")),
    NR("g0", false, true, "guard", "AIX:property_send", true), ...Array.from({ length: 4 }, (_, i) => NR(`g${i + 1}`, false, false, "guard", "AIX:property_send"))];
  const r = runRec(key, recOf(key, rows), { compare: { main: "rt-main-1228", on: "rt-on-1228", total: 79, compared: 79, at: null } });
  assert.deepEqual(r.compare, { main: "rt-main-1228", on: "rt-on-1228", total: 79, compared: 74, at: "2026-12-28T15:00:00.000Z" }, "控えの数が比べ（realmiss-uncomparable）より先・守りの 1/5 は入らない");
  const s = nightRunState(r, jst("2026-12-29T07:00:00"));
  assert.equal(s.state, "partial"); assert.match(s.why, /両脚がそろわない 5\/79＝守り 5・/); assert.match(s.why, /比べた 74\/79$/);
  const old = runRec(key, recOf(key, rows, { main: "rt-main-1228r" }), { compare: { main: "rt-main-1228", on: "rt-on-1228", total: 79, compared: 60, at: null } });
  assert.equal(old.compare?.compared, 60, "控えの組の名が違えば比べ（main の名が合う時）");
});

t("一部落ちの数: 7晩で3回以上は流れの点検で赤・2回までは黄（ok）・7晩より前と since より前は数えない・朝の1行は ⚠ と場面ごとの数", () => {
  const keys = ["2026-12-28", "2026-12-27", "2026-12-26", "2026-12-25", "2026-12-24", "2026-12-23", "2026-12-22", "2026-12-21"];
  const morning = jst("2026-12-29T07:00:00");
  const runsWith = (partial: string[]) => keys.map((k) => runRec(k, recOf(k, partial.includes(k) ? partialRows : flowedRows, { mainUsd: k === "2026-12-28" ? 2.1 : 1.5 })));
  const f3 = fact(runsWith(["2026-12-28", "2026-12-27", "2026-12-22"]), "2026-12-01");
  assert.equal(partialNightsOf(f3, morning, "2026-12-28"), 3, "12/22 は 12/28 から7晩の内");
  assert.equal(partialNightsOf(f3, morning, "2026-12-27"), 2, "判定する晩より後の晩は数えない（12/27 から7晩＝12/21 まで）");
  const v3 = realmissFlowVerdict(f3, morning);
  assert.equal(v3.state, "bad"); assert.match(v3.why, /^12\/28 の晩: 一部落ちが7晩で 3回（3回で赤・main rt-main-1228・全部 on rt-on-1228・一部落ち（/);
  const line3 = realmissMorningLine(f3, morning)!;
  assert.match(line3, /^- ⚠ 昨晩（12\/28）の本物の外れの表は一部落ち（main rt-main-1228・全部 on rt-on-1228・一部落ち（両脚がそろわない 3\/15＝守り 2・足した 1・落ちた問題の場面 AIX:property_send 2・足す:保留の締め 1）・比べた 12\/15）・7晩で一部落ち 3回（3回で赤）・直近8晩: 流れた 5・一部落ち 3・積まれなかった 0・壊れた 0・main の外れの1問の額: 12\/28 \$0\.042・12\/27 \$0\.030・/);
  assert.match(line3, /・main の外れの1問の額: 12\/28 \$0\.042・12\/27 \$0\.030・12\/26 \$0\.030（見込みの単価 \$0\.037）（#1918）$/, "朝の1行の額は新しい3晩まで（毎朝の1行を長くしない）");
  const f2 = fact(runsWith(["2026-12-28", "2026-12-27", "2026-12-21"]), "2026-12-01");
  assert.equal(partialNightsOf(f2, morning, "2026-12-28"), 2, "12/21 は7晩の外");
  const v2 = realmissFlowVerdict(f2, morning);
  assert.equal(v2.state, "ok"); assert.match(v2.why, /^12\/28 の晩: 黄・一部落ち（main rt-main-1228・/); assert.match(v2.why, /・7晩で 2回（3回で赤）・直近8晩: /);
  assert.match(realmissMorningLine(f2, morning)!, /^- 昨晩（12\/28）の本物の外れの表は一部落ち（/, "3回より少なければ ⚠ を付けない");
  assert.equal(partialNightsOf(fact(runsWith(["2026-12-28", "2026-12-27", "2026-12-22"])), morning, "2026-12-28"), 2, "since（12/23）より前は数えない");
  assert.equal(REALMISS_PARTIAL_RED, 3);
  // 流れた晩は朝の1行を出さない・流れの点検は ok に main の外れの1問の額を付ける
  const ok28 = fact(runsWith([]), "2026-12-01");
  assert.equal(realmissMorningLine(ok28, morning), null);
  assert.match(realmissFlowVerdict(ok28, morning).why, /^12\/28 の晩: 流れた（main rt-main-1228・全部 on rt-on-1228・比べた 2\/2（歯止めだけ.*・直近8晩: 流れた 8・積まれなかった 0・壊れた 0・main の外れの1問の額: 12\/28 \$0\.042・12\/27 \$0\.030・12\/26 \$0\.030・12\/25 \$0\.030・12\/24 \$0\.030・12\/23 \$0\.030・12\/22 \$0\.030（見込みの単価 \$0\.037）$/, "流れの点検は7晩");
});

t("外れの一回り（#2225）: 控えに回す外れがある晩は流れの点検の末に一回りの晩数・無い晩（前の版）は今まで通り", () => {
  const morning = jst("2026-12-29T07:00:00");
  const withRot = { ...recOf("2026-12-28", flowedRows), missRot: { total: 8, kept: 5, deferred: 3, estNights: 2, ranGapMax: 4, waitMax: 3 } };
  const v = realmissFlowVerdict(fact([runRec("2026-12-28", withRot)], "2026-12-01"), morning);
  assert.equal(v.state, "ok"); assert.ok(v.why.endsWith("（見込みの単価 $0.037）・外れの一回り 見込み 2晩（回す 8問を1晩 5問・次の晩へ 3）・前に入ってから最長 4晩・待ち最長 3晩"), v.why);
  const pr = realmissFlowVerdict(fact([runRec("2026-12-28", { ...recOf("2026-12-28", partialRows), missRot: withRot.missRot })], "2026-12-01"), morning);
  assert.match(pr.why, /^12\/28 の晩: 黄・一部落ち（.*・外れの一回り 見込み 2晩/);
  assert.ok(!realmissFlowVerdict(fact([runRec("2026-12-28", recOf("2026-12-28", flowedRows))], "2026-12-01"), morning).why.includes("外れの一回り"));
  assert.ok(!realmissFlowVerdict(fact([runRec("2026-12-28", { ...recOf("2026-12-28", flowedRows), missRot: { total: 0, kept: 0, deferred: 0, estNights: null, ranGapMax: null, waitMax: null } })], "2026-12-01"), morning).why.includes("外れの一回り"), "回す外れの無い晩は出さない");
});

t("読めない晩: 流れたに数えない（直近の数は別に出す）・流れの点検は ？・比べた 0 の晩は朝の1行に main の外れの1問の額", () => {
  const morning = jst("2026-12-29T07:00:00");
  const un = fact([runRec("2026-12-28", recOf("2026-12-28", flowedRows, { unreadable: "比べの行が rt-on-1228.out.log に無い" })), runRec("2026-12-27", recOf("2026-12-27", flowedRows))]);
  const tl = realmissTally(un, morning);
  assert.equal(tl.ok, 1); assert.equal(tl.unreadable, 1);
  assert.equal(realmissMorningLine(un, morning), "- 昨晩（12/28）の本物の外れの表は読めない（main rt-main-1228・全部 on rt-on-1228・比べの行が rt-on-1228.out.log に無い）・直近2晩: 流れた 1・積まれなかった 0・壊れた 0・読めない 1（#1918）");
  const v = realmissFlowVerdict(un, morning);
  assert.equal(v.state, "unknown"); assert.match(v.why, /^12\/28 の晩: 読めない（/);
  const zero = fact([runRec("2026-12-28", recOf("2026-12-28", [NR("q1", true, false)], { mainUsd: 1.1 }))]);
  assert.match(realmissMorningLine(zero, morning)!, /^- ⚠ 昨晩（12\/28）の本物の外れの表が壊れた（main rt-main-1228・全部 on rt-on-1228・比べた 0\/1（全部 on の結果の行が無い））・直近1晩: 流れた 0・積まれなかった 0・壊れた 1・main の外れの1問の額: 12\/28 \$0\.022（見込みの単価 \$0\.037）（#1707）$/);
  assert.equal(realmissFlowVerdict(zero, morning).state, "bad");
});

t("置き場からの読み: 晩の控え（realmiss-night/<晩>.json）を晩ごとに読む・組の名が合えば控えで状態と比べの数", () => {
  const root = mkdtempSync(join(tmpdir(), "ra-night-"));
  try {
    const q = join(root, "exam-queue"); mkdirSync(join(q, "results"), { recursive: true });
    const w = (p: string, j: unknown) => writeFileSync(p, JSON.stringify(j));
    w(join(q, "results", "rt-main-1228.json"), { label: "rt-main-1228", codes: [0], verdict: "流し終えた", at: "2026-12-28T15:00:00Z" });
    w(join(q, "results", "rt-on-1228.json"), { label: "rt-on-1228", codes: [1], verdict: "失敗あり（終わりの番号 1）", at: "2026-12-28T19:00:00Z" });
    writeRealmissNight(root, recOf("2026-12-28", partialRows));
    const f = realmissNightFacts(root, jst("2026-12-29T07:00:00"), 2)!;
    assert.equal(f.runs[0].night?.key, "2026-12-28"); assert.equal(f.runs[1].night, null, "控えの無い晩");
    assert.equal(f.runs[0].compare?.compared, 12, "一部落ちの例は 12/15（#2296 で例を直した）");
    assert.equal(nightRunState(f.runs[0], jst("2026-12-29T07:00:00")).state, "partial");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

// ─── 2026-12-31 作業員W2（台帳 #1918 ①②）: 表の2組は両方積むか両方積まない・係が直接書く夜の基準も晩の残りに収める ───
const UNIT = { unitUsd: BRAIN_USD_PER_REP, draftUnitUsd: DRAFT_USD_PER_REP };
/** 12/30 の関所が書いた --add の引数（実物の形・作業ツリーの道だけ短くした） */
const argv1230 = (group: "main" | "on", cap: string, env = "EXAM_CONCURRENCY=2"): string[] => ["scripts/exam-conductor.ts", "--add", "--runner=cmd", "--owner=係", "--notify=main", "--night", "--cwd=C:\\w\\exam-night", `--cap-usd=${cap}`, `--env=${env}`, `--label=rt-${group}-1230`,
  `--cmd=scripts/realmiss-table-run.ts --group=${group} --label=rt-${group}-1230${group === "on" ? " --main=rt-main-1230" : ""} --plan-cap-usd=7 --groups=2 --repeat-miss=1 --repeat-added=1 --repeat-guard=1`];
const AT1230 = "2026-12-30T13:05:29.578Z"; // 12/30 22:05 JST（係が表を積んだ時刻）
const other = (label: string, usd: number): NightJob => ({ label, createdAt: "2026-12-30T05:00:00.000Z", usd, state: "queued", kind: "cmd" });
/** --add の晩の上限の関所（cmd の枝）を main → on の順に1本ずつ通す（addJob と同じ: この依頼を cmdJobPlanUsd で数え、通れば次の数えに入る） */
const addBoth = (others: NightJob[], mainArgv: string[], onArgv: string[], cap: number, at = AT1230): boolean[] => {
  const jobs = [...others]; const res: boolean[] = [];
  for (const a of [mainArgv, onArgv]) {
    const lite = tableJobLiteOfArgv(a, at);
    const p = cmdJobPlanUsd(lite, UNIT);
    const g = nightBudgetGate(jobs, p.usd, Date.parse(at), cap);
    res.push(g.go);
    if (!g.go) break;
    jobs.push({ label: lite.label, createdAt: at, usd: p.usd, state: "queued", kind: "cmd" });
  }
  return res;
};

t("#1918 ① 2組の上限: 入ればそのまま・入らなければ同じ比で縮めて両方積む（12/29・12/30 の晩の数）・縮めて最小に届かなければ両方積まない", () => {
  const a = realmissPairCapsOf({ mainUsd: 2.98, onUsd: 4.02, leftUsd: 7.5 });
  assert.ok(a.go && a.scale === 1 && a.main === 2.98 && a.on === 4.02);
  assert.equal(a.why, "晩の残り $7.50 に2組の上限 $7.00（main $2.98・全部 on $4.02）が入る");
  // 12/30: main を積む前に数えた依頼 $4.04（$7.02−main $2.98）＝残り $5.96
  const b = realmissPairCapsOf({ mainUsd: 2.98, onUsd: 4.02, leftUsd: 10 - 4.04 });
  assert.ok(b.go);
  if (b.go) {
    assert.deepEqual([b.main, b.on, b.scale], [2.53, 3.41, 0.85]);
    assert.equal(b.why, "晩の残り $5.96＜2組の上限 $7.00（main $2.98・全部 on $4.02）＝同じ比 0.850 で縮めて両方積む（main $2.53・全部 on $3.41）");
    assert.deepEqual(addBoth([other("w", 4.04)], argv1230("main", "2.98"), argv1230("on", "4.02"), 10), [true, false], "今まで: main だけ通って全部 on が断られる（12/30 の印 added の on が code 1）");
    assert.deepEqual(addBoth([other("w", 4.04)], withCapArgv(argv1230("main", "2.98"), b.main), withCapArgv(argv1230("on", "4.02"), b.on), 10), [true, true], "縮めた2組は両方通る");
  }
  // 12/29: main $3.50 を積む前に数えた依頼 $6.20（$9.70−$3.50）＝残り $3.80
  const c = realmissPairCapsOf({ mainUsd: 3.5, onUsd: 3.5, leftUsd: 10 - 6.2 });
  assert.ok(c.go);
  if (c.go) { assert.deepEqual([c.main, c.on], [1.89, 1.89]); assert.deepEqual(addBoth([other("w", 6.2)], withCapArgv(argv1230("main", "3.5"), c.main), withCapArgv(argv1230("on", "3.5"), c.on), 10), [true, true]); }
  // 縮めると2組で $0.98＜最小 $1 → 両方積まない・$1.01 なら積む
  const d = realmissPairCapsOf({ mainUsd: 2.98, onUsd: 4.02, leftUsd: 1 });
  assert.equal(d.go, false); assert.equal(d.why, "晩の残り $1.00＜2組の上限 $7.00（main $2.98・全部 on $4.02）・同じ比で縮めると2組で $0.98＝最小 $1.00 に届かない＝両方積まない");
  const e = realmissPairCapsOf({ mainUsd: 2.98, onUsd: 4.02, leftUsd: 1.03 });
  assert.ok(e.go && e.main === 0.43 && e.on === 0.58 && REALMISS_PAIR_MIN_USD === 1);
});

t("#1918 ① 境目と悪い入力: 半セント未満しか余らない晩は縮める・残り 0 と負は両方積まない・上限なしはそのまま・上限の読めない組は両方積まない・最小の上書き", () => {
  const a = realmissPairCapsOf({ mainUsd: 2.98, onUsd: 4.02, leftUsd: 7.004 });
  assert.ok(a.go && a.scale < 1 && a.main === 2.97 && a.on === 4.01, "残り $7.004 は半セント未満の余り＝縮める（1セント残す）");
  const f7006 = realmissPairCapsOf({ mainUsd: 2.98, onUsd: 4.02, leftUsd: 7.006 });
  assert.ok(f7006.go && f7006.scale === 1, "半セント以上余ればそのまま");
  for (const left of [0, -1, -0.1]) assert.equal(realmissPairCapsOf({ mainUsd: 2.98, onUsd: 4.02, leftUsd: left }).go, false, `残り ${left}`);
  assert.match(realmissPairCapsOf({ mainUsd: 2.98, onUsd: 4.02, leftUsd: -1 }).why, /^晩の残り \$0\.00＜/, "負の残りは $0 と読む");
  const edge = realmissPairCapsOf({ mainUsd: 3.5, onUsd: 3.5, leftUsd: 1.01 });
  assert.ok(edge.go && edge.main === 0.5 && edge.on === 0.5, "縮めた2組がちょうど最小 $1 なら積む");
  const zero = realmissPairCapsOf({ mainUsd: 0.01, onUsd: 5, leftUsd: 2 });
  assert.equal(zero.go, false, "片方が $0 に縮む組は積まない（--add が上限なしで断る）");
  const n = realmissPairCapsOf({ mainUsd: 2.98, onUsd: 4.02, leftUsd: null });
  assert.ok(n.go && n.scale === 1 && n.main === 2.98 && n.why === "数える晩の上限なし・2組の上限 $7.00（main $2.98・全部 on $4.02）のまま");
  for (const [m, o] of [[null, 4], [0, 4], [Number.NaN, 4], [3, undefined], [3, -1]] as Array<[number | null | undefined, number | null | undefined]>) {
    const r = realmissPairCapsOf({ mainUsd: m, onUsd: o, leftUsd: 100 });
    assert.equal(r.go, false); assert.match(r.why, /^2組の上限が読めない（/);
  }
  const m = realmissPairCapsOf({ mainUsd: 2.98, onUsd: 4.02, leftUsd: 0.6, minUsd: 0.5 });
  assert.ok(m.go && m.main === 0.25 && m.on === 0.33, "最小を $0.5 に下げた時");
  assert.equal(realmissPairCapsOf({ mainUsd: 2.98, onUsd: 4.02, leftUsd: 0.6 }).go, false, "既定の最小 $1 なら積まない");
});

t("#1918 ① 決まり（作った2組・晩の残りの組み合わせ 400通り）: 積む時は --add の関所を main と on が両方通る・縮めた額は元を越えず同じ比から1セント未満・積まない時は縮めても最小に届かない", () => {
  let seed = 1918; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  let shrunk = 0, held = 0, asIs = 0;
  for (let i = 0; i < 400; i++) {
    const main = Math.round((0.3 + rnd() * 5) * 100) / 100, on = Math.round(main * (0.8 + rnd() * 0.8) * 100) / 100;
    const used = Math.round(rnd() * 11 * 100) / 100, cap = 10;
    const others = [other("w1", Math.round(used * 0.4 * 100) / 100), other("w2", Math.round((used - Math.round(used * 0.4 * 100) / 100) * 100) / 100)];
    const usedSum = others.reduce((s, j) => s + j.usd, 0);
    const f = realmissPairCapsOf({ mainUsd: main, onUsd: on, leftUsd: Math.max(0, cap - usedSum) });
    if (!f.go) { held++; const s = Math.max(0, cap - usedSum - 0.01) / (main + on); assert.ok(Math.floor(main * s * 100 + 1e-9) + Math.floor(on * s * 100 + 1e-9) < 100 || Math.floor(main * s * 100 + 1e-9) <= 0 || Math.floor(on * s * 100 + 1e-9) <= 0, `積まない時は縮めても $1 に届かない（${main}・${on}・残り ${cap - usedSum}）`); continue; }
    assert.deepEqual(addBoth(others, withCapArgv(argv1230("main", String(main)), f.main), withCapArgv(argv1230("on", String(on)), f.on), cap), [true, true], `2組とも通る（${main}・${on}・数えた ${usedSum}・→ ${f.main}・${f.on}）`);
    if (f.scale === 1) { asIs++; assert.ok(f.main === main && f.on === on); continue; }
    shrunk++;
    const s = Math.max(0, cap - usedSum - 0.01) / (main + on);
    assert.ok(f.main <= main && f.on <= on && main * s - f.main < 0.01 + 1e-9 && on * s - f.on < 0.01 + 1e-9 && f.main <= main * s + 1e-9 && f.on <= on * s + 1e-9, `同じ比（${main}・${on}・比 ${s} → ${f.main}・${f.on}）`);
  }
  assert.ok(shrunk > 50 && held > 20 && asIs > 50, `3つの分かれ道を全部通った（縮めた ${shrunk}・積まない ${held}・そのまま ${asIs}）`);
});

t("#1918 ② 係が自分で積む依頼（夜の基準）: 入ればそのまま・入らなければ上限を残りに縮める（数える額も縮み --add の関所を通る）・小さすぎれば積まない・$0 と上限なしはそのまま", () => {
  const ids = Array.from({ length: 39 }, (_, i) => `q${i + 1}`).join(",");
  const nbJob = { label: "night-base-2026-12-30", createdAt: "2026-12-30T12:01:00.000Z", runner: "cmd", capUsd: 12, cmds: [`scripts/brain-exam.ts --label=night-base-2026-12-30 --conv=auto --baseline=main --baseline-only --stage=brain --repeat=4 --only=${ids}`] };
  const count = cmdJobPlanUsd(nbJob, UNIT).usd;
  assert.equal(count, 1.638, "39問×4回×$0.03×夜の基準の倍 0.35（12/30 の晩の $1.64）");
  const a = autoJobFitOf({ countUsd: count, capUsd: 12, leftUsd: 3 });
  assert.ok(a.go && !a.shrunk && a.capUsd === 12); assert.equal(a.why, "晩の残り $3.00 にこの依頼 $1.64 が入る");
  const b = autoJobFitOf({ countUsd: count, capUsd: 12, leftUsd: 1 });
  assert.ok(b.go && b.shrunk && b.capUsd === 0.99); assert.equal(b.why, "晩の残り $1.00＜この依頼 $1.64＝上限を $0.99 に縮めて積む");
  if (b.go) {
    const recount = cmdJobPlanUsd({ ...nbJob, capUsd: b.capUsd }, UNIT).usd;
    assert.equal(recount, 0.99, "数える額も縮めた上限（見込みと上限の小さい方）");
    // 表の取り分 $7 を引いた上限 $3・数えた依頼 $2 → 残り $1
    assert.equal(nightBudgetGate([other("w", 2)], recount, Date.parse("2026-12-30T12:01:00.000Z"), 3).go, true);
    assert.equal(nightBudgetGate([other("w", 2)], count, Date.parse("2026-12-30T12:01:00.000Z"), 3).go, false, "縮める前は --add の関所なら断られる額");
  }
  const c = autoJobFitOf({ countUsd: count, capUsd: 12, leftUsd: 0.15 });
  assert.equal(c.go, false); assert.equal(c.why, "晩の残り $0.15＜この依頼 $1.64・縮めると $0.14＝最小 $0.20 に届かない＝積まない");
  const d = autoJobFitOf({ countUsd: count, capUsd: 12, leftUsd: 3 - 3.1 }); // 12/30: 表の取り分を引いた $3.00 に作業員の6本 $3.10
  assert.equal(d.go, false); assert.match(d.why, /^晩の残り \$0\.00＜この依頼 \$1\.64・縮めると \$0\.00＝最小 \$0\.20 に届かない＝積まない$/);
  assert.ok(REALMISS_AUTO_JOB_MIN_USD === 0.2 && autoJobFitOf({ countUsd: count, capUsd: 12, leftUsd: 0.21 }).go, "残り $0.21 → $0.20 に縮めて積む");
  assert.deepEqual(autoJobFitOf({ countUsd: 0, capUsd: 12, leftUsd: 0 }), { go: true, capUsd: 12, shrunk: false, why: "この依頼は $0" });
  assert.deepEqual(autoJobFitOf({ countUsd: count, capUsd: 12, leftUsd: null }), { go: true, capUsd: 12, shrunk: false, why: "数える晩の上限なし" });
  const e = autoJobFitOf({ countUsd: 2, capUsd: null, leftUsd: 1.5 });
  assert.ok(e.go && e.shrunk && e.capUsd === 1.49, "上限の無い依頼は残りの額を上限にする");
  const low = autoJobFitOf({ countUsd: 5, capUsd: 0.5, leftUsd: 1 });
  assert.ok(low.go && low.capUsd === 0.5, "縮めた上限は元の上限を越えない");
  const half = autoJobFitOf({ countUsd: count, capUsd: 12, leftUsd: count + 0.004 });
  assert.ok(half.go && half.shrunk, "半セント未満の余りは縮める");
});

t("#1918 ① 引数の読み: 関所が書いた --add の引数を --add の関所と同じ数えの形に（cmd は上限で数える・OpenAI の組は OpenAI の晩）・--cap-usd だけ書き換える", () => {
  const lite = tableJobLiteOfArgv(argv1230("main", "2.98"), AT1230);
  assert.deepEqual({ ...lite, cmds: lite.cmds?.length }, { label: "rt-main-1230", createdAt: AT1230, runner: "cmd", cmds: 1, capUsd: 2.98, env: { EXAM_CONCURRENCY: "2" }, readOnly: false, nightOnly: true, notBefore: null });
  assert.deepEqual(cmdJobPlanUsd(lite, UNIT), { usd: 2.98, how: "cap" }, "表の cmd の行は見込みを出せない＝依頼の上限で数える");
  assert.equal(isOpenaiNightJob(lite), false);
  const oa = tableJobLiteOfArgv(argv1230("on", "4.02", "EXAM_BRAIN_PROVIDER=openai,EXAM_CONCURRENCY=2"), AT1230);
  assert.ok(isOpenaiNightJob(oa) && cmdJobPlanUsd(oa, UNIT).usd === 0, "OpenAI の組は晩の上限に $0・OpenAI の晩で数える");
  assert.equal(tableJobLiteOfArgv([...argv1230("main", "x"), "--not-before=2026-12-31T13:00:00.000Z", "--read-only"], AT1230).capUsd, null, "読めない上限は null");
  assert.equal(tableJobLiteOfArgv([...argv1230("main", "1"), "--not-before=2026-12-31T13:00:00.000Z"], AT1230).notBefore, "2026-12-31T13:00:00.000Z");
  assert.equal(tableJobLiteOfArgv([...argv1230("main", "1"), "--not-before=あした"], AT1230).notBefore, null);
  assert.equal(tableJobLiteOfArgv([...argv1230("main", "1"), "--read-only"], AT1230).readOnly, true);
  assert.equal(tableJobLiteOfArgv(argv1230("main", "0"), AT1230).capUsd, null, "上限 0 は上限なし（addJob と同じ）");
  assert.equal(tableJobLiteOfArgv(["--add", "--label=x"], AT1230).capUsd, null, "--cap-usd の無い引数は上限なし");
  assert.deepEqual(tableJobLiteOfArgv(["--add", "--label=x", "--env=A=b=c,EXAM_CONCURRENCY=2"], AT1230).env, { A: "b=c", EXAM_CONCURRENCY: "2" }, "--env は最初の = で分ける（addJob と同じ）");
  const src = argv1230("main", "2.98"); const before = JSON.stringify(src);
  const w = withCapArgv(src, 2.5);
  assert.equal(JSON.stringify(src), before, "元の引数は変えない");
  assert.equal(w.length, src.length); assert.ok(w.includes("--cap-usd=2.50") && !w.includes("--cap-usd=2.98"));
  assert.ok(w.some((x) => x.includes("--plan-cap-usd=7")), "組み方の上限（--cmd の中）は変えない");
  const inner = withCapArgv(["--add", "--cap-usd=3", "--cmd=scripts/x.ts --cap-usd=5"], 1.234);
  assert.deepEqual(inner, ["--add", "--cap-usd=1.23", "--cmd=scripts/x.ts --cap-usd=5"], "--cmd の中の --cap-usd は触らない");
  assert.deepEqual(withCapArgv(["--add", "--label=x"], 1), ["--add", "--label=x", "--cap-usd=1.00"], "無ければ足す");
});

t("#1918 ① 列から戻す: まだ流れていない main のファイルを名で選ぶ・戻した main（.pair-undo）は人が積んだ印にも表の取り分にも取り下げにも数えない", () => {
  const f1 = "2026-12-31T13-05-40-123Z-rt-main-1231.json", f2 = "2026-12-31T13-35-02-001Z-rt-main-1231.json";
  assert.equal(queuedFileOfLabel([f1, "x.json", `${f2}.claimed`], "rt-main-1231"), f1, ".claimed は流れ始めた＝選ばない");
  assert.equal(queuedFileOfLabel([f2, f1], "rt-main-1231"), f2, "新しい方");
  assert.equal(queuedFileOfLabel(["2026-12-31T13-05-40-123Z-rt-main-1231r.json", "2026-12-31T13-05-40-123Z-foo-rt-main-1231.json", `${f1}${PAIR_UNDO_SUFFIX}`, "rt-main-1231.json"], "rt-main-1231"), null, "別の名・戻した物・時刻の無い名は選ばない");
  assert.equal(queuedFileOfLabel([f1, "2026-12-31T13-05-40-123Z-.json"], ""), null, "名の無い依頼は選ばない");
  assert.equal(queuedFileOfLabel(["2026-12-31T13-05-40-123Z-rtXmain.json"], "rt.main"), null, "名の . は字のまま（正規表現にしない）");
  assert.equal(queuedFileOfLabel(["2026-12-31T13-05-40-123Z-rt.main.json"], "rt.main"), "2026-12-31T13-05-40-123Z-rt.main.json");
  assert.deepEqual(humanStackedLabels([`${f1}${PAIR_UNDO_SUFFIX}`], "1231"), [], "係が戻した main は人が積んだ物でない");
  assert.deepEqual(humanStackedLabels([`${f1}${PAIR_UNDO_SUFFIX}`, "2026-12-31T13-06-00-000Z-rt-on-1231.json"], "1231"), ["rt-on-1231"]);
  const mark: RealmissAutoMark = { key: "2026-12-31", at: "2026-12-31T13:10:00.000Z", status: "failed", tries: 1 };
  assert.deepEqual(realmissReserveUsd({ label: "w-1231", nightKey: "2026-12-31", nowMs: jst("2026-12-31T22:12:00"), env: {}, names: [`${f1}${PAIR_UNDO_SUFFIX}`], mark }), { usd: 7, why: "その晩の表がまだ積まれていない" }, "戻した後は表の取り分を丸ごと取っておく");
  const root = mkdtempSync(join(tmpdir(), "ra-undo-"));
  try {
    const q = join(root, "exam-queue"); mkdirSync(join(q, "withdrawn"), { recursive: true }); mkdirSync(join(q, "results"), { recursive: true });
    writeFileSync(join(q, "withdrawn", `${f1}${PAIR_UNDO_SUFFIX}`), "{}");
    writeRealmissMark(root, { ...mark, why: "全部 on を積めなかった（…）＝main も列から戻した（両方積むか両方積まない・#1918 ①）", undone: `${f1}${PAIR_UNDO_SUFFIX}` });
    const f = realmissNightFacts(root, jst("2026-12-31T22:20:00"), 1)!;
    assert.deepEqual(f.runs[0].held, [], "戻した main は取り下げに数えない");
    const s = nightRunState(f.runs[0], jst("2026-12-31T22:20:00"));
    assert.equal(s.state, "waiting"); assert.match(s.why, /^積めなかった・もう一度試す（全部 on を積めなかった/);
    writeFileSync(join(q, "withdrawn", "2026-12-31T13-05-40-123Z-rt-on-1231.json"), "{}");
    assert.equal(nightRunState(realmissNightFacts(root, jst("2026-12-31T22:20:00"), 1)!.runs[0], jst("2026-12-31T22:20:00")).state, "not_stacked", "人が取り下げた組は今まで通り「列から外された」");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

t("#1918 ① 晩の残り: 数える上限ごとの残り（負は 0）の小さい方・数える上限が無ければ null・読めない上限は数えない", () => {
  assert.deepEqual(pairLeftOf([null, null]), { usd: null, why: "" }, "数える上限が無い＝今まで通り");
  assert.deepEqual(pairLeftOf([]), { usd: null, why: "" });
  assert.deepEqual(pairLeftOf([{ name: "晩の上限", capUsd: 10, usedUsd: 4.04 }, null]), { usd: 5.96, why: "晩の上限 $10.00−この晩に数えた依頼 $4.04" }, "12/30 の晩（main の前に $4.04）");
  const two = pairLeftOf([{ name: "晩の上限", capUsd: 10, usedUsd: 2 }, { name: "試験の OpenAI の晩", capUsd: 5, usedUsd: 1.5 }]);
  assert.deepEqual(two, { usd: 3.5, why: "試験の OpenAI の晩 $5.00−この晩に数えた依頼 $1.50" }, "小さい方（後ろでも）");
  assert.equal(pairLeftOf([{ name: "a", capUsd: 3, usedUsd: 1 }, { name: "b", capUsd: 9, usedUsd: 1 }]).usd, 2, "小さい方（前でも）");
  assert.equal(pairLeftOf([{ name: "a", capUsd: 3, usedUsd: 1 }, { name: "b", capUsd: 3, usedUsd: 1 }]).why.startsWith("a "), true, "同じ額は前の方");
  assert.deepEqual(pairLeftOf([{ name: "晩の上限", capUsd: 10, usedUsd: 12.5 }]), { usd: 0, why: "晩の上限 $10.00−この晩に数えた依頼 $12.50" }, "越えた晩は 0（負にしない）");
  assert.equal(pairLeftOf([{ name: "x", capUsd: Number.NaN, usedUsd: 0 }, { name: "y", capUsd: 4, usedUsd: 1 }]).usd, 3, "読めない上限は数えない");
  assert.equal(pairLeftOf([{ name: "y", capUsd: 4, usedUsd: Number.NaN }]).usd, 4, "読めない数えは 0");
  const f = realmissPairCapsOf({ mainUsd: 2.98, onUsd: 4.02, leftUsd: pairLeftOf([{ name: "晩の上限", capUsd: 10, usedUsd: 4.04 }, null]).usd });
  assert.ok(f.go && f.main === 2.53 && f.on === 3.41, "12/30 の晩は同じ比で縮めて両方積む");
});

t("#1918 配線: 係の表の手は main を積む前に晩の残りで2組の上限を決めて縮めた引数で積み、全部 on が断られたら main を戻す・夜の基準は札の前に同じ数え", () => {
  const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
  const hook = src.slice(src.indexOf("async function realmissAutoHook"), src.indexOf("async function fitLoopAutoHook"));
  const at = (s: string) => { const i = hook.indexOf(s); assert.ok(i >= 0, `表の手に無い: ${s}`); return i; };
  assert.ok(at("const left = RA.pairLeftOf(tablePairLeftParts([liteMain, liteOn]));") < at("RA.realmissPairCapsOf({ mainUsd: liteMain.capUsd, onUsd: liteOn.capUsd, leftUsd: left.usd })"));
  assert.ok(at("RA.realmissPairCapsOf(") < at("if (!fit.go) {") && at("if (!fit.go) {") < at('RA.realmissAutoMode(process.env) === "shadow"'), "2組の上限を決めてから shadow と積む手");
  assert.ok(at('RA.realmissAutoMode(process.env) === "shadow"') < at("for (const [label, argv] of [[lab.main, argvMain], [lab.on, argvOn]] as const)"));
  at("RA.withCapArgv(g.add.main, fit.main)"); at("RA.withCapArgv(g.add.on, fit.on)");
  assert.ok(!hook.includes("[[lab.main, g.add.main], [lab.on, g.add.on]]"), "関所の引数のまま積まない");
  assert.ok(at("RA.queuedFileOfLabel(readdirSync(ROOT), lab.main)") < at("renameSync(join(ROOT, f), join(ROOT, \"withdrawn\", `${f}${RA.PAIR_UNDO_SUFFIX}`))"));
  at('put({ status: "failed", why, gate: g.counts ?? null, head: g.head ?? null, tries: tryNo, added, caps, undone });');
  const left = src.slice(src.indexOf("function tablePairLeftParts"), src.indexOf("async function nightBaseFitOf"));
  assert.ok(left.length > 0 && src.indexOf("function tablePairLeftParts") >= 0, "残りの数えの手がある");
  for (const s of ["cap != null && nightCapCmdOn() && jobs.some((j) => cmdJobPlanUsd(j, { unitUsd: BRAIN_USD_PER_REP, draftUnitUsd: DRAFT_USD_PER_REP }).usd > 0)", "{ name: \"晩の上限\", capUsd: cap, usedUsd: nightBudgetGate(nightJobsForBudget(), 0, t, cap).usedUsd }", "oaCap != null && jobs.some((j) => isOpenaiNightJob(j))", "{ name: \"試験の OpenAI の晩\", capUsd: oaCap, usedUsd: nightBudgetGate(openaiJobsForBudget(), 0, t, oaCap).usedUsd }", "return [night, oa];"]) assert.ok(left.includes(s), `残りの数えに無い: ${s}`);
  const fitFn = src.slice(src.indexOf("async function nightBaseFitOf"), src.indexOf("/** 晩の上限を数える依頼"));
  for (const s of ["cmdJobPlanUsd(lite, { unitUsd: BRAIN_USD_PER_REP, draftUnitUsd: DRAFT_USD_PER_REP })", "await realmissReserveFor(", "capAfterReserve(rr)", "RA.autoJobFitOf({ countUsd: p.usd, capUsd: lite.capUsd, leftUsd: capR == null ? null : capR - used })"]) assert.ok(fitFn.includes(s), `夜の基準の数えに無い: ${s}`);
  const nb = src.slice(src.indexOf("const nbAlready ="), src.indexOf("夜の基準の依頼を積んだ:"));
  assert.ok(nb.indexOf("nbFit = await nightBaseFitOf(nb.job);") > 0 && nb.indexOf("nbFit = await nightBaseFitOf(nb.job);") < nb.indexOf("C.claimNightBase("), "札を取る前に数える（積まない時に札を残さない）");
  assert.ok(nb.includes("} else if (nb.due && nb.job && !nbFitWait && await (async () => {"));
  assert.ok(nb.includes("let nbJobOut: Record<string, unknown> = nbFit?.job ?? nb.job;") && nb.includes("C.nightBasePriority(nbJobOut, true)"), "縮めた依頼を書く");
});

// 2027-01-02 作業員W2（#2253・#1649・統括役 01/02 7時台「イ＋カ」）: 表の2組は priority 0 で、晩の他の依頼より先に main→on の順で続けて流れる（対の守りの前提）
t("表の2組の priority: 0・2組とも積む引数に入る・係の並びで main→on が続けて先頭", () => {
  assert.equal(REALMISS_TABLE_PRIORITY, 0);
  assert.equal(tablePriorityArg(), "--priority=0");
  const src = readFileSync(join(__dirname, "..", "..", "realmiss-table-run.ts"), "utf8").replace(/\r\n/g, "\n");
  const body = src.slice(src.indexOf("function tableAddArgv("), src.indexOf("/** 表示用（--add-lines"));
  assert.ok(/const base = \(cap: string\) => \[[^\n]*tablePriorityArg\(\)/.test(body), "2組が使う base に priority の引数");
  assert.equal((body.match(/\.\.\.base\(/g) ?? []).length, 2, "main と on の2組とも base から作る");
  // 01/01 の晩の並び（名前は作り物・形は実物: 朝から待った既定 5・後から積んだ priority 1・夜の基準 9）を 01:30 に並べる
  const now = jst("2027-01-03T01:30:00");
  const at = (s: string) => new Date(jst(s)).toISOString();
  const cmd = (label: string, createdAt: string, priority?: number) => ({ label, runner: "cmd", cmds: ["x"], createdAt: at(createdAt), ...(priority === undefined ? {} : { priority }) });
  const jobs = [
    cmd("day-probe-on", "2027-01-02T11:10:00"),
    cmd("hand-a", "2027-01-02T23:29:00", 1), cmd("hand-b", "2027-01-02T23:30:00", 1),
    cmd("night-base-0102", "2027-01-02T22:01:00", 9),
    cmd("rt-main-0102", "2027-01-02T22:06:50", REALMISS_TABLE_PRIORITY), cmd("rt-on-0102", "2027-01-02T22:07:08", REALMISS_TABLE_PRIORITY),
  ];
  const order = [...jobs].sort((a, b) => compareJobs(a, b, now)).map((j) => j.label);
  assert.deepEqual(order.slice(0, 2), ["rt-main-0102", "rt-on-0102"], order.join(","));
  assert.equal(order[order.length - 1], "night-base-0102", "夜の基準はいちばん後のまま");
  const beforeFix = [jobs[1], jobs[2], { ...jobs[4], priority: undefined }, { ...jobs[5], priority: undefined }].sort((a, b) => compareJobs(a, b, now)).map((j) => j.label);
  assert.deepEqual(beforeFix.slice(0, 2), ["hand-a", "hand-b"], "前の形（既定 5）は後から priority 1 で積んだ依頼に負けた");
  // 対の守り: rt-on の相手は rt-main・main が流れた版と今の版が同じなら早送りしない（2組を同じ版で比べる）
  assert.ok(pairPartnerLabels("rt-on-0102").includes("rt-main-0102"));
  const head = "a".repeat(40);
  const pin = decidePairPin({ partners: [{ label: "rt-main-0102", at: at("2027-01-03T03:20:00"), runHead: head }], head, nowMs: jst("2027-01-03T03:25:00"), enabled: true });
  assert.equal(pin.pin, true, pin.line);
  assert.equal(decidePairPin({ partners: [{ label: "rt-main-0102", at: at("2027-01-03T03:20:00"), runHead: head }], head, nowMs: jst("2027-01-03T03:25:00"), enabled: false }).pin, false, "EXAM_PAIR_PIN=off は守らない");
});

console.log(`realmiss-auto ok ${ok}`);
