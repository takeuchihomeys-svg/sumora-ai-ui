// npx tsx scripts/lib/__tests__/exam-time-shift.test.ts
// 2027-01-02 作業員W2（台帳 #2254）: 試験の正解の時点のずれの正本（exam-time-shift）と作る所の地図（exam-time-shift-map）の試験。
//   作り物の通の並びだけ（本番の本文・会話は使わない）。
//   見る事: ①種類の分かれ道（ずれ無し／お客様の後／他の人の後／追客／正解なし／届かない） ②no_burst が #2247 の solveBurstFirstOf と同じ意味（表の作り手の手順と同じ時刻）
//   ③追客と他の人の後の切り方が番の切り方の正本（turn-segments の joined）と同じ ④弾く切り替えは既定 off ⑤地図の台本に buildProblem の呼びと goldAt の渡しが実在する
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  BURST_PREV_MAX, NO_BURST_KINDS, SHIFTED_KINDS, TIME_SHIFT_BETWEEN_MAX, TIME_SHIFT_DROP_PREFIX, TIME_SHIFT_KINDS, burstFirstOf, firstStaffAfterOf, problemTimeShiftOf, recutPlanOf, tallyTimeShift, timeShiftDropOn,
  timeShiftBuildWhy, timeShiftDropWhy, timeShiftLine, timeShiftOf, type ShiftMsg, type TimeShiftKind,
} from "../exam-time-shift";
import { TIME_SHIFT_BUILDERS, TIME_SHIFT_BYPASS, TIME_SHIFT_CHOKE, TIME_SHIFT_EXISTING, timeShiftMapLines } from "../exam-time-shift-map";
import { FOLLOWUP_GAP_MS, turnSegmentsOf } from "../turn-segments";
import { APPLY_DOCS_PREV, applyDocsPrevOf } from "../../../app/lib/conductor-turn-vectors";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const ROOT = join(__dirname, "..", "..", "..");
const T0 = Date.parse("2026-12-01T00:00:00Z");
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();
const c = (min: number): ShiftMsg => ({ sender: "customer", created_at: at(min) });
const s = (min: number, w: string | null = "takeuchi"): ShiftMsg => ({ sender: "staff", created_at: at(min), staff_writer: w });
const H24 = 24 * 60;

t("分かれ道: 切れの直後が正解＝ずれ無し・間にお客様＝お客様の後・間にこちら＝他の人の後・24時間以上の空き＝追客", () => {
  const cut = at(0);
  assert.equal(timeShiftOf({ cutAt: cut, goldAt: at(5), msgs: [c(0), s(5)] }).kind, "aligned");
  const ca = timeShiftOf({ cutAt: cut, goldAt: at(9), msgs: [c(0), c(3), c(4), s(9)] });
  assert.equal(ca.kind, "cust_after"); assert.equal(ca.custBetween, 2); assert.equal(ca.staffBetween, 0);
  const ao = timeShiftOf({ cutAt: cut, goldAt: at(20), msgs: [c(0), s(5, "employee"), s(20)] });
  assert.equal(ao.kind, "after_other"); assert.equal(ao.staffBetween, 1);
  assert.equal(timeShiftOf({ cutAt: cut, goldAt: at(5 + H24), msgs: [c(0), s(5), s(5 + H24)] }).kind, "followup", "前のこちらの通から24時間＝追客");
  assert.equal(timeShiftOf({ cutAt: cut, goldAt: at(5 + H24 - 1), msgs: [c(0), s(5), s(5 + H24 - 1)] }).kind, "after_other", "24時間に1分足りない＝他の人の後");
  assert.equal(timeShiftOf({ cutAt: cut, goldAt: at(30 + H24), msgs: [c(0), s(5), s(30), s(30 + H24)] }).kind, "followup", "並びの途中の空きでも追客（turn-segments と同じ）");
  assert.equal(timeShiftOf({ cutAt: cut, goldAt: at(2 * H24), msgs: [c(0), s(2 * H24)] }).kind, "aligned", "お客様の通からの遅い返事は追客でない（切れの直後の一手）");
  assert.equal(timeShiftOf({ cutAt: cut, goldAt: null, msgs: [c(0)] }).kind, "no_gold");
  assert.equal(timeShiftOf({ cutAt: cut, goldAt: "読めない", msgs: [c(0)] }).kind, "no_gold");
  assert.equal(timeShiftOf({ cutAt: at(10), goldAt: at(5), msgs: [] }).kind, "no_gold", "正解が切れより前");
  assert.equal(timeShiftOf({ cutAt: cut, goldAt: at(50), msgs: [s(1), s(2), s(3)], truncated: true }).kind, "too_far", "読んだ通が上限で正解まで届かない");
  assert.equal(timeShiftOf({ cutAt: cut, goldAt: at(5), msgs: [s(5), c(0)] }).kind, "aligned", "順は問わない・切れ自身と正解自身は間に入れない");
  assert.equal(timeShiftOf({ cutAt: cut, goldAt: at(9), msgs: [c(0), c(2), s(4), s(9)] }).kind, "after_other", "直前がこちら＝no_burst（お客様の通も間にある）");
});

t("試験の問題集の形: 正解＝切れの後の最初のこちらの通（お客様の通は飛ばす）・こちらの通が無い＝正解なし・上限で無い＝届かない", () => {
  assert.equal(problemTimeShiftOf(at(0), [s(3)]).kind, "aligned");
  assert.equal(problemTimeShiftOf(at(0), [c(1), s(3)]).kind, "cust_after");
  assert.equal(problemTimeShiftOf(at(0), [c(1), c(2)]).kind, "no_gold");
  assert.equal(problemTimeShiftOf(at(0), [c(1), c(2)], { limit: 2 }).kind, "too_far");
  assert.equal(problemTimeShiftOf(at(0), []).kind, "no_gold");
  assert.deepEqual(firstStaffAfterOf([s(9), c(1), s(4, "employee")]), s(4, "employee"), "古い順に並べてから探す");
  assert.deepEqual(firstStaffAfterOf([s(4, "employee"), s(9)], { writer: "takeuchi" }), s(9));
  assert.equal(firstStaffAfterOf([c(1)]), null);
});

t("no_burst は #2247 の solveBurstFirstOf と同じ: 送信の前の通（新しい順）の先頭から続くお客様の通の一番古い物・先頭がこちら・空は null・遡るのは12通", () => {
  const m = (sender: string, min: number) => ({ sender, created_at: at(min) });
  assert.equal(BURST_PREV_MAX, APPLY_DOCS_PREV);
  assert.equal(burstFirstOf([m("customer", 30), m("customer", 20), m("staff", 10), m("customer", 5)]), at(20));
  assert.equal(burstFirstOf([m("customer", 30)]), at(30));
  assert.equal(burstFirstOf([m("staff", 30), m("customer", 20)]), null);
  assert.equal(burstFirstOf([]), null);
  const many = Array.from({ length: 15 }, (_, i) => m("customer", 100 - i));
  assert.equal(burstFirstOf(many), many[BURST_PREV_MAX - 1].created_at);
});

t("表の作り手の手順（applyDocsPrevOf→新しい順→先頭から続くお客様の通の最後）と同じ時刻・no_burst の種類と null が一致する（作り物の並び 300通り）", () => {
  let seed = 11; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  let checked = 0;
  for (let k = 0; k < 300; k++) {
    const asc = Array.from({ length: 1 + Math.floor(rnd() * 20) }, (_, i) => ({ sender: rnd() < 0.6 ? "customer" : "staff", created_at: at(i) }));
    const sendAt = at(asc.length);
    const pv = applyDocsPrevOf(asc, sendAt).reverse();
    const turn: typeof asc = []; for (const x of pv) { if (x.sender !== "customer") break; turn.push(x); }
    const server = pv.length && pv[0].sender === "customer" ? turn[turn.length - 1].created_at : null;
    const newestFirst = [...asc].filter((x) => x.created_at < sendAt).reverse().slice(0, BURST_PREV_MAX);
    assert.equal(burstFirstOf(newestFirst), server, String(k));
    // 切れ＝送信より前のお客様の最後の通（解き直しの custAtRead と同じ）。その切れで種類を出すと no_burst ⇔ burstFirstOf が null
    const lastCust = [...asc].reverse().find((x) => x.sender === "customer");
    if (!lastCust) continue;
    const kind = timeShiftOf({ cutAt: lastCust.created_at, goldAt: sendAt, msgs: asc }).kind;
    assert.equal(NO_BURST_KINDS.has(kind), burstFirstOf(newestFirst) === null, `no_burst ${k} ${kind}`);
    assert.notEqual(kind, "cust_after", "切れがお客様の最後の通ならお客様の後は起きない");
    checked++;
  }
  assert.ok(checked > 150, `比べた並び ${checked}`);
});

t("追客・他の人の後の切り方は番の切り方の正本（turn-segments の joined）と同じ（作り物の並び 400通り・書き手2人・空きは時々24時間以上）", () => {
  let seed = 5; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const want: Record<string, TimeShiftKind> = { first: "aligned", after_other: "after_other", followup: "followup" };
  const seen = new Set<string>();
  for (let k = 0; k < 400; k++) {
    let now = 0;
    const ms = Array.from({ length: 2 + Math.floor(rnd() * 14) }, () => {
      now += rnd() < 0.2 ? H24 + Math.floor(rnd() * 600) : 1 + Math.floor(rnd() * 120);
      const cust = rnd() < 0.45;
      return cust ? { sender: "customer", created_at: at(now) } : { sender: "staff", created_at: at(now), staff_writer: rnd() < 0.6 ? "takeuchi" : rnd() < 0.5 ? "employee" : null };
    });
    for (const seg of turnSegmentsOf(ms, { writer: "takeuchi" })) {
      const cutAt = ms[seg.burstTo - 1].created_at, goldAt = ms[seg.start].created_at;
      const kind = timeShiftOf({ cutAt, goldAt, msgs: ms, gapMs: FOLLOWUP_GAP_MS }).kind;
      assert.equal(kind, want[seg.joined], `${k} joined=${seg.joined}`);
      seen.add(seg.joined);
    }
  }
  assert.deepEqual([...seen].sort(), ["after_other", "first", "followup"], "3つとも出た並びで比べた");
});

t("数えと1行: 全部の種類を 0 から・ずれ＝お客様の後＋他の人の後＋追客・no_burst＝他の人の後＋追客・本文なし", () => {
  const c0 = tallyTimeShift(["aligned", "cust_after", "after_other", "followup", "followup", "no_gold", "too_far"]);
  assert.equal(c0.n, 7); assert.equal(c0.shifted, 4); assert.equal(c0.noBurst, 3); assert.equal(c0.aligned, 1);
  for (const k of TIME_SHIFT_KINDS) assert.equal(typeof tallyTimeShift([])[k], "number");
  assert.equal(timeShiftLine("組", tallyTimeShift(["aligned"])), "組: 1問のうち ずれ 0（no_burst 0）");
  assert.match(timeShiftLine("組", c0), /^組: 7問のうち ずれ 4（no_burst 3）｜お客様の後の通/);
  assert.ok([...NO_BURST_KINDS].every((k) => SHIFTED_KINDS.has(k)), "no_burst はずれの一部");
});

t("弾く切り替えは既定 off（何もしない）・on の時だけずれの3つを弾く（正解なし・届かないは分からない＝弾かない）", () => {
  assert.equal(timeShiftDropOn({}), false);
  assert.equal(timeShiftDropOn({ EXAM_TIME_SHIFT_DROP: "off" }), false);
  assert.equal(timeShiftDropOn({ EXAM_TIME_SHIFT_DROP: " ON " }), true);
  for (const k of TIME_SHIFT_KINDS) assert.equal(timeShiftDropWhy({ kind: k }, {}), null, `off ${k}`);
  const on = { EXAM_TIME_SHIFT_DROP: "on" };
  for (const k of TIME_SHIFT_KINDS) {
    const why = timeShiftDropWhy({ kind: k }, on);
    if (SHIFTED_KINDS.has(k)) assert.ok(why?.startsWith(`${TIME_SHIFT_DROP_PREFIX}: `), k); else assert.equal(why, null, k);
  }
});

t("切り直しの案: お客様の後→正解の直前のお客様の通（afterOurs なし）・no_burst→正解の直前のこちらの通＋afterOurs・切り直した切れではずれ無し", () => {
  const ms1 = [c(0), c(3), c(4), s(9)];
  const p1 = recutPlanOf({ cutAt: at(0), goldAt: at(9), msgs: ms1, kind: "cust_after" });
  assert.deepEqual(p1, { at: at(4), afterOurs: false, from: "cust_after" });
  assert.equal(timeShiftOf({ cutAt: p1!.at, goldAt: at(9), msgs: ms1 }).kind, "aligned");
  const ms2 = [c(0), s(5, "employee"), s(7), s(7 + H24)];
  const p2 = recutPlanOf({ cutAt: at(0), goldAt: at(7 + H24), msgs: ms2, kind: "followup" });
  assert.deepEqual(p2, { at: at(7), afterOurs: true, from: "no_burst" });
  assert.equal(timeShiftOf({ cutAt: p2!.at, goldAt: at(7 + H24), msgs: ms2 }).kind, "aligned");
  for (const k of ["aligned", "no_gold", "too_far"] as const) assert.equal(recutPlanOf({ cutAt: at(0), goldAt: at(9), msgs: ms1, kind: k }), null, k);
  assert.equal(recutPlanOf({ cutAt: at(0), goldAt: null, msgs: ms1, kind: "cust_after" }), null);
  assert.equal(recutPlanOf({ cutAt: at(0), goldAt: at(9), msgs: ms1, kind: "after_other" }), null, "種類と間の形が合わない時は案を出さない");
});

async function buildWhyChecks() {
  let reads = 0;
  const reader = (rows: ShiftMsg[]) => async () => { reads++; return rows; };
  // 既定 off: 何も計算せず読み直しもしない（作る所の振る舞いは今まで通り）
  assert.equal(await timeShiftBuildWhy({ cutAt: at(0), goldAt: at(9), after: [c(3), s(9)], limit: 12, readBetween: reader([]), env: {} }), null);
  assert.equal(reads, 0);
  const on = { EXAM_TIME_SHIFT_DROP: "on" };
  assert.match(String(await timeShiftBuildWhy({ cutAt: at(0), after: [c(3), s(9)], limit: 12, readBetween: reader([]), env: on })), /^正解の時点のずれ: お客様の後/, "goldAt 無し＝切れの後の最初のこちらの通");
  assert.equal(await timeShiftBuildWhy({ cutAt: at(0), after: [s(2), s(9)], limit: 12, readBetween: reader([]), env: on }), null, "切れの直後のこちらの通＝ずれ無し");
  assert.match(String(await timeShiftBuildWhy({ cutAt: at(0), goldAt: at(9), after: [s(2, "employee"), s(9)], limit: 12, readBetween: reader([]), env: on })), /他の人の後/);
  // 12通読んでも送信に届かない＝間を読み直して決める（on の時だけ）
  const twelve = Array.from({ length: 12 }, (_, i) => s(1 + i, "employee"));
  reads = 0;
  const why = await timeShiftBuildWhy({ cutAt: at(0), goldAt: at(40 + H24), after: twelve, limit: 12, readBetween: reader([...twelve, s(40)]), env: on });
  assert.equal(reads, 1); assert.match(String(why), /追客/);
  assert.equal(await timeShiftBuildWhy({ cutAt: at(0), goldAt: at(500), after: [s(1), s(2)], limit: 2, readBetween: reader(Array.from({ length: TIME_SHIFT_BETWEEN_MAX }, (_, i) => s(1 + i))), env: on }), null, "読み直しても上限＝分からない＝弾かない");
}

t("地図: 台本が実在し、buildProblem を呼ぶ台本は呼びがあり、goldAt を渡す台本は渡している・関所の1か所目は buildProblem の中・2か所目の置き場の関数が実在する", () => {
  assert.ok(TIME_SHIFT_BUILDERS.length >= 8);
  for (const b of TIME_SHIFT_BUILDERS) {
    const f = join(ROOT, b.script);
    assert.ok(existsSync(f), b.script);
    const src = readFileSync(f, "utf8");
    const calls = src.split(/\r?\n/).filter((l) => /\bbuildProblem\(/.test(l) && !/function buildProblem\(/.test(l) && !/^\s*(\/\/|\*)/.test(l));
    if (b.callsBuild) assert.ok(calls.length > 0, `${b.script} は buildProblem を呼ぶ`);
    const passes = calls.some((l) => /buildProblem\(.*\{\s*goldAt:/.test(l));
    assert.equal(passes, b.goldAtPassed, `${b.script} の goldAt の渡し`);
  }
  const choke = readFileSync(join(ROOT, TIME_SHIFT_CHOKE.file), "utf8");
  assert.ok(choke.includes(`export async function ${TIME_SHIFT_CHOKE.fn}(spec: ExamSpec, opts: { goldAt?: string | null } = {})`), "buildProblem が goldAt を受ける");
  const body = choke.slice(choke.indexOf(`export async function ${TIME_SHIFT_CHOKE.fn}(`));
  const guardAt = body.indexOf(`${TIME_SHIFT_CHOKE.guard}(`), maskAt = body.indexOf("const mask = ");
  assert.ok(guardAt > 0 && guardAt < maskAt, "関所は後の通を読んだ直後（伏せ・ブレインの記録を読む前）");
  assert.ok(readFileSync(join(ROOT, "scripts/lib/exam-time-shift.ts"), "utf8").includes(TIME_SHIFT_CHOKE.env));
  assert.ok(readFileSync(join(ROOT, TIME_SHIFT_EXISTING.file), "utf8").includes(TIME_SHIFT_EXISTING.fn));
  for (const b of TIME_SHIFT_BYPASS) { const src = readFileSync(join(ROOT, b.file), "utf8"); assert.ok(new RegExp(`export function ${b.fn}[<(]`).test(src), b.fn); assert.ok(src.includes(`windowMs = ${b.windowMs / 60_000} * 60_000`), `${b.fn} の窓が地図と同じ`); }
  const lines = timeShiftMapLines();
  assert.equal(lines.length, TIME_SHIFT_BUILDERS.length);
  assert.ok(lines.every((l) => /｜goldAt (渡す|渡さない)｜/.test(l)));
});

buildWhyChecks().then(() => { n++; console.log("ok 作る所の関所（timeShiftBuildWhy）: 既定 off は読まない・on はずれを弾く・届かない時だけ間を読み直す"); console.log(`\n${n} tests passed`); }).catch((e) => { console.error(e); process.exit(1); });
