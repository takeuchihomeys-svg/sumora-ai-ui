// scripts/build-learned-reach.ts — 前の on の回から「スイッチが効いた／効かなかった問題」を覚えて置き場に書く（台帳 #683・読むだけ・LLM なし・DB なし）
// 実行: npx tsx scripts/build-learned-reach.ts [--days=60] [--out=<置き場>]
// 2026-11-25 作業員A（統括役の取り次ぎ・L と表を1本に: L の exam-switch-reach.reachRowOf(sw) が読む）
//   置き場: <倉庫の根>/.claude/exam-cache/learned-reach.json（形は scripts/lib/exam-learned-reach.ts の LearnedReachFile）
//   1つのスイッチを試した回（依頼の switch に名前が1つ）だけを使う。行は依頼の作業ツリーの scripts/brain-exam/results/<label>.jsonl
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { atomicWriteJson } from "./lib/exam-shared-file";
import { learnedSwitchRow, type LearnRow, type LearnedReachFile } from "./lib/exam-learned-reach";
import { SWITCH_REACH } from "./lib/exam-switch-reach";
// 2026-12-09 作業員L2（台帳 #683）: 印の欄を手の表だけでなく、目当ての印（exam-snapshot-need）・試験の辞書の印（手・推定）・この回から推した印（on にだけ立つ印）からも取る。
//   新しいスイッチ（PREF_MAP_BRAIN 等）は表に印が無くても、on の回で立った印（pref_map_material 等）を翌晩から覚える＝2回目の組から印0の問題を絞れる。
//   辞書は覚えた表の後に作られる（辞書が覚えた表を読む）ので、前の晩の辞書＋この回からの推し（inferSwitchMarks・off の行＝main-* に無い印）で埋める。
import { targetMarkOf, rowMarksOf } from "./lib/exam-snapshot-need";
import { inferSwitchMarks } from "./lib/exam-dictionary";
import { loadExamDictionary } from "./build-exam-dictionary";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? "";
const DAYS = Number(arg("days") || 60);
const OUT = arg("out") || join(examCacheRoot(), "learned-reach.json");
const Q = join(examCacheRoot(), "exam-queue");
type Job = { label: string; switch?: string; createdAt: string; runner?: string; cwd?: string };
const readJ = <T>(p: string, d: T): T => { try { return JSON.parse(readFileSync(p, "utf8")) as T; } catch { return d; } };
const bySw = new Map<string, Array<{ t: number; rows: LearnRow[] }>>();
const resultDirs = new Set<string>();
for (const f of existsSync(join(Q, "done")) ? readdirSync(join(Q, "done")) : []) {
  if (!f.endsWith(".json")) continue;
  const j = readJ<Job | null>(join(Q, "done", f), null);
  if (!j?.label || (j.runner && j.runner !== "brain-exam") || Date.parse(j.createdAt) < Date.now() - DAYS * 864e5) continue;
  const named = [...new Set([...String(j.switch ?? "").matchAll(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g)].map((m) => m[0]))];
  if (named.length !== 1) continue;
  const p = join(j.cwd ?? ".", "scripts", "brain-exam", "results", `${j.label}.jsonl`);
  if (!existsSync(p)) continue;
  const rows = readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l) as LearnRow; } catch { return null; } }).filter((x): x is LearnRow => !!x);
  const a = bySw.get(named[0]) ?? []; a.push({ t: Date.parse(j.createdAt), rows }); bySw.set(named[0], a);
  resultDirs.add(join(j.cwd ?? ".", "scripts", "brain-exam", "results"));
}
const out: LearnedReachFile = { v: 1, at: new Date().toISOString(), days: DAYS, switches: {} };
// off（main-* の新しい8本ずつ）の行の印＝どのスイッチでも立つ印。on の回の印からこれを引いた物を「そのスイッチの印」と推す
const keysOf = (m: Record<string, unknown> | null) => Object.entries(m ?? {}).filter(([, v]) => Number(v) > 0).map(([k]) => k);
const offMarks = new Map<string, Set<string>>();
for (const d of resultDirs) {
  if (!existsSync(d)) continue;
  const mains = readdirSync(d).filter((f) => /^main-.*\.jsonl$/.test(f)).sort().slice(-8);
  for (const f of mains) for (const l of readFileSync(join(d, f), "utf8").split("\n")) {
    if (!l.includes("marks")) continue;
    try { const r = JSON.parse(l) as LearnRow; if (!r.id || r.error) continue; const set = offMarks.get(r.id) ?? new Set<string>(); for (const k of keysOf(rowMarksOf(r))) set.add(k); offMarks.set(r.id, set); } catch { /* 飛ばす */ }
  }
}
const inferred = inferSwitchMarks([...bySw].flatMap(([sw, runs]) => runs.map((r) => ({ switches: [sw], rows: r.rows.filter((x) => !x.error).map((x) => ({ id: x.id, marks: keysOf(rowMarksOf(x)) })) }))), (id) => offMarks.get(id) ?? new Set<string>());
const dict = loadExamDictionary();
const marksForSwitch = (sw: string): string[] => [...new Set([SWITCH_REACH[sw]?.mark, targetMarkOf(sw), ...(dict?.switches?.[sw]?.marks ?? []).map((m) => m.mark), ...(inferred[sw] ?? []).map((m) => m.mark)].filter((x): x is string => !!x))];
let markSw = 0, inferredOnly = 0;
for (const [sw, runs] of bySw) {
  const ms = marksForSwitch(sw);
  if (ms.length) markSw++;
  if (ms.length && !SWITCH_REACH[sw]?.mark && !targetMarkOf(sw) && !dict?.switches?.[sw]?.marks?.length) inferredOnly++;
  out.switches[sw] = learnedSwitchRow(runs, ms);
}
atomicWriteJson(OUT, out, true);
const cnt = (v: string) => Object.values(out.switches).reduce((n, s) => n + Object.values(s.problems).filter((p) => p.v === v).length, 0);
console.log(`覚えた表を書いた: ${OUT}（スイッチ ${bySw.size}・印の分かるスイッチ ${markSw}（この回から推しただけ ${inferredOnly}）・印0の問題 ${Object.values(out.switches).reduce((n, s) => n + (s.marks?.length ? Object.values(s.problems).filter((p) => (p.n ?? 0) > 0 && p.mark === 0).length : 0), 0)}・問題 効かない ${cnt("none")}・効いた ${cnt("hit")}・分からない ${cnt("unknown")}）`);
