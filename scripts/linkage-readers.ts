// scripts/linkage-readers.ts — 正本ごとの読み手の表を出す・升の印をコードで数え直す（台帳 #1695 ①・ファイルを読むだけ・DB/LLM なし・費用0）
// 2026-12-25 作業員W2。表の正本は app/lib/linkage-gap-matrix.ts（升）・linkage-reader-cells.ts（新しい7つの升と正本の印）・linkage-readers.ts（読み手のコードの場所と点検）。
// 実行: npx tsx scripts/linkage-readers.ts [--stale]（--stale は食い違いだけ）／[--sink=aix_picker]（その読み手の升と via だけ）
//   食い違いが出たら（コードが変わった・正本を足した）升を直す。直さないと試験 app/lib/__tests__/linkage-readers.test.ts が止める
import * as fs from "fs";
import * as path from "path";
import { LINKAGE_GAP_SOURCES, SINKS, SINK_JA, type Sink } from "../app/lib/linkage-gap-matrix";
import { SINK_READERS, staleReaderCells, readerTableLines, readerHitOf, type ReadText } from "../app/lib/linkage-readers";

const ROOT = path.resolve(__dirname, "..");
const readText: ReadText = (f) => { const p = path.join(ROOT, f); return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null; };
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? null;

const sinkArg = arg("sink");
if (sinkArg) {
  if (!(SINKS as readonly string[]).includes(sinkArg)) { console.error(`読み手の名前が無い: ${sinkArg}（${SINKS.join("・")}）`); process.exitCode = 1; }
  else {
    const k = sinkArg as Sink, r = SINK_READERS[k];
    console.log(`■ ${k}（${SINK_JA[k]}・${r.kind === "measure" ? "測る側" : "読み手"}）`);
    console.log(`  ファイル: ${r.files.join("・")}`);
    console.log(`  今受け取る物: ${r.inputs}`);
    console.log(`  届いたかの記録: ${r.arrival}`);
    for (const s of LINKAGE_GAP_SOURCES) {
      const c = s.cells[k];
      const h = readerHitOf(s.id, k, readText);
      console.log(`  ${(c?.state ?? "-").padEnd(7)} ${s.id}${c?.via ? `  via ${c.via}${c.viaMark ? `［${c.viaMark}］` : ""}` : ""}${c?.note ? `  ${c.note}` : ""}${h && c?.state === "none" ? `  ⚠ ${h.file}:${h.line} に印 ${h.mark}` : ""}`);
    }
  }
} else {
  const stale = staleReaderCells(readText);
  if (!process.argv.includes("--stale")) { for (const l of readerTableLines()) console.log(l); console.log(""); }
  console.log(`■ 升の点検（新しい7つの読み手 × 正本 ${LINKAGE_GAP_SOURCES.length}）: 食い違い ${stale.length}`);
  for (const x of stale) console.log(`  ${x.source} × ${x.sink}: ${x.why}`);
  if (stale.length) process.exitCode = 1;
}
