// scripts/lib/__tests__/full-record-solve.test.ts — 全部の記録の物差し 段2〜4（台帳 #1682・統括役の決め 12/26 ①〜⑤）。作り物の番と行だけ・LLM 0・DB 0
//   実行: npx tsx scripts/lib/__tests__/full-record-solve.test.ts
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  FULL_RECORD_SOLVE_VERSION, SOLVE_CAP_DEFAULT, SOLVE_CAP_ENV, SOLVE_CAP_MAX, SOLVE_NIGHT_ENV, SOLVE_SUMMARY_FILE, FULL_RECORD_SUMMARY_FILE,
  agreeOfRow, brainRoutesOf, costPerTurnOf, flagYardOf, fullRecordMorningLines, latestSolvedOf, learnableRowsOf, parseSolveLines, planCostOf,
  routeAgreeMorningLine, solveAgreeOf, solveBrainOf, solveCapOf, solveCostOf, solveEligible, solveGoldOf, solveGroupOf, solveKeyOf, solveMorningLine,
  solveNightGuardOf, solvePlanOf, solveSummaryOf, upcomingNightKeyOf, rebuildableOf, parseNowButtonLines, withNowButtonActs, readNowButtonActs, NOW_BUTTON_TURNS_FILE,
  NOW_BUTTON_SUMMARY_FILE, nowButtonMorningLineOf,
  type ExamCostSample, type SolveRow, type SolveTurnIn,
} from "../full-record-solve";
import { wilson } from "../prod-yardstick";
import type { BrainExamOutput } from "../brain-exam-score";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };

// 作り物の会話の頭8字（取っておいた組と当てる組を hash で探す＝fit-loop の groupOfConv と同じ線）
const convs = Array.from({ length: 400 }, (_, i) => `c${i.toString(16).padStart(7, "0")}`);
const HOLD = convs.filter((c) => solveGroupOf(c) === "hold");
const FIT = convs.filter((c) => solveGroupOf(c) === "fit");
const iso = (d: number, h = 3) => new Date(Date.UTC(2026, 8, 1 + d, h)).toISOString();
const turn = (conv: string, d: number, act: string, o: Partial<SolveTurnIn> = {}): SolveTurnIn => ({ conv, at: iso(d), n: d, scope: "in", status: "作り直せる（材料そろう）", scene: "ack", act, handInvite: null, ...o });
const AIX = (action: string, extra: Partial<BrainExamOutput> = {}): BrainExamOutput => ({ reply_mode: "aix", action, ...extra });
const REPLY: BrainExamOutput = { reply_mode: "auto_reply", reply_direction: "お客様の質問に答えて次の一手を示す" };
const NONE: BrainExamOutput = { reply_mode: "auto_reply", reply_direction: "お客様の連絡待ち（今は送らない）" };
const PROMISE: BrainExamOutput = { reply_mode: "auto_reply", two_stage: "check", reply_direction: "確認して連絡すると約束する" };
const row = (tn: SolveTurnIn, o: { night: string; ref: string; brain: BrainExamOutput | null; at?: string; replyKind?: string | null; text?: string | null; usd?: number | null; extra?: Record<string, unknown> }): SolveRow => ({
  v: FULL_RECORD_SOLVE_VERSION, key: solveKeyOf(tn), conv: tn.conv, night: o.night, at: o.at ?? `${o.night}T14:00:00.000Z`, ref: o.ref, scene: tn.scene ?? null,
  gold: solveGoldOf(tn)!, brain: solveBrainOf(o.brain), replyKind: o.replyKind ?? null, text: o.text ?? null, usd: o.usd ?? null, ...(o.extra ?? {}),
} as SolveRow);

t("作り物の会話に両方の組がある（会話の5つに1つ前後が取っておいた組）", () => {
  assert.ok(HOLD.length > 40 && HOLD.length < 130, `hold ${HOLD.length}/400`);
  assert.ok(FIT.length > 270);
});

t("解かせる番: 申込より前・作り直せる・一手が分かる番だけ", () => {
  assert.equal(solveEligible(turn(FIT[0], 1, "aix:estimate_sheet")), true);
  assert.equal(solveEligible(turn(FIT[0], 1, "reply:answer", { status: "作り直せる（材料の一部が無い）" })), true);
  assert.equal(solveEligible(turn(FIT[0], 1, "aix:estimate_sheet", { scope: "post_apply" })), false);
  assert.equal(solveEligible(turn(FIT[0], 1, "aix:estimate_sheet", { status: "対象外:申込以降" })), false);
  assert.equal(solveEligible(turn(FIT[0], 1, "aix:estimate_sheet", { status: "穴:お客様の通が画像だけ（期限切れ・読みの文なし）" })), false);
  assert.equal(solveEligible(turn(FIT[0], 1, "")), false);
  assert.equal(solveEligible(turn(FIT[0], 1, "unknown")), false);
});

t("正解の札: AIX の種類・種類不明・約束・返信の型（めがけた所は aimOfAct）", () => {
  assert.deepEqual(solveGoldOf({ act: "aix:estimate_sheet" }), { route: "aix", kind: "estimate_sheet", aims: ["見積"], accept: ["AIX:estimate_sheet"] });
  assert.deepEqual(solveGoldOf({ act: "aix:unknown" }), { route: "aix", kind: null, aims: [], accept: ["AIX"] });
  assert.deepEqual(solveGoldOf({ act: "reply:promise" }), { route: "reply", kind: "promise", aims: ["確かめる・探す約束"], accept: ["2段"] });
  assert.deepEqual(solveGoldOf({ act: "reply:answer" })?.accept, ["返信"]);
  assert.deepEqual(solveGoldOf({ act: "aix:property_send", handInvite: "invite_viewing" })?.aims, ["物件を送る", "内覧"]);
  assert.equal(solveGoldOf({ act: "note:x" }), null);
  assert.equal(solveGoldOf({ act: "aix:" }), null);
});

t("ブレインの道: AIX・返信・約束・なし・2択（brain-exam の brainPathCode と同じ札）", () => {
  assert.deepEqual([...brainRoutesOf(solveBrainOf(AIX("estimate_sheet"))!.codes)], ["aix"]);
  assert.deepEqual([...brainRoutesOf(solveBrainOf(REPLY)!.codes)], ["reply"]);
  assert.deepEqual([...brainRoutesOf(solveBrainOf(PROMISE)!.codes)], ["reply"]);
  assert.deepEqual([...brainRoutesOf(solveBrainOf(NONE)!.codes)], ["none"]);
  const two = solveBrainOf({ two_choice_mode: true, action: "estimate_sheet", reply_mode: "aix", two_choice_reply_kind: "check" })!;
  assert.equal(two.twoChoice, true);
  assert.deepEqual([...brainRoutesOf(two.codes)].sort(), ["aix", "reply"]);
  assert.equal(solveBrainOf(null), null);
});

t("一致: 返信か AIX か・種類・めがけた所（物件の族・約束・手打ちの返信は型が無いと測れない）", () => {
  const g = solveGoldOf({ act: "aix:estimate_sheet" })!;
  assert.deepEqual(solveAgreeOf(g, solveBrainOf(AIX("estimate_sheet"))), { route: true, kind: true, aim: true, text: null });
  assert.deepEqual(solveAgreeOf(g, solveBrainOf(AIX("viewing_invite"))), { route: true, kind: false, aim: false, text: null });
  assert.deepEqual(solveAgreeOf(g, solveBrainOf(REPLY)), { route: false, kind: false, aim: null, text: null }, "手打ちの返信の型が無い＝めがけた所は測れない");
  assert.deepEqual(solveAgreeOf(g, solveBrainOf(REPLY), { replyKind: "invite_estimate" }).aim, true);
  const gp = solveGoldOf({ act: "aix:property_send" })!;
  assert.equal(solveAgreeOf(gp, solveBrainOf(AIX("property_recommendation"))).kind, true, "物件の族は同じ扱い（試験と同じ）");
  const pr = solveGoldOf({ act: "reply:promise" })!;
  assert.deepEqual(solveAgreeOf(pr, solveBrainOf(PROMISE)), { route: true, kind: true, aim: true, text: null });
  assert.deepEqual(solveAgreeOf(pr, solveBrainOf(REPLY)), { route: true, kind: false, aim: null, text: null });
  const an = solveGoldOf({ act: "reply:answer" })!;
  assert.deepEqual(solveAgreeOf(an, solveBrainOf(REPLY)), { route: true, kind: null, aim: null, text: null });
  assert.deepEqual(solveAgreeOf(an, solveBrainOf(REPLY), { replyKind: "answer" }), { route: true, kind: true, aim: true, text: null });
  assert.deepEqual(solveAgreeOf(an, solveBrainOf(NONE)), { route: false, kind: null, aim: false, text: null });
  const two = solveBrainOf({ two_choice_mode: true, action: "estimate_sheet", reply_mode: "aix", two_choice_reply_kind: "check" });
  assert.equal(solveAgreeOf(pr, two).route, true); assert.equal(solveAgreeOf(g, two).route, true);
  assert.deepEqual(solveAgreeOf(g, null), { route: null, kind: null, aim: null, text: null }, "解けなかった番は数えない");
});

t("文: 竹内さんが返信した番で夜の回が判定した行だけ（無い行は 0% と書かない）", () => {
  const an = solveGoldOf({ act: "reply:answer" })!, g = solveGoldOf({ act: "aix:estimate_sheet" })!;
  assert.equal(solveAgreeOf(an, solveBrainOf(REPLY), { text: "same" }).text, true);
  assert.equal(solveAgreeOf(an, solveBrainOf(REPLY), { text: "same_meaning" }).text, true);
  assert.equal(solveAgreeOf(an, solveBrainOf(REPLY), { text: "different" }).text, false);
  assert.equal(solveAgreeOf(an, solveBrainOf(AIX("estimate_sheet")), { text: "no_draft" }).text, false);
  assert.equal(solveAgreeOf(an, solveBrainOf(REPLY)).text, null);
  assert.equal(solveAgreeOf(an, solveBrainOf(REPLY), { text: "weird" }).text, null);
  assert.equal(solveAgreeOf(g, solveBrainOf(AIX("estimate_sheet")), { text: "same" }).text, null, "AIX の番は文を比べない");
});

t("行の読み: 形の崩れた行は数えるだけで使わない", () => {
  const ok = row(turn(FIT[0], 1, "aix:estimate_sheet"), { night: "2026-12-26", ref: "aaa", brain: AIX("estimate_sheet") });
  const fail0 = row(turn(FIT[1], 1, "reply:answer"), { night: "2026-12-26", ref: "aaa", brain: null });
  const lines = [JSON.stringify(ok), JSON.stringify(fail0), "{not json", JSON.stringify({ ...ok, night: "12/26" }), JSON.stringify({ ...ok, key: "nopipe" }), JSON.stringify({ ...ok, brain: { codes: [1] } }), JSON.stringify({ ...ok, gold: { route: "x", aims: [], accept: [] } }), ""].join("\n");
  const r = parseSolveLines(lines);
  assert.equal(r.rows.length, 2); assert.equal(r.bad, 5);
  assert.equal(r.rows[1].brain, null);
});

t("番ごとの一番新しい解けた行（新しい行が解けなかった時は前の解けた行）", () => {
  const tn = turn(FIT[0], 1, "aix:estimate_sheet");
  const a = row(tn, { night: "2026-12-26", ref: "r1", brain: AIX("estimate_sheet") });
  const b = row(tn, { night: "2026-12-27", ref: "r2", brain: AIX("viewing_invite") });
  const c = row(tn, { night: "2026-12-28", ref: "r3", brain: null });
  const m = latestSolvedOf([c, a, b]);
  assert.equal(m.get(tn.conv + "|" + tn.at)?.ref, "r2");
  assert.equal(agreeOfRow(m.get(solveKeyOf(tn))!).kind, false);
});

// 選び
const TURNS: SolveTurnIn[] = [];
for (let i = 0; i < 60; i++) TURNS.push(turn(convs[i], i, i % 3 === 0 ? "aix:estimate_sheet" : i % 3 === 1 ? "reply:answer" : "reply:promise", { scene: ["ack", "cost", "viewing"][i % 3] }));
TURNS.push(turn(convs[0], 0, "aix:estimate_sheet")); // 同じ鍵の2つ目（落とす）
TURNS.push(turn(convs[70], 70, "aix:estimate_sheet", { scope: "post_apply" })); // 対象外
const keyOf = (i: number) => solveKeyOf(TURNS[i]);

t("選び: 対象外と同じ鍵は落とす・上限まで・会話と時刻の順に並べる・決まった並び（同じ入力は同じ答え）", () => {
  const p = solvePlanOf(TURNS, [], { cap: 25, ref: "r9", night: "2026-12-27" });
  assert.equal(p.stats.cands, 60); assert.equal(p.picks.length, 25); assert.equal(p.doneTonight, 0);
  assert.ok(p.picks.every((x) => x.why === "new"));
  const sorted = [...p.picks].sort((a, b) => a.conv.localeCompare(b.conv) || a.at.localeCompare(b.at));
  assert.deepEqual(p.picks.map((x) => x.key), sorted.map((x) => x.key));
  assert.deepEqual(solvePlanOf(TURNS, [], { cap: 25, ref: "r9", night: "2026-12-27" }), p);
  assert.equal(p.stats.nightsToFirstCover, 3); assert.equal(p.stats.cycleNights, 3);
  assert.notDeepEqual(solvePlanOf(TURNS, [], { cap: 25, ref: "r9", night: "2026-12-27", salt: "other" }).picks.map((x) => x.key), p.picks.map((x) => x.key), "並びは塩で決まる（会話の順でない）");
});

t("選び: 晩ごとの場面の割合は表と揃う（割合の違う場面でも頭の何番でも ±1 番）", () => {
  const sc = (i: number) => (i % 10 < 5 ? "ack" : i % 10 < 8 ? "cost" : "viewing"); // 5:3:2
  const xs = Array.from({ length: 200 }, (_, i) => turn(convs[i % 300], i, "aix:estimate_sheet", { scene: sc(i), at: iso(i, 5) }));
  for (const cap of [10, 20, 37, 120]) {
    const p = solvePlanOf(xs, [], { cap, ref: "r9", night: "2026-12-27" });
    const c = (s: string) => p.picks.filter((x) => x.scene === s).length;
    assert.ok(Math.abs(c("ack") - cap * 0.5) <= 1 && Math.abs(c("cost") - cap * 0.3) <= 1 && Math.abs(c("viewing") - cap * 0.2) <= 1, `cap ${cap}: ${c("ack")}/${c("cost")}/${c("viewing")}`);
  }
});

t("選び: まだ → ほかの版（古い晩から）→ 今の版。今夜の行の番（解けなかった行も）は選ばず上限から引く", () => {
  const solved: SolveRow[] = [];
  for (let i = 0; i < 50; i++) solved.push(row(TURNS[i], { night: i < 20 ? "2026-12-20" : "2026-12-22", ref: i < 40 ? "old" : "r9", brain: AIX("estimate_sheet") }));
  solved.push(row(TURNS[55], { night: "2026-12-27", ref: "r9", brain: null })); // 今夜解けなかった
  const p = solvePlanOf(TURNS, solved, { cap: 20, ref: "r9", night: "2026-12-27" });
  assert.equal(p.doneTonight, 1); assert.equal(p.picks.length, 19);
  const keys = new Set(p.picks.map((x) => x.key));
  assert.ok(!keys.has(keyOf(55)), "今夜の行の番は選ばない");
  for (let i = 50; i < 60; i++) if (i !== 55) assert.ok(keys.has(keyOf(i)), `まだの番 ${i} が先`);
  const other = p.picks.filter((x) => x.why === "other_ref");
  assert.equal(other.length, 10);
  assert.ok(other.every((x) => TURNS.findIndex((tt) => solveKeyOf(tt) === x.key) < 20), "ほかの版の番は古い晩（12/20）から");
  assert.equal(p.stats.never, 10); assert.equal(p.stats.otherRef, 40); assert.equal(p.stats.sameRef, 10);
  const all = solvePlanOf(TURNS, solved, { cap: 200, ref: "r9", night: "2026-12-27" });
  assert.deepEqual([...new Set(all.picks.map((x) => x.why))].sort(), ["again", "new", "other_ref"]);
  assert.equal(all.picks.length, 59);
});

t("取っておいた組⑤: 選びは当たり外れも組も読まない（結果をひっくり返しても同じ番・取っておいた組も同じ順で入る）", () => {
  const mk = (good: boolean) => TURNS.slice(0, 45).map((tn, i) => row(tn, { night: i % 2 ? "2026-12-20" : "2026-12-21", ref: "old", brain: good ? solveBrainFor(tn) : NONE }));
  const a = solvePlanOf(TURNS, mk(true), { cap: 30, ref: "r9", night: "2026-12-27" });
  const b = solvePlanOf(TURNS, mk(false), { cap: 30, ref: "r9", night: "2026-12-27" });
  assert.deepEqual(a, b);
  const allP = solvePlanOf(TURNS, [], { cap: 1000, ref: "r9", night: "2026-12-27" });
  assert.ok(allP.picks.some((x) => x.group === "hold") && allP.picks.some((x) => x.group === "fit"), "取っておいた組も解く（効き目を見るため）");
  assert.equal(allP.stats.holdCands, TURNS.slice(0, 60).filter((tn) => solveGroupOf(tn.conv) === "hold").length);
});
function solveBrainFor(tn: SolveTurnIn): BrainExamOutput { return String(tn.act).startsWith("aix:") ? AIX(String(tn.act).slice(4)) : String(tn.act) === "reply:promise" ? PROMISE : REPLY; }

t("上限: --cap → env → 既定 120・読めない値は既定と理由・上限の上限", () => {
  assert.deepEqual(solveCapOf({}, null), { cap: SOLVE_CAP_DEFAULT, src: "default", note: null });
  assert.equal(SOLVE_CAP_DEFAULT, 120);
  assert.deepEqual(solveCapOf({ [SOLVE_CAP_ENV]: "50" }, null), { cap: 50, src: "env", note: null });
  assert.deepEqual(solveCapOf({ [SOLVE_CAP_ENV]: "50" }, "30"), { cap: 30, src: "arg", note: null });
  assert.equal(solveCapOf({ [SOLVE_CAP_ENV]: "abc" }, null).cap, SOLVE_CAP_DEFAULT);
  assert.match(String(solveCapOf({ [SOLVE_CAP_ENV]: "-3" }, null).note), /読めない/);
  assert.match(String(solveCapOf({}, "1.5").note), /読めない/);
  assert.deepEqual(solveCapOf({ [SOLVE_CAP_ENV]: "5000" }, null).cap, SOLVE_CAP_MAX);
  assert.equal(solveCapOf({ [SOLVE_CAP_ENV]: "0" }, null).cap, 0);
});

t("選ぶ晩の鍵: 昼は今夜（今日）・夜は exam-night-jobs と同じ晩", () => {
  const at = (s: string) => Date.parse(s);
  assert.equal(upcomingNightKeyOf(at("2026-12-26T01:00:00Z")), "2026-12-26"); // JST 10:00
  assert.equal(upcomingNightKeyOf(at("2026-12-26T12:59:00Z")), "2026-12-26"); // JST 21:59
  assert.equal(upcomingNightKeyOf(at("2026-12-26T14:00:00Z")), "2026-12-26"); // JST 23:00
  assert.equal(upcomingNightKeyOf(at("2026-12-26T17:00:00Z")), "2026-12-26"); // JST 12/27 02:00
  assert.equal(upcomingNightKeyOf(at("2026-12-26T23:30:00Z")), "2026-12-26"); // JST 12/27 08:30
  assert.equal(upcomingNightKeyOf(at("2026-12-27T00:00:00Z")), "2026-12-27"); // JST 12/27 09:00
});

t("夜の回の守り②: DeepSeek だけ（Claude・OpenAI の道は断る・夜の env を被せても Claude の札は残る）", () => {
  assert.deepEqual(solveNightGuardOf({ ...SOLVE_NIGHT_ENV }), { ok: true, why: [] });
  assert.equal(solveNightGuardOf({}).ok, false);
  for (const bad of [{ LLM_TEST_FINAL_CLAUDE: "1" }, { LLM_TEST_ALLOW_CLAUDE: "brain_full" }, { EXAM_OPENAI_SPARE: "on" }, { EXAM_OPENAI_SPARE_PROBLEMS: "q001,q002" }, { EXAM_BRAIN_PROVIDER: "openai" }, { EXAM_WRITER_PROVIDER: "openai" }, { LLM_TEST_MODE: "off" }]) {
    const g = solveNightGuardOf({ ...SOLVE_NIGHT_ENV, ...bad });
    assert.equal(g.ok, false, JSON.stringify(bad)); assert.ok(g.why.length >= 1);
  }
  assert.equal(solveNightGuardOf({ LLM_TEST_FINAL_CLAUDE: "1", ...SOLVE_NIGHT_ENV }).ok, false, "夜の env は Claude の札を消さない＝断る");
  assert.equal(solveNightGuardOf({ ...SOLVE_NIGHT_ENV, LLM_TEST_FINAL_CLAUDE: "0", EXAM_OPENAI_SPARE_PROBLEMS: "-" }).ok, true);
  assert.equal(SOLVE_NIGHT_ENV.LLM_TEST_MODE, "deepseek-all"); assert.equal(SOLVE_NIGHT_ENV.EXAM_OPENAI_SPARE, "off");
});

t("費用の見込み: DeepSeek のブレインの段だけ・OpenAI の目と再生と少ない回は外す・中央と p90・上限の目安", () => {
  const s = (label: string, at: string, usd: number, rows: number, o: Partial<ExamCostSample> = {}): ExamCostSample => ({ label, at, usd, rows, model: "deepseek-all", stage: "brain", brainProfile: null, replayed: 0, ...o });
  const xs = [
    s("a", "2026-12-25T10:00:00Z", 0.6, 20), s("b", "2026-12-25T11:00:00Z", 1.0, 40), s("c", "2026-12-25T12:00:00Z", 0.9, 30),
    s("oa", "2026-12-25T13:00:00Z", 2.0, 10, { brainProfile: "openai-brain-v1" }), s("rp", "2026-12-25T14:00:00Z", 0.1, 30, { replayed: 5 }),
    s("small", "2026-12-25T15:00:00Z", 0.2, 2), s("draft", "2026-12-25T16:00:00Z", 2.0, 20, { stage: "draft" }), s("claude", "2026-12-25T17:00:00Z", 5, 20, { model: "claude" }),
  ];
  const c = costPerTurnOf(xs);
  assert.equal(c.src, "exam"); assert.equal(c.runs, 3); assert.deepEqual(c.labels, ["c", "b", "a"]);
  assert.equal(c.perTurn, 0.03); assert.equal(c.p90, 0.03);
  assert.equal(costPerTurnOf(xs, { take: 1 }).perTurn, 0.03);
  assert.deepEqual(costPerTurnOf([]), { perTurn: null, p90: null, runs: 0, rows: 0, src: "none", labels: [] });
  const e = planCostOf(120, { perTurn: 0.027, p90: 0.034, runs: 3, rows: 90, src: "exam", labels: [] });
  assert.deepEqual(e, { usd: 3.24, hi: 4.08, capUsd: 5.1 });
  assert.deepEqual(planCostOf(0, c), { usd: 0, hi: 0, capUsd: null });
  assert.deepEqual(planCostOf(10, { perTurn: null, p90: null, runs: 0, rows: 0, src: "none", labels: [] }), { usd: null, hi: null, capUsd: null });
  assert.equal(planCostOf(2, { perTurn: 0.01, p90: 0.01, runs: 1, rows: 5, src: "exam", labels: [] }).capUsd, 0.5, "最低 $0.5");
  assert.equal(solveCostOf(Array.from({ length: 19 }, () => ({ usd: 0.02, brain: null }))), null, "この回の行は20行から");
  assert.equal(solveCostOf(Array.from({ length: 20 }, (_, i) => ({ usd: 0.02 + i * 0.001, brain: null })))?.src, "solves");
});

t("幅: Wilson の 95%（prod-yardstick と同じ）・測れない番は n に入れない", () => {
  const y = flagYardOf([true, true, false, null, undefined, true]);
  const w = wilson(3, 4);
  assert.equal(y.n, 4); assert.equal(y.k, 3); assert.equal(y.pct, 75);
  assert.equal(y.lo, Math.round(w.lo * 1000) / 10); assert.equal(y.hi, Math.round(w.hi * 1000) / 10);
  assert.deepEqual(flagYardOf([null, null]), { k: 0, n: 0, pct: null, lo: null, hi: null, halfPt: null });
});

// 数え
const hc = HOLD[0], fc = FIT[0], fc2 = FIT[1];
const tH = turn(hc, 1, "aix:estimate_sheet", { scene: "cost" });
const tF = turn(fc, 2, "aix:estimate_sheet", { scene: "cost" });
const tF2 = turn(fc2, 3, "reply:answer", { scene: "ack" });
const tF3 = turn(FIT[2], 4, "reply:promise", { scene: "ack" });
const tGone = turn(FIT[3], 5, "aix:estimate_sheet");
const R: SolveRow[] = [
  row(tH, { night: "2026-12-26", ref: "r1", brain: AIX("estimate_sheet"), at: "2026-12-26T14:00:00.000Z", usd: 0.03 }),
  row(tH, { night: "2026-12-27", ref: "r2", brain: REPLY, at: "2026-12-27T14:00:00.000Z", usd: 0.03, extra: { group: "fit" } }), // 取っておいた組が悪くなった（行の札は fit と嘘）
  row(tF, { night: "2026-12-26", ref: "r1", brain: AIX("estimate_sheet"), at: "2026-12-26T14:01:00.000Z", usd: 0.02 }),
  row(tF, { night: "2026-12-27", ref: "r2", brain: REPLY, at: "2026-12-27T14:01:00.000Z", usd: 0.02 }), // 当てる組が悪くなった
  row(tF2, { night: "2026-12-26", ref: "r1", brain: NONE, at: "2026-12-26T14:02:00.000Z" }),
  row(tF2, { night: "2026-12-27", ref: "r2", brain: REPLY, at: "2026-12-27T14:02:00.000Z", replyKind: "answer", text: "same_meaning" }), // 良くなった
  row(tF3, { night: "2026-12-27", ref: "r2", brain: null, at: "2026-12-27T14:03:00.000Z" }), // 解けなかった
  row(tGone, { night: "2026-12-26", ref: "r1", brain: AIX("estimate_sheet"), at: "2026-12-26T14:04:00.000Z" }), // 表に無くなった鍵
];
const CAND = new Set([tH, tF, tF2, tF3].map(solveKeyOf));

t("数え: 番ごとの新しい行・解けなかった・表に無い鍵・版・場面・費用", () => {
  const s = solveSummaryOf(R, { nowIso: "2026-12-28T00:00:00.000Z", candKeys: CAND, bad: 2 });
  assert.equal(s.cands, 4); assert.equal(s.solved, 3); assert.equal(s.failed, 1); assert.equal(s.orphan, 1); assert.equal(s.bad, 2); assert.equal(s.rows, 8);
  assert.deepEqual(s.refs, [{ ref: "r2", keys: 3 }]);
  assert.equal(s.items.route.n, 3); assert.equal(s.items.route.k, 1);
  assert.equal(s.items.text.n, 1); assert.equal(s.items.text.k, 1);
  assert.equal(s.byScene.cost.n, 2); assert.equal(s.byScene.ack.n, 1);
  assert.deepEqual(s.nights, { first: "2026-12-26", last: "2026-12-27", count: 2 });
  assert.equal(s.usd.rows, 4); assert.equal(s.usd.total, 0.1);
  const noCand = solveSummaryOf(R, { nowIso: "2026-12-28T00:00:00.000Z" });
  assert.equal(noCand.cands, null); assert.equal(noCand.orphan, 0); assert.equal(noCand.solved, 4);
});

t("取っておいた組⑤: 効き目の見張りには入る・学びに渡す名簿（外れの番・悪くなった番）には入らない・組は行の札でなく会話で決める", () => {
  const s = solveSummaryOf(R, { nowIso: "2026-12-28T00:00:00.000Z", candKeys: CAND });
  assert.deepEqual(s.paired.hold, { both: 1, better: 0, worse: 1 });
  assert.deepEqual(s.paired.fit, { both: 2, better: 1, worse: 1 });
  assert.equal(s.byGroup.hold.route.n, 1); assert.equal(s.byGroup.hold.route.k, 0);
  assert.ok(s.missKeys.includes(solveKeyOf(tF)) && !s.missKeys.includes(solveKeyOf(tH)), "外れの番に取っておいた組を入れない");
  assert.deepEqual(s.worseKeys, [solveKeyOf(tF)], "悪くなった番に取っておいた組を入れない（行の札 group:fit は信じない）");
  assert.deepEqual(learnableRowsOf(R).map((r) => r.conv).includes(hc), false);
  assert.ok(learnableRowsOf(R).some((r) => r.conv === fc));
  // 悪い入力: 取っておいた組の番だけの外れ → 学びの名簿は空
  const onlyHold = solveSummaryOf(R.filter((r) => r.conv === hc), { nowIso: "2026-12-28T00:00:00.000Z" });
  assert.deepEqual(onlyHold.missKeys, []); assert.deepEqual(onlyHold.worseKeys, []);
  assert.equal(onlyHold.byGroup.hold.route.n, 1);
});

t("朝の1行④: 地図の一致（今の表の形・幅・期間・古さ・無い時）", () => {
  const fr = { at: "2026-12-25T13:08:31.564Z", turns: 2179, inScope: 1632, yardstick: { main: { k: 1052, n: 1630, pct: 64.5, lo: 62.2, hi: 66.8, halfPt: 2.3 } }, forecastFields: { forecast_basis: "全部の記録の作り直し（2026-05-30〜2026-12-20・n 1630・幅は Wilson の 95%）。" }, status: { "作り直せる（材料そろう）": 908, "作り直せる（材料の一部が無い）": 722, "対象外:申込以降": 544 } };
  const now = Date.parse("2026-12-26T01:00:00Z");
  const l = routeAgreeMorningLine(fr, now);
  assert.match(l, /^- 全部の記録の地図の一致（full_record:route_agree/);
  assert.ok(l.includes("64.5%（1,630番・95% 62.2〜66.8）"), l);
  assert.ok(l.includes("05-30〜12-20") && l.includes("表 12-25 22:08") && !l.includes("古い"), l);
  assert.ok(routeAgreeMorningLine(fr, Date.parse("2026-12-28T01:00:00Z")).includes("古い"));
  assert.match(routeAgreeMorningLine(null, now), /表が無い/);
  assert.match(routeAgreeMorningLine({ at: fr.at, yardstick: { main: null } }, now), /数が無い/);
  assert.equal(rebuildableOf(fr), 1630);
});

t("朝の1行③: 今のブレインの一致は解いた番がある時だけ・取っておいた組は別の数・解いた道（model）を必ず書く", () => {
  assert.equal(solveMorningLine(null, Date.now()), null);
  assert.equal(solveMorningLine(solveSummaryOf([], { nowIso: "2026-12-28T00:00:00.000Z" }), Date.now()), null);
  const s = solveSummaryOf(R, { nowIso: "2026-12-28T00:00:00.000Z", candKeys: CAND });
  const l = solveMorningLine(s, Date.parse("2026-12-28T01:00:00Z"))!;
  assert.match(l, /^- 全部の記録の一致（今のブレイン・full_record:brain_route/);
  assert.ok(l.includes("返信か AIX か 33.3%（3番") && l.includes("取っておいた組（効き目の見張り）返信か AIX か 0%（1番") && l.includes("解いた番 3/4") && l.includes("解けなかった 1"), l);
  assert.ok(solveMorningLine(s, Date.parse("2026-12-31T01:00:00Z"))!.includes("古い"));
  assert.deepEqual(s.models, [{ model: "不明", keys: 3 }]);
  assert.ok(l.includes("道 不明"), "解いた道の無い行は「不明」と書く（本番の Claude の一致と読み違えない）");
  const sd = solveSummaryOf(R.map((r) => ({ ...r, model: "deepseek-all" })), { nowIso: "2026-12-28T00:00:00.000Z", candKeys: CAND });
  assert.deepEqual(sd.models, [{ model: "deepseek-all", keys: 3 }]);
  assert.ok(solveMorningLine(sd, Date.parse("2026-12-28T01:00:00Z"))!.includes("道 deepseek-all"));
});

t("手元のファイル: 地図の一致は毎朝・今のブレインの一致は数えの表がある時だけ", () => {
  const root = mkdtempSync(join(tmpdir(), "frs-test-"));
  try {
    mkdirSync(join(root, "full-record"), { recursive: true });
    writeFileSync(FULL_RECORD_SUMMARY_FILE(root), JSON.stringify({ at: new Date().toISOString(), yardstick: { main: { k: 5, n: 10, pct: 50, lo: 23.7, hi: 76.3, halfPt: 26.3 } } }));
    assert.equal(fullRecordMorningLines(root, Date.now()).length, 1);
    mkdirSync(join(root, "full-record-solve"), { recursive: true });
    writeFileSync(SOLVE_SUMMARY_FILE(root), JSON.stringify(solveSummaryOf(R, { nowIso: new Date().toISOString(), candKeys: CAND })));
    const ls = fullRecordMorningLines(root, Date.now());
    assert.equal(ls.length, 2); assert.match(ls[1], /今のブレイン/);
    // #1826: 夜の now-button-label の要約がある時だけ1行（古い時は古いと書く）
    const nowMs = Date.parse("2026-12-27T00:00:00.000Z");
    writeFileSync(NOW_BUTTON_SUMMARY_FILE(root), JSON.stringify({ at: "2026-12-26T14:00:00.000Z", morning: "今のボタンで読むと（now-button@1・竹内さんの番 10）: ア 押した 4・イ 2・ウ 1（zenryoku_support 1）・エ 2・迷う 1" }));
    const nb = fullRecordMorningLines(root, nowMs);
    assert.equal(nb.length, 3); assert.match(nb[2], /^- 今のボタンで読むと/); assert.match(nb[2], /10時間前/);
    assert.match(nowButtonMorningLineOf(root, Date.parse("2026-12-31T00:00:00.000Z")) ?? "", /古い（4日前/);
    writeFileSync(NOW_BUTTON_SUMMARY_FILE(root), JSON.stringify({ at: "2026-12-26T14:00:00.000Z" }));
    assert.equal(nowButtonMorningLineOf(root, nowMs), null, "morning の無い要約は出さない");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

t("朝の1枚の配線（構造）: self-improve が4週間の本番の一致の次に出す・doMetrics の中・読めない時も1行", () => {
  const src = readFileSync(join(__dirname, "..", "..", "self-improve.ts"), "utf8");
  assert.match(src, /fullRecordMorningLines\(examCacheRootTm\(\), Date\.now\(\)\)/);
  const push = src.indexOf("...(completionLine ? [completionLine] : []),");
  assert.ok(push > 0 && src.slice(push, push + 200).includes("...fullRecordLines"), "完成の目安の行のすぐ後");
  const def = src.indexOf("let fullRecordLines: string[] = [];");
  assert.ok(def > 0 && def < push, "数えは出す前");
  assert.match(src.slice(def, push), /if \(doMetrics\)[\s\S]*catch \(e\) \{ fullRecordLines = \[/);
});

// ── #1826 今のボタンで読んだ正解（作り物の行だけ）──
t("今のボタンの行: 印のある番だけ鍵に・印なしは飛ばす・崩れた行と一手の形でない行は数える", () => {
  const T = (o: Record<string, unknown>) => JSON.stringify(o);
  const text = [
    T({ conv: "c0000001", at: iso(1), label: "イ", nowAct: "aix:estimate_sheet" }),
    T({ conv: "c0000002", at: iso(2), label: null, status: "記録の外" }),
    T({ conv: "c0000003", at: iso(3), label: "エ", nowAct: "reply:answer" }),
    T({ conv: "c0000004", at: iso(4), label: "ウ", nowAct: "zenryoku_support" }),
    T({ conv: "c0000005", at: iso(5), label: "まちがい", nowAct: "aix:x" }),
    "{崩れた",
    "",
  ].join("\n");
  const r = parseNowButtonLines(text);
  assert.equal(r.by.size, 2);
  assert.equal(r.bad, 3);
  assert.deepEqual(r.by.get(solveKeyOf({ conv: "c0000001", at: iso(1) })), { nowAct: "aix:estimate_sheet", label: "イ" });
});
t("今のボタンの一手: ア・イ・ウ で aix:<ボタン> に変わる番だけ置き換え・元の一手を actOrig に・エ と迷うは変えない", () => {
  const ts = [turn("c0000001", 1, "reply:answer"), turn("c0000002", 2, "reply:promise"), turn("c0000003", 3, "aix:estimate_sheet"), turn("c0000004", 4, "reply:answer"), turn("c0000005", 5, "aix:unknown"), turn("c0000006", 6, "reply:answer")];
  const by = new Map([
    [solveKeyOf(ts[0]), { nowAct: "aix:estimate_sheet", label: "イ" }],
    [solveKeyOf(ts[1]), { nowAct: "aix:zenryoku_support", label: "ウ" }],
    [solveKeyOf(ts[2]), { nowAct: "aix:estimate_sheet", label: "ア" }],
    [solveKeyOf(ts[3]), { nowAct: "reply:answer", label: "迷う" }],
    [solveKeyOf(ts[4]), { nowAct: "aix:meeting_place", label: "ア" }],
  ]);
  const w = withNowButtonActs(ts, by);
  assert.equal(w.changed, 3);
  assert.deepEqual(w.byLabel, { イ: 1, ウ: 1, ア: 1 });
  assert.equal(w.turns[0].act, "aix:estimate_sheet"); assert.equal(w.turns[0].actOrig, "reply:answer");
  assert.equal(w.turns[1].act, "aix:zenryoku_support");
  assert.equal(w.turns[2], ts[2], "同じ一手の番はそのまま（同じ物）");
  assert.equal(w.turns[3].act, "reply:answer"); assert.equal(w.turns[3].actOrig, undefined);
  assert.equal(w.turns[4].act, "aix:meeting_place", "種類の記録が無い押下は文から読んだボタンに");
  assert.equal(w.turns[5], ts[5], "印の無い番はそのまま");
  assert.equal(solveGoldOf(w.turns[0])?.route, "aix");
  assert.equal(solveGoldOf(w.turns[1])?.kind, "zenryoku_support");
  assert.ok(w.turns.every((x) => solveEligible(x)), "置き換えた番も解かせる番の形のまま");
});
t("今のボタンの表のファイル: 無ければ空（at null）・あれば読む", () => {
  const root = mkdtempSync(join(tmpdir(), "frs-nb-"));
  try {
    assert.equal(readNowButtonActs(root).at, null);
    mkdirSync(join(root, "full-record"), { recursive: true });
    writeFileSync(NOW_BUTTON_TURNS_FILE(root), JSON.stringify({ conv: "c0000001", at: iso(1), label: "ウ", nowAct: "aix:guarantor_info" }) + "\n");
    const r = readNowButtonActs(root);
    assert.ok(r.at); assert.equal(r.by.size, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

t("台本の配線（構造）: --plan・--summarize・--collect（#1835 ①・行にする）・--run は3つの手を出して断る・LLM と DB の入口を読まない", () => {
  const src = readFileSync(join(__dirname, "..", "..", "full-record-solve.ts"), "utf8");
  assert.ok(!/from "@supabase|createClient\(|setupLlmTest\(|\bfetch\(|llm-test-harness|anthropic|deepseek-client/.test(src), "LLM・DB の入口（import と呼び出し）が無い");
  const lib = readFileSync(join(__dirname, "..", "full-record-solve.ts"), "utf8");
  assert.ok(!/from "@supabase|createClient\(|setupLlmTest\(|\bfetch\(|llm-test-harness/.test(lib), "部品の側も LLM・DB の入口が無い");
  assert.match(src, /if \(flag\("plan"\)\) plan\(\);/);
  assert.match(src, /else if \(flag\("run"\)\) \{ console\.error\("解く回/);
});

console.log(`\n${pass} ok / ${fail} ng`);
if (fail) process.exit(1);
