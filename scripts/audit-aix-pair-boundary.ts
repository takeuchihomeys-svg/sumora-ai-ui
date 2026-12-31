// scripts/audit-aix-pair-boundary.ts — #688 隣り合う AIX の境目の案（竹内さん本人がどちらを押したかが分かれる軸・作業員A・2026-11-30）
//   ファイルだけ読む（DB を読まない・LLM なし・記録だけ）。元: --from=<今夜の audit-route-progress-takeuchi の json>（60日・6/1 以降・重ねない）か --exam（試験の写しの正解）。
//   組ごとに gap-subdivide（軸 駅・前の通 v4・お客様の通の種類・駅の中の状態・直前の AIX）で 7割以上で決まる組＝境目の案（aix-boundary の表に足す候補・入れるのは試験で悪化0を見てから）。
//   決まらない組は --questions に質問の下書き（設計知見には書かない）
// 実行: npx tsx scripts/audit-aix-pair-boundary.ts --from=<json>[,<json>] [--device-only] | --exam [--cwd=<exam-night>] [--json=<file>] [--questions=<file>]
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { gapKeyOf, type Gap } from "./lib/gap-types";
import { subdivideGap, AXIS_JA, type GapTurn, type SplitAxis } from "./lib/gap-subdivide";
import { AIX_PAIRS, pairTurns } from "./lib/aix-pair-boundary";
import { gapTurnOfRow, type RpRow } from "./audit-branch-wide";
import { latestRoutes } from "./audit-exam-route-misread";
import { gapTurnOfProblem } from "./gap-subdivide-stations";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const AXES: SplitAxis[] = ["station", "ours", "cust", "substate", "prevAix"];

if (require.main === module) {
  const all: GapTurn[] = []; let src = "";
  if (process.argv.includes("--exam")) {
    const cwd = arg("cwd", process.cwd());
    const raw = JSON.parse(readFileSync(join(cwd, "scripts", "brain-exam", "problems.json"), "utf8"));
    const probs = (Array.isArray(raw) ? raw : raw.problems ?? Object.values(raw)) as Array<Parameters<typeof gapTurnOfProblem>[0] & { accept?: string[] }>;
    const routes = latestRoutes(join(cwd, "scripts", "brain-exam", "results"), Date.now() - 30 * 864e5);
    for (const p of probs) {
      const t = gapTurnOfProblem(p); if (!t) continue; const r = routes.get(p.id);
      // 正解に組の両方が入る問題（どちらでも可）は境目の手本にならない＝最初の一手だけを使う（gapTurnOfProblem と同じ）
      all.push({ ...t, axes: { ...t.axes, station: r ? (r.branch ? `分:${r.branch}` : r.node ?? null) : null } });
    }
    src = "試験の写し（正解の最初の一手）";
  } else {
    const files = arg("from").split(",").filter(Boolean); const seen = new Set<string>();
    for (const f of files) {
      if (!existsSync(f)) { console.log(`無い: ${f}`); continue; }
      // 2026-12-28 統括役（#2005 (4)）: --device-only を他の2つ（audit-closing-when・audit-branch-wide）と同じ読みで（12/02 の決め・行の writerSrc が device・group_speaker の番だけ）
      for (const r of JSON.parse(readFileSync(f, "utf8")) as RpRow[]) { if (process.argv.includes("--device-only") && !["device", "group_speaker"].includes(String(r.writerSrc ?? ""))) continue; const k = `${r.conv}|${r.at}`; if (seen.has(k)) continue; seen.add(k); const t = gapTurnOfRow(r); all.push({ ...t, axes: { ...t.axes, station: r.branch ? `分:${r.branch}` : r.node } }); }
    }
    src = `本番の照らし（${files.length}本・重ねない）`;
  }
  // 2026-12-28 統括役（#2005 (4)・毎晩の鎖に入れた）: 照らしの番が0（json が無い・落ちた晩）は書かない＝空の置き場で前の晩の数を消さない（問いの口が置き場の古さを出す）
  if (!all.length) { console.log(`#688 隣り合う AIX の境目: 照らしの番が0＝書かない（元 ${src}）`); process.exit(0); }
  const now = new Date().toISOString(); const out: unknown[] = []; const qs: string[] = [];
  console.log(`#688 隣り合う AIX の境目（${src}・番 ${all.length}）`);
  for (const p of AIX_PAIRS) {
    const ts = pairTurns(all, p);
    const nA = ts.filter((t) => t.act === p.aJa).length;
    const g0 = { source: "found_gap" as const, foundation: "n.asks", scene: null, station: null, cause: "misread" as const, what: `AIX の境目 ${p.aJa}⇄${p.bJa}`, count: ts.length, convs: ts.map((t) => t.conv), examIds: ts.map((t) => t.examId).filter((x): x is string => !!x), firstSeen: now, lastSeen: now };
    const plan = subdivideGap({ ...g0, key: gapKeyOf(g0) } as Gap, ts, { axes: AXES });
    console.log(`\n■ ${p.aJa}⇄${p.bJa}（${ts.length}番・${p.aJa} ${nA}・${p.bJa} ${ts.length - nA}）`);
    console.log(plan.axis ? `- 分ける軸: ${AXIS_JA[plan.axis.axis]}（分けない時 ${Math.round(plan.axis.base * 100)}% → 分けて ${Math.round(plan.axis.split * 100)}%）` : "- 分ける軸: なし");
    console.log(plan.decidedGroups.length ? `- 境目の案（7割以上・5番以上）: ${plan.decidedGroups.map((g) => `${g.value}→${g.top}（${Math.round(g.share * 100)}%・${g.n}番）`).join("／")}` : plan.needsData ? "- 番が少ない（数を集める）" : "- 7割で決まる組なし");
    if (plan.needsOwner) qs.push(`## ${p.aJa}⇄${p.bJa}（${ts.length}番）\n竹内さんは ${p.aJa} を ${nA}番・${p.bJa} を ${ts.length - nA}番押しています。駅・こちらの前の通・お客様の通の種類・駅の中の状態・直前の AIX のどれで分けても7割で分かれません。どちらを押すかの分かれ目は何ですか？`);
    out.push({ pair: p.id, n: ts.length, nA, plan });
  }
  const json = arg("json"); if (json) { mkdirSync(dirname(json), { recursive: true }); writeFileSync(json, JSON.stringify({ builtAt: now, src, pairs: out })); console.log(`書いた: ${json}`); }
  const qf = arg("questions"); if (qf) { mkdirSync(dirname(qf), { recursive: true }); writeFileSync(qf, `# 竹内さんへの確認の下書き（#688 隣り合う AIX の境目・作業員A・${now.slice(0, 10)}・統括役が出すか決める）\n元: ${src}\n\n${qs.join("\n\n") || "（決めが要る組は無い）"}\n`); console.log(`書いた: ${qf}`); }
}
