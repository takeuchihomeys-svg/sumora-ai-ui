// scripts/audit-exam-miss-layer.ts — 試験の外れを層（連携・統括・ブレイン・書き手）で数える（作業員L・2026-12-01・ファイルだけ読む・LLM なし・DB なし）
//   読む物: --cwd（既定 今の作業ツリー）の scripts/brain-exam/results/*.jsonl のうち --days（既定 7）以内の答案・scripts/brain-exam/spec.json の正解（accept）
//   書く物: --write の時だけ <exam-cache>/exam-miss-layer.json（層ごとの数・土台×場面×層の欄・gap-intake が読む層つきの穴・朝の1行）
//   実行: npx tsx scripts/audit-exam-miss-layer.ts [--cwd=<exam-night>] [--days=7] [--min=3] [--write]
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { missLayerOf, countMissLayers, missLayerGaps, missLayerMorningLine, type MissRow, type MissVerdict } from "./lib/exam-miss-layer";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const cwd = resolve(arg("cwd", process.cwd()));
const days = Number(arg("days", "7")) || 7, minN = Number(arg("min", "3")) || 3;
const spec = JSON.parse(readFileSync(join(cwd, "scripts/brain-exam/spec.json"), "utf8")) as Array<{ id: string; accept?: string[] }>;
const acceptOf = new Map(spec.map((p) => [p.id, p.accept ?? []]));
const R = join(cwd, "scripts/brain-exam/results");
const since = Date.now() - days * 86_400_000;
const vs: MissVerdict[] = []; let rows = 0;
for (const f of readdirSync(R).filter((x) => x.endsWith(".jsonl"))) {
  try { if (statSync(join(R, f)).mtimeMs < since) continue; } catch { continue; }
  for (const l of readFileSync(join(R, f), "utf8").split(/\r?\n/)) {
    if (!l.trim()) continue;
    let r: MissRow; try { r = JSON.parse(l) as MissRow; } catch { continue; }
    if (!r.id || !acceptOf.has(r.id) || !r.brain) continue;
    rows++;
    const v = missLayerOf(r, acceptOf.get(r.id) ?? []);
    if (v) vs.push(v);
  }
}
const { byLayer, cells } = countMissLayers(vs);
const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
const gaps = missLayerGaps(cells, day, minN);
const line = missLayerMorningLine(byLayer, rows);
console.log(line);
for (const c of cells.slice(0, 12)) console.log(`  ${c.n}\t${c.layer}\t${c.foundation ?? "-"}\t${c.scene ?? "-"}\t${c.ids.join(",")}`);
console.log(`  層つきの穴（${minN}回以上の欄）${gaps.length}`);
if (process.argv.includes("--write")) writeFileSync(join(examCacheRoot(), "exam-miss-layer.json"), JSON.stringify({ at: new Date().toISOString(), day, days, rows, byLayer, cells: cells.slice(0, 200), gaps, morning: line }, null, 1));
