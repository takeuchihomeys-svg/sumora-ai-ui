// scripts/aix-layer-cross.ts — AIX の外れの2つの層分け（H1〜H8 と根本の層）を番ごとに突き合わせる表（DB なし・LLM なし・手元の2つの JSONL だけ）
//
// 2026-12-25 作業員W1（#1727・統括役「今夜の 22:05 の aix_match:all の後に aix-miss-layer と aix-root-layer を1つにする」）。分け方は scripts/lib/aix-layer-cross.ts
//   使い方: npx tsx scripts/aix-layer-cross.ts --miss=<aix-miss-layers.ts --json の出力> --root=<audit-aix-takeuchi-root.ts --json の出力> [--examples=3]
//   出す物: 書き手ごと（竹内さんを先に）の H × 根本の層の升・同じ意味の組の 合う／食い違い／組なし・食い違いの多い組（見張りの行 id）・根本の網だけの外れ
//   本文・名前は持たない（2つの JSONL から id・書き手・原因・層・鍵だけを取る）
import { readFileSync } from "node:fs";
import { MISS_LAYER_NOTE } from "../app/lib/aix-miss-layer";
import { crossTable, checkCross, topGaps, pickMiss, pickRoot, CROSS_WRITERS, ROOT_COLS, H_ROWS, PAIR_KINDS, type CrossTable, type MissMarkJ, type RootMarkJ } from "./lib/aix-layer-cross";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const fail = (m: string): never => { console.error(`止めた: ${m}`); process.exit(1); };
const EXAMPLES = Math.max(0, Number(arg("examples") ?? "3") || 3);

function readJsonl<T>(path: string | undefined, name: string, pick: (o: Record<string, unknown>) => T | null): T[] {
  if (!path) return fail(`--${name}=<JSONL> が無い`);
  let text = "";
  try { text = readFileSync(path, "utf8"); } catch (e) { return fail(`${name} を読めない: ${(e as Error).message}`); }
  const out: T[] = [];
  let bad = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { const v = pick(JSON.parse(line) as Record<string, unknown>); if (v) out.push(v); else bad++; } catch { bad++; }
  }
  if (bad) return fail(`${name} に読めない行 ${bad}`);
  return out;
}

function printTable(t: CrossTable, label: string) {
  console.log(`\n■ ${label}（H の行 ${t.missN}・根本の窓にある ${t.joined}・書き手が2つの網で違う ${t.writerDiff}）`);
  console.log(`  ${"".padEnd(26)}${ROOT_COLS.map((c) => c.padStart(11)).join("")} |   計`);
  for (const h of H_ROWS) {
    const row = ROOT_COLS.map((c) => t.cells[h][c]);
    const sum = row.reduce((a, b) => a + b, 0);
    if (!sum) continue;
    console.log(`  ${`${h} ${MISS_LAYER_NOTE[h]}`.slice(0, 18).padEnd(26)}${row.map((n) => String(n).padStart(11)).join("")} | ${String(sum).padStart(4)}`);
  }
  const pairN = PAIR_KINDS.reduce((a, k) => a + t.pair[k], 0);
  console.log(`  同じ意味の組（根本の層がある ${pairN}）: ${PAIR_KINDS.map((k) => `${k} ${t.pair[k]}`).join("・")}`);
  const gaps = topGaps(t, 8);
  if (gaps.length) console.log(`  食い違い・組なしの多い組: ${gaps.map((g) => `${g.pair} ${g.n}（${g.kind}${g.ids.length ? `・例 #${g.ids.slice(0, EXAMPLES).join(" #")}` : ""}）`).join("／")}`);
  const ro = Object.entries(t.rootOnly).sort((a, b) => b[1] - a[1]);
  console.log(`  根本の網だけで外れ（H の行に無い）: ${ro.length ? ro.map(([k, n]) => `${k} ${n}`).join("・") : "0"}`);
}

function main() {
  const miss: MissMarkJ[] = readJsonl(arg("miss"), "miss", pickMiss);
  const root: RootMarkJ[] = readJsonl(arg("root"), "root", pickRoot);
  console.log(`=== AIX の外れ: H の網 × 根本の層（見張りの行 id で突き合わせ・H ${miss.length}行・根本 ${root.length}行）===`);
  const tables = [...CROSS_WRITERS.map((w) => crossTable(miss, root, w, EXAMPLES)), crossTable(miss, root, "all", EXAMPLES)];
  const bad = tables.flatMap((t) => checkCross(t).map((p) => `${t.writer}: ${p}`));
  for (const t of tables) printTable(t, t.writer === "all" ? "全部" : t.writer);
  console.log(`\n点検の問題 ${bad.length}${bad.length ? `（${bad.slice(0, 5).join(" / ")}）` : ""}`);
  if (bad.length) process.exitCode = 1;
}

main();
