// scripts/audit-default-notes.ts — 注の「既定 on／off」とコードの本当の既定のずれを数える（台帳 #2252・読むだけ・DB 0・LLM 0・費用 0）
//
// 2027-01-02 作業員W1（統括役の頼み #2252・作業員W2 の報告「CONDUCTOR_COMBINE は既定 on なのに注に既定 off」）:
//   決まりは scripts/lib/default-note-drift.ts（本当の既定＝段の名簿 STAGED_SWITCHES か env の読みの形・注の言い分＝名前の後 24字の「既定 on|off」）。
//   直すのは人: 本当の既定を確かめて（scripts/term.ts <名前>）注を直す。移り変わりを書く時は「11/18 から既定 on」の形にすると数えない。
// 実行:
//   npx tsx scripts/audit-default-notes.ts                 … 数と、候補の多いスイッチの上位
//   npx tsx scripts/audit-default-notes.ts --name=CONDUCTOR_COMBINE   … 1つの名前の候補を全部
//   [--max=40] [--win=24] [--json]
import { STAGED_SWITCHES } from "../app/lib/switch-stage";
import { codeDefaultsOf, defaultDriftOf, driftSummaryOf, DEFAULT_HOW_JA, DRIFT_WIN, type DriftCandidate } from "./lib/default-note-drift";
import { termCodeFilesOf } from "./lib/term-lookup-files";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const MAX = Number(arg("max", "40")) || 40;
const WIN = Number(arg("win", String(DRIFT_WIN))) || DRIFT_WIN;
const NAME = arg("name");

function main() {
  const t0 = Date.now();
  const files = termCodeFilesOf(process.cwd());
  const defaults = codeDefaultsOf(files, STAGED_SWITCHES, NAME ? [NAME] : undefined);
  const cands = defaultDriftOf(files, defaults, WIN);
  const sum = driftSummaryOf(cands);
  if (argv.includes("--json")) { console.log(JSON.stringify({ ...sum, win: WIN, candidates: cands })); return; }
  const known = [...defaults.values()].filter((d) => d.d === "on" || d.d === "off");
  console.log(`[注の既定のずれ]（台帳 #2252・LLM 0・DB 0・コード ${files.length} ファイル・${Date.now() - t0}ms）`);
  console.log(`- 既定の分かるスイッチ ${known.length}（${DEFAULT_HOW_JA.staged} ${known.filter((d) => d.how === "staged").length}・${DEFAULT_HOW_JA.env} ${known.filter((d) => d.how === "env").length}）・見る幅 ${WIN}字`);
  console.log(`- ずれの候補 ${sum.places} か所・スイッチ ${sum.switches}（注は off・本当は on ${sum.saidOffRealOn}／注は on・本当は off ${sum.saidOnRealOff}）`);
  const by = new Map<string, DriftCandidate[]>();
  for (const c of cands) by.set(c.name, [...(by.get(c.name) ?? []), c]);
  const rows = [...by].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  for (const [n, cs] of rows.slice(0, NAME ? rows.length : MAX)) {
    const d = defaults.get(n)!;
    console.log(`■ ${n}: 本当 ${d.d}（${DEFAULT_HOW_JA[d.how]}${d.at ? `・${d.at}` : ""}）・注 ${cs[0].said} ${cs.length} か所`);
    for (const c of cs.slice(0, NAME ? cs.length : 3)) console.log(`  - ${c.file}:${c.line}｜${c.text}`);
  }
  if (!NAME && rows.length > MAX) console.log(`…ほか ${rows.length - MAX} スイッチ（--max= で増やす・--name= で1つを全部）`);
}
main();
