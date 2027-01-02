// 2026-12-30 W2（台帳 #1918 (c)）: 本物の外れの表の晩ごとの控えと3つの状態（比べた 0＝赤・一部落ち＝黄・流れた＝緑・読めない）
// 実行: npx tsx scripts/lib/__tests__/realmiss-night.test.ts（env 不要・一時の置き場だけ・全 OK で exit 0）
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  dropScenesText, hasCompareLine, missCostText, nightKeyOfLabel, nightMissRotOf, nightMissRotText, nightPartRecOf, partMarksOfLog, partStopOf, planNightOf, readRealmissNight, realmissNightFile, realmissNightLine,
  realmissNightRecordOf, realmissNightStateOf, stopsText, writeRealmissNight, REALMISS_PARTIAL_RED, REALMISS_PARTIAL_WINDOW,
  comparedShareOf, nightLostOf, nightLostText, REALMISS_CMP_SHARE_MIN, REALMISS_CMP_SHARE_RED,
  type NightPartRec, type NightRowIn, type PartRunLite, type RealmissNightRecord,
} from "../realmiss-night";

import { nightCarryOf, nightCarryText } from "../realmiss-night"; // 2027-01-02 W2（#2297）: 持ち越しの結果の控え（別の行＝#1707 の import の行と並べて直さない）

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`NG ${name}`); throw e; } };

// ── out.log の回の印（12/28 の rt-on-1228.out.log の形: 係の頭・下ごしらえの回・外れの回・足した問題の回） ──
const LOG = [
  "",
  "=== 2026-12-28T18:00:49.048Z npx tsx --env-file=.env.local scripts/realmiss-table-run.ts --group=on --label=rt-on-1228 ===",
  "=== テスト「brain-exam-rt-on-1228-prep-on」 試行錯誤（全部 DeepSeek・Claude は止める） ===",
  "[YUMA2] ✕ q001#1 失敗: ブレインが null", "[YUMA2] ✕ q002#1 失敗: ブレインが null", "[llm-cassette] llm-cassette strict: 要求が録音と違う（action）",
  "=== llm_usage_logs（route=script:brain-exam-rt-on-1228-prep-on・この回）: 196行 ===",
  "=== テスト「brain-exam-rt-on-1228-m」 試行錯誤（全部 DeepSeek・Claude は止める） ===",
  "[YUMA2] ✕ q553#1 失敗: ブレインが null", "[llm-test-mode] ⛔ LLM_TEST_MODE=deepseek-all の間に Claude へ行こうとした呼び出しを止めました",
  "[llm-cassette] llm-cassette strict: 要求が録音と違う（action）",
  "=== この回の API（試験の道具の数え・record）===",
  "  外れ の終わり: 1・使った額 $2.932・この組の合計 $2.932",
  "=== テスト「brain-exam-rt-on-1228-a」 試行錯誤（全部 DeepSeek・Claude は止める） ===",
  "⏹ 費用の上限 $0.57 に届いた（使った額 約 $0.660）→ 次の問題の前で止める（EXAM_MAX_USD）",
  "TypeError: fetch failed",
  "  足した問題 の終わり: 1・使った額 $0.660・この組の合計 $3.592",
  "  守り（rt-on-1228-g）: 流さない（この組の上限 $3.50 に届いた（使った額 $3.592））",
].join("\n");

t("回の印: 回の区切りの中だけ数える（下ごしらえの回の null と取り違えは入らない）・次の回で切る・無い回は null", () => {
  assert.deepEqual(partMarksOfLog(LOG, "rt-on-1228-m"), { nulls: 1, strict: 1, fetch: 0, guard: 1, cap: 0 });
  assert.deepEqual(partMarksOfLog(LOG, "rt-on-1228-a"), { nulls: 0, strict: 0, fetch: 1, guard: 0, cap: 1 });
  assert.deepEqual(partMarksOfLog(LOG, "rt-on-1228-prep-on"), { nulls: 2, strict: 1, fetch: 0, guard: 0, cap: 0 }, "下ごしらえは自分の名でだけ数える");
  assert.equal(partMarksOfLog(LOG, "rt-on-1228-g"), null, "流さなかった回は区切りが無い");
  assert.equal(partMarksOfLog(LOG, "rt-on-1228"), null, "組の名だけは回でない");
});
t("回の印: 係がやり直した時は最後の回・係の頭（=== <時刻>）でも切る", () => {
  const again = `${LOG}\n=== 2026-12-28T20:00:00.000Z npx tsx scripts/realmiss-table-run.ts --group=on ===\n=== テスト「brain-exam-rt-on-1228-m」 ===\n[YUMA3] ○ q553#1\n=== 2026-12-28T21:00:00.000Z npx tsx x ===\n失敗: ブレインが null`;
  assert.deepEqual(partMarksOfLog(again, "rt-on-1228-m"), { nulls: 0, strict: 0, fetch: 0, guard: 0, cap: 0 });
});

t("回の止まり: 流さない（上限）・完走は 0＝ok／1＝歯止め・途中は印（上限・通信）と額", () => {
  const none = { nulls: 0, strict: 0, fetch: 0, guard: 0, cap: 0 };
  assert.equal(partStopOf({ skipped: "この組の上限 $3.50 に届いた（使った額 $3.592）" }, null), "cap");
  assert.equal(partStopOf({ skipped: "問題が無い" }, null), "other");
  assert.equal(partStopOf({ completed: true, exit: 0 }, null), "ok");
  assert.equal(partStopOf({ completed: true, exit: 1 }, null), "guard");
  assert.equal(partStopOf({ completed: false, exit: 1, spentUsd: 0.66, capUsd: 0.5677 }, { ...none, cap: 1 }), "cap");
  assert.equal(partStopOf({ completed: false, exit: 1, spentUsd: 0, capUsd: 3.5 }, { ...none, fetch: 9 }), "fetch", "12/29 の全部 on");
  assert.equal(partStopOf({ completed: false, exit: 1, spentUsd: 1.9, capUsd: 1.92 }, null), "cap", "印が読めなくても額が上限の 98% 以上");
  assert.equal(partStopOf({ completed: false, exit: 1, spentUsd: 2.5, capUsd: 3.5 }, null), "other", "上限の 98% より下は上限にしない");
  assert.equal(partStopOf({ completed: false, exit: 2, spentUsd: 0.1, capUsd: 3.5 }, none), "other");
  assert.equal(partStopOf({ completed: false, exit: 1, spentUsd: 1, capUsd: 0 }, none), "other", "上限 0 は額で決めない");
});
// 2027-01-02 W2（#1707・統括役 12時前の決め「partMarksOfLog に balance・晩の控えの stop の訳にも残高」）: 12/31 の晩は全部 on の外れの回が歯止めで終わり（stop=guard）、残高切れが見えなかった
t("残高の印: Insufficient Balance の行を回の区切りの中だけ数える・無い回は欄を付けない（前の版の控えと同じ形）", () => {
  const BAL = [
    "=== テスト「brain-exam-rt-on-1231-m」 ===",
    "[YUMA3] ○ q1#1",
    "DeepSeek 402: {\"error\":{\"message\":\"Insufficient Balance\"}}",
    "DeepSeek 402: {\"error\":{\"message\":\"Insufficient Balance\"}}",
    "失敗: ブレインが null（q2#1）",
    "  外れ の終わり: 1・使った額 $0.10",
    "=== テスト「brain-exam-rt-on-1231-a」 ===",
    "[YUMA3] ○ q3#1",
  ].join("\n");
  assert.deepEqual(partMarksOfLog(BAL, "rt-on-1231-m"), { nulls: 1, strict: 0, fetch: 0, guard: 0, cap: 0, balance: 2 });
  assert.deepEqual(partMarksOfLog(BAL, "rt-on-1231-a"), { nulls: 0, strict: 0, fetch: 0, guard: 0, cap: 0 }, "残高の行の無い回は balance の欄が無い");
  assert.equal(Object.prototype.hasOwnProperty.call(partMarksOfLog(LOG, "rt-on-1228-m"), "balance"), false, "前からの試験の控えの形は変えない");
});
t("残高切れ: null のある回は完走（歯止め）でも残高切れ・null の無い回（やり直しで通った）は今まで通り・途中で止まった回は上限の印が先", () => {
  const none = { nulls: 0, strict: 0, fetch: 0, guard: 0, cap: 0 };
  assert.equal(partStopOf({ completed: true, exit: 1 }, { ...none, nulls: 48, guard: 4, balance: 596 }), "balance", "12/31 の全部 on の外れの回（今までは guard）");
  assert.equal(partStopOf({ completed: true, exit: 0 }, { ...none, nulls: 3, balance: 1 }), "balance");
  assert.equal(partStopOf({ completed: true, exit: 1 }, { ...none, balance: 5 }), "guard", "残高の行があっても null が 0＝比べは欠けない");
  assert.equal(partStopOf({ completed: true, exit: 0 }, { ...none, nulls: 2 }), "ok", "残高の行の無い null は残高切れにしない");
  assert.equal(partStopOf({ completed: false, exit: 1, spentUsd: 0.82, capUsd: 0.75 }, { ...none, nulls: 1, guard: 24, cap: 1, balance: 2 }), "cap", "12/31 の main の足した問題（上限で 27/29 に止まった）");
  assert.equal(partStopOf({ completed: false, exit: 1, spentUsd: 0.1, capUsd: 3.5 }, { ...none, nulls: 9, fetch: 3, balance: 9 }), "balance", "途中で止まり上限の印が無い＝残高が通信の落ちより先");
  assert.equal(partStopOf({ completed: false, exit: 1, spentUsd: 1.9, capUsd: 1.92 }, { ...none, nulls: 4, balance: 4 }), "balance", "印が読めた回は額より残高の印が先");
  assert.equal(partStopOf({ skipped: "この組の上限 $3.50 に届いた（使った額 $3.592）" }, { ...none, nulls: 4, balance: 4 }), "cap", "流さなかった回は訳のまま");
  // 自己点検（壊した形を止める）: 残高の確かめを完走の後ろに戻すと 12/31 の形は guard のまま＝見えない
  const broken = (p: { completed?: boolean; exit?: number }, m: typeof none & { balance?: number }) => (p.completed ? (p.exit === 0 ? "ok" : "guard") : (m.balance ?? 0) > 0 && m.nulls > 0 ? "balance" : "other");
  assert.notEqual(broken({ completed: true, exit: 1 }, { ...none, nulls: 48, balance: 596 }), partStopOf({ completed: true, exit: 1 }, { ...none, nulls: 48, balance: 596 }));
});

// ── 晩の控え（12/28 の晩の形を小さく: 外れ 3・足した 2・守り 5） ──
const R = (id: string, kind: string, scene: string, main: boolean, on: boolean, comparable = main && on): NightRowIn => ({ id, kind, scene, main, on, comparable });
const P = (key: string, label: string, o: Partial<PartRunLite> = {}): PartRunLite => ({ key, label, ids: ["x"], exit: 1, spentUsd: 1, capUsd: 3, completed: true, ...o });
const rows28: NightRowIn[] = [
  R("q1", "miss", "返信:条件提示", true, true), R("q2", "miss", "返信:条件提示", true, true), R("q3", "miss", "返信:質問", true, true, false), // q3 は両脚あり・材料の欠けで比べに使えない
  R("q4", "added", "足す:保留の締め", true, true), R("q5", "added", "足す:保留の締め", true, false),
  R("g1", "guard", "AIX:property_send", false, true, true), // 全部 on だけ流れた守り（comparable の印が立っていても比べたに入れない）
  R("g2", "guard", "AIX:property_send", false, false), R("g3", "guard", "返信:条件提示", false, false), R("g4", "guard", "返信:質問", false, false), R("g5", "guard", "返信:質問", false, false),
  R("q1", "miss", "返信:条件提示", true, true), // 同じ問題の2行目は数えない
];
const parts28 = {
  main: [P("m", "rt-main-1228-m", { spentUsd: 2.138210541999999, done: undefined }), P("a", "rt-main-1228-a", { spentUsd: 0.852 }), P("g", "rt-main-1228-g", { exit: null, spentUsd: null, completed: undefined, skipped: "この組の上限 $2.98 に届いた（使った額 $2.990）" })],
  on: [P("m", "rt-on-1228-m", { spentUsd: 2.932, done: 51 }), P("a", "rt-on-1228-a", { spentUsd: 0.66, capUsd: 0.5677, completed: false }), P("g", "rt-on-1228-g", { exit: null, spentUsd: null, completed: undefined, skipped: "この組の上限 $3.50 に届いた（使った額 $3.592）" })],
};
const mk = (o: Partial<Parameters<typeof realmissNightRecordOf>[0]> = {}) => realmissNightRecordOf({
  key: "2026-12-28", at: "2026-12-28T19:16:54.041Z", from: "run", labels: { main: "rt-main-1228", on: "rt-on-1228" }, rows: rows28, parts: parts28,
  marksOf: (g, label) => (g === "on" ? partMarksOfLog(LOG, label) : null), doneOf: (label) => (label === "rt-main-1228-m" ? 51 : null), unitBrainUsd: 0.037, ...o,
});
const rec28 = mk();

t("比べたは両脚がそろい比べに使えた問題だけ（全部 on だけ流れた守りは比べたに入れない・両脚あっても使えない問題は入れない）・同じ問題は1回", () => {
  assert.equal(rec28.total, 10);
  assert.equal(rec28.bothLegs, 4, "q1・q2・q3・q4");
  assert.equal(rec28.compared, 3, "q1・q2・q4（q3 は使えない・g1 は全部 on だけ）");
  assert.deepEqual(rec28.notRun, { main: ["g1", "g2", "g3", "g4", "g5"], on: ["q5", "g2", "g3", "g4", "g5"] });
  assert.deepEqual(rec28.dropKinds, { guard: 5, added: 1 }, "多い順");
  assert.deepEqual(Object.entries(rec28.dropScenes), [["AIX:property_send", 2], ["返信:質問", 2], ["足す:保留の締め", 1], ["返信:条件提示", 1]], "多い順・同じ数は名前の順");
});
t("12/28 の守りの形: 外れと足した問題は両方・守りは全部 on だけ 1/5 → 比べたに守りは入らない・一部落ち（黄）", () => {
  const rows = [...Array.from({ length: 51 }, (_, i) => R(`m${i}`, "miss", "返信:条件提示", true, true)), ...Array.from({ length: 23 }, (_, i) => R(`a${i}`, "added", "足す:保留の締め", true, true)),
    R("g0", "guard", "AIX:property_send", false, true), ...Array.from({ length: 4 }, (_, i) => R(`g${i + 1}`, "guard", "AIX:property_send", false, false))];
  const r = mk({ rows });
  const s = realmissNightStateOf(r);
  assert.equal(r.compared, 74, "比べた 50→74（79 ではない）");
  assert.equal(s.state, "partial");
  assert.equal(s.dropped, 5);
  assert.match(s.why, /^一部落ち（両脚がそろわない 5\/79＝守り 5・落ちた問題の場面 AIX:property_send 5・/);
  assert.match(s.why, /・比べた 74\/79$/);
});
t("main の外れの1問の額: 使った額÷結果の行のある問題（控えに done が無ければ結果の行から）・見込みの単価も残す", () => {
  assert.equal(rec28.mainMissPerProblemUsd, 0.0419, "2.138÷51");
  assert.equal(rec28.unitBrainUsd, 0.037);
  assert.equal(mk({ doneOf: () => null }).mainMissPerProblemUsd, null, "問題の数が分からない");
  assert.equal(mk({ parts: { main: [P("m", "rt-main-1228-m", { spentUsd: null, done: 51 })], on: [] } }).mainMissPerProblemUsd, null, "額が無い");
  assert.equal(mk({ parts: { main: [P("m", "rt-main-1228-m", { spentUsd: 1, done: 0 })], on: [] } }).mainMissPerProblemUsd, null, "0問");
  assert.equal(mk({ parts: { main: [P("a", "rt-main-1228-a", { spentUsd: 1, done: 10 })], on: [] } }).mainMissPerProblemUsd, null, "外れの回が無い");
});
t("回の控え: 止まり・印・結果の行の数（控えの done・無ければ結果の行）", () => {
  const [m, a, g] = rec28.parts.on;
  assert.equal(m.stop, "guard"); assert.equal(m.done, 51); assert.deepEqual(m.marks, { nulls: 1, strict: 1, fetch: 0, guard: 1, cap: 0 });
  assert.equal(a.stop, "cap"); assert.equal(a.capUsd, 0.5677);
  assert.equal(g.stop, "cap"); assert.equal(g.skipped, "この組の上限 $3.50 に届いた（使った額 $3.592）"); assert.equal(g.marks, null);
  assert.equal(rec28.parts.main[0].done, 51, "done の無い前の版の控え＝結果の行から");
  assert.equal(nightPartRecOf(P("m", "x", { ids: null }), null).ids, 0);
  assert.equal(stopsText(rec28), "main の守り 上限で流さない／全部 on の足した問題 上限・守り 上限で流さない");
  assert.match(realmissNightStateOf(rec28).why, /・落ちた問題の場面 AIX:property_send 2・返信:質問 2・足す:保留の締め 1 ほか1場面・/, "朝の1行は上位3場面まで（控えには全部）");
});
t("残高切れの字: 残高切れの回は null の数・ほかの止まりで残高の印がある回は印の数を横に（控えの stop の訳）", () => {
  const none = { nulls: 0, strict: 0, fetch: 0, guard: 0, cap: 0 };
  const rec = { parts: {
    main: [P("m", "rt-main-1231-m", {}), P("a", "rt-main-1231-a", {})].map((p, i) => ({ ...nightPartRecOf(p, null), stop: (i ? "cap" : "guard") as NightPartRec["stop"], marks: i ? { ...none, nulls: 1, cap: 1, balance: 2 } : { ...none } })),
    on: [P("m", "rt-on-1231-m", {})].map((p) => ({ ...nightPartRecOf(p, null), stop: "balance" as NightPartRec["stop"], marks: { ...none, nulls: 48, balance: 596 } })),
  } };
  assert.equal(stopsText(rec), "main の足した問題 上限（残高の印 2）／全部 on の外れ 残高切れ（ブレインが null 48）");
  assert.equal(stopsText({ parts: { main: [], on: [{ ...rec.parts.on[0], marks: null }] } }), "全部 on の外れ 残高切れ（ブレインが null ?）");
});

t("状態: 控えが無い・読めない・比べた 0（全部 on の結果が無い・main の結果が無い・両方あっても使えない）・一部落ち・流れた（歯止めだけは緑）", () => {
  assert.equal(realmissNightStateOf(null).state, "unreadable");
  assert.equal(realmissNightStateOf(undefined).why, "晩の控えが無い");
  const un = realmissNightStateOf(mk({ unreadable: "比べの行が rt-on-1231.out.log に無い" }));
  assert.equal(un.state, "unreadable"); assert.equal(un.why, "比べの行が rt-on-1231.out.log に無い");
  const z1 = realmissNightStateOf(mk({ rows: [R("q1", "miss", "s", true, false), R("q2", "miss", "s", true, false)] }));
  assert.equal(z1.state, "zero"); assert.match(z1.why, /^比べた 0\/2（全部 on の結果の行が無い・/);
  assert.match(realmissNightStateOf(mk({ rows: [R("q1", "miss", "s", false, true)] })).why, /（main の結果の行が無い/);
  assert.match(realmissNightStateOf(mk({ rows: [R("q1", "miss", "s", true, true, false), R("q2", "miss", "s", false, false)] })).why, /両方に結果のある 1問が全部比べに使えない/);
  assert.match(realmissNightStateOf(mk({ rows: [R("q1", "miss", "s", true, false), R("q2", "miss", "s", false, true)] })).why, /両方に結果のある問題が無い/);
  assert.equal(realmissNightStateOf(mk({ rows: [] })).state, "zero", "問題 0 も比べた 0");
  assert.equal(realmissNightStateOf(mk({ rows: [R("q1", "miss", "s", true, true), R("q2", "miss", "s", true, false)] })).state, "partial", "1問だけ落ちても一部落ち");
  // 2027-01-02 統括役（#2296・KB a8d62af4）: 前は「両脚がそろえば使えない問題があっても流れた」（材料の欠けは朝の比べの数の行だけ）。今は比べられた割合で見る
  const full = realmissNightStateOf(mk({ rows: [R("q1", "miss", "s", true, true), R("q2", "miss", "s", true, true, false)] }));
  assert.equal(full.state, "short", "両脚がそろっても比べに使えない問題が多ければ黄（消えた問題を朝に出す）");
  assert.match(full.why, /^比べられない問題が多い（比べられた割合 50%（1\/2・全部）・線 80% より下で黄・.*#2296）・比べた 1\/2$/);
  const four = realmissNightStateOf(mk({ rows: [...["q1", "q2", "q3", "q4"].map((id) => R(id, "miss", "s", true, true)), R("q5", "miss", "s", true, true, false)] }));
  assert.equal(four.state, "flowed", "4/5＝80% は線ちょうど＝流れた");
  assert.equal(four.why, "比べた 4/5（歯止めだけの終わりの番号 1 は流れたに数える）");
  const zeroCodes = realmissNightStateOf(mk({ rows: [R("q1", "miss", "s", true, true)], parts: { main: [P("m", "rt-main-1228-m", { exit: 0 })], on: [P("m", "rt-on-1228-m", { exit: 0 })] } }));
  assert.equal(zeroCodes.why, "比べた 1/1", "歯止めの無い晩は注を付けない");
  const capOnly = realmissNightStateOf(mk({ rows: [R("q1", "miss", "s", true, true)], parts: { main: [P("m", "rt-main-1228-m", { exit: 0 })], on: [P("m", "rt-on-1228-m", { completed: false, exit: 1, spentUsd: 3, capUsd: 3 })] } }));
  assert.equal(capOnly.why, "比べた 1/1", "上限で止まった回だけ（歯止めでない）には注を付けない");
});

t("main の外れの1問の額を晩ごとに並べる（新しい順・n 晩まで・額の無い晩は出さない・見込みの単価）", () => {
  const r = (key: string, usd: number | null): RealmissNightRecord => ({ ...rec28, key, mainMissPerProblemUsd: usd });
  assert.equal(missCostText([r("2026-12-26", 0.03), r("2026-12-28", 0.0419), null, r("2026-12-27", null), r("2026-12-29", 0.0224)]), "main の外れの1問の額: 12/29 $0.022・12/28 $0.042・12/26 $0.030（見込みの単価 $0.037）");
  assert.equal(missCostText([r("2026-12-26", 0.03), r("2026-12-28", 0.0419)], 1), "main の外れの1問の額: 12/28 $0.042（見込みの単価 $0.037）");
  assert.equal(missCostText([{ ...r("2026-12-26", 0.03), unitBrainUsd: null }]), "main の外れの1問の額: 12/26 $0.030");
  assert.equal(missCostText([null, r("2026-12-27", null)]), null);
  assert.equal(REALMISS_PARTIAL_WINDOW, 7); assert.equal(REALMISS_PARTIAL_RED, 3);
});

t("晩の鍵: 組み方のファイルの名前・組の名前の月日（年をまたぐ時は前の年）・比べの行", () => {
  assert.equal(planNightOf("C:\\x\\exam-cache\\realmiss-candidates\\20261228-plan.json"), "2026-12-28");
  assert.equal(planNightOf(null), null); assert.equal(planNightOf("x.json"), null);
  assert.equal(nightKeyOfLabel("rt-main-1228", "2026-12-30"), "2026-12-28");
  assert.equal(nightKeyOfLabel("rt-on-1224r", "2026-12-30"), "2026-12-24");
  assert.equal(nightKeyOfLabel("rt-main-1231", "2027-01-01"), "2026-12-31", "年をまたぐ");
  assert.equal(nightKeyOfLabel("rt-sit-1228", "2026-12-30"), null); assert.equal(nightKeyOfLabel("rt-main-1228", "x"), null);
  assert.equal(hasCompareLine("あ\n■ 本物の外れの表: main（rt-main-1228）× 全部 on（rt-on-1228）\n"), true);
  assert.equal(hasCompareLine("比べられない（結果が無い: main 92行・on 0行）"), true);
  assert.equal(hasCompareLine("■ 本物の外れの表 全部 on の組: rt-on-1223\n- ⚠ 夜の比べ"), false, "組の頭と朝の1行だけは比べの行でない");
});

t("置き場: 書いて読む・形が違う／鍵が違う／壊れたファイルは null", () => {
  const root = mkdtempSync(join(tmpdir(), "rn-"));
  try {
    assert.equal(readRealmissNight(root, "2026-12-28"), null);
    const f = writeRealmissNight(root, rec28);
    assert.equal(f, realmissNightFile(root, "2026-12-28"));
    assert.deepEqual(readRealmissNight(root, "2026-12-28"), rec28);
    writeFileSync(realmissNightFile(root, "2026-12-27"), JSON.stringify({ ...rec28 }));
    assert.equal(readRealmissNight(root, "2026-12-27"), null, "鍵が違う");
    writeFileSync(realmissNightFile(root, "2026-12-26"), JSON.stringify({ ...rec28, key: "2026-12-26", v: 2 }));
    assert.equal(readRealmissNight(root, "2026-12-26"), null, "版が違う");
    writeFileSync(realmissNightFile(root, "2026-12-25"), "{書きかけ");
    assert.equal(readRealmissNight(root, "2026-12-25"), null);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

t("読む1行: 状態の名・訳・main の外れの1問の額", () => {
  assert.equal(realmissNightLine(mk({ rows: [R("q1", "miss", "s", true, true)], parts: { main: [P("m", "rt-main-1228-m", { exit: 0, spentUsd: 2.138, done: 51 })], on: [] } })), "2026-12-28 rt-main-1228×rt-on-1228: 緑（流れた）・比べた 1/1・main の外れの1問 $0.042");
  // 2027-01-02 統括役（#2296）: rec28 は比べた 3/10＝30%＝赤の線より下（前は黄の一部落ち）。一部落ちの字は割合が黄の線より上の晩で見る
  assert.match(realmissNightLine(rec28), /^2026-12-28 rt-main-1228×rt-on-1228: 赤（消えた問題が多い）・消えた問題が多い（比べられた割合 30%（3\/10・全部）・線 50% より下で赤・両脚がそろわない 6\/10＝/);
  assert.match(realmissNightLine(mk({ rows: [...Array.from({ length: 9 }, (_, i) => R(`q${i}`, "miss", "s", true, true)), R("g1", "guard", "s", false, true)] })), /^2026-12-28 rt-main-1228×rt-on-1228: 黄（一部落ち）・一部落ち（/);
  assert.match(realmissNightLine(mk({ rows: [] })), /: 赤（比べた 0）・/);
  assert.match(realmissNightLine(mk({ unreadable: "x" })), /: 読めない・x・main の外れの1問/);
  assert.equal(dropScenesText({}), "なし");
  assert.equal(dropScenesText({ a: 1, b: 3, c: 2 }, 2), "b 3・c 2 ほか1場面");
});

t("表の台本のつなぎ（文言でなく置き所）: 比べの2つの口（片方の組が空の早い戻り・比べの後）で控えを書く・朝の比べだけ・--compare は compare・前の晩は比べの行が無ければ読めない・--write の時だけ書く", () => {
  const src = readFileSync(join(__dirname, "..", "..", "realmiss-table-run.ts"), "utf8").replace(/\r\n/g, "\n");
  const cap = src.slice(src.indexOf("function compareAndPrint("), src.indexOf("\n}\n", src.indexOf("function compareAndPrint(")));
  const early = cap.slice(0, cap.indexOf("return null;"));
  assert.ok(early.includes("if (!main.length || !on.length)"), "片方の組が空の早い戻り");
  assert.match(early, /if \(opts\.morning\) \{ const mn0 = [^\n]*writeNightRecord\(mainLabel, onLabel, rowsWithoutCompare\(mn0, /, "早い戻りの前に控えを書く（12/29 の全部 on 0行＝比べた 0）");
  const late = cap.slice(cap.indexOf("const rep = compareGroups("));
  // 2026-12-30 W2（#1649）: 比べの後の口は竹内さんの基準の数（nstd）も渡す
  assert.match(late, /const nightRec = opts\.morning \? writeNightRecord\(mainLabel, onLabel, nightRowsOfPairs\(rep\.pairs\), mn, on2, opts\.recordFrom, nstd, lostRec, nightCarryOf\(carryOut\)\) : null;/, "比べの後に比べの1問ごとで書く（2027-01-02 W2 #2297: 持ち越しの結果も）");
  assert.equal((cap.match(/writeNightRecord\(/g) ?? []).length, 2, "比べの口は2つだけ");
  assert.equal((src.match(/writeNightRecord\(/g) ?? []).length, 3, "定義と2つの口だけ（ほかで書かない）");
  assert.match(src, /compareAndPrint\(m, o, onlyIds\(\), \{ morning: !onlyIds\(\), recordFrom: "compare" \}\)/, "--compare の比べは compare の印・一部の比べは書かない");
  const wr = src.slice(src.indexOf("function writeNightRecord("), src.indexOf("function nightBackfill("));
  assert.ok(wr.includes("realmissNightRecordOf({") && !/compared:/.test(wr), "比べたの数え（両脚）は realmiss-night の1か所だけ");
  assert.ok(wr.includes("} catch (e) {"), "書けなくても比べは止めない");
  const bf = src.slice(src.indexOf("function nightBackfill("), src.indexOf("function compareAndPrint("));
  assert.match(bf, /: !hasCompareLine\(onLog\) \? `比べの行が \$\{onLabel\}\.out\.log に無い/, "比べの行が無い晩は読めない");
  assert.match(bf, /const rows = unreadable \? \[\] : /, "読めない晩は問題を数えない（流れたに数えない）");
  assert.match(bf, /\$\{write \? ` → \$\{writeRealmissNight\(examCacheRoot\(\), rec\)\}` : /, "--write の時だけ書く");
  assert.ok(src.indexOf('if (arg("night-backfill"))') > src.indexOf('if (flag("compare"))'), "入口は --compare の後");
});

// ── 2027-01-01 W2（#2225・統括役 01/01 18時台「同じ問題が何晩で一回りしたかを数える（一回りの晩数を流れの点検か朝の1行に）」）: 晩の控えに回す外れの数と一回り ──
t("回す外れ: 組み方の missRot から数だけ（次の晩へは数・id は持たない）・前の版の組み方（missRot 無し）と形の違う物は null・控えと読む1行に一回り", () => {
  const rot = nightMissRotOf({ total: 8, kept: 5, deferred: [{ id: "r5", scene: "X" }, { id: "r6", scene: "X" }, { id: "r8", scene: "Y" }], cycle: { estNights: 2, ranGapMax: 4, waitMax: 3 } });
  assert.deepEqual(rot, { total: 8, kept: 5, deferred: 3, estNights: 2, ranGapMax: 4, waitMax: 3 });
  assert.equal(nightMissRotOf(undefined), null);
  assert.equal(nightMissRotOf({ total: 8, kept: 5 }), null, "次の晩への欄が無い");
  assert.equal(nightMissRotOf({ total: "8", kept: 5, deferred: [] } as never), null, "数でない");
  assert.deepEqual(nightMissRotOf({ total: 3, kept: 3, deferred: [], cycle: null }), { total: 3, kept: 3, deferred: 0, estNights: null, ranGapMax: null, waitMax: null }, "一回りの欄が無い＝null");
  assert.equal(nightMissRotText(rot), "外れの一回り 見込み 2晩（回す 8問を1晩 5問・次の晩へ 3）・前に入ってから最長 4晩・待ち最長 3晩");
  assert.equal(nightMissRotText({ total: 8, kept: 0, deferred: 8, estNights: null, ranGapMax: null, waitMax: 2 }), "外れの一回り 回らない（回す 8問のうち 0問）・待ち最長 2晩");
  assert.equal(nightMissRotText({ total: 0, kept: 0, deferred: 0, estNights: null, ranGapMax: null, waitMax: null }), null, "回す外れが無い晩（最初の晩）は出さない");
  assert.equal(nightMissRotText(null), null);
  const r = mk({ missRot: rot! });
  assert.deepEqual(r.missRot, rot, "控えに残す");
  assert.ok(!("missRot" in rec28), "渡さない晩（前の版）は鍵を作らない");
  assert.ok(realmissNightLine(r).endsWith("・外れの一回り 見込み 2晩（回す 8問を1晩 5問・次の晩へ 3）・前に入ってから最長 4晩・待ち最長 3晩"));
  assert.ok(!realmissNightLine(rec28).includes("外れの一回り"));
  const run = readFileSync(join(__dirname, "..", "..", "realmiss-table-run.ts"), "utf8");
  assert.ok(/missRot: nightMissRotOf\(/.test(run), "比べの口が組み方の missRot を控えに渡す");
});

// ── 2027-01-02 統括役（#2296・KB a8d62af4・竹内さん 01/02 11時台「こんなに消えてしまう原因とかもさ…切れることないようにするのが理想やね」）:
//   比べられた割合（竹内さんの基準を数えた晩はその中で）・赤の線 50%・黄の線 80%・消えた訳ごとの数（比べの口の uncomparableOf → 控えの lost）
const std = (compared: number, owner: number, none = 0) => ({ on: true, readable: true, labelsAt: null, owner, ref: 30, none, compared, judgeWorse: [], refWorse: [], refGuardWorse: [], refInJudge: 0 });
const allBoth = (n: number, usable: number) => Array.from({ length: n }, (_, i) => R(`p${i}`, "miss", "返信:質問", true, true, i < usable));
t("割合: 竹内さんの基準の晩はその中で（owner＋none）・ほかは全部・分母 0 は null・線の数", () => {
  assert.equal(REALMISS_CMP_SHARE_MIN, 0.8); assert.equal(REALMISS_CMP_SHARE_RED, 0.5);
  assert.deepEqual(comparedShareOf({ total: 80, compared: 44, std: std(23, 50) }), { num: 23, den: 50, share: 0.46, basis: "竹内さんの基準" }, "12/30 の実物");
  assert.deepEqual(comparedShareOf({ total: 80, compared: 44, std: undefined }), { num: 44, den: 80, share: 0.55, basis: "全部" }, "std の無い晩");
  assert.equal(comparedShareOf({ total: 80, compared: 44, std: { ...std(23, 50), on: false } })?.basis, "全部", "止めた晩は全部で");
  assert.equal(comparedShareOf({ total: 80, compared: 44, std: { ...std(23, 50), readable: false } })?.basis, "全部", "札が読めない晩は全部で");
  assert.equal(comparedShareOf({ total: 80, compared: 44, std: std(10, 8, 2) })?.share, 1, "none も数える問題に入る");
  assert.equal(comparedShareOf({ total: 0, compared: 0, std: undefined }), null);
  assert.equal(comparedShareOf({ total: 10, compared: 3, std: std(0, 0) }), null, "数える問題 0＝割合なし");
});
t("消えた訳: uncomparableOf の形から数える・0 は出さない・多い順・形の違う物は null／0", () => {
  const u31 = { mat: { main: 1, on: 0, both: 0 }, stage: 0, noResult: { either: 1, main: 1, on: 0 }, noCount: 71, net: { main: 0, on: 4, both: 1 } };
  assert.deepEqual(nightLostOf(u31), { mat: 1, net: 5, stage: 0, noResult: 1, noCount: 71 }, "12/31 の実物（残高切れ）");
  assert.equal(nightLostText(nightLostOf(u31)), "数えられる回が無い 71・審査の事情の網 5・材料の欠け 1・結果が無い 1");
  assert.equal(nightLostOf(null), null); assert.equal(nightLostText(null), "");
  assert.deepEqual(nightLostOf({ mat: null, net: undefined, stage: "3" as unknown, noCount: -2 }), { mat: 0, net: 0, stage: 0, noResult: 0, noCount: 0 }, "数でない・負は 0");
  assert.equal(nightLostText({ mat: 0, net: 0, stage: 0, noResult: 0, noCount: 0 }), "");
});
t("状態: 赤の線より下は lost（一部落ちより先・落ちた場面も残す）・黄の線より下は short・線ちょうどは流れた・比べた 0 は zero のまま", () => {
  const lost = { mat: 27, net: 6, stage: 3, noResult: 0, noCount: 0 };
  const r30 = mk({ rows: allBoth(80, 44), std: std(23, 50), lost });
  assert.deepEqual(r30.lost, lost, "控えに残る");
  const s30 = realmissNightStateOf(r30);
  assert.equal(s30.state, "lost", "12/30 の形（竹内さんの基準 23/50＝46%）は赤");
  assert.match(s30.why, /^消えた問題が多い（比べられた割合 46%（23\/50・竹内さんの基準）・消えた訳 材料の欠け 27・審査の事情の網 6・段の違い 3・線 50% より下で赤・/);
  assert.match(s30.why, /#2296）・比べた 44\/80・竹内さんの基準 比べた 23/);
  assert.match(realmissNightLine(r30), /: 赤（消えた問題が多い）・/);
  const sh = realmissNightStateOf(mk({ rows: allBoth(10, 7) }));
  assert.equal(sh.state, "short"); assert.match(realmissNightLine(mk({ rows: allBoth(10, 7) })), /: 黄（比べられない問題が多い）・比べられない問題が多い（比べられた割合 70%（7\/10・全部）・線 80% より下で黄/);
  assert.equal(realmissNightStateOf(mk({ rows: allBoth(10, 8) })).state, "flowed", "80% ちょうど");
  assert.equal(realmissNightStateOf(mk({ rows: allBoth(10, 5) })).state, "short", "50% ちょうどは赤でなく黄");
  assert.equal(realmissNightStateOf(mk({ rows: allBoth(10, 4) })).state, "lost", "40% は赤");
  assert.equal(realmissNightStateOf(mk({ rows: allBoth(10, 0) })).state, "zero", "比べた 0 は今まで通り zero");
  // 一部落ち（片方だけの問題）があっても割合が赤の線より下なら赤・落ちた場面は残す
  const mixed = realmissNightStateOf(mk({ rows: [...allBoth(3, 3), R("g1", "guard", "AIX:property_send", false, true), R("g2", "guard", "AIX:property_send", false, true), R("g3", "guard", "AIX:property_send", false, false), R("g4", "guard", "AIX:property_send", true, false)] }));
  assert.equal(mixed.state, "lost");
  assert.match(mixed.why, /・両脚がそろわない 4\/7＝守り 4・落ちた問題の場面 AIX:property_send 4/);
  // 一部落ちで割合が黄の線より上なら今まで通り一部落ち（7晩の3回）
  assert.equal(realmissNightStateOf(mk({ rows: [...allBoth(9, 9), R("g1", "guard", "AIX:property_send", false, true)] })).state, "partial");
  // 一部落ちで割合が黄の線より下（50〜80%）なら、一部落ちの字に割合と消えた訳も出す（12/28 の形 50/94＝53%）
  const p53 = realmissNightStateOf(mk({ rows: [...allBoth(6, 6), R("g1", "guard", "AIX:property_send", false, true), R("g2", "guard", "AIX:property_send", false, true), R("g3", "guard", "AIX:property_send", false, true), R("g4", "guard", "AIX:property_send", false, true)], lost: { mat: 0, net: 0, stage: 0, noResult: 4, noCount: 0 } }));
  assert.equal(p53.state, "partial");
  assert.match(p53.why, /）・比べられた割合 60%（6\/10・全部）・消えた訳 結果が無い 4（線 80%・#2296）・比べた 6\/10$/);
  // 竹内さんの基準の晩は、全部では 100% でも基準の中で少なければ赤（基準の問題が判定の元）
  assert.equal(realmissNightStateOf(mk({ rows: allBoth(20, 20), std: std(10, 25) })).state, "lost", "基準 10/25＝40%");
  assert.equal(realmissNightStateOf(mk({ rows: allBoth(20, 20), std: std(10, 10) })).state, "flowed");
});
t("自己点検（壊す試し）: 割合を見ない形・lost を控えに残さない形は止まる／比べの口が lost を渡す", () => {
  // 割合を見なければ 12/30 の形は緑になる＝今の口がそれを赤にしている事を、割合の関数を外した時の状態と比べて確かめる
  const r = mk({ rows: allBoth(80, 44), std: std(23, 50) });
  const noShare = realmissNightStateOf({ ...r, std: undefined, total: 0 });
  assert.notEqual(noShare.state, "lost", "割合が出せない時は割合の線を当てない（分母 0）");
  assert.equal(realmissNightStateOf(r).state, "lost");
  assert.ok(!("lost" in mk({ rows: allBoth(2, 2) })), "渡さない晩（前の版）は鍵を作らない");
  assert.ok(!("lost" in mk({ rows: allBoth(2, 2), lost: { mat: 1, net: 0, stage: 0, noResult: 0, noCount: 0 }, unreadable: "x" })), "読めない晩は書かない");
  const run = readFileSync(join(__dirname, "..", "..", "realmiss-table-run.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(/lostRec = nightLostOf\(uncomparableOf\(rep\)\)/.test(run), "比べの口が uncomparableOf から lost を作る");
  assert.ok(/writeNightRecord\(mainLabel, onLabel, nightRowsOfPairs\(rep\.pairs\), mn, on2, opts\.recordFrom, nstd, lostRec, nightCarryOf\(carryOut\)\)/.test(run), "控えを書く口に渡す");
  assert.ok(/\n      lost, \/\/ /.test(run), "realmissNightRecordOf に渡す");
  const auto = readFileSync(join(__dirname, "..", "realmiss-auto.ts"), "utf8");
  assert.ok(auto.includes('if (s.state === "lost") return { state: "broken"') && auto.includes('if (s.state === "short") return { state: "partial"'), "晩の判定が lost を赤・short を黄にする");
});

// 2027-01-02 W2（#2297・統括役 01/02 12時台「流れの点検（realmiss_nightly の行）の why にも、その1行の要を」）: 持ち越しの結果の控え
t("持ち越しの結果の控え: 形で受ける（形の違う物は null）・id だけ残す", () => {
  const o = { from: "2027-01-01", n: 5, ran: 4, compared: 2, again: [{ id: "q3", why: "材料" }, { id: "q4" }, { id: 7 }] };
  assert.deepEqual(nightCarryOf(o), { from: "2027-01-01", n: 5, ran: 4, compared: 2, again: ["q3", "q4"] });
  assert.equal(nightCarryOf(null), null); assert.equal(nightCarryOf({ ...o, n: "5" }), null); assert.equal(nightCarryOf({ ...o, again: null }), null); assert.equal(nightCarryOf({ ...o, from: 1 }), null);
  assert.equal(nightCarryText(null), "");
  assert.equal(nightCarryText({ from: "2027-01-01", n: 3, ran: 3, compared: 3, again: [] }), "持ち越し 3問のうち比べた 3（#2297）");
  assert.equal(nightCarryText({ from: "2027-01-01", n: 8, ran: 6, compared: 1, again: ["a", "b", "c", "d", "e", "f", "g"] }), "持ち越し 8問のうち比べた 1（流した 6）・2晩以上続けて消えた 7（a,b,c,d,e ほか）（#2297）");
});
t("持ち越しの結果: 控えに残し、状態の why の後ろに要（状態は変えない）・読めない晩と持ち越しの無い晩は今まで通り", () => {
  const c = { from: "2027-01-01", n: 4, ran: 4, compared: 3, again: ["p9"] };
  const base = mk({ rows: allBoth(10, 10) });
  const withC = mk({ rows: allBoth(10, 10), carry: c });
  assert.deepEqual(withC.carry, c); assert.notEqual(withC.carry!.again, c.again, "控えは写し");
  assert.equal(base.carry, undefined, "渡さなければ欄が無い（前の版と同じ形）");
  const s0 = realmissNightStateOf(base), s1 = realmissNightStateOf(withC);
  assert.equal(s1.state, s0.state); assert.equal(s1.why, `${s0.why}・持ち越し 4問のうち比べた 3・2晩以上続けて消えた 1（p9）（#2297）`);
  const lost = realmissNightStateOf(mk({ rows: allBoth(10, 4), carry: c }));
  assert.equal(lost.state, "lost"); assert.ok(lost.why.endsWith("・持ち越し 4問のうち比べた 3・2晩以上続けて消えた 1（p9）（#2297）"), "赤の晩も後ろに");
  assert.equal(realmissNightStateOf(mk({ unreadable: "比べの行が無い", carry: c })).why, "比べの行が無い", "読めない晩は控えに carry を残さず why も今まで通り");
  assert.equal(mk({ unreadable: "x", carry: c }).carry, undefined);
  assert.ok(realmissNightLine(withC).includes("・持ち越し 4問のうち比べた 3"), "控えの1行（比べの口・--night-backfill）にも出る");
  // 流れの点検の行は realmissNightStateOf の why をそのまま使う（realmiss-auto）＝要がそこに出る
  const auto = readFileSync(join(__dirname, "..", "realmiss-auto.ts"), "utf8");
  assert.ok(/const s = realmissNightStateOf\(rec\);[\s\S]{0,1500}return \{ state: "ok", why: `\$\{lb\}・\$\{s\.why\}` \}/.test(auto), "realmiss_nightly の why は状態の why");
});

console.log(`realmiss-night ok ${ok}`);
