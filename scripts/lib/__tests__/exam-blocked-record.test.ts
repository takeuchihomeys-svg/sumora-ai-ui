// scripts/lib/__tests__/exam-blocked-record.test.ts — 試験の歯止めで止めた呼び出しを問題ごとに数える（台帳 #1835・作業員W2・2026-12-27・統括役 08:5x の決め）
//   実行: npx tsx scripts/lib/__tests__/exam-blocked-record.test.ts（作り物の控えだけ・LLM 0・DB 0）
//   構造を見る: 止める動き（控えに足す・返す長さ）は変えない・レーンの今の問題で数える（並んだ2本のレーンが混ざらない）・包む前の分は問題の外・
//   名札の読みが止めの文の2つの形に合う・控えの名が llm-test-mode と揃う・brain-exam が包む所と書く所（matmiss.json と同じ2か所）
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { TEST_BLOCKED_KEY, blockedTagOf, hookTestBlocked, installBlockedRecord, mergeBlocked, newBlockedTally, tallyBlocked, writeBlockedRecord } from "../exam-blocked-record";
import { LlmTestBlockedError, noteTestBlocked, testBlockedLog } from "../../../app/lib/llm-test-mode";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };
const lf = (s: string) => s.replace(/\r\n/g, "\n");
const STOP = (tag: string) => `[llm-test-mode] ⛔ LLM_TEST_MODE=deepseek-all の間に Claude へ行こうとした呼び出しを止めました（名札: ${tag}・経路: x・理由: 申込以降の会話）。`;

t("包む前に書くと書かない（1つの回に1つ・包んでいない回は false）", () => {
  assert.equal(writeBlockedRecord("2026-12-27T00:00:00.000Z"), false);
});
t("名札の読み: 止めの文の2つの形（deepseek-all の止め・最後の Claude の上限）・名札なし・壊れた行", () => {
  assert.equal(blockedTagOf(STOP("reply_generate")), "reply_generate");
  assert.equal(blockedTagOf("[llm-test-mode] ⛔ LLM_TEST_MODE=deepseek-all の間に Claude へ行こうとした呼び出しを止めました（名札: brain_full・理由: x）。"), "brain_full");
  assert.equal(blockedTagOf("[llm-test-mode] ⛔ 最後の Claude（LLM_TEST_FINAL_CLAUDE=1）は今日 3回で上限 2回に達したので止めました（名札: final_check_revision）。"), "final_check_revision");
  assert.equal(blockedTagOf("[llm-test-mode] ⛔ …（名札: (名札なし)）。"), "(名札なし)");
  for (const bad of ["", "名札:", "[llm-test-mode] ⛔ 名札の無い行", "（名札: ）"]) assert.equal(blockedTagOf(bad), "?", bad);
});
t("数える: 問題 id の無い止まりは問題の外（unassigned）・名札ごと", () => {
  const tl = newBlockedTally();
  tallyBlocked(tl, "q001", STOP("a")); tallyBlocked(tl, "q001", STOP("a")); tallyBlocked(tl, " ", STOP("b")); tallyBlocked(tl, null, STOP("b")); tallyBlocked(tl, "q002", "壊れた行");
  assert.deepEqual(tl, { total: 5, unassigned: 2, byProblem: { q001: { a: 2 }, q002: { "?": 1 } } });
});
t("控えの push を包む: 足す動きと返す長さは今まで通り・包む前の行は問題の外・2回目と配列でない物は包まない・問題の読みが落ちても止める動きは変えない", () => {
  const g: Record<string, unknown> = { [TEST_BLOCKED_KEY]: [STOP("before")] };
  const tl = newBlockedTally();
  let cur: string | null = "q010";
  assert.equal(hookTestBlocked(g, () => cur, tl), true);
  const arr = g[TEST_BLOCKED_KEY] as string[];
  assert.equal(arr.push(STOP("x")), 2, "返す長さ");
  assert.equal(arr.push(STOP("y"), STOP("z")), 4, "まとめて足しても1つずつ数える");
  cur = null; arr.push(STOP("w"));
  const boom = () => { throw new Error("lane"); };
  const g2: Record<string, unknown> = {};
  const t2 = newBlockedTally();
  hookTestBlocked(g2, boom, t2);
  assert.equal((g2[TEST_BLOCKED_KEY] as string[]).push(STOP("v")), 1, "問題の読みが落ちても足す");
  assert.deepEqual(t2, { total: 1, unassigned: 1, byProblem: {} });
  assert.deepEqual([...arr], [STOP("before"), STOP("x"), STOP("y"), STOP("z"), STOP("w")], "控えの写し（testBlockedLog の [...]）は今まで通り");
  assert.equal(JSON.stringify(arr), JSON.stringify([...arr]), "JSON にも余計な欄が出ない");
  assert.deepEqual(tl, { total: 5, unassigned: 2, byProblem: { q010: { x: 1, y: 1, z: 1 } } });
  assert.equal(hookTestBlocked(g, () => "q", newBlockedTally()), false, "2回目は包まない（2重に数えない）");
  assert.equal(hookTestBlocked({ [TEST_BLOCKED_KEY]: "x" }, () => "q", newBlockedTally()), false, "配列でない物には触らない");
  // noteTestBlocked と同じ足し方（g[KEY] ??= []）で包んだ配列に届く
  const g3: Record<string, unknown> = {};
  const t3 = newBlockedTally();
  hookTestBlocked(g3, () => "q020", t3);
  ((g3[TEST_BLOCKED_KEY] ??= []) as string[]).push(STOP("note"));
  assert.deepEqual(t3.byProblem, { q020: { note: 1 } });
});
t("続きの回の足し方: 前の分（形の違う物・0 以下・数でないは捨てる）＋今の分・前が無ければ今の分だけ（写し・元を変えない）", () => {
  const cur = { total: 2, unassigned: 1, byProblem: { q1: { a: 1 } } };
  assert.deepEqual(mergeBlocked(null, cur), cur);
  const m = mergeBlocked({ total: 3, unassigned: "1", merged: 2, byProblem: { q1: { a: 2, b: 0 }, q2: { c: "1" }, q3: [], q4: { d: -1 } } }, cur);
  assert.deepEqual(m, { total: 5, unassigned: 2, byProblem: { q1: { a: 3 }, q2: { c: 1 } }, merged: 3 });
  assert.deepEqual(cur.byProblem, { q1: { a: 1 } }, "今の分を書き換えない");
  for (const bad of ["x", [], 3]) assert.deepEqual(mergeBlocked(bad, cur), cur, String(bad));
});
t("書く: 置き場が無ければ作る・書けない時は false（試験は続ける）", () => {
  const dir = mkdtempSync(join(tmpdir(), "blk-rec-"));
  try {
    const g: Record<string, unknown> = {};
    installBlockedRecord({ file: join(dir, "a", "b", "x.blocked.json"), label: "x", problemOf: () => "q1", continuing: false, g });
    (g[TEST_BLOCKED_KEY] as string[]).push(STOP("t"));
    assert.equal(writeBlockedRecord("2026-12-27T01:00:00.000Z"), true);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "a", "b", "x.blocked.json"), "utf8")), { at: "2026-12-27T01:00:00.000Z", label: "x", total: 1, unassigned: 0, byProblem: { q1: { t: 1 } } });
    installBlockedRecord({ file: dir, label: "y", problemOf: () => "q1", continuing: false, g: {} }); // 置き場がフォルダ＝書けない
    assert.equal(writeBlockedRecord(), false);
    installBlockedRecord({ file: join(dir, "c.json"), label: "z", problemOf: () => "q1", continuing: true, g: {} }); // 続きでも前が無い＝今の分だけ
    assert.equal(writeBlockedRecord("2026-12-27T02:00:00.000Z"), true);
    assert.equal(JSON.parse(readFileSync(join(dir, "c.json"), "utf8")).merged, undefined);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
t("本物の止め（app/lib/llm-test-mode の noteTestBlocked）で数える: 包んだ控えに届く・testBlockedLog（harness の「止めた N回」）も今まで通り・例外も今まで通り", () => {
  const g = globalThis as unknown as Record<string, unknown>;
  const before = testBlockedLog().length;
  const tl = newBlockedTally();
  assert.equal(hookTestBlocked(g, () => "q900", tl), true);
  const err = noteTestBlocked(STOP("reply_generate"));
  assert.ok(err instanceof LlmTestBlockedError);
  assert.equal(testBlockedLog().length, before + 1);
  assert.deepEqual(tl, { total: before + 1, unassigned: before, byProblem: { q900: { reply_generate: 1 } } });
});
t("控えの名が llm-test-mode と揃う（構造）: BLOCKED_KEY の名と、止めた時に控えの配列へ push する形（包みが届く形）", () => {
  const src = lf(readFileSync(join(__dirname, "..", "..", "..", "app", "lib", "llm-test-mode.ts"), "utf8"));
  const why = (s: string): string | null => {
    const k = /const BLOCKED_KEY = "([^"]+)";/.exec(s)?.[1];
    if (k !== TEST_BLOCKED_KEY) return `名が違う（${k ?? "無い"}）`;
    if (!s.includes("(g[BLOCKED_KEY] ??= []).push(")) return "控えの配列への足し方が push でない（包みが届かない）";
    if (/g\[BLOCKED_KEY\]\s*=\s*\[/.test(s)) return "控えの配列を作り直す所がある（包みが外れる）";
    return null;
  };
  assert.equal(why(src), null, String(why(src)));
  assert.match(String(why(src.replace('"__sumoraLlmTestBlocked"', '"__other"'))), /名が違う/);
  assert.match(String(why(src.replace("(g[BLOCKED_KEY] ??= []).push(", "(g[BLOCKED_KEY] = [...(g[BLOCKED_KEY] ?? []), "))), /push でない|作り直す/);
});
t("brain-exam の配線（構造）: 試験の LLM の包みの直後にレーンの今の問題で包む・続きの回は結果の有無で決める・matmiss.json を書く2か所の直後に書く", () => {
  const src = lf(readFileSync(join(__dirname, "..", "..", "brain-exam.ts"), "utf8"));
  const why = (s: string): string | null => {
    const setup = s.indexOf("h = await setupLlmTest(`brain-exam-${LABEL}`"), inst = s.indexOf(".installBlockedRecord({"), raw = s.indexOf("await installRawBrainCapture();");
    if (inst < 0) return "包んでいない";
    if (!(setup >= 0 && setup < inst && inst < raw)) return `包む所（setup ${setup}・包む ${inst}・ブレインの読み ${raw}）`;
    const line = s.slice(inst, s.indexOf("\n", inst));
    if (!line.includes("problemOf: () => S().currentProblemId")) return "レーンの今の問題で数えていない";
    if (!line.includes("file: `${RESULTS_DIR}/${LABEL}.blocked.json`")) return "置き場が results の <label>.blocked.json でない（--collect が読まない）";
    if (!line.includes("continuing: existsSync(OUT)")) return "続きの回の決め方が matmiss.json と違う";
    const mm = [...s.matchAll(/\n\s*writeMatMissNow\(\);[^\n]*\n([^\n]*)/g)].map((m) => m[1]);
    if (mm.length !== 2) return `matmiss.json を書く所が2か所でない（${mm.length}）`;
    if (!mm.every((l) => l.includes(".writeBlockedRecord()"))) return "matmiss.json を書く所の直後に書いていない";
    return null;
  };
  assert.equal(why(src), null, String(why(src)));
  // 自己点検: 悪い配線を止める
  const lines = src.split("\n");
  const drop = (pred: (l: string) => boolean) => lines.filter((l, i) => !(pred(l) && lines.slice(0, i).filter(pred).length === 0)).join("\n"); // 最初の1行だけ消す
  assert.match(String(why(drop((l) => l.includes(".writeBlockedRecord()")))), /直後に書いていない/);
  assert.match(String(why(src.replace("problemOf: () => S().currentProblemId", "problemOf: () => L0.currentProblemId"))), /今の問題/);
  assert.match(String(why(drop((l) => l.includes(".installBlockedRecord({")))), /包んでいない/);
});

// 並んだ2本のレーン（brain-exam の S() と同じ AsyncLocalStorage）: 止まりはそのレーンの今の問題に付く（ほかのレーンの問題に混ざらない）
async function laneTest(): Promise<void> {
  const als = new AsyncLocalStorage<{ currentProblemId: string }>();
  const g: Record<string, unknown> = {};
  const tl = newBlockedTally();
  hookTestBlocked(g, () => als.getStore()?.currentProblemId ?? "", tl);
  const note = (tag: string) => ((g[TEST_BLOCKED_KEY] ??= []) as string[]).push(STOP(tag));
  const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const lane = (name: string, problems: Array<{ id: string; tags: string[]; wait: number }>) => als.run({ currentProblemId: "" }, async () => {
    for (const p of problems) {
      als.getStore()!.currentProblemId = p.id;
      for (const tag of p.tags) { await tick(p.wait); note(`${name}:${tag}`); }
    }
  });
  await Promise.all([
    lane("A", [{ id: "q1", tags: ["reply_generate", "final_check_revision"], wait: 3 }, { id: "q3", tags: ["aix_desk_consult"], wait: 1 }]),
    lane("B", [{ id: "q2", tags: ["brain_full"], wait: 2 }, { id: "q4", tags: ["reply_generate", "reply_generate"], wait: 2 }]),
  ]);
  note("outside");
  try {
    assert.deepEqual(tl.byProblem, {
      q1: { "A:reply_generate": 1, "A:final_check_revision": 1 }, q3: { "A:aix_desk_consult": 1 },
      q2: { "B:brain_full": 1 }, q4: { "B:reply_generate": 2 },
    });
    assert.equal(tl.total, 7); assert.equal(tl.unassigned, 1, "レーンの外の止まりは問題の外");
    pass++; console.log("  ✓ 並んだ2本のレーン: 止まりはそのレーンの今の問題に付く（混ざらない）・レーンの外は問題の外");
  } catch (e) { fail++; console.log(`  ✗ 並んだ2本のレーン: ${(e as Error).message}`); }
}

laneTest().then(() => {
  console.log(`\nexam-blocked-record: ${pass} passed, ${fail} failed`);
  if (fail) process.exitCode = 1;
});
