// scripts/lib/__tests__/exam-result-line.test.ts — 試験の答案の行は鍵の並びに頼らず JSON の id で読む・文の物差しの \s の抜け（DB 0・LLM 0）
// 実行: npx tsx scripts/lib/__tests__/exam-result-line.test.ts
// 2026-12-25 作業員W2: 11/24（#670 8ee916587）から brain-exam.ts の答案の行は先頭が {"profiles":… になり、行の頭の id を /^\{"id":"(q\d+)"/ で読んでいた
//   5か所（compose-gold の loadBrains と手で回す監査4本）が答案 0番で黙って終わっていた。W1 #1725 の見張り（regex-lost-backslash）が残した
//   compose-gold の \s の抜け2つ（factContentRatio の [s…]・factContentWords の d[d,.]*s*・s+）も同じ回で直した
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { examResultLineOf } from "../exam-result-line";
import { loadBrains, factContentRatio, factContentWords, FACT_CONTENT_MIN } from "../compose-gold";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${e instanceof Error ? e.message.slice(0, 400) : String(e)}`); } };
const ROOT = join(__dirname, "..", "..", "..");

// 今の brain-exam.ts の行の形（先頭が profiles）と 11/24 より前の形（先頭が id）
const NOW_LINE = JSON.stringify({ profiles: { brain: null, writer: null, unknown: [] }, id: "q001", rep: 1, at: "2026-12-24T13:00:00.000Z", brain: { turn_contract: { asks: [] } } });
const OLD_LINE = JSON.stringify({ id: "q002", rep: 1, at: "2026-11-20T13:00:00.000Z", brain: { turn_contract: { asks: [] } } });

t("答案の1行: 先頭が profiles の今の形も、先頭が id の前の形も id で読める", () => {
  assert.equal(examResultLineOf(NOW_LINE)?.id, "q001");
  assert.equal(examResultLineOf(OLD_LINE)?.id, "q002");
  assert.equal(examResultLineOf(NOW_LINE, new Set(["q001"]))?.id, "q001");
  assert.equal(examResultLineOf(NOW_LINE, new Set(["q999"])), null, "ids に無い番は null");
});
t("答案の1行: 壊れた行・配列・問題の番号でない id・空の行は null（投げない）", () => {
  assert.equal(examResultLineOf(NOW_LINE.slice(0, 40)), null);
  assert.equal(examResultLineOf(`[${NOW_LINE}]`), null);
  assert.equal(examResultLineOf(JSON.stringify({ id: "x1", brain: {} })), null);
  assert.equal(examResultLineOf(JSON.stringify({ id: 1, brain: {} })), null);
  assert.equal(examResultLineOf(""), null);
  assert.equal(examResultLineOf("   "), null);
});
t("loadBrains: 今の形の行を読む・同じ番は新しい答案・turn_contract の無い答案は数えない", () => {
  const base = mkdtempSync(join(tmpdir(), "w2-exam-result-line-"));
  try {
    const root = join(base, "wt"); const dir = join(root, "scripts", "brain-exam", "results");
    mkdirSync(dir, { recursive: true });
    const older = JSON.stringify({ profiles: {}, id: "q001", at: "2026-12-20T00:00:00.000Z", brain: { turn_contract: { v: "old" } } });
    const noTc = JSON.stringify({ profiles: {}, id: "q003", at: "2026-12-24T00:00:00.000Z", brain: { other: 1 } });
    writeFileSync(join(dir, "main-test-a.jsonl"), [NOW_LINE, older, OLD_LINE, noTc, "{壊れた行", ""].join("\n"));
    writeFileSync(join(dir, "other-test.jsonl"), NOW_LINE.replace("q001", "q004"));
    const m = loadBrains(root, new Set(["q001", "q002", "q003", "q004"]));
    assert.deepEqual([...m.keys()].sort(), ["q001", "q002"], "q003 は turn_contract が無い・q004 は main- でない札");
    assert.equal(m.get("q001")?.at, "2026-12-24T13:00:00.000Z", "同じ番は新しい答案");
  } finally { rmSync(base, { recursive: true, force: true }); }
});
t("factContentRatio: 竹内さんの文の改行・空白は2文字の並びを切らない（前は [s…] で英字の s を消し改行を残していた）", () => {
  const r = factContentRatio("可能性が低い", "可\n能\n性\nが\n低\nい");
  assert.equal(r.ratio, 1, JSON.stringify(r));
  assert.ok(factContentRatio("7階以上は虫が入る可能性が低い", "7階以上は虫が入る\n可能性が低いです").ratio >= FACT_CONTENT_MIN);
  assert.equal(factContentRatio("内見可能", "sssss").ratio, 0, "英字の s は今まで通り数えない");
});
t("factContentWords: 数字と単位の値を拾う（前は \\d・\\s の \\ の抜けで1つも拾えなかった）", () => {
  const w = factContentWords("家賃8万円・徒歩 5 分・2,000円");
  assert.ok(w.includes("8万円"), JSON.stringify(w));
  assert.ok(w.includes("5分"), JSON.stringify(w));
  assert.ok(w.includes("2,000円"), JSON.stringify(w));
  assert.ok(w.includes("家賃") && w.includes("徒歩"), JSON.stringify(w));
});

/** 行の頭の id を読む正規表現（/^\{"id"…/）をコードの中で使う行 */
const BAD_HEAD_ID = /\/\^\\\{"id"/;
const badCode = (l: string) => !l.trimStart().startsWith("//") && !l.trimStart().startsWith("*") && BAD_HEAD_ID.test(l);
function* tsFiles(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "__tests__" || name.startsWith(".")) continue;
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) yield* tsFiles(p);
    else if (/\.(ts|tsx|mts)$/.test(name)) yield p;
  }
}
t("自己点検: 前の形（line.match(/^\\{\"id\":\"(q\\d+)\"/)）は当たり、コメントの行と JSON の読みは当たらない", () => {
  assert.ok(badCode(String.raw`      const m = line.match(/^\{"id":"(q\d+)"/); if (!m || !ids.has(m[1])) continue;`));
  assert.ok(badCode(String.raw`if (/^\{"id":"q/.test(line)) n++;`));
  assert.equal(badCode(String.raw`  // 前は行の頭の id（/^\{"id":"(q\d+)"/）で選んでいた`), false);
  assert.equal(badCode(`const r = examResultLineOf(line, ids); const br = r?.brain;`), false);
});
t("倉庫の全部（app・scripts・試験を除く）に、行の頭の id で答案の行を読むコードが無い", () => {
  const hits: string[] = [];
  for (const top of ["app", "scripts"]) for (const f of tsFiles(join(ROOT, top))) {
    readFileSync(f, "utf8").split(/\r?\n/).forEach((l, i) => { if (badCode(l)) hits.push(`${relative(ROOT, f).replace(/\\/g, "/")}:${i + 1}`); });
  }
  assert.deepEqual(hits, [], `scripts/lib/exam-result-line.ts の examResultLineOf（JSON の id）で読む: ${hits.join("・")}`);
});

console.log(`\n${pass} ok / ${fail} fail`);
if (fail) process.exit(1);
