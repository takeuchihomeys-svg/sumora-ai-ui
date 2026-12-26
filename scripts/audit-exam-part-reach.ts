// scripts/audit-exam-part-reach.ts — 試験の結果で連携の4つ（持つ→届く→使う→反映）を部品ごとに数える（台帳 #1770・読むだけ・LLM なし・DB なし）
// 2026-12-26 作業員W1: 毎朝の own:* と同じ partReachTable（app/lib/part-reach.ts）を、試験の結果の行と脳のプロンプト（カセット）で回す。brain-exam.ts は変えない。
//   --on=<直した版のラベル> [--off=<前の版のラベル>]（off があれば同じ問題・同じ回の対で 勧めへ動いた／目印が新しく出た／合否 を数える・1行はプロンプトの差から）
//   --results=<結果の置き場>（既定 ./scripts/brain-exam/results）・--cassette=<カセットの置き場>（既定は試験と同じ）・--keys=a,b（その部品だけの行）
//   出すのは数だけ（本文・目印の中身・お客様の言葉は出さない）
// 実行: npx tsx scripts/audit-exam-part-reach.ts --on=rt-on-1225-g --off=rt-main-1225-g --results=../exam-night/scripts/brain-exam/results
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_CASSETTE_DIR, readEntry } from "./lib/llm-cassette";
import { brainCallKeysOf, examPairsOf, promptTextOfBody, type ExamRow } from "./lib/exam-part-reach";
import { aixVocab } from "./lib/part-reach-inputs";
import { PART_ROWS, partMarkerCoverage, partReachLines, partReachTable } from "../app/lib/part-reach";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const on = arg("on", ""), off = arg("off", "");
const dir = arg("results", join(process.cwd(), "scripts", "brain-exam", "results"));
const cas = arg("cassette", DEFAULT_CASSETTE_DIR);
const only = arg("keys", "").split(",").filter(Boolean);
if (!on) { console.error("--on=<ラベル> が要る"); process.exit(2); }
const rowsOf = (label: string): ExamRow[] => {
  const f = join(dir, `${label}.jsonl`);
  if (!existsSync(f)) { console.error(`結果が無い: ${label}`); process.exit(2); }
  return readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as ExamRow);
};
const promptCache = new Map<string, string | null>();
const promptOf = (row: ExamRow): string | null => {
  const keys = brainCallKeysOf(row);
  if (!keys.length) return null;
  const k = keys.join(",");
  if (promptCache.has(k)) return promptCache.get(k) ?? null;
  const texts = keys.map((x) => readEntry(cas, x)).filter((e): e is NonNullable<typeof e> => !!e).map((e) => promptTextOfBody(e.normBody)).filter(Boolean);
  const v = texts.length ? texts.join("\n") : null;
  promptCache.set(k, v);
  return v;
};
const onRows = rowsOf(on);
const offRows = off ? rowsOf(off) : [];
const { turns, pairs, stats } = examPairsOf(onRows, offRows, promptOf);
const vocab = aixVocab();
const rows = only.length ? PART_ROWS.filter((r) => only.includes(r.key)) : PART_ROWS;
const cs = partReachTable(turns, { rows, vocab, pairs });
console.log(partReachLines(cs, `試験 ${on}${off ? ` 対 ${off}` : ""}`).join("\n"));
const lineKeys = new Set(turns.flatMap((t) => Object.keys(t.lines ?? {})));
const cov = partMarkerCoverage(rows, undefined, lineKeys);
console.log(`- 表の目印: 部品 ${cov.parts}・使うの目印 ${cov.usedMarker}・反映を番で数える ${cov.reflectTarget}（lift だけ ${cov.liftOnly}）・仕組み ${cov.mech}・外へ渡す ${cov.via}・型が表に無い ${cov.untyped.length}`);
console.log(`- 対: on ${stats.onRows}行・off ${stats.offRows}行・対 ${stats.pairs}・新しく出た印 ${stats.newMarks}（プロンプトの読めた対 ${stats.withPrompt}・1行が見つかった印 ${stats.attributed}）`);
process.exit(0);
