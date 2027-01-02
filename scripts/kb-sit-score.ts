// scripts/kb-sit-score.ts — 状況の表（app/lib/kb-situations.json）と当て方の物差し（LLM なし・DB なし・約10秒）
//   2027-01-02 統括役（台帳 #2304・根本①「決めたのに届いていない」）: 2つを数える
//     ① 決めを生んだ番に、その決めが引かれるか（試験の問題の decisions: [{kb,…}]）
//     ② 引いた決めの向き（返信／約束の返信／AIX のどのボタン）が、その番の正解の一手と合うか（試験の全部の問題）
//   見る数: 届く % ・ 向きが合う % ・ 合う決めが1つ以上ある番 ・ 全部合わない番 ・ 1本も引かれない番
// 使い方（cwd＝問題の表 scripts/brain-exam/problems.json のある場所。別の写しのコードで回す時は TSX_TSCONFIG_PATH にその写しの tsconfig.json を渡す
//   ＝渡さないと @/ の読み込みが cwd の写しに向き、直したコードが使われない・01/02 に1回まちがえた）:
//   npx tsx scripts/kb-sit-score.ts --kb=<今の P0/P1 の写し json（id,title,insight,tags,priority,created_at）> [--sit=app/lib/kb-situations.json] [--out=<json>] [--worst=20]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pickPulledRows, isReplyP1Decision, SIT_MATCH } from "../app/lib/brain-priority-server";
import { normalizeKbSituation, turnSituationOf, type KbSituation } from "../app/lib/brain-kb-situation";
import type { RagRow } from "../app/lib/design-knowledge-rag";
import { factsOfProblem } from "./kb-situation";
import { loadExamProblems } from "./lib/exam-brain-io";
import { situationCompat, summarizeSitScore, type SitScoreRow } from "./lib/kb-sit-score";

/** 試験の問題 → 番の状況・正解の一手・その番が生んだ決め（1回だけ計算する） */
export type SitProblem = { id: string; text: string; turn: ReturnType<typeof turnSituationOf>; accept: string[]; made: string[] };
export function sitProblemsOf(full: ReadonlyMap<string, unknown>, rows: readonly RagRow[]): SitProblem[] {
  const by8 = new Map(rows.map((r) => [r.id.slice(0, 8), r]));
  return [...full].map(([id, p]) => {
    const f = factsOfProblem(p as never), x = p as { accept?: unknown[]; decisions?: Array<{ kb: string }> };
    return { id, text: f.text, turn: turnSituationOf(f), accept: (x.accept ?? []).map(String), made: (x.decisions ?? []).map((d) => by8.get(d.kb)).filter((r): r is RagRow => !!r && r.priority !== 0 && isReplyP1Decision(r)).map((r) => r.id) };
  });
}
/** 今の引き方（pickPulledRows・本番と同じ道）で引いた決めと、その向きが合うか。rows は札の有る決めだけに絞ってから渡すと速い */
export function sitRowsOf(ps: readonly SitProblem[], rows: readonly RagRow[], sits: ReadonlyMap<string, KbSituation>): SitScoreRow[] {
  const use = rows.filter((r) => r.priority === 0 || sits.has(r.id)) as RagRow[];
  return ps.map((p) => ({ problem: p.id, made: p.made, triggers: p.turn.triggers, pulled: pickPulledRows(use, null, p.text, "2027-01-02T00:00:00Z", { situation: p.turn, sits, match: SIT_MATCH }).filter((r) => r.priority !== 0).map((r) => ({ id: r.id, fits: situationCompat(sits.get(r.id)!, p.accept) })) }));
}

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
async function main() {
  const kb = arg("kb"); if (!kb) { console.error("--kb=<写し> が要る（scripts/kb-situation.ts --snapshot で作る）"); process.exit(2); }
  const rows = (JSON.parse(readFileSync(kb, "utf8")) as RagRow[]).map((r) => ({ ...r, is_current: true }));
  const by8 = new Map(rows.map((r) => [r.id.slice(0, 8), r]));
  const items = JSON.parse(readFileSync(arg("sit") ?? join(process.cwd(), "app/lib/kb-situations.json"), "utf8")).items as Array<{ id: string }>;
  const sits = new Map<string, KbSituation>(); for (const s of items) { const n = normalizeKbSituation(s.id, s); if (n) sits.set(s.id, n); }
  const { full } = loadExamProblems(".");
  const out = sitRowsOf(sitProblemsOf(full, rows), rows, sits);
  const s = summarizeSitScore(out);
  console.log(s.line);
  const title = (i: string) => String(by8.get(i.slice(0, 8))?.title ?? "").slice(0, 90);
  for (const w of s.worst.slice(0, Number(arg("worst") ?? 12))) console.log(`  的外れに出る決め ${w.id.slice(0, 8)}: 出た ${w.n}・合う ${w.ok}｜${title(w.id)}`);
  if (arg("out")) writeFileSync(arg("out")!, JSON.stringify({ at: new Date().toISOString(), ...s, rows: out }));
}
if (/kb-sit-score\.ts$/.test(process.argv[1] ?? "")) main().catch((e) => { console.error(e); process.exit(1); });
