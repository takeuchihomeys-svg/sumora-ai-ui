// 台帳 #2225（2027-01-01 作業員W2）: 竹内さんの全部の番を試験の正解に分けたか（scripts/lib/exam-takeuchi-coverage.ts）と、その台本のつなぎの試験。
//   会話・本文は使わない（id は作った番号・場面は作った名）。実行: npx tsx scripts/lib/__tests__/exam-takeuchi-coverage.test.ts（偽の DB の env で）
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  capByThinScene, isClassified, isTakeuchiWindowKey, missNightLoadOf, nightOkJst, recordReachOf, RECORD_TURN_WINDOW_MS, rollWindowsOnly, TAKEUCHI_WINDOW_CAP,
  TAKEUCHI_WINDOW_SUFFIX, tableSceneCountsOf, takeuchiCoverageOf, takeuchiFreshDaysOf, takeuchiOutcomeOf, takeuchiQualityRows, takeuchiWindowRecOf,
  watchLabelOf, watchWriterOf, WRITER_SEND_WINDOW_MIN, writerSendWindowOf,
} from "../exam-takeuchi-coverage";
import { rollWindowOf } from "../realmiss-table";
import { latestNightPlanOf } from "../../realmiss-table-build";

let n = 0;
const eq = <T>(a: T, b: T, m: string) => { assert.deepEqual(a, b, m); n++; };
const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };

// ── 書き手 ─────────────────────────────
eq([watchLabelOf({ staff_writer: "takeuchi" }), watchLabelOf({ staff_writer: "employee" }), watchLabelOf({ staff_writer: "unknown" }), watchLabelOf(null), watchLabelOf("x")], ["takeuchi", "employee", null, null, null], "見張りの札は takeuchi／employee だけ");
const sure = (w: string, at = "2026-08-02T01:00:00Z") => ({ id: "m1234567890", created_at: at, staff_writer: w, staff_writer_confidence: "sure" });
eq(watchWriterOf({ staff_writer: "takeuchi" }, [sure("employee")]), { writer: "takeuchi", how: "watch" }, "札が先（messages は見ない）");
eq(watchWriterOf({ staff_writer: "employee" }), { writer: "employee", how: "watch" }, "札の従業員");
eq(watchWriterOf({}, undefined), { writer: "unknown", how: "no_turn" }, "引いていない番は分からない");
eq(watchWriterOf({}, [sure("takeuchi")]), { writer: "takeuchi", how: "msg" }, "札が無ければ messages の sure");
eq(watchWriterOf({}, [sure("takeuchi", "2026-08-02T02:00:00Z"), sure("employee", "2026-08-02T01:00:00Z")]), { writer: "employee", how: "msg" }, "窓の中の最初の送信の書き手");
eq(watchWriterOf({}, [{ ...sure("takeuchi"), staff_writer_confidence: "guess" }]), { writer: "unknown", how: "msg:unsure" }, "sure でない送信は分からない");
eq(watchWriterOf({}, []), { writer: "unknown", how: "msg:none" }, "送信が無い");
eq(watchWriterOf({}, null), { writer: "unknown", how: "lookup_failed" }, "読みの誤り");
const sw = writerSendWindowOf({ conversation_id: "c1", customer_turn_at: "2026-08-01T00:00:00Z", customer_last_at: "2026-08-01T00:10:00Z" });
eq(sw, { conv: "c1", from: "2026-08-01T00:10:00.000Z", to: new Date(Date.parse("2026-08-01T00:10:00Z") + WRITER_SEND_WINDOW_MIN * 60_000).toISOString() }, "窓はお客様の番の最後から48時間");
eq([WRITER_SEND_WINDOW_MIN, writerSendWindowOf({ conversation_id: "", customer_turn_at: "2026-08-01T00:00:00Z" }), writerSendWindowOf({ conversation_id: "c", customer_turn_at: "x" })], [2880, null, null], "会話か時刻が無ければ窓なし");

// ── 上限と薄い場面 ─────────────────────
const it = (scene: string, i: number) => ({ scene, i });
const xs = [it("A", 1), it("A", 2), it("A", 3), it("B", 4), it("C", 5), it("C", 6)];
const c1 = capByThinScene(xs, 4, { A: 10, B: 0, C: 3 });
eq(c1.kept.map((x) => x.i), [4, 5, 1, 6], "薄い場面（B→C→A）から1つずつ回す・場面の中は来た順");
eq(c1.held.map((x) => x.i), [2, 3], "上限の外は held（来た順）");
eq(capByThinScene(xs, 99).kept.length + capByThinScene(xs, 99).held.length, 6, "上限が大きければ全部取る");
eq(capByThinScene(xs, 0).kept, [], "上限 0 は1つも取らない");
eq(capByThinScene(xs, 3, {}).kept.map((x) => x.i), [1, 4, 5], "同じ数の場面は名前の順");
eq(TAKEUCHI_WINDOW_CAP, 60, "1窓の上限は 60（問1 ア）");

// ── 行き先 ─────────────────────────────
eq(takeuchiOutcomeOf({ clsSkip: "申込以降" }), "skip:申込以降", "数えない番は訳付きの外し");
eq(takeuchiOutcomeOf({ clsSkip: " ", missSkip: "道だけでは見えない", kind: "miss" }), "skip:道だけでは見えない", "空の訳は訳にしない・作りの外しが先");
eq(takeuchiOutcomeOf({ guardSkip: "一手なし" }), "skip:一手なし", "守りの作りの外し");
eq(takeuchiOutcomeOf({ buildSkip: "申込の門", kind: "miss" }), "skip:作れない（申込の門）", "作れない番も訳付きで外した");
eq(takeuchiOutcomeOf({ kind: "miss", held: true }), "held", "上限で次の晩へ");
eq(takeuchiOutcomeOf({ kind: "miss" }), "problem", "外れの問題");
eq(takeuchiOutcomeOf({ kind: "guard" }), "guard", "守り");
eq(takeuchiOutcomeOf({}), "unpicked", "守りに選ばなかった合っていた番");
eq(["problem", "guard", "skip:x", "skip:", "skip: ", "held", "unpicked", "", null].map(isClassified), [true, true, true, false, false, false, false, false, false], "分けた＝問題・守り・訳付きの外しだけ（問2 ア）");
const rec = takeuchiWindowRecOf([{ id: 30, scene: null, outcome: "held", how: "msg" }, { id: 10, scene: "物件を送る", outcome: "problem", how: "watch" }, { id: 20, scene: "条件", outcome: "skip:申込以降", how: "watch" }]);
eq(rec, { turns: 3, how: { watch: 2, msg: 1 }, rows: { "10": "problem", "20": "skip:申込以降", "30": "held" }, scenes: { "10": "物件を送る", "20": "条件", "30": "場面なし" } }, "窓の記録（id の順・場面の無い番は場面なし）");

// ── coverage ───────────────────────────
const W1 = { until: "2026-08-31", takeuchi: takeuchiWindowRecOf([
  { id: 1, scene: "物件を送る", outcome: "problem", how: "watch" }, { id: 2, scene: "物件を送る", outcome: "held", how: "watch" },
  { id: 3, scene: "条件", outcome: "unpicked", how: "watch" }, { id: 4, scene: "条件", outcome: "skip:申込以降", how: "watch" }, { id: 9, scene: "条件", outcome: "guard", how: "msg" },
]) };
const W2 = { until: "2026-12-19", rows: [{ watch: 5, kind: "miss", scene: "検討中", writer: "takeuchi" }, { watch: 6, kind: "guard", scene: "検討中", writer: "employee" }] };
const W3 = { until: "2026-09-30", takeuchi: takeuchiWindowRecOf([{ id: 2, scene: "物件を送る", outcome: "problem", how: "watch" }]) };
const labeled = [1, 2, 3, 4, 5, 7].map((id) => ({ id, scene: id === 5 ? "検討中" : id === 7 ? "検討中" : id <= 2 ? "物件を送る" : "条件" }));
const cov = takeuchiCoverageOf({ labeled, windows: [W1, W2] });
eq(cov.all, { turns: 7, classified: 4, pct: 57.1, held: 1, unpicked: 1, unseen: 1 }, "分母＝札の番6＋窓が messages で決めた番1・分子＝問題・守り・訳付きの外し（held・unpicked・無い番は分けていない）");
eq(cov.byScene["検討中"], { turns: 2, classified: 1, pct: 50, held: 0, unpicked: 0, unseen: 1 }, "前からの窓の書き手が竹内さんの行も数える・従業員の行は数えない");
eq(Object.keys(cov.byScene).sort(), ["条件", "検討中", "物件を送る"].sort(), "場面ごと");
eq(takeuchiCoverageOf({ labeled, windows: [W1, W2, W3] }).all.classified, 5, "held の番が次の窓（晩）で問題になれば分けた方を採る");
eq([takeuchiCoverageOf({ labeled, windows: [W1] }).all.classified, takeuchiCoverageOf({ labeled, windows: [W1, W3] }).all.classified, takeuchiCoverageOf({ labeled, windows: [W3, W1] }).all.classified], [3, 4, 4], "窓の順に関わらず分けた方を採る（W2 の無い時は #5 が無い番）");
eq(takeuchiCoverageOf({ labeled: [], windows: [] }).all.pct, null, "番が無ければ null");

// ── fresh_days ─────────────────────────
const dayOf = (m: Record<string, string>) => (id: string) => m[id] ?? null;
const D = { "1": "2026-08-10", "2": "2026-08-20", "5": "2026-12-18", "9": "2026-08-25", "8": "2026-12-29" };
eq(takeuchiFreshDaysOf({ "0801-0831@takeuchi": W1, "1202-1219": W2 }, dayOf(D)), { value: 1, rollEnd: "2026-12-19" }, "毎朝の窓の終わり 12/19 から、問題にした竹内さんの番の一番新しい日 12/18 まで");
eq(takeuchiFreshDaysOf({ "0801-0831@takeuchi": W1, "1202-1219": W2, "1220-1229": { until: "2026-12-29", rows: [{ watch: 8, kind: "miss", writer: "employee" }] } }, dayOf(D)), { value: 11, rollEnd: "2026-12-29" }, "従業員の行の日は数えない（終わりは新しい窓）");
eq(takeuchiFreshDaysOf({ "0801-0831@takeuchi": W1 }, dayOf(D)), { value: null, rollEnd: null }, "竹内さんの窓だけ（--roll の窓が無い）は null");
eq(takeuchiFreshDaysOf({ "1220-1229": { until: "2026-12-29", takeuchi: takeuchiWindowRecOf([{ id: 2, scene: "x", outcome: "held", how: "watch" }]) } }, dayOf(D)), { value: null, rollEnd: "2026-12-29" }, "held・unpicked・外しだけは新しさに数えない");
eq(takeuchiFreshDaysOf({ "1202-1219": W2, "x@takeuchi": { until: "2026-12-31", takeuchi: takeuchiWindowRecOf([{ id: 5, scene: "x", outcome: "problem", how: "watch" }]) } }, dayOf(D)).rollEnd, "2026-12-19", "竹内さんの窓の終わりは基準にしない");
eq(takeuchiFreshDaysOf({ "1202-1219": W2 }, () => "x").value, null, "日が読めなければ null");

// ── 窓の名と --roll ────────────────────
ok(isTakeuchiWindowKey(`0801-0831${TAKEUCHI_WINDOW_SUFFIX}`) && !isTakeuchiWindowKey("1202-1219"), "竹内さんの窓の名");
const wins = { "1202-1219": { until: "2026-12-19" }, "1220-1229": { until: "2026-12-29" }, "1230-1230@takeuchi": { until: "2026-12-30" } };
eq(Object.keys(rollWindowsOnly(wins)), ["1202-1219", "1220-1229"], "--roll は竹内さんの窓を見ない");
const rr = rollWindowOf(rollWindowsOnly(wins), "2027-01-10");
eq(rr.since, "2026-12-30", "竹内さんの窓があっても次の窓は前の --roll の窓の翌日から");
eq(rollWindowOf(wins, "2027-01-10").since, "2026-12-31", "（対照）竹内さんの窓を入れると始まりが動く");
eq(tableSceneCountsOf({ a: { rows: [{ kind: "miss", scene: "X" }, { kind: "miss", scene: "X" }, { kind: "guard", scene: "Y" }] }, b: { rows: [{ kind: "miss", scene: "Y" }] } }, "miss", "b"), { X: 2 }, "場面の数は種類ごと・作り直す窓は除く");

// ── 晩の重さ ───────────────────────────
eq(missNightLoadOf({ misses: 100, draft: 20, unit: { brain: 0.03, draft: 0.045 }, mainCapUsd: 4.35 }), { usd: 3.3, over: false, roomUsd: 1.05 }, "外れの回の見込み＝ブレイン×単価＋下書き×単価");
eq(missNightLoadOf({ misses: 200, draft: 0, unit: { brain: 0.03, draft: 0.045 }, mainCapUsd: 4.35 }).over, true, "上限を越える");
eq(missNightLoadOf({ misses: 3, draft: 9, unit: { brain: 0.03, draft: 0.045 }, mainCapUsd: 1 }).usd, 0.135, "下書きの数は外れの数を越えない");

// 一番新しい晩の組み方のファイル（係が本当に使った上限・比・足した問題の額）
const pd = mkdtempSync(join(tmpdir(), "tk-plan-"));
try {
  eq(latestNightPlanOf(join(pd, "none")), null, "置き場が無ければ null");
  mkdirSync(join(pd, "d"));
  eq(latestNightPlanOf(join(pd, "d")), null, "組み方のファイルが無ければ null");
  writeFileSync(join(pd, "d", "20261230-plan.json"), JSON.stringify({ night: "2026-12-30", caps: { main: 2.5 }, onRatio: { value: 1.2 }, est: { byPart: { added: { usd: 1 } } } }));
  writeFileSync(join(pd, "d", "20261231-plan.json"), JSON.stringify({ night: "2026-12-31", caps: { main: 2.98 }, onRatio: { value: 1.348 }, est: { byPart: { added: { usd: 1.14 } } } }));
  writeFileSync(join(pd, "d", "20261231.json"), "{}");
  eq(latestNightPlanOf(join(pd, "d")), { night: "2026-12-31", mainCap: 2.98, ratio: 1.348, addedUsd: 1.14 }, "一番新しい <日>-plan.json の数（候補のファイルは読まない）");
  writeFileSync(join(pd, "d", "20270101-plan.json"), JSON.stringify({ caps: {} }));
  eq(latestNightPlanOf(join(pd, "d")), { night: "20270101", mainCap: null, ratio: null, addedUsd: null }, "欄が無ければ null（既定を使う）");
  writeFileSync(join(pd, "d", "20270102-plan.json"), "{");
  eq(latestNightPlanOf(join(pd, "d")), null, "読めないファイルは null");
} finally { rmSync(pd, { recursive: true, force: true }); }

// ── 夜だけ ─────────────────────────────
eq([nightOkJst(Date.parse("2027-01-01T13:00:00Z")), nightOkJst(Date.parse("2027-01-01T22:59:00Z")), nightOkJst(Date.parse("2027-01-01T07:00:00Z")), nightOkJst(Date.parse("2027-01-01T12:59:00Z")), nightOkJst(Date.parse("2027-01-01T23:59:00Z")), nightOkJst(Date.parse("2027-01-02T00:00:00Z"))], [true, true, false, false, true, false], "22時〜翌9時だけ（JST・朝の鎖の窓 4:00〜8:59 の 8時台も書く・9:00 は書かない）");

// ── record_reach ───────────────────────
const T = (h: number) => new Date(Date.parse("2026-09-01T00:00:00Z") + h * 3600_000).toISOString();
const turns = [{ conv: "a", at: T(0), takeuchi: true }, { conv: "a", at: T(20), takeuchi: false }, { conv: "b", at: T(0), takeuchi: true }];
const recs = [{ conv: "a", at: T(1) }, { conv: "a", at: T(11.9) }, { conv: "a", at: T(12) }, { conv: "a", at: T(21) }, { conv: "b", at: T(-1) }, { conv: "c", at: T(1) }, { conv: "", at: T(1) }, { conv: "a", at: "x" }];
eq(recordReachOf(recs, turns), { records: 6, reached: 2, pct: 33.3, outbound: 3, otherTurn: 1 }, "直前12時間の番が竹内さん＝結んだ・12時間ちょうど／前の番なし／番の無い会話＝こちらから送る一手・ほかの番＝結べない・読めない記録は数えない");
eq(RECORD_TURN_WINDOW_MS, 12 * 3600_000, "窓は12時間（問3 ア・広げない）");
eq(recordReachOf([], turns).pct, null, "記録が無ければ null");

// ── quality_daily の行 ─────────────────
const q = takeuchiQualityRows({ coverage: cov, fresh: { value: 1, rollEnd: "2026-12-19" }, reach: recordReachOf(recs, turns), reachLabelOnly: 30 });
eq(q.map((x) => `${x.metric}|${x.scope}`), ["exam_takeuchi:coverage|all", ...["条件", "検討中", "物件を送る"].sort((a, b) => a.localeCompare(b)).map((s) => `exam_takeuchi:coverage|${s}`), "exam_takeuchi:fresh_days|all", "exam_takeuchi:record_reach|all"], "行の名と scope（coverage は all と場面ごと・場面は名前の順）");
eq([q[0].value, q[0].n, q[q.length - 1].detail.label_only_pct, q[q.length - 1].detail.window_h], [57.1, 7, 30, 12], "値と detail");
eq(takeuchiQualityRows({ coverage: takeuchiCoverageOf({ labeled: [], windows: [] }), fresh: { value: null, rollEnd: null }, reach: recordReachOf([], []) }), [], "値の無い物差しは書かない");
eq(q.find((x) => x.metric === "exam_takeuchi:fresh_days")!.detail, { from: "roll_window_end", roll_end: "2026-12-19" }, "fresh_days の detail は基準の窓の終わりだけ（番の日は書かない）");

// ── 台本のつなぎ（作りの台本と数えの台本） ──
const build = readFileSync("scripts/realmiss-table-build.ts", "utf8"), audit = readFileSync("scripts/audit-exam-takeuchi.ts", "utf8");
ok(/if \(writerMode && !nightOkJst\(\)\) \{[^\n]*return; \}/.test(build), "作り: --writer=takeuchi は夜だけ");
ok(build.includes("`${md(since)}-${md(until)}${writerMode ? TAKEUCHI_WINDOW_SUFFIX : \"\"}`"), "作り: 竹内さんの窓の名は @takeuchi で終わる");
ok(/if \(writerStopped && flag\("apply"\)\) throw/.test(build), "作り: messages を読み切れない晩は --apply しない");
ok(/const missKept = writerMode \? \[\.\.\.missAll\.filter\(\(x\) => x\.mine\), \.\.\.missCapped\.kept\] : missAll;/.test(build), "作り: 上限は竹内さんの窓だけ・前に作った問題は上限に数えない・ふだんの窓は今まで通り");
ok(build.includes("...(tkRec.turns ? { takeuchi: tkRec } : {})"), "作り: 表の窓に竹内さんの番の行き先を残す");
ok(build.includes('latestNightPlanOf(join(examCacheRoot(), "realmiss-candidates"))') && build.includes("mainCapUsd: caps.main - addedUsd"), "作り: 晩の重さは係が使った組み方の上限から足した問題の額を引いて見る");
ok(/misses: otherFixed\.length \+ missKept\.length/.test(build) && build.includes("includes(FIXED_TAG)"), "作り（#2225）: 越えるかは減らさない外れ（直した印＋この窓の新しい外れ）だけで見る（回す外れは残りで回る）");
ok(/tkHow\.get\(r\.id\) === "msg" \? \{ \.\.\.c, writerTakeuchi: true \} : c/.test(build), "作り: messages で決めた番は書き手の札が竹内さんになる");
ok(/else for \(const r of allRows\) if \(!isTest\(r\.conversation_id\) && watchLabelOf\(r\.verdict_detail\) === "takeuchi"\) tkHow\.set/.test(build), "作り: ふだんの窓は札だけ（messages を読まない）・テストの会話は数えない");
ok(/if \(!nightOkJst\(\)\) \{[^\n]*return; \}/.test(audit) && audit.includes('onConflict: "day,metric,scope"') && audit.includes('source: "scripts/audit-exam-takeuchi.ts"'), "数え: 夜だけ・quality_daily に upsert");
ok(audit.includes('.in("kind", ["sent_line", "pressed_aix"]).is("retired_at", null)') && audit.includes('r.writer === "takeuchi" && r.verdict != null'), "数え: 記録は送った文と押した AIX（退役を除く）・分母は判定のある札の番");
ok(audit.includes('export const EXAM_TAKEUCHI_TABLE_FILE = "scripts/brain-exam/realmiss-table.json"') && build.includes('export const TABLE_FILE = "scripts/brain-exam/realmiss-table.json"'), "数えと作りは同じ表を読む");

console.log(`exam-takeuchi-coverage: ${n} ok`);
