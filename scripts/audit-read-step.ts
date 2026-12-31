// scripts/audit-read-step.ts — ② の形の3案（台帳 #2064）を試験の結果で案ごとに数える（読むだけ・LLM 0・DB 0）
// 2026-12-29 作業員W1（統括役 12/29 17:56・18時台の頼み）: 届く・使う・反映と、② に足した秒（案1 は入口の答えを待った秒の中央と95%・上限で合流した数）。
//   数え方は scripts/lib/read-step-report.ts（純関数）。出すのは数と駅の id だけ（本文・お客様の言葉は出さない）
// 2026-12-29 作業員W1（統括役 12/29 20時台）: --spec で ② の読みの駅と決まりの駅を問題の駅（spec.json の station）と比べる表も出す（spec は id と station だけ読む）
// 実行: npx tsx scripts/audit-read-step.ts --on=<on のラベル>[,<ラベル>…] [--off=<off のラベル>[,…]] [--results=<結果の置き場>] [--spec[=<spec.json>]]（i 番目どうしを対にする・--spec だけなら scripts/brain-exam/spec.json）
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { problemIdOf, readStationLines, readStationReport, readStepLines, readStepReport, specStationMapOf } from "./lib/read-step-report";
import type { ExamRow } from "./lib/exam-part-reach";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const list = (s: string): string[] => s.split(",").map((x) => x.trim()).filter(Boolean);
const dir = arg("results", join(process.cwd(), "scripts", "brain-exam", "results"));
const on = list(arg("on", "")), off = list(arg("off", ""));
const specFlag = process.argv.find((a) => a === "--spec" || a.startsWith("--spec="));
const specPath = specFlag === undefined ? null : specFlag === "--spec" ? join(process.cwd(), "scripts", "brain-exam", "spec.json") : specFlag.slice("--spec=".length);

function rowsOf(label: string): ExamRow[] | null {
  const f = join(dir, `${label}.jsonl`);
  if (!existsSync(f)) { console.error(`結果が無い: ${label}`); return null; }
  return readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as ExamRow);
}

function main(): number {
  if (!on.length) { console.error("--on=<ラベル>（カンマで複数）が要る"); return 2; }
  if (off.length && off.length !== on.length) { console.error(`--on と --off の数が違う（on ${on.length}・off ${off.length}）`); return 2; }
  const onRows: ExamRow[] = [], offRows: ExamRow[] = [];
  for (let i = 0; i < on.length; i++) {
    const a = rowsOf(on[i]);
    if (!a) return 2;
    const b = off[i] ? rowsOf(off[i]) : [];
    if (!b) return 2;
    // 別の組に同じ問題があっても混ざらないよう、組の番号を id に付けて対にする
    onRows.push(...a.map((r) => ({ ...r, id: `${i}:${r.id}` })));
    offRows.push(...b.map((r) => ({ ...r, id: `${i}:${r.id}` })));
  }
  const rep = readStepReport(onRows, offRows);
  console.log(readStepLines(rep, `試験 ${on.join(",")}${off.length ? ` 対 ${off.join(",")}` : ""}`).join("\n"));
  if (specPath !== null) {
    if (!specPath || !existsSync(specPath)) { console.error(`spec が無い: ${specPath || "（空）"}`); return 2; }
    const spec = specStationMapOf(JSON.parse(readFileSync(specPath, "utf8")));
    // 対にするために付けた組の番号（「0:」）を外して問題の駅を引く
    console.log(["", ...readStationLines(readStationReport(onRows, (r) => spec.get(problemIdOf(r.id)) ?? null))].join("\n"));
  }
  return 0;
}
process.exitCode = main();
