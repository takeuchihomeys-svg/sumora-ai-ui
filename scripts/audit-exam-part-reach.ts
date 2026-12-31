// scripts/audit-exam-part-reach.ts — 試験の結果で連携の4つ（持つ→届く→使う→反映）を部品ごとに数える（台帳 #1770・読むだけ・LLM なし・DB なし）
// 2026-12-26 作業員W1: 毎朝の own:* と同じ partReachTable（app/lib/part-reach.ts）を、試験の結果の行と脳のプロンプト（カセット）で回す。brain-exam.ts は変えない。
//   --on=<直した版のラベル> [--off=<前の版のラベル>]（off があれば同じ問題・同じ回の対で 勧めへ動いた／目印が新しく出た／合否 を数える・1行はプロンプトの差から）
//   --results=<結果の置き場>（既定 ./scripts/brain-exam/results）・--cassette=<カセットの置き場>（既定は試験と同じ）・--keys=a,b（その部品だけの行）
//   出すのは数だけ（本文・目印の中身・お客様の言葉は出さない）
// 2026-12-26 作業員W1（#1786・統括役「試験の鎖から audit-exam-part-reach を呼ぶ件: #1786 の中で・置き場は exam-night-jobs・手元のファイルだけ・LLM 0・DB 0」）:
//   --on／--off はカンマで複数（i 番目どうしを対にする＝別の組に同じ問題があっても混ざらない）
//   --realmiss=latest|<晩>（実際の外れの晩の組 rt-on-<晩>-<組> と rt-main-<晩>-<組> の両方がある組を results から選ぶ・晩の選びは on の結果の新しさ・無ければ何もせず 0 で終わる）
//   --write=auto|<道筋>（数だけの json。auto は <exam-cache>/exam-part-reach/rt-<晩>.json と、実際の外れの時だけ latest.json＝試験の輪 scripts/exam-fix-loop.ts が読む）
// 実行: npx tsx scripts/audit-exam-part-reach.ts --on=rt-on-1225-g --off=rt-main-1225-g --results=../exam-night/scripts/brain-exam/results
//       npx tsx scripts/audit-exam-part-reach.ts --realmiss=latest --write=auto（晩の鎖の形）
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DEFAULT_CASSETTE_DIR, examCacheRoot, readEntry } from "./lib/llm-cassette";
import { brainCallKeysOf, examPairsOf, promptTextOfBody, realmissLabelsOf, type ExamPairStats, type ExamRow } from "./lib/exam-part-reach";
import { aixVocab } from "./lib/part-reach-inputs";
import { PART_ROWS, partMarkerCoverage, partReachLines, partReachSummary, partReachTable, type ReachPair, type ReachTurn } from "../app/lib/part-reach";
// 2026-12-30 統括役（#1770・#2066）: 手ごとの4つ（毎朝の own:_reach:summary の detail.byPlace と同じ関数）
import { partPlaceDetail, partPlaceLines, partPlacesOf, partReachByPlace } from "./lib/part-place";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const list = (s: string): string[] => s.split(",").map((x) => x.trim()).filter(Boolean);
const dir = arg("results", join(process.cwd(), "scripts", "brain-exam", "results"));
const cas = arg("cassette", DEFAULT_CASSETTE_DIR);
const only = list(arg("keys", ""));
const realmiss = arg("realmiss", "").trim();
const write = arg("write", "").trim();
let on = list(arg("on", "")), off = list(arg("off", ""));
let night: string | null = null;
if (realmiss) {
  if (on.length || off.length) { console.error("--realmiss と --on／--off は一緒に使わない"); process.exit(2); }
  const files = existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith(".jsonl")).map((name) => ({ name, mtimeMs: statSync(join(dir, name)).mtimeMs })) : [];
  const pick = realmissLabelsOf(files, realmiss === "latest" ? null : realmiss);
  if (!pick) { console.log(`連携の4つ（試験）: 実際の外れの on と off の両方がある組が無い（${realmiss}・${files.length}本）＝何もしない`); process.exit(0); }
  night = pick.night; on = pick.on; off = pick.off;
}
if (!on.length) { console.error("--on=<ラベル>（カンマで複数）か --realmiss=latest が要る"); process.exit(2); }
if (off.length && off.length !== on.length) { console.error(`--on と --off の数が違う（on ${on.length}・off ${off.length}）`); process.exit(2); }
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
const turns: ReachTurn[] = [], pairs: ReachPair[] = [];
const stats: ExamPairStats = { onRows: 0, offRows: 0, pairs: 0, withPrompt: 0, newMarks: 0, attributed: 0, headAttributed: 0, headSplit: 0 };
on.forEach((lb, i) => {
  const r = examPairsOf(rowsOf(lb), off[i] ? rowsOf(off[i]) : [], promptOf);
  turns.push(...r.turns); pairs.push(...r.pairs);
  for (const k of Object.keys(stats) as Array<keyof ExamPairStats>) stats[k] += r.stats[k];
});
const vocab = aixVocab();
const rows = only.length ? PART_ROWS.filter((r) => only.includes(r.key)) : PART_ROWS;
const cs = partReachTable(turns, { rows, vocab, pairs });
const label = night ? `実際の外れ ${night}（${on.map((x) => x.split("-").pop()).join(",")}）` : `${on.join(",")}${off.length ? ` 対 ${off.join(",")}` : ""}`;
const lines = partReachLines(cs, `試験 ${label}`);
console.log(lines.join("\n"));
const places = partPlacesOf(rows);
const byPlace = partReachByPlace(cs, places);
console.log(partPlaceLines(byPlace, `試験 ${label}`, places).join("\n"));
const lineKeys = new Set(turns.flatMap((t) => Object.keys(t.lines ?? {})));
const cov = partMarkerCoverage(rows, undefined, lineKeys);
console.log(`- 表の目印: 部品 ${cov.parts}・使うの目印 ${cov.usedMarker}・反映を番で数える ${cov.reflectTarget}（lift だけ ${cov.liftOnly}）・仕組み ${cov.mech}・外へ渡す ${cov.via}・型が表に無い ${cov.untyped.length}`);
console.log(`- 対: on ${stats.onRows}行・off ${stats.offRows}行・対 ${stats.pairs}・新しく出た印 ${stats.newMarks}（プロンプトの読めた対 ${stats.withPrompt}・1行が見つかった印 ${stats.attributed}・見出しで当てた両脚 on の部品の1行 ${stats.headAttributed}・見出しの中身が呼び出しで違って当てなかった ${stats.headSplit}）`);
let target = "";
if (write) {
  // 数だけ（部品の鍵・名・持ち主・数・欠けの理由＝コードの決まった文）。本文・目印の中身・勧めの一手は書かない
  target = write === "auto" ? join(examCacheRoot(), "exam-part-reach", `${night ? `rt-${night}` : on[0]}.json`) : write;
  const s = partReachSummary(cs);
  const body = { at: new Date().toISOString(), night, on, off, keys: only, summary: s, coverage: cov, stats, rows: cs, byPlace: partPlaceDetail(byPlace), morning: lines[0].replace(/^#+\s*/, "") };
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, JSON.stringify(body, null, 1));
  // latest.json は実際の外れの晩の組だけ（手で流した別のラベルが試験の輪の「今の数」を上書きしない）
  if (write === "auto" && night) writeFileSync(join(dirname(target), "latest.json"), JSON.stringify(body, null, 1));
}
{
  const s = partReachSummary(cs);
  console.log(`連携の4つ（試験 ${label}）: 部品 ${s.parts}・持つ ${s.held}・使う 数えた ${s.usedCounted}・反映 番で ${s.reflectCounted}・対 ${stats.pairs}${target ? `・書いた ${target.split(/[\\/]/).slice(-2).join("/")}` : ""}`);
}
process.exitCode = 0; // process.exit は使わない（Windows の 0xC0000409 の落ち・13330ed0b と同じ・晩の鎖で書いた後に落ちた 5回）
