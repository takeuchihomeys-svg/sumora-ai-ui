// scripts/lib/__tests__/full-record-solve.test.ts — 全部の記録の物差し 段2〜4（台帳 #1682・統括役の決め 12/26 ①〜⑤）。作り物の番と行だけ・LLM 0・DB 0
//   実行: npx tsx scripts/lib/__tests__/full-record-solve.test.ts
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  FULL_RECORD_SOLVE_VERSION, SOLVE_CAP_DEFAULT, SOLVE_CAP_ENV, SOLVE_CAP_MAX, SOLVE_NIGHT_ENV, SOLVE_SUMMARY_FILE, FULL_RECORD_SUMMARY_FILE,
  agreeOfRow, brainRoutesOf, costPerTurnOf, flagYardOf, fullRecordMorningLines, latestSolvedOf, learnableRowsOf, parseSolveLines, planCostOf,
  routeAgreeMorningLine, solveAgreeOf, solveBrainOf, solveCapOf, solveCostOf, solveCostPickOf, SOLVE_COST_MIN_ROWS, SOLVE_COST_FEW_ROWS, solveEligible, solveGoldOf, solveGroupOf, solveKeyOf, solveMorningLine,
  solveNightGuardOf, solvePlanOf, solveSummaryOf, upcomingNightKeyOf, rebuildableOf, parseNowButtonLines, withNowButtonActs, readNowButtonActs, NOW_BUTTON_TURNS_FILE,
  NOW_BUTTON_SUMMARY_FILE, nowButtonMorningLineOf,
  type ExamCostSample, type SolveRow, type SolveTurnIn,
} from "../full-record-solve";
import {
  SOLVE_DIR, SOLVES_FILE, SOLVE_MEASURE_PROVIDER, SOLVE_NIGHT_ENV_OPENAI, SOLVE_PROVIDERS, readSolveRows, readSolveSummary, rowProviderOf, solveNightEnvOf,
  solvePairLineOf, solvePairOf, solveProviderOf,
} from "../full-record-solve";
import { solveRowMatMissed } from "../full-record-solve"; // 2026-12-27 作業員W2（#1698）: 材料が欠けた答えの行
import { wilson } from "../prod-yardstick";
import { isBothMoves, readFullRecordTurns, FULL_RECORD_TURNS_FILE, solveBothTurnsOf, SOLVE_BOTH_DROP_JA } from "../full-record-solve"; // 2027-01-01 統括役（#2247）: 返信＋AIX の番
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
  // 2027-01-02 作業員W2（統括役「DeepSeek の回の見込みが —・上限が既定 $0.5」・KB 84c4a643）: 行が少なくても過去の試験の実額が無ければ行を使う（少ない印つき）
  const none = { perTurn: null, p90: null, runs: 0, rows: 0, src: "none" as const, labels: [] };
  const exam = { perTurn: 0.05, p90: 0.08, runs: 3, rows: 30, src: "exam" as const, labels: ["a"] };
  const few = Array.from({ length: SOLVE_COST_MIN_ROWS - 1 }, (_, i) => ({ usd: 0.01 + i * 0.001, brain: null }));
  const pk = solveCostPickOf(few, none);
  assert.deepEqual([pk.src, pk.few, pk.rows, pk.perTurn], ["solves", true, SOLVE_COST_MIN_ROWS - 1, 0.019]);
  assert.equal(solveCostPickOf(few, exam), exam, "過去の試験の回があればそちらが先（少ない行より）");
  assert.equal(solveCostPickOf([...few, { usd: 0.5, brain: null }], exam).src, "solves", "20行あれば行が先");
  assert.equal(solveCostPickOf([...few, { usd: 0.5, brain: null }], exam).few, undefined);
  assert.equal(SOLVE_COST_FEW_ROWS, 5);
  assert.equal(solveCostPickOf(few.slice(0, 4), none), none, "少なすぎる行（4行）は使わない");
  assert.equal(solveCostPickOf(few.slice(0, 5), none).src, "solves");
  for (const fn of ["full-record-solve.ts", "full-record-solve-build.ts"]) {
    const src = readFileSync(join(__dirname, "..", "..", fn), "utf8");
    assert.ok(/solveCostPickOf\(/.test(src) && !/solveCostOf\(readSolveRows|solveCostOf\(rows\) \?\?/.test(src), `${fn} は選びの関数を通す`);
  }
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


// ─── 送り先（統括役 12/26 21:5x の B・竹内さんの決め a92080dd）─────────────────────────────
t("送り先の読みと置き場: 既定は DeepSeek（今までの置き場のまま）・OpenAI は別の置き場・知らない値は止める・物差しの送り先は1つ", () => {
  assert.equal(solveProviderOf(""), "deepseek"); assert.equal(solveProviderOf(undefined), "deepseek"); assert.equal(solveProviderOf(" OpenAI "), "openai");
  assert.equal(solveProviderOf("claude"), null, "Claude は送り先にしない"); assert.equal(solveProviderOf("gpt"), null);
  assert.equal(SOLVE_MEASURE_PROVIDER, "openai", "物差しの送り先は OpenAI（統括役 21:5x）");
  assert.deepEqual([...SOLVE_PROVIDERS], ["deepseek", "openai"]);
  const root = join(tmpdir(), "frs-x");
  assert.equal(SOLVE_DIR(root), join(root, "full-record-solve"), "既定の置き場は今まで通り（今の main の読み手が OpenAI の行を読まない）");
  assert.equal(SOLVE_DIR(root, "deepseek"), SOLVE_DIR(root));
  assert.equal(SOLVE_DIR(root, "openai"), join(root, "full-record-solve-openai"));
  assert.notEqual(SOLVES_FILE(root, "openai"), SOLVES_FILE(root)); assert.notEqual(SOLVE_SUMMARY_FILE(root, "openai"), SOLVE_SUMMARY_FILE(root));
  assert.equal(rowProviderOf({}), "deepseek", "札の無い行＝今までの行＝DeepSeek"); assert.equal(rowProviderOf({ provider: "openai" }), "openai"); assert.equal(rowProviderOf(null), "deepseek");
});

t("夜の回の守り（送り先ごと）: DeepSeek の回は OpenAI の札と EXAM_PROVIDER_AUTO=on を断る・OpenAI の回はブレインも書き手も OpenAI で余りの関所 on の時だけ・Claude はどちらも断る", () => {
  assert.equal(SOLVE_NIGHT_ENV.EXAM_PROVIDER_AUTO, "off", "DeepSeek の回は回の頭で替わらない");
  assert.ok(!("EXAM_BRAIN_PROVIDER" in SOLVE_NIGHT_ENV) && !("EXAM_WRITER_PROVIDER" in SOLVE_NIGHT_ENV));
  assert.deepEqual(solveNightGuardOf({ ...SOLVE_NIGHT_ENV }, "deepseek"), { ok: true, why: [] });
  assert.equal(solveNightGuardOf({ ...SOLVE_NIGHT_ENV, EXAM_PROVIDER_AUTO: "on" }).ok, false, "係の env の on が残ると OpenAI に替わり得る＝断る");
  assert.equal(solveNightGuardOf({ ...SOLVE_NIGHT_ENV, EXAM_PROVIDER_AUTO: "shadow" }).ok, true, "数えるだけは替えない＝通る");
  assert.equal(solveNightGuardOf({ ...SOLVE_NIGHT_ENV_OPENAI }, "deepseek").ok, false, "OpenAI の env を DeepSeek の回に使わない");
  assert.deepEqual(solveNightEnvOf("openai"), SOLVE_NIGHT_ENV_OPENAI); assert.deepEqual(solveNightEnvOf("deepseek"), SOLVE_NIGHT_ENV);
  for (const k of ["LLM_TEST_MODE", "EXAM_OPENAI_SPARE"]) assert.equal(SOLVE_NIGHT_ENV_OPENAI[k], SOLVE_NIGHT_ENV[k], k);
  assert.equal(SOLVE_NIGHT_ENV_OPENAI.EXAM_BRAIN_PROVIDER, "openai"); assert.equal(SOLVE_NIGHT_ENV_OPENAI.EXAM_WRITER_PROVIDER, "openai"); assert.equal(SOLVE_NIGHT_ENV_OPENAI.EXAM_PROVIDER_AUTO, "on");
  assert.deepEqual(solveNightGuardOf({ ...SOLVE_NIGHT_ENV_OPENAI }, "openai"), { ok: true, why: [] });
  assert.equal(solveNightGuardOf({ ...SOLVE_NIGHT_ENV }, "openai").ok, false, "DeepSeek の env を OpenAI の回に使わない");
  // 悪い入力: 片方だけ OpenAI・余りの関所なし・Claude の札・問題ごとの OpenAI の名簿
  for (const bad of [{ EXAM_WRITER_PROVIDER: "" }, { EXAM_BRAIN_PROVIDER: "deepseek" }, { EXAM_PROVIDER_AUTO: "shadow" }, { EXAM_PROVIDER_AUTO: "off" }, { LLM_TEST_FINAL_CLAUDE: "1" }, { LLM_TEST_ALLOW_CLAUDE: "brain_full" }, { EXAM_OPENAI_SPARE: "on" }, { EXAM_OPENAI_SPARE_PROBLEMS: "q001" }, { LLM_TEST_MODE: "off" }]) {
    const g = solveNightGuardOf({ ...SOLVE_NIGHT_ENV_OPENAI, ...bad }, "openai");
    assert.equal(g.ok, false, JSON.stringify(bad)); assert.ok(g.why.length >= 1);
  }
  assert.equal(solveNightGuardOf({ LLM_TEST_FINAL_CLAUDE: "1", ...SOLVE_NIGHT_ENV_OPENAI }, "openai").ok, false, "OpenAI の env を被せても Claude の札は残る＝断る");
});

t("費用の見込み（送り先ごと）: OpenAI はブレインの OpenAI の版がある回だけ・DeepSeek の回と混ぜない", () => {
  const s = (label: string, at: string, usd: number, rows: number, o: Partial<ExamCostSample> = {}): ExamCostSample => ({ label, at, usd, rows, model: "deepseek-all", stage: "brain", brainProfile: null, replayed: 0, ...o });
  const xs = [
    s("a", "2026-12-25T10:00:00Z", 0.6, 20), s("oa", "2026-12-25T13:00:00Z", 2.0, 10, { brainProfile: "brain_fresh@v3" }), s("oa2", "2026-12-25T14:00:00Z", 1.2, 10, { brainProfile: "brain_fresh@v3" }),
    s("oa-small", "2026-12-25T15:00:00Z", 0.5, 2, { brainProfile: "brain_fresh@v3" }), s("oa-draft", "2026-12-25T16:00:00Z", 3, 10, { brainProfile: "brain_fresh@v3", stage: "draft" }),
    s("oa-claude", "2026-12-25T17:00:00Z", 9, 10, { brainProfile: "brain_fresh@v3", model: "claude（本番のブレイン）" }),
  ];
  const o = costPerTurnOf(xs, { provider: "openai" });
  assert.deepEqual(o.labels, ["oa2", "oa"]); assert.equal(o.runs, 2); assert.equal(o.perTurn, 0.2); assert.equal(o.p90, 0.2);
  const d = costPerTurnOf(xs, { provider: "deepseek" });
  assert.deepEqual(d.labels, ["a"], "DeepSeek の見込みに OpenAI の回を入れない");
  assert.deepEqual(costPerTurnOf(xs), d, "既定は DeepSeek（今まで通り）");
});

const oaRow = (r: SolveRow, extra: Record<string, unknown> = {}): SolveRow => ({ ...r, provider: "openai", model: "openai:brain_fresh@v3", ...extra } as SolveRow);
t("数え（送り先ごと）: 札の違う行は1つの数に混ぜない（外した数を出す）・送り先を要約に書く・朝の1行に物差しか比べかを書く", () => {
  const mixed = [...R, ...R.map((r) => oaRow(r))];
  const d = solveSummaryOf(mixed, { nowIso: "2026-12-28T00:00:00.000Z", candKeys: CAND });
  const d0 = solveSummaryOf(R, { nowIso: "2026-12-28T00:00:00.000Z", candKeys: CAND });
  assert.equal(d.provider, "deepseek"); assert.equal(d.otherProvider, R.length);
  assert.deepEqual({ ...d, otherProvider: 0 }, { ...d0, otherProvider: 0 }, "DeepSeek の数は OpenAI の行があっても同じ");
  const o = solveSummaryOf(mixed, { nowIso: "2026-12-28T00:00:00.000Z", candKeys: CAND, provider: "openai" });
  assert.equal(o.provider, "openai"); assert.equal(o.otherProvider, R.length); assert.equal(o.solved, d0.solved);
  assert.deepEqual(o.models, [{ model: "openai:brain_fresh@v3", keys: d0.solved }]);
  const lo = solveMorningLine(o, Date.parse("2026-12-28T01:00:00Z"))!, ld = solveMorningLine(d, Date.parse("2026-12-28T01:00:00Z"))!;
  assert.match(lo, /^- 全部の記録の一致（今のブレイン・full_record:brain_route・送り先 OpenAI＝物差し・/);
  assert.match(ld, /^- 全部の記録の一致（今のブレイン・full_record:brain_route・送り先 DeepSeek＝比べ・/);
  assert.match(solveMorningLine(solveSummaryOf(R, { nowIso: "2026-12-28T00:00:00.000Z" }) as never, Date.now()) ?? "", /送り先 DeepSeek/);
  const noProv = { ...d0 } as Record<string, unknown>; delete noProv.provider;
  assert.match(solveMorningLine(noProv as never, Date.now()) ?? "", /送り先 DeepSeek＝比べ/, "送り先の無い今までの要約は DeepSeek と読む");
  assert.equal(solveSummaryOf(R.map((r) => oaRow(r)), { nowIso: "2026-12-28T00:00:00.000Z", provider: "deepseek" }).solved, 0, "悪い入力: OpenAI の行だけを DeepSeek で数えると0（混ぜない）");
});

t("行の読み: 知らない送り先の札の行は使わない（混ぜない）", () => {
  const ok = JSON.stringify(R[0]), oa = JSON.stringify(oaRow(R[0])), bad = JSON.stringify({ ...R[0], provider: "claude" });
  const r = parseSolveLines([ok, oa, bad].join("\n"));
  assert.equal(r.rows.length, 2); assert.equal(r.bad, 1);
  assert.deepEqual(r.rows.map(rowProviderOf), ["deepseek", "openai"]);
});

t("同じ番の送り先の比べ: 両方が解いた番だけ・竹内さんとの一致（送り先ごと）と2つの答えが同じか・札の違う行は外す・1つの数に混ぜない", () => {
  const ds = [
    row(tF, { night: "2026-12-26", ref: "r1", brain: AIX("estimate_sheet") }), row(tF2, { night: "2026-12-26", ref: "r1", brain: REPLY, replyKind: "answer" }),
    row(tH, { night: "2026-12-26", ref: "r1", brain: AIX("estimate_sheet") }), row(tF3, { night: "2026-12-26", ref: "r1", brain: null }),
  ];
  const oa = [
    oaRow(row(tF, { night: "2026-12-26", ref: "r1", brain: AIX("viewing_invite") })), oaRow(row(tF2, { night: "2026-12-26", ref: "r1", brain: REPLY, replyKind: "answer" })),
    oaRow(row(tF3, { night: "2026-12-26", ref: "r1", brain: PROMISE })), // DeepSeek が解けなかった番＝比べに入れない
    row(tH, { night: "2026-12-26", ref: "r1", brain: REPLY }), // 札が DeepSeek の行が OpenAI の置き場に来た＝外す
  ];
  const p = solvePairOf(ds, oa);
  assert.equal(p.n, 2); assert.deepEqual(p.keys, [solveKeyOf(tF), solveKeyOf(tF2)].sort());
  assert.deepEqual([p.deepseek.route.k, p.deepseek.route.n], [2, 2]); assert.deepEqual([p.openai.route.k, p.openai.route.n], [2, 2]);
  assert.deepEqual([p.deepseek.kind.k, p.deepseek.kind.n], [2, 2], "見積の番は種類も当たり・返信の番は型が同じで当たり");
  assert.deepEqual([p.openai.kind.k, p.openai.kind.n], [1, 2], "OpenAI は見積の番で内覧の種類＝外れ");
  assert.deepEqual([p.sameRoute.k, p.sameRoute.n], [2, 2]); assert.deepEqual([p.sameKind.k, p.sameKind.n], [0, 1], "AIX の種類は竹内さんが AIX の番だけで比べる");
  const l = solvePairLineOf(p)!;
  assert.match(l, /^- 全部の記録の送り先の比べ（同じ番 2・/); assert.ok(l.includes("DeepSeek 100%（2/2）") && l.includes("OpenAI 50%（1/2）") && l.includes("物差しは OpenAI"), l);
  assert.equal(solvePairLineOf(solvePairOf(ds, [])), null, "片方だけなら出さない");
  assert.equal(solvePairOf(oa, ds).n, 0, "悪い入力: 置き場を取り違えて渡すと札で外れて0（混ぜた比べを作らない）");
});

t("手元のファイル（送り先ごと）: 要約は送り先の置き場から・札の違う要約は読まない・朝は物差しの送り先が先で比べの1行も", () => {
  const root = mkdtempSync(join(tmpdir(), "frs-prov-"));
  try {
    mkdirSync(join(root, "full-record"), { recursive: true });
    writeFileSync(FULL_RECORD_SUMMARY_FILE(root), JSON.stringify({ at: new Date().toISOString(), yardstick: { main: { k: 5, n: 10, pct: 50, lo: 23.7, hi: 76.3, halfPt: 26.3 } } }));
    mkdirSync(SOLVE_DIR(root), { recursive: true }); mkdirSync(SOLVE_DIR(root, "openai"), { recursive: true });
    const nowIso = new Date().toISOString();
    writeFileSync(SOLVE_SUMMARY_FILE(root), JSON.stringify(solveSummaryOf(R, { nowIso, candKeys: CAND })));
    assert.equal(readSolveSummary(root, "openai"), null, "OpenAI の要約が無い時は null（DeepSeek の要約を代わりに読まない）");
    assert.equal(fullRecordMorningLines(root, Date.now()).length, 2);
    // 悪い入力: DeepSeek の要約が OpenAI の置き場に置かれた＝読まない
    writeFileSync(SOLVE_SUMMARY_FILE(root, "openai"), JSON.stringify(solveSummaryOf(R, { nowIso, candKeys: CAND })));
    assert.equal(readSolveSummary(root, "openai"), null, "札の違う要約は読まない");
    const OA = R.map((r) => oaRow(r));
    writeFileSync(SOLVE_SUMMARY_FILE(root, "openai"), JSON.stringify(solveSummaryOf(OA, { nowIso, candKeys: CAND, provider: "openai" })));
    assert.equal(readSolveSummary(root, "openai")?.provider, "openai");
    writeFileSync(SOLVES_FILE(root), R.map((r) => JSON.stringify(r)).join("\n") + "\n");
    writeFileSync(SOLVES_FILE(root, "openai"), OA.map((r) => JSON.stringify(r)).join("\n") + "\n");
    assert.equal(readSolveRows(root, "openai").rows.length, OA.length); assert.equal(readSolveRows(root).rows.length, R.length);
    const ls = fullRecordMorningLines(root, Date.now());
    assert.equal(ls.length, 4, ls.join("\n"));
    assert.match(ls[1], /送り先 OpenAI＝物差し/); assert.match(ls[2], /送り先 DeepSeek＝比べ/); assert.match(ls[3], /^- 全部の記録の送り先の比べ（同じ番 4・/, "解けた番 4（解けなかった1番は入れない・表から消えた鍵も行の番として比べる）");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

t("流れの点検の配線（構造）: 竹内さんとの一致の窓の見込みは物差しの送り先の要約だけを読む（1つ・ほかの送り先を混ぜない）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.match(src, /solveFlowOf\(readSolveSummary\(root, SOLVE_MEASURE_PROVIDER\)\)/);
  assert.ok(!/readSolveSummary\(root\)/.test(src), "送り先を書かない読みが残っていない");
  const cli = readFileSync(join(__dirname, "..", "..", "full-record-solve.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(!/readSolveRows\(root\)|readSolveSummary\(root\)|SOLVES_FILE\(root\)|SOLVE_SUMMARY_FILE\(root\)|SOLVE_DIR\(root\)/.test(cli), "入口の台本は全部の置き場を送り先つきで読む・書く");
  assert.match(cli, /providerOrNull === null\)[^\n]*process\.exitCode = 2/, "知らない送り先は止める");
});

// 2026-12-27 作業員W2（#1698・#1835・統括役 08:1x の承認「欠けた行に印を付け、一致・解けなかった・比べ・送り先のどれにも数えない。--plan では解いていない扱いにする」）
t("材料が欠けた答えの行（matMiss）: 一致・解けなかった・前の版との比べに数えない・同じ番の前の欠けていない行があればそれ・費用は数える・朝の1行に欠けた数", () => {
  const a = turn(FIT[0], 1, "aix:estimate_sheet"), b = turn(FIT[1], 2, "reply:answer"), c = turn(FIT[2], 3, "aix:estimate_sheet");
  const rows = [
    row(a, { night: "2026-12-25", ref: "r0", brain: AIX("estimate_sheet"), usd: 0.1 }), // 前の版の欠けていない当たり
    row(a, { night: "2026-12-26", ref: "r1", brain: REPLY, usd: 0.1, extra: { matMiss: 3 } }), // 今の版は欠けた外れ＝数えない
    row(b, { night: "2026-12-26", ref: "r1", brain: REPLY, usd: 0.1, extra: { matMiss: 5 } }), // 欠けた答えだけの番
    row(c, { night: "2026-12-26", ref: "r1", brain: AIX("estimate_sheet"), usd: 0.1, extra: { matMiss: 0 } }), // 記録があって欠けなし
  ];
  assert.equal(solveRowMatMissed(rows[1]), true); assert.equal(solveRowMatMissed(rows[3]), false); assert.equal(solveRowMatMissed(rows[0]), false, "欄の無い今までの行は欠けていない扱い");
  for (const x of [{ matMiss: "x" }, { matMiss: -2 }, { matMiss: null }, null, undefined]) assert.equal(solveRowMatMissed(x), false, JSON.stringify(x));
  const latest = latestSolvedOf(rows);
  assert.equal(latest.get(solveKeyOf(a))?.ref, "r0", "欠けた今の答えでなく前の欠けていない答え");
  assert.equal(latest.has(solveKeyOf(b)), false); assert.equal(latest.get(solveKeyOf(c))?.ref, "r1");
  const s = solveSummaryOf(rows, { nowIso: "2026-12-27T00:00:00.000Z" });
  assert.equal(s.solved, 2); assert.equal(s.failed, 0, "欠けた答えは解けなかったに入れない"); assert.deepEqual(s.matMiss, { keys: 1, rows: 2, composeOnly: 0 });
  assert.equal(s.items.route.n, 2); assert.equal(s.items.route.k, 2);
  assert.equal(s.paired.fit.both, 0, "前の版との比べは欠けた答えと比べない");
  assert.equal(s.usd.total, 0.4, "費用は欠けた行も数える（払った額）");
  const NOWMS = Date.parse("2026-12-27T00:00:00Z");
  assert.match(solveMorningLine(s, NOWMS)!, /解いた番 2\/—（最後 2026-12-26 の晩・版 2・道 不明・材料が欠けて数えない 1（#1698・次の晩に選び直す））$/);
  // 全部が欠けた答え＝数えられる番 0（0% と書かない・欠けた数は出す）
  const all = solveSummaryOf([rows[2]], { nowIso: "2026-12-27T00:00:00.000Z" });
  assert.equal(all.solved, 0); assert.equal(all.failed, 0); assert.deepEqual(all.matMiss, { keys: 1, rows: 1, composeOnly: 0 });
  assert.match(solveMorningLine(all, NOWMS)!, /: 数えられる番 0（最後 2026-12-26 の晩・材料が欠けて数えない 1（#1698・次の晩に選び直す））$/);
  // 12/27 より前の要約（欄が無い）と、解いた番も欠けた番も無い要約は今まで通り
  assert.doesNotMatch(solveMorningLine({ ...s, matMiss: undefined }, NOWMS)!, /材料が欠けて/);
  assert.equal(solveMorningLine(solveSummaryOf([], { nowIso: "2026-12-27T00:00:00.000Z" }), NOWMS), null);
  // 欠けた答えで解けなかった行（brain null）は解けなかった（欠けの数に入れない）
  const failedMiss = solveSummaryOf([row(b, { night: "2026-12-26", ref: "r1", brain: null, extra: { matMiss: 2 } })], { nowIso: "2026-12-27T00:00:00.000Z" });
  assert.equal(failedMiss.failed, 1); assert.deepEqual(failedMiss.matMiss, { keys: 0, rows: 0, composeOnly: 0 });
});
t("材料が欠けた答えの行（--plan）: 解いていない番として次の晩に選び直す・前の版の欠けていない行はほかの版で解いた番のまま・今夜の行は選ばない（2回払わない）", () => {
  const a = turn(FIT[0], 1, "aix:estimate_sheet"), b = turn(FIT[1], 2, "reply:answer"), c = turn(FIT[2], 3, "aix:estimate_sheet");
  const rows = [
    row(a, { night: "2026-12-25", ref: "r0", brain: AIX("estimate_sheet") }),
    row(a, { night: "2026-12-26", ref: "r1", brain: REPLY, extra: { matMiss: 3 } }),
    row(b, { night: "2026-12-26", ref: "r1", brain: REPLY, extra: { matMiss: 5 } }),
    row(c, { night: "2026-12-26", ref: "r1", brain: AIX("estimate_sheet"), extra: { matMiss: 0 } }),
  ];
  const next = solvePlanOf([a, b, c], rows, { cap: 10, ref: "r1", night: "2026-12-27" });
  const whyOf = new Map(next.picks.map((p) => [p.key, p.why] as const));
  assert.equal(whyOf.get(solveKeyOf(b)), "new", "欠けた答えだけの番＝まだ解いていない番");
  assert.equal(whyOf.get(solveKeyOf(a)), "other_ref", "前の版の欠けていない答えがある番＝ほかの版で解いた番（今の版の欠けた答えは数えない）");
  assert.equal(whyOf.get(solveKeyOf(c)), "again");
  assert.equal(next.picks.length, 3);
  // 上限 1 なら欠けた答えだけの番が先
  assert.deepEqual(solvePlanOf([a, b, c], rows, { cap: 1, ref: "r1", night: "2026-12-27" }).picks.map((p) => p.key), [solveKeyOf(b)]);
  // 欠けた答えの晩（今夜）には選ばない
  const tonight = solvePlanOf([a, b, c], rows, { cap: 10, ref: "r1", night: "2026-12-26" });
  assert.equal(tonight.picks.length, 0); assert.equal(tonight.doneTonight, 3);
});
t("材料が欠けた答えの行（送り先の比べ）: どちらかが欠けた答えだけの番は比べない", () => {
  const a = turn(FIT[0], 1, "aix:estimate_sheet"), b = turn(FIT[1], 2, "reply:answer");
  const ds = [row(a, { night: "2026-12-26", ref: "r1", brain: AIX("estimate_sheet"), extra: { provider: "deepseek" } }), row(b, { night: "2026-12-26", ref: "r1", brain: REPLY, extra: { provider: "deepseek" } })];
  const oa = [row(a, { night: "2026-12-26", ref: "r1", brain: AIX("estimate_sheet"), extra: { provider: "openai", matMiss: 0 } }), row(b, { night: "2026-12-26", ref: "r1", brain: REPLY, extra: { provider: "openai", matMiss: 3 } })];
  const p = solvePairOf(ds, oa);
  assert.equal(p.n, 1); assert.deepEqual(p.keys, [solveKeyOf(a)]);
  const dsMiss = solvePairOf(ds.map((r) => ({ ...r, matMiss: 2 })), oa);
  assert.equal(dsMiss.n, 0, "DeepSeek の側が欠けても比べない");
});

// ── 2027-01-01 統括役（台帳 #2247・KB 6947f240）: 返信＋AIX の番だけを選ぶ（--both）・答案に組を残す ──
t("isBothMoves: 返信の送信と AIX の押しが両方 1 以上の番だけ", () => {
  assert.equal(isBothMoves({ sent_line: 1, pressed_aix: 2 }), true);
  assert.equal(isBothMoves({ sent_line: 0, pressed_aix: 2 }), false);
  assert.equal(isBothMoves({ sent_line: 3, pressed_aix: 0 }), false);
  assert.equal(isBothMoves(null), false);
  assert.equal(isBothMoves({ sent_line: "2", pressed_aix: "1" }), true);
});
t("readFullRecordTurns: moves から both の印だけを残す（本文も moves も持たない）", () => {
  const root = mkdtempSync(join(tmpdir(), "frs-both-"));
  try {
    const f = FULL_RECORD_TURNS_FILE(root);
    mkdirSync(join(f, ".."), { recursive: true });
    writeFileSync(f, [
      JSON.stringify({ conv: "aaaaaaaa", at: "2026-09-01T00:00:00Z", scope: "in", moves: { sent_line: 1, pressed_aix: 1 } }),
      JSON.stringify({ conv: "bbbbbbbb", at: "2026-09-02T00:00:00Z", scope: "in", moves: { sent_line: 0, pressed_aix: 1 } }),
      JSON.stringify({ conv: "cccccccc", at: "2026-09-03T00:00:00Z", scope: "in", joined: "followup", moves: { sent_line: 1, pressed_aix: 1 } }),
    ].join("\n"));
    const { turns } = readFullRecordTurns(root);
    assert.deepEqual(turns.map((x) => [x.conv, x.both === true]), [["aaaaaaaa", true], ["bbbbbbbb", false], ["cccccccc", true]]);
    assert.ok(turns.every((x) => !("moves" in x)));
    assert.deepEqual(turns.map((x) => x.joined ?? null), [null, null, "followup"], "切れの始まりを持つ（無い古い表は欄なし）");
    assert.ok(!("joined" in turns[0]));
  } finally { rmSync(root, { recursive: true, force: true }); }
});
// 2027-01-02 作業員W2（#2247・統括役の答え イ）: --plan --both から送信の直前がお客様の通でない番（追客・他の人の後の切れ）を外す
t("--both の番: 返信＋AIX の番のうち追客・他の人の後の切れを外す・first と切れの印の無い番は残す（印なしは数える）・--both-followup で外さない・入力を書き換えない", () => {
  const T = (conv: string, both: boolean, joined?: string | null) => ({ conv, at: "2026-09-01T00:00:00Z", scope: "in", ...(both ? { both: true } : {}), ...(joined !== undefined ? { joined } : {}) });
  const xs = [T("a1", true, "first"), T("a2", true, "followup"), T("a3", true, "after_other"), T("a4", true), T("a5", false, "first"), T("a6", true, "followup"), T("a7", true, "weird")];
  const before = JSON.stringify(xs);
  const r = solveBothTurnsOf(xs);
  assert.deepEqual(r.turns.map((x) => x.conv), ["a1", "a4", "a7"]);
  assert.deepEqual([r.both, r.dropped, r.noJoined], [6, { followup: 2, after_other: 1 }, 2]);
  const k = solveBothTurnsOf(xs, { keepFollowup: true });
  assert.deepEqual(k.turns.map((x) => x.conv), ["a1", "a2", "a3", "a4", "a6", "a7"]);
  assert.deepEqual(k.dropped, { followup: 0, after_other: 0 });
  assert.equal(JSON.stringify(xs), before);
  assert.ok(SOLVE_BOTH_DROP_JA.includes("送信の直前がお客様の通でない"));
});
t("つなぎ: --plan --both で返信＋AIX の番だけ（追客・他の人の後の切れは外す）・brain-exam の答案に組（two_message_plan_digest）と統括の順番を残す", () => {
  const plan = readFileSync(join(__dirname, "..", "..", "full-record-solve.ts"), "utf8");
  assert.ok(plan.includes(`const bt = bothOnly ? solveBothTurnsOf(nbT.turns, { keepFollowup: flag("both-followup") }) : null;`) && plan.includes("const turns = bt ? bt.turns : nbT.turns;"), "--both は外す口を通す");
  assert.ok(plan.includes("SOLVE_BOTH_DROP_JA") && /bothPick: \{ turns: bt\.turns\.length, both: bt\.both, dropped: bt\.dropped/.test(plan), "外した数を訳つきで出し、計画の写しにも残す");
  const be = readFileSync(join(__dirname, "..", "..", "brain-exam.ts"), "utf8");
  const keys = be.match(/const TRACE_KEYS = \[([^\]]*)\]/);
  assert.ok(keys && /"two_message_plan_digest"/.test(keys[1]) && /"conductor_order"/.test(keys[1]), "TRACE_KEYS に組と順番");
});

console.log(`\n${pass} ok / ${fail} ng`);
if (fail) process.exit(1);
