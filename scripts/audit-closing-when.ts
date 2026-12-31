// scripts/audit-closing-when.ts — #658「決めに行く時」の案（駅ごとに 決めに行った／行かなかった が7割で決まる組・作業員A・2026-11-30）
//   見出しは L の closingByReplySceneOf（返信の場面ごと）と分ける。ファイルだけ読む（DB を読まない・LLM なし・記録だけ）。
//   元: --from=<audit-route-progress-takeuchi の json>（今夜の 60日・6/1 以降の照らし・竹内さん本人の番・申込以降とテストは除く）か、
//       --exam（手元の試験の写し・正解の一手）。決めの空きは --questions=<file> に質問の下書き（設計知見には書かない）
// 実行: npx tsx scripts/audit-closing-when.ts --from=<json>[,<json>] | --exam [--cwd=<exam-night>] [--min=8] [--json=<file>] [--questions=<file>]
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { gapKeyOf, type Gap } from "./lib/gap-types";
import { subdivideGap, handoffDraftOf, type GapTurn, type SplitAxis } from "./lib/gap-subdivide";
import { toClosingTurns, CLOSING_TITLE } from "./lib/closing-when";
import { gapTurnOfRow, type RpRow } from "./audit-branch-wide";
import { latestRoutes } from "./audit-exam-route-misread";
import { gapTurnOfProblem } from "./gap-subdivide-stations";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const AXES: SplitAxis[] = ["ours", "cust", "substate", "prevAix"];

if (require.main === module) {
  const min = Number(arg("min", "8")) || 8;
  const byStation = new Map<string, GapTurn[]>();
  const add = (st: string, t: GapTurn) => byStation.set(st, [...(byStation.get(st) ?? []), t]);
  let src = "";
  if (process.argv.includes("--exam")) {
    const cwd = arg("cwd", process.cwd());
    const raw = JSON.parse(readFileSync(join(cwd, "scripts", "brain-exam", "problems.json"), "utf8"));
    const probs = (Array.isArray(raw) ? raw : raw.problems ?? Object.values(raw)) as Array<Parameters<typeof gapTurnOfProblem>[0]>;
    const routes = latestRoutes(join(cwd, "scripts", "brain-exam", "results"), Date.now() - 30 * 864e5);
    for (const p of probs) { const r = routes.get(p.id); const t = gapTurnOfProblem(p); if (r && t) add(r.branch ? `分:${r.branch}` : r.node ?? "不明", t); }
    src = "試験の写し（正解の一手）";
  } else {
    const files = arg("from").split(",").filter(Boolean);
    const seen = new Set<string>();
    for (const f of files) {
      if (!existsSync(f)) { console.log(`無い: ${f}`); continue; }
      // 2026-12-02 作業員A（統括役の決め・L の調べ: 文の癖で「竹内さん」と付いた番に従業員の番が混ざる。直近8日の11件は端末で全部従業員）: --device-only で行の writerSrc が device・group_speaker の番だけ
      for (const r of JSON.parse(readFileSync(f, "utf8")) as RpRow[]) { if (process.argv.includes("--device-only") && !["device", "group_speaker"].includes(String(r.writerSrc ?? ""))) continue; const k = `${r.conv}|${r.at}`; if (seen.has(k)) continue; seen.add(k); add(r.branch ? `分:${r.branch}` : r.node ?? "不明", gapTurnOfRow(r)); }
    }
    src = `本番の照らし（${files.length}本・重ねない）`;
  }
  // 2026-12-28 統括役（#2005 (4)・毎晩の鎖に入れた）: 照らしの番が0（json が無い・落ちた晩）は書かない＝空の置き場で前の晩の数を消さない（問いの口が置き場の古さを出す）
  if (!byStation.size) { console.log(`#658 ${CLOSING_TITLE}: 照らしの番が0＝書かない（元 ${src}）`); process.exit(0); }
  const now = new Date().toISOString(); const out: unknown[] = []; const qs: string[] = [];
  console.log(`#658 ${CLOSING_TITLE}・元 ${src}`);
  for (const [st, ts0] of [...byStation].sort((a, b) => b[1].length - a[1].length)) {
    if (ts0.length < min) continue;
    const ts = toClosingTurns(ts0);
    const closed = ts.filter((t) => t.act === "決めに行った").length;
    const g0 = { source: "found_gap" as const, foundation: "n.closing", scene: null, station: st, cause: "unknown" as const, what: "決めに行く時が決まっていない", count: ts.length, convs: ts.map((t) => t.conv), examIds: ts.map((t) => t.examId).filter((x): x is string => !!x), firstSeen: now, lastSeen: now };
    const plan = subdivideGap({ ...g0, key: gapKeyOf(g0) } as Gap, ts, { axes: AXES });
    const decided = plan.decidedGroups;
    // 決めに行く組（7割以上で 決めに行った・5番以上）＝決めに行く時の案。決めに行かない側の組は「この駅のふだん」なので案にしない
    const goGroups = decided.filter((g) => g.top === "決めに行った");
    const rate = closed / ts.length;
    console.log(`\n■ ${st}（${ts.length}番・決めに行った ${closed}・${Math.round((closed / ts.length) * 100)}%）`);
    console.log(handoffDraftOf(plan, "作業員A", { eff: decided.length ? g0.examIds.slice(0, 6) : [], guard: [] }).split("\n").slice(2, 4).join("\n"));
    if (goGroups.length) console.log(`- 決めに行く時の案: ${goGroups.map((g) => `${plan.axis ? plan.axis.axis : ""}=${g.value}（${Math.round(g.share * 100)}%・${g.n}番）`).join("／")}`);
    // 決めの空き: 決めに行く番が 2〜8割あるのに、7割で決まる組が無い駅だけ質問の下書き（ふだん行かない駅・ふだん行く駅は聞かない）
    const asked = !goGroups.length && !decided.length && rate >= 0.2 && rate <= 0.8 && !plan.needsData;
    if (asked) qs.push(`## ${st}（${ts.length}番・決めに行った ${closed}）\n竹内さんは この駅で ${Math.round((closed / ts.length) * 100)}% の番で決めに行っています（申込へ・内覧の誘い・申込のご案内）。こちらの前の通・お客様の通の種類・駅の中の状態で分けても、決めに行く番と行かない番が7割で分かれません。この駅で「決めに行く」のはどんな時ですか？（例: お客様が費用を聞いた時・内覧の後のお礼・物件を気に入った一言）`);
    out.push({ station: st, n: ts.length, closed, goGroups, asked, plan });
  }
  const json = arg("json"); if (json) { mkdirSync(dirname(json), { recursive: true }); writeFileSync(json, JSON.stringify({ builtAt: now, src, title: CLOSING_TITLE, stations: out })); console.log(`書いた: ${json}`); }
  const qf = arg("questions"); if (qf) { mkdirSync(dirname(qf), { recursive: true }); writeFileSync(qf, `# 竹内さんへの確認の下書き（#658 決めに行く時・作業員A・${now.slice(0, 10)}・統括役が出すか決める）\n元: ${src}\n\n${qs.join("\n\n") || "（決めが要る駅は無い）"}\n`); console.log(`書いた: ${qf}`); }
}
