// npx tsx scripts/lib/__tests__/term-lookup.test.ts
// 2027-01-01 作業員W1（台帳 #2248 ①④・KB 76e13454）: 言葉の正本引き（純関数・作った文のファイル＋この repo のコードを読むだけ・DB 0・LLM 0）
//   見る物（構造）: ④ 実例 no_plan を repo の全部のコードで引くと「判断の記録に返信と AIX の組（tm）が無い・11/17 まで」が先頭に出る（01/01 22時台の
//   読み違い「地図の木の計画が無い」を定義にしない）・朝の行も札に定義を並べる／定義の4つの形と物差しを書く所だけを定義にし、使っている所・読む所は
//   定義にしない／当たり0は「定義なし」（推測で埋めない）／違う中身が2ファイル以上＝⚠（同じファイルの表と注は1つ）／報告の文の印の拾い方
import assert from "node:assert/strict";
import { join } from "node:path";
import { lookupTermInFiles, marksInText, termHitsInFile, termLinesOf, termVerdictOf, TERM_NONE, jaTableBlocks, matchingBrace, commentPartOf, eqDefOf, type CodeFile } from "../term-lookup";
import { termCodeFilesOf, termFileSkipped } from "../term-lookup-files";
import { BOTH_SKIP_JA } from "../map-tree-both-hit";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log(`ok ${n} ${name}`); };
const ROOT = join(__dirname, "..", "..", "..");

const repo = termCodeFilesOf(ROOT);

t("④ no_plan を repo の全部のコードで引くと、判断の記録に返信と AIX の組（tm）が無い・11/17 まで が先頭", () => {
  const v = termVerdictOf("no_plan", lookupTermInFiles("no_plan", repo));
  assert.equal(v.state, "found", `1つの意味（${v.state}・${v.defs}）`);
  const top = v.hits[0];
  assert.equal(top.file, "scripts/lib/map-tree-both-hit.ts");
  assert.equal(top.owner, "BOTH_SKIP_JA");
  assert.ok(top.def.startsWith("判断の記録"), top.def);
  assert.ok(top.def.includes("返信と AIX の組（tm）が無い"), top.def);
  assert.ok(top.def.includes("11/17 まで"), top.def);
  assert.ok(!v.hits.some((h) => /計画が無い/.test(h.def) && !/ではない/.test(h.def)), "読み違い（地図の木の計画が無い）を定義にしない");
  const lines = termLinesOf(v);
  assert.ok(lines[0].startsWith("■ no_plan＝判断の記録"), lines[0]);
  assert.ok(/scripts\/lib\/map-tree-both-hit\.ts:\d+/.test(lines[0]), "ファイル:行 が付く");
});

t("④ 数えない理由の表は型の5つを全部持ち、どれも引ける（同じ名前が別の表にもある物は ⚠ になる）", () => {
  assert.deepEqual(Object.keys(BOTH_SKIP_JA).sort(), ["no_decision", "no_plan", "no_shape", "plan_route_mismatch", "shape_no_aix"]);
  for (const k of Object.keys(BOTH_SKIP_JA)) {
    const v = termVerdictOf(k, lookupTermInFiles(k, repo));
    assert.notEqual(v.state, "none", `${k} に定義がある`);
    assert.ok(v.hits.some((h) => h.owner === "BOTH_SKIP_JA" && h.file === "scripts/lib/map-tree-both-hit.ts"), `${k} は BOTH_SKIP_JA から引ける`);
    // 実物（01/01）: no_decision は customer-sim-score（判断が来ない）・miss-layer（判断が届かない）にもあり many＝報告に出どころを書く
    if (v.state === "many") assert.ok(termLinesOf(v).some((l) => l.includes("⚠ 同じ名前で定義が")), k);
  }
});

t("当たり0は「定義なし」（推測で埋めない）", () => {
  const v = termVerdictOf("zz_w1_never_defined_2248", lookupTermInFiles("zz_w1_never_defined_2248", repo));
  assert.equal(v.state, "none");
  const l = termLinesOf(v);
  assert.equal(l.length, 1);
  assert.ok(l[0].includes(TERM_NONE) && l[0].includes("推測で埋めない"));
});

const F = (file: string, text: string): CodeFile => ({ file, text });
const SAMPLE = F("app/lib/sample.ts", [
  "// 数えない理由: aa_skip＝作った定義その1／bb_skip＝作った定義その2",
  "export const SKIP_JA: Record<string, string> = {",
  "  aa_skip: \"表の定義その1\",",
  "  \"cc:colon\": \"コロンの鍵\",",
  "};",
  "const ROWS = [",
  "  { id: \"dd_row\", label: \"行のラベル\", must: \"行の線\" },",
  "  { name: \"EE_SWITCH\", defaultStage: { kind: \"off\" } }, // #1 作ったスイッチの注",
  "  { name: \"FF_BARE\", defaultStage: { kind: \"off\" } },",
  "];",
  "//   gg:metric_x  名簿の形の説明",
  "function f() { skip(\"aa_skip\"); return x === \"hh_used\"; }",
  "sb.from(\"quality_daily\").select(\"v\").eq(\"metric\", \"gg:metric_x\");",
  "// 書く所の注",
  "await sb.from(\"quality_daily\").upsert({ day, metric: \"gg:metric_x\", scope: \"all\", value: r.count, n: 1 });",
].join("\n"));

t("定義の4つの形と書く所を拾い、使う所・読む所は拾わない", () => {
  const kinds = (name: string) => termHitsInFile(name, SAMPLE.file, SAMPLE.text).map((h) => `${h.kind}:${h.def}`);
  assert.deepEqual(kinds("aa_skip"), ["ja_table:表の定義その1", "eq_comment:作った定義その1"], "表と注（skip(\"aa_skip\") は使う所）");
  assert.deepEqual(kinds("bb_skip"), ["eq_comment:作った定義その2"], "／ で切る");
  assert.deepEqual(kinds("cc:colon"), ["ja_table:コロンの鍵"], "引用符の鍵");
  assert.deepEqual(kinds("dd_row"), ["row:行のラベル・行の線"]);
  assert.deepEqual(kinds("EE_SWITCH"), ["row:#1 作ったスイッチの注"], "行末の注");
  assert.deepEqual(kinds("FF_BARE"), [], "説明の無い行は定義にしない");
  assert.deepEqual(kinds("hh_used"), [], "比べているだけ");
  assert.deepEqual(kinds("gg:metric_x"), ["doc_list:名簿の形の説明", "metric_writer:書く所（値＝r.count）・書く所の注"], "読む .eq は拾わない・書く所は値と上の注");
});

t("境目: 長い名前の一部では当たらない・日本語の言葉は表の値から逆に引く", () => {
  const f = F("scripts/lib/x.ts", "export const K_JA = { aa_skip_more: \"別\", built_off: \"作ったまま off（注）\" };\n// xaa_skip＝別の物");
  assert.deepEqual(termHitsInFile("aa_skip", f.file, f.text), []);
  const j = termHitsInFile("作ったまま off", f.file, f.text);
  assert.equal(j.length, 1);
  assert.ok(j[0].def.includes("札 built_off の日本語＝作ったまま off（注）"), j[0].def);
});

t("スイッチ: 読む所のファイルの頭の注を引く（別の部品の説明は ⚠ にしない）・repo の実物 BRAIN_RAG_STATE_FILTER", () => {
  const a = F("app/lib/sw-a.ts", "// app/lib/sw-a.ts — 一つ目の部品の説明\n// 上の注\nconst on = stagedOn(\"W1_SW_TEST\", env);");
  const b = F("app/lib/sw-b.ts", "// app/lib/sw-b.ts — 二つ目の部品\nif (process.env.W1_SW_TEST === \"on\") x();\nconst y = process.env.W1_SW_TEST_LONGER;");
  const v = termVerdictOf("W1_SW_TEST", lookupTermInFiles("W1_SW_TEST", [a, b]));
  assert.equal(v.state, "found");
  assert.deepEqual(v.hits.map((h) => [h.kind, h.def, h.line]), [["switch_reader", "一つ目の部品の説明・上の注", 3], ["switch_reader", "二つ目の部品", 2]]);
  const real = termVerdictOf("BRAIN_RAG_STATE_FILTER", lookupTermInFiles("BRAIN_RAG_STATE_FILTER", repo));
  assert.notEqual(real.state, "none");
  assert.ok(real.hits.some((h) => h.file === "app/lib/brain-rag-state-filter.ts" && h.def.includes("会話の段階が違う行")), JSON.stringify(real.hits[0]));
});

t("⚠: 違う中身が2つのファイルにあれば many・同じファイルの表と注は1つ", () => {
  const a = F("app/lib/a.ts", "export const A_JA = { zz: \"一つ目の意味\" };\n// zz＝一つ目の意味の言い換え");
  const b = F("scripts/lib/b.ts", "export const B_JA = { zz: \"二つ目の意味\" };");
  assert.equal(termVerdictOf("zz", lookupTermInFiles("zz", [a])).state, "found");
  const v = termVerdictOf("zz", lookupTermInFiles("zz", [a, b]));
  assert.equal(v.state, "many");
  assert.ok(termLinesOf(v)[1].includes("⚠ 同じ名前で定義が 2 通り（2 ファイル）"));
  assert.equal(v.hits[0].file, "app/lib/a.ts", "app/lib が先");
  const same = F("scripts/lib/c.ts", "export const C_JA = { zz: \"一つ目の意味\" };");
  assert.equal(termVerdictOf("zz", lookupTermInFiles("zz", [a, same])).state, "found", "同じ中身なら1つ");
});

t("注の「名前＝」の切り方: 並びの次の名前の前・閉じていない括弧の前（01/01 の始めの表示の実物の形）", () => {
  assert.equal(eqDefOf("竹内さんの番・brain_decision_logs＝その時のブレインの読み）。"), "竹内さんの番");
  assert.equal(eqDefOf("built_off・on・passed）の時刻で決める。"), "built_off・on・passed");
  assert.equal(eqDefOf("判断の記録に組（tm）が無い・11/17 まで（古い判断）"), "判断の記録に組（tm）が無い・11/17 まで（古い判断）");
  const f = F("scripts/lib/y.ts", "// 入口（a_col＝束の最初）と出口\n// 並び（p_tbl＝一つ目・q_tbl＝二つ目）");
  assert.deepEqual(termHitsInFile("a_col", f.file, f.text).map((h) => h.def), ["束の最初"]);
  assert.deepEqual(termHitsInFile("p_tbl", f.file, f.text).map((h) => h.def), ["一つ目"]);
  assert.deepEqual(termHitsInFile("q_tbl", f.file, f.text).map((h) => h.def), ["二つ目"]);
});

t("SQL の注の表の説明（--   名前 … 説明）も注の名簿として引く・repo の実物 work_item_events", () => {
  const f = F("app/api/migrate-schema/route.ts", "const sql = `\n--   w1_tbl … 段の変わり（戻った理由）。\nCREATE TABLE IF NOT EXISTS w1_tbl (id int);\n`;");
  assert.deepEqual(termHitsInFile("w1_tbl", f.file, f.text).map((h) => [h.kind, h.def]), [["doc_list", "段の変わり（戻った理由）。"]]);
  const v = termVerdictOf("work_item_events", lookupTermInFiles("work_item_events", repo));
  assert.notEqual(v.state, "none", "表の名前も引ける");
});

t("括弧の対・注の部分・表の範囲（文字列の中の括弧は数えない）", () => {
  const s = "const X_JA = { a: \"}{\", b: 'x' };\nconst Y = 1;";
  const open = s.indexOf("{");
  assert.equal(s[matchingBrace(s, open)], "}");
  assert.equal(matchingBrace(s, open), s.indexOf("};"));
  assert.deepEqual(jaTableBlocks(s).map((b) => b.name), ["X_JA"]);
  assert.equal(commentPartOf("  // 注です"), " 注です");
  assert.equal(commentPartOf("const a = 1; // 行末"), "行末");
  assert.equal(commentPartOf("const u = \"https://x\";"), null);
});

t("報告の文の印: 札・物差し・スイッチを拾い、段の数・URL・ファイル名は拾わない", () => {
  const m = marksInText("no_plan 170・core:off_backlog 210・BRAIN_RAG_STATE_FILTER は pct:10・https://a.b/c_d・scripts/term.ts・both:estimate_sheet");
  assert.deepEqual(m.sort(), ["BRAIN_RAG_STATE_FILTER", "both:estimate_sheet", "core:off_backlog", "no_plan"].sort());
  assert.deepEqual(marksInText("印なし 123"), []);
});

t("読むファイル: 試験・使い捨て・控えは外す", () => {
  assert.ok(termFileSkipped("scripts/lib/__tests__/a.test.ts"));
  assert.ok(termFileSkipped("app/lib/x.test.ts"));
  assert.ok(termFileSkipped("scripts/tmp-a.ts"));
  assert.ok(termFileSkipped("scripts/brain-exam/problems.json.bak-1209"));
  assert.ok(!termFileSkipped("scripts/lib/term-lookup.ts"));
  assert.ok(repo.some((f) => f.file === "scripts/lib/map-tree-both-hit.ts"));
  assert.ok(!repo.some((f) => f.file.includes("__tests__")), "試験は読まない");
  assert.ok(repo.length > 1000, `repo を読めた（${repo.length}）`);
});

t("空の名前・空のファイルは何も返さない", () => {
  assert.deepEqual(termHitsInFile("", "a.ts", "x"), []);
  assert.deepEqual(termHitsInFile("x", "a.ts", ""), []);
  assert.equal(termVerdictOf("x", []).state, "none");
});

console.log(`term-lookup: ${n} 件 OK`);
