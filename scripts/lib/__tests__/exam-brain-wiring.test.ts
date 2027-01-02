// 実行: npx tsx scripts/lib/__tests__/exam-brain-wiring.test.ts（2027-01-02 作業員W2・台帳 #2233・KB cb9a0410・56470b45・LLM も DB も使わない）
// 試験のブレインの鎖が途中で切れていないか: 晩の段（外れ1番ずつの予想・控え exam-brain/pick-<晩>.json）→ 出口の計画がその並びで1本だけの組を積む（applyPicks）
//   → 朝の答え合わせ（morningPickCheck・score-<晩>.json・quality_daily exit_chain:brain_*）→ 次の晩の必ず読む物（calibLinesOf）→ 見張りの行 → 絶対に見る物（出口の数の行）。
//   竹内さん 01/02 17時台「試験用のブレインをちゃんと使うっていうのがもう絶対やから、これも絶対なくならへんようにせなあかへん」。
//   部品の試験（exam-pick・exam-pick-score・exit-chain-watch）が通っても、晩の段・計画の呼び出し・見張りの行・絶対に見る物のどれかが外れると、黙って使われなくなる
//   （12月の型「作った部品が届いていない」）。
// 見方: 字の有無でなく、注を落として出し直した JS を文として読み直し、import と呼び出しを見る（前に // の注の中の字で通ってしまった事がある・使わない import は出し直しで消える）。
//   動きで見られる所（晩の段の並び・見張りの判定・絶対に見る物の行）は部品を動かして見る。
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import { nightZeroCostSteps } from "../exam-night-jobs";
import { splitNightSteps } from "../night-side-lane";
import { IMPROVE_FLOW_BOTTLENECKS, isMustPassName, judgeFlow, NIGHT_MUST_PASS, type FlowFacts } from "../improve-flow-bottlenecks";
import { nightOutNameOf } from "../night-out";
import { GATE_TESTS } from "../changed-tests";
import { MUST_SEE, mustSeeLines, mustSeeRows } from "../must-see";
import { EXAM_BRAIN_ID, EXIT_CHAIN_ID, readExitChainFiles, type ExitChainFacts } from "../exit-chain-watch";
import { EXIT_PLAN_DIR } from "../exit-plan";
import { PICK_DIR } from "../exam-pick";
import { oneLabelOf } from "../one-only";

let ok = 0;
const t = (name: string, f: () => void) => { try { f(); ok++; } catch (e) { console.error(`✗ ${name}\n  ${e instanceof Error ? e.message : e}`); process.exitCode = 1; } };
const S = join(__dirname, "..", "..");

// ─── 読み方（注を落として出し直し → もう一度文として読む） ───
type Src = { name: string; sf: ts.SourceFile; diags: string[] };
function parseSrc(name: string, text: string): Src {
  const out = ts.transpileModule(text, { reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, removeComments: true } });
  return { name, sf: ts.createSourceFile(`${name}.js`, out.outputText, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS), diags: (out.diagnostics ?? []).map((d) => ts.flattenDiagnosticMessageText(d.messageText, " ")) };
}
const srcOf = (rel: string): Src | null => (existsSync(join(S, rel)) ? parseSrc(rel, readFileSync(join(S, rel), "utf8")) : null);
const walk = (n: ts.Node, f: (x: ts.Node) => void) => { f(n); ts.forEachChild(n, (c) => walk(c, f)); };
const specOf = (e: ts.Expression | undefined): string | null => (e && ts.isStringLiteralLike(e) ? e.text : null);
const dynImportOf = (e: ts.Expression): ts.CallExpression | null => {
  const x = ts.isAwaitExpression(e) ? e.expression : e;
  return ts.isCallExpression(x) && x.expression.kind === ts.SyntaxKind.ImportKeyword ? x : null;
};
/** mod（from の字に当てる）から name を取り込んだ手元の名（別名・名前空間・await import の分け取りも） */
function importedAs(s: Src, mod: RegExp, name: string): { locals: Set<string>; ns: Set<string> } {
  const locals = new Set<string>(), ns = new Set<string>();
  for (const st of s.sf.statements) {
    if (!ts.isImportDeclaration(st) || !mod.test(specOf(st.moduleSpecifier) ?? "")) continue;
    const nb = st.importClause?.namedBindings;
    if (nb && ts.isNamedImports(nb)) { for (const el of nb.elements) if ((el.propertyName ?? el.name).text === name) locals.add(el.name.text); }
    else if (nb && ts.isNamespaceImport(nb)) ns.add(nb.name.text);
  }
  walk(s.sf, (n) => {
    if (!ts.isVariableDeclaration(n) || !n.initializer) return;
    const c = dynImportOf(n.initializer);
    if (!c || !mod.test(specOf(c.arguments[0]) ?? "")) return;
    if (ts.isIdentifier(n.name)) ns.add(n.name.text);
    else if (ts.isObjectBindingPattern(n.name)) for (const el of n.name.elements) { const key = el.propertyName ?? el.name; if (ts.isIdentifier(key) && key.text === name && ts.isIdentifier(el.name)) locals.add(el.name.text); }
  });
  return { locals, ns };
}
/** mod から取り込んだ name の呼び出し（手元の名・名前空間の .name） */
function callsOf(s: Src, mod: RegExp, name: string): ts.CallExpression[] {
  const { locals, ns } = importedAs(s, mod, name), out: ts.CallExpression[] = [];
  walk(s.sf, (n) => {
    if (!ts.isCallExpression(n)) return;
    const e = n.expression;
    if (ts.isIdentifier(e) && locals.has(e.text)) out.push(n);
    else if (ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression) && ns.has(e.expression.text) && e.name.text === name) out.push(n);
  });
  return out;
}
/** mod から取り込んだ name を値として使っている所の数（呼び出しでなくてもよい・定数など。取り込みの字そのものは数えない） */
function refsOf(s: Src, mod: RegExp, name: string): number {
  const { locals, ns } = importedAs(s, mod, name);
  let k = 0;
  walk(s.sf, (n) => {
    if (ts.isIdentifier(n) && locals.has(n.text) && !ts.isImportSpecifier(n.parent) && !ts.isBindingElement(n.parent)) k++;
    else if (ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression) && ns.has(n.expression.text) && n.name.text === name) k++;
  });
  return k;
}
/** 同じファイルの中の関数（import でない名）の呼び出し */
function localCallsOf(s: Src, name: string): ts.CallExpression[] {
  const out: ts.CallExpression[] = [];
  walk(s.sf, (n) => { if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name) out.push(n); });
  return out;
}
/** 返りの値を捨てていない（文として呼んで終わり・void でない） */
function valueUsed(c: ts.Node): boolean {
  let n: ts.Node = c;
  while (ts.isAwaitExpression(n.parent) || ts.isParenthesizedExpression(n.parent) || ts.isNonNullExpression(n.parent)) n = n.parent;
  return !ts.isExpressionStatement(n.parent) && !ts.isVoidExpression(n.parent);
}
/** quality_daily に書く所: .from("quality_daily") の呼び出しか、組ごとに書く部品（scripts/lib/quality-daily-write の upsertQdGroups）の呼び出し */
function qdWrites(s: Src): ts.CallExpression[] {
  const out: ts.CallExpression[] = [...callsOf(s, /^\.\/lib\/quality-daily-write(\.js|\.ts)?$/, "upsertQdGroups")];
  walk(s.sf, (n) => { if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === "from" && specOf(n.arguments[0]) === "quality_daily") out.push(n); });
  return out;
}
/** name の関数の宣言（function name() / const name = () =>）の本体 */
function fnBody(s: Src, name: string): ts.Node | null {
  let body: ts.Node | null = null;
  walk(s.sf, (n) => {
    if (body) return;
    if (ts.isFunctionDeclaration(n) && n.name?.text === name && n.body) body = n.body;
    else if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name && n.initializer && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))) body = n.initializer.body;
  });
  return body;
}
const within = (outer: ts.Node, inner: ts.Node) => inner.pos >= outer.pos && inner.end <= outer.end;
const first = (xs: readonly ts.Node[]) => (xs.length ? Math.min(...xs.map((x) => x.getStart())) : -1);
const last = (xs: readonly ts.Node[]) => (xs.length ? Math.max(...xs.map((x) => x.getStart())) : -1);
const PICK = /^\.\/lib\/exam-pick(\.js|\.ts)?$/, SCORE = /^\.\/lib\/exam-pick-score(\.js|\.ts)?$/;

t("自己点検（読み方）: 注の中の字・取り込んだだけ・別の部品・同じ名の手元の関数・字の中の名は数えない／別名・名前空間・await import は数える", () => {
  const n = (code: string, mod = PICK, name = "applyPicks") => callsOf(parseSrc("x", code), mod, name).length;
  assert.equal(n(`import { applyPicks } from "./lib/exam-pick";\n// applyPicks(stack, pick, o);\nconst a = 1;`), 0, "注の中の呼び出し");
  assert.equal(n(`import { applyPicks } from "./lib/exam-pick";\n/* const r = applyPicks(1, 2, 3); */\nconst a = 1;`), 0, "かたまりの注の中の呼び出し");
  assert.equal(n(`import { applyPicks } from "./lib/exam-pick";\nconst a = 1;`), 0, "取り込んだだけ");
  assert.equal(n(`import { applyPicks } from "./lib/other";\napplyPicks(1, 2, 3);`), 0, "別の部品");
  assert.equal(n(`function applyPicks(a, b, c) { return a; }\napplyPicks(1, 2, 3);`), 0, "同じ名の手元の関数");
  assert.equal(n(`import { applyPicks } from "./lib/exam-pick";\nconst s = "applyPicks(stack)"; console.log(s, applyPicks);`), 0, "字の中の名・呼ばずに渡すだけ");
  assert.equal(n(`import { applyPicks } from "./lib/exam-pick";\nconst r = applyPicks(1, 2, 3);`), 1);
  assert.equal(n(`import { applyPicks as ap } from "./lib/exam-pick";\nconst r = ap(1, 2, 3);`), 1, "別名");
  assert.equal(n(`import * as EP from "./lib/exam-pick";\nconst r = EP.applyPicks(1, 2, 3);`), 1, "名前空間");
  assert.equal(n(`async function m() { const { applyPicks: ap } = await import("./lib/exam-pick"); return ap(1, 2, 3); }`), 1, "await import の分け取り");
  assert.equal(n(`import { applyPicks } from "./lib/exam-pick.ts";\nconst r = applyPicks(1, 2, 3);`), 1, "拡張子つきの from");
  const v = (code: string) => valueUsed(callsOf(parseSrc("x", code), PICK, "applyPicks")[0]);
  assert.equal(v(`import { applyPicks } from "./lib/exam-pick";\napplyPicks(1, 2, 3);`), false, "返りを捨てた呼び出し");
  assert.equal(v(`import { applyPicks } from "./lib/exam-pick";\nvoid applyPicks(1, 2, 3);`), false, "void");
  assert.equal(v(`import { applyPicks } from "./lib/exam-pick";\nconst { stack } = applyPicks(1, 2, 3);`), true);
  assert.equal(refsOf(parseSrc("x", `import { PICK_DIR } from "./lib/exam-pick";\nconst d = PICK_DIR + "/x";`), PICK, "PICK_DIR"), 1, "定数の使い");
  assert.equal(refsOf(parseSrc("x", `import { PICK_DIR } from "./lib/exam-pick";\n// const d = PICK_DIR;`), PICK, "PICK_DIR"), 0, "注の中の定数");
  assert.equal(qdWrites(parseSrc("x", `// await sb.from("quality_daily").upsert(rows);\nconst a = 1;`)).length, 0, "注の中の書き込み");
  assert.ok(parseSrc("x", "const a = (1 + ;").diags.length > 0, "壊れた文は止まる");
});

// ─── 1. 出口の計画が試験のブレインの控えを読み、並べに使う（scripts/exit-plan.ts） ───
const plan = srcOf("exit-plan.ts");
t("出口の計画（scripts/exit-plan.ts）: 文として読める", () => { assert.ok(plan, "scripts/exit-plan.ts が無い"); assert.deepEqual(plan!.diags, []); });
t("出口の計画: 控え pick-<晩>.json を読み（pickFileOf・readPickFile・pickOfJson のどれか）、applyPicks（scripts/lib/exam-pick.ts）に渡して、その返りで積む（積む依頼 exitAddArgv より前）", () => {
  assert.ok(plan);
  const reads = [...callsOf(plan!, PICK, "pickFileOf"), ...callsOf(plan!, SCORE, "readPickFile"), ...callsOf(plan!, SCORE, "pickOfJson")];
  const ap = callsOf(plan!, PICK, "applyPicks"), add = callsOf(plan!, /^\.\/lib\/exit-plan(\.js|\.ts)?$/, "exitAddArgv");
  assert.ok(reads.length > 0, "控えを読む呼び出しが無い（pickFileOf／readPickFile／pickOfJson）");
  assert.ok(ap.length > 0, "applyPicks を scripts/lib/exam-pick から取り込んで呼んでいない");
  assert.ok(ap.every(valueUsed), "applyPicks の返り（並べ直した stack）を捨てている");
  assert.ok(add.length > 0, "積む依頼 exitAddArgv の呼び出しが無い（鎖の形が変わった＝この試験も直す）");
  assert.ok(first(reads) < first(ap), "控えを読むより前に applyPicks を呼んでいる");
  assert.ok(first(ap) < first(add), "applyPicks が積む依頼（exitAddArgv）より後＝並べに使っていない");
});
t("出口の計画: 積んだ回の控えに、並べに使った試験のブレインの控えの晩（runs[].brain.night）を残す（見張りの④がこの字を読む）", () => {
  assert.ok(plan);
  let found = false;
  walk(plan!.sf, (n) => {
    if (!ts.isPropertyAssignment(n) || !ts.isIdentifier(n.name) || n.name.text !== "brain" || !ts.isObjectLiteralExpression(n.initializer)) return;
    if (n.initializer.properties.some((p) => p.name && ts.isIdentifier(p.name) && p.name.text === "night")) found = true;
  });
  assert.ok(found, "runs[] の brain: { night } が無い");
});
t("出口の計画 --write: 朝の答え合わせ（morningPickCheck）→ 3行（brainQdRowsOf: exit_chain:brain_used・brain_hit・brain_build）→ quality_daily に書く、の順", () => {
  assert.ok(plan);
  const mc = callsOf(plan!, SCORE, "morningPickCheck"), rows = callsOf(plan!, SCORE, "brainQdRowsOf"), qd = qdWrites(plan!);
  assert.ok(mc.length > 0 && mc.every(valueUsed), "morningPickCheck を scripts/lib/exam-pick-score から呼んで、返り（答え合わせ）を使っていない");
  assert.ok(rows.length > 0 && rows.every(valueUsed), "brainQdRowsOf を呼んで、返りの行を使っていない");
  assert.ok(qd.length > 0, "quality_daily に書く所が無い");
  assert.ok(first(mc) < first(rows), "答え合わせより前に3行を作っている");
  assert.ok(first(rows) < last(qd), "3行を作るのが quality_daily に書くより後");
});

// ─── 2. 晩の段に試験のブレインの台本（scripts/exam-pick.ts）がある ───
const pickCli = srcOf("exam-pick.ts");
t("晩の段: 外れの層のすぐ後に1段だけ・--llm と --write・上限 $0.6 と 8分・並べる道でなく鎖（出口の計画より必ず先に済む）", () => {
  const xs = nightZeroCostSteps("x.json", { env: {} });
  const at = xs.findIndex((x) => x.args[0] === "scripts/exam-pick.ts"), ml = xs.findIndex((x) => x.args[0] === "scripts/audit-miss-layer.ts");
  assert.equal(xs.filter((x) => x.args[0] === "scripts/exam-pick.ts").length, 1, "1晩に1段");
  assert.ok(ml >= 0 && at === ml + 1, `外れの層（${ml}）のすぐ後でない（${at}）`);
  assert.ok(["--llm", "--write", "--max-usd=0.6", "--budget-min=8"].every((a) => xs[at].args.includes(a)), xs[at].args.join(" "));
  const sp = splitNightSteps(xs, {});
  assert.ok(sp.chain.some((x) => x.args[0] === "scripts/exam-pick.ts") && !sp.side.some((x) => x.args[0] === "scripts/exam-pick.ts"), "並べる道に出た（出口の計画より先に済む保証が無い）");
  assert.equal(nightZeroCostSteps("x.json", { env: { REPLY_MISS_CHAIN_NIGHT: "off" } }).filter((x) => x.args[0] === "scripts/exam-pick.ts").length, 1, "返信の外れの連鎖を止めても残る");
});
t("晩の段の係: 係（exam-conductor.ts）が晩の段の一覧（nightZeroCostSteps）を呼ぶ", () => {
  const c = srcOf("exam-conductor.ts");
  assert.ok(c, "scripts/exam-conductor.ts が無い");
  assert.ok(callsOf(c!, /^\.\/lib\/exam-night-jobs(\.js|\.ts)?$/, "nightZeroCostSteps").length > 0, "係が晩の段の一覧を呼んでいない");
});
t("必ず通る段（NIGHT_MUST_PASS）: 3本とも晩の鎖に出力の名であり、並べる道に無い・流れの点検の晩の数え（nightJobFacts）が nightOutTally（必ず通る段の数えを含む）を呼ぶ", () => {
  const xs = nightZeroCostSteps("x.json", { env: {} }), used = new Set<string>(), names = xs.map((x) => nightOutNameOf(x.args, used));
  const side = new Set(splitNightSteps(xs, {}).side.map((x) => x.args[0]));
  for (const p of NIGHT_MUST_PASS) {
    const i = names.findIndex((nm) => isMustPassName(p.base, nm));
    assert.ok(i >= 0, `晩の鎖に無い（台本の名を変えた？）: ${p.base}`);
    assert.ok(!side.has(xs[i].args[0]), `並べる道に出た（出力の名と止まりの判定が変わる）: ${p.base}`);
  }
  const c = srcOf("check-improve-flow.ts"), body = c ? fnBody(c, "nightJobFacts") : null;
  assert.ok(body, "check-improve-flow.ts の nightJobFacts が無い");
  assert.ok(callsOf(c!, /^\.\/lib\/improve-flow-bottlenecks(\.js|\.ts)?$/, "nightOutTally").some((x) => within(body!, x) && valueUsed(x)), "nightJobFacts が nightOutTally を呼んで返りを使っていない（必ず通る段が流れの点検に届かない）");
});
t("関所: この試験（exam-brain-wiring）が関所の名簿（GATE_TESTS＝gate-tests.yml の for）にある＝main への push ごとに GitHub でも回る", () => {
  assert.ok(GATE_TESTS.includes("scripts/lib/__tests__/exam-brain-wiring.test.ts"), "関所の名簿から外れた");
});
t("試験のブレインの台本（scripts/exam-pick.ts）: ある・文として読める・控えの置き場（pickFileOf／PICK_DIR）に書く・前の晩の答え合わせを必ず読む物に入れる（calibLinesOf／pickScorePathOf）", () => {
  assert.ok(pickCli, "scripts/exam-pick.ts が無い（晩の段が空を回す）");
  assert.deepEqual(pickCli!.diags, []);
  assert.ok(refsOf(pickCli!, PICK, "pickFileOf") + refsOf(pickCli!, PICK, "PICK_DIR") > 0, "控えの置き場を scripts/lib/exam-pick から取っていない（見張りと出口の計画が読む場所とずれる）");
  const cal = callsOf(pickCli!, SCORE, "calibLinesOf");
  assert.ok(cal.length + refsOf(pickCli!, SCORE, "pickScorePathOf") > 0, "前の晩の答え合わせ（score-<晩>.json）を読んでいない＝当たり外れが次の晩に戻らない");
  const head = callsOf(pickCli!, PICK, "buildHead");
  assert.ok(head.length > 0, "必ず読む物（buildHead）を作っていない");
  assert.ok(cal.length === 0 || first(cal) < first(head), "当たり外れを読むのが必ず読む物を作るより後");
});

// ─── 3・4. 見張りの行と絶対に見る物（部品を動かして見る・置き場は本物の読み手で読む） ───
const H = 3_600_000;
const NOW = Date.parse("2027-01-04T10:00:00+09:00"); // 01/03 の晩が終わった朝（始めた晩 01/02 の後）
const NIGHT = "2027-01-03", MMDD = "0103";
const LABEL = oneLabelOf("SW_A", MMDD);
const rows = IMPROVE_FLOW_BOTTLENECKS.filter((r) => r.id === EXIT_CHAIN_ID || r.id === EXAM_BRAIN_ID);
const world = (o: { pick: boolean; brainNight: string | null }) => {
  const d = mkdtempSync(join(tmpdir(), "exam-brain-wire-"));
  try {
    mkdirSync(join(d, EXIT_PLAN_DIR), { recursive: true });
    writeFileSync(join(d, EXIT_PLAN_DIR, `${NIGHT}.json`), JSON.stringify({ v: 1, night: NIGHT, runs: [{ at: new Date(NOW - 6 * H).toISOString(), main: "rt-main-0103", mainReady: true, line: "", queued: [LABEL], refused: [], slots: 3, brain: { night: o.brainNight, used: o.brainNight ? ["SW_A"] : [], aimed: [], note: "" } }], rows: [{ code: "stacked", sw: "SW_A" }, { code: "live", sw: "SW_L" }] }));
    if (o.pick) {
      mkdirSync(join(d, PICK_DIR), { recursive: true });
      writeFileSync(join(d, PICK_DIR, `pick-${NIGHT}.json`), JSON.stringify({ v: 1, night: NIGHT, at: new Date(NOW - 10 * H).toISOString(), basedOn: "rt-main-0103", mode: "on", head: { chars: 4000, hash: "h", sections: [] }, misses: [{ id: "q1", turn: null, weight: 1, state: "miss", why: "作り話の訳", layer: "木", think: "作り話", picks: [{ sw: "SW_A", p: 0.6, how: "作り話" }], refs: [], build: null }], failed: [], rank: [{ sw: "SW_A", score: 0.6, ids: ["q1"] }], usage: { calls: 1, usd: 0.01, hit: 0 } }));
    }
    const facts: ExitChainFacts = { ...readExitChainFiles(d, NOW), autoOn: [{ day: "2027-01-03", sw: "SW_Z" }], judge: { day: "2027-01-04", read: 0, dropped: 0 } };
    const res = judgeFlow({ nowMs: NOW, exitChain: facts } as unknown as FlowFacts, rows);
    return { facts, res, by: new Map(res.map((r) => [r.id, r] as const)) };
  } finally { rmSync(d, { recursive: true, force: true }); }
};
t("見張りの行: 流れの点検の正本に「試験のブレインが使われた」（exam_brain_used・台帳 #2233）と出口の数（exit_chain）の2行がある", () => {
  assert.deepEqual(rows.map((r) => r.id).sort(), [EXAM_BRAIN_ID, EXIT_CHAIN_ID].sort());
  assert.equal(rows.find((r) => r.id === EXAM_BRAIN_ID)!.ledgerItem, 2233);
});
t("見張り ①: 晩に1本だけの組を積んだのに控え pick-<晩>.json が無い → 試験のブレインの行も出口の数の行も赤", () => {
  const w = world({ pick: false, brainNight: null });
  assert.equal(w.facts.brain?.nights.length, 0);
  assert.equal(w.by.get(EXAM_BRAIN_ID)?.state, "bad", w.by.get(EXAM_BRAIN_ID)?.why);
  assert.match(w.by.get(EXAM_BRAIN_ID)!.why, new RegExp(`pick-${NIGHT}\\.json が無い（01-03 の晩に積んだ 1本は試験のブレインの予想なしで並んだ）`));
  assert.equal(w.by.get(EXIT_CHAIN_ID)?.state, "bad", w.by.get(EXIT_CHAIN_ID)?.why);
  assert.match(w.by.get(EXIT_CHAIN_ID)!.why, /^切れた手: 試験のブレイン（/);
});
t("見張り ④: 控えはあるのに、出口の計画の積んだ回が控え無しで並べた（runs[].brain.night が空）→ 赤", () => {
  const w = world({ pick: true, brainNight: null });
  assert.equal(w.by.get(EXAM_BRAIN_ID)?.state, "bad", w.by.get(EXAM_BRAIN_ID)?.why);
  assert.match(w.by.get(EXAM_BRAIN_ID)!.why, /^01-03 の控えはあるのに、出口の計画が並べに使っていない/);
});
t("見張り: 控えがあり、計画がその控えで並べ、積んだ組が並びから出ている → 試験のブレインの行は緑・出口の数の行に切れは出ない", () => {
  const w = world({ pick: true, brainNight: NIGHT });
  assert.equal(w.by.get(EXAM_BRAIN_ID)?.state, "ok", w.by.get(EXAM_BRAIN_ID)?.why);
  assert.doesNotMatch(w.by.get(EXIT_CHAIN_ID)!.why, /切れた手: 試験のブレイン/);
  assert.match(w.by.get(EXIT_CHAIN_ID)!.why, /試験のブレイン 01-03 外れ 1番・並びから積んだ 1\/1本/);
});
t("絶対に見る物: 出口の数（exit_chain・always）が一覧にあり、試験のブレインの切れが出口の数の行の訳に出る（本数は増やさない）", () => {
  const m = MUST_SEE.find((x) => x.id === EXIT_CHAIN_ID);
  assert.ok(m?.always, "出口の数の行が一覧に無い・always でない");
  assert.ok(!MUST_SEE.some((x) => x.id === EXAM_BRAIN_ID), "試験のブレインの行を一覧に足した（出口の数の行の中に入れる決め）");
  const w = world({ pick: false, brainNight: null }), r = mustSeeRows(w.res).find((x) => x.id === EXIT_CHAIN_ID)!;
  assert.equal(r.state, "bad"); assert.match(r.reason, /切れた手: 試験のブレイン/);
  const lines = mustSeeLines(w.res), top = lines.find((l) => l.includes("出口の数"));
  assert.ok(top && /切れた手: 試験のブレイン/.test(top), lines.join("\n"));
  const gl = mustSeeLines(world({ pick: true, brainNight: NIGHT }).res).find((l) => l.includes("出口の数"));
  assert.ok(gl && /試験のブレイン 01-03/.test(gl), "緑の時も出口の数の行に試験のブレインの数が出る");
});
t("流れの点検の台本（check-improve-flow.ts）: 出口の数の事実（exitChainFacts）が控えの読み手（readExitChainFiles）を呼び、点検の事実の exitChain に入る", () => {
  const c = srcOf("check-improve-flow.ts");
  assert.ok(c); assert.deepEqual(c!.diags, []);
  const body = fnBody(c!, "exitChainFacts");
  assert.ok(body, "exitChainFacts が無い");
  const rd = callsOf(c!, /^\.\/lib\/exit-chain-watch(\.js|\.ts)?$/, "readExitChainFiles");
  assert.ok(rd.some((x) => within(body!, x) && valueUsed(x)), "exitChainFacts の中で readExitChainFiles を呼んで返りを使っていない");
  let wired = false;
  const calls = localCallsOf(c!, "exitChainFacts");
  walk(c!.sf, (n) => { if (ts.isPropertyAssignment(n) && ts.isIdentifier(n.name) && n.name.text === "exitChain" && calls.some((x) => within(n, x))) wired = true; });
  assert.ok(wired, "点検の事実の exitChain: に exitChainFacts の呼び出しが無い");
});

console.log(`exam-brain-wiring ok ${ok}`);
