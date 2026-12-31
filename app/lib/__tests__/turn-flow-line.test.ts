// app/lib/__tests__/turn-flow-line.test.ts — 流れの線（#1941 ⑦・FULL_RECORD_FLOW_LINE・既定 off）
//   実行: npx tsx app/lib/__tests__/turn-flow-line.test.ts
//   見る物: ①記録だけで段を決める（読めない時刻・回が2つ・成約だけ・成約が申込より前の食い違い）
//           ②伏せの線の外の番だけに場所を付ける（scope は変えない・場所は地図の出口の駅）
//           ③流れの線を LLM の材料の門に使わない（本物のファイルの自己点検 0・悪い入力4つを止める・本物の番の選びが外す）
//           ④full-record-turns のつなぎの構造（既定 off・scope と status の式は前と同じ・付けるのは駅と分かれ道だけ）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  FLOW_LINE_SWITCH, FLOW_LINE_GATE_FILES, FLOW_LINE_PICK_FILES, FLOW_LINE_SCOPE_FILE, FLOW_LINE_SYMBOL_RE, FLOW_LINE_LEAK_JA,
  flowLineOn, flowLineRecordsOf, flowLineOf, flowLinePlaceOf, flowLineLeaksOf, flowLineScopeStatementOf, stripCodeComments, type FlowLineLeak,
} from "../turn-flow-line";
import { pickSkipOf, PICK_SKIP, type PickGate, type PickTurn } from "../../../scripts/lib/exam-pick-turns";
import { solveEligible } from "../../../scripts/lib/full-record-solve";
import { ROUTE_NODES, MAIN_ROUTE } from "../apply-route-map";

const ROOT = join(__dirname, "..", "..", "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => {
  try { fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}\n    ${String((e as Error).message).split("\n")[0]}`); }
};
const H = 3_600_000;
const T0 = Date.parse("2026-10-01T00:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();

// ─── ① スイッチと記録 ───
t("スイッチ: 名は FULL_RECORD_FLOW_LINE・既定 off・on だけ（前後の空白・大文字は見ない）・ほかの値は off", () => {
  assert.equal(FLOW_LINE_SWITCH, "FULL_RECORD_FLOW_LINE");
  assert.equal(flowLineOn({}), false);
  for (const v of ["on", " ON ", "On"]) assert.equal(flowLineOn({ FULL_RECORD_FLOW_LINE: v }), true, v);
  for (const v of ["", "off", "1", "true", "yes", "all"]) assert.equal(flowLineOn({ FULL_RECORD_FLOW_LINE: v }), false, v);
});
t("記録: 申込は applied_at（読めなければ screening_at）と出来事の applied の一番早い時・成約は won_at と出来事の won", () => {
  assert.deepEqual(flowLineRecordsOf([{ applied_at: iso(T0 + 10 * H), won_at: iso(T0 + 50 * H) }]), { appliedMs: T0 + 10 * H, wonMs: T0 + 50 * H });
  assert.deepEqual(flowLineRecordsOf([{ applied_at: null, screening_at: iso(T0 + 12 * H) }]), { appliedMs: T0 + 12 * H, wonMs: null });
  assert.deepEqual(flowLineRecordsOf([{ applied_at: "読めない", screening_at: iso(T0 + 12 * H) }]), { appliedMs: T0 + 12 * H, wonMs: null }, "読めない applied_at は screening_at");
  assert.deepEqual(flowLineRecordsOf([{ applied_at: iso(T0 + 90 * H) }, { applied_at: iso(T0 + 20 * H) }]), { appliedMs: T0 + 20 * H, wonMs: null }, "回が2つ＝一番早い申込");
  assert.deepEqual(flowLineRecordsOf([{ applied_at: iso(T0 + 30 * H) }], [{ kind: "applied", at: iso(T0 + 25 * H) }, { kind: "viewed", at: iso(T0 + 1 * H) }, { kind: "won", at: "x" }]), { appliedMs: T0 + 25 * H, wonMs: null }, "出来事の applied が早い・ほかの種類と読めない時刻は捨てる");
  assert.deepEqual(flowLineRecordsOf(null, null), { appliedMs: null, wonMs: null });
  assert.deepEqual(flowLineRecordsOf([], [{ kind: "won", at: iso(T0 + 70 * H) }]), { appliedMs: null, wonMs: T0 + 70 * H });
});
t("段: 申込の前・申込の時刻ちょうどから申込の後・成約の後（記録だけ）", () => {
  const rec = { appliedMs: T0 + 10 * H, wonMs: T0 + 50 * H };
  assert.equal(flowLineOf(T0 + 9 * H, rec), "pre_apply");
  assert.equal(flowLineOf(T0 + 10 * H, rec), "applied");
  assert.equal(flowLineOf(T0 + 49 * H, rec), "applied");
  assert.equal(flowLineOf(T0 + 50 * H, rec), "won");
  assert.equal(flowLineOf(T0 + 500 * H, rec), "won");
  assert.equal(flowLineOf(T0, { appliedMs: null, wonMs: null }), "pre_apply", "記録が無い＝流れの線ではまだ申込の前");
});
t("段（悪い入力）: 記録か時刻が読めない＝null（場所を変えない）・成約だけ・成約が申込より前の食い違い", () => {
  assert.equal(flowLineOf(T0, null), null);
  assert.equal(flowLineOf(Number.NaN, { appliedMs: T0, wonMs: null }), null);
  assert.equal(flowLineOf(Number.POSITIVE_INFINITY, { appliedMs: T0, wonMs: null }), null);
  assert.equal(flowLineOf(T0 + 5 * H, { appliedMs: Number.NaN, wonMs: null }), "pre_apply", "読めない申込の時刻は無い扱い");
  assert.equal(flowLineOf(T0 + 69 * H, { appliedMs: null, wonMs: T0 + 70 * H }), "pre_apply", "成約だけ: 成約の前");
  assert.equal(flowLineOf(T0 + 70 * H, { appliedMs: null, wonMs: T0 + 70 * H }), "won");
  assert.equal(flowLineOf(T0 + 40 * H, { appliedMs: T0 + 60 * H, wonMs: T0 + 30 * H }), "won", "成約の後（申込の記録が成約より後に書かれていても）");
  assert.equal(flowLineOf(T0 + 20 * H, { appliedMs: T0 + 60 * H, wonMs: T0 + 30 * H }), "pre_apply");
});

// ─── ② 場所 ───
t("場所: 伏せの線の中の番（in・時刻の挨拶）と段が分からない番は変えない", () => {
  for (const line of ["pre_apply", "applied", "won", null] as const) {
    assert.deepEqual(flowLinePlaceOf("in", line), { mark: null, station: null, locate: false }, `in ${line}`);
    assert.deepEqual(flowLinePlaceOf("timed_greeting", line), { mark: null, station: null, locate: false }, `timed_greeting ${line}`);
  }
  assert.deepEqual(flowLinePlaceOf("post_apply", null), { mark: null, station: null, locate: false });
  assert.deepEqual(flowLinePlaceOf(null, "won"), { mark: null, station: null, locate: false });
  assert.deepEqual(flowLinePlaceOf(undefined, "applied"), { mark: null, station: null, locate: false });
});
t("場所: 伏せの線の外の番＝成約の後 won・申込の後 applying（印 after）・まだ申込の前は地図に当てる（印 between）", () => {
  assert.deepEqual(flowLinePlaceOf("post_apply", "won"), { mark: "after", station: "won", locate: false });
  assert.deepEqual(flowLinePlaceOf("post_apply", "applied"), { mark: "after", station: "applying", locate: false });
  assert.deepEqual(flowLinePlaceOf("post_apply", "pre_apply"), { mark: "between", station: null, locate: true });
});
t("場所の駅は地図の駅: applying は主の道の出口（最後の駅）・won は主の道の後の成約の駅＝道のりが申込・成約に合流する", () => {
  for (const id of ["applying", "won"]) assert.ok(id in ROUTE_NODES, id);
  assert.equal(MAIN_ROUTE[MAIN_ROUTE.length - 1], "applying");
  assert.ok(!MAIN_ROUTE.includes("won"));
});

// ─── ③ 流れの線を LLM の材料の門に使わない ───
const files = new Map<string, string>();
for (const f of [...FLOW_LINE_GATE_FILES, FLOW_LINE_SCOPE_FILE, ...FLOW_LINE_PICK_FILES]) files.set(f, src(f));
const withFile = (f: string, s: string | null) => { const m = new Map<string, string | null>(files); m.set(f, s); return m; };
const whys = (l: FlowLineLeak[]) => l.map((x) => `${x.file}:${x.why}`);
t("自己点検（本物）: 門のファイル 9・伏せの式・番の選び 3 のどこにも流れの線が入っていない", () => {
  assert.equal(FLOW_LINE_GATE_FILES.length, 9);
  assert.equal(FLOW_LINE_PICK_FILES.length, 3);
  assert.deepEqual(flowLineLeaksOf(files), []);
  for (const k of Object.keys(FLOW_LINE_LEAK_JA)) assert.ok(FLOW_LINE_LEAK_JA[k as FlowLineLeak["why"]].length > 4, k);
});
t("悪い入力1: 門のファイルが流れの線を読み込む（import）→ 止める", () => {
  const f = "app/lib/conductor-turn-vectors-server.ts";
  const bad = `import { flowLineOf } from "./turn-flow-line";\n` + files.get(f)!;
  assert.deepEqual(whys(flowLineLeaksOf(withFile(f, bad))), [`${f}:gate_reads_flow`]);
});
t("悪い入力2: 門が流れの印で文を通す（between なら渡す）→ 止める", () => {
  const f = "app/lib/turn-application-gate.ts";
  const bad = files.get(f)! + `\nexport function openByFlow(t: { flowMark?: string | null }): boolean { if (t.flowMark === "between") return true; return false; }\n`;
  assert.deepEqual(whys(flowLineLeaksOf(withFile(f, bad))), [`${f}:gate_reads_flow`]);
});
t("悪い入力3: 伏せの線（scope の式）が流れの線を読む → 止める（名でも between の語でも）", () => {
  const f = FLOW_LINE_SCOPE_FILE, s = files.get(f)!;
  const stmt = flowLineScopeStatementOf(s)!;
  const bad1 = s.replace(stmt, `const scope = flowLine === "pre_apply" ? "in" : "post_apply";`);
  const bad2 = s.replace(stmt, `const scope = mark === "between" ? "in" : tAt >= firstApplied ? "post_apply" : "in";`);
  assert.notEqual(bad1, s);
  assert.deepEqual(whys(flowLineLeaksOf(withFile(f, bad1))), [`${f}:scope_reads_flow`]);
  assert.deepEqual(whys(flowLineLeaksOf(withFile(f, bad2))), [`${f}:scope_reads_flow`]);
});
t("悪い入力4: 試験の番の選びが scope でなく駅で選ぶ（駅のある番を通す）→ 止める", () => {
  const f = "scripts/lib/exam-pick-turns.ts", s = files.get(f)!;
  const gate = `if (t.scope !== "in") return PICK_SKIP.scope;`;
  assert.ok(s.includes(gate), "本物の門の行がある");
  const bad = s.replace(gate, `if (!t.station) return PICK_SKIP.scope;`);
  assert.deepEqual(whys(flowLineLeaksOf(withFile(f, bad))), [`${f}:pick_without_scope`]);
});
t("悪い入力（ほか）: 番の選びが流れの印を読む・見るファイルが無い・伏せの式が無い → 止める", () => {
  const f = "scripts/lib/full-record-solve.ts";
  const bad = files.get(f)! + `\nexport const passBetween = (t: { flowMark?: string | null }) => t.flowMark === "between";\n`;
  assert.deepEqual(whys(flowLineLeaksOf(withFile(f, bad))), [`${f}:pick_reads_flow`]);
  assert.deepEqual(whys(flowLineLeaksOf(withFile("app/lib/post-apply.ts", null))), ["app/lib/post-apply.ts:missing"]);
  assert.deepEqual(whys(flowLineLeaksOf(withFile(FLOW_LINE_SCOPE_FILE, "// scope の式が無い\nconst x = 1;\n"))), [`${FLOW_LINE_SCOPE_FILE}:missing`]);
});
t("自己点検の名の決まり: 注の中の名は数えない・前からある別の flow の名（STRATEGY_FLOW_LINE・flowMarks・sizes.flow・flowStage）は数えない", () => {
  assert.equal(FLOW_LINE_SYMBOL_RE.test(stripCodeComments("// flowLineOf は読まない\n/* flowMark */\nconst a = 1;\n")), false);
  assert.equal(FLOW_LINE_SYMBOL_RE.test(stripCodeComments("const u = \"https://x\"; flowLineOf(1, null);")), true, "注でない所は数える（https:// の後も）");
  for (const x of ["STRATEGY_FLOW_LINE", "flowMarks.msm = tm", "b.sizes.flow", "flowStage: ledger"]) assert.equal(FLOW_LINE_SYMBOL_RE.test(x), false, x);
  for (const x of ["turn-flow-line", "flowLine", "flowLinePlaceOf", "FULL_RECORD_FLOW_LINE", "FLOW_LINE_SWITCH", "t.flowMark"]) assert.equal(FLOW_LINE_SYMBOL_RE.test(x), true, x);
});
const gate: PickGate = { fullConvOf: () => "11111111-0000-0000-0000-000000000001", isTest: () => false, existing: [] };
const base: PickTurn = { conv: "11111111", at: iso(T0), status: "作り直せる（材料そろう）", act: "aix:estimate_sheet", joined: "first", station: "apply_prep" };
t("本物の番の選び: 流れの線で場所が付いた番（間の番・申込の後）も伏せの線の外のまま＝試験に選ばない・解かせない", () => {
  for (const extra of [{ flowLine: "pre_apply", flowMark: "between", station: "apply_prep" }, { flowLine: "applied", flowMark: "after", station: "applying" }, { flowLine: "won", flowMark: "after", station: "won" }]) {
    const turn = { ...base, ...extra, scope: "post_apply", status: "対象外:申込以降" } as PickTurn;
    assert.equal(pickSkipOf(turn, gate), PICK_SKIP.scope, JSON.stringify(extra));
    assert.equal(solveEligible({ ...turn, conv: turn.conv, at: turn.at }), false, JSON.stringify(extra));
  }
  const inTurn = { ...base, scope: "in" } as PickTurn;
  assert.notEqual(pickSkipOf(inTurn, gate), PICK_SKIP.scope, "比べ: 伏せの線の中の番は scope で外さない");
  assert.equal(solveEligible({ ...inTurn, conv: inTurn.conv, at: inTurn.at }), true);
});

// ─── ④ full-record-turns のつなぎ ───
const frt = src("scripts/full-record-turns.ts");
const code = stripCodeComments(frt);
t("つなぎ: 流れの線の関数を app/lib/turn-flow-line から読み、スイッチは main で1回だけ読む", () => {
  assert.ok(/import \{ flowLineOn, flowLineRecordsOf, flowLineOf, flowLinePlaceOf, type FlowLine, type FlowMark \} from "\.\.\/app\/lib\/turn-flow-line";/.test(frt));
  assert.equal((code.match(/flowLineOn\(/g) ?? []).length, 1);
  assert.ok(/const FLOW_LINE = flowLineOn\(\);/.test(code));
});
t("つなぎ: scope（伏せの線）と status の式は ⑦ の前と同じ1文（1字も変えない）", () => {
  assert.equal(flowLineScopeStatementOf(frt), `const scope = tAt >= firstApplied || tAt >= outMs || (gateRec && turnApplicationReason(gateRec, t.at)) ? "post_apply" : /greeting_viewing/.test(t.act) && jd(tAt) !== jd(Date.parse(t.lastCustAt)) ? "timed_greeting" : "in";`);
  assert.ok(frt.includes(`const status = scope === "post_apply" ? "対象外:申込以降" : scope === "timed_greeting" ? "対象外:時刻で送った挨拶" : hole ?`));
});
t("つなぎ: 流れの線の所は駅と分かれ道と2つの欄だけを決める（文・候補・一致・穴・型・内覧までの日数・scope・status に触れない）", () => {
  const i = code.indexOf("if (flowRec) {"), j = code.indexOf("const gaps = materialGapsAt(T, fd);");
  assert.ok(i > 0 && j > i, "流れの線の所が scope の in の所の後・gaps の前にある");
  assert.ok(code.indexOf(`if (scope === "in") {`) < i);
  const block = code.slice(i, j);
  for (const bad of ["turnText", "mapNext", "agree", "hole", "routeType", "daysToViewing", "scope =", "status", "signal"]) assert.ok(!block.includes(bad), `流れの線の所に ${bad} がある`);
  assert.ok(block.includes("flowLinePlaceOf(scope, flowLine)"));
  assert.ok(code.indexOf("const status = scope ===") > j, "status は流れの線の後でも scope だけで決まる");
});
t("つなぎ: off は今までと同じ形（欄を足さない・出来事を読まない）", () => {
  assert.ok(code.includes("...(flowRec ? { flowLine, flowMark } : {})"));
  assert.ok(/FLOW_LINE \? sb\.from\("outcome_events"\)\.select\("kind, at"\)/.test(code));
  assert.ok(/const flowRec = FLOW_LINE \? flowLineRecordsOf\(/.test(code));
  assert.equal((code.match(/flowRec \?/g) ?? []).length, 1, "欄を足すのは1か所");
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
