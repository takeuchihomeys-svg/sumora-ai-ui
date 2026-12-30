// 2026-12-30 統括役（台帳 #1770 (2)・KB 5e4aef1e）: 届くの数え方の構造（印の後にブレインの入力から落ちる道・ブレインの入力を作った後に付く印）
// 実行: npx tsx app/lib/__tests__/part-reach-drop.test.ts
// 見る物（構造）: 落ちうる塊の名が brain-core の d("…") と速い道・場面の表でそろう・印の行が落ちうる塊を読む部品は PART_DROP_BLOCK に書く（表の行は全部 brain-core で裏が取れる）・
//   ブレインの入力を作った後に付く印の部品は via か mech を持つ（brain-core の直の印と、後で印の箱を渡す部品の file の両方）・
//   速い道で落とした番は届く false／戻り道で読み直した番と流れの合図の文字列は true・仕組みの印は届くを数えない・悪い入力（表から1本抜く・via を外す）を止める
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FAST_DROP_MATERIALS } from "../brain-fast-slow";
import { BRAIN_SCENE_DROP } from "../brain-scene";
import { PART_DROP_BLOCK, PART_ROWS, PART_SPEC, fastDroppedBlocksOf, partReachOf, partReachTable, type PartSpec, type ReachTurn } from "../part-reach";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log(`ok - ${name}`); } catch (e) { fail++; console.log(`NG - ${name}\n   ${(e as Error).message}`); } };
const ROOT = join(__dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const CORE = read("app/lib/brain-core.ts").split(/\r?\n/);

/** brain-core の落ちうる塊の変数 → buildCustomerSpecific の d("…") の名 */
const BLOCK_VARS: Readonly<Record<string, string>> = {
  templatesText: "templates", examplesText: "examples", judgeExamplesText: "judgeExamples", routeTypeText: "routeType",
  ragKnowledgeText: "ragKnowledge", winningPatternsText: "winning", contractExamplesPhaseText: "contractExamples",
};
const word = (v: string) => new RegExp(`(?<![A-Za-z0-9_])${v}(?![A-Za-z0-9_])`);
const MARK_RE = /materialMarks(?:\.([a-z][a-z0-9_]*)|\["([a-z][a-z0-9_]*)"\])\s*=(?!=)/g;
const marksOnLine = (ln: string): string[] => [...ln.matchAll(MARK_RE)].map((m) => m[1] ?? m[2]);
const partOfMark = (mk: string) => PART_ROWS.find((r) => r.mark === mk) ?? null;

/** 印の行が落ちうる塊の変数を読むのに表に無い／表の塊と違う・表の行なのに brain-core で裏が取れない（印の箱を渡して呼ぶ関数の中で付く印も行の印に数える） */
function dropTableProblems(lines: readonly string[], table: Readonly<Record<string, string>>): string[] {
  const out: string[] = [];
  const confirmed = new Set<string>();
  lines.forEach((ln, i) => {
    const mks = [...new Set([...marksOnLine(ln), ...marksViaCallsOnLine(ln)])];
    if (!mks.length) return;
    for (const [v, blk] of Object.entries(BLOCK_VARS)) {
      if (!word(v).test(ln)) continue;
      for (const mk of mks) {
        const p = partOfMark(mk);
        if (!p) continue;
        if (table[p.key] !== blk) out.push(`brain-core ${i + 1}行: 印 ${mk} は塊 ${blk}（${v}）を読む＝部品 ${p.key} を PART_DROP_BLOCK に ${blk} で書く（今 ${table[p.key] ?? "無し"}）`);
        else confirmed.add(p.key);
      }
    }
  });
  for (const k of Object.keys(table)) if (!confirmed.has(k)) out.push(`PART_DROP_BLOCK の ${k} は brain-core の印の行で塊を読んでいない（印を塊が空でない番だけに付けるか・表から外す）`);
  return out;
}

/** ブレインの入力を作った所（let userContent =）より後に付く印 */
const BOUNDARY = CORE.findIndex((ln) => /\blet userContent = /.test(ln));
function directPostMarks(lines: readonly string[], boundary: number): Array<{ mk: string; line: number }> {
  const out: Array<{ mk: string; line: number }> = [];
  lines.forEach((ln, i) => { if (i > boundary) for (const mk of marksOnLine(ln)) out.push({ mk, line: i + 1 }); });
  return out;
}
/** 後で印の箱（markSink・materialMarks）を渡す行が読む部品の file（動的 import と、上の静的 import から関数の名で引く） */
const STATIC_IMPORTS: Array<{ names: string[]; mod: string }> = CORE.flatMap((ln) => {
  const m = /^import \{([^}]*)\} from "@\/app\/lib\/([a-z0-9-]+)";/.exec(ln);
  return m ? [{ names: m[1].split(",").map((s) => s.replace(/\btype\b/, "").trim().split(/\s+as\s+/).pop()!.trim()).filter(Boolean), mod: m[2] }] : [];
});
/** 印の箱（markSink・materialMarks）を渡す行が呼ぶ部品の file の関数（動的 import の (await import("…")).名( と、上の静的 import の名( の両方） */
function sinkCallsOnLine(ln: string): Map<string, Set<string>> {
  const per = new Map<string, Set<string>>();
  if (!/\bmarkSink\b|marks: materialMarks|\(materialMarks,/.test(ln)) return per;
  const add = (mod: string, fn: string) => { if (!per.has(mod)) per.set(mod, new Set()); per.get(mod)!.add(fn); };
  for (const m of ln.matchAll(/import\("@\/app\/lib\/([a-z0-9-]+)"\)\)\.([A-Za-z0-9_]+)\(/g)) add(m[1], m[2]);
  for (const si of STATIC_IMPORTS) for (const n of si.names) if (n && new RegExp(`(?<![A-Za-z0-9_.])${n}\\(`).test(ln)) add(si.mod, n);
  return per;
}
function marksViaCallsOnLine(ln: string): string[] {
  return [...sinkCallsOnLine(ln)].flatMap(([mod, fns]) => marksSetInModule(bodiesOf(read(`app/lib/${mod}.ts`), [...fns])));
}
function sinkModulesAfter(lines: readonly string[], boundary: number): Array<{ mod: string; fns: string[]; line: number }> {
  const out: Array<{ mod: string; fns: string[]; line: number }> = [];
  lines.forEach((ln, i) => { if (i > boundary) for (const [mod, fns] of sinkCallsOnLine(ln)) out.push({ mod, fns: [...fns], line: i + 1 }); });
  return out;
}
/** file の中の関数・値の中身（function 名／const 名 = から次の頭の定義まで）。呼んだ関数の中身＋その中で使う同じ file の頭の定義（1段）だけを読む */
function bodiesOf(src: string, names: readonly string[]): string {
  const lines = src.split(/\r?\n/);
  const starts: Array<{ name: string; i: number }> = [];
  lines.forEach((ln, i) => { const m = /^(?:export\s+)?(?:async\s+)?function\*?\s+([A-Za-z0-9_]+)|^(?:export\s+)?(?:const|let)\s+([A-Za-z0-9_]+)\b/.exec(ln); if (m) starts.push({ name: m[1] ?? m[2], i }); });
  const bodyOf = (name: string) => { const k = starts.findIndex((s) => s.name === name); return k < 0 ? "" : lines.slice(starts[k].i, starts[k + 1]?.i ?? lines.length).join("\n"); };
  const seen = new Set<string>();
  let out = "";
  const visit = (n: string, depth: number) => {
    if (seen.has(n)) return;
    seen.add(n);
    const b = bodyOf(n);
    out += `${b}\n`;
    if (depth < 1) for (const s of starts) if (s.name !== n && new RegExp(`(?<![A-Za-z0-9_.])${s.name}(?![A-Za-z0-9_])`).test(b)) visit(s.name, depth + 1);
  };
  for (const n of names) visit(n, 0);
  return out;
}
/** 部品の file が付ける印の名（印の箱の名 marks・sink・mk の . か [""]・決め打ちの下げの fired／demoted） */
function marksSetInModule(src: string): string[] {
  const out = new Set<string>();
  for (const m of src.matchAll(/\b(?:marks|sink|mk|markSink)\??(?:\.([a-z][a-z0-9_]*)|\["([a-z][a-z0-9_]*)"\])\s*=(?!=)/g)) out.add(m[1] ?? m[2]);
  for (const m of src.matchAll(/\b(?:fired|demoted):\s*"([a-z][a-z0-9_]*)"/g)) out.add(m[1]);
  return [...out];
}
/** ブレインの入力を作った後に付く印の部品で、via も mech も無い物 */
function postMarkProblems(spec: Readonly<Record<string, PartSpec>>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const check = (mk: string, where: string) => {
    const p = partOfMark(mk);
    if (!p || seen.has(p.key)) return;
    seen.add(p.key);
    const sp = spec[p.key];
    if (!sp?.via && !sp?.mech) out.push(`${where}: 部品 ${p.key}（印 ${mk}）はブレインの入力を作った後に付く＝PART_SPEC に via（exit・record など）か mech を書く`);
  };
  for (const x of directPostMarks(CORE, BOUNDARY)) check(x.mk, `brain-core ${x.line}行`);
  for (const s of sinkModulesAfter(CORE, BOUNDARY)) for (const mk of marksSetInModule(bodiesOf(read(`app/lib/${s.mod}.ts`), s.fns))) check(mk, `brain-core ${s.line}行 → ${s.mod}.${s.fns.join("・")}`);
  return out;
}

t("落ちうる塊の名: brain-core の d(\"…\") の名＝速い道の FAST_DROP_MATERIALS＝この試験の塊の変数の名・場面の表と今回の層が落とす塊も同じ名の中", () => {
  const dNames = new Set([...CORE.join("\n").matchAll(/\bd\("([A-Za-z]+)",/g)].map((m) => m[1]));
  assert.deepEqual([...dNames].sort(), [...FAST_DROP_MATERIALS].sort(), "d(\"…\") の名と FAST_DROP_MATERIALS がずれた（PART_DROP_BLOCK の注と BLOCK_VARS を見直す）");
  assert.deepEqual(Object.values(BLOCK_VARS).sort(), [...FAST_DROP_MATERIALS].sort());
  for (const v of Object.keys(BLOCK_VARS)) assert.ok(CORE.some((ln) => new RegExp(`\\b(?:const|let) ${v}\\b`).test(ln)), `brain-core に ${v} が無い`);
  const sceneDrop = new Set(Object.values(BRAIN_SCENE_DROP).flat());
  for (const k of sceneDrop) assert.ok((FAST_DROP_MATERIALS as readonly string[]).includes(k), `場面の表の ${k}`);
  for (const k of ["contractExamples", "winning"]) assert.ok((FAST_DROP_MATERIALS as readonly string[]).includes(k), `今回の層が落とす ${k}`);
});

t("表の点検: PART_DROP_BLOCK は印を持つ部品だけ・塊は落ちうる名・brain-core の印の行と食い違いが無い（今 route_type_material→routeType・rag_examples→contractExamples）", () => {
  for (const [k, blk] of Object.entries(PART_DROP_BLOCK)) {
    const r = PART_ROWS.find((x) => x.key === k);
    assert.ok(r?.mark, `${k} は印のある部品`);
    assert.ok((FAST_DROP_MATERIALS as readonly string[]).includes(blk), `${k} の塊 ${blk}`);
    assert.ok(!PART_SPEC[k]?.via, `${k} は via の無い部品（ブレインの入力に入る部品・仕組みの印は塊ごと落ちた番だけ届く false）`);
  }
  assert.deepEqual(dropTableProblems(CORE, PART_DROP_BLOCK), []);
  assert.deepEqual(PART_DROP_BLOCK, { route_type_material: "routeType", rag_examples: "contractExamples" });
});

t("rag_examples の印は契約の手本の塊が空でない番だけ（場面の材料が塊を落とした番は付けない）", () => {
  assert.ok(CORE.some((x) => x.includes("markRagExamplesInto(materialMarks, ragExamplesMark, contractExamplesPhaseText);")), "呼ぶ所は塊の文を渡す");
  assert.ok(!CORE.some((x) => /materialMarks\.rag_examples\s*=/.test(x)), "brain-core が直に印を付ける行が残っている");
  assert.ok(CORE.some((x) => /if \(!isFreshLayer && convStatus && brainRagExamplesOn\(\)\)/.test(x)), "RAG のお手本は全体の層でだけ引く（今回の層は契約の手本の塊を渡さない）");
});

t("ブレインの入力を作った後に付く印の部品は via か mech を持つ（brain-core の直の印と、後で印の箱を渡す部品の file）", () => {
  assert.ok(BOUNDARY > 0, "brain-core に let userContent = が無い（入力を作る所が動いた＝この試験の境を直す）");
  const direct = directPostMarks(CORE, BOUNDARY).map((x) => x.mk);
  for (const mk of ["fast_slow", "first_contact_self_send", "conductor_todos", "aix_desk_recheck", "opener_schema"]) assert.ok(direct.includes(mk), `後に付く印 ${mk} が見つからない（走査が壊れた）`);
  const mods = new Set(sinkModulesAfter(CORE, BOUNDARY).map((s) => s.mod));
  for (const m of ["override-demote", "ack-head-addon-ask", "two-stage-keep-brain-aix", "viewing-other-application"]) assert.ok(mods.has(m), `後で印の箱を渡す ${m} が見つからない（走査が壊れた）`);
  assert.deepEqual(postMarkProblems(PART_SPEC), []);
  assert.equal(PART_SPEC.first_contact_self_send?.via, "exit");
  assert.equal(PART_SPEC.conductor_todos?.via, "record");
});

const fsEasy = (extra: Record<string, unknown> = {}) => ({ v: "fs-2026-10-22", lv: "easy", why: [], drop: 1200, ...extra });
const rowOf = (key: string) => { const r = PART_ROWS.find((x) => x.key === key); if (!r) throw new Error(`no row ${key}`); return r; };
const reachOf = (key: string, turn: ReachTurn) => partReachOf(turn, { rows: [rowOf(key)] })[0];

t("速い道の易しい番で塊を渡さなかった番は届く false・戻り道で読み直した番／渡さなかった字数が無い番／流れの合図の文字列（同じ fs の欄）は true", () => {
  assert.deepEqual([...fastDroppedBlocksOf({ fs: fsEasy() })].sort(), [...FAST_DROP_MATERIALS].sort());
  for (const fs of [fsEasy({ up: "need_more" }), fsEasy({ drop: 0 }), { v: "x", lv: "normal", why: [] }, { v: "x", lv: "hard", why: [], drop: 30 }, "sent_ignored,shorter", null]) assert.equal(fastDroppedBlocksOf({ fs }).size, 0, JSON.stringify(fs));
  const a = reachOf("route_type_material", { d: { mtk: "route_type_material", fs: fsEasy() } });
  assert.equal(a.delivered, false); assert.ok(a.why.includes("届く: 速い道の易しい番で塊 routeType を渡さなかった（戻り道なし）"));
  assert.equal(reachOf("route_type_material", { d: { mtk: "route_type_material", fs: fsEasy({ up: "x" }) } }).delivered, true);
  assert.equal(reachOf("route_type_material", { d: { mtk: "route_type_material", fs: "sent_ignored" } }).delivered, true);
  assert.equal(reachOf("rag_examples", { d: { mtk: "rag_examples", fs: fsEasy() } }).delivered, false);
  // 落ちうる塊に入らない部品は速い道の番でも true
  const other = PART_ROWS.find((r) => r.mark && !PART_DROP_BLOCK[r.key] && !PART_SPEC[r.key]?.via && !PART_SPEC[r.key]?.mech)!;
  assert.equal(reachOf(other.key, { d: { mtk: other.mark!, fs: fsEasy() } }).delivered, true);
});

t("仕組みの印は届くを数えない（null・届くの欠けにしない）・出口で一手を決める部品と記録だけの部品は理由を残し、勧めの一手は数える", () => {
  const m = reachOf("fast_slow", { d: { mtk: "fast_slow" } });
  assert.equal(m.delivered, null);
  assert.ok(m.why.some((w) => w.startsWith("型: 仕組みの印") && w.includes("届く・使うは数えない")));
  assert.ok(!m.why.some((w) => w.startsWith("届く")), "仕組みの印に届くの理由を足すと試験の直しの輪（exam-fix-loop）が数えられない部品に数える");
  const e = reachOf("first_contact_self_send", { d: { mtk: "first_contact_self_send", aix: "" } });
  assert.deepEqual([e.delivered, e.used], [null, true]); assert.ok(e.why.includes("届く: 出口で一手を決める（ブレインへは入らない）"));
  assert.equal(reachOf("first_contact_self_send", { d: { mtk: "first_contact_self_send", aix: "property_send" } }).used, false);
  const r = reachOf("conductor_todos", { d: { mtk: "conductor_todos", td: "1/2", aix: "" } });
  assert.equal(r.delivered, null); assert.ok(r.why.includes("届く: 記録だけ（ブレインへ渡さない）"));
});

t("表: 速い道で落とした番は届くの分母に入り（ok にならない）・lift は届かなかった側に数える／仕組みの印は届くの分母に入らない", () => {
  const turns: ReachTurn[] = [
    { d: { mtk: "route_type_material", fs: fsEasy() }, verdict: "same" },
    { d: { mtk: "route_type_material", fs: fsEasy() }, verdict: "different" },
    { d: { mtk: "route_type_material" }, verdict: "same" },
    { d: { mtk: "fast_slow" }, verdict: "same" },
  ];
  const [rt, fsl] = partReachTable(turns, { rows: [rowOf("route_type_material"), rowOf("fast_slow")] });
  assert.deepEqual([rt.hold, rt.delivered.ok, rt.delivered.of], [3, 1, 3]);
  assert.deepEqual([rt.lift.judgedOn, rt.lift.closeOn, rt.lift.judgedOff, rt.lift.closeOff], [1, 1, 3, 2]);
  assert.deepEqual([fsl.hold, fsl.delivered.of], [1, 0]);
  assert.ok(!fsl.gaps.some((g) => g.startsWith("届く")));
});

t("悪い入力の自己点検: 表から1本抜く・表の塊を違える・後に付く印の部品の via を外す・印の行に無い表の行を止める", () => {
  const { rag_examples: _drop, ...noRag } = PART_DROP_BLOCK;
  assert.ok(dropTableProblems(CORE, noRag).some((p) => p.includes("rag_examples")));
  assert.ok(dropTableProblems(CORE, { ...PART_DROP_BLOCK, route_type_material: "examples" }).some((p) => p.includes("route_type_material")));
  assert.ok(dropTableProblems(CORE, { ...PART_DROP_BLOCK, brokerage_fee_sumora: "templates" }).some((p) => p.includes("brokerage_fee_sumora") && p.includes("塊を読んでいない")));
  assert.ok(bodiesOf("export function a() { b(); }\nfunction b() { marks.x_in_b = 1; }\nexport function c() { marks.not_called = 1; }", ["a"]).includes("x_in_b"));
  assert.ok(!bodiesOf("export function a() { b(); }\nfunction b() { marks.x_in_b = 1; }\nexport function c() { marks.not_called = 1; }", ["a"]).includes("not_called"), "呼んでいない関数の印は数えない");
  const { via: _v, ...selfNoVia } = PART_SPEC.first_contact_self_send;
  assert.ok(postMarkProblems({ ...PART_SPEC, first_contact_self_send: selfNoVia }).some((p) => p.includes("first_contact_self_send")));
  const { via: _v2, ...todosNoVia } = PART_SPEC.conductor_todos;
  assert.ok(postMarkProblems({ ...PART_SPEC, conductor_todos: todosNoVia }).some((p) => p.includes("conductor_todos")));
  // 印の箱を渡す部品の file の関数（first-contact-area-wire の出口）で付く印も止める
  const { via: _v3, ...areaNoVia } = PART_SPEC.first_contact_area_ask;
  assert.ok(postMarkProblems({ ...PART_SPEC, first_contact_area_ask: areaNoVia }).some((p) => p.includes("first_contact_area_ask") && p.includes("first-contact-area-wire")));
  const { mech: _m1, ...twoNoMech } = PART_SPEC.first_contact_area_ask_two_stage;
  assert.ok(postMarkProblems({ ...PART_SPEC, first_contact_area_ask_two_stage: twoNoMech }).some((p) => p.includes("first_contact_area_ask_two_stage")));
  const fake = ["const x = 1;", "  let userContent = [];", "  if (y) materialMarks.route_type_material = 1;"];
  assert.deepEqual(directPostMarks(fake, fake.findIndex((l) => /let userContent = /.test(l))).map((x) => x.mk), ["route_type_material"]);
  assert.deepEqual(marksSetInModule('const FAMILY = { a: { fired: "x_fired", demoted: "demote_x" } }; if (marks) marks.ack_y = 2; sink["z_q"] = 1; o.not_mark = 3;').sort(), ["ack_y", "demote_x", "x_fired", "z_q"]);
});

console.log(`\n${pass} ok / ${fail} NG`);
if (fail) process.exitCode = 1;
