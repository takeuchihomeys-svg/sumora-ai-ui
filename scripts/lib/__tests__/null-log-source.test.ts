// scripts/lib/__tests__/null-log-source.test.ts — 組の口（<label>.out.log）の置き場（台帳 #2122・#1918 の子・LLM 0・DB 0）
//   構造を見る: 置き場の順（結果の置き場→係の置き場）・置き場の中の順（組の口→回ごとの -m・-a・-g・-x）・先に見つかった置き場だけ読む（重ねて数えない）・
//   どちらにも無い組は []（網の止まりを数えない＝比べの頭に ⚠）・読んだ置き場を行に残す・比べ（realmiss-table-run）の配線（係の置き場の道は queueLogOf と同じ1か所）
//   悪い入力: 結果の置き場の空の口（0字）が係の置き場の口を隠す・読み手が投げる・回ごとの口と組の口が両方ある（重ねない）・網でない null と合格を網に数える
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { nullGroupsOf, nullGroupsSourceLine, parseNullRows, NULL_LOG_DIRS, NULL_LOG_DIR_NAME, type NullGroup, type NullLogDir } from "../exam-null-watch";
import { netStopRecsOf } from "../exam-net-gate";
import { netStopSideOf } from "../realmiss-compare";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };

// 行の形は exam-null-watch.test.ts と同じ（晩の結果 exam-queue/results/*.out.log の実物から・YUMA のレーンだけ）
const LANES = "レーン（EXAM_CONCURRENCY=4）: 4本 YUMA2（d040f80a・線 scripts/.replay-out/x-yuma2.json）・YUMA3（f7deb105・線 scripts/.replay-out/x-yuma3.json）";
const SCREEN_Y2 = `[llm-alt] 本文に審査の事情 → 別クラウドに出さない {"route":"brain_full","to":"deepseek","category":"職業（夜の仕事・無職 等）","conversationId":"d040f80a-4fae-4fd0-abca-66eb2630906f"}`;
const NULL = (lane: string, q: string) => `[${lane}] ✕ ${q}#1 [画像] ブレイン=- 正解=AIX:estimate_sheet|返信 失敗: ブレインが null`;
const OK = (lane: string, q: string) => `[${lane}] ○ ${q}#1 [文] ブレイン=返信 正解=返信`;
/** 網の止まり1問（YUMA2）・合格1問・網でない null 1問（YUMA3）の口 */
const logOf = (net: string, other: string) => ["=== テスト「brain-exam-x」 試行錯誤 ===", LANES, SCREEN_Y2, NULL("YUMA2", net), OK("YUMA3", "q100"), NULL("YUMA3", other)].join("\n");
const netIds = (gs: ReadonlyArray<NullGroup>) => [...new Set(gs.flatMap((g) => g.rows.filter((r) => r.screenStop).map((r) => r.id)))].sort();
/** 置き場ごとのファイル（名→中身・無い＝null）と、読みに行った順の控え */
const fsOf = (files: Partial<Record<NullLogDir, Record<string, string>>>, throwIn: NullLogDir | null = null) => {
  const calls: string[] = [];
  const read = (dir: NullLogDir, lb: string): string | null => {
    calls.push(`${dir}:${lb}`);
    if (dir === throwIn) throw new Error("EACCES");
    const v = files[dir]?.[`${lb}.out.log`];
    return v === undefined ? null : v;
  };
  return { read, calls };
};
const L = "rt-main-1229";
const PARTS = ["m", "a", "g", "x"].map((k) => `${L}-${k}`);

t("前提: 口の網の止まりは screenStop の行だけ（網でない null と合格は網に入らない）", () => {
  const rows = parseNullRows(logOf("q556", "q102"));
  assert.deepEqual(rows.filter((r) => r.screenStop).map((r) => r.id), ["q556"]);
  assert.deepEqual(rows.filter((r) => r.brainNull).map((r) => r.id).sort(), ["q102", "q556"]);
});
t("置き場の順は 結果の置き場 → 係の置き場（名も）", () => {
  assert.deepEqual([...NULL_LOG_DIRS], ["results", "queue"]);
  assert.deepEqual([NULL_LOG_DIR_NAME.results, NULL_LOG_DIR_NAME.queue], ["結果の置き場", "係の置き場"]);
});
t("結果の置き場に組の口がある＝それだけ読む（回ごとの口も係の置き場も開かない＝重ねて数えない）", () => {
  const f = fsOf({ results: { [`${L}.out.log`]: logOf("q556", "q102"), [`${L}-m.out.log`]: logOf("q901", "q902") }, queue: { [`${L}.out.log`]: logOf("q777", "q102") } });
  const gs = nullGroupsOf(L, f.read);
  assert.deepEqual(gs.map((g) => [g.label, g.from]), [[L, "results"]]);
  assert.deepEqual(netIds(gs), ["q556"]);
  assert.deepEqual(f.calls, [`results:${L}`]);
});
t("結果の置き場に無い＝係の置き場の組の口（12/23〜12/29 の rt-* の 13脚の形）", () => {
  const f = fsOf({ results: {}, queue: { [`${L}.out.log`]: logOf("q777", "q102") } });
  const gs = nullGroupsOf(L, f.read);
  assert.deepEqual(gs.map((g) => [g.label, g.from]), [[L, "queue"]]);
  assert.deepEqual(netIds(gs), ["q777"]);
  assert.deepEqual(f.calls, [`results:${L}`, ...PARTS.map((p) => `results:${p}`), `queue:${L}`], "結果の置き場の組の口と回ごとの口を見てから係の置き場");
});
t("結果の置き場に回ごとの口だけ（-m・-g）＝それを読む（係の置き場に組の口があっても開かない）", () => {
  const f = fsOf({ results: { [`${L}-m.out.log`]: logOf("q556", "q1"), [`${L}-g.out.log`]: logOf("q557", "q2") }, queue: { [`${L}.out.log`]: logOf("q777", "q3") } });
  const gs = nullGroupsOf(L, f.read);
  assert.deepEqual(gs.map((g) => [g.label, g.from]), [[`${L}-m`, "results"], [`${L}-g`, "results"]]);
  assert.deepEqual(netIds(gs), ["q556", "q557"]);
  assert.ok(!f.calls.some((c) => c.startsWith("queue:")), "係の置き場は開かない");
});
t("係の置き場に回ごとの口だけ＝それを読む", () => {
  const f = fsOf({ queue: { [`${L}-a.out.log`]: logOf("q778", "q1") } });
  const gs = nullGroupsOf(L, f.read);
  assert.deepEqual(gs.map((g) => [g.label, g.from]), [[`${L}-a`, "queue"]]);
  assert.deepEqual(netIds(gs), ["q778"]);
});
t("どちらにも無い＝[]（網の止まりを数えない）・2つの置き場の組の口と回ごとの口を全部見た（10）", () => {
  const f = fsOf({});
  assert.deepEqual(nullGroupsOf(L, f.read), []);
  assert.deepEqual(f.calls, [...[L, ...PARTS].map((p) => `results:${p}`), ...[L, ...PARTS].map((p) => `queue:${p}`)]);
});
t("悪い入力: 結果の置き場の空の口（0字）は無い扱い＝係の置き場の口を隠さない", () => {
  const f = fsOf({ results: { [`${L}.out.log`]: "" }, queue: { [`${L}.out.log`]: logOf("q777", "q1") } });
  const gs = nullGroupsOf(L, f.read);
  assert.deepEqual(gs.map((g) => [g.label, g.from]), [[L, "queue"]]);
  assert.deepEqual(netIds(gs), ["q777"]);
});
t("悪い入力: 読み手が投げる置き場は無い扱い＝次の置き場へ（比べは止めない）", () => {
  const f = fsOf({ queue: { [`${L}.out.log`]: logOf("q777", "q1") } }, "results");
  const gs = nullGroupsOf(L, f.read);
  assert.deepEqual(gs.map((g) => [g.label, g.from]), [[L, "queue"]]);
  assert.deepEqual(nullGroupsOf(L, fsOf({}, "queue").read), [], "係の置き場で投げても [] で返る");
});
t("比べの頭の1行: 組ごとの置き場の名・口の数・網の止まりの問題の数／どちらにも無い組は ⚠", () => {
  const main = nullGroupsOf(L, fsOf({ queue: { [`${L}.out.log`]: logOf("q777", "q1") } }).read);
  const on = nullGroupsOf("rt-on-1229", fsOf({ results: { "rt-on-1229-m.out.log": logOf("q556", "q2"), "rt-on-1229-x.out.log": logOf("q556", "q3") } }).read);
  assert.equal(nullGroupsSourceLine({ main, on }), "  網の止まりの口（#2122）: main 係の置き場（口 1・網の止まり 1問）／全部 on 結果の置き場（口 2・網の止まり 1問）");
  assert.equal(nullGroupsSourceLine({ main, on: [] }), "  網の止まりの口（#2122）: main 係の置き場（口 1・網の止まり 1問）／全部 on ⚠ 口がどちらの置き場にも無い（網の止まりを数えない）");
  const none = nullGroupsOf(L, fsOf({ queue: { [`${L}.out.log`]: [LANES, OK("YUMA3", "q100")].join("\n") } }).read);
  assert.match(nullGroupsSourceLine({ main: none, on: none }), /main 係の置き場（口 1・網の止まり 0問）/, "口があって止まりが 0 の組は ⚠ にしない");
});
t("つながり: 係の置き場の口の止まりが網の止まりの控え（netStopRecsOf）と比べの組（netStopSideOf）に届く", () => {
  const gs = nullGroupsOf(L, fsOf({ queue: { [`${L}.out.log`]: logOf("q777", "q102") } }).read);
  const recs = netStopRecsOf(gs, new Set(), "2026-12-30T00:00:00.000Z");
  assert.ok((recs.q777?.net ?? 0) > 0, "q777 の止まりが控えに入る");
  assert.ok(!recs.q102 || recs.q102.net === 0, "網でない null は控えの止まりにしない");
  const ids = new Set(netIds(gs));
  assert.equal(netStopSideOf("q777", true, false, { main: ids, on: new Set() }), "main");
});

// ─── 配線（構造）───────
const src = readFileSync(join(__dirname, "..", "..", "realmiss-table-run.ts"), "utf8");
const body = (name: string) => { const i = src.indexOf(`function ${name}(`); assert.ok(i >= 0, `${name} が無い`); return src.slice(i, src.indexOf("\n}\n", i)); };
t("配線: readNullGroups は nullGroupsOf に2つの置き場を渡す（結果＝RESULTS_DIR・係＝queueResultsDir()）・結果の置き場だけを読む古い形が無い", () => {
  const b = body("readNullGroups");
  assert.match(b, /nullGroupsOf\(label,/);
  assert.match(b, /dir === "results" \? RESULTS_DIR : queueResultsDir\(\)/);
  assert.ok(!/join\(RESULTS_DIR, `\$\{lb\}\.out\.log`\)/.test(src), "結果の置き場だけを読む形が残っていない");
});
t("配線: 係の置き場の道は1か所（queueResultsDir＝exam-cache/exam-queue/results・queueLogOf も同じ道）", () => {
  assert.match(src, /const queueResultsDir = \(\) => join\(examCacheRoot\(\), "exam-queue", "results"\);/);
  assert.match(src, /const queueLogOf = [^\n]*join\(queueResultsDir\(\), `\$\{label\}\.out\.log`\)/);
  assert.equal((src.match(/"exam-queue", "results"/g) ?? []).length, 1, "道の字は queueResultsDir の1か所だけ");
});
t("配線: 比べは2つの組の口を読んだ直後に置き場の1行を出し、その口で網の止まりを比べる（控えも同じ口）", () => {
  const b = body("compareAndPrint");
  const rd = b.indexOf("const nullMain = readNullGroups(mainLabel), nullOn = readNullGroups(onLabel);");
  const ln = b.indexOf("console.log(nullGroupsSourceLine({ main: nullMain, on: nullOn }));");
  const cg = b.indexOf("netStop: { main: netStopIdsOf(nullMain), on: netStopIdsOf(nullOn) }");
  const rc = b.indexOf("netStopRecsOf([...nullMain, ...nullOn]");
  assert.ok(rd >= 0 && ln > rd && cg > ln && rc > cg, JSON.stringify({ rd, ln, cg, rc }));
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
