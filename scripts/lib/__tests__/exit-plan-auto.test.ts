// 実行: npx tsx scripts/lib/__tests__/exit-plan-auto.test.ts（2027-01-02 統括役・台帳 #2253・出口の計画を係が夜に自分で流す）
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  claimExitAuto, EXIT_AUTO_MAX_RUNS, EXIT_AUTO_NEXT_MIN, EXIT_AUTO_PENDING_MAX, EXIT_AUTO_RETRY_MIN, EXIT_DAY_FROM, EXIT_DAY_TO, exitAutoArgv, exitAutoDue, exitAutoMode, exitAutoResultOf,
  exitAutoWindow, exitLiveMmdd, exitMainHoldOf, exitPendingOnes, exitStaleOnes, inExitAutoWindow, mmddOfKey, onesInQueue, readExitAutoMark, writeExitAutoMark, type ExitAutoMark,
} from "../exit-plan-auto";
import { EXIT_LIMITS, exitMainLabelOf } from "../exit-plan";
import { oneLabelOf } from "../one-only";
import { examDayHoldWhy } from "../exam-conductor-core";

let ok = 0;
const t = (name: string, f: () => void) => { try { f(); ok++; } catch (e) { console.error(`✗ ${name}\n  ${e instanceof Error ? e.message : e}`); process.exitCode = 1; } };
const at = (s: string) => Date.parse(`${s}+09:00`);
const F = { mainLabel: "rt-main-0102" as string | null, mainHold: null as string | null, pending: 0, skip: false };
const KEY = "2027-01-02", run = (time: string, queued: number) => ({ at: new Date(at(time)).toISOString(), rc: 0, queued, refused: 0, why: "" });
const mark = (...runs: ExitAutoMark["runs"]): ExitAutoMark => ({ key: KEY, runs });

t("スイッチ: 既定 on・off・shadow（控えだけ＝--queue を付けない）・知らない値は on", () => {
  assert.equal(exitAutoMode({}), "on"); assert.equal(exitAutoMode({ EXAM_EXIT_PLAN: "off" }), "off"); assert.equal(exitAutoMode({ EXAM_EXIT_PLAN: " Shadow " }), "shadow"); assert.equal(exitAutoMode({ EXAM_EXIT_PLAN: "x" }), "on");
  assert.deepEqual(exitAutoArgv("on"), ["scripts/exit-plan.ts", "--queue"]); assert.deepEqual(exitAutoArgv("shadow"), ["scripts/exit-plan.ts"]);
  assert.ok(![...exitAutoArgv("on"), ...exitAutoArgv("shadow")].some((x) => x.includes("force") || x === "--any-head"), "--force も、版の違いを越える口も付けない");
});

t("窓: 22時〜翌7時（8時からは DeepSeek の試験が流れない＝係の決まりと同じ時刻）・env で変わる・読めない値は既定", () => {
  const w = exitAutoWindow({});
  for (const [h, v] of [["21:59", false], ["22:00", true], ["23:59", true], ["03:00", true], ["06:59", true], ["07:00", false], ["12:00", false]] as const) assert.equal(inExitAutoWindow(at(`2027-01-02T${h}:00`), w), v, h);
  assert.deepEqual(exitAutoWindow({ EXAM_EXIT_PLAN_HOUR: "23", EXAM_EXIT_PLAN_LAST_HOUR: "5" }), { start: 23, end: 5 }); assert.deepEqual(exitAutoWindow({ EXAM_EXIT_PLAN_HOUR: "abc", EXAM_EXIT_PLAN_LAST_HOUR: "99" }), { start: 22, end: 7 });
  // 係が DeepSeek の試験を流さない時間（examDayHoldWhy）と、片付け・朝の「そろった」が使う 8〜22時が同じ
  const job = { label: "one-x-0102", runner: "cmd", cmds: ["scripts/realmiss-table-run.ts --group=on"], env: { LLM_TEST_MODE: "deepseek-all" } } as never;
  for (let h = 0; h < 24; h++) assert.equal(!!examDayHoldWhy(job, new Date(at(`2027-01-04T${String(h).padStart(2, "0")}:10:00`)), {}), h >= EXIT_DAY_FROM && h < EXIT_DAY_TO, `${h}時`);
});

t("積む時か: main の組が終わるまで待つ（印も訳も残さない）→ 終わったら1回目 → 列に残るうちは次を選ばない → 減ったら次", () => {
  const n = at("2027-01-03T02:00:00");
  const wait = exitAutoDue(null, { ...F, mainLabel: null }, n, {});
  assert.equal(wait.due, false); assert.equal(wait.hold, undefined, "まだ＝待つ（積まないと決めない）"); assert.equal(wait.key, KEY);
  const first = exitAutoDue(null, F, n, {}); assert.ok(first.due && first.runNo === 1);
  const m = mark(run("2027-01-03T02:00:00", 4));
  assert.equal(exitAutoDue(m, { ...F, pending: EXIT_AUTO_PENDING_MAX + 1 }, at("2027-01-03T03:30:00"), {}).due, false, "列に2本以上＝流れてから");
  const next = exitAutoDue(m, { ...F, pending: EXIT_AUTO_PENDING_MAX }, at("2027-01-03T03:30:00"), {}); assert.ok(next.due && next.runNo === 2);
  assert.equal(exitAutoDue(m, F, at("2027-01-03T02:00:00") + (EXIT_AUTO_NEXT_MIN - 1) * 60_000, {}).due, false, "続けて流さない");
});

t("1本も積めなかった回（晩の上限・積む物が無い）は45分おいてもう一度・1晩の回の上で止まる・前の晩の印は数えない", () => {
  const m = mark(run("2027-01-03T02:00:00", 0));
  assert.equal(exitAutoDue(m, F, at("2027-01-03T02:00:00") + (EXIT_AUTO_RETRY_MIN - 1) * 60_000, {}).due, false);
  assert.ok(exitAutoDue(m, F, at("2027-01-03T02:00:00") + EXIT_AUTO_RETRY_MIN * 60_000, {}).due);
  const full = mark(...Array.from({ length: EXIT_AUTO_MAX_RUNS }, () => run("2027-01-02T23:00:00", 1)));
  assert.equal(exitAutoDue(full, F, at("2027-01-03T05:00:00"), {}).due, false);
  assert.ok(exitAutoDue({ ...full, key: "2027-01-01" }, F, at("2027-01-03T05:00:00"), {}).due, "別の晩の印");
  assert.ok(EXIT_AUTO_MAX_RUNS * EXIT_LIMITS.perCall >= EXIT_LIMITS.perNight, "回の上が本数の上より先に止めない");
});

t("main の組が無い晩: 毎晩の2組を止めた（held・shadow）・3回とも積めなかった晩だけ、訳つきで積まないと決める。まだ・積んだ・人が積んだ・途中の失敗は待つ", () => {
  const n = at("2027-01-02T23:30:00"), d = (m: Parameters<typeof exitMainHoldOf>[0]) => exitAutoDue(null, { ...F, mainLabel: null, mainHold: exitMainHoldOf(m, 3) }, n, {});
  for (const m of [null, { status: "stacked" }, { status: "human" }, { status: "failed", tries: 2 }]) assert.equal(d(m).hold, undefined, JSON.stringify(m));
  for (const m of [{ status: "held", why: "測れない問題が線より下" }, { status: "failed", tries: 3, why: "--add が断った" }, { status: "shadow" }]) { const x = d(m); assert.ok(!x.due && /今夜は main の組が無い/.test(x.hold ?? ""), JSON.stringify(m)); }
  assert.ok(exitAutoDue(null, { ...F, mainHold: "毎晩の2組を積まなかった" }, n, {}).due, "人が積んで終わっていれば、係の印が held でも使う");
});

t("止める: off・手の止め（skip）・窓の外は、main がそろっていても積まない", () => {
  const n = at("2027-01-03T02:00:00");
  assert.equal(exitAutoDue(null, F, n, { EXAM_EXIT_PLAN: "off" }).due, false); assert.ok(exitAutoDue(null, { ...F, skip: true }, n, {}).hold); assert.equal(exitAutoDue(null, F, at("2027-01-03T07:30:00"), {}).due, false);
});

const Q = [
  "2027-01-02T16-00-00-000Z-one-time-map-line-0102.json", "2027-01-02T16-00-10-000Z-one-brain-read-first-0102.json.claimed", "2027-01-01T18-00-00-000Z-one-old-0101.json", "2027-01-01T18-00-00-000Z-one-older-0101.json.claimed",
  "2027-01-02T04-01-54-622Z-w1-sitA-off-0102.json", "2027-01-02T13-00-00-000Z-rt-main-0102.json", "2026-12-24T16-50-10-670Z-one-x-1224.json.held-matmiss", "conductor.log", "done",
];
t("列の1本だけの組: 名の形だけで取る（作業員の組・毎晩の2組・列の外の物は数えない）・oneLabelOf の名と同じ形", () => {
  assert.deepEqual(onesInQueue(Q).map((x) => [x.label, x.claimed]), [["one-time-map-line-0102", false], ["one-brain-read-first-0102", true], ["one-old-0101", false], ["one-older-0101", true]]);
  assert.equal(exitPendingOnes(Q, "0102"), 2);
  for (const sw of ["TIME_MAP_LINE", "BRAIN_PRIORITY_KB_SITUATION", "A"]) { const l = oneLabelOf(sw, "0102"); assert.deepEqual(onesInQueue([`2027-01-02T16-00-00-000Z-${l}.json`]).map((x) => x.label), [l], sw); }
});

t("朝の片付け: 前の晩の組だけ・流れている物は触らない・夜は今夜の組を残す・8時を過ぎたら前の晩の分は全部・日中に手で積んだ今日の分は残す", () => {
  assert.equal(exitLiveMmdd(at("2027-01-02T23:30:00")), "0102"); assert.equal(exitLiveMmdd(at("2027-01-03T07:59:00")), "0102"); assert.equal(exitLiveMmdd(at("2027-01-03T08:00:00")), "0103"); assert.equal(exitLiveMmdd(at("2027-01-03T15:00:00")), "0103");
  assert.deepEqual(exitStaleOnes(Q, at("2027-01-03T03:00:00")), ["2027-01-01T18-00-00-000Z-one-old-0101.json"]);
  assert.deepEqual(exitStaleOnes(Q, at("2027-01-03T08:00:00")), ["2027-01-02T16-00-00-000Z-one-time-map-line-0102.json", "2027-01-01T18-00-00-000Z-one-old-0101.json"]);
  assert.ok(!exitStaleOnes(Q, at("2027-01-02T15:00:00")).some((f) => f.includes("0102")), "その日の晩に向けて手で積んだ物");
  assert.equal(mmddOfKey("2027-01-02"), "0102");
});

t("印と札: 書いた物がそのまま読める・別の晩の印は読まない・同じ回の札は1人だけ・次の回は取れる", () => {
  const d = mkdtempSync(join(tmpdir(), "exit-auto-"));
  try {
    writeExitAutoMark(d, mark(run("2027-01-03T02:00:00", 4))); assert.equal(readExitAutoMark(d, KEY)?.runs.length, 1); assert.equal(readExitAutoMark(d, "2027-01-03"), null);
    const l = join(d, "claim-locks"); assert.equal(claimExitAuto(l, KEY, 1, "a"), true); assert.equal(claimExitAuto(l, KEY, 1, "b"), false); assert.equal(claimExitAuto(l, KEY, 2, "b"), true);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

t("台本の出力の読み: 積んだ・断られた・計画の1行・積まない訳（実際の字＝scripts/exit-plan.ts の console.log と同じ頭）", () => {
  const out = ["出口の計画: 385本 ＝ 今夜試す 114・もう本番の段にある 16", "  main の組 rt-main-0102: そろった", "  ◎ 積んだ one-a-0102", "  ◎ 積んだ one-b-0102", "  ・ 断られた X_Y: 積まない（晩の上限）: …"].join("\r\n");
  assert.deepEqual(exitAutoResultOf(out), { queued: 2, refused: 1, line: "出口の計画: 385本 ＝ 今夜試す 114・もう本番の段にある 16", note: "・ 断られた X_Y: 積まない（晩の上限）: …" });
  assert.equal(exitAutoResultOf("  積まない: 版が main の組と違う（main a・今 b）").note, "積まない: 版が main の組と違う（main a・今 b）"); assert.deepEqual(exitAutoResultOf(""), { queued: 0, refused: 0, line: "", note: "" });
  const src = readFileSync(join(__dirname, "..", "..", "exit-plan.ts"), "utf8");
  for (const x of ["  ◎ 積んだ ${", "  ・ 断られた ${", "  積まない: ${"]) assert.ok(src.includes(x), `台本の字が変わった: ${x}`);
});

t("今夜の main の組の名: 積み直した名が先・終わった物だけ・無ければ null（台本と係が同じ関数を使う）", () => {
  const e = (...xs: string[]) => (l: string) => xs.includes(l);
  assert.equal(exitMainLabelOf("0102", e("rt-main-0102")), "rt-main-0102"); assert.equal(exitMainLabelOf("0102", e("rt-main-0102", "rt-main-0102b")), "rt-main-0102b"); assert.equal(exitMainLabelOf("0102", e()), null); assert.equal(exitMainLabelOf("0102", e("rt-main-0101")), null);
});

t("係の中の順（文言でなく並び）: 毎晩の2組 → 当てはめの輪 → 出口の計画 → 晩の費用0の仕事・REMOTE_ONLY でない係・片付け→印→先の判断→main→鍵→札→先に印→流す→印", () => {
  const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8").replace(/\r\n/g, "\n");
  const call = src.indexOf("await exitPlanHook();"), fit = src.indexOf("await fitLoopAutoHook();");
  assert.ok(call > 0 && src.indexOf("await exitPlanHook();", call + 1) < 0 && fit > 0 && fit < call, "呼ぶ所は1か所・当てはめの輪の次");
  assert.ok(src.indexOf('const nzFile = join(MARKS, "night-zero-cost-last.json");', call) > call, "晩の費用0の仕事より先");
  const block = src.lastIndexOf("if (!REMOTE_ONLY) {", call); assert.ok(block > 0 && block === src.lastIndexOf("if (!REMOTE_ONLY) {", fit) && src.indexOf("\n      }\n", block) > call, "同じ係の中");
  const start = src.indexOf("async function exitPlanHook()"), body = src.slice(start, src.indexOf("\n}\n", start));
  const order = ["XA.exitStaleOnes(", "XA.readExitAutoMark(", "const pre = XA.exitAutoDue(", "exitMainLabelOf(mmdd, ended)", "jobEnvGate(", "serviceKeyPresentOrNotify(", "XA.claimExitAuto(", "put({ rc: null", "spawnSyncBeat(", "put({ rc: r.status"].map((x) => { const i = body.indexOf(x); assert.ok(i > 0, `無い: ${x}`); return i; });
  assert.deepEqual([...order].sort((a, b) => a - b), order, "順が入れ替わっていない");
  assert.ok(!/--force|any-head/.test(body), "関所を越える口を付けない"); assert.ok(/^\s*\} catch \(e\) \{ log\(`出口の計画（#2253）を飛ばした/m.test(body), "失敗しても試験の列は止めない");
  assert.ok(/renameSync\(join\(ROOT, f\), join\(ROOT, "withdrawn"/.test(body) && !/unlinkSync|rmSync/.test(body), "片付けは動かすだけ（消さない）");
});

console.log(`exit-plan-auto ok ${ok}`);
