// scripts/lib/__tests__/exam-owner-standard.test.ts — 夜の判定の「竹内さんの基準の問題」の読み口（#1640・竹内さんの決め c6366918・KB 2cea51db・W2 12/24）
// 実行: npx tsx scripts/lib/__tests__/exam-owner-standard.test.ts（合成の値だけ）
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ownerStandardIndex, ownerStandardOn, ownerStandardLine, rebuildRoleOf, writerLabelHash, OWNER_STANDARD_KB, REBUILD_SKIP_JA, type OwnerStd, type RebuildRole } from "../exam-owner-standard";

const P = (id: string, extra: Record<string, unknown> = {}) => ({ id, type: "守り", accept: ["返信"], context: [{ s: "customer", t: "はい", ago: 1 }], builtAt: "2026-12-24T00:00:00.000Z", staffDelayMin: 3, ...extra });
const L = (p: Record<string, unknown>, answerFrom: string | undefined, extra: Record<string, unknown> = {}) => ({ hash: writerLabelHash(p), writer: "employee", how: "msg", ...(answerFrom ? { answerFrom } : {}), ...extra });

// 中身の印: builtAt・staffDelayMin は中身でない・ほかの欄が変われば変わる
{
  const p = P("q1");
  assert.equal(writerLabelHash(p), writerLabelHash({ ...p, builtAt: "2026-01-01T00:00:00.000Z", staffDelayMin: 99 }));
  assert.notEqual(writerLabelHash(p), writerLabelHash({ ...p, accept: ["AIX:x"] }));
  assert.equal(writerLabelHash(p).length, 12);
}

// 問題ごとの数え方
{
  const ps = [P("q1"), P("q2"), P("q3"), P("q4"), P("q5"), P("q6"), P("q7"), P("q8")];
  const file = {
    version: 2, builtAt: "2026-12-24T13:00:00.000Z",
    labels: {
      q1: { ...L(ps[0], "takeuchi_send"), writer: "takeuchi", how: "tag" },
      q2: L(ps[1], "owner_decision"), // q777 の形: 番の書き手は従業員でも、正解が竹内さんの決め＝数える
      q3: L(ps[2], "employee_send"),
      q4: { ...L(ps[3], "unknown"), writer: "unknown" },
      q5: { ...L(ps[4], "employee_send"), hash: "000000000000" }, // 印が違う（W2 が問題を変えた）＝今まで通り
      q6: { ...L(ps[5], "employee_send"), how: "lookup_failed" }, // 読みの誤り＝札なし
      q7: L(ps[6], undefined), // 版1の札（正解の元なし）＝今まで通り
      // q8: 札なし
    },
  };
  const ix = ownerStandardIndex(file, ps);
  assert.equal(ix.readable, true); assert.equal(ix.version, 2);
  assert.deepEqual(ps.map((p) => ix.of(p.id)), ["owner", "owner", "ref", "ref", "none", "none", "none", "none"]);
  assert.equal(ix.of("q999"), "none", "問題の置き場に無い id は今まで通り");
  assert.deepEqual({ ...ix.counts, byFrom: undefined }, { owner: 2, ref: 2, none: 4, noLabel: 2, stale: 1, noFrom: 1, byFrom: undefined });
  assert.deepEqual(ix.counts.byFrom, { takeuchi_send: 1, owner_decision: 1, employee_send: 1, unknown: 1 });
  // 1行（KB の id・数だけ）
  const line = ownerStandardLine(ix, true, { worse: 3, effect: 1, guardWorse: 0, groups: 2 });
  assert.ok(line.includes(OWNER_STANDARD_KB) && line.includes("2cea51db") && line.includes("c6366918"), line);
  assert.match(line, /数える 2・参考（従業員・分からない） 2・今まで通り 4（札なし 2・印が違う 1・正解の元なし 1）/);
  assert.match(line, /参考に回した 悪化 3・効き 1・守りの悪化 0（2組）/);
  // 表が読めない・無い＝全部 今まで通り
  for (const bad of [null, undefined, "x", 3, { labels: null }]) {
    const b = ownerStandardIndex(bad, ps);
    assert.equal(b.readable, false); assert.equal(b.of("q3"), "none");
    assert.match(ownerStandardLine(b, true, { worse: 0, effect: 0, guardWorse: 0, groups: 0 }), /writer-labels\.json が無い・読めない＝全部の問題を今まで通り数える/);
  }
  // 版1（正解の元が無い）の札は今まで通り・1行に出す
  const v1 = ownerStandardIndex({ version: 1, labels: { q3: L(ps[2], undefined) } }, ps);
  assert.equal(v1.of("q3"), "none");
  assert.match(ownerStandardLine(v1, true, { worse: 0, effect: 0, guardWorse: 0, groups: 0 }), /札が版1（正解の元なし）＝今まで通り/);
}

// 旗（既定 on）
{
  assert.equal(ownerStandardOn({}), true);
  assert.equal(ownerStandardOn({ AUTO_STAGE_OWNER_STANDARD: " Off " }), false);
  assert.match(ownerStandardLine(null, false, { worse: 0, effect: 0, guardWorse: 0, groups: 0 }), /AUTO_STAGE_OWNER_STANDARD=off）: 止めている/);
}

// 2026-12-30 W2（#1649 の子・統括役 12/30 18時台「st2 の作り直しの的は、答えの元が employee_send・unknown の 157問にそろえてください。竹内さんの決めが元の 52問は外します」）
// 作り直しの的: 金（書き手 takeuchi）は今まで通り先に・的は ref だけ・竹内さんの決めが元の正解と元の分からない問題は作り直さない
{
  const STDS: OwnerStd[] = ["owner", "ref", "none"];
  for (const s of STDS) assert.equal(rebuildRoleOf("takeuchi", s), "gold", `金は正解の元を見ない（${s}）`);
  const table: Array<[string, OwnerStd, RebuildRole]> = [
    ["employee", "ref", "target"], ["unknown", "ref", "target"],
    ["employee", "owner", "owner_decision"], ["unknown", "owner", "owner_decision"],
    ["employee", "none", "no_from"], ["unknown", "none", "no_from"],
    ["Takeuchi", "owner", "owner_decision"], ["", "ref", "target"], // 悪い書き手の字は金にしない（札の表の書き手は小文字の3つだけ）
  ];
  for (const [w, s, want] of table) assert.equal(rebuildRoleOf(w, s), want, `${w}×${s}`);
  assert.deepEqual(Object.keys(REBUILD_SKIP_JA).sort(), ["no_from", "owner_decision"]);
  assert.ok(REBUILD_SKIP_JA.owner_decision.includes("竹内さんの決め") && REBUILD_SKIP_JA.no_from.includes("札なし"));

  // 12/29 の札の表と同じ6つの組（書き手×正解の元）＋印が違う・版1: 的は ref の2つだけ・決めの2つは外す・金の2つはそのまま
  const ps = ["g1", "g2", "t1", "d1", "t2", "d2", "s1", "v1"].map((id) => P(id));
  const lab = (i: number, writer: string, from: string | undefined, extra: Record<string, unknown> = {}) => ({ ...L(ps[i], from), writer, ...extra });
  const file = {
    version: 2, builtAt: "2026-12-30T13:27:00.000Z",
    labels: {
      g1: lab(0, "takeuchi", "takeuchi_send"), g2: lab(1, "takeuchi", "owner_decision"),
      t1: lab(2, "employee", "employee_send", { rebuild: "pending" }), d1: lab(3, "employee", "owner_decision"),
      t2: lab(4, "unknown", "unknown", { rebuild: "pending" }), d2: lab(5, "unknown", "owner_decision"),
      s1: lab(6, "employee", "employee_send", { hash: "000000000000", rebuild: "pending" }), v1: lab(7, "employee", undefined),
    } as Record<string, { writer: string; rebuild?: string }>,
  };
  const ix = ownerStandardIndex(file, ps);
  const roles = Object.fromEntries(ps.map((p) => [p.id, rebuildRoleOf(file.labels[p.id].writer, ix.of(p.id))]));
  assert.deepEqual(roles, { g1: "gold", g2: "gold", t1: "target", d1: "owner_decision", t2: "target", d2: "owner_decision", s1: "no_from", v1: "no_from" });
  // 的は W1 の札の作り直しの印（rebuild=pending・印が今の中身と同じ物）と同じ問題（12/29 の札で 157）
  const pendingSame = ps.filter((p) => file.labels[p.id].rebuild === "pending" && ix.of(p.id) !== "none").map((p) => p.id);
  assert.deepEqual(ps.filter((p) => roles[p.id] === "target").map((p) => p.id), pendingSame);
  // 表が読めない＝的は 0（金は札の表か材料の印の書き手のまま・台本の側）
  const none = ownerStandardIndex(null, ps);
  assert.equal(ps.filter((p) => rebuildRoleOf(file.labels[p.id].writer, none.of(p.id)) === "target").length, 0);
}

// 第2の竹内の台本は的をここの印で選ぶ（同じ1つの正本: 振り返りの1枚・段上げの門・本物の外れの比べ）・金の分け方は変えない
{
  const root = join(__dirname, "..", "..");
  const src = readFileSync(join(root, "st2-move-predict.ts"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(src.includes('import { ownerStandardIndex, rebuildRoleOf, REBUILD_SKIP_JA } from "./lib/exam-owner-standard";'));
  const a = src.indexOf("const std = ownerStandardIndex(labels, problems);"), loop = src.indexOf("for (const p of problems) {", a);
  const noAns = src.indexOf('bump("正解なし"); continue; }', loop), role = src.indexOf("const role = rebuildRoleOf(w, std.of(p.id));", loop), sys = src.indexOf("const sys = moveSystemPrompt();");
  assert.ok(a > 0 && loop > a && noAns > loop && role > noAns && sys > role, "印は振り分けの前に1回・役は 札なし→申込の書類→正解なし の後・呼ぶ物を作る前");
  assert.match(src.slice(role, sys), /if \(role === "gold"\) gold\.push\(p\);\n\s+else if \(role === "target"\) targets\.push\(p\);\n\s+else bump\(REBUILD_SKIP_JA\[role\]\);/);
  assert.equal(src.includes('(w === "takeuchi" ? gold : targets).push(p);'), false, "書き手だけで的を選ぶ前の形が残っていない");
  assert.equal(/employee_send|owner_decision|takeuchi_send|OWNER_STANDARD_FROM|REF_FROM/.test(src), false, "台本に正解の元の分け方を持たない（正本は exam-owner-standard の1つ）");
  for (const f of ["audit-night-results.ts", "exam-review.ts"]) assert.ok(readFileSync(join(root, f), "utf8").includes("ownerStandardIndex("), `${f} も同じ印を読む`);
  // 本物の外れの比べは札の表を読む時に同じ印を通す（2f79b3248 が main に入るまでは札の表を読まない＝飛ばす）
  const rt = readFileSync(join(root, "realmiss-table-run.ts"), "utf8");
  if (rt.includes("writer-labels.json")) assert.ok(rt.includes("ownerStandardIndex("), "本物の外れの比べも同じ印を読む");
}

// W1 の札の印の式とそろう（W1 の scripts/lib/exam-writer-labels.ts が合流した後に確かめる・無い間は飛ばす）
{
  const w1 = join(__dirname, "..", "exam-writer-labels.ts");
  if (existsSync(w1)) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const m = require(w1) as { problemHash?: (p: unknown) => string; OWNER_STANDARD_FROM?: ReadonlySet<string> };
    // 2026-12-26 W2（#1887）: 見本に問題の中身でない欄（作戦の欄・考えの欄）を持つ問題も入れる（欄の無い見本だけでは 12/25〜26 の式の割れに気づかなかった）
    const samples = [P("q1"), P("q2", { decisions: [{ kb: "ba80c252", move: "2段:check", polarity: "allow" }] }), { id: "q3", accept: ["返信"] },
      P("q4", { strategy: { goal: "内覧" }, station: "内覧の打診", aimStation: "申込", nextMoves: ["返信"], outcome: "won", thoughts: ["pr:aa", "st:bb"], decisions: [{ kb: "4d192a1b", move: "返信", polarity: "allow" }] })];
    for (const s of samples) assert.equal(writerLabelHash(s), m.problemHash?.(s), `W1 の problemHash と同じ値（${(s as { id: string }).id}）`);
    // 問題の中身でない欄（毎晩 spec と表から写す欄）を足しても印は変わらない（W1 の札・夜の判定の数えを作り直さない）
    const bare = P("q5"), full = P("q5", { decisions: [{ kb: "4d192a1b", move: "返信", polarity: "allow" }], strategy: { goal: "x" }, station: "s", aimStation: "a", nextMoves: ["返信"], outcome: "won", thoughts: ["pr:aa"] });
    assert.equal(writerLabelHash(full), writerLabelHash(bare), "写す欄を足しても writerLabelHash は同じ");
    assert.equal(m.problemHash?.(full), m.problemHash?.(bare), "写す欄を足しても W1 の problemHash は同じ");
    if (m.OWNER_STANDARD_FROM) assert.deepEqual([...m.OWNER_STANDARD_FROM].sort(), ["owner_decision", "takeuchi_send"], "数える正解の元が W1 と同じ");
    console.log("  W1 の札の印の式とそろう: 確かめた");
  } else console.log("  W1 の exam-writer-labels.ts がまだ無い（合流の後に確かめる）");
}

console.log("exam-owner-standard: PASS");
