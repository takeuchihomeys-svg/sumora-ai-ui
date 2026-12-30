// 2026-12-25 作業員W2（台帳 #1707）: 毎晩の本物の外れの表を係が自分で積む・積まれなかった晩と壊れた晩を数える（realmiss-auto）
// 実行: npx tsx scripts/lib/__tests__/realmiss-auto.test.ts（env 不要・一時の置き場だけ・全 OK で exit 0）
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  addRefusalLineOf, claimRealmissAuto, realmissReserveUsd, humanStackedLabels, inRealmissWindow, judgedNight, nightLabelsOf, nightRunState, nightRunsOf, partialNightsOf, readRealmissMark, realmissAutoDue, realmissAutoMode,
  realmissAutoWindow, realmissFlowVerdict, realmissMorningLine, realmissNightFacts, realmissTally, writeRealmissMark, REALMISS_AUTO_MAX_TRIES, REALMISS_SINCE_NIGHT,
  type GroupRun, type NightRun, type RealmissAutoMark, type RealmissNightsFact,
} from "../realmiss-auto";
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
const partialRows = [NR("q1", true, true), NR("q2", true, true), NR("g1", false, true, "guard", "AIX:property_send"), NR("g2", false, false, "guard", "AIX:property_send"), NR("a1", true, false, "added", "足す:保留の締め")];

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
  assert.match(p.why, /一部落ち（両脚がそろわない 3\/5＝守り 2・足した 1・落ちた問題の場面 AIX:property_send 2・足す:保留の締め 1）・比べた 2\/5$/);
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
  assert.match(line3, /^- ⚠ 昨晩（12\/28）の本物の外れの表は一部落ち（main rt-main-1228・全部 on rt-on-1228・一部落ち（両脚がそろわない 3\/5＝守り 2・足した 1・落ちた問題の場面 AIX:property_send 2・足す:保留の締め 1）・比べた 2\/5）・7晩で一部落ち 3回（3回で赤）・直近8晩: 流れた 5・一部落ち 3・積まれなかった 0・壊れた 0・main の外れの1問の額: 12\/28 \$0\.042・12\/27 \$0\.030・/);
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
    assert.equal(f.runs[0].compare?.compared, 2);
    assert.equal(nightRunState(f.runs[0], jst("2026-12-29T07:00:00")).state, "partial");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

console.log(`realmiss-auto ok ${ok}`);
